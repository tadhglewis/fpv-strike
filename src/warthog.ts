import * as THREE from 'three';
import { Kit, type MatId } from './kit';
import { skin } from './helicopter';
import { foil, mirror, type Thing } from './reaper';
import type { Vec3 } from './physics';
import type { Controls } from './input';
import type { World } from './world';
import { clamp, lerp } from './noise';

type Mats = Record<MatId, THREE.Material>;

/** The attack plane: straight wings, two fat engines high on the back, twin fins and a gun as long as a car under the nose. Origin at the middle of the body, nose along -z. */
export class WarthogModel {
  group = new THREE.Group(); private barrels: THREE.Group; private gear: THREE.Group; private fans: THREE.Group[] = []; static STAND = 2.02;
  constructor(base: Mats) {
    const mats = { ...base, paint: new THREE.MeshStandardMaterial({ color: 0x646c70, roughness: 0.68, metalness: 0.08 }), white: new THREE.MeshStandardMaterial({ color: 0x838a8c, roughness: 0.6 }) } as Mats, k = new Kit(0.02), g = new Kit(0.01), b = new Kit();
    const H: [number, number, number, number, number][] = [[-8.1, -0.12, 0.03, 0.03, 2], [-7.95, -0.1, 0.3, 0.28, 2], [-7.2, 0, 0.53, 0.52, 2.1], [-5.8, 0.08, 0.66, 0.72, 2.3], [-4, 0.12, 0.7, 0.8, 2.5], [0, 0.06, 0.7, 0.76, 2.7], [3, 0.12, 0.62, 0.66, 2.5], [5.5, 0.3, 0.42, 0.45, 2.2], [7.6, 0.45, 0.2, 0.2, 2], [7.9, 0.45, 0.03, 0.03, 2]];
    k.geo('paint', skin(-8.1, 7.9, -90, 270, 0, 0, 32, [-8.1, -8.05, -7.95, -7.6, -7.2, -6.5, -5.8, -4.9, -4, -2, 0, 1.5, 3, 4.2, 5.5, 6.5, 7.6, 7.9], H));
    // Bubble canopy, with its frame and the pilot's seat behind the glass
    k.geo('glass', new THREE.SphereGeometry(1, 24, 14).scale(0.52, 0.62, 1.55), 0, 0.82, -5.0); k.box('dark', 0.06, 0.05, 1.5, 0, 1.43, -4.7); k.geo('dark', new THREE.TorusGeometry(0.56, 0.035, 6, 20, Math.PI), 0, 0.82, -5.55); k.box('paint', 0.5, 0.5, 1.6, 0, 0.72, -3.2);
    const w = foil(8.2, 3.0, 1.9, 0.13, 0.2), t = foil(2.9, 1.75, 1.5, 0.1, 0.12), f = foil(2.4, 2.1, 1.4, 0.08, 0.4);
    for (const s of [1, -1]) {
      const m = (q: THREE.BufferGeometry) => s > 0 ? q : mirror(q); k.geo('paint', m(w), s * 0.5, -0.38, 0, { rz: s * 0.055 }); k.geo('paint', m(t), s * 0.15, 0.42, 6.5); k.geo('paint', f, s * 2.95, -0.25, 6.5, { rz: Math.PI / 2 }); k.box('dark', 3.2, 0.012, 0.03, s * 6.4, 0.06, 1.35, { rz: s * 0.055 });
      // Engines on short pylons, each with a dark intake and a fan inside it
      k.box('paint', 1.0, 0.32, 1.9, s * 0.95, 0.85, 2.8, { rz: s * 0.5 }); k.cyl('paint', 0.76, 2.0, s * 1.5, 1.32, 2.2, 'z', 28); k.cyl('paint', 0.76, 1.2, s * 1.5, 1.32, 3.8, 'z', 28, 0.5); k.geo('white', new THREE.TorusGeometry(0.7, 0.085, 10, 28), s * 1.5, 1.32, 1.2); k.cyl('dark', 0.66, 0.05, s * 1.5, 1.32, 1.19, 'z', 24); k.cyl('steel', 0.43, 0.5, s * 1.5, 1.32, 4.5, 'z', 20, 0.36); k.cyl('dark', 0.34, 0.04, s * 1.5, 1.32, 4.76, 'z', 18);
      const n = new Kit(); n.geo('steel', new THREE.ConeGeometry(0.17, 0.34, 14).rotateX(-Math.PI / 2), 0, 0, -0.12); for (let i = 0; i < 9; i++) n.box('steel', 0.1, 0.46, 0.02, -Math.sin(i * 0.698) * 0.38, Math.cos(i * 0.698) * 0.38, 0, { rz: i * 0.698 }); const fan = n.build(mats); fan.position.set(s * 1.5, 1.32, 1.14); this.fans.push(fan);
      // Wheels fold forward into pods under the wing and still show when they are up
      k.cyl('paint', 0.3, 1.9, s * 2.5, -0.62, 0.2, 'z', 18); k.geo('paint', new THREE.SphereGeometry(0.3, 18, 10).scale(1, 1, 1.9), s * 2.5, -0.62, -0.75); k.cyl('rubber', 0.36, 0.22, s * 2.5, -0.78, -0.55, 'x', 20); for (const x of [3.7, 5.1]) k.box('white', 0.1, 0.3, 1.1, s * x, -0.42, 0.3);
      g.cyl('steel', 0.07, 1.1, s * 2.5, -1.1, 0.1, 'y', 10); g.cyl('rubber', 0.42, 0.26, s * 2.5, -1.6, 0.1, 'x', 22);
    }
    k.cyl('dark', 0.21, 1.1, 0.04, -0.4, -7.6, 'z', 18); b.cyl('dark', 0.05, 1.0, 0, 0, -0.4, 'z', 8); for (let i = 0; i < 7; i++) b.cyl('steel', 0.036, 1.3, Math.cos(i * 0.898) * 0.105, Math.sin(i * 0.898) * 0.105, -0.4, 'z', 8); b.cyl('dark', 0.15, 0.06, 0, 0, -0.95, 'z', 16);
    g.cyl('steel', 0.06, 1.2, 0.25, -1.1, -5.6, 'y', 10); g.cyl('rubber', 0.32, 0.2, 0.25, -1.7, -5.6, 'x', 20); this.barrels = b.build(mats); this.barrels.position.set(0.04, -0.4, -8.0); this.gear = g.build(mats); this.group.add(k.build(mats), this.barrels, this.gear, ...this.fans);
  }
  /** `parked`: on its wheels, engines off. */
  show(p: ArrayLike<number>, q: THREE.Quaternion, firing: boolean, dt: number, parked = false) { const g = this.group; g.visible = true; g.position.set(p[0], p[1], p[2]); g.quaternion.copy(q); this.gear.visible = parked; if (firing) this.barrels.rotation.z += dt * 55; if (!parked) for (const f of this.fans) f.rotation.z += dt * 47; }
}

/** One explosive round from the gun on its way down */
export interface Shell { p: Vec3; v: Vec3; t: number }
/**
 * Flown like the Reaper, but by the stick and low down: lean it and it turns, let go and it levels out, and it pulls up by itself before it meets the ground or a roof.
 * The gun is fixed in the nose, so a strafing run is flown: dip the nose at the target, hold the trigger, and climb away.
 */
export class Warthog {
  /** Metres a second with the throttle closed, at rest and open: always slower than a strike drone. Metres kept over the ground. */ static readonly SLOW = 26; static readonly FAST = 34; static readonly FLOOR = 22;
  /** Rounds carried and fired a second. Each burst drawn on screen stands for three of them. Muzzle speed as the tracers show it. */ static readonly ROUNDS = 1170; static readonly RATE = 24; static readonly EACH = 3; static readonly MUZZLE = 420;
  p: Vec3; yaw = 0; pitch = 0; bank = 0; speed = 30; hp = 1; /** A knock after a hit */ jolt = 0; rounds = Warthog.ROUNDS; shells: Shell[] = []; chase = true; /** It is pulling up by itself */ low = false; empty = 0; firing = false; /** The switch has been seen off since launch, so one left on does not fire */ ready = false; private due = 0;
  /** Where the gun points once it has settled on what is in front of it, what that is, and where the rounds would land */ line: Vec3; lock: Thing | null = null; mark: Vec3 | null = null; q = new THREE.Quaternion();
  constructor(private w: World, at: Vec3, from: Vec3) {
    // Comes in from our side, already lined up on the fight
    let x = from[0] - at[0], z = from[2] - at[2]; const l = Math.hypot(x, z); if (l < 60) { x = 0; z = 1; } else { x /= l; z /= l; } const e = 930, px = clamp(at[0] + x * 430, -e, e), pz = clamp(at[2] + z * 430, -e, e); this.p = [px, w.ground(px, pz) + 105, pz]; this.yaw = Math.atan2(px - at[0], pz - at[2]); this.line = this.dir; this.turn();
  }
  get dir(): Vec3 { const c = Math.cos(this.pitch); return [-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c]; }
  get v(): Vec3 { return this.dir.map((x) => x * this.speed) as Vec3; }
  get muzzle(): Vec3 { const v = V.set(0.04, -0.4, -9.1).applyQuaternion(this.q); return [this.p[0] + v.x, this.p[1] + v.y, this.p[2] + v.z]; }
  private turn() { this.q.setFromEuler(E.set(this.pitch, this.yaw, this.bank, 'YXZ')); }
  update(dt: number, c: Controls, trigger: boolean) {
    const { p, w } = this, cu = (x: number) => x * (0.35 + 0.65 * Math.abs(x)); this.speed += (lerp(Warthog.SLOW, Warthog.FAST, clamp(c.throttle, 0, 1)) - this.speed) * Math.min(1, dt * 0.8); if (!trigger) this.ready = true;
    // Past the edge of the map it comes round by itself
    let lean = -cu(c.roll) * 1.05; if (Math.max(Math.abs(p[0]), Math.abs(p[2])) > 980) { const want = Math.atan2(p[0], p[2]) - this.yaw; lean = clamp(Math.atan2(Math.sin(want), Math.cos(want)) * 1.6, -1, 1); }
    this.bank += clamp(lean - this.bank, -1.9 * dt, 1.9 * dt); this.yaw += (9.81 * Math.tan(this.bank) / this.speed - c.yaw * 0.22) * dt;
    if (Math.abs(c.pitch) > 0.05) this.pitch -= cu(c.pitch) * 0.6 * dt; else if (!trigger) this.pitch *= Math.exp(-dt * 0.7); if (p[1] - w.ground(p[0], p[2]) > 260) this.pitch = Math.min(this.pitch, 0); this.pitch = clamp(this.pitch, -0.6, 0.45);
    // How low it would get if it pulled up now, against the highest ground of the next few seconds, and whether something stands in the way
    const v = this.v; let top = w.ground(p[0], p[2]); for (let s = 0.5; s <= 3; s += 0.5) top = Math.max(top, w.ground(p[0] + v[0] * s, p[2] + v[2] * s)); const sink = this.pitch < 0 ? this.speed * this.pitch ** 2 / 2 : 0, wall = w.grid.first(p, [p[0] + v[0] * 2.6, p[1] + v[1] * 0.8 - 3, p[2] + v[2] * 2.6]); this.low = !!wall || p[1] - sink < top + Warthog.FLOOR;
    if (this.low) this.pitch = Math.min(this.pitch + (this.pitch < 0 ? 1.1 : 0.7) * dt, Math.max(this.pitch, wall ? 0.6 : 0.22));
    if (this.jolt > 0.02) { this.jolt *= Math.exp(-dt * 4); this.bank += Math.sin(this.jolt * 40) * this.jolt * dt * 2; }
    const d = this.dir; for (let i = 0; i < 3; i++) p[i] += d[i] * this.speed * dt; p[1] = Math.max(p[1], w.ground(p[0], p[2]) + 7); this.turn();
    this.firing = trigger && this.ready && this.rounds > 0; if (!this.firing) this.due = 0;
  }
  /** Swing the gun line onto the most likely enemy just ahead of the nose, leading it if it moves, or back to straight ahead. The gun gives a couple of degrees, no more. */
  settle(dt: number, things: Thing[], going: (t: Thing) => Vec3) {
    const m = this.muzzle, d = this.dir; let to = d, best = 0.06; this.lock = null;
    for (const t of things) { if (t.out || t.ours) continue; const c = t.centre, D = Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2]); if (D > 750 || D < 5) continue; const v = going(t), s = D / Warthog.MUZZLE, x = (c[0] + v[0] * s - m[0]) / D, y = (c[1] + v[1] * s - m[1]) / D, z = (c[2] + v[2] * s - m[2]) / D, a = Math.acos(clamp(x * d[0] + y * d[1] + z * d[2], -1, 1)); if (a < best) { best = a; to = [x, y, z]; this.lock = t; } }
    const e = Math.min(1, dt * 9), l = this.line; for (let i = 0; i < 3; i++) l[i] += (to[i] - l[i]) * e; const n = Math.hypot(...l) || 1; for (let i = 0; i < 3; i++) l[i] /= n;
  }
  /** What leaves the barrels in this step. They spread a little, so the ground is raked rather than drilled. */
  shoot(dt: number, r: () => number, free: boolean): Shell[] {
    const out: Shell[] = []; if (!this.firing) return out; for (this.due += dt * Warthog.RATE; this.due >= 1 && this.rounds > 0; this.due--) { const e = () => (r() - 0.5) * 0.018, d: Vec3 = [this.line[0] + e(), this.line[1] + e(), this.line[2] + e()]; if (!free) this.rounds = Math.max(0, this.rounds - Warthog.EACH); const s: Shell = { p: this.muzzle, v: d.map((x) => x * Warthog.MUZZLE) as Vec3, t: 0 }; this.shells.push(s); out.push(s); } return out;
  }
}
const E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3();
