<div align="center">

# FPV Strike

**Learn to fly FPV. Then fly it into a war.**

A drone simulator and a full campaign, in your browser. Nothing to install.

![A strike drone chasing a tank down a country road at sunset, a back flip over a rusty shed, a dropper bombing a fuel truck in a convoy, a chase through city streets, a building being blown open and a tower block collapsing](docs/media/hero.avif)

**7 lessons · 8 race courses · 29 missions · 3 drones, a Reaper and a Warthog**<br>
Fly with your own EdgeTX or ELRS radio, a gamepad or the keyboard

</div>

## Learn to fly

| Lessons | Race courses | Free flight |
| :---: | :---: | :---: |
| ![A quad lifting off the pad, hovering and landing while the instructor talks](docs/media/train-lesson.avif) | ![Racing through the start gate and into a warehouse with the lap clock running](docs/media/train-race.avif) | ![A quad doing a roll and a back flip over a barn at sunset](docs/media/train-tricks.avif) |
| From first hover to first flip, with an instructor talking you through it. | Gates against the clock, and against the ghost of your best run. | Chain tricks for points and find 30 hidden gaps. |

Never flown before? Work up through the three flight modes:

| Mode | What it does | Good for |
| --- | --- | --- |
| **Assist** | Holds height. Let go and it stops. | Your first ten minutes |
| **Angle** | Levels itself. The throttle is yours. | Learning throttle control |
| **Acro** | Nothing levels it. Full manual, like a real FPV quad. | Flips, dives and racing |

Every rotor is simulated 1,000 times a second, with prop wash, wind, battery sag and chipped props that cost you thrust.

## Use your own radio

<img align="right" hspace="16" width="400" alt="The radio setup screen showing a RadioMaster Pocket recognised and ready, with live stick positions" src="docs/media/radio-setup.avif">

Practise with the sticks you fly with. EdgeTX and ELRS radios are recognised as soon as you move a stick, and the RadioMaster Pocket has its own preset.

**USB (less delay)**
1. Plug into the radio's data port.
2. Choose **USB Joystick (HID)**.
3. Open the game and move a stick.

**Bluetooth**
1. Start **BLE Joystick** from the ExpressLRS Lua script.
2. Pair the radio with your computer.
3. Open the game and move a stick.

<br clear="right">

| Channel | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Does** | Roll | Pitch | Throttle | Yaw | Arm | Angle / acro | Fire or drop |

Different layout? Press **Calibrate** and the game learns your sticks and switches by watching them move.

**Make it feel like your quad.** Copy your Betaflight Actual rates straight in, then set the camera tilt, field of view and throttle expo. Pick a digital or analog video feed.

<details>
<summary><b>Radio not showing up?</b></summary>

- Click the game page, then move a stick or flip a switch. Browsers hide controllers until you do.
- Check the cable carries data, and that you are in the radio's data port and not its charging port.
- Choose joystick mode on the radio, not storage or serial.
- Try Chrome or Edge. Safari hides some channels.
- **Radio setup** on the menu shows exactly what the browser can see.

</details>

## Fight the campaign

Five chapters, from one village under attack to the streets of Kesten. Everyone on the ground is really fighting: soldiers take cover, drag their wounded out and call you on the radio.

| The Colonel | Break the convoy | Reaper on station |
| :---: | :---: | :---: |
| ![Flying low down a city street into a command car](docs/media/mission-kesten.avif) | ![Diving on a truck in an armoured column](docs/media/mission-convoy.avif) | ![Hellfires hitting a column of vehicles from high above](docs/media/mission-column.avif) |
| Find the right car in the city and stop it. | Stop an armoured column before it takes the village. | Hold off a battalion coming from three sides. |

| Troops on the ground | Jammers in the air |
| :---: | :---: |
| ![Soldiers firing from the grass beside a stopped convoy at sunset](docs/media/soldiers.avif) | ![The video feed breaking up on the way to a rooftop jammer at night](docs/media/jamming.avif) |
| Ring of steel: protect a trapped convoy. | Lights out: your video falls apart as you close in. |

Wrecking a house costs you points, not the mission, so keep flying.

## Pick your aircraft

| 7-inch strike | Six-rotor dropper | MQ-9 Reaper |
| :---: | :---: | :---: |
| ![The strike drone skimming a field with its warhead slung underneath](docs/media/drone-strike.avif) | ![The dropper hovering as it releases its bombs](docs/media/drone-dropper.avif) | ![The Reaper firing Hellfires high over farmland](docs/media/drone-reaper.avif) |
| Fast and one-way. **You are the missile.** | Heavy and steady. Six bombs, then home to rearm. | Hellfires, guided bombs and a thermal camera. |

The **Warthog** is a heavy attack jet that you fly by hand in the open country round Borova. It leans slowly into its turns, so line up early, dive, and strafe with the explosive rounds of its nose gun.

The last is a freestyle quad, for lessons, racing and tricks.

## Everything comes down

| Blow a hole in it | Bring the block down |
| :---: | :---: |
| ![A house losing a chunk of its front wall, then collapsing into rubble](docs/media/break-house.avif) | ![A tower block giving way and falling into a cloud of dust](docs/media/break-tower.avif) |

Buildings break where you hit them and fall when nothing holds them up. For pure demolition, start with **The tower blocks** in the side jobs. A retry puts everything back.

## Where you'll fly

| Kesten | Borova Lowlands | Kesten Works |
| :---: | :---: | :---: |
| ![The old town, river and skyscrapers of Kesten at sunset](docs/media/map-kesten.avif) | ![A road through a battered village under a blue sky](docs/media/map-lowlands.avif) | ![An industrial yard among wooded hills at sunset](docs/media/map-works.avif) |
| A city of nearly 4,000 buildings. | Villages, treelines and trenches. | Warehouses you can fly through. |

| Euroa Township | Euroa Farmland |
| :---: | :---: |
| ![A country town of tin and tile roofs under a blue sky](docs/media/map-town.avif) | ![A farmhouse, water tank and woolshed on a dry grassy hill](docs/media/map-farm.avif) |
| Real streets in Victoria, Australia. | Real hills, with an invented farm. |

## Controls

<details>
<summary><b>Keyboard</b></summary>

| Key | FPV drones | Reaper | Warthog |
| --- | --- | --- | --- |
| W / S | Throttle | Zoom | Throttle |
| A / D | Yaw | Bank | Rudder |
| Arrow keys | Pitch and roll | Aim the camera | Dive, climb and bank |
| Enter | Arm / disarm | | |
| Space | Detonate / drop | Fire a Hellfire | Hold to fire the gun |
| B | | Drop a guided bomb | |
| M | Flight mode | Thermal view | |
| C | Change camera | See the aircraft | Outside or nose view |
| R | Reset | Leave the Reaper | Send it home |
| V | Watch a replay, after you land or lose the drone | Watch a replay, after you leave | Watch a replay, after you leave |

The Reaper flies itself. Let go of the arrows near a target and the camera locks on.

</details>

A plugged-in gamepad works too. Desktop Chrome or Edge with a decent graphics card is best. If it runs slowly, lower **Graphics** in the settings.

## Run it yourself

Everything the game is made from is in this repository. You need Node 22.12 or newer and [Godot 4.8](https://godotengine.org/download). On Linux the build fetches Godot by itself.

```bash
npm install
npm run build    # downloads the finished maps, makes any that changed, then builds the game
npm run dev      # http://localhost:5210
```

**To host it**, serve the `dist` folder. It is plain files and needs nothing special from the host.

<details>
<summary><b>For developers</b></summary>

Built with [Godot](https://godotengine.org) for the web, with a small TypeScript page around it. [`godot/NATIVE.md`](godot/NATIVE.md) explains how everything is made. Missions, lessons and courses are plain data, so adding one means listing its units, goals and stages.

| Want to change | Look in |
| --- | --- |
| Missions, lessons, words | [`godot/data`](godot/data) |
| Flight physics, courses and tricks | [`godot/sim`](godot/sim) |
| Soldiers, vehicles and battles | [`godot/war`](godot/war) |
| Radio presets and calibration | [`godot/game`](godot/game) |
| The web page and its speed-ups | [`tools/godot/page`](tools/godot/page) |

- `npm test` holds the rules against recorded flights and battles, once the game is built. It expects Godot in `/Applications` or in `GODOT`.
- `npm run bake -- kesten` makes one map again after you change it.
- [`art`](art) has the source models and voice recordings, and `tools/build-*.py` makes the models in Blender.
- [`tools/euroa`](tools/euroa/README.md) lists the survey data behind the Euroa maps.

</details>

## Credits

Textures, props and skies come from [Poly Haven](https://polyhaven.com) (CC0). The tank, APC, truck and field gun are adapted from models by yanix, Tim Samedov, Brout and Sergey Filin under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with [links and changes here](art/vehicles/CREDITS.md).

The Euroa maps use data © State of Victoria (Department of Transport and Planning) and © Commonwealth of Australia (Geoscience Australia) 2024, and canopy heights from Meta and the World Resources Institute, all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They contain modified Copernicus Sentinel data 2025–2026. Town streets and outlines are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The data was changed for the game.

Kesten is an invented city. Its street patterns were informed by [OpenStreetMap](https://www.openstreetmap.org/copyright) data, © OpenStreetMap contributors.
