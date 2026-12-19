import { BIOME_LIST, type BiomeId } from '../world/biomes';
import { RACE_LIST, type RaceId } from '../world/races';
import { seedFromString } from '../core/rng';
import { h } from './dom';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface GameSettings {
  race: RaceId;
  biome: BiomeId;
  raids: boolean;
  difficulty: Difficulty;
  seedText: string;
  seed: number;
}

const STORE_KEY = 'sandboxciv.lastSettings';

function randomSeedText(): string {
  return String(Math.floor(Math.random() * 1e9));
}

function loadLast(): Omit<GameSettings, 'seed' | 'seedText'> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* first run */
  }
  return { race: 'human', biome: 'temperate', raids: true, difficulty: 'normal' };
}

/** Shows the new-game screen; resolves when the player taps Start. */
export function showStartMenu(root: HTMLElement): Promise<GameSettings> {
  return new Promise((resolve) => {
    const s = { ...loadLast(), seedText: randomSeedText() };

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

    const biomeCards = BIOME_LIST.map((b) => {
      const el = h(
        'button',
        { class: 'card', onclick: () => { s.biome = b.id; refresh(); } },
        h('div', { class: 'name' }, b.name),
        h('div', { class: 'desc' }, b.blurb),
        h('div', { class: 'tags' }, `Difficulty: ${b.difficulty}`),
      );
      el.dataset.id = b.id;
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

    const seedInput = h('input', { class: 'seed', type: 'text', inputmode: 'numeric', value: s.seedText, 'aria-label': 'World seed' }) as HTMLInputElement;
    seedInput.addEventListener('input', () => { s.seedText = seedInput.value; });
    const dice = h('button', { class: 'btn', onclick: () => { s.seedText = randomSeedText(); seedInput.value = s.seedText; } }, 'New seed');

    const start = h('button', {
      class: 'btn primary',
      onclick: () => {
        const seedText = s.seedText.trim() || randomSeedText();
        const settings: GameSettings = { race: s.race, biome: s.biome, raids: s.raids, difficulty: s.difficulty, seedText, seed: seedFromString(seedText) };
        localStorage.setItem(STORE_KEY, JSON.stringify({ race: s.race, biome: s.biome, raids: s.raids, difficulty: s.difficulty }));
        menu.remove();
        resolve(settings);
      },
    }, 'Found settlement');

    const menu = h(
      'div',
      { class: 'menu' },
      h(
        'div',
        { class: 'menu-inner' },
        h('div', { class: 'title' }, 'SANDBOXCIV'),
        h('div', { class: 'subtitle' }, 'Eight of your people, a cart of supplies, and an untamed land.'),
        h('h3', {}, 'Starting race'),
        h('div', { class: 'note' }, 'Other races can join later through immigration.'),
        h('div', { class: 'cards' }, ...raceCards),
        h('h3', {}, 'Region'),
        h('div', { class: 'note' }, 'For now you pick the land type here. A continent map to choose your spot on comes in a later milestone.'),
        h('div', { class: 'cards' }, ...biomeCards),
        h('h3', {}, 'Options'),
        h('div', { class: 'row' }, raidToggle, h('span', { style: { width: '16px' } }), h('div', { class: 'seg' }, ...diffButtons)),
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'note', style: { margin: 0 } }, 'World seed'), seedInput, dice),
        h('div', { class: 'start-row' }, start),
      ),
    );

    function refresh(): void {
      for (const c of raceCards) c.classList.toggle('on', c.dataset.id === s.race);
      for (const c of biomeCards) c.classList.toggle('on', c.dataset.id === s.biome);
      for (const b of diffButtons) b.classList.toggle('on', b.dataset.id === s.difficulty);
      raidSwitch.classList.toggle('on', s.raids);
      raidLabel.textContent = s.raids ? 'Bandit raids: on' : 'Bandit raids: off';
    }
    refresh();
    root.append(menu);
  });
}
