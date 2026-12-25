import type { BuildingDef, MapDef, P2, RoadDef } from './maps';
import { clamp, rng, smooth, vnoise } from './noise';

// Kesten, the city: where every street, block, tower, tree and parked car goes. Pure data, no meshes.
// South to north: fields and the works road, the railway viaduct, a neighbourhood of houses, blocks of flats, the river, the centre, and more flats beyond it.

/** How badly an area has been fought over: k 0 untouched .. 1 shelled for weeks, fading out over the last third of r. */
export interface WarZone { x: number; z: number; r: number; k: number }
export interface CitySpec { war: WarZone[] }

/** A street in the grid. Runs along x or z; `w` is kerb to kerb and `walk` the pavement on each side. */
export interface Street { id: string; ns: boolean; /** Its x if it runs north to south, otherwise its z */ at: number; from: number; to: number; w: number; walk: number; rank: 0 | 1 | 2 /* lane, street, avenue */; bridge?: boolean }
export type StyleId = 'sky' | 'smoke' | 'clear' | 'fins' | 'grid' | 'ribbon' | 'brick' | 'render' | 'timber' | 'panel' | 'stone' | 'glassy' | 'older' | 'shop' | 'lobby' | 'base' | 'plant' | 'hotel' | 'school';
/** A stack of storeys with one plan. Angles as elsewhere in the game: yaw turns left. */
export interface Vol {
  x: number; z: number; yaw: number; w: number; d: number; /** Height of its floor above the ground */ y: number; n: number; fh: number; style: StyleId; col: number; /** Rounded corners */ r?: number; /** Whole turn from bottom to top */ twist?: number; /** Size at the top against the bottom */ tw?: number; td?: number;
  /** Extra height of the +x side over the -x side, for a sloping top */ slant?: number;
  roof?: 'flat' | 'green' | 'deck' | 'heli' | 'none'; /** Balconies: which sides (front +z, back -z, right +x, left -x), and one in how many bays */ bal?: { sides: string; every: number; run: number; col?: number };
  /** Storeys left open to the air from side to side, by first and last storey */ open?: [number, number][]; /** Glass or fin wall standing up past the roof */ crown?: number;
}
export type Use = 'flats' | 'office' | 'hotel' | 'shop' | 'site' | 'parking' | 'arcade' | 'station' | 'school' | 'hall';
export interface CityBuilding { id: number; name?: string; use: Use; x: number; z: number; r: number; h: number; vols: Vol[]; /** People live here */ home: boolean; seed: number; spire?: number; crane?: boolean; /** 0..1 how hard the war has hit it */ war: number }
export type PropId = 'lamp' | 'signal' | 'bench' | 'bin' | 'bollard' | 'planter' | 'stop' | 'hatch' | 'saloon' | 'suv' | 'van' | 'bus' | 'tree' | 'hedge' | 'fence' | 'barrier' | 'wreck' | 'rubble' | 'hedgehog' | 'hydrant' | 'bike' | 'table' | 'swing' | 'burntbus' | 'glass';
export interface Prop { id: PropId; x: number; z: number; yaw: number; s: number; tint: number; y?: number }
/** Somewhere made to be flown through. `h` is the height of its middle above the ground, `dir` the compass heading through it, `w` and `tall` the clear opening. */
export interface CityGap { name: string; x: number; z: number; h: number; dir: number; w: number; tall: number; /** Metres it stays that size, centred on x, z */ long: number; /** Only there once the war has been through */ war?: boolean }
export interface Cover { x0: number; z0: number; x1: number; z1: number; /** Paving stones, asphalt or mown grass; everything else in a block is garden */ k: 'plaza' | 'lot' | 'lawn' | 'court' }
export interface CityPlan { streets: Street[]; buildings: CityBuilding[]; props: Prop[]; gaps: CityGap[]; covers: Cover[]; war: (x: number, z: number) => number; /** Low-detail blocks past the edge of the map */ beyond: CityBuilding[] }

export const RIVER = { z0: 28, z1: 84, /** Bed and water, below the streets */ bed: -5.2, water: -4.4 };
export const VIADUCT = { z: 650, w: 11, /** Underside and rails, above the ground */ under: 7.2, deck: 8.6, pitch: 22 };
const EDGE = 1100, NS = [-820, -640, -480, -330, -165, 0, 165, 330, 480, 640, 820], NORTH = [0, -105, -215, -330, -440, -550, -670, -800, -940], SOUTH = [112, 205, 300];
const BRIDGES = new Set([-330, 0, 330]);
/** The street grid, the same in war and peace. */
export const STREETS: Street[] = (() => {
  const o: Street[] = [];
  for (const x of NS) { const main = x === 0, big = Math.abs(x) === 330, s = { ns: true, at: x, w: main ? 20 : big ? 13 : 10, walk: main ? 7 : big ? 5 : 4, rank: (main ? 2 : 1) as 1 | 2 }; if (BRIDGES.has(x)) o.push({ id: `n${x}`, from: -EDGE, to: 600, bridge: true, ...s }); else o.push({ id: `n${x}`, from: -EDGE, to: 0, ...s }, { id: `s${x}`, from: 112, to: 600, ...s }); }
  for (const z of [...NORTH, ...SOUTH, 600]) { const big = z === -215 || z === 205; o.push({ id: `e${z}`, ns: false, at: z, from: -EDGE, to: EDGE, w: big ? 15 : 10, walk: big ? 6 : 4, rank: 1 }); }
  for (const z of [369, 433, 497, 561]) o.push({ id: `e${z}`, ns: false, at: z, from: -330, to: 330, w: 6.4, walk: 2, rank: 0 });
  for (const z of [400, 500]) for (const s of [-1, 1]) o.push({ id: `e${z}${s < 0 ? 'w' : 'e'}`, ns: false, at: z, from: s < 0 ? -EDGE : 330, to: s < 0 ? -330 : EDGE, w: 9, walk: 3.5, rank: 1 });
  return o;
})();
const street = (id: string) => STREETS.find((s) => s.id === id)!;
/** Street cover at a point: metres to the nearest kerb, negative on the carriageway, and how wide the pavement there is. Corners are rounded. */
export function kerb(x: number, z: number): { d: number; walk: number } {
  let d = 1e9, walk = 0; const near: { s: Street; e: number }[] = [];
  for (const s of STREETS) { const v = s.ns ? x - s.at : z - s.at, u = s.ns ? z : x, e = Math.max(Math.abs(v) - s.w / 2, s.from - s.w / 2 - u, u - s.to - s.w / 2); if (e < 12) near.push({ s, e }); if (e < d) d = e; if (e < s.walk && s.walk > walk) walk = s.walk; }
  for (const a of near) for (const b of near) if (a.s.ns && !b.s.ns && a.e > 0 && b.e > 0) { const R = Math.min(a.s.walk, b.s.walk) + 1; if (a.e < R && b.e < R) d = Math.min(d, R - Math.hypot(R - a.e, R - b.e)); }
  return { d, walk };
}
export const onBridge = (x: number, z: number) => z > RIVER.z0 - 1 && z < RIVER.z1 + 1 && STREETS.some((s) => s.bridge && Math.abs(x - s.at) < s.w / 2 + s.walk);

/** Main roads for missions. The first few entries of MAPS.kesten.roads, in this order; a unit's `route.road` is the index. */
export const ROUTE = { /** Works road, avenue, right through to the north edge */ main: 0, /** In from the works, west along the ring street, over the west bridge to the square */ west: 1, /** The same on the east side */ east: 2, /** Along the south quay from west to east */ quay: 3, /** Round the four streets of the inner centre */ centre: 4, /** A loop through the neighbourhood */ homes: 5, /** Streets themselves start here, in the order of STREETS */ streets: 8 } as const;
const WORKS: P2[] = [[400, 1100], [345, 965], [205, 850], [60, 775], [6, 710], [0, 640], [0, 600]];
/** Join points with straights and round the corners, tight enough to stay on the carriageway and wide enough for a truck. */
function rounded(p: P2[], r = 11): P2[] {
  const o: P2[] = [p[0]]; for (let i = 1; i < p.length - 1; i++) { const a = p[i - 1], b = p[i], c = p[i + 1], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), ua = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], uc = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc]; if (Math.abs(ua[0] * uc[1] - ua[1] * uc[0]) < 0.2) { o.push(b); continue; }
    for (let k = 0; k <= 4; k++) { const t = k / 4 * Math.PI / 2, m = r * (1 - Math.sin(t)), n = r * (1 - Math.cos(t)); o.push([b[0] + ua[0] * m + uc[0] * n, b[1] + ua[1] * m + uc[1] * n]); } }
  o.push(p[p.length - 1]); return o;
}
const DIRT: RoadDef[] = [{ pts: [[4, 742], [-150, 738], [-330, 762], [-560, 738]], width: 5, paved: true }, { pts: [[52, 768], [210, 742], [420, 756], [600, 738]], width: 5, paved: true }];
const ROADS: RoadDef[] = [
  { pts: [...WORKS, [0, 300], [0, 0], [0, -500], [0, -1100]], width: 8, paved: true, laid: true },
  { pts: [...WORKS.slice(0, -1), ...rounded([[0, 625], [0, 600], [-330, 600], [-330, -215], [-20, -215]])], width: 8, paved: true, laid: true },
  { pts: [...WORKS.slice(0, -1), ...rounded([[0, 625], [0, 600], [330, 600], [330, -215], [20, -215]])], width: 8, paved: true, laid: true },
  { pts: [[-1000, 112], [0, 112], [1000, 112]], width: 8, paved: true, laid: true },
  { pts: rounded([[0, -160], [0, -330], [-330, -330], [-330, -105], [330, -105], [330, -440], [0, -440], [0, -345]]), width: 8, paved: true, laid: true },
  { pts: rounded([[0, 330], [0, 369], [165, 369], [165, 497], [-165, 497], [-165, 433], [0, 433], [0, 590]]), width: 6, paved: true, laid: true },
  ...DIRT,
  ...STREETS.map((s): RoadDef => ({ pts: s.ns ? [[s.at, s.to], [s.at, s.from]] : [[s.from, s.at], [s.to, s.at]], width: s.w, paved: true, laid: true })),
  { pts: WORKS, width: 8, paved: true },
];

// ---- buildings
const PAL = { render: [0xf1ede4, 0xe9d9bd, 0xd98e5f, 0xe6c273, 0xa9bfae, 0xc7d5dc, 0xb9533f, 0xf4f2ee, 0x8fa7b3], brick: [0x9c4f3a, 0xb8795a, 0x7a4336, 0xc9a98a, 0x5b4a45, 0xb4674a], timber: [0xb07a4a, 0x8f623d, 0xc79a68], panel: [0x4c6470, 0xb7793f, 0xc9ccc8, 0x2f3a40, 0x7b8f6a, 0xa8493a], stone: [0xd9cdb8, 0xe6dfd1, 0xc4b49c], grid: [0xf0eee9, 0xe4ddd0, 0x3a3f44], glassy: [0xf2f2ef, 0xe2dccf], older: [0xe8d3a8, 0xd9a98c, 0xb9cbb4, 0xe6e0d2, 0xc7b6cf] } as const;
interface Rect { x0: number; z0: number; x1: number; z1: number }
const N = -1, HOUSE_SPOTS: BuildingDef[] = [];
interface Draft { buildings: Omit<CityBuilding, 'id' | 'war'>[]; covers: Cover[]; props: Prop[]; gaps: CityGap[] }

function layout(): Draft {
  const D: Draft = { buildings: [], covers: [], props: [], gaps: [] }, r = rng(9041), pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const put = (id: PropId, x: number, z: number, yaw = 0, s = 1, tint = r(), y?: number) => { D.props.push({ id, x, z, yaw, s, tint, y }); };
  const add = (use: Use, vols: Vol[], o: Partial<CityBuilding> = {}) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, h = 0; for (const v of vols) { const R = Math.hypot(v.w, v.d) / 2; x0 = Math.min(x0, v.x - R); x1 = Math.max(x1, v.x + R); z0 = Math.min(z0, v.z - R); z1 = Math.max(z1, v.z + R); h = Math.max(h, v.y + v.n * v.fh + (v.crown ?? 0) + (v.slant ?? 0)); }
    const b = { use, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, h, vols, home: use === 'flats', seed: Math.floor(r() * 1e6), ...o }; D.buildings.push(b); return b;
  };
  const cover = (k: Cover['k'], q: Rect) => { D.covers.push({ k, ...q }); };
  /** Flats: a ground floor and storeys of homes over it, sometimes with the top one set back behind a terrace. */
  const flats = (x: number, z: number, w: number, d: number, n: number, o: { shop?: boolean; sides?: string; style?: StyleId; old?: boolean; yaw?: number } = {}) => {
    const style: StyleId = o.style ?? (o.old ? 'older' : pick(['brick', 'render', 'render', 'timber', 'panel', 'grid', 'glassy', 'brick'] as const)), col = pick(PAL[style as 'brick']), fh = o.old ? 2.8 : 3.1, g = o.shop ? 4.4 : 3.3, yaw = o.yaw ?? 0, back = !o.old && n > 4 && r() < 0.55, sides = o.sides ?? 'fb', every = 2 + Math.floor(r() * 2);
    const v: Vol[] = [{ x, z, yaw, w: w - 0.5, d: d - 0.5, y: 0, n: 1, fh: g, style: o.shop ? 'shop' : 'base', col: o.shop ? 0x2c3135 : col, roof: 'none' }, { x, z, yaw, w, d, y: g, n: back ? n - 2 : n - 1, fh, style, col, roof: back ? 'deck' : r() < 0.4 ? 'green' : 'flat', bal: { sides, every: style === 'glassy' ? 1 : every, run: style === 'glassy' ? 1 : 1 + Math.floor(r() * (every - 0.5)), col: style === 'glassy' ? undefined : pick([0xffffff, 0x3b4146, col]) } }];
    if (back) v.push({ x, z, yaw, w: w - 5, d: d - 4.4, y: g + (n - 2) * fh, n: 1, fh: 3.3, style: 'glassy', col: 0x4a5157, roof: 'green' }); return add('flats', v);
  };
  /** A closed block: buildings of different age and colour along all four streets round a shared garden. */
  const perimeter = (q: Rect, lo: number, hi: number, shops = '') => {
    const T = 14, W = q.x1 - q.x0, H = q.z1 - q.z0, n = () => lo + Math.floor(r() * (hi - lo + 1)); cover('court', q); cover('lawn', { x0: q.x0 + T + 5, x1: q.x1 - T - 5, z0: q.z0 + T + 5, z1: q.z1 - T - 5 });
    const row = (len: number, side: 'f' | 'b' | 'l' | 'r', skip: number) => { const parts = Math.max(1, Math.round(len / 34)), L = len / parts; for (let i = 0; i < parts; i++) { if (i === skip) continue; const c = -len / 2 + (i + 0.5) * L, cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2; if (side === 'f' || side === 'b') flats(cx + c, side === 'f' ? q.z1 - T / 2 : q.z0 + T / 2, L, T, n(), { shop: shops.includes(side), sides: 'fb' }); else flats(side === 'r' ? q.x1 - T / 2 : q.x0 + T / 2, cz + c, L, T, n(), { shop: shops.includes(side), sides: 'fb', yaw: Math.PI / 2 }); } };
    row(W, 'f', N); row(W, 'b', r() < 0.5 ? 1 : N); const inner = H - T * 2 - 14; if (inner > 16) { row(inner, 'l', N); row(inner, 'r', N); }
    for (let i = 0; i < 9; i++) { const x = q.x0 + T + 7 + r() * (W - 2 * T - 14), z = q.z0 + T + 7 + r() * (H - 2 * T - 14); put('tree', x, z, r() * 6, 0.55 + r() * 0.3); } put('swing', (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, r() * 3); for (let i = 0; i < 4; i++) put('bench', (q.x0 + q.x1) / 2 + (i - 1.5) * 9, q.z0 + T + 4.2, 0);
  };
  /** Free-standing blocks among grass, with parking between them */
  const bars = (q: Rect, lo: number, hi: number, old = false) => {
    cover('lawn', q); const W = q.x1 - q.x0, H = q.z1 - q.z0, k = H > 95 ? 3 : 2; for (let i = 0; i < k; i++) { const z = q.z0 + H * (i + 0.5) / k + (i ? 0 : -H * 0.06); flats((q.x0 + q.x1) / 2 + (r() - 0.5) * 12, z, Math.min(W - 26, 70 + r() * 26), 13, lo + Math.floor(r() * (hi - lo + 1)), { old: old && r() < 0.8, sides: 'f' }); if (i) { const lz = z - H / k / 2 - 3; cover('lot', { x0: q.x0 + 8, x1: q.x1 - 8, z0: lz - 5.5, z1: lz + 5.5 }); for (let c = 0; c < W / 2.7 - 9; c++) for (const s of [-1, 1]) if (r() < 0.55) put(pick(['hatch', 'saloon', 'suv', 'hatch', 'van'] as const), q.x0 + 12 + c * 2.7, lz + s * 3, s > 0 ? 0 : Math.PI); } }
    for (let i = 0; i < 14; i++) { const x = q.x0 + 4 + r() * (W - 8), z = r() < 0.5 ? q.z0 + 3 : q.z1 - 3; put('tree', x, z, r() * 6, 0.65 + r() * 0.4); }
  };
  const points = (q: Rect, lo: number, hi: number) => { cover('lawn', q); const W = q.x1 - q.x0, H = q.z1 - q.z0; for (const [u, v] of [[0.2, 0.28], [0.52, 0.7], [0.82, 0.3]]) { const x = q.x0 + W * u, z = q.z0 + H * v; cover('court', { x0: x - 15, x1: x + 15, z0: z - 15, z1: z + 15 }); flats(x, z, 21, 21, lo + Math.floor(r() * (hi - lo + 1)), { sides: 'fblr', style: pick(['render', 'glassy', 'timber', 'brick'] as const) }); } for (let i = 0; i < 18; i++) put('tree', q.x0 + 4 + r() * (W - 8), q.z0 + H * (r() < 0.5 ? 0.03 + r() * 0.06 : 0.9 + r() * 0.07), r() * 6, 0.65 + r() * 0.4); };
  const offices = (q: Rect, lo: number, hi: number) => {
    cover('plaza', q); const W = q.x1 - q.x0, H = q.z1 - q.z0, n = () => lo + Math.floor(r() * (hi - lo + 1)), one = (x: number, z: number, w: number, d: number) => { const style = pick(['fins', 'grid', 'ribbon', 'smoke', 'clear', 'panel'] as const), col = style === 'grid' ? pick(PAL.grid) : style === 'panel' ? pick(PAL.panel) : style === 'ribbon' ? pick(PAL.stone) : 0xe9e6df, k = n(); add('office', [{ x, z, yaw: 0, w: w - 2.4, d: d - 2.4, y: 0, n: 1, fh: 5, style: 'lobby', col: 0x30363a, roof: 'none' }, { x, z, yaw: 0, w, d, y: 5, n: k, fh: 3.9, style, col, roof: r() < 0.5 ? 'green' : 'flat' }, { x: x + w * 0.1, z, yaw: 0, w: w * 0.5, d: d * 0.5, y: 5 + k * 3.9, n: 1, fh: 3.6, style: 'plant', col: 0x9aa2a6, roof: 'flat' }]); };
    if (W > 110) { one(q.x0 + W * 0.24, q.z0 + H * 0.5, W * 0.4, Math.min(H - 14, 44)); one(q.x0 + W * 0.76, q.z0 + H * 0.36, W * 0.38, 26); } else one((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, W - 18, Math.min(H - 14, 40)); for (let i = 0; i < 6; i++) { put('tree', q.x0 + W * (0.53 + (i % 2) * 0.04), q.z0 + 8 + i * (H - 16) / 5, 0, 0.6); put('bench', q.x0 + W * 0.5, q.z0 + 12 + i * (H - 20) / 5, 1.57); }
  };
  const school = (q: Rect) => { cover('lawn', q); cover('court', { x0: q.x0 + 6, x1: q.x1 - 6, z0: q.z0 + 6, z1: q.z0 + 48 }); const x = (q.x0 + q.x1) / 2; add('school', [{ x: x - 20, z: q.z0 + 20, yaw: 0, w: 72, d: 15, y: 0, n: 3, fh: 3.7, style: 'school', col: 0xe8c56a, roof: 'green' }, { x: x + 34, z: q.z0 + 27, yaw: 0, w: 26, d: 28, y: 0, n: 1, fh: 9, style: 'panel', col: 0xb7793f, roof: 'flat' }]); for (let i = 0; i < 16; i++) put('tree', q.x0 + 4 + (q.x1 - q.x0 - 8) * i / 15, q.z1 - 4, 0, 0.8); };
  const tower = (x: number, z: number, vols: Vol[], o: Partial<CityBuilding> = {}) => add('office', vols, o);
  const V = (x: number, z: number, w: number, d: number, y: number, n: number, fh: number, style: StyleId, col: number, o: Partial<Vol> = {}): Vol => ({ x, z, yaw: 0, w, d, y, n, fh, style, col, ...o });
  const block = (cx0: number, cx1: number, rz0: number, rz1: number): Rect => { const wx = (a: number) => { const s = STREETS.find((q) => q.ns && q.at === a && (rz0 + rz1) / 2 > q.from && (rz0 + rz1) / 2 < q.to); return s ? s.w / 2 + s.walk : 2; }, wz = (a: number) => { const s = STREETS.find((q) => !q.ns && q.at === a && (cx0 + cx1) / 2 > q.from && (cx0 + cx1) / 2 < q.to); return s ? s.w / 2 + s.walk : 2; }; return { x0: cx0 + wx(cx0), x1: cx1 - wx(cx1), z0: rz0 + wz(rz0), z1: rz1 - wz(rz1) }; };

  // ---- the centre, block by block. Columns west to east, rows from the river north.
  const col = (i: number) => [NS[2 + i], NS[3 + i]] as const, B = (c: number, w: number) => block(...col(c), NORTH[w + 1], NORTH[w]), mid = (q: Rect) => [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2] as const;
  const plaza = (q: Rect) => { cover('plaza', q); for (const [u, v] of [[0.08, 0.12], [0.92, 0.12], [0.08, 0.88], [0.92, 0.88]]) { const x = q.x0 + (q.x1 - q.x0) * u, z = q.z0 + (q.z1 - q.z0) * v; put('tree', x, z, 0, 0.6); put('planter', x, z); put('bench', x + (u < 0.5 ? 3.4 : -3.4), z, 1.57); } };
  { const q = B(0, 0), [x, z] = mid(q); plaza(q); add('hotel', [V(x, z + 6, 92, 40, 0, 2, 5, 'lobby', 0x3a332c, { roof: 'deck' }), V(x - 8, z, 62, 18, 10, 24, 3.4, 'hotel', 0xd9cdb8, { crown: 5, roof: 'flat' })]); }
  { const q = B(1, 0), [x, z] = mid(q); plaza(q); add('flats', [V(x - 34, z, 34, 34, 0, 1, 5, 'shop', 0x2c3135, { roof: 'none' }), V(x - 34, z, 27, 27, 5, 27, 3.2, 'glassy', 0xf2f2ef, { r: 5, bal: { sides: 'fblr', every: 1, run: 1 }, roof: 'deck' })]); add('flats', [V(x + 32, z + 4, 40, 30, 0, 1, 5, 'shop', 0x2c3135, { roof: 'none' }), V(x + 32, z + 4, 30, 22, 5, 21, 3.2, 'timber', 0xb07a4a, { bal: { sides: 'fb', every: 2, run: 1, col: 0xf2f2ef }, roof: 'green' })]); }
  { const q = B(2, 0), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z + 4, 74, 42, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }), V(x, z + 2, 62, 24, 7, 33, 4, 'sky', 0xdfe6ea, { r: 12, tw: 0.74, crown: 7, roof: 'heli' })]); }
  { const q = B(3, 0), [x, z] = mid(q), L = q.x1 - q.x0 - 8; plaza(q); /* market hall: a glazed arcade right through the block, open at both ends */ add('arcade', [V(x, z - 19, L, 22, 0, 1, 5.4, 'shop', 0x37302a, { roof: 'none' }), V(x, z - 19, L, 24, 5.4, 2, 3.8, 'brick', 0xb4674a, { roof: 'green' }), V(x, z + 19, L, 22, 0, 1, 5.4, 'shop', 0x37302a, { roof: 'none' }), V(x, z + 19, L, 24, 5.4, 2, 3.8, 'brick', 0xb4674a, { roof: 'green' })], { name: 'Market hall' }); D.gaps.push({ name: 'Market hall', x, z, h: 5, dir: 90, w: 12, tall: 8, long: L }); }
  { const q = B(4, 0), [x, z] = mid(q); plaza(q); add('flats', [V(x, z + 2, 96, 40, 0, 2, 4.6, 'shop', 0x3a3f44, { roof: 'green' }), V(x - 22, z, 28, 28, 9.2, 28, 3.15, 'grid', 0xf0eee9, { bal: { sides: 'fblr', every: 3, run: 2, col: 0xffffff }, roof: 'deck' }), V(x + 28, z + 2, 26, 26, 9.2, 19, 3.15, 'brick', 0xb8795a, { bal: { sides: 'fblr', every: 3, run: 1, col: 0x3b4146 }, roof: 'green' })]); }
  perimeter(B(5, 0), 6, 9, 'f');
  perimeter(B(0, 1), 7, 9, 'bf');
  { const q = B(1, 1), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 80, 50, 0, 1, 6.5, 'lobby', 0x30363a, { roof: 'none' }), V(x, z, 70, 42, 6.5, 6, 4, 'fins', 0xe9e2d4, { roof: 'green' }), V(x - 8, z, 46, 32, 30.5, 12, 4, 'fins', 0xe9e2d4, { roof: 'deck' }), V(x - 12, z, 32, 28, 78.5, 10, 4, 'fins', 0xe9e2d4, { crown: 6, roof: 'flat' })]); }
  { const q = B(2, 1), [x, z] = mid(q); /* the square */ cover('plaza', q); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) { put('tree', q.x0 + 8 + i * (q.x1 - q.x0 - 16) / 7, z + s * 36, 0, 0.75); if (i % 2) put('bench', q.x0 + 8 + i * (q.x1 - q.x0 - 16) / 7 + 5, z + s * 32, s > 0 ? Math.PI : 0); } for (let i = 0; i < 12; i++) put('table', x + 34 + (i % 4) * 5, z - 10 + Math.floor(i / 4) * 6, r() * 3); }
  { const q = B(3, 1), [x, z] = mid(q); plaza(q); add('flats', [V(x, z, 56, 46, 0, 1, 6.5, 'lobby', 0x30363a, { roof: 'green' }), V(x, z, 31, 31, 6.5, 40, 3.6, 'glassy', 0xf2f2ef, { r: 5, twist: Math.PI / 2, roof: 'deck', crown: 3 })], { name: 'Twist tower' }); }
  { const q = B(4, 1), [x, z] = mid(q); plaza(q); const w = 25; tower(x, z, [V(x - 17.2, z, w, 38, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }), V(x + 17.2, z, w, 38, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }), V(x - 17.2, z, w, 38, 7, 35, 3.9, 'grid', 0xf0eee9, { crown: 4, roof: 'heli' }), V(x + 17.2, z, w, 38, 7, 31, 3.9, 'grid', 0xf0eee9, { crown: 4, roof: 'green' }), V(x, z, 9.4, 12, 88.9, 2, 3.9, 'clear', 0xe9e6df, { roof: 'flat' })], { name: 'Gate towers' }); D.gaps.push({ name: 'Gate towers', x, z, h: 40, dir: 0, w: 9.4, tall: 78, long: 38 }); }
  { const q = B(5, 1), [x, z] = mid(q); plaza(q); add('parking', [], { name: 'Car park', x, z, r: 60, h: 18 }); D.gaps.push({ name: 'Car park, ground level', x, z: z, h: 1.55, dir: 90, w: 5, tall: 2.5, long: 86 }, { name: 'Car park, third deck', x: x, z: z - 14.5, h: 11.25, dir: 90, w: 5, tall: 1.5, long: 86 }); }
  { const q = B(0, 2), [x, z] = mid(q); cover('lot', q); const g = 14; add('site', [V(x, z, 40, 34, 0, 1, 6, 'lobby', 0x30363a, { roof: 'none' }), V(x, z, 40, 34, 6, g, 4, 'sky', 0xdfe6ea, { roof: 'none' })], { name: 'Building site', crane: true, h: 6 + 26 * 4, x, z, r: 40 }); for (const k of [16, 20, 24]) D.gaps.push({ name: `Bare floor ${k + 1}`, x, z: z + 12.5, h: 6 + k * 4 + 1.9, dir: 90, w: 6, tall: 3.3, long: 40 }); }
  { const q = B(1, 2), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 62, 56, 0, 1, 8, 'lobby', 0x2b3034, { roof: 'green' }), V(x, z, 42, 42, 8, 16, 4.1, 'sky', 0xe6ebee, { roof: 'none' }), V(x, z, 36, 36, 73.6, 13, 4.1, 'sky', 0xe6ebee, { roof: 'deck' }), V(x, z, 30, 30, 126.9, 10, 4.1, 'sky', 0xe6ebee, { roof: 'deck' }), V(x, z, 23, 23, 167.9, 5, 4.1, 'sky', 0xe6ebee, { crown: 9, roof: 'flat' })], { name: 'Kesten Tower', spire: 34 }); }
  { const q = B(2, 2), [x, z] = mid(q); plaza(q); tower(x, z, [V(x + 4, z, 70, 48, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }), V(x - 6, z, 46, 30, 7, 32, 4, 'smoke', 0x6d5a45, { slant: 26, roof: 'none' }), V(x + 33, z, 26, 40, 7, 5, 4, 'smoke', 0x6d5a45, { roof: 'green' })]); }
  { const q = B(3, 2), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 46, 46, 0, 1, 7, 'lobby', 0x30363a, { r: 23, roof: 'none' }), V(x, z, 37, 37, 7, 31, 4, 'clear', 0xeceae4, { r: 18.5, crown: 8, roof: 'heli' })]); }
  offices(B(4, 2), 9, 13); perimeter(B(5, 2), 6, 9);
  perimeter(B(0, 3), 6, 9, 'f'); // the park takes the two blocks east of it
  for (const c of [1, 2]) { const q = B(c, 3); cover('lawn', q); cover('court', { x0: q.x0, x1: q.x1, z0: mid(q)[1] - 2, z1: mid(q)[1] + 2 }); for (let i = 0; i < 46; i++) { const x = q.x0 + 3 + r() * (q.x1 - q.x0 - 6), z = q.z0 + 3 + r() * (q.z1 - q.z0 - 6); if (Math.abs(z - mid(q)[1]) > 5) put('tree', x, z, r() * 6, 0.7 + r() * 0.65); } for (let i = 0; i < 8; i++) put('bench', q.x0 + 9 + i * 16, mid(q)[1] + 3, Math.PI); }
  { const q = B(3, 3), [x, z] = mid(q); plaza(q); const vols = [V(x, z, 40, 36, 0, 1, 6.5, 'lobby', 0x30363a, { roof: 'none' })]; for (let i = 0; i < 4; i++) vols.push(V(x + [0, 3, -2.5, 2][i], z + [0, -2.5, 2, -1.5][i], 38, 32, 6.5 + i * 24, 6, 4, i % 2 ? 'clear' : 'grid', i % 2 ? 0xeceae4 : 0xf0eee9, { roof: 'deck' })); tower(x, z, vols); }
  { const q = B(4, 3), [x, z] = mid(q); plaza(q); add('flats', [V(x, z, 64, 44, 0, 1, 5.5, 'shop', 0x2c3135, { roof: 'green' }), V(x - 6, z, 40, 20, 5.5, 30, 3.2, 'panel', 0xb7793f, { bal: { sides: 'fb', every: 3, run: 2, col: 0xf2f2ef }, roof: 'deck' })]); }
  { const q = B(5, 3), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 60, 44, 0, 1, 6, 'lobby', 0x30363a, { roof: 'none' }), V(x, z, 40, 34, 6, 22, 4, 'sky', 0xcfe0dc, { tw: 0.8, td: 0.8, crown: 5, roof: 'flat' })]); }
  offices(B(0, 4), 7, 11); { const q = B(1, 4), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 66, 40, 0, 1, 6, 'lobby', 0x30363a, { roof: 'green' }), V(x + 6, z, 44, 24, 6, 21, 3.9, 'ribbon', 0xe6dfd1, { r: 6, roof: 'flat' })]); }
  { const q = B(2, 4), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 58, 48, 0, 1, 7, 'lobby', 0x30363a, { roof: 'none' }), V(x, z, 38, 36, 7, 34, 4, 'clear', 0xe3e9ea, { open: [[13, 14], [24, 25]], crown: 5, roof: 'heli' })], { name: 'Garden tower' }); for (const k of [13, 24]) for (const s of [-1, 1]) D.gaps.push({ name: `Sky garden ${k === 13 ? 'low' : 'high'}, ${s < 0 ? 'north' : 'south'} side`, x, z: z + s * 13, h: 7 + k * 4 + 3.9, dir: 90, w: 7, tall: 6.6, long: 38 }); }
  { const q = B(3, 4), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 60, 40, 0, 2, 5, 'lobby', 0x30363a, { roof: 'green' }), V(x - 4, z, 34, 30, 10, 25, 4, 'fins', 0x51606a, { crown: 6, roof: 'flat' })]); }
  perimeter(B(4, 4), 7, 10, 'r'); { const q = B(5, 4), [x, z] = mid(q); plaza(q); add('flats', [V(x, z, 50, 40, 0, 1, 5, 'shop', 0x2c3135, { roof: 'green' }), V(x, z, 25, 25, 5, 23, 3.2, 'render', 0xf4f2ee, { bal: { sides: 'fblr', every: 3, run: 2, col: 0xd98e5f }, roof: 'deck' })]); }
  perimeter(B(0, 5), 6, 9); { const q = B(1, 5), [x, z] = mid(q); plaza(q); tower(x, z, [V(x, z, 54, 40, 0, 1, 6, 'lobby', 0x30363a, { roof: 'none' }), V(x, z, 42, 28, 6, 20, 4, 'smoke', 0x3f4a52, { r: 8, crown: 4, roof: 'heli' })]); }
  perimeter(B(2, 5), 7, 10, 'r'); perimeter(B(3, 5), 7, 10, 'l'); offices(B(4, 5), 8, 12); points(B(5, 5), 8, 12);
  // ---- everything round it
  const any = (q: Rect, lo: number, hi: number) => { const k = r(); if (k < 0.42) perimeter(q, lo, Math.min(hi, 9), r() < 0.4 ? 'f' : ''); else if (k < 0.62) points(q, lo + 1, hi); else if (k < 0.82) bars(q, lo, hi); else if (k < 0.94) offices(q, 5, 9); else school(q); };
  const wide = [-1000, -820, -640, -480], rows = (zs: number[], xs: number[], lo: number, hi: number) => { for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) any(block(xs[i], xs[i + 1], zs[j + 1], zs[j]), lo, hi); };
  rows(NORTH.slice(0, 7), wide, 5, 9); rows(NORTH.slice(0, 7), wide.map((x) => -x).reverse(), 5, 9); rows(NORTH.slice(6), [-1000, ...NS, 1000], 5, 9);
  rows([300, 205, 112], [-1000, ...NS, 1000], 5, 11); for (const s of [-1, 1]) for (let j = 0; j < 3; j++) for (const [i, a] of [330, 480, 640, 820].entries()) { const b = [480, 640, 820, 1000][i], q = block(Math.min(a * s, b * s), Math.max(a * s, b * s), 300 + j * 100, 400 + j * 100); if (i === 0 && j === 1) school(q); else bars(q, 3 + (j === 0 ? 1 : 0), 5 + (j === 0 ? 1 : 0), j === 2 || r() < 0.3); }

  // ---- the neighbourhood: homes in rows along quiet lanes, with low flats, a green or a yard between them
  const lots = [[310, 337, 300, 1], [337, 363.8, 369, -1], [374.2, 401, 369, 1], [401, 427.8, 433, -1], [438.2, 465, 433, 1], [465, 491.8, 497, -1], [502.2, 529, 497, 1], [529, 555.8, 561, -1], [566.2, 591, 561, 1]] as const, PATTERN = ['HFHH', 'HHGH', 'FHHF', 'HGHH', 'HHFY', 'FHHH', 'GHHF', 'HFHY', 'HYFH'];
  lots.forEach(([z0, z1, lane, s], j) => { for (let c = 0; c < 4; c++) { const a = [-330, -165, 0, 165][c], b = a + 165, q = block(a, b, 300, 400), x0 = q.x0, x1 = q.x1, zc = (z0 + z1) / 2, k = PATTERN[j][c], face = s > 0 ? Math.PI : 0; void lane;
    if (k === 'H') { const n = Math.floor((x1 - x0) / 20.5), W = (x1 - x0) / n; for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * W, front = s > 0 ? z0 : z1; HOUSE_SPOTS.push({ kind: 'villa', x: x - 1.6, z: front + s * 11.4, yaw: face, w: 11 + Math.floor(r() * 3), d: 8.5, h: 6, home: true });
      put(pick(['hatch', 'saloon', 'suv'] as const), x + W * 0.36, front + s * 4.6, r() < 0.5 ? 0 : Math.PI); if (r() < 0.6) put('tree', x - W * 0.3, front + s * 21, r() * 6, 0.32 + r() * 0.2); for (let f = 0; f < 5; f++) { put('fence', x0 + i * W, front + s * (2.5 + f * 4.8), 1.571); } for (let f = 0; f < 3; f++) put('hedge', x - W / 2 + 2 + f * 4, front + s * 0.7, 0); } }
    else if (k === 'F') { cover('lawn', { x0, x1, z0, z1 }); for (const u of [0.26, 0.74]) flats(x0 + (x1 - x0) * u, zc, 42, 12, 3 + Math.floor(r() * 2), { sides: 'fb' }); for (let i = 0; i < 6; i++) put('tree', x0 + 5 + i * (x1 - x0 - 10) / 5, s > 0 ? z0 + 2.5 : z1 - 2.5, 0, 0.45); }
    else if (k === 'G') { cover('lawn', { x0, x1, z0, z1 }); for (let i = 0; i < 12; i++) put('tree', x0 + 5 + r() * (x1 - x0 - 10), (r() < 0.5 ? z0 + 3 : z1 - 3) + r() * 2 - 1, 0, 0.6 + r() * 0.4); put('swing', x0 + 40, zc); put('swing', x0 + 60, zc, 1); for (let i = 0; i < 3; i++) put('bench', x0 + 30 + i * 20, zc + 6, Math.PI); }
    else { cover('lot', { x0: x0 + 4, x1: x1 - 4, z0: z0 + 2, z1: z1 - 2 }); add('shop', [V(x0 + 28, zc, 38, 17, 0, 1, 4.8, 'shop', 0x3b4a3f, { roof: 'green' })]); for (let i = 0; i < 22; i++) if (r() < 0.6) put(pick(['hatch', 'saloon', 'suv', 'van'] as const), x0 + 58 + i * 2.8 % 78, i % 2 ? z0 + 5.5 : z1 - 5.5, i % 2 ? Math.PI : 0); } } });
  // ---- the outskirts: older houses along the lanes south of the railway, sheds and yards
  for (const [l, d] of DIRT.entries()) for (let i = 0; i < 13; i++) { const t = (i + 0.5) / 13 * 3, k = Math.min(2, Math.floor(t)), a = d.pts[k], b = d.pts[k + 1], f = t - k, s = i % 2 ? 1 : -1, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]) + (s > 0 ? Math.PI : 0); if (Math.abs(x) < 34 || (l && x < 90)) continue; HOUSE_SPOTS.push({ kind: 'house', x, z: z + s * (13 + r() * 3), yaw, home: true }); }
  for (const [x, z, y, w, d2, h] of [[-130, 835, 0.2, 24, 50, 8], [-215, 850, 0.2, 22, 42, 7], [300, 835, -0.6, 22, 44, 7]] as const) HOUSE_SPOTS.push({ kind: 'warehouse', x, z, yaw: y, w, d: d2, h }); HOUSE_SPOTS.push({ kind: 'barn', x: -300, z: 850, yaw: 0.3 }, { kind: 'barn', x: 450, z: 830, yaw: 1.2 });
  add('station', [V(-52, VIADUCT.z - 22, 34, 14, 0, 2, 4.2, 'clear', 0xe9e6df, { roof: 'green' })], { name: 'South station' }); cover('plaza', { x0: -90, x1: -16, z0: 607, z1: 640 });
  D.gaps.push({ name: 'Under the railway, east', x: 33, z: VIADUCT.z, h: 3.5, dir: 0, w: 18, tall: 6.4, long: 11 }, { name: 'Under the railway, west', x: -209, z: VIADUCT.z, h: 3.5, dir: 0, w: 18, tall: 6.4, long: 11 }); for (const [x, n] of [[-330, 'West bridge'], [0, 'Avenue bridge'], [330, 'East bridge']] as const) { const s = street(`n${x}`); D.gaps.push({ name: n, x, z: 56, h: -2.8, dir: 90, w: 15, tall: 2.7, long: s.w + s.walk * 2 }); }
  D.gaps.push({ name: 'Burnt floor', x: mid(B(3, 3))[0] + 3, z: mid(B(3, 3))[1] - 11, h: 6.5 + 24 + 4 * 2 + 1.95, dir: 90, w: 5, tall: 3.2, long: 38, war: true });

  // ---- street furniture, trees and parked cars along every street
  const clear = (s: Street, u: number, room: number) => !STREETS.some((o) => o.ns !== s.ns && s.at > o.from - 9 && s.at < o.to + 9 && Math.abs(u - o.at) < o.w / 2 + room) && !(s.ns && u > RIVER.z0 - 4 && u < RIVER.z1 + 4);
  for (const s of STREETS) { const P = (u: number, v: number): P2 => s.ns ? [s.at + v, u] : [u, s.at + v], yaw = s.ns ? 0 : Math.PI / 2, lo = Math.max(s.from, -1010), hi = Math.min(s.to, 1010);
    for (let u = lo + 6; u < hi; u += s.rank ? 30 : 36) for (const e of s.rank ? [-1, 1] : [1]) if (clear(s, u, 5)) put('lamp', ...P(u, e * (s.w / 2 + 0.75)), yaw + (e > 0 ? Math.PI / 2 : -Math.PI / 2), s.rank === 2 ? 1.15 : s.rank ? 1 : 0.7);
    if (s.rank) for (let u = lo + 12; u < hi; u += s.rank === 2 ? 11 : 15) for (const e of [-1, 1]) if (clear(s, u, 13) && r() < 0.86 && Math.abs(((u - lo - 6) % 30) - 15) < 11.5) { const q = P(u, e * (s.w / 2 + (s.rank === 2 ? 2 : 1.6))); put('tree', q[0], q[1], 0, 0.45 + r() * 0.17 + (s.rank === 2 ? 0.16 : 0)); }
    if (s.rank < 2) for (let u = lo + 9; u < hi; u += 6.3) for (const e of [-1, 1]) if (clear(s, u, 14) && r() < (s.rank ? s.w > 12 ? 0.35 : 0.42 : 0.12)) put(pick(['hatch', 'saloon', 'suv', 'hatch', 'saloon', 'van'] as const), ...P(u + (r() - 0.5) * 0.5, e * (s.w / 2 - 1.15)), yaw + (e > 0 === s.ns ? 0 : Math.PI));
    if (s.rank === 2 || s.w > 12) for (let u = lo + 45; u < hi; u += 210) for (const e of [-1, 1]) if (clear(s, u, 22)) { put('stop', ...P(u, e * (s.w / 2 + 2.6)), yaw + (e > 0 ? Math.PI / 2 : -Math.PI / 2)); put('bus', ...P(u + 9, e * (s.w / 2 - 1.75)), yaw + (e > 0 === s.ns ? 0 : Math.PI)); }
    if (s.rank) for (let u = lo + 21; u < hi; u += 60) for (const e of [-1, 1]) if (clear(s, u, 8)) put(r() < 0.5 ? 'bin' : 'hydrant', ...P(u, e * (s.w / 2 + 0.8)), yaw);
  }
  for (const a of STREETS) if (a.ns && a.w > 12) for (const b of STREETS) if (!b.ns && b.rank && a.at > b.from && a.at < b.to && b.at > a.from && b.at < a.to) for (const [e, f] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) put('signal', a.at + e * (a.w / 2 + 0.9), b.at + f * (b.w / 2 + 0.9), e * f > 0 ? (f > 0 ? 0 : Math.PI) : (e > 0 ? Math.PI / 2 : -Math.PI / 2));
  return D;
}

const DRAFT = layout();
/** Points where a building stands, for keeping other things off it */
export function footprints(b: CityBuilding): { x: number; z: number; yaw: number; w: number; d: number }[] { return b.use === 'parking' ? [{ x: b.x, z: b.z, yaw: 0, w: PARK.w, d: PARK.d }] : b.vols.filter((v) => v.y < 3).map((v) => ({ x: v.x, z: v.z, yaw: v.yaw, w: v.w, d: v.d })); }
/** The car park: size on the ground, storey height and storeys */
export const PARK = { w: 86, d: 46, fh: 3.4, n: 5 };
export const warAt = (zones: WarZone[], x: number, z: number) => { let k = 0; for (const q of zones) k = Math.max(k, q.k * (1 - smooth(q.r * 0.66, q.r, Math.hypot(q.x - x, q.z - z)))); return k && clamp(k * (0.75 + 0.5 * vnoise(x / 45, z / 45, 33)), 0, 1); };
/** Shelled hard by the works, scattered hits through the flats, next to nothing in the centre */
export const WAR_NOW: WarZone[] = [{ x: 60, z: 860, r: 430, k: 0.95 }, { x: -160, z: 560, r: 210, k: 0.62 }, { x: 200, z: 480, r: 260, k: 0.42 }, { x: -420, z: 430, r: 260, k: 0.4 }, { x: 60, z: 230, r: 260, k: 0.24 }, { x: 400, z: 160, r: 190, k: 0.3 }, { x: 80, z: -390, r: 70, k: 0.5 }];

const plans = new Map<CitySpec, CityPlan>();
export function cityPlan(m: MapDef): CityPlan | null {
  if (!m.city) return null; const had = plans.get(m.city); if (had) return had; const zones = m.city.war, war = (x: number, z: number) => warAt(zones, x, z), r = rng(77), props: Prop[] = [];
  const buildings = DRAFT.buildings.map((b, id): CityBuilding => ({ ...b, id, war: war(b.x, b.z) }));
  for (const p of DRAFT.props) { const k = war(p.x, p.z), car = p.id === 'hatch' || p.id === 'saloon' || p.id === 'suv' || p.id === 'van'; if (car && k > 0.12) { const q = r(); if (q < k * 0.45) { props.push({ ...p, id: 'wreck', yaw: p.yaw + (r() - 0.5) * k * 2 }); continue; } if (q < k * 1.1) continue; } if (p.id === 'bus' && k > 0.2) { props.push({ ...p, id: 'burntbus', yaw: p.yaw + (r() - 0.5) * 0.5 }); continue; } if ((p.id === 'lamp' || p.id === 'fence' || p.id === 'hedge' || p.id === 'stop' || p.id === 'signal') && r() < k * 0.5) continue; if (p.id === 'tree' && r() < k * 0.45) continue; props.push(p); }
  for (const s of STREETS) for (let u = Math.max(s.from, -1000); u < Math.min(s.to, 1000); u += 13) { const x = s.ns ? s.at : u, z = s.ns ? u : s.at, k = war(x, z); if (k < 0.15 || onBridge(x, z)) continue; const off = (r() - 0.5) * 2 * (s.w / 2 + s.walk * 0.7), X = s.ns ? x + off : x, Z = s.ns ? z : z + off; if (r() < k * 0.55) props.push({ id: 'rubble', x: X, z: Z, yaw: r() * 6, s: 0.5 + r() * 0.8, tint: r() }); if (r() < k * 0.8) props.push({ id: 'glass', x: X, z: Z, yaw: r() * 6, s: 1, tint: r() }); }
  // Barricades across the big streets, with a way through on one side
  for (const s of STREETS) if (s.ns && s.w > 9) for (const z of [330, 465, 530, 585, 160, -160, -385]) { if (z < s.from || z > s.to || war(s.at, z) < 0.3) continue; const side = r() < 0.5 ? -1 : 1; for (let i = 0; i < Math.floor(s.w / 2 / 1.7); i++) props.push({ id: i % 3 === 2 ? 'hedgehog' : 'barrier', x: s.at + side * (s.w / 2 - 0.9 - i * 1.7), z: z + (r() - 0.5) * 0.7, yaw: (r() - 0.5) * 0.3, s: 1, tint: r() }); }
  const beyond: CityBuilding[] = [], q = rng(5); for (let i = 0; i < 300 && beyond.length < 190; i++) { const side = i % 3, x = side === 0 ? (q() - 0.5) * 2900 : (side === 1 ? -1 : 1) * (1075 + q() * 420), z = side === 0 ? -1080 - q() * 480 : 560 - q() * 1650; if (Math.abs(x) < 1060 && z > -1060) continue; const n = 4 + Math.floor(q() * 8), w = 26 + q() * 40, st = (['render', 'brick', 'panel', 'grid', 'ribbon'] as const)[Math.floor(q() * 5)], c = PAL[st === 'ribbon' ? 'stone' : st]; beyond.push({ id: 1000 + i, use: 'office', home: false, seed: i * 71, war: 0, x, z, r: w, h: n * 3.2, vols: [{ x, z, yaw: q() < 0.5 ? 0 : Math.PI / 2, w, d: 14, y: -3, n, fh: 3.2, style: st, col: c[Math.floor(q() * c.length)], roof: 'flat' }] }); }
  const plan = { streets: STREETS, buildings, props, gaps: DRAFT.gaps.filter((g) => !g.war || zones.length > 0), covers: DRAFT.covers, war, beyond }; plans.set(m.city, plan); return plan;
}

/** Kesten with the war where you want it. Every mission that needs its own damage gets its own map entry. */
export function kesten(id: string, name: string, blurb: string, war: WarZone[], o: Partial<MapDef> = {}): MapDef {
  const r = rng(31), k = (b: BuildingDef) => warAt(war, b.x, b.z);
  const buildings = HOUSE_SPOTS.map((b): BuildingDef => { const q = r(), w = k(b); if (b.kind === 'house') return { ...b, kind: q < w * 0.75 ? 'ruin' : 'house', home: q >= w * 0.75 }; if (b.kind === 'villa' && q < w * 0.62) return { ...b, hurt: true, home: false }; return { ...b }; });
  return { id, name, blurb, seed: 83, hills: 5, rim: 120, forest: 0.4, pine: 0.2, dryness: 0.35, pad: { x: -48, z: 905, yaw: 0 }, roads: ROADS, trenches: [], buildings, flats: [{ x: -48, z: 910, r: 16, gravel: true }, { x: -170, z: 842, r: 62, gravel: true }], craters: war.filter((z) => z.k > 0.6).map((z) => ({ x: z.x, z: Math.max(z.z, 780), r: z.r * 0.7, n: 46 })), poles: [[[-24, 1010], [-20, 860], [22, 742]], [[-40, 726], [-330, 748], [-560, 724]]], city: { war }, ...(war.length ? {} : { peace: true }), ...o };
}
export const CITY_MAPS: Record<string, MapDef> = {
  kesten: kesten('kesten', 'Kesten', 'A river city of towers and tree-lined streets, with its battered southern edge.', WAR_NOW),
  downtown: kesten('downtown', 'Kesten', 'Towers, rooftops and riverside streets.', []),
};
/** Every place to fly through that is there in peacetime */
export const CITY_GAPS: CityGap[] = DRAFT.gaps;
