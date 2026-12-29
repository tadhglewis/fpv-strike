# FPV Strike in Godot

Godot 4.7, for browsers first (Compatibility renderer, WebGL 2, threads) and as a Mac app. Everything in here is made, stored and drawn by Godot. The first version of the game was written with three.js; it was removed after commit `da3e8e9`, where it can still be found.

## Where things are
| Folder | What |
|---|---|
| `game/` | Starting up, flights, sticks, display, settings, saved progress |
| `sim/` | The flight model, tricks, courses, lessons. 64-bit numbers, 1000 steps a second |
| `war/` | Missions, soldiers, vehicles, the aircraft, replays |
| `world/` | A finished map while it is played: ground, city, damage, light, shaders |
| `sound/`, `ui/`, `view/` | Sounds, menus, the camera and goggle picture |
| `data/` | What people wrote: missions, words, sights, the front line. `data/menu/` is drawn by `maps/chart.gd` |
| `maps/` | The layouts of the maps (`*.json`) and what makes maps out of them. Not part of the game that is shipped |
| `assets/` | Source photographs: skies, surfaces, leaves. Not in git |
| `baked/` | Finished maps, models, pictures and sounds, as Godot resources. Not in git, served beside the game |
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
| The Mac app | `node tools/godot/build-mac.mjs` |
| The list of shaders the page builds ahead, after changing materials | `node tools/godot/bake-shaders.mjs`, then `... pack` |

**Nothing here can remake these, so keep a copy:** `baked/models`, `baked/war`, `baked/tex`, `baked/sound`, `assets`. They are the finished models, pictures and recordings themselves.

## Rules for changes
- `npm test` holds the rules against recordings of the first version. If you change a rule on purpose, its check will fail and its recording has to be made again from this game. The scripts that made the old ones are in commit `3236492`, in `tools/compare`.
- Text on screen and spoken words live in `data/`. A spoken line that changes needs a new recording.
- No coloured tape or markers on soldiers; no real flags, names or brands. The flying side has no weapons and no words of war.
- Points used in rules are `PackedFloat64Array`: `Vector3` has 32 bits and drifts. `Vector3` is fine for drawing.
- Chance comes from `Rand`, so that a battle can be played again exactly. `sort_custom` is not stable: use the index as the last key.
- Materials are `unshaded` and light themselves (`world/shaders`, `world/mats.gd`). No `discard` before a texture is read.
- After baking anything, run `node tools/godot/pack.mjs`: it makes the files a quarter smaller to download, with the same contents. After changing materials, run `tools/godot/bake-shaders.mjs` for each map and then `pack`.
- To see how long a new player waits, use `FRESH=1 node tools/godot/load.mjs 50 homes`. Without `FRESH` the Mac remembers finished shaders and the wait looks far shorter.
- In a browser everything is drawn once, without a first round for depth only (`depth_prepass` in `project.godot`), and starts at 1.1 pixels per point, going up only when there is time to spare. The first round and 1.5 pixels cost Safari a good part of its speed.
- No new arrays or objects in inner loops: scripts cost several times more in a browser.
- After adding a class: `--headless --import`, or Godot does not know its name.

## The page round the web version
`tools/godot/page` holds what Godot cannot do itself in a browser: start the engine, fetch files quickly, save a clip, send WebGL no order twice, draw straight to the page rather than through two copies, and build shaders ahead: while a mission downloads, everything its map is drawn with is built and drawn with once out of sight (`ahead.ts`, `warm.ts`). Whoever serves the game has to send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.

## Tried and measured (M3)
- **Godot's own lights and shadows** (`test/lights.tscn`), milliseconds a frame. In browsers, city: ours 17.8, Godot's 18.3 with one shadow and 20.9 with four; countryside: ours 17.4, Godot's 20.6 and 19.2. On the desktop renderer: ours 25, Godot's 31 to 199. Ours stays.
- **Metal** draws the same picture but was slower than OpenGL (22 to 27 against 21 in the city) and took a third more graphics memory.
- Drawing depth first made no difference. What limits the frame rate is the graphics card: `test/gpu.tscn` says what each part costs.
- `test/costs.gd` with `-d` says which functions a flight spends its time in. `tools/godot/hitch.mjs` slows the game down by itself: trust it for what happens in a frame, not for how long frames take.
- Timings from a busy Mac swing by half. Compare only in turns.
