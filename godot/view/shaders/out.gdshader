shader_type canvas_item;
#include "common.gdshaderinc"
// The camera and goggle look
uniform sampler2D tDiffuse : filter_linear, repeat_disable; uniform float t; uniform float lens = .2; uniform float sig = 1.; uniform float dead; uniform float style; uniform float asp = 1.; uniform float jello; uniform float fade; uniform float therm; uniform float gain = 1.; uniform vec2 res; uniform vec3 tint = vec3(1.); uniform float sat = 1.;
float h(vec2 p){ p=fract(p*vec2(443.897,441.423)); p+=dot(p,p.yx+19.19); return fract(p.x*p.y); }
      float n1(float x){ float i=floor(x), f=fract(x); return mix(h(vec2(i,1.7)),h(vec2(i+1.,1.7)),f*f*(3.-2.*f)); }
      // Filmic curve with a real toe and shoulder (Hill's ACES fit): deep shadows, bright sunlit ground, clean blue sky. Part of the hue is kept so skies do not turn cyan.
      vec3 fit(vec3 c){ c = mat3(vec3(.59719,.076,.0284),vec3(.35458,.90834,.13383),vec3(.04823,.01566,.83777))*c; c = (c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(mat3(vec3(1.60475,-.10208,-.00327),vec3(-.53108,1.10813,-.07276),vec3(-.07367,-.00605,1.07602))*c,0.,1.); }
      vec3 film(vec3 x){ vec3 c = fit(x*tint*1.12); float Y = dot(c,vec3(.2126,.7152,.0722)); return clamp(mix(vec3(Y),c,sat),0.,1.); }
      // The picture arrives squeezed into 0..1, so stretching and sharpening it cannot ring around bright things. Opened up again below.
      vec3 grab(vec2 u){ return max(textureLod(tDiffuse,vec2(u.x,1.-u.y),0.).rgb,0.); }
      // The scene is drawn below screen resolution. Catmull-Rom keeps edges crisp where plain stretching would blur them.
      vec3 crisp(vec2 u){ vec2 p = u*res, c = floor(p-.5)+.5, f = p-c, f2 = f*f, f3 = f2*f; vec2 w0 = -.5*f3+f2-.5*f, w1 = 1.5*f3-2.5*f2+1., w2 = -1.5*f3+2.*f2+.5*f, w3 = .5*f3-.5*f2, w12 = w1+w2;
        vec2 a = (c-1.)/res, b = (c+w2/w12)/res, d = (c+2.)/res;
        vec4 s = vec4(grab(vec2(b.x,a.y)),1.)*w12.x*w0.y + vec4(grab(vec2(a.x,b.y)),1.)*w0.x*w12.y + vec4(grab(b),1.)*w12.x*w12.y + vec4(grab(vec2(d.x,b.y)),1.)*w3.x*w12.y + vec4(grab(vec2(b.x,d.y)),1.)*w12.x*w3.y;
        return max(s.rgb/s.a, 0.); }
      void fragment(){ vec2 v = vec2(UV.x, 1.-UV.y);
        vec2 p = v*2.-1.; float bad = 1.-sig; float an = step(.5,style)*(1.-step(1.5,style)); float clean = step(1.5,style);
        vec2 q = p; q.x*=asp; float r2 = dot(q,q)/(asp*asp+1.); q = p*(1.+lens*r2)/(1.+lens); vec2 u = q*.5+.5;
        u.x += sin(v.y*46.+t*70.)*jello*.0016;
        if (an>.5) { float ln = floor(v.y*480.); float tear = step(.985-bad*.35, h(vec2(floor(v.y*24.), floor(t*18.)))); u.x += (h(vec2(ln,t))-.5)*(.0012+bad*bad*.05) + tear*bad*(.08*(h(vec2(floor(v.y*24.),t))-.5)); u.y += step(.93,bad)*fract(t*1.3)*.5; u = fract(u); }
        else if (clean<.5 && bad>.25) { vec2 b = vec2(floor(v*vec2(32.*asp,32.))); float g = h(b+floor(t*9.)); if (g < (bad-.25)*1.05) { u = (b+.5)/vec2(32.*asp,32.); u += (vec2(h(b),h(b+3.))-.5)*.03*bad; } }
        vec3 c;
        if (an>.5) { vec2 d = vec2(1.6/640.,0.); vec3 a = grab(u), b = grab(u+d), e = grab(u-d*2.); float Y = dot(a,vec3(.3,.59,.11)); vec3 ch = (a+b+e)/3.; c = ch + (Y-dot(ch,vec3(.3,.59,.11))); }
        else { // Sharpen against the neighbours, held inside their range so edges never ring
           c = crisp(u); vec3 n = grab(u+vec2(0.,px.y)), s = grab(u-vec2(0.,px.y)), e = grab(u+vec2(px.x,0.)), w = grab(u-vec2(px.x,0.)), lo = min(c,min(min(n,s),min(e,w))), hi = max(c,max(max(n,s),max(e,w)));
          c = clamp(c + (c-(n+s+e+w)*.25)*.55, lo*.92, hi*1.04); }
        c = min(c, .998); c /= 1.-max(c.r, max(c.g, c.b));
        float hot = max(c.r, max(c.g, c.b)); c = film(therm > .5 ? c*gain : c); // a thermal camera does not care that it is night
        c = pow(c, vec3(1./2.2));
        if (therm > .5) { float Y = dot(c, vec3(.5,.4,.1)), w = smoothstep(2.6, 5., hot); c = vec3(mix(.07+.42*smoothstep(.1,.95,Y), .72+.28*smoothstep(4.,11.,hot), w)); c += (h(vec2(floor(v.x*res.x), 3.))-.5)*.018; }
        c *= 1.-.2*pow(r2,1.4);
        float g = h(v*res*.5+fract(t)*91.)-.5; c += g*(an>.5?.026:.007);
        if (an>.5) { c = mix(vec3(dot(c,vec3(.3,.59,.11))),c,.82)*.93+.035; c *= .95+.05*sin(v.y*480.*3.1416); float s = h(floor(v*vec2(520.,480.))+fract(t)*77.); c = mix(c, vec3(s), clamp(bad*1.15-.08,0.,1.)*(.55+.45*n1(v.y*6.+t*7.))); }
        else if (clean<.5) c = mix(c, vec3(dot(c,vec3(.333))), bad*.5);
        if (dead>0.) { float s = h(floor(v*vec2(420.,300.))+fract(t*3.)*50.); float bar = smoothstep(.0,.05,abs(fract(v.y+t*.7)-.5)); c = mix(c, vec3(s*.55*bar+.03), dead); }
        COLOR = vec4(c*(1.-fade),1.); }
