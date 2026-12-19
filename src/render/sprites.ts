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
