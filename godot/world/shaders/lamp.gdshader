shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, skip_vertex_transform;
#include "res://world/shaders/common.gdshaderinc"
// Headlights, tail lights and flames as seen from far off: a hot spot with a glow round it
uniform float px = 700.; varying vec3 vT;
void vertex(){ vec4 p = VIEW_MATRIX*vec4(VERTEX,1.); float s = px*UV.x*abs(PROJECTION_MATRIX[1][1])/max(1.,-p.z); vT = COLOR.rgb*16.*min(1.,s/3.); POINT_SIZE = clamp(s,3.,420.); p.z += .5; VERTEX = p.xyz; }
void fragment(){ float r = length(POINT_COORD-.5)*2.; ALBEDO = out3(vT*(exp(-r*r*14.)+.12*max(0.,1.-r))); }
