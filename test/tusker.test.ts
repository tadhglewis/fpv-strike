import test from 'node:test';
import assert from 'node:assert/strict';
import { battle as field } from './battle.ts';
import { buildStatics } from '../src/buildings.ts';
import { Destruction } from '../src/destruction.ts';
import { cannonHit } from '../src/combat.ts';
import { DEFAULT_TUNE, Drone } from '../src/physics.ts';
import type { Game } from '../src/game.ts';
import type { Vec3 } from '../src/physics.ts';
import type { SquadDef, UnitDef } from '../src/missions.ts';

const { MISSIONS, GROUPS } = await import('../src/missions.ts'), { ROUNDS } = await import('../src/game.ts');
const X = 200, Z = 150; // open farmland
const battle = (units: UnitDef[], squads: SquadDef[]) => field('lowlands', units, squads, { drones: { strike: 9, dropper: 9, tusker: 9 } });
/** Hold it still in the air at `from`, looking at `at`, with the trigger held. */
function lay(g: Game, from: Vec3, at: ArrayLike<number>) {
  const d = g.drone, x = at[0] - from[0], y = at[1] - from[1], z = at[2] - from[2], yaw = Math.atan2(-x, -z), up = Math.atan2(y, Math.hypot(x, z)) - g.gunTilt * Math.PI / 180, [a, b, c, e] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(up / 2), Math.cos(up / 2)];
  d.p = [...from]; d.v = [0, 0, 0]; d.w = [0, 0, 0]; d.q = [b * c, a * e, -a * c, b * e]; d.armed = true; d.onGround = false; d.crashed = false; g.trigger = true;
}
const away = (g: Game, x: number, z: number, up: number): Vec3 => [x, g.w.ground(x, z) + up, z];

test('a few campaign missions have one, and it starts with a full load', async () => {
  const has = MISSIONS.filter((m) => m.drones.tusker); assert.deepEqual(has.map((m) => m.id), ['trench', 'line', 'last']); for (const m of has) assert.ok(GROUPS.find((q) => q.id === m.group)!.chapter, m.id);
  const { g } = await battle([], []); assert.equal(g.spare, 27); g.launch('tusker'); assert.equal(g.stock.tusker, 8); assert.equal(g.rounds, ROUNDS); assert.equal(g.drone.type, 'tusker'); assert.ok(!g.firing); g.dispose();
});
test('it is slower than the strike drone', () => {
  const top = (t: 'strike' | 'tusker') => { const d = new Drone(t, { ...DEFAULT_TUNE, angleLimit: 68 }); d.reset([0, 3000, 0]); d.armed = true; d.mode = 'angle'; d.rc.pitch = d.rc.throttle = 1; for (let i = 0; i < 9000; i++) d.step(); return Math.hypot(d.v[0], d.v[2]); }; assert.ok(top('tusker') < top('strike') * 0.85);
});
test('the cannon chews through thin skins, and armour only from behind or above', () => {
  assert.ok(cannonHit('truck', 0, 0) > cannonHit('apc', 0, 0)); assert.ok(cannonHit('apc', 0, 0) > cannonHit('tank', 1, 0)); assert.ok(cannonHit('tank', 1, 0) > cannonHit('tank', -1, 0) * 5); assert.ok(cannonHit('tank', -1, 0.9) > cannonHit('tank', -1, 0));
});
test('a truck sparks, smokes and burns, and counts once', async () => {
  const { g, run } = await battle([{ kind: 'truck', x: X, z: Z }], []); run(0.5); g.launch('tusker'); const u = g.units[0], n = { spark: 0, burn: 0, kick: 0 }; for (const k of ['spark', 'burn', 'kick'] as const) (g.fx as unknown as Record<string, unknown>)[k] = () => { n[k]++; };
  const at = away(g, X, Z + 70, 18); let half = false; run(3, () => { lay(g, at, u.centre); half ||= u.alive && u.hp < 0.6; }); assert.ok(half, 'it wears down first'); assert.ok(!u.alive); assert.equal(g.kills, 1); assert.ok(n.spark > 5 && n.burn > 1, JSON.stringify(n)); assert.ok(g.rounds < ROUNDS - 30 && g.rounds > ROUNDS - 60, `${g.rounds}`); assert.ok(g.notes.length <= 3, 'one note for the lot'); g.dispose();
});
test('men in the line of fire go down, and the rest keep their heads down', async () => {
  const { g, run } = await battle([], [{ x: X, z: Z, r: 5, n: 6 }]); run(2); g.launch('tusker'); const at = away(g, X, Z + 60, 18); let ducked = false; run(4, (q) => { const s = q.squad.find((m) => !m.out); if (s) lay(q, at, s.chest); ducked ||= q.squad.some((m) => !m.out && m.supp > 0.3); }); assert.ok(g.squad.filter((s) => s.out).length >= 2); assert.equal(g.kills, g.squad.filter((s) => s.out).length); assert.ok(ducked); g.dispose();
});
test('walls break where the rounds land, and nothing behind them is hit first', async () => {
  const { g, run } = await battle([], []), w = g.w, st = buildStatics(w.terrain, w.terrain.map), parts = st.kit.build(w.mats); for (const b of new Set(w.grid.near(0, 0, 1000))) if (b.what === 'wall') w.grid.remove(b); st.kit.boxes.forEach((b) => w.grid.add(b)); const D = w.destruction = new Destruction(st.kit, parts, w.mats, w.grid, w.ground); run(0.5); g.launch('tusker'); const s = D.sites.filter((q) => q.vol > 20 && q.r < 14).sort((a, b) => a.vol - b.vol)[0], aim: Vec3 = [s.at.x, g.w.ground(s.at.x, s.at.z) + 1.5, s.at.z], at = away(g, s.at.x + 5, s.at.z + 45, 12), hits: Vec3[] = [], was = g.w.damage.bind(g.w); let slow = 0;
  g.w.damage = (p, size, by) => { hits.push([...p]); const t = performance.now(); was(p, size, by); slow = Math.max(slow, performance.now() - t); }; run(2, () => lay(g, at, aim)); g.trigger = false; run(3); console.log(`${hits.length} rounds, slowest ${slow.toFixed(1)} ms, standing ${D.standing(s.id).toFixed(2)}`); g.w.damage = was;
  assert.ok(hits.length > 15); for (const p of hits) assert.ok(Math.hypot(p[0] - s.at.x, p[2] - s.at.z) < s.r + 3); assert.ok(D.standing(s.id) < 0.98); assert.ok(D.standing(s.id) > 0, 'two seconds do not flatten it'); g.dispose(); assert.ok(g.w.destruction!.standing(s.id) > 0.99);
});
test('it takes hits that would finish the others, but not for ever', async () => {
  const { g } = await battle([], []); g.launch('tusker'); let n = 0; while (!g.drone.crashed && n < 50) { g.drone.armed = true; g.flakHit(0); n++; } assert.equal(n, 5); assert.equal(g.down, 'Shot down by flak'); g.phase = 'pick'; g.launch('strike'); n = 0; while (!g.drone.crashed && n < 50) { g.flakHit(0); n++; } assert.equal(n, 2); g.dispose();
});
test('an empty gun says so, the pad fills it, and nothing fires from the ground', async () => {
  const { g, run } = await battle([{ kind: 'howitzer', x: -500, z: -500, primary: true }], []); g.launch('tusker'); const d = g.drone, at = away(g, X, Z, 30); run(25, () => { if (g.rounds) lay(g, at, [X, 0, Z - 60]); else { d.p = [...at]; d.v = [0, 0, 0]; } }); assert.equal(g.rounds, 0); assert.ok(g.notes.some((q) => q.text.startsWith('Out of rounds')));
  g.hull = 0.4; const h = g.w.home; d.reset([h[0], h[1] + 0.25, h[2]], 0); d.armed = true; run(5); assert.equal(g.rounds, ROUNDS); assert.equal(g.hull, 1); assert.ok(d.onGround && g.trigger && !g.firing); g.dispose();
});
