import { gradeCanvas } from '../core/palette';
import { Texture } from 'pixi.js';
import { Item } from '../sim/items';

/** Pixel art for goods: piles in four sizes for stockpiles, a small bundle for carrying. */

type Px = (x: number, y: number, c: string) => void;

function canvasTexture(w: number, h: number, draw: (px: Px) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw((x, y, c) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  });
  gradeCanvas(canvas);
  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'nearest';
  return tex;
}

function log(px: Px, x: number, y: number, len: number): void {
  for (let k = 0; k < len; k++) {
    px(x + k, y, '#9a6a3c');
    px(x + k, y + 1, '#7a5030');
    px(x + k, y + 2, '#4e321c');
  }
  // cut end
  px(x + len - 1, y, '#e0b878');
  px(x + len - 1, y + 1, '#c89858');
  px(x + len - 1, y + 2, '#8a6038');
}

function stone(px: Px, x: number, y: number): void {
  const rows = ['.aab', 'aabb', 'abbc', '.cc.'];
  const col: Record<string, string> = { a: '#c4c0b6', b: '#99948a', c: '#6a665e' };
  rows.forEach((r, dy) => [...r].forEach((ch, dx) => ch !== '.' && px(x + dx, y + dy, col[ch])));
}

function sack(px: Px, x: number, y: number): void {
  const rows = ['.ab.', 'aaab', 'aaab', 'abbb', '.cc.'];
  const col: Record<string, string> = { a: '#d6c08e', b: '#a8925e', c: '#6e5e3c' };
  rows.forEach((r, dy) => [...r].forEach((ch, dx) => ch !== '.' && px(x + dx, y + dy, col[ch])));
}

function grainSack(px: Px, x: number, y: number): void {
  const rows = ['.bb.', 'aaab', 'aaab', 'aabb', '.cc.'];
  const col: Record<string, string> = { a: '#c8a060', b: '#e8c870', c: '#6e5430' };
  rows.forEach((r, dy) => [...r].forEach((ch, dx) => ch !== '.' && px(x + dx, y + dy, col[ch])));
}

function fish(px: Px, x: number, y: number): void {
  const rows = ['.aaab.c', 'abbbbcc', '.aaab.c'];
  const col: Record<string, string> = { a: '#8aa0b0', b: '#c8d8e0', c: '#5a7080' };
  rows.forEach((r, dy) => [...r].forEach((ch, dx) => ch !== '.' && px(x + dx, y + dy, col[ch])));
}

function draw(px: Px, x: number, y: number, rows: string[], col: Record<string, string>): void {
  rows.forEach((r, dy) => [...r].forEach((ch, dx) => ch !== '.' && px(x + dx, y + dy, col[ch])));
}
function meat(px: Px, x: number, y: number): void {
  draw(px, x, y, ['.aab.', 'abbba', 'abcba', '.aaa.'], { a: '#8a2a22', b: '#b8483a', c: '#e8d0b8' });
}
function jug(px: Px, x: number, y: number): void {
  draw(px, x, y, ['.aa.', 'abba', 'acca', 'acca', '.dd.'], { a: '#6a5a48', b: '#f0ece0', c: '#a88a68', d: '#4a3e30' });
}
function hay(px: Px, x: number, y: number): void {
  draw(px, x, y, ['abaaba', 'aacaab', 'baaaca', 'acabaa', 'dddddd'], { a: '#c8b060', b: '#a89040', c: '#e0cc80', d: '#6a5a2a' });
}
function wool(px: Px, x: number, y: number): void {
  draw(px, x, y, ['.aba.', 'abaab', 'aabaa', '.ccc.'], { a: '#e8e0d0', b: '#c8c0b0', c: '#9a9080' });
}
function barrel(px: Px, x: number, y: number): void {
  draw(px, x, y, ['.aaa.', 'bcccb', 'adcda', 'bcccb', 'adcda', '.bbb.'], { a: '#5a3a20', b: '#3e2814', c: '#9a6a3c', d: '#7a7068' });
}
function cloth(px: Px, x: number, y: number): void {
  draw(px, x, y, ['.aaaab', 'acaacb', 'aaaabb', 'dddddd'], { a: '#9a4a3a', b: '#6a2e24', c: '#c8a060', d: '#3e2a1e' });
}
function eggs(px: Px, x: number, y: number): void {
  for (let dx = 0; dx < 6; dx++) {
    px(x + dx, y + 2, '#8a6a3a');
    px(x + dx, y + 3, dx % 2 ? '#6e5230' : '#9a7a48');
  }
  draw(px, x + 1, y, ['a.b.', 'abab'], { a: '#f0e8d8', b: '#d8b890' });
}

function basket(px: Px, x: number, y: number, fruit: string[]): void {
  for (let dx = 0; dx < 6; dx++) {
    px(x + dx, y + 2, '#8a6a3a');
    px(x + dx, y + 3, dx % 2 ? '#6e5230' : '#9a7a48');
    px(x + dx, y + 4, '#5a4226');
  }
  for (let dx = 1; dx < 5; dx++) {
    px(x + dx, y + 1, fruit[dx % fruit.length]);
    if (dx === 2 || dx === 3) px(x + dx, y, fruit[(dx + 1) % fruit.length]);
  }
}

/** Placement of the units of a pile, most important first. */
const SPOTS: Array<[number, number]> = [
  [5, 9], [1, 10], [9, 10], [3, 5], [8, 4], [0, 4], [10, 0], [2, 0],
];

function pileTexture(it: Item, level: number): Texture {
  const units = [1, 3, 5, 8][level];
  return canvasTexture(16, 16, (px) => {
    if (it === Item.Wood) {
      // Log stacks: rows of logs, more rows as it fills.
      const rows = [[12], [12, 9], [12, 9, 6], [12, 9, 6, 3]][level];
      rows.forEach((y, r) => {
        log(px, 1 + (r % 2), y, 13 - (r % 2));
      });
      return;
    }
    for (let k = 0; k < units; k++) {
      const [x, y] = SPOTS[k];
      if (it === Item.Stone) stone(px, x + 1, y + 1);
      else if (it === Item.Rations) sack(px, x + 1, y);
      else if (it === Item.Berries) basket(px, x, y + 1, ['#b02a3a', '#7a1a4a', '#d04050']);
      else if (it === Item.Fruit) basket(px, x, y + 1, ['#e0802a', '#c84a2a', '#e8c040']);
      else if (it === Item.Grain) grainSack(px, x + 1, y);
      else if (it === Item.Fish) fish(px, Math.min(x, 9), y + 2);
      else if (it === Item.Vegetables) basket(px, x, y + 1, ['#6a8a4a', '#c86a2a', '#8aa060']);
      else if (it === Item.Meat) meat(px, Math.min(x, 10), y + 2);
      else if (it === Item.Milk) jug(px, x + 1, y);
      else if (it === Item.Eggs) eggs(px, x, y + 1);
      else if (it === Item.Fodder) hay(px, Math.min(x, 9), y + 1);
      else if (it === Item.Wool) wool(px, Math.min(x, 10), y + 1);
      else if (it === Item.Ale) barrel(px, Math.min(x, 10), y);
      else if (it === Item.Cloth) cloth(px, Math.min(x, 9), y + 1);
    }
  });
}

function carryTexture(it: Item): Texture {
  return canvasTexture(7, 5, (px) => {
    if (it === Item.Wood) {
      for (let dx = 0; dx < 6; dx++) {
        px(dx, 1, '#9a6a3c');
        px(dx, 2, '#5a3a20');
        px(dx, 3, '#9a6a3c');
        px(dx, 4, '#5a3a20');
      }
      px(5, 1, '#e0b878');
      px(5, 3, '#e0b878');
    } else if (it === Item.Stone) stone(px, 1, 1);
    else if (it === Item.Rations) sack(px, 1, 0);
    else if (it === Item.Grain) grainSack(px, 1, 0);
    else if (it === Item.Fish) fish(px, 0, 1);
    else if (it === Item.Meat) meat(px, 1, 1);
    else if (it === Item.Milk) jug(px, 2, 0);
    else if (it === Item.Eggs) eggs(px, 0, 0);
    else if (it === Item.Fodder) hay(px, 0, 0);
    else if (it === Item.Wool) wool(px, 1, 0);
    else if (it === Item.Ale) barrel(px, 1, -1);
    else if (it === Item.Cloth) cloth(px, 0, 0);
    else if (it === Item.Vegetables) basket(px, 0, 0, ['#6a8a4a', '#c86a2a']);
    else basket(px, 0, 0, it === Item.Berries ? ['#b02a3a', '#d04050'] : ['#e0802a', '#e8c040']);
  });
}

export interface GoodsArt {
  pile(it: Item, amount: number): Texture;
  carry(it: Item): Texture;
}

let cached: GoodsArt | null = null;
export function goodsArt(): GoodsArt {
  if (cached) return cached;
  const piles: Texture[][] = [];
  const carries: Texture[] = [];
  for (let it = Item.Wood; it <= Item.Cloth; it++) {
    piles[it] = [0, 1, 2, 3].map((l) => pileTexture(it, l));
    carries[it] = carryTexture(it);
  }
  cached = {
    pile: (it, amount) => piles[it][amount < 6 ? 0 : amount < 16 ? 1 : amount < 30 ? 2 : 3],
    carry: (it) => carries[it],
  };
  return cached;
}
