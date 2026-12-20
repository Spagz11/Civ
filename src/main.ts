import { Application } from 'pixi.js';
import './ui/styles.css';
import { Game } from './game';
import { h } from './ui/dom';
import { showStartMenu } from './ui/startMenu';
import { readSave, readSaveMeta, type SaveFile } from './core/save';
import type { GameSettings } from './ui/startMenu';
import { toast } from './ui/dom';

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
    const meta = await readSaveMeta('auto');
    const choice = await showStartMenu(uiRoot, meta);
    let settings: GameSettings;
    let file: SaveFile | null = null;
    if (choice === 'continue') {
      file = (await readSave('auto').catch(() => undefined)) ?? null;
      if (!file) {
        toast(uiRoot, 'That save could not be read. Start a new game.', true, 5000);
        return newGame();
      }
      settings = file.settings as GameSettings;
    } else settings = choice;
    const bar = h('div', {});
    const label = h('div', {}, 'Preparing…');
    const loading = h('div', { class: 'loading' }, label, h('div', { class: 'bar' }, bar));
    uiRoot.append(loading);
    const create = (f: SaveFile | null): Promise<Game> => Game.create(app, settings, uiRoot, {
      onNewGame: () => void newGame(),
      onProgress: (f, text) => {
        bar.style.width = `${Math.round(f * 100)}%`;
        label.textContent = text;
      },
    }, f);
    try {
      game = await create(file);
    } catch (e) {
      if (!file) throw e;
      console.error('load failed', e);
      loading.remove();
      toast(uiRoot, `Your saved game could not be loaded (${(e as Error).message}). Start a new one.`, true, 6000);
      return newGame();
    }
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
