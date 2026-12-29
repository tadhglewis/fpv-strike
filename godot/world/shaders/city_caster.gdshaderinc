// What the shadow map sees of the tall blocks
uniform float near = 1.; uniform float far = 420.;
vec3 enc(vec3 x){ highp vec3 y = pow((x+.055)/1.055, vec3(2.4)), a = sqrt(y/.75); for (int k=0;k<5;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return a; }
#ifdef MOVING
uniform highp sampler2D tPiece : filter_nearest, repeat_disable;
vec3 turn(vec4 q, vec3 v){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
// One piece of a building coming down: still part of its storey, on its own, or gone
void place(int i, inout vec3 p, inout vec3 n){ highp vec4 a = texelFetch(tPiece, ivec2(i,0), 0); if (a.w < -1.5) { p = vec3(0., -900., 0.); return; } if (a.w < -.5) { vec4 q = texelFetch(tPiece, ivec2(i,1), 0); p = a.xyz + turn(q, p); n = turn(q, n); return; } int d = int(a.w+.5); vec4 q = texelFetch(tPiece, ivec2(d,3), 0); p = texelFetch(tPiece, ivec2(d,2), 0).xyz + turn(q, a.xyz + p); n = turn(q, n); }
#endif
varying float vZ;
void vertex(){ vec3 p = VERTEX, n = vec3(0.);
#ifdef MOVING
  place(int(UV2.x+.5), p, n);
#endif
  VERTEX = p; vZ = -(MODELVIEW_MATRIX*vec4(p,1.)).z; }
void fragment(){ float z = clamp((vZ-near)/(far-near), 0., 1.)*1024.; ALBEDO = enc(vec3(floor(z)/1024., fract(z), 0.)); }
