import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOD, lodAt, lookOf, MIX, outfit, type Load, type SoldierType } from '../src/soldier-kit';
import { rng } from '../src/noise';

const TYPES: SoldierType[] = ['leader', 'rifle', 'gunner', 'at', 'medic', 'marksman', 'crew'], LOADS: Load[] = ['light', 'medium', 'heavy'];
const glb = readFileSync(new URL('../public/soldier/soldiers.glb', import.meta.url)), json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()), tris = new Map<string, number>(json.meshes.map((m: { name: string; primitives: { indices: number }[] }) => [m.name, json.accessors[m.primitives[0].indices].count / 3]));
const every = function* () { for (const t of TYPES) for (const l of LOADS) for (const ours of [true, false]) for (let v = 0; v < 3; v++) yield { t, l, ours, v, o: outfit({ type: t, load: l }, ours, v) }; };

test('squads', () => {
  assert.deepEqual([0, 1, 2].map((i) => lookOf({}, i, 0.5).type), ['leader', 'at', 'gunner'], 'even three men bring a launcher and a machine gun');
  assert.ok(MIX.slice(0, 5).includes('medic')); assert.equal(lookOf({ mix: ['crew'] }, 3, 0.9).load, 'light'); assert.equal(lookOf({ load: 'heavy' }, 1, 0).load, 'heavy');
  const r = rng(4), n = { light: 0, medium: 0, heavy: 0 }, a = { light: 0, medium: 0, heavy: 0 }; for (let i = 0; i < 4000; i++) { n[lookOf({}, i, r()).load]++; a[lookOf({ attack: 'x' }, i, r()).load]++; }
  assert.ok(a.heavy > n.heavy * 1.5 && n.light > a.light * 1.5, 'men sent forward carry more than men in a trench');
});
test('outfits use parts and slots that exist, and look the job', () => {
  for (const { t, l, ours, o } of every()) {
    const name = `${t} ${l} ${ours}`; for (const p of [...o.parts, o.gun]) assert.ok(tris.has(p + '_0'), `${name}: ${p}`); assert.equal(new Set(o.parts).size, o.parts.length, name + ' wears nothing twice');
    for (const s of json.scenes[0].extras.slots) assert.ok(o.dye[s] !== undefined, `${name}: colour of ${s}`); const has = (p: string) => o.parts.some((q) => q.startsWith(p));
    if (t === 'at') assert.ok(has('pack_rockets')); if (t === 'medic') assert.ok(has('pack_medic')); if (t === 'leader') assert.ok(has('binoculars') && (has('radio') || has('pack_radio'))); if (t === 'crew') assert.ok(has('helmet_tank') && !has('pack') && !has('carrier')); if (t === 'gunner') assert.equal(o.gun, 'gun_mg');
    if (l === 'light') assert.ok(!has('carrier') && !has('rucksack')); if (l === 'heavy' && t !== 'crew') assert.ok(has('armour') && has('kneepads')); assert.ok(!(has('jacket') && has('shirt'))); assert.ok(has('gloves') !== has('hands')); assert.deepEqual(outfit({ type: t, load: l }, ours, 0), outfit({ type: t, load: l }, ours, 0));
  }
});
test('sides differ in print, helmet and tape', () => { for (const t of TYPES) { const a = outfit({ type: t, load: 'medium' }, true), b = outfit({ type: t, load: 'medium' }, false); assert.notDeepEqual(a.dye.band, b.dye.band); assert.notDeepEqual(a.dye.cloth, b.dye.cloth); assert.ok(!b.parts.includes('helmet_a') && !a.parts.includes('helmet_b')); } });
test('triangle budgets', () => { for (const { t, l, o } of every()) { const n = [0, 1, 2].map((i) => [...o.parts, o.gun].reduce((s, p) => s + (tris.get(`${p}_${i}`) ?? 0), 0)); assert.ok(n[0] < 12500 && n[1] < 4600 && n[2] < 1500, `${t} ${l}: ${n}`); } });
test('detail drops with distance and does not flicker at the edge', () => { assert.equal(lodAt(2), 0); assert.equal(lodAt(30, 1), 1); assert.equal(lodAt(300, 1), 2); const e = LOD[0]; assert.equal(lodAt(e * 1.01, 0), 1); assert.equal(lodAt(e * 0.97, 1), 1); assert.equal(lodAt(e * 0.85, 1), 0); });
