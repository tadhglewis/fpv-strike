import type { Rand } from '../noise';
import { convolve, Filter, finish, Loop, Take } from './dsp';
import type { Place } from './place';
import type { Job } from './shots';

// Sounds that keep going: engines, tracks, rotors, fire, air, the background of a place, and the echo of each place.
const TAU = Math.PI * 2;
/** A diesel: `fires` strokes a second, `pipes` where the exhaust sings, `knock` how hard the injectors rattle, `uneven` how rough it runs */
function diesel(l: Loop, o: { fires: number; per: number; pipes: [number, number][]; knock: number; uneven: number; deep: number }) {
  const n = Math.round(o.fires * l.seconds / o.per) * o.per, cyl = Array.from({ length: o.per }, () => 1 + (l.r() - 0.5) * o.uneven), at = Array.from({ length: n }, (_, i) => ({ at: (i + (l.r() - 0.5) * 0.05 * o.uneven) / n, g: cyl[i % o.per] * (0.9 + l.r() * 0.2) }));
  const push = l.pushes(at.map((s) => ({ at: (s.at + 1) % 1, gain: s.g, fall: 0.55 * l.seconds / n }))), puff = l.knocks(at.map((s) => ({ at: (s.at + 1) % 1, gain: s.g, fall: 0.007 })));
  l.add(push, 'low', o.deep, 1); for (const [hz, g] of o.pipes) { l.add(push, 'band', hz, g * 0.9, 3); l.add(puff, 'band', hz * 1.6, g * 0.9, 1.4); }
  l.add(l.knocks(at.map((s) => ({ at: (s.at + 1.004) % 1, gain: s.g * (0.7 + l.r() * 0.6), fall: 0.0022 }))), 'band', 2300, o.knock, 1.1); return l;
}
const LOOPS: Record<string, [seconds: number, sr: number, f: (l: Loop) => void]> = {
  // All engines are recorded, so to say, at a fast idle; the game plays them quicker as they rev.
  truck: [2, 22050, (l) => diesel(l, { fires: 42, per: 6, pipes: [[105, 0.8], [260, 0.45], [520, 0.2]], knock: 0.32, uneven: 0.35, deep: 150 }).hiss('band', 900, 0.03, 0.6)],
  tank: [2, 22050, (l) => diesel(l, { fires: 66, per: 12, pipes: [[72, 1], [170, 0.6], [390, 0.28]], knock: 0.2, uneven: 0.5, deep: 120 }).hiss('band', 1500, 0.05, 1.2).tone(1480, 0.02).tone(1493, 0.018)],
  apc: [2, 22050, (l) => diesel(l, { fires: 54, per: 6, pipes: [[118, 0.9], [310, 0.5], [640, 0.22]], knock: 0.28, uneven: 0.4, deep: 170 }).tone(1130, 0.016)],
  carrier: [2, 22050, (l) => diesel(l, { fires: 60, per: 8, pipes: [[132, 0.85], [350, 0.5], [760, 0.2]], knock: 0.22, uneven: 0.25, deep: 190 }).hiss('band', 1900, 0.035, 1)],
  car: [2, 22050, (l) => diesel(l, { fires: 34, per: 4, pipes: [[150, 0.7], [420, 0.5]], knock: 0.06, uneven: 0.12, deep: 210 }).hiss('band', 1200, 0.04, 0.7)],
  /** Links over the sprocket, with the odd squeal */
  tracks: [2.4, 32000, (l) => { const n = 34, at = Array.from({ length: n }, (_, i) => ({ at: (i + 0.2 * l.r()) / n, gain: 0.6 + 0.4 * l.r(), fall: 0.006 })); l.add(l.knocks(at), 'band', 820, 1, 1.6).add(l.knocks(at.map((a) => ({ ...a, at: (a.at + 0.011) % 1, fall: 0.012 }))), 'band', 2100, 0.55, 3).add(l.knocks(at.map((a) => ({ ...a, fall: 0.02 }))), 'low', 190, 0.9); l.hiss('band', 2650, 0.5, 14, (u) => Math.max(0, Math.sin(u * TAU * 2)) ** 6 * 0.7).hiss('low', 420, 0.12); }],
  /** Five blades slapping: a push and a rush of air for each */
  blades: [1.86, 22050, (l) => { const n = 30, at = Array.from({ length: n }, (_, i) => ({ at: i / n, gain: 1 - 0.12 * (i % 5 === 0 ? 1 : 0), fall: 0.02 })); l.add(l.pushes(at.map((a) => ({ ...a, fall: 0.03 }))), 'low', 150, 1.1).add(l.knocks(at), 'low', 520, 0.9).add(l.knocks(at.map((a) => ({ ...a, fall: 0.03 }))), 'band', 1100, 0.22, 0.8); }],
  turbine: [2, 32000, (l) => { l.hiss('band', 2300, 0.4, 2.2).hiss('band', 620, 0.5, 1.1).tone(1760, 0.05).tone(2215, 0.035).tone(104, 0.16).tone(208, 0.09).tone(312, 0.05); }],
  /** Pusher propeller heard from the outside */
  turboprop: [2, 22050, (l) => { l.tone(106, 0.5).tone(212, 0.24).tone(318, 0.12).tone(107, 0.3).tone(424, 0.05).hiss('low', 700, 0.22).hiss('band', 1300, 0.08, 1.4); }],
  /** Two fan engines, howling a little */
  jet: [3, 32000, (l) => { l.hiss('low', 380, 1).hiss('band', 1500, 0.4, 0.8).hiss('band', 3400, 0.1, 1.4).tone(690, 0.09).tone(697, 0.07).tone(1385, 0.04); }],
  /** The Warthog's gun: 66 rounds a second, too fast to tell apart, so what is left is one long tearing growl */
  strafe: [2, 32000, (l) => { const n = 132, at = Array.from({ length: n }, (_, i) => ({ at: (i + (l.r() - 0.5) * 0.16) / n, gain: 0.75 + 0.5 * l.r(), fall: 0.0045 })); l.add(l.pushes(at.map((a) => ({ ...a, at: (a.at + 1) % 1, fall: 0.011 }))), 'low', 150, 1).add(l.knocks(at.map((a) => ({ ...a, at: (a.at + 1) % 1 }))), 'band', 480, 1.25, 0.7).add(l.knocks(at.map((a) => ({ ...a, at: (a.at + 1) % 1, fall: 0.0028 }))), 'band', 1700, 0.8, 0.6).hiss('band', 900, 0.22, 0.6); }],
  fire: [3.4, 32000, (l) => { const at = Array.from({ length: 74 }, () => ({ at: l.r(), gain: l.r() ** 2.4, fall: 0.0015 + l.r() * 0.005 })); l.add(l.knocks(at), 'band', 2200, 1.4, 0.8).add(l.knocks(at.filter((_, i) => i % 5 === 0).map((a) => ({ ...a, fall: 0.02 }))), 'low', 700, 0.9).hiss('low', 210, 0.6, 0.7, (u) => 0.7 + 0.3 * Math.sin(u * TAU * 3) * Math.sin(u * TAU * 5)).hiss('band', 900, 0.07, 0.6); }],
  /** Shell or bomb on its way down, and a rocket motor */
  fall: [1.6, 32000, (l) => { l.hiss('band', 1150, 1, 5).hiss('band', 620, 0.6, 2).hiss('high', 3200, 0.05); }], motor: [1.6, 32000, (l) => { l.hiss('low', 900, 1).hiss('band', 1500, 0.4, 1.2).hiss('low', 160, 0.9); }],
  /** Air over the airframe */
  wind: [5, 22050, (l) => { const s = (a: number, b: number) => (u: number) => 0.72 + 0.18 * Math.sin(u * TAU * a) + 0.1 * Math.sin(u * TAU * b + 1); l.hiss('low', 300, 1, 0.7, s(3, 7)).hiss('band', 750, 0.3, 0.6, s(2, 5)).hiss('high', 2600, 0.035, 0.7, s(4, 9)); }],
  /** Blades chopping through their own wash: uneven thuds with a flutter on top */
  rattle: [2.2, 22050, (l) => { const at: { at: number; gain: number; fall: number }[] = []; for (let u = 0; u < 0.985; u += (0.026 + l.r() * 0.03) / 2.2) at.push({ at: u, gain: 0.35 + l.r() * 0.65, fall: 0.012 + l.r() * 0.012 }); l.add(l.knocks(at), 'low', 420, 1).add(l.knocks(at), 'band', 1150, 0.45, 1).hiss('low', 240, 0.25); }],
  /** Broadband rush of four props pushing air */
  prop: [3, 32000, (l) => { l.hiss('band', 900, 0.8, 0.6).hiss('band', 2100, 0.3, 0.8).hiss('low', 260, 0.5); }],
  static: [3, 22050, (l) => { l.hiss('band', 2500, 1, 0.6).hiss('band', 1100, 0.4, 0.8); }],
};
/** Backgrounds have two channels that share nothing, which is what makes them wide. */
const BEDS: Record<string, [seconds: number, sr: number, f: (l: Loop) => void]> = {
  'bed/wind': [11, 16000, (l) => { const w = (a: number, b: number, p: number) => (u: number) => 0.6 + 0.26 * Math.sin(u * TAU * a + p) + 0.14 * Math.sin(u * TAU * b + p * 2); l.hiss('low', 260, 1, 0.7, w(2, 5, 1)).hiss('band', 620, 0.3, 0.8, w(3, 4, 2)).hiss('band', 1500, 0.05, 0.7, w(3, 7, 4)); }],
  'bed/leaves': [9, 32000, (l) => { l.hiss('band', 3300, 0.8, 0.6, (u) => (0.5 + 0.3 * Math.sin(u * TAU * 2 + 1) + 0.2 * Math.sin(u * TAU * 5)) ** 1.6); l.add(l.knocks(Array.from({ length: 420 }, () => ({ at: l.r(), gain: l.r() ** 2, fall: 0.003 + l.r() * 0.004 }))), 'band', 3600, 0.35, 0.8); }],
  'bed/insects': [7, 32000, (l) => { for (let k = 0; k < 4; k++) { const hz = 3300 + k * 330 + l.r() * 200, rate = Math.round(7 * (1.1 + k * 0.45)), g = 0.3 + l.r() * 0.7, ph = l.r(); l.tone(hz, g * 0.4, (u) => { const x = (u * rate + ph) % 1; return x < 0.42 ? Math.sin(x / 0.42 * Math.PI) ** 0.7 * (0.5 + 0.5 * Math.sin(x / 0.42 * Math.PI * 8 - 1.57)) : 0; }); } l.hiss('band', 4200, 0.05, 2); }],
  'bed/city': [11, 16000, (l) => { l.hiss('low', 170, 1, 0.7, (u) => 0.75 + 0.25 * Math.sin(u * TAU * 2)).hiss('band', 430, 0.24, 0.7, (u) => 0.7 + 0.3 * Math.sin(u * TAU * 3 + 2)).tone(98, 0.03).tone(147, 0.018).hiss('band', 1100, 0.035, 0.7); }],
};
/** Echo of a place: single returns off things with edges [seconds, loudness, hertz], then a wash that dies away */
interface Room { taps: [number, number, number][]; wash: [loud: number, seconds: number, from: number, hz: number, to: number]; long: number; flutter?: number }
export const ROOMS: Record<Place, Room> = {
  // Open ground: next to nothing for a while, then treelines and slopes far off
  field: { taps: [[0.34, 0.35, 900], [0.62, 0.42, 700], [1.02, 0.3, 520], [1.5, 0.18, 400]], wash: [0.2, 0.62, 0.03, 1700, 260], long: 2.8 },
  village: { taps: [[0.055, 0.6, 2600], [0.098, 0.5, 2200], [0.17, 0.42, 1800], [0.29, 0.3, 1300], [0.55, 0.18, 800]], wash: [0.3, 0.42, 0.04, 2000, 420], long: 1.8 },
  // Long tin halls: hard, quick, a little metallic
  yard: { taps: [[0.038, 0.8, 4200], [0.081, 0.7, 3800], [0.127, 0.6, 3300], [0.21, 0.45, 2700], [0.36, 0.3, 1900]], wash: [0.42, 0.6, 0.02, 3200, 600], long: 2.3, flutter: 0.043 },
  // Streets between towers: returns pile up and take seconds to climb out
  city: { taps: [[0.07, 0.8, 3600], [0.13, 0.75, 3000], [0.22, 0.7, 2600], [0.36, 0.6, 2100], [0.56, 0.5, 1600], [0.85, 0.36, 1100], [1.25, 0.24, 800]], wash: [0.5, 1.05, 0.05, 2600, 340], long: 4 },
};
function room(o: Room, r: Rand, sr: number, side: number) {
  const n = Math.round(o.long * sr), d = new Float32Array(n), [g, T, from, hz, to] = o.wash, f = new Filter('low', sr, hz), lump = Math.round(sr * 0.055); let was = 1, now = 1; for (let i = Math.round(from * sr); i < n; i++) { const t = i / sr - from; if (!(i & 63)) f.tune(to + (hz - to) * Math.exp(-t / T)); if (!(i % lump)) { was = now; now = 0.25 + 1.5 * r() ** 1.5; } const u = (i % lump) / lump; d[i] += f.run(r() * 2 - 1) * g * (was + (now - was) * u) * Math.exp(-t / T) * Math.min(1, t / 0.03); }
  for (const [t, a, h] of o.taps) { const q = new Filter('low', sr, h), at = Math.round((t * (0.94 + r() * 0.12) + side * 0.004 * (r() - 0.5)) * sr), m = Math.round(0.03 * sr); for (let i = 0; i < m && at + i < n; i++) d[at + i] += q.run(i === 0 ? 14 * a : (r() * 2 - 1) * a * Math.exp(-i / m * 5) * 0.8) * (0.7 + 0.3 * r()); }
  if (o.flutter) for (let k = 1; k < 14; k++) { const at = Math.round((0.02 + o.flutter * k * (0.8 + 0.4 * r())) * sr); if (at < n) d[at] += 1.6 * 0.74 ** k * (k & 1 ? 1 : -1); } return d;
}
/** A shot's echo, worked out here once instead of by a live reverb, which cost ten times all the voices together. Left and right hear different walls. */
function tail(p: Place, heavy: boolean, r: Rand) {
  const sr = 22050, x = new Take(heavy ? 0.5 : 0.16, sr, r); if (heavy) x.bang(0, 1, [['band', 2200, 0.8, 0.02], ['low', 700, 0.8, 0.05], ['low', 170, 0.7, 0.09]]); else x.bang(0, 1, [['high', 3500, 0.7, 0.005], ['band', 1800, 1, 0.009], ['band', 700, 0.5, 0.022]]);
  const ch = [0, 1].map((s) => convolve(x.d, room(ROOMS[p], r, sr, s))); let m = 0, n = ch[0].length; for (const c of ch) for (const v of c) m = Math.max(m, Math.abs(v)); while (n > 64 && ch.every((c) => Math.abs(c[n - 1]) < m * 0.004)) n--; return { sr, ch: ch.map((c) => finish(c.slice(0, n), sr, 0.8, true)) };
}
export const LOOPED: Job[] = [
  ...Object.entries(LOOPS).map(([key, [s, sr, f]]): Job => ({ key, make: (r) => { const l = new Loop(s, sr, r); f(l); return { sr, ch: [l.done()] }; } })),
  ...(Object.keys(ROOMS) as Place[]).flatMap((p) => ['light', 'heavy', 'light', 'heavy'].map((w): Job => ({ key: `tail/${p}/${w}`, make: (r) => tail(p, w === 'heavy', r) }))),
  ...Object.entries(BEDS).map(([key, [s, sr, f]]): Job => ({ key, make: (r) => ({ sr, ch: [0, 1].map(() => { const l = new Loop(s, sr, r); f(l); return l.done(); }) }) })),
];
