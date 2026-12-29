// Cloth, skin and steel in one material. The shade sheet holds folds, mud and corners; colours come from a small picture with a row for each outfit.
shader_type spatial;
render_mode unshaded, cull_back;
#include "res://world/shaders/common.gdshaderinc"
#include "res://world/shaders/soldier_skin.gdshaderinc"
uniform sampler2DArray tSheet : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2DArray tBump : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2DArray tPrint : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2D tDye : filter_nearest, repeat_disable;
varying vec3 wP; varying vec3 wN; varying vec4 vTint; varying vec3 vRest; varying vec3 vRestN; varying vec4 vMat; varying float vSteel;
float weave(vec2 p){ vec2 q = p*5200.; float t = sin(q.x)*sin(q.y); vec2 r = abs(fract(p*160.)-.5); return t*.5 + smoothstep(.44, .49, max(r.x, r.y))*1.1; }
void vertex(){
  vec4 who = INSTANCE_CUSTOM.x < .5 ? vec4(INSTANCE_CUSTOM.y) : texelFetch(tSkin, ivec2(46, int(INSTANCE_CUSTOM.x-.5)), 0); ivec3 c = parts(CUSTOM1.x); int b = parts(CUSTOM0.x).x-50, s = c.y*2, y = int((b < 0 ? who.x : b == 0 ? who.y : b == 1 ? who.z : who.w)+.5); vTint = texelFetch(tDye, ivec2(s, y), 0); vMat = texelFetch(tDye, ivec2(s+1, y), 0); vMat = vec4(vMat.xy, float(c.x)/255., vMat.z); vSteel = b < 0 ? 0. : 1.; vRest = VERTEX; vRestN = NORMAL;
  vec3 p = VERTEX, n = NORMAL; bend(INSTANCE_CUSTOM, CUSTOM0.xyz, p, n); VERTEX = p; NORMAL = n; wP = (MODEL_MATRIX*vec4(p,1.)).xyz; wN = normalize(mat3(MODEL_MATRIX)*n);
}
void fragment(){
  vec3 G = normalize(wN), sheet = texture(tSheet, vec3(UV, vSteel)).rgb, a = abs(vRestN), dx = dFdx(vRest), dy = dFdy(vRest), base = vTint.rgb*vTint.rgb; vec2 u, ux, uy;
  if (vRest.y < .88 && abs(vRest.x) < .3) a = vec3(abs(abs(vRest.x) - .105), 0., abs(vRest.z)); // by place on the leg: pleats would flip it back and forth
  if (a.x > a.y && a.x > a.z) { u = vRest.zy; ux = dx.zy; uy = dy.zy; } else if (a.y > a.z) { u = vRest.xz; ux = dx.xz; uy = dy.xz; } else { u = vRest.xy; ux = dx.xy; uy = dy.xy; }
  float print = floor(vMat.w*255. + .5); if (print > .5) base = s2l(textureGrad(tPrint, vec3(u, print - 1.), ux, uy).rgb);
  float fine = vMat.x > .84 ? 1. - smoothstep(.0002, .0009, length(ux) + length(uy)) : 0.; if (fine > 0.) base *= 1. + (weave(u) - .15)*.13*fine;
  float metal = 0., shd = sheet.r/.78, mud = clamp(sheet.g*vMat.y*1.5, 0., .92), thigh = vMat.x > .94 ? smoothstep(.4, .5, vRest.y)*(1. - smoothstep(.85, .95, vRest.y))*step(abs(vRest.x), .24) : 0.; base *= clamp(mix(1., shd*shd, .6 - .35*thigh), .55, 1.1);
  if (vTint.a > .83) base *= clamp(.35 + .65*shd, .3, 1.3); // leather: the laces and tongue are painted on
  else if (vTint.a > .5) { // skin: hair is painted dark, blood shows at nose, cheeks and ears, and no two patches are quite alike
    vec3 q = vRest*61.; float blotch = sin(q.x*1.3 + sin(q.y*1.7))*sin(q.y*1.1 + sin(q.z*1.9 + 1.))*.5 + .5, up = vRest.y - 1.64, out_ = abs(vRest.x), red = exp(-(up*up*900. + pow(out_ - .038, 2.)*1500.))*.6 + exp(-(up*up*2600. + out_*out_*5000.)) + smoothstep(.072, .082, out_); if (vRest.y < 1.5) { red = .25*blotch; }
    base = vTint.rgb*vTint.rgb*(vRest.y < 1.5 ? vec3(.80, .73, .70) : vec3(1.)); if (vMat.x > .4) { base = mix(base, base*vec3(1.16, .80, .74), clamp(red*.4 + blotch*.1, 0., 1.)); base = mix(base, vec3(.10, .072, .046), blotch*.12*vMat.y); base *= clamp(sheet.r/.80, .8, 1.15); // single hairs up close, the same amount as an even shadow from further off
    vec3 cell = floor(vRest*vec3(950., 480., 950.)); float hair = 1. - smoothstep(.12, .72, sheet.r), one = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72)))*43758.5), close = 1. - smoothstep(.0005, .0017, length(dx) + length(dy)); hair = mix(hair*.85, smoothstep(one - .12, one + .12, hair*1.05), close*.75);
    base = mix(base, vec3(.026, .017, .011) + base*.08, hair); } else base *= sheet.r*sheet.r*1.9; }
  else if (vTint.a > .2) { metal = .7; float worn = smoothstep(1.10, 1.24, shd); base = base*1.15*clamp(shd*shd, .4, 1.15) + worn*vec3(.075, .072, .068); mud *= .5; }
  base = mix(base, vec3(.09, .064, .039)*(.6 + .5*shd), mud);
  Surf s = surf(); s.ao = max(sheet.b, vMat.x > .94 ? .78 : .5)*vMat.z; s.rough = mix(vMat.x, .97, mud); s.metal = metal*(1. - mud); s.col = base*mix(.55, 1., s.ao); s.aoSpec = s.ao*(vMat.x < .86 ? .65 : 1.); s.GN = G;
  { vec3 q0 = dFdx(wP), q1 = -dFdy(wP); vec2 c = dFdx(UV), d = -dFdy(UV); vec3 q1p = cross(q1,G), q0p = cross(G,q0), T = q1p*c.x+q0p*d.x, B = q1p*c.y+q0p*d.y; float dt = max(dot(T,T),dot(B,B)), sc = dt == 0. ? 0. : inversesqrt(dt); vec3 n = texture(tBump, vec3(UV, vSteel)).xyz*2.-1.; n.xy *= 1.15; s.N = normalize(T*sc*n.x + B*sc*n.y + G*n.z); }
  if (vMat.x > .94) s.N = normalize(mix(G, s.N, .4 - .3*thigh)); // pleats look like stripes in a low sun
  if (fine > 0.) { float h = weave(u)*.00016*fine; vec3 sx = -dFdx(wP), sy = -dFdy(wP), r1 = cross(sy, s.N), r2 = cross(s.N, sx); float det = dot(sx, r1); vec3 g = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2); s.N = normalize(abs(det)*s.N - g); }
  vec3 k = max(abs(dFdx(wN)), abs(dFdy(wN))); ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, max(max(k.x,k.y),k.z)), wP, CAMERA_POSITION_WORLD, false));
}
