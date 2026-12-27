import * as THREE from 'three';
import type { Vec3 } from './physics';
import { fbm, rng, smooth } from './noise';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; s0: number; s1: number; rot: number; vr: number; r: number; g: number; b: number; a: number; heat: number; grav: number; drag: number; tile: number; stretch: number; floor: boolean }
interface Emitter { x: number; y: number; z: number; t: number; until: number; size: number; fire: number; acc: number; follow?: THREE.Object3D }
interface Debris { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; t: number; smoke: boolean }
/** All that Effects.swap() sets aside */
export interface Air { ps: P[]; em: Emitter[]; debris: Debris[]; shake: number; dusty: number; lit: { t: number; p: number; at: THREE.Vector3 }[] }
/** Smoke from wrecks may only use part of the budget, so there is always room for the next explosion */
const MAX = 3600, SMOKE = 1500, RED = [1, 0.16, 0.05], GREEN = [0.12, 1, 0.3];

function puffAtlas() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, im = g.createImageData(S, S), T = S / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const tile = (x >= T ? 1 : 0) + (y >= T ? 2 : 0), u = (x % T) / T * 2 - 1, v = (y % T) / T * 2 - 1, r = Math.hypot(u, v), n = fbm(u * 2.4 + tile * 9, v * 2.4, 5, tile + 3), o = (y * S + x) * 4;
    const a = smooth(1, 0.25, r + n * 0.55) * smooth(1, 0.8, r), d = 0.5 + 0.5 * fbm(u * 3.1 + tile * 5 + 40, v * 3.1, 5, tile + 60);
    im.data[o] = (0.5 + u * 0.35 + n * 0.3) * 255; im.data[o + 1] = (0.5 - v * 0.35 + n * 0.3) * 255; im.data[o + 2] = d * 255; im.data[o + 3] = a * 255;
  }
  const t = new THREE.DataTexture(new Uint8Array(im.data.buffer), S, S); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export class Effects {
  group = new THREE.Group(); private ps: P[] = []; private em: Emitter[] = []; private debris: Debris[] = []; private r = rng(99);
  private a0 = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private a1 = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private a2 = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private a3 = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private geo = new THREE.InstancedBufferGeometry(); private lights: { l: THREE.PointLight; t: number; p: number }[] = []; private dGeo = new THREE.TetrahedronGeometry(0.14, 0); private dMat = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.9 });
  shake = 0; /** Masonry dust raised lately, so a big collapse does not hide itself */ private dusty = 0;
  constructor(sun: THREE.Vector3, sunCol: THREE.Color, amb: THREE.Color, private ground: (x: number, z: number) => number, public wind: Vec3, fog: THREE.FogExp2) {
    const q = new THREE.PlaneGeometry(1, 1), g = this.geo; g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.setAttribute('uv', q.getAttribute('uv'));
    [this.a0, this.a1, this.a2, this.a3].forEach((a, i) => { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a' + i, a); }); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      uniforms: { map: { value: puffAtlas() }, sun: { value: sun }, sc: { value: sunCol }, am: { value: amb }, fc: { value: fog.color }, fd: { value: fog.density } },
      vertexShader: `attribute vec4 a0,a1,a2; attribute vec3 a3; varying vec2 vU,vQ; varying vec4 vC; varying float vH,vD; varying vec3 vS; uniform vec3 sun;
        void main(){ vec4 mv = viewMatrix*vec4(a0.xyz,1.); float c=cos(a1.x), s=sin(a1.x); vec2 p=position.xy;
          if (a1.w>0.) { vec3 vv = (viewMatrix*vec4(a3,0.)).xyz; vec2 d = normalize(vv.xy+vec2(1e-4)); vec2 n=vec2(-d.y,d.x); mv.xyz += vv*p.x*a1.w + vec3(n*p.y*max(a0.w, -mv.z*.0026/projectionMatrix[1][1]),0.); } /* never thinner than a pixel or so, or distant fire would vanish */ else mv.xy += mat2(c,s,-s,c)*p*a0.w;
          vQ = p*2.; vU = (uv + vec2(mod(a1.z,2.), floor(a1.z/2.)))*.5; vC = a2; vH = a1.y; vD = -mv.z; vec3 sv = (viewMatrix*vec4(sun,0.)).xyz; sv.xy = mat2(c,-s,s,c)*sv.xy; vS = sv; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 sc,am,fc; uniform float fd; varying vec2 vU,vQ; varying vec4 vC; varying float vH,vD; varying vec3 vS;
        void main(){ vec4 t = texture2D(map,vU); float a = t.a*vC.a*smoothstep(.15,1.6,vD); if (a<.003) discard; vec2 n = t.xy*2.-1.; vec3 N = normalize(vec3(n, .75));
          vec3 lit = vC.rgb*(sc*(.08+.22*max(0.,dot(N,normalize(vS)))) + am)*(.55+.7*t.z); float f = 1.-exp(-fd*fd*vD*vD); lit = mix(lit, fc, f);
          float h = clamp(abs(vH)*(2.*t.z*t.z+.12)*(1.15-.45*length(vQ)),0.,3.); vec3 fire = vec3(1.,.22,.03)*h*h*3.4 + vec3(1.,.62,.22)*pow(max(h-.55,0.),2.)*26.; fire *= t.a*min(1.,vC.a*1.6)*smoothstep(.15,1.6,vD); if (vH < 0.) { float c = exp(-dot(vQ,vQ)*3.5)*vC.a; gl_FragColor = vec4((vC.rgb*9.+vec3(3.)*c)*c, 0.); return; }
          gl_FragColor = vec4(lit*a*(1.-min(1.,h*h*.8)) + fire, a*(1.-min(.85,h*.6))); }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 10; this.group.add(mesh);
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffc48a, 0, 90, 2); this.group.add(l); this.lights.push({ l, t: 9, p: 0 }); }
  }
  private add(o: Partial<P>) { if (this.ps.length >= MAX) return; this.ps.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, age: 0, s0: 1, s1: 2, rot: this.r() * 6.28, vr: (this.r() - 0.5) * 0.7, r: 0.4, g: 0.4, b: 0.4, a: 0.8, heat: 0, grav: 0, drag: 1.5, tile: Math.floor(this.r() * 4), stretch: 0, floor: false, ...o }); }

  /** size 1 is roughly a grenade; 6+ is an ammunition or fuel blast. */
  explode(p: ArrayLike<number>, size: number, onGround = true) {
    const { r } = this, [x, y, z] = [p[0], p[1], p[2]], S = Math.sqrt(size), u = () => r() * 2 - 1;
    for (let i = 0; i < 16 * S; i++) { const a = r() * 6.28, e = r() * 1.3, v = (4 + r() * 9) * S; this.add({ x, y: y + 0.3, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v, vz: Math.sin(a) * Math.cos(e) * v, life: 0.22 + r() * 0.3 * S, s0: 0.7 * S, s1: 2.6 * S, r: 0.05, g: 0.045, b: 0.04, a: 0.95, heat: 1.7, drag: 5 }); }
    for (let i = 0; i < 24 * S; i++) { const v = (1.5 + r() * 6) * S, a = r() * 6.28; this.add({ x: x + u() * S * 0.5, y: y + 0.4, z: z + u() * S * 0.5, vx: Math.cos(a) * v * 0.7, vy: (1 + r() * 5) * S, vz: Math.sin(a) * v * 0.7, life: 1.6 + r() * 3.2 * S, s0: 1 * S, s1: (3.4 + r() * 2.5) * S, r: 0.10, g: 0.095, b: 0.09, a: 0.8, heat: 0.12, drag: 1.7, grav: -0.5 }); }
    if (onGround) {
      for (let i = 0; i < 34 * S; i++) { const a = r() * 6.28, q = 0.15 + r() * 0.5, v = (7 + r() * 13) * S; this.add({ x, y, z, vx: Math.cos(a) * v * q, vy: v * (1 - q * 0.6), vz: Math.sin(a) * v * q, life: 1.1 + r() * 1.4, s0: 0.25 * S, s1: (1 + r() * 1.3) * S, r: 0.125, g: 0.1, b: 0.076, a: 0.85, drag: 1.4, grav: 9 }); }
      for (let i = 0; i < 22 * S; i++) { const a = i / (22 * S) * 6.28, v = (9 + r() * 6) * S; this.add({ x, y: y + 0.2, z, vx: Math.cos(a) * v, vy: 0.5 + r(), vz: Math.sin(a) * v, life: 1.5 + r() * 1.6, s0: 0.8 * S, s1: 3.6 * S, r: 0.3, g: 0.265, b: 0.215, a: 0.32, drag: 3.2 }); }
    }
    for (let i = 0; i < 26 * S; i++) { const v = (14 + r() * 34) * S, a = r() * 6.28, e = Math.asin(r()); this.add({ x, y: y + 0.2, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v, vz: Math.sin(a) * Math.cos(e) * v, life: 0.3 + r() * 0.9, s0: 0.05, s1: 0.02, heat: 3, a: 1, r: 0, g: 0, b: 0, drag: 1.2, grav: 9.8, stretch: 0.022, floor: true }); }
    for (let i = 0; i < Math.min(16, 5 * S); i++) { const m = new THREE.Mesh(this.dGeo, this.dMat); m.position.set(x, y + 0.4, z); m.scale.setScalar(0.25 + r() * 0.6 * S); m.castShadow = true; const v = (7 + r() * 13) * S, a = r() * 6.28; this.debris.push({ m, v: new THREE.Vector3(Math.cos(a) * v * 0.7, v * (0.4 + r() * 0.7), Math.sin(a) * v * 0.7), w: new THREE.Vector3(u(), u(), u()).multiplyScalar(14), t: 0, smoke: size > 2 && i % 2 === 0 }); this.group.add(m); }
    const L = this.lights.sort((a, b) => b.t - a.t)[0]; L.t = 0; L.p = 420 * size ** 0.55 /* a flash, not a second sun */; L.l.position.set(x, y + 2 + 1.5 * S, z);
  }
  dust(x: number, y: number, z: number, k: number, vx = 0, vz = 0) { const r = this.r; this.add({ x: x + (r() - 0.5) * 0.7, y: y + 0.1, z: z + (r() - 0.5) * 0.7, vx: vx + (r() - 0.5) * 2, vy: 0.4 + r() * 0.8, vz: vz + (r() - 0.5) * 2, life: 0.8 + r() * 1.4 * k, s0: 0.35 * k, s1: 2.1 * k, r: 0.40, g: 0.34, b: 0.25, a: 0.2, drag: 1.8 }); }
  /** A clod of wet earth thrown up by spinning wheels. */
  mud(x: number, y: number, z: number, vx: number, vy: number, vz: number) { const r = this.r, u = () => r() - 0.5; this.add({ x: x + u() * 0.5, y: y + 0.1, z: z + u() * 0.5, vx: vx + u() * 2, vy: vy + u() * 1.5, vz: vz + u() * 2, life: 0.6 + r() * 0.6, s0: 0.1 + r() * 0.12, s1: 0.22 + r() * 0.2, r: 0.075, g: 0.055, b: 0.036, a: 0.95, grav: 9.8, drag: 0.4, floor: true }); }
  /** Masonry dust: hangs in the air and drifts off. */
  rubble(p: ArrayLike<number>, k: number) { const r = this.r; if (this.dusty > 90) return; this.dusty += 1; { this.add({ x: p[0] + (r() - 0.5) * k, y: p[1], z: p[2] + (r() - 0.5) * k, vx: (r() - 0.5) * 4 * k, vy: 0.3 + r() * 1.6, vz: (r() - 0.5) * 4 * k, life: 1.3 + r() * 2.1, s0: 0.5 * k, s1: (1.9 + r() * 1.6) * k, r: 0.36, g: 0.32, b: 0.27, a: 0.26, drag: 1.5, grav: -0.04 }); } }
  /** A billow of the dust that rolls out from under a falling building: starts fast, then hangs for a while. */
  cloud(p: ArrayLike<number>, v: ArrayLike<number>, k: number) { const r = this.r, c = 0.86 + r() * 0.28; if (this.ps.length > MAX - 700) return; this.add({ x: p[0], y: p[1], z: p[2], vx: v[0], vy: v[1], vz: v[2], life: 5 + r() * 9, s0: 1.7 * k, s1: (4.6 + r() * 3) * k, r: 0.29 * c, g: 0.262 * c, b: 0.225 * c, a: 0.85, drag: 0.85, grav: -0.05, vr: (r() - 0.5) * 0.35 }); }
  /** One puff of a rocket's trail. */
  trail(p: ArrayLike<number>, k = 1) { const r = this.r; this.add({ x: p[0], y: p[1], z: p[2], vx: r() - 0.5, vy: r() - 0.5, vz: r() - 0.5, life: 1.4 + r(), s0: 0.35 * k, s1: 1.8 * k, r: 0.55, g: 0.55, b: 0.55, a: 0.42, drag: 2 }); this.add({ x: p[0], y: p[1], z: p[2], life: 0.05, s0: 0.5 * k, s1: 0.3 * k, heat: 2.6, r: 0, g: 0, b: 0 }); }
  spark(p: ArrayLike<number>, n = 8) { const r = this.r; for (let i = 0; i < n; i++) this.add({ x: p[0], y: p[1], z: p[2], vx: (r() - 0.5) * 12, vy: r() * 7, vz: (r() - 0.5) * 12, life: 0.2 + r() * 0.3, s0: 0.03, s1: 0.01, heat: 2.4, r: 0, g: 0, b: 0, grav: 9, stretch: 0.02 }); }
  /** A streak from a towards d. Ours glow red, theirs green; `k` is how heavy the round is. */
  tracer(a: ArrayLike<number>, d: Vec3, dist: number, ours = false, k = 1) { const v = 420, c = ours ? RED : GREEN; this.add({ x: a[0], y: a[1], z: a[2], vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, life: Math.max(0.05, dist / v), s0: 0.045 * k, s1: 0.045 * k, heat: -3, r: c[0], g: c[1], b: c[2], a: 1, drag: 0, stretch: 0.011 + 0.002 * k }); }
  /** Fire at a muzzle: a ball and a short tongue */
  flash(a: ArrayLike<number>, d: Vec3, k: number) { const r = this.r; this.add({ x: a[0] + d[0] * 0.1 * k, y: a[1] + d[1] * 0.1 * k, z: a[2] + d[2] * 0.1 * k, life: 0.045, s0: 0.3 * k, s1: 0.42 * k, heat: 2.5, r: 0, g: 0, b: 0 }); this.add({ x: a[0] + d[0] * 0.3 * k, y: a[1] + d[1] * 0.3 * k, z: a[2] + d[2] * 0.3 * k, vx: d[0] * 22, vy: d[1] * 22, vz: d[2] * 22, life: 0.05, s0: 0.12 * k, s1: 0.06, heat: 2.8, r: 0, g: 0, b: 0, stretch: 0.02 * k, drag: 0 }); if (r() < 0.35) this.add({ x: a[0] + d[0] * 0.4, y: a[1] + d[1] * 0.4, z: a[2] + d[2] * 0.4, vx: d[0] * 2, vy: 0.4, vz: d[2] * 2, life: 0.7, s0: 0.15 * k, s1: 0.7 * k, r: 0.4, g: 0.4, b: 0.4, a: 0.16, drag: 3 }); }
  /** Dirt jumping where a round lands */
  kick(x: number, y: number, z: number, k: number) { const r = this.r; for (let i = 0; i < 3; i++) this.add({ x, y: y + 0.05, z, vx: (r() - 0.5) * 1.6, vy: (2.2 + r() * 3.2) * k, vz: (r() - 0.5) * 1.6, life: 0.45 + r() * 0.35, s0: 0.12 * k, s1: (0.5 + r() * 0.5) * k, r: 0.2, g: 0.165, b: 0.12, a: 0.6, drag: 1.6, grav: 8 }); this.add({ x, y: y + 0.1, z, vy: 0.5, life: 1.1 + r() * 0.6, s0: 0.3 * k, s1: 1.5 * k, r: 0.38, g: 0.33, b: 0.25, a: 0.24, drag: 2 }); }
  /** An explosive cannon round bursting: a hard flash, sparks, and dirt thrown straight up. Kept light, because the Warthog lands two dozen a second. */
  shell(p: ArrayLike<number>, onGround = true) {
    const { r } = this, [x, y, z] = [p[0], p[1], p[2]], u = () => r() - 0.5; this.add({ x, y: y + 0.6, z, life: 0.14, s0: 2.4, s1: 6.5, heat: 2.8, r: 0, g: 0, b: 0 }); for (let i = 0; i < 3; i++) this.add({ x, y: y + 0.6, z, vx: u() * 14, vy: 3 + r() * 8, vz: u() * 14, life: 0.3 + r() * 0.25, s0: 1.2, s1: 4.6, r: 0.05, g: 0.045, b: 0.04, a: 0.95, heat: 1.8, drag: 5 });
    for (let i = 0; i < 6; i++) this.add({ x, y: y + 0.2, z, vx: u() * 46, vy: 5 + r() * 22, vz: u() * 46, life: 0.3 + r() * 0.45, s0: 0.08, s1: 0.03, heat: 3, r: 0, g: 0, b: 0, a: 1, drag: 1.2, grav: 9.8, stretch: 0.022, floor: true });
    if (onGround) { for (let i = 0; i < 5; i++) this.add({ x, y, z, vx: u() * 5, vy: 9 + r() * 11, vz: u() * 5, life: 1 + r() * 0.6, s0: 0.4, s1: 1.4 + r() * 1.4, r: 0.125, g: 0.1, b: 0.076, a: 0.9, drag: 1.4, grav: 10 }); this.add({ x, y: y + 0.8, z, vx: u() * 4, vy: 4 + r() * 4, vz: u() * 4, life: 2.2 + r() * 1.8, s0: 1.8, s1: 7.5 + r() * 2.5, r: 0.3, g: 0.265, b: 0.215, a: 0.5, drag: 1.8 }); }
    else this.add({ x, y: y + 0.5, z, vx: u() * 6, vy: 4 + r() * 4, vz: u() * 6, life: 2 + r() * 1.6, s0: 1.4, s1: 6 + r() * 2, r: 0.11, g: 0.105, b: 0.1, a: 0.8, drag: 1.7 });
    const L = this.lights.sort((a, b) => b.t - a.t)[0]; if (L.t > 0.1) { L.t = 0; L.p = 200; L.l.position.set(x, y + 2, z); }
  }
  /** A tank gun going off: a tongue of fire, smoke, and dust blown off the ground */
  gun(a: ArrayLike<number>, d: Vec3) { const r = this.r; for (let i = 0; i < 9; i++) { const v = 8 + r() * 26; this.add({ x: a[0], y: a[1], z: a[2], vx: d[0] * v + (r() - 0.5) * 5, vy: d[1] * v + (r() - 0.5) * 5, vz: d[2] * v + (r() - 0.5) * 5, life: 0.12 + r() * 0.12, s0: 0.7, s1: 1.9, r: 0.05, g: 0.045, b: 0.04, heat: 1.9, drag: 5 }); } for (let i = 0; i < 12; i++) { const v = 3 + r() * 12; this.add({ x: a[0], y: a[1], z: a[2], vx: d[0] * v + (r() - 0.5) * 4, vy: d[1] * v + r() * 1.5, vz: d[2] * v + (r() - 0.5) * 4, life: 1.2 + r() * 1.6, s0: 0.6, s1: 3 + r() * 1.5, r: 0.5, g: 0.49, b: 0.47, a: 0.3, drag: 3 }); } const y = this.ground(a[0], a[2]); for (let i = 0; i < 14; i++) { const q = r() * 6.28; this.dust(a[0] + Math.cos(q) * 1.5, y, a[2] + Math.sin(q) * 1.5, 1.8, Math.cos(q) * 6 + d[0] * 4, Math.sin(q) * 6 + d[2] * 4); } }
  /** Smoke and dust thrown out behind a rocket as it leaves. `yaw`: where the shooter faces */
  backblast(a: ArrayLike<number>, yaw: number, k = 1) { const r = this.r, x = Math.sin(yaw), z = Math.cos(yaw); this.add({ x: a[0] + x * 1.2, y: a[1], z: a[2] + z * 1.2, life: 0.08, s0: 0.9 * k, s1: 1.3 * k, heat: 2.4, r: 0, g: 0, b: 0 }); for (let i = 0; i < 9 * k; i++) { const v = (5 + r() * 12) * k; this.add({ x: a[0] + x, y: a[1], z: a[2] + z, vx: x * v + (r() - 0.5) * 3, vy: (r() - 0.35) * 2, vz: z * v + (r() - 0.5) * 3, life: 0.9 + r() * 1.3, s0: 0.35 * k, s1: 1.9 * k, r: 0.52, g: 0.5, b: 0.46, a: 0.36, drag: 3.4 }); } }
  /** A flak shell bursting in the air */
  puff(p: ArrayLike<number>, k: number) { const r = this.r; this.add({ x: p[0], y: p[1], z: p[2], life: 0.09, s0: 0.8 * k, s1: 1.2 * k, heat: 2.6, r: 0, g: 0, b: 0 }); for (let i = 0; i < 5; i++) this.add({ x: p[0], y: p[1], z: p[2], vx: (r() - 0.5) * 5 * k, vy: (r() - 0.5) * 5 * k, vz: (r() - 0.5) * 5 * k, life: 1.4 + r() * 1.8, s0: 0.5 * k, s1: 1.7 * k, r: 0.018, g: 0.024, b: 0.034 /* cool, or a low sun turns it to rust */, a: 0.82, drag: 3.5 }); }
  /** Everything on fire right now, for whoever lights the ground at night */
  /** Fires in rooms that are no longer there go out. */
  douse(where: (p: Vec3) => boolean) { for (const e of this.em) if (!e.follow && where([e.x, e.y, e.z])) e.until = Math.min(e.until, e.t); }
  get burning() { return this.em.filter((e) => e.fire > 0.25 && e.t < e.until); }
  burn(x: number, y: number, z: number, size: number, fire: number, seconds = 1e9, follow?: THREE.Object3D) { const e: Emitter = { x, y, z, t: 0, until: seconds, size, fire, acc: 0, follow }; this.em.push(e); return e; }

  private fed = 0;
  /** A full load of fuel alight: tall flames you can see the wreck through, and a black column off the top of them. Call it every frame. `first` takes over the dust and smoke already hanging there. */
  blaze(p: ArrayLike<number>, dt: number, k = 1, first = false) {
    const r = this.r, u = (q: number) => (r() * 2 - 1) * q, W = this.wind; if (first) { this.em = this.em.filter((e) => Math.hypot(e.x - p[0], e.z - p[2]) > 8); for (const q of this.ps) if (q.heat < 0.5 && !q.stretch && q.life - q.age > 1.2 && Math.hypot(q.x - p[0], q.z - p[2]) < 30) { const left = 1 - q.age / q.life; q.life = 0.9 + r() * 0.9; q.age = q.life * (1 - left); q.r *= 0.3; q.g *= 0.28; q.b *= 0.26; } }
    for (this.fed += dt * 70; this.fed > 1; this.fed--) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 2.9, c = 1 - d / 3.6; this.add({ x: p[0] + Math.sin(a) * d, y: p[1] - 0.8 + r() * (0.8 + 2.6 * c), z: p[2] + Math.cos(a) * d, vx: W[0] * 0.3 - Math.sin(a) * 0.8, vy: (3 + r() * 5.5 * c) * k, vz: W[2] * 0.3 - Math.cos(a) * 0.8, life: 0.6 + r() * 0.4, s0: (1.1 + 1.3 * c) * k, s1: 0.6, r: 0.02, g: 0.012, b: 0.01, a: 0.7, heat: 1.75, drag: 0.5 });
      if (r() < 0.26) this.add({ x: p[0] + u(1.3) + W[0] * 0.3, y: p[1] + 1.4 + r() * 1.6, z: p[2] + u(1.3) + W[2] * 0.3, vx: W[0] * 0.6 + u(0.6), vy: 4.5 + r() * 3, vz: W[2] * 0.6 + u(0.6), life: 5 + r() * 3.5, s0: 1.9 * k, s1: 8 + r() * 4, r: 0.014, g: 0.013, b: 0.013, a: 0.85, heat: 0.95, drag: 0.16, grav: -0.1 });
    }
  }
  update(dt: number, cam: THREE.Vector3) {
    this.dusty = Math.max(0, this.dusty - dt * 45); const r = this.r, W = this.wind, thin = Math.min(1, 13 / Math.max(1, this.em.length));
    for (const e of this.em) {
      e.t += dt; const far = Math.hypot(e.x - cam.x, e.z - cam.z); e.acc += dt * (far > 500 ? 3.5 : 8) * thin;
      if (e.follow) { e.x = e.follow.position.x; e.z = e.follow.position.z; e.y = e.follow.position.y + 1.6; }
      while (e.acc > 1) { e.acc--; if (this.ps.length > SMOKE) continue; const S = e.size, big = far > 500 ? 1.6 : 1;
        this.add({ x: e.x + (r() - 0.5) * S, y: e.y, z: e.z + (r() - 0.5) * S, vx: W[0] * 0.5, vy: 2.6 + r() * 1.8, vz: W[2] * 0.5, life: 7 + r() * 5, s0: 0.9 * S * big, s1: (5 + r() * 3) * S * big, r: 0.045, g: 0.042, b: 0.04, a: 0.62, drag: 0.25, grav: -0.12 });
        if (e.fire > 0 && far < 700 && r() < e.fire) this.add({ x: e.x + (r() - 0.5) * S * 1.4, y: e.y - 0.3, z: e.z + (r() - 0.5) * S * 1.4, vx: W[0] * 0.2, vy: 1.6 + r() * 2, vz: W[2] * 0.2, life: 0.5 + r() * 0.5, s0: 0.9 * S, s1: 0.35 * S, r: 0.04, g: 0.03, b: 0.03, a: 0.8, heat: 1.25, drag: 0.4 }); }
    }
    this.em = this.em.filter((e) => e.t < e.until);
    this.debris = this.debris.filter((d) => {
      d.t += dt; d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; const g = this.ground(d.m.position.x, d.m.position.z) + 0.05;
      if (d.m.position.y < g) { d.m.position.y = g; d.v.y = Math.abs(d.v.y) * 0.25; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.4); }
      if (d.smoke && d.t < 1.6 && r() < dt * 40) this.add({ x: d.m.position.x, y: d.m.position.y, z: d.m.position.z, life: 1.4, s0: 0.25, s1: 1.1, r: 0.16, g: 0.15, b: 0.14, a: 0.4, vy: 0.5 });
      if (d.t > 14) { this.group.remove(d.m); return false; } return true;
    });
    for (const p of this.ps) { p.age += dt; const k = Math.exp(-p.drag * dt); p.vx = W[0] * 0.7 * (1 - k) * (p.stretch ? 0 : 1) + p.vx * k; p.vz = W[2] * 0.7 * (1 - k) * (p.stretch ? 0 : 1) + p.vz * k; p.vy = p.vy * k - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; if ((p.grav > 2 || p.floor)) { const g = this.ground(p.x, p.z); if (p.y < g) { p.y = g; p.vy *= -0.3; p.vx *= 0.5; p.vz *= 0.5; } } }
    this.ps = this.ps.filter((p) => p.age < p.life);
    const o = this.ps.map((p) => ({ p, d: (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2 })).sort((a, b) => b.d - a.d);
    o.forEach(({ p }, i) => { const t = p.age / p.life, s = p.s0 + (p.s1 - p.s0) * (1 - (1 - t) ** 2.2), a = p.a * (p.life > 1 ? Math.min(1, t * 9) : 1) * (1 - t) ** (p.life > 3 ? 1.1 : 0.8);
      this.a0.setXYZW(i, p.x, p.y, p.z, s); this.a1.setXYZW(i, p.rot, p.heat * (1 - t) ** (p.life > 1 ? 6 : 1.3), p.tile, p.stretch); this.a2.setXYZW(i, p.r, p.g, p.b, a); this.a3.setXYZ(i, p.vx, p.vy, p.vz); });
    this.geo.instanceCount = o.length; for (const a of [this.a0, this.a1, this.a2, this.a3]) { a.clearUpdateRanges(); a.addUpdateRange(0, o.length * a.itemSize); a.needsUpdate = true; }
    for (const l of this.lights) { l.t += dt; l.l.intensity = l.t < 0.5 ? l.p * Math.exp(-l.t * 14) : 0; }
    this.shake *= Math.exp(-dt * 5);
  }
  /** Everything in the air, burning and tumbling, set aside for another lot. Hands back the old one, so a replay can put it back just as it was. */
  swap(o: Air = { ps: [], em: [], debris: [], shake: 0, dusty: 0, lit: this.lights.map(() => ({ t: 9, p: 0, at: new THREE.Vector3() })) }): Air {
    const was: Air = { ps: this.ps, em: this.em, debris: this.debris, shake: this.shake, dusty: this.dusty, lit: this.lights.map((l) => ({ t: l.t, p: l.p, at: l.l.position.clone() })) };
    this.debris.forEach((d) => this.group.remove(d.m)); o.debris.forEach((d) => this.group.add(d.m)); this.ps = o.ps; this.em = o.em; this.debris = o.debris; this.shake = o.shake; this.dusty = o.dusty; this.lights.forEach((l, i) => { l.t = o.lit[i].t; l.p = o.lit[i].p; l.l.position.copy(o.lit[i].at); }); return was;
  }
  clear() { this.ps = []; this.em = []; this.debris.forEach((d) => this.group.remove(d.m)); this.debris = []; this.shake = 0; }
}
