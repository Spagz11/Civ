import { gradeRGB } from '../core/palette';
import { hash2 } from '../core/rng';
import { type Continent, Land } from '../world/continent';

const LAND_COLORS: Record<Land, number> = {
  [Land.Sea]: 0x2e4c5c,
  [Land.Coast]: 0xb4a474,
  [Land.Plains]: 0x8c9a56,
  [Land.Forest]: 0x506c36,
  [Land.Hills]: 0x8e8658,
  [Land.Mountains]: 0x8a8278,
  [Land.Marsh]: 0x5c6a48,
  [Land.Snow]: 0xdcdad0,
  [Land.Steppe]: 0xa89a62,
  [Land.Taiga]: 0x3e5a3a,
  [Land.Tundra]: 0x9a9c88,
  [Land.Jungle]: 0x3e6a2a,
  [Land.Lake]: 0x3e6a78,
};

/**
 * Paints the continent as a pixel map, one pixel per cell, with relief shading lit from the
 * upper left, speckled forests, rivers and a darker deep sea. Passed through the color grade.
 */
export function paintLand(c: Continent): HTMLCanvasElement {
  const { W, H } = c;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const sea = c.seaLevel;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const l = c.land[i] as Land;
      let col = LAND_COLORS[l];
      const hh = c.height[i];
      let k = 1;
      if (l === Land.Lake) {
        k = 1;
      } else if (l === Land.Sea) {
        // Shallows near the shore are lighter.
        k = Math.max(0.62, Math.min(1.08, 1.08 - (sea - hh) * 2.4));
      } else {
        const a = c.height[Math.max(0, i - W - 1)];
        const b = c.height[Math.min(W * H - 1, i + W + 1)];
        k = Math.max(0.7, Math.min(1.3, 1 + (a - b) * 9));
        const n = hash2(x, y, c.seed);
        if ((l === Land.Forest || l === Land.Jungle) && n < 0.45) col = n < 0.2 ? 0x3a5228 : 0x46602e;
        if (l === Land.Taiga && n < 0.4) col = n < 0.18 ? 0x2e4630 : 0x385236;
        if (l === Land.Marsh && n < 0.2) col = 0x4a6a68;
        if (l === Land.Plains && n < 0.06) col = 0x9aa460;
        if (l === Land.Steppe && n < 0.08) col = 0x8a7c50;
        if (l === Land.Mountains && hh > c.seaLevel + 0.45) col = 0xa8a294;
      }
      if (c.river[i] && l !== Land.Sea && l !== Land.Lake) {
        // Streams are faint; rivers and great rivers are drawn bolder.
        const r = c.river[i];
        if (r >= 2 || hash2(x, y, c.seed + 9) < 0.75) col = r >= 3 ? 0x3a6a80 : r === 2 ? 0x46788a : 0x5a8890;
      }
      const g = gradeRGB(Math.min(255, ((col >> 16) & 255) * k), Math.min(255, ((col >> 8) & 255) * k), Math.min(255, (col & 255) * k));
      d[i * 4] = (g >> 16) & 255;
      d[i * 4 + 1] = (g >> 8) & 255;
      d[i * 4 + 2] = g & 255;
      d[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/**
 * Borders, realms and roads at a scale, drawn once into their own canvas: dotted lines between
 * provinces, each kingdom's land washed in its banner color with a solid edge, and the roads.
 */
export function paintBorders(c: Continent, S: number): HTMLCanvasElement {
  const { W, H } = c;
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * S);
  cv.height = Math.round(H * S);
  const ctx = cv.getContext('2d')!;
  const realmAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= W || y >= H) return -2;
    const p = c.province[y * W + x];
    return p < 0 ? -2 : c.provinces[p].realm;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = c.province[y * W + x];
      if (p < 0) continue;
      const realm = c.provinces[p].realm;
      if (realm >= 0) {
        ctx.fillStyle = c.kingdoms[realm].color + '3a';
        ctx.fillRect(x * S, y * S, S, S);
      }
      // A dotted border where the neighbour to the right or below is another province...
      const r = x + 1 < W ? c.province[y * W + x + 1] : -1;
      const b = y + 1 < H ? c.province[(y + 1) * W + x] : -1;
      ctx.fillStyle = 'rgba(30, 22, 14, 0.45)';
      if (r >= 0 && r !== p && (x + y) % 2 === 0) ctx.fillRect((x + 1) * S - 0.5, y * S, 1, S);
      if (b >= 0 && b !== p && (x + y) % 2 === 0) ctx.fillRect(x * S, (y + 1) * S - 0.5, S, 1);
      // ...and a solid one in the realm's color along its frontier.
      if (realm >= 0) {
        const t = Math.max(1, S * 0.28);
        ctx.fillStyle = c.kingdoms[realm].color + 'd0';
        if (realmAt(x - 1, y) !== realm) ctx.fillRect(x * S, y * S, t, S);
        if (realmAt(x + 1, y) !== realm) ctx.fillRect((x + 1) * S - t, y * S, t, S);
        if (realmAt(x, y - 1) !== realm) ctx.fillRect(x * S, y * S, S, t);
        if (realmAt(x, y + 1) !== realm) ctx.fillRect(x * S, (y + 1) * S - t, S, t);
      }
    }
  }
  // Roads: a dark line joining neighbouring road cells.
  ctx.strokeStyle = 'rgba(70, 46, 22, 0.9)';
  ctx.lineWidth = Math.max(1, S * 0.32);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!c.road[y * W + x]) continue;
      const cx = (x + 0.5) * S;
      const cy = (y + 0.5) * S;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !c.road[ny * W + nx]) continue;
        // Skip a diagonal when a straight pair already joins the two.
        if (dx && dy && (c.road[y * W + nx] || c.road[ny * W + x])) continue;
        ctx.moveTo(cx, cy);
        ctx.lineTo((nx + 0.5) * S, (ny + 0.5) * S);
      }
    }
  }
  ctx.stroke();
  return cv;
}

/** Fills one province with a highlight and outlines it brightly. */
export function outlineProvince(ctx: CanvasRenderingContext2D, c: Continent, id: number, S: number, color: string): void {
  const { W, H } = c;
  ctx.fillStyle = color;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (c.province[y * W + x] !== id) continue;
      const edge = (nx: number, ny: number): boolean => nx < 0 || ny < 0 || nx >= W || ny >= H || c.province[ny * W + nx] !== id;
      if (edge(x - 1, y)) ctx.fillRect(x * S, y * S, Math.max(1, S * 0.35), S);
      if (edge(x + 1, y)) ctx.fillRect((x + 1) * S - Math.max(1, S * 0.35), y * S, Math.max(1, S * 0.35), S);
      if (edge(x, y - 1)) ctx.fillRect(x * S, y * S, S, Math.max(1, S * 0.35));
      if (edge(x, y + 1)) ctx.fillRect(x * S, (y + 1) * S - Math.max(1, S * 0.35), S, Math.max(1, S * 0.35));
    }
  }
}

export const ROOF: Record<string, string> = { human: '#9a4a2e', elf: '#5a7a3a', dwarf: '#6a5a50', orc: '#5a3a28', goblin: '#6a6a2a', ratkin: '#4a3e36', felari: '#a86a2a' };

/** Draws a little pixel-art glyph centred on (x, y) in cells, unit u screen pixels. */
export function glyph(ctx: CanvasRenderingContext2D, x: number, y: number, S: number, rows: string[], cols: Record<string, string>): void {
  const u = Math.max(1, Math.round(S * 0.7));
  const ox = Math.round(x * S - (rows[0].length * u) / 2);
  const oy = Math.round(y * S - rows.length * u + u);
  rows.forEach((row, ry) =>
    [...row].forEach((chr, rx) => {
      if (chr === '.') return;
      ctx.fillStyle = cols[chr];
      ctx.fillRect(ox + rx * u, oy + ry * u, u, u);
    }),
  );
}

export const TOWN_GLYPHS: Record<number, string[]> = {
  1: ['..o..', '.orro', 'orrro', 'owwwo', 'owdwo', 'ooooo'],
  2: ['..o...o..', '.oro.oro.', 'orrrorrro', 'owwwowwwo', 'owdwowdwo', 'ooooooooo'],
  3: ['....o....', '...oto...', '.o.oto.o.', 'oro.t.oro', 'orrototro', 'owwotowwo', 'owdotodwo', 'ooooooooo'],
};
export const HOME_GLYPH = ['...f...', '...fff.', '...f...', '.o.f.o.', 'oooooo.', 'owwwwo.', 'owddwo.', 'oooooo.'];
