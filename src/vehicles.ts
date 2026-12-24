import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { decimate } from './decimate';
import { Kit, weather, type Box, type MatId } from './kit';
import { rng } from './noise';

import { helicopter } from './helicopter';
export type VehicleKind = 'tank' | 'apc' | 'truck' | 'jammer' | 'howitzer' | 'fueltank' | 'ammo' | 'heli';
export interface VehicleModel { group: THREE.Group; turret: THREE.Group | null; /** Tail rotor */ tail?: THREE.Group; boxes: Box[]; radius: number; height: number; wheels: number }
type Mats = Record<MatId, THREE.Material>;

// Artist-made and scanned models, prepared by tools/prepare-vehicles.py. Credits in public/vehicles/CREDITS.md
type ScanId = 't10m' | 'mtlb' | 'ural' | 'zis2';
const scans = new Map<ScanId, Map<string, THREE.Object3D>>(); let loading: Promise<void> | null = null;
/** Burnt-out finish for each scanned material. Kept beside the meshes because cloning turns userData into plain JSON. */
export const charredOf = new Map<THREE.Material, THREE.Material>();
/** Fetch the vehicle models once. If a file is missing the code-built vehicle stands in for it. */
export function loadVehicles(): Promise<void> {
  return loading ??= Promise.all([loadItems(), ...(['t10m', 'mtlb', 'ural', 'zis2'] as const).map(async (id) => {
    try {
      const g = await new GLTFLoader().loadAsync(`/vehicles/${id}.glb`), parts = new Map<string, THREE.Object3D>(), made = new Map<THREE.Material, [THREE.Material, THREE.Material]>();
      const finish = (src: THREE.MeshStandardMaterial) => {
        const mk = (kind: 'dusty' | 'charred') => { const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, color: src.color, roughness: src.roughnessMap ? 1 : Math.max(0.62, src.roughness), roughnessMap: src.roughnessMap, metalness: src.map ? 0.12 : src.metalness, side: kind === 'charred' ? THREE.DoubleSide : src.side, alphaTest: src.transparent ? 0.4 : src.alphaTest }); if (src.normalScale) m.normalScale.copy(src.normalScale); if (m.map) m.map.anisotropy = 8; if (id === 'mtlb' && src.map) m.color.multiplyScalar(2.1); else if (id === 'ural') m.color.multiplyScalar(1.3); return weather(m, kind); };
        return [mk('dusty'), mk('charred')] as [THREE.Material, THREE.Material];
      };
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const src = m.material as THREE.MeshStandardMaterial; let f = made.get(src); if (!f) made.set(src, f = finish(src)); m.material = f[0]; charredOf.set(f[0], f[1]); m.castShadow = m.receiveShadow = true; });
      for (const o of [...g.scene.children]) parts.set(o.name.replace(/[_.].*$/, ''), o);
      scans.set(id, parts);
    } catch (e) { console.warn(`Vehicle model ${id} did not load, using the simple one`, e); }
  })]).then(() => undefined);
}
// Photo-scanned supplies stacked around and on the vehicles
type Item = 'wooden_military_crate' | 'old_military_crate' | 'ammo_box' | 'portable_generator' | 'metal_jerrycan_green';
const items = new Map<Item, { g: THREE.BufferGeometry; m: THREE.Material }>();
async function loadItems() {
  const budget: Record<Item, number> = { wooden_military_crate: 1900, old_military_crate: 700, ammo_box: 500, portable_generator: 2600, metal_jerrycan_green: 500 };
  await Promise.all((Object.keys(budget) as Item[]).map(async (id) => { try {
    const s = (await new GLTFLoader().loadAsync(`/assets/models/${id}/${id}.gltf`)).scene, gs: THREE.BufferGeometry[] = []; let mat: THREE.MeshStandardMaterial | null = null; s.updateMatrixWorld(true);
    s.traverse((o) => { const m = o as THREE.Mesh, src = m.material as THREE.MeshStandardMaterial; if (!m.isMesh || /glass/i.test(src.name)) return; mat ??= src; const d = decimate(m.geometry, budget[id]).clone(), g = d.index ? d.toNonIndexed() : d; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); g.applyMatrix4(m.matrixWorld); gs.push(g); });
    const base = (mat! as THREE.MeshStandardMaterial).clone(); if (id === 'wooden_military_crate') { base.onBeforeCompile = (q) => { q.fragmentShader = q.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(.5,.35,.15))*vec3(1.30,1.36,.72), .88); // the scan is painted red; army stores are olive'); }; base.customProgramCacheKey = () => 'olive-crate'; }
    const burnt = weather(base.clone(), 'charred'); charredOf.set(base, burnt); items.set(id, { g: mergeGeometries(gs)!, m: base }); } catch (e) { console.warn(`${id} did not load`, e); } }));
}
type Place = [number, number, number, number?, number?];
/** Many copies of one scan as a single mesh: x, y, z, turn about y, tilt about x */
function stack(id: Item, at: Place[]): THREE.Mesh | null {
  const it = items.get(id); if (!it) return null; const M = new THREE.Matrix4(), g = mergeGeometries(at.map(([x, y, z, ry = 0, rx = 0]) => it.g.clone().applyMatrix4(M.makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z))))!, m = new THREE.Mesh(g, it.m); m.castShadow = m.receiveShadow = true; return m;
}
const attach = (g: THREE.Object3D, ...m: (THREE.Object3D | null)[]) => { for (const o of m) if (o) g.add(o); };
/** Copies share geometry and materials with the original, so each extra vehicle is cheap. */
const part = (id: ScanId, name: string) => { const o = scans.get(id)?.get(name); if (!o) return null; const g = new THREE.Group(); g.position.copy(o.position); const c = o.clone(true); c.position.set(0, 0, 0); g.add(c); return g; };

function wheel(k: Kit, x: number, y: number, z: number, r: number, w: number) {
  k.cyl('rubber', r, w, x, y, z, 'x', 22); k.cyl('dark', r * 0.62, w * 1.02, x, y, z, 'x', 24); const o = Math.sign(x) || 1, face = x + o * w * 0.5; { const g = new THREE.TorusGeometry(r * 0.58, r * 0.045, 6, 26); g.rotateY(Math.PI / 2); k.geo('camo', g, face, y, z); } k.cyl('camo', r * 0.47, w * 0.12, face - o * w * 0.03, y, z, 'x', 24); k.cyl('dark', r * 0.27, w * 0.2, face, y, z, 'x', 18); k.cyl('camo', r * 0.15, w * 0.34, face, y, z, 'x', 14);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; k.cyl('steel', r * 0.035, w * 0.1, face + o * w * 0.05, y + Math.cos(a) * r * 0.37, z + Math.sin(a) * r * 0.37, 'x', 6); }
  for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; k.box('rubber', w * 0.98, 0.05, 0.07, x, y + Math.cos(a) * r, z + Math.sin(a) * r, { rx: a }); }
}
/** Anti-drone cage over a turret roof at height y */
function roofCage(t: Kit, y: number) {
  for (let i = 0; i < 15; i++) t.box('cage', 0.03, 0.03, 3.3, -1.4 + i * 0.2, y, 0.1); for (let i = 0; i < 17; i++) t.box('cage', 2.85, 0.03, 0.03, 0, y, -1.5 + i * 0.2); for (const [x, z] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.7], [1.4, 1.7]]) t.box('cage', 0.05, 1.1, 0.05, x * 0.94, y - 0.55, z);
}
function scannedTank(mats: Mats, cage: boolean): VehicleModel | null {
  const g = part('t10m', 'hull'), tu = part('t10m', 'turret'); if (!g || !tu) return null; const group = new THREE.Group(); group.add(g, tu);
  if (cage) { const t = new Kit(); roofCage(t, 1.75); tu.add(t.build(mats)); }
  const c = new Kit(); c.collider(3.6, 1.45, 7.1, 0, 0.98, 0, { solid: 'hull' }); c.collider(2.7, 0.85, 3.0, 0, 2.15, -0.45, { solid: 'turret' }); if (cage) c.collider(2.9, 0.08, 3.4, 0, 3.47, -0.52, { solid: 'cage' });
  return { group, turret: tu, boxes: c.boxes, radius: 3.9, height: 2.6, wheels: 0 };
}
function scannedApc(): VehicleModel | null {
  const g = part('mtlb', 'hull'); if (!g) return null; const group = new THREE.Group(); group.add(g); const c = new Kit(); c.collider(2.85, 1.2, 6.4, 0, 0.95, 0, { solid: 'hull' });
  return { group, turret: null, boxes: c.boxes, radius: 3.6, height: 1.9, wheels: 0 };
}
function scannedGun(): VehicleModel | null {
  const g = part('zis2', 'hull'); if (!g) return null; const group = new THREE.Group(); group.add(g); const c = new Kit(); c.collider(2.0, 1.3, 1.5, 0, 0.7, 0, { solid: 'hull' });
  return { group, turret: null, boxes: c.boxes, radius: 2.8, height: 1.4, wheels: 0 };
}
/** What a truck carries when it is not the canvas bed: a fuel tank or the jammer's shelter and mast. Returns the part that turns. */
function cargo(k: Kit, c: Kit, mats: Mats, load: 'fuel' | 'jam'): THREE.Group | null {
  if (load === 'fuel') {
    const g = new THREE.CapsuleGeometry(0.95, 2.05, 10, 32); g.rotateX(Math.PI / 2); g.scale(1.22, 0.8, 1); k.geo('drab', g, 0, 2.0, 1.78); k.box('dark', 2.3, 0.1, 3.7, 0, 1.2, 1.8); for (const z of [0.6, 1.8, 3.0]) { k.box('dark', 2.2, 0.42, 0.12, 0, 1.42, z); const q = new THREE.TorusGeometry(0.955, 0.022, 6, 40); q.scale(1.22, 0.8, 1); k.geo('steel', q, 0, 2.0, z); }
    for (const z of [1.1, 2.5]) { k.cyl('drab', 0.27, 0.12, 0, 2.8, z, 'y', 24); k.cyl('steel', 0.29, 0.03, 0, 2.87, z, 'y', 24); } k.box('steel', 0.55, 0.03, 2.9, 0, 2.76, 1.8); for (const s of [-1, 1]) { k.box('drab', 0.34, 0.4, 1.5, s * 1.02, 1.42, 1.9); k.cyl('rubber', 0.05, 2.9, s * 1.14, 1.75, 1.8, 'z', 12); } k.box('drab', 1.9, 0.62, 0.5, 0, 1.42, 3.5); for (const s of [-1, 1]) { k.box('dark', 0.86, 0.5, 0.02, s * 0.46, 1.42, 3.76); k.box('steel', 0.1, 0.025, 0.03, s * 0.12, 1.42, 3.775); k.box('steel', 0.03, 0.9, 0.03, s * 0.3, 3.0, 0.5 + 0.02 * s); for (const z of [0.5, 1.6, 2.7]) k.cyl('steel', 0.014, 0.28, s * 0.42, 2.92, z, 'y', 6); k.cyl('steel', 0.014, 2.3, s * 0.42, 3.06, 1.6, 'z', 6); k.box('drab', 0.02, 0.05, 3.3, s * 1.165, 2.0, 1.78); for (let i = 0; i < 5; i++) k.box('dark', 0.05, 0.05, 0.05, s * 1.17, 1.62, 0.5 + i * 0.62); }
    { const reel = new THREE.TorusGeometry(0.21, 0.045, 8, 24); for (const q of [-0.09, 0, 0.09]) k.geo('rubber', reel.clone().rotateY(1.571), 1.02 + q, 1.5, 3.12); k.cyl('steel', 0.27, 0.02, 0.88, 1.5, 3.12, 'x', 24); k.cyl('steel', 0.27, 0.02, 1.17, 1.5, 3.12, 'x', 24); } k.cyl('steel', 0.07, 0.35, 0, 1.12, 3.8, 'z', 16); k.cyl('rust', 0.09, 0.05, 0, 1.12, 3.98, 'z', 16); k.box('white', 0.42, 0.3, 0.012, -0.62, 2.05, 3.62, { rx: -0.35 }); k.box('rust', 0.38, 0.12, 0.016, -0.62, 2.11, 3.61, { rx: -0.35 });
    for (const x of [-0.2, 0.2]) k.cyl('steel', 0.018, 1.6, x, 2.0, 3.84, 'y', 8); for (let i = 0; i < 6; i++) k.cyl('steel', 0.014, 0.4, 0, 1.35 + i * 0.26, 3.84, 'x', 8);
    c.collider(2.3, 1.6, 3.8, 0, 2.0, 1.8, { solid: 'bed' }); return null;
  }
  k.box('drab', 2.45, 1.75, 3.7, 0, 2.12, 1.85); k.box('dark', 2.3, 0.12, 3.7, 0, 1.19, 1.85); for (const s of [-1, 1]) { k.box('dark', 0.03, 0.42, 0.8, s * 1.235, 2.45, 0.9); k.box('drab', 0.05, 1.45, 0.75, s * 1.24, 2.05, 2.7); k.box('steel', 0.2, 0.6, 0.65, s * 1.3, 2.05, 1.8); k.box('steel', 0.03, 0.06, 0.12, s * 1.28, 2.0, 2.45); for (let i = 0; i < 5; i++) k.box('drab', 0.02, 1.6, 0.05, s * 1.235, 2.12, 0.2 + i * 0.82); }
  // Pressed ribs, corner frame, rear doors, roof plant and the mast's guy wires
  for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) k.box('drab', 0.025, 0.045, 3.6, s * 1.228, 1.38 + i * 0.19, 1.85); for (const z of [0.02, 3.68]) k.box('drab', 0.07, 1.8, 0.07, s * 1.215, 2.12, z); k.box('drab', 0.07, 0.07, 3.72, s * 1.215, 3.0, 1.85); k.box('drab', 1.1, 1.56, 0.04, s * 0.58, 2.1, 3.72); k.cyl('steel', 0.016, 1.6, s * 0.12, 2.1, 3.77, 'y', 8); k.box('steel', 0.14, 0.03, 0.04, s * 0.2, 1.95, 3.775); for (const y of [1.5, 2.1, 2.7]) k.box('steel', 0.05, 0.12, 0.05, s * 1.12, y, 3.75); k.box('dark', 0.34, 0.24, 0.02, s * 0.58, 2.6, 3.745); }
  for (let i = 0; i < 4; i++) k.box('dark', 0.03, 0.03, 0.62, 1.4, 1.84 + i * 0.13, 1.8); k.box('drab', 0.95, 0.32, 0.8, -0.45, 3.18, 0.75); for (let i = 0; i < 6; i++) k.box('dark', 0.8, 0.02, 0.02, -0.45, 3.06 + i * 0.045, 0.34); k.cyl('dark', 0.24, 0.03, -0.45, 3.35, 0.75, 'y', 24); k.box('drab', 0.5, 0.16, 0.5, 0.65, 3.08, 1.1); k.box('steel', 0.42, 0.08, 0.42, 0, 3.04, 2.4);
  { const net = new THREE.CapsuleGeometry(0.16, 1.9, 5, 14); net.rotateX(1.571); k.geo('canvas', net, 0.95, 3.16, 2.2); for (const z of [1.5, 2.2, 2.9]) k.box('dark', 0.35, 0.34, 0.04, 0.95, 3.16, z); }
  for (const [x, z] of [[-1.1, 0.2], [1.1, 0.2], [-1.1, 3.6], [1.1, 3.6]]) { const a = new THREE.Vector3(x, 3.02, z), b = new THREE.Vector3(0, 5.3, 2.4); k.geo('steel', new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.007, 4)); } k.cyl('rubber', 0.02, 2.6, 0.12, 4.3, 2.4, 'y', 8); k.cyl('steel', 0.125, 0.12, 0, 3.9, 2.4, 'y', 14); k.cyl('steel', 0.075, 0.5, 0, 5.85, 2.4, 'y', 14);
  k.cyl('steel', 0.1, 3.2, 0, 4.5, 2.4, 'y', 14); const t = new Kit(0.01); t.box('steel', 0.2, 0.2, 1.4, 0, 0, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571; t.box('white', 1.1, 1.5, 0.12, Math.sin(a) * 0.75, 0.2, Math.cos(a) * 0.75, { ry: a }); for (let j = 0; j < 3; j++) t.box('dark', 0.9, 0.05, 0.14, Math.sin(a) * 0.76, -0.2 + j * 0.4, Math.cos(a) * 0.76, { ry: a }); t.cyl('dark', 0.015, 2.4, Math.sin(a + 0.78) * 0.7, 1.6, Math.cos(a + 0.78) * 0.7, 'y', 6); }
  const tu = t.build(mats); tu.position.set(0, 6, 2.4); c.collider(2.45, 1.8, 3.7, 0, 2.1, 1.85, { solid: 'shelter' }); c.collider(1.7, 1.6, 1.7, 0, 6.2, 2.4, { solid: 'antenna' }); return tu;
}
function scannedTruck(mats: Mats, load: 'canvas' | 'fuel' | 'jam'): VehicleModel | null {
  const g = part('ural', 'hull'), bed = part('ural', 'bed'); if (!g || !bed) return null; const group = new THREE.Group(), c = new Kit(); group.add(g); c.collider(2.5, 1.9, 3.4, 0, 1.55, -1.95, { solid: 'cab' }); let tu: THREE.Group | null = null;
  if (load === 'canvas') { group.add(bed); c.collider(2.9, 2.1, 3.9, 0, 2.15, 1.85, { solid: 'bed' }); } else { const k = new Kit(0.02); tu = cargo(k, c, mats, load); group.add(k.build(mats)); attach(group, load === 'jam' ? stack('portable_generator', [[-0.45, 3.02, 1.75, 1.571]]) : null, stack('metal_jerrycan_green', [[-1.12, 0.98, 0.3, 1.571], [-1.12, 0.98, 0.52, 1.6]])); if (tu) group.add(tu); }
  return { group, turret: tu, boxes: c.boxes, radius: 4.2, height: load === 'jam' ? 3.2 : 2.9, wheels: 6 };
}
function tank(mats: Mats, cage: boolean): VehicleModel {
  const k = new Kit(0.018), t = new Kit(0.018);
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
  const k = new Kit(0.018), t = new Kit(0.018);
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
  const k = new Kit(0.022); chassis(k); const c = new Kit(); c.collider(2.4, 1.9, 1.95, 0, 1.75, -2.6, { solid: 'cab' });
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
  const k = new Kit(0.015), c = new Kit(); for (const s of [-1, 1]) { wheel(k, s * 1.0, 0.55, 0, 0.55, 0.26); k.box('camo', 0.16, 0.2, 3.9, s * 0.85, 0.42, 2.0, { ry: s * 0.24 }); k.box('steel', 0.4, 0.5, 0.08, s * 1.3, 0.2, 3.9); k.box('camo', 0.85, 1.15, 0.05, s * 0.62, 1.15, -0.35, { rx: 0.12, ry: -s * 0.12 }); }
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
  const k = new Kit(0.02), c = new Kit(), r = rng(9); for (let x = 0; x < 4; x++) for (let z = 0; z < 2; z++) for (let y = 0; y < 2 + ((x + z) % 2); y++) { const px = -1.9 + x * 1.27, pz = -0.55 + z * 1.1, o = { ry: (r() - 0.5) * 0.08 }; k.box('canvas', 1.2, 0.36, 0.7, px, 0.2 + y * 0.38, pz, o); for (const s of [-0.42, 0.42]) k.box('wood', 0.07, 0.38, 0.74, px + s, 0.2 + y * 0.38, pz, o); }
  for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(0.076, 0.076, 0.55, 12); g.rotateX(1.571); k.geo('paint', g, 1.9 + (i % 3) * 0.17, 0.09 + Math.floor(i / 3) * 0.15, 1.7); } c.collider(5.1, 1.2, 1.9, 0, 0.55, 0, { solid: 'ammo' }); return { group: k.build(mats), turret: null, boxes: c.boxes, radius: 2.7, height: 1.3, wheels: 0 };
}

function scannedAmmo(mats: Mats): VehicleModel | null {
  if (!items.has('wooden_military_crate')) return null; const r = rng(9), group = new THREE.Group(), k = new Kit(0.01), c = new Kit(), crates: Place[] = [];
  for (let x = 0; x < 4; x++) for (let z = 0; z < 2; z++) { const n = [3, 3, 2, 1][x] - (z && x < 2 ? 1 : 0); for (let y = 0; y < n; y++) crates.push([-1.92 + x * 1.28 + (r() - 0.5) * 0.05, 0.09 + y * 0.445, -0.32 + z * 0.62 + (r() - 0.5) * 0.05, (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.09]); }
  crates.push([1.3, 0.02, 1.45, 0.5]);
  attach(group, stack('wooden_military_crate', crates), stack('old_military_crate', [[-1.35, 0.02, 1.4, 0.2]]), stack('ammo_box', [[1.75, 0.54, -0.35, 0.3], [2.0, 0.54, -0.3, 0.1], [1.6, 0.54, 0.25, 1.2], [0.35, 0.02, 1.3, 0.2], [0.52, 0.02, 1.34, 0], [0.45, 0.2, 1.32, 0.4], [0.75, 0.02, 1.5, 1.1]]));
  for (const z of [-0.55, 0.0, 0.52]) k.box('wood', 5.2, 0.08, 0.11, 0, 0.04, z); // dunnage under the stack
  for (let i = 0; i < 12; i++) { const x = 2.9 + (i % 4) * 0.19 + (i >= 8 ? 0.1 : 0) - (i >= 4 && i < 8 ? -0.1 : 0) * 0.5, y = 0.09 + Math.floor(i / 4) * 0.155, z = 0.2; k.cyl('steel', 0.077, 0.62, x, y, z, 'z', 16); k.cyl('drab', 0.074, 0.42, x, y, z - 0.5, 'z', 16, 0.012); k.cyl('rust', 0.0785, 0.03, x, y, z - 0.27, 'z', 16); }
  group.add(k.build(mats)); c.collider(5.1, 1.35, 1.3, 0, 0.67, 0, { solid: 'ammo' }); return { group, turret: null, boxes: c.boxes, radius: 2.9, height: 1.4, wheels: 0 };
}

export function makeVehicle(kind: VehicleKind, mats: Mats, variant = 0): VehicleModel {
  switch (kind) {
    case 'heli': return helicopter(mats);
    case 'tank': return scannedTank(mats, variant % 2 === 1) ?? tank(mats, variant % 2 === 1); case 'apc': return scannedApc() ?? apc(mats); case 'truck': { const load = variant % 2 ? 'fuel' : 'canvas'; return scannedTruck(mats, load) ?? truck(mats, load); }
    case 'jammer': return scannedTruck(mats, 'jam') ?? truck(mats, 'jam'); case 'howitzer': return scannedGun() ?? howitzer(mats); case 'fueltank': return fuelTank(mats, 8, 11); case 'ammo': return scannedAmmo(mats) ?? ammo(mats);
  }
}
