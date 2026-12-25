import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, type MapDef } from '../src/maps.ts';
import { GROUPS, MISSIONS } from '../src/missions.ts';
import { blank, medalsOf, tracks, type Progress } from '../src/progress.ts';
import { BOUNDS, frontAt, frontZ, held, layOut, levelOf, mainRoadAt, placeOf, PLACES, regionSpot } from '../src/region.ts';

const win = (p: Progress, id: string) => { p.missions[id] = { done: 1, tries: 1, score: 1, time: 1, medals: [] }; };
const chapters = GROUPS.filter((g) => g.chapter), of = (id: string) => MISSIONS.filter((m) => m.group === id && !m.practice);

test('maps lie south to north and the main road runs through every join', () => {
  for (let i = 1; i < PLACES.length; i++) { const a = PLACES[i - 1], b = PLACES[i]; assert.equal(a.north, b.south); assert.ok(b.z < a.z); const x = mainRoadAt(a.map, a.north - a.z), y = mainRoadAt(b.map, b.south - b.z); assert.ok(x !== null); assert.ok(Math.abs(x! + a.x - (y ?? 0) - b.x) < 1e-6); }
});
test('the city has its place with or without its map', () => {
  const { kesten: _, ...rest } = MAPS, bare = layOut(rest); assert.equal(bare.length, 3); assert.equal(bare[2].map, undefined); assert.ok(Number.isFinite(bare[2].x));
  const road = { width: 14, paved: true, pts: [[120, 1100], [80, 0], [60, -1100]] }, full = layOut({ ...rest, kesten: { ...MAPS.works, id: 'kesten', roads: [road] } as MapDef }); assert.equal(full[2].map!.id, 'kesten'); assert.ok(full[2].x < bare[2].x);
});
test('every chapter mission is on the region map; real places and the peacetime copies are sorted out', () => {
  for (const m of MISSIONS) { const p = regionSpot(m); if (m.map === 'home' || m.map === 'euroa') assert.equal(p, null); else { assert.ok(p, m.id); assert.ok(p![0] > BOUNDS[0][0] && p![0] < BOUNDS[1][0] && p![1] < BOUNDS[0][1] && p![1] > BOUNDS[1][1], m.id); } }
  assert.equal(placeOf('fields')!.id, 'lowlands'); assert.equal(placeOf('yard')!.id, 'works');
});
test('each first win moves the front north, everywhere, and five chapters fit', () => {
  const p = blank(); let last = levelOf(p); assert.equal(last, 0); for (const g of chapters) for (const m of of(g.id)) { win(p, m.id); const l = levelOf(p); assert.ok(l > last); frontAt(l).forEach((q, i) => assert.ok(q[1] < frontAt(last)[i][1], m.id)); last = l; } assert.ok(Math.abs(last - chapters.length) < 1e-9);
  for (let l = 1; l <= 5; l++) frontAt(l).forEach((q, i) => assert.ok(q[1] < frontAt(l - 1)[i][1]));
  assert.equal(levelOf(p, [...chapters, { id: 'soon', side: 'war', chapter: true, name: 'Soon', text: '' }]), last);
});
test('a chapter is taken ground once it is finished', () => {
  chapters.forEach((g, i) => { for (const m of of(g.id)) assert.ok(held(i + 1, regionSpot(m)!), m.id); }); assert.ok(frontZ(0, 20) < -40); assert.ok(!held(4, [PLACES[2].x, PLACES[2].z]));
});
test('the homes medal shows only where homes can be counted', () => {
  const m = { ...of(chapters[0].id)[0], homes: { spare: 2 } }; tracks.homes = false; assert.ok(!medalsOf(m).some((x) => x.id === 'homes')); tracks.homes = true; const h = medalsOf(m).find((x) => x.id === 'homes')!; tracks.homes = false;
  const o = { win: true, score: 1, time: 1, used: 1 }; assert.ok(h.won({ ...o, homes: 2 })); assert.ok(!h.won({ ...o, homes: 3 })); assert.ok(!h.won({ ...o, win: false, homes: 0 }));
});
