import assert from 'node:assert/strict';
import test from 'node:test';
import type { ColliderGrid } from '../src/kit.ts';
const { footpath } = await import('../src/footpath.ts'), { sphereBox } = await import('../src/kit.ts');

const wall = (x: number, z: number, hx: number, hz: number) => ({ c: [x, 1.5, z], h: [hx, 1.5, hz], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], r: Math.hypot(hx, 1.5, hz), what: 'wall' });
const grid = (walls: ReturnType<typeof wall>[]) => ({ near: () => walls }) as unknown as ColliderGrid;
test('people on foot find their way round a house, and stay put when shut in', () => {
  const house = [wall(0, 0, 8, 4)], way = footpath(grid(house), () => 0, [0, -10], [0, 10]); assert.ok(way.length >= 2, 'no way round'); assert.ok(Math.hypot(way.at(-1)![0], way.at(-1)![1] - 10) < 1.5, 'stops short');
  let [x, z] = [0, -10]; for (const [u, v] of way) { const n = Math.ceil(Math.hypot(u - x, v - z) * 4); for (let i = 1; i <= n; i++) assert.ok(!sphereBox(house[0] as never, x + (u - x) * i / n, 0.8, z + (v - z) * i / n, 0.3), 'walks through the wall'); [x, z] = [u, v]; }
  const pen = [wall(0, 3, 4, 0.5), wall(0, -3, 4, 0.5), wall(3, 0, 0.5, 4), wall(-3, 0, 0.5, 4)], shut = footpath(grid(pen), () => 0, [0, 0], [0, 20]); for (const [u, v] of shut) assert.ok(Math.abs(u) < 3 && Math.abs(v) < 3, 'got out through a wall');
});
