import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../src/noise.ts';
import { Drone } from '../src/physics.ts';
import { measure, spectrum } from '../src/sound/dsp.ts';
import { LOOPED } from '../src/sound/loops.ts';
import { GUNS, SHOTS } from '../src/sound/shots.ts';
import { air, bearing, blastSource, doppler, fade, placeOf, Pool, rangeOf, SOURCES } from '../src/sound/place.ts';
import { tears } from '../src/sound/radio-voice.ts';
import { revs } from '../src/sound/crowd.ts';
import { voicing } from '../src/sound/motors.ts';
import { stuffOf } from '../src/audio.ts';

const r = rng(3), made = new Map<string, { sr: number; ch: Float32Array[] }[]>();
for (const j of [...SHOTS, ...LOOPED]) { const o = j.make(r), l = made.get(j.key); if (l) l.push(o); else made.set(j.key, [o]); }
const facts = (k: string) => { const o = made.get(k)![0]; return measure(o.ch[0], o.sr); };

test('every sound is clean: no gaps in the numbers, no clipping, no offset, no click at the end', () => {
  for (const [k, l] of made) for (const { sr, ch } of l) for (const d of ch) { const m = measure(d, sr); assert.equal(m.bad, 0, k); assert.ok(m.peak > 0.3 && m.peak <= 0.95, `${k} peak ${m.peak}`); assert.ok(Math.abs(m.dc) < 1e-3, `${k} offset ${m.dc}`); if (SHOTS.some((s) => s.key === k)) assert.ok(Math.abs(d[d.length - 1]) < 1e-3, `${k} ends at ${d[d.length - 1]}`); }
});
test('loops have no seam', () => {
  for (const j of LOOPED) { if (j.key.startsWith('room/')) continue; const d = made.get(j.key)![0].ch[0]; let step = 0; for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1])); assert.ok(Math.abs(d[0] - d[d.length - 1]) <= step, `${j.key} jumps ${Math.abs(d[0] - d[d.length - 1])}, largest step inside ${step}`); }
});
test('takes of one sound differ', () => { for (const [k, l] of made) if (l.length > 1) { const [a, b] = [l[0].ch[0], l[1].ch[0]]; let same = 0, s = 0; for (let i = 0; i < a.length; i++) { same += Math.abs(a[i] - b[i]); s += Math.abs(a[i]); } assert.ok(same / s > 0.1, k); } });
test('guns get duller with distance, and bigger ones are deeper', () => {
  for (const g of Object.keys(GUNS)) { const [a, b, c] = ['near', 'mid', 'far'].map((x) => facts(`${g}/${x}`).centroid); assert.ok(a > b && b > c, `${g}: ${a} ${b} ${c}`); }
  for (const s of ['small', 'mid', 'big']) { const [a, b, c] = ['near', 'mid', 'far'].map((x) => facts(`${s}/${x}`).centroid); assert.ok(a > b && b > c, `${s}: ${a} ${b} ${c}`); }
  const c = (k: string) => facts(`${k}/near`).centroid; assert.ok(c('rifle') > c('heavy') && c('heavy') > c('tank') && c('tank') > c('howitzer')); assert.ok(facts('big/near').length > facts('small/near').length * 1.5);
});
test('loudness steps up with calibre, near and far', () => {
  const at = (d: number) => ['rifle', 'mg', 'heavy', 'autocannon', 'tank'].map((k) => { const s = SOURCES[k as 'rifle']; return fade(s.level, s.r0, d); }); for (const d of [5, 100, 600]) { const l = at(d); for (let i = 1; i < l.length; i++) assert.ok(l[i] > l[i - 1], `${d} m`); }
  assert.ok(blastSource(40).level > blastSource(1).level && blastSource(40).reach > blastSource(1).reach); assert.ok(fade(1, 20, 10) > fade(1, 20, 100)); assert.ok(air(20) > 2 * air(400) && air(400) > air(1500)); assert.equal(rangeOf(10, 15), 'near'); assert.equal(rangeOf(900, 15), 'far');
});
test('left is left and behind is behind', () => {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], e = [0, 0, 0]; assert.ok(bearing(m, [20, 0, 0], e).pan > 0.65); assert.ok(bearing(m, [-20, 0, 0], e).pan < -0.65); assert.ok(Math.abs(bearing(m, [0, 0, -20], e).pan) < 0.01 && bearing(m, [0, 0, -20], e).behind === 0); assert.equal(bearing(m, [0, 0, 20], e).behind, 1);
  assert.ok(doppler(-60) > 1.15 && doppler(60) < 0.9 && doppler(0) === 1); assert.equal(placeOf('works'), 'yard'); assert.equal(placeOf('kesten'), 'city'); assert.equal(placeOf('somewhere'), 'field');
});
test('the pool never goes over, and lets what matters in', () => {
  const p = new Pool(26), q = rng(9); let over = 0, tank = 0; for (let i = 0; i < 6000; i++) { const t = i / 300, late = q() * 1.5, big = i % 200 === 0; const v = p.ask(t, t + late, t + late + 0.3 + q(), big ? 3 : 0.2 + q() * 0.3); if (big && v) tank++; if (i % 7 === 0) for (let k = 0; k < 12; k++) over = Math.max(over, p.at(t + k * 0.13)); }
  assert.ok(over <= 26, `${over} at once`); assert.ok(p.peak <= 26); assert.equal(tank, 30); assert.ok(p.refused > 0); assert.ok(p.list.length <= 52);
});
test('the drone: pitch follows the shaft, louder with power, a broken blade growls', () => {
  for (const type of ['strike', 'dropper', 'freestyle'] as const) {
    const d = new Drone(type); d.reset([0, 50, 0]); d.armed = true; d.mode = 'assist'; d.onGround = false; d.rc.throttle = 0.5; for (let i = 0; i < 3000; i++) d.step(); const hover = voicing(d, 'onboard'); assert.ok(Math.abs(hover.hz[0] * 6.2832 - d.om[0]) < 1e-3 * d.om[0] + 0.01);
    d.mode = 'acro'; d.rc.throttle = 1; for (let i = 0; i < 1500; i++) d.step(); const full = voicing(d, 'onboard'); assert.ok(full.gain[0] > hover.gain[0] * 1.3 && full.top > hover.top); assert.ok(full.gain[0] < 0.09); assert.ok(full.top < 4600, `${type} top ${full.top}`); assert.equal(hover.growl[1], 0); d.eff[1] = 0.5; assert.ok(voicing(d, 'onboard').growl[1] > 0.01); assert.ok(voicing(d, 'chase').wind < full.wind);
  }
});
test('small things: jamming, gears, what a crash hits', () => {
  assert.equal(tears(5, 0.1).length, 0); const lost = (j: number) => { const q = rng(2); let s = 0; for (let i = 0; i < 20; i++) for (const [a, n] of tears(5, j, q)) { assert.ok(a >= 0 && a + n <= 5.0001); s += n; } return s / 100; }; assert.ok(lost(0.9) > lost(0.3) && lost(0.9) < 0.45);
  assert.equal(revs(0, 0, 0), 0); assert.ok(revs(4.5, 0.5, 0) > revs(4.7, 0.5, 0), 'drops at the gear change'); assert.ok(revs(0.3, 0.5, 1) > 1); assert.equal(stuffOf('tree'), 'wood'); assert.equal(stuffOf('hull'), 'metal'); assert.equal(stuffOf('wall'), 'wall');
  const p = spectrum(made.get('bed/insects')![0].ch[0]); assert.ok(p.every(Number.isFinite));
});
