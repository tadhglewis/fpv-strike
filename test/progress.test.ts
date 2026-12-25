import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, foundGap, freestyle, isDone, medalsOf, next, ordered, parse, record, savedOf, total } from '../src/progress';
import { frame, spread } from '../src/chart';
import { along, spotOf } from '../src/region';
import { GROUPS, MISSIONS, sideOf, type Group, type MissionDef } from '../src/missions';
import { MAPS } from '../src/maps';

const def = (id: string, group = 'g', more: Partial<MissionDef> = {}): MissionDef => ({ id, group, map: 'lowlands', name: id, brief: '', hint: '', drones: { strike: 4, dropper: 2 }, sky: 'day', units: [], squads: [], ...more });
const war = GROUPS.find((g) => g.side === 'war')!.id, fly = GROUPS.find((g) => g.side === 'fly')!.id;
const out = (win: boolean, more = {}) => ({ win, score: 1000, time: 100, used: 2, lost: 0, left: 4, ...more });

test('broken or missing data reads as a fresh start, and good parts survive bad ones', () => {
  for (const raw of [null, '', '{', '[]', '7', 'null', '{"v":9,"missions":{"a":{"done":1}}}']) assert.deepEqual(parse(raw), blank());
  const p = parse(JSON.stringify({ v: 1, side: 'sea', last: 4, missions: { a: { done: 2, time: 'fast', medals: ['done', 3, 'done'], score: -5 }, b: null }, gaps: { lowlands: ['Barn', 1], works: 'x' }, tricks: { works: { run: 50 } } }));
  assert.equal(p.side, null); assert.equal(p.last, null); assert.deepEqual(p.missions.a, { done: 2, tries: 0, score: 0, time: null, medals: ['done'] }); assert.equal(isDone(p, 'b'), false); assert.deepEqual(p.gaps, { lowlands: ['Barn'], works: [] }); assert.deepEqual(p.tricks.works, { run: 50, combo: 0 });
  assert.deepEqual(parse(JSON.stringify(p)), p, 'survives a round trip');
});
test('war medals reward finishing, speed and care', () => {
  const m = def('a', war, { par: 120, units: [{ kind: 'truck', x: 0, z: 0, friend: true }] }); assert.deepEqual(medalsOf(m).map((x) => x.id), ['done', 'time', 'safe']);
  assert.deepEqual(medalsOf(def('b', war, { par: 120 })).map((x) => x.id), ['done', 'time', 'spare']); const p = blank();
  let r = record(p, m, out(false)); assert.ok(r.medals.every((x) => !x.got)); assert.equal(isDone(p, 'a'), false); assert.equal(savedOf(p, 'a').tries, 1);
  r = record(p, m, out(true, { time: 150, lost: 1 })); assert.deepEqual(r.medals.map((x) => x.got), [true, false, false]); assert.ok(r.first && r.bestTime && r.bestScore);
  r = record(p, m, out(true, { time: 110, score: 900 })); assert.deepEqual(r.medals.map((x) => x.fresh), [false, true, true]); assert.ok(!r.bestScore && r.bestTime && !r.first); assert.deepEqual(savedOf(p, 'a'), { done: 2, tries: 3, score: 1000, time: 110, medals: ['done', 'time', 'safe'] });
});
test('flying medals are bronze, silver and gold against the clock, without a word of war', () => {
  const m = def('c', fly, { par: 40 }), won = (t: number) => medalsOf(m).filter((x) => x.won(out(true, { time: t }))).map((x) => x.id); assert.deepEqual(won(39), ['bronze', 'silver', 'gold']); assert.deepEqual(won(45), ['bronze', 'silver']); assert.deepEqual(won(60), ['bronze']); assert.deepEqual(won(90), []);
  assert.ok(medalsOf(def('d', fly)).every((x) => !/mission|ours|drone/i.test(x.text))); assert.deepEqual(medalsOf(def('e', fly, { practice: true })), []);
});
test('next goes through chapters in order, then side jobs, and round to what was skipped', () => {
  const groups: Group[] = [{ id: 'jobs', side: 'war', name: '', text: '' }, { id: 'c1', side: 'war', chapter: true, name: '', text: '' }, { id: 'c2', side: 'war', chapter: true, name: '', text: '' }], list = [def('j', 'jobs'), def('range', 'jobs', { practice: true }), def('a', 'c1'), def('b', 'c1'), def('c', 'c2')], p = blank(), done = (id: string) => { p.missions[id] = { ...savedOf(p, id), done: 1 }; };
  assert.deepEqual(ordered('war', list, groups).map((m) => m.id), ['a', 'b', 'c', 'j', 'range']); assert.equal(next(p, 'war', list, undefined, groups)?.id, 'a'); done('b'); assert.equal(next(p, 'war', list, 'b', groups)?.id, 'c'); done('c'); done('j'); assert.equal(next(p, 'war', list, 'j', groups)?.id, 'a'); done('a'); assert.equal(next(p, 'war', list, 'a', groups), null);
});
test('totals leave practice out, and gaps and tricks keep their best', () => {
  const p = blank(), list = [def('a', war), def('b', war), def('r', war, { practice: true })]; record(p, list[0], out(true)); assert.deepEqual(total(p, list), { done: 1, of: 2, medals: 2, medalsOf: 4 });
  assert.ok(foundGap(p, 'works', 'Door')); assert.ok(!foundGap(p, 'works', 'Door')); assert.ok(freestyle(p, 'works', 500, 200)); assert.ok(!freestyle(p, 'works', 400, 200)); assert.ok(freestyle(p, 'works', 400, 300)); assert.deepEqual(p.tricks.works, { run: 500, combo: 300 });
});
test('every mission has a shelf, medals that can be missed, and a pin on its map', () => {
  for (const m of MISSIONS) { assert.ok(GROUPS.some((g) => g.id === m.group), m.id); assert.ok(MAPS[m.map], m.id); assert.ok(medalsOf(m).length <= 3); assert.equal(new Set(medalsOf(m).map((x) => x.id)).size, medalsOf(m).length); assert.ok(medalsOf(m).every((x) => !x.won(out(false))), m.id); const [x, z] = spotOf(m); assert.ok(Math.abs(x) <= 1024 && Math.abs(z) <= 1024, `${m.id} is pinned off the map at ${x}, ${z}`); assert.ok(sideOf(m)); }
});
test('pins never touch and stay on the sheet', () => {
  const pts: [number, number][] = Array.from({ length: 12 }, (_, i) => [100 + (i % 3), 100]); const p = spread(pts, 500, 400, 40); for (let i = 0; i < p.length; i++) { assert.ok(p[i].x >= 28 && p[i].x <= 472 && p[i].y >= 28 && p[i].y <= 372); for (let j = 0; j < i; j++) assert.ok(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y) > 38, `${i} and ${j}`); }
  const v = frame([[0, 0], [1000, 200]], 500, 300, 50); assert.ok(1000 * v.k <= 400.01); assert.deepEqual([v.x, v.z], [500, 100]); assert.deepEqual(along([[0, 0], [10, 0], [10, 10]], 0.75), [10, 5]);
});
