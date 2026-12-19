import { Sprite, Texture } from 'pixi.js';

type Key = [t: number, color: [number, number, number]];

// Multiply colors through the day: deep blue night, gold dawn and dusk, white daylight.
const KEYS: Key[] = [
  [0.0, [74, 86, 142]],
  [0.14, [80, 90, 140]],
  [0.2, [236, 178, 140]],
  [0.27, [255, 246, 228]],
  [0.33, [255, 255, 255]],
  [0.7, [255, 255, 255]],
  [0.76, [252, 214, 168]],
  [0.81, [214, 136, 120]],
  [0.87, [86, 92, 146]],
  [1.0, [74, 86, 142]],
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

/** A full-screen sprite that tints the world below it by multiplying. */
export class DayNightOverlay {
  readonly sprite = new Sprite(Texture.WHITE);
  constructor() {
    this.sprite.blendMode = 'multiply';
    this.sprite.eventMode = 'none';
  }
  resize(w: number, h: number): void {
    this.sprite.width = w;
    this.sprite.height = h;
  }
  update(timeOfDay: number): void {
    const c = lightColor(timeOfDay);
    this.sprite.tint = c;
    this.sprite.visible = c !== 0xffffff;
  }
}

/** True during the hours when homes and fires glow. */
export function isDark(t: number): boolean {
  return t < 0.24 || t > 0.78;
}
