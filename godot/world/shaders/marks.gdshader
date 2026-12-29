shader_type spatial;
render_mode unshaded, cull_disabled, blend_mix, depth_draw_never, skip_vertex_transform;
#include "res://world/shaders/common.gdshaderinc"
// Tyre and track marks. CUSTOM0: across, along, kind + how hard the ground is, strength. CUSTOM1: which way the ground faces, and its number, so that the oldest fade before they are used again.
uniform float uHead = 0.;
varying vec4 vK; varying vec2 vG; varying float vF; varying vec3 wP; varying vec3 wN;
void vertex(){ wP = VERTEX; wN = CUSTOM1.xyz; vK = CUSTOM0; vF = smoothstep(9000., 8300., uHead - CUSTOM1.w); vG = VERTEX.xz; vec3 mv = (VIEW_MATRIX*vec4(VERTEX,1.)).xyz; float d = length(mv); VERTEX = mv*(1. - .002 - .03/max(d,1.)); } // pulled towards the eye, more so far off where the ground is drawn more coarsely
void fragment(){
  float u = vK.x, v = vK.y, kind = floor(vK.z + .01), hard = fract(vK.z)*2., au = abs(u), n = vn(vG*5.)*.6 + vn(vG*17.)*.4, fw = fwidth(v), near = 1.-smoothstep(.04,.16,fw), mH;
  float edge = 1.-smoothstep(.72,1.,au + (n-.5)*.35), pat; vec3 c; float a;
  if (kind < .5) { float w = fract(v/.13 + (u > 0. ? u : -u)*.9); pat = smoothstep(.2,.35,w)*smoothstep(.85,.7,w); pat = mix(pat, 1., smoothstep(.12,0.,au)); }
  else { float w = fract(v/.165); pat = smoothstep(.12,.24,w)*smoothstep(.72,.6,w); }
  pat = mix(.55, pat, near);
  if (kind > 1.5) { // bare steel dragged along
    float st = vn(vec2(u*17., v*.8))*.6 + vn(vec2(u*43., v*1.7))*.4; vec3 cut = mix(vec3(.03), vec3(.25,.24,.225), smoothstep(.45,.62,st)); c = mix(vec3(.05,.036,.024)*(.7+.6*n), cut, hard); a = edge*mix(.9, .25+.6*smoothstep(.42,.6,st), hard); mH = mix(-(1.-u*u)*.09, 0., hard);
  } else { c = mix(vec3(.066,.049,.032)*(.72+.55*n), vec3(.105,.085,.062)*(.8+.4*n), hard); a = edge*mix(.46+.42*pat, .15+.7*pat*smoothstep(.25,.6,n), hard); mH = (pat*.018 - (1.-u*u)*.03)*(1.-hard); }
  vec3 G = normalize(wN), px = -dFdx(wP), py = -dFdy(wP), r1 = cross(py, G), r2 = cross(G, px); float det = dot(px, r1); vec3 g = sign(det)*(dFdx(mH)*r1 + dFdy(mH)*r2);
  Surf s = surf(); s.col = c; s.GN = G; s.N = normalize(abs(det)*G + g*(1.-smoothstep(.05,.3,fw))); vec3 q = max(abs(dFdx(wN)), abs(dFdy(wN)));
  ALBEDO = out3(haze(shade(s, wP, CAMERA_POSITION_WORLD, max(max(q.x,q.y),q.z)), wP, CAMERA_POSITION_WORLD, false)); ALPHA = clamp(a*vK.w*vF, 0., .93); }
