import { AnimatedSprite, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { hash2 } from '../core/rng';
import { type Building, type Colony, type Rect, type Site, ZONE_INFO, isWalledKind, layoutHouse, layoutPen, sitePlan } from '../sim/colony';
import { type RoomPlan, wallOf } from '../sim/rooms';
import { Item } from '../sim/items';
import { Season } from '../sim/time';
import { ART_SCALE, cropTextures, flameTextures, flowerBedTexture, fountainTexture, statueTexture, houseTextures, penTextures, torchTexture, wallSegments, wellTexture, type WallSeg } from './buildingArt';
import { goodsArt } from './colonyArt';
import type { Light, LightEngine } from './lighting';
import { TILE } from './tileArt';

const BLUEPRINT = 0x5aa8ff;

interface HouseView {
  key: string;
  floor: Sprite;
  walls: Sprite;
  lights: Light[];
  segs: WallSeg[];
  mask?: Graphics;
  flame?: AnimatedSprite;
}

/**
 * Draws what the settlement has marked and built. Three layers: the ground layer (zones, fields,
 * floors and furniture, stockpiles), the wall layer above the moving shadows, and an overlay for
 * placing and editing. Houses and torches also hang their lights in the light engine.
 */
export class ColonyRenderer {
  readonly ground = new Container();
  readonly wallLayer = new Container();
  readonly overlay = new Container();
  /** The outline of what you are placing. */
  readonly preview = new Graphics();
  private readonly handles = new Graphics();
  private readonly areas = new Graphics();
  private readonly farms = new Container();
  private readonly floors = new Container();
  private readonly blueprints = new Graphics();
  private readonly piles = new Container();
  private readonly pileSprites: Sprite[] = [];
  private readonly cropSprites: Sprite[] = [];
  private readonly crops: Texture[][][];
  private readonly views = new Map<number, HouseView>();
  private readonly flames: Texture[];
  private readonly torchTex: Texture;
  /** Decorations, shared by every copy; flower beds have a winter look. */
  private readonly decorTex: Record<string, Texture>;
  private readonly bareFlowers: Texture;
  /** Whether flower beds are drawn bare, to notice when the season turns. */
  private winterLook = false;
  private readonly wellTex: Texture;
  private version = -1;
  private cropVersion = -1;
  private pileTimer = 0;
  private siteTimer = 0;
  private lastView = '';
  /** A site being edited: corner handles are shown on it. */
  selectedSite = -1;
  /** What a tap on the selected site changes, to highlight: doors, machines or shelves. */
  editMode: 'doors' | 'machines' | 'shelves' | null = null;
  /** All wall pieces, in world pixels, for shadows. */
  wallSegs: WallSeg[] = [];
  /** Small things that cast shadows (torch stands). */
  props: Array<{ x: number; y: number; height: number; radius: number }> = [];

  constructor(
    private readonly colony: Colony,
    private readonly lights: LightEngine,
  ) {
    this.ground.addChild(this.areas, this.farms, this.floors, this.blueprints, this.piles);
    this.overlay.addChild(this.preview, this.handles);
    this.crops = cropTextures();
    this.flames = flameTextures();
    this.torchTex = torchTexture();
    this.decorTex = { flowers: flowerBedTexture(false), statue: statueTexture(), fountain: fountainTexture() };
    this.bareFlowers = flowerBedTexture(true);
    this.wellTex = wellTexture();
  }

  update(dt: number, view: { x: number; y: number; w: number; h: number }, zoom: number, lit: boolean): void {
    const winter = this.colony.season === Season.Winter;
    if (this.version !== this.colony.version || winter !== this.winterLook) {
      this.version = this.colony.version;
      this.winterLook = winter;
      this.drawAreas();
      this.syncBuildings();
      this.siteTimer = 0;
      this.cropVersion = -1;
    }
    this.siteTimer -= dt;
    if (this.siteTimer <= 0) {
      this.siteTimer = 0.4;
      this.drawSites();
    }
    const vkey = `${Math.round(view.x / 32)},${Math.round(view.y / 32)},${Math.round(view.w / 32)}`;
    this.pileTimer -= dt;
    if (this.pileTimer <= 0 || vkey !== this.lastView || this.cropVersion !== this.colony.cropVersion) {
      this.pileTimer = 0.25;
      this.lastView = vkey;
      this.cropVersion = this.colony.cropVersion;
      this.drawPiles(view);
      this.drawFarms(view);
    }
    for (const v of this.views.values()) if (v.flame) v.flame.visible = lit;
    this.areas.alpha = zoom < 0.6 ? 0.7 : 1;
    this.drawHandles(zoom);
  }

  // ---------- zones and stockpiles ----------

  private drawAreas(): void {
    const g = this.areas;
    g.clear();
    const c = this.colony;
    for (const z of c.zones) {
      const col = ZONE_INFO[z.kind].color;
      const r = px(z);
      g.rect(r.x, r.y, r.w, r.h).fill({ color: col, alpha: z.kind === 'farm' ? 0.08 : 0.12 });
      dashedRect(g, r, col, 0.85);
      for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) g.circle(x, y, 1.6).fill({ color: col, alpha: 0.95 });
    }
    // Planned roads: pale marks where builders will lay them, stone ones grey.
    const W = this.colony.W;
    for (const i of c.roadTodo) {
      const x = (i % W) * TILE;
      const y = Math.floor(i / W) * TILE;
      const stone = c.roadPlan[i] === 2;
      g.rect(x + 1, y + 1, TILE - 2, TILE - 2).fill({ color: stone ? 0x9a948a : 0xa88a5a, alpha: 0.32 });
      g.rect(x + 1.5, y + 1.5, TILE - 3, TILE - 3).stroke({ width: 0.6, color: stone ? 0xd8d4cc : 0xd8b878, alpha: 0.6 });
    }
    for (const s of c.stockpiles) {
      if (s.shelf) continue;
      const r = px(s);
      g.rect(r.x, r.y, r.w, r.h).fill({ color: 0x2a1e12, alpha: 0.3 });
      for (let x = s.x; x <= s.x + s.w; x++) g.moveTo(x * TILE, r.y).lineTo(x * TILE, r.y + r.h);
      for (let y = s.y; y <= s.y + s.h; y++) g.moveTo(r.x, y * TILE).lineTo(r.x + r.w, y * TILE);
      g.stroke({ width: 0.5, color: 0xd8b878, alpha: 0.35 });
      g.rect(r.x, r.y, r.w, r.h).stroke({ width: 1, color: 0xd8b878, alpha: 0.9 });
    }
  }

  // ---------- houses, sites and torches ----------

  /** Makes sure every building and site has its sprites and lights, and drops stale ones. */
  private syncBuildings(): void {
    const c = this.colony;
    const live = new Set<number>();
    const add = (id: number, r: Rect & { kind: string; rot: Building['rot'] }, site: Site | null, b: Building | null): void => {
      live.add(id);
      const sig = site && isWalledKind(site.kind) ? sitePlan(site).sig : `${b?.plan?.sig ?? ''}m${b?.material ?? 0}b${b?.beds.map((q) => q.tier).join('') ?? ''}`;
      const key = `${r.kind}${r.kind === 'flowers' && this.winterLook ? 'w' : ''}${r.x},${r.y},${r.w},${r.h},${r.rot},${site ? 's' : 'b'}${sig}`;
      const old = this.views.get(id);
      if (old && old.key === key) return;
      if (old) this.dropView(id);
      const v = r.kind === 'torch' ? this.makeTorch(r, !!site) : r.kind === 'well' ? this.makeWell(r, !!site) : r.kind in this.decorTex ? this.makeDecor(r, !!site) : r.kind === 'pen' ? this.makePen(id, r, site) : this.makeHouse(id, r, site, b);
      v.key = key;
      this.views.set(id, v);
    };
    for (const s of c.sites) if (!s.upgrade) add(s.id, s, s, null);
    for (const b of c.buildings) add(b.id, b, null, b);
    for (const id of [...this.views.keys()]) if (!live.has(id)) this.dropView(id);
    this.wallSegs = [];
    this.props = [];
    for (const [id, v] of this.views) {
      const b = c.buildingById(id);
      if (b) this.wallSegs.push(...v.segs);
      if (b?.kind === 'torch') this.props.push({ x: (b.x + 0.5) * TILE, y: (b.y + 0.5) * TILE + 2, height: 1.1, radius: 1.5 });
      if (b?.kind === 'statue') this.props.push({ x: (b.x + 0.5) * TILE, y: (b.y + 0.5) * TILE, height: 1.4, radius: 3 });
      if (b?.kind === 'fountain') this.props.push({ x: (b.x + 0.5) * TILE, y: (b.y + 0.5) * TILE, height: 0.5, radius: 5 });
      if (b?.kind === 'well') this.props.push({ x: (b.x + 0.5) * TILE, y: (b.y + 0.5) * TILE, height: 0.7, radius: 4 });
    }
  }

  private makeHouse(id: number, r: Rect & { rot: Building['rot']; kind: string }, site: Site | null, b: Building | null): HouseView {
    const lay: RoomPlan = b?.plan ? { ...b.plan, beds: b.beds, table: b.table } : site ? sitePlan(site) : (layoutHouse(r, r.rot) as RoomPlan);
    const tex = houseTextures(r, lay, r.rot, id * 7919, r.kind, b?.material ?? 0);
    const floor = new Sprite(tex.floor);
    const walls = new Sprite(tex.walls);
    floor.position.set(r.x * TILE, r.y * TILE);
    walls.position.set(r.x * TILE, r.y * TILE);
    floor.scale.set(1 / ART_SCALE);
    walls.scale.set(1 / ART_SCALE);
    this.floors.addChild(floor);
    this.wallLayer.addChild(walls);
    // A training yard's or market's fence is low: it casts no wall shadow.
    const v: HouseView = { key: '', floor, walls, lights: [], segs: r.kind === 'training' || r.kind === 'market' || r.kind === 'grave' ? [] : wallSegments(r, lay.doors, r.rot) };
    if (site) {
      // Under construction: the floor appears as work goes on; walls rise faintly.
      const mask = new Graphics();
      this.floors.addChild(mask);
      floor.mask = mask;
      v.mask = mask;
      walls.alpha = 0;
      v.segs = [];
    } else {
      if (lay.hearth) {
        v.lights.push(this.lights.add({ x: (lay.hearth.x + 0.5) * TILE, y: (lay.hearth.y + 0.5) * TILE, radius: Math.max(r.w, r.h) * TILE * 0.9, color: 0xffb070, intensity: 0.95, flicker: 1, seed: id }));
      }
      // A lantern by each door outside, and candlelight inside fine rooms.
      lay.doors.forEach((d, k) => {
        const out = d.rot === 0 ? [0, 1] : d.rot === 1 ? [-1, 0] : d.rot === 2 ? [0, -1] : [1, 0];
        v.lights.push(this.lights.add({ x: (d.x + 0.5 + out[0] * 0.7) * TILE, y: (d.y + 0.5 + out[1] * 0.7) * TILE, radius: 3.2 * TILE, color: 0xffc888, intensity: 0.75, flicker: 0.4, seed: id + 5 + k }));
      });
      for (const f of lay.furniture) {
        if (f.kind === 'candles') v.lights.push(this.lights.add({ x: (f.x + 0.5) * TILE, y: (f.y + 0.5) * TILE, radius: 2.6 * TILE, color: 0xffd090, intensity: 0.7, flicker: 0.7, seed: id + f.x * 3 + f.y }));
      }
    }
    return v;
  }

  private makePen(id: number, r: Rect & { rot: Building['rot'] }, site: Site | null): HouseView {
    const tex = penTextures(r, layoutPen(r, r.rot), r.rot, id * 7919);
    const floor = new Sprite(tex.floor);
    const walls = new Sprite(tex.walls);
    for (const sp of [floor, walls]) {
      sp.position.set(r.x * TILE, r.y * TILE);
      sp.scale.set(1 / ART_SCALE);
    }
    this.floors.addChild(floor);
    this.wallLayer.addChild(walls);
    // Fences are low: they cast no wall shadow.
    const v: HouseView = { key: '', floor, walls, lights: [], segs: [] };
    if (site) {
      const mask = new Graphics();
      this.floors.addChild(mask);
      floor.mask = mask;
      v.mask = mask;
      walls.alpha = 0;
    }
    return v;
  }

  private makeTorch(r: Rect, planned: boolean): HouseView {
    const floor = new Sprite(this.torchTex);
    floor.position.set(r.x * TILE, r.y * TILE);
    floor.scale.set(1 / ART_SCALE);
    floor.alpha = planned ? 0.35 : 1;
    const walls = new Sprite();
    this.wallLayer.addChild(floor, walls);
    const v: HouseView = { key: '', floor, walls, lights: [], segs: [] };
    if (!planned) {
      const flame = new AnimatedSprite(this.flames);
      flame.anchor.set(0.5, 1);
      flame.scale.set(1 / ART_SCALE);
      flame.position.set((r.x + 0.5) * TILE, r.y * TILE + 5);
      flame.animationSpeed = 0.18;
      flame.play();
      this.wallLayer.addChild(flame);
      v.flame = flame;
      v.lights.push(this.lights.add({ x: (r.x + 0.5) * TILE, y: r.y * TILE + 2, radius: 6.5 * TILE, color: 0xffa860, intensity: 1, flicker: 1, seed: r.x * 31 + r.y }));
    }
    return v;
  }

  private makeDecor(r: Rect & { kind: string }, planned: boolean): HouseView {
    const floor = new Sprite(r.kind === 'flowers' && this.winterLook ? this.bareFlowers : this.decorTex[r.kind]);
    floor.position.set(r.x * TILE, r.y * TILE);
    floor.scale.set(1 / ART_SCALE);
    floor.alpha = planned ? 0.35 : 1;
    const walls = new Sprite();
    this.wallLayer.addChild(floor, walls);
    return { key: '', floor, walls, lights: [], segs: [] };
  }

  private makeWell(r: Rect, planned: boolean): HouseView {
    const floor = new Sprite(this.wellTex);
    floor.position.set(r.x * TILE, r.y * TILE);
    floor.scale.set(1 / ART_SCALE);
    floor.alpha = planned ? 0.35 : 1;
    const walls = new Sprite();
    this.wallLayer.addChild(floor, walls);
    return { key: '', floor, walls, lights: [], segs: [] };
  }

  private isSharedDecor(t: Texture): boolean {
    return t === this.bareFlowers || Object.values(this.decorTex).includes(t);
  }

  private dropView(id: number): void {
    const v = this.views.get(id);
    if (!v) return;
    const own = (sp: Sprite): void => (sp.texture && sp.texture !== this.torchTex && sp.texture !== this.wellTex && !this.isSharedDecor(sp.texture) && sp.texture.label !== 'EMPTY' ? sp.destroy({ texture: true, textureSource: true }) : sp.destroy());
    own(v.floor);
    own(v.walls);
    v.mask?.destroy();
    v.flame?.destroy();
    for (const l of v.lights) this.lights.remove(l);
    this.views.delete(id);
  }

  private drawSites(): void {
    const g = this.blueprints;
    g.clear();
    const c = this.colony;
    for (const s of c.sites) {
      const r = px(s);
      if (s.upgrade) {
        // Work on a finished building: new walls get scaffolding; bed refits show nothing.
        if (s.upgrade.material !== undefined) {
          g.rect(r.x - 1.5, r.y - 1.5, r.w + 3, r.h + 3).stroke({ width: 1, color: 0xc8a060, alpha: 0.85 });
          for (let x = r.x; x <= r.x + r.w; x += TILE) g.moveTo(x - 1.5, r.y - 1.5).lineTo(x + 1.5, r.y + 1.5);
          g.stroke({ width: 0.75, color: 0x8a6a3a, alpha: 0.8 });
        }
        continue;
      }
      const p = c.siteProgress(s);
      const v = this.views.get(s.id);
      if (s.kind === 'torch' || s.kind === 'well' || s.kind in this.decorTex) {
        g.rect(r.x + 2, r.y + 2, r.w - 4, r.h - 4).stroke({ width: 1, color: BLUEPRINT, alpha: 0.9 });
        continue;
      }
      g.rect(r.x, r.y, r.w, r.h).fill({ color: BLUEPRINT, alpha: 0.12 });
      for (let x = s.x + 1; x < s.x + s.w; x++) g.moveTo(x * TILE, r.y).lineTo(x * TILE, r.y + r.h);
      for (let y = s.y + 1; y < s.y + s.h; y++) g.moveTo(r.x, y * TILE).lineTo(r.x + r.w, y * TILE);
      g.stroke({ width: 0.5, color: BLUEPRINT, alpha: 0.45 });
      if (v?.mask) {
        // The finished floor is revealed from the door side as the building goes up.
        const rows = Math.ceil(s.h * TILE * p.construction);
        v.mask.clear();
        if (rows > 0) v.mask.rect(r.x, r.y + r.h - rows, r.w, rows).fill(0xffffff);
        v.floor.visible = rows > 0;
        v.walls.alpha = p.construction > 0 ? 0.25 + 0.6 * p.construction : 0;
      }
      // Planned walls and the door, in blueprint lines.
      if (s.kind === 'pen') {
        const pl = layoutPen(s, s.rot);
        for (const w of wallSegments(s, pl.gate, s.rot, 3)) g.rect(w.x, w.y, w.w, w.h).stroke({ width: 0.8, color: BLUEPRINT, alpha: 0.95 });
        g.rect(pl.trough.x * TILE + 3, pl.trough.y * TILE + 5, TILE - 6, TILE - 10).stroke({ width: 0.6, color: BLUEPRINT, alpha: 0.7 });
      }
      const lay = isWalledKind(s.kind) ? sitePlan(s) : (layoutHouse(s, s.rot) as RoomPlan);
      if (isWalledKind(s.kind)) for (const w of wallSegments(s, lay.doors, s.rot)) g.rect(w.x, w.y, w.w, w.h).stroke({ width: 0.8, color: BLUEPRINT, alpha: 0.95 });
      if (s.kind === 'house' && p.construction < 0.05) {
        for (const b of lay.beds) {
          const vert = b.facing === 0 || b.facing === 2;
          g.rect(b.x * TILE - (vert ? 5 : 7), b.y * TILE - (vert ? 7 : 5), vert ? 10 : 14, vert ? 14 : 10).stroke({ width: 0.6, color: BLUEPRINT, alpha: 0.7 });
        }
        if (lay.hearth) g.circle((lay.hearth.x + 0.5) * TILE, (lay.hearth.y + 0.5) * TILE, 5).stroke({ width: 0.6, color: BLUEPRINT, alpha: 0.7 });
      }
      if (isWalledKind(s.kind) && s.kind !== 'house' && p.construction < 0.05) {
        for (const st of lay.stations ?? []) g.rect(st.x * TILE + 2, st.y * TILE + 2, TILE - 4, TILE - 4).stroke({ width: 0.6, color: BLUEPRINT, alpha: 0.7 });
        for (const q of lay.shelves) g.rect(q.x * TILE + 1.5, q.y * TILE + 1.5, TILE - 3, TILE - 3).stroke({ width: 0.5, color: 0xd8b878, alpha: 0.75 });
        if (lay.hearth) g.circle((lay.hearth.x + 0.5) * TILE, (lay.hearth.y + 0.5) * TILE, 5).stroke({ width: 0.6, color: BLUEPRINT, alpha: 0.7 });
      }
      // Delivered materials stacked in a corner, so you can see them arrive.
      const wood = s.delivered[Item.Wood] ?? 0;
      const stone = s.delivered[Item.Stone] ?? 0;
      if (p.construction < 1 && (wood || stone)) {
        const n = Math.min(6, Math.ceil(wood / 6));
        for (let k = 0; k < n; k++) g.rect(r.x + 5, r.y + 5 + k * 2, 9, 1.6).fill(k % 2 ? 0x7a5030 : 0x9a6a3c);
        const m = Math.min(4, Math.ceil(stone / 4));
        for (let k = 0; k < m; k++) g.rect(r.x + 16 + (k % 2) * 4, r.y + 6 + Math.floor(k / 2) * 4, 3.5, 3).fill(0xa8a49a);
      }
    }
  }

  /** Corner handles on a site being edited. Their size stays the same on screen. */
  private drawHandles(zoom: number): void {
    const g = this.handles;
    g.clear();
    const s = this.selectedSite >= 0 ? this.colony.siteById(this.selectedSite) : undefined;
    if (!s || s.work > 0) return;
    const r = px(s);
    const rad = 7 / zoom;
    g.rect(r.x, r.y, r.w, r.h).stroke({ width: 2 / zoom, color: 0xffffff, alpha: 0.9 });
    if (this.editMode && isWalledKind(s.kind)) this.drawEditable(g, s, zoom);
    for (const [x, y] of this.corners(s)) {
      g.circle(x, y, rad).fill({ color: 0x1a2a3a, alpha: 0.9 });
      g.circle(x, y, rad).stroke({ width: 2 / zoom, color: 0x8ac4ff });
    }
  }

  /** In an edit mode, marks the tiles a tap can change and what is there now. */
  private drawEditable(g: Graphics, s: Site, zoom: number): void {
    const plan = sitePlan(s);
    const mode = this.editMode;
    const col = mode === 'doors' ? 0x7fe07f : mode === 'machines' ? 0x8ac4ff : 0xe8c878;
    const lw = 1.2 / zoom;
    const has = new Set<number>();
    if (mode === 'doors') for (const d of plan.doors) has.add(d.y * 4096 + d.x);
    else if (mode === 'machines') for (const st of plan.stations) has.add(st.y * 4096 + st.x);
    else for (const q of plan.shelves) has.add(q.y * 4096 + q.x);
    for (let y = s.y; y < s.y + s.h; y++) {
      for (let x = s.x; x < s.x + s.w; x++) {
        const on = has.has(y * 4096 + x);
        const wall = wallOf(s, x, y) !== -1;
        if (!on && mode !== 'shelves' && !wall) continue;
        if (on) g.rect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4).fill({ color: col, alpha: 0.45 }).stroke({ width: lw * 1.5, color: col, alpha: 1 });
        else g.rect(x * TILE + 3, y * TILE + 3, TILE - 6, TILE - 6).stroke({ width: lw, color: col, alpha: 0.45 });
      }
    }
  }

  /** Corner points of a site, world pixels: top-left, top-right, bottom-left, bottom-right. */
  corners(r: Rect): Array<[number, number]> {
    const p = px(r);
    return [
      [p.x, p.y],
      [p.x + p.w, p.y],
      [p.x, p.y + p.h],
      [p.x + p.w, p.y + p.h],
    ];
  }

  // ---------- goods and fields ----------

  private drawPiles(view: { x: number; y: number; w: number; h: number }): void {
    const c = this.colony;
    const art = goodsArt();
    const W = c.W;
    const tx0 = Math.max(0, Math.floor(view.x / TILE) - 1);
    const ty0 = Math.max(0, Math.floor(view.y / TILE) - 1);
    const tx1 = Math.min(W - 1, Math.ceil((view.x + view.w) / TILE) + 1);
    const ty1 = Math.min(c.H - 1, Math.ceil((view.y + view.h) / TILE) + 1);
    let n = 0;
    const show = (i: number): void => {
      const x = i % W;
      const y = Math.floor(i / W);
      if (x < tx0 || x > tx1 || y < ty0 || y > ty1 || !c.itemAmt[i]) return;
      let s = this.pileSprites[n];
      if (!s) {
        s = new Sprite();
        this.pileSprites.push(s);
        this.piles.addChild(s);
      }
      s.texture = art.pile(c.itemType[i], c.itemAmt[i]);
      s.position.set(x * TILE, y * TILE);
      s.visible = true;
      n++;
    };
    for (const sp of c.stockpiles) {
      for (let y = Math.max(sp.y, ty0); y < Math.min(sp.y + sp.h, ty1 + 1); y++) {
        for (let x = Math.max(sp.x, tx0); x < Math.min(sp.x + sp.w, tx1 + 1); x++) show(y * W + x);
      }
    }
    for (const i of c.loose) show(i);
    // Headstones on the filled plots, and the unburied dead under their shrouds.
    const sprite = (tex: Texture, x: number, y: number): void => {
      if (x < tx0 - 1 || x > tx1 + 1 || y < ty0 - 1 || y > ty1 + 1) return;
      let s = this.pileSprites[n];
      if (!s) {
        s = new Sprite();
        this.pileSprites.push(s);
        this.piles.addChild(s);
      }
      s.texture = tex;
      s.position.set(x * TILE, y * TILE);
      s.visible = true;
      n++;
    };
    for (const b of c.buildings) {
      if (!b.graves || !b.shop) continue;
      b.graves.forEach((g, k) => {
        const st = b.shop!.stations[k];
        if (g !== null && st) sprite(art.headstone(hash2(st.x, st.y, 5)), st.x, st.y);
      });
    }
    for (const q of c.bodies) if (!this.carried(q.carrier)) sprite(art.body, q.x - 0.5, q.y - 0.5);
    for (let k = n; k < this.pileSprites.length; k++) this.pileSprites[k].visible = false;
  }

  /** Is this body on someone's shoulders (drawn with them) rather than lying on the ground? */
  carried: (person: number) => boolean = () => false;

  private drawFarms(view: { x: number; y: number; w: number; h: number }): void {
    const c = this.colony;
    const W = c.W;
    let n = 0;
    const vx0 = Math.floor(view.x / TILE) - 1;
    const vy0 = Math.floor(view.y / TILE) - 1;
    const vx1 = Math.ceil((view.x + view.w) / TILE) + 1;
    const vy1 = Math.ceil((view.y + view.h) / TILE) + 1;
    for (const z of c.zones) {
      if (z.kind !== 'farm') continue;
      for (let y = Math.max(z.y, vy0); y < Math.min(z.y + z.h, vy1); y++) {
        for (let x = Math.max(z.x, vx0); x < Math.min(z.x + z.w, vx1); x++) {
          const i = y * W + x;
          const crop = c.crop[i];
          if (!crop) continue;
          const g = c.growth[i];
          const stage = crop === 1 ? 0 : g >= 1 ? 5 : 1 + Math.min(3, Math.floor(g * 4));
          let s = this.cropSprites[n];
          if (!s) {
            s = new Sprite();
            s.scale.set(1 / ART_SCALE);
            this.cropSprites.push(s);
            this.farms.addChild(s);
          }
          s.texture = this.crops[crop === 1 ? 0 : c.cropType[i]][stage][Math.floor(hash2(x, y, 17) * 3)];
          // Worn-out soil looks pale and dry.
          const k = Math.max(0, Math.min(1, (1 - c.soil[i]) / 0.75));
          s.tint = (Math.round(255 - 40 * k) << 16) | (Math.round(255 - 52 * k) << 8) | Math.round(255 - 70 * k);
          // Blighted plants wither brown and grey.
          if (c.blight[i]) s.tint = 0xd8a04a;
          s.position.set(x * TILE, y * TILE);
          s.visible = true;
          n++;
        }
      }
    }
    for (let k = n; k < this.cropSprites.length; k++) this.cropSprites[k].visible = false;
  }

  /** The area being placed: green if allowed, red if not. */
  showPreview(r: Rect | null, ok: boolean, kind: 'zone' | 'stockpile' | 'house' | 'pen' | 'remove', zoneColor = 0xffffff, rot: Building['rot'] = 0): void {
    const g = this.preview;
    g.clear();
    if (!r) return;
    const p = px(r);
    const col = !ok ? 0xe05040 : kind === 'house' || kind === 'pen' ? BLUEPRINT : kind === 'remove' ? 0xe08040 : kind === 'stockpile' ? 0xd8b878 : zoneColor;
    g.rect(p.x, p.y, p.w, p.h).fill({ color: col, alpha: 0.22 });
    if ((kind === 'house' || kind === 'pen') && ok && r.w > 1) {
      const lay = layoutHouse(r, rot);
      for (const w of wallSegments(r, lay.door, rot, kind === 'pen' ? 3 : undefined)) g.rect(w.x, w.y, w.w, w.h).fill({ color: col, alpha: 0.55 });
      // Arrow through the door.
      const d = lay.door;
      const cx = (d.x + 0.5) * TILE;
      const cy = (d.y + 0.5) * TILE;
      const out = rot === 0 ? [0, 1] : rot === 1 ? [-1, 0] : rot === 2 ? [0, -1] : [1, 0];
      g.moveTo(cx - out[0] * 4, cy - out[1] * 4).lineTo(cx + out[0] * 12, cy + out[1] * 12).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
    }
    g.rect(p.x, p.y, p.w, p.h).stroke({ width: 1.5, color: col, alpha: 1 });
  }
}

function px(r: Rect): Rect {
  return { x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE };
}

function dashedRect(g: Graphics, r: Rect, color: number, alpha: number): void {
  const dash = 4;
  const gap = 3;
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e);
    }
  };
  line(r.x, r.y, r.x + r.w, r.y);
  line(r.x + r.w, r.y, r.x + r.w, r.y + r.h);
  line(r.x + r.w, r.y + r.h, r.x, r.y + r.h);
  line(r.x, r.y + r.h, r.x, r.y);
  g.stroke({ width: 1, color, alpha });
}
