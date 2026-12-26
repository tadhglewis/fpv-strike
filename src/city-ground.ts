import * as THREE from 'three';
import { bridgeAt, HARD, HEADS, LAWNS, PARKS, quarterAt, RIVER, SIDINGS, SQUARES, STREETS, YARD } from './maps-city';
import type { P2 } from './maps';
import { clamp, smooth, vnoise } from './noise';

// The ground under Kesten: level streets, kerbs, the river cut, and the maps the ground shader paints asphalt, lane lines and paving from.

const HALF = 1024, SIZE = 2048, N = SIZE + 1;
/** Height of pavements and blocks above the carriageway, which is at 0 */
export const KERB = 0.13;
/** 1 where the land is levelled for the city, fading into hills round it */
export const level = (x: number, z: number) => (1 - smooth(1250, 2300, Math.abs(x))) * (1 - smooth(1250, 2400, -z)) * (1 - smooth(1150, 1700, z));
/** Bridges carry traffic over the river at street level */
export const deckHeight = (x: number, z: number): number | null => Math.abs(z - 100) < 260 && bridgeAt(x, z) ? 0.02 : null;

export interface Lay { /** r metres to the kerb, g metres from the centre line, b a wave of 7.5 m along the street for dashes, a metres to the next junction */ lay: Uint8Array; /** r paving, g asphalt yard, b lawn, a courtyard paving */ cov: Uint8Array }
/** Visit every metre within R of a line: cell, distance, offset to the left or right, metres along */
function along(p: P2[], R: number, f: (o: number, d: number, off: number, u: number, i: number, t: number) => void) {
  let at = 0; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], u = bx - ax, v = bz - az, l = Math.hypot(u, v) || 1e-6; for (let j = Math.max(0, Math.ceil(Math.min(az, bz) - R + HALF)); j <= Math.min(SIZE - 1, Math.max(az, bz) + R + HALF); j++) for (let k = Math.max(0, Math.ceil(Math.min(ax, bx) - R + HALF)); k <= Math.min(SIZE - 1, Math.max(ax, bx) + R + HALF); k++) { const x = k - HALF - ax, z = j - HALF - az, off = (x * v - z * u) / l; if (Math.abs(off) > R) continue; const t = clamp((x * u + z * v) / (l * l), 0, 1), d = Math.hypot(x - u * t, z - v * t); if (d <= R) f(j * SIZE + k, d, off, at + t * l, i, t); } at += l; }
}
const area = (p: P2[], f: (o: number, x: number, z: number) => void) => { const z0 = Math.max(-HALF, Math.floor(Math.min(...p.map((q) => q[1])))), z1 = Math.min(HALF - 1, Math.max(...p.map((q) => q[1]))); for (let z = z0; z <= z1; z++) { const c: number[] = []; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z) c.push((p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]); c.sort((a, b) => a - b); for (let i = 0; i + 1 < c.length; i += 2) for (let x = Math.max(-HALF, Math.ceil(c[i])); x <= Math.min(HALF - 1, c[i + 1]); x++) f((z + HALF) * SIZE + x + HALF, x, z); } };
/** Shape the heights and cover of a freshly made terrain into streets and blocks. */
export function layCity(h: Float32Array, splat: Uint8Array, aux: Uint8Array): Lay {
  const M = SIZE * SIZE, lay = new Uint8Array(M * 4), cov = new Uint8Array(M * 4), u8 = (v: number) => clamp(Math.round(v), 0, 255), d1 = new Int16Array(M).fill(20000), d2 = new Int16Array(M).fill(20000), id = new Int16Array(M).fill(-1), RIM = 10.5;
  STREETS.forEach((s, k) => { const half = s.w / 2, lines = s.w > 5.6; along(s.pts, half + RIM, (o, d, off, u) => { const e = Math.round((d - half) * 100); if (id[o] !== k) { if (e >= d1[o]) { if (e < d2[o]) d2[o] = e; return; } d2[o] = d1[o]; id[o] = k; } else if (e >= d1[o]) return; d1[o] = e; const q = o * 4; if (e > 150) { lay[q + 1] = 255; lay[q + 3] = 0; return; } let j = lines ? 25 : 0; for (const [at, r] of s.meets) { const g = Math.abs(u - at) - r; if (g < j) j = g; } lay[q + 1] = u8(128 + off * 8); lay[q + 2] = Math.abs((u / 7.5) % 1 - 0.5) * 510; lay[q + 3] = u8(j * 10); }); });
  for (const c of HEADS) along([[c.x, c.z], [c.x + 0.01, c.z]], c.r + RIM, (o, d) => { const e = Math.round((d - c.r) * 100); if (e < d1[o]) { d1[o] = e; if (id[o] < 0) id[o] = 0; lay[o * 4 + 1] = 255; lay[o * 4 + 3] = 0; } });
  const ch = { plaza: 1, lawn: 3, yard: 2 }, cover = new Uint8Array(M); for (const p of LAWNS) area(p, (o) => { cover[o] = ch.lawn; }); for (const p of PARKS) area(p, (o) => { cover[o] = ch.lawn; }); for (const p of SQUARES) area(p, (o) => { cover[o] = ch.plaza; }); for (const p of SIDINGS) along(p, 3.2, (o) => { cover[o] = ch.yard; });
  const bank = new Float32Array(SIZE * 520).fill(99), top = HALF - 160; along(RIVER.line, 78, (o, d, _off, _u, i, t) => { const w = RIVER.wide[i - 1] + (RIVER.wide[i] - RIVER.wide[i - 1]) * t, b = o - top * SIZE; if (b >= 0 && b < bank.length) bank[b] = Math.min(bank[b], d - w / 2); });
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const o = j * SIZE + i, q = o * 4, x = i - HALF, z = j - HALF, s = id[o] < 0 ? null : STREETS[id[o]], b = o - top * SIZE, wet = b >= 0 && b < bank.length ? bank[b] : 99; let d = d1[o] / 100; if (d > 0 && d < 4 && d2[o] < 400 && d2[o] > 0) d = Math.min(d, 4 - Math.hypot(4 - d, 4 - d2[o] / 100)); // rounded corners
    const walk = s?.walk ?? 0; lay[q] = u8(128 + clamp(d, -RIM, RIM) * 12); if (!s) lay[q + 1] = 255;
    if (wet < -0.2) h[j * N + i] = -0.2 + (RIVER.bed + 0.5 * vnoise(x / 9, z / 6, 71) + 0.2) * smooth(-0.2, -1.6, wet); else h[j * N + i] = KERB * smooth(-0.9, 0.9, d) /* spread out: a sharper step would show the 1 m grid as a wobble */;
    const own = quarterAt(x, z), c = cover[o], hood = own ?? quarterAt(x + 14, z) ?? quarterAt(x - 14, z) ?? quarterAt(x, z + 14) ?? quarterAt(x, z - 14), kind = c ? own : hood; /* strips along wide streets belong to the houses beside them */ if (wet > 0 && d > walk + 2 && !kind && !c && wet > 34) continue; // open country keeps its own ground
    const pave = d > -2 ? clamp((walk - d) / 3 + 0.5, 0, 1) : 0, off = 255 * (1 - pave); if (pave) cov[q] = 255 * pave; /* soft, so the edge does not follow the 1 m grid */ if (d > 0 && pave < 1 && wet > 0) { const lawn = c === ch.lawn || (!c && wet < 34), stone = !lawn && c === ch.plaza; if (stone) cov[q] = 255; else if (lawn || kind === 'houses' || kind === 'village' || kind === 'slabs') cov[q + 2] = off; else if (c === ch.yard || kind === 'sheds') cov[q + 1] = off; else if (kind) cov[q + ((kind === 'old' ? vnoise(x / 13, z / 13, 19) > 0.62 : d > 17) ? 2 : 3)] = off; }
    const river = wet < 0, hard = d < 0.2 || cov[q] + cov[q + 1] + cov[q + 3] > 127, lawn = !hard && !river; splat[q] = 0; splat[q + 1] = river ? 200 : 0; splat[q + 2] = lawn ? 60 : 0; splat[q + 3] = 0; aux[q + 1] = 0; aux[q + 2] = lawn ? 255 : 0; aux[q + 3] = river ? 0 : hard ? 255 : 38 /* mown, see LAWN */;
  }
  // Ways, squares, car parks, beds and places to play. Two channels at once mean a further kind: r+a a bed, g+a sand, r+g a ball court.
  const MIX: Record<string, number[]> = { path: [0], square: [0], lot: [1], bed: [0, 3], sand: [1, 3], court: [0, 1] };
  for (const p of YARD.patches) { const on = MIX[p.kind], lay1 = (o: number, inside: number) => { const q = o * 4; if (inside < -1.5 || lay[q] <= 128 || h[Math.floor(o / SIZE) * N + o % SIZE] < 0) return; const v = clamp(0.5 + inside / 3, 0, 1) * 255; for (let c = 0; c < 4; c++) cov[q + c] = on.includes(c) ? Math.max(cov[q + c], v) : Math.min(cov[q + c], 255 - v); if (inside > -0.7) { splat[q + 2] = 0; aux[q + 2] = 0; } if (inside > 0) aux[q + 3] = 255; };
    if ('line' in p) along(p.line, p.r + 1.5, (o, d) => lay1(o, p.r - d)); else { const c = Math.cos(p.yaw), s = Math.sin(p.yaw), hw = p.w / 2, hd = p.d / 2, X = Math.abs(c) * hw + Math.abs(s) * hd + 2, Z = Math.abs(s) * hw + Math.abs(c) * hd + 2; for (let z = Math.max(-HALF, Math.floor(p.z - Z)); z <= Math.min(HALF - 1, p.z + Z); z++) for (let x = Math.max(-HALF, Math.floor(p.x - X)); x <= Math.min(HALF - 1, p.x + X); x++) { const a = x - p.x, b = z - p.z; lay1((z + HALF) * SIZE + x + HALF, Math.min(hw - Math.abs(a * c - b * s), hd - Math.abs(a * s + b * c))); } } }
  // Paths and drives that belong to a modelled house: nothing grows through them
  for (const r of HARD) { const R = Math.hypot(r.w, r.d) / 2 + 1, c = Math.cos(r.yaw), s = Math.sin(r.yaw); for (let z = Math.floor(r.z - R); z <= r.z + R; z++) for (let x = Math.floor(r.x - R); x <= r.x + R; x++) { const u = x - r.x, v = z - r.z; if (Math.abs(u * c - v * s) > r.w / 2 + 0.45 || Math.abs(u * s + v * c) > r.d / 2 + 0.45) continue; const q = ((z + HALF) * SIZE + x + HALF) * 4; splat[q + 2] = 0; aux[q + 2] = 0; aux[q + 3] = 255; } }
  for (let j = 0; j < N; j++) h[j * N + SIZE] = h[j * N + SIZE - 1]; for (let i = 0; i < N; i++) h[SIZE * N + i] = h[(SIZE - 1) * N + i]; return { lay, cov };
}

/** Cells of the light map: 2 m */
export const LN = 1024;
/** How far up everything is in shade (from the tops of buildings, swept away from the sun), and how built up it is round about. */
export function shadeMap(tops: Float32Array, sun: THREE.Vector3): { shade: Float32Array; crowd: Float32Array } {
  const shade = new Float32Array(LN * LN), crowd = new Float32Array(LN * LN), hl = Math.hypot(sun.x, sun.z) || 1e-6, dx = sun.x / hl, dz = sun.z / hl, big = Math.max(Math.abs(dx), Math.abs(dz)), sx = dx / big, sz = dz / big, drop = 2 / big * sun.y / hl;
  // Walk from the sunward side, one row at a time: each cell inherits the shade of the cell towards the sun, a little lower
  const byX = Math.abs(dx) >= Math.abs(dz), step = (byX ? sx : sz) > 0 ? 1 : -1, slip = byX ? sz : sx;
  for (let a0 = 0; a0 < LN; a0++) { const a = step > 0 ? LN - 1 - a0 : a0, p = a + step; for (let b = 0; b < LN; b++) { let v = 0; if (p >= 0 && p < LN) { const q = b + slip, q0 = Math.floor(q), f = q - q0, at = (c: number) => { if (c < 0 || c >= LN) return 0; const o = byX ? c * LN + p : p * LN + c; return Math.max(shade[o], tops[o]); }; v = Math.max(0, at(q0) * (1 - f) + at(q0 + 1) * f - drop); } shade[byX ? b * LN + a : a * LN + b] = v; } }
  // Mean height within about 30 m, by two running sums each way
  const tmp = new Float32Array(LN * LN), R = 14; crowd.set(tops);
  for (let pass = 0; pass < 2; pass++) { for (let j = 0; j < LN; j++) { let s = 0; for (let i = -R; i < LN; i++) { if (i + R < LN) s += crowd[j * LN + i + R]; if (i - R - 1 >= 0) s -= crowd[j * LN + i - R - 1]; if (i >= 0) tmp[j * LN + i] = s / (R * 2 + 1); } } for (let i = 0; i < LN; i++) { let s = 0; for (let j = -R; j < LN; j++) { if (j + R < LN) s += tmp[(j + R) * LN + i]; if (j - R - 1 >= 0) s -= tmp[(j - R - 1) * LN + i]; if (j >= 0) crowd[j * LN + i] = s / (R * 2 + 1); } } }
  return { shade, crowd };
}

/** Reads the 2 m light map: r height of the shade, g how built up, b war, a lamplight */
export const CITY_LIGHT_GLSL = /* glsl */`
uniform sampler2D tCity; uniform vec3 uLamp;
vec4 cityAt(vec2 p){ return all(lessThan(abs(p), vec2(1020.))) ? texture2D(tCity, (p+1025.)/2048.) : vec4(0.); }
float sunAt(vec4 c, float y){ return smoothstep(-1.5, 2.5, y - c.r); }
float openAt(vec4 c, float y){ float h = max(0., c.g*1.7 - y), sky = 1./(1. + h*h*.0011 + h*.022); return 1.22*mix(sky, 1., .8)*(1. - .35*smoothstep(.45, .0, sky)); } // what the walls hide of the sky they give back, lit by it and by the sun: shade in a street is bright on a clear day`;

/** Paints streets over the ground colour. Runs where the terrain shader has `col`, `det`, `uvm`, `dx`, `dy`, `n1`, `n3`, `dist`. */
export const CITY_GROUND_PARS = /* glsl */`
uniform sampler2D tLay, tCov; ${CITY_LIGHT_GLSL}
float gGlow; float gWet;
/** Share of a pixel of size w inside |x| < r */
float band(float x, float r, float w){ return clamp((r - abs(x))/w + .5, 0., 1.)*min(1., 2.*r/w); }
/** Lines of half width r every p metres */
float ruled(float x, float p, float r, float w){ return mix(band(abs(fract(x/p+.5)-.5)*p, r, w), min(1., 2.*r/p), smoothstep(p*.35, p*.9, w)); }
vec3 slabs(vec2 p, vec2 s, vec3 c, float vary, float px, float joint){
  float row = floor(p.y/s.y); p.x += mod(row, 2.)*s.x*.5; vec2 id = vec2(floor(p.x/s.x), row); float far = smoothstep(s.y*.3, s.y*1.2, px);
  float g = max(ruled(p.x, s.x, joint, px), ruled(p.y, s.y, joint, px)); return c*(1.+(h21(id*.37)-.5)*vary*(1.-far))*(1.-.45*g); }`;
export const CITY_GROUND = /* glsl */`
gGlow = 0.; gWet = 0.; float cityOpen = 1.;
if (inside) {
  vec4 la = texture2D(tLay, uvm), cv = texture2D(tCov, uvm), lt = cityAt(vW.xz); float d = (la.r*255.-128.)/12., px = max(max(length(dx), length(dy))*.8, .004); cityOpen = 1.4*openAt(lt, .5);
  float grain = clamp(dot(col, vec3(.33))/.075, .35, 1.8), river = step(vW.y, -.9); if (river < .5) {
  float road = clamp(.5 - d/px, 0., 1.)*step(d, 5.);
  float n2 = vn(vW.xz*.23+7.), stain = vn(vW.xz*1.3);
  // Pavements, squares, courtyards and yards
  vec2 q = vW.xz; float gn = mix(1., grain, .35);
  vec3 walk = slabs(q, vec2(.6,.6), vec3(.205,.197,.183), .16, px, .006)*gn*(.86+.2*n2)*(1.-.10*stain);
  vec3 pc = slabs(q, vec2(1.2,.6), mix(vec3(.225,.214,.196), vec3(.15,.146,.142), step(.86, fract(q.x/7.2)))*(.86+.3*n1), .12, px, .007)*gn*(.9+.16*n2);
  vec3 ct = slabs(q.yx, vec2(.4,.2), vec3(.27,.215,.17), .3, px, .005)*gn*(.85+.25*n2);
  vec3 lot = col*(.95+.25*n2);
  float e = .5*clamp(px, .05, 1.); vec3 city = col;
  city = mix(city, lot, smoothstep(.5-e,.5+e,cv.g)); city = mix(city, ct, smoothstep(.5-e,.5+e,cv.a)); city = mix(city, d < 7.2 && cv.r > .5 && d > 0. ? (smoothstep(6.8,7.2,d) > .5 ? pc : walk) : pc, smoothstep(.5-e,.5+e,cv.r));
  { vec3 both = clamp((vec3(cv.r+cv.a, cv.g+cv.a, cv.r+cv.g)-1.5)/(2.*e)+.5, 0., 1.); // see layCity
    city = mix(city, vec3(.075,.052,.034)*(.55+.9*n1)*(.7+.6*stain)*gn, both.x); city = mix(city, vec3(.36,.29,.19)*(.82+.22*n1+.16*stain)*mix(1.,gn,.5), both.y); city = mix(city, mix(vec3(.035,.075,.055), vec3(.045,.088,.066), n2)*(.88+.18*stain)*gn, both.z); }
  // Carriageway: darker where tyres run, painted lines worn by traffic
  float v = (la.g*255.-128.)/8., j = la.a*25.5, w = 2.*(abs(v)-d), wave = la.b; float u = vW.x*.8+vW.z*.6;
  vec3 as = col*(.80+.30*n2); { float crack = smoothstep(.035, .0, abs(vn(vW.xz*.55)-.5))*smoothstep(.45,.7,n1); as *= 1.-.35*crack*(1.-smoothstep(.04,.2,px)); }
  as *= mix(1., .86+.12*n3, exp(-pow((abs(abs(v)-(w < 12. ? 2.2 : 3.4))-.85)/.4, 2.))); as *= 1.-.22*smoothstep(.55,.95,stain)*step(abs(d+1.3),1.);
  if (j > .05 && abs(v) < 11.) { float P = 0.; float run = step(5.4, j);
    float dash = clamp((.42-wave)*3.75/max(px,.02)+.5, 0., 1.);
    if (w < 12.) P = band(v, .06, px)*dash*run; else if (w < 17.) P = max(band(v, .07, px), band(abs(v)-(w < 14. ? 3.2 : 3.6), .06, px)*dash)*run; else P = max(band(abs(v)-.22, .07, px), max(band(abs(v)-3.6, .06, px)*dash, band(abs(v)-6.9, .08, px)))*run;
    if (w < 14.) P = max(P, band(abs(v)-(w*.5-2.35), .05, px)*run);
    P = max(P, band(j-2.6, 1.35, px)*mix(clamp((.25-abs(fract(v+.25)-.5))/px+.5, 0., 1.), .5, smoothstep(.4,1.1,px))*step(abs(v), w*.5-.35));
    as = mix(as, vec3(.56,.55,.52)*(.75+.3*grain), P*(.62+.36*smoothstep(.25,.6,vn(vW.xz*2.1)*.6+n3*.4)) ); }
  // Gutter and kerb stones
  float gut = band(d+.18, .16, px); as = mix(as, as*.62, gut); float stone = band(d-.13, .13, px); vec3 ks = vec3(.31,.305,.295)*(.85+.3*h21(floor(vec2(u, 0.))+step(0.,v)*9.))*(1.-.5*ruled(u, 1., .006, px));
  city = mix(city, as, road); city = mix(city, ks, stone*step(.02, cv.r+cv.b+cv.a+cv.g));
  // Dust and broken plaster where the shells fell
  float ash = clamp(lt.b*1.5*smoothstep(.25,.8, n1*.5+n3*.5+lt.b*.35), 0., .85); city = mix(city, vec3(.205,.19,.168)*(.6+.8*stain)*gn, ash);
  float soft = smoothstep(.45,.55,cv.b)*(1.-road)*(1.-smoothstep(.45,.55,cv.r)); float hard = 1.-soft; if (cv.r+cv.g+cv.b+cv.a < .4 && d > .3) { hard = 0.; }
  col = mix(col*mix(vec3(1.), vec3(.9,1.05,.8), .6*cv.b), city, max(hard, road)); det.xy = mix(det.xy, vec2(.5), hard*(1.-road)*.75); det.z = mix(det.z, .72, hard*(1.-road)*.6);
  gGlow = lt.a; } }`;
