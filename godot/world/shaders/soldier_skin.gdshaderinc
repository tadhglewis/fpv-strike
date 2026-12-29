// Bends a soldier. Each point hangs on up to four bones; a bone's fixed part is in `bind` (with the column of its joint in the last vector), and the joint's turn and place of the moment are in the man's row of tSkin.
// CUSTOM0 holds whole numbers of two or three bytes: bones, their weights, then the fourth of each. CUSTOM1: how light it is there, which colour, and whether it casts no shadow.
uniform highp sampler2D tSkin : filter_nearest, repeat_disable; uniform vec4 bind[212];
// `man` is what comes with the instance: x is his row plus one, or 0 for what is not bent (a weapon lying by itself, in the colours of y)
ivec3 parts(float x){ int i = int(x+.5); return ivec3(i & 255, (i >> 8) & 255, i >> 16); }
vec3 spin(vec4 q, vec3 v){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void hang(int y, int bone, int weight, vec4 v, vec3 m, inout vec3 P, inout vec3 N){ int b = bone*4, d = int(bind[b+3].x+.5); float w = float(weight)/255.; vec4 q = texelFetch(tSkin, ivec2(d, y), 0), t = texelFetch(tSkin, ivec2(d+1, y), 0), x = bind[b], u = bind[b+1], z = bind[b+2];
  P += w*(spin(q, vec3(dot(x,v), dot(u,v), dot(z,v)))*t.w + t.xyz); N += w*spin(q, vec3(dot(x.xyz,m), dot(u.xyz,m), dot(z.xyz,m))); }
void bend(vec4 man, vec3 c, inout vec3 p, inout vec3 n){ if (man.x < .5) return; int y = int(man.x-.5); ivec3 b = parts(c.x), w = parts(c.y), l = parts(c.z); vec3 P = vec3(0.), N = vec3(0.); vec4 v = vec4(p, 1.);
  hang(y, b.x, w.x, v, n, P, N); if (w.y > 0) hang(y, b.y, w.y, v, n, P, N); if (w.z > 0) hang(y, b.z, w.z, v, n, P, N); if (l.y > 0) hang(y, l.x, l.y, v, n, P, N);
  p = P; n = N; }
