import { Application } from 'pixi.js';
import './ui/styles.css';
import { Game } from './game';
import { h } from './ui/dom';
import { showStartMenu } from './ui/startMenu';

const gameEl = document.getElementById('game')!;
const uiRoot = document.getElementById('ui')!;

// Stop iOS Safari's own pinch-zoom and double-tap zoom from fighting the game's camera.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 300 && !(e.target as HTMLElement).closest('input')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

async function boot(): Promise<void> {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: '#16130f',
    antialias: false,
    resolution: Math.min(window.devicePixelRatio || 1, 3),
    autoDensity: true,
    roundPixels: false,
    powerPreference: 'high-performance',
    preference: 'webgl',
  });
  gameEl.append(app.canvas);

  let game: Game | null = null;

  const newGame = async (): Promise<void> => {
    game?.destroy();
    game = null;
    const settings = await showStartMenu(uiRoot);
    const bar = h('div', {});
    const label = h('div', {}, 'Preparing…');
    const loading = h('div', { class: 'loading' }, label, h('div', { class: 'bar' }, bar));
    uiRoot.append(loading);
    game = await Game.create(app, settings, uiRoot, {
      onNewGame: () => void newGame(),
      onProgress: (f, text) => {
        bar.style.width = `${Math.round(f * 100)}%`;
        label.textContent = text;
      },
    });
    loading.remove();
    // Handy for debugging from the browser console.
    (window as unknown as { sandboxciv: Game }).sandboxciv = game;
  };

  await newGame();
}

void boot();

// Offline support and home-screen install. Only in production builds.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline mode is optional */
    });
  });
}
