import test from 'node:test';
import assert from 'node:assert/strict';
import { battle } from './battle.ts';
import { MISSIONS } from '../src/missions.ts';

// The squad at the yard: a truck fetches them, a helicopter takes them home, and without the truck they walk.
const m = MISSIONS.find((x) => x.id === 'pickup')!;
async function play(hit: boolean) {
  // Nobody shoots here: this is about the ride
  const units = m.units.filter((u) => u.friend || u.tag === 'chase'), squads = m.squads.filter((s) => s.friend), stages = m.stages!.map((s) => ({ ...s, spawn: s.spawn?.filter((t) => t === 'truck' || t === 'bird'), goals: s.goals.filter((q) => q.kind !== 'destroy'), limit: s.id === 'hold' ? { s: 1, next: 'truck' } : undefined }));
  const { g, run } = await battle(m.map, units, squads, { ...m, units, squads, stages });
  const D = g.director!, truck = () => g.units.find((u) => u.def.tag === 'truck'), seen: string[] = []; let most = 0, struck = false; g.phase = 'pick'; g.stock.strike = 9; g.launch('strike');
  run(330, () => {
    if (D.state) return; if (g.phase !== 'fly') { g.phase = 'pick'; g.stock.strike = 9; g.launch('strike'); } g.drone.p = [0, 900, 0]; g.drone.v = [0, 0, 0]; g.drone.crashed = false; if (seen.at(-1) !== D.stage.id) seen.push(D.stage.id); most = Math.max(most, truck()?.troops ?? 0); const n = D.tally('team'); assert.equal(n.total + D.boarded, 8, 'nobody is lost count of on the way');
    if (hit && !struck && D.stage.id === 'ride' && truck()!.pos[0] < 440) { struck = true; assert.equal(D.men('team').filter((s) => !s.out).length, 0); truck()!.kill(g.fx); assert.ok(D.men('team').filter((s) => !s.out).length >= 3, 'some of them live'); }
  });
  return { D, seen, most, truck: truck()! };
}
test('everybody climbs into the truck, rides to the field and flies out', async () => {
  const { D, seen, most } = await play(false); assert.deepEqual(seen, ['hold', 'truck', 'ride', 'air']); assert.equal(most, 8); assert.equal(D.boarded, 8); assert.equal(D.state, 'win');
});
test('when the truck is hit the survivors get out and walk the rest', async () => {
  const { D, seen, truck } = await play(true); assert.ok(truck.out); assert.deepEqual(seen.slice(0, 4), ['hold', 'truck', 'ride', 'walk']); assert.ok(seen.includes('air'), 'they never got there'); assert.notEqual(D.state, 'lose');
});

test('whoever is sent against our people is marked, so the player can see who to stop', () => {
  for (const id of ['pickup', 'medevac', 'bird', 'patrol', 'push']) { const m = MISSIONS.find((x) => x.id === id)!;
    for (const s of m.stages!) for (const t of s.spawn ?? []) { const men = m.squads.some((q) => q.tag === t && !q.friend); if (men) assert.ok(s.goals.some((q) => q.kind === 'destroy' && q.tag === t), `${id} ${s.id}: nobody marks ${t}`); } }
});

test('a launch pad put up near the fight stands on level, open ground', async () => {
  const { realWorld } = await import('./realworld.ts'), worlds = new Map<string, Awaited<ReturnType<typeof realWorld>>>(); let n = 0;
  for (const m of MISSIONS) { if (!m.pad) continue; n++; const w = worlds.get(m.map) ?? await realWorld(m.map); worlds.set(m.map, w); w.setOut(m.pad); assert.deepEqual([w.home[0], w.home[2]], [m.pad.x, m.pad.z]);
    const h = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => w.ground(m.pad!.x + a, m.pad!.z + b)); assert.ok(Math.max(...h) - Math.min(...h) < 0.6, `${m.id}: the pad slopes`); assert.equal([...w.grid.near(m.pad.x, m.pad.z, 5)].length, 0, `${m.id}: something stands on the pad`);
    w.setOut(null); assert.deepEqual([w.home[0], w.home[2]], [w.terrain.map.pad.x, w.terrain.map.pad.z]); }
  assert.ok(n >= 7);
});

test('a squad is one mark however far off, and two squads are two', async () => {
  const { bunches } = await import('../src/objectives.ts'), at = (x: number, z: number) => ({ pos: [x, 0, z] });
  assert.deepEqual(bunches([at(0, 0), at(6, 3), at(12, 0), at(200, 0), at(204, 2)], 30).map((b) => b.length), [3, 2]);
});

test('The Colonel: nobody is left behind, and the shooting stops when he says so', async (t) => {
  // The same battle every time: seed 2 used to lose the carrier to a stray shell at the edge of the square
  let z = 2; t.mock.method(Math, 'random', () => { z = (z + 0x6d2b79f5) | 0; let q = Math.imul(z ^ (z >>> 15), 1 | z); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; });
  const m = MISSIONS.find((x) => x.id === 'colonel')!, { g, run } = await battle(m.map, m.units, m.squads, m), D = g.director! as unknown as { live: boolean; stage: { id: string }; stages: { id: string }[]; enter(i: number): void }, go = (id: string) => D.enter(D.stages.findIndex((s) => s.id === id));
  g.units.filter((u) => u.def.tag === 'cars').forEach((u, i) => { u.real = i === 2; }); D.live = true; g.launch('reaper'); run(8); go('choose'); run(5); go('alive');
  const van = g.units.find((u) => u.def.tag === 'snatch')!, ours = () => g.squad.filter((s) => s.squad.tag === 'grab' && s.ours && !s.out), T0 = g.time; let stranded = 0, next = 0;
  // Somebody flying cover: whatever comes near the carrier goes, one at a time
  const cover = () => { if (g.time < next) return; next = g.time + 3; const near = (p: ArrayLike<number>) => Math.hypot(p[0] - van.pos[0], p[2] - van.pos[2]) < 200, u = g.units.find((x) => !x.ours && !x.out && x.def.tag !== 'cars' && near(x.pos)); if (u) g.damage(u, 3); for (const s of g.squad) if (!s.ours && !s.out && !s.yielded && near(s.pos)) { s.hit([0, 0, 0], 1); break; } };
  let gone = false; run(240, () => { if (g.time - T0 < 60) cover(); else if (!gone) { gone = true; for (const u of g.units) if (u.def.tag === 'free' && !u.out) g.damage(u, 3); for (const s of g.squad) if (!s.ours && !s.out && !s.yielded && s.squad.attack === 'real') s.hit([0, 0, 0], 1); } else if (D.stage.id === 'alive') cover(); if (!van.out && !van.arrived && van.speed > 2) stranded = Math.max(stranded, ours().filter((s) => !s.ride).length); });
  assert.equal(stranded, 0, `${stranded} on foot while the carrier drives off`); assert.ok(van.hostage, 'the Colonel is aboard'); assert.ok(Math.hypot(van.pos[0] - 26, van.pos[2] + 376) < 30, `at the square: ${van.pos}`);
  if (D.stage.id !== 'word' && D.stage.id !== 'end') go('word'); run(9); const C = g.combat as unknown as Record<'round' | 'shoot', (...a: unknown[]) => unknown>; let shots = 0; for (const k of ['round', 'shoot'] as const) { const f = C[k].bind(C); C[k] = (...a) => { shots++; return f(...a); }; } run(25);
  const theirs = g.squad.filter((s) => !s.ours && !s.out); assert.equal(shots, 0); assert.ok(theirs.length > 5 && theirs.every((s) => s.yielded && !s.armed), 'all sitting down, empty-handed'); assert.ok(g.units.every((u) => u.ours || u.out || !u.crew), 'and out of their vehicles');
  const score = g.score, man = theirs[0]; g.blast([man.pos[0], man.pos[1] + 0.2, man.pos[2]], 1, 3, null); assert.ok(g.score <= score - 200, 'hurting them costs points');
});
