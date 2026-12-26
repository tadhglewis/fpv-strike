import { squeezeOne, squeezeTarget } from './squeeze';
import { TOWN } from './home-data';
import { cityPlan } from './maps-city';
import { level } from './city-ground';
import { EYE_GLSL, windU } from './eye';
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { clamp, hash2, rng, smooth, vnoise } from './noise';
import type { BuildingDef } from './maps';
import { lean, tip, type Tipping } from './tipping';
import { GROUND_TINT_GLSL, HALF, SIZE, type Terrain, LAWN } from './terrain';
import { NOISE_GLSL } from './atmosphere';
import { bark, fernMask, leafAtlases, tuftAtlas, type Leaf, type LeafKind } from './foliage';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface TreeInst { x: number; y: number; z: number; s: number; rot: number; sp: number; r: number; h: number; /** Place in the list */ i: number; /** Set once it has been knocked over, see tip() */ fall?: number; spin?: number; way?: number }
interface Species { name: string; height: number; crown: number; branches: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null; barkMat: THREE.MeshStandardMaterial; leafMat: THREE.MeshStandardMaterial | null; size: number }

/** Drawn once, packed small, and used by every map */
let leaves: ReturnType<typeof leafAtlases> | null = null;
const AZ = 8, EL = 4, TILE = 256, ELS = [0, 25, 50, 78].map((d) => d * Math.PI / 180);
const NEAR = 62, FADE = 10;

interface Def { /** Only grown in the city */ city?: boolean; name: string; preset: string; h: number; leaf?: LeafKind; seed: number; conifer?: { start: number; branches: number; length: number; angle: number; leaves: number; size: number; trunk: number } }
const DEFS: Def[] = [
  { name: 'oak', preset: 'Oak Medium', h: 13, leaf: 'oak', seed: 21 },
  { name: 'ash', preset: 'Ash Medium', h: 15, leaf: 'ash', seed: 8 },
  { name: 'aspen', preset: 'Aspen Medium', h: 14, leaf: 'aspen', seed: 5 },
  { name: 'pine', preset: 'Pine Medium', h: 18, leaf: 'pine', seed: 31, conifer: { start: 0.5, branches: 38, length: 17, angle: 72, leaves: 15, size: 4.4, trunk: 0.95 } },
  { name: 'dead', preset: 'Oak Medium', h: 10, seed: 77 },
  { name: 'bush', preset: 'Bush 1', h: 2.4, leaf: 'bush', seed: 3 },
  { name: 'spruce', preset: 'Pine Medium', h: 17, leaf: 'spruce', seed: 12, conifer: { start: 0.07, branches: 88, length: 21, angle: 104, leaves: 13, size: 4.2, trunk: 0.9 } },
  { name: 'birch', preset: 'Aspen Medium', h: 12, leaf: 'ash', seed: 17, city: true },
];
const PINE = 3, DEAD = 4, BUSH = 5, SPRUCE = 6, BIRCH = 7;

/** Light through leaves: a warm lift when the sun is behind them, using the sun after shadows and cloud. */
const TRANSLUCENT = `#include <lights_fragment_end>
reflectedLight.indirectSpecular *= .3; reflectedLight.directSpecular *= .45; // a crown is rough as a whole, however shiny one leaf is
#if NUM_DIR_LIGHTS > 0
{ vec3 sl = directionalLights[0].direction; float back = max(0., dot(-normal, sl)), fwd = pow(max(0., dot(-geometryViewDir, sl)), 4.); reflectedLight.directDiffuse += diffuseColor.rgb*RECIPROCAL_PI*directLight.color*vec3(1.25,1.2,.42)*(.16 + .75*back + 1.5*fwd); }
#endif`;
/** Keep thin leaves from vanishing as mips average them away. */
const KEEP_ALPHA = (uv: string, size: string, k = 0.28) => `{ vec2 tx = ${uv}*${size}; vec2 a = dFdx(tx), b = dFdy(tx); diffuseColor.a *= 1. + ${k.toFixed(2)}*max(0., .5*log2(max(dot(a,a), dot(b,b)))); }`;

function makeSpecies(d: Def, atlas: Record<LeafKind, Leaf>, pineBark: { map: THREE.Texture; normalMap: THREE.Texture }, aa: boolean, /** Leaf brightness */ lush: number): Species {
  const t = new Tree(); t.loadPreset(d.preset); t.options.seed = d.seed;
  // Presets are built for hero shots. Fewer, larger leaf cards and coarser limbs hold up at flying distance for a third of the triangles.
  const b = t.options.branch, L = t.options.leaves, c = d.conifer;
  if (c) { b.start[1] = c.start; b.children[0] = c.branches; b.length[1] = c.length; b.angle[1] = c.angle; b.radius[0] = c.trunk; L.count = c.leaves; L.size = c.size; L.angle = 34; } else if (d.name === 'bush') { L.count = 3; L.size *= 1.9; } else { L.count = Math.max(1, Math.round(L.count * 0.62)); L.size *= 1.4; }
  for (const k of [0, 1, 2, 3] as const) { b.sections[k] = Math.max(1, Math.round(b.sections[k] * 0.55)); b.segments[k] = k === 0 ? 8 : k === 1 ? 4 : 3; }
  if (!d.leaf) { t.options.leaves.count = 0; b.children[1] = Math.round(b.children[1] * 1.6); b.children[2] = Math.max(4, Math.round(b.children[2] * 1.8)); b.radius[2] *= 0.7; b.radius[3] *= 0.6; }
  t.generate();
  const br = (t.branchesMesh.geometry as THREE.BufferGeometry).clone(), lv = d.leaf ? (t.leavesMesh.geometry as THREE.BufferGeometry).clone() : null;
  const box = new THREE.Box3().setFromBufferAttribute(br.getAttribute('position') as THREE.BufferAttribute);
  if (lv) box.union(new THREE.Box3().setFromBufferAttribute(lv.getAttribute('position') as THREE.BufferAttribute));
  const k = d.h / box.max.y; br.scale(k, k, k); lv?.scale(k, k, k);
  const bm = t.branchesMesh.material as THREE.MeshPhongMaterial;
  const barkMat = c ? new THREE.MeshStandardMaterial({ ...pineBark, roughness: 1, color: new THREE.Color(2.1, 1.75, 1.45) }) : new THREE.MeshStandardMaterial({ map: bm.map, normalMap: bm.normalMap, roughness: 1, color: new THREE.Color(0.72, 0.68, 0.62) });
  let crown = 1.2, leafMat: THREE.MeshStandardMaterial | null = null;
  if (lv && d.leaf) {
    lv.computeBoundingBox(); const b = lv.boundingBox!, c = b.getCenter(new THREE.Vector3()), e = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    crown = (e.x + e.z) / 2;
    // Round crown normals plus baked depth shading make a cloud of cards read as foliage volume
    const p = lv.getAttribute('position'), n = new Float32Array(p.count * 3), col = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).sub(c); const q = d.conifer ? Math.min(1.1, Math.hypot(v.x, v.z) / Math.max(0.4, (e.x + e.z) / 2 * (d.name === 'spruce' ? clamp(0.62 - v.y / e.y * 0.6, 0.08, 1) : 1))) : Math.hypot(v.x / e.x, v.y / e.y, v.z / e.z);
      const up = (v.y / e.y + 1) / 2, card = i >> 2, tone = 0.84 + hash2(card >> 1, 5, d.seed) * 0.32, warm = hash2(card >> 1, 6, d.seed), ao = clamp(0.4 + 0.42 * q * q + 0.24 * up, 0.34, 1) * tone;
      v.x /= e.x; v.y = v.y / e.y + 0.55; v.z /= e.z; v.normalize(); n.set([v.x, v.y, v.z], i * 3); col.set([ao * (0.94 + warm * 0.16), ao, ao * (1.05 - warm * 0.16)], i * 3);
      // One of four clusters per card, half of them mirrored
      const cell = Math.floor(hash2(card, 1, d.seed) * 4), flip = hash2(card, 2, d.seed) < 0.5, corner = i & 3, uu = corner > 1 !== flip ? 1 : 0, vv = corner === 0 || corner === 3 ? 1 : 0; uv.set([((cell & 1) + 0.01 + uu * 0.98) / 2, ((cell >> 1) + 0.004 + vv * 0.98) / 2], i * 2);
    }
    lv.setAttribute('normal', new THREE.BufferAttribute(n, 3)); lv.setAttribute('color', new THREE.BufferAttribute(col, 3)); lv.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // Cards come in crossed pairs. Listing one of each pair first lets the shadow pass draw just those.
    const ix = lv.index!, a: number[] = [], bb: number[] = []; for (let i = 0; i < ix.count; i += 6) (Math.floor(ix.getX(i) / 4) % 2 ? bb : a).push(...[0, 1, 2, 3, 4, 5].map((q) => ix.getX(i + q))); lv.setIndex([...a, ...bb]);
    const { tex, gain, face } = atlas[d.leaf]; leafMat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, side: THREE.DoubleSide, alphaTest: aa ? 0.4 : 0.42, alphaToCoverage: aa, roughness: c ? 0.8 : 0.66 }); leafMat.color.copy(gain).multiplyScalar(1.3 * lush); leafMat.userData.face = face;
  }
  const size = box.getSize(new THREE.Vector3()); return { name: d.name, height: d.h, crown, branches: br, leaves: lv, barkMat, leafMat, size: Math.max(d.h, size.x * k, size.z * k) * 1.08 };
}

const DITHER = `float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }`;

/** Ground a building stands on, with a little room round it, where no tree may grow */
export function onSite(b: BuildingDef, x: number, z: number, room = 2) { const u = x - b.x, v = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw); return Math.abs(u * c - v * s) < (b.w ?? 11) / 2 + room && Math.abs(u * s + v * c) < (b.d ?? 9) / 2 + room; }

export class Forest {
  group = new THREE.Group(); trees: TreeInst[] = []; near: TreeInst[] = [];
  private sp: Species[] = []; private grid = new Map<number, TreeInst[]>();
  private inst: { br: THREE.InstancedMesh; lv: THREE.InstancedMesh | null }[] = []; private last = new THREE.Vector3(1e9, 0, 0);
  private seen: number[] = []; private total: number[] = []; private ball = new THREE.Sphere();
  private atlases: { dispose(): void }[] = []; private leaves: THREE.Texture[] = [];
  static MAXN = 340;
  get barks(): THREE.Material[] { return this.sp.map((s) => s.barkMat); }
  dispose() { this.atlases.forEach((a) => a.dispose()); this.leaves.forEach((t) => t.dispose()); this.sp.forEach((s) => { s.branches.dispose(); s.leaves?.dispose(); }); }

  constructor(public t: Terrain, private aa: boolean) { this.place(); }

  private add(x: number, z: number, sp: number, r: () => number) {
    const s = 0.72 + r() * 0.62, d = DEFS[sp], n: TreeInst = { x, z, y: this.t.height(x, z) - 0.12, s, rot: r() * 6.283, sp, r: 0, h: d.h * s, i: 0 };
    n.i = this.trees.push(n) - 1;
    if (Math.abs(x) < HALF && Math.abs(z) < HALF) { const k = this.key(x, z); (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(n); }
  }
  private key(x: number, z: number) { return Math.floor((x + 4096) / 16) * 1024 + Math.floor((z + 4096) / 16); }

  private place() {
    if (this.t.survey) { // every tree where the lidar found it, as tall as it was measured; ones under two and a half metres are scrub
      const t = this.t, a = t.survey!.trees, r = rng(t.map.seed + 900), P = t.map.pad;
      for (let i = 0; i < a.length; i += 3) { const x = a[i], z = a[i + 1], h = a[i + 2]; if (Math.hypot(x - P.x, z - P.z) < 17 || t.map.planted?.some((q) => Math.hypot(q.x - x, q.z - z) < 4) || t.map.buildings.some((b) => onSite(b, x, z)) || (t.map.id === 'home' && TOWN.some(({ r: q }) => Math.abs(q[0] - x) < 40 && Math.abs(q[1] - z) < 40 && onSite({ kind: 'house', x: q[0], z: q[1], w: q[2], d: q[3], yaw: q[4] }, x, z, 1.2))) || (z < P.z && z > P.z - 120 && Math.abs(x - P.x) < 14)) continue; const low = h < 2.6 || (h < 4.2 && r() < 0.45), sp = low ? BUSH : r() < 0.7 ? 0 : 1; this.add(x, z, sp, r); const n = this.trees[this.trees.length - 1]; n.s = low ? clamp(h / 2, 0.45, 1.9) : h / DEFS[sp].h * 1.08; n.h = DEFS[sp].h * n.s; }
      for (const q of t.map.planted ?? []) { this.add(q.x, q.z, q.sp, r); const n = this.trees[this.trees.length - 1]; n.s = q.h / DEFS[q.sp].h; n.h = q.h; }
      return;
    }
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
    const pick = (x: number, z: number) => { if (r() < 0.04 + war(x, z) * 0.6) return DEAD; return vnoise(x / 160, z / 160, m.seed + 70) < m.pine * 0.9 ? (r() < 0.9 ? (vnoise(x / 55, z / 55, 15) + hash2(x, z, 4) * 0.5 > 0.92 ? PINE : SPRUCE) : 1) : Math.floor(r() * 3); };
    if (m.city) for (const q of cityPlan(m)!.props) if (q.id === 'tree') { this.add(q.x, q.z, q.tint < 0.36 ? 1 : q.tint < 0.64 ? 0 : q.tint < 0.915 ? BIRCH : q.tint < 0.95 ? 2 : SPRUCE, r); const n = this.trees[this.trees.length - 1]; n.s = q.s; n.h = DEFS[n.sp].h * q.s; } // street trees, parks and gardens
    // Treelines along field borders. Borders are found by walking the warped field lookup.
    for (let z = -HALF + 6; z < HALF - 6; z += 4.5) for (let x = -HALF + 6; x < HALF - 6; x += 4.5) {
      if (m.city) continue; const jx = x + (r() - 0.5) * 3.6, jz = z + (r() - 0.5) * 3.6; const f = t.field(jx, jz), forest = t.forestAt(jx, jz);
      const line = f.edge < 3.2 && vnoise(jx / 170, jz / 170, m.seed + 60) > 0.46 && vnoise(jx / 23, jz / 23, 61) > 0.27;
      if (!(line || (forest > 0.5 && r() < 0.62))) { if (f.edge < 4 && r() < 0.05 && free(jx, jz)) this.add(jx, jz, BUSH, r); continue; }
      if (!free(jx, jz)) continue;
      this.add(jx, jz, r() < (line ? 0.3 : 0.12) ? BUSH : pick(jx, jz), r);
    }
    for (const b of m.buildings) if (b.kind === 'house' || b.kind === 'ruin') for (let k = 0; k < 3; k++) { const a = r() * 6.28, q = 12 + r() * 10, x = b.x + Math.cos(a) * q, z = b.z + Math.sin(a) * q; if (free(x, z)) this.add(x, z, r() < 0.5 ? BUSH : pick(x, z), r); }
    // Distant woods, impostors only
    for (let k = 0; k < 26000 && this.trees.length < 22000; k++) {
      const a = r() * 6.283, q = Math.sqrt(1030 ** 2 + r() * (3300 ** 2 - 1030 ** 2)), x = Math.cos(a) * q, z = Math.sin(a) * q;
      if ((m.city && level(x, z) > 0.02) || Math.max(Math.abs(x), Math.abs(z)) < HALF + 6 || vnoise(x / 210, z / 210, m.seed + 50) < 0.5 - m.forest * 0.25) continue;
      this.add(x, z, pick(x, z) === DEAD ? 0 : pick(x, z), r); this.trees[this.trees.length - 1].s *= 1.15;
    }
  }

  /** Bake far shadows and forest shade into the terrain's aux map. */
  bakeShadows(sun: THREE.Vector3, boxes: { x: number; z: number; r: number; h: number }[]) {
    const aux = this.t.aux, dx = -sun.x / Math.max(0.12, sun.y), dz = -sun.z / Math.max(0.12, sun.y), len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
    for (let i = 0; i < aux.length; i += 4) aux[i] = 255;
    const blob = (x: number, z: number, a: number, b: number, k: number) => {
      // Only the box round the slanted oval, and only the inside of the oval: with a low sun these are long and thin
      const X = 1.25 * Math.sqrt((a * ux) ** 2 + (b * uz) ** 2), Z = 1.25 * Math.sqrt((a * uz) ** 2 + (b * ux) ** 2), i0 = Math.max(0, Math.floor(x - X + HALF)), i1 = Math.min(SIZE - 1, x + X + HALF), j1 = Math.min(SIZE - 1, z + Z + HALF);
      for (let j = Math.max(0, Math.floor(z - Z + HALF)); j <= j1; j++) { const pz = j - HALF - z; for (let i = i0; i <= i1; i++) {
        const px = i - HALF - x, u = (px * ux + pz * uz) / a, v = (-px * uz + pz * ux) / b, q = u * u + v * v; if (q >= 1.5625) continue;
        const o = (j * SIZE + i) * 4, l = 255 * (1 - k * (1 - smooth(0.6, 1.25, Math.sqrt(q)))); if (l < aux[o]) aux[o] = l;
      } }
    };
    for (const n of this.trees) {
      if (Math.abs(n.x) > HALF || Math.abs(n.z) > HALF) continue;
      const s = this.sp[n.sp], c = Math.max(0.7, s.crown * n.s), h = n.h * 0.6, L = Math.min(h * len, 60);
      blob(n.x + ux * L, n.z + uz * L, c * Math.hypot(1, len * 0.6), c, n.sp === DEAD ? 0.3 : 0.85);
    }
    for (const b of boxes) { const L = Math.min(b.h * len, 60) / 2; blob(b.x + ux * L, b.z + uz * L, b.r + L, b.r * 0.9, 0.9); }
  }

  async init(renderer: THREE.WebGLRenderer) {
    const [atlas, pineBark] = await Promise.all([leaves ??= leafAtlases(), bark('pine_bark')]); this.leaves = Object.values(atlas).flatMap((l) => l.face ? [l.tex, l.face] : [l.tex]);
    this.sp = DEFS.filter((d) => !d.city || this.t.map.city).map((d) => makeSpecies(d, atlas, pineBark, this.aa, this.t.survey ? 0.62 : 1));
    // ez-tree decodes its embedded textures asynchronously; the bake needs them ready
    const ready = () => this.sp.every((s) => [s.barkMat.map].every((m) => !m || (m.image as HTMLImageElement | undefined)?.width));
    for (let i = 0; i < 400 && !ready(); i++) await new Promise((r) => setTimeout(r, 25));
    const { albedo, normal } = await this.bake(renderer); await Promise.all(this.leaves.map((t) => squeezeOne(renderer, t, true)));
    for (const s of this.sp) {
      const wind = (m: THREE.MeshStandardMaterial, leaf: boolean) => {
        m.customProgramCacheKey = () => `tree-${s.name}-${leaf}`; // the shader text below differs per species
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, windU); if (m.userData.face) sh.uniforms.tFace = { value: m.userData.face };
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + EYE_GLSL + 'uniform float uTime; uniform vec2 uWind; varying float vFade;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              { vec3 c = instanceMatrix[3].xyz; vFade = distance(c.xz, eyeAt().xz);
                float hh = max(0., position.y)/${s.height.toFixed(1)}; float ph = uTime*1.3 + c.x*.21 + c.z*.17; float w = length(uWind);
                float sw = (sin(ph)+.5*sin(ph*2.3+1.))*hh*hh*.035*w; transformed.x += sw*${(s.height * 0.35).toFixed(2)}; transformed.z += sw*${(s.height * 0.15).toFixed(2)};
                ${leaf ? 'float q = uTime*5.+position.x*7.+position.y*5.; transformed += vec3(sin(q),cos(q*1.3),sin(q*.8))*.018*w;' : ''} }`);
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vFade; ${m.userData.face ? 'uniform sampler2D tFace;' : ''} ${DITHER}`)
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (ign(gl_FragCoord.xy) < smoothstep(${(NEAR - FADE).toFixed(1)}, ${NEAR.toFixed(1)}, vFade)) discard;`);
          if (leaf) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n${KEEP_ALPHA('vMapUv', '1024.')}${m.userData.face ? '\nvec3 lf = texture2D(tFace, vMapUv).xyz; diffuseColor.rgb *= .5 + lf.z;' : ''}`)
            .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\nnormal = normalize(vNormal${m.userData.face ? ' + vec3(lf.xy*2.-1., 0.)*1.1' : ''});`).replace('#include <lights_fragment_end>', TRANSLUCENT);
        };
      };
      wind(s.barkMat, false); if (s.leafMat) wind(s.leafMat, true);
      const mk = (g: THREE.BufferGeometry, m: THREE.Material) => { const i = new THREE.InstancedMesh(g, m, Forest.MAXN); i.frustumCulled = false; i.castShadow = i.receiveShadow = true; i.count = 0; this.group.add(i); const half = (g.index?.count ?? 0) / 2, leafy = m === s.leafMat, slot = this.inst.length;
        // Trees in view are listed first. The camera draws those; the shadow pass draws every near tree, as ones behind you still cast into view.
        i.onBeforeRender = () => { i.count = this.seen[slot]; g.setDrawRange(0, Infinity); }; i.onBeforeShadow = () => { i.count = this.total[slot]; if (leafy) g.setDrawRange(0, half); }; return i; };
      this.inst.push({ br: mk(s.branches, s.barkMat), lv: s.leaves && s.leafMat ? mk(s.leaves, s.leafMat) : null });
    }
    this.group.add(this.impostors(albedo, normal));
  }

  private async bake(renderer: THREE.WebGLRenderer) {
    const W = AZ * TILE, H = EL * TILE * this.sp.length;
    const mkT = (srgb: boolean) => { const r = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); r.texture.anisotropy = 4; if (srgb) r.texture.colorSpace = THREE.SRGBColorSpace; return r; };
    const A = mkT(true), B = mkT(false); A.texture.generateMipmaps = B.texture.generateMipmaps = false; /* until the last tile: three redoes them after every one of 600 */ const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const old = { t: renderer.getRenderTarget(), a: renderer.autoClear, tm: renderer.toneMapping }, cc = new THREE.Color(), ca = renderer.getClearAlpha(); renderer.getClearColor(cc);
    renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
    this.sp.forEach((s, si) => {
      for (const [rt, nrm] of [[A, false], [B, true]] as const) {
        scene.clear();
        // Colour is stored multiplied by coverage and divided back out when read, so mips never pick up a dark fringe
        const mt = (m: THREE.MeshStandardMaterial, leaf: boolean) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexColors: leaf, defines: { ...(leaf ? { LEAF: 1 } : {}), ...(nrm ? { NRM: 1 } : {}) }, uniforms: { map: { value: m.map }, tint: { value: m.color } },
          vertexShader: 'varying vec3 n, c; varying vec2 u; void main(){ n = normal; u = uv; c = vec3(1.);\n#ifdef LEAF\nc = color;\n#endif\ngl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: 'uniform sampler2D map; uniform vec3 tint; varying vec3 n, c; varying vec2 u; void main(){ vec4 t = texture2D(map,u);\n#ifdef LEAF\nif (t.a<.35) discard;\n#endif\n#ifdef NRM\ngl_FragColor = vec4(normalize(n)*.5+.5,1.);\n#else\ngl_FragColor = vec4(t.rgb*tint*c*(.25+.75*c.g*c.g),1.);\n#endif\n}' });
        scene.add(new THREE.Mesh(s.branches, mt(s.barkMat, false))); if (s.leaves && s.leafMat) scene.add(new THREE.Mesh(s.leaves, mt(s.leafMat, true)));
        const c = new THREE.Vector3(0, s.height / 2, 0), h = s.size / 2;
        cam.left = -h; cam.right = h; cam.top = h; cam.bottom = -h; cam.updateProjectionMatrix();
        rt.scissorTest = true;
        for (let e = 0; e < EL; e++) for (let a = 0; a < AZ; a++) {
          const az = a / AZ * Math.PI * 2, el = ELS[e], x = a * TILE, y = (si * EL + e) * TILE;
          rt.viewport.set(x, y, TILE, TILE); rt.scissor.set(x, y, TILE, TILE); renderer.setRenderTarget(rt);
          renderer.setClearColor(0x000000, 0); renderer.clear();
          cam.up.set(0, 1, 0); cam.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(80).add(c); cam.lookAt(c);
          renderer.render(scene, cam);
        }
      }
    });
    scene.clear(); for (const rt of [A, B]) { rt.texture.generateMipmaps = true; renderer.setRenderTarget(rt); renderer.render(scene, cam); }
    renderer.setRenderTarget(old.t); renderer.autoClear = old.a; renderer.toneMapping = old.tm; renderer.setClearColor(cc, ca);
    const [a, b] = await Promise.all([squeezeTarget(renderer, A), squeezeTarget(renderer, B)]); this.atlases = a && b ? [a, b] : [A, B]; return { albedo: a ?? A.texture, normal: b ?? B.texture };
  }

  private impostors(albedo: THREE.Texture, normal: THREE.Texture) {
    const g = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.setAttribute('uv', q.getAttribute('uv')); g.setAttribute('normal', q.getAttribute('normal'));
    const a = new Float32Array(this.trees.length * 4), b = new Float32Array(this.trees.length * 4);
    this.trees.forEach((n, i) => { const s = this.sp[n.sp]; a.set([n.x, n.y + s.height / 2 * n.s, n.z, s.size * n.s], i * 4); b.set([n.rot, n.sp, 0.8 + hash2(i, 7) * 0.4, hash2(i, 9)], i * 4); });
    this.far = new THREE.InstancedBufferAttribute(a, 4); g.setAttribute('iA', this.far); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = this.trees.length;
    const m = new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.85, alphaTest: 0.38, alphaToCoverage: this.aa });
    m.onBeforeCompile = (s) => {
      s.uniforms.tN = { value: normal }; s.uniforms.uEye = windU.uEye;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        ${EYE_GLSL} attribute vec4 iA, iB; varying float vFade; varying float vRot; varying vec3 vTint; varying vec4 vIuv; varying float vMix;`)
        .replace('#include <begin_vertex>', `
        vec3 toC = cameraPosition - iA.xyz; float dd = length(toC); vec3 d = toC/dd; vFade = distance(iA.xz, eyeAt().xz);
        vec3 rt = normalize(cross(vec3(0,1,0), d + vec3(1e-4,0,0))); vec3 upv = cross(d, rt);
        vec3 transformed = iA.xyz + (rt*position.x + upv*position.y)*iA.w;
        if (vFade < ${(NEAR - FADE - 1).toFixed(1)}) transformed = vec3(0.,-9999.,0.);
        float el = asin(clamp(d.y,-1.,1.)); float az = atan(d.x, d.z) - iB.x;
        float az8 = az/6.283185*${AZ}. + ${AZ * 2}., a0 = floor(az8); vMix = smoothstep(.3, .7, az8-a0); float re = el < .218 ? 0. : el < .654 ? 1. : el < 1.117 ? 2. : 3.;
        vec2 cell = vec2(${AZ}., ${EL * this.sp.length}.); vIuv = vec4((vec2(mod(a0,${AZ}.), iB.y*${EL}. + re) + uv)/cell, (vec2(mod(a0+1.,${AZ}.), iB.y*${EL}. + re) + uv)/cell);
        vRot = iB.x; vTint = vec3(iB.z*.88) * mix(vec3(1.06,1.,.86), vec3(.92,1.02,1.), iB.w);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tN; varying float vFade; varying float vRot; varying vec3 vTint; varying vec4 vIuv; varying float vMix; ${DITHER}`)
        .replace('#include <map_fragment>', `if (ign(gl_FragCoord.xy) >= smoothstep(${(NEAR - FADE).toFixed(1)}, ${NEAR.toFixed(1)}, vFade)) discard;
          vec4 tx = mix(texture2D(map, vIuv.xy), texture2D(map, vIuv.zw), vMix); diffuseColor = vec4(tx.rgb/max(tx.a,.04)*vTint, tx.a); ${KEEP_ALPHA('vIuv.xy', `vec2(${AZ * TILE}., ${EL * TILE * this.sp.length}.)`, 0.12)}`)
        .replace('#include <normal_fragment_maps>', `{ vec4 nt = mix(texture2D(tN, vIuv.xy), texture2D(tN, vIuv.zw), vMix); vec3 n = nt.xyz/max(nt.a,.04)*2.-1.; float c = cos(vRot), q = sin(vRot); n = vec3(c*n.x+q*n.z, n.y, -q*n.x+c*n.z); normal = normalize((viewMatrix*vec4(n,0.)).xyz); }`).replace('#include <lights_fragment_end>', TRANSLUCENT);
    };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
  }

  private far: THREE.InstancedBufferAttribute | null = null; private down: TreeInst[] = []; private toppling: TreeInst[] = [];
  private impostor(t: TreeInst, on: boolean) { const f = this.far; if (!f) return; f.setW(t.i, on ? this.sp[t.sp].size * t.s : 0); f.addUpdateRange(t.i * 4, 4); f.needsUpdate = true; }
  /** Knock over the trees a blast opening a hole of radius R would break, away from it. */
  fell(p: ArrayLike<number>, R: number) {
    this.around(p[0], p[2], R * 2 + 1, (t) => {
      if (t.fall !== undefined || p[1] > t.y + t.h || p[1] < t.y - 2) return; const d = Math.hypot(t.x - p[0], t.z - p[2]); if (d > R * clamp(9 / t.h, 0.7, 1.7) || (R < 1.3 && t.h > 7)) return;
      t.fall = 0.02; t.spin = 0; t.way = d > 0.05 ? Math.atan2(t.x - p[0], t.z - p[2]) : t.rot; this.down.push(t); this.toppling.push(t); this.impostor(t, false);
    });
  }
  /** Every tree knocked over so far, in order */ get felled(): readonly TreeInst[] { return this.down; }
  topple(dt: number) { if (this.toppling.length) this.toppling = this.toppling.filter((t) => tip(t as Tipping, dt, t.h)); }
  restore() { for (const t of this.down) { delete t.fall; this.impostor(t, true); } this.down = []; this.toppling = []; }

  around(x: number, z: number, r: number, f: (t: TreeInst) => void) {
    for (let a = Math.floor((x - r + 4096) / 16); a <= Math.floor((x + r + 4096) / 16); a++) for (let b = Math.floor((z - r + 4096) / 16); b <= Math.floor((z + r + 4096) / 16); b++) this.grid.get(a * 1024 + b)?.forEach(f);
  }

  update(cam: THREE.Vector3, view: THREE.Frustum) {
    if (Math.hypot(cam.x - this.last.x, cam.z - this.last.z) >= 3) { this.last.copy(cam); this.near = []; this.around(cam.x, cam.z, NEAR + 4, (t) => { if (Math.hypot(t.x - cam.x, t.z - cam.z) <= NEAR + 4) this.near.push(t); }); }
    const n = this.sp.map(() => 0), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), hidden: TreeInst[] = [];
    const put = (t: TreeInst) => { if (n[t.sp] >= Forest.MAXN) return; M.compose(p.set(t.x, t.y, t.z), t.fall === undefined ? q.setFromAxisAngle(Y, t.rot) : q.setFromAxisAngle(Y, t.rot).premultiply(lean(t as Tipping)), s.setScalar(t.s)); const i = this.inst[t.sp], k = n[t.sp]++; i.br.setMatrixAt(k, M); i.lv?.setMatrixAt(k, M); };
    for (const t of this.near) { const S = this.sp[t.sp]; this.ball.center.set(t.x, t.y + S.height * t.s / 2, t.z); this.ball.radius = S.size * t.s * (t.fall === undefined ? 0.72 : 1.3); if (view.intersectsSphere(this.ball)) put(t); else hidden.push(t); }
    this.seen = [...n]; hidden.forEach(put); this.total = n;
    this.inst.forEach((i, k) => { for (const m of [i.br, i.lv]) if (m) { m.count = n[k]; m.instanceMatrix.needsUpdate = true; } });
  }
  crownOf(t: TreeInst) { return this.sp[t.sp].crown * t.s; }
}

export interface GroundTex { height: THREE.Texture; splat: THREE.Texture; aux: THREE.Texture }
/** Picks the plants worth drawing each frame: inside the view, inside the patch, and with simple shapes once they are a few metres off. */
class Cover {
  private at: Float32Array; private start: Uint32Array; private cell: number; private readonly N = 12; private ball = new THREE.Sphere(); private lods: { g: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute }[] = [];
  /** `near` is the distance the first shape is used to; `gone` the heights above ground over which the patch thins out to nothing. */
  constructor(all: Float32Array, shapes: THREE.BufferGeometry[], private R: number, private near: number, private gone: [number, number], private grows: (ground: number, w: number) => boolean) {
    const { N } = this, n = all.length / 4, c = this.cell = R * 2 / N, of = (i: number) => Math.min(N - 1, Math.floor(all[i * 4 + 1] / c)) * N + Math.min(N - 1, Math.floor(all[i * 4] / c)), order = Array.from({ length: n }, (_, i) => i).sort((a, b) => of(a) - of(b));
    this.at = new Float32Array(all.length); this.start = new Uint32Array(N * N + 1); order.forEach((s, i) => { this.at.set(all.subarray(s * 4, s * 4 + 4), i * 4); this.start[of(s) + 1]++; }); for (let i = 0; i < N * N; i++) this.start[i + 1] += this.start[i];
    for (const s of shapes) { const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedBufferAttribute(new Float32Array(all.length), 4).setUsage(THREE.DynamicDrawUsage); g.index = s.index; for (const [k, v] of Object.entries(s.attributes)) g.setAttribute(k, v); g.setAttribute('iO', a); g.instanceCount = 0; this.lods.push({ g, a }); }
  }
  get geometries() { return this.lods.map((l) => l.g); }
  update(cam: THREE.Vector3, view: THREE.Frustum, t: Terrain) {
    const height = (x: number, z: number) => t.height(x, z), { R, N, cell: c, at, start } = this, L = windU.uLook.value, cx = cam.x + L.x * R * 0.55, cz = cam.z + L.y * R * 0.55, R2 = R * R, near2 = this.near * this.near, n = this.lods.map(() => 0), last = n.length - 1, keep = 1 - smooth(this.gone[0], this.gone[1], cam.y - height(cam.x, cam.z)), b = this.ball;
    // The shader puts a plant at iO - R plus whole patch widths, so a world cell always holds the same bucket
    if (keep > 0) for (let j = Math.floor((cz - R) / c); j <= Math.floor((cz + R) / c); j++) for (let i = Math.floor((cx - R) / c); i <= Math.floor((cx + R) / c); i++) {
      b.center.set((i + 0.5) * c, 0, (j + 0.5) * c); if (Math.hypot(b.center.x - cx, b.center.z - cz) > R + c * 0.71) continue; b.center.y = height(b.center.x, b.center.z) + 0.3; b.radius = c * 0.9 + 1.2; if (!view.intersectsSphere(b)) continue;
      const bi = (((i + N / 2) % N) + N) % N, bj = (((j + N / 2) % N) + N) % N, k = bj * N + bi, ox = (i - bi) * c, oz = (j - bj) * c;
      for (let q = start[k] * 4, e = start[k + 1] * 4; q < e; q += 4) {
        if (at[q + 3] > keep) continue; const x = at[q] + ox, z = at[q + 1] + oz, dx = x - cx, dz = z - cz; if (dx * dx + dz * dz > R2) continue;
        const tx = Math.floor(x + HALF + 0.5), tz = Math.floor(z + HALF + 0.5); if (tx < 0 || tz < 0 || tx >= SIZE || tz >= SIZE || !this.grows((tz * SIZE + tx) * 4, at[q + 3])) continue;
        const l = last && (x - cam.x) ** 2 + (z - cam.z) ** 2 > near2 ? 1 : 0, o = this.lods[l].a.array, p = n[l]++ * 4; o[p] = at[q]; o[p + 1] = at[q + 1]; o[p + 2] = at[q + 2]; o[p + 3] = at[q + 3];
      }
    }
    this.lods.forEach(({ g, a }, l) => { g.instanceCount = n[l]; a.clearUpdateRanges(); if (n[l]) { a.addUpdateRange(0, n[l] * 4); a.needsUpdate = true; } });
  }
}

/**
 * Plants scattered around the camera. Instances wrap toroidally in the vertex shader; `Cover` decides which of them are drawn.
 * `cover` sets density and `size` scale from the ground maps; `body` shapes the vertex `q` once `sc`, `dist` and `dry` are known.
 */
function scatter(covers: Cover[], shapes: THREE.BufferGeometry[], m: THREE.MeshStandardMaterial, tex: GroundTex, glsl: string, o: { R: number; count: number; seed: number; cover: string; size: string; decl?: string; /** Extra varyings, declared in both stages */ vary?: string; body?: string; color?: string; sway: number; fade: number; near?: number; /** Midsummer: nothing is green */ arid?: boolean; gone: [number, number]; /** Quick test on the ground maps, looser than `cover`, to skip bare spots */ grows: (ground: number, w: number) => boolean; uniforms?: Record<string, THREE.IUniform> }): THREE.Group {
  const r = rng(o.seed);
  const off = new Float32Array(o.count * 4); for (let i = 0; i < o.count; i++) off.set([r() * o.R * 2, r() * o.R * 2, r() * 6.28, r()], i * 4);
  const cover = new Cover(off, shapes, o.R, o.near ?? 0, o.gone, o.grows); covers.push(cover);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, windU, { tHeight: { value: tex.height }, tSplat: { value: tex.splat }, tAux: { value: tex.aux } }, o.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      ${EYE_GLSL} attribute vec4 iO; ${o.decl ?? ''} ${o.vary ?? ''} uniform sampler2D tSplat, tAux; uniform float uTime; uniform vec2 uWind, uLook; varying vec3 vCol; varying float vDry;\n${glsl}\n${NOISE_GLSL}\n${GROUND_TINT_GLSL}`)
      .replace('#include <beginnormal_vertex>', `
      vec2 cc = eyeAt().xz + uLook*${(o.R * 0.55).toFixed(1)}, w = cc + mod(iO.xy - cc, ${(o.R * 2).toFixed(1)}) - ${o.R.toFixed(1)};
      vec2 uvm = (w + ${HALF}.5)/${SIZE}.; vec4 sp = texture2D(tSplat, uvm), ax = texture2D(tAux, uvm); float dist = distance(w, eyeAt().xz), edge = distance(w, cc);
      float ca = cos(iO.z), sa = sin(iO.z); mat3 turn = mat3(ca,0.,-sa, 0.,1.,0., sa,0.,ca);
      vec3 gn = normalize(vec3(groundH(w-vec2(1,0))-groundH(w+vec2(1,0)), 2., groundH(w-vec2(0,1))-groundH(w+vec2(0,1)))); vec3 objectNormal = normalize(gn + turn*normal*.45);`)
      .replace('#include <begin_vertex>', `
      float dens = ${o.cover}, dry = ${o.arid ? '1.' : 'smoothstep(.2,.8, sp.b + iO.w*.3-.15)'}; vDry = dry;
      float vis = step(iO.w*.92+.02, dens) * (1.-smoothstep(${(o.R * o.fade).toFixed(1)}, ${o.R.toFixed(1)}, edge + fract(iO.w*13.7)*${(o.R * 0.2).toFixed(1)}));
      if (max(abs(w.x),abs(w.y)) > ${HALF - 2}.) vis = 0.;
      float sc = vis*(${o.size})*(1.-.72*${LAWN}); vec3 q = position*sc; vCol = groundTint(w);
      ${o.body ?? ''}
      q = turn*q; float gu = sin(uTime*1.9 + w.x*.35 + w.y*.22) + .5*sin(uTime*4.7 + w.x*1.3 + iO.w*6.); q.xz += uWind*gu*${o.sway.toFixed(3)}*q.y*q.y;
      vec3 transformed = vec3(w.x, groundH(w) - .02, w.y) + q; if (vis < .01) transformed = vec3(0.,-9999.,0.);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol; varying float vDry; uniform vec3 uGreen, uDryC;' + (o.vary ?? '')).replace('#include <map_fragment>', o.color ?? '#include <map_fragment>\ndiffuseColor.rgb *= vCol;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);').replace('#include <lights_fragment_end>', TRANSLUCENT);
  };
  m.customProgramCacheKey = () => 'scatter' + o.seed + (o.arid ? 'dry' : '');
  const out = new THREE.Group(); for (const g of cover.geometries) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; out.add(mesh); } return out;
}
const OPEN = '(1.-smoothstep(.25,.7,sp.g)) * (1.-smoothstep(.1,.4,sp.r)) * (1.-step(.2,ax.a))';

/** Fine blades at the camera's feet, scanned tufts out to where the ground scan takes over, and ferns on the forest floor. */
export async function makeGroundCover(t: Terrain, tex: GroundTex, count: number, glsl: string, aa: boolean): Promise<{ group: THREE.Group; update: Cover['update'] }> {
  const out = new THREE.Group(), covers: Cover[] = [], { splat, aux } = t, arid = !!t.survey && t.map.dryness > 0.7;
  const open = (o: number, w: number) => splat[o + 1] < 205 && splat[o] < 125 && aux[o + 3] < 90 && w * 0.92 - 0.18 <= aux[o + 2] / 255, woods = (o: number) => splat[o + 3] > 80;
  // Curved blades underfoot, straight ones past a few metres where the curve is under a pixel
  const clump = (S: number) => { const r = rng(5), blades = 10, pos: number[] = [], nor: number[] = [], bl: number[] = [], idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.28, q = Math.sqrt(r()) * 0.3, ox = Math.cos(a) * q, oz = Math.sin(a) * q, h = 0.5 + r() * 0.75, la = a + (r() - 0.5) * 2.4, lean = 0.1 + r() * r() * 0.6, w = 0.0022 + r() * 0.0026, sh = 0.7 + r() * 0.6, o = pos.length / 3, fa = la + 1.57 + (r() - 0.5);
    for (let k = 0; k <= S; k++) { const t = k / S, d = lean * h * t * t; for (const sd of [-1, 1]) { pos.push(ox + Math.cos(la) * d, h * t * (1 - 0.35 * lean * t), oz + Math.sin(la) * d); nor.push(Math.cos(la), 0.4, Math.sin(la)); bl.push(sh, t, Math.cos(fa) * sd * w * (1 - t ** 2.2 * 0.92), Math.sin(fa) * sd * w * (1 - t ** 2.2 * 0.92)); } }
    for (let k = 0; k < S; k++) { const v = o + k * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('blade', new THREE.Float32BufferAttribute(bl, 4)); return g; };
  const height = 'mix(.26,.46,dry)*(.6+.7*fract(iO.w*7.31))*(.7+.6*vn(w*.22))';
  out.add(scatter(covers, [clump(3), clump(1)], new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.72 }), tex, glsl, { arid, R: 18, count, seed: 5, cover: `ax.b*${OPEN}`, size: height, decl: 'attribute vec4 blade;', sway: 0.22, fade: 0.55, near: 7, gone: [16, 34], grows: open,
    // Blades never get thinner than about a pixel, or they would shimmer
    body: `q.xz = position.xz*mix(1., sc, .4) + blade.zw*max(1., dist*.32); float tip = blade.y, hue = fract(blade.x*17.3+iO.w*5.1);
      vCol *= mix(mix(vec3(.030,.036,.013), vec3(.125,.142,.052), tip)*mix(vec3(1.),vec3(1.35,1.02,.7),step(.8,hue)), mix(vec3(.082,.062,.030), vec3(.275,.218,.112), tip)*mix(vec3(1.),vec3(.82,.95,.8),step(.75,hue)), dry)*blade.x*(.85+.3*iO.w);`, color: 'diffuseColor.rgb = vCol;' }));
  // Tufts: three crossed cards each, one of four scans, green or dry to match the ground
  const tp: number[] = [], tn: number[] = [], tu: number[] = [], ti: number[] = []; for (let c = 0; c < 3; c++) { const a = c * Math.PI / 3, x = Math.cos(a) * 0.5, z = Math.sin(a) * 0.5, o = c * 4; for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { tp.push(x * s - z * (y * 0.16 - 0.08), y * 0.56, z * s + x * (y * 0.16 - 0.08)); tn.push(-z, 0.5, x); tu.push((s + 1) / 2, y); } ti.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const tg = new THREE.BufferGeometry(); tg.setIndex(ti); tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); tg.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2));
  const { tex: map, green, dry } = await tuftAtlas();
  out.add(scatter(covers, [tg], new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85, alphaTest: aa ? 0.36 : 0.4, alphaToCoverage: aa }), tex, glsl, { arid, R: 78, count: Math.round(count * 1.25), seed: 6, cover: `ax.b*${OPEN}`, size: `mix(.75,1.05,dry)*(.65+.7*fract(iO.w*7.31))*(.75+.5*vn(w*.22))`, sway: 0.16, fade: 0.6, gone: [110, 200], grows: open, uniforms: { uGreen: { value: green }, uDryC: { value: t.survey ? dry.clone().multiply(new THREE.Color(0.86, 0.8, 0.74)) : t.survey ? dry.clone().multiply(new THREE.Color(0.5, 0.5, 0.62)) : dry } },
    body: 'q.y *= mix(.85,1.15,fract(iO.w*3.3)); vCell = floor(vec2(fract(iO.w*41.)*2., fract(iO.w*23.)*2.)); vUp = uv.y;', vary: 'varying vec2 vCell; varying float vUp;',
    color: `vec2 tc = (vMapUv*vec2(.98,.98)+.01 + vCell)*vec2(.5,.25); if (vDry > .5) tc.y += .5; diffuseColor = textureGrad(map, tc, dFdx(vMapUv)*vec2(.49,.245), dFdy(vMapUv)*vec2(.49,.245)); ${KEEP_ALPHA('vMapUv', 'vec2(512.,256.)')} diffuseColor.rgb *= (vDry > .5 ? uDryC : uGreen)*vCol*(.5+.75*vUp);` }));
  const [fern, mask] = await Promise.all([new GLTFLoader().loadAsync('/assets/models/fern_02/fern_02.gltf'), fernMask()]); let n = 0;
  fern.scene.traverse((x) => { const f = x as THREE.Mesh; if (!f.isMesh) return; const fm = (f.material as THREE.MeshStandardMaterial).clone(); fm.alphaMap = mask; fm.alphaTest = 0.4; fm.alphaToCoverage = aa; fm.transparent = false; fm.side = THREE.DoubleSide; fm.normalMap = null; fm.color.set(0.62, 0.6, 0.45);
    out.add(scatter(covers, [f.geometry], fm, tex, glsl, { R: 34, count: Math.round(count / 240), seed: 20 + n++, cover: 'smoothstep(.45,.85,sp.a)*.8*(1.-smoothstep(.1,.4,sp.r))*(1.-step(.2,ax.a))', size: '1.1+1.3*fract(iO.w*7.31)', sway: 0.1, fade: 0.7, gone: [50, 90], grows: woods })); });
  return { group: out, update: (cam, view, t) => covers.forEach((c) => c.update(cam, view, t)) };
}
