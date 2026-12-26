import test from 'node:test';
import assert from 'node:assert/strict';
import type { P2 } from '../src/maps.ts';
import type { GoalDef, MissionDef, SquadDef, UnitDef } from '../src/missions.ts';

// The tree library asks for a document as it loads its pictures. Only where trees stand matters here.
(globalThis as { document?: unknown }).document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };
const { MAPS, SKIES } = await import('../src/maps.ts'), { GROUPS, linesOf, MISSIONS, sideOf, spokenLines } = await import('../src/missions.ts'), { CAST, MOMENTS, Net, STOCK, voice } = await import('../src/radio.ts'), { Terrain } = await import('../src/terrain.ts'), { Forest } = await import('../src/trees.ts'), { buildStatics } = await import('../src/buildings.ts'), { sphereBox } = await import('../src/kit.ts'), { Land, Path } = await import('../src/driving.ts'), { Director, RESERVE } = await import('../src/objectives.ts'), { bridgeAt, kerb, openGround, RIVER, within } = await import('../src/maps-city.ts');
type Game = import('../src/game.ts').Game;

const { BLOCKS_MISSION } = await import('../src/missions-kesten.ts'), { medalsOf } = await import('../src/progress.ts');
const WAR = [...MISSIONS.filter((m) => sideOf(m) === 'war'), ...(MISSIONS.includes(BLOCKS_MISSION) ? [] : [BLOCKS_MISSION])], each = (name: string, f: (m: MissionDef) => void, list = WAR) => test(name, () => { const bad: string[] = []; for (const m of list) try { f(m); } catch (e) { bad.push(String((e as Error).message)); } assert.deepEqual(bad, []); });
const places = new Map<string, ReturnType<typeof open>>();
function open(id: string) { const t = new Terrain(MAPS[id]), f = new Forest(t, false), st = buildStatics(t, MAPS[id]), solid = st.kit.boxes.filter((b) => b.what !== 'wire'); return { t, trees: f.trees, solid, land: new Land({ terrain: t, grid: { near: () => [] } }) }; }
const place = (id: string) => places.get(id) ?? places.set(id, open(id)).get(id)!;
const along = (id: string, r: NonNullable<UnitDef['route']>, f: number): P2 => { const p = place(id).t.roads[r.road].pts, q = p[Math.round(f * (p.length - 1))]; return [q[0], q[1]]; };
const start = (m: MissionDef, u: UnitDef): P2 => u.route ? along(m.map, u.route, u.route.from) : u.track ? u.track.pts[0] : u.fly ? [u.fly.path[0][0], u.fly.path[0][1]] : [u.x, u.z];
const tagsOf = (m: MissionDef) => new Set([...m.units, ...m.squads].flatMap((x) => [x.tag, 'fly' in x ? x.fly?.drops : undefined].flatMap((t) => t ? [t] : [])).concat('enemy', ...(m.shuffle ? ['real'] : [])));

test('every shelf has something on it, and nothing is named twice', () => {
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length); assert.equal(new Set(GROUPS.map((g) => g.id)).size, GROUPS.length); assert.equal(new Set(MISSIONS.map((m) => m.name)).size, MISSIONS.length);
  for (const m of MISSIONS) assert.ok(GROUPS.some((g) => g.id === m.group), m.id); for (const g of GROUPS) assert.ok(MISSIONS.some((m) => m.group === g.id), g.id);
  assert.ok(GROUPS.filter((g) => g.chapter).length === 5 && WAR.length >= 20); for (const id of ['convoy', 'trench', 'depot', 'armour', 'bird', 'hunt', 'escort', 'patrol', 'line', 'needle', 'reaper', 'range', 'home', 'farm', 'ring']) assert.ok(MISSIONS.some((m) => m.id === id), id);
});
each('words fit where they are shown', (m) => {
  const fit = (s: string | undefined, n: number, what: string) => { if (s !== undefined) assert.ok(s.length <= n && !/\s$|^\s|—/.test(s), `${m.id} ${what} (${s.length}): ${s}`); };
  fit(m.name, 24, 'name'); fit(m.brief, 175, 'brief'); fit(m.hint, 200, 'hint'); fit(m.won, 80, 'won'); for (const l of m.lose ?? []) fit(l.text, 72, 'lose');
  for (const s of m.stages ?? []) { assert.ok((s.radio?.length ?? 0) <= 2, `${m.id} ${s.id} talks too much`); fit(s.limit?.fail, 72, 'fail'); for (const g of s.goals) { fit(g.text, 40, 'goal'); fit(g.mark, 12, 'mark'); } }
});
test('everything said on the radio can be spoken, and is in the list to be recorded', () => {
  const all = spokenLines(), key = (l: { who: string; text: string }) => `${l.who}|${l.text}`, listed = new Set(all.map(key)); assert.equal(listed.size, all.length);
  for (const { who, text } of [...WAR.flatMap(linesOf), ...STOCK]) { assert.ok(listed.has(key({ who, text })), text); assert.ok(who in CAST, who); const n = text.split(/\s+/).length; assert.ok(n >= 3 && n <= 17, `${n} words: ${text}`); assert.match(text, /^[A-Z][A-Za-z' ,.!?-]*[.!?]$/, text); assert.ok(!/\b(APC|HQ|LZ|FPV|MQ)\b/.test(text), text); }
  for (const w of ['hq', 'borova', 'driver', 'sensor'] as const) assert.ok(WAR.flatMap(linesOf).filter((l) => l.who === w).length >= 6, `${w} hardly speaks`);
});
test('one voice at a time: urgent cuts in, stale chatter is dropped, and recordings set the pace', () => {
  const heard: string[] = [], net = new Net((l) => heard.push(l.text)), run = (s: number) => { for (let i = 0; i < s * 20; i++) net.update(0.05); };
  net.say('First thing to say.'); net.say({ who: 'borova', text: 'Small talk.', rank: 'chatter' }); net.update(0.05); assert.deepEqual(heard, ['First thing to say.']); voice.seconds = () => 6; net.say({ who: 'driver', text: 'Contact!', rank: 'urgent' }); net.update(0.05); assert.equal(heard[1], 'Contact!'); run(5.5); assert.equal(net.now?.text, 'Contact!'); run(8); assert.deepEqual(heard, ['First thing to say.', 'Contact!']); assert.ok(!net.busy); voice.seconds = undefined;
});
test('only the player pays for the homes the player hits', () => {
  const run = (homes: MissionDef['homes']) => { const n = { total: 9, hit: 0, lost: 0 }, m = { ...WAR.find((x) => x.id === 'reaper')!, homes, lose: [] }, quiet = new Proxy({}, { get: () => () => {} });
    const g = { mission: m, units: [], squad: [], stock: { strike: 0, dropper: 0, reaper: 2 }, bombs: [], phase: 'fly', reaper: { p: [0, 500, 0] }, drone: { p: [0, 0, 0], v: [0, 0, 0] }, w: { ground: () => 0, homes: () => n }, snd: quiet, score: 0, say() {}, reveal() {} }, d = new Director(g as unknown as Game, [{ id: 'a', goals: [{ kind: 'hold', text: 'Wait', hold: 1e9 }], limit: { s: 1e9 } }]); d.launched();
    const said = new Set<string>(), pass = (s: number) => { for (let i = 0; i < s * 4; i++) { d.update(0.25); if (d.line) said.add(d.line); } }; return { n, d, g, said, pass }; };
  const a = run({ spare: 1 }); a.pass(12); assert.ok(a.said.has(MOMENTS.homes.text), 'no warning first'); a.n.hit = 3; a.n.lost = 1; a.d.struck('theirs'); a.pass(20); assert.deepEqual(a.d.homes, { hit: 0, lost: 0 }); assert.ok(!a.d.state && !a.said.has(MOMENTS.ruin.text));
  a.n.hit = 5; a.d.struck('you'); a.n.lost = 2; a.pass(20); assert.deepEqual(a.d.homes, { hit: 2, lost: 1 }); assert.ok(a.said.has(MOMENTS.ruin.text)); assert.equal(a.d.state, ''); assert.equal(a.g.score, -650, 'two hit, one of them down'); a.n.hit = a.n.lost = 9; a.d.struck('you'); a.pass(20); assert.equal(a.d.state, '', 'every home gone, and still playing'); assert.equal(a.d.cost, -a.g.score);
  const q = run({ spare: 0 }); q.n.hit = q.n.lost = 1; q.d.struck('you'); assert.deepEqual([q.d.homes, q.d.cost], [{ hit: 1, lost: 1 }, 500], 'one that comes down at once is counted as down');
  const b = run({ spare: 0 }); b.n.hit = 9; b.d.struck('you'); b.pass(5); assert.equal(b.d.state, ''); const c = run(undefined); c.n.hit = 9; c.d.struck('you'); c.pass(20); assert.equal(c.d.homes.hit, 0); assert.equal(c.said.size, 0);
});
test('the campaign is one push north, through the city to its towers', () => {
  const chapters = GROUPS.filter((g) => g.chapter), told = (id: string) => MISSIONS.filter((m) => m.group === id).map((m) => [m.brief, m.won, ...linesOf(m).map((l) => l.text)].join(' ')).join(' ');
  for (const id of ['borova', 'ridge', 'kesten', 'finish', 'city']) assert.ok((told(id).match(/Kesten|the city/g) ?? []).length >= 2, `${id} never mentions where this is going`);
  assert.equal(MISSIONS.filter((m) => m.group === 'finish').pop()!.id, 'last'); assert.match(MISSIONS.find((m) => m.id === 'last')!.won!, /road.*Kesten/); assert.equal(chapters.pop()!.id, 'city'); assert.match(MISSIONS.filter((m) => m.group === 'city').pop()!.won!, /Kesten is free/); assert.ok(chapters.every((g) => !/last push/i.test(g.name)));
});
each('campaign missions have a story, a clock for medals and a sky', (m) => { assert.ok(SKIES[m.sky] && MAPS[m.map], m.id); if (GROUPS.find((g) => g.id === m.group)!.chapter) { assert.ok(m.par && m.par >= 60 && m.par <= 600, `${m.id} par`); assert.ok(m.won && m.stages?.length, m.id); } });
each('every tag that is asked for exists', (m) => {
  const tags = tagsOf(m), need = (t: string | undefined, why: string) => { if (t !== undefined) assert.ok(tags.has(t), `${m.id}: no "${t}" for ${why}`); }, spawned = new Set((m.stages ?? []).flatMap((s) => s.spawn ?? []));
  for (const s of m.stages ?? []) { for (const t of [...s.spawn ?? [], ...s.go ?? [], ...s.move ?? []]) need(t, s.id); for (const c of s.chase ?? []) { need(c.tag, 'chase'); need(c.to, 'chase'); } for (const t of s.stop ?? []) need(t, 'stop'); for (const o of s.order ?? []) { need(o.tag, 'order'); if (typeof o.to === 'string') need(o.to, 'order'); } for (const g of s.goals) if (g.kind !== 'demolish') need(g.tag, g.text); }
  for (const l of [...m.lose ?? [], ...(m.stages ?? []).flatMap((s) => s.lose ?? [])]) { need(l.tag, l.text); if (l.tag !== 'enemy' && l.tag !== 'real') { const n = m.units.filter((u) => u.tag === l.tag).length + (l.how === 'killed' || l.how === 'gone' ? m.squads.filter((s) => s.tag === l.tag).reduce((a, s) => a + s.n, 0) : 0); assert.ok(n >= (l.count ?? 1), `${m.id}: ${l.text} can never happen`); } }
  for (const u of m.units) { need(u.ambush?.tag, 'ambush'); if (u.fly?.drops) assert.ok(u.troops && u.fly.path.some((p) => p[3]), `${m.id}: a helicopter with nobody to drop, or nowhere to land`); need(u.fly?.lifts, 'lifts'); } for (const x of [...m.units, ...m.squads]) { if (typeof x.attack === 'string') need(x.attack, 'attack'); if (x.wait) assert.ok(x.tag && (spawned.has(x.tag)), `${m.id}: ${x.tag} never turns up`); }
  for (const s of m.stages ?? []) for (const g of s.goals) if (g.kind === 'demolish') assert.ok(MAPS[m.map].buildings.some((b) => b.tag === g.tag), `${m.id}: no building ${g.tag}`);
});
each('every stage can be reached, and leads somewhere', (m) => {
  const S = m.stages; if (!S) return; assert.equal(new Set(S.map((s) => s.id)).size, S.length); const ids = S.map((s) => s.id), seen = new Set<string>(), todo = [S[0].id];
  while (todo.length) { const id = todo.pop()!; if (id === 'win' || seen.has(id)) continue; assert.ok(ids.includes(id), `${m.id}: no stage ${id}`); seen.add(id); const i = ids.indexOf(id), s = S[i], after = s.next ?? ids[i + 1] ?? 'win'; todo.push(after, ...s.goals.flatMap((g) => g.then ? [g.then] : []), ...(s.limit && !s.limit.fail ? [s.limit.next ?? after] : []), ...(s.lose ?? []).flatMap((l) => l.next ? [l.next] : [])); if (s.goals.every((g) => g.kind === 'protect' || g.kind === 'hold')) assert.ok(s.limit, `${m.id} ${id} would never end`); }
  assert.deepEqual(ids.filter((i) => !seen.has(i)), [], m.id);
});
const size = (u: UnitDef) => ({ tank: 3.7, apc: 3.3, howitzer: 3, fueltank: 4.6, ammo: 1.8, heli: 8 } as Record<string, number>)[u.kind] ?? 3.6;
each('nobody starts inside a wall, a tree or somebody else', (m) => {
  const { t, trees, solid, land } = place(m.map), who = (x: UnitDef | SquadDef) => `${m.id}: ${x.tag ?? ''} ${'kind' in x ? x.kind : 'squad'} at ${x.x}, ${x.z}`, at = m.units.map((u) => start(m, u));
  m.units.forEach((u, i) => { const [x, z] = at[i], r = size(u); if (u.route) { assert.ok(t.roads[u.route.road] && [u.route.from, u.route.to].every((f) => f >= 0 && f <= 1) && u.route.from !== u.route.to, who(u)); return; } if (u.fly) { assert.ok(u.fly.path.length > 1); for (const p of u.fly.path) if (p[3]) for (const n of trees) assert.ok(Math.hypot(n.x - p[0], n.z - p[1]) > 9, `${who(u)} lands in a tree`); return; }
    assert.ok(Math.abs(x) < 1000 && Math.abs(z) < 1000, who(u)); for (const n of trees) assert.ok(n.h < 2 || Math.hypot(n.x - x, n.z - z) > 2.2, `${who(u)} is in a tree`);
    if (u.kind !== 'fueltank' || !MAPS[m.map].buildings.some((b) => b.kind === 'tank' && b.x === x && b.z === z)) { const s = Math.sin(u.yaw ?? 0), c = Math.cos(u.yaw ?? 0); for (const f of [-r * 0.8, 0, r * 0.8]) for (const b of solid) if (Math.abs(b.c[0] - x) < 40 && Math.abs(b.c[2] - z) < 40) assert.ok(!sphereBox(b, x + s * f, t.height(x + s * f, z + c * f) + 1.5, z + c * f, 1.2), `${who(u)} is in a ${b.what}`); }
    if (u.stuck) assert.ok(land.hard(x, z) <= 0.3 && land.soft(x, z) > 0.5, `${who(u)} is stuck on firm ground`); for (const p of u.track?.pts ?? []) assert.ok(trees.every((n) => n.h < 2 || Math.hypot(n.x - p[0], n.z - p[1]) > 2.5), `${who(u)} drives at a tree at ${p}`);
    for (const p of u.move ?? []) { assert.ok(trees.every((n) => n.h < 2 || Math.hypot(n.x - p[0], n.z - p[1]) > 4), `${who(u)} hides inside a tree at ${p}`); assert.ok(land.soft(p[0], p[1]) < 0.6, `${who(u)} would sink at ${p}`); } });
  for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) { const a = m.units[i], b = m.units[j]; if (a.fly || b.fly || (a.wait && b.wait && a.tag !== b.tag)) continue; assert.ok(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) > (size(a) + size(b)) * (a.kind === 'fueltank' || a.route || m.id === 'night' || m.id === 'reaper' ? 0.5 : 0.95), `${who(a)} on ${who(b)}`); }
  for (const s of m.squads) { assert.ok(s.n > 0 && s.n <= 8 && s.r > 0, who(s)); assert.ok(m.map === 'euroa' || Math.abs(t.height(s.x, s.z)) < 200); const inside = solid.filter((b) => sphereBox(b, s.x, t.height(s.x, s.z) + 1, s.z, 0.4)); assert.equal(inside.length, 0, `${who(s)} is in a ${inside[0]?.what}`); for (const p of s.path ?? []) assert.ok(!solid.some((b) => sphereBox(b, p[0], t.height(...p) + 1, p[1], 0.3)), who(s)); }
  const count = (all: boolean) => m.squads.reduce((a, s) => a + (all || !s.wait ? s.n : 0), 0) + m.units.reduce((a, u) => a + (all || !u.wait ? u.troops ?? 0 : 0), 0); assert.ok(count(false) <= 45 && count(true) <= 62 && m.units.length <= 60, `${m.id} is crowded: ${count(false)}, ${count(true)} in all`);
}, WAR.filter((m) => m.map === 'lowlands' || m.map === 'works' || MAPS[m.map].city));

each('in the city, everyone stands on open ground, tracks begin on a street, and roof guns have a roof', (m) => {
  const map = MAPS[m.map], who = (x: UnitDef | SquadDef, p: readonly number[]) => `${m.id}: ${x.tag} ${'kind' in x ? x.kind : 'squad'} at ${p[0]}, ${p[1]}`, wet = (x: number, z: number) => within(RIVER.banks, x, z) && !bridgeAt(x, z), clear = (x: number, z: number, room: number) => openGround(map, x, z, room) && !wet(x, z);
  assert.ok(clear(map.pad.x, map.pad.z, 5), `${m.map} pad`);
  for (const u of m.units) { if (u.route || u.fly) continue; const p = u.track?.pts[0] ?? [u.x, u.z]; if (u.roof) { assert.ok(!openGround(map, u.x, u.z, -2), `${who(u, p)} has no roof`); continue; } const s = Math.sin(u.yaw ?? 0), c = Math.cos(u.yaw ?? 0); for (const f of [-3, 0, 3]) assert.ok(clear(p[0] + s * f, p[1] + c * f, 1.5), `${who(u, p)} is in a wall or the river`); for (const q of u.track?.pts ?? []) assert.ok(kerb(...q).d < 6, `${who(u, q)} is off the street`); }
  for (const s of m.squads) assert.ok(clear(s.x, s.z, 0.5), who(s, [s.x, s.z])); for (const g of (m.stages ?? []).flatMap((s) => s.goals)) if (g.kind === 'arrive' && g.at) assert.ok(clear(...g.at, 0.5), `${m.id} ${g.text}`);
  for (const o of (m.stages ?? []).flatMap((s) => s.order ?? [])) if (typeof o.to !== 'string') assert.ok(clear(...o.to, 0.5), `${m.id} sends ${o.tag} into a wall`);
}, WAR.filter((m) => MAPS[m.map].city));

/** Runs a mission's stages with cardboard vehicles that only drive, and a player who removes one target every `every` seconds. */
function play(m: MissionDef, every: number) {
  const { t } = place(m.map), make = (d: UnitDef) => { const path = d.route ? Path.road(t.roads[d.route.road].pts, d.route.from, d.route.to) : d.track ? new Path(d.track.pts, 3) : null, p = start(m, d), v = d.route?.speed ?? d.track?.speed ?? 0; let gone = 0; const total = path ? path.len / v : d.fly ? d.fly.path.reduce((a, q, i, l) => a + (q[3] ?? 0) + (i ? Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) / d.fly!.speed : 0), 0) : 1e9;
    return { def: d, pos: [p[0], 0, p[1]], real: false, held: !!d.hold, alive: true, falling: false, name: d.name ?? d.kind, model: { radius: 3 }, bogged: false, abandoned: false, landed: 0, troops: d.troops ?? 0, get out() { return !this.alive; }, get arrived() { return gone >= total; }, get centre() { return this.pos; }, yaw: 0, speed: 0, crew: 2, riders: null, loading: false, to: d.takes && d.route ? along(m.map, d.route, d.route.to) : null as P2 | null, driveTo(q: number[]) { gone = 0; this.held = false; if (this.to) this.to = [q[0], q[2]]; }, tick(dt: number) { if (!this.held && this.alive) gone += dt; if (this.to && gone >= total) { this.pos = [this.to[0], 0, this.to[1]]; if (!this.loading && this.riders && this.troops) { men.push(...squad({ ...this.riders as SquadDef, x: this.to[0], z: this.to[1], n: this.troops })); this.troops = 0; } } }, muzzle: () => [0, 0, 0] }; };
  const squad = (s: SquadDef) => Array.from({ length: s.n }, () => ({ squad: s, alive: true, down: false, duel: null, patient: null, kit: { type: 'rifle' }, goal: null as P2 | null, get out() { return !this.alive; }, pos: [s.x, 0, s.z], chest: [s.x, 1, s.z], team: { men: [] }, disarm() {}, dispose() {} })), units = m.units.filter((u) => !u.wait).map(make), men = m.squads.filter((s) => !s.wait).flatMap(squad); if (m.shuffle) units.find((u) => u.def.tag === m.shuffle)!.real = true;
  const standing = new Map<string, number>(), quiet = new Proxy({}, { get: () => () => {} });
  const g = { mission: m, units, squad: men, stock: { strike: 9, dropper: 9, reaper: 9 }, bombs: [], phase: 'fly', type: 'strike', reaper: null, score: 0, flightT: 5, drone: { p: [0, 0, 0], v: [0, 0, 0], armed: true, crashed: false, onGround: false, speed: 9 }, snd: quiet, fx: quiet, say() {}, ear: () => 1, fireAt() {}, reveal(tag: string) { units.push(...m.units.filter((u) => u.wait && u.tag === tag).map(make)); men.push(...m.squads.filter((s) => s.wait && s.tag === tag).flatMap(squad)); }, w: { ground: () => 0, sees: () => true, standing: (k: string) => standing.get(k) ?? 1, damage() {}, terrain: { map: MAPS[m.map], addScorch() {} } } };
  const d = new Director(g as unknown as Game, m.stages!), seen = new Set<string>(); d.launched(); let T = 0, next = every;
  for (; T < 1500 && !d.state; T += 0.25) {
    seen.add(d.stage.id); units.forEach((u) => u.tick(0.25)); for (const s of men) if (s.goal) { const x = s.goal[0] - s.pos[0], z = s.goal[1] - s.pos[2], l = Math.hypot(x, z); if (l > 0.5) { s.pos[0] += x / l * 0.5; s.pos[2] += z / l * 0.5; } } for (const q of d.stage.goals) if (q.kind === 'arrive' && q.at) for (const s of men) if (s.squad.tag === q.tag) { const x = q.at[0] - s.pos[0], z = q.at[1] - s.pos[2], l = Math.hypot(x, z); if (l > 1) { s.pos[0] += x / l * 0.5; s.pos[2] += z / l * 0.5; } } for (const u of units) { const f = u.def.fly; if (f?.drops && T > 45 && u.alive && u.troops) { men.push(...squad({ x: 0, z: 0, r: 5, n: u.troops, tag: f.drops })); u.landed = u.troops; u.troops = 0; } }
    if ((next -= 0.25) <= 0) { next = every; const i = d.stage.goals.findIndex((_, k) => !d.done[k] && !['protect', 'hold', 'arrive'].includes(d.stage.goals[k].kind)), q: GoalDef | undefined = d.stage.goals[i];
      if (q?.kind === 'destroy') { const v = d.units(q.tag).find((u) => !u.out), s = d.men(q.tag).find((x) => x.alive); if (v) (v as unknown as { alive: boolean }).alive = false; else if (s) (s as unknown as { alive: boolean }).alive = false; }
      else if (q?.kind === 'demolish') standing.set(q.tag!, 0); else if (q?.kind === 'deliver') d.landed([q.at![0], 0, q.at![1]]); else if (q?.kind === 'scan') { d.done[i] = true; if (q.then) d.stages = d.stages.map((s) => s === d.stage ? { ...s, next: q.then } : s); } else if (q?.kind === 'gates' || q?.kind === 'reach') d.done[i] = true;
      else if (q?.kind === 'find') { const v = units.find((u) => u.def.tag === q.tag && u.real)!; g.drone.p = [v.pos[0], 1.5, v.pos[2]]; } }
    d.update(0.25); assert.ok(d.goalText(0) !== undefined && d.marks().every((k) => k.p.every(Number.isFinite)));
  }
  return { state: d.state, why: d.why, t: Math.round(T), seen, ids: m.stages!.map((s) => s.id) };
}
each('a steady player wins every mission', (m) => { if (!m.stages || MAPS[m.map].survey) return; const r = play(m, m.drones.reaper ? 3 : 7); assert.equal(r.state, 'win', `${m.id}: ${r.why || `stuck in ${[...r.seen].pop()}`} after ${r.t} s`); });
each('doing nothing never wins a campaign mission, and a story with a threat ends', (m) => {
  if (!m.stages || !GROUPS.find((g) => g.id === m.group)!.chapter) return; const r = play(m, 1e9); if (!m.lose?.some((l) => l.how === 'killed' || l.how === 'gone')) assert.notEqual(r.state, 'win', `${m.id} wins itself in ${r.t} s`); /* cardboard enemies do not shoot, so only real play can lose those */
});
test('the mission for fun cannot be lost, and its medals are about style', () => {
  const m = BLOCKS_MISSION, all = medalsOf(m); assert.ok(m.free && !m.lose && !m.homes && m.rearm && !m.units.some((u) => u.friend) && !m.squads.some((s) => s.friend)); for (const s of m.stages!) assert.ok(!s.lose && !s.limit, s.id);
  const got = (o: object) => all.filter((x) => x.won({ win: true, score: 0, time: 20, used: 1, burst: 0, fell: 0, ...o })).map((x) => x.id); assert.deepEqual(got({ early: true }), ['done'], 'going home at once is no record'); assert.deepEqual(got({ burst: 5, fell: 6, early: false }), ['done', 'burst', 'fell']);
});
test('going wrong costs points and time before it costs the mission', () => {
  const car = (tag: string) => ({ def: { tag }, name: 'Truck', out: false, alive: true, arrived: false, pos: [0, 0, 0] }), make = (more: Partial<MissionDef>, units: ReturnType<typeof car>[], stages: MissionDef['stages']) => {
    const notes: string[] = [], quiet = new Proxy({}, { get: () => () => {} }), g = { mission: { ...WAR.find((x) => x.id === 'bog')!, lose: [], ...more }, units, squad: [], stock: { strike: 0, dropper: 0, reaper: 0 }, bombs: [], phase: 'pick', time: 0, score: 0, w: { ground: () => 0 }, drone: { p: [0, 0, 0], v: [0, 0, 0] }, snd: quiet, say: (t: string) => notes.push(t), reveal() {} }, d = new Director(g as unknown as Game, stages!); d.launched();
    return { g, d, notes, pass: (s: number) => { for (let i = 0; i < s * 4; i++) { g.time += 0.25; d.update(0.25); } } }; };
  const fight = [{ id: 'a', goals: [{ kind: 'destroy' as const, tag: 't', text: 'Stop it' }] }];
  // Every drone gone: two more, at a price, and not for ever
  const a = make({}, [car('t')], fight); for (let i = 1; i <= RESERVE.times; i++) { a.g.stock.strike = 0; assert.ok(a.d.resupply()); assert.equal(a.g.stock.strike, RESERVE.drones); assert.equal(a.g.score, -RESERVE.price * i); } assert.equal(a.d.resupply(), false); assert.equal(a.notes.length, RESERVE.times);
  // Somebody who has got there can still be stopped for a while
  const t = car('t'), b = make({ lose: [{ tag: 't', how: 'arrived', after: 30, text: 'Gone' }] }, [t], fight); t.arrived = true; b.pass(25); assert.equal(b.d.state, ''); assert.equal(b.notes.length, 1); b.pass(8); assert.equal(b.d.state, 'lose');
  // Our own column is safe to lose once it has arrived, but not on the way
  const ours = (home: boolean) => { const u = car('col'), c = make({ lose: [{ tag: 'col', how: 'killed', text: 'Lost' }] }, [u, car('t')], [{ id: 'a', goals: [{ kind: 'arrive', tag: 'col', text: 'Over' }, ...fight[0].goals] }]); u.arrived = home; c.pass(1); u.out = true; c.pass(1); return c.d.state; };
  assert.equal(ours(true), ''); assert.equal(ours(false), 'lose');
  // Hitting what had to stay whole costs points and changes the job
  const prize = car('prize'), bog = WAR.find((x) => x.id === 'bog')!, h = make({ lose: bog.lose }, [prize, car('stuck'), car('tow'), car('home')], bog.stages); h.pass(1); prize.alive = false; h.pass(1); assert.equal(h.d.state, ''); assert.equal(h.d.stage.id, 'scrap'); assert.equal(h.g.score, -500); assert.notEqual(h.d.won, bog.won); for (const x of h.g.units) if (x.def.tag !== 'home') x.out = true; h.pass(1); assert.equal(h.d.state, 'win');
  // One of ours that can go no further does not hold everybody up for ever
  const u = { ...car('col'), immobile: true }, e = make({}, [u], [{ id: 'a', goals: [{ kind: 'arrive', tag: 'col', text: 'Over' }] }]); e.pass(1); assert.equal(e.d.state, 'win');
});
