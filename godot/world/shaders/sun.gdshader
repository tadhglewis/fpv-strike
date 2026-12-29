shader_type spatial;
render_mode unshaded, cull_disabled, blend_add, depth_draw_never;
#include "res://world/shaders/common.gdshaderinc"
uniform vec3 c;
void fragment(){ float r = length(UV*2.-1.), k = smoothstep(.034,.046,r); k = (1.-k)*26.+.11*exp(-r*7.)*(1.-smoothstep(.5,1.,r))+.010/(r*r+.006)*(1.-smoothstep(.4,1.,r)); vec3 x = c*k*8.; ALBEDO = x.g > .0008 ? out3(x) : vec3(0.); ALPHA = .125; /* small, so the distance hidden in the alpha stays exact */ }
