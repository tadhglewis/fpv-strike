// Plays the game's sound with the browser's own mixer, which runs beside the game: a frame that takes long can delay a sound, but not stop those that are playing.
// Godot without threads mixes between two frames, and went silent whenever one took longer than its buffer. Which sounds there are, how loud and from where is all decided by the game (godot/sound), which sends what has changed once a frame (godot/sound/page.gd).
import { decode } from './qoa';

/** A sound that has been started */
interface Playing { s: AudioBufferSourceNode; g: GainNode; b: AudioBuffer; rate: number; /** Where in the sound it was, and when */ from: number; at: number; held: boolean }
interface Strip { low: BiquadFilterNode; pan: StereoPannerNode | null; out: AudioNode; into: number }
type Say = number | boolean;

/** In the order the game makes them (SoundMixer._init) */
const OUT = 0, VOLUME = 1, VOICE = 2, UI = 3, DUCK = 4, LINK = 5, EARS = 6, WORLD = 7, SHOTS = 8, ENGINES = 9, BEDS = 10, OWN = 11, TONES = 12, WHOLE = 9;
let c: AudioContext | null = null, buses: GainNode[] = [], remote: BiquadFilterNode, ears: BiquadFilterNode, motors: BiquadFilterNode, shelf: BiquadFilterNode, roof: AudioNode, tau = 0.012, told = 0;
const sounds: AudioBuffer[] = [], raw: { data: string; rate: number; loop: boolean }[] = [], playing = new Map<number, Playing>(), strips: Strip[] = [];

const low = (q: number, hz: number) => { const f = c!.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q; f.frequency.automationRate = 'k-rate'; f.frequency.value = hz; return f; };
const go = (p: AudioParam, v: number, now = false) => { if (!Number.isFinite(v)) return; if (now) { p.cancelScheduledValues(0); p.setValueAtTime(v, c!.currentTime); } else p.setTargetAtTime(v, c!.currentTime, tau); };

/** The desk: the same one as in godot/sound/mixer.gd */
function open(): boolean {
  if (c) return true;
  try { c = new AudioContext({ latencyHint: 'balanced' }); } catch { return false; }
  buses = Array.from({ length: 13 }, () => c!.createGain()); remote = low(0.3, 20000); ears = low(0.3, 20000); motors = low(0.4, 1500); shelf = c.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 330;
  // The limiter lets the first milliseconds of a bang through; this rounds them off below full scale
  const lim = c.createDynamicsCompressor(), half = c.createGain(), r = c.createWaveShaper(), curve = new Float32Array(2049); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.16; half.gain.value = 0.5;
  for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); } r.curve = curve; roof = r;
  buses[OUT].connect(lim).connect(half).connect(r).connect(c.destination);
  const join = (a: number, b: number, ...by: AudioNode[]) => { let n: AudioNode = buses[a]; for (const f of by) n = n.connect(f); n.connect(buses[b]); };
  join(VOLUME, OUT); join(VOICE, VOLUME); join(UI, VOLUME); join(DUCK, VOLUME); join(LINK, DUCK); join(EARS, DUCK, ears); join(WORLD, EARS, remote); join(SHOTS, WORLD); join(ENGINES, WORLD); join(BEDS, WORLD); join(OWN, EARS); join(TONES, OWN, motors, shelf);
  for (const k of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) addEventListener(k, wake, true); document.addEventListener('visibilitychange', seen); wake(); return true;
}
/** Browsers keep quiet until something is pressed. Out of sight, the game stands still, so its sound does too. */
const wake = () => { if (c && c.state !== 'running' && !document.hidden) c.resume().catch(() => {}); };
const seen = () => { if (document.hidden) c?.suspend().catch(() => {}); else wake(); };

/** Sounds come packed and are unpacked when first played */
function load(n: number, data: string, rate: number, loop: boolean) { raw[n] = { data, rate, loop }; }
function get(n: number): AudioBuffer | null {
  const q = raw[n]; if (sounds[n]) return sounds[n]; if (!q) return null; const s = atob(q.data), d = new Uint8Array(s.length); for (let i = 0; i < d.length; i++) d[i] = s.charCodeAt(i); q.data = '';
  let sides = decode(d); if (!sides) { const w = new Int16Array(d.buffer, 0, d.length >> 1); sides = [Float32Array.from(w, (x) => x / 32768)]; } // made by the game itself, so not packed
  const b = c!.createBuffer(sides.length, sides[0].length, q.rate); sides.forEach((x, i) => b.copyToChannel(x, i)); return sounds[n] = b;
}
function begin(p: Playing, n: number, id: number) {
  const s = p.s = c!.createBufferSource(); s.buffer = p.b; s.loop = raw[n].loop; s.playbackRate.value = p.rate; s.connect(p.g); s.start(0, s.loop ? p.from % p.b.duration : p.from); p.at = c!.currentTime; s.onended = () => { if (p.s === s && !p.held) { p.g.disconnect(); if (playing.get(id) === p) playing.delete(id); } };
}
/** Lets go of one without a click */
function end(id: number) { const p = playing.get(id); if (!p) return; playing.delete(id); if (p.held) { p.g.disconnect(); return; } p.g.gain.setTargetAtTime(0, c!.currentTime, 0.012); p.s.stop(c!.currentTime + 0.06); }
const number = new Map<number, number>();
function play([id, n, bus, strip, gain, rate, from, held]: Say[]) {
  end(id as number); const b = get(n as number); if (!b || (c!.state !== 'running' && !raw[n as number].loop)) return; // while the browser keeps quiet they would all wait, and then go off at once
  const g = c!.createGain(), into = (strip as number) < 0 ? buses[bus as number] : at(strip as number, bus as number).low, p: Playing = { s: c!.createBufferSource(), g, b, rate: rate as number, from: from as number, at: 0, held: false }; g.gain.value = gain as number; g.connect(into); playing.set(id as number, p); number.set(id as number, n as number);
  if (held) p.held = true; else begin(p, n as number, id as number);
}
function hold(id: number, on: boolean) {
  const p = playing.get(id); if (!p || p.held === on) return; p.held = on; if (!on) { begin(p, number.get(id)!, id); return; }
  p.from += (c!.currentTime - p.at) * p.rate; p.s.onended = null; p.s.stop(); p.s.disconnect();
}
const at = (i: number, bus: number) => { let s = strips[i]; if (!s) { const f = low(0.3, 19000); s = strips[i] = { low: f, pan: null, out: f, into: bus }; f.connect(buses[bus]); } return s; };
const waiting = new Map<number, Say[]>();
function strip(i: number, hz: number, side: number, now: boolean) {
  const s = strips[i]; if (!s) { waiting.set(i, [hz, side]); return; } go(s.low.frequency, hz, now); if (side === WHOLE) return;
  if (!s.pan) { s.pan = c!.createStereoPanner(); s.low.disconnect(); s.low.connect(s.pan).connect(buses[s.into]); now = true; } go(s.pan.pan, side, now);
}
/** What has changed since the last frame */
function tell(what: string) {
  if (!c) return; const t = performance.now(); tau = Math.min(0.05, Math.max(0.008, (t - told) / 2000)); told = t; // slow frames, longer steps
  for (const [kind, ...q] of JSON.parse(what) as Say[][]) {
    const [a, b, d, e] = q as number[];
    if (kind === 0) { const i = q[3] as number; if (i >= 0 && !strips[i]) { at(i, q[2] as number); const w = waiting.get(i); if (w) { waiting.delete(i); strip(i, w[0] as number, w[1] as number, true); } } play(q); }
    else if (kind === 1) end(a);
    else if (kind === 2) { const p = playing.get(a); if (p) { go(p.g.gain, b); if (!p.held && d !== p.rate) { const n = c.currentTime; p.from += (n - p.at) * p.rate; p.at = n; go(p.s.playbackRate, d); } p.rate = d; } }
    else if (kind === 3) hold(a, q[1] as boolean);
    else if (kind === 4) strip(a, b, d, q[3] as boolean);
    else if (kind === 5) go(buses[a].gain, b);
    else { go(remote.frequency, a); go(ears.frequency, b); go(motors.frequency, d); go(shelf.gain, e); }
  }
}
/** The game is over: everything goes quiet */
function shut() { for (const id of [...playing.keys()]) end(id); }
export const sound = { open, load, tell, shut };
