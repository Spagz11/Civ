import type { Container } from 'pixi.js';

export interface CameraOptions {
  worldWidth: number;
  worldHeight: number;
  minZoom?: number;
  maxZoom?: number;
  onTap?: (worldX: number, worldY: number) => void;
}

export type DragPhase = 'start' | 'move' | 'end' | 'cancel';
/** While a placing tool is active, one finger draws instead of panning. */
export type DragHandler = (phase: DragPhase, worldX: number, worldY: number) => void;

interface PointerInfo {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
}

/**
 * Touch-first camera: one finger pans with momentum, two fingers pinch-zoom around
 * their midpoint, a quick touch is a tap. Mouse drag and wheel work too, for desktop.
 */
export class Camera {
  x = 0; // world point at the screen's top-left
  y = 0;
  zoom = 1;
  minZoom: number;
  maxZoom: number;
  private vx = 0;
  private vy = 0;
  private readonly pointers = new Map<number, PointerInfo>();
  private pinchDist = 0;
  private pinchMid = { x: 0, y: 0 };
  private lastMoveTime = 0;
  private movedSincePinch = false;
  private viewW = 1;
  private viewH = 1;
  /** Set while a placing tool is active: one finger drags out an area, two fingers still pan and zoom. */
  dragTool: DragHandler | null = null;
  /** Asked on each one-finger press: return a handler to drag something (a corner handle), or null to pan. */
  grab: ((worldX: number, worldY: number) => DragHandler | null) | null = null;
  private dragging = false;
  private activeDrag: DragHandler | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly world: Container,
    private readonly opts: CameraOptions,
  ) {
    this.minZoom = opts.minZoom ?? 0.15;
    this.maxZoom = opts.maxZoom ?? 6;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('pointerleave', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
  }

  resize(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    // Never zoom out past the point where the whole map fits with a margin.
    const fit = Math.min(w / this.opts.worldWidth, h / this.opts.worldHeight);
    this.minZoom = Math.max(0.05, fit * 0.9);
    this.zoom = Math.max(this.zoom, this.minZoom);
    this.clamp();
    this.apply();
  }

  /** The visible rectangle in world pixels. */
  get view(): { x: number; y: number; w: number; h: number } {
    return { x: this.x, y: this.y, w: this.viewW / this.zoom, h: this.viewH / this.zoom };
  }

  centerOn(wx: number, wy: number, zoom = this.zoom): void {
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, zoom));
    this.x = wx - this.viewW / this.zoom / 2;
    this.y = wy - this.viewH / this.zoom / 2;
    this.clamp();
    this.apply();
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.x + sx / this.zoom, y: this.y + sy / this.zoom };
  }

  /** Called every frame: momentum after a flick. */
  update(dt: number): void {
    if (this.pointers.size === 0 && (Math.abs(this.vx) > 1 || Math.abs(this.vy) > 1)) {
      this.x -= (this.vx * dt) / this.zoom;
      this.y -= (this.vy * dt) / this.zoom;
      const decay = Math.pow(0.004, dt); // velocity falls to 0.4% per second
      this.vx *= decay;
      this.vy *= decay;
      this.clamp();
      this.apply();
    }
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent): void => {
    this.el.setPointerCapture?.(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, startX: p.x, startY: p.y, startTime: performance.now() });
    this.vx = 0;
    this.vy = 0;
    if (this.pointers.size === 1) {
      const w = this.screenToWorld(p.x, p.y);
      const h = this.dragTool ?? this.grab?.(w.x, w.y) ?? null;
      if (h) {
        this.dragging = true;
        this.activeDrag = h;
        h('start', w.x, w.y);
      }
    }
    if (this.pointers.size === 2) {
      if (this.dragging) {
        this.dragging = false;
        this.activeDrag?.('cancel', 0, 0);
        this.activeDrag = null;
      }
      this.beginPinch();
    }
  };

  private onMove = (e: PointerEvent): void => {
    const info = this.pointers.get(e.pointerId);
    if (!info) return;
    const p = this.local(e);
    const now = performance.now();
    if (this.pointers.size === 1 && this.dragging) {
      info.x = p.x;
      info.y = p.y;
      const w = this.screenToWorld(p.x, p.y);
      this.activeDrag?.('move', w.x, w.y);
    } else if (this.pointers.size === 1) {
      const dx = p.x - info.x;
      const dy = p.y - info.y;
      this.x -= dx / this.zoom;
      this.y -= dy / this.zoom;
      const dt = Math.max(1, now - this.lastMoveTime) / 1000;
      // Smoothed flick velocity in screen pixels per second.
      this.vx = this.vx * 0.6 + (dx / dt) * 0.4;
      this.vy = this.vy * 0.6 + (dy / dt) * 0.4;
      this.lastMoveTime = now;
      info.x = p.x;
      info.y = p.y;
      this.clamp();
      this.apply();
    } else if (this.pointers.size >= 2) {
      info.x = p.x;
      info.y = p.y;
      this.movedSincePinch = true;
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Zoom around the old midpoint, then follow the midpoint's movement.
      const anchor = this.screenToWorld(this.pinchMid.x, this.pinchMid.y);
      if (this.pinchDist > 0) this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * (dist / this.pinchDist)));
      this.x = anchor.x - mid.x / this.zoom;
      this.y = anchor.y - mid.y / this.zoom;
      this.pinchDist = dist;
      this.pinchMid = mid;
      this.clamp();
      this.apply();
    }
  };

  private onUp = (e: PointerEvent): void => {
    const info = this.pointers.get(e.pointerId);
    if (!info) return;
    this.pointers.delete(e.pointerId);
    const p = this.local(e);
    const moved = Math.hypot(p.x - info.startX, p.y - info.startY);
    const quick = performance.now() - info.startTime < 350;
    if (this.dragging) {
      this.dragging = false;
      const w = this.screenToWorld(p.x, p.y);
      this.activeDrag?.(e.type === 'pointerup' ? 'end' : 'cancel', w.x, w.y);
      this.activeDrag = null;
      this.vx = 0;
      this.vy = 0;
      return;
    }
    if (this.pointers.size === 0 && moved < 10 && quick && !this.movedSincePinch && e.type === 'pointerup') {
      this.vx = 0;
      this.vy = 0;
      const w = this.screenToWorld(p.x, p.y);
      this.opts.onTap?.(w.x, w.y);
    }
    // No flick if the finger rested before lifting.
    if (performance.now() - this.lastMoveTime > 80) {
      this.vx = 0;
      this.vy = 0;
    }
    if (this.pointers.size === 1) {
      // Continue panning with the remaining finger, without a jump.
      const rest = [...this.pointers.values()][0];
      rest.startX = rest.x;
      rest.startY = rest.y;
      this.vx = 0;
      this.vy = 0;
    }
    if (this.pointers.size === 0) this.movedSincePinch = false;
  };

  private beginPinch(): void {
    const [a, b] = [...this.pointers.values()];
    this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.movedSincePinch = false;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = { x: e.offsetX, y: e.offsetY };
    const anchor = this.screenToWorld(p.x, p.y);
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = anchor.x - p.x / this.zoom;
    this.y = anchor.y - p.y / this.zoom;
    this.clamp();
    this.apply();
  };

  private clamp(): void {
    const vw = this.viewW / this.zoom;
    const vh = this.viewH / this.zoom;
    const W = this.opts.worldWidth;
    const H = this.opts.worldHeight;
    // Allow a small margin past the edges; center the map when it is smaller than the view.
    const mx = vw * 0.15;
    const my = vh * 0.15;
    this.x = vw >= W ? (W - vw) / 2 : Math.min(W - vw + mx, Math.max(-mx, this.x));
    this.y = vh >= H ? (H - vh) / 2 : Math.min(H - vh + my, Math.max(-my, this.y));
  }

  private apply(): void {
    this.world.scale.set(this.zoom);
    this.world.position.set(-this.x * this.zoom, -this.y * this.zoom);
  }
}
