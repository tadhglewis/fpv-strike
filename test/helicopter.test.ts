import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ColliderGrid } from '../src/kit.ts';
import type { Effects } from '../src/effects.ts';
import { WAR_MISSIONS } from '../src/missions-war.ts';
import type { World } from '../src/world.ts';
// Textures ask the page for images as soon as they are imported
(globalThis as { document?: unknown }).document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_: string) {} }) };
const { Unit } = await import('../src/unit.ts');
const DT = 1 / 20, fx = { dust() {}, burn() {} } as unknown as Effects;
const mats = new Proxy({} as Record<string, THREE.Material>, { get: (o, k: string) => o[k] ??= new THREE.MeshBasicMaterial() });
const world = () => ({ mats, terrain: { height: () => 0, splat: new Uint8Array(0), aux: new Uint8Array(0), addScorch() {} }, grid: new ColliderGrid(), scene: new THREE.Scene(), ground: () => 0, inView: () => true, eye: new THREE.Vector3() }) as unknown as World;
const carriers = WAR_MISSIONS.flatMap((m) => m.units.filter((u) => u.fly?.drops).map((def) => ({ id: m.id, def })));

test('helicopters land, let their troops out at the door one by one, and leave', () => {
  assert.ok(carriers.length >= 4); for (const { id, def } of carriers) {
    const u = new Unit(def, world()), out: { t: number; p: number[]; up: number }[] = [], stops = def.fly!.path.filter((p) => p[3]); u.onBail = (n, ways, who) => { assert.equal(n, 1); assert.equal(who, 'troops'); out.push({ t: now, p: ways[0].p, up: u.pos[1] }); assert.ok(Math.hypot(ways[0].p[0] - u.pos[0], ways[0].p[2] - u.pos[2]) < 5, 'at the door'); };
    let now = 0; for (; now < 400 && !u.arrived; now += DT) u.update(DT, now, [u], fx);
    assert.ok(u.arrived, `${id}: never left`); assert.equal(out.length, def.troops); assert.equal(u.landed, def.troops); assert.equal(u.troops, 0);
    out.forEach((o, i) => { assert.ok(o.up < 1.5, `${id}: jumped from ${o.up.toFixed(1)} m`); assert.ok(stops.some((s) => Math.hypot(s[0] - o.p[0], s[1] - o.p[2]) < 12)); if (i) assert.ok(o.t - out[i - 1].t > 0.6, 'one at a time'); });
    for (const s of stops) assert.ok(out.some((o) => Math.hypot(s[0] - o.p[0], s[1] - o.p[2]) < 12), `${id}: nobody got out at a landing`); console.log(id, `first man out after ${out[0].t.toFixed(0)} s, last ${out.at(-1)!.t.toFixed(0)} s`);
  }
});
test('a helicopter hit in time takes its troops down with it', () => {
  const { def } = carriers.find((c) => c.id === 'reaper')!; for (const after of [0, 3]) { const u = new Unit(def, world()); let n = 0, now = 0; u.onBail = (k) => { n += k; }; for (; now < 200 && (after ? n < after : now < 20); now += DT) u.update(DT, now, [u], fx); u.kill(fx); for (const end = now + 30; now < end; now += DT) u.update(DT, now, [u], fx); assert.equal(n, after); assert.equal(u.troops, 0); assert.ok(u.out); }
});
