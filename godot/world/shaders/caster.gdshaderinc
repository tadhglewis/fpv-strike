// What the shadow map sees: only how far away things are, split over two channels to keep every digit
uniform float near = 1.; uniform float far = 420.; uniform float cut = 0.; uniform sampler2D tMap : filter_linear_mipmap, repeat_enable; global uniform highp float uTime; uniform vec2 uWind; uniform float treeH = 0.; uniform float leafK = 0.;
vec3 enc(vec3 x){ highp vec3 y = pow((x+.055)/1.055, vec3(2.4)), a = sqrt(y/.75); for (int k=0;k<5;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return a; }
varying float vZ;
void vertex(){ if (treeH > 0.) { vec3 c = MODEL_MATRIX[3].xyz; float hh = max(0., VERTEX.y)/treeH, ph = uTime*1.3 + c.x*.21 + c.z*.17, w = length(uWind), sw = (sin(ph)+.5*sin(ph*2.3+1.))*hh*hh*.035*w; VERTEX.x += sw*treeH*.35; VERTEX.z += sw*treeH*.15; } vZ = -(MODELVIEW_MATRIX*vec4(VERTEX,1.)).z; }
void fragment(){
#ifdef CUT
  if (texture(tMap, UV).a < cut) discard;
#endif
  float z = clamp((vZ-near)/(far-near), 0., 1.)*1024.; ALBEDO = enc(vec3(floor(z)/1024., fract(z), 0.)); }
