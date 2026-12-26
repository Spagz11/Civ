import { SEASON_NAMES, SPEEDS, Season, formatTimeOfDay, type CalendarDate } from '../sim/time';
import { h, toast } from './dom';
import { Minimap } from './minimap';

export type Tool = 'house' | 'pen' | 'trade' | 'brewery' | 'weaver' | 'watch' | 'jail' | 'store' | 'library' | 'lab' | 'torch' | 'well' | 'carpenter' | 'tannery' | 'smithy' | 'kiln' | 'barracks' | 'training' | 'bath' | 'market' | 'eatery' | 'tavern' | 'hospital' | 'grave' | 'flowers' | 'statue' | 'fountain' | 'road' | 'paved' | 'stockpile' | 'farm' | 'logging' | 'gathering' | 'quarry' | 'fishing' | 'remove';

export interface Stocks {
  population: number;
  food: number;
  wood: number;
  stone: number;
  coin: number;
  /** Average happiness, 0 to 1. */
  mood: number;
}

/** The Happiness & law panel's contents. */
export interface OrderInfo {
  mood: number;
  moodWord: string;
  moodColor: string;
  law: number;
  lawWord: string;
  /** Guards, crime and jail in a line or two. */
  summary: string;
  riot: string | null;
  factors: Array<[string, number]>;
  races: Array<{ name: string; color: string; count: number; mood: number; moodColor: string; note: string }>;
  punishment: number;
  punishments: Array<{ name: string; text: string }>;
  festival: { label: string; enabled: boolean };
  /** Services the town expects as it grows. */
  services: Array<{ name: string; at: number; have: boolean; due: boolean; lock: string | null }>;
}

/** The Research panel's contents. */
export interface ResearchInfo {
  summary: string;
  current: { name: string; progress: number; cost: number; eta: string } | null;
  banked: number;
  branches: Array<{
    name: string;
    color: string;
    techs: Array<{ id: string; name: string; tier: number; cost: number; text: string; state: 'done' | 'current' | 'open' | 'locked'; needs: string }>;
  }>;
}

export interface GoodsRow {
  /** Shown even when there are none. */
  always?: boolean;
  key: string;
  name: string;
  amount: number;
}

/** A card about whatever was tapped: a person, a tile, a zone, a building site, a house. */
export interface CardSpec {
  /** Same key = refresh the contents in place, keeping the buttons. */
  key: string;
  title: string;
  titleColor?: string;
  rows?: Array<[string, string | HTMLElement]>;
  bars?: Array<[string, number, string]>;
  buttons?: Array<{ label: string; onclick: () => void; kind?: 'danger' | 'primary' }>;
  /** A scrolling list of things to make, each with − and + to change how many are queued. */
  queue?: QueueRow[];
  onClose?: () => void;
}

export interface QueueRow {
  id: string;
  name: string;
  /** Goods icon key. */
  icon: string;
  note: string;
  count: number;
  /** Why it can't be made yet (research), or undefined. */
  locked?: string;
  /** Short warning, such as missing materials. */
  warn?: string;
  /** A small button beside the name, such as a market stall's choice of goods. */
  pick?: { label: string; onClick: () => void };
  onChange: (delta: number) => void;
}

/** A choice in a picker overlay. */
export interface PickOption {
  icon?: string;
  label: string;
  note?: string;
  active?: boolean;
  onClick: () => void;
}

export interface PeopleInfo {
  summary: string;
  open: boolean;
  onToggle: () => void;
}

export interface JobRow {
  id: number;
  name: string;
  color: number;
  workers: number;
  wanted: number;
  capacity: number;
  note: string;
}

const SEASON_COLORS = ['#8fc25a', '#d9c441', '#d9792e', '#c8dceb'];

/** Pixel icons as tiny SVGs: each string row is one pixel row. */
function icon(rows: string[], colors: Record<string, string>, cls = 'ico'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${rows[0].length} ${rows.length}`);
  svg.setAttribute('class', cls);
  svg.setAttribute('shape-rendering', 'crispEdges');
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', '1');
      r.setAttribute('height', '1');
      r.setAttribute('fill', colors[ch]);
      svg.append(r);
    });
  });
  return svg;
}

const ICONS: Record<string, (cls?: string) => SVGSVGElement> = {
  pop: (c) => icon(['..aa..', '..aa..', '.bbbb.', '.bbbb.', '..bb..', '..cc..'], { a: '#e0b48a', b: '#a07a50', c: '#5c4229' }, c),
  food: (c) => icon(['..a...', '.aba..', '.abba.', 'abbbba', 'abbbba', '.aaaa.'], { a: '#8a5a22', b: '#d9a441' }, c),
  wood: (c) => icon(['......', 'aaaaab', 'aaaaab', 'cccccb', 'aaaaab', '......'], { a: '#7a5532', b: '#c9a06a', c: '#5a3c22' }, c),
  stone: (c) => icon(['......', '..aa..', '.abba.', 'abbbca', 'acccca', '......'], { a: '#55514b', b: '#9a958b', c: '#706b63' }, c),
  coin: (c) => icon(['.aaaa.', 'abbbba', 'abccba', 'abccba', 'abbbba', '.aaaa.'], { a: '#8a6a1a', b: '#e0c050', c: '#b8952a' }, c),
  rations: (c) => icon(['.ab...', 'aaab..', 'aaab..', 'abbb..', '..ab..', '.aaab.'].map((r) => r), { a: '#d6c08e', b: '#a8925e' }, c),
  berries: (c) => icon(['..b...', '.bab..', 'baab.b', '.bb.ba', '...bb.', '......'], { a: '#e05060', b: '#9a2a3a' }, c),
  fruit: (c) => icon(['...c..', '..bc..', '.baab.', '.aaab.', '.abbb.', '..bb..'], { a: '#e08a2a', b: '#b8502a', c: '#5a8a3a' }, c),
  house: (c) => icon(['....aa....', '...abba...', '..abbbba..', '.abbbbbba.', 'abbbbbbbba', '.cccccccc.', '.cdccceec.', '.cdccceec.', '.cdcccccc.', '.cdcccccc.'], { a: '#4a2e1a', b: '#b0603a', c: '#c8a878', d: '#4a2e1a', e: '#e8d070' }, c),
  stockpile: (c) => icon(['..........', '...aaaa...', '...abba...', '...abba...', '...aaaa...', 'aaaa.aaaa.', 'abba.abba.', 'abba.abba.', 'aaaa.aaaa.', '..........'], { a: '#5a3e22', b: '#c8a060' }, c),
  logging: (c) => icon(['...aa.....', '..aaaa....', '.aabaaa...', '.aaaaba...', '..aaaa..c.', '...dd..ccc', '...dd...e.', '...dd..e..', '..dddde...', '..........'], { a: '#4a8a32', b: '#8ac85a', c: '#c8c8d0', d: '#7a5030', e: '#a07a50' }, c),
  gathering: (c) => icon(['...b.b....', '..bab.b...', '..baabab..', '...bbbb...', 'eeeeeeeee.', 'efefefefe.', '.efefefe..', '.eeeeeee..', '..........', '..........'], { a: '#e05060', b: '#a02a3a', e: '#6a4a2a', f: '#c8a060' }, c),
  quarry: (c) => icon(['..aaaa....', '.a.bb.a...', '....b.....', '....b.....', '....b.....', '....b.cc..', '...ccccdc.', '..cccdddc.', '.ccdddddc.', '..........'], { a: '#c8c8d0', b: '#8a6038', c: '#a8a39a', d: '#6a665e' }, c),
  jobs: (c) => icon(['...aa.....', '...aa..c..', '..bbbb.c..', '.bbbbbbc..', '.b.bb..c..', '...bb.....', '...dd.....', '..d..d....', '..d..d....', '..........'], { a: '#e0b48a', b: '#5a7ab0', c: '#c8c8d0', d: '#3a2a1a' }, c),
  grain: (c) => icon(['.a.a..', 'abab.a', '.bab.b', '..ccb.', '..c...', '.cc...'], { a: '#e8c860', b: '#c89838', c: '#8a9a3a' }, c),
  fish: (c) => icon(['......', '.aaab.', 'abcbba', '.aaab.', '......', '......'].map((r) => r), { a: '#6a8aa0', b: '#b8d0dc', c: '#1a1a1a' }, c),
  farm: (c) => icon(['....a.a...', '...aba.a..', '....ab.ba.', '...a.ba.a.', '....cb.c..', '.....cc...', '.....c....', '....cc....', 'dddddddddd', 'eeeeeeeeee'], { a: '#e8c860', b: '#c89838', c: '#8a9a3a', d: '#7a5636', e: '#553820' }, c),
  fishing: (c) => icon(['..........', '......a...', '.aaaaab.a.', 'abbbbbbaa.', 'abcbbbbaa.', '.aaaaab.a.', '......a...', '..........', 'dddddddddd', '.dd..dd..d'], { a: '#6a8aa0', b: '#b8d0dc', c: '#1a1a1a', d: '#4a90c8' }, c),
  torch: (c) => icon(['....aa....', '...abba...', '...abca...', '....bb....', '....dd....', '...dddd...', '....ee....', '....ee....', '....ee....', '...ffff...'], { a: '#d85a18', b: '#f8b030', c: '#fff0b0', d: '#3a3634', e: '#5a3a20', f: '#6a665e' }, c),
  build: (c) => icon(['.aaaa.....', 'aaaaab....', '.aab......', '...bc.....', '....bc....', '.....bc...', '......bc..', '.......bc.', '........b.', '..........'], { a: '#b8b8c0', b: '#8a5a30', c: '#5a3a20' }, c),
  zones: (c) => icon(['aa.aa.aa..', 'a.......a.', '..bbbbb...', 'a.bbbbb.a.', 'a.bbbbb.a.', '..bbbbb...', 'a.......a.', 'aa.aa.aa..', '..........', '..........'], { a: '#e8d070', b: '#7fbf4a' }, c),
  vegetables: (c) => icon(['..b...', '.bab..', 'aaaa..', 'aaaac.', '.aac..', '...c..'], { a: '#6a8a4a', b: '#8aa060', c: '#c86a2a' }, c),
  meat: (c) => icon(['......', '.aab..', 'abbba.', 'abcba.', '.aaa..', '......'], { a: '#8a2a22', b: '#b8483a', c: '#e8d0b8' }, c),
  milk: (c) => icon(['.aa...', 'abba..', 'acca..', 'acca..', '.dd...', '......'], { a: '#6a5a48', b: '#f0ece0', c: '#a88a68', d: '#4a3e30' }, c),
  eggs: (c) => icon(['......', '.a.b..', 'abab..', 'cccccc', '.cccc.', '......'], { a: '#f0e8d8', b: '#d8b890', c: '#8a6a3a' }, c),
  fodder: (c) => icon(['abaaba', 'aacaab', 'baaaca', 'acabaa', 'dddddd', '......'], { a: '#c8b060', b: '#a89040', c: '#e0cc80', d: '#6a5a2a' }, c),
  wool: (c) => icon(['.aba..', 'abaab.', 'aabaa.', '.ccc..', '......', '......'], { a: '#e8e0d0', b: '#c8c0b0', c: '#9a9080' }, c),
  pen: (c) => icon(['..........', 'a.a.a.a.a.', 'bbbbbbbbb.', 'a.......a.', 'a..cc...a.', 'a.cccc..a.', 'a..dd...a.', 'bbbbbbbbb.', 'a.a.a.a.a.', '..........'], { a: '#6a4e34', b: '#9a7a54', c: '#c8a080', d: '#3a2a1a' }, c),
  ale: (c) => icon(['.aaa..', 'bcccb.', 'adcda.', 'bcccb.', 'adcda.', '.bbb..'], { a: '#5a3a20', b: '#3e2814', c: '#9a6a3c', d: '#7a7068' }, c),
  cloth: (c) => icon(['......', '.aaaab', 'acaacb', 'aaaabb', 'dddddd', '......'], { a: '#9a4a3a', b: '#6a2e24', c: '#c8a060', d: '#3e2a1e' }, c),
  trade: (c) => icon(['....a.....', '.aaaaaaa..', '.a..a..a..', 'bbb.a.bbb.', '.b..a..b..', '....a.....', '...ccc....', '..ccccc...', 'dddddddddd', '..........'], { a: '#a8a39a', b: '#e0c050', c: '#7a5532', d: '#4a2e1a' }, c),
  brewery: (c) => icon(['..........', '..aaaaaa..', '.abbbbbba.', '.accccdca.', '.abbbbbba.', '.accccdca.', '.abbbbbba.', '..aaaaaa..', 'eeeeeeeeee', '..........'], { a: '#3e2814', b: '#8a5a32', c: '#6a4426', d: '#a8a39a', e: '#4a2e1a' }, c),
  weaver: (c) => icon(['aaaaaaaaaa', 'a.b.b.b.ba', 'a.b.b.b.ba', 'acccccccca', 'adddddddda', 'acccccccca', 'aaaaaaaaaa', 'e........e', 'e........e', '..........'], { a: '#5a3e26', b: '#d8ccae', c: '#9a4a3a', d: '#c8a060', e: '#3a2a1a' }, c),
  world: (c) => icon(['...aaaa...', '..abbcca..', '.abbbccba.', 'abbccbbbba', 'abccbbccba', 'abbbbbccba', 'abccbbbbba', '.abbbccba.', '..abbbba..', '...aaaa...'], { a: '#3a2a1a', b: '#4a7a8a', c: '#8a9a52' }, c),
  mood: (c) => icon(['.aaaa.', 'abbbba', 'acbbca', 'abbbba', 'abccba', '.aaaa.'], { a: '#8a6a1a', b: '#e0c050', c: '#3a2a10' }, c),
  order: (c) => icon(['....a.....', '..aaaaaa..', '.b..a...b.', 'bbb.a..bbb', 'ccc.a..ccc', '....a.....', '....a.....', '....a.....', '..aaaaa...', '.ddddddd..'], { a: '#c8a050', b: '#8a6a3a', c: '#e0c050', d: '#5a4226' }, c),
  watch: (c) => icon(['....aa....', '...abba...', '..abbbba..', '.abbbbbba.', 'cccccccccc', '.d.eeee.d.', '.dfe..efd.', '.dfe..efd.', '.d.eeee.d.', 'dddddddddd'], { a: '#3a2a1a', b: '#6a6a72', c: '#4a2e1a', d: '#8a8478', e: '#b8b8c0', f: '#a03a2a' }, c),
  store: (c) => icon(['aaaaaaaaaa', 'a.b.bc.b.a', 'addddddd.a', 'a.e.bb.f.a', 'addddddd.a', 'a.c.f.ee.a', 'addddddd.a', 'a.bb.c.f.a', 'addddddd.a', 'aaaaaaaaaa'], { a: '#3a2a1a', b: '#c8a060', c: '#8a5a32', d: '#7a5634', e: '#a8a39a', f: '#6a8a4a' }, c),
  jail: (c) => icon(['aaaaaaaaaa', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'abcbcbcbca', 'aaaaaaaaaa'], { a: '#5a5650', b: '#2a2622', c: '#9a958a' }, c),
  research: (c) => icon(['..........', '.aaa..aaa.', 'abbbaabbba', 'abccabccba', 'abbbabbbba', 'abccabccba', 'abbbabbbba', 'aaaaaaaaaa', '....dd....', '..........'], { a: '#5a3a22', b: '#e8dcc0', c: '#8a7a64', d: '#8a3a2e' }, c),
  library: (c) => icon(['aaaaaaaaaa', 'abcdbecdba', 'abcdbecdba', 'aaaaaaaaaa', 'aebcdbdcea', 'aebcdbdcea', 'aaaaaaaaaa', 'acdbebcdba', 'acdbebcdba', 'aaaaaaaaaa'], { a: '#4a3020', b: '#8a3a2e', c: '#3e5a7a', d: '#6a7a3a', e: '#a8884a' }, c),
  lab: (c) => icon(['...aaa....', '....b.....', '....b.....', '...abba...', '..abccba..', '.abccccba.', '.acccdcca.', '.accccdca.', '..aaaaaa..', '..........'], { a: '#3a4a4a', b: '#c8d8d8', c: '#5aa87a', d: '#c8f0d0' }, c),
  flowers: (c) => icon(['..........', '.a....b...', 'aca..bdb..', '.a.e..b.a.', '..e.e.eaca', '.ee.ee.ea.', '..eee.ee..', 'ffffffffff', 'fggfgggfgf', 'ffffffffff'], { a: '#d84a5a', b: '#e8c040', c: '#fff0b0', d: '#a85a20', e: '#4a8a3a', f: '#5a3e26', g: '#3a2a1a' }, c),
  statue: (c) => icon(['....aa....', '...abba...', '...abba...', '..aabbaa..', '.ab.bb.ba.', '...abba...', '...ab.a...', '..aaaaaa..', '.acccccca.', '.aaaaaaaa.'], { a: '#3a3634', b: '#c8c4b8', c: '#8a857c' }, c),
  fountain: (c) => icon(['....b.....', '...bcb....', '..b.c.b...', '.aaaaaaaa.', 'adddcdddda', 'addeceedda', 'adddddddda', '.aaaaaaaa.', '..ffffff..', '..........'], { a: '#5a5650', b: '#a8d8f0', c: '#e8f4ff', d: '#3a6a8a', e: '#5a8aa8', f: '#2a2624' }, c),
  well: (c) => icon(['.aaaaaaaa.', '.a......a.', '.a..bb..a.', '.a..c...a.', '.a..d...a.', 'eeeeeeeeee', 'effgggffe.', 'efggggggfe', 'effgggffe.', 'eeeeeeeeee'], { a: '#5a3e26', b: '#8a6440', c: '#c8c0a8', d: '#6a5a48', e: '#5a5650', f: '#9a958a', g: '#3a6a8a' }, c),
  straw: (c) => icon(['a.b.a.', '.aba.b', 'ab.aba', '.ccccc', 'ab.aba', 'a.b.a.'], { a: '#e0cc80', b: '#b89a48', c: '#8a6a2a' }, c),
  hides: (c) => icon(['a....a', 'abbbba', '.bccb.', '.bccb.', 'abbbba', 'a....a'], { a: '#7a5432', b: '#b08458', c: '#c8986a' }, c),
  leather: (c) => icon(['......', 'aaaaab', 'acccab', 'aaaabb', 'dddddd', '......'], { a: '#8a5a30', b: '#5a3a1a', c: '#b07a48', d: '#3e2a1a' }, c),
  'iron ore': (c) => icon(['......', '..aa..', '.abca.', 'abbbca', 'acbbba', '......'], { a: '#4a4440', b: '#7a706a', c: '#b8784a' }, c),
  iron: (c) => icon(['......', '..aaab', '.aaabb', 'acccb.', 'dddd..', '......'], { a: '#9a9aa4', b: '#5a5a62', c: '#c8c8d0', d: '#3a3a42' }, c),
  clay: (c) => icon(['......', '..aa..', '.abba.', 'abbbba', 'aaaaaa', '......'], { a: '#7a4a30', b: '#a86a48' }, c),
  bricks: (c) => icon(['aaabbb', 'cccccc', 'bbaaab', 'cccccc', 'aaabbb', 'cccccc'], { a: '#a8603e', b: '#8e4e30', c: '#4a3026' }, c),
  'wooden swords': (c) => icon(['.....a', '....ab', '...ab.', 'c.ab..', '.cb...', 'c.c...'], { a: '#c8a070', b: '#8a6038', c: '#5a3a20' }, c),
  spears: (c) => icon(['....aa', '....ba', '...c..', '..c...', '.c....', 'c.....'], { a: '#c8c8d0', b: '#8a8a92', c: '#8a6038' }, c),
  bows: (c) => icon(['.aa...', 'a..b..', 'a...b.', 'a...b.', 'a..b..', '.aa...'], { a: '#8a6038', b: '#e8e0d0' }, c),
  'iron swords': (c) => icon(['.....a', '....ab', '...ab.', 'c.ab..', '.cb...', 'c.c...'], { a: '#e8e8f0', b: '#9a9aa4', c: '#6a4a2c' }, c),
  'leather armour': (c) => icon(['a....a', 'aabbaa', '.abba.', '.abba.', '.aaaa.', '......'], { a: '#8a5a30', b: '#b07a48' }, c),
  'iron armour': (c) => icon(['a....a', 'aabbaa', '.abba.', '.abba.', '.aaaa.', '......'], { a: '#6a6a72', b: '#b8b8c0' }, c),
  'straw beds': (c) => icon(['......', 'abbbbb', 'abbbbb', 'cccccc', 'c....c', '......'], { a: '#e8e0d0', b: '#d8c070', c: '#6a4a2a' }, c),
  'wool beds': (c) => icon(['......', 'abbbbb', 'abbbbb', 'cccccc', 'c....c', '......'], { a: '#f0ece0', b: '#7a4034', c: '#4a2e1a' }, c),
  army: (c) => icon(['.......a..', '......ab..', '.....ab...', '.cc.ab....', '.cddb.....', '.cdddc....', '.cdddc....', '..cdc.....', '...c......', '..........'], { a: '#e8e8f0', b: '#9a9aa4', c: '#5a3a20', d: '#a03a2a' }, c),
  barracks: (c) => icon(['aaaaaaaaaa', 'abbbbbbbba', 'ab.c.c.cba', 'ab.d.d.dba', 'ab.d.d.dba', 'ab.e.e.eba', 'abbbbbbbba', 'abbbffbbba', 'abbbffbbba', 'aaaaaaaaaa'], { a: '#3a2a1a', b: '#6a4a2c', c: '#c8c8d0', d: '#8a8a92', e: '#5a3a20', f: '#2a1c12' }, c),
  market: (c) => icon(['..........', '.abababab.', 'abababab.a', '.cccccccc.', '.c......c.', '.dddddddd.', '.deefggd..', '.dddddddd.', '.c......c.', '..........'], { a: '#a83a2e', b: '#d8c8a0', c: '#4a3420', d: '#8a6440', e: '#c8a040', f: '#6a8a3a', g: '#8a3a2e' }, c),
  road: (c) => icon(['..ab..ba..', '..ab..ba..', '..abccba..', '..ab..ba..', '..abccba..', '..ab..ba..', '..abccba..', '..ab..ba..', '..abccba..', '..ab..ba..'], { a: '#3a5a2a', b: '#7a6448', c: '#5e5038' }, c),
  paved: (c) => icon(['.aaaaaaaa.', '.bcbcbcbc.', '.aaaaaaaa.', '.cbcbcbcb.', '.aaaaaaaa.', '.bcbcbcbc.', '.aaaaaaaa.', '.cbcbcbcb.', '.aaaaaaaa.', '.bcbcbcbc.'], { a: '#4a4640', b: '#8a857c', c: '#77726a' }, c),
  bath: (c) => icon(['....e.e...', '...e.e....', '....e.e...', '.aaaaaaaa.', 'abcccccdba', 'abcfccccba', 'abccccccba', '.abbbbbba.', '..a....a..', '..........'], { a: '#3a2a1a', b: '#8a6440', c: '#5a8a9c', d: '#d8e4e8', e: '#c8d0d4', f: '#7aa8b8' }, c),
  eatery: (c) => icon(['....a.a...', '...a.a....', '....a.a...', '..bbbbbb..', '.bccccccb.', '.bcdcedcb.', '.bccccccb.', '..bbbbbb..', 'ffffffffff', '.g......g.'], { a: '#c8d0d4', b: '#5a3e26', c: '#c8a060', d: '#a8603e', e: '#6a8a3a', f: '#7a5634', g: '#4a2e1a' }, c),
  tavern: (c) => icon(['..........', '.aaa..aaa.', 'abbbaabbba', 'accca.ccca', 'adddaadddb', 'adddaaddda', 'adddaaddda', '.aaa..aaa.', 'eeeeeeeeee', '.f......f.'], { a: '#5a3a20', b: '#f0e8d0', c: '#e8c860', d: '#c89a3a', e: '#7a5634', f: '#4a2e1a' }, c),
  hospital: (c) => icon(['aaaaaaaaaa', 'abbbbbbbba', 'abbbccbbba', 'abbbccbbba', 'abccccccba', 'abccccccba', 'abbbccbbba', 'abbbccbbba', 'abbbbbbbba', 'aaaaaaaaaa'], { a: '#5a3e26', b: '#e8e0d0', c: '#b03a2e' }, c),
  grave: (c) => icon(['..........', '...aaaa...', '..abbbba..', '..abcbba..', '..abbbba..', '..abcccba.', '..abbbba..', '.dddddddd.', 'deeeeeeeed', '.dddddddd.'], { a: '#4a4640', b: '#9a958a', c: '#6a665e', d: '#4a6a2a', e: '#6a5038' }, c),
  city: (c) => icon(['....a.....', '...aba....', '..abbba...', '.abbbbba..', 'acccccccca', '.cdcccdcc.', '.cdcccdcc.', '.ccceeccc.', '.ccceeccc.', 'ffffffffff'], { a: '#5a3a22', b: '#a05a3a', c: '#c8a878', d: '#4a5a6a', e: '#4a2e1a', f: '#6a5a48' }, c),
  training: (c) => icon(['a.a.a.a.a.', 'bbbbbbbbbb', 'a..ccc...a', 'a.cdddc..a', 'a..cdc.e.a', 'a...f.eee.', 'a...f..e.a', 'a...f....a', 'bbbbbbbbbb', 'a.a.a.a.a.'], { a: '#5a3e26', b: '#7a5634', c: '#a88a3a', d: '#d8c070', e: '#c83a2a', f: '#5a3e26' }, c),
  carpenter: (c) => icon(['..........', '.aaaa.....', '.abba.....', '..cc......', '..cc......', 'dddddddddd', 'deeeeeeeed', 'd.d....d.d', 'd.d....d.d', '..........'], { a: '#5a5a62', b: '#b8b8c0', c: '#8a6038', d: '#4a2e1a', e: '#a47c4e' }, c),
  tannery: (c) => icon(['..........', '.aaaaaaaa.', '.abbbbbba.', '.abccccba.', '.abccccba.', '.abbbbbba.', 'ddaaaaaadd', 'deeeeeeeed', 'deeeeeeeed', 'dddddddddd'], { a: '#5a3e26', b: '#c8986a', c: '#b08458', d: '#5a5650', e: '#4a2e14' }, c),
  smithy: (c) => icon(['..........', '......a...', '.....aba..', '..cccccc..', '.cddddddc.', 'ccddddddc.', '...cddc...', '...cddc...', '..eeeeee..', '..eeeeee..'], { a: '#e86a18', b: '#ffd070', c: '#2a2a30', d: '#6a6a72', e: '#6a4a2c' }, c),
  kiln: (c) => icon(['...aaaa...', '..abbbba..', '.abcbbcba.', '.abbbbbba.', 'abbcbbcbba', 'abbbddbbba', 'abbdeedbba', 'abbdeedbba', 'aaaaaaaaaa', '..........'], { a: '#4a3026', b: '#a05a3a', c: '#7a4028', d: '#2a1c14', e: '#e8822a' }, c),
  industry: (c) => icon(['.aaaaa....', '.abbba....', '.aaaaa....', '...c......', '...c...d..', '...c..ded.', '...c.deeed', '...cdeeed.', '...ddeed..', '....dd....'], { a: '#3a3a42', b: '#9a9aa4', c: '#8a6038', d: '#5a3e26', e: '#c89a5a' }, c),
  remove: (c) => icon(['aa......aa', 'aaa....aaa', '.aaa..aaa.', '..aaaaaa..', '...aaaa...', '...aaaa...', '..aaaaaa..', '.aaa..aaa.', 'aaa....aaa', 'aa......aa'], { a: '#d8604a' }, c),
};

/** A pixel icon by name, for other panels. */
export const goodIcon = (key: string, cls?: string): SVGSVGElement => (ICONS[key] ?? ICONS.food)(cls);

type SubKind = 'city' | 'build' | 'industry' | 'zones';
type Entry = { tool: Tool | 'jobs' | SubKind | 'world' | 'order' | 'research' | 'army'; label: string };
const TOOL_LIST: Entry[] = [
  { tool: 'city', label: 'City' },
  { tool: 'build', label: 'Build' },
  { tool: 'industry', label: 'Industry' },
  { tool: 'zones', label: 'Zones' },
  { tool: 'stockpile', label: 'Stockpile' },
  { tool: 'jobs', label: 'Jobs' },
  { tool: 'army', label: 'Army' },
  { tool: 'order', label: 'Order' },
  { tool: 'research', label: 'Research' },
  { tool: 'world', label: 'World' },
  { tool: 'remove', label: 'Remove' },
];
const SUBMENUS: Record<SubKind, Array<{ tool: Tool; label: string }>> = {
  industry: [
    { tool: 'pen', label: 'Pen' },
    { tool: 'trade', label: 'Trading' },
    { tool: 'brewery', label: 'Brewery' },
    { tool: 'weaver', label: 'Weaver' },
    { tool: 'carpenter', label: 'Carpenter' },
    { tool: 'tannery', label: 'Tannery' },
    { tool: 'smithy', label: 'Smithy' },
    { tool: 'kiln', label: 'Kiln' },
  ],
  city: [
    { tool: 'house', label: 'House' },
    { tool: 'eatery', label: 'Eatery' },
    { tool: 'tavern', label: 'Tavern' },
    { tool: 'bath', label: 'Bathhouse' },
    { tool: 'hospital', label: 'Hospital' },
    { tool: 'grave', label: 'Graveyard' },
    { tool: 'well', label: 'Well' },
    { tool: 'market', label: 'Market' },
    { tool: 'flowers', label: 'Flowers' },
    { tool: 'statue', label: 'Statue' },
    { tool: 'fountain', label: 'Fountain' },
  ],
  build: [
    { tool: 'store', label: 'Warehouse' },
    { tool: 'watch', label: 'Watch' },
    { tool: 'barracks', label: 'Barracks' },
    { tool: 'training', label: 'Training' },
    { tool: 'jail', label: 'Jail' },
    { tool: 'library', label: 'Library' },
    { tool: 'lab', label: 'Lab' },
    { tool: 'road', label: 'Road' },
    { tool: 'paved', label: 'Stone road' },
    { tool: 'torch', label: 'Torch' },
  ],
  zones: [
    { tool: 'farm', label: 'Farm' },
    { tool: 'logging', label: 'Logging' },
    { tool: 'gathering', label: 'Forage' },
    { tool: 'quarry', label: 'Quarry' },
    { tool: 'fishing', label: 'Fishing' },
  ],
};

export interface HudCallbacks {
  onSpeed: (speed: number) => void;
  onNewGame: () => void;
  onSave: () => void;
  onTool: (tool: Tool | null) => void;
  onJobs: (open: boolean) => void;
  onWorld: () => void;
  onJump: (tileX: number, tileY: number) => void;
  /** Call to arms on or off. */
  onArms: () => void;
  /** The Army panel. */
  onArmy: () => void;
  /** The threat line was tapped: show where the trouble is. */
  onThreat: () => void;
  /** Open or close the Happiness & law panel. */
  onOrder: (open: boolean) => void;
  /** Open or close the Research panel. */
  onResearch: (open: boolean) => void;
}

/**
 * The in-game interface, dark and compact so the land gets the screen: stat chips and the
 * date top-left, speed top-center, the minimap and stored goods top-right, building and zone
 * tools along the bottom, and a card for whatever was tapped.
 */
export class Hud {
  readonly root: HTMLElement;
  readonly minimap: Minimap;
  private readonly seasonEl: HTMLElement;
  private readonly dateEl: HTMLElement;
  private readonly dot: HTMLElement;
  private readonly statEls: Record<keyof Stocks, HTMLElement>;
  private readonly speedBtns: HTMLButtonElement[];
  private readonly armsBtn: HTMLButtonElement;
  private readonly threatEl: HTMLButtonElement;
  private threatText = '';
  private readonly toolBtns = new Map<string, HTMLButtonElement>();
  private readonly toolbar: HTMLElement;
  private readonly placeBar: HTMLElement;
  private readonly goodsList: HTMLElement;
  private readonly goodsEls = new Map<string, HTMLElement>();
  private goodsOpen = true;
  private sheet: HTMLElement | null = null;
  private sheetKey = '';
  private menuSheet: HTMLElement | null = null;
  private jobsSheet: HTMLElement | null = null;
  private jobsIds = '';
  private orderSheet: HTMLElement | null = null;
  private researchSheet: HTMLElement | null = null;
  private researchSig = '';
  private moodChip!: HTMLElement;
  private sub: HTMLElement | null = null;
  private subKind: SubKind | null = null;

  constructor(parent: HTMLElement, mapW: number, mapH: number, private readonly cb: HudCallbacks) {
    this.root = h('div', { class: 'hud' });

    // ---- top-left: date and stats ----
    this.dot = h('span', { class: 'season-dot' });
    this.seasonEl = h('span', { class: 'v' });
    this.dateEl = h('span', { class: 'l' });
    const datechip = h('button', { class: 'chip date', onclick: () => toast(parent, 'A day lasts 10 minutes at 1× speed. 5 days make a month, 3 months a season.') }, this.dot, this.seasonEl, this.dateEl);
    this.statEls = {} as Record<keyof Stocks, HTMLElement>;
    const stat = (key: keyof Stocks, ic: string, msg: string): HTMLElement => {
      const v = h('span', { class: 'v' }, '0');
      this.statEls[key] = v;
      return h('button', { class: 'chip', onclick: () => toast(parent, msg) }, ICONS[ic](), v);
    };
    const chips = h(
      'div',
      { class: 'chips' },
      datechip,
      stat('population', 'pop', 'Population: everyone living in your settlement.'),
      stat('food', 'food', 'Food in storage. Each person eats about one a day.'),
      stat('wood', 'wood', 'Wood in storage, for building.'),
      stat('stone', 'stone', 'Stone in storage, for building.'),
      stat('coin', 'coin', 'Coin in the treasury. Earn it by selling goods to caravans at a trading post.'),
    );
    // Happiness: tap for the Happiness & law panel.
    const moodV = h('span', { class: 'v' }, '0%');
    this.statEls.mood = moodV;
    this.moodChip = h('button', { class: 'chip mood', onclick: () => cb.onOrder(!this.orderSheet) }, ICONS.mood(), moodV);
    chips.append(this.moodChip);

    // ---- top-center: speed ----
    this.speedBtns = SPEEDS.map((sp) => {
      const b = h('button', { class: 'spd', onclick: () => cb.onSpeed(sp) }, sp === 0 ? '❚❚' : `${sp}×`) as HTMLButtonElement;
      b.dataset.speed = String(sp);
      return b;
    });
    this.armsBtn = h('button', { class: 'spd arms', title: 'Call to arms', onclick: () => cb.onArms() }, '⚔') as HTMLButtonElement;
    const speeds = h('div', { class: 'speeds' }, ...this.speedBtns, h('span', { class: 'spd-sep' }), this.armsBtn);
    this.threatEl = h('button', { class: 'threat', style: { display: 'none' }, onclick: () => cb.onThreat() }) as HTMLButtonElement;

    // ---- top-right: minimap and goods ----
    this.minimap = new Minimap(mapW, mapH, cb.onJump);
    this.goodsList = h('div', { class: 'goods-list' });
    const goodsHead = h('button', { class: 'goods-head', onclick: () => this.toggleGoods(goodsHead) }, 'Goods ▾');
    const side = h('div', { class: 'side' }, this.minimap.el, h('div', { class: 'goods' }, goodsHead, this.goodsList));

    // ---- bottom: tools ----
    this.toolbar = h('div', { class: 'toolbar' });
    for (const t of TOOL_LIST) {
      const b = h('button', { class: 'tool', onclick: () => this.pickTool(t.tool) }, ICONS[t.tool]('tico'), h('span', {}, t.label)) as HTMLButtonElement;
      this.toolBtns.set(t.tool, b);
      this.toolbar.append(b);
    }
    this.toolbar.append(h('button', { class: 'tool', onclick: () => this.toggleMenu() }, h('span', { class: 'glyph' }, '☰'), h('span', {}, 'Menu')));
    this.placeBar = h('div', { class: 'placebar', style: { display: 'none' } });

    this.root.append(chips, speeds, this.threatEl, side, this.toolbar, this.placeBar);
    parent.append(this.root);
  }

  private activeTool: Tool | null = null;
  /** Which tools may be used now, and which the town needs, with why. Set by the game. */
  private avail: { open: (t: Tool) => boolean; needs: Map<string, string>; note: string } = { open: () => true, needs: new Map(), note: '' };
  private availSig = '';

  /**
   * Shows only the buildings the town can build now, marks those it needs, and notes what the next
   * size of town brings. Cheap to call often: menus redraw only when something changed.
   */
  setAvailability(open: (t: Tool) => boolean, needs: Map<string, string>, note: string): void {
    const all = (Object.values(SUBMENUS) as Array<Array<{ tool: Tool }>>).flat().map((e) => e.tool);
    const sig = `${all.map((t) => (open(t) ? 1 : 0)).join('')}|${[...needs.keys()].join(',')}|${note}`;
    this.avail = { open, needs, note };
    if (sig === this.availSig) return;
    this.availSig = sig;
    for (const [k, b] of this.toolBtns) {
      const sub = SUBMENUS[k as SubKind];
      if (!sub) continue;
      const items = sub.filter((e) => open(e.tool));
      b.style.display = items.length ? '' : 'none';
      b.classList.toggle('need', items.some((e) => needs.has(e.tool)));
    }
    if (this.subKind) this.openSub(this.subKind);
  }

  private pickTool(t: Entry['tool']): void {
    this.toggleMenu(false);
    if (t === 'city' || t === 'build' || t === 'zones' || t === 'industry') {
      this.openSub(this.subKind === t ? null : t);
      return;
    }
    this.openSub(null);
    if (t === 'jobs') {
      this.cb.onJobs(!this.jobsSheet);
      return;
    }
    if (t === 'order') {
      this.cb.onOrder(!this.orderSheet);
      return;
    }
    if (t === 'research') {
      this.cb.onResearch(!this.researchSheet);
      return;
    }
    if (t === 'army') {
      this.cb.onArmy();
      return;
    }
    if (t === 'world') {
      this.cb.onTool(null);
      this.cb.onWorld();
      return;
    }
    const next = this.activeTool === t ? null : t;
    this.cb.onTool(next);
  }

  /** A row of tools that pops up above the toolbar. */
  private openSub(kind: SubKind | null): void {
    this.sub?.remove();
    this.sub = null;
    this.subKind = kind;
    if (kind) {
      this.sub = h(
        'div',
        { class: 'submenu' },
        ...SUBMENUS[kind].filter((e) => this.avail.open(e.tool)).map((e) => {
          const why = this.avail.needs.get(e.tool);
          const b = h('button', { class: `tool${this.activeTool === e.tool ? ' on' : ''}${why ? ' need' : ''}`, title: why ?? '', onclick: () => { this.openSub(null); this.cb.onTool(this.activeTool === e.tool ? null : e.tool); } }, ICONS[e.tool]('tico'), h('span', {}, e.label));
          return b;
        }),
      );
      if (this.avail.note) this.sub.append(h('div', { class: 'sub-note' }, this.avail.note));
      this.root.append(this.sub);
    }
    this.setTool(this.activeTool);
  }

  /** Highlights the active tool. */
  setTool(t: Tool | null): void {
    this.activeTool = t;
    const parent = (t && (Object.keys(SUBMENUS) as SubKind[]).find((k) => SUBMENUS[k].some((e) => e.tool === t))) || t;
    for (const [k, b] of this.toolBtns) b.classList.toggle('on', k === parent || k === this.subKind || (k === 'jobs' && !!this.jobsSheet) || (k === 'order' && !!this.orderSheet) || (k === 'research' && !!this.researchSheet));
  }

  /** The bar shown while placing: what, how big, what it costs, and confirm/cancel. */
  setPlacing(info: { title: string; detail: string; ok: boolean; canConfirm: boolean; rotate?: () => void } | null, onConfirm?: () => void, onCancel?: () => void): void {
    if (!info) {
      this.placeBar.style.display = 'none';
      return;
    }
    this.placeBar.style.display = '';
    const kids: Node[] = [
      h('div', { class: 'ptext' }, h('b', {}, info.title), h('span', { class: info.ok ? '' : 'bad' }, info.detail)),
    ];
    if (info.rotate) kids.push(h('button', { class: 'pbtn', onclick: info.rotate, 'aria-label': 'Rotate' }, '⟳'));
    kids.push(
      h('button', { class: 'pbtn ok', disabled: info.canConfirm ? null : 'true', onclick: () => onConfirm?.() }, '✓'),
      h('button', { class: 'pbtn', onclick: () => onCancel?.() }, '✕'),
    );
    this.placeBar.replaceChildren(...kids);
  }

  /** The call-to-arms button and the line of current dangers under the speed bar. */
  setThreat(drafted: boolean, alarm: boolean, text: string): void {
    this.armsBtn.classList.toggle('on', drafted);
    this.armsBtn.classList.toggle('alarm', alarm && !drafted);
    if (text !== this.threatText) {
      this.threatText = text;
      this.threatEl.textContent = text;
      this.threatEl.style.display = text ? '' : 'none';
    }
  }

  setSpeed(speed: number): void {
    for (const b of this.speedBtns) b.classList.toggle('on', Number(b.dataset.speed) === speed);
  }

  setDate(d: CalendarDate): void {
    this.seasonEl.textContent = `${SEASON_NAMES[d.season]} Y${d.year}`;
    this.dot.style.background = SEASON_COLORS[d.season];
    this.dateEl.textContent = `M${d.month} D${d.dayOfMonth} · ${formatTimeOfDay(d.timeOfDay)}`;
  }

  setStocks(s: Stocks): void {
    for (const k of Object.keys(s) as (keyof Stocks)[]) {
      if (k === 'mood') continue;
      this.statEls[k].textContent = Math.floor(s[k]).toLocaleString();
    }
    this.statEls.mood.textContent = `${Math.round(s.mood * 100)}%`;
    this.moodChip.style.color = s.mood < 0.35 ? '#e07a5a' : s.mood < 0.5 ? '#e0c050' : '';
  }

  // ---------- happiness and law ----------

  /** Opens, refreshes or closes (null) the Happiness & law panel. */
  showOrder(info: OrderInfo | null, onPunish?: (k: number) => void, onFestival?: () => void): void {
    if (!info) {
      this.orderSheet?.remove();
      this.orderSheet = null;
      this.setTool(this.activeTool);
      return;
    }
    const pct = (v: number): string => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
    const fill = (): void => {
      const el = this.orderSheet!;
      const q = (sel: string): HTMLElement => el.querySelector(sel) as HTMLElement;
      q('.o-mood .meter div').style.width = pct(info.mood);
      q('.o-mood .meter div').style.background = info.moodColor;
      q('.o-mood .pct').textContent = pct(info.mood);
      q('.o-mood .word').textContent = info.moodWord;
      q('.o-law .meter div').style.width = pct(info.law);
      q('.o-law .pct').textContent = pct(info.law);
      q('.o-law .word').textContent = info.lawWord;
      q('.o-sum').textContent = info.summary;
      const riot = q('.o-riot');
      riot.textContent = info.riot ?? '';
      riot.style.display = info.riot ? '' : 'none';
      q('.o-factors').replaceChildren(
        ...info.factors.slice(0, 12).map(([why, v]) => h('div', { class: `o-f ${v < 0 ? 'neg' : 'pos'}` }, h('span', { class: 'fv' }, `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}`), h('span', {}, why))),
      );
      q('.o-races').replaceChildren(
        ...info.races.map((r) =>
          h('div', { class: 'o-race' }, h('span', { class: 'sw', style: { background: r.color } }), h('span', { class: 'rn' }, `${r.name} · ${r.count}`), h('span', { class: 'rnote' }, r.note), h('span', { class: 'rm', style: { color: r.moodColor } }, pct(r.mood))),
        ),
      );
      const a = (w: string): string => (/^[aeiou]/.test(w) ? `An ${w}` : `A ${w}`);
      q('.o-svc').replaceChildren(
        ...info.services.map((sv) =>
          h('div', { class: `o-f ${sv.have ? 'pos' : sv.due ? 'neg' : 'later'}` }, h('span', { class: 'fv' }, sv.have ? '✓' : sv.due ? '✗' : `${sv.at}`), h('span', {}, sv.have ? a(sv.name) : sv.due ? `No ${sv.name}: expected from ${sv.at} people${sv.lock ? ` (${sv.lock.toLowerCase()} to build one)` : ''}` : `${a(sv.name)}, from ${sv.at} people`)),
        ),
      );
      el.querySelectorAll<HTMLButtonElement>('.o-pun button').forEach((b, k) => b.classList.toggle('on', k === info.punishment));
      q('.o-pun-note').textContent = info.punishments[info.punishment].text;
      const fest = q('.o-fest') as HTMLButtonElement;
      fest.textContent = info.festival.label;
      fest.disabled = !info.festival.enabled;
    };
    if (this.orderSheet) {
      fill();
      return;
    }
    const bar = (cls: string, label: string): HTMLElement =>
      h('div', { class: `o-bar ${cls}` }, h('span', { class: 'k' }, label), h('span', { class: 'word' }), h('div', { class: 'barrow' }, h('div', { class: 'meter' }, h('div', {})), h('span', { class: 'pct' })));
    this.orderSheet = h(
      'div',
      { class: 'order-sheet panel' },
      h('h4', {}, 'Happiness & law', h('button', { class: 'x', onclick: () => this.cb.onOrder(false), 'aria-label': 'Close' }, '×')),
      h(
        'div',
        { class: 'o-body' },
        h(
          'div',
          { class: 'o-col' },
          bar('o-mood', 'Happiness'),
          bar('o-law', 'Law'),
          h('div', { class: 'o-riot' }),
          h('div', { class: 'note o-sum' }),
          h('div', { class: 'o-head' }, 'Punish criminals by'),
          h('div', { class: 'o-pun' }, ...info.punishments.map((pn, k) => h('button', { class: 'btn small', onclick: () => onPunish?.(k) }, pn.name))),
          h('div', { class: 'note o-pun-note' }),
          h('button', { class: 'btn o-fest', onclick: () => onFestival?.() }),
        ),
        h('div', { class: 'o-col' }, h('div', { class: 'o-head' }, 'What weighs on people'), h('div', { class: 'o-factors' }), h('div', { class: 'o-head' }, 'What the town expects'), h('div', { class: 'o-svc' }), h('div', { class: 'o-head' }, 'Peoples'), h('div', { class: 'o-races' })),
      ),
    );
    this.root.append(this.orderSheet);
    fill();
    this.setTool(this.activeTool);
  }

  // ---------- research ----------

  /** Opens, refreshes or closes (null) the Research panel. onPick(id) chooses what to research. */
  showResearch(info: ResearchInfo | null, onPick?: (id: string) => void): void {
    if (!info) {
      this.researchSheet?.remove();
      this.researchSheet = null;
      this.researchSig = '';
      this.setTool(this.activeTool);
      return;
    }
    if (!this.researchSheet) {
      this.researchSheet = h(
        'div',
        { class: 'research-sheet panel' },
        h('h4', {}, 'Research', h('button', { class: 'x', onclick: () => this.cb.onResearch(false), 'aria-label': 'Close' }, '×')),
        h('div', { class: 'r-top' }, h('div', { class: 'r-cur' }, h('span', { class: 'r-name' }), h('span', { class: 'r-eta' }), h('div', { class: 'meter' }, h('div', {}))), h('div', { class: 'note r-sum' })),
        h('div', { class: 'r-tree' }),
      );
      this.root.append(this.researchSheet);
      this.setTool(this.activeTool);
    }
    const el = this.researchSheet;
    const q = (sel: string): HTMLElement => el.querySelector(sel) as HTMLElement;
    const cur = info.current;
    q('.r-name').textContent = cur ? `Researching ${cur.name}` : 'Nothing being researched: tap a technology below';
    q('.r-eta').textContent = cur ? `${Math.floor(cur.progress)} / ${cur.cost}${cur.eta ? ` · ${cur.eta}` : ''}` : info.banked >= 1 ? `${Math.floor(info.banked)} knowledge saved up` : '';
    q('.r-cur .meter div').style.width = `${cur ? Math.round(Math.min(1, cur.progress / cur.cost) * 100) : 0}%`;
    q('.r-sum').textContent = info.summary;
    const sig = info.branches.map((b) => b.techs.map((t) => t.state[0]).join('')).join('|');
    if (sig === this.researchSig) return;
    this.researchSig = sig;
    q('.r-tree').replaceChildren(
      ...info.branches.map((b) =>
        h(
          'div',
          { class: 'r-col' },
          h('div', { class: 'r-branch', style: { color: b.color } }, b.name),
          ...b.techs.map((t) =>
            h(
              'button',
              { class: `r-tech ${t.state}`, style: { borderLeftColor: b.color }, onclick: () => onPick?.(t.id) },
              h('div', { class: 'r-t1' }, h('span', { class: 'r-tn' }, t.name), h('span', { class: 'r-tc' }, t.state === 'done' ? '✓' : `${t.cost}`)),
              h('div', { class: 'r-tx' }, t.text),
              t.state === 'locked' && t.needs ? h('div', { class: 'r-needs' }, `Needs ${t.needs}`) : null,
            ),
          ),
        ),
      ),
    );
  }

  setGoods(rows: GoodsRow[]): void {
    for (const r of rows) {
      let el = this.goodsEls.get(r.key);
      if (!el) {
        el = h('div', { class: 'good' }, (ICONS[r.key] ?? ICONS.food)(), h('span', { class: 'n' }, r.name), h('span', { class: 'v' }, '0'));
        this.goodsEls.set(r.key, el);
        this.goodsList.append(el);
      }
      el.querySelector('.v')!.textContent = Math.floor(r.amount).toLocaleString();
      el.classList.toggle('zero', r.amount < 1);
      // Goods you have none of stay out of the way, except the basics.
      el.style.display = r.amount < 1 && !r.always ? 'none' : '';
    }
  }

  private toggleGoods(head: HTMLElement): void {
    this.goodsOpen = !this.goodsOpen;
    this.goodsList.style.display = this.goodsOpen ? '' : 'none';
    head.textContent = this.goodsOpen ? 'Goods ▾' : 'Goods ▸';
  }

  announceSeason(season: Season, harsh: boolean): void {
    const lines: Record<Season, string> = {
      [Season.Spring]: 'Spring has come. Time to sow the fields.',
      [Season.Summer]: 'Summer. Berries and fruit ripen.',
      [Season.Autumn]: harsh ? 'Autumn. Bring in the harvest and stack firewood: every house burns wood each winter day.' : 'Autumn. Bring in the harvest and fill the stores.',
      [Season.Winter]: harsh ? 'Winter has come. Fields lie frozen; keep the hearths fed with firewood.' : 'The wet season begins.',
    };
    toast(this.root.parentElement!, lines[season], true, 4000);
  }

  // ---------- cards ----------

  /** Shows a card, refreshes the open one if the key matches, or closes it with null. */
  showCard(spec: CardSpec | null): void {
    if (!spec) {
      this.sheet?.remove();
      this.sheet = null;
      this.sheetKey = '';
      return;
    }
    const body = this.cardBody(spec);
    const btnSig = (spec.buttons ?? []).map((b) => b.label).join('|');
    if (this.sheet && this.sheetKey === spec.key && this.sheetBtns === btnSig) {
      this.sheet.querySelector('.card-body')!.replaceWith(body);
      const q = this.sheet.querySelector('.card-queue') as HTMLElement | null;
      if (q && spec.queue) this.updateQueue(q, spec.queue);
      return;
    }
    this.sheet?.remove();
    const close = (): void => {
      this.showCard(null);
      spec.onClose?.();
    };
    const buttons = spec.buttons?.length
      ? h('div', { class: 'card-btns' }, ...spec.buttons.map((b) => h('button', { class: `btn small ${b.kind ?? ''}`, onclick: b.onclick }, b.label)))
      : null;
    this.sheet = h(
      'div',
      { class: 'card-sheet panel' },
      h('h4', {}, h('span', { style: { color: spec.titleColor ?? '' } }, spec.title), h('button', { class: 'x', onclick: close, 'aria-label': 'Close' }, '×')),
      body,
      spec.queue ? this.queueList(spec.queue) : null,
      buttons,
    );
    if (spec.queue) this.sheet.classList.add('wide');
    this.sheetKey = spec.key;
    this.sheetBtns = btnSig;
    this.root.append(this.sheet);
  }

  private queueList(rows: QueueRow[]): HTMLElement {
    const list = h('div', { class: 'card-queue' });
    for (const r of rows) {
      // Press and hold to keep adding (or taking away).
      const hold = (delta: number): HTMLElement => {
        const b = h('button', { class: 'pm' }, delta > 0 ? '+' : '−');
        let t: number | undefined;
        const stop = (): void => {
          window.clearTimeout(t);
          window.clearInterval(t);
          t = undefined;
        };
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if ((b as HTMLButtonElement).disabled) return;
          r.onChange(delta);
          stop();
          t = window.setTimeout(() => { t = window.setInterval(() => r.onChange(delta), 110); }, 420);
        });
        for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
        return b;
      };
      const minus = hold(-1);
      const plus = hold(1);
      const row = h(
        'div',
        { class: 'qrow', 'data-q': r.id },
        goodIcon(r.icon),
        h('div', { class: 'qn' }, h('div', { class: 'qname' }, r.name), h('div', { class: 'note' }, '')),
        r.pick ? h('button', { class: 'btn small qpick', onclick: () => r.pick!.onClick() }, r.pick.label) : null,
        minus,
        h('span', { class: 'cnt' }, '0'),
        plus,
      );
      list.append(row);
    }
    this.updateQueue(list, rows);
    return list;
  }

  private updateQueue(list: HTMLElement, rows: QueueRow[]): void {
    for (const r of rows) {
      const row = list.querySelector(`[data-q="${r.id}"]`) as HTMLElement | null;
      if (!row) continue;
      row.classList.toggle('locked', !!r.locked);
      row.querySelector('.qname')!.textContent = r.name;
      row.querySelector('.cnt')!.textContent = r.locked ? '—' : String(r.count);
      const pick = row.querySelector('.qpick');
      if (pick && r.pick) pick.textContent = r.pick.label;
      const note = row.querySelector('.note') as HTMLElement;
      note.textContent = r.locked ?? r.warn ?? r.note;
      note.classList.toggle('bad', !r.locked && !!r.warn);
      const [minus, plus] = row.querySelectorAll('.pm') as NodeListOf<HTMLButtonElement>;
      minus.disabled = !!r.locked || r.count <= 0;
      plus.disabled = !!r.locked;
    }
  }

  private sheetBtns = '';
  private picker: HTMLElement | null = null;

  /** A list of choices over the card, such as the goods a market stall can deal in. Null closes it. */
  showPicker(title: string | null, options: PickOption[] = [], extra: PickOption[] = []): void {
    this.picker?.remove();
    this.picker = null;
    if (title === null) return;
    const btn = (o: PickOption): HTMLElement =>
      h(
        'button',
        { class: `pick-opt${o.active ? ' on' : ''}`, onclick: () => o.onClick() },
        o.icon ? goodIcon(o.icon) : null,
        h('span', { class: 'pl' }, o.label),
        o.note ? h('span', { class: 'pn' }, o.note) : null,
      );
    this.picker = h(
      'div',
      { class: 'goods-picker panel' },
      h('h4', {}, h('span', {}, title), h('button', { class: 'x', onclick: () => this.showPicker(null), 'aria-label': 'Close' }, '×')),
      extra.length ? h('div', { class: 'pick-modes' }, ...extra.map(btn)) : null,
      h('div', { class: 'pick-grid' }, ...options.map(btn)),
    );
    this.root.append(this.picker);
  }

  get cardKey(): string {
    return this.sheetKey;
  }

  private cardBody(spec: CardSpec): HTMLElement {
    const pct = (v: number): string => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
    const kids: Array<HTMLElement | string> = [];
    for (const [k, v] of spec.rows ?? []) kids.push(h('span', { class: 'k' }, k), typeof v === 'string' ? h('span', {}, v) : v);
    for (const [k, v, color] of spec.bars ?? []) {
      kids.push(
        h('span', { class: 'k' }, k),
        h('div', { class: 'barrow' }, h('div', { class: 'meter' }, h('div', { style: { width: pct(v), background: color } })), h('span', { class: 'pct' }, pct(v))),
      );
    }
    return h('div', { class: 'card-body kv' }, ...kids);
  }

  // ---------- jobs ----------

  /** Opens, refreshes or closes (null) the jobs panel. */
  showJobs(rows: JobRow[] | null, laborers = 0, onChange?: (id: number, delta: number) => void, people?: PeopleInfo): void {
    if (!rows) {
      this.jobsSheet?.remove();
      this.jobsSheet = null;
      this.jobsIds = '';
      this.setTool(this.activeTool as Tool | null);
      return;
    }
    const ids = rows.map((r) => r.id).join(',');
    if (this.jobsSheet && ids === this.jobsIds) {
      for (const r of rows) {
        const el = this.jobsSheet.querySelector(`[data-job="${r.id}"]`);
        if (!el) continue;
        el.querySelector('.cnt')!.textContent = `${r.workers}/${r.wanted}`;
        el.querySelector('.note')!.textContent = r.note;
      }
      this.jobsSheet.querySelector('.labor')!.textContent = String(laborers);
      if (people) {
        this.jobsSheet.querySelector('.people-note')!.textContent = people.summary;
        this.jobsSheet.querySelector('.imm')!.textContent = people.open ? 'Newcomers: welcome' : 'Newcomers: turned away';
      }
      return;
    }
    this.jobsSheet?.remove();
    const list = rows.length
      ? rows.map((r) =>
          h(
            'div',
            { class: 'job', 'data-job': String(r.id) },
            h('span', { class: 'sw', style: { background: `#${r.color.toString(16).padStart(6, '0')}` } }),
            h('div', { class: 'jn' }, h('div', {}, r.name), h('div', { class: 'note' }, r.note)),
            h('button', { class: 'pm', onclick: () => onChange?.(r.id, -1) }, '−'),
            h('span', { class: 'cnt' }, `${r.workers}/${r.wanted}`),
            h('button', { class: 'pm', onclick: () => onChange?.(r.id, 1) }, '+'),
          ),
        )
      : [h('div', { class: 'note', style: { padding: '6px 2px' } }, 'No workplaces yet. Mark a logging camp, foraging grounds or a quarry with the tools below.')];
    this.jobsSheet = h(
      'div',
      { class: 'jobs-sheet panel' },
      h('h4', {}, 'People & jobs', h('button', { class: 'x', onclick: () => this.cb.onJobs(false), 'aria-label': 'Close' }, '×')),
      ...(people
        ? [
            h(
              'div',
              { class: 'people-row' },
              h('div', { class: 'note people-note' }, people.summary),
              h('button', { class: 'btn imm', onclick: () => people.onToggle() }, people.open ? 'Newcomers: welcome' : 'Newcomers: turned away'),
            ),
          ]
        : []),
      h('div', { class: 'jobs-list' }, ...list),
      h('div', { class: 'job labor-row' }, h('span', { class: 'sw', style: { background: '#8a7a68' } }), h('div', { class: 'jn' }, h('div', {}, 'Laborers'), h('div', { class: 'note' }, 'Build, clear land and haul goods')), h('span', { class: 'cnt labor' }, String(laborers))),
    );
    this.jobsIds = ids;
    this.root.append(this.jobsSheet);
    this.setTool(this.activeTool as Tool | null);
  }

  private toggleMenu(force?: boolean): void {
    const open = force ?? !this.menuSheet;
    if (!open) {
      this.menuSheet?.remove();
      this.menuSheet = null;
      return;
    }
    if (this.menuSheet) return;
    this.menuSheet = h(
      'div',
      { class: 'sheet-menu panel' },
      h('button', { class: 'btn primary', onclick: () => { this.toggleMenu(false); this.cb.onSave(); } }, 'Save game'),
      h('button', { class: 'btn', onclick: () => { this.toggleMenu(false); this.cb.onNewGame(); } }, 'New game'),
      h('button', { class: 'btn', onclick: () => this.toggleMenu(false) }, 'Close'),
    );
    this.root.append(this.menuSheet);
  }

  destroy(): void {
    this.root.remove();
  }
}
