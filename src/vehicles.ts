import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { decimate } from './decimate';
import { Kit, weather, type Box, type MatId } from './kit';
import { rng } from './noise';
import { helicopter } from './helicopter';
import { APC_RING, pitchOf, running, spinning, takeApart, TRUNNION, turn, type Link, type Roll, type Taken } from './vehicle-parts';
import { army, charredOf, copyOf, loadMade, machineGun, once, rocketPack, scorched, twinCannon } from './vehicle-guns';
export { charredOf };
export type VehicleKind = 'tank' | 'apc' | 'truck' | 'jammer' | 'howitzer' | 'fueltank' | 'ammo' | 'heli' | 'flak' | 'rockets' | 'carrier';
export interface VehicleModel { group: THREE.Group; turret: THREE.Group | null; /** Tail rotor */ tail?: THREE.Group; boxes: Box[]; radius: number; height: number; wheels: number; rig?: Rig;
  /** Tilts up and down inside the turret; its muzzle is at `muzzle` in its own space (nose along -z). */ gun?: THREE.Object3D; muzzle?: THREE.Vector3;
  /** Where people step out, on the ground, and places for men riding on the roof */ exits?: THREE.Vector3[]; seats?: { p: THREE.Vector3; yaw: number }[] }
/** Moving parts of a vehicle. Everything is visual: driving.ts decides the motion. */
export interface Rig {
  /** Once a frame: front wheel angle in radians (left positive), metres rolled since the last call (negative in reverse), and metres the left and right tracks moved. */
  drive(steer: number, rolled: number, left: number, right: number): void;
  /** Show lasting damage: a shredded tyre or thrown track on that side, or a scorched bonnet. */
  wound(part: 'left' | 'right' | 'engine'): void;
  /** Swing the crew doors: 0 shut, 1 open */ doors?(open: number): void;
  /** Cake the lower body in mud */ mire?(): void;
}
type Mats = Record<MatId, THREE.Material>;

// Artist-made and scanned models, prepared by tools/prepare-vehicles.py. Credits in public/vehicles/CREDITS.md
type ScanId = 't10m' | 'mtlb' | 'ural' | 'zis2';
const scans = new Map<ScanId, Map<string, THREE.Object3D>>(), scanning = new Map<ScanId, Promise<void>>(); let loading: Promise<void> | null = null;
/** Fetch the vehicle models once. If a file is missing the code-built vehicle stands in for it. */
export function loadVehicles(): Promise<void> {
  return loading ??= Promise.all([loadItems(), loadMade(), ...(['t10m', 'mtlb', 'ural', 'zis2'] as const).map(loadScan)]).then(() => undefined);
}
/** Just the lorry with its cans, for a flight that needs no more than that. */
export const loadLorry = () => Promise.all([loadScan('ural'), loadItems(['metal_jerrycan_green'])]);
function loadScan(id: ScanId): Promise<void> {
  let p = scanning.get(id); if (!p) scanning.set(id, p = (async () => {
    try {
      const g = await new GLTFLoader().loadAsync(`/vehicles/${id}.glb`), parts = new Map<string, THREE.Object3D>(), made = new Map<THREE.Material, [THREE.Material, THREE.Material]>();
      const finish = (src: THREE.MeshStandardMaterial) => {
        const mk = (kind: 'dusty' | 'charred') => { const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, color: src.color, roughness: src.roughnessMap ? 1 : Math.max(0.62, src.roughness), roughnessMap: src.roughnessMap, metalness: src.map ? 0.12 : src.metalness, side: kind === 'charred' ? THREE.DoubleSide : src.side, alphaTest: src.transparent ? 0.4 : src.alphaTest }); if (src.normalScale) m.normalScale.copy(src.normalScale); if (m.map) m.map.anisotropy = 8; if (id === 'mtlb' && src.map) m.color.multiplyScalar(2.1); else if (id === 'ural') m.color.multiplyScalar(1.3); if (id === 't10m' && src.name === 'turret') m.userData.lift = 1.72; weather(m, kind); return kind === 'dusty' ? worn(m, id) : m; };
        return [mk('dusty'), mk('charred')] as [THREE.Material, THREE.Material];
      };
      g.scene.updateMatrixWorld(true); for (const o of dismantle(id, g.scene)) g.scene.add(o);
      g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const src = m.material as THREE.MeshStandardMaterial; let f = made.get(src); if (!f) made.set(src, f = finish(src)); m.material = f[0]; charredOf.set(f[0], f[1]); m.castShadow = m.receiveShadow = true; });
      for (const o of [...g.scene.children]) parts.set(o.name.replace(/[_.].*$/, ''), o);
      scans.set(id, parts);
    } catch (e) { console.warn(`Vehicle model ${id} did not load, using the simple one`, e); }
  })()); return p;
}
// Photo-scanned supplies stacked around and on the vehicles
type Item = 'wooden_military_crate' | 'old_military_crate' | 'ammo_box' | 'portable_generator' | 'metal_jerrycan_green';
const items = new Map<Item, { g: THREE.BufferGeometry; m: THREE.Material }>();
async function loadItems(only?: Item[]) {
  const budget: Record<Item, number> = { wooden_military_crate: 1900, old_military_crate: 700, ammo_box: 500, portable_generator: 2600, metal_jerrycan_green: 500 };
  await Promise.all((only ?? Object.keys(budget) as Item[]).map(async (id) => { if (!items.has(id)) try {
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
// Splitting the scans. Each moving part gets its own node; the geometry stays in the vehicle's coordinates so mud and paint wear line up across parts.
const belts = new Map<ScanId, { mesh: THREE.Mesh; links: [Link[], Link[]]; of: number[]; pitch: number }>(), rolls = new Map<THREE.BufferGeometry, Roll[]>();
/** Takes the wheels, tracks and guns off a freshly loaded model and returns them as nodes to add beside it. */
function dismantle(id: ScanId, scene: THREE.Object3D): THREE.Object3D[] {
  const extra = new Map<string, THREE.Group>(), put = (part: string, m: THREE.Mesh, like: THREE.Object3D) => { let g = extra.get(part); if (!g) { extra.set(part, g = new THREE.Group()); g.name = part; g.position.copy(like.position); } g.add(m); };
  for (const node of [...scene.children]) { const ms: THREE.Mesh[] = []; node.traverse((o) => { if ((o as THREE.Mesh).isMesh) ms.push(o as THREE.Mesh); });
    for (const m of ms) { const got = takeApart(id, node.name, (m.material as THREE.Material).name, m.geometry); if (got.length === 1 && got[0].part === 'rest') continue; let rest: Taken | undefined;
      for (const t of got) { if (t.part === 'rest') { rest = t; continue; } const q = new THREE.Mesh(t.geometry, m.material); if (t.rolls) rolls.set(t.geometry, t.rolls); if (t.links) belts.set(id, { mesh: q, links: t.links, of: t.of!, pitch: pitchOf(t.links[1]) }); put(t.part, q, node); }
      if (rest) m.geometry = rest.geometry; else m.removeFromParent(); } }
  return [...extra.values()];
}

// Paint state. `mark` paints our side's white recognition marks, `scorch` burns the paint round the engine. Both are uniforms, so no new shader is ever needed in play.
const REGIONS: Record<ScanId, { mark: string; scorch: string }> = {
  ural: { mark: `if (vL.y > 2.72 && n.y > .5) w = box(vL.xz, vec2(0.,-1.36), vec2(1.2,.13)); // cab roof
      if (n.x*vL.x > .5 && vL.z < -.8) w = box(vL.zy, vec2(-1.28,1.57), vec2(.15)); // doors
      if (vL.z > .2 && max(a.x,vL.y-1.6) > 1.3) w = box(vec2(vL.z,0.), vec2(1.84,0.), vec2(.17,1.)); // band round the bed
      float lum0 = dot(diffuseColor.rgb, vec3(.333)); if (vL.z > -.3 && vL.y > 1.9 && a.x < 1.6) diffuseColor.rgb = mix(diffuseColor.rgb, lum0*vec3(.50,.52,.33), mark*smoothstep(.06,.16,lum0)); // our tarpaulins are olive`,
    scorch: 'smoothstep(-1.75,-2.4,vL.z)*smoothstep(1.0,1.5,vL.y)' },
  mtlb: { mark: `if (a.x > .85 && vL.y > .95 && vL.y < 1.46 && abs(n.x) > .4) w = box(vL.zy, vec2(1.55,1.2), vec2(.16)); if (n.y > .7 && vL.y > 1.44) w = box(vL.xz, vec2(0.,1.86), vec2(1.1,.12));`, scorch: 'smoothstep(1.5,.7,length((vL-vec3(-.05,1.5,-.45))*vec3(1.,.8,1.)))*smoothstep(.9,1.3,vL.y)' },
  t10m: { mark: `if (vL.z > -1.3 && vL.z < 1.4 && a.x < 1.5 && vL.y < 2.67) { if (n.y < .75) w = box(vec2(vL.y,0.), vec2(2.22,0.), vec2(.055,1.)); else w = box(vL.xz, vec2(0.,.82), vec2(1.3,.09)); }`, scorch: 'smoothstep(1.2,2.1,vL.z)*smoothstep(1.0,1.35,vL.y)' },
  zis2: { mark: '', scorch: '0.' },
};
interface Paint { mark: { value: number }; scorch: { value: number }; mire: { value: number } }
const paints = new Map<THREE.Material, { id: ScanId; u: Paint; kin: Map<string, THREE.Material> }>();
function worn(m: THREE.MeshStandardMaterial, id: ScanId, kin = new Map<string, THREE.Material>([['000', m]]), mark = 0, scorch = 0, mire = 0): THREE.MeshStandardMaterial {
  const u: Paint = { mark: { value: mark }, scorch: { value: scorch }, mire: { value: mire } }, base = m.onBeforeCompile, key = m.customProgramCacheKey(), R = REGIONS[id]; paints.set(m, { id, u, kin });
  m.onBeforeCompile = (s, r) => { base(s, r); if (m.userData.lift) s.vertexShader = s.vertexShader.replace('vL = position;', `vL = position + vec3(0.,${m.userData.lift},0.);`); s.uniforms.mark = u.mark; s.uniforms.scorch = u.scorch; s.uniforms.mire = u.mire;
    s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform float mark, scorch, mire; float box(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p-c)-h; float e = (kn(vL*24.)-.5)*.016+(kn(vL*70.)-.5)*.012; return 1.-smoothstep(-.009,.009,max(d.x,d.y)+e); }\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec3 n = normalize(vLN), a = abs(vL); float w = 0.; if (mark > 0.) { ${R.mark}\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42,.41,.37)*(.66+.45*kn(vL*6.)), w*mark*(.9-.75*smoothstep(.50,.72,kn(vL*7.)*.45+kn(vL*31.)*.3+kn(vL*83.)*.25))); } }`)
      .replace('#include <roughnessmap_fragment>', `if (mire > 0.) { float q = kn(vL*5.)*.5+kn(vL*19.)*.35+kn(vL*57.)*.15, h = mire*max(smoothstep(1.25,.55,vL.y+(q-.5)*1.1), smoothstep(.60,.68,q)*smoothstep(2.1,1.0,vL.y)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075,.054,.034)*(.5+1.1*q), h*.82); wRough -= h*.12; } if (scorch > 0.) { float h = scorch*clamp(${R.scorch}*(.75+.8*kn(vL*3.3)),0.,1.); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.012,.011,.010), vec3(.050,.034,.026), smoothstep(.50,.85,kn(vL*4.)*.5+kn(vL*19.)*.3+kn(vL*57.)*.2)*.6), h*.94); wRough += h*.4; }\n#include <roughnessmap_fragment>`); };
  m.customProgramCacheKey = () => key + id + (m.userData.lift ?? ''); return m;
}
/** The same finish with marks or scorching switched on. Made once per combination and shared by every vehicle. */
function finishOf(m: THREE.Material, mark: number, scorch: number, mire = paints.get(m)?.u.mire.value ?? 0): THREE.Material {
  const p = paints.get(m); if (!p) return m; const k = `${mark}${scorch}${mire}`, had = p.kin.get(k); if (had) return had; const src = p.kin.get('000') as THREE.MeshStandardMaterial, n = src.clone(); weather(n, 'dusty'); worn(n, p.id, p.kin, mark, scorch, mire); p.kin.set(k, n); charredOf.set(n, charredOf.get(src)!); return n;
}
/** Swap a finish even while the thermal picture has its own material on the mesh. */
function repaint(o: THREE.Object3D, f: (m: THREE.Material) => THREE.Material) { o.traverse((q) => { const m = q as THREE.Mesh, u = m.userData as { cool?: THREE.Material }; if (!m.isMesh || Array.isArray(m.material)) return; if (u.cool) u.cool = f(u.cool); else m.material = f(m.material); }); }

// Shadows are drawn with one material for everything. Giving moving parts their own stops the renderer switching it back and forth for every vehicle.
const shades = new Map<number, THREE.MeshDepthMaterial>();
const shade = (o: THREE.Object3D) => { const m = o as THREE.Mesh, n = m.isMesh ? m.geometry.morphAttributes.position?.length ?? 0 : 0; if (n) { let d = shades.get(n); if (!d) shades.set(n, d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })); m.customDepthMaterial = d; } };

const flats = new Map<string, THREE.BufferGeometry>();
/** A burst tyre: the rubber is torn and slumped off the rim, which stays round. */
function burst(g: THREE.BufferGeometry, r: number, key: string) {
  let o = flats.get(key); if (o) return o; const P = g.getAttribute('position'), axle = g.morphAttributes.position![0], cy = axle.getY(0), cz = axle.getZ(0), src = g.index!.array, ix: number[] = [], rnd = rng(5), gap = Array.from({ length: 24 }, () => rnd()), pos = new Float32Array(P.array), rad = (i: number) => Math.hypot(P.getY(i) - cy, P.getZ(i) - cz), at = (i: number) => (Math.atan2(P.getY(i) - cy, P.getZ(i) - cz) / 6.2832 + 1) % 1 * 24; g.computeBoundingBox(); const midX = (g.boundingBox!.min.x + g.boundingBox!.max.x) / 2;
  for (let i = 0; i < P.count; i++) { const R = rad(i); if (R < r * 0.62) continue; const k = at(i) | 0, sag = 1 - (0.05 + 0.2 * gap[k]) * (R / r - 0.5) * 2; pos[i * 3] = midX + (P.getX(i) - midX) * (1.06 + 0.22 * gap[(k + 7) % 24]); pos[i * 3 + 1] = cy + (P.getY(i) - cy) * sag; pos[i * 3 + 2] = cz + (P.getZ(i) - cz) * sag; }
  for (let i = 0; i < src.length; i += 3) { const t = [src[i], src[i + 1], src[i + 2]]; if (t.every((v) => rad(v) > r * 0.6) && gap[at(t[0]) | 0] > 0.72) continue; ix.push(...t); }
  o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('normal', g.getAttribute('normal').clone()); o.setAttribute('uv', g.getAttribute('uv')); if (g.hasAttribute('color')) o.setAttribute('color', g.getAttribute('color')); o.setIndex(ix); spinning(o, new Uint8Array(P.count), [{ y: cy, z: cz, group: 0 }], 1); flats.set(key, o); return o;
}
/** The tracks once one side is off: what still runs. The loose one is laid on the ground by marks.ts. */
function thrown(id: ScanId, side: -1 | 1): THREE.BufferGeometry {
  const B = belts.get(id)!, src = B.mesh.geometry, n0 = B.links[0].length; let runs = flats.get(`${id}runs${side}`); if (runs) return runs; runs = new THREE.BufferGeometry(); const ix: number[] = [], I = src.index!.array; for (let i = 0; i < I.length; i += 3) if (B.of[I[i]] < n0 !== (side < 0)) ix.push(I[i], I[i + 1], I[i + 2]); for (const k of ['position', 'normal', 'uv']) runs.setAttribute(k, src.getAttribute(k)); runs.setIndex(ix); runs.morphAttributes = src.morphAttributes; flats.set(`${id}runs${side}`, runs); return runs;
}

/** Turns wheels, runs tracks, steers and shows damage. */
class Gear implements Rig {
  private far = [0, 0, 0]; private spins: { m: THREE.Mesh; rolls: Roll[] }[] = []; private steer = 0; belt: THREE.Mesh | null = null; private hurt = new Set<string>();
  doors?: (open: number) => void;
  /** `front`: steered wheels, all the left ones and then the right, each a node standing on its kingpin. `scar`: burnt plate for engines that have no scorched paint. */
  constructor(private group: THREE.Object3D, private body: THREE.Object3D, private o: { front?: THREE.Object3D[]; id?: ScanId; tracks?: boolean; /** z of the point it turns about */ axis?: number; pitch?: number; scar?: () => THREE.Object3D; /** Leaves of the crew doors, which `swing` turns: 0 shut, 1 open */ swing?: (open: number) => void }) { if (o.swing) this.doors = o.swing; group.traverse((m) => { const r = rolls.get((m as THREE.Mesh).geometry); if (r) this.spins.push({ m: m as THREE.Mesh, rolls: r }); }); }
  drive(steer: number, rolled: number, left: number, right: number) {
    if (!rolled && !left && !right && steer === this.steer) return; const f = this.far, tr = this.o.tracks; f[0] += tr ? left : rolled; f[2] += tr ? right : rolled;
    for (const { m, rolls: R } of this.spins) for (let i = 0; i < R.length; i++) turn(m, i, -f[R[i].side + 1] / R[i].r);
    if (this.belt) for (const s of [0, 1]) { const q = f[s * 2] / this.o.pitch!; this.belt.morphTargetInfluences![s] = q - Math.floor(q); }
    if (steer !== this.steer && this.o.front) { this.steer = steer; const axis = this.o.axis ?? 1.93, k = Math.tan(steer) / (axis - this.o.front[0].position.z); for (const n of this.o.front) n.rotation.y = Math.atan((axis - n.position.z) * k / (1 + n.position.x * k)); }
  }
  mire() { repaint(this.group, (m) => { const p = paints.get(m); return p ? finishOf(m, p.u.mark.value, p.u.scorch.value, 1) : m; }); }
  wound(part: 'left' | 'right' | 'engine') {
    if (this.hurt.has(part)) return; this.hurt.add(part); const { id, front } = this.o, s = part === 'left' ? -1 : 1, both = this.hurt.has('left') && this.hurt.has('right');
    if (part === 'engine') { repaint(this.body, (m) => { const p = paints.get(m); return p ? finishOf(m, p.u.mark.value, 1) : this.o.axis ? scorched.get(m) ?? m : m; }); if (this.o.scar) this.body.add(this.o.scar()); return; }
    if (front) { const n = front[s < 0 ? 0 : front.length / 2]; n.position.y -= 0.13; n.traverse((q) => { const m = q as THREE.Mesh, R = m.isMesh ? rolls.get(m.geometry) : null; if (R && m.geometry.index) m.geometry = burst(m.geometry, R[0].r, m.geometry.uuid); }); this.body.rotation.set(both ? -0.045 : -0.022, 0, both ? 0 : -s * 0.042); this.body.position.y = both ? -0.03 : -0.02; return; }
    if (id && this.belt) { if (both) this.belt.visible = false; else this.belt.geometry = thrown(id, s); }
    this.body.rotation.z = -s * 0.012;
  }
}
/** A node standing at a point, holding parts whose geometry is in vehicle space, so that it turns about that point. */
function pivot(x: number, y: number, z: number, ...parts: (THREE.Object3D | null)[]) { const g = new THREE.Group(); g.position.set(x, y, z); for (const p of parts) if (p) { p.position.x -= x; p.position.y -= y; p.position.z -= z; g.add(p); } return g; }
/** The scanned truck without its load: chassis and cab in `body`, which leans on a flat tyre, and wheels that stay on the ground. */
function ural(friend: boolean) {
  const g = part('ural', 'hull'); if (!g) return null; const group = new THREE.Group(), body = new THREE.Group(), front = [part('ural', 'left'), part('ural', 'right')].map((w, i) => pivot(i ? 0.93 : -0.93, 0.6, -2.3, w)), rear = part('ural', 'rear'); body.add(g); group.add(body, ...front); if (rear) group.add(rear);
  const done = (m: Omit<VehicleModel, 'group' | 'rig'>): VehicleModel => { if (friend) repaint(body, (q) => finishOf(q, 1, 0)); return { group, rig: new Gear(group, body, { front }), ...m }; }; return { body, done };
}
/** Copies share geometry and materials with the original, so each extra vehicle is cheap. */
const part = (id: ScanId, name: string) => { const o = scans.get(id)?.get(name); if (!o) return null; const g = new THREE.Group(); g.position.copy(o.position); const c = o.clone(true); c.position.set(0, 0, 0); c.traverse(shade); g.add(c); return g; };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), OUT_TRUCK = [V(-0.55, 0, 4.7), V(0.55, 0, 4.7)], OUT_APC = [V(-0.45, 0, 4.0), V(0.45, 0, 4.0)], OUT_CARRIER = [V(-2.0, 0, 0.1), V(2.0, 0, 0.1)];
const ride = (y: number, x: number, zs: number[]) => zs.flatMap((z) => [-1, 1].map((s) => ({ p: V(s * x, y, z), yaw: -s * Math.PI / 2 }))), SEATS_APC = ride(1.58, 0.8, [0.05, 0.85, 1.65, 2.45]), SEATS_CARRIER = ride(1.98, 0.85, [-0.1, 0.55, 1.2, 1.85]);

function wheel(k: Kit, x: number, y: number, z: number, r: number, w: number) {
  k.cyl('rubber', r, w, x, y, z, 'x', 22); k.cyl('dark', r * 0.62, w * 1.02, x, y, z, 'x', 24); const o = Math.sign(x) || 1, face = x + o * w * 0.5; { const g = new THREE.TorusGeometry(r * 0.58, r * 0.045, 6, 26); g.rotateY(Math.PI / 2); k.geo('camo', g, face, y, z); } k.cyl('camo', r * 0.47, w * 0.12, face - o * w * 0.03, y, z, 'x', 24); k.cyl('dark', r * 0.27, w * 0.2, face, y, z, 'x', 18); k.cyl('camo', r * 0.15, w * 0.34, face, y, z, 'x', 14);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; k.cyl('steel', r * 0.035, w * 0.1, face + o * w * 0.05, y + Math.cos(a) * r * 0.37, z + Math.sin(a) * r * 0.37, 'x', 6); }
  for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; k.box('rubber', w * 0.98, 0.05, 0.07, x, y + Math.cos(a) * r, z + Math.sin(a) * r, { rx: a }); }
}
/** Anti-drone cage over a turret roof at height y */
function roofCage(t: Kit, y: number) {
  for (let i = 0; i < 15; i++) t.box('cage', 0.03, 0.03, 3.3, -1.4 + i * 0.2, y, 0.1); for (let i = 0; i < 17; i++) t.box('cage', 2.85, 0.03, 0.03, 0, y, -1.5 + i * 0.2); for (const [x, z] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.7], [1.4, 1.7]]) t.box('cage', 0.05, 1.1, 0.05, x * 0.94, y - 0.55, z);
}
function scannedTank(mats: Mats, cage: boolean, friend: boolean): VehicleModel | null {
  const g = part('t10m', 'hull'), tu = part('t10m', 'turret'); if (!g || !tu) return null; const group = new THREE.Group(), body = new THREE.Group(), run = part('t10m', 'track'), [x, y, z] = TRUNNION, G = part('t10m', 'gun'); body.add(g); group.add(body, tu); attach(group, run, part('t10m', 'wheels'));
  let gun: THREE.Object3D | undefined; if (G) { G.position.set(0, 0, 0); gun = pivot(x, y, z, G); tu.add(gun); }
  if (cage) tu.add(once(mats, 'cage', () => { const t = new Kit(); roofCage(t, 1.75); return t.build(mats); }));
  if (friend) repaint(tu, (m) => finishOf(m, 1, 0)); const rig = new Gear(group, body, { id: 't10m', tracks: true, pitch: belts.get('t10m')?.pitch }); run?.traverse((m) => { if ((m as THREE.Mesh).isMesh) rig.belt = m as THREE.Mesh; });
  const c = new Kit(); c.collider(3.6, 1.45, 7.1, 0, 0.98, 0, { solid: 'hull' }); c.collider(2.7, 0.85, 3.0, 0, 2.15, -0.45, { solid: 'turret' }); if (cage) c.collider(2.9, 0.08, 3.4, 0, 3.47, -0.52, { solid: 'cage' });
  return { group, turret: tu, gun, muzzle: gun && new THREE.Vector3(0, 0, -5.05), rig, boxes: c.boxes, radius: 3.9, height: 2.6, wheels: 0 };
}
function scannedApc(mats: Mats, friend: boolean): VehicleModel | null {
  const g = part('mtlb', 'hull'); if (!g) return null; const group = new THREE.Group(), body = new THREE.Group(), run = part('mtlb', 'track'), [x, y, z] = APC_RING; body.add(g); group.add(body); attach(group, run, part('mtlb', 'wheels'));
  const tu = pivot(x, y, z, part('mtlb', 'turret')), { gun, muzzle } = machineGun(army(mats)), stub = part('mtlb', 'gun'); gun.position.set(0, 0.145, -0.3); if (stub) { stub.position.set(-x, -y - 0.145, -z + 0.3); gun.add(stub); } tu.add(gun); body.add(tu);
  // Rear doors on their outer hinges, over the dark of the troop compartment
  const leaves = [part('mtlb', 'doorL'), part('mtlb', 'doorR')].map((d, i) => d && pivot(i ? 0.86 : -0.86, 1.08, 2.96, d)); attach(body, ...leaves, leaves[0] && once(mats, 'hold', () => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.6, 0.004), army(mats).rubber); m.position.set(0, 1.08, 2.966); return m; }));
  const swing = (k: number) => leaves.forEach((d, i) => { if (d) d.rotation.y = (i ? 1 : -1) * 1.9 * k; });
  if (friend) repaint(body, (m) => finishOf(m, 1, 0)); const rig = new Gear(group, body, { id: 'mtlb', tracks: true, pitch: belts.get('mtlb')?.pitch, swing: leaves[0] ? swing : undefined }); run?.traverse((m) => { if ((m as THREE.Mesh).isMesh) rig.belt = m as THREE.Mesh; });
  const c = new Kit(); c.collider(2.85, 1.2, 6.4, 0, 0.95, 0, { solid: 'hull' }); c.collider(0.8, 0.36, 0.8, x, 1.7, z, { solid: 'turret' });
  return { group, turret: tu, gun, muzzle, rig, exits: OUT_APC, seats: SEATS_APC, boxes: c.boxes, radius: 3.6, height: 1.9, wheels: 0 };
}
const AXLES = [-2.25, -0.95, 0.8, 2.1], TYRE = 0.56;
/** The carrier's wheels: one model placed at every hub. The front four each stand on a kingpin; the rest roll as one mesh. */
function carrierWheels(src: THREE.Object3D) {
  const ms: THREE.Mesh[] = []; src.traverse((o) => { if ((o as THREE.Mesh).isMesh) ms.push(o as THREE.Mesh); });
  const mk = (at: [number, number][]) => { const g = new THREE.Group(); for (const m of ms) { const key = `hub${m.geometry.uuid}${at.join()}`; let q = flats.get(key); if (!q) {
    const n = m.geometry.getAttribute('position').count; q = mergeGeometries(at.map(([s, z]) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0).setPosition(s * 1.2, TYRE, z))))!; const sides = [...new Set(at.map(([s]) => s))] as (-1 | 1)[];
    spinning(q, Array.from({ length: n * at.length }, (_, i) => (i / n) | 0), at.map(([s, z]) => ({ y: TYRE, z, group: sides.indexOf(s as -1 | 1) })), sides.length); rolls.set(q, sides.map((side) => ({ side, r: TYRE }))); flats.set(key, q); }
    const w = new THREE.Mesh(q, m.material); w.castShadow = w.receiveShadow = true; shade(w); g.add(w); } return g; };
  return { front: [-1, 1].flatMap((s) => AXLES.slice(0, 2).map((z) => pivot(s * 1.05, TYRE, z, mk([[s, z]])))), rear: mk(AXLES.slice(2).flatMap((z) => [[-1, z], [1, z]] as [number, number][])) };
}
/** Our own 8x8 troop carrier. `cage` adds bar armour. */
function ownCarrier(mats: Mats, cage: boolean, friend: boolean): VehicleModel | null {
  const o = copyOf('carrier', mats, friend); if (!o) return null; const at = (n: string) => o.getObjectByName(n), bed = at('bed'), turret = at('turret') as THREE.Group | undefined, gun = at('gun'), m = at('muzzle'), w = at('wheel'); if (!bed || !turret || !gun || !m || !w) return null;
  const leaves = (['l', 'r'] as const).map((k) => ({ s: k === 'l' ? -1 : 1, up: at('door_up_' + k), low: at('door_low_' + k) })), group = new THREE.Group(), body = new THREE.Group(), { front, rear } = carrierWheels(w); body.add(bed, turret); attach(body, ...leaves.flatMap((l) => [l.up ?? null, l.low ?? null]), at('mark') ?? null, cage ? at('cage') ?? null : null); group.add(body, ...front, rear);
  // The upper leaf swings forward against the hull, the lower one drops to make a step
  const swing = (k: number) => { for (const { s, up, low } of leaves) { if (up) up.rotation.y = s * 2.5 * Math.min(1, k * 1.4); if (low) low.rotation.z = -s * 1.62 * Math.max(0, k * 1.4 - 0.4); } };
  const c = new Kit(); c.collider(2.85, 1.5, 7.5, 0, 1.2, 0, { solid: 'hull' }); c.collider(1.35, 0.45, 1.4, 0, 2.15, -0.95, { solid: 'turret' }); if (cage) { for (const s of [-1, 1]) c.collider(0.08, 1.05, 5.9, s * 1.74, 1.33, 0.4, { solid: 'cage' }); c.collider(2.5, 0.85, 0.08, 0, 1.08, -4.12, { solid: 'cage' }); c.collider(2.4, 1.05, 0.08, 0, 1.27, 4.16, { solid: 'cage' }); }
  return { group, rig: new Gear(group, body, { front, axis: 1.45, swing }), turret, gun, muzzle: m.position.clone(), exits: OUT_CARRIER, seats: SEATS_CARRIER, boxes: c.boxes, radius: 4.1, height: 2.4, wheels: 8 };
}
function scannedGun(): VehicleModel | null {
  const g = part('zis2', 'hull'); if (!g) return null; const group = new THREE.Group(); group.add(g); const c = new Kit(); c.collider(2.0, 1.3, 1.5, 0, 0.7, 0, { solid: 'hull' });
  return { group, turret: null, boxes: c.boxes, radius: 2.8, height: 1.4, wheels: 0 };
}
/** What a truck carries when it is not the canvas bed: a fuel tank or the jammer's shelter and mast. Returns the part that turns. */
function cargo(k: Kit, c: Kit, mats: Mats, load: 'fuel' | 'jam', friend = false): THREE.Group | null {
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
type Load = 'canvas' | 'fuel' | 'jam' | 'flak' | 'rockets';
/** Puts a load and its hit boxes on a truck. `floor` is the height of the bed. */
function loadUp(body: THREE.Object3D, c: Kit, mats: Mats, load: Exclude<Load, 'canvas'>, friend: boolean, floor: number): Pick<VehicleModel, 'turret' | 'gun' | 'muzzle'> {
  const G = army(mats);
  if (load === 'flak' || load === 'rockets') {
    const flak = load === 'flak', { bed, turret, muzzle } = flak ? twinCannon(G, friend, floor) : rocketPack(G, friend), gun = turret.getObjectByName('gun')!; body.add(bed, turret);
    if (flak) { attach(body, stack('ammo_box', [[-0.7, floor, 3.3, 0.2], [-0.45, floor, 3.34, 0], [-0.58, floor + 0.18, 3.32, 0.4], [0.75, floor, 3.3, 1.4]]), stack('old_military_crate', [[0.25, floor, 3.28, 1.571]])); c.collider(2.95, 0.75, 3.85, 0, floor + 0.35, 1.85, { solid: 'bed' }); c.collider(1.6, 1.1, 1.8, 0, floor + 0.95, 1.9, { solid: 'turret' }); }
    else { c.collider(2.4, 0.5, 3.75, 0, 1.4, 1.85, { solid: 'bed' }); c.collider(1.7, 1.15, 3.1, 0, 2.4, 2.05, { solid: 'turret' }); }
    return { turret: turret as THREE.Group, gun, muzzle };
  }
  const o = once(mats, load + friend, () => { const k = new Kit(0.02), t = cargo(k, new Kit(), G, load, friend), g = k.build(G); if (t) { t.name = 'turn'; g.add(t); } return g; }), t = (o.getObjectByName('turn') ?? null) as THREE.Group | null; body.add(o); if (t) body.add(t);
  attach(body, load === 'jam' ? stack('portable_generator', [[-0.45, 3.02, 1.75, 1.571]]) : null, stack('metal_jerrycan_green', [[-1.12, 0.98, 0.3, 1.571], [-1.12, 0.98, 0.52, 1.6]]));
  if (load === 'fuel') c.collider(2.3, 1.6, 3.8, 0, 2.0, 1.8, { solid: 'bed' }); else { c.collider(2.45, 1.8, 3.7, 0, 2.1, 1.85, { solid: 'shelter' }); c.collider(1.7, 1.6, 1.7, 0, 6.2, 2.4, { solid: 'antenna' }); } return { turret: t };
}
function scannedTruck(mats: Mats, load: Load, friend: boolean): VehicleModel | null {
  const u = ural(friend); if (!u) return null; const c = new Kit(); c.collider(2.5, 1.9, 3.4, 0, 1.55, -1.95, { solid: 'cab' }); let extra: Pick<VehicleModel, 'turret' | 'gun' | 'muzzle'> = { turret: null };
  if (load === 'canvas' || load === 'flak') { const bed = part('ural', 'bed'); if (!bed) return null; u.body.add(bed); } if (load === 'canvas') { attach(u.body, part('ural', 'canvas')); c.collider(2.9, 2.1, 3.9, 0, 2.15, 1.85, { solid: 'bed' }); } else extra = loadUp(u.body, c, mats, load, friend, 1.49);
  return u.done({ ...extra, exits: load === 'canvas' ? OUT_TRUCK : undefined, boxes: c.boxes, radius: 4.2, height: load === 'jam' ? 3.2 : 2.9, wheels: 6 });
}
function tank(mats: Mats, cage: boolean): VehicleModel {
  const k = new Kit(0.018), t = new Kit(0.018), q = new Kit(0.01), at: { x: number; y: number; z: number }[] = [];
  k.profile('camo', [[-3.35, 0.95], [-2.2, 1.36], [3.1, 1.36], [3.3, 1.1], [2.95, 0.46], [-2.75, 0.46]], 2.15);
  for (const s of [-1, 1]) {
    k.profile('dark', [[-3.05, 0.95], [-3.3, 0.72], [-2.95, 0.36], [-2.35, 0.02], [2.3, 0.02], [2.95, 0.38], [3.25, 0.75], [3.0, 1.0]], 0.56, s * 1.4, 0, 0, 0.03);
    for (let i = 0; i < 44; i++) { const z = -2.35 + i * 0.106; k.box('steel', 0.6, 0.05, 0.05, s * 1.4, 0.02, z); }
    for (let i = 0; i < 6; i++) { const z = -2.1 + i * 0.83; q.cyl('camo', 0.37, 0.12, s * 1.7, 0.41, z, 'x', 20); q.cyl('rubber', 0.375, 0.07, s * 1.68, 0.41, z, 'x', 20); q.cyl('dark', 0.11, 0.16, s * 1.72, 0.41, z, 'x', 10); for (let j = 0; j < 5; j++) q.cyl('dark', 0.05, 0.13, s * 1.705, 0.41 + Math.cos(j * 1.257) * 0.23, z + Math.sin(j * 1.257) * 0.23, 'x', 8); at.push({ x: s * 1.7, y: 0.41, z }); }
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
  const g = new THREE.Group(), body = k.build(mats), tu = t.build(mats); tu.position.y = 1.38; g.add(body, tu, whirl(q.build(mats), at, 0.375));
  const c = new Kit(); c.collider(3.5, 1.35, 6.6, 0, 0.7, 0, { solid: 'hull' }); c.collider(2.6, 0.85, 3.0, 0, 1.8, 0.1, { solid: 'turret' }); if (cage) c.collider(2.9, 0.08, 3.4, 0, 1.38 + T + 1.0, 0.1, { solid: 'cage' });
  return { group: g, turret: tu, rig: new Gear(g, body, { tracks: true }), boxes: c.boxes, radius: 3.8, height: 2.3, wheels: 0 };
}
function wheeled(mats: Mats): VehicleModel {
  const k = new Kit(0.018), t = new Kit(0.018);
  k.profile('camo', [[-3.75, 1.05], [-3.2, 1.55], [-1.9, 1.98], [3.45, 1.98], [3.75, 1.5], [3.55, 0.75], [3.2, 0.58], [-3.0, 0.58]], 2.3);
  for (const s of [-1, 1]) { k.box('camo', 0.34, 0.5, 6.4, s * 1.28, 1.42, 0.15, { rz: s * 0.28 }); for (let i = 0; i < 4; i++) k.box('dark', 0.03, 0.12, 0.2, s * 1.42, 1.52, -0.8 + i * 0.95); k.box('dark', 0.18, 0.14, 0.1, s * 0.85, 1.42, -3.5); k.box('steel', 0.07, 0.07, 2.4, s * 1.5, 1.25, 1.6); }
  k.box('camo', 1.7, 0.06, 0.55, 0, 1.44, -3.42, { rx: -0.75 }); k.cyl('camo', 0.3, 0.08, -0.55, 1.98, -1.6, 'y', 14); k.box('glass', 0.34, 0.1, 0.04, -0.55, 1.86, -2.22); k.box('glass', 0.34, 0.1, 0.04, 0.55, 1.86, -2.22); for (const s of [-1, 1]) k.box('camo', 0.8, 0.06, 1.3, s * 0.5, 2.02, 2); k.cyl('rust', 0.1, 1.7, 1.24, 1.86, 2.2, 'z', 10); k.box('canvas', 0.7, 0.35, 1.1, -0.9, 2.16, 0.9);
  t.plan('camo', [[-0.4, -0.75], [0.4, -0.75], [0.75, -0.2], [0.7, 0.6], [-0.7, 0.6], [-0.75, -0.2]], 0.48, 0, 0, 0, 0.06); const e = new Kit(0.01); e.cyl('camo', 0.08, 0.7, 0, 0, -0.45, 'z', 10); e.cyl('dark', 0.03, 1.5, 0, 0, -1.2, 'z', 10); e.cyl('dark', 0.045, 0.2, 0, 0, -2.0, 'z', 10); t.box('dark', 0.22, 0.24, 0.3, 0.42, 0.6, -0.3); t.cyl('camo', 0.09, 1.15, -0.5, 0.72, 0, 'z', 10); t.cyl('dark', 0.008, 2, 0.5, 1.4, 0.45, 'y', 5);
  const group = new THREE.Group(), body = new THREE.Group(), tu = t.build(mats), gun = e.build(mats); tu.position.set(0, 1.98, -0.35); gun.position.set(0, 0.26, -0.6); tu.add(gun); body.add(k.build(mats), tu); group.add(body); const c = new Kit(); c.collider(2.95, 1.5, 7.4, 0, 1.25, 0, { solid: 'hull' }); c.collider(1.5, 0.6, 1.5, 0, 2.28, -0.35, { solid: 'turret' });
  return { group, rig: rolling(mats, group, body, 0.56, 0.56, 1.25, [-2.55, -1.2], [0.95, 2.35], 0.36), turret: tu, gun, muzzle: new THREE.Vector3(0, 0, -2.12), exits: OUT_CARRIER, seats: SEATS_CARRIER, boxes: c.boxes, radius: 4, height: 2.6, wheels: 8 };
}
/** Makes wheels built in code turn: every corner goes with the nearest axle. */
function whirl(g: THREE.Group, at: { x: number; y: number; z: number }[], r: number) { const W = at.map((q) => ({ ...q, group: q.x < 0 ? 0 : 1 })); g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const P = m.geometry.getAttribute('position'), of = Array.from({ length: P.count }, (_, i) => { let b = 0, bd = 1e9; W.forEach((q, j) => { const d = Math.hypot(P.getX(i) - q.x, P.getY(i) - q.y, P.getZ(i) - q.z); if (d < bd) { bd = d; b = j; } }); return b; }); spinning(m.geometry, of, W, 2); rolls.set(m.geometry, [{ side: -1, r }, { side: 1, r }]); m.updateMorphTargets(); shade(m); }); return g; }
/** Wheels built in code that turn and steer: hands out a kit for each front wheel and one for all the others, then puts them on the vehicle. */
function rolling(mats: Mats, group: THREE.Group, body: THREE.Object3D, r: number, y: number, x: number, fronts: number[], rears: number[], w: number) {
  const mk = (at: [number, number][]) => { const k = new Kit(0.022); for (const [sx, z] of at) wheel(k, sx, y, z, r, w); return whirl(k.build(mats), at.map(([sx, z]) => ({ x: sx, y, z })), r); };
  const front = [-1, 1].flatMap((s) => fronts.map((z) => pivot(s * x * 0.85, y, z, mk([[s * x, z]])))); group.add(...front, mk(rears.flatMap((z) => [[-x, z], [x, z]] as [number, number][]))); return new Gear(group, body, { front, scar: () => once(mats, 'scar' + r, () => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.02, 0.9), mats.dark); m.position.set(0, 1.74, -3); return m; }) });
}
function chassis(k: Kit) {
  for (const s of [-1, 1]) { k.box('dark', 0.12, 0.24, 6.9, s * 0.42, 0.85, 0.1); k.box('dark', 0.45, 0.45, 0.95, s * 0.9, 0.85, -0.5); k.box('camo', 0.5, 0.05, 1.35, s * 1.02, 1.2, -2.35); }
  k.cyl('dark', 0.07, 2, 0, 0.54, -2.35, 'x', 8); k.cyl('dark', 0.07, 2, 0, 0.54, 1.25, 'x', 8); k.cyl('dark', 0.07, 2, 0, 0.54, 2.6, 'x', 8);
  k.profile('camo', [[-3.5, 0.85], [-3.55, 1.5], [-3.38, 1.72], [-3.18, 2.62], [-1.75, 2.66], [-1.7, 0.85]], 2.3, 0, 0, 0, 0.05);
  k.box('glass', 1.95, 0.72, 0.04, 0, 2.13, -3.33, { rx: -0.21 }); for (const s of [-1, 1]) { k.box('glass', 0.03, 0.62, 0.85, s * 1.16, 2.12, -2.6); k.box('dark', 0.05, 0.34, 0.2, s * 1.42, 2.1, -3.25); k.cyl('white', 0.12, 0.06, s * 0.85, 1.2, -3.58, 'z', 14); k.box('dark', 0.03, 0.05, 0.16, s * 1.18, 1.6, -2.1); }
  k.box('dark', 1.2, 0.4, 0.05, 0, 1.3, -3.57); k.box('camo', 2.35, 0.24, 0.2, 0, 0.78, -3.62); k.box('dark', 0.02, 1.2, 0.02, 0, 2.1, -3.36);
}
function truck(mats: Mats, load: Load, friend: boolean): VehicleModel {
  const k = new Kit(0.022); chassis(k); const c = new Kit(); c.collider(2.4, 1.9, 1.95, 0, 1.75, -2.6, { solid: 'cab' });
  let tu: THREE.Group | null = null, gun: THREE.Object3D | undefined, muzzle: THREE.Vector3 | undefined; const group = new THREE.Group(), body = new THREE.Group();
  if (load === 'canvas') {
    k.box('camo', 2.4, 0.1, 4.7, 0, 1.12, 1.15); for (const s of [-1, 1]) { k.box('camo', 0.05, 0.62, 4.7, s * 1.18, 1.45, 1.15); for (let i = 0; i < 6; i++) k.box('dark', 0.04, 0.62, 0.06, s * 1.215, 1.45, -1 + i * 0.86); } k.box('camo', 2.4, 0.62, 0.05, 0, 1.45, 3.5);
    const sh: THREE.Vector2[] = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI, x = Math.cos(a), y = Math.sin(a); sh.push(new THREE.Vector2(Math.sign(x) * Math.abs(x) ** 0.45 * 1.2, 1.7 + Math.abs(y) ** 0.6 * 1.25)); }
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(sh), { depth: 4.65, bevelEnabled: false, steps: 12 }), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.75) { const f = 1 - 0.022 * (1 + Math.cos(p.getZ(i) / 4.65 * 6.283 * 5)); p.setX(i, p.getX(i) * f); p.setY(i, 1.7 + (p.getY(i) - 1.7) * f); } g.computeVertexNormals(); k.geo('canvas', g, 0, 0, -1.17);
    c.collider(2.4, 1.95, 4.7, 0, 1.98, 1.15, { solid: 'bed' });
  } else if (load === 'fuel') {
    const g = new THREE.CapsuleGeometry(0.95, 3, 8, 24); g.rotateX(Math.PI / 2); g.scale(1.15, 0.85, 1); k.geo('camo', g, 0, 1.95, 1.1); for (const z of [-0.4, 1.1, 2.6]) k.box('dark', 2.3, 0.5, 0.12, 0, 1.25, z); for (const z of [0.2, 2]) k.cyl('dark', 0.28, 0.12, 0, 2.82, z, 'y', 16); k.box('steel', 0.5, 0.04, 3.6, 0, 2.78, 1.1); c.collider(2.2, 1.65, 4.7, 0, 1.95, 1.1, { solid: 'bed' });
  } else if (load === 'flak' || load === 'rockets') {
    if (load === 'flak') { k.box('camo', 2.6, 0.1, 4, 0, 1.42, 1.85); for (const s of [-1, 1]) k.box('camo', 0.05, 0.6, 4, s * 1.42, 1.75, 1.85); } const m = loadUp(body, c, mats, load, friend, 1.49); tu = m.turret; gun = m.gun; muzzle = m.muzzle;
  } else {
    k.box('camo', 2.4, 1.9, 4.5, 0, 2.05, 1.2); for (const s of [-1, 1]) { k.box('dark', 0.04, 0.5, 0.9, s * 1.21, 2.4, 0.3); k.box('camo', 0.06, 1.5, 0.8, s * 1.22, 2, 2.4); k.box('steel', 0.25, 0.7, 0.7, s * 1.3, 2, 1.3); } k.cyl('steel', 0.1, 3.2, 0, 4.5, 2.2, 'y', 10);
    const t = new Kit(); t.box('steel', 0.2, 0.2, 1.4, 0, 0, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571; t.box('white', 1.1, 1.5, 0.12, Math.sin(a) * 0.75, 0.2, Math.cos(a) * 0.75, { ry: a }); for (let j = 0; j < 3; j++) t.box('dark', 0.9, 0.05, 0.14, Math.sin(a) * 0.76, -0.2 + j * 0.4, Math.cos(a) * 0.76, { ry: a }); } for (let i = 0; i < 4; i++) t.cyl('dark', 0.015, 2.4, Math.sin(i * 1.571 + 0.78) * 0.7, 1.6, Math.cos(i * 1.571 + 0.78) * 0.7, 'y', 6);
    tu = t.build(mats); tu.position.set(0, 6, 2.2); c.collider(2.4, 1.9, 4.5, 0, 2.05, 1.2, { solid: 'shelter' }); c.collider(1.7, 1.6, 1.7, 0, 6.2, 2.2, { solid: 'antenna' });
  }
  if (friend) for (const s of [-1, 1]) k.box('white', 0.004, 0.3, 0.3, s * 1.152, 1.4, -2.4); body.add(k.build(mats)); if (tu) body.add(tu); group.add(body);
  return { group, rig: rolling(mats, group, body, 0.54, 0.54, 0.98, [-2.35], [1.25, 2.6], 0.34), turret: tu, gun, muzzle, exits: OUT_TRUCK, boxes: c.boxes, radius: 4.2, height: load === 'jam' ? 3.2 : 2.9, wheels: 6 };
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

/** `friend` adds our side's white recognition marks. */
/** The gun, or the jammer's shelter and mast, craned onto a roof: middle over the spot, floor on the tiles, sandbags round it. */
function onRoof(mats: Mats, kind: 'flak' | 'jammer', friend: boolean): VehicleModel {
  const y = kind === 'flak' ? 1.42 : 1.12, z = 1.85, group = new THREE.Group(), body = new THREE.Group(), c = new Kit(), load = loadUp(body, c, mats, kind === 'flak' ? 'flak' : 'jam', friend, 1.49); body.position.set(0, -y, -z); group.add(body); for (const b of c.boxes) { b.c[1] -= y; b.c[2] -= z; }
  group.add(once(mats, 'roofbags' + kind, () => { const k = new Kit(0.05), R = kind === 'flak' ? 2.5 : 2.9; for (let i = 0; i < 26; i++) for (let j = 0; j < 3 - (i % 13 === 0 ? 3 : 0); j++) { const a = (i + j * 0.5) / 26 * 6.283; k.box('canvas', 0.66, 0.2, 0.36, Math.sin(a) * R, 0.1 + j * 0.19, Math.cos(a) * R, { ry: a + Math.sin(i * 7.3) * 0.06 }); } return k.build(mats); }));
  return { group, ...load, boxes: c.boxes, radius: 3, height: kind === 'flak' ? 2 : 2.4, wheels: 0 };
}
export function makeVehicle(kind: VehicleKind, mats: Mats, variant = 0, { friend = false, roof = false }: { friend?: boolean; /** Just what the lorry would carry, stood on a roof */ roof?: boolean } = {}): VehicleModel {
  if (roof && (kind === 'flak' || kind === 'jammer')) return onRoof(mats, kind, friend); const lorry = (load: Load) => scannedTruck(mats, load, friend) ?? truck(mats, load, friend);
  switch (kind) {
    case 'heli': return helicopter(mats);
    case 'flak': case 'rockets': return lorry(kind); case 'truck': return lorry(variant % 2 ? 'fuel' : 'canvas'); case 'jammer': return lorry('jam');
    case 'tank': return scannedTank(mats, variant % 2 === 1, friend) ?? tank(mats, variant % 2 === 1); case 'apc': return scannedApc(mats, friend) ?? wheeled(mats); case 'carrier': return ownCarrier(mats, variant % 2 === 1, friend) ?? wheeled(mats);
    case 'howitzer': return scannedGun() ?? howitzer(mats); case 'fueltank': return fuelTank(mats, 8, 11); case 'ammo': return scannedAmmo(mats) ?? ammo(mats);
  }
}
