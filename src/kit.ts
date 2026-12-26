import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Contact, Vec3 } from './physics';

/** Oriented box collider. m holds the three axes as rows. */
export interface Box { c: Vec3; h: Vec3; m: number[]; r: number; what: string; ref?: unknown }

export type MatId = 'cement' | 'pane' | 'render' | 'cream' | 'charcoal' | 'hedge' | 'brick' | 'plaster' | 'concrete' | 'corrugated' | 'rust' | 'tiles' | 'slate' | 'floor' | 'wood' | 'glass' | 'steel' | 'paint' | 'rubber' | 'camo' | 'dark' | 'canvas' | 'earth' | 'bag' | 'white' | 'cage' | 'carbon' | 'copper' | 'tpu' | 'pcb' | 'prop' | 'wrap' | 'red' | 'olive' | 'zinc' | 'drab' | 'stucco' | 'blue' | 'cloth' | 'bark' | 'pond' | 'deck' | 'shutter';

/** One thing added to a kit inside a building, so it can be broken off later. `size` is set for plain boxes. */
export interface Piece { group: number; mat: MatId; start: number; count: number; M: THREE.Matrix4; size: Vec3 | null; off: Vec3; boxes: Box[] }

export interface Opt { rx?: number; ry?: number; rz?: number; solid?: boolean | string }

/** Box with a softened edge, so light catches it the way it does on real pressed or welded metal. */
export function softBox(w: number, h: number, d: number, bevel: number): THREE.BufferGeometry {
  const c = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3), H = [w / 2, h / 2, d / 2], pos: number[] = [], nor: number[] = [], ax = [0, 1, 2];
  /** Corner nearest (sx, sy, sz), as it sits on the face along axis f. */
  const v = (s: number[], f: number) => ({ p: ax.map((a) => s[a] * (a === f ? H[a] : H[a] - c)), n: ax.map((a) => (a === f ? s[a] : 0)) }), tri = (...q: { p: number[]; n: number[] }[]) => {
    const [a, b, e] = q.map((x) => x.p), u = ax.map((i) => b[i] - a[i]), t = ax.map((i) => e[i] - a[i]), o = (u[1] * t[2] - u[2] * t[1]) * a[0] + (u[2] * t[0] - u[0] * t[2]) * a[1] + (u[0] * t[1] - u[1] * t[0]) * a[2]; for (const x of o < 0 ? [q[0], q[2], q[1]] : q) { pos.push(...x.p); nor.push(...x.n); } };
  const quad = (a: ReturnType<typeof v>, b: ReturnType<typeof v>, e: ReturnType<typeof v>, g: ReturnType<typeof v>) => { tri(a, b, e); tri(a, e, g); }, S = [-1, 1];
  for (const f of ax) { const g = (f + 1) % 3, k = (f + 2) % 3, mk = (a: number, b: number, e: number) => { const o = [0, 0, 0]; o[f] = a; o[g] = b; o[k] = e; return o; };
    for (const s of S) quad(v(mk(s, -1, -1), f), v(mk(s, 1, -1), f), v(mk(s, 1, 1), f), v(mk(s, -1, 1), f));
    for (const s of S) for (const t of S) { const a = mk(s, t, -1), b = mk(s, t, 1); quad(v(a, f), v(b, f), v(b, g), v(a, g)); } }
  for (const x of S) for (const y of S) for (const z of S) tri(v([x, y, z], 0), v([x, y, z], 1), v([x, y, z], 2));
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return o;
}

/** Collects primitives into one geometry per material, with matching colliders. */
export class Kit {
  parts = new Map<MatId, THREE.BufferGeometry[]>(); boxes: Box[] = []; base = new THREE.Matrix4();
  private M = new THREE.Matrix4();
  /** Edge softening in metres for every box; 0 keeps plain boxes, which suits masonry. */
  constructor(private bevel = 0) {}

  private mat4(x: number, y: number, z: number, o: Opt) { return this.M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1)).premultiply(this.base); }

  /** Parts of breakable buildings; each building has a frame and a floor height in that frame */
  pieces: Piece[] = []; sites: THREE.Matrix4[] = []; floors: number[] = []; private group = -1; private size = new Map<MatId, number>();
  /** Everything added until end() belongs to one building that can be knocked down. Parts below `floor` + 0.5 m are its foundation and stay. `frame` squares it up when parts are placed in world space. */
  begin(floor = 0, frame = this.base) { this.group = this.sites.push(frame.clone()) - 1; this.floors.push(floor); return this.group; }
  end() { this.group = -1; }

  geo(mat: MatId, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, o: Opt = {}) {
    const q = g.index ? g.toNonIndexed() : g, p = q.getAttribute('position'), n = q.getAttribute('normal'), uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { // box projection in metres
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ay > ax && ay > az) uv.set([p.getX(i) + x, p.getZ(i) + z], i * 2); else if (ax > az) uv.set([p.getZ(i) + z, p.getY(i) + y], i * 2); else uv.set([p.getX(i) + x, p.getY(i) + y], i * 2);
    }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', p.clone()); out.setAttribute('normal', n.clone()); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const start = this.size.get(mat) ?? 0; this.size.set(mat, start + p.count); const M = this.mat4(x, y, z, o); if (this.group >= 0) this.pieces.push({ group: this.group, mat, start, count: p.count, M: M.clone(), size: null, off: [x, y, z], boxes: [] });
    out.applyMatrix4(M); (this.parts.get(mat) ?? this.parts.set(mat, []).get(mat)!).push(out);
    return this;
  }
  box(mat: MatId, w: number, h: number, d: number, x: number, y: number, z: number, o: Opt = {}) {
    this.geo(mat, this.bevel && Math.min(w, h, d) > 0.012 ? softBox(w, h, d, this.bevel) : new THREE.BoxGeometry(w, h, d), x, y, z, o); if (this.group >= 0 && !this.bevel) this.pieces[this.pieces.length - 1].size = [w, h, d]; if (o.solid) this.collider(w, h, d, x, y, z, o); return this;
  }
  collider(w: number, h: number, d: number, x: number, y: number, z: number, o: Opt = {}) {
    const e = this.mat4(x, y, z, o).elements;
    this.boxes.push({ c: [e[12], e[13], e[14]], h: [w / 2, h / 2, d / 2], m: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], r: Math.hypot(w, h, d) / 2, what: typeof o.solid === 'string' ? o.solid : 'wall' }); if (this.group >= 0) this.pieces[this.pieces.length - 1]?.boxes.push(this.boxes[this.boxes.length - 1]);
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
  remove(b: Box) {
    const S = this.S; for (let i = Math.floor((b.c[0] - b.r) / S); i <= Math.floor((b.c[0] + b.r) / S); i++) for (let j = Math.floor((b.c[2] - b.r) / S); j <= Math.floor((b.c[2] + b.r) / S); j++) { const l = this.g.get(this.k(i, j)), q = l ? l.indexOf(b) : -1; if (q >= 0) l!.splice(q, 1); }
  }
  near(x: number, z: number, r: number, out = new Set<Box>()): Set<Box> {
    const S = this.S; for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) for (let j = Math.floor((z - r) / S); j <= Math.floor((z + r) / S); j++) this.g.get(this.k(i, j))?.forEach((b) => out.add(b));
    return out;
  }
  /** The first thing something flying from a to b runs into, and how far along, 0 to 1. Wires and thin posts do not stop a shell. */
  first(a: ArrayLike<number>, b: ArrayLike<number>): { t: number; box: Box } | null {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.ceil(L / 12)), s = new Set<Box>(); let best: { t: number; box: Box } | null = null;
    for (let i = 0; i <= n; i++) this.near(a[0] + (b[0] - a[0]) * i / n, a[2] + (b[2] - a[2]) * i / n, 6, s);
    for (const q of s) { if (q.what === 'wire' || [...q.h].sort((x, y) => x - y)[1] < 0.2) continue; const t = rayBox(q, a, b); if (t !== null && (!best || t < best.t)) best = { t, box: q }; }
    return best;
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

export function weather(m: THREE.MeshStandardMaterial, kind: 'building' | 'sheet' | 'roof' | 'camo' | 'burnt' | 'dusty' | 'charred', wet = 0.4) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL, vLN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vLN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vL, vLN; float wRough;\n${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      wRough = 0.;
      ${kind === 'building' || kind === 'sheet' || kind === 'roof' ? `{ float a = kn(vL*.7)*.6 + kn(vL*2.9)*.4; float st = kn(vec3(vL.x*3.,vL.y*.35,vL.z*3.)); diffuseColor.rgb *= mix(1., .50+.75*a, .75) * mix(1.,.68+.5*st,.6); }` : ''}
      ${kind === 'sheet' ? `{ // Sheets replaced at different times: faded paint, bare zinc and rust that runs down from the top edge
        float sh = mix(kn(vL*vec3(.23,.4,.23)+5.)*1.3-.15, kh(floor(vec3(vL.x/1.05, 1., vL.z/1.05))+.5), .22), wear = kn(vL*vec3(1.6,.5,1.6)); float g = dot(diffuseColor.rgb, vec3(.35,.5,.15)); vec3 zinc = vec3(.27,.285,.29)*(.55+1.6*g), faded = mix(vec3(g), diffuseColor.rgb, .5)*vec3(1.,.93,.86);
        float bare = smoothstep(.34,.72, sh*.75+wear*.3); diffuseColor.rgb = mix(faded, zinc, bare*.85); float ru = smoothstep(.55,.8, kn(vec3(vL.x*2.2,vL.y*.4,vL.z*2.2))*.7+kn(vL*7.)*.35); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105,.048,.024), ru*.75); wRough = .1*ru - .15*bare; }` : ''}
      ${kind === 'roof' ? `{ float g = dot(diffuseColor.rgb, vec3(.4,.45,.15)); diffuseColor.rgb = mix(vec3(g)*vec3(1.12,.98,.86), diffuseColor.rgb, .5)*.82; float mo = smoothstep(.5,.78, kn(vL*.9)*.55+kn(vL*4.5)*.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.050,.058,.026)*(.6+.9*kn(vL*13.)), mo*.72); }` : ''}
      ${kind === 'camo' ? `{ vec3 wob = vec3(kn(vL*5.),kn(vL*5.+7.),kn(vL*5.+13.))*.16; float a = kn((vL+wob)*vec3(.9,1.3,.7)+3.), b = kn((vL+wob)*vec3(1.1,1.1,.8)+19.);
        vec3 c = mix(vec3(.088,.098,.054), vec3(.182,.150,.092), smoothstep(.465,.535,a)); c = mix(c, vec3(.030,.033,.026), smoothstep(.59,.66,b));
        float lum = dot(diffuseColor.rgb, vec3(.333)), up = max(0., normalize(vLN).y); c *= .55+1.25*lum; c = mix(vec3(dot(c,vec3(.33))), c, .85)*(.8+.4*kn(vL*1.7));
        // Paint wears to primer and steel where crews and brush rub it; rain draws dirt down the sides
        float chip = smoothstep(.72,.80, kn(vL*21.)*.6+kn(vL*6.)*.45); c = mix(c, vec3(.085,.052,.034), chip*.8);
        float streak = smoothstep(.45,.85, kn(vec3(vL.x*11.,vL.y*.8,vL.z*11.)))*(1.-up); c = mix(c, vec3(.052,.040,.028), streak*.42);
        float mud = smoothstep(1.35,.1, vL.y + (kn(vL*2.2)-.5)*1.2), dust = clamp(kn(vL*6.)*.24 + .05 + up*(.30+.35*kn(vL*2.6)), 0., 1.), splat = smoothstep(.60,.72, kn(vL*9.)*.6+kn(vL*23.)*.4)*smoothstep(2.,.5,vL.y);
        diffuseColor.rgb = mix(c, vec3(.150,.117,.078)*(.65+.6*kn(vL*9.)), clamp(mud*.8+splat*.7+dust*${(wet * 1.35).toFixed(2)},0.,.93)); wRough = .18*max(mud, dust) - .12*chip; }` : ''}
      ${kind === 'dusty' ? `{ // Scanned vehicles carry their own paint; this only sets them in the ground they drove over
        float up = max(0., normalize(vLN).y), mud = smoothstep(1.15,.05, vL.y + (kn(vL*2.4)-.5)*1.1), dust = up*(.10+.34*kn(vL*2.1))*smoothstep(.35,.7,kn(vL*.9+4.)*.6+kn(vL*7.)*.4);
        float lum = dot(diffuseColor.rgb, vec3(.333)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.165,.128,.084)*(.55+.7*kn(vL*11.)), clamp(mud*.55*smoothstep(.25,.6,kn(vL*5.)*.6+kn(vL*19.)*.4)+dust,0.,.8)); wRough = .2*max(mud,dust); }` : ''}
      ${kind === 'charred' ? `{ // Capped, so pale paint, white marks and bare steel all end up as dark as the rest
        float a = kn(vL*1.7)*.40+kn(vL*7.)*.35+kn(vL*23.)*.25, up = max(0., normalize(vLN).y), lum = min(dot(diffuseColor.rgb, vec3(.3,.5,.2)), .14); vec3 soot = vec3(.017,.0155,.014)*(.55+4.*lum), rust = vec3(.029,.0195,.0150)*(.55+3.2*lum);
        diffuseColor.rgb = mix(soot, rust, smoothstep(.50,.70,a)*.85); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.046,.044,.041), up*smoothstep(.52,.80,kn(vL*4.)*.6+kn(vL*17.)*.4)*.45); wRough = .35; }` : ''}
      ${kind === 'burnt' ? `{ float a = kn(vL*2.)*.6+kn(vL*8.)*.4, up = max(0., normalize(vLN).y); diffuseColor.rgb = mix(vec3(.014,.013,.012), vec3(.029,.0195,.0150)*(.55+3.2*min(dot(diffuseColor.rgb, vec3(.333)), .14)), smoothstep(.46,.72,a)*.85); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.046,.044,.041), up*smoothstep(.55,.8,kn(vL*4.))*.45); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + wRough, ${kind === 'charred' || kind === 'burnt' ? '.78' : '.2'}, 1.);`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${kind === 'charred' || kind === 'burnt' ? '\nmaterial.specularColor *= .3; // soot has no sheen' : ''}`).replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${kind === 'charred' || kind === 'burnt' ? '\nmetalnessFactor *= .15;' : ''}`);
  };
  m.customProgramCacheKey = () => 'w' + kind + wet; return m;
}

/** 2x2 twill weave: tow direction alternates, so each cell catches light at a different angle. */
function twill(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const S = 64, c = new Uint8Array(S * S * 4), n = new Uint8Array(S * S * 4), T = 16; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, over = (Math.floor(x / T) + Math.floor(y / T)) % 4 < 2, u = ((over ? y : x) % T) / T * 2 - 1, fib = ((over ? x * 7 + y * 31 : y * 7 + x * 31) % 13) / 13, l = 20 + (over ? 9 : 0) + (1 - u * u) * 12 + fib * 5; c.set([l, l, l + 1, 255], i); n.set([128 + (over ? 0 : u * 52), 128 + (over ? u * 52 : 0), 240, 255], i); }
  const mk = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(1 / 0.016); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: mk(c, true), normalMap: mk(n, false) };
}

export function makeMaterials(): Record<MatId, THREE.MeshStandardMaterial> & { burnt: THREE.MeshStandardMaterial } {
  const L = new THREE.TextureLoader();
  const pbr = (id: string, metres: number, o: THREE.MeshStandardMaterialParameters = {}) => {
    const t = (k: string, srgb = false) => { const x = L.load(`/assets/tex/${id}_${k}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.setScalar(1 / metres); x.anisotropy = 8; if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
    const arm = t('arm'); return new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor'), roughnessMap: arm, metalnessMap: arm, metalness: 1, roughness: 1, ...o });
  };
  const B = (m: THREE.MeshStandardMaterial) => weather(m, 'building');
  return {
    cement: weather(pbr('clay_roof_tiles_02', 2.6, { map: null, color: 0x6a5d50 }), 'building'), pane: new THREE.MeshStandardMaterial({ color: 0x9b9f9a, roughness: 0.12, metalness: 0.1, envMapIntensity: 1.2 }), render: B(new THREE.MeshStandardMaterial({ color: 0xe2d8bb, roughness: 0.9 })), cream: B(new THREE.MeshStandardMaterial({ color: 0xcfc4a2, roughness: 0.6 })), charcoal: new THREE.MeshStandardMaterial({ color: 0x4a5055, roughness: 0.7 }), hedge: new THREE.MeshStandardMaterial({ color: 0x59692a, roughness: 1 }),
    brick: B(pbr('red_brick_03', 2.2)), plaster: B(pbr('worn_plaster_wall', 3, { color: 0xe6dcc6 })), concrete: B(pbr('concrete_wall_008', 3)), corrugated: weather(pbr('rusty_corrugated_iron', 2.4, { metalness: 0.35 }), 'sheet'),
    rust: pbr('rusty_metal_02', 1.5, { metalness: 0.6 }), tiles: weather(pbr('clay_roof_tiles_02', 2.6), 'roof'), slate: weather(pbr('roof_07', 3), 'roof'), floor: B(pbr('concrete_floor_worn_001', 3)),
    wood: B(new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 0.95 })), glass: new THREE.MeshStandardMaterial({ color: 0x0d1113, roughness: 0.06, metalness: 0.75, envMapIntensity: 1.2 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x53565a, roughness: 0.55, metalness: 0.8 }), paint: pbr('green_metal_rust', 2, { metalness: 0.35 }), drab: weather(new THREE.MeshStandardMaterial({ color: 0x4d5138, roughness: 0.72, metalness: 0.12 }), 'dusty'),
    rubber: weather(new THREE.MeshStandardMaterial({ color: 0x0f0f0f, roughness: 0.95 }), 'building'), camo: weather(pbr('green_metal_rust', 1.6, { metalness: 0.15, roughness: 1.1 }), 'camo'),
    dark: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.7, metalness: 0.4 }), canvas: weather(new THREE.MeshStandardMaterial({ color: 0x4a4d38, roughness: 1 }), 'building'),
    earth: pbr('brown_mud_03', 2.5), bag: weather(new THREE.MeshStandardMaterial({ color: 0x8b7c5c, roughness: 1 }), 'building'), white: B(new THREE.MeshStandardMaterial({ color: 0xb9b8ae, roughness: 0.6, metalness: 0.2 })),
    carbon: new THREE.MeshPhysicalMaterial({ ...twill(), roughness: 0.42, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.12 }), copper: new THREE.MeshStandardMaterial({ color: 0xb4632c, roughness: 0.35, metalness: 0.95 }), tpu: new THREE.MeshStandardMaterial({ color: 0x1b1c1d, roughness: 0.88 }),
    pcb: new THREE.MeshStandardMaterial({ color: 0x10161c, roughness: 0.4, metalness: 0.1 }), prop: new THREE.MeshPhysicalMaterial({ color: 0x24282b, roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.2, side: THREE.DoubleSide }), wrap: new THREE.MeshStandardMaterial({ color: 0x14243f, roughness: 0.3, metalness: 0.05 }), red: new THREE.MeshStandardMaterial({ color: 0x8e1410, roughness: 0.45 }),
    stucco: B(new THREE.MeshStandardMaterial({ color: 0xc4bca8, roughness: 0.85 })), blue: B(new THREE.MeshStandardMaterial({ color: 0x3f86b5, roughness: 0.6 })),
    bark: B(new THREE.MeshStandardMaterial({ color: 0x7c6f5e, roughness: 1 })), pond: new THREE.MeshStandardMaterial({ color: 0x20260f, roughness: 0.16 }), deck: B(new THREE.MeshStandardMaterial({ color: 0x8a5a48, roughness: 0.9 })),
    shutter: B(new THREE.MeshStandardMaterial({ color: 0xb5ab8c, roughness: 0.8 })), cloth: new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.95 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x3b3d24, roughness: 0.5, metalness: 0.2 }), zinc: new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.32, metalness: 0.95 }),
    cage: new THREE.MeshStandardMaterial({ color: 0x2c2a27, roughness: 0.8, metalness: 0.5 }), burnt: weather(pbr('rusty_metal_02', 1.8, { metalness: 0.3, side: THREE.DoubleSide }), 'burnt'),
  };
}
