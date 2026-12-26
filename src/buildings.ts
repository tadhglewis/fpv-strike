import * as THREE from 'three';
import { Kit, type MatId } from './kit';
import { rng, type Rand } from './noise';
import type { BuildingDef, MapDef, P2 } from './maps';
import type { Terrain } from './terrain';
import { farmBuilding, type FarmKind } from './farm';
import { DAMS } from './euroa-data';
import { townWorks } from './town';

interface Hole { a: number; b: number; lo: number; hi: number; glass?: boolean }
const T = 0.32;

/** Wall along local x (or z) with real openings you can fly through. */
function wall(k: Kit, mat: MatId, len: number, h: number, holes: Hole[], x: number, y: number, z: number, along: 'x' | 'z', r: Rand, ruin = 0) {
  const seg = (a: number, b: number, lo: number, hi: number) => {
    if (b - a < 0.02 || hi - lo < 0.02) return;
    const m = (a + b) / 2, w = b - a; if (along === 'x') k.box(mat, w, hi - lo, T, x + m, y + (lo + hi) / 2, z, { solid: true }); else k.box(mat, T, hi - lo, w, x, y + (lo + hi) / 2, z + m, { solid: true });
  };
  const top = (m: number) => ruin ? Math.max(0.5, h * (1 - ruin * (0.25 + 0.75 * Math.abs(Math.sin(m * 1.7 + x + z * 3))) * (0.5 + r() * 0.8))) : h;
  const col = (a: number, b: number, lo: number, hi: number) => {
    if (!ruin) return seg(a, b, lo, hi);
    for (let q = a; q < b - 0.01; q += 0.45) { const e = Math.min(b, q + 0.45); seg(q, e, lo, Math.min(hi, top((q + e) / 2))); }
  };
  let c = -len / 2;
  for (const o of [...holes].sort((p, q) => p.a - q.a)) {
    col(c, o.a, 0, h); col(o.a, o.b, 0, o.lo); col(o.a, o.b, o.hi, h); c = o.b;
    const m = (o.a + o.b) / 2, w = o.b - o.a, hh = o.hi - o.lo, f = (ww: number, hhh: number, dx: number, dy: number, mt: MatId = 'white', t = 0.07) => along === 'x' ? k.box(mt, ww, hhh, t, x + m + dx, y + o.lo + hh / 2 + dy, z) : k.box(mt, t, hhh, ww, x, y + o.lo + hh / 2 + dy, z + m + dx);
    if (!ruin) { f(0.07, hh, -w / 2, 0); f(0.07, hh, w / 2, 0); f(w, 0.07, 0, hh / 2); if (o.lo > 0.1) { f(w + 0.2, 0.07, 0, -hh / 2, 'concrete', T + 0.16); } }
    if (o.glass && !ruin) { f(w, hh, 0, 0, 'glass', 0.02); f(0.05, hh, 0, 0); f(w, 0.05, 0, hh * 0.12); if (along === 'x') k.collider(w, hh, 0.06, x + m, y + o.lo + hh / 2, z, { solid: 'glass' }); else k.collider(0.06, hh, w, x, y + o.lo + hh / 2, z + m, { solid: 'glass' }); }
  }
  col(c, len / 2, 0, h);
}

function gable(k: Kit, mat: MatId, w: number, rise: number, x: number, y: number, z: number) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false }); g.translate(0, 0, -T / 2); g.rotateY(Math.PI / 2); k.geo(mat, g, x, y, z);
  for (let i = 0; i < 4; i++) k.collider(T, rise / 4, w * (1 - (i + 0.5) / 4), x, y + rise * (i + 0.5) / 4, z, { solid: true });
}
/** Two pitched slabs, ridge along x. */
function roof(k: Kit, mat: MatId, L: number, W: number, rise: number, y: number, over = 0.5, skip: (i: number, side: number) => boolean = () => false, n = 1) {
  const a = Math.atan2(rise, W / 2), s = Math.hypot(rise, W / 2) + over, seg = (L + over * 2) / n;
  for (const d of [-1, 1]) for (let i = 0; i < n; i++) if (!skip(i, d)) k.box(mat, seg, 0.14, s, -(L + over * 2) / 2 + seg * (i + 0.5), y + rise - (s / 2) * Math.sin(a) + 0.09, d * (s / 2) * Math.cos(a), { rx: d * a, solid: true });
}
function rubble(k: Kit, mat: MatId, n: number, x: number, z: number, rad: number, r: Rand) {
  for (let i = 0; i < n; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * rad, s = 0.12 + r() * r() * 0.7; k.box(r() < 0.25 ? 'concrete' : mat, s, s * 0.6, s * (0.6 + r()), x + Math.cos(a) * q, 0.08 + (1 - q / rad) * 0.5 * r(), z + Math.sin(a) * q, { rx: r() * 3, ry: r() * 3, rz: r() * 3 }); }
  k.collider(rad * 1.1, 0.5, rad * 1.1, x, 0.15, z, { solid: 'rubble' });
}

function house(k: Kit, r: Rand, ruined: boolean) {
  const w = 9.5 + r() * 2.5, d = 7 + r() * 1.4, h = 2.9, rise = 2.5 + r() * 0.8, m: MatId = r() < 0.5 ? 'plaster' : 'brick', ruin = ruined ? 0.75 : 0, rm: MatId = r() < 0.55 ? 'tiles' : 'slate';
  const win = (c: number, broken = r() < 0.35): Hole => ({ a: c - 0.6, b: c + 0.6, lo: 0.85, hi: 2.2, glass: !broken });
  k.box('concrete', w + 0.3, 1.2, d + 0.3, 0, -0.35, 0, { solid: true }); const y = 0.25;
  wall(k, m, w, h, [win(-w * 0.32), { a: -0.55, b: 0.55, lo: 0, hi: 2.15 }, win(w * 0.32)], 0, y, d / 2, 'x', r, ruin);
  wall(k, m, w, h, [win(-w * 0.3), win(0), win(w * 0.3)], 0, y, -d / 2, 'x', r, ruin);
  wall(k, m, d - T, h, [win(0)], -w / 2, y, 0, 'z', r, ruin); wall(k, m, d - T, h, [win(-d * 0.22), win(d * 0.22)], w / 2, y, 0, 'z', r, ruin);
  wall(k, 'plaster', d - T, h, [{ a: -0.6, b: 0.6, lo: 0, hi: 2.2 }], w * 0.12, y, 0, 'z', r, ruin * 0.9);
  k.box('floor', w - 0.4, 0.06, d - 0.4, 0, y + 0.01, 0);
  if (!ruined) {
    gable(k, m, d, rise, -w / 2 + T / 2, y + h, 0); gable(k, m, d, rise, w / 2 - T / 2, y + h, 0); roof(k, rm, w, d, rise, y + h);
    k.box('wood', w, 0.12, d, 0, y + h + 0.02, 0, { solid: true }); k.box('brick', 0.55, 1.7, 0.55, w * 0.24, y + h + rise + 0.1, d * 0.12, { solid: true });
    if (r() < 0.6) { k.box(rm, 2.4, 0.09, 1.7, 0, y + 2.65, d / 2 + 0.8, { rx: 0.2, solid: true }); k.box('wood', 0.11, 2.5, 0.11, -1, y + 1.2, d / 2 + 1.45); k.box('wood', 0.11, 2.5, 0.11, 1, y + 1.2, d / 2 + 1.45); }
  } else {
    if (r() < 0.6) { gable(k, m, d, rise, -w / 2 + T / 2, y + h, 0); }
    roof(k, rm, w, d, rise, y + h, 0.4, (i, s) => (i > 1 || hashy(i, s, w) < 0.4), 7);
    for (let i = 0; i < 6; i++) { const a = Math.atan2(rise, d / 2); for (const s of [-1, 1]) if (r() < 0.75) k.box('wood', 0.12, 0.16, Math.hypot(rise, d / 2), -w / 2 + (i + 0.5) * w / 6, y + h + rise / 2, s * d / 4, { rx: s * a }); }
    rubble(k, m, 90, w * 0.3, d * 0.35, 3.4, r); rubble(k, m, 70, -w * 0.1, -d * 0.55, 2.8, r); rubble(k, m, 40, w * 0.2, 0, 2.4, r);
  }
}
const hashy = (a: number, b: number, c: number) => Math.abs(Math.sin(a * 12.9 + b * 78.2 + c * 37.7) * 43758.5) % 1;

/** A modern family house: two storeys, a garage, a tiled or flat roof. `hurt` is the same house after a shell came through the roof. */
function villa(k: Kit, r: Rand, w: number, d: number, hurt: boolean) {
  const h = 2.75, m = (['render', 'cream', 'white', 'brick', 'render', 'blue', 'stucco', 'charcoal'] as MatId[])[Math.floor(r() * 8)], up: MatId = r() < 0.35 ? (r() < 0.5 ? 'deck' : 'charcoal') : m, flat = r() < 0.3, rm: MatId = r() < 0.65 ? 'tiles' : 'slate', ruin = hurt ? 0.8 : 0;
  const win = (c: number, ww = 1.5, lo = 0.8, hi = 2.25): Hole => ({ a: c - ww / 2, b: c + ww / 2, lo, hi, glass: !hurt || r() < 0.2 }), y = 0.2, y2 = y + h + 0.25; k.box('concrete', w + 0.2, 1, d + 0.2, 0, -0.32, 0, { solid: true });
  wall(k, m, w, h, [win(-w * 0.3, 2.2, 0.5), { a: -0.5, b: 0.5, lo: 0, hi: 2.15 }, win(w * 0.3)], 0, y, d / 2, 'x', r, ruin * 0.25); wall(k, m, w, h, [win(-w * 0.26, 3.2, 0.05, 2.3), win(w * 0.12), win(w * 0.36, 1)], 0, y, -d / 2, 'x', r, ruin * 0.25); for (const s of [-1, 1]) wall(k, m, d - T, h, s < 0 ? [win(0)] : [], s * w / 2, y, 0, 'z', r, ruin * 0.3); wall(k, 'plaster', d - T, h, [{ a: -0.6, b: 0.6, lo: 0, hi: 2.2 }], w * 0.1, y, 0, 'z', r, ruin * 0.3);
  if (!hurt) k.box('concrete', w, 0.25, d, 0, y + h + 0.125, 0, { solid: true }); else for (let i = 0; i < 5; i++) if (hashy(i, w, d) < 0.62) k.box('concrete', w / 5, 0.25, d, -w / 2 + (i + 0.5) * w / 5, y + h + 0.125, 0, { solid: true });
  wall(k, up, w, h, [win(-w * 0.32), win(0, 1), win(w * 0.32)], 0, y2, d / 2, 'x', r, ruin); wall(k, up, w, h, [win(-w * 0.3, 2.2, 0.05, 2.3), win(w * 0.28)], 0, y2, -d / 2, 'x', r, ruin); for (const s of [-1, 1]) wall(k, up, d - T, h, s > 0 ? [win(0, 1.2)] : [], s * w / 2, y2, 0, 'z', r, ruin);
  k.box('charcoal', 1.1, 2.15, 0.06, 0, y + 1.08, d / 2); k.box('concrete', 2.2, 0.12, 1.5, 0, 0.06, d / 2 + 0.85); if (!hurt) k.box('charcoal', 2.2, 0.1, 1.3, 0, y + 2.5, d / 2 + 0.75, { solid: true });
  const top = y2 + h, rise = 2.4 + r() * 0.8; if (flat) { if (!hurt) { k.box('concrete', w + 0.7, 0.28, d + 0.7, 0, top + 0.14, 0, { solid: true }); k.box('charcoal', w + 0.8, 0.16, d + 0.8, 0, top + 0.34, 0); } }
  else { if (!hurt || r() < 0.7) gable(k, up, d, rise, -w / 2 + T / 2, top, 0); if (!hurt) gable(k, up, d, rise, w / 2 - T / 2, top, 0); roof(k, rm, w, d, rise, top, 0.45, (i, s) => hurt && (i < 2 || hashy(i, s, w) < 0.5), hurt ? 7 : 1); if (!hurt) { k.box('concrete', w, 0.12, d, 0, top + 0.02, 0, { solid: true }); k.box(m === 'brick' ? 'brick' : 'charcoal', 0.6, 1.5, 0.6, w * 0.28, top + rise + 0.1, -d * 0.1, { solid: true }); const a = Math.atan2(rise, d / 2); for (const u of [-w * 0.2, w * 0.06]) k.box('glass', 0.8, 0.06, 1.1, u, top + rise * 0.52 + 0.17, d * 0.24, { rx: a }); } else for (let i = 0; i < 8; i++) { const a = Math.atan2(rise, d / 2); for (const s of [-1, 1]) if (r() < 0.75) k.box('dark', 0.1, 0.18, Math.hypot(rise, d / 2), -w / 2 + (i + 0.5) * w / 8, top + rise / 2, s * d / 4, { rx: s * a }); } }
  { const x = w / 2 + 1.75, gd = 6, z = d / 2 - gd / 2 - 0.4; k.box(up === m ? 'white' : m, 0.16, 2.5, gd, x + 1.62, 1.35, z, { solid: true }); k.box('concrete', 3.3, 0.2, gd, x, 0.02, z); k.box(up === m ? 'white' : m, 3.3, 2.5, 0.16, x, 1.35, z - gd / 2 + 0.08, { solid: true }); k.box('zinc', 2.9, 2.2, 0.07, x, 1.2, z + gd / 2 - 0.1, { solid: true }); k.box('charcoal', 3.5, 0.2, gd + 0.3, x, 2.7, z, { solid: true }); }
  if (hurt) { rubble(k, m, 90, w * 0.25, d * 0.5, 3.6, r); rubble(k, m, 60, -w * 0.1, -d * 0.6, 3, r); rubble(k, 'tiles', 50, -w * 0.2, d * 0.2, 2.8, r); }
}
function warehouse(k: Kit, r: Rand, w: number, d: number, h: number) {
  k.box('concrete', w + 0.4, 1.4, d + 0.4, 0, -0.55, 0, { solid: true }); const y = 0.15, dw = Math.min(6, w * 0.26);
  const strip = (n: number, L: number): Hole[] => Array.from({ length: n }, (_, i) => { const c = -L / 2 + (i + 0.5) * L / n; return { a: c - L / n * 0.32, b: c + L / n * 0.32, lo: h - 2.6, hi: h - 1.1, glass: r() < 0.55 }; });
  for (const s of [-1, 1]) {
    wall(k, 'brick', d, 1.4, [{ a: -2.4, b: 2.4, lo: 0, hi: 1.4 }], s * w / 2, y, 0, 'z', r);
    wall(k, 'corrugated', d, h - 1.4, [...strip(Math.round(d / 6), d).map((o) => ({ ...o, lo: o.lo - 1.4, hi: o.hi - 1.4 })).filter((o) => o.a > 2.5 || o.b < -2.5), { a: -2.4, b: 2.4, lo: 0, hi: 3 }], s * w / 2, y + 1.4, 0, 'z', r);
    wall(k, 'corrugated', w, h, [{ a: -dw / 2, b: dw / 2, lo: 0, hi: h * 0.62 }], 0, y, s * d / 2, 'x', r);
  }
  // Low-pitch roof, ridge along z, with missing sheets
  const rise = w * 0.12, a = Math.atan2(rise, w / 2), sl = Math.hypot(rise, w / 2) + 0.5, n = Math.round(d / 6), sg = d / n;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) { if (r() < 0.09) continue; k.box('corrugated', sl, 0.1, sg, s * (sl / 2) * Math.cos(a), y + h + rise - (sl / 2) * Math.sin(a), -d / 2 + sg * (i + 0.5), { rz: -s * a, solid: true }); }
  for (const s of [-1, 1]) { const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]), { depth: 0.15, bevelEnabled: false }); k.geo('corrugated', g, 0, y + h, s * d / 2 - 0.08); k.collider(w * 0.6, rise, 0.3, 0, y + h + rise / 2, s * d / 2, { solid: true }); }
  for (let i = 0; i <= n; i++) { const z = -d / 2 + 0.4 + i * (d - 0.8) / n; k.box('steel', w, 0.16, 0.16, 0, y + h - 0.2, z); for (const s of [-1, 1]) k.box('steel', 0.22, h, 0.22, s * (w / 2 - 0.35), y + h / 2, z, { solid: true }); for (const s of [-1, 1]) k.box('steel', sl, 0.1, 0.1, s * w / 4, y + h + rise / 2 - 0.12, z, { rz: -s * a }); }
  for (let i = 0; i < 14; i++) { const s = 0.9 + r() * 0.7, x = (r() < 0.5 ? -1 : 1) * (w * 0.3 + r() * w * 0.1), z = (r() - 0.5) * d * 0.85, st = r() < 0.4 ? 2 : 1; for (let q = 0; q < st; q++) k.box('wood', s, s * 0.8, s, x, y + s * 0.4 + q * s * 0.8, z, { ry: r() * 0.4, solid: 'crate' }); }
}
function barn(k: Kit, r: Rand) {
  const w = 16, d = 9, h = 4, rise = 2.6; k.box('concrete', w + 0.2, 1, d + 0.2, 0, -0.4, 0, { solid: true }); const y = 0.1;
  wall(k, 'brick', w, h, [{ a: -2.2, b: 2.2, lo: 0, hi: 3.5 }], 0, y, d / 2, 'x', r); wall(k, 'brick', w, h, [{ a: -2.2, b: 2.2, lo: 0, hi: 3.5 }, { a: 5, b: 6.2, lo: 1.5, hi: 2.6 }], 0, y, -d / 2, 'x', r);
  wall(k, 'brick', d - T, h, [], -w / 2, y, 0, 'z', r); wall(k, 'brick', d - T, h, [{ a: -0.7, b: 0.7, lo: 1.6, hi: 2.8 }], w / 2, y, 0, 'z', r);
  gable(k, 'wood', d, rise, -w / 2 + 0.16, y + h, 0); gable(k, 'wood', d, rise, w / 2 - 0.16, y + h, 0); roof(k, 'corrugated', w, d, rise, y + h, 0.5, (i, s) => hashy(i, s, 4) < 0.1, 6);
  for (let i = 0; i < 5; i++) k.box('wood', 0.16, 0.2, d, -w / 2 + (i + 0.5) * w / 5, y + h, 0);
}
export function sandbags(k: Kit, n: number, rows: number, x: number, y: number, z: number, ry: number, r: Rand) {
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2 + (j % 2) * 0.5) * 0.52, g = new THREE.SphereGeometry(0.5, 8, 6); g.scale(0.58, 0.24, 0.36); k.geo('bag', g, x + u * c, y + 0.1 + j * 0.19, z - u * s, { ry: ry + (r() - 0.5) * 0.16, rz: (r() - 0.5) * 0.08 }); }
  k.collider(n * 0.52, rows * 0.2, 0.4, x, y + rows * 0.1, z, { ry, solid: 'sandbags' });
}
function bunker(k: Kit, r: Rand) {
  const w = 6, d = 5, h = 2.1; wall(k, 'concrete', w, h, [{ a: -0.6, b: 0.6, lo: 0, hi: 1.95 }], 0, 0, d / 2, 'x', r); wall(k, 'concrete', w, h, [{ a: -1.6, b: 1.6, lo: 1.15, hi: 1.55 }], 0, 0, -d / 2, 'x', r);
  wall(k, 'concrete', d - T, h, [], -w / 2, 0, 0, 'z', r); wall(k, 'concrete', d - T, h, [], w / 2, 0, 0, 'z', r); k.box('concrete', w + 0.8, 0.5, d + 0.8, 0, h + 0.25, 0, { solid: true }); k.box('floor', w, 0.6, d, 0, -0.26, 0, { solid: true });
  const g = new THREE.SphereGeometry(1, 24, 10, 0, 6.29, 0, 1.57); g.scale(w * 0.62, 1, d * 0.62); k.geo('earth', g, 0, h + 0.25, 0); for (let i = 0; i < 9; i++) { const q = new THREE.CylinderGeometry(0.13, 0.13, d + 1.4, 8); q.rotateX(Math.PI / 2); k.geo('wood', q, -w / 2 + 0.3 + i * 0.68, h + 0.62, 0); }
  sandbags(k, 5, 5, -2, 0, d / 2 + 0.8, 0, r); sandbags(k, 5, 5, 2, 0, d / 2 + 0.8, 0, r); sandbags(k, 11, 4, 0, h + 0.5, d / 2 + 0.1, 0, r); sandbags(k, 11, 4, 0, h + 0.5, -d / 2 - 0.1, 0, r);
}
function tower(k: Kit) {
  const H = 34, n = 14; k.box('concrete', 3, 0.8, 3, 0, 0, 0, { solid: true });
  for (let i = 0; i < n; i++) { const y0 = i * H / n, y1 = (i + 1) * H / n, a = 1 - i / n * 0.65, b = 1 - (i + 1) / n * 0.65, L = y1 - y0;
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.box(i % 4 < 2 ? 'rust' : 'white', 0.1, L * 1.02, 0.1, sx * (a + b) / 2, (y0 + y1) / 2 + 0.3, sz * (a + b) / 2, { rx: -sz * (a - b) / L, rz: sx * (a - b) / L });
    const dg = Math.hypot(L, 2 * a), an = Math.atan2(2 * a, L) * (i % 2 ? 1 : -1); for (const s of [-1, 1]) { k.box('steel', 0.05, dg, 0.05, 0, (y0 + y1) / 2 + 0.3, s * (a + b) / 2, { rz: an }); k.box('steel', 0.05, dg, 0.05, s * (a + b) / 2, (y0 + y1) / 2 + 0.3, 0, { rx: an }); }
    k.collider(a * 2, L, a * 2, 0, (y0 + y1) / 2 + 0.3, 0, { solid: 'mast' }); }
  for (let i = 0; i < 6; i++) k.box('white', 0.28, 1.9, 0.14, Math.cos(i * 1.05) * 0.75, H - 1 - (i % 2) * 3, Math.sin(i * 1.05) * 0.75, { ry: -i * 1.05 + 1.57 }); k.cyl('steel', 0.03, 4, 0, H + 2, 0, 'y', 6);
}

/** Farm buildings, with the reach and height of the shade each throws */
const FARM: Partial<Record<string, [number, number]>> = { farmhouse: [8, 5], woolshed: [10, 6], shed: [5, 4], tankstand: [1.8, 6], windmill: [0, 0], home: [6, 5] } satisfies Record<FarmKind, [number, number]>;
export function buildStatics(t: Terrain, map: MapDef): { kit: Kit; wires: Float32Array; shades: { x: number; z: number; r: number; h: number }[]; tags: Map<string, number[]>; /** Which of them people live in */ homes: number[] } {
  const k = new Kit(), shades: { x: number; z: number; r: number; h: number }[] = [], wires: number[] = [], tags = new Map<string, number[]>(), homes: number[] = [];
  map.buildings.forEach((b: BuildingDef, i) => {
    if (b.kind === 'tank') return; const r = rng(map.seed * 100 + i);
    k.base.makeRotationY(b.yaw).setPosition(b.x, t.height(b.x, b.z), b.z);
    const id = k.begin(0); if (b.tag) (tags.get(b.tag) ?? tags.set(b.tag, []).get(b.tag)!).push(id); if (b.home ?? (b.kind === 'house' || b.kind === 'home' || b.kind === 'farmhouse')) homes.push(id);
    if (FARM[b.kind]) farmBuilding(k, r, b); else if (b.kind === 'house' || b.kind === 'ruin') house(k, r, b.kind === 'ruin'); else if (b.kind === 'villa') villa(k, r, b.w!, b.d!, !!b.hurt); else if (b.kind === 'warehouse') warehouse(k, r, b.w!, b.d!, b.h!); else if (b.kind === 'barn') barn(k, r); else if (b.kind === 'bunker') bunker(k, r); else tower(k); k.end();
    const f = FARM[b.kind]; if (f) { if (f[0]) shades.push({ x: b.x, z: b.z, r: b.w && b.d ? Math.max(b.w, b.d) * 0.45 : f[0], h: b.h ?? f[1] }); } else if (b.kind !== 'tower') shades.push({ x: b.x, z: b.z, r: b.kind === 'warehouse' ? Math.max(b.w!, b.d!) * 0.45 : 5.5, h: b.h ?? 5 });
  });
  if (map.id === 'euroa') { k.base.identity(); for (const p of DAMS) { const c = p.reduce((a, v) => [a[0] + v[0] / p.length, a[1] + v[1] / p.length], [0, 0]), g = new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))); g.rotateX(-Math.PI / 2); k.geo('pond', g, 0, t.height(c[0], c[1]) + 0.12, 0); } }
  if (map.id === 'home') { k.base.identity(); townWorks(k, t, shades); }
  for (const line of map.poles) {
    let prev: { x: number; y: number; z: number; a: number } | null = null;
    line.slice(1).forEach((b: P2, i) => {
      const a = line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 42)), yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      for (let q = i ? 1 : 0; q <= n; q++) {
        const x = a[0] + (b[0] - a[0]) * q / n, z = a[1] + (b[1] - a[1]) * q / n, y = t.height(x, z), H = 8.4;
        k.base.makeRotationY(yaw).setPosition(x, y, z); const g = new THREE.CylinderGeometry(0.1, 0.16, H + 1, 8); k.geo('concrete', g, 0, H / 2 - 0.5, 0); k.box('steel', 2, 0.1, 0.1, 0, H - 0.4, 0); for (const s of [-0.9, 0, 0.9]) k.cyl('white', 0.05, 0.22, s, H - 0.22 + (s ? 0 : 0.35), 0, 'y', 8);
        k.collider(0.28, H, 0.28, 0, H / 2, 0, { solid: 'pole' }); const cur = { x, y: y + H - 0.1, z, a: yaw };
        if (prev) for (const s of [-0.9, 0, 0.9]) {
          const P = (c: typeof cur) => new THREE.Vector3(c.x + Math.cos(c.a) * s, c.y + (s ? 0 : 0.35), c.z - Math.sin(c.a) * s), A = P(prev), B = P(cur), S = 8; let last = A;
          for (let e = 1; e <= S; e++) { const u = e / S, v = A.clone().lerp(B, u); v.y -= 4 * u * (1 - u) * 0.9; wires.push(last.x, last.y, last.z, v.x, v.y, v.z);
            const d = v.clone().sub(last), l = d.length(), c = last.clone().add(v).multiplyScalar(0.5), f = d.multiplyScalar(1 / l), rt = new THREE.Vector3(f.z, 0, -f.x).normalize(), up = new THREE.Vector3().crossVectors(f, rt);
            k.boxes.push({ c: [c.x, c.y, c.z], h: [0.01, 0.01, l / 2], m: [rt.x, rt.y, rt.z, up.x, up.y, up.z, f.x, f.y, f.z], r: l / 2, what: 'wire' }); last = v; }
        }
        prev = cur;
      }
    });
  }
  k.base.identity();
  return { kit: k, wires: new Float32Array(wires), shades, tags, homes };
}
