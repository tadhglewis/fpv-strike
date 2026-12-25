"""Records radio lines with Chatterbox and puts them through a synthesised field radio. See README.md next to this file.
   python tools/voices/record.py tools/voices/test-lines.json docs/voice-test [--only id,id] [--takes 5] [--force] [--reel]
Each line gives <id>.m4a (radio) and <id>-dry.m4a, plus an entry in <out>/clips.json. Lines already recorded are skipped.
No recordings of people go in: every voice is the model's own default voice, or that voice shifted in pitch and formants."""
import argparse, fcntl, hashlib, json, os, re, subprocess, sys, time, warnings
from contextlib import contextmanager
from pathlib import Path
import numpy as np
warnings.filterwarnings('ignore')

SR = 24000
CACHE = Path(os.environ.get('VOICE_CACHE', Path.home() / '.cache' / 'fpv-strike-voices'))  # takes and references, never in the repo

# shift: size of the voice, 1 = the default voice; moves the formants and, unless 'pitch' says otherwise, the pitch with them.
# (A small voice at full pitch turns cartoonish when it panics, so the driver keeps a normal pitch.) scene: what the microphone hears behind the voice.
SPEAKERS = {
    'hq':        {'shift': 1.00, 'scene': 'desk'},
    'commander': {'shift': 0.84, 'scene': 'firefight'},
    'driver':    {'shift': 1.18, 'pitch': 0.93, 'scene': 'truck'},
}
# mood: which reference the voice is copied from (the emotion of the reference
# carries over, and does more than exaggeration: tense and scared sounded flat when copied from milder ones). lift: how far above the
# speaker's calm pitch the line should sit, in semitones; of the good takes the closest one wins. drive: microphone overdrive.
INTENSITY = {
    'calm':      {'exaggeration': 0.45, 'cfg_weight': 0.50, 'temperature': 0.70, 'mood': 'calm',     'lift': 0,  'drive': 1.3},
    'tense':     {'exaggeration': 0.90, 'cfg_weight': 0.40, 'temperature': 0.85, 'mood': 'panicked', 'lift': 14, 'drive': 1.8},
    'scared':    {'exaggeration': 1.25, 'cfg_weight': 0.35, 'temperature': 0.90, 'mood': 'panicked', 'lift': 18, 'drive': 2.4},
    'panicked':  {'exaggeration': 1.50, 'cfg_weight': 0.30, 'temperature': 0.90, 'mood': 'panicked', 'lift': 20, 'drive': 3.2},
    'screaming': {'exaggeration': 2.00, 'cfg_weight': 0.25, 'temperature': 1.00, 'mood': 'panicked', 'lift': 22, 'drive': 4.5},
}
MOODS = {  # text, exaggeration, cfg_weight, temperature of the reference clips
    'calm':     ('Copy that. We are holding at the crossroads and we can see the whole road from here. Send the next truck when you are ready.', 0.5, 0.5, 0.7),
    'scared':   ("I can hear them! They're right behind the wall! Stay down, stay down! I don't know how many there are! Please, hurry up!", 1.1, 0.4, 0.8),
    'panicked': ("Move! Move! Get down! They're right on top of us! Come on, come on, go! We have to get out of here right now!", 1.5, 0.3, 0.9),
}
# Small steps around the preset, so the takes differ in more than the seed.
STEPS = [(1.0, 0.0, 0.0), (1.15, -0.05, 0.05), (0.87, 0.05, -0.05), (1.0, -0.08, 0.1), (1.25, 0.0, 0.0), (0.8, 0.1, 0.0)]

# ---------- speech ----------
_tts = _stt = None
def tts():
    global _tts
    if _tts is None:
        from chatterbox.tts import ChatterboxTTS  # its inaudible Perth watermark stays on
        _tts = ChatterboxTTS.from_pretrained('cpu'); _tts.default = _tts.conds
    return _tts
def stt():
    global _stt
    if _stt is None:
        from faster_whisper import WhisperModel
        _stt = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=2)
    return _stt

@contextmanager
def lock(path):  # several copies of the script may run side by side
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w') as f:
        fcntl.flock(f, fcntl.LOCK_EX); yield

def generate(path, text, voice, seed, exaggeration, cfg_weight, temperature):
    import soundfile as sf, torch
    m = tts(); t = time.time()
    if voice: m.prepare_conditionals(str(voice), exaggeration=exaggeration)
    else: m.conds = m.default
    torch.manual_seed(seed)
    wav = m.generate(text, exaggeration=exaggeration, cfg_weight=cfg_weight, temperature=temperature)[0].numpy()
    tmp = path.with_suffix('.part.wav'); sf.write(tmp, wav, SR); os.replace(tmp, path)
    return time.time() - t

def base_clip(mood):
    """The default voice in that mood. The other speakers are shifted copies of it."""
    text, ex, cfg, temp = MOODS[mood]; base = CACHE / 'ref' / f'{mood}-base.wav'
    with lock(CACHE / 'ref' / f'{mood}.lock'):
        for seed in range(1, 7):
            if base.exists(): break
            tmp = CACHE / 'ref' / f'{mood}-try{seed}.wav'
            if not tmp.exists(): generate(tmp, text, None, seed, ex, cfg, temp)
            if word_errors(text, transcribe(load(tmp))[0]) <= 2: os.replace(tmp, base)
    if not base.exists(): sys.exit(f'no usable reference for {mood}')
    return base
def reference(speaker, mood):
    """The clip the voice is copied from. None = the voice built into the model."""
    shift = SPEAKERS[speaker]['shift']
    if shift == 1 and mood == 'calm': return None
    pitch = SPEAKERS[speaker].get('pitch', shift); base = base_clip(mood); out = CACHE / 'ref' / f'{mood}-{shift:.2f}-{pitch:.2f}.wav'
    fx = f'rubberband=pitch={shift}:formant=shifted' + (f',rubberband=pitch={pitch / shift}:formant=preserved' if pitch != shift else '')
    with lock(CACHE / 'ref' / f'{mood}.lock'):
        if not out.exists(): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', base, '-af', fx, '-ar', str(SR), out], check=True)
    return out

def load(path):
    import soundfile as sf
    return sf.read(path, dtype='float32')[0]

# ---------- checks ----------
def transcribe(wav):
    import librosa
    segs, _ = stt().transcribe(librosa.resample(wav, orig_sr=SR, target_sr=16000), beam_size=5, language='en', condition_on_previous_text=False)
    segs = list(segs)
    return ' '.join(s.text.strip() for s in segs), float(np.mean([s.avg_logprob for s in segs])) if segs else -9.0

NUMBERS = dict(zip('0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20'.split(),
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split()))
def words(text):
    text = re.sub(r'([a-z])(\d)', r'\1 \2', re.sub(r"['’]", '', text.lower())); text = re.sub(r'\b(\d+)(s?)\b', lambda m: NUMBERS.get(m[1], m[1]) + m[2], text)
    return re.sub(r'\bh q\b', 'hq', ' '.join(re.findall(r'[a-z0-9]+', text))).split()
def word_errors(want, got):
    a, b = words(want), words(got); d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, d[0] = d[0], i
        for j, y in enumerate(b, 1): prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (x != y))
    return d[-1]

def trim(wav):
    import librosa
    _, (a, b) = librosa.effects.trim(wav, top_db=38, frame_length=1024, hop_length=256)
    wav = wav[max(0, a - 480):b + 1200].copy(); n = 240
    wav[:n] *= np.linspace(0, 1, n); wav[-n:] *= np.linspace(1, 0, n); return wav

def measure(wav, text):
    import librosa, pyloudnorm
    f0, voiced, _ = librosa.pyin(wav, fmin=60, fmax=700, sr=SR, frame_length=2048, hop_length=480)
    f = f0[voiced & np.isfinite(f0)]; f = f if len(f) else np.array([1.0])
    rms = librosa.feature.rms(y=wav, frame_length=1024, hop_length=256)[0]; quiet = rms < rms.max() * 10 ** (-35 / 20)
    gap = run = 0
    for q in quiet: run = run + 1 if q else 0; gap = max(gap, run)
    p = np.percentile(f, [10, 50, 90]); sec = len(wav) / SR
    return {'seconds': round(sec, 2), 'words_per_second': round(len(words(text)) / sec, 2), 'pitch_hz': round(float(p[1])),
            'pitch_range_semitones': round(float(12 * np.log2(p[2] / p[0])), 1), 'lufs': round(float(pyloudnorm.Meter(SR).integrated_loudness(wav)), 1),
            'longest_gap': round(gap * 256 / SR, 2)}

def faults(line, m, errors):
    out = []
    if errors: out.append(f'{errors} wrong words')
    if m['longest_gap'] > 0.9: out.append('long gap')
    if not 1.2 <= m['words_per_second'] <= 6: out.append('odd speed')
    if m['lufs'] < -40: out.append('nearly silent')
    return out

# ---------- radio ----------
def band(x, lo, hi, order=4):
    from scipy.signal import butter, sosfilt
    return sosfilt(butter(order, [lo, hi], 'band', fs=SR, output='sos'), x)
def smooth(x, ms):
    from scipy.signal import lfilter
    a = np.exp(-1 / (SR * ms / 1000)); return lfilter([1 - a], [1, -a], x)
def rms(x): return float(np.sqrt(np.mean(x ** 2)) + 1e-9)
def voiced_rms(x):
    e = smooth(x ** 2, 30); return float(np.sqrt(e[e > e.max() * 0.03].mean()) + 1e-9)
def compress(x, threshold, ratio):
    env = np.sqrt(smooth(x ** 2, 12)) + 1e-6; return x * np.minimum(1, (env / threshold) ** (1 / ratio - 1))
def add(dst, src, at):
    at = int(at); n = min(len(src), len(dst) - at)
    if n > 0: dst[at:at + n] += src[:n]

def gunfire(n, rng, bursts):
    out = np.zeros(n)
    for _ in range(bursts):
        at = rng.uniform(0, n); far = rng.uniform(0.25, 1); rate = rng.uniform(0.085, 0.12) * SR
        for k in range(rng.integers(3, 9)):
            t = np.arange(int(0.16 * SR)) / SR; crack = rng.standard_normal(len(t)) * (np.exp(-t * 130) + 0.22 * np.exp(-t * 28))
            add(out, band(crack, 250, 1500 + 3500 * far, 2) * far, at + k * rate + rng.uniform(0, 0.006) * SR)
    return out
def explosions(n, rng, count):
    out = np.zeros(n)
    for _ in range(count):
        t = np.arange(int(1.8 * SR)) / SR; noise = rng.standard_normal(len(t))
        boom = band(noise, 40, 420, 2) * 3 * np.exp(-t * 2.6) + band(noise, 300, 1400, 2) * np.exp(-t * 7)
        add(out, boom * np.minimum(1, t / 0.006) * rng.uniform(0.6, 1), rng.uniform(0, max(1, n - SR)))
    return out
def engine(n, rng):
    t = np.arange(n) / SR; phase = 2 * np.pi * np.cumsum(38 + 5 * np.sin(2 * np.pi * 0.23 * t + rng.uniform(0, 6)) + smooth(rng.standard_normal(n), 60) * 60) / SR
    tone = sum(np.sin(phase * k + rng.uniform(0, 6)) / k ** 0.7 for k in range(1, 34))
    return tone * (1 + 0.3 * np.sin(phase / 2)) + band(rng.standard_normal(n), 80, 900, 2) * 2.5

def unit(x): return x / rms(x)
def background(scene, n, rng):  # returns the bed and its level against the voice, dB
    if scene == 'firefight': return unit(unit(gunfire(n, rng, max(3, int(n / SR * 1.3)))) + 0.7 * unit(explosions(n, rng, 2)) + 0.45 * unit(engine(n, rng))), -17
    if scene == 'truck': return unit(unit(engine(n, rng)) + 0.8 * unit(gunfire(n, rng, max(2, int(n / SR * 0.8)))) + 0.6 * unit(explosions(n, rng, 1))), -16
    return unit(band(rng.standard_normal(n), 150, 2500, 2)), -38

def click(rng, ms, closing=False):
    """Squelch: a hard tick, and when the key is let go a short tail of open noise."""
    n = int(SR * ms / 1000); t = np.arange(n) / SR
    noise = band(rng.standard_normal(n), 500, 3000, 2) * (np.minimum(1, (n - np.arange(n)) / 200) if closing else np.exp(-t * 60)) * 0.16
    tick = np.sin(2 * np.pi * 1350 * t) * np.exp(-t * 500) * 0.5
    if closing: noise[-n // 8:] *= 1.6
    return noise + tick

def radio(voice, scene, drive, seed):
    rng = np.random.default_rng(seed); pre, post = int(0.3 * SR), int(0.35 * SR)
    x = np.concatenate([np.zeros(pre), voice / voiced_rms(voice), np.zeros(post)]); n = len(x)
    bed, level = background(scene, n, rng); bed = band(bed, 200, 5000, 2)
    # Both reach the same microphone; the bed is set after the radio's band-pass, where it counts.
    v = band(x, 350, 3000); v /= voiced_rms(v); b = band(bed, 350, 3000); b *= 10 ** (level / 20) / rms(b)
    mix = compress(v, 0.55, 4); mix = mix / voiced_rms(mix) * 0.3
    mix = np.tanh((mix + 0.3 * b) * drive * (1 + 0.25 * drive * (smooth(np.abs(mix), 25)))) / np.tanh(drive)  # louder parts are pushed further into the clip
    mix = band(mix, 350, 3000); mix = mix / voiced_rms(mix) * 0.2
    gain = np.ones(n); hiss = band(rng.standard_normal(n), 400, 3000, 2)
    for _ in range(max(1, round(n / SR * 0.5))):  # dropouts: short, and never fully silent
        a = int(rng.uniform(pre, n - post)); gain[a:a + int(rng.uniform(0.018, 0.05) * SR)] = 0.22
    gain = np.convolve(gain, np.hanning(120) / np.hanning(120).sum(), 'same')
    mix = mix * gain + hiss * (0.007 + 0.05 * (1 - gain))
    return np.concatenate([click(rng, 45), mix, click(rng, 130, True), np.zeros(int(0.05 * SR))])

def level(x, lufs=-17.0, peak=0.89):
    import pyloudnorm
    x = x * 10 ** ((lufs - pyloudnorm.Meter(SR).integrated_loudness(x)) / 20)
    over = np.abs(x) > peak * 0.8; x[over] = np.sign(x[over]) * (peak * 0.8 + peak * 0.2 * np.tanh((np.abs(x[over]) - peak * 0.8) / (peak * 0.2)))
    return x
def encode(path, x, rate):
    tmp = path.with_suffix('.part.m4a')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', rate, '-map_metadata', '-1', '-fflags', '+bitexact',
                    '-movflags', '+faststart', tmp], input=np.asarray(x, 'float32').tobytes(), check=True)
    os.replace(tmp, path)
def decode(path):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-'], capture_output=True, check=True).stdout, 'float32')

# ---------- lines ----------
def recipe(line):  # a line may override any preset value: exaggeration, cfg_weight, temperature, mood, lift, drive
    p = INTENSITY[line['intensity']]; return {k: line.get(k, v) for k, v in p.items()}
# 'lift' only picks between takes, so changing it does not make a recording out of date
def fingerprint(line): return hashlib.sha1(json.dumps([line['text'], line['speaker'], SPEAKERS[line['speaker']], {k: v for k, v in recipe(line).items() if k != 'lift'}], sort_keys=True).encode()).hexdigest()[:12]

def calm_pitch(speaker): return measure(trim(load(base_clip('calm'))), '')['pitch_hz'] * SPEAKERS[speaker].get('pitch', SPEAKERS[speaker]['shift'])

def take(line, i):
    """Makes (or finds) take i of a line, checks it, and returns its record."""
    r = recipe(line); ex, cfg, temp = STEPS[i % len(STEPS)]
    s = {'exaggeration': round(r['exaggeration'] * ex, 2), 'cfg_weight': round(max(0.1, r['cfg_weight'] + cfg), 2), 'temperature': round(r['temperature'] + temp, 2), 'seed': 100 + i}
    base = CACHE / 'takes' / f'{line["id"]}-{fingerprint(line)}-{i}'; wav, info = base.with_suffix('.wav'), base.with_suffix('.json')
    if info.exists() and wav.exists(): return json.loads(info.read_text())
    wav.parent.mkdir(parents=True, exist_ok=True); voice = reference(line['speaker'], r['mood']); t = time.time()
    generate(wav, line['text'], voice, s['seed'], s['exaggeration'], s['cfg_weight'], s['temperature'])
    x = trim(load(wav)); heard, sure = transcribe(x); m = measure(x, line['text'])
    rec = {'take': i, 'wav': str(wav), 'settings': s, 'heard': heard, 'confidence': round(sure, 2), 'measured': m,
           'faults': faults(line, m, word_errors(line['text'], heard)), 'errors': word_errors(line['text'], heard), 'record_seconds': round(time.time() - t, 1)}
    info.write_text(json.dumps(rec)); return rec

def record(line, out, takes):
    r = recipe(line); recs = []; i = 0
    while i < takes or (not any(not x['faults'] for x in recs) and i < takes * 2):  # nothing usable yet: keep trying, up to twice as many
        recs.append(take(line, i)); x = recs[-1]; i += 1
        print(f"  {line['id']} take {x['take']}: {x['record_seconds']}s {x['measured']['pitch_hz']}Hz {'REJECT ' + ', '.join(x['faults']) if x['faults'] else 'ok'} | {x['heard']}", flush=True)
    target = calm_pitch(line['speaker']) * 2 ** (r['lift'] / 12)
    off = lambda x: abs(12 * np.log2(x['measured']['pitch_hz'] / target))
    good = [x for x in recs if not x['faults']]; seed = int(fingerprint(line), 16) % 2 ** 32; best = None
    for x in sorted(good, key=off) or [min(recs, key=lambda x: (x['errors'], len(x['faults'])))]:  # closest first; a slurred take shows once it is on the radio
        voice = trim(load(x['wav'])).astype('float64'); wet = level(radio(voice, SPEAKERS[line['speaker']]['scene'], r['drive'], seed))
        heard = transcribe(wet.astype('float32'))[0]; wrong = word_errors(line['text'], heard)
        if best is None or wrong < best_wrong: best, best_wrong, best_heard, best_voice, best_wet = x, wrong, heard, voice, wet
        if not wrong: break
    encode(out / f"{line['id']}-dry.m4a", level(best_voice), '64k'); encode(out / f"{line['id']}.m4a", best_wet, '56k')
    return {'id': line['id'], 'speaker': line['speaker'], 'intensity': line['intensity'], 'text': line['text'], 'fingerprint': fingerprint(line), 'passed': bool(good),
            **best['settings'], 'take': best['take'] + 1, 'takes': len(recs), 'takes_passed': len(good), 'record_seconds': round(sum(x['record_seconds'] for x in recs)),
            'measured_before_levelling': best['measured'], 'heard_dry': best['heard'], 'heard_radio': best_heard, 'radio_word_errors': best_wrong}

def read_clips(out):
    f = out / 'clips.json'; return json.loads(f.read_text()) if f.exists() else {}
def reel(lines, out):
    parts, at, index = [], 0.0, []
    for l in lines:
        for name in (f"{l['id']}-dry", l['id']):
            if not (out / f'{name}.m4a').exists(): continue
            x = decode(out / f'{name}.m4a'); index.append(f'{int(at // 60)}:{at % 60:04.1f}  {name}'); parts += [x, np.zeros(int(0.8 * SR))]; at += len(x) / SR + 0.8
    encode(out / 'reel.m4a', np.concatenate(parts), '64k'); print('\n'.join(index))

def main():
    a = argparse.ArgumentParser(); a.add_argument('lines', type=Path); a.add_argument('out', type=Path); a.add_argument('--only', default=''); a.add_argument('--takes', type=int, default=5)
    a.add_argument('--threads', type=int, default=0); a.add_argument('--force', action='store_true', help='make the clips again; good takes in the cache are reused'); a.add_argument('--reel', action='store_true', help='also join all clips into reel.m4a')
    a = a.parse_args(); a.out.mkdir(parents=True, exist_ok=True); lines = json.loads(a.lines.read_text())
    if a.threads:
        import torch; torch.set_num_threads(a.threads)
    failed = []
    for l in lines:
        if a.only and l['id'] not in a.only.split(','): continue
        old = read_clips(a.out).get(l['id'], {})
        if not a.force and old.get('fingerprint') == fingerprint(l) and all((a.out / f"{l['id']}{s}.m4a").exists() for s in ('', '-dry')): print(l['id'], 'already recorded'); continue
        print(l['id'], flush=True); rec = record(l, a.out, a.takes)
        if not rec['passed']: failed.append(l['id'])
        with lock(CACHE / 'clips.lock'):
            clips = read_clips(a.out); clips[l['id']] = rec; order = [x['id'] for x in lines]
            clips = dict(sorted(clips.items(), key=lambda kv: order.index(kv[0]) if kv[0] in order else 999))
            tmp = a.out / 'clips.json.part'; tmp.write_text(json.dumps(clips, indent=1) + '\n'); os.replace(tmp, a.out / 'clips.json')
    if a.reel: reel(lines, a.out)
    if failed: sys.exit('no clean take, listen before using: ' + ', '.join(failed))
if __name__ == '__main__': main()
