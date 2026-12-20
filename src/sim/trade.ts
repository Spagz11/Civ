import { Rng } from '../core/rng';
import type { TileMap } from '../world/mapgen';
import { type RaceId } from '../world/races';
import { Region, type Town } from '../world/region';
import { type Building, type Colony, doorFront } from './colony';
import { ITEM_NAMES, Item, TRADE_GOODS } from './items';
import type { PathFinder } from './pathfinding';

/**
 * Trade with the towns of the region. Once a trading post stands, each town sends caravans
 * on its own schedule: merchants and pack mules walk in from the map edge on the town's side,
 * stop at the post, buy what the standing orders offer and sell what they ask for, then
 * walk home. Prices follow each town's needs and move as goods change hands.
 */

export interface TradeLine {
  item: Item;
  n: number;
  coin: number;
}

export interface TradeReport {
  town: Town;
  day: number;
  sold: TradeLine[];
  bought: TradeLine[];
  earned: number;
  spent: number;
}

/** One walker in a caravan: a merchant or a pack mule. */
export interface CaravanMember {
  mule: boolean;
  race: number;
  look: number;
  x: number;
  y: number;
  dir: number;
  anim: number;
  moving: boolean;
}

export const enum CaravanState {
  Arriving = 0,
  Trading = 1,
  Leaving = 2,
}

export interface Caravan {
  id: number;
  town: Town;
  state: CaravanState;
  /** Path nodes as tile centres, edge to post, and running length along it. */
  px: Float32Array;
  py: Float32Array;
  len: Float32Array;
  /** How far the leader has walked along the path, in tiles. */
  s: number;
  timer: number;
  members: CaravanMember[];
  report: TradeReport | null;
}

export interface TradeEvents {
  onNews?: (text: string, bad: boolean) => void;
  onTrade?: (report: TradeReport) => void;
}

const SPEED = 1.25; // tiles per game second
const GAP = 1.15; // tiles between walkers
const TRADE_TIME = 70; // game seconds at the post

export class Caravans {
  readonly list: Caravan[] = [];
  readonly reports: TradeReport[] = [];
  private nextId = 1;
  private readonly rng: Rng;
  private lastDay = -1;

  constructor(
    private readonly map: TileMap,
    private readonly colony: Colony,
    private readonly finder: PathFinder,
    readonly region: Region,
    private readonly raceIndex: (r: RaceId) => number,
    /** Our best trader's bargaining (1 normal), or 0 if nobody minds the post. */
    private readonly traderSkill: () => number,
    private readonly events: TradeEvents = {},
  ) {
    this.rng = new Rng(map.seed ^ 0xca7a);
  }

  /** The days until each town's next caravan arrives, soonest first. */
  upcoming(today: number): Array<{ town: Town; days: number }> {
    return this.region.towns
      .filter((t) => t.nextVisit >= 0)
      .map((t) => ({ town: t, days: Math.max(0, t.nextVisit - today) }))
      .sort((a, b) => a.days - b.days);
  }

  newDay(day: number): void {
    if (day === this.lastDay) return;
    const first = this.lastDay < 0;
    this.lastDay = day;
    if (!first) this.region.newDay();
    const post = this.hub();
    if (!post) return;
    for (const t of this.region.towns) {
      if (t.relation <= -40) {
        t.nextVisit = -1;
        continue;
      }
      if (t.nextVisit < 0) {
        // Word of the new trading post or market travels: the first caravans set out.
        t.nextVisit = day + 1 + t.days + this.rng.int(0, 5);
        continue;
      }
      if (day < t.nextVisit) continue;
      if (this.list.length >= 3 || this.list.some((c) => c.town === t)) {
        t.nextVisit = day + 1;
        continue;
      }
      this.spawn(t, post);
      // Friends come more often.
      const gap = 4 + t.days * 2 + this.rng.int(0, 4) - Math.floor(Math.max(0, t.relation) / 25);
      t.nextVisit = day + Math.max(3, gap);
    }
  }

  /** Where caravans go: the busiest market if there is one, else the trading post. */
  private hub(): Building | undefined {
    return this.colony.market() ?? this.colony.tradingPost();
  }

  private spawn(t: Town, post: Building): void {
    const W = this.map.width;
    const front = doorFront(post, post.rot);
    const goal = front.y * W + front.x;
    const base = Math.atan2(t.y - this.region.home.y, t.x - this.region.home.x);
    let path: Int32Array | null = null;
    let start = -1;
    for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.2, -1.2]) {
      start = this.edgeTile(base + off);
      if (start < 0) continue;
      path = this.finder.find(start, goal, 150000);
      if (path && path.length) break;
      path = null;
    }
    if (!path) {
      // No way through on foot: they trade from the road and go.
      const r = this.trade(t);
      this.announce(r);
      return;
    }
    const n = path.length + 1;
    const px = new Float32Array(n);
    const py = new Float32Array(n);
    const len = new Float32Array(n);
    px[0] = (start % W) + 0.5;
    py[0] = Math.floor(start / W) + 0.5;
    for (let k = 0; k < path.length; k++) {
      px[k + 1] = (path[k] % W) + 0.5;
      py[k + 1] = Math.floor(path[k] / W) + 0.5;
      len[k + 1] = len[k] + Math.hypot(px[k + 1] - px[k], py[k + 1] - py[k]);
    }
    const members: CaravanMember[] = [];
    const merchants = 2 + t.size;
    const mules = t.size + 1;
    for (let k = 0; k < merchants + mules; k++) {
      const mule = k % 2 === 1 && members.filter((m) => m.mule).length < mules;
      // Mostly the town's own people, now and then a hired hand of another race.
      const race = this.rng.chance(0.85) ? this.raceIndex(t.race) : this.rng.int(0, 7);
      members.push({ mule, race, look: this.rng.int(0, 4), x: px[0], y: py[0], dir: 0, anim: 0, moving: true });
    }
    this.list.push({ id: this.nextId++, town: t, state: CaravanState.Arriving, px, py, len, s: 0, timer: 0, members, report: null });
    this.events.onNews?.(`A caravan from ${t.name} is on the road to the ${post.kind === 'market' ? 'market' : 'trading post'}.`, false);
  }

  /** A walkable tile at the map edge in a direction from the settlement. */
  private edgeTile(angle: number): number {
    const { width: W, height: H, landing } = this.map;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    // Walk out to the edge, then back in to the first open ground.
    let t = 0;
    while (true) {
      const x = landing.x + dx * t;
      const y = landing.y + dy * t;
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) break;
      t += 1;
    }
    for (; t > 20; t -= 1) {
      const x = Math.floor(landing.x + dx * t);
      const y = Math.floor(landing.y + dy * t);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (this.finder.walkable(i)) return i;
    }
    return -1;
  }

  update(dt: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const c = this.list[k];
      const end = c.len[c.len.length - 1];
      if (c.state === CaravanState.Arriving) {
        c.s += SPEED * dt;
        if (c.s >= end) {
          c.s = end;
          c.state = CaravanState.Trading;
          c.timer = TRADE_TIME;
          this.arrive(c);
        }
      } else if (c.state === CaravanState.Trading) {
        c.timer -= dt;
        if (c.timer <= 0) c.state = CaravanState.Leaving;
      } else {
        c.s -= SPEED * dt;
        if (c.s + (c.members.length - 1) * GAP <= 0) {
          this.list.splice(k, 1);
          continue;
        }
      }
      this.place(c, dt);
    }
  }

  /** Puts each walker on the path behind the leader, or gathered round the post when trading. */
  private place(c: Caravan, dt: number): void {
    const leaving = c.state === CaravanState.Leaving;
    const trading = c.state === CaravanState.Trading;
    c.members.forEach((m, k) => {
      let s = leaving ? c.s + k * GAP : c.s - k * GAP;
      if (trading) s = c.s - 0.6 - k * 0.55;
      s = Math.max(0, Math.min(c.len[c.len.length - 1], s));
      const [x, y] = this.at(c, s);
      const ox = trading ? Math.sin(k * 2.3) * 0.45 : 0;
      const oy = trading ? Math.cos(k * 1.7) * 0.3 : 0;
      const nx = x + ox;
      const ny = y + oy;
      const dx = nx - m.x;
      const dy = ny - m.y;
      const d = Math.hypot(dx, dy);
      m.moving = d > 0.002 && !trading;
      if (d > 0.002) m.dir = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
      m.anim += d;
      m.x = nx;
      m.y = ny;
    });
    void dt;
  }

  /** The point a distance s along a caravan's path. */
  private at(c: Caravan, s: number): [number, number] {
    const { len, px, py } = c;
    let lo = 0;
    let hi = len.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (len[mid] <= s) lo = mid;
      else hi = mid;
    }
    const seg = len[hi] - len[lo] || 1;
    const f = Math.max(0, Math.min(1, (s - len[lo]) / seg));
    return [px[lo] + (px[hi] - px[lo]) * f, py[lo] + (py[hi] - py[lo]) * f];
  }

  private arrive(c: Caravan): void {
    const post = this.colony.tradingPost();
    if (!post && !this.colony.markets().length) {
      this.events.onNews?.(`The caravan from ${c.town.name} found no trading post or market and turned back.`, true);
      c.timer = 5;
      return;
    }
    if (post && !this.colony.markets().length && this.traderSkill() <= 0) {
      this.events.onNews?.(`The caravan from ${c.town.name} found nobody minding the trading post. Give it a trader in Jobs.`, true);
      c.timer = 20;
      return;
    }
    c.report = this.trade(c.town);
    this.announce(c.report);
  }

  private announce(r: TradeReport): void {
    this.reports.unshift(r);
    if (this.reports.length > 12) this.reports.length = 12;
    this.events.onTrade?.(r);
    const fmt = (ls: TradeLine[]): string =>
      ls
        .slice(0, 3)
        .map((l) => `${l.n} ${ITEM_NAMES[l.item].toLowerCase()}`)
        .join(', ') + (ls.length > 3 ? '…' : '');
    if (!r.sold.length && !r.bought.length) {
      this.events.onNews?.(
        this.colony.tradingPost()
          ? `Merchants from ${r.town.name} found nothing to trade. Set what to sell and buy under World ▸ Trade, or stock the market stalls.`
          : `Merchants from ${r.town.name} found nothing at the market stalls. Give each stall a good to sell or buy, and a stallholder.`,
        true,
      );
      return;
    }
    const parts: string[] = [];
    if (r.sold.length) parts.push(`sold ${fmt(r.sold)} for ${Math.round(r.earned)} coin`);
    if (r.bought.length) parts.push(`bought ${fmt(r.bought)} for ${Math.round(r.spent)} coin`);
    this.events.onNews?.(`Trade with ${r.town.name}: ${parts.join('; ')}.`, false);
  }

  /**
   * Carries out the standing orders with one town (if a trader minds the post; bought goods are
   * left at the post's door), then deals at every manned market stall: merchants buy what sell
   * stalls hold and sell into buy stalls up to what each wants on its counter.
   */
  trade(t: Town): TradeReport {
    const c = this.colony;
    const orders = !!c.tradingPost() && this.traderSkill() > 0;
    const skill = Math.max(1, this.traderSkill());
    const cap = 40 + 50 * t.size; // units each way a caravan can carry
    const report: TradeReport = { town: t, day: c.today, sold: [], bought: [], earned: 0, spent: 0 };
    const post = c.tradingPost();
    const W = this.map.width;
    const front = post ? doorFront(post, post.rot) : this.map.landing;
    const drop = front.y * W + front.x;
    // Sell, best prices first.
    let carried = 0;
    const sells = [...TRADE_GOODS].sort((a, b) => this.region.bid(t, b, skill) - this.region.bid(t, a, skill));
    for (const it of sells) {
      const rule = c.trade[it];
      if (!orders || rule.sell < 0) continue;
      const price = this.region.bid(t, it, skill);
      let n = Math.min(Math.floor(c.totals[it] - rule.sell), cap - carried, Math.floor(t.coin / price));
      if (n <= 0) continue;
      n = c.consume(it, n);
      if (n <= 0) continue;
      const coin = n * price;
      c.coin += coin;
      t.coin -= coin;
      t.stock[it] += n * 0.5;
      t.mult[it] = Math.max(t.base[it] * 0.4, t.mult[it] * (1 - n / (130 * t.size)));
      carried += n;
      report.sold.push({ item: it, n, coin });
      report.earned += coin;
    }
    // Buy, cheapest first.
    let bought = 0;
    const buys = [...TRADE_GOODS].sort((a, b) => this.region.ask(t, a, skill) - this.region.ask(t, b, skill));
    for (const it of buys) {
      const rule = c.trade[it];
      if (!orders || rule.buy < 0) continue;
      const price = this.region.ask(t, it, skill);
      const n = Math.min(Math.ceil(rule.buy - c.totals[it]), Math.floor(t.stock[it]), cap - bought, Math.floor(c.coin / price));
      if (n <= 0) continue;
      const coin = n * price;
      c.coin -= coin;
      t.coin += coin;
      t.stock[it] -= n;
      t.mult[it] = Math.min(t.base[it] * 2.2, t.mult[it] * (1 + n / (160 * t.size)));
      c.drop(drop, it, n);
      bought += n;
      report.bought.push({ item: it, n, coin });
      report.spent += coin;
    }
    // The market: each stall is its own shop, dealt with at its counter.
    const add = (ls: TradeLine[], item: Item, n: number, coin: number): void => {
      const l = ls.find((q) => q.item === item);
      if (l) {
        l.n += n;
        l.coin += coin;
      } else ls.push({ item, n, coin });
    };
    for (const b of c.markets()) {
      b.stalls.forEach((st, k) => {
        if (!st.item || c.stallKeeper(b, k) < 0 || !TRADE_GOODS.includes(st.item)) return;
        if (st.mode === 0) {
          const price = this.region.bid(t, st.item, 1);
          const n = Math.min(Math.floor(st.stock), cap - carried, Math.floor(t.coin / price));
          if (n <= 0) return;
          const coin = n * price;
          st.stock -= n;
          c.coin += coin;
          c.marketTakings += coin;
          t.coin -= coin;
          t.stock[st.item] += n * 0.5;
          t.mult[st.item] = Math.max(t.base[st.item] * 0.4, t.mult[st.item] * (1 - n / (130 * t.size)));
          carried += n;
          add(report.sold, st.item, n, coin);
          report.earned += coin;
        } else {
          const price = this.region.ask(t, st.item, 1);
          const n = Math.min(Math.ceil(st.keep - st.stock), Math.floor(t.stock[st.item]), cap - bought, Math.floor(c.coin / price));
          if (n <= 0) return;
          const coin = n * price;
          st.stock += n;
          c.coin -= coin;
          t.coin += coin;
          t.stock[st.item] -= n;
          t.mult[st.item] = Math.min(t.base[st.item] * 2.2, t.mult[st.item] * (1 + n / (160 * t.size)));
          bought += n;
          add(report.bought, st.item, n, coin);
          report.spent += coin;
        }
      });
    }
    // Trade builds friendship.
    const volume = report.earned + report.spent;
    t.relation = Math.min(100, t.relation + Math.min(6, volume / 120));
    t.visits++;
    t.traded += volume;
    return report;
  }
}
