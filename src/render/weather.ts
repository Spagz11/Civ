import { Container, Graphics } from 'pixi.js';

export type WeatherKind = 'clear' | 'rain' | 'snow';

/**
 * Falling snow and rain, drawn over the land in screen space (under the light map, so a
 * snowy night is dark). Intensity eases in and out as the weather changes.
 */
export class Weather {
  readonly container = new Container();
  private readonly g = new Graphics();
  kind: WeatherKind = 'clear';
  /** 0..1, what the weather is heading for. */
  target = 0;
  private level = 0;
  private shown: WeatherKind = 'clear';
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly ps: Float32Array;
  private w = 800;
  private h = 400;
  private t = 0;

  constructor(private readonly count = 320) {
    this.container.addChild(this.g);
    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    this.ps = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.px[i] = Math.random();
      this.py[i] = Math.random();
      this.ps[i] = 0.5 + Math.random();
    }
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  set(kind: WeatherKind, intensity: number): void {
    this.kind = kind;
    this.target = kind === 'clear' ? 0 : intensity;
  }

  /** dt in real seconds; speed is the game speed (weather falls faster when time runs faster, a little). */
  update(dt: number, speed: number, zoom: number): void {
    this.t += dt;
    // Fade out before switching kinds, then fade in.
    const want = this.kind === this.shown ? this.target : 0;
    this.level += (want - this.level) * Math.min(1, dt * 0.6);
    if (this.level < 0.02 && this.kind !== this.shown) this.shown = this.kind;
    const g = this.g;
    g.clear();
    if (this.level < 0.02 || this.shown === 'clear') return;
    const n = Math.floor(this.count * this.level);
    const fast = Math.min(2, 1 + Math.max(0, speed - 1) * 0.08);
    const scale = Math.max(0.8, Math.min(2.2, zoom * 0.6));
    if (this.shown === 'snow') {
      for (let i = 0; i < n; i++) {
        const s = this.ps[i];
        this.py[i] += (dt * fast * (22 + 26 * s)) / this.h;
        this.px[i] += (dt * fast * (6 + Math.sin(this.t * 0.9 + i) * 10)) / this.w;
        if (this.py[i] > 1) {
          this.py[i] -= 1;
          this.px[i] = Math.random();
        }
        this.px[i] -= Math.floor(this.px[i]);
        const size = Math.max(1, Math.round((s > 1.2 ? 3 : 2) * scale * 0.6));
        g.rect(Math.round(this.px[i] * this.w), Math.round(this.py[i] * this.h), size, size);
      }
      g.fill({ color: 0xf2f4f8, alpha: 0.85 });
    } else {
      for (let i = 0; i < n; i++) {
        const s = this.ps[i];
        this.py[i] += (dt * fast * (420 + 160 * s)) / this.h;
        this.px[i] += (dt * fast * 60) / this.w;
        if (this.py[i] > 1) {
          this.py[i] -= 1;
          this.px[i] = Math.random();
        }
        this.px[i] -= Math.floor(this.px[i]);
        const x = this.px[i] * this.w;
        const y = this.py[i] * this.h;
        const len = 7 + 6 * s;
        g.moveTo(x, y).lineTo(x + len * 0.15, y + len);
      }
      g.stroke({ color: 0xa8b8c8, alpha: 0.45, width: 1 });
    }
  }
}
