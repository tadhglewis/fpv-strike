import { CITY_DATA } from './city-data';
import type { MapDef, P2, RoadDef } from './maps';
import type { HouseId, HouseSpot } from './city-house';
import { clamp, rng, smooth, vnoise } from './noise';
import type { Loose } from './city-kit';
import { CLEAR, dressStreet } from './city-street';
import { layYards } from './city-yard';

// Kesten, the city, as the game reads it. The street plan is made by city-plan.ts and baked into city-data.ts;
// this file turns it into streets to drive on, ground cover, and buildings with a look of their own. No meshes.

/** How badly an area has been fought over: k 0 untouched .. 1 shelled for weeks, fading out over the last third of r. */
export interface WarZone { x: number; z: number; r: number; k: number }
export interface CitySpec { war: WarZone[] }
export interface Street { id: string; /** Centre line */ pts: P2[]; /** Kerb to kerb */ w: number; /** Pavement on each side */ walk: number; /** 2 main road or ring, 1 street, 0 lane */ rank: 0 | 1 | 2; /** Junctions: metres along it, and how far each reaches either way */ meets: [number, number][] }
export type Quarter = 'old' | 'dense' | 'business' | 'slabs' | 'houses' | 'village' | 'sheds';
export type StyleId = 'sky' | 'smoke' | 'clear' | 'fins' | 'grid' | 'ribbon' | 'brick' | 'render' | 'timber' | 'panel' | 'stone' | 'glassy' | 'older' | 'shop' | 'lobby' | 'base' | 'plant' | 'hotel' | 'school';
/** A stack of storeys with one plan. Angles as elsewhere in the game: yaw turns left. */
export interface Vol {
  x: number; z: number; yaw: number; w: number; d: number; /** Height of its floor above the ground */ y: number; n: number; fh: number; style: StyleId; col: number; /** Rounded corners */ r?: number; /** Whole turn from bottom to top */ twist?: number; /** Size at the top against the bottom */ tw?: number; td?: number;
  /** Extra height of the +x side over the -x side, for a sloping top */ slant?: number;
  /** A gable roof runs along the longer side */
  roof?: 'flat' | 'green' | 'deck' | 'heli' | 'gable' | 'none'; /** Height of a gable roof and the colour of its tiles */ rise?: number; tile?: number; /** Balconies: which sides (front +z, back -z, right +x, left -x), and one in how many bays */ bal?: { sides: string; every: number; run: number; col?: number };
  /** Another front on the ground floor */ foot?: { style: StyleId; col: number }; /** Ways in: which straight side (front, right, back, left), how many, and whether they are the wide doors of a public building */ doors?: { side: number; n: number; wide: boolean; col: number };
  /** Storeys left open to the air from side to side, by first and last storey */ open?: [number, number][]; /** Glass or fin wall standing up past the roof */ crown?: number;
}
export type Use = 'flats' | 'house' | 'office' | 'hotel' | 'shop' | 'site' | 'parking' | 'arcade' | 'hall' | 'shed';
export interface CityBuilding { id: number; name?: string; use: Use; quarter: Quarter; x: number; z: number; r: number; h: number; vols: Vol[]; /** People live here */ home: boolean; seed: number; spire?: number; /** 0..1 how hard the war has hit it */ war: number }
export type PropId = 'lamp' | 'signal' | 'bench' | 'bin' | 'bollard' | 'planter' | 'stop' | 'hatch' | 'saloon' | 'suv' | 'van' | 'bus' | 'tree' | 'hedge' | 'fence' | 'barrier' | 'wreck' | 'rubble' | 'hedgehog' | 'hydrant' | 'bike' | 'table' | 'swing' | 'burntbus' | 'glass';
export interface Prop { id: PropId; x: number; z: number; yaw: number; s: number; tint: number; y?: number }
/** Somewhere made to be flown through. `h` is the height of its middle above the ground, `dir` the compass heading through it, `w` and `tall` the clear opening. */
export interface CityGap { name: string; x: number; z: number; h: number; dir: number; w: number; tall: number; /** Metres it stays that size, centred on x, z */ long: number; /** Only there once the war has been through */ war?: boolean }
export interface Bridge { x: number; z: number; /** Heading of the road over it */ yaw: number; /** Length of its deck */ L: number; w: number; walk: number }
export interface CityPlan { streets: Street[]; buildings: CityBuilding[]; props: Prop[]; gaps: CityGap[]; parks: P2[][]; war: (x: number, z: number) => number; /** Low-detail blocks past the edge of the map */ beyond: CityBuilding[] }

// ---- unpacking
type Raw = { uses: string[]; quarters: Quarter[]; streets: [string, number, number, 0 | 1 | 2, number[], number[]][]; river: [number[], number[]]; bridges: number[][]; rail: number[]; sidings: number[][]; heads: number[]; parks: number[][]; lawns: number[][]; squares: number[][]; allotments: number[][]; plots: [number, number, string | 0, number[]][]; grid: string };
const RAW = JSON.parse(CITY_DATA) as Raw, pairs = (a: number[]): P2[] => Array.from({ length: a.length / 2 }, (_, i) => [a[i * 2] / 10, a[i * 2 + 1] / 10]);
export const STREETS: Street[] = RAW.streets.map(([id, w, walk, rank, p, m]) => ({ id, w: w / 10, walk: walk / 10, rank, pts: pairs(p), meets: pairs(m) }));
const LINE = pairs(RAW.river[0]), WIDE = RAW.river[1].map((v) => v / 10);
/** A line beside another; positive is to the right of travel */
export const beside = (p: P2[], off: (i: number) => number): P2[] => p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = off(i); return [q[0] - (b[1] - a[1]) / l * k, q[1] + (b[0] - a[0]) / l * k]; });
export const RIVER = { line: LINE, /** Width at each point of the line, and about how wide it is all along */ wide: WIDE, w: 62, banks: [...beside(LINE, (i) => -WIDE[i] / 2), ...beside(LINE, (i) => WIDE[i] / 2).reverse()], /** Bed and water, below the streets */ bed: -6.6, water: -3.7 };
export const BRIDGES: Bridge[] = RAW.bridges.map(([x, z, yaw, L, w, walk]) => ({ x: x / 10, z: z / 10, yaw: yaw / 1000, L: L / 10, w: w / 10, walk: walk / 10 }));
/** The railway crosses the south of the city on a viaduct; the old goods tracks beside it lie on the ground */
export const VIADUCT = { line: pairs(RAW.rail), w: 11, /** Underside and rails, above the ground */ under: 7.2, deck: 8.6, pitch: 22 };
export const SIDINGS = RAW.sidings.map(pairs), PARKS = RAW.parks.map(pairs), LAWNS = [...RAW.lawns, ...RAW.allotments].map(pairs), SQUARES = RAW.squares.map(pairs);
const GRID = (() => { const g = new Uint8Array(65536); let o = 0; for (const c of RAW.grid.split(',')) if (c) { const n = parseInt(c.slice(1), 36), v = c[0] === '-' ? 0 : c.charCodeAt(0) - 64; g.fill(v, o, o + n); o += n; } return g; })();
/** Kind of neighbourhood, on an 8 m grid; null in the country, on main roads, water and in parks */
export const quarterAt = (x: number, z: number): Quarter | null => { const i = Math.round((x + 1020) / 8), j = Math.round((z + 1020) / 8), v = i < 0 || j < 0 || i > 255 || j > 255 ? 0 : GRID[j * 256 + i]; return v ? RAW.quarters[v - 1] : null; };
export const within = (p: P2[], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

// ---- asking where the streets are
const C = 24, PAD = 16, key = (x: number, z: number) => (Math.floor(z / C) + 100) * 300 + Math.floor(x / C) + 100, CELLS = new Map<number, [Street, P2, P2][]>();
for (const s of STREETS) for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1], b = s.pts[i], R = s.w / 2 + PAD, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; for (let j = Math.floor((Math.min(a[1], b[1]) - R) / C); j <= (Math.max(a[1], b[1]) + R) / C; j++) for (let k = Math.floor((Math.min(a[0], b[0]) - R) / C); k <= (Math.max(a[0], b[0]) + R) / C; k++) { const mx = (k + 0.5) * C, mz = (j + 0.5) * C; if (Math.abs((mx - a[0]) * (b[1] - a[1]) - (mz - a[1]) * (b[0] - a[0])) / L > R + C * 0.71) continue; const q = (j + 100) * 300 + k + 100; (CELLS.get(q) ?? CELLS.set(q, []).get(q)!).push([s, a, b]); } }
/** Street cover at a point: metres to the nearest kerb, negative on the carriageway, and how wide the pavement there is. Sees about 16 m. */
export function kerb(x: number, z: number): { d: number; walk: number } {
  let d = 1e9, walk = 0; const cell = CELLS.get(key(x, z)); if (cell) for (const [s, a, b] of cell) { const u = b[0] - a[0], v = b[1] - a[1], t = clamp(((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1), 0, 1), q = Math.hypot(x - a[0] - u * t, z - a[1] - v * t) - s.w / 2; if (q < d) d = q; if (q < s.walk && s.walk > walk) walk = s.walk; } return { d, walk };
}
/** The bridge deck over a point, if there is one */
export const bridgeAt = (x: number, z: number): Bridge | null => { for (const b of BRIDGES) { const u = x - b.x, v = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw); if (Math.abs(u * c - v * s) < b.w / 2 + b.walk && Math.abs(u * s + v * c) < b.L / 2) return b; } return null; };

/** Main roads for missions: indexes into MAPS.kesten.roads. The first is the road from Kesten Works right through to the north edge; the rest are the streets in the order of STREETS. */
export const ROUTE = { main: 0, street: (id: string) => STREETS.findIndex((s) => s.id === id) } as const;
const ROADS: RoadDef[] = STREETS.map((s) => ({ pts: s.pts, width: s.w, paved: true, laid: true }));

// ---- buildings: what each plot in the plan looks like
const PAL = { render: [0xdedad0, 0xd3c6ae, 0xbd9a7e, 0xcdb98e, 0xaeb8ac, 0xbcc4c6, 0x96655a, 0xe0ddd5, 0x98a5ab], brick: [0x7d5a4e, 0x96786a, 0x6a4c44, 0xb09c86, 0x5b4e49, 0x8a6454], timber: [0x93775c, 0x7a6450, 0xa89076], panel: [0x66727a, 0x9a8a78, 0xc0c2bd, 0x3a4348, 0x848b7a, 0x8a6157], stone: [0xd9cdb8, 0xe6dfd1, 0xc4b49c], grid: [0xf0eee9, 0xe4ddd0, 0x3a3f44], older: [0xe8d3a8, 0xd9a98c, 0xb9cbb4, 0xe6e0d2], ribbon: [0xe6dfd1, 0xf0eee9], fins: [0xe9e2d4], smoke: [0x3f4a52, 0x6d5a45], clear: [0xe9e6df], glassy: [0xf2f2ef, 0xe2dccf] } as const;
const TILES = [0x7d4433, 0x86503c, 0x6f3a2d, 0x64403a, 0x8f5d48, 0x4d4a49, 0x5a5652, 0x3f4448, 0x74584a], LOOK: Record<Quarter, readonly StyleId[]> = { old: ['stone', 'render', 'older', 'older', 'render', 'brick'], dense: ['render', 'brick', 'stone', 'render', 'older', 'grid', 'panel', 'brick', 'timber'], business: ['fins', 'grid', 'ribbon', 'smoke', 'clear', 'stone', 'brick'], slabs: ['render', 'panel', 'render', 'grid'], houses: ['render', 'render', 'brick', 'timber'], village: ['render', 'older', 'brick'], sheds: ['panel'] };
/** Offsets from the middle of the shaft, u along its front, v towards the street */
type Bit = [u: number, v: number, w: number, d: number, y: number, n: number, fh: number, style: StyleId, col: number, o?: Partial<Vol>];
const SHAFT: Record<string, (w: number, d: number, n: number) => Bit[]> = {
  'Kesten Tower': (w, d) => [[0, 0, w, d, 0, 1, 8, 'lobby', 0x2b3034, { roof: 'none' }], [0, 0, w, d, 8, 16, 4.1, 'sky', 0xe6ebee, { roof: 'none' }], [0, 0, w * 0.86, d * 0.86, 73.6, 13, 4.1, 'sky', 0xe6ebee, { roof: 'deck' }], [0, 0, w * 0.71, d * 0.71, 126.9, 10, 4.1, 'sky', 0xe6ebee, { roof: 'deck' }], [0, 0, w * 0.55, d * 0.55, 167.9, 5, 4.1, 'sky', 0xe6ebee, { crown: 9, roof: 'flat' }]],
  'Slant tower': (w, d) => [[0, 0, w, d, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 7, 32, 4, 'smoke', 0x6d5a45, { slant: 26, roof: 'none' }]],
  'Round tower': (w, d) => [[0, 0, w, d, 0, 1, 7, 'lobby', 0x30363a, { r: w / 2, roof: 'none' }], [0, 0, w, d, 7, 31, 4, 'clear', 0xeceae4, { r: w / 2, crown: 8, roof: 'heli' }]],
  'Twist tower': (w, d) => [[0, 0, w, d, 0, 1, 6.5, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w * 0.8, d * 0.8, 6.5, 40, 3.6, 'glassy', 0xf2f2ef, { r: 4, twist: Math.PI / 2, roof: 'deck', crown: 3 }]],
  'Garden tower': (w, d) => [[0, 0, w, d, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 7, 34, 4, 'clear', 0xe3e9ea, { open: [[13, 14], [24, 25]], crown: 5, roof: 'heli' }]],
  'Stepped tower': (w, d) => [[0, 0, w, d, 0, 1, 6.5, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 6.5, 6, 4, 'fins', 0xe9e2d4, { roof: 'green' }], [-w * 0.08, 0, w * 0.8, d, 30.5, 12, 4, 'fins', 0xe9e2d4, { roof: 'deck' }], [-w * 0.14, 0, w * 0.6, d, 78.5, 10, 4, 'fins', 0xe9e2d4, { crown: 6, roof: 'flat' }]],
  'Building site': (w, d) => [[0, 0, w, d, 0, 1, 6, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 6, 20, 4, 'sky', 0xdfe6ea, { roof: 'flat' }]],
  Hotel: (w, d, n) => [[0, 0, w, d, 0, 2, 5, 'lobby', 0x3a332c, { roof: 'none' }], [0, 0, w, d, 10, n - 2, 3.4, 'hotel', 0xd9cdb8, { crown: 5, roof: 'flat' }]],
  'Bank tower': (w, d, n) => [[0, 0, w, d, 0, 1, 6, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 6, n, 4, 'smoke', 0x3f4a52, { r: 7, crown: 4, roof: 'heli' }]],
  'River tower': (w, d, n) => [[0, 0, w, d, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 7, n, 4, 'sky', 0xdfe6ea, { r: 10, tw: 0.78, crown: 6, roof: 'flat' }]],
  'Avenue flats': (w, d, n) => [[0, 0, w, d, 0, 1, 5, 'shop', 0x2c3135, { roof: 'none' }], [0, 0, w, d, 5, n, 3.2, 'glassy', 0xf2f2ef, { r: 5, roof: 'deck' }]],
  'East flats': (w, d, n) => [[0, 0, w, d, 0, 1, 5, 'shop', 0x2c3135, { roof: 'none' }], [0, 0, w, d, 5, n, 3.2, 'render', 0xf4f2ee, { roof: 'deck' }]],
};
SHAFT['Gate towers, west'] = SHAFT['Gate towers, east'] = (w, d, n) => [[0, 0, w, d, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }], [0, 0, w, d, 7, n, 3.9, 'grid', 0xf0eee9, { crown: 4, roof: n > 32 ? 'heli' : 'green' }]];
const HALL: Record<string, [StyleId, number, number, 'flat' | 'green' | 'gable']> = { School: ['school', 0xcfc3a8, 3.7, 'green'], College: ['school', 0xd9cdb8, 3.8, 'flat'], Supermarket: ['shop', 0x3b4a3f, 6.4, 'flat'], 'Sports hall': ['panel', 0x9c9486, 4.4, 'green'], Clinic: ['ribbon', 0xf0eee9, 3.7, 'flat'], Hospital: ['ribbon', 0xf0eee9, 3.8, 'flat'], Station: ['clear', 0xe9e6df, 5, 'green'], 'Car park': ['ribbon', 0xe9e8e3, 3.2, 'flat'], 'Market hall': ['brick', 0x8a6454, 4.4, 'gable'], 'Old hall': ['stone', 0xd9cdb8, 3.6, 'gable'], Theatre: ['stone', 0xe6dfd1, 4, 'flat'], 'City hall': ['stone', 0xe6dfd1, 4, 'gable'], 'Village hall': ['older', 0xe8d3a8, 3.2, 'gable'], 'Department store': ['fins', 0xe9e2d4, 4.4, 'deck' as 'flat'], 'Shopping hall': ['clear', 0xe9e6df, 5.4, 'green'] };
function dress([use, quarter, name, flat]: Raw['plots'][number], id: number): Omit<CityBuilding, 'war'> {
  const r = rng(id * 7919 + 13), pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)], q = RAW.quarters[quarter], u = RAW.uses[use], parts = Array.from({ length: flat.length / 6 }, (_, i) => { const [x, z, yaw, w, d, n] = flat.slice(i * 6, i * 6 + 6); return { x: x / 10, z: z / 10, yaw: yaw / 1000, w: w / 10, d: d / 10, n }; }), vols: Vol[] = [], tile = pick(TILES);
  const rise = (w: number, d: number) => clamp(Math.min(w, d) * 0.4, 0.7, 5.2);
  if (u === 'tower') { const p = parts[0], c = Math.cos(p.yaw), s = Math.sin(p.yaw); for (const [a, b, w, d, y, n, fh, style, col, o] of (SHAFT[name as string] ?? SHAFT['Bank tower'])(p.w, p.d, p.n)) vols.push({ x: p.x + a * c + b * s, z: p.z - a * s + b * c, yaw: p.yaw, w, d, y, n, fh, style, col, ...o }); for (const p2 of parts.slice(1)) vols.push({ ...p2, y: 0, n: 1, fh: 5, style: 'lobby', col: 0x30363a, roof: 'none' }, { ...p2, y: 5, n: p2.n - 1, fh: 3.9, style: 'grid', col: 0xe4ddd0, roof: 'green' }); }
  else if (u === 'hall') { const [style, col, fh, roof] = HALL[name as string] ?? HALL.School; for (const p of parts) vols.push({ ...p, y: 0, fh, style, col, roof, rise: rise(p.w, p.d), tile }); }
  else {
    const style = pick(LOOK[q]), col = pick((PAL as Record<string, readonly number[]>)[style] ?? PAL.render), town = q === 'old' || q === 'dense' || q === 'business', gable = q === 'old' ? r() < 0.93 : q === 'dense' ? r() < 0.6 : q === 'houses' || q === 'village' ? r() < 0.86 : false, top = r() < 0.4 ? 'green' as const : r() < 0.3 ? 'deck' as const : 'flat' as const, shop = town && r() < (q === 'old' ? 0.5 : 0.4);
    parts.forEach((p, i) => { const roof = gable ? 'gable' as const : top, o = { roof, rise: rise(p.w, p.d), tile }, tiny = p.w * p.d < 42; if (u === 'shed' && !tiny) vols.push({ ...p, y: 0, n: 1, fh: 5.5 + (id % 4) * 0.7, style: 'plant', col: pick([0xc9ccc8, 0x4c6470, 0xb8bdbe, 0x8a9a86]), roof: 'flat' }); else if (tiny) vols.push({ ...p, y: 0, n: 1, fh: 2.4, style: 'plant', col: pick([0x8f623d, 0xb07a4a, 0x7b8f6a, 0xc9ccc8]), roof: 'gable', rise: 0.8, tile });
      else if (u === 'house') vols.push({ ...p, y: 0, n: Math.max(1, p.n - (i ? 1 : 0) - (p.n > 2 ? 1 : 0)), fh: 2.9, style, col, ...o }); else if (u === 'slab') vols.push({ ...p, y: 0, fh: 2.9, style, col: i && p.n < 10 && r() < 0.4 ? pick(PAL.render) : col, roof: 'flat' }); else if (u === 'yard' || i || p.n < 3) vols.push({ ...p, y: 0, fh: 3.1, style, col, ...o }); else { const fh = shop ? 4.2 : 3.4; vols.push({ ...p, w: p.w - 0.1, y: 0, n: 1, fh, style: shop ? 'shop' : 'base', col: shop ? 0x2c3135 : col, roof: 'none' }, { ...p, y: fh, n: p.n - 1, fh: u === 'office' ? 3.8 : 3.1, style, col, ...o }); } });
  }
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, h = 0; for (const v of vols) { const R = Math.hypot(v.w, v.d) / 2; x0 = Math.min(x0, v.x - R); x1 = Math.max(x1, v.x + R); z0 = Math.min(z0, v.z - R); z1 = Math.max(z1, v.z + R); h = Math.max(h, v.y + v.n * v.fh + (v.crown ?? 0) + (v.slant ?? 0) + (v.roof === 'gable' ? v.rise! : 0)); }
  const kind: Use = u === 'house' ? 'house' : u === 'hall' ? 'hall' : u === 'shed' ? 'shed' : u === 'office' || (u === 'tower' && !/flats/.test(String(name))) ? 'office' : 'flats'; return { id, name: name || undefined, use: kind, quarter: q, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, h, vols, home: kind === 'house' || kind === 'flats' && u !== 'yard', seed: Math.floor(r() * 1e6), spire: name === 'Kesten Tower' ? 34 : undefined };
}
/** Plots with a house modelled in full on them (city-house.ts): plot, house, and how far forward of the plot's middle it stands. Their volumes are only for collisions. */
const MADE: [number, HouseId, number][] = [[1242, 'family', 0.5], [925, 'terrace', 0]];
export const HOUSES: (HouseSpot & { id: number })[] = [], CARS: Loose[] = [], TREES: Prop[] = [];
const BUILT = RAW.plots.map(dress), at = (s: HouseSpot, u: number, v: number) => ({ x: s.x + u * Math.cos(s.yaw) + v * Math.sin(s.yaw), z: s.z - u * Math.sin(s.yaw) + v * Math.cos(s.yaw) });
for (const [id, house, on] of MADE) {
  const b = BUILT[id], v = b.vols[0], s = { id, house, x: v.x + Math.sin(v.yaw) * on, y: 0.13, z: v.z + Math.cos(v.yaw) * on, yaw: v.yaw }, vol = (u: number, w: number, d: number, fh: number, rise: number): Vol => ({ ...at(s, u, 0), yaw: v.yaw, y: 0, w, d, n: 1, fh, style: 'render', col: 0xe4dac4, roof: rise ? 'gable' : 'flat', rise }); HOUSES.push(s);
  if (house === 'family') { b.vols = [vol(0, 10.6, 8.6, 4.25, 4.6), vol(6.95, 3.3, 6, 2.95, 0), { ...vol(0, 1.7, 4.3, 1.1, 0), ...at(s, 7.1, 6.7) }]; b.h = 9; CARS.push({ id: 'estate', ...at(s, 7.1, 6.7), y: 0.16, yaw: v.yaw + 0.03, a: 0x2b333b }); for (const [u, z, k, t] of [[-4.6, -11, 0.75, 0.2], [4.5, -13, 0.9, 0.6], [9.5, -9.5, 0.6, 0.9], [3.1, 8.7, 0.4, 0.6]]) TREES.push({ id: 'tree', ...at(s, u, z), yaw: 0, s: k, tint: t }); }
  else { b.vols = [vol(0, 10, 11, 13.6, 5.3)]; b.h = 19; }
}
/** Paved strips that come with a modelled house */
export const HARD = HOUSES.filter((h) => h.house === 'family').flatMap((h) => [[-1.6, 7.3, 1.5, 6.4], [7.05, 6.8, 2.9, 7.6]].map(([u, v, w, d]) => ({ ...at(h, u, v), yaw: h.yaw, w, d })));
/** Turning circles, where a street ends without meeting another: as wide as the houses leave room for, drawn back along the street if need be */
export const HEADS: { x: number; z: number; r: number }[] = [];
for (const s of STREETS) if (/^\d/.test(s.id)) for (const last of [false, true]) {
  const p = last ? [...s.pts].reverse() : s.pts, [ex, ez] = p[0]; if (Math.max(Math.abs(ex), Math.abs(ez)) > 1005) continue; const gap = (o: Street, x: number, z: number) => { let m = 1e9; for (let i = 1; i < o.pts.length; i++) { const a = o.pts[i - 1], b = o.pts[i], u = b[0] - a[0], v = b[1] - a[1], t = clamp(((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1), 0, 1); m = Math.min(m, Math.hypot(a[0] + u * t - x, a[1] + v * t - z)); } return m - o.w / 2; };
  if (STREETS.some((o) => o !== s && gap(o, ex, ez) < 1.5)) continue; const near = BUILT.filter((b) => Math.hypot(b.x - ex, b.z - ez) < b.r + 40), room = (x: number, z: number) => Math.min(...near.flatMap((b) => b.vols.filter((v) => v.y < 3).map((v) => { const c = Math.cos(v.yaw), q = Math.sin(v.yaw), a = x - v.x, d = z - v.z; return Math.hypot(Math.max(0, Math.abs(a * c - d * q) - v.w / 2), Math.max(0, Math.abs(a * q + d * c) - v.d / 2)); })), ...STREETS.filter((o) => o !== s).map((o) => gap(o, x, z) - o.walk), within(RIVER.banks, x, z) ? 0 : 99);
  let best = { x: ex, z: ez, r: 0 }, i = 1, back = 0; const L = Math.hypot(p[1][0] - ex, p[1][1] - ez) || 1; void i; for (; back < Math.min(16, L); back += 2) { const x = ex + (p[1][0] - ex) / L * back, z = ez + (p[1][1] - ez) / L * back, r = Math.min(8.5, room(x, z) - 2.4); if (r > best.r + 0.6) best = { x, z, r }; } if (best.r < s.w / 2 + 1) continue; HEADS.push(best);
  for (let j = Math.floor((best.z - 25) / C); j <= (best.z + 25) / C; j++) for (let k = Math.floor((best.x - 25) / C); k <= (best.x + 25) / C; k++) { const q = (j + 100) * 300 + k + 100; (CELLS.get(q) ?? CELLS.set(q, []).get(q)!).push([{ ...s, w: best.r * 2 }, [best.x, best.z], [best.x + 0.01, best.z]]); }
}
/** Streets built from shared parts (city-street.ts) */
export const KITTED = dressStreet(BUILT, kerb, new Set(MADE.map((m) => m[0])), STREETS, quarterAt, (x, z) => bridgeAt(x, z) || [RIVER.banks, ...SQUARES].some((q) => within(q, x, z))); KITTED.loose.push(...CARS);
// The larger buildings: quiet colours, a ground floor of its own, balconies on flats, and ways in on the side nearest a street
const calm = (c: number, k: number) => { const p = [c >> 16 & 255, c >> 8 & 255, c & 255], m = p[0] * 0.35 + p[1] * 0.5 + p[2] * 0.15; return p.reduce((o, v) => o << 8 | Math.round(m + (v - m) * k), 0); }, STAND = [0x6c6e6c, 0x7d766b, 0x565b5e, 0x8a857b], CLAD = [0xd3cec3, 0xbfbcb4, 0xb5ad9e, 0xa5a7a4, 0xc9bfae, 0x8f8b82], RAIL = [undefined, 0x4b5357, 0x9da3a2, 0x7a756c, 0x68777a];
for (const b of BUILT) {
  if (KITTED.ids.has(b.id) || MADE.some((m) => m[0] === b.id) || b.use === 'shed' || !b.vols.length) continue; const r = rng(b.seed + 77), stand = STAND[Math.floor(r() * 4)], rail = RAIL[Math.floor(r() * 5)], every = 2 + Math.floor(r() * 3), tower = b.vols.some((v) => v.style === 'lobby'), clad = r() < 0.8 ? CLAD[Math.floor(r() * 6)] : 0;
  for (const v of b.vols) {
    if (clad && !tower && b.use !== 'hall' && v.style !== 'base' && (v.col >> 16) > 0xde) v.col = clad; if (v.style === 'brick' || v.style === 'timber') v.col = calm(v.col, 0.4); else if (v.style === 'panel' || v.style === 'render' || v.style === 'older') v.col = calm(v.col, 0.8); if (v.w * v.d < 60 || v.style === 'plant') continue;
    if (b.use === 'flats' && v.n > 3 && !v.twist && v.style !== 'glassy') v.bal = { sides: v.w >= v.d ? 'fb' : 'rl', every, run: 1, col: rail };
    if (v.y > 0 || v.style === 'lobby' || v.style === 'shop' || v.r) continue; if (v.n > 3 && v.style !== 'base' && b.use !== 'hall') v.foot = { style: 'base', col: stand }; if (tower) continue;
    let side = 0, best = 1e9; [[0, v.d / 2 + 4], [v.w / 2 + 4, 0], [0, -v.d / 2 - 4], [-v.w / 2 - 4, 0]].forEach(([x, z], i) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), px = v.x + c * x + s * z, pz = v.z - s * x + c * z; if (b.vols.some((o) => o !== v && o.y < 3 && Math.abs((px - o.x) * Math.cos(o.yaw) - (pz - o.z) * Math.sin(o.yaw)) < o.w / 2 && Math.abs((px - o.x) * Math.sin(o.yaw) + (pz - o.z) * Math.cos(o.yaw)) < o.d / 2)) return; const d = Math.min(40, kerb(px, pz).d) + ((i % 2 ? v.d : v.w) < 9 ? 12 : 0); if (d < best) { best = d; side = i; } });
    const L = side % 2 ? v.d : v.w, wide = b.use === 'hall' || b.use === 'office'; if (best < 1e9 && L > 6) v.doors = { side, n: wide ? (L > 60 ? 2 : 1) : Math.max(1, Math.round(L / 20)), wide, col: stand };
  }
}
/** What lies between the buildings (city-yard.ts). Cars and trees that stood there before make way. */
export const YARD = layYards({ plots: BUILT, made: new Set([...KITTED.ids, ...MADE.map((m) => m[0])]), fronts: KITTED.fronts, streets: STREETS, heads: HEADS, quarter: quarterAt, lawns: RAW.lawns.map(pairs), parks: PARKS, squares: SQUARES, keep: [...SQUARES, ...RAW.allotments.map(pairs), RIVER.banks], tracks: [...SIDINGS, VIADUCT.line], clear: CLEAR });
{ const stays = (o: { x: number; z: number }) => !YARD.laid(o.x, o.z), own = new Set(CARS); KITTED.trees = KITTED.trees.filter(stays); KITTED.loose = KITTED.loose.filter((l) => own.has(l) || l.id !== 'hatch' && l.id !== 'estate' || stays(l)); KITTED.solids = KITTED.solids.filter((q) => q.what !== 'car' || stays(q)); KITTED.loose.push(...YARD.loose); KITTED.solids.push(...YARD.solids); KITTED.marks = YARD.marks; TREES.push(...KITTED.trees, ...YARD.trees); }
const NEARBY = new Map<number, number[]>(); for (const b of BUILT) { const k = key(b.x, b.z); (NEARBY.get(k) ?? NEARBY.set(k, []).get(k)!).push(b.id); }

/** Boxes on the ground a building stands on */
export function footprints(b: Pick<CityBuilding, 'vols'>): { x: number; z: number; yaw: number; w: number; d: number }[] { return b.vols.filter((v) => v.y < 3).map((v) => ({ x: v.x, z: v.z, yaw: v.yaw, w: v.w, d: v.d })); }
/** Clear of every building, by `room` metres: somewhere a shell hole may be */
export function openGround(_m: MapDef, x: number, z: number, room = 7): boolean { for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) for (const k of NEARBY.get(key(x + i * C, z + j * C)) ?? []) if (footprints(BUILT[k]).some((f) => { const u = x - f.x, v = z - f.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw); return Math.abs(u * c - v * s) < f.w / 2 + room && Math.abs(u * s + v * c) < f.d / 2 + room; })) return false; return true; }
/** The car park: size on the ground, storey height and storeys */
export const PARK = { w: 70, d: 40, fh: 3.4, n: 5 };
export const warAt = (zones: WarZone[], x: number, z: number) => { let k = 0; for (const q of zones) k = Math.max(k, q.k * (1 - smooth(q.r * 0.66, q.r, Math.hypot(q.x - x, q.z - z)))); return k && clamp(k * (0.75 + 0.5 * vnoise(x / 45, z / 45, 33)), 0, 1); };
/** Shelled hard by the works, scattered hits through the middle, next to nothing in the centre */
export const WAR_NOW: WarZone[] = [{ x: 60, z: 760, r: 380, k: 0.9 }, { x: -260, z: 560, r: 260, k: 0.5 }, { x: 330, z: 540, r: 260, k: 0.45 }, { x: 60, z: 300, r: 240, k: 0.25 }];

const plans = new Map<CitySpec, CityPlan>();
export function cityPlan(m: MapDef): CityPlan | null {
  if (!m.city) return null; const had = plans.get(m.city); if (had) return had; const zones = m.city.war, war = (x: number, z: number) => warAt(zones, x, z);
  const plan: CityPlan = { streets: STREETS, buildings: BUILT.map((b): CityBuilding => ({ ...b, war: war(b.x, b.z) })), props: [...TREES], gaps: [], parks: [...PARKS, ...LAWNS], war, beyond: [] }; plans.set(m.city, plan); return plan;
}

/** Kesten with the war where you want it. Every mission that needs its own damage gets its own map entry. */
export function kesten(id: string, name: string, blurb: string, war: WarZone[], o: Partial<MapDef> = {}): MapDef {
  return { id, name, blurb, seed: 83, hills: 5, rim: 120, forest: 0.4, pine: 0.2, dryness: 0.35, pad: { x: -48, z: 925, yaw: 0 }, roads: ROADS, trenches: [], buildings: [], flats: [{ x: -48, z: 930, r: 16, gravel: true }], craters: war.filter((z) => z.k > 0.6).map((z) => ({ x: z.x, z: z.z, r: z.r * 0.8, n: 46 })), poles: [], city: { war }, ...(war.length ? {} : { peace: true }), ...o };
}
export const CITY_MAPS: Record<string, MapDef> = {
  kesten: kesten('kesten', 'Kesten', 'A river city of towers and tree-lined streets, with its battered southern edge.', WAR_NOW),
  downtown: kesten('downtown', 'Kesten', 'Towers, rooftops and riverside streets.', []),
};
/** Every place to fly through that is there in peacetime */
export const CITY_GAPS: CityGap[] = [];
