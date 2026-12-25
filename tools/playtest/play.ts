// Plays one mission from first launch to the end screen and writes down what happened.
import { sphereBox } from '../../src/kit.ts';
import { Soldier } from '../../src/soldier.ts';
import type { Game } from '../../src/game.ts';
import type { MissionDef } from '../../src/missions.ts';
import type { Unit } from '../../src/unit.ts';
import { FRAME, open } from './sim.ts';
import { Pilot, type PilotId, type Sortie } from './pilots.ts';

export interface Odd { kind: 'stuck' | 'overlap' | 'in wall' | 'jump' | 'idle soldiers' | 'free goal' | 'error'; t: number; what: string }
export interface Run {
  mission: string; pilot: PilotId; seed: number; /** 'none' when it was still going at the limit */ end: 'win' | 'lose' | 'none'; why: string; /** Mission clock, as the medals count it, and real seconds since the first launch */ clock: number; real: number;
  used: number; left: number; kills: number; /** Own vehicles and people out of action */ lostUnits: number; lostMen: number; stages: { id: string; s: number }[]; /** Longest spell without a shot, a hit, a blast, a radio line or a new stage, and when it began */ quiet: number; quietAt: number;
  sorties: Sortie[]; shots: number; odd: Odd[]; ms: number; /** Homes the player hit */ homes: number;
}
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** How deep two vehicles, seen from above as rectangles, stand in each other. */
function overlap(a: Unit['body'], b: Unit['body']) {
  let best = 1e9; const dx = b.x - a.x, dz = b.z - a.z; for (const y of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) { const ux = Math.sin(y), uz = Math.cos(y), half = (q: Unit['body']) => Math.abs(Math.sin(q.yaw) * ux + Math.cos(q.yaw) * uz) * q.shape.hl + Math.abs(Math.cos(q.yaw) * ux - Math.sin(q.yaw) * uz) * q.shape.hw; best = Math.min(best, half(a) + half(b) - Math.abs(dx * ux + dz * uz)); if (best <= 0) return 0; } return best;
}
export async function play(m: MissionDef, pilot: PilotId, seed: number, limit = 1200, each?: (g: Game, p: Pilot) => void): Promise<Run> {
  const began = performance.now(), run: Run = { mission: m.id, pilot, seed, end: 'none', why: '', clock: 0, real: 0, used: 0, left: 0, kills: 0, lostUnits: 0, lostMen: 0, stages: [], quiet: 0, quietAt: 0, sorties: [], shots: 0, odd: [], ms: 0, homes: 0 };
  const { g, w, step, close } = await open(m, seed), P = new Pilot(pilot, g, seed), D = g.director, told = new Set<string>();
  const odd = (kind: Odd['kind'], what: string, key = what) => { if (told.has(kind + key)) return; told.add(kind + key); run.odd.push({ kind, t: Math.round(g.time), what }); };
  let last = 0, loud = 0; const event = () => { if (g.time - last > run.quiet) { run.quiet = g.time - last; run.quietAt = last; } last = g.time; };
  // Everything that makes a noise or a line on screen counts as something happening
  const blast = g.blast.bind(g); g.blast = (...a) => { event(); blast(...a); }; const noise = g.combat.noise.bind(g.combat); g.combat.noise = (...a) => { loud++; noise(...a); }; const say = g.say.bind(g); g.say = (...a) => { event(); say(...a); };
  const damage = g.damage.bind(g), mine = new Set<unknown>(); g.damage = (u, k, why, by = 'you', from) => { if (by === 'you' && k > 0) mine.add(u); damage(u, k, why, by, from); };
  const still = new Map<Unit, { t: number; p: number[] }>(), idle = new Map<Soldier, number>(), was = new Map<Unit, number[]>(), closeBy = new Map<string, number>(); let stage = -1, entered = 0, poll = 0, done: boolean[] = [], heard = 0;
  const name = (u: Unit) => `${u.def.kind} "${u.def.tag ?? ''}" (${m.units.indexOf(m.units.find((x) => x.kind === u.def.kind && x.x === u.def.x && x.z === u.def.z && x.route?.from === u.def.route?.from && x.route?.road === u.def.route?.road && x.tag === u.def.tag && x.track === u.def.track)!)})`, place = (p: ArrayLike<number>) => `at ${Math.round(p[0])}, ${Math.round(p[2])}`;
  try {
    while (g.phase !== 'over' && g.time < limit) {
      P.act(); step(P.c); each?.(g, P);
      if (loud !== heard) { heard = loud; event(); }
      if (D) {
        if (D.i !== stage) { if (stage >= 0) run.stages.push({ id: D.stages[stage].id, s: Math.round(g.time - entered) }); stage = D.i; entered = g.time; done = []; event(); }
        D.done.forEach((x, i) => { if (!x || done[i]) return; done[i] = true; event(); const q = D.stage.goals[i]; if (q?.kind !== 'destroy') return; const all = [...D.units(q.tag), ...D.men(q.tag)], own = g.kills; if (!own && all.length && !all.some((x) => mine.has(x))) odd('free goal', `"${q.text}" (${D.stage.id}) was done with no hit by the player`); });
      }
      for (const u of g.units) { const b = was.get(u); if (b && u.alive && Math.hypot(u.pos[0] - b[0], u.pos[2] - b[1]) > 2.5) odd('jump', `${name(u)} moved ${Math.hypot(u.pos[0] - b[0], u.pos[2] - b[1]).toFixed(1)} m in one frame ${place(u.pos)}`, name(u)); if (!u.pos.every(Number.isFinite)) throw new Error(`${name(u)} has no position`); was.set(u, [u.pos[0], u.pos[2]]); }
      if (!g.drone.p.every(Number.isFinite)) throw new Error('the drone has no position');
      if ((poll -= FRAME) > 0) continue; poll = 0.5; if (D && !D.live) continue;
      for (const u of g.units) {
        const d = u.driver; if (u.def.fly || !d?.path || u.out || u.held || u.halted || u.immobile || u.bogged || u.arrived || u.unloading || u.speed > 0.15) { still.delete(u); continue; }
        const s = still.get(u); if (!s) still.set(u, { t: g.time, p: [...u.pos] }); else if (g.time - s.t > 45) odd('stuck', `${name(u)} stood for 45 s ${place(u.pos)}, ${Math.round(d.rem)} m from the end of its way`, name(u));
      }
      for (let i = 0; i < g.units.length; i++) { const a = g.units[i]; if (a.def.fly || !a.driver) continue;
        for (let j = 0; j < i; j++) { const b = g.units[j]; if (b.def.fly || (a.driver.v === 0 && b.body.v === 0) || flat(a.pos, b.pos) > 9) continue; const k = overlap(a.body, b.body), key = `${name(a)} and ${name(b)}`; if (k > 0.7) { const n = (closeBy.get(key) ?? 0) + 1; closeBy.set(key, n); if (n === 3) odd('overlap', `${key} ${k.toFixed(1)} m into each other ${place(a.pos)}`, key); } }
        if (a.speed > 0.2 && a.alive) for (const q of w.grid.near(a.pos[0], a.pos[2], 2)) if (!['wire', 'rubble', 'prop'].includes(q.what) && sphereBox(q, a.pos[0], a.pos[1] + 1.2, a.pos[2], 0.6)) { odd('in wall', `${name(a)} drove through a ${q.what} ${place(a.pos)}`, name(a)); break; }
      }
      for (const s of g.squad) { // armed, unhurt, with an enemy in plain view close by, and doing nothing about it
        if (s.out || s.ride || !s.armed || s.patient || s.fled > g.time || s.team?.quiet || s.team?.mode === 'break' || s.supp > 0.5 || s.alert > 1) { idle.delete(s); continue; }
        const foe = g.squad.find((o) => o.ours !== s.ours && !o.out && !o.ride && !o.team?.quiet && flat(o.pos, s.pos) < 35 && w.sees([s.pos[0], s.pos[1] + 1.4, s.pos[2]], [o.pos[0], o.pos[1] + 1, o.pos[2]])); if (!foe || g.time - s.fired < 20) { idle.delete(s); continue; }
        const t = idle.get(s) ?? g.time; idle.set(s, t); if (g.time - t > 20) odd('idle soldiers', `a ${s.ours ? 'friendly' : 'enemy'} ${s.kit.type} of "${s.squad.tag ?? 'crew'}" did not fire for 20 s with an enemy in view ${Math.round(flat(foe.pos, s.pos))} m away ${place(s.pos)}`, `${s.squad.tag}`);
      }
    }
    event();
  } catch (e) { odd('error', (e as Error).stack?.split('\n').slice(0, 3).join(' | ') ?? String(e)); }
  if (D && stage >= 0) run.stages.push({ id: D.stages[stage].id, s: Math.round(g.time - entered) });
  const r = g.result; Object.assign(run, { end: r ? (r.win ? 'win' : 'lose') : 'none', why: r ? (r.win ? '' : r.text) : `still in "${D?.stage.id ?? ''}"`, clock: Math.round(g.clock), real: Math.round(g.time), used: g.used, left: g.spare, kills: g.kills, lostUnits: g.units.filter((u) => u.ours && u.out).length, lostMen: g.squad.filter((s) => s.ours && s.out).length, sorties: P.sorties, shots: P.shots, homes: D?.homes.hit ?? 0, quiet: Math.round(run.quiet), quietAt: Math.round(run.quietAt) });
  try { close(); } catch (e) { odd('error', 'on leaving: ' + (e as Error).message); }
  run.ms = Math.round(performance.now() - began); return run;
}
