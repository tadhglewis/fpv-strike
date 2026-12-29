// Soldiers as the shadow map sees them. They cast from their far side, which keeps lit faces clean.
shader_type spatial;
render_mode unshaded, cull_front;
#include "res://world/shaders/soldier_skin.gdshaderinc"
uniform float near = 1.; uniform float far = 420.; varying float vZ;
vec3 enc(vec3 x){ highp vec3 y = pow((x+.055)/1.055, vec3(2.4)), a = sqrt(y/.75); for (int k=0;k<5;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return a; }
void vertex(){ vec3 p = VERTEX, n = NORMAL; bend(INSTANCE_CUSTOM, CUSTOM0.xyz, p, n); VERTEX = CUSTOM1.x > 65535.5 ? vec3(0.) : p; vZ = -(MODELVIEW_MATRIX*vec4(VERTEX,1.)).z; }
void fragment(){ float z = clamp((vZ-near)/(far-near), 0., 1.)*1024.; ALBEDO = enc(vec3(floor(z)/1024., fract(z), 0.)); }
