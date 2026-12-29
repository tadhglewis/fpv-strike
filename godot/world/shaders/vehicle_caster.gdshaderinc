// What the shadow map sees of a vehicle: caster.gdshaderinc, with wheels and tracks that move
#include "res://world/shaders/roll.gdshaderinc"
uniform float near = 1.; uniform float far = 420.; uniform float cut = 0.; uniform sampler2D tMap : filter_linear_mipmap, repeat_enable;
vec3 enc(vec3 x){ highp vec3 y = pow((x+.055)/1.055, vec3(2.4)), a = sqrt(y/.75); for (int k=0;k<5;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return a; }
varying float vZ;
void vertex(){ vec3 p = VERTEX, n = vec3(0.,1.,0.); rolled(CUSTOM0, INSTANCE_CUSTOM.x, p, n); VERTEX = p; vZ = -(MODELVIEW_MATRIX*vec4(p,1.)).z; }
void fragment(){
#ifdef CUT
  if (texture(tMap, UV).a < cut) discard;
#endif
  float z = clamp((vZ-near)/(far-near), 0., 1.)*1024.; ALBEDO = enc(vec3(floor(z)/1024., fract(z), 0.)); }
