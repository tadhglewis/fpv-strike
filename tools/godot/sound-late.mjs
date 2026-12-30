// How long after a key the sound comes: node tools/godot/sound-late.mjs [strike|reaper]. For the strike drone W is held (more thrust, so a higher note), for the Reaper Space is pressed (a rocket leaves). Nothing is heard.
// SAFARI=1 uses Safari's engine, in a small window (on a Mac, with Xcode's tools). HINT=<interactive|balanced|playback|seconds> asks the browser for another buffer than the build does. AT=<address> looks at a build that is hosted somewhere, WEB=<folder> at another build.
import { execFileSync, spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { launch, PATIENCE, sleep } from '../video/cdp.mjs'; import { serve } from './serve.mjs'; import { PROBE } from './probe.mjs';
const craft = process.argv[2] ?? 'strike', srv = process.env.AT ? { url: process.env.AT, close() {} } : await serve(), hint = process.env.HINT ? (Number(process.env.HINT) || process.env.HINT) : null; let code = 0;
/** Runs in the page. Keeps what each mixer sends to the speakers, and when; then finds where it changes after each key. */
const page = (craft, hint, mute) => {
  const taps = [], join = AudioNode.prototype.connect, Own = window.AudioContext, trace = window.trace = [], WORKLET = "registerProcessor('tape',class extends AudioWorkletProcessor{process([i]){const a=i[0]??new Float32Array(128),b=i[1]??a,o=new Float32Array(128);for(let k=0;k<128;k++)o[k]=(a[k]+b[k])/2;this.port.postMessage([currentTime,o]);return true}})".replace('process([i])', 'process([i])');
  window.AudioContext = class extends Own { constructor(o = {}) { super(hint ? { ...o, latencyHint: hint } : o); this.asked = o.latencyHint; } };
  AudioNode.prototype.connect = function (to, ...a) {
    if (!(to instanceof AudioDestinationNode) || this.tape) return join.call(this, to, ...a); const c = this.context, t = { c, parts: [], clock: [] }, end = c.createGain(); end.tape = 1; end.gain.value = mute ? 0 : 1; taps.push(t);
    c.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))).then(() => { const e = t.e = new AudioWorkletNode(c, 'tape'); e.port.onmessage = ({ data }) => { t.parts.push(data); if (t.parts.length > 9000) t.parts.splice(0, 3000); }; join.call(this, e); join.call(e, end); }); join.call(this, end); join.call(end, to); return to;
  };
  // When the game itself says something new to the page's mixer, for builds that have one
  const read = JSON.parse; JSON.parse = function (s, ...a) { const r = read.call(this, s, ...a); if (Array.isArray(r) && Array.isArray(r[0]) && typeof r[0][0] === 'number') trace.push([performance.now(), r]); return r; };
  const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, s) => { const t = performance.now(); while (performance.now() - t < s * 1000) { try { if (f()) return; } catch { /* not yet */ } await nap(50); } throw new Error('waited for ' + f); };
  const key = (type, code, keyCode) => { const c = document.getElementById('game'); c.focus(); c.dispatchEvent(new KeyboardEvent(type, { code, key: code, keyCode, bubbles: true, cancelable: true })); }, press = async (k, n, ms = 90) => { key('keydown', k, n); await nap(ms); key('keyup', k, n); };
  const middle = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; }, say = (a) => `${Math.round(middle(a))} ms (${a.map((x) => Math.round(x)).join(', ')})`;
  /** The samples between two moments on the audio clock */
  const cut = (t, from, to) => { const r = t.c.sampleRate, o = new Float32Array(Math.ceil((to - from) * r)); for (const [at, x] of t.parts) { const i = Math.round((at - from) * r); if (i >= 0 && i + 128 <= o.length) o.set(x, i); } return o; };
  /** The note of the motors, every 5 ms: how far apart the wave repeats */
  const note = (x, r) => { const L = Math.round(r * 0.03), out = []; for (let i = 0; i + L * 2 < x.length; i += Math.round(r * 0.005)) { let best = 0, at = 0; for (let g = Math.floor(r / 1300); g <= r / 250; g++) { let a = 0, b = 0, c = 0; for (let k = 0; k < L; k += 2) { const p = x[i + k], q = x[i + k + g]; a += p * q; b += p * p; c += q * q; } const s = a / Math.sqrt(b * c + 1e-12); if (s > best + 0.02) { best = s; at = g; } } out.push([(i + L / 2) / r, r / at]); } return out; };
  const loud = (x, r) => { const L = Math.round(r * 0.005), out = []; for (let i = 0; i + L <= x.length; i += L) { let e = 0; for (let k = 0; k < L; k++) e += x[i + k] ** 2; out.push([i / r, Math.sqrt(e / L)]); } return out; };
  const go = async () => {
    await until(() => fpv.up, 60 * 8); await nap(800); fpv.start('convoy'); await until(() => fpv.war.phase === 'pick', 60 * 8); await nap(1500); await press(...{ strike: ['Digit1', 49], reaper: ['Digit3', 51] }[craft]); await nap(600); await press('Enter', 13); await until(() => fpv.war.phase === 'fly', 60); await nap(1500);
    if (craft === 'strike') { await press('Enter', 13); await press('KeyW', 87, 1200); await nap(1200); } else await nap(2000);
    const keys = [], frames = []; let was = performance.now(); const f = () => { const n = performance.now(); frames.push(n - was); was = n; requestAnimationFrame(f); }; requestAnimationFrame(f);
    for (let i = 0; i < 6; i++) {
      const t = taps.map((q) => { const s = q.c.getOutputTimestamp?.() ?? {}; return { ctx: q.c.currentTime, out: s.contextTime, at: s.performanceTime }; }); keys.push([performance.now(), t]);
      if (craft === 'strike') { await press('KeyW', 87, 500); await press('KeyS', 83, 350); await nap(900); } else { await press('Space', 32); await nap(2300); }
    }
    const lines = [];
    taps.forEach((q, n) => {
      const r = q.c.sampleRate, tap = [], ear = [];
      for (const [at, t] of keys) {
        const now = t[n].ctx, x = cut(q, now - 0.4, now + 0.9); let hit = null;
        if (craft === 'strike') { const p = note(x, r), base = middle(p.filter(([s]) => s < 0.39).map((v) => v[1])); hit = p.find(([s, hz], i) => s > 0.39 && [0, 1, 2].every((k) => p[i + k]?.[1] > base * 1.04 && p[i + k][1] < base * 1.9)); }
        else { const p = loud(x, r), top = Math.max(...p.filter(([s]) => s < 0.39).map((v) => v[1])); hit = p.find(([s, v]) => s > 0.39 && v > top * 1.6 && v > 1e-4); }
        if (!hit) continue; const s = (hit[0] - 0.4) * 1000; tap.push(s); if (t[n].at) ear.push(s + (t[n].ctx - t[n].out) * 1000 + (t[n].at - at)); // what is computed now is heard later: the clock says which moment is coming out
      }
      if (tap.length) lines.push(`mixer ${n} (${r} Hz, asked for ${q.c.asked}, base ${Math.round(q.c.baseLatency * 1000)} ms, output ${Math.round((q.c.outputLatency ?? NaN) * 1000)} ms): key to mixed ${say(tap)}, key to speakers ${say(ear)}`);
    });
    const told = []; for (const [at] of keys) { const m = trace.filter(([t]) => t > at && t < at + 900); if (craft === 'reaper') { const h = m.find(([, r]) => r.some((q) => q[0] === 0 && q[3] === 5)); if (h) told.push(h[0] - at); } else { const seen = new Map(); for (const [t, r] of trace) { if (t > at + 900) break; let up = false; for (const q of r) if (q[0] === 2 && q[3] > 1) { if (t <= at) seen.set(q[1], q[3]); else if (seen.has(q[1]) && q[3] > seen.get(q[1]) * 1.04 && q[3] < 9) up = true; } if (up) { told.push(t - at); break; } } } }
    if (told.length) lines.push(`key to the game telling the page ${say(told)}`); const s = frames.sort((a, b) => a - b); lines.push(`frames: middle ${middle(s).toFixed(1)} ms, slowest 1% ${s[Math.floor(s.length * 0.99)].toFixed(0)}`, JSON.stringify(fpv.war)); return lines.join('\n');
  };
  window.late = ''; window.lateGo = () => { go().then((s) => { window.late = s; }, (e) => { window.late = 'FAILED ' + e; }); return ''; };
};
const code_ = (mute) => `(${page})(${JSON.stringify(craft)},${JSON.stringify(hint)},${mute});${PROBE}`;
console.log(`${craft}, ${process.env.SAFARI ? "Safari's engine" : 'Chrome'}${hint ? `, hint ${hint}` : ''}, ${process.env.WEB ?? process.env.AT ?? 'this build'}`);
if (process.env.SAFARI) {
  const bin = path.join(tmpdir(), 'fpv-try-safari'), steps = path.join(tmpdir(), 'fpv-late-steps'), first = path.join(tmpdir(), 'fpv-late-first.js'); execFileSync('swiftc', ['-O', path.join(import.meta.dirname, 'try-safari.swift'), '-o', bin], { stdio: 'ignore' });
  writeFileSync(first, code_(true)); writeFileSync(steps, ['until 60 window.fpvDo', 'js lateGo()', 'until 100 window.late', 'js late'].join('\n'));
  await new Promise((ok) => { const p = spawn(bin, [`${srv.url}?test`, steps], { stdio: 'inherit', env: { ...process.env, FIRST: first } }), t = setTimeout(() => { console.log('CUT SHORT'); p.kill(); }, 130000); p.on('exit', () => { clearTimeout(t); ok(); }); });
} else {
  const b = await launch({ port: +(process.env.PORT ?? 9522), profile: path.join(tmpdir(), `fpv-sound-late-${process.env.PORT ?? ''}`), width: 1280, height: 720, secure: true });
  try { await b.send('Page.addScriptToEvaluateOnNewDocument', { source: code_(false) }); await b.send('Page.navigate', { url: `${srv.url}?test` }); const t = Date.now(); let on = false; for (;;) { if (Date.now() - t > 100e3 * PATIENCE) throw new Error('took too long'); if (!on) on = await b.evaluate('!!window.fpvDo&&(lateGo(),true)').catch(() => false); const s = on && await b.evaluate('late').catch(() => ''); if (s) { console.log(s); break; } await sleep(200); } } catch (e) { console.log(String(e)); code = 1; }
  await Promise.race([b.close(), sleep(2000)]);
}
srv.close(); process.exit(code);
