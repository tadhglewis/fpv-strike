import test from 'node:test';
import assert from 'node:assert/strict';
import { atSpot, bounding, chooseTarget, credited, drawsKnife, lob, plan, weight, worthGrenade, flakMiss, flakReach, flakSight, flakSpot, flakStray, gunStray, lead, morale, notice, pickRescuer, reaperHit, rifleHit, shellHit, stabHit, vehicleHit, type Candidate, type Mate } from '../src/combat.ts';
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
test('the machine gun on a carrier is wild at first and worst close up', () => {
  assert.ok(gunStray(60, 0) > gunStray(60, 5) * 2); assert.ok(gunStray(130, 5) > gunStray(30, 5) * 1.5);
});
test('one hit never brings a drone down, and the next screen says what did', async () => {
  const { g } = await battle('lowlands', [{ kind: 'truck', x: X, z: Z }], []); for (let i = 0; i < 20; i++) { g.stock.strike = 1; g.phase = 'pick'; g.launch('strike'); g.flakHit(0, true); assert.ok(!g.drone.crashed, 'first hit'); }
  g.flakHit(0, true); assert.ok(g.drone.crashed); assert.equal(g.down, 'Shot down by a machine gun'); g.dispose();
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
test('a flak crew needs time to find a drone, more in the dark and behind its back', () => {
  assert.ok(flakSight(true) < flakSight(false)); assert.ok(flakSpot(250, false, false, false) > 2.5 && flakSpot(50, false, false, false) < 1.2);
  for (const d of [30, 120, 220]) { const t = flakSpot(d, false, false, false); assert.ok(flakSpot(d, true, false, false) > t); assert.ok(flakSpot(d, false, true, false) > t * 1.5); assert.ok(flakSpot(d, false, false, true) < t / 2, 'it remembers where to look'); }
  assert.ok(flakSpot(120, true, true, false) > 4, 'from behind at night there is time to get there'); assert.ok(flakStray(150, 0, false) > flakStray(150, 5, false) * 1.8, 'the first shells go wide'); assert.ok(flakStray(200, 5, false) > flakStray(60, 5, false));
});
/** One of ours, moved to face an enemy 25 m off who shoots nobody and stays put, with a squad that knows about him. */
const duel = async () => {
  const { g, run } = await battle('lowlands', [], [{ x: X, z: Z, r: 1, n: 1, friend: true, mix: ['rifle'] }, { x: X, z: Z - 25, r: 1, n: 1, mix: ['rifle'] }]); run(0.1); const [a, b] = ['ours', 'theirs'].map((k) => g.squad.find((s) => s.ours === (k === 'ours'))!); b.armed = false;
  const stand = (s: typeof a, x: number, z: number) => { s.pos[0] = x; s.pos[2] = z; s.pos[1] = g.w.ground(x, z); }; stand(a, X, Z); stand(b, X, Z - 25); a.team.contacts.set(b, { t: g.combat.now, p: [...b.pos] }); a.team.last = g.combat.now; a.target = null; a.fired = -99; return { g, run, a, b };
};
test('a man who stopped short of his cover still sees and shoots', async () => {
  assert.ok(atSpot([10, 0, 5], { at: [10, 5], out: [11, 5] }) && atSpot([11, 0, 5], { at: [10, 5], out: [11, 5] }) && !atSpot([10, 0, 9], { at: [10, 5], out: [11, 5] }));
  // Cover he never got to, on the far side of a hill
  const { g, run, a, b } = await duel(); a.spot = { at: [X, Z + 700], out: [X, Z + 701], hide: 'duck', fire: 'kneel', guard: 0.4 }; a.goal = null; a.searched = g.combat.now; let saw = false; const was = g.w.sees.bind(g.w); g.w.sees = (p, q) => p[2] < Z + 300 && was(p, q); run(12, () => { saw ||= a.target === b; }); g.w.sees = was; assert.ok(saw, 'never saw him'); assert.ok(a.fired > 0, 'never fired'); g.dispose();
});
test('a man in cover sees an enemy who has come round behind it', async () => {
  const { g, run, a, b } = await duel(), was = g.w.sees.bind(g.w); // from down behind his wall there is nothing to see; standing up there is
  g.w.sees = (p, q) => p[1] - g.w.ground(p[0], p[2]) > 1.4 && was(p, q); a.spot = { at: [a.pos[0], a.pos[2]], out: [a.pos[0], a.pos[2]], hide: 'duck', fire: 'kneel', guard: 0.4 }; a.goal = null; a.searched = g.combat.now; let saw = false; run(3, () => { saw ||= a.target === b; }); g.w.sees = was; assert.ok(saw); g.dispose();
});
test('a man who cannot quite reach a place stops going round it', async () => {
  const { g, run } = await battle('lowlands', [], [{ x: X, z: Z, r: 1, n: 1, friend: true }]); run(0.5); const s = g.squad[0], goal: [number, number] = [s.pos[0] + 1, s.pos[2]], at = [...s.pos]; s.goal = goal; s.pace = 'walk'; let still = 0; run(8, () => { if (s.goal === goal) { [s.pos[0], s.pos[2]] = [at[0], at[2]]; } else still++; }); assert.ok(still > 0, 'he never gave up'); g.dispose();
});
test('the battle clock runs while another drone is chosen, but not before the first', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'truck', x: X, z: Z, tag: 't' }], [], { stages: [{ id: 'a', radio: [], goals: [{ kind: 'destroy', tag: 't', text: 'x' }] }] }); g.phase = 'pick'; run(3); const was = g.clock; assert.equal(was, 0); g.launch('strike'); run(1); assert.ok(g.clock > 0.9); g.phase = 'pick'; const c = g.clock; run(5); assert.ok(Math.abs(g.clock - c - 5) < 0.1, `${g.clock - c}`); g.dispose();
});
test('the end of a garden fence does not hold a man for good', async () => {
  const { boxAt } = await import('../src/city-mesh.ts'), stopped: number[] = [];
  const { g, run } = await battle('lowlands', [], [{ x: X, z: Z, r: 1, n: 1, friend: true }]); run(0.5); const s = g.squad[0], [x, z] = [s.pos[0], s.pos[2]], y = g.w.ground(x, z);
  const fence = [[0.44, -1.25], [1.95, -3.27]].map(([a, b]) => boxAt({ x: x + a, y, z: z + b, yaw: 4.07 }, 0, 0.775, 0, 2.52, 1.55, 0.1)); for (const b of fence) g.w.grid.add(b);
  for (let k = 0; k < 24; k++) { s.pos[0] = x + (k % 4) * 0.02; s.pos[2] = z - Math.floor(k / 4) * 0.02; s.stuck = 0; const from = s.pos[0]; for (let i = 0; i < 30 * 8 && from - s.pos[0] < 4; i++) { s.goal = [x - 20, z - 1]; s.pace = 'jog'; run(1 / 30); } if (from - s.pos[0] < 4) stopped.push(k); }
  for (const b of fence) g.w.grid.remove(b); assert.deepEqual(stopped, []);
});
test('our people do not halt or get out where nobody can pass', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'carrier', x: X, z: Z, friend: true, troops: 4, track: { pts: [[X, Z], [X, Z - 160]], speed: 5 } }], []); run(1);
  const u = g.units[0] as unknown as { pick(l: boolean): string; troops: number }, d = g.units[0].driver!, look = (d as unknown as { look: { tight: number } }).look, moods = () => new Set(Array.from({ length: 80 }, () => u.pick(false)));
  look.tight = 3; assert.ok(d.narrow); assert.deepEqual([...moods()], ['push']); look.tight = 9; assert.ok(!d.narrow); assert.ok(moods().has('halt'), 'has room to pull over');
});

test('point blank is deadly, and knives are for when there is no room to shoot', () => {
  assert.ok(rifleHit({ dist: 4, guard: 1 }) > 3 * rifleHit({ dist: 30, guard: 1 })); assert.equal(notice({ dist: 4, off: 3 }), 1);
  assert.equal(drawsKnife(10, true), 0); assert.ok(drawsKnife(4, true) > drawsKnife(4, false)); assert.ok(stabHit(true, false) > stabHit(false, false));
});
test('squads that run into each other fight it out, and whoever is left keeps watch', async () => {
  let knives = 0; for (const n of [0, 1, 2]) {
    const x = X + n * 30, { g, run } = await battle('lowlands', [], [{ x, z: Z, r: 3, n: 5, friend: true }, { x, z: Z + 4, r: 3, n: 5 }]), up = (ours: boolean) => g.squad.filter((s) => !s.out && s.ours === ours); run(25, () => { if (g.squad.some((s) => s.duel)) knives++; for (const s of g.squad) if (s.duel && !s.duel.out) assert.ok(s.duel.duel === s, 'fights somebody who is not fighting him'); });
    const ran = [...up(true), ...up(false)].some((s) => s.team.mode === 'break'); assert.ok(!up(true).length || !up(false).length || ran, `${up(true).length} against ${up(false).length} after 25 seconds, and nobody has run`); if (up(true).length && up(false).length) continue; run(4); // time to get up and take their places
    const left = [...up(true), ...up(false)]; for (const s of left) assert.ok(!s.duel && (s.post || s.patient || s.goal && g.combat.busy(s)), 'strolls about among the fallen'); assert.ok(left.some((s) => s.post || s.patient), 'nobody keeps watch');
  } assert.ok(knives > 0, 'nobody ever drew a knife');
});
test('a shell bursts on the wall in its way, and one that misses flies on into what is behind', async () => {
  const { g, run } = await battle('lowlands', [], []), w = g.w, C = g.combat as unknown as { shells: object[] }, wall = { c: [X, w.ground(X, Z) + 2, Z] as [number, number, number], h: [4, 2, 0.2] as [number, number, number], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], r: 5, what: 'wall' }; w.grid.add(wall); run(0.1);
  const hits: number[][] = [], was = g.blast.bind(g); g.blast = (p, size, l, d, by) => { hits.push([...p]); was(p, size, l, d, by); }; const a = [X, w.ground(X, Z) + 2, Z - 60], b = [X, w.ground(X, Z) + 2, Z + 60];
  C.shells.push({ fire: 'shell', p: [...a], a, b, t: 0, T: 0.2, to: null, by: 'theirs', from: [...a], high: 0, smoke: 0, mesh: null }); run(1); w.grid.remove(wall); assert.equal(hits.length, 1); assert.ok(Math.abs(hits[0][2] - (Z - 0.2)) < 0.1, `burst at ${hits[0][2] - Z}`);
});

// ---- what a squad decides
const eyes = { men: 6, us: 6, them: 4, dist: 60, supp: 0.1, room: 25, stale: 5, lost: 0 };
test('a leader pushes when he is ahead, goes round when it is stuck, and gives ground when he is losing', () => {
  assert.equal(plan(eyes), 'push'); assert.equal(plan({ ...eyes, them: 5 }), 'hold'); assert.equal(plan({ ...eyes, them: 5, stale: 30 }), 'flank'); assert.equal(plan({ ...eyes, us: 2, them: 7 }), 'back'); assert.equal(plan({ ...eyes, us: 4, them: 5, lost: 2 }), 'back');
  assert.equal(plan({ ...eyes, busy: true }), 'hold', 'one moves while the other covers'); assert.equal(plan({ ...eyes, supp: 0.6 }), 'hold'); assert.equal(plan({ ...eyes, room: 2 }), 'hold', 'men told to stay put stay');
});
test('a leader counts vehicles too, and looks after the people the mission depends on', () => {
  assert.equal(plan({ ...eyes, us: 5, them: 4 + weight({ kind: 'tank' }) }), 'back'); assert.equal(plan({ ...eyes, armour: true }), 'hold', 'nobody walks up to a tank without a launcher'); assert.ok(weight({ kind: 'tank', launchers: 2 }) < weight({ kind: 'tank' })); assert.equal(weight({ kind: 'truck' }), 0);
  assert.equal(plan({ ...eyes, us: 3, them: 9, need: 50 }), 'help'); assert.notEqual(plan({ ...eyes, us: 3, them: 9, need: 5 }), 'back', 'nobody leaves the wounded behind');
});
test('grenades go over cover, land where they were meant to, and never near our own', () => {
  const o = { dist: 20, hidden: true, bunch: 1, own: 20 }; assert.ok(worthGrenade(o)); assert.ok(!worthGrenade({ ...o, own: 5 }) && !worthGrenade({ ...o, dist: 5 }) && !worthGrenade({ ...o, dist: 60 }) && !worthGrenade({ ...o, hidden: false }));
  const a = [0, 1.6, 0], b = [18, 0, 6], T = 1.3, v = lob(a, b, T), at = [0, 1, 2].map((i) => a[i] + v[i] * T - (i === 1 ? 4.9 * T * T : 0)); at.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-6)); assert.ok(v[1] > 3, 'an arc, not a line');
});
