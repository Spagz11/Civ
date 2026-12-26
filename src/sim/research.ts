import type { Skill } from '../world/races';

/**
 * Research. Scholars at the desks of a library (and later the benches of a laboratory) turn their
 * hours into knowledge. Knowledge flows into whatever the player has chosen to research; a finished
 * technology makes some kind of work faster, the people happier or the law stronger, or opens up
 * something new to build. Knowledge made while nothing is chosen is kept for later.
 */

export type Branch = 'farming' | 'industry' | 'building' | 'society' | 'learning' | 'military';

export const BRANCHES: Array<{ id: Branch; name: string; color: string }> = [
  { id: 'farming', name: 'Farming', color: '#8fb35a' },
  { id: 'industry', name: 'Industry', color: '#c89858' },
  { id: 'building', name: 'Building', color: '#a8a39a' },
  { id: 'society', name: 'Society', color: '#d88a8a' },
  { id: 'learning', name: 'Learning', color: '#8ab0e0' },
  { id: 'military', name: 'Military', color: '#d06a50' },
];

/** What finished technologies add up to. Skill entries are extra work speed (0.15 = 15% faster). */
export interface Effects {
  skill?: Partial<Record<Skill | 'study' | 'drill' | 'combat', number>>;
  /** Extra happiness for everyone, on the 0 to 1 scale. */
  mood?: number;
  /** Extra law. */
  law?: number;
  /** Less food eaten (0.1 = a tenth less). */
  food?: number;
  /** Less firewood burned in winter. */
  firewood?: number;
  /** Sickness does less harm. */
  medicine?: number;
  /** How much more a good home cheers its residents. */
  homes?: number;
}

export interface Tech {
  id: string;
  name: string;
  branch: Branch;
  tier: number;
  cost: number;
  needs: string[];
  /** One line on what it does, for the panel. */
  text: string;
  effects: Effects;
  /** What it lets you build, craft or choose. */
  unlocks?: string[];
}

export const TECHS: Tech[] = [
  // Farming
  { id: 'rotation', name: 'Crop rotation', branch: 'farming', tier: 1, cost: 40, needs: [], text: 'Farm work 15% faster', effects: { skill: { farming: 0.15 } } },
  { id: 'husbandry', name: 'Husbandry', branch: 'farming', tier: 1, cost: 45, needs: [], text: 'Herders work 25% faster', effects: { skill: { herding: 0.25 } } },
  { id: 'irrigation', name: 'Irrigation', branch: 'farming', tier: 2, cost: 110, needs: ['rotation'], text: 'Farm work another 20% faster', effects: { skill: { farming: 0.2 } } },
  { id: 'preserving', name: 'Preserving', branch: 'farming', tier: 2, cost: 100, needs: ['rotation'], text: 'Salting and drying: people eat 10% less', effects: { food: 0.1 } },
  { id: 'astronomy', name: 'Calendars', branch: 'farming', tier: 4, cost: 380, needs: ['irrigation', 'printing'], text: 'Sowing by the stars: farm work 10% faster, research 10% faster', effects: { skill: { farming: 0.1, study: 0.1 } } },
  // Industry
  { id: 'tools', name: 'Better tools', branch: 'industry', tier: 1, cost: 40, needs: [], text: 'Logging, quarrying, foraging and fishing 15% faster', effects: { skill: { logging: 0.15, mining: 0.15, gathering: 0.15, fishing: 0.15 } } },
  { id: 'crafts', name: 'Guild crafts', branch: 'industry', tier: 2, cost: 100, needs: ['tools'], text: 'Workshops work 20% faster', effects: { skill: { crafting: 0.2 } } },
  { id: 'tanning', name: 'Tanning', branch: 'industry', tier: 1, cost: 45, needs: [], text: 'Lets you build tanneries: hides into leather, leather into armour', effects: {}, unlocks: ['tannery'] },
  { id: 'smelting', name: 'Smelting', branch: 'industry', tier: 2, cost: 110, needs: ['tools'], text: 'Lets you build smithies, which smelt iron ore', effects: {}, unlocks: ['smithy'] },
  { id: 'bloomery', name: 'Bloomery iron', branch: 'industry', tier: 3, cost: 220, needs: ['crafts', 'smelting'], text: 'Iron tools: logging, quarrying, foraging and fishing 20% faster, building 10% faster', effects: { skill: { logging: 0.2, mining: 0.2, gathering: 0.2, fishing: 0.2, building: 0.1 } } },
  // Building
  { id: 'joinery', name: 'Joinery', branch: 'building', tier: 1, cost: 40, needs: [], text: 'Fine furnishing for rooms; building 10% faster', effects: { skill: { building: 0.1 } }, unlocks: ['fine'] },
  { id: 'masonry', name: 'Masonry', branch: 'building', tier: 2, cost: 100, needs: ['joinery'], text: 'Stone walls, paved roads, statues and fountains; building 20% faster; tighter walls burn 30% less firewood', effects: { skill: { building: 0.2 }, firewood: 0.3 }, unlocks: ['stone'] },
  { id: 'kilns', name: 'Brick kilns', branch: 'building', tier: 2, cost: 90, needs: ['joinery'], text: 'Lets you build brick kilns: clay into bricks for brick walls', effects: {}, unlocks: ['kiln'] },
  { id: 'architecture', name: 'Architecture', branch: 'building', tier: 3, cost: 220, needs: ['masonry'], text: 'Good homes cheer their residents half as much again', effects: { homes: 0.5 } },
  // Society
  { id: 'music', name: 'Music', branch: 'society', tier: 1, cost: 50, needs: [], text: 'Songs in the evening: everyone a little happier', effects: { mood: 0.03 } },
  { id: 'law', name: 'Written law', branch: 'society', tier: 2, cost: 100, needs: ['writing'], text: 'Law 10% stronger', effects: { law: 0.1 } },
  { id: 'medicine', name: 'Herbal medicine', branch: 'society', tier: 2, cost: 110, needs: ['writing'], text: 'Sickness does 40% less harm; lets you build hospitals', effects: { medicine: 0.4 }, unlocks: ['hospital'] },
  { id: 'coinage', name: 'Coinage', branch: 'society', tier: 2, cost: 100, needs: ['writing'], text: 'Traders bargain 20% better', effects: { skill: { trading: 0.2 } } },
  { id: 'theatre', name: 'Theatre', branch: 'society', tier: 3, cost: 200, needs: ['music', 'law'], text: 'Plays and pageants: everyone happier', effects: { mood: 0.04 } },
  // Learning
  { id: 'writing', name: 'Writing', branch: 'learning', tier: 1, cost: 30, needs: [], text: 'Research 20% faster', effects: { skill: { study: 0.2 } } },
  { id: 'philosophy', name: 'Natural philosophy', branch: 'learning', tier: 2, cost: 120, needs: ['writing'], text: 'Lets you build laboratories, which research twice as fast', effects: {}, unlocks: ['lab'] },
  { id: 'printing', name: 'Printing', branch: 'learning', tier: 3, cost: 250, needs: ['philosophy'], text: 'Research 30% faster', effects: { skill: { study: 0.3 } } },
  // Military
  { id: 'spears', name: 'Spears', branch: 'military', tier: 1, cost: 35, needs: [], text: 'Carpenters can make spears', effects: {}, unlocks: ['spear'] },
  { id: 'archery', name: 'Archery', branch: 'military', tier: 1, cost: 55, needs: [], text: 'Carpenters can make bows', effects: {}, unlocks: ['bow'] },
  { id: 'drill', name: 'Drill', branch: 'military', tier: 2, cost: 90, needs: ['spears'], text: 'Soldiers train 30% faster', effects: { skill: { drill: 0.3 } } },
  { id: 'swords', name: 'Swordsmithing', branch: 'military', tier: 3, cost: 180, needs: ['smelting', 'spears'], text: 'Smiths can forge iron swords', effects: {}, unlocks: ['ironSword'] },
  { id: 'armour', name: 'Armouring', branch: 'military', tier: 3, cost: 220, needs: ['smelting', 'tanning'], text: 'Smiths can forge iron armour', effects: {}, unlocks: ['ironArmor'] },
  { id: 'tactics', name: 'Tactics', branch: 'military', tier: 4, cost: 300, needs: ['drill', 'swords'], text: 'Soldiers fight 20% harder', effects: { skill: { combat: 0.2 } } },
];

export const techById = (id: string): Tech | undefined => TECHS.find((t) => t.id === id);

/** Knowledge from one stint of study at a library desk, before skill and the room. */
export const STUDY_POINTS = 1;
/** Worker-seconds a stint of study takes. */
export const STUDY_SECONDS = 30;

export class Research {
  readonly done = new Set<string>();
  current: string | null = null;
  /** Knowledge put into the current research so far. */
  progress = 0;
  /** Knowledge made while nothing was being researched. */
  banked = 0;
  /** All knowledge ever made. */
  total = 0;
  /** Knowledge made per day, smoothed, for the panel. */
  rate = 0;
  private todayMade = 0;
  private sk: Partial<Record<string, number>> = {};
  private fx: Required<Omit<Effects, 'skill'>> = { mood: 0, law: 0, food: 0, firewood: 0, medicine: 0, homes: 0 };

  /** Told when a technology is finished. */
  onDone: ((t: Tech) => void) | null = null;

  /** Can be started now: not done and everything it needs is done. */
  available(t: Tech): boolean {
    return !this.done.has(t.id) && t.needs.every((n) => this.done.has(n));
  }

  choose(id: string | null): string | null {
    if (id === null) {
      this.current = null;
      return null;
    }
    const t = techById(id);
    if (!t) return 'Unknown';
    if (this.done.has(id)) return `${t.name} is already known`;
    if (!this.available(t)) return `Needs ${t.needs.filter((n) => !this.done.has(n)).map((n) => techById(n)!.name).join(' and ')} first`;
    // Knowledge already put into something else is kept, not lost.
    if (this.current && this.current !== id) this.banked += this.progress;
    if (this.current !== id) this.progress = 0;
    this.current = id;
    this.flowBank();
    return null;
  }

  /** New knowledge from a scholar. */
  add(points: number): void {
    this.total += points;
    this.todayMade += points;
    if (!this.current) {
      this.banked += points;
      return;
    }
    this.progress += points;
    this.check();
  }

  /** Called once a day. */
  daily(): void {
    this.rate = this.rate === 0 ? this.todayMade : this.rate * 0.6 + this.todayMade * 0.4;
    this.todayMade = 0;
  }

  private flowBank(): void {
    if (!this.current || this.banked <= 0) return;
    const t = techById(this.current)!;
    const take = Math.min(this.banked, t.cost - this.progress);
    this.banked -= take;
    this.progress += take;
    this.check();
  }

  private check(): void {
    if (!this.current) return;
    const t = techById(this.current)!;
    if (this.progress < t.cost) return;
    const extra = this.progress - t.cost;
    this.finish(t.id);
    this.progress = 0;
    this.current = null;
    this.banked += extra;
    this.onDone?.(t);
  }

  /** Marks a technology known (also used by tests and when loading). */
  finish(id: string): void {
    this.done.add(id);
    this.sk = {};
    const fx = { mood: 0, law: 0, food: 0, firewood: 0, medicine: 0, homes: 0 };
    for (const d of this.done) {
      const t = techById(d);
      if (!t) continue;
      for (const [k, v] of Object.entries(t.effects.skill ?? {})) this.sk[k] = (this.sk[k] ?? 0) + (v as number);
      for (const k of Object.keys(fx) as Array<keyof typeof fx>) fx[k] += t.effects[k] ?? 0;
    }
    this.fx = fx;
  }

  /** Work speed multiplier for a skill from everything researched. */
  skill(s: Skill | 'study' | 'drill' | 'combat'): number {
    return 1 + (this.sk[s] ?? 0);
  }

  bonus(k: keyof Omit<Effects, 'skill'>): number {
    return this.fx[k];
  }

  unlocked(what: string): boolean {
    for (const d of this.done) if (techById(d)?.unlocks?.includes(what)) return true;
    return false;
  }

  /** Days left at the current rate, or null. */
  eta(): number | null {
    if (!this.current || this.rate <= 0.01) return null;
    return Math.max(0, (techById(this.current)!.cost - this.progress) / this.rate);
  }
}
