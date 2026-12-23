import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export type FeedStyle = 'digital' | 'analog' | 'clean';
/** Renders HDR, blooms, then applies the goggle-feed look: wide-lens distortion, tone curve, noise and signal breakup. */
export class Post {
  composer: EffectComposer; private rp: RenderPass; bloom: UnrealBloomPass; pass: ShaderPass; u: Record<string, THREE.IUniform>;
  /** Changing the sample count needs the GPU targets rebuilt, which three does after dispose. */
  setSamples(n: number) { for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== n) { t.samples = n; t.dispose(); } }
  constructor(public r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, samples: number) {
    const s = r.getDrawingBufferSize(new THREE.Vector2()); this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples }));
    this.rp = new RenderPass(scene, cam); this.composer.addPass(this.rp); this.bloom = new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.16, 0.7, 1.15); this.composer.addPass(this.bloom);
    this.pass = new ShaderPass(new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, t: { value: 0 }, exposure: { value: 1 }, lens: { value: 0.2 }, sig: { value: 1 }, dead: { value: 0 }, style: { value: 0 }, asp: { value: 1 }, res: { value: new THREE.Vector2(1, 1) }, jello: { value: 0 }, fade: { value: 0 } },
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 v; uniform sampler2D tDiffuse; uniform float t,exposure,lens,sig,dead,style,asp,jello,fade; uniform vec2 res;
      float h(vec2 p){ p=fract(p*vec2(443.897,441.423)); p+=dot(p,p.yx+19.19); return fract(p.x*p.y); }
      float n1(float x){ float i=floor(x), f=fract(x); return mix(h(vec2(i,1.7)),h(vec2(i+1.,1.7)),f*f*(3.-2.*f)); }
      vec3 aces(vec3 x){ x = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*x; vec3 a=x*(x+.0245786)-.000090537, b=x*(.983729*x+.4329510)+.238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
      vec3 grab(vec2 u){ return max(texture2D(tDiffuse,u).rgb,0.); }
      void main(){
        vec2 p = v*2.-1.; float bad = 1.-sig; float an = step(.5,style)*(1.-step(1.5,style)); float clean = step(1.5,style);
        vec2 q = p; q.x*=asp; float r2 = dot(q,q)/(asp*asp+1.); q = p*(1.+lens*r2)/(1.+lens); vec2 u = q*.5+.5;
        u.x += sin(v.y*46.+t*70.)*jello*.0016;
        if (an>.5) { float ln = floor(v.y*480.); float tear = step(.985-bad*.35, h(vec2(floor(v.y*24.), floor(t*18.)))); u.x += (h(vec2(ln,t))-.5)*(.0012+bad*bad*.05) + tear*bad*(.08*(h(vec2(floor(v.y*24.),t))-.5)); u.y += step(.93,bad)*fract(t*1.3)*.5; u = fract(u); }
        else if (clean<.5 && bad>.25) { vec2 b = vec2(floor(v*vec2(32.*asp,32.))); float g = h(b+floor(t*9.)); if (g < (bad-.25)*1.05) { u = (b+.5)/vec2(32.*asp,32.); u += (vec2(h(b),h(b+3.))-.5)*.03*bad; } }
        vec2 ca = p*r2*.0011*(1.-clean); vec3 c;
        if (an>.5) { vec2 d = vec2(1.6/640.,0.); vec3 a = grab(u), b = grab(u+d), e = grab(u-d*2.); float Y = dot(a,vec3(.3,.59,.11)); vec3 ch = (a+b+e)/3.; c = ch + (Y-dot(ch,vec3(.3,.59,.11))); }
        else { c = vec3(grab(u+ca).r, grab(u).g, grab(u-ca).b); vec2 px = 1./res; vec3 bl = (grab(u+vec2(px.x,0.))+grab(u-vec2(px.x,0.))+grab(u+vec2(0.,px.y))+grab(u-vec2(0.,px.y)))*.25; c = max(c + clamp(c-bl,-.25,.25)*.35, 0.); }
        c = aces(c*exposure*1.25); c = pow(c, vec3(1./2.2)); 
        c *= 1.-.26*pow(r2,1.4);
        float g = h(v*res*.5+fract(t)*91.)-.5; c += g*(clean>.5?.012:.03);
        if (an>.5) { c = mix(vec3(dot(c,vec3(.3,.59,.11))),c,.82)*.93+.035; c *= .95+.05*sin(v.y*480.*3.1416); float s = h(floor(v*vec2(520.,480.))+fract(t)*77.); c = mix(c, vec3(s), clamp(bad*1.15-.08,0.,1.)*(.55+.45*n1(v.y*6.+t*7.))); }
        else if (clean<.5) c = mix(c, vec3(dot(c,vec3(.333))), bad*.5);
        if (dead>0.) { float s = h(floor(v*vec2(420.,300.))+fract(t*3.)*50.); float bar = smoothstep(.0,.05,abs(fract(v.y+t*.7)-.5)); c = mix(c, vec3(s*.55*bar+.03), dead); }
        gl_FragColor = vec4(c*(1.-fade),1.); }` }));
    this.pass.renderToScreen = true; this.composer.addPass(this.pass); this.u = (this.pass.material as THREE.ShaderMaterial).uniforms;
  }
  setScene(s: THREE.Scene) { this.rp.scene = s; }
  setStyle(s: FeedStyle) { this.u.style.value = { digital: 0, analog: 1, clean: 2 }[s]; }
  resize(w: number, h: number, dpr: number) { this.composer.setPixelRatio(dpr); this.composer.setSize(w, h); this.u.asp.value = w / h; this.u.res.value.set(w * dpr, h * dpr); }
  render(t: number, dt: number) { this.u.t.value = t % 100; this.composer.render(dt); }
}
