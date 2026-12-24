import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildStatics } from '../src/buildings.ts';
import { breach, breakBox, Destruction, loadPaths } from '../src/destruction.ts';
import { ColliderGrid, type MatId } from '../src/kit.ts';
import type { BuildingDef, MapDef } from '../src/maps.ts';
import { lean, tip } from '../src/tipping.ts';
import type { Terrain } from '../src/terrain.ts';

const mats = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as Record<MatId, THREE.Material>;
/** A flat field with these buildings on it */
function field(buildings: BuildingDef[]) {
  const flat = { height: () => 0 } as unknown as Terrain, map = { id: 'field', seed: 11, buildings, poles: [] } as unknown as MapDef;
  const st = buildStatics(flat, map), g = st.kit.build(mats), grid = new ColliderGrid(); st.kit.boxes.forEach((b) => grid.add(b));
  return { d: new Destruction(st.kit, g, mats, grid, () => 0), g, grid, st, run: (d: Destruction, s = 14) => { for (let i = 0; i < s * 60 && (i < 60 || d.busy); i++) d.update(1 / 60); } };
}
const at = (kind: BuildingDef['kind'], o: Partial<BuildingDef> = {}): BuildingDef => ({ kind, x: 0, z: 0, yaw: 0.4, ...o });
const verts = (g: THREE.Group) => g.children.map((m) => Float32Array.from(((m as THREE.Mesh).geometry.getAttribute('position').array as Float32Array)));
const colliders = (g: ColliderGrid) => [...g.near(0, 0, 60)].filter((b) => b.what !== 'wire').length;

test('blocks of a broken box fill it exactly and face outwards', () => {
  let v = 0; for (const b of breakBox([3, 2.4, 0.4], [0, 0, 0], 0.7, 5)) for (let i = 0; i < b.pos.length; i += 9) { const [a, c, e] = [0, 3, 6].map((k) => new THREE.Vector3(...b.pos.slice(i + k, i + k + 3))); v += a.dot(c.cross(e)) / 6; }
  assert.ok(Math.abs(v - 3 * 2.4 * 0.4) < 0.01, 'volume ' + v);
});

test('whole buildings hold themselves up', () => {
  const all: [string, BuildingDef[]][] = [...(['house', 'ruin', 'barn', 'bunker', 'tower'] as const).map((k) => [k, [at(k)]] as [string, BuildingDef[]]), ['warehouse', [at('warehouse', { w: 30, d: 64, h: 11 })]]];
  for (const [name, list] of all) {
    const { d } = field(list); let loose = 0; for (const s of d.sites) { (d as unknown as { settle(s: unknown): void }).settle(s); const c = loadPaths(s.nodes); s.nodes.forEach((n, i) => { if (!n.slab && c[i] > n.reach) loose++; }); }
    assert.equal(loose, 0, name); assert.ok(d.sites.length > 0, name);
  }
});

test('a grenade nicks a house, a strike drone holes it, a bomb flattens it', () => {
  for (const [size, lo, hi] of [[1.5, 0.93, 1], [3.2, 0.6, 0.995], [40, 0, 0.01]]) for (const wall of [[0, 1.6, 4], [0, 1.6, -4], [5.4, 1.6, 0]]) {
    const { d, run } = field([at('house', { yaw: 0 })]); d.blast(wall, breach(size)); run(d); const s = d.standing(0); assert.ok(s >= lo && s <= hi, `size ${size} at ${wall}: ${s}`);
  }
});

test('the roof comes down once a wall is gone', () => {
  const { d, run } = field([at('house', { yaw: 0 })]), s = d.sites[0], roof = () => s.nodes.filter((n) => !n.dead && ['tiles', 'slate'].includes(n.mat) && n.lo[2] + n.hi[2] > 1).reduce((v, n) => v + n.vol, 0), was = roof();
  for (let x = -5; x <= 5; x += 1.6) d.blast([x, 1.4, 4], 1.9); run(d); assert.ok(roof() < was * 0.6, `${roof()} of ${was}`);
});

test('every kind of building survives blasts, falls to enough of them and resets', () => {
  const cases: [string, BuildingDef[]][] = [...(['ruin', 'barn', 'bunker', 'tower'] as const).map((k) => [k, [at(k)]] as [string, BuildingDef[]])]; let slow = 0;
  for (const [name, list] of cases) {
    const { d, g, grid, run } = field(list), was = verts(g), s0 = d.sites.reduce((a, b) => (b.vol > a.vol ? b : a)), c = s0.at, n = [...grid.near(c.x, c.z, 60)].length;
    const a = performance.now(); d.blast([c.x, c.y, c.z], 8.6); slow = Math.max(slow, performance.now() - a); run(d); const one = d.standing(s0.id); for (let k = 0; k < 8; k++) d.blast([c.x + Math.cos(k) * s0.r * 0.6, c.y, c.z + Math.sin(k) * s0.r * 0.6], 8.6); run(d); const nine = d.standing(s0.id);
    console.log(`${name}: ${one.toFixed(2)} after one bomb, ${nine.toFixed(2)} after nine`); assert.ok(one < 1 && nine < 0.35, name); d.reset(); assert.equal([...grid.near(c.x, c.z, 60)].length, n, name); verts(g).forEach((v, i) => assert.deepEqual(v, was[i]));
  }
  console.log(`slowest ${slow.toFixed(1)} ms`);
});

test('holes let drones through, and a retry puts everything back', () => {
  const { d, g, grid, run } = field([at('house', { yaw: 0 }), at('warehouse', { x: 60, w: 30, d: 64, h: 11 })]), was = verts(g), n = colliders(grid), shut = [...grid.near(-1.7, -3.7, 1)].length;
  assert.ok(shut > 0); d.blast([-1.7, 1.6, -4], 2.2); run(d); assert.equal(grid.blocked([-1.7, 1.8, -7], [-1.7, 1.8, -2.5]), false, 'hole is clear');
  d.blast([60, 2, 0], 8); d.update(0.05); d.reset(); assert.equal(colliders(grid), n); verts(g).forEach((v, i) => assert.deepEqual(v, was[i])); assert.equal(d.standing(0), 1); assert.equal(d.standing(1), 1); assert.equal(d.busy, false);
  d.blast([0, 1.6, 4], 8.5); run(d); assert.ok(d.standing(0) < 0.01, 'can be flattened again');
});

test('a blast on the biggest warehouse is quick enough', () => {
  const { d } = field([at('warehouse', { w: 30, d: 64, h: 11, yaw: 0 })]), t = (R: number, p: number[]) => { const a = performance.now(); d.blast(p, R); return performance.now() - a; }, first = t(3, [15, 3, 10]), again = t(3, [15, 3, 16]), bomb = t(8.6, [0, 11, -10]); let worst = 0;
  for (let i = 0; i < 600; i++) { const a = performance.now(); d.update(1 / 60); worst = Math.max(worst, performance.now() - a); }
  console.log(`warehouse: Hellfire ${first.toFixed(1)} ms, second ${again.toFixed(1)} ms, bomb ${bomb.toFixed(1)} ms, worst falling frame ${worst.toFixed(1)} ms, standing ${d.standing(0).toFixed(2)}`); assert.ok(bomb < 400);
});

test('trees topple away from the blast and come to rest', () => {
  const t = { fall: 0.02, spin: 0, way: Math.atan2(3, 0) }; let n = 0; while (tip(t, 1 / 60, 9) && n < 900) n++; assert.ok(n > 60 && n < 400, n + ' frames'); const top = new THREE.Vector3(0, 9, 0).applyQuaternion(lean(t)); assert.ok(top.x > 8.5 && Math.abs(top.z) < 0.1 && top.y > 0 && top.y < 1);
});
