import test from 'node:test';
import assert from 'node:assert/strict';
import { battle } from './battle.ts';

const { MISSIONS } = await import('../src/missions.ts');
type Fly = { type: string; phase: string; lostT: number; fly(dt: number): void };

// Below 0.45 the screen says WEAK SIGNAL and the picture tears, which looks just like jamming.
for (const m of MISSIONS.filter((x) => x.drones.strike && x.units.length)) test(`${m.id}: the picture is good at every target once no jammer is left`, async () => {
  const { g } = await battle(m.map, m.units, m.squads, m), f = g as unknown as Fly; f.type = 'strike';
  const picture = (at: ArrayLike<number>) => { const x = at[0] + 6, z = at[2] + 4; let sum = 0; for (let i = 0; i < 40; i++) { f.phase = 'fly'; f.lostT = 0; g.drone.crashed = false; g.drone.p = [x, g.w.ground(x, z) + 8, z]; f.fly(1); sum += g.video; } return sum / 40; };
  const jammers = g.units.filter((u) => u.def.kind === 'jammer'); for (const u of jammers) assert.ok(picture(u.pos) < 0.5, 'a live jammer spoils the picture');
  for (const u of jammers) u.kill(g.fx);
  for (const u of g.units) { const q = picture(u.pos); assert.equal(g.jam, 0); assert.ok(q > 0.5, `${u.def.kind} at ${Math.round(u.pos[0])}, ${Math.round(u.pos[2])}: ${q.toFixed(2)}`); }
});
