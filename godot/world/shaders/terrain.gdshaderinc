#include "res://world/shaders/common.gdshaderinc"
#ifdef CITY
#include "res://world/shaders/city_ground.gdshaderinc"
#endif
uniform highp sampler2D tHeight : filter_nearest, repeat_disable; uniform sampler2DArray tAlb : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2DArray tDet : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tSplat : filter_linear_mipmap_anisotropic, repeat_disable; uniform sampler2D tAux : filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D tPhoto : filter_linear_mipmap_anisotropic, repeat_disable; uniform vec4 uScorch[24]; uniform vec3 uGain[7]; uniform vec2 furrow; varying vec3 vW; varying vec3 vWN;
float H(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), ivec2(2048)), 0).r; }
void vertex(){
#ifdef OUTER
  vW = VERTEX; vWN = NORMAL;
#else
  // One flat grid serves every square; its height and slope come from the height map. NORMAL.x is the grid step, NORMAL.y marks the skirt that hides cracks.
  ivec2 g = ivec2(floor(vec2(VERTEX.x, VERTEX.z) + MODEL_MATRIX[3].xz + 1024.5)); int st = int(UV.x+.5); vec3 p = VERTEX; p.y = H(g) - UV.y*(float(st)*.6+.4);
  vWN = normalize(vec3(H(g-ivec2(st,0))-H(g+ivec2(st,0)), 2.*float(st), H(g-ivec2(0,st))-H(g+ivec2(0,st)))); VERTEX = p; vW = (MODEL_MATRIX*vec4(p,1.)).xyz;
#endif
}
void layer(int id, float w, float scale, float blend, inout vec3 c, inout vec4 d, inout float tw, vec2 dx, vec2 dy, vec2 W){
  if (w < .012) return; mat2 R = mat2(vec2(.8,.6),vec2(-.6,.8)); float f = float(id); vec2 p = W/scale, q = R*W/(scale*2.37)+.37; vec3 ca = vec3(0.); vec4 da = vec4(0.);
  if (blend < .99) { ca += s2l(textureGrad(tAlb, vec3(p,f), dx/scale, dy/scale).rgb)*(1.-blend); da += textureGrad(tDet, vec3(p,f), dx/scale, dy/scale)*(1.-blend); }
  if (blend > .01) { vec2 gx = R*dx/(scale*2.37), gy = R*dy/(scale*2.37); vec4 e2 = textureGrad(tDet, vec3(q,f), gx, gy); e2.xy = transpose(R)*(e2.xy-.5)+.5; ca += s2l(textureGrad(tAlb, vec3(q,f), gx, gy).rgb)*blend; da += e2*blend; }
  if (id == 2) ca = mix(dot(ca, vec3(.3,.59,.11))*vec3(1.16,1.,.7), ca, .38); float ww = w*(.35+da.w); c += ca*uGain[id]*ww; d += da*ww; tw += ww; }
void fragment(){
  vec2 W = vW.xz, uvm = (W+1024.5)/2048.; bool inside = all(greaterThan(uvm, vec2(.001))) && all(lessThan(uvm, vec2(.999))); vec4 sp = texture(tSplat, uvm), ax = texture(tAux, uvm); if (!inside) { sp = vec4(0.,.05,.5,0.); ax = vec4(1.,0.,1.,0.); }
  float dist = length(vW-eyeAt(CAMERA_POSITION_WORLD)), n1 = vn(W*.09), n3 = vn(W*.55), fine = 1.-smoothstep(12.,70.,dist);
  if (!inside) { sp.b = smoothstep(.35,.65,vn(floor(mat2(vec2(.952,.305),vec2(-.305,.952))*W/vec2(250.,190.))*7.3)*.8+.2*vn(W*.006)); sp.a = smoothstep(.5,.62,vn(W*.004)); }
  vec2 dx = dFdx(W), dy = dFdy(W); float bl = smoothstep(.4,.6,n1*.65+n3*.35), slope = 1.-normalize(vWN).y, wPave = ax.a*(1.-.75*smoothstep(.62,.8,n1*.6+n3*.4)*(1.-smoothstep(.9,1.,ax.a)*.55)), pave = smoothstep(.25,.75,wPave), rest = 1.-pave;
  float wTrack = smoothstep(.2,.7, sp.r+(n3-.5)*.3)*rest; rest *= 1.-wTrack; float wYard = 1.-smoothstep(.86,.98,sp.r), wMud = smoothstep(.25,.75, sp.g+(n3-.5)*.5+slope*1.6)*rest; rest *= 1.-wMud; float wFor = smoothstep(.2,.8, sp.a+(n1-.5)*.4)*rest; rest *= 1.-wFor; float wDry = smoothstep(.2,.8, sp.b+(n3-.5)*.35+(n1-.5)*.4)*rest, wGrass = rest-wDry;
  vec3 col = vec3(0.); vec4 det = vec4(0.); float tw = 0.;
  layer(0, wGrass, 2.6, bl, col, det, tw, dx, dy, W); layer(1, wDry, 2.4, bl, col, det, tw, dx, dy, W); layer(2, wFor, 3., bl, col, det, tw, dx, dy, W); layer(3, wTrack*mix(1.-.5*n1, .12*n1, wYard), 3.4, bl*.6, col, det, tw, dx, dy, W); layer(6, wTrack*mix(.5*n1, 1., wYard), 2.6, bl, col, det, tw, dx, dy, W); layer(4, wMud, 2.8, bl, col, det, tw, dx, dy, W); layer(5, pave, 4., bl*.5, col, det, tw, dx, dy, W);
  col /= max(tw,1e-3); det /= max(tw,1e-3); col *= mix(groundTint(W), vec3(.82+.36*n1), .55*smoothstep(.2,.8,wPave));
  { float a = texture(tDet, vec3(W/19., 0.)).w, b = texture(tDet, vec3((mat2(vec2(.8,.6),vec2(-.6,.8))*W)/83., 1.)).w, cov = wGrass+wDry+wFor*.7; col *= mix(1., .52+.62*a, cov*(1.-fine)*.8)*mix(1., .66+.45*b, cov*(1.-fine)*.7); }
#ifdef REAL
  // Colour comes from the air photo; the scans add the grain a photo from a plane cannot hold
  { vec2 j2 = vec2(vn(W*1.9)-.5, vn(W*1.9+31.)-.5)*1.3*fine; vec3 ph = s2l(texture(tPhoto, (W+j2+1024.)/2048.).rgb); float want = wGrass*.075+wDry*.135+wFor*.078+wTrack*.115+wMud*.057+pave*.075, grain = clamp(dot(col, vec3(.3,.59,.11))/max(want,.03), .4, 1.9), lawn = step(.13,ax.a)*step(ax.a,.17);
    ph *= vec3(.43,.42,.34); ph = mix(ph, vec3(.062,.088,.026)*(.8+.4*n3), .8*lawn); vec3 seal = col; col = ph*mix(grain, 1., .45*smoothstep(150.,900.,dist)); col = mix(col, seal, pave); }
#endif
  float ph = dot(W, furrow)*6.2832/.75+(n1-.5)*1.2, fade = ax.g*(1.-smoothstep(25.,110.,dist)), fr = cos(ph)*fade; col *= 1.-.22*ax.g*(1.-smoothstep(200.,500.,dist)*.4)*(.5-.5*sin(ph)*fade);
  { float ln = abs(fract(dot(W, furrow)/21.)-.5)*21.; col *= 1.-.16*ax.g*(1.-smoothstep(.25,.7,abs(ln-.9))); col *= 1.+.07*ax.g*(step(.5,fract(dot(W,furrow)/42.))-.5); }
  for (int i=0;i<24;i++){ vec4 s = uScorch[i]; if (s.z <= 0.) continue; vec2 e = W-s.xy; float r = length(e)/s.z; if (r > 1.6) continue; float an = atan(e.y,e.x), k = 1.-smoothstep(.25,1.+.5*vn(vec2(an*5.+s.w, r*2.)), r); col = mix(col, vec3(.018,.015,.012), k*.9); det.z = mix(det.z,1.,k); }
  float cityOpen = 1., cityGlow = 0.;
#ifdef CITY
#include "res://world/shaders/city_streets.gdshaderinc"
#endif
  Surf s = surf(); float ns = 1.15*(1.-smoothstep(60.,260.,dist)*.75)*(1.-.55*wTrack); vec2 tn = (det.xy*2.-1.)*ns; vec3 WN = normalize(vWN); s.N = normalize(WN+vec3(tn.x,0.,-tn.y)+vec3(furrow.x,0.,furrow.y)*fr*.5); s.GN = WN; s.col = col; s.rough = clamp(mix(det.z, 1., .55*(1.-pave)), .4, 1.); s.ao = det.w*(1.-.25*sp.a)*cityOpen; s.aoSpec = s.ao*.5; s.baked = mix(1., ax.r, smoothstep(65.1, 89.25, dist));
#ifdef CITY
  s.glow = col*uLamp*cityGlow;
#endif
#ifdef OUTER
  s.lit = 0.;
#endif
  vec3 q = max(abs(dFdx(vWN)), abs(dFdy(vWN))); ALBEDO = out3(haze(shade(s, vW, CAMERA_POSITION_WORLD, max(max(q.x,q.y),q.z)), vW, CAMERA_POSITION_WORLD, false)); }
