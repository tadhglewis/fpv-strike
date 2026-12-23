# FPV Strike

A browser FPV drone game built with three.js and Vite. You can fly it with an EdgeTX/ELRS radio over USB (Gamepad API) or with the keyboard.

**Play it:** https://fpv-strike.tadhglewis.workers.dev

![A strike drone in acro mode flies out of a warehouse, backflips, banks right and dives onto an APC](docs/backflip-strike.gif)

*A scripted acro run: out through the warehouse doors, a backflip, then a banked dive onto an APC (`test/stunt.js`).*

## The game

In game it's called **Last Mile**. You launch FPV drones from a pad, fly them out through goggle-style video, and take out vehicle targets across two maps. Each mission gives you a limited stock of two airframes, so you have to pick the right drone for each target.

### Missions

| Mission | Map | Drones | Brief |
| --- | --- | --- | --- |
| **Proving ground** | Borova Lowlands | Unlimited | Practice range: derelict vehicles in the open with no return fire. Learn how each airframe carries its load. |
| **Break the convoy** | Borova Lowlands | 6 strike, 2 dropper | An armoured column is moving south through the village. Stop it before it clears the crossroads. The lead tank wears a roof cage, so hit it in the side or from behind. |
| **Clear the trench line** | Borova Lowlands | 4 strike, 5 dropper | Infantry hold the western trench with a howitzer behind them. Silence the gun and clear the position. Suits the dropper: hover high, release, go home to rearm. |
| **Burn the depot** | Kesten Works | 6 strike, 3 dropper | A fuel depot sits under a jammer that breaks up your video the closer you get. Kill the jammer first. |
| **Steel in the yard** | Kesten Works | 7 strike, 2 dropper | A tank platoon is refitting between the warehouses. Fly the gaps (the doors are open at both ends, and so are the windows) and hit it before it moves out. |

### Maps

- **Borova Lowlands**: farmland cut by treelines, with a shelled village and a trench line.
- **Kesten Works**: an industrial yard and fuel depot in pine-covered hills.

Each mission can be flown at midday with broken cloud, under low sun, or overcast.

### Drones

- **7-inch strike**: fast and one-way. Fly it into the target, or detonate it by hand. Where and how squarely it hits matters: tanks are tougher than APCs and trucks, and fuel tanks and ammo stacks go up big.
- **10-inch dropper**: heavy and reusable. It carries four munitions and rearms when you land it back on the pad. A drop-point marker shows where a release will land.

Targets include tanks, APCs, trucks, howitzers, ammo stacks, fuel tanks, a signal jammer and infantry squads.

### Flight

- **Physics:** each rotor is simulated at 1 kHz, including motor and prop dynamics, battery sag, ground effect, prop wash, gusting wind and drag. Rates follow Betaflight's "Actual" curves.
- **Flight modes:** **assist** holds altitude and is the easiest way to start, **angle** levels itself, and **acro** is full rate mode.
- **Goggle feed:** a Betaflight-style OSD (speed, altitude, battery, link quality, targets) over an HD digital, analog or clean video feed. The signal breaks up with range and under jamming.
- **Settings:** camera tilt for each drone, field of view, angle limit, throttle expo, graphics quality, objective markers and an endless-battery option.
- **Radio support:** a step-by-step calibration wizard for any USB or Bluetooth joystick radio, with presets for EdgeTX and ELRS. Without a radio, the keyboard works for everything.

## Run it

```bash
nvm use       # Node 22.12 or newer
npm install
npm run assets   # downloads the CC0 Poly Haven textures, models and skies (~118 MB) into public/assets
npm run dev      # http://localhost:5199
```

## Keyboard

| Key | Action |
| --- | --- |
| W / S | Throttle |
| A / D | Yaw |
| Arrow keys | Pitch and roll |
| Enter | Arm / disarm |
| Space | Release munition / detonate |
| M | Flight mode (assist → angle → acro) |
| C | Camera (nose / belly) |
| R | Reset |

## Deploy

The game is a static site served by Cloudflare Workers static assets (see `wrangler.jsonc`):

```bash
npm run deploy
```

## Recording demo videos

`test/stunt.js` flies a scripted stunt run and streams frames to `tools/video/recv.mjs`; `tools/video/enc.swift` and `mux.swift` turn them into an MP4 on macOS. See the comments in those files.
