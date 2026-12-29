shader_type spatial;
render_mode unshaded, cull_disabled, skip_vertex_transform;
#include "res://world/shaders/common.gdshaderinc"
uniform sampler2D tMap : filter_linear_mipmap_anisotropic, repeat_disable; uniform sampler2D tN : filter_linear_mipmap_anisotropic, repeat_disable; uniform float species = 7.;
varying vec3 wP; varying vec3 wN; varying float vFade; varying float vRot; varying vec3 vTint; varying vec4 vIuv; varying float vMix;
void vertex(){ mat4 M = transpose(MODEL_MATRIX); vec4 iA = M[0], iB = M[1]; vec3 toC = CAMERA_POSITION_WORLD-iA.xyz; float dd = length(toC); vec3 d = toC/dd; vFade = distance(iA.xz, eyeAt(CAMERA_POSITION_WORLD).xz);
  vec3 rt = normalize(cross(vec3(0.,1.,0.), d+vec3(1e-4,0.,0.))), up = cross(d, rt); wP = iA.xyz+(rt*VERTEX.x+up*VERTEX.y)*iA.w; if (vFade < 51.) wP = vec3(0.,-9999.,0.); wN = d;
  float el = asin(clamp(d.y,-1.,1.)), az = atan(d.x, d.z)-iB.x, az8 = az/6.283185*8.+16., a0 = floor(az8); vMix = smoothstep(.3,.7,az8-a0); float re = el < .218 ? 0. : el < .654 ? 1. : el < 1.117 ? 2. : 3.; vec2 cell = vec2(8., 4.*species), u = vec2(UV.x, UV.y);
  vIuv = vec4((vec2(mod(a0,8.), iB.y*4.+re)+u)/cell, (vec2(mod(a0+1.,8.), iB.y*4.+re)+u)/cell); vRot = iB.x; vTint = vec3(iB.z*.88)*mix(vec3(1.06,1.,.86), vec3(.92,1.02,1.), iB.w); VERTEX = (VIEW_MATRIX*vec4(wP,1.)).xyz; }
void fragment(){ vec2 cs = 1./vec2(8., 4.*species), sz = vec2(2048., 1024.*species), gx = dFdx(UV)*cs, gy = dFdy(UV)*cs; float e = min(.2, .5*max(1., max(length(gx*sz), length(gy*sz)))/256.); vec2 in_ = (clamp(UV, e, 1.-e)-UV)*cs, U = vIuv.xy+in_, V = vIuv.zw+in_; // never read the next tree's picture
  vec4 a = textureGrad(tMap, U, gx, gy), b = textureGrad(tMap, V, gx, gy); vec4 tx = mix(vec4(s2l(a.rgb),a.a), vec4(s2l(b.rgb),b.a), vMix); float al = tx.a; { vec2 t = vIuv.xy*vec2(2048., 1024.*species), p = dFdx(t), q = dFdy(t); al *= 1.+.12*max(0., .5*log2(max(dot(p,p), dot(q,q)))); } if (al < .38 || ign(FRAGCOORD.xy) >= smoothstep(52.,62.,vFade)) discard; // only after every texture read, or the detail level comes out wrong
  vec4 nt = mix(textureGrad(tN, U, gx, gy), textureGrad(tN, V, gx, gy), vMix); vec3 n = nt.xyz/max(nt.a,.04)*2.-1.; float c = cos(vRot), q = sin(vRot); n = vec3(c*n.x+q*n.z, n.y, -q*n.x+c*n.z);
  Surf s = surf(); s.col = tx.rgb/max(tx.a,.04)*vTint; s.rough = .85; s.N = normalize(n); s.GN = wN; s.leaf = 1.; s.lit = 0.; ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, 0.), wP, CAMERA_POSITION_WORLD, false)); }
