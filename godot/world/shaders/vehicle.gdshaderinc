// Vehicles: their paint, on top of the light everything else uses. One #define picks the finish:
// SCAN (photographed models: marks, mud, scorching), DRAB and METAL (guns and loads built in code), PAINT and KIT (our own models), CHARRED (burnt out), HOT (thermal picture)
#include "res://world/shaders/common.gdshaderinc"
#include "res://world/shaders/roll.gdshaderinc"
uniform vec3 color = vec3(1.); uniform float rough = 1.; uniform float metal = 0.; uniform vec2 rep = vec2(1.); uniform float cut = 0.; uniform vec2 nScale = vec2(1.); uniform float armMetal = 0.; uniform float lift = 0.;
uniform float mark = 0.; uniform float scorch = 0.; uniform float mire = 0.; uniform int who = 0; // who: 0 lorry, 1 tracked carrier, 2 tank, 3 field gun
#ifdef FLAT
uniform sampler2D tMap : filter_nearest, repeat_disable; uniform sampler2D tArm : filter_nearest, repeat_disable; // one pixel for each paint
#else
uniform sampler2D tMap : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tArm : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
#endif
uniform sampler2D tNor : filter_linear_mipmap_anisotropic, repeat_enable;
varying vec3 wP; varying vec3 wN; varying vec3 vL; varying vec3 vLN;
float kh(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float kn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x),mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x),mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y),f.z); }
void vertex(){
  vL = VERTEX + vec3(0., lift, 0.); vLN = NORMAL; vec3 p = VERTEX, n = NORMAL; rolled(CUSTOM0, INSTANCE_CUSTOM.x, p, n);
  VERTEX = p; NORMAL = n; wP = (MODEL_MATRIX*vec4(p,1.)).xyz; wN = normalize(mat3(MODEL_MATRIX)*n);
}
#ifdef SCAN
float box(vec2 p, vec2 c, vec2 h){ vec2 d = abs(p-c)-h; float e = (kn(vL*24.)-.5)*.016+(kn(vL*70.)-.5)*.012; return 1.-smoothstep(-.009,.009,max(d.x,d.y)+e); }
/** Our side's white recognition marks */
vec3 marked(vec3 c){ vec3 n = normalize(vLN), a = abs(vL); float w = 0.;
  if (who == 0) {
    if (vL.y > 2.72 && n.y > .5) w = box(vL.xz, vec2(0.,-1.36), vec2(1.2,.13)); // cab roof
    if (n.x*vL.x > .5 && vL.z < -.8) w = box(vL.zy, vec2(-1.28,1.57), vec2(.15)); // doors
    if (vL.z > .2 && max(a.x,vL.y-1.6) > 1.3) w = box(vec2(vL.z,0.), vec2(1.84,0.), vec2(.17,1.)); // band round the bed
    float lum0 = dot(c, vec3(.333)); if (vL.z > -.3 && vL.y > 1.9 && a.x < 1.6) c = mix(c, lum0*vec3(.50,.52,.33), mark*smoothstep(.06,.16,lum0)); // our tarpaulins are olive
  } else if (who == 1) { if (a.x > .85 && vL.y > .95 && vL.y < 1.46 && abs(n.x) > .4) w = box(vL.zy, vec2(1.55,1.2), vec2(.16)); if (n.y > .7 && vL.y > 1.44) w = box(vL.xz, vec2(0.,1.86), vec2(1.1,.12)); }
  else if (who == 2) { if (vL.z > -1.3 && vL.z < 1.4 && a.x < 1.5 && vL.y < 2.67) { if (n.y < .75) w = box(vec2(vL.y,0.), vec2(2.22,0.), vec2(.055,1.)); else w = box(vL.xz, vec2(0.,.82), vec2(1.3,.09)); } }
  return mix(c, vec3(.42,.41,.37)*(.66+.45*kn(vL*6.)), w*mark*(.9-.75*smoothstep(.50,.72,kn(vL*7.)*.45+kn(vL*31.)*.3+kn(vL*83.)*.25))); }
#endif
void fragment(){
  vec3 G = normalize(wN); vec2 uv = UV*rep;
#ifdef TWO
  if (!FRONT_FACING) G = -G;
#endif
  Surf s = surf(); s.GN = G; float curve; { vec3 q = max(abs(dFdx(wN)), abs(dFdy(wN))); curve = max(max(q.x,q.y),q.z); }
#ifdef HOT
  { float nl = clamp(dot(G,sunDir), 0., 1.); ALBEDO = out3(nl*sunCol*shadowAt(wP, G)*RPI + 2.6); } // no haze and no cloud
#else
  vec4 d = vec4(color, 1.)*tex_s(tMap, uv); vec3 arm = texture(tArm, uv).rgb; float wR = 0.;
#ifdef CUT
  if (d.a < cut) discard;
#endif
#ifdef OLIVE
  d.rgb = mix(d.rgb, dot(d.rgb, vec3(.5,.35,.15))*vec3(1.30,1.36,.72), .88); // the scan is painted red; army stores are olive
#endif
#ifdef SCAN
  if (mark > 0.) d.rgb = marked(d.rgb);
#endif
#ifdef DRAB
  { float g = dot(d.rgb, vec3(.3,.55,.15)), fade = kn(vL*1.3+9.)*.6+kn(vL*3.7)*.4, worn = smoothstep(.70,.79, kn(vL*17.)*.55+kn(vL*5.)*.5), run = smoothstep(.5,.9, kn(vec3(vL.x*9.,vL.y*.7,vL.z*9.)))*(1.-abs(normalize(vLN).y));
    vec3 c = vec3(.128,.130,.076)*(.42+g*9.)*(.78+.42*fade); c = mix(c, d.rgb*1.6, smoothstep(.02,.07,d.r-d.g)); c = mix(c, vec3(.062,.052,.042), worn*.55); d.rgb = mix(c, c*vec3(.55,.5,.45), run*.4); }
#endif
#ifdef METAL
  d.rgb *= .7+.65*(kn(vL*4.)*.5+kn(vL*vec3(26.,26.,5.))*.5);
#endif
#ifdef PAINT
  { float g = dot(d.rgb, vec3(.3,.55,.15)), ao = COLOR.r, fade = kn(vL*1.3+9.)*.6+kn(vL*3.7)*.4, n1 = kn(vL*31.)*.6+kn(vL*11.)*.4, run = smoothstep(.5,.9, kn(vec3(vL.x*9.,vL.y*.7,vL.z*9.)))*(1.-abs(normalize(vLN).y));
    vec3 c = vec3(.112,.114,.063)*(.4+g*9.5)*(.62+.50*fade)*(.90+.2*COLOR.b); c = mix(c, d.rgb*1.5, smoothstep(.02,.07,d.r-d.g)); c = mix(c, c*vec3(.55,.5,.45), run*.55); c = mix(c, vec3(.105,.083,.055)*(.7+.5*n1), .75*smoothstep(1.25,.45,vL.y+(kn(vL*2.3)-.5)*.8+(n1-.5)*.35));
    float bare = max(COLOR.g*smoothstep(.34,.60,n1), smoothstep(.70,.80,n1)*.6); c = mix(c, mix(vec3(.115,.100,.078), vec3(.20,.195,.18), smoothstep(.55,.8,kn(vL*60.))), bare*.85); c = mix(c*vec3(.42,.38,.33), c, smoothstep(.10,.80,ao)); d.rgb = c; }
#endif
#ifdef KIT
  { float n1 = kn(vL*34.)*.55+kn(vL*vec3(9.,9.,4.))*.45, ao = COLOR.r; vec3 c = d.rgb*(.55+.45*n1+.25*kn(vL*120.))*(.82+.36*COLOR.b); c = mix(c, c*1.7+.035, COLOR.g*smoothstep(.35,.62,n1)*.8); d.rgb = c*mix(vec3(.34,.30,.26), vec3(1.), smoothstep(.12,.95,ao)); }
#endif
#ifdef DECK
  if (scorch > 0.) { float h = clamp(smoothstep(1.0,2.0,vL.z)*smoothstep(1.15,1.6,vL.y)*(.75+.8*kn(vL*3.3)),0.,1.); d.rgb = mix(d.rgb, mix(vec3(.012,.011,.010), vec3(.050,.034,.026), smoothstep(.5,.85,kn(vL*4.)*.5+kn(vL*19.)*.5)*.6), h*.94); }
#endif
#ifdef CHARRED
#ifdef VCOL
  d.rgb *= COLOR.r;
#endif
  { float a = kn(vL*1.7)*.40+kn(vL*7.)*.35+kn(vL*23.)*.25, up = max(0., normalize(vLN).y), lum = min(dot(d.rgb, vec3(.3,.5,.2)), .14); vec3 soot = vec3(.017,.0155,.014)*(.55+4.*lum), rust = vec3(.029,.0195,.0150)*(.55+3.2*lum);
    d.rgb = mix(soot, rust, smoothstep(.50,.70,a)*.85); d.rgb = mix(d.rgb, vec3(.046,.044,.041), up*smoothstep(.52,.80,kn(vL*4.)*.6+kn(vL*17.)*.4)*.45); wR = .35; s.sheen = .3; }
#else
#ifndef OLIVE
  { float up = max(0., normalize(vLN).y), mud = smoothstep(1.15,.05, vL.y + (kn(vL*2.4)-.5)*1.1), dust = up*(.10+.34*kn(vL*2.1))*smoothstep(.35,.7,kn(vL*.9+4.)*.6+kn(vL*7.)*.4); d.rgb = mix(d.rgb, vec3(.165,.128,.084)*(.55+.7*kn(vL*11.)), clamp(mud*.55*smoothstep(.25,.6,kn(vL*5.)*.6+kn(vL*19.)*.4)+dust,0.,.8)); wR = .2*max(mud,dust); }
#endif
#endif
#ifdef SCAN
  if (mire > 0.) { float q = kn(vL*5.)*.5+kn(vL*19.)*.35+kn(vL*57.)*.15, h = mire*max(smoothstep(1.25,.55,vL.y+(q-.5)*1.1), smoothstep(.60,.68,q)*smoothstep(2.1,1.0,vL.y)); d.rgb = mix(d.rgb, vec3(.075,.054,.034)*(.5+1.1*q), h*.82); wR -= h*.12; }
  if (scorch > 0.) { float at = who == 0 ? smoothstep(-1.75,-2.4,vL.z)*smoothstep(1.0,1.5,vL.y) : who == 1 ? smoothstep(1.5,.7,length((vL-vec3(-.05,1.5,-.45))*vec3(1.,.8,1.)))*smoothstep(.9,1.3,vL.y) : who == 2 ? smoothstep(1.2,2.1,vL.z)*smoothstep(1.0,1.35,vL.y) : 0., h = scorch*clamp(at*(.75+.8*kn(vL*3.3)),0.,1.);
    d.rgb = mix(d.rgb, mix(vec3(.012,.011,.010), vec3(.050,.034,.026), smoothstep(.50,.85,kn(vL*4.)*.5+kn(vL*19.)*.3+kn(vL*57.)*.2)*.6), h*.94); wR += h*.4; }
#endif
  s.rough = rough*arm.g; s.metal = metal*mix(1., arm.b, armMetal);
#ifdef CHARRED
  s.rough = clamp(s.rough+wR, .78, 1.); s.metal *= .15;
#else
#ifndef OLIVE
  s.rough = clamp(s.rough+wR, .2, 1.);
#endif
#endif
  s.N = G;
#ifdef NOR
  { vec3 q0 = dFdx(wP), q1 = -dFdy(wP); vec2 a = dFdx(uv), b = -dFdy(uv); vec3 q1p = cross(q1,G), q0p = cross(G,q0), T = q1p*a.x+q0p*b.x, B = q1p*a.y+q0p*b.y; float dt = max(dot(T,T),dot(B,B)), sc = dt == 0. ? 0. : inversesqrt(dt);
#ifdef TWO
    if (!FRONT_FACING) { T = -T; B = -B; }
#endif
    vec3 n = texture(tNor, uv).xyz*2.-1.; n.xy *= nScale; s.N = normalize(T*sc*n.x + B*sc*n.y + G*n.z); }
#endif
  s.col = d.rgb; ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, curve), wP, CAMERA_POSITION_WORLD, false));
#endif
}
