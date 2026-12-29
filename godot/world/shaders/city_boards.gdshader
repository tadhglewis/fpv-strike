shader_type spatial;
render_mode unshaded, cull_back, blend_mix, depth_draw_never;
#include "res://world/shaders/common.gdshaderinc"
// Names over shops and numbers on houses
uniform sampler2D tMap : filter_linear_mipmap_anisotropic, repeat_disable; varying vec3 vW; varying vec3 vN; varying vec2 vU; varying vec3 vI;
void vertex(){ vW = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; vN = mat3(MODEL_MATRIX)*vec3(0.,0.,1.); vU = INSTANCE_CUSTOM.xy + vec2(UV.x, 1.-UV.y)*INSTANCE_CUSTOM.zw; vI = pow(COLOR.rgb, vec3(2.2)); vec3 e = (VIEW_MATRIX*vec4(vW,1.)).xyz; POSITION = PROJECTION_MATRIX*vec4(e*(1.-.0012-.006/max(length(e),1.)), 1.); }
void fragment(){ vec4 c = tex_s(tMap, vU); Surf s = surf(); s.col = c.rgb*vI; s.N = normalize(vN); s.GN = s.N; s.rough = .6; ALBEDO = out3(haze(shade(s, vW, CAMERA_POSITION_WORLD, 0.), vW, CAMERA_POSITION_WORLD, false)); ALPHA = c.a; }
