import { type Container, Sprite } from 'pixi.js';
import { AnimalState, type Animals, SPECIES } from '../sim/animals';
import { ANIMAL_SCALE, COATS, FRAME_LYING, buildAnimalAtlas, type AnimalAtlas } from './animalArt';
import { TILE } from './tileArt';

/** One sprite per animal, sorted in with the people so they overlap in the right order. */
export class AnimalRenderer {
  private readonly atlas: AnimalAtlas;
  private readonly sprites: Sprite[] = [];
  private lastAnim = new Float32Array(0);
  selected = -1;

  constructor(
    private readonly animals: Animals,
    private readonly layer: Container,
  ) {
    this.atlas = buildAnimalAtlas();
  }

  update(view: { x: number; y: number; w: number; h: number }, night: boolean): void {
    const a = this.animals;
    while (this.sprites.length < a.count) {
      const s = new Sprite();
      s.anchor.set(0.5, 0.5);
      this.sprites.push(s);
      this.layer.addChild(s);
    }
    if (this.lastAnim.length < a.capacity) this.lastAnim = new Float32Array(a.capacity);
    const m = TILE * 2;
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (i >= a.count || !a.alive[i]) {
        s.visible = false;
        continue;
      }
      const px = a.x[i] * TILE;
      const py = a.y[i] * TILE;
      if (px < view.x - m || px > view.x + view.w + m || py < view.y - m || py > view.y + view.h + m) {
        s.visible = false;
        continue;
      }
      s.visible = true;
      s.position.set(px, py);
      const moving = a.anim[i] !== this.lastAnim[i];
      this.lastAnim[i] = a.anim[i];
      const st = a.state[i];
      let frame = 0;
      if (moving) frame = 1 + (Math.floor(a.anim[i] * 3) % 2);
      else if (night && st !== AnimalState.Held && st !== AnimalState.Led) frame = FRAME_LYING;
      s.texture = this.atlas.frame(a.species[i], a.seed[i] % COATS, a.dir[i], frame);
      const spec = SPECIES[a.species[i]];
      const grown = Math.min(1, a.age[i] / spec.adultAt);
      s.scale.set(ANIMAL_SCALE * (0.55 + 0.45 * grown));
      if (s.zIndex !== Math.round(py)) s.zIndex = Math.round(py);
      s.tint = i === this.selected ? 0xfff0a0 : 0xffffff;
    }
  }
}
