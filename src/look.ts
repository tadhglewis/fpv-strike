// Looking round a map with no mission on it: a camera that flies where you point it, through anything but the ground.
import type { Controls } from './input';
import type { Vec3 } from './physics';

/** Somewhere to look round, and where you start: x, height above the ground, z, and the compass course you face */
export interface Sight { map: string; name: string; text: string; from: [number, number, number, number] }
export const SIGHTS: Sight[] = [
  { map: 'kesten', name: 'Kesten', text: 'The city as the war has left it', from: [-452, 12, -5, 69] },
  { map: 'downtown', name: 'Kesten before the war', text: 'The same streets, undamaged', from: [-452, 12, -5, 69] },
  { map: 'lowlands', name: 'Borova', text: 'Village, fields and trenches', from: [20, 14, 640, 0] },
  { map: 'works', name: 'Kesten Works', text: 'The factory in the hills', from: [-60, 24, 200, 0] },
  { map: 'euroa', name: 'Euroa farm', text: 'Hills, gums and a woolshed', from: [20, 16, -400, 0] },
  { map: 'home', name: 'Euroa town', text: 'Streets and rooftops', from: [80, 16, 180, 330] },
];

const soft = (v: number, d = 0.07) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d), clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export class LookAround {
  p: Vec3; /** Radians, turning left */ yaw: number; pitch = -0.06; v: Vec3 = [0, 0, 0]; private turning = 0; /** Seconds since it began, for the key hint */ t = 0;
  constructor(s: Sight, private ground: (x: number, z: number) => number, private edge: number) { const [x, up, z, dir] = s.from; this.p = [x, ground(x, z) + up, z]; this.yaw = -dir * Math.PI / 180; }
  /** Same sticks as a drone: throttle climbs, yaw turns, pitch and roll slide. It stops when you let go. */
  step(dt: number, c: Pick<Controls, 'roll' | 'pitch' | 'yaw' | 'throttle'>, fast: boolean) {
    this.t += dt; const top = fast ? 60 : 14, k = 1 - Math.exp(-dt * 5), s = Math.sin(this.yaw), q = Math.cos(this.yaw), f = soft(c.pitch) * top, r = soft(c.roll) * top, want: Vec3 = [-s * f + q * r, soft((c.throttle - 0.5) * 2, 0.12) * top * 0.6, -q * f - s * r];
    for (let i = 0; i < 3; i++) { this.v[i] += (want[i] - this.v[i]) * k; this.p[i] += this.v[i] * dt; }
    this.turning += (soft(c.yaw) * 2.6 - this.turning) * (1 - Math.exp(-dt * 9)); this.yaw -= this.turning * dt;
    this.p[0] = clamp(this.p[0], -this.edge, this.edge); this.p[2] = clamp(this.p[2], -this.edge, this.edge); const g = this.ground(this.p[0], this.p[2]); this.p[1] = clamp(this.p[1], g + 0.4, g + 600);
  }
  /** Dragged with the mouse, in pixels */
  drag(x: number, y: number) { this.yaw += x * 0.0032; this.pitch = clamp(this.pitch + y * 0.0032, -1.5, 1.2); }
}
