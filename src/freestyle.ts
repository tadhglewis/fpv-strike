// Freestyle scoring: works out what trick was just flown from attitude, speed and surroundings, and chains tricks into combos. Knows nothing of the game or the screen.
import type { Vec3 } from './physics';

/** One moment of flight. R is the body-to-world matrix by rows, w the turn rates about the body's right, up and back axes in rad/s. */
export interface Sample { p: ArrayLike<number>; v: ArrayLike<number>; R: ArrayLike<number>; w: ArrayLike<number>; /** Height above the ground */ agl: number; /** Metres to the nearest solid thing, and what it is */ near: number; what: string; /** Touching something this moment */ touch: boolean }
export interface Trick { name: string; pts: number; /** What it is for the repeat rule, when the name carries a number */ kind: string }
const DEG = 180 / Math.PI, turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Upside down at some point between leaving level and coming back to it. Everything is judged on that stretch. */
interface Over { roll: number; pitch: number; low: number; t: number; y0: number; lo: number; hi: number; dir: Vec3; back: number; hung: number; head: number }

export class Tricks {
  private over: Over | null = null; private prev: { kind: string; sign: number; n: number; t: number } | null = null; private t = 0; private spin = 0; private spinT = 0; private dive: { y: number; t: number } | null = null; private skim: Record<'side' | 'ground', { m: number; gap: number; what: string; min: number }> = { side: { m: 0, gap: 0, what: '', min: 9 }, ground: { m: 0, gap: 0, what: '', min: 9 } }; private course = 0; private quiet = 0;
  /** In the middle of something, so a combo should wait for it. */
  get busy() { return !!this.over || !!this.dive || Math.abs(this.spin) > 2; }
  reset() { this.over = this.dive = this.prev = null; this.spin = 0; this.skim.side.m = this.skim.ground.m = 0; this.quiet = 0.4; }
  step(s: Sample, dt: number): Trick[] {
    this.t += dt; const out: Trick[] = [], up = s.R[4], speed = Math.hypot(s.v[0], s.v[1], s.v[2]), flat = Math.hypot(s.v[0], s.v[2]), face = Math.atan2(-s.R[2], -s.R[8]), way = Math.atan2(s.v[0], s.v[2]);
    // Tumbling after a knock is not a trick
    if (s.touch) { this.reset(); return out; } if (this.quiet > 0) { this.quiet -= dt; this.course = way; return out; }
    this.flips(s, dt, up, face, flat, out); this.spins(s, dt, up, speed, way, out); this.dives(s, dt, up, out); this.skims(s, dt, up, speed, out); this.course = way; return out;
  }
  private flips(s: Sample, dt: number, up: number, face: number, flat: number, out: Trick[]) {
    let o = this.over; if (!o) { if (up < 0.4) o = this.over = { roll: 0, pitch: 0, low: up, t: 0, y0: s.p[1], lo: s.p[1], hi: s.p[1], dir: flat > 2 ? [s.v[0] / flat, 0, s.v[2] / flat] : [Math.sin(face), 0, Math.cos(face)], back: 1, hung: 0, head: face }; else return; }
    o.roll += s.w[2] * dt * DEG; o.pitch += s.w[0] * dt * DEG; o.t += dt; o.low = Math.min(o.low, up); o.lo = Math.min(o.lo, s.p[1]); o.hi = Math.max(o.hi, s.p[1]); o.back = Math.min(o.back, s.v[0] * o.dir[0] + s.v[2] * o.dir[2]);
    if (up < -0.75) o.hung += dt; if (up < 0.6) return; this.over = null;
    if (o.hung > 1.1) out.push({ name: `Inverted ${o.hung.toFixed(1)} s`, kind: 'Inverted', pts: Math.round(Math.min(4, o.hung) * 10) * 10 });
    const r = Math.abs(o.roll), p = Math.abs(o.pitch); if (o.low > -0.5 || r + p < 185 || o.t > 9) return; const share = r / (r + p), climb = s.p[1] - o.y0;
    if (share > 0.72) { if (r > 175) this.whole(out, 'Roll', Math.sign(o.roll), 100); return; }
    if (share < 0.28) { if (p < 175) return; if (o.pitch > 0 && o.back < -1.5 && o.hi - o.lo > 3) out.push({ name: 'Power loop', kind: 'Power loop', pts: 300 }); else this.whole(out, o.pitch > 0 ? 'Back flip' : 'Front flip', Math.sign(o.pitch), 120); return; }
    // Half a roll and half a loop swap ends: down through it or up through it
    if (o.pitch > 0 && Math.abs(turn(face - o.head)) > 1.9) { if (climb < -1.5) out.push({ name: 'Split-S', kind: 'Split-S', pts: 220 }); else if (climb > 1.5) out.push({ name: 'Immelmann', kind: 'Immelmann', pts: 240 }); }
  }
  /** Rolls and flips run straight into the next one count up. */
  private whole(out: Trick[], kind: string, sign: number, pts: number) {
    const q = this.prev, n = q && q.kind === kind && q.sign === sign && this.t - q.t < 0.9 ? q.n + 1 : 1; this.prev = { kind, sign, n, t: this.t }; out.push({ name: n > 1 ? `${['', '', 'Double', 'Triple'][n] ?? `${n} x`} ${kind.toLowerCase()}` : kind, kind: n > 1 ? `${n} ${kind}` : kind, pts: Math.round(pts * (1 + (n - 1) * 0.5)) });
  }
  private spins(s: Sample, dt: number, up: number, speed: number, way: number, out: Trick[]) {
    const rate = (s.R[3] * s.w[0] + s.R[4] * s.w[1] + s.R[5] * s.w[2]), bend = speed > 4 ? turn(way - this.course) : 0; // flying a circle is not spinning
    if (up > 0.55 && Math.abs(rate) > 1.6 && !this.over) { this.spin += rate * dt - bend; this.spinT = 0; return; } if ((this.spinT += dt) < 0.12) return;
    const n = Math.floor(Math.abs(this.spin) / 6.283 + 0.1); if (n && up > 0.4) out.push({ name: n > 1 ? `Yaw spin x${n}` : 'Yaw spin', kind: 'Yaw spin', pts: 60 + 40 * Math.min(4, n) }); this.spin = 0;
  }
  private dives(s: Sample, dt: number, up: number, out: Trick[]) {
    if (!this.dive) { if (s.v[1] < -10) this.dive = { y: s.p[1], t: 0 }; return; } this.dive.t += dt; if (s.v[1] < -4 || up < 0.5) return; const m = this.dive.y - s.p[1]; this.dive = null; if (m > 14) out.push({ name: `Dive ${Math.round(m)} m`, kind: 'Dive', pts: Math.round(Math.min(80, m) * 0.5) * 10 });
  }
  private skims(s: Sample, dt: number, up: number, speed: number, out: Trick[]) {
    const run = (k: 'side' | 'ground', on: boolean, d: number, done: (q: { m: number; what: string; min: number }) => void) => { const q = this.skim[k]; if (on) { q.m += speed * dt; q.gap = 0; q.min = Math.min(q.min, d); q.what = s.what || q.what; } else if (q.m > 0 && (q.gap += dt) > 0.35) { done(q); q.m = 0; q.min = 9; } };
    run('side', s.near < 1.3 && speed > 7, s.near, (q) => { const nm = q.what === 'tree' ? 'Tree' : q.what === 'wire' ? 'Wire' : q.what === 'pole' || q.what === 'mast' ? 'Pole' : 'Wall'; if (q.m > 9) out.push({ name: `${nm} skim ${Math.round(q.m)} m`, kind: `${nm} skim`, pts: Math.round(Math.min(40, q.m)) * 10 }); else if (q.min < 0.75) out.push({ name: `Close ${nm.toLowerCase()}`, kind: `Close ${nm.toLowerCase()}`, pts: 60 }); });
    run('ground', s.agl < 1.1 && speed > 9 && up > 0.3, s.agl, (q) => { if (q.m > 22) out.push({ name: `Ground skim ${Math.round(q.m)} m`, kind: 'Ground skim', pts: Math.round(Math.min(80, q.m) * 0.4) * 10 }); });
  }
}

/** Seconds of tidy flying that bank a combo */
const BANK = 2.4;
/**
 * The score. The HUD reads it as `game.style`:
 * total = banked this session, best = best session on this map, points and mult = the combo being built (worth points * mult), last = newest trick with its age,
 * hold = 1 down to 0 as the combo nears banking, banked = what the last combo gave and how long ago, lost = the same for one that ended in a crash.
 */
export class Style {
  tricks = new Tricks(); total = 0; points = 0; hold = 0; chain: Trick[] = []; last: { name: string; pts: number; age: number } | null = null; banked: { pts: number; age: number } | null = null; lost: { pts: number; age: number } | null = null; /** Gaps flown on this map and how many there are */ gaps = 0; gapsOf = 0; private kinds = new Map<string, number>(); private idle = 0; private wait = 0;
  constructor(public best = 0, public onBank: (pts: number) => void = () => {}) {}
  /** Different tricks count, not repeats. */
  get mult() { return Math.min(8, Math.max(1, this.kinds.size)); }
  step(s: Sample, dt: number) {
    for (const q of [this.last, this.banked, this.lost]) if (q) q.age += dt; for (const t of this.tricks.step(s, dt)) this.add(t); if (!this.chain.length) { this.hold = 0; return; }
    this.wait += dt; if (!this.tricks.busy && (s.R[4] > 0.7 || this.wait > 3)) this.idle += dt; this.hold = Math.max(0, 1 - this.idle / BANK); if (this.idle >= BANK) this.bank();
  }
  add(t: Trick) { const n = this.kinds.get(t.kind) ?? 0, pts = Math.max(10, Math.round(t.pts * Math.max(0.2, 0.6 ** n) / 10) * 10); this.kinds.set(t.kind, n + 1); this.points += pts; this.chain.push({ ...t, pts }); this.last = { name: t.name, pts, age: 0 }; this.idle = this.wait = 0; this.hold = 1; }
  bank() { if (!this.chain.length) return; const pts = this.points * this.mult; this.total += pts; this.banked = { pts, age: 0 }; this.best = Math.max(this.best, this.total); this.clear(); this.onBank(pts); }
  /** Crashed: the combo is gone, what was banked stays. */
  crash() { this.tricks.reset(); if (!this.chain.length) return; this.lost = { pts: this.points * this.mult, age: 0 }; this.clear(); }
  private clear() { this.chain = []; this.kinds.clear(); this.points = 0; this.idle = this.wait = this.hold = 0; }
}
