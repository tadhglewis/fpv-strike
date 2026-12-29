// Wheels that turn and tracks that run, inside one mesh. CUSTOM0 says how a corner moves:
// wheels: axle y and z, 1 left or 2 right, radius. Tracks: how far the next link is in y and z, 3 left or 4 right, and how it leans there.
// tRoll has one pixel for each vehicle: metres rolled left and right, then how far each track is towards its next link, 0 to 1. The copy's own number says which pixel.
uniform highp sampler2D tRoll : filter_nearest, repeat_disable;
void rolled(vec4 c, float which, inout vec3 p, inout vec3 n){
  if (c.z < .5) return; highp vec4 roll = texelFetch(tRoll, ivec2(int(which+.5), 0), 0);
  if (c.z > 2.5) { float t = c.z < 3.5 ? roll.z : roll.w, k = cos(c.w), s = sin(c.w); p.yz += c.xy*t; n = vec3(n.x, mix(n.yz, vec2(n.y*k+n.z*s, n.z*k-n.y*s), t)); }
  else { float a = -(c.z < 1.5 ? roll.x : roll.y)/c.w, k = cos(a), s = sin(a); vec2 d = p.yz-c.xy; p.yz = c.xy+vec2(d.x*k-d.y*s, d.y*k+d.x*s); n = vec3(n.x, n.y*k-n.z*s, n.z*k+n.y*s); } // it turns about x, so the side of a wheel goes on facing out
}
