// Plays every war mission with every pilot over many seeds, on all cores.
//   node --import tsx tools/playtest/run.ts [--missions a,b] [--pilots idle,novice,decent,expert] [--seeds 20] [--from 1] [--out results.json] [--limit 1200]
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WAR_MISSIONS } from '../../src/missions-war.ts';
import type { PilotId } from './pilots.ts';
import type { Run } from './play.ts';
import { table } from './report.ts';

interface Job { mission: string; pilot: PilotId; seed: number; limit: number }
if (process.send) {
  const { play } = await import('./play.ts');
  process.on('message', async (j: Job) => { process.send!(await play(WAR_MISSIONS.find((m) => m.id === j.mission)!, j.pilot, j.seed, j.limit)); });
  process.send('ready');
} else {
  const arg = (n: string, d: string) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
  const ids = arg('missions', WAR_MISSIONS.filter((m) => !m.practice).map((m) => m.id).join(',')).split(','), pilots = arg('pilots', 'idle,novice,decent,expert').split(',') as PilotId[], n = +arg('seeds', '20'), from = +arg('from', '1'), limit = +arg('limit', '1200');
  // One map after another, so that a worker seldom has to build a second one
  const jobs: Job[] = [...ids].sort((a, b) => WAR_MISSIONS.find((m) => m.id === a)!.map.localeCompare(WAR_MISSIONS.find((m) => m.id === b)!.map)).flatMap((mission) => pilots.flatMap((pilot) => Array.from({ length: n }, (_, i) => ({ mission, pilot, seed: from + i, limit })))), out: Run[] = [], all = jobs.length, t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), all) }, () => new Promise<void>((ok, bad) => {
    const w = fork(fileURLToPath(import.meta.url), [], { execArgv: ['--import', 'tsx'] }); let now: Job | undefined;
    w.on('message', (r: Run | 'ready') => { if (r !== 'ready') { out.push(r); if (out.length % 100 === 0) console.error(`${out.length} of ${all}, ${Math.round((Date.now() - t0) / 1000)} s`); } now = jobs.shift(); if (now) w.send(now); else { w.disconnect(); ok(); } });
    w.on('exit', (c) => { if (c) bad(new Error(`worker died in ${JSON.stringify(now)}`)); });
  })));
  out.sort((a, b) => ids.indexOf(a.mission) - ids.indexOf(b.mission) || pilots.indexOf(a.pilot) - pilots.indexOf(b.pilot) || a.seed - b.seed);
  const file = arg('out', ''); if (file) writeFileSync(file, JSON.stringify(out));
  console.log(table(out)); console.error(`${all} runs in ${Math.round((Date.now() - t0) / 1000)} s`);
}
