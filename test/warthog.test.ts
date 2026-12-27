import test from 'node:test';
import assert from 'node:assert/strict';
import { battle } from './battle.ts';
import { Drone } from '../src/physics.ts';
import { Warthog } from '../src/warthog.ts';
import { GROUPS, MISSIONS } from '../src/missions.ts';
import type { Game } from '../src/game.ts';
import type { MissionDef, UnitDef } from '../src/missions.ts';

const X = 30, Z = 520, stock: Partial<MissionDef> = { drones: { strike: 9, dropper: 9, warthog: 9 }, stages: [{ id: 'a', radio: [], goals: [{ kind: 'hold', text: 'x' }], limit: { s: 1e9 } }] };
const stick = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5, centering: true, events: [], switches: {}, held: false, source: 'keyboard' as const };
const fly = (g: Game, s: number, set: (g: Game) => Partial<typeof stick> = () => ({})) => { for (let i = 0; i < s * 30; i++) g.update(1 / 30, { ...stick, ...set(g) } as never, { x: 0, y: 1e5, z: 0 } as never); };
/** Point it at a place from d metres off, h metres up, gun line and all */
function lineUp(g: Game, at: readonly number[], d = 260, h = 60) { const P = g.hog!; P.p = [at[0], g.w.ground(at[0], at[2] + d) + h, at[2] + d]; P.yaw = P.bank = 0; P.pitch = Math.atan2(at[1] - P.p[1], d); P.line = P.dir; }

test('the Warthog flies in a few campaign missions, slower than a strike drone', () => {
  const in_ = MISSIONS.filter((m) => (m.drones.warthog || m.stages?.some((s) => s.grant?.warthog)) && GROUPS.find((g) => g.id === m.group)!.chapter); assert.ok(in_.length >= 3, in_.map((m) => m.id).join());
  const d = new Drone('strike'); d.reset([0, 300, 0]); d.armed = true; d.mode = 'assist'; d.onGround = false; d.rc.pitch = 1; d.rc.throttle = 0.5; for (let i = 0; i < 12000; i++) d.step(); assert.ok(Warthog.FAST < d.speed, `${Warthog.FAST} against ${d.speed}`);
});
test('it banks to turn, levels itself, and pulls up before the ground and at the edge of the map', async () => {
  const { g } = await battle('lowlands', [], [], stock); g.launch('warthog'); const P = g.hog!, y0 = P.yaw; fly(g, 2, () => ({ roll: 1 })); assert.ok(P.bank < -0.5 && P.yaw < y0, 'right stick turns right'); fly(g, 3); assert.ok(Math.abs(P.bank) < 0.05);
  let low = 1e9; fly(g, 30, () => { low = Math.min(low, P.p[1] - g.w.ground(P.p[0], P.p[2])); return { pitch: 1, throttle: 1 }; }); assert.equal(g.phase, 'fly'); assert.ok(low > 9 && low < 60, `${low} m`); let out = 0; fly(g, 120, () => { out = Math.max(out, Math.abs(P.p[0]), Math.abs(P.p[2])); return {}; }); assert.ok(out < 1200, `${out}`); g.dispose();
});
test('a strafing run knocks out what it is flown at, costs rounds, and every kill scores', async () => {
  for (const kind of ['truck', 'apc', 'tank'] as UnitDef['kind'][]) { const { g } = await battle('lowlands', [{ kind, x: X, z: Z, tag: 't' }], [], stock); g.launch('warthog'); const u = g.units[0]; let bursts = 0; const was = g.shellLands.bind(g); g.shellLands = (h) => { bursts++; was(h); }; fly(g, 0.1); lineUp(g, u.centre); fly(g, 5.5, () => ({ held: true })); assert.ok(u.out, `${kind} has ${u.hp} left`); assert.ok(bursts > 40 && g.hog!.rounds < Warthog.ROUNDS && g.score > 0, `${bursts} ${g.score}`); assert.ok(g.notes.filter((n) => /damaged/.test(n.text)).length <= 2, 'one line for a burst, not one for each round'); g.dispose(); }
});
test('the switch has to be seen off first, and an empty gun sends it home', async () => {
  const { g } = await battle('lowlands', [], [], stock); g.launch('warthog'); const P = g.hog!; fly(g, 1, () => ({ held: true })); assert.equal(P.rounds, Warthog.ROUNDS); fly(g, 0.1); fly(g, 24, () => ({ held: true })); assert.equal(P.rounds, 0); assert.ok(!g.hog); assert.notEqual(g.phase, 'fly'); g.dispose();
});
test('men caught in the burst go down, and ours are left out of the aim', async () => {
  const { g } = await battle('lowlands', [], [{ x: X, z: Z, r: 3, n: 5 }], { ...stock, practice: true }); fly(g, 0.2); g.launch('warthog'); fly(g, 0.1); lineUp(g, g.squad[0].chest); fly(g, 5, () => ({ held: true })); assert.ok(g.squad.filter((s) => s.out).length >= 2); g.dispose();
  const o = await battle('lowlands', [{ kind: 'truck', x: X, z: Z, friend: true }], [], stock); o.g.launch('warthog'); fly(o.g, 0.1); lineUp(o.g, o.g.units[0].centre); fly(o.g, 1); assert.ok(!o.g.hog!.lock); o.g.dispose();
});
test('rounds break what they land on, and a wall in the way stops them', async () => {
  const { g } = await battle('lowlands', [], [], stock), w = g.w, y = w.ground(X, Z), wall = { c: [X, y + 4, Z] as [number, number, number], h: [6, 4, 0.2] as [number, number, number], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], r: 8, what: 'wall' }, hits: number[][] = [], was = w.damage.bind(w); w.damage = (p, size, by) => { hits.push([...p, size]); was(p, size, by); };
  w.grid.add(wall); g.launch('warthog'); fly(g, 0.1); lineUp(g, [X, y + 4, Z]); fly(g, 2, () => ({ held: true })); w.grid.remove(wall); w.damage = was; const on = hits.filter((h) => Math.abs(h[2] - (Z + 0.2)) < 0.3); assert.ok(on.length > 8, `${on.length} of ${hits.length} on the wall`); assert.ok(hits.every((h) => h[3] >= 0.85)); g.dispose();
});
test('it takes far more to bring down than a drone', async () => {
  const { g } = await battle('lowlands', [], [], stock); g.launch('warthog'); for (let i = 0; i < 12; i++) g.flakHit(0.1); assert.equal(g.phase, 'fly'); assert.ok(g.hog!.hp > 0.3); for (let i = 0; i < 12 && g.hog; i++) g.flakHit(0.1); assert.ok(!g.hog); assert.match(g.reviewText, /shot down/); g.dispose();
  const s = await battle('lowlands', [], [], stock); s.g.launch('strike'); for (let i = 0; i < 12; i++) s.g.flakHit(0.1); assert.ok(s.g.drone.crashed); s.g.dispose();
});
