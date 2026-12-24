import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Drone, DT, type AirframeId, type Impact, type Tune, type Vec3 } from './physics';
import type { Controls } from './input';
import type { World } from './world';
import type { Effects } from './effects';
import type { Sound } from './audio';
import type { MissionDef, SquadDef, UnitDef } from './missions';
import { charredOf, makeVehicle, type VehicleKind, type VehicleModel } from './vehicles';
import { Kit, rayBox, sphereBox, type Box } from './kit';
import { clamp, lerp, rng, smooth } from './noise';
import { Director, type Mark } from './objectives';
import { Reaper, STORES, storeModel, type Store } from './reaper';

export type Craft = 'strike' | 'dropper' | 'reaper';

export const UNIT_NAMES: Record<VehicleKind, string> = { tank: 'Tank', apc: 'APC', truck: 'Truck', jammer: 'Jammer', howitzer: 'Field gun', fueltank: 'Fuel tank', ammo: 'Ammo stack', heli: 'Helicopter' };
const VALUE: Record<VehicleKind, number> = { tank: 500, apc: 350, truck: 150, jammer: 400, howitzer: 300, fueltank: 250, ammo: 200, heli: 1000 };
const dist3 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Unit {
  /** Waiting for a stage to send it; the one that matters among lookalikes; shot down and on the way to the ground */
  held = false; real = false; falling = false; private leg = 0; private hover = 0; private vel = new THREE.Vector3(); private twist = 0; onCrash: (() => void) | null = null; onLand: (() => void) | null = null; private end: number;
  model: VehicleModel; pos: Vec3 = [0, 0, 0]; yaw = 0; hp = 1; alive = true; boxes: Box[]; halted = false; speed = 0; private stall = 0; private seen = new Set<Unit>(); s = 0; lateral = 0; group: THREE.Group; toss: { v: THREE.Vector3; w: THREE.Vector3 } | null = null; private q = new THREE.Quaternion();
  constructor(public def: UnitDef, private w: World) {
    this.model = makeVehicle(def.kind, w.mats, def.variant ?? 0); this.group = this.model.group; this.boxes = this.model.boxes.map((b) => ({ ...b, ref: this })); this.yaw = def.yaw ?? 0; this.pos = [def.x, 0, def.z];
    this.end = def.route?.to ?? 0; this.held = !!def.hold; if (def.route) this.s = def.route.from; if (def.fly) { const [a, b] = def.fly.path; this.pos = [a[0], w.ground(a[0], a[1]) + a[2], a[1]]; this.yaw = Math.atan2(a[0] - b[0], a[1] - b[1]); this.group.rotation.set(0, this.yaw, 0, 'YXZ'); this.pose(); } else this.place(0); if (this.model.turret && def.kind !== 'jammer' && !def.fly) this.model.turret.rotation.y = (def.variant ? 0.35 : -0.25); w.scene.add(this.group);
  }
  get ours() { return !!this.def.friend; }
  get name() { return this.def.name ?? UNIT_NAMES[this.def.kind]; }
  get centre(): Vec3 { if (this.def.fly && !this.falling) return [this.pos[0], this.pos[1] + 2.2, this.pos[2]]; return [this.pos[0], this.pos[1] + this.model.height * 0.5, this.pos[2]]; }
  private road(s: number): [number, number, number] { const p = this.w.terrain.roads[this.def.route!.road].pts, f = clamp(s, 0, 0.9999) * (p.length - 1), i = Math.floor(f), t = f - i, a = p[i], b = p[Math.min(p.length - 1, i + 1)]; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), Math.atan2(b[0] - a[0], b[1] - a[1])]; }
  place(dt: number) {
    const r = this.def.route;
    if (r) { const dir = Math.sign(this.end - r.from), [x, z, a] = this.road(this.s), h = a + (dir < 0 ? Math.PI : 0); this.pos[0] = x + Math.cos(a) * this.lateral; this.pos[2] = z - Math.sin(a) * this.lateral; const want = h + Math.PI, d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)); this.yaw += dt ? d * Math.min(1, dt * 2) : d; }
    this.pos[1] = this.w.ground(this.pos[0], this.pos[2]);
    const n = new THREE.Vector3(...this.w.terrain.normal(this.pos[0], this.pos[2], 2.2)); this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw));
    if (dt) this.group.quaternion.slerp(this.q, Math.min(1, dt * 5)); else this.group.quaternion.copy(this.q); this.group.position.set(...this.pos); this.pose();
  }
  /** Carry the hit boxes along with the model. */
  private pose() {
    this.group.position.set(...this.pos); this.group.updateMatrix();
    const M = new THREE.Matrix4(), v = new THREE.Vector3(); this.model.boxes.forEach((b, i) => { M.set(b.m[0], b.m[3], b.m[6], b.c[0], b.m[1], b.m[4], b.m[7], b.c[1], b.m[2], b.m[5], b.m[8], b.c[2], 0, 0, 0, 1).premultiply(this.group.matrix); const e = M.elements; v.setFromMatrixPosition(M); this.boxes[i].c = [v.x, v.y, v.z]; this.boxes[i].m = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]; });
  }
  update(dt: number, t: number, units: Unit[], fx: Effects) {
    if (this.def.kind === 'jammer' && this.alive) this.model.turret!.rotation.y = t * 0.9;
    if (this.toss) { const g = this.model.turret!, T = this.toss; T.v.y -= 9.8 * dt; g.position.addScaledVector(T.v, dt); g.rotation.x += T.w.x * dt; g.rotation.z += T.w.z * dt; const y = this.w.ground(g.position.x, g.position.z) + 0.35; if (g.position.y < y) { g.position.y = y; if (T.v.y < -3) { T.v.multiplyScalar(0.3).setY(-T.v.y * 0.25); T.w.multiplyScalar(0.4); fx.dust(g.position.x, y, g.position.z, 2.5); } else this.toss = null; } }
    if (this.def.fly) { this.flyBy(dt, t, fx); return; }
    const r = this.def.route; if (!r || !this.alive || this.halted || this.held) { this.speed = 0; return; }
    const dir = Math.sign(this.end - r.from), L = this.w.terrain.roads[r.road].pts.length * 2; let want = r.speed, lat = 0;
    // A fresh loss ahead stops everyone behind it while they work out a way past
    for (const u of units) if (u !== this && u.def.route && !u.alive && !u.def.friend === !this.def.friend && !this.seen.has(u)) { this.seen.add(u); const dx = u.pos[0] - this.pos[0], dz = u.pos[2] - this.pos[2]; if (-dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw) > 0) this.stall = 40; }
    if (this.stall > 0) { this.stall -= dt; want = 0; }
    for (const u of units) { if (u === this || (!u.def.route && u.alive)) continue; const dx = u.pos[0] - this.pos[0], dz = u.pos[2] - this.pos[2], f = -dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw), d = Math.hypot(dx, dz); if (f > 0 && d < 24) { if (!u.alive || u.halted) lat = 5.2; else if (d < 14) want = Math.min(want, u.speed * 0.9); } }
    if ((this.s - this.end) * dir >= 0) want = 0; this.speed += clamp(want - this.speed, -4 * dt, 1.6 * dt); this.lateral += clamp(lat - this.lateral, -1.8 * dt, 1.8 * dt); this.s += dir * this.speed * dt / L; if (this.speed > 0.1) { this.place(dt); if (Math.random() < dt * this.speed * 1.6) fx.dust(this.pos[0] + Math.sin(this.yaw) * 3, this.pos[1], this.pos[2] + Math.cos(this.yaw) * 3, 1.5); }
  }
  get arrived() { const r = this.def.route; if (this.def.fly) return this.leg >= this.def.fly.path.length; return !!r && (this.s - this.end) * Math.sign(this.end - r.from) >= -0.001; }
  /** Head for the point of its road closest to p, starting from whichever end is further off. */
  driveTo(p: Vec3) { const r = this.def.route!, pts = this.w.terrain.roads[r.road].pts; let best = 1e9; pts.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[2]); if (d < best) { best = d; this.end = i / (pts.length - 1); } }); if (Math.abs(this.end - r.from) * pts.length * 2 < 350) r.from = 1 - r.from; this.s = r.from; this.lateral = 0; this.held = false; this.place(0); }
  private flyBy(dt: number, t: number, fx: Effects) {
    const f = this.def.fly!, g = this.group, m = this.model, V = this.vel; if (this.alive || this.falling) { m.turret!.rotation.y += dt * (this.alive ? 20 : 9); m.tail!.rotation.x += dt * (this.alive ? 88 : 4); }
    if (this.falling) { // the tail is gone: it spins faster and faster and drops
      V.y -= dt * (3.2 + this.twist); V.x *= 1 - dt * 0.35; V.z *= 1 - dt * 0.35; this.twist = Math.min(4.6, this.twist + dt * 2.4); this.yaw += this.twist * dt; this.pos[0] += V.x * dt; this.pos[1] += V.y * dt; this.pos[2] += V.z * dt; g.rotation.set(-0.2 - this.twist * 0.05, this.yaw, Math.sin(t * 3.1) * 0.14 + 0.16, 'YXZ');
      const y = this.w.ground(this.pos[0], this.pos[2]); if (this.pos[1] <= y) { this.pos[1] = y - 0.35; this.falling = false; g.rotation.set(-0.1, this.yaw, 0.34, 'YXZ'); m.turret!.rotation.z = 0.16; this.speed = 0; this.burnt(); this.onCrash?.(); } else this.speed = 5; this.pose(); return; }
    this.speed = 0; if (!this.alive || this.held || this.arrived) { if (this.arrived) g.visible = false; return; }
    const p = f.path[this.leg], dx = p[0] - this.pos[0], dz = p[1] - this.pos[2], D = Math.hypot(dx, dz), stop = !!p[3], gy = this.w.ground(this.pos[0], this.pos[2]), want = stop ? Math.min(f.speed, D * 0.32) : f.speed, ax = clamp(dx / (D || 1) * want - V.x, -4.5, 4.5), az = clamp(dz / (D || 1) * want - V.z, -4.5, 4.5);
    V.x += ax * dt; V.z += az * dt; const high = stop ? p[2] + Math.min(38, D * 0.22) : p[2]; V.y += (clamp((gy + high - this.pos[1]) * 0.6, -5, 6) - V.y) * Math.min(1, dt * 1.6); this.pos[0] += V.x * dt; this.pos[1] = Math.max(gy, this.pos[1] + V.y * dt); this.pos[2] += V.z * dt; this.speed = V.length() + 0.1;
    if (Math.hypot(V.x, V.z) > 2.5) { const h = Math.atan2(V.x, V.z) + Math.PI; this.yaw += Math.atan2(Math.sin(h - this.yaw), Math.cos(h - this.yaw)) * Math.min(1, dt * 0.9); }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), fwd = -(ax * s + az * c), side = ax * c - az * s, k = Math.min(1, dt * 2.2); g.rotation.order = 'YXZ'; g.rotation.x += (clamp(-fwd * 0.05 - Math.hypot(V.x, V.z) * 0.003, -0.3, 0.22) - g.rotation.x) * k; g.rotation.z += (clamp(-side * 0.07, -0.35, 0.35) - g.rotation.z) * k; g.rotation.y = this.yaw; this.pose();
    const agl = this.pos[1] - gy; if (agl < 16 && Math.random() < dt * 34 * (1 - agl / 16)) { const a = Math.random() * 6.28, R = 4 + Math.random() * 8; fx.dust(this.pos[0] + Math.cos(a) * R, gy, this.pos[2] + Math.sin(a) * R, 3.2, Math.cos(a) * 9, Math.sin(a) * 9); }
    if (stop ? D < 6 && agl < p[2] + 1.2 : D < 30) { if (stop && this.hover < p[3]!) { if (this.hover === 0) this.onLand?.(); this.hover += dt; } else { this.leg++; this.hover = 0; } }
  }
  private burnt() { const b = this.w.mats.burnt; this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.mat !== 'earth') { const u = m.userData as { cool?: THREE.Material }; m.material = charredOf.get((u.cool ?? m.material) as THREE.Material) ?? b; delete u.cool; } }); }
  kill(fx: Effects) {
    this.alive = false; this.hp = 0; const k = this.def.kind; if (this.def.fly) { this.falling = true; this.twist = 0.8; fx.burn(this.pos[0], this.pos[1] + 3, this.pos[2], 1.6, 0.7, 60, this.group); return; } this.burnt();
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
    const far = Math.hypot(this.pos[0] - cam.x, this.pos[2] - cam.z); this.root.visible = far < 900 && this.w.inView(this.chest, 3, cam);
    if (!this.alive) { if (this.fall < 1 || this.v.lengthSq() > 0.01) { this.fall = Math.min(1, this.fall + dt * 2.4); this.v.y -= 9.8 * dt; this.pos[0] += this.v.x * dt; this.pos[1] += this.v.y * dt; this.pos[2] += this.v.z * dt; const y = this.w.ground(this.pos[0], this.pos[2]); if (this.pos[1] <= y) { this.pos[1] = y; this.v.set(this.v.x * 0.4, 0, this.v.z * 0.4); if (this.v.lengthSq() < 0.2) this.v.set(0, 0, 0); } this.apply(); this.root.rotateX(this.fallAxis * 1.5 * smooth(0, 1, this.fall)); this.root.position.y += 0.12 * this.fall; } return; }
    const d = g.drone, live = !this.squad.friend && !g.reaper && g.phase === 'fly' && d.armed && !d.crashed, D = live ? dist3(d.p, this.pos) : 1e9; if (D < 85 && !g.mission.practice) this.alert = Math.min(8, this.alert + dt * (D < 45 ? 5 : 2)); else this.alert = Math.max(0, this.alert - dt);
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

export interface Bomb { p: Vec3; v: Vec3; mesh: THREE.Object3D; supply?: boolean }
export type Phase = 'pick' | 'fly' | 'lost' | 'review' | 'over';
export interface Result { win: boolean; score: number; time: number; used: number; kills: number; text: string }
export interface Note { text: string; t: number; bad?: boolean }

export class Game {
  phase: Phase = 'pick'; drone: Drone; units: Unit[] = []; squad: Soldier[] = []; stock: Record<Craft, number>; reaper: Reaper | null = null; bombs: Bomb[] = []; bombsLeft = 0; notes: Note[] = []; score = 0; kills = 0; used = 0; time = 0; flightT = 0;
  link = 1; video = 1; jam = 0; private lostT = 0; phaseT = 0; private simAcc = 0; reviewAt: Vec3 = [0, 0, 0]; reviewText = ''; camMode: 'nose' | 'belly' = 'nose'; private rearm = 0; result: Result | null = null; onPhase: (p: Phase) => void = () => {}; private r = rng(4242); carried: THREE.Object3D[] = []; private secondary: { t: number; f: () => void }[] = []; infinite = false; private prevP: Vec3 = [0, 0, 0]; alpha = 0; director: Director | null = null; private reserve: Unit[] = []; private reserveMen: Soldier[] = []; private parcels: THREE.Object3D[] = []; private chopT = 0; type: Craft = 'strike'; armedAt = 0;
  constructor(public w: World, public fx: Effects, public snd: Sound, public mission: MissionDef, public tune: Tune) {
    this.stock = { reaper: 0, ...mission.drones }; this.drone = new Drone('strike', tune, { groundHeight: w.ground, collide: w.collide, wind: w.wind, gust: w.gust });
    for (const u of mission.units) { const x = new Unit({ ...u, route: u.route && { ...u.route } }, w); x.onCrash = () => this.crashed(x); x.onLand = () => { if (u.fly?.drops) this.reveal(u.fly.drops); }; if (u.wait) { x.group.visible = false; this.reserve.push(x); } else this.units.push(x); }
    for (const s of mission.squads) for (let i = 0; i < s.n; i++) { const m = new Soldier(w, s, this.r); if (s.wait) { m.root.visible = false; this.reserveMen.push(m); } else this.squad.push(m); }
    if (mission.shuffle) { const c = [...this.units, ...this.reserve].filter((u) => u.def.tag === mission.shuffle); c[Math.floor(Math.random() * c.length)].real = true; }
    w.dynamic = []; if (mission.stages) this.director = new Director(this, mission.stages); this.syncBoxes();
    const x = w.destruction; if (x) { x.onDust = (p, k) => fx.rubble(p, k); x.onFall = (at, volume, id) => this.collapsed(at, volume, id); }
  }
  /** Bring on everything a stage was keeping back under this tag. */
  reveal(tag: string) { this.reserve = this.reserve.filter((u) => { if (u.def.tag !== tag) return true; u.group.visible = true; this.units.push(u); return false; }); this.reserveMen = this.reserveMen.filter((s) => { if (s.squad.tag !== tag) return true; s.root.visible = true; this.squad.push(s); return false; }); this.syncBoxes(); }
  private crashed(u: Unit) { const p = u.centre; this.say('Helicopter is down'); this.blast([p[0], this.w.ground(p[0], p[2]) + 1, p[2]], 22, 13, u); this.fx.burn(p[0], p[1] + 0.4, p[2], 3, 0.9); this.w.terrain.addScorch(p[0], p[2], 13); this.syncBoxes(); }
  /** An ambusher's shot at a friendly vehicle. */
  fireAt(a: Unit, v: Unit) { const p = a.centre, q = v.centre, D = dist3(p, q), n: Vec3 = [(q[0] - p[0]) / D, (q[1] - p[1]) / D, (q[2] - p[2]) / D]; for (let i = 0; i < 4; i++) this.fx.tracer(p, [n[0] + (this.r() - 0.5) * 0.02, n[1] + 0.01, n[2] + (this.r() - 0.5) * 0.02], D); this.fx.explode([q[0] - n[0] * 2, q[1], q[2] - n[2] * 2], 0.8); this.snd.boom(this.ear(q), 1.2); this.damage(v, 0.5); }
  get marks(): Mark[] { return this.director ? this.director.marks() : [...this.units.filter((u) => u.alive && u.def.primary).map((u) => ({ p: u.centre, n: u.name, r: u.model.radius })), ...this.squad.filter((x) => x.alive && x.squad.primary).map((x) => ({ p: x.chest, n: '', r: 0.8 }))]; }
  private syncBoxes() { this.w.dynamic = this.units.flatMap((u) => u.boxes); }
  say(text: string, bad = false) { this.notes.push({ text, t: this.time, bad }); if (this.notes.length > 5) this.notes.shift(); }
  private set(p: Phase) { this.phase = p; this.phaseT = 0; this.onPhase(p); }
  get primaries() { const u = this.units.filter((x) => x.def.primary), s = this.squad.filter((x) => x.squad.primary); return { total: u.length + s.length, left: u.filter((x) => x.alive).length + s.filter((x) => x.alive).length }; }

  get spare() { return this.stock.strike + this.stock.dropper + this.stock.reaper; }
  launch(type: Craft) {
    if (this.stock[type] <= 0) return; this.type = type; this.dropShots(); this.reaper = null;
    if (type === 'reaper') { const m = this.marks.filter((x) => !x.friend), c: Vec3 = m.length ? [m.reduce((s, x) => s + x.p[0], 0) / m.length, 0, m.reduce((s, x) => s + x.p[2], 0) / m.length] : [0, 0, 0]; this.reaper = new Reaper(this.w, c); this.drone.reset([...this.reaper.p]); this.drone.onGround = false; this.link = this.video = 1; this.jam = 0; this.flightT = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.director?.launched(); this.set('fly'); return; }
    const h = this.w.home; this.drone.setAirframe(type); this.drone.reset([h[0], h[1] + 0.09, h[2]], this.w.terrain.map.pad.yaw); this.w.gather(h[0], h[2]);
    this.bombsLeft = type === 'dropper' ? 4 : 0; this.camMode = 'nose'; this.link = this.video = 1; this.lostT = 0; this.flightT = 0; this.rearm = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.director?.launched(); this.set('fly');
  }
  tryArm(c: Controls, on = true): void {
    const d = this.drone; if (this.phase !== 'fly' || this.reaper) return; if (!on) { d.armed = false; return; } if (d.armed || d.crashed) return;
    if (!c.centering && c.throttle > 0.08) { this.say('Throttle must be down to arm', true); return; } d.armed = true; this.armedAt = this.time; this.snd.beep(1500, 0.08); 
  }
  /** Strike: detonate by hand. Dropper: release one munition. */
  fire(bomb = false) {
    if (this.reaper && this.phase === 'fly') { this.release(bomb ? 'gbu' : 'agm'); return; }
    const d = this.drone; if (this.phase !== 'fly' || d.crashed || bomb) return;
    if (this.type === 'strike') { if (d.armed && this.flightT > 1) this.detonate(null); return; }
    if (this.bombsLeft <= 0) { this.say('No munitions left. Land on the pad to rearm', true); return; }
    this.bombsLeft--; const supply = !!this.director?.supply, k = new Kit(); if (supply) { k.box('wrap', 0.2, 0.15, 0.26, 0, 0, 0); k.box('white', 0.205, 0.155, 0.04, 0, 0, 0); k.box('white', 0.04, 0.155, 0.265, 0, 0, 0); } else k.cyl('paint', 0.042, 0.2, 0, 0, 0, 'y', 12); if (!supply) { k.cyl('dark', 0.012, 0.16, 0, 0.17, 0, 'y', 8); for (let i = 0; i < 4; i++) k.box('white', 0.09, 0.06, 0.005, 0, 0.23, 0, { ry: i * 0.785 }); const g = new THREE.ConeGeometry(0.042, 0.08, 12); g.rotateX(Math.PI); k.geo('paint', g, 0, -0.14, 0); }
    const mesh = k.build(this.w.mats), R = d.matrix(), p: Vec3 = [d.p[0] - R[1] * 0.18, d.p[1] - R[4] * 0.18, d.p[2] - R[7] * 0.18]; this.w.scene.add(mesh); this.bombs.push({ p, v: [d.v[0] - R[1] * 0.4, d.v[1] - R[4] * 0.4, d.v[2] - R[7] * 0.4], mesh, supply }); d.setPayload(this.bombsLeft / 4); this.snd.click();
  }
  private release(kind: Store) {
    const R = this.reaper!; if (R.cool > 0) return; if (R.left[kind] <= 0) { this.say(kind === 'agm' ? 'No Hellfires left' : 'No bombs left', true); return; }
    R.left[kind]--; R.cool = 1.1; const mesh = storeModel(this.w.mats, kind); this.w.scene.add(mesh); const v = R.v; R.shots.push({ kind, p: [R.p[0], R.p[1] - 1.2, R.p[2]], v: [v[0], -2, v[2]], t: 0, mesh, to: R.lock?.alive ? R.lock : null }); this.say(kind === 'agm' ? 'Rifle' : 'Bomb away'); this.snd.click(); if (kind === 'agm') this.snd.whoosh();
  }
  private dropShots() { this.reaper?.shots.forEach((s) => this.w.scene.remove(s.mesh)); if (this.reaper) this.reaper.shots = []; }
  /** Send the Reaper home. */
  leave(text = 'Reaper is heading home') { const R = this.reaper; if (!R || this.phase !== 'fly') return; this.reviewAt = [...R.aim]; this.reviewText = text; this.dropShots(); this.reaper = null; this.set('review'); }
  private refill = { agm: 0, gbu: 0 }; private flak = 0; private shell = 2;
  /** Tracers climbing towards the aircraft and shells falling on the village. Neither does any harm. */
  private chaos(dt: number) {
    const R = this.reaper, z = this.mission.shelling; if (!z || !this.director?.live || !this.units.some((u) => u.alive && !u.def.friend)) return;
    if (R && (this.flak -= dt) < 0) { this.flak = 0.12 + this.r() * 0.3; const g = this.units.filter((u) => u.alive && !u.def.friend && !u.falling && Math.hypot(u.pos[0] - R.aim[0], u.pos[2] - R.aim[2]) < Math.max(60, R.width)), u = g[Math.floor(this.r() * g.length)]; if (u) { const a: Vec3 = [u.pos[0], u.pos[1] + u.model.height + 0.3, u.pos[2]], D = dist3(a, R.p); for (let i = 0; i < 4; i++) { const e = () => (this.r() - 0.5) * 0.3, d: Vec3 = [(R.p[0] - a[0]) / D + e(), (R.p[1] - a[1]) / D + e(), (R.p[2] - a[2]) / D + e()]; this.fx.tracer([a[0] + d[0] * i * 9, a[1] + d[1] * i * 9, a[2] + d[2] * i * 9], d, 330); } } }
    if ((this.shell -= dt) < 0) { this.shell = 0.8 + this.r() * 2.4; const a = this.r() * 6.283, q = z.r * Math.sqrt(this.r()), x = z.x + Math.cos(a) * q, y = z.z + Math.sin(a) * q; if (!this.squad.some((s) => Math.hypot(s.pos[0] - x, s.pos[2] - y) < 14)) { const p: Vec3 = [x, this.w.ground(x, y), y]; this.fx.explode(p, 1.6 + this.r() * 2); this.snd.boom(this.ear(p) + 250, 1.5); } }
  }
  private flyReaper(dt: number, c: Controls) {
    const R = this.reaper!, d = this.drone; if (this.mission.rearm) for (const k of ['agm', 'gbu'] as const) if (R.left[k] >= STORES[k].load) this.refill[k] = 0; else if ((this.refill[k] += dt) > (k === 'agm' ? 2.2 : 11)) { this.refill[k] = 0; R.left[k]++; this.snd.beep(1500, 0.05); } this.flightT += dt; R.update(dt, c, [...this.units, ...this.squad.map((s) => ({ get centre() { return s.chest; }, get alive() { return s.alive; }, ours: !!s.squad.friend }))]); d.p = [...R.p]; d.v = R.v; d.om = [240, 240, 240, 240];
    for (const s of [...R.shots]) {
      const a: Vec3 = [...s.p]; R.guide(s, dt); if (s.kind === 'agm' && s.t > 0.3 && s.t < 3.2) for (let i = 0; i < 3; i++) this.fx.trail([lerp(a[0], s.p[0], i / 3), lerp(a[1], s.p[1], i / 3), lerp(a[2], s.p[2], i / 3)]);
      const h = this.trace(a, s.p); if (!h && s.t < 25) continue; R.shots.splice(R.shots.indexOf(s), 1); this.w.scene.remove(s.mesh); if (!h) continue; const k0 = this.kills, st = STORES[s.kind]; if (h.unit) this.damage(h.unit, 2, s.kind === 'agm' ? 'by a Hellfire' : 'by a direct hit'); this.blast(h.p, st.size, st.lethal, h.unit ?? null); if (this.kills > k0 + 1 || (this.kills > k0 && !h.unit)) this.say(`${this.kills - k0} hit`);
    }
    if (!this.mission.rearm && R.left.agm + R.left.gbu === 0 && !R.shots.length) { R.empty += dt; if (this.mission.practice || this.infinite) { if (R.empty > 3) { R.empty = 0; R.left = { agm: STORES.agm.load, gbu: STORES.gbu.load }; this.say('Rearmed'); this.snd.beep(1200, 0.15); } } else if (R.empty > 4) this.leave('Out of weapons. Reaper is heading home'); }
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
    } else if (k === 'heli') { why = part === 'tail' || part === 'boom' ? 'tail rotor gone' : part === 'engine' ? 'into the engines' : 'through the cabin'; } else if (k === 'apc') { dmg = heavy ? 1.2 : 0.7; why = down > 0.6 ? 'through the roof' : 'through the hull'; } else if (!heavy) dmg = k === 'fueltank' ? 0.55 : 1;
    this.damage(u, dmg, why);
  }
  damage(u: Unit, dmg: number, why = '') {
    if (!u.alive) return; u.hp -= dmg; const name = u.name;
    if (u.hp <= 0) { const ours = !!u.def.friend; this.score += VALUE[u.def.kind] * (ours ? -1 : 1); if (!ours) this.kills++; u.kill(this.fx); this.reviewText = `${name} ${u.def.fly ? 'hit' : ours ? 'lost' : 'destroyed'}${why ? ', ' + why : ''}`; this.say(this.reviewText, ours); if (u.def.fly) { this.syncBoxes(); return; }
      const c = u.centre, k = u.def.kind, size = k === 'fueltank' ? 34 : k === 'ammo' ? 16 : k === 'tank' ? 9 : k === 'truck' && u.def.variant ? 12 : 4; this.secondary.push({ t: k === 'tank' ? 0.35 : 0.12, f: () => this.blast([c[0], c[1], c[2]], size, k === 'fueltank' ? 17 : k === 'ammo' ? 13 : 6, null) }); if (k === 'ammo') for (let i = 0; i < 9; i++) this.secondary.push({ t: 0.6 + this.r() * 5, f: () => { const p: Vec3 = [c[0] + (this.r() - 0.5) * 7, c[1], c[2] + (this.r() - 0.5) * 7]; this.fx.explode(p, 1.2); this.snd.boom(this.ear(p), 1.2); } }); }
    else { if (u.hp < 0.6 && u.def.route && !u.def.friend) u.halted = true; this.reviewText = `${name} damaged${why ? ', ' + why : ''}`; this.say(this.reviewText, true); this.fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25, u.group); }
    this.syncBoxes();
  }
  private ear(p: ArrayLike<number>) { return this.reaper ? 130 : this.phase === 'fly' ? dist3(p, this.drone.p) : 60; }
  private fell(s: Soldier, p: Vec3, push: number) { s.hit(p, push); if (s.squad.friend) { this.score -= 200; this.say('You hit your own people', true); } else { this.score += 40; this.kills++; } }
  /** A building is coming down, with whoever is inside. */
  private collapsed(at: Vec3, volume: number, id: number) {
    this.snd.rumble(this.ear(at), volume); this.fx.shake = Math.max(this.fx.shake, Math.min(0.6, volume / (this.ear(at) + 20))); const n = Math.min(26, 6 + volume * 0.25), s = this.w.destruction!.site(id)!;
    for (let i = 0; i < n; i++) this.secondary.push({ t: 0.15 + this.r() * 1.1, f: () => { const a = this.r() * 6.283, q = Math.sqrt(this.r()) * s.r * 0.7; this.fx.rubble([at[0] + Math.cos(a) * q, at[1] + 0.5 + this.r() * 2, at[2] + Math.sin(a) * q], 1.8); } });
    this.secondary.push({ t: 0.5, f: () => { let k = 0; for (const m of this.squad) if (m.alive && this.w.destruction!.within(id, m.chest)) { this.fell(m, [m.pos[0], m.pos[1] + 3, m.pos[2]], 1); k++; } if (k) this.say(`${k} under the rubble`); } });
  }
  blast(p: Vec3, size: number, lethal: number, direct: Unit | null) {
    const g = this.w.ground(p[0], p[2]); this.fx.explode(p, size, p[1] - g < 2.5); this.snd.boom(this.ear(p), size); if (p[1] - g < 2) this.w.terrain.addScorch(p[0], p[2], 1.3 + Math.sqrt(size) * 1.1); this.fx.shake = Math.max(this.fx.shake, Math.min(1, size * 3 / (this.ear(p) + 4)));
    for (const s of this.squad) { if (!s.alive) continue; const d = dist3(p, s.chest); if (d > lethal * 1.5) continue; const cover = this.w.terrain.clear([p[0], p[1] + 0.5, p[2]], s.chest) && !this.w.grid.blocked([p[0], p[1] + 0.3, p[2]], s.chest) ? 1 : 0.15; if (this.r() < cover * (1 - smooth(lethal * 0.55, lethal * 1.5, d))) { this.fell(s, p, 2.2 + 5 * size ** 0.3 / (1 + d * 0.5)); } else s.alert = 8; }
    for (const u of this.units) { if (!u.alive || u === direct) continue; const d = Math.max(0, dist3(p, u.centre) - u.model.radius * 0.8); const k = u.def.kind, heavy = lethal >= 30, reach = heavy ? lethal : lethal * 0.45, soft = heavy ? 1.2 : k === 'tank' ? 0.12 : k === 'apc' ? 0.3 : 1; if (d < reach) { const h = soft * (1 - (d / reach) ** (heavy ? 4 : 1)) * Math.min(1.6, size / 2.2); if (h > 0.12) this.damage(u, h, 'by the blast'); } }
    const D = this.drone, dd = dist3(p, D.p); if (this.phase === 'fly' && !this.reaper && dd < lethal * 1.2) { const k = (1 - dd / (lethal * 1.2)) * 9; for (let i = 0; i < 3; i++) D.v[i] += (D.p[i] - p[i]) / (dd || 1) * k; D.w[0] += (this.r() - 0.5) * k * 2; D.w[2] += (this.r() - 0.5) * k * 2; if (dd < lethal * 0.5) { D.crashed = true; D.armed = false; } }
    this.w.damage(p, size);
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
    this.chaos(dt); if (this.phase === 'fly' && this.reaper) this.flyReaper(dt, c);
    else if (this.phase === 'fly') {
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
    for (const b of this.bombs) { const steps = Math.ceil(dt / 0.008); for (let i = 0; i < steps; i++) { const a: Vec3 = [...b.p]; Game.bombStep(b.p, b.v, this.w.wind, dt / steps); const h = this.trace(a, b.p); if (h && b.supply) { this.parcels.push(b.mesh); b.mesh.position.set(h.p[0], h.p[1] + 0.07, h.p[2]); b.mesh = null as unknown as THREE.Object3D; this.fx.dust(h.p[0], h.p[1], h.p[2], 0.7); this.director?.landed(h.p); break; } if (h) { this.w.scene.remove(b.mesh); b.mesh = null as unknown as THREE.Object3D; const k0 = this.kills; this.reviewText = ''; if (h.unit) this.strikeUnit(h.unit, b.v, h.part, false); this.blast(h.p, 1.5, 6, h.unit ?? null); if (this.kills > k0 && !this.reviewText) this.say(`${this.kills - k0} down`); break; } } if (b.mesh) { b.mesh.position.set(...b.p); b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...b.v).normalize()); } }
    this.bombs = this.bombs.filter((b) => b.mesh);
    let moved = false; if (!this.director || this.director.live) for (const u of this.units) { u.update(dt, this.time, this.units, this.fx); moved ||= u.speed > 0.05; if (u.falling && this.phase !== 'fly') this.reviewAt = [...u.pos]; if (u.def.fly && u.alive && !u.arrived && (this.chopT -= dt) < 0) { this.chopT = 0.062; const D = this.ear(u.pos); if (D < 900) this.snd.chop(D); } } if (moved) this.syncBoxes(); for (const s of this.squad) s.update(dt, this, this.w.focus ? this.w.eye : cam);
    this.w.collapse(dt); this.fx.update(dt, this.w.focus ? this.w.eye : cam); this.director?.update(dt); this.checkEnd();
  }

  private fly(dt: number) {
    const d = this.drone, h = this.w.home, rl = this.mission.relay; this.jam = 0; for (const u of this.units) if (u.alive && u.def.kind === 'jammer') this.jam = Math.max(this.jam, 1 - smooth(40, 330, dist3(d.p, u.pos)));
    // Terrain between you and the antenna costs far more video than distance does.
    const signal = (ant: Vec3) => { const D = dist3(d.p, ant), los = this.w.terrain.clear(ant, d.p), walls = !this.w.sees(ant, d.p) ? 0.12 : 0; return 1.12 - (D / 2600) ** 1.5 - (los ? 0 : 0.16 + 0.55 * smooth(250, 1400, D)) - walls * smooth(80, 700, D); };
    let base = signal([h[0] + 5, h[1] + 7, h[2] + 5]); if (rl) base = Math.max(base, signal([rl[0], this.w.ground(rl[0], rl[1]) + 140, rl[1]])); const q = Math.max(base - this.jam * 0.7, Math.min(base, 0.24)), flick = (this.r() - 0.5) * 0.4 * (1 - clamp(q, 0, 1)); this.video += (clamp(q + flick, 0, 1) - this.video) * Math.min(1, dt * 7); this.link += (clamp(q + 0.28, 0, 1) - this.link) * Math.min(1, dt * 4);
    if (!this.w.inBounds(d.p[0], d.p[2])) this.video = this.link = 0; this.lostT = this.video < 0.05 ? this.lostT + dt : 0;
    if (this.lostT > 2.5) { this.reviewText = 'Video link lost'; d.armed = false; d.crashed = true; this.say(this.reviewText, true); this.phaseEnd([...d.p]); return; }
    if (d.crashed) { this.lostT += dt; const t = this.pendingWhat; this.reviewText = t === 'tree' ? 'Crashed into a tree' : t === 'wire' ? 'Caught a power line' : 'Drone lost'; if (this.type === 'strike' && this.flightT > 1.5) { this.detonate(null); return; } if ((this.crashT += dt) > 1.6) { this.crashT = 0; this.say(this.reviewText, true); this.phaseEnd([...d.p]); } return; } this.crashT = 0;
    if (d.vbat / d.air.cells < 3.05 && d.soc < 0.06) { d.armed = false; this.say('Battery empty', true); }
    // Rearm on the pad
    if (this.type === 'dropper' && d.onGround && Math.hypot(d.p[0] - h[0], d.p[2] - h[2]) < 4 && (this.bombsLeft < 4 || d.soc < 0.9 || Math.min(...d.eff) < 1) && this.flightT > 3) { this.rearm += dt; if (this.rearm > 3) { this.rearm = 0; this.bombsLeft = 4; d.setPayload(1); d.soc = 1; const fixed = Math.min(...d.eff) < 1; d.eff.fill(1); this.say(fixed ? 'Rearmed, fresh battery and new props' : 'Rearmed, fresh battery'); this.snd.beep(1200, 0.15); } } else this.rearm = 0;
  }
  private crashT = 0;
  get rearming() { return this.rearm / 3; }
  next() { if (this.checkEnd(true)) return; this.set('pick'); }
  private wonAt: number | null = null;
  private checkEnd(force = false): boolean {
    if (this.phase === 'over' || (this.mission.practice && !force)) return this.phase === 'over'; const D = this.director; if (D) { if ((this.phase === 'lost' || this.phase === 'review' || this.secondary.length > 0 || this.units.some((u) => u.falling)) && !force) return false; if (D.state === 'win' && !force && this.phase === 'fly') { this.wonAt ??= this.time; const t = this.time - this.wonAt; if (t < 8 || (t < 12 && this.w.destruction?.busy)) return false; } // time to watch it come down
      if (D.state) { this.end(D.state === 'win', D.why); return true; } if (this.phase !== 'fly' && this.spare <= 0 && !this.bombs.length) { this.end(D.safe, D.safe ? '' : 'You are out of drones.'); return true; } return false; }
    const p = this.primaries, busy = this.phase === 'lost' || this.phase === 'review' || this.secondary.length > 0; if (this.mission.practice) { if (p.left === 0) { this.end(true); return true; } return false; }
    if (busy && !force) return false; if (p.left === 0) { this.end(true); return true; } if (this.mission.id === 'convoy' && this.units.some((u) => u.def.route && u.alive && u.arrived)) { this.say('The column got through', true); this.end(false); return true; }
    if (this.phase !== 'fly' && this.spare <= 0 && !this.bombs.length) { this.end(false); return true; } return false;
  }
  private end(win: boolean, why = '') { const left = this.spare; this.result = { win, score: this.score + (win && !this.mission.practice ? left * 150 : 0), time: this.time, used: this.used, kills: this.kills, text: win ? this.mission.won ?? 'Every objective is down.' : why || (this.primaries.left ? `${this.primaries.left} of ${this.primaries.total} targets are still standing.` : '') }; this.drone.armed = false; this.set('over'); }
  dispose() { this.w.rebuild(); this.dropShots(); [...this.units, ...this.reserve].forEach((u) => u.dispose()); [...this.squad, ...this.reserveMen].forEach((s) => s.dispose()); this.parcels.forEach((p) => this.w.scene.remove(p)); this.bombs.forEach((b) => this.w.scene.remove(b.mesh)); this.fx.clear(); this.w.dynamic = []; this.w.terrain.scorch.forEach((s) => s.set(0, 0, 0, 0)); }
}
