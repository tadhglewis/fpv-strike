import type { AirframeId, Drone } from '../physics';
import { bank } from './bank';

// The drone you fly. Four or six motors, each a voice at its own speed, so they beat against each other the way real ones do; air pushed by the props; wind; and the rattle of falling through your own wash.
export type View = 'onboard' | 'chase' | 'ground' | 'station';
/** `hover` rad/s, `rank` how strong each multiple of the shaft speed is (three blades, so 3, 6, 9 lead), `top` hertz where the tone is rounded off, `weight` low end */
interface Voicing { hover: number; ranks: Record<number, number>; top: number; weight: number; level: number }
export const VOICING: Record<AirframeId, Voicing> = {
  strike: { hover: 1240, ranks: { 1: 0.2, 2: 0.13, 3: 1, 4: 0.1, 5: 0.07, 6: 0.42, 7: 0.05, 9: 0.2, 12: 0.1, 15: 0.05 }, top: 1500, weight: 5, level: 1 },
  dropper: { hover: 620, ranks: { 1: 0.32, 2: 0.2, 3: 1, 4: 0.14, 5: 0.09, 6: 0.5, 7: 0.07, 9: 0.26, 12: 0.13, 15: 0.07, 18: 0.04 }, top: 900, weight: 9, level: 0.92 },
  freestyle: { hover: 1230, ranks: { 1: 0.14, 2: 0.1, 3: 1, 4: 0.12, 5: 0.06, 6: 0.36, 7: 0.05, 9: 0.16, 12: 0.07 }, top: 1900, weight: 3, level: 0.85 },
  tusker: { hover: 610, ranks: { 1: 0.36, 2: 0.24, 3: 1, 4: 0.16, 5: 0.1, 6: 0.54, 7: 0.08, 9: 0.28, 12: 0.14, 15: 0.07 }, top: 820, weight: 10, level: 0.95 },
};
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
/** What the ear gets from the state of the drone. Pure, so it can be tested. */
export function voicing(d: Pick<Drone, 'om' | 'eff' | 'current' | 'speed' | 'vrs' | 'air' | 'type' | 'limp'>, view: View) {
  const V = VOICING[d.type], out = view === 'chase', w = d.om.reduce((a, b) => a + b, 0) / d.om.length, x = w / V.hover, load = clamp(d.current / (d.air.iMax * 1.5)), worst = 1 - Math.min(...d.eff);
  return {
    // Shaft turns a second. The blades pass three times as often.
    hz: d.om.map((o) => Math.max(8, o / 6.2832)), gain: d.om.map((o, i) => (o < 40 ? 0 : clamp((o / V.hover) ** 1.5, 0, 2.3) * 0.033 * V.level * clamp(1 + (d.limp?.[i] ?? 0) * 0.35 * (1 - d.eff[i]) * 2, 0.3, 1.7))),
    /** A damaged blade shakes the frame once a turn */ growl: d.om.map((o, i) => clamp((1 - d.eff[i]) * 1.7 - 0.06) * clamp(o / V.hover) * 0.034), top: V.top * (0.64 + 0.3 * x + 0.55 * load) * (out ? 0.85 : 1),
    air: clamp(x * x * 0.028 + load * 0.04, 0, 0.13) * (out ? 0.8 : 1), airHz: 0.7 + 0.45 * x, rattle: clamp(d.vrs) * 0.3 * (out ? 0.55 : 1) * clamp(x * 1.5), wind: clamp((d.speed / 38) ** 2 * 0.24 + d.speed * 0.0013, 0, 0.24) * (out ? 0.45 : 1), windRate: 0.75 + clamp(d.speed / 45) * 0.8, shake: worst,
  };
}
export class Motors {
  private m: { o: OscillatorNode; g: GainNode; o2: OscillatorNode; g2: GainNode }[] = []; private low: BiquadFilterNode; private shelf: BiquadFilterNode; private waves = new Map<AirframeId, PeriodicWave>(); private type: AirframeId | null = null; private loops: Partial<Record<'prop' | 'rattle' | 'wind', { s: AudioBufferSourceNode; g: GainNode }>> = {}; private tired = 0; private t = 0;
  constructor(private c: BaseAudioContext, private out: AudioNode) {
    this.low = c.createBiquadFilter(); this.low.type = 'lowpass'; this.low.Q.value = 0.4; this.low.frequency.automationRate = 'k-rate'; this.shelf = c.createBiquadFilter(); this.shelf.type = 'lowshelf'; this.shelf.frequency.value = 330; this.low.connect(this.shelf).connect(out);
    const rough = this.wave({ 1: 1, 2: 0.8, 3: 0.6, 4: 0.5, 5: 0.32, 7: 0.2, 8: 0.14 }); for (let i = 0; i < 6; i++) { const o = c.createOscillator(), g = c.createGain(), o2 = c.createOscillator(), g2 = c.createGain(); g.gain.value = g2.gain.value = 0; o2.setPeriodicWave(rough); o.connect(g).connect(this.low); o2.connect(g2).connect(this.low); o.start(); o2.start(); this.m.push({ o, g, o2, g2 }); }
  }
  private wave(ranks: Record<number, number>) { const n = Math.max(...Object.keys(ranks).map(Number)) + 1, re = new Float32Array(n), im = new Float32Array(n); let s = 0; for (const v of Object.values(ranks)) s += v * v; for (const [k, v] of Object.entries(ranks)) { const p = (+k * +k * 1.7) % 6.283; re[+k] = Math.cos(p) * v / Math.sqrt(s); im[+k] = Math.sin(p) * v / Math.sqrt(s); } return this.c.createPeriodicWave(re, im, { disableNormalization: true }); }
  private loop(k: 'prop' | 'rattle' | 'wind') { let l = this.loops[k]; if (l) return l; const b = bank.get(k); if (!b) return null; const s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g).connect(this.out); s.start(); l = this.loops[k] = { s, g }; return l; }
  update(d: Drone | null, view: View) {
    const t = this.c.currentTime, dt = Math.min(0.1, Math.max(0, t - this.t)); this.t = t; if (d && d.type !== this.type) { this.type = d.type; const V = VOICING[d.type]; let w = this.waves.get(d.type); if (!w) this.waves.set(d.type, w = this.wave(V.ranks)); for (const m of this.m) m.o.setPeriodicWave(w); this.shelf.gain.value = V.weight; }
    const v = d ? voicing(d, view) : null, set = (p: AudioParam, x: number, k: number) => p.setTargetAtTime(x, t, k);
    // Minutes at full power wear an ear out, so a long loud stretch settles by about 3 dB
    const loud = v ? v.gain.reduce((a, b) => a + b, 0) / v.gain.length / 0.033 : 0; this.tired += (clamp(loud - 0.7, 0, 1.2) / 1.2 - this.tired) * Math.min(1, dt / 6); const ease = 1 - this.tired * 0.32;
    this.m.forEach((m, i) => { if (v && i < v.hz.length) { set(m.o.frequency, v.hz[i], 0.012); set(m.o2.frequency, v.hz[i], 0.012); } set(m.g.gain, v ? (v.gain[i] ?? 0) * ease : 0, 0.022); set(m.g2.gain, v ? (v.growl[i] ?? 0) * ease : 0, 0.05); }); if (v) set(this.low.frequency, v.top, 0.03);
    const a = this.loop('prop'), r = this.loop('rattle'), w = this.loop('wind'); if (a) { set(a.g.gain, v ? v.air * ease : 0, 0.04); if (v) set(a.s.playbackRate, v.airHz, 0.05); } if (r) set(r.g.gain, v ? v.rattle : 0, 0.05); if (w) { set(w.g.gain, v ? v.wind : 0, 0.12); if (v) set(w.s.playbackRate, v.windRate, 0.15); }
  }
}
