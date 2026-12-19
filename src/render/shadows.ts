import { type Animals, SPECIES } from '../sim/animals';
import { Container, Graphics, Rectangle, type Renderer, RenderTexture, Sprite, Texture } from 'pixi.js';
import type { Population } from '../sim/population';
import type { TileMap } from '../world/mapgen';
import { FEATURE_COUNT, Feature } from '../world/terrain';
import type { Light, Sun } from './lighting';
import { FSIZE, FVARIANTS, SHADOW_ALPHA, TILE, type SeasonArt } from './tileArt';
import type { TerrainRenderer } from './terrainRenderer';

/** How tall things are, in shadow-length units (a full-grown oak is 1). */
const HEIGHT: Partial<Record<Feature, number>> = {
  [Feature.TreeBroadleaf]: 1,
  [Feature.TreeConifer]: 1.3,
  [Feature.TreeJungle]: 1.1,
  [Feature.TreeBirch]: 1,
  [Feature.TreePine]: 1.2,
  [Feature.FruitTree]: 0.7,
  [Feature.DeadTree]: 0.9,
  [Feature.BerryBush]: 0.3,
  [Feature.Shrub]: 0.3,
  [Feature.Boulder]: 0.35,
  [Feature.StoneDeposit]: 0.3,
  [Feature.IronDeposit]: 0.3,
  [Feature.CoalDeposit]: 0.3,
  [Feature.GoldDeposit]: 0.3,
  [Feature.Reeds]: 0.25,
  [Feature.Fern]: 0.12,
};
/** Body length of each animal kind, world pixels, for its shadow. */
const ANIMAL_SIZE = [11, 8, 3.5, 8, 7];
const PX_PER_HEIGHT = 10;
const WALL_HEIGHT = 0.7;
const PERSON_HEIGHT = 0.55;

export interface ShadowCaster {
  x: number; // world pixels, where it stands
  y: number;
  height: number;
  /** Half-width of the shadow blob, pixels. */
  radius: number;
}

/**
 * Shadows that move: through the day they swing from west to east and shorten toward noon;
 * at night, anything near a torch or hearth throws a shadow away from the flame.
 * Shadows from trees are cut away where they would fall on the tree itself.
 */
export class ShadowLayer {
  /** Sits in the world between the ground and the walls; shows the shadow texture. */
  readonly container = new Container();
  /** Everything that casts a shadow, drawn black into a half-resolution texture each frame. */
  private readonly scene = new Container();
  private readonly casts = new Container();
  private readonly erasers = new Container();
  private readonly walls = new Graphics();
  private rt: RenderTexture;
  private readonly display: Sprite;
  private frames: Texture[][] = [];
  private readonly castPool: Sprite[] = [];
  private readonly erasePool: Sprite[] = [];
  private readonly blobPool: Sprite[] = [];
  private blobTex: Texture;
  private art: SeasonArt | null = null;
  private nCast = 0;
  private nErase = 0;
  private nBlob = 0;
  private lastKey = '';
  private skip = 0;

  constructor(
    private readonly map: TileMap,
    private readonly terrain: TerrainRenderer,
    private readonly renderer: Renderer,
  ) {
    this.container.eventMode = 'none';
    this.casts.addChild(this.walls);
    this.scene.addChild(this.casts, this.erasers);
    this.rt = RenderTexture.create({ width: 2, height: 2, resolution: 0.5 });
    this.display = new Sprite(this.rt);
    this.container.addChild(this.display);
    this.blobTex = blobTexture();
  }

  resize(w: number, h: number): void {
    this.rt.resize(w, h);
    this.display.texture = this.rt;
  }

  /** Builds silhouettes of every plant and rock for this season's art. */
  private buildAtlas(art: SeasonArt): void {
    this.art = art;
    const canvas = document.createElement('canvas');
    canvas.width = FSIZE * FVARIANTS;
    canvas.height = FSIZE * FEATURE_COUNT;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(canvas.width, canvas.height);
    const out = new Uint32Array(img.data.buffer);
    for (let f = 1; f < FEATURE_COUNT; f++) {
      for (let v = 0; v < FVARIANTS; v++) {
        const spr = art.feature[f]?.[v];
        if (!spr) continue;
        for (let y = 0; y < FSIZE; y++) {
          for (let x = 0; x < FSIZE; x++) {
            const a = spr[y * FSIZE + x] >>> 24;
            if (a && a !== SHADOW_ALPHA) out[(f * FSIZE + y) * canvas.width + v * FSIZE + x] = 0xffffffff;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    const base = Texture.from(canvas);
    base.source.scaleMode = 'nearest';
    this.frames = [];
    for (let f = 0; f < FEATURE_COUNT; f++) {
      this.frames[f] = [];
      for (let v = 0; v < FVARIANTS; v++) this.frames[f][v] = new Texture({ source: base.source, frame: new Rectangle(v * FSIZE, f * FSIZE, FSIZE, FSIZE) });
    }
  }

  private cast(): Sprite {
    let s = this.castPool[this.nCast];
    if (!s) {
      s = new Sprite();
      s.anchor.set(0.5);
      s.tint = 0x000000;
      this.castPool.push(s);
      this.casts.addChild(s);
    }
    this.nCast++;
    s.visible = true;
    return s;
  }

  private eraser(): Sprite {
    let s = this.erasePool[this.nErase];
    if (!s) {
      s = new Sprite();
      s.anchor.set(0.5);
      s.blendMode = 'erase';
      this.erasePool.push(s);
      this.erasers.addChild(s);
    }
    this.nErase++;
    s.visible = true;
    return s;
  }

  private blob(): Sprite {
    let s = this.blobPool[this.nBlob];
    if (!s) {
      s = new Sprite(this.blobTex);
      s.anchor.set(0.12, 0.5);
      s.tint = 0x000000;
      this.blobPool.push(s);
      this.casts.addChild(s);
    }
    this.nBlob++;
    s.visible = true;
    return s;
  }

  /**
   * Places every shadow in view. `lights` with their current levels are used once the sun is
   * down; walls are wall pieces in world pixels.
   */
  update(
    view: { x: number; y: number; w: number; h: number },
    sun: Sun,
    night: number,
    lights: ReadonlyArray<{ light: Light; level: number }>,
    pop: Population,
    animals: Animals | null,
    walls: ReadonlyArray<{ x: number; y: number; w: number; h: number }>,
    props: ReadonlyArray<ShadowCaster>,
    world: Container,
  ): void {
    const art = this.terrain.seasonArt;
    if (art !== this.art) this.buildAtlas(art);
    // When the view is still, shadows only need redrawing a few times a second (people move).
    const key = `${world.position.x.toFixed(1)},${world.position.y.toFixed(1)},${world.scale.x.toFixed(4)}`;
    if (key === this.lastKey && ++this.skip < 3 && this.container.visible) return;
    this.lastKey = key;
    this.skip = 0;
    this.nCast = this.nErase = this.nBlob = 0;
    const tilesInView = (view.w / TILE) * (view.h / TILE);
    const useSun = sun.strength > 0.12;
    const strength = useSun ? sun.strength : night;
    // Too far out to see shadows, or nothing to cast them.
    const show = tilesInView < 9000 && strength > 0.05 && (useSun || lights.length > 0);
    this.container.visible = show;
    this.walls.clear();
    if (show) {
      this.display.alpha = useSun ? 0.42 * sun.strength : 0.55 * night;
      const vis = lights.filter((l) => l.level > 0.05 && l.light.x > view.x - l.light.radius && l.light.x < view.x + view.w + l.light.radius && l.light.y > view.y - l.light.radius && l.light.y < view.y + view.h + l.light.radius);
      /** Shadow direction and length for something at (x, y), or null if unlit. */
      const dirAt = (x: number, y: number): { dx: number; dy: number; len: number; a: number } | null => {
        if (useSun) return { dx: sun.dx, dy: sun.dy, len: sun.length, a: 1 };
        let best: { dx: number; dy: number; len: number; a: number } | null = null;
        let bestA = 0.04;
        for (const { light, level } of vis) {
          const ddx = x - light.x;
          const ddy = y - light.y;
          const d = Math.hypot(ddx, ddy);
          if (d >= light.radius || d < 1) continue;
          const a = level * (1 - d / light.radius);
          if (a > bestA) {
            bestA = a;
            best = { dx: ddx / d, dy: ddy / d, len: Math.min(3, 0.25 + d / 28), a: Math.min(1, a * 1.6) };
          }
        }
        return best;
      };

      // ---- plants and rocks ----
      const { width: W, height: H, feature } = this.map;
      const tx0 = Math.max(0, Math.floor(view.x / TILE) - 3);
      const ty0 = Math.max(0, Math.floor(view.y / TILE) - 3);
      const tx1 = Math.min(W - 1, Math.ceil((view.x + view.w) / TILE) + 3);
      const ty1 = Math.min(H - 1, Math.ceil((view.y + view.h) / TILE) + 3);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const f = feature[ty * W + tx] as Feature;
          if (!f) continue;
          const hgt = HEIGHT[f] ?? 0.3;
          const spot = this.terrain.featureSpot(tx, ty, f);
          const d = dirAt(spot.cx, spot.cy);
          if (!d) continue;
          const shift = hgt * PX_PER_HEIGHT * d.len;
          const tex = this.frames[f][spot.v];
          const c = this.cast();
          c.texture = tex;
          c.position.set(spot.cx + d.dx * shift, spot.cy + d.dy * shift);
          c.scale.set(1 + 0.22 * d.len * Math.abs(d.dx) * hgt, 1 + 0.22 * d.len * Math.abs(d.dy) * hgt);
          c.alpha = d.a;
          if (hgt >= 0.6) {
            // The trunk's shadow, joining the tree to its canopy shadow.
            const b = this.blob();
            b.texture = Texture.WHITE;
            b.anchor.set(0, 0.5);
            b.position.set(spot.cx, spot.cy);
            b.rotation = Math.atan2(d.dy, d.dx);
            b.scale.set(shift / 16, 2.5 / 16);
            b.alpha = d.a;
          }
          const e = this.eraser();
          e.texture = tex;
          e.position.set(spot.cx, spot.cy);
        }
      }

      // ---- people ----
      const x0 = view.x - 32;
      const y0 = view.y - 32;
      const x1 = view.x + view.w + 32;
      const y1 = view.y + view.h + 32;
      for (let i = 0; i < pop.count; i++) {
        if (!pop.alive[i]) continue;
        const px = pop.x[i] * TILE;
        const py = pop.y[i] * TILE;
        if (px < x0 || px > x1 || py < y0 || py > y1) continue;
        const d = dirAt(px, py);
        if (!d) continue;
        const lying = pop.activity[i] === 4; // asleep
        const shift = (lying ? 0.12 : PERSON_HEIGHT) * PX_PER_HEIGHT * d.len;
        const b = this.blob();
        b.texture = this.blobTex;
        b.anchor.set(0.12, 0.5);
        b.position.set(px, py + 1);
        b.rotation = Math.atan2(d.dy, d.dx);
        b.scale.set((4 + shift) / 16, 0.55);
        b.alpha = d.a;
      }

      // ---- animals ----
      if (animals) {
        for (let i = 0; i < animals.count; i++) {
          if (!animals.alive[i]) continue;
          const px = animals.x[i] * TILE;
          const py = animals.y[i] * TILE;
          if (px < x0 || px > x1 || py < y0 || py > y1) continue;
          const d = dirAt(px, py);
          if (!d) continue;
          const size = ANIMAL_SIZE[animals.species[i]] * Math.min(1, 0.55 + (0.45 * animals.age[i]) / SPECIES[animals.species[i]].adultAt);
          const shift = size * 0.09 * PX_PER_HEIGHT * d.len;
          const b = this.blob();
          b.texture = this.blobTex;
          b.anchor.set(0.12, 0.5);
          b.position.set(px, py + 1);
          b.rotation = Math.atan2(d.dy, d.dx);
          b.scale.set((size + shift) / 16, size / 14);
          b.alpha = d.a;
        }
      }

      // ---- props (tents, cart, torches) ----
      for (const p of props) {
        if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
        const d = dirAt(p.x, p.y);
        if (!d) continue;
        const shift = p.height * PX_PER_HEIGHT * d.len;
        const b = this.blob();
        b.texture = this.blobTex;
        b.anchor.set(0.12, 0.5);
        b.position.set(p.x, p.y);
        b.rotation = Math.atan2(d.dy, d.dx);
        b.scale.set((p.radius * 2 + shift) / 16, (p.radius * 2) / 8);
        b.alpha = d.a;
      }

      // ---- walls: each piece swept along the shadow ----
      for (const s of walls) {
        if (s.x + s.w < x0 || s.x > x1 || s.y + s.h < y0 || s.y > y1) continue;
        const d = dirAt(s.x + s.w / 2, s.y + s.h / 2);
        if (!d) continue;
        const shift = WALL_HEIGHT * PX_PER_HEIGHT * d.len;
        const steps = Math.ceil(shift);
        for (let k = 1; k <= steps; k++) {
          const o = (k / steps) * shift;
          this.walls.rect(s.x + d.dx * o, s.y + d.dy * o, s.w, s.h);
        }
        this.walls.fill({ color: 0x000000, alpha: d.a });
      }
    }
    for (let k = this.nCast; k < this.castPool.length; k++) this.castPool[k].visible = false;
    for (let k = this.nErase; k < this.erasePool.length; k++) this.erasePool[k].visible = false;
    for (let k = this.nBlob; k < this.blobPool.length; k++) this.blobPool[k].visible = false;
    if (!show) return;
    // Draw in screen space at half resolution, then lay the result over the world view.
    this.scene.position.copyFrom(world.position);
    this.scene.scale.copyFrom(world.scale);
    this.renderer.render({ container: this.scene, target: this.rt, clear: true, clearColor: [0, 0, 0, 0] });
    this.display.position.set(view.x, view.y);
    this.display.width = view.w;
    this.display.height = view.h;
  }
}

/** A soft-edged oval, 16 x 8. */
function blobTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 8;
  const g = c.getContext('2d')!;
  const img = g.createImageData(16, 8);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 16; x++) {
      const d = ((x - 7.5) / 8) ** 2 + ((y - 3.5) / 4) ** 2;
      const a = d < 0.6 ? 255 : d < 1 ? 160 : 0;
      const o = (y * 16 + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.scaleMode = 'nearest';
  return t;
}
