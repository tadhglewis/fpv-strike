# Radio voices

`record.py` speaks radio lines with [Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT) and puts them through a synthesised field radio. Lines are recorded once and shipped as small files; the game never calls a voice service.

## Set up

Keep the environment and the model outside the repo. It needs ffmpeg with `rubberband`, about 10 GB of disk, about 6 GB of memory per copy, and `huggingface.co` with its download hosts for the first run.

```bash
uv venv -p 3.13 ~/voices-env
```

```bash
uv pip install -p ~/voices-env chatterbox-tts==0.1.7 faster-whisper "setuptools<81"
```

(`setuptools<81` is for the watermark package, which still imports `pkg_resources`.)

## Record

```bash
~/voices-env/bin/python tools/voices/record.py tools/voices/test-lines.json docs/voice-test --reel
```

The input is a JSON list:

```json
[{ "id": "driver-panicked", "speaker": "driver", "intensity": "panicked", "text": "Truck two's hit! I'm stuck!" }]
```

- `speaker`: `hq`, `commander` or `driver`. Add more in `SPEAKERS`.
- `intensity`: `calm`, `tense`, `scared`, `panicked` or `screaming`. The presets are in `INTENSITY`; a line can override any of them, for example `"exaggeration": 1.8`.
- Spell things the way they are said: `H Q`, `Fourteen`.

Each line gives `<id>.m4a` (radio), `<id>-dry.m4a` (voice only) and an entry in `clips.json` with its settings and measurements. Lines already recorded are skipped, unless their text or settings changed. Takes are cached in `~/.cache/fpv-strike-voices` (or `VOICE_CACHE`), so a stopped run carries on where it was.

`--only id,id` records some lines, `--takes 8` makes more takes, `--force` rebuilds the clips from cached takes, `--threads 2` limits the processor use so that two copies can run side by side.

## How a take is chosen

Takes with wrong words (speech-to-text check), long gaps or an odd speed are rejected. Of the rest, the take whose pitch is closest to the target for its intensity wins. That is only a measurement: **listen before using a clip.** If no take passes, the best one is still written, with `"passed": false`, and the script exits with an error.

## Voices

No recording of a real person goes in. HQ is the voice built into the model. The commander and the driver are copied from clips the script makes itself: the built-in voice, shifted down or up in pitch and formants. Those clips live in the cache; deleting it, or using another machine, can change the voices slightly. The model's inaudible watermark is left on. Gunfire, explosions, engine and radio noise are generated in code.
