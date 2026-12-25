<div align="center">

# FPV Strike

**Fly FPV strike drones, bombers and an MQ-9 Reaper, right in your browser.**

### [▶ Play it now](https://fpv-strike.tadhglewis.workers.dev)

![A strike drone hitting a truck, a dropper bombing a farmhouse, a fast run through a warehouse and a Reaper blowing up a fuel depot](docs/media/hero.webp)

3 aircraft · 14 missions · 4 maps · keyboard or a real RC radio

</div>

## Pick your drone

| 7-inch strike | 10-inch dropper | MQ-9 Reaper |
| :---: | :---: | :---: |
| ![The strike drone skimming a field with its warhead slung underneath](docs/media/drone-strike.webp) | ![The dropper hovering as it releases a munition](docs/media/drone-dropper.webp) | ![The Reaper firing Hellfires high over farmland](docs/media/drone-reaper.webp) |
| Fast and one-way. **You are the missile.** | Hover, drop, fly home, rearm. | Hellfires, guided bombs and a zoom camera. |

## Everything comes down

| Blow out the walls | Flatten the lot |
| :---: | :---: |
| ![A house losing its front walls and roof, then collapsing into rubble](docs/media/break-house.webp) | ![A woolshed on a hill blown to pieces](docs/media/break-shed.webp) |

Buildings break where you hit them and fall when nothing holds them up, so go for the corners. Trees come down too. A retry puts everything back.

## Missions

| Reaper on station | Bird down | Through the works |
| :---: | :---: | :---: |
| ![A guided bomb landing on a column of vehicles](docs/media/mission-reaper.webp) | ![A strike drone flying into a helicopter](docs/media/mission-bird.webp) | ![Flying through a warehouse from door to door](docs/media/mission-works.webp) |
| Hold a village against 32 vehicles, infantry and helicopters. | Ram a troop helicopter, then stop its rescue party. | Thread the warehouse, then chase down a commander. |

| Break the convoy | Clear the trench line | Relief convoy |
| :---: | :---: | :---: |
| ![Diving on a truck in a convoy](docs/media/mission-convoy.webp) | ![Dropping a munition beside a field gun, seen from the belly camera](docs/media/mission-trench.webp) | ![Hitting an armoured vehicle in a field at sunset](docs/media/mission-escort.webp) |
| Stop an armoured column before the crossroads. | Silence the gun and clear the position from above. | Clear the ambushes ahead of two friendly trucks. |

| Destroy my house | Demolition job |
| :---: | :---: |
| ![A guided bomb landing on one house in a town, seen from the Reaper](docs/media/mission-house.webp) | ![A strike drone flying into an old woolshed on a hill](docs/media/mission-farm.webp) |
| Take one house down and leave the neighbours standing. | Flatten an old farm, one building at a time. |

**Also in there:** unmask a command truck among decoys, supply a cut-off patrol, hold a crossroads against three waves, burn a jammed fuel depot, hunt tanks between warehouses, or just mess around on the proving ground.

## It fights back

| Thermal camera | Signal jamming |
| :---: | :---: |
| ![White-hot vehicles being hit by Hellfires in the Reaper's thermal view](docs/media/thermal.webp) | ![Analog video breaking up on the way to a jammer](docs/media/jamming.webp) |
| Hunt by heat from 500 metres up. | Your video breaks up with range and near jammers. |

- **Real flight physics:** every rotor simulated 1,000 times a second, with prop wash, battery sag, wind and Betaflight-style rates.
- **Damage that matters:** chipped props cost you thrust, and tanks are weakest from the side and rear.
- **Three flight modes:** assist for beginners, angle, and full acro.
- **Your own radio:** plug in an EdgeTX or ELRS transmitter over USB and calibrate it in the game.

## Four maps, three skies

| Borova Lowlands | Kesten Works |
| :---: | :---: |
| ![A village and road among green fields under a blue sky](docs/media/map-lowlands.webp) | ![An industrial yard among wooded hills at sunset](docs/media/map-works.webp) |

| Euroa Township | Euroa Farmland |
| :---: | :---: |
| ![A country town of tin and tile roofs under a blue sky](docs/media/map-town.webp) | ![A farmhouse, water tank and woolshed on a dry grassy hill](docs/media/map-farm.webp) |

The two Euroa maps are real ground in Victoria, Australia. Streets, outlines and fence lines are mapped; building heights, rooms and the neighbours' materials are invented.

Fly any of them at midday, at sunset or under heavy cloud.

## Run it yourself

Needs Node 22.12 or newer.

```bash
npm install
npm run assets   # about 200 MB of textures, models and skies
npm run dev      # http://localhost:5199
```

<details>
<summary><b>Controls</b></summary>

| Key | FPV drones | Reaper |
| --- | --- | --- |
| W / S | Throttle | Zoom |
| A / D | Yaw | Bank |
| Arrow keys | Pitch and roll | Aim the camera |
| Enter | Arm / disarm | |
| Space | Detonate / drop | Fire a Hellfire |
| B | | Drop a guided bomb |
| M | Flight mode | Thermal view |
| C | Nose / belly camera | See the aircraft |
| R | Reset | Leave the Reaper |
| V | Watch your last good moment, once you have landed or lost the drone | Same, once you have left it |

The Reaper flies itself. Let go of the arrows near a target and the camera locks on.

</details>

<details>
<summary><b>For developers</b></summary>

Built with [three.js](https://threejs.org), TypeScript and Vite. Missions are plain data in [`src/missions.ts`](src/missions.ts), so adding one means listing its units, goals and stages.

- `npm test` runs the physics and input tests.
- `npm run deploy` publishes to Cloudflare Workers (see `wrangler.jsonc`).
- [`tools/euroa`](tools/euroa/README.md) lists the survey data behind the Euroa maps and rebuilds their files.
- **Demo videos (macOS):** `node tools/video/record-soldier.mjs final` films the infantry chase with headless Chrome. Set `GAME_URL` if the dev server isn't on port 5199. `test/stunt.js` flies the warehouse backflip and sends its frames to `tools/video/recv.mjs`.

</details>

## Credits

Textures, props and skies come from [Poly Haven](https://polyhaven.com) (CC0). The tank, APC, truck and field gun are adapted from models by yanix, Tim Samedov, Brout and Sergey Filin under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), with [links and changes here](public/vehicles/CREDITS.md).

The Euroa maps use data © State of Victoria (Department of Transport and Planning) and © Commonwealth of Australia (Geoscience Australia) 2024, and canopy heights from Meta and the World Resources Institute, all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They contain modified Copernicus Sentinel data 2025–2026. Town streets and outlines are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The data was changed for the game.
