import * as THREE from 'three';
import { Skin } from './city-shell';
import { boxAt, type Frame } from './city-mesh';
import type { Box, MatId } from './kit';
import type { Vec3 } from './physics';
import { rng, vnoise } from './noise';

// How the modelled houses break. A house keeps its own list of blasts in a small table on the card, and the shader leaves out whatever
// lies inside one, so a hole has the same ragged edge in every version of the house and in its shadow. What shows through the hole
// (the thickness of the walls, floors, rooms, roof timbers) is only built once a house has been hit.

/** What has to be known of a house to break it. Its front stands on z = 0 and it reaches back to -d; y is up from the pavement. */
export interface Body { w: number; d: number; floors: number[]; eave: number; roof: 'tile' | 'mansard' | 'flat'; /** Eaves to ridge */ rise: number; col: number; faces: { x: number; z: number; yaw: number; w: number; y0: number; h: number; side: number; holes: number[][] }[] }
/** A blast in the space of the house: middle, reach, and how sooty it is */
export interface Hole { x: number; y: number; z: number; r: number; soot: number }
type P3 = [number, number, number];

export const SLOTS = 256, COLS = 32, HOLES = 27, /** Row that things burnt out all over share, and row for those that only lost their windows */ BURNT = 255, GLASSLESS = 254, WHOLE = 999;
/** `broken` gives: whether this spot is gone, how much soot is on it, and whether glass here is smashed. tough: how much longer than plaster this lasts, in hundredths. */
export const BREAK_GLSL = `uniform highp sampler2D tBreak;
float bkh(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float bkn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(bkh(i),bkh(i+vec3(1,0,0)),f.x),mix(bkh(i+vec3(0,1,0)),bkh(i+vec3(1,1,0)),f.x),f.y),mix(mix(bkh(i+vec3(0,0,1)),bkh(i+vec3(1,0,1)),f.x),mix(bkh(i+vec3(0,1,1)),bkh(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec3 broken(float slot, vec3 w, int K, float tough){
  int s = int(slot+.5); if (s == 0) return vec3(0.); vec4 v = vec4(w, 1.), q = texelFetch(tBreak, ivec2(3,s), 0); vec3 p = vec3(dot(texelFetch(tBreak, ivec2(0,s), 0), v), dot(texelFetch(tBreak, ivec2(1,s), 0), v), dot(texelFetch(tBreak, ivec2(2,s), 0), v));
  int mode = int(q.y+.5), n = int(q.w+.5); if (mode == 4) return vec3(0., 0., 1.); if (mode == 3) return vec3(0., .82 + .18*bkn(w*3.), 1.);
  vec3 b = K == 3 ? (floor(p/vec3(.26,.085,.26))+.5)*vec3(.26,.085,.26) : p; // brickwork breaks brick by brick
  float n1 = bkn(b*1.4+7.)-.5, n2 = bkn(b*(K == 4 ? 9. : 5.)+3.)-.5, n0 = bkn(b*.42+1.)-.5, soot = 0., smash = 0., hold = tough > 54. ? 0. : 1. - tough*.01; // 55: never goes
 
  if (q.x < ${WHOLE - 1}. && tough < 54.) { float h = q.x + 3.*(bkn(vec3(p.xz*.33, q.z+4.))-.42) + 1.3*n1 + .5*n2 - tough*.02; if (mode == 1 ? p.y < h || bkn(b*.9+11.)*.8 + bkn(b*3.1)*.2 < q.z : p.y > h) return vec3(1., 0., 1.); soot = mode == 1 ? 0. : .55*smoothstep(3., 0., h-p.y); smash = 1.; }
  for (int i = 0; i < n; i++) { vec4 c = texelFetch(tBreak, ivec2(4+i,s), 0); float r = floor(c.w)*.01, k = fract(c.w), d = length(p-c.xyz), m = min(r, 2.2); if (d < (r + (r-m)*.7*n0 + m*(.5*n1 + .24*n2) + (K == 1 || K == 8 ? .1*m : 0.))*hold) return vec3(1., 0., 1.); vec3 o = p-c.xyz; o.y *= o.y > 0. ? .5 : 1.25; float far = length(o)/r; soot = max(soot, k*(1.-smoothstep(.95, 2.2 + 1.2*n1, far))); if (d < r*2.7) smash = 1.; }
  return vec3(0., tough > .5 ? soot*.45 : soot, smash); }
/** Whether this bit of a smashed pane has fallen out: what stays are splinters in the frame */
/* A heap of broken bricks, mortar and plaster: lumps of two sizes with dark gaps between them */
vec2 lump(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9., id = 0.; for (int y=-1;y<2;y++) for (int x=-1;x<2;x++) { vec2 g = vec2(x,y), o = vec2(bkh(vec3(i+g,1.)), bkh(vec3(i+g,5.))); vec2 e = abs(g+o-f)*vec2(1.,1.35); float d = max(e.x, e.y) + .35*min(e.x, e.y); if (d < a) { b = a; a = d; id = bkh(vec3(i+g,9.)); } else if (d < b) b = d; } return vec2(b-a, id); }
vec3 rubble(vec3 w, vec3 n, float ao, float far){ vec3 m = abs(n); vec2 p = m.y > .45 ? w.xz : m.x > m.z ? w.zy : w.xy; vec2 l = lump(p*6.5), t = lump(p*17.); float near = 1.-smoothstep(14., 45., far), k = bkn(w*.8), g = bkn(w*2.6); vec3 dust = mix(vec3(.235,.19,.15), vec3(.33,.295,.24), g), c = dust; if (l.y > .55) c = mix(c, l.y > .8 ? vec3(.30,.13,.085) : vec3(.37,.34,.29), .75*smoothstep(.02, .10, l.x)); if (t.y > .5) c = mix(c, t.y > .75 ? vec3(.33,.15,.10) : vec3(.40,.37,.32), .5*smoothstep(.03, .14, t.x)*near); c *= mix(.8, (.22 + .78*smoothstep(.0, .2, l.x))*(.5 + .5*smoothstep(0., .22, t.x))*(.55 + .75*fract(l.y*31.))*(.7 + .5*fract(t.y*23.)), near); c = mix(c, dust*.62, .35 + .4*smoothstep(.45, .7, bkn(w*3.7))); c *= .7 + .6*k; return c*mix(.7, 1., ao); }
bool fell(vec3 w, vec2 u){ return bkn(w*2.1)*.55 + bkn(w*7.)*.3 + bkh(floor(w*23.))*.15 < .66; }`;

/** The table of blasts, one row for each broken house */
export class BreakTable {
  data = new Float32Array(SLOTS * COLS * 4); tex = new THREE.DataTexture(this.data, COLS, SLOTS, THREE.RGBAFormat, THREE.FloatType); private free: number[] = [];
  constructor() { this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; for (let i = GLASSLESS - 1; i > 0; i--) this.free.push(i); this.data[(BURNT * COLS + 3) * 4 + 1] = 3; this.tex.needsUpdate = true; }
  take(): number { return this.free.pop() ?? 0; }
  give(s: number) { if (s > 0 && s < GLASSLESS) { this.data.fill(0, s * COLS * 4, (s + 1) * COLS * 4); this.free.push(s); this.tex.needsUpdate = true; } }
  /** mode 0: what stands, mode 1: what is falling, with `crumble` of it gone */
  write(s: number, inv: THREE.Matrix4, holes: Hole[], cut = WHOLE, mode = 0, crumble = 0) {
    const e = inv.elements, d = this.data, o = s * COLS * 4; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) d[o + r * 4 + c] = e[c * 4 + r]; d[o + 12] = cut; d[o + 13] = mode; d[o + 14] = crumble; d[o + 15] = Math.min(HOLES, holes.length);
    holes.slice(0, HOLES).forEach((h, i) => { d[o + 16 + i * 4] = h.x; d[o + 17 + i * 4] = h.y; d[o + 18 + i * 4] = h.z; d[o + 19 + i * 4] = Math.round(h.r * 100) + Math.min(0.98, h.soot); }); this.tex.needsUpdate = true;
  }
  dispose() { this.tex.dispose(); }
}

/** Add a blast to a list, joining it with one already there when they are nearly the same */
export function addHole(list: Hole[], h: Hole) {
  const same = list.find((q) => Math.hypot(q.x - h.x, q.y - h.y, q.z - h.z) < Math.min(q.r, h.r) * 0.35); if (same) { same.r = Math.min(Math.max(same.r, h.r) * 1.14, 9); same.soot = Math.max(same.soot, h.soot); return; }
  list.push({ ...h }); if (list.length > HOLES) list.splice(list.reduce((k, q, i) => (q.r < list[k].r ? i : k), 0), 1);
}
const inside = (holes: Hole[], x: number, y: number, z: number, k = 0.95) => holes.some((h) => (h.x - x) ** 2 + (h.y - y) ** 2 + (h.z - z) ** 2 < (h.r * k) ** 2);
/** Share of the outer wall of each storey that is gone, and of its worst side */
export function damageOf(b: Body, holes: Hole[]): { all: number; side: number }[] {
  let y = 0; return b.floors.map((fh) => { let n = 0, g = 0, worst = 0; for (const F of b.faces) { if (F.y0) continue; let m = 0, k = 0; const c = Math.cos(F.yaw), s = Math.sin(F.yaw); for (let u = 0.25; u < F.w; u += 0.5) for (const t of [0.2, 0.5, 0.8]) { m++; if (inside(holes, F.x + u * c, y + fh * t, F.z - u * s)) k++; } n += m; g += k; if (m) worst = Math.max(worst, k / m); } y += fh; return { all: g / Math.max(1, n), side: worst }; });
}
/** The lowest storey that no longer carries what is above it, or -1 */
export function fails(b: Body, holes: Hole[]): number { return damageOf(b, holes).findIndex((q) => q.all > 0.33 || (q.side > 0.82 && q.all > 0.24)); }

/** Flat pieces turned to one side of the house */
class Side { c: number; s: number; constructor(public x: number, public z: number, public yaw: number) { this.c = Math.cos(yaw); this.s = Math.sin(yaw); } at(u: number, y: number, n: number): P3 { return [this.x + u * this.c + n * this.s, y, this.z - u * this.s + n * this.c]; } out(): P3 { return [this.s, 0, this.c]; } }
const rgb = (c: number, k = 1): P3 => [Math.min(255, (c >> 16 & 255) * k), Math.min(255, (c >> 8 & 255) * k), Math.min(255, (c & 255) * k)];
const PAINT = [0xd9cfb8, 0xc3cdbd, 0xd4b9a2, 0xb9c4cc, 0xddd8cc, 0xc9b07f], BRICK = [0x8d5a47, 0x9a6650, 0x7f5344], WOOD = 0x8a6846, WALL = 0.32, SLAB = 0.26;
function solid(S: Skin, c: P3, w: number, h: number, d: number, e: THREE.Euler, surf: string, col: P3, ao = 0.8, dirt = 0.4) {
  const q = new THREE.Quaternion().setFromEuler(e), v = new THREE.Vector3(), at = (a: number, b: number, f: number): P3 => { v.set(a * w / 2, b * h / 2, f * d / 2).applyQuaternion(q); return [c[0] + v.x, c[1] + v.y, c[2] + v.z]; };
  for (const [n, a, b, su, sv] of [[[1, 0, 0], [0, 0, -1], [0, 1, 0], d, h], [[-1, 0, 0], [0, 0, 1], [0, 1, 0], d, h], [[0, 1, 0], [1, 0, 0], [0, 0, -1], w, d], [[0, -1, 0], [1, 0, 0], [0, 0, 1], w, d], [[0, 0, 1], [1, 0, 0], [0, 1, 0], w, h], [[0, 0, -1], [-1, 0, 0], [0, 1, 0], w, h]] as [P3, P3, P3, number, number][]) {
    v.set(...n).applyQuaternion(q); const N: P3 = [v.x, v.y, v.z], p = (i: number, j: number) => at(n[0] + a[0] * i + b[0] * j, n[1] + a[1] * i + b[1] * j, n[2] + a[2] * i + b[2] * j); S.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], N, surf, col, [[0, 0], [su, 0], [su, sv], [0, sv]], n[1] < 0 ? ao * 0.6 : ao, dirt); }
}
/** One layer of a wall with its openings, `n` metres in from its face */
function layer(S: Skin, F: Body['faces'][number], lo: number, hi: number, n: number, surf: string, col: P3, ao: (y: number) => number, dirt = 0.25) {
  const P = new Side(F.x, F.z, F.yaw), U = new Set([0, F.w]), V = new Set([lo, hi]), cuts = F.holes.filter((q) => q[3] > lo && q[2] < hi); for (const q of cuts) { U.add(q[0]); U.add(q[1]); V.add(Math.max(lo, q[2])); V.add(Math.min(hi, q[3])); } const us = [...U].filter((u) => u >= 0 && u <= F.w).sort((a, b) => a - b), vs = [...V].sort((a, b) => a - b), N = P.out();
  for (let i = 1; i < us.length; i++) for (let j = 1; j < vs.length; j++) { const a = us[i - 1], b = us[i], c = vs[j - 1], d = vs[j]; if (b - a < 0.01 || d - c < 0.01 || cuts.some((q) => q[0] < (a + b) / 2 && q[1] > (a + b) / 2 && q[2] < (c + d) / 2 && q[3] > (c + d) / 2)) continue; S.poly([P.at(a, c, -n), P.at(b, c, -n), P.at(b, d, -n), P.at(a, d, -n)], N, surf, col, [[a, c], [b, c], [b, d], [a, d]], [ao(c), ao(c), ao(d), ao(d)], dirt); }
}
/** Bricks, slabs and timbers lying about */
function litter(S: Skin, r: () => number, at: P3, spread: number, n: number, size: number, tile: number, on?: (x: number, z: number) => number) {
  for (let i = 0; i < n; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * spread, k = r(), e = new THREE.Euler((r() - 0.5) * 1.1, r() * 6.283, (r() - 0.5) * 1.1), c: P3 = [at[0] + Math.cos(a) * q, 0, at[2] + Math.sin(a) * q], s = size * (0.5 + r()); if (on) at = [at[0], on(c[0], c[2]) - 0.01, at[2]];
    if (k < 0.5) { c[1] = at[1] + 0.05; solid(S, c, 0.24, 0.075, 0.115, e, 'brick', rgb(BRICK[i % 3], 0.9 + r() * 0.3)); } else if (k < 0.74) { c[1] = at[1] + s * 0.12; solid(S, c, s * 0.9, s * 0.3, s * 0.6, e, r() < 0.5 ? 'brick' : 'stone', rgb(r() < 0.5 ? 0xb5aa98 : BRICK[i % 3])); } else if (k < 0.87) { c[1] = at[1] + 0.12; solid(S, c, 0.09 + r() * 0.08, 0.1, 0.8 + r() * 1.9, e, 'wood', rgb(WOOD, 0.6 + r() * 0.5)); } else { c[1] = at[1] + 0.05; solid(S, c, 0.24, 0.025, 0.34, e, 'clay', rgb(tile)); } }
}
/** Height of the heap a fallen house leaves, over a spot of its ground */
export function heap(b: Body, cut: number, x: number, z: number, seed: number) { const u = Math.max(0, Math.abs(x) - b.w * 0.36) / (b.w * 0.14 + 1.7), v = Math.max(0, Math.abs(z + b.d / 2) - b.d * 0.34) / (b.d * 0.16 + 1.9), k = Math.max(0, 1 - Math.hypot(u, v)); return Math.min(0.7 + (b.eave + b.rise * 0.4 - Math.max(0, cut)) * 0.2, 3.4) * k ** 0.7 * (0.55 + 0.9 * vnoise(x / 1.9 + seed, z / 1.9, 7)); }

/** Everything behind the skin of a house that has been opened: null when there is nothing to see */
export function insides(b: Body, holes: Hole[], cut: number, seed: number, tile = 0x6a4f44): THREE.BufferGeometry | null {
  if (!holes.length && cut >= WHOLE) return null; const S = new Skin(), r = rng(seed * 17 + 5), tough = (n: number) => { S.piece = 200 + n; }, near = (y0: number, y1: number, k = 2) => cut < WHOLE || holes.some((h) => h.y + h.r * k > y0 && h.y - h.r * k < y1), W = b.w - WALL * 2, D = b.d - WALL * 2, z0 = -WALL, z1 = -b.d + WALL; let y = 0;
  b.floors.forEach((fh, k) => {
    const y0 = y, y1 = y + fh; y = y1; if (!near(y0, y1) || (cut < WHOLE && y0 > cut + 3)) return; const paint = PAINT[Math.floor(r() * PAINT.length)], brick = rgb(BRICK[Math.floor(r() * 3)]), shade = (v: number) => 0.5 + 0.2 * Math.min(1, (v - y0) / fh);
    // The wall in depth: plaster is gone further than brick, and brick a little further with every course
    for (const F of b.faces) { if (F.y0) continue; [0.03, 0.1, 0.17, 0.24].forEach((n, i) => { tough(3 + i * 2); layer(S, F, y0, y1, n, 'brick', brick, () => 0.75, 0.15); }); tough(1); layer(S, F, y0, y1, WALL, 'render', rgb(paint), shade, 0.12); }
    // Floor: boards on joists, lath and plaster under them
    if (k) { const p = (yy: number, up: boolean, surf: string, col: P3, ao: number) => { const m = 4; for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) { const xa = -W / 2 + W * i / m, xb = -W / 2 + W * (i + 1) / m, za = z1 + D * j / m, zb = z1 + D * (j + 1) / m; S.poly([[xa, yy, za], [xb, yy, za], [xb, yy, zb], [xa, yy, zb]], [0, up ? 1 : -1, 0], surf, col, [[za, xa], [za, xb], [zb, xb], [zb, xa]], ao, 0.25); } }; tough(12); p(y0 + 0.01, true, 'wood', rgb(WOOD, 0.95), 0.62); tough(4); p(y0 - SLAB, false, 'render', rgb(0xd6d1c4), 0.5); const n = Math.round(W / 0.62); for (let i = 0; i <= n; i++) { tough(14 + Math.floor(r() * 26)); solid(S, [-W / 2 + W * i / n, y0 - SLAB / 2, (z0 + z1) / 2], 0.09, SLAB - 0.05, D, new THREE.Euler(), 'wood', rgb(0x6d5138), 0.6, 0.3); } }
    // Rooms: a wall along the middle, two across, and something in each room
    const mid = z0 - D * (0.46 + r() * 0.1), wall = (F: Body['faces'][number]) => { for (const n of [0, 0.06, 0.12]) { tough(n === 0.06 ? 6 : 2); layer(S, F, y0, y1 - SLAB, n, n === 0.06 ? 'brick' : 'render', n === 0.06 ? brick : rgb(PAINT[(k + (n ? 2 : 0) + seed) % PAINT.length]), shade, 0.12); } }, door = W * (0.2 + r() * 0.3); wall({ x: -W / 2, z: mid, yaw: 0, w: W, y0: 0, h: 0, side: 0, holes: [[door, door + 0.9, y0, y0 + 2.05]] });
    for (const front of [true, false]) { const x = (r() - 0.5) * W * 0.4, len = front ? z0 - mid : mid - 0.12 - z1; if (W > 5.5) wall({ x, z: front ? mid : z1, yaw: -Math.PI / 2, w: len, y0: 0, h: 0, side: 0, holes: [] });
      for (const e of [-1, 1]) { const cx = e < 0 ? (-W / 2 + x) / 2 : (W / 2 + x) / 2, back = front ? mid + 0.02 : z1 + 0.02, none = new THREE.Euler(0, (r() - 0.5) * 0.12, 0), q = r(); tough(18); if (inside(holes, cx, y0 + 0.5, back + 0.6, 1.1)) continue;
        if (q < 0.3) { solid(S, [cx, y0 + 0.28, back + 1.05], 1.5, 0.3, 2, none, 'cloth', rgb([0xb9b3a4, 0x7d8ea0, 0xa86f5c][Math.floor(r() * 3)]), 0.6, 0.2); solid(S, [cx, y0 + 0.5, back + 0.05], 1.6, 0.9, 0.07, none, 'wood', rgb(0x5e4430), 0.6); } else if (q < 0.55) solid(S, [cx, y0 + 1, back + 0.3], 1.3, 2, 0.55, none, 'wood', rgb([0x7a5a3c, 0xcfc8b8, 0x4c3a2c][Math.floor(r() * 3)]), 0.6); else if (q < 0.8) { solid(S, [cx, y0 + 0.72, back + 1.2], 1.4, 0.05, 0.85, none, 'wood', rgb(0x9a744c), 0.65); for (const [a, c] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) solid(S, [cx + a, y0 + 0.36, back + 1.2 + c], 0.06, 0.7, 0.06, none, 'wood', rgb(0x7d5c3a), 0.6); } else { solid(S, [cx, y0 + 0.24, back + 0.5], 1.9, 0.42, 0.85, none, 'cloth', rgb(0x5d6b62), 0.6, 0.2); solid(S, [cx, y0 + 0.62, back + 0.14], 1.9, 0.6, 0.2, none, 'cloth', rgb(0x5d6b62), 0.6, 0.2); } } }
    tough(30); for (const h of holes) if (cut >= WHOLE && h.y > y0 - h.r && h.y < y1 + h.r && r() < 0.95) litter(S, r, [Math.max(-W / 2 + 1, Math.min(W / 2 - 1, h.x)), y0 + 0.02, Math.max(z1 + 1, Math.min(z0 - 1, h.z - Math.sign(h.z + b.d / 2) * h.r * 0.7))], Math.min(2.2, h.r), 26, 0.5, tile);
  });
  // Roof timbers, and the boards under the tiles
  if (b.roof === 'tile' && cut >= WHOLE && near(b.eave, b.eave + b.rise, 1.3)) { const a = Math.atan2(b.rise, b.d / 2), L = Math.hypot(b.rise, b.d / 2) - 0.2, n = Math.round(W / 0.85); for (const e of [1, -1]) { const c = (o: number, x: number): P3 => [x, b.eave + 0.1 + b.rise / 2 - Math.cos(a) * o, -b.d / 2 + e * (b.d / 4) - e * Math.sin(a) * o]; for (let i = 0; i <= n; i++) { tough(12 + Math.floor(r() * 30)); solid(S, c(0.16, -W / 2 + W * i / n), 0.09, 0.17, L, new THREE.Euler(e * a, 0, 0), 'wood', rgb(0x77593b), 0.6, 0.2); } tough(3); solid(S, c(0.05, 0), W, 0.03, L, new THREE.Euler(e * a, 0, 0), 'wood', rgb(0x8f704b), 0.6, 0.2); } tough(4); solid(S, [0, b.eave - 0.05, -b.d / 2], W, 0.2, D, new THREE.Euler(), 'wood', rgb(WOOD), 0.55, 0.3); }
  else if (b.roof !== 'tile' && cut >= WHOLE && near(b.eave - 0.5, b.eave + b.rise)) { tough(5); solid(S, [0, b.eave - 0.1, -b.d / 2], W, 0.24, D, new THREE.Euler(), 'stone', rgb(0xa9a69e), 0.55, 0.3); }
  if (cut < WHOLE) { // the heap
    const n = 26, X = b.w + 5, Z = b.d + 5, p = (i: number, j: number): P3 => { const x = (i / n - 0.5) * X, z = -b.d / 2 + (j / n - 0.5) * Z; const h = heap(b, cut, x, z, seed); return [x, h - 0.04 + (h > 0.1 ? (vnoise(x * 2.3 + 9, z * 2.3, seed) - 0.5) * 0.5 : 0), z]; }; tough(55); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)]; if (q.every((c) => c[1] < 0)) continue; const u = new THREE.Vector3(...q[2]).sub(new THREE.Vector3(...q[0])), v = new THREE.Vector3(...q[3]).sub(new THREE.Vector3(...q[1])), N = v.cross(u).normalize(); if (N.y < 0) N.negate(); S.poly(q, [N.x, N.y, N.z], 'gravel', rgb([0xa08877, 0x8f8478, 0x9b7a68][(i * 3 + j) % 3]), q.map((c): [number, number] => [c[0], c[2]]), 0.8, 0.5); }
    for (let i = 0; i < 150; i++) { const x = (r() - 0.5) * (b.w + 3.4), z = -b.d / 2 + (r() - 0.5) * (b.d + 3.8), h = heap(b, cut, x, z, seed); if (h > 0.05) { litter(S, r, [x, h - 0.02, z], 0.75, 8, 0.75, tile, (u, v) => heap(b, cut, u, v, seed)); if (i % 7 === 0) solid(S, [x, h + 0.15, z], 0.14, 0.18, 2 + r() * 2.6, new THREE.Euler((r() - 0.5) * 0.9, r() * 6, 0), 'wood', rgb(0x6d5138)); if (i % 15 === 0) solid(S, [x, h + 0.1, z], 0.9 + r() * 1.1, 0.3, 0.7 + r() * 0.8, new THREE.Euler((r() - 0.5) * 0.9, r() * 6, (r() - 0.5) * 0.7), 'brick', rgb(BRICK[i % 3])); } }
  } else for (const h of holes) if (h.y - h.r < 7) { tough(55); const s = [[0, h.z], [0, -b.d - h.z], [1, b.w / 2 - h.x], [-1, h.x + b.w / 2]].map(([e, q], i) => ({ i, e, q: Math.abs(q) })).sort((p, q) => p.q - q.q)[0], o = 0.9 + h.r * 0.35, at: P3 = s.i === 0 ? [h.x, 0, o] : s.i === 1 ? [h.x, 0, -b.d - o] : [s.e * (b.w / 2 + o), 0, h.z]; litter(S, r, at, 0.8 + h.r * 0.7, Math.round(16 + h.r * 16), 0.6, tile); }
  return S.build();
}

/** Boxes that stop a drone in a broken house: what is left of its walls, floors, middle wall and roof. With a hole through it a drone can fly in. */
export function solids(b: Body, F: Frame, holes: Hole[], cut: number, seed: number): Box[] {
  const out: Box[] = [], top = cut < WHOLE ? cut + 0.3 : Infinity, run = (n: number, ok: (i: number) => boolean, add: (a: number, b: number) => void) => { let a = -1; for (let i = 0; i <= n; i++) { const k = i < n && ok(i); if (k && a < 0) a = i; if (!k && a >= 0) { add(a, i); a = -1; } } };
  let y = 0; b.floors.forEach((fh, k) => { const y0 = y; y += fh; if (y0 > top) return; const rows = 3, h = fh / rows;
    for (const f of b.faces) { if (f.y0) continue; const n = Math.max(1, Math.round(f.w / 0.7)), s = f.w / n, c = Math.cos(f.yaw), q = Math.sin(f.yaw); for (let j = 0; j < rows; j++) { const yy = y0 + (j + 0.5) * h; if (yy > top) continue; run(n, (i) => { const u = (i + 0.5) * s, x = f.x + u * c, z = f.z - u * q; return !inside(holes, x, yy, z) && !(f.holes.some((w) => u > w[0] && u < w[1] && yy > w[2] && yy < w[3]) && inside(holes, x, yy, z, 2.4)); }, (a, e) => { const u = (a + e) / 2 * s, n0 = -WALL / 2; out.push(boxAt(F, f.x + u * c + n0 * q, yy, f.z - u * q + n0 * c, (e - a) * s, h, WALL, 'wall', f.yaw)); }); } }
    if (k) { const m = Math.max(2, Math.round(b.d / 1.1)), n = Math.max(2, Math.round(b.w / 1.1)), sx = b.w / n, sz = b.d / m; for (let j = 0; j < m; j++) run(n, (i) => !inside(holes, -b.w / 2 + (i + 0.5) * sx, y0, -(j + 0.5) * sz), (a, e) => out.push(boxAt(F, -b.w / 2 + (a + e) / 2 * sx, y0 - SLAB / 2, -(j + 0.5) * sz, (e - a) * sx, SLAB, sz))); }
    { const n = Math.round(b.w / 0.8), s = b.w / n, z = -b.d * 0.5; run(n, (i) => !inside(holes, -b.w / 2 + (i + 0.5) * s, y0 + fh / 2, z) && y0 + fh / 2 < top, (a, e) => out.push(boxAt(F, -b.w / 2 + (a + e) / 2 * s, y0 + fh / 2, z, (e - a) * s, fh, 0.14))); } });
  if (cut < WHOLE) { const s = 1.6, nx = Math.ceil((b.w + 4) / s), nz = Math.ceil((b.d + 4) / s); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = (i + 0.5 - nx / 2) * s, z = -b.d / 2 + (j + 0.5 - nz / 2) * s, h = heap(b, cut, x, z, seed); if (h > 0.25) out.push(boxAt(F, x, h / 2, z, s, h, s, 'rubble')); } return out; }
  // Roof, in strips up each slope, so that a hole in it is one
  if (b.roof === 'tile') { const a = Math.atan2(b.rise, b.d / 2), L = Math.hypot(b.rise, b.d / 2), m = 4, n = Math.max(2, Math.round(b.w / 1.2)), s = b.w / n; for (const e of [1, -1]) for (let j = 0; j < m; j++) { const t = (j + 0.5) / m, yy = b.eave + b.rise * t, z = -b.d / 2 + e * b.d / 2 * (1 - t); run(n, (i) => !inside(holes, -b.w / 2 + (i + 0.5) * s, yy, z), (p, q) => { out.push(tilted(F, -b.w / 2 + (p + q) / 2 * s, yy, z, (q - p) * s, 0.2, L / m, e * a)); }); } }
  else { const n = Math.max(2, Math.round(b.w / 1.1)), m = Math.max(2, Math.round(b.d / 1.1)), sx = b.w / n, sz = b.d / m, h = b.roof === 'flat' ? 0.4 : b.rise; for (let j = 0; j < m; j++) run(n, (i) => !inside(holes, -b.w / 2 + (i + 0.5) * sx, b.eave + (b.roof === 'flat' ? 0 : h * 0.6), -(j + 0.5) * sz), (p, q) => out.push(boxAt(F, -b.w / 2 + (p + q) / 2 * sx, b.eave + (b.roof === 'flat' ? 0 : h / 2), -(j + 0.5) * sz, (q - p) * sx, h, sz))); }
  return out;
}
/** A box leaning about its own long side */
function tilted(F: Frame, u: number, y: number, v: number, w: number, h: number, d: number, rx: number): Box { const b = boxAt(F, u, y, v, w, h, d), c = Math.cos(rx), s = Math.sin(rx), m = b.m, Y = [m[3], m[4], m[5]], Z = [m[6], m[7], m[8]]; for (let i = 0; i < 3; i++) { m[3 + i] = Y[i] * c + Z[i] * s; m[6 + i] = -Y[i] * s + Z[i] * c; } return b; }

export type Toss = (mat: MatId, p: THREE.Vector3, v: THREE.Vector3, size: THREE.Vector3) => void;
/** Throw out what a blast knocked loose */
export function burst(toss: Toss, dust: (p: Vec3, k: number) => void, P: THREE.Vector3, out: THREE.Vector3, R: number, r: () => number) {
  const n = Math.min(26, Math.round(5 + R * 3.4)); for (let i = 0; i < n; i++) { const q = new THREE.Vector3((r() - 0.5) * R * 1.3, (r() - 0.5) * R * 1.3, (r() - 0.5) * R * 1.3).add(P), big = r() < 0.3, wood = r() < 0.2; toss(wood ? 'wood' : r() < 0.7 ? 'brick' : 'concrete', q, out.clone().multiplyScalar(3 + r() * 9).add(new THREE.Vector3((r() - 0.5) * 7, 1 + r() * 5, (r() - 0.5) * 7)), wood ? new THREE.Vector3(0.1, 0.1, 0.7 + r() * 1.1) : big ? new THREE.Vector3(0.4 + r() * 0.5, 0.2 + r() * 0.2, 0.3 + r() * 0.4) : new THREE.Vector3(0.22, 0.08, 0.11)); }
  for (let i = 0; i < 2 + R * 0.6; i++) dust([P.x + (r() - 0.5) * R + out.x, P.y + (r() - 0.5) * R, P.z + (r() - 0.5) * R + out.z], 1 + R * 0.35);
}

/** One house that can be broken, wherever its model comes from */
export interface Target { /** Plot */ id: number; body: Body; M: THREE.Matrix4; frame: Frame; seed: number; tile: number; /** Its meshes at each level */ geo: () => THREE.BufferGeometry[]; /** Told of its row in the table: 0 when it is whole again */ mark: (slot: number) => void; /** Take away its loose parts (what is painted behind windows, names) where the test says so */ trim?: (gone: (x: number, y: number, z: number, room: boolean) => boolean) => void; /** The plain boxes that stand for it while it is whole */ boxes: Box[] }
interface Broken { t: Target; inv: THREE.Matrix4; slot: number; holes: Hole[]; cut: number; mesh: THREE.Mesh | null; boxes: Box[]; hurt: boolean; /** Wants its rooms made anew */ dirty: boolean }
interface Falling { b: Broken; wait: number; t: number; slot: number; mesh: THREE.Mesh | null; from: number; lean: THREE.Vector3; h: number }
/** Something standing in the street by itself */
export interface Stray { id: string; at: Float32Array; x: number; y: number; z: number; slot?: number }
interface Flung { o: Stray; v: THREE.Vector3; spin: THREE.Vector3; p: THREE.Vector3; q: THREE.Quaternion; end: THREE.Quaternion; size: number; t: number; box: Box | null; floor: number }
export interface BreakWorld { merged: THREE.Material; shade: THREE.Material; add: (b: Box) => void; remove: (b: Box) => void; toss: Toss; dust: (p: Vec3, k: number) => void; burn: (p: Vec3, k: number) => void; fall: (at: Vec3, volume: number, r: number, within: (p: ArrayLike<number>) => boolean) => void; /** Something moved or changed shape: draw it again */ stale: () => void }
const CAR = /^(hatch|estate)$/, POLE = /^(street-lamp|sign)$/, FIXED = /^(manhole|drain|grate)$/;

export class Breaks {
  group = new THREE.Group(); private done = new Map<Target, Broken>(); private falling: Falling[] = []; private flung: Flung[] = []; private moved = new Map<Stray, { at: Float32Array; x: number; y: number; z: number; box: Box | null; now: Box | null }>(); private r = rng(77);
  constructor(private table: BreakTable, private w: BreakWorld) { table.data[(GLASSLESS * COLS + 3) * 4 + 1] = 4; }
  /** Break whatever of these the blast reaches. Returns those with a new hole in them. */
  blast(p: ArrayLike<number>, R: number, list: Iterable<Target>, burn: number, quiet = false): Target[] {
    const out: Target[] = [], P = new THREE.Vector3(p[0], p[1], p[2]);
    for (const t of list) {
      const b = t.body, l = P.clone().applyMatrix4(t.M.clone().invert()), top = b.eave + b.rise, dx = Math.max(0, Math.abs(l.x) - b.w / 2), dz = Math.max(0, l.z, -b.d - l.z), dy = Math.max(0, l.y - top, -l.y), D = Math.hypot(dx, dy, dz); if (D > R * 2.2) continue;
      let q = this.done.get(t); if (!q) { const slot = this.table.take(); if (!slot) continue; q = { t, inv: t.M.clone().invert(), slot, holes: [], cut: WHOLE, mesh: null, boxes: [], hurt: false, dirty: false }; this.done.set(t, q); t.mark(slot); }
      const open = D < R * 0.9 && l.y < q.cut + 1.5; addHole(q.holes, { x: l.x, y: l.y, z: l.z, r: R, soot: this.r() < burn ? 0.95 : 0.6 }); this.table.write(q.slot, q.inv, q.holes, q.cut); this.w.stale(); if (!open) continue;
      if (!q.hurt) for (const o of t.boxes) this.w.remove(o); q.hurt = q.dirty = true; out.push(t); const face = this.way(b, l).transformDirection(t.M); if (!quiet) burst(this.w.toss, this.w.dust, P, face, R, this.r); this.walls(q); this.trim(q);
      const k = q.cut < WHOLE || this.falling.some((f) => f.b === q) ? -1 : fails(b, q.holes); if (k >= 0) { const from = b.floors.slice(0, k).reduce((a, c) => a + c, 0) + (k ? 0.4 : 1.1 + this.r()); this.falling.push({ b: q, wait: quiet ? 0 : 0.25 + this.r() * 0.35, t: 0, slot: 0, mesh: null, from, lean: this.way(b, l), h: top }); }
    } return out;
  }
  /** Out of the house from a spot on it */
  private way(b: Body, l: THREE.Vector3) { const s: [number, THREE.Vector3][] = [[Math.abs(l.z), new THREE.Vector3(0, 0, 1)], [Math.abs(l.z + b.d), new THREE.Vector3(0, 0, -1)], [Math.abs(b.w / 2 - l.x), new THREE.Vector3(1, 0, 0)], [Math.abs(b.w / 2 + l.x), new THREE.Vector3(-1, 0, 0)], [Math.abs(b.eave + b.rise * 0.6 - l.y), new THREE.Vector3(0, 1, 0)]]; return s.sort((x, y) => x[0] - y[0])[0][1]; }
  private trim(q: Broken) { q.t.trim?.((x, y, z, room) => y > q.cut || inside(q.holes, x, y, z, room ? 2 : 1)); }
  private walls(q: Broken) { for (const o of q.boxes) this.w.remove(o); q.boxes = solids(q.t.body, q.t.frame, q.holes, q.cut, q.t.seed); for (const o of q.boxes) this.w.add(o); }
  private rooms(q: Broken) { if (q.mesh) { this.group.remove(q.mesh); q.mesh.geometry.dispose(); q.mesh = null; } q.dirty = false; const g = insides(q.t.body, q.holes, q.cut, q.t.seed, q.t.tile); if (g) { q.mesh = this.mesh(g, q.slot); q.mesh.matrix.copy(q.t.M); } }
  private mesh(g: THREE.BufferGeometry, slot: number) { stampSlot(g, slot); const m = new THREE.Mesh(g, this.w.merged); m.customDepthMaterial = this.w.shade; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.matrixWorldNeedsUpdate = true; this.group.add(m); return m; }
  private start(f: Falling) {
    const q = f.b, b = q.t.body, at = new THREE.Vector3(0, 0, -b.d / 2).applyMatrix4(q.t.M); f.slot = this.table.take(); if (f.slot) { const src = q.t.geo()[1], g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, k === 'aMat' ? a.clone() : a); g.setIndex(src.index); g.boundingSphere = src.boundingSphere; f.mesh = this.mesh(g, f.slot); f.mesh.matrix.copy(q.t.M); this.table.write(f.slot, q.inv, q.holes, f.from, 1, 0); }
    q.cut = f.from; q.dirty = true; this.table.write(q.slot, q.inv, q.holes, q.cut); this.walls(q); this.trim(q); this.w.stale(); const v = b.w * b.d * (f.h - f.from) * 0.35, r = Math.hypot(b.w, b.d) / 2, c = q.inv; this.w.fall([at.x, 0.1, at.z], v, r, (p) => { const l = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(c); return Math.abs(l.x) < b.w / 2 + 1 && l.z < 1 && l.z > -b.d - 1 && l.y < f.h; });
    for (let i = 0; i < 16; i++) { const p = new THREE.Vector3((this.r() - 0.5) * b.w, f.from + this.r() * (b.eave - f.from), this.r() < 0.5 ? 0.3 : -b.d - 0.3), n = p.z > 0 ? 1 : -1; p.applyMatrix4(q.t.M); const o = new THREE.Vector3(0, 0, n).transformDirection(q.t.M); this.w.toss(this.r() < 0.6 ? 'brick' : this.r() < 0.5 ? 'wood' : 'concrete', p, o.multiplyScalar(1.5 + this.r() * 4).add(new THREE.Vector3(0, this.r() * 2, 0)), new THREE.Vector3(0.3 + this.r() * 0.8, 0.15 + this.r() * 0.2, 0.2 + this.r() * 0.5)); }
  }
  update(dt: number) {
    let made = false; for (const f of [...this.falling]) {
      if ((f.wait -= dt) > 0) continue; if (!f.t) this.start(f); f.t += dt; const b = f.b.t.body, drop = 3.6 * f.t * f.t, k = Math.min(1, drop / Math.max(2.5, (f.h - f.from) * 0.8)), M = f.b.t.M;
      if (this.r() < dt * 34) { const p = new THREE.Vector3((this.r() - 0.5) * (b.w + 2), f.from * 0.5 + this.r() * 2.5, -this.r() * b.d * 1.1 + 0.8).applyMatrix4(M); this.w.dust([p.x, p.y, p.z], 2.6); }
      if (f.mesh) { const T = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(f.lean.z * 0.2 * k, 0, -f.lean.x * 0.2 * k)); T.setPosition(0, -drop, 0); f.mesh.matrix.multiplyMatrices(M, T); f.mesh.matrixWorldNeedsUpdate = true; this.table.write(f.slot, f.mesh.matrix.clone().invert(), f.b.holes, f.from, 1, 0.12 + 0.8 * k); }
      if (k >= 1) { if (f.mesh) { this.group.remove(f.mesh); f.mesh.geometry.dispose(); } this.table.give(f.slot); this.falling.splice(this.falling.indexOf(f), 1); this.w.stale(); }
    }
    for (const q of this.done.values()) if (q.dirty && !made) { this.rooms(q); made = true; } // one a frame
    for (const f of [...this.flung]) {
      f.t += dt; f.v.y -= 9.8 * dt; f.p.addScaledVector(f.v, dt); const a = f.spin.length(); if (a > 0.01) f.q.premultiply(new THREE.Quaternion().setFromAxisAngle(f.spin.clone().normalize(), a * dt)); let rest = false; if (f.p.y <= f.floor && f.v.y < 0) { f.p.y = f.floor; f.v.set(f.v.x * 0.5, Math.abs(f.v.y) < 1.6 ? 0 : -f.v.y * 0.22, f.v.z * 0.5); f.spin.multiplyScalar(0.4); f.q.slerp(f.end, 0.45); rest = !f.v.y && f.v.length() < 0.6; } if (rest || f.t > 5) { f.q.copy(f.end); f.p.y = f.floor; this.flung.splice(this.flung.indexOf(f), 1); const m = this.moved.get(f.o)!; if (m.box) { const e = new THREE.Vector3(m.box.h[0], m.box.h[1], m.box.h[2]), R = new THREE.Matrix4().makeRotationFromQuaternion(f.q).elements; m.now = { ...m.box, c: [f.p.x, f.p.y + (Math.abs(R[5]) > 0.7 ? e.y : Math.min(e.x, e.z)), f.p.z], m: [R[0], R[1], R[2], R[4], R[5], R[6], R[8], R[9], R[10]] }; this.w.add(m.now); } }
      this.pose(f); this.w.stale();
    }
  }
  private pose(f: Flung) { const up = new THREE.Vector3(0, 1, 0).applyQuaternion(f.q), lift = up.y < -0.6 ? 1.45 : Math.abs(up.y) < 0.6 ? (CAR.test(f.o.id) ? 0.8 : 0.06) : 0; f.o.at.set(new THREE.Matrix4().compose(new THREE.Vector3(f.p.x, f.p.y + lift, f.p.z), f.q, new THREE.Vector3(f.size, f.size, f.size)).elements); f.o.x = f.p.x; f.o.y = f.p.y + 0.7; f.o.z = f.p.z; }
  /** Cars, lamps, bicycles and what else stands about. `boxOf` finds what stops a drone at one of them. */
  shove(p: ArrayLike<number>, R: number, all: Stray[], boxOf: (o: Stray) => Box | null) {
    for (const o of all) {
      if (FIXED.test(o.id)) continue; const dx = o.x - p[0], dy = o.y - p[1], dz = o.z - p[2], d = Math.hypot(dx, dy, dz), car = CAR.test(o.id); if (d > R * 2.6 + (car ? 1.5 : 0) || this.flung.some((f) => f.o === o)) continue;
      if (!this.moved.has(o)) this.moved.set(o, { at: o.at.slice(), x: o.x, y: o.y, z: o.z, box: boxOf(o), now: null }); const own = this.moved.get(o)!.box; if (own) this.kept.set(o, own); const m = this.moved.get(o)!, near = d < R + (car ? 1.6 : 0.3); if (car) { if (near) { if (o.slot !== BURNT) this.w.burn([o.x, o.y, o.z], 1.6); o.slot = BURNT; } else { if (!o.slot) o.slot = GLASSLESS; this.w.stale(); if (d > R * 1.6 + 1.5) continue; } } else if (d < R * 0.75) { o.at.fill(0); o.slot = BURNT; if (m.box) this.w.remove(m.now ?? m.box); m.box = m.now = null; for (let i = 0; i < 3; i++) this.w.toss('steel', new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(dx * 3 + (this.r() - 0.5) * 6, 3 + this.r() * 4, dz * 3 + (this.r() - 0.5) * 6), new THREE.Vector3(0.05, 0.05, 0.3 + this.r() * 0.4)); this.w.stale(); continue; } if (!o.at[15]) continue;
      if (m.box) this.w.remove(m.now ?? m.box); m.now = null; const M = new THREE.Matrix4().fromArray(o.at), P = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(P, q, s); const l = Math.hypot(dx, dz) || 1, push = Math.max(0.15, 1 - d / (R * 2.6 + 1.5)) * (car ? 1.5 + R * 1.1 : POLE.test(o.id) ? 0.5 : 5 + R), away = new THREE.Vector3(dx / l, 0, dz / l), axis = new THREE.Vector3(away.z, 0, -away.x);
      const roll = car ? (d < R * 0.8 + 1 && R > 2.4 ? (R > 5 ? Math.PI : Math.PI / 2) : 0) : Math.PI / 2, turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (this.r() - 0.5) * (car ? 0.9 : 3)); let end: THREE.Quaternion; if (car) end = new THREE.Quaternion().multiplyQuaternions(turn, q.clone()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll * (this.r() < 0.5 ? 1 : -1))); else end = new THREE.Quaternion().setFromAxisAngle(axis, roll).multiply(turn).multiply(q);
      this.flung.push({ o, v: away.clone().multiplyScalar(push).setY(push * (car ? 0.75 : 0.6)), spin: axis.clone().multiplyScalar(car ? roll * 1.4 : 3 + this.r() * 3), p: P.clone(), q, end, size: s.x || 1, t: 0, box: m.box, floor: Math.min(P.y, car ? 0.09 : 0.13) });
    }
  }
  /** Everything as it was */
  reset() {
    for (const f of this.falling) { if (f.mesh) { this.group.remove(f.mesh); f.mesh.geometry.dispose(); } this.table.give(f.slot); } this.falling = []; this.flung = [];
    for (const [t, q] of this.done) { t.mark(0); this.table.give(q.slot); if (q.mesh) { this.group.remove(q.mesh); q.mesh.geometry.dispose(); } if (q.hurt) { for (const o of q.boxes) this.w.remove(o); for (const o of t.boxes) this.w.add(o); } } this.done.clear();
    for (const [o, m] of this.moved) { if (m.now) this.w.remove(m.now); o.at.set(m.at); o.x = m.x; o.y = m.y; o.z = m.z; o.slot = 0; } this.boxesBack(); this.moved.clear(); this.w.stale(); this.r = rng(77);
  }
  private boxesBack() { for (const [o] of this.moved) { const b = this.kept.get(o); if (b) { this.w.remove(b); this.w.add(b); } } } private kept = new Map<Stray, Box>();
  /** Houses with holes, and those that came down */
  get count() { let hurt = 0, down = 0; for (const q of this.done.values()) { if (q.hurt) hurt++; if (q.cut < WHOLE) down++; } return { hurt, down }; }
  down(t: Target) { return (this.done.get(t)?.cut ?? WHOLE) < WHOLE; }
  dispose() { this.table.dispose(); for (const q of this.done.values()) q.mesh?.geometry.dispose(); }
}
/** The four walls of a house modelled as a whole, with its windows found from the panes in them */
export function openings(w: number, d: number, h: number, glass?: THREE.BufferGeometry): Body['faces'] {
  const F: Body['faces'] = [[-w / 2, 0, 0, w], [w / 2, -d, Math.PI, w], [-w / 2, -d, -Math.PI / 2, d], [w / 2, 0, Math.PI / 2, d]].map(([x, z, yaw, l], side) => ({ x, z, yaw, w: l, y0: 0, h, side, holes: [] })); if (!glass?.index) return F; const p = glass.getAttribute('position'), I = glass.index, v = [0, 1, 2].map(() => new THREE.Vector3());
  for (let i = 0; i < I.count; i += 3) { v.forEach((q, k) => q.fromBufferAttribute(p, I.getX(i + k)).add(new THREE.Vector3(0, 0, -d / 2))); const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize(); if (Math.abs(n.y) > 0.3) continue; for (const f of F) { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); if (n.x * s + n.z * c < 0.9) continue; const u = v.map((q) => (q.x - f.x) * c - (q.z - f.z) * s), off = (v[0].x - f.x) * s + (v[0].z - f.z) * c; if (Math.abs(off) > 0.7) continue; let q = [Math.min(...u) - 0.08, Math.max(...u) + 0.08, Math.min(...v.map((e) => e.y)) - 0.08, Math.max(...v.map((e) => e.y)) + 0.08]; for (;;) { const k = f.holes.findIndex((o) => o[0] < q[1] && o[1] > q[0] && o[2] < q[3] && o[3] > q[2]); if (k < 0) break; const o = f.holes.splice(k, 1)[0]; q = [Math.min(o[0], q[0]), Math.max(o[1], q[1]), Math.min(o[2], q[2]), Math.max(o[3], q[3])]; } f.holes.push(q); } } return F;
}
/** A speck of broken wall below the ground: drawn while the map loads, it has the card prepared before the first real hole */
export function speck(w: Pick<BreakWorld, 'merged' | 'shade'>): THREE.Mesh { const S = new Skin(); S.poly([[0, -9, 0], [0.01, -9, 0], [0, -9, 0.01]], [0, 1, 0], 'brick', [90, 90, 90], [[0, 0], [1, 0], [0, 1]]); const m = new THREE.Mesh(S.build(), w.merged); m.customDepthMaterial = w.shade; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; }
/** Note a house's row of the table in every corner of its mesh */
export function stampSlot(g: THREE.BufferGeometry, slot: number) { const a = g.getAttribute('aMat') as THREE.BufferAttribute, d = a.array as Uint8Array; for (let i = 3; i < d.length; i += 4) d[i] = slot; a.needsUpdate = true; }
