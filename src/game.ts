import { AnimatedSprite, Application, Container, Sprite, Texture } from 'pixi.js';
import { Rng } from './core/rng';
import { Camera } from './render/camera';
import { DayNightOverlay, isDark } from './render/lighting';
import { cartTexture, citizenTexture, fireTextures, tentTexture } from './render/sprites';
import { TILE } from './render/tileArt';
import { TerrainRenderer } from './render/terrainRenderer';
import { DAY_SECONDS, GameClock, Season } from './sim/time';
import { Hud, type Stocks } from './ui/hud';
import type { GameSettings } from './ui/startMenu';
import { BIOMES } from './world/biomes';
import { generateMap, type TileMap } from './world/mapgen';
import { FEATURE_NAMES, GROUND_NAMES, isWalkable } from './world/terrain';

export interface GameHooks {
  onNewGame: () => void;
  onProgress?: (fraction: number, label: string) => void;
}

/** One running settlement: the map, its clock, the camera, and the interface. */
export class Game {
  readonly map: TileMap;
  readonly clock = new GameClock();
  readonly stocks: Stocks;
  private readonly world = new Container();
  private readonly glow = new Container();
  private readonly terrain: TerrainRenderer;
  private readonly camera: Camera;
  private readonly lighting = new DayNightOverlay();
  private readonly hud: Hud;
  private readonly settlers: Sprite[] = [];
  private fireLight!: Sprite;
  private season: Season;
  private hudTimer = 0;
  private time = 0;
  private readonly tick = (): void => this.frame();

  private constructor(
    private readonly app: Application,
    readonly settings: GameSettings,
    uiRoot: HTMLElement,
    hooks: GameHooks,
    map: TileMap,
  ) {
    this.map = map;
    this.stocks = { population: 8, food: 150, wood: 80, stone: 40, coin: 200 };
    this.terrain = new TerrainRenderer(map);
    // Testing aid: ?day=47.5 starts the clock at that day (47 = winter, .5 = noon).
    const startDay = Number(new URLSearchParams(location.search).get('day'));
    if (startDay > 0) this.clock.seconds = startDay * DAY_SECONDS;
    this.season = this.clock.date.season;
    this.terrain.setSeason(this.season);

    this.world.addChild(this.terrain.container);
    this.app.stage.addChild(this.world, this.lighting.sprite, this.glow);
    this.buildCamp();

    this.camera = new Camera(this.app.canvas, this.world, {
      worldWidth: this.terrain.pixelWidth,
      worldHeight: this.terrain.pixelHeight,
      maxZoom: 7,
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
    await step(0.45, 'Planting forests…');
    const game = new Game(app, settings, uiRoot, hooks, map);
    // Draw the chunks near the landing first, then the rest, keeping the bar moving.
    const total = game.terrain.pendingChunks;
    while (game.terrain.pendingChunks > 0) {
      game.terrain.update(game.camera.view, 30);
      await step(0.5 + 0.5 * (1 - game.terrain.pendingChunks / total), 'Painting the map…');
    }
    return game;
  }

  private buildCamp(): void {
    const { x, y } = this.map.landing;
    const cx = (x + 0.5) * TILE;
    const cy = (y + 0.5) * TILE;
    const camp = new Container();
    const rng = new Rng(this.map.seed + 1);
    const tent = tentTexture();
    for (const [dx, dy] of [[-22, -18], [14, -20], [-4, 22]]) {
      const t = new Sprite(tent);
      t.anchor.set(0.5, 1);
      t.position.set(cx + dx, cy + dy);
      camp.addChild(t);
    }
    const cart = new Sprite(cartTexture());
    cart.anchor.set(0.5, 1);
    cart.position.set(cx + 30, cy + 6);
    camp.addChild(cart);
    const fire = new AnimatedSprite(fireTextures());
    fire.anchor.set(0.5, 1);
    fire.position.set(cx, cy + 3);
    fire.animationSpeed = 0.12;
    fire.play();
    camp.addChild(fire);
    // Eight settlers of the chosen race gathered around the fire.
    const frames = [citizenTexture(this.settings.race, 0), citizenTexture(this.settings.race, 1)];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const r = rng.range(9, 13);
      const s = new AnimatedSprite(frames);
      s.anchor.set(0.5, 1);
      s.position.set(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.7 + 2));
      s.animationSpeed = rng.range(0.015, 0.03);
      s.gotoAndPlay(rng.int(0, 2));
      this.settlers.push(s);
    }
    this.settlers.sort((a, b) => a.y - b.y);
    for (const s of this.settlers) camp.addChild(s);
    camp.children.sort((a, b) => a.y - b.y);
    this.world.addChild(camp);

    // A warm glow around the fire at night, drawn above the darkness.
    this.fireLight = new Sprite(glowTexture());
    this.fireLight.anchor.set(0.5);
    this.fireLight.position.set(cx, cy);
    this.fireLight.blendMode = 'add';
    this.fireLight.scale.set(1.6);
    this.glow.addChild(this.fireLight);
  }

  private onTap(wx: number, wy: number): void {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    const { width: W, height: H } = this.map;
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) {
      this.hud.showTile(null);
      return;
    }
    const i = ty * W + tx;
    this.hud.showTile({
      x: tx,
      y: ty,
      terrain: GROUND_NAMES[this.map.ground[i]],
      feature: FEATURE_NAMES[this.map.feature[i]],
      fertility: this.map.fertility[i] / 255,
      elevation: this.map.elevation[i] / 255,
      walkable: isWalkable(this.map.ground[i]),
    });
  }

  private frame(): void {
    const dt = Math.min(0.25, this.app.ticker.deltaMS / 1000);
    this.time += dt;
    this.clock.advance(dt);
    const date = this.clock.date;
    if (date.season !== this.season) {
      this.season = date.season;
      this.terrain.setSeason(this.season);
      this.hud.announceSeason(this.season, this.map.biome.winter >= 0.1);
    }
    this.camera.update(dt);
    this.terrain.update(this.camera.view, 6);

    // The glow layer follows the camera.
    this.glow.position.copyFrom(this.world.position);
    this.glow.scale.copyFrom(this.world.scale);
    this.lighting.update(date.timeOfDay);
    const dark = isDark(date.timeOfDay);
    this.fireLight.visible = dark;
    if (dark) this.fireLight.alpha = 0.55 + Math.sin(this.time * 9) * 0.05 + Math.sin(this.time * 23) * 0.04;

    // Settlers eat a little through the day (a placeholder until the simulation arrives).
    this.stocks.food = Math.max(0, this.stocks.food - (dt * this.clock.speed * this.stocks.population) / 600);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      this.hud.setDate(date);
      this.hud.setStocks(this.stocks);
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
