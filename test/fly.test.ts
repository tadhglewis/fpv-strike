import test from 'node:test';
import assert from 'node:assert/strict';
import { crossing, Ghost, layGates, medalFor, Run, type CourseDef } from '../src/course.ts';
import { Style, Tricks, type Sample, type Trick } from '../src/freestyle.ts';
import { Coach, coachLines, LINES, wording } from '../src/coach.ts';
import { FLY_GROUPS, FLY_MISSIONS, GAPS, spokenFly } from '../src/missions-fly.ts';
import { MAPS } from '../src/maps.ts';
import { blocked, flyCourse, withGates } from './autopilot.ts';
import { realWorld } from './realworld.ts';

const flat = () => 0, DT = 1 / 120;
/** Flies a made-up history: turn rates in degrees a second about the body axes, and velocity, over time. */
function flown(secs: number, f: (t: number) => { w: [number, number, number]; v: [number, number, number] }, more: Partial<Sample> = {}) {
  const T = new Tricks(), out: Trick[] = []; let R = [1, 0, 0, 0, 1, 0, 0, 0, 1], p = [0, 40, 0]; const D = Math.PI / 180;
  for (let i = 0; i < 90; i++) T.step({ p, v: f(0).v, R, w: [0, 0, 0], agl: 40, near: 9, what: '', touch: false, ...more }, DT);
  for (let t = 0; t < secs; t += DT) {
    const q = f(t), w = q.w.map((x) => x * D), a = Math.hypot(...w) * DT; if (a) { const [x, y, z] = w.map((c) => c * DT / a), c = Math.cos(a), s = Math.sin(a), k = 1 - c, M = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k]; R = [0, 1, 2].flatMap((r) => [0, 1, 2].map((e) => R[r * 3] * M[e] + R[r * 3 + 1] * M[3 + e] + R[r * 3 + 2] * M[6 + e])); }
    p = p.map((v, i) => v + q.v[i] * DT); out.push(...T.step({ p, v: q.v, R, w, agl: 40, near: 9, what: '', touch: false, ...more }, DT));
  } return out.map((t) => t.name);
}
const during = (a: number, b: number, w: [number, number, number], v: [number, number, number] = [0, 0, -8]) => (t: number) => ({ w: t >= a && t < b ? w : [0, 0, 0] as [number, number, number], v });

test('rolls and flips are told apart, and counted', () => {
  assert.deepEqual(flown(2, during(0.2, 0.8, [0, 0, -600])), ['Roll']); assert.deepEqual(flown(2, during(0.2, 0.8, [600, 0, 0])), ['Back flip']); assert.deepEqual(flown(2, during(0.2, 0.8, [-600, 0, 0])), ['Front flip']);
  assert.deepEqual(flown(3, during(0.2, 1.4, [0, 0, -600])), ['Roll', 'Double roll']);
});
test('ordinary flying scores nothing', () => {
  assert.deepEqual(flown(4, (t) => ({ w: [0, 0, 160 * Math.sin(t * 6)], v: [0, 0, -14] })), [], 'hard banking'); assert.deepEqual(flown(2, during(0.2, 0.5, [-200, 0, 0])), [], 'nose down');
  assert.deepEqual(flown(4, (t) => ({ w: [0, 90, 0], v: [-Math.sin(t * Math.PI / 2) * 12, 0, -Math.cos(t * Math.PI / 2) * 12] })), [], 'a circle is not a spin'); assert.deepEqual(flown(2, during(0.2, 0.8, [0, 0, -600]), { touch: true }), [], 'tumbling on the ground');
});
test('split-S, yaw spin and dive', () => {
  assert.deepEqual(flown(3, (t) => ({ w: t < 0.4 ? [0, 0, -450] : t < 0.9 ? [360, 0, 0] : [0, 0, 0], v: t > 0.4 && t < 1 ? [0, -9, 0] : [0, 0, t < 0.4 ? -8 : 8] })), ['Split-S']);
  assert.deepEqual(flown(3, during(0.2, 1.2, [0, 360, 0], [0, 0, 0])), ['Yaw spin']); assert.match(flown(4, (t) => ({ w: [0, 0, 0], v: [0, t > 0.5 && t < 2 ? -18 : 0, -5] })).join(), /^Dive \d+ m$/);
});
test('combos multiply by variety, bank in level flight and are lost in a crash', () => {
  const s = new Style(), level: Sample = { p: [0, 40, 0], v: [0, 0, -8], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], w: [0, 0, 0], agl: 40, near: 9, what: '', touch: false }; s.add({ name: 'Roll', kind: 'Roll', pts: 100 }); s.add({ name: 'Back flip', kind: 'Back flip', pts: 100 }); assert.equal(s.mult, 2); assert.equal(s.points, 200);
  s.add({ name: 'Roll', kind: 'Roll', pts: 100 }); assert.equal(s.points, 260, 'a repeat is worth less'); for (let i = 0; i < 400; i++) s.step(level, DT); assert.equal(s.total, 520); s.add({ name: 'Roll', kind: 'Roll', pts: 100 }); s.crash(); assert.equal(s.total, 520); assert.equal(s.points, 0); assert.ok(s.lost);
});

const LINE: CourseDef = { start: { x: 0, z: 10, dir: 0 }, gates: [{ kind: 'gate', x: 0, z: 0, dir: 0 }, { kind: 'hoop', x: 0, z: -20, dir: 0 }, { kind: 'flag', x: 3, z: -40, keep: 'right', dir: 0 }] };
test('a gate counts only when flown through the right way', () => {
  const [g] = layGates(LINE, flat); assert.equal(crossing(g, [0, 1.8, 1], [0, 1.8, -1])?.pass, 'through'); assert.equal(crossing(g, [5, 1.8, 1], [5, 1.8, -1])?.pass, 'missed'); assert.equal(crossing(g, [0, 1.8, -1], [0, 1.8, 1])?.pass, 'back'); assert.equal(crossing(g, [0, 1.8, 3], [0, 1.8, 1]), null);
});
test('splits, laps and the gap to your best', () => {
  const go = (best: Run['best'], v: number, laps?: number) => { const r = new Run(layGates(LINE, flat), laps, best); for (let l = 0; l < (laps ? laps + 1 : 1); l++) for (let z = 5; z > -45; z -= v * DT) { r.step([0, 2.5, z], [0, 2.5, z - v * DT], DT); if (r.done) break; } return r; };
  const a = go(null, 10); assert.ok(a.done); assert.equal(a.splits.length, 3); assert.ok(Math.abs(a.t - 4) < 0.02, `${a.t}`); const b = go({ t: a.t, splits: a.splits }, 20); assert.ok(Math.abs(b.delta! + 2) < 0.02); const c = go(null, 10, 2); assert.ok(c.done); assert.equal(c.of, 7); assert.equal(medalFor(4, 4), 'gold'); assert.equal(medalFor(4, 99), null);
});
test('flying past a gate does not skip it', () => { const r = new Run(layGates(LINE, flat), undefined, null); r.step([0, 1.8, 1], [0, 1.8, -1], DT); assert.equal(r.step([6, 2, -19], [6, 2, -21], DT), 'missed'); assert.equal(r.gate, 1); assert.ok(r.missed); });
test('a ghost comes back where it was flown, in about 170 bytes a second', () => {
  const g = new Ghost([100, 5, 100]), at = (t: number) => [100 + Math.sin(t) * 40, 5 + t, 100 + Math.cos(t) * 40]; for (let t = 0; t < 20; t += 1 / 60) g.record(t, at(t), [0, Math.sin(t / 2), 0, Math.cos(t / 2)]); const s = g.pack(), u = Ghost.unpack(s, [100, 5, 100])!; assert.ok(s.length < 20 * 180);
  for (let t = 0.3; t < 19; t += 0.37) { const q = u.pose(t)!, w = at(t); assert.ok(Math.hypot(...q.p.map((v, i) => v - w[i])) < 0.2, `at ${t}`); } assert.equal(u.pose(30), null); assert.equal(Ghost.unpack('%%%', [0, 0, 0]), null);
});

test('the instructor waits, does not nag, and drops what has been fixed', () => {
  const c = new Coach(), said: string[] = []; let t = 0; const run = (id: keyof typeof LINES | null, s: number, now = false) => { for (const end = t + s; t < end; t += 0.05) { const l = c.step(id, now, 'keys', 0.05); if (l) said.push(`${t.toFixed(0)} ${l.text}`); } };
  run('low', 0.4); run(null, 5); assert.equal(said.length, 0, 'fixed before it was said'); run('low', 9); assert.equal(said.length, 1); run('low', 20); assert.equal(said.length, 3, said.join('\n')); run(null, 6); assert.equal(c.line, '');
});
test('everything spoken is written for the ear, and no part of the flying side talks of war', () => {
  const all = spokenFly(); assert.ok(all.length > 80); assert.equal(new Set(all.map((l) => l.text)).size, all.length); for (const l of all) { assert.equal(l.who, 'coach'); assert.match(l.text, /^[A-Z][A-Za-z ,.']*[.]$/, l.text); assert.ok(l.text.length < 100, l.text); }
  for (const id of Object.keys(LINES) as (keyof typeof LINES)[]) for (const i of ['keys', 'pad', 'radio'] as const) assert.ok(coachLines().some((l) => l.text === wording(id, i)));
  const text = [JSON.stringify(FLY_GROUPS), JSON.stringify(FLY_MISSIONS), JSON.stringify(GAPS), ...all.map((l) => l.text)].join(' '); assert.doesNotMatch(text, /\b(enem\w*|strike (?:the|a)|warhead|bomb\w*|target\w*|troops?|soldier\w*|tank(?! stand)\w*|attack\w*|kill\w*|weapon\w*|army|military|missile\w*|war)\b/i);
});
test('missions are complete', () => {
  const by = (g: string) => FLY_MISSIONS.filter((m) => m.group === g); assert.ok(by('lessons').length >= 5); assert.ok(by('courses').length >= 6); assert.equal(new Set(by('roam').map((m) => m.map)).size, 4); assert.equal(new Set(by('courses').map((m) => m.map)).size, 4);
  for (const m of FLY_MISSIONS) { assert.ok(MAPS[m.map], m.map); assert.equal(m.drones.freestyle, 1); assert.equal(m.drones.strike + m.drones.dropper, 0); if (m.group === 'courses') assert.ok(m.par! > 20 && m.course!.gates.length >= 7); if (m.group === 'roam') assert.ok(GAPS[m.map].length >= 6 && new Set(GAPS[m.map].map((q) => q.name)).size === GAPS[m.map].length); }
});

for (const m of FLY_MISSIONS.filter((q) => q.course)) test(`${m.id}: every gate stands clear and the course can be flown`, async () => {
  const w = await realWorld(m.map); withGates(w, m.course!, (gates) => gates.forEach((g, i) => assert.deepEqual(blocked(w, g), [], `gate ${i + 1}`))); const f = flyCourse(w, m.course!); assert.ok(f.ok, f.why); assert.ok(f.hits.length <= 1, f.hits.join('; ')); if (m.par) assert.ok(f.t > m.par * 0.85 && f.t < m.par * 1.1, `par ${m.par}, flown in ${f.t.toFixed(1)}`);
});
test('there is a way through every named gap', async () => {
  for (const [map, list] of Object.entries(GAPS)) { const w = await realWorld(map); for (const g of layGates({ gates: list.map((q) => ({ ...q, kind: q.dive ? 'dive' as const : 'gap' as const })) }, w.ground)) for (let s = -2.5; s <= 2.5; s += 0.25) { const q = g.p.map((v, k) => v + g.f[k] * s); w.gather(q[0], q[2]); assert.equal(w.collide(q[0], q[1], q[2], 0.3)?.what, undefined, `${map}: ${g.def.name} at ${s}`); } }
});
