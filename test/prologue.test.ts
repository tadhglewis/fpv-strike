// The first flight, flown start to finish on the real map with the real physics, by people of different skill holding different things.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Cue } from '../src/prologue.ts';
type Dev = 'keys' | 'pad' | 'radio';
const store: Record<string, string> = {}, on: Record<string, ((e: unknown) => void)[]> = {}; let device: object | null = null;
globalThis.addEventListener = ((n: string, f: (e: unknown) => void) => { (on[n] ??= []).push(f); }) as never;
globalThis.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } as Storage;
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', getGamepads: () => [device] }, configurable: true });
const [{ Input }, { PROLOGUE, WORDS, spokenPrologue, keyFor, stickFor }, { realWorld }, { Game }, { DEFAULT_TUNE }, { sideOf, linesOf, spokenLines, MISSIONS }, P] = await Promise.all([import('../src/input.ts'), import('../src/prologue.ts'), import('./realworld.ts'), import('../src/game.ts'), import('../src/physics.ts'), import('../src/missions.ts'), import('../src/progress.ts')]);

/** Something to hold. `push` takes what the picture on screen shows and does that, and lets go of everything else. */
function hands(kind: Dev) {
  const axes = kind === 'pad' ? [0, 0, 0, 0] : [0, 0, -1, 0, -1, -1, -1], buttons = Array.from({ length: 17 }, () => ({ pressed: false })); device = kind === 'keys' ? null : { id: kind === 'pad' ? 'Pad' : 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)', mapping: kind === 'pad' ? 'standard' : '', connected: true, axes, buttons };
  for (const k in on) delete on[k]; const input = new Input(), down = new Set<string>(), key = (code: string, now: boolean) => { if (now === down.has(code)) return; if (now) down.add(code); else down.delete(code); for (const f of on[now ? 'keydown' : 'keyup'] ?? []) f({ code, preventDefault() {}, target: null }); }; let up = false;
  const NAMES: Record<string, string> = { ENTER: 'Enter', '\u2191': 'ArrowUp', '\u2193': 'ArrowDown', '\u2190': 'ArrowLeft', '\u2192': 'ArrowRight', W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD' };
  return { input, push(c: Cue | null, flying: boolean) {
    up ||= flying; const p = c?.push ?? []; if (kind === 'keys') { const want = new Set(p.map((x) => NAMES[keyFor(x, 'keys')])); for (const k of Object.values(NAMES)) key(k, want.has(k)); return; }
    const v = (a: string) => p.find((x) => x.axis === a)?.dir ?? 0, arm = p.some((x) => x.axis === 'arm'); if (kind === 'pad') { axes[0] = v('yaw') * 0.8; axes[1] = -v('throttle'); axes[2] = v('roll'); axes[3] = -v('pitch'); buttons[9].pressed = arm; return; }
    axes[0] = v('roll'); axes[1] = v('pitch'); axes[2] = up ? v('throttle') : v('throttle') || -1; axes[3] = v('yaw') * 0.8; if (arm) axes[4] = 1;
  } };
}
type Run = Awaited<ReturnType<typeof flight>>;
/** Flies it. `act` turns the picture on screen into what the pilot does, a moment later. */
async function flight(kind: Dev, act: (c: Cue | null, s: { id: string; t: number; g: Run['g'] }) => Cue | null, limit = 600) {
  const quiet = () => new Proxy({ shake: 0, wind: [0, 0, 0] } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: (o, k, v) => { o[k as string] = v; return true; } }), game = new Game(await realWorld('lowlands'), quiet() as never, quiet() as never, PROLOGUE, DEFAULT_TUNE), G = game.guide!, H = hands(kind), dt = 1 / 60, at: Record<string, number> = {}, said = new Set<string>(), shown = new Set<string>(); let t = 0, help = 0, helped = ''; const late: (Cue | null)[] = [];
  let ctl = H.input.read(dt); H.input.on('key', (k) => { if (k === 'Enter' && game.phase === 'fly') game.tryArm(ctl, true); }); game.launch('strike');
  while (game.phase !== 'over' && t < limit) {
    if (game.phase === 'fly') { const id = G.at; at[id] ??= t; late.push(G.cue); H.push(act(late.length > 18 ? late.shift()! : null, { id, t: t - at[id], g: game }), game.drone.armed && !game.drone.onGround); ctl = H.input.read(dt); G.drive(ctl, H.input.hasSwitch('arm')); if (G.help > help) { help = G.help; helped = id; } if (G.cue) for (const p of G.cue.push) shown.add(keyFor(p, G.input, G.armSwitch)); }
    game.update(dt * G.pace, ctl, { x: 0, y: 1e5, z: 0 } as never); if (game.director!.line) said.add(game.director!.line); t += dt;
  }
  return { g: game, G, t, at, help, helped, said, shown, crashes: G.crashes };
}
const report = (n: string, r: Run) => console.log(n, r.g.phase, `${r.t.toFixed(0)}s`, `help ${r.help.toFixed(2)} ${r.helped}`, `crashes ${r.crashes}`, `hit ${r.G.hitAt.toFixed(1)}`, Object.entries(r.at).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '));

for (const kind of ['keys', 'pad', 'radio'] as const) test(`doing only what the screen shows is enough: ${kind}`, async () => {
  const r = await flight(kind, (c) => c); report(kind, r); assert.equal(r.g.result?.win, true, `stopped at ${r.G.at}`); assert.deepEqual(Object.keys(r.at), PROLOGUE.stages!.map((s) => s.id).slice(0, -1), 'every step was flown'); assert.ok(r.crashes <= 1); assert.ok(r.help < 0.5, `needed help with ${r.helped}`); assert.ok(r.t > 90 && r.t < 240, `took ${r.t}`); assert.ok(r.G.hitAt > 8);
  const all = [...r.said].join(' '), other = kind === 'keys' ? /stick|throttle down|yaw/i : /Hold [A-Z]\b|arrow/; assert.doesNotMatch(all, other, 'only this device is named');
});
test('a beginner who hesitates, and lets go every few seconds, still gets there unaided, in under five minutes', async () => { const r = await flight('keys', (c, s) => (s.t > 4 && s.t % 4 < 2.2 ? c : null)); report('slow', r); assert.equal(r.g.result?.win, true); assert.ok(r.crashes <= 2); assert.ok(r.t > 140 && r.t < 290, `took ${r.t}`); });
test('someone who does nothing is helped through every step', async () => { const r = await flight('keys', () => null); report('nothing', r); assert.equal(r.g.result?.win, true, `stuck at ${r.G.at}`); assert.ok(r.t < 480, `took ${r.t}`); });
test('someone holding the wrong thing all the time still gets there', async () => { for (const push of [[{ axis: 'throttle', dir: -1 }], [{ axis: 'pitch', dir: 1 }, { axis: 'throttle', dir: -1 }], [{ axis: 'yaw', dir: 1 }, { axis: 'throttle', dir: 1 }]] as Cue['push'][]) { const r = await flight('keys', () => ({ text: '', push })); report('wrong', r); assert.equal(r.g.result?.win, true, `stuck at ${r.G.at}`); } });
test('a crash costs seconds, and the flight goes on from there', async () => {
  let wrecked = 0, back = 0, was: number[] = [], where: number[] = []; const r = await flight('keys', (c, s) => { const d = s.g.drone; if (s.id === 'village' && s.t > 3 && !wrecked) { wrecked = s.g.time; was = [...d.p]; d.crashed = true; } else if (wrecked && !back && !d.crashed && d.armed) { back = s.g.time; where = [...d.p]; } return c; });
  report('crash', r); assert.equal(r.g.result?.win, true); assert.ok(back - wrecked < 2.5, `${back - wrecked}`); assert.ok(Math.hypot(was[0] - where[0], was[2] - where[2]) < 40, 'close to where it went down'); assert.equal(r.crashes, 1);
});

test('new players only', () => {
  delete store['last-mile.progress.v1']; assert.equal(P.hasProgress(), false); P.saveProgress(P.blank()); assert.equal(P.hasProgress(), true, 'skipping counts'); const p = P.blank(); P.record(p, PROLOGUE, { win: true, score: 1, time: 1, used: 1 }); assert.equal(P.next(p, 'war', MISSIONS)!.id, 'convoy', 'the campaign still starts at its first mission');
  assert.ok(!MISSIONS.includes(PROLOGUE), 'not on the campaign map'); assert.equal(sideOf(PROLOGUE), 'war');
});
test('its lines are on the list to record, and read like the others', () => {
  const all = spokenLines().map((l) => `${l.who}|${l.text}`), mine = [...linesOf(PROLOGUE), ...spokenPrologue()]; assert.ok(mine.length > 20); for (const l of mine) { assert.ok(all.includes(`${l.who}|${l.text}`), l.text); const n = l.text.split(' ').length; assert.ok(n >= 3 && n <= 17, `${n} words: ${l.text}`); assert.match(l.text, /^[A-Z][A-Za-z' ,.!?-]*[.!?]$/, l.text); }
  assert.equal(new Set(all).size, all.length); for (const [id, [keys, pad, radio]] of Object.entries(WORDS)) { if (id === 'hands' || id === 'missed' || id === 'aim' || id === 'another') continue; assert.doesNotMatch(keys, /stick/i, id); assert.doesNotMatch(pad + radio, /\b[WASD]\b|arrow/, id); }
  for (const s of PROLOGUE.stages!) { assert.ok((s.radio?.length ?? 0) <= 2); for (const g of s.goals) { assert.ok(g.text!.length <= 40); assert.ok((g.mark ?? '').length <= 12); } } assert.equal(stickFor({ axis: 'pitch', dir: 1 }, 'radio'), 'PITCH');
});
