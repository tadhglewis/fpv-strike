import { MAPS, type MapDef, type P2 } from './maps';
import { cityPlan, footprints } from './maps-city';
import { farRoads, isMain, parksOf, riverOf, streetsOf, townOf } from './settlement';
import { DAMS } from './euroa-data';
import { TOWN } from './home-data';
import { surveyOf } from './survey';
import { Terrain } from './terrain';
import { frontAt, PLACES, RIVER, type Place } from './region';

// The paper map behind the mission screens. Drawn from the same numbers the world is built from, so what it shows is there when you fly.
/** Where the sheet sits: the metre at its middle, and pixels to a metre */
export interface View { x: number; z: number; k: number }
export interface Pin { x: number; y: number; /** Where it really is, when pins had to be moved apart */ ax: number; ay: number }

/** Fit places into a sheet of w by h pixels, `pad` pixels clear of its edges. */
export function frame(pts: P2[], w: number, h: number, pad: number, least = 620): View {
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), k = Math.min((w - pad * 2) / Math.max(1, x1 - x0), (h - pad * 2) / Math.max(1, z1 - z0), Math.min(w, h) / least); return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k };
}
/** Push pins apart until none touch, keeping them inside the sheet. */
export function spread(pts: [number, number][], w: number, h: number, gap: number, edge = gap * 0.7): Pin[] {
  const o = pts.map(([x, y]): Pin => ({ x, y, ax: x, ay: y }));
  for (let n = 0; n < 200; n++) { let moved = false;
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) { const a = o[i], b = o[j]; let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= gap - 0.01) continue; if (d < 0.01) { dx = Math.cos(j * 2.4); dy = Math.sin(j * 2.4); d = 1; } const s = (gap - Math.min(d, gap)) / 2 / d + 0.001; a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s; moved = true; }
    for (const p of o) { p.x = Math.max(edge, Math.min(w - edge, p.x)); p.y = Math.max(edge, Math.min(h - edge, p.y)); } if (!moved) break; }
  return o;
}

const INK = '236,231,216';
/** Size a canvas to its box at the screen's own resolution, and hand back a context in CSS pixels. */
export function sheet(c: HTMLCanvasElement, w: number, h: number) { const d = Math.min(3, window.devicePixelRatio || 1); c.width = Math.round(w * d); c.height = Math.round(h * d); const g = c.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); return g; }

const cache = new Map<string, HTMLCanvasElement>();
/** Draw a map. `plain` leaves out trenches and craters, for the flying side. */
export function drawMap(c: HTMLCanvasElement, id: string, w: number, h: number, view: View, plain = false) {
  const g = sheet(c, w, h), key = [id, w, h, view.x, view.z, view.k, plain, c.width, !!surveyOf(id)].join(); let done = cache.get(key);
  if (!done) { done = document.createElement('canvas'); paint(sheet(done, w, h), MAPS[id], w, h, view, plain); if (cache.size > 14) cache.delete(cache.keys().next().value!); cache.set(key, done); }
  g.drawImage(done, 0, 0, w, h);
}

/** The whole region, or part of it, as a finished sheet. The caller lays sheets over each other to move across it. */
export function regionSheet(w: number, h: number, view: View, plain = false): HTMLCanvasElement {
  const key = ['region', w, h, view.x, view.z, view.k, plain, window.devicePixelRatio].join(); let done = cache.get(key);
  if (!done) { done = document.createElement('canvas'); paint(sheet(done, w, h), null, w, h, view, plain); if (cache.size > 14) cache.delete(cache.keys().next().value!); cache.set(key, done); } return done;
}
/** Ground for a city whose map is not there yet */
const BLANK: MapDef = { id: 'blank', name: '', blurb: '', seed: 83, hills: 10, rim: 0, forest: 0.12, pine: 0.2, dryness: 0.4, craters: [], pad: { x: 0, z: 700, yaw: 0 }, roads: [], trenches: [], buildings: [], flats: [], poles: [] };
/** The terrain's own formulas, without building the ground */
const formulas = (map: MapDef) => Object.assign(Object.create(Terrain.prototype) as Terrain, { map, survey: map.survey ? surveyOf(map.id) : undefined });
/** Several maps as one ground: each its own, melting into the next where they meet. */
function country(): { base(x: number, z: number): number; forestAt(x: number, z: number): number; field(x: number, z: number): { kind: number; edge: number } } {
  const T = PLACES.map((p) => formulas({ ...(p.map ?? BLANK), rim: 0 })), near = (z: number): [number, number] => { for (let i = 1; i < PLACES.length; i++) { const t = (PLACES[i].south + 260 - z) / 520; if (t < 1) return [i - 1, Math.max(0, t) ** 2 * (3 - 2 * Math.max(0, t))]; } return [PLACES.length - 1, 0]; };
  const mix = (z: number, f: (t: Terrain, p: Place) => number) => { const [i, t] = near(z), a = f(T[i], PLACES[i]); return t ? a + (f(T[i + 1], PLACES[i + 1]) - a) * t : a; };
  return { base: (x, z) => mix(z, (t, p) => t.base(x - p.x, z - p.z)), forestAt: (x, z) => mix(z, (t, p) => t.forestAt(x - p.x, z - p.z)), field: (x, z) => { const [i, t] = near(z), n = t > 0.5 ? i + 1 : i, f = T[n].field(x - PLACES[n].x, z - PLACES[n].z); return { kind: f.kind, edge: f.edge * Math.abs(2 * t - 1) }; } };
}

/** One map, or the region when there is none given */
function paint(g: CanvasRenderingContext2D, only: MapDef | null, w: number, h: number, V: View, plain: boolean) {
  const X = (x: number) => (x - V.x) * V.k + w / 2, Y = (z: number) => (z - V.z) * V.k + h / 2, ux = (px: number) => (px - w / 2) / V.k + V.x, uz = (py: number) => (py - h / 2) / V.k + V.z;
  const T = only ? formulas(only) : country(), relief = !only?.survey || !!surveyOf(only.id), wild = !only?.survey, far = V.k < 0.24;
  const S = 4, nx = Math.ceil(w / S) + 2, ny = Math.ceil(h / S) + 2, H = new Float32Array(nx * ny); if (relief) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = T.base(ux(i * S), uz(j * S));
  // Paper: hill shade, fields and woods
  const im = new ImageData(nx, ny), px = im.data; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * nx + i, l = H[a - (i ? 1 : 0)], u = H[a - (j ? nx : 0)], s = Math.max(-1, Math.min(1, ((H[a] - l) + (H[a] - u)) * V.k * 1.5)); let r = 40, gg = 44, b = 32;
    if (wild) { const x = ux(i * S), z = uz(j * S), wood = T.forestAt(x, z), f = T.field(x, z), t = [5, 9, 2, -3, 0][f.kind] * (1 - wood) * Math.min(1, f.edge * V.k / 5); r += t * 1.2; gg += t; b += t * 0.4; r -= wood * 12; gg -= wood * 2; b -= wood * 9; }
    r += s * 15; gg += s * 15; b += s * 12; px.set([r, gg, b, 255], a * 4);
  }
  const q = document.createElement('canvas'); q.width = nx; q.height = ny; q.getContext('2d')!.putImageData(im, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(q, 0, 0, nx * S, ny * S);
  g.lineCap = g.lineJoin = 'round';
  // Woods as small tree marks on a jittered grid
  if (wild) { const st = 9; g.fillStyle = 'rgba(128,146,96,.28)'; g.beginPath(); for (let j = 0; j * st < h + st; j++) for (let i = 0; i * st < w + st; i++) { const r = Math.sin(i * 127.1 + j * 311.7) * 43758.5, a = r - Math.floor(r), x = i * st + a * 6, y = j * st + (a * 7 % 1) * 6; if (T.forestAt(ux(x), uz(y)) < 0.5) continue; const R = 1.6 + a * 1.3; g.moveTo(x + R, y); g.arc(x, y, R, 0, 7); } g.fill(); }
  // Height lines
  if (relief) { const step = far ? 15 : !only || only.hills > 24 || only.survey ? 10 : 5, lo = Math.floor(Math.min(...minmax(H)) / step), hi = Math.ceil(minmax(H)[1] / step); for (let n = lo; n <= hi; n++) { g.strokeStyle = `rgba(${INK},${n % 4 ? 0.13 : 0.26})`; g.lineWidth = 1; g.beginPath(); level(g, H, nx, ny, S, n * step + 0.013); g.stroke(); } }
  // Grid, 200 m squares, or a kilometre from far off
  const G = far ? 1000 : 200; g.lineWidth = 1; g.strokeStyle = `rgba(${INK},.07)`; g.beginPath(); for (let x = Math.ceil(ux(0) / G) * G; X(x) < w; x += G) { const p = Math.round(X(x)) + 0.5; g.moveTo(p, 0); g.lineTo(p, h); } for (let z = Math.ceil(uz(0) / G) * G; Y(z) < h; z += G) { const p = Math.round(Y(z)) + 0.5; g.moveTo(0, p); g.lineTo(w, p); } g.stroke();
  // Built-up ground, softly edged, over the fields and woods it has replaced
  const parts = only ? [{ map: only, x: 0, z: 0, south: 1e9, north: -1e9 }] : PLACES.filter((p) => p.map).map((p) => ({ ...p, map: p.map! })); if (wild) {
    const M = 2, mx = Math.ceil(w / M) + 1, my = Math.ceil(h / M) + 1, b = new ImageData(mx, my), towns = parts.map((p) => ({ ...p, t: townOf(p.map) })), thick = far ? 0.94 : 0.5; for (let j = 0; j < my; j++) { const z = uz(j * M), near = towns.filter((p) => z < p.south + 300 && z > p.north - 300); for (let i = 0; i < mx; i++) { const x = ux(i * M); let a = 0, c = 0; for (const p of near) { const q = p.t.area(x - p.x, z - p.z); if (q > a) { a = q; c = p.t.core(x - p.x, z - p.z); } } if (a > 0) b.data.set([112 - c * 30, 105 - c * 29, 86 - c * 25, a * thick * 255], (j * mx + i) * 4); } }
    const q = document.createElement('canvas'); q.width = mx; q.height = my; q.getContext('2d')!.putImageData(b, 0, 0); g.drawImage(q, 0, 0, mx * M, my * M);
    for (const p of parts) for (const k of parksOf(p.map)) { g.beginPath(); k.forEach((q, i) => i ? g.lineTo(X(q[0] + p.x), Y(q[1] + p.z)) : g.moveTo(X(q[0] + p.x), Y(q[1] + p.z))); g.closePath(); g.fillStyle = '#4c5d3c'; g.fill(); }
  }
  // One river, whichever map it runs through
  const water = only ? riverOf(only) : { pts: RIVER, w: riverOf(PLACES[2].map)?.w ?? 46 }; if (water) { const r = water.pts.map((p): [number, number] => [X(p[0]), Y(p[1])]); for (const [c, d] of [['rgba(16,18,13,.55)', 2.4], ['#436470', 0]] as const) { g.strokeStyle = c; g.lineWidth = Math.max(far ? 4.5 : 4, water.w * V.k) + d; curve(g, r); g.stroke(); } }
  if (!far) for (const p of parts) { const r = riverOf(p.map); if (r) { g.beginPath(); r.banks.forEach((q, i) => i ? g.lineTo(X(q[0] + p.x), Y(q[1] + p.z)) : g.moveTo(X(q[0] + p.x), Y(q[1] + p.z))); g.closePath(); g.fillStyle = '#436470'; g.fill(); } }
  if (only) return things(g, only, w, h, V, plain, 0, 0);
  // Each map's own things, kept to its own stretch so the roads run through
  for (const p of parts) { const t = p.map.city ? -5 : Y(p.north), b = Y(p.south + (p.map.city ? 450 : 0)); /* a city spills over its edge */ if (b < -20 || t > h + 20) continue; g.save(); g.beginPath(); g.rect(-5, t - 0.6, w + 10, b - t + 1.2); g.clip(); things(g, plain ? Object.values(MAPS).find((m) => m.peace && m.roads === p.map.roads) ?? p.map : p.map, w, h, V, plain, p.x, p.z, true, p.south - p.z); g.restore(); }
}
/** A smooth line through points already in pixels. Handles stay within a third of their own stretch, so close points next to far ones do not fold it. */
function curve(g: CanvasRenderingContext2D, p: [number, number][]) { g.beginPath(); p.forEach((q, i) => { if (!i) return g.moveTo(q[0], q[1]); const a = p[Math.max(0, i - 2)], b = p[i - 1], d = p[Math.min(p.length - 1, i + 1)], most = Math.hypot(q[0] - b[0], q[1] - b[1]) / 3, arm = (u: number, v: number) => { const L = Math.hypot(u, v) / 6, s = L > most ? most / L / 6 : 1 / 6; return [u * s, v * s]; }, m = arm(q[0] - a[0], q[1] - a[1]), n = arm(d[0] - b[0], d[1] - b[1]); g.bezierCurveTo(b[0] + m[0], b[1] + m[1], q[0] - n[0], q[1] - n[1], q[0], q[1]); }); }
/** Roads, buildings, trenches and the pad of one map, moved by ox, oz */
function things(g: CanvasRenderingContext2D, map: MapDef, w: number, h: number, V: View, plain: boolean, ox: number, oz: number, region = false, south = 1e9) {
  const X = (x: number) => (x + ox - V.x) * V.k + w / 2, Y = (z: number) => (z + oz - V.z) * V.k + h / 2, far = V.k < 0.24; g.lineCap = g.lineJoin = 'round';
  const path = (pts: P2[], shut = false) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); if (shut) g.closePath(); };
  const smooth = (pts: P2[]) => map.survey ? path(pts) : curve(g, pts.map((p) => [X(p[0]), Y(p[1])]));
  if (map.id === 'euroa') for (const d of DAMS) { path(d, true); g.fillStyle = '#3c545c'; g.fill(); }
  for (const f of map.flats) if (f.gravel && !map.survey) { g.fillStyle = `rgba(${INK},.07)`; g.beginPath(); g.arc(X(f.x), Y(f.z), f.r * V.k, 0, 7); g.fill(); }
  const city = !!map.city, roads = far || region ? farRoads(map, ox, oz, south) : map.roads.filter((r) => !r.laid).map((r) => ({ pts: r.pts, w: r.width, rank: 1, paved: r.paved, through: false }));
  // Footprints go under the streets, so blocks read as blocks
  const plan = city ? cityPlan(map) : null; if (plan && V.k > 0.09) for (const b of plan.buildings) for (const f of footprints(b)) { const x = X(f.x), y = Y(f.z), a = Math.max(1, f.w * V.k), d = Math.max(1, f.d * V.k); if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue; g.save(); g.translate(x, y); g.rotate(-f.yaw); g.fillStyle = far ? 'rgba(38,35,25,.3)' : b.war > 0.55 && !plain ? '#7d7664' : b.h > 60 ? '#ece4c8' : b.h > 24 ? '#cfc6a8' : '#aaa288'; g.fillRect(-a / 2, -d / 2, a, d); g.restore(); }
  const stroke = (pts: P2[], c: string, t: number) => { smooth(pts); g.strokeStyle = c; g.lineWidth = t; g.stroke(); };
  if (city) for (const s of streetsOf(map)) if (!far || (V.k > 0.09 && !isMain(s))) { if (far) stroke(s.pts, 'rgba(236,231,216,.05)', 1); else stroke(s.pts, isMain(s) ? '#b3aa8c' : '#857e69', Math.max(1, s.w * V.k)); }
  // Wide roads last. Casings all go down first, so crossings stay open
  const wide = (r: { w: number; rank: number; paved: boolean; through?: boolean }) => far ? r.through ? 3.2 : city ? r.rank > 1 ? 2.3 : r.rank ? 1.7 : 1.1 : r.paved ? 2.6 : 1.3 : Math.max(r.paved ? 2.6 : 1.5, r.w * V.k * 0.9), drawn = roads.filter((r) => far || !city || !r.through || !region).sort((a, b) => wide(a) - wide(b)); for (const r of drawn) if (!('soft' in r && r.soft)) stroke(r.pts, 'rgba(16,18,13,.62)', wide(r) + 2);
  g.lineCap = 'butt'; for (const r of drawn) if ('soft' in r && r.soft) { const p = r.pts, n = p.length - 1; for (let i = 0; i < n; i++) { const a = Math.min(1, (i + 0.5) / 9, (n - i - 0.5) / 9); g.strokeStyle = `rgba(196,186,154,${(a * 0.75).toFixed(2)})`; g.lineWidth = wide(r) * (0.6 + a * 0.4); g.beginPath(); g.moveTo(X(p[i][0]), Y(p[i][1])); g.lineTo(X(p[i + 1][0]), Y(p[i + 1][1])); g.stroke(); } } g.lineCap = 'round';
  for (const r of drawn) if (!('soft' in r && r.soft)) stroke(r.pts, r.through ? '#d6cba6' : r.paved ? '#b9af90' : '#857e65', wide(r));
  if (!plain) {
    g.fillStyle = 'rgba(14,16,11,.35)'; for (const q of map.craters) for (let i = 0; i < q.n; i++) { const a = i * 2.4, r = q.r * Math.sqrt((i + 0.5) / q.n); g.beginPath(); g.arc(X(q.x + Math.cos(a) * r), Y(q.z + Math.sin(a) * r), Math.max(far ? 0.5 : 0.9, 2.6 * V.k), 0, 7); g.fill(); }
    for (const t of map.trenches) { path(t.pts); g.strokeStyle = 'rgba(16,18,13,.8)'; g.lineWidth = far ? 2.6 : 4; g.stroke(); path(t.pts); g.strokeStyle = '#cfc6a6'; g.lineWidth = far ? 1.2 : 1.6; g.stroke(); if (far) continue; g.lineWidth = 1.4; g.beginPath(); for (let i = 1; i < t.pts.length; i++) { const a = t.pts[i - 1], b = t.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) * V.k, n = Math.max(1, Math.round(L / 7)); for (let k = 0; k < n; k++) { const f = (k + 0.5) / n, x = X(a[0] + (b[0] - a[0]) * f), y = Y(a[1] + (b[1] - a[1]) * f), nxx = -(b[1] - a[1]) * V.k / L, nyy = (b[0] - a[0]) * V.k / L; g.moveTo(x, y); g.lineTo(x - nxx * 4, y - nyy * 4); } } g.stroke(); }
  }
  g.fillStyle = '#d2c9ab'; g.strokeStyle = 'rgba(16,18,13,.8)'; g.lineWidth = 1;
  if (map.id === 'home') for (const b of TOWN) { if (Math.abs(X(b.r[0]) - w / 2) > w / 2 + 20 || Math.abs(Y(b.r[1]) - h / 2) > h / 2 + 20) continue; path(b.p, true); g.fillStyle = '#98917a'; g.fill(); }
  if (!(city && far)) for (const b of map.buildings) { const s = Math.max(1, (far ? 2.4 : city ? 1 : 5.5) / ((b.w ?? 11) * V.k)), a = (b.w ?? 11) * s * V.k, d = (b.d ?? b.w ?? 9) * s * V.k; g.save(); g.translate(X(b.x), Y(b.z)); if (b.kind === 'tank') { g.beginPath(); g.arc(0, 0, a / 2, 0, 7); } else { g.rotate(-b.yaw); g.beginPath(); g.rect(-a / 2, -d / 2, a, d); } g.stroke(); g.fillStyle = b.kind === 'ruin' && !plain ? '#8c8570' : '#d2c9ab'; g.fill(); g.restore(); }
  if (!ox && !oz && !region) drawPad(g, X(map.pad.x), Y(map.pad.z));
}
const minmax = (H: Float32Array) => { let a = Infinity, b = -Infinity; for (const v of H) { if (v < a) a = v; if (v > b) b = v; } return [a, b] as const; };
/** Trace the line where the grid crosses a height. */
function level(g: CanvasRenderingContext2D, H: Float32Array, nx: number, ny: number, S: number, v: number) {
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i + 1], d = H[(j + 1) * nx + i]; if ((a > v) === (b > v) && (b > v) === (c > v) && (c > v) === (d > v)) continue; let on = false;
    const cut = (p: number, q: number, x0: number, y0: number, x1: number, y1: number) => { if ((p > v) === (q > v)) return; const t = (v - p) / (q - p), x = (x0 + (x1 - x0) * t) * S, y = (y0 + (y1 - y0) * t) * S; if (on) g.lineTo(x, y); else g.moveTo(x, y); on = !on; }; cut(a, b, i, j, i + 1, j); cut(b, c, i + 1, j, i + 1, j + 1); cut(c, d, i + 1, j + 1, i, j + 1); cut(d, a, i, j + 1, i, j); }
}

/** A course seen from above, over the ground it is set on: its line through the gates, start first. */
export function drawTrack(c: HTMLCanvasElement, map: string, w: number, h: number, gates: { x: number; z: number }[], loop: boolean, bright = false) {
  const pts = gates.map((q): P2 => [q.x, q.z]), V = frame(pts, w, h, Math.min(w, h) * 0.16, 70); drawMap(c, map, w, h, V, true); if (pts.length < 2) return;
  const g = c.getContext('2d')!, P = pts.map(([x, z]) => [(x - V.x) * V.k + w / 2, (z - V.z) * V.k + h / 2]), n = P.length, at = (i: number) => loop ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]; g.fillStyle = 'rgba(18,20,15,.45)'; g.fillRect(0, 0, w, h); g.setLineDash([]);
  g.lineCap = g.lineJoin = 'round'; const line = () => { g.beginPath(); g.moveTo(P[0][0], P[0][1]); for (let i = 0; i < (loop ? n : n - 1); i++) { const a = at(i - 1), b = at(i), d = at(i + 1), e = at(i + 2); g.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, d[0], d[1]); } };
  line(); g.strokeStyle = 'rgba(12,14,10,.7)'; g.lineWidth = 6; g.stroke(); line(); g.strokeStyle = bright ? '#e9b44c' : '#d9d1b6'; g.lineWidth = 2.4; g.stroke();
  P.forEach(([x, y], i) => { const a = at(i - 1), b = at(i + 1), t = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2, r = i ? 4 : 8; for (const [col, l] of [['rgba(12,14,10,.8)', 2.6], ['#ece7d8', 0]] as const) { g.strokeStyle = col; g.lineWidth = (i ? 2 : 3.4) + l; g.beginPath(); g.moveTo(x - Math.cos(t) * r, y - Math.sin(t) * r); g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r); g.stroke(); } });
}

const OURS = '159,196,138', THEIRS = '255,122,92';
/** Who holds what: their ground hatched in red, ours left clear, and the front between them. `was` lights up the ground taken since then. */
export function drawFront(g: CanvasRenderingContext2D, w: number, h: number, V: View, level: number, was = level, glow = 0) {
  type L = [number, number][]; const line = (l: number): L => frontAt(l).map(([x, z]) => [(x - V.x) * V.k + w / 2, (z - V.z) * V.k + h / 2]), P = line(level), side = (p: L, up: boolean) => { curve(g, p); const y = up ? Math.min(-40, ...p.map((q) => q[1] - 40)) : Math.max(h + 40, ...p.map((q) => q[1] + 40)); g.lineTo(p[p.length - 1][0], y); g.lineTo(p[0][0], y); g.closePath(); };
  g.save(); g.lineJoin = 'round'; g.setLineDash([]); g.save(); side(P, true); g.clip(); g.fillStyle = 'rgba(128,44,28,.19)'; g.fillRect(0, 0, w, h); g.strokeStyle = `rgba(${THEIRS},.12)`; g.lineWidth = 1.5; g.beginPath(); for (let x = -h; x < w; x += 11) { g.moveTo(x, h); g.lineTo(x + h, 0); } g.stroke(); g.restore();
  side(P, false); g.fillStyle = `rgba(${OURS},.09)`; g.fill();
  if (glow > 0.01 && was < level) { g.save(); side(P, false); g.clip(); side(line(was), true); g.fillStyle = `rgba(${OURS},${0.42 * glow})`; g.fill(); g.restore(); }
  for (const [c, t, y] of [['rgba(14,16,11,.85)', 7, 0], [`rgb(${THEIRS})`, 2, -1.6], [`rgb(${OURS})`, 2.6, 1.6]] as const) { g.save(); g.translate(0, y); curve(g, P); g.strokeStyle = c; g.lineWidth = t; g.stroke(); g.restore(); } g.restore();
}
/** Ground behind our line that they still hold */
export function drawPocket(g: CanvasRenderingContext2D, x: number, y: number, r: number) { g.setLineDash([]); g.fillStyle = 'rgba(128,38,24,.42)'; g.strokeStyle = `rgba(${THEIRS},.75)`; g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); }
/** The launch pad */
export function drawPad(g: CanvasRenderingContext2D, x: number, y: number) {
  g.save(); g.translate(x, y); g.fillStyle = '#ece7d8'; g.strokeStyle = 'rgba(16,18,13,.85)'; g.setLineDash([]); g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.stroke(); g.fill(); g.strokeStyle = '#1b1e15'; g.lineWidth = 2; g.lineCap = 'butt'; g.beginPath(); g.moveTo(-3, -4.5); g.lineTo(-3, 4.5); g.moveTo(3, -4.5); g.lineTo(3, 4.5); g.moveTo(-3, 0); g.lineTo(3, 0); g.stroke(); g.restore();
}
/** A place name, on the map itself */
export function drawName(g: CanvasRenderingContext2D, t: string, x: number, y: number, size = 17, align: CanvasTextAlign = 'center') { g.font = `700 ${size}px ${getComputedStyle(document.documentElement).getPropertyValue('--cond') || 'sans-serif'}`; g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(16,18,13,.85)'; g.strokeText(t, x, y); g.fillStyle = '#ece7d8'; g.fillText(t, x, y); }
