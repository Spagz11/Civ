import { Container, Sprite } from 'pixi.js';
import { Item } from '../sim/items';
import { ADULT_AGE, Activity, Goal, type Population, Task } from '../sim/population';
import { goodsArt } from './colonyArt';
import { weaponTexture } from './hostileRenderer';
import { FRAME_LYING, buildPeopleAtlas, type PeopleAtlas } from './peopleArt';
import { TILE } from './tileArt';

/** One sprite per person, positioned, turned and animated every frame; off-screen ones are hidden. */
export class PeopleRenderer {
  readonly container = new Container();
  readonly atlas: PeopleAtlas;
  private readonly sprites: Sprite[] = [];
  private readonly loads: Sprite[] = [];
  selected = -1;

  constructor(private readonly pop: Population) {
    this.atlas = buildPeopleAtlas();
    // Sorted by zIndex (screen height) so people overlap in the right order.
    this.container.sortableChildren = true;
  }

  update(view: { x: number; y: number; w: number; h: number }): void {
    const pop = this.pop;
    while (this.sprites.length < pop.count) {
      const s = new Sprite();
      s.anchor.set(0.5, 0.5);
      this.sprites.push(s);
      this.container.addChild(s);
      const l = new Sprite();
      l.anchor.set(0.5, 0.5);
      l.visible = false;
      this.loads.push(l);
      this.container.addChild(l);
    }
    const margin = TILE * 2;
    const x0 = view.x - margin;
    const y0 = view.y - margin;
    const x1 = view.x + view.w + margin;
    const y1 = view.y + view.h + margin;
    for (let i = 0; i < pop.count; i++) {
      const s = this.sprites[i];
      const l = this.loads[i];
      l.visible = false;
      if (!pop.alive[i]) {
        s.visible = false;
        continue;
      }
      const px = pop.x[i] * TILE;
      const py = pop.y[i] * TILE;
      if (px < x0 || px > x1 || py < y0 || py > y1) {
        s.visible = false;
        continue;
      }
      s.visible = true;
      s.position.set(px, py);
      let frame = 0;
      const act = pop.activity[i];
      if (act === Activity.Sleeping || (act === Activity.Bathing && pop.washSite[i] >= 0)) frame = FRAME_LYING;
      else if (act === Activity.Walking) frame = 1 + (Math.floor(pop.anim[i] * 3.2) % 4 === 3 ? 1 : Math.floor(pop.anim[i] * 3.2) % 4);
      else if (act === Activity.Fighting) frame = 1 + (Math.floor(pop.anim[i] * 3.2) % 3);
      else if (act === Activity.Held && pop.crime[i] === 5) frame = 1 + (Math.floor(pop.anim[i] * 2) % 3);
      else if (act === Activity.Working) frame = Math.floor(pop.anim[i] * 2) % 2 === 0 ? 1 : 3;
      else if (act === Activity.Eating || act === Activity.Socializing) frame = Math.floor(pop.anim[i] + performance.now() / 400 + i) % 2 === 0 ? 0 : 2;
      s.texture = this.atlas.frame(pop.race[i], pop.look[i], pop.dir[i], frame);
      // Children are drawn smaller, growing to full size at adulthood.
      const age = pop.age[i];
      s.scale.set(age < ADULT_AGE ? 0.6 + (0.4 * age) / ADULT_AGE : 1);
      if (s.zIndex !== Math.round(py)) s.zIndex = Math.round(py);
      // The sick look pale and green.
      // Rioters flush red; prisoners and those in the stocks look grey and drawn.
      const crime = pop.crime[i];
      // Armour shows as a steely or leathery cast.
      const armour = pop.armour[i] === Item.IronArmor ? 0xc8d0dc : pop.armour[i] === Item.LeatherArmor ? 0xf0dcc0 : 0xffffff;
      s.tint = i === this.selected ? 0xfff0a0 : act === Activity.Bathing && pop.washSite[i] >= 0 ? 0xa8c8d8 : crime === 5 ? 0xffa088 : crime === 3 || (crime === 4 && act === Activity.Held) ? 0xb0aca4 : pop.sick[i] > 0 ? 0xb8d0a0 : armour;
      // Guards on patrol or a chase, and soldiers at drill, carry their weapon.
      const guard = crime === 0 && pop.goal[i] === Goal.Order && act === Activity.Walking;
      const drilling = act === Activity.Working && pop.drilling[i] === 1 && pop.task[i] === Task.CraftWork;
      if ((act === Activity.Fighting || guard || drilling) && !pop.carryAmt[i]) {
        const a = (pop.dir[i] * Math.PI) / 4;
        const w = pop.weapon[i];
        l.texture = w ? goodsArt().carry(w) : weaponTexture();
        l.scale.set(w ? 1 : 0.5);
        l.position.set(px + Math.cos(a) * 2.8, py + Math.sin(a) * 2.8 - 1);
        l.zIndex = Math.round(py) + (Math.sin(a) > -0.3 ? 1 : -1);
        l.visible = true;
        continue;
      }
      if (pop.carryAmt[i] && act !== Activity.Sleeping) {
        // Goods held in front of the body, toward where they walk.
        const a = (pop.dir[i] * Math.PI) / 4;
        l.texture = goodsArt().carry(pop.carryItem[i]);
        l.scale.set(1);
        l.position.set(px + Math.cos(a) * 2.5, py + Math.sin(a) * 2.5 - 1);
        l.zIndex = Math.round(py) + 1;
        l.visible = true;
      }
    }
  }
}
