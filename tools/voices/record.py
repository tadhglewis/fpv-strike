"""Records radio lines with Chatterbox and puts them through a synthesised field radio. See README.md next to this file.
   python tools/voices/record.py tools/voices/test-lines.json docs/voice-test [--only id,id] [--takes 2] [--force] [--reel]
Each line gives <id>.m4a (radio) and <id>-dry.m4a, plus an entry in <out>/clips.json. Lines already recorded are skipped.
A frightened line is acted phrase by phrase ("|" in the text): each phrase is recorded on its own, then hurried, given wider
pitch swings, a shake and cracks, and joined with gasps. Said in one go, the model shouts every word on the same note.
No recordings of people go in: every voice is the model's own default voice, or that voice shifted in pitch and formants."""
import argparse, fcntl, hashlib, json, os, re, subprocess, sys, time, warnings
from contextlib import contextmanager
from pathlib import Path
import numpy as np
warnings.filterwarnings('ignore')

SR = 24000
CACHE = Path(os.environ.get('VOICE_CACHE', Path.home() / '.cache' / 'fpv-strike-voices'))  # takes, never in the repo
REF = Path(__file__).resolve().parent / 'ref'  # the synthetic clips the voices are copied from; in the repo, so that the voices never drift

# shift: size of the voice, 1 = the default voice; moves the formants and, unless 'pitch' says otherwise, the pitch with them.
# (A small voice at full pitch turns cartoonish when it panics, so the driver keeps a normal pitch.) scene: what the microphone
# hears behind the voice when it is at least scared; below that there is only radio noise. 'calm' changes that preset for the speaker.
SPEAKERS = {
    'hq':        {'shift': 1.00, 'scene': 'desk'},
    'commander': {'shift': 0.84, 'scene': 'firefight'},
    'driver':    {'shift': 1.18, 'pitch': 0.93, 'scene': 'truck'},
    'sensor':    {'shift': 1.16, 'pitch': 1.50, 'scene': 'desk', 'calm': {'exaggeration': 0.25, 'temperature': 0.60}},
    'coach':     {'shift': 0.88, 'pitch': 1.15, 'scene': 'intercom', 'calm': {'exaggeration': 0.65, 'temperature': 0.75, 'drive': 1.0}},
}
# How a frightened line builds from its first phrase to its last; lines with more or fewer than four phrases are fitted to it.
ARC = {
    'exaggeration': (1.20, 1.60, 1.60, 2.00),
    'tempo':        (1.12, 1.25, 1.20, 1.20),
    'lift':         (1.0, 3.0, 2.0, 3.0),    # semitones up
    'swing':        (1.3, 1.8, 1.1, 1.4),    # pitch movement, 1 = as recorded
    'shake':        (0.4, 0.9, 0.6, 0.8),    # semitones
    'climb':        (3.0, 4.0, 4.0, 6.0),    # semitones from the start of the phrase to its end
    'breath':       (0.0, 0.15, 0.0, 0.0),
    'gain':         (0.9, 0.7, 1.05, 1.25),
}
# heat scales the exaggeration of the arc and act the rest of it; lift is added; drive is the microphone overdrive.
INTENSITY = {
    'calm':      {'exaggeration': 0.45, 'cfg_weight': 0.50, 'temperature': 0.70, 'drive': 1.3},  # not acted, said in one go
    # Said in one go like calm, and changed a little afterwards: tempo, semitones, and a whisper (no pitch, only breath).
    'warm':      {'exaggeration': 0.60, 'cfg_weight': 0.45, 'temperature': 0.75, 'tempo': 0.97, 'drive': 1.2},
    'low':       {'exaggeration': 0.55, 'cfg_weight': 0.45, 'temperature': 0.75, 'tempo': 1.00, 'semitones': -1, 'drive': 1.3},
    'tired':     {'exaggeration': 0.40, 'cfg_weight': 0.40, 'temperature': 0.75, 'tempo': 0.92, 'semitones': -1, 'drive': 1.2},
    'shaken':    {'exaggeration': 0.95, 'cfg_weight': 0.45, 'temperature': 0.80, 'tempo': 1.06, 'drive': 1.4},
    'whisper':   {'exaggeration': 0.45, 'cfg_weight': 0.45, 'temperature': 0.70, 'tempo': 0.95, 'whisper': 1, 'drive': 1.2},
    'tense':     {'heat': 0.60, 'act': 0.40, 'lift': -3, 'gasp': 0.4, 'cfg_weight': 0.45, 'temperature': 0.85, 'drive': 1.8},
    'scared':    {'heat': 0.80, 'act': 0.75, 'lift': -1, 'gasp': 0.9, 'cfg_weight': 0.40, 'temperature': 0.90, 'drive': 2.2},
    'panicked':  {'heat': 1.00, 'act': 1.00, 'lift': 0,  'gasp': 1.0, 'cfg_weight': 0.35, 'temperature': 0.95, 'drive': 2.6},
    'screaming': {'heat': 1.10, 'act': 1.20, 'lift': 3,  'gasp': 1.0, 'cfg_weight': 0.35, 'temperature': 0.95, 'drive': 3.2},
}
MOODS = {  # how the clips in ref/ were made, by the default voice: text, exaggeration, cfg_weight, temperature, first seed of the clips the voices are copied from; their emotion carries over
    'rough': ("He's down! He's down! Oh my God, they're everywhere! Run! Run! What are you doing?! RUN! Get out of there!", 1.3, 0.4, 0.9, 21),
    'calm':  ('Copy that. We are holding at the crossroads and we can see the whole road from here. Send the next truck when you are ready.', 0.5, 0.5, 0.7, 1),
}
GASP = "[fear] Contact! Contact left! [gasp] Oh shit, shit! They're everywhere! Where the fuck is that Reaper?!"  # Chatterbox Turbo knows [gasp]
# Steps around the preset (times exaggeration, plus cfg_weight), so the takes differ in more than the seed.
STEPS = [(1.0, 0.0), (1.2, 0.15), (0.8, -0.05), (1.3, 0.05)]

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
    text, ex, cfg, temp, first = MOODS[mood]; base = REF / f'{mood}.wav'
    with lock(CACHE / 'ref' / f'{mood}.lock'):
        for seed in range(first, first + 6):
            if base.exists(): break
            tmp = CACHE / 'ref' / f'{mood}-try{seed}.wav'
            if not tmp.exists(): generate(tmp, text, None, seed, ex, cfg, temp)
            if word_errors(text, transcribe(load(tmp))[0]) <= 2: os.replace(tmp, base)
    if not base.exists(): sys.exit(f'no usable reference for {mood}')
    return base
def shifted(src, out, shift, pitch):
    fx = f'rubberband=pitch={shift}:formant=shifted' + (f',rubberband=pitch={pitch / shift}:formant=preserved' if pitch != shift else '')
    with lock(out.with_suffix('.lock')):
        if not out.exists(): subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af', fx, '-ar', str(SR), out], check=True)
    return out
def reference(speaker, mood):
    """The clip a speaker's voice is copied from. None = the voice built into the model."""
    v = SPEAKERS[speaker]; pitch = v.get('pitch', v['shift'])
    if mood == 'calm' and v['shift'] == pitch == 1: return None
    name = f"{mood}-{v['shift']:.2f}-{pitch:.2f}.wav"
    if (REF / name).exists(): return REF / name  # an approved voice, kept as it is
    return shifted(base_clip(mood), CACHE / 'ref' / name, v['shift'], pitch)

def gasp(speaker):
    """A sharp breath: Chatterbox Turbo says a line with [gasp] in it, and the breath is cut out."""
    import librosa, soundfile as sf
    cutout, said = REF / 'gasp.wav', CACHE / 'ref' / 'gasp-line.wav'
    with lock(CACHE / 'ref' / 'gasp.lock'):
        if not cutout.exists() and not said.exists():
            import torch; from chatterbox.tts_turbo import ChatterboxTurboTTS as Turbo
            norm = Turbo.norm_loudness; Turbo.norm_loudness = lambda *a, **k: norm(*a, **k).astype('float32')  # it returns doubles with numpy 2, which the model refuses
            m = Turbo.from_pretrained('cpu'); m.prepare_conditionals(str(reference('commander', 'rough'))); torch.manual_seed(1)
            sf.write(said, m.generate(GASP, temperature=0.9)[0].numpy(), SR); del m
        if not cutout.exists():
            x = trim(load(said)); segs, _ = stt().transcribe(librosa.resample(x, orig_sr=SR, target_sr=16000), word_timestamps=True, language='en')
            ws = [w for q in segs for w in q.words]; i = next(k for k, w in enumerate(ws) if w.word.strip().lower().startswith('left'))
            g = x[int(ws[i].end * SR):int(ws[i + 1].start * SR) + 600].copy(); g[:200] *= np.linspace(0, 1, 200); g[-200:] *= np.linspace(1, 0, 200)
            sf.write(cutout, g / np.abs(g).max() * 0.8, SR)
    v = SPEAKERS[speaker]; k = v['shift'] / SPEAKERS['commander']['shift']
    return load(cutout if k == 1 else shifted(cutout, CACHE / 'ref' / f'gasp-{k:.2f}.wav', k, k)) * 2.0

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
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split()), **{'40': 'forty', '90': 'ninety'})
SPELLINGS = {'aw': 'oh', 'around': 'round', 'meters': 'metres', 'flack': 'flak', 'armored': 'armoured', 'neighbors': 'neighbours', 'medivac': 'medevac', 'keston': 'kesten', 'kestin': 'kesten', 'kestan': 'kesten', 'farther': 'further'}  # what the check writes for words it heard right
def words(text):
    text = re.sub(r'([a-z])(\d)', r'\1 \2', re.sub(r"['’]", '', text.lower())); text = re.sub(r'\b(\d+)(s?)\b', lambda m: NUMBERS.get(m[1], m[1]) + m[2], text)
    return re.sub(r'\bh q\b', 'hq', ' '.join(SPELLINGS.get(w, w) for w in re.findall(r'[a-z0-9]+', text))).split()
def loose(ws):  # a shout still counts with a plural or a repeat more or less
    text = ' '.join(w[:-1] if len(w) > 3 and w.endswith('s') else w for w in ws).replace('thank', 'tank'); return re.sub(r'\b(.+?)( \1\b)+', r'\1', text).split()
def word_errors(want, got, shout=False):
    a, b = words(want), words(got)
    if shout: a, b = loose(a), loose(b)
    if ''.join(a) == ''.join(b): return 0  # wool shed, woolshed
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, d[0] = d[0], i
        for j, y in enumerate(b, 1): prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (x != y))
    return d[-1]

def trim(wav):
    import librosa
    _, (a, b) = librosa.effects.trim(wav, top_db=38, frame_length=1024, hop_length=256)
    wav = wav[max(0, a - 480):b + 1200].copy(); n = 240
    wav[:n] *= np.linspace(0, 1, n); wav[-n:] *= np.linspace(1, 0, n); return wav

def loudness(x):  # the meter needs 0.4 s, and a single shout can be shorter
    import pyloudnorm
    return pyloudnorm.Meter(SR).integrated_loudness(np.tile(x, int(np.ceil(0.5 * SR / len(x)))))
def measure(wav, text):
    import librosa
    f0, voiced, _ = librosa.pyin(wav, fmin=60, fmax=700, sr=SR, frame_length=2048, hop_length=480)
    f = f0[voiced & np.isfinite(f0)]; f = f if len(f) else np.array([1.0])
    rms = librosa.feature.rms(y=wav, frame_length=1024, hop_length=256)[0]; quiet = rms < rms.max() * 10 ** (-35 / 20)
    gap = run = 0
    for q in quiet: run = run + 1 if q else 0; gap = max(gap, run)
    p = np.percentile(f, [10, 50, 90]); sec = len(wav) / SR
    return {'seconds': round(sec, 2), 'words_per_second': round(len(words(text)) / sec, 2), 'pitch_hz': round(float(p[1])),
            'pitch_range_semitones': round(float(12 * np.log2(p[2] / p[0])), 1), 'lufs': round(float(loudness(wav)), 1),
            'longest_gap': round(gap * 256 / SR, 2)}

def faults(m, errors):
    out = []
    if errors: out.append(f'{errors} wrong words')
    if m['longest_gap'] > 0.9: out.append('long gap')
    if not 1.0 <= m['words_per_second'] <= 6: out.append('odd speed')
    if m['lufs'] < -40: out.append('nearly silent')
    return out

# ---------- acting ----------
def hurry(x, tempo, semitones=0):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', f'rubberband=tempo={tempo}:pitch={2 ** (semitones / 12)}:formant=preserved', '-f', 'f32le', '-'],
        input=np.asarray(x, 'float32').tobytes(), capture_output=True, check=True).stdout, 'float32')
def act(x, lift, swing, shake, climb, breath):
    """Sings the phrase again with a new pitch line: wider swings, a shake of about 7 Hz, a climb, and cracks on the highest notes."""
    import pyworld as pw
    x = x.astype('float64'); rng = np.random.default_rng(1); f, t = pw.harvest(x, SR, f0_floor=70, f0_ceil=750); f = pw.stonemask(x, f, t, SR)
    spectrum, noise = pw.cheaptrick(x, f, t, SR), pw.d4c(x, f, t, SR); v = f > 0; n = len(f)
    if v.sum() < 10: return x
    st = 12 * np.log2(np.where(v, f, 1)); mid = np.median(st[v])
    wobble = np.sin(2 * np.pi * np.cumsum(7.5 + 1.5 * rng.standard_normal(n)) * 0.005) * shake + smooth(rng.standard_normal(n), 0.6) * shake * 1.5
    new = mid + (st - mid) * swing + lift + climb * (np.arange(n) / n - 0.5) + wobble
    crack = v & (new > np.percentile(new[v], 92)) & (np.sin(np.arange(n) * 0.9 + rng.uniform(0, 6)) > 0.3)
    f = np.where(v, np.clip(2 ** ((new + 3.5 * crack) / 12), 70, 780), 0)
    return pw.synthesize(f.copy(order='C'), spectrum, np.clip(noise + breath * (1 - noise), 0, 1).copy(order='C'), SR)
def whisper(x):
    """The same mouth without the voice: breath noise shaped by the speech, tilted up as a whisper is."""
    import pyworld as pw
    x = x.astype('float64'); f, t = pw.harvest(x, SR, f0_floor=70, f0_ceil=400); f = pw.stonemask(x, f, t, SR); spectrum = pw.cheaptrick(x, f, t, SR)
    hz = np.linspace(0, SR / 2, spectrum.shape[1]); y = pw.synthesize(np.zeros(len(f)), (spectrum * np.clip(hz / 1200, 0.03, 2)).copy(order='C'), np.ones_like(spectrum), SR)
    return y / voiced_rms(y) * 0.1
def arc(name, i, n): return float(np.interp(i / max(1, n - 1), np.linspace(0, 1, 4), ARC[name]))
def perform(line, x, i, n):
    """Phrase i of n as the speaker acts it."""
    r = recipe(line); k = r['act']; a = {name: arc(name, i, n) for name in ARC}
    x = act(hurry(x, 1 + (a['tempo'] - 1) * k), a['lift'] * k + r['lift'], 1 + (a['swing'] - 1) * k, a['shake'] * k, a['climb'] * k, a['breath'] * k)
    return x / voiced_rms(x) * (1 + (a['gain'] - 1) * k)
def join(line, waves):
    r = recipe(line); n = len(waves)
    if 'act' not in r:
        x = np.concatenate(waves); tempo, st = r.get('tempo', 1), r.get('semitones', 0)
        if tempo != 1 or st: x = np.array(hurry(x, tempo, st))
        return whisper(x) if r.get('whisper') else x.astype('float64')
    g = gasp(line['speaker']); out = []
    for i, x in enumerate(waves):
        if i and (i % 2 or n == 2): out += [np.zeros(int(0.02 * SR)), g * r['gasp'] * (1 if i == 1 else 0.8)]
        out.append(perform(line, x, i, n))
        if i % 2 and i < n - 1: out.append(np.zeros(int(0.02 * SR)))
    return np.concatenate(out)
def slurred(line, wav, i, n):
    """Wrong words in the phrase once it is acted and on the radio."""
    x = level(radio(perform(line, wav, i, n), 'desk', recipe(line)['drive'], 1))
    return word_errors(phrases(line)[i], transcribe(x.astype('float32'))[0], True)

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
    lo, hi, light = (200, 5500, 0.3) if scene == 'intercom' else (350, 3000, 1)  # an instructor's intercom is a better line than a field radio
    rng = np.random.default_rng(seed); pre, post = int(0.3 * SR), int(0.35 * SR)
    x = np.concatenate([np.zeros(pre), voice / voiced_rms(voice), np.zeros(post)]); n = len(x)
    bed, level = background(scene, n, rng); bed = band(bed, 200, 5000, 2)
    # Both reach the same microphone; the bed is set after the radio's band-pass, where it counts.
    v = band(x, lo, hi); v /= voiced_rms(v); b = band(bed, lo, hi); b *= 10 ** (level / 20) / rms(b)
    mix = compress(v, 0.55, 4); mix = mix / voiced_rms(mix) * 0.3
    mix = np.tanh((mix + 0.3 * b) * drive * (1 + 0.25 * drive * (smooth(np.abs(mix), 25)))) / np.tanh(drive)  # louder parts are pushed further into the clip
    mix = band(mix, lo, hi); mix = mix / voiced_rms(mix) * 0.2
    gain = np.ones(n); hiss = band(rng.standard_normal(n), 400, 3000, 2)
    for _ in range(max(1, round(n / SR * 0.5)) if light == 1 else 0):  # dropouts: short, and never fully silent
        a = int(rng.uniform(pre, n - post)); gain[a:a + int(rng.uniform(0.018, 0.05) * SR)] = 0.22
    gain = np.convolve(gain, np.hanning(120) / np.hanning(120).sum(), 'same')
    mix = mix * gain + hiss * light * (0.007 + 0.05 * (1 - gain))
    return np.concatenate([click(rng, 45) * light, mix, click(rng, 130, True) * light, np.zeros(int(0.05 * SR))])

def level(x, lufs=-17.0, peak=0.89):
    x = x * 10 ** ((lufs - loudness(x)) / 20)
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
def recipe(line):  # a speaker or a line may override any preset value
    p = {**INTENSITY[line['intensity']], **SPEAKERS[line['speaker']].get(line['intensity'], {})}; return {k: line.get(k, v) for k, v in p.items()}
def scene(line):
    own = SPEAKERS[line['speaker']]['scene']
    return own if own == 'intercom' or INTENSITY[line['intensity']].get('heat', 0) >= INTENSITY['scared']['heat'] else 'desk'
def phrases(line): return [x.strip() for x in line['text'].split('|')]
def fingerprint(line):
    r = recipe(line); own = [line['text'], line['speaker'], SPEAKERS[line['speaker']], r, line.get('seed'), line.get('radio_seed'), line.get('pick'), ARC if 'act' in r else 0]
    return hashlib.sha1(json.dumps(own, sort_keys=True).encode()).hexdigest()[:12]

def take(line, p, i):
    """Makes (or finds) take i of phrase p, checks it, and returns its record."""
    r = recipe(line); text = phrases(line)[p]; ex, cfg = STEPS[i % len(STEPS)]; frightened = 'act' in r
    base = arc('exaggeration', p, len(phrases(line))) * r['heat'] if frightened else r['exaggeration']
    s = {'exaggeration': round(base * ex, 2), 'cfg_weight': round(r['cfg_weight'] + cfg, 2), 'temperature': r['temperature'], 'seed': line.get('seed', 300) + 7 * i}
    voice = reference(line['speaker'], 'rough' if frightened else 'calm')
    key = hashlib.sha1(json.dumps([text, str(voice and voice.name), s], sort_keys=True).encode()).hexdigest()[:16]
    wav = CACHE / 'takes' / f'{key}.wav'; info = wav.with_suffix('.json')
    if info.exists() and wav.exists(): return json.loads(info.read_text())
    wav.parent.mkdir(parents=True, exist_ok=True); t = time.time()
    generate(wav, text, voice, **s); x = trim(load(wav)); heard, sure = transcribe(x); m = measure(x, text); e = word_errors(text, heard)  # as heard; record() is easier on shouts
    rec = {'take': i, 'key': key, 'settings': s, 'heard': heard, 'confidence': round(sure, 2), 'measured': m, 'faults': faults(m, e), 'errors': e, 'record_seconds': round(time.time() - t, 1)}
    info.write_text(json.dumps(rec)); return rec

def record(line, out, takes, radio_only=False):
    import itertools, perth
    r = recipe(line); ps = phrases(line); said = ' '.join(ps); pools = []; made = []
    def rank(x):  # right words first, also once acted; then a moving, hurried voice for the frightened, the clearest one for the calm
        m = x['measured']; return (x['errors'], len(x['faults']), x['slurred'], m['pitch_hz'] > 420, -(min(m['pitch_range_semitones'], 20) + 3 * m['words_per_second']) if 'act' in r else -x['confidence'])  # above 420 Hz it squeaks
    for p, text in enumerate(ps):
        recs = []
        for i in [line['pick'][p]] if 'pick' in line else range(max(4, takes)):  # until there are enough clear takes to choose from
            if sum(not x['faults'] and not x['slurred'] for x in recs) >= takes: break
            x = take(line, p, i); recs.append(x); made.append(x)
            if 'act' in r: x['errors'] = word_errors(text, x['heard'], True); x['faults'] = faults(x['measured'], x['errors'])
            # the check cannot judge a few shouted words once they are acted, so a short phrase is judged by its clean take
            x['slurred'] = 0 if 'act' not in r or 'pick' in line or len(words(text)) <= 5 else 9 if x['faults'] else slurred(line, trim(load(CACHE / 'takes' / f"{x['key']}.wav")), p, len(ps))
            why = x['faults'] + ([f"{x['slurred']} wrong words once acted"] if x['slurred'] and not x['faults'] else [])
            print(f"  {line['id']} phrase {p + 1} take {i}: {x['record_seconds']}s {'REJECT ' + ', '.join(why) if why else 'ok'} | {x['heard']}", flush=True)
        pools.append(sorted(recs, key=rank)[:3])
    best = None; combos = sorted(itertools.product(*[range(len(x)) for x in pools]), key=sum)[:12]
    for combo in combos:  # best takes first; a slurred one shows once it is on the radio
        picked = [pool[k] for pool, k in zip(pools, combo)]; voice = join(line, [trim(load(CACHE / 'takes' / f"{x['key']}.wav")) for x in picked])
        wet = level(radio(voice, scene(line), r['drive'], line.get('radio_seed', int(fingerprint(line), 16) % 2 ** 32)))
        heard = transcribe(wet.astype('float32'))[0]; wrong = word_errors(said, heard, 'act' in r)
        if best is None or wrong < best[0]: best = wrong, picked, voice, wet, heard
        if not wrong: break
    wrong, picked, voice, wet, heard = best; loud = measure((voice / voiced_rms(voice) * 0.1).astype('float32'), said); del loud['lufs']
    stamp = perth.PerthImplicitWatermarker().apply_watermark  # the acting and the radio wear the model's watermark down, so it goes on again
    dry = np.asarray(stamp(level(voice).astype('float32'), sample_rate=SR)); wet = np.asarray(stamp(wet.astype('float32'), sample_rate=SR))
    if not radio_only: encode(out / f"{line['id']}-dry.m4a", dry, '64k')
    encode(out / f"{line['id']}.m4a", wet, f'{min(56, int(56 * 8 / (len(wet) / SR)))}k')  # at most about 60 KB
    raw = [x['measured']['lufs'] for x in picked]; dry_heard = transcribe(dry.astype('float32'))[0]
    return {'id': line['id'], 'speaker': line['speaker'], 'intensity': line['intensity'], 'text': said, 'fingerprint': fingerprint(line), 'passed': wrong == 0,
            'phrases': [{'text': t, 'take': x['take'], **x['settings']} for t, x in zip(ps, picked)], 'preset': r,
            'takes': len(made), 'takes_passed': sum(not x['faults'] for x in made), 'record_seconds': round(sum(x['record_seconds'] for x in made)),
            'measured_dry': {**loud, 'lufs_as_recorded': round(float(np.mean(raw)), 1)}, 'heard_dry': dry_heard, 'dry_word_errors': word_errors(said, dry_heard), 'heard_radio': heard, 'radio_word_errors': wrong}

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
    a = argparse.ArgumentParser(); a.add_argument('lines', type=Path); a.add_argument('out', type=Path); a.add_argument('--only', default=''); a.add_argument('--takes', type=int, default=2, help='clear takes to choose from, for each phrase, out of at most four')
    a.add_argument('--radio-only', action='store_true', help='no dry versions'); a.add_argument('--threads', type=int, default=0); a.add_argument('--force', action='store_true', help='make the clips again; good takes in the cache are reused'); a.add_argument('--reel', action='store_true', help='also join all clips into reel.m4a')
    a = a.parse_args(); a.out.mkdir(parents=True, exist_ok=True); lines = json.loads(a.lines.read_text())
    if a.threads:
        import torch; torch.set_num_threads(a.threads)
    failed = []
    for l in lines:
        if a.only and l['id'] not in a.only.split(','): continue
        old = read_clips(a.out).get(l['id'], {})
        if not a.force and old.get('passed') and old.get('fingerprint') == fingerprint(l) and all((a.out / f"{l['id']}{s}.m4a").exists() for s in ([''] if a.radio_only else ['', '-dry'])): print(l['id'], 'already recorded'); continue
        print(l['id'], flush=True); rec = record(l, a.out, a.takes, a.radio_only)
        if not rec['passed']: failed.append(l['id'])
        with lock(CACHE / 'clips.lock'):
            clips = read_clips(a.out); clips[l['id']] = rec; order = [x['id'] for x in lines]
            clips = dict(sorted(clips.items(), key=lambda kv: order.index(kv[0]) if kv[0] in order else 999))
            tmp = a.out / 'clips.json.part'; tmp.write_text(json.dumps(clips, indent=1) + '\n'); os.replace(tmp, a.out / 'clips.json')
    if a.reel: reel(lines, a.out)
    if failed: sys.exit('words unclear on the radio, listen before using: ' + ', '.join(failed))
if __name__ == '__main__': main()
