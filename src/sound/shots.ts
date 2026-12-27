import type { Rand } from '../noise';
import { Filter, Take } from './dsp';
import type { Range } from './place';

// Every sound that happens once. Each is laid up from a few layers, several times over with different noise, and in up to three distances.
export interface Job { key: string; make: (r: Rand) => { sr: number; ch: Float32Array[] } }
const RATE: Record<Range, number> = { near: 44100, mid: 32000, far: 22050 };
/** A gun in numbers: no tones anywhere, since a pitched thump is what a block of wood makes. `front` ms and strength of the shock; `bright` share of highs; `blast` seconds the burst lasts; `weight` low noise: loudness, hertz, seconds; `roll` loudness and seconds of the air rolling away; `twin` seconds between two barrels */
interface Gun { front: [number, number]; bright: number; blast: number; weight: [number, number, number]; roll: [number, number]; drive: number; clatter: number; twin?: number }
export const GUNS: Record<string, Gun> = {
  rifle: { front: [0.24, 1.2], bright: 1.15, blast: 0.0085, weight: [0.42, 190, 0.042], roll: [0.2, 0.7], drive: 3.2, clatter: 0.035 },
  mg: { front: [0.28, 1.1], bright: 0.95, blast: 0.0105, weight: [0.6, 170, 0.052], roll: [0.22, 0.75], drive: 3.6, clatter: 0.06 },
  heavy: { front: [0.45, 1.3], bright: 0.85, blast: 0.0145, weight: [0.95, 135, 0.075], roll: [0.29, 1.1], drive: 4, clatter: 0.04 },
  autocannon: { front: [0.5, 1.4], bright: 1, blast: 0.0135, weight: [0.9, 145, 0.07], roll: [0.27, 1.1], drive: 4, clatter: 0.06 },
  flak: { front: [0.4, 1.4], bright: 1.15, blast: 0.011, weight: [0.75, 160, 0.055], roll: [0.26, 0.95], drive: 3.8, clatter: 0.07, twin: 0.021 },
  chopper: { front: [0.4, 1.2], bright: 0.95, blast: 0.012, weight: [0.8, 150, 0.06], roll: [0.26, 1], drive: 3.8, clatter: 0.05 },
  tank: { front: [0.9, 2.4], bright: 1.25, blast: 0.034, weight: [1.5, 95, 0.2], roll: [0.34, 2.2], drive: 4.6, clatter: 0 },
  howitzer: { front: [1.2, 2], bright: 0.95, blast: 0.045, weight: [1.8, 78, 0.28], roll: [0.42, 2.7], drive: 4.8, clatter: 0 },
};
function gun(g: Gun, at: Range, r: Rand) {
  const T = g.blast, big = T > 0.03, [wg, wh, wf] = g.weight, [rg, rs] = g.roll, j = (k = 0.12) => 1 - k + 2 * k * r(), t = new Take(at === 'near' ? 0.35 + rs * 1.1 : at === 'mid' ? 0.5 + rs * 1.15 : 0.6 + rs * 1.4, RATE[at], r), W = 1 / 0.21;
  if (at === 'far') {
    // The front is long gone. What is left is a ragged thud, or for small arms a crackle, and a long roll.
    for (let i = 0, n = big ? 3 : 2 + Math.floor(r() * 3); i < n; i++) t.bang(i * (0.011 + 0.016 * r()) * (big ? 2.2 : 1), i ? 0.3 + 0.4 * r() : 1, [['band', (big ? 520 : 1150) * j(), 0.5, T * 1.3 + 0.004], ['low', big ? 420 : 750, 0.6, T * 2 + 0.008], ['low', wh * 1.2, wg * 0.55, wf * 0.9]], big ? 0.006 : 0.0025);
    return t.clip(1.5).slaps(0.05, 0.4 + rs * 0.12, 5, 0.26, 420, 1300, 0.016 + T).roll(0.02, rs * 1.25, rg * 1.9, big ? 380 : 700, 110).done();
  }
  const mid = at === 'mid', h = g.bright * (mid ? 0.55 : 1), rise = mid ? 0.0008 : 0.00005;
  for (const [t0, v] of g.twin ? [[0, 1], [g.twin * j(0.25), 0.7 + 0.35 * r()]] : [[0, 1]]) {
    t.snap(t0, g.front[0] * j(), g.front[1] * v * (mid ? 0.45 : 1)); if (!mid) t.snap(t0 + 0.0016 + 0.0022 * r(), g.front[0] * 1.5, -g.front[1] * v * (0.3 + 0.2 * r()));
    t.bang(t0, v, [['high', 6500, 1.5 * h * j(0.2), T * 0.5], ['band', 3600 * j(), 1.2 * h * j(0.2), T, 0.45], ['band', 1700 * j(), 0.95 * j(0.2), T * 1.35, 0.45], ['band', 700 * j(), 0.6 * j(0.2), T * 2, 0.45], ['band', 360 * j(), 0.42 * j(0.2), T * 2.8, 0.45]], rise);
    t.bang(t0 + 0.001, v * wg * j(0.2), [['low', wh, 1, wf]], 0.002);
  }
  t.clip(g.drive * (mid ? 0.7 : 1));
  // Behind the bang: a second, slower decay over the whole band, separate slaps, then the air rolling away
  t.bang(0.001, 0.2, [['band', 1500, 1, T * 0.8 + 0.028, 0.35], ['high', 3800, 0.35 * h, T * 0.6 + 0.016]], 0.001).slaps(0.015, big ? 0.24 : 0.14, 5 + Math.floor(r() * 4), mid ? 0.42 : 0.38, 650, mid ? 2600 : 4600, 0.004 + T * 0.45).roll(0.012, rs, rg * (mid ? 1.4 : 1), mid ? 1500 : 2400, 170);
  if (big) t.bang(0.01, wg * 0.16, [['low', wh * 0.9, 1, wf * W * 0.45]], 0.03);
  if (!mid && g.clatter) for (let i = 0; i < 3; i++) t.bang(0.022 + i * 0.02 * j(0.4) + 0.006 * r(), g.clatter * j(0.4), [['high', 3600, 1, 0.0018], ['band', 2600, 0.6, 0.003]]);
  return t.done();
}
/** Things that leave a tube with a rush instead of a bang */
function rush(kind: 'launcher' | 'rockets' | 'hellfire', at: Range, r: Rand) {
  const far = at === 'far', f = at !== 'near', k = far ? 0.35 : f ? 0.65 : 1, j = () => 0.88 + r() * 0.24, t = new Take(kind === 'launcher' ? 1.9 : 2.3, RATE[at], r), rise = far ? 0.006 : f ? 0.001 : 0.0001;
  if (kind === 'launcher') { if (!far) t.snap(0, 0.5, f ? 0.6 : 1.8); t.bang(0, 1, [['high', 5000, far ? 0 : 1.1 * k, 0.008], ['band', 2600 * k, 1, 0.014], ['band', 900 * k, 0.8, 0.03], ['low', 170, 0.9, 0.07]], rise).clip(far ? 1.4 : 3.4).slaps(0.018, 0.2, 6, 0.3, 500, 3600 * k, 0.012).hiss(0.03, 'band', { gain: 0.42, hz: 1500 * k * j(), fall: 0.17, rise: 0.04, q: 0.4 }).hiss(0.03, 'high', { gain: far ? 0 : 0.16 * k, hz: 3800, fall: 0.11, rise: 0.02 }).roll(0.05, 1.5, 0.22, 1500 * k, 150); }
  else if (kind === 'rockets') { t.bang(0, 1, [['band', 2200 * k, 0.8, 0.02], ['low', 700 * k, 0.8, 0.05], ['low', 150, 0.8, 0.1]], rise + 0.001).clip(2.2).hiss(0.01, 'band', { gain: 0.8, hz: 1300 * k * j(), fall: 0.3, rise: 0.07, q: 0.5 }).hiss(0.01, 'low', { gain: 0.5, hz: 330, fall: 0.4, rise: 0.06 }); if (!far) t.hiss(0.01, 'high', { gain: 0.34 * k, hz: 3200, fall: 0.2, rise: 0.04 }); for (let i = 0; i < 26; i++) t.hiss(0.03 + r() * 0.6, 'band', { gain: 0.35 * r(), hz: (700 + 2600 * r()) * k, fall: 0.012 + 0.02 * r(), rise: 0.004, q: 0.5 }); t.roll(0.1, 1.9, 0.3, 1300 * k, 140); }
  else t.bang(0, 0.35, [['band', 1300, 1, 0.012], ['low', 300, 0.8, 0.03]]).hiss(0.06, 'low', { gain: 0.6, hz: 900, fall: 0.45, rise: 0.08, q: 0.5 }).hiss(0.06, 'band', { gain: 0.4, hz: 1500, fall: 0.3, rise: 0.07, q: 0.4 }).hiss(0.06, 'low', { gain: 0.4, hz: 140, fall: 0.5, rise: 0.08 }).roll(0.1, 2, 0.25, 900, 150);
  return t.done();
}
/** A violent front, then pressure, dirt coming down, and a rumble that takes its time */
function blast(size: 'small' | 'mid' | 'big', at: Range, r: Rand) {
  const s = { small: 0, mid: 1, big: 2 }[size], far = at === 'far', f = at !== 'near', j = (k = 0.12) => 1 - k + 2 * k * r(), long = [1.9, 3, 4.4][s] * (far ? 1.15 : 1), t = new Take(long, RATE[at], r), T = [0.018, 0.034, 0.055][s], low = [150, 105, 78][s], lf = [0.09, 0.19, 0.33][s];
  if (far) { for (let i = 0; i < 3 + s; i++) t.bang(i * (0.014 + 0.03 * r()) * (1 + s * 0.6), i ? 0.3 + 0.5 * r() : 1, [['band', [700, 480, 330][s] * j(), 0.45, T * 1.6], ['low', [520, 380, 280][s], 0.6, T * 3], ['low', low * 1.1, 0.9, lf]], 0.006 + s * 0.005); t.clip(1.5); }
  else { t.snap(0, [0.5, 0.9, 1.6][s], f ? 0.7 : 2.4); if (!f) t.snap(0.003 * j(), [0.8, 1.4, 2.6][s], -0.8); const h = f ? 0.5 : 1; t.bang(0, 1, [['high', 6000, 1.5 * h, T * 0.45], ['band', 3200 * j(), 1.2 * h, T * 0.8, 0.45], ['band', 1500 * j(), 1, T * 1.2, 0.45], ['band', 650 * j(), 0.8, T * 2, 0.45], ['low', 330, 0.6, T * 3.2]], f ? 0.001 : 0.00005).bang(0.001, [0.9, 1.35, 1.7][s], [['low', low, 1, lf]], 0.003).clip(f ? 3 : 4.6); }
  t.slaps(0.02, 0.2 + s * 0.12, 6 + s * 2, 0.3, far ? 260 : 450, far ? 900 : f ? 2200 : 3800, T * 0.6).roll(0.03, long * 0.86, [0.34, 0.42, 0.5][s] * (far ? 1.4 : 1), far ? 420 : f ? 1000 : 1700, 85);
  if (!far) t.bits(0.2, long * 0.8, [40, 90, 170][s] * (f ? 0.4 : 1), f ? 0.05 : 0.13, 900, 6500, 0.005, 0.6);
  return t.done();
}
function collapse(at: Range, r: Rand) {
  const far = at !== 'near', t = new Take(4.6, far ? 22050 : 32000, r), k = far ? 0.4 : 1;
  t.roll(0, 3.8, 0.6, 600 * k, 90).hiss(0.05, 'low', { gain: 0.45, hz: 85, fall: 0.9, rise: 0.25 });
  for (let i = 0; i < 9; i++) { const a = 0.12 + (i + r()) * 0.21, g = 0.35 + r() * 0.65; t.bang(a, g, [['band', (1400 + r() * 1800) * k, 0.6, 0.018 + r() * 0.02], ['low', (420 + r() * 300) * k, 0.8, 0.05 + r() * 0.05], ['low', 120, 0.7, 0.1]], 0.001); }
  t.clip(1.8); if (!far) t.bits(0.1, 4.1, 260, 0.3, 500, 5200, 0.009, 0.6); t.hiss(0.6, 'band', { gain: 0.12, hz: 1700 * k, to: 700 * k, fall: 0.9, rise: 0.6, q: 0.6 }); return t.done();
}

const near = (seconds: number, r: Rand, f: (t: Take) => void, sr = 44100) => { const t = new Take(seconds, sr, r); f(t); return t.done(); };
/** Hits and knocks by what was struck */
export const HITS: Record<string, (r: Rand) => Float32Array> = {
  dirt: (r) => near(0.4, r, (t) => t.bang(0, 1, [['high', 4200, 0.5, 0.004], ['band', 1500, 1, 0.009], ['low', 420, 0.8, 0.022], ['low', 160, 0.4, 0.03]]).clip(2).bits(0.012, 0.34, 26, 0.24, 1200, 6500, 0.004, 0.6)),
  mud: (r) => near(0.4, r, (t) => t.bang(0, 1, [['band', 900, 0.8, 0.016], ['low', 380, 1, 0.03], ['high', 3000, 0.12, 0.02]], 0.002).clip(1.6).bits(0.03, 0.36, 18, 0.26, 500, 2400, 0.009, 0.8)),
  water: (r) => near(0.7, r, (t) => { t.hiss(0, 'band', { gain: 0.9, hz: 1100, to: 2600, fall: 0.05, rise: 0.004, q: 0.7 }).hiss(0, 'low', { gain: 0.4, hz: 240, fall: 0.03 }); for (let i = 0; i < 9; i++) { const h = 500 + r() * 1300; t.tone(0.05 + r() * 0.5, { gain: 0.1 + r() * 0.16, hz: h, to: h * 1.7, glide: 0.03, fall: 0.018, rise: 0.003 }); } }),
  metal: (r) => near(0.45, r, (t) => t.hiss(0, 'band', { gain: 0.9, hz: 3000, to: 1400, fall: 0.008, q: 0.8 }).ring(0, 0.5, [[720, 0.05, 0.8], [1630, 0.06, 1], [2540, 0.045, 0.7], [3870, 0.025, 0.35]], 0.14).bang(0, 0.8, [['high', 4500, 1, 0.003], ['low', 500, 0.5, 0.012]])),
  zing: (r) => near(0.6, r, (t) => { const h = 1700 + r() * 1500; t.hiss(0, 'band', { gain: 0.8, hz: 3200, fall: 0.007, q: 0.8 }).ring(0, 0.3, [[1900, 0.05, 1], [3100, 0.03, 0.5]], 0.12).tone(0.01, { gain: 0.26, hz: h, to: h * 0.42, glide: 0.24, fall: 0.11, rise: 0.012 }).hiss(0.01, 'band', { gain: 0.3, hz: h, to: h * 0.45, glide: 0.24, fall: 0.1, rise: 0.012, q: 7 }); }),
  wall: (r) => near(0.5, r, (t) => t.bang(0, 1, [['high', 4500, 0.9, 0.004], ['band', 2200, 1, 0.007], ['low', 600, 0.6, 0.018]]).clip(2.4).bits(0.012, 0.42, 34, 0.26, 1400, 7000, 0.004, 0.6)),
  wood: (r) => near(0.5, r, (t) => t.hiss(0, 'low', { gain: 0.7, hz: 2100, to: 400, fall: 0.012 }).ring(0, 0.9, [[190, 0.035, 1], [415, 0.024, 0.8], [830, 0.014, 0.5]], 0.1).bits(0.01, 0.4, 16, 0.16, 1400, 4600, 0.005)),
  glass: (r) => near(0.9, r, (t) => { t.hiss(0, 'high', { gain: 0.5, hz: 2600, fall: 0.012 }); for (let i = 0; i < 26; i++) { const u = r() ** 1.7; t.tone(u * 0.6, { gain: (0.24 + r() * 0.2) * (1 - u * 0.7), hz: 2100 + r() * 3300, fall: 0.015 + r() * 0.04, rise: 0.0005 }); } }),
  wire: (r) => near(1.1, r, (t) => t.hiss(0, 'band', { gain: 0.5, hz: 2200, fall: 0.008, q: 0.8 }).ring(0, 0.7, [[118, 0.3, 1], [237, 0.22, 0.8], [362, 0.16, 0.6], [611, 0.1, 0.4], [1240, 0.05, 0.25]], 0.02)),
  cloth: (r) => near(0.4, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 720, to: 260, fall: 0.045, rise: 0.005, q: 0.7 }).ring(0, 0.35, [[310, 0.05, 1], [690, 0.03, 0.6]], 0.08).tone(0, { gain: 0.4, hz: 120, to: 80, fall: 0.03 })),
  /** What the drone itself adds to every crash: carbon, plastic and blades */
  quad: (r) => near(0.7, r, (t) => { t.ring(0, 0.6, [[540, 0.02, 1], [1270, 0.016, 0.8], [2280, 0.01, 0.6]], 0.12).hiss(0, 'band', { gain: 0.8, hz: 1700, to: 800, fall: 0.012, q: 0.8 }); let a = 0.03; for (let i = 0; i < 7; i++) { a += 0.018 + i * 0.009 * (0.6 + r()); t.hiss(a, 'band', { gain: 0.6 * 0.76 ** i, hz: 1300 + r() * 1200, fall: 0.006, q: 1.4 }); } }),
};
const chirp = (r: Rand, kind: number) => near([1.5, 1.7, 1.3, 1.6][kind], r, (t) => {
  const k = 0.93 + r() * 0.14; if (kind === 0) for (let i = 0; i < 4; i++) { const a = 0.05 + i * (0.25 + r() * 0.04); t.tone(a, { gain: 0.8, hz: 4000 * k, to: 3800 * k, fall: 0.03, rise: 0.012 }).tone(a + 0.11, { gain: 0.6, hz: 3050 * k, to: 2900 * k, fall: 0.034, rise: 0.012 }); }
  else if (kind === 1) { let a = 0.05; for (let i = 0; i < 11; i++) { const h = 2400 + r() * 1900; t.tone(a, { gain: 0.35 + r() * 0.5, hz: h, to: h * (0.75 + r() * 0.5), glide: 0.05, fall: 0.026, rise: 0.012 }); a += 0.07 + r() * 0.09; } }
  else if (kind === 2) for (let i = 0; i < 3; i++) { const a = 0.05 + i * 0.4 + r() * 0.05; t.tone(a, { gain: 0.8, hz: 620 * k, to: 520 * k, fall: 0.09, rise: 0.05, glide: 0.2 }).tone(a, { gain: 0.16, hz: 1240 * k, to: 1040 * k, fall: 0.08, rise: 0.05, glide: 0.2 }); }
  else for (let i = 0; i < 3; i++) { const a = 0.04 + i * 0.42 + r() * 0.06; t.hiss(a, 'band', { gain: 1, hz: 1500, to: 1100, fall: 0.07, rise: 0.03, q: 5 }).hiss(a, 'band', { gain: 0.7, hz: 780, to: 640, fall: 0.07, rise: 0.03, q: 5 }); }
}, 32000);
const bell = (t: Take, a: number, hz: number, g: number, fall = 0.22) => t.tone(a, { gain: g, hz, fall, rise: 0.004 }).tone(a, { gain: g * 0.32, hz: hz * 2.005, fall: fall * 0.55, rise: 0.003 }).tone(a, { gain: g * 0.12, hz: hz * 3.01, fall: fall * 0.25, rise: 0.002 });
const SMALL: Record<string, [number, (r: Rand) => Float32Array]> = {
  snap: [4, (r) => near(0.3, r, (t) => t.snap(0, 0.2, 1.4).snap(0.0014 + r() * 0.001, 0.3, -0.5).bang(0, 1, [['high', 6000, 1.3, 0.0022], ['band', 3400, 0.8, 0.004]]).clip(2.4).bang(0.002, 0.12, [['band', 2600, 1, 0.026, 0.4], ['low', 900, 0.5, 0.05]]))],
  whizz: [3, (r) => near(0.5, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 3000 + r() * 700, to: 900, fall: 0.09, glide: 0.12, rise: 0.05, q: 5 }).hiss(0, 'high', { gain: 0.12, hz: 3500, fall: 0.05, rise: 0.04 }))],
  burst: [3, (r) => near(1.1, r, (t) => t.snap(0, 0.4, 1.6).bang(0, 1, [['high', 5500, 1.2, 0.006], ['band', 2600, 1, 0.012], ['band', 900, 0.8, 0.024], ['low', 170, 0.7, 0.05]]).clip(3.4).slaps(0.02, 0.16, 5, 0.22, 700, 3200, 0.009).roll(0.02, 0.8, 0.2, 1500, 170))],
  whoosh: [3, (r) => near(0.75, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 380, to: 1250, glide: 0.1, fall: 0.1, rise: 0.17, q: 1.1 }).hiss(0.15, 'band', { gain: 0.8, hz: 1000, to: 260, glide: 0.12, fall: 0.11, rise: 0.05, q: 1 }).hiss(0, 'low', { gain: 0.6, hz: 240, fall: 0.12, rise: 0.17 }), 32000)],
  cough: [2, (r) => near(1.8, r, (t) => { let a = 0; for (let i = 0; i < 11; i++) { t.hiss(a, 'low', { gain: 0.8 * 0.86 ** i * (0.6 + r() * 0.8), hz: 700 - i * 40, to: 130, fall: 0.028 }).tone(a, { gain: 0.8 * 0.86 ** i, hz: 84 - i * 4, to: 40, fall: 0.03 }); a += 0.05 + i * 0.017 + r() * 0.03; } t.ring(0.3, 0.25, [[330, 0.1, 1], [820, 0.05, 0.6]], 0.1).hiss(0.5, 'band', { gain: 0.14, hz: 3000, to: 1500, fall: 0.35, rise: 0.3, q: 0.8 }); }, 32000)],
  gate: [1, (r) => near(0.9, r, (t) => { bell(t, 0, 880, 0.7); bell(t, 0.055, 1318.5, 0.5); }, 32000)],
  lap: [1, (r) => near(1.5, r, (t) => { [784, 988, 1174.7].forEach((h, i) => bell(t, i * 0.11, h, 0.55, 0.26)); }, 32000)],
  finish: [1, (r) => near(2.2, r, (t) => { [587.3, 784, 988, 1174.7, 1568].forEach((h, i) => bell(t, i * 0.12, h, 0.5, i > 3 ? 0.42 : 0.24)); }, 32000)],
  miss: [1, (r) => near(0.6, r, (t) => { bell(t, 0, 392, 0.6, 0.1); bell(t, 0.13, 311.1, 0.6, 0.12); }, 32000)],
  click: [3, (r) => near(0.09, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 2100, to: 900, fall: 0.006, q: 0.9 }).ring(0.001, 0.4, [[640, 0.012, 1], [1420, 0.008, 0.6]], 0.08).hiss(0.032, 'band', { gain: 0.4, hz: 1500, fall: 0.005, q: 1 }))],
  squelch: [2, (r) => near(0.3, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 1700, fall: 0.05, dur: 0.12, rise: 0.003, q: 0.8 }).ring(0.0, 0.3, [[900, 0.006, 1]]), 22050)],
};
/** Three deep "ho"s: a breath, then a buzz at the pitch of a big man's voice through the hollows of a round mouth. [hertz, how narrow, loudness] */
const laugh = (r: Rand) => near(1.7, r, (t) => {
  const { d, sr } = t, k = 0.93 + r() * 0.14; [0, 0.42, 0.84].forEach((a, i) => {
    t.hiss(a, 'band', { gain: 0.16, hz: 620, fall: 0.035, rise: 0.04, q: 1.2 }).hiss(a, 'band', { gain: 0.05, hz: 1500, fall: 0.03, rise: 0.04, q: 1 });
    const mouth = ([[430, 5, 1], [820, 7, 0.75], [2350, 9, 0.12]] as const).map(([hz, q, g]) => ({ f: new Filter('band', sr, hz * k, q), g })), body = new Filter('low', sr, 260), len = i === 2 ? 0.42 : 0.25, from = Math.round((a + 0.05) * sr), n = Math.round((len + 0.1) * sr); let p = 0;
    for (let j = 0; j < n && from + j < d.length; j++) { const u = j / sr; p = (p + (92 + 38 * Math.exp(-u / 0.13) - i * 5) * k * (1 + 0.012 * Math.sin(u * 34)) / sr) % 1; const buzz = 1 - 2 * p, e = Math.min(1, u / 0.035) * Math.min(1, (len + 0.1 - u) / 0.12); let v = body.run(buzz) * 0.14; for (const m of mouth) v += m.f.run(buzz) * m.g; d[from + j] += v * e * (1 - i * 0.06); }
  });
}, 32000);
const RANGES: Range[] = ['near', 'mid', 'far'], many = (key: string, n: number, sr: number, f: (r: Rand) => Float32Array): Job[] => Array.from({ length: n }, () => ({ key, make: (r) => ({ sr, ch: [f(r)] }) }));
/** Most wanted first, since they arrive in this order. */
export const SHOTS: Job[] = [
  ...Object.entries(SMALL).flatMap(([k, [n, f]]) => many(k, n, ['whoosh', 'cough', 'gate', 'lap', 'finish', 'miss'].includes(k) ? 32000 : k === 'squelch' ? 22050 : 44100, f)),
  ...RANGES.flatMap((at) => [...Object.entries(GUNS).flatMap(([k, g]) => many(`${k}/${at}`, at === 'near' ? 6 : 3, RATE[at], (r) => gun(g, at, r))), ...(['small', 'mid', 'big'] as const).flatMap((s) => many(`${s}/${at}`, at === 'near' ? 3 : 2, RATE[at], (r) => blast(s, at, r))), ...(['launcher', 'rockets'] as const).flatMap((k) => many(`${k}/${at}`, 2, RATE[at], (r) => rush(k, at, r)))]),
  ...many('hellfire', 1, 44100, (r) => rush('hellfire', 'near', r)), ...many('collapse/near', 2, 32000, (r) => collapse('near', r)), ...many('collapse/far', 1, 22050, (r) => collapse('far', r)),
  ...Object.entries(HITS).flatMap(([k, f]) => many(`hit/${k}`, 3, 44100, f)), ...[0, 1, 2, 3].flatMap((k) => many(`bird/${k}`, 2, 32000, (r) => chirp(r, k))), ...many('hohoho', 3, 32000, laugh),
];
