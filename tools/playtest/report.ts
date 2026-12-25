// Turns runs into tables.
import { WAR_MISSIONS } from '../../src/missions-war.ts';
import type { Run } from './play.ts';

export const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2 : NaN; };
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
/** Most common first: "text ×3" */
export const tally = (a: string[], top = 3) => { const c = new Map<string, number>(); for (const x of a) c.set(x, (c.get(x) ?? 0) + 1); return [...c].sort((x, y) => y[1] - x[1]).slice(0, top).map(([k, n]) => `${k} ×${n}`).join('; '); };
export interface Row { mission: string; pilot: string; n: number; win: number; clock: number; fast: number; underPar: number; left: number; used: number; lostUnits: number; lostMen: number; quiet: number; why: string; hit: number; none: number }
export function rows(runs: Run[]): Row[] {
  const out: Row[] = []; for (const key of new Set(runs.map((r) => `${r.mission}|${r.pilot}`))) {
    const [mission, pilot] = key.split('|'), R = runs.filter((r) => r.mission === mission && r.pilot === pilot), W = R.filter((r) => r.end === 'win'), par = WAR_MISSIONS.find((m) => m.id === mission)?.par ?? 0, S = R.flatMap((r) => r.sorties.filter((s) => s.craft === 'strike' && s.end && s.target !== '-'));
    out.push({ mission, pilot, n: R.length, win: W.length / R.length, clock: median(W.map((r) => r.clock)), fast: Math.min(...W.map((r) => r.clock)), underPar: par ? W.filter((r) => r.clock <= par).length / R.length : NaN, left: mean(W.map((r) => r.left)), used: mean(R.map((r) => r.used)), lostUnits: mean(R.map((r) => r.lostUnits)), lostMen: mean(R.map((r) => r.lostMen)), quiet: Math.max(...R.map((r) => r.quiet)), why: tally(R.filter((r) => r.end !== 'win').map((r) => r.why)), hit: S.filter((s) => s.hit).length / (S.length || 1), none: R.filter((r) => r.end === 'none').length / R.length });
  } return out;
}
const pc = (x: number) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : '–'), num = (x: number, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
export function table(runs: Run[]) {
  return ['| mission | par | pilot | won | median win | best | within par | hits | used | left | vehicles / people lost | longest quiet | lost because |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|', ...rows(runs).map((r) => `| ${r.mission} | ${WAR_MISSIONS.find((m) => m.id === r.mission)?.par ?? '–'} | ${r.pilot} | ${pc(r.win)} | ${num(r.clock)} | ${num(r.fast)} | ${pc(r.underPar)} | ${r.pilot === 'idle' ? '–' : pc(r.hit)} | ${num(r.used, 1)} | ${num(r.left, 1)} | ${num(r.lostUnits, 1)} / ${num(r.lostMen, 1)} | ${num(r.quiet)} | ${r.why} |`)].join('\n');
}
