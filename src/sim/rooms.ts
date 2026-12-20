import type { Bed, Facing, Rect, Rotation, Station } from './colony';

/**
 * Room planning. The player decides the big things in a building (where its doors are, where the
 * machines, cells or counters stand, where a storehouse's shelves go, and how well it is furnished);
 * everything else (beds, the hearth, tables, chairs, chests, plants, hangings) is put wherever suits
 * that kind of room best, around those choices.
 */

/** A door in a wall. rot says which wall, as for a building's rotation: 0 bottom, 1 left, 2 top, 3 right. */
export interface Door {
  x: number;
  y: number;
  rot: Rotation;
}

export type FurnKind = 'storage' | 'chest' | 'cupboard' | 'chair' | 'plant' | 'tapestry' | 'candles' | 'worktable' | 'barrels' | 'bench' | 'bookcase';

/** A piece of furniture or decoration, placed automatically. facing: the wall it backs onto. */
export interface Furn {
  kind: FurnKind;
  x: number;
  y: number;
  facing: Facing;
}

/** What the player has chosen for a room. Machines and shelves left null are placed automatically. */
export interface RoomChoice extends Rect {
  kind: string;
  rot: Rotation;
  doors?: Door[];
  machines?: Array<{ x: number; y: number }> | null;
  shelves?: Array<{ x: number; y: number }> | null;
  furnish?: number;
}

/** Everything inside a room, worked out from the player's choices. */
export interface RoomPlan {
  door: { x: number; y: number };
  doors: Door[];
  beds: Bed[];
  hearth: { x: number; y: number; facing: Facing } | null;
  table: { x: number; y: number; w: number; h: number } | null;
  stations: Station[];
  shelves: Array<{ x: number; y: number }>;
  furniture: Furn[];
  furnish: number;
  /** How pleasant and well-made the room is, 0 to 1. */
  quality: number;
  /** Changes whenever anything in the plan does, for redrawing. */
  sig: string;
}

export const FURNISH_NAMES = ['Plain', 'Comfortable', 'Fine'];
/** Rooms that can be furnished better (not storehouses or jails). */
export const furnishable = (kind: string): boolean =>
  kind === 'house' || kind === 'brewery' || kind === 'weaver' || kind === 'trade' || kind === 'watch' || kind === 'library' || kind === 'lab' ||
  kind === 'carpenter' || kind === 'tannery' || kind === 'smithy' || kind === 'kiln' || kind === 'barracks' || kind === 'bath' || kind === 'eatery' || kind === 'tavern' || kind === 'hospital';
/** What a machine is called in each kind of building. */
export const MACHINE_NAMES: Record<string, [string, string]> = {
  brewery: ['vat', 'vats'],
  weaver: ['loom', 'looms'],
  trade: ['counter', 'counters'],
  watch: ['weapon rack', 'weapon racks'],
  jail: ['cell', 'cells'],
  library: ['desk', 'desks'],
  lab: ['lab table', 'lab tables'],
  carpenter: ['workbench', 'workbenches'],
  tannery: ['tanning vat', 'tanning vats'],
  smithy: ['anvil', 'anvils'],
  kiln: ['brick mould', 'brick moulds'],
  barracks: ['weapon rack', 'weapon racks'],
  training: ['training dummy', 'training dummies'],
  bath: ['tub', 'tubs'],
  market: ['stall', 'stalls'],
  eatery: ['table', 'tables'],
  hospital: ['sickbed', 'sickbeds'],
  grave: ['plot', 'plots'],
  tavern: ['table', 'tables'],
};
export const MAX_DOORS = 3;

/** The door a building gets by default: the middle of the wall its rotation names. */
export function defaultDoor(r: Rect, rot: Rotation): Door {
  const midX = r.x + Math.floor(r.w / 2);
  const midY = r.y + Math.floor(r.h / 2);
  const p = rot === 0 ? { x: midX, y: r.y + r.h - 1 } : rot === 1 ? { x: r.x, y: midY } : rot === 2 ? { x: midX, y: r.y } : { x: r.x + r.w - 1, y: midY };
  return { ...p, rot };
}

/** Which wall a tile is in (as a door rotation), or -1 for corners and the inside. */
export function wallOf(r: Rect, x: number, y: number): Rotation | -1 {
  const top = y === r.y;
  const bottom = y === r.y + r.h - 1;
  const left = x === r.x;
  const right = x === r.x + r.w - 1;
  if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return -1;
  if ((top || bottom) && (left || right)) return -1;
  if (bottom) return 0;
  if (left) return 1;
  if (top) return 2;
  if (right) return 3;
  return -1;
}

const OUT: Record<Rotation, [number, number]> = { 0: [0, 1], 1: [-1, 0], 2: [0, -1], 3: [1, 0] };
/** The tile just outside a door. */
export function outside(d: Door): { x: number; y: number } {
  return { x: d.x + OUT[d.rot][0], y: d.y + OUT[d.rot][1] };
}
/** The tile just inside a door. */
export function inside(d: Door): { x: number; y: number } {
  return { x: d.x - OUT[d.rot][0], y: d.y - OUT[d.rot][1] };
}

/** The wall a station on an edge tile backs onto (0 up, 1 right, 2 down, 3 left), or -1. */
function backWall(r: Rect, x: number, y: number): Facing | -1 {
  const w = wallOf(r, x, y);
  return w === -1 ? -1 : w === 0 ? 2 : w === 1 ? 3 : w === 2 ? 0 : 1;
}
const INWARD: Record<Facing, [number, number]> = { 0: [0, 1], 1: [-1, 0], 2: [0, -1], 3: [1, 0] };

/** Most machines a building of this size can hold. */
export function maxMachines(kind: string, r: Rect): number {
  const area = r.w * r.h;
  if (kind === 'trade') return 1;
  if (kind === 'jail') return Math.max(1, Math.floor(area / 3));
  if (kind === 'watch') return Math.max(1, Math.min(4, Math.floor(area / 5)));
  // Stalls go round the edge of a market, a tile apart.
  if (kind === 'market') return Math.max(1, Math.min(24, Math.floor((r.w + r.h - 4) * 0.9)));
  if (kind === 'eatery' || kind === 'tavern') return Math.max(1, Math.min(16, Math.floor(area / 2.5)));
  if (kind === 'hospital') return Math.max(1, Math.min(12, Math.floor(area / 3)));
  if (kind === 'grave') return area;
  return Math.max(1, Math.min(6, Math.floor(area / 4)));
}

/** How many machines the automatic plan puts in. */
function autoMachines(kind: string, r: Rect): number {
  const area = r.w * r.h;
  if (kind === 'trade') return 1;
  if (kind === 'jail') return Math.max(1, Math.floor(area / 3));
  if (kind === 'watch') return Math.max(1, Math.min(3, Math.floor(area / 6)));
  if (kind === 'market') return Math.max(2, Math.min(6, Math.floor((r.w + r.h) / 4)));
  if (kind === 'eatery' || kind === 'tavern') return Math.max(2, Math.min(10, Math.floor(area / 3.5)));
  if (kind === 'hospital') return Math.max(1, Math.min(8, Math.floor(area / 4)));
  return Math.max(1, Math.min(4, Math.floor(area / 5)));
}

export const hasMachines = (kind: string): boolean => kind in MACHINE_NAMES;

/** Beds a house of this size and furnishing holds: finer houses give each sleeper more room. */
export function bedsFor(r: Rect, furnish: number): number {
  return Math.max(1, Math.floor((r.w * r.h) / (2.5 + furnish * 0.8)));
}

const key = (x: number, y: number): number => y * 4096 + x;

export function planRoom(c: RoomChoice): RoomPlan {
  const r: Rect = { x: c.x, y: c.y, w: c.w, h: c.h };
  const kind = c.kind;
  const furnish = furnishable(kind) ? Math.max(0, Math.min(2, c.furnish ?? 0)) : 0;
  const doors = c.doors?.length ? c.doors : [defaultDoor(r, c.rot)];
  const area = r.w * r.h;
  const used = new Set<number>();
  // Doorways and the tile in front of each stay clear; so do tiles beside a door.
  const clear = new Set<number>();
  for (const d of doors) {
    clear.add(key(d.x, d.y));
    const i = inside(d);
    clear.add(key(i.x, i.y));
  }
  const nearDoor = (x: number, y: number): number => Math.min(...doors.map((d) => Math.abs(d.x - x) + Math.abs(d.y - y)));
  const isIn = (x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  const free = (x: number, y: number): boolean => isIn(x, y) && !used.has(key(x, y)) && !clear.has(key(x, y));
  const edges: Array<{ x: number; y: number; facing: Facing }> = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const f = backWall(r, x, y);
      if (f !== -1) edges.push({ x, y, facing: f });
    }
  }
  const corners = [
    { x: r.x, y: r.y },
    { x: r.x + r.w - 1, y: r.y },
    { x: r.x, y: r.y + r.h - 1 },
    { x: r.x + r.w - 1, y: r.y + r.h - 1 },
  ];

  // ---- machines: the player's, or spots along the walls far from the doors ----
  const stations: Station[] = [];
  const shareStand = kind === 'jail';
  const stands = new Set<number>();
  const addStation = (x: number, y: number): boolean => {
    const f = backWall(r, x, y);
    if (f === -1 || nearDoor(x, y) <= 1 || used.has(key(x, y)) || clear.has(key(x, y)) || stands.has(key(x, y))) return false;
    const [dx, dy] = INWARD[f];
    const sx = x + dx;
    const sy = y + dy;
    if (!isIn(sx, sy) || used.has(key(sx, sy))) return false;
    if (!shareStand && stands.has(key(sx, sy))) return false;
    stations.push({ x, y, facing: f, standX: sx, standY: sy });
    used.add(key(x, y));
    stands.add(key(sx, sy));
    clear.add(key(sx, sy));
    return true;
  };
  if (kind === 'grave') {
    // Rows of plots, each with a path in front, and an aisle down the middle to the gate.
    const aisle = new Set<number>([r.x + Math.floor(r.w / 2), ...doors.map((d) => d.x)]);
    for (let y = r.y; y + 1 < r.y + r.h; y += 2) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (aisle.has(x) || clear.has(key(x, y)) || clear.has(key(x, y + 1)) || used.has(key(x, y))) continue;
        stations.push({ x, y, facing: 0, standX: x, standY: y + 1 });
        used.add(key(x, y));
        stands.add(key(x, y + 1));
      }
    }
  } else if (hasMachines(kind)) {
    if (c.machines) {
      for (const m of c.machines.slice(0, maxMachines(kind, r))) addStation(m.x, m.y);
    } else {
      const want = autoMachines(kind, r);
      const sorted = [...edges].sort((a, b) => nearDoor(b.x, b.y) - nearDoor(a.x, a.y) || a.x - b.x || a.y - b.y);
      for (const p of sorted) {
        if (stations.length >= want) break;
        addStation(p.x, p.y);
      }
    }
  }

  // ---- the hearth: middle of the wall farthest from the doors ----
  let hearth: RoomPlan['hearth'] = null;
  const wantsHearth = (kind === 'house' && area >= 12) || kind === 'brewery' || kind === 'smithy' || kind === 'kiln' || kind === 'bath' || kind === 'eatery' || kind === 'tavern' || kind === 'hospital' || (kind === 'watch' && area >= 12);
  if (wantsHearth) {
    let best: { x: number; y: number; facing: Facing } | null = null;
    let bestS = -Infinity;
    for (const p of edges) {
      if (!free(p.x, p.y) || nearDoor(p.x, p.y) <= 1) continue;
      const [dx, dy] = INWARD[p.facing];
      if (used.has(key(p.x + dx, p.y + dy))) continue;
      const mid = p.facing === 0 || p.facing === 2 ? Math.abs(p.x - (r.x + (r.w - 1) / 2)) : Math.abs(p.y - (r.y + (r.h - 1) / 2));
      const s = nearDoor(p.x, p.y) * 2 - mid;
      if (s > bestS) {
        bestS = s;
        best = p;
      }
    }
    if (best) {
      // Hearth facing points into the room.
      hearth = { x: best.x, y: best.y, facing: ((best.facing + 2) % 4) as Facing };
      used.add(key(best.x, best.y));
      const [dx, dy] = INWARD[best.facing];
      clear.add(key(best.x + dx, best.y + dy));
    }
  }

  // ---- beds, along the walls far from the doors ----
  const beds: Bed[] = [];
  if (kind === 'house') {
    const cap = bedsFor(r, furnish);
    const sideways = doors[0].rot === 0 || doors[0].rot === 2;
    const spots: Array<{ x: number; y: number; facing: Facing }> = [];
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const top = y === r.y;
        const bottom = y === r.y + r.h - 1;
        const left = x === r.x;
        const right = x === r.x + r.w - 1;
        if (!(top || bottom || left || right)) continue;
        let facing: Facing;
        if ((top || bottom) && (left || right)) facing = sideways ? (left ? 3 : 1) : top ? 0 : 2;
        else facing = top ? 0 : bottom ? 2 : left ? 3 : 1;
        spots.push({ x, y, facing });
      }
    }
    spots.sort((a, b) => nearDoor(b.x, b.y) - nearDoor(a.x, a.y));
    for (const p of spots) {
      if (beds.length >= cap) break;
      if (nearDoor(p.x, p.y) <= 1 || !free(p.x, p.y)) continue;
      beds.push({ x: p.x + 0.5, y: p.y + 0.5, owner: -1, facing: p.facing, tier: 0 });
      used.add(key(p.x, p.y));
    }
    // A big room with few walls left over: beds go in rows inside too.
    if (beds.length < cap) {
      for (let y = r.y + 1; y < r.y + r.h - 1 && beds.length < cap; y += 2) {
        for (let x = r.x + 2; x < r.x + r.w - 2 && beds.length < cap; x++) {
          if (!free(x, y) || nearDoor(x, y) <= 1) continue;
          beds.push({ x: x + 0.5, y: y + 0.5, owner: -1, facing: 0, tier: 0 });
          used.add(key(x, y));
        }
      }
    }
  }

  // ---- shelves in a storehouse ----
  const shelves: Array<{ x: number; y: number }> = [];
  if (kind === 'store') {
    if (c.shelves) {
      for (const s of c.shelves) if (isIn(s.x, s.y) && !clear.has(key(s.x, s.y))) shelves.push(s);
    } else {
      // Rows of shelving with aisles between, along the longer side.
      const rows = r.w >= r.h;
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          if (clear.has(key(x, y))) continue;
          const across = rows ? y - r.y : x - r.x;
          const span = rows ? r.h : r.w;
          if (span >= 4 && across % 3 === 1) continue;
          shelves.push({ x, y });
        }
      }
    }
    for (const s of shelves) used.add(key(s.x, s.y));
  }

  // ---- a table in the middle ----
  let table: RoomPlan['table'] = null;
  const iw = r.w - 2;
  const ih = r.h - 2;
  if ((kind === 'house' || kind === 'watch') && iw >= 1 && ih >= 1 && (area >= 16 || (furnish >= 1 && area >= 12))) {
    const t = { x: r.x + 1 + Math.floor((iw - Math.min(2, iw)) / 2), y: r.y + 1 + Math.floor((ih - 1) / 2), w: Math.min(2, iw), h: 1 };
    let ok = true;
    for (let x = t.x; x < t.x + t.w; x++) if (!free(x, t.y)) ok = false;
    if (ok) {
      table = t;
      for (let x = t.x; x < t.x + t.w; x++) used.add(key(x, t.y));
    }
  }

  // ---- furniture and decoration, by how well the room is furnished ----
  const furniture: Furn[] = [];
  const put = (k: FurnKind, x: number, y: number, facing: Facing = 0): void => {
    furniture.push({ kind: k, x, y, facing });
    used.add(key(x, y));
  };
  const freeCorners = corners.filter((p) => free(p.x, p.y) && nearDoor(p.x, p.y) > 1);
  const freeWalls = (): typeof edges => edges.filter((p) => free(p.x, p.y) && nearDoor(p.x, p.y) > 1).sort((a, b) => nearDoor(b.x, b.y) - nearDoor(a.x, a.y));
  if (kind !== 'store' && kind !== 'jail' && kind !== 'market') {
    // Fine rooms put a plant or two in the corners; the rest hold storage.
    freeCorners.forEach((p, k) => put(furnish >= 2 && k < 2 ? 'plant' : 'storage', p.x, p.y));
    // A library lines its free walls with bookcases; a laboratory keeps jars and books on a few.
    if (kind === 'library' || kind === 'lab') {
      const w = freeWalls();
      const n = kind === 'library' ? Math.ceil(w.length * 0.6) : Math.min(2, w.length);
      for (const p of w.slice(0, n)) put('bookcase', p.x, p.y, p.facing);
    }
    if (table && furnish >= 1) {
      for (const [x, y] of [[table.x - 1, table.y], [table.x + table.w, table.y]]) if (free(x, y)) put('chair', x, y);
    }
    if (furnish >= 1) {
      const w = freeWalls();
      const k = kind === 'house' ? 'cupboard' : 'barrels';
      if (w[0]) put(k, w[0].x, w[0].y, w[0].facing);
      if (kind === 'house' && beds.length >= 3 && w[2]) put('chest', w[2].x, w[2].y, w[2].facing);
      if (kind !== 'house' && kind !== 'watch' && iw >= 2 && ih >= 1) {
        const cx = r.x + Math.floor(r.w / 2);
        const cy = r.y + Math.floor(r.h / 2);
        if (free(cx, cy)) put('worktable', cx, cy);
      }
      if (kind === 'watch' && table) {
        for (const [x, y] of [[table.x, table.y + 1], [table.x + 1, table.y + 1]]) if (free(x, y)) put('bench', x, y);
      }
    }
    if (furnish >= 2) {
      const w = freeWalls();
      for (const p of w.slice(0, Math.min(3, Math.max(1, Math.floor(w.length / 3))))) put('tapestry', p.x, p.y, p.facing);
      // Candles by the beds or the benches.
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
        for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
          if (furniture.filter((f) => f.kind === 'candles').length >= Math.max(1, Math.floor(area / 14))) break;
          if (free(x, y) && (x + y) % 3 === 0) put('candles', x, y);
        }
      }
    }
  }

  // ---- quality ----
  let quality = 0.5;
  if (kind === 'house') {
    const room = area / Math.max(1, beds.length);
    quality = 0.2 + furnish * 0.25 + Math.max(0, Math.min(0.2, (room - 2.5) * 0.08)) + (hearth ? 0.05 : 0) + (table ? 0.03 : 0);
  } else if (hasMachines(kind) && kind !== 'jail') {
    const room = area / Math.max(1, stations.length);
    quality = 0.3 + furnish * 0.25 + Math.max(0, Math.min(0.15, (room - 4) * 0.04));
  }
  quality = Math.max(0, Math.min(1, quality));
  const sig = `${doors.map((d) => `${d.x},${d.y}`).join(';')}|${stations.map((s) => `${s.x},${s.y}`).join(';')}|${shelves.length}:${shelves.map((s) => s.x * 7 + s.y * 13).reduce((a, b) => a + b, 0)}|${furnish}`;
  return { door: doors[0], doors, beds, hearth, table, stations, shelves, furniture, furnish, quality, sig };
}

/** Why a door can't go on this tile of a room, or null. Other checks (what is outside) are the colony's. */
export function doorProblem(r: Rect, doors: Door[], x: number, y: number): string | null {
  const w = wallOf(r, x, y);
  if (w === -1) return 'Doors go in the walls, not the corners';
  for (const d of doors) if (d.rot === w && Math.abs(d.x - x) + Math.abs(d.y - y) === 1) return 'Too close to another door';
  return null;
}

/** A word for how fine a room is. */
export function qualityWord(q: number): string {
  return q < 0.3 ? 'Bare' : q < 0.5 ? 'Simple' : q < 0.7 ? 'Comfortable' : q < 0.85 ? 'Fine' : 'Splendid';
}
