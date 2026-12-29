shader_type canvas_item;
#include "common.gdshaderinc"
uniform sampler2D t : filter_linear, repeat_disable; uniform vec2 dir; uniform int R;
void fragment(){ float r = float(R), w0 = .39894/r, w = w0; vec3 s = textureLod(t, UV, 0.).rgb*w0; for (int i=1;i<R;i++){ float x = float(i), k = .39894*exp(-.5*x*x/(r*r))/r; vec2 o = dir*x; s += (textureLod(t, UV+o, 0.).rgb+textureLod(t, UV-o, 0.).rgb)*k; w += 2.*k; } COLOR = vec4(s/w, 1.); }
