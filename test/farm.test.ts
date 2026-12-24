import test from 'node:test';
import assert from 'node:assert/strict';
import { ColliderGrid, Kit, sphereBox, type Box, type MatId } from '../src/kit.ts';
import { rng } from '../src/noise.ts';
import * as THREE from 'three';
import { breach, Destruction, loadPaths } from '../src/destruction.ts';
import { farmBuilding, home, type FarmKind } from '../src/farm.ts';
import { MAPS } from '../src/maps.ts';
import { MISSIONS } from '../src/missions.ts';
import { Director } from '../src/objectives.ts';

const make = (kind: FarmKind, seed = 5) => { const k = new Kit(); k.begin(0); farmBuilding(k, rng(seed), { kind, x: 0, z: 0, yaw: 0 }); k.end(); return k; };
/** Half extents and height each building must stay inside */
const SIZE: Record<FarmKind, [number, number, number]> = { home: [7.8, 8.4, 9], farmhouse: [10.5, 9, 9], woolshed: [15, 17, 9], shed: [8, 5, 5], tankstand: [3, 3, 9], windmill: [5, 4.5, 13] };
const hit = (boxes: Box[], a: number[], b: number[], r: number) => { for (let i = 0; i <= 200; i++) { const p = a.map((v, q) => v + (b[q] - v) * i / 200); for (const x of boxes) if (sphereBox(x, p[0], p[1], p[2], r)) return p.map((v) => v.toFixed(2)).join(); } return null; };

for (const kind of Object.keys(SIZE) as FarmKind[]) test(`${kind} builds from sound, separate parts`, () => {
  for (const seed of [1, 5, 9]) {
    const k = make(kind, seed), [X, Z, Y] = SIZE[kind]; assert.ok(k.pieces.length > 40, `${k.pieces.length} parts`); assert.ok(k.pieces.length < 3500, `${k.pieces.length} parts`); assert.ok(k.boxes.length > 10); let tall = 0;
    for (const list of k.parts.values()) for (const g of list) { const p = g.getAttribute('position'), n = g.getAttribute('normal'); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); assert.ok(Number.isFinite(x + y + z + n.getX(i)), 'finite'); assert.ok(Math.abs(x) < X && Math.abs(z) < Z && y > -1.2 && y < Y, `${kind} reaches ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`); tall = Math.max(tall, y); } }
    for (const p of k.pieces) if (p.size) { assert.ok(p.size.every((v) => v > 0), 'no empty boxes'); assert.ok(p.size[0] * p.size[1] * p.size[2] < 2.5, 'no big solids'); }
    assert.ok(tall > 3); for (const b of k.boxes) assert.ok(b.h.every((v) => v > 0) && Number.isFinite(b.r + b.c[0] + b.c[1] + b.c[2]));
  }
});
test('a drone fits through the main openings, and not through the walls', () => {
  const house = make('farmhouse').boxes; assert.equal(hit(house, [0, 1.75, 8], [0, 1.75, -8], 0.22), null, 'front door to back door'); assert.ok(hit(house, [4, 1.2, 8], [4, 1.2, -8], 0.22), 'front wall is solid');
  const wool = make('woolshed').boxes; assert.equal(hit(wool, [-13, 2.9, 0], [13, 2.9, 0], 0.4), null, 'end to end'); assert.equal(hit(wool, [0, 2.6, -11], [0, 2.6, 0], 0.4), null, 'loading door'); assert.ok(hit(wool, [-13, 2.9, 4], [13, 2.9, 4], 0.4));
  assert.equal(hit(make('shed').boxes, [0, 1.6, 8], [0, 1.6, 0.5], 0.4), null, 'open front'); assert.equal(hit(make('tankstand').boxes, [0, 0.8, 5], [0, 0.8, -5], 0.3), null, 'under the tank');
});
const mats = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as Record<MatId, THREE.Material>;
const wreck = (k: Kit) => { const grid = new ColliderGrid(); k.boxes.forEach((b) => grid.add(b)); const d = new Destruction(k, k.build(mats), mats, grid, () => 0); return { d, run: () => { for (let i = 0; i < 900 && (i < 60 || d.busy); i++) d.update(1 / 60); } }; };
const built = () => { const k = new Kit(); k.begin(0); home(k, rng(5)); k.end(); return k; };
test('the house in town: open passage, solid walls', () => {
  const b = make('home').boxes; assert.equal(hit(b, [6, 1.5, 1.65], [-6, 1.5, 1.65], 0.25), null, 'porch door to drive door'); assert.ok(hit(b, [1.8, 1.2, 9], [1.8, 1.2, 4], 0.22), 'front wall'); assert.ok(hit(b, [-9, 1.3, 0.2], [-2, 1.3, 0.2], 0.22), 'side wall'); assert.ok(hit(b, [2, 9, -3], [2, 2.7, -3], 0.22), 'roof'); assert.ok(hit(b, [-3.2, 9, 6], [-3.2, 2.7, 6], 0.22), 'roof of the front wing');
});
test('the house in town stands by itself', () => {
  const k = built(), { d } = wreck(k), s = d.sites[0], c = loadPaths(s.nodes), loose = s.nodes.filter((_, i) => c[i] === Infinity).map((n) => `${n.mat} ${n.lo.map((v) => v.toFixed(1))}`); console.log(`home: ${k.pieces.length} parts`); assert.ok(k.pieces.length < 3500); assert.deepEqual(loose, []);
});
test('the house in town takes a hit and falls to a bomb', () => {
  const left = (size: number, at: number[]) => { const { d, run } = wreck(built()); d.blast(at, breach(size)); run(); return d.standing(0); }, bomb = left(40, [0, 1.5, 0]), strike = left(3.2, [4.6, 1.6, 0]);
  assert.ok(bomb < 0.3, `bomb ${bomb}`); assert.ok(strike > 0.6 && strike < 1, `strike ${strike}`);
  for (const size of [1.5, 3.2, 7, 40]) { const { d, run } = wreck(built()), q = rng(3); let n = 0; while (d.standing(0) > 0.3 && n < 150) { const a = q() * 6.283; d.blast([Math.cos(a) * 4.6, 0.8 + q() * 2.4, Math.sin(a) * 7], breach(size)); run(); n++; } console.log(`home: ${n} hits of size ${size}, ${d.standing(0).toFixed(2)} left`); }
});
test('every demolition goal names buildings that are on its map', () => {
  for (const m of MISSIONS) for (const s of m.stages ?? []) for (const g of s.goals) if (g.kind === 'demolish') assert.ok(MAPS[m.map].buildings.some((b) => b.tag === g.tag), `${m.id}: ${g.tag}`);
});
test('the demolition job runs from breach to levelled, and is not won early', () => {
  const m = MISSIONS.find((x) => x.id === 'farm')!, up: Record<string, number> = { woolshed: 1, tank: 1, farmhouse: 1, sheds: 1 };
  const g: any = { units: [], squad: [], bombs: [], mission: m, phase: 'fly', score: 0, reaper: null, drone: { armed: true, crashed: false, p: [0, 0, 0] }, stock: { ...m.drones, reaper: 0 }, snd: { beep() {}, radio() {} }, w: { ground: () => 100, standing: (t: string) => up[t], terrain: { map: MAPS[m.map] } } };
  const d = new Director(g, m.stages!); d.launched(); const step = () => d.update(1 / 60); step();
  assert.equal(d.stage.id, 'breach'); assert.equal(d.goalText(0), 'Breach the woolshed'); assert.equal(d.marks().length, 1); assert.equal(d.safe, false, 'running out of drones here is a loss');
  up.woolshed = 0.951; step(); assert.equal(d.stage.id, 'breach'); assert.equal(d.goalText(0), 'Breach the woolshed 98%'); up.woolshed = 0.95; step(); assert.equal(d.stage.id, 'tank'); assert.equal(g.stock.reaper, 0);
  up.tank = 0.31; step(); assert.equal(d.stage.id, 'tank'); assert.equal(d.goalText(0), 'Drop the water tank 99%'); up.tank = 0.3; step(); assert.equal(d.stage.id, 'level'); assert.deepEqual([g.stock.strike, g.stock.reaper], [m.drones.strike + 2, 1]);
  assert.equal(d.marks().length, 3); up.farmhouse = 0; step(); assert.equal(d.marks().length, 2, 'a building that is down loses its marker'); assert.equal(d.state, ''); up.woolshed = up.sheds = 0; step(); assert.equal(d.state, 'win'); assert.equal(d.safe, true);
});
