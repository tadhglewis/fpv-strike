import * as THREE from 'three';
import { Kit, type MatId } from './kit';
import type { VehicleModel } from './vehicles';

type Mats = Record<MatId, THREE.Material>;
/** Fuselage stations, nose to tail: z, centre height, half width, half height, squareness (2 is round). */
const HULL: [number, number, number, number, number][] = [
  [-7.0, 1.62, 0.05, 0.05, 2], [-6.92, 1.62, 0.42, 0.4, 2], [-6.6, 1.68, 0.8, 0.74, 2.1], [-6.1, 1.78, 1.05, 1.0, 2.3], [-5.3, 1.88, 1.2, 1.18, 2.6], [-4.3, 1.92, 1.25, 1.24, 2.9], [1.6, 1.92, 1.25, 1.24, 2.9],
  [2.8, 2.05, 1.17, 1.1, 2.6], [4.2, 2.36, 0.82, 0.76, 2.2], [5.2, 2.52, 0.5, 0.52, 2], [8.5, 2.68, 0.36, 0.38, 2], [11.3, 2.84, 0.24, 0.27, 2], [11.6, 2.86, 0.03, 0.05, 2]];
type Loft = typeof HULL;
function station(H: Loft, z: number) { let i = 0; while (i < H.length - 2 && z > H[i + 1][0]) i++; const a = H[i], b = H[i + 1], t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0]))); return a.map((v, j) => v + (b[j] - v) * t); }
/** Skin between two stations and two angles (0 is the right side, 90 the top). Glass uses the same curve, slightly proud of the metal. */
export function skin(z0: number, z1: number, a0: number, a1: number, proud: number, nz: number, na: number, stations?: number[], H: Loft = HULL) {
  const pos: number[] = [], ix: number[] = [], zs = stations ?? Array.from({ length: nz + 1 }, (_, i) => z0 + (z1 - z0) * i / nz), pw = (v: number, n: number) => Math.sign(v) * Math.abs(v) ** (2 / n);
  for (const z of zs) { const [, y, w, h, n] = station(H, z); for (let j = 0; j <= na; j++) { const a = (a0 + (a1 - a0) * j / na) * Math.PI / 180; pos.push((w + proud) * pw(Math.cos(a), n), y + (h + proud) * pw(Math.sin(a), n), z); } }
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < na; j++) { const o = i * (na + 1) + j; ix.push(o, o + 1, o + na + 1, o + 1, o + na + 2, o + na + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
function blade(R: number, root: number, chord: number, droop: number) {
  const pos: number[] = [], ix: number[] = [], N = 12; for (let i = 0; i <= N; i++) { const t = i / N, x = root + (R - root) * t, y = -droop * t * t, c = t < 0.08 ? chord * 0.4 : chord; for (const [u, v] of [[-0.35, 0], [0, 0.055], [0.65, 0], [0, -0.03]]) pos.push(x, y + v * c * 1.6 - u * c * 0.12, u * c); }
  for (let i = 0; i < N; i++) for (let j = 0; j < 4; j++) { const o = i * 4, a = o + j, b = o + (j + 1) % 4; ix.push(a, a + 4, b, b, a + 4, b + 4); } const e = N * 4; ix.push(e, e + 1, e + 2, e, e + 2, e + 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

/** Medium transport helicopter in the class of the Mi-8. The nose points along -z. */
export function helicopter(mats: Mats): VehicleModel {
  const k = new Kit(0.02), r = new Kit(0.01), t = new Kit(0.008);
  k.geo('camo', skin(-7, 11.6, -90, 270, 0, 0, 40, [-7, -6.92, -6.8, -6.6, -6.35, -6.1, -5.7, -5.3, -4.8, -4.3, -2.3, -0.3, 1.6, 2.2, 2.8, 3.5, 4.2, 4.7, 5.2, 6.8, 8.5, 9.9, 11.3, 11.6]));
  // Cockpit glazing in separate panes, chin windows and the round cabin windows
  for (const s of [0, 1]) { const m = (a: number) => s ? 180 - a : a, P = (z0: number, z1: number, a: number, b: number) => k.geo('glass', skin(z0, z1, s ? m(b) : a, s ? m(a) : b, 0.012, 6, 8)); P(-6.72, -5.62, 52, 87); P(-6.62, -5.62, 14, 48); P(-5.54, -4.78, 10, 46); P(-6.8, -6.2, -42, -8); }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) { const z = -3.55 + i * 0.98; if (s < 0 && i === 0) continue; k.cyl('dark', 0.27, 0.05, s * 1.235, 2.2, z, 'x', 20); k.cyl('glass', 0.215, 0.07, s * 1.24, 2.2, z, 'x', 20); }
    // Engines, intakes and exhausts above the cabin
    k.cyl('camo', 0.4, 2.7, s * 0.47, 3.5, -2.3, 'z', 20, 0.43); k.cyl('steel', 0.33, 0.2, s * 0.47, 3.5, -3.7, 'z', 20, 0.4); k.cyl('dark', 0.29, 0.26, s * 0.47, 3.5, -3.72, 'z', 18); k.geo('rust', new THREE.CylinderGeometry(0.24, 0.27, 0.75, 16, 1, true).rotateZ(s * -1.15), s * 0.98, 3.52, -0.75); k.geo('dark', new THREE.CircleGeometry(0.22, 16).rotateY(s * Math.PI / 2), s * 1.24, 3.62, -0.75);
    // External tanks, outriggers and main wheels
    k.cyl('camo', 0.4, 2.7, s * 1.62, 1.18, -0.4, 'z', 20); k.geo('camo', new THREE.SphereGeometry(0.4, 18, 10).scale(1, 1, 1.25), s * 1.62, 1.18, -1.75); k.geo('camo', new THREE.SphereGeometry(0.4, 18, 10).scale(1, 1, 1.25), s * 1.62, 1.18, 0.95); for (const z of [-1.2, 0.4]) k.box('dark', 0.03, 0.83, 0.07, s * 1.62, 1.18, z);
    k.cyl('steel', 0.055, 1.35, s * 1.62, 0.78, 1.55, 'x', 10); k.cyl('steel', 0.06, 1.35, s * 2.15, 1.1, 1.5, 'y', 10); k.cyl('rubber', 0.43, 0.28, s * 2.24, 0.43, 1.55, 'x', 26); k.cyl('steel', 0.2, 0.3, s * 2.24, 0.43, 1.55, 'x', 16); k.cyl('rubber', 0.3, 0.17, s * 0.17, 0.3, -4.7, 'x', 22);
    // Stub wings with rocket pods, steps, clamshell door seams
    k.box('camo', 1.5, 0.09, 0.75, s * 1.95, 1.95, 0.15, { rz: s * -0.1 }); for (const x of [2.1, 2.62]) { k.box('dark', 0.06, 0.3, 0.6, s * x, 1.72, 0.15); k.cyl('olive', 0.2, 1.5, s * x, 1.45, 0.1, 'z', 18); k.cyl('dark', 0.175, 0.03, s * x, 1.45, -0.66, 'z', 18); }
    k.box('camo', 1.6, 0.06, 0.55, s * 0.95, 2.86, 9.9); k.box('white', 0.05, 0.08, 0.14, s * 1.28, 1.7, -4.6);
  }
  k.box('dark', 0.015, 1.72, 1.02, -1.252, 1.95, -3.55); k.box('camo', 0.05, 1.62, 0.92, -1.25, 1.95, -3.55); k.cyl('dark', 0.21, 0.05, -1.27, 2.3, -3.55, 'x', 18); k.cyl('glass', 0.17, 0.07, -1.27, 2.3, -3.55, 'x', 18); k.box('steel', 0.04, 0.04, 6, -1.27, 2.86, -1.2);
  // Gearbox fairing, mast, boom fin, tail skid and aerials
  k.geo('camo', new THREE.SphereGeometry(1, 24, 14).scale(0.72, 0.52, 2.2), 0, 3.42, 0.3); k.cyl('steel', 0.13, 0.85, 0, 4.05, -0.8, 'y', 14); k.cyl('steel', 0.06, 1.1, 0, 0.85, -4.7, 'y', 10);
  k.profile('camo', [[10.6, 2.7], [11.9, 4.72], [12.6, 4.78], [11.95, 2.95], [11.5, 2.62]], 0.2, 0, 0, 0, 0.04); k.cyl('steel', 0.035, 1.5, 0, 2.05, 10.9, 'y', 8); k.cyl('dark', 0.012, 4.2, 0, 3.25, 7.2, 'z', 6); k.box('dark', 0.5, 0.03, 0.9, 0, 0.67, -2.2); k.cyl('dark', 0.05, 0.9, 0.55, 1.2, -7.2, 'z', 8); k.geo('dark', new THREE.SphereGeometry(0.17, 14, 10), 0, 0.72, -5.4);
  // Main rotor: five drooping blades on a hinged hub
  r.cyl('steel', 0.3, 0.22, 0, 0, 0, 'y', 18); r.cyl('dark', 0.16, 0.34, 0, 0.08, 0, 'y', 14); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; r.box('steel', 1.1, 0.12, 0.16, Math.cos(a) * 0.65, 0, -Math.sin(a) * 0.65, { ry: a }); r.geo('dark', blade(10.6, 1.1, 0.52, 0.35), 0, 0, 0, { ry: a }); }
  t.cyl('steel', 0.13, 0.34, 0, 0, 0, 'x', 12); for (let i = 0; i < 3; i++) t.box('dark', 0.03, 1.75, 0.27, 0.12, Math.cos(i * 2.0944) * 1.05, Math.sin(i * 2.0944) * 1.05, { rx: i * 2.0944 });
  const group = k.build(mats), turret = r.build(mats), tail = t.build(mats); turret.position.set(0, 4.5, -0.8); tail.position.set(0.32, 4.5, 12.15); group.add(turret, tail);
  const c = new Kit(); c.collider(2.6, 2.6, 9.6, 0, 1.95, -2.1, { solid: 'hull' }); c.collider(1.7, 1, 4.4, 0, 3.6, -1.2, { solid: 'engine' }); c.collider(0.9, 0.9, 7, 0, 2.6, 6, { solid: 'boom' }); c.collider(0.5, 2.4, 1.6, 0, 3.9, 11.9, { solid: 'tail' });
  return { group, turret, tail, boxes: c.boxes, radius: 7, height: 4.4, wheels: 3 };
}
