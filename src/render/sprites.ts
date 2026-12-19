import { Texture } from 'pixi.js';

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
