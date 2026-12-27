import { GROUPS, sideOf, type Group, type MissionDef, type Side } from './missions';

// What the player has done so far. Logic first, storage at the bottom, so tests need no browser.
export type Tier = 'gold' | 'silver' | 'bronze';
export interface Saved { /** Times finished */ done: number; tries: number; score: number; /** Best finish in seconds */ time: number | null; medals: string[] }
export interface Progress { v: 1; side: Side | null; /** Last mission opened */ last: string | null; missions: Record<string, Saved>; /** Gap names flown, by map */ gaps: Record<string, string[]>; /** Best freestyle run and best single combo, by map */ tricks: Record<string, { run: number; combo: number }> }
/** How a flight ended. `lost` counts friends, `left` the drones still in the box. */
export interface Outcome { win: boolean; score: number; time: number; used: number; lost?: number; left?: number; /** Homes the player hit */ homes?: number; /** Went home before the end, where that is allowed */ early?: boolean; /** Most vehicles with one shot */ burst?: number; /** Buildings brought down */ fell?: number }
export interface Medal { id: string; icon: 'done' | 'clock' | 'shield' | 'house' | 'drone' | Tier; text: string; won(o: Outcome): boolean }

export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
/** Lap time with tenths */
export const lap = (s: number) => `${Math.floor(s / 60)}:${(Math.floor(s % 60 * 10) / 10).toFixed(1).padStart(4, '0')}`;

/** What the world can keep count of. Medals for anything else stay hidden. */
export const tracks = { homes: false };
const stockOf = (m: MissionDef) => m.drones.strike + m.drones.dropper + (m.drones.reaper ?? 0) + (m.drones.warthog ?? 0);
const hasFriends = (m: MissionDef) => m.units.some((u) => u.friend) || m.squads.some((s) => s.friend);
const isWar = (m: MissionDef) => sideOf(m) === 'war';

/** What there is to win, easiest first. War: done, quick, and careful. Flying: bronze, silver, gold against the clock. */
export function medalsOf(m: MissionDef): Medal[] {
  if (m.practice) return [];
  const done: Medal = { id: 'done', icon: 'done', text: isWar(m) ? 'Finish the mission' : 'Finish it', won: (o) => o.win };
  if (!isWar(m)) return m.par ? (['bronze', 'silver', 'gold'] as const).map((id, i) => { const s = Math.round(m.par! * [1.6, 1.25, 1][i]); return { id, icon: id, text: `Under ${clock(s)}`, won: (o: Outcome) => o.win && o.time <= s }; }) : [done];
  if (m.free) { const { burst, fell } = m.free; return [done, { id: 'burst', icon: 'drone', text: `${burst} vehicles with one shot`, won: (o) => (o.burst ?? 0) >= burst }, { id: 'fell', icon: 'house', text: `Bring down ${fell} buildings`, won: (o) => (o.fell ?? 0) >= fell }]; }
  const out = [done], spare = Math.max(1, Math.floor(stockOf(m) / 3));
  if (m.par) out.push({ id: 'time', icon: 'clock', text: `Finish in ${clock(m.par)}`, won: (o) => o.win && o.time <= m.par! });
  if (hasFriends(m)) out.push({ id: 'safe', icon: 'shield', text: 'Lose none of ours', won: (o) => o.win && !o.lost });
  if (m.homes && tracks.homes) { const n = m.homes.spare; out.push({ id: 'homes', icon: 'house', text: n ? `Hit ${n} ${n === 1 ? 'home' : 'homes'} or fewer` : 'Hit no homes', won: (o) => o.win && (o.homes ?? 0) <= n }); }
  if (out.length < 3 && stockOf(m) > 1) out.push({ id: 'spare', icon: 'drone', text: `Keep ${spare} ${spare === 1 ? 'drone' : 'drones'} spare`, won: (o) => o.win && (o.left ?? 0) >= spare });
  return out;
}

export const blank = (): Progress => ({ v: 1, side: null, last: null, missions: {}, gaps: {}, tricks: {} });
const obj = (x: unknown): Record<string, unknown> => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {};
const num = (x: unknown, or = 0) => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : or;
const words = (x: unknown) => Array.isArray(x) ? [...new Set(x.filter((q): q is string => typeof q === 'string'))] : [];

/** Reads whatever was stored, keeping the parts that make sense. */
export function parse(raw: string | null): Progress {
  const p = blank(); let d: Record<string, unknown>; try { d = obj(JSON.parse(raw ?? '')); } catch { return p; } if (d.v !== 1) return p;
  if (d.side === 'war' || d.side === 'fly') p.side = d.side; if (typeof d.last === 'string') p.last = d.last;
  for (const [id, x] of Object.entries(obj(d.missions))) { const q = obj(x), t = num(q.time, -1); p.missions[id] = { done: num(q.done), tries: num(q.tries), score: num(q.score), time: t < 0 ? null : t, medals: words(q.medals) }; }
  for (const [map, x] of Object.entries(obj(d.gaps))) p.gaps[map] = words(x);
  for (const [map, x] of Object.entries(obj(d.tricks))) { const q = obj(x); p.tricks[map] = { run: num(q.run), combo: num(q.combo) }; }
  return p;
}

const none: Saved = { done: 0, tries: 0, score: 0, time: null, medals: [] };
export const savedOf = (p: Progress, id: string): Saved => p.missions[id] ?? none;
export const isDone = (p: Progress, id: string) => savedOf(p, id).done > 0;

export interface Report { medals: { medal: Medal; /** Earned on this flight */ got: boolean; /** Never earned before */ fresh: boolean }[]; before: Saved; bestScore: boolean; bestTime: boolean; first: boolean }
/** Add a finished flight, and say what was new about it. */
export function record(p: Progress, m: MissionDef, o: Outcome): Report {
  const before = savedOf(p, m.id), medals = medalsOf(m).map((medal) => { const got = medal.won(o); return { medal, got, fresh: got && !before.medals.includes(medal.id) }; });
  const bestScore = o.win && o.score > before.score, bestTime = o.win && !o.early && (before.time === null || o.time < before.time);
  p.missions[m.id] = { done: before.done + (o.win ? 1 : 0), tries: before.tries + 1, score: bestScore ? Math.round(o.score) : before.score, time: bestTime ? o.time : before.time, medals: [...before.medals, ...medals.filter((x) => x.fresh).map((x) => x.medal.id)] };
  return { medals, before, bestScore, bestTime, first: o.win && !before.done };
}
/** Note a gap flown. True the first time. */
export function foundGap(p: Progress, map: string, name: string) { const l = p.gaps[map] ??= []; if (l.includes(name)) return false; l.push(name); return true; }
/** Note a freestyle score. True if either number is a new best. */
export function freestyle(p: Progress, map: string, run: number, combo: number) { const b = p.tricks[map] ??= { run: 0, combo: 0 }, up = run > b.run || combo > b.combo; b.run = Math.max(b.run, Math.round(run)); b.combo = Math.max(b.combo, Math.round(combo)); return up; }

export interface Total { done: number; of: number; medals: number; medalsOf: number }
export function total(p: Progress, list: MissionDef[]): Total {
  const t: Total = { done: 0, of: 0, medals: 0, medalsOf: 0 }; for (const m of list) { const all = medalsOf(m), s = savedOf(p, m.id); if (!m.practice) { t.of++; if (s.done) t.done++; } t.medals += all.filter((x) => s.medals.includes(x.id)).length; t.medalsOf += all.length; } return t;
}
/** Missions of one side in the order they are played: campaign chapters first, then the other shelves. */
export function ordered(side: Side, missions: MissionDef[], groups: Group[] = GROUPS): MissionDef[] {
  const g = groups.filter((x) => x.side === side); return [...g.filter((x) => x.chapter), ...g.filter((x) => !x.chapter)].flatMap((x) => missions.filter((m) => m.group === x.id));
}
/** What to play next: the first unfinished one after `from`, going round once. */
export function next(p: Progress, side: Side, missions: MissionDef[], from?: string, groups: Group[] = GROUPS): MissionDef | null {
  const list = ordered(side, missions, groups).filter((m) => !m.practice), i = from ? list.findIndex((m) => m.id === from) : -1; return [...list.slice(i + 1), ...list.slice(0, i + 1)].find((m) => !isDone(p, m.id) && m.id !== from) ?? null;
}

const KEY = 'last-mile.progress.v1';
export function loadProgress(): Progress { try { return parse(localStorage.getItem(KEY)); } catch { return blank(); } }
/** False on a first visit. Browsers that keep nothing count as returning, or they would be welcomed every time. */
export function hasProgress(): boolean { try { return localStorage.getItem(KEY) !== null; } catch { return true; } }
export function saveProgress(p: Progress) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ } }
