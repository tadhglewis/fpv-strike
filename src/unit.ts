import * as THREE from 'three';
import type { Vec3 } from './physics';
import type { World } from './world';
import type { Effects } from './effects';
import type { P2 } from './maps';
import type { UnitDef, SquadDef } from './missions';
import { charredOf, makeVehicle, type VehicleKind, type VehicleModel } from './vehicles';
import type { Box } from './kit';
import { crossCountry, Driver, Land, Path, Ride, SHAPES, Streets, wrap, type Body, type Mood, type Shape, type Walker } from './driving';
import { GOUGE, line, marksOf, TRACK, TYRE, type Line } from './marks';
import { clamp, hash2, rng, type Rand } from './noise';

export const UNIT_NAMES: Record<VehicleKind, string> = { tank: 'Tank', apc: 'APC', truck: 'Truck', jammer: 'Jammer', howitzer: 'Field gun', fueltank: 'Fuel tank', ammo: 'Ammo stack', heli: 'Helicopter', flak: 'Flak truck', rockets: 'Rocket truck', carrier: 'Troop carrier' };
/** Who runs it, not counting troops */
const CREW: Record<VehicleKind, number> = { tank: 3, apc: 2, truck: 2, jammer: 2, howitzer: 3, fueltank: 0, ammo: 0, heli: 0, flak: 3, rockets: 3, carrier: 3 };
/** Guns: turn and tilt in radians a second, lowest and highest tilt, and how far to each side without moving the whole thing */
const GUNS: Partial<Record<VehicleKind, { turn: number; tilt: number; lo: number; hi: number; side: number; /** Lobs its shots, so only the bearing counts */ lob?: number }>> = { tank: { turn: 0.36, tilt: 0.16, lo: -0.09, hi: 0.3, side: 9 }, carrier: { turn: 0.9, tilt: 0.7, lo: -0.07, hi: 1.0, side: 9 }, apc: { turn: 0.7, tilt: 0.5, lo: -0.1, hi: 0.9, side: 9 }, flak: { turn: 1.05, tilt: 0.9, lo: -0.09, hi: 1.45, side: 9 }, rockets: { turn: 0.16, tilt: 0.12, lo: 0, hi: 0.9, side: 9, lob: 0.62 }, howitzer: { turn: 0.2, tilt: 0.12, lo: -0.08, hi: 0.6, side: 0.45 } };
const shapeOf = (d: UnitDef): Shape | null => { if (d.roof) return null; switch (d.kind) { case 'carrier': return SHAPES.carrier; case 'tank': return SHAPES.tank; case 'apc': return SHAPES.apc; case 'truck': return (d.variant ?? 0) % 2 ? SHAPES.fuel : SHAPES.truck; case 'jammer': case 'flak': case 'rockets': return SHAPES.heavy; default: return null; } };
/** Let people out at the back */
const SOFT: VehicleKind[] = ['apc', 'truck'];
/** Room taken by things that never drive */
const PARKED: Partial<Record<VehicleKind, { hl: number; hw: number }>> = { howitzer: { hl: 2.6, hw: 1.2 }, fueltank: { hl: 8, hw: 8 }, ammo: { hl: 1.6, hw: 2.7 }, heli: { hl: 8, hw: 2 } };
/** One picture of the ground for each world, shared by all drivers */
const lands = new WeakMap<World, Land>();
const landOf = (w: World) => { let l = lands.get(w); if (!l) lands.set(w, l = new Land({ terrain: w.terrain, grid: w.grid, trunks: (x, z, r, f) => w.forest?.around(x, z, r + 1, (t) => { if (t.fall === undefined && t.sp !== 5) f({ x: t.x, z: t.z, r: 0.22 * t.s }); }) })); return l; };
const towns = new WeakMap<World, Streets>();
const streetsOf = (w: World) => { let s = towns.get(w); if (!s) towns.set(w, s = new Streets(w.terrain.roads)); return s; };
/** Where wheels or tracks touch the ground: distance out from the middle, half their width, the rearmost and the driven axles */
const TREAD: Partial<Record<VehicleKind, { x: number; half: number; rear: number; at: number[]; /** Length of one whole track */ belt?: number }>> = { tank: { x: 1.36, half: 0.35, rear: 2.6, at: [-2, -1, 0, 1, 2], belt: 12.4 }, apc: { x: 1.23, half: 0.19, rear: 2.4, at: [-2, -1, 0, 1, 2], belt: 10.6 }, carrier: { x: 1.22, half: 0.2, rear: 2.4, at: [-2.25, -0.95, 0.8, 2.1] } }, LORRY = { x: 1.0, half: 0.21, rear: 2.55, at: [1.3, 2.6] };
/** Tell the drivers who is on foot out there. */
export const watchFor = (w: World, men: Walker[]) => { landOf(w).men = men; };
let listed: Unit[] | null = null, listedAt = -1; const bodies: Body[] = [];
/** Everyone a driver has to look out for, gathered once a frame */
function traffic(units: Unit[], t: number) { if (listed !== units || listedAt !== t) { listed = units; listedAt = t; bodies.length = 0; for (const u of units) { if (u.def.fly && (u.alive || u.falling)) continue; bodies.push(u.body); } } return bodies; }
const M = new THREE.Matrix4(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), Q1 = new THREE.Quaternion();

/** How far the top of the building at this spot is above the ground */
function roofAt(w: World, x: number, z: number) { const g = w.ground(x, z); let lo = 0, hi = 260; if (!w.grid.blocked([x, g + hi, z], [x + 0.01, g + 0.5, z])) return 0; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (w.grid.blocked([x, g + 260, z], [x + 0.01, g + m, z])) lo = m; else hi = m; } return lo; }
/** Where someone steps down: a spot on the ground, and the way he faces as he leaves */
export interface Exit { p: Vec3; yaw: number }

export class Unit {
  /** Waiting for a stage to send it; the one that matters among lookalikes; shot down and on the way to the ground */
  held = false; real = false; falling = false; private leg = 0; private hover = 0; private vel = new THREE.Vector3(); private twist = 0; onCrash: (() => void) | null = null; /** Troops a helicopter has let out so far, and what it is doing about the rest */ landed = 0; private lots = { left: 0, t: 0 };
  model: VehicleModel; pos: Vec3 = [0, 0, 0]; yaw = 0; hp = 1; alive = true; boxes: Box[]; speed = 0; group: THREE.Group; toss: { v: THREE.Vector3; w: THREE.Vector3 } | null = null;
  /** People aboard: crew, and any troops riding along */ crew = 0; troops = 0; abandoned = false; /** Sunk in soft ground, wheels spinning */ bogged = false; /** Track or tyre gone, engine dead, or in too deep: it will not move again */ immobile = false; /** Called with how many people just got out, where each of them steps down, and who they are. Troops come one at a time, a crew all at once. */ onBail: ((n: number, exits: Exit[], who: 'troops' | 'crew' | 'hurt') => void) | null = null; /** The squad it has picked up, once somebody has climbed in, and whether it is still waiting for the rest */ riders: SquadDef | null = null; loading = false; /** Helicopter: leave now, whatever the plan says */ go = false; /** Where danger comes from, set by combat */ threat: Vec3 | null = null;
  /** One of theirs sits in it, so they do not shoot at it */ hostage = false;
  /** Where it was last told to go, and how long it has been standing */ bound: P2 | null = null; private idle = 0;
  /** One of ours with somewhere to be: whoever rides along stays on, or it would drive off without them */
  get passing() { const d = this.driver; return this.ours && !this.out && !this.immobile && !!d?.path && !d.arrived && (this.held || this.idle < 45); }
  driver: Driver | null = null; body: Body; private ride: Ride | null = null; private land: Land; private rand: Rand; private parts: Box[]; private route: { from: number; to: number } | null = null; private now = 0;
  private hpWas = 1; private hitAt = -99; private threatWas: Vec3 | null = null; private threatAt = -99; private outAt = Infinity; private dropAt = Infinity; private flats = 0; private torn = 0; private seen = new Set<Unit>(); private bearing = 0; private tilt = 0; private aimed = -99;
  constructor(public def: UnitDef, private w: World) {
    this.model = makeVehicle(def.kind, w.mats, def.variant ?? 0, { friend: def.friend, roof: def.roof }); this.group = this.model.group; this.group.rotation.order = 'YXZ'; this.parts = this.model.boxes; this.boxes = this.parts.map((b) => ({ ...b, c: [...b.c], m: [...b.m], ref: this })); this.yaw = def.yaw ?? 0; this.pos = [def.x, 0, def.z]; if (def.roof) this.up = roofAt(w, def.x, def.z);
    this.troops = def.troops ?? 0; this.crew = CREW[def.kind] + this.troops;  this.held = !!def.hold; this.land = landOf(w); const r = def.route, shape = shapeOf(def); this.rand = rng(hash2(Math.round((r ? r.from * 9973 + r.road * 77 : def.x) * 10), Math.round((r ? r.to * 9973 : def.z) * 10), def.kind.length * 31 + (def.variant ?? 0)) * 2 ** 31);
    if (def.fly) { const [a, b] = def.fly.path; this.pos = [a[0], w.ground(a[0], a[1]) + a[2], a[1]]; this.yaw = Math.atan2(a[0] - b[0], a[1] - b[1]); this.group.rotation.set(0, this.yaw, 0); this.pose(); }
    else if (shape) { this.ride = new Ride(shape.hw * 0.8, shape.hl * 0.66, shape.dig, shape.nose, (this.rand() < 0.5 ? -1 : 1) * (0.03 + this.rand() * 0.05)); this.start(shape, r ? streetsOf(w).gate(Path.road(w.terrain.roads[r.road].pts, r.from, r.to)) : def.track ? this.overland(def.track.pts, shape) : null); if (r) this.route = { from: r.from, to: r.to }; }
    this.body = this.driver ?? { x: this.pos[0], z: this.pos[2], yaw: this.yaw, v: 0, shape: PARKED[def.kind] ?? { hl: 2, hw: 2 }, still: true, asked: 0 };
    if (!def.fly) this.settle(0); if (this.model.turret && def.kind !== 'jammer' && !def.fly && !this.driver?.path) this.bearing = this.model.turret.rotation.y = def.kind === 'tank' ? (def.variant ? 0.35 : -0.25) : 0; w.scene.add(this.group);
  }
  /** Near enough to the camera, and in its picture, for a cheat to be noticed */
  private get watched() { const e = this.w.eye, l = Math.hypot(e.x - this.pos[0], e.y - this.pos[1], e.z - this.pos[2]); return l < 70 || (l < 300 && this.w.inView(this.pos, 7, e)); }
  get ours() { return !!this.def.friend; }
  get name() { return this.def.name ?? UNIT_NAMES[this.def.kind]; }
  get centre(): Vec3 { if (this.def.fly && !this.falling) return [this.pos[0], this.pos[1] + 2.2, this.pos[2]]; return [this.pos[0], this.pos[1] + this.model.height * 0.5, this.pos[2]]; }
  /** Knocked out: wrecked, or left behind by its crew */
  get out() { return !this.alive || this.abandoned; }
  /** How far along its road it is, as a share of the road's length */
  get s() { const d = this.driver, r = this.route; return d?.path && r ? r.from + (r.to - r.from) * clamp(d.prog / d.path.len, 0, 1) : 0; }
  get arrived() { return this.def.fly ? this.leg >= this.def.fly.path.length : !!this.driver?.path && this.driver.arrived; }

  /** Joins points with a way that a driver could really take between them */
  private overland(pts: P2[], shape: Shape) {
    const S = streetsOf(this.w); if (S.town && pts.length > 1) { let yaw: number | null = this.driver ? this.yaw : null; const all: P2[] = [], gates: number[] = []; let len = 0; for (let i = 1; i < pts.length; i++) { const p = S.near(pts[i - 1]).d < 12 && S.near(pts[i]).d < 12 ? S.way(pts[i - 1], pts[i], yaw) : null; if (!p) { all.length = 0; break; } for (const g of p.gates) gates.push(len + g); for (let k = all.length ? 1 : 0; k < p.x.length; k++) all.push([p.x[k], p.z[k]]); len += p.len; yaw = p.yaw(p.len); } if (all.length) { const p = new Path(all); p.gates = gates; return p; } } // in a town, by the streets
    const out: P2[] = [pts[0]]; for (let i = 1; i < pts.length; i++) out.push(...crossCountry(this.land, pts[i - 1], pts[i], shape).slice(1)); return new Path(out, 6); }
  private start(shape: Shape, path: Path | null) {
    if (path) { const p = path.at(0, 0, { x: 0, z: 0, yaw: 0 }); this.pos[0] = p.x; this.pos[2] = p.z; this.yaw = p.yaw; } const d = new Driver(this.pos[0], this.pos[2], this.yaw, shape, this.land, path, this.rand, this.ours, !!this.def.track); d.cruise = this.def.route?.speed ?? this.def.track?.speed ?? 5; d.reroute = this.detour; this.driver = this.body = d; if (this.def.stuck) d.bog(true);
  }
  /** Head for the point of its road closest to p. Fresh arrivals start from whichever end is further off; anyone already on the move turns round if need be. */
  driveTo(p: Vec3) {
    this.bound = [p[0], p[2]];
    const r = this.def.route; if (!this.driver) return; if (!r || !this.route) { this.driver.go(this.overland([[this.pos[0], this.pos[2]], [p[0], p[2]]], this.driver.shape)); this.held = false; return; } const pts = this.w.terrain.roads[r.road].pts, N = pts.length - 1, near = (x: number, z: number) => { let b = 1e9, k = 0; pts.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < b) { b = d; k = i / N; } }); return k; }; const to = near(p[0], p[2]);
    if (this.driver.odo > 1) { const from = near(this.pos[0], this.pos[2]); this.route = { from, to }; this.driver.go(streetsOf(this.w).gate(Path.road(pts, from, to))); } else { if (Math.abs(to - r.from) * N * 2 < 350) r.from = 1 - r.from; this.route = { from: r.from, to }; this.start(this.driver.shape, streetsOf(this.w).gate(Path.road(pts, r.from, to))); this.settle(0); } this.held = false;
  }
  /** Set the model on the ground the way it is standing, and carry the hit boxes along. */
  private settle(dt: number) {
    const d = this.driver; if (d && this.ride) { this.pos[0] = d.x; this.pos[2] = d.z; this.yaw = d.yaw; this.ride.update(dt, d.x, d.z, d.yaw, d.acc, d.v * d.w, d.sunk, this.w.ground); this.pos[1] = this.ride.y; this.group.rotation.set(this.ride.pitch, this.yaw, this.ride.roll); }
    else { this.pos[1] = this.w.ground(this.pos[0], this.pos[2]) + this.up; const n = this.w.terrain.normal(this.pos[0], this.pos[2], 2.2); this.group.quaternion.setFromUnitVectors(V1.set(0, 1, 0), V2.set(n[0], n[1], n[2])).multiply(Q1.setFromAxisAngle(V1, this.yaw)); }
    this.pose();
  }
  private pose() {
    this.group.position.set(...this.pos); this.group.updateMatrix();
    for (let i = 0; i < this.boxes.length; i++) { const b = this.parts[i], o = this.boxes[i]; M.set(b.m[0], b.m[3], b.m[6], b.c[0], b.m[1], b.m[4], b.m[7], b.c[1], b.m[2], b.m[5], b.m[8], b.c[2], 0, 0, 0, 1).premultiply(this.group.matrix); const e = M.elements; o.c[0] = e[12]; o.c[1] = e[13]; o.c[2] = e[14]; for (let k = 0; k < 9; k++) o.m[k] = e[k + (k / 3 | 0)]; }
  }

  /** Metres of building under it */ private up = 0; private drop = 0;
  /** The roof it stood on is gone: down it goes, to the next floor that holds. */
  private sink(dt: number) { const [x, y, z] = this.pos; if (this.w.grid.blocked([x, y + 0.3, z], [x + 0.01, y - 0.35, z])) { this.drop = 0; return; } this.drop += 9.8 * dt; this.up = Math.max(0, this.up - this.drop * dt); this.settle(0); }

  update(dt: number, t: number, units: Unit[], fx: Effects) {
    this.now = this.land.now = t; if (this.def.kind === 'jammer' && !this.out) this.model.turret!.rotation.y = t * 0.9;
    if (this.toss) { const g = this.model.turret!, T = this.toss; T.v.y -= 9.8 * dt; g.position.addScaledVector(T.v, dt); g.rotation.x += T.w.x * dt; g.rotation.z += T.w.z * dt; const y = this.w.ground(g.position.x, g.position.z) + 0.35; if (g.position.y < y) { g.position.y = y; if (T.v.y < -3) { T.v.multiplyScalar(0.3).setY(-T.v.y * 0.25); T.w.multiplyScalar(0.4); fx.dust(g.position.x, y, g.position.z, 2.5); } else this.toss = null; } }
    if (this.def.fly) { this.flyBy(dt, t, fx); return; }
    if (this.up > 0) this.sink(dt); const d = this.driver; if (!this.alive) { if (d && d.v) { d.coast(dt); this.settle(dt); } this.speed = d ? Math.abs(d.v) : 0; return; }
    this.people(units, fx, dt); if (!d) return;
    const n = Math.max(1, Math.ceil(dt / 0.05)), go = !this.out && !this.dropping && !this.held && !this.immobile, near = traffic(units, t), was = d.yaw, odo = d.odo, sunk = d.sunk, rock = d.x; let rolled = 0, left = 0, right = 0;
    d.still = this.out || this.held || this.immobile || d.bogged || (!d.path && d.v === 0) || (d.arrived && d.v === 0); if (d.path || d.v) for (let i = 0; i < n; i++) { if (this.abandoned || !d.path) d.coast(dt / n); else d.update(dt / n, near, go, d.stuckLong ? this.watched : true); rolled += d.rolled; left += d.left; right += d.right; }
    this.speed = Math.abs(d.v); this.bogged = d.bogged; if (d.beaten) this.immobile = true;
    if (rolled || left || right || this.speed || d.yaw !== was || d.odo !== odo || d.sunk !== sunk || d.x !== rock || this.settleT > 0) { this.settleT = this.speed || d.odo !== odo ? 1.5 : this.settleT - dt; this.settle(dt); this.model.rig?.drive(d.steer, rolled, this.lame < 0 ? 0 : left, this.lame > 0 ? 0 : right); this.print(); this.dirt(dt, fx); }
    if (this.speed > 0.5 && t - this.aimed > 4 && GUNS[this.def.kind]) this.slew(0, 0, dt);
  }
  private settleT = 0; private lines: [Line, Line] = [line(), line()]; private way: [P2[], P2[]] = [[], []]; private marked = 0; private churn: ((k: number) => void) | null = null; private lame = 0;
  /** Another way to where it is going, by other streets. Null when there is none, or it is too far round. */
  private detour = (): Path | null => { const d = this.driver!, p = d.path; if (!p || this.def.track) return null; const end = p.at(p.len, 0, { x: 0, z: 0, yaw: 0 }), now = this.now, q = streetsOf(this.w).way([d.x, d.z], [end.x, end.z], d.yaw, this.land.shut.filter((s) => now - s.t < 240)); return q && q.len < d.rem + 420 ? q : null; };
  /** Marks under the wheels as it goes, and mud heaped round them when it digs in. */
  private print() {
    const d = this.driver!, S = d.shape, T = TREAD[this.def.kind] ?? LORRY, m = marksOf(this.w), s = Math.sin(d.yaw), c = Math.cos(d.yaw), bend = Math.abs(d.w) > 0.12 ? 0.55 : 1.8; m.tidy(this.now);
    if (d.sunk > 0.05 && d.bogged) { if (!this.churn) { this.churn = m.mire(d.x, d.z, d.yaw, { track: T.x, half: T.half + 0.05, front: -S.hl * 0.86, back: T.rear, tail: 6, at: T.at }); this.model.rig?.mire?.(); } this.churn(d.sunk); } else if (!d.bogged) this.churn = null;
    if (Math.abs(d.odo - this.marked) < bend) return; this.marked = d.odo; const hard = this.land.hard(d.x, d.z), paved = this.land.sealed(d.x, d.z), soft = this.land.soft(d.x, d.z), back = d.v < 0 ? -T.rear : T.rear;
    for (const i of [0, 1] as const) { const a = (i ? 1 : -1) * T.x, x = d.x + c * a + s * back, z = d.z - s * a + c * back, l = this.lines[i], bare = this.lame === (i ? 1 : -1) && S.tracked; if (paved) l.dirt *= Math.exp(-bend / 14); else l.dirt = Math.max(l.dirt * 0.9, 0.25 + soft * 0.75);
      if (hard < 0.4) m.flatten(x, z, S.tracked ? 0.3 : 0.45); m.draw(l, x, z, bare ? T.half * 0.6 : T.half, bare ? GOUGE : S.tracked ? TRACK : TYRE, paved ? 1 : hard > 0.3 ? 0.25 : 0, bare ? 1 : paved ? (S.tracked ? 0.34 : 0) + l.dirt * 0.8 : (hard > 0.3 ? 0.5 : S.tracked ? 0.9 : 0.72) + soft * 0.3);
      const w = this.way[i]; w.push([x, z]); if (w.length > 24) w.shift(); }
  }
  /** Lay the thrown track where it ran: from under the front wheel back along the ground it has just covered. */
  private shed(side: -1 | 1) {
    const d = this.driver!, T = TREAD[this.def.kind]; if (!T?.belt) return; this.lame = side; const s = Math.sin(d.yaw), c = Math.cos(d.yaw), at = (v: number): P2 => [d.x + c * side * T.x + s * v, d.z - s * side * T.x + c * v], was = this.way[side > 0 ? 1 : 0].filter((p) => (p[0] - d.x) * s + (p[1] - d.z) * c > T.rear + 0.4).reverse(); marksOf(this.w).shed([at(-1.8), at(0), at(T.rear), ...was], T.half * 2, T.belt, side); }
  /** Dust off dry ground, clods from wheels that spin. */
  private dirt(dt: number, fx: Effects) {
    const d = this.driver!, S = d.shape, s = Math.sin(d.yaw), c = Math.cos(d.yaw), v = this.speed, T = TREAD[this.def.kind] ?? LORRY; for (let n = d.spin > 0.05 ? dt * 150 * d.spin : 0; n > 0; n--) { if (Math.random() > n) break; const u = (Math.random() < 0.5 ? -1 : 1) * (T.x + (Math.random() - 0.5) * T.half * 2), z = Math.sign(d.rolled || 1) * (T.rear + 0.45), x = d.x + c * u + s * z, y = d.z - s * u + c * z, q = Math.random(), back = Math.sign(d.rolled || 1) * (2.5 + q * 5.5); fx.mud(x, this.w.ground(x, y) + 0.1, y, s * back, 1.5 + Math.random() * 3 + q * 1.5, c * back); }
    if (v < 0.6) return; const hard = this.land.hard(d.x, d.z), dry = hard > 0.82 ? 0.12 : (1 - this.land.soft(d.x, d.z) * 0.7) * (hard > 0.3 ? 1 : 0.55); if (Math.random() < dt * v * 2 * dry) { const u = (Math.random() < 0.5 ? -1 : 1) * S.hw * 0.75, z = Math.sign(d.v) * S.hl * 0.85, x = d.x + c * u + s * z, y = d.z - s * u + c * z; fx.dust(x, this.w.ground(x, y), y, clamp(0.6 + v * 0.17, 0.6, 2), -s * d.v * 0.3, -c * d.v * 0.3); }
  }

  /** What the people inside do about being shot at. */
  private people(units: Unit[], fx: Effects, dt: number) {
    const t = this.now, d = this.driver, r = this.rand; if (this.hp < this.hpWas - 0.02) { const lost = this.hpWas - this.hp; this.hpWas = this.hp; this.hitAt = t; this.breakdown(lost, fx); if (d?.path) d.alarm(this.threat && { x: this.threat[0], z: this.threat[2] }, this.pick(false)); }
    if (this.threat !== this.threatWas) { const fresh = !this.threatWas || t - this.threatAt > 20; this.threatWas = this.threat; if (this.threat) { this.threatAt = t; if (fresh && d?.path && this.speed > 0.2) d.alarm({ x: this.threat[0], z: this.threat[2] }, this.pick(false)); } }
    if (this.out) return; this.idle = this.speed < 0.3 ? this.idle + dt : 0;
    // Seeing one of their own go up just ahead
    if (d?.path && !this.held) for (const u of units) if (u !== this && u.out && !u.def.fly && !u.def.friend === !this.def.friend && !this.seen.has(u)) { this.seen.add(u); const dx = u.pos[0] - this.pos[0], dz = u.pos[2] - this.pos[2]; if (Math.hypot(dx, dz) < 150 && -dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw) > -6) d.alarm(this.threat && { x: this.threat[0], z: this.threat[2] }, this.pick(true)); }
    const hot = t - this.hitAt < 14 || (!!this.threat && t - this.threatAt < 20), stuck = this.immobile, armed = !!GUNS[this.def.kind];
    const leave = this.crew > 0 && (this.hp < 0.4 || (stuck && hot) || (!!d?.beaten && !this.ours)); if (!leave) this.outAt = Infinity; else if (this.outAt === Infinity) this.outAt = t + (this.hp < 0.4 ? 0.8 + r() * 2.2 : !hot ? 9 + r() * 14 : armed && this.hp > 0.5 ? 9 + r() * 16 : 1 + r() * 2.5); if (t >= this.outAt && this.speed < 1.2) { this.outAt = Infinity; this.bail(); return; }
    this.letOut(dt);
    const drop = this.troops > 0 && !this.dropping && !this.loading && !(this.riders && !this.arrived && !this.immobile) && !(this.ours && d?.path && !d.arrived && d.narrow) && !this.passing && ((hot || this.arrived) && this.speed < 0.3 || (hot && this.nearFight)); if (!drop) this.dropAt = Infinity; else if (this.dropAt === Infinity) this.dropAt = t + 0.5 + r() * 1.2; if (t >= this.dropAt) { this.dropAt = Infinity; this.unload(); }
  }
  /** Under fire close enough that armoured carriers put their men on the ground rather than drive on. Ours have orders to keep moving. */
  private get nearFight() { const T = this.threat, k = this.def.kind; return !!T && !this.ours && (k === 'carrier' || k === 'apc') && this.now - this.threatAt < 6 && Math.hypot(T[0] - this.pos[0], T[2] - this.pos[2]) < 130; }
  /** Which way this driver's nerve breaks. Our own people have orders to keep going. */
  private pick(loss: boolean): Mood {
    const q = this.rand() + this.driver!.nerve * 0.12, tank = this.def.kind === 'tank'; if (this.ours) return q > 0.3 || this.driver!.narrow ? 'push' : 'halt'; if (loss) return q > 0.88 ? 'push' : q > 0.45 ? 'halt' : q > 0.28 ? 'back' : q > 0.08 || tank ? 'cover' : 'panic';
    return tank ? q > 0.55 ? 'push' : q > 0.25 ? 'halt' : q > 0.1 ? 'back' : 'cover' : q > 0.62 ? 'push' : q > 0.42 ? 'halt' : q > 0.3 ? 'back' : q > 0.12 ? 'cover' : 'panic';
  }
  /** A hit that did not kill may still break something. */
  private breakdown(lost: number, fx: Effects) { const d = this.driver, q = this.rand(); if (!d?.path || this.torn === this.now || lost < 0.15) return; if (q < 0.5) this.wound(this.rand() < 0.5 ? 'left' : 'right'); else if (q < 0.5 + lost * 0.6) { this.wound('engine'); fx.burn(this.pos[0], this.pos[1] + 1.8, this.pos[2], 0.6, 0, 70, this.group); } }
  /** Lasting damage. A lorry limps on a flat tyre; a tank with a thrown track slews round and stops. */
  wound(part: 'left' | 'right' | 'engine') {
    if (this.out) return; this.torn = this.now; this.model.rig?.wound(part); const d = this.driver; if (!d) { if (part === 'engine') this.immobile = true; return; } const side = part === 'left' ? -1 : 1;
    if (part === 'engine') { d.engine = false; this.immobile = true; } else if (d.shape.tracked) { d.engine = false; d.pull = -side * 0.13; this.immobile = true; if (!this.lame) this.shed(side); } else if (++this.flats > (this.def.kind === 'carrier' ? 2 : 1)) { d.engine = false; this.immobile = true; } else { d.limp = side; d.crawl = this.def.kind === 'carrier' && this.flats < 2 ? 4 : 1.9; }
  }
  /** Everyone gets out and leaves it. */
  bail() { if (this.riders && this.troops > 0 && this.alive) { const k = this.troops, out = Array.from({ length: k }, (_, i) => this.exit(i)); this.troops = 0; this.crew -= k; this.onBail?.(k, out, 'troops'); } const n = this.crew; if (n <= 0 || !this.alive || this.def.fly) return; const exits = this.def.roof ? [] : Array.from({ length: n }, (_, i) => this.exit(i)); this.crew = this.troops = 0; this.dropping = null; this.abandoned = true; this.speed = this.driver ? Math.abs(this.driver.v) : 0; this.doors(1); if (exits.length) this.onBail?.(n, exits, 'crew'); }
  /** Pull up, turned to shield the way out, and let the troops off one after another. The crew stays. */
  unload() {
    if (this.troops <= 0 || this.dropping || this.out || this.def.fly) return; this.dropping = { step: 'stop', t: this.now, n: 0 }; const d = this.driver, T = this.threat; if (!d) return;
    let yaw: number | null = null; if (T) { const to = Math.atan2(this.pos[0] - T[0], this.pos[2] - T[2]); yaw = this.def.kind !== 'carrier' ? to : Math.abs(wrap(to + 1.57 - this.yaw)) < 1.57 ? to + 1.57 : to - 1.57; } d.halt(yaw, bodies); // rear doors away from the danger, or the side of a carrier, whose doors are in its flanks
  }
  /** Busy letting troops off */
  get unloading() { return !!this.dropping; }
  private dropping: { step: 'stop' | 'out' | 'shut'; t: number; n: number } | null = null; private open = 0;
  private doors(k: number) { if (k !== this.open) { this.open = k; this.model.rig?.doors?.(k); } }
  private stepOff() { const e = this.exit(this.dropping!.n++); this.troops--; this.crew--; this.onBail?.(1, [e], 'troops'); }
  private letOut(dt: number) {
    const q = this.dropping, t = this.now, d = this.driver; if (!q) { if (this.open) this.doors(Math.max(0, this.open - dt / 1.5)); return; }
    if (q.step === 'stop') { if (this.speed < 0.15 && !d?.swinging) { q.step = 'out'; q.t = Math.max(q.t, t + 0.75); } return; }
    if (q.step === 'out') { this.doors(Math.min(1, this.open + dt / 0.7)); if (t < q.t) return; if (this.troops > 0) { this.stepOff(); q.t = t + 0.5 + this.rand() * 0.2; } else { q.step = 'shut'; q.t = t + 0.6; } return; }
    if (t < q.t) return; this.doors(Math.max(0, this.open - dt / 1.5)); if (this.open > 0) return; this.dropping = null; if (d?.path && this.threat) d.linger(this.ours ? 2 : 8 + this.rand() * 12, !this.ours && this.rand() < (GUNS[this.def.kind] ? 0.35 : 0.75), bodies); // stay and shoot, or pull back
  }
  /** Where the next man steps down: through a door on the side away from the danger */
  private exit(i: number): Exit {
    const S = this.body.shape, T = this.threat, s = Math.sin(this.yaw), c = Math.cos(this.yaw), far = T ? ((T[0] - this.pos[0]) * c - (T[2] - this.pos[2]) * s > 0 ? -1 : 1) : i % 2 ? 1 : -1, all = this.model.exits; let u = far * (S.hw + 0.5), v = (i % 3 - 1) * 0.9;
    if (all?.length) { const ok = all.filter((e) => Math.abs(e.x) < S.hw || Math.sign(e.x) === far), e = ok[i % ok.length] ?? all[0]; u = e.x; v = e.z; } else if (SOFT.includes(this.def.kind)) { u = i % 2 ? 0.5 : -0.5; v = S.hl + 0.6; }
    const side = Math.abs(u) >= S.hw, x = this.pos[0] + c * u + s * v, z = this.pos[2] - s * u + c * v; return { p: [x, this.w.ground(x, z), z], yaw: wrap(this.yaw + (side ? -Math.sign(u) * Math.PI / 2 : Math.PI)) };
  }

  private slew(yaw: number, tilt: number, dt: number) { const G = GUNS[this.def.kind]!, m = this.model; this.bearing = wrap(this.bearing + clamp(G.side < 3 ? yaw - this.bearing : wrap(yaw - this.bearing), -G.turn * dt, G.turn * dt)); this.tilt += clamp(tilt - this.tilt, -G.tilt * dt, G.tilt * dt); if (m.turret && this.def.kind !== 'jammer') m.turret.rotation.y = this.bearing; if (m.gun) m.gun.rotation.x = this.tilt; }
  /** Turn turret and gun towards p, or back to rest for null. Returns how far off they still are in radians, or Infinity when nobody can fire. */
  aim(p: Vec3 | null, dt: number): number {
    const G = GUNS[this.def.kind]; if (!G || this.out || this.crew - this.troops <= 0) return Infinity; if (!p) { this.slew(0, 0, dt); return Math.abs(this.bearing) + Math.abs(this.tilt); }
    this.aimed = this.now; const v = V1.set(p[0] - this.pos[0], p[1] - this.pos[1] - this.model.height * 0.8, p[2] - this.pos[2]).applyQuaternion(Q1.copy(this.group.quaternion).invert()), flat = Math.hypot(v.x, v.z), yaw = Math.atan2(-v.x, -v.z), up = G.lob ?? Math.atan2(v.y, flat);
    if (Math.abs(yaw) > G.side && !this.driver) { this.yaw = wrap(this.yaw + clamp(yaw, -0.12 * dt, 0.12 * dt)); this.body.yaw = this.yaw; this.settle(0); } // the crew heaves the trails round
    this.slew(clamp(yaw, -G.side, G.side), clamp(up, G.lo, G.hi), dt); return Math.hypot(wrap(yaw - this.bearing) * Math.cos(up), up - this.tilt);
  }
  muzzle(): Vec3 { const g = this.model.gun; if (g && this.model.muzzle) { g.updateWorldMatrix(true, false); const v = V1.copy(this.model.muzzle).applyMatrix4(g.matrixWorld); return [v.x, v.y, v.z]; } const q = this.muzzleDir(), l = this.def.kind === 'tank' ? 5.5 : 2.4, y = this.pos[1] + this.model.height * 0.8; return [this.pos[0] + q[0] * l, y + q[1] * l, this.pos[2] + q[2] * l]; }
  muzzleDir(): Vec3 { const g = this.model.gun, v = V1; if (g) { g.updateWorldMatrix(true, false); v.set(0, 0, -1).transformDirection(g.matrixWorld); } else v.set(-Math.sin(this.bearing) * Math.cos(this.tilt), Math.sin(this.tilt), -Math.cos(this.bearing) * Math.cos(this.tilt)).applyQuaternion(this.group.quaternion); return [v.x, v.y, v.z]; }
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
    if (stop ? D < 6 && agl < p[2] + 1.2 : D < 30) {
      // The troops go out of the side door one at a time, an equal share at each landing. It waits for them, and whoever is still aboard when it is hit goes down with it.
      const L = this.lots; if (stop && this.hover === 0) { L.left = Math.ceil(this.troops / Math.max(1, f.path.slice(this.leg).filter((q) => q[3]).length)); L.t = 1.4; }
      if (stop && L.left > 0 && (L.t -= dt) <= 0) { L.left--; L.t = 0.7 + this.rand() * 0.3; this.landed++; this.troops--; this.crew--; const x = this.pos[0] - c * 2.1 - s * 3.55, z = this.pos[2] + s * 2.1 - c * 3.55; this.onBail?.(1, [{ p: [x, this.w.ground(x, z), z], yaw: wrap(this.yaw + Math.PI / 2) }], 'troops'); }
      if (stop && !this.go && (this.hover < p[3]! || L.left > 0)) this.hover += dt; else { this.leg++; this.hover = 0; }
    }
  }
  private burnt() { const b = this.w.mats.burnt; this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.mat !== 'earth') { const u = m.userData as { cool?: THREE.Material }; m.material = charredOf.get((u.cool ?? m.material) as THREE.Material) ?? b; delete u.cool; } }); }
  kill(fx: Effects) {
    // Now and then somebody is out of the hatch before the fire gets there
    if (this.riders && this.troops > 0 && this.alive) { const n = this.troops, out = Array.from({ length: n }, (_, i) => this.exit(i)); this.troops = 0; this.crew -= n; this.onBail?.(n, out, 'hurt'); }
    const aboard = this.def.roof ? 0 : this.crew, k = this.def.kind; if (this.alive && !this.def.fly && aboard > 0 && this.rand() < (k === 'tank' ? 0.25 : 0.4)) { const n = Math.min(aboard, this.rand() < 0.6 ? 1 : 2); this.onBail?.(n, Array.from({ length: n }, (_, i) => this.exit(i)), 'crew'); } this.crew = this.troops = 0; this.dropping = null;
    this.alive = false; this.hp = 0; if (this.def.fly) { this.falling = true; this.twist = 0.8; fx.burn(this.pos[0], this.pos[1] + 3, this.pos[2], 1.6, 0.7, 60, this.group); return; } this.burnt(); const d = this.driver, roll = d ? d.v * Math.abs(d.v) / 9 : 0; if (d) d.still = true;
    const c = this.centre; if (k === 'fueltank') this.group.scale.set(1.02, 0.72, 1.02);
    if (k === 'tank' && this.model.turret) { const g = this.model.turret; g.updateWorldMatrix(true, false); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); g.matrixWorld.decompose(p, q, s); this.group.remove(g); g.position.copy(p); g.quaternion.copy(q); this.w.scene.add(g); this.toss = { v: new THREE.Vector3((Math.random() - 0.5) * 6, 9 + Math.random() * 5, (Math.random() - 0.5) * 6), w: new THREE.Vector3(3 + Math.random() * 3, 0, Math.random() * 4 - 2) }; const keep = this.parts.map((x) => x.what === 'hull'); this.parts = this.parts.filter((_, i) => keep[i]); this.boxes = this.boxes.filter((_, i) => keep[i]); }
    if (k === 'jammer') { this.model.turret!.rotation.z = 1.2; this.model.turret!.position.y = 3.4; }
    fx.burn(c[0], c[1] + 0.6, c[2], k === 'fueltank' ? 4 : k === 'howitzer' || k === 'ammo' ? 0.9 : 1.5, k === 'fueltank' ? 1 : 0.75, k === 'howitzer' ? 40 : 1e9, roll ? this.group : undefined); this.w.terrain.addScorch(this.pos[0] - Math.sin(this.yaw) * roll, this.pos[2] - Math.cos(this.yaw) * roll, k === 'fueltank' ? 16 : 6.5);
  }
  dispose() { marksOf(this.w).clear(); this.land.shut.length = 0; this.w.scene.remove(this.group); if (this.model.turret) this.w.scene.remove(this.model.turret); this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}
