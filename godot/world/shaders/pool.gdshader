shader_type spatial;
render_mode unshaded, cull_disabled, blend_mul, depth_draw_never;
#include "res://world/shaders/common.gdshaderinc"
// A patch of light on the ground: brightens what is already drawn there
uniform sampler2D tHeight : filter_nearest, repeat_disable; uniform vec3 tone; uniform float uRound; varying vec2 vS;
float hAt(vec2 p){ p += 1024.; vec2 f = fract(p); ivec2 i = ivec2(clamp(floor(p), vec2(0.), vec2(2047.))); return mix(mix(texelFetch(tHeight,i,0).r, texelFetch(tHeight,i+ivec2(1,0),0).r, f.x), mix(texelFetch(tHeight,i+ivec2(0,1),0).r, texelFetch(tHeight,i+ivec2(1,1),0).r, f.x), f.y); }
void vertex(){ vS = vec2(VERTEX.x*2., .5-VERTEX.z); vec3 p = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; VERTEX.y += hAt(p.xz) + .3; }
void fragment(){ float a; if (uRound > .5) a = pow(max(0., 1.-length(vec2(vS.x, vS.y*2.-1.))), 1.6); else { float y = vS.y, w = .16+.8*y, l = (vS.x+.12)/w, r = (vS.x-.12)/w; a = (exp(-l*l*3.2)+exp(-r*r*3.2))*smoothstep(0.,.1,y)*pow(max(1.-y,0.),1.5)*smoothstep(1.,.8,abs(vS.x)); } ALBEDO = out3(1.+tone*a); }
