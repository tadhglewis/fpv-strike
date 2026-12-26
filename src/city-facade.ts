import { BREAK_GLSL } from './city-break';
import * as THREE from 'three';
import { NOISE_GLSL } from './atmosphere';
import { CITY_LIGHT_GLSL } from './city-ground';
import { EYE_GLSL, windU } from './eye';
import type { StyleId } from './maps-city';

// One material draws every wall, window, roof and railing in Kesten. A wall is a single flat quad: windows, frames, the rooms behind them,
// blinds, stone joints and reflections are worked out per pixel, so a tower of four thousand windows costs a few dozen triangles.

/** What one storey-high bay of a wall looks like. Sizes in metres unless they say share. */
interface Style { /** Width of a bay */ bay: number; /** Opening, as shares of the bay: left, right, bottom, top */ win: [number, number, number, number]; /** Glass set back, frame width, panes across, height of a cross bar as a share (0 none) */ a: [number, number, number, number]; /** Glass tint and how much it reflects head on */ g: [number, number, number, number]; /** Room depth, bays per room, kind (0 home, 1 office, 2 shop, 3 lobby, 4 hotel), share with blinds */ m: [number, number, number, number]; /** Wall pattern (see WALL), its panel size, roughness */ w: [number, number, number, number]; /** Frame colour, share of rooms lit at night */ f: [number, number, number, number] }
const WALL = { plain: 0, brick: 1, stone: 2, boards: 3, cassette: 4, concrete: 5, louvre: 6, glass: 7, accent: 8, fascia: 9 };
const DARK = [0.028, 0.03, 0.033] as const, PALE = [0.62, 0.62, 0.6] as const, BRONZE = [0.075, 0.052, 0.036] as const;
export const STYLES: Record<StyleId, Style> = {
  sky: { bay: 1.5, win: [0, 1, 0.27, 1], a: [0.05, 0.035, 1, 0], g: [0.62, 0.78, 0.84, 0.3], m: [7, 5, 1, 0.3], w: [WALL.glass, 1.5, 1.1, 0.12], f: [0.42, 0.45, 0.47, 0.5] },
  smoke: { bay: 1.5, win: [0, 1, 0.24, 1], a: [0.05, 0.035, 1, 0], g: [0.5, 0.42, 0.34, 0.24], m: [7, 4, 1, 0.25], w: [WALL.glass, 1.5, 1, 0.12], f: [...BRONZE, 0.5] },
  clear: { bay: 1.5, win: [0, 1, 0.2, 1], a: [0.1, 0.045, 1, 0], g: [0.84, 0.93, 0.9, 0.13], m: [8, 5, 1, 0.45], w: [WALL.cassette, 1.5, 0.8, 0.45], f: [...PALE, 0.55] },
  fins: { bay: 1.5, win: [0.12, 0.88, 0.17, 1], a: [0.42, 0.03, 1, 0], g: [0.66, 0.76, 0.78, 0.2], m: [7, 4, 1, 0.3], w: [WALL.cassette, 1.5, 4, 0.5], f: [...DARK, 0.5] },
  grid: { bay: 3, win: [0.13, 0.87, 0.16, 0.96], a: [0.45, 0.05, 2, 0], g: [0.7, 0.8, 0.8, 0.16], m: [7, 2, 1, 0.35], w: [WALL.stone, 3, 4, 0.7], f: [...DARK, 0.5] },
  ribbon: { bay: 1.5, win: [0, 1, 0.34, 0.86], a: [0.14, 0.03, 1, 0], g: [0.68, 0.8, 0.82, 0.2], m: [7, 4, 1, 0.4], w: [WALL.stone, 1.5, 0.95, 0.65], f: [...DARK, 0.5] },
  brick: { bay: 3.2, win: [0.24, 0.76, 0.1, 0.84], a: [0.2, 0.055, 2, 0], g: [0.86, 0.92, 0.9, 0.07], m: [5, 1, 0, 0.5], w: [WALL.brick, 0.24, 0.075, 0.88], f: [...DARK, 0.42] },
  render: { bay: 3.1, win: [0.2, 0.8, 0.12, 0.83], a: [0.16, 0.06, 2, 0], g: [0.86, 0.92, 0.9, 0.07], m: [5, 1, 0, 0.5], w: [WALL.plain, 6, 3, 0.9], f: [...DARK, 0.42] },
  timber: { bay: 3.1, win: [0.2, 0.82, 0.06, 0.88], a: [0.16, 0.055, 2, 0], g: [0.86, 0.92, 0.9, 0.07], m: [5, 1, 0, 0.45], w: [WALL.boards, 0.14, 3, 0.8], f: [...DARK, 0.42] },
  panel: { bay: 3, win: [0.17, 0.77, 0.14, 0.86], a: [0.12, 0.05, 2, 0], g: [0.8, 0.9, 0.9, 0.09], m: [5, 1, 0, 0.45], w: [WALL.cassette, 1.5, 1.55, 0.45], f: [...DARK, 0.42] },
  stone: { bay: 3, win: [0.22, 0.78, 0.14, 0.86], a: [0.28, 0.05, 2, 0], g: [0.82, 0.9, 0.9, 0.09], m: [5, 1, 0, 0.4], w: [WALL.stone, 1, 0.5, 0.75], f: [...BRONZE, 0.45] },
  glassy: { bay: 1.7, win: [0, 1, 0, 0.93], a: [0.02, 0.045, 1, 0], g: [0.8, 0.9, 0.88, 0.12], m: [6, 3, 0, 0.55], w: [WALL.plain, 6, 3, 0.7], f: [...DARK, 0.42] },
  older: { bay: 3, win: [0.24, 0.76, 0.31, 0.82], a: [0.12, 0.07, 2, 0], g: [0.88, 0.93, 0.9, 0.06], m: [4.5, 1, 0, 0.6], w: [WALL.accent, 3, 2.8, 0.92], f: [...PALE, 0.42] },
  shop: { bay: 4.4, win: [0.03, 0.97, 0.05, 0.76], a: [0.22, 0.06, 3, 0.8], g: [0.92, 0.95, 0.94, 0.06], m: [7, 2, 2, 0], w: [WALL.fascia, 4.4, 1, 0.5], f: [...DARK, 0.9] },
  lobby: { bay: 3, win: [0, 1, 0.02, 0.93], a: [0.08, 0.05, 1, 0.42], g: [0.9, 0.95, 0.94, 0.08], m: [11, 7, 3, 0], w: [WALL.cassette, 3, 0.6, 0.4], f: [...DARK, 0.95] },
  base: { bay: 3.2, win: [0.26, 0.74, 0.28, 0.82], a: [0.18, 0.055, 2, 0], g: [0.86, 0.92, 0.9, 0.07], m: [5, 1, 0, 0.75], w: [WALL.stone, 1.2, 0.6, 0.8], f: [...DARK, 0.4] },
  plant: { bay: 1.8, win: [0, 0, 0, 0], a: [0, 0, 1, 0], g: [1, 1, 1, 0.05], m: [1, 1, 0, 0], w: [WALL.louvre, 1.8, 0.14, 0.5], f: [...DARK, 0] },
  hotel: { bay: 3.6, win: [0.16, 0.84, 0.17, 0.87], a: [0.36, 0.05, 2, 0], g: [0.76, 0.84, 0.82, 0.12], m: [5.5, 1, 4, 0.7], w: [WALL.stone, 1.2, 0.6, 0.7], f: [...BRONZE, 0.5] },
  school: { bay: 2.4, win: [0.06, 0.94, 0.24, 0.88], a: [0.12, 0.06, 2, 0.72], g: [0.86, 0.93, 0.9, 0.08], m: [7, 3, 1, 0.4], w: [WALL.cassette, 2.4, 0.8, 0.5], f: [...PALE, 0.15] },
};
export const STYLE_IDS = Object.keys(STYLES) as StyleId[];
/** Everything that is not a windowed wall. Coordinates are metres across the face. */
export const FIN = { smooth: 40, concrete: 41, metal: 42, boards: 43, bars: 44, pane: 45, dark: 46, inner: 47, gravel: 48, sedum: 49, decking: 50, helipad: 51, glow: 52, pavers: 53, slats: 54, lattice: 55, water: 56, track: 57, skylight: 58, bays: 59, net: 60, brick: 61, sign: 62, road: 63, tiles: 64, rubble: 65, door: 66, solar: 67 } as const;
/** Flags of a face, beside 1 for a crown: LOOSE has lost its glass, so its windows are holes; PLAIN is the plastered back of a wall */
export const LOOSE = 4, PLAIN = 8, /** Hangs on a bay of the wall, named by aS, and goes with it */ HUNG = 16;
export type Finish = keyof typeof FIN;

/** Shops and offices that do not exist */
export const NAMES = ['LUMEN', 'Marta & Co', 'NORDVIK', 'Kava Bar', 'OPTIKA', 'Fern', 'PEKARNA', 'Blue Door', 'APTEKA', 'Tulip', 'VELO', 'Domus', 'KINO ORBIT', 'Mint', 'SPORTA', 'Olive & Oak', 'HALLA', 'Papir', 'TERRA', 'Noodle 8', 'ARKA', 'Sova Books', 'FLORA', 'Juno', 'MERIDIAN', 'Lana', 'RIVA', 'Studio 19', 'KESTEN BANK', 'Pod Lipou', 'HOTEL RIVA', 'Zebra'];
function signs(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const fonts = ['700 58px Helvetica, Arial, sans-serif', '500 60px Georgia, serif', '300 60px Helvetica, Arial, sans-serif', 'italic 600 60px Georgia, serif'];
  NAMES.forEach((n, i) => { g.font = fonts[(i * 7) % 4]; const x = (i % 4) * 256 + 128, y = Math.floor(i / 4) * 128 + 64, w = g.measureText(n).width; g.save(); g.translate(x, y); g.scale(Math.min(1, 236 / w), 1); g.fillText(n, 0, 3); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.flipY = false; return t;
}

const GLSL = /* glsl */`
${NOISE_GLSL}
${CITY_LIGHT_GLSL}
uniform vec4 uS[${STYLE_IDS.length * 6}]; uniform sampler2D tState, tSign; uniform samplerCube tMirror; uniform float uMirror, uNight, uIn, uLit, uTime; uniform vec4 uMid; uniform vec3 uAccent[6];
struct Skin { vec3 col; float rough; vec3 n; vec3 em; float glass; float metal; float f0; float sun; float ao; };
uniform vec3 uSun; float gSun = 1.;
float cov(float x, float a, float b, float w){ return clamp((min(x+.5*w, b)-max(x-.5*w, a))/w, 0., 1.); }
/** Thin line of half width r every p metres, faded to its average when too fine to see */
float rule(float x, float p, float r, float w){ return mix(clamp((r-abs(fract(x/p+.5)-.5)*p)/w+.5, 0., 1.)*min(1., 2.*r/w), min(1., 2.*r/p), smoothstep(p*.3, p*.8, w)); }
/** What a pane reflects: the city and sky as seen from its middle, bent a little for where this wall stands */
vec3 mirrored(vec3 R, float blur){
  vec3 s = textureCubeUV(envMap, R, blur*.12+.02).rgb*environmentK;
  if (uMirror < .5) return s;
  vec3 q = R + (vW-uMid.xyz)/uMid.w*smoothstep(.9, .1, R.y); return textureLod(tMirror, q, blur).rgb;
}
/** Look into a room: p enters at the glass, d.z goes in. Returns light leaving the first surface met. */
vec3 room(vec2 p, vec3 d, vec2 size, float deep, float kind, float lit, vec3 lamp, float id, float px){
  vec3 t3 = vec3((d.x > 0. ? size.x-p.x : -p.x)/(abs(d.x) < 1e-4 ? 1e-4 : d.x), (d.y > 0. ? size.y-p.y : -p.y)/(abs(d.y) < 1e-4 ? 1e-4 : d.y), deep/max(d.z, 1e-3));
  float t = min(t3.x, min(t3.y, t3.z)); vec3 h = vec3(p, 0.) + d*t; float day = exp(-h.z*.42)*.9 + .05; float r1 = h21(vec2(id, 1.7)), r2 = h21(vec2(id, 5.1));
  vec3 paint = kind > 2.5 && kind < 3.5 ? vec3(.62,.55,.46) : mix(vec3(.62,.60,.56), kind < .5 || kind > 3.5 ? mix(vec3(.55,.42,.32), vec3(.36,.45,.48), r2) : vec3(.5,.53,.55), .55*step(.45, r1)), alb = paint; float glow = 0.;
  if (t == t3.y) { if (d.y > 0.) { alb = vec3(.7); vec2 g = kind > .5 && kind < 2.5 ? abs(fract(vec2(h.x/2.4, h.z/2.6))-.5)*vec2(2.4,2.6) : abs(fract(h.xz/2.8)-.5)*2.8; glow = kind > .5 && kind < 2.5 ? step(g.x, .62)*step(g.y, .09) : smoothstep(.16, .09, length(g)); } else alb = kind < .5 || kind > 3.5 ? vec3(.30,.20,.13) : kind > 2.5 ? vec3(.42,.40,.37)*(1.-.35*rule(h.x,1.2,.01,px+.01)) : vec3(.17,.175,.18); }
  else if (t == t3.z) { if (kind > 1.5 && kind < 2.5) { vec2 c = floor(vec2(h.x/.42, h.y/.5)); vec3 g = vec3(h21(c+id), h21(c+id+7.), h21(c+id+13.)); alb = mix(vec3(.16,.13,.1), g*g*.9+.06, step(h.y, 2.4)*step(.14, fract(h.y/.5))); } else if (kind > 2.5 && kind < 3.5) alb *= .8+.25*step(.05, fract(h.x/.32))*h21(floor(vec2(h.x/.32, h.y/1.3))); else { alb = mix(alb, vec3(.16,.09,.05), step(abs(h.x-size.x*(.25+.5*r1)), .45)*step(h.y, 2.1)); alb = mix(alb, vec3(r1,r2,.4)*.5, step(abs(h.x-size.x*(.7-.4*r2)), .5)*step(abs(h.y-1.7), .33)); } }
  // Furniture: a row of desks, a sofa, goods on tables
  if (kind < 2.5 || kind > 3.5) { float z0 = 1.1+r1*1.3, tz = z0/max(d.z, 1e-3); if (tz < t) { vec3 f = vec3(p, 0.) + d*tz; float hi = kind < .5 || kind > 3.5 ? .78 : kind < 1.5 ? .74 + .38*step(.55, h21(vec2(floor(f.x/.8), id))) : .9+.5*h21(vec2(floor(f.x/.6), id)); float on = step(.35, h21(vec2(floor(f.x/2.1), id+3.))); if (f.y < hi && on > .5) { alb = kind > 1.5 && kind < 2.5 ? vec3(.5*h21(vec2(floor(f.x/.3), id)),.3,.25*r2+.1) : mix(vec3(.07,.075,.085), vec3(.32,.22,.15), step(.5, r2)); day = exp(-z0*.42); glow = 0.; h.y = f.y; } } }
  float fall = .55+.45*clamp(h.y/size.y, 0., 1.); return alb*(uIn*day*vec3(.92,1.,1.08) + lamp*lit*uLit*fall) + glow*lit*lamp*uLit*3.2;
}
/** Colour of a wall at m metres along it and up it */
void wall(int kind, vec2 m, vec2 cell, vec2 size, float rough, vec2 px, vec3 base, float seed, float dist, inout Skin s){
  s.col = base; s.rough = rough; float w = max(px.x, px.y), n = vn(m*.35+seed), f = vn(m*6.+seed); s.col *= .93+.1*n+.05*(f-.5)*(1.-smoothstep(.1,.5,w)); if (dist > 700.) return;
  if (kind == 1) { float row = floor(m.y/size.y); vec2 b = vec2(m.x+mod(row,2.)*size.x*.5, m.y); float id = h21(vec2(floor(b.x/size.x), row)+seed), far = smoothstep(size.y*.35, size.y*1.1, w); s.col *= mix(.72+.52*id, 1., far); float j = max(rule(b.x,size.x,.005,px.x), rule(b.y,size.y,.005,px.y)); s.col = mix(s.col, vec3(.42,.40,.36)*.8, j*.7*(1.-far)); }
  else if (kind == 2) { float row = floor(m.y/size.y); vec2 b = vec2(m.x+mod(row,2.)*size.x*.5, m.y); float id = h21(vec2(floor(b.x/size.x), row)+seed); s.col *= .92+.15*id; s.col *= 1.-.45*max(rule(b.x,size.x,.004,px.x), rule(b.y,size.y,.004,px.y)); s.col *= .95+.1*vn(m*vec2(1.7,5.)+id*9.); }
  else if (kind == 3) { float id = h21(vec2(floor(m.x/size.x), floor(m.y/size.y+h21(vec2(floor(m.x/size.x),3.))))+seed); s.col *= mix(.74+.5*id, 1., smoothstep(size.x*.5,size.x*1.4,px.x)); s.col *= 1.-.6*rule(m.x,size.x,.006,px.x); s.col *= .9+.2*vn(m*vec2(22.,.9)+id*50.); }
  else if (kind == 4) { vec2 id = floor(m/size); float h = h21(id+seed); s.col *= .94+.11*h; s.col *= 1.-.6*max(rule(m.x,size.x,.007,px.x), rule(m.y,size.y,.007,px.y)); s.n.xy += (vec2(h, h21(id+4.))-.5)*.012; s.metal = .15; s.f0 = .06; }
  else if (kind == 5) { s.col *= .86+.22*vn(m*.9)+.08*(vn(m*vec2(9.,1.2))-.5); s.col *= 1.-.3*max(rule(m.x,2.4,.006,px.x), rule(m.y,1.2,.006,px.y)); }
  else if (kind == 6) { float y = fract(m.y/size.y); s.col *= mix(mix(.22, 1., smoothstep(.15,.55,y)), .62, smoothstep(size.y*.35,size.y,px.y)); s.col *= 1.-.55*rule(m.x,size.x,.03,px.x); s.metal = .3; }
  else if (kind == 8) { float col = mod(cell.x+floor(seed*7.), 5.); vec3 acc = uAccent[int(mod(floor(seed*97.), 6.))]; if (col < .5) s.col = acc*(.9+.2*n); s.col *= 1.-.28*max(rule(m.y,size.y,.006,px.y), rule(m.x,size.x,.005,px.x)*.7); }
}
float inside(vec2 e, vec2 lo, vec2 hi, float w){ vec2 k = min(e-lo, hi-e)/w+.5; return clamp(min(k.x, k.y), 0., 1.); }
// Shade thrown on a wall by a bar standing out from it
float shadow(vec2 p, vec2 o, vec2 a, vec2 b){ vec2 s = vec2(abs(o.x) < 1e-4 ? 1e-4 : o.x, abs(o.y) < 1e-4 ? 1e-4 : o.y), t1 = (a-p)/s, t2 = (b-p)/s, n = min(t1,t2), f = max(t1,t2); float tn = max(n.x,n.y), tf = min(f.x,f.y); return step(tn, tf)*step(0., tf)*step(tn, 1.); }
void facade(int st, vec2 uv, vec2 B, vec2 px, vec3 N, vec3 T, vec3 D, float dist, inout Skin s){
  int k = st*6; vec4 W = uS[k], A = uS[k+1], G = uS[k+2], M = uS[k+3], P = uS[k+4], Fr = uS[k+5]; vec2 c = floor(uv), p = (uv-c)*B, m = uv*B; float seed = vF.y/255., crown = step(.5, mod(vF.z, 2.)); int kind = int(P.x+.5);
  // Damage: which bays are blown out, which only lost their glass, and how far the fire licked up
  float gone = 0., shat = 0., soot = 0., raw = 0.; bool loose = mod(floor(vF.z/4.), 2.) > .5, plain = mod(floor(vF.z/8.), 2.) > .5;
  if (dist < 900. && crown < .5) { ivec2 o = ivec2(vS+.5); vec2 e = vec2(vn(uv*vec2(4.,6.)+seed*40.), vn(uv*vec2(5.,4.)+31.))-.5 + (vec2(vn(uv*23.), vn(uv*21.+9.))-.5)*.3, z = vec2(.62,.5);
    gone = step(.8, texelFetch(tState, o+ivec2(floor(uv+e*z)), 0).r); raw = step(.8, texelFetch(tState, o+ivec2(floor(uv+e*z*1.45)), 0).r); float st0 = texelFetch(tState, o+ivec2(c), 0).r; shat = step(.3, st0);
    vec2 g = uv-.5, gi = floor(g), gf = g-gi; ivec2 q = o+ivec2(gi); soot = mix(mix(texelFetch(tState,q,0).g, texelFetch(tState,q+ivec2(1,0),0).g, gf.x), mix(texelFetch(tState,q+ivec2(0,1),0).g, texelFetch(tState,q+ivec2(1,1),0).g, gf.x), gf.y); soot = clamp(soot*1.5*(.55+.8*vn(m*vec2(1.6,.5))+.3*(vn(m*5.)-.5)), 0., 1.);
    if (gone > .5) { if (dist < 420. || loose) discard; s.col = vec3(.012); s.rough = 1.; return; } }
  wall(plain ? 0 : kind, m, c, P.yz, P.w, px, vC.rgb, seed, dist, s); if (plain) kind = 0;
  if (kind == 7) { s.col = G.rgb*.05; s.glass = 1.; vec2 id = floor(m/vec2(B.x, B.y)); vec3 n = normalize(N + T*(h21(id+seed*31.)-.5)*.02 + vec3(0.,1.,0.)*(h21(id+9.)-.5)*.02); vec3 R = reflect(D, n); float F = G.w*.9 + (1.-G.w)*pow(1.-max(0.,dot(-D,n)), 5.); s.em = mirrored(R, 1.5)*F*mix(vec3(1.), G.rgb, .5); }
  if (kind == 9) { // Shop front: each shop has its own colour and name over the glass
    float shop = floor((c.x+floor(seed*3.))/2.), h = h21(vec2(shop, seed*91.)), h2 = h21(vec2(shop+5., seed*17.)); vec3 board = h < .3 ? vec3(.03,.032,.035) : h < .45 ? vec3(.55,.53,.49) : mix(vec3(.05,.13,.12), h2 < .33 ? vec3(.28,.05,.04) : h2 < .66 ? vec3(.04,.09,.2) : vec3(.33,.22,.06), .85); s.col = board*(.95+.1*vn(m*3.)); s.rough = .45;
    float top = B.y*.95, bot = B.y*.785; if (p.y < bot && p.y > B.y*.76) s.col *= .35; vec2 q = vec2((mod(c.x+floor(seed*3.), 2.)+p.x/B.x)*B.x - B.x + (B.y*.165)*.5*4.*.5, (top-p.y)/(top-bot)); float len = (top-bot)*4.*.9; vec2 g = vec2((q.x)/len+.02, q.y); if (g.x > 0. && g.x < 1. && g.y > 0. && g.y < 1.) { float id = floor(h21(vec2(shop*3.1, seed*57.))*31.99); vec2 tuv = (vec2(mod(id,4.), floor(id/4.))+vec2(g.x, .02+g.y*.96)*vec2(1.,1.))*vec2(.25,.125); float ink = textureGrad(tSign, tuv, vec2(px.x/len*.25,0.), vec2(0.,px.y/(top-bot)*.125)).r; vec3 letter = dot(board, vec3(.33)) > .35 ? vec3(.04) : vec3(.86,.84,.78); s.col = mix(s.col, letter, ink); s.em += ink*step(.35, h2)*letter*uLit*mix(.25, 1.6, uNight); } }
  // The opening
  bool curtain = W.x < .01 || kind == 9 || kind == 7; float own = floor(seed*255.+.5), alt = mod(own, 4.); if (!curtain) W.xy += vec2(-1.,1.)*(mod(own, 5.)-2.)*.016; vec2 lo = W.xz*B, hi = W.yw*B, sz = hi-lo; vec3 L = vec3(dot(uSun,T), uSun.y, max(dot(uSun,N), .04)); float relief = 1.-smoothstep(.03, .09, max(px.x, px.y));
  if (relief > 0. && !curtain && !plain && W.y > .01) { // A sill under each window, and a course at every floor: they stand out, catch the sun and throw shade; rain runs down below the sill's ends
    vec2 a = vec2(lo.x-.07, lo.y-.065), b = vec2(hi.x+.07, lo.y); float onSill = inside(p, a, b, max(px.x,px.y)), e = .075; vec2 o = L.xy/L.z*e; float sh = shadow(p, o, a, b); bool course = kind == 2 || kind == 8 || kind == 0 || kind == 5; float onC = 0.; if (course) { onC = cov(p.y, 0., .11, px.y); sh = max(sh, max(shadow(p, o*.7, vec2(-9., B.y), vec2(9., B.y+.11)), shadow(p, o*.7, vec2(-9.,0.), vec2(9.,.11)))); }
    float run = max(0., 1.-abs(p.x-lo.x)*7.)+max(0., 1.-abs(p.x-hi.x)*7.); s.col *= 1.-.16*relief*run*step(p.y, lo.y)*vn(vec2(m.x*23., m.y*1.1)); float top = max(onSill, onC); s.sun = 1.-relief*sh*(1.-top); s.ao = 1.-.22*relief*(1.-top)*smoothstep(.16, 0., lo.y-.065-p.y)*step(p.y, lo.y)*step(a.x, p.x)*step(p.x, b.x); s.col = mix(s.col, mix(s.col, vec3(.5,.49,.46), .45), onSill*relief); }
  vec2 full = vec2(1.)-smoothstep(vec2(.35), vec2(.8), px/B);
  float win = mix(sz.x/B.x, cov(p.x, lo.x, hi.x, px.x), full.x)*mix(sz.y/B.y, cov(p.y, lo.y, hi.y, px.y), full.y); if (win < .004) { s.col = mix(s.col, vec3(.013,.012,.011), soot*.94); s.col = mix(s.col, vec3(.25,.235,.215)*(.5+.7*vn(m*7.)), raw*.85); s.glass *= 1.-max(raw, soot); s.em *= 1.-max(raw, soot); return; }
  if (loose) { // A wall that came down: broken off in places, frames round open holes, and dust on everything
    float rag = vn(m*.75+seed*7.)*.62+vn(m*2.6+seed)*.38; if (rag < .37) discard;
    vec2 e = min(p-lo, hi-p); float nx = max(1., A.z), fr = max(A.y*1.5, px.x*.6), u = (p.x-lo.x)/sz.x*nx; bool bar = min(e.x, e.y) < fr || (nx > 1.5 && abs(u-floor(u+.5))*sz.x/nx < fr*.6 && h21(c+vS) < .6);
    if (max(px.x/sz.x, px.y/sz.y) > .4) s.col *= 1.-.8*win; else if (win > .5) { if (!bar) discard; s.col = Fr.rgb; }
    s.col = mix(s.col*.7, vec3(.19,.177,.155), .45+.45*vn(m*1.3+seed)); s.col *= .72+.28*smoothstep(.37, .46, rag); s.col = mix(s.col, vec3(.02), soot*.8); s.em = vec3(0.); s.glass = 0.; s.rough = .95; return; }
  Skin g = s; g.em = vec3(0.); g.metal = 0.; vec3 d = vec3(dot(D,T), D.y, max(.02, -dot(D,N))); float near = 1.-smoothstep(170., 480., dist), dep = A.x*near; vec2 q = p + d.xy/d.z*dep;
  vec2 far2 = vec2(d.x > 0. ? hi.x-p.x : p.x-lo.x, d.y > 0. ? hi.y-p.y : p.y-lo.y)/max(abs(d.xy), vec2(1e-4))*d.z; float zz = max(0., min(dep, min(far2.x, far2.y))); vec2 hp = p + d.xy/d.z*zz; g.sun = mix(.55+.45*step(A.x,.01), inside(hp + L.xy/L.z*zz, lo, hi, max(px.x,px.y)+zz*.04), near); vec2 edge2 = min(hp-lo, hi-hp); g.ao = 1.-.55*near*smoothstep(0., .5, A.x)*exp(-min(edge2.x, edge2.y)*4.);
  bool side = q.x < lo.x || q.x > hi.x || q.y < lo.y || q.y > hi.y; float nx = max(1., A.z); vec2 u = (clamp(q, lo, hi)-lo)/sz; float pane = min(nx-1., floor(u.x*nx)); vec2 id = c*vec2(7.,3.)+vec2(pane, A.w > 0. && u.y > A.w ? 1. : 0.)+vS; vec2 l = vec2(fract(u.x*nx), u.y)*2.-1.;
  float h1 = h21(id*.17+.3), h2 = h21(id*.13+7.7), fine = 1.-smoothstep(.12, .5, px.x/(sz.x/nx));
  // Float glass is never flat: every pane leans a little and bellies, which breaks reflections into slices
  float ajar = step(.985, h1)*step(P.x, 7.5)*step(6.5, P.x); vec2 bend = (vec2(h1,h2)-.5)*mix(.008,.02,near) + l*vec2(h2-.4,h1-.4)*.016*fine + (vec2(vn(q*.9+id), vn(q*.8+id+5.))-.5)*.014*fine; bend.y -= ajar*.14;
  vec3 n = normalize(N + T*bend.x + vec3(0.,bend.y,0.)), R = reflect(D, n); if (R.y < 0. && uMirror < .5) R.y *= .2; float cs = max(0., dot(-D, n)), F = G.w + (1.-G.w)*pow(1.-cs, 5.);
  float rid = floor((c.x+floor(seed*5.))/M.y), rh = h21(vec2(rid+seed*13., c.y)+vS*.01), big = max(1., exp2(ceil(log2(max(px.x/B.x, px.y/B.y)*1.6+.001)))); if (big > 1.) rh = h21(floor(vec2((c.x+floor(seed*5.))/M.y, c.y)/big)+seed*13.);
  float lit = M.z > 1.5 && M.z < 3.5 ? step(rh, mix(.9, .82, uNight)) : step(rh, mix(M.z > .5 ? .22 : .05, Fr.w, uNight)); if (M.z > 1.5 && M.z < 3.5) rh = h21(vec2(rid, seed)); vec3 lamp = M.z < .5 || M.z > 3.5 ? mix(vec3(1.,.62,.32), vec3(1.,.86,.68), h21(vec2(rid,c.y)+3.)) : M.z > 2.5 ? vec3(1.,.80,.56) : mix(vec3(1.,.93,.82), vec3(.86,.95,1.), h21(vec2(floor(rid*.3),c.y)));
  vec3 in3; if (dist < 280.) in3 = room(vec2((mod(c.x+floor(seed*5.), M.y))*B.x+q.x, q.y), d, vec2(M.y*B.x, B.y*.97), M.x, M.z, lit*(1.-shat*.9), lamp, rh*61.+c.y, px.x); else in3 = vec3(.35)*(uIn*.45 + lamp*lit*uLit*.75);
  if (crown > .5) in3 = mirrored(D, 1.)*.75; else if (shat < .5) { // Blinds and curtains
    float bh = h21(id*.31+2.), bl = step(bh, M.w)*(.12+.8*h21(id*.7+4.)); vec3 cloth = mix(vec3(.62,.60,.55), vec3(h1,h2,.5)*.45+.2, M.z < .5 ? .45 : .08), li = cloth*(uIn*2.3 + lamp*lit*uLit*.55);
    #if NUM_DIR_LIGHTS > 0
    li += cloth*directionalLights[0].color*(.318*.5*gSun*max(0., dot(uSun,N))*g.sun);
    #endif
   
    if (M.z < .5) { float drawn = step(bh, M.w)*(.1+.42*h2*h1*1.6), e = min(u.x, 1.-u.x); in3 = mix(in3, li*(.8+.3*sin(q.x*46.)*fine), clamp((drawn-e)*sz.x/px.x+.5, 0., 1.)*step(.02,drawn)); } else if (M.z < 1.5 || M.z > 3.5) in3 = mix(in3, li*(.86+.14*sin(q.y*110.)*(1.-smoothstep(.01,.04,px.y))), clamp((u.y-1.+bl)*sz.y/px.y+.5, 0., 1.)); }
  g.col = vec3(0.); g.rough = .07; g.glass = 1.; g.f0 = G.w; g.n = vec3(bend, 0.);
  g.em = mix(in3*G.rgb*(1.-F) + mirrored(R, .4+2.*(1.-fine))*F, in3*.55, shat); if (shat > .5) { g.glass = 0.; g.f0 = .02; g.rough = 1.; float jag = vn(q*9.+id*3.)*.5+vn(q*23.)*.3; float e = min(min(q.x-lo.x, hi.x-q.x), min(q.y-lo.y, hi.y-q.y)); if (jag*.55 > e+.06) { g.em = mirrored(R, 1.)*(.25+F)*.8+in3*.4; g.glass = 1.; } }
  if (M.z > 1.5 && M.z < 2.5 && shat < .5) { float door = step(abs(mod(c.x+floor(seed*3.), 2.)-1.), .1)*step(.5, pane)*step(pane, 1.5); if (door > .5 && u.y < A.w) { float bar = max(cov(abs(l.x), .9, 1., 2.*px.x*nx/sz.x), step(abs(u.y-.42), .012)*step(abs(l.x), .7)); g.em *= 1.-bar; g.col = mix(g.col, Fr.rgb, bar); } }
  // Some panes are closed panels: a ventilation flap beside the glass, or a spandrel under it
  if (!curtain && kind != 1 && kind != 8 && M.z < 1.5 && ((alt > 2.5 && nx > 1.5 && pane < .5) || (alt > .5 && alt < 1.5 && u.y < .3))) { g.col = mix(Fr.rgb, vC.rgb, .25)*(.9+.12*h1); g.col *= 1.-.35*rule(q.x, .12, .012, px.x)*step(2.5, alt); g.em = vec3(0.); g.glass = 0.; g.metal = .3; g.rough = .5; g.n = vec3(0.); }
  // Frames, glazing bars and the sides of the opening
  float ex = min(q.x-lo.x, hi.x-q.x), ey = min(q.y-lo.y, hi.y-q.y), bars = max(clamp((A.y-ex)/px.x+.5, 0., 1.)*min(1.,2.*A.y/px.x), clamp((A.y-ey)/px.y+.5, 0., 1.)*min(1.,2.*A.y/px.y)); if (nx > 1.5) bars = max(bars, rule(u.x*sz.x, sz.x/nx, A.y*.55, px.x)*step(A.y, ex)); if (A.w > 0.) bars = max(bars, clamp((A.y*.6-abs(q.y-lo.y-A.w*sz.y))/px.y+.5, 0., 1.)); bars = mix(min(.5, 2.*A.y/sz.x+2.*A.y/sz.y), bars, min(full.x, full.y));
  g.col = mix(g.col, Fr.rgb, bars); g.em *= 1.-bars; g.glass *= 1.-bars; g.rough = mix(g.rough, .4, bars);
  if (side && A.x > .01) { bool flat2 = far2.y < far2.x; g.n = flat2 ? vec3(0., d.y > 0. ? -9. : 9., 0.) : vec3(d.x > 0. ? -9. : 9., 0., 0.); g.ao = 1.-.5*zz/A.x; g.metal = 0.; g.col = (kind == 7 || kind == 9 ? Fr.rgb : s.col)*.96; g.em = vec3(0.); g.glass = 0.; g.rough = .8; }
  s.col = mix(s.col, vec3(.013,.012,.011), soot*.94); s.col = mix(s.col, vec3(.25,.235,.215)*(.5+.7*vn(m*7.)), raw*.85); s.glass *= 1.-max(raw, soot); s.em *= 1.-max(raw, soot); g.em *= 1.-soot*.9; g.col = mix(g.col, vec3(.01), soot);
  s.col = mix(s.col, g.col, win); s.em = mix(s.em, g.em, win); s.glass = mix(s.glass, g.glass, win); s.rough = mix(s.rough, g.rough, win); s.f0 = mix(s.f0, g.f0, win); s.n = mix(s.n, g.n, win); s.metal *= 1.-win; s.metal += g.metal*win; s.sun = mix(s.sun, g.sun, win); s.ao = mix(s.ao, g.ao, win);
}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
void screen(float a){ if (a < .999 && a <= ign(gl_FragCoord.xy)*.998+.001) discard; }
void finish(int f, vec2 m, vec2 px, vec3 N, vec3 T, vec3 D, float dist, inout Skin s){
  float w = max(px.x, px.y), n = vn(m*.45), k = vn(m*5.); s.col = vC.rgb; s.rough = .75; vec3 R = reflect(D, N);
  if (f == ${FIN.smooth}) s.col *= .95+.08*n;
  else if (f == ${FIN.concrete}) wall(5, m, vec2(0.), vec2(1.), .9, px, vC.rgb, 0., dist, s);
  else if (f == ${FIN.brick}) wall(1, m, vec2(0.), vec2(.24,.075), .9, px, vC.rgb, .3, dist, s);
  else if (f == ${FIN.metal}) { s.metal = .55; s.rough = .42; s.col *= .93+.1*n; }
  else if (f == ${FIN.boards}) wall(3, m, vec2(0.), vec2(.14,3.), .8, px, vC.rgb, .2, dist, s);
  else if (f == ${FIN.bars}) { screen(max(rule(m.x, .11, .009, px.x), max(clamp((.03-abs(m.y-floor(m.y+.5)))/px.y+.5,0.,1.), 0.))*.94+.06); s.metal = .3; s.rough = .5; }
  else if (f == ${FIN.pane}) { float F = .07+.93*pow(1.-max(0.,dot(-D,N)),5.); float edge = max(rule(m.x, 1.55, .02, px.x), clamp((.035-abs(m.y-1.02))/px.y+.5, 0., 1.)); screen(max(.42+F*.5, edge)); s.em = mirrored(R, 1.)*F*(1.-edge); s.col = mix(vC.rgb*.35, vec3(.2), edge); s.glass = 1.-edge; s.rough = .15; }
  else if (f == ${FIN.dark}) { s.col *= .9+.2*n; s.rough = .6; }
  else if (f == ${FIN.inner}) { float ash = vF.y/255., sm = clamp(ash*(1.1+.9*vn(m*.8)), 0., 1.); s.col *= .8+.3*n; s.col = mix(s.col, vec3(.014,.013,.012), sm); s.col *= 1.-.3*smoothstep(.6,.9,vn(m*2.3)); s.em = s.col*uIn*.6; s.rough = .95; }
  else if (f == ${FIN.gravel}) { s.col *= .72+.36*n+.35*(vn(m*19.)-.5)*(1.-smoothstep(.03,.2,w)); s.col *= 1.-.10*rule(m.x, 6., .05, px.x); s.rough = 1.; }
  else if (f == ${FIN.sedum}) { float a = vn(m*.6), b = vn(m*3.1); s.col = mix(mix(vec3(.055,.085,.024), vec3(.13,.115,.04), a), vec3(.14,.05,.035), smoothstep(.62,.8,b)*.7)*(.65+.7*vn(m*14.)); s.rough = 1.; }
  else if (f == ${FIN.decking}) { wall(3, m, vec2(0.), vec2(.14,2.6), .8, px, vC.rgb, .4, dist, s); }
  else if (f == ${FIN.helipad}) { float r = length(m); s.col = vec3(.085,.09,.092)*(.9+.2*n); float ln = clamp((.22-abs(r-7.6))/w+.5,0.,1.); vec2 a = abs(m); float H = max(clamp((.38-abs(a.x-1.55))/w+.5,0.,1.)*step(a.y,2.6), clamp((.36-a.y)/w+.5,0.,1.)*step(a.x,1.6)); s.col = mix(s.col, vec3(.62), max(ln,H)*.9); if (r > 8.8 && r < 9.1) s.col = vec3(.5,.33,.03); }
  else if (f == ${FIN.glow}) { s.em = vC.rgb*uLit*mix(.6, 5., uNight); s.col *= .7; }
  else if (f == ${FIN.pavers}) { vec2 id = floor(m/.6); s.col *= .88+.2*h21(id); s.col *= 1.-.35*max(rule(m.x,.6,.005,px.x), rule(m.y,.6,.005,px.y)); }
  else if (f == ${FIN.tiles}) { float row = floor(m.y/.34), far = smoothstep(.12, .5, px.y); vec2 id = vec2(floor((m.x+mod(row,2.)*.13)/.26), row); s.col *= (.82+.36*mix(h21(id*.37), .5, far))*(1.-.42*(1.-far)*smoothstep(.72, 1., fract(m.y/.34)))*(.86+.28*vn(m*.35)); s.rough = .82; }
  else if (f == ${FIN.slats}) { screen(1.-rule(m.x+.09, .18, .05, px.x)); s.col *= .95; s.metal = .2; }
  else if (f == ${FIN.lattice}) { float S = vF.y/64.; vec2 q = vec2(m.x, mod(m.y, S*2.)); float a = max(clamp((.09-min(m.x, S-m.x))/w+.5,0.,1.), max(clamp((.055-abs(q.y-m.x))/w+.5,0.,1.), max(clamp((.055-abs(q.y-(2.*S-m.x)))/w+.5,0.,1.), clamp((.05-abs(mod(m.y+S*.5,S)-S*.5))/w+.5,0.,1.)))); screen(mix(a, .32, smoothstep(.1,.5,w))); s.rough = .5; }
  else if (f == ${FIN.water}) { vec2 q = vW.xz; float t = uTime*.35, far = 1./(1.+dist*.02); vec3 r = normalize(N + vec3(vn(q*.7+t)-.5+(vn(q*2.3-t)-.5)*.5, 0., vn(q*.6-t+7.)-.5+(vn(q*2.6+t)-.5)*.5)*.13*(.35+far)); vec3 q2 = reflect(D, r); q2.y = abs(q2.y); float F = .03+.97*pow(1.-max(0.,dot(-D,r)),5.); s.col = vec3(.022,.032,.024); s.em = mirrored(q2, 1.5+1.5*(1.-far))*F; s.glass = 1.; s.rough = .1; s.n = vec3(0.); }
  else if (f == ${FIN.track}) { float sl = step(fract(m.y/.62), .42)*step(abs(m.x), 1.3); s.col = mix(vec3(.17,.155,.14)*(.6+.8*vn(m*17.)), vec3(.27,.26,.24), sl*.8); float rail = clamp((.045-abs(abs(m.x)-.76))/px.x+.5,0.,1.); s.col = mix(s.col, vec3(.32,.31,.3), rail); s.metal = rail*.7; s.rough = mix(1.,.3,rail); }
  else if (f == ${FIN.skylight}) { float b = max(rule(m.x,1.6,.035,px.x), rule(m.y,2.4,.05,px.y)), F = .08+.92*pow(1.-max(0.,dot(-D,N)),5.); s.em = mix(mirrored(R,.8)*F + mirrored(vec3(D.x, abs(D.y)*sign(D.y), D.z), 2.)*.55*vec3(.85,.95,.93), vec3(0.), b); s.col = mix(vec3(.02), vec3(.07), b); s.glass = 1.-b; s.rough = .1; }
  else if (f == ${FIN.bays}) { s.col *= .82+.25*n; float a = abs(m.y), bay = rule(m.x, 2.7, .05, px.x)*max(step(3.4, a)*step(a, 11.), step(17.6, a)); s.col = mix(s.col, vec3(.6), bay*.75); s.col *= 1.-.25*smoothstep(.6,.9,k); }
  else if (f == ${FIN.road}) { float hw = vF.y/10., a = abs(m.x); s.col = vec3(.062,.061,.06)*(.8+.35*n+.3*(k-.5)); float dash = clamp((1.5-abs(fract(m.y/7.5)-.5)*7.5)/px.y+.5,0.,1.); float ln = hw > 8. ? max(clamp((.07-abs(a-.22))/px.x+.5,0.,1.), clamp((.06-abs(a-3.6))/px.x+.5,0.,1.)*dash) : max(clamp((.07-a)/px.x+.5,0.,1.), clamp((.06-abs(a-3.2))/px.x+.5,0.,1.)*dash); s.col = mix(s.col, vec3(.5), ln*.8); s.rough = .85; }
  else if (f == ${FIN.net}) { screen(mix(max(rule(m.x,.12,.02,px.x), rule(m.y,.12,.02,px.y)), .5, .45)); s.rough = 1.; }
  else if (f == ${FIN.rubble}) { s.col = mix(rubble(vW, N, 1., dist), vC.rgb*.7, .12); s.rough = 1.; } // the same heap the houses leave (city-break.ts)
  else if (f == ${FIN.door}) { // Glazed double doors with a light over them, a kick plate and long handles
    vec2 S = vB; vec2 p = vec2(mod(m.x, S.x), m.y); float leaf = S.x*.5, x = abs(p.x-leaf), top = S.y-.5; float b = max(max(1.-inside(p, vec2(.07), S-.07, w), clamp((.045-x)/w+.5,0.,1.)*step(p.y, top)), clamp((.05-abs(p.y-top))/w+.5,0.,1.)); b = max(b, clamp((.24-p.y)/w+.5,0.,1.)); float hd = clamp((.018-abs(x-.13))/w+.5,0.,1.)*step(.75,p.y)*step(p.y,1.45); float F = .07+.93*pow(1.-max(0.,dot(-D,N)),5.);
    vec3 d = vec3(dot(D,T), D.y, max(.05,-dot(D,N))); vec3 in3 = room(p, d, vec2(S.x, S.y), 6., 1., .5, vec3(1.,.93,.82), vF.y, w); s.em = (in3*(1.-F)*.6 + mirrored(R, 1.)*F)*(1.-max(b,hd)); s.col = mix(vC.rgb*b, vec3(.55), hd); s.glass = 1.-max(b,hd); s.rough = mix(.08,.45,b); s.metal = hd*.8; }
  else if (f == ${FIN.solar}) { float ln = max(rule(m.x, 1.05, .018, px.x), rule(m.y, 1.7, .018, px.y)), c = max(rule(m.x, .175, .004, px.x), rule(m.y, .17, .004, px.y)); float F = .05+.95*pow(1.-max(0.,dot(-D,N)),5.); s.col = mix(vec3(.012,.018,.035)+.03*c, vec3(.4), ln); s.em = mirrored(R, 1.5)*F*.7*(1.-ln); s.rough = .25; }
  else if (f == ${FIN.sign}) { float id = vF.y; vec2 uv = vec2(m.x, 1.-m.y); vec2 tuv = (vec2(mod(id,4.), floor(id/4.))+clamp(uv,.02,.98))*vec2(.25,.125); float ink = texture2D(tSign, tuv).r; screen(step(.35, ink)); s.col = vC.rgb; s.em = vC.rgb*uLit*mix(.35, 2.6, uNight); }
}`;

export interface CityUniforms { [k: string]: THREE.IUniform }
/** Values the shader shares with the rest of the city. Textures start blank so the same material can draw a skyline on its own. */
export function cityUniforms(): CityUniforms {
  const blank = () => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; };
  const cube = new THREE.CubeTexture(); 
  return { uS: { value: STYLE_IDS.flatMap((id) => { const s = STYLES[id]; return [s.win, s.a, s.g, s.m, s.w, s.f].map((v) => new THREE.Vector4(...v)); }) }, tState: { value: blank() }, tSign: { value: signs() }, tCity: { value: blank() }, tMirror: { value: cube }, uMirror: { value: 0 }, uNight: { value: 0 }, uIn: { value: 0.05 }, uLit: { value: 0.2 }, uTime: windU.uTime, uSun: { value: new THREE.Vector3(0, 1, 0) }, uMid: { value: new THREE.Vector4(0, 60, -215, 420) }, uLamp: { value: new THREE.Color(0, 0, 0) },
    uAccent: { value: [0xc8552f, 0xb23a2e, 0xd9a02c, 0x4f8f86, 0x3f6f9f, 0x7f9a4a].map((h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); }) } };
}
export function facadeMaterial(U: CityUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uEye: windU.uEye });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aF; attribute vec2 aB, aS; attribute vec4 aC; varying vec3 vW, vWN; varying vec2 vU; flat varying vec4 vF; flat varying vec2 vB, vS; flat varying vec4 vC;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix*vec4(position,1.)).xyz; vWN = mat3(modelMatrix)*normal; vU = aB.y > 0. ? uv : uv; vF = aF; vB = aB*.01; vS = aS; vC = vec4(aC.rgb*aC.rgb*(aC.rgb*.305+.695), aC.a);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${EYE_GLSL}\nvarying vec3 vW, vWN; varying vec2 vU; flat varying vec4 vF; flat varying vec2 vB, vS; flat varying vec4 vC;`)
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n#ifdef ENVMAP_TYPE_CUBE_UV\n#define environmentK envMapIntensity\n#else\n#define environmentK 1.\n#define textureCubeUV(a,b,c) vec4(fogColor,1.)\n#endif\n${BREAK_GLSL}\n${GLSL}`)
      .replace('#include <map_fragment>', `
        vec3 cN = normalize(vWN), cT = abs(cN.y) > .9 ? vec3(1.,0.,0.) : normalize(vec3(cN.z,0.,-cN.x)), cD = vW-cameraPosition; float cDist = length(vW-eyeAt()); cD = normalize(cD);
        vec2 cPx = max(fwidth(vU), vec2(1e-5)); Skin sk = Skin(vec3(.5), .8, vec3(0.), vec3(0.), 0., 0., .04, 1., 1.); int cSt = int(vF.x+.5);
        vec4 cL = cityAt(vW.xz + cN.xz*3.); float cOpen = openAt(cL, vW.y), cSun = sunAt(cL, vW.y); gSun = cSun;
        if (mod(floor(vF.z/16.), 2.) > .5 && texelFetch(tState, ivec2(vS+.5), 0).r > .8) discard;
        if (cSt < 40) facade(cSt, vU, vB, max(cPx*vB, vec2(1e-4)), cN, cT, cD, cDist, sk); else { finish(cSt, vU, cPx, cN, cT, cD, cDist, sk); if (mod(floor(vF.z/4.), 2.) > .5) { sk.col = mix(sk.col*.7, vec3(.19,.177,.155), .5+.42*vn(vU*1.1+vF.y))*(.82+.3*vn(vU*4.3)); sk.metal = 0.; sk.rough = .95; } }
        diffuseColor.rgb = sk.col; float dirt = mod(floor(vF.z/2.), 2.); totalEmissiveRadiance += sk.em*mix(1., .35+.65*cOpen, sk.glass*.5) + sk.col*uLamp*cL.a*smoothstep(9., 1., vW.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sk.rough, .05, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sk.metal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix*vec4(normalize(cN + cT*sk.n.x + vec3(0.,sk.n.y,0.)), 0.)).xyz);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = mix(material.specularColor, vec3(sk.f0), step(.5, sk.glass));')
      .replace('#include <aomap_fragment>', `{ float far = smoothstep(uShadowFar*.62, uShadowFar*.85, cDist), bk = mix(1., cSun, far)*sk.sun; cOpen *= sk.ao; reflectedLight.directDiffuse *= bk; reflectedLight.directSpecular *= bk; reflectedLight.indirectDiffuse *= cOpen; reflectedLight.indirectSpecular *= cOpen*(1.-sk.glass);
        #if NUM_DIR_LIGHTS > 0
        { vec3 upw = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); reflectedLight.indirectDiffuse += directionalLights[0].color*max(0., uSun.y)*vec3(.115,.102,.080)*(.5-.5*cN.y)*BRDF_Lambert(diffuseColor.rgb)*cOpen*(1.-sk.glass); } // the sunlit street lights the walls from below
        #endif
      }`)
      .replace('uniform vec4 uS[', 'uniform float uShadowFar; uniform vec4 uS[');
    s.uniforms.uShadowFar = U.uShadowFar ?? { value: 105 };
  };
  m.customProgramCacheKey = () => 'city'; return m;
}
/** Shade other things (cars, lamp posts) by the city's light map where the sun's own shadows do not reach. */
export function cityShade(m: THREE.MeshStandardMaterial, U: CityUniforms, key: string, more = ''): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tCity: U.tCity, uLamp: U.uLamp, uLit: U.uLit, uNight: U.uNight });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\n{ vec4 q = vec4(transformed,1.);\n#ifdef USE_INSTANCING\nq = instanceMatrix*q;\n#endif\nvW = (modelMatrix*q).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uLit, uNight; ${CITY_LIGHT_GLSL}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${more}`)
      .replace('#include <aomap_fragment>', '{ vec4 c = cityAt(vW.xz); float o = openAt(c, vW.y), far = smoothstep(65., 90., length(vW-cameraPosition)), b = mix(1., sunAt(c, vW.y), far); reflectedLight.directDiffuse *= b; reflectedLight.directSpecular *= b; reflectedLight.indirectDiffuse *= o; reflectedLight.indirectSpecular *= o; reflectedLight.indirectDiffuse += diffuseColor.rgb*uLamp*c.a*smoothstep(7.,0.,vW.y); }');
  };
  m.customProgramCacheKey = () => 'cityprop' + key; return m;
}
