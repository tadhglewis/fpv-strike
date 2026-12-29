shader_type spatial;
render_mode unshaded, cull_disabled, skip_vertex_transform, depth_draw_never;
#include "res://world/shaders/common.gdshaderinc"
uniform sampler2D tSky : filter_linear, repeat_enable; uniform float skyFlip = 1.; varying vec3 vDir;
void vertex(){ vDir = VERTEX; VERTEX = mat3(VIEW_MATRIX)*VERTEX*4000.; }
void fragment(){ vec3 d = normalize(vDir); float v = asin(clamp(d.y,-1.,1.))*.31830989+.5; ALBEDO = out3(textureLod(tSky, vec2(atan(d.z,d.x)*.15915494+.5, mix(v, 1.-v, skyFlip)), 0.).rgb*skyBack); }
