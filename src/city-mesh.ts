import * as THREE from 'three';
import { FIN, HUNG, STYLES, STYLE_IDS, type Finish } from './city-facade';
import type { Box } from './kit';
import { clamp, rng } from './noise';
import type { Vec3 } from './physics';
import type { Vol } from './maps-city';

/** Quads for the city material, in growing buffers. */
export class Soup {
  n = 0; private cap = 1024; pos = new Float32Array(this.cap * 3); nor = new Int8Array(this.cap * 4); uv = new Float32Array(this.cap * 2); f = new Uint8Array(this.cap * 4); b = new Uint16Array(this.cap * 2); c = new Uint8Array(this.cap * 4); s = new Uint16Array(this.cap * 2); /** The bay what is drawn next hangs on, by its place in the damage map */ tag: [number, number] | null = null;
  private grow() { this.cap *= 2; const g = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(a: T, w: number): T => { const o = new (a.constructor as new (n: number) => T)(this.cap * w); o.set(a as never); return o; }; this.pos = g(this.pos, 3); this.nor = g(this.nor, 4); this.uv = g(this.uv, 2); this.f = g(this.f, 4); this.b = g(this.b, 2); this.c = g(this.c, 4); this.s = g(this.s, 2); }
  /** Corners go round anticlockwise as seen from the front; uv is a pair for each. */
  quad(p: readonly Vec3[], uv: readonly number[], kind: number, col: number, o: { seed?: number; flag?: number; bw?: number; fh?: number; at?: [number, number]; n?: Vec3 } = {}) {
    if (this.n + 4 > this.cap) this.grow(); let N = o.n; if (!N) { const [a, b, , d] = p, c = p[2], u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]]; N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...N) || 1; N = [N[0] / l, N[1] / l, N[2] / l]; }
    for (let k = 0; k < 4; k++) { const i = this.n++; this.pos.set(p[k], i * 3); this.nor.set([N[0] * 127, N[1] * 127, N[2] * 127, 0], i * 4); this.uv[i * 2] = uv[k * 2]; this.uv[i * 2 + 1] = uv[k * 2 + 1]; this.f.set([kind, o.seed ?? 0, (o.flag ?? 0) | (this.tag ? HUNG : 0), 0], i * 4); this.b[i * 2] = (o.bw ?? 1) * 100; this.b[i * 2 + 1] = (o.fh ?? 1) * 100; this.c.set([(col >> 16) & 255, (col >> 8) & 255, col & 255, 255], i * 4); const at = o.at ?? this.tag; this.s[i * 2] = at?.[0] ?? 0; this.s[i * 2 + 1] = at?.[1] ?? 0; }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.n, A = (a: THREE.TypedArray, w: number, norm = false) => new THREE.BufferAttribute(a.slice(0, n * w), w, norm); g.setAttribute('position', A(this.pos, 3)); g.setAttribute('normal', A(this.nor, 4, true)); g.setAttribute('uv', A(this.uv, 2)); g.setAttribute('aF', A(this.f, 4)); g.setAttribute('aB', A(this.b, 2)); g.setAttribute('aC', A(this.c, 4, true)); g.setAttribute('aS', A(this.s, 2));
    const ix = n > 65535 ? new Uint32Array(n * 1.5) : new Uint16Array(n * 1.5); for (let q = 0, k = 0; q < n; q += 4) { ix[k++] = q; ix[k++] = q + 1; ix[k++] = q + 2; ix[k++] = q; ix[k++] = q + 2; ix[k++] = q + 3; } g.setIndex(new THREE.BufferAttribute(ix, 1)); return g;
  }
}

/** A place to build in: a turned origin. Local x is right and z is forward as seen from the front. */
export interface Frame { x: number; y: number; z: number; yaw: number }
export const world = (F: Frame, u: number, y: number, v: number): Vec3 => { const c = Math.cos(F.yaw), s = Math.sin(F.yaw); return [F.x + c * u + s * v, F.y + y, F.z - s * u + c * v]; };
export function boxAt(F: Frame, u: number, y: number, v: number, w: number, h: number, d: number, what = 'wall', turn = 0): Box { const a = F.yaw + turn, c = Math.cos(a), s = Math.sin(a); return { c: world(F, u, y, v), h: [w / 2, h / 2, d / 2], m: [c, 0, -s, 0, 1, 0, s, 0, c], r: Math.hypot(w, h, d) / 2, what }; }
export interface BoxOpt { /** Lean about the local x axis, then the local z axis */ rx?: number; rz?: number; turn?: number; seed?: number; under?: boolean; solid?: string; /** Faces to leave out: t b f k l r */ skip?: string; end?: Finish }

/** Collects drawn boxes and the boxes drones bump into. */
export class Builder {
  /** Boxes that go when a bay of the wall does, and which bay */ hung: { b: Box; o: number }[] = [];
  constructor(public soup: Soup, public hit: Box[] = []) {}
  /** Centre, size, finish and colour. Face coordinates are metres. */
  box(F: Frame, u: number, y: number, v: number, w: number, h: number, d: number, fin: Finish, col: number, o: BoxOpt = {}) {
    const t = o.turn ?? 0, ct = Math.cos(t), st = Math.sin(t), cx = Math.cos(o.rx ?? 0), sx = Math.sin(o.rx ?? 0), cz = Math.cos(o.rz ?? 0), sz = Math.sin(o.rz ?? 0);
    const P = (i: number, j: number, k: number): Vec3 => { let a = i * w / 2, b = j * h / 2, c = k * d / 2; [a, b] = [a * cz - b * sz, a * sz + b * cz]; [b, c] = [b * cx - c * sx, b * sx + c * cx]; [a, c] = [a * ct + c * st, -a * st + c * ct]; return world(F, u + a, y + b, v + c); }, id = FIN[fin], q = { seed: o.seed }, no = o.skip ?? '', e = o.end ? FIN[o.end] : id;
    if (!no.includes('f')) this.soup.quad([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], [0, 0, w, 0, w, h, 0, h], id, col, q); if (!no.includes('k')) this.soup.quad([P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)], [0, 0, w, 0, w, h, 0, h], id, col, q);
    if (!no.includes('r')) this.soup.quad([P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)], [0, 0, d, 0, d, h, 0, h], e, col, q); if (!no.includes('l')) this.soup.quad([P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)], [0, 0, d, 0, d, h, 0, h], e, col, q);
    if (!no.includes('t')) this.soup.quad([P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)], [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], id, col, q); if (o.under !== false && !no.includes('b')) this.soup.quad([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], [-w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2], id, col, q);
    if (o.solid) { const c = world(F, u, y, v), ax = (i: number, j: number, k: number) => { const a = P(i, j, k); return [a[0] - c[0], a[1] - c[1], a[2] - c[2]]; }, X = ax(1, 0, 0).map((g) => g / (w / 2)), Y = ax(0, 1, 0).map((g) => g / (h / 2)), Z = ax(0, 0, 1).map((g) => g / (d / 2)); this.hit.push({ c, h: [w / 2, h / 2, d / 2], m: [...X, ...Y, ...Z], r: Math.hypot(w, h, d) / 2, what: o.solid }); }
  }
  /** A flat disc facing up */
  disc(F: Frame, u: number, y: number, v: number, r: number, fin: Finish, col: number, seg = 28) { for (let i = 0; i < seg; i += 2) { const p = (k: number): [Vec3, number, number] => { const a = -k / seg * Math.PI * 2; return [world(F, u + Math.cos(a) * r, y, v - Math.sin(a) * r), Math.cos(a) * r, Math.sin(a) * r]; }, a = p(-i), b = p(-i - 1), c = p(-i - 2); this.soup.quad([world(F, u, y, v), a[0], b[0], c[0]], [0, 0, a[1], a[2], b[1], b[2], c[1], c[2]], FIN[fin], col, { n: [0, 1, 0] }); } }
  drum(F: Frame, u: number, y: number, v: number, r: number, h: number, fin: Finish, col: number, seg = 14) { for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2, L = Math.PI * 2 * r / seg, p = (t: number, j: number) => world(F, u + Math.sin(t) * r, y + j * h / 2, v + Math.cos(t) * r); this.soup.quad([p(a, -1), p(b, -1), p(b, 1), p(a, 1)], [i * L, 0, (i + 1) * L, 0, (i + 1) * L, h, i * L, h], FIN[fin], col); } this.disc(F, u, y + h / 2, v, r, fin, col, seg - seg % 2); }
}

/** One straight run of a storey's outline, corner to corner, anticlockwise from the front left as seen from above the front. */
interface Side { a: [number, number]; b: [number, number]; L: number; nb: number; b0: number; arc: boolean }
/** The outline of a stack of storeys and the grid of bays on it. */
export class Shape {
  sides: Side[] = []; bays = 0; H: number; /** Rows in the damage map */ rows: number; /** The same outline all the way up */ plain: boolean; F: Frame; at: [number, number] = [0, 0]; private r: number;
  constructor(public v: Vol, ground: number) {
    const st = STYLES[v.style], w = v.w / 2, d = v.d / 2, r = this.r = Math.min(v.r ?? 0, w, d); this.H = v.n * v.fh; this.rows = v.n + Math.ceil((v.slant ?? 0) / v.fh); this.plain = !v.twist && !v.tw && !v.td; this.F = { x: v.x, y: ground + v.y, z: v.z, yaw: v.yaw };
    const add = (a: [number, number], b: [number, number], arc: boolean) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) return; const nb = arc ? 1 : Math.max(1, Math.round(L / st.bay)); this.sides.push({ a, b, L, nb, b0: this.bays, arc }); this.bays += nb; };
    const arc = (cx: number, cz: number, t0: number) => { if (r < 0.1) return; const k = Math.max(2, Math.round(Math.PI / 2 * r / st.bay)), p = (i: number): [number, number] => { const t = t0 + i / k * Math.PI / 2; return [cx + Math.sin(t) * r, cz + Math.cos(t) * r]; }; for (let i = 0; i < k; i++) add(p(i), p(i + 1), true); };
    add([-w + r, d], [w - r, d], false); arc(w - r, d - r, 0); add([w, d - r], [w, -d + r], false); arc(w - r, -d + r, Math.PI / 2); add([w - r, -d], [-w + r, -d], false); arc(-w + r, -d + r, Math.PI); add([-w, -d + r], [-w, d - r], false); arc(-w + r, d - r, Math.PI * 1.5);
  }
  /** Frame and scale at a height share t */
  frame(t: number): { F: Frame; sx: number; sz: number } { const v = this.v; return { F: { ...this.F, yaw: v.yaw + (v.twist ?? 0) * t }, sx: 1 + ((v.tw ?? 1) - 1) * t, sz: 1 + ((v.td ?? 1) - 1) * t }; }
  p(u: number, y: number, z: number): Vec3 { const f = this.frame(clamp(y / this.H, 0, 1)); return world(f.F, u * f.sx, y, z * f.sz); }
  /** Height of the roof over a local x */
  top(u: number) { return this.H + (this.v.slant ?? 0) * (u / this.v.w + 0.5); }
  /** Whether a storey has no walls at all, by design */
  bare(k: number) { return !!this.v.open?.some(([a, b]) => k >= a && k <= b); }
  /** Middle of a bay on the outside of the wall, and the way out */
  cell(i: number, k: number): { p: Vec3; n: Vec3; side: Side } { const s = this.sides.find((q) => i < q.b0 + q.nb)!, t = (i - s.b0 + 0.5) / s.nb, y = (k + 0.5) * this.v.fh, u = s.a[0] + (s.b[0] - s.a[0]) * t, z = s.a[1] + (s.b[1] - s.a[1]) * t, f = this.frame(clamp(y / this.H, 0, 1)), nx = -(s.b[1] - s.a[1]) / s.L, nz = (s.b[0] - s.a[0]) / s.L, c = Math.cos(f.F.yaw), q = Math.sin(f.F.yaw); return { p: world(f.F, u * f.sx, y, z * f.sz), n: [c * nx + q * nz, 0, -q * nx + c * nz], side: s }; }

  /** Solid boxes for storeys a up to b, with nobody inside yet. */
  solid(a: number, b: number): Box[] {
    const v = this.v, o: Box[] = [], one = (y0: number, y1: number) => { const f = this.frame(clamp((y0 + y1) / 2 / this.H, 0, 1)), w = v.w * f.sx, d = v.d * f.sz, h = y1 - y0, y = (y0 + y1) / 2, r = this.r; if (r < 0.6) { o.push(boxAt(f.F, 0, y, 0, w, h, d)); return; } if (w - 2 * r > 0.3) o.push(boxAt(f.F, 0, y, 0, w - 2 * r * f.sx, h, d)); if (d - 2 * r > 0.3) o.push(boxAt(f.F, 0, y, 0, w, h, d - 2 * r * f.sz)); for (const s of this.sides) if (s.arc) o.push(this.strip(s, 0, 1, y0, y1, r * 0.75)); };
    let y0 = a * v.fh; if (this.plain) one(y0, b * v.fh); else for (let k = a; k < b; k++) one(k * v.fh, (k + 1) * v.fh);
    if (v.slant && b >= v.n) { y0 = this.H; for (let i = 0; i < 4; i++) { const h = v.slant * (i + 0.5) / 4; o.push(boxAt(this.F, v.w * ((i + 0.5) / 4 - 0.5), y0 + h / 2, 0, v.w / 4, h, v.d)); } } return o;
  }
  /** A slab standing just inside the outline, over part of one side */
  strip(s: Side, t0: number, t1: number, y0: number, y1: number, thick: number, out = 0): Box { const f = this.frame(clamp((y0 + y1) / 2 / this.H, 0, 1)), t = (t0 + t1) / 2, dx = (s.b[0] - s.a[0]) * f.sx, dz = (s.b[1] - s.a[1]) * f.sz, L = Math.hypot(dx, dz), u = s.a[0] * f.sx + dx * t, z = s.a[1] * f.sz + dz * t, nx = -dz / L, nz = dx / L, k = out - thick / 2; return boxAt(f.F, u + nx * k, (y0 + y1) / 2, z + nz * k, L * (t1 - t0) + (s.arc ? 0.05 : 0), y1 - y0, thick, 'wall', Math.atan2(-dz, dx)); }

  /** Draw the walls, the roof and whatever stands on it. `fine` takes the small things that are only worth drawing close by. `up`: only so many storeys, with no roof, for what is left of it. */
  draw(B: Builder, fine: Builder, seed: number, up = this.v.n) {
    const v = this.v, id = STYLE_IDS.indexOf(v.style), S = B.soup, sd = seed & 255, H = this.H, foot = this.look(0); const wall = (s: Side, u0: number, u1: number, y0: number, y1: number, y2: number, flag = 0) => { const P = (t: number, y: number) => this.p(s.a[0] + (s.b[0] - s.a[0]) * t, y, s.a[1] + (s.b[1] - s.a[1]) * t), a = s.b0 + s.nb * u0, b = s.b0 + s.nb * u1; S.quad([P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y2)], [a, y0 / v.fh, b, y0 / v.fh, b, y1 / v.fh, a, y2 / v.fh], y1 > v.fh * 1.01 ? id : foot.id, y1 > v.fh * 1.01 ? v.col : foot.col, { seed: sd, flag, bw: s.L / s.nb, fh: v.fh, at: this.at }); };
    for (const s of this.sides) {
      if (!this.plain) { for (let k = 0; k < up; k++) if (!this.bare(k)) wall(s, 0, 1, k * v.fh, (k + 1) * v.fh, (k + 1) * v.fh); }
      else { let a = 0; for (let k = 0; k <= up; k++) { const open = this.bare(k), step = k === 1 && !!v.foot && k < up; if (step && !open) { wall(s, 0, 1, 0, v.fh, v.fh); a = 1; } if (k === up || open) { if (k > a) wall(s, 0, 1, a * v.fh, k === v.n ? this.top(s.b[0]) : k * v.fh, k === v.n ? this.top(s.a[0]) : k * v.fh); a = k + 1; } } }
    }
    const cap = (y: (u: number) => number, up: boolean, fin: Finish, col: number) => { const f = this.frame(clamp(y(0) / H, 0, 1)), P = (q: [number, number]): Vec3 => world(f.F, q[0] * f.sx, y(q[0]), q[1] * f.sz), c = P([0, 0]); for (const s of this.sides) { const q = up ? [s.a, s.b] : [s.b, s.a], m: [number, number] = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; S.quad([c, P(q[0]), P(m), P(q[1])], [0, 0, ...q[0], ...m, ...q[1]], FIN[fin], col); } };
    if (v.y > 1.5) cap(() => 0, false, 'smooth', 0x8a8c8b); if (up < v.n) { for (const [a, b] of v.open ?? []) if (b < up) this.garden(B, fine, a, b); return; } if (v.slant) { cap((u) => this.top(u), true, 'metal', 0x767c80); return; }
    if (v.open) for (const [a, b] of v.open) this.garden(B, fine, a, b);
    if (v.crown) { for (const s of this.sides) wall(s, 0, 1, H, H + v.crown, H + v.crown, 1); this.rim(B, H, v.crown, 0.25, 'slats', 0x5d656a, true); }
    if (v.roof === 'gable') { const x = v.w >= v.d, w = x ? v.w : v.d, d = x ? v.d : v.w, up = v.rise ?? 3, a = Math.atan2(up, d / 2), F: Frame = { ...this.F, y: this.F.y + H, yaw: v.yaw + (x ? 0 : Math.PI / 2) }, eave = 0.35, S2 = Math.hypot(up, d / 2) + eave; for (const s of [-1, 1]) B.box(F, 0, up / 2 - Math.sin(a) * eave / 2 + 0.06, s * (d / 4 + Math.cos(a) * eave / 2), w + 0.06, 0.16, S2, 'tiles', v.tile ?? 0x9c4a30, { rx: s * a, solid: 'wall', under: false, end: 'smooth', skip: s > 0 ? 'k' : 'f' });
      for (const s of [-1, 1]) S.quad([world(F, s * w / 2, 0, s * d / 2), world(F, s * w / 2, 0, -s * d / 2), world(F, s * w / 2, up, 0), world(F, s * w / 2, up, 0)], [0, 0, d, 0, d / 2, up, d / 2, up], FIN[v.style === 'brick' ? 'brick' : v.style === 'timber' || v.style === 'plant' ? 'boards' : 'smooth'], v.col); return; }
    if (v.roof === 'none') { if (v.style === 'lobby' || v.style === 'shop' || v.style === 'base') cap(() => H, true, 'gravel', 0x8f8d86); return; }
    const r = rng(seed + 11), f1 = this.frame(1), F: Frame = { ...f1.F, y: this.F.y + H }, w = v.w * f1.sx, d = v.d * f1.sz, inner = Math.min(w, d); cap(() => H, true, v.roof === 'green' ? 'sedum' : v.roof === 'deck' ? 'decking' : 'gravel', v.roof === 'deck' ? 0xa98058 : [0xb9b6ac, 0x9b9a95, 0xc9c6bd][Math.floor(r() * 3)]);
    if (!v.crown) this.rim(B, H, v.roof === 'deck' ? 0.35 : 0.85, 0.24, 'smooth', v.style === 'brick' || v.style === 'timber' ? 0xc9c6bd : 0x9ba0a2, true); if (v.roof === 'deck') this.rim(B, H + 0.35, 0.95, 0.03, 'pane', 0x7f928e, true);
    // Lift motor room, chillers and ducts, masts
    const put = (u: number, z: number, ww: number, h: number, dd: number, fin: Finish, col: number, G = B) => G.box(F, u, h / 2, z, ww, h, dd, fin, col, { solid: 'wall', under: false }); const big = inner > 20;
    if (inner > 9) { const cw = Math.min(big ? 11 : 5, w * 0.4), cd = Math.min(big ? 8 : 3.4, d * 0.4); put(-w * 0.08, 0, cw, big ? 4.2 : 2.9, cd, v.roof === 'heli' || big ? 'metal' : 'smooth', big ? 0x868e92 : 0xb9bbb8); fine.box(F, -w * 0.08 + cw * 0.3, 1.05, cd / 2 + 0.02, 0.95, 2.1, 0.06, 'dark', 0x3c444a, { skip: 'kb' });
      const n = Math.floor(2 + inner / 7); for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * w * 0.78 - w * 0.39, z = d * (i % 2 ? 0.27 : -0.29); if (Math.abs(u + w * 0.08) < cw / 2 + 1.4 && Math.abs(z) < cd / 2 + 1.2) continue; const s = 1.1 + r() * 1.2; put(u, z, s * 1.5, s * 0.9 + 0.3, s, 'metal', r() < 0.5 ? 0xc6cac9 : 0xa7adaf); fine.disc(F, u, s * 0.9 + 0.33, z, s * 0.36, 'dark', 0x22262a, 10); }
      fine.box(F, w * 0.2, 0.55, -d * 0.02, Math.max(2, w * 0.3), 0.5, 0.7, 'metal', 0xb8bdbe); if (v.roof !== 'heli' && v.roof !== 'deck' && (seed * 31 >> 2) % 5 < 2) for (let i = 0; i < Math.floor(w * 0.3 / 1.2); i++) { const z = (i % 2 ? 1 : -1) * (cd / 2 + 1.5 + Math.floor(i / 2) * 1.9); if (Math.abs(z) > d / 2 - 1.8) continue; B.box(F, w * 0.22, 0.5, z, Math.min(w * 0.36, 12.6), 0.05, 1.7, 'solar', 0x20252c, { rx: 0.26, skip: 'bk' }); }
      for (let i = 0; i < Math.min(14, w * d / 45); i++) { const u = (r() - 0.5) * (w - 2.4), z = (r() - 0.5) * (d - 2.4), k = r(); if (Math.abs(u + w * 0.08) < cw / 2 + 0.6 && Math.abs(z) < cd / 2 + 0.6) continue; if (k < 0.55) { fine.box(F, u, 0.4, z, 0.16, 0.8, 0.16, 'metal', 0x9aa0a2, { skip: 'b' }); fine.box(F, u, 0.84, z, 0.34, 0.08, 0.34, 'metal', 0x858b8d); } else if (k < 0.8) fine.box(F, u, 0.22, z, 1.1, 0.44, 1.1, 'smooth', 0xc9cccb, { skip: 'b' }); else { fine.box(F, u, 0.09, z, 3.4, 0.12, 0.12, 'metal', 0xa9adae); fine.box(F, u + 1.7, 0.09, z + 1, 0.12, 0.12, 2, 'metal', 0xa9adae); } }
      if (r() < 0.8) for (let i = 0; i < 2 + r() * 3; i++) fine.box(F, -w * 0.08 + (r() - 0.5) * cw * 0.8, (big ? 4.2 : 2.9) + 1.6 + r() * 1.5, (r() - 0.5) * cd * 0.7, 0.06, 3.2 + r() * 3, 0.06, 'metal', 0xd0d2d2); }
    if (v.roof === 'heli') { const y = Math.max(v.crown ?? 0, 4.4) + 1.1, G = { ...F }; B.disc(G, 0, y, 0, 9.4, 'helipad', 0x555b5e, 32); B.drum({ ...G }, 0, y - 0.31, 0, 9.4, 0.6, 'metal', 0x7b8286, 32); for (const [a, b] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) B.box(G, a * 0.8, y / 2 - 0.3, b * 0.8, 0.4, y - 0.6, 0.4, 'metal', 0x7b8286); B.hit.push(boxAt(G, 0, y - 0.35, 0, 17.4, 0.7, 13), boxAt(G, 0, y - 0.35, 0, 13, 0.7, 17.4)); for (let i = 0; i < 8; i++) fine.box(G, Math.cos(i * 0.785) * 9.1, y + 0.08, Math.sin(i * 0.785) * 9.1, 0.2, 0.16, 0.2, 'glow', 0x6fe08a); }
  }
  /** A low wall standing on the outline: parapet, crown lining or rail */
  rim(B: Builder, y: number, h: number, thick: number, fin: Finish, col: number, solid: boolean, out = 0) {
    const f = this.frame(clamp(y / this.H, 0, 1)), at = (q: [number, number], s: Side, k: number, yy: number): Vec3 => { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], nx = -dz / s.L, nz = dx / s.L; const w2 = this.v.w / 2 * f.sx, d2 = this.v.d / 2 * f.sz, e = !this.r ? [q[0] * f.sx + Math.sign(q[0]) * k, q[1] * f.sz + Math.sign(q[1]) * k] : [q[0] * f.sx + nx * k, q[1] * f.sz + nz * k]; void w2; void d2; return world(f.F, e[0], yy, e[1]); };
    let run = 0; for (const s of this.sides) { const A = (k: number, yy: number) => at(s.a, s, k, yy), C = (k: number, yy: number) => at(s.b, s, k, yy), L = s.L; B.soup.quad([A(out, y), C(out, y), C(out, y + h), A(out, y + h)], [run, 0, run + L, 0, run + L, h, run, h], FIN[fin], col); B.soup.quad([C(out - thick, y), A(out - thick, y), A(out - thick, y + h), C(out - thick, y + h)], [run, 0, run + L, 0, run + L, h, run, h], FIN[fin], col); if (thick > 0.1) B.soup.quad([A(out, y + h), C(out, y + h), C(out - thick, y + h), A(out - thick, y + h)], [0, 0, L, 0, L, thick, 0, thick], FIN[fin === 'slats' ? 'metal' : fin], col); run += L;
      if (solid) { const f2 = this.strip(s, 0, 1, y, y + h, Math.max(0.12, thick), out); if (!this.r && out) f2.h[0] += out; B.hit.push(f2); } }
  }
  /** How a storey is dressed: the ground floor may differ */
  look(k: number): { id: number; col: number } { const v = this.v, q = k === 0 && v.foot ? v.foot : v; return { id: STYLE_IDS.indexOf(q.style), col: q.col }; }
  /** Draw something that hangs on one bay, and take note of what it adds to bump into */
  private hang(B: Builder, i: number, k: number, make: () => void, hit: Box[] = []) { B.soup.tag = [this.at[0] + i, this.at[1] + k]; make(); B.soup.tag = null; for (const b of hit) B.hung.push({ b, o: k * this.bays + i }); }
  /** Bays that carry a balcony on one side */
  private rails(n: number, s: Side): number[] { const q = this.v.bal, o: number[] = []; if (!q || s.arc || !q.sides.includes('frbl'[n])) return o; for (let i = (n + 1) % q.every; i + q.run <= s.nb; i += q.every) o.push(i); return o; }
  /** One balcony: slab, rail with posts, and a screen or a chair now and then */
  balcony(B: Builder, s: Side, i: number, k: number) {
    const v = this.v, q = v.bal!, bw = s.L / s.nb, D = 1.45, w = bw * q.run - 0.25, u = (i + q.run / 2) * bw - s.L / 2, y = k * v.fh, F = this.side(s), h = ((i * 7 + k * 13 + this.bays) % 11), col = q.col ?? 0x8a9c98, fin: Finish = q.col === undefined ? 'pane' : (this.bays & 1) ? 'bars' : 'smooth';
    this.hang(B, s.b0 + i, k, () => { B.box(F, u, y - 0.02, D / 2, w, 0.18, D, 'smooth', 0xd3d0c8, { skip: 'k' }); B.box(F, u, y + 0.57, D - 0.04, w, 0.96, 0.03, fin, col, { skip: 'btlr' }); for (const e of [-1, 1]) B.box(F, u + e * (w / 2 - 0.02), y + 0.57, D / 2, 0.03, 0.96, D, fin, col, { skip: 'btfk' }); B.box(F, u, y + 1.07, D - 0.04, w, 0.04, 0.07, 'metal', 0x4a5054, { skip: 'lr' });
      if (h < 2) B.box(F, u - w * 0.22, y + 0.35, D * 0.55, 0.5, 0.55, 0.5, 'smooth', [0x5b6b4c, 0x8a5a44][h]); else if (h === 2) B.box(F, u + w * 0.2, y + 0.8, D - 0.1, w * 0.45, 0.5, 0.04, 'boards', 0x8d7a60); else if (h === 3) B.box(F, u + w / 2 - 0.05, y + 1.3, D / 2, 0.05, 2.3, D * 0.9, 'boards', 0x9a917f, { skip: 'tb' }); }, [boxAt(F, u, y + 0.48, D / 2, w, 1.2, D, 'wall')]);
  }
  /** Ways in on the ground: a porch standing out from the wall with glazed doors, a canopy, lights, a mat and a name or number beside it */
  entrances(B: Builder, fine: Builder) {
    const v = this.v, q = v.doors; if (!q) return; const s = this.sides.filter((x) => !x.arc)[q.side]; if (!s) return; const F = this.side(s), H = Math.min(3, v.fh - 0.25), W = q.wide ? 4.4 : 2.5, D = 0.55, tone = q.col, bw = s.L / s.nb, n = Math.max(1, Math.min(q.n, Math.floor(s.L / (W + 4))));
    for (let j = 0; j < n; j++) { const i = Math.min(s.nb - 1, Math.floor((j + 0.5) / n * s.nb)), u = (i + 0.5) * bw - s.L / 2;
      this.hang(B, s.b0 + i, 0, () => { for (const e of [-1, 1]) B.box(F, u + e * (W / 2 + 0.14), H / 2, D / 2, 0.28, H, D, 'smooth', tone, { skip: 'kb' }); B.box(F, u, H + 0.12, D / 2, W + 0.56, 0.26, D, 'smooth', tone, { skip: 'k' }); B.box(F, u, H + 0.02, 1.1, W + 0.9, 0.12, 2.2, 'metal', 0x3c4246, { skip: 'k' }); const p = (a: number, b: number) => world(F, u + a, b, 0.14); B.soup.quad([p(-W / 2, 0.02), p(W / 2, 0.02), p(W / 2, H), p(-W / 2, H)], [0, 0, W, 0, W, H, 0, H], FIN.door, 0x2b3034, { bw: q.wide ? W / 2 : W, fh: H, seed: (j * 37 + this.bays) & 255 }); }, [boxAt(F, u, H / 2, D / 2 - 0.2, W + 0.56, H, 0.3), boxAt(F, u, H + 0.1, 1.1, W + 0.9, 0.3, 2.2)]);
      this.hang(fine, s.b0 + i, 0, () => { fine.box(F, u, 0.03, 1, W, 0.06, 1.7, 'pavers', 0x8f8d86, { skip: 'kb' }); fine.box(F, u, 0.065, 0.95, W * 0.7, 0.02, 0.9, 'dark', 0x2c2e30, { skip: 'b' }); for (const e of [-1, 1]) fine.box(F, u + e * W * 0.28, H - 0.05, 1.2, 0.18, 0.03, 0.18, 'glow', 0xffe2b8, { skip: 't' }); fine.box(F, u + W / 2 + 0.14, 1.45, D + 0.02, 0.16, 0.34, 0.04, 'metal', 0xb9bec0, { skip: 'k' }); if (!q.wide) fine.box(F, u - W / 2 - 0.75, 1.15, 0.12, 0.8, 0.75, 0.2, 'metal', 0x8b9194, { skip: 'k' }); }); }
  }
  /** Storeys left open as a garden: floor, columns and a rail, round the lift core */
  private garden(B: Builder, fine: Builder, a: number, b: number) {
    const v = this.v, F = this.F, y0 = a * v.fh, h = (b - a + 1) * v.fh, cw = v.w - 18, cd = v.d - 18; for (const [y, up] of [[y0, true], [y0 + h, false]] as const) B.box(F, 0, y + (up ? -0.15 : 0.15), 0, v.w - 0.1, 0.3, v.d - 0.1, up ? 'decking' : 'smooth', up ? 0xa98058 : 0xd9d4c8);
    B.box(F, 0, y0 + h / 2, 0, cw, h, cd, 'boards', 0xa87a4c, { solid: 'wall', under: false, skip: 't' }); for (const s of [-1, 1]) for (let i = 0; i < 5; i++) B.box(F, (i - 2) * (v.w - 1.6) / 4, y0 + h / 2, s * (v.d / 2 - 0.55), 0.7, h, 0.7, 'concrete', 0xd7d5cf, { solid: 'wall', under: false }); B.hit.push(boxAt(F, 0, y0 - 0.15, 0, v.w, 0.3, v.d), boxAt(F, 0, y0 + h + 0.15, 0, v.w, 0.3, v.d));
    for (const s of [-1, 1]) { B.box(F, 0, y0 + 0.55, s * (v.d / 2 - 0.12), v.w, 1.1, 0.04, 'pane', 0x7f928e, { solid: 'glass' }); for (let i = 0; i < 6; i++) { const u = (i - 2.5) * v.w / 7; B.box(F, u, y0 + 0.35, s * (cd / 2 + 0.7), 2.4, 0.7, 0.9, 'smooth', 0x4b4f50, { solid: 'wall' }); fine.box(F, u, y0 + 1, s * (cd / 2 + 0.7), 2.2, 0.8, 0.8, 'sedum', 0xffffff, { turn: 0.05 }); fine.box(F, u, y0 + h - 0.04, s * (cd / 2 + 3.5), 1.6, 0.06, 0.12, 'glow', 0xffd9a0); } }
  }
  /** Balconies: a slab and a rail for each, or one long gallery round every storey */
  balconies(B: Builder) {
    const v = this.v, q = v.bal; if (!q) return; const ring = q.every === 1 && (this.r > 0 || !this.plain || q.sides.length === 4), D = 1.55;
    if (ring) { for (let k = 0; k < v.n; k++) { const y = k * v.fh; this.rim(B, y - 0.12, 0.26, D + 0.1, 'smooth', 0xf1efe9, false, D); this.rim(B, y + 0.14, 1.02, 0.03, 'pane', 0x8a9c98, true, D - 0.05); const f = this.frame(clamp(y / this.H, 0, 1)); if (!this.r) B.hit.push(boxAt(f.F, 0, y, 0, v.w * f.sx + D * 2, 0.26, v.d * f.sz + D * 2)); else for (const s of this.sides) if (!s.arc || s.b0 % 2) B.hit.push(this.strip(s, 0, 1, y - 0.12, y + 0.14, D, D)); } this.under(B, D); return; }
    let n = -1; for (const s of this.sides) { if (s.arc) continue; n++; for (const i of this.rails(n, s)) for (let k = 1; k < v.n; k++) this.balcony(B, s, i, k); }
  }
  /** The balconies on part of a storey, for a piece of wall that is coming down */
  railsIn(B: Builder, s: Side, a: number, b: number, k: number) { if (!this.v.bal || k < 1) return; for (const i of this.rails(this.sides.filter((q) => !q.arc).indexOf(s), s)) if (i >= a && i < b) this.balcony(B, s, i, k); }
  /** Undersides of galleries */
  private under(B: Builder, D: number) { const v = this.v; for (let k = 0; k < v.n; k++) { const y = k * v.fh - 0.12, f = this.frame(clamp(y / this.H, 0, 1)); for (const s of this.sides) { const nx = -(s.b[1] - s.a[1]) / s.L, nz = (s.b[0] - s.a[0]) / s.L, P = (q: [number, number], o: number) => world(f.F, q[0] * f.sx + nx * o, y, q[1] * f.sz + nz * o); B.soup.quad([P(s.a, 0), P(s.b, 0), P(s.b, D), P(s.a, D)], [0, 0, s.L, 0, s.L, D, 0, D], FIN.smooth, 0xd9d6ce); } } }
  /** Frame standing on the middle of a side, facing out */
  side(s: Side): Frame { const u = (s.a[0] + s.b[0]) / 2, z = (s.a[1] + s.b[1]) / 2, p = world(this.F, u, 0, z), dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1]; return { x: p[0], y: this.F.y, z: p[2], yaw: this.v.yaw + Math.atan2(-dz, dx) }; }
}
