import test from 'node:test';
import assert from 'node:assert/strict';
import { bounding, chooseTarget, credited, flakMiss, flakReach, lead, morale, notice, pickRescuer, reaperHit, rifleHit, shellHit, vehicleHit, type Candidate, type Mate } from '../src/combat.ts';
import { battle } from './battle.ts';

const X = 200, Z = 150; // open farmland
const seen = (kind: Candidate['kind'], dist: number, more: Partial<Candidate> = {}): Candidate => ({ kind, dist, seen: true, ...more });
const mate = (x: number, more: Partial<Mate> = {}): Mate => ({ x, z: 0, out: false, supp: 0, busy: false, ...more });

test('men notice what is near, in front of them, moving or firing', () => {
  assert.ok(notice({ dist: 30, off: 0 }) > notice({ dist: 100, off: 0 }));
  assert.ok(notice({ dist: 60, off: 0 }) > notice({ dist: 60, off: 3 }));
  assert.equal(notice({ dist: 150, off: 0 }), 0); assert.ok(notice({ dist: 150, off: 0, firing: true }) > 0);
  assert.ok(notice({ dist: 60, off: 0, low: true }) < notice({ dist: 60, off: 0 }));
});
test('rifle fire is worse far off, at cover, at runners and under fire', () => {
  const o = { dist: 50, guard: 1 }, p = rifleHit(o); assert.ok(p > 0.01 && p < 0.05);
  for (const m of [{ dist: 120 }, { guard: 0.4 }, { running: true }, { prone: true }, { supp: 1 }]) assert.ok(rifleHit({ ...o, ...m }) < p, JSON.stringify(m));
  assert.ok(rifleHit({ dist: 150, guard: 1, marksman: true }) > 3 * rifleHit({ dist: 150, guard: 1 }));
});
test('vehicles shoot at what their guns can hurt', () => {
  const list = [seen('man', 40), seen('truck', 90), seen('tank', 120)];
  assert.equal(chooseTarget('tank', list, 430), 2); assert.notEqual(chooseTarget('apc', list, 280), 2);
  assert.equal(chooseTarget('flak', [seen('truck', 60), seen('heli', 200, { air: true })], 420), 1);
  assert.equal(chooseTarget('tank', [seen('tank', 100, { seen: false }), seen('truck', 900)], 430), -1);
});
test('armour decides what gets through', () => {
  assert.ok(vehicleHit('shell', 'tank', -1) < vehicleHit('shell', 'tank', 1)); assert.ok(vehicleHit('rocket', 'tank', -1) < 0.2);
  for (const k of ['tank', 'apc', 'carrier'] as const) assert.equal(vehicleHit('rifle', k, 0), 0);
  assert.ok(vehicleHit('rifle', 'truck', 0) > 0); assert.ok(vehicleHit('rocket', 'carrier', 0) > vehicleHit('rocket', 'apc', 0));
  assert.ok(shellHit('rocket', 60) > shellHit('rocket', 180)); assert.ok(shellHit('rocket', 60, true) < shellHit('rocket', 60));
});
test('the medic goes first, somebody always covers, and pinned men stay put', () => {
  assert.equal(pickRescuer([0, 0], [mate(5), mate(12)], true), 0); assert.equal(pickRescuer([0, 0], [mate(5), mate(12, { type: 'medic' })], true), 1);
  assert.equal(pickRescuer([0, 0], [mate(5, { supp: 1 }), mate(12), mate(20)], true), 1);
  assert.equal(pickRescuer([0, 0], [mate(5)], true), -1); assert.equal(pickRescuer([0, 0], [mate(5)], false), 0);
});
test('squads break when mostly lost, or facing armour with nothing to stop it', () => {
  const o = { start: 6, up: 6, armour: 1e9, launchers: 0 };
  assert.equal(morale(o), 'hold'); assert.equal(morale({ ...o, up: 2 }), 'break'); assert.equal(morale({ ...o, up: 2, leader: true }), 'hold');
  assert.equal(morale({ ...o, armour: 30 }), 'break'); assert.equal(morale({ ...o, armour: 30, launchers: 1 }), 'hold'); assert.equal(morale({ ...o, armour: 30, support: true }), 'hold');
});
test('half the squad moves at a time', () => { for (let i = 0; i < 6; i++) assert.notEqual(bounding(i, 0), bounding(i, 1)); });
test('turning dodges flak and flying straight does not', () => {
  const p = [0, 50, 0], v = [20, 0, 0], at = lead(p, v, 0.3); assert.ok(flakMiss(lead(p, v, 0.3), at) < 0.01); assert.ok(flakMiss(lead(p, [0, 0, 20], 0.3), at) > 5);
  assert.ok(flakReach(true, 25) < flakReach(true, 0) / 3);
  assert.ok(reaperHit(600, 0.9) < reaperHit(600, 0)); assert.ok(reaperHit(1400, 0) < reaperHit(500, 0));
});
test('a loss counts once, and only when the player caused it', () => {
  assert.equal(credited('you', true, false), true); assert.equal(credited('you', true, true), false); assert.equal(credited('ours', true, false), false); assert.equal(credited(null, true, false), false); assert.equal(credited('you', false, false), false);
});
test('in the field: scoring, rescue, troops and a firefight', async (t) => {
  await t.test('only the player scores for a vehicle', async () => {
    const { g, run } = await battle('lowlands', [{ kind: 'truck', x: X, z: Z }, { kind: 'truck', x: X + 40, z: Z }], []); run(0.5);
    g.damage(g.units[0], 2, '', 'ours'); run(1); assert.ok(g.units[0].out); assert.equal(g.score, 0); assert.equal(g.kills, 0);
    g.damage(g.units[1], 2); run(1); assert.ok(g.units[1].out); assert.equal(g.kills, 1); const s = g.score; g.damage(g.units[1], 2); run(1); assert.equal(g.score, s); g.dispose();
  });
  await t.test('a man already down is worth nothing more', async () => {
    const { g, run } = await battle('lowlands', [], [{ x: X, z: Z, r: 3, n: 1 }]); run(2); const s = g.squad[0]; s.hit([X, 0, Z - 1], 1, false); assert.ok(s.down && s.out);
    g.blast([...s.pos], 1, 5, null); assert.equal(g.kills, 0); assert.equal(g.score, 0); g.dispose();
  });
  await t.test('a teammate goes to a wounded man and treats him', async () => {
    const { g, run } = await battle('lowlands', [], [{ x: X, z: Z, r: 6, n: 4 }]); run(1); const s = g.squad[0]; s.hit([X, 0, Z - 5], 1, false); let held = false; run(45, () => { held ||= !!s.helper; }); assert.ok(held, 'nobody came'); assert.ok(s.safe, 'never treated'); g.dispose();
  });
  await t.test('troops leave a carrier, and those lost aboard count', async () => {
    const { g, run } = await battle('lowlands', [{ kind: 'carrier', x: X, z: Z, troops: 8 }], []); run(1); const u = g.units[0], riders = g.squad.length, aboard = u.troops; assert.equal(riders + aboard, 8);
    g.damage(u, 3); run(2); assert.ok(u.out); assert.ok(g.kills >= 1 && g.kills <= 1 + aboard, `${g.kills}`); assert.ok(g.squad.every((s) => !s.ride)); g.dispose();
  });
  await t.test('two squads fight for a while and leave the score alone', async () => {
    const { g, run } = await battle('lowlands', [], [{ x: X, z: Z - 45, r: 9, n: 7, attack: [X, Z + 45] }, { x: X, z: Z + 45, r: 9, n: 7, friend: true }]);
    run(12); assert.ok(g.squad.filter((s) => !s.out).length >= 9, 'over too soon'); run(90); assert.ok(g.squad.some((s) => s.out), 'nobody was hit'); assert.equal(g.kills, 0); assert.equal(g.score, 0); g.dispose();
  });
});
