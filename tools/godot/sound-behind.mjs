// How far each of the page's audio clocks falls behind, in Safari's engine: node tools/godot/sound-behind.mjs [mission] [seconds]. AT and WEB as in sound-late.mjs. Nothing is heard.
// Safari never makes up for it: what it missed is played as silence, and from then on everything comes that much later (RemoteAudioDestination in WebKit). So the worst moment so far is how late the sound is now.
import { execFileSync, spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { serve } from './serve.mjs'; import { PROBE } from './probe.mjs';
const [id = 'convoy', secs = '30'] = process.argv.slice(2), srv = process.env.AT ? { url: process.env.AT, close() {} } : await serve();
const page = () => {
  const Own = window.AudioContext, join = AudioNode.prototype.connect, all = window.clocks = [];
  AudioNode.prototype.connect = function (to, ...a) { if (!(to instanceof AudioDestinationNode)) return join.call(this, to, ...a); const g = this.context.createGain(); g.gain.value = 0; join.call(this, g); join.call(g, to); return to; };
  window.AudioContext = class extends Own { constructor(...a) { super(...a); all.push({ c: this, born: performance.now(), low: [], worst: 0, at: 0, big: [] }); } };
  setInterval(() => { const n = performance.now(); for (const q of all) { if (q.c.state !== 'running') { q.low = []; continue; } const lag = n - q.c.currentTime * 1000; q.low.push([n, lag]); while (q.low[0][0] < n - 3000) q.low.shift(); const b = lag - Math.min(...q.low.map((x) => x[1])); if (b > 15) q.big.push([Math.round(n), Math.round(b)]); if (b > q.worst) { q.worst = b; q.at = n; } } }, 4);
  window.behind = (name) => `${name} at ${(performance.now() / 1000).toFixed(1)} s: ` + all.map((q, i) => `clock ${i} (${q.c.state}, output ${Math.round((q.c.outputLatency ?? NaN) * 1000)} ms) worst ${Math.round(q.worst)} ms at ${(q.at / 1000).toFixed(1)} s, over 15 ms ${q.big.length} looks`).join(' | ') + ` | page says ${JSON.stringify(window.fpvShell?.sound?.how?.() ?? null)}`;
  window.press = (code, keyCode, up = 90) => { const c = document.getElementById('game'), k = (t) => c.dispatchEvent(new KeyboardEvent(t, { code, key: code, keyCode, bubbles: true, cancelable: true })); c.focus(); k('keydown'); if (up) setTimeout(() => k('keyup'), up); return ''; };
};
const bin = path.join(tmpdir(), 'fpv-try-safari'), steps = path.join(tmpdir(), 'fpv-behind-steps'), first = path.join(tmpdir(), 'fpv-behind-first.js'); execFileSync('swiftc', ['-O', path.join(import.meta.dirname, 'try-safari.swift'), '-o', bin], { stdio: 'ignore' });
writeFileSync(first, `(${page})();${PROBE}`);
writeFileSync(steps, ['until 60 window.fpv?.up', "js behind('menu')", `js (fpv.start('${id}'),'')`, `until 60 fpv.war?.phase==='pick'`, "js behind('map is up')", "js press('Digit1',49)", 'wait 0.6', "js press('Enter',13)", `until 15 fpv.war?.phase==='fly'`, 'wait 0.5', "js press('Enter',13)", "js press('KeyW',87,1500)", ...Array.from({ length: Math.ceil(+secs / 10) }, () => ['wait 10', "js behind('flying')"]).flat()].join('\n'));
await new Promise((ok) => { const p = spawn(bin, [`${srv.url}?test`, steps], { stdio: 'inherit', env: { ...process.env, FIRST: first } }), t = setTimeout(() => { console.log('CUT SHORT'); p.kill(); }, 150000); p.on('exit', () => { clearTimeout(t); ok(); }); });
srv.close(); process.exit(0);
