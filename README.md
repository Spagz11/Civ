# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight people and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestones 1 to 3 of the landscape layer are done:

- Start menu: starting race, land type, bandit raids on or off, difficulty, world seed
- A 256 × 256 tile map generated from the land type: hills and mountains, lakes, meandering rivers,
  forests with ragged edges, clearings and groves, marshes, ore deposits, fertile soil
- Top-down pixel art drawn in code: lumpy tree canopies in many sizes and species, undergrowth,
  flower meadows, wavy ground boundaries, and a look for each season
- People of seven races drawn from above, each with their own build, colors and features
- Work, managed rather than controlled:
  - Drag out **logging camps**, **foraging grounds** and **quarries**; their workers fell trees, pick
    ripe berries and fruit, and break stone, then carry it to storage
  - **Stockpiles** hold goods, shown as log stacks, stone heaps, sacks and baskets
  - **Houses** (3×3 to 7×7): laborers clear the ground, carry wood and stone to the blue blueprint,
    then build; finished houses have plank floors, walls with a door, and a bed for every two tiles
  - The **Jobs** panel sets how many people work each place; everyone else labors and hauls
- People eat from the stockpiles, sleep in a house bed if they have one (otherwise on a bedroll
  by the fire), carry goods visibly, and starve if food runs out. Tap anyone or anything for a card.
- Dark, compact interface: stat chips, speed controls, a minimap you can tap to jump, a goods list,
  and an icon toolbar. While placing, one finger drags out the area and two fingers pan and zoom.
- Touch camera, calendar (10-minute days, 5-day months, 3-month seasons), speeds up to 10x, day and night

![A finished house, a logging camp and the stockpile](docs/screenshots/m3-site.png)

Next: milestone 4, farming, food and seasons.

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
| `src/render/` | Pixel-art generators (terrain, plants, people), chunked terrain renderer, people renderer, colony renderer (zones, goods, blueprints, houses), camera, lighting |
| `src/sim/` | Game clock, people and their work, the colony (zones, stockpiles, goods, construction), pathfinding, names |
| `src/ui/` | Start menu, in-game HUD, minimap, styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
