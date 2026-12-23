import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Contact, Vec3 } from './physics';

/** Oriented box collider. m holds the three axes as rows. */
export interface Box { c: Vec3; h: Vec3; m: number[]; r: number; what: string; ref?: unknown }

export type MatId = 'brick' | 'plaster' | 'concrete' | 'corrugated' | 'rust' | 'tiles' | 'slate' | 'floor' | 'wood' | 'glass' | 'steel' | 'paint' | 'rubber' | 'camo' | 'dark' | 'canvas' | 'earth' | 'bag' | 'white' | 'cage';

export interface Opt { rx?: number; ry?: number; rz?: number; solid?: boolean | string }

/** Collects primitives into one geometry per material, with matching colliders. */
export class Kit {
  parts = new Map<MatId, THREE.BufferGeometry[]>(); boxes: Box[] = []; base = new THREE.Matrix4();
  private M = new THREE.Matrix4();

  private mat4(x: number, y: number, z: number, o: Opt) { return this.M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1)).premultiply(this.base); }

  geo(mat: MatId, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, o: Opt = {}) {
    const q = g.index ? g.toNonIndexed() : g, p = q.getAttribute('position'), n = q.getAttribute('normal'), uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { // box projection in metres
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay > ax && ay > az) uv.set([p.getX(i) + x, p.getZ(i) + z], i * 2); else if (ax > az) uv.set([p.getZ(i) + z, p.getY(i) + y], i * 2); else uv.set([p.getX(i) + x, p.getY(i) + y], i * 2);
    }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', p.clone()); out.setAttribute('normal', n.clone()); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.applyMatrix4(this.mat4(x, y, z, o)); (this.parts.get(mat) ?? this.parts.set(mat, []).get(mat)!).push(out);
    return this;
  }
  box(mat: MatId, w: number, h: number, d: number, x: number, y: number, z: number, o: Opt = {}) {
    this.geo(mat, new THREE.BoxGeometry(w, h, d), x, y, z, o); if (o.solid) this.collider(w, h, d, x, y, z, o); return this;
  }
  collider(w: number, h: number, d: number, x: number, y: number, z: number, o: Opt = {}) {
    const e = this.mat4(x, y, z, o).elements;
    this.boxes.push({ c: [e[12], e[13], e[14]], h: [w / 2, h / 2, d / 2], m: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], r: Math.hypot(w, h, d) / 2, what: typeof o.solid === 'string' ? o.solid : 'wall' });
    return this;
  }
  cyl(mat: MatId, r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 16, r2 = r) {
    const g = new THREE.CylinderGeometry(r2, r, len, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.geo(mat, g, x, y, z);
  }
  /** Side profile in (z, y), extruded along x and centred. */
  profile(mat: MatId, pts: [number, number][], width: number, x = 0, y = 0, z = 0, bevel = 0.02) {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(-a, b)));
    const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1, curveSegments: 6 });
    g.translate(0, 0, -(width - bevel * 2) / 2); g.rotateY(Math.PI / 2); return this.geo(mat, g, x, y, z);
  }
  /** Plan outline in (x, z), extruded upward. */
  plan(mat: MatId, pts: [number, number][], height: number, x = 0, y = 0, z = 0, bevel = 0.04) {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, -b)));
    const g = new THREE.ExtrudeGeometry(s, { depth: height - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0); return this.geo(mat, g, x, y, z);
  }
  build(mats: Record<MatId, THREE.Material>): THREE.Group {
    const g = new THREE.Group();
    for (const [k, list] of this.parts) { const m = new THREE.Mesh(mergeGeometries(list)!, mats[k]); m.castShadow = m.receiveShadow = true; m.userData.mat = k; g.add(m); }
    return g;
  }
}

/** Deepest sphere-vs-box contact. */
export function sphereBox(b: Box, x: number, y: number, z: number, r: number): Contact | null {
  const dx = x - b.c[0], dy = y - b.c[1], dz = z - b.c[2]; const R = r + b.r; if (dx * dx + dy * dy + dz * dz > R * R) return null;
  const m = b.m, h = b.h, l = [dx * m[0] + dy * m[1] + dz * m[2], dx * m[3] + dy * m[4] + dz * m[5], dx * m[6] + dy * m[7] + dz * m[8]];
  const q = [0, 0, 0]; let d2 = 0;
  for (let i = 0; i < 3; i++) { q[i] = l[i] < -h[i] ? -h[i] : l[i] > h[i] ? h[i] : l[i]; d2 += (l[i] - q[i]) ** 2; }
  let n = [0, 0, 0], depth: number;
  if (d2 > 1e-12) { if (d2 >= r * r) return null; const d = Math.sqrt(d2); n = [(l[0] - q[0]) / d, (l[1] - q[1]) / d, (l[2] - q[2]) / d]; depth = r - d; }
  else { let bi = 0, bd = 1e9; for (let i = 0; i < 3; i++) { const e = h[i] - Math.abs(l[i]); if (e < bd) { bd = e; bi = i; } } n[bi] = Math.sign(l[bi]) || 1; depth = bd + r; }
  return { n: [n[0] * m[0] + n[1] * m[3] + n[2] * m[6], n[0] * m[1] + n[1] * m[4] + n[2] * m[7], n[0] * m[2] + n[1] * m[5] + n[2] * m[8]], depth, what: b.what, ref: b.ref };
}
/** Segment-box intersection, returns entry fraction or null. */
export function rayBox(b: Box, a: ArrayLike<number>, e: ArrayLike<number>): number | null {
  const m = b.m; let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const o = i * 3, p = (a[0] - b.c[0]) * m[o] + (a[1] - b.c[1]) * m[o + 1] + (a[2] - b.c[2]) * m[o + 2], d = (e[0] - a[0]) * m[o] + (e[1] - a[1]) * m[o + 1] + (e[2] - a[2]) * m[o + 2];
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > b.h[i]) return null; continue; }
    let u = (-b.h[i] - p) / d, v = (b.h[i] - p) / d; if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return null;
  }
  return t0;
}

export class ColliderGrid {
  private g = new Map<number, Box[]>(); private S = 16;
  private k(a: number, b: number) { return (a + 512) * 2048 + b + 512; }
  add(b: Box) {
    const S = this.S; for (let i = Math.floor((b.c[0] - b.r) / S); i <= Math.floor((b.c[0] + b.r) / S); i++) for (let j = Math.floor((b.c[2] - b.r) / S); j <= Math.floor((b.c[2] + b.r) / S); j++) (this.g.get(this.k(i, j)) ?? this.g.set(this.k(i, j), []).get(this.k(i, j))!).push(b);
  }
  near(x: number, z: number, r: number, out = new Set<Box>()): Set<Box> {
    const S = this.S; for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) for (let j = Math.floor((z - r) / S); j <= Math.floor((z + r) / S); j++) this.g.get(this.k(i, j))?.forEach((b) => out.add(b));
    return out;
  }
  blocked(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.ceil(L / 12)), s = new Set<Box>();
    for (let i = 0; i <= n; i++) this.near(a[0] + (b[0] - a[0]) * i / n, a[2] + (b[2] - a[2]) * i / n, 6, s);
    for (const q of s) if (rayBox(q, a, b) !== null) return true;
    return false;
  }
}

const NOISE = `float kh(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float kn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

export function weather(m: THREE.MeshStandardMaterial, kind: 'building' | 'camo' | 'burnt', wet = 0.4) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vL;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      ${kind === 'building' ? `{ float a = kn(vL*.7)*.6 + kn(vL*2.9)*.4; float st = kn(vec3(vL.x*3.,vL.y*.35,vL.z*3.)); diffuseColor.rgb *= mix(1., .50+.75*a, .75) * mix(1.,.68+.5*st,.6); }` : ''}
      ${kind === 'camo' ? `{ float a = kn(vL*vec3(.9,1.3,.7)+3.); float b = kn(vL*vec3(1.1,1.1,.8)+19.);
        vec3 c = mix(vec3(.118,.125,.072), vec3(.215,.178,.110), smoothstep(.47,.53,a)); c = mix(c, vec3(.032,.034,.028), smoothstep(.60,.65,b));
        float lum = dot(diffuseColor.rgb, vec3(.333)); diffuseColor.rgb = c*(.45+1.5*lum);
        float mud = smoothstep(1.25,.1, vL.y + (kn(vL*2.2)-.5)*1.1); float dust = kn(vL*6.)*.22 + .03; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.125,.094,.060)*(.7+.6*kn(vL*9.)), clamp(mud*.85+dust*${wet.toFixed(2)},0.,.92)); }` : ''}
      ${kind === 'burnt' ? `{ float a = kn(vL*2.)*.6+kn(vL*8.)*.4; diffuseColor.rgb = mix(vec3(.012), diffuseColor.rgb*vec3(.62,.34,.2), smoothstep(.45,.8,a)); }` : ''}`);
  };
  m.customProgramCacheKey = () => 'w' + kind + wet; return m;
}

export function makeMaterials(): Record<MatId, THREE.MeshStandardMaterial> & { burnt: THREE.MeshStandardMaterial } {
  const L = new THREE.TextureLoader();
  const pbr = (id: string, metres: number, o: THREE.MeshStandardMaterialParameters = {}) => {
    const t = (k: string, srgb = false) => { const x = L.load(`/assets/tex/${id}_${k}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.setScalar(1 / metres); x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
    const arm = t('arm'); return new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor'), roughnessMap: arm, metalnessMap: arm, metalness: 1, roughness: 1, ...o });
  };
  const B = (m: THREE.MeshStandardMaterial) => weather(m, 'building');
  return {
    brick: B(pbr('red_brick_03', 2.2)), plaster: B(pbr('worn_plaster_wall', 3, { color: 0xe6dcc6 })), concrete: B(pbr('concrete_wall_008', 3)), corrugated: B(pbr('rusty_corrugated_iron', 2.4, { metalness: 0.5 })),
    rust: pbr('rusty_metal_02', 1.5, { metalness: 0.6 }), tiles: B(pbr('clay_roof_tiles_02', 2.6)), slate: B(pbr('roof_07', 3)), floor: B(pbr('concrete_floor_worn_001', 3)),
    wood: B(new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 0.95 })), glass: new THREE.MeshStandardMaterial({ color: 0x0b0f12, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x53565a, roughness: 0.55, metalness: 0.8 }), paint: pbr('green_metal_rust', 2, { metalness: 0.35 }),
    rubber: weather(new THREE.MeshStandardMaterial({ color: 0x0f0f0f, roughness: 0.95 }), 'building'), camo: weather(pbr('green_metal_rust', 1.6, { metalness: 0.15, roughness: 1.1 }), 'camo'),
    dark: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.7, metalness: 0.4 }), canvas: weather(new THREE.MeshStandardMaterial({ color: 0x4a4d38, roughness: 1 }), 'building'),
    earth: pbr('brown_mud_03', 2.5), bag: weather(new THREE.MeshStandardMaterial({ color: 0x8b7c5c, roughness: 1 }), 'building'), white: B(new THREE.MeshStandardMaterial({ color: 0xb9b8ae, roughness: 0.6, metalness: 0.2 })),
    cage: new THREE.MeshStandardMaterial({ color: 0x2c2a27, roughness: 0.8, metalness: 0.5 }), burnt: weather(pbr('rusty_metal_02', 1.8, { metalness: 0.3, side: THREE.DoubleSide }), 'burnt'),
  };
}
