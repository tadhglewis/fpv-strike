import { footpath } from './footpath';
import * as THREE from 'three';
import type { Game } from './game';
import type { Vec3 } from './physics';
import type { P2 } from './maps';
import type { SquadDef } from './missions';
import type { VehicleKind as Kind } from './vehicles';
type VehicleKind = Kind;
import { EYES, REACH, Soldier, type Stance } from './soldier';
import type { SoldierType } from './soldier-kit';
import { watchFor, type Exit, type Unit } from './unit';
import { rayBox, sphereBox, type Box } from './kit';
import { clamp, rng } from './noise';

// Who shoots at whom. Both sides look for each other, take cover, fire, pull their wounded back and give up.
// The rules are plain functions at the top, so they can be tested without a picture; the class below applies them.

// ---------------------------------------------------------------- rules

/** Chance of noticing somebody in one look. `off` is the angle from where the watcher faces. */
export function notice(o: { dist: number; off: number; vehicle?: boolean; firing?: boolean; moving?: boolean; low?: boolean; alert?: boolean }): number {
  if (o.dist < 7) return 1; /* footsteps */ let far = o.vehicle ? 260 : 125; if (o.firing) far *= 1.7; if (o.moving) far *= 1.25; if (o.low) far *= 0.55; if (o.alert) far *= 1.35; far *= o.off < 1 ? 1 : o.off < 1.9 ? 0.6 : o.firing ? 0.45 : 0.14;
  return o.dist > far ? 0 : clamp(1.25 * (1 - o.dist / far) + 0.12, 0, 1);
}
/** Chance that one rifle round finds a man. `guard` is how much of him shows: 1 in the open, less behind cover. */
export function rifleHit(o: { dist: number; guard: number; running?: boolean; prone?: boolean; supp?: number; moving?: boolean; marksman?: boolean }): number {
  return ((o.marksman ? 0.16 : 0.05) / (1 + (o.dist / (o.marksman ? 120 : 45)) ** 2) + 0.3 * Math.exp(-o.dist / 7)) * o.guard * (o.running ? 0.55 : 1) * (o.prone ? 0.5 : 1) * (1 - 0.75 * clamp(o.supp ?? 0, 0, 1)) * (o.moving ? 0.25 : 1);
}
/** Chance that a rocket aimed by eye, or a tank shell, hits a vehicle. */
export function shellHit(kind: 'shell' | 'rocket', dist: number, moving = false) { return clamp((kind === 'shell' ? 0.86 - dist / 620 : 0.8 - dist / 260) * (moving ? 0.7 : 1), 0.06, 0.9); }
export type Fire = 'shell' | 'rocket' | 'cannon' | 'heavy' | 'mg' | 'rifle';
/** What a hit does to a vehicle, 1 being all of it. `along`: 1 from straight behind, -1 from straight ahead. The numbers are smaller than for the player's weapons, who is meant to decide the battle. */
export function vehicleHit(fire: Fire, kind: VehicleKind, along: number): number {
  const tank = kind === 'tank'; if (kind === 'ammo' || kind === 'fueltank') return 0;
  if (fire === 'shell') return tank ? (along < -0.55 ? 0.24 : along > 0.55 ? 0.65 : 0.48) : kind === 'carrier' ? 0.9 : 0.55;
  if (fire === 'rocket') return tank ? (along < -0.55 ? 0.12 : along > 0.55 ? 0.5 : 0.34) : kind === 'carrier' ? 0.9 : kind === 'apc' ? 0.45 : 0.5;
  if (tank || kind === 'howitzer') return 0; if (kind === 'apc' || kind === 'carrier') return fire === 'cannon' ? 0.014 : fire === 'heavy' ? 0.004 : 0;
  return { cannon: 0.035, heavy: 0.045, mg: 0.004, rifle: 0.0015 }[fire];
}
const WORTH: Partial<Record<VehicleKind, number>> = { tank: 1, carrier: 0.85, apc: 0.8, flak: 0.8, rockets: 0.75, heli: 0.7, howitzer: 0.6, truck: 0.5, jammer: 0.4 };
export interface Candidate { kind: VehicleKind | 'man'; dist: number; /** It is aiming back, or carries a launcher */ danger?: boolean; seen: boolean; current?: boolean; air?: boolean }
/** Which of these a vehicle should shoot at, or -1. Armour first for a tank, thin skins and men for machine guns, aircraft for flak. */
export function chooseTarget(kind: VehicleKind, list: Candidate[], range: number): number {
  let best = -1, top = 0; list.forEach((c, i) => {
    if (!c.seen || c.dist > range) return; let v = c.kind === 'man' ? 0.3 : WORTH[c.kind] ?? 0; if (!v) return;
    if (kind === 'apc' || kind === 'carrier' || kind === 'flak') { if (c.kind === 'tank' || c.kind === 'howitzer') v = 0.05; else if (c.kind === 'man') v = 0.55; } if (kind === 'flak' && c.air) v = 2; if (kind !== 'flak' && c.air) v *= 0.3;
    v *= 1.25 - 0.75 * c.dist / range; if (c.danger) v *= 1.4; if (c.current) v *= 1.3; if (v > top) { top = v; best = i; } });
  return best;
}
/** Whether a squad keeps its nerve. Men without a launcher do not stand up to armour close by. */
export function morale(o: { start: number; up: number; armour: number; launchers: number; support?: boolean; /** Somebody is still giving orders */ leader?: boolean }): 'hold' | 'break' {
  if (o.up <= 0) return 'hold'; if (o.start >= 3 && o.up / o.start < (o.leader ? 0.28 : 0.4)) return 'break'; if (o.armour < 45 && !o.launchers && !o.support) return 'break'; return 'hold';
}
export interface Mate { x: number; z: number; out: boolean; supp: number; busy: boolean; type?: SoldierType }
/** Who runs out for a wounded man: the medic if he can, or the nearest who is free and not pinned, as long as somebody is left to cover him. -1 for nobody. */
export function pickRescuer(at: P2, mates: Mate[], fighting: boolean): number {
  const free = mates.filter((m) => !m.out && !m.busy).length; if (free < (fighting ? 2 : 1)) return -1; let best = -1, d = 45; mates.forEach((m, i) => { if (m.out || m.busy || m.supp > 0.55) return; const q = Math.hypot(m.x - at[0], m.z - at[1]) + (m.type === 'at' || m.type === 'gunner' ? 12 : m.type === 'medic' ? -25 : 0); if (q < d) { d = q; best = i; } }); return best;
}
/** Whether a man is in the cover he was sent to, or at the corner of it he fires from. */
export const atSpot = (p: ArrayLike<number>, s: { at: P2; out: P2 }) => [s.at, s.out].some((q) => Math.hypot(p[0] - q[0], p[2] - q[1]) < 1.2);
/** Metres within which a man drops what he is doing and fights whoever is in front of him, and within which he goes for him with a knife */
export const CLOSE = 20, KNIFE = 6;
/** Chance in a second that he draws a knife instead of shooting: only right up close, and gladly with an empty magazine. */
export const drawsKnife = (dist: number, empty: boolean) => (dist > KNIFE ? 0 : dist < 2.2 ? 3 : empty ? 2.5 : 0.35);
/** Chance that a stab gets through. From behind there is hardly a defence, and a man already on the ground has little. */
export const stabHit = (behind: boolean, low: boolean) => (behind ? 0.92 : low ? 0.8 : 0.58);
/** Half a squad runs while the other half shoots, then they swap. */
export const bounding = (i: number, phase: number) => (i + phase) % 2 === 0;
/** Whose doing a hit was */
export type By = 'you' | 'ours' | 'theirs';
/** Whether a vehicle that has just been put out of action counts for the player: once, and only when it was his doing. */
export const credited = (by: By | null, out: boolean, counted: boolean) => out && !counted && by === 'you';
/** How far the point where flak bursts is from the drone: it was aimed where a steady flyer would be by now. */
export function flakMiss(at: Vec3, aimed: Vec3) { return Math.hypot(at[0] - aimed[0], at[1] - aimed[1], at[2] - aimed[2]); }
/** How close a round has to pass to hurt the drone. Hard turning, in m/s of speed changed a second, throws the gunner off. */
export const flakReach = (shell: boolean, turning: number) => (shell ? 0.85 : 0.4) / (1 + (turning / 14) ** 2);
/** Where something will be after t seconds if it does not turn. */
export const lead = (p: ArrayLike<number>, v: ArrayLike<number>, t: number): Vec3 => [p[0] + v[0] * t, p[1] + v[1] * t, p[2] + v[2] * t];
/** Metres at which a flak crew can find a small drone at all */
export const flakSight = (night: boolean) => (night ? 220 : 300);
/** Seconds a flak crew needs to find a drone in plain view: long far away, longer in the dark or behind their backs, and short once they have been shooting at it. */
export function flakSpot(dist: number, night: boolean, behind: boolean, roused: boolean) { return (0.7 + 3.3 * (dist / 300) ** 1.4) * (night ? 1.6 : 1) * (behind ? 1.8 : 1) * (roused ? 0.4 : 1); }
/** How widely flak strays round the point it is aimed at, in metres: by distance, wild for the first second or two, and never perfect against something this small. */
export const flakStray = (dist: number, tracking: number, night: boolean) => (dist * 0.018 + 3 + 5 * Math.exp(-tracking / 1.2)) * (night ? 1.25 : 1);
/** The same for the machine gun on a carrier. Its rounds have to touch the drone, so it is dangerous close up and to anyone who flies at it for long. */
export const gunStray = (dist: number, tracking: number) => dist * 0.022 + 0.8 + 4 * Math.exp(-tracking / 1.5);
/** Chance that one burst of flak finds the Reaper, which cannot dodge like a drone but can bank away. */
export const reaperHit = (dist: number, bank: number) => 0.42 * clamp(1.35 - dist / 1500, 0, 1) * (Math.abs(bank) > 0.6 ? 0.35 : 1);

// ---------------------------------------------------------------- the battle

type Thing = Soldier | Unit;
const isMan = (t: Thing): t is Soldier => t instanceof Soldier, isKind = (u: Unit, k: VehicleKind) => (u.def.kind as VehicleKind) === k;
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const dist3 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** A place to fight from: crouched at `at` nothing gets through, and from `out` he can fire. `guard`: share of him that shows while he fires. */
export interface Spot { at: P2; out: P2; hide: Stance; fire: Stance; guard: number }
interface Contact { t: number; p: Vec3 }
/** The men who came as one squad, and what they know. */
export class Team {
  men: Soldier[] = []; start = 0; contacts = new Map<Thing, Contact>(); /** Last time anyone saw or heard the enemy */ last = -99; heard: Vec3 | null = null; mode: 'hold' | 'break' = 'hold'; until = 0; phase = 0; phaseT = 0; next = 0; /** Middle of the men still up */ at: P2; home: P2; /** Lying in ambush */ quiet = false; /** What they are trying now, since when, where that is, and what the flankers head for */ plan: Plan = 'hold'; planT = -99; aim: P2 | null = null; side: P2 | null = null; /** Last time the fight moved on */ moved = -99; /** When men went down */ falls: number[] = []; nadeT = -99;
  constructor(public ours: boolean, x: number, z: number) { this.at = [x, z]; this.home = [x, z]; }
  get up() { let n = 0; for (const m of this.men) if (!m.out) n++; return n; }
  /** Rough middle of where the enemy is, the nearest counting most */
  threat(now: number): Vec3 | null { let x = 0, y = 0, z = 0, w = 0; for (const [t, c] of this.contacts) { if (t.out || now - c.t > 25) continue; const k = 1 / (20 + Math.hypot(c.p[0] - this.at[0], c.p[2] - this.at[1])) ** 2; x += c.p[0] * k; y += c.p[1] * k; z += c.p[2] * k; w += k; } return w ? [x / w, y / w, z / w] : now - this.last < 15 ? this.heard : null; }
}
/** What a vehicle's gunner is up to. big: seconds to the next main gun shot. gap: seconds to the next round. since: when the target was last in sight. */
interface Gun { t: number; burst: number; big: number; gap: number; next: number; target: Thing | 'drone' | 'reaper' | null; since: number; sprung: number; at: Vec3 | null; off: number; hitT: number; from: Vec3 | null; /** Flak: how nearly it has found the drone, 0 to 1, when it last looked, and when it found it and lost it */ heed: number; looked: number; found: number; lost: number; /** Squads made of those who climbed out, and how many did */ fight?: SquadDef; crew?: SquadDef; freed: number }
interface Shell { fire: 'shell' | 'rocket' | 'arty'; p: Vec3; a: Vec3; b: Vec3; t: number; T: number; to: Unit | null; by: By; from: Vec3; high: number; smoke: number; mesh: THREE.Object3D | null; /** It flies on past what it was aimed at, and out of sight if nothing stops it */ past?: boolean }
interface Puff { t: number; at: Vec3; kind: 'drone' | 'round' | 'show' | 'hit' }
/** Machine-gun and cannon habits: rounds a second, rounds in a burst, seconds between bursts, reach, spread in radians */
const AUTO: Partial<Record<VehicleKind, { rate: number; burst: number; rest: number; reach: number; spread: number; fire: 'mg' | 'heavy' | 'cannon' }>> = { carrier: { rate: 8, burst: 10, rest: 1.7, reach: 300, spread: 0.01, fire: 'heavy' }, tank: { rate: 11, burst: 9, rest: 2.8, reach: 240, spread: 0.013, fire: 'mg' }, apc: { rate: 9, burst: 9, rest: 1.9, reach: 280, spread: 0.011, fire: 'heavy' }, flak: { rate: 15, burst: 24, rest: 1.7, reach: 420, spread: 0.012, fire: 'cannon' } };
const MAIN: Partial<Record<VehicleKind, { reload: number; reach: number }>> = { tank: { reload: 8, reach: 430 }, howitzer: { reload: 11, reach: 520 } };
const SALVO = 24;

/** What the squad as a whole is up to */
export type Plan = 'hold' | 'push' | 'flank' | 'back' | 'help';
/** What somebody is worth in a fight, one rifleman being 1. Anyone being shot at hard is worth half; armour counts for less against people who brought launchers. */
export function weight(o: { kind: VehicleKind | 'man'; type?: SoldierType; supp?: number; launchers?: number }): number {
  if (o.kind !== 'man') { const v = ({ tank: 9, apc: 5, carrier: 5, flak: 3 } as Partial<Record<VehicleKind, number>>)[o.kind] ?? 0; return o.launchers ? v * 0.55 : v; }
  return (o.type === 'gunner' ? 1.7 : o.type === 'at' || o.type === 'marksman' ? 1.2 : o.type === 'crew' ? 0.3 : o.type === 'medic' ? 0.6 : 1) * ((o.supp ?? 0) > 0.7 ? 0.5 : 1);
}
/**
 * What a sensible leader does next, knowing the whole fight round him. us and them: what both sides are worth here, vehicles and neighbours included.
 * room: metres he may still go forward. stale: seconds the fight has stood still. lost: men down in the last quarter minute. busy: a squad beside this one is on the move, so this one covers it.
 * need: metres to people or a vehicle the mission depends on, when the enemy is close to them.
 */
export function plan(o: { men: number; us: number; them: number; dist: number; supp: number; room: number; stale: number; lost: number; orders?: boolean; armour?: boolean; busy?: boolean; need?: number }): Plan {
  const odds = o.us / Math.max(0.6, o.them); if (o.need !== undefined && o.need > 22 && o.supp < 0.7) return 'help';
  if (o.need === undefined && o.them && o.dist > 20 /* any nearer and turning your back is worse */ && o.dist < 80 && (odds < 0.45 || (odds < 0.9 && (o.supp > 0.7 || o.lost > 1)))) return 'back'; if (o.supp > 0.55 || o.armour || o.busy) return 'hold';
  if (o.men >= 4 && o.them && o.stale > 18 && odds >= 1 && o.dist > 18 && o.dist < 110 && (o.room > 8 || o.orders)) return 'flank';
  return !o.orders && o.room > 8 && o.dist > 26 && (o.them ? odds >= 1.4 : o.stale > 14) ? 'push' : 'hold';
}
/** Whether a grenade is worth it: he is behind something or there are several of them, it can be reached, and none of ours is close to where it lands. */
export const worthGrenade = (o: { dist: number; hidden: boolean; bunch: number; own: number }) => o.dist > 9 && o.dist < 34 && o.own > 9 && (o.hidden || o.bunch > 1);
/** The throw that brings it there in T seconds */
export const lob = (a: ArrayLike<number>, b: ArrayLike<number>, T: number): Vec3 => [(b[0] - a[0]) / T, (b[1] - a[1]) / T + 4.9 * T, (b[2] - a[2]) / T];

/** Two men with knives. t: seconds since they came together, or since the last thrust */
interface Duel { a: Soldier; b: Soldier; t: number; met: boolean; done: boolean; since: number; behind: boolean }

export class Combat {
  teams: Team[] = []; private guns = new Map<Unit, Gun>(); private shells: Shell[] = []; private puffs: Puff[] = []; private r = rng(777); private turnS = 0; private looks = 0; private hunts = 0; private counted = new Set<Unit>(); private blame = new Map<Unit, By>(); private warned = -99; private warnT = -99; private flakT = -9; /** How hard the drone has been turning lately, and its speed a moment ago */ private jink = 0; private lastV: Vec3 = [0, 0, 0]; private rocket: THREE.Mesh | null = null; private ours: Thing[] = []; private theirs: Thing[] = []; private boxes: Box[] = [];
  /** Who fell when and to whom, for tuning */ log: string[] = [];
  constructor(private g: Game) {}
  get now() { return this.g.time; }
  /** Practice and flying maps have nobody to fight. */
  private get on() { return !this.g.mission.practice; }
  /** How deadly hits on this side are */
  private heat(ours: boolean) { return (this.g.mission.heat ?? 1) * (ours ? 0.8 * (this.g.mission.frail ?? 1) : 0.6); }
  /** The same for vehicles. Our guns wear theirs down slowly: finishing them is the player's work. */
  private toll(ours: boolean) { return (this.g.mission.heat ?? 1) * (ours ? 0.72 : 0.3); }
  /** Whether this soldier has something to do; if not he strolls about. */
  busy(s: Soldier) { return !!s.team && (!!s.duel || !!s.post || s.fled > this.now || !!s.patient || this.now - s.team.last < 14 || !!s.squad.attack || s.team.quiet || s.team.mode === 'break'); }

  // ------------------------------------------------------------ joining up
  private enrol(s: Soldier) { let t = this.teams.find((x) => x.men.length > 0 && x.men[0].squad === s.squad); if (!t) { t = new Team(s.ours, s.squad.x, s.squad.z); this.teams.push(t); } t.men.push(s); t.start++; s.team = t; s.born = this.now; if (s.kit.type === 'at') s.arm(s.kit.load === 'heavy' ? 4 : 3); s.mag = this.clip(s); s.next = this.now + this.r() * 0.3; s.grenades = s.kit.type === 'crew' || s.kit.type === 'medic' ? 0 : s.kit.type === 'rifle' || s.kit.type === 'leader' ? 2 : 1; }
  /** Rounds before he has to reload */
  private clip(s: Soldier) { return s.kit.type === 'gunner' ? 100 : s.kit.type === 'marksman' ? 10 : 30; }
  /** People climbing out of a vehicle: a frightened crew, or troops ready to fight. */
  private bail(u: Unit, n: number, ways: Exit[], who: 'troops' | 'crew' | 'hurt') {
    const g = this.g, G = this.gun(u), room = 84 - g.squad.length; this.freed += n; n = Math.min(n, room); if (n <= 0) return; const troops = who !== 'crew' ? n : Math.max(0, n - 3), from = u.threat ?? G.from, s = Math.sin(u.yaw), c = Math.cos(u.yaw), away = from ? Math.atan2(u.pos[0] - from[0], u.pos[2] - from[2]) : u.def.fly ? u.yaw - Math.PI / 2 /* straight out of its side door */ : u.yaw;
    // Everyone out of one vehicle belongs together, however many climb out at a time
    const base: SquadDef = { x: u.pos[0], z: u.pos[2], r: 8, n: 8, friend: u.def.friend, attack: u.def.attack, tag: u.def.fly?.drops }; if (troops) { G.fight ??= u.riders ?? { ...base, tag: base.tag ?? u.def.takes?.tag }; this.walkOn(u, G); } if (n > troops) G.crew ??= { ...base, attack: undefined, mix: ['crew'], n: 3 };
    for (let i = 0; i < n; i++) {
      const armed = i < troops, k = G.freed++, side = from && !armed ? ((from[0] - u.pos[0]) * c - (from[2] - u.pos[2]) * s > 0 ? -1 : 1) : k % 2 ? 1 : -1, back = armed ? 2.6 + (i >> 1) * 0.9 : -1.6 + i * 1.1, e = ways[i], x = e ? e.p[0] : u.pos[0] + c * side * 2.1 + s * back, z = e ? e.p[2] : u.pos[2] - s * side * 2.1 + c * back;
      const m = new Soldier(g.w, armed ? G.fight! : G.crew!, () => this.r(), [x, z], true); m.yaw = e ? e.yaw : Math.atan2(x - u.pos[0], z - u.pos[2]) + Math.PI; if (!armed && this.r() < 0.6) m.disarm(); g.squad.push(m); this.enrol(m); if (m.team.men.length === 1) { m.team.at = [x, z]; m.team.home = [x, z]; } m.next = this.now + 0.3 + i * 0.12; m.pace = 'run'; if (from) { m.team.heard = [...from]; m.team.last = this.now; }
      if (armed) { const q = away + Math.PI / 2, w = ((k % 8) - 3.5) * 3.4, b = u.def.fly ? 15 : from ? 5 : 7; m.goal = [u.pos[0] + Math.sin(q) * w + Math.sin(away) * b, u.pos[2] + Math.cos(q) * w + Math.cos(away) * b]; m.searched = this.now - 2; if (who === 'hurt' && i < n - 3 && this.r() < 0.6) this.fall(m, from ?? u.pos, 'theirs', 1); }
      else { m.fled = this.now + 14 + this.r() * 8; const q = away + (this.r() - 0.5) * 1.1, d = 26 + this.r() * 16; m.goal = [u.pos[0] + Math.sin(q) * d, u.pos[2] + Math.cos(q) * d]; }
      if (this.over && !u.ours) { m.yieldUp(); const q = this.r() * 6.283, d = 4 + this.r() * 4; m.goal = [u.pos[0] + Math.sin(q) * d, u.pos[2] + Math.cos(q) * d]; }
    }
  }
  /** Everybody who ever climbed out of a vehicle */ freed = 0;
  /** The other side has been told to stop */ over = false; private quits = new Map<Soldier | Unit, number>();
  /** Word gets round: nobody fires from here on. Theirs pull up, climb out and sit down, one after another; ours lower their weapons. */
  truce() {
    if (this.over) return; this.over = true; for (const q of this.duels) q.a.duel = q.b.duel = null; this.duels.length = 0; for (const n of this.nades) this.g.w.scene.remove(n.mesh); this.nades.length = 0;
    for (const t of this.teams) { t.contacts.clear(); t.heard = null; t.last = -99; t.falls.length = 0; t.mode = t.plan = 'hold'; t.aim = t.side = null; for (const m of t.men) if (!m.out && !m.ride) { m.target = m.aimAt = m.toss = m.spot = null; m.exposed = false; m.tubeT = m.burst = 0; m.body.tube = m.body.round.visible = false; if (!m.patient) m.goal = null; } }
    for (const [u, G] of this.guns) { G.target = G.from = G.at = null; G.burst = 0; u.threat = null; }
  }
  private stopping() {
    const g = this.g, due = (k: Soldier | Unit, a: number, b: number) => { let t = this.quits.get(k); if (t === undefined) this.quits.set(k, t = this.now + a + this.r() * b); return this.now >= t; };
    for (const u of g.units) { if (u.ours || u.out || u.falling || u.def.fly) continue; u.held = true; if (u.speed < 0.4 && due(u, 0.8, 4)) { this.counted.add(u); u.bail(); } } for (const s of [...g.squad]) if (!s.ours && !s.out && !s.yielded && !(s.ride && !s.ride.u.out) && due(s, 0.3, 3)) s.yieldUp();
  }
  /** Those in a vehicle that has been caught step out with empty hands. It stays where it is. */
  handOver(u: Unit, tag: string) { const q: SquadDef = { x: u.pos[0], z: u.pos[2], r: 3, n: 2, tag, mix: ['leader', 'crew'] }, s = Math.sin(u.yaw), c = Math.cos(u.yaw); for (const k of [1, -1]) { const m = new Soldier(this.g.w, q, () => this.r(), [u.pos[0] + c * 2.6 * k, u.pos[2] - s * 2.6 * k], true); m.disarm(); m.yieldUp(); this.g.squad.push(m); this.enrol(m); } u.crew = u.troops = 0; }
  /** Put on foot before the ride was over: they go on to where it was heading. */
  private walkOn(u: Unit, G: Gun) { if (u.ours && !u.arrived && u.bound && G.fight && !G.fight.attack) G.fight.attack = [...u.bound]; }
  /** Some of the troops ride on the roof until the shooting starts. */
  private mount(u: Unit) { const seats = u.model.seats, n = Math.min(seats?.length ?? 0, 3, Math.max(0, u.troops - 2)); if (!n) return; const G = this.gun(u); G.fight ??= { x: u.pos[0], z: u.pos[2], r: 8, n: 8, friend: u.def.friend, attack: u.def.attack, tag: u.def.takes?.tag }; for (let i = 0; i < n; i++) { const m = new Soldier(this.g.w, G.fight, () => this.r(), [u.pos[0], u.pos[2]], true); m.ride = { u, i }; m.root.visible = u.group.visible; this.g.squad.push(m); this.enrol(m); } u.troops -= n; u.crew -= n; }
  /** Time to get off: shots, trouble, or the end of the ride. */
  private dismount(s: Soldier) { const u = s.ride!.u; if (u.passing) return; if (!u.out && !u.threat && !u.falling && u.hp >= 1 && s.supp < 0.1 && this.now - s.team.last > 6 && !u.arrived && !(this.gun(u).freed > 0)) return; if (u.speed > 5 && !u.out) return; s.jump(); this.walkOn(u, this.gun(u)); s.team.home = [...s.team.at]; const G = this.gun(u), from = u.threat ?? G.from, a = from ? Math.atan2(u.pos[0] - from[0], u.pos[2] - from[2]) : u.yaw; s.goal = [u.pos[0] + Math.sin(a) * 6 + (this.r() - 0.5) * 9, u.pos[2] + Math.cos(a) * 6 + (this.r() - 0.5) * 9]; s.pace = 'run'; if (from) { s.team.heard = [...from]; s.team.last = this.now; } }
  /** A loud noise at p: those within `loud` metres turn towards it. `ours` tells whose it was; nobody jumps at his own side's guns. */
  noise(p: ArrayLike<number>, loud: number, ours?: boolean) { if (!this.over) for (const t of this.teams) { if (t.ours === ours || Math.hypot(p[0] - t.at[0], p[2] - t.at[1]) > loud) continue; if (this.now - t.last > 10) t.heard = [p[0], p[1], p[2]]; t.last = Math.max(t.last, this.now - 4); } }

  // ------------------------------------------------------------ credit
  /** Every hit on a vehicle passes through here, so it is known whose doing it was when it stops. */
  hurt(u: Unit, by: By, from?: ArrayLike<number>) { this.blame.set(u, by); if (from) { const G = this.gun(u); G.from = [from[0], from[1], from[2]]; G.hitT = this.now; u.threat = G.from; } }
  byOf(u: Unit): By { return this.blame.get(u) ?? 'you'; }
  /** Whether this loss is the player's to score. Asked once per vehicle. */
  settle(u: Unit): boolean { const mine = credited(this.blame.get(u) ?? null, u.out, this.counted.has(u)); if (u.out) this.counted.add(u); return mine; }

  // ------------------------------------------------------------ sight
  /** Their colonel rides in one of our vehicles, and it is in or near the line of fire: his own side will not risk a shell. */
  private risky(ours: boolean, a: ArrayLike<number>, b: ArrayLike<number>) { if (!ours) for (const u of this.g.units) if (u.hostage && !u.out) { const x = b[0] - a[0], z = b[2] - a[2], k = Math.max(0, Math.min(1, ((u.pos[0] - a[0]) * x + (u.pos[2] - a[2]) * z) / (x * x + z * z || 1))); if (Math.hypot(a[0] + x * k - u.pos[0], a[2] + z * k - u.pos[2]) < 16) return true; } return false; }
  private clear(a: Vec3, b: Vec3, ignore?: Thing) { this.looks++; if (!this.g.w.sees(a, b)) return false; const L = flat(a, b); for (const x of this.g.w.dynamic) { if (x.ref === ignore || Math.hypot(x.c[0] - a[0], x.c[2] - a[2]) > L + x.r) continue; const t = rayBox(x, a, b); if (t !== null && t > 0.02 && t < 0.97) return false; } return true; }
  private foes(ours: boolean): Thing[] { return ours ? this.theirs : this.ours; }
  private sort() { this.ours.length = this.theirs.length = 0; if (this.over) return; for (const u of this.g.units) if (!u.out && !u.held && !u.falling && !(u.def.fly && u.arrived) && !u.hostage && WORTH[u.def.kind]) (u.ours ? this.ours : this.theirs).push(u); for (const s of this.g.squad) if (!s.out && !s.yielded) (s.ours ? this.ours : this.theirs).push(s); }

  // ------------------------------------------------------------ cover
  /** Somewhere within R metres that puts something solid between him and the threat. */
  cover(s: Soldier, threat: ArrayLike<number>, R: number, around: P2 = [s.pos[0], s.pos[2]]): Spot | null {
    this.hunts++; const w = this.g.w, B = this.boxes; B.length = 0; const [ox, oz] = around; for (const b of w.grid.near(ox, oz, R)) if (b.what !== 'wire' && Math.hypot(b.c[0] - ox, b.c[2] - oz) < R + b.r) B.push(b); for (const b of w.dynamic) { const u = b.ref as Unit | undefined; if (u && !u.out && u.speed > 0.1) continue; if (Math.hypot(b.c[0] - ox, b.c[2] - oz) < R + b.r) B.push(b); }
    const found: { s: Spot; k: number; box: boolean }[] = [], T: Vec3 = [threat[0], threat[1] + 1.2, threat[2]];
    const taken = (x: number, z: number) => { let k = 0; for (const m of this.g.squad) if (m !== s && !m.out) { const q = m.spot ? m.spot.at : [m.pos[0], m.pos[2]], d = Math.hypot(q[0] - x, q[1] - z); if (d < 1.3) return 99; if (d < 3) k += 4; } return k; };
    const free = (x: number, z: number, y: number) => { for (const b of B) if (sphereBox(b, x, y + 0.8, z, 0.34)) return false; return true; };
    /** Half the size of a box measured along a direction */
    const ext = (b: Box, x: number, y: number, z: number) => b.h[0] * Math.abs(b.m[0] * x + b.m[1] * y + b.m[2] * z) + b.h[1] * Math.abs(b.m[3] * x + b.m[4] * y + b.m[5] * z) + b.h[2] * Math.abs(b.m[6] * x + b.m[7] * y + b.m[8] * z);
    const add = (spot: Spot, extra: number, box: boolean) => { const [x, z] = spot.at, d = Math.hypot(x - ox, z - oz); if (d > R) return; const k = d + Math.hypot(x - s.pos[0], z - s.pos[2]) * 0.4 + extra + taken(x, z); if (k < 60) found.push({ s: spot, k, box }); };
    for (const b of B) {
      const vy = ext(b, 0, 1, 0), y = w.ground(b.c[0], b.c[2]), top = b.c[1] + vy - y, low = b.c[1] - vy - y; if (top < 0.6 || low > 0.8 /* walls stand on a footing */) continue; let ax = b.c[0] - threat[0], az = b.c[2] - threat[2]; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; const deep = ext(b, ax, 0, az), wide = ext(b, -az, 0, ax); if (wide < 0.42) continue; const tall = top > 1.3;
      // Behind a wall he leans out past the end; over something low he rises
      for (const side of [-1, 1]) { const o = side * (tall ? wide - 0.3 : wide * 0.5), x = b.c[0] + ax * (deep + 0.55) - az * o, z = b.c[2] + az * (deep + 0.55) + ax * o, e = tall ? side : 0; add({ at: [x, z], out: [x - az * e, z + ax * e], hide: 'duck', fire: tall ? 'kneel' : top > 0.95 ? 'aim' : 'kneel', guard: tall ? 0.42 : 0.38 }, tall ? 0 : 1, true); }
    }
    // Folds in the ground: shell holes, trenches, banks
    const a0 = this.r() * 6.28; for (let i = 0; i < 14; i++) { const a = a0 + i * 2.4, q = i ? R * Math.sqrt(i / 14) : 0, x = i ? ox + Math.sin(a) * q : s.pos[0], z = i ? oz + Math.cos(a) * q : s.pos[2], y = w.ground(x, z), l = Math.hypot(threat[0] - x, threat[2] - z) || 1, tx = (threat[0] - x) / l, tz = (threat[2] - z) / l; let rise = 0; for (let d = 0.8; d < 4.2; d += 0.7) rise = Math.max(rise, w.ground(x + tx * d, z + tz * d) - y); if (rise < 0.3) continue; add({ at: [x, z], out: [x, z], hide: rise > 0.6 ? 'duck' : 'flat', fire: rise > 1.15 ? 'aim' : rise > 0.65 ? 'kneel' : 'prone', guard: rise > 0.65 ? 0.4 : 0.6 }, rise > 0.65 ? 1 : 6, false); }
    found.sort((a, b) => a.k - b.k); let tries = 0;
    for (const f of found) { const [x, z] = f.s.at, y = w.ground(x, z), [px, pz] = f.s.out, py = w.ground(px, pz); if (Math.abs(y - s.pos[1]) > 4 || !free(x, z, y) || (px !== x && !free(px, pz, py))) continue; if (++tries > 6) break; if (f.box && this.clear([x, y + 0.9, z], T)) continue; if (tries < 4 && !w.sees([px, py + EYES[f.s.fire], pz], T)) continue; return f.s; }
    return null;
  }

  // ------------------------------------------------------------ each frame
  update(dt: number) {
    const g = this.g; watchFor(g.w, g.squad); for (const s of g.squad) if (!s.team) this.enrol(s); for (const u of g.units) if (!this.guns.has(u)) { this.gun(u); u.onBail = (n, ways, who) => this.bail(u, n, ways, who); this.mount(u); }
    this.watchDrone(dt); this.fly(dt); this.burstPuffs(dt); for (const u of g.units) if (u.out && !this.counted.has(u)) g.abandoned(u, this.settle(u)); if (this.over) this.stopping(); if (!this.on) return; this.sort(); this.looks = this.hunts = 0;
    for (const t of this.teams) if (this.now > t.next && !t.men.some((m) => m.yielded)) { t.next = this.now + 0.5 + this.r() * 0.2; this.command(t); }
    this.lead(); // Thinking is shared out: a handful of sight checks a frame, starting where the last frame left off
    const S = g.squad, n = S.length; let i = 0; for (; i < n && this.looks < 6 && this.hunts < 2; i++) { const s = S[(this.turnS + i) % n]; if (this.now < s.next || !s.alive || s.yielded) continue; if (s.ride) { this.dismount(s); continue; } s.next = this.now + 0.22 + this.r() * 0.12; this.think(s); } this.turnS = n ? (this.turnS + i) % n : 0;
    this.fence(dt); this.bounce(dt); for (const s of S) if (!s.out && !s.ride && !s.duel && !s.yielded) this.act(s, dt); for (let k = 0; k < g.units.length; k++) this.unit(g.units[k], dt);
  }

  private trails = new Map<Soldier, { at: P2; rest: P2[] }>(); private asked = new WeakMap<Soldier, number>(); private nearing = new WeakMap<Soldier, { goal: P2; l: number; t: number }>();
  /** Whoever has walked into a wall gets a way round it, one search a frame. */
  private lead() {
    // Going round and round a place he cannot quite reach: near enough is there, and from further off he looks for a way
    for (const s of this.g.squad) { const g = s.goal; if (!g || s.out || s.ride || s.pace === 'drag') continue; const l = Math.hypot(g[0] - s.pos[0], g[1] - s.pos[2]), q = this.nearing.get(s); if (!q || q.goal !== g || l < q.l - 0.3) this.nearing.set(s, { goal: g, l, t: this.now }); else if (this.now - q.t > 4) { q.t = this.now; if (l < 2) { s.goal = null; s.stuck = 0; } else s.stuck = Math.max(s.stuck, 0.6); } }
    for (const [s, q] of this.trails) { if (s.out || (s.goal && s.goal !== q.at)) this.trails.delete(s); else if (!s.goal) { const n = q.rest.shift(); if (n) { s.goal = q.at = n; s.stuck = 0; } else this.trails.delete(s); } }
    for (const s of this.g.squad) if (s.goal && s.stuck > 0.5 && !s.out && !s.ride && s.pace !== 'drag' && this.now - (this.asked.get(s) ?? -9) > 3) { this.asked.set(s, this.now); const way = footpath(this.g.w.grid, this.g.w.ground, [s.pos[0], s.pos[2]], s.goal), at = way.shift(); if (at) { s.goal = at; s.stuck = 0; this.trails.set(s, { at, rest: way }); } return; }
  }
  private watchDrone(dt: number) { const v = this.g.drone.v, o = this.lastV; if (dt > 0) { const a = Math.min(60, Math.hypot(v[0] - o[0], v[1] - o[1], v[2] - o[2]) / dt); this.jink = Math.max(a, this.jink * Math.exp(-dt * 1.6)); } o[0] = v[0]; o[1] = v[1]; o[2] = v[2]; }
  /** What the squad as a whole does. */
  private command(t: Team) {
    let x = 0, z = 0, n = 0, tubes = 0, boss = false; for (const m of t.men) if (!m.out) { x += m.pos[0]; z += m.pos[2]; n++; if (m.rockets) tubes++; if (m.kit.type === 'leader') boss = true; } if (!n) return; t.at = [x / n, z / n]; for (const [k, c] of t.contacts) if (k.out || this.now - c.t > 40) t.contacts.delete(k);
    // Beside a vehicle lying in ambush nobody gives it away
    t.quiet = this.g.units.some((u) => !u.out && !u.held && u.def.ambush && u.ours === t.ours && !this.gun(u).sprung && Math.hypot(u.pos[0] - t.at[0], u.pos[2] - t.at[1]) < 32) && !t.men.some((m) => m.supp > 0.4);
    let armour = 1e9; for (const [k, c] of t.contacts) if (!isMan(k) && (k.def.kind === 'tank' || k.def.kind === 'apc' || isKind(k, 'carrier')) && this.now - c.t < 6) armour = Math.min(armour, Math.hypot(k.pos[0] - t.at[0], k.pos[2] - t.at[1]));
    const support = armour < 1e9 && this.g.units.some((u) => !u.out && u.ours === t.ours && (u.def.kind === 'tank' || u.def.kind === 'apc') && Math.hypot(u.pos[0] - t.at[0], u.pos[2] - t.at[1]) < 90), th = t.threat(this.now);
    if (t.mode === 'hold' && th && this.now > t.until && morale({ start: t.start, up: n, armour, launchers: tubes, support, leader: boss }) === 'break') { t.mode = 'break'; t.until = this.now + 26 + this.r() * 10; const a = Math.atan2(t.at[0] - th[0], t.at[1] - th[2]), far = t.ours ? 32 : 60; for (const m of t.men) { if (m.out) continue; if (m.patient) { m.patient.helper = null; m.patient = null; } m.spot = null; m.exposed = false; const q = a + (this.r() - 0.5) * 0.7, d = far * (0.8 + this.r() * 0.4); m.goal = [clamp(m.pos[0] + Math.sin(q) * d, -990, 990), clamp(m.pos[2] + Math.cos(q) * d, -990, 990)]; m.pace = 'run'; m.searched = this.now; } this.log.push(`${this.now.toFixed(0)} ${t.ours ? 'our' : 'their'} squad falls back, ${n}/${t.start} left`); }
    else if (t.mode === 'break' && this.now > t.until) { t.mode = 'hold'; t.until = this.now + 45; }
    // Someone goes for the wounded
    for (const m of t.men) if (m.down && m.alive && !m.safe && !m.helper && m.downT > 3) { const i = pickRescuer([m.pos[0], m.pos[2]], t.men.map((q) => ({ x: q.pos[0], z: q.pos[2], out: q.out, supp: q.supp, busy: !!q.patient || q.fled > this.now || q.alert > 1.5, type: q.kit.type })), this.now - t.last < 10); if (i >= 0) { const h = t.men[i]; h.patient = m; m.helper = h; h.aid = 0; h.spot = null; h.goal = null; h.target = null; h.aimAt = null; h.exposed = false; h.stance = 'duck'; h.next = 0; } }
    this.scheme(t, n, armour < 45 && !support && !tubes); if (this.now > t.phaseT && (this.goalOf(t) || t.plan !== 'hold')) { t.phaseT = this.now + 7 + this.r() * 3; t.phase++; }
  }
  /** What each side knows between them: everybody any of them has seen lately, passed on by radio */
  private known: { ours: Map<Thing, Contact>; theirs: Map<Thing, Contact> } = { ours: new Map(), theirs: new Map() }; private toldAt = -99;
  private tell() {
    if (this.now < this.toldAt + 1) return; this.toldAt = this.now; const K = this.known; K.ours.clear(); K.theirs.clear(); const put = (M: Map<Thing, Contact>, k: Thing, c: Contact) => { const q = M.get(k); if (!k.out && this.now - c.t < 25 && (!q || q.t < c.t)) M.set(k, c); };
    for (const t of this.teams) if (t.up) for (const [k, c] of t.contacts) put(t.ours ? K.ours : K.theirs, k, c); for (const [u, G] of this.guns) if (!u.out && G.target && typeof G.target === 'object' && this.now - G.since < 3) put(u.ours ? K.ours : K.theirs, G.target, { t: G.since, p: [...G.target.pos] });
    // A squad hears about whoever is near it, though it still has to see them to shoot
    for (const t of this.teams) if (t.up && !t.quiet) for (const [k, c] of t.ours ? K.ours : K.theirs) if (!t.contacts.has(k) && Math.hypot(c.p[0] - t.at[0], c.p[2] - t.at[1]) < 150) t.contacts.set(k, { t: c.t, p: [...c.p] });
  }
  /** Whoever of theirs the mission turns on: for us what has to be kept alive or brought through, for them what we were sent to destroy. */
  private ward(t: Team): Thing | null {
    const D = this.g.director, own = t.men[0].squad.tag; if (!D) return null; const tags = new Set<string>(); for (const q of D.stage.goals) if (q.tag && (t.ours ? q.kind === 'protect' || q.kind === 'arrive' : q.kind === 'destroy')) tags.add(q.tag); if (t.ours) for (const l of this.g.mission.lose ?? []) if (l.how !== 'arrived') tags.add(l.tag);
    let best: Thing | null = null, d = 130; const see = (k: Thing, tag?: string) => { if (!tag || tag === own || !tags.has(tag) || k.ours !== t.ours) return; const q = Math.hypot(k.pos[0] - t.at[0], k.pos[2] - t.at[1]); if (q < d) { d = q; best = k; } };
    for (const u of this.g.units) if (!u.out && !u.held && !(u.def.fly && u.pos[1] > this.g.w.ground(u.pos[0], u.pos[2]) + 3)) see(u, u.def.tag); for (const m of this.g.squad) if (m.alive && !m.ride) see(m, m.squad.tag); return best;
  }
  /** The leader weighs up everything he knows every so often: go for them, send half round the side, cover the others, help somebody, or pull back to better ground. */
  private scheme(t: Team, men: number, armour: boolean) {
    this.tell(); const s = t.men.find((m) => !m.out)!, now = this.now, orders = s.squad.attack; if (Array.isArray(orders)) t.home = [...orders]; while (t.falls.length && now - t.falls[0] > 15) t.falls.shift();
    const K = t.ours ? this.known.ours : this.known.theirs, away = (p: ArrayLike<number>) => Math.hypot(p[0] - t.at[0], p[2] - t.at[1]), fixed = !!s.squad.path || t.quiet, stay = () => { t.plan = 'hold'; t.aim = t.side = null; };
    if (t.mode === 'break' || t.quiet || s.squad.on) { stay(); return; } if (now - t.planT < (t.plan === 'hold' ? 3 : t.plan === 'back' ? 13 : 15)) return;
    const hold = (p: P2, L: number): P2 => { const x = p[0] - t.home[0], z = p[1] - t.home[1], l = Math.hypot(x, z); return l > L ? [t.home[0] + x / l * L, t.home[1] + z / l * L] : p; }, begin = (P: Plan) => { t.plan = P; t.planT = t.moved = now; t.phaseT = 0; t.aim = t.side = null; this.log.push(`${now.toFixed(0)} ${t.ours ? 'our' : 'their'} squad: ${P}`); };
    // Who has to be looked after, and is anybody after them?
    const w = fixed || orders ? null : this.ward(t); let need: number | undefined, post: P2 | null = null; if (w) { t.home = [w.pos[0], w.pos[2]]; let d = 70; for (const [, c] of K) { const q = Math.hypot(c.p[0] - w.pos[0], c.p[2] - w.pos[2]); if (q < d) { d = q; const k = Math.min(12, q * 0.4) / (q || 1); post = [w.pos[0] + (c.p[0] - w.pos[0]) * k, w.pos[2] + (c.p[2] - w.pos[2]) * k]; } } if (post) need = Math.hypot(post[0] - t.at[0], post[1] - t.at[1]); }
    const th = t.threat(now); if (!th || now - t.last > 20) {
      if (post && need! > 22) { begin('help'); t.aim = post; t.last = now; return; } stay(); t.moved = now; if (fixed || orders) return;
      // Nothing going on here, but a squad close by is in a fight
      let best: Team | null = null, d = 120; for (const o of this.teams) if (o !== t && o.ours === t.ours && o.up && now - o.last < 5 && [...o.contacts].some(([k, c]) => !k.out && now - c.t < 8)) { const q = Math.hypot(o.at[0] - t.at[0], o.at[1] - t.at[1]); if (q > 25 && q < d) { d = q; best = o; } }
      if (best) { const e = best.threat(now)!, a = Math.atan2(best.at[0] - e[0], best.at[1] - e[2]) + (this.r() < 0.5 ? 0.7 : -0.7); begin('help'); t.aim = [best.at[0] + Math.sin(a) * 14, best.at[1] + Math.cos(a) * 14]; } return;
    }
    let us = 0, them = 0, supp = 0, tubes = 0, busy = false; for (const m of t.men) if (!m.out) { us += weight({ kind: 'man', type: m.kit.type, supp: m.supp }); supp += Math.min(1, m.supp) / men; tubes += m.rockets ? 1 : 0; }
    for (const o of this.teams) if (o !== t && o.ours === t.ours && o.up && o.mode === 'hold') { const q = Math.hypot(o.at[0] - t.at[0], o.at[1] - t.at[1]); if (q < 70) us += o.up * 0.7; if (q < 90 && (o.plan === 'push' || o.plan === 'flank') && now - o.planT < 12) busy = true; }
    for (const u of this.g.units) if (u.ours === t.ours && !u.out && !u.held && !u.def.fly && away(u.pos) < 100) us += weight({ kind: u.def.kind }) * 0.7;
    for (const [k, c] of K) { if (away(c.p) > 150) continue; if (isMan(k)) them += weight({ kind: 'man', type: k.kit.type, supp: k.supp }); else if (!k.def.fly) { const v = weight({ kind: k.def.kind, launchers: tubes }); them += v; if (v && (!tubes || away(c.p) < 50)) armour = true; } }
    const dx = th[0] - t.at[0], dz = th[2] - t.at[1], D = Math.hypot(dx, dz) || 1, ux = dx / D, uz = dz / D, leash = s.squad.leash ?? (s.squad.path ? 9 : w ? 38 : 45), step = Math.min(D - 20, 28), aim = hold([t.at[0] + ux * step, t.at[1] + uz * step], leash), room = (aim[0] - t.at[0]) * ux + (aim[1] - t.at[1]) * uz;
    let P = plan({ men, us, them, dist: D, supp, room, stale: now - t.moved, lost: t.falls.length, orders: !!orders, armour, busy, need }); if (P === 'back' && t.plan === 'back') P = 'hold'; /* once is enough: stand here */ if (P === 'hold') { stay(); t.planT = now; return; }
    begin(P); if (P === 'help') t.aim = post; else if (P === 'push') t.aim = aim; else if (P === 'back') { const L = Math.min(28, leash + 10); t.aim = hold([t.at[0] - ux * L, t.at[1] - uz * L], leash + 15); }
    else { const k = this.r() < 0.5 ? -1 : 1, g = Math.min(34, D * 0.75), go = Math.max(0, D - 16); t.side = [t.at[0] + ux * go - uz * g * k, t.at[1] + uz * go + ux * g * k]; if (!orders) t.side = hold(t.side, leash + 12); }
  }
  /** Where the squad has been told to go. */
  private goalOf(t: Team, s = t.men.find((m) => !m.out)): P2 | null {
    if (t.mode === 'break') return null; if (t.aim) return t.aim; if (t.side && s && t.men.indexOf(s) % 2) return t.side; const a = s?.squad.attack; if (!a) return null; if (typeof a !== 'string') return a; let best: P2 | null = null, d = 1e9; for (const k of this.foes(t.ours)) { if ((isMan(k) ? k.squad.tag : k.def.tag) !== a) continue; const q = Math.hypot(k.pos[0] - t.at[0], k.pos[2] - t.at[1]); if (q < d) { d = q; best = [k.pos[0], k.pos[2]]; } } return best;
  }

  /** Look around and decide, a few times a second. */
  private think(s: Soldier) {
    const t = s.team, w = this.g.w; if (s.duel || s.toss || s.dodge > this.now) return; if (s.down) { if (s.downT > 1 && s.downT < 9 && !s.goal && !s.helper && !s.safe) { const th = t.threat(this.now), a = th ? Math.atan2(s.pos[0] - th[0], s.pos[2] - th[2]) : this.r() * 6.28; s.goal = [s.pos[0] + Math.sin(a) * 4, s.pos[2] + Math.cos(a) * 4]; } return; }
    if (s.patient) { this.rescue(s); return; } if (s.alert > 1.5 && !s.ours && s.supp < 0.9) return;
    if (s.fled > this.now) { if (!s.goal && !s.spot) { s.spot = this.cover(s, t.threat(this.now) ?? [t.home[0], 0, t.home[1]], 12); s.stance = 'duck'; if (s.spot) { s.goal = [...s.spot.at]; s.pace = 'run'; } } return; } if (s.fled) { s.fled = 0; this.join(s); return; }
    // Look for enemies, the likeliest first
    const dirx = -Math.sin(s.yaw), dirz = -Math.cos(s.yaw), hot = this.now - t.last < 12; let best: Thing | null = null, top = 0, second: Thing | null = null, next = 0;
    for (const f of this.foes(s.ours)) {
      const dx = f.pos[0] - s.pos[0], dz = f.pos[2] - s.pos[2], d = Math.hypot(dx, dz); if (d > 260) continue; const man = isMan(f);
      if (!t.contacts.has(f)) { const off = Math.acos(clamp((dx * dirx + dz * dirz) / (d || 1), -1, 1)), firing = this.now - (man ? f.fired : this.gun(f).t) < 2.5; if (this.r() > notice({ dist: d, off, vehicle: !man, firing, moving: man ? f.moving : f.speed > 1, low: man && !f.moving && (f.stance === 'duck' || f.stance === 'flat'), alert: hot })) continue; }
      let v = 1 / (15 + d); if (f === s.target) v *= 1.5; if (man) { if (f.supp > 0.8) v *= 0.6; if (f.patient) v *= 0.35; /* most leave a stretcher party alone */ } else v *= s.rockets ? 3 : f.def.kind === 'apc' || isKind(f, 'carrier') ? 0.25 : f.def.kind === 'tank' || f.def.kind === 'howitzer' ? 0.05 : 0.7;
      if (v > top) { second = best; next = top; best = f; top = v; } else if (v > next) { second = f; next = v; }
    }
    // Cover he never got to, because something was in the way, is no cover: he fights from where he stands and looks for another later
    if (s.spot && !s.goal && !atSpot(s.pos, s.spot)) { s.spot = null; s.exposed = false; s.searched = this.now; }
    const from: Vec3 = s.spot && !s.goal ? [s.spot.out[0], w.ground(s.spot.out[0], s.spot.out[1]) + EYES[s.spot.fire], s.spot.out[1]] : [s.pos[0], s.pos[1] + EYES[s.goal ? 'aim' : 'kneel'], s.pos[2]];
    const look = (from: Vec3, near = 1e9) => { for (const f of [best, second]) { if (!f || Math.hypot(f.pos[0] - s.pos[0], f.pos[2] - s.pos[2]) > near) continue; const p = isMan(f) ? f.chest : f.centre; if (isMan(f) && !f.moving && f.spot && f.exposed) p[1] = f.pos[1] + EYES[f.spot.fire]; if (this.clear(from, p, f)) return f; } return null; };
    let see = look(from); // Somebody has come round behind his cover: up, turn, and fight him in the open
    if (!see && s.spot && !s.goal && (see = look([s.pos[0], s.pos[1] + EYES.aim, s.pos[2]], 30))) { s.spot = null; s.exposed = false; s.searched = this.now; }
    if (see) { t.contacts.set(see, { t: this.now, p: [...see.pos] }); t.last = this.now; s.target = see; s.seen = this.now; s.post = null; } else if (s.target && (this.now - s.seen > 6 || (s.target as Thing).out)) s.target = null;
    if (t.quiet) { s.goal = null; s.stance = 'duck'; return; } const th = t.threat(this.now), goal = this.goalOf(t, s);
    // Face to face: no running past each other to the next bit of cover
    if (see && isMan(see) && s.armed && t.mode !== 'break' && flat(see.pos, s.pos) < CLOSE) return;
    if (t.mode === 'break') { if (!s.goal && !s.spot) { s.spot = th && this.cover(s, th, 12); if (s.spot) { s.goal = [...s.spot.at]; s.pace = 'run'; } else s.stance = 'flat'; } return; }
    const far = goal ? Math.hypot(goal[0] - s.pos[0], goal[1] - s.pos[2]) : 0, contact = th && this.now - t.last < 15 ? Math.hypot(th[0] - s.pos[0], th[2] - s.pos[2]) : 1e9;
    // Moving up. Nobody about: jog there spread out. Under fire: by turns, from cover to cover
    const own = !!goal && (goal === t.aim || goal === t.side), back = own && (t.plan === 'back' || t.plan === 'help'); if (!s.goal) this.consider(s); if (s.toss) return;
    if (goal && far > (own ? 6 : contact < 1e9 && !s.squad.on ? 16 : 5)) {
      const i = t.men.indexOf(s); if (contact > 170 && !own) { if (!s.goal || s.pace !== 'jog') { const D = Math.hypot(goal[0] - t.at[0], goal[1] - t.at[1]) || 1, ux = (goal[0] - t.at[0]) / D, uz = (goal[1] - t.at[1]) / D, side = ((i % 5) - 2) * 5 * Math.min(1, D / 25), d = Math.min(D, 24 + (i % 3) * 5); s.spot = null; s.exposed = false; s.goal = [t.at[0] + ux * d - uz * side, t.at[1] + uz * d + ux * side]; s.pace = 'jog'; } return; }
      if ((goal === t.side || bounding(i, t.phase)) && !s.goal && s.supp < (back ? 1.1 : 0.6) && this.now - s.bound > (back ? 4 : 6.5) && (contact > (own ? 22 : 38) || back || this.now - s.seen > 9)) { s.searched = s.bound = this.now; const step = Math.min(far, 17), at: P2 = [s.pos[0] + (goal[0] - s.pos[0]) / far * step, s.pos[2] + (goal[1] - s.pos[2]) / far * step], c = this.cover(s, th ?? [goal[0], 0, goal[1]], 11, at); s.spot = c; s.goal = c ? [...c.at] : [at[0] + (this.r() - 0.5) * 5, at[1] + (this.r() - 0.5) * 5]; s.pace = 'run'; s.exposed = false; return; }
    }
    // A launcher is for armour: round to its side, where the plate is thin
    if (s.rockets && !s.goal && !s.squad.path && s.supp < 0.6 && this.now - s.bound > 7 && !(see && !isMan(see))) { let v: Unit | null = null, d = 170; for (const k of t.contacts.keys()) if (!isMan(k) && !k.out && !k.def.fly && weight({ kind: k.def.kind }) > 2) { const q = flat(k.pos, s.pos); if (q < d) { d = q; v = k; } }
      if (v && (d < 120 || s.squad.attack)) { s.bound = this.now; const c = Math.cos(v.yaw), q = Math.sin(v.yaw), e = (s.pos[0] - v.pos[0]) * c - (s.pos[2] - v.pos[2]) * q > 0 ? 1 : -1, x = v.pos[0] + c * e * 60 - s.pos[0], z = v.pos[2] - q * e * 60 - s.pos[2], l = Math.hypot(x, z) || 1; if (l > 12) { const k = Math.min(l, 18) / l, at: P2 = [s.pos[0] + x * k, s.pos[2] + z * k], h = this.cover(s, v.pos, 10, at); if (h) { s.spot = h; s.exposed = false; s.goal = [...h.at]; s.pace = 'stoop'; return; } } } }
    // Nothing to shoot at from here and nothing to hide behind: work round to where he can see them
    if (!s.goal && !s.spot && !see && contact < 120 && s.supp < 0.5 && this.now - s.seen > 5 && this.now - s.bound > 9 && s.armed && !s.squad.path) { s.bound = this.now; const a = Math.atan2(th![0] - s.pos[0], th![2] - s.pos[2]) + (this.r() < 0.5 ? -1 : 1) * (0.7 + this.r() * 0.6), x = s.pos[0] + Math.sin(a) * 9, z = s.pos[2] + Math.cos(a) * 9; if (Math.hypot(x - t.home[0], z - t.home[1]) < 60 || s.squad.attack) { const c = this.cover(s, th!, 9, [x, z]); s.spot = c; s.goal = c ? [...c.at] : [x, z]; s.pace = 'stoop'; s.exposed = false; return; } }
    if (contact > 1e8) { if (!goal) s.spot = null; else if (!s.goal) s.stance = 'kneel'; return; }
    // In a fight with nothing to hide behind yet, or where he is no longer hides him
    if (!s.goal && this.now - s.searched > (s.spot ? 14 : 5)) { s.searched = this.now; const shift = !!s.spot && !s.squad.path && this.r() < 0.4 && t.men.filter((m) => !m.out && m.goal).length * 3 <= t.up; /* they have his place worked out by now */ const c = this.cover(s, th!, s.spot ? shift ? 10 : 6 : s.dry ? 30 : 17); s.dry = !c && !s.spot; if (c && (!s.spot || ((s.supp > 0.5 || shift) && Math.hypot(c.at[0] - s.pos[0], c.at[1] - s.pos[2]) > 2))) { s.spot = c; s.exposed = false; s.goal = [...c.at]; s.pace = s.supp > 0.35 ? 'stoop' : 'run'; } }
  }
  /** A crew that ran has caught its breath: fall in with a squad close by, or keep hiding. */
  private join(s: Soldier) { let best: Team | null = null, d = 70; for (const t of this.teams) if (t !== s.team && t.ours === s.ours && t.up > 1) { const q = Math.hypot(t.at[0] - s.pos[0], t.at[1] - s.pos[2]); if (q < d) { d = q; best = t; } } if (!best) { s.fled = this.now + 20; return; } s.team.men.splice(s.team.men.indexOf(s), 1); best.men.push(s); s.team = best; s.spot = null; s.goal = [best.at[0] + (this.r() - 0.5) * 6, best.at[1] + (this.r() - 0.5) * 6]; s.pace = 'jog'; }
  /** Run over, take hold, drag him behind something, and bandage him there. */
  private rescue(s: Soldier) {
    const m = s.patient!, t = s.team, drop = () => { s.patient = null; m.helper = null; s.goal = null; s.aimAt = null; s.stance = 'flat'; }; if (!m.alive || m.safe) { drop(); return; }
    if (s.aid === 0) { // on the way
      if (s.supp > 1.1) { drop(); return; } const hx = m.pos[0] + Math.sin(m.yaw) * REACH, hz = m.pos[2] + Math.cos(m.yaw) * REACH; if (Math.hypot(hx - s.pos[0], hz - s.pos[2]) > 0.9 && (s.goal || Math.hypot(m.pos[0] - s.pos[0], m.pos[2] - s.pos[2]) > 1.6)) { s.goal = [hx, hz]; s.pace = s.supp > 0.4 ? 'stoop' : 'run'; return; }
      const th = t.threat(this.now), c = th && this.cover(m, th, 20); s.aid = 1; s.aimAt = null; s.goal = null; s.stuck = 0; if (c) { s.spot = c; if (Math.hypot(c.at[0] - m.pos[0], c.at[1] - m.pos[2]) > 1.5) s.goal = [...c.at]; } else if (th) { const a = Math.atan2(m.pos[0] - th[0], m.pos[2] - th[2]); s.goal = [m.pos[0] + Math.sin(a) * 9, m.pos[2] + Math.cos(a) * 9]; } s.pace = 'drag'; s.phaseT = this.now + 28; return; }
    if (s.aid === 1) { if (s.goal && this.now < s.phaseT) return; s.goal = null; s.aid = 2; s.phaseT = this.now + (s.kit.type === 'medic' ? 4 : 7) + this.r() * 3; }
    s.stance = 'treat'; s.aimAt = [m.pos[0], m.pos[1], m.pos[2]]; if (this.now > s.phaseT) { m.safe = true; drop(); s.stance = 'duck'; s.searched = -99; this.log.push(`${this.now.toFixed(0)} ${s.ours ? 'ours' : 'theirs'} saved`); }
  }

  /** Aim, fire, reload and keep down, every frame. */
  private act(s: Soldier, dt: number) {
    if (s.dodge > this.now || this.throwing(s, dt)) return;
    if (s.patient || s.fled > this.now || (s.alert > 1.5 && !s.ours && s.supp < 0.9)) return; const T = s.target as Thing | null, fight = this.now - s.team.last < 14; s.cool -= dt; if (s.reload > 0 && (s.reload -= dt) <= 0) s.mag = this.clip(s);
    if (!fight && this.now - s.team.last < 80 && !s.team.quiet && s.armed && !s.goal && !s.squad.attack && !s.fled) { this.watch(s); return; } if (fight) s.post = null; else if (s.post && this.now - s.team.last >= 80) s.post = null;
    if (!fight || s.team.quiet || !s.armed) { s.exposed = false; s.tubeT = 0; if (s.team.quiet || fight) s.stance = s.team.quiet ? 'duck' : 'flat'; s.aimAt = null; return; }
    if (T && isMan(T) && !T.out && this.now - s.seen < 0.9 && s.team.mode !== 'break') { const D = flat(T.pos, s.pos); if (D < CLOSE) { this.closeIn(s, T, D, dt); return; } }
    // On the run with somebody in his sights: stop, a quick burst, and on
    if (s.goal && T && isMan(T) && s.pace !== 'drag' && this.now - s.seen < 0.4 && s.supp < 0.5 && s.reload <= 0 && this.now > s.halt + 2.6 && flat(T.pos, s.pos) < 95) s.halt = this.now + 1.5;
    if (s.halt > this.now && T && isMan(T)) { s.stance = 'kneel'; s.aimAt = T.chest; if (s.cool > 0 || s.reload > 0 || s.halt - this.now > 1.05) return; const mg = s.kit.type === 'gunner'; if (s.burst <= 0) s.burst = mg ? 8 : 3; s.burst--; s.mag--; s.cool = s.burst > 0 ? (mg ? 0.085 : 0.11) : 0.6; if (s.mag <= 0) { s.reload = mg ? 6 : 3.2; s.burst = 0; } s.fired = this.now; s.body.kick = mg ? 0.7 : 1; const a = s.muzzle(), D = dist3(a, T.pos); this.round(a, T, D, this.r() < 0.6 * rifleHit({ dist: D, guard: this.guard(T), running: T.moving, prone: T.body.lie > 0.6, supp: s.supp }) * (mg ? 0.45 : 1) * this.heat(T.ours) / 0.7, mg ? 0.014 : 0.011, mg ? 'mg' : 'rifle', s.ours, s.pos); return; }
    // Up to fire, down to breathe
    const pinned = s.supp > 0.75, back = (pace: Soldier['pace']) => { if (s.spot && s.spot.out[0] !== s.spot.at[0]) { s.goal = [...(s.exposed ? s.spot.out : s.spot.at)]; s.pace = pace; } };
    if (s.exposed || !s.goal) { if (pinned && s.exposed) { s.exposed = false; s.phaseT = this.now + 2 + this.r() * 2; back('stoop'); } else if (this.now > s.phaseT) { const was = s.exposed; s.exposed = !was && !pinned && s.reload <= 0 && !!T; s.phaseT = this.now + (s.exposed ? 3.2 + this.r() * 3 : 1.6 + this.r() * 2.6); if (s.exposed !== was) back('walk'); } }
    if (s.tubeT > 0 || (T && !isMan(T) && s.rockets && s.exposed && !s.goal)) { this.tube(s, T, dt); if (s.tubeT > 0) return; }
    s.stance = s.exposed ? s.spot?.fire ?? 'prone' : s.spot?.hide ?? (T || [...s.team.contacts.keys()].some((c) => !c.out) ? 'flat' : 'kneel' /* nobody left to hide from */); s.aimAt = T ? (isMan(T) ? T.chest : T.centre) : s.team.threat(this.now); if (!s.exposed || !T || s.goal || s.cool > 0 || s.reload > 0) return;
    if (!isMan(T) && (T.def.kind === 'tank' || T.def.kind === 'howitzer')) return; /* rifles do nothing to it */ const job = s.kit.type, mg = job === 'gunner', far = job === 'marksman';
    // A machine gunner keeps firing at where they were, a marksman takes one careful shot at a time
    if (s.burst <= 0) { if (this.now - s.seen > (mg ? 7 : s.team.plan !== 'hold' ? 5 : 2.5) /* keep their heads down while the others run */) return; s.burst = mg ? 8 + Math.floor(this.r() * 10) : far ? 1 : 2 + Math.floor(this.r() * 4); } s.burst--; s.mag--; s.cool = s.burst > 0 ? (mg ? 0.085 : 0.11) : mg ? 1.2 + this.r() * 1.4 : far ? 2.4 + this.r() * 1.8 : 0.8 + this.r() * 1.7;
    if (s.mag <= 0) { s.reload = mg ? 6 : 3.2; s.burst = 0; s.exposed = false; s.phaseT = this.now + s.reload; back('walk'); } s.fired = this.now; s.body.kick = mg ? 0.7 : 1; const a = s.muzzle(), D = dist3(a, T.pos);
    const hit = this.now - s.seen < 1.8 && this.r() < (isMan(T) ? rifleHit({ dist: D, guard: this.guard(T), running: T.moving, prone: T.body.lie > 0.6, supp: s.supp, marksman: far }) * (mg ? 0.45 : 1) * this.heat(T.ours) / 0.7 : 0.5); this.round(a, T, D, hit, mg ? 0.012 : far ? 0.004 : 0.009, mg ? 'mg' : 'rifle', s.ours, s.pos);
  }
  /** Somebody right in front of him: stop, shoulder the weapon and shoot, or go for him with the knife. */
  private closeIn(s: Soldier, T: Soldier, D: number, dt: number) {
    if (D < KNIFE && !T.duel && !T.ride && !s.tubeT && Math.abs(T.pos[1] - s.pos[1]) < 1 && this.r() < drawsKnife(D, s.reload > 0) * dt) { this.engage(s, T); return; }
    if (s.goal) { s.goal = null; s.cool = Math.max(s.cool, 0.25 + this.r() * 0.3); } if (s.spot && !atSpot(s.pos, s.spot)) s.spot = null; s.tubeT = 0; s.exposed = true; s.phaseT = this.now + 1; s.stance = D < 9 ? 'aim' : s.reload > 0 ? 'duck' : s.spot?.fire ?? 'kneel'; s.aimAt = T.chest; if (s.cool > 0 || s.reload > 0) return;
    const mg = s.kit.type === 'gunner'; if (s.burst <= 0) s.burst = mg ? 6 + Math.floor(this.r() * 6) : 3 + Math.floor(this.r() * 3); s.burst--; s.mag--; s.cool = s.burst > 0 ? (mg ? 0.085 : 0.12) : 0.45 + this.r() * 0.7; if (s.mag <= 0) { s.reload = mg ? 6 : 3.2; s.burst = 0; } s.fired = this.now; s.body.kick = mg ? 0.7 : 1; const a = s.muzzle();
    this.round(a, T, D, this.r() < rifleHit({ dist: D, guard: this.guard(T), running: T.moving, prone: T.body.lie > 0.6, supp: s.supp * 0.5 }) * (mg ? 0.45 : 1) * this.heat(T.ours) / 0.7, mg ? 0.012 : 0.009, mg ? 'mg' : 'rifle', s.ours, s.pos);
  }

  // ------------------------------------------------------------ hand to hand
  private nades: { p: Vec3; v: Vec3; t: number; by: By; mesh: THREE.Object3D; down: boolean }[] = []; private pine: THREE.Mesh | null = null;
  /** Somebody behind something, or several close together, near enough to reach: throw one. */
  private consider(s: Soldier) {
    const t = s.team; if (!s.grenades || s.toss || s.goal || s.supp > 0.7 || this.now - t.nadeT < 7 || this.now - t.last > 6 || s.ride) return; let at: Vec3 | null = null; const own = this.g.squad.filter((m) => m.alive && m.ours === s.ours);
    for (const [k, c] of t.contacts) { if (!isMan(k) || k.out || k.duel || this.now - c.t > 7) continue; const d = flat(c.p, s.pos); if (worthGrenade({ dist: d, hidden: (!!k.spot && !k.moving) || this.now - c.t > 1.5, bunch: this.foes(s.ours).filter((f) => isMan(f) && flat(f.pos, c.p) < 4).length, own: Math.min(...own.map((m) => flat(m.pos, c.p))) })) { at = [...c.p]; break; } }
    if (!at) return; const m: Vec3 = [s.pos[0], s.pos[1] + 1.9, s.pos[2]], up: Vec3 = [(m[0] + at[0]) / 2, Math.max(m[1], at[1]) + 2 + flat(m, at) * 0.18, (m[2] + at[2]) / 2]; this.looks++; if (this.g.w.grid.blocked(m, up)) return; // no throwing it at the wall in front of him
    t.nadeT = this.now + this.r() * 5; s.grenades--; const e = 0.6 + flat(m, at) * 0.06, a = this.r() * 6.283; s.toss = { at: [at[0] + Math.cos(a) * e, at[1], at[2] + Math.sin(a) * e], t: 0, gone: false }; s.exposed = false; s.tubeT = 0;
  }
  /** The throw itself. True while he is at it. */
  private throwing(s: Soldier, dt: number) {
    const q = s.toss; if (!q) return false; q.t += dt; s.goal = null; s.aimAt = [q.at[0], q.at[1] + 1.2, q.at[2]]; s.stance = q.t < 0.55 ? 'windup' : 'fling';
    if (q.t > 0.62 && !q.gone) { q.gone = true; const a: Vec3 = [s.pos[0] - Math.sin(s.yaw) * 0.45, s.pos[1] + 1.65, s.pos[2] - Math.cos(s.yaw) * 0.45], b: Vec3 = [q.at[0], this.g.w.ground(q.at[0], q.at[2]) + 0.05, q.at[2]]; if (!this.pine) { const G = new THREE.SphereGeometry(0.034, 10, 8); G.scale(1, 1.3, 1); this.pine = new THREE.Mesh(G, this.g.w.mats.olive); } const mesh = this.pine.clone(); this.g.w.scene.add(mesh); this.nades.push({ p: a, v: lob(a, b, 0.75 + flat(a, b) / 30), t: 0, by: s.ours ? 'ours' : 'theirs', mesh, down: false }); }
    if (q.t > 1) { s.toss = null; s.stance = s.spot?.hide ?? 'flat'; s.phaseT = this.now + 1.5 + this.r(); } return true;
  }
  /** Grenades in the air and on the ground. Whoever sees one land at his feet runs. */
  private bounce(dt: number) {
    const g = this.g, w = g.w; for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i]; n.t += dt; if (!n.down || Math.hypot(n.v[0], n.v[2]) > 0.2) {
        const from: Vec3 = [...n.p]; n.v[1] -= 9.8 * dt; for (let j = 0; j < 3; j++) n.p[j] += n.v[j] * dt; const h = n.t > 0.1 ? w.grid.first(from, n.p) : null; if (h) { n.p = from; const up = n.v[1] < 0 && from[1] > h.box.c[1] + h.box.h[1] * 0.8; if (up) { n.v = [n.v[0] * 0.3, 0.6, n.v[2] * 0.3]; } else { n.v[0] *= -0.25; n.v[2] *= -0.25; } }
        const y = w.ground(n.p[0], n.p[2]) + 0.04; if (n.p[1] < y) { n.p[1] = y; if (!n.down) { n.down = true; g.snd.impact(n.p, 'dirt', 0.4); for (const s of g.squad) if (!s.out && !s.ride && !s.duel && flat(s.pos, n.p) < 6 && this.r() < 0.8) { const a = Math.atan2(s.pos[0] - n.p[0], s.pos[2] - n.p[2]) + (this.r() - 0.5) * 0.8; if (s.patient) { s.patient.helper = null; s.patient = null; } s.toss = null; s.spot = null; s.exposed = false; s.tubeT = 0; s.goal = [s.pos[0] + Math.sin(a) * 8, s.pos[2] + Math.cos(a) * 8]; s.pace = 'run'; s.dodge = this.now + 1.6; } } n.v = [n.v[0] * 0.35, Math.abs(n.v[1]) * 0.18, n.v[2] * 0.35]; } }
      n.mesh.position.set(n.p[0], n.p[1], n.p[2]); n.mesh.rotation.x += n.down ? 0 : dt * 9; if (n.t < 2.9) continue; this.nades.splice(i, 1); w.scene.remove(n.mesh); g.blast([n.p[0], n.p[1] + 0.15, n.p[2]], 0.8, 2.9, null, n.by); this.shake(n.p, 10, 0.7, n.by);
    }
  }
  private duels: Duel[] = [];
  private engage(a: Soldier, b: Soldier) {
    const behind = (b.pos[0] - a.pos[0]) * -Math.sin(b.yaw) + (b.pos[2] - a.pos[2]) * -Math.cos(b.yaw) > 0; for (const s of [a, b]) { if (s.patient) { s.patient.helper = null; s.patient = null; } s.spot = null; s.exposed = false; s.tubeT = 0; s.burst = 0; s.goal = null; s.post = null; s.body.tube = false; s.body.round.visible = false; }
    a.duel = b; b.duel = a; this.duels.push({ a, b, t: 0, met: false, done: false, since: this.now, behind });
  }
  /** Run in, thrust, and either it lands or the other man throws him off and strikes back. */
  private fence(dt: number) {
    for (let i = this.duels.length - 1; i >= 0; i--) {
      const q = this.duels[i], { a, b } = q, d = flat(a.pos, b.pos), over = () => { this.duels.splice(i, 1); for (const s of [a, b]) { s.duel = null; if (!s.out) { s.goal = null; s.aimAt = null; s.stance = 'aim'; s.cool = 0.7; s.searched = this.now; } } };
      if (a.out || b.out) { if (!q.done || (q.t += dt) > 0.45) over(); continue; } if ((!q.met && this.now - q.since > 3.5) || d > KNIFE + 3) { over(); continue; } a.team.last = b.team.last = this.now;
      if (!q.met) { if (d > 0.98) { a.goal = [b.pos[0], b.pos[2]]; a.pace = 'run'; a.stance = 'knife'; if (!q.behind || d < 1.6) { b.stance = d < 2.1 ? 'ward' : 'aim'; b.aimAt = a.chest; } else b.stance = 'ready'; continue; } q.met = true; q.t = 0; a.goal = null; }
      // They stand a blade's reach apart, circling a little
      q.t += dt; const mx = (a.pos[0] + b.pos[0]) / 2, mz = (a.pos[2] + b.pos[2]) / 2, w = Math.atan2(a.pos[0] - mx, a.pos[2] - mz) + dt * (q.t < 0.35 ? 0.5 : 0), r = d / 2 + (0.45 - d / 2) * Math.min(1, dt * 9); for (const [s, k] of [[a, 1], [b, -1]] as const) { const x = mx + Math.sin(w) * r * k, z = mz + Math.cos(w) * r * k; s.pos[0] = x; s.pos[2] = z; s.pos[1] = this.g.w.ground(x, z); s.goal = null; }
      a.aimAt = b.chest; b.aimAt = a.chest; a.stance = q.t < 0.3 || (q.done && q.t > 0.7) ? 'knife' : 'stab'; b.stance = 'ward';
      if (q.t > 0.56 && !q.done) { if (this.r() < stabHit(q.behind, b.body.lie > 0.4)) { q.done = true; q.t = 0; this.g.snd.impact(b.chest, 'dirt', 0.8); this.fall(b, a.pos, a.ours ? 'ours' : 'theirs', 0.7); } else { q.done = true; q.t = 0.56; this.g.snd.impact(b.chest, 'metal', 0.5); } }
      else if (q.done && q.t > 0.95) { q.a = b; q.b = a; q.t = 0; q.done = false; q.behind = false; } // thrown off: now it is his turn
    }
  }
  /** The shooting has stopped: spread out round the others, kneel and watch outwards, instead of wandering about among the fallen. */
  private watch(s: Soldier) {
    if (!s.post) { const up = s.team.men.filter((m) => !m.out), i = up.indexOf(s), a = i / Math.max(1, up.length) * 6.283 + s.team.phase, r = 5 + (i % 2) * 3, w = this.g.w; let at: P2 = [s.pos[0], s.pos[2]]; for (const k of [r, r + 2, r - 2]) { const x = s.team.at[0] + Math.sin(a) * k, z = s.team.at[1] + Math.cos(a) * k, y = w.ground(x, z); if (Math.abs(y - s.pos[1]) < 2 && !this.g.squad.some((m) => m !== s && Math.hypot(m.pos[0] - x, m.pos[2] - z) < 1.8) && w.sees([s.pos[0], s.pos[1] + 1, s.pos[2]], [x, y + 1, z])) { at = [x, z]; break; } } s.post = { at, yaw: a }; s.spot = null; s.exposed = false; s.goal = [...at]; s.pace = 'stoop'; return; }
    const p = s.post, q = p.yaw + Math.sin(this.now * 0.23 + p.yaw * 5) * 0.7; s.stance = 'kneel'; s.aimAt = [s.pos[0] + Math.sin(q) * 30, s.pos[1] + 1.1, s.pos[2] + Math.cos(q) * 30];
  }
  /** Share of a man that shows */
  private guard(s: Soldier) { return s.moving ? 1 : s.spot ? (s.exposed ? s.spot.guard : 0.12) : s.stance === 'flat' ? 0.45 : 0.8; }
  /** One round on its way: the streak, what it strikes, and who flinches. */
  private round(a: Vec3, T: Thing, D: number, hit: boolean, spread: number, fire: 'rifle' | 'mg' | 'heavy' | 'cannon', ours: boolean, from: ArrayLike<number>, more = 1) {
    const g = this.g, w = g.w, q = isMan(T) ? T.chest : T.centre, ang = this.r() * 6.283, off = hit ? 0 : (spread * D + 0.35) * (0.5 + this.r()), b: Vec3 = [q[0] + Math.cos(ang) * off, q[1] + Math.sin(ang) * off * 0.55 - (hit ? 0 : 0.15), q[2] + Math.sin(ang * 1.7 + 1) * off], L = dist3(a, b) || 1, d: Vec3 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L]; let end = L, struck = false, wall = false;
    // A miss flies on until the ground stops it
    if (!hit) { const far = Math.min(L + 60, L * 1.6); end = far; for (let x = Math.max(4, L - 10); x < far; x += 3) if (a[1] + d[1] * x < w.ground(a[0] + d[0] * x, a[2] + d[2] * x)) { end = x; struck = true; break; }
      if (fire !== 'rifle') { const q = [3, end].map((x) => [0, 1, 2].map((j) => a[j] + d[j] * x)), h = w.grid.first(q[0], q[1]); if (h) { end = 3 + (end - 3) * h.t; struck = false; wall = true; } } }
    const big = { rifle: 1, mg: 1.1, heavy: 1.6, cannon: 2.2 }[fire]; g.fx.flash(a, d, 0.7 * big); if (fire !== 'rifle' || this.r() < 0.6) g.fx.tracer(a, d, end, ours, big); g.snd.gunfire(a, fire === 'cannon' ? 'flak' : fire);
    if (g.phase === 'fly' && !g.reaper) { const p = g.drone.p, k = clamp((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2], 0, end), m = Math.hypot(a[0] + d[0] * k - p[0], a[1] + d[1] * k - p[1], a[2] + d[2] * k - p[2]); if (m < 5 && k > 8) g.snd.nearMiss(p, m, a); }
    if (wall) { const x = a[0] + d[0] * end, y = a[1] + d[1] * end, z = a[2] + d[2] * end; g.fx.dust(x, y, z, 0.2 + big * 0.2); g.snd.impact([x, y, z], 'wall', big); }
    else if (struck) { const x = a[0] + d[0] * end, z = a[2] + d[2] * end; g.fx.kick(x, w.ground(x, z), z, 0.35 + big * 0.35); g.snd.impact([x, a[1], z], 'dirt', big); } else if (hit && !isMan(T)) { g.fx.spark(q, fire === 'rifle' ? 2 : 4); g.snd.impact(q, 'metal', big); }
    // Everyone near the strike keeps his head down
    const fear = { rifle: 0.085, mg: 0.08, heavy: 0.13, cannon: 0.22 }[fire]; for (const m of this.foes(ours)) if (isMan(m) && Math.abs(m.pos[0] - q[0]) < 4 && Math.abs(m.pos[2] - q[2]) < 4) { m.supp = Math.min(1.5, m.supp + fear * (m === T ? 1 : 0.6) * (m.spot && !m.exposed ? 0.4 : 1) * (1 - m.supp / 1.7)); if (this.now - m.team.last > 6) m.team.heard = [from[0], from[1], from[2]]; m.team.last = this.now; }
    this.noise(a, fire === 'rifle' || fire === 'mg' ? 150 : 230, ours); const by: By = ours ? 'ours' : 'theirs'; if (isMan(T)) { if (hit) this.fall(T, from, by); return; }
    if (!hit) { this.gun(T).from = [from[0], from[1], from[2]]; return; } this.hurt(T, by, from); const k = vehicleHit(fire, T.def.kind, this.along(T, from)) * this.toll(T.ours) * more; if (k) g.damage(T, k, '', by);
  }
  /** -1 when hit from in front, 1 from behind */
  along(u: Unit, from: ArrayLike<number>) { const dx = u.pos[0] - from[0], dz = u.pos[2] - from[2], l = Math.hypot(dx, dz) || 1; return (-dx * Math.sin(u.yaw) - dz * Math.cos(u.yaw)) / l; }
  /** A man is hit by the other side. More are wounded than killed. */
  fall(s: Soldier, from: ArrayLike<number>, by: By, power = 1.1) { if (s.out) return; s.team?.falls.push(this.now); const dead = this.r() < 0.38; s.hit(from, power, dead); this.log.push(`${this.now.toFixed(0)} ${s.ours ? 'ours' : 'theirs'} ${dead ? 'killed' : 'wounded'}`); }
  /** Swap the rifle for the launcher, aim, and let go. */
  private tube(s: Soldier, T: Thing | null, dt: number) {
    if (!T || isMan(T) || !s.rockets || T.out) { s.tubeT = 0; return; } const D = dist3(s.pos, T.pos); if (D > 210 || D < 14) { s.tubeT = 0; return; } if (s.tubeT <= 0) { if (s.reload > 0 || this.now - s.seen > 2) return; s.tubeT = 1.7 + this.r() * 0.9; } s.stance = 'launch'; s.aimAt = T.centre; s.phaseT = this.now + 1.5; s.body.round.visible = true; if ((s.tubeT -= dt) > 0) return; if (this.risky(s.ours, s.pos, T.pos)) { s.tubeT = 0.4; return; }
    s.tubeT = 0; s.rockets--; s.reload = 8.5; s.mag = 0; s.body.round.visible = false; s.body.kick = 2.5; s.fired = this.now; s.exposed = false; const a = s.muzzle(); this.shoot('rocket', a, T, s.ours, s.pos); this.g.fx.backblast(a, s.yaw); this.g.snd.gunfire(a, 'launcher'); this.noise(a, 260, s.ours);
  }

  // ------------------------------------------------------------ shells and rockets
  private shoot(fire: 'shell' | 'rocket', a: Vec3, u: Thing, ours: boolean, from: ArrayLike<number>) {
    const man = isMan(u), D = dist3(a, u.pos), T = D / (fire === 'shell' ? 620 : 105), hit = !man && this.r() < shellHit(fire, D, u.speed > 1.5), v: Vec3 = man ? [0, 0, 0] : [-Math.sin(u.yaw) * u.speed, 0, -Math.cos(u.yaw) * u.speed], b = lead(man ? u.pos : u.centre, v, T);
    // A miss falls short, or goes past and flies on into whatever is behind
    const past = !hit && this.r() < (man ? 0.35 : 0.6); if (past) { const e = (this.r() < 0.5 ? -1 : 1) * (man ? 1 + this.r() * 2 : u.model.radius * 0.6 + 0.8 + this.r() * 2.5), x = (b[0] - a[0]) / D, z = (b[2] - a[2]) / D; b[0] += z * e; b[2] -= x * e; b[1] += 0.3 + this.r() * 1.8; this.onward(a, b); }
    else if (!hit) { const e = man ? 3 + this.r() * 6 : u.model.radius + 1.2 + this.r() * 5, k = this.r() * 6.283; b[0] += Math.cos(k) * e; b[2] += Math.sin(k) * e; b[1] = this.g.w.ground(b[0], b[2]); }
    this.shells.push({ fire, p: [...a], a, b, t: 0, T: Math.max(0.05, past ? dist3(a, b) / (fire === 'shell' ? 620 : 105) : T), past, to: hit ? (u as Unit) : null, by: ours ? 'ours' : 'theirs', from: [from[0], from[1], from[2]], high: 0, smoke: 0, mesh: fire === 'rocket' ? this.missile() : null }); if (fire === 'shell') this.g.fx.tracer(a, [(b[0] - a[0]) / D, (b[1] - a[1]) / D, (b[2] - a[2]) / D], D, ours, 4);
  }
  /** Carry a line on past its end, until it meets the ground or is too far off to matter */
  private onward(a: Vec3, b: Vec3) { const L = dist3(a, b) || 1, d = [0, 1, 2].map((j) => (b[j] - a[j]) / L); let x = L; for (; x < L + 260; x += 4) if (a[1] + d[1] * x < this.g.w.ground(a[0] + d[0] * x, a[2] + d[2] * x)) break; for (let j = 0; j < 3; j++) b[j] = a[j] + d[j] * x; }
  /** What a shell ran into on this bit of its way: a wall, or a vehicle of the other side or a wreck that it was not meant for. Nothing counts right in front of the barrel, or right beside its target. */
  private struck(s: Shell, from: Vec3): { p: Vec3; unit: Unit | null } | null {
    if (s.fire === 'arty' ? s.t < 1.2 : dist3(s.a, s.p) < 5) return null; if (s.to && dist3(s.p, s.to.centre) < s.to.model.radius + 1.5) return null; const h = this.g.w.grid.first(from, s.p); let t = h ? h.t : 2, unit: Unit | null = null;
    for (const u of this.g.units) { if (u === s.to || u.held || (u.alive && u.ours === (s.by === 'ours')) || flat(u.pos, s.p) > u.model.radius + 14 || flat(u.pos, s.from) < 1) continue; for (const x of u.boxes) { const q = rayBox(x, from, s.p); if (q !== null && q < t) { t = q; unit = u; } } }
    return t > 1 ? null : { p: [0, 1, 2].map((j) => from[j] + (s.p[j] - from[j]) * t) as Vec3, unit };
  }
  private missile() { if (!this.rocket) { const g = new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8); g.rotateX(1.571); this.rocket = new THREE.Mesh(g, this.g.w.mats.olive); } const m = this.rocket.clone(); this.g.w.scene.add(m); return m; }
  private fly(dt: number) {
    const g = this.g; for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i], k = Math.min(1, (s.t += dt) / s.T), px = s.p[0], py = s.p[1], pz = s.p[2]; if (s.to && !s.to.out) { const c = s.to.centre; for (let j = 0; j < 3; j++) s.b[j] += (c[j] - s.b[j]) * Math.min(1, dt * 6); } for (let j = 0; j < 3; j++) s.p[j] = s.a[j] + (s.b[j] - s.a[j]) * k; s.p[1] += s.high * 4 * k * (1 - k); g.snd.flyer?.(s, s.p, s.fire === 'rocket' || (s.fire === 'arty' && s.t < 1.6) ? 'rocket' : 'shell');
      if (s.fire !== 'shell') { const L = Math.hypot(s.p[0] - px, s.p[1] - py, s.p[2] - pz), gap = s.fire === 'rocket' ? 1.6 : s.t < 1.6 ? 3.2 : 14; s.smoke += L; const n = Math.min(5, Math.floor(s.smoke / gap)); for (let q = 0; q < n; q++) { const f = q / n; g.fx.trail([px + (s.p[0] - px) * f, py + (s.p[1] - py) * f, pz + (s.p[2] - pz) * f], s.fire === 'rocket' ? 0.55 : 0.9); } if (n) s.smoke = 0; if (s.mesh) { s.mesh.position.set(s.p[0], s.p[1], s.p[2]); if (L > 1e-4) s.mesh.quaternion.setFromUnitVectors(AHEAD, M.set(s.p[0] - px, s.p[1] - py, s.p[2] - pz).divideScalar(L)); } }
      const met = this.struck(s, [px, py, pz]); if (k < 1 && !met) continue; this.shells.splice(i, 1); if (s.mesh) g.w.scene.remove(s.mesh); if (met) s.p = met.p; const u = met ? met.unit : s.to;
      if (met && !u) { const [size, lethal] = s.fire === 'arty' ? [3, 5] : s.fire === 'shell' ? [3.4, 3.6] : [2, 2.4]; g.blast(s.p, size, lethal, null, s.by); this.shake(s.p, 14, 0.6, s.by); continue; }
      if (s.past && !met && s.p[1] > g.w.ground(s.p[0], s.p[2]) + 1) continue;
      if (u && u.alive && s.fire !== 'arty') { const al = this.along(u, s.from); this.hurt(u, s.by, s.from); g.fx.explode(s.p, s.fire === 'shell' ? 1.6 : 1.2, false); g.snd.explosion(s.p, 1.6); if (al < -0.55 && u.def.kind === 'tank') g.fx.spark(s.p, 14); g.damage(u, vehicleHit(s.fire, u.def.kind, al) * this.toll(u.ours), '', s.by, s.from); this.shake(s.p, 9, 0.5, s.by); }
      else { g.blast(s.p, s.fire === 'arty' ? 2.6 : s.fire === 'shell' ? 1.8 : 1, s.fire === 'arty' ? 5 : s.fire === 'shell' ? 3.6 : 2.4, null, s.by); this.shake(s.p, 14, 0.6, s.by); }
    }
  }
  /** Those near a blast duck. */
  shake(p: Vec3, r: number, k: number, by: By) { for (const s of this.g.squad) if (!s.out && s.team && s.ours !== (by !== 'theirs')) { const d = flat(p, s.pos); if (d < r) { s.supp = Math.min(1.5, s.supp + k * (1 - d / r) * 1.6); s.team.last = this.now; } } }

  // ------------------------------------------------------------ vehicles
  private gun(u: Unit): Gun { let G = this.guns.get(u); if (!G) { G = { t: -99, burst: 0, big: 2 + this.r() * 4, gap: 0, next: 0, target: null, since: 0, sprung: 0, at: null, off: 9, hitT: -99, from: null, freed: 0, heed: 0, looked: 0, found: 0, lost: -99 }; this.guns.set(u, G); } return G; }
  private unit(u: Unit, dt: number) {
    const g = this.g, G = this.gun(u), k = u.def.kind; if (this.over || u.out || u.held || u.falling || u.def.fly) return; if (this.now - G.hitT > 12 && u.threat) u.threat = null; if (k === 'rockets') { this.salvo(u, G, dt); return; } const auto = AUTO[k], main = MAIN[k]; if (!auto && !main) return;
    const amb = u.def.ambush; if (amb && !G.sprung) { const v = g.units.find((x) => x.def.tag === amb.tag && !x.out && !x.held && !x.arrived && flat(x.pos, u.pos) < amb.r); if (!v && u.hp >= 1) { u.aim(null, dt); return; } G.sprung = this.now; G.big = 3.2; G.next = 0; if (v) g.director?.ambushed(k); }
    if (this.now > G.next && this.looks < 9) { G.next = this.now + 0.45 + this.r() * 0.25; this.pick(u, G, Math.max(auto?.reach ?? 0, main?.reach ?? 0)); }
    const T = G.target; G.big -= dt; if (!T || (typeof T === 'object' && T.out)) { G.target = null; G.big = Math.max(1.2, G.big); u.aim(null, dt); return; }
    const m = u.muzzle(); let p: Vec3, D: number; if (T === 'drone') { D = dist3(m, g.drone.p); p = lead(g.drone.p, g.drone.v, D / 850); } else if (T === 'reaper') { if (!g.reaper) { G.target = null; return; } D = dist3(m, g.reaper.p); p = lead(g.reaper.p, g.reaper.v, D / 850); } else { p = isMan(T) ? T.chest : T.centre; D = dist3(m, p); if (!isMan(T) && T.speed > 1) p = lead(p, [-Math.sin(T.yaw) * T.speed, 0, -Math.cos(T.yaw) * T.speed], D / 700); }
    G.off = u.aim(p, dt); if (k === 'tank' && this.now - G.since > 1.6 && G.big <= 0 && !this.risky(u.ours, m, p) && typeof T === 'object' && G.off < 0.03 && D < 260 && D > 25 && this.r() < dt * 0.5 && g.w.grid.first(m, p)) { G.big = main!.reload * 1.5; G.t = this.now; this.shoot('shell', m, T, u.ours, u.pos); g.fx.gun(m, u.muzzleDir()); g.snd.gunfire(m, 'tank'); this.noise(m, 420, u.ours); /* what it lost sight of went behind a wall, so the wall goes */ }
    if (this.now - G.since > 1.6 && G.burst <= 0) return; const man = typeof T === 'object' && isMan(T), hard = typeof T === 'object' && !isMan(T) && (T.def.kind === 'tank' || T.def.kind === 'howitzer');
    if (main && typeof T === 'object' && G.big <= 0 && !this.risky(u.ours, m, p) && G.off < 0.03 && D < main.reach && D > 12 && (!man || !auto || this.r() < dt * 0.25)) { G.big = main.reload * (0.9 + this.r() * 0.3) * (man ? 1.6 : 1); G.t = this.now; this.shoot('shell', m, T, u.ours, u.pos); g.fx.gun(m, u.muzzleDir()); g.snd.gunfire(m, k === 'howitzer' ? 'howitzer' : 'tank'); this.noise(m, 420, u.ours); }
    if (!auto || hard || (typeof T === 'object' && D > auto.reach) || G.off > (G.burst > 0 ? 0.2 : 0.06)) return; G.gap -= dt; if (G.gap > 0) return; if (G.burst <= 0) { G.burst = Math.round(auto.burst * (0.7 + this.r() * 0.6)); if (T === 'reaper') this.atReaper(D); } G.burst--; G.t = this.now; G.gap = G.burst > 0 ? 1 / auto.rate : auto.rest * (0.8 + this.r() * 0.6);
    if (typeof T === 'string') { const e = T === 'drone' ? k === 'flak' ? flakStray(D, this.now - G.found, this.night) : gunStray(D, this.now - G.found) : auto.spread * D * 1.5, at: Vec3 = [p[0] + (this.r() - 0.5) * e, p[1] + (this.r() - 0.5) * e, p[2] + (this.r() - 0.5) * e], L = dist3(m, at), d: Vec3 = [(at[0] - m[0]) / L, (at[1] - m[1]) / L, (at[2] - m[2]) / L]; g.fx.flash(m, d, 1.6); g.fx.tracer(m, d, L, u.ours, 2.2); g.snd.gunfire(m, auto.fire === 'heavy' ? 'heavy' : k === 'flak' ? 'flak' : 'autocannon'); if (T === 'drone') this.puffs.push({ t: L / 850, at, kind: auto.fire === 'heavy' ? 'round' : 'drone' }); return; }
    const hit = this.r() < (isMan(T) ? 0.02 / (1 + (D / 90) ** 2) * this.guard(T) * (k === 'flak' ? 1.8 : 1) * this.heat(T.ours) / 0.7 : clamp(0.62 - D / 420, 0.08, 0.6)); this.round(m, T, D, hit, auto.spread, auto.fire, u.ours, u.pos, amb && !isMan(T) && T.def.tag === amb.tag ? 1.5 : 1);
  }
  /** Look over what is out there and settle on one thing to shoot at. */
  private pick(u: Unit, G: Gun, range: number) {
    const g = this.g, m: Vec3 = [u.pos[0], u.pos[1] + u.model.height + 0.2, u.pos[2]], k = u.def.kind;
    const low = k === 'carrier' as Kind && !g.reaper && g.drone.p[1] - g.w.ground(g.drone.p[0], g.drone.p[2]) < 45; if ((k === 'flak' || low) && !(u.held && u.def.startle) && !u.ours && g.phase === 'fly') { const R = g.reaper; if (R) { if (dist3(m, R.p) < 1500) { G.target = 'reaper'; G.since = this.now; return; } } else if (g.drone.armed && !g.drone.crashed && g.flightT > 1 && (!low || dist3(m, g.drone.p) < 140) && this.spots(u, G, m)) { if (G.target !== 'drone') { G.gap = 1.1; G.burst = 0; if (this.now - this.warnT > 8) { this.warnT = this.now; g.say(low ? 'Heavy machine gun on you. Keep turning' : 'Flak has seen you. Keep turning', true); } } G.target = 'drone'; G.since = this.now; return; } } if (typeof G.target === 'string') { if (this.now - G.since < 1.2) return; G.target = null; }
    // A close look at the few most worth it: vehicles before men, near before far
    const near = this.foes(u.ours).filter((f) => dist3(f.pos, u.pos) < range).sort((a, b) => dist3(a.pos, u.pos) - dist3(b.pos, u.pos)), who = [...near.filter((f) => !isMan(f)).slice(0, 3), ...near.filter(isMan).slice(0, 2)];
    const list = who.map((f): Candidate => ({ kind: isMan(f) ? 'man' : f.def.kind, dist: dist3(f.pos, u.pos), danger: isMan(f) ? f.tubeT > 0 : G.from !== null && flat(G.from, f.pos) < 12, seen: this.clear(m, isMan(f) ? f.chest : f.centre, f), current: f === G.target, air: !isMan(f) && !!f.def.fly })), amb = u.def.ambush, prey = amb ? who.findIndex((f, j) => !isMan(f) && f.def.tag === amb.tag && list[j].seen) : -1;
    const i = prey >= 0 ? prey : chooseTarget(k, list, range); if (i >= 0) { if (G.target !== who[i]) { G.target = who[i]; G.burst = 0; G.gap = 0.7 + this.r(); } G.since = this.now; } else if (this.now - G.since > 5) G.target = null;
  }
  private get night() { return this.g.w.skyId === 'night'; }
  /** A flak crew, or the gunner on a carrier, looking for the drone. Anything solid between them hides it, and so do the crowns of trees; out of sight they soon lose it again. */
  private spots(u: Unit, G: Gun, m: Vec3) {
    const p = this.g.drone.p, D = dist3(m, p), dt = Math.min(1, this.now - G.looked), was = G.heed; G.looked = this.now;
    if (D > flakSight(this.night) || !this.clear(m, [...p], u) || this.g.w.leafy(m, p)) { if (G.heed >= 1) G.lost = this.now; G.heed = Math.max(0, Math.min(0.9, G.heed) - dt / 4); return false; }
    const d = u.muzzleDir(), l = Math.hypot(d[0], d[2]) || 1, L = flat(m, p) || 1, behind = ((p[0] - m[0]) * d[0] + (p[2] - m[2]) * d[2]) / (l * L) < 0.1;
    G.heed = Math.min(1, G.heed + dt / flakSpot(D, this.night, behind, this.now - G.lost < 15)); if (G.heed >= 1) { if (was < 1) G.found = this.now; return true; }
    if (u.def.kind === 'flak' && was < 0.35 && G.heed >= 0.35 && this.now - this.warnT > 8) { this.warnT = this.now - 6; this.g.say('Flak is searching for you. Get behind something', true); } return false;
  }
  /** Bursts all round the aircraft, some of them in the camera's way, and now and then one that finds it. */
  private atReaper(D: number) {
    const g = this.g, R = g.reaper!; if (this.now - this.warned > 14) { this.warned = this.now; g.say('Flak! Bank away or knock it out', true); }
    for (let i = 0; i < 5; i++) { const f = i < 2 ? 0.08 + this.r() * 0.2 : 0, s = i < 2 ? 14 : 34; this.puffs.push({ t: D / 850 + i * 0.16 + this.r() * 0.1, at: lead(R.p, R.v, 0.9).map((x, j) => x + (R.aim[j] - R.p[j]) * f + (this.r() - 0.5) * s) as Vec3, kind: 'show' }); } if (this.r() < reaperHit(D, R.bank)) this.puffs.push({ t: D / 850 + 0.5, at: [...R.p], kind: 'hit' });
  }
  /** Flak shells reaching the place they were aimed at. */
  private burstPuffs(dt: number) {
    const g = this.g; for (let i = this.puffs.length - 1; i >= 0; i--) { const q = this.puffs[i]; if ((q.t -= dt) > 0) continue; this.puffs.splice(i, 1); if (g.phase !== 'fly') continue;
      if (q.kind === 'drone' || q.kind === 'round') { const d = g.drone, m = flakMiss(d.p, q.at), shell = q.kind === 'drone'; /* a plain bullet has to touch it */ if (shell) { if (this.r() < 0.3) g.fx.puff(q.at, 0.45); if (m < 9) g.snd.flakBurst(q.at); } else if (m < 5) g.snd.nearMiss(d.p, m); if (g.reaper || d.crashed || m > flakReach(shell, this.jink) + (g.hog ? 2 : 0) /* a plane is a bigger thing to hit */ || this.now - this.flakT < 0.25) continue; this.flakT = this.now; g.flakHit(m, !shell); }
      else if (g.reaper) { if (q.kind === 'show') { g.fx.puff(q.at, 3.4); g.snd.flakBurst(q.at, true); } else g.reaperHit(0.07 + this.r() * 0.07); } }
  }
  /** Rocket truck: one long salvo at somewhere far off, then quiet while it reloads. */
  private salvo(u: Unit, G: Gun, dt: number) {
    const g = this.g, p = u.pos; if (!G.at) { G.big -= dt; if (G.big > 0 || this.now < G.next) return; G.next = this.now + 1.5; let best: Thing | null = null, top = 0; const L = this.foes(u.ours); for (const f of L) { const d = flat(f.pos, p); if ((!isMan(f) && f.def.fly) || d < 160 || d > 1500) continue; let n = 0; for (const o of L) if (flat(o.pos, f.pos) < 40) n++; if (n > top) { top = n; best = f; } } if (!best) return; G.at = [...best.pos]; G.burst = SALVO; G.since = this.now; }
    const D = flat(G.at, p), off = u.aim([G.at[0], p[1] + D * 0.55, G.at[2]], dt); if (u.speed > 0.8 || (off > 0.06 && this.now - G.since < (off === Infinity ? 5 : 14)) || (G.gap -= dt) > 0) return; G.gap = 0.32; G.burst--; G.t = this.now; const m = u.muzzle(), a = this.r() * 6.283, q = 42 * Math.sqrt(this.r()), b: Vec3 = [G.at[0] + Math.cos(a) * q, 0, G.at[2] + Math.sin(a) * q]; b[1] = g.w.ground(b[0], b[2]);
    this.shells.push({ fire: 'arty', p: [...m], a: m, b, t: 0, T: 1.6 + D / 170, to: null, by: u.ours ? 'ours' : 'theirs', from: [...p], high: D * 0.24, smoke: 0, mesh: this.missile() }); g.fx.backblast(m, u.yaw, 1.6); g.snd.gunfire(m, 'rockets'); this.noise(m, 500, u.ours); if (G.burst === SALVO - 1 && !u.ours) g.say('Rockets incoming', true); if (G.burst <= 0) { G.at = null; G.big = 38 + this.r() * 14; }
  }
  /** What is in flight, for replays */ get rounds(): readonly { mesh: THREE.Object3D | null }[] { return [...this.shells, ...this.nades]; }
  dispose() { for (const n of this.nades) this.g.w.scene.remove(n.mesh); this.nades = []; this.pine?.geometry.dispose(); for (const s of this.shells) if (s.mesh) this.g.w.scene.remove(s.mesh); this.shells = []; this.rocket?.geometry.dispose(); }
}
const M = new THREE.Vector3(), V = new THREE.Vector3(), AHEAD = new THREE.Vector3(0, 0, -1);
