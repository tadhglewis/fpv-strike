import type { Rand } from '../noise';

// Building blocks for sounds made in code: shaped noise, falling tones, shock waves and ringing metal, laid over each other in one take. No Web Audio here, so it runs in a worker and in tests.
const TAU = Math.PI * 2;
export type Pass = 'low' | 'band' | 'high';
/** State-variable filter whose corner may move while it runs. */
export class Filter {
  private a = 0; private b = 0; private g = 0; private k = 0; private n = 1;
  constructor(readonly type: Pass, private sr: number, hz: number, private q = 0.707) { this.tune(hz); }
  tune(hz: number) { this.g = Math.tan(Math.PI * Math.min(0.47, Math.max(5, hz) / this.sr)); this.k = 1 / this.q; this.n = 1 / (1 + this.g * (this.g + this.k)); }
  run(x: number) { const v3 = x - this.b, v1 = this.n * (this.a + this.g * v3), v2 = this.b + this.g * v1; this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; return this.type === 'low' ? v2 : this.type === 'band' ? v1 * this.k : x - this.k * v1 - v2; }
}
/** Narrow filters let little noise through. This makes `gain` mean the same loudness at any corner. */
const makeup = (type: Pass, hz: number, sr: number, q: number) => (type === 'high' ? 0.7 : Math.min(9, 0.62 * Math.sqrt(sr / 2 / (type === 'low' ? hz : hz * 1.6 / q))));
/** `rise` seconds up, then falling to a third every `fall` seconds. The pitch or corner glides from hz to `to`, most of the way within `glide`. */
export interface Shape { gain: number; hz: number; to?: number; glide?: number; rise?: number; fall: number; dur?: number; q?: number }

export class Take {
  readonly d: Float32Array;
  constructor(seconds: number, readonly sr: number, readonly r: Rand) { this.d = new Float32Array(Math.ceil(seconds * sr)); }
  private span(t: number, o: Shape): [number, number] { const a = Math.max(0, Math.round(t * this.sr)); return [a, Math.min(this.d.length, a + Math.ceil((o.dur ?? (o.rise ?? 0.001) + o.fall * 7) * this.sr))]; }
  /** Filtered noise: the body of anything that goes off or rushes past */
  hiss(t: number, type: Pass, o: Shape) {
    const { d, sr, r } = this, [a, b] = this.span(t, o), f = new Filter(type, sr, o.hz, o.q), rise = Math.max(1, (o.rise ?? 0.001) * sr), kf = Math.exp(-1 / (o.fall * sr)), to = o.to ?? o.hz, kg = Math.exp(-32 / ((o.glide ?? o.fall) * sr)); let e = o.gain, hz = o.hz, m = makeup(type, hz, sr, o.q ?? 0.707);
    for (let i = a, n = 0; i < b; i++, n++) { if ((n & 31) === 31 && to !== o.hz) { hz = to * (hz / to) ** kg; f.tune(hz); m = makeup(type, hz, sr, o.q ?? 0.707); } const up = n < rise; if (!up) e *= kf; d[i] += f.run(r() * 2 - 1) * m * e * (up ? n / rise : 1); } return this;
  }
  /** A pure tone, usually dropping: the push you feel more than hear */
  tone(t: number, o: Shape) {
    const { d, sr } = this, [a, b] = this.span(t, o), rise = Math.max(1, (o.rise ?? 0.002) * sr), kf = Math.exp(-1 / (o.fall * sr)), to = o.to ?? o.hz, kg = Math.exp(-1 / ((o.glide ?? o.fall) * sr)); let e = o.gain, hz = o.hz, p = 0;
    for (let i = a, n = 0; i < b; i++, n++) { hz = to + (hz - to) * kg; p += hz / sr * TAU; const up = n < rise; if (!up) e *= kf; d[i] += Math.sin(p) * e * (up ? n / rise : 1); } return this;
  }
  /** Shock wave: pressure jumps, falls straight through zero and jumps back. */
  snap(t: number, ms: number, gain: number) { const { d, sr } = this, a = Math.round(t * sr), n = Math.max(3, Math.round(ms / 1000 * sr)); for (let i = 0; i < n && a + i < d.length; i++) d[a + i] += gain * (1 - 2 * i / (n - 1)); return this; }
  /** Struck metal or glass: [hertz, seconds to fall, loudness] */
  ring(t: number, gain: number, modes: [number, number, number][], spread = 0.03) { for (const [hz, fall, g] of modes) this.tone(t, { gain: gain * g, hz: hz * (1 + (this.r() - 0.5) * 2 * spread), fall, rise: 0.0006 }); return this; }
  /** Many small knocks, thinning out: dirt, bricks or glass coming down */
  bits(from: number, to: number, n: number, gain: number, lo: number, hi: number, fall = 0.012, q = 2) { for (let i = 0; i < n; i++) { const u = this.r(), t = from + (to - from) * u ** 1.6; this.hiss(t, 'band', { gain: gain * (0.25 + 0.75 * this.r()) * (1 - u * 0.6), hz: lo * (hi / lo) ** this.r(), fall: fall * (0.5 + this.r()), q }); } return this; }
  /** One crack of noise in several fixed bands, each dying at its own pace, highs first. No corner moves, so nothing says "woof". [pass, hertz, loudness, seconds to fall, how narrow] */
  bang(t: number, gain: number, bands: [Pass, number, number, number, number?][], rise = 0.0001) { for (const [type, hz, g, fall, q] of bands) this.hiss(t, type, { gain: gain * g, hz, fall, q: q ?? 0.55, rise }); return this; }
  /** Separate returns off the ground, walls and trees: uneven in time, strength and colour */
  slaps(from: number, to: number, n: number, gain: number, lo: number, hi: number, fall: number) { for (let i = 0; i < n; i++) { const u = (i + this.r()) / n, t = from + (to - from) * u ** 1.4; this.bang(t, gain * (0.35 + 0.65 * this.r()) * (1 - 0.6 * u), [['band', lo * (hi / lo) ** (this.r() * (1 - 0.4 * u)), 1, fall * (0.5 + this.r()), 0.45], ['low', 420, 0.35, fall * 1.6]], 0.0004 + 0.002 * u); } return this; }
  /** Air rolling away: many overlapping swells of noise, so it never fades evenly */
  roll(from: number, seconds: number, gain: number, hz: number, end: number) { const n = Math.round(5 + seconds * 9); for (let i = 0; i < n; i++) { const u = (i + this.r() * 1.4) / n, k = Math.exp(-3.4 * u); this.hiss(from + u * seconds, 'low', { gain: gain * k * (0.25 + 1.2 * this.r() ** 1.6), hz: end + (hz - end) * k * (0.6 + 0.8 * this.r()), fall: seconds * (0.04 + 0.07 * this.r()), rise: Math.min(0.05, 0.006 + seconds * 0.02 * this.r()), q: 0.5 }); } return this; }
  /** Overdriven until the tops are flat, the way a shot flattens a microphone. Peak 1. */
  clip(drive: number) { let m = 0; for (const x of this.d) m = Math.max(m, Math.abs(x)); if (m) for (let i = 0; i < this.d.length; i++) { const x = this.d[i] / m * drive, a = Math.abs(x); this.d[i] = Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.25 * Math.tanh((a - 0.75) * 4)); } return this; }
  /** Loud things crush the air and the ear; this packs the peaks down the same way. */
  press(k: number) { const n = 1 / Math.tanh(k); let m = 0; for (const x of this.d) m = Math.max(m, Math.abs(x)); if (m) for (let i = 0; i < this.d.length; i++) this.d[i] = Math.tanh(this.d[i] / m * k) * n; return this; }
  /** No offset, no click at the end, the same peak for every take, and nothing kept that is too quiet to hear. */
  done(peak = 0.9) { const { d } = this; let m = 0, n = d.length; for (const x of d) m = Math.max(m, Math.abs(x)); while (n > 64 && Math.abs(d[n - 1]) < m * 0.004) n--; return finish(d.slice(0, Math.min(d.length, n + Math.round(this.sr * 0.02))), this.sr, peak, true); }
}
export function finish(d: Float32Array, sr: number, peak: number, fade: boolean) {
  let m = 0; if (fade) { const k = Math.exp(-TAU * 22 / sr); let x0 = 0, y = 0; for (let i = 0; i < d.length; i++) { const x = d[i]; y = k * (y + x - x0); x0 = x; d[i] = y; } const n = Math.floor(Math.min(d.length * 0.25, sr * 0.25)); for (let i = 0; i < n; i++) { const u = i / n; d[d.length - 1 - i] *= u * u; } }
  else { let s = 0; for (const x of d) s += x; s /= d.length; for (let i = 0; i < d.length; i++) d[i] -= s; }
  for (const x of d) m = Math.max(m, Math.abs(x)); if (m) for (let i = 0; i < d.length; i++) d[i] *= peak / m; return d;
}

/** Sounds that go round and round. Everything put in wraps at the end, and filters run once round before they are kept, so there is no seam. */
export class Loop {
  readonly d: Float32Array; readonly n: number;
  constructor(readonly seconds: number, readonly sr: number, readonly r: Rand) { this.n = Math.round(seconds * sr); this.d = new Float32Array(this.n); }
  /** Noise through a filter; `swell` 0..1 varies it by the wrapped time */
  hiss(type: Pass, hz: number, gain: number, q = 0.707, swell?: (u: number) => number) { const x = new Float32Array(this.n); for (let i = 0; i < this.n; i++) x[i] = (this.r() * 2 - 1) * (swell ? swell(i / this.n) : 1); return this.add(x, type, hz, gain, q); }
  /** Mix in something already laid out on the loop, through a filter. `gain` is how loud it comes out, whatever went in. */
  add(x: Float32Array, type: Pass, hz: number, gain: number, q = 0.707) { const f = new Filter(type, this.sr, hz, q), y = new Float32Array(this.n); let s = 0; for (let i = 0; i < this.n; i++) f.run(x[i]); for (let i = 0; i < this.n; i++) { y[i] = f.run(x[i]); s += y[i] * y[i]; } const k = gain * 0.707 / Math.sqrt(s / this.n || 1); for (let i = 0; i < this.n; i++) this.d[i] += y[i] * k; return this; }
  /** Tone that fits a whole number of turns into the loop */
  tone(hz: number, gain: number, swell?: (u: number) => number) { const k = Math.max(1, Math.round(hz * this.seconds)), p = this.r() * TAU; for (let i = 0; i < this.n; i++) this.d[i] += Math.sin(i / this.n * k * TAU + p) * gain * (swell ? swell(i / this.n) : 1); return this; }
  /** A blank strip with short bursts of noise on it, `at` in 0..1 of the loop */
  knocks(list: { at: number; gain: number; fall: number }[]) { const x = new Float32Array(this.n); for (const k of list) { const a = Math.round(k.at * this.n), kf = Math.exp(-1 / (k.fall * this.sr)), m = Math.min(this.n, Math.ceil(k.fall * 6 * this.sr)); let e = k.gain; for (let i = 0; i < m; i++, e *= kf) x[(a + i) % this.n] += (this.r() * 2 - 1) * e; } return x; }
  /** The same strip with one smooth push each instead of noise */
  pushes(list: { at: number; gain: number; fall: number }[]) { const x = new Float32Array(this.n); for (const k of list) { const a = Math.round(k.at * this.n), m = Math.min(this.n, Math.ceil(k.fall * this.sr)); for (let i = 0; i < m; i++) x[(a + i) % this.n] += Math.sin(i / m * Math.PI) ** 2 * k.gain; } return x; }
  done(peak = 0.8) { return finish(this.d, this.sr, peak, false); }
}

// ------------------------------------------------------------ measuring, since nobody here can listen
export interface Facts { peak: number; rms: number; dc: number; /** Middle of the spectrum in hertz */ centroid: number; /** Share of the energy above 200 Hz, which is what small speakers can play */ upper: number; bad: number; /** Seconds until the loudest 10 ms */ at: number; /** Seconds from the first sound to 30 dB under the peak */ length: number }
/** In-place radix-2 transform */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let l = 2; l <= n; l <<= 1) { const a = -TAU / l, cr = Math.cos(a), ci = Math.sin(a); for (let i = 0; i < n; i += l) { let wr = 1, wi = 0; for (let k = 0; k < l / 2; k++) { const p = i + k, q = p + l / 2, xr = re[q] * wr - im[q] * wi, xi = re[q] * wi + im[q] * wr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t; } } }
}
/** Everything in `x` as it sounds after the echo `ir` */
export function convolve(x: Float32Array, ir: Float32Array) {
  let n = 2; while (n < x.length + ir.length) n <<= 1; const a = new Float64Array(n), b = new Float64Array(n), c = new Float64Array(n), d = new Float64Array(n); a.set(x); c.set(ir); fft(a, b); fft(c, d); for (let i = 0; i < n; i++) { const re = a[i] * c[i] - b[i] * d[i], im = a[i] * d[i] + b[i] * c[i]; a[i] = re; b[i] = -im; } fft(a, b); const o = new Float32Array(x.length + ir.length); for (let i = 0; i < o.length; i++) o[i] = a[i] / n; return o;
}
export function spectrum(d: ArrayLike<number>, size = 2048) { const p = new Float64Array(size / 2), re = new Float64Array(size), im = new Float64Array(size); for (let a = 0; a < Math.max(1, d.length - size / 2); a += size / 2) { for (let i = 0; i < size; i++) { re[i] = (d[a + i] ?? 0) * (0.5 - 0.5 * Math.cos(i / size * TAU)); im[i] = 0; } fft(re, im); for (let i = 0; i < size / 2; i++) p[i] += re[i] ** 2 + im[i] ** 2; } return p; }
export function measure(d: ArrayLike<number>, sr: number): Facts {
  let peak = 0, sum = 0, sq = 0, bad = 0; for (let i = 0; i < d.length; i++) { const x = d[i]; if (!Number.isFinite(x)) { bad++; continue; } peak = Math.max(peak, Math.abs(x)); sum += x; sq += x * x; }
  const w = Math.round(sr * 0.01), env: number[] = []; for (let i = 0; i < d.length; i += w) { let e = 0; for (let j = i; j < Math.min(d.length, i + w); j++) e += d[j] * d[j]; env.push(Math.sqrt(e / w)); }
  const top = Math.max(...env), at = env.indexOf(top), first = env.findIndex((e) => e > top * 0.03); let last = env.length - 1; while (last > 0 && env[last] < top * 0.0316) last--;
  const p = spectrum(d); let a = 0, b = 0, c = 0; p.forEach((v, i) => { a += v * i; b += v; if (i * sr / 2 / p.length > 200) c += v; }); return { peak, rms: Math.sqrt(sq / d.length), dc: sum / d.length, centroid: b ? a / b * sr / 2 / p.length : 0, upper: b ? c / b : 0, bad, at: at * 0.01, length: (last - first) * 0.01 };
}
