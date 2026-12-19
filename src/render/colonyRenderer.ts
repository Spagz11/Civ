import { Container, Graphics, Sprite } from 'pixi.js';
import { type Colony, type Rect, ZONE_INFO } from '../sim/colony';
import { Item } from '../sim/items';
import { goodsArt } from './colonyArt';
import { TILE } from './tileArt';

const BLUEPRINT = 0x5aa8ff;
const WALL_DARK = 0x3a2616;
const WALL = 0x6e4a2a;
const WALL_TOP = 0x9a7048;
const FLOOR_A = 0x8a6a44;
const FLOOR_B = 0x7a5c3a;
const BLANKETS = [0x8a3a32, 0x3a5a8a, 0x5a7a3a, 0x8a6a2a, 0x6a3a7a];

/**
 * Draws what the settlement has marked and built: work zones, stockpiles and their goods,
 * blue construction blueprints, and finished houses seen from above with floors, walls and beds.
 */
export class ColonyRenderer {
  /** Under the people. */
  readonly below = new Container();
  private readonly areas = new Graphics();
  private readonly buildings = new Graphics();
  private readonly sites = new Graphics();
  private readonly piles = new Container();
  private readonly pileSprites: Sprite[] = [];
  /** Above everything in the world: the outline of what you are placing. */
  readonly preview = new Graphics();
  private version = -1;
  private pileTimer = 0;
  private siteTimer = 0;

  constructor(private readonly colony: Colony) {
    this.below.addChild(this.areas, this.buildings, this.sites, this.piles);
  }

  update(dt: number, view: { x: number; y: number; w: number; h: number }, zoom: number): void {
    if (this.version !== this.colony.version) {
      this.version = this.colony.version;
      this.drawAreas();
      this.drawBuildings();
      this.siteTimer = 0;
    }
    this.siteTimer -= dt;
    if (this.siteTimer <= 0) {
      this.siteTimer = 0.4;
      this.drawSites();
    }
    this.pileTimer -= dt;
    if (this.pileTimer <= 0) {
      this.pileTimer = 0.25;
      this.drawPiles(view);
    }
    // Zone tints fade a little when zoomed far out, so the map stays readable.
    this.areas.alpha = zoom < 0.6 ? 0.7 : 1;
  }

  private drawAreas(): void {
    const g = this.areas;
    g.clear();
    const c = this.colony;
    for (const z of c.zones) {
      const col = ZONE_INFO[z.kind].color;
      const r = px(z);
      g.rect(r.x, r.y, r.w, r.h).fill({ color: col, alpha: 0.12 });
      dashedRect(g, r, col, 0.85);
      // Small corner marks, like surveyor's stakes.
      for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) g.circle(x, y, 1.6).fill({ color: col, alpha: 0.95 });
    }
    for (const s of c.stockpiles) {
      const r = px(s);
      g.rect(r.x, r.y, r.w, r.h).fill({ color: 0x2a1e12, alpha: 0.28 });
      for (let x = s.x; x <= s.x + s.w; x++) g.moveTo(x * TILE, r.y).lineTo(x * TILE, r.y + r.h);
      for (let y = s.y; y <= s.y + s.h; y++) g.moveTo(r.x, y * TILE).lineTo(r.x + r.w, y * TILE);
      g.stroke({ width: 0.5, color: 0xd8b878, alpha: 0.35 });
      g.rect(r.x, r.y, r.w, r.h).stroke({ width: 1, color: 0xd8b878, alpha: 0.9 });
    }
  }

  private drawBuildings(): void {
    const g = this.buildings;
    g.clear();
    for (const b of this.colony.buildings) {
      const r = px(b);
      // Plank floor, boards running across.
      g.rect(r.x, r.y, r.w, r.h).fill(FLOOR_A);
      for (let y = r.y; y < r.y + r.h; y += 4) {
        g.rect(r.x, y + 3, r.w, 1).fill({ color: FLOOR_B, alpha: 0.9 });
        // staggered board ends
        const off = ((y - r.y) / 4) % 2 ? 7 : 15;
        for (let x = r.x + off; x < r.x + r.w; x += 22) g.rect(x, y, 1, 3).fill({ color: FLOOR_B, alpha: 0.8 });
      }
      // Beds: a wooden frame, pillow and blanket.
      b.beds.forEach((bed, k) => {
        const bx = bed.x * TILE - 4;
        const by = bed.y * TILE - 6;
        g.rect(bx - 1, by - 1, 10, 14).fill({ color: 0x000000, alpha: 0.25 });
        g.rect(bx, by, 8, 12).fill(0x5a3a20);
        g.rect(bx + 1, by + 1, 6, 3).fill(0xe8e0d0);
        g.rect(bx + 1, by + 4, 6, 7).fill(BLANKETS[(b.id + k) % BLANKETS.length]);
        g.rect(bx + 1, by + 4, 6, 1).fill({ color: 0xffffff, alpha: 0.18 });
      });
      // A table in the middle of bigger rooms.
      if (b.w >= 4 && b.h >= 4) {
        const cx = (b.x + b.w / 2) * TILE;
        const cy = (b.y + b.h / 2) * TILE - 4;
        g.rect(cx - 6, cy - 4, 12, 8).fill(0x6a4626);
        g.rect(cx - 6, cy - 4, 12, 1).fill(0x9a7048);
      }
      this.walls(g, r, b.door.x, b.door.y, 1);
    }
  }

  /** Walls drawn on the inside of the room's edge, with a gap for the door. */
  private walls(g: Graphics, r: Rect, doorX: number, doorY: number, alpha: number): void {
    const t = 3;
    const gap0 = doorX * TILE + 3;
    const gap1 = (doorX + 1) * TILE - 3;
    const bottom = (doorY + 1) * TILE;
    const seg = (x: number, y: number, w: number, h: number): void => {
      g.rect(x, y, w, h).fill({ color: WALL, alpha });
      g.rect(x, y, w, 1).fill({ color: WALL_TOP, alpha });
      g.rect(x, y + h - 1, w, 1).fill({ color: WALL_DARK, alpha });
    };
    seg(r.x, r.y, r.w, t); // top
    seg(r.x, r.y, t, r.h); // left
    seg(r.x + r.w - t, r.y, t, r.h); // right
    seg(r.x, bottom - t, gap0 - r.x, t); // bottom, left of door
    seg(gap1, bottom - t, r.x + r.w - gap1, t); // bottom, right of door
    // Posts at the corners and beside the door.
    for (const [x, y] of [[r.x, r.y], [r.x + r.w - t - 1, r.y], [r.x, bottom - t - 1], [r.x + r.w - t - 1, bottom - t - 1], [gap0 - t - 1, bottom - t - 1], [gap1, bottom - t - 1]]) {
      g.rect(x, y, t + 1, t + 1).fill({ color: WALL_DARK, alpha });
    }
    // Shadow the walls cast outside, to the lower right.
    g.rect(r.x + r.w, r.y + 3, 2, r.h - 1).fill({ color: 0x000000, alpha: 0.22 * alpha });
    g.rect(r.x + 3, r.y + r.h, gap0 - r.x - 3, 2).fill({ color: 0x000000, alpha: 0.22 * alpha });
    g.rect(gap1, r.y + r.h, r.x + r.w - gap1 + 2, 2).fill({ color: 0x000000, alpha: 0.22 * alpha });
  }

  private drawSites(): void {
    const g = this.sites;
    g.clear();
    const c = this.colony;
    for (const s of c.sites) {
      const r = px(s);
      const p = c.siteProgress(s);
      g.rect(r.x, r.y, r.w, r.h).fill({ color: BLUEPRINT, alpha: 0.13 });
      // Blueprint grid.
      for (let x = s.x + 1; x < s.x + s.w; x++) g.moveTo(x * TILE, r.y).lineTo(x * TILE, r.y + r.h);
      for (let y = s.y + 1; y < s.y + s.h; y++) g.moveTo(r.x, y * TILE).lineTo(r.x + r.w, y * TILE);
      g.stroke({ width: 0.5, color: BLUEPRINT, alpha: 0.45 });
      // Once building starts, floor and walls rise with the work done.
      if (p.construction > 0) {
        const rows = Math.ceil(s.h * TILE * p.construction);
        g.rect(r.x, r.y + r.h - rows, r.w, rows).fill({ color: FLOOR_A, alpha: 0.85 });
        this.walls(g, r, s.x + Math.floor(s.w / 2), s.y + s.h - 1, 0.25 + 0.6 * p.construction);
      }
      g.rect(r.x, r.y, r.w, r.h).stroke({ width: 1.2, color: BLUEPRINT, alpha: 0.95 });
      // Door marker.
      const dx = (s.x + Math.floor(s.w / 2)) * TILE;
      g.rect(dx + 3, r.y + r.h - 2, TILE - 6, 2).fill({ color: 0xffffff, alpha: 0.7 });
      // Delivered materials stacked by the site's corner, so you can see them arrive.
      const wood = s.delivered[Item.Wood] ?? 0;
      const stone = s.delivered[Item.Stone] ?? 0;
      if (p.construction < 1 && (wood || stone)) {
        const n = Math.min(6, Math.ceil(wood / 6));
        for (let k = 0; k < n; k++) g.rect(r.x + 2, r.y + 2 + k * 2, 9, 1.6).fill(k % 2 ? 0x7a5030 : 0x9a6a3c);
        const m = Math.min(4, Math.ceil(stone / 4));
        for (let k = 0; k < m; k++) g.rect(r.x + 12 + (k % 2) * 4, r.y + 3 + Math.floor(k / 2) * 4, 3.5, 3).fill(0xa8a49a);
      }
    }
  }

  private drawPiles(view: { x: number; y: number; w: number; h: number }): void {
    const c = this.colony;
    const art = goodsArt();
    const W = c.W;
    const tx0 = Math.max(0, Math.floor(view.x / TILE) - 1);
    const ty0 = Math.max(0, Math.floor(view.y / TILE) - 1);
    const tx1 = Math.min(W - 1, Math.ceil((view.x + view.w) / TILE) + 1);
    const ty1 = Math.min(c.H - 1, Math.ceil((view.y + view.h) / TILE) + 1);
    let n = 0;
    const show = (i: number): void => {
      const x = i % W;
      const y = Math.floor(i / W);
      if (x < tx0 || x > tx1 || y < ty0 || y > ty1 || !c.itemAmt[i]) return;
      let s = this.pileSprites[n];
      if (!s) {
        s = new Sprite();
        this.pileSprites.push(s);
        this.piles.addChild(s);
      }
      s.texture = art.pile(c.itemType[i], c.itemAmt[i]);
      s.position.set(x * TILE, y * TILE);
      s.visible = true;
      n++;
    };
    for (const sp of c.stockpiles) {
      for (let y = Math.max(sp.y, ty0); y < Math.min(sp.y + sp.h, ty1 + 1); y++) {
        for (let x = Math.max(sp.x, tx0); x < Math.min(sp.x + sp.w, tx1 + 1); x++) show(y * W + x);
      }
    }
    for (const i of c.loose) show(i);
    for (let k = n; k < this.pileSprites.length; k++) this.pileSprites[k].visible = false;
  }

  /** The area being placed: green if allowed, red if not. */
  showPreview(r: Rect | null, ok: boolean, kind: 'zone' | 'stockpile' | 'house' | 'remove', zoneColor = 0xffffff): void {
    const g = this.preview;
    g.clear();
    if (!r) return;
    const p = px(r);
    const col = !ok ? 0xe05040 : kind === 'house' ? BLUEPRINT : kind === 'remove' ? 0xe08040 : kind === 'stockpile' ? 0xd8b878 : zoneColor;
    g.rect(p.x, p.y, p.w, p.h).fill({ color: col, alpha: 0.22 });
    if (kind === 'house' && ok) {
      for (let x = r.x + 1; x < r.x + r.w; x++) g.moveTo(x * TILE, p.y).lineTo(x * TILE, p.y + p.h);
      for (let y = r.y + 1; y < r.y + r.h; y++) g.moveTo(p.x, y * TILE).lineTo(p.x + p.w, y * TILE);
      g.stroke({ width: 0.5, color: col, alpha: 0.6 });
    }
    g.rect(p.x, p.y, p.w, p.h).stroke({ width: 1.5, color: col, alpha: 1 });
  }
}

function px(r: Rect): Rect {
  return { x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE };
}

function dashedRect(g: Graphics, r: Rect, color: number, alpha: number): void {
  const dash = 4;
  const gap = 3;
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e);
    }
  };
  line(r.x, r.y, r.x + r.w, r.y);
  line(r.x + r.w, r.y, r.x + r.w, r.y + r.h);
  line(r.x + r.w, r.y + r.h, r.x, r.y + r.h);
  line(r.x, r.y + r.h, r.x, r.y);
  g.stroke({ width: 1, color, alpha });
}
