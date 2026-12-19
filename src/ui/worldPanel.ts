import { gradeRGB } from '../core/palette';
import { hash2 } from '../core/rng';
import type { Colony } from '../sim/colony';
import { ITEM_NAMES, type Item, TRADE_GOODS } from '../sim/items';
import type { TradeReport } from '../sim/trade';
import { RACES } from '../world/races';
import { Land, Region, TOWN_SIZES, type Town, landName } from '../world/region';
import { h } from './dom';
import { goodIcon } from './hud';

/** What the world panel shows, read fresh on every refresh. */
export interface WorldView {
  region: Region;
  colony: Colony;
  today: number;
  /** Best trader's bargaining, 0 when nobody minds the post. */
  skill: number;
  hasPost: boolean;
  upcoming: Array<{ town: Town; days: number }>;
  onRoad: Town[];
  reports: TradeReport[];
}

/** Standing-order amounts the − and + buttons step through. -1 is off. */
const STEPS = [-1, 0, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500];

const LAND_COLORS: Record<Land, number> = {
  [Land.Sea]: 0x2e4c5c,
  [Land.Coast]: 0xb4a474,
  [Land.Plains]: 0x8c9a56,
  [Land.Forest]: 0x506c36,
  [Land.Hills]: 0x8e8658,
  [Land.Mountains]: 0x8a8278,
  [Land.Marsh]: 0x5c6a48,
  [Land.Snow]: 0xdcdad0,
};

/** Paints the region as a small pixel map with relief shading. */
function paintRegion(r: Region): HTMLCanvasElement {
  const { W, H } = r;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = r.land[i] as Land;
      let col = LAND_COLORS[l];
      const hh = r.height[i];
      let k = 1;
      if (l === Land.Sea) k = 0.7 + Math.min(0.3, hh);
      else {
        const a = r.height[Math.max(0, i - W - 1)];
        const b = r.height[Math.min(W * H - 1, i + W + 1)];
        k = Math.max(0.68, Math.min(1.32, 1 + (a - b) * 7));
        const n = hash2(x, y, r.seed);
        if (l === Land.Forest && n < 0.45) col = n < 0.2 ? 0x3a5228 : 0x46602e;
        if (l === Land.Marsh && n < 0.18) col = 0x4a6a68;
        if (l === Land.Plains && n < 0.06) col = 0x9aa460;
        if (l === Land.Mountains && hh > 0.85) col = 0xa8a294;
      }
      if (r.river[i] && l !== Land.Sea) col = 0x46788a;
      const rr = Math.min(255, ((col >> 16) & 255) * k);
      const gg = Math.min(255, ((col >> 8) & 255) * k);
      const bb = Math.min(255, (col & 255) * k);
      const g = gradeRGB(rr, gg, bb);
      d[i * 4] = (g >> 16) & 255;
      d[i * 4 + 1] = (g >> 8) & 255;
      d[i * 4 + 2] = g & 255;
      d[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const ROOF: Record<string, string> = { human: '#9a4a2e', elf: '#5a7a3a', dwarf: '#6a5a50', orc: '#5a3a28', goblin: '#6a6a2a', ratkin: '#4a3e36', felari: '#a86a2a' };

/** The World panel: a painted map of the region with its towns, and the trade orders. */
export class WorldPanel {
  readonly el: HTMLElement;
  private tab: 'map' | 'trade' = 'map';
  private town = -1;
  private readonly base: HTMLCanvasElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly side: HTMLElement;
  private readonly body: HTMLElement;
  private readonly coinEl: HTMLElement;
  private readonly tabs: HTMLButtonElement[];
  private scale = 3;
  private tradeRows = new Map<Item, HTMLElement>();

  constructor(
    parent: HTMLElement,
    private readonly view: () => WorldView,
    private readonly onClose: () => void,
  ) {
    const v = view();
    this.base = paintRegion(v.region);
    this.canvas = h('canvas', { class: 'region-map' });
    this.canvas.addEventListener('pointerup', (e) => this.tap(e));
    this.side = h('div', { class: 'world-side' });
    this.body = h('div', { class: 'world-body' });
    this.coinEl = h('span', { class: 'v' });
    this.tabs = (['map', 'trade'] as const).map((t) => {
      const b = h('button', { class: 'wtab', onclick: () => this.show(t) }, t === 'map' ? 'Region' : 'Trade') as HTMLButtonElement;
      b.dataset.tab = t;
      return b;
    });
    this.el = h(
      'div',
      { class: 'world-panel panel' },
      h('div', { class: 'world-head' }, ...this.tabs, h('span', { class: 'world-coin' }, goodIcon('coin'), this.coinEl, ' coin'), h('button', { class: 'x', onclick: () => this.onClose(), 'aria-label': 'Close' }, '×')),
      this.body,
    );
    parent.append(this.el);
    this.show('map');
  }

  /** Opens a tab; trade can be opened straight from the trading post. */
  show(tab: 'map' | 'trade'): void {
    this.tab = tab;
    for (const b of this.tabs) b.classList.toggle('on', b.dataset.tab === tab);
    this.tradeRows.clear();
    if (tab === 'map') {
      const v = this.view();
      const availH = window.innerHeight - 70;
      const availW = window.innerWidth * 0.62;
      this.scale = Math.max(1.5, Math.floor(Math.min(availH / v.region.H, availW / v.region.W) * 2) / 2);
      this.body.replaceChildren(h('div', { class: 'world-map' }, this.canvas, this.side));
    } else this.body.replaceChildren(this.buildTrade());
    this.refresh();
  }

  refresh(): void {
    const v = this.view();
    this.coinEl.textContent = Math.floor(v.colony.coin).toLocaleString();
    if (this.tab === 'map') {
      this.drawMap(v);
      this.drawSide(v);
    } else this.updateTrade(v);
  }

  // ---------- region map ----------

  private drawMap(v: WorldView): void {
    const r = v.region;
    const S = this.scale;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cw = Math.round(r.W * S);
    const ch = Math.round(r.H * S);
    if (this.canvas.width !== Math.round(cw * dpr)) {
      this.canvas.width = Math.round(cw * dpr);
      this.canvas.height = Math.round(ch * dpr);
      this.canvas.style.width = `${cw}px`;
      this.canvas.style.height = `${ch}px`;
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.base, 0, 0, cw, ch);
    // Roads to every town, brighter where a caravan is travelling.
    for (const t of r.towns) {
      const busy = v.onRoad.includes(t);
      const mx = (r.home.x + t.x) / 2 + (hash2(t.id, 1, r.seed) - 0.5) * 14;
      const my = (r.home.y + t.y) / 2 + (hash2(t.id, 2, r.seed) - 0.5) * 14;
      ctx.beginPath();
      ctx.moveTo(r.home.x * S, r.home.y * S);
      ctx.quadraticCurveTo(mx * S, my * S, t.x * S, t.y * S);
      ctx.setLineDash([S * 1.5, S * 1.2]);
      ctx.lineWidth = Math.max(1, S * 0.55);
      ctx.strokeStyle = busy ? 'rgba(240, 200, 110, 0.95)' : t.relation <= -40 ? 'rgba(200, 80, 60, 0.5)' : 'rgba(225, 205, 160, 0.55)';
      ctx.stroke();
      if (busy) {
        // The caravan, a small cart on the road near home.
        const f = 0.2;
        const qx = (1 - f) * (1 - f) * r.home.x + 2 * (1 - f) * f * mx + f * f * t.x;
        const qy = (1 - f) * (1 - f) * r.home.y + 2 * (1 - f) * f * my + f * f * t.y;
        ctx.fillStyle = '#1a130e';
        ctx.fillRect(qx * S - S, qy * S - S, S * 2.2, S * 2.2);
        ctx.fillStyle = '#e0c050';
        ctx.fillRect(qx * S - S * 0.6, qy * S - S * 0.6, S * 1.4, S * 1.4);
      }
    }
    ctx.setLineDash([]);
    // Towns.
    const pix = (x: number, y: number, rows: string[], cols: Record<string, string>): void => {
      const u = Math.max(1, Math.round(S * 0.7));
      const ox = Math.round(x * S - (rows[0].length * u) / 2);
      const oy = Math.round(y * S - rows.length * u + u);
      rows.forEach((row, ry) => [...row].forEach((chr, rx) => {
        if (chr === '.') return;
        ctx.fillStyle = cols[chr];
        ctx.fillRect(ox + rx * u, oy + ry * u, u, u);
      }));
    };
    // Labels go above a town, or below if that would cover another label.
    const placed: Array<[number, number, number, number]> = [[r.home.x * S - 60, r.home.y * S + S * 2, 120, S * 5]];
    const fontPx = Math.round(Math.max(10, S * 3.6));
    for (const t of r.towns) {
      const glyph = t.size === 1 ? ['..o..', '.orro', 'orrro', 'owwwo', 'owdwo', 'ooooo'] : t.size === 2 ? ['..o...o..', '.oro.oro.', 'orrrorrro', 'owwwowwwo', 'owdwowdwo', 'ooooooooo'] : ['....o....', '...oto...', '.o.oto.o.', 'oro.t.oro', 'orrototro', 'owwotowwo', 'owdotodwo', 'ooooooooo'];
      pix(t.x, t.y, glyph, { o: '#1a130e', r: ROOF[t.race], w: '#c8b088', d: '#3a2a1a', t: '#8a8478' });
      const sel = t.id === this.town;
      ctx.font = `${sel ? 700 : 600} ${fontPx}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      const tw = ctx.measureText(t.name).width;
      const hit = (y: number): boolean => placed.some(([px, py, pw, ph]) => t.x * S - tw / 2 < px + pw && t.x * S + tw / 2 > px && y - fontPx < py + ph && y > py);
      let ly = t.y * S - S * 6.5;
      if (hit(ly)) ly = t.y * S + S * 2 + fontPx;
      placed.push([t.x * S - tw / 2, ly - fontPx, tw, fontPx + 2]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(16, 12, 8, 0.85)';
      ctx.strokeText(t.name, t.x * S, ly);
      ctx.fillStyle = sel ? '#ffe090' : RACES[t.race].color;
      ctx.fillText(t.name, t.x * S, ly);
      if (sel) {
        ctx.strokeStyle = '#ffe090';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(t.x * S - S * 4.5, t.y * S - S * 5, S * 9, S * 6.5);
      }
    }
    // Home: a banner on a keep.
    pix(r.home.x, r.home.y, ['...f...', '...fff.', '...f...', '.o.f.o.', 'oooooo.', 'owwwwo.', 'owddwo.', 'oooooo.'], { o: '#1a130e', f: '#e0b040', w: '#d8c8a0', d: '#3a2a1a' });
    ctx.font = `700 ${Math.round(Math.max(10, S * 3.6))}px ui-monospace, Menlo, monospace`;
    ctx.strokeStyle = 'rgba(16, 12, 8, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeText('Your settlement', r.home.x * S, r.home.y * S + S * 5.5);
    ctx.fillStyle = '#f0d080';
    ctx.fillText('Your settlement', r.home.x * S, r.home.y * S + S * 5.5);
  }

  private tap(e: PointerEvent): void {
    const v = this.view();
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * v.region.W;
    const y = ((e.clientY - rect.top) / rect.height) * v.region.H;
    let best = -1;
    let bestD = 12 * 12;
    for (const t of v.region.towns) {
      const d = (t.x - x) ** 2 + (t.y - 2 - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = t.id;
      }
    }
    this.town = best;
    this.refresh();
  }

  private drawSide(v: WorldView): void {
    const t = v.region.towns.find((q) => q.id === this.town);
    const kids: Array<HTMLElement | string> = [];
    if (!t) {
      kids.push(h('h5', {}, 'The region'));
      if (!v.hasPost) kids.push(h('div', { class: 'warn' }, 'Build a trading post (Build ▸ Trading) and give it a trader: then caravans will come.'));
      else if (v.skill <= 0) kids.push(h('div', { class: 'warn' }, 'Nobody minds the trading post. Give it a trader in Jobs.'));
      kids.push(h('div', { class: 'note' }, 'Tap a town to see what it wants and what it sells.'));
      const list = [...v.region.towns].sort((a, b) => a.days - b.days);
      for (const q of list) {
        const nx = v.upcoming.find((u) => u.town === q);
        const when = v.onRoad.includes(q) ? 'caravan here now' : nx ? `caravan in ${nx.days} d` : q.relation <= -40 ? 'will not trade' : '';
        kids.push(
          h(
            'button',
            { class: 'town-row', onclick: () => { this.town = q.id; this.refresh(); } },
            h('span', { class: 'sw', style: { background: RACES[q.race].color } }),
            h('span', { class: 'tn' }, q.name),
            h('span', { class: 'note' }, `${q.days} d · ${Region.attitude(q.relation)}${when ? ` · ${when}` : ''}`),
          ),
        );
      }
      if (v.reports.length) {
        kids.push(h('h5', {}, 'Recent trade'));
        for (const r of v.reports.slice(0, 4)) {
          kids.push(h('div', { class: 'note' }, `Day ${r.day + 1}, ${r.town.name}: +${Math.round(r.earned)} / −${Math.round(r.spent)} coin`));
        }
      }
    } else {
      const race = RACES[t.race];
      const nx = v.upcoming.find((u) => u.town === t);
      const skill = Math.max(1, v.skill);
      const wants = [...TRADE_GOODS].filter((it) => t.mult[it] > 1.15).sort((a, b) => t.mult[b] - t.mult[a]).slice(0, 4);
      const sells = [...TRADE_GOODS].filter((it) => t.stock[it] >= 5).sort((a, b) => Number(t.makes.includes(b)) - Number(t.makes.includes(a)) || t.mult[a] - t.mult[b]).slice(0, 4);
      const price = (n: number): string => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
      kids.push(
        h('h5', { style: { color: race.color } }, t.name, h('button', { class: 'x small', onclick: () => { this.town = -1; this.refresh(); } }, '‹ all')),
        h('div', { class: 'kv' },
          h('span', { class: 'k' }, 'People'), h('span', {}, `${race.plural}, a ${TOWN_SIZES[t.size - 1].toLowerCase()}`),
          h('span', { class: 'k' }, 'Land'), h('span', {}, landName(v.region.land[t.y * v.region.W + t.x] as Land)),
          h('span', { class: 'k' }, 'Road'), h('span', {}, `${t.days} day${t.days > 1 ? 's' : ''} away`),
          h('span', { class: 'k' }, 'Attitude'), h('span', { class: t.relation < -5 ? 'bad' : '' }, `${Region.attitude(t.relation)} (${Math.round(t.relation)})`),
          h('span', { class: 'k' }, 'Caravans'), h('span', {}, v.onRoad.includes(t) ? 'One is here now' : nx ? `Next in ${nx.days} day${nx.days === 1 ? '' : 's'}` : t.relation <= -40 ? 'They will not trade with us' : 'Once you have a trading post'),
          h('span', { class: 'k' }, 'Traded'), h('span', {}, t.visits ? `${t.visits} visits, ${Math.round(t.traded)} coin` : 'Not yet'),
        ),
        h('h5', {}, 'Pays well for'),
        h('div', { class: 'chips-row' }, ...(wants.length ? wants.map((it) => h('span', { class: 'gchip' }, goodIcon(ITEM_NAMES[it].toLowerCase()), `${ITEM_NAMES[it]} ${price(v.region.bid(t, it, skill))}`)) : [h('span', { class: 'note' }, 'Nothing in short supply')])),
        h('h5', {}, 'Sells'),
        h('div', { class: 'chips-row' }, ...(sells.length ? sells.map((it) => h('span', { class: 'gchip' }, goodIcon(ITEM_NAMES[it].toLowerCase()), `${ITEM_NAMES[it]} ${price(v.region.ask(t, it, skill))}`)) : [h('span', { class: 'note' }, 'Little to spare')])),
      );
    }
    this.side.replaceChildren(...kids);
  }

  // ---------- trade orders ----------

  private buildTrade(): HTMLElement {
    const v = this.view();
    const head = h('div', { class: 'trow thead' }, h('span', {}, ''), h('span', {}, 'Good'), h('span', {}, 'Stored'), h('span', {}, 'Best sale'), h('span', {}, 'Best buy'), h('span', {}, 'Sell above'), h('span', {}, 'Buy below'));
    const rows = TRADE_GOODS.map((it) => {
      const key = ITEM_NAMES[it].toLowerCase();
      const ctl = (which: 'sell' | 'buy'): HTMLElement =>
        h('span', { class: 'tctl' },
          h('button', { class: 'pm', onclick: () => this.step(it, which, -1) }, '−'),
          h('span', { class: `tv ${which}` }, ''),
          h('button', { class: 'pm', onclick: () => this.step(it, which, 1) }, '+'),
        );
      const row = h('div', { class: 'trow' }, goodIcon(key), h('span', { class: 'gname' }, ITEM_NAMES[it]), h('span', { class: 'stored' }, ''), h('span', { class: 'bid' }, ''), h('span', { class: 'ask' }, ''), ctl('sell'), ctl('buy'));
      this.tradeRows.set(it, row);
      return row;
    });
    const note = !v.hasPost
      ? h('div', { class: 'warn' }, 'No trading post yet. Build one (Build ▸ Trading) and give it a trader, and caravans will come to it.')
      : h('div', { class: 'note' }, 'Caravans buy what you store above “Sell above” and sell you goods until you have “Buy below”. Each caravan pays its own town’s prices; the best on offer are shown.');
    return h('div', { class: 'trade-wrap' }, note, h('div', { class: 'trade-table' }, head, ...rows));
  }

  private step(it: Item, which: 'sell' | 'buy', dir: number): void {
    const c = this.view().colony;
    const rule = c.trade[it];
    const cur = rule[which];
    let k = STEPS.findIndex((s) => s >= cur);
    if (k < 0) k = STEPS.length - 1;
    if (STEPS[k] !== cur && dir < 0) k++;
    const next = STEPS[Math.max(0, Math.min(STEPS.length - 1, k + dir))];
    rule[which] = next;
    // Selling above what you buy up to would trade goods back and forth.
    if (rule.sell >= 0 && rule.buy >= 0 && rule.buy > rule.sell) {
      if (which === 'sell') rule.buy = rule.sell;
      else rule.sell = rule.buy;
    }
    this.refresh();
  }

  private updateTrade(v: WorldView): void {
    const skill = Math.max(1, v.skill);
    const fmt = (n: number): string => (n >= 10 ? n.toFixed(0) : n.toFixed(1));
    for (const [it, row] of this.tradeRows) {
      const rule = v.colony.trade[it];
      let bid = 0;
      let bidT = '';
      let ask = Infinity;
      let askT = '';
      for (const t of v.region.towns) {
        if (t.relation <= -40) continue;
        const b = v.region.bid(t, it, skill);
        if (b > bid) {
          bid = b;
          bidT = t.name;
        }
        if (t.stock[it] >= 1) {
          const a = v.region.ask(t, it, skill);
          if (a < ask) {
            ask = a;
            askT = t.name;
          }
        }
      }
      row.querySelector('.stored')!.textContent = Math.floor(v.colony.totals[it]).toLocaleString();
      row.querySelector('.bid')!.textContent = bid ? `${fmt(bid)} · ${bidT}` : '—';
      row.querySelector('.ask')!.textContent = ask < Infinity ? `${fmt(ask)} · ${askT}` : '—';
      const sv = row.querySelector('.tv.sell')!;
      sv.textContent = rule.sell < 0 ? 'Off' : String(rule.sell);
      sv.classList.toggle('off', rule.sell < 0);
      const bv = row.querySelector('.tv.buy')!;
      bv.textContent = rule.buy < 0 ? 'Off' : String(rule.buy);
      bv.classList.toggle('off', rule.buy < 0);
    }
  }

  destroy(): void {
    this.el.remove();
  }
}
