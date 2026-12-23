# FPV Strike

A browser FPV drone game built with three.js and Vite. You can fly it with an EdgeTX/ELRS radio over USB (Gamepad API) or with the keyboard.

**Play it:** https://fpv-strike.tadhglewis.workers.dev

![A strike drone in acro mode flies out of a warehouse, backflips, banks right and dives onto an APC](docs/backflip-strike.gif)

*A scripted acro run: out through the warehouse doors, a backflip, then a banked dive onto an APC (`test/stunt.js`).*

## Run it

```bash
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
