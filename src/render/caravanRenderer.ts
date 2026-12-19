import { type Container, Sprite, type Texture } from 'pixi.js';
import { hash2 } from '../core/rng';
import type { Caravans } from '../sim/trade';
import { ART_SCALE, Pix, mul } from './buildingArt';
import type { PeopleAtlas } from './peopleArt';
import type { ShadowCaster } from './shadows';
import { TILE } from './tileArt';

/** Pack mules, side view facing right: standing and two walking frames, in three coat colors. */
function muleTextures(): Texture[][] {
  const coats = [0x6e5e4e, 0x8a7a62, 0x4e463e];
  const packs = [
    [0x8a3a2e, 0xb8a478],
    [0x3e5a7a, 0x968458],
    [0x6a7a3a, 0xa88a58],
  ];
  return coats.map((coat, ci) =>
    [0, 1, 2].map((frame) => {
      const p = new Pix(36, 28);
      const legs = frame === 0 ? [0, 0, 0, 0] : frame === 1 ? [-2, 2, 2, -2] : [2, -2, -2, 2];
      const legX = [10, 13, 21, 24];
      legX.forEach((lx, k) => {
        const sway = legs[k];
        for (let y = 16; y < 24; y++) {
          const x = lx + Math.round((sway * (y - 16)) / 8);
          p.set(x, y, k % 2 ? 0x3a322a : 0x4a4036);
          p.set(x + 1, y, k % 2 ? 0x3a322a : 0x4a4036);
        }
        p.set(lx + sway, 24, 0x1a1410);
        p.set(lx + sway + 1, 24, 0x1a1410);
      });
      // Body and neck.
      p.oval(17, 14, 10, 5.2, (_dx, dy) => (dy < -0.4 ? mul(coat, 1.15) : dy > 0.5 ? mul(coat, 0.7) : coat));
      for (let k = 0; k < 6; k++) p.rect(25 + k, 8 + Math.floor(k * 0.4), 3, 6 - Math.floor(k * 0.6), coat);
      // Head, muzzle, long ears, eye.
      p.oval(31, 9.5, 3.6, 2.8, coat);
      p.oval(33.5, 10.5, 1.6, 1.6, 0x3a322a);
      p.rect(28, 3, 1, 5, coat);
      p.rect(30, 3, 1, 5, coat);
      p.set(31, 8, 0x14100c);
      // Mane and tail.
      for (let k = 0; k < 6; k++) p.set(26 + k, 7 + Math.floor(k * 0.4), 0x2a241e);
      for (let y = 12; y < 20; y++) p.set(7 - Math.floor((y - 12) / 4), y, 0x2a241e);
      // Packs: a bundle each side and a sack across the top, tied with rope.
      const [cloth, sack] = packs[ci];
      p.rect(11, 9, 11, 7, cloth);
      p.rect(11, 9, 11, 1, mul(cloth, 1.25));
      p.oval(16.5, 8, 5, 2.6, sack);
      for (let y = 7; y < 16; y++) p.set(16, y, 0x3a2a1a);
      p.rect(11, 12, 11, 1, 0x3a2a1a);
      p.outline();
      return p.toTexture();
    }),
  );
}

const MULE_SCALE = 0.62;

/** Draws every caravan on the road: merchants from the people atlas and their pack mules. */
export class CaravanRenderer {
  private readonly sprites: Sprite[] = [];
  private readonly mules: Texture[][];
  /** Shadow blobs for the walkers, refreshed each frame. */
  readonly casters: ShadowCaster[] = [];

  constructor(
    private readonly caravans: Caravans,
    private readonly layer: Container,
    private readonly atlas: PeopleAtlas,
  ) {
    this.mules = muleTextures();
  }

  update(view: { x: number; y: number; w: number; h: number }): void {
    let n = 0;
    this.casters.length = 0;
    const m0 = TILE * 2;
    for (const c of this.caravans.list) {
      c.members.forEach((m, k) => {
        const px = m.x * TILE;
        const py = m.y * TILE;
        if (px < view.x - m0 || py < view.y - m0 || px > view.x + view.w + m0 || py > view.y + view.h + m0) return;
        let s = this.sprites[n];
        if (!s) {
          s = new Sprite();
          this.sprites.push(s);
          this.layer.addChild(s);
        }
        n++;
        s.visible = true;
        s.position.set(px, py);
        s.zIndex = Math.round(py);
        const step = Math.floor(m.anim * 3.2) % 4;
        if (m.mule) {
          const frame = m.moving ? (step % 2 ? 1 : 2) : 0;
          s.texture = this.mules[Math.floor(hash2(c.id, k, 5) * 3)][frame];
          s.anchor.set(0.5, 0.82);
          const left = m.dir >= 3 && m.dir <= 5;
          s.scale.set(((left ? -1 : 1) * MULE_SCALE) / ART_SCALE, MULE_SCALE / ART_SCALE);
          this.casters.push({ x: px, y: py, height: 0.45, radius: 4 });
        } else {
          const frame = m.moving ? 1 + (step === 3 ? 1 : step) : 0;
          s.texture = this.atlas.frame(m.race, m.look, m.dir, frame);
          s.anchor.set(0.5, 0.5);
          s.scale.set(1);
          this.casters.push({ x: px, y: py + 3, height: 0.5, radius: 2.5 });
        }
      });
    }
    for (let k = n; k < this.sprites.length; k++) this.sprites[k].visible = false;
  }
}
