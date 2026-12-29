// Streets, pavements and lane lines painted over the ground.
uniform sampler2D tLay : filter_linear, repeat_disable; uniform sampler2D tCov : filter_linear, repeat_disable;
uniform highp sampler2D tCity : filter_linear, repeat_disable; uniform vec3 uLamp;
vec4 cityAt(vec2 p){ return all(lessThan(abs(p), vec2(1020.))) ? textureLod(tCity, (p+1025.)/2048., 0.) : vec4(0.); }
float sunAt(vec4 c, float y){ return smoothstep(-1.5, 2.5, y - c.r); }
float openAt(vec4 c, float y){ float h = max(0., c.g*1.7 - y), sky = 1./(1. + h*h*.0011 + h*.022); return 1.22*mix(sky, 1., .8)*(1. - .35*smoothstep(.45, .0, sky)); } // what the walls hide of the sky they give back, lit by it and by the sun: shade in a street is bright on a clear day
// Share of a pixel of size w inside |x| < r 
float band(float x, float r, float w){ return clamp((r - abs(x))/w + .5, 0., 1.)*min(1., 2.*r/w); }
// Lines of half width r every p metres 
float ruled(float x, float p, float r, float w){ return mix(band(abs(fract(x/p+.5)-.5)*p, r, w), min(1., 2.*r/p), smoothstep(p*.35, p*.9, w)); }
vec3 slabs(vec2 p, vec2 s, vec3 c, float vary, float px, float joint){
  float row = floor(p.y/s.y); p.x += mod(row, 2.)*s.x*.5; vec2 id = vec2(floor(p.x/s.x), row); float far = smoothstep(s.y*.3, s.y*1.2, px);
  float g = max(ruled(p.x, s.x, joint, px), ruled(p.y, s.y, joint, px)); return c*(1.+(h21(id*.37)-.5)*vary*(1.-far))*(1.-.45*g); }
