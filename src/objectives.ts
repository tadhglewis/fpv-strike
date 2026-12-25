import type { Game } from './game';
import type { Soldier } from './soldier';
import type { Unit } from './unit';
import type { GoalDef, StageDef } from './missions';
import { ambushLine, DECOY, line, MOMENTS, Net, type Line, type Moment, type Say } from './radio';
import type { VehicleKind } from './vehicles';
import type { Vec3 } from './physics';

export interface Mark { p: Vec3; n: string; r: number; friend?: boolean; spot?: boolean }
/** Out of the fight: a man who is dead or lying wounded. */
const gone = (s: Soldier) => !s.alive || s.down;
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Runs a mission in stages: what to do now, who turns up, what is said on the radio, and what ends it. */
export class Director {
  i = 0; t = 0; live = false; state: '' | 'win' | 'lose' = ''; why = ''; /** Goes up whenever the briefing changes, so the menus know to redraw */ version = 0;
  prog: number[] = []; done: boolean[] = []; private net = new Net(() => this.g.snd.radio()); private scanned = new Set<Unit>(); private gate = 0; private said = new Set<Moment>(); private calm = 0; private polled = 0; /** Soldiers who climbed into a helicopter */ boarded = 0;
  constructor(private g: Game, public stages: StageDef[]) { this.enter(0); }
  get stage() { return this.stages[this.i]; }
  get left() { const l = this.stage.limit; return l ? Math.max(0, l.s - this.t) : null; }
  units(tag?: string): Unit[] { return this.g.units.filter((u) => tag && (tag === 'enemy' ? !u.def.friend : tag === 'real' ? u.real : u.def.tag === tag)); }
  men(tag?: string): Soldier[] { return this.g.squad.filter((s) => tag && s.squad.tag === tag); }
  /** How many vehicles and soldiers with this tag are still in one piece, and how many there were. */
  tally(tag?: string) { const u = this.units(tag), m = this.men(tag); return { left: u.filter((x) => !x.out).length + m.filter((x) => !gone(x)).length, total: u.length + m.length }; }
  /** The dropper carries supplies instead of munitions while a delivery is wanted. */
  get supply() { return this.stage.goals.some((q, i) => q.kind === 'deliver' && !this.done[i]); }
  private at(q: GoalDef): Vec3 { const u = this.units(q.tag)[0], [x, z] = u ? [u.pos[0], u.pos[2]] : q.at!; return [x, this.g.w.ground(x, z) + (q.up ?? 2), z]; }

  private enter(i: number) {
    const s = this.stages[this.i = i], g = this.g; this.t = 0; this.prog = s.goals.map(() => 0); this.done = s.goals.map(() => false); this.gate = 0; this.version++;
    for (const t of s.spawn ?? []) g.reveal(t); for (const t of s.go ?? []) for (const u of this.units(t)) u.held = false;
    if (s.grant) { g.stock.strike += s.grant.strike ?? 0; g.stock.dropper += s.grant.dropper ?? 0; g.stock.reaper += s.grant.reaper ?? 0; }
    for (const t of s.move ?? []) for (const u of this.units(t)) if (!u.out) this.relocate(u);
    if (s.chase) { const to = this.units(s.chase.to)[0]; for (const u of this.units(s.chase.tag)) u.driveTo(to.pos); }
    this.net.clear(); for (const l of s.radio ?? []) this.say(l);
  }
  /** What is being said right now, and by whom */
  get line() { return this.net.now?.text ?? ''; } get who(): Line['who'] | null { return this.net.now?.who ?? null; }
  say(l: Say) { this.net.say(l); } hush(quiet = 0) { this.net.hush(quiet); }
  /** Something that was lying in wait has opened up on our people. */
  ambushed(k: VehicleKind) { this.say(ambushLine(k)); }
  /** A new drone is up: the clock starts with the first one, and a gate run begins again with each. */
  launched() { this.live = true; this.gate = 0; this.prog = this.prog.map((p, i) => this.stage.goals[i].kind === 'gates' ? 0 : p); }
  private finish(state: 'win' | 'lose', why = '') { if (!this.state) { this.state = state; this.why = why; } }
  private advance(then?: string) { const s = this.stage, id = then ?? s.next, n = id ? this.stages.findIndex((x) => x.id === id) : this.i + 1; if (id === 'win' || n >= this.stages.length || n < 0) this.finish('win'); else this.enter(n); }

  update(dt: number) {
    if (!this.live || this.state) return; const g = this.g, d = g.drone, fly = g.phase === 'fly' && (!!g.reaper || (d.armed && !d.crashed)); this.t += dt;
    this.net.update(dt);
    for (const l of g.mission.lose ?? []) { const n = l.how === 'wrecked' ? this.units(l.tag).filter((u) => !u.alive).length : l.how === 'arrived' ? this.units(l.tag).filter((u) => !u.out && u.arrived).length : this.units(l.tag).filter((u) => u.out).length + this.men(l.tag).filter((s) => !s.alive).length; if (n >= (l.count ?? 1)) return this.finish('lose', l.text); }
    const H = g.mission.homes; if (H?.fail !== undefined && this.homes.hit > H.fail) return this.finish('lose', 'Too many homes hit. People have to come back to these.');
    this.watch(dt); this.lift();
    const s = this.stage, need = s.goals.filter((q) => q.kind !== 'protect').length; let then: string | undefined;
    s.goals.forEach((q, i) => { if (this.done[i] || !this.check(q, i, dt, fly)) return; this.done[i] = true; this.version++; then ??= q.then; if (q.radio) this.say(q.radio); if (q.kind !== 'destroy' && q.kind !== 'arrive') { g.score += 100; g.snd.beep(1700, 0.12); } });
    const met = this.done.filter(Boolean).length; if (need && (s.any ? met > 0 : met >= need)) return this.advance(then);
    if (s.limit && this.t >= s.limit.s) { if (s.limit.fail) this.finish('lose', s.limit.fail); else this.advance(s.limit.next); return; }
    if (this.supply && g.stock.dropper <= 0 && !g.bombs.length && !(g.phase === 'fly' && g.type === 'dropper')) this.finish('lose', 'No droppers left to carry the supplies.');
  }
  /** Homes the player has damaged and brought down. What the enemy hits is left out. */
  homes = { hit: 0, lost: 0 }; private seen = { hit: 0, lost: 0 }; private mine = false;
  private count() { const w = this.g.w as { homes?: () => { total: number; hit: number; lost: number } }; return w.homes?.() ?? { total: 0, hit: 0, lost: 0 }; }
  /** Something has just gone off, and this is whose it was. Walls can take a moment to come down, so a home that falls later belongs to whoever hit one last. */
  struck(by: string) { if (!this.g.mission.homes) return; this.tallyHomes(); const n = this.count(), more = n.hit - this.seen.hit; if (more > 0) { this.mine = by === 'you'; if (this.mine) this.homes.hit += more; this.seen.hit = n.hit; this.version++; } this.tallyHomes(); }
  private tallyHomes() { const n = this.count(), more = n.lost - this.seen.lost; if (more > 0) { if (this.mine) this.homes.lost += more; this.seen.lost = n.lost; } }
  private hides = new Map<Unit, number>();
  /** Send a hidden vehicle to its next place. */
  private relocate(u: Unit) { const n = this.hides.get(u) ?? 0, p = u.def.move?.[n]; if (!p) return; this.hides.set(u, n + 1); u.driveTo([p[0], this.g.w.ground(p[0], p[1]), p[1]]); }
  /** Remarks on the fight as it goes, looked at twice a second. */
  private watch(dt: number) {
    this.calm += dt; if ((this.polled -= dt) > 0) return; this.polled = 0.5; if (this.g.mission.homes) this.tallyHomes(); if (this.net.busy) this.calm = Math.min(this.calm, 0); if (this.calm < 6) return; const g = this.g;
    const note = (m: Moment, yes: () => boolean) => { const l = g.mission.lines?.[m] ?? MOMENTS[m]; if (!l || !line(l).text || this.said.has(m) || !yes()) return false; this.said.add(m); this.calm = 0; this.say(l); return true; };
    const ours = g.units.filter((u) => u.def.friend && !u.def.fly), theirs = g.units.filter((u) => !u.def.friend && !u.def.fly);
    const R = g.reaper, risky = () => this.count().total > 0 && !this.homes.hit && g.phase === 'fly' && (!!R || theirs.some((u) => !u.out && flat(u.pos, g.drone.p) < 200));
    if (g.mission.homes && (note('ruin', () => this.homes.lost > 0) || note('homes', risky))) return;
    note('lost', () => ours.some((u) => u.out) && ours.some((u) => !u.out)) || note('down', () => g.squad.some((s) => s.squad.friend && s.alive && gone(s))) || note('bogged', () => theirs.some((u) => u.bogged && !u.out)) || note('bail', () => theirs.some((u) => u.abandoned && u.alive))
      || note('close', () => ours.length > 2 && theirs.some((u) => !u.out && u.def.wait && ours.some((o) => !o.out && flat(o.pos, u.pos) < 70)));
  }
  /** Wounded walk to a helicopter that has set down for them, and climb in. */
  private lift() {
    for (const u of this.g.units) { const f = u.def.fly; if (!f?.lifts || u.out) continue; const down = u.pos[1] - this.g.w.ground(u.pos[0], u.pos[2]) < 1.2 && !u.arrived;
      if (down) for (const s of this.men(f.lifts)) { if (s.out) continue; if (flat(s.pos, u.pos) > 6.5) { s.disarm(); s.goal = [u.pos[0], u.pos[2]]; s.pace = 'jog'; s.spot = null; continue; } this.g.squad.splice(this.g.squad.indexOf(s), 1); s.team.men = s.team.men.filter((m) => m !== s); s.dispose(); this.boarded++; this.version++; } }
  }
  private check(q: GoalDef, i: number, dt: number, fly: boolean): boolean {
    const g = this.g, d = g.drone;
    const look = (p: Vec3, r: number, hold: number) => { const R = g.reaper, near = fly && (R ? R.width < 170 && Math.hypot(R.aim[0] - p[0], R.aim[2] - p[2]) < 14 : Math.hypot(d.p[0] - p[0], d.p[1] - p[1], d.p[2] - p[2]) < r) && (!hold || g.w.sees(d.p, p)); if (!hold) return near; this.prog[i] = near ? this.prog[i] + dt / hold : Math.max(0, this.prog[i] - dt / hold); return this.prog[i] >= 1; };
    switch (q.kind) {
      case 'destroy': { const u = this.units(q.tag), m = this.men(q.tag); return u.length + m.length > 0 && !u.some((x) => x.falling) && u.filter((x) => !x.out).length + m.filter((x) => !gone(x)).length <= (q.leave ?? 0); }
      case 'arrive': { const u = this.units(q.tag).filter((x) => !x.out); return u.length > 0 && u.every((x) => x.arrived); }
      case 'find': {
        const all = this.units(q.tag); if (all.some((u) => u.real && u.out)) return true; const c = all.filter((u) => !u.out && !this.scanned.has(u)).sort((a, b) => flat(a.pos, d.p) - flat(b.pos, d.p))[0]; if (!c) return false;
        const [x, y, z] = c.centre; if (!look([x, y + 1.5, z], q.r ?? 40, q.hold ?? 2)) return false; this.prog[i] = 0; this.scanned.add(c); if (!c.real) { this.say(q.decoy ?? DECOY); g.snd.beep(600, 0.15); this.version++; } return c.real;
      }
      case 'scan': return look(this.at(q), q.r ?? 45, q.hold ?? 0);
      case 'reach': { const p = this.at(q); return fly && Math.hypot(d.p[0] - p[0], d.p[1] - p[1], d.p[2] - p[2]) < (q.r ?? 12); }
      // Motors may be off by now: being down, still and in one piece is what counts
      case 'land': { const p = this.at(q), hold = q.hold ?? 1, on = g.phase === 'fly' && !g.reaper && !d.crashed && d.onGround && d.speed < 0.6 && g.flightT > 1 && flat(d.p, p) < (q.r ?? 3); this.prog[i] = on ? this.prog[i] + dt / hold : 0; return this.prog[i] >= 1; }
      case 'gates': { const n = q.gates![this.gate]; if (!fly || !n) return false; if (Math.hypot(d.p[0] - n[0], d.p[1] - (g.w.ground(n[0], n[1]) + n[2]), d.p[2] - n[1]) < (q.r ?? 7)) { this.gate++; this.prog[i] = this.gate / q.gates!.length; g.snd.beep(1300 + this.gate * 90, 0.07); } return this.gate >= q.gates!.length; }
      case 'skill': return (this.prog[i] = g.flying?.skill(q, i, dt) ?? g.guide?.skill() ?? 0) >= 1;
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
  get safe() { return this.stage.goals.every((q, i) => this.done[i] || q.kind === 'arrive' || q.kind === 'protect') && !this.g.units.some((u) => u.def.ambush && !u.out && !u.held); }
  goalText(i: number) {
    const q = this.stage.goals[i]; if (this.done[i]) return q.text; if (q.kind === 'gates') return `${q.text} ${this.gate}/${q.gates!.length}`; if (q.kind === 'protect') { const c = this.tally(q.tag); return `${q.text} ${c.left}/${c.total}`; } if (this.prog[i] > 0) return `${q.text} ${Math.round(this.prog[i] * 100)}%`;
    if (q.kind === 'destroy') { const a = [...this.units(q.tag), ...this.men(q.tag)]; if (a.length > 1) return `${q.text} ${a.filter((x) => 'squad' in x ? gone(x) : x.out).length}/${a.length}`; } return q.text;
  }
  marks(): Mark[] {
    const o: Mark[] = [], add = (u: Unit) => o.push({ p: u.centre, n: u.name, r: u.model.radius, friend: u.def.friend });
    this.stage.goals.forEach((q, i) => { if (this.done[i]) return;
      if (q.kind === 'destroy') { this.units(q.tag).forEach((u) => { if (!u.out) add(u); }); this.men(q.tag).forEach((s) => { if (!gone(s)) o.push({ p: s.chest, n: '', r: 0.8 }); }); }
      else if (q.kind === 'find') this.units(q.tag).forEach((u) => { if (!u.out && !this.scanned.has(u)) o.push({ p: u.centre, n: 'Check', r: u.model.radius }); });
      else if (q.kind === 'gates') { for (const k of [0, 1]) { const n = q.gates![this.gate + k]; if (n) o.push({ p: [n[0], this.g.w.ground(n[0], n[1]) + n[2], n[1]], n: k ? '' : `Gate ${this.gate + 1}`, r: k ? 2.5 : q.r ?? 7, spot: true }); } }
      else if (q.kind === 'demolish') { const { map } = this.g.w.terrain; for (const b of map.buildings) if (b.tag === q.tag) { const h = (b.h ?? 5) / 2; o.push({ p: [b.x, this.g.w.ground(b.x, b.z) + h, b.z], n: q.mark ?? '', r: Math.max(b.w ?? 8, b.d ?? 8) / 2, spot: true }); } }
      else if (q.kind === 'scan' || q.kind === 'deliver' || q.kind === 'reach' || q.kind === 'land') o.push({ p: this.at(q), n: q.mark ?? '', r: q.kind === 'scan' ? 8 : q.r ?? (q.kind === 'land' ? 3 : 10), spot: true, friend: q.kind === 'deliver' }); });
    for (const u of this.g.units) if (u.def.friend && !u.out) add(u); for (const s of this.g.squad) if (s.squad.friend && s.alive) o.push({ p: s.chest, n: '', r: 0.8, friend: true }); return o;
  }
}
