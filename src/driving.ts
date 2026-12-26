import type { Box } from './kit';
import type { P2 } from './maps';
import { clamp, lerp, vnoise, type Rand } from './noise';

// How vehicles drive: pure logic, no meshes. Yaw 0 faces -z and grows to the left, like the models. A vehicle only ever moves along its own heading; everything else here decides what the steering, pedals and gears do.

const STEP = 2, TAU = Math.PI * 2;
export const wrap = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU);
const toward = (v: number, to: number, by: number) => v + clamp(to - v, -by, by);

/** Size and handling of a vehicle. Metres, seconds, radians. */
export interface Shape { tracked: boolean; /** Half length and half width */ hl: number; hw: number; /** Between front axle and the middle of the rear ones; from the origin back to those rear ones */ base: number; back: number; lock: number; up: number; /** How easily it sinks in: 0 never */ sinks: number; /** Fastest off the road, and in mud */ rough: number; mud: number; /** How far the driven wheels and the nose drop when it digs itself in */ dig: number; nose: number }
const lorry = (o: Partial<Shape> = {}): Shape => ({ tracked: false, hl: 3.8, hw: 1.35, base: 4.1, back: 1.9, lock: 0.56, up: 1.4, sinks: 1, rough: 4.6, mud: 3.2, dig: 0.54, nose: 0.2, ...o });
export const SHAPES = {
  truck: lorry(), fuel: lorry({ sinks: 1.5, up: 1.2 }), heavy: lorry({ sinks: 1.4, up: 1.2 }),
  tank: { tracked: true, hl: 3.6, hw: 1.8, base: 4.4, back: 0, lock: 0, up: 1.7, sinks: 0.05, rough: 6.5, mud: 5.5, dig: 0.42, nose: 0.24 } as Shape,
  /** Eight driven wheels, the front four of them steering */
  carrier: { tracked: false, hl: 3.85, hw: 1.5, base: 3.55, back: 1.65, lock: 0.46, up: 2, sinks: 0.3, rough: 7, mud: 5, dig: 0.48, nose: 0.24 } as Shape,
  apc: { tracked: true, hl: 3.25, hw: 1.42, base: 3.8, back: 0, lock: 0, up: 1.9, sinks: 0.07, rough: 7, mud: 5.5, dig: 0.38, nose: 0.2 } as Shape,
};
/** Tightest curve it can hold, as 1 / radius */
export const tightest = (s: Shape) => s.tracked ? 1 / 3.6 : Math.tan(s.lock) / s.base;

/** A line to follow, resampled so any distance along it is found at once. */
export class Path {
  x: Float64Array; z: Float64Array; len: number; private gap: number; /** Distances along at which it crosses other streets */ gates: number[] = [];
  constructor(pts: P2[], round = 0) {
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.len = Math.max(0.01, cum[cum.length - 1]); const n = Math.max(1, Math.ceil(this.len / STEP)); this.gap = this.len / n; this.x = new Float64Array(n + 1); this.z = new Float64Array(n + 1);
    for (let k = 0, i = 0; k <= n; k++) { const d = Math.min(this.len, k * this.gap); while (i < pts.length - 2 && cum[i + 1] < d) i++; const t = clamp((d - cum[i]) / (cum[i + 1] - cum[i] || 1), 0, 1); this.x[k] = lerp(pts[i][0], pts[i + 1][0], t); this.z[k] = lerp(pts[i][1], pts[i + 1][1], t); }
    for (let r = 0; r < round; r++) for (const a of [this.x, this.z]) { let p = a[0]; for (let i = 1; i < n; i++) { const q = a[i]; a[i] = (p + q * 2 + a[i + 1]) / 4; p = q; } }
  }
  /** Part of a road, driven from one share of its length to another. The far end is carried on a little so nobody turns on the spot at the finish. */
  static road(pts: P2[], from: number, to: number) { const N = pts.length - 1, a = clamp(from, 0, 1) * N, b = clamp(to, 0, 1) * N, at = (f: number): P2 => { const i = Math.min(N - 1, Math.floor(f)), t = f - i; return [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t)]; }, out = [at(a)]; if (b >= a) for (let i = Math.floor(a) + 1; i < b; i++) out.push(pts[i]); else for (let i = Math.ceil(a) - 1; i > b; i--) out.push(pts[i]); out.push(at(b)); return new Path(out); }
  yaw(d: number) { const i = clamp(Math.floor(d / this.gap), 0, this.x.length - 2); return Math.atan2(this.x[i] - this.x[i + 1], this.z[i] - this.z[i + 1]); }
  /** Point at a distance along, `off` metres to the right of it. Runs on straight past both ends. */
  at(d: number, off: number, o: Spot) { const n = this.x.length - 2, f = d / this.gap, i = clamp(Math.floor(f), 0, n), t = f - i, dx = this.x[i + 1] - this.x[i], dz = this.z[i + 1] - this.z[i], l = Math.hypot(dx, dz) || 1; o.x = this.x[i] + dx * t - dz / l * off; o.z = this.z[i] + dz * t + dx / l * off; o.yaw = Math.atan2(-dx, -dz); return o; }
  /** Distance along of the nearest point, looked for between two distances */
  near(x: number, z: number, a: number, b: number) { const g = this.gap, i0 = clamp(Math.floor(a / g), 0, this.x.length - 2), i1 = clamp(Math.ceil(b / g), 0, this.x.length - 2); let best = 1e18, d = a; for (let i = i0; i <= i1; i++) { const ux = this.x[i + 1] - this.x[i], uz = this.z[i + 1] - this.z[i], t = clamp(((x - this.x[i]) * ux + (z - this.z[i]) * uz) / (ux * ux + uz * uz || 1), 0, 1), q = (this.x[i] + ux * t - x) ** 2 + (this.z[i] + uz * t - z) ** 2; if (q < best) { best = q; d = (i + t) * g; } } return d; }
}
export interface Spot { x: number; z: number; yaw: number }

/** Something in the way, seen from above: a rectangle with rounded edges. A tree trunk is one with no sides. */
export interface Ob { x: number; z: number; c: number; s: number; hx: number; hz: number; r: number; /** Bounding radius */ R: number; vx: number; vz: number; /** Small enough for tracks to crush */ soft: boolean; /** Alive and only waiting or moving along, so wait for it instead of passing */ queue: boolean; body: Body | null; c0: number; stamp: number }
const ob = (o: Partial<Ob>): Ob => { const q = { x: 0, z: 0, c: 1, s: 0, hx: 0, hz: 0, r: 0, R: 0, vx: 0, vz: 0, soft: false, queue: false, body: null, c0: 0, stamp: 0, ...o }; q.R = Math.hypot(q.hx, q.hz) + q.r; return q; };
const gapTo = (o: Ob, x: number, z: number, t: number) => { const dx = x - o.x - o.vx * t, dz = z - o.z - o.vz * t, u = Math.abs(dx * o.c - dz * o.s) - o.hx, v = Math.abs(dx * o.s + dz * o.c) - o.hz; return (u > 0 || v > 0 ? Math.hypot(Math.max(u, 0), Math.max(v, 0)) : Math.max(u, v)) - o.r; };

/** Another vehicle as a driver sees it */
export interface Body { x: number; z: number; yaw: number; v: number; shape: { hl: number; hw: number }; /** Not going anywhere: wrecked, abandoned, stuck or parked */ still: boolean; /** Metres someone in front wants it to back up */ asked: number; /** Backing or turning round, so give it room */ busy?: boolean }

/** Someone on foot */
export interface Walker { pos: ArrayLike<number>; alive: boolean; ours: boolean; /** Set while he sits on a vehicle */ ride?: unknown }
interface Trunk { x: number; z: number; r: number }
export interface Ground { terrain: { height(x: number, z: number): number; splat: Uint8Array; aux: Uint8Array }; grid: { near(x: number, z: number, r: number): Iterable<Box> }; trunks?: (x: number, z: number, r: number, f: (t: Trunk) => void) => void }
const CELL = 16, MAP = 2048, HALF = 1024;
/** What drivers know about the ground: how hard it is and what stands on it. Shared by every vehicle on a map. */
export class Land {
  now = 0; /** People on foot, so drivers do not run over their own side */ men: Walker[] = []; private cells = new Map<number, { t: number; list: Ob[] }>(); private boxes = new WeakMap<Box, Ob>(); private stamp = 0;
  /** Streets somebody found blocked, so that whoever comes behind need not look for himself */ shut: { x: number; z: number; t: number }[] = [];
  constructor(private g: Ground) {}
  h(x: number, z: number) { return this.g.terrain.height(x, z); }
  private px(x: number, z: number) { return (clamp(Math.floor(z) + HALF, 0, MAP - 1) * MAP + clamp(Math.floor(x) + HALF, 0, MAP - 1)) * 4; }
  /** 1 on sealed road, less on dirt track, 0 on open ground */
  hard(x: number, z: number) { if (Math.max(Math.abs(x), Math.abs(z)) >= HALF) return 0.8; const o = this.px(x, z), p = this.g.terrain.aux[o + 3]; return p > 60 ? p / 255 : this.g.terrain.splat[o] / 255 * 0.8; }
  sealed(x: number, z: number) { return this.g.terrain.aux[this.px(x, z) + 3] > 110; }
  /** 0..1 how soft it is under the wheels */
  soft(x: number, z: number) { if (Math.max(Math.abs(x), Math.abs(z)) >= HALF) return 0; const o = this.px(x, z), t = this.g.terrain, p = t.aux[o + 3]; return p > 60 ? 0 : t.splat[o + 1] / 255 * (1 - t.splat[o] / 255); }
  private box(b: Box): Ob | null {
    if (b.what === 'wire') return null; const m = b.m, h = b.h, y = this.h(b.c[0], b.c[2]), tall = h[0] * Math.abs(m[1]) + h[1] * Math.abs(m[4]) + h[2] * Math.abs(m[7]); if (b.c[1] - tall > y + 3 || b.c[1] + tall < y + 0.32) return null;
    const had = this.boxes.get(b); if (had) return had; const i = Math.abs(m[1]) < 0.7 ? 0 : 6, l = Math.hypot(m[i], m[i + 2]) || 1, c = m[i] / l, s = -m[i + 2] / l, ex = (ax: number, az: number) => h[0] * Math.abs(m[0] * ax + m[2] * az) + h[1] * Math.abs(m[3] * ax + m[5] * az) + h[2] * Math.abs(m[6] * ax + m[8] * az);
    const o = ob({ x: b.c[0], z: b.c[2], c, s, hx: ex(c, -s), hz: ex(s, c), soft: b.what === 'prop' && b.r < 0.9 }); this.boxes.set(b, o); return o;
  }
  private cell(i: number, j: number) {
    const k = (i + 512) * 1024 + j + 512; let c = this.cells.get(k); if (c && this.now - c.t < 4 && this.now >= c.t) return c.list; const list: Ob[] = [], x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, R = CELL * 0.72;
    for (const b of this.g.grid.near(x, z, CELL / 2 - 0.01)) if (Math.hypot(b.c[0] - x, b.c[2] - z) < R + b.r) { const o = this.box(b); if (o) list.push(o); } this.g.trunks?.(x, z, CELL / 2, (t) => { if (t.r > 0 && Math.abs(t.x - x) <= CELL / 2 && Math.abs(t.z - z) <= CELL / 2) list.push(ob({ x: t.x, z: t.z, r: t.r })); });
    c = { t: this.now, list }; this.cells.set(k, c); return list;
  }
  /** Everything standing within r metres, added to `out` */
  around(x: number, z: number, r: number, out: Ob[]) { const n = ++this.stamp; for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const o of this.cell(i, j)) if (o.stamp !== n) { o.stamp = n; if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.R) ** 2) out.push(o); } return out; }
}

/** Smallest first */
class Heap {
  private a: [number, number][] = []; get size() { return this.a.length; }
  push(e: [number, number]) { const h = this.a; let i = h.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= e[0]) break; h[i] = h[p]; i = p; } h[i] = e; }
  pop() { const h = this.a, top = h[0], e = h.pop()!; if (h.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[c][0] >= e[0]) break; h[i] = h[c]; i = c; } h[i] = e; } return top; }
}
/** A way across country from one point to another: round woods, buildings, ditches and steep banks, and round deep mud if that is not far. */
export function crossCountry(land: Land, a: P2, b: P2, shape: Shape): P2[] {
  const G = 6, pad = 60, x0 = Math.min(a[0], b[0]) - pad, z0 = Math.min(a[1], b[1]) - pad, W = Math.ceil((Math.abs(a[0] - b[0]) + pad * 2) / G), H = Math.ceil((Math.abs(a[1] - b[1]) + pad * 2) / G), cost = new Float32Array(W * H).fill(-1), near: Ob[] = [], X = (i: number) => x0 + (i + 0.5) * G, cell = (p: P2) => clamp(Math.floor((p[1] - z0) / G), 0, H - 1) * W + clamp(Math.floor((p[0] - x0) / G), 0, W - 1), A = cell(a), B = cell(b);
  const price = (k: number) => {
    if (cost[k] >= 0) return cost[k]; const x = X(k % W), z = z0 + (Math.floor(k / W) + 0.5) * G; let c = 1 + (land.hard(x, z) > 0.4 ? 0 : 0.35 + land.soft(x, z) * 1.6 * Math.min(1, shape.sinks + 0.15)); if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) c += 60; near.length = 0; land.around(x, z, 5, near); for (const o of near) { const g = gapTo(o, x, z, 0); if (g < shape.hw + 0.7) c += 40; else if (g < 4.5) c += 1.5; }
    let dip = 0; for (const [u, v] of [[3, 0], [0, 3], [2.1, 2.1], [2.1, -2.1]]) { const e = land.h(x + u, z + v), f = land.h(x - u, z - v); dip = Math.max(dip, Math.abs(e - f) / 6, Math.abs((e + f) / 2 - land.h(x, z)) / 3); } c += dip > (shape.tracked ? 0.5 : 0.3) ? 30 : Math.max(0, dip - 0.12) * 14; return cost[k] = c; };
  const g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), heap = new Heap(), guess = (k: number) => Math.hypot(k % W - B % W, Math.floor(k / W) - Math.floor(B / W)); g[A] = 0;
  heap.push([0, A]);
  while (heap.size) { const [f, k] = heap.pop(); if (k === B) break; if (f > g[k] + guess(k) + 1e-3) continue; const i = k % W, j = Math.floor(k / W); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { if ((!u && !v) || i + u < 0 || j + v < 0 || i + u >= W || j + v >= H) continue; const n = k + u + v * W, c = g[k] + Math.hypot(u, v) * (price(k) + price(n)) / 2; if (c < g[n]) { g[n] = c; from[n] = k; heap.push([c + guess(n), n]); } } }
  const out: P2[] = [b]; for (let k = from[B]; k >= 0 && k !== A; k = from[k]) out.push([X(k % W), z0 + (Math.floor(k / W) + 0.5) * G]); out.push(a); out.reverse();
  // The squares only allow eight directions, which leaves a kink every few metres that a driver would brake for. Go straight wherever that is as easy.
  const toll = (p: P2, q: P2) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(l / 3)); let c = 0; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; c += price(cell([lerp(p[0], q[0], t), lerp(p[1], q[1], t)])); } return c * l / n; };
  const sum = [0]; for (let i = 1; i < out.length; i++) sum.push(sum[i - 1] + toll(out[i - 1], out[i]));
  const way: P2[] = [a]; for (let i = 0; i < out.length - 1;) { let j = Math.min(out.length - 1, i + 40); while (j > i + 1 && toll(out[i], out[j]) > (sum[j] - sum[i]) * 1.03 + 0.5) j--; way.push(out[j]); i = j; } return way;
}

interface Edge { a: number; b: number; pts: P2[]; back: P2[]; len: number; width: number; paved: boolean }
/** The road network of a map, for finding a way along it from anywhere to anywhere. */
export class Streets {
  nodes: { x: number; z: number; n: number }[] = []; edges: Edge[] = []; private at: number[][] = [];
  constructor(list: { pts: P2[]; width: number; paved: boolean }[]) {
    const roads: typeof list = [], C = 8, key = (x: number, z: number) => Math.floor(x / C) * 4096 + Math.floor(z / C), grid = new Map<number, [number, number][]>(), stops: { i: number; node: number }[][] = list.map(() => []);
    const dir = (r: { pts: P2[] }, i: number): P2 => { const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(r.pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }, across = (a: P2, b: P2) => Math.abs(a[0] * b[1] - a[1] * b[0]), around = function* (p: P2, n: number) { for (let u = -n; u <= n; u++) for (let v = -n; v <= n; v++) yield* grid.get(key(p[0] + u * C, p[1] + v * C)) ?? []; };
    // Some maps draw a route on top of the streets it follows. Those add nothing, so the plain streets, which come last, are taken first.
    for (const r of [...list].reverse()) { let same = 0; r.pts.forEach((p, i) => { const d = dir(r, i); for (const [m, j] of around(p, 1)) { const q = roads[m].pts[j]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 3.5 && across(d, dir(roads[m], j)) < 0.3) { same++; break; } } }); if (same > r.pts.length * 0.75) continue; const k = roads.push(r) - 1; r.pts.forEach((p, i) => { const q = key(p[0], p[1]); let l = grid.get(q); if (!l) grid.set(q, l = []); l.push([k, i]); }); }
    const node = (x: number, z: number) => { const i = this.nodes.findIndex((n) => Math.hypot(n.x - x, n.z - z) < 6); return i >= 0 ? i : this.nodes.push({ x, z, n: 0 }) - 1; }, stop = (k: number, i: number, n: number) => { if (!stops[k].some((s) => s.node === n && Math.abs(s.i - i) < 8)) stops[k].push({ i, node: n }); };
    // Two roads meet where their middle lines cross, or where one ends at the side of the other
    roads.forEach((r, k) => { const N = r.pts.length - 1; r.pts.forEach((p, i) => { const end = i === 0 || i === N, R = end ? 12 : 3; let best: [number, number] | null = null, bd = 1e9; for (const [m, j] of around(p, end ? 2 : 1)) { if (m === k || (!end && across(dir(r, i), dir(roads[m], j)) < 0.35)) continue; const q = roads[m].pts[j], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < Math.min(bd, end ? roads[m].width / 2 + 4 : R, R)) { bd = d; best = [m, j]; } } if (!best) return; const q = roads[best[0]].pts[best[1]], n = node(q[0], q[1]); stop(k, i, n); stop(best[0], best[1], n); }); });
    roads.forEach((r, k) => { const N = r.pts.length - 1, S = stops[k].sort((a, b) => a.i - b.i); for (const i of [0, N]) if (!S.some((s) => Math.abs(s.i - i) < 4)) S.push({ i, node: this.nodes.push({ x: r.pts[i][0], z: r.pts[i][1], n: 0 }) - 1 }); S.sort((a, b) => a.i - b.i);
      for (let i = 1; i < S.length; i++) { const A = S[i - 1], B = S[i], a = this.nodes[A.node], b = this.nodes[B.node]; if (A.node === B.node) continue; const pts: P2[] = [[a.x, a.z], ...r.pts.slice(A.i + 1, B.i), [b.x, b.z]]; let len = 0; for (let q = 1; q < pts.length; q++) len += Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]); a.n++; b.n++; const e = this.edges.push({ a: A.node, b: B.node, pts, back: [...pts].reverse(), len, width: r.width, paved: r.paved }) - 1; for (const n of [A.node, B.node]) (this.at[n] ??= []).push(e); } });
    this.town = this.nodes.filter((n) => n.n > 2).length > 5;
  }
  /** Enough crossings to be called a town */ readonly town: boolean;
  /** Mark where a path crosses other streets, so drivers slow down there */
  gate(p: Path) { if (this.town) p.gates = this.nodes.filter((n) => n.n > 2).flatMap((n) => { const d = p.near(n.x, n.z, 0, p.len), q = p.at(d, 0, { x: 0, z: 0, yaw: 0 }); return Math.hypot(q.x - n.x, q.z - n.z) < 5 ? [d] : []; }).sort((a, b) => a - b); return p; }
  /** Nearest street to a point, and where along it */
  near(p: P2) { let e = -1, at = 0, d = 1e9; this.edges.forEach((q, k) => { for (let i = 0; i < q.pts.length; i++) { const l = Math.hypot(q.pts[i][0] - p[0], q.pts[i][1] - p[1]); if (l < d) { d = l; e = k; at = i; } } }); return { e, at, d }; }
  /** The quickest way by street, corners rounded off. `yaw` is where the driver faces, since turning round costs time; `shut` lists places that nobody gets past. Null when there is no way. */
  way(from: P2, to: P2, yaw: number | null, shut: { x: number; z: number }[] = []): Path | null {
    const A = this.near(from), B = this.near(to); if (A.d > 40 || B.d > 60) return null; const open = (pts: P2[]) => !shut.some((s) => pts.some((p) => Math.hypot(p[0] - s.x, p[1] - s.z) < 3.5)), long = (pts: P2[]) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; }, head = (p: P2, q: P2) => Math.atan2(p[0] - q[0], p[1] - q[1]);
    const E = this.edges, a = E[A.e], b = E[B.e], legs: { pts: P2[]; end: number; cost: number; from: number; last: boolean; key: number }[] = [], best = new Map<number, number>();
    const add = (pts: P2[], end: number, from: number, last: boolean, key: number, rate: number) => { if (shut.length && !open(pts)) return; let cost = long(pts) * rate; if (from >= 0) { const f = legs[from]; cost += f.cost; if (pts.length > 1 && f.pts.length > 1) { const n = f.pts.length, t = Math.abs(wrap(head(pts[0], pts[1]) - head(f.pts[n - 2], f.pts[n - 1]))); cost += t > 2.4 ? 90 : t > 0.6 ? 9 : 0; } } else if (yaw !== null && pts.length > 1) cost += Math.abs(wrap(head(pts[0], pts[Math.min(3, pts.length - 1)]) - yaw)) > 1.75 ? 35 : 0; if ((best.get(key) ?? 1e9) <= cost) return; best.set(key, cost); queue.push([cost, legs.length]); legs.push({ pts, end, cost, from, last, key }); }, queue = new Heap();
    const rate = (e: Edge) => (e.paved ? 1 : 1.25) * (e.width < 5 ? 1.2 : 1), start: P2 = a.pts[A.at], finish = (n: number, from: number) => { if (b.a === n) add(b.pts.slice(0, B.at + 1), -1, from, true, -1, rate(b)); if (b.b === n) add(b.pts.slice(B.at).reverse(), -1, from, true, -1, rate(b)); };
    if (A.e === B.e) add(A.at <= B.at ? a.pts.slice(A.at, B.at + 1) : a.pts.slice(B.at, A.at + 1).reverse(), -1, -1, true, -1, rate(a)); add(a.pts.slice(A.at), a.b, -1, false, A.e * 2, rate(a)); add(a.pts.slice(0, A.at + 1).reverse(), a.a, -1, false, A.e * 2 + 1, rate(a));
    let goal = -1; for (;;) { if (!queue.size) return null; const k = queue.pop()[1], l = legs[k]; if (l.last) { goal = k; break; } if (l.cost > best.get(l.key)!) continue; finish(l.end, k); for (const i of this.at[l.end]) { const e = E[i]; if (e.a === l.end) add(e.pts, e.b, k, false, i * 2, rate(e)); if (e.b === l.end) add(e.back, e.a, k, false, i * 2 + 1, rate(e)); } }
    const chain: P2[][] = []; for (let k = goal; k >= 0; k = legs[k].from) chain.push(legs[k].pts); chain.reverse(); const cross: P2[] = [], out: P2[] = [start]; for (const c of chain) { if (c !== chain[0]) cross.push(c[0]); for (const p of c) if (Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.5) out.push(p); }
    const path = new Path(corners(out, cross)); path.gates = cross.map((p) => path.near(p[0], p[1], 0, path.len)); return path;
  }
}
/** Round off the turns at junctions so that a long vehicle can hold them. */
function corners(pts: P2[], at: P2[], cut = 9.5): P2[] {
  let out = pts; for (const [n, c] of at.entries()) { const i = out.findIndex((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.6); if (i < 1 || i > out.length - 2) continue; const room = Math.min(cut, ...[at[n - 1], at[n + 1]].map((q) => q ? Math.hypot(q[0] - c[0], q[1] - c[1]) * 0.48 : cut)), walk = (d: 1 | -1) => { let j = i, l = 0; while (out[j + d] && l < room) { l += Math.hypot(out[j + d][0] - out[j][0], out[j + d][1] - out[j][1]); j += d; } return j; }, a = walk(-1), b = walk(1), p = out[a], q = out[b], turn = Math.abs(wrap(Math.atan2(c[0] - p[0], c[1] - p[1]) - Math.atan2(q[0] - c[0], q[1] - c[1]))); if (turn < 0.3 || turn > 2.7) continue; const arc: P2[] = []; for (let k = 1; k < 10; k++) { const t = k / 10, u = 1 - t; arc.push([u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]]); } out = [...out.slice(0, a + 1), ...arc, ...out.slice(b)]; } return out;
}

/** One stretch of a manoeuvre: `s` metres on a fixed lock, backwards when negative. For tracks turning on the spot, `turn` radians and no metres. */
interface Leg { s: number; k: number; turn: number }
/** Works out how to shuffle to a spot in tight quarters, back and forth as often as it takes, without touching anything. Done a slice at a time; null when it cannot be done. */
function* shuffle(land: Land, obs: Ob[], S: Shape, x0: number, z0: number, yaw0: number, goal: Spot, side: number): Generator<undefined, Leg[] | null> {
  const D = 1.3, B = tightest(S), r = S.hw * 0.98, e = S.hl - S.hw * 0.8, gx = -Math.sin(goal.yaw), gz = -Math.cos(goal.yaw), room = (x: number, z: number, yaw: number) => { let c = 9; const sx = Math.sin(yaw), cx = Math.cos(yaw); for (const o of obs) { const dx = o.x - x, dz = o.z - z, far = o.R + S.hl + 0.6; if (dx * dx + dz * dz > far * far) continue; for (let i = -1; i <= 1; i += 2 / 3) c = Math.min(c, gapTo(o, x - sx * e * i, z - cx * e * i, 0)); } return c - r; }, margin = Math.min(S.tracked ? 0.36 : 0.24, room(x0, z0, yaw0) - 0.02) /* corners stick out past the rounded shape used here */;
  const X = [x0], Z = [z0], Y = [yaw0], G = [0], from = [-1], how: (Leg | null)[] = [null], done = new Set<number>(), heap = new Heap(), rest = (x: number, z: number, yaw: number) => { const dx = goal.x - x, dz = goal.z - z, on = Math.abs(dx * gx + dz * gz), out = Math.max(0, Math.abs(dx * gz - dz * gx) - side); return Math.hypot(on, out) + Math.abs(wrap(goal.yaw - yaw)) * (S.tracked ? 1 : 3.5); };
  const moves: Leg[] = [-1, 1].flatMap((d) => [-B, 0, B].map((k) => ({ s: d * D, k, turn: 0 }))); if (S.tracked) moves.push({ s: 0, k: 0, turn: 0.26 }, { s: 0, k: 0, turn: -0.26 }); heap.push([rest(x0, z0, yaw0), 0]);
  for (let n = 1; heap.size && n < 5200; n++) {
    if (n % 110 === 0) yield; const i = heap.pop()[1], x = X[i], z = Z[i], yaw = Y[i], was = how[i], key = ((Math.round((x - x0) / 0.7) + 64) * 128 + Math.round((z - z0) / 0.7) + 64) * 64 + (Math.round(yaw / 0.21) + 960) % 30 * 2 + (was && was.s < 0 ? 1 : 0); if (done.has(key)) continue; done.add(key); const dx = goal.x - x, dz = goal.z - z;
    if (Math.abs(dx * gx + dz * gz) < 2.2 && Math.abs(dx * gz - dz * gx) < side + 0.4 && Math.abs(wrap(goal.yaw - yaw)) < 0.4) { const out: Leg[] = []; for (let q = i; how[q]; q = from[q]) { const l = how[q]!, p = out[out.length - 1]; if (p && p.k === l.k && Math.sign(p.s) === Math.sign(l.s) && Math.sign(p.turn) === Math.sign(l.turn)) { p.s += l.s; p.turn += l.turn; } else out.push({ ...l }); } return out.reverse(); }
    for (const m of moves) { let nx = x, nz = z, ny = yaw, ok = true, near = 9; for (let h = 0; h < 2 && ok; h++) { const d = m.s / 2, t = m.k * d + m.turn / 2, mid = ny + t / 2, b = S.back; nx += Math.sin(ny) * b - Math.sin(mid) * d; nz += Math.cos(ny) * b - Math.cos(mid) * d; ny += t; nx -= Math.sin(ny) * b; nz -= Math.cos(ny) * b; near = Math.min(near, room(nx, nz, ny)); if (near < margin) ok = false; } if (!ok || Math.abs(nx - x0) > 40 || Math.abs(nz - z0) > 40) continue; const a = S.hl * 0.7; if (Math.abs(land.h(nx - Math.sin(ny) * a, nz - Math.cos(ny) * a) - land.h(nx + Math.sin(ny) * a, nz + Math.cos(ny) * a)) > a * (S.tracked ? 1.4 : 0.9)) continue;
      const g = G[i] + (Math.abs(m.s) || 1.1) * (m.s < 0 ? 1.25 : 1) + (was && Math.sign(was.s) !== Math.sign(m.s) ? 2.6 : 0) + (was && was.k !== m.k ? 0.35 : 0) + Math.max(0, 0.45 - near) * 2; X.push(nx); Z.push(nz); Y.push(ny); G.push(g); from.push(i); how.push(m); heap.push([g + rest(nx, nz, ny) * 1.25, X.length - 1]); }
  } return null;
}

/** What a look ahead found */
interface Look { /** Metres before something solid */ free: number; /** Metres before someone who is only in the queue, and that one's speed */ wait: number; lead: number; who: Body | null; mud: number; tilt: number; tight: number }
const OFFS = [0, -1.3, 1.3, -2.6, 2.6, -3.9, 3.9, -5.2, 5.2, -6.8, 6.8, -8.6, 8.6, -11, 11, -14, 14], WIDE = [-18, 18, -23, 23], P: Spot = { x: 0, z: 0, yaw: 0 }, Q: Spot = { x: 0, z: 0, yaw: 0 };
export type Mood = 'push' | 'halt' | 'back' | 'cover' | 'panic';
/** What it is doing, for tests and for whoever wants to show it */
export type Doing = 'drive' | 'reverse' | 'turn' | 'bog';

/** How hard it corners: long vehicles take a right angle at walking pace */
const grip = (k: number) => lerp(2.1, 0.55, clamp((k - 0.03) / 0.045, 0, 1));

export class Driver implements Body {
  v = 0; /** Angle of the front wheels, left positive */ steer = 0; /** Turn rate, left positive */ w = 0; acc = 0; still = false; asked = 0; doing: Doing = 'drive'; mood: Mood | null = null;
  /** Metres the wheels turned and the left and right tracks ran in the last update, which is more than the ground covered when they spin */ rolled = 0; left = 0; right = 0; /** 0..1 how hard the wheels are throwing dirt */ spin = 0; /** 0..1 how deep it sits */ sunk = 0; bogged = false; /** It will not get out on its own */ beaten = false; /** In to the axles for as long as the mission lasts, though the driver keeps trying */ mired = false;
  prog = 0; arrived = false; odo = 0; /** Metres to the right of the line it means to drive */ off = 0; cruise = 5; /** Damage: -1 left or 1 right wheel gone, 0 none */ limp = 0; engine = true; /** Fastest it goes on a flat tyre */ crawl = 1.9; /** Swings it round as it stops, when a track has come off */ pull = 0; /** Heading to end up on while stopping to let men out */ private face: number | null = null; private faceT = 0; private faceOdo = 0; private side: Path | null = null; private sideAt = 0; private sideV = 1; private hold = 0; private late = 0; private next: Mood | null = null; private danger: { x: number; z: number } | null = null; private calm = 0; private rushing = 0;
  private obs: Ob[] = []; private look: Look = { free: 99, wait: 99, lead: 0, who: null, mud: 0, tilt: 0, tight: 0 }; private planT: number; private stuck = 0; private waited = 0; private tries = 0; private triedAt = 0; private leg = 0; private legK = 0; private legAlong = false; private legMax = 0; private turnTo = 1; /** Metres left before the current leg of a turn touches something */ private slack = 4; private polite = 0; private flips = 0; /** A worked-out manoeuvre: being thought about, or being driven leg by leg */ private think: Generator<undefined, Leg[] | null> | null = null; private legs: Leg[] = []; private leftOver = 0; private balked = 0; /** Even that found no way */ private hopeless = false; private ghost = 0; private expo = 0; private bogT = 0; private cycles = 0; private rocks = 0; private rock = 0; private firm = 0; private turnRoom: number; private patience: number; /** Times it squeezed through something, which nobody may ever see */ cheats = 0; /** Finds another way once this one turns out to be blocked */ reroute: (() => Path | null) | null = null; private heard = 0; private given = 0; /** Seconds of standing in its way before someone in the queue is passed */ private bored = 0; private passing = new Map<Body, number>();
  /** -1..1 timid to reckless */ nerve: number; private keep: number;
  constructor(public x: number, public z: number, public yaw: number, public shape: Shape, private land: Land, public path: Path | null, private rand: Rand, public friend = false, /** Mission sends it across fields on purpose, by a way the crew has walked */ private known = false) {
    this.planT = rand() * 0.35; this.nerve = rand() * 2 - 1; this.patience = 1 + rand() * 1.6; this.turnRoom = 1 + rand() * 5; this.keep = rand() < 0.5 ? -1 : 1;
  }
  private get kmax() { return tightest(this.shape); }
  get rem() { return this.path ? this.path.len - this.prog : 0; }
  /** Has been stuck for so long that it may cheat if nobody is looking */ get stuckLong() { return this.tries > 4 || this.ghost > 0; }
  get busy() { return this.doing === 'turn' || this.doing === 'reverse'; }
  get detour() { return !!this.side; }
  /** New orders. It carries on from where it stands and turns round if it has to. */
  go(p: Path) { this.path = p; this.prog = p.near(this.x, this.z, 0, p.len); this.side = null; this.arrived = false; this.off = 0; this.doing = 'drive'; this.tries = 0; this.hold = 0; }
  /** Another way to the same place, by a path that starts here */
  private divert(): boolean { const p = this.reroute?.(); if (!p) return false; this.go(p); this.prog = p.near(this.x, this.z, 0, Math.min(p.len, 20)); this.stuck = 0; this.planT = 0; return true; }
  /** Stop here, turned to this heading if there is room for it. */
  halt(yaw: number | null, bodies: Body[]) { this.face = null; this.side = null; this.next = null; this.hold = 0; this.rushing = 0; if (this.doing !== 'bog') this.doing = 'drive'; if (yaw === null || this.bogged || !this.engine || this.limp) return; const e = wrap(yaw - this.yaw); if (Math.abs(e) < 0.45) return; this.gather(bodies, 24); if (!this.shape.tracked) { const q = this.probe(null, 0, 0, 9, 1, Math.sign(e) * this.kmax, Driver.A, 0.6); if (Math.min(q.free, q.wait) < 9 || q.tilt > 0.22 || q.mud > 5) return; } this.face = yaw; this.faceT = 7; this.faceOdo = this.odo; }
  /** Walls or railings close by, so stopping here holds up everyone behind */ get narrow() { return this.look.tight < 6; }
  /** Still swinging round to the heading asked for */ get swinging() { return this.face !== null; }
  /** Wait for so long before driving on, or back away first */
  linger(s: number, back: boolean, bodies: Body[]) { this.hold = s; if (back && this.path && !this.bogged && this.engine) { this.gather(bodies, 30); this.reverse(14, true, bodies); } }
  /** Something bad happened. After a human moment the driver does whatever this driver does. */
  alarm(from: { x: number; z: number } | null, how: Mood) { if (this.calm > 0 || this.bogged || this.arrived) return; this.next = how; this.late = 0.5 + this.rand() * 1.5; this.danger = from; this.calm = 26 + this.rand() * 14; }

  /** One look along a way: how far it is clear, and what it crosses. `fixed` holds the wheel at a curvature instead of following the line. */
  private probe(line: Path | null, prog: number, off: number, H: number, dir: 1 | -1, fixed: number | null, into: Look, margin: number, end?: Spot): Look {
    const S = this.shape, B = this.kmax, back = S.back, r = S.hw * 0.98, e = S.hl - S.hw * 0.8, v = Math.max(1.5, Math.abs(this.v)), ds = 0.8, ld = this.ahead(v), all = this.obs; let { x, z, yaw } = this, k = S.tracked ? 0 : Math.tan(this.steer) / S.base, mud = 0, tilt = 0, tight = 9, n = 0;
    into.free = into.wait = H; into.lead = 0; into.who = null; for (const o of all) { let c = 1e9; for (let i = -1; i <= 1; i += 2 / 3) c = Math.min(c, gapTo(o, x - Math.sin(yaw) * e * i, z - Math.cos(yaw) * e * i, 0)); o.c0 = c - r; }
    for (let s = ds; s <= H; s += ds) {
      const t = s / v, want = fixed ?? this.curve(line!, x, z, yaw, prog, off, ld); k = toward(k, clamp(want, -B, B), S.tracked ? 0.12 : 0.045); const mid = yaw + k * ds * dir / 2; x += Math.sin(yaw) * back; z += Math.cos(yaw) * back; x -= Math.sin(mid) * ds * dir; z -= Math.cos(mid) * ds * dir; yaw += k * ds * dir; x -= Math.sin(yaw) * back; z -= Math.cos(yaw) * back;
      if (line && fixed === null) prog += ds * Math.max(0.1, Math.cos(line.yaw(prog) - yaw)); const sx = Math.sin(yaw), cx = Math.cos(yaw); let hit = false;
      for (const o of all) { const ox = o.x + o.vx * t - x, oz = o.z + o.vz * t - z, far = o.R + S.hl + 1.6; if (ox * ox + oz * oz > far * far || (o.queue && into.wait < H)) continue; let c = 1e9; for (let i = -1; i <= 1; i += 2 / 3) { const q = gapTo(o, x - sx * e * i, z - cx * e * i, t); if (q < c) c = q; } c -= r; if (o.soft) c += 0.25; if (!o.queue && c < tight) tight = c; if (c < margin && c < o.c0 - (o.c0 < 0.15 ? 0.004 : 0.04)) { if (o.queue) { into.wait = s - ds; into.who = o.body; into.lead = o.body ? Math.max(0, o.body.v * Math.cos(o.body.yaw - this.yaw)) : 0; } else hit = true; } }
      if ((n++ & 1) === 0) { const a = this.land.h(x - sx * S.hl * 0.7, z - cx * S.hl * 0.7) - this.land.h(x + sx * S.hl * 0.7, z + cx * S.hl * 0.7), b = this.land.h(x + cx * S.hw, z - sx * S.hw) - this.land.h(x - cx * S.hw, z + sx * S.hw), g = Math.max(Math.abs(a) / (S.hl * 1.4), Math.abs(b) / (S.hw * 2) * 1.25); if (g > (S.tracked ? 0.8 : 0.5)) hit = true; tilt = Math.max(tilt, g); mud += this.land.soft(x, z) * ds * 2; }
      if (hit) { into.free = s - ds; break; }
    }
    into.mud = mud; into.tilt = tilt; into.tight = tight; if (end) { end.x = x; end.z = z; end.yaw = yaw; } return into;
  }
  private ahead(v: number) { return clamp(4.4 + v * 0.95, 6, 14); }
  /** Curvature that swings the vehicle onto the line some way ahead */
  private curve(line: Path, x: number, z: number, yaw: number, prog: number, off: number, ld: number) { line.at(prog + ld, off, P); const b = this.shape.back, dx = P.x - x - Math.sin(yaw) * b, dz = P.z - z - Math.cos(yaw) * b, a = wrap(Math.atan2(-dx, -dz) - yaw); return Math.abs(a) > 1.5 ? Math.sign(a) * this.kmax : 2 * Math.sin(a) / Math.max(3, Math.hypot(dx, dz)); }

  private gather(bodies: Body[], R: number) {
    const o = this.obs; o.length = 0; if (this.ghost > 0) return; this.land.around(this.x, this.z, R, o); if (this.shape.tracked) for (let i = o.length - 1; i >= 0; i--) if (o[i].soft) { o[i] = o[o.length - 1]; o.pop(); }
    for (const m of this.land.men) { if (!m.alive || m.ride || m.ours !== this.friend) continue; const dx = m.pos[0] - this.x, dz = m.pos[2] - this.z; if (dx * dx + dz * dz < R * R) o.push(ob({ x: m.pos[0], z: m.pos[2], r: 0.4 })); }
    for (const b of bodies) { if (b === this) continue; const dx = b.x - this.x, dz = b.z - this.z; if (dx * dx + dz * dz > (R + 14) ** 2) continue; const past = this.passing.get(b), same = Math.cos(b.yaw - this.yaw), moving = Math.abs(b.v) > 0.4, turning = !!b.busy && !b.still && !this.busy, meet = moving && same < -0.4 && !turning && !this.busy;
      // Someone turning round swings wide, so stay clear of all of it. While turning, the way a moving vehicle is about to cover counts as taken.
      const on = this.busy && moving && !b.busy ? clamp(b.v * 1.7, -4, 9) : 0, wide = turning ? 1.1 : 0, pad = this.busy && !b.still ? 0.3 : 0.12; o.push(ob({ x: b.x - Math.sin(b.yaw) * on / 2, z: b.z - Math.cos(b.yaw) * on / 2, c: Math.cos(b.yaw), s: Math.sin(b.yaw), hx: b.shape.hw + pad + wide, hz: b.shape.hl + pad + wide * 1.8 + Math.abs(on) / 2, vx: meet ? -Math.sin(b.yaw) * b.v : 0, vz: meet ? -Math.cos(b.yaw) * b.v : 0, queue: !b.still && !meet && !(past !== undefined && past > this.land.now), body: b })); }
  }
  private static A: Look = { free: 0, wait: 0, lead: 0, who: null, mud: 0, tilt: 0, tight: 0 };
  /** Which side to take, if anything is in the way at all */
  private choose(line: Path, prog: number) {
    const H = clamp(13 + Math.abs(this.v) * 3.4, 17, 36), near = this.tries > 1 ? 0.12 : 0.38, L = this.look, S = this.shape, wide = this.tries > 2 ? [...OFFS, ...WIDE] : OFFS, room = this.known || this.side ? 0.12 : 0.3; let best = 1e9, pick = this.off;
    const rough = !!this.side || this.known; for (const o of wide) {
      const q = this.probe(line, prog, o, H, 1, null, Driver.A, near); if (o === 0 && q.free >= H && (!rough || (q.mud / H < 0.5 && q.tilt < 0.25))) { this.off = 0; Object.assign(L, q); return; }
      const cost = (q.free < H ? 30 + 90 * (1 - q.free / H) : 0) + Math.abs(o) * room + Math.abs(o - this.off) * 0.4 + (q.mud / H) * 9 * Math.min(1, S.sinks + 0.1) + Math.max(0, q.tilt - 0.2) * 30 + Math.max(0, 0.9 - q.tight) * 3 + (o * this.keep < 0 ? 0.3 : 0); if (cost < best) { best = cost; pick = o; Object.assign(L, q); }
    } this.off = pick;
  }
  /** Work out a way to a spot some metres on along the line, which may lie behind it. */
  private ponder(line: Path, at: number, on: number, bodies: Body[]) { this.gather(bodies, 34); const g = line.at(Math.min(line.len, at + on), 0, { x: 0, z: 0, yaw: 0 }); this.think = shuffle(this.land, [...this.obs], this.shape, this.x, this.z, this.yaw, g, this.land.hard(g.x, g.z) > 0.7 ? 3 : 5); this.doing = 'turn'; this.legs = []; }
  /** Drives the legs of a manoeuvre one after another, stopping to turn the wheels between them. False once it is over. */
  private follow(dt: number, plan: boolean): boolean {
    if (this.think) { this.move(dt, 0, this.shape.tracked ? 0 : Math.tan(this.steer) / this.shape.base, 4); if (Math.abs(this.v) > 0.01) return true; const q = this.think.next(); if (!q.done) return true; this.think = null; this.hopeless = !q.value; this.legs = q.value ?? []; this.balked = 0; if (this.legs[0]) this.leftOver = Math.abs(this.legs[0].s || this.legs[0].turn); return this.legs.length > 0; }
    const l = this.legs[0]; if (!l) return false; const S = this.shape; if (l.turn) { const a = this.yaw; this.pivot(dt, Math.sign(l.turn) * Math.min(0.5, this.leftOver * 1.5 + 0.05)); this.leftOver -= Math.abs(wrap(this.yaw - a)); if (this.leftOver < 0.03) { this.w = 0; this.nextLeg(); } return this.legs.length > 0; }
    const dir = Math.sign(l.s) as 1 | -1, set = S.tracked || Math.abs(Math.tan(this.steer) / S.base - l.k) < 0.012; if (plan) { const q = this.probe(null, 0, 0, Math.min(3, this.leftOver + 0.4), dir, l.k, Driver.A, 0.05), d = Math.min(q.free, q.wait); this.slack = d >= Math.min(3, this.leftOver + 0.4) - 0.9 ? 9 : d; if (this.slack < 0.6) { this.balked += 0.33; if (this.balked > 5) { this.legs = []; return false; } } } const was = this.odo;
    this.move(dt, set ? dir * Math.min(dir > 0 ? 2.2 : 1.6, Math.sqrt(2.4 * Math.max(0.02, this.leftOver)), Math.sqrt(3 * Math.max(0, this.slack - 0.3))) : 0, l.k, 4); this.leftOver -= this.odo - was; if (this.leftOver < 0.04) { this.v = 0; this.nextLeg(); } return this.legs.length > 0;
  }
  private nextLeg() { this.legs.shift(); const l = this.legs[0]; this.slack = 9; if (l) this.leftOver = Math.abs(l.s || l.turn); }
  /** Nobody can turn round in a queue all at once: the last one goes first, and the rest hold still meanwhile. */
  private crowded(bodies: Body[]) { for (const b of bodies) { if (b === this || b.still) continue; const dx = b.x - this.x, dz = b.z - this.z, d = Math.hypot(dx, dz); if (d < 14 && (b.busy || dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw) > d * 0.5)) return true; } return false; }
  /** Back up: along the line it came by, or on whichever lock opens the best way forward. Returns false when there is no room behind. */
  private reverse(metres: number, along: boolean, bodies: Body[]): boolean {
    const A = Driver.A; let best = 0, k = 0, room = 0; for (const f of along ? [0] : [this.keep, -this.keep, 0]) { const q = this.probe(null, 0, 0, metres, -1, f * this.kmax * 0.85, A, 0.25, Q), d = Math.min(q.free, q.wait); if (d < 1.6) continue; let open = 0;
      if (!along && this.path) { const keep: [number, number, number] = [this.x, this.z, this.yaw], line = this.side ?? this.path, prog = line.near(Q.x, Q.z, 0, line.len); this.x = Q.x; this.z = Q.z; this.yaw = Q.yaw; for (const o of OFFS) open = Math.max(open, this.probe(line, prog, o, 18, 1, null, A, 0.3).free - Math.abs(o) * 0.2); [this.x, this.z, this.yaw] = keep; } const score = open + d * 0.6 + 1; if (score > best) { best = score; k = f * this.kmax * 0.85; room = d; } }
    if (!best) { let who: Body | null = null, near = 16; for (const b of bodies) { if (b === this || b.still) continue; const dx = b.x - this.x, dz = b.z - this.z, d = Math.hypot(dx, dz); if (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw) > d * 0.7 && d < near) { near = d; who = b; } } if (who) who.asked = Math.max(who.asked, 7); return false; }
    this.doing = 'reverse'; this.slack = room; this.leg = Math.max(1.4, room - 0.3); this.legK = k; this.legAlong = along; this.legMax = 0; return true;
  }
  /** Leave the road for cover, or just to get away */
  private flee(panic: boolean) {
    if (!this.path) return; const r = this.rand, d = this.danger, A: Ob[] = []; let best = 1e9, bx = 0, bz = 0; for (let i = 0; i < 12; i++) {
      const s = i % 2 ? 1 : -1, out = panic ? 26 + r() * 26 : 8.5 + r() * 9, on = panic ? 14 + r() * 24 : 12 + r() * 16; this.path.at(this.prog + on, s * out, P); if (Math.abs(P.x) > 990 || Math.abs(P.z) > 990) continue; A.length = 0; this.land.around(P.x, P.z, 26, A); let c = r() * 3 + this.land.soft(P.x, P.z) * (panic ? 0 : 5);
      for (const o of A) { const g = gapTo(o, P.x, P.z, 0); if (g < this.shape.hl + 0.6) c += 40; else if (d && g < 16) { const tx = d.x - P.x, tz = d.z - P.z, l = Math.hypot(tx, tz) || 1; if (((o.x - P.x) * tx + (o.z - P.z) * tz) / l / Math.hypot(o.x - P.x, o.z - P.z) > 0.8) c -= Math.min(4, o.R); } }
      if (d) c -= Math.hypot(P.x - d.x, P.z - d.z) * (panic ? 0.12 : 0.05); const n = Math.abs(this.land.h(P.x + 2, P.z) - this.land.h(P.x - 2, P.z)) + Math.abs(this.land.h(P.x, P.z + 2) - this.land.h(P.x, P.z - 2)); c += n * 8; if (c < best) { best = c; bx = P.x; bz = P.z; } }
    if (best > 30) { this.hold = 6 + r() * 10; return; } const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), run = Math.max(3, Math.abs(this.v)); this.side = new Path([[this.x, this.z], [this.x + fx * run, this.z + fz * run], [bx, bz]], 2); this.sideAt = 0; this.sideV = panic ? 1.3 : 1; this.off = 0;
  }
  private act(m: Mood, bodies: Body[]) {
    this.mood = m; const r = this.rand; switch (m) { case 'push': this.rushing = 9 + r() * 7; break; case 'halt': this.hold = 9 + r() * 16; break; case 'back': this.gather(bodies, 26); if (!this.reverse(9 + r() * 9, true, bodies)) this.hold = 3; else this.hold = 7 + r() * 12; break; default: this.flee(m === 'panic'); }
  }

  /** Move on by dt seconds. `want` is false to stand still; `seen` says whether anyone could notice a cheat. */
  update(dt: number, bodies: Body[], want: boolean, seen = true) {
    this.rolled = this.left = this.right = this.spin = 0; if (dt <= 0) return; const S = this.shape, was = this.v; this.calm -= dt; this.rushing -= dt; if (this.ghost > 0) { this.ghost -= dt; if (seen) this.ghost = 0; } if (!this.bogged && this.sunk > 0) this.sunk = Math.max(0, this.sunk - dt * 0.12 - Math.abs(this.v) * dt * 0.5);
    if (this.next && (this.late -= dt) < 0) { const m = this.next; this.next = null; if (want && this.path && this.engine) this.act(m, bodies); }
    if (this.bogged) { this.wallow(dt, want); this.acc = 0; return; }
    if (this.face !== null) { // swing round on the move, easing off all the way
      const e = wrap(this.face - this.yaw), done = Math.abs(e) < 0.3 || (S.tracked && this.snag(Math.sign(e))) || (this.faceT -= dt) < 0 || (!S.tracked && this.odo - this.faceOdo > 9); if (S.tracked && !done && Math.abs(this.v) < 0.5) { this.pivot(dt, clamp(e * 1.4, -0.55, 0.55)); this.acc = 0; return; }
      this.move(dt, done || S.tracked ? 0 : Math.min(3, Math.max(1.5, Math.abs(e) * 2.6)), Math.sign(e) * this.kmax, 3.4); this.acc = (this.v - was) / dt; if (done && Math.abs(this.v) < 0.05) { this.face = null; this.w = 0; } return;
    }
    if (!this.engine || !this.path) { this.move(dt, 0, S.tracked ? this.pull : Math.tan(this.steer) / S.base, this.engine ? 4 : 0.9); this.acc = (this.v - was) / dt; return; }
    const line = this.side ?? this.path; if (!this.arrived || this.side) { if (this.side) this.sideAt = this.side.near(this.x, this.z, this.sideAt, this.sideAt + 8); else this.prog = this.path.near(this.x, this.z, this.prog - 1, this.prog + 8); } const at = this.side ? this.sideAt : this.prog, left = line.len - at, err = wrap(line.yaw(at) - this.yaw);
    let speed = this.cruise * (this.side ? this.sideV : this.rushing > 0 ? 1.3 : 1), k = 0, brake = 4; if (!want || this.arrived) speed = 0;
    if (this.hold > 0 && !this.side && this.doing !== 'reverse') { this.hold -= dt; speed = 0; }
    // Follow a side path to its end, sit there a while, then find the road again
    if (this.side && left < 1.2) { speed = 0; if (this.hold <= 0) this.hold = (this.mood === 'panic' ? 4 : 11) + this.rand() * 12; this.hold -= dt; if (this.hold <= 0) { this.side = null; this.hold = 0; this.off = 0; this.mood = null; this.prog = this.path.near(this.x, this.z, this.prog, this.prog + 90); } }
    const plan = (this.planT -= dt) < 0; if (plan) { this.planT = 0.28 + this.rand() * 0.1; if (speed > 0 || this.doing !== 'drive' || Math.abs(this.v) > 0.2) this.gather(bodies, clamp(20 + Math.abs(this.v) * 3, 22, 40)); }
    // Word gets round about a blocked street
    if (plan && this.reroute && this.heard !== this.land.shut.length && !this.side && this.doing === 'drive') { this.heard = this.land.shut.length; const s = this.land.shut[this.heard - 1]; if (s && this.land.now - s.t < 240) { const d = this.path.near(s.x, s.z, this.prog, this.path.len); this.path.at(d, 0, P); if (d > this.prog + 3 && Math.hypot(P.x - s.x, P.z - s.z) < 4 && this.divert()) return; } }
    if (this.asked > 0) { if (this.doing === 'drive' && Math.abs(this.v) < 0.3) { this.gather(bodies, 24); this.reverse(this.asked, true, bodies); } this.asked = 0; }
    if (this.doing === 'drive' && speed > 0 && Math.abs(err) > 1.75 && this.crowded(bodies) && (this.polite += dt) < 25) speed = 0; else if (this.doing === 'drive' && speed > 0 && Math.abs(err) > 1.75) { this.polite = 0; this.doing = 'turn'; this.flips = 0; this.slack = 4; this.turnTo = Math.sign(err) || 1; this.leg = 1; this.legMax = 0; }
    if (this.doing === 'turn' && (this.think || this.legs.length)) { if (want || Math.abs(this.v) > 0.05 || this.think) { if (!this.follow(dt, plan)) { this.doing = 'drive'; this.planT = 0; if (this.hopeless && Math.abs(err) > 1.2) this.hold = 5; } } else this.move(dt, 0, 0, 4); this.acc = (this.v - was) / dt; return; }
    if (this.doing === 'reverse') {
      if (plan) { const q = this.probe(null, 0, 0, Math.min(6, this.leg + 1), -1, this.legK, Driver.A, 0.2), d = Math.min(q.free, q.wait); this.slack = d; if (d < 0.6) this.leg = 0; } this.slack -= Math.abs(this.v) * dt; this.leg += Math.min(0, this.v) * dt; this.legMax += dt; if (this.legAlong) { line.at(at - 7, this.off, P); const b = S.back, dx = P.x - this.x - Math.sin(this.yaw) * b, dz = P.z - this.z - Math.cos(this.yaw) * b; this.legK = clamp(-2 * Math.sin(wrap(Math.atan2(dx, dz) - this.yaw)) / Math.max(4, Math.hypot(dx, dz)), -this.kmax, this.kmax); }
      speed = want && this.leg > 0 ? -Math.min(2, Math.sqrt(2 * 1.5 * this.leg) + 0.25, Math.sqrt(3 * Math.max(0, this.slack - 0.2)) + 0.05) : 0; k = this.legK; if ((this.leg <= 0 && this.v > -0.15) || this.legMax > 16) { this.doing = 'drive'; this.planT = 0; }
    } else if (this.doing === 'turn') {
      // Tracks turn on the spot. Wheels go forward and back on full lock until it points the right way.
      if (Math.abs(err) < 0.55 || (!want && Math.abs(this.v) < 0.1)) { this.doing = 'drive'; this.planT = 0; } if (Math.abs(err) > 0.4 && Math.abs(err) < 2.4) this.turnTo = Math.sign(err);
      if (S.tracked && plan && this.snag(Math.sign(err))) { this.w = 0; this.ponder(line, at, 7, bodies); this.acc = 0; return; }
      if (S.tracked) { speed = 0; k = 0; if (Math.abs(this.v) < 0.5) { this.pivot(dt, clamp(err * 1.4, -0.55, 0.55)); this.acc = 0; return; } }
      else {
        const dir = this.leg > 0 ? 1 : -1, moved = Math.abs(this.v) * dt; this.legMax += moved; this.slack -= moved;
        if (plan) { const see = (d: 1 | -1, f: number) => { const q = this.probe(null, 0, 0, 4, d, this.turnTo * d * f * this.kmax, Driver.A, 0.22); return Math.min(q.free, q.wait); }; this.slack = see(dir, 1); const pass = Driver.A.who, yielding = !!pass && Driver.A.wait <= Driver.A.free && Math.abs(pass.v) > 0.4; line.at(at, 0, P); const lat = Math.hypot(P.x - this.x, P.z - this.z), away = -dir * (Math.sin(this.yaw) * (this.x - P.x) + Math.cos(this.yaw) * (this.z - P.z)) > 0;
          if (!yielding && (this.slack < 1 || (lat > 1.6 + this.turnRoom && away && this.legMax > 2.5) || this.legMax > 13)) { this.leg = -dir; this.slack = see(-dir as 1 | -1, 1); this.legMax = 0; if (++this.flips > 4 || this.slack < 1.6) { this.ponder(line, at, 9, bodies); this.move(dt, 0, 0, 4); return; } } }
        const go = this.leg > 0 ? 1 : -1; speed = want ? go * Math.min(go > 0 ? 2.4 : 1.7, Math.sqrt(3 * Math.max(0, this.slack - 0.3))) : 0; if (this.v * go < -0.1) speed = 0; k = this.turnTo * go * this.kmax; }
    } else {
      if (plan && (speed > 0 || Math.abs(this.v) > 0.3)) this.choose(line, at); const L = this.look; k = this.curve(line, this.x, this.z, this.yaw, at, this.off, this.ahead(Math.abs(this.v)));
      if (speed > 0) {
        speed = Math.min(speed, Math.sqrt(grip(Math.abs(k)) / Math.max(0.004, Math.abs(k))), Math.sqrt(1.4 * Math.max(0.12, left))); for (let d = 4; d < 4 + this.v * 2.6; d += 4) { const c = Math.abs(wrap(line.yaw(at + d + 4) - line.yaw(at + d))) / 4; speed = Math.min(speed, Math.sqrt(grip(c) / Math.max(0.004, c) + 3 * d)); } for (const g of this.path.gates) if (g > at - 6 && !this.side) { speed = Math.min(speed, Math.sqrt(20 + 2.6 * Math.max(0, g - at - 8))); break; }
        const hard = this.land.hard(this.x, this.z); if (hard < 0.35) speed = Math.min(speed, lerp(S.rough, S.mud, this.expo) * (this.mood === 'panic' || this.rushing > 0 ? 1.25 : 1)); if (L.tilt > 0.24) speed = Math.min(speed, 3); if (L.tight < 0.7) speed = Math.min(speed, 3.4); if (this.limp) speed = Math.min(speed, this.crawl);
        speed = Math.min(speed, Math.sqrt(2 * 1.9 * Math.max(0, L.free - 1))); const gap = 2.6 + Math.abs(this.v) * 1.1; if (L.who && L.wait < 34) speed = Math.min(speed, Math.max(0, L.lead * clamp((L.wait - 0.4) / 1.6, 0, 1) + (L.wait - gap) * 0.55));
        if (this.v < 0.25 && speed < 0.3 && left > 1) this.jam(dt, L, left, bodies, seen); else if (this.v > 0.8) { this.stuck = Math.max(0, this.stuck - dt); this.waited = 0; if (at > this.triedAt + 18) this.tries = 0; }
      }
      if (this.side && this.stuck > 5) { this.side = null; this.hold = 5; this.stuck = 0; }
      if (!this.side && left < 0.6) this.arrived = true;
    }
    // A dead wheel drags its side
    if (this.limp && Math.abs(this.v) > 0.3) k -= this.limp * 0.035 * Math.sin(this.odo * 0.7 + 1);
    this.move(dt, speed, k, brake); this.acc = (this.v - was) / dt; this.sink();
  }
  /** Standing still when it wants to go: wait, back up and try another way, and in the end squeeze past. */
  private jam(dt: number, L: Look, left: number, bodies: Body[], seen: boolean) {
    if (L.who && L.wait <= L.free) { this.waited += dt; if (this.waited > 9 + this.patience * 6) { this.passing.set(L.who, this.land.now + 25); this.waited = 0; this.planT = 0; } if (left < 14 && this.waited > 5 && !this.side) this.arrived = true; return; }
    this.stuck += dt; if (this.stuck < this.patience) return; this.stuck = 0; if (left < 13 && !this.side && this.tries) { this.arrived = true; return; } this.tries++; this.triedAt = this.prog; if (this.side) { this.side = null; this.off = 0; }
    
    if (this.tries === 2 || this.tries === 6) { this.hopeless = false; this.ponder(this.path!, this.prog, Math.min(this.rem, L.free + this.shape.hl + (this.tries === 2 ? 13 : 20)), bodies); return; }
    if (this.tries > 1 && this.reroute && this.path) { this.path.at(this.prog + this.shape.hl + Math.min(L.free, 20) + 1.5, 0, P); const S = this.land.shut; if (!S.some((s) => Math.hypot(s.x - P.x, s.z - P.z) < 3 && this.land.now - s.t < 60)) S.push({ x: P.x, z: P.z, t: this.land.now }); this.heard = S.length; if (this.divert()) return; }
    // Out of ideas. Nobody ever sees it slip through: with someone watching, it sits there, and in the end the crew walks.
    if (this.tries > 5 && !seen) { this.ghost = 7; this.cheats++; this.tries = 0; this.off = 0; this.planT = 0; return; } if (this.tries > 9) { this.tries = 6; this.hold = 10; if (++this.given > 2 && !this.friend) { this.beaten = true; this.engine = false; } return; } this.gather(bodies, 28); this.reverse(4.5 + this.tries * 1.6, false, bodies);
  }
  /** Nobody is driving any more: it rolls on a little and stops. */
  coast(dt: number) { this.rolled = this.left = this.right = this.spin = 0; this.move(dt, 0, this.pull || (this.shape.tracked ? 0 : Math.tan(this.steer) / this.shape.base), 4.5); this.acc = 0; }
  /** Would swinging a little further that way put a corner into something? */
  private snag(dir: number) { const S = this.shape, r = S.hw * 0.98, e = S.hl - S.hw * 0.8, room = (yaw: number) => { let c = 1e9; for (const o of this.obs) if ((o.x - this.x) ** 2 + (o.z - this.z) ** 2 < (o.R + S.hl + 1) ** 2) for (let i = -1; i <= 1; i += 2 / 3) c = Math.min(c, gapTo(o, this.x - Math.sin(yaw) * e * i, this.z - Math.cos(yaw) * e * i, 0)); return c - r; }, a = room(this.yaw + dir * 0.14); return a < 0.36 && a < room(this.yaw) - 0.005; }
  private pivot(dt: number, rate: number) { this.w = toward(this.w, rate, 0.9 * dt); this.yaw = wrap(this.yaw + this.w * dt); this.v = toward(this.v, 0, 4 * dt); const a = this.w * this.shape.hw * 0.85 * dt; this.left = -a; this.right = a; this.odo += Math.abs(a); this.steer = 0; }
  private move(dt: number, speed: number, k: number, brake: number) {
    const S = this.shape, slow = (speed >= 0 ? this.v > speed : this.v < speed) || this.v * speed < 0; this.v = toward(this.v, speed, (slow ? brake : S.up) * dt); if (Math.abs(this.v) < 1e-3 && speed === 0) this.v = 0; const v = this.v;
    if (S.tracked) this.w = toward(this.w, clamp(k * v, -0.6, 0.6), 1.4 * dt); else { this.steer = toward(this.steer, clamp(Math.atan(S.base * clamp(k, -this.kmax, this.kmax)), -S.lock, S.lock), (0.75 - 0.03 * Math.abs(v)) * dt); this.w = v * Math.tan(this.steer) / S.base; }
    if (S.tracked) this.steer = 0; if (v === 0 && !S.tracked) return; if (v === 0) this.w = toward(this.w, 0, 3 * dt);
    // The rear axle rolls straight ahead; the nose swings. Tracks turn about the middle.
    const b = S.back, d = v * dt, mid = this.yaw + this.w * dt / 2; this.x += Math.sin(this.yaw) * b - Math.sin(mid) * d; this.z += Math.cos(this.yaw) * b - Math.cos(mid) * d; this.yaw = wrap(this.yaw + this.w * dt); this.x -= Math.sin(this.yaw) * b; this.z -= Math.cos(this.yaw) * b;
    this.odo += Math.abs(d); this.rolled = d; const a = this.w * S.hw * 0.85 * dt; this.left = d - a; this.right = d + a;
  }
  /** Soft ground takes hold of whoever stays on it for long. Crossing a verge is not enough. */
  private sink() {
    const d = Math.abs(this.rolled); if (!d) return; const S = this.shape, soft = this.land.hard(this.x, this.z) > 0.3 ? 0 : this.land.soft(this.x, this.z) * (0.62 + 0.75 * vnoise(this.x / 9, this.z / 9, 77)); this.expo += (clamp(soft, 0, 1) - this.expo) * Math.min(1, d / 7); if (this.firm > 0) { this.firm -= d; return; }
    const deep = Math.max(0, this.expo - 0.5) * 2, slip = Math.abs(this.v) < 2 ? 1.3 : 1; this.spin = deep * 0.35 * clamp(this.acc, 0, 1); if (deep > 0 && this.rand() < d * 0.0045 * deep * S.sinks * slip * (this.known ? 0.12 : 1) * (this.friend ? 0.4 : 1)) this.bog();
  }
  /** Sink in now. `mired` means for good, since before anyone was looking. */
  bog(mired = false) { if (mired) { this.mired = true; this.sunk = 0.85; } else if (this.bogged || this.land.hard(this.x, this.z) > 0.3) return; this.bogged = true; this.v = 0; this.w = 0; this.bogT = 0; this.cycles = 0; this.rocks = 4 + Math.floor(this.rand() * 5); this.doing = 'drive'; this.rock = 0; }
  /** Wheels turning, going nowhere: forward, back, forward, a little further each time, until it climbs out or the driver gives up. */
  private wallow(dt: number, want: boolean) {
    this.sunk = Math.min(1, this.sunk + dt * (this.sunk < 0.6 ? 0.3 : 0.035)); this.doing = 'bog'; this.steer = toward(this.steer, Math.sin(this.bogT * 0.9) * this.shape.lock * 0.6, 0.5 * dt); if (this.beaten || !want || !this.engine) { this.v = 0; return; }
    this.bogT += dt; if (this.mired && Math.floor(this.bogT / 13.5 + (this.nerve + 1) * 2) % 3) { this.v = 0; return; } /* the driver rests between goes */ const T = 2.7, f = this.bogT % T / T, on = f < 0.42 ? 1 : f > 0.52 && f < 0.92 ? -1 : 0, reach = Math.min(0.42, 0.12 + this.cycles * 0.05), to = on * reach, d = clamp(to - this.rock, -0.55 * dt, 0.55 * dt); this.rock += d; this.x -= Math.sin(this.yaw) * d; this.z -= Math.cos(this.yaw) * d; this.v = 0;
    const roll = on * (3.6 + 1.6 * Math.sin(this.bogT * 5)) * dt; this.rolled = this.left = this.right = roll; this.spin = on ? 1 : 0;
    const n = Math.floor(this.bogT / T); if (n > this.cycles) { this.cycles = n; if (this.mired) return; if (this.rand() < (this.friend ? 0.3 : 0.13) + n * 0.02 + (this.shape.tracked ? 0.2 : 0)) this.free(); else if (n >= this.rocks) { if (this.friend || this.rand() < 0.45) this.free(); else this.beaten = true; } }
  }
  private free() { this.bogged = false; this.doing = 'drive'; this.expo = 0; this.firm = 90; this.v = 0.4; this.rock = 0; this.planT = 0; if (this.side) { this.side = null; this.hold = 0; } if (this.path) this.prog = this.path.near(this.x, this.z, this.prog, this.prog + 60); }
}

/** How the body sits on its wheels: follows the ground under them and leans a little when it brakes, pulls away or corners. */
export class Ride {
  y = 0; pitch = 0; roll = 0; private lean = 0; private leanV = 0; private dive = 0; private diveV = 0; private set = false;
  /** `dig`, `nose`: how far the back and front go down when it is stuck in the mud, `list` how far it leans over then */
  constructor(private hx: number, private hz: number, private dig = 0.2, private nose = 0.2, private list = 0) {}
  update(dt: number, x: number, z: number, yaw: number, acc: number, side: number, sunk: number, h: (x: number, z: number) => number) {
    const s = Math.sin(yaw), c = Math.cos(yaw), X = this.hx, Z = this.hz, at = (u: number, v: number) => h(x + c * u + s * v, z - s * u + c * v), a = at(-X, -Z), b = at(X, -Z), e = at(-X, 0), f = at(X, 0), g = at(-X, Z), i = at(X, Z), ends = (a + b + g + i) / 4, mid = (e + f) / 2;
    const y = ends * 0.7 + mid * 0.3 + Math.max(0, mid - ends) * 0.35 - sunk * (this.dig + this.nose) / 2, p = Math.atan2(a + b - g - i, 4 * Z) + sunk * Math.atan2(this.dig - this.nose, 2 * Z), r = Math.atan2(b + f + i - a - e - g, 6 * X) + sunk * this.list, k = this.set && dt ? 1 - Math.exp(-dt * 13) : 1; this.set = true;
    this.y += (y - this.y) * k; const n = Math.ceil(dt / 0.02); for (let q = 0; q < n; q++) { const t = dt / n; this.diveV += ((clamp(acc * 0.0065, -0.02, 0.014) - this.dive) * 46 - this.diveV * 6) * t; this.dive += this.diveV * t; this.leanV += ((clamp(-side * 0.011, -0.022, 0.022) - this.lean) * 42 - this.leanV * 5) * t; this.lean += this.leanV * t; }
    this.pitch += (p + this.dive - this.pitch) * k; this.roll += (r + this.lean - this.roll) * k;
  }
}
