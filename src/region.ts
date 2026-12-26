import { MAPS, type MapDef, type P2 } from './maps';
import { GROUPS, MISSIONS, type Group, type MissionDef, type UnitDef } from './missions';
import { isDone, type Progress } from './progress';
import { riverOf } from './settlement';

// How the game's maps lie next to each other: one country, south to north, tied together by the main road. Numbers only, so tests need no browser.
/** One map in the region. `x`, `z` is where its middle lies; `south` and `north` are the lines, in region metres, where it hands over to its neighbours. */
export interface Place { id: string; name: string; /** Missing while the map is still being built */ map?: MapDef; x: number; z: number; south: number; north: number }

/** Point a share of the way along a line, by distance. */
export function along(pts: P2[], f: number): P2 {
  const L = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])); let d = Math.max(0, Math.min(1, f)) * L.reduce((a, b) => a + b, 0);
  for (let i = 0; i < L.length; i++) { if (d <= L[i] && L[i] > 0) { const t = d / L[i]; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; } d -= L[i]; } return pts[pts.length - 1];
}
function whereIs(u: UnitDef, map: MapDef): P2 {
  if (u.route && map.roads[u.route.road]) return along(map.roads[u.route.road].pts, (u.route.from + u.route.to) / 2); if (u.track?.pts.length) return along(u.track.pts, 0.5);
  if (u.fly) { const p = u.fly.path.find((q) => q[3]) ?? u.fly.path[u.fly.path.length >> 1]; return [p[0], p[1]]; } return [u.x, u.z];
}
/** Where on its own map a mission happens: of all the places it sends you, the one nearest to the rest, so a pin never lands on empty ground between two of them. */
export function spotOf(m: MissionDef): P2 {
  const map = MAPS[m.map], goals = m.stages?.flatMap((s) => s.goals) ?? [], tags = new Set(goals.map((g) => g.tag).filter(Boolean)), all = [...m.units.map((u) => ({ u, p: whereIs(u, map) })), ...m.squads.map((u) => ({ u, p: [u.x, u.z] as P2 }))];
  let pts: P2[] = [...goals.flatMap((g): P2[] => g.gates ? [along(g.gates.map((q): P2 => [q[0], q[1]]), 0.6)] : g.at ? [g.at] : []), ...all.filter(({ u }) => u.primary || (u.tag && tags.has(u.tag))).map((x) => x.p), ...map.buildings.filter((b) => b.tag && tags.has(b.tag)).map((b): P2 => [b.x, b.z])];
  if (!pts.length) pts = all.map((x) => x.p); if (!pts.length) return m.relay ?? [map.pad.x, map.pad.z];
  const far = (a: P2) => pts.reduce((s, b) => s + Math.hypot(a[0] - b[0], a[1] - b[1]), 0); return pts.reduce((a, b) => far(b) < far(a) ? b : a);
}

/** Where the widest paved road crosses a line from west to east. */
export function mainRoadAt(map: MapDef | undefined, z: number): number | null {
  for (const r of [...map?.roads ?? []].filter((q) => q.paved).sort((a, b) => b.width - a.width)) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i]; if (a[1] !== b[1] && (a[1] - z) * (b[1] - z) <= 0) return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]); }
  return null;
}
/** South to north, with how far each map's ground is used before the next one takes over, in its own metres. */
const CHAIN = [{ id: 'lowlands', name: 'Borova', south: 1400, north: -760 }, { id: 'works', name: 'Kesten Works', south: 800, north: -700 }, { id: 'kesten', name: 'Kesten', south: 700, north: -1500 }];
/** Lay the maps end to end, each shifted sideways until its main road meets the last one's. */
export function layOut(maps: Record<string, MapDef>): Place[] {
  const out: Place[] = []; for (const c of CHAIN) { const map = maps[c.id], a = out[out.length - 1]; if (!a) { out.push({ id: c.id, name: c.name, map, x: 0, z: 0, south: c.south, north: c.north }); continue; }
    const z = a.north - c.south, x = a.x + (mainRoadAt(a.map, a.north - a.z) ?? 0) - (mainRoadAt(map, c.south) ?? 0); out.push({ id: c.id, name: c.name, map, x, z, south: a.north, north: z + c.north }); } return out;
}
export const PLACES = layOut(MAPS);
/** Everything worth showing, corner to corner */
export const BOUNDS: [P2, P2] = [[-1250, 980], [1750, -4260]];
/** From the east through the city, along the bed it has there, then south, well west of any ground that is flown over, so the map never promises water the game does not have. */
export const RIVER: P2[] = (() => { const { x, z, map } = PLACES[2], c = (riverOf(map)?.pts ?? [[-1100, 56], [1100, 56]] as P2[]).map((p): P2 => [p[0] + x, p[1] + z]), w = c[0], e = c[c.length - 1], f = c[Math.max(0, c.length - 4)], L = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1, on = (d: number): P2 => [e[0] + (e[0] - f[0]) / L * d, e[1] + (e[1] - f[1]) / L * d]; return [[e[0] + 8000, e[1] - 900], [e[0] + 5000, e[1] - 200], [e[0] + 2900, e[1] - 560], [e[0] + 1500, e[1] - 150], [e[0] + 800, e[1] - 60], on(300), ...[...c].reverse(), [w[0] - 330, w[1] + 130], [w[0] - 540, w[1] + 520], [w[0] - 420, w[1] + 980], [-1300, -1400], [-1200, -900], [-1420, -500], [-1330, 40], [-1540, 560], [-1450, 1200], [-1700, 2200]]; })();
/** The place a map belongs to. Peacetime copies share their roads with the original. Places from the real world have none. */
export const placeOf = (map: string) => PLACES.find((p) => p.map && (p.id === map || p.map.roads === MAPS[map]?.roads));
export const toRegion = (p: Place, at: P2): P2 => [at[0] + p.x, at[1] + p.z];
/** Where a mission is in the region, or null if it is somewhere else altogether. */
export function regionSpot(m: MissionDef): P2 | null { const p = placeOf(m.map); return p ? toRegion(p, spotOf(m)) : null; }

// The front, west to east, before the first chapter and after each one
const XS = [-6000, -1200, -500, -180, 20, 220, 480, 1100, 6000];
const LINES = [
  [420, 330, 240, 60, -90, 20, 190, 330, 420],
  [-40, -80, -150, -185, -312, -190, -90, -60, -40],
  [-540, -620, -690, -715, -700, -660, -630, -640, -580],
  [-1690, -1820, -1950, -2020, -2050, -2075, -2040, -1950, -1890],
  [-2060, -2130, -2230, -2280, -2310, -2330, -2320, -2250, -2160],
  [-3640, -3780, -3900, -3950, -3980, -3990, -3980, -3900, -3820],
];
/** How far the campaign has come: 1 for each finished chapter, and a share for one under way. Every first win moves it. */
export function levelOf(p: Progress, groups: Group[] = GROUPS, missions: MissionDef[] = MISSIONS): number {
  return groups.filter((g) => g.chapter).reduce((n, g) => { const l = missions.filter((m) => m.group === g.id && !m.practice); return n + (l.length ? l.filter((m) => isDone(p, m.id)).length / l.length : 0); }, 0);
}
export function frontAt(level: number): P2[] { const l = Math.max(0, Math.min(LINES.length - 1, level)), i = Math.min(LINES.length - 2, Math.floor(l)), t = l - i, p = XS.map((x, j): P2 => [x, LINES[i][j] + (LINES[i + 1][j] - LINES[i][j]) * t]), n = p.length, a = p[0], b = p[n - 1];
  // Even steps out to the far ends, or the smoothed line folds back on itself
  const out = (from: P2, to: P2, x: number): P2 => [x, from[1] + (to[1] - from[1]) * (x - from[0]) / (to[0] - from[0])]; return [a, out(p[1], a, -2600), out(p[1], a, -1900), ...p.slice(1, -1), out(p[n - 2], b, 1800), out(p[n - 2], b, 2500), b]; }
/** How far north the front is at one spot */
export function frontZ(level: number, x: number): number { const f = frontAt(level); for (let i = 1; i < f.length; i++) if (x <= f[i][0]) { const a = f[i - 1], b = f[i], t = Math.max(0, (x - a[0]) / (b[0] - a[0])); return a[1] + (b[1] - a[1]) * t; } return f[f.length - 1][1]; }
export const held = (level: number, p: P2) => p[1] > frontZ(level, p[0]);
