import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { Noise2D } from '../core/noise';
import { hash2 } from '../core/rng';
import type { TileMap } from '../world/mapgen';
import { GROUND_BLEND_PRIORITY, Ground, isWater } from '../world/terrain';
import { Season } from '../sim/time';
import { ART_ICE, ART_SNOWPEAK, SHADOW_ALPHA, TILE, VARIANTS, buildSeasonArt, type SeasonArt } from './tileArt';

export const CHUNK_TILES = 32;
const CHUNK_PX = CHUNK_TILES * TILE;
const BLEND = 5; // pixels of dithered blending at tile edges

interface Chunk {
  cx: number;
  cy: number;
  pixels: Uint32Array;
  source: BufferImageSource;
  sprite: Sprite;
  dirty: boolean;
}

/**
 * Draws the ground and everything standing on it into large chunk textures.
 * Chunks are redrawn only when something changes: a season turns, a tree is cut.
 */
export class TerrainRenderer {
  readonly container = new Container();
  private readonly chunks: Chunk[] = [];
  private readonly chunksX: number;
  private readonly chunksY: number;
  private art!: SeasonArt;
  private season: Season | -1 = -1;
  /** Per-tile brightness from hillshading and broad color drift. */
  private readonly shade: Float32Array;
  private readonly variant: Uint8Array;

  constructor(private readonly map: TileMap) {
    this.chunksX = Math.ceil(map.width / CHUNK_TILES);
    this.chunksY = Math.ceil(map.height / CHUNK_TILES);
    this.shade = new Float32Array(map.width * map.height);
    this.variant = new Uint8Array(map.width * map.height);
    this.computeShading();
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
        this.chunks.push({ cx, cy, pixels, source, sprite, dirty: true });
      }
    }
  }

  get pixelWidth(): number {
    return this.map.width * TILE;
  }
  get pixelHeight(): number {
    return this.map.height * TILE;
  }

  setSeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.art = buildSeasonArt(season, this.map.biome);
    for (const c of this.chunks) c.dirty = true;
  }

  /** Marks the chunk holding a tile for redrawing, e.g. after a tree is felled. */
  invalidateTile(x: number, y: number): void {
    const cx = Math.floor(x / CHUNK_TILES);
    const cy = Math.floor(y / CHUNK_TILES);
    const c = this.chunks[cy * this.chunksX + cx];
    if (c) c.dirty = true;
    // Edge blending reaches into neighbouring chunks.
    if (x % CHUNK_TILES === 0 && cx > 0) this.chunks[cy * this.chunksX + cx - 1].dirty = true;
    if (x % CHUNK_TILES === CHUNK_TILES - 1 && cx < this.chunksX - 1) this.chunks[cy * this.chunksX + cx + 1].dirty = true;
    if (y % CHUNK_TILES === 0 && cy > 0) this.chunks[(cy - 1) * this.chunksX + cx].dirty = true;
    if (y % CHUNK_TILES === CHUNK_TILES - 1 && cy < this.chunksY - 1) this.chunks[(cy + 1) * this.chunksX + cx].dirty = true;
  }

  get pendingChunks(): number {
    let n = 0;
    for (const c of this.chunks) if (c.dirty) n++;
    return n;
  }

  /**
   * Redraws dirty chunks within a time budget, visible ones first.
   * The view rectangle is in world pixels.
   */
  update(view: { x: number; y: number; w: number; h: number }, budgetMs = 8): void {
    const start = performance.now();
    const dirty = this.chunks.filter((c) => c.dirty);
    if (!dirty.length) return;
    const vcx = (view.x + view.w / 2) / CHUNK_PX;
    const vcy = (view.y + view.h / 2) / CHUNK_PX;
    dirty.sort((a, b) => Math.hypot(a.cx + 0.5 - vcx, a.cy + 0.5 - vcy) - Math.hypot(b.cx + 0.5 - vcx, b.cy + 0.5 - vcy));
    for (const c of dirty) {
      this.drawChunk(c);
      if (performance.now() - start > budgetMs) break;
    }
  }

  /** Draws everything now; used while the loading screen is up. */
  drawAll(): void {
    for (const c of this.chunks) if (c.dirty) this.drawChunk(c);
  }

  private computeShading(): void {
    const { width: W, height: H, elevation, ground, seed } = this.map;
    const drift = new Noise2D(seed ^ 0xabcdef);
    const e = (x: number, y: number): number => elevation[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const g = ground[i];
        let s = 1 + (drift.fbm(x / 18, y / 18, 3) - 0.5) * 0.12;
        if (!isWater(g)) {
          // Light from the upper left: slopes facing it are brighter.
          const dzdx = e(x + 1, y) - e(x - 1, y);
          const dzdy = e(x, y + 1) - e(x, y - 1);
          const k = g === Ground.Mountain || g === Ground.Rock ? 0.022 : 0.014;
          s += Math.max(-0.2, Math.min(0.2, -(dzdx + dzdy) * k));
        } else if (g === Ground.DeepWater) {
          s *= 0.94;
        }
        this.shade[i] = s;
        this.variant[i] = Math.floor(hash2(x, y, seed + 3) * VARIANTS);
      }
    }
  }

  /** Average shade of the (up to) four tiles meeting at a tile corner. */
  private cornerShade(cx: number, cy: number): number {
    const { width: W, height: H } = this.map;
    let sum = 0;
    let n = 0;
    for (let y = cy - 1; y <= cy; y++) {
      for (let x = cx - 1; x <= cx; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        sum += this.shade[y * W + x];
        n++;
      }
    }
    return n ? sum / n : 1;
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

  private drawChunk(c: Chunk): void {
    const { width: W, height: H, ground, feature, seed } = this.map;
    const art = this.art;
    const out = c.pixels;
    const tx0 = c.cx * CHUNK_TILES;
    const ty0 = c.cy * CHUNK_TILES;
    const foam = 0xffc8dcdc >>> 0;

    for (let ty = ty0; ty < Math.min(H, ty0 + CHUNK_TILES); ty++) {
      for (let tx = tx0; tx < Math.min(W, tx0 + CHUNK_TILES); tx++) {
        const i = ty * W + tx;
        const g = ground[i] as Ground;
        const a = this.artFor(i);
        const own = art.ground[a][this.variant[i]];
        const pri = GROUND_BLEND_PRIORITY[g];
        // Shading is interpolated across the tile from its corners, so slopes look smooth.
        const k00 = this.cornerShade(tx, ty);
        const k10 = this.cornerShade(tx + 1, ty);
        const k01 = this.cornerShade(tx, ty + 1);
        const k11 = this.cornerShade(tx + 1, ty + 1);
        const water = isWater(g);

        // Neighbours: left, right, up, down.
        const nIdx = [tx > 0 ? i - 1 : -1, tx < W - 1 ? i + 1 : -1, ty > 0 ? i - W : -1, ty < H - 1 ? i + W : -1];
        const nArt: (Uint32Array | null)[] = [null, null, null, null];
        const nLand = [false, false, false, false];
        const nMountain = [false, false, false, false];
        for (let n = 0; n < 4; n++) {
          const j = nIdx[n];
          if (j < 0) continue;
          const ng = ground[j] as Ground;
          nLand[n] = !isWater(ng);
          nMountain[n] = ng === Ground.Mountain;
          if (GROUND_BLEND_PRIORITY[ng] > pri && ng !== Ground.Mountain) {
            nArt[n] = art.ground[this.artFor(j)][this.variant[j]];
          }
        }
        const isMountain = g === Ground.Mountain;
        const mountainAbove = nMountain[2];

        const ox = (tx - tx0) * TILE;
        const oy = (ty - ty0) * TILE;
        for (let py = 0; py < TILE; py++) {
          const wy = ty * TILE + py;
          for (let px = 0; px < TILE; px++) {
            const wx = tx * TILE + px;
            const p = py * TILE + px;
            let col = own[p];
            const fx = (px + 0.5) / TILE;
            const fy = (py + 0.5) / TILE;
            let kk = (k00 * (1 - fx) + k10 * fx) * (1 - fy) + (k01 * (1 - fx) + k11 * fx) * fy;
            // Dithered blending toward higher-priority neighbours.
            const dist = [px, TILE - 1 - px, py, TILE - 1 - py];
            for (let n = 0; n < 4; n++) {
              const na = nArt[n];
              if (!na || dist[n] >= BLEND) continue;
              const chance = ((BLEND - dist[n]) / BLEND) * 0.7;
              if (hash2(wx, wy, seed + n) < chance) {
                col = na[p];
                break;
              }
            }
            // Shoreline foam on water next to land.
            if (water) {
              for (let n = 0; n < 4; n++) {
                if (!nLand[n]) continue;
                if (dist[n] === 0 || (dist[n] === 1 && hash2(wx, wy, seed + 40) < 0.35)) {
                  col = foam;
                }
              }
            }
            // Cliffs: mountain tiles darken toward a drop and catch light at their top edge.
            if (isMountain) {
              if (!nMountain[3] && py >= TILE - 5) kk *= 0.62 + (TILE - 1 - py) * 0.07;
              if (!mountainAbove && py <= 1) kk *= 1.18;
            } else if (mountainAbove && py <= 2) {
              kk *= 0.72 + py * 0.08; // shadow at the foot of a cliff
            }
            out[(oy + py) * CHUNK_PX + ox + px] = shadePixel(col, kk);
          }
        }

      }
    }

    // Features in a second pass, row by row so lower sprites overlap upper ones. Sprites are
    // nudged off-center for a natural look, so tiles just outside the chunk can reach in.
    const x0 = Math.max(0, tx0 - 1);
    const x1 = Math.min(W - 1, tx0 + CHUNK_TILES);
    const y0 = Math.max(0, ty0 - 1);
    const y1 = Math.min(H - 1, ty0 + CHUNK_TILES);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const i = ty * W + tx;
        const f = feature[i];
        if (!f) continue;
        const spr = art.feature[f][(this.variant[i] + f) % VARIANTS];
        const fk = 0.55 + 0.45 * this.shade[i];
        const jx = Math.floor(hash2(tx, ty, seed + 71) * 7) - 3;
        const jy = Math.floor(hash2(tx, ty, seed + 72) * 5) - 2;
        const ox = (tx - tx0) * TILE + jx;
        const oy = (ty - ty0) * TILE + jy;
        for (let py = 0; py < TILE; py++) {
          const yy = oy + py;
          if (yy < 0 || yy >= CHUNK_PX) continue;
          for (let px = 0; px < TILE; px++) {
            const xx = ox + px;
            if (xx < 0 || xx >= CHUNK_PX) continue;
            const s = spr[py * TILE + px];
            const alpha = s >>> 24;
            if (alpha === 0) continue;
            const o = yy * CHUNK_PX + xx;
            out[o] = alpha === SHADOW_ALPHA ? shadePixel(out[o], 0.7) : shadePixel(s, fk);
          }
        }
      }
    }
    c.source.update();
    c.sprite.visible = true;
    c.dirty = false;
  }
}

function shadePixel(c: number, k: number): number {
  if (k === 1) return c;
  const r = Math.min(255, (c & 255) * k);
  const g = Math.min(255, ((c >>> 8) & 255) * k);
  const b = Math.min(255, ((c >>> 16) & 255) * k);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
