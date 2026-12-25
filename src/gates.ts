// The gear a course is built from: sewn fabric on tube frames, inflated rings and cones, feather flags, light tube, a fold-out landing mat. Real things you can clip.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, type Box, type MatId } from './kit';
import type { Gate } from './course';
import type { World } from './world';

/** Panel width beside and above an opening, and the tube of rings */
const PANEL = 0.55, RING = 0.16, CONE = 5.2;
const INK = { teal: '#0a6f7c', deep: '#07303a', orange: '#f26a1b', white: '#f3f1ea', black: '#15171a' };
type V3 = [number, number, number];
type Print = 'heads' | 'side' | 'vinyl' | 'sail';
/** Cloth, vinyl and fittings modelled by tools/build-gear.py, by name. Whatever is missing is made from the plainer shapes below. */
let models: Map<string, [string, THREE.BufferGeometry][]> | null = null;
export async function loadGear() {
  if (!models) try { const { scene } = await new GLTFLoader().loadAsync('/fly/gear.glb'), all = new Map<string, [string, THREE.BufferGeometry][]>(); for (const node of scene.children) { const list: [string, THREE.BufferGeometry][] = []; node.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) list.push([(m.material as THREE.Material).name, m.geometry.index ? m.geometry.toNonIndexed() : m.geometry]); }); all.set(node.name, list); } models = all; } catch (e) { console.warn('No course gear models, using the plain ones', e); }
}

/** Puts a kit in a gate's own frame: x to the right across it, y up, z back towards whoever is flying at it. */
const frame = (g: Gate, y = g.p[1]) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...g.r), new THREE.Vector3(...(g.def.kind === 'dive' ? [0, 1, 0] as V3 : g.u)), new THREE.Vector3(...(g.def.kind === 'dive' ? g.u.map((v) => -v) as V3 : g.f.map((v) => -v) as V3))).setPosition(g.p[0], y, g.p[2]);
const mast = (g: Gate): [number, number] => [g.def.x, g.def.z];

/** What a drone hits. Kept apart from the pictures so a course can be checked without a screen. */
export function gateBoxes(g: Gate, ground: (x: number, z: number) => number): Box[] {
  const k = new Kit(), S = { solid: 'gate' }, W = g.w / 2, H = g.tall / 2; k.base.copy(frame(g)); const floor = ground(g.p[0], g.p[2]) - g.p[1];
  if (g.def.kind === 'gate') { const h = H - floor + PANEL, y = floor + h / 2; for (const s of [-1, 1]) k.collider(PANEL, h, 0.1, s * (W + PANEL / 2), y, 0, S); k.collider(g.w, PANEL, 0.1, 0, H + PANEL / 2, 0, S); if (-H - floor > 0.5) k.collider(g.w, 0.3, 0.1, 0, -H - 0.15, 0, S); }
  else if (g.def.kind === 'hoop') { const R = W + RING, n = 16; for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2; k.collider(2 * R * Math.tan(Math.PI / n), RING * 1.8, RING * 1.8, Math.sin(a) * R, Math.cos(a) * R, 0, { ...S, rz: -a }); } for (const s of [-1, 1]) { const y = -R * 0.5, h = y - floor; if (h > 0) k.collider(0.08, h, 0.08, s * R * 0.87, floor + h / 2, 0, S); } }
  else if (g.def.kind === 'dive') { for (const s of [-1, 1]) { k.collider(PANEL, 0.1, g.tall + PANEL * 2, s * (W + PANEL / 2), 0, 0, S); k.collider(g.w, 0.1, PANEL, 0, 0, s * (H + PANEL / 2), S); for (const q of [-1, 1]) { const x = s * (W + PANEL), z = q * (H + PANEL), h = -floor; k.collider(0.09, h, 0.09, x, -h / 2, z, S); } } }
  else if (g.def.kind === 'flag' || g.def.kind === 'pylon') { const [x, z] = mast(g), y = ground(x, z); k.base.identity().setPosition(x, y, z); if (g.def.kind === 'flag') k.collider(0.1, 4.2, 0.1, 0, 2.1, 0, S); else for (let i = 0; i < 5; i++) { const r = cone((i + 0.5) / 5); k.collider(r * 1.7, CONE / 5, r * 1.7, 0, (i + 0.5) * CONE / 5, 0, S); } }
  return k.boxes;
}
const cone = (t: number) => 0.95 - 0.72 * t;

/** Sewn cloth facing +z, w by h, stretched at its edges and creased between them. UVs run over the cell of the print. */
function cloth(w: number, h: number, seed: number, uv: [number, number, number, number], M: THREE.Matrix4, shape?: (u: number, v: number) => [number, number]) {
  const nx = Math.max(2, Math.round(w / 0.09)), ny = Math.max(2, Math.round(h / 0.09)), g = new THREE.PlaneGeometry(w, h, nx, ny), p = g.getAttribute('position'), t = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) { const u = t.getX(i), v = t.getY(i), hold = Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v)), x = u * w, y = v * h, crease = Math.sin(x * 5.1 + y * 2.3 + seed) * 0.5 + Math.sin(y * 7.7 - x * 3.1 + seed * 2.7) * 0.35 + Math.sin((x + y) * 13 + seed * 5) * 0.15, tug = Math.max(0, 1 - Math.hypot(Math.min(x, w - x), Math.min(y, h - y)) * 3) * Math.sin(Math.atan2(Math.min(y, h - y), Math.min(x, w - x)) * 9); if (shape) { const q = shape(u, v); p.setXY(i, q[0], q[1]); } p.setZ(i, hold * (0.011 * crease + 0.006 * tug)); t.setXY(i, uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v); }
  g.computeVertexNormals(); return g.applyMatrix4(M).toNonIndexed();
}
/** Same cloth from both sides, so print reads the right way round on each. */
function both(w: number, h: number, seed: number, uv: [number, number, number, number], M: THREE.Matrix4) { const back = M.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI)), off = (m: THREE.Matrix4) => m.multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.022)); return [cloth(w, h, seed, uv, off(M.clone())), cloth(w, h, seed + 3, uv, off(back))]; }

const ROW = 128, ROWS = 16;
/** Everything printed: one strip per gate header, then the side panel, ring and mat prints in their own pictures. */
function prints(names: string[]) {
  const make = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, wrap = false) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const slash = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string, lean = 0.5) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + h * lean, y); g.lineTo(x + h * lean + w, y); g.lineTo(x + w, y + h); g.fill(); };
  const heads = make(1024, ROW * ROWS, (g) => names.slice(0, ROWS).forEach((s, i) => {
    const y = i * ROW, ends = s === 'START' || s === 'FINISH', base = ends ? INK.black : i % 2 ? INK.orange : INK.teal; g.save(); g.beginPath(); g.rect(0, y, 1024, ROW); g.clip(); g.fillStyle = base; g.fillRect(0, y, 1024, ROW);
    if (ends) for (let a = 0; a < 32; a++) for (let b = 0; b < 4; b++) { if ((a + b) % 2 || (a > 8 && a < 23)) continue; g.fillStyle = INK.white; g.fillRect(a * 32, y + b * 32, 32, 32); } else for (const [x, w, c] of [[60, 70, INK.white], [160, 26, INK.white], [210, 14, INK.white], [736, 14, INK.white], [776, 26, INK.white], [830, 70, INK.white]] as const) slash(g, x, y, w, ROW, c);
    g.fillStyle = INK.white; g.font = `900 ${ends ? 92 : 112}px "Arial Black", "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 512, y + ROW / 2 + 6); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, y, 1024, 3); g.fillRect(0, y + ROW - 3, 1024, 3); g.restore();
  }));
  // Left half teal, right half orange: chevrons climbing the side of the gate
  const side = make(512, 1024, (g) => [INK.teal, INK.orange].forEach((c, i) => { g.save(); g.beginPath(); g.rect(i * 256, 0, 256, 1024); g.clip(); g.translate(i * 256, 0); g.fillStyle = c; g.fillRect(0, 0, 256, 1024); for (let y = 40; y < 1024; y += 250) { g.fillStyle = INK.white; for (const [o, w] of [[0, 46], [72, 16]]) { g.beginPath(); g.moveTo(0, y + 110 + o); g.lineTo(128, y + o); g.lineTo(256, y + 110 + o); g.lineTo(256, y + 110 + o + w); g.lineTo(128, y + o + w); g.lineTo(0, y + 110 + o + w); g.fill(); } } g.fillStyle = INK.deep; g.fillRect(0, 984, 256, 40); g.fillRect(0, 0, 256, 14); g.restore(); }));
  const ring = make(512, 64, (g) => { g.fillStyle = INK.orange; g.fillRect(0, 0, 512, 64); g.fillStyle = INK.white; g.fillRect(0, 0, 190, 64); g.fillStyle = INK.black; g.fillRect(190, 0, 22, 64); g.fillRect(490, 0, 22, 64); g.fillStyle = 'rgba(0,0,0,.25)'; for (let x = 0; x < 512; x += 128) g.fillRect(x, 0, 2, 64); }, true);
  const mat = make(512, 512, (g) => { g.fillStyle = INK.orange; g.beginPath(); g.arc(256, 256, 256, 0, 7); g.fill(); g.lineWidth = 16; g.strokeStyle = INK.white; g.beginPath(); g.arc(256, 256, 196, 0, 7); g.stroke(); g.fillStyle = INK.white; for (const x of [172, 296]) g.fillRect(x, 140, 44, 232); g.fillRect(172, 234, 168, 44); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 8; g.beginPath(); g.arc(256, 256, 251, 0, 7); g.stroke(); });
  return { heads, side, ring, mat };
}

export class Gear {
  group = new THREE.Group(); boxes: Box[] = []; private lights: (THREE.Mesh | null)[] = []; private lit: THREE.MeshStandardMaterial; private dark: THREE.MeshStandardMaterial; private own: { dispose(): void }[] = []; private next = -2; private mown: [number, number][] = [];
  constructor(private w: World, public gates: Gate[], start: { x: number; z: number } | null, laps: boolean) {
    const n = gates.length, art = prints(gates.map((g, i) => (i === 0 ? 'START' : i === n - 1 && !laps ? 'FINISH' : g.def.kind === 'gap' ? '' : `${i + 1}`))), std = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(o); this.own.push(m); return m; }; this.own.push(...Object.values(art));
    const heads = std({ map: art.heads, roughness: 0.82 }), side = std({ map: art.side, roughness: 0.82 }), vinyl = std({ map: art.ring, roughness: 0.38 }), sail = std({ map: art.side, roughness: 0.85, side: THREE.DoubleSide }); this.dark = std({ color: 0xc9cdca, roughness: 0.35 }); this.lit = std({ color: 0x9dffb0, roughness: 0.35, emissive: 0x25ff52, emissiveIntensity: 2.6 / w.exposure });
    const k = new Kit(), cut = { heads: [] as THREE.BufferGeometry[], side: [] as THREE.BufferGeometry[], vinyl: [] as THREE.BufferGeometry[], sail: [] as THREE.BufferGeometry[] }, at = (M: THREE.Matrix4, x: number, y: number, z = 0, rx = 0) => M.clone().multiply(new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z));
    /** Stand a modelled piece somewhere, with its share of the printed cloth. False if there is no such model. */
    const piece = (name: string, M: THREE.Matrix4, uv: (u: number, v: number) => [number, number] = (u, v) => [u, v]) => { const list = models?.get(name); if (!list) return false; for (const [m, src] of list) { const q = src.clone().applyMatrix4(M), t = q.getAttribute('uv'); for (const key of Object.keys(q.attributes)) if (!/^(position|normal|uv)$/.test(key)) q.deleteAttribute(key); for (let n = 0; n < t.count; n++) { const [a, b] = uv(t.getX(n), 1 - t.getY(n)); t.setXY(n, a, b); } if (m in cut) cut[m as Print].push(q); else { const b = k.base.clone(); k.base.identity(); k.geo(m as MatId, q); k.base.copy(b); } } return true; }, fit = (M: THREE.Matrix4, x: number, y: number, sx = 1, sy = 1, sz = 1) => M.clone().multiply(new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, 0));
    gates.forEach((g, i) => {
      const M = frame(g), W = g.w / 2, H = g.tall / 2, floor = w.ground(g.p[0], g.p[2]) - g.p[1], light = new Kit(), tube = (x: number, y: number, z: number, len: number, axis: 'x' | 'y' | 'z') => light.cyl('white', 0.022, len, x, y, z, axis, 8), pole = (x: number, a: number, b: number, z = 0, r = 0.028, mat: MatId = 'white') => k.cyl(mat, r, b - a, x, (a + b) / 2, z, 'y', 10); light.base.copy(M); k.base.copy(M);
      const row: V3 = [1 - (i % ROWS + 1) / ROWS, 1 - i % ROWS / ROWS, 0], half = i % 2 ? [0.5, 1] : [0, 0.5], panel = (x: number, y: number, h: number, seed: number) => cut.side.push(...both(PANEL, h, seed, [half[0] + 0.004, 1 - Math.min(1, h / 2.2), half[1] - 0.004, 1], at(M, x, y))), foot = (x: number, y: number) => { k.box('dark', 0.07, 0.05, 1.3, x, y + 0.03, 0); for (const z of [-0.5, 0.5]) k.box('rubber', 0.26, 0.13, 0.3, x, y + 0.11, z); };
      if (g.def.kind === 'gate') {
        const h = H - floor + PANEL; for (const s of [-1, 1]) { if (!piece('panel', fit(M, s * (W + PANEL / 2), floor + 0.05, 1, (h - 0.07) / 3.6), (u, v) => { const lo = 1 - Math.min(1, h / 2.2); return [half[0] + 0.004 + u * 0.492, lo + (1 - lo) * v]; })) panel(s * (W + PANEL / 2), floor + h / 2, h - 0.06, i * 7 + s); piece('elbow', fit(M, s * (W + PANEL), H + PANEL, -s)); pole(s * (W + 0.01), floor, H + PANEL); pole(s * (W + PANEL), floor, H + PANEL); if (!piece('foot', fit(M, s * (W + PANEL / 2), floor))) foot(s * (W + PANEL / 2), floor); tube(s * (W - 0.02), 0, 0, g.tall, 'y'); }
        if (!piece('header', fit(M, 0, H + PANEL / 2, g.w / 3.4), (u, v) => [u, row[0] + (row[1] - row[0]) * v])) cut.heads.push(...both(g.w, PANEL - 0.03, i * 5 + 2, [0, row[0], 1, row[1]], at(M, 0, H + PANEL / 2))); for (const y of [H, H + PANEL]) k.cyl('white', 0.028, g.w + PANEL * 2, 0, y, 0, 'x', 10); tube(0, H - 0.02, 0, g.w, 'x');
        if (-H - floor > 0.5) { k.cyl('white', 0.028, g.w, 0, -H, 0, 'x', 10); cut.side.push(...both(0.28, g.w, i, [half[0] + 0.004, 0.02, half[1] - 0.004, 0.98], M.clone().multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(0, -H - 0.15, 0)))); tube(0, -H + 0.02, 0, g.w, 'x'); }
      } else if (g.def.kind === 'hoop') {
        const R = W + RING; if (!piece('hoop', fit(M, 0, 0, g.w / 4, g.w / 4, g.w / 4))) { const t = new THREE.TorusGeometry(R, RING, 14, 56), uv = t.getAttribute('uv'); for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) * 8); cut.vinyl.push(t.applyMatrix4(M).toNonIndexed()); } const l = new THREE.TorusGeometry(W + 0.01, 0.02, 6, 48); light.geo('white', l);
        for (const s of [-1, 1]) { const x = s * R * 0.87; pole(x, floor, -R * 0.5, 0, 0.035, 'steel'); foot(x, floor); } k.box('rubber', 0.5, 0.06, 0.5, 0, Math.max(floor, -R - RING - 0.05) + 0.03, 0);
      } else if (g.def.kind === 'dive') {
        for (const s of [-1, 1]) { const flatM = (x: number, z: number, turn: number) => M.clone().multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2).multiply(new THREE.Matrix4().makeRotationZ(turn)).setPosition(x, 0, z)); cut.side.push(...both(PANEL, g.tall + PANEL * 2, i + s, [half[0] + 0.004, 0.02, half[1] - 0.004, 0.98], flatM(s * (W + PANEL / 2), 0, 0)), ...both(PANEL, g.w, i + s * 3, [half[0] + 0.004, 0.02, half[1] - 0.004, 0.98], flatM(0, s * (H + PANEL / 2), Math.PI / 2)));
          cut.heads.push(...both(g.w + PANEL * 2, PANEL, i + s * 9, [0, row[0], 1, row[1]], at(M, 0, -PANEL / 2, s * (H + PANEL)))); k.cyl('white', 0.03, g.tall + PANEL * 2, s * (W + PANEL), 0, 0, 'z', 10); k.cyl('white', 0.03, g.w + PANEL * 2, 0, 0, s * (H + PANEL), 'x', 10); k.cyl('white', 0.024, g.tall, s * W, 0, 0, 'z', 8); k.cyl('white', 0.024, g.w, 0, 0, s * H, 'x', 8); tube(s * (W - 0.02), 0.02, 0, g.tall, 'z'); tube(0, 0.02, s * (H - 0.02), g.w, 'x');
          for (const q of [-1, 1]) { pole(s * (W + PANEL), floor, 0, q * (H + PANEL), 0.045, 'steel'); k.box('rubber', 0.5, 0.12, 0.5, s * (W + PANEL), floor + 0.06, q * (H + PANEL)); } }
        const lean = Math.hypot(-floor, g.w + PANEL * 2), a = Math.atan2(g.w + PANEL * 2, -floor); for (const s of [-1, 1]) k.box('steel', 0.03, lean, 0.03, 0, floor / 2, s * (H + PANEL), { rz: s * a });
      } else if (g.def.kind === 'gap') { for (const s of [-1, 1]) { tube(s * (W - 0.03), 0, 0, g.tall, 'y'); tube(0, s * (H - 0.03), 0, g.w, 'x'); } }
      else {
        const [x, z] = mast(g), y = w.ground(x, z), P = new THREE.Matrix4().makeRotationY(Math.atan2(-g.r[2], g.r[0]) + (g.def.keep === 'left' ? Math.PI : 0)).setPosition(x, y, z); k.base.copy(P); light.base.copy(P);
        if (piece(g.def.kind, P, (u, v) => (g.def.kind === 'flag' ? [half[0] + 0.004 + u * 0.492, v] : [u, v]))) { if (g.def.kind === 'flag') light.cyl('white', 0.02, 3, -0.035, 1.6, 0, 'y', 8); else for (const t of [0.55, 0.25]) light.geo('white', new THREE.TorusGeometry(cone(t) + 0.06, 0.025, 6, 40), 0, CONE * t, 0, { rx: Math.PI / 2 }); }
        else if (g.def.kind === 'flag') { // feather flag, its sail away from the way through
          const edge = (v: number) => 0.55 * Math.max(0, (v - 0.72) / 0.28) ** 2; k.geo('dark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.3, 0.6, 0.75, 0.85, 0.93, 1].map((v) => new THREE.Vector3(edge(v), v * 4.2, 0))), 30, 0.016, 8)); k.box('steel', 0.6, 0.03, 0.06, 0, 0.02, 0); k.box('steel', 0.06, 0.03, 0.6, 0, 0.02, 0); k.cyl('rubber', 0.3, 0.1, 0, 0.08, 0, 'y', 20);
          const s = (u: number, v: number): [number, number] => { const q = 0.16 + v * 0.84; return [edge(q) + u * 0.85 * Math.min(1, (1.0 - q) * 5.5 + 0.12) * (0.8 + 0.2 * Math.min(1, v * 5)), q * 4.2]; }; cut.sail.push(cloth(0.85, 3.5, i, [half[0] + 0.004, 0, half[1] - 0.004, 1], P, s)); light.cyl('white', 0.02, 3, -0.035, 1.6, 0, 'y', 8);
        } else { const g1 = new THREE.LatheGeometry([[0.02, 0], [cone(0), 0.02], [cone(0) + 0.04, 0.18], ...Array.from({ length: 12 }, (_, q) => [cone((q + 1) / 13) + (q % 3 ? 0.025 : 0), (q + 1) / 13 * CONE]), [0.2, CONE - 0.05], [0.02, CONE + 0.05]].map(([a, b]) => new THREE.Vector2(a, b)), 28), uv = g1.getAttribute('uv'); for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getY(q) * 3, uv.getX(q)); cut.vinyl.push(g1.applyMatrix4(P).toNonIndexed()); for (let q = 0; q < 4; q++) { const a = q * 1.571 + 0.78; k.geo('dark', new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(Math.cos(a) * 0.7, 2, Math.sin(a) * 0.7), new THREE.Vector3(Math.cos(a) * 2, 0, Math.sin(a) * 2)), 1, 0.008, 5)); } light.geo('white', new THREE.TorusGeometry(cone(0.55) + 0.05, 0.025, 6, 32), 0, CONE * 0.55, 0, { rx: Math.PI / 2 }); light.geo('white', new THREE.TorusGeometry(cone(0.25) + 0.05, 0.025, 6, 32), 0, CONE * 0.25, 0, { rx: Math.PI / 2 }); }
      }
      const l = light.build({ white: this.dark } as unknown as Record<MatId, THREE.Material>).children[0] as THREE.Mesh | undefined ?? null; if (l) { l.castShadow = false; this.group.add(l); } this.lights.push(l); this.boxes.push(...gateBoxes(g, w.ground));
    });
    if (start) this.mow(start.x, start.z); k.base.identity(); if (start) { const y = w.ground(start.x, start.z), nrm = new THREE.Vector3(...w.terrain.normal(start.x, start.z)), m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.02, 40), [std({ color: 0x222426, roughness: 0.9 }), std({ map: art.mat, roughness: 0.8 }), std({ color: 0x222426, roughness: 0.9 })]); m.position.set(start.x, y + 0.02, start.z); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm); m.receiveShadow = m.castShadow = true; this.group.add(m); }
    if (n) this.group.add(k.build(w.mats)); for (const [key, m] of [['heads', heads], ['side', side], ['vinyl', vinyl], ['sail', sail]] as const) if (cut[key].length) { const mesh = new THREE.Mesh(mergeGeometries(cut[key])!, m); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh); }
    w.scene.add(this.group); this.boxes.forEach((b) => w.grid.add(b));
  }
  /** Somebody has cut the grass where you take off. */
  private mow(x: number, z: number) {
    const { aux } = this.w.terrain, n = Math.sqrt(aux.length / 4); for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const d = Math.hypot(i, j), a = Math.round(x) + 1024 + i, b = Math.round(z) + 1024 + j, o = (b * n + a) * 4 + 2; if (d > 6 || a < 0 || b < 0 || a >= n || b >= n) continue; this.mown.push([o, aux[o]]); aux[o] *= Math.max(0, Math.min(1, (d - 3.5) / 2.5)); } this.w.mesh.auxTex.needsUpdate = true;
  }
  /** Light up the gate to fly next; -1 for none. */
  show(i: number) { if (i === this.next) return; this.next = i; this.lights.forEach((l, k) => { if (l) l.material = k === i ? this.lit : this.dark; }); }
  dispose() { const { aux } = this.w.terrain; for (const [o, v] of this.mown) aux[o] = v; if (this.mown.length) this.w.mesh.auxTex.needsUpdate = true; this.boxes.forEach((b) => this.w.grid.remove(b)); this.w.scene.remove(this.group); this.group.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); }); this.own.forEach((o) => o.dispose()); }
}
