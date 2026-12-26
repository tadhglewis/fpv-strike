import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from './atmosphere';
import type { P2 } from './maps';
import { clamp, hash2, lerp, vnoise } from './noise';
import type { World } from './world';

// What vehicles leave on the ground: tyre and track marks, scrapes, a shed track, and the churned mud round one that has sunk in.

/** Quads kept before the oldest give way to new ones */
const MAX = 9000;
export const TYRE = 0, TRACK = 1, GOUGE = 2;
type Kind = typeof TYRE | typeof TRACK | typeof GOUGE;
/** One line being drawn: where it got to, and which way it was going */
export interface Line { x: number; z: number; dx: number; dz: number; v: number; on: boolean; /** Mud still stuck to the tread, carried onto the road */ dirt: number }
export const line = (): Line => ({ x: 0, z: 0, dx: 0, dz: 0, v: 0, on: false, dirt: 0 });

function skin(head: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => { s.uniforms.uHead = head;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 mark; attribute float born; uniform float uHead; varying vec4 vK; varying vec2 vG; varying float vF;')
      // Pulled towards the eye, more so far off where the ground is drawn more coarsely. The oldest marks fade before they are reused.
      .replace('#include <project_vertex>', `#include <project_vertex>\nvK = mark; vF = smoothstep(${MAX}., ${MAX - 700}., uHead - born); vG = position.xz; { float d = length(mvPosition.xyz); gl_Position = projectionMatrix * vec4(mvPosition.xyz*(1. - .002 - .03/max(d,1.)), 1.); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vK; varying vec2 vG; varying float vF; float mH;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `
        float u = vK.x, v = vK.y, kind = floor(vK.z + .01), hard = fract(vK.z)*2., au = abs(u), n = vn(vG*5.)*.6 + vn(vG*17.)*.4, fw = fwidth(v), near = 1.-smoothstep(.04,.16,fw);
        float edge = 1.-smoothstep(.72,1.,au + (n-.5)*.35), pat; vec3 c; float a;
        if (kind < .5) { float w = fract(v/.13 + (u > 0. ? u : -u)*.9); pat = smoothstep(.2,.35,w)*smoothstep(.85,.7,w); pat = mix(pat, 1., smoothstep(.12,0.,au)); }
        else { float w = fract(v/.165); pat = smoothstep(.12,.24,w)*smoothstep(.72,.6,w); }
        pat = mix(.55, pat, near);
        if (kind > 1.5) { // bare steel dragged along
          float st = vn(vec2(u*17., v*.8))*.6 + vn(vec2(u*43., v*1.7))*.4; vec3 cut = mix(vec3(.03), vec3(.25,.24,.225), smoothstep(.45,.62,st)); c = mix(vec3(.05,.036,.024)*(.7+.6*n), cut, hard); a = edge*mix(.9, .25+.6*smoothstep(.42,.6,st), hard); mH = mix(-(1.-u*u)*.09, 0., hard);
        } else { c = mix(vec3(.066,.049,.032)*(.72+.55*n), vec3(.105,.085,.062)*(.8+.4*n), hard); a = edge*mix(.46+.42*pat, .15+.7*pat*smoothstep(.25,.6,n), hard); mH = (pat*.018 - (1.-u*u)*.03)*(1.-hard); }
        diffuseColor.rgb = c; diffuseColor.a *= clamp(a*vK.w*vF, 0., .93);`)
      .replace('#include <normal_fragment_maps>', `{ vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 g = sign(det)*(dFdx(mH)*r1 + dFdy(mH)*r2); normal = normalize(abs(det)*normal + g*(1.-smoothstep(.05,.3,fwidth(v)))); }`);
  }; m.customProgramCacheKey = () => 'marks'; return m;
}

export class Marks {
  private pos = new Float32Array(MAX * 12); private nor = new Float32Array(MAX * 12); private mark = new Float32Array(MAX * 16); private born = new Float32Array(MAX * 4); private head = { value: 0 }; private geo = new THREE.BufferGeometry(); private n = 0; private at: THREE.BufferAttribute[] = []; private mesh: THREE.Mesh | null = null; private extra: THREE.Mesh[] = []; private plate: THREE.BufferGeometry | null = null; private steel: THREE.Material | null = null; private wet: THREE.Material | null = null;
  constructor(private w: World) {}
  private open() {
    const ix = new Uint32Array(MAX * 6); for (let i = 0; i < MAX; i++) ix.set([0, 2, 1, 1, 2, 3].map((k) => i * 4 + k), i * 6); this.geo.setIndex(new THREE.BufferAttribute(ix, 1)); this.at = [this.pos, this.nor, this.mark, this.born].map((d, i) => { const a = new THREE.BufferAttribute(d, [3, 3, 4, 1][i]); a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(['position', 'normal', 'mark', 'born'][i], a); return a; });
    const m = this.mesh = new THREE.Mesh(this.geo, skin(this.head)); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 1; this.w.scene.add(m);
  }
  /** Carry a line on to x, z. `half` is half its width, `hard` 0 on soil to 1 on a sealed road, `k` how strong it shows. */
  draw(l: Line, x: number, z: number, half: number, kind: Kind, hard: number, k: number) {
    if (!l.on || k < 0.03) { l.on = k >= 0.03; l.x = x; l.z = z; l.dx = l.dz = 0; return; } let dx = x - l.x, dz = z - l.z; const d = Math.hypot(dx, dz); if (d < 0.25) return; if (d > 9) { l.x = x; l.z = z; l.dx = l.dz = 0; return; } dx /= d; dz /= d; if (!l.dx && !l.dz) { l.dx = dx; l.dz = dz; }
    if (!this.mesh) this.open(); const i = this.n++ % MAX, g = this.w.ground, P = this.pos, N = this.nor, Q = this.mark, kd = kind + clamp(hard, 0, 1) * 0.499; let mx = l.dx + dx, mz = l.dz + dz; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const put = (c: number, px: number, pz: number, ux: number, uz: number, s: number, v: number) => { const X = px + uz * s * half, Z = pz - ux * s * half, a = (i * 4 + c) * 3, h = g(X, Z), nx = g(X - 0.5, Z) - g(X + 0.5, Z), nz = g(X, Z - 0.5) - g(X, Z + 0.5), nl = Math.hypot(nx, 1, nz); P[a] = X; P[a + 1] = h; P[a + 2] = Z; N[a] = nx / nl; N[a + 1] = 1 / nl; N[a + 2] = nz / nl; Q.set([s, v, kd, k], (i * 4 + c) * 4); };
    put(0, l.x, l.z, l.dx, l.dz, -1, l.v); put(1, l.x, l.z, l.dx, l.dz, 1, l.v); put(2, x, z, dx, dz, -1, l.v + d); put(3, x, z, dx, dz, 1, l.v + d);
    // The last stretch bends to meet this one
    l.x = x; l.z = z; l.dx = dx; l.dz = dz; l.v = (l.v + d) % 858; this.born.fill(this.n, i * 4, i * 4 + 4); this.head.value = this.n;
    for (const a of this.at) { if (a.updateRanges.length > 90) a.clearUpdateRanges(); a.addUpdateRange(i * 4 * a.itemSize, 4 * a.itemSize); a.needsUpdate = true; } this.geo.setDrawRange(0, Math.min(this.n, MAX) * 6);
  }
  private bent = new Map<number, number>(); private fresh = 0; private sent = 0;
  /** Grass pressed down where something heavy went, to at most this share of its density */
  flatten(x: number, z: number, keep: number) { const i = Math.floor(x) + 1024, j = Math.floor(z) + 1024; if (i < 0 || j < 0 || i > 2047 || j > 2047) return; const o = (j * 2048 + i) * 4, A = this.w.terrain.aux, tex = this.w.mesh?.auxTex, was = this.bent.get(o) ?? A[o + 2], to = Math.round(was * keep); if (A[o + 2] <= to) return; this.bent.set(o, was); A[o + 2] = to; if (tex) { tex.addUpdateRange(o, 4); this.fresh++; } }
  /** Send pressed grass to the graphics card, not more than once in a while */
  tidy(t: number) { if (this.fresh && (Math.abs(t - this.sent) > 1.2)) { this.sent = t; this.fresh = 0; this.w.mesh.auxTex.needsUpdate = true; } }
  /** A thrown track, link by link, flat on the ground along `way`, which starts under the front wheel and runs back. */
  shed(way: P2[], width: number, length: number, side: number) {
    const PITCH = 0.165, n = Math.round(length / PITCH), g = this.w.ground;
    this.plate ??= (() => { const b = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z); return mergeGeometries([b(0.96, 0.035, 0.148, 0, 0.03, 0), b(1, 0.03, 0.035, 0, 0.05, 0.045), b(0.1, 0.085, 0.07, -0.17, 0.085, 0), b(0.1, 0.085, 0.07, 0.17, 0.085, 0), ...[-0.36, -0.12, 0.12, 0.36].map((x) => b(0.13, 0.045, 0.07, x, 0.03, 0.083))])!; })();
    this.steel ??= new THREE.MeshStandardMaterial({ color: 0x4b4842, roughness: 0.58, metalness: 0.6 }); const im = new THREE.InstancedMesh(this.plate, this.steel, n), M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), C = new THREE.Color();
    let i = 0, seg = 0, x = way[0][0], z = way[0][1], px = x, pz = z; for (; i < n; i++) {
      // Walk back along the way, straight on past its end, with the slack lying in a slight snake
      let tx = 0, tz = 0; while (seg < way.length - 1 && Math.hypot(way[seg + 1][0] - x, way[seg + 1][1] - z) < PITCH * 1.5) seg++; const q = way[Math.min(seg + 1, way.length - 1)]; tx = q[0] - x; tz = q[1] - z; const l = Math.hypot(tx, tz); if (l < PITCH) { tx = x - px; tz = z - pz; } const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L; const t = i / n, w = (Math.sin(i * 0.17) * 0.09 + side * 0.5 * Math.max(0, t - 0.55) ** 2 * 5) * Math.min(1, i / 14), cx = x - tz * w, cz = z + tx * w, dw = Math.cos(i * 0.17) * 0.093 + side * 0.4 * Math.max(0, t - 0.55);
      Z.set(tx - tz * dw, 0, tz + tx * dw).normalize(); Z.y = (g(cx + Z.x * 0.4, cz + Z.z * 0.4) - g(cx - Z.x * 0.4, cz - Z.z * 0.4)) / 0.8; Z.normalize(); X.set(Z.z, 0, -Z.x).normalize(); Y.crossVectors(Z, X); X.multiplyScalar(width);
      M.makeBasis(X, Y, Z).setPosition(cx, g(cx, cz) + 0.012 + 0.012 * hash2(i, 3, 7), cz); im.setMatrixAt(i, M); if (i % 3 === 0) this.flatten(cx, cz, 0.12); const k = 0.55 + 0.6 * hash2(i, 9, 4); im.setColorAt(i, C.setRGB(k, k * lerp(0.94, 1, hash2(i, 5, 8)), k * lerp(0.84, 0.97, hash2(i, 5, 8)))); px = x; pz = z; x += tx * PITCH; z += tz * PITCH; }
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); this.keep(im); return im;
  }
  private keep(m: THREE.Mesh) { this.extra.push(m); this.w.scene.add(m); if (this.extra.length > 40) { const o = this.extra.shift()!; this.w.scene.remove(o); (o as THREE.InstancedMesh).dispose?.(); if (!(o as THREE.InstancedMesh).isInstancedMesh) o.geometry.dispose(); } }
  /** Mud heaped along both sides of wheels that dug themselves in, with the deep ruts that led there. Returns a function that sets how deep it has got, 0..1. */
  mire(x: number, z: number, yaw: number, o: { track: number; half: number; front: number; back: number; tail: number; /** Where the driven wheels stand */ at: number[] }): (k: number) => void {
    const U = [-3.1, -2.3, -1.75, -1.3, -0.95, -0.6, 0.6, 0.95, 1.3, 1.75, 2.3, 3.1], H = [-0.05, 0.3, 0.85, 1, 0.5, 0, 0, 0.5, 1, 0.85, 0.3, -0.05], W = U.length, dz = 0.22, rows = Math.ceil((o.back + o.tail - o.front) / dz), P: number[] = [], uv: number[] = [], up: number[] = [], ix: number[] = [], g = this.w.ground, s = Math.sin(yaw), c = Math.cos(yaw);
    for (const side of [-1, 1]) for (let j = 0; j <= rows; j++) { const v = o.front + j * dz, behind = v - o.back, end = clamp(j / 3, 0, 1) * clamp((rows - j) / 7, 0, 1); let wheel = 0; for (const a of o.at) wheel = Math.max(wheel, 1 - Math.abs(v - a) / 1.15); const h = (0.11 + 0.17 * Math.max(0, wheel) + 0.17 * Math.exp(-(((behind - 0.75) / 0.7) ** 2))) * end;
      for (let i = 0; i < W; i++) { const n = vnoise(v * 2.6 + side * 9, i * 0.8 + x, 5), n2 = vnoise(v * 6.5, i * 1.9 + side * 5 + z, 6), a = side * o.track + U[i] * o.half * (1 + (n - 0.5) * 0.3), b = v + (n2 - 0.5) * 0.16, px = x + c * a + s * b, pz = z - s * a + c * b, heap = behind > 0.1 && Math.abs(U[i]) < 1 ? 0.13 * Math.exp(-(((behind - 0.9) / 0.6) ** 2)) : 0; P.push(px, g(px, pz), pz); uv.push(a, b); up.push(Math.max(-0.05, H[i] * h * (0.5 + n * 0.75 + n2 * 0.4) + heap * n2 * 1.6) + (H[i] <= 0 && Math.abs(U[i]) < 1 ? 0.025 : 0)); }
      if (j < rows) for (let i = 0; i < W - 1; i++) { const q = (side > 0 ? rows + 1 : 0) * W + j * W + i; ix.push(q, q + W, q + 1, q + 1, q + W, q + W + 1); } }
    for (const side of [-1, 1]) for (let v = o.front; v < o.back + o.tail; v += 0.6) this.flatten(x + c * side * o.track + s * v, z - s * side * o.track + c * v, 0.08);
    const G = new THREE.BufferGeometry(), A = new THREE.Float32BufferAttribute(P, 3), base = P.filter((_, i) => i % 3 === 1), col = up.flatMap((h, i) => { const u = Math.abs(U[i % W]), k = u < 1 ? 0.55 : 0.85 + Math.min(0.4, h * 1.5); return [k, k * 0.97, k * 0.93]; }); G.setAttribute('position', A); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G.setIndex(ix);
    if (!this.wet) { const e = this.w.mats.earth, m = e.clone(); m.vertexColors = true; m.roughness = 0.93; m.metalness = 0; m.roughnessMap = m.metalnessMap = null; /* its own gloss looks like foil on heaps */ m.normalScale?.setScalar(0.7); if (m.color) m.color.setHex(0xb09a80); this.wet = m; } const mesh = new THREE.Mesh(G, this.wet); mesh.castShadow = mesh.receiveShadow = true; this.keep(mesh); let was = -1;
    return (k) => { if (Math.abs(k - was) < 0.04) return; was = k; for (let i = 0; i < up.length; i++) A.setY(i, base[i] + up[i] * Math.min(1, k * 1.15) - 0.04 * (1 - k)); A.needsUpdate = true; G.computeVertexNormals(); G.computeBoundingSphere(); };
  }
  /** A clean field for the next attempt */
  clear() { if (this.bent.size) { const A = this.w.terrain.aux, tex = this.w.mesh?.auxTex; for (const [o, b] of this.bent) A[o + 2] = b; this.bent.clear(); this.fresh = 0; if (tex) { tex.clearUpdateRanges(); tex.needsUpdate = true; } } this.n = 0; this.geo.setDrawRange(0, 0); for (const m of this.extra) { this.w.scene.remove(m); if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); else m.geometry.dispose(); } this.extra.length = 0; }
}
const all = new WeakMap<World, Marks>();
export const marksOf = (w: World) => { let m = all.get(w); if (!m) all.set(w, m = new Marks(w)); return m; };
