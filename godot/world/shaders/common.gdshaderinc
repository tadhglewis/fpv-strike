// The light: sun, sky and lamps on rough or shiny surfaces (GGX), haze, cloud shade and soft shadows.
// Everything is drawn "unshaded" as far as Godot knows, so its own light, fog and tone curves never touch the picture.
uniform sampler2D tEnv : filter_linear, repeat_disable; uniform sampler2D tShadow : filter_nearest, repeat_disable; global uniform highp mat4 shadowM; uniform vec2 shadowPx; uniform vec3 sunDir; uniform vec3 sunCol;
uniform float fill; uniform float skyBack; uniform float fogDensity; uniform vec3 fogColor; global uniform highp vec4 uEye; global uniform highp float uTime; uniform vec2 uWind; global uniform highp vec2 uLook;
global uniform highp vec4 uFlash0; global uniform highp vec4 uFlash1; // two blasts lighting up what is round them: where, and how bright
const float RPI = .3183098861837907;

// Godot bends every colour through two fixed curves on its way into the buffer. This is the exact opposite, so what comes out of here is what gets stored.
vec3 out3(vec3 x){ highp vec3 y = pow((max(x, 0.)+.055)/1.055, vec3(2.4)); highp vec3 r = .795743-3.2754022*y; // half of q, and p/3 below
  const highp float P = -.541044; highp vec3 h = r*.5, D = h*h + P*P*P; highp vec3 t;
  for (int i=0;i<3;i++) { if (D[i] > 0.) { highp float u = pow(max(-h[i]+sqrt(D[i]), 1e-12), 1./3.); t[i] = u - P/u; } else t[i] = 2.*sqrt(-P)*cos(acos(clamp(-h[i]/sqrt(-P*P*P), -1., 1.))/3.); }
  highp vec3 a = t-.7447934; for (int k=0;k<2;k++) a -= (a*(a*(a*.305306011+.682171111)+.012522878)-y)/(a*(a*.915918033+1.364342222)+.012522878); return max(a, 0.); }
vec3 s2l(vec3 c){ return mix(c*.0773993808, pow(c*.9478672986+.0521327014, vec3(2.4)), step(.04045, c)); }
vec4 tex_s(sampler2D t, vec2 u){ vec4 c = texture(t, u); c.rgb = s2l(c.rgb); return c; }
vec3 eyeAt(vec3 cam){ return uEye.w > .5 ? uEye.xyz : cam; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
vec3 groundTint(vec2 p){ return mix(vec3(.74,.84,.68), vec3(1.24,1.12,.96), vn(p*.013)*.6+vn(p*.0031)*.4)*(.82+.36*vn(p*.09)); }

// Reflections, from the blurred sheet maps/sky.gd makes
vec3 sheet_uv(vec3 d, float mip){ vec3 a = abs(d); float face = a.x > a.z ? (a.x > a.y ? (d.x > 0. ? 0. : 3.) : (d.y > 0. ? 1. : 4.)) : (a.z > a.y ? (d.z > 0. ? 2. : 5.) : (d.y > 0. ? 1. : 4.));
  vec2 uv = face == 0. ? vec2(d.z,d.y)/a.x : face == 1. ? vec2(-d.x,-d.z)/a.y : face == 2. ? vec2(-d.x,d.y)/a.z : face == 3. ? vec2(-d.z,d.y)/a.x : face == 4. ? vec2(-d.x,d.z)/a.y : d.xy/a.z; uv = .5*(uv+1.);
  float fi = max(4.-mip, 0.); mip = max(mip, 4.); float s = exp2(mip); uv = uv*(s-2.)+1.; if (face > 2.) { uv.y += s; face -= 3.; } uv.x += face*s + fi*48.; uv.y += 4.*(512.-s); return textureLod(tEnv, uv/vec2(1536.,2048.), 0.).rgb; }
vec3 env(vec3 d, float r){ float m = r >= .8 ? (1.-r)/.2-2. : r >= .4 ? (.8-r)*3./.4-1. : r >= .305 ? (.4-r)/.095+2. : r >= .21 ? (.305-r)/.095+3. : -2.*log2(1.16*r); m = clamp(m, -2., 9.); float f = fract(m), i = floor(m); vec3 c = sheet_uv(d, i); return f == 0. ? c : mix(c, sheet_uv(d, i+1.), f); }

float skyN(vec2 p){ return vn(p); }
float cloudShade(vec3 w){ if (fogDensity > .0005) return 1.; vec2 p = w.xz/430. + 3.7; float n = skyN(p)*.6 + skyN(p*2.3+9.)*.27 + skyN(p*5.1+4.)*.13; return mix(.38, 1., smoothstep(.70, .57, n)); }
vec3 haze(vec3 c, vec3 P, vec3 cam, bool plain){ vec3 v = P-cam; float fd = length(v); vec3 d = v/max(fd, 1e-3); float od = fogDensity*fd*exp(-max(cam.y + v.y*.5 - 30., 0.)/420.); vec3 ff = 1. - exp(-(od*od + od*.22)*vec3(.84, 1., 1.2));
  if (max(ff.b, 0.) < .0005) return c; return mix(c, plain ? fogColor : env(normalize(vec3(d.x, max(d.y, 0.) + .05, d.z)), .3)*skyBack, ff); }

// The first number is whole 1024ths: rounded back to one, or at some depths it is half a step out and stripes a roof with shade that is not there
float sTap(vec2 u, float z){ vec2 e = textureLod(tShadow, u, 0.).rg; return step(z, (floor(e.r*1024.+.5) + e.g)/1024.); }
float shadowAt(vec3 P, vec3 N){ vec3 s = (shadowM*vec4(P + N*.06, 1.)).xyz; if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1. || s.z > 1.) return 1.; float z = s.z - .0004; vec2 d = shadowPx, uv = vec2(s.x, 1.-s.y), f = fract(uv/d+.5); uv -= f*d;
  float a = sTap(uv,z)+sTap(uv+vec2(d.x,0.),z)+sTap(uv+vec2(0.,d.y),z)+sTap(uv+d,z);
  a += mix(sTap(uv+vec2(-d.x,0.),z), sTap(uv+vec2(2.*d.x,0.),z), f.x)+mix(sTap(uv+vec2(-d.x,d.y),z), sTap(uv+vec2(2.*d.x,d.y),z), f.x)+mix(sTap(uv+vec2(0.,-d.y),z), sTap(uv+vec2(0.,2.*d.y),z), f.y)+mix(sTap(uv+vec2(d.x,-d.y),z), sTap(uv+vec2(d.x,2.*d.y),z), f.y);
  a += mix(mix(sTap(uv-d,z), sTap(uv+vec2(2.*d.x,-d.y),z), f.x), mix(sTap(uv+vec2(-d.x,2.*d.y),z), sTap(uv+2.*d,z), f.x), f.y); return a/9.; }

vec3 fres(vec3 f0, float c){ float k = exp2((-5.55473*c - 6.98316)*c); return f0*(1.-k) + k; }
float ggx(float a, float nl, float nv, float nh){ float a2 = a*a, gv = nl*sqrt(a2+(1.-a2)*nv*nv), gl = nv*sqrt(a2+(1.-a2)*nl*nl), d = nh*nh*(a2-1.)+1.; return .5/max(gv+gl, 1e-6)*RPI*a2/(d*d); }
vec2 dfg(float nv, float r){ vec4 q = r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a = min(q.x*q.x, exp2(-9.28*nv))*q.x+q.y; return vec2(-1.04,1.04)*a+q.zw; }

struct Surf { vec3 col; vec3 N; vec3 GN; float rough; float metal; float ao; float aoSpec; float sheen; float baked; vec3 glow; float coat; float coatRough; float leaf; float lit; };
Surf surf(){ return Surf(vec3(1.), vec3(0.,1.,0.), vec3(0.,1.,0.), 1., 0., 1., -1., 1., 1., vec3(0.), 0., 0., 0., 1.); }
vec3 flash(vec4 F, Surf s, vec3 P, vec3 V, vec3 dc, vec3 f0, float r, float nv){ vec3 l = F.xyz-P; float d2 = dot(l,l); if (F.w <= 0. || d2 > 8100.) return vec3(0.); l *= inversesqrt(d2); float nl = clamp(dot(s.N,l),0.,1.), w = clamp(1.-d2*d2/65610000.,0.,1.); vec3 H = normalize(l+V), Li = nl*vec3(1.,.552,.2541)*F.w*w*w/max(d2,.01); return Li*(RPI*dc + fres(f0, clamp(dot(V,H),0.,1.))*ggx(r*r, nl, nv, clamp(dot(s.N,H),0.,1.))); }
vec3 shade(Surf s, vec3 P, vec3 cam, float curve){
  vec3 V = normalize(cam-P), dc = s.col*(1.-s.metal), f0 = mix(vec3(.04), s.col, s.metal)*s.sheen; float r = min(max(s.rough, .0525)+curve, 1.), nv = clamp(dot(s.N,V), 0., 1.), nl = clamp(dot(s.N,sunDir), 0., 1.);
  vec3 L = sunCol*cloudShade(P); if (s.lit > .5) L *= shadowAt(P, s.GN); vec3 H = normalize(sunDir+V); float nh = clamp(dot(s.N,H), 0., 1.), vh = clamp(dot(V,H), 0., 1.);
  vec3 dd = nl*L*RPI*dc, ds = nl > 0. ? nl*L*fres(f0, vh)*ggx(r*r, nl, nv, nh) : vec3(0.);
  vec3 irr = env(s.N, 1.)*fill, R = normalize(mix(reflect(-V, s.N), s.N, r*r)), rad = env(R, r)*fill; vec2 ab = dfg(nv, r); vec3 ss = f0*ab.x+ab.y; float Ess = ab.x+ab.y, Ems = 1.-Ess; vec3 Fa = f0+(1.-f0)*.047619, ms = ss*Fa/(1.-Ems*Fa)*Ems, tot = ss+ms;
  vec3 id = dc*(1.-max(max(tot.r,tot.g),tot.b))*irr, is = rad*ss+ms*irr;
  if (s.leaf > .5) { is *= .3; ds *= .45; float back = max(0., dot(-s.N, sunDir)), fwd = pow(max(0., dot(-V, sunDir)), 4.); dd += s.col*RPI*L*vec3(1.25,1.2,.42)*(.16+.75*back+1.5*fwd); }
  id *= s.ao; is *= s.aoSpec >= 0. ? s.aoSpec : clamp(pow(nv+s.ao, exp2(-16.*r-1.))-1.+s.ao, 0., 1.); dd *= s.baked; ds *= s.baked; vec3 c = dd+ds+id+is+s.glow + flash(uFlash0,s,P,V,dc,f0,r,nv) + flash(uFlash1,s,P,V,dc,f0,r,nv);
  if (s.coat > 0.) { float cr = min(max(s.coatRough, .0525)+curve, 1.), cv = clamp(dot(s.GN,V), 0., 1.), cl = clamp(dot(s.GN,sunDir), 0., 1.); vec2 cb = dfg(cv, cr); vec3 cs = cl > 0. ? cl*L*fres(vec3(.04), vh)*ggx(cr*cr, cl, cv, clamp(dot(s.GN,H),0.,1.)) : vec3(0.); cs += env(normalize(mix(reflect(-V, s.GN), s.GN, cr*cr)), cr)*fill*(.04*cb.x+cb.y)*s.ao; c = c*(1.-s.coat*fres(vec3(.04), cv))+cs*s.coat; }
  return c; }
