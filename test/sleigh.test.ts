import test from 'node:test';
import assert from 'node:assert/strict';
import { battle } from './battle.ts';
import { DroneModel } from '../src/drone-model.ts';
import { LOAD } from '../src/game.ts';
import { AIRFRAMES, type Vec3 } from '../src/physics.ts';
import type { GoalDef } from '../src/missions.ts';

const REST = { kind: 'truck', x: -400, z: -400 } as const;

test('the sleigh flies like the dropper, with a team in front and six presents behind', async () => {
  assert.deepEqual({ ...AIRFRAMES.sleigh, name: '' }, { ...AIRFRAMES.dropper, name: '' }); const { g } = await battle('lowlands', [REST], []), m = new DroneModel(g.w.mats, 'sleigh', AIRFRAMES.sleigh.wheelbase, AIRFRAMES.sleigh.propD); assert.equal(m.bombs.length, LOAD); g.dispose();
});
test('every mission with a choice of drone has one sleigh in the box, and it is worth no points and no medal', async () => {
  const { g } = await battle('lowlands', [REST], []), n = g.spare; assert.equal(g.stock.sleigh, 1); g.launch('sleigh'); assert.equal(g.type, 'sleigh'); assert.equal(g.bombsLeft, LOAD); assert.equal(g.stock.sleigh, 0); assert.equal(g.spare, n); g.dispose();
  const f = await battle('lowlands', [], [], { drones: { strike: 0, dropper: 0, freestyle: 1 } }); assert.equal(f.g.stock.sleigh, 0, 'not on the flying side'); f.g.dispose();
});
test('a present goes off where it lands, and Santa laughs each time', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150 }, REST], []); let laughs = 0; g.snd = new Proxy({}, { get: (_, k) => (k === 'hohoho' ? () => { laughs++; } : () => undefined) }) as never;
  run(1); g.launch('sleigh'); const d = g.drone, u = g.units[0], y = u.pos[1], hang = () => { d.p = [200, y + 35, 150] as Vec3; d.v = [0, 0, 0]; d.crashed = false; }; d.armed = true; g.flightT = 5; hang(); run(0.3, hang); g.fire(); assert.equal(g.bombsLeft, LOAD - 1); assert.equal(laughs, 0); run(5, hang);
  assert.ok(!u.alive, 'as hard as a bomb'); assert.equal(laughs, 1); assert.ok(g.notes.some((n) => n.text === 'Santa: Ho ho ho!')); g.dispose();
  const e = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150 }, REST], []); e.run(1); e.g.launch('dropper'); e.g.drone.armed = true; e.g.fire(); assert.ok(!e.g.bombs[0].gift, 'only from the sleigh'); e.g.dispose();
});
test('a mission is not over while the sleigh is still in the box', async () => {
  const { g, run } = await battle('lowlands', [{ ...REST, primary: true }], [], { drones: { strike: 1, dropper: 0 } }); const lose = () => { g.drone.crashed = true; run(12, () => { if (g.phase === 'fly') g.drone.crashed = true; }); };
  g.launch('strike'); lose(); assert.equal(g.phase, 'pick'); g.launch('sleigh'); lose(); assert.equal(g.phase, 'over'); assert.ok(!g.result!.win); g.dispose();
});
test('where supplies are wanted the sleigh carries them too', async () => {
  const goals = [{ kind: 'deliver', at: [0, 0], text: 'Drop supplies' }] as GoalDef[], { g, run } = await battle('lowlands', [REST], [], { drones: { strike: 1, dropper: 0 }, stages: [{ id: 'a', goals }] }); g.launch('sleigh'); run(0.5); assert.equal(g.director!.state, '', 'it can still be done'); g.drone.armed = true; g.fire(); assert.ok(g.bombs[0].supply && !g.bombs[0].gift); g.dispose();
});
