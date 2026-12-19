import { AnimatedSprite, Application, Container, Sprite, Texture } from 'pixi.js';
import { Rng } from './core/rng';
import { Camera } from './render/camera';
import { DayNightOverlay, isDark } from './render/lighting';
import { RACE_IDS, raceIndex } from './render/peopleArt';
import { PeopleRenderer } from './render/peopleRenderer';
import { cartTexture, fireTextures, tentTexture } from './render/sprites';
import { TILE } from './render/tileArt';
import { TerrainRenderer } from './render/terrainRenderer';
import { personName } from './sim/names';
import { Population } from './sim/population';
import { DAY_SECONDS, GameClock, Season } from './sim/time';
import { Hud, type Stocks } from './ui/hud';
import { toast } from './ui/dom';
import type { GameSettings } from './ui/startMenu';
import { BIOMES } from './world/biomes';
import { generateMap, type TileMap } from './world/mapgen';
import { RACES } from './world/races';
import { FEATURE_NAMES, Feature, GROUND_NAMES, isWalkable } from './world/terrain';

export interface GameHooks {
  onNewGame: () => void;
  onProgress?: (fraction: number, label: string) => void;
}

const SIM_STEP = 0.5; // longest single simulation step, in game seconds

/** One running settlement: the map, its people, its clock, the camera, and the interface. */
export class Game {
  readonly map: TileMap;
  readonly clock = new GameClock();
  readonly stocks: Stocks;
  readonly pop: Population;
  private readonly world = new Container();
  private readonly glow = new Container();
  private readonly terrain: TerrainRenderer;
  private readonly people: PeopleRenderer;
  private readonly camera: Camera;
  private readonly lighting = new DayNightOverlay();
  private readonly hud: Hud;
  private readonly uiRoot: HTMLElement;
  private fireLight!: Sprite;
  private season: Season;
  private hudTimer = 0;
  private time = 0;
  private selected = -1;
  private readonly tick = (): void => this.frame();
  /** Frame timing for the stress test readout. */
  private fpsEl: HTMLElement | null = null;
  private fpsFrames = 0;
  private fpsTime = 0;

  private constructor(
    private readonly app: Application,
    readonly settings: GameSettings,
    uiRoot: HTMLElement,
    hooks: GameHooks,
    map: TileMap,
  ) {
    this.map = map;
    this.uiRoot = uiRoot;
    this.stocks = { population: 8, food: 150, wood: 80, stone: 40, coin: 200 };
    this.terrain = new TerrainRenderer(map);
    // Testing aids: ?day=47.5 starts on that day; ?stress=3000 adds that many extra people.
    const params = new URLSearchParams(location.search);
    const startDay = Number(params.get('day'));
    if (startDay > 0) this.clock.seconds = startDay * DAY_SECONDS;
    const stress = Math.min(10000, Math.max(0, Number(params.get('stress')) || 0));
    this.season = this.clock.date.season;
    this.terrain.setSeason(this.season);

    this.pop = new Population(map, 8 + stress + 64, {
      onDeath: (id, cause) => {
        const name = personName(this.pop.raceId(id), this.pop.seed[id]);
        toast(this.uiRoot, `${name} the ${RACES[this.pop.raceId(id)].name} has ${cause}.`, true, 4000);
        if (id === this.selected) this.select(-1);
      },
    });
    this.pop.food.amount = this.stocks.food;
    this.people = new PeopleRenderer(this.pop);

    this.world.addChild(this.terrain.container);
    const camp = this.buildCamp();
    this.world.addChild(this.people.container, camp);
    this.app.stage.addChild(this.world, this.lighting.sprite, this.glow);
    this.spawnFirstPeople();
    if (stress) this.spawnStressCrowd(stress);

    this.camera = new Camera(this.app.canvas, this.world, {
      worldWidth: this.terrain.pixelWidth,
      worldHeight: this.terrain.pixelHeight,
      maxZoom: 8,
      onTap: (wx, wy) => this.onTap(wx, wy),
    });
    this.hud = new Hud(uiRoot, {
      onSpeed: (s) => {
        this.clock.setSpeed(s);
        this.hud.setSpeed(s);
      },
      onNewGame: hooks.onNewGame,
    });
    this.hud.setSpeed(this.clock.speed);
    if (stress) {
      this.fpsEl = document.createElement('div');
      this.fpsEl.className = 'panel';
      Object.assign(this.fpsEl.style, { position: 'fixed', top: '64px', right: '8px', padding: '4px 8px', fontSize: '12px', pointerEvents: 'none' });
      this.hud.root.append(this.fpsEl);
    }
    this.resize();
    this.camera.centerOn((map.landing.x + 0.5) * TILE, (map.landing.y + 0.5) * TILE, 3);
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.app.ticker.add(this.tick);
  }

  /** Generates the world in steps so a progress bar can show between them. */
  static async create(app: Application, settings: GameSettings, uiRoot: HTMLElement, hooks: GameHooks): Promise<Game> {
    const step = async (f: number, label: string): Promise<void> => {
      hooks.onProgress?.(f, label);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    };
    await step(0.05, 'Shaping the land…');
    const map = generateMap(settings.seed, BIOMES[settings.biome]);
    await step(0.3, 'Growing forests…');
    const game = new Game(app, settings, uiRoot, hooks, map);
    // Draw the chunks near the landing first, then the rest, keeping the bar moving.
    const total = game.terrain.pendingChunks;
    while (game.terrain.pendingChunks > 0) {
      game.terrain.update(game.camera.view, 40);
      await step(0.35 + 0.65 * (1 - game.terrain.pendingChunks / total), 'Painting the land…');
    }
    return game;
  }

  private get campCenter(): { x: number; y: number } {
    return { x: this.map.landing.x + 0.5, y: this.map.landing.y + 0.5 };
  }

  private buildCamp(): Container {
    const { x: cx, y: cy } = this.campCenter;
    const px = cx * TILE;
    const py = cy * TILE;
    const camp = new Container();
    const tent = tentTexture();
    for (const [dx, dy] of [[-22, -18], [14, -20], [-4, 24]]) {
      const t = new Sprite(tent);
      t.anchor.set(0.5, 1);
      t.position.set(px + dx, py + dy);
      camp.addChild(t);
    }
    const cart = new Sprite(cartTexture());
    cart.anchor.set(0.5, 1);
    cart.position.set(px + 34, py + 8);
    camp.addChild(cart);
    // The cart holds the food for now; a proper stockpile arrives with building.
    this.pop.foodTile = Math.floor(cy) * this.map.width + Math.floor(cx + 2);
    const fire = new AnimatedSprite(fireTextures());
    fire.anchor.set(0.5, 1);
    fire.position.set(px, py + 3);
    fire.animationSpeed = 0.12;
    fire.play();
    camp.addChild(fire);

    // A warm glow around the fire at night, drawn above the darkness.
    this.fireLight = new Sprite(glowTexture());
    this.fireLight.anchor.set(0.5);
    this.fireLight.position.set(px, py);
    this.fireLight.blendMode = 'add';
    this.fireLight.scale.set(1.8);
    this.glow.addChild(this.fireLight);
    return camp;
  }

  /** Sleeping spots spiral out from the fire, on open ground. */
  private bedSpots(count: number): Array<{ x: number; y: number }> {
    const { x: cx, y: cy } = this.campCenter;
    const spots: Array<{ x: number; y: number }> = [];
    const W = this.map.width;
    for (let k = 0; spots.length < count && k < count * 20; k++) {
      const a = k * 2.39996; // golden angle: an even spread
      const r = 1.3 + Math.sqrt(k) * 0.55;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.8;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      if (tx < 0 || ty < 0 || tx >= W || ty >= this.map.height) continue;
      if (!this.pop.finder.walkable(ty * W + tx)) continue;
      spots.push({ x, y });
    }
    return spots;
  }

  private spawnFirstPeople(): void {
    const race = raceIndex(this.settings.race);
    const spots = this.bedSpots(8);
    const rng = new Rng(this.map.seed + 1);
    const { x: cx, y: cy } = this.campCenter;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const bed = spots[k % spots.length];
      this.pop.spawn(race, cx + Math.cos(a) * 1.3, cy + Math.sin(a) * 1.0, { bedX: bed.x, bedY: bed.y, roam: 16 });
    }
  }

  /** Stress test: thousands of people of every race, in groups spread over the map. */
  private spawnStressCrowd(n: number): void {
    const rng = new Rng(this.map.seed + 99);
    const W = this.map.width;
    const H = this.map.height;
    let made = 0;
    while (made < n) {
      const gx = rng.int(10, W - 10);
      const gy = rng.int(10, H - 10);
      if (!this.pop.finder.walkable(gy * W + gx)) continue;
      const race = rng.int(0, RACE_IDS.length);
      const group = Math.min(n - made, rng.int(40, 160));
      for (let k = 0; k < group; k++) {
        const x = gx + rng.range(-6, 6);
        const y = gy + rng.range(-6, 6);
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        if (tx < 0 || ty < 0 || tx >= W || ty >= H || !this.pop.finder.walkable(ty * W + tx)) continue;
        this.pop.spawn(race, x, y, { roam: 14 });
        made++;
      }
    }
    // Nobody starves in the stress test.
    this.pop.food.amount = 1e9;
    this.pop.foodTile = -1;
  }

  private onTap(wx: number, wy: number): void {
    const tx = wx / TILE;
    const ty = wy / TILE;
    // People first: a tap near someone opens their card.
    const radius = Math.max(0.6, 10 / (this.camera.zoom * TILE));
    const who = this.pop.pick(tx, ty, radius);
    if (who >= 0) {
      this.select(who);
      return;
    }
    this.select(-1);
    const { width: W, height: H } = this.map;
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) {
      this.hud.showTile(null);
      return;
    }
    const i = iy * W + ix;
    const f = this.map.feature[i] as Feature;
    this.hud.showTile({
      x: ix,
      y: iy,
      terrain: GROUND_NAMES[this.map.ground[i]],
      feature: FEATURE_NAMES[f],
      fertility: this.map.fertility[i] / 255,
      elevation: this.map.elevation[i] / 255,
      walkable: isWalkable(this.map.ground[i]) && this.pop.finder.walkable(i),
    });
  }

  private select(id: number): void {
    this.selected = id;
    this.people.selected = id;
    if (id < 0) {
      this.hud.showPerson(null);
      return;
    }
    this.refreshPersonCard();
  }

  private refreshPersonCard(): void {
    const id = this.selected;
    if (id < 0) return;
    const p = this.pop;
    const race = RACES[p.raceId(id)];
    this.hud.showPerson(
      {
        name: personName(race.id, p.seed[id]),
        race: race.name,
        raceColor: race.color,
        sex: p.female[id] ? 'female' : 'male',
        age: p.age[id] * 6, // shown in familiar years; game years are compressed
        doing: p.describe(id),
        hunger: p.hunger[id],
        energy: p.energy[id],
        health: p.health[id],
      },
      () => this.select(-1),
    );
  }

  private frame(): void {
    const dt = Math.min(0.25, this.app.ticker.deltaMS / 1000);
    this.time += dt;
    // Simulate in steps no longer than SIM_STEP game seconds, so 10x stays accurate.
    let gameDt = this.clock.advance(dt);
    const date = this.clock.date;
    while (gameDt > 0) {
      const step = Math.min(SIM_STEP, gameDt);
      this.pop.update(step, date.timeOfDay, 2);
      gameDt -= step;
    }
    this.stocks.food = this.pop.food.amount < 1e8 ? this.pop.food.amount : this.stocks.food;
    this.stocks.population = this.pop.aliveCount;

    if (date.season !== this.season) {
      this.season = date.season;
      this.terrain.setSeason(this.season);
      this.hud.announceSeason(this.season, this.map.biome.winter >= 0.1);
    }
    this.camera.update(dt);
    this.terrain.update(this.camera.view, 6);
    this.people.update(this.camera.view);

    // The glow layer follows the camera.
    this.glow.position.copyFrom(this.world.position);
    this.glow.scale.copyFrom(this.world.scale);
    this.lighting.update(date.timeOfDay);
    const dark = isDark(date.timeOfDay);
    this.fireLight.visible = dark;
    if (dark) this.fireLight.alpha = 0.55 + Math.sin(this.time * 9) * 0.05 + Math.sin(this.time * 23) * 0.04;

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      this.hud.setDate(date);
      this.hud.setStocks(this.stocks);
      this.refreshPersonCard();
    }
    if (this.fpsEl) {
      this.fpsFrames++;
      this.fpsTime += dt;
      if (this.fpsTime >= 1) {
        this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsTime)} fps · ${this.pop.aliveCount.toLocaleString()} people`;
        this.fpsFrames = 0;
        this.fpsTime = 0;
      }
    }
  }

  private resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.app.renderer.resize(w, h);
    this.camera.resize(w, h);
    this.lighting.resize(w, h);
  };

  private onVisibility = (): void => {
    // Pause when the app goes to the background, so nobody starves while the phone is locked.
    if (document.hidden && this.clock.speed > 0) {
      this.clock.togglePause();
      this.hud.setSpeed(0);
    }
  };

  destroy(): void {
    this.app.ticker.remove(this.tick);
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.hud.destroy();
    this.app.stage.removeChildren();
    this.world.destroy({ children: true, texture: true, textureSource: true });
    this.glow.destroy({ children: true });
    this.lighting.sprite.destroy();
  }
}

let glowTex: Texture | null = null;
function glowTexture(): Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,190,110,0.85)');
  grad.addColorStop(0.35, 'rgba(240,140,60,0.35)');
  grad.addColorStop(1, 'rgba(200,90,30,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTex = Texture.from(c);
  return glowTex;
}
