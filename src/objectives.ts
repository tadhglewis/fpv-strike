import type { Game } from './game';
import type { Soldier } from './soldier';
import type { Unit } from './unit';
import type { P2 } from './maps';
import type { GoalDef, LoseDef, SquadDef, StageDef } from './missions';
import { ambushLine, DECOY, line, MOMENTS, Net, type Line, type Moment, type Say } from './radio';
import type { VehicleKind } from './vehicles';
import type { Vec3 } from './physics';

export interface Mark { p: Vec3; n: string; r: number; friend?: boolean; spot?: boolean; /** One of ours, lying wounded */ hurt?: boolean; /** Stands for a whole squad */ group?: boolean; /** Being shot at */ hot?: boolean }
/** People close together, as one mark for each bunch: far off, a squad is easier to find than a man. */
export function bunches<T extends { pos: ArrayLike<number> }>(list: T[], wide: number): T[][] { const out: T[][] = []; for (const s of list) { const b = out.find((o) => o.some((x) => Math.hypot(x.pos[0] - s.pos[0], x.pos[2] - s.pos[2]) < wide)); if (b) b.push(s); else out.push([s]); } return out; }
/** Out of the fight: a man who is dead or lying wounded. */
const gone = (s: Soldier) => !s.alive || s.down;
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** What headquarters sends when every drone is gone, what it takes off the score, and how often */
export const RESERVE = { drones: 2, price: 300, times: 3 };
/** What damaging somebody's home costs, and what bringing it down costs on top */
const HOME = { hit: 150, lost: 350 };
/** A helicopter that has let its troops out and got clear: from then on it is the troops that count */
const away = (u: Unit) => !!u.def.fly?.drops && u.arrived;
/** Runs a mission in stages: what to do now, who turns up, what is said on the radio, and what ends it. */
export class Director {
  i = 0; t = 0; live = false; state: '' | 'win' | 'lose' = ''; why = ''; /** Goes up whenever the briefing changes, so the menus know to redraw */ version = 0;
  prog: number[] = []; done: boolean[] = []; private net = new Net(() => this.g.snd.radio()); private scanned = new Set<Unit>(); private gate = 0; private said = new Set<Moment>(); private calm = 0; private polled = 0; /** Soldiers who climbed into a helicopter */ boarded = 0;
  constructor(private g: Game, public stages: StageDef[]) { this.enter(0); }
  get stage() { return this.stages[this.i]; }
  /** What to say when it is won */ get won() { return this.stage.won ?? this.g.mission.won; }
  get left() { const l = this.stage.limit; return l ? Math.max(0, l.s - this.t) : null; }
  units(tag?: string): Unit[] { return this.g.units.filter((u) => tag && (tag === 'enemy' ? !u.def.friend : tag === 'real' ? u.real : u.def.tag === tag)); }
  men(tag?: string): Soldier[] { return this.g.squad.filter((s) => tag && s.squad.tag === tag); }
  /** People with this tag who are sitting in a vehicle that picked them up */
  private aboard(tag?: string) { return this.g.units.reduce((a, u) => a + (tag && u.riders?.tag === tag && !u.out ? u.troops : 0), 0); }
  /** How many vehicles and soldiers with this tag are still in one piece, and how many there were. Counts troops still on their way in by helicopter. */
  tally(tag?: string) { const u = this.units(tag), m = this.men(tag), h = this.g.units.filter((x) => tag && x.def.fly?.drops === tag); return { left: u.filter((x) => !x.out && !away(x)).length + m.filter((x) => !gone(x)).length + h.reduce((a, x) => a + (x.out ? 0 : x.troops), 0) + this.aboard(tag), total: u.length + m.length + this.aboard(tag) + h.reduce((a, x) => a + (x.def.troops ?? 0) - x.landed, 0) }; }
  /** The dropper carries supplies instead of munitions while a delivery is wanted. */
  get supply() { return this.stage.goals.some((q, i) => q.kind === 'deliver' && !this.done[i]); }
  private at(q: GoalDef): Vec3 { const u = this.units(q.tag)[0], [x, z] = u ? [u.pos[0], u.pos[2]] : q.at!; return [x, this.g.w.ground(x, z) + (q.up ?? 2), z]; }

  private enter(i: number) {
    const s = this.stages[this.i = i], g = this.g; this.t = 0; this.prog = s.goals.map(() => 0); this.done = s.goals.map(() => false); this.gate = 0; this.version++;
    for (const t of s.spawn ?? []) g.reveal(t); for (const t of s.go ?? []) for (const u of this.units(t)) u.held = false;
    if (s.grant) { g.stock.strike += s.grant.strike ?? 0; g.stock.dropper += s.grant.dropper ?? 0; g.stock.reaper += s.grant.reaper ?? 0; }
    for (const t of s.move ?? []) for (const u of this.units(t)) if (!u.out) this.relocate(u);
    for (const c of s.chase ?? []) { const to = this.units(c.to)[0]; if (to) for (const u of this.units(c.tag)) if (!u.out) u.driveTo(to.pos); }
    for (const t of s.stop ?? []) for (const u of this.units(t)) u.held = true; if (s.truce) g.combat.truce(); for (const o of s.order ?? []) this.order(o.tag, o.to, o.via);
    this.net.clear(); for (const l of s.radio ?? []) this.say(l);
  }
  /** Send people somewhere else. Squads are told apart by their orders, so everyone in one gets the same new copy. */
  private order(tag: string, to: string | P2, via: P2[] = []) { const wreck = typeof to === 'string' ? this.units(to).find((u) => u.out) : null; if (wreck) to = [wreck.pos[0], wreck.pos[2]]; /* a wreck stays where it is */ const now = new Map<SquadDef, SquadDef>(); for (const m of this.men(tag)) { let q = now.get(m.squad); if (!q) { now.set(m.squad, q = { ...m.squad, attack: via[0] ?? to, on: via.length > 0 }); this.ways.delete(m.squad); if (via.length) this.ways.set(q, [...via.slice(1), to]); } m.squad = q; } for (const u of this.units(tag)) u.def = { ...u.def, attack: to }; for (const u of this.g.units) if (u.riders?.tag === tag) u.riders.attack = to; }
  private ways = new Map<SquadDef, (string | P2)[]>();
  /** A squad that has reached one corner is told the next. */
  private lead() { for (const [q, way] of this.ways) { const up = this.g.squad.filter((s) => s.squad === q && !s.out), p = q.attack; if (!way.length || !up.length || typeof p !== 'object') { this.ways.delete(q); continue; } if (up.some((s) => Math.hypot(s.pos[0] - p[0], s.pos[2] - p[1]) < 8)) { q.attack = way.shift(); q.on = way.length > 0; } } }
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
    for (const l of [...g.mission.lose ?? [], ...this.stage.lose ?? []]) { if (l.how === 'killed' && this.stage.goals.some((q, i) => q.kind === 'arrive' && q.tag === l.tag && this.done[i]) || (l.how === 'killed' && [...this.fetched].some((u) => u.def.takes?.fetch === l.tag))) continue; /* they got where they were going, and that was the job */ const n = l.how === 'wrecked' ? this.units(l.tag).filter((u) => !u.alive).length : l.how === 'arrived' ? this.settled(l) : this.units(l.tag).filter((u) => u.out).length + this.men(l.tag).filter((s) => l.how === 'gone' ? gone(s) : !s.alive).length; if (n >= (l.count ?? 1)) { if (!l.next) return this.finish('lose', l.text); if (l.cost) g.score -= l.cost; if (l.text) g.say(l.cost ? `${l.text} -${l.cost}` : l.text, true); return this.advance(l.next); } }
    this.watch(dt); this.load(dt); this.lift(); this.lead(); this.bolt(dt);
    const s = this.stage, need = s.goals.filter((q) => q.kind !== 'protect' && !q.extra).length; let then: string | undefined;
    s.goals.forEach((q, i) => { if (this.done[i] || !this.check(q, i, dt, fly)) return; this.done[i] = true; this.version++; then ??= q.then; if (q.radio) this.say(q.radio); if (q.kind !== 'destroy' && q.kind !== 'arrive' && q.kind !== 'board') { g.score += 100; g.snd.beep(1700, 0.12); } });
    const met = this.done.filter((x, i) => x && !s.goals[i].extra).length; if (need && (s.any ? met > 0 : met >= need)) return this.advance(then);
    if (s.limit && this.t >= s.limit.s) { if (s.limit.fail) this.finish('lose', s.limit.fail); else this.advance(s.limit.next); return; }
    if (this.supply && g.stock.dropper <= 0 && !(g.stock.sleigh > 0) && !g.bombs.length && !(g.phase === 'fly' && (g.type === 'dropper' || g.type === 'sleigh'))) this.finish('lose', 'No droppers left to carry the supplies.');
  }
  /** Homes the player has damaged and brought down. What the enemy hits is left out. They cost points and the medal, never the mission. */
  homes = { hit: 0, lost: 0 }; private seen = { hit: 0, lost: 0 }; private mine = false;
  private count() { const w = this.g.w as { homes?: () => { total: number; hit: number; lost: number } }; return w.homes?.() ?? { total: 0, hit: 0, lost: 0 }; }
  /** Something has just gone off, and this is whose it was. Walls can take a moment to come down, so a home that falls later belongs to whoever hit one last. */
  struck(by: string, p?: Vec3) { if (p) this.rouse(p); if (!this.g.mission.homes) return; const n = this.count(), more = n.hit - this.seen.hit; if (more > 0 || n.lost > this.seen.lost) this.mine = by === 'you'; if (more > 0) { if (this.mine) { this.homes.hit += more; this.charge(more * HOME.hit); } this.seen.hit = n.hit; this.version++; } this.tallyHomes(); }
  /** Those who were asleep until now, and when each gets going; those on foot who run for it, where to, and for how long */
  private woken = new Map<Unit, number>(); private scared = new Map<Soldier, { to: P2; t: number }>();
  private rouse(p: Vec3) {
    for (const u of this.g.units) if (u.held && !u.out && u.def.startle && !this.woken.has(u) && flat(u.pos, p) < u.def.startle) this.woken.set(u, 0.6 + Math.random() * 3);
    if (this.g.mission.free) for (const s of this.g.squad) { const d = flat(s.pos, p); if (gone(s) || s.squad.friend || d > 45 || this.scared.has(s)) continue; const a = Math.atan2(s.pos[0] - p[0], s.pos[2] - p[2]) + (Math.random() - 0.5) * 1.2, l = 22 + Math.random() * 16; this.scared.set(s, { to: [s.pos[0] + Math.sin(a) * l, s.pos[2] + Math.cos(a) * l], t: 4 + Math.random() * 3 }); }
  }
  private bolt(dt: number) {
    for (const [u, t] of this.woken) if (t > dt) this.woken.set(u, t - dt); else { u.held = false; this.woken.delete(u); }
    for (const [s, f] of this.scared) { if ((f.t -= dt) < 0 || gone(s) || flat(s.pos, [f.to[0], 0, f.to[1]]) < 2) { this.scared.delete(s); s.goal = null; continue; } s.goal = [...f.to]; s.pace = 'run'; s.spot = null; }
  }
  /** Points the homes have cost so far */ cost = 0;
  private there = new Map<Unit, number>(); private warned = new Set<LoseDef>();
  /** How many have been where they were going for long enough. Says so on screen when there are enough of them to lose by, with time left to stop them. */
  private settled(l: LoseDef) {
    const u = this.units(l.tag).filter((x) => !x.out && x.arrived), now = this.g.time; if (!l.after) return u.length; for (const x of u) if (!this.there.has(x)) this.there.set(x, now);
    if (u.length < (l.count ?? 1)) this.warned.delete(l); else if (!this.warned.has(l)) { this.warned.add(l); this.g.say(`They are there. ${l.after} s to stop them`, true); } return u.filter((x) => now - this.there.get(x)! >= l.after!).length;
  }
  /** Times two more drones have been sent because every one was used up */ sent = 0;
  /** Out of drones with a fight still on: two more turn up, at a price, a few times over. False when nobody sends any. */
  resupply() { const g = this.g; if (this.safe || this.state || this.sent >= RESERVE.times || !g.mission.drones.strike || !this.stage.goals.some((q, i) => q.kind === 'destroy' && !this.done[i])) return false; this.sent++; g.stock.strike += RESERVE.drones; g.score -= RESERVE.price; g.say(`${RESERVE.drones} more drones, -${RESERVE.price}`, true); return true; }
  private charge(n: number) { this.cost += n; this.g.score -= n; this.g.say(`You hit a home, -${n}`, true); }
  private tallyHomes() { const n = this.count(), more = n.lost - this.seen.lost; if (more > 0) { if (this.mine) { this.homes.lost += more; this.charge(more * HOME.lost); } this.seen.lost = n.lost; } }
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
    note('lost', () => ours.some((u) => u.out) && ours.some((u) => !u.out)) || note('down', () => g.squad.some((s) => s.squad.friend && s.alive && gone(s))) || note('bogged', () => theirs.some((u) => u.bogged && !u.out)) || note('bail', () => !g.combat?.over && theirs.some((u) => u.abandoned && u.alive))
      || note('close', () => ours.length > 2 && theirs.some((u) => !u.out && u.def.wait && ours.some((o) => !o.out && flat(o.pos, u.pos) < 70)));
  }
  /** He climbs in: gone from the field, until the vehicle lets him out again. */
  private climb(s: Soldier) { this.g.squad.splice(this.g.squad.indexOf(s), 1); s.team.men = s.team.men.filter((m) => m !== s); if (s.patient) { s.patient.helper = null; s.patient = null; } s.dispose(); this.version++; }
  private waited = new Map<Unit, number>();
  /** A truck at the end of its road loads people from the back, one after another, and drives them on. */
  private fetched = new Set<Unit>(); private held = new Set<Unit>(); private afoot = new Set<Unit>();
  /** The troops get off, run over to the other vehicle and bring out whoever is in it. True once they have them. */
  private fetch(u: Unit, q: { tag: string; to: P2; fetch?: string }, dt: number): boolean {
    const car = this.units(q.fetch)[0]; if (!q.fetch || this.fetched.has(u) || !car || car.out) return true; const up = this.men(q.tag).filter((m) => !m.out), t = (this.waited.get(u) ?? 0) + dt; this.waited.set(u, t);
    if (u.unloading && t < 30) return false; if (t < 15 && (u.troops > 0 || up.some((m) => m.ride))) return false;
    if (!up.length || t > 30 || up.some((m) => flat(m.pos, car.pos) < 5)) { this.g.combat.handOver(car, q.tag); this.fetched.add(u); this.waited.set(u, 0); for (const m of up) m.goal = null; return true; }
    for (const m of up) if (!m.duel && (!m.goal || t > (this.called.get(m) ?? -9) + 4)) { this.called.set(m, t); const l = flat(m.pos, car.pos) || 1; m.goal = [car.pos[0] + (m.pos[0] - car.pos[0]) / l * 3.2, car.pos[2] + (m.pos[2] - car.pos[2]) / l * 3.2]; m.pace = 'run'; m.spot = null; } return false;
  }
  private load(dt: number) {
    for (const u of this.g.units) {
      const q = u.def.takes; if (q?.fetch && u.out && !this.afoot.has(u)) { this.afoot.add(u); if (this.fetched.has(u)) this.order(q.tag, q.to); /* their ride is gone, so they walk */ } if (!q || u.out || u.held || !u.arrived || u.speed > 0.3 || (u.riders && !u.loading) || this.afoot.has(u) || !this.fetch(u, q, dt)) continue; u.loading = true; const t = (this.waited.get(u) ?? 0) + dt; this.waited.set(u, t); const s = Math.sin(u.yaw), c = Math.cos(u.yaw), back: P2 = [u.pos[0] + s * 4.6, u.pos[2] + c * 4.6];
      const left = this.men(q.tag).filter((m) => !m.out); for (const m of left) { if (m.duel || (m.patient && t < 20)) continue; const d = Math.hypot(m.pos[0] - back[0], m.pos[2] - back[1]); if (d > 60) continue; if (d > (m.yielded && t > 30 ? 12 : 1.7)) { if (!m.goal || t > (this.called.get(m) ?? -9) + 5) { this.called.set(m, t); m.goal = back; } /* told now and then, or he never gets round a wall */ m.pace = 'run'; m.spot = null; continue; } if (t < (this.next.get(u) ?? 0)) continue; this.next.set(u, t + 0.7); if (m.yielded) { this.held.add(u); u.hostage = true; this.climb(m); continue; } u.riders ??= { ...m.squad, mix: [], attack: q.to, on: false }; u.riders.mix!.push(m.kit.type); u.troops++; u.crew++; this.climb(m); }
      if ((u.troops > 0 || this.held.has(u)) && (t > 45 || !left.some((m) => m.squad !== u.riders && this.g.squad.includes(m)))) { u.loading = false; if (q.fetch) this.afoot.add(u); u.driveTo([q.to[0], this.g.w.ground(...q.to), q.to[1]]); for (const m of this.men(q.tag)) if (!m.out) m.goal = null; this.order(q.tag, q.to); }
    }
  }
  private next = new Map<Unit, number>(); private called = new Map<Soldier, number>();
  /** Wounded walk to a helicopter that has set down for them, and climb in. */
  private lift() {
    for (const u of this.g.units) { const f = u.def.fly; if (!f?.lifts || u.out) continue; const down = u.pos[1] - this.g.w.ground(u.pos[0], u.pos[2]) < 1.2 && !u.arrived;
      if (down) for (const s of this.men(f.lifts)) { if (s.out) continue; if (flat(s.pos, u.pos) > 6.5) { if (!f.soon) s.disarm(); s.goal = [u.pos[0], u.pos[2]]; s.pace = f.soon ? 'run' : 'jog'; s.spot = null; continue; } this.climb(s); this.boarded++; }
      if (down && f.soon && this.boarded && !this.men(f.lifts).some((s) => !s.out)) u.go = true; }
  }
  private check(q: GoalDef, i: number, dt: number, fly: boolean): boolean {
    const g = this.g, d = g.drone;
    const look = (p: Vec3, r: number, hold: number) => { const R = g.reaper, near = fly && (R ? R.width < 170 && Math.hypot(R.aim[0] - p[0], R.aim[2] - p[2]) < 14 : Math.hypot(d.p[0] - p[0], d.p[1] - p[1], d.p[2] - p[2]) < r) && (!hold || g.w.sees(d.p, p)); if (!hold) return near; this.prog[i] = near ? this.prog[i] + dt / hold : Math.max(0, this.prog[i] - dt / hold); return this.prog[i] >= 1; };
    switch (q.kind) {
      case 'destroy': { const n = this.tally(q.tag); return n.total > 0 && !this.units(q.tag).some((x) => x.falling) && n.left <= (q.leave ?? 0); }
      case 'arrive': { if (q.at) { const m = this.men(q.tag).filter((s) => !gone(s)), ride = this.g.units.filter((u) => u.riders?.tag === q.tag && !u.out && u.troops > 0); if (ride.some((u) => Math.hypot(u.pos[0] - q.at![0], u.pos[2] - q.at![1]) > (q.r ?? 25))) return false; return m.length + ride.length > 0 && m.filter((s) => Math.hypot(s.pos[0] - q.at![0], s.pos[2] - q.at![1]) > (q.r ?? 25)).length <= (q.leave ?? 0); } const u = this.units(q.tag).filter((x) => !x.out); return u.length > 0 && u.every((x) => x.immobile || (x.arrived && (!x.def.takes?.fetch || this.fetched.has(x))) || this.held.has(x)); /* one that cannot move is left where it is, or this would never end */ }
      case 'board': return this.units(q.tag).some((u) => !!u.riders && !u.loading);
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
  get safe() { return this.stage.goals.every((q, i) => this.done[i] || q.kind === 'arrive' || q.kind === 'protect' || q.kind === 'board') && !this.g.units.some((u) => u.def.ambush && !u.out && !u.held); }
  goalText(i: number) {
    const q = this.stage.goals[i]; if (this.done[i]) return q.text; if (q.kind === 'gates') return `${q.text} ${this.gate}/${q.gates!.length}`; if (q.kind === 'protect') { const c = this.tally(q.tag); return `${q.text} ${c.left}/${c.total}`; } if (this.prog[i] > 0) return `${q.text} ${Math.round(this.prog[i] * 100)}%`;
    if (q.kind === 'destroy') { const n = this.tally(q.tag); if (n.total > 1) return `${q.text} ${n.total - n.left}/${n.total}`; } return q.text;
  }
  marks(): Mark[] {
    const o: Mark[] = [], add = (u: Unit) => o.push({ p: u.centre, n: u.name, r: u.model.radius, friend: u.def.friend });
    this.stage.goals.forEach((q, i) => { if (this.done[i]) return;
      if (q.kind === 'destroy') { this.units(q.tag).forEach((u) => { if (!u.out && !away(u)) add(u); }); this.men(q.tag).forEach((s) => { if (!gone(s)) o.push({ p: s.chest, n: '', r: 0.8 }); }); }
      else if (q.kind === 'find') this.units(q.tag).forEach((u) => { if (!u.out && !this.scanned.has(u)) o.push({ p: u.centre, n: 'Check', r: u.model.radius }); });
      else if (q.kind === 'gates') { for (const k of [0, 1]) { const n = q.gates![this.gate + k]; if (n) o.push({ p: [n[0], this.g.w.ground(n[0], n[1]) + n[2], n[1]], n: k ? '' : `Gate ${this.gate + 1}`, r: k ? 2.5 : q.r ?? 7, spot: true }); } }
      else if (q.kind === 'demolish') { const { map } = this.g.w.terrain; for (const b of map.buildings) if (b.tag === q.tag) { const h = (b.h ?? 5) / 2; o.push({ p: [b.x, this.g.w.ground(b.x, b.z) + h, b.z], n: q.mark ?? '', r: Math.max(b.w ?? 8, b.d ?? 8) / 2, spot: true }); } }
      else if (q.kind === 'arrive' && q.at) o.push({ p: this.at({ ...q, tag: undefined }), n: q.mark ?? '', r: 8, spot: true, friend: true });
      else if (q.kind === 'scan' || q.kind === 'deliver' || q.kind === 'reach' || q.kind === 'land') o.push({ p: this.at(q), n: q.mark ?? '', r: q.kind === 'scan' ? 8 : q.r ?? (q.kind === 'land' ? 3 : 10), spot: true, friend: q.kind === 'deliver' }); });
    for (const u of this.g.units) if (u.def.friend && !u.out) add(u); for (const s of this.g.squad) if (s.squad.friend && s.alive) o.push({ p: s.chest, n: '', r: 0.8, friend: true, hurt: s.down });
    const squad = (men: Soldier[], n: string, friend: boolean) => { for (const b of bunches(men, friend ? 30 : 20)) { const at = (i: number) => b.reduce((a, s) => a + s.pos[i], 0) / b.length; o.push({ p: [at(0), Math.max(...b.map((s) => s.pos[1])) + 1.8, at(2)], n: `${n} ${b.length}`, r: 4, group: true, friend, hot: friend && b.filter((s) => s.supp > 0.35).length * 3 >= b.length }); } };
    squad(this.g.squad.filter((s) => s.squad.friend && !s.out && !s.ride), 'OURS', true); const foes = new Set(this.stage.goals.flatMap((q, i) => q.kind === 'destroy' && !this.done[i] ? this.men(q.tag).filter((s) => !s.out) : [])); squad([...foes], 'ENEMY', false); return o;
  }
}
