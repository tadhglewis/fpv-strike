# FPV Strike in Godot

Godot 4.8, for browsers first (Compatibility renderer, WebGL 2, no threads) and as a Mac app. Everything in here is made, stored and drawn by Godot. The first version of the game was written with three.js; it was removed after commit `da3e8e9`, where it can still be found.

## Where things are
| Folder | What |
|---|---|
| `game/` | Starting up, flights, sticks, display, settings, saved progress |
| `addons/devslistened/` | Devs Listened's own add-on, unchanged. `game/saves.gd` keeps missions, medals, tricks and best runs through it, so they can follow a player to another device. Settings and radio setup stay on the device. Its script is in `tools/godot/page/index.html` |
| `sim/` | The flight model, tricks, courses, lessons. 64-bit numbers, 1000 steps a second |
| `war/` | Missions, soldiers, vehicles, the aircraft, replays |
| `world/` | A finished map while it is played: ground, city, damage, light, shaders |
| `sound/`, `ui/`, `view/` | Sounds, menus, the camera and goggle picture |
| `data/` | What people wrote: missions, words, sights, the front line. `data/menu/` is drawn by `maps/chart.gd` |
| `maps/` | The layouts of the maps (`*.json`) and what makes maps out of them. Not part of the game that is shipped |
| `source/` | What maps are made from and nothing here can make: finished textures, models, sounds, each map's look, sky photographs, and the engine's web template |
| `baked/` | Everything the game loads, made by `npm run bake` and served beside the game. Not in git and safe to throw away |
| `test/` | Checks. `golden-*.json` are recordings that every rule is checked against |

## Making things
All with `python3 tools/godot/gd.py <seconds> --path godot ...`, which stops Godot when the time is up.

| What | How |
|---|---|
| A map | `--headless -s maps/make.gd -- lowlands` (`town` and `street` first for the four city maps) |
| A sky | `--headless -s maps/make.gd -- sky-day sky-day-low` |
| What the city's windows reflect | `-s maps/photograph.gd -- kesten day` (needs a graphics card) |
| Courses, and what is printed on their gear | `--headless -s maps/make.gd -- courses`, `-s maps/prints.gd` |
| Download lists, after changing pictures or models | `--headless -s maps/make.gd -- lists` |
| The paper maps in the menus | `--headless -s maps/chart.gd` |
| The web version | `node tools/godot/build.mjs`, then `node tools/godot/serve.mjs` |
| The Mac app. It needs no connection, and keeps progress on the computer | `node tools/godot/build-mac.mjs` |
| The list of shaders the page builds ahead, after changing materials | `node tools/godot/bake-shaders.mjs`, then `... pack` |

`npm run build` does all of it from a fresh copy: it makes whatever is missing in `baked`, builds the page and fills `dist`. `npm run assets` is `bake` under its old name, for a build command that still calls it. After changing a layout, it makes that map again by itself, or use `npm run bake -- <map>`.

Making every map takes 13 minutes on an M3 and 24 on a small build machine, so finished ones are kept in the GitHub release `maps`. Each part (the skies, the city's two halves, each map, the race courses) has a file named after a checksum of what it is made from, worked out in `tools/godot/maps.mjs`. A build downloads what fits and makes only the rest. After a change on `main`, the workflow `Maps` makes what is new and adds it. Until it is done, builds make those parts themselves, which is slower. If a script outside `maps/`, `sim/`, `war/` and `world/` ever changes what a map looks like, raise `FORMAT` in `maps.mjs`.

**Anything that cannot be made by a script belongs in `source/`, in git.** If you change what is printed on course gear, the city or its skies, run `npm run bake -- prints` or `-- mirrors` on a computer with a screen: build machines have none, so those two are kept in `source/` as well.

## Adding a mission or a drone
- **Which checks to run:** first only those your change touches, such as `sh tools/godot/test.sh progress` for a mission, or `golden "driving 1/4"` for how something flies. All of them once, at the end: several run at the same time, and it takes about two minutes on four processors. What a drone weighs, and its motors, props and drag, are in `sim/airframes.gd`.
- **A mission on a map that exists** is one line in `missions` in `data/war.json`, beside the others of its group. Then run `python3 tools/godot/gd.py 300 --path godot --headless -s maps/chart.gd`, which takes a minute: the menu can't show a mission that isn't in `data/menu/chart.json`. No map is made again.
- **A drone** can be built in code, as `world/airframes.gd` does. That makes no map again either.
- **A changed layout** (`maps/<map>.json`) makes that one map again in the next build, in a minute or two, and a city map in longer. A change to a script that `scripts()` in `tools/godot/maps.mjs` lists makes all of them again, which takes 13 to 24 minutes, so avoid that for a small change.
- Don't add `.res` or `.scn` files for a player's request. They can hold code that nobody can read in a review.
- To see a mission: `npm run build`, then `node tools/godot/try-map.mjs <folder for the picture> <mission>`. It works without a graphics card, only slowly. On Linux it uses the Chromium in `/opt/pw-browsers`, or the one in `CHROME`.
- On Linux, `combat` differs from its recording in 1 of 90,207 answers. The check says so and passes.

## Rules for changes
- `npm test` holds the rules against recordings of the first version. If you change a rule on purpose, its check will fail and its recording has to be made again from this game. Three checks are known to differ: `battle pickup` and `battle pickup-fine`, where a soldier who turns exactly halfway round goes the other way, and `city`, by a hair in 2 of 17,506 answers. The scripts that made the old ones are in commit `3236492`, in `tools/compare`.
- Text on screen and spoken words live in `data/`. A spoken line that changes needs a new recording.
- No coloured tape or markers on soldiers; no real flags, names or brands. The flying side has no weapons and no words of war.
- Points used in rules are `PackedFloat64Array`: `Vector3` has 32 bits and drifts. `Vector3` is fine for drawing.
- Chance comes from `Rand`, so that a battle can be played again exactly. `sort_custom` is not stable: use the index as the last key.
- Materials are `unshaded` and light themselves (`world/shaders`, `world/mats.gd`). No `discard` before a texture is read.
- Large squares of numbers (ground heights, cover, shade, the city's lines) are saved as lossless WebP pictures, which are far smaller than Godot's own packing (`maps/tight.gd`). Reading one gives back the same bytes. A sky's photograph and reflections are their own file, `sky/<sky>-photo.res`, because day and night share one.
- A map's list only has the shared materials that can be seen on it. If the game starts to show another one by name, add it to `_surfaces` in `maps/make.gd`, or it will be missing in the browser and nowhere else.
- `npm run bake` ends with `tools/godot/pack.mjs`, which makes the files a quarter smaller to download, with the same contents. After changing materials, run `tools/godot/bake-shaders.mjs` for each map and then `pack`.
- To see how long a new player waits, use `FRESH=1 node tools/godot/load.mjs 50 homes`. Without `FRESH` the Mac remembers finished shaders and the wait looks far shorter.
- In a browser everything is drawn once, without a first round for depth only (`depth_prepass` in `project.godot`), and starts at 1.1 pixels per point, going up only when there is time to spare. The first round and 1.5 pixels cost Safari a good part of its speed.
- No new arrays or objects in inner loops: scripts cost several times more in a browser.
- After adding a class: `--headless --import`, or Godot does not know its name.

## The page round the web version
`tools/godot/page` holds what Godot cannot do itself in a browser: start the engine, fetch files quickly, save a clip, send WebGL no order twice, draw straight to the page rather than through two copies, and build shaders ahead: while a mission downloads, everything its map is drawn with is built and drawn with once out of sight (`ahead.ts`, `warm.ts`).

## Sound in a browser
The browser's own mixer plays it, beside the game, so a slow frame can't stop what is playing. `sound/` decides everything as on a desktop, and `sound/page.gd` tells the page once a frame what has changed. `tools/godot/page/sound.ts` has the same buses, filters and limiter as `sound/mixer.gd`: **change both together.** If the page has no sound to offer, Godot plays it after all. `node tools/godot/sound-gaps.mjs convoy` flies a mission and counts the silences.

In Safari a moment that the audio thread misses makes everything after it later for as long as that AudioContext lives. It adds up: 85 to 150 ms while loading and up to seconds in a long flight on a busy M3. `sound.ts` watches the clock there and moves to a new context when it has fallen behind (`fpvShell.sound.how()`). `node tools/godot/sound-behind.mjs convoy 30` shows it on a Mac.

## Tried and measured (M3)
- **Threads are off.** With them, browsers only run the game on pages sent with two special headers, and Safari and Firefox not at all inside another site's frame. They saved about a second when loading the city and nothing in flight. Without them Godot mixes sound between frames, and any frame longer than its buffer of 100 ms (`output_latency.web`) left a hole in it. So in a browser Godot doesn't play the sound: see below.
- **Godot's own lights and shadows** (`test/lights.tscn`), milliseconds a frame. In browsers, city: ours 17.8, Godot's 18.3 with one shadow and 20.9 with four; countryside: ours 17.4, Godot's 20.6 and 19.2. On the desktop renderer: ours 25, Godot's 31 to 199. Ours stays.
- **Metal** draws the same picture but was slower than OpenGL (22 to 27 against 21 in the city) and took a third more graphics memory.
- Drawing depth first made no difference. What limits the frame rate is the graphics card: `test/gpu.tscn` says what each part costs.
- `test/costs.gd` with `-d` says which functions a flight spends its time in. `tools/godot/hitch.mjs` slows the game down by itself: trust it for what happens in a frame, not for how long frames take.
- Timings from a busy Mac swing by half. Compare only in turns.
