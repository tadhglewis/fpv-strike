shader_type canvas_item;
#include "common.gdshaderinc"
uniform sampler2D t : filter_linear, repeat_disable; uniform sampler2D b1 : filter_linear, repeat_disable; uniform sampler2D b2 : filter_linear, repeat_disable; uniform sampler2D b3 : filter_linear, repeat_disable; uniform sampler2D b4 : filter_linear, repeat_disable; uniform sampler2D b5 : filter_linear, repeat_disable; uniform float on = 1.;
float lf(float f){ return mix(f, 1.2-f, .6); }
vec3 bloom(vec2 u){ return .14*.42*(/* the glow's own alpha */ lf(1.)*textureLod(b1,u,0.).rgb+lf(.8)*textureLod(b2,u,0.).rgb+lf(.6)*textureLod(b3,u,0.).rgb+lf(.4)*textureLod(b4,u,0.).rgb+lf(.2)*textureLod(b5,u,0.).rgb); }
vec3 g(vec2 u, vec3 B){ vec3 c = max(textureLod(t,u,0.).rgb+B, 0.); return c/(1.+max(c.r,max(c.g,c.b))); }
float L(vec3 c){ return sqrt(dot(c, vec3(.299,.587,.114))); }
void fragment(){ vec2 v = UV; vec3 B = bloom(v); // the glow barely changes over a few pixels
#define l(x, y) L(g(v+vec2(x,-(y))*px, B))
#define pair(u, a) (.5*(L(g(u,B))+L(g((u)+(a),B))))
  vec3 c = g(v,B); float m = L(c), n = l(0.,1.), s = l(0.,-1.), e = l(1.,0.), w = l(-1.,0.), hi = max(m,max(max(n,s),max(e,w))), lo = min(m,min(min(n,s),min(e,w))), range = hi-lo; COLOR = vec4(c,1.);
  if (on > .5 && range >= max(.045, hi*.14)) {
    float ne = l(1.,1.), nw = l(-1.,1.), se = l(1.,-1.), sw = l(-1.,-1.), hz = abs(nw+sw-2.*w)+2.*abs(n+s-2.*m)+abs(ne+se-2.*e), vt = abs(nw+ne-2.*n)+2.*abs(w+e-2.*m)+abs(sw+se-2.*s); bool flat_ = hz >= vt;
    float a = flat_ ? s : w, b = flat_ ? n : e, ga = abs(a-m), gb = abs(b-m); vec2 across = (flat_ ? vec2(0.,-px.y) : vec2(px.x,0.))*(ga >= gb ? -1. : 1.), along = flat_ ? vec2(px.x,0.) : vec2(0.,-px.y);
    float mid = .5*(m+(ga >= gb ? a : b)), stop = .25*max(ga,gb), d1 = 1., d2 = 1., e1 = 0., e2 = 0.; bool f1 = false, f2 = false;
    for (int i=0;i<9;i++) { float k = i<4 ? 1. : i<7 ? 2. : 5.; if (!f1) { e1 = pair(v-along*d1, across)-mid; f1 = abs(e1) >= stop; if (!f1) d1 += k; } if (!f2) { e2 = pair(v+along*d2, across)-mid; f2 = abs(e2) >= stop; if (!f2) d2 += k; } if (f1 && f2) break; }
    if (!(f1 && f2 && (e1 < 0.) == (e2 < 0.))) { bool near1 = d1 < d2; float move = ((near1 ? e1 : e2) < 0.) != (m-mid < 0.) ? .5-min(d1,d2)/(d1+d2) : 0.; COLOR = vec4(mix(c, g(v+across,B), move),1.); } } }
