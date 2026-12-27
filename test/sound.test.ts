import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../src/noise.ts';
import { Drone } from '../src/physics.ts';
import { fft, Filter, measure, spectrum } from '../src/sound/dsp.ts';
import { LOOPED } from '../src/sound/loops.ts';
import { GUNS, SHOTS } from '../src/sound/shots.ts';
import { air, bearing, blastSource, doppler, fade, placeOf, Pool, rangeOf, SOURCES } from '../src/sound/place.ts';
import { tears } from '../src/sound/radio-voice.ts';
import { revs } from '../src/sound/crowd.ts';
import { voicing } from '../src/sound/motors.ts';
import { stuffOf } from '../src/audio.ts';
import { readFileSync } from 'node:fs';
import { evens } from '../src/sound/radio-voice.ts';
import { spokenLines, MISSIONS } from '../src/missions.ts';
import { Net, voice, type Line } from '../src/radio.ts';
import { clipId, connectVoices } from '../src/voices.ts';
import { CLIPS } from '../src/voice-list.ts';
// @ts-expect-error a plain script
import { clips, source } from '../tools/voice-list.mjs';

const r = rng(3), made = new Map<string, { sr: number; ch: Float32Array[] }[]>();
for (const j of [...SHOTS, ...LOOPED]) { const o = j.make(r), l = made.get(j.key); if (l) l.push(o); else made.set(j.key, [o]); }
const facts = (k: string) => { const o = made.get(k)![0]; return measure(o.ch[0], o.sr); };

test('every sound is clean: no gaps in the numbers, no clipping, no offset, no click at the end', () => {
  for (const [k, l] of made) for (const { sr, ch } of l) for (const d of ch) { const m = measure(d, sr); assert.equal(m.bad, 0, k); assert.ok(m.peak > 0.3 && m.peak <= 0.95, `${k} peak ${m.peak}`); assert.ok(Math.abs(m.dc) < 1e-3, `${k} offset ${m.dc}`); if (SHOTS.some((s) => s.key === k)) assert.ok(Math.abs(d[d.length - 1]) < 1e-3, `${k} ends at ${d[d.length - 1]}`); }
});
test('loops have no seam', () => {
  for (const j of LOOPED) { if (j.key.startsWith('tail/')) continue; const d = made.get(j.key)![0].ch[0]; let step = 0; for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1])); assert.ok(Math.abs(d[0] - d[d.length - 1]) <= step, `${j.key} jumps ${Math.abs(d[0] - d[d.length - 1])}, largest step inside ${step}`); }
});
test('takes of one sound differ', () => { for (const [k, l] of made) if (l.length > 1) { const [a, b] = [l[0].ch[0], l[1].ch[0]]; let same = 0, s = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) { same += Math.abs(a[i] - b[i]); s += Math.abs(a[i]); } assert.ok(same / s > 0.1, k); } });
test('guns get duller with distance, and bigger ones are deeper', () => {
  for (const g of Object.keys(GUNS)) { const [a, b, c] = ['near', 'mid', 'far'].map((x) => facts(`${g}/${x}`).centroid); assert.ok(a > b && b > c, `${g}: ${a} ${b} ${c}`); }
  for (const s of ['small', 'mid', 'big']) { const [a, b, c] = ['near', 'mid', 'far'].map((x) => facts(`${s}/${x}`).centroid); assert.ok(a > b && b > c, `${s}: ${a} ${b} ${c}`); }
  // Big guns open with a violent crack too, so it is the share of low sound that tells them apart, not the middle of the spectrum
  const c = (k: string) => 1 - facts(`${k}/near`).upper; assert.ok(c('rifle') < c('heavy') && c('heavy') < c('tank') && c('tank') < c('howitzer'), ['rifle', 'heavy', 'tank', 'howitzer'].map(c).join(' ')); assert.ok(facts('big/near').length > facts('small/near').length * 1.5);
});
/** How far any note stands above its neighbours, in dB, 10 to 70 ms after the bang where a hidden tone shows. Averaged over many takes, since one take of noise is all peaks. */
function note(l: { sr: number; d: Float32Array }[]) {
  const N = 8192, sr = l[0].sr, p = new Float64Array(N / 2), b: number[] = [], n = Math.round(0.06 * sr), a = Math.round(0.01 * sr); for (const { d } of l) { const re = new Float64Array(N), im = new Float64Array(N); let e = 0; for (let i = 0; i < n; i++) { re[i] = d[a + i] * (0.5 - 0.5 * Math.cos(i / n * Math.PI * 2)); e += re[i] ** 2; } fft(re, im); for (let i = 0; i < N / 2; i++) p[i] += (re[i] ** 2 + im[i] ** 2) / e; }
  for (let h = 50; h < sr * 0.4; h *= 2 ** (1 / 12)) { const x = Math.round(h * N / sr / 1.03), z = Math.max(x + 1, Math.round(h * N / sr * 1.03)); let s = 0; for (let i = x; i < z; i++) s += p[i]; b.push(10 * Math.log10(s / (z - x))); }
  let top = 0; for (let i = 6; i < b.length - 6; i++) top = Math.max(top, b[i] - [-6, -5, -4, -3, 3, 4, 5, 6].reduce((s, k) => s + b[i + k], 0) / 8); return top;
}
test('guns and blasts crack: no note in them, which is what made them sound like knocking on wood, and a bright sudden front', () => {
  const q = rng(12), takes = (k: string, n = 10) => { const j = SHOTS.find((s) => s.key === k)!; return Array.from({ length: n }, () => { const o = j.make(q); return { sr: o.sr, d: o.ch[0] }; }); };
  // The check itself must catch a thump with a note in it
  assert.ok(note(takes('rifle/near').map(({ sr, d }) => ({ sr, d: d.map((x, i) => x + 0.25 * Math.sin(i / sr * 6.2832 * 110) * Math.exp(-i / sr / 0.03)) }))) > 4.5);
  for (const g of [...Object.keys(GUNS), 'small']) for (const at of ['near', 'mid', 'far']) { const l = takes(`${g}/${at}`), x = note(l); assert.ok(x < 4.5, `${g}/${at}: a note ${x.toFixed(1)} dB up`); if (at !== 'near') continue; let hi = 0, all = 0; for (const { sr, d } of l) { const f = new Filter('high', sr, 5000); for (let i = 0; i < sr * 0.005; i++) { hi += f.run(d[i]) ** 2; all += d[i] ** 2; } } assert.ok(hi / all > 0.25, `${g}: ${hi / all} above 5 kHz`); }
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
  for (const type of ['strike', 'dropper', 'freestyle', 'tusker'] as const) {
    const d = new Drone(type); d.reset([0, 50, 0]); d.armed = true; d.mode = 'assist'; d.onGround = false; d.rc.throttle = 0.5; for (let i = 0; i < 3000; i++) d.step(); const hover = voicing(d, 'onboard'); assert.ok(Math.abs(hover.hz[0] * 6.2832 - d.om[0]) < 1e-3 * d.om[0] + 0.01);
    d.mode = 'acro'; d.rc.throttle = 1; for (let i = 0; i < 1500; i++) d.step(); const full = voicing(d, 'onboard'); assert.ok(full.gain[0] > hover.gain[0] * 1.3 && full.top > hover.top); assert.ok(full.gain[0] < 0.09); assert.ok(full.top < 4600, `${type} top ${full.top}`); assert.equal(hover.growl[1], 0); d.eff[1] = 0.5; assert.ok(voicing(d, 'onboard').growl[1] > 0.01); assert.ok(voicing(d, 'chase').wind < full.wind);
  }
});
test('each place answers in its own way', () => {
  const t = (p: string) => { const o = made.get(`tail/${p}/heavy`)![0]; return measure(o.ch[0], o.sr); }; assert.ok(t('city').length > t('yard').length && t('yard').length > t('village').length, `${t('city').length} ${t('yard').length} ${t('village').length}`); assert.ok(t('field').at > t('yard').at, 'open ground answers late'); assert.ok(t('yard').at < 0.15);
  const o = made.get('tail/city/light')![0]; let same = 0, all = 0; for (let i = 0; i < o.ch[0].length; i++) { same += o.ch[0][i] * o.ch[1][i]; all += o.ch[0][i] ** 2; } assert.ok(Math.abs(same / all) < 0.85, 'left and right differ');
});
test('small things: jamming, gears, what a crash hits', () => {
  assert.equal(tears(5, 0.1).length, 0); const lost = (j: number) => { const q = rng(2); let s = 0; for (let i = 0; i < 20; i++) for (const [a, n] of tears(5, j, q)) { assert.ok(a >= 0 && a + n <= 5.0001); s += n; } return s / 100; }; assert.ok(lost(0.9) > lost(0.3) && lost(0.9) < 0.45);
  assert.equal(revs(0, 0, 0), 0); assert.ok(revs(4.5, 0.5, 0) > revs(4.7, 0.5, 0), 'drops at the gear change'); assert.ok(revs(0.3, 0.5, 1) > 1); assert.equal(stuffOf('tree'), 'wood'); assert.equal(stuffOf('hull'), 'metal'); assert.equal(stuffOf('wall'), 'wall');
  const p = spectrum(made.get('bed/insects')![0].ch[0]); assert.ok(p.every(Number.isFinite));
});
test('the list of recordings matches public/voice, and each one is a line somebody says', () => {
  assert.equal(readFileSync(new URL('../src/voice-list.ts', import.meta.url), 'utf8'), source(clips()), 'run: node tools/voice-list.mjs'); const ids = new Set(spokenLines().map((l) => clipId(l as Line))); assert.equal(ids.size, spokenLines().length, 'two lines share a name');
  const lost = Object.keys(CLIPS).filter((id) => !ids.has(id)); assert.deepEqual(lost, [], 'recordings of lines that have changed'); assert.equal(clipId({ who: 'borova', text: 'They\'re right on top of us! We need help! Now!' }), 'borova-4b5d58f9');
});
test('a line with a recording plays it, and one without is as it always was', () => {
  const did: string[] = [], missing = new Set<string>(), a: Line = { who: 'hq', text: 'One.' }, b: Line = { who: 'hq', text: 'Two.' }, kept: string[][] = [], snd = { voice: (u: AudioBuffer | string) => { did.push(`play ${u}`); return 4; }, voiceLength: (u: string) => (missing.has(u) ? 0 : undefined), stopVoice: () => { did.push('stop'); }, keepVoices: (u: string[]) => { kept.push(u); } };
  const was = { ...voice }; try {
    const start = connectVoices(snd, { [clipId(a)]: 4.5 }), net = new Net((l) => { did.push(`squelch ${l.text}`); }), at = `/voice/${clipId(a)}.m4a`; net.say(b); net.update(0.1); assert.deepEqual(did, ['squelch Two.']); assert.equal(voice.seconds!(b), undefined); assert.equal(voice.seconds!(a), 4.5);
    did.length = 0; const n2 = new Net((l) => { did.push(`squelch ${l.text}`); }); n2.say(a); n2.update(0.1); assert.deepEqual(did, [`play ${at}`]); n2.say({ ...b, rank: 'urgent' }); n2.update(0.1); assert.deepEqual(did, [`play ${at}`, 'stop', 'squelch Two.']);
    missing.add(at); assert.equal(voice.speak!(a), false); assert.equal(voice.seconds!(a), undefined); start(MISSIONS[0]); assert.deepEqual(kept, [[]], 'nothing is fetched that is not there');
  } finally { delete voice.seconds; delete voice.speak; delete voice.stop; Object.assign(voice, was); }
  const d = new Float32Array(48000).map((_, i) => Math.sin(i * 0.05) * (i % 12000 < 6000 ? 0.05 : 0)); assert.ok(evens(d, 48000) > 1.5, 'quiet ones come up'); assert.ok(evens(d.map((x) => x * 16), 48000) < 0.7, 'loud ones come down');
});
