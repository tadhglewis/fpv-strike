shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled;
// A turning propeller far off: a plain dark tint, seen through
#include "res://world/shaders/common.gdshaderinc"
uniform vec3 color; uniform float opacity; varying vec3 wP; void vertex(){ wP = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; }
void fragment(){ ALBEDO = out3(haze(color, wP, CAMERA_POSITION_WORLD, true)); ALPHA = opacity; }
