import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

// Stand-in for when the files in public/soldier are missing: the sample figure with printed camouflage, helmet, plate carrier, pack and rifle fixed to its bones.

/** Collects shapes into one mesh with colour per vertex, so a soldier's gear costs one draw per bone. */
class Gear {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = [];
  add(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const q = g.index ? g.toNonIndexed() : g; q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), n = q.getAttribute('position').count; this.pos.push(...(q.getAttribute('position').array as Float32Array)); this.nor.push(...(q.getAttribute('normal').array as Float32Array)); for (let i = 0; i < n; i++) this.col.push(c.r, c.g, c.b); return this;
  }
  /** Box with softened edges, for stuffed cloth */
  pad(w: number, h: number, d: number, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3), p = g.getAttribute('position'), k = Math.min(w, h, d) * 0.3, v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.set(THREE.MathUtils.clamp(v.x, k - w / 2, w / 2 - k), THREE.MathUtils.clamp(v.y, k - h / 2, h / 2 - k), THREE.MathUtils.clamp(v.z, k - d / 2, d / 2 - k)); v.sub(c); if (v.lengthSq() > 0) v.setLength(k); v.add(c); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return this.add(g, color, x, y, z, rx, ry, rz);
  }
  box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz); }
  build(m: THREE.Material) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); return new THREE.Mesh(g, m); }
}

const OLIVE = 0x565a3c, TAN = 0x6b6345, WEB = 0x3f412c, BLACK = 0x1b1c1d, WOOD = 0x3d2818;

const KN = `float kh(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float kn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
/** Fabric print in the figure's own rest-pose space, so it stays put on the body as it moves. */
const PRINT = (scale: number) => `{ vec3 p = vRest*${scale.toFixed(4)}; float a = kn(p*7.)*.65+kn(p*19.)*.35, b = kn(p*8.+31.)*.6+kn(p*23.+9.)*.4;
  vec3 camo = mix(vec3(.105,.100,.052), vec3(.060,.072,.032), smoothstep(.47,.51,a)); camo = mix(camo, vec3(.150,.130,.080), smoothstep(.60,.63,b)); camo = mix(camo, vec3(.032,.030,.020), smoothstep(.68,.70,kn(p*11.+77.)*.7+kn(p*29.)*.3));
  float lum = dot(diffuseColor.rgb, vec3(.35,.5,.15)); BLEND
  diffuseColor.rgb *= .86+.28*kn(p*160.); }`;

/** Tape colours by side */
export const TAPE = { ours: new THREE.MeshStandardMaterial({ color: 0x2f6fc4, roughness: 0.7, side: THREE.DoubleSide }), theirs: new THREE.MeshStandardMaterial({ color: 0xa8281c, roughness: 0.7, side: THREE.DoubleSide }) };

export function dressSoldier(gltf: GLTF) {
  const root = gltf.scene, bones: Record<string, THREE.Object3D> = {}; root.updateMatrixWorld(true);
  const patch = (m: THREE.MeshStandardMaterial, scale: number, blend: string) => { m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRest; ${KN}`).replace('#include <color_fragment>', `#include <color_fragment>\n${PRINT(scale).replace('BLEND', blend)}`); }; m.customProgramCacheKey = () => `soldier-${scale}-${blend.length}`; return m; };
  root.traverse((o) => { if (o.name.startsWith('mixamorig')) bones[o.name.replace(/^mixamorig:?/, '')] = o; const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; m.skeleton.pose();
    if (/visor/i.test(m.name)) { m.visible = false; return; } const src = m.material as THREE.MeshStandardMaterial; src.metalness = 0; src.metalnessMap = null; src.roughness = 0.92; src.roughnessMap = null;
    // The painted plates become printed cloth; the dark undersuit and straps keep their own colour, less blue
    patch(src, 0.01, 'float g = dot(diffuseColor.rgb, vec3(.333)); diffuseColor.rgb = mix(vec3(g)*vec3(1.1,1.,.75)*.8, camo*(.45+1.5*lum), smoothstep(.05,.16,lum));'); });
  root.updateMatrixWorld(true); const cloth = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 1, 'diffuseColor.rgb = mix(diffuseColor.rgb, camo*1.1, .55*step(.09, lum));');
  const at = (b: string) => new THREE.Vector3().setFromMatrixPosition(bones[b].matrixWorld);
  /** Fix gear, built in metres around `o` with the figure facing -Z, to a bone. */
  const wear = (g: Gear, bone: string, o: THREE.Vector3) => { const m = g.build(cloth); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = true; new THREE.Matrix4().copy(bones[bone].matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(o.x, o.y, o.z)).decompose(m.position, m.quaternion, m.scale); bones[bone].add(m); };

  const h = at('Head'), top = at('HeadTop_End').y - h.y, head = new Gear(), dome = new THREE.SphereGeometry(0.142, 22, 12, 0, 6.2832, 0, 1.75); dome.scale(0.94, 0.95, 1.12); const y = top * 0.5;
  head.add(dome, OLIVE, 0, y + 0.02, -0.012); const rim = new THREE.TorusGeometry(0.137, 0.007, 6, 30); rim.rotateX(1.571); rim.scale(0.95, 1, 1.13); head.add(rim, WEB, 0, y - 0.004, -0.012, 0.03);
  const face = new THREE.SphereGeometry(0.108, 18, 14); face.scale(0.88, 1.18, 1.06); head.add(face, 0x33342a, 0, y - 0.045, -0.024); const eyes = new THREE.SphereGeometry(0.1, 16, 6, 0, 6.2832, 1.38, 0.3); eyes.scale(0.93, 1.1, 1.13); head.add(eyes, 0x8a6248, 0, y - 0.03, -0.03);
  head.pad(0.2, 0.055, 0.05, BLACK, 0, y + 0.075, -0.142, -0.35); head.box(0.03, 0.05, 0.02, BLACK, 0, y + 0.13, -0.135, -0.5); for (const s of [-1, 1]) { head.pad(0.03, 0.085, 0.07, BLACK, s * 0.128, y - 0.035, 0.005); head.box(0.012, 0.13, 0.012, WEB, s * 0.1, y - 0.09, -0.05, 0.35, 0, s * 0.3); }

  const c = at('Spine2'), v = new Gear();
  v.pad(0.33, 0.4, 0.1, OLIVE, 0, 0.0, -0.165); v.pad(0.34, 0.42, 0.09, OLIVE, 0, 0.0, 0.15); for (const s of [-1, 1]) { v.pad(0.07, 0.05, 0.36, WEB, s * 0.12, 0.215, -0.01); v.pad(0.06, 0.18, 0.3, WEB, s * 0.185, -0.1, -0.01); }
  for (let i = 0; i < 3; i++) { v.pad(0.085, 0.16, 0.05, TAN, -0.1 + i * 0.1, -0.1, -0.232); v.box(0.05, 0.03, 0.03, BLACK, -0.1 + i * 0.1, -0.015, -0.225); } for (let i = 0; i < 2; i++) v.box(0.28, 0.02, 0.006, 0x4c5036, 0, 0.06 + i * 0.07, -0.215);
  v.pad(0.07, 0.13, 0.045, BLACK, 0.13, 0.1, -0.225); v.add(new THREE.CylinderGeometry(0.004, 0.006, 0.3, 6), BLACK, 0.155, 0.28, -0.22, 0.1); v.pad(0.09, 0.11, 0.07, TAN, -0.2, -0.14, -0.13, 0, 0.6);
  v.pad(0.32, 0.4, 0.17, TAN, 0, 0.02, 0.27); v.pad(0.25, 0.2, 0.08, OLIVE, 0, -0.05, 0.375); for (const s of [-1, 1]) { v.pad(0.07, 0.22, 0.12, OLIVE, s * 0.19, -0.04, 0.26); v.box(0.02, 0.38, 0.012, WEB, s * 0.08, 0.03, 0.36); } const roll = new THREE.CapsuleGeometry(0.055, 0.3, 4, 12); roll.rotateZ(1.571); v.add(roll, WEB, 0, 0.26, 0.26);
  v.box(0.022, 0.5, 0.008, WEB, 0.02, 0.05, -0.222, 0, 0, 0.75); wear(head, 'Head', h); wear(v, 'Spine2', c);
  // Weapons hang from the figure itself, nose along -z, so figure.ts can put them in his hands: rifle, or launcher tube with its rocket
  const rifle = new Gear(), tube = (g: Gear, l: number, rad: number, z: number, yy = 0, color = BLACK, r2 = rad) => { const q = new THREE.CylinderGeometry(rad, r2, l, 12); q.rotateX(1.571); g.add(q, color, 0, yy, z); };
  rifle.box(0.036, 0.062, 0.25, BLACK, 0, 0, 0).box(0.03, 0.018, 0.24, 0x26282a, 0, 0.038, 0).pad(0.046, 0.05, 0.19, WOOD, 0, 0.0, -0.21).pad(0.038, 0.09, 0.24, WOOD, 0, -0.025, 0.24, 0.12).box(0.03, 0.09, 0.04, WOOD, 0, -0.07, 0.09, -0.35).box(0.026, 0.1, 0.055, BLACK, 0, -0.08, -0.06, 0.12).box(0.024, 0.1, 0.05, BLACK, 0, -0.155, -0.09, 0.42).box(0.02, 0.05, 0.016, BLACK, 0, 0.03, -0.46); tube(rifle, 0.36, 0.0095, -0.42); tube(rifle, 0.24, 0.011, -0.25, 0.028); tube(rifle, 0.07, 0.014, -0.6);
  const rpg = new Gear(); tube(rpg, 0.95, 0.021, 0, 0, 0x2c2e27); tube(rpg, 0.3, 0.034, 0.02, 0, WOOD); tube(rpg, 0.16, 0.03, 0.54, 0, 0x2c2e27, 0.052); rpg.box(0.028, 0.1, 0.035, BLACK, 0, -0.07, -0.1, -0.2).box(0.028, 0.09, 0.035, BLACK, 0, -0.07, -0.27, -0.1).box(0.03, 0.06, 0.09, BLACK, -0.04, 0.05, -0.16);
  const round = new Gear(); tube(round, 0.24, 0.018, -0.56, 0, 0x4a4d34); tube(round, 0.16, 0.043, -0.72, 0, 0x4a4d34); { const n = new THREE.ConeGeometry(0.043, 0.16, 14); n.rotateX(-1.571); round.add(n, 0x4a4d34, 0, 0, -0.88); }
  for (const [name, g] of [['rifle', rifle], ['launcher', rpg]] as const) { const m = g.build(cloth); m.name = name; m.castShadow = m.receiveShadow = true; root.add(m); if (name === 'launcher') { m.visible = false; const r = round.build(cloth); r.name = 'round'; r.castShadow = true; m.add(r); } else { m.position.set(0.02, c.y - 0.06, c.z - 0.295); m.rotation.set(0, 0, 0); m.quaternion.setFromEuler(new THREE.Euler(0, 1.571, -0.62, 'ZYX')); } }
  // Coloured tape on arms and helmet tells the sides apart; each soldier swaps in his own side's material
  const tape = (r: number, l: number) => new THREE.CylinderGeometry(r, r, l, 14, 1, true); for (const s of ['Left', 'Right']) { const p = at(`${s}Arm`).lerp(at(`${s}ForeArm`), 0.5), g = new Gear(), q = tape(0.066, 0.05); q.rotateZ(1.571); g.add(q, 0xffffff, 0, 0, 0); wear(g, `${s}Arm`, p); const m = bones[`${s}Arm`].children.at(-1) as THREE.Mesh; m.name = 'tape'; m.material = TAPE.theirs; }
  { const g = new Gear(), q = new THREE.TorusGeometry(0.139, 0.012, 5, 30); q.rotateX(1.571); q.scale(0.96, 1.6, 1.13); g.add(q, 0xffffff, 0, y + 0.03, -0.012); wear(g, 'Head', h); const m = bones.Head.children.at(-1) as THREE.Mesh; m.name = 'tape'; m.material = TAPE.theirs; }
  root.updateMatrixWorld(true);
}
