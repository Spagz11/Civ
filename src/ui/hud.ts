import { SEASON_NAMES, SPEEDS, Season, formatTimeOfDay, type CalendarDate } from '../sim/time';
import { h, toast } from './dom';

export interface Stocks {
  population: number;
  food: number;
  wood: number;
  stone: number;
  coin: number;
}

export interface TileInfo {
  x: number;
  y: number;
  terrain: string;
  feature: string;
  fertility: number; // 0..1
  elevation: number; // 0..1
  walkable: boolean;
}

const SEASON_COLORS = ['#8fc25a', '#d9c441', '#d9792e', '#c8dceb'];

/** Pixel icons as tiny SVGs: each string row is one pixel row. */
function icon(rows: string[], colors: Record<string, string>): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${rows[0].length} ${rows.length}`);
  svg.setAttribute('class', 'ico');
  svg.setAttribute('shape-rendering', 'crispEdges');
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', '1');
      r.setAttribute('height', '1');
      r.setAttribute('fill', colors[ch]);
      svg.append(r);
    });
  });
  return svg;
}

const ICONS = {
  pop: () => icon(['..aa..', '..aa..', '.bbbb.', '.bbbb.', '..bb..', '..cc..'], { a: '#e0b48a', b: '#a07a50', c: '#5c4229' }),
  food: () => icon(['..a...', '.aba..', '.abba.', 'abbbba', 'abbbba', '.aaaa.'], { a: '#8a5a22', b: '#d9a441' }),
  wood: () => icon(['......', 'aaaaab', 'aaaaab', 'cccccb', 'aaaaab', '......'], { a: '#7a5532', b: '#c9a06a', c: '#5a3c22' }),
  stone: () => icon(['......', '..aa..', '.abba.', 'abbbca', 'acccca', '......'], { a: '#55514b', b: '#9a958b', c: '#706b63' }),
  coin: () => icon(['.aaaa.', 'abbbba', 'abccba', 'abccba', 'abbbba', '.aaaa.'], { a: '#8a6a1a', b: '#e0c050', c: '#b8952a' }),
};

export interface HudCallbacks {
  onSpeed: (speed: number) => void;
  onNewGame: () => void;
}

/** The in-game interface: date, stocks, speed controls, toolbar, and the tile card. */
export class Hud {
  readonly root: HTMLElement;
  private readonly seasonEl: HTMLElement;
  private readonly dateEl: HTMLElement;
  private readonly dot: HTMLElement;
  private readonly statEls: Record<keyof Stocks, HTMLElement>;
  private readonly speedBtns: HTMLButtonElement[];
  private sheet: HTMLElement | null = null;
  private menuSheet: HTMLElement | null = null;

  constructor(parent: HTMLElement, private readonly cb: HudCallbacks) {
    this.root = h('div', { class: 'hud' });
    this.dot = h('span', { class: 'season-dot' });
    this.seasonEl = h('span', {});
    this.dateEl = h('div', { class: 'sub' });
    const datebox = h('div', { class: 'datebox panel' }, h('div', { class: 'season' }, this.dot, this.seasonEl), this.dateEl);

    const stat = (key: keyof Stocks, label: string, ic: () => SVGSVGElement, msg: string): HTMLElement => {
      const v = h('span', { class: 'v' }, '0');
      this.statEls[key] = v;
      return h('button', { class: 'stat', style: { background: 'none', border: 'none' }, onclick: () => toast(parent, msg) }, ic(), v, h('span', { class: 'l' }, label));
    };
    this.statEls = {} as Record<keyof Stocks, HTMLElement>;
    const stats = h(
      'div',
      { class: 'stats panel' },
      stat('population', 'people', ICONS.pop, 'Population: your settlers. More arrive through births and immigration.'),
      stat('food', 'food', ICONS.food, 'Food in storage. Eight settlers eat about 8 a day.'),
      stat('wood', 'wood', ICONS.wood, 'Wood for building and firewood.'),
      stat('stone', 'stone', ICONS.stone, 'Stone for building.'),
      stat('coin', 'coin', ICONS.coin, 'Coin for trade with other kingdoms.'),
    );

    this.speedBtns = SPEEDS.map((sp) => {
      const b = h('button', { class: 'btn', onclick: () => cb.onSpeed(sp) }, sp === 0 ? '❚❚' : `${sp}×`) as HTMLButtonElement;
      b.dataset.speed = String(sp);
      return b;
    });
    const speeds = h('div', { class: 'speeds panel' }, ...this.speedBtns);

    const top = h('div', { class: 'topbar' }, datebox, stats, h('div', { class: 'spacer' }), speeds);

    const soon = (what: string, milestone: number) => () => toast(parent, `${what} arrives in milestone ${milestone}.`);
    const tool = (glyph: string, label: string, onclick: () => void): HTMLElement =>
      h('button', { class: 'btn', onclick }, h('span', { class: 'glyph' }, glyph), label);
    const toolbar = h(
      'div',
      { class: 'toolbar panel' },
      tool('⌂', 'Build', soon('Building', 3)),
      tool('▦', 'Zones', soon('Zones', 3)),
      tool('⚒', 'Jobs', soon('Jobs and priorities', 3)),
      tool('⚖', 'Economy', soon('The economy', 6)),
      tool('☺', 'People', soon('The population panel', 5)),
    );
    const corner = h('div', { class: 'corner panel' }, h('button', { class: 'btn', onclick: () => this.toggleMenu() }, '☰'));

    this.root.append(top, toolbar, corner);
    parent.append(this.root);
  }

  setSpeed(speed: number): void {
    for (const b of this.speedBtns) b.classList.toggle('on', Number(b.dataset.speed) === speed);
  }

  setDate(d: CalendarDate): void {
    this.seasonEl.textContent = `${SEASON_NAMES[d.season]} · Year ${d.year}`;
    this.dot.style.background = SEASON_COLORS[d.season];
    this.dateEl.textContent = `Month ${d.month}, day ${d.dayOfMonth} · ${formatTimeOfDay(d.timeOfDay)}`;
  }

  setStocks(s: Stocks): void {
    for (const k of Object.keys(s) as (keyof Stocks)[]) this.statEls[k].textContent = Math.floor(s[k]).toLocaleString();
  }

  announceSeason(season: Season, harsh: boolean): void {
    const lines: Record<Season, string> = {
      [Season.Spring]: 'Spring has come. Time to plant.',
      [Season.Summer]: 'Summer. Crops grow and traders travel.',
      [Season.Autumn]: 'Autumn. Bring in the harvest and fill the stores.',
      [Season.Winter]: harsh ? 'Winter has come. Keep everyone fed and warm.' : 'The wet season begins.',
    };
    toast(this.root.parentElement!, lines[season], true, 4000);
  }

  showTile(info: TileInfo | null): void {
    this.sheet?.remove();
    this.sheet = null;
    if (!info) return;
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    this.sheet = h(
      'div',
      { class: 'card-sheet panel' },
      h('h4', {}, info.feature || info.terrain, h('button', { class: 'x', onclick: () => this.showTile(null), 'aria-label': 'Close' }, '×')),
      h(
        'div',
        { class: 'kv' },
        h('span', { class: 'k' }, 'Ground'), h('span', {}, info.terrain),
        ...(info.feature ? [h('span', { class: 'k' }, 'On it'), h('span', {}, info.feature)] : []),
        h('span', { class: 'k' }, 'Fertility'), h('span', {}, pct(info.fertility)),
        h('span', { class: 'k' }, 'Height'), h('span', {}, pct(info.elevation)),
        h('span', { class: 'k' }, 'Passable'), h('span', {}, info.walkable ? 'Yes' : 'No'),
        h('span', { class: 'k' }, 'Tile'), h('span', {}, `${info.x}, ${info.y}`),
      ),
      h('div', { class: 'meter' }, h('div', { style: { width: pct(info.fertility) } })),
    );
    this.root.append(this.sheet);
  }

  private toggleMenu(): void {
    if (this.menuSheet) {
      this.menuSheet.remove();
      this.menuSheet = null;
      return;
    }
    this.menuSheet = h(
      'div',
      { class: 'sheet-menu panel' },
      h('button', { class: 'btn', onclick: () => { this.toggleMenu(); this.cb.onNewGame(); } }, 'New game'),
      h('button', { class: 'btn', onclick: () => this.toggleMenu() }, 'Close'),
    );
    this.root.append(this.menuSheet);
  }

  destroy(): void {
    this.root.remove();
  }
}
