import * as THREE from 'three';
import { Builder, boxAt, Soup, world, type Frame, type Shape } from './city-mesh';
import { FIN, LOOSE, PLAIN, STYLES, STYLE_IDS } from './city-facade';
import { KERB, LN } from './city-ground';
import type { Floors, Shell, Throw } from './city';
import type { Box, ColliderGrid } from './kit';
import { clamp, hash2, rng, smooth, vnoise, type Rand } from './noise';
import type { Vec3 } from './physics';
import type { P2 } from './maps';

// How the blocks of Kesten come down. Every storey stands on its walls and on columns inside. A heavy blast takes some of them out for good,
// and once too few are left everything above goes: the storeys drop and lean towards the hole, break into the slabs and wall panels they
// were built from as they reach the pile, and leave a heap of rubble with a jagged stump in it.

/** Holes smaller than this never touch what carries a building: a strike drone opens 1.9 m, a Hellfire 3, a guided bomb 8.7 */
export const HEAVY = 2.4;
const POST = 1.7, BAY = 3.2, G = 9.81, UP = new THREE.Vector3(0, 1, 0), PLASTER = [0xe9e2d2, 0xd9c7a8, 0xb9c9c4, 0xd8b5a0, 0xe6e6e2, 0xc9d0b4];
/** Rooms are darker than the street */
const dim = (c: number) => [16, 8, 0].reduce((o, s) => o | (((c >> s) & 255) * 0.55) << s, 0);
/** Columns inside a storey, in the plan of the ground floor */
export function posts(s: Shape): P2[] {
  const { w, d } = s.v, r = Math.min(s.v.r ?? 0, w / 2, d / 2), row = (L: number) => { const n = Math.max(1, Math.round((L - 5.4) / 5.5) + 1); return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : (i / (n - 1) - 0.5) * (L - 5.4))); };
  return row(w).flatMap((u) => row(d).map((z): P2 => [u, z])).filter(([u, z]) => Math.hypot(Math.max(0, Math.abs(u) - w / 2 + r), Math.max(0, Math.abs(z) - d / 2 + r)) <= Math.max(r - 1, 0.01));
}
/** Stacks of storeys that stand on one another, from the ground up */
export function chainsOf(vols: Floors[]): Floors[][] {
  const left = [...vols].sort((a, b) => a.shape.v.y - b.shape.v.y), out: Floors[][] = [];
  for (const f of left) { const v = f.shape.v, on = v.y < 1 ? undefined : out.find((c) => { const t = c[c.length - 1].shape, q = t.v, x = v.x - q.x, z = v.z - q.z, k = Math.cos(q.yaw), s = Math.sin(q.yaw); return Math.abs(q.y + t.H - v.y) < 0.3 && Math.abs(x * k - z * s) < q.w / 2 && Math.abs(x * s + z * k) < q.d / 2; }); if (on) on.push(f); else out.push([f]); }
  return out;
}
/** What a storey has left to stand on. `lost` is the share that is gone, `lean` how far what remains sits to one side, `to` the way it would tip. */
export function footing(f: Floors, k: number): { lost: number; lean: number; to: P2 } {
  const s = f.shape, P = posts(s), N = s.bays + P.length; let all = 0, left = 0, x = 0, z = 0; const cut = f.cut, bare = s.bare(k);
  if (!bare) for (const q of s.sides) { const w = q.L / q.nb / BAY; for (let i = 0; i < q.nb; i++) { all += w; if (cut?.[k * N + q.b0 + i]) continue; const t = (i + 0.5) / q.nb; left += w; x += (q.a[0] + (q.b[0] - q.a[0]) * t) * w; z += (q.a[1] + (q.b[1] - q.a[1]) * t) * w; } }
  P.forEach(([u, v], i) => { all += POST; if (cut?.[k * N + s.bays + i]) return; left += POST; x += u * POST; z += v * POST; }); if (left > 0) { x /= left; z /= left; } const l = Math.hypot(x, z), c = Math.cos(s.v.yaw), q = Math.sin(s.v.yaw), u = l > 0.05 ? -x / l : 0, v = l > 0.05 ? -z / l : 1;
  return { lost: all ? 1 - left / all : 0, lean: Math.min(1, l / (Math.min(s.v.w, s.v.d) / 2)), to: [c * u + q * v, -q * u + c * v] };
}
/** Whether that is too little, with so many storeys on top of it */
export const gives = (q: { lost: number; lean: number }, above: number) => q.lost > 0.12 && q.lost + 0.5 * q.lean >= 0.4 + 0.055 * clamp((above - 14) / 16, 0, 1);

/** What a falling building needs from the city round it */
export interface Ground {
  mat: THREE.Material; group: THREE.Group; grid: ColliderGrid; /** Put what hangs on the walls in step with what stands of them */ hang: (f: Floors) => void; /** Height of whatever stands on each 2 m of the city */ tops: Float32Array; shells: Shell[]; mine: (id: number) => boolean;
  /** Leave a stack out of the city's own meshes, or draw it again */ hide: (f: Floors, on: boolean) => void; walls: (f: Floors) => void; /** Earlier falls whose stump this one takes with it */ over: (f: Fall) => Fall[]; guts: (s: Shell) => void; upload: (f: Floors) => void; toss: Throw; cloud: (p: Vec3, v: Vec3, k: number) => void; fall: (at: Vec3, volume: number, r: number, within: (p: ArrayLike<number>) => boolean, o: { count: boolean; after: number }) => void; relight: (x: number, z: number, r: number, h: number) => () => void;
}
const cellOf = (x: number, z: number) => { const i = Math.round((x + 1024) / 2), j = Math.round((z + 1024) / 2); return i < 0 || j < 0 || i >= LN || j >= LN ? -1 : j * LN + i; };

/** Work out a part of the shade map again after something came down (see shadeMap in city-ground.ts) */
export function reshade(tops: Float32Array, shade: Float32Array, sun: THREE.Vector3, i0: number, j0: number, i1: number, j1: number) {
  const hl = Math.hypot(sun.x, sun.z) || 1e-6, dx = sun.x / hl, dz = sun.z / hl, big = Math.max(Math.abs(dx), Math.abs(dz)), drop = 2 / big * sun.y / hl, byX = Math.abs(dx) >= Math.abs(dz), step = (byX ? dx : dz) > 0 ? 1 : -1, slip = (byX ? dz : dx) / big, [a0, a1, b0, b1] = byX ? [i0, i1, j0, j1] : [j0, j1, i0, i1], at = (p: number, c: number) => { if (c < 0 || c >= LN) return 0; const o = byX ? c * LN + p : p * LN + c; return Math.max(shade[o], tops[o]); };
  for (let n = 0; n <= a1 - a0; n++) { const a = step > 0 ? a1 - n : a0 + n, p = a + step; for (let b = b0; b <= b1; b++) { let v = 0; if (p >= 0 && p < LN) { const q = b + slip, q0 = Math.floor(q), f = q - q0; v = Math.max(0, at(p, q0) * (1 - f) + at(p, q0 + 1) * f - drop); } shade[byX ? b * LN + a : a * LN + b] = v; } }
}
/** One storey, or a few, moving as one until it reaches the pile */
interface Deck { y: number; h: number; x: number; z: number; w: number; d: number; yaw: number; low: boolean; out: boolean; from: number; to: number; p: THREE.Vector3; q: THREE.Quaternion; v: THREE.Vector3; box: Box | null }
const enum St { held, loose, settling, still }
/** One stack coming down. The pieces are all in one mesh, moved here rather than on the card, so they cast shadows and keep the windows they had. */
export class Fall {
  group = new THREE.Group(); done = false; /** Seconds since it gave way */ t = 0; /** When that was */ t0 = 0; r: number; volume: number; private r1: Rand; private mesh!: THREE.Mesh; private heaps: { m: THREE.Mesh; y: number }[] = []; private stump: THREE.Mesh | null = null; private stumpBox: Box[] = []; private boxes: Box[] = []; private heaped = false; private old: [number, number][] = []; private unlit: (() => void) | null = null; private before: number[]; private kids: Box[] = [];
  private F: Frame; private w: number; private d: number; /** Height the storeys give way at, and of the floor that catches them */ private yk: number; private deck: Deck[] = []; private height: number; private grown = 0; private s = 0; private u = 0; private a = 0; private o = 0; private dustT = 0; private surged = false; private boxT = 0; private lean: number; private axis: THREE.Vector3; private shift = 0;
  // Pieces: where they are, how they turn, and what they are doing
  private n = 0; private P!: Float32Array; private Q!: Float32Array; private V!: Float32Array; private W!: Float32Array; private O!: Float32Array; private T!: Float32Array; private Z!: Float32Array; private S!: Uint8Array; private M!: Float32Array; private D!: Uint16Array; private A!: Uint32Array; private E!: Uint32Array; private H!: Float32Array; private rad!: Float32Array; private wall!: Uint8Array; private loc!: Float32Array; private nor!: Int8Array;
  // The heap: height over every metre or so, inside a turned frame
  private nu = 0; private nv = 0; private cell = 1; private hu = 0; private hv = 0; private low!: Float32Array; private top: Float32Array | null = null;
  constructor(private c: Ground, public s0: Shell, /** Everything that comes down, bottom first */ public parts: { f: Floors; from: number }[], /** All the way to the ground, rather than off the top of what stands */ public total: boolean, /** Storey that gave way */ at: { f: Floors; k: number }, public dir: P2, private lit: number) {
    const base = total ? parts[0].f : at.f, v = base.shape.v, k = at.f.shape; this.r1 = rng(s0.b.id * 97 + Math.round(v.x * 7 + v.z * 3) + at.k); this.w = v.w; this.d = v.d; this.F = { ...base.shape.F, y: 0 }; this.yk = k.F.y + at.k * k.v.fh; this.before = parts.map((p) => p.f.n);
    const end = parts[parts.length - 1].f.shape, y1 = end.F.y + end.H, y0 = total ? KERB : this.yk; this.height = y1 - y0; this.volume = parts.reduce((n, p) => n + p.f.shape.v.w * p.f.shape.v.d * (p.f.n - p.from) * p.f.shape.v.fh, 0) * 0.03; this.r = Math.hypot(v.w, v.d) / 2 + this.spread; this.lean = Math.min(1, footing(at.f, at.k).lean); this.axis = new THREE.Vector3(dir[1], 0, -dir[0]);
  }
  private get spread() { return clamp(2 + this.height * 0.11, 2.5, 10); }

  // ------------------------------------------------------------ building the pieces, a step at a time

  /** Cut the storeys into wall panels, floor slabs and what stood on the roof. */
  *cut(): Generator<void> {
    const r = this.r1, B = new Builder(new Soup()), S = B.soup, list: { a: number; b: number; deck: number; thin: Vec3; h: number; wall: boolean }[] = []; let storeys = 0, per = 0; for (const { f, from } of this.parts) { const s = f.shape; storeys += f.n - from; per = Math.max(per, s.sides.reduce((n, q) => n + q.L, 0) / 4.6 + s.v.w * s.v.d / 40 + 4); } const gs = clamp(Math.ceil(storeys * per / 430), 1, 5);
    const piece = (deck: number, thin: Vec3, h: number, wall: boolean, make: () => void) => { const a = S.n; make(); if (S.n > a) list.push({ a, b: S.n, deck, thin, h, wall }); };
    for (const { f, from } of this.parts) {
      const s = f.shape, v = s.v, id = STYLE_IDS.indexOf(v.style), seed = (this.s0.b.seed + this.s0.vols.indexOf(f) * 17) & 255, homes = STYLES[v.style].m[2] === 0 || v.style === 'hotel', runs: { q: Shape['sides'][number]; a: number; b: number }[][] = []; let run: { q: Shape['sides'][number]; a: number; b: number }[] = [], L = 0;
      for (const q of s.sides) { if (q.arc) { run.push({ q, a: 0, b: 1 }); if ((L += q.L) > 4) { runs.push(run); run = []; L = 0; } continue; } if (run.length) { runs.push(run); run = []; L = 0; } const n = Math.max(1, Math.min(q.nb, Math.round(q.L / 4.6))); for (let i = 0; i < n; i++) runs.push([{ q, a: Math.round(i * q.nb / n), b: Math.round((i + 1) * q.nb / n) }]); } if (run.length) runs.push(run);
      const slab = (deck: number, y: number, t: number, roof: boolean) => { const fr = s.frame(t), w = v.w * fr.sx - 0.3, d = v.d * fr.sz - 0.3, nx = Math.max(1, Math.round(w / 4.8)), nz = Math.max(1, Math.round(d / 4.8)), rr = Math.min(v.r ?? 0, w / 2, d / 2), fin = v.roof === 'green' ? 'sedum' : v.roof === 'deck' ? 'decking' : 'gravel'; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const u = ((i + 0.5) / nx - 0.5) * w, z = ((j + 0.5) / nz - 0.5) * d; if (rr > 1 && Math.hypot(Math.max(0, Math.abs(u) - w / 2 + rr), Math.max(0, Math.abs(z) - d / 2 + rr)) > rr - 1.5) continue; piece(deck, [0, 1, 0], 0.15, false, () => { B.box(fr.F, u, y - 0.15, z, w / nx - 0.04, 0.28, d / nz - 0.04, 'concrete', 0xb4b1a8, { skip: 't' }); B.box(fr.F, u, y - 0.15, z, w / nx - 0.04, 0.28, d / nz - 0.04, roof ? fin : 'inner', roof ? fin === 'decking' ? 0xa98058 : 0xb9b6ac : homes ? 0x9a7a58 : 0x8d9192, { skip: 'fklrb', seed: 40 }); }); } };
      for (let k = from; k < f.n; k += gs) {
        yield;
        const K = Math.min(gs, f.n - k), y0 = k * v.fh, y1 = (k + K) * v.fh, last = k + K >= v.n, t = clamp((k + K / 2) / v.n, 0, 1), fr = s.frame(t), deck = this.deck.length, wy = s.F.y + y0; this.deck.push({ y: wy, h: y1 - y0, x: v.x, z: v.z, w: v.w * fr.sx, d: v.d * fr.sz, yaw: fr.F.yaw, low: wy < this.yk - 0.1, out: false, from: list.length, to: 0, p: new THREE.Vector3(v.x, wy, v.z), q: new THREE.Quaternion(), v: new THREE.Vector3(), box: null });
        if (!s.bare(k)) for (const list2 of runs) { let whole = false; for (const g of list2) for (let j = 0; j < K; j++) for (let i = 0; i < g.b - g.a || (g.q.arc && i < 1); i++) if (f.state[(k + j) * s.bays + g.q.b0 + (g.q.arc ? 0 : g.a + i)] !== 255) whole = true; if (!whole) continue;
          const g0 = list2[0].q, nx = -(g0.b[1] - g0.a[1]) / g0.L, nz = (g0.b[0] - g0.a[0]) / g0.L, c = Math.cos(fr.F.yaw), q0 = Math.sin(fr.F.yaw), paint = homes ? dim(PLASTER[Math.floor(r() * PLASTER.length)]) : 0x85847f;
          piece(deck, [c * nx + q0 * nz, 0, -q0 * nx + c * nz], 0.12, true, () => list2.forEach((g, gi) => {
            const q = g.q, nb = q.nb, t0 = q.arc ? 0 : g.a / nb, t1 = q.arc ? 1 : g.b / nb, X = (tt: number) => q.a[0] + (q.b[0] - q.a[0]) * tt, Zz = (tt: number) => q.a[1] + (q.b[1] - q.a[1]) * tt, h0 = last && v.slant ? s.top(X(t0)) : y1, h1 = last && v.slant ? s.top(X(t1)) : y1, p = (tt: number, y: number): Vec3 => s.p(X(tt), y, Zz(tt)), a = p(t0, y0), b = p(t1, y0), e = p(t1, h1), d = p(t0, h0), l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, n: Vec3 = [-(b[2] - a[2]) / l * 0.24, 0, (b[0] - a[0]) / l * 0.24], inn = (m: Vec3): Vec3 => [m[0] - n[0], m[1], m[2] - n[2]], [A, Bb, C, Dd] = [a, b, e, d].map(inn), u0 = q.b0 + t0 * nb, u1 = q.b0 + t1 * nb, o = { seed, bw: q.L / nb, fh: v.fh, at: s.at };
            S.quad([a, b, e, d], [u0, y0 / v.fh, u1, y0 / v.fh, u1, h1 / v.fh, u0, h0 / v.fh], K === 1 ? s.look(k).id : id, K === 1 ? s.look(k).col : v.col, { ...o, flag: 0 }); if (!q.arc) for (let j = 0; j < K; j++) s.railsIn(B, q, g.a, g.b, k + j); S.quad([Bb, A, Dd, C], [u1, y0 / v.fh, u0, y0 / v.fh, u0, h0 / v.fh, u1, h1 / v.fh], id, paint, { ...o, flag: LOOSE | PLAIN }); const edge = (w: Vec3[], L2: number) => S.quad(w, [0, 0, L2, 0, L2, 0.24, 0, 0.24], FIN.concrete, 0xa9a69e); edge([d, e, C, Dd], l); edge([A, Bb, b, a], l); if (!gi) edge([A, a, d, Dd], y1 - y0); if (gi === list2.length - 1) edge([b, Bb, C, e], y1 - y0);
            const rim = last ? v.crown ?? (v.roof === 'gable' || v.roof === 'none' || v.slant ? 0 : v.roof === 'deck' ? 0.35 : 0.85) : 0; if (rim) { const up = (m: Vec3): Vec3 => [m[0], m[1] + rim, m[2]], R = [d, e, up(e), up(d)], cr = !!v.crown, col = v.style === 'brick' || v.style === 'timber' ? 0xc9c6bd : 0x9ba0a2; S.quad(R, cr ? [u0, v.n, u1, v.n, u1, v.n + rim / v.fh, u0, v.n + rim / v.fh] : [0, 0, l, 0, l, rim, 0, rim], cr ? id : FIN.smooth, cr ? v.col : col, cr ? { ...o, flag: 1 } : {}); S.quad([C, Dd, up(Dd), up(C)], [0, 0, l, 0, l, rim, 0, rim], cr ? FIN.slats : FIN.smooth, cr ? 0x5d656a : col); if (!cr) S.quad([up(d), up(e), up(C), up(Dd)], [0, 0, l, 0, l, 0.24, 0, 0.24], FIN.smooth, col); }
          })); }
        for (let j = 1; j <= K; j++) if (j === K || (gs > 2 && j % 2 === 0)) slab(deck, y0 + j * v.fh, clamp((k + j) / v.n, 0, 1), last && j === K && v.roof !== 'gable' && v.roof !== 'none' && !v.slant);
        const w = v.w * fr.sx, d = v.d * fr.sz, ins = Math.min(5.5, Math.min(w, d) * 0.38), cw = w - ins * 2, cd = d - ins * 2, ym = (y0 + y1) / 2, room = dim(PLASTER[Math.floor(r() * PLASTER.length)]); for (const e of [-1, 1]) { piece(deck, [Math.sin(fr.F.yaw), 0, Math.cos(fr.F.yaw)], 0.1, true, () => B.box(fr.F, 0, ym, e * cd / 2, cw, y1 - y0 - 0.3, 0.2, 'inner', room)); piece(deck, [Math.cos(fr.F.yaw), 0, -Math.sin(fr.F.yaw)], 0.1, true, () => B.box(fr.F, e * cw / 2, ym, 0, 0.2, y1 - y0 - 0.3, cd, 'inner', room)); }
        if (!last) continue; const R = { ...s.frame(1).F, y: s.F.y + s.H }, W = v.w * s.frame(1).sx, Dp = v.d * s.frame(1).sz, inner = Math.min(W, Dp);
        if (v.roof === 'gable') { const x = v.w >= v.d, gw = x ? v.w : v.d, gd = x ? v.d : v.w, up = v.rise ?? 3, a = Math.atan2(up, gd / 2), H: Frame = { ...R, yaw: v.yaw + (x ? 0 : Math.PI / 2) }, S2 = Math.hypot(up, gd / 2) + 0.35, n = Math.max(1, Math.round(gw / 4.5)); for (const e of [-1, 1]) { for (let i = 0; i < n; i++) piece(deck, [Math.sin(H.yaw) * e * Math.sin(a), Math.cos(a), Math.cos(H.yaw) * e * Math.sin(a)], 0.08, false, () => B.box(H, ((i + 0.5) / n - 0.5) * gw, up / 2 - Math.sin(a) * 0.175 + 0.06, e * (gd / 4 + Math.cos(a) * 0.175), gw / n, 0.16, S2, 'tiles', v.tile ?? 0x9c4a30, { rx: e * a, end: 'smooth' })); piece(deck, [Math.cos(H.yaw), 0, -Math.sin(H.yaw)], 0.12, true, () => { const T = (z: number, y: number) => world(H, e * (gw / 2 - 0.02), y, z), A = T(e * gd / 2, 0), C = T(-e * gd / 2, 0), top = T(0, up), uv = [0, 0, gd, 0, gd / 2, up, gd / 2, up], fin = FIN[v.style === 'brick' ? 'brick' : v.style === 'timber' || v.style === 'plant' ? 'boards' : 'smooth']; S.quad([A, C, top, top], uv, fin, v.col); S.quad([C, A, top, top], uv, FIN.inner, 0xc9c1b0); }); } continue; }
        if (v.roof === 'none' || v.slant || inner < 9) continue; const big = inner > 20, bw = Math.min(big ? 11 : 5, W * 0.4), bd = Math.min(big ? 8 : 3.4, Dp * 0.4), bh = big ? 4.2 : 2.9; { const col = big ? 0x868e92 : 0xb9bbb8, fin = big ? 'metal' : 'smooth', u = -W * 0.08, X: Vec3 = [Math.cos(R.yaw), 0, -Math.sin(R.yaw)], Z: Vec3 = [Math.sin(R.yaw), 0, Math.cos(R.yaw)]; piece(deck, [0, 1, 0], 0.1, false, () => B.box(R, u, bh - 0.1, 0, bw, 0.2, bd, fin, col)); for (const e of [-1, 1]) { piece(deck, Z, 0.1, true, () => B.box(R, u, bh / 2 - 0.1, e * (bd / 2 - 0.1), bw, bh - 0.2, 0.2, fin, col)); piece(deck, X, 0.1, true, () => B.box(R, u + e * (bw / 2 - 0.1), bh / 2 - 0.1, 0, 0.2, bh - 0.2, bd - 0.4, fin, col)); } } for (const e of [-1, 1]) piece(deck, [0, 1, 0], 0.6, false, () => B.box(R, W * 0.25 * e, 0.7, Dp * 0.27 * e, 2.4, 1.4, 1.6, 'metal', 0xc6cac9));
        if (v.roof === 'heli') { const y = Math.max(v.crown ?? 0, 4.4) + 1.1; piece(deck, [0, 1, 0], 0.4, false, () => { B.disc(R, 0, y, 0, 9.4, 'helipad', 0x555b5e, 32); B.drum(R, 0, y - 0.31, 0, 9.4, 0.6, 'metal', 0x7b8286, 32); }); }
      }
    }
    yield; for (const g of this.deck) g.from = 1e9; const n = this.n = list.length, F = (k: number) => new Float32Array(n * k); this.P = F(3); this.Q = F(4); this.V = F(3); this.W = F(3); this.O = F(3); this.T = F(3); this.Z = F(4); this.M = F(2); this.H = F(1); this.rad = F(1); this.S = new Uint8Array(n); this.D = new Uint16Array(n); this.A = new Uint32Array(n); this.E = new Uint32Array(n); this.wall = new Uint8Array(n);
    const g = S.build(), pos = g.getAttribute('position').array as Float32Array; this.loc = pos.slice(); this.nor = (g.getAttribute('normal').array as Int8Array).slice();
    list.forEach((p, i) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let k = p.a * 3; k < p.b * 3; k++) { const a = k % 3; lo[a] = Math.min(lo[a], pos[k]); hi[a] = Math.max(hi[a], pos[k]); } const D = this.deck[p.deck], c = lo.map((q, a) => (q + hi[a]) / 2); for (let k = p.a * 3; k < p.b * 3; k++) this.loc[k] -= c[k % 3]; this.P.set(c, i * 3); this.O.set([c[0] - D.x, c[1] - D.y, c[2] - D.z], i * 3); this.Q[i * 4 + 3] = 1; this.T.set(p.thin, i * 3); this.H[i] = p.h; this.rad[i] = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2; this.D[i] = p.deck; this.A[i] = p.a; this.E[i] = p.b; this.wall[i] = p.wall ? 1 : 0; D.from = Math.min(D.from, i); D.to = i + 1; });
    (g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage); (g.getAttribute('normal') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage); const m = this.mesh = new THREE.Mesh(g, this.c.mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; this.group.add(m); this.group.matrixAutoUpdate = false;
  }
  /** What is left standing: the storeys below, and walls broken off at all heights. */
  leave() {
    const B = new Builder(new Soup()), fine = new Builder(B.soup), r = this.r1, f = this.total ? this.parts[0].f : this.parts[0].f, k0 = this.parts[0].from, s = f.shape, v = s.v, id = STYLE_IDS.indexOf(v.style), seed = this.s0.b.seed + this.s0.vols.indexOf(f) * 17, yk = k0 * v.fh, most = Math.min(this.total ? 2.7 : 1.4, f.n - k0) * v.fh * 0.97, N = s.bays;
    if (k0 > 0) { s.draw(B, fine, seed, k0); for (const q of s.sides) { const P = (a: P2): Vec3 => s.p(a[0], yk, a[1]); B.soup.quad([s.p(0, yk, 0), P(q.a), P([(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]), P(q.b)], [0, 0, ...q.a, (q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2, ...q.b], FIN.concrete, 0xa29f97); } }
    // How high the wall still stands at the edge of each bay, with a corner or two left as tall teeth
    const along: number[] = [], where: P2[] = []; let L = 0; for (const q of s.sides) for (let i = 0; i < q.nb; i++) { along.push(L + q.L * i / q.nb); where.push([q.a[0] + (q.b[0] - q.a[0]) * i / q.nb, q.a[1] + (q.b[1] - q.a[1]) * i / q.nb]); if (i === q.nb - 1) L += q.L; }
    const hs = along.map((_, i) => v.fh * (0.08 + r() ** 1.7 * 0.95) * (f.state[k0 * N + i] === 255 || f.state[k0 * N + (i + N - 1) % N] === 255 ? 0.2 : 1)), c = Math.cos(v.yaw), sn = Math.sin(v.yaw), teeth = where.map((p, i) => ({ i, k: -((c * p[0] + sn * p[1]) * this.dir[0] + (-sn * p[0] + c * p[1]) * this.dir[1]) + r() * 4 + (Math.abs(Math.abs(p[0]) - v.w / 2) < 1 && Math.abs(Math.abs(p[1]) - v.d / 2) < 1 ? 7 : 0) })).sort((a, b) => b.k - a.k).slice(0, 1 + Math.floor(r() * 2.2));
    for (const q of teeth) { const h = v.fh * (this.total ? 1.3 + r() * 1.5 : 0.7 + r() * 0.8), w = 2.5 + r() * 3.5; along.forEach((a, i) => { const e = Math.abs(a - along[q.i]), d = Math.min(e, L - e); if (d < w) hs[i] = Math.max(hs[i], h * (1 - (d / w) ** 1.6) * (0.75 + 0.4 * r())); }); }
    for (const q of s.sides) for (let i = 0; i < q.nb; i++) {
      const j = q.b0 + i, h0 = Math.min(most, hs[j]), h1 = Math.min(most, hs[(j + 1) % N]); if (Math.max(h0, h1) < 0.15) continue; const t0 = i / q.nb, t1 = (i + 1) / q.nb, nx = -(q.b[1] - q.a[1]) / q.L, nz = (q.b[0] - q.a[0]) / q.L, p = (t: number, y: number, n: number): Vec3 => s.p(q.a[0] + (q.b[0] - q.a[0]) * t - nx * n, y, q.a[1] + (q.b[1] - q.a[1]) * t - nz * n), o = { seed: seed & 255, bw: q.L / q.nb, fh: v.fh, at: s.at }, uv = [j, k0, j + 1, k0, j + 1, k0 + h1 / v.fh, j, k0 + h0 / v.fh], a = 0.03, b = 0.27, l = q.L / q.nb;
      B.soup.quad([p(t0, yk, a), p(t1, yk, a), p(t1, yk + h1, a), p(t0, yk + h0, a)], uv, s.look(k0).id, s.look(k0).col, { ...o, flag: LOOSE }); B.soup.quad([p(t1, yk, b), p(t0, yk, b), p(t0, yk + h0, b), p(t1, yk + h1, b)], [uv[2], uv[3], uv[0], uv[1], uv[6], uv[7], uv[4], uv[5]], id, PLASTER[(j * 7 + k0) % PLASTER.length], { ...o, flag: LOOSE | PLAIN }); B.soup.quad([p(t0, yk + h0, a), p(t1, yk + h1, a), p(t1, yk + h1, b), p(t0, yk + h0, b)], [0, 0, l, 0, l, 0.24, 0, 0.24], FIN.concrete, 0xa9a69e);
      const F = s.F; for (let e = 0; e < 2; e++) { const t = t0 + r() / q.nb, h = h0 + (h1 - h0) * (t - t0) * q.nb, w = 0.4 + r() * 0.9; B.box(F, q.a[0] + (q.b[0] - q.a[0]) * t - nx * 0.15, yk + h + w * 0.42, q.a[1] + (q.b[1] - q.a[1]) * t - nz * 0.15, 0.035, w, 0.035, 'metal', 0x5b3826, { rx: (r() - 0.5) * 0.9, rz: (r() - 0.5) * 0.9, skip: 'tb' }); }
      const h = (h0 + h1) / 2; if (h > 0.5) this.stumpBox.push(s.strip(q, t0, t1, yk, yk + h, 0.27));
    }
    this.kids.push(...B.hit, ...fine.hit); if (!B.soup.n) return; const m = this.stump = new THREE.Mesh(B.soup.build(), this.c.mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.geometry.computeBoundingSphere(); m.visible = !this.total; this.group.add(m);
  }
  /** The heap it ends as: a mound of broken slabs that grows while it falls. */
  *mound(): Generator<void> {
    const r = this.r1, { w, d, total } = this, e = this.spread, H = this.height, area = w * d, per = (w + d) * 2, seed = this.s0.b.id & 1023, c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw), du = c * this.dir[0] - s * this.dir[1], dv = s * this.dir[0] + c * this.dir[1], E = e * (total ? 1.15 : 1.7) + 1; const col = this.parts[0].f.shape.v.col;
    this.cell = clamp(Math.sqrt((w + E * 2) * (d + E * 2) / 1000), 1, 2.4); this.nu = Math.ceil((w + E * 2) / this.cell) + 1; this.nv = Math.ceil((d + E * 2) / this.cell) + 1; this.hu = (this.nu - 1) * this.cell / 2; this.hv = (this.nv - 1) * this.cell / 2; const n = this.nu * this.nv, low = this.low = new Float32Array(n), top = this.top = total ? null : new Float32Array(n);
    const bulk = area * H * 0.2, Hc = clamp(bulk / (area * 0.9 + per * e * 0.35), 0.8, 12), Ht = clamp(H * 0.06, 0.6, 2.2), Hg = clamp(H * 0.12, 0.9, 5);
    for (let j = 0; j < this.nv; j++) for (let i = 0; i < this.nu; i++) {
      const u = i * this.cell - this.hu, v = j * this.cell - this.hv, qx = Math.abs(u) - w / 2, qz = Math.abs(v) - d / 2, D = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0), l = Math.hypot(u, v) || 1, to = Math.max(0, (u * du + v * dv) / l), lump = 0.66 + 0.68 * vnoise(u / 4.6 + 50, v / 4.6 + 50, seed), jag = (r() - 0.5) * 0.75, o = j * this.nu + i, rim = i === 0 || j === 0 || i === this.nu - 1 || j === this.nv - 1;
      if (total) { const m = 1 - smooth(-Math.min(4, Math.min(w, d) * 0.3), e * (0.6 + 0.55 * to) * (0.75 + 0.5 * vnoise(u / 6, v / 6, seed + 5)), D); low[o] = rim ? -0.2 : m > 0.004 ? Hc * m * lump + jag * Math.min(1, m * 4) - 0.12 : -0.2; }
      else { const m = (1 - smooth(0, e * (0.35 + 1.3 * to) * (0.75 + 0.5 * vnoise(u / 6, v / 6, seed + 5)), Math.max(0, D))) * (0.25 + 0.75 * to); low[o] = rim ? -0.2 : D > -this.cell * 1.5 && m > 0.01 ? Hg * m * lump + jag * Math.min(1, m * 4) - 0.12 : -0.2; top![o] = D > -0.35 ? -0.2 : Ht * lump * (0.5 + 0.9 * vnoise(u / 3, v / 3, seed + 9)) * (0.65 + 0.35 * to) + jag * 0.5 - 0.1; }
    }
    const make = (h: Float32Array, y: number, room: number) => {
      const S = new Soup(), B = new Builder(S), F = { ...this.F, y: 0 }, at = (i: number, j: number): Vec3 => world(F, i * this.cell - this.hu, h[j * this.nu + i], j * this.cell - this.hv); let on = 0;
      for (let j = 0; j + 1 < this.nv; j++) for (let i = 0; i + 1 < this.nu; i++) { const o = j * this.nu + i; if (Math.max(h[o], h[o + 1], h[o + this.nu], h[o + this.nu + 1]) < 0) continue; on++; const u = i * this.cell, v = j * this.cell, k = this.cell; S.quad([at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j)], [u, -v - k, u + k, -v - k, u + k, -v, u, -v], FIN.rubble, col); }
      const many = clamp(on * this.cell ** 2 * 1.1, 30, 700); for (let q = 0; q < many; q++) { const u = (r() - 0.5) * 2 * (this.hu - 1), v = (r() - 0.5) * 2 * (this.hv - 1), g = this.sample(h, u, v); if (g < 0.02 || (g < 0.3 && r() < 0.5)) continue; const k = 0.22 + r() ** 2.4 * 1.5, z = r(); B.box(F, u, g + k * 0.08, v, k * (1 + r() * 0.9), k * (0.25 + r() * 0.35), k, z < 0.5 ? 'concrete' : z < 0.62 ? 'brick' : z < 0.8 ? 'smooth' : 'inner', z < 0.5 ? 0xa39f95 : z < 0.62 ? 0x9a5a44 : z < 0.8 ? col : PLASTER[q % 6], { turn: r() * 6.3, rx: (r() - 0.5) * 1.5, rz: (r() - 0.5) * 0.9, seed: 30 + r() * 50 }); }
      for (let q = 0; q < Math.min(70, room / 7); q++) { const u = (r() - 0.5) * w, v = (r() - 0.5) * d, g = this.sample(h, u, v); if (g < 0.4) continue; const l = 0.8 + r() * 1.7; B.box(F, u, g + l * 0.3, v, 0.035, l, 0.035, 'metal', 0x5b3826, { rx: (r() - 0.5) * 2, rz: (r() - 0.5) * 2, skip: 'tb' }); }
      if (!S.n) return; const m = new THREE.Mesh(S.build(), this.c.mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.position.y = y; m.scale.y = 0.02; m.updateMatrix(); m.geometry.computeBoundingSphere(); m.visible = false; this.heaps.push({ m, y }); this.group.add(m);
    };
    yield; make(low, KERB, area); yield; if (top) make(top, this.yk, area);
  }
  /** Height of the heap at a place in its own frame, once it is all there */
  private sample(h: Float32Array, u: number, v: number) { const a = (u + this.hu) / this.cell, b = (v + this.hv) / this.cell, i = Math.floor(a), j = Math.floor(b); if (i < 0 || j < 0 || i >= this.nu - 1 || j >= this.nv - 1) return -0.2; const x = a - i, y = b - j, o = j * this.nu + i; return (h[o] * (1 - x) + h[o + 1] * x) * (1 - y) + (h[o + this.nu] * (1 - x) + h[o + this.nu + 1] * x) * y; }
  /** What something falling at this place lands on now */
  private floor(x: number, y: number, z: number) {
    const dx = x - this.F.x, dz = z - this.F.z, c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw), u = dx * c - dz * s, v = dx * s + dz * c; let h = KERB + Math.max(0, this.sample(this.low, u, v)) * this.grown; if (this.top && Math.abs(u) < this.w / 2 && Math.abs(v) < this.d / 2 && y > this.yk - 1.5) h = this.yk + Math.max(0, this.sample(this.top, u, v)) * this.grown;
    const k = cellOf(x, z), t = k < 0 ? 0 : this.c.tops[k]; return t < y + 0.6 && t > h ? t : h;
  }
  /** How deep in rubble a place on the ground will be */
  depth(x: number, z: number) { const dx = x - this.F.x, dz = z - this.F.z, c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw); return Math.max(0, this.sample(this.low, dx * c - dz * s, dx * s + dz * c)); }
  within = (p: ArrayLike<number>) => { const dx = p[0] - this.F.x, dz = p[2] - this.F.z, c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw), u = Math.abs(dx * c - dz * s), v = Math.abs(dx * s + dz * c); return (u < this.w / 2 + 0.5 && v < this.d / 2 + 0.5 && (this.total || p[1] > this.yk - 1)) || (p[1] < KERB + 4 && this.depth(p[0], p[2]) > 0.55); };

  // ------------------------------------------------------------ coming down

  /** All of it, in small bites */
  *build(): Generator<void> { yield* this.cut(); yield; this.leave(); yield; yield* this.mound(); }
  /** Everything is ready: take the building out of the city and let go. */
  start() {
    const C = this.c; for (const f of C.over(this)) { f.eat(true); f.drop(true); } for (const p of this.parts) { C.hide(p.f, true); p.f.extra.forEach((b) => C.grid.remove(b)); p.f.n = p.from; C.hang(p.f); } for (const p of this.parts) C.walls(p.f); this.kids.forEach((b) => C.grid.add(b)); if (!this.total) this.stumpBox.forEach((b) => C.grid.add(b));
    this.cells((k) => { this.old.push([k, C.tops[k]]); C.tops[k] = this.total ? KERB : this.yk; }); C.group.add(this.group); this.solid(true);
  }
  private cells(f: (k: number, x: number, z: number) => void, more = 0) { const c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw), R = Math.hypot(this.w, this.d) / 2 + more; for (let z = Math.ceil((this.F.z - R) / 2) * 2; z <= this.F.z + R; z += 2) for (let x = Math.ceil((this.F.x - R) / 2) * 2; x <= this.F.x + R; x += 2) { const u = x - this.F.x, v = z - this.F.z, k = cellOf(x, z); if (k >= 0 && Math.abs(u * c - v * s) <= this.w / 2 + 0.6 + more && Math.abs(u * s + v * c) <= this.d / 2 + 0.6 + more) f(k, x, z); } }
  /** Boxes that go down with the storeys, so a drone cannot fly into them, nor bump into where they were */
  private solid(on: boolean) { const g = this.c.grid; for (const D of this.deck) { if (D.box) { g.remove(D.box); D.box = null; } if (!on || D.out) continue; const X = new THREE.Vector3(Math.cos(D.yaw), 0, -Math.sin(D.yaw)).applyQuaternion(D.q), Y = new THREE.Vector3(0, 1, 0).applyQuaternion(D.q), Z = new THREE.Vector3(Math.sin(D.yaw), 0, Math.cos(D.yaw)).applyQuaternion(D.q); D.box = { c: [D.p.x + Y.x * D.h / 2, D.p.y + Y.y * D.h / 2, D.p.z + Y.z * D.h / 2], h: [D.w / 2, D.h / 2, D.d / 2], m: [X.x, X.y, X.z, Y.x, Y.y, Y.z, Z.x, Z.y, Z.z], r: Math.hypot(D.w, D.h, D.d) / 2, what: 'wall' }; g.add(D.box); } }
  private spin = new THREE.Quaternion(); private q = new THREE.Quaternion(); private e = new THREE.Vector3(); private g = new THREE.Vector3();
  /** `mute`: seen again in a replay, whose tape has the dust already */
  step(dt: number, mute = false) { if (this.done) return; for (let left = Math.min(dt, 0.1); left > 1e-6;) { const h = Math.min(left, 1 / 60); this.tick(h, mute); left -= h; } this.write(); }
  private tick(h: number, mute: boolean) {
    this.t += h; const { deck, dir, total, height } = this, r = this.r1, hold = 0.18, C = this.c; let out = 0, mass = 0;
    if (this.t > hold) { // The storeys above drop as one, leaning further the longer they fall
      const live = deck.some((g) => !g.out); if (live) { this.u += G * 0.8 * Math.min(1, 0.15 + (this.t - hold) * 1.4) * h; this.s += this.u * h; const k = G / (height * 0.7 + 12); this.o += ((total ? 0.03 : 0.07) + 0.12 * this.lean + this.a) * k * h; this.a = Math.min(total ? 0.34 : 0.85, this.a + this.o * h); this.shift += (total ? 0.5 : 1.4) * this.u * 0.08 * h; }
      const ground = total ? KERB + this.grown * 2 : this.yk + 0.2, front = total ? Math.max(ground, this.yk - 0.55 * this.s) : this.yk; const tall = Math.max(1, height - (total ? this.yk - KERB : 0));
      for (const g of deck) {
        if (g.out) { out += g.w * g.d * g.h; mass += g.w * g.d * g.h; continue; } mass += g.w * g.d * g.h; if (g.low) { if (front < g.y + g.h * 0.55 && this.s > 0.8) this.release(g, h, mute); continue; }
        const up = g.y - this.yk, f = this.a * (0.55 + 0.45 * Math.min(1, up / tall)), x = g.p.x, y = g.p.y, z = g.p.z, sway = Math.sin(f) * up + this.shift; g.p.set(g.x + dir[0] * sway, this.yk + Math.cos(f) * up - this.s, g.z + dir[1] * sway); g.q.setFromAxisAngle(this.axis, f); this.q.setFromAxisAngle(UP, (hash2(this.s0.b.id, 3) - 0.5) * f * 0.3); g.q.multiply(this.q); g.v.set((g.p.x - x) / h, (g.p.y - y) / h, (g.p.z - z) / h);
        let land = front; if (!total) { const du = g.p.x - this.F.x, dv = g.p.z - this.F.z; if (Math.abs(du * dir[0] + dv * dir[1]) > (this.w + this.d) / 4) land = KERB; } if (g.p.y < land + g.h * 0.12) this.release(g, h, mute);
      }
      if (mass) this.grown += (out / mass - this.grown) * Math.min(1, h * 2.6); if (out === mass && this.grown > 0.985) this.grown = 1;
      // Panels shaken off on the way down
      if (live && this.u > 3) for (let i = 0; i < 2; i++) { const p = Math.floor(r() * this.n); if (this.S[p] === St.held && this.wall[p] && !deck[this.D[p]].low && r() < 0.5) this.let(p, h, 0.5); }
      if (!mute) this.dust(h, front, live);
    }
    const { P, V, W, Q, S } = this; for (let i = 0; i < this.n; i++) {
      const st = S[i]; if (st === St.still) continue; const a = i * 3, b = i * 4;
      if (st === St.held) { const g = deck[this.D[i]]; if (g.low) continue; this.e.set(this.O[a], this.O[a + 1], this.O[a + 2]).applyQuaternion(g.q); P[a] = g.p.x + this.e.x; P[a + 1] = g.p.y + this.e.y; P[a + 2] = g.p.z + this.e.z; Q[b] = g.q.x; Q[b + 1] = g.q.y; Q[b + 2] = g.q.z; Q[b + 3] = g.q.w; continue; }
      if (st === St.loose) {
        V[a + 1] -= G * h; const k = 1 - 0.12 * h, x = P[a] + V[a] * h, z = P[a + 2] + V[a + 2] * h; V[a] *= k; V[a + 2] *= k; P[a + 1] += V[a + 1] * h; const c = cellOf(x, z); if (c >= 0 && C.tops[c] > P[a + 1] + 1.2) { V[a] *= -0.25; V[a + 2] *= -0.25; } else { P[a] = x; P[a + 2] = z; }
        const w = Math.hypot(W[a], W[a + 1], W[a + 2]); this.q.fromArray(Q, b); if (w > 1e-3) { this.spin.setFromAxisAngle(this.e.set(W[a] / w, W[a + 1] / w, W[a + 2] / w), w * h); this.q.premultiply(this.spin).normalize().toArray(Q, b); }
        this.e.set(this.T[a], this.T[a + 1], this.T[a + 2]).applyQuaternion(this.q); const flat = Math.abs(this.e.y), reach = this.H[i] * flat + this.rad[i] * 0.55 * Math.sqrt(1 - flat * flat), y = this.floor(P[a], P[a + 1], P[a + 2]); if (P[a + 1] - reach > y && this.t < 30) continue;
        // Down: it slaps flat on the slope, or stays stuck in the heap at an angle
        const steep = this.wall[i] && r() < 0.16, tilt = steep ? 0.6 + r() * 0.6 : r() * r() * 0.6, way = r() * 6.283, s = this.e.y < 0 ? -1 : 1; this.g.set(Math.sin(way) * Math.sin(tilt), Math.cos(tilt), Math.cos(way) * Math.sin(tilt)); this.spin.setFromUnitVectors(this.e.multiplyScalar(s), this.g).multiply(this.q).toArray(this.Z, b); this.M[i * 2] = 0; this.M[i * 2 + 1] = this.H[i] * 0.8 + Math.sin(tilt) * this.rad[i] * (steep ? 0.3 : 0.18) + r() * 0.12; S[i] = St.settling; V[a] *= 0.35; V[a + 2] *= 0.35; if (V[a + 1] < -7 && !mute && r() < 0.12) C.cloud([P[a], y + 0.4, P[a + 2]], [(r() - 0.5) * 8, 1 + r() * 2, (r() - 0.5) * 8], 1.3); V[a + 1] = 0; continue;
      }
      const m = (this.M[i * 2] += h), k = Math.exp(-5 * h); V[a] *= k; V[a + 2] *= k; P[a] += V[a] * h; P[a + 2] += V[a + 2] * h; const y = this.floor(P[a], P[a + 1] + 1.5, P[a + 2]) + this.M[i * 2 + 1], ease = 1 - Math.exp(-11 * h); if (i % 5 < 3 || m < 0.6) P[a + 1] += (y - P[a + 1]) * ease; this.q.fromArray(Q, b).slerp(this.g2.fromArray(this.Z, b), ease).toArray(Q, b); if (m > 0.8 && this.grown === 1) S[i] = St.still;
    }
    if ((this.boxT += h) > 0.12) { this.boxT = 0; if (!mute) { this.solid(deck.some((g) => !g.out)); if (this.grown > 0.8) this.pile(); } }
    if (this.stump && !this.stump.visible && (this.grown > 0.16 || this.s > 6)) { this.stump.visible = true; if (!mute) this.stumpBox.forEach((b) => C.grid.add(b)); }
    if (!mute && !this.unlit && this.grown > 0.35) this.unlit = C.relight(this.F.x, this.F.z, Math.hypot(this.w, this.d) / 2 + 4, this.lit);
    if (this.grown === 1 && this.t > 1 && S.every((x) => x === St.still)) this.finish(mute);
  }
  private g2 = new THREE.Quaternion();
  /** A storey reaches the pile and goes to pieces. */
  private release(g: Deck, h: number, mute: boolean) {
    g.out = true; const r = this.r1; for (let i = g.from; i < g.to; i++) if (this.S[i] === St.held) this.let(i, h, 1); if (mute) return;
    const c = Math.cos(g.yaw), s = Math.sin(g.yaw), y = Math.max(g.p.y, KERB) + 1; for (let k = 0; k < clamp((g.w + g.d) / 9, 2, 8); k++) { const e = Math.floor(r() * 4), a = r() - 0.5, u = e < 2 ? a * g.w : (e - 2.5) * g.w, v = e < 2 ? (e - 0.5) * g.d : a * g.d, x = c * u + s * v, z = -s * u + c * v, l = Math.hypot(x, z) || 1, p = 5 + r() * 9; this.c.toss(r() < 0.7 ? 'concrete' : 'brick', new THREE.Vector3(g.p.x + x, y, g.p.z + z), new THREE.Vector3(x / l * p, 1 + r() * 5, z / l * p), new THREE.Vector3(0.3 + r() * 0.9, 0.18 + r() * 0.3, 0.25 + r() * 0.6)); }
  }
  /** One piece comes away. `push`: how hard the air and rubble under it throw it out */
  private let(i: number, _h: number, push: number) {
    const r = this.r1, g = this.deck[this.D[i]], a = i * 3, x = this.P[a] - g.p.x, z = this.P[a + 2] - g.p.z, l = Math.hypot(x, z) || 1, k = push * (this.wall[i] ? 1 + r() * r() * 7 : r() * 1.5); this.S[i] = St.loose; this.V[a] = g.v.x * 0.6 + x / l * k; this.V[a + 1] = g.v.y * (push < 1 ? 0.95 : 0.4) + r() * 1.5; this.V[a + 2] = g.v.z * 0.6 + z / l * k; const w = this.wall[i] ? 0.6 + r() * 2.4 : r() * 0.9; for (let q = 0; q < 3; q++) this.W[a + q] = (r() - 0.5) * 2 * w;
    const f = this.mesh.geometry.getAttribute('aF') as THREE.BufferAttribute, F = f.array as Uint8Array; for (let v = this.A[i]; v < this.E[i]; v++) F[v * 4 + 2] |= LOOSE; f.addUpdateRange(this.A[i] * 4, (this.E[i] - this.A[i]) * 4); f.needsUpdate = true;
  }
  /** Dust squeezed out where it breaks, a wave of it along the ground, and what hangs about afterwards */
  private dust(h: number, front: number, live: boolean) {
    const r = this.r1, C = this.c, c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw), big = clamp((this.w + this.d) / 28 * Math.sqrt(Math.max(1, this.height / 45)), 0.6, 3), edge = (out: number): [number, number, number, number] => { const e = Math.floor(r() * 4), a = r() - 0.5, u = e < 2 ? a * this.w : (e - 2.5) * (this.w + out), v = e < 2 ? (e - 0.5) * (this.d + out) : a * this.d, nu = e < 2 ? a * 0.7 : (e - 2.5) * 2, nv = e < 2 ? (e - 0.5) * 2 : a * 0.7; return [this.F.x + c * u + s * v, this.F.z - s * u + c * v, c * nu + s * nv, -s * nu + c * nv]; }, tall = Math.min(1, this.height / 12);
    if (live) for (this.dustT += h * 70 * big * tall; this.dustT > 1; this.dustT--) { const [x, z, a, b] = edge(0.6), v = 5 + r() * 9; C.cloud([x, front + r() * 3, z], [a * v, 0.5 + r() * 4, b * v], (1.9 + r() * 1.7) * Math.sqrt(big) * (0.6 + 0.4 * tall)); }
    if (!this.surged && this.grown > (this.total ? 0.2 : 0.45)) { this.surged = true; for (let i = 0; i < 85 * big * tall + 6; i++) { const [x, z, a, b] = edge(2), v = (8 + r() * 13) * (0.5 + 0.5 * tall); C.cloud([x, KERB + 0.8 + r() * 1.5, z], [a * v, 0.3 + r() * 2.4, b * v], (2.1 + r() * 2.1) * (0.55 + 0.45 * tall)); } for (let i = 0; i < 34 * big * tall + 3; i++) { const [x, z] = edge(-r() * this.w * 0.8); C.cloud([x, KERB + 2 + r() * 4, z], [(r() - 0.5) * 5, 2 + r() * 5 * tall, (r() - 0.5) * 5], 2 + r() * 1.5 * big); } }
  }
  private eaten = false;
  /** The stump this left behind goes down with a later fall, and what lay on it. */
  eat(on: boolean) { if (this.eaten === on) return; this.eaten = on; if (this.stump) this.stump.visible = !on; if (this.heaps[1]) this.heaps[1].m.visible = !on; if (!on) this.M.fill(0); this.write(); if (!on) return; const p = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < this.n; i++) if (this.P[i * 3 + 1] > this.yk - 1 && this.over(this.P[i * 3], this.P[i * 3 + 2])) { (p.array as Float32Array).fill(0, this.A[i] * 3, this.E[i] * 3); p.addUpdateRange(this.A[i] * 3, (this.E[i] - this.A[i]) * 3); } p.needsUpdate = true; }
  private over(x: number, z: number) { x -= this.F.x; z -= this.F.z; const c = Math.cos(this.F.yaw), s = Math.sin(this.F.yaw); return Math.abs(x * c - z * s) < this.w / 2 + 1.5 && Math.abs(x * s + z * c) < this.d / 2 + 1.5; }
  drop(on: boolean) { for (const b of [...this.kids, ...this.stumpBox, ...this.boxes]) if (b.c[1] > this.yk - 1 || this.kids.includes(b)) { if (on) this.c.grid.remove(b); else this.c.grid.add(b); } }
  /** Put every piece that moved where it is now. */
  private write() {
    const { P, Q, S, A, E, loc, nor } = this, pa = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, na = this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute, X = pa.array as Float32Array, N = na.array as Int8Array; let lo = 1e9, hi = 0;
    for (let i = 0; i < this.n; i++) {
      if (S[i] === St.still && this.M[i * 2] < 0) continue; if (S[i] === St.held && this.deck[this.D[i]].low) continue; if (S[i] === St.still) this.M[i * 2] = -1; const x = Q[i * 4], y = Q[i * 4 + 1], z = Q[i * 4 + 2], w = Q[i * 4 + 3], px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], a = 1 - 2 * (y * y + z * z), b = 2 * (x * y - w * z), c = 2 * (x * z + w * y), d = 2 * (x * y + w * z), e = 1 - 2 * (x * x + z * z), f = 2 * (y * z - w * x), g = 2 * (x * z - w * y), h = 2 * (y * z + w * x), k = 1 - 2 * (x * x + y * y); lo = Math.min(lo, A[i]); hi = Math.max(hi, E[i]);
      for (let v = A[i]; v < E[i]; v++) { const o = v * 3, n = v * 4, lx = loc[o], ly = loc[o + 1], lz = loc[o + 2], nx = nor[n], ny = nor[n + 1], nz = nor[n + 2]; X[o] = px + a * lx + b * ly + c * lz; X[o + 1] = py + d * lx + e * ly + f * lz; X[o + 2] = pz + g * lx + h * ly + k * lz; N[n] = a * nx + b * ny + c * nz; N[n + 1] = d * nx + e * ny + f * nz; N[n + 2] = g * nx + h * ny + k * nz; }
    }
    if (hi > lo) for (const [q, m] of [[pa, 3], [na, 4]] as const) { q.addUpdateRange(lo * m, (hi - lo) * m); q.needsUpdate = true; }
    for (const { m } of this.heaps) { m.visible = this.grown > 0.02; const k = Math.max(0.02, this.grown); if (m.scale.y !== k) { m.scale.y = k; m.updateMatrix(); m.updateMatrixWorld(true); } }
  }
  /** The heap stops drones and vehicles as soon as it is nearly there. */
  private pile() {
    if (this.heaped) return; this.heaped = true; const k = Math.max(1, Math.round(2.6 / this.cell)); for (const [h, y] of [[this.low, KERB], ...(this.top ? [[this.top, this.yk]] : [])] as [Float32Array, number][]) for (let j = 0; j + 1 < this.nv; j += k) for (let i = 0; i + 1 < this.nu; i += k) { const i1 = Math.min(this.nu - 1, i + k), j1 = Math.min(this.nv - 1, j + k); let s = 0, n = 0; for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) { s += Math.max(0, h[b * this.nu + a]); n++; } s /= n; if (s < 0.3) continue; this.boxes.push(boxAt({ ...this.F, y }, (i + i1) / 2 * this.cell - this.hu, s / 2, (j + j1) / 2 * this.cell - this.hv, (i1 - i) * this.cell, s, (j1 - j) * this.cell, 'rubble')); }
    this.boxes.forEach((b) => this.c.grid.add(b));
  }
  private finish(mute: boolean) {
    this.done = true; this.write(); this.mesh.geometry.computeBoundingSphere(); this.mesh.frustumCulled = true; if (mute) return; this.solid(false); this.pile(); const C = this.c, more: Box[] = [];
    // Slabs that stick up out of the heap are as solid as they look
    for (let i = 0; i < this.n; i++) { const a = i * 3; this.q.fromArray(this.Q, i * 4); this.e.set(this.T[a], this.T[a + 1], this.T[a + 2]).applyQuaternion(this.q); const up = Math.sqrt(1 - Math.min(1, this.e.y ** 2)) * this.rad[i] * 0.7 + this.H[i], y = this.P[a + 1]; if (y + up < this.floor(this.P[a], y, this.P[a + 2]) + 0.8) continue; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], n = new THREE.Vector3(this.T[a], this.T[a + 1], this.T[a + 2]), side = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-n.z, 0, n.x).normalize(), third = new THREE.Vector3().crossVectors(n, side), ax = [side, n, third]; for (let v = this.A[i]; v < this.E[i]; v++) ax.forEach((x, k) => { const q = this.loc[v * 3] * x.x + this.loc[v * 3 + 1] * x.y + this.loc[v * 3 + 2] * x.z; lo[k] = Math.min(lo[k], q); hi[k] = Math.max(hi[k], q); }); const mid = new THREE.Vector3(); ax.forEach((x, k) => mid.addScaledVector(x, (lo[k] + hi[k]) / 2)); mid.applyQuaternion(this.q); const m = ax.flatMap((x) => x.clone().applyQuaternion(this.q).toArray()), hh: Vec3 = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2]; more.push({ c: [this.P[a] + mid.x, y + mid.y, this.P[a + 2] + mid.z], h: hh, m, r: Math.hypot(...hh), what: 'rubble' }); }
    more.forEach((b) => C.grid.add(b)); this.boxes.push(...more); const own = new Map(this.old); this.cells((k, x, z) => { const t = this.floor(x, this.total ? 0 : this.yk + 3, z); if (!own.has(k)) { if (C.tops[k] >= t) return; this.old.push([k, C.tops[k]]); } C.tops[k] = Math.max(own.has(k) ? 0 : C.tops[k], t); }, this.spread); 
  }

  // ------------------------------------------------------------ going back

  /** As if it had never fallen. The latest fall has to go first. */
  undo() { const C = this.c; for (const f of C.over(this)) { f.eat(false); f.drop(false); } this.solid(false); for (const b of [...this.boxes, ...this.kids]) C.grid.remove(b); this.stumpBox.forEach((b) => C.grid.remove(b)); this.unlit?.(); for (const [k, h] of this.old.reverse()) C.tops[k] = h; this.parts.forEach((p, i) => { C.hide(p.f, false); p.f.n = this.before[i]; p.f.extra.forEach((b) => C.grid.add(b)); C.hang(p.f); }); this.dispose(); }
  dispose() { this.c.group.remove(this.group); this.mesh?.geometry.dispose(); this.stump?.geometry.dispose(); this.heaps.forEach((h) => h.m.geometry.dispose()); }
  /** For replays: stands again, colliders apart */
  show(on: boolean) { for (const f of this.c.over(this)) f.eat(on); this.group.visible = on; this.parts.forEach((p, i) => { this.c.hide(p.f, on); p.f.n = on ? p.from : this.before[i]; }); }
  /** Note everything, to come back to after a replay */
  keep(): () => void {
    const A = [this.P, this.Q, this.V, this.W, this.Z, this.S, this.M], was = A.map((a) => a.slice()), F = (this.mesh.geometry.getAttribute('aF') as THREE.BufferAttribute), f = (F.array as Uint8Array).slice(), D = this.deck.map((g) => ({ out: g.out, p: g.p.clone(), q: g.q.clone(), v: g.v.clone() })), { t, s, u, a, o, grown, shift, surged, dustT, done } = this, r1 = this.r1, st = this.stump?.visible;
    return () => { A.forEach((x, i) => x.set(was[i] as never)); (F.array as Uint8Array).set(f); F.clearUpdateRanges(); F.needsUpdate = true; this.deck.forEach((g, i) => { g.out = D[i].out; g.p.copy(D[i].p); g.q.copy(D[i].q); g.v.copy(D[i].v); }); Object.assign(this, { t, s, u, a, o, grown, shift, surged, dustT, done, r1 }); if (this.stump) this.stump.visible = !!st; for (let i = 0; i < this.n; i++) if (this.S[i] === St.still) this.M[i * 2] = 0; this.write(); };
  }
  /** Back to the moment it gave way, for a replay */
  rewind() {
    this.t = this.s = this.u = this.a = this.o = this.grown = this.shift = 0; this.done = false; this.surged = true; this.r1 = rng(this.s0.b.id); this.S.fill(0); this.M.fill(0); this.mesh.frustumCulled = false; for (const g of this.deck) { g.out = false; g.p.set(g.x, g.y, g.z); g.q.identity(); g.v.set(0, 0, 0); } for (let i = 0; i < this.n; i++) { const g = this.deck[this.D[i]]; for (let k = 0; k < 3; k++) this.P[i * 3 + k] = this.O[i * 3 + k] + [g.x, g.y, g.z][k]; this.Q.set([0, 0, 0, 1], i * 4); }
    const F = this.mesh.geometry.getAttribute('aF') as THREE.BufferAttribute, f = F.array as Uint8Array; for (let v = 0; v < f.length; v += 4) if (!(f[v + 2] & PLAIN)) f[v + 2] &= ~LOOSE; F.clearUpdateRanges(); F.needsUpdate = true; if (this.stump) this.stump.visible = !this.total; const low = this.deck.map((g) => g.low); this.deck.forEach((g) => { g.low = false; }); this.write(); this.deck.forEach((g, i) => { g.low = low[i]; });
  }
  /** Boxes it had while it stood, for cameras that must not go through it */
  standing(): Box[] { return this.deck.map((g) => boxAt({ x: g.x, y: g.y, z: g.z, yaw: g.yaw }, 0, g.h / 2, 0, g.w, g.h, g.d)); }
}

interface Wear { t: number; s: Shell; f: Floors; was: [Uint8Array, Uint8Array]; now: [Uint8Array, Uint8Array] }
type Note = Wear | { t: number; fall: Fall };
/** Watches what every blast does to the frames of buildings, and runs the ones that are falling. */
export class Falls {
  now = 0; live: Fall[] = []; all: Fall[] = []; private queue: { fall: Fall; t: number; work: Generator<void>; ready: boolean; gone: boolean }[] = []; private stacks = new Map<Shell, Floors[][]>(); private busyOn = new Set<Floors>(); private notes: Note[] = []; private down = new Map<Shell, number>(); private told = new Set<Shell>(); private back: { undo: (() => void)[]; k: number; run: Fall[]; at: number } | null = null;
  private c: Ground;
  constructor(c: Omit<Ground, 'over'>) { this.c = { ...c, over: (f) => this.all.filter((q) => q !== f && !q.total && q.t0 < f.t0 && f.parts.some((p) => p.f === q.parts[0].f)) }; }
  dispose() { for (const q of this.queue) q.fall.dispose(); for (const f of this.all) f.dispose(); }
  get busy() { return this.queue.length + this.live.length > 0; }
  private chains(s: Shell) { let c = this.stacks.get(s); if (!c) this.stacks.set(s, c = chainsOf(s.vols)); return c; }
  /** Share of a building that still stands */
  standing(s: Shell) { const all = s.vols.reduce((n, f) => n + size(f, f.shape.v.n), 0); return all ? s.vols.reduce((n, f) => n + size(f, f.n), 0) / all : 0; }

  /** How far that blows the walls out */ reach = 0;
  /** A bomb goes through the roof and a few floors, or through a wall, before it bursts. Where it does its work in this building: */
  inside(s: Shell, p: ArrayLike<number>, R: number): ArrayLike<number> {
    this.reach = R; if (R < 5 || !this.c.mine(s.b.id)) return p; for (const f of s.vols) { const v = f.shape.v, F = f.shape.F, x = p[0] - F.x, z = p[2] - F.z, c = Math.cos(v.yaw), q = Math.sin(v.yaw), top = F.y + f.n * v.fh + (v.roof === 'gable' ? v.rise ?? 3 : 0) + (v.slant ?? 0); if (!f.n || Math.abs(x * c - z * q) > v.w / 2 + 0.8 || Math.abs(x * q + z * c) > v.d / 2 + 0.8 || p[1] > top + 6 || p[1] < F.y) continue;
      if (p[1] < top - 4 - (v.slant ?? 0) - (v.rise ?? 0)) { const u = x * c - z * q, w = x * q + z * c, a = v.w / 2 - Math.abs(u), b = v.d / 2 - Math.abs(w), m = Math.min(R * 0.6, Math.min(v.w, v.d) / 2) - Math.min(a, b); if (Math.min(a, b) > 1.5) return p; this.reach = R * 1.5; const du = a < b ? -Math.sign(u) * m : 0, dw = a < b ? 0 : -Math.sign(w) * m; return [p[0] + du * c + dw * q, Math.max(KERB + 2, p[1] - 2), p[2] - du * q + dw * c]; } if (s.vols.some((g) => g !== f && g.n && Math.abs(g.shape.v.y - v.y - f.shape.H) < 0.3 && g.at.distanceTo(f.at) < f.R + g.R && Math.hypot(g.shape.v.x - v.x, g.shape.v.z - v.z) < 6)) continue; this.reach = clamp(Math.min(v.w, v.d) * 0.62, R * 1.5, R * 2); return [p[0], Math.max(KERB + Math.min(3, R * 0.4), Math.min(p[1], top) - Math.min(R * 2.8, 0.62 * (top - KERB))), p[2]]; } return p;
  }
  /** Take away what a blast breaks of the frame, and bring down whatever that no longer carries. */
  strike(s: Shell, p: ArrayLike<number>, R: number, inside = false) {
    if (R < HEAVY || !this.c.mine(s.b.id)) return; const E = R * (inside ? 1.02 : 0.82); /* shut in, it does more */ for (const chain of this.chains(s)) {
      let hurt = false; for (const f of chain) {
        const q = f.shape, v = q.v; if (!f.n || Math.hypot(f.at.x - p[0], f.at.z - p[2]) > Math.hypot(v.w, v.d) / 2 + E) continue; const y = p[1] - q.F.y, k0 = Math.max(0, Math.floor((y - E) / v.fh)), k1 = Math.min(f.n - 1, Math.floor((y + E) / v.fh)), P = posts(q), N = q.bays + P.length; if (k1 < k0) continue; f.cut ??= new Uint8Array(N * v.n);
        for (let k = k0; k <= k1; k++) { const fr = q.frame(clamp((k + 0.5) / v.n, 0, 1)), dy = Math.max(0, Math.abs(y - (k + 0.5) * v.fh) - v.fh / 2); if (!q.bare(k)) for (const S of q.sides) for (let i = 0; i < S.nb; i++) { const o = k * N + S.b0 + i; if (f.cut[o]) continue; const c = q.cell(S.b0 + i, k), dx = p[0] - c.p[0], dz = p[2] - c.p[2], along = Math.max(0, Math.abs(dx * c.n[2] - dz * c.n[0]) - S.L / S.nb / 2); if (Math.hypot(along, dy, dx * c.n[0] + dz * c.n[2]) < E) { f.cut[o] = 1; hurt = true; } } P.forEach(([u, z], i) => { const o = k * N + q.bays + i; if (f.cut![o]) return; const w = world(fr.F, u * fr.sx, 0, z * fr.sz); if (Math.hypot(w[0] - p[0], w[2] - p[2], dy) < E) { f.cut![o] = 1; hurt = true; } }); }
      }
      if (!hurt || chain.some((f) => this.busyOn.has(f))) continue; let left = chain.reduce((n, f) => n + f.n, 0);
      out: for (const f of chain) for (let k = 0; k < f.n; k++) { left--; if (!f.cut) continue; const q = footing(f, k); if (gives(q, left)) { this.topple(s, chain, f, k, q.to, p); break out; } }
    }
  }
  private topple(s: Shell, chain: Floors[], f: Floors, k: number, to: P2, p: ArrayLike<number>) {
    const last = chain.filter((g) => g.n).pop()!, q = f.shape, y = q.F.y + k * q.v.fh - KERB, high = last.shape.F.y + last.n * last.shape.v.fh - KERB - y, total = y < 7 || high > y * 1.1, i = chain.indexOf(f), parts = total ? chain.filter((g) => g.n).map((g) => ({ f: g, from: 0 })) : chain.slice(i).filter((g) => g.n).map((g) => ({ f: g, from: g === f ? k : 0 }));
    // It leans towards the hole, but not into a neighbour if there is a side with room
    const v = q.v, c = Math.cos(v.yaw), n = Math.sin(v.yaw), sides = ([[c, -n, v.w], [-c, n, v.w], [n, c, v.d], [-n, -c, v.d]] as [number, number, number][]).map(([x, z, L]) => { const at = cellOf(v.x + x * (L / 2 + 5), v.z + z * (L / 2 + 5)), room = at < 0 || this.c.tops[at] < Math.max(6, (y + high) * 0.5); return { x, z, k: x * to[0] + z * to[1] - (room ? 0 : 3) }; }).sort((a, b) => b.k - a.k)[0], a = (hash2(s.b.id, k) - 0.5) * 0.5, dir: P2 = [sides.x * Math.cos(a) + sides.z * Math.sin(a), sides.z * Math.cos(a) - sides.x * Math.sin(a)];
    for (const g of parts) this.busyOn.add(g.f); const fall = new Fall(this.c, s, parts, total, { f, k }, dir, high + y); this.queue.push({ fall, work: fall.build(), ready: false, gone: false, t: 0.12 + Math.hypot(v.x - p[0], v.z - p[2]) * 0.02 + this.queue.length * 0.22 }); s.hit = true;
  }
  /** Note what a stack of storeys looked like before and after, so a replay can go back */
  note(s: Shell, f: Floors, was: [Uint8Array, Uint8Array]) { this.notes.push({ t: this.now, s, f, was, now: [f.state.slice(), f.soot.slice()] }); if (this.notes.length > 900) this.notes.splice(0, 100); }

  step(dt: number) {
    if (this.back) return; this.now += dt; for (const q of this.queue) q.t -= dt; const raw = this.queue.find((q) => !q.ready), next = this.queue.find((q) => q.ready && q.t <= 0); // a few milliseconds of the work each frame, so a big one does not make the picture stutter
    if (next) { if (!next.gone) { next.gone = true; this.go(next.fall); } else { this.queue.splice(this.queue.indexOf(next), 1); this.tear(next.fall); } } else if (raw) { const t = performance.now(); do raw.ready = !!raw.work.next().done; while (!raw.ready && performance.now() - t < 2.5); }
    for (const f of this.live) f.step(dt); if (this.live.some((f) => f.done)) this.live = this.live.filter((f) => { if (f.done) for (const p of f.parts) this.busyOn.delete(p.f); return !f.done; });
  }
  private go(f: Fall) {
    f.t0 = this.now; f.start(); this.live.push(f); this.all.push(f); this.notes.push({ t: this.now, fall: f }); const s = f.s0, up = this.standing(s), first = !this.told.has(s) && up < 0.55; if (first) this.told.add(s); if (up < 0.75) s.lost = true; const v = f.parts[0].f.shape.v; this.c.fall([v.x, KERB, v.z], f.volume, f.r, f.within, { count: first, after: 1.3 + Math.sqrt(Math.max(0, f.total ? 0 : v.y + f.parts[0].from * v.fh) / 5) });
  }
  /** Rooms next door are laid open where the fallen part was joined on. */
  private tear(fall: Fall) {
    const r = rng(fall.s0.b.id + 5), dirty = new Set<Shell>([fall.s0]); for (const s of this.c.shells) { if (!this.c.mine(s.b.id) || Math.hypot(s.b.x - fall.s0.b.x, s.b.z - fall.s0.b.z) > s.b.r + fall.s0.b.r + 2) continue; for (const g of s.vols) { if (!g.n || this.busyOn.has(g)) continue; const q = g.shape; let was: [Uint8Array, Uint8Array] | null = null; for (const { f, from } of fall.parts) { const v = f.shape.v, F = f.shape.F; if (Math.hypot(v.x - q.v.x, v.z - q.v.z) > (Math.hypot(v.w, v.d) + Math.hypot(q.v.w, q.v.d)) / 2 + 1) continue; const c = Math.cos(v.yaw), n = Math.sin(v.yaw), y0 = F.y + from * v.fh, y1 = F.y + f.shape.H; for (let i = 0; i < q.bays; i++) { const e = q.cell(i, 0), x = e.p[0] + e.n[0] * 0.8 - F.x, z = e.p[2] + e.n[2] * 0.8 - F.z; if (Math.abs(x * c - z * n) > v.w / 2 || Math.abs(x * n + z * c) > v.d / 2) continue; for (let k = 0; k < g.n; k++) { const y = q.F.y + (k + 0.5) * q.v.fh, o = k * q.bays + i; if (y < y0 + 1 || y > y1 || g.state[o] === 255) continue; was ??= [g.state.slice(), g.soot.slice()]; g.state[o] = r() < 0.8 ? 255 : 128; g.soot[o] = Math.max(g.soot[o], 20 + r() * 50); g.open.add(k); } } }
      if (was) { s.hit = true; dirty.add(s); this.c.walls(g); this.c.upload(g); this.note(s, g, was); } } }
    for (const s of dirty) this.c.guts(s);
  }

  /** Everything as it was when the mission began. The city puts the damage map and colliders right afterwards. */
  reset() { this.present(); for (const q of this.queue) if (!q.gone) q.fall.dispose(); this.queue = []; for (const f of this.all.reverse()) f.undo(); for (const l of this.stacks.values()) for (const c of l) for (const f of c) { f.n = f.shape.v.n; f.cut = null; } this.all = []; this.live = []; this.notes = []; this.stacks.clear(); this.busyOn.clear(); this.told.clear(); this.down.clear(); this.now = 0; }

  // ------------------------------------------------------------ replays

  private wear(n: Wear, d: [Uint8Array, Uint8Array], dirty: Set<Shell>) { n.f.state.set(d[0]); n.f.soot.set(d[1]); const N = n.f.shape.bays; n.f.open = new Set(n.f.open0); for (let k = 0; k < n.f.shape.v.n; k++) for (let i = 0; i < N; i++) if (d[0][k * N + i]) { n.f.open.add(k); break; } this.c.upload(n.f); dirty.add(n.s); }
  /** Boxes of what has come down since a moment */
  gone(t: number): Box[] { return this.notes.flatMap((n) => 'fall' in n && n.t > t ? n.fall.standing() : []); }
  /** Show the city as it was at a moment `ago` seconds back. Colliders stay as they are now. */
  rewind(ago: number) {
    if (this.back || !this.notes.length) return; const t = this.now - ago, dirty = new Set<Shell>(), undo: (() => void)[] = []; let k = this.notes.length; if (this.notes[k - 1].t <= t) return;
    while (k && this.notes[k - 1].t > t) { const n = this.notes[--k]; if ('fall' in n) { undo.push(n.fall.keep()); n.fall.show(false); dirty.add(n.fall.s0); } else this.wear(n, n.was, dirty); } this.back = { undo, k, run: [], at: t }; for (const s of dirty) this.c.guts(s);
  }
  /** Move a replay on */
  play(dt: number) {
    const b = this.back; if (!b) return; b.at += dt; const dirty = new Set<Shell>(); for (; b.k < this.notes.length && this.notes[b.k].t <= b.at; b.k++) { const n = this.notes[b.k]; if ('fall' in n) { n.fall.rewind(); n.fall.show(true); b.run.push(n.fall); dirty.add(n.fall.s0); } else this.wear(n, n.now, dirty); } for (const s of dirty) this.c.guts(s); for (const f of b.run) f.step(dt, true);
  }
  /** Back to now */
  present() {
    const b = this.back; if (!b) return; this.back = null; const dirty = new Set<Shell>(); for (; b.k < this.notes.length; b.k++) { const n = this.notes[b.k]; if ('fall' in n) { n.fall.show(true); dirty.add(n.fall.s0); } else this.wear(n, n.now, dirty); } for (const f of b.undo) f(); for (const s of dirty) this.c.guts(s);
  }
}
const size = (f: Floors, n: number) => f.shape.v.w * f.shape.v.d * f.shape.v.fh * n;
