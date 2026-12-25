// Flies a course with the real physics and a simple follower, to prove that it can be flown and to see how long it takes.
import { Vector3, CatmullRomCurve3 } from 'three';
import { DT, Drone, type Vec3 } from '../src/physics.ts';
import { crossing, layGates, Run, yawOf, type CourseDef, type Gate } from '../src/course.ts';
import { gateBoxes } from '../src/gates.ts';
import type { World } from '../src/world.ts';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Puts a course's gear in the world for as long as `f` runs. */
export function withGates<T>(w: World, c: CourseDef, f: (gates: Gate[]) => T): T {
  const gates = layGates(c, w.ground), boxes = gates.flatMap((g) => gateBoxes(g, w.ground)); boxes.forEach((b) => w.grid.add(b)); try { return f(gates); } finally { boxes.forEach((b) => w.grid.remove(b)); }
}
/** Solid things standing in a gate's opening, or within `run` metres before and after it. */
export function blocked(w: World, g: Gate, run = 2.5): string[] {
  const out = new Set<string>(), pass = g.def.kind === 'flag' || g.def.kind === 'pylon', dive = g.def.kind === 'dive';
  for (let s = -run; s <= run; s += 0.5) for (let a = -0.7; a <= 0.7; a += 0.35) for (let b = -0.6; b <= 0.61; b += 0.3) {
    if (pass && (b > -0.2 || Math.abs(a) > 0.36)) continue; if (g.def.kind === 'hoop' && Math.hypot(a, b) > 0.75) continue;
    const q = [0, 1, 2].map((k) => g.p[k] + g.f[k] * s + g.r[k] * a * g.w / 2 + g.u[k] * b * g.tall / 2); w.gather(q[0], q[2]); const c = w.collide(q[0], q[1], q[2], 0.2); if (c) out.add(`${c.what} at ${s.toFixed(1)}`); if (!dive && q[1] - w.ground(q[0], q[2]) < 0.15) out.add(`ground at ${s.toFixed(1)}`);
    for (const t of w.forest.trees) if (Math.abs(t.x - q[0]) < 9 && Math.abs(t.z - q[2]) < 9 && Math.hypot(t.x - q[0], t.z - q[2]) < w.forest.crownOf(t) * 0.85 && q[1] - w.ground(t.x, t.z) < t.h && q[1] - w.ground(t.x, t.z) > t.h * 0.2) out.add(`leaves at ${s.toFixed(1)}`);
  } return [...out];
}
export interface Flight { ok: boolean; t: number; why: string; gate: number; hits: string[]; len: number; path: Vec3[] }
/** Top speed and cornering are those of a tidy pilot, not a machine: vmax m/s and g m/s2. */
export function flyCourse(w: World, c: CourseDef, vmax = 13, grip = 7): Flight {
  return withGates(w, c, (gates) => {
    const run = new Run(gates, c.laps, null), d = new Drone('freestyle', undefined, { groundHeight: w.ground, collide: w.collide }), s = c.start, home: Vec3 = [s.x, w.ground(s.x, s.z) + 0.09, s.z]; d.reset(home, yawOf(s.dir)); d.mode = 'assist'; d.armed = true;
    const pts: Vector3[] = [new Vector3(home[0], home[1] + 2, home[2])], N = run.of;
    for (let i = 0; i < N; i++) { const g = gates[i % gates.length], P = new Vector3(...g.p), F = new Vector3(...g.f); if (g.def.kind === 'dive') { pts.push(P.clone().add(new Vector3(-g.u[0] * 1.5, 5, -g.u[2] * 1.5)), P.clone().add(new Vector3(0, 1, 0)), P.clone().add(new Vector3(0, -1.6, 0)), P.clone().add(new Vector3(g.u[0] * 5, -g.def.h! + 2.4, g.u[2] * 5))); continue; } if (g.def.kind === 'flag' || g.def.kind === 'pylon') { P.set(g.def.x, 0, g.def.z).addScaledVector(new Vector3(...g.r), (g.def.keep === 'left' ? 1 : -1) * 2.6); P.y = w.ground(P.x, P.z) + 2.4; pts.push(P); continue; } pts.push(P.clone().addScaledVector(F, -3.5), P, P.clone().addScaledVector(F, 3.5)); }
    const e = gates[(N - 1) % gates.length]; pts.push(new Vector3(...e.p).addScaledVector(new Vector3(...e.f), 25)); const curve = new CatmullRomCurve3(pts, false, 'centripetal'); curve.arcLengthDivisions = pts.length * 60; const len = curve.getLength(), n = Math.ceil(len / 0.5), way = curve.getSpacedPoints(n), dives = gates.filter((g) => g.def.kind === 'dive'); way.forEach((p) => { p.y = Math.max(p.y, w.ground(p.x, p.z) + 1.2); }); const top = way.map((p, i) => { if (dives.some((g) => Math.hypot(p.x - g.p[0], p.z - g.p[2]) < 7)) return 2.2; const a = way[Math.max(0, i - 3)], b = way[Math.min(n, i + 3)], u = p.clone().sub(a), v = b.clone().sub(p), k = u.angleTo(v) / Math.max(0.3, (u.length() + v.length()) / 2), steep = Math.abs(b.y - a.y) / Math.max(0.1, a.distanceTo(b)); return Math.min(vmax, Math.sqrt(grip / Math.max(1e-3, k)), 5 / Math.max(0.2, steep)); });
    for (let i = n - 1; i >= 0; i--) top[i] = Math.min(top[i], Math.sqrt(top[i + 1] ** 2 + 2 * 5 * 0.5));
    const lean = d.tune.angleLimit * Math.PI / 180; let at = 0, t = 0, stuck = 0, prev: Vec3 = [...d.p]; const hits: string[] = [], F = 1 / 60, path: Vec3[] = [];
    while (t < 400) {
      let best = 1e9, k = at; for (let i = at; i < Math.min(n, at + 40); i++) { const q = way[i], l = Math.hypot(q.x - d.p[0], q.y - d.p[1], q.z - d.p[2]); if (l < best) { best = l; k = i; } } stuck = k > at ? 0 : stuck + F; at = k;
      const sp = Math.hypot(d.v[0], d.v[2]), aim = way[Math.min(n, at + Math.round(2 + sp * 0.7))], hi = way[Math.min(n, at + Math.round(1 + sp * 0.35))], want = Math.min(top[at], top[Math.min(n, at + Math.round(sp * 0.4))]), dx = aim.x - d.p[0], dz = aim.z - d.p[2], l = Math.hypot(dx, dz) || 1, R = d.matrix(), fl = Math.hypot(R[2], R[8]) || 1, nx = -R[2] / fl, nz = -R[8] / fl, ex = dx / l * want + (way[at].x - d.p[0]) * 1.6 - d.v[0], ez = dz / l * want + (way[at].z - d.p[2]) * 1.6 - d.v[2], fwd = ex * nx + ez * nz, side = -ex * nz + ez * nx, off = Math.atan2(-dx * nz + dz * nx, dx * nx + dz * nz);
      // Bank for the bend that is coming, a fifth of a second early
      const m = Math.min(n - 4, at + Math.round(sp * 0.4)), A = way[Math.max(0, m - 3)], B = way[Math.max(0, m)], C = way[m + 3], a1 = Math.atan2(B.x - A.x, A.z - B.z), a2 = Math.atan2(C.x - B.x, B.z - C.z), bend = clamp(sp * sp * Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)) / 1.5, -grip * 1.3, grip * 1.3);
      Object.assign(d.rc, { pitch: clamp(fwd * 0.09 + want * 0.018, -0.7, 0.7), roll: clamp(side * 0.11 + Math.atan(bend / 9.8) / lean, -0.85, 0.85), yaw: clamp(off * 1.2, -1, 1), throttle: clamp(0.5 + (hi.y - d.p[1]) * 0.3, 0, 1) });
      w.gather(d.p[0], d.p[2]); d.impact = null; for (let i = 0; i < Math.round(F / DT); i++) d.step(); t += F; const im = d.impact as { what: string } | null; if (im) hits.push(`${im.what} ${d.p.map((v) => v.toFixed(1))}`); const r = run.step(prev, d.p, F); prev = [...d.p]; if (Math.round(t * 60) % 15 === 0) path.push([...d.p]);
      const end = (why: string, ok = false): Flight => ({ ok, t: run.t, why, gate: run.gate, hits, len, path }); if (d.crashed) return end(`crashed at ${d.p.map((v) => v.toFixed(1))}`); if (r === 'done') return end('', true); if (r === 'missed') return end(`missed gate ${run.gate + 1} at ${d.p.map((v) => v.toFixed(1))}`); if (stuck > 6) return end(`stuck at ${d.p.map((v) => v.toFixed(1))}`);
    } return { ok: false, t, why: 'too slow', gate: run.gate, hits, len, path };
  });
}
void crossing;
