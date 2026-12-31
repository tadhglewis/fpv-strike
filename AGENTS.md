# Working on this game

A Godot 4.8 game that is exported for browsers. [godot/NATIVE.md](godot/NATIVE.md) says where things are, how to add a mission or a drone, and the rules for changes.

## Check a change quickly
- `npm run build` takes about a minute. It uses `godot`, or the one in `GODOT`, and the finished maps in `godot/baked`, and makes again only what changed.
- `npm test` runs all 69 checks, several at a time, in two to four minutes. Run it once, at the end.
- Before that, run only what your change touches: `sh tools/godot/test.sh golden course coach`.

| Change | Checks |
|---|---|
| How a drone flies: `sim/` | `golden` `course` `steer` `height` `coach` `sound`, and for the strike drone or the dropper also `"battle prologue"` |
| Missions, soldiers, vehicles: `war/`, `data/war.json` | `progress` `combat` `unit` `replay` `figure`, `"driving 1/4"` to `"driving 4/4"`, and `"battle <name>"` for each `test/golden-battle-<name>.json` it touches |
| What the maps hold: `world/` | `world` `city` |
| Sounds: `sound/` | `sound` |
| What is kept: `game/saves.gd`, `game/progress.gd` | `saves` `progress` |
| Keys and sticks | `input` `steer` `height` |

- `city`, `combat` (on Linux) and two of the battles are known to differ a little. The run says "known" for those and passes.
- Measure speed, climb or handling with a small script that runs `sim/` without a screen, as `test/golden.gd` does. It takes seconds. Flying in a browser without a graphics card takes minutes and says nothing about either.
- A changed flight rule makes its recording in `test/golden.json` fail. Say so in the summary, with the old and the new value.
