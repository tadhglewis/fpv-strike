// Records runs round every race course and lesson with the original rules, for the Godot port to replay: npx tsx tools/compare/golden-course.ts
import { writeFileSync } from 'node:fs';
import { layGates, crossing, Run, Ghost, medalFor, type Best } from '../../src/course';
import { FLY_MISSIONS } from '../../src/missions-fly';
import { rng } from '../../src/noise';
import type { Vec3 } from '../../src/physics';
const ground = (x: number, z: number) => Math.sin(x * 0.11) * 1.5 + Math.cos(z * 0.07) * 2, out = [];
for (const m of FLY_MISSIONS) {
  if (!m.course) continue; const c = m.course, gates = layGates(c, ground), r = rng(m.id.length * 31 + c.gates.length), dt = 1 / 60;
  const fly = (best: Best | null, speed: number) => {
    const run = new Run(gates, c.laps, best), path: number[][] = [], ev: unknown[] = [], ghost = new Ghost(gates[0].p); let p: Vec3 = [c.start.x, ground(c.start.x, c.start.z) + 1, c.start.z], q: [number, number, number, number] = [0, 0, 0, 1];
    // From gate to gate through a point before and behind each, sometimes wide of it or backwards first, as a person would
    const pts: Vec3[] = []; for (let k = 0; k < run.of; k++) { const g = gates[k % gates.length], at = (s: number, wide = 0): Vec3 => [0, 1, 2].map((i) => g.p[i] + g.f[i] * s + g.r[i] * wide) as Vec3, x = r(); if (x < 0.12) pts.push(at(-4, g.w / 2 + 3), at(4, g.w / 2 + 3), at(5, g.w / 2 + 6), at(-5, g.w / 2 + 40)); else if (x < 0.2) pts.push(at(5, g.w / 2 + 40), at(5), at(-5)); pts.push(at(-4), at(4)); }
    for (const to of pts) for (let l = 9; l > 1e-6;) { const a: Vec3 = [...p], d = to.map((v, i) => v - p[i]); l = Math.hypot(...d); const s = Math.min(1, (speed * dt) / (l || 1)); p = p.map((v, i) => v + d[i] * s) as Vec3; if (s === 1) l = 0; const y = Math.atan2(-d[0], -d[2]) / 2; q = [0, Math.sin(y), 0, Math.cos(y)]; path.push([...p]); const e = run.step(a, p, dt); if (run.running || e) ghost.record(run.t, p, q); if (e) ev.push([path.length - 1, e, run.gate, run.lap, run.t, run.delta, run.target?.i ?? -1, run.after?.i ?? -1, run.last?.i ?? -1]); }
    return { best, start: [c.start.x, ground(c.start.x, c.start.z) + 1, c.start.z], path, ev, t: run.t, done: run.done, splits: run.splits, ghost: ghost.pack(), poses: [0, 0.31, 1.77, run.t * 0.5, run.t - 0.4, run.t + 1].map((t) => [t, ghost.pose(t)]) };
  };
  const a = fly(null, 19), b = fly({ t: a.t, splits: a.splits }, 21); out.push({ id: m.id, course: c, par: m.par ?? 0, medal: m.par ? [0.9, 1.2, 1.5, 1.7].map((k) => medalFor(m.par!, m.par! * k)) : [], gates: gates.map((g) => [g.p, g.f, g.r, g.u, g.w, g.tall]), runs: [a, b] });
}
void crossing; writeFileSync(new URL('../../godot/test/golden-course.json', import.meta.url), JSON.stringify(out)); console.log(out.length, 'courses,', out.reduce((s, o) => s + o.runs.reduce((n, r) => n + r.ev.length, 0), 0), 'gate events');
