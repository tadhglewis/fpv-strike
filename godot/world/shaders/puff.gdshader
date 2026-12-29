shader_type spatial;
render_mode unshaded, cull_disabled, blend_mix, depth_draw_never, skip_vertex_transform;
#include "res://world/shaders/common.gdshaderinc"
// Smoke, dust, fire and sparks. A small picture says how each was thrown, another in what order to draw them.
uniform sampler2D map : filter_linear_mipmap, repeat_enable; uniform vec3 amb;
varying vec2 vQ; varying vec2 vT; varying vec4 vC; varying float vH; varying float vD; varying vec3 vS;
uniform highp sampler2D uDat : filter_nearest, repeat_disable; uniform highp sampler2D uOrder : filter_nearest, repeat_disable; uniform highp float uNow; uniform vec2 uDrift;
vec4 px(int i){ return texelFetch(uDat, ivec2(i%192, i/192), 0); }
void vertex(){ int id = int(mod(texelFetch(uOrder, ivec2(INSTANCE_ID%64, INSTANCE_ID/64), 0).r, 4096.))*6; highp vec4 A = px(id), B = px(id+1), C = px(id+2), Q = px(id+4), F = px(id+5); vec4 a2 = px(id+3);
  highp float age = uNow-A.w, life = B.w, T = uNow-F.y, D = Q.y; float t = clamp(age/life, 0., 1.), str = F.x; highp vec3 u = vec3(uDrift.x, 0., uDrift.y)*(str > 0. ? 0. : 1.), pos, vel;
  if (D < 1e-5) { pos = A.xyz + B.xyz*T - vec3(0.,.5*Q.z*T*T,0.); vel = B.xyz - vec3(0.,Q.z*T,0.); } else { float e = exp(-D*T); u.y = -Q.z/D; pos = A.xyz + u*T + (B.xyz-u)*(1.-e)/D; vel = u + (B.xyz-u)*e; }
  float size = age >= life ? 0. : C.x + (C.y-C.x)*(1.-pow(1.-t, 2.2)), rot = C.z + C.w*age, hot = Q.x*pow(1.-t, life > 1. ? 6. : 1.3), tile = Q.w; a2.a *= (life > 1. ? min(1., t*9.) : 1.)*pow(1.-t, life > 3. ? 1.1 : .8);
  vec4 mv = VIEW_MATRIX*vec4(pos,1.); float c = cos(rot), s = sin(rot); vec2 p = VERTEX.xy;
  if (str > 0.) { vec3 vv = (VIEW_MATRIX*vec4(vel,0.)).xyz; vec2 d = normalize(vv.xy+vec2(1e-4)), n = vec2(-d.y,d.x); if (age < life) mv.xyz += vv*p.x*str + vec3(n*p.y*max(size, -mv.z*.0026/abs(PROJECTION_MATRIX[1][1])),0.); } else mv.xy += mat2(vec2(c,s),vec2(-s,c))*p*size; // never thinner than a pixel or so, or distant fire would vanish
  vQ = p*2.; vT = (p + .5 + vec2(mod(tile,2.), floor(tile/2.)))*.5; vC = a2; vH = hot; vD = -mv.z; vec3 sv = (VIEW_MATRIX*vec4(sunDir,0.)).xyz; sv.xy = mat2(vec2(c,-s),vec2(s,c))*sv.xy; vS = sv; VERTEX = mv.xyz; }
void fragment(){ vec4 t = texture(map, vT); float near = smoothstep(.15,1.6,vD), a = t.a*vC.a*near; if (a < .003) discard; vec3 N = normalize(vec3(t.xy*2.-1., .75));
  vec3 lit = vC.rgb*(sunCol*(.08+.22*max(0.,dot(N,normalize(vS)))) + amb)*(.55+.7*t.z); lit = mix(lit, fogColor, 1.-exp(-fogDensity*fogDensity*vD*vD));
  float h = clamp(abs(vH)*(2.*t.z*t.z+.12)*(1.15-.45*length(vQ)),0.,3.); vec3 fire = (vec3(1.,.22,.03)*h*h*3.4 + vec3(1.,.62,.22)*pow(max(h-.55,0.),2.)*26.)*t.a*min(1.,vC.a*1.6)*near; vec3 col = lit*a*(1.-min(1.,h*h*.8)) + fire; float al = a*(1.-min(.85,h*.6));
  if (vH < 0.) { float c = exp(-dot(vQ,vQ)*3.5)*vC.a; col = (vC.rgb*9.+vec3(3.)*c)*c; al = 0.; }
  al = max(al, .004); ALBEDO = out3(col/al); ALPHA = al; } // adds light and covers what is behind in one go
