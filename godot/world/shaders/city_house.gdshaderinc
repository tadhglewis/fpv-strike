#include "res://world/shaders/city_common.gdshaderinc"
// The modelled houses, their loose parts and what stands in the street: small squares of texture in a stack, tinted by the corners, which also carry how much sky they see and how dirty they are.
uniform sampler2DArray tSurf : filter_linear_mipmap_anisotropic, repeat_enable; uniform sampler2DArray tBump : filter_linear_mipmap_anisotropic, repeat_enable;
varying vec3 vW; varying vec3 vWN; varying vec3 vO; varying vec2 vU; varying vec4 vT; varying float vDirt; varying flat float vK; varying flat float vSlot; varying flat float vTough;
float hh(vec2 p){ p = fract(p*vec2(123.34,345.45)); p += dot(p,p+34.345); return fract(p.x*p.y); } float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
bool gone(int K, vec2 u, vec2 p, float dirt, float far){ if (K == 10) return texture(tSurf, vec3(u, 10.)).g < .25 - .12*clamp(far/40., 0., 1.); if (K == 14) return hn(p*2.3)*.45 + hn(p*7.)*.3 + hh(floor(p*42.))*.25 > dirt*1.1; return false; }
uniform sampler2D tStrip : filter_linear, repeat_disable; uniform vec4 uStrip;
vec4 across(vec3 p, vec3 R){ vec2 q = p.xz-uStrip.xy, a = uStrip.zw, n = vec2(-a.y, a.x); float own = dot(q, n), c = dot(R.xz, n), s = sign(c); if (abs(own) > 16. || abs(c) < .02 || own*s > -6.) return vec4(0.); float t = (s*9.5-own)/c; vec3 h = p+R*t; float u = dot(h.xz-uStrip.xy, a)/230.0, v = h.y/25.0; if (abs(u) > .5 || v > .99) return vec4(0.); vec4 k = textureLod(tStrip, vec2(.5-s*u, (clamp(v, .005, .985) + (s > 0. ? 0. : 1.))*.5), 0.); k.a *= smoothstep(.5, .47, abs(u)); return k; }
uniform sampler2D tSun : filter_nearest, repeat_disable; uniform highp mat4 uSunM; uniform float uSunOn = 0.;
float fTap(vec2 u, float z){ vec2 e = textureLod(tSun, u, 0.).rg; return step(z, (floor(e.r*1024.+.5) + e.g)/1024.); }
// Where the sun only grazes a surface, the test is lifted off it by as much as the smoothing reaches, or the surface would shade itself in ripples
#define FINE_DOT (1./(length(vec3(uSunM[0][0], uSunM[1][0], uSunM[2][0]))*2560.))
vec2 sunFine(vec3 p, vec3 n){ float g = clamp(dot(n, sunDir), 0., 1.); vec3 q = (uSunM*vec4(p + n*(.014 + FINE_DOT*2.5*sqrt(1.-g*g)*(1.-smoothstep(.12, .4, g))), 1.)).xyz; if (uSunOn < .5 || any(lessThan(q, vec3(.002))) || any(greaterThan(q, vec3(.998)))) return vec2(1., 0.); vec2 b = abs(q.xy-.5), d = vec2(1./2560.), uv = vec2(q.x, 1.-q.y), f = fract(uv/d+.5); uv -= f*d; float z = q.z - .00022;
  float a = fTap(uv,z)+fTap(uv+vec2(d.x,0.),z)+fTap(uv+vec2(0.,d.y),z)+fTap(uv+d,z);
  a += mix(fTap(uv+vec2(-d.x,0.),z), fTap(uv+vec2(2.*d.x,0.),z), f.x)+mix(fTap(uv+vec2(-d.x,d.y),z), fTap(uv+vec2(2.*d.x,d.y),z), f.x)+mix(fTap(uv+vec2(0.,-d.y),z), fTap(uv+vec2(0.,2.*d.y),z), f.y)+mix(fTap(uv+vec2(d.x,-d.y),z), fTap(uv+vec2(d.x,2.*d.y),z), f.y);
  a += mix(mix(fTap(uv-d,z), fTap(uv+vec2(2.*d.x,-d.y),z), f.x), mix(fTap(uv+vec2(-d.x,2.*d.y),z), fTap(uv+2.*d,z), f.x), f.y); return vec2(a/9., 1.-smoothstep(.43, .49, max(b.x, b.y))); }
// The coarse map, smoothed over four dots so that its own grid does not show; things within 90 cm are left to the fine one
float sunCoarse(vec3 P, vec3 N, float skip){ vec3 q = (shadowM*vec4(P + N*.06, 1.)).xyz; q.z -= .0001826 + skip; if (any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.)))) return 1.; q.y = 1.-q.y; vec2 t = q.xy/shadowPx - .5, f = fract(t), i = floor(t); vec2 a = (1.-f)*(1.-f)*(1.-f)/6., b = (4.-6.*f*f+3.*f*f*f)/6., d = f*f*f/6., k = 1.-a-b-d; vec4 wx = vec4(a.x,b.x,k.x,d.x), wy = vec4(a.y,b.y,k.y,d.y); float s = 0.; for (int y=0;y<4;y++) for (int x=0;x<4;x++) s += wx[x]*wy[y]*sTap((i + vec2(float(x),float(y)) - .5)*shadowPx, q.z); return s; }
uniform float uSlot = 0.;
// Three bytes kept as one whole number: only float attributes reach a shader complete in Godot's WebGL renderer
vec3 three(float v){ float b = floor(v/256.), c = floor(b/256.); return vec3(v-b*256., b-c*256., c); }
void vertex(){ vec3 n = (three(CUSTOM1.x)-128.)/127., mt = three(CUSTOM0.x); vW = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz; vWN = mat3(MODEL_MATRIX)*n; vO = VERTEX; vU = UV; vK = mt.x; vDirt = mt.y/255.; vTough = max(0., mt.z-200.); vSlot = uSlot;
#ifdef KIT
  // Parts shared by many houses take their two colours from the copy they are
  { vec2 t = floor((UV2+.5)*65535.+.5), h = floor(t/256.); vT = vec4(t.x-h.x*256., h.x, t.y-h.y*256., h.y)/255.; } vSlot = floor(COLOR.a*255.+.5); if (vT.r > 0. && vT.g == 0. && vT.b > 0.) vT.rgb = COLOR.rgb*vT.r; else if (vT.r == 0. && vT.g > 0.) vT.rgb = INSTANCE_CUSTOM.rgb*vT.g;
#else
  vT = COLOR;
#endif
#ifdef PAINT
  vec3 e = (VIEW_MATRIX*vec4(vW,1.)).xyz; POSITION = PROJECTION_MATRIX*vec4(e*(1.-.0015-.01/max(length(e),1.)), 1.); // lies on the ground without flickering
#endif
}
void fragment(){
#ifdef GLASS
  const bool GL = true;
#else
  const bool GL = false;
#endif
        int K = int(vK+.5); float dist = length(vW-CAMERA_POSITION_WORLD); 
#ifdef WHOLE
  bool dead = false; vec3 bk = vec3(0.);
#else
  bool dead = gone(K, vU, vO.xz, vDirt, dist);
        vec3 bk = broken(vSlot, vW, K, vTough); if (bk.x > .5 || bk.z > .5 && (K == 12 || GL) && fell(vW, vU)) dead = true;
#endif
        bool far = K > 14 && K < 18, old = K == 18; if (old) K = 1; if (far) K = K == 15 ? 1 : K == 16 ? 3 : 8; vec3 tint = pow(vT.rgb, vec3(2.2)), P = vec3(vU, K == 13 ? 0. : K == 14 ? 9. : float(K)), wn = normalize(vWN)*(FRONT_FACING || K == 10 ? 1. : -1.); vec4 bp = far ? vec4(.5,.5,.85,1.) : texture(tBump, P); float ao = vT.a, rough = bp.b, metal = 0.;
        float houseSun = 1.;
                // Looked up only where the answer can matter: not on what faces away from the sun, nor twice for what is in the shade already
        if (dot(wn, sunDir) < -.12) houseSun = 0.;
        else { vec2 fine = sunFine(vW, wn); houseSun = mix(1., fine.x, fine.y); if (houseSun > .004) houseSun = min(houseSun, sunCoarse(vW, wn, fine.y*.001)); }
        vec2 wall = abs(wn.x) > abs(wn.z) ? vW.zy : vW.xy; float up = wn.y;
        vec3 col = tint*(far ? (K == 3 ? textureLod(tSurf, vec3(.5,.5,3.), 8.).rgb : textureLod(tSurf, vec3(.5,.5,float(K)), 8.).rrr)*2. : K == 3 ? texture(tSurf, P).rgb*2. : texture(tSurf, P).rrr*2.);
        if (far && vDirt > .02) { // a wall some hundred metres off: frames round dark panes, smoothed over the size of a dot
          vec2 q = abs(fract(vU)-.5), e = fwidth(vU)*.7+.001, half2 = vec2(vDirt*.5, .29); float pane = (1.-smoothstep(half2.x-.05-e.x, half2.x-.05+e.x, q.x))*(1.-smoothstep(half2.y-.03-e.y, half2.y-.03+e.y, q.y)), frame = (1.-smoothstep(half2.x+.05-e.x, half2.x+.05+e.x, q.x))*(1.-smoothstep(half2.y+.05-e.y, half2.y+.05+e.y, q.y)); vec2 id = floor(vU); float lit = hh(id*1.7+floor(vW.xz*.1));
          col = mix(col, vec3(.42,.40,.36), frame*.7); col = mix(col, mix(vec3(.022,.026,.03), vec3(.2,.19,.17), step(.72, lit)*.6), pane*.92); rough = mix(rough, .22, pane); }
        if (K == 7) { vec2 id = floor(vU*vec2(8.,6.)); float a = hh(id*.173+.5), b = hh(id*.119+7.3); col *= mix(1., (.74+.36*a)*(b > .96 ? .6 : 1.), 1.-.6*smoothstep(30., 90., dist)); col *= mix(vec3(1.), vec3(1.1,.94,.84), b*.7); }
        if (K == 13) { col = tint*(1.-.06*hn(vO.xz*2.)); rough = .3 + .35*vDirt; }
        // Big soft unevenness, so that no wall or roof is one flat colour
        float big = hn(wall*.45 + vW.xz*.13)*.6 + hn(wall*1.7)*.4; if (K != 0 && K != 10 && K != 12 && K != 13) col *= .9 + .2*big; if (far) col *= K == 1 ? .87 : .92;
        if (K == 1 && !far) { // old render: mended places with an edge to them, damp clouds, hairline cracks that come and go
          float mend = hn(wall*vec2(.62,.8)+vec2(3.7,9.1)) + .10*hn(wall*6.), m1 = smoothstep(.70, .725, mend); col *= mix(vec3(1.), vec3(.87,.885,.91), m1); rough = mix(rough, 1., m1);
          col *= mix(vec3(1.06,1.035,1.), vec3(.84,.83,.81), smoothstep(.25, .85, hn(wall*vec2(.33,.5)+1.7)*.65 + hn(wall*vec2(1.6,1.1)+5.)*.35)); col *= .955 + .09*hn(wall*9.);
          if (dist < 40.) { vec2 cw = wall + .30*vec2(hn(wall*2.7), hn(wall*2.7+11.)) + .05*vec2(hn(wall*15.), hn(wall*15.+4.)); float cr = abs(hn(cw*vec2(1.25,.8)+31.)-.5), cg = max(fwidth(cr), 1e-4), line = (1.-smoothstep(.0025, .0025+cg*1.3, cr))*min(1., .0032/cg);
          col *= 1. - .45*line*smoothstep(40., 28., dist)*smoothstep(.64, .76, hn(wall*.75+17.))*smoothstep(.36, .5, hn(wall*2.1+3.)); }
        }
        if (old) { // where render has come off an old wall: the edge first dark, then bricks, some of it mended with bare cement
          float bare = hn(wall*vec2(.21,.27)+vec2(41.,3.))*.62 + hn(wall*vec2(.9,1.1)+13.)*.27 + hn(wall*5.3)*.11, lim = .69 - .13*smoothstep(.35, .8, hn(vW.xz*.045+7.)) - .07*smoothstep(3.5, .3, vW.y), e = max(fwidth(bare), .004), m = smoothstep(lim, lim+e, bare);
          if (m > 0.) { vec3 bv = vec3(dot(vW.xz, vec2(wn.z, -wn.x))/1.5, vW.y/1.5, 3.); vec3 bc = texture(tSurf, bv).rgb*2.*mix(vec3(.30,.17,.125), vec3(.36,.27,.20), hn(wall*.12+51.)); bc = mix(bc, vec3(.40,.385,.35)*(.85+.3*hn(wall*7.)), smoothstep(.60, .66, hn(wall*vec2(.7,1.3)+77.))*.9); bc *= .72 + .28*smoothstep(0., .035, bare-lim); col = mix(col, bc, m); vec4 b2 = texture(tBump, bv); bp = mix(bp, b2, m); rough = mix(rough, .95, m); }
          col *= 1. - .22*(1.-m)*smoothstep(lim-.03, lim, bare); }
        if (K == 8 && !far) { float s1 = hn(wall*vec2(.9,.55)+2.), s2 = hn(wall*vec2(5.,2.2)+8.); col *= mix(vec3(1.05,1.04,1.02), vec3(.85,.845,.83), smoothstep(.25, .9, s1*.75+s2*.25)); col = mix(col, col*vec3(.98,1.,.95), smoothstep(.6,.9,s1)); }
        if (K == 14) { col *= .8+.4*hn(vO.xz*5.); rough = 1.; }
        if (!far && (K == 1 || K == 8) || K == 4 && ao < .9) { // rain streaks, splashed foot, grime where water sits
          float bend = wall.x + .05*hn(wall*vec2(1.,3.)), st = hn(vec2(bend*1.3, wall.y*.3))*.55 + hn(vec2(bend*7.3, wall.y*.5))*.25 + hn(vec2(bend*23., wall.y*.6))*.2, g = clamp(vDirt*(.35+1.25*smoothstep(.3, .8, st)) + .16*smoothstep(.55, .9, big), 0., 1.);
          col *= mix(vec3(1.), vec3(.46,.435,.39), g*.85); rough = min(1., rough + .05*g);
        } else if (K == 2 || K == 7) { // lichen and moss
          float mo = smoothstep(.38, .8, hn(vO.xz*3.1)*.5 + hn(vO.xz*13.)*.3 + vDirt*.55); col = mix(col, vec3(.075,.078,.045)*(.7+.6*big), mo*.62); col = mix(col, vec3(.25,.25,.22), smoothstep(.80,.95,hn(vO.xz*23.)*.7+hn(vO.xz*61.)*.3)*.3*(1.-smoothstep(14., 40., length(vW-CAMERA_POSITION_WORLD))));
        } else if (K == 13) { float du = vDirt*(.5+big*.8); col = mix(col, vec3(.16,.14,.115), min(.8, du)); } else if (K != 10 && K != 12 && K != 14) col *= 1. - vDirt*.35*(.5+big);
        if (K == 5) { metal = .55; }
        if (K == 12) rough = .05;
        if (vTough > 54. && K == 9) col = rubble(vW, wn, vT.a, dist);
        if (bk.y > 0.) { col = mix(col, vec3(.014,.0125,.011), bk.y*(.78+.2*big)); rough = mix(rough, 1., bk.y); metal *= 1.-bk.y; }
#ifdef GLASS
        col = vec3(.02,.026,.026); rough = .02;
#endif
  vec4 cL = cityAt(vW.xz + wn.xz*3.); float cOpen = openAt(cL, vW.y); vec3 N = wn;
  { vec3 dp = dFdx(vW), dq = -dFdy(vW); vec2 du = dFdx(vU), dv = -dFdy(vU); vec3 a = cross(dq, N), b = cross(N, dp), T = a*du.x + b*dv.x, B = a*du.y + b*dv.y; float k = max(dot(T,T), dot(B,B)); vec2 q = bp.rg*2.-1.; if (k > 0. && !far && K != 12 && K != 13) N = normalize(N + (T*q.x + B*q.y)*inversesqrt(k)); }
  vec4 over = GL || K == 12 ? across(vW, reflect(normalize(vW-CAMERA_POSITION_WORLD), wn)) : vec4(0.); vec3 cu = max(abs(dFdx(vWN)), abs(dFdy(vWN)));
  Lit l = lit_by(col, N, wn, clamp(rough,.02,1.), metal, .04, houseSun, over, vW, CAMERA_POSITION_WORLD, max(max(cu.x,cu.y),cu.z)); float o = GL ? 1. : ao, off = smoothstep(65., 90., dist), b = mix(1., sunAt(cL, vW.y), off);
  vec3 multi = GL ? vec3(1.) : max(vec3(o), ((o*(2.0404*col-.3324) + (-4.7951*col+.6417))*o + (2.7552*col+.6903))*o); l.dd *= b*mix(1., o, .25); l.ds *= b; l.id *= cOpen*multi; l.is *= cOpen*mix(1., o, .85);
  // Light thrown back up by the street and the garden: the sky picture has no ground in it
  l.id += (env(vec3(0.,1.,0.), 1.)*fill + sunCol*max(0., sunDir.y)*.55*RPI)*vec3(.17,.16,.135)*(.5-.5*wn.y)*(.4+.6*o)*col*cOpen; if (K == 10) { l.is *= .35; l.ds *= .5; } l.id += col*uLamp*cL.a*smoothstep(7.,0.,vW.y);
#ifdef GLASS
  float f = .04 + .96*pow(1.-clamp(dot(normalize(CAMERA_POSITION_WORLD-vW), N),0.,1.), 5.); ALBEDO = out3(haze((l.ds+l.is)/max(.18, f*2.2), vW, CAMERA_POSITION_WORLD, false)); ALPHA = clamp(.18 + f*2.2, 0., 1.);
#else
  ALBEDO = out3(haze(l.dd+l.ds+l.id+l.is, vW, CAMERA_POSITION_WORLD, false));
#endif
#ifndef WHOLE
  if (dead) discard;
#endif
}
