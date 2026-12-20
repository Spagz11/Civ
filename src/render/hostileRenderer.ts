import { type Container, Graphics, Sprite, Texture } from 'pixi.js';
import { gradeCanvas } from '../core/palette';
import { FoeKind, FoeMode, type Hostiles } from '../sim/hostiles';
import { ANIMAL_SCALE, BEAR, WOLF, type AnimalAtlas } from './animalArt';
import { goodsArt } from './colonyArt';
import type { PeopleAtlas } from './peopleArt';
import type { ShadowCaster } from './shadows';
import { TILE } from './tileArt';

let weaponTex: Texture | null = null;
/** A short blade or club held out in front, for anyone in a fight. Drawn at 2x. */
export function weaponTexture(): Texture {
  if (weaponTex) return weaponTex;
  const c = document.createElement('canvas');
  c.width = c.height = 12;
  const g = c.getContext('2d')!;
  const px = (x: number, y: number, col: string): void => {
    g.fillStyle = col;
    g.fillRect(x, y, 1, 1);
  };
  // Outline, then a grey blade with a bright edge, a dark crossguard and a wooden grip.
  for (let k = 0; k < 9; k++) {
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ])
      px(2 + k + dx, 9 - k + dy, '#1a130e');
  }
  for (let k = 0; k < 9; k++) px(2 + k, 9 - k, k < 2 ? '#6a4a2a' : k === 2 ? '#2a2420' : k > 6 ? '#e8e4d8' : '#b8b4aa');
  px(3, 9, '#1a130e');
  px(4, 6, '#3a3430');
  px(1, 8, '#3a3430');
  gradeCanvas(c);
  weaponTex = Texture.from(c);
  weaponTex.source.scaleMode = 'nearest';
  return weaponTex;
}

let hoodTex: Texture | null = null;
/** A ragged crimson hood seen from above: how bandits are told apart from townsfolk. Drawn at 2x. */
function hoodTexture(): Texture {
  if (hoodTex) return hoodTex;
  const c = document.createElement('canvas');
  c.width = c.height = 10;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const d = Math.hypot(x + 0.5 - 5, y + 0.5 - 5);
      if (d > 4.6) continue;
      const lit = x + y < 7 ? '#a8382a' : x + y > 11 ? '#4a1410' : '#7a2418';
      g.fillStyle = d > 3.7 ? '#1a130e' : lit;
      g.fillRect(x, y, 1, 1);
    }
  }
  // A frayed tail of cloth hanging down the back.
  g.fillStyle = '#5a1a12';
  g.fillRect(4, 8, 2, 2);
  gradeCanvas(c);
  hoodTex = Texture.from(c);
  hoodTex.source.scaleMode = 'nearest';
  return hoodTex;
}

/** Wolves and bears from the animal atlas, bandits from the people atlas in dark rags, with blades. */
export class HostileRenderer {
  private readonly sprites: Sprite[] = [];
  private readonly extras: Sprite[] = [];
  private readonly hoods: Sprite[] = [];
  private readonly bars = new Graphics();
  readonly casters: ShadowCaster[] = [];

  constructor(
    private readonly hostiles: Hostiles,
    private readonly layer: Container,
    private readonly animals: AnimalAtlas,
    private readonly people: PeopleAtlas,
  ) {
    this.bars.zIndex = 1e7;
    layer.addChild(this.bars);
  }

  update(view: { x: number; y: number; w: number; h: number }): void {
    let n = 0;
    let e = 0;
    let hd = 0;
    this.casters.length = 0;
    this.bars.clear();
    const m0 = TILE * 2;
    for (const f of this.hostiles.foes) {
      if (f.hp <= 0) continue;
      const px = f.x * TILE;
      const py = f.y * TILE;
      if (px < view.x - m0 || py < view.y - m0 || px > view.x + view.w + m0 || py > view.y + view.h + m0) continue;
      let s = this.sprites[n];
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5, 0.5);
        this.sprites.push(s);
        this.layer.addChild(s);
      }
      n++;
      s.visible = true;
      s.position.set(px, py);
      s.zIndex = Math.round(py);
      const step = Math.floor(f.anim * 3.2) % 4;
      const hurt = f.hurt > 0 ? 0xff7a60 : 0xffffff;
      if (f.kind === FoeKind.Bandit) {
        const frame = f.moving ? 1 + (step === 3 ? 1 : step) : f.cooldown > 0.8 ? 3 : 0;
        s.texture = this.people.frame(f.race, f.look, f.dir, frame);
        s.scale.set(1);
        // Dark, dirty rags and a crimson hood.
        s.tint = f.hurt > 0 ? hurt : 0x9a8a80;
        let hood = this.hoods[hd];
        if (!hood) {
          hood = new Sprite(hoodTexture());
          hood.anchor.set(0.5, 0.5);
          hood.scale.set(0.5);
          this.hoods.push(hood);
          this.layer.addChild(hood);
        }
        hd++;
        hood.visible = true;
        const ha = (f.dir * Math.PI) / 4;
        hood.position.set(px + Math.cos(ha) * 0.4, py + Math.sin(ha) * 0.4);
        hood.zIndex = Math.round(py) + 2;
        this.casters.push({ x: px, y: py + 3, height: 0.5, radius: 2.5 });
        let x = this.extras[e];
        if (!x) {
          x = new Sprite();
          x.anchor.set(0.5, 0.5);
          this.extras.push(x);
          this.layer.addChild(x);
        }
        e++;
        const a = (f.dir * Math.PI) / 4;
        x.visible = true;
        if (f.lootAmt) {
          x.texture = goodsArt().carry(f.loot);
          x.scale.set(1);
        } else {
          x.texture = weaponTexture();
          x.scale.set(0.5);
        }
        x.position.set(px + Math.cos(a) * 2.8, py + Math.sin(a) * 2.8 - 1);
        x.zIndex = Math.round(py) + (Math.sin(a) > -0.3 ? 1 : -1);
      } else {
        const frame = f.moving ? 1 + (Math.floor(f.anim * 3) % 2) : 0;
        s.texture = this.animals.frame(f.kind === FoeKind.Bear ? BEAR : WOLF, f.look, f.dir, frame);
        s.scale.set(ANIMAL_SCALE * (f.kind === FoeKind.Bear ? 1.05 : 0.95));
        s.tint = hurt;
        this.casters.push({ x: px, y: py, height: f.kind === FoeKind.Bear ? 0.6 : 0.4, radius: f.kind === FoeKind.Bear ? 5 : 3.5 });
      }
      // A small health bar once hurt.
      if (f.hp < f.maxHp && f.mode !== FoeMode.Gather) {
        const w = 8;
        const k = Math.max(0, f.hp / f.maxHp);
        this.bars.rect(px - w / 2 - 0.5, py - 8.5, w + 1, 2).fill({ color: 0x1a130e, alpha: 0.85 });
        this.bars.rect(px - w / 2, py - 8, w * k, 1).fill({ color: k > 0.5 ? 0xd0a040 : 0xd04030 });
      }
    }
    for (let k = n; k < this.sprites.length; k++) this.sprites[k].visible = false;
    for (let k = e; k < this.extras.length; k++) this.extras[k].visible = false;
    for (let k = hd; k < this.hoods.length; k++) this.hoods[k].visible = false;
  }
}
