import * as THREE from 'three';
import type { Vec3 } from './physics';
import type { Box, ColliderGrid, Kit, MatId, Piece } from './kit';
import { clamp, rng } from './noise';

/** How easily a blast opens each material, against brick */
const SOFT: Partial<Record<MatId, number>> = { glass: 2.6, wood: 1.35, corrugated: 1.4, tiles: 1.4, cement: 1.4, slate: 1.4, plaster: 1.1, white: 1.6, shutter: 1.7, concrete: 0.65, steel: 0.75, rust: 0.8, earth: 0.7, bag: 1.2 };
/** How far, in metres, a broken-off part may reach sideways from what holds it up. Masonry has no strength in bending. */
const REACH: Partial<Record<MatId, number>> = { brick: 1.5, plaster: 1.5, concrete: 2.4, stucco: 1.6, render: 1.6, tiles: 4.5, cement: 4.5, slate: 4.5, corrugated: 5.5, wood: 4.5, steel: 9, rust: 9 };
const CELL: Partial<Record<MatId, number>> = { corrugated: 1.35, steel: 1.6, rust: 1.6, wood: 1, concrete: 1, floor: 1.2, earth: 1.4 };
const MAX_BLOCKS = 640, MAX_CHUNKS = 620, PILE = 0.8;

/** Something that can be broken off: a whole part as it was built, or one block of a part that has been hit. */
export interface Node { mat: MatId; piece: Piece; block: Block | null; lo: Vec3; hi: Vec3; vol: number; boxes: Box[]; /** Rests on the ground */ base: boolean; /** Foundation or floor, which stays */ slab: boolean; /** Held by this part although drawn slightly apart from it */ tie: Node | null; reach: number; dead: boolean; mesh: THREE.Mesh | null; start: number; count: number }
export interface Block { pos: number[]; nor: number[]; uv: number[]; c: Vec3; h: Vec3 }
interface Site { id: number; nodes: Node[]; inv: THREE.Matrix4; at: THREE.Vector3; r: number; vol: number; floor: number; down: boolean; hit: boolean; meshes: THREE.Mesh[]; slabs: Node[]; lo: Vec3; hi: Vec3 }
interface Chunk { mat: MatId; i: number; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3; t: number; site: Site | null; flat: THREE.Quaternion }

/** Roofs and floors span further than walls of the same stuff */
const reachOf = (n: Node) => { const s = n.piece.size; return Math.max(REACH[n.mat] ?? 2.2, s && s[1] < 0.5 && s[0] > 2.5 && s[2] > 2.5 ? 4.5 : 0); };
/** Bounds of a set of points after a transform */
function bounds(pts: ArrayLike<number>, M: THREE.Matrix4): [Vec3, Vec3] {
  const e = M.elements, lo: Vec3 = [1e9, 1e9, 1e9], hi: Vec3 = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pts.length; i += 3) for (let a = 0; a < 3; a++) { const v = e[a] * pts[i] + e[a + 4] * pts[i + 1] + e[a + 8] * pts[i + 2] + e[a + 12]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  return [lo, hi];
}
const corners = (c: ArrayLike<number>, h: ArrayLike<number>) => { const o: number[] = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) o.push(c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]); return o; };

/** Cut a box into blocks whose inner corners are knocked about, so a hole has a ragged edge and the outer faces stay flat. */
export function breakBox(size: Vec3, off: Vec3, cell: number, seed: number): Block[] {
  let n = size.map((s) => Math.max(1, Math.round(s / cell))); while (n[0] * n[1] * n[2] > MAX_BLOCKS) { cell *= 1.15; n = size.map((s) => Math.max(1, Math.round(s / cell))); }
  const r = rng(seed), N = n.map((k) => k + 1), node: Vec3[] = [];
  for (let k = 0; k < N[2]; k++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++) node.push([i, j, k].map((q, a) => (q / n[a] - 0.5) * size[a] + (q === 0 || q === n[a] ? 0 : (r() - 0.5) * 0.62 * size[a] / n[a])) as Vec3);
  const at = (i: number, j: number, k: number) => node[(k * N[1] + j) * N[0] + i], out: Block[] = [];
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))), b: Block = { pos: [], nor: [], uv: [], c: [0, 0, 0], h: [0, 0, 0] };
    for (const [a, d, e, f, axis] of [[1, 3, 7, 5, 0], [6, 2, 0, 4, 0], [2, 6, 7, 3, 1], [0, 1, 5, 4, 1], [4, 5, 7, 6, 2], [0, 2, 3, 1, 2]]) for (const t of [[a, d, e], [a, e, f]]) {
      const [A, B, C] = t.map((x) => c[x]), u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1;
      for (const p of [A, B, C]) { b.pos.push(...p); b.nor.push(m[0] / l, m[1] / l, m[2] / l); b.uv.push(...(axis === 1 ? [p[0] + off[0], p[2] + off[2]] : axis === 0 ? [p[2] + off[2], p[1] + off[1]] : [p[0] + off[0], p[1] + off[1]])); }
    }
    for (let a = 0; a < 3; a++) { const s = c.map((p) => p[a]), lo = Math.min(...s), hi = Math.max(...s); b.c[a] = (lo + hi) / 2; b.h[a] = (hi - lo) / 2; } out.push(b);
  }
  return out;
}
/** Cut any other shape by clipping its triangles to a grid of cells. Data is already in world space. */
export function breakMesh(pos: ArrayLike<number>, nor: ArrayLike<number>, uv: ArrayLike<number>, cell: number, seed: number): Block[] {
  const [lo, hi] = bounds(pos, new THREE.Matrix4()), r = rng(seed); let n = hi.map((v, a) => Math.max(1, Math.round((v - lo[a]) / cell))); while (n[0] * n[1] * n[2] > MAX_BLOCKS * 3) { cell *= 1.15; n = hi.map((v, a) => Math.max(1, Math.round((v - lo[a]) / cell))); }
  const cuts = n.map((k, a) => Array.from({ length: k + 1 }, (_, i) => i === 0 ? -1e9 : i === k ? 1e9 : lo[a] + (hi[a] - lo[a]) * (i + (r() - 0.5) * 0.5) / k)), cells = new Map<number, Block>();
  const clip = (poly: number[][], a: number, v: number, s: number) => { const o: number[][] = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], dp = (p[a] - v) * s, dq = (q[a] - v) * s; if (dp >= 0) o.push(p); if (dp * dq < 0) { const t = dp / (dp - dq); o.push(p.map((x, k) => x + (q[k] - x) * t)); } }); return o; };
  for (let t = 0; t < pos.length / 3; t += 3) {
    const tri = [0, 1, 2].map((k) => { const i = t + k; return [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]]; }), span = [0, 1, 2].map((a) => { const v = tri.map((p) => p[a]), A = Math.min(...v), B = Math.max(...v); let i = 0, j = n[a] - 1; while (i < j && cuts[a][i + 1] <= A) i++; while (j > i && cuts[a][j] >= B) j--; return [i, j]; });
    for (let i = span[0][0]; i <= span[0][1]; i++) for (let j = span[1][0]; j <= span[1][1]; j++) for (let k = span[2][0]; k <= span[2][1]; k++) {
      let p: number[][] = tri; [i, j, k].forEach((q, a) => { if (p.length) p = clip(p, a, cuts[a][q], 1); if (p.length) p = clip(p, a, cuts[a][q + 1], -1); }); if (p.length < 3) continue;
      const id = (k * n[1] + j) * n[0] + i, b = cells.get(id) ?? cells.set(id, { pos: [], nor: [], uv: [], c: [0, 0, 0], h: [0, 0, 0] }).get(id)!;
      for (let q = 1; q < p.length - 1; q++) for (const v of [p[0], p[q], p[q + 1]]) { b.pos.push(v[0], v[1], v[2]); b.nor.push(v[3], v[4], v[5]); b.uv.push(v[6], v[7]); }
    }
  }
  const I = new THREE.Matrix4(); for (const b of cells.values()) { const [l, h] = bounds(b.pos, I); for (let a = 0; a < 3; a++) { b.c[a] = (l[a] + h[a]) / 2; b.h[a] = Math.max(0.03, (h[a] - l[a]) / 2); } }
  return [...cells.values()];
}

/** For each part, how far sideways its weight has to travel to reach the ground; Infinity when nothing holds it. */
export function loadPaths(nodes: Node[]): Float64Array {
  const n = nodes.length, cost = new Float64Array(n).fill(Infinity), E = 0.13, by = nodes.map((_, i) => i).sort((a, b) => nodes[a].lo[0] - nodes[b].lo[0]), near: number[][] = nodes.map(() => []);
  for (let a = 0; a < n; a++) { const i = by[a], A = nodes[i]; for (let b = a + 1; b < n; b++) { const j = by[b], B = nodes[j]; if (B.lo[0] > A.hi[0] + E) break; if (A.lo[1] <= B.hi[1] + E && B.lo[1] <= A.hi[1] + E && A.lo[2] <= B.hi[2] + E && B.lo[2] <= A.hi[2] + E) { near[i].push(j); near[j].push(i); } } }
  const at = new Map(nodes.map((x, i) => [x, i])); nodes.forEach((x, i) => { const j = x.tie ? at.get(x.tie) : undefined; if (j !== undefined) { near[i].push(j); near[j].push(i); } });
  const heap: [number, number][] = [], push = (c: number, i: number) => { let k = heap.push([c, i]) - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], end = heap.pop()!; if (heap.length) { heap[0] = end; for (let k = 0; ;) { let m = k; for (const c of [2 * k + 1, 2 * k + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  nodes.forEach((x, i) => { if (x.base) { cost[i] = 0; push(0, i); } });
  while (heap.length) { const [c, i] = pop(); if (c > cost[i]) continue; const A = nodes[i];
    for (const j of near[i]) { const B = nodes[j], x = (B.lo[0] + B.hi[0]) / 2, y = (B.lo[1] + B.hi[1]) / 2, z = (B.lo[2] + B.hi[2]) / 2, dx = Math.max(A.lo[0] - x, 0, x - A.hi[0]), dz = Math.max(A.lo[2] - z, 0, z - A.hi[2]), hang = Math.max(0, A.lo[1] - y) * 0.8, d = Math.hypot(dx, dz), side = B.lo[1] < A.hi[1] - 0.15 ? Math.min(d, Math.max(A.hi[0] - A.lo[0], A.hi[2] - A.lo[2]) / 2) : 0 /* beside it, so the load also crosses half of A */, k = c + d + side + hang; if (k < cost[j] - 1e-6) { cost[j] = k; push(k, j); } } }
  return cost;
}

/** Everything built that can be knocked down. Untouched buildings stay in the map's merged meshes and cost nothing extra. */
export class Destruction {
  group = new THREE.Group(); sites: Site[] = []; private falling: { n: Node; s: Site; t: number; v: Vec3 | null }[] = []; private chunks: Chunk[] = []; private inst = new Map<MatId, { im: THREE.InstancedMesh; next: number; live: Set<number> }>(); private saved = new Map<Node, Float32Array>(); private r = rng(777);
  private pile = new Map<string, { h: number; box: Box | null }>(); private shape: THREE.BufferGeometry;
  /** Told of dust to raise, and of a building coming down with its volume */ onDust: (p: Vec3, k: number) => void = () => {}; onFall: (at: Vec3, volume: number, id: number) => void = () => {};
  constructor(private kit: Kit, private meshes: THREE.Group, private mats: Record<MatId, THREE.Material>, private grid: ColliderGrid, private ground: (x: number, z: number) => number) {
    this.shape = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2).toNonIndexed(); { const p = this.shape.getAttribute('position'), h = (x: number, y: number, z: number, k: number) => { const s = Math.sin(Math.round(x * 2) * 12.9 + Math.round(y * 2) * 78.2 + Math.round(z * 2) * 37.7 + k * 9.1) * 43758.5; return (s - Math.floor(s) - 0.5) * 0.24; }; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setXYZ(i, x + h(x, y, z, 1), y + h(x, y, z, 2), z + h(x, y, z, 3)); } this.shape.computeVertexNormals(); }
    this.build(); for (const m of new Set(kit.pieces.map((p) => p.mat))) if (m !== 'glass') this.pool(m);
  }
  private build() {
    const byMat = new Map(this.meshes.children.map((m) => [m.userData.mat as MatId, m as THREE.Mesh])), groups = new Map<number, Piece[]>(); for (const p of this.kit.pieces) (groups.get(p.group) ?? groups.set(p.group, []).get(p.group)!).push(p);
    this.sites = [...groups].map(([id, list]) => {
      const inv = this.kit.sites[id].clone().invert(), floor = this.kit.floors[id], s: Site = { id, nodes: [], inv, at: new THREE.Vector3(), r: 0, vol: 0, floor, down: false, hit: false, meshes: [], slabs: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }, all = new THREE.Box3();
      for (const p of list) {
        const mesh = byMat.get(p.mat)!, M = new THREE.Matrix4().multiplyMatrices(inv, p.M), pts = p.size ? corners([0, 0, 0], [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]) : (mesh.geometry.getAttribute('position').array as Float32Array).subarray(p.start * 3, (p.start + p.count) * 3), [lo, hi] = bounds(pts, p.size ? M : inv);
        const vol = p.size ? p.size[0] * p.size[1] * p.size[2] : Math.min((hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]) * 0.1, 4), slab = hi[1] < floor + 0.5; for (let a = 0; a < 3; a++) { s.lo[a] = Math.min(s.lo[a], lo[a]); s.hi[a] = Math.max(s.hi[a], hi[a]); }
        s.nodes.push({ mat: p.mat, piece: p, block: null, lo, hi, vol, boxes: p.boxes, base: slab || lo[1] < floor + 0.12, slab, tie: null, reach: 0, dead: false, mesh, start: p.start, count: p.count }); if (!slab) s.vol += vol;
        const [a, b] = bounds(pts, p.size ? p.M : new THREE.Matrix4()); all.expandByPoint(new THREE.Vector3(...a)).expandByPoint(new THREE.Vector3(...b));
      }
      all.getBoundingSphere(new THREE.Sphere(s.at)); s.r = all.getSize(new THREE.Vector3()).length() / 2; s.slabs = s.nodes.filter((n) => n.slab && (n.hi[0] - n.lo[0]) * (n.hi[2] - n.lo[2]) > 1.5); return s;
    });
  }
  /** What is still up, 0..1 */
  standing(id: number) { const s = this.sites.find((x) => x.id === id); return s ? s.down ? 0 : s.nodes.reduce((v, n) => v + (n.dead || n.slab ? 0 : n.vol), 0) / (s.vol || 1) : 0; }
  /** Whether a point is inside a building's outline */
  within(id: number, p: ArrayLike<number>) { const s = this.site(id); if (!s) return false; const a = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(s.inv); return a.x > s.lo[0] && a.x < s.hi[0] && a.z > s.lo[2] && a.z < s.hi[2] && a.y < s.hi[1]; }
  site(id: number) { return this.sites.find((x) => x.id === id); }

  /** Work out what every part leans on while the building is whole, so nothing falls that was built to stand. */
  private settle(s: Site) {
    let c = loadPaths(s.nodes); const apart = (a: Node, b: Node) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.lo[k] - b.hi[k], b.lo[k] - a.hi[k])));
    for (let guard = 0; guard < 40; guard++) { // tie on anything drawn a little apart from its support
      const loose = s.nodes.filter((_, i) => c[i] === Infinity), held = s.nodes.filter((_, i) => c[i] < Infinity); if (!loose.length || !held.length) break;
      const best = loose.map((n) => held.reduce<[number, Node]>((b, h) => { const d = apart(n, h); return d < b[0] ? [d, h] : b; }, [1e9, held[0]])), min = Math.min(...best.map((b) => b[0])); loose.forEach((n, i) => { if (best[i][0] <= min * 1.2 + 0.01) n.tie = best[i][1]; }); c = loadPaths(s.nodes);
    }
    s.nodes.forEach((n, i) => { n.reach = Math.max(reachOf(n), c[i] * 1.2 + 0.4); }); s.hit = true;
  }

  /** Open a hole of about this radius, then bring down whatever is no longer held up. */
  blast(p: ArrayLike<number>, R: number) {
    const P = new THREE.Vector3(p[0], p[1], p[2]), q = new THREE.Vector3(), inv = new THREE.Matrix4(); let any = false;
    for (const s of this.sites) {
      if (s.down || s.at.distanceTo(P) > s.r + R * 2.6) continue; let broke = false;
      const gap = (n: Node) => { if (n.block && !n.piece.size) { const b = n.block; return Math.hypot(...[P.x, P.y, P.z].map((v, a) => Math.max(0, Math.abs(v - b.c[a]) - b.h[a]))); } if (n.piece.size) { inv.copy(n.piece.M).invert(); q.copy(P).applyMatrix4(inv); const c = n.block?.c ?? [0, 0, 0], h = n.block?.h ?? n.piece.size.map((v) => v / 2); return Math.hypot(...[q.x, q.y, q.z].map((v, a) => Math.max(0, Math.abs(v - c[a]) - h[a]))); } q.copy(P).applyMatrix4(s.inv); return Math.hypot(...[q.x, q.y, q.z].map((v, a) => Math.max(0, n.lo[a] - v, v - n.hi[a]))); };
      const hits = s.nodes.filter((n) => !n.dead && !n.slab && gap(n) < R * (SOFT[n.mat] ?? 1)); if (!hits.length) continue; if (!s.hit) this.settle(s);
      for (const n of hits) for (const b of n.block ? [n] : this.fracture(s, n)) { const d = gap(b), e = R * (SOFT[b.mat] ?? 1); if (d < e * (0.62 + 0.38 * this.r())) { this.drop(b, s, P, Math.max(2.5, 15 * (1 - d / e)) * Math.min(1.5, Math.sqrt(R / 2))); broke = true; } }
      if (broke) { any = true; this.check(s, P); }
    }
    return any;
  }
  private check(s: Site, P: THREE.Vector3) {
    const wait = new Set(this.falling.map((f) => f.n)), near = P.clone().applyMatrix4(s.inv), lose: Node[] = []; let up = s.nodes.filter((n) => !n.dead && !wait.has(n)), all = false;
    for (let k = 0; k < 12; k++) { // what falls takes the parts leaning on it along
      const left = up.reduce((v, n) => v + (n.slab ? 0 : n.vol), 0), c = loadPaths(up); all = left < s.vol * 0.42; const go = new Set(up.filter((n, i) => !n.slab && (all || c[i] > n.reach))); if (!go.size) break; lose.push(...go); up = up.filter((n) => !go.has(n)); if (all) break;
    }
    for (const n of lose) for (const b of n.block ? [n] : this.fracture(s, n)) { const y = b.lo[1] - s.floor, d = Math.hypot((b.lo[0] + b.hi[0]) / 2 - near.x, (b.lo[2] + b.hi[2]) / 2 - near.z); this.falling.push({ n: b, s, t: 0.1 + y * 0.06 + d * 0.035 + this.r() * 0.14, v: null }); }
    if (all && !s.down) { s.down = true; if (s.vol > 6) this.onFall([s.at.x, this.ground(s.at.x, s.at.z), s.at.z], s.vol, s.id); }
  }
  /** Swap a whole part for the blocks it breaks into. */
  private fracture(s: Site, n: Node): Node[] {
    const p = n.piece, cell = (CELL[n.mat] ?? 0.72) * (n.vol > 30 ? 1.5 : 1), seed = p.start * 7 + p.count; if (p.size && Math.max(...p.size) < cell * 1.5) return [n];
    const src = n.mesh!.geometry, take = (k: string, w: number) => (src.getAttribute(k).array as Float32Array).slice(n.start * w, (n.start + n.count) * w), blocks = p.size ? breakBox(p.size, p.off, cell, seed) : breakMesh(take('position', 3), take('normal', 3), take('uv', 2), cell, seed);
    const verts = blocks.reduce((v, b) => v + b.pos.length / 3, 0), pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), uv = new Float32Array(verts * 2), I = new THREE.Matrix4(), M = p.size ? p.M : I, L = new THREE.Matrix4().multiplyMatrices(s.inv, M), N = new THREE.Matrix3().getNormalMatrix(M), v = new THREE.Vector3(); let o = 0;
    const g = new THREE.BufferGeometry(), mesh = new THREE.Mesh(g, this.mats[n.mat]); const out = blocks.map((b): Node => {
      const start = o; for (let i = 0; i < b.pos.length; i += 3, o++) { v.set(b.pos[i], b.pos[i + 1], b.pos[i + 2]).applyMatrix4(M).toArray(pos, o * 3); v.set(b.nor[i], b.nor[i + 1], b.nor[i + 2]).applyMatrix3(N).normalize().toArray(nor, o * 3); } uv.set(b.uv, start * 2);
      const [lo, hi] = bounds(p.size ? corners(b.c, b.h) : b.pos, L), e = M.elements, w = v.set(...b.c).applyMatrix4(M), boxes: Box[] = n.boxes.length ? [{ c: [w.x, w.y, w.z], h: [...b.h], m: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], r: Math.hypot(...b.h), what: n.boxes[0].what }] : [];
      boxes.forEach((x) => this.grid.add(x)); return { mat: n.mat, piece: p, block: b, lo, hi, vol: n.vol / blocks.length, boxes, base: n.base && lo[1] < s.floor + 0.12, slab: n.slab || (n.base && hi[1] < s.floor + 0.5) /* stumps stay */, tie: null, reach: reachOf(n), dead: false, mesh, start, count: b.pos.length / 3 };
    });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.mat = n.mat; mesh.userData.left = out.length; s.meshes.push(mesh); this.group.add(mesh);
    const close = (m: Node, to: Node) => out.reduce((a, b) => { const d = (q: Node) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, to.lo[k] - q.hi[k], q.lo[k] - to.hi[k]))); return d(b) < d(a) ? b : a; }, m); if (n.tie) close(out[0], n.tie).tie = n.tie; for (const m of s.nodes) if (m.tie === n) m.tie = close(out[0], m);
    this.hide(n); s.nodes.splice(s.nodes.indexOf(n), 1, ...out); return out;
  }
  /** Take a part out of its mesh and out of the way of drones. */
  private hide(n: Node) {
    n.dead = true; n.boxes.forEach((b) => this.grid.remove(b)); const a = n.mesh!.geometry.getAttribute('position') as THREE.BufferAttribute, arr = a.array as Float32Array;
    if (!n.block) this.saved.set(n, arr.slice(n.start * 3, (n.start + n.count) * 3)); arr.fill(0, n.start * 3, (n.start + n.count) * 3); a.addUpdateRange(n.start * 3, n.count * 3); a.needsUpdate = true;
    if (n.block && --n.mesh!.userData.left === 0) n.mesh!.visible = false;
    this.onBreak?.(n);
  }
  private drop(n: Node, s: Site, P: THREE.Vector3 | null, speed: number) {
    if (n.dead) return; this.hide(n); const M = n.piece.size ? n.piece.M : null, c = new THREE.Vector3(...(n.block?.c ?? [0, 0, 0])), h: Vec3 = [...(n.block?.h ?? (n.piece.size ? n.piece.size.map((v) => v / 2) as Vec3 : [0.3, 0.1, 0.3]))], q = new THREE.Quaternion(); if (M) { c.applyMatrix4(M); q.setFromRotationMatrix(M); } else if (!n.block) c.set((n.lo[0] + n.hi[0]) / 2, (n.lo[1] + n.hi[1]) / 2, (n.lo[2] + n.hi[2]) / 2).applyMatrix4(s.inv.clone().invert());
    if (n.mat === 'glass') return; if (!M) h.forEach((v, a) => { h[a] = Math.min(v, 0.5); }); const r = this.r, away = P ? c.clone().sub(P) : new THREE.Vector3(); if (P) away.normalize().multiplyScalar(speed).add(new THREE.Vector3((r() - 0.5) * speed * 0.5, r() * speed * 0.45, (r() - 0.5) * speed * 0.5)); else away.set((r() - 0.5) * 1.6, 0, (r() - 0.5) * 1.6);
    const big = Math.max(...h) > 0.22 && P; for (let i = 0; i < (big ? 2 : 1); i++) { const k = big ? 0.5 + r() * 0.4 : 0.86 + r() * 0.12, s3 = new THREE.Vector3(...h).multiplyScalar(2 * k).max(new THREE.Vector3(0.05, 0.05, 0.05)), at = c.clone(); if (i) at.add(new THREE.Vector3((r() - 0.5) * h[0], (r() - 0.5) * h[1], (r() - 0.5) * h[2])); this.chunk(n.mat, at, away.clone().multiplyScalar(i ? 0.6 + r() * 0.6 : 1), q, s3, s); }
    if (r() < (P ? 0.4 : 0.16)) this.onDust([c.x, c.y, c.z], P ? 1.1 : 1.6);
  }
  /** Loose pieces of one material. Made up front, so the first blast does not wait for a shader. */
  /** Have these loose pieces at hand before the first is thrown, so that it does not make the game stutter */
  stock(...mats: MatId[]) { for (const m of mats) this.pool(m); }
  private pool(mat: MatId) {
    let e = this.inst.get(mat); if (!e) { const im = new THREE.InstancedMesh(this.shape, this.mats[mat], MAX_CHUNKS); im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = true; this.group.add(im); this.inst.set(mat, e = { im, next: 0, live: new Set() }); } return e;
  }
  private chunk(mat: MatId, p: THREE.Vector3, v: THREE.Vector3, q: THREE.Quaternion, s: THREE.Vector3, site: Site | null) {
    const e = this.pool(mat);
    let i = e.next; for (let k = 0; k < MAX_CHUNKS && e.live.has(i); k++) i = (i + 1) % MAX_CHUNKS; if (e.live.has(i)) return; e.next = (i + 1) % MAX_CHUNKS; e.im.count = Math.max(e.im.count, i + 1); e.live.add(i); const r = this.r;
    const thin = s.x <= s.y && s.x <= s.z ? 0 : s.y <= s.z ? 1 : 2, flat = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.7, r() * 6.28, (r() - 0.5) * 0.7, 'YXZ')); if (thin !== 1) flat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...(thin ? [1, 0, 0] : [0, 0, 1]) as Vec3), Math.PI / 2));
    this.chunks.push({ mat, i, p: p.clone(), v, q: q.clone(), w: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(2 + v.length() * 0.9), s, t: 0, site, flat });
  }
  /** Throw a loose piece that came off something this class does not keep */
  throwPiece(mat: MatId, p: THREE.Vector3, v: THREE.Vector3, size: THREE.Vector3) { this.chunk(mat, p, v, new THREE.Quaternion(), size, null); }
  /** Whether a building has lost anything since the start */
  scratched(id: number) { const s = this.site(id); return !!s && (s.down || (s.hit && s.nodes.some((n) => n.dead && !n.slab))); }
  private top(x: number, z: number, s: Site | null) { const g = this.ground(x, z); if (!s) return g + (this.pile.get(this.cell(x, z))?.h ?? 0); const a = new THREE.Vector3(x, g, z).applyMatrix4(s.inv), slab = s.slabs.find((n) => a.x > n.lo[0] && a.x < n.hi[0] && a.z > n.lo[2] && a.z < n.hi[2]); return Math.max(g, slab ? g + slab.hi[1] - a.y : g) + (this.pile.get(this.cell(x, z))?.h ?? 0); }
  private cell(x: number, z: number) { return Math.floor(x / PILE) + ',' + Math.floor(z / PILE); }
  private rest(c: Chunk) {
    const k = this.cell(c.p.x, c.p.z), e = this.pile.get(k) ?? this.pile.set(k, { h: 0, box: null }).get(k)!, under = this.top(c.p.x, c.p.z, c.site) - e.h; e.h = Math.min(1.9, e.h + Math.min(0.5, c.s.x * c.s.y * c.s.z / (PILE * PILE) * 0.8));
    if (e.h > 0.3) { if (e.box) this.grid.remove(e.box); const x = (Math.floor(c.p.x / PILE) + 0.5) * PILE, z = (Math.floor(c.p.z / PILE) + 0.5) * PILE, h = e.h / 2; e.box = { c: [x, under + h, z], h: [PILE / 2, h, PILE / 2], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], r: Math.hypot(PILE / 2, h, PILE / 2), what: 'rubble' }; this.grid.add(e.box); }
  }
  /** For replays: told of every part or block that comes away, and a look at the loose pieces and at how whole parts were */ onBreak: ((n: Node) => void) | null = null;
  get flung(): readonly Readonly<Chunk>[] { return this.chunks; } get pools(): ReadonlyMap<MatId, { im: THREE.InstancedMesh }> { return this.inst; } get whole(): ReadonlyMap<Node, Float32Array> { return this.saved; }
  /** Quick enough to call every frame: does nothing once the dust settles. */
  update(dt: number) {
    if (this.falling.length) { for (const f of this.falling) f.t -= dt; const now = this.falling.filter((f) => f.t <= 0); if (now.length) { this.falling = this.falling.filter((f) => f.t > 0); for (const f of now) this.drop(f.n, f.s, null, 0); } }
    if (!this.chunks.length) return; const M = new THREE.Matrix4(), dq = new THREE.Quaternion(), touched = new Set<THREE.InstancedMesh>();
    this.chunks = this.chunks.filter((c) => {
      c.t += dt; c.v.y -= 9.81 * dt; c.v.multiplyScalar(1 - 0.12 * dt); c.p.addScaledVector(c.v, dt); const w = c.w, a = w.length() * dt; if (a > 1e-4) c.q.premultiply(dq.setFromAxisAngle(w.clone().normalize(), a)); const half = Math.min(c.s.x, c.s.y, c.s.z) / 2, y = this.top(c.p.x, c.p.z, c.site) + half * 0.8; let done = false;
      if (c.p.y < y) { c.p.y = y; if (c.v.y < -5 && this.r() < 0.1) this.onDust([c.p.x, y, c.p.z], 1.3); c.v.y = Math.abs(c.v.y) * 0.18; c.v.x *= 0.55; c.v.z *= 0.55; c.w.multiplyScalar(0.5); c.q.slerp(c.flat, 0.4); if (c.v.length() < 0.7 || c.t > 9) { c.q.copy(c.flat); this.rest(c); done = true; } }
      const e = this.inst.get(c.mat)!; e.im.setMatrixAt(c.i, M.compose(c.p, c.q, c.s)); touched.add(e.im); if (done) e.live.delete(c.i); return !done;
    });
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
  }
  get busy() { return this.falling.length + this.chunks.length > 0; }
  /** Put every building back for the next attempt. */
  reset() {
    this.falling = []; this.chunks = []; for (const s of this.sites) { for (const n of s.nodes) if (n.block && !n.dead) n.boxes.forEach((b) => this.grid.remove(b)); s.meshes.forEach((m) => { this.group.remove(m); m.geometry.dispose(); }); s.meshes = []; }
    for (const [n, old] of this.saved) { const a = n.mesh!.geometry.getAttribute('position') as THREE.BufferAttribute; a.array.set(old, n.start * 3); a.addUpdateRange(n.start * 3, n.count * 3); a.needsUpdate = true; n.boxes.forEach((b) => this.grid.add(b)); }
    if (this.saved.size) this.build(); else for (const s of this.sites) { s.down = false; } this.saved.clear(); for (const e of this.pile.values()) if (e.box) this.grid.remove(e.box); this.pile.clear(); for (const e of this.inst.values()) { e.im.count = 0; e.next = 0; e.live.clear(); }
  }
}
/** Radius of the hole a charge opens in brick; `size` as for an explosion. */
export const breach = (size: number) => clamp(0.95 * size ** 0.6, 0.6, 9);
