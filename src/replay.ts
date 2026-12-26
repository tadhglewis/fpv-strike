// Strike replays, the part that needs no picture: a tape of the last few seconds, how good a hit was, how time slows round it, and where the camera goes.
// Nothing here touches the game. replay-stage.ts fills the tape from a running game and puts it back on screen.
import type { Vec3 } from './physics';

/** Samples a second, seconds kept, things followed at once, loose pieces of buildings, and effects set off */
export const RATE = 30, SECONDS = 12, SLOTS = 256, BITS = 40000, MARKS = 6144;
/** Game seconds kept before and after a hit, and how many hits are kept for a mission */
export const BEFORE = 3, AFTER = 2.4, KEEP = 3;
/** The tape and every kept hit together never take more than this many bytes. All of it is set aside at the start. */
export const LIMIT = 12e6;
/** Pieces recorded in any one sample */
const PER = 400;

export interface Pose { p: Float64Array; q: Float64Array; aux: Uint8Array }
export const pose = (): Pose => ({ p: new Float64Array(3), q: new Float64Array([0, 0, 0, 1]), aux: new Uint8Array(4) });

/** Samples in typed arrays. The tape runs round and round in one of these; a kept hit is a short stretch copied into another. */
export class Frames {
  private time: Float64Array; private pos: Float32Array; private rot: Int16Array; private aux: Uint8Array; private on: Uint8Array;
  private bitAt: Float64Array; private bitN: Uint16Array; private bitKey: Uint16Array; private bitPos: Float32Array; private bitRot: Int16Array; private bitSize: Uint8Array; private bits = 0;
  private markT: Float64Array; private markKind: Uint8Array; private markArg: Float32Array; private marks = 0;
  /** Samples ever written; the last `n` of them are still here */ head = 0;
  constructor(private n: number, private bitMax: number, private markMax: number) {
    this.time = new Float64Array(n); this.pos = new Float32Array(n * SLOTS * 3); this.rot = new Int16Array(n * SLOTS * 4); this.aux = new Uint8Array(n * SLOTS * 4); this.on = new Uint8Array(n * SLOTS);
    this.bitAt = new Float64Array(n); this.bitN = new Uint16Array(n); this.bitKey = new Uint16Array(bitMax); this.bitPos = new Float32Array(bitMax * 3); this.bitRot = new Int16Array(bitMax * 4); this.bitSize = new Uint8Array(bitMax * 3);
    this.markT = new Float64Array(markMax); this.markKind = new Uint8Array(markMax); this.markArg = new Float32Array(markMax * 9);
  }
  get bytes() { let b = 0; for (const v of Object.values(this)) if (ArrayBuffer.isView(v)) b += v.byteLength; return b; }
  get tail() { return Math.max(0, this.head - this.n); }
  get from() { return this.head ? this.time[this.tail % this.n] : 0; } get to() { return this.head ? this.time[(this.head - 1) % this.n] : 0; }
  clear() { this.head = this.bits = this.marks = 0; }

  /** Start the next sample. Everything is absent from it until put there. */
  begin(t: number) { const i = this.head++ % this.n; this.time[i] = t; this.on.fill(0, i * SLOTS, (i + 1) * SLOTS); this.bitAt[i] = this.bits; this.bitN[i] = 0; }
  put(slot: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, a = 0, b = 0, c = 0, d = 0) {
    const s = ((this.head - 1) % this.n) * SLOTS + slot, p = s * 3, q = s * 4; this.on[s] = 1; this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    this.rot[q] = qx * 32767; this.rot[q + 1] = qy * 32767; this.rot[q + 2] = qz * 32767; this.rot[q + 3] = qw * 32767; this.aux[q] = a; this.aux[q + 1] = b; this.aux[q + 2] = c; this.aux[q + 3] = d;
  }
  /** One loose piece in this sample. Sizes to the nearest 2 cm. */
  bit(key: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number, sx: number, sy: number, sz: number) {
    const f = (this.head - 1) % this.n; if (this.bitN[f] >= PER) return; this.bitN[f]++; const i = this.bits++ % this.bitMax, p = i * 3, q = i * 4; this.bitKey[i] = key; this.bitPos[p] = x; this.bitPos[p + 1] = y; this.bitPos[p + 2] = z;
    this.bitRot[q] = qx * 32767; this.bitRot[q + 1] = qy * 32767; this.bitRot[q + 2] = qz * 32767; this.bitRot[q + 3] = qw * 32767; this.bitSize[p] = Math.min(255, sx * 50 + 0.5); this.bitSize[p + 1] = Math.min(255, sy * 50 + 0.5); this.bitSize[p + 2] = Math.min(255, sz * 50 + 0.5);
  }
  /** Something was set off: an explosion, a shot, a puff of dust. */
  mark(t: number, kind: number, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0) {
    const m = this.marks++ % this.markMax, o = m * 9, A = this.markArg; this.markT[m] = t; this.markKind[m] = kind; A[o] = a; A[o + 1] = b; A[o + 2] = c; A[o + 3] = d; A[o + 4] = e; A[o + 5] = f; A[o + 6] = g; A[o + 7] = h; A[o + 8] = i;
  }

  /** The last sample at or before t, or the first there is */
  at(t: number) { let a = this.tail, b = this.head - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.time[m % this.n] <= t) a = m; else b = m - 1; } return a; }
  private there(i: number, slot: number) { return i >= this.tail && i < this.head && this.on[(i % this.n) * SLOTS + slot] === 1; }
  /** Where something was at time t, on a smooth curve through the samples. False when it was not there. Something about to vanish carries on the way it was going. */
  pose(slot: number, t: number, out: Pose): boolean {
    if (!this.head) return false; const i = this.at(t); if (!this.there(i, slot)) return false; const n = this.n, P = this.pos, a = (i % n) * SLOTS + slot, ta = this.time[i % n], next = this.there(i + 1, slot), last = this.there(i - 1, slot);
    for (let k = 0; k < 4; k++) { out.q[k] = this.rot[a * 4 + k] / 32767; out.aux[k] = this.aux[a * 4 + k]; } for (let k = 0; k < 3; k++) out.p[k] = P[a * 3 + k]; const e = t - ta; if (e <= 0) return true;
    const z = ((i - 1 + n) % n) * SLOTS + slot, tz = this.time[(i - 1 + n) % n]; if (!next) { if (last && i + 1 < this.head && this.gap(z, a) < JUMP) for (let k = 0; k < 3; k++) out.p[k] += (P[a * 3 + k] - P[z * 3 + k]) / (ta - tz) * e; return true; }
    const b = ((i + 1) % n) * SLOTS + slot, tb = this.time[(i + 1) % n], h = tb - ta, f = Math.min(1, e / h); if (this.gap(a, b) > JUMP) return true; // put somewhere else, not flown there
    const c = ((i + 2) % n) * SLOTS + slot, tc = this.time[(i + 2) % n], more = this.there(i + 2, slot) && this.gap(b, c) < JUMP, before = last && this.gap(z, a) < JUMP, f2 = f * f, f3 = f2 * f;
    for (let k = 0; k < 3; k++) { const A = P[a * 3 + k], B = P[b * 3 + k], ma = before ? (B - P[z * 3 + k]) / (tb - tz) * h : B - A, mb = more ? (P[c * 3 + k] - A) / (tc - ta) * h : B - A; out.p[k] = (2 * f3 - 3 * f2 + 1) * A + (f3 - 2 * f2 + f) * ma + (3 * f2 - 2 * f3) * B + (f3 - f2) * mb; }
    this.blend(this.rot, a, b, f, out.q); return true;
  }
  private gap(a: number, b: number) { const P = this.pos; return Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); }
  private blend(R: Int16Array, a: number, b: number, f: number, out: Float64Array) { let dot = 0, l = 0; for (let k = 0; k < 4; k++) dot += R[a * 4 + k] * R[b * 4 + k]; const s = dot < 0 ? -1 : 1; for (let k = 0; k < 4; k++) { const v = out[k] = R[a * 4 + k] * (1 - f) + R[b * 4 + k] * s * f; l += v * v; } l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) out[k] /= l; }
  private where = new Int32Array(65536).fill(-1);
  /** Every loose piece in the air at time t */
  pieces(t: number, f: (key: number, p: Float64Array, q: Float64Array, s: Float64Array) => void) {
    if (!this.head) return; const i = this.at(t), n = this.n, A = this.bitAt[i % n], N = this.bitN[i % n], more = i + 1 < this.head, B = more ? this.bitAt[(i + 1) % n] : 0, M = more ? this.bitN[(i + 1) % n] : 0, max = this.bitMax, o = this.out, P = this.bitPos; if (A < this.bits - max) return;
    const k = more ? Math.max(0, Math.min(1, (t - this.time[i % n]) / (this.time[(i + 1) % n] - this.time[i % n]))) : 0; for (let j = 0; j < M; j++) this.where[this.bitKey[(B + j) % max]] = (B + j) % max;
    for (let j = 0; j < N; j++) { const a = (A + j) % max, key = this.bitKey[a], w = this.where[key], b = w < 0 ? a : w; for (let c = 0; c < 3; c++) { o.p[c] = P[a * 3 + c] + (P[b * 3 + c] - P[a * 3 + c]) * k; o.s[c] = this.bitSize[a * 3 + c] / 50; } this.blend(this.bitRot, a, b, k, o.q); f(key, o.p, o.q, o.s); }
    for (let j = 0; j < M; j++) this.where[this.bitKey[(B + j) % max]] = -1;
  }
  private out = { p: new Float64Array(3), q: new Float64Array(4), s: new Float64Array(3) };
  /** Go through what was set off after a, up to and including b */
  between(a: number, b: number, f: (kind: number, args: Float32Array, at: number, t: number) => void) { for (let i = Math.max(0, this.marks - this.markMax); i < this.marks; i++) { const m = i % this.markMax, t = this.markT[m]; if (t > a && t <= b) f(this.markKind[m], this.markArg, m * 9, t); } }

  /** Copy the stretch from a to b out of a tape. */
  take(o: Frames, a: number, b: number) {
    this.clear(); if (!o.head) return; const last = Math.min(o.head - 1, o.at(b) + 1); let i = Math.max(o.at(a), last - this.n + 1);
    for (; i <= last; i++) { const s = i % o.n, d = this.head++ % this.n, S = s * SLOTS, D = d * SLOTS; this.time[d] = o.time[s]; copy(o.pos, S * 3, this.pos, D * 3, SLOTS * 3); copy(o.rot, S * 4, this.rot, D * 4, SLOTS * 4); copy(o.aux, S * 4, this.aux, D * 4, SLOTS * 4); copy(o.on, S, this.on, D, SLOTS);
      this.bitAt[d] = this.bits; let N = o.bitN[s]; if (o.bitAt[s] < o.bits - o.bitMax || this.bits + N > this.bitMax) N = 0; this.bitN[d] = N; for (let j = 0; j < N; j++) { const p = (o.bitAt[s] + j) % o.bitMax, q = this.bits++; this.bitKey[q] = o.bitKey[p]; for (let k = 0; k < 3; k++) { this.bitPos[q * 3 + k] = o.bitPos[p * 3 + k]; this.bitSize[q * 3 + k] = o.bitSize[p * 3 + k]; } for (let k = 0; k < 4; k++) this.bitRot[q * 4 + k] = o.bitRot[p * 4 + k]; } }
    o.between(a, b, (kind, A, at, t) => { if (this.marks < this.markMax) this.mark(t, kind, A[at], A[at + 1], A[at + 2], A[at + 3], A[at + 4], A[at + 5], A[at + 6], A[at + 7], A[at + 8]); });
  }
}
/** Further than this between two samples is a jump, not a flight: a missile covers 14 m */
const JUMP = 30;
const copy = (a: Float32Array | Int16Array | Uint8Array, i: number, b: Float32Array | Int16Array | Uint8Array, j: number, n: number) => { for (let k = 0; k < n; k++) b[j + k] = a[i + k]; };
export const tape = () => new Frames(RATE * SECONDS, BITS, MARKS);

// ------------------------------------------------------------ how good it was

/** What is known about a hit, a trick or a gap once the dust has settled */
export interface Hit {
  how: 'strike' | 'drop' | 'shot' | 'trick' | 'gap' | 'gate'; /** Game time, and where */ t: number; at: Vec3; /** Slot of what did it, or -1 */ by: number; /** Biggest charge that went off */ size: number;
  /** Worth of the vehicles, and how many people */ worth: number; vehicles: number; men: number; /** Metres a second on arrival */ speed: number; /** Metres flown, fallen or fired */ far: number; /** Narrowest way through just before, in metres; Infinity in the open */ gap: number; /** How fast the target was going */ moving: number; /** Cubic metres of building brought down */ fell: number;
  /** Points for a trick */ pts: number; /** One of ours was caught, or the quad crashed straight after */ spoilt: boolean;
}
export const hit = (): Hit => ({ how: 'strike', t: 0, at: [0, 0, 0], by: -1, size: 0, worth: 0, vehicles: 0, men: 0, speed: 0, far: 0, gap: Infinity, moving: 0, fell: 0, pts: 0, spoilt: false });
const clamp = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v, ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** How much there is to see. 0 is not worth keeping. */
export function rate(h: Hit): number {
  const tight = 1 + 0.6 * clamp((5 - h.gap) / 4.4); if (h.how === 'trick' || h.how === 'gap' || h.how === 'gate') return (h.pts + (h.how === 'gate' ? 60 : 0)) * (1 + 0.6 * clamp(h.speed / 30)) * tight * (h.spoilt ? 0.3 : 1);
  if (h.spoilt) return 0; const n = h.vehicles + h.men, base = h.worth + h.men * 40 + 24 * Math.sqrt(h.fell); if (base <= 0) return 0;
  const quick = h.how === 'strike' ? 0.5 * clamp(h.speed / 40) : 0, far = 0.3 * clamp(h.far / (h.how === 'strike' ? 900 : h.how === 'drop' ? 90 : 1200));
  return base * (1 + 0.15 * clamp(n - 1, 0, 6)) * (1 + quick) * (1 + far) * (h.how === 'strike' ? tight : 1) * (1 + 0.5 * clamp(h.moving / 12));
}
/** One kept hit */
export class Clip {
  frames = new Frames(Math.ceil((BEFORE + AFTER) * RATE) + 6, BITS * 0.6, MARKS / 3); hit = hit(); score = 0; /** What sat in each slot at the time */ who: (object | null)[] = Array(SLOTS).fill(null); seen = false;
}
/** The best few of a mission, best first. Room for them is set aside once and used again. */
export class Best {
  private all = Array.from({ length: KEEP }, () => new Clip()); get list() { return this.all.filter((c) => c.score > 0).sort((a, b) => b.score - a.score); }
  get bytes() { return this.all.reduce((s, c) => s + c.frames.bytes, 0); }
  /** Somewhere to put a hit this good, giving up the weakest; null when all are better. */
  room(score: number): Clip | null { let w = this.all[0]; for (const c of this.all) if (c.score < w.score) w = c; return score > w.score ? w : null; }
  clear() { for (const c of this.all) { c.score = 0; c.seen = false; c.who.fill(null); c.frames.clear(); } }
}

// ------------------------------------------------------------ time

const SLOW = 0.25;
/** Game seconds that pass in one second on screen, `u` game seconds after the hit */
export const pace = (u: number, big = false) => u < 0 ? SLOW + (1 - SLOW) * ease(-0.2, -0.65, u) : SLOW + ((big ? 1 : 0.7) - SLOW) * ease(0.2, big ? 0.55 : 0.7, u);
export type Shot = 'chase' | 'side' | 'orbit';
/** Screen time against game time: quick up to the hit, very slow through it, then letting go. About five seconds. */
export class Timeline {
  private u: number[] = []; static readonly STEP = 1 / 120;
  constructor(before: number, after: number, public big = false, private chased = true) { const S = Timeline.STEP; let a = 0; for (let s = 0; s < 2.3 && a > -before; s += S) a -= pace(a - 1e-6, big) * S; a = Math.max(a, -before); let post = 0; for (let k = 0; k < 2000; k++) { this.u.push(a); if (a >= after || post > (big ? 3.1 : 2.7)) break; if (a >= 0) post += S; a = Math.min(after, a + pace(a, big) * S); } }
  get length() { return (this.u.length - 1) * Timeline.STEP; }
  get first() { return this.u[0]; } get last() { return this.u[this.u.length - 1]; }
  /** Game seconds from the hit, `s` seconds into the replay */
  at(s: number) { const f = clamp(s / Timeline.STEP, 0, this.u.length - 1), i = Math.min(this.u.length - 2, Math.floor(f)); return i < 0 ? this.u[0] : this.u[i] + (this.u[i + 1] - this.u[i]) * (f - i); }
  shot(u: number): Shot { return u < -0.28 && this.chased ? 'chase' : u < 0.4 ? 'side' : 'orbit'; }
}

// ------------------------------------------------------------ camera

/** What a camera has to keep out of */
export interface Solid { ground(x: number, z: number): number; /** Whether a ball touches the ground or anything built */ hits(p: ArrayLike<number>, r: number): boolean; /** Share of the way from a to b before something is in the way, 1 for none. Leaves only count when asked. */ clear(a: ArrayLike<number>, b: ArrayLike<number>, leaves?: boolean): number }
/** Room kept round the lens */
export const LENS = 0.22;
export interface View { p: Vec3; look: Vec3; fov: number; shot: Shot }
type Path = (u: number, out: Vec3) => boolean;
const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Up and out of anything. Always ends in the open. */
export function escape(s: Solid, p: Vec3): Vec3 { const g = s.ground(p[0], p[2]) + LENS + 0.1; if (p[1] < g) p[1] = g; for (let i = 0; i < 400 && s.hits(p, LENS); i++) p[1] += 0.25; return p; }
/** As near to `want` as the camera can get from somewhere known to be open */
export function reach(s: Solid, from: ArrayLike<number>, want: Vec3): Vec3 {
  const g = s.ground(want[0], want[2]) + LENS + 0.15; if (want[1] < g) want[1] = g; const L = far(from, want) || 1, k = s.clear(from, want), top = k >= 1 ? 1 : Math.max(0, k - (LENS + 0.08) / L);
  for (let i = 0; i <= 10; i++) { const f = top * (1 - i / 10), p: Vec3 = [from[0] + (want[0] - from[0]) * f, from[1] + (want[1] - from[1]) * f, from[2] + (want[2] - from[2]) * f]; if (!s.hits(p, LENS)) return p; } return escape(s, [from[0], from[1], from[2]]);
}
/** Three shots: behind it on the way in, standing by the roadside as it arrives, and going slowly round what is left. Places are picked before the replay starts, where the view is clear. */
export class Director {
  private side: Vec3; private spin: { a: number; r: number; h: number; dir: number }; private look: Vec3 = [0, 0, 0]; private set: Shot | null = null; private v: Vec3 = [0, 0, 0]; private w: Vec3 = [0, 0, 0]; private back: Vec3 = [0, 0, 1]; private pull = 1; private fast = false;
  /** `roam`: the thing itself is what we came to see, so the last shot goes round it rather than round the place. `behind`: metres back in the first shot. `wind`: the last shot stands where the smoke does not blow */
  constructor(private s: Solid, private path: Path, private at: Vec3, size: number, private o: { roam?: boolean; behind?: number; avoid?: Vec3[]; wind?: ArrayLike<number> } = {}) {
    const R = o.roam ? 6.5 : 6 + 5.5 * Math.sqrt(Math.max(0.4, size)), { v, w } = this; let a0 = 0.7; if (path(-0.5, v) && path(-0.05, w) && Math.hypot(w[0] - v[0], w[2] - v[2]) > 0.5) a0 = Math.atan2(v[0] - w[0], v[2] - w[2]); // where it comes from
    if (path(-0.3, v) && path(-0.1, w)) this.fast = far(v, w) > 8; // a missile
    this.side = this.stand(a0, R); this.spin = this.ring(a0, o.roam ? R : R * 1.65);
  }
  private open(p: Vec3, near: number) { const { s, at, o } = this; if (s.hits(p, 0.6)) return -1; const up: Vec3 = [at[0], at[1] + 1.2, at[2]], L = far(p, up); let k = s.clear(p, up, true); if (k < 1 - 2.2 / L) { k = s.clear(p, up); if (k < 1 - 2.2 / L) return 0; k = 0.55; } else k = 1; for (const q of o.avoid ?? []) if (far(p, q) < near) k *= 0.4;
    const x = (at[2] - p[2]) * 0.5, z = (p[0] - at[0]) * 0.5; for (let i = -4; i <= 4; i++) { this.v[0] = at[0] + x * i / 4; this.v[1] = up[1]; this.v[2] = at[2] + z * i / 4; if (i && s.clear(p, this.v) * L < Math.min(8, L * 0.5)) return k * 0.6; } return k; } // nothing big right beside the camera, like a pole
  private stand(a0: number, R: number): Vec3 {
    let best: Vec3 | null = null, top = 0; for (const h of [0.12, 0.28, 0.6, 1.1]) for (const r of [1, 0.75, 1.35]) for (const d of [1.15, -1.15, 0.75, -0.75, 1.6, -1.6, 2.2, -2.2, 0.35, -0.35, 2.8, -2.8]) {
      const a = a0 + d, x = this.at[0] + Math.sin(a) * R * r, z = this.at[2] + Math.cos(a) * R * r, p: Vec3 = [x, Math.max(this.s.ground(x, z) + 1.1, this.at[1] - (this.o.roam ? 0 : R * 0.5)) + R * h * r, z]; let k = this.open(p, 5); if (k <= top * (1 + h * 0.2)) continue; if (this.path(-0.2, this.w) && this.s.clear(p, this.w) < 0.97) k *= 0.7; k *= 1 - h * 0.25 - Math.abs(Math.abs(d) - 1.15) * 0.08 - Math.abs(r - 1) * 0.15; if (k > top) { top = k; best = p; } }
    return best ?? escape(this.s, [this.at[0] + R * 0.3, this.at[1] + R * 1.6, this.at[2] + R * 0.3]);
  }
  private ring(a0: number, R: number) {
    const W = this.o.wind, gust = W ? Math.hypot(W[0], W[2]) || 1 : 1; let best = { a: a0 + 1, r: R * 0.35, h: R * 1.7, dir: 1 }, top = 0; for (const h of [0.34, 0.6, 1]) for (const r of [1.05, 0.8, 1.4]) for (let i = 0; i < 16; i++) { const a = a0 + 2 + i * Math.PI / 8; for (const dir of [1, -1]) { let k = 1; for (let j = 0; j < 5 && k * 1.3 > top; j++) k = Math.min(k, this.open(this.round(a + dir * j * 0.2, R * r, R * h), 3)); k *= 1 - h * 0.3 - Math.abs(r - 1.05) * 0.2; if (W) k *= 1 - 0.3 * (Math.sin(a + dir * 0.3) * W[0] + Math.cos(a + dir * 0.3) * W[2]) / gust; if (k > top) { top = k; best = { a, r: R * r, h: R * h, dir }; } } }
    return best;
  }
  private round(a: number, r: number, h: number, c: ArrayLike<number> = this.at): Vec3 { const x = c[0] + Math.sin(a) * r, z = c[2] + Math.cos(a) * r; return [x, Math.max(c[1] + h, this.s.ground(x, z) + 0.8), z]; }

  /** The camera `u` game seconds from the hit, `t` seconds into this shot. `dt` is screen time. */
  frame(shot: Shot, u: number, t: number, dt: number, out: View): View {
    const { at, v, w } = this, cut = this.set !== shot, there = this.path(u, v); this.set = shot; out.shot = shot; if (cut) this.pull = 1; let want: Vec3;
    if (shot === 'chase' && there) { // back along its own way, which is known to be open
      const D = this.o.behind ?? 1.6, b = this.back; for (let k = 0.02; k < 1.2; k += 0.02) { if (!this.path(u - k, w)) break; const d = far(v, w); if (d < D && k < 1.16) continue; if (d > 0.05) { const e = cut ? 1 : 1 - Math.exp(-dt * 9); for (let i = 0; i < 3; i++) b[i] += ((w[i] - v[i]) / d - b[i]) * e; } break; }
      const flat = Math.hypot(b[0], b[2]); if (flat < 0.55) { const x = flat > 0.02 ? b[0] / flat : 1, z = flat > 0.02 ? b[2] / flat : 0; b[0] = x * 0.55; b[2] = z * 0.55; } const l = Math.hypot(b[0], b[1], b[2]) || 1, p = reach(this.s, v, [v[0] + b[0] / l * D, v[1] + b[1] / l * D + D * 0.22, v[2] + b[2] / l * D]), got = far(p, v) / (D * 1.1); this.pull = got < this.pull ? got : this.pull + (got - this.pull) * (1 - Math.exp(-dt * 5)); const f = clamp(this.pull / (got || 1)); for (let i = 0; i < 3; i++) out.p[i] = v[i] + (p[i] - v[i]) * f;
      if (this.s.hits(out.p, LENS)) for (let i = 0; i < 3; i++) out.p[i] = p[i]; const ahead = clamp(far(v, at) / 3); want = [v[0] - b[0] * ahead * D, v[1] - b[1] * ahead * D, v[2] - b[2] * ahead * D]; out.fov = 66;
    } else if (shot !== 'orbit') { for (let i = 0; i < 3; i++) out.p[i] = this.side[i]; let k = this.o.roam ? 1 : 1 - ease(-0.12, 0.05, u); if (!this.o.roam && there) k *= Math.min(1, 4 / (far(v, at) || 1)); want = there ? [at[0] + (v[0] - at[0]) * k, at[1] + 0.9 * (1 - k) + (v[1] - at[1]) * k, at[2] + (v[2] - at[2]) * k] : [at[0], at[1] + 0.9, at[2]]; out.fov = this.o.roam ? 24 : this.fast ? 42 : 25 + 17 * ease(-0.03, 0.22, u); }
    else { const S = this.spin, c = this.o.roam && there ? v : at, a = S.a + S.dir * Math.min(0.8, t * 0.22), k = this.o.roam ? 0.5 : 1, p = this.round(a, S.r * k, S.h * k, c), q = this.o.roam ? reach(this.s, c, p) : this.s.hits(p, LENS) ? escape(this.s, p) : p; for (let i = 0; i < 3; i++) out.p[i] = q[i]; want = [c[0], c[1] + (this.o.roam ? 0 : 1.4), c[2]]; out.fov = this.o.roam ? 48 : 40; }
    const e = cut ? 1 : 1 - Math.exp(-dt * (shot === 'side' ? 16 : 24)); for (let i = 0; i < 3; i++) { this.look[i] += (want[i] - this.look[i]) * e; out.look[i] = this.look[i]; } if (this.s.hits(out.p, LENS * 0.9)) escape(this.s, out.p); return out;
  }
}
