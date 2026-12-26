import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Textures in a quarter of the memory. A photo unpacks to four bytes a pixel, on the graphics card and again in ordinary memory.
 * Here the card itself packs each picture into BC7 (16 bytes per 4x4 block) while a map loads, and the unpacked copies are let go.
 * Every block is written in mode 6: one line through colour space, 16 steps along it, all four channels.
 */
const VERT = 'in vec3 position; void main(){ gl_Position = vec4(position.xy, 0., 1.); }';
const FRAG = (array: boolean) => `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
  uniform ${array ? 'sampler2DArray' : 'sampler2D'} tSrc; uniform int lod, layer; uniform bool srgb; uniform vec2 from; layout(location = 0) out highp uvec4 blocks;
  const float W[16] = float[16](0.,4.,9.,13.,17.,21.,26.,30.,34.,38.,43.,47.,51.,55.,60.,64.);
  vec4 texel(ivec2 p, ivec2 size){ p = min(p, size-1); vec4 c = texelFetch(tSrc, ${array ? 'ivec3(p, layer)' : 'p'}, lod);
    if (srgb) c.rgb = mix(c.rgb*12.92, 1.055*pow(max(c.rgb, vec3(1e-5)), vec3(1./2.4))-.055, step(.0031308, c.rgb)); return clamp(c, 0., 1.)*255.; }
  // Seven bits a channel, plus one lowest bit that all four share
  uvec4 fit(vec4 e, out uint low){ vec4 a = clamp(floor(e*.5+.5), 0., 127.), b = clamp(floor((e-1.)*.5+.5), 0., 127.), da = a*2.-e, db = b*2.+1.-e; low = dot(db,db) < dot(da,da) ? 1u : 0u; return uvec4(low == 1u ? b : a); }
  vec4 open(uvec4 q, uint low){ return vec4(q*2u+low); }
  void put(inout uvec4 o, inout int at, uint v, int n){ int w = at>>5, s = at&31; o[w] |= v<<s; if (s+n > 32) o[w+1] |= v>>(32-s); at += n; }
  void main(){
    ivec2 size = textureSize(tSrc, lod)${array ? '.xy' : ''}, o = ivec2(gl_FragCoord.xy-from)*4; vec4 c[16]; vec4 mean = vec4(0.), lo = vec4(255.), hi = vec4(0.);
    for (int i=0;i<16;i++){ c[i] = texel(o+ivec2(i&3, i>>2), size); mean += c[i]; lo = min(lo, c[i]); hi = max(hi, c[i]); } mean /= 16.;
    // The longest direction through the block's colours
    mat4 S = mat4(0.); for (int i=0;i<16;i++){ vec4 d = c[i]-mean; S += outerProduct(d, d); }
    vec4 axis = hi-lo; { float best = -1.; for (int k=0;k<4;k++) if (S[k][k] > best) { best = S[k][k]; axis = S[k]; } } if (dot(axis,axis) < 1e-3) axis = vec4(1.);
    for (int k=0;k<6;k++) { axis = S*axis; float m = max(max(abs(axis.x),abs(axis.y)),max(abs(axis.z),abs(axis.w))); axis = m > 1e-6 ? axis/m : vec4(1.); } axis = normalize(axis);
    float t0 = 1e9, t1 = -1e9; for (int i=0;i<16;i++){ float t = dot(c[i]-mean, axis); t0 = min(t0,t); t1 = max(t1,t); }
    vec4 A = clamp(mean+axis*t0, 0., 255.), B = clamp(mean+axis*t1, 0., 255.); uvec4 qa, qb; uint pa, pb; uvec4 keepA, keepB; uint keepPa = 0u, keepPb = 0u; int idx[16], keep[16]; float least = 1e30;
    for (int pass=0; pass<3; pass++) {
      qa = fit(A, pa); qb = fit(B, pb); vec4 a = open(qa, pa), b = open(qb, pb), d = b-a; float dd = max(dot(d,d), 1e-4), err = 0.;
      float aa = 0., ab = 0., bb = 0.; vec4 ax = vec4(0.), bx = vec4(0.);
      for (int i=0;i<16;i++){ float t = clamp(dot(c[i]-a, d)/dd, 0., 1.)*64.; int j = int(t*15./64.+.5); if (j < 15 && abs(W[j+1]-t) < abs(W[j]-t)) j++; if (j > 0 && abs(W[j-1]-t) < abs(W[j]-t)) j--;
        idx[i] = j; float w = W[j]/64.; vec4 e = c[i]-floor(a*(1.-w)+b*w+.5); err += dot(e,e); aa += (1.-w)*(1.-w); ab += w*(1.-w); bb += w*w; ax += (1.-w)*c[i]; bx += w*c[i]; }
      if (err < least) { least = err; keepA = qa; keepB = qb; keepPa = pa; keepPb = pb; keep = idx; }
      float det = aa*bb-ab*ab; if (abs(det) < 1e-3) break; A = clamp((ax*bb-bx*ab)/det, 0., 255.); B = clamp((bx*aa-ax*ab)/det, 0., 255.); // the ends that suit those steps best
    }
    if (keep[0] > 7) { uvec4 q = keepA; keepA = keepB; keepB = q; uint p = keepPa; keepPa = keepPb; keepPb = p; for (int i=0;i<16;i++) keep[i] = 15-keep[i]; } // the first step is stored without its top bit
    uvec4 r = uvec4(0u); int at = 0; put(r, at, 64u, 7); for (int k=0;k<4;k++) { put(r, at, keepA[k], 7); put(r, at, keepB[k], 7); } put(r, at, keepPa, 1); put(r, at, keepPb, 1); put(r, at, uint(keep[0]), 3); for (int i=1;i<16;i++) put(r, at, uint(keep[i]), 4);
    blocks = r;
  }`;

interface Packed { mipmaps: { data: Uint8Array; width: number; height: number }[]; source: THREE.Source }
type Any = THREE.Texture & { isCompressedTexture?: boolean; isCompressedArrayTexture?: boolean; isDataArrayTexture?: boolean; isDataTexture?: boolean; layerUpdates?: Set<number>; clearLayerUpdates?: () => void };

const can = (r: THREE.WebGLRenderer) => r.extensions.has('EXT_texture_compression_bptc');
const mipped = (t: THREE.Texture) => t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter;
let quads: FullScreenQuad[] = [];

/** Pack a picture that is already on the card. All its sizes are drawn into one sheet, and the sheet is fetched without stopping the card. */
async function pack(r: THREE.WebGLRenderer, t: THREE.Texture, W: number, H: number, D: number): Promise<Packed> {
  const array = D > 0; quads = quads.length ? quads : [false, true].map((a) => new FullScreenQuad(new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG(a), depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { tSrc: { value: null }, lod: { value: 0 }, layer: { value: 0 }, srgb: { value: false }, from: { value: new THREE.Vector2() } } })));
  const q = quads[+array], u = (q.material as THREE.RawShaderMaterial).uniforms, old = r.getRenderTarget(), layers = Math.max(1, D), levels = mipped(t) ? Math.floor(Math.log2(Math.max(W, H))) + 1 : 1, size: { w: number; h: number; bw: number; bh: number; y: number }[] = []; let tall = 0;
  for (let l = 0; l < levels; l++) { const w = Math.max(1, W >> l), h = Math.max(1, H >> l), bw = Math.ceil(w / 4), bh = Math.ceil(h / 4); size.push({ w, h, bw, bh, y: tall }); tall += bh; }
  const wide = size[0].bw, sheets: { rt: THREE.WebGLRenderTarget; got: Promise<unknown>; data: Uint32Array }[] = [];
  for (let d = 0; d < layers; d++) {
    const rt = new THREE.WebGLRenderTarget(wide, tall, { format: THREE.RGBAIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false }), data = new Uint32Array(wide * tall * 4); u.tSrc.value = t; u.srgb.value = t.colorSpace === THREE.SRGBColorSpace; u.layer.value = d;
    size.forEach((s, l) => { rt.viewport.set(0, s.y, s.bw, s.bh); rt.scissor.set(0, s.y, s.bw, s.bh); rt.scissorTest = true; u.lod.value = l; u.from.value.set(0, s.y); r.setRenderTarget(rt); q.render(r); }); // the uniforms are read as each is drawn
    // three asks the card before every fetch whether this kind can be read, and each question waits for all drawing to end. WebGL 2 promises that it can.
    const c = r.capabilities, { textureFormatReadable, textureTypeReadable } = c; c.textureFormatReadable = c.textureTypeReadable = () => true;
    sheets.push({ rt, data, got: r.readRenderTargetPixelsAsync(rt, 0, 0, wide, tall, data) }); Object.assign(c, { textureFormatReadable, textureTypeReadable });
  }
  u.tSrc.value = null; r.setRenderTarget(old); await Promise.all(sheets.map((s) => s.got)); sheets.forEach((s) => s.rt.dispose());
  const mipmaps = size.map((s) => { const n = s.bw * 4, out = new Uint32Array(n * s.bh * layers); sheets.forEach(({ data }, d) => { for (let y = 0; y < s.bh; y++) { const o = (s.y + y) * wide * 4; out.set(data.subarray(o, o + n), (d * s.bh + y) * n); } }); return { data: new Uint8Array(out.buffer), width: s.w, height: s.h }; });
  return { mipmaps, source: new THREE.Source(array ? { width: W, height: H, depth: D } : { width: W, height: H }) };
}
/** Turn a texture into its packed self, in place, so every material that already holds it follows. */
function become(t: Any, p: Packed, array: boolean) {
  t.dispose(); t.source = p.source; t.mipmaps = p.mipmaps as unknown as typeof t.mipmaps; t.format = THREE.RGBA_BPTC_Format as unknown as THREE.PixelFormat; t.type = THREE.UnsignedByteType; t.flipY = false; t.generateMipmaps = false; t.isCompressedTexture = true; t.isDataTexture = false;
  if (array) { t.isCompressedArrayTexture = true; t.isDataArrayTexture = false; t.layerUpdates = new Set(); t.clearLayerUpdates = () => t.layerUpdates!.clear(); }
  t.needsUpdate = true;
}
/** Let go of the ordinary-memory copy as soon as the card has the picture. Only for pictures that go away with their map: one that is thrown off the card and wanted again comes back as a single plain block.
 *  That does happen. All plain shadows share one material in three, and for an object without a picture it still holds the last one, even from the map before. */
export function once(t: THREE.Texture) {
  t.onUpdate = () => {
    t.onUpdate = null; const a = t as unknown as Any; if (a.isDataTexture) { (t.image as { data: unknown }).data = null; return; } if (!a.isCompressedTexture) return; t.mipmaps = [];
    const gone = () => { t.removeEventListener('dispose', gone); const n = a.isCompressedArrayTexture ? (t.image as { depth: number }).depth : 1; t.mipmaps = [{ data: new Uint8Array(16 * n).map((_, i) => i % 16 ? 0 : 64), width: 4, height: 4 }] as unknown as typeof t.mipmaps; }; t.addEventListener('dispose', gone);
  };
}
const fits = (w: number, h: number) => w % 4 === 0 && h % 4 === 0 && w * h >= 256 * 256;

/** For pictures made in code, one or a stack of layers: give it here once it is finished and will not change again. `keep` a copy if it outlives the map. */
export async function squeezeOne<T extends THREE.Texture>(r: THREE.WebGLRenderer, t: T, keep = false): Promise<T> {
  const a = t as unknown as Any, im = t.image as { width: number; height: number; depth?: number } | undefined; if (!can(r) || a.isCompressedTexture || !im || !fits(im.width, im.height)) return t;
  r.initTexture(t); become(a, await pack(r, t, im.width, im.height, a.isDataArrayTexture ? im.depth ?? 1 : 0), !!a.isDataArrayTexture); if (!keep) once(t); return t;
}
/** For pictures the card has drawn itself. The drawing surface and its depth are freed. */
export async function squeezeTarget(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget): Promise<THREE.Texture | null> {
  if (!can(r) || !fits(rt.width, rt.height)) return null; const s = rt.texture, p = await pack(r, s, rt.width, rt.height, 0), t = new THREE.Texture(); t.colorSpace = s.colorSpace; t.wrapS = s.wrapS; t.wrapT = s.wrapT; t.minFilter = s.minFilter; t.magFilter = s.magFilter; t.anisotropy = s.anisotropy; become(t, p, false); once(t); rt.dispose(); return t;
}

/** Every loaded picture used below these objects. The same file loaded twice ends up as one. `own`: they belong to this map alone, so no copy is kept. */
export async function squeeze(r: THREE.WebGLRenderer, roots: Iterable<THREE.Object3D | THREE.Material>, own = false): Promise<void> {
  if (!can(r)) return; const found = new Set<THREE.Texture>(), mats = new Set<THREE.Material>(), add = (m?: THREE.Material | THREE.Material[]) => { for (const x of Array.isArray(m) ? m : m ? [m] : []) mats.add(x); };
  for (const o of roots) if ((o as THREE.Material).isMaterial) add(o as THREE.Material); else (o as THREE.Object3D).traverse((x) => { const m = x as THREE.Mesh; add(m.material); add(m.customDepthMaterial); });
  for (const m of mats) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) found.add(v); for (const u of Object.values((m as THREE.ShaderMaterial).uniforms ?? {})) if (u?.value instanceof THREE.Texture) found.add(u.value); }
  const done = new Map<unknown, Promise<Packed>>(), busy: Promise<void>[] = []; let t0 = performance.now();
  for (const t of found) {
    const a = t as Any; if (a.isCompressedTexture || a.isRenderTargetTexture || a.isDataTexture || a.isDataArrayTexture) continue;
    const ready = () => { const i = t.image as (HTMLImageElement & ImageBitmap) | undefined; return i && i.width > 0 && i.complete !== false ? i : null; }; for (let i = 0; !ready() && i < 100; i++) await new Promise((ok) => setTimeout(ok, 40)); // still arriving
    const im = ready() as unknown; if (!(im instanceof HTMLImageElement || im instanceof ImageBitmap) || !fits(im.width, im.height)) continue;
    const key = `${im instanceof HTMLImageElement && !im.src.startsWith('blob:') && !im.src.startsWith('data:') ? im.src : t.source.uuid}|${t.flipY}|${t.colorSpace}|${mipped(t)}`; let p = done.get(key);
    if (!p) { t.needsUpdate = true; r.initTexture(t); done.set(key, p = pack(r, t, im.width, im.height, 0)); }
    busy.push(p.then((x) => { become(a, x, false); if (own) once(t); })); if (busy.length >= 12) await busy.shift(); // a dozen under way at a time, so the unpacked ones never pile up
    if (performance.now() - t0 > 30) { await new Promise((ok) => setTimeout(ok)); t0 = performance.now(); }
  }
  await Promise.all(busy);
}

/** A sky in four bytes a pixel instead of eight: three colours sharing one exponent. */
export function sharedExponent(d: Float32Array, n: number): Uint32Array {
  const out = new Uint32Array(n), f = new Float32Array(1), b = new Uint32Array(f.buffer);
  for (let i = 0; i < n; i++) {
    const r = Math.min(Math.max(d[i * 4], 0), 65408), g = Math.min(Math.max(d[i * 4 + 1], 0), 65408), l = Math.min(Math.max(d[i * 4 + 2], 0), 65408); f[0] = Math.max(r, g, l);
    let e = Math.max(-16, (b[0] >>> 23) - 127) + 16, k = 2 ** (24 - e); if (Math.floor(f[0] * k + 0.5) > 511) { e++; k /= 2; }
    out[i] = (Math.floor(r * k + 0.5) | Math.floor(g * k + 0.5) << 9 | Math.floor(l * k + 0.5) << 18 | e << 27) >>> 0;
  }
  return out;
}
/** The same sky no wider than `most`, for reflections */
export function smallSky(d: Float32Array, W: number, H: number, most: number): THREE.DataTexture {
  const s = Math.max(1, Math.round(W / most)), w = W / s, h = H / s, o = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let v = 0; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) v += d[((y * s + j) * W + x * s + i) * 4 + c]; o[(y * w + x) * 4 + c] = c === 3 ? 0x3c00 : half(Math.min(v / (s * s), 6e4)); }
  const t = new THREE.DataTexture(o, w, h, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
