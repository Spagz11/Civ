import type { TileMap } from '../world/mapgen';
import { Feature, Ground } from '../world/terrain';

/** Movement cost of each tile; 0 means impassable. Rebuilt when the map changes. */
export function buildCostGrid(map: TileMap): Float32Array {
  const N = map.width * map.height;
  const cost = new Float32Array(N);
  for (let i = 0; i < N; i++) cost[i] = tileCost(map.ground[i], map.feature[i]);
  return cost;
}

export function tileCost(g: number, f: number): number {
  let c: number;
  switch (g) {
    case Ground.DeepWater:
    case Ground.Mountain:
      return 0;
    case Ground.ShallowWater: c = 3.2; break;
    case Ground.Marsh: c = 1.9; break;
    case Ground.Sand: c = 1.25; break;
    case Ground.Rock: c = 1.35; break;
    case Ground.ForestFloor: c = 1.15; break;
    case Ground.Tundra: c = 1.1; break;
    // Roads are cheaper than open ground: paths bend to use them, and walkers go faster.
    case Ground.Road: c = 0.8; break;
    case Ground.Paved: c = 0.65; break;
    default: c = 1;
  }
  switch (f) {
    case Feature.Boulder:
    case Feature.StoneDeposit:
    case Feature.IronDeposit:
    case Feature.CoalDeposit:
    case Feature.GoldDeposit:
      return 0;
    case Feature.TreeBroadleaf:
    case Feature.TreeConifer:
    case Feature.TreeJungle:
    case Feature.TreePine:
    case Feature.TreeBirch:
    case Feature.FruitTree:
    case Feature.DeadTree:
      c += 0.7;
      break;
    case Feature.BerryBush:
    case Feature.Shrub:
    case Feature.Reeds:
      c += 0.35;
      break;
    case Feature.Fern:
      c += 0.15;
      break;
  }
  return c;
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const STEP = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/**
 * A* on the tile grid with 8-way moves (no cutting corners past blocked tiles).
 * All buffers are allocated once and reused; a generation stamp avoids clearing them.
 */
export class PathFinder {
  private readonly g: Float32Array;
  private readonly from: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private gen = 1;
  private heap: Int32Array;
  private heapF: Float32Array;
  private heapSize = 0;
  /** Building id per tile (-1 outside). Walls stop movement between different rooms... */
  readonly room: Int16Array;
  /** ...except through door tiles, straight on. */
  readonly door: Uint8Array;
  /** Nodes expanded by the last search, for budgeting. */
  lastExpanded = 0;

  constructor(
    private readonly W: number,
    private readonly H: number,
    public cost: Float32Array,
  ) {
    const N = W * H;
    this.g = new Float32Array(N);
    this.from = new Int32Array(N);
    this.stamp = new Uint32Array(N);
    this.closed = new Uint32Array(N);
    this.room = new Int16Array(N).fill(-1);
    this.door = new Uint8Array(N);
    this.heap = new Int32Array(4096);
    this.heapF = new Float32Array(4096);
  }

  walkable(i: number): boolean {
    return this.cost[i] > 0;
  }

  /** Returns tile indices from start (exclusive) to goal (inclusive), or null. */
  find(start: number, goal: number, maxExpand = 8000): Int32Array | null {
    const { W, H, cost, room, door } = this;
    if (start === goal) return new Int32Array(0);
    if (!cost[goal]) return null;
    const gen = ++this.gen;
    const gx = goal % W;
    const gy = (goal / W) | 0;
    this.heapSize = 0;
    this.g[start] = 0;
    this.stamp[start] = gen;
    this.from[start] = -1;
    this.push(start, this.h(start % W, (start / W) | 0, gx, gy));
    let expanded = 0;
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      if (cur === goal) {
        this.lastExpanded = expanded;
        return this.build(start, goal);
      }
      if (++expanded > maxExpand) break;
      const cx = cur % W;
      const cy = (cur / W) | 0;
      const cg = this.g[cur];
      for (let d = 0; d < 8; d++) {
        const nx = cx + DX[d];
        const ny = cy + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        const c = cost[ni];
        if (!c || this.closed[ni] === gen) continue;
        // Diagonal moves need both side tiles open.
        if (d >= 4 && (!cost[cy * W + nx] || !cost[ny * W + cx])) continue;
        // Walls: leaving or entering a building only through its door.
        const rc = room[cur];
        const rn = room[ni];
        if (rc !== rn) {
          if (d >= 4) continue;
          if (rc >= 0 && !door[cur]) continue;
          if (rn >= 0 && !door[ni]) continue;
        } else if (d >= 4 && (room[cy * W + nx] !== rc || room[ny * W + cx] !== rc)) continue;
        const ng = cg + STEP[d] * (c + cost[cur]) * 0.5;
        if (this.stamp[ni] !== gen || ng < this.g[ni]) {
          this.stamp[ni] = gen;
          this.g[ni] = ng;
          this.from[ni] = cur;
          this.push(ni, ng + this.h(nx, ny, gx, gy));
        }
      }
    }
    this.lastExpanded = expanded;
    return null;
  }

  private h(x: number, y: number, gx: number, gy: number): number {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
  }

  private build(start: number, goal: number): Int32Array {
    let n = 0;
    for (let c = goal; c !== start; c = this.from[c]) n++;
    const path = new Int32Array(n);
    for (let c = goal, k = n - 1; c !== start; c = this.from[c], k--) path[k] = c;
    return path;
  }

  private push(node: number, f: number): void {
    if (this.heapSize >= this.heap.length) {
      const nh = new Int32Array(this.heap.length * 2);
      nh.set(this.heap);
      const nf = new Float32Array(this.heapF.length * 2);
      nf.set(this.heapF);
      this.heap = nh;
      this.heapF = nf;
    }
    let i = this.heapSize++;
    const heap = this.heap;
    const hf = this.heapF;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= f) break;
      heap[i] = heap[p];
      hf[i] = hf[p];
      i = p;
    }
    heap[i] = node;
    hf[i] = f;
  }

  private pop(): number {
    const heap = this.heap;
    const hf = this.heapF;
    const top = heap[0];
    const n = --this.heapSize;
    if (n > 0) {
      const node = heap[n];
      const f = hf[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hf[c + 1] < hf[c]) c++;
        if (hf[c] >= f) break;
        heap[i] = heap[c];
        hf[i] = hf[c];
        i = c;
      }
      heap[i] = node;
      hf[i] = f;
    }
    return top;
  }
}
