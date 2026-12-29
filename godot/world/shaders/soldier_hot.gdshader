// A soldier in the thermal picture: white, glowing, lit by the sun alone, with no haze and no cloud
shader_type spatial;
render_mode unshaded, cull_back;
#include "res://world/shaders/common.gdshaderinc"
#include "res://world/shaders/soldier_skin.gdshaderinc"
varying vec3 wP; varying vec3 wN;
void vertex(){ vec3 p = VERTEX, n = NORMAL; bend(INSTANCE_CUSTOM, CUSTOM0.xyz, p, n); VERTEX = p; NORMAL = n; wP = (MODEL_MATRIX*vec4(p,1.)).xyz; wN = normalize(mat3(MODEL_MATRIX)*n); }
void fragment(){ vec3 G = normalize(wN); ALBEDO = out3(clamp(dot(G,sunDir), 0., 1.)*sunCol*shadowAt(wP, G)*RPI + 2.6); }
