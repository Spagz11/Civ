# SandboxCiv

A top-down pixel-art city builder for the phone. Start with eight people and grow a city of thousands
by managing jobs, priorities and trade, through seasons and hard winters, in a world of humans, elves,
dwarves, orcs, goblins, ratkin and the cat-folk Felari.

**Play:** https://spagz11.github.io/Civ/ — on iPhone, open it in Safari, tap Share, then
**Add to Home Screen**. It then runs full screen and works offline.

## Status

Milestones 1 to 14 are done:

- Start menu: starting race, how many settlers (8, 10, 12 or 15), bandit raids on or off, difficulty,
  world seed, and **Continue** to pick up a saved game
- **Saving:** the game saves itself every two and a half minutes, whenever the app is put in the
  background or closed, and from Menu ▸ Save game. Close the app, come back, tap Continue
- **The continent:** each world seed grows a continent of 150 to 200 named provinces, with
  mountain chains, rivers running to the sea, cold tundra and glaciers in the north and warm forests,
  marshes and jungle in the south. **About twenty kingdoms** of the seven peoples hold territories across
  it, each with a capital and smaller towns, joined by roads, with wide frontiers of good wild land
  between them for settlers. The site picker fills the screen: drag
  to look around, pinch (or + and −) to zoom, with the realms tinted and named. Tap the wild land between
  them to see what settling there means: the province, its land, how hard its winters are, water, wood,
  stone and ore, farmland, whether a road passes near, overall difficulty, and the nearest kingdoms and
  how many days off they are. Then found your settlement there. The spot shapes the local map: its
  climate and season lengths, how wooded and hilly it is, a river or the sea coast on the side where
  they really lie, mountains where the continent's chains run. The provinces are the groundwork for
  conquest later.
- A 256 × 256 tile map generated from the chosen spot: hills and mountains, lakes, meandering rivers,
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
  - **Build:** houses (3×3 to 7×7), pens, a trading post, workshops and torches. Turn a building with ⟳
    while placing it, and until building starts tap it to drag its corners or turn it again
  - **Workshops:** a **brewery** turns grain into ale in wooden vats over a kettle fire, a **weaver's hall**
    turns wool into cloth on looms. Workers fetch the raw goods, work at their own bench and carry the
    finished goods to storage. Grain for brewing never takes the last three days of food. An evening cup
    of ale lifts spirits (+10% work); warm cloth halves the bite of a cold winter
  - The **People & jobs** panel sets how many people work each place; everyone else labors and hauls
  - Each race works faster or slower at some jobs (elves farm well, dwarves mine, orcs build and haul,
    Felari fish and herd, goblins and ratkin eat less and breed fast)
- **Growing the settlement:** children are born to families with a free bed and food to spare; they
  play instead of working and grow up in about 40 days. People age and in time die of old age.
  Newcomers arrive in groups when there are free beds and full stores: half of the founding race,
  the rest from any of the seven. You can turn them away in the People panel
- **The region and trade:** the World button opens a painted map of the whole continent.
  The nine towns nearest to you trade with you (the rest are too far), each with its size, distance, attitude toward you, and its own
  needs: dwarves pay well for grain and cloth and sell stone and ale, elves want cloth and sell fruit,
  orcs want ale. Build a **trading post** and give it a trader, and each town sends caravans of
  merchants and pack mules that walk in from its side of the map. Under **Trade** set, per good, what
  to sell above and what to buy below; each caravan trades at its own town's prices, which move as goods
  change hands. Bought goods are left at the post's door for haulers. Trade earns **coin** and goodwill:
  friendlier towns send caravans more often and pay a little more. Human traders bargain best
- **Threats.** Everything here grows harder with the difficulty chosen at the start:
  - **Crop blight** breaks out now and then in summer fields, worst on big fields of one crop.
    It creeps from plant to plant until farmers pull the sick plants, which is the first job they do.
  - **Sickness** (grey cough, marsh fever, red pox…) comes more often to crowded, hungry, cold
    settlements. The sick pass it to whoever stands close or shares their house; they take to their
    beds, where it harms them less, and get over it in a few days unless it kills them. Ratkin hardly
    catch it, orcs and dwarves shrug it off better than elves and goblins.
  - **Wolf packs** (mostly in autumn and winter) and lone **bears** come for the penned animals and
    anyone caught outdoors. People who are attacked fight back and grown folk nearby join them, while
    children and the rest run home to hide. Wounded beasts run; slain ones leave meat.
  - **Bandit raids** (they can be switched off on the start screen): a band gathers at the edge and its
    chief demands coin. Pay, or refuse and they come to rob the richest stockpiles, fighting anyone in
    their way, and run once half of them are down. Dead bandits drop what they stole.
  - **⚔ Call to arms**, beside the speed controls, sends every able adult after the nearest enemy.
    It pulses red while enemies are near. A red line under the speed bar names every current danger;
    tap it to look. Enemies show as red marks on the minimap. Orcs and dwarves hit hardest.
- **Happiness and law.** Every person has their own mood, made of many small things: being fed, a bed
  in a house or a bedroll by the fire, how many kinds of food are in store and whether their favorite
  is among them, warmth, health, last night's ale (dwarves sulk without it), warm clothes, mourning
  the dead, enemies about, how safe the streets feel, and who their neighbours are. Each people likes
  and dislikes others (elves can't stand orcs and goblins; dwarves dislike elves; almost everyone
  distrusts the ratkin). Tap anyone to see what pleases and upsets them.
  - Happy people work harder (up to 110%, down to 80% when miserable) and draw newcomers; a miserable
    town draws nobody, and people miserable for days pack up and leave.
  - The unhappy turn to **crime**: theft from the stores or the treasury, and brawls with neighbours
    they dislike, sometimes deadly. Goblins and ratkin turn to it soonest, elves and dwarves last.
  - A **watch house** sends guards on patrol; they chase down criminals and hand back what was stolen.
    Choose the punishment: **jail** (three days in a cell of the **jail**), the **stocks**, **exile**
    or **hanging**. Harsher punishment deters crime better, but it grieves the town and above all the
    criminal's own people. Unpunished crime erodes the law, and lawlessness makes everyone uneasy.
  - When too many are too unhappy, a **riot** breaks out: the angriest stop work and smash the stores
    until the guards round them up or a **festival** (coin and ale for everyone) calms them.
  - The **Order** button (or the mood chip at the top) opens the Happiness & law panel: the town's mood
    and law, what weighs on people, each people's mood and tastes, punishments and festivals.
- **Rooms you lay out, furnished for you:** you decide the parts that matter and the rest is placed
  where it suits that kind of room best.
  - Tap a planned building and choose **Doors** to add doors on any wall (up to three) or take them
    away. People walk in and out through every one of them.
  - **Machines:** place a brewery's vats, a weaver's looms, the trading post's counter, the watch
    house's weapon racks or the jail's cells along the walls yourself, or leave them where the plan puts them.
  - **Storehouse:** a walled store whose **shelves** hold twice what open ground does. Shelves fill a
    room in rows with aisles; tap the floor to add or remove them. Haulers fill shelves first.
  - **Furnishing:** Plain, Comfortable or Fine. Beds, the hearth, the table and chairs, chests,
    cupboards, plants, hangings, candles, workbenches and barrels arrange themselves around your doors
    and machines. Finer rooms cost more wood, stone and cloth and hold fewer beds, but they make for
    happier residents and faster workshops. A finished room can be furnished finer later from its card.
  - Every room has a **quality**, from Bare to Splendid, shown on its card.
- **Research:** build a **library** and give it scholars. At their desks they turn their hours into
  knowledge, which flows into whatever you have chosen in the **Research** panel. Elves and dwarves
  make the best scholars, orcs and goblins the worst, and finer rooms study faster. Knowledge made
  while nothing is chosen is saved up for later.
  - Technologies in six branches: **Farming** (crop rotation, husbandry, irrigation, preserving,
    calendars), **Industry** (better tools, guild crafts, bloomery iron), **Building** (joinery,
    masonry, architecture), **Society** (music, written law, herbal medicine, coinage, theatre) and
    **Learning** (writing, natural philosophy, printing), plus **Military** (see Armies below).
  - Each one makes some work faster, cheers the town, strengthens the law, eases sickness, saves food
    or firewood. Some open up something new: **Joinery** allows Fine furnishing, and **Natural
    philosophy** lets you build a **laboratory**, whose philosophers research twice as fast.
- **Seasons that change tree by tree:** leafy trees and berry bushes bud and blossom in spring, go
  deep green in summer and pale in late summer, then each follows its own autumn path (to orange and
  deep red, to brown, to gold), thins out and stands bare. Every tree runs up to a week early or late,
  in patches across a grove, so the woods never turn at once. Snow drifts in over the first days of
  winter and melts in early spring; snow and rain fall.
- **Water:** people grow thirsty (more in summer) and walk to a **well** or a river or lake edge to drink.
  Wells give clean water, which cheers people a little, and keep flowing when rivers freeze. Without
  water people go thirsty, then sicken and die.
- **Crafting:** the **Industry** menu holds the workshops: **carpenter** (wooden swords, spears, bows,
  straw and wool beds), **tannery** (leather, leather armour), **smithy** (iron, iron swords, iron armour)
  and **kiln** (bricks). Tap a workshop and use **+** and **−** on each item to queue it up; workers
  fetch the materials and make the queue in order. Wheat harvests give straw, slaughtered beasts and
  slain wolves give hides, quarries on ore give iron ore and on clay ground give clay.
- **Upgrades:** people sleep on the floor until there are better beds. Straw and wool beds made at the
  carpenter are fitted into houses on their own, best first, and better beds mean better rest. A
  finished building's card offers **Walls: Stone** (after Masonry) and then **Walls: Brick** (after
  Brick kilns): builders rebuild the walls while people go on living there, and finer walls make a
  better room and need less firewood.
- **Armies:** build **barracks** (weapon racks, room for 3 soldiers per rack) and **training grounds**
  (dummies and archery butts) from the Build menu, then open **Army** on the toolbar.
  - **Soldiers** serve full time: they drill, guard and patrol as police, and fight first.
  - The **reserve** keeps working, but a few at a time leave for three-day stints at the training
    grounds. **Mobilise reserve** calls them all up; **Stand down** sends them back to work.
  - Skill fades slowly without training. Soldiers take the best weapons and armour in store: a club
    by default, then wooden swords, spears (longer reach), bows (shoot from range), iron swords,
    leather and iron armour. More soldiers need more barracks and grounds.
  - The new **Military** research branch unlocks spears, archery, drill, iron swords, armour and
    tactics; **Industry** gains tanning, smelting and brick kilns.
- **Worlds of many shapes:** each seed now makes one of six kinds of continent: a landlocked
  heartland, a sea coast on one or two sides, a gulf, an inland sea, river lands with a great river
  down the middle, or an island. Rivers are sized from the rain that drains into them (streams,
  rivers, great rivers), basins fill into lakes, and the site picker says how the land lies:
  "Landlocked · a great river through the middle", "Sea coast to the east", "A lake to the south".
  The local map follows: a great river crossing the map with fords, a lake to one side, or no water
  but ponds and wells.
- **Bathing:** people get grubby (faster in dirty work like farming, building and smithing) and go to
  wash. A **bathhouse** (Build menu) has tubs; its attendant fetches firewood to heat the water. Hot
  baths cheer people, cold ones less; washing in a river or lake is disliked, and icy water more so.
  Felari and elves care most, goblins hardly at all. Filth makes sickness spread faster.
- **Markets:** drag out a **market** square (Industry menu). Stalls stand round its edge; tap the market
  and use **Goods** on each stall to choose what it deals in:
  - A **sell** stall is stocked from the stores by its stallholder. Townsfolk buy from it: food stalls
    feed the hungry, other goods are bought now and then, and both cheer people. Visiting caravans buy
    from it too.
  - A **buy** stall buys its good from visiting caravans, up to the amount set with **+** and **−**, and
    its keeper carries the goods to storage.
  - Each stall with goods needs one stallholder. **Add / remove stalls** lets you build stalls
    (4 wood) on the edge or take them down. Caravans now visit a market even with no trading post.
- **Roads:** **Road** and **Stone road** (after Masonry, 1 stone a tile) in the Build menu. Drag a line,
  or a wide drag for a square; builders lay them. People walk 25% faster on dirt and 50% faster on
  stone, and paths bend to keep to the roads.
- **Expectations:** as the town grows, people expect more of it, so a city needs better homes, food,
  baths and markets than a hamlet to stay just as happy.
- **Winter** in cold lands: each house burns firewood every day, the camp fire too; people who sleep
  cold lose warmth and then health
- People eat from the stockpiles, sleep in a house bed if they have one (otherwise on a bedroll
  by the fire), carry goods visibly, and starve or freeze if neglected. Tap anyone or anything for a card.
- Dark, compact interface: stat chips, speed controls, a minimap you can tap to jump, a goods list,
  and an icon toolbar. While placing, one finger drags out the area and two fingers pan and zoom.

![A market: stalls round a cobbled square](docs/screenshots/m13m-market.png)
![Choosing what a stall sells or buys](docs/screenshots/m13m-picker.png)
![A bathhouse with people in the tubs](docs/screenshots/m13b-bath.png)
![A dirt road and stone roads](docs/screenshots/m13r-roads.png)
![A river-lands world in the site picker](docs/screenshots/m13w-pick17.png)
![A gulf world in the site picker](docs/screenshots/m13w-pick12345.png)
![The Army panel: soldiers, reserve and the store of arms](docs/screenshots/m12a-panel1.png)
![Training grounds with dummies and archery butts](docs/screenshots/m12a-training.png)
![A carpenter's queue](docs/screenshots/m12c-card1.png)
![A smithy: forge and anvil](docs/screenshots/m12c-smithy.png)
![A house rebuilt in brick](docs/screenshots/m12u-brick.png)
![Autumn: every tree on its own path](docs/screenshots/m12-autumn.png)
![Winter: bare trees and snow drifts](docs/screenshots/m12-winter.png)
![A well](docs/screenshots/m12-water-well.png)
![The Research panel with the Military branch](docs/screenshots/m12-research.png)
![The Research panel](docs/screenshots/m11-panel.png)
![A library: desks, bookcases and a rug](docs/screenshots/m11-library.png)
![A laboratory with flasks and retorts](docs/screenshots/m11-lab.png)
![Placing doors and shelves in a planned storehouse](docs/screenshots/m10-shelves.png)
![A storehouse with goods on its shelves](docs/screenshots/m10-store.png)
![A finely furnished house: rug, table and chairs, hearth, plants and hangings](docs/screenshots/m10-fine.png)
![The Happiness & law panel during a riot](docs/screenshots/m9-panel.png)
![Prisoners in the jail's cells, a guard with his spear in the watch house](docs/screenshots/m9-jail.png)
![Rioters, flushed red, smashing the stores](docs/screenshots/m9-riot.png)
![Choosing where to settle on the continent](docs/screenshots/m8-pick.png)
![The World panel: the continent and your trading partners](docs/screenshots/m8-world.png)
![Townsfolk fighting off a wolf pack](docs/screenshots/m7-wolves.png)
![Hooded bandits raiding the stores](docs/screenshots/m7-raid.png)
![The bandit chief's demand](docs/screenshots/m7-demand.png)
![Blight in a wheat field](docs/screenshots/m7-blight.png)
![The region map with the towns of the seven peoples](docs/screenshots/m6-region.png)
![A caravan with pack mules at the trading post](docs/screenshots/m6-caravan.png)
![A brewery: vats and the kettle fire](docs/screenshots/m6-brewery.png)
![Standing trade orders](docs/screenshots/m6-trade.png)
![Houses, pens of sheep and cows, and the camp](docs/screenshots/m5-pens.png)
![Wheat, vegetables and clover](docs/screenshots/m5-crops.png)

Milestone 14 also brought:

- **Goods decay:** milk, fish and meat spoil within days, fruit and vegetables more slowly, grain and
  rations hardly at all; hides rot, wood and cloth weather, weapons rust; stone and metal last. Goods
  lying loose go twice as fast as in a stockyard, and on a **warehouse's** shelves they last more than
  three times as long. Food keeps better in winter. A daily note says what spoiled and what to do
- **Haulers:** each warehouse takes haulers (Jobs, or + hauler on its card). With a handcart they carry
  twice what a laborer does: first anything lying loose, then perishables from the open yards onto the
  shelves
- **Phone in portrait:** the toolbar and every menu fit an upright phone
- **Pens:** herders cut wild grass for the trough when there is no fodder

Milestone 15: services and city life, in a new **City** menu (House, Eatery, Tavern, Bathhouse,
Hospital, Graveyard, Well, Market and the street decorations):

- **Frontiers:** the continent keeps wild, unclaimed land between the kingdoms, so there is room to
  settle (new games only; saved games keep their map)
- **Eateries:** cooks fetch a mix of foods and cook them, 2 raw into 3 hot meals. Hungry people eat
  there first. A hot meal fills more, and people like a varied diet and tire of the same dish
- **Taverns:** keepers fetch ale and serve it at the tables; people drop in after work in the evening
- **Graveyards:** laborers carry the dead to a plot and bury them under a headstone. Bodies left lying
  weigh on everyone, and after five days they are gone, with a note in the news
- **Hospitals:** physicians tend the sick and wounded in sickbeds. Patients heal five times as fast and
  their illness does a quarter of the harm
- **Decorations:** flower beds, statues and fountains brighten the street for homes nearby. Elves care
  most, orcs and goblins least. Flowers are bare in winter; fountains also give water like a well
- **Needs that grow with the town:** a town of 20 expects a graveyard, 30 an eatery, 40 a tavern,
  50 a market, 60 a hospital, 80 a bathhouse and 100 a statue or fountain. Each one missing costs
  happiness; Order ▸ What the town expects lists them, and a note comes when one falls due. From 40
  people, homes on a drab street are a little less happy

Milestone 16: a town that grows into its buildings.

- **Buildings unlock as the town grows**, as in Songs of Syx. A hamlet starts with the basics (house,
  graveyard, well, torch, flowers, warehouse, library, road, pen, brewery, carpenter). A village of 20
  adds the eatery, weaver, trading post and watch house; a town of 40 the tavern, market, jail,
  bathhouse, barracks and training grounds; a city of 80 the fountain. Some also need research
  (tannery, smithy, kiln, laboratory, hospital via Herbal medicine, statues and fountains via Masonry)
  or another building first (a jail needs a watch house, a tavern a brewery). Locked buildings are
  hidden from the menus; a line under each menu says what comes next, and a note announces each unlock
- **A red dot marks what the town needs now**, and the reason shows when you pick it: people sleeping
  rough, the unburied dead, food spoiling in the open, rivers about to freeze, no warm clothes before
  winter, people on the floor, the sick, crime with no guards, ale lovers with no ale, and the services a
  town of its size expects
- **Torches keep crime off lit streets:** thefts and brawls within 7 tiles are less than half as likely
- **The camp packs up:** when the first house is built the tents come down and the cart is broken up for
  timber; the camp fire burns out once everyone has a bed
- A first-steps note for new games

Next: milestone 17.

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
| `src/world/` | Map generation, biomes, terrain and feature types, races, the continent (provinces, rivers, towns) and the region of towns you trade with |
| `src/core/` | Random numbers, noise, and the color grade every texture passes through |
| `src/render/` | Pixel-art generators (terrain, plants, people, animals), chunked terrain renderer, building art, people renderer, colony renderer (zones, fields, goods, blueprints, houses), light map, moving shadows, camera |
| `src/sim/` | Game clock, people and their work, the colony (zones, crops, stockpiles, goods, construction), animals and pens, room planning (doors, machines, shelves, furniture), research and technologies, workshops and crafting queues, building upgrades, the army (soldiers, reserve, training, arms), thirst and wells, weather, caravans and trade, sickness, wolves, bears and bandits, happiness, crime, guards and punishment, births and immigration, pathfinding, names |
| `src/ui/` | Start menu, site picker on the continent, in-game HUD, minimap, the World panel (region map and trade orders), styles |
| `src/game.ts` | One running settlement: ties map, clock, camera and interface together |
