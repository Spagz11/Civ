# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight settlers and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestones 1 and 2 of the landscape layer are done:

- Start menu: starting race, land type, bandit raids on or off, difficulty, world seed
- A 256 × 256 tile map generated from the land type: hills and mountains, lakes, meandering rivers,
  forests with ragged edges, clearings and groves, marshes, ore deposits, fertile soil
- Top-down pixel art drawn in code: lumpy tree canopies in many sizes and species (oak, birch, spruce,
  pine, fruit and jungle trees), undergrowth, flower meadows, wavy ground boundaries, and a look for
  each season
- People of seven races drawn from above, each with their own build, colors and features; they turn
  to face where they walk, with swinging arms and stepping feet
- People look after themselves: they wander near home, eat from the supply cart (one food a day),
  sleep on bedrolls at night, and starve if food runs out. Tap anyone to see their card.
- Touch camera, calendar (10-minute days, 5-day months, 3-month seasons), speeds up to 10x, day and night

Next: milestone 3, gathering, logging, stockpiles, building, and assigning work.

## Develop

```bash
npm install
npm run dev
```

`npm run build` type-checks and builds to `dist/`. Pushing to `main` publishes to GitHub Pages.
Testing aids: add `?day=47.5` to the URL to start on a given day (47 is winter, .5 is noon), or
`?stress=3000` to add 3,000 people of every race with a frame-rate readout.

## Code map

| Path | What it holds |
| --- | --- |
| `src/world/` | Map generation, biomes, terrain and feature types, races |
| `src/render/` | Pixel-art generators (terrain, plants, people), chunked terrain renderer, people renderer, camera, lighting |
| `src/sim/` | Game clock, population simulation, pathfinding, names |
| `src/ui/` | Start menu, in-game HUD, styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
