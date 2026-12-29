// What the shadow maps see of the modelled houses, without what is blown away. The fine map is told from the wide one by how little it covers.
uniform float near = 1.; uniform float far = 420.;
vec3 enc(vec3 x){ highp vec3 y = pow((x+.055)/1.055, vec3(2.4)), a = sqrt(y/.75); for (int k=0;k<5;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return a; }
uniform sampler2DArray tSurf : filter_linear_mipmap_anisotropic, repeat_enable; varying vec3 vW; varying vec3 vWN; varying vec3 vO; varying vec2 vU; varying vec4 vT; varying float vDirt; varying flat float vK; varying flat float vSlot; varying flat float vTough;
float hh(vec2 p){ p = fract(p*vec2(123.34,345.45)); p += dot(p,p+34.345); return fract(p.x*p.y); } float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
bool gone(int K, vec2 u, vec2 p, float dirt, float away){ if (K == 10) return texture(tSurf, vec3(u, 10.)).g < .25 - .12*clamp(away/40., 0., 1.); if (K == 14) return hn(p*2.3)*.45 + hn(p*7.)*.3 + hh(floor(p*42.))*.25 > dirt*1.1; return false; }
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
bool fell(vec3 w, vec2 u){ return bkn(w*2.1)*.55 + bkn(w*7.)*.3 + bkh(floor(w*23.))*.15 < .66; }uniform float uSlot = 0.;
// Three bytes kept as one whole number: only float attributes reach a shader complete in Godot's WebGL renderer
vec3 three(float v){ float b = floor(v/256.), c = floor(b/256.); return vec3(v-b*256., b-c*256., c); }
void vertex(){ vec3 n = (three(CUSTOM1.x)-128.)/127., mt = three(CUSTOM0.x); vW = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; vWN = mat3(MODEL_MATRIX)*n; vO = VERTEX; vU = UV; vK = mt.x; vDirt = mt.y/255.; vTough = max(0., mt.z-200.); vSlot = uSlot;
#ifdef KIT
  // Parts shared by many houses take their two colours from the copy they are
  { vec2 t = floor((UV2+.5)*65535.+.5), h = floor(t/256.); vT = vec4(t.x-h.x*256., h.x, t.y-h.y*256., h.y)/255.; } vSlot = floor(COLOR.a*255.+.5); if (vT.r > 0. && vT.g == 0. && vT.b > 0.) vT.rgb = COLOR.rgb*vT.r; else if (vT.r == 0. && vT.g > 0.) vT.rgb = INSTANCE_CUSTOM.rgb*vT.g;
#else
  vT = COLOR;
#endif
  vT.a = -(MODELVIEW_MATRIX*vec4(VERTEX,1.)).z; vT.r = PROJECTION_MATRIX[0][0] > .03 ? 110. : far; }
void fragment(){ int K = int(vK+.5); 
#ifdef WHOLE
  const bool dead = false;
#else
  bool dead = K == 14 || K == 12 || gone(K, vU, vO.xz, vDirt, 0.) || broken(vSlot, vW, K, vTough).x > .5;
#endif
  float z = clamp((vT.a-near)/(vT.r-near), 0., 1.)*1024.; ALBEDO = enc(vec3(floor(z)/1024., fract(z), 0.));
#ifndef WHOLE
  if (dead) discard;
#endif
}
