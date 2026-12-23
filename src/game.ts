import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Drone, DT, type AirframeId, type Impact, type Tune, type Vec3 } from './physics';
import type { Controls } from './input';
import type { World } from './world';
import type { Effects } from './effects';
import type { Sound } from './audio';
import type { MissionDef, SquadDef, UnitDef } from './missions';
import { makeVehicle, type VehicleKind, type VehicleModel } from './vehicles';
import { Kit, rayBox, sphereBox, type Box } from './kit';
import { clamp, lerp, rng, smooth } from './noise';

export const UNIT_NAMES: Record<VehicleKind, string> = { tank: 'Tank', apc: 'APC', truck: 'Truck', jammer: 'Jammer', howitzer: 'Howitzer', fueltank: 'Fuel tank', ammo: 'Ammo stack' };
const VALUE: Record<VehicleKind, number> = { tank: 500, apc: 350, truck: 150, jammer: 400, howitzer: 300, fueltank: 250, ammo: 200 };
const dist3 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Unit {
  model: VehicleModel; pos: Vec3 = [0, 0, 0]; yaw = 0; hp = 1; alive = true; boxes: Box[]; halted = false; speed = 0; private stall = 0; private seen = new Set<Unit>(); s = 0; lateral = 0; group: THREE.Group; toss: { v: THREE.Vector3; w: THREE.Vector3 } | null = null; private q = new THREE.Quaternion();
  constructor(public def: UnitDef, private w: World) {
    this.model = makeVehicle(def.kind, w.mats, def.variant ?? 0); this.group = this.model.group; this.boxes = this.model.boxes.map((b) => ({ ...b, ref: this })); this.yaw = def.yaw ?? 0; this.pos = [def.x, 0, def.z];
    if (def.route) this.s = def.route.from; this.place(0); if (this.model.turret && def.kind !== 'jammer') this.model.turret.rotation.y = (def.variant ? 0.35 : -0.25); w.scene.add(this.group);
  }
  get name() { return UNIT_NAMES[this.def.kind]; }
  get centre(): Vec3 { return [this.pos[0], this.pos[1] + this.model.height * 0.5, this.pos[2]]; }
  private road(s: number): [number, number, number] { const p = this.w.terrain.roads[this.def.route!.road].pts, f = clamp(s, 0, 0.9999) * (p.length - 1), i = Math.floor(f), t = f - i, a = p[i], b = p[Math.min(p.length - 1, i + 1)]; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), Math.atan2(b[0] - a[0], b[1] - a[1])]; }
  place(dt: number) {
    const r = this.def.route;
    if (r) { const dir = Math.sign(r.to - r.from), [x, z, a] = this.road(this.s), h = a + (dir < 0 ? Math.PI : 0); this.pos[0] = x + Math.cos(a) * this.lateral; this.pos[2] = z - Math.sin(a) * this.lateral; const want = h + Math.PI, d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)); this.yaw += dt ? d * Math.min(1, dt * 2) : d; }
    this.pos[1] = this.w.ground(this.pos[0], this.pos[2]);
    const n = new THREE.Vector3(...this.w.terrain.normal(this.pos[0], this.pos[2], 2.2)); this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw));
    if (dt) this.group.quaternion.slerp(this.q, Math.min(1, dt * 5)); else this.group.quaternion.copy(this.q); this.group.position.set(...this.pos); this.group.updateMatrix();
    const M = new THREE.Matrix4(), v = new THREE.Vector3(); this.model.boxes.forEach((b, i) => { M.set(b.m[0], b.m[3], b.m[6], b.c[0], b.m[1], b.m[4], b.m[7], b.c[1], b.m[2], b.m[5], b.m[8], b.c[2], 0, 0, 0, 1).premultiply(this.group.matrix); const e = M.elements; v.setFromMatrixPosition(M); this.boxes[i].c = [v.x, v.y, v.z]; this.boxes[i].m = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]; });
  }
  update(dt: number, t: number, units: Unit[], fx: Effects) {
    if (this.def.kind === 'jammer' && this.alive) this.model.turret!.rotation.y = t * 0.9;
    if (this.toss) { const g = this.model.turret!, T = this.toss; T.v.y -= 9.8 * dt; g.position.addScaledVector(T.v, dt); g.rotation.x += T.w.x * dt; g.rotation.z += T.w.z * dt; const y = this.w.ground(g.position.x, g.position.z) + 0.35; if (g.position.y < y) { g.position.y = y; if (T.v.y < -3) { T.v.multiplyScalar(0.3).setY(-T.v.y * 0.25); T.w.multiplyScalar(0.4); fx.dust(g.position.x, y, g.position.z, 2.5); } else this.toss = null; } }
    const r = this.def.route; if (!r || !this.alive || this.halted) { this.speed = 0; return; }
    const dir = Math.sign(r.to - r.from), L = this.w.terrain.roads[r.road].pts.length * 2; let want = r.speed, lat = 0;
    // A fresh loss ahead stops everyone behind it while they work out a way past
    for (const u of units) if (u !== this && u.def.route && !u.alive && !this.seen.has(u)) { this.seen.add(u); const dx = u.pos[0] - this.pos[0], dz = u.pos[2] - this.pos[2]; if (-dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw) > 0) this.stall = 40; }
    if (this.stall > 0) { this.stall -= dt; want = 0; }
    for (const u of units) { if (u === this || (!u.def.route && u.alive)) continue; const dx = u.pos[0] - this.pos[0], dz = u.pos[2] - this.pos[2], f = -dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw), d = Math.hypot(dx, dz); if (f > 0 && d < 24) { if (!u.alive || u.halted) lat = 5.2; else if (d < 14) want = Math.min(want, u.speed * 0.9); } }
    if ((this.s - r.to) * dir >= 0) want = 0; this.speed += clamp(want - this.speed, -4 * dt, 1.6 * dt); this.lateral += clamp(lat - this.lateral, -1.8 * dt, 1.8 * dt); this.s += dir * this.speed * dt / L; if (this.speed > 0.1) { this.place(dt); if (Math.random() < dt * this.speed * 1.6) fx.dust(this.pos[0] + Math.sin(this.yaw) * 3, this.pos[1], this.pos[2] + Math.cos(this.yaw) * 3, 1.5); }
  }
  get arrived() { const r = this.def.route; return !!r && (this.s - r.to) * Math.sign(r.to - r.from) >= -0.001; }
  kill(fx: Effects) {
    this.alive = false; this.hp = 0; const k = this.def.kind, b = this.w.mats.burnt; this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.mat !== 'earth') m.material = b; });
    const c = this.centre; if (k === 'fueltank') this.group.scale.set(1.02, 0.72, 1.02);
    if (k === 'tank' && this.model.turret) { const g = this.model.turret; g.updateWorldMatrix(true, false); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); g.matrixWorld.decompose(p, q, s); this.group.remove(g); g.position.copy(p); g.quaternion.copy(q); this.w.scene.add(g); this.toss = { v: new THREE.Vector3((Math.random() - 0.5) * 6, 9 + Math.random() * 5, (Math.random() - 0.5) * 6), w: new THREE.Vector3(3 + Math.random() * 3, 0, Math.random() * 4 - 2) }; this.boxes = this.boxes.filter((x) => x.what === 'hull'); }
    if (k === 'jammer') { this.model.turret!.rotation.z = 1.2; this.model.turret!.position.y = 3.4; }
    fx.burn(c[0], c[1] + 0.6, c[2], k === 'fueltank' ? 4 : k === 'howitzer' || k === 'ammo' ? 0.9 : 1.5, k === 'fueltank' ? 1 : 0.75, k === 'howitzer' ? 40 : 1e9); this.w.terrain.addScorch(this.pos[0], this.pos[2], k === 'fueltank' ? 16 : 6.5);
  }
  dispose() { this.w.scene.remove(this.group); if (this.model.turret) this.w.scene.remove(this.model.turret); this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}

type Act = 'Idle' | 'Walk' | 'Run';
export class Soldier {
  root: THREE.Object3D; mixer: THREE.AnimationMixer; acts: Record<Act, THREE.AnimationAction>; cur: Act = 'Idle'; pos: Vec3; yaw: number; alive = true; alert = 0; private goal: [number, number] | null = null; private wait = 0; private burst = 0; private cool = 1 + Math.random() * 2; private v = new THREE.Vector3(); private fall = 0; private fallAxis = 0; private leg = 0;
  constructor(private w: World, public squad: SquadDef, private r: () => number) {
    const a = r() * 6.28, q = Math.sqrt(r()) * squad.r; this.pos = [squad.x + Math.cos(a) * q, 0, squad.z + Math.sin(a) * q]; if (squad.path) { this.leg = Math.floor(r() * squad.path.length); this.pos = [squad.path[this.leg][0], 0, squad.path[this.leg][1]]; }
    this.pos[1] = w.ground(this.pos[0], this.pos[2]); this.yaw = r() * 6.28; this.root = cloneSkinned(w.soldier.scene); this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    this.mixer = new THREE.AnimationMixer(this.root); const clip = (n: string) => this.mixer.clipAction(THREE.AnimationClip.findByName(w.soldier.animations, n)!); this.acts = { Idle: clip('Idle'), Walk: clip('Walk'), Run: clip('Run') }; this.acts.Idle.play(); this.mixer.update(r() * 3); w.scene.add(this.root); this.apply();
  }
  private play(a: Act) { if (a === this.cur) return; this.acts[a].reset().fadeIn(0.2).play(); this.acts[this.cur].fadeOut(0.2); this.cur = a; }
  private apply() { this.root.position.set(...this.pos); this.root.rotation.set(0, this.yaw, 0); }
  get chest(): Vec3 { return [this.pos[0], this.pos[1] + 1.35, this.pos[2]]; }
  hit(from: ArrayLike<number>, power: number) { if (!this.alive) return; this.alive = false; const dx = this.pos[0] - from[0], dz = this.pos[2] - from[2], l = Math.hypot(dx, dz) || 1; this.v.set(dx / l * power, power * 0.75, dz / l * power); this.fallAxis = this.r() < 0.5 ? -1 : 1; this.mixer.stopAllAction(); this.acts.Idle.reset().play(); this.mixer.update(0.4); }
  update(dt: number, g: Game, cam: THREE.Vector3) {
    const far = Math.hypot(this.pos[0] - cam.x, this.pos[2] - cam.z); this.root.visible = far < 900;
    if (!this.alive) { if (this.fall < 1 || this.v.lengthSq() > 0.01) { this.fall = Math.min(1, this.fall + dt * 2.4); this.v.y -= 9.8 * dt; this.pos[0] += this.v.x * dt; this.pos[1] += this.v.y * dt; this.pos[2] += this.v.z * dt; const y = this.w.ground(this.pos[0], this.pos[2]); if (this.pos[1] <= y) { this.pos[1] = y; this.v.set(this.v.x * 0.4, 0, this.v.z * 0.4); if (this.v.lengthSq() < 0.2) this.v.set(0, 0, 0); } this.apply(); this.root.rotateX(this.fallAxis * 1.5 * smooth(0, 1, this.fall)); this.root.position.y += 0.12 * this.fall; } return; }
    const d = g.drone, live = g.phase === 'fly' && d.armed && !d.crashed, D = live ? dist3(d.p, this.pos) : 1e9; if (D < 85 && !g.mission.practice) this.alert = Math.min(8, this.alert + dt * (D < 45 ? 5 : 2)); else this.alert = Math.max(0, this.alert - dt);
    const go = (sp: number) => { const [gx, gz] = this.goal!, dx = gx - this.pos[0], dz = gz - this.pos[2], l = Math.hypot(dx, dz); if (l < 0.6) return true; const want = Math.atan2(dx, dz) + Math.PI; this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 8); const nx = this.pos[0] + dx / l * sp * dt, nz = this.pos[2] + dz / l * sp * dt, y = this.w.ground(nx, nz); for (const b of this.w.grid.near(nx, nz, 1)) if (b.what !== 'wire' && sphereBox(b, nx, y + 0.9, nz, 0.3)) return true; this.pos[0] = nx; this.pos[2] = nz; this.pos[1] = y; return false; };
    if (this.alert > 1.5 && live) {
      const see = D < 130 && this.w.sees(this.chest, d.p); this.cool -= dt;
      if (D < 26 && this.squad.r > 3) { if (!this.goal || this.cur !== 'Run') { const a = Math.atan2(this.pos[0] - d.p[0], this.pos[2] - d.p[2]) + (this.r() - 0.5) * 1.6; this.goal = [this.pos[0] + Math.sin(a) * 14, this.pos[2] + Math.cos(a) * 14]; } this.play('Run'); if (go(4.6)) this.goal = null; }
      else { this.goal = null; this.play('Idle'); this.yaw = Math.atan2(d.p[0] - this.pos[0], d.p[2] - this.pos[2]) + Math.PI;
        if (see && this.cool < 0) { if (this.burst <= 0) this.burst = 3 + Math.floor(this.r() * 4); this.burst--; this.cool = this.burst > 0 ? 0.1 : 0.9 + this.r() * 1.8; g.shootAt(this); } }
    } else {
      this.wait -= dt; if (this.goal) { this.play('Walk'); if (go(1.45)) { this.goal = null; this.wait = 2 + this.r() * 7; } } else { this.play('Idle'); if (this.wait < 0) { const p = this.squad.path; if (p) { this.leg = clamp(this.leg + (this.r() < 0.5 ? -1 : 1), 0, p.length - 1); this.goal = [p[this.leg][0], p[this.leg][1]]; } else { const a = this.r() * 6.28, q = this.r() * this.squad.r; this.goal = [this.squad.x + Math.cos(a) * q, this.squad.z + Math.sin(a) * q]; } } }
    }
    if (far < 320) this.mixer.update(dt); this.apply();
  }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root); this.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose()); this.w.scene.remove(this.root); }
}

export interface Bomb { p: Vec3; v: Vec3; mesh: THREE.Object3D }
export type Phase = 'pick' | 'fly' | 'lost' | 'review' | 'over';
export interface Result { win: boolean; score: number; time: number; used: number; kills: number }
export interface Note { text: string; t: number; bad?: boolean }

export class Game {
  phase: Phase = 'pick'; drone: Drone; units: Unit[] = []; squad: Soldier[] = []; stock: { strike: number; dropper: number }; bombs: Bomb[] = []; bombsLeft = 0; notes: Note[] = []; score = 0; kills = 0; used = 0; time = 0; flightT = 0;
  link = 1; video = 1; jam = 0; private lostT = 0; phaseT = 0; private simAcc = 0; reviewAt: Vec3 = [0, 0, 0]; reviewText = ''; camMode: 'nose' | 'belly' = 'nose'; private rearm = 0; result: Result | null = null; onPhase: (p: Phase) => void = () => {}; private r = rng(4242); carried: THREE.Object3D[] = []; private secondary: { t: number; f: () => void }[] = []; infinite = false; private prevP: Vec3 = [0, 0, 0]; alpha = 0; type: AirframeId = 'strike'; armedAt = 0;
  constructor(public w: World, public fx: Effects, public snd: Sound, public mission: MissionDef, public tune: Tune) {
    this.stock = { ...mission.drones }; this.drone = new Drone('strike', tune, { groundHeight: w.ground, collide: w.collide, wind: w.wind, gust: w.gust });
    this.units = mission.units.map((u) => new Unit(u, w)); for (const s of mission.squads) for (let i = 0; i < s.n; i++) this.squad.push(new Soldier(w, s, this.r)); w.dynamic = []; this.syncBoxes();
  }
  private syncBoxes() { this.w.dynamic = this.units.flatMap((u) => u.boxes); }
  say(text: string, bad = false) { this.notes.push({ text, t: this.time, bad }); if (this.notes.length > 5) this.notes.shift(); }
  private set(p: Phase) { this.phase = p; this.phaseT = 0; this.onPhase(p); }
  get primaries() { const u = this.units.filter((x) => x.def.primary), s = this.squad.filter((x) => x.squad.primary); return { total: u.length + s.length, left: u.filter((x) => x.alive).length + s.filter((x) => x.alive).length }; }

  launch(type: 'strike' | 'dropper') {
    if (this.stock[type] <= 0) return; this.type = type; const h = this.w.home; this.drone.setAirframe(type); this.drone.reset([h[0], h[1] + 0.09, h[2]], this.w.terrain.map.pad.yaw); this.w.gather(h[0], h[2]);
    this.bombsLeft = type === 'dropper' ? 4 : 0; this.camMode = 'nose'; this.link = this.video = 1; this.lostT = 0; this.flightT = 0; this.rearm = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.set('fly');
  }
  tryArm(c: Controls, on = true): void {
    const d = this.drone; if (this.phase !== 'fly') return; if (!on) { d.armed = false; return; } if (d.armed || d.crashed) return;
    if (!c.centering && c.throttle > 0.08) { this.say('Throttle must be down to arm', true); return; } d.armed = true; this.armedAt = this.time; this.snd.beep(1500, 0.08); 
  }
  /** Strike: detonate by hand. Dropper: release one munition. */
  fire() {
    const d = this.drone; if (this.phase !== 'fly' || d.crashed) return;
    if (this.type === 'strike') { if (d.armed && this.flightT > 1) this.detonate(null); return; }
    if (this.bombsLeft <= 0) { this.say('No munitions left. Land on the pad to rearm', true); return; }
    this.bombsLeft--; const k = new Kit(); k.cyl('paint', 0.042, 0.2, 0, 0, 0, 'y', 12); k.cyl('dark', 0.012, 0.16, 0, 0.17, 0, 'y', 8); for (let i = 0; i < 4; i++) k.box('white', 0.09, 0.06, 0.005, 0, 0.23, 0, { ry: i * 0.785 }); const g = new THREE.ConeGeometry(0.042, 0.08, 12); g.rotateX(Math.PI); k.geo('paint', g, 0, -0.14, 0);
    const mesh = k.build(this.w.mats), R = d.matrix(), p: Vec3 = [d.p[0] - R[1] * 0.18, d.p[1] - R[4] * 0.18, d.p[2] - R[7] * 0.18]; this.w.scene.add(mesh); this.bombs.push({ p, v: [d.v[0] - R[1] * 0.4, d.v[1] - R[4] * 0.4, d.v[2] - R[7] * 0.4], mesh }); d.setPayload(this.bombsLeft / 4); this.snd.click();
  }
  static bombStep(p: Vec3, v: Vec3, wind: Vec3, dt: number) { const ax = v[0] - wind[0], ay = v[1], az = v[2] - wind[2], s = Math.hypot(ax, ay, az), k = 0.5 * 1.225 * 0.42 * 0.0062 / 0.5 * s; v[0] -= ax * k * dt; v[1] -= (ay * k + 9.807) * dt; v[2] -= az * k * dt; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; }
  predict(): Vec3 { const d = this.drone, p: Vec3 = [...d.p], v: Vec3 = [...d.v]; for (let i = 0; i < 700; i++) { Game.bombStep(p, v, this.w.wind, 0.02); if (p[1] < this.w.ground(p[0], p[2])) break; } return p; }

  private trace(a: Vec3, b: Vec3): { p: Vec3; unit?: Unit; part?: string } | null { // swept point against everything solid
    let t = 2, unit: Unit | undefined, part: string | undefined; for (const u of this.units) for (const x of u.boxes) { const q = rayBox(x, a, b); if (q !== null && q < t) { t = q; unit = u; part = x.what; } }
    for (const x of this.w.grid.near(b[0], b[2], 1)) { if (x.what === 'wire') continue; const q = rayBox(x, a, b); if (q !== null && q < t) { t = q; unit = undefined; part = x.what; } }
    if (t <= 1) return { p: [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], unit, part }; const y = this.w.ground(b[0], b[2]); return b[1] < y ? { p: [b[0], y, b[2]] } : null;
  }

  /** Shaped-charge effect depends on where and how squarely it lands; blast handles everything nearby. */
  private strikeUnit(u: Unit, dir: Vec3, part: string | undefined, heavy: boolean) {
    const k = u.def.kind, l = Math.hypot(...dir) || 1, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), along = (dir[0] * fx + dir[2] * fz) / l, down = -dir[1] / l; let dmg = 1.2, why = '';
    if (k === 'tank') {
      if (part === 'cage') { dmg = 0.45; why = 'set off early by the roof cage'; }
      else if (down > 0.62) { dmg = heavy ? 1.2 : 0.62; why = 'through the roof'; }
      else if (along > 0.55) { dmg = 1.1; why = 'into the engine deck'; }
      else if (along < -0.55) { dmg = part === 'turret' ? 0.5 : 0.35; why = 'held by the frontal armour'; }
      else { dmg = Math.abs(along) < 0.42 ? 1.05 : 0.55; why = dmg > 1 ? 'square into the side' : 'glanced off the side'; }
      if (!heavy) dmg *= 0.75;
    } else if (k === 'apc') { dmg = heavy ? 1.2 : 0.7; why = down > 0.6 ? 'through the roof' : 'through the hull'; } else if (!heavy) dmg = k === 'fueltank' ? 0.55 : 1;
    this.damage(u, dmg, why);
  }
  private damage(u: Unit, dmg: number, why = '') {
    if (!u.alive) return; u.hp -= dmg; const name = u.name;
    if (u.hp <= 0) { this.score += VALUE[u.def.kind]; this.kills++; u.kill(this.fx); this.reviewText = `${name} destroyed${why ? ', ' + why : ''}`; this.say(this.reviewText);
      const c = u.centre, k = u.def.kind, size = k === 'fueltank' ? 34 : k === 'ammo' ? 16 : k === 'tank' ? 9 : k === 'truck' && u.def.variant ? 12 : 4; this.secondary.push({ t: k === 'tank' ? 0.35 : 0.12, f: () => this.blast([c[0], c[1], c[2]], size, k === 'fueltank' ? 17 : k === 'ammo' ? 13 : 6, null) }); if (k === 'ammo') for (let i = 0; i < 9; i++) this.secondary.push({ t: 0.6 + this.r() * 5, f: () => { const p: Vec3 = [c[0] + (this.r() - 0.5) * 7, c[1], c[2] + (this.r() - 0.5) * 7]; this.fx.explode(p, 1.2); this.snd.boom(this.ear(p), 1.2); } }); }
    else { if (u.hp < 0.6 && u.def.route) u.halted = true; this.reviewText = `${name} damaged${why ? ', ' + why : ''}`; this.say(this.reviewText, true); this.fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25, u.group); }
    this.syncBoxes();
  }
  private ear(p: ArrayLike<number>) { return this.phase === 'fly' ? dist3(p, this.drone.p) : 60; }
  blast(p: Vec3, size: number, lethal: number, direct: Unit | null) {
    const g = this.w.ground(p[0], p[2]); this.fx.explode(p, size, p[1] - g < 2.5); this.snd.boom(this.ear(p), size); if (p[1] - g < 2) this.w.terrain.addScorch(p[0], p[2], 1.3 + Math.sqrt(size) * 1.1); this.fx.shake = Math.max(this.fx.shake, Math.min(1, size * 3 / (this.ear(p) + 4)));
    for (const s of this.squad) { if (!s.alive) continue; const d = dist3(p, s.chest); if (d > lethal * 1.5) continue; const cover = this.w.terrain.clear([p[0], p[1] + 0.5, p[2]], s.chest) && !this.w.grid.blocked([p[0], p[1] + 0.3, p[2]], s.chest) ? 1 : 0.15; if (this.r() < cover * (1 - smooth(lethal * 0.55, lethal * 1.5, d))) { s.hit(p, 2.2 + 5 * size ** 0.3 / (1 + d * 0.5)); this.score += 40; this.kills++; } else s.alert = 8; }
    for (const u of this.units) { if (!u.alive || u === direct) continue; const d = Math.max(0, dist3(p, u.centre) - u.model.radius * 0.8); const k = u.def.kind, soft = k === 'tank' ? 0.12 : k === 'apc' ? 0.3 : 1; if (d < lethal * 0.45) { const h = soft * (1 - d / (lethal * 0.45)) * Math.min(1.6, size / 2.2); if (h > 0.12) this.damage(u, h, 'by the blast'); } }
    const D = this.drone, dd = dist3(p, D.p); if (this.phase === 'fly' && dd < lethal * 1.2) { const k = (1 - dd / (lethal * 1.2)) * 9; for (let i = 0; i < 3; i++) D.v[i] += (D.p[i] - p[i]) / (dd || 1) * k; D.w[0] += (this.r() - 0.5) * k * 2; D.w[2] += (this.r() - 0.5) * k * 2; if (dd < lethal * 0.5) { D.crashed = true; D.armed = false; } }
  }
  private detonate(hit: Impact | null) {
    const d = this.drone, box = hit?.ref as Unit | undefined, u = box instanceof Unit ? box : null, p: Vec3 = hit ? [...hit.p] : [...d.p], dir: Vec3 = [...this.preV]; d.armed = false; d.crashed = true; this.reviewText = ''; this.phaseEnd(p); if (u) this.strikeUnit(u, dir, hit?.what, true); this.blast(p, 3.2, 7.5, u); if (!this.reviewText) this.reviewText = this.kills > this.killsBefore ? `${this.kills - this.killsBefore} hit by the blast` : hit?.what === 'tree' ? 'Hit a tree' : hit?.what === 'pole' || hit?.what === 'mast' ? 'Hit a mast' : hit && hit.what !== 'ground' && !u ? 'Hit an obstacle' : 'Missed'; 
  }
  private killsBefore = 0; private preV: Vec3 = [0, 0, 0]; private pendingWhat = '';
  private phaseEnd(p: Vec3) { this.reviewAt = p; this.killsBefore = this.kills; this.set('lost'); }

  shootAt(s: Soldier) {
    const d = this.drone, a = s.chest, D = dist3(a, d.p), sp = d.speed, n: Vec3 = [(d.p[0] - a[0]) / D, (d.p[1] - a[1]) / D, (d.p[2] - a[2]) / D], e = 0.012 + sp * 0.0016; const dir: Vec3 = [n[0] + (this.r() - 0.5) * e * 2, n[1] + (this.r() - 0.5) * e * 2, n[2] + (this.r() - 0.5) * e * 2]; this.fx.tracer(a, dir, D * 1.6); this.snd.shot(D);
    const pHit = 0.034 / (1 + (D / 32) ** 2) / (1 + (sp / 9) ** 2); if (this.r() < pHit) { const i = Math.floor(this.r() * 4); d.eff[i] *= 0.55 + this.r() * 0.3; this.fx.spark(d.p); this.say('Hit by small arms. Motor losing thrust', true); this.snd.click(); if (this.r() < 0.2) { d.crashed = true; d.armed = false; } }
  }

  update(dt: number, c: Controls, cam: THREE.Vector3) {
    this.time += dt; this.phaseT += dt; const d = this.drone;
    if (this.phase === 'fly') {
      Object.assign(d.rc, { roll: c.roll, pitch: c.pitch, yaw: c.yaw, throttle: c.throttle });
      if (this.link < 0.04) Object.assign(d.rc, { roll: 0, pitch: 0, yaw: 0 }); this.w.gather(d.p[0], d.p[2]); if (this.infinite || this.mission.practice) d.soc = Math.max(d.soc, 0.75);
      const fol = this.w.foliage(...d.p); d.impact = null; this.simAcc = Math.min(this.simAcc + dt, 0.05); this.preV = [...d.v]; let hit: Impact | null = null;
      while (this.simAcc >= DT) { this.simAcc -= DT; this.prevP = [...d.p]; const v0: Vec3 = [...d.v]; d.step(); if (fol > 0) for (let i = 0; i < 3; i++) { d.v[i] *= 1 - fol * 2.4 * DT; d.w[i] += (this.r() - 0.5) * fol * 0.5 * Math.min(1, d.speed / 6); } if (d.impact && !hit) { const im = d.impact as Impact; if (this.type === 'strike' && this.flightT > 1.5 && im.speed > 2.6 && !(im.what === 'wire' || im.what === 'glass')) { hit = im; this.preV = v0; break; } } }
      this.alpha = this.simAcc / DT; if (d.armed) this.flightT += dt;
      const im = d.impact as Impact | null;
      if (hit) { this.detonate(hit); }
      else if (im && im.speed > 1.5) { this.fx.spark(im.p, 5); this.snd.click(); if (im.what === 'wire') { d.w[0] += (this.r() - 0.5) * 30; d.w[2] += (this.r() - 0.5) * 30; this.say('Hit a power line', true); } if (d.crashed) { this.pendingWhat = im.what; } }
      if (this.phase === 'fly') this.fly(dt);
      const agl = d.p[1] - this.w.ground(d.p[0], d.p[2]); if (d.armed && agl < 2.6 && d.om[0] > 500 && Math.random() < dt * 26 * (1 - agl / 2.6)) this.fx.dust(d.p[0], d.p[1] - agl, d.p[2], 0.8, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
    } else if (this.phase === 'lost' && this.phaseT > 0.75) this.set('review');
    else if (this.phase === 'review' && this.phaseT > 5 && !this.bombs.length) this.next();
    for (const s of this.secondary) s.t -= dt; const due = this.secondary.filter((s) => s.t <= 0); this.secondary = this.secondary.filter((s) => s.t > 0); due.forEach((s) => s.f());
    for (const b of this.bombs) { const steps = Math.ceil(dt / 0.008); for (let i = 0; i < steps; i++) { const a: Vec3 = [...b.p]; Game.bombStep(b.p, b.v, this.w.wind, dt / steps); const h = this.trace(a, b.p); if (h) { this.w.scene.remove(b.mesh); b.mesh = null as unknown as THREE.Object3D; const k0 = this.kills; this.reviewText = ''; if (h.unit) this.strikeUnit(h.unit, b.v, h.part, false); this.blast(h.p, 1.5, 6, h.unit ?? null); if (this.kills > k0 && !this.reviewText) this.say(`${this.kills - k0} down`); break; } } if (b.mesh) { b.mesh.position.set(...b.p); b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...b.v).normalize()); } }
    this.bombs = this.bombs.filter((b) => b.mesh);
    let moved = false; for (const u of this.units) { u.update(dt, this.time, this.units, this.fx); moved ||= u.speed > 0.05; } if (moved) this.syncBoxes(); for (const s of this.squad) s.update(dt, this, cam);
    this.fx.update(dt, cam); this.checkEnd();
  }

  private fly(dt: number) {
    const d = this.drone, h = this.w.home, ant: Vec3 = [h[0] + 5, h[1] + 7, h[2] + 5], D = dist3(d.p, ant), los = this.w.terrain.clear(ant, d.p); this.jam = 0; for (const u of this.units) if (u.alive && u.def.kind === 'jammer') this.jam = Math.max(this.jam, 1 - smooth(40, 330, dist3(d.p, u.pos)));
    // Terrain between you and the antenna costs far more video than distance does.
    const walls = !this.w.sees(ant, d.p) ? 0.12 : 0, base = 1.12 - (D / 2600) ** 1.5 - (los ? 0 : 0.16 + 0.55 * smooth(250, 1400, D)) - walls * smooth(80, 700, D), q = Math.max(base - this.jam * 0.7, Math.min(base, 0.24)), flick = (this.r() - 0.5) * 0.4 * (1 - clamp(q, 0, 1)); this.video += (clamp(q + flick, 0, 1) - this.video) * Math.min(1, dt * 7); this.link += (clamp(q + 0.28, 0, 1) - this.link) * Math.min(1, dt * 4);
    if (!this.w.inBounds(d.p[0], d.p[2])) this.video = this.link = 0; this.lostT = this.video < 0.05 ? this.lostT + dt : 0;
    if (this.lostT > 2.5) { this.reviewText = 'Video link lost'; d.armed = false; d.crashed = true; this.say(this.reviewText, true); this.phaseEnd([...d.p]); return; }
    if (d.crashed) { this.lostT += dt; const t = this.pendingWhat; this.reviewText = t === 'tree' ? 'Crashed into a tree' : t === 'wire' ? 'Caught a power line' : 'Drone lost'; if (this.type === 'strike' && this.flightT > 1.5) { this.detonate(null); return; } if ((this.crashT += dt) > 1.6) { this.crashT = 0; this.say(this.reviewText, true); this.phaseEnd([...d.p]); } return; } this.crashT = 0;
    if (d.vbat / d.air.cells < 3.05 && d.soc < 0.06) { d.armed = false; this.say('Battery empty', true); }
    // Rearm on the pad
    if (this.type === 'dropper' && d.onGround && Math.hypot(d.p[0] - h[0], d.p[2] - h[2]) < 4 && (this.bombsLeft < 4 || d.soc < 0.9) && this.flightT > 3) { this.rearm += dt; if (this.rearm > 3) { this.rearm = 0; this.bombsLeft = 4; d.setPayload(1); d.soc = 1; this.say('Rearmed, fresh battery'); this.snd.beep(1200, 0.15); } } else this.rearm = 0;
  }
  private crashT = 0;
  get rearming() { return this.rearm / 3; }
  next() { if (this.checkEnd(true)) return; this.set('pick'); }
  private checkEnd(force = false): boolean {
    if (this.phase === 'over' || (this.mission.practice && !force)) return this.phase === 'over'; const p = this.primaries, busy = this.phase === 'lost' || this.phase === 'review' || this.secondary.length > 0; if (this.mission.practice) { if (p.left === 0) { this.end(true); return true; } return false; }
    if (busy && !force) return false; if (p.left === 0) { this.end(true); return true; } if (this.mission.id === 'convoy' && this.units.some((u) => u.def.route && u.alive && u.arrived)) { this.say('The column got through', true); this.end(false); return true; }
    if (this.phase !== 'fly' && this.stock.strike + this.stock.dropper <= 0 && !this.bombs.length) { this.end(false); return true; } return false;
  }
  private end(win: boolean) { const left = this.stock.strike + this.stock.dropper; this.result = { win, score: this.score + (win && !this.mission.practice ? left * 150 : 0), time: this.time, used: this.used, kills: this.kills }; this.drone.armed = false; this.set('over'); }
  dispose() { this.units.forEach((u) => u.dispose()); this.squad.forEach((s) => s.dispose()); this.bombs.forEach((b) => this.w.scene.remove(b.mesh)); this.fx.clear(); this.w.dynamic = []; this.w.terrain.scorch.forEach((s) => s.set(0, 0, 0, 0)); }
}
