import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { City, type Shell } from '../src/city.ts';
import { ColliderGrid, type Box } from '../src/kit.ts';
import { MAPS } from '../src/maps.ts';
import { breach } from '../src/destruction.ts';
import { Terrain } from '../src/terrain.ts';

// The tower blocks of Kesten: what it takes to bring them down, and what is there afterwards.

const terrain = new Terrain(MAPS.downtown), grid = new ColliderGrid(), city = new City(terrain, grid), DRONE = breach(3.2), HELLFIRE = breach(7), BOMB = breach(40);
city.light(new THREE.Vector3(0.5, 0.6, 0.35).normalize(), { night: 0, exposure: 1, lamps: [] });
const shell = (id: number) => city.shells.find((s) => s.b.id === id)!, topOf = (s: Shell) => Math.max(...s.vols.filter((f) => f.n).map((f) => f.shape.F.y + f.n * f.shape.v.fh));
const run = (seconds = 40) => { let worst = 0, n = 0, all = 0; do { const t = performance.now(); city.step(1 / 60); const d = performance.now() - t; worst = Math.max(worst, d); all += d; n++; } while (n < seconds * 60 && (city.busy || n < 90)); assert.ok(!city.busy, 'still falling'); return { worst, mean: all / n, seconds: n / 60 }; };
const solid = (x: number, y: number, z: number, r = 1) => [...grid.near(x, z, r)].some((b: Box) => { const d = [x - b.c[0], y - b.c[1], z - b.c[2]]; return [0, 1, 2].every((i) => Math.abs(d[0] * b.m[i * 3] + d[1] * b.m[i * 3 + 1] + d[2] * b.m[i * 3 + 2]) <= b.h[i] + 0.01); });
/** Everything there is to bump into, as one string for each box */
const all = () => { const o = new Set<Box>(); for (let x = -1040; x <= 1040; x += 100) for (let z = -1040; z <= 1040; z += 100) grid.near(x, z, 60, o); return [...o].map((b) => [...b.c, ...b.h, ...b.m].map((v) => v.toFixed(2)).join()).sort(); };
/** The same for what is drawn, whatever order it is in */
const drawn = () => { let h = 0; city.group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.visible) return; const p = m.geometry.getAttribute('position').array; for (let i = 0; i < p.length; i += 3) { const v = Math.round(p[i] * 50) * 7 + Math.round(p[i + 1] * 50) * 13 + Math.round(p[i + 2] * 50) * 31; h = (h + v * v) | 0; } }); return h; };
const start = all(), look = drawn(), shade = city.tops.slice(), light = terrain.aux.slice(), plain = city.shells.filter((s) => s.b.home && s.b.h > 34 && s.b.id > 25 && s.vols.every((f) => !f.own.length)), block = plain.find((s) => s.vols.length === 2)!, slab = plain.find((s) => s.vols.length === 3)!;
const flank = (s: Shell, i = 0): [number, number, number] => { const f = s.vols[i], c = f.shape.cell(f.shape.sides[0].b0 + Math.floor(f.shape.sides[0].nb / 2), 1); return [c.p[0] + c.n[0] * 0.3, c.p[1], c.p[2] + c.n[2] * 0.3]; };

test('strike drones make holes but never fell a block', () => {
  for (const s of [block, slab]) { for (let i = 0; i < s.vols.length; i++) for (let k = 0; k < 6; k++) { const p = flank(s, i); city.blast([p[0], p[1] + (k % 3) * 2, p[2]], DRONE); } run(); assert.equal(city.standing(s.b.id), 1); assert.ok(s.hit); } city.reset();
});
test('a few Hellfires low down fell a small block, one does not', () => {
  const s = block, p = flank(s), v = s.vols[0].shape.v; city.blast(p, HELLFIRE); run(); assert.equal(city.standing(s.b.id), 1, 'one Hellfire'); let n = 1;
  for (; n < 14 && city.standing(s.b.id) === 1; n++) { const c = s.vols[0].shape.cell((n * 2) % s.vols[0].shape.bays, 0); city.blast([c.p[0] + c.n[0] * 0.3, c.p[1], c.p[2] + c.n[2] * 0.3], HELLFIRE); run(); } console.log('  hellfires', n, 'on', v.w, v.d, v.n); assert.ok(n >= 2 && n <= 9, `${n} Hellfires`); city.reset();
});
test('one guided bomb brings a mid-rise section down, and its frame stays light enough', () => {
  const falls: number[] = []; city.onFall = (at, volume, r, within, o) => { falls.push(volume); assert.ok(within([at[0], at[1] + 2, at[2]])); assert.ok(o!.after > 0); };
  const s = slab, v = s.vols[1].shape.v, top = s.vols[1].shape.F.y + s.vols[1].shape.H; city.blast([v.x, top, v.z], BOMB); const { worst, mean, seconds } = run(); console.log('  slab: standing', city.standing(s.b.id).toFixed(2), 'mean step', mean.toFixed(2), 'worst', worst.toFixed(1), 'ms over', seconds.toFixed(1), 's'); assert.ok(falls.length >= 1); assert.ok(city.standing(s.b.id) < 0.9); assert.ok(mean < 8, `${mean} ms a frame`);
  const gone = s.vols.filter((f) => !f.n); assert.ok(gone.length); for (const f of gone) { const q = f.shape.v, y = f.shape.F.y; assert.ok(!solid(q.x, y + f.shape.H - 3, q.z), 'nothing is left up there'); assert.ok(solid(q.x, y + 0.7, q.z), 'there is a heap to land on'); assert.ok(city.tops[Math.round((q.z + 1024) / 2) * 1024 + Math.round((q.x + 1024) / 2)] < 16); }
});
test('a retry puts back every wall, every collider and the light', () => {
  city.reset(); assert.equal(city.standing(slab.b.id), 1); assert.deepEqual(all(), start); assert.equal(drawn(), look); assert.deepEqual(city.tops, shade); assert.deepEqual(terrain.aux, light); assert.ok(!slab.hit && !slab.lost);
});
test('a skyscraper takes several bombs', () => {
  let worst = 0; for (const id of [12, 13, 14]) { const s = shell(id), v = s.vols[0].shape.v, h = topOf(s); let n = 0; for (; n < 14 && topOf(s) === h; n++) { const a = n * 2.4, y = 10 + (n % 2) * 4; city.blast([v.x + Math.cos(a) * v.w * 0.33, y, v.z + Math.sin(a) * v.d * 0.33], BOMB); worst = Math.max(worst, run().worst); } console.log(' ', s.b.name, h.toFixed(0), 'm:', n, 'bombs, now', topOf(s).toFixed(0), 'm, standing', city.standing(id).toFixed(2), 'worst', worst.toFixed(1)); assert.ok(n >= 3 && n <= 12, `${s.b.name} took ${n}`); }
  city.reset(); assert.deepEqual(all(), start); assert.equal(drawn(), look);
});
test('the city can be shown as it was a few seconds ago, and comes back exactly', () => {
  const v = slab.vols[1].shape.v; city.blast([v.x, slab.vols[1].shape.F.y + slab.vols[1].shape.H, v.z], BOMB); run(); const n = slab.vols.map((f) => f.n), now = drawn(), hard = all(); city.falls.rewind(1e6); assert.ok(slab.vols.every((f) => f.n === f.shape.v.n)); assert.ok(slab.vols.every((f) => f.state.every((q, i) => q === f.state0[i]))); assert.ok(city.falls.gone(-1).length > 0);
  for (let t = 0; t < 6; t += 1 / 30) city.falls.play(1 / 30); city.falls.present(); assert.deepEqual(slab.vols.map((f) => f.n), n); assert.equal(drawn(), now); assert.deepEqual(all(), hard); city.reset(); assert.deepEqual(all(), start);
});
