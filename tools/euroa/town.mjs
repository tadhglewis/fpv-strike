// Streets, building outlines and back fences round a house in town: ORIGIN=easting,northing node town.mjs src/home-data.ts
// The building nearest the origin is the house itself; its front faces the nearest street.
import { readFileSync, writeFileSync } from 'node:fs'; import { world } from './proj.mjs';
const J = (f) => JSON.parse(readFileSync(f, 'utf8')), r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, R = 1060;
const seg = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))), q = [a[0] + dx * t, a[1] + dz * t]; return [Math.hypot(q[0] - p[0], q[1] - p[1]), q]; };
const area = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2, osm = J('osm.json').elements;
// Roads: OpenStreetMap lines cut at the edge of the map. Widths are typical for each class.
const WIDE = { motorway: 10, motorway_link: 5, secondary: 9, tertiary: 8, residential: 7, unclassified: 6, service: 3.5, track: 3 }, roads = osm.filter((w) => WIDE[w.tags?.highway] && w.geometry).flatMap((w) => { const out = []; let c = []; for (const g of w.geometry) { const p = world(g.lon, g.lat); if (Math.max(Math.abs(p[0]), Math.abs(p[1])) < R) c.push(p.map(r1)); else { if (c.length > 1) out.push(c); c = []; } } if (c.length > 1) out.push(c); return out.map((pts) => ({ width: WIDE[w.tags.highway], paved: !/unpaved|gravel|dirt|ground|earth|grass/.test(w.tags.surface ?? '') && w.tags.highway !== 'track', pts, minor: /service|track/.test(w.tags.highway) })); });
const street = (p) => { let b = [1e9]; for (const r of roads) if (!r.minor) for (let i = 1; i < r.pts.length; i++) { const s = seg(p, r.pts[i - 1], r.pts[i]); if (s[0] < b[0]) b = s; } return b; };
const rect = (p) => { let best = null; p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.5) return; const c = (b[0] - a[0]) / l, s = (b[1] - a[1]) / l, u = p.map((q) => q[0] * c + q[1] * s), v = p.map((q) => -q[0] * s + q[1] * c), [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)], A = (u1 - u0) * (v1 - v0); if (!best || A < best.A) { const m = (u0 + u1) / 2, n = (v0 + v1) / 2; best = { A, r: [m * c - n * s, m * s + n * c, u1 - u0, v1 - v0, -Math.atan2(s, c)] }; } }); return best; };
const all = osm.filter((w) => w.tags?.building && w.geometry).map((w) => { let p = w.geometry.slice(0, -1).map((g) => world(g.lon, g.lat)); if (area(p) < 0) p.reverse(); return p; }).filter((p) => p.every((q) => Math.max(...q.map(Math.abs)) < 1000) && area(p) > 9).map((p) => ({ p, ...rect(p) })).sort((a, b) => Math.hypot(a.r[0], a.r[1]) - Math.hypot(b.r[0], b.r[1]));
// Front: turn each rectangle in quarter steps until its +z side looks at the street
const face = ([x, z, w, d, y]) => { const [, q] = street([x, z]), want = Math.atan2(q[0] - x, q[1] - z); let b = null; for (let k = 0; k < 4; k++) { const a = y + k * Math.PI / 2, e = Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want))); if (!b || e < b.e) b = { e, r: [x, z, k % 2 ? d : w, k % 2 ? w : d, Math.atan2(Math.sin(a), Math.cos(a))] }; } return b.r; };
const home = face(all[0].r), rest = all.slice(1);
// Fences: title boundaries shared by two blocks, so none run along the street
const edges = new Map(); for (const f of J('parcel.json').features) for (const poly of f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) for (const ring of poly) for (let i = 1; i < ring.length; i++) { const a = world(...ring[i - 1]), b = world(...ring[i]); if (Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) > 230 || Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) continue; const k = [a, b].map((q) => q.map(r1).join()).sort().join('|'), e = edges.get(k) ?? edges.set(k, { a, b, ids: new Set() }).get(k); e.ids.add(f.id ?? f.properties.pfi ?? f.properties.prop_pfi); }
const fences = [...edges.values()].filter((e) => e.ids.size > 1).map((e) => [e.a.map(r1), e.b.map(r1)]).filter(([a, b]) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return street(m)[0] > 8 && !all.some((h) => { const u = m[0] - h.r[0], v = m[1] - h.r[1], c = Math.cos(h.r[4]), s = Math.sin(h.r[4]); return Math.abs(u * c - v * s) < h.r[2] / 2 && Math.abs(u * s + v * c) < h.r[3] / 2; }); });
console.log('house', home.map(r2), 'street', street(home).flat().map(r1), 'others', rest.length, 'plain rectangles', rest.filter((h) => area(h.p) / h.A > 0.93).length, 'roads', roads.length, 'fences', fences.length, 'm', Math.round(fences.reduce((s, [a, b]) => s + Math.hypot(a[0] - b[0], a[1] - b[1]), 0)));
writeFileSync(process.argv[2], `import type { P2 } from './maps';

// Streets and buildings round the house, written by tools/euroa/town.mjs. Metres from the middle of the map, x east and z south.
// Streets and outlines: OpenStreetMap contributors, ODbL. Fence lines: Vicmap Property, State of Victoria (Department of Transport and Planning), CC BY 4.0.
// Outlines are mapped; heights, materials and road widths are not, so the game picks those.

/** The house: middle, width along the street, depth, and the turn that points its front at the street */
export const HOME: [number, number, number, number, number] = ${JSON.stringify(home.map(r2))};
/** Every other mapped building: outline, and the rectangle round it */
export const TOWN: { p: P2[]; r: number[] }[] = [
${rest.map((h) => `  { p: ${JSON.stringify(h.p.map((q) => q.map(r1)))}, r: ${JSON.stringify(face(h.r).map(r2))} },`).join('\n')}
];
export const STREETS: { pts: P2[]; width: number; paved: boolean }[] = [
${roads.map(({ width, paved, pts }) => `  ${JSON.stringify({ width, paved, pts })},`).join('\n')}
];
export const FENCES: [P2, P2][] = [
${fences.map((f) => `  ${JSON.stringify(f)},`).join('\n')}
];
`);
