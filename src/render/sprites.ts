import { Texture } from 'pixi.js';
import type { RaceId } from '../world/races';

/** Draws small pixel sprites onto canvases and turns them into crisp textures. */
function makeTexture(w: number, h: number, draw: (px: (x: number, y: number, c: string) => void) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw((x, y, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, 1, 1);
  });
  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'nearest';
  return tex;
}

interface Look {
  skin: string;
  skinDark: string;
  cloth: string;
  clothDark: string;
  hair: string;
}

const LOOKS: Record<RaceId, Look> = {
  human: { skin: '#d9a882', skinDark: '#b4866a', cloth: '#7a5a3a', clothDark: '#5c4229', hair: '#4a3020' },
  elf: { skin: '#ead2b4', skinDark: '#c8ae92', cloth: '#5e7c3e', clothDark: '#465e2e', hair: '#e0d08a' },
  dwarf: { skin: '#d49a78', skinDark: '#ae7a5e', cloth: '#8a3a2a', clothDark: '#682a1e', hair: '#a0522d' },
  orc: { skin: '#7a9466', skinDark: '#5e7650', cloth: '#5a4a3a', clothDark: '#42362a', hair: '#2a2a22' },
  goblin: { skin: '#9ab04a', skinDark: '#7a8e38', cloth: '#6a4a2a', clothDark: '#4e361e', hair: '#3a3a1a' },
  ratkin: { skin: '#8a7a6c', skinDark: '#6a5c50', cloth: '#5a5048', clothDark: '#433b35', hair: '#d8a8a0' },
  felari: { skin: '#e09a4a', skinDark: '#b87a38', cloth: '#3e5a7a', clothDark: '#2e445e', hair: '#f0e0c8' },
};

/** A tiny standing citizen, about 6 x 9 pixels, facing the viewer. */
export function citizenTexture(race: RaceId, frame = 0): Texture {
  const L = LOOKS[race];
  return makeTexture(8, 11, (px) => {
    const outline = '#1e1a16';
    const bob = frame % 2;
    const small = race === 'goblin';
    const wide = race === 'dwarf' || race === 'orc';
    const tall = race === 'elf';
    const top = small ? 3 : tall ? 0 : 1;
    // Head
    const hx = 2;
    for (let y = top; y < top + 3; y++) for (let x = hx; x < hx + 3; x++) px(x, y, L.skin);
    px(hx + 2, top + 2, L.skinDark);
    for (let x = hx; x < hx + 3; x++) px(x, top, L.hair);
    if (race === 'elf' || race === 'goblin') {
      px(hx - 1, top + 1, L.skin);
      px(hx + 3, top + 1, L.skin);
    }
    if (race === 'felari' || race === 'ratkin') {
      px(hx, top - 1, L.skin);
      px(hx + 2, top - 1, L.skin);
    }
    if (race === 'ratkin') px(hx + 1, top + 3, L.hair); // snout tip
    if (race === 'dwarf') {
      px(hx, top + 3, L.hair);
      px(hx + 1, top + 3, L.hair);
      px(hx + 2, top + 3, L.hair);
      px(hx + 1, top + 4, L.hair);
    }
    // Body
    const by = top + 3;
    const bh = small ? 3 : tall ? 5 : 4;
    const bx0 = wide ? 1 : 2;
    const bx1 = wide ? 5 : 4;
    for (let y = by; y < by + bh; y++) {
      for (let x = bx0; x <= bx1; x++) px(x, y, x === bx1 ? L.clothDark : L.cloth);
    }
    if (race === 'dwarf') px(hx + 1, by, L.hair);
    // Arms
    px(bx0 - 1, by + 1, L.skinDark);
    px(bx1 + 1, by + 1 + bob, L.skinDark);
    // Legs
    const ly = by + bh;
    px(bx0 + (wide ? 1 : 0), ly, L.clothDark);
    px(bx1 - (wide ? 1 : 0), ly, L.clothDark);
    if (!small) {
      px(bx0 + (wide ? 1 : 0), ly + 1, outline);
      px(bx1 - (wide ? 1 : 0), ly + 1, outline);
    }
    if (race === 'ratkin' || race === 'felari') {
      px(bx1 + 1, ly - 1, L.skinDark);
      px(bx1 + 2, ly - 2, L.skinDark);
    }
  });
}

/** A canvas tent, 16 x 14. */
export function tentTexture(): Texture {
  return makeTexture(16, 14, (px) => {
    const light = '#c9b48a';
    const dark = '#9a865e';
    const shade = '#6e5e42';
    for (let y = 2; y < 13; y++) {
      const half = Math.floor((y - 1) * 0.7);
      for (let x = 8 - half; x <= 8 + half; x++) px(x, y, x < 8 ? light : dark);
    }
    for (let y = 8; y < 13; y++) px(8, y, shade);
    px(8, 1, '#5a4630');
    px(8, 0, '#5a4630');
  });
}

/** A handcart with supplies, 14 x 10. */
export function cartTexture(): Texture {
  return makeTexture(14, 10, (px) => {
    for (let x = 1; x < 12; x++) for (let y = 3; y < 7; y++) px(x, y, y === 3 ? '#8a6a42' : '#6e5232');
    for (let x = 2; x < 6; x++) for (let y = 0; y < 3; y++) px(x, y, '#b09a6a');
    for (let x = 7; x < 11; x++) for (let y = 1; y < 3; y++) px(x, y, '#7a8a5a');
    for (const cx of [3, 9]) {
      px(cx, 7, '#2e2418');
      px(cx - 1, 8, '#2e2418');
      px(cx + 1, 8, '#2e2418');
      px(cx, 9, '#2e2418');
      px(cx, 8, '#5a4630');
    }
    px(12, 4, '#5a4630');
    px(13, 4, '#5a4630');
  });
}

/** Campfire frames, 8 x 8. */
export function fireTextures(): Texture[] {
  return [0, 1, 2].map((f) =>
    makeTexture(8, 8, (px) => {
      px(1, 6, '#4a3424');
      px(6, 6, '#4a3424');
      for (let x = 2; x < 6; x++) px(x, 7, '#3a2a1c');
      const flame = ['#f0d060', '#e89030', '#c0481c'];
      const h = [4, 5, 3][f];
      for (let y = 6 - h; y < 7; y++) {
        const w = Math.max(1, Math.floor((y - (6 - h)) * 0.8));
        for (let x = 4 - w; x < 4 + w; x++) px(x, y, flame[Math.min(2, Math.floor((7 - y) / 2))]);
      }
      px(3 + (f % 2), 6 - h - 1, '#ffe8a0');
    }),
  );
}
