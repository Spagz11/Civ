import { BIOMES } from '../world/biomes';
import { type Continent, Land, landName } from '../world/continent';
import { RACES, type RaceId } from '../world/races';
import { h } from './dom';
import { HOME_GLYPH, ROOF, TOWN_GLYPHS, glyph, outlineProvince, paintBorders, paintLand } from './landArt';

export interface PickResult {
  x: number;
  y: number;
}

/**
 * The continent, full screen: tap anywhere on unclaimed land to see what settling there
 * would be like (the land, the winters, water, trees and stone, the nearest peoples), then
 * found the settlement. The seven peoples' towns and the lands they hold are marked.
 */
export class SitePicker {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly side: HTMLElement;
  private readonly base: HTMLCanvasElement;
  private borders: HTMLCanvasElement | null = null;
  private S = 3;
  private pick: PickResult;

  constructor(
    private readonly continent: Continent,
    private readonly founder: RaceId,
    private readonly onSettle: (p: PickResult) => void,
    onBack: () => void,
    onNewWorld: () => void,
    seedText: string,
  ) {
    this.base = paintLand(continent);
    this.pick = continent.suggest(founder);
    this.canvas = h('canvas', { class: 'pick-map' });
    this.canvas.addEventListener('pointerup', (e) => this.tap(e));
    this.side = h('div', { class: 'pick-side panel' });
    this.el = h(
      'div',
      { class: 'picker' },
      h(
        'div',
        { class: 'pick-head' },
        h('button', { class: 'btn small', onclick: onBack }, '‹ Back'),
        h('span', { class: 'pick-title' }, 'Choose where to settle'),
        h('span', { class: 'note' }, `World ${seedText}`),
        h('button', { class: 'btn small', onclick: onNewWorld }, 'New world'),
      ),
      h('div', { class: 'pick-body' }, h('div', { class: 'pick-wrap' }, this.canvas), this.side),
    );
    requestAnimationFrame(() => this.layout());
    window.addEventListener('resize', this.layout);
  }

  destroy(): void {
    window.removeEventListener('resize', this.layout);
    this.el.remove();
  }

  private layout = (): void => {
    const c = this.continent;
    const wrap = this.canvas.parentElement!;
    const availW = Math.max(200, wrap.clientWidth - 4);
    const availH = Math.max(150, wrap.clientHeight - 4);
    this.S = Math.max(1.5, Math.floor(Math.min(availW / c.W, availH / c.H) * 4) / 4);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cw = Math.round(c.W * this.S);
    const ch = Math.round(c.H * this.S);
    this.canvas.width = Math.round(cw * dpr);
    this.canvas.height = Math.round(ch * dpr);
    this.canvas.style.width = `${cw}px`;
    this.canvas.style.height = `${ch}px`;
    this.borders = paintBorders(c, this.S);
    this.draw();
  };

  private tap(e: PointerEvent): void {
    const c = this.continent;
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * c.W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * c.H);
    if (x < 0 || y < 0 || x >= c.W || y >= c.H) return;
    this.pick = { x, y };
    this.draw();
  }

  private draw(): void {
    const c = this.continent;
    const S = this.S;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const cw = c.W * S;
    const ch = c.H * S;
    ctx.drawImage(this.base, 0, 0, cw, ch);
    if (this.borders) ctx.drawImage(this.borders, 0, 0, cw, ch);
    const p = c.provinceAt(this.pick.x, this.pick.y);
    const problem = c.settleProblem(this.pick.x, this.pick.y);
    if (p) outlineProvince(ctx, c, p.id, S, problem ? 'rgba(230, 110, 80, 0.95)' : 'rgba(255, 226, 140, 0.95)');
    // The peoples' towns; capitals are named.
    const fontPx = Math.round(Math.max(10, S * 3.4));
    ctx.font = `600 ${fontPx}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    for (const s of c.seats) {
      glyph(ctx, s.x, s.y, S * (s.size === 3 ? 0.85 : 0.7), TOWN_GLYPHS[s.size], { o: '#1a130e', r: ROOF[s.race], w: '#c8b088', d: '#3a2a1a', t: '#8a8478' });
      if (s.size < 3) continue;
      const ly = s.y * S - S * 6;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(16, 12, 8, 0.85)';
      ctx.strokeText(s.name, s.x * S, ly);
      ctx.fillStyle = RACES[s.race].color;
      ctx.fillText(s.name, s.x * S, ly);
    }
    // The chosen spot: a banner.
    glyph(ctx, this.pick.x + 0.5, this.pick.y + 0.5, S * 0.9, HOME_GLYPH, { o: '#1a130e', f: problem ? '#d05a3a' : '#f0c040', w: '#d8c8a0', d: '#3a2a1a' });
    this.drawSide(problem);
  }

  private drawSide(problem: string | null): void {
    const c = this.continent;
    const { x, y } = this.pick;
    const p = c.provinceAt(x, y);
    const kids: Array<HTMLElement | string> = [];
    if (!p) {
      kids.push(h('h5', {}, 'Open sea'), h('div', { class: 'note' }, 'Tap the land to choose a spot.'));
      this.side.replaceChildren(...kids);
      return;
    }
    const b = c.siteBiome(x, y);
    const base = BIOMES[p.biome];
    const here = c.land[y * c.W + x] as Land;
    const winter = b.winter <= 0.05 ? 'None: a wet season instead' : b.winter < 0.35 ? 'Mild' : b.winter < 0.6 ? 'Cold' : b.winter < 0.85 ? 'Long and harsh' : 'Deadly';
    const grade = (v: number): string => (v < 0.15 ? 'Scarce' : v < 0.35 ? 'Some' : v < 0.6 ? 'Plenty' : 'Abundant');
    let bigRiver = false;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < c.W && yy < c.H && c.river[yy * c.W + xx]) bigRiver = true;
      }
    const water = [b.rivers ? (b.rivers > 1 ? 'Rivers' : bigRiver ? 'A river' : 'A stream') : '', b.seaCoast ? 'Sea coast' : '', !b.rivers && !b.seaCoast ? 'Lakes and ponds only' : ''].filter(Boolean).join(', ');
    const near = [...c.seats]
      .map((s) => ({ s, d: Math.hypot(s.x - x, s.y - y) }))
      .sort((a, b2) => a.d - b2.d)
      .slice(0, 4);
    const row = (k: string, v: string | HTMLElement): HTMLElement => h('div', { class: 'prow' }, h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', {}, v) : v);
    kids.push(
      h('h5', {}, p.name),
      h('div', { class: 'ptype' }, `${base.name} · ${landName(here)}`),
      h('div', { class: 'note' }, base.blurb),
      row('Winters', winter),
      row('Water', water),
      row('Wood', grade(b.forest)),
      row('Stone & ore', b.ruggedness > 0.55 || b.minerals > 1.2 ? 'Rich' : b.ruggedness > 0.3 ? 'Some' : 'Little'),
      row('Farmland', b.moisture < 0.25 || b.winter > 0.85 ? 'Poor' : b.moisture > 0.85 ? 'Wet' : b.ruggedness > 0.6 ? 'Thin' : 'Good'),
      row('Difficulty', h('span', { class: b.difficulty === 'Easy' ? 'good' : b.difficulty === 'Normal' ? '' : 'bad' }, b.difficulty)),
      h('h6', {}, 'Nearest peoples'),
      ...near.map(({ s, d }) =>
        h(
          'div',
          { class: 'prow' },
          h('span', { class: 'k' }, h('span', { class: 'sw', style: { background: RACES[s.race].color } }), ` ${s.name}`),
          h('span', {}, `${RACES[s.race].plural}${s.race === this.founder ? ' (kin)' : ''} · ${Math.max(1, Math.round(d / 8))} d`),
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
