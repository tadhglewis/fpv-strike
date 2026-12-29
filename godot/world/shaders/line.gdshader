shader_type spatial;
render_mode unshaded, depth_draw_never;
#include "res://world/shaders/common.gdshaderinc"
uniform vec4 color; varying vec3 wP; void vertex(){ wP = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; }
void fragment(){ ALBEDO = out3(haze(color.rgb, wP, CAMERA_POSITION_WORLD, true)); ALPHA = color.a; }
