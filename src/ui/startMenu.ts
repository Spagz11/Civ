import type { SaveMeta } from '../core/save';
import type { BiomeId } from '../world/biomes';
import { Continent } from '../world/continent';
import { RACE_LIST, type RaceId } from '../world/races';
import { seedFromString } from '../core/rng';
import { h } from './dom';
import { SitePicker } from './sitePicker';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface GameSettings {
  race: RaceId;
  biome: BiomeId;
  raids: boolean;
  difficulty: Difficulty;
  /** How many people found the settlement, 8 to 15. */
  settlers: number;
  /** The world seed, as typed and as a number. */
  seedText: string;
  seed: number;
  /** The spot on the continent, in cells. */
  site: { x: number; y: number };
  /** The continent generator's version; missing in games saved before there were versions. */
  worldGen?: number;
}

const STORE_KEY = 'sandboxciv.lastSettings';

function randomSeedText(): string {
  return String(Math.floor(Math.random() * 1e9));
}

function loadLast(): Omit<GameSettings, 'seed' | 'seedText' | 'site' | 'biome'> {
  const def = { race: 'human' as RaceId, raids: true, difficulty: 'normal' as Difficulty, settlers: 12 };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return { ...def, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return def;
}

/** Shows the new-game screen; resolves with new settings, or 'continue' to load the saved game. */
export function showStartMenu(root: HTMLElement, saved?: SaveMeta): Promise<GameSettings | 'continue'> {
  return new Promise((resolve) => {
    const s = { ...loadLast(), seedText: randomSeedText() };
    s.settlers = Math.max(8, Math.min(15, s.settlers || 12));

    const raceCards = RACE_LIST.map((r) => {
      const el = h(
        'button',
        { class: 'card', onclick: () => { s.race = r.id; refresh(); } },
        h('div', { class: 'name' }, h('span', { class: 'swatch', style: { background: r.color } }), r.plural),
        h('div', { class: 'desc' }, r.blurb),
        h('div', { class: 'tags' }, h('span', { class: 'g' }, `+ ${r.good}`), h('br'), h('span', { class: 'b' }, `– ${r.bad}`)),
      );
      el.dataset.id = r.id;
      return el;
    });

    const raidSwitch = h('div', { class: 'switch' });
    const raidLabel = h('span', {});
    const raidToggle = h('button', { class: 'toggle', style: { background: 'none', border: 'none', padding: 0 }, onclick: () => { s.raids = !s.raids; refresh(); } }, raidSwitch, raidLabel);

    const diffButtons = (['easy', 'normal', 'hard'] as const).map((d) => {
      const b = h('button', { class: 'btn', onclick: () => { s.difficulty = d; refresh(); } }, d[0].toUpperCase() + d.slice(1));
      b.dataset.id = d;
      return b;
    });

    const settlerButtons = [8, 10, 12, 15].map((n) => {
      const b = h('button', { class: 'btn', onclick: () => { s.settlers = n; refresh(); } }, String(n));
      b.dataset.id = String(n);
      return b;
    });

    const seedInput = h('input', { class: 'seed', type: 'text', inputmode: 'numeric', value: s.seedText, 'aria-label': 'World seed' }) as HTMLInputElement;
    seedInput.addEventListener('input', () => { s.seedText = seedInput.value; });
    const dice = h('button', { class: 'btn', onclick: () => { s.seedText = randomSeedText(); seedInput.value = s.seedText; } }, 'New seed');

    // Step two: the continent, to choose where to settle.
    const openPicker = (): void => {
      const seedText = s.seedText.trim() || randomSeedText();
      s.seedText = seedText;
      seedInput.value = seedText;
      const seed = seedFromString(seedText);
      const continent = new Continent(seed);
      menu.style.display = 'none';
      const picker: SitePicker = new SitePicker(
        continent,
        s.race,
        (site) => {
          const settings: GameSettings = { race: s.race, biome: continent.provinceAt(site.x, site.y)?.biome ?? 'temperate', raids: s.raids, difficulty: s.difficulty, settlers: s.settlers, seedText, seed, site, worldGen: continent.gen };
          localStorage.setItem(STORE_KEY, JSON.stringify({ race: s.race, raids: s.raids, difficulty: s.difficulty, settlers: s.settlers }));
          picker.destroy();
          menu.remove();
          resolve(settings);
        },
        () => {
          picker.destroy();
          menu.style.display = '';
        },
        () => {
          picker.destroy();
          s.seedText = randomSeedText();
          openPicker();
        },
        seedText,
      );
      root.append(picker.el);
    };
    const start = h('button', { class: 'btn primary', onclick: openPicker }, 'Choose where to settle ▸');
    const ago = saved ? Math.round((Date.now() - saved.savedAt) / 60000) : 0;
    const resume = saved
      ? h(
          'div',
          { class: 'resume' },
          h('button', { class: 'btn primary', onclick: () => { menu.remove(); resolve('continue'); } }, 'Continue ▸'),
          h('div', { class: 'note', style: { margin: 0 } }, `${saved.name} · ${saved.date} · ${saved.people} people · saved ${ago < 1 ? 'just now' : ago < 60 ? `${ago} min ago` : ago < 1440 ? `${Math.round(ago / 60)} h ago` : `${Math.round(ago / 1440)} days ago`}`),
        )
      : null;

    const menu = h(
      'div',
      { class: 'menu' },
      h(
        'div',
        { class: 'menu-inner' },
        h('div', { class: 'title' }, 'SANDBOXCIV'),
        h('div', { class: 'subtitle' }, 'A band of your people, a cart of supplies, and an untamed land.'),
        resume,
        saved ? h('h3', {}, 'Or start a new settlement') : null,
        saved ? h('div', { class: 'note' }, 'A new game replaces your saved one when it first saves.') : null,
        h('h3', {}, 'Starting race'),
        h('div', { class: 'note' }, 'Other races can join later through immigration.'),
        h('div', { class: 'cards' }, ...raceCards),
        h('h3', {}, 'Options'),
        h('div', { class: 'row' }, raidToggle, h('span', { style: { width: '16px' } }), h('div', { class: 'seg' }, ...diffButtons)),
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'note', style: { margin: 0 } }, 'Starting people'), h('div', { class: 'seg' }, ...settlerButtons)),
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'note', style: { margin: 0 } }, 'World seed'), seedInput, dice),
        h('div', { class: 'note', style: { marginTop: '6px' } }, 'Next you pick a spot on the continent. Its land, climate, rivers and coast shape your map; the other peoples hold towns nearby.'),
        h('div', { class: 'start-row' }, start),
      ),
    );

    function refresh(): void {
      for (const c of raceCards) c.classList.toggle('on', c.dataset.id === s.race);
      for (const b of diffButtons) b.classList.toggle('on', b.dataset.id === s.difficulty);
      for (const b of settlerButtons) b.classList.toggle('on', Number(b.dataset.id) === s.settlers);
      raidSwitch.classList.toggle('on', s.raids);
      raidLabel.textContent = s.raids ? 'Bandit raids: on' : 'Bandit raids: off';
    }
    refresh();
    root.append(menu);
  });
}
