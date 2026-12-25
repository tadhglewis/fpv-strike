import test from 'node:test';
import assert from 'node:assert/strict';

// Plays real missions with the pilots of tools/playtest: a decent player can win each one, and a player who does nothing does not.
// One seed each, so this says that a mission works, not how hard it is: for that run tools/playtest/run.ts. A change to the game shifts every battle,
// so if the first seed is lost the next ones get a turn. When all of them fail, the mission is probably broken or much harder than it was.
// All 22 missions take about 90 s of processor time, so `npm test` plays the ones in QUICK. After changing missions or combat, play them all:
//   PLAYTEST=all node --import tsx --test test/playtest.test.ts
const { WAR_MISSIONS } = await import('../src/missions-war.ts'), { play } = await import('../tools/playtest/play.ts');
/** Seeds that were won quickly when this was written */
const SEEDS: Record<string, number[]> = {
  convoy: [2, 1, 3], escort: [14, 7, 16], patrol: [14, 2, 17], bird: [5, 7, 6], medevac: [15, 19, 3], battery: [20, 11, 17], trench: [4, 6, 18], hunt: [8, 9, 5], push: [14, 4, 1], race: [15, 9, 6],
  depot: [17, 6, 9], armour: [5, 15, 4], needle: [5, 3, 8], line: [8, 7, 16], guns: [10, 1, 12], night: [10, 16, 7], bog: [11, 20, 9], ring: [15, 18, 6], reaper: [6, 8, 9], last: [17, 7, 2], home: [15, 14, 4], farm: [18, 9, 17],
};
/** Short ones that between them cover both maps, flak, a jammer, a helicopter, an ambush, moving targets, the Reaper and the last mission */
const QUICK = ['bird', 'hunt', 'needle', 'guns', 'last'];
/** Seconds that the idle player is watched. Whole missions of doing nothing are for the runner. */
const IDLE = 130;

for (const map of new Set(WAR_MISSIONS.map((m) => m.map))) for (const m of WAR_MISSIONS.filter((x) => x.map === map && !x.practice)) test(`${m.id}: a decent player can win, and it does not win itself`, { skip: process.env.PLAYTEST === 'all' || QUICK.includes(m.id) ? false : 'only with PLAYTEST=all' }, async () => {
  const lost: string[] = []; for (const seed of SEEDS[m.id] ?? [1, 2, 3, 4]) { const r = await play(m, 'decent', seed); assert.deepEqual(r.odd.filter((o) => o.kind === 'error'), []); if (r.end === 'win') { lost.length = 0; break; } lost.push(`seed ${seed}: ${r.why}`); }
  assert.deepEqual(lost, []);
  const idle = await play(m, 'idle', 1, IDLE); assert.notEqual(idle.end, 'win', `won itself in ${idle.clock} s`);
});
