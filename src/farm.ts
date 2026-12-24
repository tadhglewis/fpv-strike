import * as THREE from 'three';
import type { Kit, MatId, Opt } from './kit';
import type { Rand } from './noise';
import type { BuildingDef } from './maps';

// An invented farm in the general style of old Victorian farm buildings. Every board, sheet, stud and post is its own box, so each can break off and drop.
export type FarmKind = 'home' | 'farmhouse' | 'woolshed' | 'shed' | 'tankstand' | 'windmill';
/** Materials of the house in town, matched to street photos */
export const HOME_LOOK: { wall: MatId; trim: MatId; roof: MatId } = { wall: 'render', trim: 'charcoal', roof: 'cement' };
interface Gap { a: number; b: number; lo: number; hi: number; kind: 'door' | 'window' | 'open' }
type Axis = 'x' | 'z';
const S = { solid: true } as const;

/** Lengths of [a, b] left over once the gaps crossing the band lo..hi are taken out */
function clear(a: number, b: number, lo: number, hi: number, gaps: Gap[]) {
  let out: [number, number][] = [[a, b]]; for (const g of gaps) if (g.lo < hi - 0.02 && g.hi > lo + 0.02) out = out.flatMap(([p, q]): [number, number][] => g.b <= p || g.a >= q ? [[p, q]] : [[p, g.a], [g.b, q]]);
  return out.filter(([p, q]) => q - p > 0.03);
}
/** A box in a wall's own terms: u along it, y up, o outward from its centre line. */
function put(k: Kit, m: MatId, ax: Axis, x: number, z: number, u: number, y: number, o: number, len: number, h: number, t: number, opt: Opt = {}) { if (ax === 'x') k.box(m, len, h, t, x + u, y, z + o, opt); else k.box(m, t, h, len, x + o, y, z + u, opt); }

/** Timber-framed wall: studs and plates, cladding outside, lining inside. `out` is the side the weather is on. */
function framed(k: Kit, r: Rand, ax: Axis, x: number, z: number, y: number, len: number, h: number, out: number, gaps: Gap[], clad: 'boards' | 'iron', lined: boolean, neat?: { wall: MatId; trim: MatId; flat: boolean }) {
  const trim = neat?.trim ?? 'white';
  const L = len / 2, box = (m: MatId, u: number, yy: number, o: number, l: number, hh: number, t: number, opt: Opt = {}) => put(k, m, ax, x, z, u, y + yy, o * out, l, hh, t, opt), W = 0.09;
  for (const [a, b] of clear(-L, L, 0, 0.05, gaps)) box('wood', (a + b) / 2, 0.025, 0, b - a, 0.05, W); box('wood', 0, h - 0.04, 0, len, 0.08, W);
  const step = clad === 'iron' ? 1.2 : 0.6, n = Math.round(len / step); for (let i = 0; i <= n; i++) { const u = Math.max(-L + 0.045, Math.min(L - 0.045, -L + i * len / n)); let lo = 0.05; for (const g of [...gaps].filter((q) => q.a < u && q.b > u).sort((p, q) => p.lo - q.lo)) { if (g.lo - lo > 0.1) box('wood', u, (lo + g.lo) / 2, 0, 0.05, g.lo - lo, W); lo = g.hi; } if (h - 0.08 - lo > 0.05) box('wood', u, (lo + h - 0.08) / 2, 0, 0.05, h - 0.08 - lo, W); }
  for (const g of gaps) { // jambs, lintel, sill and trim
    const m = (g.a + g.b) / 2, w = g.b - g.a, hh = g.hi - g.lo; for (const u of [g.a - 0.03, g.b + 0.03]) box('wood', u, (g.hi + 0.02) / 2, 0, 0.06, g.hi - 0.02, W); box('wood', m, g.hi + 0.07, 0, w + 0.12, 0.14, W);
    if (g.kind === 'open') continue; for (const u of [g.a - 0.05, g.b + 0.05]) box(trim, u, g.lo + hh / 2, 0.085, 0.1, hh + 0.1, 0.03); box(trim, m, g.hi + 0.06, 0.09, w + 0.3, 0.13, 0.04);
    if (g.kind === 'window') { box(trim, m, g.lo - 0.03, 0.12, w + 0.28, 0.06, 0.14); for (const q of [0, 1]) { const yy = g.lo + hh * (q + 0.5) / 2; box(trim, m, g.lo + q * hh / 2 + 0.03, 0.02, w, 0.06, 0.05); if (neat || r() < 0.55) for (const s of [-1, 1]) if (neat || r() < 0.8) box('glass', m + s * w / 4, yy + 0.02, 0.02, w / 2 - 0.05, hh / 2 - 0.07, 0.008); } box(trim, m, g.hi - 0.03, 0.02, w, 0.06, 0.05); box(trim, m, g.lo + hh / 2, 0.022, 0.03, hh, 0.04); }
  }
  if (clad === 'boards') { const rows = Math.round(h / (neat?.flat ? 0.5 : 0.19)), H = h / rows, tilt = neat?.flat ? 0 : 0.07; for (let i = 0; i < rows; i++) { const lo = i * H; for (const [a, b] of clear(-L - 0.06, L + 0.06, lo, lo + H, gaps)) { const joints = [a]; let u = a + 0.9 + r() * 1.8; while (u < b - 0.5) { joints.push(u); u += 1.8 + r() * 1.2; } joints.push(b); for (let q = 1; q < joints.length; q++) { if (!neat && r() < 0.012) continue; const p0 = joints[q - 1], p1 = joints[q]; box(neat ? neat.wall : r() < 0.07 ? 'wood' : 'shutter', (p0 + p1) / 2, lo + H / 2, 0.06, p1 - p0 - 0.006, H + 0.02, 0.024, { ...S, ...(ax === 'x' ? { rx: -tilt * out } : { rz: tilt * out }) }); } } } for (const u of [-L - 0.05, L + 0.05]) box(trim, u, h / 2, 0.075, 0.1, h, 0.04); }
  else { const w = 0.81; for (const [a, b] of [[0, h / 2], [h / 2 - 0.03, h]]) for (const [p, q] of clear(-L - 0.05, L + 0.05, a, b, [])) { const c = Math.ceil((q - p) / w), e = (q - p) / c; for (let i = 0; i < c; i++) { const u0 = p + i * e, u1 = u0 + e; // sheets are cut round openings
    const g = gaps.filter((x) => x.a < u1 - 0.02 && x.b > u0 + 0.02 && x.lo < b && x.hi > a); let parts: [number, number, number, number][] = [[u0, u1, a, b]]; for (const x of g) parts = parts.flatMap(([s, t, l, m]) => { const o: [number, number, number, number][] = []; if (x.a > s) o.push([s, x.a, l, m]); if (x.b < t) o.push([x.b, t, l, m]); const c0 = Math.max(s, x.a), c1 = Math.min(t, x.b); if (x.lo > l) o.push([c0, c1, l, x.lo]); if (x.hi < m) o.push([c0, c1, x.hi, m]); return o; });
    for (const [s, t, l, m] of parts) if (t - s > 0.04 && m - l > 0.04 && r() > 0.02) box('corrugated', (s + t) / 2, (l + m) / 2, 0.06 + (i % 2) * 0.006, t - s, m - l, 0.02, S); } } for (const yy of [h * 0.33, h * 0.66]) for (const [a, b] of clear(-L, L, yy - 0.05, yy + 0.05, gaps)) box('wood', (a + b) / 2, yy, 0.03, b - a, 0.09, 0.05); }
  if (lined) for (const [a, b] of clear(-L, L, 0, h, [])) { const c = Math.ceil((b - a) / 1.2), e = (b - a) / c; for (let i = 0; i < c; i++) { let cuts = [a + i * e, a + (i + 1) * e]; for (const g of gaps) for (const v of [g.a, g.b]) if (v > cuts[0] && v < cuts[cuts.length - 1]) cuts.push(v); cuts = cuts.sort((p, q) => p - q); for (let q = 1; q < cuts.length; q++) { const p0 = cuts[q - 1], p1 = cuts[q], m = (p0 + p1) / 2, g = gaps.find((v) => v.a < m && v.b > m); if (p1 - p0 < 0.03) continue; for (const [lo, hi] of g ? [[0, g.lo], [g.hi, h]] : [[0, h / 2], [h / 2, h]]) if (hi - lo > 0.04) box('plaster', m, (lo + hi) / 2, -0.055, p1 - p0, hi - lo, 0.022, S); } } }
}
/** Plastered partition between rooms, with doorways. */
function partition(k: Kit, ax: Axis, x: number, z: number, y: number, len: number, h: number, gaps: Gap[]) {
  const L = len / 2; for (const [a, b] of clear(-L, L, 0, 0.1, gaps)) { const c = Math.ceil((b - a) / 1.1), e = (b - a) / c; for (let i = 0; i < c; i++) for (const q of [0, 1]) put(k, 'plaster', ax, x, z, a + (i + 0.5) * e, y + h * (q + 0.5) / 2, 0, e, h / 2, 0.1, S); }
  for (const g of gaps) { put(k, 'plaster', ax, x, z, (g.a + g.b) / 2, y + (g.hi + h) / 2, 0, g.b - g.a, h - g.hi, 0.1, S); for (const u of [g.a + 0.03, g.b - 0.03]) put(k, 'white', ax, x, z, u, y + g.hi / 2, 0, 0.06, g.hi, 0.15); put(k, 'white', ax, x, z, (g.a + g.b) / 2, y + g.hi - 0.03, 0, g.b - g.a, 0.06, 0.15); }
}
/** Timber floor on bearers and stumps, over the rectangle centred at (x, z); `top` is the height walked on. */
function raised(k: Kit, w: number, d: number, x: number, z: number, top: number, span = 2.2) {
  const nx = Math.max(1, Math.round(w / span)), nz = Math.max(1, Math.round(d / span)); for (let j = 0; j <= nz; j++) { const v = z - d / 2 + j * d / nz; for (let i = 0; i <= nx; i++) k.box('wood', 0.17, top + 0.52, 0.17, x - w / 2 + i * w / nx, (top - 0.2 - 0.72) / 2, v, S); for (let i = 0; i < nx; i++) k.box('wood', w / nx, 0.15, 0.1, x - w / 2 + (i + 0.5) * w / nx, top - 0.125, v); }
  const c = Math.ceil(w / 1.2), rows = Math.ceil(d / 2.4); for (let i = 0; i < c; i++) for (let j = 0; j < rows; j++) k.box('deck', w / c - 0.008, 0.05, d / rows - 0.004, x - w / 2 + (i + 0.5) * w / c, top - 0.025, z - d / 2 + (j + 0.5) * d / rows, S);
}
/** Sheets of iron on a slope: eave at (o0, y0) rising to (o1, y1), measured across the building; they run along `ax`. */
function sheets(k: Kit, r: Rand, ax: Axis, x: number, z: number, len: number, o0: number, y0: number, o1: number, y1: number, rows: number, lost = 0.03) {
  const dx = o1 - o0, dy = y1 - y0, s = Math.hypot(dx, dy), a = Math.atan2(dy, dx), c = Math.max(1, Math.round(len / 1.62)), e = len / c;
  for (let j = 0; j < rows; j++) for (let i = 0; i < c; i++) { if (r() < lost) continue; const f = (j + 0.5) / rows, u = -len / 2 + (i + 0.5) * e, m: MatId = 'corrugated', o = o0 + dx * f, y = y0 + dy * f + 0.03 + (rows - j) * 0.004, l = s / rows + 0.06; if (ax === 'x') k.box(m, e - 0.004, 0.022, l, x + u, y, z + o, { ...S, rx: -a }); else k.box(m, l, 0.022, e - 0.004, x + o, y, z + u, { ...S, rz: a }); }
}
/** Gable roof with its ridge along `ax`: rafters, ridge board, battens, iron, capping and bargeboards. */
function gableRoof(k: Kit, r: Rand, ax: Axis, x: number, z: number, y: number, len: number, wide: number, rise: number, over: number, ends: ('boards' | 'iron' | '')[]) {
  const W = wide / 2, a = Math.atan2(rise, W), eave = W + over * Math.cos(a), ey = y - over * Math.sin(a), L = len + 0.7, n = Math.round(len / 1.2), beam = (m: MatId, u: number, w: number, h: number, s: number) => { const l = Math.hypot(eave, rise + (y - ey)); put(k, m, ax, x, z, u, (ey + y + rise) / 2 - 0.09, s * eave / 2, w, h, l, ax === 'x' ? { rx: s * a } : { rz: -s * a }); };
  put(k, 'wood', ax, x, z, 0, y + rise - 0.1, 0, L, 0.2, 0.05); for (let i = 0; i <= n; i++) for (const s of [-1, 1]) beam('wood', -len / 2 + i * len / n, 0.06, 0.13, s);
  for (const s of [-1, 1]) { for (const u of [-L / 2, L / 2]) beam('white', u, 0.04, 0.22, s); sheets(k, r, ax, x, z, L, s * eave, ey, 0, y + rise, 2); const cn = Math.round(L / 1.8); for (let i = 0; i < cn; i++) put(k, 'zinc', ax, x, z, -L / 2 + (i + 0.5) * L / cn, y + rise + 0.045, s * 0.1, L / cn, 0.015, 0.22, ax === 'x' ? { rx: s * a } : { rz: -s * a }); put(k, 'zinc', ax, x, z, 0, ey - 0.02, s * (eave + 0.06), L, 0.1, 0.12); }
  ends.forEach((m, i) => { if (!m) return; const u = (i ? 1 : -1) * (len / 2 - 0.045), H = m === 'boards' ? 0.19 : 0.5, rows = Math.floor(rise / H); for (let j = 0; j < rows; j++) { const w = 2 * W * (1 - (j + 0.5) * H / rise); if (w < 0.25) continue; const c = Math.ceil(w / 2.4); for (let q = 0; q < c; q++) put(k, m === 'boards' ? 'shutter' : 'corrugated', ax, x, z, u + (i ? 1 : -1) * 0.06, y + (j + 0.5) * H, -w / 2 + (q + 0.5) * w / c, 0.024, H + 0.015, w / c - 0.005, S); } for (const o of [-W / 2, 0, W / 2]) { const h = rise * (1 - Math.abs(o) / W); put(k, 'wood', ax, x, z, u, y + h / 2, o, 0.08, h, 0.06); } });
}
function chimney(k: Kit, x: number, z: number, top: number) {
  let y = -0.5; while (y < top) { const h = Math.min(0.55, top - y); k.box('brick', y < 2.4 ? 0.62 : 0.56, h, y < 2.4 ? 1.35 : 0.84, x, y + h / 2, z, S); y += h; } k.box('brick', 0.7, 0.16, 0.98, x, top + 0.08, z, S); for (const s of [-1, 1]) k.box('tiles', 0.24, 0.42, 0.24, x, top + 0.37, z + s * 0.22);
}

/** Weatherboard house: a hall right through the middle, two rooms each side, a gabled wing at the front left and verandahs round the rest. The front faces +z. */
function farmhouse(k: Kit, r: Rand) {
  const W = 13.2, D = 9.6, F = 0.55, H = 3.05, rise = 2.75, win = (c: number, w = 1): Gap => ({ a: c - w / 2, b: c + w / 2, lo: 0.7, hi: 2.35, kind: 'window' }), hall: Gap = { a: -0.65, b: 0.65, lo: 0, hi: 2.35, kind: 'door' }, wx = -4.2, ww = 4.8, wd = 2.4, y = F, front = D / 2;
  raised(k, W, D, 0, 0, F); raised(k, ww, wd, wx, front + wd / 2, F);
  framed(k, r, 'x', 0, -D / 2, y, W, H, -1, [win(-4.6), win(-2.4), hall, win(3), win(5)], 'boards', true);
  { const a = wx + ww / 2, b = W / 2, c = (a + b) / 2; framed(k, r, 'x', c, front, y, b - a, H, 1, [{ ...hall, a: hall.a - c, b: hall.b - c }, win(3.9 - c, 1.5)], 'boards', true); }
  framed(k, r, 'z', -W / 2, 0, y, D, H, -1, [win(-3.3), win(2.9)], 'boards', true); framed(k, r, 'z', W / 2, 0, y, D, H, 1, [win(-3.3), win(-1.6, 0.8), win(2.9)], 'boards', true);
  // The wing opens into the front left room
  framed(k, r, 'x', wx, front + wd, y, ww, H, 1, [win(-0.62, 1.05), win(0.62, 1.05)], 'boards', true); for (const s of [-1, 1]) framed(k, r, 'z', wx + s * ww / 2, front + wd / 2, y, wd, H, s, [], 'boards', true);
  const door = (c: number): Gap => ({ a: c - 0.45, b: c + 0.45, lo: 0, hi: 2.15, kind: 'door' }), room = W / 2 - 0.95; for (const s of [-1, 1]) { partition(k, 'z', s * 0.9, 0, y, D - 0.2, H, [door(-2.6), door(2.2)]); partition(k, 'x', s * (0.95 + room / 2), 0, y, room - 0.1, H, s > 0 ? [door(-1.6)] : []); }
  // Ceiling boards on joists; the attic above is open
  const jn = 11; for (let i = 0; i <= jn; i++) k.box('wood', 0.05, 0.14, D, -W / 2 + 0.05 + i * (W - 0.1) / jn, y + H + 0.06, 0); for (let i = 0; i < jn; i++) for (let j = 0; j < 4; j++) if (r() > 0.05) k.box('plaster', (W - 0.1) / jn, 0.025, D / 4, -W / 2 + 0.05 + (i + 0.5) * (W - 0.1) / jn, y + H - 0.02, -D / 2 + (j + 0.5) * D / 4, S);
  gableRoof(k, r, 'x', 0, 0, y + H, W, D, rise, 0.45, ['boards', 'boards']); { const wr = rise * ww / D * 1.35, ln = wd + 2.2; gableRoof(k, r, 'z', wx, front + wd - ln / 2, y + H, ln, ww, wr, 0.35, ['', 'boards']); for (let i = 0; i < 4; i++) k.box('plaster', ww / 4, 0.025, wd, wx - ww / 2 + (i + 0.5) * ww / 4, y + H - 0.02, front + wd / 2, S); }
  chimney(k, -W / 2 - 0.4, 0, y + H + rise + 0.7); chimney(k, W / 2 + 0.4, 0.4, y + H + rise + 0.5);
  // Verandahs: front beside the wing, the whole right side, and a narrower one behind. Turned posts, a rail in places, fretwork under the beam.
  const vd = 2.3, vy = y + H - 0.32, low = 2.35, post = (x: number, z: number) => { k.box('white', 0.11, low + 0.35, 0.11, x, y + (low - 0.35) / 2, z, S); k.box('white', 0.17, 0.16, 0.17, x, y + 0.1, z); k.box('white', 0.17, 0.05, 0.17, x, y + low - 0.42, z); };
  const verandah = (ax: Axis, cx: number, cz: number, len: number, side: number, n: number, open: number) => {
    const at = (u: number, o: number): [number, number] => ax === 'x' ? [cx + u, cz + side * o] : [cx + side * o, cz + u]; if (ax === 'x') raised(k, len, vd, cx, cz + side * vd / 2, F - 0.06, 2.4); else raised(k, vd, len, cx + side * vd / 2, cz, F - 0.06, 2.4);
    for (let i = 0; i <= n; i++) { const u = -len / 2 + 0.08 + i * (len - 0.16) / n; post(...at(u, vd - 0.1)); if (i === n) break; const e = (len - 0.16) / n, m = u + e / 2, b = at(m, vd - 0.1); put(k, 'white', ax, ax === 'x' ? 0 : b[0], ax === 'x' ? b[1] : 0, ax === 'x' ? b[0] : b[1], y + low + 0.06, 0, e, 0.14, 0.09); for (let q = 0; q < 7; q++) if (r() > 0.1) { const c = at(u + (q + 0.5) * e / 7, vd - 0.1), t = 0.16 + 0.12 * Math.abs(q - 3) / 3; put(k, 'white', ax, ax === 'x' ? 0 : c[0], ax === 'x' ? c[1] : 0, ax === 'x' ? c[0] : c[1], y + low - t / 2, 0, e / 7 * 0.7, t, 0.025); }
      if (i !== open && r() < 0.75) for (const h of [0.2, 0.92]) put(k, 'white', ax, ax === 'x' ? 0 : b[0], ax === 'x' ? b[1] : 0, ax === 'x' ? b[0] : b[1], y + h, 0, e - 0.1, 0.06, 0.05); }
    const rn = Math.round(len / 1.3); for (let i = 0; i <= rn; i++) { const u = -len / 2 + 0.04 + i * (len - 0.08) / rn, [px, pz] = at(u, vd / 2 + 0.05), a = Math.atan2(vy - low - 0.12 - y, vd + 0.1), l = Math.hypot(vd + 0.25, vy - low - y); if (ax === 'x') k.box('wood', 0.05, 0.1, l, px, (vy + y + low + 0.12) / 2, pz, { rx: side * a }); else k.box('wood', l, 0.1, 0.05, px, (vy + y + low + 0.12) / 2, pz, { rz: -side * a }); }
    sheets(k, r, ax, cx, cz, len + 0.2, side * (vd + 0.2), y + low + 0.14, side * 0.06, vy + 0.08, 1, 0.05); };
  { const a = wx + ww / 2 + 0.1, b = W / 2 + vd; verandah('x', (a + b) / 2, front + 0.08, b - a, 1, 4, 1); } verandah('z', W / 2 + 0.08, -0.05, D - 0.1, 1, 4, 3); verandah('x', 0, -D / 2 - 0.08, W, -1, 5, 2);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) k.box('wood', 1.7, 0.07, 0.34, 0, 0.32 - i * 0.18, s * (D / 2 + vd + 0.24 + i * 0.32));
}

/** Woolshed on tall stumps: iron over a timber frame, a door in each end you can fly through, pens inside and yards behind. */
function woolshed(k: Kit, r: Rand) {
  const W = 19.2, D = 10.8, F = 1.15, H = 3.4, rise = 2.4, big: Gap = { a: -1.7, b: 1.7, lo: 0, hi: 2.95, kind: 'open' }, slot = (c: number): Gap => ({ a: c - 0.7, b: c + 0.7, lo: 1.5, hi: 2.4, kind: 'open' }), port = (c: number): Gap => ({ a: c - 0.35, b: c + 0.35, lo: 0, hi: 0.95, kind: 'open' });
  raised(k, W, D, 0, 0, F, 2.4); for (const s of [-1, 1]) { framed(k, r, 'z', s * W / 2, 0, F, D, H, s, [big], 'iron', false); framed(k, r, 'x', 0, s * D / 2, F, W, H, s, s > 0 ? [slot(-6), slot(-2), slot(2), slot(6), port(-4), port(0), port(4)] : [slot(-7), { a: -1.4, b: 1.4, lo: 0, hi: 2.7, kind: 'open' }, slot(5)], 'iron', false); }
  for (let i = 1; i < 8; i++) { const x = -W / 2 + i * W / 8; for (const s of [-1, 1]) if (i !== 4 || s > 0) k.box('wood', 0.2, H, 0.2, x, F + H / 2, s * 2.35, S); k.box('wood', 0.09, 0.22, D, x, F + H + 0.0, 0); k.box('wood', 0.1, rise - 0.2, 0.1, x, F + H + (rise - 0.2) / 2, 0); } // posts, tie beams, king posts
  gableRoof(k, r, 'x', 0, 0, F + H, W, D, rise, 0.4, ['iron', 'iron']);
  for (let i = 0; i < 7; i++) { const x = -W / 2 + 1.2 + (i + 0.5) * W / 8; for (const h of [0.25, 0.55, 0.85, 1.1]) k.box('wood', W / 8 - 0.2, 0.09, 0.03, x, F + h, 2.35); if (i % 2) for (const h of [0.3, 0.65, 1]) k.box('wood', 0.03, 0.09, D / 2 - 2.5, x - W / 16, F + h, 3.8); } k.box('wood', 2, 0.9, 1.2, -5, F + 0.45, -3.6, { solid: 'crate' }); for (const [x, z] of [[4, -3.8], [5.1, -3.7], [4.5, -2.8], [7, -3.9]]) k.box('bag', 0.95, 0.85, 0.75, x, F + 0.425, z, { ry: r(), solid: 'crate' });
  // Loading stage on one side, a ramp up at each end, and split-rail yards behind the ports
  raised(k, 4.4, 2.4, 0, -D / 2 - 1.3, F, 2.2); for (const s of [-1, 1]) { const n = 4; for (let i = 0; i < n; i++) k.box('wood', 1.0, 0.08, 3.2, s * (W / 2 + 0.52 + i * 0.95), F * (1 - (i + 0.5) / n) + 0.02, 0, { ...S, rz: -s * Math.atan2(F, 3.9) }); for (const u of [0.9, 2.6]) for (const v of [-1.4, 1.4]) k.box('wood', 0.15, F, 0.15, s * (W / 2 + u), F / 2 - 0.35 - u * 0.12, v); }
  const rail = (x0: number, z0: number, x1: number, z1: number) => { const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / 2.4), ry = -Math.atan2(z1 - z0, x1 - x0); for (let i = 0; i <= n; i++) k.box('wood', 0.16, 1.9, 0.16, x0 + (x1 - x0) * i / n, 0.45, z0 + (z1 - z0) * i / n, S); for (let i = 0; i < n; i++) for (const h of [0.35, 0.7, 1.05, 1.3]) if (r() > 0.06) k.box('wood', l / n, 0.12, 0.05, x0 + (x1 - x0) * (i + 0.5) / n, h, z0 + (z1 - z0) * (i + 0.5) / n, { ...S, ry }); };
  const z0 = D / 2 + 1.2, z1 = D / 2 + 9.6; rail(-7.2, z0, -7.2, z1); rail(-7.2, z1, 7.2, z1); rail(7.2, z0, 7.2, z1); rail(0, z0, 0, z1);
}
/** Open-fronted machinery shed on bush poles, with hay and drums under it. */
function shed(k: Kit, r: Rand) {
  const W = 13.5, D = 7.2, H = 3.6, B = 2.9, n = 3; for (let i = 0; i <= n; i++) { const x = -W / 2 + 0.1 + i * (W - 0.2) / n; for (const [z, h] of [[D / 2 - 0.1, H], [0, (H + B) / 2], [-D / 2 + 0.1, B]]) k.box('wood', 0.2, h + 0.7, 0.2, x, (h - 0.7) / 2, z, S); const a = Math.atan2(H - B, D); k.box('wood', 0.08, 0.2, D + 0.5, x, (H + B) / 2 + 0.05, 0, { rx: -a }); }
  for (const f of [-0.48, -0.16, 0.16, 0.48]) k.box('wood', W + 0.3, 0.09, 0.07, 0, (H + B) / 2 + f * (H - B) + 0.18, f * D); sheets(k, r, 'x', 0, 0, W + 0.5, -D / 2 - 0.3, B + 0.18, D / 2 + 0.3, H + 0.26, 2, 0.04);
  framed(k, r, 'x', 0, -D / 2, 0, W, B, -1, [], 'iron', false); for (const s of [-1, 1]) framed(k, r, 'z', s * W / 2, 0, 0, D, B, s, [], 'iron', false);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) for (let q = 0; q < 3 - (i > 1 ? 1 : 0); q++) k.box('bag', 0.95, 0.42, 0.5, -W / 2 + 0.9 + i * 0.98, 0.21 + q * 0.42, -D / 2 + 0.7 + j * 0.53, { ry: (r() - 0.5) * 0.08, solid: 'crate' }); for (const [x, z] of [[4.9, -2.6], [5.6, -2.5], [5.3, -1.9]]) { k.cyl('rust', 0.29, 0.88, x, 0.44, z, 'y', 14); k.collider(0.58, 0.88, 0.58, x, 0.44, z, { solid: 'prop' }); }
}
/** Iron tank on a tall braced timber stand. */
function tankstand(k: Kit, r: Rand) {
  const H = 5, A = 1.45, R = 1.5, h = 2.3, n = 18; for (const x of [-A, A]) for (const z of [-A, A]) for (let i = 0; i < 3; i++) k.box('wood', 0.22, i ? H / 3 : H / 3 + 0.6, 0.22, x, i ? (i + 0.5) * H / 3 : H / 6 - 0.3, z, S);
  for (let i = 1; i <= 3; i++) for (const s of [-1, 1]) { k.box('wood', A * 2, 0.16, 0.08, 0, i * H / 3 - 0.1, s * (A + 0.12), S); k.box('wood', 0.08, 0.16, A * 2, s * (A + 0.12), i * H / 3 - 0.1, 0, S); } const g = Math.atan2(H / 3, A * 2), l = Math.hypot(H / 3, A * 2); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { k.box('wood', l, 0.09, 0.04, 0, (i + 0.5) * H / 3, s * (A + 0.14), { rz: g * (i % 2 ? 1 : -1) }); k.box('wood', 0.04, 0.09, l, s * (A + 0.14), (i + 0.5) * H / 3, 0, { rx: g * (i % 2 ? 1 : -1) }); }
  for (const z of [-A, -A / 2, 0, A / 2, A]) k.box('wood', 3.5, 0.18, 0.1, 0, H + 0.09, z); for (let i = 0; i < 9; i++) k.box('deck', 0.38, 0.06, 3.6, -1.6 + i * 0.4, H + 0.21, 0, S); const y = H + 0.24;
  for (let q = 0; q < 3; q++) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; k.box('corrugated', 2 * R * Math.tan(Math.PI / n) + 0.02, h / 3, 0.03, Math.sin(a) * R, y + (q + 0.5) * h / 3, Math.cos(a) * R, { ...S, ry: a }); } for (let i = 0; i < 5; i++) { const x = -R * 0.8 + i * R * 0.4, w = 2 * Math.sqrt(R * R - x * x); k.box('corrugated', R * 0.4, 0.03, w, x, y + h + 0.015, 0, S); k.box('corrugated', R * 0.4, 0.03, w, x, y + 0.02, 0); }
  k.box('steel', 0.05, H + 0.9, 0.05, A + 0.3, H / 2 - 0.05, 0.4); k.box('steel', 0.4, 0.05, 0.05, A + 0.12, H + 0.38, 0.4);
}
/** Farm windmill: lattice tower, a many-bladed wheel facing +z, a tail vane, and a trough at the foot. */
function windmill(k: Kit) {
  const H = 9.5, n = 6, w = (y: number) => 1.15 - 0.95 * y / H; for (let i = 0; i < n; i++) { const y0 = i * H / n, y1 = (i + 1) * H / n, a = w(y0), b = w(y1), L = y1 - y0, m = (a + b) / 2, y = (y0 + y1) / 2, t = Math.atan2(a - b, L);
    for (const x of [-1, 1]) for (const z of [-1, 1]) k.box('steel', 0.07, i ? L + 0.03 : L + 0.5, 0.07, x * m, i ? y : y - 0.24, z * m, { ...S, rx: -z * t, rz: x * t }); const d = Math.hypot(L, 2 * m), g = Math.atan2(L, 2 * m) * (i % 2 ? 1 : -1); for (const s of [-1, 1]) { k.box('steel', 2 * b + 0.07, 0.05, 0.04, 0, y1, s * b); k.box('steel', 0.04, 0.05, 2 * b + 0.07, s * b, y1, 0); k.box('steel', d, 0.03, 0.02, 0, y, s * m, { rz: g }); k.box('steel', 0.02, 0.03, d, s * m, y, 0, { rx: g }); } }
  const y = H + 0.3; k.box('zinc', 0.5, 0.55, 0.6, 0, H + 0.2, 0, S); k.box('steel', 0.09, 0.09, 0.75, 0, y, 0.55); const R = 1.5, N = 18; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); k.box('zinc', 0.3, 0.95, 0.02, s * 1.02, y + c * 1.02, 0.86 + (i % 2) * 0.03, { ...S, rz: -a }); } for (let i = 0; i < 6; i++) k.box('steel', 0.03, R * 2, 0.03, 0, y, 0.86, { rz: i * Math.PI / 6 });
  k.box('steel', 0.05, 0.05, 2.1, 0, y, -1.3); k.box('white', 0.03, 0.75, 1.1, 0, y + 0.05, -2.3, S); k.box('steel', 0.05, H, 0.05, 0, H / 2, 0); for (const s of [-1, 1]) { k.box('concrete', 2.8, 0.55, 0.12, 2.9, 0.22, 1.4 + s * 0.42, S); k.box('concrete', 0.12, 0.55, 0.96, 2.9 + s * 1.4, 0.22, 1.4, S); } k.box('pond', 2.7, 0.04, 0.74, 2.9, 0.38, 1.4);
}

/** Bar from a to b, `w` wide and `h` deep, level across its width */
function bar(k: Kit, m: MatId, a: number[], b: number[], w: number, h: number, opt: Opt = {}) { const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(x, y, z); k.box(m, w, h, L, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, { ...opt, ry: Math.atan2(x, z), rx: -Math.asin(y / L) }); }
/** Thin four-sided sheet, for roofing cut to a hip */
function cut(k: Kit, m: MatId, q: number[][], thick: number) {
  const c = [0, 1, 2].map((a) => q.reduce((v, p) => v + p[a], 0) / 4), T = q.map((p) => p.map((v, a) => v - c[a])), B = T.map((p) => [p[0], p[1] - thick, p[2]]), out: number[] = [], face = (...v: number[][]) => { for (const t of [[v[0], v[1], v[2]], [v[0], v[2], v[3]]]) for (const p of t) out.push(...p); };
  const up = (T[1][2] - T[0][2]) * (T[2][0] - T[0][0]) - (T[1][0] - T[0][0]) * (T[2][2] - T[0][2]) > 0, [t, b] = up ? [T, B] : [[...T].reverse(), [...B].reverse()]; face(t[0], t[1], t[2], t[3]); face(b[3], b[2], b[1], b[0]); for (let i = 0; i < 4; i++) { const n = (i + 1) % 4; face(t[n], t[i], b[i], b[n]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.computeVertexNormals(); k.geo(m, g, c[0], c[1], c[2]);
}
/** A hip roof over a rectangle, tiled in one continuous pattern per slope and made of pieces that break off. Overlapping roofs make their own valleys. */
function tiledHip(k: Kit, m: MatId, x0: number, x1: number, z0: number, z1: number, eave: number, pitch: number, over: number) {
  const W = x1 - x0 + 2 * over, D = z1 - z0 + 2 * over, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, run = Math.min(W, D) / 2, a = Math.atan(pitch), c = Math.cos(a), y = eave - over * pitch;
  for (const [th, len, far] of [[Math.PI / 2, D, W], [-Math.PI / 2, D, W], [0, W, D], [Math.PI, W, D]]) {
    const dx = Math.sin(th), dz = Math.cos(th), ox = cx - dx * far / 2, oz = cz - dz * far / 2, lim = (u: number) => Math.max(0, Math.min(run, len / 2 - Math.abs(u))) / c, n = Math.max(2, 2 * Math.round(len / 2.2)), w = len / n, at = (u: number, o: number, h: number) => [ox + u * dz + o * c * dx - h * Math.sin(a) * dx, y + o * Math.sin(a) + h * c, oz - u * dx + o * c * dz - h * Math.sin(a) * dz] as const;
    for (let i = 0; i < n; i++) { const u0 = -len / 2 + i * w, u1 = u0 + w, top = Math.max(lim(u0), lim(u1)), rows = Math.max(1, Math.round(top / 1.3));
      for (let j = 0; j < rows; j++) { const o0 = top * j / rows, o1 = top * (j + 1) / rows; let p: number[][] = [[u0, o0], [u1, o0], [u1, o1], [u0, o1]];
        // Clip to the slope's outline: o <= lim(u) on both sides
        for (const s of [-1, 1]) { const f = (q: number[]) => len / 2 + s * q[0] - q[1] * c, out: number[][] = []; p.forEach((q, e) => { const r = p[(e + 1) % p.length], fq = f(q), fr = f(r); if (fq >= -1e-6) out.push(q); if (fq * fr < -1e-9) { const t = fq / (fq - fr); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); } }); p = out; } if (p.length < 3) continue;
        const pos: number[] = [], t = 0.035, tri = (...v: number[][]) => v.forEach((q) => pos.push(...q)), up = (q: number[]) => [q[0], t, q[1]], dn = (q: number[]) => [q[0], 0, q[1]]; for (let e = 1; e < p.length - 1; e++) { tri(up(p[0]), up(p[e + 1]), up(p[e])); tri(dn(p[0]), dn(p[e]), dn(p[e + 1])); } p.forEach((q, e) => { const r = p[(e + 1) % p.length]; tri(dn(q), up(r), dn(r)); tri(dn(q), up(q), up(r)); });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); k.geo(m, g, ox, y, oz, { ry: th, rx: -a });
        const us = p.map((q) => q[0]), os = p.map((q) => q[1]), mu = p.reduce((v, q) => v + q[0], 0) / p.length, mo = p.reduce((v, q) => v + q[1], 0) / p.length, sq = p.length === 4 ? 0.98 : 0.6; k.collider((Math.max(...us) - Math.min(...us)) * sq, 0.08, (Math.max(...os) - Math.min(...os)) * sq, ...at(mu, mo, 0), { ry: th, rx: -a, solid: true }); } }
    for (let i = 0; i <= n; i++) { const u = Math.max(-len / 2 + 0.3, Math.min(len / 2 - 0.3, -len / 2 + i * w)), l = lim(u); if (l > 0.4) bar(k, 'wood', [...at(u, 0.05, -0.08)], [...at(u, l, -0.08)], 0.05, 0.14); }
    const f = (o: number, h: number, mat: MatId, bw: number, bh: number) => { const q = Math.ceil(len / 2.4); for (let i = 0; i < q; i++) bar(k, mat, [...at(-len / 2 + i * len / q, o, h)], [...at(-len / 2 + (i + 1) * len / q, o, h)], bw, bh); }; f(0.02, -0.1, HOME_LOOK.trim, 0.03, 0.2); f(-0.05, -0.03, HOME_LOOK.trim, 0.12, 0.11);
  }
  // Capping tiles along the ridge and hips, and the boards under them
  const long = D >= W, r = Math.abs(D - W) / 2, peak = y + run * pitch, A = long ? [cx, peak, cz - r] : [cx - r, peak, cz], B = long ? [cx, peak, cz + r] : [cx + r, peak, cz], cap = (p: number[], q: number[]) => { const L = Math.hypot(...p.map((v, i) => v - q[i])), n = Math.max(1, Math.round(L / 1.2)); for (let i = 0; i < n; i++) { const e = (t: number, h: number) => p.map((v, j) => v + (q[j] - v) * t + (j === 1 ? h : 0)); bar(k, m, e(i / n, 0.07), e((i + 1) / n, 0.07), 0.22, 0.09); bar(k, 'wood', e(i / n, -0.12), e((i + 1) / n, -0.12), 0.05, 0.18); } };
  if (r > 0.1) cap(A, B); for (const sx of [-1, 1]) for (const sz of [-1, 1]) cap([cx + sx * W / 2, y, cz + sz * D / 2], long ? (sz < 0 ? A : B) : sx < 0 ? A : B);
}
/** Rendered wall in panels, plastered inside, with sash windows and doors in its gaps. `out` is the side the weather is on. */
function rendered(k: Kit, ax: Axis, x: number, z: number, y: number, len: number, h: number, out: number, gaps: Gap[], panes: number[] = []) {
  const L = len / 2, n = Math.max(1, Math.round(len / 1.1)), us = [...Array.from({ length: n + 1 }, (_, i) => -L + i * len / n), ...gaps.flatMap((g) => [g.a, g.b])].sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i - 1] > 0.02), T = 0.2, o = -out * T / 2;
  for (let i = 1; i < us.length; i++) { const a = us[i - 1], b = us[i], g = gaps.find((q) => q.a < (a + b) / 2 && q.b > (a + b) / 2); for (const [lo, hi] of g ? [[0, g.lo], [g.hi, h]] : [[0, h / 2], [h / 2, h]]) if (hi - lo > 0.03) { put(k, HOME_LOOK.wall, ax, x, z, (a + b) / 2, y + (lo + hi) / 2, o + out * 0.02, b - a, hi - lo, T - 0.04, S); put(k, 'plaster', ax, x, z, (a + b) / 2, y + (lo + hi) / 2, o - out * (T / 2 - 0.01), b - a, hi - lo, 0.02); } }
  for (let i = 0; i < n; i++) put(k, HOME_LOOK.wall, ax, x, z, -L + (i + 0.5) * len / n, y - 0.17, out * 0.012, len / n, 0.34, 0.03); // render carried down over the slab edge
  gaps.forEach((g, i) => { const w = g.b - g.a, m = (g.a + g.b) / 2, hh = g.hi - g.lo, f = (u: number, v: number, fw: number, fh: number) => put(k, HOME_LOOK.trim, ax, x, z, u, y + v, o, fw, fh, 0.07); if (g.kind === 'open') return; f(m, g.hi - 0.025, w, 0.05); for (const u of [g.a + 0.025, g.b - 0.025]) f(u, g.lo + hh / 2, 0.05, hh);
    if (g.kind !== 'window') return; f(m, g.lo + 0.025, w, 0.05); put(k, HOME_LOOK.wall, ax, x, z, m, y + g.lo - 0.03, out * 0.03, w + 0.16, 0.06, 0.12); const q = panes[i] ?? 2; for (let j = 0; j < q; j++) { const u = g.a + (j + 0.5) * w / q; if (j) f(g.a + j * w / q, g.lo + hh / 2, 0.045, hh); put(k, 'pane', ax, x, z, u, y + g.lo + hh / 2, o, w / q - 0.02, hh - 0.04, 0.012, S); put(k, 'cloth', ax, x, z, u, y + g.lo + hh / 2, o - out * 0.13, w / q * 0.86, hh, 0.02); } });
}
/** The house in town, measured from street photos: a rendered post-war house with a tiled hip roof. Front at +z, the side street at +x. Rooms are invented. */
export function home(k: Kit, r: Rand) {
  const F = 0.28, H = 2.25, X = 4.6, Z = 7, R = 2.7, front = 6.3, back = -7, y = F, top = F + H, win = (c: number, w: number, lo = 0.72, hi = 2.05): Gap => ({ a: c - w / 2, b: c + w / 2, lo, hi, kind: 'window' }), door = (c: number, w = 0.9): Gap => ({ a: c - w / 2, b: c + w / 2, lo: 0, hi: 2.08, kind: 'door' }), wall = (ax: Axis, at: number, a: number, b: number, out: number, gaps: Gap[] = [], panes?: number[]) => { const c = (a + b) / 2, g = gaps.map((q) => ({ ...q, a: q.a - c, b: q.b - c })); if (ax === 'x') rendered(k, 'x', c, at, y, b - a, H, out, g, panes); else rendered(k, 'z', at, c, y, b - a, H, out, g, panes); };
  // Slab floor in tiles: the left wing, the middle, and the part that steps out to the side street
  for (const [x0, x1, z0, z1] of [[-X, -1.8, 5.2, Z], [-0.35, R, 5.2, front], [-X, R, back, 5.2], [R, X, back, 1]]) { const nx = Math.ceil((x1 - x0) / 2), nz = Math.ceil((z1 - z0) / 2); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.box('floor', (x1 - x0) / nx, 0.6, (z1 - z0) / nz, x0 + (i + 0.5) * (x1 - x0) / nx, F - 0.3, z0 + (j + 0.5) * (z1 - z0) / nz, S); }
  const lane = 1.65; wall('x', Z, -X, -1.8, 1, [win(-3.35, 1.75, 0.62, 1.95)], [2]); wall('z', -1.8, 5.2, Z, 1); wall('x', 5.2, -1.8, -0.35, 1, [door(-0.95, 0.76)]); wall('z', -0.35, 5.2, front, -1); wall('x', front, -0.35, R, 1);
  wall('z', R, 1, front, 1, [door(lane, 0.95), win(4.25, 3.1, 0.72, 2.08)], [1, 5]); wall('x', 1, R, X, 1); wall('z', X, back, 1, 1, [win(-0.1, 1.1), win(-4.6, 1.6)], [2, 2]); wall('x', back, -X, X, -1, [win(-2.6, 1.6), win(2.4, 1.6)]); wall('z', -X, back, Z, -1, [win(4.6, 1.2, 1, 2), door(lane, 0.95), win(-2.4, 1.5), win(-5.4, 0.8, 1.2, 2)], [2, 1, 2, 1]);
  k.box('white', 0.72, 2.02, 0.04, -0.95, y + 1.02, 5.1, S); // the side door in the recess stays shut
  // Rooms off a passage that runs from the porch door to the drive
  for (const [z, gaps] of [[lane + 0.75, [door(-2.8), door(1.2)]], [lane - 0.75, [door(-3.2), door(0.4)]]] as [number, Gap[]][]) partition(k, 'x', (R - X) / 2, z, y, R + X - 0.42, H, gaps.map((g) => ({ ...g, a: g.a - (R - X) / 2, b: g.b - (R - X) / 2 })));
  partition(k, 'z', -0.95, (lane + 0.8 + 5) / 2, y, 5 - lane - 0.85, H, []); partition(k, 'z', -1, (lane - 0.8 + back + 0.2) / 2, y, lane - 1 - back - 0.05, H, [door(1.8)]); partition(k, 'x', 1.85, -3, y, 5.4, H, [door(-1.6)]);
  for (const [x0, x1, z0, z1] of [[-X, R, back, 5.2], [R, X, back, 1], [-X, -1.8, 5.2, Z], [-0.35, R, 5.2, front]]) { const nx = Math.ceil((x1 - x0) / 2), nz = Math.ceil((z1 - z0) / 1.3); for (let j = 0; j <= nz; j++) k.box('wood', x1 - x0, 0.1, 0.05, (x0 + x1) / 2, top + 0.05, z0 + 0.05 + j * (z1 - z0 - 0.1) / nz); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.box('plaster', (x1 - x0) / nx, 0.02, (z1 - z0) / nz, x0 + (i + 0.5) * (x1 - x0) / nx, top - 0.01, z0 + (j + 0.5) * (z1 - z0) / nz, S); }
  const P = 0.42, tile = HOME_LOOK.roof; tiledHip(k, tile, -X, R, back, front, top + 0.1, P, 0.55); tiledHip(k, tile, -X, -1.8, 2.4, Z, top + 0.1, P, 0.55); tiledHip(k, tile, -0.4, X, back, 1, top + 0.095, P, 0.55);
  for (const [x, z] of [[-3.2, 7.28], [1.2, 6.58], [3.6, 1.28]]) k.box('white', x === -3.2 ? 2.8 : x === 1.2 ? 3 : 2, 0.02, 0.5, x, top - 0.09, z); k.box('white', 1.5, 0.02, 1.6, -1.05, top - 0.09, 6.0); // soffits
  // Chimney: a broad rendered stack standing proud of the front wall
  for (let i = 0; i < 8; i++) { const h = 4.55 / 8; k.box(HOME_LOOK.wall, 1.25, h, 0.62, 0.35, (i + 0.5) * h, front + 0.12, S); } k.box(HOME_LOOK.wall, 1.33, 0.07, 0.7, 0.35, 4.58, front + 0.12); k.cyl('steel', 0.1, 0.32, 0.35, 4.75, front + 0.12, 'y', 10); k.cyl('steel', 0.17, 0.05, 0.35, 4.93, front + 0.12, 'y', 10);
  // Grey canvas blind over the front window, on two arms
  { const a = [-3.35, y + 2.03, Z + 0.05], b = [-3.35, y + 0.78, Z + 0.62]; for (const [s, t, m] of [[0, 0.5, 'charcoal'], [0.5, 1, 'white']] as [number, number, MatId][]) for (const u of [-0.5, 0.5]) { const q = (v: number) => a.map((c, i) => c + (b[i] - c) * v + (i === 0 ? u * 0.98 : 0)); bar(k, m, q(s), q(t), 0.98, 0.012, S); } for (const u of [-0.97, 0.97]) bar(k, 'steel', [a[0] + u, y + 0.85, Z + 0.02], [b[0] + u, b[1], b[2]], 0.025, 0.025); }
  // Air conditioner in the recess, gas meter on the front, porch slab and step, solar panels, aerial
  k.box('white', 0.86, 0.62, 0.32, -1.12, 0.45, 5.62, S); k.box('concrete', 0.95, 0.14, 0.45, -1.12, 0.07, 5.62, S); k.box('dark', 0.42, 0.42, 0.012, -1.28, 0.45, 5.785); k.box('white', 0.2, 0.26, 0.2, 1.35, 0.55, front + 0.16); k.box('steel', 0.03, 0.55, 0.03, 1.5, 0.28, front + 0.12); k.box('steel', 0.03, 2.1, 0.03, 1.75, 1.3, front + 0.03);
  for (let i = 0; i < 3; i++) k.box('concrete', 2.6, 0.3, 1.98, R + 1.3, 0.02, 2 + i * 2, S); k.box('concrete', 1.1, 0.16, 1.2, R + 0.55, 0.2, lane, S); k.box('wood', 0.9, 2.05, 0.045, R - 0.66, y + 1.03, lane + 0.63);
  { const a = Math.atan(P), at = (o: number) => [-X - 0.55 + o * Math.cos(a), top + 0.1 - 0.55 * P + o * Math.sin(a) + 0.12] as const; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const [px, py] = at(1.35 + j * 1.66); k.box('glass', 1.62, 0.035, 0.98, px, py, -1.9 + i * 1.02, { rz: a, solid: true }); k.box('steel', 1.64, 0.02, 1.0, px, py - 0.025, -1.9 + i * 1.02, { rz: a }); } }
  { const ay = 4.05; k.box('steel', 0.04, 4, 0.04, -0.2, ay + 1.7, 4.4); k.box('steel', 0.03, 0.03, 1.4, -0.2, ay + 3.2, 4.4); k.box('steel', 1.5, 0.03, 0.03, -0.2, ay + 3.6, 4.4); for (let i = 0; i < 7; i++) k.box('steel', 0.02, 0.85, 0.02, -0.2, ay + 3.15, 3.75 + i * 0.21); }
  // Patio roof along the drive side at the back
  for (let i = 0; i < 9; i++) k.box('zinc', 2.7, 0.025, 1.08, -X - 1.3, 2.32, -6.3 + i * 1.09, { ...S, rz: 0.03 }); for (let i = 0; i < 4; i++) { k.box('white', 0.09, 2.27, 0.09, -X - 2.55, 1.13, -6.6 + i * 3.1, S); k.box('white', 2.6, 0.12, 0.06, -X - 1.3, 2.25, -6.6 + i * 3.1); } k.box('white', 0.06, 0.14, 9.7, -X - 2.6, 2.22, -1.95); for (let i = 0; i < 5; i++) k.box('concrete', 2.7, 0.2, 1.95, -X - 1.35, 0, -5.8 + i * 1.95, S);
  // Furniture
  const bed = (x: number, z: number, m: MatId) => { k.box('wood', 1.5, 0.25, 2, x, y + 0.16, z, S); k.box('cloth', 1.45, 0.2, 1.92, x, y + 0.36, z, S); k.box(m, 1.5, 0.06, 1.3, x, y + 0.48, z + 0.33); for (const s of [-1, 1]) k.box('cloth', 0.6, 0.12, 0.38, x + s * 0.36, y + 0.51, z - 0.7); };
  bed(-3.4, 4.2, 'blue'); bed(-3.4, -4.6, 'olive'); bed(3.2, -5, 'red'); k.box('wood', 1.6, 0.06, 0.9, 1, y + 0.74, -1.2, S); for (const a of [-0.7, 0.7]) for (const b of [-0.35, 0.35]) k.box('wood', 0.06, 0.72, 0.06, 1 + a, y + 0.36, -1.2 + b);
  k.box('charcoal', 0.85, 0.42, 1.9, -0.3, y + 0.21, 3.9, S); k.box('charcoal', 0.2, 0.45, 1.9, -0.65, y + 0.62, 3.9, S); k.box('dark', 0.05, 0.62, 1.1, 2.42, y + 0.95 - 0.3 * r(), 3.2); k.box('white', 0.6, 0.88, 2.6, 4.05, y + 0.44, -1.4, S); k.box('concrete', 0.62, 0.04, 2.62, 4.05, y + 0.9, -1.4); k.box('white', 0.7, 1.7, 0.7, 2.6, y + 0.85, -2.55, S);
}

/** Builds one farm building at the kit's current frame, ground at height 0. The caller wraps it in begin() and end(). */
export function farmBuilding(k: Kit, r: Rand, b: BuildingDef): void {
  if (b.kind === 'home') home(k, r); else if (b.kind === 'farmhouse') farmhouse(k, r); else if (b.kind === 'woolshed') woolshed(k, r); else if (b.kind === 'shed') shed(k, r); else if (b.kind === 'tankstand') tankstand(k, r); else if (b.kind === 'windmill') windmill(k);
}
