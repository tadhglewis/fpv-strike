// Our own models: the twin 23 mm autocannon, 40-tube rocket launcher and machine gun that ride on the scanned vehicles, with simple ones built in code in case a file is missing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Kit, weather, type MatId } from './kit';

export type Mats = Record<MatId, THREE.Material>;
/** Burnt-out finish for each vehicle material. Kept beside the meshes because cloning turns userData into plain JSON. */
export const charredOf = new Map<THREE.Material, THREE.Material>();
const sets = new WeakMap<Mats, Mats>();
/** The world's materials with paint and metal matched to the scanned vehicles: the same faded olive, dust and mud, and gunmetal that has been handled. */
export function army(mats: Mats): Mats {
  let a = sets.get(mats); if (a) return a; const src = mats.paint as THREE.MeshStandardMaterial;
  const mk = (m: THREE.MeshStandardMaterial, tone = '') => { const burnt = weather(m.clone(), 'charred'); burnt.side = THREE.DoubleSide; weather(m, 'dusty'); if (tone) { const f = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { f(s, r); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${tone}`); }; m.customProgramCacheKey = () => 'army' + tone.length; } charredOf.set(m, burnt); return m; };
  // The painted-metal scan is a cold green; the trucks are a warmer, browner olive that has faded in patches and chipped where it is handled
  const drab = mk(new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughness: 0.74, metalness: 0.1 }), `{ float g = dot(diffuseColor.rgb, vec3(.3,.55,.15)), fade = kn(vL*1.3+9.)*.6+kn(vL*3.7)*.4, worn = smoothstep(.70,.79, kn(vL*17.)*.55+kn(vL*5.)*.5), run = smoothstep(.5,.9, kn(vec3(vL.x*9.,vL.y*.7,vL.z*9.)))*(1.-abs(normalize(vLN).y));
    vec3 c = vec3(.128,.130,.076)*(.42+g*9.)*(.78+.42*fade); c = mix(c, diffuseColor.rgb*1.6, smoothstep(.02,.07,diffuseColor.r-diffuseColor.g)); c = mix(c, vec3(.062,.052,.042), worn*.55); diffuseColor.rgb = mix(c, c*vec3(.55,.5,.45), run*.4); }`);
  const metal = (color: number, roughness: number, metalness: number) => mk(new THREE.MeshStandardMaterial({ color, roughness, metalness }), 'diffuseColor.rgb *= .7+.65*(kn(vL*4.)*.5+kn(vL*vec3(26.,26.,5.))*.5);');
  a = { ...mats, drab, dark: metal(0x26282a, 0.52, 0.55), steel: metal(0x5a5c5c, 0.5, 0.75) }; sets.set(mats, a); return a;
}
const built = new WeakMap<Mats, Map<string, THREE.Object3D>>();
/** Build a part once per world and hand out copies that share its geometry. */
export function once<T extends THREE.Object3D>(mats: Mats, key: string, make: () => T): T { let m = built.get(mats); if (!m) built.set(mats, m = new Map()); let o = m.get(key); if (!o) m.set(key, o = make()); return o.clone(true) as T; }

/** Models made by tools/build-vehicles.py. Any that fail to load are replaced by the ones built in code below. */
export type Made = 'flak' | 'rockets' | 'mg' | 'carrier';
const made = new Map<Made, THREE.Object3D>();
export const loadMade = () => Promise.all((['flak', 'rockets', 'mg', 'carrier'] as Made[]).map(async (id) => { try { made.set(id, (await new GLTFLoader().loadAsync(`/vehicles/${id}.glb`)).scene); } catch (e) { console.warn(`Vehicle part ${id} did not load, using the simple one`, e); } }));
// Must match PAL in tools/build-vehicles.py: colour, roughness, metalness
const PALETTE: [number, number, number][] = [[0x2b2d2e, 0.5, 0.6], [0x66686a, 0.42, 0.8], [0x84765a, 1, 0], [0x7a5b38, 0.85, 0], [0x4b4a38, 0.95, 0], [0x17181a, 0.9, 0], [0x0c0b0a, 1, 0], [0xa07a35, 0.35, 0.85], [0x94928a, 0.85, 0], [0x10161a, 0.08, 0.6], [0x7c1410, 0.4, 0], [0x454a34, 0.6, 0.15], [0xa0572c, 0.4, 0.8], [0xa8681a, 0.4, 0]];
/** The two finishes our own models use. Vertex colour holds baked shade (r), bare edges (g) and each plate's own tone (b). */
function finishes(mats: Mats): Record<string, THREE.Material> {
  let f = finished.get(mats); if (f) return f; const src = mats.paint as THREE.MeshStandardMaterial, W = 16, col = new Uint8Array(W * 4), arm = new Uint8Array(W * 4); PALETTE.forEach(([c, r, m], i) => { col.set([c >> 16, (c >> 8) & 255, c & 255, 255], i * 4); arm.set([255, r * 255, m * 255, 255], i * 4); });
  const tex = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataTexture(d, W, 1, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.NearestFilter; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }, A = tex(arm, false);
  const mk = (src: THREE.MeshStandardMaterial, key: string, tone: string, up = 0) => { const m = src.clone(); m.vertexColors = true; const burnt = m.clone(); burnt.side = THREE.DoubleSide; weather(m, 'dusty'); weather(burnt, 'charred'); charredOf.set(m, burnt); for (const [q, t] of [[m, tone], [burnt, 'diffuseColor.rgb *= vColor.r;']] as const) { const base = q.onBeforeCompile, k = q.customProgramCacheKey() + key + up; q.onBeforeCompile = (s, r) => { base(s, r); if (up) s.vertexShader = s.vertexShader.replace('vL = position;', `vL = position + vec3(0.,${up.toFixed(1)},0.);`); s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `{ ${t} }`); }; q.customProgramCacheKey = () => k; } return m; };
  // The painted-metal photo is a cold green; the trucks are a warmer, browner olive. Paint fades in patches, wears to primer and steel along edges, and rain leaves streaks
  const paint = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughness: 0.72, metalness: 0.1 }), kit = new THREE.MeshStandardMaterial({ map: tex(col, true), roughnessMap: A, metalnessMap: A, roughness: 1, metalness: 1 });
  const P = `float g = dot(diffuseColor.rgb, vec3(.3,.55,.15)), ao = vColor.r, fade = kn(vL*1.3+9.)*.6+kn(vL*3.7)*.4, n1 = kn(vL*31.)*.6+kn(vL*11.)*.4, run = smoothstep(.5,.9, kn(vec3(vL.x*9.,vL.y*.7,vL.z*9.)))*(1.-abs(normalize(vLN).y));
      vec3 c = vec3(.112,.114,.063)*(.4+g*9.5)*(.62+.50*fade)*(.90+.2*vColor.b); c = mix(c, diffuseColor.rgb*1.5, smoothstep(.02,.07,diffuseColor.r-diffuseColor.g)); c = mix(c, c*vec3(.55,.5,.45), run*.55); c = mix(c, vec3(.105,.083,.055)*(.7+.5*n1), .75*smoothstep(1.25,.45,vL.y+(kn(vL*2.3)-.5)*.8+(n1-.5)*.35));
      float bare = max(vColor.g*smoothstep(.34,.60,n1), smoothstep(.70,.80,n1)*.6); c = mix(c, mix(vec3(.115,.100,.078), vec3(.20,.195,.18), smoothstep(.55,.8,kn(vL*60.))), bare*.85); c = mix(c*vec3(.42,.38,.33), c, smoothstep(.10,.80,ao)); diffuseColor.rgb = c;`;
  const K = 'float n1 = kn(vL*34.)*.55+kn(vL*vec3(9.,9.,4.))*.45, ao = vColor.r; vec3 c = diffuseColor.rgb*(.55+.45*n1+.25*kn(vL*120.))*(.82+.36*vColor.b); c = mix(c, c*1.7+.035, vColor.g*smoothstep(.35,.62,n1)*.8); diffuseColor.rgb = c*mix(vec3(.34,.30,.26), vec3(1.), smoothstep(.12,.95,ao));';
  // `high` is for turrets, guns and doors, whose own origin is well above the mud
  f = { paint: mk(paint, 'mp', P), kit: mk(kit, 'mk', K), paintHigh: mk(paint, 'mp', P, 2), kitHigh: mk(kit, 'mk', K, 2) };
  // The carrier's engine is under the rear deck.
  for (const k of ['paint', 'kit']) { const c = f[k], b = mk(k === 'paint' ? paint : kit, 'm' + k[0] + 'b', (k === 'paint' ? P : K) + ' { float h = clamp(smoothstep(1.0,2.0,vL.z)*smoothstep(1.15,1.6,vL.y)*(.75+.8*kn(vL*3.3)),0.,1.); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.012,.011,.010), vec3(.050,.034,.026), smoothstep(.5,.85,kn(vL*4.)*.5+kn(vL*19.)*.5)*.6), h*.94); }'); scorched.set(c, b); }
  finished.set(mats, f); return f;
}
/** Clean finish to the one with a burnt engine deck */
export const scorched = new Map<THREE.Material, THREE.Material>();
const finished = new WeakMap<Mats, Record<string, THREE.Material>>();
/** A copy of one of our own models in this world's materials, or null if it did not load. */
export function copyOf(id: Made, mats: Mats, friend: boolean): THREE.Object3D | null {
  if (!made.has(id)) return null; return once(mats, `made-${id}${friend}`, () => { const F = finishes(mats), o = made.get(id)!.clone(true), drop: THREE.Object3D[] = []; o.traverse((q) => { if (q.name.startsWith('mark') && !friend) drop.push(q); const m = q as THREE.Mesh; if (m.isMesh) { let high = id === 'mg'; for (let n: THREE.Object3D | null = q; n; n = n.parent) if (n.name === 'turret' || n.name.startsWith('door')) high = true; m.material = F[((m.material as THREE.Material).name === 'paint' ? 'paint' : 'kit') + (high ? 'High' : '')]; m.castShadow = m.receiveShadow = true; } }); for (const d of drop) d.removeFromParent(); return o; });
}
/** Splits a copy into the fixed bed, the turret and where the shots leave. */
function armed(o: THREE.Object3D | null) { const bed = o?.getObjectByName('bed'), turret = o?.getObjectByName('turret'), m = o?.getObjectByName('muzzle'); return bed && turret && m ? { bed, turret, muzzle: m.position.clone() } : null; }

/** Filled sandbag, longest along x, resting on y = 0 */
function sandbag() { const g = new THREE.SphereGeometry(1, 12, 8), p = g.getAttribute('position'), q = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e; for (let i = 0; i < p.count; i++) p.setXYZ(i, q(p.getX(i), 0.55) * 0.27, q(p.getY(i), 0.7) * 0.085 + 0.08, q(p.getZ(i), 0.6) * 0.165); g.computeVertexNormals(); return g; }
/** Open tube along z, visible from inside as well */
function pipe(r: number, wall: number, len: number, seg: number) {
  const pos: number[] = [], nor: number[] = [], ring = (r0: number, z0: number, r1: number, z1: number, n: (c: number, s: number) => number[]) => { for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2, P = (t: number, R: number, z: number) => [Math.cos(t) * R, Math.sin(t) * R, z], A = P(a, r0, z0), B = P(b, r0, z0), C = P(b, r1, z1), D = P(a, r1, z1), na = n(Math.cos(a), Math.sin(a)), nb = n(Math.cos(b), Math.sin(b)); pos.push(...A, ...B, ...C, ...A, ...C, ...D); nor.push(...na, ...nb, ...nb, ...na, ...nb, ...na); } }, h = len / 2, q = r - wall;
  ring(r, -h, r, h, (c, s) => [c, s, 0]); ring(q, h, q, -h, (c, s) => [-c, -s, 0]); ring(r, h, q, h, () => [0, 0, 1]); ring(q, -h, r, -h, () => [0, 0, -1]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
/** Inside of a round hole along z */
function bore(r0: number, r1: number, len: number, seg: number) { const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true).rotateX(Math.PI / 2).toNonIndexed(); for (const k of ['position', 'normal']) { const a = g.getAttribute(k); for (let i = 0; i < a.count; i += 3) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i); a.setXYZ(i, a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)); a.setXYZ(i + 1, x, y, z); } } const n = g.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return g; }
const tube = (k: Kit, m: MatId, r: number, ...p: [number, number, number][]) => k.geo(m, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.12), p.length * 5, r, 8));
/** Turning part with a tilting part inside it, called 'gun' */
function mount(t: THREE.Object3D, g: THREE.Object3D, y: number, z: number) { g.name = 'gun'; g.position.set(0, y, z); t.add(g); return t; }

interface Mounted { bed: THREE.Object3D; turret: THREE.Object3D; muzzle: THREE.Vector3 }
/** ZU-23-2 style twin autocannon. Origin is the centre of its ring, nose along -z. Trunnions at y 0.86. */
export function twinCannon(mats: Mats, friend: boolean, floor: number): Mounted {
  const own = armed(copyOf('flak', mats, friend)); if (own) return own; const bed = flakBed(mats, floor);
  const turret = once(mats, 'twin' + friend, () => {
    const t = new Kit(0.008), g = new Kit(0.006);
    t.cyl('drab', 0.6, 0.06, 0, 0.03, 0, 'y', 36); t.cyl('steel', 0.52, 0.05, 0, 0.085, 0, 'y', 36); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; t.cyl('steel', 0.014, 0.025, Math.cos(a) * 0.56, 0.07, Math.sin(a) * 0.56, 'y', 6); }
    t.box('drab', 0.74, 0.09, 1.04, 0, 0.155, 0.02); t.box('drab', 0.2, 0.08, 1.5, 0, 0.17, 0.12);
    for (const s of [-1, 1]) {
      t.profile('drab', [[-0.34, 0.2], [0.38, 0.2], [0.17, 0.88], [0.1, 0.95], [-0.1, 0.95], [-0.16, 0.88]], 0.045, s * 0.31, 0, 0, 0.006); t.box('drab', 0.03, 0.52, 0.07, s * 0.345, 0.46, 0.02); t.cyl('steel', 0.075, 0.07, s * 0.35, 0.86, 0, 'x', 20); t.cyl('drab', 0.045, 0.1, s * 0.37, 0.86, 0, 'x', 14); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; t.cyl('steel', 0.009, 0.02, s * 0.338, 0.86 + Math.cos(a) * 0.1, Math.sin(a) * 0.1, 'x', 6); }
      // Gunner's seat, foot rail and hand wheels
      tube(t, 'drab', 0.022, [s * 0.3, 0.2, 0.42], [s * 0.42, 0.22, 0.62], [s * 0.52, 0.36, 0.78], [s * 0.52, 0.45, 0.8]); t.geo('dark', new THREE.CapsuleGeometry(0.16, 0.06, 4, 16).scale(1.1, 0.25, 1), s * 0.52, 0.48, 0.78); t.box('dark', 0.32, 0.24, 0.035, s * 0.52, 0.72, 0.98, { rx: 0.18 }); tube(t, 'drab', 0.014, [s * 0.52, 0.45, 0.88], [s * 0.52, 0.55, 0.99], [s * 0.52, 0.72, 1.01]);
      tube(t, 'drab', 0.018, [s * 0.36, 0.17, 0.3], [s * 0.66, 0.15, 0.25], [s * 0.68, 0.15, -0.05], [s * 0.38, 0.17, -0.1]);
      t.geo('steel', new THREE.TorusGeometry(0.1, 0.011, 6, 22), s * 0.47, 0.7, 0.4, { rx: -0.35 }); t.cyl('steel', 0.012, 0.2, s * 0.47, 0.7, 0.4, 'x', 6); t.cyl('drab', 0.03, 0.2, s * 0.44, 0.69, 0.3, 'z', 10); t.cyl('dark', 0.014, 0.07, s * 0.56, 0.7, 0.45, 'z', 8); t.box('drab', 0.12, 0.12, 0.14, s * 0.4, 0.68, 0.18);
      // Ammunition box with its lid, straps and the belt running over into the gun
      t.box('drab', 0.24, 0.36, 0.56, s * 0.62, 0.74, -0.06); t.box('drab', 0.255, 0.03, 0.575, s * 0.62, 0.925, -0.06); for (const z of [-0.24, 0.12]) t.box('dark', 0.25, 0.37, 0.025, s * 0.622, 0.742, z); t.box('steel', 0.02, 0.05, 0.08, s * 0.752, 0.88, -0.06); tube(t, 'steel', 0.009, [s * 0.75, 0.68, -0.14], [s * 0.78, 0.68, -0.12], [s * 0.78, 0.68, 0], [s * 0.75, 0.68, 0.02]); t.box('drab', 0.3, 0.035, 0.46, s * 0.52, 0.545, -0.06); t.box('drab', 0.04, 0.3, 0.05, s * 0.4, 0.4, -0.06, { rz: s * -0.5 });
      for (let i = 0; i < 7; i++) { const a = i / 6 * 2.2; t.box('steel', 0.034, 0.045, 0.16, s * (0.42 + Math.cos(a) * 0.12), 0.93 + Math.sin(a) * 0.1, -0.08, { rz: s * a }); }
      // Splinter shield either side of the barrels
      t.box('drab', 0.62, 0.78, 0.014, s * 0.62, 0.66, -0.58, { ry: s * 0.24, rx: 0.1 }); t.box('drab', 0.6, 0.03, 0.03, s * 0.62, 0.42, -0.57, { ry: s * 0.24, rx: 0.1 }); for (let i = 0; i < 6; i++) t.cyl('steel', 0.011, 0.012, s * (0.4 + (i % 3) * 0.21), i < 3 ? 0.95 : 0.36, -0.605 + (i % 3 - 1) * 0.05 + (i < 3 ? 0.03 : -0.03), 'z', 6); tube(t, 'drab', 0.016, [s * 0.34, 0.4, -0.2], [s * 0.5, 0.42, -0.42], [s * 0.56, 0.5, -0.58]); if (friend) t.box('white', 0.24, 0.24, 0.004, s * 0.64, 0.74, -0.6, { ry: s * 0.24, rx: 0.1 });
    }
    // Sight on its arm at the left gunner's eye
    tube(t, 'drab', 0.016, [-0.34, 0.86, 0.14], [-0.42, 1.0, 0.2], [-0.42, 1.12, 0.2]); t.box('drab', 0.13, 0.15, 0.2, -0.42, 1.18, 0.16); t.cyl('dark', 0.035, 0.12, -0.42, 1.18, 0.31, 'z', 14); t.box('glass', 0.09, 0.09, 0.008, -0.42, 1.19, 0.056); t.cyl('dark', 0.006, 0.34, -0.42, 1.31, -0.02, 'z', 6); t.geo('dark', new THREE.TorusGeometry(0.06, 0.005, 5, 20), -0.42, 1.31, -0.2);
    g.box('drab', 0.46, 0.09, 0.5, 0, -0.085, 0.02); g.cyl('steel', 0.035, 0.6, 0, 0, 0, 'x', 16); g.box('drab', 0.4, 0.05, 0.05, 0, -0.03, -0.62); g.box('drab', 0.08, 0.05, 0.5, 0, -0.05, -0.4); g.box('steel', 0.36, 0.02, 0.12, 0, 0.1, 0.05);
    for (const s of [-1, 1]) {
      const x = s * 0.145; g.box('dark', 0.115, 0.15, 0.86, x, 0.01, 0.16); g.box('dark', 0.095, 0.035, 0.6, x, 0.1, 0.12); g.box('dark', 0.13, 0.06, 0.16, x, 0.03, 0.02); g.cyl('steel', 0.042, 0.16, x, 0.01, 0.65, 'z', 14); g.cyl('dark', 0.05, 0.05, x, 0.01, 0.6, 'z', 14); g.box('steel', 0.02, 0.03, 0.12, x + s * 0.066, 0.03, 0.32); for (let i = 0; i < 4; i++) g.box('dark', 0.122, 0.12, 0.012, x, 0.01, 0.3 + i * 0.07);
      g.cyl('dark', 0.05, 0.1, x, 0.01, -0.3, 'z', 18); g.cyl('steel', 0.041, 0.36, x, 0.01, -0.5, 'z', 18); for (let i = 0; i < 12; i++) g.geo('dark', new THREE.TorusGeometry(0.043, 0.0055, 5, 16), x, 0.01, -0.36 - i * 0.026); g.cyl('dark', 0.048, 0.05, x, 0.01, -0.7, 'z', 18); g.cyl('dark', 0.028, 1.5, x, 0.01, -1.4, 'z', 18, 0.036); g.cyl('dark', 0.041, 0.04, x, 0.01, -1.06, 'z', 16);
      g.geo('dark', new THREE.TorusGeometry(0.06, 0.008, 6, 14, Math.PI), x, 0.045, -0.92, { ry: 1.571 }); g.cyl('dark', 0.034, 0.07, x, 0.01, -2.1, 'z', 18); g.geo('dark', new THREE.CylinderGeometry(0.03, 0.055, 0.19, 18, 1, true).rotateX(Math.PI / 2), x, 0.01, -2.2); g.geo('dark', bore(0.05, 0.02, 0.19, 18), x, 0.01, -2.205); g.geo('dark', new THREE.TorusGeometry(0.0525, 0.004, 6, 20), x, 0.01, -2.295);
    }
    return mount(t.build(mats), g.build(mats), 0.86, 0);
  }); turret.position.set(0, floor + 0.345, 1.9); return { bed, turret, muzzle: new THREE.Vector3(0, 0.01, -2.32) };
}
/** What stands on the flat bed round the cannon: a raised platform, sandbags along the sides and spare plates. Bed floor at height y. */
function flakBed(mats: Mats, y: number): THREE.Object3D {
  return once(mats, 'flakbed', () => {
    const k = new Kit(0.012); k.box('drab', 1.72, 0.05, 1.72, 0, y + 0.32, 1.9); for (const s of [-1, 1]) { k.box('dark', 0.1, 0.3, 1.8, s * 0.7, y + 0.15, 1.9); k.box('dark', 1.6, 0.3, 0.1, 0, y + 0.15, 1.9 + s * 0.72); for (let i = 0; i < 5; i++) k.box('drab', 0.02, 0.28, 0.06, s * 0.76, y + 0.15, 1.2 + i * 0.35); for (const z of [1.1, 2.7]) k.cyl('steel', 0.022, 0.03, s * 0.78, y + 0.36, z, 'y', 6); }
    for (const s of [-1, 1]) for (let r = 0; r < 4; r++) for (let i = 0; i < 6 - (r > 2 ? 1 : 0); i++) k.geo('bag', sandbag(), s * (1.2 + (r % 2) * 0.03), y + r * 0.145, 0.45 + (i + (r % 2) * 0.5) * 0.52, { ry: 1.571 + Math.sin(i * 7 + r * 3 + s) * 0.09, rz: Math.cos(i * 5 + r) * 0.05 });
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) k.geo('bag', sandbag(), -0.8 + (i + (r % 2) * 0.4) * 0.5, y + r * 0.145, 0.16, { ry: Math.sin(i * 5 + r * 2) * 0.1 });
    return k.build(mats);
  });
}

/** 40 launch tubes in four rows of ten on a turning, tilting frame. Origin is the centre of its ring. */
export function rocketPack(mats: Mats, friend: boolean): Mounted {
  const own = armed(copyOf('rockets', mats, friend)); if (own) return own; const bed = rocketBed(mats, friend);
  const X = 0.152, Y = 0.16, y0 = 0.17, Z = -0.95, L = 3;
  const turret = once(mats, 'rockets' + friend, () => {
    const t = new Kit(0.012), g = new Kit(0.008);
    t.cyl('drab', 0.62, 0.1, 0, 0.05, 0, 'y', 40); t.cyl('steel', 0.55, 0.05, 0, 0.12, 0, 'y', 40); t.box('drab', 1.24, 0.12, 1.5, 0, 0.19, 0.12); for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; t.cyl('steel', 0.015, 0.03, Math.cos(a) * 0.585, 0.105, Math.sin(a) * 0.585, 'y', 6); }
    for (const s of [-1, 1]) { t.profile('drab', [[-0.5, 0.24], [0.86, 0.24], [0.84, 0.56], [0.76, 0.66], [0.64, 0.66], [0.3, 0.4], [-0.5, 0.34]], 0.07, s * 0.5, 0, 0, 0.01); t.cyl('steel', 0.08, 0.13, s * 0.5, 0.55, 0.7, 'x', 20); t.cyl('drab', 0.05, 0.17, s * 0.5, 0.55, 0.7, 'x', 14); t.cyl('drab', 0.062, 0.95, s * 0.28, 0.33, -0.1, 'z', 16); t.cyl('steel', 0.036, 0.3, s * 0.28, 0.33, -0.68, 'z', 14); }
    // Layer's station on the left: hand wheels, sight and a step
    t.box('drab', 0.3, 0.42, 0.34, -0.72, 0.42, 0.34); t.geo('steel', new THREE.TorusGeometry(0.12, 0.012, 6, 24), -0.89, 0.48, 0.34, { ry: 1.571 }); t.cyl('steel', 0.014, 0.1, -0.9, 0.48, 0.34, 'x', 8); t.geo('steel', new THREE.TorusGeometry(0.1, 0.011, 6, 22), -0.72, 0.5, 0.54); t.cyl('dark', 0.03, 0.26, -0.76, 0.76, 0.36, 'y', 12); t.box('dark', 0.1, 0.12, 0.16, -0.76, 0.92, 0.34); t.box('drab', 0.34, 0.03, 0.5, -0.98, 0.06, 0.4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) {
      const x = (c - 4.5) * X, y = y0 + r * Y, n = r * 10 + c; g.geo('drab', pipe(0.0665, 0.0055, L, 14), x, y, Z); g.geo('dark', bore(0.0605, 0.0605, L - 0.02, 14), x, y, Z); // sooty inside
      for (const z of [Z - L / 2 + 0.02, Z + L / 2 - 0.02]) g.geo('drab', pipe(0.0715, 0.006, 0.04, 14), x, y, z);
      if (n % 13 === 5) continue; // a few tubes are empty
      g.geo('drab', new THREE.LatheGeometry([[0, -0.3], [0.012, -0.295], [0.022, -0.24], [0.04, -0.12], [0.054, 0], [0.0575, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)), 12).rotateX(Math.PI / 2), x, y, Z - L / 2 + 0.2 + (n * 7 % 5) * 0.012); g.geo('steel', new THREE.CylinderGeometry(0.023, 0.006, 0.07, 10).rotateX(Math.PI / 2), x, y, Z - L / 2 - 0.07 + (n * 7 % 5) * 0.012);
      const b = Z + L / 2 - 0.1; g.geo('steel', new THREE.CircleGeometry(0.058, 14), x, y, b); g.geo('dark', new THREE.CircleGeometry(0.03, 12), x, y, b + 0.004); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; g.geo('dark', new THREE.CircleGeometry(0.0085, 6), x + Math.cos(a) * 0.043, y + Math.sin(a) * 0.043, b + 0.004); }
    }
    // Clamps, cradle beams, side rails and the toothed arc it is raised by
    const W = 5 * X + 0.05, H = 4 * Y, my = y0 + 1.5 * Y; for (const z of [Z - 1.18, Z - 0.35, Z + 0.45, Z + 1.2]) { const m = friend && z < Z - 1 ? 'white' : 'drab'; for (const s of [-1, 1]) { g.box(m, 0.03, H + 0.06, 0.09, s * W, my, z); g.box(m, W * 2 + 0.03, 0.03, 0.09, 0, my + s * (H / 2 + 0.015), z); g.cyl('steel', 0.016, 0.05, s * (W - 0.05), my + H / 2 + 0.045, z, 'y', 6); } for (let r = 1; r < 4; r++) g.box('drab', W * 2, 0.018, 0.07, 0, y0 + (r - 0.5) * Y, z); for (let c = 1; c < 10; c++) g.box('drab', 0.012, H, 0.07, (c - 5) * X, my, z); }
    for (const s of [-1, 1]) { g.box('drab', 0.09, 0.11, 2.7, s * 0.4, 0.02, Z + 0.15); g.box('drab', 0.05, 0.05, 2.5, s * (W + 0.03), y0 - 0.02, Z); g.profile('steel', [[-0.62, 0], [0.05, 0], [-0.05, -0.2], [-0.3, -0.3], [-0.5, -0.2]], 0.03, s * 0.18, 0, 0, 0.004); g.box('drab', 0.12, 0.14, 0.16, s * 0.4, 0, 0); } for (const z of [-0.3, -1.2, -2.0]) g.box('drab', 0.9, 0.07, 0.09, 0, 0.0, z);
    tube(g, 'rubber', 0.014, [W + 0.03, y0, Z + 1.1], [W + 0.06, y0 - 0.12, Z + 0.9], [0.5, -0.03, Z + 0.6], [0.42, -0.06, 0]); g.box('drab', 0.16, 0.2, 0.3, W + 0.1, y0 + 0.15, Z + 0.75);
    return mount(t.build(mats), g.build(mats), 0.55, 0.7);
  }); turret.position.set(0, 1.49, 2.3); return { bed, turret, muzzle: new THREE.Vector3(0, y0 + 1.5 * Y, Z - L / 2 - 0.05) };
}
/** Bed under the launcher: deck, wheel arches, lockers, blast shield behind the cab and rear steps. */
function rocketBed(mats: Mats, friend: boolean): THREE.Object3D {
  return once(mats, 'rocketbed' + friend, () => {
    const k = new Kit(0.014); k.box('drab', 2.36, 0.07, 3.72, 0, 1.3, 1.85); k.box('dark', 0.9, 0.16, 3.7, 0, 1.18, 1.85); for (let i = 0; i < 6; i++) k.box('dark', 2.2, 0.09, 0.07, 0, 1.22, 0.2 + i * 0.68); k.box('drab', 1.5, 0.16, 1.7, 0, 1.41, 2.42);
    for (const s of [-1, 1]) {
      k.box('drab', 0.05, 0.1, 3.72, s * 1.2, 1.29, 1.85); for (let i = 0; i < 9; i++) k.cyl('steel', 0.011, 0.01, s * 1.229, 1.29, 0.12 + i * 0.43, 'x', 6); k.box('drab', 0.5, 0.03, 0.02, s * 1.2, 1.22, 0.02); k.box('dark', 0.44, 0.46, 0.02, s * 1.2, 1.02, 3.52); // mud flaps
      k.box('drab', 0.42, 0.3, 0.98, s * 0.98, 1.485, 0.66); k.box('drab', 0.44, 0.02, 1.0, s * 0.98, 1.645, 0.66); for (const z of [0.42, 0.9]) { k.box('steel', 0.012, 0.07, 0.05, s * 1.2, 1.58, z); } tube(k, 'steel', 0.008, [s * 1.19, 1.5, 0.58], [s * 1.225, 1.5, 0.6], [s * 1.225, 1.5, 0.72], [s * 1.19, 1.5, 0.74]); if (friend) k.box('white', 0.004, 0.2, 0.3, s * 1.193, 1.48, 0.2 + 0.98);
      for (let i = 0; i < 2; i++) k.box('steel', 0.42, 0.025, 0.12, s * 0.85, 0.78 + i * 0.27, 3.72 + (1 - i) * 0.03); for (const x of [0.66, 1.04]) k.box('dark', 0.03, 0.58, 0.03, s * x, 1.04, 3.72); k.box('red', 0.13, 0.09, 0.03, s * 0.42, 1.2, 3.72);
    }
    for (let i = 0; i < 11; i++) for (let j = 0; j < 4; j++) k.box('steel', 0.11, 0.006, 0.018, (i - 5) * 0.2, 1.338, 1.1 + j * 0.13, { ry: (i + j) % 2 ? 0.7 : -0.7 }); // tread plate
    k.box('drab', 2.1, 1.12, 0.022, 0, 1.86, 0.06); for (const x of [-1, -0.35, 0.35, 1]) k.box('drab', 0.05, 1.1, 0.05, x, 1.86, 0.095); for (const y of [1.33, 2.4]) k.box('drab', 2.12, 0.05, 0.05, 0, y, 0.085); for (const s of [-1, 1]) k.box('drab', 0.045, 0.9, 0.045, s * 0.95, 1.66, 0.33, { rx: -0.55 });
    return k.build(mats);
  });
}

/** Barrel, jacket and feed for the APC's small turret, from the front of the turret along -z. */
export function machineGun(mats: Mats): { gun: THREE.Object3D; muzzle: THREE.Vector3 } {
  const own = copyOf('mg', mats, false)?.getObjectByName('gun'), at = own?.getObjectByName('muzzle'); if (own && at) return { gun: own, muzzle: at.position.clone() };
  const gun = once(mats, 'mg', () => { const g = new Kit(0.005); g.cyl('drab', 0.075, 0.16, 0, 0, -0.08, 'z', 18, 0.09); g.box('drab', 0.17, 0.13, 0.16, 0, 0, 0.02); g.cyl('dark', 0.036, 0.44, 0, 0, -0.34, 'z', 16); for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) { const a = j / 6 * 6.283; g.box('steel', 0.012, 0.012, 0.05, Math.cos(a) * 0.036, Math.sin(a) * 0.036, -0.2 - i * 0.075, { rz: a }); } g.cyl('dark', 0.041, 0.03, 0, 0, -0.56, 'z', 16); g.cyl('dark', 0.017, 0.62, 0, 0, -0.86, 'z', 14, 0.02); g.cyl('dark', 0.03, 0.13, 0, 0, -1.2, 'z', 14, 0.018); g.cyl('dark', 0.022, 0.4, 0.075, -0.02, -0.24, 'z', 12); g.cyl('glass', 0.018, 0.01, 0.075, -0.02, -0.445, 'z', 12); return g.build(mats); });
  return { gun, muzzle: new THREE.Vector3(0, 0, -1.28) };
}
