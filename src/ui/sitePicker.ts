import { BIOMES } from '../world/biomes';
import { type Continent, Land, RIVER_NAMES, landName } from '../world/continent';
import { RACES, type RaceId } from '../world/races';
import { h } from './dom';
import { HOME_GLYPH, ROOF, TOWN_GLYPHS, outlineProvince, paintBorders, paintLand } from './landArt';

export interface PickResult {
  x: number;
  y: number;
}

/** Scale the borders layer is painted at; it is drawn scaled from there. */
const LAYER_S = 4;
const MIN_ZOOM_CELLS = 0.9;
const MAX_ZOOM = 14;

/**
 * The continent, full screen, to pan and pinch-zoom: about twenty kingdoms with their
 * territories, towns and roads, and wild land between them. Tap wild land to see what settling
 * there would be like, then found the settlement.
 */
export class SitePicker {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly side: HTMLElement;
  private readonly base: HTMLCanvasElement;
  private readonly borders: HTMLCanvasElement;
  private pick: PickResult;
  /** Screen pixels per cell, and where cell (0, 0) sits on the canvas. */
  private zoom = 3;
  private ox = 0;
  private oy = 0;
  private cw = 0;
  private ch = 0;
  private readonly pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private pinch: { d: number; zoom: number; cx: number; cy: number } | null = null;
  private moved = false;
  private queued = false;

  constructor(
    private readonly continent: Continent,
    private readonly founder: RaceId,
    private readonly onSettle: (p: PickResult) => void,
    onBack: () => void,
    onNewWorld: () => void,
    seedText: string,
  ) {
    this.base = paintLand(continent);
    this.borders = paintBorders(continent, LAYER_S);
    this.pick = continent.suggest(founder);
    this.canvas = h('canvas', { class: 'pick-map' });
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('wheel', this.wheel, { passive: false });
    this.side = h('div', { class: 'pick-side panel' });
    const zoomBtn = (label: string, f: number): HTMLElement => h('button', { class: 'btn small', onclick: () => this.zoomBy(f, this.cw / 2, this.ch / 2) }, label);
    this.el = h(
      'div',
      { class: 'picker' },
      h(
        'div',
        { class: 'pick-head' },
        h('button', { class: 'btn small', onclick: onBack }, '‹ Back'),
        h('span', { class: 'pick-title' }, 'Choose where to settle'),
        h('span', { class: 'note' }, `World ${seedText} · ${continent.shapeName} · ${continent.kingdoms.length} kingdoms`),
        h('button', { class: 'btn small', onclick: onNewWorld }, 'New world'),
      ),
      h(
        'div',
        { class: 'pick-body' },
        h('div', { class: 'pick-wrap' }, this.canvas, h('div', { class: 'pick-zoom' }, zoomBtn('+', 1.6), zoomBtn('−', 1 / 1.6))),
        this.side,
      ),
    );
    requestAnimationFrame(() => {
      this.layout();
      // Start zoomed in on the suggested spot, with the whole width a pan away.
      this.zoom = Math.max(this.fitZoom() * 1.8, 4);
      this.centerOn(this.pick.x + 0.5, this.pick.y + 0.5);
      this.drawSide();
      this.draw();
    });
    window.addEventListener('resize', this.layout);
  }

  destroy(): void {
    window.removeEventListener('resize', this.layout);
    this.el.remove();
  }

  /** The zoom that shows the whole continent. */
  private fitZoom(): number {
    const c = this.continent;
    return Math.min(this.cw / c.W, this.ch / c.H) * MIN_ZOOM_CELLS;
  }

  private layout = (): void => {
    const wrap = this.canvas.parentElement!;
    this.cw = Math.max(200, wrap.clientWidth);
    this.ch = Math.max(150, wrap.clientHeight);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.cw * dpr);
    this.canvas.height = Math.round(this.ch * dpr);
    this.canvas.style.width = `${this.cw}px`;
    this.canvas.style.height = `${this.ch}px`;
    this.clamp();
    this.request();
  };

  private centerOn(x: number, y: number): void {
    this.ox = this.cw / 2 - x * this.zoom;
    this.oy = this.ch / 2 - y * this.zoom;
    this.clamp();
  }

  /** Keeps the continent on screen: zoom no further out than all of it, and no panning it away. */
  private clamp(): void {
    const c = this.continent;
    this.zoom = Math.max(this.fitZoom(), Math.min(MAX_ZOOM, this.zoom));
    const mw = c.W * this.zoom;
    const mh = c.H * this.zoom;
    this.ox = mw <= this.cw ? (this.cw - mw) / 2 : Math.min(0, Math.max(this.cw - mw, this.ox));
    this.oy = mh <= this.ch ? (this.ch - mh) / 2 : Math.min(0, Math.max(this.ch - mh, this.oy));
  }

  private zoomBy(f: number, sx: number, sy: number): void {
    const cx = (sx - this.ox) / this.zoom;
    const cy = (sy - this.oy) / this.zoom;
    this.zoom *= f;
    this.clamp();
    this.ox = sx - cx * this.zoom;
    this.oy = sy - cy * this.zoom;
    this.clamp();
    this.request();
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down = (e: PointerEvent): void => {
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now() });
    if (this.pointers.size === 1) this.moved = false;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      this.moved = true;
    }
  };

  private move = (e: PointerEvent): void => {
    const q = this.pointers.get(e.pointerId);
    if (!q) return;
    const p = this.local(e);
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    q.x = p.x;
    q.y = p.y;
    if (Math.hypot(p.x - q.sx, p.y - q.sy) > 8) this.moved = true;
    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      // Zoom about the pinch centre, and follow it as it moves.
      const wx = (this.pinch.cx - this.ox) / this.zoom;
      const wy = (this.pinch.cy - this.oy) / this.zoom;
      this.zoom = this.pinch.zoom * (d / Math.max(10, this.pinch.d));
      this.clamp();
      this.ox = cx - wx * this.zoom;
      this.oy = cy - wy * this.zoom;
      this.pinch.cx = cx;
      this.pinch.cy = cy;
      this.clamp();
      this.request();
      return;
    }
    if (this.moved) {
      this.ox += dx;
      this.oy += dy;
      this.clamp();
      this.request();
    }
  };

  private up = (e: PointerEvent): void => {
    const q = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (!q || this.moved || this.pointers.size) return;
    // A tap: choose that spot.
    const p = this.local(e);
    const c = this.continent;
    const x = Math.floor((p.x - this.ox) / this.zoom);
    const y = Math.floor((p.y - this.oy) / this.zoom);
    if (x < 0 || y < 0 || x >= c.W || y >= c.H) return;
    this.pick = { x, y };
    this.drawSide();
    this.request();
  };

  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = this.local(e);
    this.zoomBy(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  };

  private request(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  private draw(): void {
    const c = this.continent;
    const z = this.zoom;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1c3440';
    ctx.fillRect(0, 0, this.cw, this.ch);
    ctx.drawImage(this.base, this.ox, this.oy, c.W * z, c.H * z);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.borders, this.ox, this.oy, c.W * z, c.H * z);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.translate(this.ox, this.oy);
    const p = c.provinceAt(this.pick.x, this.pick.y);
    const problem = c.settleProblem(this.pick.x, this.pick.y);
    if (p) outlineProvince(ctx, c, p.id, z, problem ? 'rgba(230, 110, 80, 0.95)' : 'rgba(255, 226, 140, 0.95)');
    // Towns: glyphs sized for the zoom, within limits so they stay readable.
    const unit = (size: number): number => Math.max(1, Math.min(4, Math.round(z * (size === 3 ? 0.42 : 0.34))));
    for (const s of c.seats) {
      this.glyphAt(ctx, s.x + 0.5, s.y + 0.5, unit(s.size), TOWN_GLYPHS[s.size], { o: '#1a130e', r: ROOF[s.race], w: '#c8b088', d: '#3a2a1a', t: '#8a8478' });
    }
    // Names: kingdoms at their capitals; towns too once zoomed in.
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    const kFont = Math.round(Math.max(10, Math.min(16, z * 2.6)));
    for (const k of c.kingdoms) {
      const cap = c.seats[k.capital];
      const sy = (cap.y + 0.5) * z - unit(3) * 7 - 3;
      ctx.font = `700 ${kFont}px ui-monospace, Menlo, monospace`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(16, 12, 8, 0.9)';
      ctx.strokeText(z >= 3.2 ? k.name : cap.name, (cap.x + 0.5) * z, sy);
      ctx.fillStyle = k.color;
      ctx.fillText(z >= 3.2 ? k.name : cap.name, (cap.x + 0.5) * z, sy);
    }
    if (z >= 6) {
      ctx.font = `600 ${Math.round(Math.min(13, z * 1.6))}px ui-monospace, Menlo, monospace`;
      for (const s of c.seats) {
        if (s.size === 3) continue;
        const sy = (s.y + 0.5) * z - unit(s.size) * 6 - 2;
        ctx.strokeText(s.name, (s.x + 0.5) * z, sy);
        ctx.fillStyle = '#e8dcc0';
        ctx.fillText(s.name, (s.x + 0.5) * z, sy);
      }
    }
    // The chosen spot: a banner.
    this.glyphAt(ctx, this.pick.x + 0.5, this.pick.y + 0.5, Math.max(2, Math.min(5, Math.round(z * 0.5))), HOME_GLYPH, { o: '#1a130e', f: problem ? '#d05a3a' : '#f0c040', w: '#d8c8a0', d: '#3a2a1a' });
    ctx.restore();
  }

  /** A pixel glyph standing on cell point (x, y), u screen pixels to a glyph pixel. */
  private glyphAt(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, rows: string[], cols: Record<string, string>): void {
    const ox = Math.round(x * this.zoom - (rows[0].length * u) / 2);
    const oy = Math.round(y * this.zoom - rows.length * u + u);
    rows.forEach((row, ry) =>
      [...row].forEach((chr, rx) => {
        if (chr === '.') return;
        ctx.fillStyle = cols[chr];
        ctx.fillRect(ox + rx * u, oy + ry * u, u, u);
      }),
    );
  }

  private drawSide(): void {
    const c = this.continent;
    const { x, y } = this.pick;
    const p = c.provinceAt(x, y);
    const problem = c.settleProblem(x, y);
    const kids: Array<HTMLElement | string> = [];
    if (!p) {
      kids.push(h('h5', {}, 'Open water'), h('div', { class: 'note' }, 'Drag to look around, pinch to zoom, and tap the wild land between the kingdoms to choose a spot.'));
      this.side.replaceChildren(...kids);
      return;
    }
    const b = c.siteBiome(x, y);
    const base = BIOMES[p.biome];
    const here = c.land[y * c.W + x] as Land;
    const winter = b.winter <= 0.05 ? 'None: a wet season instead' : b.winter < 0.35 ? 'Mild' : b.winter < 0.6 ? 'Cold' : b.winter < 0.85 ? 'Long and harsh' : 'Deadly';
    const grade = (v: number): string => (v < 0.15 ? 'Scarce' : v < 0.35 ? 'Some' : v < 0.6 ? 'Plenty' : 'Abundant');
    const water = [
      b.riverSize ? RIVER_NAMES[b.riverSize] : b.rivers ? (b.rivers > 1 ? 'Streams' : 'A stream') : '',
      b.seaCoast ? 'Sea coast' : '',
      b.lakeSide ? 'A lake' : '',
      !b.rivers && !b.seaCoast && !b.lakeSide ? 'Ponds only: dig wells' : '',
    ].filter(Boolean).join(', ');
    // The nearest realms, by their nearest town.
    const realms = c.kingdoms
      .map((k) => ({ k, d: Math.min(...k.seats.map((s) => Math.hypot(c.seats[s].x - x, c.seats[s].y - y))) }))
      .sort((a, b2) => a.d - b2.d)
      .slice(0, 5);
    const onRoad = (() => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (c.road[(y + dy) * c.W + x + dx]) return true;
      return false;
    })();
    const row = (k: string, v: string | HTMLElement): HTMLElement => h('div', { class: 'prow' }, h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', {}, v) : v);
    kids.push(
      h('h5', {}, p.name),
      h('div', { class: 'ptype' }, `${base.name} · ${landName(here)}`),
      row('Held by', p.realm >= 0 ? h('span', { style: { color: c.kingdoms[p.realm].color } }, c.kingdoms[p.realm].name) : h('span', { class: 'good' }, 'Nobody: wild land')),
      h('div', { class: 'note' }, base.blurb),
      row('Lie of land', b.layout ?? ''),
      row('Winters', winter),
      row('Water', water),
      row('Wood', grade(b.forest)),
      row('Stone & ore', b.ruggedness > 0.55 || b.minerals > 1.2 ? 'Rich' : b.ruggedness > 0.3 ? 'Some' : 'Little'),
      row('Farmland', b.moisture < 0.25 || b.winter > 0.85 ? 'Poor' : b.moisture > 0.85 ? 'Wet' : b.ruggedness > 0.6 ? 'Thin' : 'Good'),
      row('Roads', onRoad ? 'A road passes near: more caravans' : 'Off the roads'),
      row('Difficulty', h('span', { class: b.difficulty === 'Easy' ? 'good' : b.difficulty === 'Normal' ? '' : 'bad' }, b.difficulty)),
      h('h6', {}, 'Nearest kingdoms'),
      ...realms.map(({ k, d }) =>
        h(
          'div',
          { class: 'prow' },
          h('span', { class: 'k' }, h('span', { class: 'sw', style: { background: k.color } }), ` ${k.name}`),
          h('span', {}, `${RACES[k.race].plural}${k.race === this.founder ? ' (kin)' : ''} · ${Math.max(1, Math.round(d / 12))} d`),
        ),
      ),
    );
    if (problem) kids.push(h('div', { class: 'warn' }, problem));
    kids.push(
      h(
        'button',
        { class: 'btn primary settle', disabled: problem ? 'true' : null, onclick: () => !problem && this.onSettle(this.pick) },
        'Found settlement',
      ),
    );
    this.side.replaceChildren(...kids);
  }
}
