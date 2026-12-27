import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AFTER, BEFORE, Best, BITS, Clip, Director, Frames, hit, KEEP, LENS, LIMIT, MARKS, pose, RATE, rate, SECONDS, SLOTS, tape, Timeline, type Hit, type Solid, type View } from '../src/replay.ts';
import { DRONE, SHOTS, Stage, Walls } from '../src/replay-stage.ts';
import { buildStatics } from '../src/buildings.ts';
import { Destruction } from '../src/destruction.ts';
import type { Game } from '../src/game.ts';
import type { Vec3 } from '../src/physics.ts';
import type { World } from '../src/world.ts';
import { battle } from './battle.ts';

const near = (a: ArrayLike<number>, b: ArrayLike<number>, e: number, what = '') => { for (let i = 0; i < b.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= e, `${what} ${[...Array.from(a)]} against ${[...Array.from(b)]}`); };

// ------------------------------------------------------------ the tape
test('the tape keeps the last twelve seconds and no more', () => {
  const F = tape(); for (let i = 0; i < RATE * 40; i++) { F.begin(i / RATE); F.put(5, i, 0, 0, 0, 0, 0, 1); }
  assert.ok(Math.abs(F.to - F.from - SECONDS) < 0.1, `${F.to - F.from}`); const P = pose(); assert.ok(F.pose(5, 39, P)); near(P.p, [39 * RATE, 0, 0], 0.01); assert.equal(F.pose(6, 39, P), false, 'nothing was there');
});
test('between samples things follow a smooth curve and turn evenly', () => {
  const F = tape(), at = (t: number) => [Math.cos(t * 3) * 5, t * 4, Math.sin(t * 3) * 5], q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = pose(); for (let i = 0; i < 60; i++) { const t = i / RATE, p = at(t); q.setFromAxisAngle(Y, t * 5); F.begin(t); F.put(0, p[0], p[1], p[2], q.x, q.y, q.z, q.w, 7, 8, 9, 10); }
  for (let t = 0.2; t < 1.7; t += 0.013) { assert.ok(F.pose(0, t, P)); near(P.p, at(t), 0.004, `t ${t}`); q.setFromAxisAngle(Y, t * 5); assert.ok(Math.abs(q.x * P.q[0] + q.y * P.q[1] + q.z * P.q[2] + q.w * P.q[3]) > 0.99995); } assert.deepEqual([...P.aux], [7, 8, 9, 10]);
});
test('something put elsewhere is not flown there, and something about to vanish carries on', () => {
  const F = tape(), P = pose(); for (let i = 0; i < 10; i++) { F.begin(i / RATE); F.put(0, i < 5 ? i : i + 500, 0, 0, 0, 0, 0, 1); if (i < 6) F.put(1, i * 10, 0, 0, 0, 0, 0, 1); }
  F.pose(0, 4.5 / RATE, P); assert.ok(P.p[0] < 6, `${P.p[0]}`); assert.ok(F.pose(1, 5.5 / RATE, P)); near(P.p, [55, 0, 0], 0.01); assert.equal(F.pose(1, 6.1 / RATE, P), false);
});
test('loose pieces and effects come back once each, in time', () => {
  const F = tape(); for (let i = 0; i < 30; i++) { F.begin(i / RATE); for (let k = 0; k < 20; k++) F.bit(k * 3, i, k, 0, 0, 0, 0, 1, 0.5, 0.2, 0.1); F.mark(i / RATE, 4, i); }
  const got: number[][] = []; F.pieces(10.5 / RATE, (key, p, _q, s) => got.push([key, p[0], p[1], s[0]])); assert.equal(got.length, 20); near(got[3], [9, 10.5, 3, 0.5], 0.011); const m: number[] = []; for (let t = 0; t < 1; t += 0.007) F.between(t, t + 0.007, (_k, A, o) => m.push(A[o])); assert.deepEqual(m, [...m].sort((a, b) => a - b)); assert.equal(new Set(m).size, m.length); assert.equal(m.length, 29);
});
test('memory is all set aside at the start and stays under its limit', () => {
  const S = new Stage(), was = S.bytes; assert.ok(was < LIMIT, `${was}`); assert.equal(LIMIT, 12e6); const F = S.tape; for (let i = 0; i < 900; i++) { F.begin(i / RATE); for (let k = 0; k < SLOTS; k++) F.put(k, k, i, 0, 0, 0, 0, 1); for (let k = 0; k < 900; k++) F.bit(k, 0, i, 0, 0, 0, 0, 1, 1, 1, 1); for (let k = 0; k < 40; k++) F.mark(i / RATE, 1); }
  for (const c of [S.best.room(9)!]) c.frames.take(F, 20, 20 + BEFORE + AFTER); assert.equal(S.bytes, was); assert.ok(BITS > 0 && MARKS > 0);
});
test('a kept hit survives the tape running on', () => {
  const F = tape(), c = new Clip().frames, P = pose(); const run = (a: number, b: number) => { for (let i = a; i < b; i++) { F.begin(i / RATE); F.put(0, i / RATE, 0, 0, 0, 0, 0, 1); F.bit(9, i / RATE, 0, 0, 0, 0, 0, 1, 1, 1, 1); F.mark(i / RATE, 2, i); } }; run(0, 600); c.take(F, 12, 12 + BEFORE + AFTER); run(600, 1500);
  for (let t = 12; t < 17.3; t += 0.21) { assert.ok(c.pose(0, t, P)); near(P.p, [t, 0, 0], 0.01); let n = 0; c.pieces(t, (_k, p) => { n++; near(p, [t], 0.02); }); assert.equal(n, 1); } let n = 0; c.between(12, 17, () => n++); assert.ok(Math.abs(n - 150) < 2);
});

// ------------------------------------------------------------ how good
const H = (o: Partial<Hit>): Hit => ({ ...hit(), ...o });
test('better hits score better', () => {
  const base = H({ worth: 150, vehicles: 1, speed: 15 }), s = rate(base); assert.ok(s > 0); assert.equal(rate(H({ speed: 40, far: 900 })), 0, 'a miss is not worth keeping');
  for (const more of [{ worth: 500 }, { speed: 35 }, { far: 800 }, { gap: 1.2 }, { moving: 10 }, { fell: 200 }, { men: 4 }] as Partial<Hit>[]) assert.ok(rate({ ...base, ...more }) > s * 1.05, JSON.stringify(more)); assert.equal(rate({ ...base, spoilt: true }), 0);
  assert.ok(rate(H({ how: 'gap', pts: 250, gap: 1.5 })) > rate(H({ how: 'gap', pts: 250 }))); assert.ok(rate(H({ how: 'gate', gap: 2, speed: 20 })) > rate(H({ how: 'gate', speed: 5 })));
});
test('only the best few are kept', () => { const B = new Best(); for (const s of [5, 1, 9, 3, 7, 2]) { const c = B.room(s); if (c) c.score = s; } assert.equal(KEEP, 3); assert.deepEqual(B.list.map((c) => c.score), [9, 7, 5]); });

// ------------------------------------------------------------ time and camera
test('a replay takes about five seconds, slowest at the hit, and never runs backwards', () => {
  for (const big of [false, true]) { const L = new Timeline(BEFORE, AFTER, big); assert.ok(L.length > 4 && L.length < 6, `${L.length}`); let was = L.at(0), slow = 9, at = 0; const shots: string[] = []; for (let s = 1 / 60; s < L.length; s += 1 / 60) { const u = L.at(s), v = (u - was) * 60; assert.ok(v >= 0); if (v < slow - 0.01) { slow = v; at = u; } was = u; const k = L.shot(u); if (k !== shots.at(-1)) shots.push(k); } assert.ok(slow < 0.3 && Math.abs(at) < 0.4, `${slow} at ${at}`); assert.deepEqual(shots, ['chase', 'side', 'orbit']); }
  const S = new Timeline(1, 0.6); assert.ok(S.first >= -1 && S.last <= 0.6);
});
/** Fly the camera through a whole replay and call back for every frame */
function film(d: Director, L: Timeline, each: (v: View, u: number) => void) { let was = '', t = 0; const out: View = { p: [0, 0, 0], look: [0, 0, 0], fov: 50, shot: 'chase' }; for (let s = 0; s <= L.length; s += 1 / 60) { const u = L.at(s), k = L.shot(u); t = k === was ? t + 1 / 60 : 0; was = k; each(d.frame(k, u, t, 1 / 60, out), u); } }
test('the camera stays out of the ground and the walls, whatever is round the target', () => {
  // A target in a narrow yard, one in a corner and one behind a hill
  const box = (x: number, z: number, w: number, h: number, d: number) => ({ x, z, w, h, d }), scenes = [[box(-3, 0, 0.4, 8, 30), box(3, 0, 0.4, 8, 30), box(0, -8, 6, 8, 0.4)], [box(4, 0, 0.5, 12, 40), box(0, 4, 40, 12, 0.5)], []];
  scenes.forEach((B, n) => {
    const ground = (x: number, z: number) => (n === 2 ? 6 * Math.exp(-((x - 7) ** 2 + z * z) / 30) : 0), hits = (p: ArrayLike<number>, r: number) => p[1] - r < ground(p[0], p[2]) || B.some((b) => Math.abs(p[0] - b.x) < b.w / 2 + r && Math.abs(p[2] - b.z) < b.d / 2 + r && p[1] - r < b.h), clear = (a: ArrayLike<number>, b: ArrayLike<number>) => { for (let i = 1; i <= 200; i++) if (hits([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * i / 200), 0.01)) return (i - 1) / 200; return 1; }, solid: Solid = { ground, hits, clear };
    const path = (u: number, o: Vec3) => { if (u > 0) return false; o[0] = 0; o[1] = 1 + ground(0, 0) - u * 6; o[2] = -u * 14 * (n === 0 ? 0.6 : -0.6); return true; }; let frames = 0; film(new Director(solid, path, [0, 1 + ground(0, 0), 0], 3.2), new Timeline(BEFORE, AFTER), (v, u) => { frames++; assert.ok(!hits(v.p, LENS * 0.85), `scene ${n} ${v.shot} at ${u.toFixed(2)}: ${v.p}`); assert.ok(v.p.every(Number.isFinite) && v.look.every(Number.isFinite)); }); assert.ok(frames > 200);
  });
});

test('it does not stand right behind a pole', () => {
  const pole = [Math.sin(1.15) * 14, Math.cos(1.15) * 14], hits = (p: ArrayLike<number>, r: number) => p[1] - r < 0 || (Math.hypot(p[0] - pole[0], p[2] - pole[1]) < 0.3 + r && p[1] < 9), clear = (a: ArrayLike<number>, b: ArrayLike<number>) => { for (let i = 1; i <= 300; i++) if (hits([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * i / 300), 0)) return (i - 1) / 300; return 1; };
  const path = (u: number, o: Vec3) => { if (u > 0) return false; o[0] = 0; o[1] = 1 - u * 5; o[2] = -u * 20; return true; }; film(new Director({ ground: () => 0, hits, clear }, path, [0, 1, 0], 3.2), new Timeline(BEFORE, AFTER), (v) => { if (v.shot !== 'side') return; const d = Math.hypot(v.p[0] - pole[0], v.p[2] - pole[1]), a = Math.atan2(-v.p[0], -v.p[2]) - Math.atan2(pole[0] - v.p[0], pole[1] - v.p[2]); assert.ok(d > 7 || Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > 0.4, `${d} m, ${a}`); });
});

// ------------------------------------------------------------ in the real game
/** A map with buildings that can come down: the test world only has their boxes */
const built = new WeakSet<World>();
function build(w: World) {
  if (built.has(w)) return; built.add(w); const st = buildStatics(w.terrain, w.terrain.map), same = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6; for (const b of st.kit.boxes) { for (const q of w.grid.near(b.c[0], b.c[2], 0.1)) if (same(q.c, b.c) && same(q.h, b.h)) { w.grid.remove(q); break; } w.grid.add(b); }
  const g = st.kit.build(w.mats); w.scene.add(g); w.destruction = new Destruction(st.kit, g, w.mats, w.grid, w.ground); w.scene.add(w.destruction.group);
}
/** Everything a replay could upset, as one long list */
function state(g: Game) {
  const o: unknown[] = [g.phase, g.phaseT, g.time, g.clock, g.score, g.kills, g.used, g.bombsLeft, g.link, g.video, { ...g.stock }, g.notes.map((n) => n.text), [...g.drone.p], [...g.drone.v], [...g.drone.q], g.fx.shake, g.reaper && [g.reaper.p, g.reaper.aim, g.reaper.left], g.bombs.map((b) => [b.p, b.v, b.mesh.parent?.id]), g.w.dynamic.length, g.w.terrain.scorch.map((v) => v.toArray())];
  const tree = (x: THREE.Object3D) => x.traverse((n) => { const m = n as THREE.Mesh; o.push([n.id, n.parent?.id, n.visible, n.position.toArray(), n.quaternion.toArray(), n.scale.toArray(), m.isMesh && [(m.material as THREE.Material).uuid, m.geometry.uuid]]); }); const vehicle = (x: THREE.Object3D) => { tree(x); x.traverse((n) => { const m = n as THREE.Mesh; if (m.morphTargetInfluences) o.push(m.morphTargetInfluences.map((v) => Math.round(v * 1e6) / 1e6 % 1)); }); };
  for (const u of g.units) { o.push([u.hp, u.alive, [...u.pos], u.yaw, u.speed, u.crew, u.troops, u.driver?.prog, u.driver?.odo]); vehicle(u.group); if (u.model.turret) vehicle(u.model.turret); } for (const s of g.squad) o.push([[...s.pos], s.yaw, s.alive, s.down, s.alert, s.supp, s.body.pose, s.body.busy, s.body.pitch, s.body.tube, s.root.position.toArray(), s.root.quaternion.toArray(), s.root.visible, s.body.rifle.visible, s.dropped?.visible]);
  const D = g.w.destruction; if (D) { D.group.traverse((x) => { const m = x as THREE.InstancedMesh; o.push([x.visible, m.isInstancedMesh ? [m.count, sum(m.instanceMatrix.array)] : m.isMesh && sum(m.geometry.getAttribute('position').array)]); }); for (const s of D.sites) o.push(s.nodes.length, s.nodes.filter((n) => n.dead).length); const seen = new Set<unknown>(); for (const n of D.sites[0].nodes) if (n.mesh && !n.block && !seen.has(n.mesh)) { seen.add(n.mesh); o.push(sum(n.mesh.geometry.getAttribute('position').array)); } } o.push(g.w.forest.felled.map((t) => [t.i, t.fall, t.spin, t.way])); return o;
}
const sum = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s = (s * 31 + Math.fround(a[i]) * 1024) % 1e9; return s; };
/** Sounds and effects that only count how often they were asked for */
const counting = () => { const n = { calls: 0 }; return { n, it: new Proxy({ shake: 0, wind: [0, 0, 0], burning: [] } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => { n.calls++; }) }) }; };

/** Play a kept hit from start to end, checking the camera on the way */
function show(S: Stage, g: Game, c: Clip, each: (u: number) => void = () => undefined) {
  const cam = new THREE.PerspectiveCamera(50, 1.6, 0.05, 9000), before = state(g); assert.ok(S.begin(c)); let s = 0, n = 0; const T = c.hit.t, down = (S as unknown as { fallen(t: number): never[] }).fallen(T - 0.5), solid = new Walls(g.w, down), shots = new Set<string>();
  while (!S.done && s < 9) { S.step(1 / 60); const v = S.shoot(cam, 1 / 60); s += 1 / 60; n++; shots.add(v.shot); assert.ok(!solid.hits(v.p, LENS * 0.85), `${v.shot} at ${s.toFixed(2)} s: ${v.p.map((x) => x.toFixed(1))}, ground ${g.w.ground(v.p[0], v.p[2]).toFixed(1)}`); each((S as unknown as { u: number }).u); }
  const same = (when: string) => { const after = state(g); assert.equal(after.length, before.length); for (let i = 0; i < before.length; i++) assert.deepEqual(after[i], before[i], `state ${i}, ${when}`); }; assert.ok(s > 2 && s < 6.2, `${s} s`); S.end(); same('at the end');
  for (const stop of [0, 1.2, 3]) { assert.ok(S.begin(c)); for (let t = 0; t < stop; t += 1 / 60) { S.step(1 / 60); S.shoot(cam, 1 / 60); } S.end(); same(`skipped after ${stop} s`); } return { shots, n };
}
/** A target nobody gets near, so the mission goes on */
const REST = { kind: 'howitzer' as const, x: -500, z: -500, primary: true };
const fresh = (g: Game) => { build(g.w); const S = new Stage(); S.open(g.w, g.fx); S.attach(g); return S; };
/** Hold the drone on a line to p at v metres a second until it goes off */
function dive(g: Game, run: (s: number, f?: () => void) => void, p: Vec3, from: Vec3, v: number, max = 8) { g.launch('strike'); const d = g.drone, L = Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]); d.p = [...from]; d.armed = true; g.flightT = 5; g.infinite = true; const aim = () => { d.crashed = false; d.v = [0, 1, 2].map((i) => (p[i] - from[i]) / L * v) as Vec3; }; aim(); run(max, () => { if (g.phase === 'fly') aim(); }); }

test('a strike on a moving truck is kept, shown again, and changes nothing', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'truck', x: 0, z: 0, route: { road: 0, from: 0.4, to: 0.7, speed: 9 } }, { kind: 'tank', x: 200, z: 150 }, REST], [{ x: 206, z: 152, n: 4, r: 4 }]), S = fresh(g), snd = counting(); g.snd = snd.it as never;
  run(4); const u = g.units[0]; assert.ok(u.speed > 3, `${u.speed}`); g.launch('strike'); const d = g.drone; d.armed = true; g.flightT = 5; const s0 = Math.sin(u.yaw), c0 = Math.cos(u.yaw); d.p = [u.pos[0] + c0 * 40, u.pos[1] + 14, u.pos[2] - s0 * 40]; run(6, () => { if (g.phase !== 'fly') return; const p = u.centre, l = Math.hypot(...p.map((v, i) => v - d.p[i])); d.v = p.map((v, i) => (v - d.p[i]) / l * 24) as Vec3; });
  assert.ok(!u.alive); const c = S.best.list[0]; assert.ok(c, 'kept'); assert.equal(S.fresh, c); assert.equal(c.hit.how, 'strike'); assert.equal(c.hit.by, DRONE); assert.equal(c.hit.vehicles, 1); assert.ok(c.hit.worth >= 150); assert.ok(c.hit.moving > 3, `${c.hit.moving}`); assert.ok(c.hit.speed > 15, `${c.hit.speed}`);
  const burnt = (u.model.group.getObjectByProperty('isMesh', true) as THREE.Mesh).material, calls = snd.n.calls, at: Vec3 = [...u.pos]; let clean = false, moved = 0, charred = false; const r = show(S, g, c, (t) => { const m = (u.model.group.getObjectByProperty('isMesh', true) as THREE.Mesh).material; if (t < -0.05) { clean ||= m !== burnt; moved = Math.max(moved, Math.hypot(u.group.position.x - at[0], u.group.position.z - at[2])); } if (t > 0.1) charred ||= m === burnt; });
  assert.deepEqual([...r.shots], ['chase', 'side', 'orbit']); assert.ok(clean, 'it is whole before the hit'); assert.ok(charred, 'and burnt after it'); assert.ok(moved > 3, `it was driving: ${moved}`); assert.equal(snd.n.calls, calls, 'no sound was asked for'); assert.equal(S.fresh, null); assert.ok(S.bytes < LIMIT); g.dispose();
});
test('a tank loses its turret again, and gets it back where it lay', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'tank', x: 200, z: 150 }, REST], [{ x: 204, z: 152, n: 5, r: 3 }]), S = fresh(g), u = g.units[0]; run(2); dive(g, run, [200, u.pos[1] + 2, 150], [200, u.pos[1] + 42, 160], 26, 5); assert.ok(!u.alive); assert.equal(u.model.turret!.parent, g.w.scene);
  const c = S.best.list[0]; assert.ok(c.hit.men > 0, `${c.hit.men} men`); let on = false, off = false, up = 0, stood = 0; const men = g.squad.filter((s) => s.out); show(S, g, c, (t) => { if (t < 0) on = u.model.turret!.parent === u.group; else { off = u.model.turret!.parent === g.w.scene; up = Math.max(up, u.model.turret!.position.y - u.pos[1]); } if (t < -0.2) stood = men.filter((s) => !s.body.pose.startsWith('limp')).length; }); assert.ok(on && off && up > 3, `${on} ${off} ${up}`); assert.equal(stood, men.length); g.dispose();
});
test('a bomb from the dropper and a missile from the Reaper are both followed in', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150 }, { kind: 'fueltank', x: 400, z: 300 }, REST], []), S = fresh(g); run(1); g.launch('dropper'); const d = g.drone, y = g.units[0].pos[1]; d.armed = true; g.flightT = 5; const hang = () => { d.p = [200, y + 35, 150]; d.v = [0, 0, 0]; d.crashed = false; }; hang(); run(0.5, hang); g.fire(); run(6, hang);
  let c = S.best.list[0]; assert.equal(c?.hit.how, 'drop'); assert.ok(c.hit.by >= SHOTS && c.hit.far > 25, `${c.hit.far}`); assert.ok(show(S, g, c).shots.has('chase')); g.drone.crashed = true; run(8, () => { if (g.phase === 'fly') g.drone.crashed = true; else if (g.phase === 'review') g.next(); }); assert.equal(g.phase, 'pick');
  g.launch('reaper'); const R = g.reaper!; const look = () => { if (g.reaper) { R.aim = [...g.units[1].centre]; R.lock = g.units[1]; } }; look(); run(3, look); g.fire(); run(9, look); assert.ok(!g.units[1].alive); c = S.best.list[0]; assert.equal(c.hit.how, 'shot'); g.leave(); run(0.2); const r = show(S, g, c); assert.ok(r.shots.has('chase') && r.shots.has('orbit')); g.dispose();
});
test('a strafing run is followed in behind the Warthog, and its rounds knock a house about', async () => {
  const { g } = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150 }, REST], [], { drones: { strike: 9, dropper: 9, warthog: 9 }, practice: true }), S = fresh(g), stick = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5, centering: true, events: [], switches: {} }, fly = (s: number, held: boolean) => { for (let i = 0; i < s * 30; i++) g.update(1 / 30, { ...stick, held } as never, { x: 0, y: 1e5, z: 0 } as never); };
  const at = (p: ArrayLike<number>, d: number, h: number) => { const P = g.hog!; P.p = [p[0], p[1] + h, p[2] + d]; P.yaw = P.bank = 0; P.pitch = -Math.atan2(h, d); P.line = P.dir; }; g.launch('warthog'); fly(3, false); const u = g.units[0]; at(u.centre, 220, 70); fly(3, true); assert.ok(!u.alive); fly(3, false);
  const c = S.best.list[0]; assert.equal(c?.hit.how, 'shot'); assert.equal(c.hit.vehicles, 1); assert.ok(c.hit.far > 90, `${c.hit.far}`); g.leaveHog(); fly(0.2, false); const r = show(S, g, c); assert.deepEqual([...r.shots], ['chase', 'side', 'orbit']);
  const D = g.w.destruction!, s = D.sites.filter((q) => q.vol > 20 && q.r < 14).sort((a, b) => a.vol - b.vol)[0], y = g.w.ground(s.at.x, s.at.z) + 1.5; assert.ok(!D.scratched(s.id)); g.phase = 'pick'; g.launch('warthog'); fly(0.1, false); at([s.at.x, y, s.at.z], 200, 70); fly(3, true); fly(2, false); assert.ok(D.scratched(s.id) && D.standing(s.id) < 0.97, `${D.standing(s.id)}`); g.dispose();
});
test('a house stands again before it is hit, and is the same heap afterwards', async () => {
  const { g, run } = await battle('lowlands', [], [], { practice: true }), S = fresh(g), D = g.w.destruction!; run(1); const s = D.sites.filter((q) => q.vol > 20 && q.r < 14).sort((a, b) => a.vol - b.vol)[0]; assert.ok(s, 'a house to hit'); const at: Vec3 = [s.at.x, g.w.ground(s.at.x, s.at.z) + 1.5, s.at.z];
  g.launch('reaper'); const R = g.reaper!, look = () => { if (g.reaper) { R.aim = [...at]; R.lock = null; } }; look(); run(3, look); const whole = s.nodes.reduce((n, x) => n + sum(x.mesh!.geometry.getAttribute('position').array.slice(x.start * 3, (x.start + x.count) * 3)), 0), parts = s.nodes.map((x) => ({ m: x.mesh!, a: x.start * 3, b: (x.start + x.count) * 3 })); g.fire(true); run(16, look); assert.ok(D.standing(s.id) < 0.5, `${D.standing(s.id)}`);
  const c = S.best.list[0]; assert.ok(c?.hit.fell > 20, `${c?.hit.fell}`); const now = () => parts.reduce((n, x) => n + sum(x.m.geometry.getAttribute('position').array.slice(x.a, x.b)), 0), broken = now(); assert.notEqual(broken, whole); let up = 0, chunks = 0; g.leave(); run(0.2); show(S, g, c, (t) => { if (t < -0.1) up = now(); if (t > 1) c.frames.pieces(c.hit.t + t, () => chunks++); }); assert.equal(up, whole, 'it stood whole'); assert.ok(chunks > 100, 'pieces flew'); g.dispose(); assert.ok(g.w.destruction!.standing(s.id) > 0.99);
});
test('trees stand up again and fall once more', async () => {
  const { g, run } = await battle('lowlands', [REST], []), S = fresh(g), F = g.w.forest; run(1); const t = F.trees.find((q) => q.sp !== 5 && q.h > 6 && Math.hypot(q.x, q.z) < 400 && q.fall === undefined)!; assert.ok(t); const u = { ...REST, kind: 'truck' as const, x: t.x + 3, z: t.z, primary: false }; g.dispose();
  const b = await battle('lowlands', [u, REST], []), T = fresh(b.g), G = b.g; b.run(1); G.launch('reaper'); const look = () => { if (G.reaper) { G.reaper.aim = [...G.units[0].centre]; G.reaper.lock = G.units[0]; } }; look(); b.run(3, look); G.fire(true); b.run(15, look); assert.ok(t.fall !== undefined && F.felled.includes(t)); G.leave(); b.run(0.2); void S;
  const c = T.best.list[0]; let stood = false, tipped = 0; show(T, G, c, (s) => { if (s < -0.05) stood = t.fall === undefined; else tipped = Math.max(tipped, t.fall ?? 0); }); assert.ok(stood && tipped > 0.05, `${stood} ${tipped}`); G.dispose();
});
test('a near thing with our own people, a miss and turned off are not offered', async () => {
  const { g, run } = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150, friend: true }, REST], []), S = fresh(g); run(1); const y = g.units[0].pos[1]; dive(g, run, [200, y + 1, 150], [200, y + 30, 185], 20, 6); assert.ok(!g.units[0].alive); assert.equal(S.best.list.length, 0); run(6, () => { if (g.phase === 'review') g.next(); }); dive(g, run, [260, g.w.ground(260, 150), 150], [260, y + 30, 185], 20, 6); assert.equal(S.best.list.length, 0); assert.equal(S.fresh, null); g.dispose();
  const b = await battle('lowlands', [{ kind: 'truck', x: 200, z: 150 }, REST], []), T = fresh(b.g); T.off = true; b.run(1); dive(b.g, b.run, [200, y + 1, 150], [200, y + 30, 185], 20, 6); assert.ok(!b.g.units[0].alive); assert.equal(T.tape.head, 0); assert.equal(T.best.list.length, 0); b.g.dispose();
});
test('on the flying side a trick is kept, with nobody hurt', async () => {
  const { g, run } = await battle('lowlands', [], [], { group: 'roam', practice: true, drones: { freestyle: 1 } as never }), S = new Stage(); S.open(g.w, g.fx); g.launch('freestyle'); S.attach(g); const d = g.drone, y = g.w.ground(200, 150) + 25; let t = 0, done = false; run(9, () => { t += 1 / 30; const a = Math.max(0, Math.min(6.283, (t - 4) * 9)); d.armed = true; d.crashed = false; d.p = [200, y, 220 - t * 12]; d.v = [0, 0, -12]; d.q = [0, 0, Math.sin(a / 2), Math.cos(a / 2)] as never; if (a > 6 && !done) { done = true; g.flying!.style!.add({ name: 'Roll', kind: 'Roll', pts: 100 }); } });
  const c = S.best.list[0]; assert.ok(c, 'a roll was kept'); assert.equal(c.hit.how, 'trick'); assert.equal(c.hit.vehicles + c.hit.men, 0); d.armed = false; show(S, g, c); g.dispose();
});
