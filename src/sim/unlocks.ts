/**
 * What the player may build, and why they would want to.
 *
 * As in Songs of Syx, a settlement grows through tiers: a hamlet can only put up the basics, and each
 * size of town unlocks the buildings its people now need. Some also need research, or another
 * building first (a jail needs guards from a watch house to fill it). Locked buildings are hidden from
 * the build menus altogether.
 */
import type { Colony, SiteKind } from './colony';
import { TECHS } from './research';

/** Settlement sizes, by the most people the town has ever had (so a bad winter takes nothing away). */
export const TIERS = [
  { name: 'Hamlet', at: 0 },
  { name: 'Village', at: 20 },
  { name: 'Town', at: 40 },
  { name: 'City', at: 80 },
] as const;

export interface Unlock {
  /** Index into TIERS. */
  tier: number;
  /** A research unlock key (what a tech's `unlocks` lists). */
  tech?: string;
  /** Another building that must stand first. */
  needs?: SiteKind;
  /** The reason to build it, in a line. */
  why: string;
}

/** Every buildable thing that can be locked. Zones, stockpiles and dirt roads are always open. */
export const UNLOCKS: Partial<Record<string, Unlock>> = {
  // ---- a hamlet: shelter, water, food, the dead, and the start of knowledge ----
  house: { tier: 0, why: 'Beds and a roof: people sleeping rough are unhappy and catch cold' },
  grave: { tier: 0, why: 'The dead must be buried, or they weigh on everyone' },
  well: { tier: 0, why: 'Clean water close to home; rivers freeze in hard winters' },
  torch: { tier: 0, why: 'Lit streets: thieves and brawlers keep away' },
  flowers: { tier: 0, why: 'Homes nearby are pleasanter to live in' },
  store: { tier: 0, why: 'Food keeps three times as long on its shelves' },
  library: { tier: 0, why: 'Scholars make knowledge; research unlocks new buildings' },
  pen: { tier: 0, why: 'Animals give milk, wool, hides and meat' },
  brewery: { tier: 0, why: 'Ale: dwarves and orcs grow sour without it' },
  carpenter: { tier: 0, why: 'Proper beds instead of the floor, and wooden weapons' },
  // ---- a village ----
  eatery: { tier: 1, why: 'Hot meals fill people up; a town of 30 expects one' },
  weaver: { tier: 1, why: 'Cloth for warm clothes: people lose heat half as fast in winter' },
  trade: { tier: 1, why: 'Caravans buy what you have spare and sell what you lack' },
  watch: { tier: 1, why: 'Guards catch criminals; crime grows with the town' },
  tannery: { tier: 1, tech: 'tannery', why: 'Leather from hides, and leather armour' },
  kiln: { tier: 1, tech: 'kiln', why: 'Bricks for brick walls: warmer, sturdier houses' },
  lab: { tier: 1, tech: 'lab', needs: 'library', why: 'Research twice as fast as a library' },
  // ---- a town ----
  tavern: { tier: 2, needs: 'brewery', why: 'An evening drink after work; a town of 40 expects one' },
  market: { tier: 2, why: 'Stalls sell goods to townsfolk; a town of 50 expects one' },
  jail: { tier: 2, needs: 'watch', why: 'Cells for the criminals your guards catch' },
  bath: { tier: 2, why: 'Hot baths keep people clean and happy; a town of 80 expects one' },
  barracks: { tier: 2, why: 'Full-time soldiers to fight off raiders' },
  training: { tier: 2, needs: 'barracks', why: 'Soldiers and reservists drill to fight better' },
  smithy: { tier: 2, tech: 'smithy', why: 'Iron from ore: iron weapons and armour' },
  hospital: { tier: 2, tech: 'hospital', why: 'The sick and wounded heal five times as fast; a town of 60 expects one' },
  statue: { tier: 2, tech: 'stone', why: 'A handsome street for the homes around it' },
  // ---- a city ----
  fountain: { tier: 3, tech: 'stone', why: 'The finest ornament, and water like a well' },
  paved: { tier: 0, tech: 'stone', why: 'Walking on stone is twice as fast' },
};

/** The town's tier from the most people it has had. */
export function tierOf(peak: number): number {
  let t = 0;
  TIERS.forEach((x, k) => {
    if (peak >= x.at) t = k;
  });
  return t;
}

/** Why a tool can't be used yet, or null if it can. A kind already standing is always open. */
export function lockReason(c: Colony, tool: string): string | null {
  const u = UNLOCKS[tool];
  if (!u) return null;
  if (c.buildings.some((b) => b.kind === tool) || c.sites.some((s) => s.kind === tool && !s.upgrade)) return null;
  if (tierOf(c.peak) < u.tier) return `Grow to a ${TIERS[u.tier].name.toLowerCase()} of ${TIERS[u.tier].at} people`;
  if (u.tech && !c.research.unlocked(u.tech)) {
    const tech = TECHS.find((x) => x.unlocks?.includes(u.tech!));
    return `Research ${tech?.name ?? 'more'}`;
  }
  if (u.needs && !c.buildings.some((b) => b.kind === u.needs)) return `Build a ${u.needs === 'watch' ? 'watch house' : u.needs} first`;
  return null;
}

export const isUnlocked = (c: Colony, tool: string): boolean => lockReason(c, tool) === null;

/** Everything open now, to notice what a new tier or tech has just opened. */
export function openTools(c: Colony): Set<string> {
  return new Set(Object.keys(UNLOCKS).filter((k) => isUnlocked(c, k)));
}

/** What opens at the next tier, for the menus' footnote. */
export function nextTier(c: Colony): { name: string; at: number } | null {
  const t = tierOf(c.peak);
  return t + 1 < TIERS.length ? TIERS[t + 1] : null;
}

