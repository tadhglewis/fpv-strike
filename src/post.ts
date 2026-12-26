import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export type FeedStyle = 'digital' | 'analog' | 'clean';
type U = Record<string, THREE.IUniform>;
const VERT = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
const quad = (uniforms: U, fragmentShader: string) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false }));

/** View-space position from the depth buffer. */
const DEPTH = `uniform highp sampler2D tDepth; uniform mat4 pi; uniform vec2 px;
  vec3 vp(vec2 u){ u = (floor(u/px)+.5)*px; float d = texture2D(tDepth,u).r; vec4 p = pi*vec4(vec3(u,d)*2.-1.,1.); return p.xyz/p.w; }
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }`;

/**
 * Renders HDR with depth, adds contact shading and shutter blur, blooms, then applies the camera and goggle-feed look:
 * filmic tone curve, wide-lens distortion, noise and signal breakup.
 */
export class Post {
  private rt: THREE.WebGLRenderTarget; private comp: THREE.WebGLRenderTarget; private ao: THREE.WebGLRenderTarget[]; private smooth: THREE.WebGLRenderTarget; bloom: UnrealBloomPass; u: U;
  private aoQ: FullScreenQuad; private blurQ: FullScreenQuad; private compQ: FullScreenQuad; private edgeQ: FullScreenQuad; private outQ: FullScreenQuad; private prev = new THREE.Matrix4(); private seen = false; private at = new THREE.Vector3();
  /** Changing the sample count needs the GPU target rebuilt, which three does after dispose. */
  setSamples(n: number) { if (this.rt.samples !== n) { this.rt.samples = n; this.rt.dispose(); } }
  constructor(public r: THREE.WebGLRenderer, private scene: THREE.Scene, private cam: THREE.PerspectiveCamera, samples: number) {
    const s = r.getDrawingBufferSize(new THREE.Vector2()), half = { type: THREE.HalfFloatType };
    this.rt = new THREE.WebGLRenderTarget(s.x, s.y, { ...half, samples, depthTexture: new THREE.DepthTexture(s.x, s.y, THREE.UnsignedIntType) });
    this.comp = new THREE.WebGLRenderTarget(s.x, s.y, { ...half, depthBuffer: false }); this.ao = [0, 1].map(() => new THREE.WebGLRenderTarget(s.x / 2, s.y / 2, { depthBuffer: false }));
    this.smooth = new THREE.WebGLRenderTarget(s.x, s.y, { ...half, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.14, 0.6, 3.5);
    const depth = { value: this.rt.depthTexture }, pi = { value: cam.projectionMatrixInverse }, px = { value: new THREE.Vector2(1, 1) };
    const u: U = this.u = { t: { value: 0 }, exposure: { value: 1 }, tint: { value: new THREE.Vector3(1, 1, 1) }, sat: { value: 1 }, lens: { value: 0.2 }, sig: { value: 1 }, dead: { value: 0 }, style: { value: 0 }, asp: { value: 1 }, res: { value: new THREE.Vector2(1, 1) }, jello: { value: 0 }, fade: { value: 0 }, shutter: { value: 0 }, therm: { value: 0 }, gain: { value: 1 } };

    // Contact shading: how much of the hemisphere above each point is blocked by nearby geometry
    this.aoQ = quad({ tDepth: depth, pi, px, scale: { value: 1 } }, `varying vec2 v; uniform float scale; ${DEPTH}
      void main(){ vec2 v = v+px*.25; // half-size pixels centre on texel borders; step off them
        vec3 p = vp(v); float z = -p.z; if (z > 170.) { gl_FragColor = vec4(1.); return; }
        vec3 l = p-vp(v-vec2(px.x,0.)), r = vp(v+vec2(px.x,0.))-p, d = p-vp(v-vec2(0.,px.y)), t = vp(v+vec2(0.,px.y))-p;
        vec3 n = normalize(cross(abs(l.z)<abs(r.z)?l:r, abs(d.z)<abs(t.z)?d:t));
        float R = min(1.3, .35+z*.05), sr = clamp(R*scale/z, 3.*px.y, .16), a0 = ign(gl_FragCoord.xy)*6.2832, oc = 0.;
        for (int i=0;i<12;i++){ float k = (float(i)+.5)/12., a = a0+float(i)*2.39996; vec2 o = vec2(cos(a),sin(a))*sr*sqrt(k)*vec2(px.x/px.y,1.);
          vec3 q = vp(v+o)-p; float L = length(q); oc += max(0., dot(n,q)/max(L,1e-4)-.09-z*.0009)*smoothstep(R*1.6, R*.3, L); }
        gl_FragColor = vec4(vec3(mix(clamp(1.-oc*2.3/12.,0.,1.), 1., smoothstep(90.,170.,z))),1.); }`);
    this.blurQ = quad({ tDepth: depth, pi, px, tAo: { value: null } }, `varying vec2 v; uniform sampler2D tAo; ${DEPTH}
      void main(){ vec2 v = v+px*.25; float z = vp(v).z, s = 0., w = 0.; for (int y=-2;y<2;y++) for (int x=-2;x<2;x++) { vec2 u = v+(vec2(x,y)+.5)*px*2.; float k = 1./(.02+abs(vp(u).z-z)/(1.+abs(z)*.04)); s += texture2D(tAo,u).r*k; w += k; } gl_FragColor = vec4(vec3(s/w),1.); }`);
    // Shading, exposure and shutter blur. The blur follows how the camera moved since the last frame; the drone's own nose is left sharp.
    this.compQ = quad({ tDiffuse: { value: this.rt.texture }, tAo: { value: this.ao[1].texture }, tDepth: depth, pi, px, exposure: u.exposure, shutter: u.shutter, reproj: { value: new THREE.Matrix4() } }, `varying vec2 v; uniform sampler2D tDiffuse, tAo; uniform float exposure, shutter; uniform mat4 reproj; ${DEPTH}
      vec3 g(vec2 u){ float a = texture2D(tAo,u).r; vec3 c = max(texture2D(tDiffuse,u).rgb, 0.); return min(c*mix(vec3(a), vec3(1.), .12+.1*c/(c+.4)), vec3(400.)); }
      void main(){ vec3 c = g(v); if (shutter > 0.) { float d = texture2D(tDepth,v).r; vec4 q = reproj*vec4(vec3(v,d)*2.-1.,1.); vec2 m = (v-(q.xy/q.w*.5+.5))*shutter; m *= min(1., .05/max(length(m),1e-5)); m *= smoothstep(.7,1.2,-vp(v).z);
          if (length(m/px) > .8) { float j = ign(gl_FragCoord.xy)-.5; float w = 1.; for (int i=1;i<8;i++){ vec2 s = v+m*((float(i)+j)/8.-.5); float k = step(.8,-vp(s).z); c += g(s)*k; w += k; } c /= w; } }
        gl_FragColor = vec4(c*exposure*1.4,1.); }`);
    // Edge smoothing on what the eye will see. The samples of a pixel are averaged as raw light, so where a sunlit frame meets a dark window the light side wins outright and the edge stays a staircase.
    // Here brightness is squeezed into 0..1 first, then each staircase is followed to its ends and the pixel moved part of the way across it. Flat surfaces are left untouched, so nothing gets softer.
    this.edgeQ = quad({ tDiffuse: { value: this.comp.texture }, px, on: { value: 1 } }, `varying vec2 v; uniform sampler2D tDiffuse; uniform vec2 px; uniform float on;
      vec3 g(vec2 u){ vec3 c = max(texture2D(tDiffuse,u).rgb, 0.); return c/(1.+max(c.r,max(c.g,c.b))); }
      float L(vec3 c){ return sqrt(dot(c, vec3(.299,.587,.114))); }
      float l(float x, float y){ return L(g(v+vec2(x,y)*px)); }
      float pair(vec2 u, vec2 across){ return .5*(L(g(u))+L(g(u+across))); } // both sides squeezed first, then averaged: letting the GPU average raw light is the fault being fixed
      void main(){ vec3 c = g(v); float m = L(c), n = l(0.,1.), s = l(0.,-1.), e = l(1.,0.), w = l(-1.,0.), hi = max(m,max(max(n,s),max(e,w))), lo = min(m,min(min(n,s),min(e,w))), range = hi-lo;
        if (on < .5 || range < max(.045, hi*.14)) { gl_FragColor = vec4(c,1.); return; }
        float ne = l(1.,1.), nw = l(-1.,1.), se = l(1.,-1.), sw = l(-1.,-1.);
        float hz = abs(nw+sw-2.*w)+2.*abs(n+s-2.*m)+abs(ne+se-2.*e), vt = abs(nw+ne-2.*n)+2.*abs(w+e-2.*m)+abs(sw+se-2.*s); bool flat_ = hz >= vt;
        float a = flat_ ? s : w, b = flat_ ? n : e, ga = abs(a-m), gb = abs(b-m); vec2 across = (flat_ ? vec2(0.,px.y) : vec2(px.x,0.))*(ga >= gb ? -1. : 1.), along = flat_ ? vec2(px.x,0.) : vec2(0.,px.y);
        float mid = .5*(m+(ga >= gb ? a : b)), stop = .25*max(ga,gb);
        float d1 = 1., d2 = 1., e1 = 0., e2 = 0.; bool f1 = false, f2 = false;
        for (int i=0;i<9;i++) { float k = i<4 ? 1. : i<7 ? 2. : 5.;
          if (!f1) { e1 = pair(v-along*d1, across)-mid; f1 = abs(e1) >= stop; if (!f1) d1 += k; }
          if (!f2) { e2 = pair(v+along*d2, across)-mid; f2 = abs(e2) >= stop; if (!f2) d2 += k; }
          if (f1 && f2) break; }
        if (f1 && f2 && (e1 < 0.) == (e2 < 0.)) { gl_FragColor = vec4(c,1.); return; } // both ends turn the same way: the side of a window pane, not a stair. Rounding it would blunt the corners
        bool near1 = d1 < d2; float move = ((near1 ? e1 : e2) < 0.) != (m-mid < 0.) ? .5-min(d1,d2)/(d1+d2) : 0.;
        gl_FragColor = vec4(mix(c, g(v+across), move),1.); }`);
    this.outQ = quad({ tDiffuse: { value: this.smooth.texture }, toneMappingExposure: { value: 1 }, ...u }, `varying vec2 v; uniform sampler2D tDiffuse; uniform float t,lens,sig,dead,style,asp,jello,fade,therm,gain; uniform vec2 res; uniform vec3 tint; uniform float sat;
      #include <tonemapping_pars_fragment>
      float h(vec2 p){ p=fract(p*vec2(443.897,441.423)); p+=dot(p,p.yx+19.19); return fract(p.x*p.y); }
      float n1(float x){ float i=floor(x), f=fract(x); return mix(h(vec2(i,1.7)),h(vec2(i+1.,1.7)),f*f*(3.-2.*f)); }
      // Filmic curve with a real toe and shoulder (Hill's ACES fit): deep shadows, bright sunlit ground, clean blue sky. Part of the hue is kept so skies do not turn cyan.
      vec3 fit(vec3 c){ c = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c; c = (c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.); }
      vec3 film(vec3 x){ vec3 c = fit(x*tint*1.12); float Y = dot(c,vec3(.2126,.7152,.0722)); return clamp(mix(vec3(Y),c,sat),0.,1.); }
      // The picture arrives squeezed into 0..1, so stretching and sharpening it cannot ring around bright things. Opened up again below.
      vec3 grab(vec2 u){ return max(texture2D(tDiffuse,u).rgb,0.); }
      // The scene is drawn below screen resolution. Catmull-Rom keeps edges crisp where plain stretching would blur them.
      vec3 crisp(vec2 u){ vec2 p = u*res, c = floor(p-.5)+.5, f = p-c, f2 = f*f, f3 = f2*f; vec2 w0 = -.5*f3+f2-.5*f, w1 = 1.5*f3-2.5*f2+1., w2 = -1.5*f3+2.*f2+.5*f, w3 = .5*f3-.5*f2, w12 = w1+w2;
        vec2 a = (c-1.)/res, b = (c+w2/w12)/res, d = (c+2.)/res;
        vec4 s = vec4(grab(vec2(b.x,a.y)),1.)*w12.x*w0.y + vec4(grab(vec2(a.x,b.y)),1.)*w0.x*w12.y + vec4(grab(b),1.)*w12.x*w12.y + vec4(grab(vec2(d.x,b.y)),1.)*w3.x*w12.y + vec4(grab(vec2(b.x,d.y)),1.)*w12.x*w3.y;
        return max(s.rgb/s.a, 0.); }
      void main(){
        vec2 p = v*2.-1.; float bad = 1.-sig; float an = step(.5,style)*(1.-step(1.5,style)); float clean = step(1.5,style);
        vec2 q = p; q.x*=asp; float r2 = dot(q,q)/(asp*asp+1.); q = p*(1.+lens*r2)/(1.+lens); vec2 u = q*.5+.5;
        u.x += sin(v.y*46.+t*70.)*jello*.0016;
        if (an>.5) { float ln = floor(v.y*480.); float tear = step(.985-bad*.35, h(vec2(floor(v.y*24.), floor(t*18.)))); u.x += (h(vec2(ln,t))-.5)*(.0012+bad*bad*.05) + tear*bad*(.08*(h(vec2(floor(v.y*24.),t))-.5)); u.y += step(.93,bad)*fract(t*1.3)*.5; u = fract(u); }
        else if (clean<.5 && bad>.25) { vec2 b = vec2(floor(v*vec2(32.*asp,32.))); float g = h(b+floor(t*9.)); if (g < (bad-.25)*1.05) { u = (b+.5)/vec2(32.*asp,32.); u += (vec2(h(b),h(b+3.))-.5)*.03*bad; } }
        vec3 c;
        if (an>.5) { vec2 d = vec2(1.6/640.,0.); vec3 a = grab(u), b = grab(u+d), e = grab(u-d*2.); float Y = dot(a,vec3(.3,.59,.11)); vec3 ch = (a+b+e)/3.; c = ch + (Y-dot(ch,vec3(.3,.59,.11))); }
        else { // Sharpen against the neighbours, held inside their range so edges never ring
          vec2 px = 1./res; c = crisp(u); vec3 n = grab(u+vec2(0.,px.y)), s = grab(u-vec2(0.,px.y)), e = grab(u+vec2(px.x,0.)), w = grab(u-vec2(px.x,0.)), lo = min(c,min(min(n,s),min(e,w))), hi = max(c,max(max(n,s),max(e,w)));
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
        gl_FragColor = vec4(c*(1.-fade),1.); }`);
  }
  private n = 0;
  setScene(s: THREE.Scene) { this.scene = s; this.seen = false; }
  setStyle(s: FeedStyle) { this.u.style.value = { digital: 0, analog: 1, clean: 2 }[s]; }
  resize(w: number, h: number, dpr: number) {
    const W = Math.max(2, Math.floor(w * dpr)), H = Math.max(2, Math.floor(h * dpr)); this.rt.setSize(W, H); this.comp.setSize(W, H); this.smooth.setSize(W, H); this.ao.forEach((a) => a.setSize(W >> 1, H >> 1)); this.bloom.setSize(W >> 1, H >> 1);
    this.uni(this.aoQ).px.value.set(1 / W, 1 / H); this.u.asp.value = w / h; this.u.res.value.set(W, H);
  }
  private uni(q: FullScreenQuad) { return (q.material as THREE.ShaderMaterial).uniforms; }
  private draw(q: FullScreenQuad, to: THREE.WebGLRenderTarget | null) { this.r.setRenderTarget(to); q.render(this.r); }
  render(t: number, dt: number) {
    const { r, cam } = this; this.u.t.value = t % 100;
    // Shadows are redrawn on alternate frames. The map keeps the light matrix it was drawn with, so nothing slides in between.
    r.shadowMap.autoUpdate = false; if (!this.seen || (this.n = (this.n + 1) & 1) === 0) r.shadowMap.needsUpdate = true; r.setRenderTarget(this.rt); r.render(this.scene, cam);
    // Where each pixel sat last frame. A jump cut must not smear, so a large move skips one frame of blur.
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), c = this.uni(this.compQ); (c.reproj.value as THREE.Matrix4).multiplyMatrices(this.prev, vp.clone().invert());
    const jump = !this.seen || this.at.distanceTo(cam.position) > 4 + dt * 90; this.at.copy(cam.position); this.seen = true; this.prev.copy(vp);
    // A very fast shutter, as an action camera has in daylight: just enough to join frames, never enough to smear the ground
    this.u.shutter.value = jump || dt <= 0 ? 0 : Math.min(1, 0.09 / 60 / Math.max(dt, 1 / 240));
    const a = this.uni(this.aoQ); a.scale.value = 0.5 / Math.tan(cam.fov * Math.PI / 360); this.draw(this.aoQ, this.ao[0]); this.uni(this.blurQ).tAo.value = this.ao[0].texture; this.draw(this.blurQ, this.ao[1]); this.draw(this.compQ, this.comp);
    this.bloom.render(r, this.rt, this.comp, dt, false); this.draw(this.edgeQ, this.smooth); this.draw(this.outQ, null);
  }
}
