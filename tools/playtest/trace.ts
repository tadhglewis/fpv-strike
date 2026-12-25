// One run, line by line, for reproducing what the tables report: node --import tsx tools/playtest/trace.ts escort expert 2 [seconds between positions]
import { WAR_MISSIONS } from '../../src/missions-war.ts';
import { play } from './play.ts';
import type { PilotId } from './pilots.ts';

const [id, pilot, seed, every = '10'] = process.argv.slice(2), m = WAR_MISSIONS.find((x) => x.id === id)!; let next = 0, stage = '', phase = ''; const said = new Set<unknown>();
const r = await play(m, pilot as PilotId, +seed, 1200, (g, P) => {
  const t = g.time.toFixed(1).padStart(6), D = g.director, d = g.drone;
  if (D && D.stage.id !== stage) { stage = D.stage.id; console.log(`${t} == ${stage}: ${D.stage.goals.map((_, i) => D.goalText(i)).join(' | ')}`); }
  if (g.phase !== phase) { phase = g.phase; console.log(`${t} -- ${phase}${phase === 'fly' ? ` ${g.type}` : phase === 'review' ? `: ${g.reviewText} (going for ${P.aim})` : ''}  stock ${g.stock.strike}/${g.stock.dropper}/${g.stock.reaper}`); }
  for (const n of g.notes) if (!said.has(n)) { said.add(n); console.log(`${t}    ${n.text}`); }
  if (g.time > next) { next = g.time + +every; const at = (p: ArrayLike<number>) => `${Math.round(p[0])},${Math.round(p[2])}`;
    console.log(`${t}    ${g.phase === 'fly' ? g.reaper ? `Reaper aims ${at(g.reaper.aim)} hp ${g.reaper.hp.toFixed(2)} left ${g.reaper.left.agm}/${g.reaper.left.gbu}` : `drone ${at(d.p)} up ${(d.p[1] - g.w.ground(d.p[0], d.p[2])).toFixed(0)} v ${d.speed.toFixed(0)} video ${g.video.toFixed(2)} bombs ${g.bombsLeft} soc ${d.soc.toFixed(2)}` : ''} for ${P.aim} | ${g.units.filter((u) => !u.out && (u.driver?.path || u.def.fly)).map((u) => `${u.def.friend ? '+' : ''}${u.def.kind} ${at(u.pos)} v${u.speed.toFixed(0)}${u.bogged ? ' bogged' : ''}${u.immobile ? ' immobile' : ''}${u.halted ? ' halted' : ''}${u.arrived ? ' arrived' : ''}${u.held ? ' held' : ''}`).join('; ')}`); }
});
console.log(JSON.stringify({ ...r, sorties: undefined, odd: undefined })); for (const s of r.sorties) console.log(`${s.craft} ${s.at.toFixed(0)}-${s.end.toFixed(0)} ${s.target} ${s.aimed ? '' : '(aimed off) '}${s.hit ? 'HIT ' : ''}${s.result}`); for (const o of r.odd) console.log(`! ${o.kind} at ${o.t} s: ${o.what}`);
