import type { Colony } from '../sim/colony';
import { ZONE_INFO } from '../sim/colony';
import { h } from './dom';

/**
 * A small map of the whole land in the top-right corner: the real terrain colors, what you
 * have built, and a frame showing where you are looking. Tap or drag on it to jump there.
 */
export class Minimap {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: HTMLCanvasElement;
  private readonly baseCtx: CanvasRenderingContext2D;
  private readonly pixels: Uint32Array;
  private readonly image: ImageData;

  constructor(
    private readonly W: number,
    private readonly H: number,
    onJump: (tileX: number, tileY: number) => void,
  ) {
    this.canvas = h('canvas', { class: 'minimap-canvas', width: String(W), height: String(H) });
    this.ctx = this.canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
    this.base.width = W;
    this.base.height = H;
    this.baseCtx = this.base.getContext('2d')!;
    this.image = this.baseCtx.createImageData(W, H);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.pixels.fill(0xff1a1612);
    this.el = h('div', { class: 'minimap panel' }, this.canvas);
    const jump = (e: PointerEvent): void => {
      const r = this.canvas.getBoundingClientRect();
      onJump(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H);
    };
    let down = false;
    this.canvas.addEventListener('pointerdown', (e) => {
      down = true;
      this.canvas.setPointerCapture(e.pointerId);
      jump(e);
    });
    this.canvas.addEventListener('pointermove', (e) => down && jump(e));
    this.canvas.addEventListener('pointerup', () => (down = false));
    this.canvas.addEventListener('pointercancel', () => (down = false));
  }

  /** Refreshes the terrain picture. */
  setTerrain(fill: (out: Uint32Array) => void): void {
    fill(this.pixels);
    this.baseCtx.putImageData(this.image, 0, 0);
  }

  /** Redraws buildings, zones and the view frame over the terrain. View is in tiles. */
  draw(colony: Colony, view: { x: number; y: number; w: number; h: number }, foes: ReadonlyArray<{ x: number; y: number }> = []): void {
    const g = this.ctx;
    g.drawImage(this.base, 0, 0);
    for (const z of colony.zones) {
      g.fillStyle = hex(ZONE_INFO[z.kind].color, 0.45);
      g.fillRect(z.x, z.y, z.w, z.h);
    }
    g.fillStyle = 'rgba(216,184,120,0.9)';
    for (const s of colony.stockpiles) g.fillRect(s.x, s.y, s.w, s.h);
    g.fillStyle = 'rgba(90,168,255,0.9)';
    for (const s of colony.sites) if (!s.upgrade) g.fillRect(s.x, s.y, s.w, s.h);
    g.fillStyle = '#c89048';
    for (const b of colony.buildings) g.fillRect(b.x, b.y, b.w, b.h);
    // Enemies: bright red marks, easy to spot on a phone.
    g.fillStyle = '#ff3a24';
    const d = Math.max(3, this.W / 64);
    for (const f of foes) g.fillRect(f.x - d / 2, f.y - d / 2, d, d);
    g.strokeStyle = '#fff2c8';
    g.lineWidth = Math.max(1.5, this.W / 110);
    const x = Math.max(0, view.x);
    const y = Math.max(0, view.y);
    g.strokeRect(x, y, Math.min(this.W, view.x + view.w) - x, Math.min(this.H, view.y + view.h) - y);
  }
}

function hex(c: number, a: number): string {
  return `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
}
