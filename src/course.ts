// Race courses: where the gates are, what counts as flying through one, the clock, and the ghost of your best run. No rendering here, see gates.ts.
import type { Vec3 } from './physics';

/**
 * gate: square frame with fabric panels. hoop: inflated ring. flag, pylon: pass it on one side. dive: a gate lying flat, flown from above. gap: an opening that is already there, taped with light tube.
 */
export type GateKind = 'gate' | 'hoop' | 'flag' | 'pylon' | 'dive' | 'gap';
export interface GateDef {
  kind: GateKind; x: number; z: number; /** Middle of the opening above the ground there. Flags and pylons ignore it */ h?: number;
  /** Compass course you fly through it, degrees: 0 north (-z), 90 east. Left out, it faces halfway between the way in and the way out */ dir?: number;
  /** Opening, metres */ w?: number; tall?: number; /** Flags and pylons: keep it on this side of you */ keep?: 'left' | 'right'; /** What to call it on screen */ name?: string;
}
export interface CourseDef { gates: GateDef[]; /** Flown round this many times, ending back at the first gate. Left out, it runs from first gate to last */ laps?: number; /** Where you take off */ start: { x: number; z: number; /** Compass course */ dir: number } }
/** A gate standing in the world: p middle of the opening, f the way through, r right and u up across it. */
export interface Gate { i: number; def: GateDef; p: Vec3; f: Vec3; r: Vec3; u: Vec3; w: number; tall: number }

const SIZE: Record<GateKind, [number, number]> = { gate: [3.4, 2.8], hoop: [4, 4], flag: [9, 9], pylon: [10, 10], dive: [4.4, 4.4], gap: [4, 3] }, HEIGHT: Record<GateKind, number> = { gate: 1.85, hoop: 3, flag: 0, pylon: 0, dive: 6, gap: 1.6 };
const RAD = Math.PI / 180, dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** Compass course to a flat direction, and to the turn physics.reset() takes */
export const heading = (dir: number): Vec3 => [Math.sin(dir * RAD), 0, -Math.cos(dir * RAD)];
export const yawOf = (dir: number) => -dir * RAD;

export function layGates(c: Pick<CourseDef, 'gates' | 'laps'>, ground: (x: number, z: number) => number): Gate[] {
  const n = c.gates.length; return c.gates.map((def, i) => {
    let f: Vec3; if (def.dir !== undefined) f = heading(def.dir); else {
      const a = c.gates[c.laps ? (i + n - 1) % n : Math.max(0, i - 1)], b = c.gates[c.laps ? (i + 1) % n : Math.min(n - 1, i + 1)], way = (p: GateDef, q: GateDef) => { const x = q.x - p.x, z = q.z - p.z, l = Math.hypot(x, z); return l ? [x / l, z / l] : [0, 0]; }, u = way(a, def), v = way(def, b), l = Math.hypot(u[0] + v[0], u[1] + v[1]) || 1; f = [(u[0] + v[0]) / l, 0, (u[1] + v[1]) / l];
    }
    const r: Vec3 = [-f[2], 0, f[0]], w = def.w ?? SIZE[def.kind][0], tall = def.tall ?? SIZE[def.kind][1], y = ground(def.x, def.z), h = def.h ?? HEIGHT[def.kind];
    if (def.kind === 'dive') return { i, def, p: [def.x, y + h, def.z], f: [0, -1, 0], r, u: f, w, tall };
    // Flags and pylons open onto the side you pass on
    if (def.kind === 'flag' || def.kind === 'pylon') { const s = def.keep === 'left' ? 1 : -1; return { i, def, p: [def.x + r[0] * s * w / 2, y + tall / 2, def.z + r[2] * s * w / 2], f, r, u: [0, 1, 0], w, tall }; }
    return { i, def, p: [def.x, y + h, def.z], f, r, u: [0, 1, 0], w, tall };
  });
}
export type Pass = 'through' | 'missed' | 'back';
/** What moving from a to b did at a gate, and how far along the move it happened. */
export function crossing(g: Gate, a: ArrayLike<number>, b: ArrayLike<number>): { pass: Pass; at: number } | null {
  const da = dot(sub(a, g.p), g.f), db = dot(sub(b, g.p), g.f); if ((da < 0) === (db < 0)) return null;
  const at = da / (da - db), q = sub([a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at, a[2] + (b[2] - a[2]) * at], g.p), x = dot(q, g.r), y = dot(q, g.u), inside = g.def.kind === 'hoop' ? Math.hypot(x, y) < g.w / 2 : Math.abs(x) < g.w / 2 && Math.abs(y) < g.tall / 2;
  if (db < 0) return inside ? { pass: 'back', at } : null; if (inside) return { pass: 'through', at }; return Math.abs(x) < g.w / 2 + 14 && Math.abs(y) < g.tall / 2 + 12 ? { pass: 'missed', at } : null;
}

export type Medal = 'gold' | 'silver' | 'bronze';
/** Gold is the mission's `par`. The same steps as medalsOf() in progress.ts. */
export const MEDALS: [Medal, number][] = [['gold', 1], ['silver', 1.25], ['bronze', 1.6]];
export const medalFor = (par: number, t: number): Medal | null => MEDALS.find(([, k]) => t <= Math.round(par * k))?.[0] ?? null;

/**
 * One go at a course. The HUD reads it as `game.course`:
 * gate/of = gates cleared and in all, lap/laps, t = seconds on the clock, delta = seconds against your best at the last gate (minus is ahead) or null,
 * since = seconds since that gate, missed = flew past the next gate, back = went through it the wrong way, done = finished, target/after = the next two gates.
 */
export class Run {
  gate = 0; t = 0; running = false; done = false; splits: number[] = []; delta: number | null = null; since = 99; missed = false; back = false; readonly of: number;
  constructor(public gates: Gate[], public laps: number | undefined, public best: Best | null) { this.of = laps ? gates.length * laps + 1 : gates.length; }
  get target(): Gate | null { return this.done ? null : this.gates[this.gate % this.gates.length]; }
  get after(): Gate | null { return this.done || this.gate + 1 >= this.of ? null : this.gates[(this.gate + 1) % this.gates.length]; }
  get last(): Gate | null { return this.gate ? this.gates[(this.gate - 1) % this.gates.length] : null; }
  get lap() { return Math.min(this.laps ?? 1, Math.floor(Math.max(0, this.gate - 1) / this.gates.length) + 1); }
  /** Move the clock and the drone on. Says so when a gate is passed or missed. */
  step(a: ArrayLike<number>, b: ArrayLike<number>, dt: number): Pass | 'done' | null {
    this.since += dt; const g = this.target; if (!g) return null; const c = crossing(g, a, b), t0 = this.t; if (this.running) this.t += dt; if (!c) return null;
    if (c.pass !== 'through') { const news = c.pass === 'missed' ? !this.missed && this.gate > 0 : !this.back; if (c.pass === 'missed') this.missed = this.gate > 0; else this.back = true; return news ? c.pass : null; }
    if (this.gate === 0) { this.running = true; this.t = dt * (1 - c.at); this.splits = [0]; } else this.splits.push(t0 + dt * c.at);
    const k = this.gate++, was = this.best?.splits[k]; this.delta = k && was !== undefined ? this.splits[k] - was : null; this.since = 0; this.missed = this.back = false;
    if (this.gate >= this.of) { this.done = true; this.running = false; this.t = this.splits[k]; return 'done'; } return 'through';
  }
}

/** Best run at a course as it is kept: total and split seconds, and the flight packed small. */
export interface Best { t: number; splits: number[]; ghost?: string }
const HZ = 12.5, BYTES = 10;
export interface Pose { p: Vec3; q: [number, number, number, number] }
/** Flight samples, packed to ten bytes each: position to 5 cm from the first gate, and the attitude. */
export class Ghost {
  private n = 0; private was: { t: number; p: ArrayLike<number> } | null = null; private buf = new Uint8Array(BYTES * 1024);
  constructor(public origin: Vec3) {}
  get length() { return this.n; }
  record(t: number, p: ArrayLike<number>, q: ArrayLike<number>) {
    const w = this.was; this.was = { t, p: [p[0], p[1], p[2]] };
    while (t >= this.n / HZ && this.n < 6000) {
      if ((this.n + 1) * BYTES > this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
      const v = new DataView(this.buf.buffer, this.n * BYTES), u = w && t > w.t ? Math.max(0, Math.min(1, (this.n / HZ - w.t) / (t - w.t))) : 1; // frames do not land on sample times
      for (let i = 0; i < 3; i++) v.setInt16(i * 2, Math.max(-32767, Math.min(32767, Math.round(((w && u < 1 ? w.p[i] + (p[i] - w.p[i]) * u : p[i]) - this.origin[i]) * 20)))); for (let i = 0; i < 4; i++) v.setInt8(6 + i, Math.round(q[i] * 127)); this.n++;
    }
  }
  pack(): string { let s = ''; const b = this.buf.subarray(0, this.n * BYTES); for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096)); return btoa(s); }
  static unpack(s: string, origin: Vec3): Ghost | null { try { const raw = atob(s), g = new Ghost(origin); if (raw.length % BYTES) return null; g.buf = Uint8Array.from(raw, (c) => c.charCodeAt(0)); g.n = raw.length / BYTES; return g.n > 1 ? g : null; } catch { return null; } }
  private at(i: number): Pose { const v = new DataView(this.buf.buffer, Math.max(0, Math.min(this.n - 1, i)) * BYTES, BYTES); return { p: [0, 1, 2].map((k) => v.getInt16(k * 2) / 20 + this.origin[k]) as Vec3, q: [0, 1, 2, 3].map((k) => v.getInt8(6 + k) / 127) as Pose['q'] }; }
  /** Where it was at t seconds, smoothly between samples, or null once it has finished. */
  pose(t: number): Pose | null {
    const x = t * HZ, i = Math.floor(x), u = x - i; if (i >= this.n - 1 || t < 0) return null; const [a, b, c, d] = [this.at(i - 1), this.at(i), this.at(i + 1), this.at(i + 2)];
    const p = b.p.map((v, k) => v + 0.5 * u * (c.p[k] - a.p[k] + u * (2 * a.p[k] - 5 * v + 4 * c.p[k] - d.p[k] + u * (3 * (v - c.p[k]) + d.p[k] - a.p[k])))) as Vec3, s = b.q.reduce((k, v, e) => k + v * c.q[e], 0) < 0 ? -1 : 1, q = b.q.map((v, k) => v + (c.q[k] * s - v) * u), l = Math.hypot(...q) || 1; return { p, q: q.map((v) => v / l) as Pose['q'] };
  }
}

// Splits and ghosts are kept here; finishes, medals, gaps and trick scores are in progress.ts
const KEY = 'last-mile.fly.v1'; let runs: Record<string, Best> | null = null;
const load = () => { if (runs) return runs; try { runs = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Best>; } catch { /* storage unavailable */ } return (runs ??= {}); };
export const bestRun = (id: string): Best | null => { const b = load()[id]; return b && b.t > 0 && Array.isArray(b.splits) ? b : null; };
export function keepRun(id: string, b: Best) { const l = load(); l[id] = b; try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage unavailable or full: the run still counts until the page closes */ } }
