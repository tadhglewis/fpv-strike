import * as THREE from 'three';
import type { Vec3 } from './physics';
import type { World } from './world';
import type { SquadDef } from './missions';
import type { P2 } from './maps';
import type { Game } from './game';
import type { Spot, Team } from './combat';
import type { Unit } from './unit';
import { Figure, type PoseId } from './figure';
import { makeSoldier, nextLook, type Kitted } from './soldier-kit';
import { sphereBox, type Box } from './kit';
import { clamp } from './noise';

const dist3 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export type Pace = 'walk' | 'jog' | 'run' | 'stoop' | 'drag' | 'crawl';
export type Stance = 'ready' | 'aim' | 'kneel' | 'duck' | 'prone' | 'flat' | 'launch' | 'treat' | 'knife' | 'stab' | 'ward' | 'windup' | 'fling';
/** Metres a second, and the clip that goes with it at the pace where its feet do not slide */
const PACE: Record<Pace, { v: number; clip: 'Walk' | 'Run'; rate: number; pose: PoseId }> = { walk: { v: 1.45, clip: 'Walk', rate: 1.45 / 1.68, pose: 'ready' }, jog: { v: 2.9, clip: 'Run', rate: 2.9 / 4.26, pose: 'run' }, run: { v: 4.6, clip: 'Run', rate: 4.6 / 4.27, pose: 'run' }, stoop: { v: 3.3, clip: 'Run', rate: 3.3 / 4.18, pose: 'stoop' }, drag: { v: 0.95, clip: 'Walk', rate: -0.95 / 1.61, pose: 'drag' }, crawl: { v: 0.22, clip: 'Walk', rate: 0, pose: 'crawl' } };
/** Height of the eyes above the ground, by stance */
export const EYES: Record<Stance, number> = { ready: 1.6, aim: 1.5, kneel: 1.08, launch: 1.1, duck: 0.72, treat: 0.8, prone: 0.42, flat: 0.25, knife: 1.4, stab: 1.3, ward: 1.4, windup: 1.5, fling: 1.4 };
/** How far in front of a man on his back his helper stands, facing him */
export const REACH = 1.16;

/** One man on the ground: his body, his legs and his nerves. Whom to fight and where to go is decided in combat.ts. */
export class Soldier {
  root: THREE.Object3D; body: Figure; /** His job, his load and what he carries */ kit: Kitted; pos: Vec3; yaw: number; alive = true; /** Wounded: out of the fight, but not dead */ down = false; downT = 0; /** Pulled into cover and bandaged */ safe = false; /** Being dragged by */ helper: Soldier | null = null; /** On his way to, or busy with */ patient: Soldier | null = null; aid = 0;
  /** Worked up about the player's drone, 0..8 */ alert = 0; /** Rounds landing close by, 0..1.6 */ supp = 0;
  /** Hand to hand with this man */ duel: Soldier | null = null; /** Where he keeps watch once the shooting has stopped */ post: { at: P2; yaw: number } | null = null;
  /** Stopped on the way to fire, until then */ halt = -99; /** Hand grenades left */ grenades = 0; /** Throwing one: where to, and seconds since he drew it */ toss: { at: Vec3; t: number; gone: boolean } | null = null; /** Getting away from one until then */ dodge = -99;
  goal: P2 | null = null; pace: Pace = 'walk'; stance: Stance = 'ready'; aimAt: Vec3 | null = null; stuck = 0; team!: Team; spot: Spot | null = null;
  // Kept by combat.ts
  target: object | null = null; seen = -99; cool = 1 + Math.random() * 2; burst = 0; mag = 30; reload = 0; rockets = 0; tubeT = 0; exposed = false; phaseT = 0; next = 0; searched = -99; bound = -99; /** Found no cover near by, so he looks further next time */ dry = false; /** Ran from a wreck */ fled = 0; armed = true; fired = -99; /** When he got here; whoever has just climbed out of a wreck survives the next second */ born = -99; /** Riding on the roof of this vehicle, at this seat */ ride: { u: Unit; i: number } | null = null;
  private wait = 0; private v = new THREE.Vector3(); private leg = 0; private dir = 0; private side = 1; private probe = 0; private near: Box[] = []; private fallen = 0; private lost: THREE.Object3D | null = null; private tilt = new THREE.Quaternion(); private flee: P2 | null = null; private speed = 0;
  constructor(private w: World, public squad: SquadDef, private r: () => number, at?: P2, private late = false) {
    const a = r() * 6.28, q = Math.sqrt(r()) * squad.r; this.pos = [squad.x + Math.cos(a) * q, 0, squad.z + Math.sin(a) * q]; if (squad.path) { this.leg = Math.floor(r() * squad.path.length); this.pos = [squad.path[this.leg][0], 0, squad.path[this.leg][1]]; } if (at) this.pos = [at[0], 0, at[1]];
    this.pos[1] = w.ground(this.pos[0], this.pos[2]); this.yaw = this.dir = r() * 6.28; const look = nextLook(squad, r); this.kit = makeSoldier(look, !!squad.friend, r); this.body = new Figure(w.soldier, this.kit); this.root = this.body.root; w.scene.add(this.root); this.place(1);
  }
  /** Give him a launcher tube to carry on his back. */
  arm(rockets: number) { this.rockets = rockets; this.body.launcher.visible = rockets > 0; }
  /** Empty hands, for crews who left everything behind */
  disarm() { this.armed = false; this.body.rifle.visible = false; }
  /** Has given up: he puts his weapon down, does as he is told, and nobody shoots at him */ yielded = false;
  yieldUp() { if (this.out || this.yielded) return; this.jump(); if (this.patient) { this.patient.helper = null; this.patient = null; } this.goal = this.aimAt = this.duel = this.post = this.toss = this.spot = this.target = null; this.exposed = false; this.tubeT = this.burst = this.rockets = this.supp = 0; this.body.tube = this.body.round.visible = false; this.drop(); this.disarm(); this.body.launcher.visible = false; this.stance = 'ready'; this.yielded = true; }
  get ours() { return !!this.squad.friend; }
  /** Dead or lying wounded, so no longer a target or a threat */
  get out() { return !this.alive || this.down; }
  /** Same words as a vehicle uses, so the Reaper can lock either */
  get centre(): Vec3 { return this.chest; }
  get height() { return this.ride ? 0.5 : this.out || this.body.lie > 0.6 ? 0.3 : this.stance === 'duck' && !this.goal ? 0.65 : this.stance === 'kneel' && !this.goal ? 0.95 : 1.35; }
  /** Where his shots leave from */
  muzzle(): Vec3 { this.body.muzzle(N); return [N.x, N.y, N.z]; }
  get chest(): Vec3 { return [this.pos[0], this.pos[1] + this.height, this.pos[2]]; }
  get moving() { return this.speed > 0.6; }

  /** Hit hard enough to fall: for good, or only wounded. `power` throws him. */
  hit(from: ArrayLike<number>, power: number, dead = true) {
    if (!this.alive) return; const was = this.down; if (this.down && !dead) return; if (dead) this.alive = false; else { this.down = true; this.downT = 0; this.safe = false; }
    if (this.helper) { this.helper.patient = null; this.helper = null; } if (this.patient) { this.patient.helper = null; this.patient = null; } this.goal = this.aimAt = this.duel = this.post = this.toss = null; this.body.busy = ''; this.speed = 0; this.ride = null;
    const dx = this.pos[0] - from[0], dz = this.pos[2] - from[2], l = Math.hypot(dx, dz) || 1; this.v.set(dx / l * power, power * 0.75, dz / l * power); this.drop();
    // Thrown away from the hit: onto his back when it came from the front
    const front = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / l > 0; this.body.pose = was ? 'limp' : front ? 'limp' : 'limpFront'; this.fallen = 0;
  }
  /** The weapon he dropped, for replays */ get dropped() { return this.lost; }
  /** Leave the weapon lying where he fell. */
  private drop() { if (this.lost || !this.armed) return; const g = this.body.tube ? this.body.launcher : this.body.rifle, a = this.yaw + 0.6 + this.r() * 1.2, x = this.pos[0] + Math.cos(a) * 0.6, z = this.pos[2] - Math.sin(a) * 0.6; this.lost = g.clone(); this.lost.visible = true; this.lost.position.set(x, this.w.ground(x, z) + 0.035, z); this.lost.rotation.set(0, a + this.r(), 1.5, 'YXZ'); this.w.scene.add(this.lost); this.body.rifle.visible = this.body.launcher.visible = false; }

  private solid(x: number, z: number) { const y = this.w.ground(x, z); if (Math.abs(y - this.pos[1]) > 0.9) return true; for (const b of this.near) if (sphereBox(b, x, y + 0.75, z, 0.32)) return true; return false; }
  /** Step towards the goal, round whatever is in the way. True on arrival, or when there is no way through. */
  private go(dt: number, sp: number): boolean {
    const [gx, gz] = this.goal!, dx = gx - this.pos[0], dz = gz - this.pos[2], l = Math.hypot(dx, dz); if (l < 0.35) { this.stuck = 0; return true; }
    const want = Math.atan2(dx, dz); if ((this.probe -= dt) < 0) { this.probe = 0.16 + this.r() * 0.08; this.near = []; for (const b of this.w.grid.near(this.pos[0], this.pos[2], 3)) if (b.what !== 'wire' && Math.hypot(b.c[0] - this.pos[0], b.c[2] - this.pos[2]) < b.r + 3) this.near.push(b); for (const b of this.w.dynamic) if (Math.hypot(b.c[0] - this.pos[0], b.c[2] - this.pos[2]) < b.r + 3) this.near.push(b);
      let best = want; const out = !this.solid(this.pos[0], this.pos[2]); /* the first step has to be free too, or the end of a thin fence holds him for good */ if (this.near.length) for (const k of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) { const a = want + k * this.side, s = Math.sin(a), c = Math.cos(a), far = Math.min(1.5, l); if ((out && (this.solid(this.pos[0] + s * 0.06, this.pos[2] + c * 0.06) || this.solid(this.pos[0] + s * 0.25, this.pos[2] + c * 0.25))) || this.solid(this.pos[0] + s * 0.5, this.pos[2] + c * 0.5) || this.solid(this.pos[0] + s * far, this.pos[2] + c * far)) continue; best = a; if (k) this.side = k * this.side > 0 ? 1 : -1; break; } this.flow = best; }
    this.dir += clamp(turn(this.flow - this.dir), -9 * dt, 9 * dt); const slow = Math.max(0.25, Math.cos(turn(this.flow - this.dir))), step = Math.min(l, sp * slow * dt), nx = this.pos[0] + Math.sin(this.dir) * step, nz = this.pos[2] + Math.cos(this.dir) * step;
    if (this.near.length && this.solid(nx, nz) && !this.solid(this.pos[0], this.pos[2])) { this.speed = 0; this.probe = 0; return (this.stuck += dt) > 1.3; }
    this.stuck = Math.max(0, this.stuck - dt * 0.2) + (Math.abs(turn(this.flow - want)) > 1.4 ? dt * 0.5 : 0); this.speed = sp * slow; this.pos[0] = nx; this.pos[2] = nz; this.pos[1] = this.w.ground(nx, nz); return this.stuck > 3;
  }
  private flow = 0;

  update(dt: number, g: Game, cam: THREE.Vector3) {
    const far = Math.hypot(this.pos[0] - cam.x, this.pos[2] - cam.z); this.root.visible = far < 900 && this.w.inView(this.chest, 3, cam); const B = this.body; this.supp = Math.max(0, this.supp - dt * 0.2); this.speed = 0;
    if (this.v.lengthSq() > 0.001) { this.v.y -= 9.8 * dt; const nx = this.pos[0] + this.v.x * dt, nz = this.pos[2] + this.v.z * dt; this.near = [...this.w.grid.near(nx, nz, 1)]; let hit = false; for (const b of this.near) if (b.what !== 'wire' && sphereBox(b, nx, this.pos[1] + 0.8, nz, 0.25)) hit = true; if (hit) this.v.x = this.v.z = 0; else { this.pos[0] = nx; this.pos[2] = nz; } this.pos[1] += this.v.y * dt; const y = this.w.ground(this.pos[0], this.pos[2]); if (this.pos[1] <= y) { this.pos[1] = y; this.v.set(this.v.x * 0.35, 0, this.v.z * 0.35); if (this.v.lengthSq() < 0.3) this.v.set(0, 0, 0); } }
    if (!this.alive) { if ((this.fallen += dt) < 2.5) { B.legs('Idle'); B.update(dt); this.place(dt); } return; }
    if (this.ride) { this.seated(dt, far); return; }
    if (this.down) this.wounded(dt); else if (this.yielded) { B.pitch *= Math.exp(-dt * 5); if (this.goal) this.walk(dt, 'jog'); if (!this.goal) { B.legs('Idle'); B.pose = 'yield'; B.busy = ''; } } else if (this.duel || !this.drone(dt, g)) this.act(dt, g);
    B.detail(far / (this.w.focus?.m ?? 1)); if (this.root.visible) { if (far < 60 && !this.moving && B.lie < 0.5) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); for (const i of [0, 1]) { const k = i ? 1 : -1, x = this.pos[0] + c * 0.12 * k + s * 0.2 * k, z = this.pos[2] - s * 0.12 * k + c * 0.2 * k; B.feet[i] = this.w.ground(x, z) - this.pos[1]; } } else B.feet[0] = B.feet[1] = 0; B.update(dt, far > 420); } else B.snap(); this.place(dt);
  }
  /** On the roof, legs over the side, going where the vehicle goes. */
  private seated(dt: number, far: number) { const { u, i } = this.ride!, seat = u.model.seats![i], B = this.body; B.legs('Idle'); B.pose = 'sit'; B.busy = ''; u.group.updateMatrixWorld(); N.copy(seat.p).applyMatrix4(u.group.matrixWorld); this.pos[0] = N.x; this.pos[1] = N.y; this.pos[2] = N.z; this.yaw = u.yaw + seat.yaw; if (this.root.visible) B.update(dt, far > 420); this.root.position.copy(N); this.root.quaternion.copy(u.group.quaternion).multiply(YAW.setFromAxisAngle(Y, seat.yaw)); this.tilt.identity(); }
  /** Off the roof and onto the ground beside it. */
  jump() { const R = this.ride; if (!R) return; const { u } = R, seat = u.model.seats![R.i]; this.ride = null; const a = u.yaw + seat.yaw, x = -Math.sin(a), z = -Math.cos(a); this.pos[0] += x * 0.7; this.pos[2] += z * 0.7; this.v.set(x * 2.4, 0.8, z * 2.4); this.yaw = a; }
  /** Shoot at the player's drone, and scatter when it comes close. True while that is all he thinks about. */
  private drone(dt: number, g: Game): boolean {
    const d = g.drone, live = !this.squad.friend && !g.combat.over && !g.reaper && g.phase === 'fly' && d.armed && !d.crashed, D = live ? dist3(d.p, this.pos) : 1e9; if (D < 85 && !g.mission.practice) this.alert = Math.min(8, this.alert + dt * (D < 45 ? 5 : 2)); else this.alert = Math.max(0, this.alert - dt); if (this.alert <= 1.5 || !live || this.supp > 0.9) { this.flee = null; return false; }
    if (this.patient) { this.patient.helper = null; this.patient = null; } this.body.tube = false; this.cool -= dt;
    if (D < 26 && this.squad.r > 3) { if (!this.flee) { const a = Math.atan2(this.pos[0] - d.p[0], this.pos[2] - d.p[2]) + (this.r() - 0.5) * 1.6; this.flee = [this.pos[0] + Math.sin(a) * 14, this.pos[2] + Math.cos(a) * 14]; } this.goal = this.flee; this.spot = null; this.walk(dt, 'run'); if (!this.goal) this.flee = null; return true; }
    this.flee = this.goal = null; this.face(Math.atan2(d.p[0] - this.pos[0], d.p[2] - this.pos[2]) + Math.PI, dt, 7); this.body.legs('Idle'); const up = Math.atan2(d.p[1] - this.pos[1] - 1.4, Math.hypot(d.p[0] - this.pos[0], d.p[2] - this.pos[2])); this.body.pose = this.armed ? 'aim' : 'duck'; this.body.pitch += (up - this.body.pitch) * Math.min(1, dt * 8);
    if (this.armed && D < 130 && this.cool < 0) { if (this.burst <= 0) { if (!this.w.sees([this.pos[0], this.pos[1] + 1.4, this.pos[2]], d.p)) { this.cool = 0.4; return true; } this.burst = 3 + Math.floor(this.r() * 4); } this.burst--; this.cool = this.burst > 0 ? 0.1 : 0.9 + this.r() * 1.8; this.fired = g.time; this.body.kick = 1; g.shootAt(this); } return true;
  }
  face(yaw: number, dt: number, k: number) { this.yaw += turn(yaw - this.yaw) * Math.min(1, dt * k); this.dir = this.yaw + Math.PI; }
  private walk(dt: number, pace: Pace) {
    const P = PACE[pace], B = this.body; B.tube = false; B.pitch *= Math.exp(-dt * 6); if (this.go(dt, P.v * (pace === 'run' || pace === 'jog' ? this.kit.pace : 1))) { this.goal = null; this.stuck = 0; this.speed = 0; return; }
    this.yaw += turn(this.dir + (pace === 'drag' ? 0 : Math.PI) - this.yaw) * Math.min(1, dt * 9); B.pose = this.duel ? 'dash' : P.pose; const k = this.speed / P.v; B.legs(k > 0.1 ? P.clip : 'Idle', (P.rate * Math.max(0.2, k)) / this.root.scale.x); }
  private act(dt: number, g: Game) {
    const B = this.body; if (!g.combat.busy(this)) this.stroll(dt);
    if (this.goal && !(this.halt > g.time)) { this.walk(dt, this.pace); if (this.goal) return; } B.legs('Idle'); B.pose = this.armed || this.stance === 'treat' ? this.stance : this.stance === 'ready' ? 'ready' : 'duck'; B.tube = this.stance === 'launch'; B.busy = this.stance === 'treat' ? 'work' : '';
    if (this.aimAt) { const a = this.aimAt, dx = a[0] - this.pos[0], dz = a[2] - this.pos[2]; this.face(Math.atan2(dx, dz) + Math.PI, dt, 7); const e = clamp(Math.atan2(a[1] - this.pos[1] - EYES[this.stance], Math.hypot(dx, dz)), -0.6, 0.9); B.pitch += (e - B.pitch) * Math.min(1, dt * 8); } else B.pitch *= Math.exp(-dt * 5);
  }
  /** Nothing going on: stand about, or walk a few steps. */
  private stroll(dt: number) {
    this.stance = 'ready'; this.pace = 'walk'; this.aimAt = null; this.wait -= dt; if (this.goal || this.wait > 0) return; this.wait = 3 + this.r() * 7; const p = this.squad.path;
    if (p) { this.leg = clamp(this.leg + (this.r() < 0.5 ? -1 : 1), 0, p.length - 1); this.goal = [p[this.leg][0], p[this.leg][1]]; } else { const a = this.r() * 6.28, q = this.r() * this.squad.r, c = this.late ? this.team.at : [this.squad.x, this.squad.z]; this.goal = [c[0] + Math.cos(a) * q, c[1] + Math.sin(a) * q]; }
  }
  /** Drag himself a little way, then lie on his back and wave until somebody comes. */
  private wounded(dt: number) {
    const B = this.body; this.downT += dt; B.legs('Idle'); B.pitch = 0; const h = this.helper;
    if (h && h.patient === this && h.pace === 'drag' && h.goal) { B.busy = ''; B.pose = 'back'; this.yaw += turn(h.yaw - this.yaw) * Math.min(1, dt * 6); const x = h.pos[0] - Math.sin(h.yaw) * REACH, z = h.pos[2] - Math.cos(h.yaw) * REACH, k = Math.min(1, dt * 6); this.pos[0] += (x - this.pos[0]) * k; this.pos[2] += (z - this.pos[2]) * k; this.pos[1] = this.w.ground(this.pos[0], this.pos[2]); return; }
    if (this.safe || h) { this.goal = null; B.busy = ''; B.pose = 'back'; return; }
    if (this.downT < 1.6) return; if (this.downT < 11 && this.goal) { B.busy = 'crawl'; if (this.go(dt, 0.22)) this.goal = null; this.yaw += turn(this.dir + Math.PI - this.yaw) * Math.min(1, dt * 1.5); B.pose = 'crawl'; } else { this.goal = null; B.pose = 'back'; B.busy = 'wave'; }
  }
  private place(dt: number) {
    const L = this.body.lie; YAW.setFromAxisAngle(Y, this.yaw); if (L > 0.05) { const n = this.w.terrain.normal(this.pos[0], this.pos[2], 0.7); N.set(n[0], n[1], n[2]); LEAN.setFromUnitVectors(Y, N); FLAT.identity().slerp(LEAN, L); } else FLAT.identity(); this.tilt.slerp(FLAT, Math.min(1, dt * 8)); this.root.position.set(this.pos[0], this.pos[1], this.pos[2]); this.root.quaternion.copy(this.tilt).multiply(YAW);
  }
  dispose() { this.body.dispose(); this.w.scene.remove(this.root); if (this.lost) this.w.scene.remove(this.lost); if (this.patient) this.patient.helper = null; if (this.helper) this.helper.patient = null; }
}
const Y = new THREE.Vector3(0, 1, 0), N = new THREE.Vector3(), YAW = new THREE.Quaternion(), LEAN = new THREE.Quaternion(), FLAT = new THREE.Quaternion();
