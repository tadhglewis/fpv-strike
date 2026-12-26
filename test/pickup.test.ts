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
