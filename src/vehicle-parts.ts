// Takes the scanned vehicles apart: finds wheels, track links and gun barrels in a merged mesh and makes them move.
import * as THREE from 'three';

type V3 = [number, number, number];
/** A piece of a mesh that touches nothing else in it. */
export interface Comp { tris: number[]; lo: V3; hi: V3; mid: V3; size: V3 }
/** Loose pieces of a mesh, joined where corners sit in the same place. */
export function components(g: THREE.BufferGeometry): Comp[] {
  const p = g.getAttribute('position').array, ix = g.index!.array, n = p.length / 3, up = new Int32Array(n), seen = new Map<number, number>(), Q = 2000, H = 65536; for (let i = 0; i < n; i++) up[i] = i;
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) { const k = ((Math.round(p[i * 3] * Q) + H / 2) * H + Math.round(p[i * 3 + 1] * Q) + H / 2) * H + Math.round(p[i * 3 + 2] * Q) + H / 2, j = seen.get(k); if (j === undefined) seen.set(k, i); else up[root(i)] = root(j); }
  for (let i = 0; i < ix.length; i += 3) { up[root(ix[i])] = root(ix[i + 1]); up[root(ix[i + 2])] = root(ix[i + 1]); }
  const out = new Map<number, Comp>(); for (let i = 0; i < ix.length; i += 3) { const r = root(ix[i]); let c = out.get(r); if (!c) out.set(r, c = { tris: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], mid: [0, 0, 0], size: [0, 0, 0] }); c.tris.push(i / 3); for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const v = p[ix[i + k] * 3 + a]; if (v < c.lo[a]) c.lo[a] = v; if (v > c.hi[a]) c.hi[a] = v; } }
  for (const c of out.values()) for (let a = 0; a < 3; a++) { c.mid[a] = (c.lo[a] + c.hi[a]) / 2; c.size[a] = c.hi[a] - c.lo[a]; } return [...out.values()];
}
/** A new mesh from some pieces of another. `of` says which set each corner came from. */
export function gather(g: THREE.BufferGeometry, sets: Comp[][]): { geometry: THREE.BufferGeometry; of: number[] } {
  const src = g.index!.array, map = new Int32Array(g.getAttribute('position').count).fill(-1), from: number[] = [], ix: number[] = [], of: number[] = [];
  sets.forEach((s, j) => { for (const c of s) for (const t of c.tris) for (let k = 0; k < 3; k++) { const i = src[t * 3 + k]; if (map[i] < 0) { map[i] = from.push(i) - 1; of.push(j); } ix.push(map[i]); } });
  const o = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const a = g.getAttribute(k); if (!a) continue; const n = a.itemSize, d = new Float32Array(from.length * n); from.forEach((i, j) => { for (let q = 0; q < n; q++) d[j * n + q] = a.array[i * n + q]; }); o.setAttribute(k, new THREE.BufferAttribute(d, n)); }
  o.setIndex(from.length > 65535 ? new THREE.Uint32BufferAttribute(ix, 1) : new THREE.Uint16BufferAttribute(ix, 1)); return { geometry: o, of };
}

export interface Wheel { x: number; y: number; z: number; r: number; /** Inner and outer edge */ lo: number; hi: number; parts: Comp[] }
/** Wheels among some pieces: round discs standing on edge out at the sides, with the hubs and bolts that sit inside them. With `all`, every piece belongs to a wheel and strays go to the nearest one. */
export function findWheels(cs: Comp[], min: number, max: number, all = false): Wheel[] {
  const out: Wheel[] = [], left: Comp[] = [];
  for (const c of cs) { const [sx, sy, sz] = c.size, d = Math.max(sy, sz); if (d < min || d > max || Math.abs(sy - sz) > d * 0.05 || sx > d * 0.9 || Math.abs(c.mid[0]) < 0.9) { left.push(c); continue; }
    const w = out.find((q) => q.x * c.mid[0] > 0 && Math.hypot(q.y - c.mid[1], q.z - c.mid[2]) < 0.08); if (w) { w.parts.push(c); w.r = Math.max(w.r, d / 2); w.lo = Math.min(w.lo, c.lo[0]); w.hi = Math.max(w.hi, c.hi[0]); w.x = (w.lo + w.hi) / 2; } else out.push({ x: c.mid[0], y: c.mid[1], z: c.mid[2], r: d / 2, lo: c.lo[0], hi: c.hi[0], parts: [c] }); }
  for (const c of left) { let best: Wheel | null = null, bd = 1e9; for (const w of out) { const dy = Math.max(Math.abs(c.lo[1] - w.y), Math.abs(c.hi[1] - w.y)), dz = Math.max(Math.abs(c.lo[2] - w.z), Math.abs(c.hi[2] - w.z)), d = Math.hypot(c.mid[1] - w.y, c.mid[2] - w.z); if (w.x * c.mid[0] > 0 && d < bd && (all || (Math.max(dy, dz) < w.r * 1.02 && c.lo[0] > w.lo - 0.06 && c.hi[0] < w.hi + 0.06))) { bd = d; best = w; } } best?.parts.push(c); }
  return out.sort((a, b) => a.x * b.x < 0 ? a.x - b.x : a.z - b.z);
}

export interface Link { y: number; z: number; /** Slope of the belt here */ a: number; parts: Comp[] }
/** Track links on one side (-1 left, 1 right), in the order they pass a point as the vehicle drives forward. */
export function findLinks(cs: Comp[], side: number, min: number): Link[] {
  const mine = cs.filter((c) => c.mid[0] * side > 0), L: Link[] = []; for (const c of mine) if (c.tris.length >= min) { const l = L.find((q) => Math.hypot(q.y - c.mid[1], q.z - c.mid[2]) < 0.05); if (l) l.parts.push(c); else L.push({ y: c.mid[1], z: c.mid[2], a: 0, parts: [c] }); }
  for (const c of mine) if (c.tris.length < min) { let best = L[0], bd = 1e9; for (const l of L) { const d = Math.hypot(l.y - c.mid[1], l.z - c.mid[2]); if (d < bd) { bd = d; best = l; } } best.parts.push(c); }
  // Walk the loop link by link, starting under the belly and heading back, the way the ground run moves when driving forward
  const zs = L.map((l) => l.z), z0 = (Math.min(...zs) + Math.max(...zs)) / 2, span = Math.max(...zs) - Math.min(...zs), low = Math.min(...L.map((l) => l.y)) + 0.1, ring = [L.filter((l) => l.y < low).reduce((a, b) => (Math.abs(b.z) < Math.abs(a.z) ? b : a))], rest = L.filter((l) => l !== ring[0]);
  while (rest.length) { const l = ring[ring.length - 1]; let bi = 0, bd = 1e9; rest.forEach((q, i) => { const d = Math.hypot(q.y - l.y, q.z - l.z) + (ring.length === 1 && q.z < l.z ? 1 : 0); if (d < bd) { bd = d; bi = i; } }); ring.push(rest.splice(bi, 1)[0]); }
  // A link whose outline is off, for example one that lost a tooth in the scan, takes its place from its neighbours
  const n = ring.length, at = ring.map((l) => [l.y, l.z]); ring.forEach((l, i) => { const [py, pz] = at[(i + n - 1) % n], [qy, qz] = at[(i + 1) % n], L = Math.hypot(qy - py, qz - pz) || 1, off = Math.abs((l.y - py) * (qz - pz) - (l.z - pz) * (qy - py)) / L; if (off > 0.045 && Math.abs(l.z - z0) < span * 0.35) { l.y = (py + qy) / 2; l.z = (pz + qz) / 2; } });
  ring.forEach((l, i) => { const p = ring[(i + ring.length - 1) % ring.length], n = ring[(i + 1) % ring.length]; l.a = Math.atan2(n.y - p.y, n.z - p.z); }); return ring;
}
/** Spacing of the links on the ground, which is what has to match the speed. */
export function pitchOf(L: Link[]) { const m = L.reduce((s, l) => s + l.y, 0) / L.length, d: number[] = []; L.forEach((l, i) => { const n = L[(i + 1) % L.length]; if (l.y < m && n.y < m) d.push(Math.hypot(n.y - l.y, n.z - l.z)); }); return d.sort((a, b) => a - b)[d.length >> 1]; }

// Movement is stored in the mesh as blend shapes, so a whole side of wheels or a whole track is one draw call, any material works (burnt, thermal, shadow) and vehicles share one copy.
const targets = (g: THREE.BufferGeometry, n: number) => { const P = g.getAttribute('position').array, N = g.getAttribute('normal').array, mk = (a: ArrayLike<number>) => Array.from({ length: n }, () => new THREE.BufferAttribute(new Float32Array(a), 3)); g.morphAttributes = { position: mk(P), normal: mk(N) }; g.morphTargetsRelative = false; return g; };
/** Makes wheels turn about their own axles. Wheels with the same `group` turn together; `turn` sets how far. of[i] is the wheel that corner i belongs to. */
export function spinning(g: THREE.BufferGeometry, of: ArrayLike<number>, wheels: { y: number; z: number; group: number }[], groups: number) {
  targets(g, groups * 2); const P = g.getAttribute('position'), N = g.getAttribute('normal'), mp = g.morphAttributes.position!, mn = g.morphAttributes.normal!;
  // corner = axle + cos * spoke + sin * (spoke turned a quarter), which is a blend of the rest shape, the axle and the quarter turn
  for (let i = 0; i < P.count; i++) { const w = wheels[of[i]], a = w.group * 2; mp[a].setXYZ(i, P.getX(i), w.y, w.z); mn[a].setXYZ(i, 0, 0, 0); mp[a + 1].setXYZ(i, P.getX(i), w.y - (P.getZ(i) - w.z), w.z + (P.getY(i) - w.y)); mn[a + 1].setXYZ(i, 0, -N.getZ(i), N.getY(i)); } return g;
}
/** Sets a wheel group's angle in radians; positive rolls towards +z, which is backwards. */
export function turn(m: THREE.Mesh, group: number, a: number) { const f = m.morphTargetInfluences!; f[group * 2] = 1 - Math.cos(a) - Math.sin(a); f[group * 2 + 1] = Math.sin(a); }
/** Moves a corner that belongs to link a so that it sits the same way on link b. */
export function onto(a: { y: number; z: number; a: number }, b: { y: number; z: number; a: number }, y: number, z: number): [number, number] { const c = Math.cos(b.a - a.a), s = Math.sin(b.a - a.a), dy = y - a.y, dz = z - a.z; return [b.y + dy * c + dz * s, b.z + dz * c - dy * s]; }
/** Makes tracks run: one blend shape per side in which every link has moved up to the next one's place. A blend of 0 to 1 is one link of travel, over and over. */
export function running(g: THREE.BufferGeometry, of: ArrayLike<number>, sides: Link[][]) {
  targets(g, sides.length); const P = g.getAttribute('position'), N = g.getAttribute('normal'), mp = g.morphAttributes.position!, mn = g.morphAttributes.normal!, step = sides.flatMap((L, side) => L.map((l, i) => { const n = L[(i + 1) % L.length]; return { side, l, n, c: Math.cos(n.a - l.a), q: Math.sin(n.a - l.a) }; }));
  for (let v = 0; v < P.count; v++) { const { side, l, n, c, q } = step[of[v]], [y, z] = onto(l, n, P.getY(v), P.getZ(v)); mp[side].setXYZ(v, P.getX(v), y, z); mn[side].setXYZ(v, N.getX(v), N.getY(v) * c + N.getZ(v) * q, N.getZ(v) * c - N.getY(v) * q); } return g;
}

/** One group of wheels turning together */
export interface Roll { side: -1 | 1; r: number }
export type Part = 'rest' | 'left' | 'right' | 'rear' | 'canvas' | 'wheels' | 'track' | 'turret' | 'gun' | 'doorL' | 'doorR';
export interface Taken { part: Part; geometry: THREE.BufferGeometry; rolls?: Roll[]; wheels?: Wheel[]; links?: [Link[], Link[]]; of?: number[] }
const spun = (g: THREE.BufferGeometry, part: Part, W: Wheel[]): Taken => {
  const rolls: Roll[] = [], w = W.map((q) => { const side = Math.sign(q.x) as -1 | 1; let group = rolls.findIndex((o) => o.side === side && Math.abs(o.r - q.r) < 0.03); if (group < 0) group = rolls.push({ side, r: q.r }) - 1; return { y: q.y, z: q.z, group }; }), { geometry, of } = gather(g, W.map((q) => q.parts));
  return { part, geometry: spinning(geometry, of, w, rolls.length), rolls, wheels: W };
};
/** The gun and mantlet of the tank's turret tilt about this point, in turret space. */
export const TRUNNION: V3 = [0.01, 0.22, -1.2];
/** Middle of the APC's small turret ring */
export const APC_RING: V3 = [0.605, 1.53, -1.33];
/** Splits one mesh of a scanned vehicle into its moving parts and the rest. `node` and `mat` are its names in the model file. */
export function takeApart(id: string, node: string, mat: string, g: THREE.BufferGeometry): Taken[] {
  const out: Taken[] = [], cs = components(g), rest = new Set(cs), take = (part: Part, c: Comp[]) => { if (!c.length) return; for (const x of c) rest.delete(x); out.push({ part, geometry: gather(g, [c]).geometry }); }, spin = (part: Part, W: Wheel[]) => { if (!W.length) return; for (const w of W) for (const c of w.parts) rest.delete(c); out.push(spun(g, part, W)); };
  if (id === 'ural' && node === 'hull') { const W = findWheels(cs, 1, 1.4); spin('left', W.filter((w) => w.z < 0 && w.x < 0)); spin('right', W.filter((w) => w.z < 0 && w.x > 0)); spin('rear', W.filter((w) => w.z > 0)); }
  if (id === 'ural' && node === 'bed') take('canvas', cs.filter((c) => c.lo[1] > 1.88));
  if (mat === '00Akol2.paa' || mat === 'material_11' || mat === 'lenivec' || mat === 'wheel1') spin('wheels', findWheels(cs, 0.4, 0.8, true)); if (mat === 'wheel_2') spin('wheels', findWheels(cs, 0.3, 1, true));
  if (mat === 'Material_153' || mat === 'gusi') { const min = mat === 'gusi' ? 50 : 40, links: [Link[], Link[]] = [findLinks(cs, -1, min), findLinks(cs, 1, min)], { geometry, of } = gather(g, links.flat().map((l) => l.parts)); rest.clear(); out.push({ part: 'track', geometry: running(geometry, of, links), links, of }); }
  if (id === 'mtlb') { const near = cs.filter((c) => rest.has(c) && c.lo[1] > 1.52 && [c.lo, c.hi].every((q) => Math.hypot(q[0] - APC_RING[0], q[2] - APC_RING[2]) < 0.62) && Math.hypot(c.mid[0] - APC_RING[0], c.mid[2] - APC_RING[2]) < 0.42), stub = near.filter((c) => c.size[0] < 0.08 && c.mid[2] < -1.6); take('gun', stub); take('turret', near.filter((c) => !stub.includes(c)));
    // The two leaves of the rear door with their handles and vision flaps
    for (const s of [-1, 1]) take(s < 0 ? 'doorL' : 'doorR', cs.filter((c) => rest.has(c) && c.lo[2] > 2.9 && c.lo[1] > 0.7 && c.hi[1] < 1.46 && c.lo[0] * s > -0.02 && c.hi[0] * s > -0.02 && Math.abs(c.mid[0]) < 0.8 && c.size[0] < 0.85)); }
  if (id === 't10m' && node === 'turret') take('gun', cs.filter((c) => Math.abs(c.mid[0]) < 0.32 && c.mid[2] < -1.3 && c.size[0] < 0.8));
  if (rest.size) out.push({ part: 'rest', geometry: rest.size === cs.length ? g : gather(g, [[...rest]]).geometry }); return out;
}
