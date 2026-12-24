import * as THREE from 'three';
import type { Kit, MatId } from './kit';
import type { Terrain } from './terrain';
import type { P2 } from './maps';
import { rng, type Rand } from './noise';
import { FENCES, HOME, STREETS, TOWN } from './home-data';

// The real streets round the house. Outlines, streets and title lines are mapped; heights, materials, windows and roofs are plausible guesses.
type Rect = [x: number, z: number, w: number, d: number];
interface Hole { a: number; b: number; lo: number; hi: number; door?: boolean }
type Shades = { x: number; z: number; r: number; h: number }[];
const S = { solid: true } as const, FLAT = new THREE.Matrix4();

export const area = (p: P2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2;
export const inside = (p: P2[], x: number, z: number) => { let k = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) k = !k; return k; };
/** Distance to a segment, and the nearest point on it */
function toward(x: number, z: number, a: P2, b: P2): [number, number, number] { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), u = a[0] + dx * t, v = a[1] + dz * t; return [Math.hypot(u - x, v - z), u, v]; }
const LINES = STREETS.flatMap((s, i) => s.pts.slice(1).map((b, k) => ({ i, a: s.pts[k], b, w: s.width / 2, x: (s.pts[k][0] + b[0]) / 2, z: (s.pts[k][1] + b[1]) / 2, r: Math.hypot(s.pts[k][0] - b[0], s.pts[k][1] - b[1]) / 2 })));
/** Metres from the edge of the nearest street, negative on it, or 60 if none is that close; `skip` leaves one street out, `min` leaves out narrow ones */
function kerbside(x: number, z: number, skip = -1, min = 0) { let d = 60; for (const l of LINES) { if (l.i === skip || l.w * 2 < min) continue; const q = d + l.w + l.r, u = x - l.x, v = z - l.z; if (u * u + v * v > q * q) continue; d = Math.min(d, toward(x, z, l.a, l.b)[0] - l.w); } return d; }
const local = ([x, z, , , y]: readonly number[], px: number, pz: number): P2 => { const u = px - x, v = pz - z, c = Math.cos(y), s = Math.sin(y); return [u * c - v * s, u * s + v * c]; };
const world = ([x, z, , , y]: readonly number[], u: number, v: number): P2 => { const c = Math.cos(y), s = Math.sin(y); return [x + u * c + v * s, z - u * s + v * c]; };
const inRect = (r: readonly number[], x: number, z: number, room: number) => { const q = (r[2] + r[3]) / 2 + room * 1.5; if (Math.abs(x - r[0]) > q || Math.abs(z - r[1]) > q) return false; const [u, v] = local(r, x, z); return Math.abs(u) < r[2] / 2 + room && Math.abs(v) < r[3] / 2 + room; };
/** Whether a building other than `but` covers a point */
const taken = (x: number, z: number, room: number, but = -1) => inRect(HOME, x, z, room) || TOWN.some((b, i) => i !== but && inRect(b.r, x, z, room) && (room > 0 || inside(b.p, x, z)));

/** Rectangles, overlapping where wings meet, that cover an outline whose walls run along the axes */
export function wings(p: P2[]): Rect[] {
  const cuts = (a: 0 | 1) => p.map((q) => q[a]).sort((u, v) => u - v).reduce<number[]>((o, v) => { if (!o.length || v - o[o.length - 1] > 0.9) o.push(v); return o; }, []), X = cuts(0), Z = cuts(1), nx = X.length - 1, nz = Z.length - 1, full = Array.from({ length: nx * nz }, (_, o) => { const i = o % nx, j = (o / nx) | 0; let n = 0; for (const u of [0.25, 0.5, 0.75]) for (const v of [0.25, 0.5, 0.75]) if (inside(p, X[i] + (X[i + 1] - X[i]) * u, Z[j] + (Z[j + 1] - Z[j]) * v)) n++; return n >= 5; }), done = new Set<number>(), out: Rect[] = [];
  for (let guard = 0; guard < 8; guard++) {
    let best: { gain: number; r: Rect; cells: number[] } | null = null;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { let end = nz; for (let e = i; e < nx && full[j * nx + e]; e++) { let f = j; while (f < end && full[f * nx + e]) f++; end = f; const cells: number[] = []; let gain = 0; for (let b = j; b < end; b++) for (let a = i; a <= e; a++) { cells.push(b * nx + a); if (!done.has(b * nx + a)) gain += (X[a + 1] - X[a]) * (Z[b + 1] - Z[b]); }
      const w = X[e + 1] - X[i], d = Z[end] - Z[j]; if (gain > (best?.gain ?? 0) + 0.01 || (best && Math.abs(gain - best.gain) < 0.01 && w * d > best.r[2] * best.r[3] + 0.01)) best = { gain, r: [(X[i] + X[e + 1]) / 2, (Z[j] + Z[end]) / 2, w, d], cells }; } }
    if (!best || best.gain < 3) break; out.push(best.r); best.cells.forEach((c) => done.add(c));
  }
  return out;
}
const split = (len: number, most: number) => { const n = Math.max(1, Math.ceil(len / most)); return Array.from({ length: n }, (_, i): [number, number] => [-len / 2 + (i + 0.5) * len / n, len / n]); };

/** One sloping face: `half` its half-width at the eave and `top` at the ridge, falling away towards `turn`. */
function slope(k: Kit, m: MatId, cx: number, cz: number, turn: number, half: number, top: number, out: number, inn: number, y0: number, y1: number, solid: boolean) {
  const c = Math.cos(turn), s = Math.sin(turn), at = (u: number, v: number, y: number) => new THREE.Vector3(u * c + v * s, y, -u * s + v * c), up = [at(-half, out, y0), at(half, out, y0), at(top, inn, y1), ...(top > 0.05 ? [at(-top, inn, y1)] : [])];
  const n = new THREE.Vector3().subVectors(up[1], up[0]).cross(new THREE.Vector3().subVectors(up[2], up[0])).normalize().multiplyScalar(-0.09), dn = up.map((p) => p.clone().add(n)), q: number[] = [], tri = (...v: THREE.Vector3[]) => v.forEach((p) => q.push(p.x, p.y, p.z)), N = up.length;
  for (let i = 1; i < N - 1; i++) { tri(up[0], up[i], up[i + 1]); tri(dn[0], dn[i + 1], dn[i]); } for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri(up[i], dn[i], dn[j]); tri(up[i], dn[j], up[j]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.computeVertexNormals(); k.geo(m, g, cx, 0, cz);
  if (solid) { const l = Math.hypot(out - inn, y1 - y0), mid = at(0, (out + inn) / 2, (y0 + y1) / 2); k.collider((half + top) * 0.98, 0.14, l, cx + mid.x, mid.y, cz + mid.z, { ry: turn, rx: Math.atan2(y1 - y0, out - inn), solid: true }); }
}
function hipRoof(k: Kit, m: MatId, [x, z, w, d]: Rect, y: number, tan: number, over: number) {
  const W = w / 2 + over, D = d / 2 + over, a = Math.min(W, D), y0 = y - over * tan + 0.12, y1 = y0 + a * tan;
  for (let i = 0; i < 4; i++) { const half = i % 2 ? D : W, out = i % 2 ? W : D; slope(k, m, x, z, i * Math.PI / 2, half, Math.max(0, half - a), out, out - a, y0, y1, true); }
}
function gableRoof(k: Kit, m: MatId, wall: MatId, [x, z, w, d]: Rect, y: number, tan: number, over: number, trim: boolean) {
  const long = w >= d, L = Math.max(w, d) + over, W = Math.min(w, d) / 2, a = Math.atan(tan), rise = W * tan, s = (W + over) / Math.cos(a), put = (mt: MatId, l: number, h: number, t: number, u: number, yy: number, v: number, tilt: number, solid = false) => long ? k.box(mt, l, h, t, x + u, yy, z + v, { rx: tilt, solid }) : k.box(mt, t, h, l, x + v, yy, z + u, { rz: -tilt, solid });
  for (const e of [-1, 1]) { for (const [u, l] of split(L, 9)) put(m, l, 0.09, s, u, y + rise - s / 2 * Math.sin(a) + 0.12, e * s / 2 * Math.cos(a), e * a, true); if (trim) put('white', L, 0.13, 0.06, 0, y - over * tan + 0.04, e * (W + over), 0); }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-W, 0), new THREE.Vector2(W, 0), new THREE.Vector2(0, rise)]), { depth: 0.15, bevelEnabled: false }); g.translate(0, 0, -0.075); if (long) g.rotateY(Math.PI / 2);
  for (const e of [-1, 1]) { const u = e * (Math.max(w, d) / 2 - 0.08), [px, pz] = long ? [x + u, z] : [x, z + u]; k.geo(wall, g, px, y, pz); for (const [f, h] of [[0.72, 0.25], [0.28, 0.72]]) { const l = W * 2 * f; k.collider(long ? 0.15 : l, rise * 0.46, long ? l : 0.15, px, y + rise * h, pz, S); } }
}

/** One building from its outline. `tier` 0 is close to the house and gets real openings, boards and rooms; 2 is far off. */
function building(k: Kit, t: Terrain, id: number, tier: 0 | 1 | 2, shades: Shades) {
  const { p, r: R } = TOWN[id], r = rng(9100 + id * 7), A = area(p), [cx, cz] = R, hs = [...p, ...p.map((v, i): P2 => [(v[0] + p[(i + 1) % p.length][0]) / 2, (v[1] + p[(i + 1) % p.length][1]) / 2]), [cx, cz]].map(([x, z]) => t.height(x, z)), Y = Math.max(...hs) + 0.18, low = Math.min(...hs) - Y - 0.35;
  const plain = A / (R[2] * R[3]) > 0.9, q: P2[] = plain ? [[-R[2] / 2, -R[3] / 2], [R[2] / 2, -R[3] / 2], [R[2] / 2, R[3] / 2], [-R[2] / 2, R[3] / 2]] : p.map((v) => local(R, v[0], v[1])), parts = plain ? [[0, 0, R[2], R[3]] as Rect] : wings(q); if (!parts.length) parts.push([0, 0, R[2] * 0.8, R[3] * 0.8]);
  const shed = A < 45, big = A > 350, works = big && r() < 0.55, pick = r(), wall: MatId = shed ? (pick < 0.7 ? 'corrugated' : 'shutter') : big ? (works ? 'corrugated' : pick < 0.6 ? 'brick' : 'stucco') : pick < 0.46 ? 'brick' : pick < 0.64 ? 'shutter' : pick < 0.78 ? 'white' : pick < 0.9 ? 'stucco' : 'plaster', boards = !big && !shed && (wall === 'shutter' || wall === 'white');
  const H = shed ? 2.3 : works ? 4.4 + r() * 1.6 : big ? 3.9 + r() * 0.8 : 2.65 + r() * 0.35, T = boards || wall === 'corrugated' ? 0.12 : 0.22, near = tier < 2, roof: MatId = big || shed ? 'corrugated' : r() < (boards ? 0.12 : 0.62) ? (r() < 0.6 ? 'tiles' : 'slate') : r() < 0.75 ? 'corrugated' : r() < 0.5 ? 'zinc' : 'corrugated', parapet = big && !works;
  k.base.makeRotationY(R[4]).setPosition(cx, Y, cz); k.begin(0);
  parts.forEach(([x, z, w, d], i) => { k.box('floor', w, 0.03 - low - i * 0.008, d, x, (low + 0.03 - i * 0.008) / 2, z, S); });
  const len = (i: number) => Math.hypot(q[(i + 1) % q.length][0] - q[i][0], q[(i + 1) % q.length][1] - q[i][1]), out = (i: number) => (q[i][0] - q[(i + 1) % q.length][0]) / len(i), best = (s: number) => q.reduce((b, _, i) => out(i) * s > 0.7 && (b < 0 || len(i) > len(b)) ? i : b, -1), front = best(1), back = best(-1);
  q.forEach((v, i) => {
    const w = q[(i + 1) % q.length], L = len(i); if (L < 0.12) return; const dx = (w[0] - v[0]) / L, dz = (w[1] - v[1]) / L, ry = -Math.atan2(dz, dx), put = (m: MatId, a: number, b: number, lo: number, hi: number, o: number, th: number, solid = false, tilt = 0) => { const u = (a + b) / 2; k.box(m, b - a, hi - lo, th, v[0] + dx * u + dz * o, (lo + hi) / 2, v[1] + dz * u - dx * o, { ry, rx: tilt, solid }); };
    const seg = (a: number, b: number, lo: number, hi: number) => { if (b - a < 0.03 || hi - lo < 0.03) return; for (const [m, l] of split(b - a, 8)) { const c = (a + b) / 2 + m; put(wall, c - l / 2, c + l / 2, lo, hi, -T / 2, T, true); } if (boards && tier === 0) { const n = Math.max(1, Math.round((hi - lo) / 0.21)), e = (hi - lo) / n; for (let j = 0; j < n; j++) put(wall, a, b, lo + j * e, lo + (j + 1) * e + 0.012, 0.012, 0.02, false, 0.08); } };
    put(boards ? 'wood' : wall === 'corrugated' ? 'concrete' : wall, 0.01, L - 0.01, low, 0.02, -T / 2 - 0.02, T); const top = parapet ? H + 0.9 : H, holes: Hole[] = [];
    if (shed || works) { if (i === front && L > 3) { const n = works ? Math.min(3, Math.max(1, Math.floor(L / 9))) : 1, dw = Math.min(works ? 4 : 2.6, L - 0.8); for (let j = 0; j < n; j++) { const c = L * (j + 0.5) / n; holes.push({ a: c - dw / 2, b: c + dw / 2, lo: 0, hi: Math.min(H - 0.5, works ? 3.6 : 2.05), door: true }); } } }
    else { const step = big ? 4.2 : 3.1, n = Math.min(12, Math.floor((L - 0.7) / step + 0.35)), entry = i === front ? n >> 1 : i === back ? 0 : -1; for (let j = 0; j < n; j++) { const c = L * (j + 0.5) / n; if (j === entry && !(big && i === back && L < 6)) holes.push({ a: c - (big ? 0.9 : 0.45), b: c + (big ? 0.9 : 0.45), lo: 0, hi: 2.1, door: true }); else if (i === front && big) holes.push({ a: c - 1.4, b: c + 1.4, lo: 0.45, hi: 2.6 }); else if (big ? r() < 0.4 : r() < 0.88) { const hw = Math.min(L * 0.3, r() < 0.3 ? 0.9 : 0.6); holes.push({ a: c - hw, b: c + hw, lo: 0.85, hi: 2.1 }); } } }
    if (near) { let c = 0; for (const h of holes) { seg(c, h.a, 0, top); seg(h.a, h.b, 0, h.lo); seg(h.a, h.b, h.hi, top); c = h.b; } seg(c, L, 0, top); } else for (const [m, l] of split(L - 0.008, 9)) put(wall, L / 2 + m - l / 2, L / 2 + m + l / 2, 0, top, -T / 2, T, true);
    for (const h of holes) { // frames, then glass or a door
      const o = near ? -T * 0.55 : 0.02; if (h.door) { put(works || shed ? 'zinc' : r() < 0.5 ? 'wood' : 'white', h.a, h.b, h.lo, h.hi, o, 0.05, near); if (!near) continue; } else if (near) { put('glass', h.a, h.b, h.lo, h.hi, o, 0.02, true); const m = (h.a + h.b) / 2; put('white', m - 0.025, m + 0.025, h.lo, h.hi, o + 0.01, 0.05); put('white', h.a - 0.05, h.b + 0.05, h.lo - 0.07, h.lo, 0.03, 0.12); } else { put('white', h.a - 0.07, h.b + 0.07, h.lo - 0.07, h.hi + 0.07, 0.01, 0.04); put('glass', h.a, h.b, h.lo, h.hi, 0.02, 0.05); continue; }
      if (tier === 0) { put('white', h.a - 0.09, h.a, h.lo, h.hi, 0.02, 0.06); put('white', h.b, h.b + 0.09, h.lo, h.hi, 0.02, 0.06); } put('white', h.a - 0.09, h.b + 0.09, h.hi, h.hi + 0.09, 0.02, 0.06);
    }
  });
  const tan = big ? 0.09 + r() * 0.06 : shed ? 0.2 : roof === 'tiles' || roof === 'slate' ? 0.4 + r() * 0.08 : 0.36 + r() * 0.14, hip = !big && !shed && (!plain || r() < 0.55), over = big || shed ? 0.2 : 0.5;
  parts.forEach((part, i) => {
    const [x, z, w, d] = part, lift = i * 0.012;
    if (parapet) { for (const [u, l] of split(w, 9)) for (const [v, e] of split(d, 9)) k.box('corrugated', l, 0.12, e, x + u, H + 0.02 + lift, z + v, S); }
    else { if (!big && !shed) for (const [u, l] of split(w, 9)) for (const [v, e] of split(d, 9)) k.box('plaster', l, 0.09, e, x + u, H + 0.03 + lift, z + v, S); if (hip) hipRoof(k, roof, part, H + lift, tan, over); else gableRoof(k, roof, boards || wall === 'corrugated' ? wall : r() < 0.4 ? 'white' : wall, part, H + lift, tan, over, near); }
    if (big) { const nx = Math.floor((w - 4) / 8), nz = Math.floor((d - 4) / 8); for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { const u = (a + 0.5) / nx - 0.5, v = (b + 0.5) / nz - 0.5, h = parapet ? H : H + (Math.min(w, d) / 2 - Math.abs(w >= d ? v * d : u * w)) * tan; k.box('steel', 0.2, h, 0.2, x + u * w, h / 2, z + v * d, S); } }
    else if (!shed && near && i === 0) { // rooms
      const rail = (along: boolean, c: number, l: number) => { for (const [a, b, lo] of [[-l / 2, -0.45, 0], [0.45, l / 2, 0], [-0.45, 0.45, 2.1]]) if (along) k.box('plaster', b - a, H - lo, 0.1, x + (a + b) / 2, (H + lo) / 2, z + c, S); else k.box('plaster', 0.1, H - lo, b - a, x + c, (H + lo) / 2, z + (a + b) / 2, S); };
      rail(w >= d, (r() - 0.5) * 1.4, Math.max(w, d) - T * 2.2); if (tier === 0) rail(w < d, Math.max(w, d) * 0.17, Math.min(w, d) - T * 2.2); }
    const [sx, sz] = world(R, x, z); shades.push({ x: sx, z: sz, r: Math.min(w, d) * 0.6, h: H + (parapet ? 0.9 : Math.min(w, d) / 2 * tan) });
  });
  if (!big && !shed) {
    const [x, z, w, d] = parts[0], long = w >= d; if (r() < 0.4) { const u = (r() - 0.5) * 0.5 * Math.max(w, d), h = Math.min(w, d) / 2 * tan; k.box('brick', 0.6, h + 0.8, 0.6, x + (long ? u : 0.5), H + 0.08 + (h + 0.8) / 2, z + (long ? 0.5 : u), S); }
    const vd = 1.9, vw = w * (r() < 0.5 ? 0.96 : 0.6), free = [-0.5, 0, 0.5].every((f) => { const [a, b] = world(R, x + f * vw, z + d / 2 + vd + 0.3); return !taken(a, b, 0.3, id) && kerbside(a, b) > 1; });
    if (plain && near && free && vw > 3.5 && r() < 0.6) { // verandah or porch along the front, under the eave
      const n = Math.max(1, Math.round(vw / 2.6)), z0 = d / 2, ey = H - over * tan - 0.1, fy = Math.min(ey - 0.12, 2.3), a = Math.atan2(ey - fy, vd); k.box('deck', vw, 0.02 - low, vd, 0, (0.02 - low) / 2 + low, z0 + vd / 2, S);
      for (let i = 0; i <= n; i++) k.box('white', 0.1, fy, 0.1, -vw / 2 + 0.06 + i * (vw - 0.12) / n, fy / 2, z0 + vd - 0.12, S); k.box('white', vw, 0.14, 0.08, 0, fy - 0.05, z0 + vd - 0.12); k.box('corrugated', vw + 0.2, 0.05, Math.hypot(vd, ey - fy) + 0.1, 0, (fy + ey) / 2 + 0.05, z0 + vd / 2, { rx: a, solid: true }); }
  }
  k.end();
}

/** A strip laid on the ground in short lengths from a to b */
function strip(k: Kit, t: Terrain, m: MatId, a: P2, b: P2, w: number, up: number, thick: number, step: number, keep: (x: number, z: number) => boolean = () => true) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / step)), ry = Math.atan2(b[0] - a[0], b[1] - a[1]); for (let i = 0; i < n; i++) { const f = (q: number): P2 => [a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n], [p, q, c] = [f(i), f(i + 1), f(i + 0.5)]; if (!keep(c[0], c[1])) continue; const y0 = t.height(p[0], p[1]), y1 = t.height(q[0], q[1]); k.box(m, w, thick, Math.hypot(L / n, y1 - y0) + 0.02, c[0], (y0 + y1) / 2 + up - thick / 2, c[1], { ry, rx: -Math.atan2(y1 - y0, L / n) }); }
}
/** Drives and letterboxes for the house and what stands near it; returns each drive's ends, the last on the street. */
function frontages(k: Kit, t: Terrain): [P2, P2][] {
  const drives: [P2, P2][] = [], fenced = (x: number, z: number) => FENCES.some(([a, b]) => toward(x, z, a, b)[0] < 1.45), add = (R: readonly number[], id: number, r: Rand) => {
    const first = r() < 0.5 ? 1 : -1; for (const [side, cut] of [[first, 0], [-first, 0], [first, 1], [-first, 1]]) { // a side clear of fences if there is one, beside the building and straight out to the street
      const u = side * (R[2] / 2 + 1.9), v0 = -R[3] / 2 + Math.min(R[3] * 0.6, 5); let v = v0, ok = true, met = false; for (; v < R[3] / 2 + 42; v += 0.5) { const [x, z] = world(R, u, v); if (taken(x, z, 1.5, id) || (!cut && fenced(x, z))) { ok = false; break; } if (kerbside(x, z, -1, 5) < 0.1) { met = true; break; } } if (!ok || !met) continue;
      const end = world(R, u, v); strip(k, t, r() < 0.5 ? 'concrete' : 'floor', world(R, u, v0), end, 2.7, 0.05, 0.16, 2.5); drives.push([world(R, u, v0), end]); const [x, z] = world(R, u - side * 2.1, v - 3.2); if (kerbside(x, z) < 1 || taken(x, z, 0.5)) return;
      const y = t.height(x, z); k.base.makeRotationY(R[4]).setPosition(x, y, z); k.begin(0); k.box('wood', 0.09, 1.25, 0.09, 0, 0.4, 0, S); k.box(r() < 0.5 ? 'zinc' : 'brick', 0.3, 0.26, 0.4, 0, 1.13, 0, S); k.end(); k.base.identity(); return;
    } };
  TOWN.forEach((b, i) => { const a = area(b.p); if (a > 60 && a < 350 && Math.hypot(b.r[0] - HOME[0], b.r[1] - HOME[1]) < 120) add(b.r, i, rng(4100 + i)); }); return drives;
}
/** Corners of the house's own title: front at the drive, back, back at the side street, and the street corner */
const LOT: P2[] = [[-11.9, -4.1], [9.2, -17], [19.7, 0.2], [-1.4, 13.1]], onLot = (p: P2) => LOT.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.6);
/** The garden round the house, from street photos: hedge, patterned metal fence, cream sheet fence, drive, path, lamp and letterbox. Returns the drive. */
function garden(k: Kit, t: Terrain): [P2, P2] {
  const [A, B, C, D] = LOT, r = rng(1500), way = (p: P2, q: P2) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); return { L, d: [(q[0] - p[0]) / L, (q[1] - p[1]) / L] as P2 }; }, go = (p: P2, d: P2, m: number, e: P2 = [0, 0], n = 0): P2 => [p[0] + d[0] * m + e[0] * n, p[1] + d[1] * m + e[1] * n], front = way(A, D), side = way(D, C), deep = way(A, B);
  /** Breakable lengths of something, each in its own frame: x along it, up from the ground */
  const run = (p: P2, q: P2, step: number, draw: (l: number, slope: number) => void) => {
    const { L, d } = way(p, q), n = Math.max(1, Math.round(L / step)), l = L / n, ry = -Math.atan2(d[1], d[0]);
    for (let i = 0; i < n; i++) { const a = go(p, d, i * l), b = go(p, d, (i + 1) * l), c = go(p, d, (i + 0.5) * l), y0 = t.height(...a), y1 = t.height(...b); k.base.makeRotationY(ry).setPosition(c[0], (y0 + y1) / 2, c[1]); k.begin(-Math.abs(y1 - y0) / 2); draw(l, Math.atan2(y1 - y0, l)); k.end(); }
    k.base.identity();
  };
  const sheet = (l: number, rz: number) => {
    const h = 1.75, n = Math.round(l / 0.2); for (let i = 0; i < n; i++) { const u = -l / 2 + (i + 0.5) * l / n; k.box('cream', l / n + 0.012, h, 0.02, u, h / 2 + Math.tan(rz) * u, i % 2 ? 0.008 : -0.004); }
    k.collider(l, h, 0.08, 0, h / 2, 0, { rz, solid: true }); for (const y of [0.06, h]) k.box('cream', l, 0.07, 0.07, 0, y, 0, { rz }); k.box('cream', 0.08, h + 0.3, 0.08, -l / 2, h / 2 - 0.12, 0);
  };
  const iron = (l: number, rz: number) => {
    const w = 0.028, H = 0.82, bar = (x: number, y: number, a: number, b: number) => k.box('charcoal', a, b, w, x, y, 0, { rz }); k.box('charcoal', 0.06, H + 0.35, 0.06, -l / 2, H / 2 - 0.12, 0, { solid: true }); bar(0, H - 0.03, l, w); bar(0, 0.12, l, w); k.collider(l, H, 0.05, 0, H / 2, 0, { rz, solid: true });
    for (const [u, y] of [[-0.27, 0.36], [0.05, 0.54], [0.33, 0.36]]) { const x = u * l, a = l * 0.27, b = 0.27; bar(x, y - b / 2, a, w); bar(x, y + b / 2, a, w); bar(x - a / 2, y, w, b); bar(x + a / 2, y, w, b); } for (const u of [-0.38, -0.1, 0.2, 0.42]) { bar(u * l, 0.17, w, 0.11); bar(u * l, 0.73, w, 0.12); }
  };
  const leaves = (l: number) => { k.box('hedge', l, 0.6, 0.46, 0, 0.29, 0, { solid: true }); for (let i = 0; i < 90; i++) { const s = 0.07 + r() * 0.07, top = r() < 0.45, u = (r() - 0.5) * 0.5; k.box('hedge', s, s * 0.8, s, (r() - 0.5) * l, top ? 0.6 : 0.05 + r() * 0.55, top ? u : u < 0 ? -0.24 : 0.24, { ry: r() * 3, rx: r() * 3, rz: r() * 3 }); } };
  const inward = deep.d, up: P2 = [-front.d[0], -front.d[1]], turn = go(D, side.d, 16.6, up, 0.15);
  run(go(A, front.d, 4.4, inward, 0.45), go(A, front.d, front.L - 0.4, inward, 0.45), 1, leaves); run(go(A, front.d, 4.4, inward, 1), go(A, front.d, front.L - 0.6, inward, 1), 2.4, iron); run(go(D, side.d, 2.2, up, 0.15), turn, 2.4, iron);
  run(turn, C, 2.4, sheet); run(C, B, 2.4, sheet); run(go(A, deep.d, 8), B, 2.4, sheet); run(world(HOME, 4.75, -6.4), turn, 2.4, sheet); run(world(HOME, -8.3, 3.7), world(HOME, -4.7, 3.7), 1.8, sheet);
  const mouth = go(A, front.d, 2.4), drive: [P2, P2] = [go(mouth, deep.d, 9), go(mouth, deep.d, -5.5)];
  strip(k, t, 'concrete', drive[0], drive[1], 3.1, 0.06, 0.16, 2.2, (x, z) => !inRect(HOME, x, z, -0.1)); strip(k, t, 'concrete', world(HOME, 5.4, 4.6), go(D, side.d, 1.5, up, -1), 1.1, 0.06, 0.16, 1.4);
  // Footpaths along both streets, outside the title
  strip(k, t, 'concrete', go(A, front.d, -2, inward, -0.9), go(D, front.d, 2.2, inward, -0.9), 1.3, 0.05, 0.14, 2.2); strip(k, t, 'concrete', go(D, side.d, -2, up, -1.1), go(C, side.d, 3, up, -1.1), 1.3, 0.05, 0.14, 2.2);
  const stand = (p: P2, draw: () => void) => { k.base.makeRotationY(HOME[4]).setPosition(p[0], t.height(...p), p[1]); k.begin(0); draw(); k.end(); k.base.identity(); };
  stand(world(HOME, -4.95, 7.75), () => { k.cyl('charcoal', 0.09, 0.5, 0, 0.2, 0, 'y', 10); k.cyl('charcoal', 0.04, 1.7, 0, 1.2, 0, 'y', 8); k.collider(0.1, 2.2, 0.1, 0, 1.1, 0, { solid: true }); k.box('glass', 0.17, 0.26, 0.17, 0, 2.16, 0); k.box('charcoal', 0.25, 0.05, 0.25, 0, 2.31, 0); });
  stand(go(A, front.d, 4.7, inward, 1.2), () => { k.box('charcoal', 0.09, 1.2, 0.09, 0, 0.45, 0, S); k.box('charcoal', 0.3, 0.24, 0.42, 0, 1.12, 0, S); for (const s of [-1, 1]) k.box('charcoal', 0.2, 0.02, 0.46, s * 0.08, 1.29, 0, { rz: -s * 0.55 }); });
  return drive;
}
/** Back and side fences on title boundaries: low in front gardens, full height behind. */
function fences(k: Kit, t: Terrain, drives: [P2, P2][]) {
  FENCES.forEach(([a, b], f) => {
    if (onLot(a) && onLot(b)) return; const r = rng(700 + f), L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2.4)), l = L / n, ry = -Math.atan2(b[1] - a[1], b[0] - a[0]), iron = r() < 0.4, m: MatId = iron ? (r() < 0.6 ? 'corrugated' : 'zinc') : 'bark'; if (L < 0.8) return;
    for (let i = 0; i < n; i++) {
      const at = (q: number): P2 => [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q], ends = [0, 0.25, 0.5, 0.75, 1].map((q) => at((i + q) / n)), [x, z] = ends[2]; if (ends.some(([u, v]) => taken(u, v, 0.35) || kerbside(u, v) < 0.8 || drives.some(([p, q]) => toward(u, v, p, q)[0] < 1.45))) continue;
      const y0 = t.height(...ends[0]), y1 = t.height(...ends[4]), y = (y0 + y1) / 2, rz = Math.atan2(y1 - y0, l), low = Math.min(...ends.map(([u, v]) => kerbside(u, v, -1, 5))) < 11, h = low ? 0.95 : 1.7, near = !iron && Math.hypot(x - HOME[0], z - HOME[1]) < 65;
      k.base.makeRotationY(ry).setPosition(x, y, z); k.begin(-Math.abs(y1 - y0) / 2); const e = Math.hypot(l, y1 - y0);
      if (near) { const c = Math.round(e / 0.16); for (let j = 0; j < c; j++) { const u = -l / 2 + (j + 0.5) * l / c, g = u * (y1 - y0) / l; k.box(m, l / c - 0.008, h + (r() - 0.5) * 0.05, 0.02, u, g + h / 2 - 0.02, 0.03); if (!j) k.collider(e, h, 0.08, 0, h / 2, 0, { rz, solid: true }); } } else k.box(m, e, h, 0.04, 0, h / 2 - 0.03, 0.02, { rz, solid: true });
      k.box('wood', 0.1, h + 0.25, 0.1, -l / 2, (y0 - y) + h / 2 - 0.12, -0.05); for (const q of low ? [0.6] : [0.35, 1.35]) k.box('wood', e, 0.07, 0.04, 0, q, -0.03, { rz }); k.end();
    }
  }); k.base.identity();
}

/** The real streets round the house: neighbours from their mapped outlines, back fences, letterboxes. World coordinates; each building is its own begin() and end(). */
export function townWorks(k: Kit, t: Terrain, shades: Shades): void {
  TOWN.forEach((b, i) => { const d = Math.hypot(b.r[0] - HOME[0], b.r[1] - HOME[1]); building(k, t, i, d < 120 ? 0 : d < 260 ? 1 : 2, shades); }); k.base.copy(FLAT);
  const drives = frontages(k, t); k.base.copy(FLAT); drives.push(garden(k, t)); k.base.copy(FLAT); fences(k, t, drives);
  STREETS.forEach((s, i) => { if (!s.paved || s.width < 6) return; for (let j = 1; j < s.pts.length; j++) { const [a, b] = [s.pts[j - 1], s.pts[j]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, near = toward(HOME[0], HOME[1], a, b)[0]; if (near > 190) continue; for (const e of [-1, 1]) { const o = e * (s.width / 2 + 0.08), nx = -(b[1] - a[1]) / L * o, nz = (b[0] - a[0]) / L * o; strip(k, t, 'concrete', [a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], 0.16, 0.12, 0.3, 3, (x, z) => Math.hypot(x - HOME[0], z - HOME[1]) < 200 && kerbside(x, z, i, 5) > 0.2 && !drives.some(([, m]) => Math.hypot(m[0] - x, m[1] - z) < 2.4)); } } });
}
