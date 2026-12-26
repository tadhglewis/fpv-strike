import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/city.ts';
import { deckHeight, KERB } from '../src/city-ground.ts';
import { ColliderGrid } from '../src/kit.ts';
import { BRIDGES, cityPlan, footprints, kerb, quarterAt, RIVER, STREETS, within } from '../src/maps-city.ts';
import { MAPS, type P2 } from '../src/maps.ts';
import { Terrain } from '../src/terrain.ts';

const plan = cityPlan(MAPS.downtown)!, boxes = plan.buildings.flatMap((b) => footprints(b).map((f) => ({ ...f, id: b.id })));
/** Points on the edge of a box, about every metre and a half */
const rimOf = (f: { x: number; z: number; yaw: number; w: number; d: number }, shrink = 0.05): P2[] => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw), o: P2[] = [], w = f.w / 2 - shrink, d = f.d / 2 - shrink, put = (u: number, v: number) => o.push([f.x + u * c + v * s, f.z - u * s + v * c]); for (let t = -1; t <= 1.001; t += 2 / Math.ceil(f.w / 1.5)) { put(t * w, d); put(t * w, -d); } for (let t = -1; t <= 1.001; t += 2 / Math.ceil(f.d / 1.5)) { put(w, t * d); put(-w, t * d); } return o; };
const off = (p: P2[], x: number, z: number) => { let d = 1e9; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1))); d = Math.min(d, Math.hypot(x - a[0] - u * t, z - a[1] - v * t)); } return d; };

test('no building of the city stands on a street, in the river or in another building', () => {
  const near = new Map<number, typeof boxes>(), key = (x: number, z: number) => Math.floor(z / 60) * 1000 + Math.floor(x / 60); let road = 0, wet = 0, two = 0;
  for (const f of boxes) { for (const [x, z] of rimOf(f)) { if (kerb(x, z).d < 0) { road++; break; } } for (const [x, z] of rimOf(f)) if (Math.abs(z - 100) < 200 && within(RIVER.banks, x, z)) { wet++; break; } (near.get(key(f.x, f.z)) ?? near.set(key(f.x, f.z), []).get(key(f.x, f.z))!).push(f); }
  for (const f of boxes) { const rim = rimOf(f, 0.2); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const g of near.get(key(f.x + i * 60, f.z + j * 60)) ?? []) { if (g.id === f.id) continue; const c = Math.cos(g.yaw), s = Math.sin(g.yaw); if (rim.some(([x, z]) => { const u = x - g.x, v = z - g.z; return Math.abs(u * c - v * s) < g.w / 2 - 0.1 && Math.abs(u * s + v * c) < g.d / 2 - 0.1; })) two++; } }
  assert.deepEqual({ road, wet, two }, { road: 0, wet: 0, two: 0 });
});

test('every street joins the road in from the works, and bends are wide enough to drive', () => {
  const link: number[][] = STREETS.map(() => []), join = (i: number, j: number) => { link[i].push(j); link[j].push(i); };
  STREETS.forEach((s, i) => STREETS.forEach((o, j) => { if (i !== j && [s.pts[0], s.pts[s.pts.length - 1]].some((e) => off(o.pts, ...e) < o.w / 2)) join(i, j); else if (i < j && s.rank && o.rank && s.pts.some((p) => off(o.pts, ...p) < 4)) join(i, j); }));
  const seen = new Set([0]), todo = [0]; while (todo.length) for (const j of link[todo.pop()!]) if (!seen.has(j)) { seen.add(j); todo.push(j); } assert.equal(seen.size, STREETS.length);
  assert.equal(STREETS[0].id, 'Works road'); const z = STREETS[0].pts.map((p) => p[1]); assert.ok(Math.max(...z) > 1050 && Math.min(...z) < -1050);
  for (const s of STREETS) if (s.rank === 2) { assert.ok(s.w >= 11 && s.w <= 15); let turn = 0; for (let i = 1; i < s.pts.length - 1; i++) { const [a, b, c] = [s.pts[i - 1], s.pts[i], s.pts[i + 1]], t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]))); turn = Math.max(turn, t / ((Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])) / 2)); } assert.ok(1 / turn > 20, `${s.id} turns with a radius of ${(1 / turn).toFixed(0)} m`); }
});

test('the city is as dense and as crooked as a real one', () => {
  const at = new Map<number, P2[]>(), k = (x: number, z: number) => Math.floor(z / 70) * 1000 + Math.floor(x / 70); for (const f of boxes) (at.get(k(f.x, f.z)) ?? at.set(k(f.x, f.z), []).get(k(f.x, f.z))!).push([f.x, f.z]);
  let land = 0; for (let x = -1010; x < 1024; x += 20) for (let z = -1010; z < 1024; z += 20) { let hit = false; for (let j = -1; j <= 1 && !hit; j++) for (let i = -1; i <= 1 && !hit; i++) hit = (at.get(k(x + i * 70, z + j * 70)) ?? []).some((p) => Math.hypot(p[0] - x, p[1] - z) < 70); if (hit) land += 400; }
  const cover = boxes.reduce((n, f) => n + f.w * f.d, 0) / land, per = plan.buildings.length / (land / 1e6), bins = new Array(18).fill(0); let all = 0; for (const s of STREETS) for (let i = 1; i < s.pts.length; i++) { const u = s.pts[i][0] - s.pts[i - 1][0], v = s.pts[i][1] - s.pts[i - 1][1], l = Math.hypot(u, v); bins[Math.floor(((Math.atan2(v, u) * 180 / Math.PI + 360) % 180) / 10) % 18] += l; all += l; }
  bins.sort((a, b) => b - a); assert.ok(cover > 0.18 && cover < 0.4, `cover ${cover.toFixed(2)}`); assert.ok(per > 800, `${per.toFixed(0)} buildings per km2`); assert.ok((bins[0] + bins[1]) / all < 0.35); assert.ok(new Set(plan.buildings.map((b) => b.quarter)).size >= 6); assert.ok(plan.buildings.filter((b) => b.h > 80).length >= 8);
});

test('the ground is level, bridges carry the road over the river, and walls stand where they are drawn', () => {
  const t = new Terrain(MAPS.downtown), grid = new ColliderGrid(), city = new City(t, grid);
  assert.ok(BRIDGES.length >= 5); for (const b of BRIDGES) { assert.ok(Math.abs(t.height(b.x, b.z) - 0.02) < 0.01); assert.ok(t.bed(b.x, b.z) < RIVER.water); for (let u = -b.L / 2 - 14; u <= b.L / 2 + 14; u += 1) { const x = b.x + Math.sin(b.yaw) * u, z = b.z + Math.cos(b.yaw) * u; assert.ok(t.height(x, z) > -0.3, `hole in the road at a bridge, ${x.toFixed(0)}, ${z.toFixed(0)}, ${t.height(x, z).toFixed(1)}`); } }
  for (const s of STREETS) for (const p of s.pts) if (Math.max(Math.abs(p[0]), Math.abs(p[1])) < 1000 && deckHeight(...p) === null) assert.ok(Math.abs(t.height(...p)) < KERB, `${s.id} is not level at ${p}`);
  // Every building stops a drone from the front and from above, and nothing stands in the carriageway up to 5 m
  for (const b of city.plan.buildings) for (const f of footprints(b)) { const R = Math.hypot(f.w, f.d); assert.ok(grid.blocked([f.x + Math.sin(f.yaw) * R, 1.5, f.z + Math.cos(f.yaw) * R], [f.x, 1.5, f.z]) && grid.blocked([f.x, 400, f.z], [f.x + 0.01, 0.5, f.z]), `a drone can fly into building ${b.id}`); }
  for (const s of STREETS) for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1], b = s.pts[i]; if (Math.max(...a.map(Math.abs), ...b.map(Math.abs)) > 1000) continue; assert.ok(!grid.blocked([a[0], 2, a[1]], [b[0], 2, b[1]]), `something stands on ${s.id} near ${b.map(Math.round)}`); }
  assert.ok(quarterAt(0, 1050) === null);
});

test('no plot has both a modelled house and one made from parts', async () => {
  const { HOUSES, KITTED } = await import('../src/maps-city.ts'); assert.ok(HOUSES.length && KITTED.fronts.length > 5000); for (const h of HOUSES) { assert.ok(!KITTED.ids.has(h.id), `plot ${h.id} is built twice`); assert.ok(!KITTED.fronts.some((f) => f.id === h.id), `plot ${h.id} is built twice`); }
});

test('no parked car, lamp or tree stands where a mission sends its vehicles', async () => {
  const { KITTED, TREES } = await import('../src/maps-city.ts'), { MISSIONS } = await import('../src/missions.ts'); const bad = new Set<string>();
  const all = [...KITTED.solids.map((q) => ({ ...q })), ...TREES.map((t) => ({ x: t.x, z: t.z, yaw: 0, w: t.s, d: t.s, what: 'tree' }))], squares = new Map<string, typeof all>(); for (const o of all) { const k = `${Math.floor(o.x / 20)},${Math.floor(o.z / 20)}`; (squares.get(k) ?? squares.set(k, []).get(k)!).push(o); }
  const check = (id: string, x: number, z: number, room: number) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of squares.get(`${Math.floor(x / 20) + i},${Math.floor(z / 20) + j}`) ?? []) { const a = x - o.x, b = z - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw); if (Math.hypot(Math.max(0, Math.abs(a * c - b * s) - o.w / 2), Math.max(0, Math.abs(a * s + b * c) - o.d / 2)) < room) bad.add(`${id}: ${o.what} ${o.x.toFixed(0)},${o.z.toFixed(0)}`); } };
  for (const m of MISSIONS) { if (!MAPS[m.map]?.city) continue; for (const u of m.units) { if (!u.route) check(m.id, u.x, u.z, 1.8); const p = u.track?.pts ?? []; for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); for (let t = 0; t < L; t += 2) check(m.id, p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t / L, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t / L, 1.4); } } for (const q of m.squads ?? []) check(m.id, q.x, q.z, 0.8);
    for (const o of (m.stages ?? []).flatMap((q) => q.order ?? [])) { const p = [...o.via ?? [], o.to].filter((q) => typeof q !== 'string'); for (let i = 1; i < p.length; i++) for (let k = 0; k <= 200; k++) check(`${m.id} on foot`, p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / 200, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / 200, 0.35); } }
  assert.deepEqual([...bad].slice(0, 12), []);
});

test('cars are closed shells that face outwards, and a modelled house keeps its whole plot off the street', async () => {
  const { cityProps } = await import('../src/city-props.ts'), { cityUniforms } = await import('../src/city-facade.ts'), { HOUSES } = await import('../src/maps-city.ts');
  const { meshes } = cityProps({ ...plan, props: [{ id: 'saloon', x: 0, z: 0, yaw: 0, s: 1, tint: 0 }] }, cityUniforms(), () => 0, 0, 1);
  for (const m of meshes) { const p = m.im.geometry.getAttribute('position'); let vol = 0; for (let i = 0; i < p.count; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k) - 0.7, p.getZ(i + k)]); vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } assert.ok(vol > 0, 'a part of the car is inside out'); }
  for (const h of HOUSES) { const [u0, u1, v0, v1] = h.house === 'family' ? [-7.1, 8.95, -4.6, 10.4] : [-5, 5, -5.5, 5.4], c = Math.cos(h.yaw), s = Math.sin(h.yaw); for (let u = u0; u <= u1; u += 0.5) for (let v = v0; v <= v1; v += 0.5) { const k = kerb(h.x + u * c + v * s, h.z - u * s + v * c); assert.ok(k.d >= k.walk - 0.2, `${h.house} stands on the street at ${u}, ${v}`); } }
});
