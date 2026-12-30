// Plays the game's sound with the browser's own mixer, which runs beside the game: a frame that takes long can delay a sound, but not stop those that are playing.
// Godot without threads mixes between two frames, and went silent whenever one took longer than its buffer. Which sounds there are, how loud and from where is all decided by the game (godot/sound), which sends what has changed once a frame (godot/sound/page.gd).
// Safari is never late for a moment only: what its audio thread misses is played as silence, and everything after it stays that much later for as long as the AudioContext lives. It also begins with a large buffer, and keeps that delay after the buffer has shrunk. So there the sound moves to a new context once the old one has fallen behind.
import { decode } from './qoa';

/** A sound that has been started */
interface Playing { s: AudioBufferSourceNode; g: GainNode; b: AudioBuffer; rate: number; gain: number; bus: number; strip: number; /** Where in the sound it was, and when */ from: number; at: number; held: boolean }
interface Strip { low: BiquadFilterNode; pan: StereoPannerNode | null; into: number; hz: number; side: number }
type Say = number | boolean;

/** In the order the game makes them (SoundMixer._init) */
const OUT = 0, VOLUME = 1, VOICE = 2, UI = 3, DUCK = 4, LINK = 5, EARS = 6, WORLD = 7, SHOTS = 8, ENGINES = 9, BEDS = 10, OWN = 11, TONES = 12, WHOLE = 9;
interface Desk { c: AudioContext; buses: GainNode[]; remote: BiquadFilterNode; ears: BiquadFilterNode; motors: BiquadFilterNode; shelf: BiquadFilterNode }
let c: AudioContext | null = null, desk: Desk, tau = 0.012, told = 0;
/** How things should be by now, for a new desk */
const gains = new Array<number>(13).fill(1); let tone = [20000, 20000, 1500, 0];
const sounds: AudioBuffer[] = [], raw: { data: string; rate: number; loop: boolean }[] = [], playing = new Map<number, Playing>(), strips: Strip[] = [];

const low = (c: AudioContext, q: number, hz: number) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q; f.frequency.automationRate = 'k-rate'; f.frequency.value = hz; return f; };
const go = (p: AudioParam, v: number, now = false) => { if (!Number.isFinite(v)) return; if (now) { p.cancelScheduledValues(0); p.setValueAtTime(v, c!.currentTime); } else p.setTargetAtTime(v, c!.currentTime, tau); };

/** The desk: the same one as in godot/sound/mixer.gd */
function build(): Desk {
  const c = new Own({ latencyHint: 'balanced' }), buses = gains.map((v) => { const g = c.createGain(); g.gain.value = v; return g; }), remote = low(c, 0.3, tone[0]), ears = low(c, 0.3, tone[1]), motors = low(c, 0.4, tone[2]), shelf = c.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 330; shelf.gain.value = tone[3];
  // The limiter lets the first milliseconds of a bang through; this rounds them off below full scale
  const lim = c.createDynamicsCompressor(), half = c.createGain(), r = c.createWaveShaper(), curve = new Float32Array(2049); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.16; half.gain.value = 0.5;
  for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); } r.curve = curve;
  buses[OUT].connect(lim).connect(half).connect(r).connect(c.destination);
  const join = (a: number, b: number, ...by: AudioNode[]) => { let n: AudioNode = buses[a]; for (const f of by) n = n.connect(f); n.connect(buses[b]); };
  join(VOLUME, OUT); join(VOICE, VOLUME); join(UI, VOLUME); join(DUCK, VOLUME); join(LINK, DUCK); join(EARS, DUCK, ears); join(WORLD, EARS, remote); join(SHOTS, WORLD); join(ENGINES, WORLD); join(BEDS, WORLD); join(OWN, EARS); join(TONES, OWN, motors, shelf); return { c, buses, remote, ears, motors, shelf };
}
/** Godot opens a mixer too, before it knows it has nothing to play. It would only take time from this one. */
const Own = window.AudioContext, others: AudioContext[] = [];
if (Own) window.AudioContext = class extends Own { constructor(o?: AudioContextOptions) { super(o); others.push(this); } };
const apple = navigator.vendor.startsWith('Apple');
function open(): boolean {
  if (c) return true;
  try { desk = build(); c = desk.c; } catch { return false; }
  for (const o of others) { o.suspend().catch(() => {}); o.resume = () => Promise.resolve(); }
  for (const k of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) addEventListener(k, wake, true); document.addEventListener('visibilitychange', seen); wake(); if (apple) setInterval(watch, 10); return true;
}

/** How late everything is heard by now: how far the audio clock is behind the best it ever was. `owed` is what it was behind before the sound last stood still. */
let behind = 0, owed = 0, best = Infinity, looks: [number, number][] = [], began = 0, next: Desk | null = null, nextAt = 0, nextBest = Infinity, wait = 5e3, moved = 0;
const LATE = 40, CALM = 25, AWFUL = 150;
/** Looks at the clock, by a timer and once a frame, as Safari may slow down either */
function watch() {
  const now = performance.now(); if (!c || c.state !== 'running' || document.hidden) { if (looks.length) { looks = []; owed = behind; best = Infinity; } return; }
  const lag = now - c.currentTime * 1000, last = looks.length ? looks[looks.length - 1][0] : now; looks.push([now, lag]); while (looks.length > 1 && looks[1][0] < now - 1400) looks.shift();
  best = Math.min(best + (now - last) * 1e-4, lag); // two clocks never run at quite the same speed
  if (next && next.c.state === 'running') { const n = now - next.c.currentTime * 1000; if (!nextAt) nextAt = now; nextBest = Math.min(nextBest, n); if (now - nextAt > 200) { move(); return; } }
  // The clock goes in steps, so only the least of the last moments counts
  if (looks.length < 6 || looks[0][0] > now - 1400) return; let least = Infinity, most = -Infinity; for (const [, l] of looks) { if (l < least) least = l; if (l > most) most = l; }
  behind = owed + least - best;
  // Only once the clock runs evenly again, or the new one would fall behind as well. Each time it waits longer, as a busy machine is better off a little late than with holes, but not very late.
  if (!next && behind > LATE && most - least < CALM && now - began > (behind > AWFUL ? 5e3 : wait)) { try { next = build(); nextAt = 0; nextBest = Infinity; wake(); } catch { began = now; } }
}
/** Goes on in the new context from where the old one is */
function move() {
  const was = desk, t = was.c.currentTime, late = behind / 1000; desk = next!; next = null; c = desk.c; looks = []; behind = owed = 0; best = nextBest; began = performance.now(); wait = Math.min(3e4, wait * 2); moved++; desk.buses.forEach((g, i) => { g.gain.value = gains[i]; }); desk.remote.frequency.value = tone[0]; desk.ears.frequency.value = tone[1]; desk.motors.frequency.value = tone[2]; desk.shelf.gain.value = tone[3];
  strips.forEach((s, i) => { delete strips[i]; at(i, s.into); strip(i, s.hz, s.side, true); });
  for (const [id, p] of playing) {
    const n = number.get(id)!; if (!p.held) { p.from += (t - p.at) * p.rate; if (!raw[n].loop) p.from = Math.max(0, p.from - late * p.rate); } // what was still on its way out is played again, so that no word loses its middle
    p.g = c.createGain(); p.g.gain.value = p.gain; p.g.connect(p.strip < 0 ? desk.buses[p.bus] : at(p.strip, p.bus).low); if (!p.held) begin(p, n, id);
  }
  was.buses[OUT].gain.setTargetAtTime(0, t, 0.01); setTimeout(() => { was.c.close().catch(() => {}); }, 400);
}
/** Browsers keep quiet until something is pressed. Out of sight, the game stands still, so its sound does too. */
const wake = () => { if (c && c.state !== 'running' && !document.hidden) c.resume().catch(() => {}); if (next && next.c.state !== 'running' && !document.hidden) next.c.resume().catch(() => {}); };
const seen = () => { if (document.hidden) { c?.suspend().catch(() => {}); next?.c.suspend().catch(() => {}); } else wake(); };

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
  const g = c!.createGain(), into = (strip as number) < 0 ? desk.buses[bus as number] : at(strip as number, bus as number).low, p: Playing = { s: c!.createBufferSource(), g, b, rate: rate as number, gain: gain as number, bus: bus as number, strip: strip as number, from: from as number, at: 0, held: false }; g.gain.value = gain as number; g.connect(into); playing.set(id as number, p); number.set(id as number, n as number);
  if (held) p.held = true; else begin(p, n as number, id as number);
}
function hold(id: number, on: boolean) {
  const p = playing.get(id); if (!p || p.held === on) return; p.held = on; if (!on) { begin(p, number.get(id)!, id); return; }
  p.from += (c!.currentTime - p.at) * p.rate; p.s.onended = null; p.s.stop(); p.s.disconnect();
}
const at = (i: number, bus: number) => { let s = strips[i]; if (!s) { const f = low(c!, 0.3, 19000); s = strips[i] = { low: f, pan: null, into: bus, hz: 19000, side: WHOLE }; f.connect(desk.buses[bus]); } return s; };
const waiting = new Map<number, Say[]>();
function strip(i: number, hz: number, side: number, now: boolean) {
  const s = strips[i]; if (!s) { waiting.set(i, [hz, side]); return; } s.hz = hz; s.side = side; go(s.low.frequency, hz, now); if (side === WHOLE) return;
  if (!s.pan) { s.pan = c!.createStereoPanner(); s.low.disconnect(); s.low.connect(s.pan).connect(desk.buses[s.into]); now = true; } go(s.pan.pan, side, now);
}
/** What has changed since the last frame */
function tell(what: string) {
  if (!c) return; if (apple) watch(); const t = performance.now(); tau = Math.min(0.02, Math.max(0.008, (t - told) / 2000)); told = t; // slow frames, longer steps
  for (const [kind, ...q] of JSON.parse(what) as Say[][]) {
    const [a, b, d, e] = q as number[];
    if (kind === 0) { const i = q[3] as number; if (i >= 0 && !strips[i]) { at(i, q[2] as number); const w = waiting.get(i); if (w) { waiting.delete(i); strip(i, w[0] as number, w[1] as number, true); } } play(q); }
    else if (kind === 1) end(a);
    else if (kind === 2) { const p = playing.get(a); if (p) { p.gain = b; go(p.g.gain, b); if (!p.held && d !== p.rate) { const n = c.currentTime; p.from += (n - p.at) * p.rate; p.at = n; go(p.s.playbackRate, d); } p.rate = d; } }
    else if (kind === 3) hold(a, q[1] as boolean);
    else if (kind === 4) strip(a, b, d, q[3] as boolean);
    else if (kind === 5) { gains[a] = b; go(desk.buses[a].gain, b); }
    else { tone = [a, b, d, e]; go(desk.remote.frequency, a); go(desk.ears.frequency, b); go(desk.motors.frequency, d); go(desk.shelf.gain, e); }
  }
}
/** The game is over: everything goes quiet */
function shut() { for (const id of [...playing.keys()]) end(id); }
/** For the tests: how late it is by now, and how often it has moved to a new context */
const how = () => ({ behind: Math.round(behind), moved, waiting: !!next });
export const sound = { open, load, tell, shut, how };
