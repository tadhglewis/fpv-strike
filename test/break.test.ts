import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { addHole, BreakTable, Breaks, BURNT, fails, insides, solids, WHOLE, type Body, type Hole, type Stray, type Target } from '../src/city-break';
import { anyFront, layout } from '../src/city-front';
import { breach } from '../src/destruction';
import { ColliderGrid, type Box } from '../src/kit';

const house = (w = 11, d = 11, n = 4): Body => { const L = layout(anyFront(w, n, 7, true), w, d, 7, [0, 1]); return { w, d, floors: L.front.floors, eave: L.eave, roof: L.front.roof, rise: L.top - L.eave, col: 0, faces: L.faces }; };
const hit = (x: number, y: number, z: number, size: number): Hole => ({ x, y, z, r: breach(size), soot: 0.5 });
const frame = { x: 0, y: 0, z: 0, yaw: 0 }, DRONE = 3.2, HELLFIRE = 7, BOMB = 40;
const world = (b: Body) => {
  const grid = new ColliderGrid(), all = new Set<Box>(), whole: Box = { c: [0, b.eave / 2, -b.d / 2], h: [b.w / 2, b.eave / 2, b.d / 2], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], r: 12, what: 'wall' }, falls: number[] = [], slots: number[] = [], add = (q: Box) => { grid.add(q); all.add(q); }, remove = (q: Box) => { grid.remove(q); all.delete(q); }; add(whole);
  const geo = new THREE.BoxGeometry(b.w, b.eave, b.d); geo.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(geo.getAttribute('position').count * 4), 4));
  const t: Target = { id: 1, body: b, M: new THREE.Matrix4(), frame, seed: 3, tile: 0x6a4f44, geo: () => [geo, geo, geo], mark: (s) => slots.push(s), boxes: [whole] }, m = new THREE.Material(), B = new Breaks(new BreakTable(), { merged: m, shade: m, add, remove, toss: () => {}, dust: () => {}, burn: () => {}, fall: (_a, v) => falls.push(v), stale: () => {} });
  return { grid, all, whole, t, B, falls, slots, run: (s: number) => { for (let i = 0; i < s * 60; i++) B.update(1 / 60); } };
};

test('one drone makes a hole in a house, a guided bomb brings it down', () => {
  const b = house(); for (const y of [1.5, 5, 8]) assert.equal(fails(b, [hit(0, y, 0, DRONE)]), -1); assert.equal(fails(b, [hit(2, 3, 0, HELLFIRE)]), -1); assert.ok(fails(b, [hit(0, 4, -3, BOMB)]) >= 0);
  const four = [hit(-3, 2, 0, HELLFIRE), hit(3, 2, 0, HELLFIRE), hit(-3, 2, -11, HELLFIRE), hit(3, 2, -11, HELLFIRE)]; assert.ok(fails(b, four) >= 0, 'enough missiles low down do it too');
});
test('a drone can fly in through the hole it made, and still not through the wall beside it', () => {
  const w = world(house()); assert.ok(w.grid.blocked([0, 5, 3], [0, 5, -3])); w.B.blast([0, 5, 0], breach(DRONE), [w.t], 1); w.run(0.2); assert.ok(!w.grid.blocked([0, 5, 3], [0, 5, -2]), 'open'); assert.ok(w.grid.blocked([4.9, 5, 3], [4.9, 5, -2]), 'shut'); assert.ok(w.B.group.children.length > 0, 'rooms are drawn');
});
test('a house that falls leaves a heap and nothing in the air, and a retry puts it back', () => {
  const b = house(), w = world(b); w.B.blast([0, 4, -3], breach(BOMB), [w.t], 1); w.run(5); assert.equal(w.falls.length, 1); assert.equal(w.B.count.down, 1); const top = Math.max(...[...w.all].map((q) => q.c[1] + q.h[1])); assert.ok(top < b.eave * 0.75, `left up to ${top.toFixed(1)} m`); assert.ok(w.grid.blocked([0, 6, -5], [0, 0.1, -5]), 'the heap is solid'); assert.ok(!w.grid.blocked([0, b.eave, 4], [0, b.eave, -b.d - 4]));
  w.B.reset(); assert.deepEqual([...w.all], [w.whole]); assert.equal(w.B.group.children.length, 0); assert.equal(w.slots.at(-1), 0); assert.equal(w.B.count.hurt, 0);
});
test('many hits stay within the table and cost little', () => {
  const holes: Hole[] = []; for (let i = 0; i < 200; i++) addHole(holes, hit((i * 37 % 100) / 10 - 5, (i * 53 % 120) / 10, i % 2 ? 0 : -11, DRONE)); assert.ok(holes.length <= 27);
  const b = house(16, 13, 5), few = [hit(0, 5, 0, HELLFIRE), hit(4, 9, 0, DRONE)]; let best = 99; for (let i = 0; i < 5; i++) { const t = performance.now(); insides(b, few, WHOLE, 4); solids(b, frame, few, WHOLE, 4); best = Math.min(best, performance.now() - t); } assert.ok(best < 25, `${best.toFixed(1)} ms`);
});
test('a car is burnt and pushed, a bicycle flies, a manhole stays, and all come back', () => {
  const w = world(house()), at = (x: number, z: number) => new Float32Array(new THREE.Matrix4().setPosition(x, 0.03, z).elements), car: Stray = { id: 'estate', at: at(2, 4), x: 2, y: 0.7, z: 4 }, bike: Stray = { id: 'bicycle', at: at(-3, 3), x: -3, y: 0.7, z: 3 }, hole: Stray = { id: 'manhole', at: at(1, 3), x: 1, y: 0.7, z: 3 }, all = [car, bike, hole], was = all.map((o) => [...o.at]);
  w.B.shove([0, 0.5, 3], breach(HELLFIRE), all, () => null); w.run(6); assert.equal(car.slot, BURNT); assert.ok(car.x > 2.5); assert.ok(Math.hypot(bike.x + 3, bike.z - 3) > 0.5 || !bike.at[15]); assert.deepEqual([...hole.at], was[2]); assert.ok(car.at[13] > -0.1); w.B.reset(); all.forEach((o, i) => assert.deepEqual([...o.at], was[i]));
});
