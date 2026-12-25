// What distance, air and surroundings do to a sound. Plain numbers, so it can be tested.
export const SPEED = 343;
export type At = ArrayLike<number>;
/** near: crack and machinery. mid: the crack is going. far: only the thump is left. */
export type Range = 'near' | 'mid' | 'far';
/** `level` right beside it, `r0` metres until that is about halved, `reach` where it is not worth playing, `rank` how much it matters when there are too many, `gap` seconds before another of its kind */
export interface Source { level: number; r0: number; reach: number; rank: number; gap: number; wet: number }
const src = (level: number, r0: number, reach: number, rank: number, gap: number, wet: number): Source => ({ level, r0, reach, rank, gap, wet });
export const SOURCES = {
  rifle: src(0.5, 15, 900, 1, 0.026, 0.28), mg: src(0.56, 17, 1100, 1.1, 0.032, 0.3), heavy: src(0.72, 21, 1500, 1.4, 0.034, 0.36), autocannon: src(0.82, 23, 1700, 1.5, 0.034, 0.38), flak: src(0.88, 24, 1900, 1.6, 0.036, 0.36), chopper: src(0.8, 23, 1700, 1.5, 0.06, 0.36),
  launcher: src(1, 26, 1500, 2.4, 0.08, 0.45), rockets: src(1, 32, 2400, 2.2, 0.08, 0.45), howitzer: src(1.5, 48, 4200, 3, 0.09, 0.6), tank: src(1.6, 44, 3800, 3, 0.09, 0.6),
  blast: src(1.15, 24, 4200, 2.8, 0.02, 0.5), collapse: src(0.95, 34, 1800, 2.6, 0.1, 0.35), burst: src(0.6, 20, 1300, 1.6, 0.04, 0.25), impact: src(0.42, 7, 110, 0.8, 0.055, 0.1), crash: src(0.8, 10, 200, 3, 0.05, 0.12), snap: src(0.75, 4, 60, 2.2, 0.045, 0.08), whoosh: src(0.5, 5, 60, 2, 0.3, 0), bird: src(0.13, 26, 200, 0.2, 0, 0.12),
} satisfies Record<string, Source>;
export type SourceId = keyof typeof SOURCES;
export const fade = (level: number, r0: number, d: number) => level * (r0 / (r0 + d)) ** 0.92;
/** Air takes the top off first: the highest pitch that still arrives. */
export const air = (d: number) => Math.max(420, 17500 / (1 + (Math.max(0, d) / 130) ** 1.15));
export const rangeOf = (d: number, r0: number): Range => (d < 25 + r0 * 3 ? 'near' : d < 150 + r0 * 11 ? 'mid' : 'far');
/** How much higher or lower a sound is when the gap between it and the ear changes by `away` metres a second */
export const doppler = (away: number) => Math.min(2, Math.max(0.55, SPEED / (SPEED + Math.max(-240, away))));
/** Left to right -1..1 and how far behind 0..1, for a camera's world matrix. Close things are never hard to one side. */
export function bearing(m: At, p: At, from: At): { pan: number; behind: number } {
  const x = p[0] - from[0], y = p[1] - from[1], z = p[2] - from[2], d = Math.hypot(x, y, z); if (d < 0.05) return { pan: 0, behind: 0 }; const k = Math.min(1, d / 4) / d;
  return { pan: (x * m[0] + y * m[1] + z * m[2]) * k * 0.72, behind: Math.max(0, (x * m[8] + y * m[9] + z * m[10]) * k) };
}
/** How big a blast is against a grenade's, for loudness and reach */
export const blastSource = (size: number): Source => { const k = Math.max(0.3, size) ** 0.33, b = SOURCES.blast; return { ...b, level: Math.min(1.9, b.level * k * 0.8), r0: b.r0 * k, reach: Math.min(5000, 1500 * k * k), rank: b.rank * Math.min(2, k) }; };
export const blastBake = (size: number) => (size <= 2.2 ? 'small' : size <= 10 ? 'mid' : 'big');

/** What the surroundings give back */
export type Place = 'field' | 'village' | 'yard' | 'city';
const PLACES: Record<string, Place> = { lowlands: 'village', fields: 'village', home: 'village', works: 'yard', yard: 'yard', euroa: 'field' };
export const placeOf = (map: string): Place => PLACES[map] ?? (/city|kesten|downtown/.test(map) ? 'city' : 'field');

/** Counts what is playing at any moment, with a hard top. When it is full the least important makes way, if it matters less than the newcomer. */
export interface Voice { from: number; to: number; rank: number; cut?: (() => void) | null }
export class Pool {
  list: Voice[] = []; /** Most ever heard at one moment, turned away, and cut short */ peak = 0; refused = 0; cut = 0;
  constructor(readonly room: number, /** Nodes waiting for their sound to arrive count here */ readonly held = room * 2) {}
  at(t: number) { let n = 0; for (const v of this.list) if (v.from <= t && v.to > t) n++; return n; }
  /** Room for a sound from..to? `now` is used to forget what has ended. */
  ask(now: number, from: number, to: number, rank: number): Voice | null {
    const L = this.list; for (let i = L.length - 1; i >= 0; i--) if (L[i].to <= now) { L[i] = L[L.length - 1]; L.pop(); }
    // The crowd is thickest just as some sound begins, so those are the moments to check
    for (let guard = 0; guard < 40; guard++) {
      let full = L.length >= this.held, when = from; if (!full) { if (this.at(from) >= this.room) full = true; else for (const v of L) if (v.from > from && v.from < to && this.at(v.from) >= this.room) { full = true; when = v.from; break; } }
      if (!full) { const v: Voice = { from, to, rank }; L.push(v); for (const o of L) if (o.from < to && o.to > from) this.peak = Math.max(this.peak, this.at(Math.max(o.from, from))); return v; }
      let least: Voice | null = null; for (const v of L) if ((L.length >= this.held || (v.from <= when && v.to > when)) && (!least || v.rank < least.rank)) least = v; if (!least || least.rank >= rank * 0.6) { this.refused++; return null; } least.cut?.(); this.cut++; L.splice(L.indexOf(least), 1);
    }
    this.refused++; return null;
  }
}
