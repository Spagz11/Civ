# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight settlers and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestone 1 of the landscape layer (map and camera) is done:

- Start menu: starting race, land type, bandit raids on or off, difficulty, world seed
- A 256 × 256 tile map generated from the land type: hills and mountains, lakes, meandering rivers,
  forests, marshes, ore deposits, fertile soil
- Pixel art drawn in code, with a different look for each season (spring flowers, autumn leaves, snow)
- Touch camera: drag to pan with momentum, pinch to zoom, tap a tile to inspect it
- Calendar: a 10-minute day at 1x, 5-day months, 3-month seasons; speeds from pause to 10x
- Day and night lighting, with a campfire glow at the settlers' camp

Next: milestone 2, settlers who walk, eat and sleep, and a stress test with 3,000 citizens.

## Develop

```bash
npm install
npm run dev
```

`npm run build` type-checks and builds to `dist/`. Pushing to `main` publishes to GitHub Pages.
Testing aid: add `?day=47.5` to the URL to start on a given day (47 is winter, .5 is noon).

## Code map

| Path | What it holds |
| --- | --- |
| `src/world/` | Map generation, biomes, terrain and feature types, races |
| `src/render/` | Pixel-art generator, chunked terrain renderer, camera, lighting, sprites |
| `src/sim/` | Game clock and calendar |
| `src/ui/` | Start menu, in-game HUD, styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
