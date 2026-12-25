import { bank } from './bank';
import { air, bearing, doppler, fade, type At } from './place';

// Things that keep making noise and move: engines, tracks, helicopters, fires, shells in the air. Only the few that matter most from here get real nodes.
export interface Ear { p: At; m: At | null; /** How far everything is, when the ear is nowhere in the world */ fixed: number | null }
interface Part { loop: string; gain: (e: State) => number; rate: (e: State) => number }
interface State { /** 0..1.. of full revs */ revs: number; load: number; speed: number; spin: number; seed: number }
interface Kind { level: number; r0: number; rank: number; parts: Part[] }
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const motor = (loop: string, lo: number, hi: number): Part => ({ loop, gain: (e) => 0.55 + 0.45 * e.load + 0.2 * e.revs, rate: (e) => (lo + (hi - lo) * e.revs) * e.seed }), tracks = (g: number, hz = 1): Part => ({ loop: 'tracks', gain: (e) => g * clamp(e.speed / 5), rate: (e) => hz * (0.35 + e.speed / 7) });
const KINDS: Record<string, Kind> = {
  truck: { level: 0.5, r0: 12, rank: 1, parts: [motor('truck', 0.62, 1.75)] }, jammer: { level: 0.5, r0: 12, rank: 1, parts: [motor('truck', 0.72, 1.6)] }, flak: { level: 0.52, r0: 12, rank: 1, parts: [motor('truck', 0.58, 1.7)] }, rockets: { level: 0.52, r0: 12, rank: 1, parts: [motor('truck', 0.56, 1.65)] },
  tank: { level: 0.8, r0: 18, rank: 1.4, parts: [motor('tank', 0.68, 1.6), tracks(0.85, 0.85)] }, apc: { level: 0.62, r0: 15, rank: 1.2, parts: [motor('apc', 0.65, 1.7), tracks(0.6, 1.15)] }, carrier: { level: 0.58, r0: 14, rank: 1.1, parts: [motor('carrier', 0.62, 1.75)] }, car: { level: 0.3, r0: 8, rank: 0.7, parts: [motor('car', 0.7, 2.3)] },
  heli: { level: 0.95, r0: 60, rank: 2.4, parts: [{ loop: 'blades', gain: (e) => 0.8 + 0.3 * e.load, rate: (e) => 0.25 + 0.75 * e.revs }, { loop: 'turbine', gain: () => 0.3, rate: (e) => 0.4 + 0.6 * e.revs }] },
  fire: { level: 0.42, r0: 9, rank: 0.8, parts: [{ loop: 'fire', gain: (e) => 0.6 + 0.5 * e.load, rate: (e) => e.seed }] },
  shell: { level: 0.55, r0: 12, rank: 1.6, parts: [{ loop: 'fall', gain: () => 1, rate: () => 1.05 }] }, bomb: { level: 0.3, r0: 7, rank: 1, parts: [{ loop: 'fall', gain: () => 1, rate: (e) => 0.55 + e.speed / 80 }] }, rocket: { level: 0.75, r0: 16, rank: 1.8, parts: [{ loop: 'motor', gain: () => 1, rate: () => 1 }] },
  drone: { level: 0.3, r0: 7, rank: 1, parts: [{ loop: 'prop', gain: () => 1, rate: () => 1.3 }] },
};
export const kindOf = (k: string) => KINDS[k] ?? KINDS.truck;
/** Revs from road speed: up through each gear, back down at the change */
const TOPS = [2.4, 4.6, 8, 14, 24]; export const revs = (speed: number, load: number, spin: number) => { const i = TOPS.findIndex((t) => speed < t), top = TOPS[i < 0 ? 4 : i], low = i > 0 ? TOPS[i - 1] : 0; return clamp((speed < 0.15 ? 0 : 0.28 + 0.55 * (speed - low) / (top - low)) + load * 0.12 + spin * 0.75, 0, 1.25); };
interface Live { nodes: { s: AudioBufferSourceNode; g: GainNode; part: Part }[]; low: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode }
interface Entry { p: At; kind: Kind; s: State; effort: number; dying: number; /** Forgotten unless called again before this */ until: number; d: number; loud: number; live: Live | null; was: number }
export class Crowd {
  readonly all = new Map<object, Entry>(); private pickT = -9; /** Most with nodes at once */ static MAX = 9;
  constructor(private c: BaseAudioContext, private out: AudioNode) {}
  get playing() { let n = 0; for (const e of this.all.values()) if (e.live) n++; return n; }
  set(id: object, p: At, kind: string, o: { effort?: number; speed?: number; spin?: number; keep?: number } = {}) {
    let e = this.all.get(id); const effort = clamp(o.effort ?? 0.5), speed = o.speed ?? Math.max(0, (effort - 0.15) * 9); if (!e) this.all.set(id, e = { p, kind: kindOf(kind), s: { revs: 0, load: 0.3, speed, spin: 0, seed: 0.95 + Math.random() * 0.1 }, effort, dying: 0, until: Infinity, d: 1e9, loud: 0, live: null, was: NaN });
    const k = kindOf(kind); if (e.kind !== k) { if (e.live) this.hush(e.live, 0.15); e.live = null; e.kind = k; }
    e.p = p; e.s.spin = clamp(o.spin ?? 0); const pull = clamp((speed - e.s.speed) * 1.2); e.s.speed = speed; e.effort = clamp(effort * 0.7 + pull * 0.3 + e.s.spin * 0.6); e.dying = 0; e.until = o.keep ? this.c.currentTime + o.keep : Infinity;
  }
  /** `die` lets it cough and run down first. */
  off(id: object, die = false) { const e = this.all.get(id); if (!e) return; if (die && e.live) { e.dying ||= 1; e.until = this.c.currentTime + 2.4; } else if (!e.dying) this.drop(id, e, 0.25); }
  private drop(id: object, e: Entry, k: number) { if (e.live) this.hush(e.live, k); e.live = null; this.all.delete(id); }
  private hush(l: Live, k: number) { const t = this.c.currentTime; l.gain.gain.cancelScheduledValues(t); l.gain.gain.setTargetAtTime(0, t, k / 3); for (const n of l.nodes) n.s.stop(t + k * 1.6); l.nodes[0].s.onended = () => l.pan.disconnect(); }
  private wake(e: Entry) { const c = this.c, bufs = e.kind.parts.map((q) => bank.get(q.loop)); if (bufs.some((b) => !b)) return; const low = c.createBiquadFilter(), gain = c.createGain(), pan = c.createStereoPanner(); low.type = 'lowpass'; low.Q.value = 0.3; low.frequency.automationRate = 'k-rate'; gain.gain.value = 0; low.connect(gain).connect(pan).connect(this.out); e.live = { low, gain, pan, nodes: e.kind.parts.map((part, i) => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = bufs[i]; s.loop = true; s.playbackRate.value = Math.max(0.05, part.rate(e.s)); g.gain.value = part.gain(e.s); s.connect(g).connect(low); s.start(c.currentTime, Math.random() * bufs[i]!.duration); return { s, g, part }; }) }; e.was = NaN; }
  update(ear: Ear, dt: number) {
    const t = this.c.currentTime; for (const [id, e] of this.all) { if (t > e.until) { this.drop(id, e, 0.15); continue; } e.d = ear.fixed ?? Math.hypot(e.p[0] - ear.p[0], e.p[1] - ear.p[1], e.p[2] - ear.p[2]); e.loud = fade(e.kind.level, e.kind.r0, e.d) * (e.live ? 1.25 : 1); }
    if (t - this.pickT > 0.2) { this.pickT = t; const list = [...this.all.values()].filter((e) => e.loud > 0.012 && !(e.dying && !e.live)).sort((a, b) => b.loud * b.kind.rank - a.loud * a.kind.rank); list.forEach((e, i) => { if (i < Crowd.MAX && !e.live) this.wake(e); }); for (const e of this.all.values()) if (e.live && (list.indexOf(e) < 0 || list.indexOf(e) >= Crowd.MAX)) { this.hush(e.live, 0.3); e.live = null; } }
    for (const e of this.all.values()) {
      const s = e.s, want = e.dying ? 0 : e.kind === KINDS.heli || e.kind === KINDS.fire ? 1 : revs(s.speed, e.effort, s.spin), k = Math.min(1, dt * (e.dying ? 1.5 : want > s.revs ? 2.6 : 2)); s.revs += (want - s.revs) * k; s.load += ((e.dying ? 0 : e.effort) - s.load) * Math.min(1, dt * 4); const l = e.live; if (!l) { e.was = e.d; continue; }
      const away = ear.fixed !== null || Number.isNaN(e.was) || dt <= 0 ? 0 : (e.d - e.was) / dt, bend = Math.abs(away) > 240 ? 1 : doppler(away); e.was = e.d; const b = ear.m && ear.fixed === null ? bearing(ear.m, e.p, ear.p) : { pan: 0, behind: 0 }, set = (p: AudioParam, v: number, q: number) => p.setTargetAtTime(v, t, q);
      // Coughing as it dies: the revs drop out and catch again
      const sick = e.dying ? 0.55 + 0.45 * Math.sin(t * 23 + s.seed * 90) * Math.sin(t * 9) : 1; for (const n of l.nodes) { set(n.g.gain, n.part.gain(s), 0.08); set(n.s.playbackRate, Math.max(0.05, n.part.rate(s) * bend * (e.dying ? 0.25 + 0.75 * Math.min(1, s.revs * 2 + 0.2) : 1) * (1 + s.spin * 0.08 * Math.sin(t * 7 + s.seed * 50))), 0.06); }
      set(l.gain.gain, fade(e.kind.level, e.kind.r0, e.d) * (e.dying ? Math.max(0, (e.until - t) / 2.4) * sick : 1), 0.07); set(l.low.frequency, Math.min(18000, air(e.d) * (1 - 0.45 * b.behind) * (0.45 + 0.55 * s.load + 0.2 * s.revs)), 0.08); set(l.pan.pan, b.pan, 0.05);
    }
  }
  clear() { for (const [id, e] of this.all) this.drop(id, e, 0.1); }
}
