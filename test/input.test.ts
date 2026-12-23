import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener = () => {};
const store: Record<string, string> = {};
globalThis.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } as Storage;
const pad = { id: 'EdgeTX Radio', mapping: '', connected: true, axes: [0, 0, 0, 0, 0, 0, 0, 0], buttons: Array.from({ length: 24 }, () => ({ pressed: false })) };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [null, pad] }, configurable: true });
const { Input, Wizard } = await import('../src/input.ts');

test('wizard learns a shuffled, reversed radio layout with switches', () => {
  // roll=axis5, pitch=axis0 reversed, throttle=axis2 reversed, yaw=axis1; arm = axis 6; fire = momentary button 3
  const set = (r: number, p: number, t: number, y: number) => { pad.axes[5] = r; pad.axes[0] = -p; pad.axes[2] = -t; pad.axes[1] = y * 0.9 + 0.02; };
  set(0, 0, -1, 0); pad.axes[6] = -1; pad.axes[7] = -1;
  const inp = new Input(); let done: boolean | null = null; const w = new Wizard(inp, (ok) => { done = ok; });
  const tick = (n = 40) => { for (let i = 0; i < n; i++) inp.read(1 / 60); };
  tick(2); w.next();
  set(1, 1, 1, 1); tick(2); set(-1, -1, -1, -1); tick(2); set(0, 0, -1, 0); tick(2); w.next();
  assert.equal(w.step.id, 'throttle'); tick();
  assert.equal(w.step.id, 'throttle', 'does not capture at rest');
  for (const v of [[0, 0, 1, 0], [0, 0, -1, 1], [0, 1, -1, 0], [1, 0, -1, 0]] as [number, number, number, number][]) { set(...v); tick(); set(0, 0, -1, 0); tick(5); }
  assert.equal(w.step.id, 'arm'); pad.axes[6] = 1; tick(); assert.equal(w.step.id, 'fire');
  tick(3); pad.buttons[3].pressed = true; tick(6); pad.buttons[3].pressed = false; tick(6);
  assert.equal(w.step.id, 'mode'); w.skip(); w.skip(); assert.equal(done, true);
  set(1, 0.5, 1, -1); let r = inp.read(1 / 60);
  assert.ok(r.roll > 0.98 && Math.abs(r.pitch - 0.5) < 0.02 && r.throttle > 0.99 && r.yaw < -0.95, JSON.stringify(r));
  set(0, 0, -1, 0); r = inp.read(1 / 60);
  assert.ok(r.throttle < 0.01 && r.roll === 0 && r.yaw === 0 && r.switches.arm === true);
  pad.axes[6] = -1; r = inp.read(1 / 60); assert.deepEqual(r.events, [{ name: 'arm', on: false, momentary: false }]);
  pad.buttons[3].pressed = true; r = inp.read(1 / 60); assert.equal(r.events[0].name, 'fire'); assert.ok(r.events[0].on);
  assert.ok(localStorage.getItem('fpv-strike.input.v1')!.includes('EdgeTX Radio'));
});

test('RadioMaster Pocket works uncalibrated over Bluetooth and USB, in Chromium and Safari', () => {
  // [id, axis order of channels 1-7 as the browser reports them]
  const cases: [string, number[]][] = [
    ['ExpressLRS Joystick (Vendor: e502 Product: bbab)', [0, 1, 4, 5, 2, 3, 6]], ['e502-bbab-ELRS Joystick', [0, 1, 5, 3, 2, 4]],
    ['Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', [0, 1, 2, 3, 4, 5, 6]], ['1209-4f54-Radiomaster Pocket Joystick', [0, 1, 2, 3, 4, 5]],
  ];
  const old = pad.id;
  for (const [id, ch] of cases) {
    pad.id = id; const inp = new Input(), set = (...v: number[]) => { pad.axes.fill(0); v.forEach((x, i) => { if (ch[i] !== undefined) pad.axes[ch[i]] = x; }); };
    set(0, 0, -1, 0, -1, 0.0006, -1); let r = inp.read(1 / 60);
    assert.ok(r.throttle === 0 && r.roll === 0 && r.pitch === 0 && r.yaw === 0, id); assert.deepEqual([r.switches.arm, r.switches.mode], [false, false], 'centred switch is off');
    set(1, -1, 1, 0.5, 1, 1, -1); r = inp.read(1 / 60);
    assert.ok(r.roll > 0.99 && r.pitch < -0.99 && r.throttle > 0.99 && Math.abs(r.yaw - 0.5) < 0.02, id); assert.deepEqual(r.events.map((e) => e.name), ['arm', 'mode']);
    inp.save(); assert.ok(!new Input().saved[id], 'presets are not frozen into storage');
  }
  pad.id = old;
});
