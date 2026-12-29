shader_type canvas_item;
#include "common.gdshaderinc"
uniform sampler2D tScene : filter_linear, repeat_disable; uniform sampler2D tNear : filter_nearest, repeat_disable; uniform sampler2D tAo : filter_linear, repeat_disable; uniform float exposure; uniform float shutter; uniform mat4 reproj; uniform vec2 lens2;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
vec3 g(vec2 u){ float a = textureLod(tAo,u,0.).r; vec3 c = max(textureLod(tScene,u,0.).rgb, 0.); return min(c*mix(vec3(a), vec3(1.), .12+.1*c/(c+.4)), vec3(400.)); }
void fragment(){ vec2 v = UV; vec3 c = g(v); if (shutter > 0.) { float z = zAt(codeAt(tNear, v)); vec2 n = vec2(v.x*2.-1., 1.-v.y*2.); vec4 q = reproj*vec4(vec3(n*lens2, -1.)*z, 1.); vec2 was = q.xy/q.w; vec2 m = (v-vec2(was.x*.5+.5, .5-was.y*.5))*shutter; m *= min(1., .05/max(length(m),1e-5)); m *= smoothstep(.7,1.2,z);
    if (length(m/px) > .8) { float j = ign(FRAGCOORD.xy)-.5, w = 1.; for (int i=1;i<8;i++){ vec2 s = v+m*((float(i)+j)/8.-.5); float k = step(.8,zAt(codeAt(tNear, s))); c += g(s)*k; w += k; } c /= w; } }
  COLOR = vec4(c*exposure*1.4,1.); }
