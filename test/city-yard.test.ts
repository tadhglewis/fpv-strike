import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/city.ts';
import { ColliderGrid, type Box } from '../src/kit.ts';
import { MAPS } from '../src/maps.ts';
import { cityPlan, KITTED, kerb, YARD } from '../src/maps-city.ts';
import { Terrain } from '../src/terrain.ts';

// The ground between the buildings of Kesten, and what hangs on the fronts of the larger ones.

test('paths, car parks and playgrounds keep off the streets', () => {
  const kinds = new Set(YARD.patches.map((p) => p.kind)); for (const k of ['path', 'square', 'lot', 'bed', 'sand', 'court']) assert.ok(kinds.has(k as never), k);
  for (const l of YARD.loose) if (l.id === 'hatch' || l.id === 'estate') assert.ok(kerb(l.x, l.z).d > -0.5, `a car on the road at ${l.x.toFixed(0)}, ${l.z.toFixed(0)}`);
});
test('every larger building has a way in, on a side with room in front of it', () => {
  const big = cityPlan(MAPS.downtown)!.buildings.filter((b) => !KITTED.ids.has(b.id) && (b.use === 'flats' || b.name === 'School')); assert.ok(big.length > 40);
  const none = big.filter((b) => !b.vols.some((v) => v.doors || v.style === 'lobby' || v.style === 'shop')); assert.ok(none.length <= 2, none.map((b) => b.id).join());
});
test('a balcony goes with its bay and is back on a retry', () => {
  const grid = new ColliderGrid(), city = new City(new Terrain(MAPS.downtown), grid), f = city.shells.flatMap((s) => s.vols).find((q) => q.hung.length > 20)!, has = (b: Box) => grid.near(b.c[0], b.c[2], 1).has(b), h = f.hung[4], c = f.shape.cell(h.o % f.shape.bays, Math.floor(h.o / f.shape.bays));
  assert.ok(has(h.b)); city.blast([c.p[0] + c.n[0] * 0.2, c.p[1], c.p[2] + c.n[2] * 0.2], 1.9); assert.ok(!has(h.b), 'gone with the wall'); assert.ok(f.hung.some((q) => has(q.b)), 'the others stay'); city.reset(); assert.ok(f.hung.every((q) => has(q.b)));
});
