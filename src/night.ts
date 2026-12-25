import * as THREE from 'three';
import type { Effects } from './effects';
import type { Unit } from './unit';

// What gives people away after dark: headlights on anything that is driving, and the glow round anything that burns. Pools of light brighten what is already drawn there, so the grass and mud keep their own colours.

const N = 7, POOLS = 28, LAMPS = 96;
interface Pool { /** Heights are only read again when it has moved */ x: number; z: number; yaw: number }

export class NightLights {
  group = new THREE.Group(); private pos = new Float32Array(POOLS * N * N * 3); private uv = new Float32Array(POOLS * N * N * 4); private tone = new Float32Array(POOLS * N * N * 3); private pools: THREE.BufferGeometry; private was: Pool[] = Array.from({ length: POOLS }, () => ({ x: 1e9, z: 0, yaw: 0 }));
  private lampP = new Float32Array(LAMPS * 3); private lampC = new Float32Array(LAMPS * 4); private lamps: THREE.BufferGeometry; private on = new WeakMap<Unit, number>(); private t = 0; private n = 0; private k = 0; private mats: THREE.ShaderMaterial[] = [];
  constructor(private ground: (x: number, z: number) => number) {
    const g = this.pools = new THREE.BufferGeometry(), idx: number[] = [], dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    for (let p = 0; p < POOLS; p++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = p * N * N + j * N + i; this.uv.set([i / (N - 1) * 2 - 1, j / (N - 1), 0, 0], v * 4); if (i < N - 1 && j < N - 1) idx.push(v, v + 1, v + N, v + 1, v + N + 1, v + N); }
    g.setAttribute('position', dyn(this.pos, 3)); g.setAttribute('spot', dyn(this.uv, 4)); g.setAttribute('tone', dyn(this.tone, 3)); g.setIndex(idx);
    // dst * src + dst: light falling on a surface, not paint laid over it
    const pool = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
      vertexShader: 'attribute vec4 spot; attribute vec3 tone; varying vec3 vS; varying vec3 vT; void main(){ vS = spot.xyz; vT = tone; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vS; varying vec3 vT; void main(){ float a; if (vS.z > .5) { float r = length(vec2(vS.x, vS.y*2.-1.)); a = pow(max(0.,1.-r),1.6); }
        else { float y = vS.y, w = .16+.8*y, l = (vS.x+.12)/w, r = (vS.x-.12)/w; a = (exp(-l*l*3.2)+exp(-r*r*3.2))*smoothstep(0.,.1,y)*pow(1.-y,1.5)*smoothstep(1.,.8,abs(vS.x)); } gl_FragColor = vec4(vT*a, 1.); }` });
    const m = new THREE.Mesh(g, pool); m.frustumCulled = false; m.renderOrder = 4;
    const l = this.lamps = new THREE.BufferGeometry(); l.setAttribute('position', dyn(this.lampP, 3)); l.setAttribute('tone', dyn(this.lampC, 4));
    const lamp = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { px: { value: 700 } },
      vertexShader: 'attribute vec4 tone; varying vec3 vT; uniform float px; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); float d = max(1.,-p.z), s = px*tone.a*projectionMatrix[1][1]/d; vT = tone.rgb*min(1.,s/3.); gl_PointSize = clamp(s,3.,420.); p.z += .5; gl_Position = projectionMatrix*p; }',
      fragmentShader: 'varying vec3 vT; void main(){ float r = length(gl_PointCoord-.5)*2.; gl_FragColor = vec4(vT*(exp(-r*r*14.)+.12*max(0.,1.-r)), 1.); }' });
    const q = new THREE.Points(l, lamp); q.frustumCulled = false; q.renderOrder = 11; this.mats.push(pool, lamp); this.group.add(m, q);
  }
  /** One patch of light, `w` across and `len` long, lying on the ground */
  private pool(x: number, z: number, yaw: number, w: number, len: number, round: boolean, r: number, g: number, b: number) {
    if (this.n >= POOLS) return; const p = this.n++, W = this.was[p], base = p * N * N, moved = Math.abs(W.x - x) + Math.abs(W.z - z) > 0.05 || Math.abs(W.yaw - yaw) > 0.004, s = Math.sin(yaw), c = Math.cos(yaw);
    if (moved) { W.x = x; W.z = z; W.yaw = yaw; } for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = base + j * N + i; if (moved) { const a = (i / (N - 1) * 2 - 1) * w / 2, f = round ? (j / (N - 1) - 0.5) * len : j / (N - 1) * len, X = x + c * a - s * f, Z = z - s * a - c * f; this.pos[v * 3] = X; this.pos[v * 3 + 1] = this.ground(X, Z) + 0.3; this.pos[v * 3 + 2] = Z; this.uv[v * 4 + 2] = round ? 1 : 0; } this.tone[v * 3] = r; this.tone[v * 3 + 1] = g; this.tone[v * 3 + 2] = b; }
  }
  private lamp(x: number, y: number, z: number, r: number, g: number, b: number, size: number) { if (this.k >= LAMPS) return; const k = this.k++; this.lampP.set([x, y, z], k * 3); this.lampC.set([r, g, b, size], k * 4); }
  update(dt: number, units: Unit[], fires: Effects['burning'], eye: ArrayLike<number>) {
    this.t += dt; this.n = this.k = 0; const near = (x: number, z: number) => (x - eye[0]) ** 2 + (z - eye[2]) ** 2;
    for (const e of [...fires].sort((a, b) => near(a.x, a.z) - near(b.x, b.z)).slice(0, 12)) { const f = e.fire * (0.8 + 0.2 * Math.sin(this.t * 11 + e.x) * Math.sin(this.t * 7.3 + e.z)), R = 14 + e.size * 9; this.pool(e.x, e.z, 0, R * 2, R * 2, true, 13 * f, 5.2 * f, 1.3 * f); /* and through its own smoke */ this.lamp(e.x, e.y + e.size * 0.5, e.z, 5 * f, 1.5 * f, 0.25 * f, 2.4 + e.size * 2.6); this.lamp(e.x, e.y + e.size * 2, e.z, 1.5 * f, 0.4 * f, 0.06 * f, 5 + e.size * 6); }
    for (const u of units) {
      const S = u.driver?.shape; if (!S) continue; const going = !u.out && u.speed > 0.4, v = Math.min(1, Math.max(0, (this.on.get(u) ?? 0) + (going ? dt * 2 : u.out ? -dt * 4 : -dt / 5))); this.on.set(u, v); if (v < 0.05) continue;
      const s = Math.sin(u.yaw), c = Math.cos(u.yaw), y = u.pos[1] + (S.tracked ? 1.15 : 1), put = (f: number, a: number, r: number, g: number, b: number, z: number) => this.lamp(u.pos[0] - s * f + c * a, y, u.pos[2] - c * f - s * a, r, g, b, z), hw = S.hw * 0.72, F = S.hl + 0.1;
      const ahead = (eye[0] - u.pos[0]) * -s + (eye[2] - u.pos[2]) * -c, facing = Math.min(1, Math.max(0, ahead / Math.max(1, Math.sqrt(near(u.pos[0], u.pos[2]))) + 0.25)); if (facing > 0) for (const a of [-hw, hw]) put(F, a, 7 * v * facing, 6.2 * v * facing, 4.6 * v * facing, 0.55); if (ahead < 0) for (const a of [-hw, hw]) put(-F, a, 1.4 * v, 0.08 * v, 0.04 * v, 0.22);
      this.pool(u.pos[0] - s * F, u.pos[2] - c * F, u.yaw, 20, 30, false, 11 * v, 10 * v, 7.6 * v);
    }
    this.pools.setDrawRange(0, this.n * (N - 1) * (N - 1) * 6); this.lamps.setDrawRange(0, this.k); for (const g of [this.pools, this.lamps]) for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).needsUpdate = true;
  }
  dispose() { this.group.removeFromParent(); this.pools.dispose(); this.lamps.dispose(); this.mats.forEach((m) => m.dispose()); }
}
