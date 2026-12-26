import { anyFront, FRONTS, heights, HUE, layout, type Front, type Kind } from './city-front';
import type { KitSpot, Loose } from './city-kit';
import type { CityBuilding, Prop, Vol } from './maps-city';
import type { P2 } from './maps';
import { rng, vnoise } from './noise';

// Streets built from the shared parts: which plots they cover, how a plot is shared between houses, and what stands on the pavement.

/** Something in the street that stops a drone */
export interface Solid { x: number; z: number; yaw: number; w: number; h: number; d: number; what: string }
export interface Street { fronts: KitSpot[]; loose: Loose[]; trees: Prop[]; solids: Solid[]; /** Lines painted on the ground (city-yard.ts) */ marks?: [number, number, number, number, number][]; /** Plots built this way */ ids: Set<number>; /** Ends of the middle line, for pictures of its two sides */ line: [P2, P2] }
type Plot = Omit<CityBuilding, 'war'>;
/** The old town's main street */
const LINE: [P2, P2] = [[-474, 2], [-262, -94]];
const off = (p: P2, x: number, z: number) => Math.hypot(p[0] - x, p[1] - z);
const CAR = [0x5a6a72, 0x8d9193, 0x431f1d, 0x2b333b, 0x4c5a4a, 0xb9b6ac, 0x31425a];

interface Street0 { pts: P2[]; meets: P2[]; w: number; walk: number; rank: number }
/** How many of the places along a kerb have a car on them, and how thick trees stand in yards and on lawns */
const PARKED: Record<string, number> = { old: 0.42, dense: 0.62, business: 0.34, slabs: 0.42, houses: 0.34, village: 0.2, sheds: 0.2 }, GREEN: Record<string, number> = { old: 0.42, dense: 0.34, business: 0.3, slabs: 0.42, houses: 0.4, village: 0.5, sheds: 0.12 };

/** Nothing stands at these: vehicles and men of the missions pass there. test/city.test.ts says when one is missing. */
export const CLEAR = '85,-820 90,-814 93,-810 211,-814 115,720 -624,533 -664,577 -523,515 -535,518 -500,512 -245,-95 -217,-103 35,-158 58,-167 -607,-521 -640,-566 -273,-468 -272,-467 -269,-473 -268,-479 -267,-485 -264,-496 -247,-529 -246,-535 -243,-539 -241,-547 -145,-605 47,-581 52,-578 284,-516 304,-512 390,-486 406,-478 599,-714 596,-719 612,-748 666,-892 687,-948 -787,-135 -881,-142 -460,-439 -313,-412 -312,-413 -297,-441 -280,-477 -259,-520 -443,-332 -444,-318 -265,-580 -292,-563 -700,-640 175,-747 193,-751 205,-754 228,-760 234,-761 239,-763 88,-824 110,-796 132,-767 438,-869 444,-867 450,-866 461,-863 496,-854 520,-848 531,-845 543,-842 554,-839 558,-840 566,-837 578,-834 398,-880 473,-860 479,-859 607,-826 613,-825 389,-719 383,-722 416,-707 293,-737 186,-589 481,-750 477,-746 462,-736 457,-733 452,-729 442,-723 437,-719 573,-808 543,-788 507,-766 152,-735 146,-748 124,-777 117,-786 114,-791 106,-801 102,-805 92,-820 80,-833 73,-843 69,-847 65,-852 57,-860 53,-865 45,-874 41,-879 25,-896 182,-666 550,-702 546,-706 527,-729 562,-688 538,-715 161,-567 56,767 42,737 47,612 -612,563 -516,579 -515,576 -681,-624 -685,-628 -687,-630 -689,-632 -695,-639 -699,-643 618,-762 617,-768 619,-771 621,-774 674,-925 679,-923 -835,-143 -852,-144 -852,-142 -853,-140 -901,-148 -920,-149 -920,-146 -944,-150 -948,-153 -968,-150 -970,-150 -973,-154 -976,-153 -980,-153 -983,-153 -703,-647 -701,-645 -696,-634 -693,-630 -675,-608 -175,-21 211,-813 91,-812 93,-810 90,-814 85,-820 122,829 61,783 58,772 59,773 211,776 200,758 200,757 184,752 183,750 172,746 170,746 120,725 118,726 30,743 22,733 16,721 13,715 10,702 14,695 16,683 15,670 15,668 15,665 15,660 -166,-3'.split(' ').map((p) => p.split(',').map(Number) as P2);

/** Share plots out into houses. Changes the volumes of the plots to match, on the ground they already had. */
/** `skip` are plots that already have a house modelled as a whole */
export function dressStreet(plots: Plot[], kerb: (x: number, z: number) => { d: number; walk: number }, skip: Set<number>, streets: Street0[], quarter: (x: number, z: number) => CityBuilding['quarter'] | null, over: (x: number, z: number) => unknown): Street {
  const s: Street = { fronts: [], loose: [], trees: [], solids: [], ids: new Set(), line: LINE }, at = (f: { x: number; z: number; yaw: number }, u: number, n: number) => ({ x: f.x + u * Math.cos(f.yaw) + n * Math.sin(f.yaw), z: f.z - u * Math.sin(f.yaw) + n * Math.cos(f.yaw) });
  const KIND: Partial<Record<CityBuilding['quarter'], Kind>> = { old: 'old', dense: 'dense', slabs: 'slabs', houses: 'houses', village: 'village' }, storeys = (b: Plot, v: Vol) => b.vols.reduce((k, q) => q.x === v.x && q.z === v.z ? k + q.n : k, 0);
  const mine = plots.filter((b) => !skip.has(b.id) && (FRONTS[b.id] || KIND[b.quarter] && (b.use === 'flats' || b.use === 'house' || b.use === 'shed') && !b.name && b.vols.length && b.vols.every((v) => !v.r && !v.twist && !v.slant && storeys(b, v) <= 9 && (v.style !== 'plant' || v.w * v.d < 42))));
  // What stands where, in squares of 32 m
  const near = new Map<number, { id: number; v: Vol }[]>(), sq = (i: number, j: number) => (i + 512) * 4096 + j + 512; for (const b of plots) for (const v of b.vols) if (v.y < 3) { const R = Math.hypot(v.w, v.d) / 2 + 4; for (let i = Math.floor((v.x - R) / 32); i <= (v.x + R) / 32; i++) for (let j = Math.floor((v.z - R) / 32); j <= (v.z + R) / 32; j++) { const k = sq(i, j); (near.get(k) ?? near.set(k, []).get(k)!).push({ id: b.id, v }); } }
  const box = { some: (x: number, z: number, f: (q: { id: number; v: Vol }) => boolean) => (near.get(sq(Math.floor(x / 32), Math.floor(z / 32))) ?? []).some(f) };
  /** Is there a building right beside this point? */
  const taken = (id: number, x: number, z: number, self: Vol) => box.some(x, z, ({ id: k, v }) => { if (k === id && v.x === self.x && v.z === self.z) return false; const c = Math.cos(v.yaw), q = Math.sin(v.yaw), a = x - v.x, b = z - v.z; return Math.abs(a * c - b * q) < v.w / 2 && Math.abs(a * q + b * c) < v.d / 2; });
  for (const b of mine) {
    const wings = b.vols.filter((v) => v.y === 0), vols: Vol[] = []; let no = (b.id % 9) * 2 + (b.id % 2) + 1, top = 0;
    wings.forEach((v, i) => {
      const n = b.vols.filter((q) => q.x === v.x && q.z === v.z).reduce((k, q) => k + q.n, 0), main = i === 0, d = v.d, drawn = main ? FRONTS[b.id] : undefined; let list: Front[];
      if (drawn) list = drawn; else { const kind = KIND[b.quarter] ?? 'old', one = kind === 'houses' || kind === 'village' ? 16 : kind === 'slabs' ? 15 : 11, k = Math.max(1, Math.round(v.w / one)), shop = main && b.vols.some((q) => q.style === 'shop'); list = []; let hue = -1; for (let j = 0; j < k; j++) { const wj = v.w / k, f = anyFront(wj, Math.max(1, main && kind !== 'slabs' ? n - (k > 1 && j % 3 === 1 && n > 3 ? 1 : 0) : n), b.seed + j * 31 + i * 7, shop, hue, kind, b.seed); if (!main && kind !== 'slabs') { f.ground = Array(Math.max(1, Math.round(wj / 2.6))).fill('window'); f.ground[0] = wj > 3 ? 'door' : 'window'; f.cornice = 1; f.nd = 0; f.sur = ['sur-sill']; f.win = 'win-bars'; f.quoins = false; f.balconies = []; if (wj < 5) f.ground = ['window']; } hue = HUE.indexOf(f.col); list.push(f); } }
      const sum = list.reduce((a, f) => a + f.w, 0); let u = -v.w / 2; list.forEach((f, j) => { const w = f.w / sum * v.w, mid = u + w / 2; u += w; const c = at(v, mid, 0), front = at(v, mid, d / 2), side = (e: number): 0 | 1 | 2 => { if (e < 0 ? j > 0 : j < list.length - 1) return 0; const p = at(v, mid + e * (w / 2 + 0.8), 0); if (taken(b.id, p.x, p.z, v)) return 0; const q = at(v, mid + e * (w / 2 + 3.5), 0), k = kerb(q.x, q.z); return main && k.d < 3.4 ? 2 : 1; }, ends: [0 | 1 | 2, 0 | 1 | 2] = [side(-1), side(1)];
        const spot: KitSpot = { id: b.id, x: front.x, z: front.z, yaw: v.yaw, w, d, front: f, seed: b.id * 10 + i * 5 + j, ends, no: main ? no : 0 }; no += 2; s.fronts.push(spot); const L = heights(f, d); top = Math.max(top, L.top); vols.push({ x: c.x, z: c.z, yaw: v.yaw, w, d, y: 0, n: 1, fh: f.roof === 'mansard' ? L.top - 0.7 : L.eave + (f.roof === 'flat' ? 0.5 : 0.1), style: 'render', col: f.col, roof: f.roof === 'tile' ? 'gable' : 'flat', rise: f.roof === 'tile' ? L.top - L.eave : 0 }); });
    });
    b.vols = vols; b.h = top; s.ids.add(b.id);
  }
  furnish(s, at);
  const byLine = (x: number, z: number) => { const [a, b] = LINE, u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v))); return Math.hypot(x - a[0] - u * t, z - a[1] - v * t); }, inside = (x: number, z: number, room: number) => box.some(x, z, ({ v }) => { const c = Math.cos(v.yaw), q = Math.sin(v.yaw), a = x - v.x, b = z - v.z; return Math.abs(a * c - b * q) < v.w / 2 + room && Math.abs(a * q + b * c) < v.d / 2 + room; });
  // Every other street: places of 6 m along both kerbs, for a car half up on the pavement, a lamp or a tree. The carriageway stays clear.
  streets.forEach((st, si) => {
    const r = rng(si * 977 + 5), green = st.walk >= 2.8 && st.rank > 0 && r() < 0.45, sides = st.w < 6.6 ? [r() < 0.5 ? 1 : -1] : [1, -1]; if (st.rank < 1) return;
    for (const side of sides) { let left = 3, i = 0, run = 1; for (let k = 1; k < st.pts.length; k++) { const [a, b] = [st.pts[k - 1], st.pts[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = (b[0] - a[0]) / L, v = (b[1] - a[1]) / L; let t = left; for (; t < L; t += 6) {
      i++; const on = (o: number) => ({ x: a[0] + u * t - v * side * o, z: a[1] + v * t + u * side * o }), c = on(st.w / 2 + 0.05), k0 = kerb(c.x, c.z), q = quarter(c.x, c.z), yaw = Math.atan2(u, v), p = r(), turn = r(), hue = r(), jig = r(); if (r() < 0.12) run = r() < 0.7 ? 1.25 : 0.25;
      if (!q || Math.abs(k0.d - 0.05) > 0.4 || byLine(c.x, c.z) < 15 || over(c.x, c.z) || st.meets.some((m) => off(m, c.x, c.z) < 14)) continue; const e = on(st.w / 2 + 0.5), slot = (i + (side > 0 ? 0 : 3)) % 6;
      if (slot === 0) { if (!inside(e.x, e.z, 0.5)) { s.loose.push({ id: 'street-lamp', ...e, y: 0.13, yaw: yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2) }); s.solids.push({ ...e, yaw, w: 0.22, h: 5, d: 0.22, what: 'pole' }); } continue; }
      if (green && slot % 3 === 2) { const g = on(st.w / 2 + 0.95); if (!inside(g.x, g.z, 1.6)) { s.trees.push({ id: 'tree', ...g, yaw: turn * 6, s: 0.36 + jig * 0.16, tint: [0.2, 0.6, 0.9][si % 3] }); s.loose.push({ id: 'grate', ...g, y: 0.13, yaw }); } continue; }
      if (p > PARKED[q] * run * (c.z > 480 ? 0.5 : 1) || inside(c.x, c.z, 1.5)) continue; const small = hue < 0.62, w = { ...on(st.w / 2 + 0.05 + (jig - 0.5) * 0.16), yaw: yaw + (turn < 0.82 === side > 0 ? Math.PI : 0) + (turn - 0.5) * 0.05 }; s.loose.push({ id: small ? 'hatch' : 'estate', ...w, y: 0.035, a: CAR[Math.floor(hue * 977) % 7] }); s.solids.push({ ...w, w: 1.72, h: small ? 1.52 : 1.45, d: small ? 3.7 : 4.28, what: 'car' });
    } left = t - L; } }
  });
  // The wide corner where the lane comes in beside the old terrace: a tree with a bench under it
  const t = plots[925].vols[0], c = { x: t.x, z: t.z, yaw: t.yaw }; for (const [u, n, k] of [[9.2, 6.2, 0.62], [12.6, 4.4, 0.5]]) { const p = at(c, u, n); if (kerb(p.x, p.z).d < 1.2) continue; s.trees.push({ id: 'tree', ...p, yaw: u, s: k, tint: 0.6 }); s.loose.push({ id: 'grate', ...p, y: 0.13, yaw: c.yaw }); } s.loose.push({ id: 'bench', ...at(c, 9.2, 4.2), y: 0.13, yaw: c.yaw }, { id: 'bin', ...at(c, 7.4, 4.4), y: 0.13, yaw: 0 });
  // Yards behind the houses and the lawns between the blocks: trees in loose groups where there is room for them, and shrubs by the walls
  const r = rng(77), G = 9; for (let gx = -1020; gx < 1020; gx += G) for (let gz = -1020; gz < 1020; gz += G) {
    const x = gx + r() * G, z = gz + r() * G, p = r(), size = r(), tint = r(), yaw = r() * 6, q = quarter(x, z); if (!q || p > GREEN[q] * Math.min(1.5, 0.35 + 1.7 * vnoise(x / 38, z / 38, 61)) || over(x, z)) continue; const k = kerb(x, z); if (k.d < k.walk + 1.5 || inside(x, z, 1)) continue;
    const close = k.d < k.walk + 4.5 || inside(x, z, 3.6); if (close && size > 0.45) continue; s.trees.push({ id: 'tree', x, z, yaw, s: close ? 0.16 + size * 0.2 : 0.4 + size * 0.45, tint }); }
  const keep = (o: { x: number; z: number }) => !CLEAR.some((p) => Math.abs(p[0] - o.x) < 1.1 && Math.abs(p[1] - o.z) < 1.1); s.loose = s.loose.filter(keep); s.solids = s.solids.filter(keep); s.trees = s.trees.filter(keep);
  return s;
}
/** Pavement and kerb in front of the houses somebody drew. The kerb is 4 m out from them; cars stand half on the pavement, as the street is narrow, which leaves 10 m clear. */
function furnish(s: Street, at: (f: { x: number; z: number; yaw: number }, u: number, n: number) => { x: number; z: number }) {
  const row = s.fronts.filter((f) => FRONTS[f.id] && f.id !== 326 && f.id < 1000 && f.id !== 953 + 1000).filter((f, i, a) => a.findIndex((g) => g.id === f.id && g.x === f.x) === i && FRONTS[f.id].includes(f.front)); let k = 0;
  for (const f of row) {
    const r = rng(f.seed + 3), put = (id: string, u: number, n: number, o: Partial<Loose> = {}, turn = 0) => { const p = { id, ...at(f, u, n), y: 0.13, yaw: f.yaw + turn, ...o }; s.loose.push(p); return p; }, solid = (u: number, n: number, w: number, h: number, d: number, what: string, turn = 0) => s.solids.push({ ...at(f, u, n), yaw: f.yaw + turn, w, h, d, what }), L = layout(f.front, f.w, f.d, f.seed, f.ends), W = f.w / 2, i = k++, edge = (e: number) => f.ends[e] ? 1.6 : 0;
    // Shopkeepers put things out; doors and gates stay clear
    const doors = L.faces[0].holes.filter((h) => h[2] < 0.1).map((h) => [h[0] - W, h[1] - W]), free = (u: number, half: number) => !doors.some(([a, b]) => b - a < 2.9 && u + half > a && u - half < b); f.front.ground.forEach((g, j) => { if (g === 'fold') { const h = doors.find(([a, b]) => b - a > 2.9 && (a + b) / 2 > -W + j * 2 - 1); if (h) for (const e of [-0.9, 0.9]) put('cafe', (h[0] + h[1]) / 2 + e, 1.25 + r() * 0.25, {}, r() * 0.8 - 0.4); } });
    const wide = doors.filter(([a, b]) => b - a > 2.9); if (wide.length && f.front.ground.includes('wood')) { put('planter', wide[0][0] + 0.35, 0.42); put('board', wide[wide.length - 1][1] - 0.1, 1.5, {}, 0.3); }
    if (i % 3 === 1 && free(-W + 0.9, 0.9)) put('bicycle', -W + 0.5, 0.42, { a: CAR[i % 7] }); if (i % 4 === 2) for (const e of [0, 0.9, 1.8]) { put('hoop', W - 3 + e, 3.0); if (e !== 0.9) put('bicycle', W - 3 + e, 2.9, { a: CAR[(i + e * 3 | 0) % 7] }, Math.PI / 2); }
    // A row along the kerb: lamps, trees, bins, signs, and cars between them
    if (i % 2 === 0 && W > 4) { put('street-lamp', -W + 1 + edge(0), 3.45); solid(-W + 1 + edge(0), 3.45, 0.22, 5, 0.22, 'pole'); } if (i % 5 === 1) { put('bin', W - 0.9 - edge(1), 3.4); } if (i % 6 === 3) { put('sign', -W + 0.9 + edge(0), 3.6); solid(-W + 0.9 + edge(0), 3.6, 0.1, 3, 0.1, 'pole'); }
    if (i % 5 === 3) { put('bench', 0, 2.9, {}, Math.PI); solid(0, 3, 1.7, 0.8, 0.5, 'wall'); } if (i % 7 === 4) { put('cabinet', W - 1.2, 0.42); solid(W - 1.2, 0.25, 1.1, 1.25, 0.4, 'wall'); }
    if (i % 4 === 0) { const u = W * 0.35, p = at(f, u, 3.1); put('grate', u, 3.1); s.trees.push({ id: 'tree', ...p, yaw: r() * 6, s: 0.4 + r() * 0.1, tint: [0.2, 0.6, 0.9][i % 3] }); }
    else { const n = f.w > 14 ? 2 : 1; for (let j = 0; j < n; j++) { const small = (i + j) % 3 !== 0, u = n > 1 ? (j - 0.5) * 6.4 : (r() - 0.5) * 1.2, turn = Math.PI / 2 * (r() < 0.75 ? 1 : -1) + (r() - 0.5) * 0.05; put(small ? 'hatch' : 'estate', u, 4.75, { y: 0.035, a: CAR[(i * 3 + j * 2) % 7] }, turn); solid(u, 4.75, 1.72, small ? 1.52 : 1.45, small ? 3.7 : 4.28, 'car', turn); } }
    if (i % 3 === 0) put('drain', W - 1.4, 4.24, { y: 0.045 }); if (i % 4 === 1) put('manhole', 0, 7.6, { y: 0.004 }); if (i % 6 === 5) for (const [e, a] of [[0, 0x2f3438], [0.7, 0x2c4a6a], [1.4, 0x5a4a2c]]) put('wheelie', W - 2.6 + e, 0.55, { a });
    if ([924, 926, 953, 952].includes(f.id)) for (const e of [0, 1]) if (f.ends[e]) for (let j = 0; j < 3; j++) { const u = (e ? 1 : -1) * (W + 0.8), n = 0.2 + j * 1.3; put('bollard', u, n + 0.6); solid(u, n + 0.6, 0.15, 0.95, 0.15, 'pole'); }
  }
}
