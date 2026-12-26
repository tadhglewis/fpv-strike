import type { MapDef, P2 } from './maps';
import { cityPlan, footprints, RIVER as WATER } from './maps-city';
import { clamp, smooth, vnoise } from './noise';

// What the printed map needs to know about towns: how far they reach, which streets matter, where the water runs. All of it worked out from the ground itself. Numbers only.
export interface Line { pts: P2[]; w: number; /** 2 avenue or ring road, 1 street, 0 lane */ rank: number }
export const streetsOf = (map: MapDef): Line[] => (map.city ? cityPlan(map)?.streets : null) ?? [];
/** Wide enough to show from far off */
export const isMain = (s: Line) => s.rank > 1 || s.w >= 13;
export const parksOf = (map: MapDef): P2[][] => (map.city ? cityPlan(map)?.parks : null) ?? [];
/** The river through a city, west to east, and its banks */
export const riverOf = (map: MapDef | undefined): (Line & { banks: P2[] }) | null => map?.city ? { pts: WATER.line, w: WATER.w, rank: 2, banks: WATER.banks } : null;

const C = 20, N = 170, HALF = C * N / 2;
export interface Town { /** 0 open country .. 1 built up */ area(x: number, z: number): number; /** 0 low houses .. 1 towers side by side */ core(x: number, z: number): number }
function blur(a: Float32Array, times: number) { let p = a; for (let n = 0; n < times * 2; n++) { const q = new Float32Array(N * N), d = n % 2 ? N : 1; for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) { const o = j * N + i; q[o] = (p[o - 2 * d] + p[o - d] + p[o] + p[o + d] + p[o + 2 * d]) / 5; } p = q; } return p; }
const towns = new Map<unknown, Town>();
/** How built up the ground is: every building's plot, run together and softened, so a town ends where its last houses do. */
export function townOf(map: MapDef): Town {
  const key = map.city ?? map.buildings, had = towns.get(key); if (had) return had; const plot = new Float32Array(N * N), tall = new Float32Array(N * N);
  const put = (x: number, z: number, yaw: number, w: number, d: number, h: number) => { const a = w / 2 + 17, b = d / 2 + 17, R = Math.hypot(a, b), c = Math.cos(yaw), s = Math.sin(yaw), k = clamp((h - 16) / 45, 0, 1); for (let j = Math.max(0, Math.floor((z - R + HALF) / C)); j <= Math.min(N - 1, (z + R + HALF) / C); j++) for (let i = Math.max(0, Math.floor((x - R + HALF) / C)); i <= Math.min(N - 1, (x + R + HALF) / C); i++) { const u = (i + 0.5) * C - HALF - x, v = (j + 0.5) * C - HALF - z; if (Math.abs(u * c - v * s) > a || Math.abs(u * s + v * c) > b) continue; const o = j * N + i; plot[o] = 1; tall[o] = Math.max(tall[o], k); } };
  const plan = map.city ? cityPlan(map) : null; if (plan) for (const b of [...plan.buildings, ...plan.beyond]) for (const f of b.vols.length > 1 || b.use === 'parking' ? footprints(b) : b.vols) put(f.x, f.z, f.yaw, f.w, f.d, b.h); for (const b of map.buildings) if (b.kind !== 'bunker' && b.kind !== 'tower') put(b.x, b.z, b.yaw, b.w ?? 11, b.d ?? b.w ?? 9, b.h ?? 5);
  const A = blur(plot, 2), T = blur(tall, 2), read = (g: Float32Array, x: number, z: number) => { const u = (x + HALF) / C - 0.5, v = (z + HALF) / C - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i > N - 2 || j > N - 2) return 0; const s = u - i, t = v - j, o = j * N + i; return (g[o] * (1 - s) + g[o + 1] * s) * (1 - t) + (g[o + N] * (1 - s) + g[o + N + 1] * s) * t; };
  const town: Town = { area: (x, z) => { const a = read(A, x, z); return a < 0.02 ? 0 : smooth(0.2, 0.66, a + (vnoise(x / 70, z / 70, 12) - 0.5) * 0.34); }, core: (x, z) => smooth(0.12, 0.6, read(T, x, z)) }; towns.set(key, town); return town;
}
/** The stretches of a street that lie in town, so none of them ends out in a field */
export function inTown(pts: P2[], town: Town, least = 0.3): P2[][] {
  const out: P2[][] = []; let run: P2[] = []; const cut = () => { if (run.length > 4) out.push(run); run = []; };
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 30)); for (let k = 0; k < n + (i === pts.length - 2 ? 1 : 0); k++) { const p: P2 = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]; if (Math.max(town.area(p[0] - 30, p[1] - 30), town.area(p[0] + 30, p[1] + 30), town.area(p[0] + 30, p[1] - 30), town.area(p[0] - 30, p[1] + 30)) > least) run.push(p); else cut(); } } cut(); return out;
}
/** Roads end at the edge of the flying ground. From further out they carry on across country, bending as roads do. */
export function carryOn(a: P2, b: P2, ox = 0, oz = 0): P2[] {
  const way = Math.atan2(a[1] - b[1], a[0] - b[0]); let [x, z] = a; const out: P2[] = []; for (let i = 1; i < 14; i++) { const t = way + (vnoise((x + ox) / 900 + 4, (z + oz) / 900, 71) - 0.5) * 1.5 * Math.min(1, i / 2); x += Math.cos(t) * 620; z += Math.sin(t) * 620; out.push([x, z]); } return out;
}
/** A map's own roads and main streets as they look from far off, the country ones carried on past its edges. `through` is the road that ties the maps together; a city's stops at `south`, where the next map's takes over. */
export function farRoads(map: MapDef, ox = 0, oz = 0, south = 1e9): (Line & { through?: boolean; /** Ends inside the town, so it is drawn melting into it */ soft?: boolean; paved: boolean })[] {
  const edge = (p: P2) => Math.max(Math.abs(p[0]), Math.abs(p[1])) > 990, grow = (pts: P2[], from = true, to = true): P2[] => [...(from && edge(pts[0]) ? carryOn(pts[0], pts[1], ox, oz).reverse() : []), ...pts, ...(to && edge(pts[pts.length - 1]) ? carryOn(pts[pts.length - 1], pts[pts.length - 2], ox, oz) : [])];
  if (!map.city) return map.roads.map((r, i) => ({ pts: grow(r.pts), w: r.width, rank: 1, paved: r.paved, through: !i }));
  const town = townOf(map), main = streetsOf(map).filter(isMain), out: ReturnType<typeof farRoads> = main.flatMap((s) => inTown(s.pts, town).map((pts) => ({ ...s, pts, paved: true, soft: true }))); const own = map.roads[0].pts, k = Math.max(0, own.findIndex((p) => p[1] <= south)), a = own[k - 1], b = own[k], t = a ? (south - a[1]) / (b[1] - a[1]) : 0; out.push({ pts: grow(a ? [[a[0] + (b[0] - a[0]) * t, south], ...own.slice(k)] : own, !a), w: map.roads[0].width, rank: 2, paved: true, through: true });
  // One road out to each side: the main street that reaches furthest towards the middle of that edge
  for (const s of [-1, 1]) { const ends = main.flatMap((m) => [m, { ...m, pts: [...m.pts].reverse() }]).filter(({ pts: p }) => p[p.length - 1][0] * s > 900).sort(({ pts: p }, { pts: q }) => Math.abs(p[p.length - 1][1]) - Math.abs(q[q.length - 1][1])), p = ends[0]?.pts; if (p) out.push({ pts: [...p, ...carryOn(p[p.length - 1], p[p.length - 2], ox, oz)], w: ends[0].w, rank: 1, paved: true }); }
  for (const r of map.roads) if (!r.laid && r !== map.roads[0]) out.push({ pts: r.pts, w: r.width, rank: 0, paved: r.paved }); return out;
}
