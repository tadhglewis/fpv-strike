// Records flights with the original physics, for the Godot port to replay: npx tsx tools/compare/golden.ts
import { writeFileSync } from 'node:fs';
import { Drone, DEFAULT_TUNE, type AirframeId, type Contact, type FlightMode } from '../../src/physics';
import { fbm, hash2, rng } from '../../src/noise';

const hills = (x: number, z: number) => Math.sin(x * 0.11) * 1.5 + Math.cos(z * 0.07) * 2;
/** A wall across the way at z = -30, 12 m high */
const wall = (_x: number, y: number, z: number, r: number): Contact | null => { const d = z + 30; return y < 12 && Math.abs(d) < r + 0.5 ? { n: [0, 0, d < 0 ? -1 : 1], depth: r + 0.5 - Math.abs(d), what: 'wall' } : null; };
interface Run { name: string; type: AirframeId; mode: FlightMode; payload: number; wind: number[]; gust: number; hills: boolean; wall: boolean; start: number[]; heading: number; eff: number[]; tune: object; sticks: number[][]; seconds: number; disarmAt?: number }
const base: Omit<Run, 'name' | 'sticks'> = { type: 'strike', mode: 'acro', payload: 1, wind: [2.2, 0, 0.9], gust: 1.1, hills: false, wall: false, start: [0, 0.05, 0], heading: 0, eff: [], tune: {}, seconds: 8 };
// Sticks: from this second on, roll pitch yaw throttle
const tour = [[0, 0, 0, 0, 0.62], [1.5, 0.5, 0, 0, 0.55], [2, -0.8, 0.4, 0.3, 0.6], [3, 0, 1, 0, 0.7], [3.6, 0, 0, 0, 0.5], [4.5, 0, -0.6, -1, 0.35], [5.5, 1, 0, 0, 0.8], [6.2, 0, 0, 0, 0.1], [7, 0, 0, 0.4, 0.75]];
const easy = [[0, 0, 0, 0, 0.9], [2, 0.4, 0.6, 0, 0.5], [4, -0.3, 0.2, 0.7, 0.5], [6, 0, 0, 0, 0.2]];
const runs: Run[] = [];
for (const type of ['strike', 'dropper', 'freestyle'] as const) { runs.push({ ...base, name: `${type} acro`, type, sticks: tour, start: [0, 40, 0] }); for (const mode of ['angle', 'assist'] as const) runs.push({ ...base, name: `${type} ${mode}`, type, mode, sticks: easy, hills: true, start: [0, hills(0, 0) + 0.1, 0] }); }
runs.push({ ...base, name: 'into a wall', wall: true, mode: 'angle', start: [0, 6, 0], sticks: [[0, 0, 0.35, 0, 0.55]], seconds: 6 });
runs.push({ ...base, name: 'broken props', type: 'freestyle', mode: 'angle', start: [0, 30, 0], eff: [0.6, 1, 0.8, 1], sticks: easy });
runs.push({ ...base, name: 'broken props, six', type: 'dropper', mode: 'assist', start: [0, 30, 0], eff: [1, 0.5, 1, 1, 0.7, 1], payload: 0.5, sticks: easy });
runs.push({ ...base, name: 'fall in own wash', type: 'dropper', mode: 'angle', wind: [0, 0, 0], start: [0, 60, 0], sticks: [[0, 0, 0, 0, 0.5], [1, 0, 0, 0, 0.2], [4, 0, 0, 0, 0.9]] });
runs.push({ ...base, name: 'motors cut', hills: true, start: [5, 12, 5], heading: 1.2, sticks: tour, seconds: 6, disarmAt: 2 });
runs.push({ ...base, name: 'own rates, no airmode', type: 'freestyle', start: [0, 50, 0], sticks: tour, tune: { rates: { roll: [120, 900, 0.4], pitch: [120, 850, 0.3], yaw: [90, 500, 0.2] }, throttleMid: 0.4, throttleExpo: 0.35, airmode: false } });

const out = runs.map((r) => {
  const d = new Drone(r.type, { ...DEFAULT_TUNE, ...r.tune }, { groundHeight: r.hills ? hills : () => 0, collide: r.wall ? wall : null, wind: r.wind as [number, number, number], gust: r.gust });
  d.setPayload(r.payload); d.reset(r.start as [number, number, number], r.heading); d.mode = r.mode; d.armed = true; r.eff.forEach((e, i) => { d.eff[i] = e; });
  const want: number[][] = []; let s = 0;
  for (let i = 0; i < r.seconds * 1000; i++) {
    while (s < r.sticks.length && i >= Math.round(r.sticks[s][0] * 1000)) { const [, roll, pitch, yaw, throttle] = r.sticks[s++]; d.rc = { roll, pitch, yaw, throttle }; }
    if (r.disarmAt !== undefined && i === r.disarmAt * 1000) d.armed = false;
    d.step(); if (i % 100 === 99) want.push([...d.p, ...d.v, ...d.q, ...d.w, ...d.om, ...d.eff, d.vbat, d.soc, d.current, d.vrs, +d.crashed, +d.armed, +d.onGround, d.impact?.speed ?? 0]);
  }
  return { ...r, disarmAt: r.disarmAt ?? -1, tune: { ...DEFAULT_TUNE, ...r.tune }, hover: d.hoverThrottle, want };
});
const R = rng(77), noise = { rng: Array.from({ length: 50 }, R), hash: [] as number[][], fbm: [] as number[][] };
for (let i = 0; i < 60; i++) { const x = (R() - 0.5) * 900, y = (R() - 0.5) * 900, s = Math.floor(R() * 90); noise.hash.push([Math.floor(x), Math.floor(y), s, hash2(Math.floor(x), Math.floor(y), s)]); noise.fbm.push([x / 9, y / 9, s, fbm(x / 9, y / 9, 3, s)]); }
writeFileSync(new URL('../../godot/test/golden.json', import.meta.url), JSON.stringify({ runs: out, noise }));
console.log(`${out.length} flights, ${out.reduce((n, r) => n + r.want.length, 0)} checkpoints`);
