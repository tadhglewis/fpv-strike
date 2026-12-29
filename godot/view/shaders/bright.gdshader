shader_type canvas_item;
#include "common.gdshaderinc"
uniform sampler2D t : filter_linear, repeat_disable;
void fragment(){ vec3 c = textureLod(t, UV, 0.).rgb; float v = dot(c, vec3(.2126729,.7151522,.0721750)); COLOR = vec4(c, 1.)*smoothstep(3.5, 3.51, v); }
