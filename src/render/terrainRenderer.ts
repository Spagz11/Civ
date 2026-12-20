import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { Noise2D } from '../core/noise';
import { hash2 } from '../core/rng';
import type { TileMap } from '../world/mapgen';
import { GROUND_BLEND_PRIORITY, Ground, isTree, isWater } from '../world/terrain';
import { Season } from '../sim/time';
import { gradeBuffer } from '../core/palette';
import { ART_ICE, ART_SNOWPEAK, FSIZE, FVARIANTS, SHADOW_ALPHA, TILE, VARIANTS, SNOW_PACKED, buildSeasonArt, isDeciduous, leafLook, snowCover, type SeasonArt } from './tileArt';
import { DAYS_PER_SEASON } from '../sim/time';

export const CHUNK_TILES = 32;
const CHUNK_PX = CHUNK_TILES * TILE;
const BLEND = 5; // pixels of dithered blending at tile edges
const WARP_CELL = 4; // resolution of the boundary warp field, in pixels
const WARP_AMP = 7; // how far boundaries wander, in pixels
const FEATURE_MARGIN = 2; // tiles outside a chunk whose sprites can reach into it

interface Chunk {
  cx: number;
  cy: number;
  pixels: Uint32Array;
  source: BufferImageSource;
  sprite: Sprite;
  dirty: boolean;
  /** Small areas to redraw (chunk pixels: x0, y0, x1, y1), when the whole chunk isn't dirty. */
  rects: number[][];
}

const FLOWER_COLORS = [0xffb8bcaa, 0xff4a9ab8, 0xff8a7aa0, 0xffa88a7a, 0xff5a6aa8, 0xffc8c8cc].map((c) => {
  const b = new Uint32Array([c >>> 0]);
  gradeBuffer(b);
  return b[0];
});

/**
 * Draws the ground and everything standing on it into large chunk textures.
 * Ground boundaries are pushed around by a smooth warp field so they wander naturally
 * instead of following tile edges. Chunks are redrawn only when something changes.
 */
export class TerrainRenderer {
  readonly container = new Container();
  private readonly chunks: Chunk[] = [];
  private readonly chunksX: number;
  private readonly chunksY: number;
  private art!: SeasonArt;
  private season: Season | -1 = -1;
  private snow = -1;
  /** How much open ground the snow covers now, 0..1. */
  private cover = 0;
  private readonly snowNoise: Noise2D;
  private snowGraded: number[] = [];
  /** Day of the year (0..59) the trees are drawn for. */
  private day = 20;
  /** The look each tile's deciduous tree was last drawn with (255: none). */
  private readonly looks: Uint8Array;
  private readonly W: number;
  private readonly H: number;
  /** Brightness and color tint at tile corners, interpolated across each tile. */
  private readonly vShade: Float32Array;
  private readonly vTintR: Float32Array;
  private readonly vTintB: Float32Array;
  private readonly variant: Uint8Array;
  private readonly artId: Uint8Array;
  private readonly flowerDensity: Uint8Array;
  private readonly flowerColor: Uint8Array;
  private readonly featureLook: Float32Array; // per-instance brightness
  private readonly warpX: Int8Array;
  private readonly warpY: Int8Array;
  private readonly warpW: number;

  constructor(private readonly map: TileMap) {
    this.W = map.width;
    this.H = map.height;
    this.chunksX = Math.ceil(this.W / CHUNK_TILES);
    this.chunksY = Math.ceil(this.H / CHUNK_TILES);
    const N = this.W * this.H;
    const V = (this.W + 1) * (this.H + 1);
    this.vShade = new Float32Array(V);
    this.vTintR = new Float32Array(V);
    this.vTintB = new Float32Array(V);
    this.variant = new Uint8Array(N);
    this.artId = new Uint8Array(N);
    this.flowerDensity = new Uint8Array(N);
    this.flowerColor = new Uint8Array(N);
    this.featureLook = new Float32Array(N);
    this.looks = new Uint8Array(N).fill(255);
    this.snowNoise = new Noise2D(map.seed ^ 0x5a0a5a);
    const sg = new Uint32Array(SNOW_PACKED);
    gradeBuffer(sg);
    this.snowGraded = [...sg];
    this.warpW = Math.ceil((this.W * TILE) / WARP_CELL);
    this.warpX = new Int8Array(this.warpW * this.warpW);
    this.warpY = new Int8Array(this.warpW * this.warpW);
    this.computeFields();
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const pixels = new Uint32Array(CHUNK_PX * CHUNK_PX);
        const source = new BufferImageSource({
          resource: new Uint8Array(pixels.buffer),
          width: CHUNK_PX,
          height: CHUNK_PX,
          autoGenerateMipmaps: true,
          magFilter: 'nearest',
          minFilter: 'linear',
          mipmapFilter: 'linear',
          addressMode: 'clamp-to-edge',
        });
        const sprite = new Sprite(new Texture({ source }));
        sprite.position.set(cx * CHUNK_PX, cy * CHUNK_PX);
        sprite.visible = false; // shown once drawn
        this.container.addChild(sprite);
        this.chunks.push({ cx, cy, pixels, source, sprite, dirty: true, rects: [] });
      }
    }
  }

  /** The art for the current season (features are 32 x 32 pixel arrays). */
  get seasonArt(): SeasonArt {
    return this.art;
  }

  /** Where a feature on a tile is drawn: its variant and its center in world pixels. */
  featureSpot(tx: number, ty: number, f: number): { v: number; cx: number; cy: number } {
    const seed = this.map.seed;
    const v = Math.floor(hash2(tx, ty, seed + 70) * FVARIANTS);
    const reach = isTree(f) ? 6 : 4;
    const jx = Math.floor(hash2(tx, ty, seed + 71) * (reach * 2 + 1)) - reach;
    const jy = Math.floor(hash2(tx, ty, seed + 72) * (reach * 2 + 1)) - reach;
    return { v, cx: tx * TILE + TILE / 2 + jx, cy: ty * TILE + TILE / 2 + jy };
  }

  get pixelWidth(): number {
    return this.W * TILE;
  }
  get pixelHeight(): number {
    return this.H * TILE;
  }

  setSeason(season: Season, dayOfYear = season * DAYS_PER_SEASON + 7): void {
    this.day = dayOfYear;
    const snow = snowAmount(season, dayOfYear % DAYS_PER_SEASON);
    if (season === this.season && snow === this.snow) {
      this.refreshLeaves();
      return;
    }
    this.season = season;
    this.snow = snow;
    this.art = buildSeasonArt(season, this.map.biome, snow);
    this.cover = snowCover(this.map.biome, season);
    for (let i = 0; i < this.W * this.H; i++) this.artId[i] = this.artFor(i);
    this.refreshLeaves(false);
    for (const c of this.chunks) c.dirty = true;
  }

  /** The look of a tile's deciduous tree today, or 255. */
  private lookAt(i: number): number {
    const f = this.map.feature[i];
    if (!isDeciduous(f) || !this.art.leaf[f]) return 255;
    const l = leafLook(f, i % this.W, Math.floor(i / this.W), this.map.seed, this.day, this.map.biome.winter);
    return l < 0 ? 255 : l;
  }

  /** Works out every tree's look for the day; redraws where any changed. */
  private refreshLeaves(redraw = true): void {
    const W = this.W;
    const changed = new Map<number, number[]>();
    for (let i = 0; i < W * this.H; i++) {
      const l = this.lookAt(i);
      if (l === this.looks[i]) continue;
      this.looks[i] = l;
      if (!redraw) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      const k = Math.floor(y / CHUNK_TILES) * this.chunksX + Math.floor(x / CHUNK_TILES);
      let list = changed.get(k);
      if (!list) changed.set(k, (list = []));
      list.push(i);
    }
    // Many changes in a chunk: redraw it whole; a few: just around those trees.
    for (const [k, list] of changed) {
      if (list.length > 60) this.chunks[k].dirty = true;
      else for (const i of list) this.invalidateTile(i % W, Math.floor(i / W));
    }
  }

  /** Queues a redraw of the area a tile's drawing touches, e.g. after a tree is felled. */
  invalidateTile(x: number, y: number): void {
    // The ground itself may have changed, e.g. a road laid or taken up.
    if (x >= 0 && y >= 0 && x < this.W && y < this.H) this.artId[y * this.W + x] = this.artFor(y * this.W + x);
    const reach = FSIZE / 2 + 7; // sprite half-size plus the largest jitter
    const wx0 = x * TILE + TILE / 2 - reach;
    const wy0 = y * TILE + TILE / 2 - reach;
    const wx1 = x * TILE + TILE / 2 + reach;
    const wy1 = y * TILE + TILE / 2 + reach;
    for (let cy = Math.max(0, Math.floor(wy0 / CHUNK_PX)); cy <= Math.min(this.chunksY - 1, Math.floor(wy1 / CHUNK_PX)); cy++) {
      for (let cx = Math.max(0, Math.floor(wx0 / CHUNK_PX)); cx <= Math.min(this.chunksX - 1, Math.floor(wx1 / CHUNK_PX)); cx++) {
        const c = this.chunks[cy * this.chunksX + cx];
        if (c.dirty) continue;
        const ox = cx * CHUNK_PX;
        const oy = cy * CHUNK_PX;
        c.rects.push([Math.max(0, wx0 - ox), Math.max(0, wy0 - oy), Math.min(CHUNK_PX, wx1 - ox), Math.min(CHUNK_PX, wy1 - oy)]);
      }
    }
  }

  /** One averaged color per tile (RGBA bytes as a Uint32), read back from the drawn chunks. */
  sampleTiles(out: Uint32Array): void {
    const W = this.W;
    for (const c of this.chunks) {
      if (c.dirty && !c.sprite.visible) continue;
      for (let ty = 0; ty < CHUNK_TILES; ty++) {
        const y = c.cy * CHUNK_TILES + ty;
        if (y >= this.H) break;
        for (let tx = 0; tx < CHUNK_TILES; tx++) {
          const x = c.cx * CHUNK_TILES + tx;
          if (x >= W) break;
          let r = 0;
          let g = 0;
          let b = 0;
          for (const [ox, oy] of [[4, 4], [11, 5], [5, 11], [12, 12]]) {
            const p = c.pixels[(ty * TILE + oy) * CHUNK_PX + tx * TILE + ox];
            r += p & 255;
            g += (p >>> 8) & 255;
            b += (p >>> 16) & 255;
          }
          out[y * W + x] = (0xff000000 | ((b >> 2) << 16) | ((g >> 2) << 8) | (r >> 2)) >>> 0;
        }
      }
    }
  }

  get pendingChunks(): number {
    let n = 0;
    for (const c of this.chunks) if (c.dirty) n++;
    return n;
  }

  /** Redraws dirty chunks within a time budget, nearest the view first. View is in world pixels. */
  update(view: { x: number; y: number; w: number; h: number }, budgetMs = 8): void {
    const start = performance.now();
    // Small patches first: they are cheap and the player is usually looking at them.
    for (const c of this.chunks) {
      if (!c.rects.length) continue;
      if (!c.dirty) for (const r of c.rects) this.drawRegion(c, r[0], r[1], r[2], r[3]);
      c.rects.length = 0;
      c.source.update();
    }
    const dirty = this.chunks.filter((c) => c.dirty);
    if (!dirty.length) return;
    const vcx = (view.x + view.w / 2) / CHUNK_PX;
    const vcy = (view.y + view.h / 2) / CHUNK_PX;
    dirty.sort((a, b) => Math.hypot(a.cx + 0.5 - vcx, a.cy + 0.5 - vcy) - Math.hypot(b.cx + 0.5 - vcx, b.cy + 0.5 - vcy));
    for (const c of dirty) {
      this.drawRegion(c, 0, 0, CHUNK_PX, CHUNK_PX);
      c.source.update();
      c.sprite.visible = true;
      c.dirty = false;
      c.rects.length = 0;
      if (performance.now() - start > budgetMs) break;
    }
  }

  private computeFields(): void {
    const { width: W, height: H, elevation, ground, seed } = this.map;
    const drift = new Noise2D(seed ^ 0xabcdef);
    const hue = new Noise2D(seed ^ 0x13579b);
    const flowers = new Noise2D(seed ^ 0x24680a);
    const warp = new Noise2D(seed ^ 0x777001);
    const tileShade = new Float32Array(W * H);
    const tileTintR = new Float32Array(W * H);
    const tileTintB = new Float32Array(W * H);
    const e = (x: number, y: number): number => elevation[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const g = ground[i];
        let s = 1 + (drift.fbm(x / 18, y / 18, 3) - 0.5) * 0.14 + (drift.value(x / 4 + 99, y / 4) - 0.5) * 0.05;
        if (!isWater(g)) {
          // Light from the upper left: slopes facing it are brighter.
          const dzdx = e(x + 1, y) - e(x - 1, y);
          const dzdy = e(x, y + 1) - e(x, y - 1);
          const k = g === Ground.Mountain || g === Ground.Rock ? 0.022 : 0.014;
          s += Math.max(-0.2, Math.min(0.2, -(dzdx + dzdy) * k));
          // Broad patches drift warmer (dry) or cooler (lush).
          const h = (hue.fbm(x / 26, y / 26, 3) - 0.5) * 2;
          tileTintR[i] = 1 + h * 0.07;
          tileTintB[i] = 1 - h * 0.08;
        } else {
          if (g === Ground.DeepWater) s *= 0.94;
          tileTintR[i] = 1;
          tileTintB[i] = 1;
        }
        tileShade[i] = s;
        this.variant[i] = Math.floor(hash2(x, y, seed + 3) * VARIANTS);
        // Flower meadows come in patches, each with a dominant color.
        const fd = flowers.fbm(x / 12, y / 12, 3);
        this.flowerDensity[i] = Math.round(Math.max(0, (fd - 0.55) / 0.45) * 255);
        this.flowerColor[i] = Math.floor(flowers.value(x / 9 + 50, y / 9 + 50) * FLOWER_COLORS.length) % FLOWER_COLORS.length;
        this.featureLook[i] = 0.86 + hash2(x, y, seed + 17) * 0.26;
      }
    }
    // Corner values: the average of the tiles meeting there.
    for (let vy = 0; vy <= H; vy++) {
      for (let vx = 0; vx <= W; vx++) {
        let s = 0;
        let r = 0;
        let b = 0;
        let n = 0;
        for (let y = vy - 1; y <= vy; y++) {
          for (let x = vx - 1; x <= vx; x++) {
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const i = y * W + x;
            s += tileShade[i];
            r += tileTintR[i];
            b += tileTintB[i];
            n++;
          }
        }
        const v = vy * (W + 1) + vx;
        this.vShade[v] = s / n;
        this.vTintR[v] = r / n;
        this.vTintB[v] = b / n;
      }
    }
    // The warp field that makes boundaries wander.
    const ww = this.warpW;
    for (let cy = 0; cy < ww; cy++) {
      for (let cx = 0; cx < ww; cx++) {
        const u = (cx * WARP_CELL) / 22;
        const v = (cy * WARP_CELL) / 22;
        this.warpX[cy * ww + cx] = Math.round((warp.fbm(u, v, 3) - 0.5) * 2 * WARP_AMP + (warp.value(u * 4, v * 4 + 40) - 0.5) * 3);
        this.warpY[cy * ww + cx] = Math.round((warp.fbm(u + 70, v + 30, 3) - 0.5) * 2 * WARP_AMP + (warp.value(u * 4 + 40, v * 4) - 0.5) * 3);
      }
    }
  }

  /** Which art tile a ground tile uses this season. */
  private artFor(i: number): number {
    const g = this.map.ground[i];
    const biome = this.map.biome;
    if (g === Ground.Mountain) {
      const peak = biome.winter >= 0.55 ? 205 : biome.winter >= 0.35 ? 235 : 256;
      const winterDrop = this.season === Season.Winter ? 35 : this.season === Season.Summer ? -12 : 0;
      if (this.map.elevation[i] >= peak - winterDrop) return ART_SNOWPEAK;
    }
    if (g === Ground.ShallowWater && this.season === Season.Winter && biome.winter >= 0.7) return ART_ICE;
    return g;
  }

  /** Draws part of a chunk: the pixels from (rx0, ry0) up to, not including, (rx1, ry1). */
  private drawRegion(c: Chunk, rx0: number, ry0: number, rx1: number, ry1: number): void {
    const W = this.W;
    const H = this.H;
    const { ground, feature, seed } = this.map;
    const art = this.art;
    const out = c.pixels;
    const maxPX = W * TILE - 1;
    const maxPY = H * TILE - 1;
    const foam = 0xffa8b8b8 >>> 0;
    const flowersOn = this.season === Season.Spring || this.season === Season.Summer;
    const ww = this.warpW;
    const V = W + 1;

    // ---- ground, pixel by pixel ----
    for (let py = ry0; py < ry1; py++) {
      const wy = c.cy * CHUNK_PX + py;
      if (wy > maxPY) break;
      for (let px = rx0; px < rx1; px++) {
        const wx = c.cx * CHUNK_PX + px;
        if (wx > maxPX) break;
        // Sample the map at a warped position, so tile boundaries wander.
        const cell = (wy >> 2) * ww + (wx >> 2);
        let sx = wx + this.warpX[cell];
        let sy = wy + this.warpY[cell];
        sx = sx < 0 ? 0 : sx > maxPX ? maxPX : sx;
        sy = sy < 0 ? 0 : sy > maxPY ? maxPY : sy;
        const tx = sx >> 4;
        const ty = sy >> 4;
        const lx = sx & 15;
        const ly = sy & 15;
        const i = ty * W + tx;
        const g = ground[i] as Ground;
        const p = ly * TILE + lx;
        let col = art.ground[this.artId[i]][this.variant[i]][p];
        const pri = GROUND_BLEND_PRIORITY[g];
        const water = g === Ground.ShallowWater || g === Ground.DeepWater;

        // Dithered blend toward higher-priority neighbours, near this tile's edges.
        const dl = lx;
        const dr = 15 - lx;
        const du = ly;
        const dd = 15 - ly;
        let b = 0;
        if (dl < BLEND && tx > 0) b = this.blendFrom(i - 1, pri, dl, wx, wy, 0, p);
        if (!b && dr < BLEND && tx < W - 1) b = this.blendFrom(i + 1, pri, dr, wx, wy, 1, p);
        if (!b && du < BLEND && ty > 0) b = this.blendFrom(i - W, pri, du, wx, wy, 2, p);
        if (!b && dd < BLEND && ty < H - 1) b = this.blendFrom(i + W, pri, dd, wx, wy, 3, p);
        if (b) col = b;

        // Shading and tint interpolated from the tile corners.
        const fx = (lx + 0.5) / TILE;
        const fy = (ly + 0.5) / TILE;
        const v00 = ty * V + tx;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        let k = this.vShade[v00] * w00 + this.vShade[v00 + 1] * w10 + this.vShade[v00 + V] * w01 + this.vShade[v00 + V + 1] * w11;
        const tr = this.vTintR[v00] * w00 + this.vTintR[v00 + 1] * w10 + this.vTintR[v00 + V] * w01 + this.vTintR[v00 + V + 1] * w11;
        const tb = this.vTintB[v00] * w00 + this.vTintB[v00 + 1] * w10 + this.vTintB[v00 + V] * w01 + this.vTintB[v00 + V + 1] * w11;

        if (water) {
          // Foam where water meets land.
          const land = (j: number): boolean => !isWater(ground[j]);
          if ((dl <= 1 && tx > 0 && land(i - 1)) || (dr <= 1 && tx < W - 1 && land(i + 1)) || (du <= 1 && ty > 0 && land(i - W)) || (dd <= 1 && ty < H - 1 && land(i + W))) {
            const edge = Math.min(tx > 0 && land(i - 1) ? dl : 9, tx < W - 1 && land(i + 1) ? dr : 9, ty > 0 && land(i - W) ? du : 9, ty < H - 1 && land(i + W) ? dd : 9);
            if (edge === 0 || hash2(wx, wy, seed + 40) < 0.4) col = foam;
          }
        } else if (g === Ground.Mountain) {
          // Cliffs: darken toward a drop, catch light at the top edge.
          if (ty < H - 1 && ground[i + W] !== Ground.Mountain && ly >= TILE - 5) k *= 0.62 + (TILE - 1 - ly) * 0.07;
          if (ty > 0 && ground[i - W] !== Ground.Mountain && ly <= 1) k *= 1.18;
        } else {
          if (ty > 0 && ground[i - W] === Ground.Mountain && ly <= 2) k *= 0.72 + ly * 0.08;
          // Flower patches in spring and summer.
          if (flowersOn && (g === Ground.Grass || g === Ground.Meadow) && this.flowerDensity[i] > 0 && this.artId[i] === g) {
            const h = hash2(wx, wy, seed + 55);
            if (h < (this.flowerDensity[i] / 255) * 0.014) {
              col = FLOWER_COLORS[h < (this.flowerDensity[i] / 255) * 0.003 ? (this.flowerColor[i] + 2) % FLOWER_COLORS.length : this.flowerColor[i]];
            }
          }
        }
        if (this.cover > 0 && !water && this.artId[i] !== ART_SNOWPEAK) {
          // Drifts: a smooth field across the land, so snow gathers in patches that grow and join.
          const c = this.cover * (g === Ground.Marsh ? 0.8 : g === Ground.Mountain ? 1.1 : 1);
          const n = this.snowAt(wx, wy);
          if (n < c) {
            const edge = this.snowAt(wx, wy + 2) >= c;
            col = this.snowGraded[edge ? 0 : n < c * 0.45 ? 3 : n < c * 0.8 ? 2 : 1];
            k = 0.94 + (k - 0.94) * 0.35;
          }
        }
        out[py * CHUNK_PX + px] = shadeTint(col, k, tr, tb);
      }
    }

    // ---- features, row by row so lower sprites overlap upper ones ----
    const tx0 = c.cx * CHUNK_TILES;
    const ty0 = c.cy * CHUNK_TILES;
    const x0 = Math.max(0, tx0 + Math.floor(rx0 / TILE) - FEATURE_MARGIN);
    const x1 = Math.min(W - 1, tx0 + Math.ceil(rx1 / TILE) + FEATURE_MARGIN - 1);
    const y0 = Math.max(0, ty0 + Math.floor(ry0 / TILE) - FEATURE_MARGIN);
    const y1 = Math.min(H - 1, ty0 + Math.ceil(ry1 / TILE) + FEATURE_MARGIN - 1);
    const half = FSIZE / 2;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * W + tx;
        const f = feature[i];
        if (!f) continue;
        const v = Math.floor(hash2(tx, ty, seed + 70) * FVARIANTS);
        const look = this.looks[i];
        const spr = look !== 255 && art.leaf[f] ? art.leaf[f][v][look] : art.feature[f][v];
        // Trees wander well off the grid; small plants a little.
        const reach = isTree(f) ? 6 : 4;
        const jx = Math.floor(hash2(tx, ty, seed + 71) * (reach * 2 + 1)) - reach;
        const jy = Math.floor(hash2(tx, ty, seed + 72) * (reach * 2 + 1)) - reach;
        const ox = (tx - tx0) * TILE + TILE / 2 - half + jx;
        const oy = (ty - ty0) * TILE + TILE / 2 - half + jy;
        const vk = ty * V + tx;
        const fk = (0.55 + 0.45 * this.vShade[vk]) * this.featureLook[i];
        const tint = 0.94 + hash2(tx, ty, seed + 73) * 0.12; // slight warm/cool shift per plant
        for (let sy = 0; sy < FSIZE; sy++) {
          const yy = oy + sy;
          if (yy < ry0 || yy >= ry1) continue;
          for (let sx = 0; sx < FSIZE; sx++) {
            const xx = ox + sx;
            if (xx < rx0 || xx >= rx1) continue;
            const s = spr[sy * FSIZE + sx];
            const alpha = s >>> 24;
            if (alpha === 0) continue;
            const o = yy * CHUNK_PX + xx;
            out[o] = alpha === SHADOW_ALPHA ? shadeTint(out[o], 0.84, 1, 1.02) : shadeTint(s, fk, tint, 2 - tint);
          }
        }
      }
    }
  }

  /** The snow field at a world pixel: below the cover, there is snow. */
  private snowAt(wx: number, wy: number): number {
    const nz = this.snowNoise;
    return nz.value(wx / 22, wy / 22) * 0.62 + nz.value(wx / 6 + 50, wy / 6) * 0.28 + hash2(wx >> 1, wy >> 1, this.map.seed + 909) * 0.1;
  }

  /** A neighbour's pixel to show near the shared edge (dithered), or 0 for none. */
  private blendFrom(j: number, pri: number, dist: number, wx: number, wy: number, n: number, p: number): number {
    const ng = this.map.ground[j];
    if (GROUND_BLEND_PRIORITY[ng] <= pri || ng === Ground.Mountain) return 0;
    const chance = ((BLEND - dist) / BLEND) * 0.7;
    if (hash2(wx, wy, this.map.seed + n) >= chance) return 0;
    return this.art.ground[this.artId[j]][this.variant[j]][p];
  }
}

/** How much of the season's snow lies on the ground: building up through early winter, melting in early spring. */
function snowAmount(season: Season, dayOfSeason: number): number {
  if (season === Season.Winter) return dayOfSeason < 1 ? 0.25 : dayOfSeason < 2 ? 0.5 : dayOfSeason < 3 ? 0.75 : 1;
  if (season === Season.Spring) return dayOfSeason < 1 ? 0.6 : dayOfSeason < 2 ? 0.3 : 0;
  return 0;
}

function shadeTint(c: number, k: number, tr: number, tb: number): number {
  const r = Math.min(255, (c & 255) * k * tr);
  const g = Math.min(255, ((c >>> 8) & 255) * k);
  const b = Math.min(255, ((c >>> 16) & 255) * k * tb);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
