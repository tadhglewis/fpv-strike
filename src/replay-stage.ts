// Strike replays, the part that knows the game: writes the tape while you fly, picks out the hits, and later puts the past back on the screen for a few seconds.
// While a replay runs the game stands still. Everything it moves is noted first and put back exactly as it was. How the tape, the scoring and the camera work is in replay.ts.
import * as THREE from 'three';
import type { Vec3 } from './physics';
import type { World } from './world';
import type { Air, Effects } from './effects';
import type { Game } from './game';
import type { Unit } from './unit';
import type { Soldier } from './soldier';
import type { DroneModel } from './drone-model';
import type { ReaperModel } from './reaper';
import type { WarthogModel } from './warthog';
import type { AirframeId } from './physics';
import type { Node } from './destruction';
import type { TreeInst } from './trees';
import type { NightLights } from './night';
import { tip, type Tipping } from './tipping';
import { POSES, type PoseId } from './figure';
import { rayBox, sphereBox, type Box } from './kit';
import { AFTER, BEFORE, Best, Director, hit, pose, RATE, rate, SLOTS, tape, Timeline, type Clip, type Hit, type Solid, type View } from './replay';

/** What sits where on the tape: the drone, the Reaper or the Warthog, the spot it looks at, things in flight, then two places for each vehicle (body, turret) and one for each man */
export const DRONE = 0, PLANE = 1, AIM = 2, SHOTS = 3, CAST = 35; const FLYING = CAST - SHOTS, STRIDE = 1024;
const TYPES: AirframeId[] = ['strike', 'dropper', 'freestyle'], POSE = Object.keys(POSES) as PoseId[], BUSY = ['', 'wave', 'work', 'crawl'] as const;
const enum K { explode = 1, dust, mud, rubble, trail, spark, tracer, flash, kick, gun, backblast, puff, cloud, shell }
const Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3(), W = new THREE.Vector3(), M = new THREE.Matrix4(), ONE = new THREE.Matrix4(), NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const away = (a: ArrayLike<number>, x: number, y: number, z: number) => Math.hypot(a[0] - x, a[1] - y, a[2] - z);

/** What a camera must keep out of: ground, buildings as they stood at the time, trees and vehicles */
export class Walls implements Solid {
  private near = new Set<Box>(); private t = 2;
  /** `gone`: boxes of parts that have come down since */
  constructor(private w: World, private gone: readonly Box[] = []) {}
  ground(x: number, z: number) { return this.w.ground(x, z); }
  hits(p: ArrayLike<number>, r: number) {
    if (p[1] - r < this.w.ground(p[0], p[2])) return true; const touch = (b: Box) => b.what !== 'wire' && sphereBox(b, p[0], p[1], p[2], r) !== null; this.near.clear(); for (const b of this.w.grid.near(p[0], p[2], r + 1, this.near)) if (touch(b)) return true; if (this.gone.some(touch) || this.w.dynamic.some(touch)) return true;
    let tree = false; this.w.forest?.around(p[0], p[2], 1 + r, (t) => { if (t.fall === undefined && t.sp !== 5 && p[1] < t.y + t.h * 0.8 && Math.hypot(t.x - p[0], t.z - p[2]) < 0.25 * t.s + r) tree = true; }); return tree;
  }
  clear(a: ArrayLike<number>, b: ArrayLike<number>, leaves = false) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.min(120, Math.ceil(L / 0.8)), at = (k: number, i: number) => a[i] + (b[i] - a[i]) * k; this.t = 1; for (let i = 1; i <= n; i++) if (at(i / n, 1) < this.w.ground(at(i / n, 0), at(i / n, 2))) { this.t = (i - 1) / n; break; }
    const ray = (x: Box) => { if (x.what === 'wire') return; const q = rayBox(x, a, b); if (q !== null && q < this.t) this.t = q; }; this.near.clear(); for (let i = 0, m = Math.ceil(L / 12); i <= m; i++) this.w.grid.near(at(i / (m || 1), 0), at(i / (m || 1), 2), 6, this.near); this.near.forEach(ray); this.gone.forEach(ray);
    if (L < 90) this.w.forest?.around(at(0.5, 0), at(0.5, 2), L / 2 + 6, (t) => { if (t.fall !== undefined || t.sp === 5) return; for (let i = 0; i <= n; i++) { const k = i / n; if (k >= this.t) return; const x = at(k, 0) - t.x, y = at(k, 1), z = at(k, 2) - t.z, q = Math.hypot(x, z); if ((y < t.y + t.h * 0.8 && q < 0.25 * t.s) || (leaves && Math.hypot(q / (t.h * 0.3), (y - t.y - t.h * 0.62) / (t.h * 0.42)) < 0.85)) { this.t = k; return; } } });
    return this.t;
  }
}

/** How a vehicle looked from some moment on: paint, parts and how they sat */
interface Look { t: number; o: THREE.Object3D[]; m: (THREE.Material | THREE.Material[] | null)[]; g: (THREE.BufferGeometry | null)[]; v: boolean[]; x: Float64Array }
function looks(roots: (THREE.Object3D | null)[], t: number): Look {
  const L: Look = { t, o: [], m: [], g: [], v: [], x: new Float64Array(0) }; for (const r of roots) r?.traverse((o) => { if (L.o.includes(o)) return; const m = o as THREE.Mesh; L.o.push(o); L.m.push(m.isMesh ? (m.userData as { cool?: THREE.Material }).cool ?? m.material : null); L.g.push(m.isMesh ? m.geometry : null); L.v.push(o.visible); });
  L.x = new Float64Array(L.o.length * 10); L.o.forEach((o, i) => { o.position.toArray(L.x as unknown as number[], i * 10); o.quaternion.toArray(L.x as unknown as number[], i * 10 + 3); o.scale.toArray(L.x as unknown as number[], i * 10 + 7); }); return L;
}
/** Back into a look. The first part is the vehicle itself, whose place comes from the tape unless `whole`. */
function dress(L: Look, whole: boolean) { L.o.forEach((o, i) => { const k = i * 10, x = L.x as unknown as number[], m = o as THREE.Mesh; if (i || whole) { o.position.fromArray(x, k); o.quaternion.set(x[k + 3], x[k + 4], x[k + 5], x[k + 6]); o.visible = L.v[i]; } o.scale.fromArray(x, k + 7); if (L.m[i]) m.material = L.m[i]!; if (L.g[i]) m.geometry = L.g[i]!; }); }
const lookOf = (u: Unit, t: number) => looks([u.group, u.model.turret], t);

interface Track { slot: number; u: Unit | null; s: Soldier | null; out: boolean; speed: number; sig: number; again: number; looks: Look[]; /** The look it wears in a replay */ worn: Look | null }
interface Moment { open: boolean; hit: Hit; pts: number }
interface Fire { x: number; y: number; z: number; size: number; fire: number; t: number; seconds: number; follow?: THREE.Object3D }
/** How everything stood before a replay */
interface Kept { units: { u: Unit; look: Look; up: THREE.Object3D | null; rolled: number }[]; men: { s: Soldier; p: THREE.Vector3; q: THREE.Quaternion; seen: boolean; pose: PoseId; busy: Soldier['body']['busy']; pitch: number; kick: number; tube: boolean; feet: number[]; hands: boolean[]; lost: boolean }[]; trees: { t: TreeInst; at: number; fall: number; spin: number }[]; burns: { v: THREE.Vector4; r: number; at: number }[]; loose: { im: THREE.InstancedMesh; was: Float32Array }[]; meshes: { m: THREE.Mesh; whole: Node | null }[]; air: Air; shots: { o: THREE.Object3D; up: THREE.Object3D | null; p: THREE.Vector3; q: THREE.Quaternion; seen: boolean }[]; dynamic: Box[] }

export class Stage {
  tape = tape(); best = new Best(); /** The last hit worth seeing, until it is seen */ fresh: Clip | null = null; /** Turned off in the settings: nothing is written down */ off = false;
  private g: Game | null = null; private w!: World; private fx!: Effects; private craft: Record<AirframeId, DroneModel> | null = null; private plane: ReaperModel | null = null; private hog: WarthogModel | null = null; private raw!: Effects['update'];
  private last = -1; private deep = 0; private n = CAST; private tracks: Track[] = []; private slot = new Map<object, Track>();
  private shot = new Map<object, number>(); private who: (THREE.Object3D | null)[] = Array(SLOTS).fill(null); private seenAt = new Float64Array(FLYING); private from = new Float64Array(FLYING * 3); private mine = new Uint8Array(FLYING);
  private moments: Moment[] = Array.from({ length: 4 }, () => ({ open: false, hit: hit(), pts: 0 })); private kills = 0; private score = 0; private fast = 0; private resets = 0; private gate = 0; private trick: object | null = null;
  private breaks: { n: Node; t: number }[] = []; private trees: { t: TreeInst; at: number }[] = []; private marks: { x: number; z: number; t: number }[] = []; private fires: Fire[] = []; private born = new Float64Array(0); private stamp = new Uint32Array(0); private count = 0; private pools: string[] = []; private spot = pose();

  /** Everything the tape and the kept hits will ever take, in bytes */
  get bytes() { return this.tape.bytes + this.best.bytes; }

  /** A new map: listen in on its effects, its ground and its buildings. They live as long as the map does. */
  open(w: World, fx: Effects, craft: Record<AirframeId, DroneModel> | null = null, plane: ReaperModel | null = null, hog: WarthogModel | null = null) {
    this.w = w; this.fx = fx; this.craft = craft; this.plane = plane; this.hog = hog; this.attach(null); this.listen(fx); const T = w.terrain, scorch = T.addScorch.bind(T); T.addScorch = (x, z, r) => { if (this.g && !this.on) { this.marks.push({ x, z, t: this.g.time }); if (this.marks.length > 24) this.marks.shift(); } scorch(x, z, r); };
    const D = w.destruction; if (D) { D.onBreak = (n) => { if (this.g && !this.on) this.breaks.push({ n, t: this.g.time }); }; this.pools = [...D.pools.keys()]; this.born = new Float64Array(this.pools.length * STRIDE).fill(-1); this.stamp = new Uint32Array(this.pools.length * STRIDE); }
  }
  /** Start on a mission, or stop with null. */
  attach(g: Game | null) {
    if (g === this.g) return; if (this.on) this.end(); this.g = g; this.tape.clear(); this.best.clear(); this.fresh = null; this.last = -1; this.n = CAST; this.tracks = []; this.slot.clear(); this.shot.clear(); this.who.fill(null); this.seenAt.fill(-99); this.breaks = []; this.trees = []; this.marks = []; this.fires = []; this.born.fill(-1); this.stamp.fill(0); this.count = 0; for (const m of this.moments) m.open = false; if (!g) return;
    this.kills = g.kills; this.score = g.score; this.resets = g.flying?.resets ?? 0; this.gate = g.flying?.run?.gate ?? 0; this.trick = g.flying?.style?.last ?? null;
    const blast = g.blast.bind(g); g.blast = (p, size, lethal, direct, by = 'you') => { if (by === 'you' && !this.on && !this.off) this.struck(p, size); blast(p, size, lethal, direct, by); }; const land = g.shellLands.bind(g); g.shellLands = (h) => { if (!this.on && !this.off) this.raked(h.p); land(h); };
    const D = this.w.destruction; if (D) { const fall = D.onFall; D.onFall = (at, volume, id) => { const m = this.near(at[0], at[1], at[2], 45); if (m) m.hit.fell += volume; fall(at, volume, id); }; }
    const C = this.w.city; if (C) { const fall = C.onFall; C.onFall = (at, volume, r, within, o) => { const m = this.near(at[0], at[1], at[2], 45 + r); if (m) m.hit.fell += volume; fall(at, volume, r, within, o); }; }
  }

  // ------------------------------------------------------------ writing it down

  /** Every effect goes onto the tape on its way to the screen. Fires last longer, so they have a list of their own. */
  private listen(fx: Effects) {
    const S = this, o = { explode: fx.explode, dust: fx.dust, mud: fx.mud, rubble: fx.rubble, trail: fx.trail, spark: fx.spark, tracer: fx.tracer, flash: fx.flash, kick: fx.kick, gun: fx.gun, backblast: fx.backblast, puff: fx.puff, cloud: fx.cloud, shell: fx.shell, burn: fx.burn, update: fx.update }; this.raw = o.update.bind(fx);
    const mark = (k: K, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0) => { if (S.g && !S.on && !S.off && !S.deep) S.tape.mark(S.g.time, k, a, b, c, d, e, f, g, h); };
    fx.explode = (p, size, g = true) => { mark(K.explode, p[0], p[1], p[2], size, g ? 1 : 0); o.explode.call(fx, p, size, g); }; fx.dust = (x, y, z, k, vx = 0, vz = 0) => { mark(K.dust, x, y, z, k, vx, vz); o.dust.call(fx, x, y, z, k, vx, vz); }; fx.mud = (x, y, z, a, b, c) => { mark(K.mud, x, y, z, a, b, c); o.mud.call(fx, x, y, z, a, b, c); };
    fx.rubble = (p, k) => { mark(K.rubble, p[0], p[1], p[2], k); o.rubble.call(fx, p, k); }; fx.trail = (p, k = 1) => { mark(K.trail, p[0], p[1], p[2], k); o.trail.call(fx, p, k); }; fx.spark = (p, n = 8) => { mark(K.spark, p[0], p[1], p[2], n); o.spark.call(fx, p, n); }; fx.puff = (p, k) => { mark(K.puff, p[0], p[1], p[2], k); o.puff.call(fx, p, k); };
    fx.tracer = (a, d, l, ours = false, k = 1) => { mark(K.tracer, a[0], a[1], a[2], d[0], d[1], d[2], l, ours ? k : -k); o.tracer.call(fx, a, d, l, ours, k); }; fx.flash = (a, d, k) => { mark(K.flash, a[0], a[1], a[2], d[0], d[1], d[2], k); o.flash.call(fx, a, d, k); }; fx.kick = (x, y, z, k) => { mark(K.kick, x, y, z, k); o.kick.call(fx, x, y, z, k); };
    fx.cloud = (p, v, k) => { mark(K.cloud, p[0], p[1], p[2], v[0], v[1], v[2], k); o.cloud.call(fx, p, v, k); };
    fx.shell = (p, g = true) => { mark(K.shell, p[0], p[1], p[2], g ? 1 : 0); o.shell.call(fx, p, g); };
    fx.gun = (a, d) => { mark(K.gun, a[0], a[1], a[2], d[0], d[1], d[2]); S.deep++; o.gun.call(fx, a, d); S.deep--; }; fx.backblast = (a, yaw, k = 1) => { mark(K.backblast, a[0], a[1], a[2], yaw, k); o.backblast.call(fx, a, yaw, k); };
    fx.burn = (x, y, z, size, fire, seconds = 1e9, follow) => { if (S.g && !S.on) { if (S.fires.length > 255) S.fires.shift(); S.fires.push({ x, y, z, size, fire, t: S.g.time, seconds, follow }); } return o.burn.call(fx, x, y, z, size, fire, seconds, follow); };
    fx.update = (dt, cam) => { o.update.call(fx, dt, cam); if (!S.on) S.tick(); }; // the last thing the game does each step, once everything has moved
  }
  /** Set off one effect from the tape */
  private play = (kind: number, A: Float32Array, i: number) => {
    const fx = this.fx, p: Vec3 = [A[i], A[i + 1], A[i + 2]], d: Vec3 = [A[i + 3], A[i + 4], A[i + 5]]; switch (kind as K) { case K.explode: fx.explode(p, d[0], d[1] > 0); break; case K.dust: fx.dust(...p, ...d); break; case K.mud: fx.mud(...p, ...d); break; case K.rubble: fx.rubble(p, d[0]); break; case K.trail: fx.trail(p, d[0]); break; case K.spark: fx.spark(p, d[0]); break;
      case K.tracer: fx.tracer(p, d, A[i + 6], A[i + 7] > 0, Math.abs(A[i + 7])); break; case K.flash: fx.flash(p, d, A[i + 6]); break; case K.kick: fx.kick(...p, d[0]); break; case K.gun: fx.gun(p, d); break; case K.backblast: fx.backblast(p, d[0], d[1]); break; case K.puff: fx.puff(p, d[0]); break; case K.cloud: fx.cloud(p, d, A[i + 6]); break; case K.shell: fx.shell(p, d[0] > 0); break; }
  };

  private track(x: object, u: Unit | null, s: Soldier | null): Track | null {
    let t = this.slot.get(x); if (t) return t; if (this.n + (u ? 2 : 1) > SLOTS) return null; t = { slot: this.n, u, s, out: (u ?? s)!.out, speed: 0, sig: u ? sign(u) : 0, again: 0, looks: u ? [lookOf(u, -1)] : [], worn: null }; this.n += u ? 2 : 1; this.slot.set(x, t); this.tracks.push(t); return t;
  }
  /** A place for something in flight: the one that has been empty longest */
  private lane(o: THREE.Object3D, t: number, mine: boolean) {
    let i = this.shot.get(o); if (i === undefined) { i = 0; for (let k = 1; k < FLYING; k++) if (this.seenAt[k] < this.seenAt[i]) i = k; const old = this.who[SHOTS + i]; if (old) this.shot.delete(old); this.shot.set(o, i); this.who[SHOTS + i] = o; this.from[i * 3] = o.position.x; this.from[i * 3 + 1] = o.position.y; this.from[i * 3 + 2] = o.position.z; } this.seenAt[i] = t; this.mine[i] = mine ? 1 : 0; const p = o.position, q = o.quaternion; this.tape.put(SHOTS + i, p.x, p.y, p.z, q.x, q.y, q.z, q.w);
  }
  private tick() {
    const g = this.g; if (!g || this.off) return; const t = g.time; this.events(g, t); this.fast = g.drone.speed; if (t - this.last < 1 / RATE - 0.004) return; this.last = t; const F = this.tape; F.begin(t);
    const d = g.drone, R = g.reaper; if (g.phase === 'fly') { if (R) { Q.setFromEuler(E.set(0, R.yaw, R.bank, 'YXZ')); F.put(PLANE, R.p[0], R.p[1], R.p[2], Q.x, Q.y, Q.z, Q.w, R.left.agm, R.left.gbu); F.put(AIM, R.aim[0], R.aim[1], R.aim[2], 0, 0, 0, 1); } else if (g.hog) { const { p, q, firing } = g.hog; F.put(PLANE, p[0], p[1], p[2], q.x, q.y, q.z, q.w, 0, 0, 1, firing ? 1 : 0); } else F.put(DRONE, d.p[0], d.p[1], d.p[2], d.q[0], d.q[1], d.q[2], d.q[3], TYPES.indexOf(g.type as AirframeId), g.bombsLeft, Math.min(255, d.om.reduce((a, b) => a + b, 0) / d.n / 16)); }
    for (let i = 0; i < g.bombs.length; i++) if (g.bombs[i].mesh) this.lane(g.bombs[i].mesh, t, true); if (R) for (let i = 0; i < R.shots.length; i++) this.lane(R.shots[i].mesh, t, true); const C = g.combat.rounds; for (let i = 0; i < C.length; i++) { const m = C[i].mesh; if (m) this.lane(m, t, false); }
    for (let i = 0; i < g.units.length; i++) {
      const u = g.units[i], k = this.track(u, u, null); if (!k) continue; const G = u.group, s = sign(u); if (s !== k.sig || (k.again && t > k.again)) { k.again = s !== k.sig ? t + 0.25 : 0; k.sig = s; if (k.looks.length > 11) k.looks.splice(1, 1); k.looks.push(lookOf(u, t)); } k.out = u.out; k.speed = u.speed; if (!G.visible) continue;
      F.put(k.slot, G.position.x, G.position.y, G.position.z, G.quaternion.x, G.quaternion.y, G.quaternion.z, G.quaternion.w, u.out ? 1 : 0); const T = u.model.turret; if (T) { const v = Math.max(0, Math.min(65535, ((u.model.gun?.rotation.x ?? 0) + 0.5) / 2.5 * 65535)) | 0; F.put(k.slot + 1, T.position.x, T.position.y, T.position.z, T.quaternion.x, T.quaternion.y, T.quaternion.z, T.quaternion.w, T.parent === G ? 0 : 1, v >> 8, v & 255); }
    }
    for (let i = 0; i < g.squad.length; i++) { const s = g.squad[i], k = this.track(s, null, s); if (!k) continue; k.out = s.out; const B = s.body, p = s.root.position, q = s.root.quaternion; F.put(k.slot, p.x, p.y, p.z, q.x, q.y, q.z, q.w, POSE.indexOf(B.pose), BUSY.indexOf(B.busy) | (B.tube ? 4 : 0) | (B.rifle.visible ? 8 : 0) | (B.launcher.visible ? 16 : 0) | (B.round.visible ? 32 : 0) | (s.dropped ? 64 : 0) | (s.pace === 'drag' ? 128 : 0), Math.max(0, Math.min(255, (B.pitch + 1) * 100)), Math.max(0, Math.min(255, B.kick * 100))); }
    const D = this.w.destruction; if (D) { const L = D.flung; this.count++; for (let i = 0; i < L.length; i++) { const c = L[i], k = this.pools.indexOf(c.mat) * STRIDE + c.i; if (this.stamp[k] !== this.count - 1 || this.born[k] < 0) this.born[k] = t - c.t; this.stamp[k] = this.count; F.bit(k, c.p.x, c.p.y, c.p.z, c.q.x, c.q.y, c.q.z, c.q.w, c.s.x, c.s.y, c.s.z); } }
    const T = this.w.forest?.felled; if (T) while (this.trees.length < T.length) this.trees.push({ t: T[this.trees.length], at: t });
  }

  // ------------------------------------------------------------ picking out the hits

  /** The hit still being watched that is nearest to a place */
  private near(x: number, y: number, z: number, r: number): Moment | null { let b: Moment | null = null; for (const m of this.moments) if (m.open) { const d = away(m.hit.at, x, y, z); if (d < r) { r = d; b = m; } } return b; }
  private start(how: Hit['how'], at: ArrayLike<number>, t: number, by: number, speed: number): Moment | null { for (const m of this.moments) if (!m.open) { m.open = true; m.pts = 0; m.hit = { ...hit(), how, at: [at[0], at[1], at[2]], t, by, speed }; return m; } return null; }
  /** Something of the player's went off. What it did is counted over the next moments. */
  private struck(p: Vec3, size: number) {
    const g = this.g!, t = g.time; let by = -1, how: Hit['how'] = 'strike', far = 0; if (g.phase === 'lost' && g.phaseT === 0 && g.type === 'strike') { by = DRONE; const h = this.w.home; far = away(p, h[0], h[1], h[2]); }
    else { let r = 60; for (let i = 0; i < FLYING; i++) { const o = this.who[SHOTS + i]; if (!o || !this.mine[i] || t - this.seenAt[i] > 0.12) continue; const d = away(p, o.position.x, o.position.y, o.position.z); if (d < r) { r = d; by = SHOTS + i; how = g.reaper ? 'shot' : 'drop'; far = away(p, this.from[i * 3], this.from[i * 3 + 1], this.from[i * 3 + 2]); } } if (by > 0) this.seenAt[by - SHOTS] = Math.min(this.seenAt[by - SHOTS], t - 0.2); }
    const m = this.near(p[0], p[1], p[2], 30); if (m && t - m.hit.t < 1.5) { m.hit.size = Math.max(m.hit.size, size); return; } if (by < 0) return; const n = this.start(how, p, t, by, by === DRONE ? this.fast : 0); if (n) { n.hit.size = size; n.hit.far = far; }
  }
  /** Rounds from the Warthog's gun landing. Those that follow close by belong to the same run. */
  private raked(p: Vec3) { const g = this.g!, t = g.time, m = this.near(p[0], p[1], p[2], 30); if ((m && t - m.hit.t < 1.5) || !g.hog) return; const n = this.start('shot', p, t, PLANE, 0); if (n) { n.hit.size = 1; n.hit.far = away(p, ...g.hog.p); } }
  /** A trick, a gap or a gate. One straight after another belongs to the same moment. */
  private feat(how: Hit['how'], pts: number, t: number) { const d = this.g!.drone; for (const m of this.moments) if (m.open && Math.abs(t - m.hit.t) < 1.5) { m.hit.pts += pts; if (pts > m.pts || (how !== 'gate' && m.hit.how === 'gate')) { m.pts = pts; m.hit.how = how; m.hit.t = t; m.hit.at = [...d.p]; } return; } const m = this.start(how, d.p, t, DRONE, d.speed); if (m) m.hit.pts = m.pts = pts; }
  private events(g: Game, t: number) {
    const kills = g.kills - this.kills, score = g.score - this.score; if (kills || score) { this.kills = g.kills; this.score = g.score; this.credit(g, kills, score); }
    const F = g.flying; if (F) {
      if (F.resets !== this.resets) { this.resets = F.resets; this.flush(); } if (g.drone.crashed) for (const m of this.moments) m.hit.spoilt = true;
      const s = F.style?.last ?? null; if (s && s !== this.trick) this.feat(F.gaps.some((q) => q.def.name === s.name) ? 'gap' : 'trick', s.pts, t - 0.45); this.trick = s; for (let i = 0; i < F.feats.length; i++) this.feat('trick', F.feats[i].pts, t - 0.45); const n = F.run?.gate ?? 0; if (n > this.gate) this.feat('gate', 0, t); this.gate = n;
    }
    for (const m of this.moments) if (m.open && t >= m.hit.t + AFTER) this.commit(m);
  }
  /** Points and losses since the last step go to the hit nearest to whoever has just been knocked out */
  private credit(g: Game, kills: number, score: number) {
    let m: Moment | null = null, n = 0, quick = 0; for (const k of this.tracks) if (k.u && k.u.out && !k.out) { const p = k.u.group.position, q = this.near(p.x, p.y, p.z, 70); m ??= q; if (!k.u.ours && q) { n++; quick = Math.max(quick, k.speed); } } if (!m) for (const k of this.tracks) if (k.s && k.s.out && !k.out) { const p = k.s.pos; m = this.near(p[0], p[1], p[2], 40); if (m) break; }
    if (!m) for (const q of this.moments) if (q.open && (!m || q.hit.t > m.hit.t)) m = q; if (!m) return; const H = m.hit, men = Math.max(0, kills - n); H.men += men; H.vehicles += Math.min(n, Math.max(0, kills)); H.moving = Math.max(H.moving, quick); if (score < 0) H.spoilt = true; else H.worth += Math.max(0, score - men * 40);
  }
  /** Finish every hit still being watched with what there is. */
  flush() { for (const m of this.moments) if (m.open) this.commit(m); }
  private commit(m: Moment) {
    m.open = false; const H = m.hit; if (H.t - this.tape.from < 0.6 || this.last - H.t < 0.35) return; if (H.how !== 'drop' && H.how !== 'shot') H.gap = this.squeeze(H); const score = rate(H), c = score > 0 ? this.best.room(score) : null; if (!c) return;
    c.frames.take(this.tape, H.t - BEFORE, H.t + AFTER); c.hit = { ...H, at: [...H.at] }; c.score = score; c.seen = false; for (let i = 0; i < SLOTS; i++) c.who[i] = this.who[i]; this.fresh = c;
  }
  /** Boxes that stood at time t and are gone now */
  private fallen(t: number) { const o: Box[] = []; for (const b of this.breaks) if (b.t > t) o.push(...b.n.boxes); const C = this.w.city; if (C && this.g) o.push(...C.falls.gone(C.falls.now - (this.g.time - t))); return o; }
  /** The narrowest place it came through on the way, wall to wall */
  private squeeze(H: Hit) {
    const w = new Walls(this.w, this.fallen(H.t - 2)), P = this.spot, a: Vec3 = [0, 0, 0], b: Vec3 = [0, 0, 0], R = 4, fly = H.how !== 'strike'; let x = 0, z = 0, min = Infinity;
    for (let u = fly ? -1 : -1.7; u < (fly ? 0.5 : -0.12); u += 0.04) { if (!this.tape.pose(DRONE, H.t + u, P)) continue; const dx = P.p[0] - x, dz = P.p[2] - z, l = Math.hypot(dx, dz); x = P.p[0]; z = P.p[2]; if (l < 0.02 || l > 5) continue; const free = (sx: number, sy: number, sz: number) => { a[0] = x; a[1] = P.p[1]; a[2] = z; b[0] = x + sx * R; b[1] = a[1] + sy * R; b[2] = z + sz * R; return w.clear(a, b); }; const p = free(-dz / l, 0, dx / l), q = p < 1 ? free(dz / l, 0, -dx / l) : 1; if (p < 1 && q < 1) min = Math.min(min, (p + q) * R); const up = free(0, 1, 0), down = up < 1 ? free(0, -1, 0) : 1; if (up < 1 && down < 1) min = Math.min(min, (up + down) * R); }
    return min;
  }

  // ------------------------------------------------------------ putting it back on

  on = false; done = false; clip: Clip | null = null; line: Timeline | null = null; private s = 0; private u = 0; private kept: Kept | null = null; private director: Director | null = null; private k = 0; private at = 0; private view: View = { p: [0, 0, 0], look: [0, 0, 0], fov: 50, shot: 'chase' }; private shotT = 0; private eye = new THREE.Vector3(); private lately: Uint8Array = new Uint8Array(0); private flew = new Uint8Array(0); private proxies: { driver: Unit['driver']; out: boolean; speed: number; pos: Vec3; yaw: number }[] = [];
  /** Where the camera is, and how far into it we are in seconds on screen */ get camera() { return this.view; } get time() { return this.s; }

  /** Stop the world and go back to just before a hit. The caller must not run the game until end(). */
  begin(c: Clip): boolean {
    const g = this.g, H = c.hit, F = c.frames, P = this.spot; if (!g || this.on || !F.head) return false; const before = Math.min(BEFORE, H.t - F.from - 0.03), after = Math.min(AFTER, F.to - H.t); this.on = true; this.done = false; this.clip = c; c.seen = true; if (this.fresh === c) this.fresh = null;
    const roam = H.how === 'trick' || H.how === 'gap' || H.how === 'gate', L = this.line = new Timeline(before, after, !roam && (H.fell > 40 || H.size >= 6), F.pose(H.by, H.t - 0.6, P)); this.s = 0; this.u = L.first; this.shotT = 0; const t0 = this.at = H.t + L.first; this.kept = this.keep(g, t0);
    const path = (u: number, out: Vec3) => { if ((!roam && u > 0.001) || H.by < 0 || !F.pose(H.by, H.t + u, P)) return false; out[0] = P.p[0]; out[1] = P.p[1]; out[2] = P.p[2]; return true; }, avoid: Vec3[] = []; for (const k of this.tracks) if (k.u) for (const u of [-0.5, 0.5, 1.6]) if (F.pose(k.slot, H.t + u, P) && away(H.at, P.p[0], P.p[1], P.p[2]) > 4 && away(H.at, P.p[0], P.p[1], P.p[2]) < 60) avoid.push([P.p[0], P.p[1] + 1.2, P.p[2]]);
    this.w.dynamic = []; const solid = new Walls(this.w, this.fallen(H.t - 0.5)); // vehicles are kept clear of by where they were, not where they are now
    this.director = new Director(solid, path, H.at, H.size, { roam, avoid, wind: this.fx.wind, behind: H.by === PLANE ? 21 : H.how === 'shot' ? 7 : H.how === 'drop' ? 1.3 : 1.7 }); this.director.frame(L.shot(this.u), this.u, 0, 0, this.view); this.eye.set(...this.view.p);
    this.w.city?.falls.rewind(g.time - t0);
    // Let smoke that was already in the air rise first
    this.place(t0, 0); this.eye.set(...H.at); for (let i = 0; i < 60; i++) { const a = t0 - 6 + i * 0.1; for (const f of this.fires) if (f.t <= a + 0.1 && (!i || f.t > a) && f.t + f.seconds > a) this.fx.burn(f.x, f.y, f.z, f.size, f.fire, f.t + f.seconds - a, f.follow); F.between(a, a + 0.1, this.play); this.raw(0.1, this.eye); } this.eye.set(...this.view.p); return true;
  }
  private keep(g: Game, t0: number): Kept {
    const D = this.w.destruction, T = this.w.terrain, air = this.fx.swap(), K: Kept = { units: [], men: [], trees: [], burns: [], loose: [], meshes: [], air, shots: [], dynamic: this.w.dynamic }; this.proxies = [];
    for (const u of g.units) { K.units.push({ u, look: lookOf(u, 0), up: u.model.turret?.parent ?? null, rolled: 0 }); if (u.driver) this.proxies.push({ driver: u.driver, out: true, speed: 0, pos: [0, 0, 0], yaw: 0 }); }
    for (const s of g.squad) { const B = s.body; K.men.push({ s, p: s.root.position.clone(), q: s.root.quaternion.clone(), seen: s.root.visible, pose: B.pose, busy: B.busy, pitch: B.pitch, kick: B.kick, tube: B.tube, feet: [...B.feet], hands: [B.rifle.visible, B.launcher.visible, B.round.visible], lost: s.dropped?.visible ?? false }); }
    for (const o of new Set([...this.who, ...this.clip!.who.slice(0, SHOTS + FLYING) as (THREE.Object3D | null)[]])) if (o) { K.shots.push({ o, up: o.parent, p: o.position.clone(), q: o.quaternion.clone(), seen: o.visible }); o.visible = false; } // whatever is in the air right now waits out of sight
    for (const { t, at } of this.trees) if (at > t0 && t.fall !== undefined) { K.trees.push({ t, at, fall: t.fall, spin: t.spin! }); delete t.fall; } for (const v of T.scorch) if (v.z > 0) { const m = this.marks.find((q) => q.x === v.x && q.z === v.y && q.t > t0); if (m) { K.burns.push({ v, r: v.z, at: m.t }); v.z = 0; } }
    if (D) {
      let n = this.breaks.length; while (n && this.breaks[n - 1].t > t0) n--; this.k = n; const whole = new Map<object, Node>(), seen = new Set<THREE.Mesh>(); for (let i = n; i < this.breaks.length; i++) { const b = this.breaks[i].n; if (!b.block) whole.set(b.piece, b); this.up(b, true); }
      for (const s of D.sites) if (s.hit) for (const b of s.nodes) if (b.block && b.mesh && !seen.has(b.mesh)) { seen.add(b.mesh); const w = whole.get(b.piece) ?? null; K.meshes.push({ m: b.mesh, whole: w }); b.mesh.visible = !w; }
      this.pools.forEach((mat, i) => { const im = D.pools.get(mat as never)!.im; if (!im.count) return; K.loose.push({ im, was: (im.instanceMatrix.array as Float32Array).slice() }); for (let j = 0; j < im.count; j++) if (this.born[i * STRIDE + j] > t0) im.setMatrixAt(j, NONE); im.instanceMatrix.needsUpdate = true; }); this.lately = new Uint8Array(this.born.length); this.flew = new Uint8Array(this.born.length);
    }
    return K;
  }
  /** Draw a part of a building again, or leave it out */
  private up(n: Node, on: boolean) {
    const a = n.mesh!.geometry.getAttribute('position') as THREE.BufferAttribute, x = a.array as Float32Array, i = n.start * 3; if (!on) x.fill(0, i, i + n.count * 3); else if (!n.block) { const was = this.w.destruction!.whole.get(n); if (was) x.set(was, i); } else { const p = n.block.pos, m = n.piece.size ? n.piece.M : ONE; for (let k = 0; k < p.length; k += 3) V.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(m).toArray(x, i + k); } a.addUpdateRange(i, n.count * 3); a.needsUpdate = true;
  }

  /** Move on by `dt` seconds on screen. Returns how much game time that was. */
  step(dt: number): number { if (!this.on || !this.line) return 0; this.s += dt; const u = this.line.at(this.s), du = u - this.u; this.u = u; this.place(this.clip!.hit.t + u, du); this.raw(du, this.eye); if (this.s >= this.line.length) this.done = true; return du; }
  /** Everything where it was at time t */
  private place(t: number, du: number) {
    const F = this.clip!.frames, K = this.kept!, P = this.spot, was = this.at; this.at = t; const D = this.w.destruction, g = this.g!; let n = 0;
    for (const k of K.units) {
      const { u } = k, G = u.group, T = u.model.turret, tr = this.slot.get(u), there = !!tr && F.pose(tr.slot, t, P); G.visible = there; if (!there) { if (T && T.parent !== G) T.visible = false; if (u.driver) this.proxies[n++].out = true; continue; }
      let L = tr.looks[0]; for (const q of tr.looks) if (q.t <= t) L = q; if (tr.worn !== L) { tr.worn = L; for (const o of k.look.o) if (!L.o.includes(o)) o.visible = false; dress(L, false); }
      const x = P.p[0] - G.position.x, z = P.p[2] - G.position.z; G.position.set(P.p[0], P.p[1], P.p[2]); G.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); E.setFromQuaternion(G.quaternion, 'YXZ'); const roll = du > 0 ? -(x * Math.sin(E.y) + z * Math.cos(E.y)) : 0; if (u.driver && Math.abs(roll) > 1e-5 && Math.abs(roll) < 2) { k.rolled += roll; u.model.rig?.drive(u.driver.steer, roll, roll, roll); }
      if (u.driver) { const q = this.proxies[n++]; q.out = P.aux[0] > 0; q.speed = du > 0 ? Math.hypot(x, z) / du : 0; q.pos[0] = P.p[0]; q.pos[1] = P.p[1]; q.pos[2] = P.p[2]; q.yaw = E.y; }
      if (T && F.pose(tr.slot + 1, t, P)) { const up = P.aux[0] ? this.w.scene : G; if (T.parent !== up) up.add(T); T.visible = true; T.position.set(P.p[0], P.p[1], P.p[2]); T.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); if (u.model.gun) u.model.gun.rotation.x = (P.aux[1] * 256 + P.aux[2]) / 65535 * 2.5 - 0.5; } if (u.model.tail && !u.out) u.model.tail.rotation.x += du * 88;
    }
    for (const { s } of K.men) {
      const tr = this.slot.get(s), there = !!tr && F.pose(tr.slot, t, P), R = s.root, B = s.body, lost = s.dropped; if (!there) { R.visible = false; if (lost) lost.visible = false; continue; } const a = P.aux[1], v = du > 1e-5 ? Math.hypot(P.p[0] - R.position.x, P.p[2] - R.position.z) / du : 0, name = POSE[P.aux[0]] ?? 'ready'; R.position.set(P.p[0], P.p[1], P.p[2]); R.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); W.copy(R.position).setY(P.p[1] + 1);
      const far = this.eye.distanceTo(W); R.visible = far < 900 && (du === 0 || this.w.inView([W.x, W.y, W.z], 3, this.eye)); B.pose = name; B.busy = BUSY[a & 3]; B.tube = !!(a & 4); B.rifle.visible = !!(a & 8); B.launcher.visible = !!(a & 16); B.round.visible = !!(a & 32); if (lost) lost.visible = !!(a & 64); B.pitch = P.aux[2] / 100 - 1; B.kick = P.aux[3] / 100; B.feet[0] = B.feet[1] = 0;
      if (du === 0) B.snap(); if (!R.visible) continue; const walks = v > 0.4 && v < 8 && POSES[name].legs > 0, run = name === 'run' || name === 'stoop'; B.legs(walks ? run ? 'Run' : 'Walk' : 'Idle', walks ? (a & 128 ? -1 : 1) * v / (run ? 4.35 : 1.7) : 1); if (s.alive) B.detail(far); B.update(du, far > 420);
    }
    for (let i = 0; i < FLYING; i++) { const o = this.clip!.who[SHOTS + i] as THREE.Object3D | null; if (!o) continue; const there = F.pose(SHOTS + i, t, P) && !(this.clip!.hit.by === SHOTS + i && t > this.clip!.hit.t); if (there) { if (!o.parent) this.w.scene.add(o); o.position.set(P.p[0], P.p[1], P.p[2]); o.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); } o.visible = there; }
    for (const q of K.trees) if (q.at <= t) { if (q.t.fall === undefined) { q.t.fall = 0.02; q.t.spin = 0; } else if (q.t.fall < 1.5) tip(q.t as Tipping, du, q.t.h); } for (const q of K.burns) if (q.at <= t) q.v.z = q.r; for (const f of this.fires) if (f.t > was && f.t <= t) this.fx.burn(f.x, f.y, f.z, f.size, f.fire, f.seconds, f.follow);
    if (D) { this.crumble(t); const { lately, flew } = this; lately.fill(0); F.pieces(t, (key, p, q, s) => { const im = D.pools.get(this.pools[key / STRIDE | 0] as never)!.im; lately[key] = flew[key] = 1; im.setMatrixAt(key % STRIDE, M.compose(V.set(p[0], p[1], p[2]), Q.set(q[0], q[1], q[2], q[3]), W.set(s[0], s[1], s[2]))); });
      for (const { im, was: w0 } of K.loose) { const base = this.pools.findIndex((m) => D.pools.get(m as never)!.im === im) * STRIDE; for (let j = 0; j < im.count; j++) if (flew[base + j] && !lately[base + j]) { im.setMatrixAt(j, M.fromArray(w0, j * 16)); flew[base + j] = 0; } im.instanceMatrix.needsUpdate = true; } } // come to rest where it still lies
    if (du > 0) { this.w.city?.falls.play(du); F.between(was, t, this.play); } (g.glow as NightLights | null)?.update(du, this.proxies as never, this.fx.burning, [this.eye.x, this.eye.y, this.eye.z]);
  }
  /** Take out again whatever had come away by time t */
  private crumble(t: number) { while (this.k < this.breaks.length && this.breaks[this.k].t <= t) { const { n } = this.breaks[this.k++]; this.up(n, false); if (!n.block) for (const q of this.kept!.meshes) if (q.whole === n) q.m.visible = true; } }

  /** Point the camera, and show what flies in front of it. */
  shoot(cam: THREE.PerspectiveCamera, dt: number) {
    const c = this.clip!, L = this.line!, H = c.hit, F = c.frames, P = this.spot, shot = L.shot(this.u); this.shotT = shot === this.view.shot ? this.shotT + dt : 0; const v = this.director!.frame(shot, this.u, this.shotT, dt, this.view); cam.position.set(...v.p); cam.up.set(0, 1, 0); cam.lookAt(...v.look); cam.updateMatrixWorld(); this.eye.copy(cam.position);
    const t = H.t + this.u; if (this.craft) { for (const m of Object.values(this.craft)) m.group.visible = false; if (F.pose(DRONE, t, P) && !(H.by === DRONE && H.how === 'strike' && this.u > 0)) { const m = this.craft[TYPES[P.aux[0]] ?? 'strike'], w = P.aux[2] * 16; m.group.visible = true; m.group.position.set(P.p[0], P.p[1], P.p[2]); m.group.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); m.ghost(false); m.damage([]); m.spin(new Array(6).fill(w), dt * 0.25, this.w.mats); m.bombs.forEach((b, i) => { b.visible = i < P.aux[1]; }); } }
    if (this.hog) { this.hog.group.visible = false; if (F.pose(PLANE, t, P) && P.aux[2]) this.hog.show(P.p, Q.set(P.q[0], P.q[1], P.q[2], P.q[3]), P.aux[3] > 0, dt * 0.25); }
    if (this.plane) { this.plane.group.visible = false; if (F.pose(PLANE, t, P) && !P.aux[2]) { E.setFromQuaternion(Q.set(P.q[0], P.q[1], P.q[2], P.q[3]), 'YXZ'); const p: Vec3 = [P.p[0], P.p[1], P.p[2]], yaw = E.y, bank = E.z, left = { agm: P.aux[0], gbu: P.aux[1] }; F.pose(AIM, t, P); this.plane.show(p, yaw, bank, [P.p[0], P.p[1], P.p[2]], left, dt * 0.25); } } return v;
  }

  /** Put everything back exactly as it was. The game carries on from where it stopped. */
  end() {
    const K = this.kept; if (!this.on || !K) return; this.w.city?.falls.present(); this.crumble(Infinity); for (const q of K.meshes) q.m.visible = q.m.userData.left !== 0; for (const { im, was } of K.loose) { (im.instanceMatrix.array as Float32Array).set(was); im.instanceMatrix.needsUpdate = true; }
    for (const { u, look, up, rolled } of K.units) { const T = u.model.turret; if (rolled) u.model.rig?.drive(u.driver!.steer, -rolled, -rolled, -rolled); if (T && up && T.parent !== up) up.add(T); dress(look, true); const k = this.slot.get(u); if (k) k.worn = null; }
    for (const m of K.men) { const { s } = m, B = s.body; s.root.position.copy(m.p); s.root.quaternion.copy(m.q); s.root.visible = m.seen; B.pose = m.pose; B.busy = m.busy; B.pitch = m.pitch; B.kick = m.kick; B.tube = m.tube; B.feet[0] = m.feet[0]; B.feet[1] = m.feet[1]; [B.rifle.visible, B.launcher.visible, B.round.visible] = m.hands; if (s.dropped) s.dropped.visible = m.lost; if (s.out) B.legs('Idle'); B.snap(); B.update(0); B.kick = m.kick; }
    for (const q of K.trees) { q.t.fall = q.fall; q.t.spin = q.spin; } for (const q of K.burns) q.v.z = q.r; for (const { o, up, p, q, seen } of K.shots) { if (!up) o.removeFromParent(); o.position.copy(p); o.quaternion.copy(q); o.visible = seen; } this.fx.swap(K.air); this.w.dynamic = K.dynamic;
    if (this.craft) for (const m of Object.values(this.craft)) m.group.visible = false; if (this.plane) this.plane.group.visible = false; if (this.hog) this.hog.group.visible = false; this.kept = null; this.director = null; this.line = null; this.clip = null; this.on = this.done = false;
  }
}
/** Changes whenever a vehicle may look different */
const sign = (u: Unit) => (u.alive ? 1 : 0) + (u.immobile ? 2 : 0) + (u.bogged ? 4 : 0) + (u.abandoned ? 8 : 0) + Math.round(Math.max(0, u.hp) * 200) * 16;
