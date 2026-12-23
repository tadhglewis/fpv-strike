import * as THREE from 'three';
import { Kit, type Box, type MatId } from './kit';
import { rng } from './noise';

export type VehicleKind = 'tank' | 'apc' | 'truck' | 'jammer' | 'howitzer' | 'fueltank' | 'ammo';
export interface VehicleModel { group: THREE.Group; turret: THREE.Group | null; boxes: Box[]; radius: number; height: number; wheels: number }
type Mats = Record<MatId, THREE.Material>;

function wheel(k: Kit, x: number, y: number, z: number, r: number, w: number) {
  k.cyl('rubber', r, w, x, y, z, 'x', 22); k.cyl('camo', r * 0.58, w * 1.04, x, y, z, 'x', 14); k.cyl('dark', r * 0.2, w * 1.12, x, y, z, 'x', 10);
  for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; k.box('rubber', w * 0.98, 0.05, 0.07, x, y + Math.cos(a) * r, z + Math.sin(a) * r, { rx: a }); }
}
function tank(mats: Mats, cage: boolean): VehicleModel {
  const k = new Kit(), t = new Kit();
  k.profile('camo', [[-3.35, 0.95], [-2.2, 1.36], [3.1, 1.36], [3.3, 1.1], [2.95, 0.46], [-2.75, 0.46]], 2.15);
  for (const s of [-1, 1]) {
    k.profile('dark', [[-3.05, 0.95], [-3.3, 0.72], [-2.95, 0.36], [-2.35, 0.02], [2.3, 0.02], [2.95, 0.38], [3.25, 0.75], [3.0, 1.0]], 0.56, s * 1.4, 0, 0, 0.03);
    for (let i = 0; i < 44; i++) { const z = -2.35 + i * 0.106; k.box('steel', 0.6, 0.05, 0.05, s * 1.4, 0.02, z); }
    for (let i = 0; i < 6; i++) { const z = -2.1 + i * 0.83; k.cyl('camo', 0.37, 0.12, s * 1.7, 0.41, z, 'x', 20); k.cyl('rubber', 0.375, 0.07, s * 1.68, 0.41, z, 'x', 20); k.cyl('dark', 0.11, 0.16, s * 1.72, 0.41, z, 'x', 10); }
    k.cyl('camo', 0.29, 0.14, s * 1.7, 0.68, -2.98, 'x', 14); k.cyl('steel', 0.31, 0.14, s * 1.7, 0.7, 2.98, 'x', 12);
    k.box('camo', 0.74, 0.05, 6.3, s * 1.42, 1.12, 0.05);
    for (let i = 0; i < 7; i++) k.box('rubber', 0.03, 0.42, 0.8, s * 1.79, 0.9, -2.55 + i * 0.86, { rz: s * 0.05 * (i % 3) });
    for (let i = 0; i < 4; i++) k.box('camo', 0.62, 0.24, 0.9, s * 1.42, 1.27, -0.6 + i * 1.02);
  }
  for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) k.box('camo', 0.29, 0.1, 0.33, -0.93 + i * 0.31, 1.33 - j * 0.133, -2.42 - j * 0.35, { rx: 0.365 });
  k.box('dark', 1.7, 0.05, 1.3, 0, 1.38, 2.3); for (let i = 0; i < 9; i++) k.box('steel', 1.6, 0.03, 0.05, 0, 1.42, 1.75 + i * 0.13); for (const s of [-1, 1]) k.cyl('rust', 0.21, 0.92, s * 0.55, 1.15, 3.5, 'x', 16);
  k.box('wood', 2.4, 0.18, 0.18, 0, 0.92, 3.36); for (const s of [-1, 1]) { k.box('dark', 0.24, 0.18, 0.14, s * 0.85, 1.28, -2.72); }
  // Turret
  const T = 0.66;
  t.plan('camo', [[-0.55, -1.35], [0.55, -1.35], [1.25, -0.75], [1.38, 0.2], [1.05, 1.15], [-1.05, 1.15], [-1.38, 0.2], [-1.25, -0.75]], T, 0, 0.04, 0, 0.1);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) t.box('camo', 0.34, 0.26, 0.16, s * (0.62 + i * 0.2), 0.22 + j * 0.28, -1.42 + i * 0.2, { ry: -s * 0.78, rx: 0.2 });
  t.box('camo', 2.2, 0.42, 0.6, 0, 0.36, 1.45); for (let i = 0; i < 6; i++) t.box('steel', 0.03, 0.4, 0.03, -1 + i * 0.4, 0.4, 1.78);
  t.cyl('camo', 0.37, 0.24, 0.5, T + 0.12, 0.25, 'y', 18); t.cyl('dark', 0.3, 0.06, 0.5, T + 0.27, 0.25, 'y', 16); t.cyl('camo', 0.3, 0.09, -0.5, T + 0.08, 0.15, 'y', 16); t.box('dark', 0.34, 0.3, 0.42, -0.62, T + 0.17, -0.6); t.box('glass', 0.24, 0.16, 0.02, -0.62, T + 0.2, -0.82);
  t.cyl('dark', 0.035, 1.1, 0.5, T + 0.46, -0.25, 'z', 8); t.box('dark', 0.12, 0.16, 0.5, 0.5, T + 0.44, 0.25);
  t.cyl('camo', 0.2, 0.7, 0, 0.36, -1.55, 'z', 16); t.cyl('camo', 0.085, 5.0, 0, 0.38, -4.1, 'z', 16); t.cyl('camo', 0.135, 0.62, 0, 0.38, -4.3, 'z', 16); t.cyl('dark', 0.098, 0.12, 0, 0.38, -6.6, 'z', 16);
  for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) { const g = new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8); g.rotateX(-1.05); t.geo('dark', g, s * (1.1 + i * 0.09), 0.5, -0.62 + i * 0.17, { ry: -s * 0.6 }); } t.cyl('dark', 0.008, 2.3, s * 0.85, T + 1.1, 1.05, 'y', 5); }
  t.cyl('camo', 0.13, 1.6, 0.2, 0.62, 1.82, 'x', 12);
  if (cage) { const y = T + 1.0; for (let i = 0; i < 15; i++) t.box('cage', 0.03, 0.03, 3.3, -1.4 + i * 0.2, y, 0.1); for (let i = 0; i < 17; i++) t.box('cage', 2.85, 0.03, 0.03, 0, y, -1.5 + i * 0.2); for (const [x, z] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.7], [1.4, 1.7]]) t.box('cage', 0.05, 1.0, 0.05, x * 0.93, T + 0.5, z * 0.88, { rx: z > 0 ? 0.2 : -0.2 }); }
  const g = k.build(mats), tu = t.build(mats); tu.position.y = 1.38; g.add(tu);
  const c = new Kit(); c.collider(3.5, 1.35, 6.6, 0, 0.7, 0, { solid: 'hull' }); c.collider(2.6, 0.85, 3.0, 0, 1.8, 0.1, { solid: 'turret' }); if (cage) c.collider(2.9, 0.08, 3.4, 0, 1.38 + T + 1.0, 0.1, { solid: 'cage' });
  return { group: g, turret: tu, boxes: c.boxes, radius: 3.8, height: 2.3, wheels: 0 };
}
function apc(mats: Mats): VehicleModel {
  const k = new Kit(), t = new Kit();
  k.profile('camo', [[-3.75, 1.05], [-3.2, 1.55], [-1.9, 1.98], [3.45, 1.98], [3.75, 1.5], [3.55, 0.75], [3.2, 0.58], [-3.0, 0.58]], 2.3);
  for (const s of [-1, 1]) { k.box('camo', 0.34, 0.5, 6.4, s * 1.28, 1.42, 0.15, { rz: s * 0.28 }); [-2.55, -1.2, 0.95, 2.35].forEach((z) => wheel(k, s * 1.25, 0.56, z, 0.56, 0.36)); for (let i = 0; i < 4; i++) k.box('dark', 0.03, 0.12, 0.2, s * 1.42, 1.52, -0.8 + i * 0.95); k.box('dark', 0.18, 0.14, 0.1, s * 0.85, 1.42, -3.5); k.box('steel', 0.07, 0.07, 2.4, s * 1.5, 1.25, 1.6); }
  k.box('camo', 1.7, 0.06, 0.55, 0, 1.44, -3.42, { rx: -0.75 }); k.cyl('camo', 0.3, 0.08, -0.55, 1.98, -1.6, 'y', 14); k.box('glass', 0.34, 0.1, 0.04, -0.55, 1.86, -2.22); k.box('glass', 0.34, 0.1, 0.04, 0.55, 1.86, -2.22); for (const s of [-1, 1]) k.box('camo', 0.8, 0.06, 1.3, s * 0.5, 2.02, 2); k.cyl('rust', 0.1, 1.7, 1.24, 1.86, 2.2, 'z', 10); k.box('canvas', 0.7, 0.35, 1.1, -0.9, 2.16, 0.9);
  t.plan('camo', [[-0.4, -0.75], [0.4, -0.75], [0.75, -0.2], [0.7, 0.6], [-0.7, 0.6], [-0.75, -0.2]], 0.48, 0, 0, 0, 0.06); t.cyl('camo', 0.08, 0.7, 0, 0.26, -1.05, 'z', 10); t.cyl('dark', 0.038, 2.3, 0, 0.26, -2.0, 'z', 10); t.cyl('dark', 0.055, 0.26, 0, 0.26, -3.05, 'z', 10); t.box('dark', 0.22, 0.24, 0.3, 0.42, 0.6, -0.3); t.cyl('camo', 0.09, 1.15, -0.5, 0.72, 0, 'z', 10); t.cyl('dark', 0.008, 2, 0.5, 1.4, 0.45, 'y', 5);
  const g = k.build(mats), tu = t.build(mats); tu.position.set(0, 1.98, -0.35); g.add(tu); const c = new Kit(); c.collider(2.95, 1.5, 7.4, 0, 1.25, 0, { solid: 'hull' }); c.collider(1.5, 0.6, 1.5, 0, 2.28, -0.35, { solid: 'turret' });
  return { group: g, turret: tu, boxes: c.boxes, radius: 4, height: 2.6, wheels: 8 };
}
function chassis(k: Kit) {
  for (const s of [-1, 1]) { k.box('dark', 0.12, 0.24, 6.9, s * 0.42, 0.85, 0.1); [-2.35, 1.25, 2.6].forEach((z) => wheel(k, s * 0.98, 0.54, z, 0.54, 0.34)); k.box('dark', 0.45, 0.45, 0.95, s * 0.9, 0.85, -0.5); k.box('camo', 0.5, 0.05, 1.35, s * 1.02, 1.2, -2.35); }
  k.cyl('dark', 0.07, 2, 0, 0.54, -2.35, 'x', 8); k.cyl('dark', 0.07, 2, 0, 0.54, 1.25, 'x', 8); k.cyl('dark', 0.07, 2, 0, 0.54, 2.6, 'x', 8);
  k.profile('camo', [[-3.5, 0.85], [-3.55, 1.5], [-3.38, 1.72], [-3.18, 2.62], [-1.75, 2.66], [-1.7, 0.85]], 2.3, 0, 0, 0, 0.05);
  k.box('glass', 1.95, 0.72, 0.04, 0, 2.13, -3.33, { rx: -0.21 }); for (const s of [-1, 1]) { k.box('glass', 0.03, 0.62, 0.85, s * 1.16, 2.12, -2.6); k.box('dark', 0.05, 0.34, 0.2, s * 1.42, 2.1, -3.25); k.cyl('white', 0.12, 0.06, s * 0.85, 1.2, -3.58, 'z', 14); k.box('dark', 0.03, 0.05, 0.16, s * 1.18, 1.6, -2.1); }
  k.box('dark', 1.2, 0.4, 0.05, 0, 1.3, -3.57); k.box('camo', 2.35, 0.24, 0.2, 0, 0.78, -3.62); k.box('dark', 0.02, 1.2, 0.02, 0, 2.1, -3.36);
}
function truck(mats: Mats, load: 'canvas' | 'fuel' | 'jam'): VehicleModel {
  const k = new Kit(); chassis(k); const c = new Kit(); c.collider(2.4, 1.9, 1.95, 0, 1.75, -2.6, { solid: 'cab' });
  let tu: THREE.Group | null = null;
  if (load === 'canvas') {
    k.box('camo', 2.4, 0.1, 4.7, 0, 1.12, 1.15); for (const s of [-1, 1]) { k.box('camo', 0.05, 0.62, 4.7, s * 1.18, 1.45, 1.15); for (let i = 0; i < 6; i++) k.box('dark', 0.04, 0.62, 0.06, s * 1.215, 1.45, -1 + i * 0.86); } k.box('camo', 2.4, 0.62, 0.05, 0, 1.45, 3.5);
    const sh: THREE.Vector2[] = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, x = Math.cos(a), y = Math.sin(a); sh.push(new THREE.Vector2(Math.sign(x) * Math.abs(x) ** 0.45 * 1.2, 1.7 + Math.abs(y) ** 0.6 * 1.25)); }
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(sh), { depth: 4.65, bevelEnabled: false, steps: 12 }), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.75) { const f = 1 - 0.022 * (1 + Math.cos(p.getZ(i) / 4.65 * 6.283 * 5)); p.setX(i, p.getX(i) * f); p.setY(i, 1.7 + (p.getY(i) - 1.7) * f); } g.computeVertexNormals(); k.geo('canvas', g, 0, 0, -1.17);
    c.collider(2.4, 1.95, 4.7, 0, 1.98, 1.15, { solid: 'bed' });
  } else if (load === 'fuel') {
    const g = new THREE.CapsuleGeometry(0.95, 3, 8, 24); g.rotateX(Math.PI / 2); g.scale(1.15, 0.85, 1); k.geo('camo', g, 0, 1.95, 1.1); for (const z of [-0.4, 1.1, 2.6]) k.box('dark', 2.3, 0.5, 0.12, 0, 1.25, z); for (const z of [0.2, 2]) k.cyl('dark', 0.28, 0.12, 0, 2.82, z, 'y', 16); k.box('steel', 0.5, 0.04, 3.6, 0, 2.78, 1.1); c.collider(2.2, 1.65, 4.7, 0, 1.95, 1.1, { solid: 'bed' });
  } else {
    k.box('camo', 2.4, 1.9, 4.5, 0, 2.05, 1.2); for (const s of [-1, 1]) { k.box('dark', 0.04, 0.5, 0.9, s * 1.21, 2.4, 0.3); k.box('camo', 0.06, 1.5, 0.8, s * 1.22, 2, 2.4); k.box('steel', 0.25, 0.7, 0.7, s * 1.3, 2, 1.3); } k.cyl('steel', 0.1, 3.2, 0, 4.5, 2.2, 'y', 10);
    const t = new Kit(); t.box('steel', 0.2, 0.2, 1.4, 0, 0, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571; t.box('white', 1.1, 1.5, 0.12, Math.sin(a) * 0.75, 0.2, Math.cos(a) * 0.75, { ry: a }); for (let j = 0; j < 3; j++) t.box('dark', 0.9, 0.05, 0.14, Math.sin(a) * 0.76, -0.2 + j * 0.4, Math.cos(a) * 0.76, { ry: a }); } for (let i = 0; i < 4; i++) t.cyl('dark', 0.015, 2.4, Math.sin(i * 1.571 + 0.78) * 0.7, 1.6, Math.cos(i * 1.571 + 0.78) * 0.7, 'y', 6);
    tu = t.build(mats); tu.position.set(0, 6, 2.2); c.collider(2.4, 1.9, 4.5, 0, 2.05, 1.2, { solid: 'shelter' }); c.collider(1.7, 1.6, 1.7, 0, 6.2, 2.2, { solid: 'antenna' });
  }
  const g = k.build(mats); if (tu) g.add(tu); return { group: g, turret: tu, boxes: c.boxes, radius: 4.2, height: load === 'jam' ? 3.2 : 2.9, wheels: 6 };
}
function howitzer(mats: Mats): VehicleModel {
  const k = new Kit(), c = new Kit(); for (const s of [-1, 1]) { wheel(k, s * 1.0, 0.55, 0, 0.55, 0.26); k.box('camo', 0.16, 0.2, 3.9, s * 0.85, 0.42, 2.0, { ry: s * 0.24 }); k.box('steel', 0.4, 0.5, 0.08, s * 1.3, 0.2, 3.9); k.box('camo', 0.85, 1.15, 0.05, s * 0.62, 1.15, -0.35, { rx: 0.12, ry: -s * 0.12 }); }
  k.cyl('dark', 0.08, 1.9, 0, 0.55, 0, 'x', 10); k.box('camo', 0.5, 0.5, 0.9, 0, 0.9, 0.1); const e = 0.32, cy = (m: MatId, r: number, l: number, d: number, dy = 0) => { const g = new THREE.CylinderGeometry(r, r, l, 16); g.rotateX(-Math.PI / 2 + e); k.geo(m, g, 0, 1.2 + dy + Math.sin(e) * d, -Math.cos(e) * d); };
  cy('camo', 0.1, 4.6, 2.1); cy('camo', 0.13, 1.8, 0.7); cy('camo', 0.09, 2.2, 0.8, 0.24); cy('camo', 0.09, 2.2, 0.8, -0.22); cy('dark', 0.16, 0.55, 4.55); k.box('dark', 0.42, 0.42, 0.55, 0, 0.98, 0.75, { rx: -e });
  c.collider(2.4, 1.5, 1.4, 0, 0.8, 0, { solid: 'hull' }); return { group: k.build(mats), turret: null, boxes: c.boxes, radius: 2.8, height: 1.7, wheels: 0 };
}
function fuelTank(mats: Mats, R: number, H: number): VehicleModel {
  const k = new Kit(), c = new Kit(); k.cyl('white', R, H, 0, H / 2, 0, 'y', 48); k.cyl('concrete', R + 0.5, 0.5, 0, 0.1, 0, 'y', 48); const g = new THREE.ConeGeometry(R, 0.9, 48); k.geo('white', g, 0, H + 0.45, 0);
  for (let i = 1; i < 6; i++) { const q = new THREE.TorusGeometry(R + 0.02, 0.04, 5, 48); q.rotateX(Math.PI / 2); k.geo('white', q, 0, H * i / 6, 0); } const rail = new THREE.TorusGeometry(R - 0.1, 0.025, 5, 48); rail.rotateX(Math.PI / 2); k.geo('steel', rail, 0, H + 1, 0); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; k.box('steel', 0.04, 1, 0.04, Math.cos(a) * (R - 0.1), H + 0.5, Math.sin(a) * (R - 0.1)); }
  for (let i = 0; i < 44; i++) { const a = i / 44 * 3.4; k.box('steel', 0.9, 0.05, 0.3, Math.cos(a) * (R + 0.5), 0.3 + i / 44 * H, Math.sin(a) * (R + 0.5), { ry: -a }); } k.cyl('rust', 0.16, 5, R + 2.4, 0.6, 0, 'x', 12); k.cyl('rust', 0.3, 0.3, R + 1.2, 0.6, 0, 'x', 12);
  for (let i = 0; i < 4; i++) c.collider(R * 2, H + 0.6, R * 0.83, 0, H / 2 + 0.3, 0, { ry: i * Math.PI / 4, solid: 'tank' }); return { group: k.build(mats), turret: null, boxes: c.boxes, radius: R, height: H, wheels: 0 };
}
function ammo(mats: Mats): VehicleModel {
  const k = new Kit(), c = new Kit(), r = rng(9); for (let x = 0; x < 4; x++) for (let z = 0; z < 2; z++) for (let y = 0; y < 2 + ((x + z) % 2); y++) { const px = -1.9 + x * 1.27, pz = -0.55 + z * 1.1, o = { ry: (r() - 0.5) * 0.08 }; k.box('canvas', 1.2, 0.36, 0.7, px, 0.2 + y * 0.38, pz, o); for (const s of [-0.42, 0.42]) k.box('wood', 0.07, 0.38, 0.74, px + s, 0.2 + y * 0.38, pz, o); }
  for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(0.076, 0.076, 0.55, 12); g.rotateX(1.571); k.geo('paint', g, 1.9 + (i % 3) * 0.17, 0.09 + Math.floor(i / 3) * 0.15, 1.7); } c.collider(5.1, 1.2, 1.9, 0, 0.55, 0, { solid: 'ammo' }); return { group: k.build(mats), turret: null, boxes: c.boxes, radius: 2.7, height: 1.3, wheels: 0 };
}

export function makeVehicle(kind: VehicleKind, mats: Mats, variant = 0): VehicleModel {
  switch (kind) {
    case 'tank': return tank(mats, variant % 2 === 1); case 'apc': return apc(mats); case 'truck': return truck(mats, variant % 2 ? 'fuel' : 'canvas');
    case 'jammer': return truck(mats, 'jam'); case 'howitzer': return howitzer(mats); case 'fueltank': return fuelTank(mats, 8, 11); case 'ammo': return ammo(mats);
  }
}
