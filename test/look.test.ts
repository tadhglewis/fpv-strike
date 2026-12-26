import assert from 'node:assert/strict';
import test from 'node:test';
import { LookAround, SIGHTS } from '../src/look';
import { MAPS } from '../src/maps';

const still = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 }, fly = (l: LookAround, s: number, c = {}, fast = false) => { for (let i = 0; i < s * 60; i++) l.step(1 / 60, { ...still, ...c }, fast); };
test('looking round: every place exists, and starts inside its map', () => { for (const s of SIGHTS) { assert.ok(MAPS[s.map], s.map); assert.ok(Math.abs(s.from[0]) < 1024 && Math.abs(s.from[2]) < 1024); } });
test('looking round: it goes where it points, stops when let go, and stays above the ground', () => {
  const l = new LookAround({ map: 'kesten', name: '', text: '', from: [0, 10, 0, 90] }, () => 5, 500); assert.equal(l.p[1], 15);
  fly(l, 2, { pitch: 1 }); assert.ok(l.p[0] > 20 && Math.abs(l.p[2]) < 0.01, 'east is ahead'); fly(l, 2); const x = l.p[0]; fly(l, 1); assert.ok(Math.abs(l.p[0] - x) < 0.01);
  fly(l, 5, { throttle: 0 }); assert.equal(l.p[1], 5.4); fly(l, 20, { pitch: 1 }, true); assert.equal(l.p[0], 500, 'held at the edge'); const y = l.yaw; fly(l, 0.5, { yaw: 1 }); assert.ok(l.yaw < y, 'right stick turns right');
});
