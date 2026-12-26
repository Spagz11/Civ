import { AnimatedSprite, Application, Container, Sprite, Texture } from 'pixi.js';
import { ShadowLayer, type ShadowCaster } from './render/shadows';
import { Rng, hash2 } from './core/rng';
import { Weather } from './render/weather';
import { Camera, type DragHandler, type DragPhase } from './render/camera';
import { ColonyRenderer } from './render/colonyRenderer';
import { type Light, LightEngine, nightness, sunAt } from './render/lighting';
import { RACE_IDS, raceIndex } from './render/peopleArt';
import { PeopleRenderer } from './render/peopleRenderer';
import { AnimalRenderer } from './render/animalRenderer';
import { AnimalState, Animals, SPECIES, SPECIES_COUNT } from './sim/animals';
import { Society } from './sim/society';
import { CrimeState, Order, PUNISH_INFO, TEMPER } from './sim/order';
import { Disease } from './sim/disease';
import { type Band, FOES, FoeKind, FoeMode, Hostiles } from './sim/hostiles';
import { HostileRenderer } from './render/hostileRenderer';
import { fireTextures } from './render/sprites';
import { ART_SCALE, cartTexture, fireRingTexture, tentTexture } from './render/buildingArt';
import { TILE } from './render/tileArt';
import { TerrainRenderer } from './render/terrainRenderer';
import { BATH_FUEL, BATH_FUEL_CAP, CELLAR_CAP, KITCHEN_CAP, STALL_COST, BED_NAMES, BUILDINGS, CRAFTS, CROPS, Colony, MATERIAL_NAMES, RECIPES, roomQuality, isQueueKind, type Rect, type Rotation, SHOP_INPUT_CAP, type Site, type SiteKind, TROUGH_CAP, ZONE_INFO, type ZoneKind, isFarmable, isRoomKind, isStudyKind, isPropKind, isDecorKind, DECOR, isWalledKind, layoutShop, SHELF_CAPACITY, sitePlan, watchCap, zoneCapacity } from './sim/colony';
import { BRANCHES, TECHS, type Tech, techById } from './sim/research';
import { Military, SOLDIERS_PER_RACK, STINT_DAYS, TRAINEES_PER_DUMMY } from './sim/military';
import { FURNISH_NAMES, MACHINE_NAMES, bedsFor, furnishable, qualityWord } from './sim/rooms';
import { CaravanRenderer } from './render/caravanRenderer';
import { Caravans, CaravanState } from './sim/trade';
import { Region } from './world/region';
import { WorldPanel } from './ui/worldPanel';
import { ARMOURS, FEEDS, ITEM_NAMES, Item, TRADE_GOODS, WEAPONS, isFood } from './sim/items';
import { personName } from './sim/names';
import { tileCost } from './sim/pathfinding';
import { ADULT_AGE, Population } from './sim/population';
import { DAY_SECONDS, GameClock, SEASON_NAMES, Season } from './sim/time';
import { Rng as RngClass } from './core/rng';
import { Research } from './sim/research';
import { lockReason, nextTier, openTools, tierOf, TIERS, UNLOCKS } from './sim/unlocks';
import { SAVE_VERSION, SaveCodec, type SaveFile, writeSave } from './core/save';
import { PathFinder } from './sim/pathfinding';
import { type CardSpec, Hud, type JobRow, type OrderInfo, type QueueRow, type Tool } from './ui/hud';
import { toast } from './ui/dom';
import type { GameSettings } from './ui/startMenu';
import { Continent } from './world/continent';
import { generateMap, type TileMap } from './world/mapgen';
import { RACES } from './world/races';
import { FEATURE_NAMES, Feature, GROUND_NAMES, Ground, isRoad, isTree, isWalkable } from './world/terrain';

export interface GameHooks {
  onNewGame: () => void;
  onProgress?: (fraction: number, label: string) => void;
}

const SIM_STEP = 0.5; // longest single simulation step, in game seconds
const ZONE_MAX = 40;
const ROAD_MAX = 60;
/** Real seconds between autosaves. */
const AUTOSAVE_SECONDS = 150;
const STOCKPILE_MAX = 16;
const START_GOODS: Array<[Item, number]> = [
  [Item.Rations, 150],
  [Item.Wood, 80],
  [Item.Stone, 40],
];

type Selection = { kind: 'person' | 'animal' | 'zone' | 'site' | 'building' | 'stockpile' | 'foe' | 'band' | 'army'; id: number } | null;
const THREAT: Record<GameSettings['difficulty'], number> = { easy: 0.6, normal: 1, hard: 1.5 };

/** One running settlement: the map, its people, its clock, the camera, and the interface. */
export class Game {
  readonly map: TileMap;
  readonly clock = new GameClock();
  readonly colony: Colony;
  readonly pop: Population;
  readonly animals: Animals;
  readonly society: Society;
  readonly order: Order;
  private orderOpen = false;
  private researchOpen = false;
  private researchTimer = 0;
  private researchDay = -1;
  private decayAcc = 0;
  private readonly animalArt: AnimalRenderer;
  readonly region: Region;
  readonly caravans: Caravans;
  private readonly caravanArt: CaravanRenderer;
  readonly disease: Disease;
  readonly hostiles: Hostiles;
  private readonly foeArt: HostileRenderer;
  /** Where the last alarming thing happened, for the threat line and toasts. */
  private lastAlert: { x: number; y: number } | null = null;
  private worldPanel: WorldPanel | null = null;
  private worldTimer = 0;
  private wasMerry = false;
  private lastPenNews = -999;
  private readonly world = new Container();
  private readonly terrain: TerrainRenderer;
  private readonly people: PeopleRenderer;
  private readonly colonyArt: ColonyRenderer;
  private readonly camera: Camera;
  private readonly lighting: LightEngine;
  private readonly shadows: ShadowLayer;
  private readonly props: ShadowCaster[] = [];
  private readonly hud: Hud;
  private readonly uiRoot: HTMLElement;
  private fireGlow!: Sprite;
  /** The settlers' first camp: 0 standing, 1 tents struck (the fire still burns), 2 gone. */
  private campStage = 0;
  private readonly campParts: { tents: Sprite[]; cart: Sprite | null; fire: Container[]; light: Light | null; casters: ShadowCaster[] } = { tents: [], cart: null, fire: [], light: null, casters: [] };
  private season: Season;
  private readonly weather = new Weather();
  private leafDay = -1;
  private hudTimer = 0;
  private mapTimer = 0;
  private terrainSampleTimer = 0;
  private time = 0;
  private lastFullWarning = -999;
  private selection: Selection = null;
  /** Editing a selected planned building: which of its parts taps change. */
  private editMode: 'doors' | 'machines' | 'shelves' | null = null;
  /** The finished market whose stalls taps add or remove, or -1. */
  private stallEdit = -1;
  /** Whether the goods picker sets a stall to sell (0) or buy (1). */
  private pickMode: 0 | 1 = 0;
  private jobsOpen = false;
  readonly military!: Military;
  // Placing
  private tool: Tool | null = null;
  private dragFrom: { x: number; y: number } | null = null;
  private pending: Rect | null = null;
  private placeRot: Rotation = 0;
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
    saved: SaveFile | null,
    readonly continent: Continent,
  ) {
    this.map = map;
    this.uiRoot = uiRoot;
    this.terrain = new TerrainRenderer(map);
    // Testing aids: ?day=47.5 starts on that day; ?stress=3000 adds that many extra people.
    const params = new URLSearchParams(location.search);
    const startDay = Number(params.get('day'));
    if (startDay > 0) this.clock.seconds = startDay * DAY_SECONDS;
    const stress = Math.min(10000, Math.max(0, Number(params.get('stress')) || 0));
    this.season = this.clock.date.season;
    this.terrain.setSeason(this.season, this.clock.date.dayOfYear);
    this.leafDay = this.clock.date.totalDays;

    this.colony = new Colony(map);
    this.colony.threat = THREAT[settings.difficulty] ?? 1;
    this.syncColonyDate();
    this.pop = new Population(map, this.colony, 8 + stress + 6000, {
      onDeath: (id, cause, left) => {
        const name = personName(this.pop.raceId(id), this.pop.seed[id]);
        this.order?.noteDeath(left);
        const noYard = !left && !this.colony.buildings.some((q) => q.kind === 'grave') && !this.colony.sites.some((q) => q.kind === 'grave');
        toast(this.uiRoot, `${name} the ${RACES[this.pop.raceId(id)].name} has ${cause}.${noYard ? ' Build a graveyard (City ▸ Graveyard) to bury the dead.' : ''}`, true, noYard ? 5500 : 4000);
        if (this.selection?.kind === 'person' && this.selection.id === id) this.select(null);
      },
      onLandChanged: (t) => this.terrain.invalidateTile(t % map.width, Math.floor(t / map.width)),
      onStorageFull: (it) => {
        if (this.time - this.lastFullWarning < 90) return;
        this.lastFullWarning = this.time;
        toast(this.uiRoot, `No room to store ${ITEM_NAMES[it].toLowerCase()}. Mark a bigger stockpile.`, true, 4000);
      },
      onUpgraded: (s) => {
        const b = this.colony.buildingById(s.upgrade!.building);
        if (b && s.upgrade!.material !== undefined) toast(this.uiRoot, `The ${BUILDINGS[b.kind].name.toLowerCase()} now has ${MATERIAL_NAMES[b.material].toLowerCase()} walls.`, true, 3500);
        this.refreshCard();
      },
      onBuilt: (s) => {
        const b = this.colony.buildingById(s.id);
        if (s.kind === 'house') {
          if (this.campStage > 0) toast(this.uiRoot, `A house is finished, with ${b?.beds.length ?? 0} beds.`, true, 3500);
          setTimeout(() => this.checkCamp(), 0);
        }
        else if (b?.pen) toast(this.uiRoot, `The pen is finished. Its herder will go out and catch wild ${SPECIES[b.pen.species].plural.toLowerCase()}.`, true, 4500);
        else if (s.kind === 'trade') toast(this.uiRoot, 'The trading post is open. Word will spread, and caravans will come. Set what to buy and sell under World ▸ Trade.', true, 5500);
        else if (s.kind === 'watch') toast(this.uiRoot, 'The watch house is manned. Its guards patrol the streets and catch criminals. Add guards in Jobs.', true, 5000);
        else if (s.kind === 'library') toast(this.uiRoot, `The library is finished, with ${b?.shop?.stations.length ?? 0} desks. Its scholar makes knowledge: choose what to research under Research.`, true, 5000);
        else if (s.kind === 'lab') toast(this.uiRoot, 'The laboratory is finished. Its natural philosopher researches twice as fast as a scholar.', true, 4500);
        else if (s.kind === 'store') toast(this.uiRoot, `The warehouse is finished, with ${b?.plan?.shelves.length ?? 0} shelves. A hauler keeps it stocked: food on shelves keeps three times as long.`, true, 4000);
        else if (s.kind === 'barracks') toast(this.uiRoot, `The barracks is finished, with room for ${(b?.shop?.stations.length ?? 1) * SOLDIERS_PER_RACK} soldiers. Set how many under Army.`, true, 5000);
        else if (s.kind === 'training') toast(this.uiRoot, 'The training grounds are ready. Soldiers drill here, and reservists come in turns.', true, 4500);
        else if (s.kind === 'market') toast(this.uiRoot, `The market is open with ${b?.stalls.length ?? 0} stalls. Tap it and choose what each stall sells or buys.`, true, 5000);
        else if (s.kind === 'grave') toast(this.uiRoot, `The graveyard is ready, with ${b?.graves?.length ?? 0} plots. Laborers will lay the dead to rest.`, true, 4500);
        else if (s.kind === 'hospital') toast(this.uiRoot, `The hospital is open, with ${b?.shop?.stations.length ?? 0} beds. Its physician tends the sick and wounded.`, true, 4500);
        else if (s.kind === 'eatery') toast(this.uiRoot, `The eatery is open, with ${b?.shop?.stations.length ?? 0} tables. Its cook fetches food and cooks hot meals.`, true, 4500);
        else if (s.kind === 'tavern') toast(this.uiRoot, `The tavern is open, with ${b?.shop?.stations.length ?? 0} tables. Its keeper fetches ale; people drop in in the evening.`, true, 4500);
        else if (s.kind === 'bath') toast(this.uiRoot, `The bathhouse is open, with ${b?.shop?.stations.length ?? 0} tubs. Its attendant fetches firewood to heat the water.`, true, 4500);
        else if (s.kind === 'jail') toast(this.uiRoot, `The jail is finished, with ${b?.shop?.stations.length ?? 0} cells.`, true, 4000);
        else if (b?.shop && b.shop.recipe === -2) toast(this.uiRoot, `The ${BUILDINGS[s.kind].name.toLowerCase()} is finished. Tap it and use + to queue up what to make.`, true, 5000);
        else if (b?.shop) toast(this.uiRoot, `The ${BUILDINGS[s.kind].name.toLowerCase()} is finished. Its worker will start ${RECIPES[b.shop.recipe].verb.toLowerCase()}.`, true, 4500);
        this.pop.assignJobs();
      },
    });
    this.animals = new Animals(map, this.colony, 4000, {
      onPenNews: (_b, text, bad) => {
        if (bad && this.time - this.lastPenNews < 60) return;
        if (bad) this.lastPenNews = this.time;
        toast(this.uiRoot, text, bad, 4000);
      },
    });
    this.pop.animals = this.animals;
    this.animals.spawnWildHerds();
    this.society = new Society(map, this.pop, () => this.colony.foodTotal(), raceIndex(settings.race), {
      onImmigrants: (_ids, text) => toast(this.uiRoot, text, true, 4500),
    });
    this.order = new Order(map, this.colony, this.pop, raceIndex(settings.race), { onNews: (t, bad, x, y) => this.alert(t, bad, x, y) });
    this.military = new Military(this.colony, this.pop);
    this.pop.military = this.military;
    this.society.appeal = () => this.order.average;
    this.people = new PeopleRenderer(this.pop);
    this.animalArt = new AnimalRenderer(this.animals, this.people.container);
    this.region = new Region(continent, settings.site, settings.race);
    this.caravans = new Caravans(map, this.colony, this.pop.finder, this.region, raceIndex, () => this.traderSkill(), {
      onNews: (text, bad) => toast(this.uiRoot, text, true, bad ? 5000 : 4500),
    });
    this.caravanArt = new CaravanRenderer(this.caravans, this.people.container, this.people.atlas);
    this.disease = new Disease(map, this.pop, this.colony, { onNews: (t, bad, x, y) => this.alert(t, bad, x, y) });
    this.hostiles = new Hostiles(map, this.colony, this.pop, this.animals, this.pop.finder, {
      onNews: (t, bad, x, y) => this.alert(t, bad, x, y),
      onDemand: (b) => this.select({ kind: 'band', id: b.id }),
    });
    this.hostiles.raids = settings.raids;
    this.foeArt = new HostileRenderer(this.hostiles, this.people.container, this.animalArt.atlas, this.people.atlas);
    this.lighting = new LightEngine(app.renderer);
    this.colonyArt = new ColonyRenderer(this.colony, this.lighting);
    this.colonyArt.carried = (k) => k >= 0 && this.pop.bodyHeld[k] !== 0;
    this.shadows = new ShadowLayer(map, this.terrain, app.renderer);

    // Ground, then moving shadows, then walls and people above them; darkness over everything.
    this.world.addChild(this.terrain.container, this.colonyArt.ground, this.shadows.container, this.colonyArt.wallLayer);
    const camp = this.buildCamp();
    this.world.addChild(this.people.container, camp, this.colonyArt.overlay);
    this.app.stage.addChild(this.world, this.weather.container, this.lighting.sprite, this.lighting.glow);
    this.rollWeather(this.clock.date.totalDays, this.clock.date.season);
    this.makeStarterStockpile();
    this.ensureWater();
    this.spawnFirstPeople();
    if (stress) this.spawnStressCrowd(stress);
    // A saved game: everything above is replaced by what was saved.
    if (saved) this.loadState(saved.state as Record<string, Record<string, unknown>>);
    else if (!stress) {
      setTimeout(() => toast(this.uiRoot, 'Your settlers have pitched camp. First, build a house (City ▸ House) so they have beds, and mark out farms and logging (Zones). A red dot marks what the town needs; more buildings unlock as it grows and through research.', true, 9000), 1200);
    }

    this.camera = new Camera(this.app.canvas, this.world, {
      worldWidth: this.terrain.pixelWidth,
      worldHeight: this.terrain.pixelHeight,
      maxZoom: 8,
      onTap: (wx, wy) => this.onTap(wx, wy),
    });
    this.camera.grab = (wx, wy) => this.grabHandle(wx, wy);
    this.hud = new Hud(uiRoot, map.width, map.height, {
      onSpeed: (s) => {
        this.clock.setSpeed(s);
        this.hud.setSpeed(s);
      },
      onNewGame: () => {
        // Keep what was built: save before leaving for the start menu.
        void this.save().then(() => hooks.onNewGame());
      },
      onSave: () => void this.save(true),
      onTool: (t) => this.setTool(t),
      onJobs: (open) => {
        this.jobsOpen = open;
        if (open) {
          this.setTool(null);
          if (this.orderOpen) {
            this.orderOpen = false;
            this.refreshOrder();
          }
          if (this.researchOpen) {
            this.researchOpen = false;
            this.refreshResearch();
          }
        }
        this.refreshJobs();
      },
      onJump: (tx, ty) => this.camera.centerOn(tx * TILE, ty * TILE),
      onWorld: () => this.toggleWorld(),
      onArms: () => this.toggleArms(),
      onArmy: () => this.select(this.selection?.kind === 'army' ? null : { kind: 'army', id: 0 }),
      onThreat: () => this.showThreat(),
      onOrder: (open) => {
        this.orderOpen = open;
        if (open) {
          this.setTool(null);
          if (this.researchOpen) {
            this.researchOpen = false;
            this.refreshResearch();
          }
          if (this.jobsOpen) {
            this.jobsOpen = false;
            this.refreshJobs();
          }
        }
        this.refreshOrder();
      },
      onResearch: (open) => this.setResearchOpen(open),
    });
    this.hud.setSpeed(this.clock.speed);
    this.colony.research.onDone = (t) => this.researchDone(t);
    if (stress) {
      this.fpsEl = document.createElement('div');
      this.fpsEl.className = 'chip';
      Object.assign(this.fpsEl.style, { position: 'fixed', top: '72px', left: '8px', pointerEvents: 'none' });
      this.hud.root.append(this.fpsEl);
    }
    this.resize();
    this.camera.centerOn((map.landing.x + 0.5) * TILE, (map.landing.y + 0.5) * TILE, 3);
    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onPageHide);
    this.app.ticker.add(this.tick);
  }

  /** Generates the world in steps so a progress bar can show between them. */
  static async create(app: Application, settings: GameSettings, uiRoot: HTMLElement, hooks: GameHooks, saved: SaveFile | null = null): Promise<Game> {
    const step = async (f: number, label: string): Promise<void> => {
      hooks.onProgress?.(f, label);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    };
    await step(0.05, 'Shaping the land…');
    // The world, then the land at the chosen spot, shaped by what is around it.
    const continent = new Continent(settings.seed, settings.worldGen ?? 1);
    const { x, y } = settings.site;
    const map = generateMap(continent.siteSeed(x, y), continent.siteBiome(x, y));
    if (saved) {
      // The land as it was left: felled trees, fields, roads.
      const land = (saved.state as { land?: { f: { ground: Uint8Array; feature: Uint8Array } } }).land?.f;
      if (land?.ground?.length === map.ground.length) map.ground.set(land.ground);
      if (land?.feature?.length === map.feature.length) map.feature.set(land.feature);
    }
    await step(0.3, saved ? 'Loading your settlement…' : 'Growing forests…');
    const game = new Game(app, settings, uiRoot, hooks, map, saved, continent);
    // Draw the chunks near the landing first, then the rest, keeping the bar moving.
    const total = game.terrain.pendingChunks;
    while (game.terrain.pendingChunks > 0) {
      game.terrain.update(game.camera.view, 40);
      await step(0.35 + 0.65 * (1 - game.terrain.pendingChunks / total), 'Painting the land…');
    }
    game.hud.minimap.setTerrain((out) => game.terrain.sampleTiles(out));
    return game;
  }

  private get campCenter(): { x: number; y: number } {
    return { x: this.map.landing.x + 0.5, y: this.map.landing.y + 0.5 };
  }

  private syncColonyDate(): void {
    const d = this.clock.date;
    this.colony.season = d.season;
    this.colony.today = d.totalDays;
  }

  private buildCamp(): Container {
    const { x: cx, y: cy } = this.campCenter;
    const px = cx * TILE;
    const py = cy * TILE;
    const camp = new Container();
    const tents = [tentTexture(1), tentTexture(2)];
    for (const [k, [dx, dy]] of [[-22, -18], [14, -20], [-4, 24]].entries()) {
      const t = new Sprite(tents[k % 2]);
      t.anchor.set(0.5, 0.75);
      t.scale.set(1 / ART_SCALE);
      t.position.set(px + dx, py + dy);
      camp.addChild(t);
      this.campParts.tents.push(t);
      const sc = { x: px + dx, y: py + dy - 5, height: 0.75, radius: 6 };
      this.campParts.casters.push(sc);
      this.props.push(sc);
    }
    const ring = new Sprite(fireRingTexture());
    ring.anchor.set(0.5, 0.6);
    ring.scale.set(1 / ART_SCALE);
    ring.position.set(px, py + 1);
    camp.addChild(ring);
    const cart = new Sprite(cartTexture());
    cart.anchor.set(0.5, 0.8);
    cart.scale.set(1 / ART_SCALE);
    cart.position.set(px + 34, py + 8);
    camp.addChild(cart);
    this.campParts.cart = cart;
    const cc = { x: px + 34, y: py + 3, height: 0.45, radius: 6 };
    this.campParts.casters.push(cc);
    this.props.push(cc);
    const fire = new AnimatedSprite(fireTextures());
    fire.anchor.set(0.5, 1);
    fire.position.set(px, py + 3);
    fire.animationSpeed = 0.12;
    fire.play();
    camp.addChild(fire);
    this.campParts.fire.push(ring, fire);

    // The fire lights the camp at night, and glows a little above the darkness.
    this.campParts.light = this.lighting.add({ x: px, y: py - 2, radius: 8 * TILE, color: 0xffa860, intensity: 1, flicker: 1, seed: 3 });
    this.fireGlow = new Sprite(glowTexture());
    this.fireGlow.anchor.set(0.5);
    this.fireGlow.position.set(px, py - 2);
    this.fireGlow.blendMode = 'add';
    this.fireGlow.scale.set(0.45);
    this.lighting.glow.addChild(this.fireGlow);
    return camp;
  }

  /**
   * Packs up the first camp as the town takes root: the tents and cart go once the first house
   * stands (the cart is broken up for timber), and the fire is left to burn out once nobody sleeps
   * rough. Quiet when replaying a saved game.
   */
  private advanceCamp(to: 1 | 2, quiet = false): void {
    if (this.campStage >= to) return;
    const L = this.map.landing;
    const W = this.map.width;
    const cp = this.campParts;
    for (const t of cp.tents) t.destroy();
    cp.tents = [];
    cp.cart?.destroy();
    cp.cart = null;
    for (const sc of cp.casters) this.props.splice(this.props.indexOf(sc), 1);
    cp.casters = [];
    if (to === 2) {
      for (const f of cp.fire) f.destroy();
      cp.fire = [];
      if (cp.light) this.lighting.remove(cp.light);
      cp.light = null;
      this.fireGlow.visible = false;
    }
    if (!quiet) {
      // Free the ground the camp held (the fire's own tile until it is out).
      for (let y = L.y - 2; y <= L.y + 2; y++) {
        for (let x = L.x - 2; x <= L.x + 3; x++) {
          if (x < 0 || y < 0 || x >= W || y >= this.map.height) continue;
          if (to === 1 && Math.abs(x - L.x) <= 0 && Math.abs(y - L.y) <= 0) continue;
          this.colony.blocked[y * W + x] = 0;
        }
      }
      if (this.campStage === 0) {
        this.colony.drop(L.y * W + L.x + 1, Item.Wood, 10);
        toast(this.uiRoot, to === 2 ? 'Everyone has a bed now: the settlers strike their tents, break up the cart for timber (+10 wood) and let the camp fire burn out.' : 'With a roof over their heads, the settlers strike their tents and break up the cart for timber (+10 wood). Those still without a bed sleep by the camp fire.', true, 5500);
      } else toast(this.uiRoot, 'Everyone has a bed now: the old camp fire is left to burn out.', false, 4000);
      this.colony.version++;
    }
    this.campStage = to;
  }

  /** Moves the camp along once houses go up and beds are filled. */
  private checkCamp(): void {
    if (this.campStage >= 2 || !this.colony.buildings.some((b) => b.kind === 'house')) return;
    const p = this.pop;
    let rough = 0;
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.house[i] < 0) rough++;
    this.advanceCamp(rough ? 1 : 2);
  }

  /** The cart's supplies go into a small stockpile beside the camp. */
  private makeStarterStockpile(): void {
    const { landing } = this.map;
    const W = this.map.width;
    // The tents, fire and cart take up the middle of the camp.
    for (let y = landing.y - 2; y <= landing.y + 2; y++) {
      for (let x = landing.x - 2; x <= landing.x + 3; x++) if (x >= 0 && y >= 0 && x < W && y < this.map.height) this.colony.blocked[y * W + x] = 1;
    }
    const sizes: Array<[number, number]> = [[5, 4], [4, 4], [4, 3], [3, 3], [3, 2]];
    let placed: Rect | null = null;
    for (const [w, h] of sizes) {
      for (let r = 2; r < 14 && !placed; r++) {
        for (let k = 0; k < 16 && !placed; k++) {
          const a = (k / 16) * Math.PI * 2;
          const rect = { x: Math.round(landing.x + Math.cos(a) * r - w / 2), y: Math.round(landing.y + Math.sin(a) * r - h / 2), w, h };
          // Keep clear of the tents and fire.
          if (Math.abs(rect.x + w / 2 - landing.x) < 3 + w / 2 && Math.abs(rect.y + h / 2 - landing.y) < 3 + h / 2) continue;
          if (this.colony.checkArea(rect, 'stockpile')) continue;
          let ok = true;
          for (let y = rect.y; y < rect.y + h && ok; y++) for (let x = rect.x; x < rect.x + w && ok; x++) ok = !this.map.feature[y * W + x] && this.pop.finder.walkable(y * W + x);
          if (ok) placed = rect;
        }
      }
      if (placed) break;
    }
    if (!placed) placed = { x: landing.x + 2, y: landing.y - 1, w: 3, h: 3 };
    this.colony.addStockpile(placed);
    // Clear anything growing there, so the goods have room.
    for (let y = placed.y; y < placed.y + placed.h; y++) {
      for (let x = placed.x; x < placed.x + placed.w; x++) {
        const i = y * W + x;
        this.map.feature[i] = Feature.None;
        this.pop.finder.cost[i] = tileCost(this.map.ground[i], Feature.None);
      }
    }
    // Supplies for the band: the cart holds more food for a bigger one.
    const band = this.settlers();
    for (const [it, n0] of START_GOODS) {
      const n = it === Item.Rations ? Math.round((n0 * band) / 8) : Math.round(n0 * (0.75 + band / 32));
      let left = n;
      while (left > 0) {
        const t = this.colony.findStorage(placed.x, placed.y, it);
        if (t < 0) {
          this.colony.drop(placed.y * W + placed.x, it, left);
          break;
        }
        left -= this.colony.store(t, it, left);
      }
    }
  }

  /** Settlers never start far from water: with no river or lake near, they dig a well by the camp. */
  private ensureWater(): void {
    const L = this.map.landing;
    const w = this.colony.findWater(L.x + 0.5, L.y + 0.5);
    if (w && Math.hypot((w.tile % this.map.width) - L.x, Math.floor(w.tile / this.map.width) - L.y) < 40) return;
    for (let r = 4; r < 12; r++) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const rect = { x: Math.round(L.x + Math.cos(a) * r), y: Math.round(L.y + Math.sin(a) * r), w: 1, h: 1 };
        if (this.colony.checkArea(rect, 'building')) continue;
        const i = rect.y * this.map.width + rect.x;
        if (this.map.feature[i] || !this.pop.finder.walkable(i)) continue;
        const s = this.colony.addSite('well', rect);
        s.delivered = { ...s.need };
        s.work = s.workNeeded;
        this.pop.completeSite(s);
        return;
      }
    }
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
      const i = ty * W + tx;
      if (!this.pop.finder.walkable(i) || this.colony.stockpileAt[i] >= 0) continue;
      spots.push({ x, y });
    }
    return spots;
  }

  /** How many people found the town. */
  private settlers(): number {
    return Math.max(8, Math.min(15, this.settings.settlers || 8));
  }

  private spawnFirstPeople(): void {
    const race = raceIndex(this.settings.race);
    const n = this.settlers();
    const spots = this.bedSpots(n);
    const rng = new Rng(this.map.seed + 1);
    const { x: cx, y: cy } = this.campCenter;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const bed = spots[k % spots.length];
      this.pop.spawn(race, cx + Math.cos(a) * 1.3, cy + Math.sin(a) * 1.0, { bedX: bed.x, bedY: bed.y, roam: 8 });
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
    this.pop.freeFood = true;
  }

  // ---------- placing zones and buildings ----------

  private setTool(t: Tool | null): void {
    const lock = t ? lockReason(this.colony, t) : null;
    if (lock) {
      // The menus hide locked tools; this only catches a stale button.
      toast(this.uiRoot, `Not yet: ${lock.toLowerCase()}.`);
      t = null;
    }
    this.tool = t;
    this.pending = null;
    this.dragFrom = null;
    this.colonyArt.showPreview(null, false, 'zone');
    this.camera.dragTool = t ? (phase, wx, wy) => this.onDrag(phase, wx, wy) : null;
    this.hud.setTool(t);
    if (t) {
      this.select(null);
      if (this.jobsOpen) {
        this.jobsOpen = false;
        this.hud.showJobs(null);
      }
      if (this.researchOpen) {
        this.researchOpen = false;
        this.hud.showResearch(null);
      }
      this.updatePlaceBar();
    } else this.hud.setPlacing(null);
  }

  private onDrag(phase: DragPhase, wx: number, wy: number): void {
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    if (phase === 'start') {
      this.dragFrom = { x: tx, y: ty };
    } else if (phase === 'cancel') {
      this.dragFrom = null;
      if (!this.pending) this.colonyArt.showPreview(null, false, 'zone');
      else this.showPending();
      return;
    }
    if (!this.dragFrom) return;
    if (this.tool && isPropKind(this.tool)) {
      // Torches, wells and decorations are a single tile: follow the finger.
      this.pending = { x: tx, y: ty, w: 1, h: 1 };
    } else if (this.tool === 'road' || this.tool === 'paved') {
      // A road runs in a straight line from where the finger started; a wide drag paves a square.
      const dx = tx - this.dragFrom.x;
      const dy = ty - this.dragFrom.y;
      const wide = Math.abs(dx) >= 2 && Math.abs(dy) >= 2 && Math.min(Math.abs(dx), Math.abs(dy)) * 2 > Math.max(Math.abs(dx), Math.abs(dy));
      let w = Math.min(ROAD_MAX, Math.abs(dx) + 1);
      let h = Math.min(ROAD_MAX, Math.abs(dy) + 1);
      if (!wide) {
        if (w >= h) h = 1;
        else w = 1;
      } else {
        w = Math.min(w, 12);
        h = Math.min(h, 12);
      }
      this.pending = { x: dx >= 0 ? this.dragFrom.x : this.dragFrom.x - w + 1, y: dy >= 0 ? this.dragFrom.y : this.dragFrom.y - h + 1, w, h };
    } else {
      let w = Math.abs(tx - this.dragFrom.x) + 1;
      let h = Math.abs(ty - this.dragFrom.y) + 1;
      const max = isRoomKind(this.tool!) ? BUILDINGS[this.tool as SiteKind].maxW : this.tool === 'stockpile' ? STOCKPILE_MAX : ZONE_MAX;
      w = Math.min(w, max);
      h = Math.min(h, max);
      const x = tx >= this.dragFrom.x ? this.dragFrom.x : this.dragFrom.x - w + 1;
      const y = ty >= this.dragFrom.y ? this.dragFrom.y : this.dragFrom.y - h + 1;
      this.pending = { x, y, w, h };
    }
    if (phase === 'end') this.dragFrom = null;
    this.showPending();
  }

  private showPending(): void {
    const r = this.pending;
    const t = this.tool;
    const kind = t === 'pen' ? 'pen' : t && (isRoomKind(t) || isPropKind(t)) ? 'house' : t === 'stockpile' ? 'stockpile' : t === 'remove' ? 'remove' : 'zone';
    const color = t && t in ZONE_INFO ? ZONE_INFO[t as ZoneKind].color : 0xffffff;
    this.colonyArt.showPreview(r, !this.placementProblem(), kind, color, this.placeRot);
    this.updatePlaceBar();
  }

  /** Why the pending area can't be placed, or null. */
  private placementProblem(): string | null {
    const r = this.pending;
    if (!r || !this.tool) return 'Drag on the map';
    if (this.tool === 'remove') return this.thingsIn(r).length || this.roadsIn(r) ? null : 'Nothing here to remove';
    if (isRoomKind(this.tool)) {
      const spec = BUILDINGS[this.tool as SiteKind];
      if (r.w < spec.minW || r.h < spec.minH) return `At least ${spec.minW}×${spec.minH}`;
      return this.colony.checkArea(r, 'building', this.placeRot);
    }
    if (isPropKind(this.tool)) return this.colony.checkArea(r, 'building');
    if (this.tool === 'road' || this.tool === 'paved') return this.roadTiles(r) ? null : 'Roads go on open land, not water, rock or buildings';
    if (this.tool === 'stockpile') return this.colony.checkArea(r, 'stockpile');
    if (r.w * r.h < 4) return 'Too small';
    const why = this.colony.checkArea(r, 'zone');
    if (why) return why;
    if (this.tool === 'farm' && this.countResources(r, 'farm') < r.w * r.h * 0.5) return 'Needs open, fertile soil';
    if (this.tool === 'fishing' && this.countResources(r, 'fishing') === 0) return 'Needs a shore to fish from';
    return null;
  }

  private updatePlaceBar(): void {
    const t = this.tool;
    if (!t) return;
    const r = this.pending;
    const problem = this.placementProblem();
    const titles: Record<Tool, string> = {
      house: 'House',
      pen: 'Animal pen',
      trade: 'Trading post',
      brewery: 'Brewery',
      weaver: "Weaver's hall",
      watch: 'Watch house',
      jail: 'Jail',
      store: 'Warehouse',
      library: 'Library',
      lab: 'Laboratory',
      barracks: 'Barracks',
      training: 'Training grounds',
      bath: 'Bathhouse',
      market: 'Market',
      eatery: 'Eatery',
      tavern: 'Tavern',
      hospital: 'Hospital',
      grave: 'Graveyard',
      carpenter: "Carpenter's workshop",
      tannery: 'Tannery',
      smithy: 'Smithy',
      kiln: 'Brick kiln',
      torch: 'Torch',
      well: 'Well',
      flowers: 'Flower bed',
      statue: 'Statue',
      fountain: 'Fountain',
      road: 'Dirt road',
      paved: 'Stone road',
      stockpile: 'Stockpile',
      farm: 'Farm',
      logging: 'Logging camp',
      gathering: 'Foraging grounds',
      quarry: 'Quarry',
      fishing: 'Fishing spot',
      remove: 'Remove',
    };
    const hints: Record<Tool, string> = {
      house: 'Drag out a room, 3×3 to 7×7. ⟳ turns the door.',
      pen: 'Drag out a fenced pen, 3×3 to 12×12. ⟳ turns the gate. Herders catch wild animals for it.',
      trade: 'Drag out a trading post, 3×3 to 6×6. Caravans from other towns come to it.',
      brewery: 'Drag out a brewery, 3×3 to 7×7. Brewers turn grain into ale.',
      weaver: "Drag out a weaver's hall, 3×3 to 7×7. Weavers turn wool into cloth.",
      watch: 'Drag out a watch house, 3×3 to 6×6. Its guards patrol and catch criminals.',
      jail: 'Drag out a jail, 3×3 to 8×8. Caught criminals serve their time in its cells.',
      store: 'Drag out a warehouse, 3×3 to 10×10. Tap it before building to place its shelves; they hold twice what open ground does, and goods keep longer indoors.',
      library: 'Drag out a library, 3×3 to 8×8. Scholars at its desks make knowledge for research.',
      lab: 'Drag out a laboratory, 3×3 to 7×7. Its natural philosophers research twice as fast as scholars.',
      barracks: 'Drag out a barracks, 3×3 to 8×8. Each weapon rack houses three full-time soldiers.',
      training: 'Drag out training grounds, 4×4 to 10×10. Soldiers and reservists drill at its dummies.',
      market: 'Drag out a market square, 4×4 to 14×14. Each stall sells one good to townsfolk and caravans, or buys one from caravans.',
      bath: 'Drag out a bathhouse, 3×3 to 8×8. People bathe in its tubs; its attendants keep the water hot with firewood.',
      eatery: 'Drag out an eatery, 3×3 to 10×10. Its cooks turn a mix of foods into hot meals: 2 raw make 3 meals, and people like the variety.',
      hospital: 'Drag out a hospital, 3×3 to 10×10. Its physicians tend the sick and wounded in its beds: they mend faster and fewer die.',
      grave: 'Drag out a graveyard, 3×3 to 12×12. Laborers carry the dead to its plots; the unburied dead weigh on everyone.',
      tavern: 'Drag out a tavern, 3×3 to 10×10. Its keepers serve ale at the tables, and people come for an evening drink after work.',
      carpenter: "Drag out a carpenter's workshop, 3×3 to 7×7. Carpenters make wooden weapons and beds you queue up.",
      tannery: 'Drag out a tannery, 3×3 to 7×7. Tanners make leather from hides, and leather armour.',
      smithy: 'Drag out a smithy, 3×3 to 7×7. Smiths smelt iron ore and forge iron weapons and armour.',
      kiln: 'Drag out a brick kiln, 3×3 to 7×7. Brickmakers fire clay into bricks.',
      torch: 'Tap where the torch should stand. It lights the night, and thieves and brawlers keep away from lit streets.',
      well: 'Tap where the well should go. People drink from it instead of walking to the river.',
      flowers: 'Tap to plant a flower bed. Homes nearby feel more pleasant; people can walk over it.',
      statue: 'Tap where a statue should stand. It brightens the street for homes all around.',
      fountain: 'Tap where a fountain should go. The finest street ornament, and people drink from it like a well.',
      road: 'Drag a line for a road, or a wide drag for a square. Free; builders lay it. Walking on it is 25% faster.',
      paved: 'Drag a line for a paved road, or a square. 1 stone a tile. Walking on it is 50% faster.',
      stockpile: 'Drag out an area for storing goods.',
      farm: 'Drag over open, fertile land. Sow in spring, harvest by autumn.',
      logging: 'Drag over forest. Workers fell the trees inside.',
      gathering: 'Drag over berry bushes and fruit trees.',
      quarry: 'Drag over boulders, stone outcrops, iron ore or bare clay soil.',
      fishing: 'Drag over a stretch of shore and water.',
      remove: 'Drag over zones, stockpiles or building sites.',
    };
    const needed = this.needs.get(t);
    let detail = needed ? `Needed now: ${needed}. ${hints[t]}` : hints[t];
    if (r) {
      const size = `${r.w}×${r.h}`;
      if (t === 'house') {
        const cost = Object.entries(BUILDINGS.house.costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        detail = `${size} · ${bedsFor(r, 0)} beds · ${cost.join(', ')}`;
      } else if (t === 'store') {
        const cost = Object.entries(BUILDINGS.store.costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const shelves = layoutShop('store', r, this.placeRot).shelves.length;
        detail = `${size} · ${shelves} shelves, holds ${shelves * SHELF_CAPACITY} · ${cost.join(', ')}`;
      } else if (t === 'pen') {
        const sp = SPECIES[this.nearestSpecies(r)];
        detail = `${size} · room for ${Math.max(2, Math.floor((r.w * r.h) / sp.space))} ${sp.plural.toLowerCase()} · ${Math.ceil(BUILDINGS.pen.costPerTile[Item.Wood]! * r.w * r.h)} wood`;
      } else if (t === 'watch' || t === 'jail') {
        const cost = Object.entries(BUILDINGS[t].costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const cells = layoutShop(t, r, this.placeRot).stations?.length ?? 0;
        detail = `${size} · ${t === 'jail' ? `${cells} cell${cells === 1 ? '' : 's'}` : `up to ${watchCap(r)} guards`} · ${cost.join(', ')}`;
      } else if (t === 'library' || t === 'lab' || t === 'bath' || t === 'market' || t === 'eatery' || t === 'tavern' || t === 'hospital' || t === 'grave') {
        const cost = Object.entries(BUILDINGS[t].costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const desks = layoutShop(t, r, this.placeRot).stations.length;
        detail = `${size} · ${desks} ${desks === 1 ? MACHINE_NAMES[t][0] : MACHINE_NAMES[t][1]} · ${cost.join(', ')}`;
      } else if (t === 'barracks' || t === 'training') {
        const cost = Object.entries(BUILDINGS[t].costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const n = layoutShop(t, r, this.placeRot).stations.length;
        detail = `${size} · ${n} ${MACHINE_NAMES[t][n === 1 ? 0 : 1]}, ${t === 'barracks' ? `${n * SOLDIERS_PER_RACK} soldiers` : `${n * TRAINEES_PER_DUMMY} at once`} · ${cost.join(', ')}`;
      } else if (t === 'trade' || t === 'brewery' || t === 'weaver' || isQueueKind(t)) {
        const cost = Object.entries(BUILDINGS[t].costPerTile).map(([k, v]) => `${Math.ceil((v as number) * r.w * r.h)} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const benches = layoutShop(t, r, this.placeRot).stations?.length ?? 0;
        detail = `${size} · ${t === 'trade' ? 'a counter' : `${benches} ${MACHINE_NAMES[t][benches === 1 ? 0 : 1]}`} · ${cost.join(', ')}`;
      } else if (t === 'torch') detail = 'Needs 1 wood';
      else if (t === 'well') detail = 'Needs 8 stone, 3 wood · clean water all year, even when rivers freeze';
      else if (isDecorKind(t)) {
        const cost = Object.entries(BUILDINGS[t].costPerTile).map(([k, v]) => `${v} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
        const now = this.colony.beautyAt(r.x + 0.5, r.y + 0.5);
        detail = `${cost.join(', ')} · beauty +${DECOR[t].beauty} within ${DECOR[t].range} tiles${now >= 0.5 ? ` (here now: ${now.toFixed(1)})` : ''}`;
      }
      else if (t === 'stockpile') detail = `${size} · holds ${r.w * r.h * 40} goods`;
      else if (t === 'road' || t === 'paved') {
        const n = this.roadTiles(r);
        detail = `${n} tile${n === 1 ? '' : 's'}${t === 'paved' ? ` · ${n} stone (have ${Math.floor(this.colony.totals[Item.Stone])})` : ' · free'}`;
      }
      else if (t === 'remove') detail = `${this.thingsIn(r).length} to remove`;
      else {
        const n = this.countResources(r, t);
        const cap = Math.max(1, Math.min(30, Math.floor((r.w * r.h) / ZONE_INFO[t].maxPerTiles)));
        const what = t === 'logging' ? 'trees' : t === 'gathering' ? 'bushes and fruit trees' : t === 'quarry' ? 'stone, ore and clay spots' : t === 'farm' ? `fields, ${Math.round(this.meanFertility(r) * 100)}% fertile` : 'places to fish';
        detail = `${size} · ${n} ${what} · up to ${cap} workers`;
      }
      if (problem && !this.dragFrom) detail = problem;
    }
    this.hud.setPlacing(
      { title: titles[t], detail, ok: !problem || !r, canConfirm: !!r && !problem, rotate: isRoomKind(t) ? () => this.rotatePlacement() : undefined },
      () => this.confirmPlace(),
      () => this.setTool(null),
    );
  }

  /** The kind of animal with a wild herd closest to an area: a pen's first choice. */
  private nearestSpecies(r: Rect): number {
    const a = this.animals;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < a.count; i++) {
      if (!a.alive[i] || a.state[i] !== AnimalState.Wild) continue;
      const d = (a.x[i] - r.x) ** 2 + (a.y[i] - r.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = a.species[i];
      }
    }
    return best;
  }

  private rotatePlacement(): void {
    this.placeRot = ((this.placeRot + 1) % 4) as Rotation;
    this.showPending();
  }

  private countResources(r: Rect, kind: ZoneKind): number {
    let n = 0;
    const W = this.map.width;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= W || y >= this.map.height) continue;
        const i = y * W + x;
        const f = this.map.feature[i] as Feature;
        if (kind === 'logging' && isTree(f)) n++;
        else if (kind === 'gathering' && (f === Feature.BerryBush || f === Feature.FruitTree)) n++;
        else if (kind === 'quarry' && (f === Feature.Boulder || f === Feature.StoneDeposit || f === Feature.IronDeposit || (!f && this.map.ground[i] === Ground.Clay))) n++;
        else if (kind === 'farm' && isFarmable(this.map.ground[i])) n++;
        else if (kind === 'fishing' && this.colony.isShore(i)) n++;
      }
    }
    return n;
  }

  private meanFertility(r: Rect): number {
    let sum = 0;
    let n = 0;
    const W = this.map.width;
    for (let y = Math.max(0, r.y); y < Math.min(this.map.height, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(W, r.x + r.w); x++) {
        const i = y * W + x;
        if (!isFarmable(this.map.ground[i])) continue;
        sum += this.map.fertility[i] / 255;
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  /** Tiles (one per thing) of zones, stockpiles and sites overlapping an area. */
  /** Tiles in an area a road could be laid on. */
  private roadTiles(r: Rect): number {
    const c = this.colony;
    const W = this.map.width;
    let n = 0;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= this.map.height) continue;
      const i = y * W + x;
      const g = this.map.ground[i];
      if (g === Ground.DeepWater || g === Ground.ShallowWater || g === Ground.Mountain || c.buildingAt[i] >= 0 || c.siteAt[i] >= 0) continue;
      if (this.tool === 'paved' ? g === Ground.Paved : isRoad(g)) continue;
      n++;
    }
    return n;
  }

  /** Planned or laid road tiles in an area. */
  private roadsIn(r: Rect): number {
    const c = this.colony;
    const W = this.map.width;
    let n = 0;
    for (let y = Math.max(0, r.y); y < Math.min(this.map.height, r.y + r.h); y++) for (let x = Math.max(0, r.x); x < Math.min(W, r.x + r.w); x++) {
      const i = y * W + x;
      if (c.roadPlan[i] || (isRoad(this.map.ground[i]) && c.roadUnder[i])) n++;
    }
    return n;
  }

  private thingsIn(r: Rect): number[] {
    const c = this.colony;
    const W = this.map.width;
    const hit = (q: Rect): boolean => q.x < r.x + r.w && q.x + q.w > r.x && q.y < r.y + r.h && q.y + q.h > r.y;
    return [...c.zones, ...c.stockpiles, ...c.sites.filter((q) => !q.upgrade)].filter(hit).map((q) => q.y * W + q.x);
  }

  private confirmPlace(): void {
    const r = this.pending;
    const t = this.tool;
    if (!r || !t || this.placementProblem()) return;
    if (t === 'remove') {
      const names = this.thingsIn(r).map((i) => this.colony.removeAt(i));
      const laid: number[] = [];
      const roads = this.colony.removeRoads(r, laid);
      for (const i of laid) {
        this.pop.finder.cost[i] = tileCost(this.map.ground[i], this.map.feature[i]);
        this.terrain.invalidateTile(i % this.map.width, Math.floor(i / this.map.width));
      }
      if (roads) names.push(`${roads} road tile${roads === 1 ? '' : 's'}`);
      toast(this.uiRoot, `Removed ${names.length === 1 ? names[0] : names.join(', ')}.`);
    } else if (t === 'road' || t === 'paved') {
      const n = this.colony.planRoad(r, t === 'paved' ? 2 : 1);
      if (typeof n === 'string') toast(this.uiRoot, n);
      else toast(this.uiRoot, t === 'paved' ? `${n} tiles of stone road planned: builders lay them, 1 stone each. People walk half again as fast on stone.` : `${n} tiles of road planned: builders lay them. People walk faster on roads and keep to them.`);
    } else if (t === 'house') {
      this.colony.addSite('house', r, this.placeRot);
      toast(this.uiRoot, 'House planned. Tap it to stretch its corners or turn it before building starts.');
    } else if (t === 'pen') {
      const s = this.colony.addSite('pen', r, this.placeRot);
      s.species = this.nearestSpecies(r);
      toast(this.uiRoot, `Pen planned for ${SPECIES[s.species].plural.toLowerCase()}. Tap it to pick another animal.`);
    } else if (t === 'trade' || t === 'brewery' || t === 'weaver' || t === 'watch' || t === 'jail' || t === 'store' || t === 'library' || t === 'lab' || isQueueKind(t) || t === 'barracks' || t === 'training' || t === 'bath' || t === 'market' || t === 'eatery' || t === 'tavern' || t === 'hospital' || t === 'grave') {
      if (t === 'trade' && (this.colony.tradingPost() || this.colony.sites.some((q) => q.kind === 'trade'))) {
        toast(this.uiRoot, 'One trading post is enough: caravans only stop at one.');
        return;
      }
      this.colony.addSite(t, r, this.placeRot);
      toast(this.uiRoot, `${BUILDINGS[t].name} planned. Tap it to stretch its corners or turn it before building starts.`);
    } else if (t === 'torch' || isDecorKind(t)) {
      this.colony.addSite(t, r);
    } else if (t === 'well') {
      this.colony.addSite('well', r);
      toast(this.uiRoot, 'Well planned. People drink from the nearest well or river; wells keep flowing when rivers freeze.');
    } else if (t === 'stockpile') {
      this.colony.addStockpile(r);
    } else {
      const z = this.colony.addZone(t, r);
      this.pop.assignJobs();
      toast(this.uiRoot, `${ZONE_INFO[t].name}: ${z.wanted} workers assigned. Change it in Jobs.`);
    }
    this.pending = null;
    this.colonyArt.showPreview(null, false, 'zone');
    this.updatePlaceBar();
  }

  /** On a selected planned house, pressing a corner handle drags that corner. */
  private grabHandle(wx: number, wy: number): DragHandler | null {
    if (this.selection?.kind !== 'site') return null;
    const s = this.colony.siteById(this.selection.id);
    if (!s || s.work > 0 || !isRoomKind(s.kind)) return null;
    const reach = 26 / this.camera.zoom;
    const corners = this.colonyArt.corners(s);
    let k = -1;
    let best = reach * reach;
    corners.forEach(([x, y], j) => {
      const d = (x - wx) ** 2 + (y - wy) ** 2;
      if (d < best) {
        best = d;
        k = j;
      }
    });
    if (k < 0) return null;
    // The opposite corner stays put; the grabbed one follows the finger.
    const fixX = k === 0 || k === 2 ? s.x + s.w - 1 : s.x;
    const fixY = k === 0 || k === 1 ? s.y + s.h - 1 : s.y;
    let lastProblem: string | null = null;
    return (phase, px, py) => {
      if (phase === 'cancel') return;
      if (phase === 'end') {
        if (lastProblem) toast(this.uiRoot, lastProblem);
        this.refreshCard();
        return;
      }
      const tx = Math.round(px / TILE - (k === 0 || k === 2 ? 0 : 1));
      const ty = Math.round(py / TILE - (k === 0 || k === 1 ? 0 : 1));
      const spec = BUILDINGS[s.kind];
      const w = Math.max(spec.minW, Math.min(spec.maxW, Math.abs(tx - fixX) + 1));
      const h = Math.max(spec.minH, Math.min(spec.maxH, Math.abs(ty - fixY) + 1));
      const x = k === 0 || k === 2 ? fixX - w + 1 : fixX;
      const y = k === 0 || k === 1 ? fixY - h + 1 : fixY;
      if (x === s.x && y === s.y && w === s.w && h === s.h) return;
      lastProblem = this.colony.resizeSite(s, { x, y, w, h });
    };
  }

  // ---------- tapping and cards ----------

  private onTap(wx: number, wy: number): void {
    const tx = wx / TILE;
    const ty = wy / TILE;
    // Editing a planned building's doors, machines or shelves: taps inside it change the plan.
    if (this.editTap(tx, ty)) return;
    if (this.stallTap(tx, ty)) return;
    // People first: a tap near someone opens their card.
    const radius = Math.max(0.6, 10 / (this.camera.zoom * TILE));
    const foe = this.pickFoe(tx, ty, radius);
    if (foe) {
      this.select({ kind: 'foe', id: foe.id });
      return;
    }
    const who = this.pop.pick(tx, ty, radius);
    if (who >= 0) {
      this.select({ kind: 'person', id: who });
      return;
    }
    const beast = this.animals.pick(tx, ty, radius);
    if (beast >= 0) {
      this.select({ kind: 'animal', id: beast });
      return;
    }
    const { width: W, height: H } = this.map;
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) {
      this.select(null);
      return;
    }
    const i = iy * W + ix;
    const c = this.colony;
    if (c.buildingAt[i] >= 0) return this.select({ kind: 'building', id: c.buildingAt[i] });
    if (c.siteAt[i] >= 0) return this.select({ kind: 'site', id: c.siteAt[i] });
    if (c.stockpileAt[i] >= 0) return this.select({ kind: 'stockpile', id: c.stockpileAt[i] });
    if (c.zoneAt[i] >= 0) return this.select({ kind: 'zone', id: c.zoneAt[i] });
    this.select(null);
    const f = this.map.feature[i] as Feature;
    const loose = c.itemAmt[i] ? `${c.itemAmt[i]} ${ITEM_NAMES[c.itemType[i]].toLowerCase()}` : '';
    this.hud.showCard({
      key: `tile${i}`,
      title: FEATURE_NAMES[f] || GROUND_NAMES[this.map.ground[i]],
      rows: [
        ['Ground', GROUND_NAMES[this.map.ground[i]]],
        ...(f ? [['On it', FEATURE_NAMES[f]] as [string, string]] : []),
        ...(loose ? [['Lying here', loose] as [string, string]] : []),
        ['Passable', isWalkable(this.map.ground[i]) && this.pop.finder.walkable(i) ? 'Yes' : 'No'],
        ['Tile', `${ix}, ${iy}`],
      ],
      bars: [
        ['Fertility', this.map.fertility[i] / 255, '#8fb35a'],
        ['Height', this.map.elevation[i] / 255, '#a89878'],
      ],
    });
  }

  private select(sel: Selection): void {
    if (this.stallEdit >= 0 && !(sel?.kind === 'building' && sel.id === this.stallEdit)) this.stallEdit = -1;
    this.hud.showPicker(null);
    if (this.editMode && !(sel?.kind === 'site' && this.selection?.kind === 'site' && sel.id === this.selection.id)) {
      this.editMode = null;
      this.colonyArt.editMode = null;
    }
    this.selection = sel;
    this.people.selected = sel?.kind === 'person' ? sel.id : -1;
    this.animalArt.selected = sel?.kind === 'animal' ? sel.id : -1;
    this.colonyArt.selectedSite = sel?.kind === 'site' ? sel.id : -1;
    if (!sel) {
      this.hud.showCard(null);
      return;
    }
    this.refreshCard();
  }

  private refreshCard(): void {
    const sel = this.selection;
    if (!sel) return;
    const spec = this.cardFor(sel.kind, sel.id);
    if (!spec) {
      this.select(null);
      return;
    }
    spec.onClose = () => this.select(null);
    this.hud.showCard(spec);
  }

  private cardFor(kind: NonNullable<Selection>['kind'], id: number): CardSpec | null {
    const c = this.colony;
    const p = this.pop;
    if (kind === 'army') return this.armyCard();
    if (kind === 'person') {
      if (!p.alive[id]) return null;
      const race = RACES[p.raceId(id)];
      return {
        key: `person${id}`,
        title: personName(race.id, p.seed[id]),
        rows: [
          ['Race', race.name],
          ['Age', `${Math.floor(p.age[id])} years, ${p.female[id] ? 'female' : 'male'}${p.age[id] < ADULT_AGE ? ' (child)' : ''}`],
          ['Job', p.jobName(id)],
          ['Doing', p.describe(id)],
          ['Sleeps', p.house[id] < 0 ? 'On a bedroll' : `In a house, ${BED_NAMES[p.bedTier[id]].toLowerCase()}`],
          ...(p.mil[id] ? [['Army', `${p.mil[id] === 1 ? 'Soldier' : 'Reservist'} · trained ${Math.round(p.drill[id] * 100)}% · ${p.weapon[id] ? ITEM_NAMES[p.weapon[id]].toLowerCase().replace(/s$/, '') : 'a club'}${p.armour[id] ? `, ${ITEM_NAMES[p.armour[id]].toLowerCase()}` : ''}`] as [string, string]] : []),
          ...this.moodRows(id),
          ...(p.sick[id] > 0 ? [['Sick', `Has the ${this.disease.name || 'sickness'}${p.sick[id] > 0.75 ? ', getting better' : ''}`] as [string, string]] : []),
          ...(p.immune[id] > 0 && !p.sick[id] ? [['Immune', `Got over a sickness (${Math.ceil(p.immune[id])} days)`] as [string, string]] : []),
        ],
        bars: [
          ['Happiness', p.mood[id], Order.moodColor(p.mood[id])],
          ['Fed', 1 - p.hunger[id], p.hunger[id] > 0.8 ? '#c8553d' : '#8fb35a'],
          ['Water', 1 - p.thirst[id], p.thirst[id] > 0.8 ? '#c8553d' : '#5aa8d8'],
          ['Clean', p.hygiene[id], p.hygiene[id] < 0.35 ? '#a8845a' : '#8ab8c8'],
          ['Rested', p.energy[id], '#6a9ac8'],
          ['Health', p.health[id], p.health[id] < 0.5 ? '#c8553d' : '#c8a050'],
          ...(c.cold || p.warmth[id] < 1 ? [['Warmth', p.warmth[id], p.warmth[id] < 0.3 ? '#c8553d' : '#e0a060'] as [string, number, string]] : []),
        ],
      };
    }
    if (kind === 'foe') {
      const f = this.hostiles.byId(id);
      if (!f || f.hp <= 0) return null;
      const spec = FOES[f.kind];
      const band = f.band.members.length;
      return {
        key: `foe${id}`,
        title: spec.name[0].toUpperCase() + spec.name.slice(1),
        titleColor: '#e07a5a',
        rows: [
          ['Doing', this.hostiles.describe(f)],
          ['Band', f.kind === FoeKind.Bear ? 'Alone' : `${band} ${band === 1 ? spec.name : spec.plural} left`],
          ['Danger', f.kind === FoeKind.Bear ? 'Very strong: send several fighters' : f.kind === FoeKind.Wolf ? 'Hunts animals and lone people' : 'Robs the stores; fights back'],
        ],
        bars: [['Health', f.hp / f.maxHp, '#c8553d']],
        buttons: [{ label: this.pop.drafted ? 'Stand down' : 'Call to arms', kind: this.pop.drafted ? undefined : 'danger', onclick: () => this.toggleArms() }],
      };
    }
    if (kind === 'band') {
      const b = this.hostiles.bands.find((x) => x.id === id);
      if (!b || b.answered) return null;
      return {
        key: `band${id}`,
        title: 'Bandits demand tribute',
        titleColor: '#e07a5a',
        rows: [
          ['Band', `${b.members.length} armed ${b.members.length === 1 ? 'bandit' : 'bandits'}`],
          ['Demand', `${b.demand} coin (you have ${Math.floor(c.coin)})`],
          ['If refused', 'They come to rob the stores and fight anyone in the way'],
          ['Time', `${Math.max(0, Math.ceil(b.timer))} s to answer`],
        ],
        buttons: [
          ...(c.coin >= b.demand ? [{ label: `Pay ${b.demand}`, onclick: () => this.payBand(b) }] : []),
          { label: 'Fight', kind: 'danger' as const, onclick: () => this.fightBand(b) },
        ],
      };
    }
    if (kind === 'animal') {
      const a = this.animals;
      if (!a.alive[id]) return null;
      const spec = SPECIES[a.species[id]];
      const st = a.state[id];
      const pen = a.pen[id] >= 0 ? c.buildingById(a.pen[id]) : undefined;
      const where = st === AnimalState.Wild ? 'Wild' : st === AnimalState.Led ? 'Being led to a pen' : st === AnimalState.Held ? 'Held by a herder' : 'In a pen';
      return {
        key: `animal${id}`,
        title: `${a.isAdult(id) ? '' : 'Young '}${spec.name}`,
        titleColor: '#d8c098',
        rows: [
          ['Sex', a.female[id] ? 'Female' : 'Male'],
          ['Age', `${Math.floor(a.age[id])} days${a.isAdult(id) ? '' : ` (grown at ${spec.adultAt})`}`],
          ['Status', where + (a.pregnant[id] > 0 ? `, expecting in ${Math.ceil(a.pregnant[id])} days` : '')],
          ['Gives', `${spec.meat} meat${spec.product !== Item.None ? `, ${ITEM_NAMES[spec.product].toLowerCase()}` : ''}`],
          ...(pen?.pen && pen.pen.hungryDays > 0 ? [['Hungry', `${pen.pen.hungryDays} days`] as [string, string]] : []),
        ],
      };
    }
    if (kind === 'zone') {
      const z = c.zoneById(id);
      if (!z) return null;
      const info = ZONE_INFO[z.kind];
      if (z.kind === 'farm') {
        const f = c.farmStats(z);
        const crop = CROPS[z.crop];
        return {
          key: `zone${id}-${z.crop}`,
          title: `${crop.name} farm`,
          titleColor: `#${info.color.toString(16)}`,
          rows: [
            ['Crop', crop.note],
            ['Workers', `${z.workers.length} of ${z.wanted} wanted (max ${zoneCapacity(z)})`],
            ['Fields', `${f.ripe} ripe · ${f.growing} growing · ${f.tilled} tilled · ${f.wild} wild`],
            ...(f.weedy ? [['Weeds', `${f.weedy} plots need weeding`] as [string, string]] : []),
            ...(f.blighted ? [['Blight', `${f.blighted} plants rotting`] as [string, string]] : []),
            ['Sowing', c.canSow(z.crop) ? 'Now' : 'Not this season'],
          ],
          bars: [
            ['Growth', f.growth, '#8fb35a'],
            ['Soil', f.soil, f.soil < 0.6 ? '#c8553d' : '#a8885a'],
          ],
          buttons: [
            ...CROPS.map((cr, k) => ({ label: (k === z.crop ? '● ' : '') + cr.name, onclick: () => this.setCrop(id, k), kind: k === z.crop ? ('primary' as const) : undefined })),
            { label: '−', onclick: () => this.changeWorkers(id, -1) },
            { label: '+ worker', onclick: () => this.changeWorkers(id, 1) },
            { label: 'Remove', onclick: () => this.removeThing(z.y * c.W + z.x), kind: 'danger' as const },
          ],
        };
      }
      const left = c.harvestLeft(z);
      const what = z.kind === 'logging' ? 'Trees' : z.kind === 'gathering' ? 'Ripe plants' : 'Stone';
      return {
        key: `zone${id}`,
        title: info.name,
        titleColor: `#${info.color.toString(16)}`,
        rows: [
          ['Workers', `${z.workers.length} of ${z.wanted} wanted (max ${zoneCapacity(z)})`],
          [what, left ? `${left} to harvest` : z.kind === 'gathering' ? 'Nothing ripe now' : 'None left'],
          ['Size', `${z.w}×${z.h}`],
        ],
        buttons: [
          { label: '− worker', onclick: () => this.changeWorkers(id, -1) },
          { label: '+ worker', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          { label: 'Remove', onclick: () => this.removeThing(z.y * c.W + z.x), kind: 'danger' },
        ],
      };
    }
    if (kind === 'site') {
      const s = c.siteById(id);
      if (!s) {
        // Finished while open: show the house instead.
        if (c.buildingById(id)) {
          this.selection = { kind: 'building', id };
          return this.cardFor('building', id);
        }
        return null;
      }
      const pr = c.siteProgress(s);
      const stage = c.siteStage(s);
      const needs = Object.entries(s.need).map(([k, v]) => `${Math.min(v as number, s.delivered[Number(k) as Item] ?? 0)}/${v} ${ITEM_NAMES[Number(k)].toLowerCase()}`);
      const busy = stage === 'clearing' ? 'Clearing the ground' : stage === 'materials' ? 'Bringing materials' : 'Building';
      const walled = isWalledKind(s.kind) && s.work === 0;
      const plan = isWalledKind(s.kind) ? sitePlan(s) : null;
      const machines = MACHINE_NAMES[s.kind];
      const mode = this.editMode;
      const modeBtn = (m: 'doors' | 'machines' | 'shelves', label: string) => ({
        label: mode === m ? `✓ ${label}` : label,
        onclick: () => this.setEditMode(mode === m ? null : m),
        kind: mode === m ? ('primary' as const) : undefined,
      });
      const hint =
        mode === 'doors'
          ? 'Tap a wall to add a door (up to 3), tap a door to remove it'
          : mode === 'machines'
            ? `Tap along a wall to place ${machines?.[1] ?? 'machines'}, tap one to remove it`
            : mode === 'shelves'
              ? 'Tap the floor to add or remove shelves'
              : isRoomKind(s.kind) && s.work === 0
                ? 'Drag a corner to resize'
                : '';
      const sizeRow = (): [string, string] | null => {
        if (!plan) return null;
        if (s.kind === 'house') return ['Size', `${s.w}×${s.h} · ${plan.beds.length} bed${plan.beds.length === 1 ? '' : 's'} · ${qualityWord(plan.quality).toLowerCase()} (${Math.round(plan.quality * 100)}%)`];
        if (s.kind === 'store') return ['Size', `${s.w}×${s.h} · ${plan.shelves.length} shelves, holds ${plan.shelves.length * SHELF_CAPACITY}`];
        if (machines) return ['Size', `${s.w}×${s.h} · ${plan.stations.length} ${plan.stations.length === 1 ? machines[0] : machines[1]}`];
        return ['Size', `${s.w}×${s.h}`];
      };
      const size = sizeRow();
      return {
        key: `site${id}-${s.species ?? -1}-${mode ?? ''}-${s.furnish}`,
        title: `${BUILDINGS[s.kind].name} construction`,
        titleColor: '#8ac4ff',
        rows: [
          ['Now', busy],
          ['Materials', needs.join(', ')],
          ...(size ? [size] : []),
          ...(furnishable(s.kind) ? [['Furnishing', `${FURNISH_NAMES[s.furnish]}: furniture is placed where it suits best`] as [string, string]] : []),
          ...(s.kind === 'pen' ? [['Animal', `${SPECIES[s.species ?? 0].plural} (${this.animals.wildCount(s.species ?? 0)} wild nearby)`] as [string, string]] : []),
          ...(hint ? [['Plan', hint] as [string, string]] : []),
        ],
        bars: [
          ['Cleared', pr.cleared, '#8fb35a'],
          ['Materials', pr.materials, '#d9a441'],
          ['Construction', pr.construction, '#5aa8ff'],
        ],
        buttons: [
          ...(walled ? [modeBtn('doors', 'Doors')] : []),
          ...(walled && machines ? [modeBtn('machines', machines[1][0].toUpperCase() + machines[1].slice(1))] : []),
          ...(walled && s.kind === 'store' ? [modeBtn('shelves', 'Shelves')] : []),
          ...(walled && furnishable(s.kind) ? [{ label: `${FURNISH_NAMES[s.furnish]} ▸`, onclick: () => this.cycleSiteFurnish(s) }] : []),
          ...(isRoomKind(s.kind) ? [{ label: '⟳ Turn', onclick: () => this.rotateSite(s) }] : []),
          ...(s.kind === 'pen' ? [{ label: 'Animal ▸', onclick: () => this.cycleSiteSpecies(s) }] : []),
          { label: 'Cancel', onclick: () => this.removeThing(s.y * c.W + s.x), kind: 'danger' as const },
        ],
      };
    }
    if (kind === 'building') {
      const b = c.buildingById(id);
      if (!b) return null;
      if (b.kind === 'torch') return { key: `building${id}`, title: 'Torch', rows: [['Light', 'Burns from dusk until dawn'], ['Safety', 'Thieves and brawlers keep away: crime within 7 tiles is less than half as likely']] };
      if (isDecorKind(b.kind)) {
        const d = DECOR[b.kind];
        let homes = 0;
        for (const h of c.buildings) if (h.kind === 'house' && Math.hypot(h.x + h.w / 2 - b.x - 0.5, h.y + h.h / 2 - b.y - 0.5) < d.range) homes++;
        const rows: Array<[string, string]> = [
          ['Beauty', `+${d.beauty}, fading out to ${d.range} tiles`],
          ['Homes nearby', homes ? `${homes}` : 'None yet: build houses close by'],
        ];
        if (b.kind === 'flowers') rows.push(['Season', this.season === Season.Winter ? 'Bare in winter: a third as pretty' : 'In bloom']);
        if (b.kind === 'fountain') rows.push(['Water', 'People drink here like at a well']);
        return { key: `building${id}`, title: BUILDINGS[b.kind].name, rows };
      }
      if (b.kind === 'well') {
        let near = 0;
        for (let i = 0; i < p.count; i++) if (p.alive[i] && Math.hypot(p.x[i] - b.x, p.y[i] - b.y) < 20) near++;
        return {
          key: `building${id}`,
          title: 'Well',
          titleColor: '#8ac4e8',
          rows: [
            ['Water', 'Clean and cold, all year round'],
            ['Nearby', `${near} people within 20 tiles`],
            ['Winter', c.waterFrozen() ? 'Rivers are frozen: everyone drinks from the wells' : 'Keeps flowing when rivers freeze'],
          ],
        };
      }
      if (b.pen) return this.penCard(b.id);
      if (b.shop) return this.shopCard(b.id);
      if (b.kind === 'store') return this.storeCard(b.id);
      const residents = b.beds.filter((bd) => bd.owner >= 0 && p.alive[bd.owner]).map((bd) => personName(p.raceId(bd.owner), p.seed[bd.owner]));
      return {
        key: `building${id}-${b.plan?.furnish ?? 0}`,
        title: BUILDINGS[b.kind].name,
        rows: [
          ['Size', `${b.w}×${b.h}`],
          ['Beds', `${residents.length} of ${b.beds.length} taken`],
          ['Residents', residents.length ? residents.slice(0, 6).join(', ') + (residents.length > 6 ? '…' : '') : 'Nobody yet'],
          ...this.roomRows(b.id),
          ...(c.cold ? [['Hearth', b.heated ? 'Warm: firewood burning' : 'Cold: no firewood!'] as [string, string]] : []),
        ],
        buttons: this.furnishButtons(b.id),
      };
    }
    const s = c.stockpiles.find((q) => q.id === id);
    if (!s) return null;
    const held = new Map<number, number>();
    let used = 0;
    for (let y = s.y; y < s.y + s.h; y++) {
      for (let x = s.x; x < s.x + s.w; x++) {
        const i = y * c.W + x;
        if (c.itemAmt[i]) {
          held.set(c.itemType[i], (held.get(c.itemType[i]) ?? 0) + c.itemAmt[i]);
          used++;
        }
      }
    }
    return {
      key: `stockpile${id}`,
      title: 'Stockpile',
      titleColor: '#d8b878',
      rows: [
        ['Holds', held.size ? [...held].map(([it, n]) => `${n} ${ITEM_NAMES[it].toLowerCase()}`).join(', ') : 'Nothing yet'],
        ['Space', `${used} of ${s.w * s.h} tiles in use`],
      ],
      bars: [['Full', used / (s.w * s.h), '#d8b878']],
      buttons: [{ label: 'Remove', onclick: () => this.removeThing(s.y * c.W + s.x), kind: 'danger' }],
    };
  }

  private penCard(id: number): CardSpec | null {
    const b = this.colony.buildingById(id);
    if (!b?.pen) return null;
    const pen = b.pen;
    const spec = SPECIES[pen.species];
    const n = this.animals.penCount(b);
    const daily = Math.max(0, n.need - n.graze);
    const doing = pen.workers.map((w) => this.pop.describe(w)).filter((d) => d !== 'Sleeping');
    return {
      key: `pen${id}-${pen.species}`,
      title: `${spec.name} pen`,
      titleColor: '#d8c098',
      rows: [
        ['Herd', n.total ? `${n.females} female, ${n.males} male, ${n.young} young${n.pregnant ? ` · ${n.pregnant} expecting` : ''}` : 'Empty: the herder is out catching'],
        ['Room', `${n.total} of ${n.capacity} · keep ${pen.keep} grown, slaughter the rest`],
        ['Breeding', n.males && n.females ? (pen.fed ? 'Yes' : 'No: hungry') : 'Needs a male and a female'],
        ['Trough', `${Math.floor(pen.feed)} of ${TROUGH_CAP} feed · eats ${daily.toFixed(1)}/day${n.graze > 0 ? ` (+${n.graze.toFixed(1)} grazed)` : ''}`],
        ['Feed', this.feedLine()],
        ...(spec.product !== Item.None ? [[ITEM_NAMES[spec.product], `${Math.floor(pen.products)} waiting to collect`] as [string, string]] : []),
        ['Herders', `${pen.workers.length} of ${pen.wanted}${doing.length ? ` · ${doing[0]}` : ''}`],
      ],
      bars: [['Feed', daily > 0 ? Math.min(1, pen.feed / (daily * 3)) : 1, pen.hungryDays ? '#c8553d' : '#c8a050']],
      buttons: [
        { label: '− keep', onclick: () => this.changeKeep(id, -1) },
        { label: '+ keep', onclick: () => this.changeKeep(id, 1) },
        { label: '− herder', onclick: () => this.changeWorkers(id, -1) },
        { label: '+ herder', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
        { label: 'Animal ▸', onclick: () => this.cyclePenSpecies(id) },
      ],
    };
  }

  /** What herders can fill troughs with. */
  private feedLine(): string {
    const have = FEEDS.filter((it) => this.colony.totals[it] >= 1).map((it) => `${Math.floor(this.colony.totals[it])} ${ITEM_NAMES[it].toLowerCase()}`);
    const grass = this.colony.season !== Season.Winter;
    return `${have.length ? `In store: ${have.join(', ')}` : 'Nothing in store'}${grass ? ' · herders also cut wild grass' : ' · no grass to cut in winter: grow clover for fodder'}`;
  }

  /** How many eat hot meals, or go to the tavern, in a few words. */
  private diningLine(eatery: boolean): string {
    const p = this.pop;
    const today = this.colony.today;
    let n = 0;
    let yes = 0;
    let varied = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      n++;
      if (today - (eatery ? p.hotMealDay[i] : p.tavernDay[i]) <= 1.2) yes++;
      if (p.dietVariety(i).kinds >= 3) varied++;
    }
    const pct = (k: number): number => Math.round((k / Math.max(1, n)) * 100);
    return eatery ? `${pct(yes)}% eat hot meals · ${pct(varied)}% a varied diet` : `${pct(yes)}% came by lately`;
  }

  /** How clean the town is, in a few words. */
  private hygieneLine(): string {
    const p = this.pop;
    let n = 0;
    let filthy = 0;
    let bathed = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      n++;
      if (p.hygiene[i] < 0.35) filthy++;
      if (p.washKind[i] === 3) bathed++;
    }
    return `${Math.round((bathed / Math.max(1, n)) * 100)}% take hot baths · ${filthy} unwashed`;
  }

  /** Most workers a workshop or the trading post can take. */
  private shopCap(id: number): number {
    const b = this.colony.buildingById(id);
    if (!b?.shop) return 0;
    if (b.kind === 'watch') return watchCap(b);
    if (b.kind === 'jail' || b.kind === 'grave') return 0;
    if (isStudyKind(b.kind)) return Math.max(1, b.shop.stations.length);
    return b.shop.recipe === -1 ? 2 : Math.max(1, b.shop.stations.length);
  }

  private shopCard(id: number): CardSpec | null {
    const b = this.colony.buildingById(id);
    if (!b?.shop) return null;
    const shop = b.shop;
    const workers = shop.workers.filter((w) => this.pop.alive[w]);
    const doing = workers.map((w) => this.pop.describe(w)).filter((d) => d !== 'Sleeping');
    const crew: [string, string] = [shop.recipe === -1 ? 'Traders' : 'Workers', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`];
    const workerBtns = [
      { label: '− worker', onclick: () => this.changeWorkers(id, -1) },
      { label: '+ worker', onclick: () => this.changeWorkers(id, 1), kind: 'primary' as const },
    ];
    if (b.kind === 'barracks' || b.kind === 'training') {
      const m = this.military;
      const rows: Array<[string, string]> = b.kind === 'barracks'
        ? [
            ['Soldiers', `${workers.length} of room for ${Math.max(1, shop.stations.length) * SOLDIERS_PER_RACK}${doing.length ? ` · ${doing[0]}` : ''}`],
            ['Duty', 'Drill at the training grounds, keep the peace as guards, and fight off anything that attacks'],
          ]
        : [
            ['Training', `${workers.length} reservist${workers.length === 1 ? '' : 's'} here · room for ${Math.max(1, shop.stations.length) * TRAINEES_PER_DUMMY} at once`],
            ['Stints', `Reservists come for ${STINT_DAYS} days, then go back to work`],
          ];
      rows.push(['Army', `${m.soldiers().length} soldiers, ${m.reservists().length} reserve · trained ${Math.round(m.readiness() * 100)}%`]);
      rows.push(...this.roomRows(id));
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: BUILDINGS[b.kind].name,
        titleColor: '#d06a50',
        rows,
        buttons: [{ label: 'Army', onclick: () => this.select({ kind: 'army', id: 0 }), kind: 'primary' }, ...this.furnishButtons(id)],
      };
    }
    if (b.kind === 'watch') {
      const o = this.order;
      return {
        key: `shop${id}`,
        title: 'Watch house',
        titleColor: '#a8b8d0',
        rows: [
          ['Guards', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Coverage', `${Math.round(o.coverage() * 100)}%: one guard keeps about 20 people in line`],
          ['Wanted', `${o.wanted()} criminal${o.wanted() === 1 ? '' : 's'} at large`],
          ['Punishment', `${PUNISH_INFO[o.punishment].name} (change in Order)`],
          ...this.roomRows(id),
        ],
        bars: [['Law', o.law, '#6a9ac8']],
        buttons: [
          { label: '− guard', onclick: () => this.changeWorkers(id, -1) },
          { label: '+ guard', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          { label: 'Order', onclick: () => { this.select(null); this.orderOpen = true; this.refreshOrder(); } },
          ...this.furnishButtons(id),
        ],
      };
    }
    if (b.kind === 'market') {
      const queue: QueueRow[] = b.stalls.map((st, k) => {
        const keeper = this.colony.stallKeeper(b, k);
        const who = keeper >= 0 ? personName(this.pop.raceId(keeper), this.pop.seed[keeper]).split(' ')[0] : '';
        const name = st.item ? `${k + 1}. ${st.mode === 0 ? 'Selling' : 'Buying'} ${ITEM_NAMES[st.item].toLowerCase()}` : `${k + 1}. Empty stall`;
        const note = !st.item
          ? 'Tap Goods to choose what it deals in'
          : st.mode === 0
            ? `${Math.floor(st.stock)} of ${st.keep} on the counter · ${this.colony.stallPrice(st.item).toFixed(1)}c each${who ? ` · ${who}` : ''}`
            : `${Math.floor(st.stock)} bought, waiting to store · buys up to ${st.keep}${who ? ` · ${who}` : ''}`;
        return {
          id: `stall${k}`,
          name,
          icon: st.item ? ITEM_NAMES[st.item].toLowerCase() : 'market',
          note,
          warn: st.item && keeper < 0 ? 'No stallholder: needs a free worker' : st.item && st.mode === 0 && isFood(st.item) === false && this.colony.totals[st.item] < 1 && st.stock < 1 ? 'None in the stores' : undefined,
          count: st.keep,
          pick: { label: 'Goods', onClick: () => this.openStallPicker(id, k) },
          onChange: (d: number) => {
            st.keep = Math.max(0, Math.min(st.mode === 1 ? 40 : 60, st.keep + d * 5));
            this.refreshCard();
          },
        };
      });
      const open = b.stalls.filter((q) => q.item).length;
      return {
        key: `market${id}-${b.stalls.map((q) => `${q.item}.${q.mode}`).join(',')}-${this.stallEdit === id ? 'e' : ''}`,
        title: 'Market',
        titleColor: '#d8a050',
        rows: [
          ['Stalls', `${b.stalls.length} · ${open} open · ${workers.length} stallholder${workers.length === 1 ? '' : 's'}${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Trade', 'Townsfolk buy from sell stalls; caravans buy from them too and sell into buy stalls'],
          ['Takings', `${Math.round(this.colony.marketTakings)} coin so far`],
          ...(this.stallEdit === id ? [['Editing', `Tap the market's edge to add a stall (${STALL_COST} wood) or tap a stall to take it down`] as [string, string]] : []),
        ],
        queue,
        buttons: [
          this.stallEdit === id
            ? { label: 'Done', onclick: () => { this.stallEdit = -1; this.refreshCard(); }, kind: 'primary' as const }
            : { label: 'Add / remove stalls', onclick: () => { this.stallEdit = id; this.refreshCard(); }, kind: 'primary' as const },
        ],
      };
    }
    if (b.kind === 'grave') {
      const graves = b.graves ?? [];
      const names = graves.filter((g): g is string => g !== null);
      const waiting = this.colony.bodies.length;
      return {
        key: `shop${id}`,
        title: 'Graveyard',
        titleColor: '#a8a39a',
        rows: [
          ['Plots', `${names.length} of ${graves.length} filled`],
          ['Here lie', names.length ? names.slice(-6).reverse().join(', ') + (names.length > 6 ? '…' : '') : 'Nobody yet'],
          ['Unburied', waiting ? `${waiting}: laborers will bring them${this.colony.openPlots() ? '' : ', but there is no open plot! Build a bigger graveyard.'}` : 'None'],
        ],
        bars: [['Filled', graves.length ? names.length / graves.length : 0, '#8a857c']],
      };
    }
    if (b.kind === 'hospital') {
      const beds = shop.stations.length;
      let sick = 0;
      let hurt = 0;
      for (let i = 0; i < this.pop.count; i++) {
        if (!this.pop.alive[i]) continue;
        if (this.pop.sick[i] > 0) sick++;
        else if (this.pop.health[i] < 0.5) hurt++;
      }
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: 'Hospital',
        titleColor: '#e8e0d0',
        rows: [
          ['Physicians', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Beds', `${beds} · ${shop.users} taken`],
          ['Town', `${sick} sick, ${hurt} badly hurt`],
          ...this.roomRows(id),
        ],
        bars: [['Beds taken', beds ? shop.users / beds : 0, '#c8553d']],
        buttons: [
          { label: '− physician', onclick: () => this.changeWorkers(id, -1) },
          { label: '+ physician', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          ...this.furnishButtons(id),
        ],
      };
    }
    if (b.kind === 'eatery' || b.kind === 'tavern') {
      const eatery = b.kind === 'eatery';
      const tables = shop.stations.length;
      const raw = eatery ? [...shop.stock.entries()].filter(([it, n]) => n >= 1 && it !== Item.Ale) : [];
      const meals = [...shop.made.entries()].filter(([, n]) => n >= 1);
      const mealsN = meals.reduce((a, [, n]) => a + Math.floor(n), 0);
      const list = (xs: Array<[number, number]>): string => xs.map(([it, n]) => `${Math.floor(n)} ${ITEM_NAMES[it].toLowerCase()}`).join(', ');
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: BUILDINGS[b.kind].name,
        titleColor: eatery ? '#d8a868' : '#c8884a',
        rows: [
          [eatery ? 'Cooks' : 'Keepers', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Tables', `${tables} · ${shop.users} seated or on the way`],
          ...(eatery
            ? ([
                ['Hot meals', mealsN ? `${mealsN} ready: ${list(meals)}` : 'None ready'],
                ['Kitchen', raw.length ? list(raw) : 'No food yet: the cook fetches it from the stores'],
              ] as Array<[string, string]>)
            : ([['Ale', `${Math.floor(shop.stock[Item.Ale])} of ${CELLAR_CAP} behind the bar${this.colony.totals[Item.Ale] < 1 && shop.stock[Item.Ale] < 1 ? ': none in the stores! Build a brewery.' : ''}`]] as Array<[string, string]>)),
          ['Town', this.diningLine(eatery)],
          ...this.roomRows(id),
        ],
        bars: [eatery ? ['Kitchen', Math.min(1, raw.reduce((a, [, n]) => a + n, 0) / KITCHEN_CAP), '#d8a868'] : ['Ale', shop.stock[Item.Ale] / CELLAR_CAP, '#c8884a']],
        buttons: [
          { label: eatery ? '− cook' : '− keeper', onclick: () => this.changeWorkers(id, -1) },
          { label: eatery ? '+ cook' : '+ keeper', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          ...this.furnishButtons(id),
        ],
      };
    }
    if (b.kind === 'bath') {
      const tubs = shop.stations.length;
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: 'Bathhouse',
        titleColor: '#8ab8c8',
        rows: [
          ['Attendants', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Tubs', `${tubs} · ${shop.users} in use`],
          ['Firewood', `${Math.floor(shop.input)} of ${BATH_FUEL_CAP}${shop.input < BATH_FUEL ? ': the baths are cold!' : ` · ${Math.floor(shop.input / BATH_FUEL)} hot baths`}`],
          ['Town', this.hygieneLine()],
          ...this.roomRows(id),
        ],
        bars: [['Firewood', shop.input / BATH_FUEL_CAP, '#c8884a']],
        buttons: [
          { label: '− attendant', onclick: () => this.changeWorkers(id, -1) },
          { label: '+ attendant', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          ...this.furnishButtons(id),
        ],
      };
    }
    if (isStudyKind(b.kind)) {
      const r = this.colony.research;
      const cur = r.current ? techById(r.current) : null;
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: BUILDINGS[b.kind].name,
        titleColor: '#8ab0e0',
        rows: [
          [b.kind === 'lab' ? 'Philosophers' : 'Scholars', `${workers.length} of ${shop.wanted} (max ${this.shopCap(id)})${doing.length ? ` · ${doing[0]}` : ''}`],
          ['Knowledge', `${r.rate.toFixed(1)} a day in all${b.kind === 'lab' ? ' · a lab makes twice a library\'s' : ''}`],
          ['Researching', cur ? `${cur.name}: ${Math.floor(r.progress)} of ${cur.cost}` : 'Nothing: choose in Research'],
          ...this.roomRows(id),
        ],
        bars: cur ? [['Progress', r.progress / cur.cost, '#8ab0e0']] : [],
        buttons: [
          { label: b.kind === 'lab' ? '− philosopher' : '− scholar', onclick: () => this.changeWorkers(id, -1) },
          { label: b.kind === 'lab' ? '+ philosopher' : '+ scholar', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
          { label: 'Research', onclick: () => { this.select(null); this.setResearchOpen(true); } },
          ...this.furnishButtons(id),
        ],
      };
    }
    if (b.kind === 'jail') {
      const cells = b.shop.stations.length;
      const inside: string[] = [];
      for (let i = 0; i < this.pop.count; i++) {
        if (!this.pop.alive[i] || (this.pop.crime[i] !== CrimeState.Jailed && this.pop.crime[i] !== CrimeState.Arrested)) continue;
        if (Math.floor(this.pop.orderTarget[i] / 64) === id) inside.push(personName(this.pop.raceId(i), this.pop.seed[i]));
      }
      return {
        key: `shop${id}`,
        title: 'Jail',
        titleColor: '#a8a49a',
        rows: [
          ['Cells', `${inside.length} of ${cells} taken`],
          ['Prisoners', inside.length ? inside.slice(0, 4).join(', ') + (inside.length > 4 ? '…' : '') : 'None'],
          ['Sentence', 'Three days; prisoners are fed from the stores'],
          ['Punishment', `${PUNISH_INFO[this.order.punishment].name} (change in Order)`],
        ],
      };
    }
    if (shop.recipe === -1) {
      const next = this.caravans.upcoming(this.clock.date.totalDays)[0];
      const here = this.caravans.list.filter((c) => c.state !== CaravanState.Leaving).map((c) => c.town.name);
      const last = this.caravans.reports[0];
      return {
        key: `shop${id}`,
        title: 'Trading post',
        titleColor: '#e0c050',
        rows: [
          crew,
          ['Treasury', `${Math.floor(this.colony.coin)} coin`],
          ['Caravans', here.length ? `From ${here.join(', ')}, here now` : next ? `${next.town.name} in ${next.days} day${next.days === 1 ? '' : 's'}` : 'Word is spreading'],
          ...(last ? [['Last trade', `${last.town.name}: +${Math.round(last.earned)} / −${Math.round(last.spent)} coin`] as [string, string]] : []),
          ...(workers.length ? [] : [['Warning', 'Caravans need a trader here'] as [string, string]]),
          ...this.roomRows(id),
        ],
        buttons: [{ label: 'Trade orders', onclick: () => this.openWorld('trade'), kind: 'primary' }, ...workerBtns.map((x) => ({ ...x, kind: undefined })), ...this.furnishButtons(id)],
      };
    }
    if (shop.recipe === -2) {
      const c = this.colony;
      let queued = 0;
      const queue: QueueRow[] = [];
      CRAFTS.forEach((cr, k) => {
        if (cr.kind !== b.kind) return;
        queued += shop.queue[k];
        const ins = Object.entries(cr.inputs).map(([it, n]) => `${n} ${ITEM_NAMES[Number(it)].toLowerCase()}`).join(' + ');
        const missing = Object.entries(cr.inputs).filter(([it, n]) => c.totals[Number(it)] + shop.stock[Number(it)] < (n as number)).map(([it]) => ITEM_NAMES[Number(it)].toLowerCase());
        const tech = cr.needs ? TECHS.find((x) => x.unlocks?.includes(cr.needs!)) : undefined;
        queue.push({
          id: String(k),
          name: `${ITEM_NAMES[cr.output]}${cr.outAmt > 1 ? ` (${cr.outAmt} a batch)` : ''}`,
          icon: ITEM_NAMES[cr.output].toLowerCase(),
          note: `${ins} · ${Math.floor(c.totals[cr.output])} stored`,
          count: shop.queue[k],
          locked: c.craftOpen(k) ? undefined : `Research ${tech?.name ?? 'more'} first`,
          warn: shop.queue[k] > 0 && missing.length ? `Out of ${missing.join(' and ')} · needs ${ins}` : undefined,
          onChange: (d) => this.changeQueue(id, k, d),
        });
      });
      return {
        key: `shop${id}-${b.plan?.furnish ?? 0}`,
        title: BUILDINGS[b.kind].name,
        titleColor: '#d8b070',
        rows: [
          crew,
          ['Queue', queued ? `${queued} to make` : 'Empty: tap + to queue things up'],
          ...this.roomRows(id),
        ],
        queue,
        buttons: [...workerBtns, ...this.furnishButtons(id)],
      };
    }
    const rec = RECIPES[shop.recipe];
    const inName = ITEM_NAMES[rec.input].toLowerCase();
    const outName = ITEM_NAMES[rec.output].toLowerCase();
    const rows: Array<[string, string]> = [
      ['Makes', `${rec.outAmt} ${outName} from ${rec.inAmt} ${inName}`],
      crew,
      ['Stock', `${Math.floor(shop.input)} ${inName} at the benches · ${Math.floor(shop.output)} ${outName} ready`],
      ['Stored', `${Math.floor(this.colony.totals[rec.input])} ${inName} · ${Math.floor(this.colony.totals[rec.output])} ${outName}`],
    ];
    if (rec.output === Item.Ale) rows.push(['Ale ration', this.colony.aleRation ? `On: a cup for one in six each evening${this.colony.merry ? ' · spirits high' : ''}` : 'Off: all ale is kept for trade']);
    if (rec.output === Item.Cloth) rows.push(['Use', 'Warm clothes in cold winters; sells well']);
    rows.push(...this.roomRows(id));
    return {
      key: `shop${id}-${this.colony.aleRation}-${b.plan?.furnish ?? 0}`,
      title: BUILDINGS[b.kind].name,
      titleColor: '#d8b070',
      rows,
      bars: [['Materials', Math.min(1, shop.input / SHOP_INPUT_CAP), '#d9a441']],
      buttons: [
        ...workerBtns,
        ...(rec.output === Item.Ale ? [{ label: this.colony.aleRation ? 'Stop ale ration' : 'Serve ale', onclick: () => this.toggleAle() }] : []),
        ...this.furnishButtons(id),
      ],
    };
  }

  /** Adds to or takes from a queue workshop's list. */
  private changeQueue(id: number, k: number, delta: number): void {
    const b = this.colony.buildingById(id);
    if (!b?.shop || b.shop.recipe !== -2 || !this.colony.craftOpen(k)) return;
    b.shop.queue[k] = Math.max(0, Math.min(999, b.shop.queue[k] + delta));
    if (delta > 0 && !b.shop.workers.length && b.shop.wanted === 0) this.changeWorkers(id, 1);
    this.refreshCard();
  }

  /** Quality and furnishing rows for a finished room. */
  private roomRows(id: number): Array<[string, string]> {
    const b = this.colony.buildingById(id);
    if (!b?.plan) return [];
    const q = roomQuality(b);
    const rows: Array<[string, string]> = [['Quality', `${qualityWord(q)} (${Math.round(q * 100)}%)${b.kind === 'house' ? ': residents are happier in finer homes' : isStudyKind(b.kind) ? ': finer rooms study faster' : ': finer workshops work faster'}`]];
    if (furnishable(b.kind)) rows.push(['Furnishing', FURNISH_NAMES[b.plan.furnish]]);
    const up = this.colony.upgradeOf(b, 'material');
    if (up) {
      const st = this.colony.siteStage(up);
      const need = Object.entries(up.need).map(([k, v]) => `${Math.floor(up.delivered[Number(k) as Item] ?? 0)}/${v} ${ITEM_NAMES[Number(k)].toLowerCase()}`).join(', ');
      rows.push(['Walls', `${MATERIAL_NAMES[b.material]}, rebuilding in ${MATERIAL_NAMES[up.upgrade!.material!].toLowerCase()}: ${st === 'materials' ? need : `${Math.round((up.work / up.workNeeded) * 100)}% built`}`]);
    } else rows.push(['Walls', `${MATERIAL_NAMES[b.material]}${b.material ? `: finer, ${b.kind === 'house' ? `${b.material * 25}% less firewood` : 'sturdier'}` : ''}`]);
    if (b.kind === 'house' && b.beds.length) {
      const n = [0, 0, 0];
      for (const bed of b.beds) n[bed.tier]++;
      const parts = ['on the floor', 'straw', 'wool'].map((w, k) => (n[k] ? `${n[k]} ${w}` : '')).filter(Boolean);
      const refit = this.colony.upgradeOf(b, 'beds');
      rows.push(['Beds', `${parts.join(', ')}${refit ? ` · ${BED_NAMES[refit.upgrade!.beds!].toLowerCase()}s on the way` : n[2] < b.beds.length ? ' · better beds go in as carpenters make them' : ''}`]);
    }
    return rows;
  }

  /** A button to furnish a finished room one step finer (paid from the stores). */
  private furnishButtons(id: number): Array<{ label: string; onclick: () => void }> {
    const b = this.colony.buildingById(id);
    if (!b?.plan) return [];
    const out: Array<{ label: string; onclick: () => void }> = [];
    if (furnishable(b.kind) && b.plan.furnish < (this.colony.research.unlocked('fine') ? 2 : 1)) out.push({ label: `Furnish: ${FURNISH_NAMES[b.plan.furnish + 1]}`, onclick: () => this.furnishBuilding(id) });
    const up = this.colony.upgradeOf(b, 'material');
    if (up) out.push({ label: 'Stop rebuilding', onclick: () => { this.colony.cancelUpgrade(up); this.refreshCard(); } });
    else if (b.material < 2) out.push({ label: `Walls: ${MATERIAL_NAMES[b.material + 1]}`, onclick: () => this.upgradeWalls(id) });
    return out;
  }

  private upgradeWalls(id: number): void {
    const b = this.colony.buildingById(id);
    if (!b) return;
    const cost = Object.entries(this.colony.upgradeCost(b)).map(([k, v]) => `${v} ${ITEM_NAMES[Number(k)].toLowerCase()}`).join(', ');
    const res = this.colony.upgradeWalls(b);
    if (typeof res === 'string') toast(this.uiRoot, res);
    else toast(this.uiRoot, `Rebuilding in ${MATERIAL_NAMES[b.material + 1].toLowerCase()}: builders will bring ${cost}. Residents stay while they work.`);
    this.refreshCard();
  }

  private furnishBuilding(id: number): void {
    const b = this.colony.buildingById(id);
    if (!b?.plan) return;
    const level = b.plan.furnish + 1;
    const res = this.colony.refurnish(b, level);
    if (typeof res === 'string') {
      toast(this.uiRoot, res);
      return;
    }
    // Finer houses hold fewer beds: whoever lost theirs looks for another.
    const p = this.pop;
    for (const who of res) if (p.alive[who]) p.house[who] = -1;
    // The beds are rearranged around the new furniture: sleepers follow theirs.
    for (const bed of b.beds) {
      const who = bed.owner;
      if (who < 0 || !p.alive[who] || p.house[who] !== b.id) continue;
      p.bedX[who] = p.homeX[who] = bed.x;
      p.bedY[who] = p.homeY[who] = bed.y;
      p.bedFacing[who] = bed.facing;
    }
    if (res.length) p.assignBeds();
    toast(this.uiRoot, `${BUILDINGS[b.kind].name} furnished: ${FURNISH_NAMES[level].toLowerCase()}.${res.length ? ` ${res.length} ${res.length === 1 ? 'resident moves' : 'residents move'} out for the space.` : ''}`);
    this.refreshCard();
  }

  private storeCard(id: number): CardSpec | null {
    const c = this.colony;
    const b = c.buildingById(id);
    if (!b?.plan) return null;
    const held = new Map<number, number>();
    let used = 0;
    for (const sh of b.plan.shelves) {
      const i = sh.y * c.W + sh.x;
      if (c.itemAmt[i]) {
        held.set(c.itemType[i], (held.get(c.itemType[i]) ?? 0) + c.itemAmt[i]);
        used += c.itemAmt[i];
      }
    }
    const cap = b.plan.shelves.length * SHELF_CAPACITY;
    const doing = (b.haul?.workers ?? []).map((w) => this.pop.describe(w)).filter((d) => d !== 'Sleeping');
    const spoiled = c.spoiledYesterday.reduce((a, n) => a + n, 0);
    return {
      key: `building${id}`,
      title: 'Warehouse',
      titleColor: '#d8b878',
      rows: [
        ['Holds', held.size ? [...held].sort((a, z) => z[1] - a[1]).map(([it, n]) => `${n} ${ITEM_NAMES[it].toLowerCase()}`).join(', ') : 'Nothing yet'],
        ['Shelves', `${b.plan.shelves.length} · ${SHELF_CAPACITY} goods each · food keeps 3× longer than outdoors`],
        ['Haulers', `${b.haul?.workers.length ?? 0} of ${b.haul?.wanted ?? 0}${doing.length ? ` · ${doing[0]}` : ''}`],
        ['Spoiled', spoiled ? `${spoiled} goods yesterday, all stores` : 'Nothing yesterday'],
        ['Doors', `${b.doors.length}`],
      ],
      bars: [['Full', cap ? used / cap : 0, '#d8b878']],
      buttons: [
        { label: '− hauler', onclick: () => this.changeWorkers(id, -1) },
        { label: '+ hauler', onclick: () => this.changeWorkers(id, 1), kind: 'primary' },
      ],
    };
  }

  /** Once a day: tell the player if much food went bad, and how to stop it. */
  private availTicks = 0;
  /** Tools open last time, to announce what a new size of town or a discovery brings. */
  private openBefore: Set<string> | null = null;
  /** What the town needs built now, by tool, with the reason. */
  private needs = new Map<string, string>();

  /** Updates the menus: only what can be built, red dots on what is needed, and what comes next. */
  private refreshAvailability(): void {
    const c = this.colony;
    const tierWas = tierOf(c.peak);
    c.peak = Math.max(c.peak, this.pop.aliveCount);
    const open = openTools(c);
    if (this.openBefore) {
      const fresh = [...open].filter((k) => !this.openBefore!.has(k));
      if (fresh.length) {
        const names = fresh.map((k) => (k === 'paved' ? 'stone roads' : BUILDINGS[k as SiteKind]?.name.toLowerCase() ?? k));
        const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
        const tier = tierOf(c.peak);
        const head = tier > tierWas ? `Your ${TIERS[tierWas].name.toLowerCase()} has grown into a ${TIERS[tier].name.toLowerCase()} of ${this.pop.aliveCount}! ` : '';
        const one = fresh.length === 1 ? ` ${UNLOCKS[fresh[0]]?.why}.` : ' Tap one in the menus to see what it is for.';
        toast(this.uiRoot, `${head}You can now build ${list}.${one}`, true, 6500);
      }
    }
    this.openBefore = open;
    this.needs = this.needsNow();
    const next = nextTier(c);
    const lockedByTier = next && Object.values(UNLOCKS).some((u) => u && u.tier > tierOf(c.peak));
    const lockedByTech = Object.entries(UNLOCKS).some(([k, u]) => u?.tech && !open.has(k) && u.tier <= tierOf(c.peak));
    const parts: string[] = [];
    if (lockedByTier && next) parts.push(`More buildings at ${next.at} people, as a ${next.name.toLowerCase()} (you have ${c.peak})`);
    if (lockedByTech) parts.push('others through Research');
    const note = parts.length ? `${parts.join('; ')}.` : '';
    this.hud.setAvailability((t) => !lockReason(c, t), this.needs, note.charAt(0).toUpperCase() + note.slice(1));
  }

  /** Buildings the town is short of right now, and why: the reasons buildings exist. */
  private needsNow(): Map<string, string> {
    const c = this.colony;
    const p = this.pop;
    const need = new Map<string, string>();
    const has = (k: string): boolean => c.buildings.some((b) => b.kind === k) || c.sites.some((s) => s.kind === k && !s.upgrade);
    let rough = 0;
    let floor = 0;
    let ill = 0;
    for (let i = 0; i < p.count; i++) {
      if (!p.alive[i]) continue;
      if (p.house[i] < 0) rough++;
      else if (p.bedTier[i] === 0) floor++;
      if (p.sick[i] > 0 || p.health[i] < 0.5) ill++;
    }
    const plannedBeds = c.sites.filter((s) => s.kind === 'house' && !s.upgrade).length;
    if (rough && !plannedBeds) need.set('house', `${rough} ${rough === 1 ? 'person sleeps' : 'people sleep'} rough`);
    if (c.bodies.length && !has('grave')) need.set('grave', 'The dead lie unburied');
    let rotting = 0;
    for (let k = 0; k < c.spoiledYesterday.length; k++) rotting += c.spoiledYesterday[k];
    if (rotting >= 3 && !has('store')) need.set('store', `${Math.round(rotting)} goods spoiled yesterday`);
    const frost = this.map.biome.winter >= 0.55 && (this.season === Season.Autumn || this.season === Season.Winter);
    if (frost && !c.wells().length && !has('well')) need.set('well', 'Rivers freeze this winter');
    if (frost && !c.clothed && !has('weaver')) need.set('weaver', 'Winter is coming and nobody has warm clothes');
    if (floor >= 3 && !has('carpenter')) need.set('carpenter', `${floor} people sleep on the floor`);
    if (ill && !has('hospital')) need.set('hospital', `${ill} sick or hurt`);
    if (this.order.stats.crimes > 0 && !has('watch')) need.set('watch', 'Crime, and no guards to catch it');
    if (has('watch') && this.order.stats.caught > 0 && !has('jail')) need.set('jail', 'Caught criminals and no cells');
    if (!has('library') && c.today >= 3) need.set('library', 'Nothing is being researched');
    let thirsty = 0;
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.age[i] >= ADULT_AGE && TEMPER[RACE_IDS[p.race[i]]].ale >= 1.5) thirsty++;
    if (thirsty && c.totals[Item.Ale] < 1 && !has('brewery')) need.set('brewery', `${thirsty} ale lovers with no ale`);
    for (const sv of this.order.services()) {
      if (!sv.due || sv.have) continue;
      const kind = sv.name === 'statue or fountain' ? 'statue' : (SERVICE_TOOL[sv.name] ?? '');
      if (kind && !need.has(kind)) need.set(kind, `A town of ${p.aliveCount} expects ${/^[aeiou]/.test(sv.name) ? 'an' : 'a'} ${sv.name}`);
    }
    // Only what can actually be built now.
    for (const k of [...need.keys()]) if (lockReason(c, k)) need.delete(k);
    return need;
  }

  /** Services already called for, so each is announced once as the town grows into it. */
  private needsTold = new Set<string>();

  /** Tells the player when the town has grown big enough to expect a service it lacks. */
  private reportNeeds(): void {
    for (const sv of this.order.services()) {
      if (!sv.due || sv.have || this.needsTold.has(sv.name)) continue;
      this.needsTold.add(sv.name);
      toast(this.uiRoot, `A town of ${this.pop.aliveCount} expects ${/^[aeiou]/.test(sv.name) ? 'an' : 'a'} ${sv.name}. Without one, people grow unhappy. See City and Order ▸ What the town expects.`, true, 5500);
      return;
    }
  }

  private reportSpoilage(): void {
    const c = this.colony;
    const food = [...c.spoiledYesterday.entries()].filter(([it, n]) => n > 0 && isFood(it)).sort((a, b) => b[1] - a[1]);
    const total = food.reduce((a, [, n]) => a + n, 0);
    if (total < Math.max(6, this.pop.aliveCount * 0.4)) return;
    const what = food.slice(0, 3).map(([it, n]) => `${n} ${ITEM_NAMES[it].toLowerCase()}`).join(', ');
    const stores = c.buildings.filter((b) => b.kind === 'store');
    const hint = !stores.length
      ? 'Build a warehouse (Build ▸ Warehouse): food on its shelves keeps three times as long.'
      : !stores.some((b) => b.haul?.workers.length)
        ? 'Give your warehouse a hauler to carry food in from the yards.'
        : 'Loose goods rot fastest: build more storage, or eat the milk and fish first.';
    toast(this.uiRoot, `${total} food spoiled yesterday (${what}). ${hint}`, true, 5000);
  }

  private setEditMode(m: 'doors' | 'machines' | 'shelves' | null): void {
    this.editMode = m;
    this.colonyArt.editMode = m;
    this.refreshCard();
  }

  private cycleSiteFurnish(s: Site): void {
    const top = this.colony.research.unlocked('fine') ? 3 : 2;
    if (s.furnish === 1 && top === 2) toast(this.uiRoot, 'Fine furnishing needs Joinery (Research ▸ Building).');
    this.colony.setFurnish(s, (s.furnish + 1) % top);
    this.refreshCard();
  }

  /** A tap inside the selected planned building while editing it. True if handled. */
  /** Adding or taking away a stall at a finished market: a tap on its edge. */
  private stallTap(tx: number, ty: number): boolean {
    if (this.stallEdit < 0) return false;
    const b = this.colony.buildingById(this.stallEdit);
    if (!b) {
      this.stallEdit = -1;
      return false;
    }
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return false;
    const res = this.colony.editStall(b, x, y);
    if (typeof res === 'string') toast(this.uiRoot, res);
    else {
      this.pop.restalled(b, res);
      this.pop.assignJobs();
      toast(this.uiRoot, b.plan!.stations.length > res.length ? `Stall built for ${STALL_COST} wood.` : 'Stall taken down; its goods go back to the stores.');
    }
    this.refreshCard();
    return true;
  }

  /** The goods a market stall can deal in. */
  private openStallPicker(id: number, k: number): void {
    const b = this.colony.buildingById(id);
    const st = b?.stalls[k];
    if (!b || !st) return;
    const set = (item: number): void => {
      this.colony.setStall(b, k, item, this.pickMode);
      this.pop.assignJobs();
      this.hud.showPicker(null);
      this.refreshCard();
    };
    const t = this.region.towns[0];
    const goods = TRADE_GOODS.map((it) => ({
      icon: ITEM_NAMES[it].toLowerCase(),
      label: ITEM_NAMES[it],
      note: this.pickMode === 0 ? `${Math.floor(this.colony.totals[it])} here` : t ? `~${this.region.ask(t, it, 1).toFixed(1)}c` : '',
      active: st.item === it && st.mode === this.pickMode,
      onClick: () => set(it),
    }));
    const modes = [
      { label: 'Sell from the stores', active: this.pickMode === 0, onClick: () => { this.pickMode = 0; this.openStallPicker(id, k); } },
      { label: 'Buy from caravans', active: this.pickMode === 1, onClick: () => { this.pickMode = 1; this.openStallPicker(id, k); } },
      { label: 'Empty', active: !st.item, onClick: () => set(0) },
    ];
    this.hud.showPicker(`Stall ${k + 1}: what to ${this.pickMode === 0 ? 'sell' : 'buy'}`, goods, modes);
  }

  private editTap(tx: number, ty: number): boolean {
    const m = this.editMode;
    if (!m || this.selection?.kind !== 'site') return false;
    const s = this.colony.siteById(this.selection.id);
    if (!s) return false;
    const x = Math.floor(tx);
    const y = Math.floor(ty);
    if (x < s.x || y < s.y || x >= s.x + s.w || y >= s.y + s.h) return false;
    const why = m === 'doors' ? this.colony.toggleDoor(s, x, y) : m === 'machines' ? this.colony.toggleMachine(s, x, y) : this.colony.toggleShelf(s, x, y);
    if (why) toast(this.uiRoot, why);
    this.refreshCard();
    return true;
  }

  private toggleAle(): void {
    this.colony.aleRation = !this.colony.aleRation;
    toast(this.uiRoot, this.colony.aleRation ? 'Ale will be served each evening while it lasts.' : 'No more ale for the people: it will be kept for trade.');
    this.refreshCard();
  }

  /** Our best trader's bargaining, or 0 if nobody works the trading post. */
  private traderSkill(): number {
    const post = this.colony.tradingPost();
    if (!post?.shop) return 0;
    let best = 0;
    for (const w of post.shop.workers) if (this.pop.alive[w]) best = Math.max(best, this.pop.skill(w, 'trading'));
    return best;
  }

  private toggleWorld(): void {
    if (this.worldPanel) this.closeWorld();
    else this.openWorld('map');
  }

  private openWorld(tab: 'map' | 'trade'): void {
    this.select(null);
    this.setTool(null);
    if (this.jobsOpen) {
      this.jobsOpen = false;
      this.hud.showJobs(null);
    }
    if (!this.worldPanel) {
      this.worldPanel = new WorldPanel(this.hud.root, () => ({
        region: this.region,
        colony: this.colony,
        today: this.clock.date.totalDays,
        skill: this.traderSkill(),
        hasPost: !!this.colony.tradingPost(),
        upcoming: this.caravans.upcoming(this.clock.date.totalDays),
        onRoad: this.caravans.list.map((c) => c.town),
        reports: this.caravans.reports,
      }), () => this.closeWorld());
    }
    this.worldPanel.show(tab);
  }

  private closeWorld(): void {
    this.worldPanel?.destroy();
    this.worldPanel = null;
  }

  private setCrop(zoneId: number, crop: number): void {
    const z = this.colony.zoneById(zoneId);
    if (!z) return;
    z.crop = crop;
    toast(this.uiRoot, `Fields will be sown with ${CROPS[crop].name.toLowerCase()} from now on.`);
    this.refreshCard();
  }

  private changeKeep(penId: number, d: number): void {
    const b = this.colony.buildingById(penId);
    if (!b?.pen) return;
    const cap = this.animals.penCount(b).capacity;
    b.pen.keep = Math.max(2, Math.min(cap, b.pen.keep + d));
    this.refreshCard();
  }

  private cycleSiteSpecies(s: Site): void {
    s.species = ((s.species ?? 0) + 1) % SPECIES_COUNT;
    this.refreshCard();
  }

  /** Changes what a pen keeps. Animals already in it are let go. */
  private cyclePenSpecies(penId: number): void {
    const b = this.colony.buildingById(penId);
    if (!b?.pen) return;
    const n = this.animals.penCount(b);
    this.animals.freePen(penId);
    b.pen.species = (b.pen.species + 1) % SPECIES_COUNT;
    b.pen.products = 0;
    b.pen.keep = Math.min(b.pen.keep, this.animals.penCount(b).capacity);
    toast(this.uiRoot, `The pen will keep ${SPECIES[b.pen.species].plural.toLowerCase()} now.${n.total ? ' The old herd was set free.' : ''}`);
    this.refreshCard();
  }

  private rotateSite(s: Site): void {
    const why = this.colony.rotateSite(s);
    if (why) toast(this.uiRoot, why);
  }

  private removeThing(tile: number): void {
    const name = this.colony.removeAt(tile);
    if (name) toast(this.uiRoot, `Removed ${name.toLowerCase()}.`);
    this.select(null);
    this.pop.assignJobs();
  }

  private changeWorkers(zoneId: number, delta: number): void {
    const shop = this.colony.buildingById(zoneId)?.shop;
    if (shop) {
      const cap = this.shopCap(zoneId);
      const next = Math.max(0, Math.min(cap, shop.wanted + delta));
      if (delta > 0 && next === shop.wanted) toast(this.uiRoot, shop.recipe === -1 && this.colony.buildingById(zoneId)?.kind === 'trade' ? 'Two traders is plenty.' : 'Every bench is taken. Build it bigger for more workers.');
      else if (delta > 0 && this.pop.laborers() === 0) toast(this.uiRoot, 'Everyone already has a job.');
      shop.wanted = next;
      this.pop.assignJobs();
      this.refreshJobs();
      this.refreshCard();
      return;
    }
    const haul = this.colony.buildingById(zoneId)?.haul;
    if (haul) {
      const next = Math.max(0, Math.min(6, haul.wanted + delta));
      if (delta > 0 && next === haul.wanted) toast(this.uiRoot, 'Six haulers is plenty for one warehouse.');
      else if (delta > 0 && this.pop.laborers() === 0) toast(this.uiRoot, 'Everyone already has a job.');
      haul.wanted = next;
      this.pop.assignJobs();
      this.refreshJobs();
      this.refreshCard();
      return;
    }
    const pen = this.colony.buildingById(zoneId)?.pen;
    if (pen) {
      const next = Math.max(0, Math.min(4, pen.wanted + delta));
      if (delta > 0 && next === pen.wanted) toast(this.uiRoot, 'Four herders is plenty for one pen.');
      else if (delta > 0 && this.pop.laborers() === 0) toast(this.uiRoot, 'Everyone already has a job.');
      pen.wanted = next;
      this.pop.assignJobs();
      this.refreshJobs();
      this.refreshCard();
      return;
    }
    const z = this.colony.zoneById(zoneId);
    if (!z) return;
    const next = Math.max(0, Math.min(zoneCapacity(z), z.wanted + delta));
    if (delta > 0 && next === z.wanted) toast(this.uiRoot, 'This area is full. Make it bigger for more workers.');
    else if (delta > 0 && this.pop.laborers() === 0) toast(this.uiRoot, 'Everyone already has a job.');
    z.wanted = next;
    this.pop.assignJobs();
    this.refreshJobs();
    this.refreshCard();
  }

  private orderTimer = 0;

  /** The person card's lines about mood and the law. */
  private moodRows(id: number): Array<[string, string]> {
    const p = this.pop;
    const out: Array<[string, number]> = [];
    this.order.factors(id, out);
    out.sort((a, b) => b[1] - a[1]);
    const good = out.filter((f) => f[1] > 0).slice(0, 2).map((f) => f[0]);
    const bad = out.filter((f) => f[1] < 0).reverse().slice(0, 2).map((f) => f[0]);
    const rows: Array<[string, string]> = [['Mood', `${Order.moodWord(p.mood[id])}${p.lowDays[id] >= 2 ? ', thinking of leaving' : ''}`]];
    if (good.length) rows.push(['Pleased by', good.join(', ')]);
    if (bad.length) rows.push(['Upset by', bad.join(', ')]);
    const law = this.order.status(id);
    if (law) rows.push(['Law', law]);
    return rows;
  }

  private setResearchOpen(open: boolean): void {
    this.researchOpen = open;
    if (open) {
      this.setTool(null);
      if (this.jobsOpen) {
        this.jobsOpen = false;
        this.refreshJobs();
      }
      if (this.orderOpen) {
        this.orderOpen = false;
        this.refreshOrder();
      }
    }
    this.refreshResearch();
  }

  /** Today's weather: snow in cold winters, rain now and then the rest of the year. */
  private rollWeather(day: number, season: Season): void {
    const w = this.map.biome.winter;
    const r = hash2(day, 7, this.map.seed);
    const k = 0.4 + hash2(day, 8, this.map.seed) * 0.6;
    if (season === Season.Winter && w >= 0.25) this.weather.set(r < 0.55 ? 'snow' : 'clear', k);
    else if (season === Season.Winter && w >= 0.1) this.weather.set(r < 0.25 ? 'snow' : r < 0.45 ? 'rain' : 'clear', k);
    else {
      const rainy = season === Season.Summer ? 0.15 : 0.3;
      this.weather.set(r < rainy + (w < 0.1 ? 0.15 : 0) ? 'rain' : 'clear', k);
    }
  }

  /** The Research panel. */
  private refreshResearch(): void {
    if (!this.researchOpen) {
      this.hud.showResearch(null);
      return;
    }
    const r = this.colony.research;
    let scholars = 0;
    let desks = 0;
    let places = 0;
    for (const b of this.colony.shops()) {
      if (!isStudyKind(b.kind)) continue;
      places++;
      desks += b.shop!.stations.length;
      scholars += b.shop!.workers.filter((w) => this.pop.alive[w]).length;
    }
    const cur = r.current ? techById(r.current)! : null;
    const eta = r.eta();
    const summary = places
      ? `${scholars} scholar${scholars === 1 ? '' : 's'} at ${desks} desk${desks === 1 ? '' : 's'} · ${r.rate.toFixed(1)} knowledge a day · ${r.done.size} of ${TECHS.length} known. Elves and dwarves make the best scholars; finer rooms study faster.`
      : 'No library yet. Build one (Build ▸ Library) and give it scholars to make knowledge.';
    this.hud.showResearch(
      {
        summary,
        current: cur ? { name: cur.name, progress: r.progress, cost: cur.cost, eta: eta === null ? '' : eta < 1 ? 'under a day' : `about ${Math.ceil(eta)} day${Math.ceil(eta) === 1 ? '' : 's'}` } : null,
        banked: r.banked,
        branches: BRANCHES.map((br) => ({
          name: br.name,
          color: br.color,
          techs: TECHS.filter((t) => t.branch === br.id)
            .sort((a, b) => a.tier - b.tier)
            .map((t) => ({
              id: t.id,
              name: t.name,
              tier: t.tier,
              cost: t.cost,
              text: t.text,
              state: r.done.has(t.id) ? ('done' as const) : r.current === t.id ? ('current' as const) : r.available(t) ? ('open' as const) : ('locked' as const),
              needs: t.needs.filter((n) => !r.done.has(n)).map((n) => techById(n)!.name).join(', '),
            })),
        })),
      },
      (id) => this.pickResearch(id),
    );
  }

  private pickResearch(id: string): void {
    const r = this.colony.research;
    if (r.current === id) return;
    const why = r.choose(id);
    if (why) toast(this.uiRoot, why);
    else if (r.current === id) toast(this.uiRoot, `Now researching ${techById(id)!.name}.${this.colony.shops().some((b) => isStudyKind(b.kind)) ? '' : ' Build a library to make knowledge.'}`);
    this.researchTimer = 0;
    this.refreshResearch();
  }

  private researchDone(t: Tech): void {
    const u = t.unlocks ?? [];
    const more = u.includes('lab') ? ' Laboratories can now be built (Build ▸ Lab).'
      : u.includes('fine') ? ' Rooms can now be finely furnished.'
      : u.includes('tannery') ? ' Tanneries can now be built (Industry menu).'
      : u.includes('smithy') ? ' Smithies can now be built (Industry menu).'
      : u.includes('kiln') ? ' Brick kilns can now be built (Industry menu).'
      : '';
    this.alertResearch(`Research finished: ${t.name}. ${t.text}.${more}`);
    this.researchTimer = 0;
    this.refreshCard();
  }

  private alertResearch(text: string): void {
    toast(this.uiRoot, `${text} Tap to choose the next.`, true, 6000, () => this.setResearchOpen(true));
  }

  /** The Happiness & law panel. */
  private refreshOrder(): void {
    if (!this.orderOpen) {
      this.hud.showOrder(null);
      return;
    }
    const o = this.order;
    const st = o.stats;
    const cells = o.cells();
    const guards = o.guards();
    const parts = [
      guards ? `${guards} guard${guards === 1 ? '' : 's'} (${Math.round(o.coverage() * 100)}% coverage)` : lockReason(this.colony, 'watch') ? `No guards (watch houses: ${lockReason(this.colony, 'watch')!.toLowerCase()})` : 'No guards: build a watch house',
      `${o.wanted()} wanted`,
      cells.total ? `${cells.used}/${cells.total} cells full` : 'no jail',
      `${st.crimes} crimes so far, ${st.caught} caught`,
    ];
    if (st.left) parts.push(`${st.left} left in anger`);
    if (st.hanged || st.exiled) parts.push(`${st.hanged} hanged, ${st.exiled} exiled`);
    const races = o.byRace().map((r) => {
      const rid = RACE_IDS[r.race];
      const t = TEMPER[rid];
      return {
        name: RACES[rid].plural,
        color: RACES[rid].color,
        count: r.count,
        mood: r.mood,
        moodColor: Order.moodColor(r.mood),
        note: `Likes ${t.foods.map((f) => ITEM_NAMES[f].toLowerCase()).join(', ')}${t.dislikes.length ? `; dislikes ${t.dislikes.map((d) => RACES[d].plural.toLowerCase()).join(', ')}` : ''}`,
      };
    });
    const cost = o.festivalCost();
    const info: OrderInfo = {
      mood: o.average,
      moodWord: Order.moodWord(o.average),
      moodColor: Order.moodColor(o.average),
      law: o.law,
      lawWord: o.law < 0.25 ? 'Lawless' : o.law < 0.45 ? 'Weak' : o.law < 0.7 ? 'Holding' : 'Strong',
      summary: parts.join(' · '),
      riot: o.riot ? `Riot! ${o.riot.size} rioters, ${o.riot.smashed} goods smashed so far.` : null,
      factors: o.townFactors(),
      services: o.services().map((sv) => ({ ...sv, lock: sv.have ? null : lockReason(this.colony, sv.name === 'statue or fountain' ? 'statue' : (SERVICE_TOOL[sv.name] ?? '')) })),
      races,
      punishment: o.punishment,
      punishments: PUNISH_INFO,
      festival: {
        label: o.festivalDays > 0 ? `Festival under way (${o.festivalDays} day${o.festivalDays === 1 ? '' : 's'})` : o.festivalCooldown > 0 ? `Next festival in ${o.festivalCooldown} days` : `Hold a festival: ${cost} coin${this.colony.totals[Item.Ale] >= 1 ? ' and ale' : ''}`,
        enabled: o.festivalDays <= 0 && o.festivalCooldown <= 0 && this.colony.coin >= cost,
      },
    };
    this.hud.showOrder(
      info,
      (k) => {
        o.punishment = k;
        toast(this.uiRoot, `Criminals will now be punished by: ${PUNISH_INFO[k].name.toLowerCase()}.`);
        this.refreshOrder();
      },
      () => {
        const err = o.holdFestival();
        toast(this.uiRoot, err ?? 'A festival! Music, food and drink for everyone: spirits are high for three days.', true, 4000);
        this.refreshOrder();
      },
    );
  }

  private refreshJobs(): void {
    if (!this.jobsOpen) {
      this.hud.showJobs(null);
      return;
    }
    const rows: JobRow[] = this.colony.zones.map((z) => {
      const left = this.colony.harvestLeft(z);
      return {
        id: z.id,
        color: ZONE_INFO[z.kind].color,
        workers: z.workers.length,
        wanted: z.wanted,
        capacity: zoneCapacity(z),
        name: z.kind === 'farm' ? `${CROPS[z.crop].name} farm` : ZONE_INFO[z.kind].name,
        note: `${z.w}×${z.h} · ${left ? `${left} ${z.kind === 'farm' ? 'jobs' : 'left'}` : z.kind === 'farm' ? 'growing' : 'nothing to harvest'}`,
      };
    });
    for (const b of this.colony.pens()) {
      const n = this.animals.penCount(b);
      const sp = SPECIES[b.pen!.species];
      rows.push({ id: b.id, name: `${sp.name} pen`, color: 0xc8a080, workers: b.pen!.workers.length, wanted: b.pen!.wanted, capacity: 4, note: `${n.total} ${n.total === 1 ? sp.name.toLowerCase() : sp.plural.toLowerCase()} · ${Math.floor(b.pen!.feed)} feed` });
    }
    for (const b of this.colony.buildings) {
      if (!b.haul) continue;
      let held = 0;
      for (const q of b.plan?.shelves ?? []) held += this.colony.itemAmt[q.y * this.colony.W + q.x];
      rows.push({ id: b.id, name: 'Warehouse', color: 0xd8b878, workers: b.haul.workers.length, wanted: b.haul.wanted, capacity: 6, note: `Haulers · ${held} of ${(b.plan?.shelves.length ?? 0) * SHELF_CAPACITY} on the shelves` });
    }
    for (const b of this.colony.shops()) {
      const sh = b.shop!;
      if (b.kind === 'jail' || b.kind === 'barracks' || b.kind === 'training' || b.kind === 'grave') continue;
      if (b.kind === 'hospital') {
        rows.push({ id: b.id, name: 'Hospital', color: 0xe8e0d0, workers: sh.workers.length, wanted: sh.wanted, capacity: this.shopCap(b.id), note: `Physicians · ${sh.users} of ${sh.stations.length} beds taken` });
        continue;
      }
      if (b.kind === 'eatery' || b.kind === 'tavern') {
        const meals = b.kind === 'eatery' ? Math.floor(sh.made.reduce((a, v) => a + v, 0)) : Math.floor(sh.stock[Item.Ale]);
        rows.push({ id: b.id, name: BUILDINGS[b.kind].name, color: b.kind === 'eatery' ? 0xd8a868 : 0xc8884a, workers: sh.workers.length, wanted: sh.wanted, capacity: this.shopCap(b.id), note: b.kind === 'eatery' ? `Cooks · ${meals} hot meals ready` : `Keepers · ${meals} ale behind the bar` });
        continue;
      }
      if (b.kind === 'market') {
        rows.push({ id: b.id, name: 'Market', color: 0xd8a050, workers: sh.workers.length, wanted: sh.wanted, capacity: sh.wanted, note: `Stallholders · one for each stall with goods` });
        continue;
      }
      if (isStudyKind(b.kind)) {
        const cur = this.colony.research.current;
        rows.push({ id: b.id, name: BUILDINGS[b.kind].name, color: 0x8ab0e0, workers: sh.workers.length, wanted: sh.wanted, capacity: this.shopCap(b.id), note: `${b.kind === 'lab' ? 'Philosophers' : 'Scholars'} · ${cur ? techById(cur)!.name : 'nothing chosen to research'}` });
        continue;
      }
      if (b.kind === 'watch') {
        rows.push({ id: b.id, name: 'Watch house', color: 0x8aa0c0, workers: sh.workers.length, wanted: sh.wanted, capacity: this.shopCap(b.id), note: `Guards · law ${Math.round(this.order.law * 100)}% · ${this.order.wanted()} wanted` });
        continue;
      }
      if (sh.recipe === -2) {
        const left = CRAFTS.reduce((a, cr, k) => a + (cr.kind === b.kind ? sh.queue[k] : 0), 0);
        rows.push({ id: b.id, name: BUILDINGS[b.kind].name, color: 0xc89858, workers: sh.workers.length, wanted: sh.wanted, capacity: this.shopCap(b.id), note: left ? `${left} queued` : 'Nothing queued' });
        continue;
      }
      const rec = sh.recipe >= 0 ? RECIPES[sh.recipe] : null;
      rows.push({
        id: b.id,
        name: BUILDINGS[b.kind].name,
        color: rec ? 0xc89858 : 0xe0c050,
        workers: sh.workers.length,
        wanted: sh.wanted,
        capacity: this.shopCap(b.id),
        note: rec ? `${Math.floor(sh.input)} ${ITEM_NAMES[rec.input].toLowerCase()} in · ${Math.floor(this.colony.totals[rec.output])} ${ITEM_NAMES[rec.output].toLowerCase()} stored` : `${Math.floor(this.colony.coin)} coin`,
      });
    }
    const p = this.pop;
    let kids = 0;
    for (let i = 0; i < p.count; i++) if (p.alive[i] && p.age[i] < ADULT_AGE) kids++;
    const st = this.society.stats;
    const summary = `${p.aliveCount} people (${kids} children) · ${p.freeBeds()} free beds · ${this.society.foodDays().toFixed(0)} days of food · ${st.births} born, ${st.immigrants} arrived`;
    this.hud.showJobs(rows, this.pop.laborers(), (id, d) => this.changeWorkers(id, d), {
      summary,
      open: this.society.immigration,
      onToggle: () => {
        this.society.immigration = !this.society.immigration;
        toast(this.uiRoot, this.society.immigration ? 'Newcomers are welcome again.' : 'Newcomers will be turned away.');
        this.refreshJobs();
      },
    });
  }

  // ---------- the frame ----------

  /** A warning or piece of news, with a way to jump to where it happened. */
  private alert(text: string, bad: boolean, x?: number, y?: number): void {
    if (x !== undefined && y !== undefined) {
      this.lastAlert = { x, y };
      toast(this.uiRoot, text, true, bad ? 6000 : 4500, () => this.camera.centerOn(x * TILE, y * TILE));
    } else toast(this.uiRoot, text, true, bad ? 5500 : 4500);
  }

  private pickFoe(tx: number, ty: number, radius: number): ReturnType<Hostiles['byId']> {
    let best: ReturnType<Hostiles['byId']>;
    let bestD = radius * radius * 1.4;
    for (const f of this.hostiles.foes) {
      const d = (f.x - tx) ** 2 + (f.y - ty) ** 2;
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  /** The Army panel: how many full-time soldiers and reservists, training and arms, and mobilising. */
  private armyCard(): CardSpec {
    const m = this.military;
    const c = this.colony;
    const soldiers = m.soldiers().length;
    const reserve = m.reservists().length;
    const training = m.training().length;
    const room = m.barracksRoom();
    const kit = m.kit();
    const armed = [...kit.entries()].filter(([it]) => it).map(([it, n]) => `${n} ${ITEM_NAMES[it].toLowerCase()}`);
    const unarmed = kit.get(Item.None) ?? 0;
    const stored = [...WEAPONS, ...ARMOURS].filter((it) => c.totals[it] >= 1).map((it) => `${Math.floor(c.totals[it])} ${ITEM_NAMES[it].toLowerCase()}`);
    const queue: QueueRow[] = [
      {
        id: 'soldiers',
        name: `Soldiers · ${soldiers} serving`,
        icon: 'army',
        note: room ? `Full time · room for ${room} in the barracks` : lockReason(this.colony, 'barracks') ? `Barracks: ${lockReason(this.colony, 'barracks')!.toLowerCase()}` : 'Build a barracks first',
        count: m.soldiersWanted,
        warn: m.soldiersWanted > room && room ? `Only room for ${room}: build more barracks` : undefined,
        locked: room ? undefined : lockReason(this.colony, 'barracks') ? `Barracks unlock when you ${lockReason(this.colony, 'barracks')!.toLowerCase()}. Until then, every adult can be called to arms (⚔).` : 'Build a barracks first (Build ▸ Barracks)',
        onChange: (d) => this.changeArmy('soldiers', d),
      },
      {
        id: 'reserve',
        name: `Reserve · ${reserve} enlisted`,
        icon: 'training',
        note: m.groundsRoom() ? `Work as usual; ${training} training now (room for ${m.groundsRoom()})` : 'Work as usual; build training grounds to train them',
        count: m.reserveWanted,
        onChange: (d) => this.changeArmy('reserve', d),
      },
    ];
    return {
      key: 'army',
      title: 'Army',
      titleColor: '#d06a50',
      rows: [
        ['Trained', `${Math.round(m.readiness() * 100)}% on average${m.groundsRoom() ? '' : ' · no training grounds yet'}`],
        ['Arms', `${armed.length ? armed.join(', ') : 'none yet'}${unarmed ? ` · ${unarmed} with clubs` : ''}`],
        ['In store', stored.length ? stored.join(', ') : 'No weapons: queue them at a carpenter\'s workshop'],
        ['Called up', m.mobilised ? 'Mobilised: the reserve leaves work to fight' : 'Soldiers only; the reserve keeps working'],
      ],
      queue,
      buttons: [
        { label: m.mobilised ? 'Stand down reserve' : 'Mobilise reserve', onclick: () => this.toggleMobilise(), kind: m.mobilised ? undefined : 'primary' },
      ],
    };
  }

  private changeArmy(which: 'soldiers' | 'reserve', d: number): void {
    const m = this.military;
    const adults = this.pop.aliveCount;
    if (which === 'soldiers') m.soldiersWanted = Math.max(0, Math.min(m.barracksRoom(), m.soldiersWanted + d));
    else m.reserveWanted = Math.max(0, Math.min(Math.max(0, adults - m.soldiersWanted), m.reserveWanted + d));
    m.update(this.colony.today);
    this.pop.assignJobs();
    this.refreshCard();
  }

  private toggleMobilise(): void {
    const m = this.military;
    m.mobilised = !m.mobilised;
    toast(this.uiRoot, m.mobilised ? 'The reserve is mobilised: they take up arms and fight alongside the soldiers.' : 'The reserve stands down and goes back to work.', true, 3500);
    if (m.mobilised && this.pop.alarm) this.hostiles.rouse();
    this.refreshCard();
  }

  private toggleArms(): void {
    const p = this.pop;
    p.drafted = !p.drafted;
    if (p.drafted) {
      toast(this.uiRoot, p.alarm ? 'To arms! Every able adult goes out to fight.' : 'Called to arms: every able adult will fight as soon as enemies come near.', true, 4000);
      if (p.alarm) this.hostiles.rouse();
    } else {
      toast(this.uiRoot, 'Stand down: people go back to work. They will still defend themselves.', true, 3500);
      for (let i = 0; i < p.count; i++) if (p.alive[i] && p.fightTarget[i] >= 0 && this.hostiles.nearestFoe(i, 10) < 0) p.stopFight(i);
    }
    this.hud.setThreat(p.drafted, p.alarm, this.threatText());
    this.refreshCard();
  }

  private payBand(b: Band): void {
    if (!this.hostiles.pay(b)) toast(this.uiRoot, 'Not enough coin.');
    this.select(null);
  }

  private fightBand(b: Band): void {
    this.hostiles.refuse(b);
    this.select(null);
  }

  /** One line naming every danger about now. */
  private threatText(): string {
    const parts: string[] = [];
    for (const b of this.hostiles.bands) {
      const n = b.members.length;
      if (!n) continue;
      const spec = FOES[b.kind];
      const leaving = b.members.every((f) => f.mode === FoeMode.Leave);
      const what = b.kind === FoeKind.Bear ? 'Bear' : `${n} ${n === 1 ? spec.name : spec.plural}`;
      parts.push(`${what[0].toUpperCase()}${what.slice(1)}${!b.answered ? ' (demanding coin)' : leaving ? ' (leaving)' : ''}`);
    }
    if (this.disease.active) parts.push(`${this.disease.name[0].toUpperCase()}${this.disease.name.slice(1)}: ${this.disease.sickNow} sick`);
    const blight = this.colony.blightCount();
    if (blight) parts.push(`Blight: ${blight} plants`);
    return parts.length ? `⚠ ${parts.join(' · ')}` : '';
  }

  /** Tapping the threat line: answer the bandits, or look at the nearest danger. */
  private showThreat(): void {
    const waiting = this.hostiles.bands.find((b) => !b.answered && b.members.length);
    if (waiting) {
      this.select({ kind: 'band', id: waiting.id });
      const f = waiting.members[0];
      this.camera.centerOn(f.x * TILE, f.y * TILE);
      return;
    }
    const L = this.map.landing;
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (const f of this.hostiles.foes) {
      const d = (f.x - L.x) ** 2 + (f.y - L.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    if (!best && this.disease.active) {
      for (let i = 0; i < this.pop.count; i++) if (this.pop.alive[i] && this.pop.sick[i] > 0) {
        best = { x: this.pop.x[i], y: this.pop.y[i] };
        break;
      }
    }
    best ??= this.lastAlert;
    if (best) this.camera.centerOn(best.x * TILE, best.y * TILE);
  }

  private frame(): void {
    const dt = Math.min(0.25, this.app.ticker.deltaMS / 1000);
    this.time += dt;
    // Autosave every few minutes of play.
    if (this.time - this.lastSave > AUTOSAVE_SECONDS) {
      this.lastSave = this.time;
      void this.save();
    }
    // Simulate in steps no longer than SIM_STEP game seconds, so 10x stays accurate.
    let gameDt = this.clock.advance(dt);
    const date = this.clock.date;
    this.syncColonyDate();
    while (gameDt > 0) {
      const step = Math.min(SIM_STEP, gameDt);
      this.pop.update(step, date.timeOfDay, 2);
      this.animals.update(step, this.pop.x, this.pop.y, this.pop.alive);
      this.colony.growCrops(step);
      this.caravans.update(step);
      this.disease.update(step);
      this.hostiles.update(step);
      this.order.update(step);
      this.decayAcc += step;
      if (this.decayAcc >= DAY_SECONDS / 48) {
        this.colony.decay(this.decayAcc / DAY_SECONDS);
        this.decayAcc = 0;
      }
      gameDt -= step;
    }
    this.animals.newDay(date.totalDays);
    this.society.newDay(date.totalDays);
    this.caravans.newDay(date.totalDays);
    this.disease.newDay(date.totalDays);
    this.hostiles.newDay(date.totalDays);
    this.order.newDay(date.totalDays);
    const upkeep = this.colony.newDay(date.totalDays, this.pop.aliveCount);
    if (date.totalDays !== this.researchDay) {
      if (this.researchDay >= 0) {
        this.colony.research.daily();
        this.military.daily();
        this.reportSpoilage();
        this.reportNeeds();
        this.checkCamp();
      }
      this.researchDay = date.totalDays;
    }
    if (this.colony.merry !== this.wasMerry) {
      this.wasMerry = this.colony.merry;
      if (this.colony.merry) toast(this.uiRoot, 'Ale was served last night. Spirits are high: everyone works a little faster.', true, 4000);
    }
    while (this.colony.news.length) {
      const n = this.colony.news.shift()!;
      this.alert(n.text, n.bad, n.x, n.y);
    }
    if (upkeep?.short) toast(this.uiRoot, `Out of firewood: ${upkeep.short} house${upkeep.short > 1 ? 's are' : ' is'} cold tonight.`, true, 4500);

    if (date.season !== this.season) {
      this.season = date.season;
      this.hud.announceSeason(this.season, this.map.biome.winter >= 0.1);
      if (this.season === Season.Winter && this.colony.waterFrozen() && !this.colony.wells().length) {
        this.alert('The rivers have frozen over and there is no well! People will go thirsty: build wells (Build ▸ Well).', true, this.map.landing.x, this.map.landing.y);
      } else if (this.season === Season.Autumn && this.map.biome.winter >= 0.55 && !this.colony.wells().length) {
        toast(this.uiRoot, 'Rivers here freeze in winter. Dig wells before the frost, or people will go thirsty.', true, 5000);
      }
    }
    if (date.totalDays !== this.leafDay) {
      // A new day: trees turn, snow builds or melts, and the weather changes.
      this.leafDay = date.totalDays;
      this.terrain.setSeason(this.season, date.dayOfYear);
      this.rollWeather(date.totalDays, date.season);
      this.terrainSampleTimer = 1;
    }
    this.weather.update(dt, this.clock.speed, this.camera.zoom);
    this.camera.update(dt);
    this.terrain.update(this.camera.view, 6);
    const view = this.camera.view;
    const night = nightness(date.timeOfDay);
    this.colonyArt.update(dt, view, this.camera.zoom, night > 0.05);
    this.people.update(view);
    this.animalArt.update(view, night > 0.5);
    this.caravanArt.update(view);
    this.foeArt.update(view);

    // Light and shadow: the sun by day, fires, hearths and torches by night.
    this.lighting.update(this.world, date.timeOfDay, this.time);
    this.fireGlow.alpha = 0.5 + Math.sin(this.time * 9) * 0.06 + Math.sin(this.time * 23) * 0.05;
    const lights = this.lighting.active.map((light) => ({ light, level: this.lighting.level(light, this.time) * night }));
    this.shadows.update(view, sunAt(date.timeOfDay), night, lights, this.pop, this.animals, this.colonyArt.wallSegs, [...this.props, ...this.colonyArt.props, ...this.caravanArt.casters, ...this.foeArt.casters], this.world);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      if (--this.availTicks <= 0) {
        this.availTicks = 4;
        this.refreshAvailability();
      }
      this.hud.setDate(date);
      const t = this.colony.totals;
      this.hud.setStocks({ population: this.pop.aliveCount, food: this.colony.foodTotal(), wood: t[Item.Wood], stone: t[Item.Stone], coin: this.colony.coin, mood: this.order.average });
      this.hud.setGoods(
        [
          Item.Rations, Item.Grain, Item.Vegetables, Item.Meat, Item.Milk, Item.Eggs, Item.Fish, Item.Berries, Item.Fruit, Item.Fodder, Item.Wool, Item.Ale, Item.Cloth, Item.Wood, Item.Stone,
          Item.Straw, Item.Hide, Item.Leather, Item.Ore, Item.Iron, Item.Clay, Item.Bricks, Item.StrawBed, Item.WoolBed,
          Item.WoodSword, Item.Spear, Item.Bow, Item.IronSword, Item.LeatherArmor, Item.IronArmor,
        ].map((it) => ({
          key: ITEM_NAMES[it].toLowerCase(),
          name: ITEM_NAMES[it],
          amount: t[it],
          always: it === Item.Wood || it === Item.Stone || it === Item.Rations,
        })),
      );
      this.hud.setThreat(this.pop.drafted, this.pop.alarm, this.threatText());
      this.refreshCard();
      if (this.jobsOpen) this.refreshJobs();
    }
    this.researchTimer -= dt;
    if (this.researchOpen && this.researchTimer <= 0) {
      this.researchTimer = 0.6;
      this.refreshResearch();
    }
    this.orderTimer -= dt;
    if (this.orderOpen && this.orderTimer <= 0) {
      this.orderTimer = 0.6;
      this.refreshOrder();
    }
    this.worldTimer -= dt;
    if (this.worldPanel && this.worldTimer <= 0) {
      this.worldTimer = 0.5;
      this.worldPanel.refresh();
    }
    this.mapTimer -= dt;
    if (this.mapTimer <= 0) {
      this.mapTimer = 0.3;
      this.hud.minimap.draw(this.colony, { x: view.x / TILE, y: view.y / TILE, w: view.w / TILE, h: view.h / TILE }, this.hostiles.foes);
    }
    if (this.terrainSampleTimer > 0) {
      this.terrainSampleTimer -= dt;
      if (this.terrainSampleTimer <= 0 && this.terrain.pendingChunks === 0) this.hud.minimap.setTerrain((out) => this.terrain.sampleTiles(out));
      else if (this.terrainSampleTimer <= 0) this.terrainSampleTimer = 0.5;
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
    this.weather.resize(w, h);
    this.shadows.resize(w, h);
  };

  private onVisibility = (): void => {
    // Pause when the app goes to the background, so nobody starves while the phone is locked,
    // and save: the phone may close the app while it is away.
    if (document.hidden) {
      if (this.clock.speed > 0) {
        this.clock.togglePause();
        this.hud.setSpeed(0);
      }
      void this.save();
    }
  };

  private onPageHide = (): void => {
    void this.save();
  };

  // ---------- saving ----------

  /** Everything the simulation is made of, by name. Land and map are saved apart. */
  private saveRoots(): Record<string, object> {
    return {
      land: { ground: this.map.ground, feature: this.map.feature },
      clock: this.clock,
      colony: this.colony,
      pop: this.pop,
      finder: this.pop.finder,
      animals: this.animals,
      society: this.society,
      order: this.order,
      region: this.region,
      caravans: this.caravans,
      disease: this.disease,
      hostiles: this.hostiles,
      military: this.military,
      misc: this.miscState(),
      // Linked to, never saved: rebuilt from the seed.
      map: this.map,
      continent: this.region.continent,
    };
  }

  private static readonly SAVED = ['land', 'clock', 'colony', 'pop', 'finder', 'animals', 'society', 'order', 'region', 'caravans', 'disease', 'hostiles', 'military', 'misc'] as const;

  /** The game's own bits of state worth keeping. */
  private miscState(): Record<string, unknown> {
    return { season: this.season, leafDay: this.leafDay, wasMerry: this.wasMerry, researchDay: this.researchDay, campStage: this.campStage, needsTold: [...this.needsTold] };
  }

  private saving = false;
  private lastSave = 0;

  /** Saves to the phone. Quietly does nothing if a save is already under way. */
  async save(toastIt = false): Promise<boolean> {
    if (this.saving) return false;
    this.saving = true;
    try {
      const state = CODEC.snapshot(this.saveRoots(), Game.SAVED);
      const d = this.clock.date;
      await writeSave('auto', {
        version: SAVE_VERSION,
        meta: { name: this.region.continent.provinceAt(this.settings.site.x, this.settings.site.y)?.name ?? 'Your settlement', date: `${SEASON_NAMES[d.season]}, year ${d.year}`, people: this.pop.aliveCount, savedAt: Date.now() },
        settings: this.settings,
        state,
      });
      this.lastSave = this.time;
      if (toastIt) toast(this.uiRoot, 'Saved. The game also saves itself every few minutes and when you leave the app.');
      return true;
    } catch (e) {
      console.error('save failed', e);
      if (toastIt) toast(this.uiRoot, `Could not save: ${(e as Error).message}`, true, 5000);
      return false;
    } finally {
      this.saving = false;
    }
  }

  private loadState(state: Record<string, Record<string, unknown>>): void {
    const roots = this.saveRoots();
    const misc = roots.misc as Record<string, unknown>;
    CODEC.restore(state, roots);
    this.season = misc.season as Season;
    this.leafDay = misc.leafDay as number;
    this.wasMerry = misc.wasMerry as boolean;
    this.researchDay = misc.researchDay as number;
    const stage = (misc.campStage as number | undefined) ?? 0;
    if (stage > 0) this.advanceCamp(stage as 1 | 2, true);
    for (const n of (misc.needsTold as string[] | undefined) ?? []) this.needsTold.add(n);
  }

  destroy(): void {
    this.app.ticker.remove(this.tick);
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
    this.camera.dragTool = null;
    this.closeWorld();
    this.hud.destroy();
    this.app.stage.removeChildren();
    this.camera.grab = null;
    this.terrain.container.destroy({ children: true, texture: true, textureSource: true });
    this.world.destroy({ children: true });
    this.lighting.destroy();
  }
}

/** The classes that live inside the saved state. Append only: the index is what is saved. */
/** The tool that builds each service the town expects. */
const SERVICE_TOOL: Record<string, string> = { graveyard: 'grave', eatery: 'eatery', tavern: 'tavern', market: 'market', hospital: 'hospital', bathhouse: 'bath' };

const CODEC = new SaveCodec([RngClass, Research, GameClock, PathFinder]);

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
