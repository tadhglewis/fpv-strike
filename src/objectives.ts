import type { Game, Soldier, Unit } from './game';
import type { GoalDef, StageDef } from './missions';
import type { Vec3 } from './physics';

export interface Mark { p: Vec3; n: string; r: number; friend?: boolean; spot?: boolean }
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Runs a mission in stages: what to do now, who turns up, what is said on the radio, and what ends it. */
export class Director {
  i = 0; t = 0; live = false; state: '' | 'win' | 'lose' = ''; why = ''; /** Goes up whenever the briefing changes, so the menus know to redraw */ version = 0;
  prog: number[] = []; done: boolean[] = []; line = ''; private lineT = 0; private queue: string[] = []; private scanned = new Set<Unit>(); private aim = new Map<Unit, number>(); private gate = 0;
  constructor(private g: Game, public stages: StageDef[]) { this.enter(0); }
  get stage() { return this.stages[this.i]; }
  get left() { const l = this.stage.limit; return l ? Math.max(0, l.s - this.t) : null; }
  units(tag?: string): Unit[] { return this.g.units.filter((u) => tag && (tag === 'enemy' ? !u.def.friend : tag === 'real' ? u.real : u.def.tag === tag)); }
  men(tag?: string): Soldier[] { return this.g.squad.filter((s) => tag && s.squad.tag === tag); }
  /** The dropper carries supplies instead of munitions while a delivery is wanted. */
  get supply() { return this.stage.goals.some((q, i) => q.kind === 'deliver' && !this.done[i]); }
  private at(q: GoalDef): Vec3 { const u = this.units(q.tag)[0], [x, z] = u ? [u.pos[0], u.pos[2]] : q.at!; return [x, this.g.w.ground(x, z) + 2, z]; }

  private enter(i: number) {
    const s = this.stages[this.i = i], g = this.g; this.t = 0; this.prog = s.goals.map(() => 0); this.done = s.goals.map(() => false); this.gate = 0; this.version++;
    for (const t of s.spawn ?? []) g.reveal(t); for (const t of s.go ?? []) for (const u of this.units(t)) u.held = false;
    if (s.grant) { g.stock.strike += s.grant.strike ?? 0; g.stock.dropper += s.grant.dropper ?? 0; g.stock.reaper += s.grant.reaper ?? 0; }
    if (s.chase) { const to = this.units(s.chase.to)[0]; for (const u of this.units(s.chase.tag)) u.driveTo(to.pos); }
    for (const l of s.radio ?? []) this.say(l);
  }
  say(l: string) { this.queue.push(l); }
  /** A new drone is up: the clock starts with the first one, and a gate run begins again with each. */
  launched() { this.live = true; this.gate = 0; this.prog = this.prog.map((p, i) => this.stage.goals[i].kind === 'gates' ? 0 : p); }
  private finish(state: 'win' | 'lose', why = '') { if (!this.state) { this.state = state; this.why = why; } }
  private advance(then?: string) { const s = this.stage, id = then ?? s.next, n = id ? this.stages.findIndex((x) => x.id === id) : this.i + 1; if (id === 'win' || n >= this.stages.length || n < 0) this.finish('win'); else this.enter(n); }

  update(dt: number) {
    if (!this.live || this.state) return; const g = this.g, d = g.drone, fly = g.phase === 'fly' && (!!g.reaper || (d.armed && !d.crashed)); this.t += dt; this.lineT -= dt;
    if (this.lineT <= 0) { this.line = this.queue.shift() ?? ''; if (this.line) { this.lineT = Math.max(3.4, this.line.length * 0.068); g.snd.radio(); } }
    // Anyone caught in an ambush gets a few seconds of warning, then takes hits until the ambush is cleared
    for (const a of g.units) { const m = a.def.ambush; if (!m || !a.alive || a.held) continue; const v = this.units(m.tag).find((u) => u.alive && !u.arrived && flat(u.pos, a.pos) < m.r); if (!v) { this.aim.delete(a); continue; } const t0 = this.aim.get(a) ?? 0, t = t0 + dt; this.aim.set(a, t); if (t0 === 0) this.say(`${v.name} is under fire from the ${a.name.toLowerCase()}!`); if (Math.floor(t / 5) > Math.floor(t0 / 5)) g.fireAt(a, v); }
    for (const l of g.mission.lose ?? []) { const n = l.how === 'arrived' ? this.units(l.tag).filter((u) => u.alive && u.arrived).length : this.units(l.tag).filter((u) => !u.alive).length + this.men(l.tag).filter((s) => !s.alive).length; if (n >= (l.count ?? 1)) return this.finish('lose', l.text); }
    const s = this.stage; let then: string | undefined;
    s.goals.forEach((q, i) => { if (this.done[i] || !this.check(q, i, dt, fly)) return; this.done[i] = true; this.version++; then ??= q.then; if (q.radio) this.say(q.radio); if (q.kind !== 'destroy' && q.kind !== 'arrive') { g.score += 100; g.snd.beep(1700, 0.12); } });
    if (s.goals.length && (s.any ? this.done.some(Boolean) : this.done.every(Boolean))) return this.advance(then);
    if (s.limit && this.t >= s.limit.s) { if (s.limit.fail) this.finish('lose', s.limit.fail); else this.advance(s.limit.next); return; }
    if (this.supply && g.stock.dropper <= 0 && !g.bombs.length && !(g.phase === 'fly' && g.type === 'dropper')) this.finish('lose', 'No droppers left to carry the supplies.');
  }
  private check(q: GoalDef, i: number, dt: number, fly: boolean): boolean {
    const g = this.g, d = g.drone;
    const look = (p: Vec3, r: number, hold: number) => { const R = g.reaper, near = fly && (R ? R.width < 170 && Math.hypot(R.aim[0] - p[0], R.aim[2] - p[2]) < 14 : Math.hypot(d.p[0] - p[0], d.p[1] - p[1], d.p[2] - p[2]) < r) && (!hold || g.w.sees(d.p, p)); if (!hold) return near; this.prog[i] = near ? this.prog[i] + dt / hold : Math.max(0, this.prog[i] - dt / hold); return this.prog[i] >= 1; };
    switch (q.kind) {
      case 'destroy': { const u = this.units(q.tag), m = this.men(q.tag); return u.length + m.length > 0 && u.every((x) => !x.alive && !x.falling) && m.every((x) => !x.alive); }
      case 'arrive': { const u = this.units(q.tag).filter((x) => x.alive); return u.length > 0 && u.every((x) => x.arrived); }
      case 'find': {
        const all = this.units(q.tag); if (all.some((u) => u.real && !u.alive)) return true; const c = all.filter((u) => u.alive && !this.scanned.has(u)).sort((a, b) => flat(a.pos, d.p) - flat(b.pos, d.p))[0]; if (!c) return false;
        const [x, y, z] = c.centre; if (!look([x, y + 1.5, z], q.r ?? 40, q.hold ?? 2)) return false; this.prog[i] = 0; this.scanned.add(c); if (!c.real) { this.say(q.decoy ?? 'Not that one. Keep looking.'); g.snd.beep(600, 0.15); this.version++; } return c.real;
      }
      case 'scan': return look(this.at(q), q.r ?? 45, q.hold ?? 0);
      case 'gates': { const n = q.gates![this.gate]; if (!fly || !n) return false; if (Math.hypot(d.p[0] - n[0], d.p[1] - (g.w.ground(n[0], n[1]) + n[2]), d.p[2] - n[1]) < (q.r ?? 7)) { this.gate++; this.prog[i] = this.gate / q.gates!.length; g.snd.beep(1300 + this.gate * 90, 0.07); } return this.gate >= q.gates!.length; }
      case 'demolish': { const up = g.w.standing(q.tag!), to = q.to ?? 0.3; this.prog[i] = Math.min(up > to ? 0.99 : 1, (1 - up) / (1 - to)); return up <= to; }
      default: return false;
    }
  }
  /** Supplies have come down at p. */
  landed(p: Vec3) {
    let miss = 1e9; for (const [i, q] of this.stage.goals.entries()) { if (q.kind !== 'deliver' || this.done[i]) continue; const m = flat(this.at(q), p); if (m < (q.r ?? 10)) { this.done[i] = true; this.version++; this.g.score += 200; this.g.say('Supplies on target'); if (q.radio) this.say(q.radio); return; } miss = Math.min(miss, m); }
    if (miss < 1e9) this.g.say(`Supplies missed by ${Math.round(miss)} m`, true);
  }
  /** No drones left, but nothing more to do than wait for friends who are out of danger. */
  get safe() { return this.stage.goals.every((q, i) => this.done[i] || q.kind === 'arrive') && !this.g.units.some((u) => u.def.ambush && u.alive && !u.held); }
  goalText(i: number) {
    const q = this.stage.goals[i]; if (this.done[i]) return q.text; if (q.kind === 'gates') return `${q.text} ${this.gate}/${q.gates!.length}`; if (this.prog[i] > 0) return `${q.text} ${Math.round(this.prog[i] * 100)}%`;
    if (q.kind === 'destroy') { const a = [...this.units(q.tag), ...this.men(q.tag)]; if (a.length > 1) return `${q.text} ${a.filter((x) => !x.alive).length}/${a.length}`; } return q.text;
  }
  marks(): Mark[] {
    const o: Mark[] = [], add = (u: Unit) => o.push({ p: u.centre, n: u.name, r: u.model.radius, friend: u.def.friend });
    this.stage.goals.forEach((q, i) => { if (this.done[i]) return;
      if (q.kind === 'destroy') { this.units(q.tag).forEach((u) => { if (u.alive) add(u); }); this.men(q.tag).forEach((s) => { if (s.alive) o.push({ p: s.chest, n: '', r: 0.8 }); }); }
      else if (q.kind === 'find') this.units(q.tag).forEach((u) => { if (u.alive && !this.scanned.has(u)) o.push({ p: u.centre, n: 'Check', r: u.model.radius }); });
      else if (q.kind === 'gates') { for (const k of [0, 1]) { const n = q.gates![this.gate + k]; if (n) o.push({ p: [n[0], this.g.w.ground(n[0], n[1]) + n[2], n[1]], n: k ? '' : `Gate ${this.gate + 1}`, r: k ? 2.5 : q.r ?? 7, spot: true }); } }
      else if (q.kind === 'demolish') { const { map } = this.g.w.terrain; for (const b of map.buildings) if (b.tag === q.tag) { const h = (b.h ?? 5) / 2; o.push({ p: [b.x, this.g.w.ground(b.x, b.z) + h, b.z], n: q.mark ?? '', r: Math.max(b.w ?? 8, b.d ?? 8) / 2, spot: true }); } }
      else if (q.kind === 'scan' || q.kind === 'deliver') o.push({ p: this.at(q), n: q.mark ?? '', r: q.kind === 'deliver' ? q.r ?? 10 : 8, spot: true, friend: q.kind === 'deliver' }); });
    for (const u of this.g.units) if (u.def.friend && u.alive) add(u); for (const s of this.g.squad) if (s.squad.friend && s.alive) o.push({ p: s.chest, n: '', r: 0.8, friend: true }); return o;
  }
}
