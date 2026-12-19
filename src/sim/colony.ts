import type { TileMap } from '../world/mapgen';
import { Feature, Ground, isTree } from '../world/terrain';
import { FOODS, ITEM_COUNT, Item, TILE_CAPACITY, isFood } from './items';
import { Season } from './time';

export type ZoneKind = 'logging' | 'gathering' | 'quarry';
export type SiteKind = 'house';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A work area: people assigned to it harvest what grows or lies inside. */
export interface Zone extends Rect {
  id: number;
  kind: ZoneKind;
  /** How many workers the player wants here. */
  wanted: number;
  /** Ids of the people working here. */
  workers: number[];
}

export interface Stockpile extends Rect {
  id: number;
}

/** A building being built: clear the ground, bring materials, then build. */
export interface Site extends Rect {
  id: number;
  kind: SiteKind;
  need: Partial<Record<Item, number>>;
  delivered: Partial<Record<Item, number>>;
  incoming: Partial<Record<Item, number>>;
  work: number; // worker-seconds done
  workNeeded: number;
  clearTotal: number; // features that had to be cleared at the start
}

export interface Bed {
  x: number;
  y: number;
  owner: number; // person id, or -1
}

export interface Building extends Rect {
  id: number;
  kind: SiteKind;
  beds: Bed[];
  door: { x: number; y: number };
}

export interface BuildingSpec {
  name: string;
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
  /** Materials per tile of floor. */
  costPerTile: Partial<Record<Item, number>>;
  workPerTile: number;
}

export const BUILDINGS: Record<SiteKind, BuildingSpec> = {
  house: { name: 'House', minW: 3, minH: 3, maxW: 7, maxH: 7, costPerTile: { [Item.Wood]: 2, [Item.Stone]: 0.5 }, workPerTile: 30 },
};

export const ZONE_INFO: Record<ZoneKind, { name: string; verb: string; color: number; maxPerTiles: number }> = {
  logging: { name: 'Logging camp', verb: 'Cutting trees', color: 0x7fbf4a, maxPerTiles: 12 },
  gathering: { name: 'Foraging grounds', verb: 'Gathering', color: 0xe0b040, maxPerTiles: 14 },
  quarry: { name: 'Quarry', verb: 'Quarrying', color: 0xa8a8b8, maxPerTiles: 10 },
};

/** Most workers a zone can take, from its size. */
export function zoneCapacity(z: Zone): number {
  return Math.max(1, Math.min(30, Math.floor((z.w * z.h) / ZONE_INFO[z.kind].maxPerTiles)));
}

/**
 * Everything the settlement has built or marked on the land: stockpiles and the goods in
 * them, work zones, construction sites and finished buildings. Per-tile facts live in
 * typed arrays for speed; the lists hold the larger objects.
 */
export class Colony {
  readonly W: number;
  readonly H: number;
  readonly itemType: Uint8Array;
  readonly itemAmt: Uint16Array;
  /** Space promised to people already on their way to drop goods off. */
  readonly incoming: Uint16Array;
  /** Goods promised to people already on their way to pick them up. */
  readonly outgoing: Uint16Array;
  readonly stockpileAt: Int16Array;
  readonly zoneAt: Int16Array;
  readonly siteAt: Int16Array;
  readonly buildingAt: Int16Array;
  /** Who is harvesting or clearing this tile, so two people don't pick the same tree. */
  readonly claimedBy: Int32Array;
  /** Times a tile has been harvested (boulders run out). */
  readonly uses: Uint8Array;
  /** Bushes and fruit trees picked bare regrow when this game day comes. */
  readonly regrowDay: Uint16Array;
  /** The item type promised to an empty tile, so two kinds don't race for it. */
  readonly pendingType: Uint8Array;
  /** Tiles nothing can be placed on (the starting camp). */
  readonly blocked: Uint8Array;
  readonly stockpiles: Stockpile[] = [];
  readonly zones: Zone[] = [];
  readonly sites: Site[] = [];
  readonly buildings: Building[] = [];
  private nextId = 1;
  /** Bumped whenever zones, sites or buildings change, so renderers know to redraw. */
  version = 0;
  /** Tiles whose look changed (a tree felled); the terrain renderer drains this. */
  readonly changedTiles: number[] = [];
  totals = new Float64Array(ITEM_COUNT);
  season: Season = Season.Spring;
  today = 0;

  constructor(readonly map: TileMap) {
    this.W = map.width;
    this.H = map.height;
    const N = this.W * this.H;
    this.itemType = new Uint8Array(N);
    this.itemAmt = new Uint16Array(N);
    this.incoming = new Uint16Array(N);
    this.outgoing = new Uint16Array(N);
    this.stockpileAt = new Int16Array(N).fill(-1);
    this.zoneAt = new Int16Array(N).fill(-1);
    this.siteAt = new Int16Array(N).fill(-1);
    this.buildingAt = new Int16Array(N).fill(-1);
    this.claimedBy = new Int32Array(N).fill(-1);
    this.uses = new Uint8Array(N);
    this.regrowDay = new Uint16Array(N);
    this.pendingType = new Uint8Array(N);
    this.blocked = new Uint8Array(N);
  }

  /** Promises space on a stockpile tile to someone bringing goods. */
  reserveDrop(i: number, it: Item, n: number): void {
    if (this.itemType[i] === Item.None) this.pendingType[i] = it;
    this.incoming[i] += n;
  }
  releaseDrop(i: number, n: number): void {
    this.incoming[i] = Math.max(0, this.incoming[i] - n);
    if (!this.incoming[i]) this.pendingType[i] = Item.None;
  }
  reservePickup(i: number, n: number): void {
    this.outgoing[i] += n;
  }
  releasePickup(i: number, n: number): void {
    this.outgoing[i] = Math.max(0, this.outgoing[i] - n);
  }

  // ---------- placing things ----------

  /** Why an area can't be used, or null if it can. */
  checkArea(r: Rect, purpose: 'zone' | 'stockpile' | 'building'): string | null {
    let land = 0;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) return 'Off the map';
        const i = y * this.W + x;
        if (this.buildingAt[i] >= 0 || this.siteAt[i] >= 0) return 'Overlaps a building';
        if (this.blocked[i] && purpose !== 'zone') return 'Overlaps the camp';
        if (purpose !== 'zone' && (this.stockpileAt[i] >= 0 || this.zoneAt[i] >= 0)) return 'Overlaps another area';
        if (purpose === 'zone' && (this.stockpileAt[i] >= 0 || this.zoneAt[i] >= 0)) return 'Overlaps another area';
        const g = this.map.ground[i];
        const blocked = g === Ground.DeepWater || g === Ground.Mountain || g === Ground.ShallowWater;
        if (purpose === 'building' && blocked) return 'Needs dry, level land';
        if (!blocked) land++;
      }
    }
    if (purpose === 'stockpile' && land < r.w * r.h * 0.5) return 'Mostly water or rock';
    return null;
  }

  addZone(kind: ZoneKind, r: Rect): Zone {
    const z: Zone = { ...r, id: this.nextId++, kind, wanted: 0, workers: [] };
    z.wanted = Math.min(2, zoneCapacity(z));
    this.zones.push(z);
    this.paint(this.zoneAt, r, z.id);
    this.version++;
    return z;
  }

  addStockpile(r: Rect): Stockpile {
    const s: Stockpile = { ...r, id: this.nextId++ };
    this.stockpiles.push(s);
    this.paint(this.stockpileAt, r, s.id);
    this.version++;
    return s;
  }

  addSite(kind: SiteKind, r: Rect): Site {
    const spec = BUILDINGS[kind];
    const area = r.w * r.h;
    const need: Partial<Record<Item, number>> = {};
    for (const [k, v] of Object.entries(spec.costPerTile)) need[Number(k) as Item] = Math.ceil((v as number) * area);
    let clear = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (this.map.feature[y * this.W + x]) clear++;
    const s: Site = { ...r, id: this.nextId++, kind, need, delivered: {}, incoming: {}, work: 0, workNeeded: spec.workPerTile * area, clearTotal: clear };
    this.sites.push(s);
    this.paint(this.siteAt, r, s.id);
    this.version++;
    return s;
  }

  /** Removes a zone, stockpile or site covering a tile. Returns what was removed. */
  removeAt(i: number): string | null {
    const zid = this.zoneAt[i];
    if (zid >= 0) {
      const z = this.zones.find((q) => q.id === zid)!;
      this.zones.splice(this.zones.indexOf(z), 1);
      this.paint(this.zoneAt, z, -1);
      this.version++;
      return ZONE_INFO[z.kind].name;
    }
    const sid = this.siteAt[i];
    if (sid >= 0) {
      const s = this.sites.find((q) => q.id === sid)!;
      this.sites.splice(this.sites.indexOf(s), 1);
      this.paint(this.siteAt, s, -1);
      // Materials already delivered are dropped on the spot for hauling back.
      for (const [k, v] of Object.entries(s.delivered)) if (v) this.drop(s.y * this.W + s.x, Number(k), v);
      this.version++;
      return `${BUILDINGS[s.kind].name} construction`;
    }
    const pid = this.stockpileAt[i];
    if (pid >= 0) {
      const p = this.stockpiles.find((q) => q.id === pid)!;
      this.stockpiles.splice(this.stockpiles.indexOf(p), 1);
      this.paint(this.stockpileAt, p, -1);
      this.version++;
      return 'Stockpile';
    }
    return null;
  }

  private paint(layer: Int16Array, r: Rect, id: number): void {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) layer[y * this.W + x] = id;
  }

  zoneById(id: number): Zone | undefined {
    return this.zones.find((z) => z.id === id);
  }
  siteById(id: number): Site | undefined {
    return this.sites.find((s) => s.id === id);
  }
  buildingById(id: number): Building | undefined {
    return this.buildings.find((b) => b.id === id);
  }

  // ---------- goods ----------

  /** Space left on a stockpile tile for an item, counting promised deliveries. */
  spaceFor(i: number, it: Item): number {
    if (this.stockpileAt[i] < 0 || this.blockedForStorage(i)) return 0;
    const t = this.itemType[i];
    if (t !== Item.None && t !== it) return 0;
    if (t === Item.None && this.incoming[i] > 0 && this.pendingType[i] !== it) return 0;
    return TILE_CAPACITY - this.itemAmt[i] - this.incoming[i];
  }

  private blockedForStorage(i: number): boolean {
    const g = this.map.ground[i];
    return g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain || this.map.feature[i] !== Feature.None;
  }

  /** Nearest stockpile tile (by straight distance) with room for this item. */
  findStorage(fromX: number, fromY: number, it: Item): number {
    let best = -1;
    let bestD = Infinity;
    for (const s of this.stockpiles) {
      for (let y = s.y; y < s.y + s.h; y++) {
        for (let x = s.x; x < s.x + s.w; x++) {
          const i = y * this.W + x;
          if (this.spaceFor(i, it) <= 0) continue;
          // Prefer topping up a pile of the same item over starting a new one.
          const d = (x - fromX) ** 2 + (y - fromY) ** 2 - (this.itemType[i] === it ? 4 : 0);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  /** Nearest tile holding an item that isn't already spoken for. inStock: only stockpiles. */
  findItem(fromX: number, fromY: number, match: (it: number) => boolean, inStock: boolean): number {
    let best = -1;
    let bestD = Infinity;
    const scan = (i: number, x: number, y: number): void => {
      if (!match(this.itemType[i]) || this.itemAmt[i] <= this.outgoing[i]) return;
      const d = (x - fromX) ** 2 + (y - fromY) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    if (inStock) {
      for (const s of this.stockpiles) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) scan(y * this.W + x, x, y);
    } else {
      for (const i of this.loose) scan(i, i % this.W, Math.floor(i / this.W));
    }
    return best;
  }

  /** Tiles with goods lying outside any stockpile. */
  readonly loose = new Set<number>();

  findFood(fromX: number, fromY: number): number {
    return this.findItem(fromX, fromY, isFood, true);
  }

  /** Puts goods on a tile: stacks if the same kind, else spills to a free neighbour. */
  drop(i: number, it: number, amt: number): void {
    if (amt <= 0 || it === Item.None) return;
    const tryTile = (j: number): boolean => {
      if (j < 0 || j >= this.W * this.H) return false;
      const g = this.map.ground[j];
      if (g === Ground.DeepWater || g === Ground.Mountain) return false;
      if (this.itemType[j] !== Item.None && this.itemType[j] !== it) return false;
      if (this.stockpileAt[j] >= 0 && this.itemAmt[j] + amt + this.incoming[j] > TILE_CAPACITY) return false;
      this.itemType[j] = it;
      this.itemAmt[j] += amt;
      this.totals[it] += amt;
      if (this.stockpileAt[j] < 0) this.loose.add(j);
      return true;
    };
    if (tryTile(i)) return;
    for (let r = 1; r < 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = (i % this.W) + dx;
          const y = Math.floor(i / this.W) + dy;
          if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
          if (tryTile(y * this.W + x)) return;
        }
      }
    }
  }

  /** Takes up to amt goods from a tile; returns how many were taken. */
  take(i: number, amt: number): number {
    const n = Math.min(amt, this.itemAmt[i]);
    if (n <= 0) return 0;
    this.itemAmt[i] -= n;
    this.totals[this.itemType[i]] -= n;
    if (this.itemAmt[i] === 0) {
      this.itemType[i] = Item.None;
      this.loose.delete(i);
    }
    return n;
  }

  /** Stores goods into a stockpile tile (the delivery a hauler promised). */
  store(i: number, it: number, amt: number): number {
    const room = TILE_CAPACITY - this.itemAmt[i];
    if (this.stockpileAt[i] < 0 || (this.itemType[i] !== Item.None && this.itemType[i] !== it) || room <= 0) return 0;
    const n = Math.min(room, amt);
    this.itemType[i] = it;
    this.itemAmt[i] += n;
    this.totals[it] += n;
    return n;
  }

  foodTotal(): number {
    let n = 0;
    for (const f of FOODS) n += this.totals[f];
    return n;
  }

  // ---------- harvesting ----------

  /** What harvesting a tile gives right now, or null if nothing (bare bush, no feature). */
  harvestYield(i: number, kind: ZoneKind | 'clear'): { item: Item; amount: number; seconds: number; removes: boolean } | null {
    const f = this.map.feature[i] as Feature;
    if (!f) return null;
    const ripe = this.season === Season.Summer || this.season === Season.Autumn || this.map.biome.winter < 0.1;
    const grown = this.regrowDay[i] <= this.today;
    if (kind === 'logging' || kind === 'clear') {
      if (isTree(f)) return { item: Item.Wood, amount: f === Feature.DeadTree ? 2 : 4, seconds: 22, removes: true };
      if (kind === 'clear') {
        if (f === Feature.Boulder) return { item: Item.Stone, amount: 6, seconds: 25, removes: true };
        return { item: Item.None, amount: 0, seconds: 5, removes: true }; // bushes, reeds, ferns
      }
      return null;
    }
    if (kind === 'gathering') {
      if (f === Feature.BerryBush && ripe && grown) return { item: Item.Berries, amount: 4, seconds: 9, removes: false };
      if (f === Feature.FruitTree && ripe && grown) return { item: Item.Fruit, amount: 5, seconds: 12, removes: false };
      return null;
    }
    if (kind === 'quarry') {
      if (f === Feature.Boulder) return { item: Item.Stone, amount: 5, seconds: 20, removes: this.uses[i] >= 2 };
      if (f === Feature.StoneDeposit) return { item: Item.Stone, amount: 4, seconds: 18, removes: false };
      return null;
    }
    return null;
  }

  /** Applies a finished harvest to the land. Returns true if the map's look changed. */
  harvested(i: number, kind: ZoneKind | 'clear'): boolean {
    const y = this.harvestYield(i, kind);
    if (!y) return false;
    this.uses[i]++;
    if (y.removes) {
      this.map.feature[i] = Feature.None;
      this.uses[i] = 0;
      this.changedTiles.push(i);
      return true;
    }
    if (kind === 'gathering') this.regrowDay[i] = this.today + 15; // a season to regrow
    return false;
  }

  /** Nearest unclaimed tile in a zone that can be harvested now. */
  findHarvest(z: Zone, fromX: number, fromY: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let y = z.y; y < z.y + z.h; y++) {
      for (let x = z.x; x < z.x + z.w; x++) {
        const i = y * this.W + x;
        if (this.claimedBy[i] >= 0 || !this.map.feature[i]) continue;
        if (!this.harvestYield(i, z.kind)) continue;
        const d = (x - fromX) ** 2 + (y - fromY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** How many harvestable tiles a zone still has. */
  harvestLeft(z: Zone): number {
    let n = 0;
    for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) if (this.harvestYield(y * this.W + x, z.kind)) n++;
    return n;
  }

  // ---------- construction ----------

  siteStage(s: Site): 'clearing' | 'materials' | 'building' {
    if (this.siteFeaturesLeft(s) > 0) return 'clearing';
    for (const [k, v] of Object.entries(s.need)) if ((s.delivered[Number(k) as Item] ?? 0) < (v as number)) return 'materials';
    return 'building';
  }

  siteFeaturesLeft(s: Site): number {
    let n = 0;
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) if (this.map.feature[y * this.W + x]) n++;
    return n;
  }

  /** Materials still to be brought, not counting what is already on its way. */
  siteShortfall(s: Site, it: Item): number {
    return (s.need[it] ?? 0) - (s.delivered[it] ?? 0) - (s.incoming[it] ?? 0);
  }

  siteProgress(s: Site): { cleared: number; materials: number; construction: number } {
    const left = this.siteFeaturesLeft(s);
    let need = 0;
    let got = 0;
    for (const [k, v] of Object.entries(s.need)) {
      need += v as number;
      got += Math.min(v as number, s.delivered[Number(k) as Item] ?? 0);
    }
    return {
      cleared: s.clearTotal ? 1 - left / s.clearTotal : 1,
      materials: need ? got / need : 1,
      construction: Math.min(1, s.work / s.workNeeded),
    };
  }

  /** Turns a finished site into a building. */
  complete(s: Site): Building {
    this.sites.splice(this.sites.indexOf(s), 1);
    this.paint(this.siteAt, s, -1);
    const beds: Bed[] = [];
    // Beds along the walls, two tiles of floor per bed.
    const count = Math.floor((s.w * s.h) / 2);
    const spots: Array<{ x: number; y: number }> = [];
    for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) spots.push({ x, y });
    const cx = s.x + (s.w - 1) / 2;
    const cy = s.y + (s.h - 1) / 2;
    // Edge tiles first (beds against walls), leaving the door tile and the middle free.
    const door = { x: s.x + Math.floor(s.w / 2), y: s.y + s.h - 1 };
    spots.sort((a, b) => Math.max(Math.abs(b.x - cx) / s.w, Math.abs(b.y - cy) / s.h) - Math.max(Math.abs(a.x - cx) / s.w, Math.abs(a.y - cy) / s.h));
    for (const p of spots) {
      if (beds.length >= count) break;
      if (p.x === door.x && p.y >= door.y - 1) continue;
      beds.push({ x: p.x + 0.5, y: p.y + 0.5, owner: -1 });
    }
    const b: Building = { id: s.id, kind: s.kind, x: s.x, y: s.y, w: s.w, h: s.h, beds, door };
    this.buildings.push(b);
    this.paint(this.buildingAt, s, b.id);
    this.version++;
    return b;
  }

  /** Recounts all stored goods (used after loading or as a safety net). */
  recount(): void {
    this.totals.fill(0);
    for (let i = 0; i < this.itemAmt.length; i++) if (this.itemAmt[i]) this.totals[this.itemType[i]] += this.itemAmt[i];
  }
}

