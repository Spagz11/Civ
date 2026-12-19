# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight people and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestones 1 to 5 of the landscape layer are done:

- Start menu: starting race, land type, bandit raids on or off, difficulty, world seed
- A 256 × 256 tile map generated from the land type: hills and mountains, lakes, meandering rivers,
  forests with ragged edges, clearings and groves, marshes, ore deposits, fertile soil
- Top-down pixel art drawn in code, all through one muted, earthy color grade: trees of many species,
  undergrowth, wavy ground boundaries, a look for each season, and houses drawn at double resolution
  with narrow plank floors, dark-outlined timber walls, beds made up against the walls, a hearth, a set
  table, barrels and sacks in the corners
- **Light and shadow:** shadows swing from west to east through the day and stretch at dawn and
  dusk; at night the land goes dark and only fires, hearths, door lanterns and torches light it,
  throwing shadows away from the flame
- People of seven races drawn from above, each with their own build, colors and features
- Work, managed rather than controlled:
  - **Zones** (Farm, Logging, Forage, Quarry, Fishing) and **Stockpiles**, dragged out with one finger
  - **Farms:** pick a crop per farm: **wheat** (grain), **vegetables** (quick, hard on the soil) or
    **clover** (fodder for animals, gives the soil back what grain takes). Till, sow, **weed** (weedy
    crops grow at half speed), harvest. Each harvest wears the **soil** down; clover and fallow restore
    it. Frost kills what is left in the fields
  - **Animal pens:** build a fenced pen and pick cows, pigs, chickens, sheep or goats. Its herders go out
    and rope wild animals from the herds on the map and lead them home. A pen breeds only once it holds a
    male and a female and the herd is fed: clover fodder first, then grain or vegetables, but never the
    last three days of the people's food; animals graze inside the pen in spring and summer. Hungry
    herds stop breeding and then starve. Herders collect milk, eggs and wool, and slaughter grown
    animals above the number you set to keep, never leaving fewer than a breeding pair
  - **Fishing** from a shore, except under winter ice
  - **Build:** houses (3×3 to 7×7) and torches. Turn a house with ⟳ while placing it, and until building
    starts tap it to drag its corners or turn it again
  - The **People & jobs** panel sets how many people work each place; everyone else labors and hauls
  - Each race works faster or slower at some jobs (elves farm well, dwarves mine, orcs build and haul,
    Felari fish and herd, goblins and ratkin eat less and breed fast)
- **Growing the settlement:** children are born to families with a free bed and food to spare; they
  play instead of working and grow up in about 40 days. People age and in time die of old age.
  Newcomers arrive in groups when there are free beds and full stores: half of the founding race,
  the rest from any of the seven. You can turn them away in the People panel
- **Winter** in cold lands: each house burns firewood every day, the camp fire too; people who sleep
  cold lose warmth and then health
- People eat from the stockpiles, sleep in a house bed if they have one (otherwise on a bedroll
  by the fire), carry goods visibly, and starve or freeze if neglected. Tap anyone or anything for a card.
- Dark, compact interface: stat chips, speed controls, a minimap you can tap to jump, a goods list,
  and an icon toolbar. While placing, one finger drags out the area and two fingers pan and zoom.

![Houses, pens of sheep and cows, and the camp](docs/screenshots/m5-pens.png)
![Wheat, vegetables and clover](docs/screenshots/m5-crops.png)

Next: milestone 6, trade and the region map.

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
| `src/core/` | Random numbers, noise, and the color grade every texture passes through |
| `src/render/` | Pixel-art generators (terrain, plants, people, animals), chunked terrain renderer, building art, people renderer, colony renderer (zones, fields, goods, blueprints, houses), light map, moving shadows, camera |
| `src/sim/` | Game clock, people and their work, the colony (zones, crops, stockpiles, goods, construction), animals and pens, births and immigration, pathfinding, names |
| `src/ui/` | Start menu, in-game HUD, minimap, styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
