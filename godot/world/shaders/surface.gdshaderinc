// Buildings, props and vehicles. #defines at the top pick the maps and the weathering.
#include "res://world/shaders/common.gdshaderinc"
uniform vec3 color = vec3(1.); uniform float rough = 1.; uniform float metal = 0.; uniform vec2 rep = vec2(1.); uniform float flip = 0.; uniform float cut = 0.; uniform float opacity = 1.; uniform float coat = 0.; uniform float coatRough = 0.; uniform vec2 nScale = vec2(1.); uniform float wet = .4; uniform vec3 emissive = vec3(0.);
uniform sampler2D tMap : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tNor : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tArm : filter_linear_mipmap_anisotropic, repeat_enable;
varying vec3 wP; varying vec3 wN; varying vec3 vL; varying vec3 vLN;
float kh(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float kn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }
#ifdef TREE
varying float vFade; uniform float treeH; uniform float leafK; uniform sampler2D tFace : filter_linear_mipmap_anisotropic, repeat_enable;
#endif
#ifdef SWEEP
uniform float uAngle; uniform float uSweep; uniform float uBend; uniform float uFaint = 1.; // a turning blade as a video camera records it: drawn at many moments while the shutter is open, each faint
mat3 turnY(float a){ float c = cos(a), s = sin(a); return mat3(vec3(c,0.,-s), vec3(0.,1.,0.), vec3(s,0.,c)); }
#endif
void vertex(){
  vL = VERTEX; vLN = NORMAL; vec3 p = VERTEX;
#ifdef SWEEP
  { float ang = uAngle + ((float(INSTANCE_ID)+.5)/20.-.5)*uSweep; mat4 W = PROJECTION_MATRIX*VIEW_MATRIX*MODEL_MATRIX; vec4 q = W*vec4(turnY(ang)*VERTEX,1.), h = W*vec4(0.,0.,0.,1.); if (q.w > .01 && h.w > .01) ang += uBend*clamp((h.y/h.w - q.y/q.w)*sign(PROJECTION_MATRIX[1][1]), -1.5, 1.5)*.5; mat3 T = turnY(ang); p = T*VERTEX; NORMAL = T*NORMAL; }
#endif
#ifdef TREE
  { vec3 c = MODEL_MATRIX[3].xyz; vFade = distance(c.xz, eyeAt(CAMERA_POSITION_WORLD).xz); float hh = max(0., VERTEX.y)/treeH, ph = uTime*1.3 + c.x*.21 + c.z*.17, w = length(uWind), sw = (sin(ph)+.5*sin(ph*2.3+1.))*hh*hh*.035*w; p.x += sw*treeH*.35; p.z += sw*treeH*.15; if (leafK > .5) { float q = uTime*5.+VERTEX.x*7.+VERTEX.y*5.; p += vec3(sin(q),cos(q*1.3),sin(q*.8))*.018*w; } }
#endif
  VERTEX = p; wP = (MODEL_MATRIX*vec4(p,1.)).xyz; { mat3 m = mat3(MODEL_MATRIX); wN = normalize(m*(NORMAL/vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])))); }
}
void fragment(){
  vec3 G = normalize(wN), Gn = G; vec2 uv = UV*rep, tu = vec2(uv.x, mix(uv.y, 1.-uv.y, flip));
#ifdef TWO
  if (!FRONT_FACING) G = -G;
#endif
  Surf s = surf(); vec4 d = vec4(color, opacity); s.rough = rough; s.metal = metal;
#ifdef MAP
  d *= tex_s(tMap, tu);
#endif
#ifdef VCOL
  d.rgb *= COLOR.rgb;
#endif
#ifdef TREE
#ifdef LEAF
  { vec2 tx = UV*1024., a = dFdx(tx), b = dFdy(tx); d.a *= 1.+.28*max(0., .5*log2(max(dot(a,a), dot(b,b)))); }
#endif
#endif
#ifdef CUT
  if (d.a < cut) discard;
#endif
#ifdef TREE
  if (ign(FRAGCOORD.xy) < smoothstep(52., 62., vFade)) discard;
#endif
  float wR = 0.;
#ifdef WEATHER
  { float a = kn(vL*.7)*.6 + kn(vL*2.9)*.4, st = kn(vec3(vL.x*3.,vL.y*.35,vL.z*3.)); d.rgb *= mix(1., .50+.75*a, .75) * mix(1.,.68+.5*st,.6); }
#endif
#ifdef SHEET
  { float sh = mix(kn(vL*vec3(.23,.4,.23)+5.)*1.3-.15, kh(floor(vec3(vL.x/1.05, 1., vL.z/1.05))+.5), .22), wear = kn(vL*vec3(1.6,.5,1.6)); float g = dot(d.rgb, vec3(.35,.5,.15)); vec3 zinc = vec3(.27,.285,.29)*(.55+1.6*g), faded = mix(vec3(g), d.rgb, .5)*vec3(1.,.93,.86);
    float bare = smoothstep(.34,.72, sh*.75+wear*.3); d.rgb = mix(faded, zinc, bare*.85); float ru = smoothstep(.55,.8, kn(vec3(vL.x*2.2,vL.y*.4,vL.z*2.2))*.7+kn(vL*7.)*.35); d.rgb = mix(d.rgb, vec3(.105,.048,.024), ru*.75); wR = .1*ru - .15*bare; }
#endif
#ifdef ROOF
  { float g = dot(d.rgb, vec3(.4,.45,.15)); d.rgb = mix(vec3(g)*vec3(1.12,.98,.86), d.rgb, .5)*.82; float mo = smoothstep(.5,.78, kn(vL*.9)*.55+kn(vL*4.5)*.5); d.rgb = mix(d.rgb, vec3(.050,.058,.026)*(.6+.9*kn(vL*13.)), mo*.72); }
#endif
#ifdef CAMO
  { vec3 wob = vec3(kn(vL*5.),kn(vL*5.+7.),kn(vL*5.+13.))*.16; float a = kn((vL+wob)*vec3(.9,1.3,.7)+3.), b = kn((vL+wob)*vec3(1.1,1.1,.8)+19.);
    vec3 c = mix(vec3(.088,.098,.054), vec3(.182,.150,.092), smoothstep(.465,.535,a)); c = mix(c, vec3(.030,.033,.026), smoothstep(.59,.66,b)); float lum = dot(d.rgb, vec3(.333)), up = max(0., normalize(vLN).y); c *= .55+1.25*lum; c = mix(vec3(dot(c,vec3(.33))), c, .85)*(.8+.4*kn(vL*1.7));
    float chip = smoothstep(.72,.80, kn(vL*21.)*.6+kn(vL*6.)*.45); c = mix(c, vec3(.085,.052,.034), chip*.8); float streak = smoothstep(.45,.85, kn(vec3(vL.x*11.,vL.y*.8,vL.z*11.)))*(1.-up); c = mix(c, vec3(.052,.040,.028), streak*.42);
    float mud = smoothstep(1.35,.1, vL.y + (kn(vL*2.2)-.5)*1.2), dust = clamp(kn(vL*6.)*.24 + .05 + up*(.30+.35*kn(vL*2.6)), 0., 1.), splat = smoothstep(.60,.72, kn(vL*9.)*.6+kn(vL*23.)*.4)*smoothstep(2.,.5,vL.y); d.rgb = mix(c, vec3(.150,.117,.078)*(.65+.6*kn(vL*9.)), clamp(mud*.8+splat*.7+dust*wet*1.35,0.,.93)); wR = .18*max(mud, dust) - .12*chip; }
#endif
#ifdef DUSTY
  { float up = max(0., normalize(vLN).y), mud = smoothstep(1.15,.05, vL.y + (kn(vL*2.4)-.5)*1.1), dust = up*(.10+.34*kn(vL*2.1))*smoothstep(.35,.7,kn(vL*.9+4.)*.6+kn(vL*7.)*.4); d.rgb = mix(d.rgb, vec3(.165,.128,.084)*(.55+.7*kn(vL*11.)), clamp(mud*.55*smoothstep(.25,.6,kn(vL*5.)*.6+kn(vL*19.)*.4)+dust,0.,.8)); wR = .2*max(mud,dust); }
#endif
#ifdef BURNT
  { float a = kn(vL*2.)*.6+kn(vL*8.)*.4, up = max(0., normalize(vLN).y); d.rgb = mix(vec3(.014,.013,.012), vec3(.029,.0195,.0150)*(.55+3.2*min(dot(d.rgb, vec3(.333)), .14)), smoothstep(.46,.72,a)*.85); d.rgb = mix(d.rgb, vec3(.046,.044,.041), up*smoothstep(.55,.8,kn(vL*4.))*.45); s.sheen = .3; }
#endif
#ifdef ARM
  { vec3 arm = texture(tArm, tu).rgb; s.rough *= arm.g; s.metal *= arm.b;
#ifdef AO
    s.ao = arm.r;
#endif
  }
#endif
#ifdef WR
  s.rough = clamp(s.rough+wR, .2, 1.);
#endif
#ifdef BURNT
  s.rough = max(s.rough, .78); s.metal *= .15;
#endif
  s.N = G;
#ifdef NOR
  { vec3 q0 = dFdx(wP), q1 = -dFdy(wP); vec2 a = dFdx(uv), b = -dFdy(uv); vec3 q1p = cross(q1,G), q0p = cross(G,q0), T = q1p*a.x+q0p*b.x, B = q1p*a.y+q0p*b.y; float dt = max(dot(T,T),dot(B,B)), sc = dt == 0. ? 0. : inversesqrt(dt);
#ifdef TWO
    if (!FRONT_FACING) { T = -T; B = -B; }
#endif
    vec3 n = texture(tNor, tu).xyz*2.-1.; n.xy *= nScale; s.N = normalize(T*sc*n.x + B*sc*n.y + G*n.z); }
#endif
#ifdef TREE
#ifdef LEAF
  s.leaf = 1.; s.N = Gn;
#ifdef FACE
  { vec3 lf = texture(tFace, UV).xyz; d.rgb *= .5+lf.z; s.N = normalize((VIEW_MATRIX*vec4(Gn,0.)).xyz + vec3(lf.xy*2.-1., 0.)*1.1); s.N = (INV_VIEW_MATRIX*vec4(s.N,0.)).xyz; }
#endif
#endif
#endif
  s.col = d.rgb; s.GN = G; s.glow = emissive; s.coat = coat; s.coatRough = coatRough; vec3 q = max(abs(dFdx(wN)), abs(dFdy(wN)));
  ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, max(max(q.x,q.y),q.z)), wP, CAMERA_POSITION_WORLD, false));
#ifdef GLASSY
  ALPHA = d.a;
#endif
#ifdef SWEEP
  ALPHA = uFaint;
#endif
}
