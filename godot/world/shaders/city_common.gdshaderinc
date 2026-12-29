#include "res://world/shaders/common.gdshaderinc"
// What only the built-up city needs: its light map, holes, and the lighting split into its parts because its walls weigh each part differently.
uniform highp sampler2D tCity : filter_linear, repeat_disable; uniform vec3 uLamp;
vec4 cityAt(vec2 p){ return all(lessThan(abs(p), vec2(1020.))) ? textureLod(tCity, (p+1025.)/2048., 0.) : vec4(0.); }
float sunAt(vec4 c, float y){ return smoothstep(-1.5, 2.5, y - c.r); }
float openAt(vec4 c, float y){ float h = max(0., c.g*1.7 - y), sky = 1./(1. + h*h*.0011 + h*.022); return 1.22*mix(sky, 1., .8)*(1. - .35*smoothstep(.45, .0, sky)); } // what the walls hide of the sky they give back, lit by it and by the sun: shade in a street is bright on a clear day
uniform highp sampler2D tBreak : filter_nearest, repeat_disable;
float bkh(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float bkn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(bkh(i),bkh(i+vec3(1,0,0)),f.x),mix(bkh(i+vec3(0,1,0)),bkh(i+vec3(1,1,0)),f.x),f.y),mix(mix(bkh(i+vec3(0,0,1)),bkh(i+vec3(1,0,1)),f.x),mix(bkh(i+vec3(0,1,1)),bkh(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec3 broken(float slot, vec3 w, int K, float tough){
  int s = int(slot+.5); if (s == 0) return vec3(0.); vec4 v = vec4(w, 1.), q = texelFetch(tBreak, ivec2(3,s), 0); vec3 p = vec3(dot(texelFetch(tBreak, ivec2(0,s), 0), v), dot(texelFetch(tBreak, ivec2(1,s), 0), v), dot(texelFetch(tBreak, ivec2(2,s), 0), v));
  int mode = int(q.y+.5), n = int(q.w+.5); if (mode == 4) return vec3(0., 0., 1.); if (mode == 3) return vec3(0., .82 + .18*bkn(w*3.), 1.);
  vec3 b = K == 3 ? (floor(p/vec3(.26,.085,.26))+.5)*vec3(.26,.085,.26) : p; // brickwork breaks brick by brick
  float n1 = bkn(b*1.4+7.)-.5, n2 = bkn(b*(K == 4 ? 9. : 5.)+3.)-.5, n0 = bkn(b*.42+1.)-.5, soot = 0., smash = 0., hold = tough > 54. ? 0. : 1. - tough*.01; // 55: never goes
  if (q.x < 998. && tough < 54.) { float h = q.x + 3.*(bkn(vec3(p.xz*.33, q.z+4.))-.42) + 1.3*n1 + .5*n2 - tough*.02; if (mode == 1 ? p.y < h || bkn(b*.9+11.)*.8 + bkn(b*3.1)*.2 < q.z : p.y > h) return vec3(1., 0., 1.); soot = mode == 1 ? 0. : .55*smoothstep(3., 0., h-p.y); smash = 1.; }
  for (int i = 0; i < n; i++) { vec4 c = texelFetch(tBreak, ivec2(4+i,s), 0); float r = floor(c.w)*.01, k = fract(c.w), d = length(p-c.xyz), m = min(r, 2.2); if (d < (r + (r-m)*.7*n0 + m*(.5*n1 + .24*n2) + (K == 1 || K == 8 ? .1*m : 0.))*hold) return vec3(1., 0., 1.); vec3 o = p-c.xyz; o.y *= o.y > 0. ? .5 : 1.25; float away = length(o)/r; soot = max(soot, k*(1.-smoothstep(.95, 2.2 + 1.2*n1, away))); if (d < r*2.7) smash = 1.; }
  return vec3(0., tough > .5 ? soot*.45 : soot, smash); }
// Whether this bit of a smashed pane has fallen out: what stays are splinters in the frame 
/* A heap of broken bricks, mortar and plaster: lumps of two sizes with dark gaps between them */
vec2 lump(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9., id = 0.; for (int y=-1;y<2;y++) for (int x=-1;x<2;x++) { vec2 g = vec2(float(x),float(y)), o = vec2(bkh(vec3(i+g,1.)), bkh(vec3(i+g,5.))); vec2 e = abs(g+o-f)*vec2(1.,1.35); float d = max(e.x, e.y) + .35*min(e.x, e.y); if (d < a) { b = a; a = d; id = bkh(vec3(i+g,9.)); } else if (d < b) b = d; } return vec2(b-a, id); }
vec3 rubble(vec3 w, vec3 n, float ao, float away){ vec3 m = abs(n); vec2 p = m.y > .45 ? w.xz : m.x > m.z ? w.zy : w.xy; vec2 l = lump(p*6.5), t = lump(p*17.); float close = 1.-smoothstep(14., 45., away), k = bkn(w*.8), g = bkn(w*2.6); vec3 dust = mix(vec3(.235,.19,.15), vec3(.33,.295,.24), g), c = dust; if (l.y > .55) c = mix(c, l.y > .8 ? vec3(.30,.13,.085) : vec3(.37,.34,.29), .75*smoothstep(.02, .10, l.x)); if (t.y > .5) c = mix(c, t.y > .75 ? vec3(.33,.15,.10) : vec3(.40,.37,.32), .5*smoothstep(.03, .14, t.x)*close); c *= mix(.8, (.22 + .78*smoothstep(.0, .2, l.x))*(.5 + .5*smoothstep(0., .22, t.x))*(.55 + .75*fract(l.y*31.))*(.7 + .5*fract(t.y*23.)), close); c = mix(c, dust*.62, .35 + .4*smoothstep(.45, .7, bkn(w*3.7))); c *= .7 + .6*k; return c*mix(.7, 1., ao); }
bool fell(vec3 w, vec2 u){ return bkn(w*2.1)*.55 + bkn(w*7.)*.3 + bkh(floor(w*23.))*.15 < .66; }
struct Lit { vec3 dd; vec3 ds; vec3 id; vec3 is; };
// The same sums as shade() in common.gdshaderinc. f0: what a surface that is not metal gives back head on; over: what stands across the street, if anything
Lit lit_by(vec3 col, vec3 N, vec3 GN, float rough, float metal, float f00, float sun, vec4 over, vec3 P, vec3 cam, float curve){
  vec3 V = normalize(cam-P), dc = col*(1.-metal), f0 = mix(vec3(f00), col, metal); float r = min(max(rough, .0525)+curve, 1.), nv = clamp(dot(N,V), 0., 1.), nl = clamp(dot(N,sunDir), 0., 1.);
  vec3 L = sunCol*cloudShade(P)*sun, H = normalize(sunDir+V); float nh = clamp(dot(N,H), 0., 1.), vh = clamp(dot(V,H), 0., 1.); Lit o;
  o.dd = nl*L*RPI*dc; o.ds = nl > 0. ? nl*L*fres(f0, vh)*ggx(r*r, nl, nv, nh) : vec3(0.);
  vec3 irr = env(N, 1.)*fill, R = normalize(mix(reflect(-V, N), N, r*r)), rad = mix(env(R, r)*fill, over.rgb, over.a); vec2 ab = dfg(nv, r); vec3 ss = f0*ab.x+ab.y; float Ess = ab.x+ab.y, Ems = 1.-Ess; vec3 Fa = f0+(1.-f0)*.047619, ms = ss*Fa/(1.-Ems*Fa)*Ems, tot = ss+ms;
  o.id = dc*(1.-max(max(tot.r,tot.g),tot.b))*irr; o.is = rad*ss+ms*irr; Surf s = surf(); s.N = N; s.GN = GN; o.dd += flash(uFlash0,s,P,V,dc,f0,r,nv) + flash(uFlash1,s,P,V,dc,f0,r,nv); return o; }
