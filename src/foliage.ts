import * as THREE from 'three';
import { rng, type Rand } from './noise';

// Leaf and grass atlases, cut and arranged from photo scans when a map loads.

export type LeafKind = 'oak' | 'ash' | 'aspen' | 'bush' | 'pine' | 'spruce';
/** Pixel rectangle in 640ths of the source image: x, y, w, h and the angle that turns its stem to point down. */
type Cut = [number, number, number, number, number?];

const ROUND: Cut[] = [[8, 12, 88, 246], [104, 12, 114, 240], [228, 18, 82, 214], [330, 30, 88, 204], [442, 12, 84, 254], [8, 402, 112, 230], [136, 368, 92, 268], [268, 386, 92, 246]];
const PINE: Cut[] = [[20, 24, 122, 262], [414, 214, 186, 116, -Math.PI / 2 - 0.35]];
const FIR: Cut[] = [[122, 28, 146, 172], [418, 24, 184, 214], [198, 258, 214, 240], [404, 288, 208, 244]];
const TUFT: Cut[] = [[128, 476, 192, 90], [380, 480, 132, 68], [150, 566, 172, 70], [368, 558, 138, 80]];
/** Linear albedo each kind is balanced to; scans arrive with very different exposure. */
const LEAF_ALBEDO: Record<LeafKind, [number, number, number]> = { oak: [0.058, 0.083, 0.024], ash: [0.075, 0.098, 0.030], aspen: [0.112, 0.103, 0.032], bush: [0.066, 0.084, 0.030], pine: [0.048, 0.062, 0.028], spruce: [0.036, 0.053, 0.026] };

const image = (n: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`Could not load ${n}. Run npm run assets.`)); i.src = `/assets/foliage/${n}`; });
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx = (c: HTMLCanvasElement) => { const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return g; };

/** Colour from one image, coverage from another. */
async function scan(name: string, diff = 'diff') {
  const [d, a] = await Promise.all([image(`${name}_${diff}.jpg`), image(`${name}_alpha.png`)]), c = canvas(d.width, d.height), g = ctx(c); g.drawImage(d, 0, 0); const im = g.getImageData(0, 0, c.width, c.height);
  const m = canvas(c.width, c.height), mg = ctx(m); mg.drawImage(a, 0, 0, m.width, m.height); const mask = mg.getImageData(0, 0, m.width, m.height).data; for (let i = 0; i < mask.length; i += 4) im.data[i + 3] = mask[i]; g.putImageData(im, 0, 0); return c;
}
/** Cut a piece out, optionally darkened to sit deeper in a cluster. */
function piece(src: HTMLCanvasElement, [x, y, w, h]: Cut, shade = 0) {
  const k = src.width / 640, c = canvas(Math.round(w * k), Math.round(h * k)), g = ctx(c); g.drawImage(src, x * k, y * k, w * k, h * k, 0, 0, c.width, c.height);
  if (shade) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(8,12,4,${shade})`; g.fillRect(0, 0, c.width, c.height); } return c;
}

/** Upload with the space around leaves filled with their average colour, so distant mips do not go dark at the edges. */
function upload(c: HTMLCanvasElement, albedo: [number, number, number] | null) {
  const { width: W, height: H } = c, src = ctx(c).getImageData(0, 0, W, H).data, out = new Uint8Array(W * H * 4), s = [0, 0, 0], l = [0, 0, 0]; let n = 0;
  for (let i = 0; i < src.length; i += 4) if (src[i + 3] > 200) { for (let k = 0; k < 3; k++) { s[k] += src[i + k]; l[k] += (src[i + k] / 255) ** 2.2; } n++; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4, a = src[i + 3]; for (let k = 0; k < 3; k++) out[o + k] = a > 12 ? src[i + k] : s[k] / n; out[o + 3] = a; }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return { tex: t, gain: albedo ? new THREE.Color(albedo[0] * n / l[0], albedo[1] * n / l[1], albedo[2] * n / l[2]) : new THREE.Color(1, 1, 1) };
}

const facings = new Map<HTMLCanvasElement, HTMLCanvasElement[]>();
/** Which way a leaf faces: tilt in red and green, folded along the midrib, with its own brightness in blue. */
function facing(im: HTMLCanvasElement, r: Rand) {
  let set = facings.get(im); if (!set) facings.set(im, set = Array.from({ length: 8 }, () => {
    const c = canvas(im.width, im.height), g = ctx(c); g.drawImage(im, 0, 0); g.globalCompositeOperation = 'source-in'; const x = (r() - 0.5) * 1.3, y = (r() - 0.5) * 1.3, b = Math.round(255 * (0.25 + r() * 0.5)), e = (v: number) => Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, v)));
    const q = g.createLinearGradient(0, 0, c.width, 0); q.addColorStop(0, `rgb(${e(x - 0.4)},${e(y)},${b})`); q.addColorStop(0.47, `rgb(${e(x - 0.2)},${e(y)},${b})`); q.addColorStop(0.53, `rgb(${e(x + 0.2)},${e(y)},${b})`); q.addColorStop(1, `rgb(${e(x + 0.4)},${e(y)},${b})`); g.fillStyle = q; g.fillRect(0, 0, c.width, c.height); return c; }));
  return set[Math.floor(r() * set.length)];
}
/** A leafy spray: one curved stem with side shoots, leaves foreshortened at random as if seen from the side. */
function spray(g: CanvasRenderingContext2D, gn: CanvasRenderingContext2D, S: number, leaves: HTMLCanvasElement[][], r: Rand, n: number, size: number) {
  const bend = (r() - 0.5) * 0.3, at = (t: number): [number, number] => [S * (0.5 + bend * t * t), S * (0.99 - 0.8 * t)], items: { x: number; y: number; a: number; d: number }[] = [];
  g.lineCap = 'round'; g.strokeStyle = '#4b3f2c'; g.lineWidth = S * 0.009; g.beginPath(); g.moveTo(...at(0)); for (let t = 0.1; t <= 1; t += 0.1) g.lineTo(...at(t)); g.stroke();
  const shoots = 11; for (let i = 0; i < shoots; i++) { const t = 0.12 + 0.86 * i / (shoots - 1), sd = i % 2 ? 1 : -1, [x, y] = at(t), L = S * (0.36 - 0.2 * t) * (0.8 + r() * 0.35), a = i === shoots - 1 ? 0 : sd * (0.75 + r() * 0.45), ex = x + Math.sin(a) * L, ey = y - Math.cos(a) * L; g.lineWidth = S * 0.0045; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    for (let k = 0; k < n; k++) { const u = 0.25 + 0.75 * (k + r() * 0.6) / n; items.push({ x: x + (ex - x) * u, y: y + (ey - y) * u, a: a + (k === n - 1 ? 0 : (k % 2 ? 1 : -1) * (0.5 + r() * 0.8)), d: r() }); } }
  items.sort((a, b) => a.d - b.d);
  for (const q of items) { const set = leaves[Math.min(2, Math.floor(q.d * 3))], im = set[Math.floor(r() * set.length)], h = S * size * (0.75 + r() * 0.5), w = h * im.width / im.height * (0.45 + r() * 0.75); g.save(); g.translate(Math.min(S * 0.96, Math.max(S * 0.04, q.x)), q.y); g.rotate(q.a); g.drawImage(im, -w / 2, -h, w, h); g.restore();
    const f = facing(im, r); gn.save(); gn.translate(Math.min(S * 0.96, Math.max(S * 0.04, q.x)), q.y); gn.rotate(q.a); gn.drawImage(f, -w / 2, -h, w, h); gn.restore(); }
}

export interface Leaf { tex: THREE.DataTexture; gain: THREE.Color; /** Per-leaf facing, broadleaf only */ face?: THREE.DataTexture }
/** Four different clusters per kind in a 2x2 atlas, each with its stem at the bottom centre. */
export async function leafAtlases(): Promise<Record<LeafKind, Leaf>> {
  const [round, pine, fir] = await Promise.all([scan('round_leaf'), scan('pine_twig'), scan('fir_twig')]), r = rng(17), S = 512, out = {} as Record<LeafKind, Leaf>;
  const cell = (g: CanvasRenderingContext2D, i: number, f: () => void) => { g.save(); g.beginPath(); g.rect((i % 2) * S + 3, (i >> 1) * S + 3, S - 6, S - 3); g.clip(); g.translate((i % 2) * S, (i >> 1) * S); f(); g.restore(); };
  const broad = (kind: LeafKind, use: number[], n: number, size: number) => { const c = canvas(S * 2, S * 2), g = ctx(c), cn = canvas(S * 2, S * 2), gn = ctx(cn), set = [0.62, 0.3, 0].map((sh) => use.map((i) => piece(round, ROUND[i], sh))); for (let i = 0; i < 4; i++) cell(g, i, () => cell(gn, i, () => spray(g, gn, S, set, r, n, size))); const face = upload(cn, null).tex; face.colorSpace = THREE.NoColorSpace; out[kind] = { ...upload(c, LEAF_ALBEDO[kind]), face }; };
  broad('oak', [0, 1, 3, 5], 9, 0.125); broad('ash', [0, 3, 5, 7], 10, 0.112); broad('aspen', [2, 4, 6, 7], 9, 0.1); broad('bush', [0, 1, 5, 7], 10, 0.1); facings.clear();
  const twigs = (kind: LeafKind, src: HTMLCanvasElement, cuts: Cut[], fan: [number, number, number][]) => { const c = canvas(S * 2, S * 2), g = ctx(c);
    for (let i = 0; i < 4; i++) cell(g, i, () => { fan.forEach(([a, sc, y], j) => { const q = cuts[(i + j) % cuts.length], im = piece(src, q, j < fan.length - 1 ? 0.35 : 0), k = S * sc / Math.max(im.width, im.height); g.save(); g.translate(S / 2, S * y); g.rotate(a * (i % 2 ? -1 : 1) + (r() - 0.5) * 0.2); if (q[4]) { g.translate(0, -im.width * k / 2); g.rotate(q[4]); g.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k); } else g.drawImage(im, -im.width * k / 2, -im.height * k, im.width * k, im.height * k); g.restore(); }); }); out[kind] = upload(c, LEAF_ALBEDO[kind]); };
  twigs('pine', pine, PINE, [[-0.95, 0.6, 0.9], [0.95, 0.6, 0.86], [-0.5, 0.72, 0.8], [0.5, 0.72, 0.76], [0, 0.74, 0.76], [0, 0.95, 0.99]]); twigs('spruce', fir, FIR, [[-0.75, 0.6, 0.92], [0.75, 0.6, 0.88], [0, 0.96, 0.99]]);
  return out;
}

/** Scanned grass tufts: two columns by four rows, green below and dry above. Balanced to the ground scans so the join does not show. */
export async function tuftAtlas(): Promise<{ tex: THREE.DataTexture; green: THREE.Color; dry: THREE.Color }> {
  const [g0, d0] = await Promise.all([scan('grass_tall'), scan('grass_tall', 'dry')]), W = 512, H = 256, half = (src: HTMLCanvasElement) => { const c = canvas(W * 2, H * 2), g = ctx(c); TUFT.forEach((q, i) => g.drawImage(piece(src, q), (i % 2) * W + 4, (i >> 1) * H + 4, W - 8, H - 4)); return c; };
  const a = half(g0), b = half(d0), all = canvas(W * 2, H * 4), g = ctx(all); g.drawImage(b, 0, 0); g.drawImage(a, 0, H * 2);
  const ga = upload(a, [0.064, 0.080, 0.026]), gb = upload(b, [0.146, 0.122, 0.074]); ga.tex.dispose(); gb.tex.dispose(); return { tex: upload(all, null).tex, green: ga.gain, dry: gb.gain };
}
export async function fernMask() { const t = await new THREE.TextureLoader().loadAsync('/assets/foliage/fern_alpha.png'); t.flipY = false; return t; }
export async function bark(name: string) { const L = new THREE.TextureLoader(), [map, normalMap] = await Promise.all(['diff', 'nor'].map((k) => L.loadAsync(`/assets/foliage/${name}_${k}.jpg`))); for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; } map.colorSpace = THREE.SRGBColorSpace; return { map, normalMap }; }
