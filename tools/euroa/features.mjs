// Roads and farm dams for the game: node features.mjs src/euroa-data.ts
import { readFileSync, writeFileSync } from 'node:fs'; import { world } from './proj.mjs';
const R = 1060, feats = (f) => JSON.parse(readFileSync(f, 'utf8')).features, r1 = (v) => Math.round(v * 10) / 10, dist = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]); };
const thin = (p, e) => { if (p.length < 3) return p; let m = 0, k = 0; for (let i = 1; i < p.length - 1; i++) { const d = dist(p[i], p[0], p[p.length - 1]); if (d > m) { m = d; k = i; } } return m > e ? [...thin(p.slice(0, k + 1), e).slice(0, -1), ...thin(p.slice(k), e)] : [p[0], p[p.length - 1]]; };
let list = feats('road.json').flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map((g) => ({ k: `${f.properties.class_code}|${f.properties.road_seal}`, p: g.map((q) => world(...q)) })));
for (let again = true; again;) { again = false; out: for (let i = 0; i < list.length; i++) for (let j = 0; j < list.length; j++) { if (i === j || list[i].k !== list[j].k) continue; const a = list[i].p, b = list[j].p, near = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]) < 1; let q = null; if (near(a.at(-1), b[0])) q = [...a, ...b.slice(1)]; else if (near(a.at(-1), b.at(-1))) q = [...a, ...b.slice(0, -1).reverse()]; else if (near(a[0], b[0])) q = [...a.slice().reverse(), ...b.slice(1)]; if (q) { list[i].p = q; list.splice(j, 1); again = true; break out; } } }
const runs = list.flatMap(({ k, p }) => { const out = []; let c = []; for (const q of p) { if (Math.max(Math.abs(q[0]), Math.abs(q[1])) < R) c.push(q); else { if (c.length > 1) out.push(c); c = []; } } if (c.length > 1) out.push(c); return out.map((c) => ({ k, p: thin(c, 1).map((q) => q.map(r1)) })); });
const dams = feats('water.json').flatMap((f) => f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((c) => c[0]) : [f.geometry.coordinates[0]]).map((g) => g.map((q) => world(...q))).filter((p) => p.every(([x, z]) => Math.abs(x) < 1010 && Math.abs(z) < 1010)).map((p) => thin(p.slice(0, -1), 0.4).map((q) => q.map(r1)));
console.log(runs.map((r) => [r.k, r.p.length, r.p[0], r.p.at(-1)].join(' ')), dams.length);
writeFileSync(process.argv[2], `import type { P2 } from './maps';

// Farmland near Euroa, Victoria. Written by tools/euroa/features.mjs; see the README there.
// Roads and farm dams: Vicmap Transport and Vicmap Hydro, © State of Victoria (Department of Transport and Planning), CC BY 4.0.
// The survey gives centre lines and no widths, so widths are estimates.

/** Road centre lines, x east and z south in metres */
export const ROADS: { pts: P2[]; width: number; paved: boolean }[] = [
${runs.map((r) => `  { width: 3.6, paved: false, pts: ${JSON.stringify(r.p)} },`).join('\n')}
];
/** Edges of the farm dams. The ground inside each is level, 0.15 m under the water. */
export const DAMS: P2[][] = [
${dams.map((d) => `  ${JSON.stringify(d)},`).join('\n')}
];
`);
