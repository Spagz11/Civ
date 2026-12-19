# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight people and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestones 1 to 4 of the landscape layer are done:

- Start menu: starting race, land type, bandit raids on or off, difficulty, world seed
- A 256 × 256 tile map generated from the land type: hills and mountains, lakes, meandering rivers,
  forests with ragged edges, clearings and groves, marshes, ore deposits, fertile soil
- Top-down pixel art drawn in code: trees of many species, undergrowth, flower meadows, wavy ground
  boundaries, a look for each season, and detailed houses with plank floors, timber walls, stone
  corner posts, windows, beds made up against the walls, a hearth, a table on a woven rug
- **Light and shadow:** shadows swing from west to east through the day and stretch at dawn and
  dusk; at night the land goes dark and only fires, hearths, door lanterns and torches light it,
  throwing shadows away from the flame
- People of seven races drawn from above, each with their own build, colors and features
- Work, managed rather than controlled:
  - **Zones** (Farm, Logging, Forage, Quarry, Fishing) and **Stockpiles**, dragged out with one finger
  - **Farms:** till, sow in spring (also summer in milder lands), crops grow through the season, and the
    harvest depends on the soil's fertility; frost kills what is left in the fields
  - **Fishing** from a shore, except under winter ice
  - **Build:** houses (3×3 to 7×7) and torches. Turn a house with ⟳ while placing it, and until building
    starts tap it to drag its corners or turn it again
  - The **Jobs** panel sets how many people work each place; everyone else labors and hauls
- **Winter** in cold lands: each house burns firewood every day, the camp fire too; people who sleep
  cold lose warmth and then health
- People eat from the stockpiles, sleep in a house bed if they have one (otherwise on a bedroll
  by the fire), carry goods visibly, and starve or freeze if neglected. Tap anyone or anything for a card.
- Dark, compact interface: stat chips, speed controls, a minimap you can tap to jump, a goods list,
  and an icon toolbar. While placing, one finger drags out the area and two fingers pan and zoom.

![A finished house, a logging camp and the stockpile](docs/screenshots/m3-site.png)

Next: milestone 5, births, immigration and the other races joining.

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
| `src/render/` | Pixel-art generators (terrain, plants, people), chunked terrain renderer, building art, people renderer, colony renderer (zones, fields, goods, blueprints, houses), light map, moving shadows, camera |
| `src/sim/` | Game clock, people and their work, the colony (zones, stockpiles, goods, construction), pathfinding, names |
| `src/ui/` | Start menu, in-game HUD, minimap, styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
