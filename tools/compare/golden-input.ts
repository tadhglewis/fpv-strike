// Plays made-up radios, gamepads and keys to the original input code, calibration included, for the Godot port to replay: npx tsx tools/compare/golden-input.ts
import { writeFileSync } from 'node:fs';
import { rng } from '../../src/noise';
interface Pad { id: string; mapping: string; connected: boolean; axes: number[]; buttons: { pressed: boolean }[] }
const heard: Record<string, ((e: unknown) => void)[]> = {}, store = new Map<string, string>(); let pads: Pad[] = [], focus = true;
Object.assign(globalThis, { addEventListener: (n: string, f: (e: unknown) => void) => (heard[n] ??= []).push(f), localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } }, document: { hasFocus: () => focus } });
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const { Input, Wizard, presetFor, STICKS, SWITCHES } = await import('../../src/input');
const pad = (id: string, axes: number[], buttons = 0, standard = false): Pad => ({ id, mapping: standard ? 'standard' : '', connected: true, axes, buttons: Array.from({ length: buttons }, () => ({ pressed: false })) });
const copy = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;

const runs: unknown[] = [];
/** One player at one computer. Every step is kept with what the original made of it. */
function run(name: string, f: (s: { step: (dt?: number, todo?: string, arg?: string) => void; hold: (sec: number) => void; keys: (...k: string[]) => void; input: InstanceType<typeof Input>; wiz: () => InstanceType<typeof Wizard> | null }) => void) {
  store.clear(); pads = []; focus = true; for (const k of Object.keys(heard)) delete heard[k];
  let input = new Input(), wiz: InstanceType<typeof Wizard> | null = null, ended: boolean | null = null, held: string[] = [], was = '', dt0 = 1 / 20; const steps: unknown[] = [];
  const step = (dt = dt0, todo = '', arg = '') => {
    if (todo === 'wizard') { ended = null; wiz = new Wizard(input, (ok) => { ended = ok; }); }
    if (todo === 'next') wiz!.next(); if (todo === 'skip') wiz!.skip(); if (todo === 'cancel') wiz!.cancel();
    if (todo === 'reset') input.reset(arg); if (todo === 'keyboard') input.useKeyboard = arg === 'on'; if (todo === 'again') { input = new Input(); wiz = null; for (const code of held) input.keys.add(code); }
    for (const q of pads) q.axes = q.axes.map((v) => Math.round(v * 4096) / 4096); // steps as fine as a radio's, and exact when Godot reads them back
    const c = input.read(dt), p = input.pad(), on = input.config(p), v = wiz && input.wizard === wiz ? wiz.view : null, now = JSON.stringify([pads, held, focus]);
    steps.push(copy({ dt, todo, arg, ...(now !== was ? { pads: pads.map((q) => ({ id: q.id, standard: q.mapping === 'standard', axes: q.axes, buttons: q.buttons.map((b) => b.pressed) })), keys: held, focus } : {}),
      out: { sticks: STICKS.map((k) => c[k]), events: c.events, source: c.source, id: c.id ?? '', centering: c.centering, switches: c.switches, pad: p?.id ?? '', config: on ?? {}, has: SWITCHES.map((k) => input.hasSwitch(k)), stand: SWITCHES.map((k) => !!p && !!on?.switches[k] && Input.switchOn(p, on.switches[k]!)), said: input.diagnose(), ended, view: v && { id: v.id, title: v.title, text: v.text, manual: !!v.manual, sw: !!v.sw, n: v.n, of: v.of, wait_rest: v.waitRest, hold: v.hold, error: v.error ?? '' } } }));
    was = now;
  };
  f({ step, hold: (sec) => { for (let t = 0; t < sec; t += dt0) step(); }, keys: (...k) => { for (const code of held) if (!k.includes(code)) heard.keyup.forEach((h) => h({ code })); for (const code of k) if (!held.includes(code)) heard.keydown.forEach((h) => h({ code, preventDefault: () => 0, target: null })); held = k; }, get input() { return input; }, wiz: () => wiz });
  runs.push({ name, steps }); console.log(`${name}: ${steps.length} steps`);
}
const POCKET = 'RadioMaster Pocket Joystick (Vendor: 1209 Product: 4f54)', ODD = 'FrSky Taranis Joystick (Vendor: 0483 Product: 5710)', PLAY = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';

run('keyboard', ({ step, hold, keys }) => { step(0); hold(0.2); keys('ArrowRight', 'ArrowUp', 'KeyW'); hold(0.5); keys('ArrowLeft', 'ArrowRight', 'KeyA', 'KeyS'); hold(0.6); keys('KeyD', 'ArrowDown'); step(1 / 60); step(1 / 144); hold(0.4); keys(); hold(0.5); focus = false; step(); });
for (const id of [POCKET, 'ExpressLRS Joystick (Vendor: e502 Product: bbab)', '1209-4f54-EdgeTX Radio', 'e502-bbab-ELRS', 'OpenTX Radio', ODD]) run(`flying ${id}`, ({ step }) => {
  const r = rng(id.length); pads = [pad(id, Array(8).fill(0), 24)];
  for (let i = 0; i < 150; i++) { const p = pads[0], k = Math.floor(r() * 8); p.axes[k] = [r() * 2 - 1, r() * 0.04 - 0.02, 1, -1, 0, 0.5, 0.125][Math.floor(r() * 7)]; if (r() < 0.2) p.buttons[Math.floor(r() * 24)].pressed = r() < 0.5; step(1 / 60); }
  step(1 / 60, 'keyboard', 'on'); step(1 / 60); step(1 / 60, 'keyboard', 'off'); step(1 / 60, 'reset', id); step(1 / 60);
});
run('gamepad', ({ step }) => { const r = rng(5); pads = [pad(PLAY, [0, 0, 0, 0], 17, true)]; for (let i = 0; i < 200; i++) { const p = pads[0]; p.axes[Math.floor(r() * 4)] = r() * 2.02 - 1.01; const b = [0, 9, 3, 2, 6][Math.floor(r() * 5)]; if (r() < 0.4) p.buttons[b].pressed = !p.buttons[b].pressed; step(1 / 60); } });
run('plugged in later, and which one', ({ step }) => { step(); pads = [pad('Tiny', [0.5, 0.2])]; step(); pads.push(pad(PLAY, [0.3, 0, 0, 1], 17, true)); step(); pads.push(pad(POCKET, [0.3, 0.1, -1, 0, 1, -1, 0, 0], 24)); step(); step(); pads.pop(); step(); pads = []; step(); });

/** A radio in someone's hands: the channel of each stick and switch, and how far it goes. */
function calibrate(name: string, id: string, ch: { throttle: number; yaw: number; pitch: number; roll: number }, how: (h: { move: (i: number, v: number, sec?: number) => void; button: (i: number, on: boolean, sec?: number) => void; next: () => void; skip: () => void; hold: (sec: number) => void; step: (dt?: number, todo?: string, arg?: string) => void }) => void, span = [-1, 1], off = 0, turned = 1) {
  run(name, ({ step, hold }) => {
    const [lo, hi] = span, axes = [0, 0, 0, 0, -1, -1, -1, 0].map((v, i) => (i < 4 ? off : v)), p = pad(id, axes, 24); axes[ch.throttle] = turned > 0 ? lo : hi; pads = [p]; const jit = rng(3);
    const move = (i: number, v: number, sec = 0.3) => { const a = p.axes[i]; for (let k = 1; k <= 4; k++) { p.axes[i] = a + (v - a) * k / 4; step(); } for (let t = 0; t < sec; t += 0.05) { p.axes[i] = v + (jit() - 0.5) * 0.004; step(); } p.axes[i] = v; };
    const h = { move, button: (i: number, on: boolean, sec = 0.3) => { p.buttons[i].pressed = on; hold(sec); }, next: () => step(1 / 20, 'next'), skip: () => step(1 / 20, 'skip'), hold, step };
    const round = () => { for (const i of Object.values(ch)) { const home = p.axes[i]; move(i, hi, 0.05); move(i, lo, 0.05); move(i, home, 0.05); } };
    step(1 / 20, 'wizard'); hold(0.2); h.next(); round(); h.next(); hold(0.2);
    const full = (k: keyof typeof ch) => { const i = ch[k], home = p.axes[i], up = turned > 0 ? hi : lo; move(i, home + (up - home) * 0.4, 0.6); move(i, up, 0.6); hold(0.2); move(i, home, 0.3); }; full('throttle'); full('yaw'); full('pitch'); full('roll');
    how(h); hold(0.3); for (const i of Object.values(ch)) { move(i, lo + 0.1, 0.05); move(i, 0.3, 0.05); } p.axes[4] = 0.9; hold(0.1); p.axes[4] = -1; hold(0.1);
    step(1 / 20, 'again'); hold(0.2); step(1 / 20, 'reset', id); hold(0.1); step(1 / 20, 'again'); hold(0.1);
  });
}
calibrate('calibrating with four switches on axes', ODD, { throttle: 0, yaw: 3, pitch: 2, roll: 1 }, ({ move, hold }) => { move(4, 1, 0.7); move(5, 0, 0.7); move(6, 1, 0.7); move(7, -1, 0.7); hold(0.2); });
calibrate('calibrating a turned radio with buttons', POCKET, { throttle: 2, yaw: 3, pitch: 1, roll: 0 }, ({ move, button, skip, hold }) => { skip(); hold(0.2); button(3, true, 0.2); button(3, false, 0.3); button(9, true, 1); move(6, 1, 0.7); hold(0.2); }, [-0.82, 0.86], 0.04, -1);
calibrate('calibrating and skipping every switch', 'OpenTX Radio', { throttle: 5, yaw: 0, pitch: 4, roll: 1 }, ({ skip, hold }) => { for (let i = 0; i < 4; i++) { hold(0.1); skip(); } });
run('calibrating goes wrong', ({ step, hold }) => {
  step(1 / 20, 'wizard'); step(1 / 20, 'next'); step(1 / 20, 'skip'); pads = [pad(ODD, [0, 0, -1, 0, -1, -1, -1, -1], 24)]; hold(0.1); step(1 / 20, 'skip'); step(1 / 20, 'next'); hold(0.1); for (const v of [1, -1, 0]) { pads[0].axes[0] = v; pads[0].axes[1] = v; step(); } step(1 / 20, 'next'); step(); step();
  for (const v of [1, -1, 0]) { pads[0].axes[3] = v; pads[0].axes[2] = v || -1; step(); } step(1 / 20, 'next'); step(); pads[0].axes[3] = 0.9; hold(1); step(1 / 20, 'next'); pads = []; hold(0.1); pads = [pad(POCKET, [0, 0, -1, 0, -1, -1, -1, -1], 24)]; hold(0.1);
  step(1 / 20, 'wizard'); hold(0.1); step(1 / 20, 'cancel'); hold(0.1);
});
const names = [POCKET, ODD, PLAY, 'ExpressLRS Joystick', 'My ELRS thing', '1209-4f54-Radio', 'e502-bbab-x', 'radiomaster TX16S', 'EDGETX', 'opentx', 'Pocket elrs', 'xbox', ''];
writeFileSync(new URL('../../godot/test/golden-input.json', import.meta.url), JSON.stringify({ runs, presets: names.map((n) => [n, presetFor(n) ?? {}]) }));
