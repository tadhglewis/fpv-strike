import test from 'node:test';
import assert from 'node:assert/strict';
import { Drone, actualRate, AIRFRAMES, DEFAULT_TUNE, type AirframeId, type Env } from '../src/physics.ts';
import { LOAD } from '../src/game.ts';
import { HEAVY_YAW, steady } from '../src/flying.ts';
const DEG = 180 / Math.PI;
const make = (type: AirframeId = 'strike', y = 200, env?: Partial<Env>) => { const d = new Drone(type, DEFAULT_TUNE, env); d.reset([0, y, 0]); d.armed = true; d.mode = 'acro'; d.rc.throttle = d.hoverThrottle; return d; };
const run = (d: Drone, s: number, f?: (t: number) => void) => { for (let i = 0; i < s * 1000; i++) { f?.(i / 1000); d.step(); } };
const log = process.env.LOG ? console.log : () => {};

test('actual rates match Betaflight endpoints', () => {
  assert.ok(Math.abs(actualRate(1, 70, 670, 0) - 670) < 1e-9);
  assert.ok(Math.abs(actualRate(-1, 70, 670, 0.5) + 670) < 1e-9);
  assert.ok(Math.abs(actualRate(0.01, 70, 670, 0) - 0.7) < 0.1);
});

for (const type of Object.keys(AIRFRAMES) as AirframeId[]) {
  test(`${type}: static thrust-to-weight, hover throttle, top speed`, () => {
    const d = make(type); d.p[1] = 500; run(d, 0.6);
    d.rc.throttle = 1; run(d, 0.12); const up = d.accel[1] / 9.81;
    const f = make(type, 3000); f.mode = 'angle'; f.tune = { ...DEFAULT_TUNE, angleLimit: 68 }; f.rc.pitch = 1; f.rc.throttle = 1; run(f, 9);
    const h = Math.hypot(f.v[0], f.v[2]) * 3.6;
    log(type, 'TWR~', up.toFixed(2), 'hover', d.hoverThrottle.toFixed(2), 'level-ish top km/h', h.toFixed(0), 'climb', f.v[1].toFixed(1), 'A', f.current.toFixed(0), 'V', f.vbat.toFixed(1));
    assert.ok(up > 2.2 && up < 14, `twr ${up}`);
    assert.ok(d.hoverThrottle > 0.1 && d.hoverThrottle < 0.6);
    assert.ok(h > 100 && h < 230, `top ${h}`);
  });
  test(`${type}: rate step tracks setpoint without ringing`, () => {
    for (const ax of ['roll', 'pitch', 'yaw'] as const) {
      const d = make(type); run(d, 0.5);
      const idx = { pitch: 0, yaw: 1, roll: 2 }[ax]; let t90: number | null = null as number | null, peak = 0;
      d.rc[ax] = 0.7; const target = -actualRate(0.7, ...DEFAULT_TUNE.rates[ax]);
      run(d, 0.6, (t) => { const r = d.w[idx] * DEG / target; if (t90 === null && r > 0.9) t90 = t; peak = Math.max(peak, r); });
      const end = d.w[idx] * DEG / target; d.rc[ax] = 0; let under = 0;
      run(d, 0.5, (t) => { if (t > 0.15) under = Math.max(under, Math.abs(d.w[idx] * DEG)); });
      log(type, ax, 't90', t90, 'peak', peak.toFixed(2), 'end', end.toFixed(2), 'residual dps after 150ms', under.toFixed(1));
      assert.ok(t90 !== null && t90 < (ax === 'yaw' ? type === 'dropper' || type === 'sleigh' ? 0.4 : 0.35 : 0.16), `${ax} t90 ${t90}`);
      assert.ok(peak < 1.22, `${ax} overshoot ${peak}`);
      assert.ok(Math.abs(end - 1) < 0.1, `${ax} end ${end}`);
    }
  });
  test(`${type}: angle mode levels, assist holds height`, () => {
    const d = make(type); d.mode = 'angle'; d.q = [Math.sin(0.5), 0, 0, Math.cos(0.5)]; run(d, 1.5);
    assert.ok(d.matrix()[4] > 0.998);
    const h = make(type, 50); h.mode = 'assist'; h.rc.throttle = 0.5; run(h, 6);
    log(type, 'assist height drift', (h.p[1] - 50).toFixed(2));
    assert.ok(Math.abs(h.p[1] - 50) < 1.5 && Math.abs(h.v[1]) < 0.15);
    d.q = [0, 0, 1, 0]; d.w = [0, 0, 0]; run(d, 1.5); // fully inverted
    assert.ok(d.matrix()[4] > 0.99, 'recovers from inverted');
  });
}

test('sticks move the right way', () => {
  const d = make(); d.mode = 'angle'; d.rc.pitch = 0.5; run(d, 1.5); assert.ok(d.v[2] < -2, 'forward stick goes -z');
  const r = make(); r.mode = 'angle'; r.rc.roll = 0.5; run(r, 1.5); assert.ok(r.v[0] > 2, 'right stick goes +x');
  const y = make(); y.rc.yaw = 0.5; run(y, 0.4); assert.ok(y.w[1] < -1, 'right yaw is clockwise from above');
});

test('free fall accelerates at g then reaches a terminal speed', () => {
  const d = make('strike', 3000); d.armed = false; run(d, 0.5);
  assert.ok(Math.abs(d.v[1] + 4.9) < 0.4);
  run(d, 12); log('terminal', d.v[1]); assert.ok(d.v[1] < -20 && d.v[1] > -60);
});

test('vertical descent into own wash loses lift; moving sideways clears it', () => {
  const d = make('strike', 400); run(d, 0.5); d.v[1] = -7; run(d, 0.05); const still = d.vrs;
  const m = make('strike', 400); run(m, 0.5); m.v[1] = -7; m.v[2] = -18; run(m, 0.05);
  log('vrs', still, m.vrs); assert.ok(still > 0.4 && m.vrs < 0.15);
});

test('ground effect adds lift near the ground', () => {
  const lift = (y: number) => { const d = make('dropper', y); d.env.groundHeight = () => 0; run(d, 0.12); return d.accel[1]; };
  const lo = lift(0.35), hi = lift(20); log('ge', lo, hi); assert.ok(lo > hi * 1.005);
});

test('battery sags under load and drains to a realistic duration', () => {
  const d = make('strike'); d.mode = 'assist'; d.rc.throttle = 0.5; run(d, 10);
  const mins = d.air.capacity * 0.8 / d.current * 60; log('hover A', d.current, 'minutes', mins);
  assert.ok(mins > 4 && mins < 15);
  const v0 = d.vbat; d.mode = 'acro'; d.rc.throttle = 1; run(d, 0.5); assert.ok(d.vbat < v0 - 0.8);
});

test('sits still on the ground, takes off, survives a soft landing, crashes on a hard one', () => {
  const d = make('strike', 0.05); d.rc.throttle = 0; run(d, 2);
  assert.ok(d.speed < 0.02 && Math.hypot(d.p[0], d.p[2]) < 0.05 && d.matrix()[4] > 0.999, 'rests');
  d.mode = 'assist'; d.rc.throttle = 0.8; run(d, 2); assert.ok(d.p[1] > 3, 'took off');
  d.rc.throttle = 0.42; run(d, 14); log('landed', d.p[1], d.v[1]); assert.ok(!d.crashed && d.p[1] < 0.3);
  const c = make('strike', 30); c.armed = false; run(c, 5); assert.ok(c.crashed);
  assert.ok(c.p.every(Number.isFinite) && c.p[1] < 3 && c.p[1] > -0.2);
});
test('long noisy flight stays finite', () => {
  const d = make('freestyle', 100, { gust: 4, wind: [5, 0, 2] });
  run(d, 30, (t) => { d.rc.roll = Math.sin(t * 7); d.rc.pitch = Math.cos(t * 5); d.rc.yaw = Math.sin(t * 3); d.rc.throttle = 0.5 + 0.5 * Math.sin(t * 2); });
  assert.ok([...d.p, ...d.v, ...d.w, ...d.q].every(Number.isFinite));
});

for (const type of ['strike', 'dropper', 'freestyle'] as const) {
  test(`${type}: full stick takeoff in angle mode flies away instead of tipping over`, () => {
    const d = make(type, 0.09); d.mode = 'angle'; d.rc.throttle = 0; d.armed = true; run(d, 0.5);
    d.rc.throttle = 1; d.rc.pitch = 1; let minUp = 1; run(d, 2, () => { minUp = Math.min(minUp, d.matrix()[4]); });
    log(type, 'min up', minUp.toFixed(2), 'h', d.p[1].toFixed(1)); assert.ok(minUp > 0.4, `min up ${minUp}`); assert.ok(d.p[1] > 4);
  });
  test(`${type}: gentle tilted takeoff does not flip`, () => {
    const d = make(type, 0.09); d.mode = 'angle'; run(d, 0.3, () => { d.rc.throttle = 0; });
    let minUp = 1; run(d, 4, (t) => { d.rc.pitch = 0.8; d.rc.roll = 0.3; d.rc.throttle = Math.min(1, t * 0.4); minUp = Math.min(minUp, d.matrix()[4]); });
    log(type, 'tilt takeoff min up', minUp.toFixed(2), 'h', d.p[1].toFixed(1)); assert.ok(minUp > 0.4, `min up ${minUp}`);
  });
}
test('an upside-down quad rests on the ground, not in it', () => {
  const d = make('dropper', 1); d.armed = false; d.q = [0, 0, 1, 0]; run(d, 3); log('inverted rest', d.p[1]); assert.ok(d.p[1] > 0.02 && d.speed < 0.1);
});

test('rotor damage: a chip is manageable, a broken rotor will not hold still, new props cure it', () => {
  const worst = (eff: number, mode: 'angle' | 'acro') => { const d = make('strike', 200); d.mode = mode; run(d, 1); d.eff[1] = eff; let tilt = 0; run(d, 6, () => { tilt = Math.max(tilt, Math.acos(Math.min(1, d.matrix()[4])) * DEG); }); return { d, tilt }; };
  const chip = worst(0.86, 'angle').tilt, half = worst(0.5, 'angle'), acro = worst(0.5, 'acro').tilt; log('tilt chip', chip.toFixed(1), 'half', half.tilt.toFixed(1), 'acro', acro.toFixed(1));
  assert.ok(chip < 4, `chip ${chip}`); assert.ok(half.tilt > 10 && half.tilt < 60, `half ${half.tilt}`); assert.ok(acro > half.tilt);
  half.d.eff.fill(1); run(half.d, 2); assert.ok(half.d.matrix()[4] > 0.998);
});

test('the six-rotor dropper lifts all its bombs, and stays up with a rotor nearly gone', () => {
  const a = AIRFRAMES.dropper; assert.equal(new Drone('dropper').n, 6); assert.ok(a.payload >= LOAD * 0.5, 'half a kilo each'); assert.equal(new Drone('strike').n, 4);
  const d = make('dropper', 60); d.mode = 'assist'; d.rc.throttle = 0.5; run(d, 2); d.eff[4] = 0.2; let low = 60, tilt = 0; run(d, 8, () => { low = Math.min(low, d.p[1]); tilt = Math.max(tilt, Math.acos(Math.min(1, d.matrix()[4])) * DEG); }); log('one rotor nearly gone: lowest', low.toFixed(1), 'tilt', tilt.toFixed(1)); assert.ok(low > 45 && tilt < 45, `${low} ${tilt}`);
  const e = make('dropper'), f = make('dropper'); f.setPayload(0); assert.ok(f.hoverThrottle < e.hoverThrottle - 0.03, 'lighter once they are gone');
});

test('let go of a turn and it stops turning and levels off, in every drone, hovering or flying on', () => {
  for (const type of ['strike', 'dropper', 'freestyle'] as const) for (const on of [0, 1]) for (const hold of [0.4, 1.5, 6]) {
    const d = new Drone(type); d.reset([0, 300, 0]); d.armed = true; d.mode = 'assist'; const stick = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 }; let back = 0, lean = 0, spin = 0;
    const fly = (s: number, yaw: number, look?: (t: number) => void) => { for (let f = 0; f < s * 60; f++) { const y = yaw - stick.yaw; stick.yaw += Math.sign(y) * Math.min(Math.abs(y), 3 / 60); d.rc = { ...stick, pitch: on }; if (type !== 'strike') steady(d, d.rc); run(d, 0.016); look?.(f / 60); } };
    const turn = 0.55 * (type === 'dropper' ? HEAVY_YAW : 1); fly(4, 0); fly(hold, turn); fly(4, 0, (t) => { const w = -d.w[1] * DEG; back = Math.max(back, -w); if (t > 1.1) { spin = Math.max(spin, Math.abs(w)); lean = Math.max(lean, Math.abs(Math.asin(d.matrix()[3])) * DEG); } });
    log(type, on ? 'forward' : 'hover', hold, 'still turning', spin.toFixed(1), 'swings back', back.toFixed(1), 'lean', lean.toFixed(1)); assert.ok(spin < 6 && back < 6, `${type} ${on} ${hold}: turns on at ${spin}, back at ${back}`); assert.ok(lean < 10, `${type} ${on} ${hold}: leans ${lean}`);
  }
});
