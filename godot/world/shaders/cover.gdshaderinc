// Grass blades, tufts and ferns. Each plant's place is packed in its instance; the patch follows the camera by wrapping round.
#include "res://world/shaders/common.gdshaderinc"
uniform highp sampler2D tHeight : filter_nearest, repeat_disable; uniform sampler2D tSplat : filter_linear, repeat_disable; uniform sampler2D tAux : filter_linear, repeat_disable; uniform sampler2D tMap : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tMask : filter_linear_mipmap, repeat_disable; uniform vec3 uGreen; uniform vec3 uDryC; uniform vec3 color = vec3(1.); uniform float rough = 1.; uniform vec4 uGone;
uniform sampler2DArray tBent : hint_default_white, filter_linear, repeat_disable; // grass pressed down by wheels, see war/marks.gd
varying vec3 wP; varying vec3 wN; varying vec3 vCol; varying float vDry; varying vec2 vCell; varying float vUp;
float hTex(ivec2 p){ return texelFetch(tHeight, clamp(p, ivec2(0), ivec2(2048)), 0).r; }
float groundH(vec2 xz){ vec2 g = xz+1024.; ivec2 i = ivec2(floor(g)); vec2 f = fract(g); return mix(mix(hTex(i), hTex(i+ivec2(1,0)), f.x), mix(hTex(i+ivec2(0,1)), hTex(i+ivec2(1,1)), f.x), f.y); }
void vertex(){ mat4 M = transpose(MODEL_MATRIX); vec4 iO = M[0]; vec3 eye = eyeAt(CAMERA_POSITION_WORLD); vec2 cc = eye.xz+uLook*RAD*.55, w = cc+mod(iO.xy-cc, RAD*2.)-RAD, uvm = (w+1024.5)/2048.; vec4 sp = textureLod(tSplat, uvm, 0.), ax = textureLod(tAux, uvm, 0.); { vec2 sq = clamp(floor(uvm*8.), 0., 7.); ax.b *= textureLod(tBent, vec3(uvm*8.-sq, sq.y*8.+sq.x), 0.).r; } float dist = distance(w, eye.xz), edge = distance(w, cc);
  float ca = cos(iO.z), sa = sin(iO.z); mat3 turn = mat3(vec3(ca,0.,-sa), vec3(0.,1.,0.), vec3(sa,0.,ca)); vec3 gn = normalize(vec3(groundH(w-vec2(1.,0.))-groundH(w+vec2(1.,0.)), 2., groundH(w-vec2(0.,1.))-groundH(w+vec2(0.,1.)))); wN = normalize(gn+turn*NORMAL*.45);
  float open_ = (1.-smoothstep(.25,.7,sp.g))*(1.-smoothstep(.1,.4,sp.r))*(1.-step(.2,ax.a)), dens = COVER, dry = smoothstep(.2,.8, sp.b+iO.w*.3-.15);
#ifdef ARID
  dry = 1.;
#endif
  vDry = dry; float vis = step(iO.w*.92+.02, dens)*(1.-smoothstep(RAD*FADE, RAD, edge+fract(iO.w*13.7)*RAD*.2)); if (max(abs(w.x),abs(w.y)) > 1022. || iO.w > uGone.x) vis = 0.;
  float lawn = step(.13,ax.a)*step(ax.a,.17), sc = vis*(SIZE)*(1.-.72*lawn); vec3 q = VERTEX*sc; vCol = groundTint(w);
#ifdef BLADE
  { vec4 blade = CUSTOM0; q.xz = VERTEX.xz*mix(1., sc, .4)+blade.zw*max(1., dist*.32); float tip = blade.y, hue = fract(blade.x*17.3+iO.w*5.1); vCol *= mix(mix(vec3(.030,.036,.013), vec3(.125,.142,.052), tip)*mix(vec3(1.),vec3(1.35,1.02,.7),step(.8,hue)), mix(vec3(.082,.062,.030), vec3(.275,.218,.112), tip)*mix(vec3(1.),vec3(.82,.95,.8),step(.75,hue)), dry)*blade.x*(.85+.3*iO.w); }
#endif
#ifdef TUFT
  q.y *= mix(.85,1.15,fract(iO.w*3.3)); vCell = floor(vec2(fract(iO.w*41.)*2., fract(iO.w*23.)*2.)); vUp = UV.y;
#endif
  q = turn*q; float gu = sin(uTime*1.9+w.x*.35+w.y*.22)+.5*sin(uTime*4.7+w.x*1.3+iO.w*6.); q.xz += uWind*gu*SWAY*q.y*q.y; wP = vec3(w.x, groundH(w)-.02, w.y)+q; if (vis < .01) wP = vec3(0.,-9999.,0.); VERTEX = (VIEW_MATRIX*vec4(wP,1.)).xyz; }
void fragment(){ Surf s = surf(); s.N = s.GN = normalize(wN); s.leaf = 1.; s.rough = rough;
#ifdef BLADE
  s.col = vCol;
#endif
#ifdef TUFT
  { vec2 tc = (UV*.98+.01+vCell)*vec2(.5,.25); if (vDry > .5) tc.y += .5; vec4 t = textureGrad(tMap, tc, dFdx(UV)*vec2(.49,.245), dFdy(UV)*vec2(.49,.245)); vec2 x = UV*vec2(512.,256.), a = dFdx(x), b = dFdy(x); t.a *= 1.+.28*max(0., .5*log2(max(dot(a,a), dot(b,b)))); if (t.a < .4) discard; s.col = s2l(t.rgb)*(vDry > .5 ? uDryC : uGreen)*vCol*(.5+.75*vUp); }
#endif
#ifdef FERN
  { if (texture(tMask, UV).g < .4) discard; s.col = tex_s(tMap, UV).rgb*color*vCol; }
#endif
  ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, 0.), wP, CAMERA_POSITION_WORLD, false)); }
