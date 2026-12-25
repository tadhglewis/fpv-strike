import type { Rand } from '../noise';
import { Take } from './dsp';
import type { Range } from './place';

// Every sound that happens once. Each is laid up from a few layers, several times over with different noise, and in up to three distances.
export interface Job { key: string; make: (r: Rand) => { sr: number; ch: Float32Array[] } }
const RATE: Record<Range, number> = { near: 44100, mid: 32000, far: 22050 };
type Modes = [number, number, number][];

/** A gun in numbers. `crack` ms and loudness of the shock; `bark` the bright burst; `body` the dull one; `push` the falling tone; `tail` air rolling away; `metal` the weapon itself; `works` seconds after which its action clanks. */
interface Gun { crack: [number, number]; bark: [number, number, number, number]; body: [number, number, number, number]; push: [number, number, number, number]; tail: [number, number, number]; metal?: Modes; metalGain?: number; works?: number[]; twin?: number; press: number }
const STEEL: Modes = [[1180, 0.02, 1], [2350, 0.014, 0.8], [3900, 0.009, 0.5]], BARREL: Modes = [[410, 0.07, 1], [930, 0.05, 0.7], [1720, 0.03, 0.45]];
// gain, hertz, down to, seconds
export const GUNS: Record<string, Gun> = {
  rifle: { crack: [0.35, 1.1], bark: [1.4, 5200, 1300, 0.011], body: [0.75, 1300, 300, 0.034], push: [0.5, 190, 85, 0.028], tail: [0.1, 900, 0.13], metal: STEEL, metalGain: 0.07, works: [0.034, 0.071], press: 2.2 },
  mg: { crack: [0.4, 0.8], bark: [0.75, 4000, 900, 0.014], body: [1, 1000, 230, 0.042], push: [0.8, 150, 66, 0.038], tail: [0.12, 750, 0.15], metal: STEEL, metalGain: 0.13, works: [0.022, 0.048], press: 2.6 },
  heavy: { crack: [0.7, 1], bark: [0.8, 3300, 650, 0.02], body: [1.1, 760, 160, 0.065], push: [1.2, 120, 46, 0.062], tail: [0.17, 560, 0.24], metal: BARREL, metalGain: 0.1, works: [0.05], press: 2.8 },
  autocannon: { crack: [0.8, 1.2], bark: [1.4, 3800, 800, 0.018], body: [1, 900, 190, 0.055], push: [1.1, 140, 52, 0.055], tail: [0.16, 650, 0.22], metal: BARREL, metalGain: 0.24, works: [0.04], press: 2.6 },
  flak: { crack: [0.7, 1.1], bark: [1, 4400, 1100, 0.013], body: [0.9, 1100, 260, 0.04], push: [0.85, 165, 68, 0.04], tail: [0.15, 800, 0.18], metal: [[620, 0.05, 1], [1490, 0.035, 0.8], [2700, 0.02, 0.5]], metalGain: 0.26, works: [0.03], twin: 0.019, press: 2.6 },
  chopper: { crack: [0.6, 1], bark: [0.95, 3500, 850, 0.016], body: [0.9, 850, 210, 0.045], push: [0.95, 135, 55, 0.045], tail: [0.15, 620, 0.2], metal: BARREL, metalGain: 0.12, press: 2.7 },
  tank: { crack: [1.6, 1.4], bark: [1.1, 4200, 380, 0.045], body: [1.3, 620, 95, 0.17], push: [1.9, 78, 27, 0.21], tail: [0.34, 330, 0.62], metal: [[260, 0.12, 1], [590, 0.08, 0.6]], metalGain: 0.06, works: [0.42], press: 3 },
  howitzer: { crack: [2, 0.8], bark: [0.75, 2600, 260, 0.06], body: [1.3, 430, 75, 0.24], push: [2.2, 62, 23, 0.3], tail: [0.42, 240, 0.85], metal: [[210, 0.16, 1], [480, 0.1, 0.5]], metalGain: 0.05, works: [0.55], press: 3 },
};
function gun(g: Gun, at: Range, r: Rand) {
  const f = at !== 'near', far = at === 'far', big = g.push[3] / 0.05, k = far ? 0.16 : f ? 0.5 : 1, j = () => 0.93 + r() * 0.14, sr = big > 3 && !f ? 32000 : RATE[at], t = new Take(far ? 0.55 + g.tail[2] * 3.2 : 0.3 + g.tail[2] * 3.4, sr, r), rise = far ? 0.007 + big * 0.0016 : f ? 0.002 : 0.0004, wide = far ? 2.1 : f ? 1.35 : 1;
  for (const [t0, v] of g.twin ? [[0, 1], [g.twin * j(), 0.86]] : [[0, 1]]) {
    if (!far) t.snap(t0, g.crack[0], g.crack[1] * v * (f ? 0.35 : 1));
    // The ground throws the blast back a moment later
    if (!f) t.snap(t0 + 0.0038 * j(), g.crack[0] * 1.3, -g.crack[1] * v * 0.35);
    if (!far) t.hiss(t0, 'low', { gain: g.bark[0] * v * (f ? 0.5 : 1) * j(), hz: g.bark[1] * k * j(), to: g.bark[2] * k, fall: g.bark[3] * wide, rise });
    t.hiss(t0, 'low', { gain: g.body[0] * v * j(), hz: g.body[1] * (far ? 0.42 : f ? 0.85 : 1.3) * j(), to: g.body[2] * (far ? 0.7 : f ? 1.2 : 1.9), fall: g.body[3] * wide, rise });
    t.tone(t0 + 0.0006, { gain: g.push[0] * v * (far ? 0.42 : 0.36) * j(), hz: g.push[1] * j(), to: g.push[2], fall: g.push[3] * wide, glide: g.push[3] * 0.6, rise: rise + 0.001 });
  }
  t.press(far ? 1.3 : f ? 1.8 : g.press);
  t.hiss(0.012, 'low', { gain: g.tail[0] * (far ? 1.7 : f ? 1.4 : 1), hz: g.tail[1] * (far ? 0.45 : 1) * j(), to: g.tail[1] * 0.4, fall: g.tail[2] * (far ? 0.8 : 1), glide: g.tail[2], rise: 0.02 });
  // Sound from far away comes by more than one road
  if (f) for (let i = 0; i < 2; i++) t.hiss(0.05 + r() * (0.07 + g.tail[2] * 0.4), 'low', { gain: g.body[0] * (0.1 + r() * 0.14), hz: g.body[1] * (far ? 0.3 : 0.55), to: g.body[2] * 0.6, fall: g.body[3] * 1.6, rise: 0.012 });
  if (!f && g.metal) { t.ring(0.0012, g.metalGain!, g.metal); for (const w of g.works ?? []) { const a = w * j(); t.ring(a, g.metalGain! * 0.75, STEEL, 0.12).hiss(a, 'band', { gain: g.metalGain! * 0.9, hz: 2600 * j(), fall: 0.006, q: 1.2 }); } }
  return t.done();
}
/** Things that leave a tube with a rush instead of a bang */
function rush(kind: 'launcher' | 'rockets' | 'hellfire', at: Range, r: Rand) {
  const far = at === 'far', f = at !== 'near', k = far ? 0.3 : f ? 0.6 : 1, j = () => 0.92 + r() * 0.16, t = new Take(kind === 'launcher' ? 1.5 : 2, RATE[at], r);
  if (kind === 'launcher') { if (!f) t.snap(0, 0.7, 0.9); t.hiss(0, 'low', { gain: 1.2, hz: 3600 * k, to: 260, fall: 0.05, rise: far ? 0.01 : 0.001 }).tone(0, { gain: 0.9, hz: 105, to: 42, fall: 0.07 }).press(2).hiss(0.05, 'band', { gain: 0.75, hz: 1500 * k * j(), to: 420 * k, fall: 0.26, glide: 0.5, rise: 0.05, q: 0.9 }).hiss(0.03, 'high', { gain: f ? 0.03 : 0.13, hz: 3200, fall: 0.16, rise: 0.02 }); }
  else if (kind === 'rockets') { t.hiss(0, 'low', { gain: 0.9, hz: 1700 * k, to: 220, fall: 0.07, rise: 0.004 }).tone(0, { gain: 0.6, hz: 82, to: 40, fall: 0.12 }).press(1.7).hiss(0.02, 'band', { gain: 1.3, hz: 950 * k * j(), to: 300 * k, fall: 0.42, glide: 0.6, rise: 0.1, q: 2.6 }).hiss(0.02, 'band', { gain: 0.9, hz: 1750 * k * j(), to: 520 * k, fall: 0.33, glide: 0.5, rise: 0.08, q: 3.4 }).hiss(0.04, 'low', { gain: 0.5, hz: 420 * k, to: 120, fall: 0.5, rise: 0.08 }); if (!f) t.hiss(0.02, 'high', { gain: 0.12, hz: 3000, fall: 0.25, rise: 0.05 }); }
  else t.ring(0, 0.22, [[190, 0.05, 1], [430, 0.03, 0.6]]).hiss(0.08, 'low', { gain: 0.8, hz: 1300, to: 260, fall: 0.5, glide: 0.8, rise: 0.09 }).hiss(0.08, 'band', { gain: 0.45, hz: 620, to: 210, fall: 0.6, rise: 0.12, q: 1.6 }).tone(0.08, { gain: 0.35, hz: 64, to: 38, fall: 0.4, rise: 0.06 });
  return t.done();
}
/** Sharp front, body, a low push, dirt coming down, then a rumble that takes its time */
function blast(size: 'small' | 'mid' | 'big', at: Range, r: Rand) {
  const s = { small: 0, mid: 1, big: 2 }[size], far = at === 'far', f = at !== 'near', k = far ? 0.14 : f ? 0.45 : 1, w = far ? 1.7 : f ? 1.25 : 1, j = () => 0.92 + r() * 0.16, long = [1.7, 2.8, 4.2][s] * (far ? 1.15 : 1), t = new Take(long, f ? RATE[at] : 32000, r), rise = far ? 0.012 + s * 0.006 : f ? 0.004 : 0.0006;
  if (!f) t.snap(0, [0.8, 1.8, 3.4][s], 1.5).snap(0.005 * j(), [1, 2.2, 4][s], -0.5); else if (!far) t.snap(0, 2.2 + s, 0.4);
  if (!far) t.hiss(0, 'low', { gain: 1.1 * (f ? 0.6 : 1), hz: 5600 * k * j(), to: 480 * k, fall: [0.03, 0.05, 0.08][s] * w, rise });
  t.hiss(0, 'low', { gain: 1.25, hz: [1300, 1050, 850][s] * (far ? 0.32 : f ? 0.65 : 1) * j(), to: [260, 190, 140][s] * (far ? 0.55 : f ? 0.75 : 1), fall: [0.1, 0.19, 0.34][s] * w, rise });
  t.tone(0.001, { gain: [0.4, 0.55, 0.72][s], hz: [92, 68, 52][s] * j(), to: [36, 27, 21][s], fall: [0.12, 0.24, 0.42][s] * w, glide: [0.06, 0.11, 0.2][s], rise: rise + 0.002 });
  t.press(far ? 1.3 : f ? 2 : 3.2);
  t.hiss(0.05, 'low', { gain: [0.2, 0.3, 0.4][s] * (far ? 1.5 : 1.15), hz: [620, 500, 420][s] * (far ? 0.5 : 1), to: 100, fall: long * 0.24, glide: long * 0.3, rise: 0.05 + s * 0.05 });
  for (let i = 0; i < 2 + s * 2; i++) t.hiss(0.12 + r() * long * 0.4, 'low', { gain: 0.05 + r() * 0.1, hz: 380 * (far ? 0.5 : 1), to: 90, fall: 0.12 + r() * 0.2, rise: 0.04 });
  if (!f) t.bits(0.22, long * 0.86, [26, 60, 120][s], 0.16, 350, 3200, 0.009).hiss(0.25, 'band', { gain: 0.05, hz: 2300, to: 1300, fall: long * 0.2, rise: 0.2, q: 0.7 }); else if (!far) t.bits(0.3, long * 0.8, [8, 18, 34][s], 0.05, 280, 1300, 0.012);
  return t.done();
}
function collapse(at: Range, r: Rand) {
  const far = at !== 'near', t = new Take(4.6, far ? 22050 : 32000, r), k = far ? 0.4 : 1;
  t.hiss(0, 'low', { gain: 0.5, hz: 380 * k, to: 110, fall: 0.9, glide: 1.2, rise: 0.35 }).tone(0.1, { gain: 0.4, hz: 46, to: 27, fall: 0.8, rise: 0.25 });
  for (let i = 0; i < 9; i++) { const a = 0.12 + (i + r()) * 0.21, g = 0.35 + r() * 0.65; t.hiss(a, 'low', { gain: g, hz: (700 + r() * 1100) * k, to: 260 * k + 40, fall: 0.05 + r() * 0.09, rise: 0.003 }).tone(a, { gain: g * 0.35, hz: 70 + r() * 45, to: 32, fall: 0.09 + r() * 0.08 }); }
  t.press(1.6); if (!far) t.bits(0.1, 4.1, 230, 0.32, 240, 3400, 0.011).bits(0.3, 3, 9, 0.35, 420, 1500, 0.06, 9); t.hiss(0.6, 'band', { gain: 0.12, hz: 1700 * k, to: 700 * k, fall: 0.9, rise: 0.6, q: 0.6 }); return t.done();
}

const near = (seconds: number, r: Rand, f: (t: Take) => void, sr = 44100) => { const t = new Take(seconds, sr, r); f(t); return t.done(); };
/** Hits and knocks by what was struck */
export const HITS: Record<string, (r: Rand) => Float32Array> = {
  dirt: (r) => near(0.4, r, (t) => t.hiss(0, 'low', { gain: 1, hz: 1500 + r() * 500, to: 240, fall: 0.018 }).tone(0, { gain: 0.3, hz: 150, to: 72, fall: 0.02 }).bits(0.02, 0.32, 12, 0.18, 900, 4200, 0.005)),
  mud: (r) => near(0.4, r, (t) => t.hiss(0, 'low', { gain: 1, hz: 760, to: 280, fall: 0.03, rise: 0.003 }).tone(0.004, { gain: 0.4, hz: 130, to: 260, glide: 0.05, fall: 0.03, rise: 0.008 }).bits(0.05, 0.36, 9, 0.22, 320, 1300, 0.012, 3)),
  water: (r) => near(0.7, r, (t) => { t.hiss(0, 'band', { gain: 0.9, hz: 1100, to: 2600, fall: 0.05, rise: 0.004, q: 0.7 }).tone(0, { gain: 0.6, hz: 110, to: 60, fall: 0.03 }); for (let i = 0; i < 9; i++) { const h = 500 + r() * 1300; t.tone(0.05 + r() * 0.5, { gain: 0.1 + r() * 0.16, hz: h, to: h * 1.7, glide: 0.03, fall: 0.018, rise: 0.003 }); } }),
  metal: (r) => near(0.45, r, (t) => t.hiss(0, 'band', { gain: 0.9, hz: 3000, to: 1400, fall: 0.008, q: 0.8 }).ring(0, 0.5, [[720, 0.05, 0.8], [1630, 0.06, 1], [2540, 0.045, 0.7], [3870, 0.025, 0.35]], 0.14).tone(0, { gain: 0.4, hz: 210, to: 140, fall: 0.02 })),
  zing: (r) => near(0.6, r, (t) => { const h = 1700 + r() * 1500; t.hiss(0, 'band', { gain: 0.8, hz: 3200, fall: 0.007, q: 0.8 }).ring(0, 0.3, [[1900, 0.05, 1], [3100, 0.03, 0.5]], 0.12).tone(0.01, { gain: 0.26, hz: h, to: h * 0.42, glide: 0.24, fall: 0.11, rise: 0.012 }).hiss(0.01, 'band', { gain: 0.3, hz: h, to: h * 0.45, glide: 0.24, fall: 0.1, rise: 0.012, q: 7 }); }),
  wall: (r) => near(0.5, r, (t) => t.hiss(0, 'low', { gain: 1, hz: 3200, to: 420, fall: 0.012 }).tone(0, { gain: 0.3, hz: 190, to: 105, fall: 0.022 }).bits(0.02, 0.42, 20, 0.22, 900, 3600, 0.006)),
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
  snap: [4, (r) => near(0.22, r, (t) => t.snap(0, 0.28, 1).snap(0.0021, 0.4, -0.4).hiss(0, 'high', { gain: 0.8, hz: 2400, fall: 0.006 }).hiss(0.001, 'band', { gain: 0.5, hz: 3400, to: 1200, fall: 0.022, q: 0.8 }).hiss(0.004, 'low', { gain: 0.16, hz: 900, fall: 0.05 }))],
  whizz: [3, (r) => near(0.5, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 3000 + r() * 700, to: 900, fall: 0.09, glide: 0.12, rise: 0.05, q: 5 }).hiss(0, 'high', { gain: 0.12, hz: 3500, fall: 0.05, rise: 0.04 }))],
  burst: [3, (r) => near(1.1, r, (t) => t.snap(0, 0.7, 1.2).hiss(0, 'low', { gain: 1.1, hz: 3300, to: 330, fall: 0.032 }).tone(0, { gain: 0.32, hz: 125, to: 58, fall: 0.055 }).press(2.4).hiss(0.02, 'low', { gain: 0.2, hz: 620, to: 150, fall: 0.2, rise: 0.02 }).bits(0.05, 0.5, 8, 0.07, 2200, 5200, 0.008, 6))],
  whoosh: [3, (r) => near(0.75, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 380, to: 1250, glide: 0.1, fall: 0.1, rise: 0.17, q: 1.1 }).hiss(0.15, 'band', { gain: 0.8, hz: 1000, to: 260, glide: 0.12, fall: 0.11, rise: 0.05, q: 1 }).hiss(0, 'low', { gain: 0.6, hz: 240, fall: 0.12, rise: 0.17 }), 32000)],
  cough: [2, (r) => near(1.8, r, (t) => { let a = 0; for (let i = 0; i < 11; i++) { t.hiss(a, 'low', { gain: 0.8 * 0.86 ** i * (0.6 + r() * 0.8), hz: 700 - i * 40, to: 130, fall: 0.028 }).tone(a, { gain: 0.8 * 0.86 ** i, hz: 84 - i * 4, to: 40, fall: 0.03 }); a += 0.05 + i * 0.017 + r() * 0.03; } t.ring(0.3, 0.25, [[330, 0.1, 1], [820, 0.05, 0.6]], 0.1).hiss(0.5, 'band', { gain: 0.14, hz: 3000, to: 1500, fall: 0.35, rise: 0.3, q: 0.8 }); }, 32000)],
  gate: [1, (r) => near(0.9, r, (t) => { bell(t, 0, 880, 0.7); bell(t, 0.055, 1318.5, 0.5); }, 32000)],
  lap: [1, (r) => near(1.5, r, (t) => { [784, 988, 1174.7].forEach((h, i) => bell(t, i * 0.11, h, 0.55, 0.26)); }, 32000)],
  finish: [1, (r) => near(2.2, r, (t) => { [587.3, 784, 988, 1174.7, 1568].forEach((h, i) => bell(t, i * 0.12, h, 0.5, i > 3 ? 0.42 : 0.24)); }, 32000)],
  miss: [1, (r) => near(0.6, r, (t) => { bell(t, 0, 392, 0.6, 0.1); bell(t, 0.13, 311.1, 0.6, 0.12); }, 32000)],
  click: [3, (r) => near(0.09, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 2100, to: 900, fall: 0.006, q: 0.9 }).ring(0.001, 0.4, [[640, 0.012, 1], [1420, 0.008, 0.6]], 0.08).hiss(0.032, 'band', { gain: 0.4, hz: 1500, fall: 0.005, q: 1 }))],
  squelch: [2, (r) => near(0.3, r, (t) => t.hiss(0, 'band', { gain: 1, hz: 1700, fall: 0.05, dur: 0.12, rise: 0.003, q: 0.8 }).ring(0.0, 0.3, [[900, 0.006, 1]]), 22050)],
};
const RANGES: Range[] = ['near', 'mid', 'far'], many = (key: string, n: number, sr: number, f: (r: Rand) => Float32Array): Job[] => Array.from({ length: n }, () => ({ key, make: (r) => ({ sr, ch: [f(r)] }) }));
/** Most wanted first, since they arrive in this order. */
export const SHOTS: Job[] = [
  ...Object.entries(SMALL).flatMap(([k, [n, f]]) => many(k, n, ['whoosh', 'cough', 'gate', 'lap', 'finish', 'miss'].includes(k) ? 32000 : k === 'squelch' ? 22050 : 44100, f)),
  ...RANGES.flatMap((at) => [...Object.entries(GUNS).flatMap(([k, g]) => many(`${k}/${at}`, at === 'near' ? 4 : 2, at === 'near' && g.push[3] > 0.15 ? 32000 : RATE[at], (r) => gun(g, at, r))), ...(['small', 'mid', 'big'] as const).flatMap((s) => many(`${s}/${at}`, at === 'near' ? 3 : 2, at === 'near' ? 32000 : RATE[at], (r) => blast(s, at, r))), ...(['launcher', 'rockets'] as const).flatMap((k) => many(`${k}/${at}`, 2, RATE[at], (r) => rush(k, at, r)))]),
  ...many('hellfire', 1, 44100, (r) => rush('hellfire', 'near', r)), ...many('collapse/near', 2, 32000, (r) => collapse('near', r)), ...many('collapse/far', 1, 22050, (r) => collapse('far', r)),
  ...Object.entries(HITS).flatMap(([k, f]) => many(`hit/${k}`, 3, 44100, f)), ...[0, 1, 2, 3].flatMap((k) => many(`bird/${k}`, 2, 32000, (r) => chirp(r, k))),
];
