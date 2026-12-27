import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Kit, type MatId, type Opt } from './kit';
import type { AirframeId } from './physics';

type Mats = Record<MatId, THREE.Material>;
const TILT = -0.35;

/** A run of wire or cable tie through a few points. */
function wire(k: Kit, mat: MatId, r: number, ...p: [number, number, number][]) { k.geo(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q))), 14, r, 6)); }

/** Shaped-charge nose with its crush wires. Origin at the back, pointing along -z. */
function warhead(k: Kit, x: number, y: number, z: number, s = 1) {
  const pts: [number, number][] = [[0.004, 0], [0.013, 0.004], [0.0135, 0.06], [0.026, 0.092], [0.0265, 0.165], [0.0245, 0.176], [0.012, 0.232], [0.0085, 0.24], [0.0085, 0.256], [0.003, 0.262]], g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r * s, h * s)), 28); g.rotateX(-Math.PI / 2); k.geo('olive', g, x, y, z);
  k.cyl('dark', 0.0268 * s, 0.004 * s, x, y, z - 0.128 * s, 'z', 28); k.cyl('zinc', 0.0092 * s, 0.014 * s, x, y, z - 0.249 * s, 'z', 18); k.cyl('zinc', 0.0142 * s, 0.006 * s, x, y, z - 0.03 * s, 'z', 20);
  for (const d of [-1, 1]) { wire(k, 'copper', 0.0009 * s, [x + d * 0.012 * s, y + 0.024 * s, z - 0.11 * s], [x + d * 0.013 * s, y + 0.022 * s, z - 0.2 * s], [x + d * 0.009 * s, y + 0.012 * s, z - 0.29 * s], [x + d * 0.002 * s, y + 0.004 * s, z - 0.33 * s]); wire(k, d > 0 ? 'red' : 'dark', 0.0013 * s, [x + d * 0.012 * s, y + 0.025 * s, z - 0.11 * s], [x + d * 0.014 * s, y + 0.03 * s, z - 0.05 * s], [x + d * 0.01 * s, y + 0.045 * s, z]); }
}
/** Finned drop munition, pointing along -z. */
export function munition(k: Kit, x: number, y: number, z: number) {
  const g = new THREE.LatheGeometry([[0.003, 0], [0.014, 0.012], [0.0205, 0.04], [0.021, 0.115], [0.013, 0.15], [0.0095, 0.155], [0.0095, 0.2]].map(([r, h]) => new THREE.Vector2(r, h)), 22); g.rotateX(Math.PI / 2); k.geo('olive', g, x, y, z - 0.1);
  k.cyl('zinc', 0.006, 0.014, x, y, z - 0.105, 'z', 12); k.cyl('dark', 0.0213, 0.005, x, y, z - 0.05, 'z', 22); for (let i = 0; i < 4; i++) k.box('dark', 0.0012, 0.05, 0.04, x, y, z + 0.082, { rz: i * Math.PI / 4 }); const r = new THREE.TorusGeometry(0.025, 0.0012, 5, 24); k.geo('dark', r, x, y, z + 0.095);
}
/** A squashed ball */
const ball = (k: Kit, mat: MatId, rx: number, ry: number, rz: number, x: number, y: number, z: number, o: Opt = {}) => { const g = new THREE.SphereGeometry(1, 20, 14); g.scale(rx, ry, rz); k.geo(mat, g, x, y, z, o); };
const WRAPS: [MatId, MatId][] = [['red', 'cloth'], ['hedge', 'red'], ['wrap', 'copper'], ['cloth', 'red']];
/** A wrapped box with ribbons and a bow. `i` picks the paper. */
export function present(k: Kit, x: number, y: number, z: number, i = 0) {
  const [paper, ribbon] = WRAPS[i % WRAPS.length], s = 0.092; k.box(paper, s, s, s, x, y, z); k.box(ribbon, s * 1.03, s * 1.03, 0.016, x, y, z); k.box(ribbon, 0.016, s * 1.03, s * 1.03, x, y, z);
  for (const d of [-1, 1]) { const g = new THREE.TorusGeometry(0.015, 0.0045, 6, 16); g.scale(1, 0.75, 1.6); k.geo(ribbon, g, x + d * 0.016, y + s / 2 + 0.011, z, { rz: d * 0.35 }); }
}
/** A reindeer at full gallop, nose along -z, about 0.4 m long. */
function reindeer(mats: Mats, red: boolean) {
  const k = new Kit(); ball(k, 'bark', 0.043, 0.048, 0.115, 0, -0.03, 0); ball(k, 'bark', 0.038, 0.05, 0.05, 0, -0.02, -0.085); ball(k, 'cloth', 0.017, 0.02, 0.022, 0, 0.004, 0.115);
  k.geo('bark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, -0.01, -0.09], [0, 0.04, -0.125], [0, 0.085, -0.14]].map((q) => new THREE.Vector3(...q))), 8, 0.024, 12)); ball(k, 'bark', 0.025, 0.026, 0.045, 0, 0.098, -0.16, { rx: -0.25 }); ball(k, 'cloth', 0.017, 0.016, 0.022, 0, 0.086, -0.193); ball(k, red ? 'red' : 'dark', red ? 0.013 : 0.008, red ? 0.013 : 0.007, red ? 0.013 : 0.007, 0, 0.092, -0.214);
  for (const s of [-1, 1]) {
    ball(k, 'dark', 0.004, 0.005, 0.005, s * 0.022, 0.106, -0.172); ball(k, 'bark', 0.02, 0.006, 0.01, s * 0.036, 0.113, -0.135, { rz: s * 0.5 });
    wire(k, 'bag', 0.0045, [s * 0.012, 0.118, -0.14], [s * 0.04, 0.155, -0.125], [s * 0.05, 0.2, -0.135], [s * 0.04, 0.235, -0.16]); wire(k, 'bag', 0.0035, [s * 0.036, 0.15, -0.127], [s * 0.05, 0.168, -0.155], [s * 0.052, 0.19, -0.175]); wire(k, 'bag', 0.0035, [s * 0.05, 0.195, -0.133], [s * 0.066, 0.215, -0.12], [s * 0.072, 0.24, -0.12]);
    wire(k, 'bark', 0.0095, [s * 0.025, -0.05, -0.085], [s * 0.026, -0.1, -0.14], [s * 0.026, -0.155, -0.145 + s * 0.02]); wire(k, 'bark', 0.0095, [s * 0.025, -0.05, 0.075], [s * 0.026, -0.105, 0.11], [s * 0.026, -0.15, 0.165 + s * 0.02]); k.box('dark', 0.02, 0.018, 0.024, s * 0.026, -0.16, -0.147 + s * 0.02); k.box('dark', 0.02, 0.018, 0.024, s * 0.026, -0.156, 0.17 + s * 0.02);
  }
  for (const z of [-0.055, 0.04]) { const g = new THREE.TorusGeometry(0.049, 0.0055, 6, 24); k.geo('red', g, 0, -0.027, z); } for (const x of [-0.03, 0, 0.03]) ball(k, 'copper', 0.007, 0.007, 0.007, x, -0.072 + Math.abs(x) * 0.4, -0.062);
  return k.build(mats);
}

function motor(k: Kit, x: number, y: number, z: number, r: number) {
  k.cyl('dark', r * 0.98, r * 0.22, x, y + r * 0.11, z, 'y', 26); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; k.box('copper', r * 0.3, r * 0.5, r * 0.34, x + Math.cos(a) * r * 0.7, y + r * 0.5, z + Math.sin(a) * r * 0.7, { ry: -a }); }
  k.cyl('dark', r, r * 0.5, x, y + r * 0.72, z, 'y', 30); k.cyl('zinc', r * 1.012, r * 0.09, x, y + r * 0.56, z, 'y', 30); k.cyl('dark', r * 0.8, r * 0.16, x, y + r * 1.03, z, 'y', 26, r * 0.98); k.cyl('zinc', r * 0.17, r * 0.9, x, y + r * 1.45, z, 'y', 12); k.cyl('red', r * 0.34, r * 0.34, x, y + r * 1.72, z, 'y', 6);
}
/** How much of each blade is left when a rotor gives `eff` of its thrust. One blade breaks first, as an unlucky strike does. */
function bladesLeft(eff: number, seed: number): [number, number, number] {
  const loss = 1 - eff; if (loss < 0.02) return [1, 1, 1]; const l = [1 - Math.min(0.7, 0.14 + loss * 1.25), 1 - Math.max(0, loss - 0.22) * 1.3, 1 - Math.max(0, loss - 0.45) * 1.1].map((x) => Math.max(0.2, x)); return [l[seed % 3], l[(seed + 1) % 3], l[(seed + 2) % 3]];
}
/** Three twisted, cambered blades on a hub. `left` shortens blades to a ragged snapped end. */
function propeller(R: number, dir: number, left: readonly number[] = [1, 1, 1]): THREE.BufferGeometry {
  const k = new Kit(); k.cyl('prop', R * 0.075, R * 0.085, 0, 0, 0, 'y', 20); const N = 16, C = 6;
  for (let b = 0; b < 3; b++) { const pos: number[] = [], ix: number[] = []; for (let i = 0; i <= N; i++) { const t0 = 0.06 + 0.94 * i / N, t1 = Math.min(t0, left[b]), ch = R * (0.12 + 0.13 * Math.sin(Math.min(1, t1 * 1.35) * 2.5) ** 1.2) * (t1 > 0.93 ? Math.sqrt(Math.max(0.02, 1 - ((t1 - 0.93) / 0.071) ** 2)) : 1), tw = Math.atan2(0.21, t1 + 0.12) * dir;
      for (let j = 0; j <= C; j++) { const u = j / C - 0.42, t = left[b] < 1 ? Math.min(t0, left[b] + [0, -0.05, 0.035, -0.015, 0.05, -0.04, 0.01][(j + b * 2) % 7]) : t0, cam = 0.09 * ch * (1 - (2 * j / C - 1) ** 2), x = t * R, y = u * ch * Math.sin(tw) + cam, z = u * ch * Math.cos(tw) * dir, a = b * 2.0944 + 0.12 * t * t * dir; pos.push(x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < C; j++) { const o = i * (C + 1) + j; ix.push(o, o + 1, o + C + 1, o + 1, o + C + 2, o + C + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); k.geo('prop', g); }
  return (k.build({} as Mats).children[0] as THREE.Mesh).geometry;
}
/** Shutter time and sensor read-out time of the flight camera, in seconds */
const SHUTTER = 1 / 1000, READOUT = 0.0035, COPIES = 20;
/**
 * A propeller as a video camera records it: the real blades drawn at many moments while the shutter is open, each faint.
 * Slow blades stay crisp, fast ones smear into see-through fans, and reading the sensor line by line bends them.
 */
function sweep(blades: THREE.BufferGeometry, base: THREE.Material) {
  const g = new THREE.InstancedBufferGeometry(), at = new Float32Array(COPIES), u = { uAngle: { value: 0 }, uSweep: { value: 0 }, uBend: { value: 0 }, uFaint: { value: 1 } }; for (const [k, v] of Object.entries(blades.attributes)) g.setAttribute(k, v); g.index = blades.index;
  for (let i = 0; i < COPIES; i++) at[i] = (i + 0.5) / COPIES - 0.5; g.setAttribute('aMoment', new THREE.InstancedBufferAttribute(at, 1)); g.instanceCount = COPIES;
  const m = base.clone(); m.transparent = true; m.depthWrite = false; m.customProgramCacheKey = () => 'prop-sweep';
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMoment; uniform float uAngle, uSweep, uBend; mat3 turnY(float a){ float c = cos(a), s = sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }')
      .replace('#include <beginnormal_vertex>', `float ang = uAngle + aMoment*uSweep; { vec4 q = projectionMatrix*modelViewMatrix*vec4(turnY(ang)*position,1.), h = projectionMatrix*modelViewMatrix*vec4(0.,0.,0.,1.); if (q.w > .01 && h.w > .01) ang += uBend*clamp(h.y/h.w - q.y/q.w, -1.5, 1.5)*.5; }
        mat3 trn = turnY(ang); vec3 objectNormal = trn*normal;`).replace('#include <begin_vertex>', 'vec3 transformed = trn*position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFaint;').replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = uFaint;'); };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return { mesh, u };
}

/** The freestyle quad, built by tools/build-quad.py. Without the file the code-built frame below stands in. */
let quad: THREE.Group | null = null;
export async function loadQuad() { if (!quad) try { quad = (await new GLTFLoader().loadAsync('/fly/quad.glb')).scene; } catch (e) { console.warn('No quad model, using the plain one', e); } }
/** Shorten a modelled propeller's blades: whatever stuck out past the break folds down to a ragged end. */
function snap(whole: ArrayLike<number>, to: THREE.BufferAttribute, R: number, left: readonly number[]) {
  for (let i = 0; i < to.count; i++) { const x = whole[i * 3], y = whole[i * 3 + 1], z = whole[i * 3 + 2], q = Math.hypot(x, z), b = (Math.round(Math.atan2(-z, x) / 2.0944) + 3) % 3, end = left[b] >= 1 ? 1e9 : (left[b] + 0.05 * Math.sin(x * 900 + z * 700)) * R, k = q > end ? end / q : 1; to.setXYZ(i, x * k, y, z * k); } to.needsUpdate = true;
}

export class DroneModel {
  group = new THREE.Group(); private props: { m: THREE.Mesh; blur: ReturnType<typeof sweep>; a: number; R: number; dir: number; turn: number; eff: number; whole?: ArrayLike<number> }[] = []; private bells: THREE.Object3D[] = []; private blade: THREE.Material; private front: THREE.Group; bombs: THREE.Object3D[] = []; private team: THREE.Object3D[] = []; private stride = 0;
  constructor(mats: Mats, public type: AirframeId, wheelbase: number, propD: number, /** See-through, for the ghost of an earlier run */ faint = false) {
    this.blade = mats.prop; if (type === 'freestyle' && quad) { this.front = new THREE.Group(); this.modelled(quad, mats, propD / 2, faint); return; }
    if (type === 'dropper') { this.front = new THREE.Group(); this.bomber(mats, wheelbase / 2, propD / 2); return; }
    if (type === 'sleigh') { this.front = new THREE.Group(); this.sleigh(mats); return; }
    const k = new Kit(0.0012), fore = new Kit(0.0012), W = wheelbase / 2, a = W / Math.SQRT2, u = wheelbase / 0.295, mr = 0.0165;
    // Frame: two carbon plates on standoffs, arms clamped between
    k.plan('carbon', ([[-0.022, -0.082], [0.022, -0.082], [0.027, -0.05], [0.021, 0], [0.027, 0.05], [0.022, 0.09], [-0.022, 0.09], [-0.027, 0.05], [-0.021, 0], [-0.027, -0.05]] as [number, number][]).map(([x, z]) => [x * u, z * u]), 0.0028, 0, 0.031, 0, 0.0005);
    k.plan('carbon', ([[-0.03, -0.045], [0.03, -0.045], [0.03, 0.045], [-0.03, 0.045]] as [number, number][]).map(([x, z]) => [x * u, z * u]), 0.003, 0, -0.0045, 0, 0.0005); k.box('carbon', 0.04 * u, 0.0025, 0.17 * u, 0, 0.006, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const yaw = Math.atan2(sx, sz), n = sz < 0 ? fore : k; n.box('carbon', 0.0155 * u, 0.006, W * 1.02, sx * a / 2, 0.0005, sz * a / 2, { ry: yaw }); n.cyl('carbon', mr * 1.05, 0.006, sx * a, 0.0005, sz * a, 'y', 26); motor(n, sx * a, 0.0035, sz * a, mr); n.box('dark', 0.011 * u, 0.004, 0.032 * u, sx * a * 0.55, 0.006, sz * a * 0.55, { ry: yaw });
      for (let i = 0; i < 3; i++) { const o = (i - 1) * 0.0028; wire(n, 'tpu', 0.0011, [sx * a * 0.62 + o * sz, 0.0075, sz * a * 0.62 - o * sx], [sx * a * 0.8 + o * sz, 0.0065, sz * a * 0.8 - o * sx], [sx * (a - mr * 0.6) + o * sz, 0.007, sz * (a - mr * 0.6) - o * sx]); }
      k.cyl('red', 0.0026, 0.024, sx * 0.017 * u, 0.019, sz * 0.068 * u, 'y', 10); k.cyl('zinc', 0.0032, 0.0022, sx * 0.017 * u, 0.0352, sz * 0.068 * u, 'y', 10); }
    // Electronics stack, capacitor and video transmitter
    for (const [y, s] of [[0.0115, 0.041], [0.0195, 0.036]]) { k.box('pcb', s, 0.0016, s, 0, y, 0); for (let i = 0; i < 9; i++) k.box(i % 4 ? 'dark' : 'zinc', 0.005 + (i % 3) * 0.002, 0.0016, 0.005, ((i % 3) - 1) * 0.0115, y + 0.0014, (Math.floor(i / 3) - 1) * 0.0115); } k.box('zinc', 0.03, 0.009, 0.034, 0, 0.014, 0.055 * u); for (let i = 0; i < 6; i++) k.box('dark', 0.03, 0.004, 0.0016, 0, 0.02, 0.043 * u + i * 0.005); k.cyl('dark', 0.0055, 0.022, 0.017 * u, 0.018, 0.034 * u, 'z', 14);
    // Pack: shrink-wrapped cells, two straps, balance lead and main lead
    const bw = 0.046 * u, bh = 0.044 * u, bl = 0.142 * u, by = 0.0345 + bh / 2, bz = 0.008; { const p = new Kit(0.005); p.base = k.base; p.box('wrap', bw, bh, bl, 0, by, bz); for (const [m, g] of p.parts) g.forEach((q) => k.geo(m, q)); } k.box('white', bw * 1.004, bh * 0.42, bl * 0.42, 0, by, bz); k.box('dark', bw * 0.9, bh * 0.9, 0.003, 0, by, bz + bl / 2);
    for (const z of [-0.03 * u, 0.044 * u]) { for (const s of [-1, 1]) k.box('tpu', 0.0016, bh + 0.008, 0.018, s * (bw / 2 + 0.001), by - 0.002, z); k.box('tpu', bw + 0.004, 0.0016, 0.018, 0, by + bh / 2 + 0.001, z); k.box('dark', 0.022, 0.0026, 0.019, 0.004, by + bh / 2 + 0.0026, z); }
    wire(k, 'red', 0.0026, [0.008, by, bz + bl / 2], [0.012, by - 0.004, bz + bl / 2 + 0.022], [0.012, 0.022, bz + bl / 2 + 0.024], [0.007, 0.014, 0.075 * u]); wire(k, 'dark', 0.0026, [-0.004, by, bz + bl / 2], [0, by - 0.006, bz + bl / 2 + 0.026], [0.002, 0.022, bz + bl / 2 + 0.028], [-0.002, 0.014, 0.075 * u]); k.box('red', 0.016, 0.008, 0.02, 0.006, 0.026, bz + bl / 2 + 0.024, { rx: 1.2 }); wire(k, 'white', 0.0014, [-0.014, by + 0.006, bz + bl / 2], [-0.02, by + 0.01, bz + bl / 2 + 0.014], [-0.02, by + bh / 2, bz + bl / 2 - 0.02]);
    // Camera in printed cheeks
    const cz = -0.092 * u; for (const s of [-1, 1]) k.box('tpu', 0.0028, 0.027, 0.026, s * 0.0118, 0.0185, cz + 0.008); k.box('dark', 0.019, 0.019, 0.017, 0, 0.019, cz, { rx: -TILT }); { const g = new THREE.CylinderGeometry(0.0072, 0.0078, 0.014, 22); g.rotateX(Math.PI / 2); k.geo('dark', g, 0, 0.0235, cz - 0.0135, { rx: -TILT }); const l = new THREE.SphereGeometry(0.0062, 18, 10); l.scale(1, 1, 0.45); k.geo('glass', l, 0, 0.0258, cz - 0.0198, { rx: -TILT }); }
    // Antennas: circular-polarised video at the back, control-link dipole across the rear
    wire(k, 'dark', 0.0019, [0.004, 0.03, 0.085 * u], [0.006, 0.05, 0.105 * u], [0.006, 0.092 * u, 0.122 * u]); k.cyl('tpu', 0.0095, 0.016, 0.006, 0.099 * u, 0.125 * u, 'y', 20, 0.0082); wire(k, 'dark', 0.0011, [-0.05, 0.028, 0.093 * u], [0, 0.03, 0.095 * u], [0.05, 0.028, 0.093 * u]); k.box('tpu', 0.05, 0.007, 0.012, 0, 0.028, 0.089 * u);
    if (type === 'strike') { warhead(k, 0, -0.044, 0.075, 1.12); for (const z of [-0.022, 0.03]) { const g = new THREE.TorusGeometry(0.0315, 0.0013, 5, 28); k.geo('white', g, 0, -0.0405, z); } k.box('tpu', 0.026, 0.02, 0.09, 0, -0.016, 0); }
    this.group.add(k.build(mats), this.front = fore.build(mats));
    for (const sz of [-1, 1]) for (const sx of [1, -1]) { const y = 0.0035 + mr * 1.5, geo = propeller(propD / 2, sx * sz), m = new THREE.Mesh(geo, mats.prop), blur = sweep(geo, mats.prop), a0 = sx * 0.7 + sz * 1.9; m.castShadow = m.receiveShadow = true; m.position.set(sx * a, y, sz * a); blur.mesh.position.copy(m.position); m.rotation.y = a0; blur.mesh.visible = false; this.group.add(m, blur.mesh); this.props.push({ m, blur, a: a0, R: propD / 2, dir: sx * sz, turn: -sx * sz, eff: 1 }); }
  }
  /** Heavy six-rotor bomber: round booms off a stacked hub, two big packs on top, six munitions in a row underneath, tall skids. */
  private bomber(mats: Mats, L: number, R: number) {
    const k = new Kit(0.0014), fore = new Kit(0.0014), mr = 0.0265, y0 = 0.02, hub = (r: number, cut: number): [number, number][] => [30, 90, 150, 210, 270, 330].flatMap((d) => [d - cut, d + cut].map((e): [number, number] => [Math.sin(e * Math.PI / 180) * r, -Math.cos(e * Math.PI / 180) * r]));
    k.plan('carbon', hub(0.142, 11), 0.003, 0, 0, 0, 0.0006); k.plan('carbon', hub(0.142, 11), 0.003, 0, 0.04, 0, 0.0006);
    // Booms, in the order the physics has its rotors: front right, front left, back right, back left, right, left
    [30, 330, 150, 210, 90, 270].forEach((deg, i) => {
      const a = deg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), n = i < 2 ? fore : k, yaw = Math.atan2(dx, dz), at = (r: number, side = 0): [number, number] => [dx * r + dz * side, dz * r - dx * side], turn = [1, -1, 1, -1, -1, 1][i];
      const tube = new THREE.CylinderGeometry(0.0125, 0.0125, L - 0.06, 26); tube.rotateX(Math.PI / 2); const [mx, mz] = at((L + 0.06) / 2); n.geo('dark', tube, mx, y0, mz, { ry: yaw });
      for (const r of [0.082, 0.128]) { const [x, z] = at(r); k.box('dark', 0.034, 0.036, 0.016, x, y0, z, { ry: yaw }); for (const s of [-1, 1]) { const [u, v] = at(r, s * 0.0125); k.cyl('zinc', 0.0029, 0.0026, u, 0.0428, v, 'y', 10); } }
      // Folding joint, motor clamp with the speed controller slung below it, and a heat sink
      const [jx, jz] = at(0.168); n.box('dark', 0.031, 0.031, 0.03, jx, y0, jz, { ry: yaw }); const [px, pz] = at(0.168, 0.0185); n.cyl('zinc', 0.0042, 0.012, px, y0, pz, 'y', 12);
      const [ex, ez] = at(L); n.box('dark', 0.035, 0.03, 0.05, ex, y0, ez, { ry: yaw }); n.cyl('dark', mr * 1.04, 0.005, ex, y0 + 0.017, ez, 'y', 30); motor(n, ex, y0 + 0.0195, ez, mr);
      const [cx, cz] = at(L - 0.062); n.box('dark', 0.03, 0.013, 0.058, cx, y0 - 0.02, cz, { ry: yaw }); for (let f = -3; f <= 3; f++) { const [u, v] = at(L - 0.062 + f * 0.0072); n.box('zinc', 0.027, 0.004, 0.0022, u, y0 - 0.0275, v, { ry: yaw }); }
      // Supply and signal leads tied along the boom
      for (const [mat, s] of [['red', -0.0058], ['dark', 0.0058]] as const) { const P = (r: number, y: number): [number, number, number] => { const [u, v] = at(r, s); return [u, y, v]; }; wire(n, mat, 0.0023, P(0.13, 0.012), P(0.19, y0 - 0.0135), P(L * 0.62, y0 - 0.0145), P(L - 0.095, y0 - 0.019)); }
      for (const r of [0.21, 0.255]) { const g = new THREE.TorusGeometry(0.0146, 0.0012, 6, 22), [u, v] = at(r); n.geo('dark', g, u, y0 - 0.0015, v, { ry: yaw }); }
      const y = y0 + 0.0195 + mr * 1.5, geo = propeller(R, -turn), m = new THREE.Mesh(geo, mats.prop), blur = sweep(geo, mats.prop), a0 = i * 1.37 + 0.4; m.castShadow = m.receiveShadow = true; m.position.set(ex, y, ez); blur.mesh.position.copy(m.position); m.rotation.y = a0; blur.mesh.visible = false; this.group.add(m, blur.mesh); this.props.push({ m, blur, a: a0, R, dir: -turn, turn, eff: 1 });
    });
    // Flight controller, power board and receivers between the plates
    k.box('pcb', 0.07, 0.0018, 0.09, 0, 0.008, 0); for (let i = 0; i < 14; i++) k.box(i % 3 ? 'dark' : 'zinc', 0.008 + (i % 4) * 0.003, 0.004, 0.009, ((i % 4) - 1.5) * 0.016, 0.011, (Math.floor(i / 4) - 1.5) * 0.02); k.box('dark', 0.044, 0.016, 0.052, 0, 0.026, 0); k.box('zinc', 0.034, 0.012, 0.04, 0.03, 0.02, 0.085); k.box('dark', 0.03, 0.012, 0.045, -0.034, 0.02, 0.085);
    // Two packs side by side, strapped down
    const bw = 0.074, bh = 0.066, bl = 0.205, by = 0.046 + bh / 2; { const p = new Kit(0.007); for (const s of [-1, 1]) p.box('wrap', bw, bh, bl, s * (bw / 2 + 0.002), by, 0); for (const [m, g] of p.parts) g.forEach((q) => k.geo(m, q)); }
    k.box('tpu', bw * 2 + 0.016, 0.004, bl * 0.96, 0, 0.0435, 0);
    for (const s of [-1, 1]) { const x = s * (bw / 2 + 0.002); k.box('white', bw * 0.62, 0.0008, bl * 0.3, x, by + bh / 2 + 0.0001, 0.004); k.box('dark', bw * 0.46, 0.0009, 0.007, x, by + bh / 2 + 0.0002, -0.012); k.box('dark', bw * 0.36, 0.0009, 0.004, x, by + bh / 2 + 0.0002, 0.004); k.box('dark', bw * 0.9, bh * 0.88, 0.003, x, by, bl / 2);
      wire(k, 'red', 0.0034, [x + 0.012, by + 0.008, bl / 2], [x + 0.014, by, bl / 2 + 0.028], [x * 0.6, 0.05, bl / 2 + 0.034], [x * 0.35, 0.026, 0.098]); wire(k, 'dark', 0.0034, [x - 0.006, by + 0.008, bl / 2], [x - 0.004, by - 0.004, bl / 2 + 0.033], [x * 0.5, 0.044, bl / 2 + 0.038], [x * 0.25, 0.02, 0.1]); wire(k, 'white', 0.0016, [x - 0.02, by + 0.014, bl / 2], [x - 0.024, by + 0.02, bl / 2 + 0.014], [x - 0.018, by + bh / 2 + 0.002, bl / 2 - 0.02]); k.box('dark', 0.02, 0.011, 0.024, x * 0.6, 0.052, bl / 2 + 0.034, { rx: 1.1 }); }
    for (const z of [-0.062, 0.062]) { for (const s of [-1, 1]) k.box('tpu', 0.0018, bh + 0.008, 0.025, s * (bw + 0.0032), by - 0.002, z); k.box('tpu', bw * 2 + 0.008, 0.0018, 0.025, 0, by + bh / 2 + 0.0012, z); k.box('dark', 0.03, 0.0032, 0.027, 0.02, by + bh / 2 + 0.003, z); }
    // Satellite receiver on a mast at the back, video and control antennas
    k.cyl('carbon', 0.0036, 0.125, 0.052, 0.1, 0.118, 'y', 14); k.cyl('dark', 0.0105, 0.01, 0.052, 0.044, 0.118, 'y', 18); k.cyl('dark', 0.029, 0.007, 0.052, 0.163, 0.118, 'y', 34); k.cyl('white', 0.0285, 0.012, 0.052, 0.172, 0.118, 'y', 34, 0.024);
    wire(k, 'dark', 0.0021, [-0.05, 0.03, 0.112], [-0.052, 0.07, 0.126], [-0.052, 0.14, 0.13]); k.cyl('tpu', 0.0105, 0.018, -0.052, 0.147, 0.131, 'y', 20, 0.009); for (const s of [-1, 1]) wire(k, 'dark', 0.0014, [s * 0.02, 0.03, 0.124], [s * 0.05, 0.022, 0.15], [s * 0.1, 0.004, 0.172]);
    // Nose camera on a damped bracket below the front plate
    k.box('carbon', 0.042, 0.003, 0.18, 0, -0.006, -0.19); for (const s of [-1, 1]) { k.box('dark', 0.003, 0.046, 0.032, s * 0.0165, -0.028, -0.262); k.cyl('tpu', 0.005, 0.009, s * 0.016, -0.001, -0.125, 'y', 14); } k.box('dark', 0.029, 0.029, 0.026, 0, -0.036, -0.266, { rx: 0.2 }); { const g = new THREE.CylinderGeometry(0.0105, 0.0112, 0.016, 26); g.rotateX(Math.PI / 2); k.geo('dark', g, 0, -0.033, -0.286, { rx: 0.2 }); const l = new THREE.SphereGeometry(0.009, 20, 12); l.scale(1, 1, 0.45); k.geo('glass', l, 0, -0.0315, -0.294, { rx: 0.2 }); }
    // Release rail: two carbon bars, a servo and hook for each munition. The outer ones go first, side about side
    for (const z of [-0.05, 0.05]) { k.box('carbon', 0.36, 0.014, 0.012, 0, -0.03, z); for (const x of [-0.05, 0.05]) k.cyl('red', 0.004, 0.024, x, -0.0125, z, 'y', 12); }
    for (const p of [-0.5, 0.5, -1.5, 1.5, -2.5, 2.5]) { const x = p * 0.062; k.box('dark', 0.024, 0.022, 0.05, x, -0.033, 0); k.box('zinc', 0.008, 0.014, 0.014, x, -0.047, -0.012); k.box('zinc', 0.008, 0.014, 0.014, x, -0.047, 0.03); wire(k, 'dark', 0.0013, [x, -0.026, 0.024], [x * 0.9, -0.018, 0.045], [x * 0.4, -0.006, 0.07]); const b = new Kit(0.001); munition(b, 0, 0, 0); const g = b.build(mats); g.scale.setScalar(1.25); g.position.set(x, -0.08, 0); this.bombs.push(g); this.group.add(g); }
    // Skids: splayed legs, a cross bar and foam-wrapped feet
    for (const x of [-1, 1]) { for (const z of [-1, 1]) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.095, -0.004, 0.075], [0.19, -0.05, 0.088], [0.222, -0.12, 0.096], [0.235, -0.19, 0.1]].map(([a, b, c]) => new THREE.Vector3(a * x, b, c * z))), 20, 0.0078, 14); k.geo('carbon', g); k.box('dark', 0.034, 0.016, 0.03, x * 0.098, -0.008, z * 0.076); k.box('dark', 0.022, 0.022, 0.022, x * 0.235, -0.19, z * 0.1); } k.cyl('carbon', 0.0075, 0.4, x * 0.235, -0.192, 0, 'z', 18); for (const z of [-1, 1]) k.cyl('tpu', 0.0125, 0.07, x * 0.235, -0.192, z * 0.17, 'z', 18); }
    this.group.add(k.build(mats), this.front = fore.build(mats));
  }
  /** Santa's sleigh: he drives from the bench, six presents are piled behind him, and four reindeer pull. The team counts as the front, so he sees it in flight. No rotors. */
  private sleigh(mats: Mats) {
    const k = new Kit(0.004), reins = new Kit(), rim: [number, number][] = [[0.35, 0.17], [0.26, 0.08], [0.08, 0.045], [-0.12, 0.02], [-0.24, 0.06], [-0.35, 0.12]];
    for (const s of [-1, 1]) {
      const x = s * 0.17; k.profile('red', [[-0.3, -0.11], [0.29, -0.11], [0.36, 0.02], [0.375, 0.165], ...rim, [-0.39, 0.08], [-0.37, -0.02]], 0.02, x, 0, 0, 0.004); wire(k, 'copper', 0.008, ...rim.map(([z, y]): [number, number, number] => [x, y + 0.004, z]));
      wire(k, 'copper', 0.009, [x, -0.19, 0.4], [x, -0.191, 0.1], [x, -0.191, -0.24], [x, -0.165, -0.4], [x, -0.09, -0.47], [x, -0.04, -0.43], [x, -0.06, -0.395]); for (const z of [-0.2, 0.2]) k.cyl('copper', 0.007, 0.09, x, -0.148, z, 'y', 10);
    }
    k.box('red', 0.34, 0.014, 0.62, 0, -0.105, 0); k.box('red', 0.34, 0.27, 0.016, 0, 0.03, 0.345, { rx: 0.2 }); k.box('red', 0.34, 0.2, 0.016, 0, 0.0, -0.36, { rx: -0.15 }); k.box('wood', 0.32, 0.07, 0.25, 0, -0.065, 0.2); k.box('wood', 0.32, 0.08, 0.12, 0, -0.045, -0.03);
    // Santa
    ball(k, 'red', 0.088, 0.1, 0.08, 0, 0.085, -0.035); k.cyl('dark', 0.0865, 0.02, 0, 0.06, -0.035, 'y', 28); k.box('copper', 0.03, 0.026, 0.008, 0, 0.06, -0.122); for (let i = 0; i < 3; i++) ball(k, 'cloth', 0.009, 0.009, 0.006, 0, 0.09 + i * 0.026, -0.114 + i * 0.006);
    ball(k, 'cream', 0.045, 0.048, 0.044, 0, 0.215, -0.045); ball(k, 'cloth', 0.046, 0.055, 0.03, 0, 0.185, -0.075); for (const s of [-1, 1]) { ball(k, 'dark', 0.005, 0.006, 0.004, s * 0.016, 0.226, -0.087); ball(k, 'cloth', 0.02, 0.008, 0.01, s * 0.015, 0.204, -0.098, { rz: s * 0.3 }); } ball(k, 'red', 0.008, 0.008, 0.008, 0, 0.215, -0.094);
    { const g = new THREE.TorusGeometry(0.043, 0.012, 8, 26); g.rotateX(Math.PI / 2); k.geo('cloth', g, 0, 0.246, -0.043); } k.geo('red', new THREE.ConeGeometry(0.044, 0.11, 24), 0, 0.297, -0.034, { rx: 0.25 }); ball(k, 'cloth', 0.016, 0.016, 0.016, 0, 0.35, -0.02);
    for (const s of [-1, 1]) { wire(k, 'red', 0.024, [s * 0.075, 0.14, -0.04], [s * 0.105, 0.09, -0.085], [s * 0.06, 0.075, -0.155]); ball(k, 'cloth', 0.027, 0.027, 0.012, s * 0.06, 0.075, -0.158); ball(k, 'dark', 0.022, 0.022, 0.024, s * 0.058, 0.075, -0.182); wire(k, 'red', 0.03, [s * 0.04, 0.02, -0.06], [s * 0.05, 0.01, -0.15], [s * 0.052, -0.06, -0.19]); k.box('dark', 0.052, 0.035, 0.085, s * 0.052, -0.08, -0.205); }
    // The load, dropped from the top of the pile down
    [[-0.1, 0.17], [0.1, 0.17], [0, 0.17], [-0.1, 0.275], [0.1, 0.275], [0, 0.275]].forEach(([x, z], i) => { const p = new Kit(0.003); present(p, 0, 0, 0, i + 1); const g = p.build(mats); g.position.set(x, 0.018 + (x ? 0 : 0.02), z); g.rotation.y = i * 0.9 % 0.4 - 0.2; this.bombs.push(g); this.group.add(g); });
    // Two pairs in harness, one with a nose to see by
    for (const [x, z, red] of [[-0.12, -0.99, false], [0.12, -0.99, true], [-0.12, -0.61, false], [0.12, -0.61, false]] as [number, number, boolean][]) { const d = reindeer(mats, red); d.position.set(x, 0, z); this.team.push(d); this.front.add(d); }
    for (const s of [-1, 1]) { wire(reins, 'dark', 0.0025, [s * 0.058, 0.078, -0.19], [s * 0.09, 0.05, -0.38], [s * 0.12, 0.028, -0.62], [s * 0.12, 0.028, -1.045]); for (const d of [-1, 1]) wire(reins, 'dark', 0.003, [s * 0.13, -0.05, -0.37], [s * 0.12 + d * 0.05, -0.035, -0.55], [s * 0.12 + d * 0.05, -0.035, -1.045]); }
    this.front.add(reins.build(mats)); this.group.add(k.build(mats), this.front);
  }
  /** Dress the Blender model in the world's own materials, so it sits in the light like everything else. */
  private modelled(src: THREE.Group, mats: Mats, R: number, faint: boolean) {
    const own: Record<string, THREE.Material> = { mount: new THREE.MeshStandardMaterial({ color: 0xe8480c, roughness: 0.62 }), anod: new THREE.MeshStandardMaterial({ color: 0xd8440e, roughness: 0.3, metalness: 0.85 }), yellow: new THREE.MeshStandardMaterial({ color: 0xd9a514, roughness: 0.5 }), rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 }), white: new THREE.MeshStandardMaterial({ color: 0xdedcd4, roughness: 0.55 }), blades: new THREE.MeshPhysicalMaterial({ color: 0x1f8fd6, roughness: 0.24, clearcoat: 0.6, clearcoatRoughness: 0.15, side: THREE.DoubleSide }) }, thin = new Map<string, THREE.Material>();
    const of = (n: string) => { const m = own[n] ?? mats[n as MatId] ?? mats.dark; if (!faint) return m; let t = thin.get(n); if (!t) { t = m.clone(); t.transparent = true; t.opacity = 0.42; thin.set(n, t); } return t; };
    const dress = (node: THREE.Object3D) => { const k = new Kit(), names = new Map<string, MatId>(), g = new THREE.Group(); node.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const n = (m.material as THREE.Material).name, key = n as MatId; names.set(n, key); k.geo(key, m.geometry); }); for (const m of k.build(Object.fromEntries([...names].map(([n]) => [n, of(n)])) as unknown as Mats).children.slice()) { m.castShadow = m.receiveShadow = !faint; g.add(m); } g.position.copy(node.position); return g; };
    this.blade = of('blades'); const node = (n: string) => src.getObjectByName(n)!; this.group.add(dress(node('body')), this.front = dress(node('front')));
    for (let i = 0; i < 4; i++) {
      const bell = dress(node(`bell_${i}`)), hub = node(`prop_${i}`), geo = (dress(hub).children[0] as THREE.Mesh).geometry, m = new THREE.Mesh(geo, this.blade), blur = sweep(geo, own.blades); m.position.copy(hub.position); blur.mesh.position.copy(hub.position); m.castShadow = m.receiveShadow = !faint; blur.mesh.visible = false; m.rotation.y = i * 1.9 + 0.5; this.bells.push(bell); this.group.add(bell, m, blur.mesh);
      this.props.push({ m, blur, a: i * 1.9 + 0.5, R, dir: i === 0 || i === 3 ? 1 : -1, turn: i === 0 || i === 3 ? 1 : -1, eff: 1, whole: Float32Array.from(geo.getAttribute('position').array) });
    }
  }
  private solid = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(); private static unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  /** Flown from its own camera: the whole craft still casts a shadow, but only the props, front motors and front arms are drawn. */
  ghost(on: boolean) { if (on === this.solid.size > 0) return; if (on) { const keep = new Set<THREE.Object3D>(this.props.flatMap((p) => [p.m, p.blur.mesh])); for (const f of [this.front, ...this.bells.slice(0, 2)]) f.traverse((o) => keep.add(o)); this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !keep.has(m)) { this.solid.set(m, m.material); m.material = DroneModel.unseen; } }); } else { this.solid.forEach((v, m) => { m.material = v; }); this.solid.clear(); } }
  /** Snap or replace blades to match each rotor's remaining thrust. Only touches rotors that changed. */
  damage(eff: ArrayLike<number>) {
    this.props.forEach((p, i) => { const e = Math.round((eff[i] ?? 1) * 50) / 50; if (e === p.eff) return; p.eff = e; if (p.whole) { snap(p.whole, p.m.geometry.getAttribute('position') as THREE.BufferAttribute, p.R, bladesLeft(e, i * 2 + 1)); return; } const g = propeller(p.R, p.dir, bladesLeft(e, i * 2 + 1)); // same layout, so the solid and blurred blades both take the new shape
      for (const k of ['position', 'normal'] as const) { const a = p.m.geometry.getAttribute(k) as THREE.BufferAttribute; a.array.set(g.getAttribute(k).array); a.needsUpdate = true; } });
  }
  /** Motor speeds in rad/s, in the order the physics uses. */
  spin(om: ArrayLike<number>, dt: number, mats: Mats) {
    if (this.team.length) { this.stride += dt * Math.min(14, (om[0] ?? 0) / 45); this.team.forEach((d, i) => { d.rotation.x = Math.sin(this.stride + i * 1.8) * 0.1; }); }
    this.props.forEach((p, i) => {
      const w = om[i] ?? 0, dir = p.turn, arc = w * SHUTTER, moving = arc > 0.03, { u, mesh } = p.blur; p.a = (p.a + w * dt * dir) % 6.2832; p.m.rotation.y = p.a; mesh.visible = moving; p.m.material = moving ? DroneModel.unseen : this.blade; if (this.bells[i]) this.bells[i].rotation.y = p.a; void mats;
      // Share of the exposure a blade spends over any one spot, split across the copies that land there
      const share = Math.min(0.985, 0.3 / Math.max(arc, 1e-3)), hits = COPIES * Math.min(1, 0.3 / Math.max(arc, 1e-3)); u.uAngle.value = p.a; u.uSweep.value = arc * dir; u.uBend.value = w * READOUT * dir; u.uFaint.value = 1 - (1 - share) ** (1 / Math.max(1, hits));
    });
  }
}

/** What the strike camera sees of its own load, in camera space. */
export function makeNose(mats: Mats): THREE.Group { const k = new Kit(0.0012); warhead(k, 0, -0.158, 0.02, 1.12); for (const z of [-0.1, -0.05]) { const g = new THREE.TorusGeometry(0.0315, 0.0014, 5, 28); k.geo('white', g, 0, -0.154, z); } const g = k.build(mats); g.traverse((o) => { o.castShadow = false; }); return g; }
