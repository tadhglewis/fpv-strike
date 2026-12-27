import * as THREE from 'three';
import { Kit, type MatId } from './kit';
import { skin } from './helicopter';
import type { Vec3 } from './physics';
import type { Controls } from './input';
import type { World } from './world';
import { clamp, smooth } from './noise';

type Mats = Record<MatId, THREE.Material>;
export type Store = 'agm' | 'gbu';
export const STORES: Record<Store, { name: string; load: number; size: number; lethal: number }> = { agm: { name: 'AGM-114', load: 8, size: 7, lethal: 11 }, gbu: { name: 'GBU-12', load: 2, size: 40, lethal: 34 } };

/** A tapered wing or tail surface, root at the origin, running out along +x. The leading edge faces -z. */
export function foil(len: number, c0: number, c1: number, thick: number, sweep: number) {
  const pos: number[] = [], ix: number[] = [], N = 10, U = [1, 0.7, 0.4, 0.18, 0.05, 0, 0.05, 0.18, 0.4, 0.7]; for (let i = 0; i <= N; i++) { const f = i / N, c = c0 + (c1 - c0) * f; U.forEach((u, j) => pos.push(len * f, (j < 5 ? 1 : j > 5 ? -0.55 : 0) * thick * c * 1.5 * (Math.sqrt(u) - u) * 1.35 + 0.004 * (j < 5 ? 1 : -1), sweep * f + (u - 0.3) * c)); }
  const n = U.length; for (let i = 0; i < N; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; ix.push(a, a + n, b, b, a + n, b + n); } for (let j = 1; j < n - 1; j++) ix.push(N * n, N * n + j, N * n + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
export const mirror = (g: THREE.BufferGeometry) => { const m = g.toNonIndexed(), p = m.getAttribute('position'); for (let i = 0; i < p.count; i += 3) { const a = [0, 1, 2].map((k) => [-p.getX(i + k), p.getY(i + k), p.getZ(i + k)]); [a[0], a[2], a[1]].forEach((q, k) => p.setXYZ(i + k, q[0], q[1], q[2])); } m.computeVertexNormals(); return m; };
/** Guided missile or bomb, nose along -z. */
export function storeModel(mats: Mats, kind: Store): THREE.Group {
  const k = new Kit(); if (kind === 'agm') { k.cyl('olive', 0.09, 1.35, 0, 0, 0.05, 'z', 14); k.geo('glass', new THREE.SphereGeometry(0.088, 14, 8), 0, 0, -0.63); for (const z of [-0.2, 0.62]) for (let i = 0; i < 4; i++) k.box('dark', 0.34, 0.008, 0.16, 0, 0, z, { rz: i * Math.PI / 4 * 2 + 0.785 }); k.box('white', 0.183, 0.01, 0.03, 0, 0, -0.35); }
  else { k.cyl('olive', 0.137, 1.7, 0, 0, 0.1, 'z', 18); k.cyl('olive', 0.137, 0.5, 0, 0, -1, 'z', 18, 0.07); k.cyl('steel', 0.06, 0.35, 0, 0, -1.4, 'z', 12); k.cyl('steel', 0.08, 0.06, 0, 0, -1.58, 'z', 12); for (let i = 0; i < 2; i++) { k.box('dark', 0.5, 0.01, 0.2, 0, 0, -1.05, { rz: i * 1.571 + 0.785 }); k.box('dark', 0.95, 0.012, 0.42, 0, 0, 1.05, { rz: i * 1.571 + 0.785 }); } }
  return k.build(mats);
}

/** The aircraft: long straight wings, a bulged satellite-dish nose, V-tail and a pusher propeller. Origin at the middle of the body. */
export class ReaperModel {
  group = new THREE.Group(); private prop: THREE.Group; private blades: THREE.Group; private blur = new THREE.Group(); private gear: THREE.Group; private ball: THREE.Group; private stores: Record<Store, THREE.Group[]> = { agm: [], gbu: [] }; static STAND = 1.72;
  constructor(base: Mats) {
    const mats = { ...base, paint: new THREE.MeshStandardMaterial({ color: 0x868c90, roughness: 0.62, metalness: 0.08 }), white: new THREE.MeshStandardMaterial({ color: 0x9da3a6, roughness: 0.55 }) } as Mats, k = new Kit(0.01), g = new Kit(0.01), p = new Kit(0.004), b = new Kit(0.004), q = new Kit(0.004);
    const H: [number, number, number, number, number][] = [[-5.5, -0.04, 0.03, 0.03, 2], [-5.42, -0.02, 0.24, 0.2, 2], [-5.1, 0.05, 0.45, 0.4, 2.1], [-4.4, 0.13, 0.58, 0.6, 2.2], [-3.4, 0.13, 0.58, 0.6, 2.3], [-2.2, 0.03, 0.52, 0.49, 2.5], [1.6, 0, 0.49, 0.46, 2.4], [3.3, 0.04, 0.46, 0.45, 2.1], [4.7, 0.06, 0.33, 0.33, 2], [4.95, 0.06, 0.17, 0.17, 2]];
    k.geo('paint', skin(-5.5, 4.95, -90, 270, 0, 0, 36, [-5.5, -5.47, -5.42, -5.3, -5.1, -4.8, -4.4, -3.9, -3.4, -2.8, -2.2, 0, 1.6, 2.5, 3.3, 4, 4.7, 4.95], H));
    const w = foil(9.6, 1.75, 0.78, 0.13, 0.12), t = foil(3.1, 1.25, 0.72, 0.1, 0.5); for (const s of [1, -1]) { const m = (q: THREE.BufferGeometry) => s > 0 ? q : mirror(q); k.geo('paint', m(w), s * 0.35, 0.08, 0.3, { rz: s * 0.035 }); k.geo('paint', m(t), s * 0.22, 0.22, 3.85, { rz: s * 0.68 }); k.box('dark', 3.4, 0.008, 0.02, s * 6.4, 0.34, 0.82, { rz: s * 0.035 });
      for (const x of [2.05, 3.5]) { k.box('white', 0.09, 0.32, 0.95, s * x, 0.02, 0.15); k.box('dark', 0.44, 0.07, 1.0, s * x, -0.16, 0.15); for (const o of [-0.17, 0.17]) this.hang(mats, 'agm', s * x + o, -0.31, 0.15); } k.box('white', 0.1, 0.34, 1.1, s * 1.25, -0.08, 0.2); this.hang(mats, 'gbu', s * 1.25, -0.4, 0.2);
      g.cyl('steel', 0.045, 1.45, s * 0.95, -0.92, 0.75, 'y', 10); g.cyl('steel', 0.04, 0.75, s * 0.62, -0.36, 0.75, 'x', 10); g.cyl('rubber', 0.27, 0.17, s * 1.08, -1.45, 0.75, 'x', 22); g.cyl('steel', 0.13, 0.19, s * 1.08, -1.45, 0.75, 'x', 14); k.box('dark', 0.05, 0.16, 0.5, s * 0.47, 0.25, 3.2); }
    k.geo('paint', foil(1.05, 1.1, 0.7, 0.09, 0.25), 0, -0.3, 4.05, { rz: -Math.PI / 2 }); k.geo('dark', new THREE.CylinderGeometry(0.2, 0.26, 0.6, 16).rotateX(Math.PI / 2).scale(1, 0.6, 1), 0, 0.5, 2.7); k.cyl('dark', 0.012, 0.42, 0, 0.72, 0.5, 'y', 6); k.cyl('steel', 0.012, 0.6, 0.12, 0, -5.7, 'z', 6); k.geo('white', new THREE.SphereGeometry(0.13, 14, 8).scale(1, 0.5, 1), 0, 0.48, -0.9);
    g.cyl('steel', 0.045, 1.2, 0, -0.9, -3.15, 'y', 10); g.cyl('rubber', 0.2, 0.13, 0, -1.52, -3.15, 'x', 20); g.box('white', 0.03, 0.4, 0.7, 0.2, -0.62, -3.15);
    p.geo('white', new THREE.ConeGeometry(0.17, 0.42, 18).rotateX(Math.PI / 2), 0, 0, 0.24); for (let i = 0; i < 4; i++) q.box('dark', 0.15, 1.3, 0.03, -Math.sin(i * 1.571) * 0.72, Math.cos(i * 1.571) * 0.72, 0.1, { rz: i * 1.571 });
    b.geo('paint', new THREE.SphereGeometry(0.31, 24, 16)); b.cyl('glass', 0.14, 0.06, 0, 0.02, -0.285, 'z', 20); b.cyl('glass', 0.06, 0.06, 0.17, -0.06, -0.25, 'z', 14); b.cyl('glass', 0.05, 0.06, -0.17, -0.06, -0.25, 'z', 14); k.cyl('white', 0.2, 0.2, 0, -0.52, -4.35, 'y', 20);
    this.prop = p.build(mats); this.blades = q.build(mats);
    // At speed each blade smears into a soft wedge over a faint disc
    const smear = (a: number, len: number, opacity: number) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.15, 1.37, 48, 1, a, len), new THREE.MeshBasicMaterial({ color: 0x15171a, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide })); m.position.z = 0.1; this.blur.add(m); };
    smear(0, Math.PI * 2, 0.13); for (let i = 0; i < 4; i++) for (const [w, o] of [[0.62, 0.07], [0.4, 0.08], [0.2, 0.09]]) smear(i * Math.PI / 2 - w / 2, w, o); this.prop.add(this.blades, this.blur); this.prop.position.set(0, 0.06, 4.98); this.gear = g.build(mats); this.ball = b.build(mats); this.ball.position.set(0, -0.8, -4.35); this.group.add(k.build(mats), this.prop, this.gear, this.ball); this.group.rotation.order = 'YXZ';
  }
  private hang(m: Mats, kind: Store, x: number, y: number, z: number) { const s = storeModel(m, kind); s.position.set(x, y, z); this.stores[kind].push(s); this.group.add(s); }
  show(p: Vec3, yaw: number, bank: number, aim: Vec3 | null, left: Record<Store, number>, dt: number) {
    const g = this.group; g.visible = true; g.position.set(...p); g.rotation.set(0, yaw, bank); this.gear.visible = this.blades.visible = !aim; this.blur.visible = !!aim; this.prop.rotation.z += dt * 170; for (const k of ['agm', 'gbu'] as const) this.stores[k].forEach((s, i) => { s.visible = i < left[k]; }); g.updateMatrixWorld(true);
    if (aim) { this.ball.rotation.order = 'YXZ'; const l = this.ball.parent!.worldToLocal(new THREE.Vector3(...aim)).sub(this.ball.position); this.ball.rotation.set(Math.atan2(l.y, Math.hypot(l.x, l.z)), Math.atan2(-l.x, -l.z), 0); } else this.ball.rotation.set(-0.3, 0, 0);
  }
}

export interface Thing { centre: Vec3; /** Knocked out, or a man who is down */ out: boolean; ours: boolean; falling?: boolean }
export interface Shot { kind: Store; p: Vec3; v: Vec3; t: number; mesh: THREE.Group; /** What it was locked on when fired */ to: Thing | null }
/** The aircraft flies itself in a circle around whatever its camera is looking at. The player aims the camera, zooms, and may bank it by hand. */
export class Reaper {
  p: Vec3; yaw = 0; bank = 0; aim: Vec3; zoom = 0.12; left: Record<Store, number> = { agm: STORES.agm.load, gbu: STORES.gbu.load }; shots: Shot[] = []; thermal = false; chase = false; /** What flak has left of it, and a knock to the camera after a hit */ hp = 1; jolt = 0; private hitT = 0; cool = 0; empty = 0; lock: Thing | null = null; private still = 0; static SPEED = 62; static R = 600;
  constructor(private w: World, at: Vec3) { this.aim = [at[0], w.ground(at[0], at[2]), at[2]]; this.p = [at[0] + 150, w.ground(at[0], at[2]) + 520, at[2] + Reaper.R]; this.yaw = -Math.PI / 2; }
  get fov() { return 36 * (2 / 36) ** this.zoom; }
  get range() { return Math.hypot(this.p[0] - this.aim[0], this.p[1] - this.aim[1], this.p[2] - this.aim[2]); }
  /** Metres of ground across the height of the picture. */
  get width() { return 2 * this.range * Math.tan(this.fov * Math.PI / 360); }
  get v(): Vec3 { return [-Math.sin(this.yaw) * Reaper.SPEED, 0, -Math.cos(this.yaw) * Reaper.SPEED]; }
  /** A shot chases the target it was fired at, or the crosshair if there was none. */
  private goal(s: Shot): Vec3 { return s.to ? s.to.centre : this.aim; }
  /** Seconds until a shot lands. */
  time(s: Shot) { const a = this.goal(s), d = Math.hypot(s.p[0] - a[0], s.p[1] - a[1], s.p[2] - a[2]); return d / Math.max(60, Math.hypot(...s.v)); }
  update(dt: number, c: Controls, things: Thing[]) {
    const { p, aim } = this; this.cool = Math.max(0, this.cool - dt);
    if (c.centering) this.zoom = clamp(this.zoom + (Math.abs(c.throttle - 0.5) < 0.04 ? 0 : c.throttle - 0.5) * dt * 1.1, 0, 1); else this.zoom += (clamp(c.throttle, 0, 1) - this.zoom) * Math.min(1, dt * 5);
    // Slew: stick deflection moves the crosshair a share of the picture per second, so it feels the same at any zoom
    const dx = aim[0] - p[0], dz = aim[2] - p[2], l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l, k = this.width * 0.62 * dt, moving = Math.abs(c.roll) + Math.abs(c.pitch) > 0.05, cu = (x: number) => x * (0.35 + 0.65 * Math.abs(x));
    if (moving) { this.lock = null; this.still = 0; aim[0] += (cu(c.pitch) * fx * 1.4 - cu(c.roll) * fz) * k; aim[2] += (cu(c.pitch) * fz * 1.4 + cu(c.roll) * fx) * k; aim[1] = this.w.ground(aim[0], aim[2]); }
    else if (this.lock && this.lock.out && !this.lock.falling) { this.lock = null; this.still = -0.5; }
    else if (!this.lock && (this.still += dt) > 0.2) { let best = Math.max(4, this.width * 0.06); for (const t of things) { if (t.out) continue; const q = t.centre, s = this.offAxis(q); if (s < best) { best = s; this.lock = t; } } }
    if (this.lock) { const q = this.lock.centre, e = Math.min(1, dt * 7); for (let i = 0; i < 3; i++) aim[i] += (q[i] - aim[i]) * e; if (e < 1 && Math.hypot(q[0] - aim[0], q[2] - aim[2]) < 3) { aim[0] = q[0]; aim[1] = q[1]; aim[2] = q[2]; } }
    if (this.jolt > 0.02) { this.jolt *= Math.exp(-dt * 4); this.hitT += dt; const q = this.width * 0.05 * this.jolt; aim[0] += Math.sin(this.hitT * 61) * q; aim[2] += Math.cos(this.hitT * 47) * q; this.bank += Math.sin(this.hitT * 23) * this.jolt * dt; }
    for (const i of [0, 2]) aim[i] = clamp(aim[i], -1000, 1000);
    const rx = p[0] - aim[0], rz = p[2] - aim[2], R = Math.hypot(rx, rz), out = clamp((R - Reaper.R) / 260, -1.2, 1.35), want = Math.atan2(-rx, -rz) + Math.PI + Math.PI / 2 + out, hd = this.yaw + Math.PI; let e = Math.atan2(Math.sin(want - hd), Math.cos(want - hd));
    const b = Math.abs(c.yaw) > 0.06 ? -c.yaw * 0.95 : clamp(e * 1.1, -0.72, 0.72); this.bank += clamp(b - this.bank, -0.55 * dt, 0.55 * dt); this.yaw += 9.81 * Math.tan(this.bank) / Reaper.SPEED * dt; const v = this.v; p[0] += v[0] * dt; p[2] += v[2] * dt; p[1] += (Math.max(this.w.ground(p[0], p[2]) + 420, this.w.ground(aim[0], aim[2]) + 520) - p[1]) * Math.min(1, dt * 0.2);
  }
  /** How far a point is from the line of sight. */
  private offAxis(q: Vec3) { const a = this.p, d = [0, 1, 2].map((i) => this.aim[i] - a[i]), L = Math.hypot(...d), n = d.map((x) => x / L), r = [0, 1, 2].map((i) => q[i] - a[i]), t = r[0] * n[0] + r[1] * n[1] + r[2] * n[2]; return Math.hypot(r[0] - n[0] * t, r[1] - n[1] * t, r[2] - n[2] * t); }
  /** Steer a shot at the laser spot for one step. */
  guide(s: Shot, dt: number) {
    s.t += dt; const aim = this.goal(s), d = [0, 1, 2].map((i) => aim[i] - s.p[i]), L = Math.hypot(...d) || 1;
    if (s.kind === 'agm') { const sp = Math.hypot(...s.v); if (s.t < 0.3) { s.v[1] -= 9.8 * dt; } else { const n = Math.min(400, sp + 420 * dt), turn = Math.min(1, dt * (2.5 + 6 * smooth(0.3, 1.2, s.t))); const u = [0, 1, 2].map((i) => s.v[i] / sp + (d[i] / L - s.v[i] / sp) * turn), U = Math.hypot(...u) || 1; for (let i = 0; i < 3; i++) s.v[i] = u[i] / U * n; } }
    else { s.v[1] -= 9.8 * dt; const h = Math.max(0.5, -d[1]), tg = Math.max(0.12, (s.v[1] + Math.sqrt(s.v[1] ** 2 + 19.6 * h)) / 9.8); const ax = (d[0] / tg - s.v[0]) * 1.6, az = (d[2] / tg - s.v[2]) * 1.6, A = Math.hypot(ax, az), q = Math.min(1, 45 / (A || 1)); s.v[0] += ax * q * dt; s.v[2] += az * q * dt; }
    for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt; s.mesh.position.set(...s.p); s.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(...s.v).normalize());
  }
}

/** Glowing stand-in used on engines, vehicles and people in the thermal picture. The real material waits in userData.cool. */
const HOT = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.6, fog: false });
export function heat(roots: THREE.Object3D[], on: boolean) { for (const r of roots) r.traverse((o) => { const m = o as THREE.Mesh, u = m.userData as { cool?: THREE.Material | THREE.Material[] }; if (!m.isMesh) return; if (on && m.material !== HOT) { u.cool = m.material; m.material = HOT; } else if (!on && u.cool) { if (m.material === HOT) m.material = u.cool; delete u.cool; } }); }
