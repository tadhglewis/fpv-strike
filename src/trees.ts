import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { clamp, hash2, rng, smooth, vnoise } from './noise';
import { HALF, SIZE, type Terrain } from './terrain';

export interface TreeInst { x: number; y: number; z: number; s: number; rot: number; sp: number; r: number; h: number }
interface Species { name: string; height: number; crown: number; branches: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null; barkMat: THREE.MeshStandardMaterial; leafMat: THREE.MeshStandardMaterial | null; size: number }

const AZ = 8, EL = 4, TILE = 256, ELS = [0, 25, 50, 78].map((d) => d * Math.PI / 180);
const NEAR = 62, FADE = 10;
export const windU = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0.3) } };

const DEFS: { name: string; preset: string; h: number; bare?: boolean; tint?: number; seed: number }[] = [
  { name: 'oak', preset: 'Oak Medium', h: 13, tint: 0xb9c08a, seed: 21 },
  { name: 'ash', preset: 'Ash Medium', h: 15, tint: 0xc4c795, seed: 8 },
  { name: 'aspen', preset: 'Aspen Medium', h: 14, tint: 0xd8cf86, seed: 5 },
  { name: 'pine', preset: 'Pine Medium', h: 18, tint: 0xa9b698, seed: 31 },
  { name: 'dead', preset: 'Oak Medium', h: 10, bare: true, seed: 77 },
  { name: 'bush', preset: 'Bush 1', h: 2.4, tint: 0xb7bf86, seed: 3 },
];

function makeSpecies(d: (typeof DEFS)[0]): Species {
  const t = new Tree(); t.loadPreset(d.preset); t.options.seed = d.seed;
  // Presets are built for hero shots. Fewer, larger leaf cards and coarser limbs hold up at flying distance for a third of the triangles.
  const b = t.options.branch, L = t.options.leaves; L.count = Math.max(1, Math.round(L.count * 0.55)); L.size *= 1.32;
  for (const k of [0, 1, 2, 3] as const) { b.sections[k] = Math.max(1, Math.round(b.sections[k] * 0.55)); b.segments[k] = k === 0 ? 7 : k === 1 ? 4 : 3; }
  if (d.bare) t.options.leaves.count = 0;
  t.generate();
  const br = (t.branchesMesh.geometry as THREE.BufferGeometry).clone(), lv = d.bare ? null : (t.leavesMesh.geometry as THREE.BufferGeometry).clone();
  const box = new THREE.Box3().setFromBufferAttribute(br.getAttribute('position') as THREE.BufferAttribute);
  if (lv) box.union(new THREE.Box3().setFromBufferAttribute(lv.getAttribute('position') as THREE.BufferAttribute));
  const k = d.h / box.max.y; br.scale(k, k, k); lv?.scale(k, k, k);
  const bm = t.branchesMesh.material as THREE.MeshPhongMaterial, lm = t.leavesMesh.material as THREE.MeshPhongMaterial;
  const barkMat = new THREE.MeshStandardMaterial({ map: bm.map, normalMap: bm.normalMap, roughness: 1, color: new THREE.Color(0.98, 0.94, 0.88) });
  let crown = 1.2, leafMat: THREE.MeshStandardMaterial | null = null;
  if (lv) {
    lv.computeBoundingBox(); const b = lv.boundingBox!, c = b.getCenter(new THREE.Vector3()), e = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    crown = (e.x + e.z) / 2;
    // Round crown normals plus baked depth shading make a cloud of cards read as foliage volume
    const p = lv.getAttribute('position'), n = new Float32Array(p.count * 3), col = new Float32Array(p.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).sub(c); const q = Math.hypot(v.x / e.x, v.y / e.y, v.z / e.z);
      const up = (v.y / e.y + 1) / 2, ao = clamp(0.5 + 0.34 * q * q + 0.22 * up, 0.42, 1);
      v.x /= e.x; v.y = v.y / e.y + 0.7; v.z /= e.z; v.normalize(); n.set([v.x, v.y, v.z], i * 3); col.set([ao, ao, ao], i * 3);
    }
    lv.setAttribute('normal', new THREE.BufferAttribute(n, 3)); lv.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (lm.map) lm.map.colorSpace = THREE.SRGBColorSpace;
    leafMat = new THREE.MeshStandardMaterial({ map: lm.map, color: d.tint, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.35, roughness: 0.85 });
    leafMat.color.multiplyScalar(1.75);
  }
  return { name: d.name, height: d.h, crown, branches: br, leaves: lv, barkMat, leafMat, size: Math.max(d.h, box.getSize(new THREE.Vector3()).x * k, box.getSize(new THREE.Vector3()).z * k) * 1.08 };
}

const DITHER = `float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }`;

export class Forest {
  group = new THREE.Group(); trees: TreeInst[] = []; near: TreeInst[] = [];
  private sp: Species[] = []; private grid = new Map<number, TreeInst[]>();
  private inst: { br: THREE.InstancedMesh; lv: THREE.InstancedMesh | null }[] = []; private last = new THREE.Vector3(1e9, 0, 0);
  private atlases: THREE.WebGLRenderTarget[] = [];
  static MAXN = 340;
  dispose() { this.atlases.forEach((a) => a.dispose()); this.sp.forEach((s) => { s.branches.dispose(); s.leaves?.dispose(); }); }

  constructor(public t: Terrain) { this.place(); }

  private add(x: number, z: number, sp: number, r: () => number) {
    const s = 0.72 + r() * 0.62, d = DEFS[sp], n: TreeInst = { x, z, y: this.t.height(x, z) - 0.12, s, rot: r() * 6.283, sp, r: 0, h: d.h * s };
    this.trees.push(n);
    if (Math.abs(x) < HALF && Math.abs(z) < HALF) { const k = this.key(x, z); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(n); }
  }
  private key(x: number, z: number) { return Math.floor((x + 4096) / 16) * 1024 + Math.floor((z + 4096) / 16); }

  private place() {
    const t = this.t, m = t.map, r = rng(m.seed + 900), roads = t.roads.flatMap((q) => q.pts.map((p) => ({ x: p[0], z: p[1], r: q.width / 2 + 2.6 })));
    const rg = new Map<number, { x: number; z: number; r: number }[]>();
    const addR = (o: { x: number; z: number; r: number }) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = this.key(o.x + a * 16, o.z + b * 16); (rg.get(k) ?? rg.set(k, []).get(k)!).push(o); } };
    roads.forEach(addR);
    for (const q of m.trenches) for (const p of q.pts) for (let i = 0; i < 1; i++) addR({ x: p[0], z: p[1], r: 5 });
    const big = [...m.flats.map((f) => ({ x: f.x, z: f.z, r: f.r + 3 })), ...m.buildings.map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w ?? 11, b.d ?? 9) * 0.6 + 3 }))];
    const lines = m.poles.flatMap((l) => l.slice(1).map((b, i) => [l[i], b] as const));
    const segD = (x: number, z: number, a: readonly number[], b: readonly number[]) => { const vx = b[0] - a[0], vz = b[1] - a[1], q = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz), 0, 1); return Math.hypot(a[0] + vx * q - x, a[1] + vz * q - z); };
    // Keep a launch corridor open in front of the pad
    const corridor = (x: number, z: number) => { const dx = x - m.pad.x, dz = z - m.pad.z; return Math.hypot(dx, dz) < 34 || (dz < 0 && dz > -170 && Math.abs(dx) < 20 - dz * 0.12); };
    const free = (x: number, z: number, pad = 0) => !corridor(x, z) && !big.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + pad) && !(rg.get(this.key(x, z)) ?? []).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + pad) && !lines.some(([a, b]) => segD(x, z, a, b) < 3.5);
    const war = (x: number, z: number) => m.craters.reduce((v, c) => Math.max(v, 1 - smooth(c.r * 0.5, c.r * 1.1, Math.hypot(c.x - x, c.z - z))), 0);
    const pick = (x: number, z: number) => { if (r() < 0.04 + war(x, z) * 0.6) return 4; return vnoise(x / 160, z / 160, m.seed + 70) < m.pine * 0.9 ? (r() < 0.9 ? 3 : 1) : Math.floor(r() * 3); };
    // Treelines along field borders. Borders are found by walking the warped field lookup.
    for (let z = -HALF + 6; z < HALF - 6; z += 4.5) for (let x = -HALF + 6; x < HALF - 6; x += 4.5) {
      const jx = x + (r() - 0.5) * 3.6, jz = z + (r() - 0.5) * 3.6, f = t.field(jx, jz), forest = t.forestAt(jx, jz);
      const line = f.edge < 3.2 && vnoise(jx / 170, jz / 170, m.seed + 60) > 0.46 && vnoise(jx / 23, jz / 23, 61) > 0.27;
      if (!(line || (forest > 0.5 && r() < 0.62))) { if (f.edge < 4 && r() < 0.05 && free(jx, jz)) this.add(jx, jz, 5, r); continue; }
      if (!free(jx, jz)) continue;
      this.add(jx, jz, r() < (line ? 0.3 : 0.12) ? 5 : pick(jx, jz), r);
    }
    for (const b of m.buildings) if (b.kind === 'house' || b.kind === 'ruin') for (let k = 0; k < 3; k++) { const a = r() * 6.28, q = 12 + r() * 10, x = b.x + Math.cos(a) * q, z = b.z + Math.sin(a) * q; if (free(x, z)) this.add(x, z, r() < 0.5 ? 5 : pick(x, z), r); }
    // Distant woods, impostors only
    for (let k = 0; k < 26000 && this.trees.length < 22000; k++) {
      const a = r() * 6.283, q = Math.sqrt(1030 ** 2 + r() * (3300 ** 2 - 1030 ** 2)), x = Math.cos(a) * q, z = Math.sin(a) * q;
      if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 6 || vnoise(x / 210, z / 210, m.seed + 50) < 0.5 - m.forest * 0.25) continue;
      this.add(x, z, pick(x, z) === 4 ? 0 : pick(x, z), r); this.trees[this.trees.length - 1].s *= 1.15;
    }
  }

  /** Bake far shadows and forest shade into the terrain's aux map. */
  bakeShadows(sun: THREE.Vector3, boxes: { x: number; z: number; r: number; h: number }[]) {
    const aux = this.t.aux, dx = -sun.x / Math.max(0.12, sun.y), dz = -sun.z / Math.max(0.12, sun.y), len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
    for (let i = 0; i < aux.length; i += 4) aux[i] = 255;
    const blob = (x: number, z: number, a: number, b: number, k: number) => {
      const R = Math.max(a, b) * 1.25;
      for (let j = Math.max(0, Math.floor(z - R + HALF)); j <= Math.min(SIZE - 1, z + R + HALF); j++) for (let i = Math.max(0, Math.floor(x - R + HALF)); i <= Math.min(SIZE - 1, x + R + HALF); i++) {
        const px = i - HALF - x, pz = j - HALF - z, u = (px * ux + pz * uz) / a, v = (-px * uz + pz * ux) / b, d = Math.hypot(u, v), o = (j * SIZE + i) * 4;
        aux[o] = Math.min(aux[o], 255 * (1 - k * (1 - smooth(0.6, 1.25, d))));
      }
    };
    for (const n of this.trees) {
      if (Math.abs(n.x) > HALF || Math.abs(n.z) > HALF) continue;
      const s = this.sp[n.sp], c = Math.max(0.7, s.crown * n.s), h = n.h * 0.6, L = Math.min(h * len, 60);
      blob(n.x + ux * L, n.z + uz * L, c * Math.hypot(1, len * 0.6), c, n.sp === 4 ? 0.3 : 0.85);
    }
    for (const b of boxes) { const L = Math.min(b.h * len, 60) / 2; blob(b.x + ux * L, b.z + uz * L, b.r + L, b.r * 0.9, 0.9); }
  }

  async init(renderer: THREE.WebGLRenderer) {
    this.sp = DEFS.map(makeSpecies);
    // ez-tree decodes its embedded textures asynchronously; the bake needs them ready
    const ready = () => this.sp.every((s) => [s.barkMat.map, s.leafMat?.map].every((m) => !m || (m.image as HTMLImageElement | undefined)?.width));
    for (let i = 0; i < 400 && !ready(); i++) await new Promise((r) => setTimeout(r, 25));
    const { albedo, normal } = this.bake(renderer);
    for (const s of this.sp) {
      const wind = (m: THREE.MeshStandardMaterial, leaf: boolean) => {
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, windU);
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind; varying float vFade;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              { vec3 c = instanceMatrix[3].xyz; vFade = distance(c.xz, cameraPosition.xz);
                float hh = max(0., position.y)/${s.height.toFixed(1)}; float ph = uTime*1.3 + c.x*.21 + c.z*.17; float w = length(uWind);
                float sw = (sin(ph)+.5*sin(ph*2.3+1.))*hh*hh*.035*w; transformed.x += sw*${(s.height * 0.35).toFixed(2)}; transformed.z += sw*${(s.height * 0.15).toFixed(2)};
                ${leaf ? 'float q = uTime*5.+position.x*7.+position.y*5.; transformed += vec3(sin(q),cos(q*1.3),sin(q*.8))*.018*w;' : ''} }`);
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vFade; ${DITHER}`)
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (ign(gl_FragCoord.xy) < smoothstep(${(NEAR - FADE).toFixed(1)}, ${NEAR.toFixed(1)}, vFade)) discard;`);
          if (leaf) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3,.6,.1)))*vec3(1.08,1.02,.70), .2);')
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
            // Light leaking through leaves when looking toward the sun
            .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n#if NUM_DIR_LIGHTS > 0\n{ float tr = pow(max(0., dot(-normalize(vViewPosition), -directionalLights[0].direction)*-1.), 3.); reflectedLight.directDiffuse += diffuseColor.rgb*directionalLights[0].color*(.12+.26*tr)*vColor.r*vec3(1.05,1.1,.55); }\n#endif`);
        };
      };
      wind(s.barkMat, false); if (s.leafMat) wind(s.leafMat, true);
      const mk = (g: THREE.BufferGeometry, m: THREE.Material) => { const i = new THREE.InstancedMesh(g, m, Forest.MAXN); i.frustumCulled = false; i.castShadow = i.receiveShadow = true; i.count = 0; this.group.add(i); return i; };
      this.inst.push({ br: mk(s.branches, s.barkMat), lv: s.leaves && s.leafMat ? mk(s.leaves, s.leafMat) : null });
    }
    this.group.add(this.impostors(albedo, normal));
  }

  private bake(renderer: THREE.WebGLRenderer) {
    const W = AZ * TILE, H = EL * TILE * this.sp.length;
    const mkT = (srgb: boolean) => { const r = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); r.texture.anisotropy = 4; if (srgb) r.texture.colorSpace = THREE.SRGBColorSpace; return r; };
    const A = mkT(true), B = mkT(false), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const old = { t: renderer.getRenderTarget(), a: renderer.autoClear, tm: renderer.toneMapping }, cc = new THREE.Color(), ca = renderer.getClearAlpha(); renderer.getClearColor(cc);
    renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
    this.sp.forEach((s, si) => {
      for (const [rt, nrm] of [[A, false], [B, true]] as const) {
        scene.clear();
        const nm = (map: THREE.Texture | null) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: map }, use: { value: map ? 1 : 0 } }, vertexShader: 'varying vec3 n; varying vec2 u; void main(){ n=normal; u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: 'uniform sampler2D map; uniform float use; varying vec3 n; varying vec2 u; void main(){ if (use>.5 && texture2D(map,u).a<.35) discard; gl_FragColor=vec4(normalize(n)*.5+.5,1.); }' });
        const bark = nrm ? nm(null) : new THREE.MeshBasicMaterial({ map: s.barkMat.map, color: 0x9c948a });
        scene.add(new THREE.Mesh(s.branches, bark));
        if (s.leaves && s.leafMat) scene.add(new THREE.Mesh(s.leaves, nrm ? nm(s.leafMat.map) : new THREE.MeshBasicMaterial({ map: s.leafMat.map, color: s.leafMat.color, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.35 })));
        const c = new THREE.Vector3(0, s.height / 2, 0), h = s.size / 2;
        cam.left = -h; cam.right = h; cam.top = h; cam.bottom = -h; cam.updateProjectionMatrix();
        // Clear to the foliage colour with zero alpha so mips do not get dark fringes
        rt.scissorTest = true;
        for (let e = 0; e < EL; e++) for (let a = 0; a < AZ; a++) {
          const az = a / AZ * Math.PI * 2, el = ELS[e], x = a * TILE, y = (si * EL + e) * TILE;
          rt.viewport.set(x, y, TILE, TILE); rt.scissor.set(x, y, TILE, TILE); renderer.setRenderTarget(rt);
          renderer.setClearColor(nrm ? new THREE.Color(0.5, 1, 0.5) : s.leaves ? new THREE.Color(0x3a4224) : new THREE.Color(0x4a4239), 0); renderer.clear();
          cam.up.set(0, 1, 0); cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(80).add(c); cam.lookAt(c);
          renderer.render(scene, cam);
        }
      }
    });
    renderer.setRenderTarget(old.t); renderer.autoClear = old.a; renderer.toneMapping = old.tm; renderer.setClearColor(cc, ca);
    this.atlases = [A, B]; return { albedo: A.texture, normal: B.texture };
  }

  private impostors(albedo: THREE.Texture, normal: THREE.Texture) {
    const g = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.setAttribute('uv', q.getAttribute('uv')); g.setAttribute('normal', q.getAttribute('normal'));
    const a = new Float32Array(this.trees.length * 4), b = new Float32Array(this.trees.length * 4);
    this.trees.forEach((n, i) => { const s = this.sp[n.sp]; a.set([n.x, n.y + s.height / 2 * n.s, n.z, s.size * n.s], i * 4); b.set([n.rot, n.sp, 0.8 + hash2(i, 7) * 0.4, hash2(i, 9)], i * 4); });
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = this.trees.length;
    const m = new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.95, alphaTest: 0.4 });
    m.onBeforeCompile = (s) => {
      s.uniforms.tN = { value: normal };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 iA, iB; varying float vFade; varying float vRot; varying vec3 vTint; varying vec2 vIuv;`)
        .replace('#include <begin_vertex>', `
        vec3 toC = cameraPosition - iA.xyz; float dd = length(toC); vec3 d = toC/dd; vFade = distance(iA.xz, cameraPosition.xz);
        vec3 rt = normalize(cross(vec3(0,1,0), d + vec3(1e-4,0,0))); vec3 upv = cross(d, rt);
        vec3 transformed = iA.xyz + (rt*position.x + upv*position.y)*iA.w;
        if (vFade < ${(NEAR - FADE - 1).toFixed(1)}) transformed = vec3(0.,-9999.,0.);
        float el = asin(clamp(d.y,-1.,1.)); float az = atan(d.x, d.z) - iB.x;
        float ca = mod(floor(az/6.283185*${AZ}. + .5), ${AZ}.); float re = el < .218 ? 0. : el < .654 ? 1. : el < 1.117 ? 2. : 3.;
        vIuv = (vec2(ca, iB.y*${EL}. + re) + uv)/vec2(${AZ}., ${EL * this.sp.length}.);
        vRot = iB.x; vTint = vec3(iB.z) * mix(vec3(1.06,1.,.86), vec3(.92,1.02,1.), iB.w);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tN; varying float vFade; varying float vRot; varying vec3 vTint; varying vec2 vIuv; ${DITHER}`)
        .replace('#include <map_fragment>', `if (ign(gl_FragCoord.xy) >= smoothstep(${(NEAR - FADE).toFixed(1)}, ${NEAR.toFixed(1)}, vFade)) discard;
          vec4 tx = texture2D(map, vIuv); tx.a *= 1.+.35*clamp((vFade-150.)/500.,0.,1.5); vec3 lc = mix(tx.rgb, vec3(dot(tx.rgb, vec3(.3,.6,.1)))*vec3(1.08,1.02,.70), .2); diffuseColor = vec4(lc*vTint*1.15, tx.a);`)
        .replace('#include <normal_fragment_maps>', `{ vec3 n = texture2D(tN, vIuv).xyz*2.-1.; float c = cos(vRot), q = sin(vRot); n = vec3(c*n.x+q*n.z, n.y, -q*n.x+c*n.z); normal = normalize((viewMatrix*vec4(n,0.)).xyz); }`);
    };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
  }

  around(x: number, z: number, r: number, f: (t: TreeInst) => void) {
    for (let a = Math.floor((x - r + 4096) / 16); a <= Math.floor((x + r + 4096) / 16); a++) for (let b = Math.floor((z - r + 4096) / 16); b <= Math.floor((z + r + 4096) / 16); b++) this.grid.get(a * 1024 + b)?.forEach(f);
  }

  update(cam: THREE.Vector3) {
    if (Math.hypot(cam.x - this.last.x, cam.z - this.last.z) < 3) return;
    this.last.copy(cam);
    const n = this.sp.map(() => 0), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    this.around(cam.x, cam.z, NEAR + 4, (t) => {
      if (Math.hypot(t.x - cam.x, t.z - cam.z) > NEAR + 4 || n[t.sp] >= Forest.MAXN) return;
      M.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(Y, t.rot), s.setScalar(t.s)); const i = this.inst[t.sp], k = n[t.sp]++;
      i.br.setMatrixAt(k, M); i.lv?.setMatrixAt(k, M);
    });
    this.inst.forEach((i, k) => { for (const m of [i.br, i.lv]) if (m) { m.count = n[k]; m.instanceMatrix.needsUpdate = true; } });
  }
  crownOf(t: TreeInst) { return this.sp[t.sp].crown * t.s; }
}

/** Dense grass around the camera. Instances wrap toroidally in the vertex shader, so nothing is uploaded per frame. */
export function makeGrass(tex: { height: THREE.Texture; splat: THREE.Texture; aux: THREE.Texture }, count: number, glsl: string) {
  const R = 46, blades = 7, pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], r = rng(5);
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.28, ox = (r() - 0.5) * 0.6, oz = (r() - 0.5) * 0.6, h = 0.6 + r() * 0.6, lean = 0.12 + r() * 0.3, w = 0.007 + r() * 0.007, sh = 0.75 + r() * 0.5, o = pos.length / 3, c = Math.cos(a), s = Math.sin(a), la = r() * 6.28;
    for (let k = 0; k < 3; k++) { const t = k / 2, ww = w * (1 - t * t * 0.98), bx = Math.cos(la) * lean * t * t, bz = Math.sin(la) * lean * t * t;
      for (const sd of [-1, 1]) { pos.push(ox + bx + c * ww * sd, h * t, oz + bz + s * ww * sd); nor.push(-s * 0.35, 1, c * 0.35); col.push(sh, t, 0); } }
    for (let k = 0; k < 2; k++) { const q = o + k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.InstancedBufferGeometry(); g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('blade', new THREE.Float32BufferAttribute(col, 3));
  const off = new Float32Array(count * 4); for (let i = 0; i < count; i++) off.set([r() * R * 2, r() * R * 2, r() * 6.28, r()], i * 4);
  g.setAttribute('iO', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.8 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, windU, { tHeight: { value: tex.height }, tSplat: { value: tex.splat }, tAux: { value: tex.aux } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 iO; attribute vec3 blade; uniform sampler2D tSplat, tAux; uniform float uTime; uniform vec2 uWind; varying vec3 vCol;\n${glsl}`)
      .replace('#include <begin_vertex>', `
      vec2 c = cameraPosition.xz; vec2 w = c + mod(iO.xy - c, ${R * 2}.) - ${R}.;
      vec2 uvm = (w + ${HALF}.5)/${SIZE}.; vec4 sp = texture2D(tSplat, uvm), ax = texture2D(tAux, uvm);
      float dist = distance(w, c); float dens = ax.b * (1.-smoothstep(.25,.7,sp.g)) * (1.-smoothstep(.1,.4,sp.r)) * (1.-step(.2,ax.a));
      float vis = step(iO.w*.92, dens) * (1.-smoothstep(${(R * 0.62).toFixed(1)}, ${R.toFixed(1)}, dist + iO.w*6.));
      if (max(abs(w.x),abs(w.y)) > ${HALF - 2}.) vis = 0.;
      float dry = smoothstep(.2,.8, sp.b + iO.w*.3-.15);
      float sc = vis * mix(.32,.52,dry) * (.65+.7*fract(iO.w*7.31)); 
      float ca = cos(iO.z), sa = sin(iO.z); vec3 q = vec3(ca*position.x+sa*position.z, position.y, -sa*position.x+ca*position.z);
      q *= vec3(max(.8, sc*1.9), 1., max(.8, sc*1.9)); q.xz *= 1. + dist*.03; q.y *= sc;
      float g = sin(uTime*2.1 + w.x*.35 + w.y*.22) + .5*sin(uTime*5.3 + w.x*1.3); q.xz += uWind*g*.03*blade.y*blade.y*sc*2.;
      vec3 transformed = vec3(w.x, groundH(w) - .02, w.y) + q*step(.01,vis);
      if (vis < .01) transformed.y = -9999.;
      vCol = mix(mix(vec3(.050,.058,.021), vec3(.125,.135,.052), blade.y), mix(vec3(.115,.090,.043), vec3(.30,.245,.125), blade.y), dry) * blade.x * (.8+.4*iO.w);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol;').replace('#include <map_fragment>', 'diffuseColor.rgb = vCol;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; return mesh;
}
