import { EYE_GLSL, windU } from './eye';
import * as THREE from 'three';
import { clamp, fbm, hash2, lerp, rng, smooth, vnoise } from './noise';
import type { MapDef, P2 } from './maps';
import { REGION, regionHeight, surveyOf, type Survey } from './survey';
import { NOISE_GLSL } from './atmosphere';
import { kerb, openGround } from './maps-city';
import { CITY_GROUND, CITY_GROUND_PARS, deckHeight, layCity, level, type Lay } from './city-ground';
import { skylineDip } from './skyline';

export const SIZE = 2048, HALF = 1024, N = SIZE + 1;
const ROT = 0.31, CR = Math.cos(ROT), SR = Math.sin(ROT), FW = 250, FH = 190;

export interface FieldInfo { kind: number; edge: number; u: number; v: number; id: number }

/** Heightfield, ground cover maps and queries. Pure data; the mesh lives in TerrainMesh. */
export class Terrain {
  h = new Float32Array(N * N);
  /** r dirt track, g bare mud, b dry grass, a forest floor */
  splat = new Uint8Array(SIZE * SIZE * 4);
  /** r baked sun visibility, g furrows, b grass density, a paving */
  aux = new Uint8Array(SIZE * SIZE * 4);
  roads: { pts: P2[]; width: number; paved: boolean; hs: number[] }[] = [];
  scorch: THREE.Vector4[] = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 0, 0));
  private scorchI = 0; /** Streets and paving, in a city */ lay: Lay | null = null;

  /** The real place this map is, if it is one */ survey: Survey | undefined;
  constructor(public map: MapDef) { this.survey = map.survey ? surveyOf(map.id) : undefined; if (map.survey && !this.survey) throw new Error('Load the survey before the map'); this.build(); }

  base(x: number, z: number): number {
    const s = this.map.seed, r = Math.hypot(x, z);
    if (this.survey) return regionHeight(this.survey, x, z);
    let y = fbm(x / 620 + 7, z / 620, 3, s) * this.map.hills + fbm(x / 130, z / 130 + 3, 2, s + 9) * this.map.hills * 0.11;
    y += smooth(900, 3200, r) * this.map.rim * (0.75 + 0.9 * vnoise(x / 700, z / 700, s + 20)) + smooth(700, 1300, r) * fbm(x / 340, z / 340, 3, s + 30) * this.map.hills * 0.6;
    if (this.map.city) y *= 1 - level(x, z);
    return y * skylineDip(this.map, x, z);
  }
  /** Farm field lookup: rotated staggered grid with warped borders. */
  field(x: number, z: number): FieldInfo {
    const wx = x + fbm(x / 260, z / 260, 2, 5) * 24, wz = z + fbm(x / 260 + 9, z / 260, 2, 6) * 24;
    const a = wx * CR + wz * SR, b = -wx * SR + wz * CR;
    const j = Math.floor(b / FH), a2 = a + (hash2(j, 3, this.map.seed) * FW), i = Math.floor(a2 / FW);
    const fa = a2 - i * FW, fb = b - j * FH, id = hash2(i, j, this.map.seed + 77);
    return { kind: Math.floor(id * 5), edge: Math.min(fa, FW - fa, fb, FH - fb), u: a, v: b, id };
  }
  forestAt(x: number, z: number): number {
    const m = this.map, r = Math.hypot(x, z); if (m.city) return 0;
    const n = vnoise(x / 210, z / 210, m.seed + 50) * 0.7 + vnoise(x / 70, z / 70, m.seed + 51) * 0.3;
    const want = m.forest * 0.75 + smooth(450, 1300, r) * 0.32;
    return smooth(1 - want + 0.02, 1 - want + 0.1, n);
  }

  private static catmull(p: P2[], step: number): P2[] {
    const out: P2[] = [];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
      const n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const f = (q: 0 | 1) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3);
        out.push([f(0), f(1)]);
      }
    }
    out.push(p[p.length - 1]);
    return out;
  }

  private stamp(x: number, z: number, r: number, f: (i: number, d: number, dx: number, dz: number) => void, n = N) {
    const x0 = Math.max(0, Math.floor(x - r + HALF)), x1 = Math.min(n - 1, Math.ceil(x + r + HALF));
    const z0 = Math.max(0, Math.floor(z - r + HALF)), z1 = Math.min(n - 1, Math.ceil(z + r + HALF));
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const dx = i - HALF - x, dz = j - HALF - z, d = Math.hypot(dx, dz);
      if (d <= r) f(j * n + i, d, dx, dz);
    }
  }

  private build() {
    const { h, splat, aux, map } = this, S = SIZE;
    if (this.survey) {
      const c = this.survey.cover, V = this.survey.h;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const y = V[j * N + i]; h[j * N + i] = y + (y > 0.6 ? (vnoise(i / 2.3, j / 2.3, 3) - 0.5) * 0.12 : 0); }
      for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) { const q = (j >> 1) * (SIZE / 2) + (i >> 1), o = (j * SIZE + i) * 4; splat[o] = c[4][q] * 17; splat[o + 1] = c[0][q] * 17; splat[o + 2] = c[1][q] * 17; splat[o + 3] = c[2][q] * 17; aux[o] = 255; aux[o + 1] = 0; aux[o + 2] = c[3][q] * 17; aux[o + 3] = 0; }
    } else {
    // Broad shape on an 8 m grid, bilinearly refined, plus metre-scale roughness
    const C = SIZE / 8 + 1, co = new Float32Array(C * C);
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) co[j * C + i] = this.base(i * 8 - HALF, j * 8 - HALF);
    const cr = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const at = (i: number, j: number) => co[clamp(j, 0, C - 1) * C + clamp(i, 0, C - 1)];
    const row = new Float32Array(4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const ci = Math.min(C - 2, i >> 3), cj = Math.min(C - 2, j >> 3), fx = i / 8 - ci, fz = j / 8 - cj;
      for (let k = 0; k < 4; k++) row[k] = cr(at(ci - 1, cj + k - 1), at(ci, cj + k - 1), at(ci + 1, cj + k - 1), at(ci + 2, cj + k - 1), fx);
      h[j * N + i] = cr(row[0], row[1], row[2], row[3], fz) + (vnoise(i / 5, j / 5, 3) - 0.5) * 0.22 + (vnoise(i / 1.7, j / 1.7, 4) - 0.5) * 0.07;
    }
    // Ground cover from the field mosaic, evaluated on a 2 m grid
    for (let j = 0; j < SIZE; j += 2) for (let i = 0; i < SIZE; i += 2) {
      const x = i - HALF, z = j - HALF, f = this.field(x, z), forest = this.forestAt(x, z);
      const inF = smooth(3, 7, f.edge) * (1 - smooth(0.05, 0.4, forest));
      const patch = vnoise(x / 26, z / 26, 8);
      let dry = map.dryness * (0.25 + 0.8 * patch), mud = smooth(0.82, 0.97, vnoise(x / 11, z / 11, 12)) * 0.36, fur = 0, dens = 0.75 + 0.25 * patch;
      if (f.kind === 0) { mud = lerp(mud, 0.96, inF); fur = inF; dens *= 1 - inF * 0.97; }
      else if (f.kind === 1) { dry = lerp(dry, 0.98, inF); fur = inF * 0.35; dens *= 1 - inF * 0.35; }
      else if (f.kind === 2) { dry = lerp(dry, 0.7, inF); mud = lerp(mud, 0.22, inF); }
      else if (f.kind === 3) { dry = lerp(dry, 0.06, inF); }
      const k = [dry, mud, forest];
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
        const o = ((j + b) * SIZE + i + a) * 4;
        splat[o] = 0; splat[o + 1] = k[1] * 255; splat[o + 2] = k[0] * 255; splat[o + 3] = k[2] * 255;
        aux[o] = 255; aux[o + 1] = fur * 255; aux[o + 2] = clamp(dens * (1 - forest * 0.75), 0, 1) * 255; aux[o + 3] = 0;
      }
    }
    } // end of the invented country
    // Level pads for buildings and yards
    const pads = [...map.flats.map((f) => ({ ...f, gravel: !!f.gravel })), ...(this.survey ? [] : map.buildings).filter((b) => b.kind !== 'tower').map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w ?? 11, b.d ?? 9) * 0.62 + 3, gravel: false }))];
    for (const p of pads) {
      const y = this.height(p.x, p.z), R = p.r * 1.6 + 6;
      this.stamp(p.x, p.z, R, (i, d) => { h[i] = lerp(h[i], y, 1 - smooth(p.r, R, d)); });
      this.stamp(p.x, p.z, R, (i, d, dx, dz) => {
        const n = vnoise((dx + p.x) / 7, (dz + p.z) / 7, 31), k = 1 - smooth(p.r * 0.85, p.r * 1.1 + 2, d + (n - 0.5) * p.r * 0.35), o = i * 4;
        splat[o + 3] *= 1 - k;
        if (p.gravel) { splat[o] = Math.max(splat[o], k * (110 + 90 * n)); splat[o + 1] = Math.max(splat[o + 1], k * 170 * n); aux[o + 2] *= 1 - k * 0.95; aux[o + 1] *= 1 - k; }
        else { splat[o + 1] = Math.max(splat[o + 1], k * 210 * n); aux[o + 2] *= 1 - k * 0.6; aux[o + 1] *= 1 - k; }
      }, S);
    }
    // Roads: smoothed profile, slight camber, ruts on dirt
    for (const r of map.roads) {
      const pts = Terrain.catmull(r.pts, 2);
      let hs = pts.map((p) => this.height(p[0], p[1]));
      for (let k = 0; k < 30; k++) hs = hs.map((v, i) => (hs[Math.max(0, i - 1)] + v * 2 + hs[Math.min(hs.length - 1, i + 1)]) / 4);
      this.roads.push({ pts, width: r.width, paved: r.paved, hs }); if (r.laid) continue;
      const W = r.width / 2, R = W + (this.survey ? 4 : 7), best = new Map<number, [number, number]>();
      pts.forEach((p, k) => this.stamp(p[0], p[1], R, (i, d) => { const b = best.get(i); if (!b || d < b[0]) best.set(i, [d, hs[k]]); }));
      for (const [i, [d, y]] of best) {
        const rut = r.paved ? 0 : -0.1 * Math.exp(-(((d - W * 0.48) / 0.42) ** 2));
        h[i] = lerp(h[i], y + 0.1 + rut, 1 - smooth(W + 0.3, R, d));
      }
      pts.forEach((p) => this.stamp(p[0], p[1], W + 3, (i, d) => {
        const n = vnoise((i % S) / 3, Math.floor(i / S) / 3, 41), e = d + (n - 0.5) * (r.paved ? 0.7 : 2.2), k = 1 - smooth(W - 0.5, W + (r.paved ? 0.3 : 1.2), e), o = i * 4;
        if (r.paved) { aux[o + 3] = Math.max(aux[o + 3], k * 255); splat[o + 1] = Math.max(splat[o + 1], (1 - smooth(W, W + 2.4, e)) * 215); }
        else splat[o] = Math.max(splat[o], k * 255);
        splat[o + 3] *= 1 - k; aux[o + 2] *= 1 - (1 - smooth(W - 0.3, W + 1.8, e)) * 0.98; aux[o + 1] *= 1 - k;
      }, S));
    }
    if (map.city) { this.lay = layCity(h, splat, aux); for (const r of this.roads) r.hs = r.pts.map((p) => this.height(p[0], p[1])); }
    if (map.lawn) this.stamp(map.lawn.x, map.lawn.z, map.lawn.r, (i, d) => { const k = 1 - smooth(map.lawn!.r - 5, map.lawn!.r, d), o = i * 4; if (k < 0.5) return; aux[o + 1] *= 1 - k; if (aux[o + 3] < 38) { aux[o + 2] = 255; aux[o + 3] = 38; /* marks a lawn, see LAWN */ splat[o] *= 1 - k * 0.9; splat[o + 1] *= 1 - k * 0.9; } splat[o + 2] *= 1 - k; }, S);
    // Shell craters with raised rims
    const rand = rng(map.seed + 5);
    for (const c of map.craters) for (let k = 0; k < c.n; k++) {
      const a = rand() * 6.283, q = Math.sqrt(rand()) * c.r, x = c.x + Math.cos(a) * q, z = c.z + Math.sin(a) * q;
      if (map.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 13) || this.roadDist(x, z) < 6 || (map.city && !openGround(map, x, z))) continue;
      this.crater(x, z, 1.4 + rand() ** 2 * 3.6);
    }
    for (const t of map.trenches) {
      const pts = Terrain.catmull(t.pts, 0.5), best = new Map<number, number>();
      pts.forEach((p) => this.stamp(p[0], p[1], 5, (i, d) => { const b = best.get(i); if (b === undefined || d < b) best.set(i, d); }));
      for (const [i, d] of best) h[i] += d < 1.7 ? -1.75 * (1 - smooth(0.75, 1.7, d)) + 0.25 * smooth(0.9, 1.7, d) : 0.5 * Math.exp(-(((d - 2.2) / 0.9) ** 2));
      pts.forEach((p) => this.stamp(p[0], p[1], 5, (i, d) => { const k = 1 - smooth(2.6, 4.8, d + vnoise((i % S) / 2, i / S / 2, 5) * 1.4), o = i * 4; splat[o + 1] = Math.max(splat[o + 1], k * 255); aux[o + 2] *= 1 - k; splat[o + 3] *= 1 - k; }, S));
    }
  }

  crater(x: number, z: number, r: number) {
    this.stamp(x, z, r * 2.2, (i, d) => { const t = d / r; this.h[i] += t < 1 ? -r * 0.36 * (1 - t * t) + r * 0.09 * t : r * 0.09 * Math.exp(-((t - 1) * 2.6)); });
    this.stamp(x, z, r * 2.6, (i, d) => { const k = 1 - smooth(0.9, 2.5, d / r + vnoise((i % SIZE) / 1.5, i / SIZE / 1.5, 9) * 0.8), o = i * 4; this.splat[o + 1] = Math.max(this.splat[o + 1], k * 255); this.aux[o + 2] *= 1 - k; this.aux[o + 1] *= 1 - k; }, SIZE);
  }
  addScorch(x: number, z: number, r: number) { this.scorch[this.scorchI++ % this.scorch.length].set(x, z, r, hash2(x * 10, z * 10) * 6.28); }

  /** Ground under a bridge as well as beside it */
  bed(x: number, z: number): number { const l = this.lay; this.lay = null; const y = this.height(x, z); this.lay = l; return y; }
  height(x: number, z: number): number {
    const fx = x + HALF, fz = z + HALF;
    if (this.lay) { const d = deckHeight(x, z); if (d !== null) return d; }
    if (fx < 0 || fz < 0 || fx >= SIZE || fz >= SIZE) return this.base(x, z);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i, h = this.h;
    return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + N] * (1 - u) + h[o + N + 1] * u) * v;
  }
  normal(x: number, z: number, e = 1): [number, number, number] {
    const nx = this.height(x - e, z) - this.height(x + e, z), nz = this.height(x, z - e) - this.height(x, z + e), l = Math.hypot(nx, 2 * e, nz);
    return [nx / l, 2 * e / l, nz / l];
  }
  roadDist(x: number, z: number): number {
    let b = this.lay ? kerb(x, z).d : 1e9;
    for (const [n, r] of this.roads.entries()) if (!this.map.roads[n].laid) for (let i = 0; i < r.pts.length; i += 2) { const d = Math.hypot(r.pts[i][0] - x, r.pts[i][1] - z) - r.width / 2; if (d < b) b = d; }
    return b;
  }
  /** True when nothing but terrain blocks the line between two points. */
  clear(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(2, Math.ceil(L / 6));
    for (let i = 1; i < n; i++) { const t = i / n; if (lerp(a[1], b[1], t) < this.height(lerp(a[0], b[0], t), lerp(a[2], b[2], t))) return false; }
    return true;
  }
}

const LAYERS = ['leafy_grass', 'withered_grass', 'brown_mud_leaves_01', 'muddy_tracks', 'brown_mud_03', 'asphalt_02', 'gravel_road'];

// Scans arrive with very different exposure. Each layer is rebalanced to a measured-looking linear albedo so they sit together.
const ALBEDO: [number, number, number][] = [[0.074, 0.083, 0.033], [0.146, 0.126, 0.080], [0.092, 0.074, 0.044], [0.135, 0.106, 0.072], [0.078, 0.057, 0.039], [0.075, 0.074, 0.072], [0.170, 0.152, 0.125]];

const loadImage = (url: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not load ' + url)); i.src = url; });

async function layerArrays(albedoRes: number, aniso: number) {
  const mk = (res: number, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(res * res * 4 * LAYERS.length), res, res, LAYERS.length);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true;
    return t;
  };
  const albedo = mk(albedoRes, true), detail = mk(1024, false);
  const gain = LAYERS.map(() => new THREE.Vector3(1, 1, 1));
  const px = (img: HTMLImageElement, res: number) => {
    const c = document.createElement('canvas'); c.width = c.height = res;
    const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, res, res); return g.getImageData(0, 0, res, res).data;
  };
  await Promise.all(LAYERS.map(async (id, l) => {
    const [d, n, a] = await Promise.all(['diff', 'nor', 'arm'].map((k) => loadImage(`/assets/tex/${id}_${k}.jpg`)));
    const ap0 = px(d, albedoRes), sum = [0, 0, 0]; (albedo.image.data as Uint8Array).set(ap0, l * albedoRes * albedoRes * 4);
    let cnt = 0; for (let i = 0; i < ap0.length; i += 4 * 97) { for (let c = 0; c < 3; c++) sum[c] += (ap0[i + c] / 255) ** 2.2; cnt++; }
    gain[l].set(ALBEDO[l][0] * cnt / sum[0], ALBEDO[l][1] * cnt / sum[1], ALBEDO[l][2] * cnt / sum[2]);
    // Leaf litter is two-coloured: matching each channel to the target average turns the brown between the green pink, so only brightness is matched
    if (l === 2) { const lum = (v: ArrayLike<number>) => v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11; gain[l].setScalar(lum(ALBEDO[l]) * cnt / lum(sum)); }
    // Pack normal.xy, roughness, occlusion into one texture
    const np = px(n, 1024), ap = px(a, 1024), o = l * 1024 * 1024 * 4, dst = detail.image.data as Uint8Array;
    for (let i = 0; i < np.length; i += 4) { dst[o + i] = np[i]; dst[o + i + 1] = np[i + 1]; dst[o + i + 2] = ap[i + 1]; dst[o + i + 3] = ap[i]; }
  }));
  return { albedo, detail, gain };
}

/** Shader test for mown ground: a paving value too faint to show as paving */
export const LAWN = '(step(.13,ax.a)*step(ax.a,.17))';
/** Broad colour drift across the land, shared with the grass so plants match the ground they stand on. */
export const GROUND_TINT_GLSL = /* glsl */`
vec3 groundTint(vec2 p){ return mix(vec3(.74,.84,.68), vec3(1.24,1.12,.96), vn(p*.013)*.6+vn(p*.0031)*.4)*(.82+.36*vn(p*.09)); }`;

export interface GroundUniforms { [k: string]: THREE.IUniform }

/** Shared GLSL for reading terrain height in vertex shaders. */
export const HEIGHT_GLSL = /* glsl */`
uniform highp sampler2D tHeight;
float hTex(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), ivec2(${SIZE})), 0).r; }
float groundH(vec2 xz){ vec2 g = xz + ${HALF}.0; ivec2 i = ivec2(floor(g)); vec2 f = fract(g);
  return mix(mix(hTex(i), hTex(i+ivec2(1,0)), f.x), mix(hTex(i+ivec2(0,1)), hTex(i+ivec2(1,1)), f.x), f.y); }`;

interface Chunk { x: number; z: number; lods: (THREE.BufferGeometry | null)[]; mesh: THREE.Mesh; y: number }

export class TerrainMesh {
  group = new THREE.Group();
  heightTex: THREE.DataTexture; splatTex: THREE.DataTexture; auxTex: THREE.DataTexture;
  uniforms!: GroundUniforms; /** Extra maps of a city's ground; city.ts fills in the light map */ cityU: GroundUniforms | null = null;
  private chunks: Chunk[] = [];
  private index = new Map<number, THREE.BufferAttribute>();
  private mat!: THREE.MeshStandardMaterial;
  static CH = 128; static STEPS = [1, 4, 16];

  constructor(public t: Terrain) {
    this.heightTex = new THREE.DataTexture(t.h, N, N, THREE.RedFormat, THREE.FloatType); this.heightTex.needsUpdate = true;
    const mk = (d: Uint8Array) => { const x = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat); x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; x.generateMipmaps = true; x.anisotropy = 8; x.needsUpdate = true; return x; };
    this.splatTex = mk(t.splat); this.auxTex = mk(t.aux);
    if (t.lay) { const flat = (d: Uint8Array) => { const x = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat); x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true; return x; }; this.cityU = { tLay: { value: flat(t.lay.lay) }, tCov: { value: flat(t.lay.cov) }, tCity: { value: null }, uLamp: { value: new THREE.Color(0, 0, 0) } }; }
  }

  async init(albedoRes: number, shadowFar: number) {
    const { albedo, detail, gain } = await layerArrays(albedoRes, 8);
    this.uniforms = { tAlb: { value: albedo }, tDet: { value: detail }, uGain: { value: gain }, tSplat: { value: this.splatTex }, tAux: { value: this.auxTex }, uScorch: { value: this.t.scorch }, uShadowFar: { value: shadowFar }, uReal: { value: this.t.survey ? 1 : 0 }, tPhoto: { value: this.t.survey?.photo ?? null }, tWide: { value: this.t.survey?.wide ?? null } };
    const m = this.mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    m.onBeforeCompile = (s) => {
      const city = this.cityU; Object.assign(s.uniforms, this.uniforms, { uEye: windU.uEye }, city);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix * vec4(position,1.)).xyz; vWN = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
${EYE_GLSL}
        varying vec3 vW; varying vec3 vWN;
        uniform highp sampler2DArray tAlb, tDet; uniform sampler2D tSplat, tAux; uniform vec4 uScorch[24]; uniform float uShadowFar; uniform vec3 uGain[7]; uniform float uReal; uniform sampler2D tPhoto, tWide;
        float gRough; float gAO; vec3 gN; float gBaked;
        ${NOISE_GLSL}
        ${GROUND_TINT_GLSL}
        ${city ? CITY_GROUND_PARS : ''}
        // Two rotated, differently scaled reads blended by noise hide the tiling.
        void layer(float id, float w, float scale, float blend, inout vec3 c, inout vec4 d, inout float tw, vec2 dx, vec2 dy){
          if (w < .012) return;
          vec2 p = vW.xz/scale; vec2 q = mat2(.8,.6,-.6,.8)*vW.xz/(scale*2.37)+.37;
          mat2 R = mat2(.8,.6,-.6,.8);
          vec3 ca = vec3(0.); vec4 da = vec4(0.);
          if (blend < .99) { ca += textureGrad(tAlb, vec3(p,id), dx/scale, dy/scale).rgb*(1.-blend); da += textureGrad(tDet, vec3(p,id), dx/scale, dy/scale)*(1.-blend); }
          if (blend > .01) { vec2 gx = R*dx/(scale*2.37), gy = R*dy/(scale*2.37); vec4 e2 = textureGrad(tDet, vec3(q,id), gx, gy); e2.xy = transpose(R)*(e2.xy-.5)+.5; ca += textureGrad(tAlb, vec3(q,id), gx, gy).rgb*blend; da += e2*blend; }
          if (id > 1.5 && id < 2.5) ca = mix(dot(ca, vec3(.3,.59,.11))*vec3(1.16,1.,.7), ca, .38); // the litter scan is far redder than a pine floor
          // height-ish blend: brighter/occluded texels win at borders
          float ww = w * (.35 + da.w); c += ca*uGain[int(id)]*ww; d += da*ww; tw += ww;
        }`)
        .replace('#include <map_fragment>', `
        vec2 uvm = (vW.xz + ${HALF}.5)/${SIZE}.;
        bool inside = all(greaterThan(uvm, vec2(.001))) && all(lessThan(uvm, vec2(.999)));
        vec4 sp = inside ? texture2D(tSplat, uvm) : vec4(0.,.05,.5,0.); vec4 ax = inside ? texture2D(tAux, uvm) : vec4(1.,0.,1.,0.);
        float dist = length(vW - eyeAt());
        float n1 = vn(vW.xz*.09), n3 = vn(vW.xz*.55), fine = 1.-smoothstep(12.,70.,dist);
        if (!inside) { sp.b = smoothstep(.35,.65,vn(floor(mat2(.952,.305,-.305,.952)*vW.xz/vec2(250.,190.))*7.3)*.8+.2*vn(vW.xz*.006)); sp.a = smoothstep(.5,.62,vn(vW.xz*.004)); }
        vec2 dx = dFdx(vW.xz), dy = dFdy(vW.xz);
        float bl = smoothstep(.4,.6,n1*.65+n3*.35);
        float slope = 1. - normalize(vWN).y;
        float wPave = ax.a * (1. - .75*smoothstep(.62,.8,n1*.6+n3*.4)*(1.-smoothstep(.9,1.,ax.a)*.55));
        float rest = 1. - smoothstep(.25,.75,wPave);
        float wTrack = smoothstep(.2,.7, sp.r + (n3-.5)*.3)*rest; rest *= 1.-wTrack;
        float wYard = smoothstep(.98,.86,sp.r); float wMud = smoothstep(.25,.75, sp.g + (n3-.5)*.5 + slope*1.6)*rest; rest *= 1.-wMud;
        float wFor = smoothstep(.2,.8, sp.a + (n1-.5)*.4)*rest; rest *= 1.-wFor;
        float wDry = smoothstep(.2,.8, sp.b + (n3-.5)*.35 + (n1-.5)*.4)*rest;
        float wGrass = rest - wDry;
        vec3 col = vec3(0.); vec4 det = vec4(0.); float tw = 0.;
        layer(0., wGrass, 2.6, bl, col, det, tw, dx, dy);
        layer(1., wDry, 2.4, bl, col, det, tw, dx, dy);
        layer(2., wFor, 3., bl, col, det, tw, dx, dy);
        layer(3., wTrack*mix(1.-.5*n1, .12*n1, wYard), 3.4, bl*.6, col, det, tw, dx, dy);
        layer(6., wTrack*mix(.5*n1, 1., wYard), 2.6, bl, col, det, tw, dx, dy);
        layer(4., wMud, 2.8, bl, col, det, tw, dx, dy);
        layer(5., smoothstep(.25,.75,wPave), 4., bl*.5, col, det, tw, dx, dy);
        col /= max(tw,1e-3); det /= max(tw,1e-3);
        // Macro tint so large areas do not read as one colour
        col *= mix(groundTint(vW.xz), vec3(.82+.36*n1), .55*smoothstep(.2,.8,wPave));
        // Past the drawn grass, clumps and hollows in the sward are read from the scans at larger scales, so fields keep texture from the air
        { float a = texture2D(tDet, vec3(vW.xz/19., 0.)).w, b = texture2D(tDet, vec3((mat2(.8,.6,-.6,.8)*vW.xz)/83., 1.)).w, cov = (wGrass+wDry+wFor*.7); col *= mix(1., .52+.62*a, cov*(1.-fine)*.8)*mix(1., .66+.45*b, cov*(1.-fine)*.7); }
        // A real place: colour comes from the air photo, and the scans only add the grain a photo from a plane cannot hold
        if (uReal > .5) { vec2 j2 = vec2(vn(vW.xz*1.9)-.5, vn(vW.xz*1.9+31.)-.5)*1.3*fine; vec3 ph = texture2D(tPhoto, (vW.xz+j2+${HALF}.)/${SIZE}.).rgb;
          float want = wGrass*.075+wDry*.135+wFor*.078+wTrack*.115+wMud*.057+smoothstep(.25,.75,wPave)*.075, grain = clamp(dot(col, vec3(.3,.59,.11))/max(want,.03), .4, 1.9);
          ph *= vec3(.43,.42,.34); /* reflectance, stored doubled */ ph = mix(ph, vec3(.062,.088,.026)*(.8+.4*n3), .8*${LAWN}); vec3 seal = col; col = ph*mix(grain, 1., .45*smoothstep(150.,900.,dist)); col = mix(col, seal, smoothstep(.25,.75,wPave)); /* sealed roads are too narrow for the satellite */
        }
        // Ploughed furrows
        float fr = 0.; vec2 fd = vec2(${(-SR).toFixed(5)}, ${CR.toFixed(5)});
        { float ph = dot(vW.xz, fd)*6.2832/.75 + (n1-.5)*1.2; float fade = ax.g*(1.-smoothstep(25.,110.,dist)); fr = cos(ph)*fade; col *= 1. - .22*ax.g*(1.-smoothstep(200.,500.,dist)*.4) * (.5-.5*sin(ph)*fade); }
        // Tractor lines and swathes that stay visible from altitude
        { float ln = abs(fract(dot(vW.xz, fd)/21.)-.5)*21.; col *= 1. - .16*ax.g*(1.-smoothstep(.25,.7,abs(ln-.9))); col *= 1.+.07*ax.g*(step(.5,fract(dot(vW.xz,fd)/42.))-.5); }
        for (int i=0;i<24;i++){ vec4 s = uScorch[i]; if (s.z<=0.) continue; vec2 e = vW.xz-s.xy; float r = length(e)/s.z; if (r>1.6) continue;
          float an = atan(e.y,e.x); float k = 1.-smoothstep(.25,1.+.5*vn(vec2(an*5.+s.w, r*2.)), r); col = mix(col, vec3(.018,.015,.012), k*.9); det.z = mix(det.z,1.,k); }
        ${city ? CITY_GROUND : ''}
        gBaked = ax.r; gRough = det.z; gAO = det.w * (1.-.25*sp.a)${city ? '*cityOpen' : ''}; 
        float ns = 1.15*(1.-smoothstep(60.,260.,dist)*.75)*(1.-.55*wTrack);
        vec2 tn = (det.xy*2.-1.)*ns; vec3 WN = normalize(vWN);
        gN = normalize(WN + vec3(tn.x,0.,-tn.y) + vec3(fd.x,0.,fd.y)*fr*.5);
        diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(gRough, 1., .55*(1.-smoothstep(.25,.75,wPave))), .4, 1.);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix*vec4(gN,0.)).xyz);')
        .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO*.5; ${city ? 'reflectedLight.indirectDiffuse += diffuseColor.rgb*uLamp*gGlow;' : ''}
        { float far = smoothstep(uShadowFar*.62, uShadowFar*.85, dist); float bk = mix(1., gBaked, far); reflectedLight.directDiffuse *= bk; reflectedLight.directSpecular *= bk; }`);
    };
    const CH = TerrainMesh.CH;
    for (let z = -HALF; z < HALF; z += CH) for (let x = -HALF; x < HALF; x += CH) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.renderOrder = 5; // after everything that hides it
      const c: Chunk = { x, z, lods: [null, null, null], mesh, y: this.t.height(x + CH / 2, z + CH / 2) };
      c.lods[1] = this.geom(x, z, 1); c.lods[2] = this.geom(x, z, 2); mesh.geometry = c.lods[2]!;
      this.chunks.push(c); this.group.add(mesh);
    }
    this.group.add(this.t.survey ? this.country(this.t.survey) : this.outer(m));
  }

  /** The real country on the horizon, wearing the wide photo. Land all the way round the square: a ring that starts exactly on its edge, at the same heights. */
  private country(s: Survey) {
    const line: number[] = [], p: number[] = [], uv: number[] = [], ix: number[] = []; for (let k = 0; k < 130; k++) line.push(-REGION + (REGION - HALF) * k / 130); for (let k = 0; k <= 128; k++) line.push(-HALF + k * 16); for (let k = 1; k <= 130; k++) line.push(HALF + (REGION - HALF) * k / 130);
    const n = line.length, edge = (v: number) => clamp(v, -HALF, HALF - 0.01);
    for (const z of line) for (const x of line) { const m = Math.max(Math.abs(x), Math.abs(z)); p.push(x, m > HALF ? regionHeight(s, x, z) : this.t.height(edge(x), edge(z)), z); uv.push((x / REGION + 1) / 2, (z / REGION + 1) / 2); }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { if (line[i] >= -HALF && line[i + 1] <= HALF && line[j] >= -HALF && line[j + 1] <= HALF) continue; const o = j * n + i; ix.push(o, o + n, o + 1, o + 1, o + n, o + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: s.wide, roughness: 1, color: new THREE.Color(0.43, 0.42, 0.34) })); mesh.renderOrder = 5; return mesh;
  }

  /** Rolling terrain beyond the playable square, sunk where the detailed chunks cover it. */
  private outer(m: THREE.Material) {
    const R = 7000, n = 200, p: number[] = [], no: number[] = [], ix: number[] = [], t = this.t;
    const w = (k: number) => { const s = k / n * 2 - 1; return Math.sign(s) * (Math.abs(s) ** 1.7) * R; };
    const f = (x: number, z: number) => t.base(x, z) - 9 * smooth(1024, 960, Math.max(Math.abs(x), Math.abs(z)));
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = w(i), z = w(j); p.push(x, f(x, z), z);
      const e = 20, a = t.base(x - e, z) - t.base(x + e, z), b = t.base(x, z - e) - t.base(x, z + e), l = Math.hypot(a, 2 * e, b); no.push(a / l, 2 * e / l, b / l);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = j * (n + 1) + i; if (Math.max(Math.abs(w(i)), Math.abs(w(i + 1)), Math.abs(w(j)), Math.abs(w(j + 1))) < 930) continue; ix.push(o, o + n + 1, o + 1, o + 1, o + n + 1, o + n + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(no, 3)); g.setIndex(ix);
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = false; mesh.renderOrder = 5; return mesh;
  }

  private geom(x0: number, z0: number, lod: number): THREE.BufferGeometry {
    const st = TerrainMesh.STEPS[lod], n = TerrainMesh.CH / st, w = n + 3; // +skirt ring
    const pos = new Float32Array(w * w * 3), nor = new Int8Array(w * w * 4), h = this.t.h;
    let k = 0, lo = 1e9, hi = -1e9;
    const H = (i: number, j: number) => h[clamp(j, 0, SIZE) * N + clamp(i, 0, SIZE)];
    for (let j = -1; j <= n + 1; j++) for (let i = -1; i <= n + 1; i++, k++) {
      const skirt = i < 0 || j < 0 || i > n || j > n, ci = clamp(i, 0, n) * st, cj = clamp(j, 0, n) * st;
      const gi = ci + x0 + HALF, gj = cj + z0 + HALF, y = H(gi, gj);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
      pos[k * 3] = x0 + ci; pos[k * 3 + 1] = skirt ? y - st * 0.6 - 0.4 : y; pos[k * 3 + 2] = z0 + cj;
      const a = H(gi - st, gj) - H(gi + st, gj), b = H(gi, gj - st) - H(gi, gj + st), l = 127 / Math.hypot(a, 2 * st, b);
      nor[k * 4] = a * l; nor[k * 4 + 1] = 2 * st * l; nor[k * 4 + 2] = b * l;
    }
    let idx = this.index.get(w);
    if (!idx) {
      const a = new Uint16Array((w - 1) * (w - 1) * 6); let q = 0;
      for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) { const o = j * w + i; a[q++] = o; a[q++] = o + w; a[q++] = o + 1; a[q++] = o + 1; a[q++] = o + w; a[q++] = o + w + 1; }
      this.index.set(w, idx = new THREE.BufferAttribute(a, 1));
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    const c = TerrainMesh.CH / 2; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + c, (lo + hi) / 2, z0 + c), Math.hypot(c, c, (hi - lo) / 2 + 2));
    return g;
  }

  dispose() { for (const t of [this.heightTex, this.splatTex, this.auxTex, this.uniforms?.tAlb.value, this.uniforms?.tDet.value, this.cityU?.tLay.value, this.cityU?.tCov.value] as (THREE.Texture | undefined)[]) t?.dispose(); for (const c of this.chunks) c.lods.forEach((g) => g?.dispose()); }

  update(cam: THREE.Vector3, budget = 1) {
    const CH = TerrainMesh.CH, want: { d: number; c: Chunk }[] = [];
    for (const c of this.chunks) {
      const dx = Math.max(c.x - cam.x, 0, cam.x - c.x - CH), dz = Math.max(c.z - cam.z, 0, cam.z - c.z - CH), d = Math.hypot(dx, dz, Math.max(0, cam.y - c.y - 20) * 0.7);
      let l = d < 130 ? 0 : d < 520 ? 1 : 2;
      if (l === 0 && !c.lods[0]) { want.push({ d, c }); l = 1; }
      if (d > 420 && c.lods[0]) { c.lods[0].dispose(); c.lods[0] = null; }
      if (c.mesh.geometry !== c.lods[l]) c.mesh.geometry = c.lods[l]!;
    }
    want.sort((a, b) => a.d - b.d).slice(0, budget).forEach(({ c }) => { c.lods[0] = c.mesh.geometry = this.geom(c.x, c.z, 0); });
  }
}
