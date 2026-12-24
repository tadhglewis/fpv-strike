import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildStatics } from '../src/buildings.ts';
import { breach, Destruction, loadPaths } from '../src/destruction.ts';
import { ColliderGrid, type MatId } from '../src/kit.ts';
import { HOME, TOWN } from '../src/home-data.ts';
import type { MapDef } from '../src/maps.ts';
import type { Terrain } from '../src/terrain.ts';
import { area, inside, wings } from '../src/town.ts';

const ground = (x: number, z: number) => 60 + x * 0.012 + Math.sin(z / 90) * 1.5, mats = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as Record<MatId, THREE.Material>;
const cpu = process.cpuUsage(), t0 = performance.now(), st = buildStatics({ height: ground } as unknown as Terrain, { id: 'home', seed: 71, buildings: [], poles: [], survey: true } as unknown as MapDef), t1 = performance.now(), g = st.kit.build(mats), t2 = performance.now(), grid = new ColliderGrid(); st.kit.boxes.forEach((b) => grid.add(b));
const t3 = performance.now(), d = new Destruction(st.kit, g, mats, grid, ground), t4 = performance.now(), used = process.cpuUsage(cpu).user / 1000, run = () => { for (let i = 0; i < 14 * 60 && (i < 60 || d.busy); i++) d.update(1 / 60); }, verts = () => g.children.map((m) => Float32Array.from((m as THREE.Mesh).geometry.getAttribute('position').array as Float32Array));
const settle = (s: unknown) => (d as unknown as { settle(s: unknown): void }).settle(s);

test('the whole town builds from finite parts, within budget and quickly', () => {
  let tri = 0; for (const m of g.children) { const G = (m as THREE.Mesh).geometry; for (const k of ['position', 'normal', 'uv']) for (const v of G.getAttribute(k).array) if (!Number.isFinite(v)) assert.fail(`${m.userData.mat} ${k}`); tri += G.getAttribute('position').count / 3; }
  console.log(`${Math.round(tri / 1000)}k triangles, ${st.kit.boxes.length} colliders, ${st.kit.sites.length} breakable things; build ${(t1 - t0).toFixed(0)} ms, merge ${(t2 - t1).toFixed(0)} ms, destruction ${(t4 - t3).toFixed(0)} ms; ${used.toFixed(0)} ms of processor time`);
  assert.ok(tri < 700e3 && st.kit.boxes.length < 40000); for (const p of st.kit.pieces) if (p.size) assert.ok(p.size.every((v) => v > 0)); for (const b of st.kit.boxes) assert.ok(b.h.every((v) => v > 0) && Number.isFinite(b.r + b.c[0] + b.c[1] + b.c[2])); assert.equal(st.tags.size, 0); assert.ok(used < 6000, 'processor time, so a busy machine does not fail this');
});
test('wings cover odd outlines', () => {
  const L: [number, number][] = [[0, 0], [10, 0], [10, 6], [4, 6], [4, 12], [0, 12]], w = wings(L); assert.equal(w.length, 2); for (const [x, z] of [[8, 3], [2, 10], [2, 3]]) assert.ok(w.some(([a, b, c, e]) => Math.abs(x - a) < c / 2 && Math.abs(z - b) < e / 2)); assert.ok(!w.some(([a, b, c, e]) => Math.abs(8 - a) < c / 2 && Math.abs(10 - b) < e / 2));
});
test('intact buildings hold themselves up', () => {
  const by = (f: (i: number) => number, n: number) => TOWN.map((_, i) => i).sort((a, b) => f(b) - f(a)).slice(0, n), pick = new Set([...by((i) => area(TOWN[i].p), 15), ...by((i) => TOWN[i].p.length, 25), ...by((i) => -area(TOWN[i].p) / (TOWN[i].r[2] * TOWN[i].r[3]), 20), ...Array.from({ length: 60 }, (_, i) => i)]); assert.ok(pick.size >= 80); let far = 0;
  for (const i of pick) { const s = d.sites[i]; settle(s); const c = loadPaths(s.nodes); s.nodes.forEach((n, j) => { if (!n.slab && !(c[j] <= n.reach)) assert.fail(`building ${i}: loose ${n.mat}`); if (n.tie) far++; }); s.nodes.forEach((n) => { n.tie = null; }); s.hit = false; } console.log(`${pick.size} checked, ${far} parts tied across a gap`);
});
test('nothing stands on the house', () => {
  const c = Math.cos(HOME[4]), s = Math.sin(HOME[4]); for (const b of TOWN) for (let u = -0.5; u <= 0.5; u += 0.1) for (let v = -0.5; v <= 0.5; v += 0.1) assert.ok(!inside(b.p, HOME[0] + u * HOME[2] * c + v * HOME[3] * s, HOME[1] - u * HOME[2] * s + v * HOME[3] * c));
  for (const q of st.kit.boxes) { const u = q.c[0] - HOME[0], v = q.c[2] - HOME[1]; assert.ok(!(Math.abs(u * c - v * s) < HOME[2] / 2 && Math.abs(u * s + v * c) < HOME[3] / 2), 'collider inside the house'); }
});
test('a strike drone holes a neighbour, and a retry mends it', () => {
  const was = verts(), n = st.kit.boxes.length, count = () => [...grid.near(HOME[0], HOME[1], 200)].length, boxes = count(); let slow = 0; assert.ok(n);
  for (const i of [0, 1, 2, 3, 4, 200, 400]) { const [x, z, , D, y] = TOWN[i].r, e = D / 2 + 0.4, p = [x + Math.sin(y) * e, d.sites[i].at.y - 1, z + Math.cos(y) * e], a = performance.now(); d.blast(p, breach(3.2)); slow = Math.max(slow, performance.now() - a); run(); const s = d.standing(i); console.log(`building ${i}: ${s.toFixed(3)} left`); assert.ok(s < 1 && s > 0.6, `building ${i}: ${s}`); }
  const big = TOWN.map((_, i) => i).sort((a, b) => area(TOWN[b].p) - area(TOWN[a].p))[0], s = d.sites[big], a = performance.now(); d.blast([s.at.x, s.at.y, s.at.z], breach(40)); console.log(`worst strike ${slow.toFixed(1)} ms; bomb on the biggest building ${(performance.now() - a).toFixed(1)} ms, ${(run(), d.standing(big)).toFixed(2)} left`);
  d.reset(); assert.equal(count(), boxes); verts().forEach((v, i) => assert.ok(Buffer.from(v.buffer).equals(Buffer.from(was[i].buffer)))); assert.equal(d.standing(0), 1);
});
