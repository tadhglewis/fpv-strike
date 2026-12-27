// Everything that happens on the flying side of the game: courses, lessons, freestyle, and getting you back in the air after a crash. Game hands over to this when a mission is flown with the freestyle quad.
import type { Game } from './game';
import type { GoalDef } from './missions';
import type { Mark } from './objectives';
import type { Vec3 } from './physics';
import { bestRun, Ghost, heading, keepRun, layGates, medalFor, Run, yawOf, crossing, type Best, type Gate, type GateDef, type Medal, type Pose } from './course';
import { Coach, SKILLS, type Eye, type LineId } from './coach';
import { voice, type Line } from './radio';
import { Style, type Sample, type Trick } from './freestyle';
import { Gear } from './gates';
import { DroneModel } from './drone-model';
import { AIRFRAMES } from './physics';
import { rayBox } from './kit';
import { HALF } from './terrain';
import { GAPS } from './missions-fly';

/** How a run ended, for the results screen */
export interface CourseResult { time: number; /** Best before this run */ best: number | null; record: boolean; medal: Medal | null; splits: number[]; bestSplits: number[] | null }
/** Something named to fly through in free flight. Shown by name once it has been flown. */
export interface GapDef extends Omit<GateDef, 'kind' | 'name'> { name: string; dive?: boolean; /** Marked from the start; the rest are for finding */ shown?: boolean }

/** Assist brakes and holds its place against the wind once the sticks are let go. */
export function steady(d: Game['drone'], c: { pitch: number; roll: number }) {
  const R = d.matrix(), n = Math.hypot(R[2], R[8]) || 1, x = -R[2] / n, z = -R[8] / n, f = d.v[0] * x + d.v[2] * z, s = d.v[2] * x - d.v[0] * z, k = (v: number, most: number) => Math.max(-most, Math.min(most, -v * 0.085));
  // Flying on after a turn it only leans a little against the slide, so it comes out of the turn level
  const on = Math.abs(c.pitch) >= 0.05; if (!on) c.pitch = k(f, 0.45); if (Math.abs(c.roll) < 0.05) c.roll = k(s, on ? SLIDE : 0.45);
}
const SLIDE = 0.11;
/** The keys turn the heavy dropper more slowly: it takes longer to stop. */
export const HEAVY_YAW = 0.7;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export class Flying {
  run: Run | null = null; style: Style | null = null; result: CourseResult | null = null; private coach = new Coach(); private ask: { say: LineId | null; now: boolean } = { say: null, now: false }; /** Called with each line as the instructor says it, for the voice */ onSay: (l: Line) => void = (l) => { voice.stop?.(); voice.speak?.(l); }; /** Where the drone comes from the input side, set each frame */ input: Eye['input'] = 'keys'; /** Told when a gap is flown, and when a combo is banked (session total, combo). main.ts saves them */ onGap: (name: string) => void = () => {}; onBank: (run: number, combo: number) => void = () => {};
  found = new Set<string>(); gaps: Gate[] = []; private gear: Gear | null = null; private rec: Ghost | null = null; private rival: Ghost | null = null; private shadow: DroneModel | null = null; private spinAt = 0; private prev: Vec3 = [0, 0, 0]; private crashT = 0; private flipT = 0; private flipFrom: Pose | null = null; private doneT = 0; private mem = { t: 0, n: 0 }; private goal: GoalDef | null = null; private tricks: Trick[] = []; private feat: Style | null = null; private edgeT = 0; private bumped = 0; /** Seconds in the air this session, for the key hint */ flown = 0; private wasArmed = false; private dt = 0; resets = 0;
  constructor(private g: Game) {
    const { mission: m, w } = g, c = m.course; if (c) { const gates = layGates(c, w.ground); this.run = new Run(gates, c.laps, bestRun(m.id)); this.gear = new Gear(w, gates, c.start, !!c.laps); }
    if (m.group === 'roam') { this.style = new Style(); this.gaps = layGates({ gates: (GAPS[m.map] ?? []).map((q) => ({ ...q, kind: q.dive ? 'dive' : 'gap', dir: q.dir ?? 0 })) }, w.ground); this.style.gapsOf = this.gaps.length; this.style.onBank = (n) => { this.g.snd.beep(1500, 0.07); this.onBank(this.style!.total, n); }; } else if (m.group === 'lessons') { this.feat = new Style(); g.drone.env.wind = [0, 0, 0]; g.drone.env.gust = 0; }
  }
  /** What the instructor is saying, empty for nothing */ get line() { return this.coach.line; }
  /** Gaps already known from earlier visits, and the best score here. */
  remember(gaps: string[], best: number) { if (!this.style) return; for (const n of gaps) if (this.gaps.some((q) => q.def.name === n)) this.found.add(n); this.style.gaps = this.found.size; this.style.best = best; }
  /** Tricks flown this moment in a lesson, for replays */ get feats(): readonly Trick[] { return this.tricks; }
  /** Where a flight begins. */
  get pad(): { p: Vec3; yaw: number } { const { w, mission: m } = this.g, s = m.course?.start; if (s) return { p: [s.x, w.ground(s.x, s.z), s.z], yaw: yawOf(s.dir) }; return { p: w.home, yaw: w.terrain.map.pad.yaw }; }

  /** Back to the start with a clean clock, or to the last gate with the clock still running. */
  reset(to: 'start' | 'gate' = 'start') {
    const { g } = this, d = g.drone, r = this.run, back = to === 'gate' && r && !r.done ? r.last : null; let { p, yaw } = this.pad;
    if (back) { const n = r!.target ?? back, aim: Vec3 = [n.p[0] - back.p[0], 0, n.p[2] - back.p[2]], flat: Vec3 = back.def.kind === 'dive' ? back.u : back.f, x = back.p[0] + flat[0] * 1.5, z = back.p[2] + flat[2] * 1.5; p = [x, this.floor(x, back.p[1], z), z]; const l = Math.hypot(aim[0], aim[2]), f = l > 1 ? aim : flat; yaw = Math.atan2(-f[0], -f[2]); }
    else if (r) { this.run = new Run(r.gates, r.laps, bestRun(g.mission.id)); this.rec = null; this.doneT = 0; this.result = null; const b = this.run.best; this.rival = b?.ghost ? Ghost.unpack(b.ghost, r.gates[0].p) : null; }
    const armed = this.wasArmed && this.resets > 0; d.reset([p[0], p[1] + 0.05, p[2]], yaw); g.w.gather(p[0], p[2]); d.armed = armed; this.prev = [...d.p]; this.crashT = this.flipT = this.edgeT = this.bumped = 0; this.flipFrom = null; this.style?.crash(); this.feat?.tricks.reset(); g.link = g.video = 1; this.resets++; if (this.shadow) this.shadow.group.visible = false;
  }
  /** Top of whatever is under a point: ground, or the floor of a building. */
  private floor(x: number, y: number, z: number) { const { w } = this.g, g = w.ground(x, z); let t = 2; const a = [x, y, z], b = [x, g - 0.5, z]; if (b[1] >= a[1]) return g; for (const q of w.grid.near(x, z, 0.5)) { if (q.what === 'wire' || q.what === 'gate') continue; const h = rayBox(q, a, b); if (h !== null && h > 0 && h < t) t = h; } return t <= 1 ? Math.max(g, lerp(y, g - 0.5, t)) : g; }

  private speak(dt: number) { const l = this.coach.step(this.ask.say, this.ask.now, this.input, dt); if (l) this.onSay(l); this.ask = { say: null, now: false }; }
  update(dt: number) {
    this.dt = dt;    if (this.g.mission.group === 'lessons' && !this.g.director?.state) this.speak(dt); const { g } = this, d = g.drone, w = g.w; if (d.armed) this.flown += dt; this.bumped = Math.max(0, this.bumped - dt); d.soc = Math.max(d.soc, 0.75); d.eff.fill(1); if (d.armed) this.wasArmed = true; else if (!d.crashed && !this.flipFrom) this.wasArmed = false;
    // The link only ends where the map does
    const out = Math.max(Math.abs(d.p[0]), Math.abs(d.p[2])) - HALF, q = 1 - Math.max(0, Math.min(1, (out - 60) / 180)); g.video += (Math.max(0, Math.min(1, q + (Math.random() - 0.5) * 0.3 * (1 - q))) - g.video) * Math.min(1, dt * 7); g.link = Math.max(0.3, q); if (out > 60 && this.edgeT === 0) g.say('Edge of the map. Turn back', true); this.edgeT = out > 60 ? this.edgeT + dt : 0; if (out > 230) { this.reset('gate'); return; }
    if (d.impact && (d.impact as { speed: number }).speed > 1.2) this.bumped = 0.5;
    if (d.crashed) { if (!this.crashT) { this.style?.crash(); this.feat?.tricks.reset(); } if ((this.crashT += dt) > 1.1) { g.say(this.run?.last && !this.run.done ? `Back to ${this.run.gate > 1 ? `gate ${((this.run.gate - 1) % this.run.gates.length) + 1}` : 'the start gate'}` : 'Back on the pad'); this.reset('gate'); } return; }
    this.upright(dt); const s = this.sample(), done = this.run?.done; if (s.near < 1.35 && d.speed > 8 && !this.bumped) g.snd.whoosh(d.speed, this.beside); if (this.style) { const f = this.style; for (const t of this.gaps) { const n = t.def.name!, c = crossing(t, this.prev, d.p); if (!c || c.pass === 'missed' || (t.def.kind === 'dive' && c.pass !== 'through')) continue; const first = !this.found.has(n); f.add({ name: n, kind: `gap ${n}`, pts: first ? 500 : 250 }); if (first) { this.found.add(n); f.gaps = this.found.size; g.say(`New gap: ${n}  ${f.gaps}/${f.gapsOf}`); g.snd.beep(1900, 0.12); this.onGap(n); } } f.step(s, dt); }
    this.tricks = this.feat ? this.feat.tricks.step(s, dt) : []; if (this.run && !done) this.race(dt); if (this.run?.done) this.doneT += dt; this.prev = [...d.p]; this.follow(dt);
    const t = this.run?.target; this.gear?.show(t ? t.i : -1);
  }
  /** Which side the nearest thing is on, -1 left to 1 right */ private beside = 0;
  private sample(): Sample { const { g } = this, d = g.drone, c = g.w.collide(d.p[0], d.p[1], d.p[2], 1.6); if (c) { const R = d.matrix(); this.beside = -(c.n[0] * R[0] + c.n[1] * R[3] + c.n[2] * R[6]); } return { p: d.p, v: d.v, R: d.matrix(), w: d.w, agl: d.p[1] - g.w.ground(d.p[0], d.p[2]), near: c ? 1.6 - c.depth : 9, what: c?.what ?? '', touch: d.onGround || this.bumped > 0 }; }
  /** Lying on its back or side: spin the props backwards and hop it over, as a real one does. */
  private upright(dt: number) {
    const d = this.g.drone, R = d.matrix(); if (this.flipFrom) { const k = Math.min(1, (this.flipT += dt) / 0.45), e = k * k * (3 - 2 * k), a = this.flipFrom, y = Math.atan2(-R[2], -R[8]) + Math.PI, to = [0, Math.sin(y / 2), 0, Math.cos(y / 2)], s = a.q.reduce((n, v, i) => n + v * to[i], 0) < 0 ? -1 : 1, q = a.q.map((v, i) => v + (to[i] * s - v) * e), l = Math.hypot(...q) || 1; d.q = q.map((v) => v / l) as typeof d.q; d.p = [a.p[0], a.p[1] + 0.05 + Math.sin(k * Math.PI) * 0.22, a.p[2]]; d.v = [0, 0, 0]; d.w = [0, 0, 0]; if (k >= 1) { this.flipFrom = null; this.flipT = 0; } return; }
    this.flipT = R[4] < 0.45 && d.speed < 1.2 && (d.onGround || this.bumped > 0) ? this.flipT + dt : 0; if (this.flipT > 0.7) this.turtle();
  }
  turtle() { const d = this.g.drone; if (this.flipFrom || d.crashed) return; this.flipFrom = { p: [...d.p], q: [...d.q] }; this.flipT = 0; this.g.snd.click(); }
  /** The reset key: over on its back, flip it; otherwise back to the last gate or the pad. */
  again() { const d = this.g.drone; if (!d.crashed && d.onGround && d.matrix()[4] < 0.45) this.turtle(); else this.reset('gate'); }

  private race(dt: number) {
    const { g } = this, d = g.drone, r = this.run!, was = r.gate, e = r.step(this.prev, d.p, dt); if (r.running || e) { if (!this.rec) { this.rec = new Ghost(r.gates[0].p); } this.rec.record(r.t, d.p, d.q); }
    if (e === 'missed') { g.say(`Missed ${this.label(r.target!)}. Go back for it`, true); g.snd.missed(); } else if (e === 'back') g.say('Wrong way through', true); else if (e === 'through') { if (was && was % r.gates.length === 0) g.snd.lap(); else g.snd.gate(was); }
    if (e !== 'done') return; const par = g.mission.par, best = r.best?.t ?? null, record = best === null || r.t < best; this.result = { time: r.t, best, record, medal: par ? medalFor(par, r.t) : null, splits: r.splits, bestSplits: r.best?.splits ?? null }; g.snd.finish();
    if (record && g.mission.group === 'courses') { const b: Best = { t: r.t, splits: r.splits, ghost: this.rec?.pack() }; keepRun(g.mission.id, b); }
  }
  private label(t: Gate) { return t.def.name ?? (t.i ? `gate ${t.i + 1}` : 'the start gate'); }
  /** Your best run, flown beside you: the same quad, half there. */
  private follow(dt: number) {
    const r = this.run, w = this.g.w; if (!r || !this.rival) { if (this.shadow) this.shadow.group.visible = false; return; } const q = r.running ? this.rival.pose(r.t) : null; if (!q) { if (this.shadow) this.shadow.group.visible = false; return; }
    if (!this.shadow) { const a = AIRFRAMES.freestyle; this.shadow = new DroneModel(w.mats, 'freestyle', a.wheelbase, a.propD, true); w.scene.add(this.shadow.group); } const m = this.shadow, near = Math.hypot(q.p[0] - this.g.drone.p[0], q.p[1] - this.g.drone.p[1], q.p[2] - this.g.drone.p[2]) < 0.7; m.group.visible = !near; m.group.position.set(...q.p); m.group.quaternion.set(...q.q); this.spinAt = 1700; m.spin([this.spinAt, this.spinAt, this.spinAt, this.spinAt], dt, w.mats);
  }

  /** Director asks this about each step of a lesson: 0 to 1, and it picks the coach's line on the way. */
  skill(q: GoalDef, i: number, dt: number): number {
    const { g } = this, d = g.drone; if (this.goal !== q) { this.goal = q; this.mem = { t: 0, n: 0 }; } if (!q.skill || g.phase !== 'fly') return 0; if (d.crashed) { this.ask = { say: 'crashed', now: true }; return 0; }
    const R = d.matrix(), l = Math.hypot(R[2], R[8]) || 1, home = this.pad.p, eye: Eye = { p: d.p, v: d.v, agl: d.p[1] - g.w.ground(d.p[0], d.p[2]), up: R[4], nose: [-R[2] / l, 0, -R[8] / l], mode: d.mode, armed: d.armed, grounded: d.onGround, input: this.input, home, run: this.run, tricks: this.tricks, ground: g.w.ground }, a = SKILLS[q.skill](eye, q, this.mem, dt); void i;
    if (a.done < 1) this.ask = { say: a.say, now: !!a.now }; else { const l = a.say && this.coach.praise(a.say, this.input); if (l) this.onSay(l); } return a.done;
  }
  marks(): Mark[] {
    const { g } = this, o: Mark[] = [], r = this.run; if (r) { const a = r.target, b = r.after; if (a) o.push({ p: a.p, n: a.def.name ?? (r.gate === 0 ? 'Start' : r.gate === r.of - 1 ? 'Finish' : `Gate ${r.gate + 1}`), r: Math.min(a.w, a.tall, 5) / 2, spot: true }); if (b) o.push({ p: b.p, n: '', r: 0.8, spot: true }); }
    const D = g.director; if (D && !D.state) D.stage.goals.forEach((q, i) => { if (D.done[i] || q.kind !== 'skill') return; const at = q.at ?? (q.skill === 'land' ? [this.pad.p[0], this.pad.p[2]] : null); if (at) o.push({ p: [at[0], g.w.ground(at[0], at[1]) + (q.skill === 'land' ? 0.2 : q.up ?? 2), at[1]], n: q.mark ?? '', r: q.skill === 'land' ? 1.5 : 2, spot: true }); });
    if (this.style) for (const t of this.gaps) { const known = this.found.has(t.def.name!); if ((known || (t.def as GapDef & GateDef).shown) && Math.hypot(t.p[0] - g.drone.p[0], t.p[2] - g.drone.p[2]) < 220) o.push({ p: t.p, n: known ? t.def.name! : '?', r: Math.min(t.w, t.tall) / 2, spot: true }); } return o;
  }
  /** Seconds after the last thing is done before the results come up. */
  get over(): { win: boolean; text: string } | null {
    const { g } = this, D = g.director; if (D) { if (!D.state) { this.doneT = 0; return null; } if (!this.doneT) { if (this.coach.talking) { this.coach.wait(this.dt); return null; } this.onSay(this.coach.tell(g.mission.won!)); } return (this.doneT += this.dt) > 3.6 ? { win: true, text: g.mission.won ?? 'Lesson done.' } : null; }
    const c = this.result; if (!c || this.doneT < 2.6) return null; const b = c.best; return { win: true, text: c.record ? (b === null ? 'First time round. Now beat it.' : `New best, ${(b - c.time).toFixed(2)} s quicker.`) : `${(c.time - b!).toFixed(2)} s off your best.` };
  }
  /** Nose of the pad and the way it looks, for cameras */
  get way(): Vec3 { return heading(-this.pad.yaw * 180 / Math.PI); }
  dispose() { voice.stop?.(); if (this.style?.chain.length) this.style.bank(); this.gear?.dispose(); if (this.shadow) { this.g.w.scene.remove(this.shadow.group); this.shadow.group.traverse((o) => { (o as { geometry?: { dispose(): void } }).geometry?.dispose(); }); } }
}
