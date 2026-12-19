import { Container, type Renderer, RenderTexture, Sprite, Texture } from 'pixi.js';
import { SUNRISE, SUNSET } from '../sim/time';

type Key = [t: number, color: [number, number, number]];

// The color of the light everywhere, through the day: deep blue night, gold dawn and dusk.
const KEYS: Key[] = [
  [0.0, [58, 70, 122]],
  [0.14, [64, 74, 124]],
  [0.2, [236, 170, 130]],
  [0.27, [255, 244, 226]],
  [0.33, [255, 255, 255]],
  [0.7, [255, 255, 255]],
  [0.76, [252, 210, 160]],
  [0.81, [206, 126, 112]],
  [0.87, [72, 80, 132]],
  [1.0, [58, 70, 122]],
];

export function lightColor(t: number): number {
  for (let k = 1; k < KEYS.length; k++) {
    const [t1, c1] = KEYS[k];
    if (t <= t1) {
      const [t0, c0] = KEYS[k - 1];
      const f = (t - t0) / (t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return (r << 16) | (g << 8) | b;
    }
  }
  return 0xffffff;
}

/** True during the hours when homes, torches and fires are lit. */
export function isDark(t: number): boolean {
  return t < 0.24 || t > 0.78;
}

/** How lit the night is by fires: 0 by day, 1 at night, easing at dusk and dawn. */
export function nightness(t: number): number {
  const ease = (a: number, b: number, x: number): number => Math.min(1, Math.max(0, (x - a) / (b - a)));
  return Math.max(1 - ease(0.2, 0.27, t), ease(0.74, 0.82, t));
}

/** Where the sun is: the way shadows point (screen x, y) and how long and strong they are. */
export interface Sun {
  dx: number;
  dy: number;
  /** Shadow length per unit of height. */
  length: number;
  /** 0 below the horizon, 1 in full sun. */
  strength: number;
}

export function sunAt(t: number): Sun {
  const day = (t - SUNRISE) / (SUNSET - SUNRISE); // 0 sunrise .. 1 sunset
  // Shadows swing from pointing west at dawn, through south-east at noon, to east at dusk.
  const a = Math.PI * (1 - Math.min(1, Math.max(0, day))) * 0.92 + 0.12;
  const elev = Math.sin(Math.PI * Math.min(1, Math.max(0, day)));
  const strength = Math.min(1, Math.max(0, (elev - 0.02) / 0.25));
  const length = Math.min(3.2, 0.55 / Math.max(0.17, elev) + 0.15);
  return { dx: Math.cos(a), dy: Math.sin(a) * 0.9, length, strength };
}

export interface Light {
  x: number; // world pixels
  y: number;
  radius: number; // world pixels
  color: number;
  intensity: number;
  flicker: number; // 0 steady .. 1 lively fire
  seed: number;
  sprite?: Sprite;
}

let lightTex: Texture | null = null;
function lightTexture(): Texture {
  if (lightTex) return lightTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.3)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  lightTex = Texture.from(c);
  return lightTex;
}

/**
 * A light map: each frame the ambient color of the hour is painted into a texture, every lamp,
 * torch and hearth adds its pool of light on top, and the result multiplies over the world.
 * So the night is truly dark, and only what the fires reach shows its colors.
 */
export class LightEngine {
  readonly sprite: Sprite;
  /** Small additive glows at the flames themselves, drawn above the darkness. */
  readonly glow = new Container();
  private readonly pools = new Container();
  private rt: RenderTexture;
  private readonly lights: Light[] = [];

  constructor(private readonly renderer: Renderer) {
    this.rt = RenderTexture.create({ width: 2, height: 2, resolution: 0.5 });
    this.sprite = new Sprite(this.rt);
    this.sprite.blendMode = 'multiply';
    this.sprite.eventMode = 'none';
    this.glow.eventMode = 'none';
  }

  resize(w: number, h: number): void {
    this.rt.resize(w, h);
    this.sprite.texture = this.rt;
    this.sprite.width = w;
    this.sprite.height = h;
  }

  add(l: Light): Light {
    const s = new Sprite(lightTexture());
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.position.set(l.x, l.y);
    l.sprite = s;
    this.pools.addChild(s);
    this.lights.push(l);
    return l;
  }

  remove(l: Light): void {
    const k = this.lights.indexOf(l);
    if (k >= 0) this.lights.splice(k, 1);
    l.sprite?.destroy();
  }

  clear(): void {
    for (const l of this.lights) l.sprite?.destroy();
    this.lights.length = 0;
  }

  /** Lights currently shining, for shadows. */
  get active(): readonly Light[] {
    return this.lights;
  }

  /** Current brightness of a light after flicker, 0..1. */
  level(l: Light, time: number): number {
    const f = l.flicker * (Math.sin(time * 8.3 + l.seed) * 0.05 + Math.sin(time * 21.7 + l.seed * 3) * 0.04);
    return l.intensity * (1 + f);
  }

  update(world: Container, timeOfDay: number, time: number): void {
    const ambient = lightColor(timeOfDay);
    const night = nightness(timeOfDay);
    this.sprite.visible = ambient !== 0xffffff;
    this.glow.visible = night > 0.05;
    if (!this.sprite.visible) return;
    // Lights grow in as the dark comes.
    for (const l of this.lights) {
      const s = l.sprite!;
      const lv = this.level(l, time) * night;
      s.visible = lv > 0.02;
      s.tint = l.color;
      s.alpha = Math.min(1, lv);
      s.scale.set(((l.radius * 2) / 128) * (1 + (lv - l.intensity * night) * 0.6));
    }
    this.pools.position.copyFrom(world.position);
    this.pools.scale.copyFrom(world.scale);
    this.renderer.render({
      container: this.pools,
      target: this.rt,
      clear: true,
      clearColor: [((ambient >> 16) & 255) / 255, ((ambient >> 8) & 255) / 255, (ambient & 255) / 255, 1],
    });
    this.glow.position.copyFrom(world.position);
    this.glow.scale.copyFrom(world.scale);
  }

  destroy(): void {
    this.clear();
    this.sprite.destroy();
    this.glow.destroy({ children: true });
    this.pools.destroy({ children: true });
    this.rt.destroy(true);
  }
}
