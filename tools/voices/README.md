# Radio voices

`record.py` speaks radio lines with [Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT) and puts them through a synthesised field radio. Lines are recorded once and shipped as small files; the game never calls a voice service.

## Set up

Keep the environment and the model outside the repo. It needs ffmpeg with `rubberband`, about 15 GB of disk, about 8 GB of memory per copy, and `huggingface.co` with its download hosts (`*.hf.co`) for the first run.

```bash
uv venv -p 3.13 ~/voices-env
```

```bash
uv pip install -p ~/voices-env chatterbox-tts==0.1.7 faster-whisper pyworld "setuptools<81"
```

(`setuptools<81` is for the watermark package, which still imports `pkg_resources`.)

## Record

```bash
~/voices-env/bin/python tools/voices/record.py tools/voices/test-lines.json docs/voice-test --reel
```

The input is a JSON list:

```json
[{ "id": "driver-panicked", "speaker": "driver", "intensity": "panicked", "text": "Truck two's hit! | Shit! I'm stuck! I'm stuck! | Get them the fuck off me!" }]
```

- `speaker`: `hq`, `commander`, `driver`, `sensor` or `coach` (the flying instructor, on a cleaner line). Add more in `SPEAKERS`.
- `intensity`: quiet ones, `calm`, `warm`, `low`, `tired`, `shaken` or `whisper`, and frightened ones, `tense`, `scared`, `panicked` or `screaming`. The presets are in `INTENSITY`; a line can override any value, for example `"act": 1.3`.
- `|` splits a frightened line into phrases, each performed on its own. Two to four short phrases work best. The quiet ones are said in one go.
- `pick`, optional: the take to use for each phrase, for example `[0, 2, 0]`, once you have listened and chosen. `seed` and `radio_seed` fix the takes and the noises behind them.
- Spell things the way they are said: `H Q`, `Fourteen`.

Each line gives `<id>.m4a` (radio), `<id>-dry.m4a` (voice only) and an entry in `clips.json` with its settings and measurements. Lines already recorded are skipped, unless their text or settings changed or their words were unclear. Takes are cached in `~/.cache/fpv-strike-voices` (or `VOICE_CACHE`), so a stopped run carries on where it was, and a change to the acting or the radio needs no new recordings.

`--only id,id` records some lines, `--takes 3` asks for more clear takes to choose from (it stops after four, or after that many if you ask for more), `--force` rebuilds the clips, `--radio-only` leaves out the dry versions, `--threads 2` limits the processor use so that two copies can run side by side.

The game's lines are in `war-lines.json`; their file names are the ids. They go to `public/voice/`:

```bash
~/voices-env/bin/python tools/voices/record.py tools/voices/war-lines.json public/voice --radio-only
```

## Where the panic comes from

Chatterbox's `exaggeration` alone gives loud, not frightened: a whole line shouted on one note. Three things help more:

1. The clip the voice is copied from. Its emotion carries over, so the frightened voices copy a hoarse, desperate one.
2. One phrase at a time, each more desperate than the last (`ARC`).
3. Acting afterwards (`act`): faster, wider pitch swings, a shake, cracks on the high notes, and gasps in between. The gasp comes from Chatterbox Turbo, which knows a `[gasp]` tag.

Takes with wrong words (speech-to-text check), long gaps or an odd speed are rejected. A longer phrase is checked again once it is acted. Shouts may gain or lose a plural or a repeat, since the check is a poor judge of a few shouted words. Of the clear takes the ones that move and hurry most win, and the finished line is checked over the radio. Those are only measurements: **listen before using a clip.** If the words are not clear over the radio the clip is still written, with `"passed": false`, and the script exits with an error.

## Voices

No recording of a real person goes in. HQ is the voice built into the model. The others are copied from clips the script made itself: the built-in voice, shifted in pitch and formants. Those clips, one calm, one hoarse, and the gasp, are in `ref/`, with the approved shifted copies (`calm-1.16-1.50.wav` is the sensor operator, `calm-0.88-1.15.wav` the instructor). Keep them: they are what makes new lines match the old ones. The model's inaudible watermark is left on, and put on again after the acting and the radio, which wear it down. Gunfire, explosions, engine and radio noise are generated in code.
