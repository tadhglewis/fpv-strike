// How long the built web version takes to load, and how much it downloads, in a hidden Chrome that has never seen it: node tools/godot/load.mjs [megabits a second, 0 for no limit] [mission ...]
// FRESH=1 loads as on a computer that has never run the game: each shader is made slightly different, so none comes out of the Mac's own store of finished ones.
// Pages, scripts and wasm are squeezed as a content network does it, the rest as it is. Bytes are counted by the server.
import { createServer } from 'node:http'; import { existsSync, readFileSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { brotliCompressSync, constants } from 'node:zlib'; import { launch, sleep } from '../video/cdp.mjs'; import { PROBE } from './probe.mjs';
const [mbit = '0', ...ids] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '../..'), list = ids.length ? ids : ['convoy', 'trench', 'homes', 'race-barns'];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' }, packed = new Map(); let bytes = 0, files = 0;
const find = (u) => [path.join(root, u.startsWith('/baked/') ? 'godot' : 'godot/build/web', u)].find((f) => existsSync(f) && statSync(f).isFile());
const body = (f) => { const t = types[path.extname(f)]; if (!t) return [readFileSync(f), false]; if (!packed.has(f)) packed.set(f, brotliCompressSync(readFileSync(f), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })); return [packed.get(f), true]; };
for (const f of ['game.wasm', 'game.js']) body(path.join(root, 'godot/build/web', f));
const srv = createServer((q, r) => { let u = path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (u === '/') u = '/index.html'; const f = find(u); if (!f) { r.statusCode = 404; r.end(); return; }
  let [b, small] = body(f); r.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream'); if (small) r.setHeader('Content-Encoding', 'br'); r.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); r.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  const m = !small && /^bytes=(\d+)-(\d+)$/.exec(q.headers.range ?? ''); if (m) { r.statusCode = 206; r.setHeader('Content-Range', `bytes ${m[1]}-${m[2]}/${b.length}`); b = b.subarray(+m[1], +m[2] + 1); } r.setHeader('Content-Length', b.length); bytes += b.length; files++; r.end(b); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const b = await launch({ port: 9518, profile: path.join(tmpdir(), 'fpv-compare-load'), width: 1280, height: 720, secure: true }), js = (x) => b.evaluate(x).catch(() => null);
const until = async (x, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(x)) return true; await sleep(50); } throw new Error(`waited ${s} s for ${x}`); }, said = (what, s) => { console.log(`${what.padEnd(26)} ${s.toFixed(1).padStart(5)} s  ${(bytes / 1e6).toFixed(0).padStart(4)} MB  ${files} files`); bytes = files = 0; };
const FRESH = `{const n=(1+Math.random()).toFixed(7),G=WebGL2RenderingContext.prototype,o=G.shaderSource,k=new WeakMap(),c=G.createShader;G.createShader=function(t){const s=c.call(this,t);if(s)k.set(s,t);return s};G.shaderSource=function(s,t){const f=k.get(s)===0x8b30;if(/void\\s+main\\s*\\(/.test(t))t=t.replace(/void\\s+main\\s*\\(\\s*(void)?\\s*\\)/,'void mainWas()')+'\\nvoid main(){ '+(f?'if (gl_FragCoord.x < -'+n+') discard; mainWas();':'mainWas(); gl_Position.x += '+n+'e-9;')+' }\\n';o.call(this,s,t)}}`;
try {
  if (process.env.FRESH) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: FRESH });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
  if (+mbit) { await b.send('Network.enable'); await b.send('Network.emulateNetworkConditions', { offline: false, latency: 25, downloadThroughput: +mbit * 125000, uploadThroughput: 2.5e6 }); }
  await b.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/?test` });
  await until('fpv?.up', 240); said('page to menu', (await js('performance.now()')) / 1000);
  await sleep(1500); if (bytes) said('(meanwhile, in the menu)', 0);
  for (const id of list) {
    const frames = `for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)`, there = `fpv.start('${id}');for(;;){await new Promise(r=>setTimeout(r,20));const s=fpv.state;if(s&&!s.busy&&(s.war?['pick','fly'].includes(s.war.phase):s.phase==='fly')&&performance.now()-t>300)break}`;
    const s = await b.evaluate(`(async()=>{const t=performance.now();${there};${frames};return (performance.now()-t)/1000})()`); await sleep(1500); said(id, s);
  }
} catch (e) { console.error(String(e).slice(0, 300)); }
await Promise.race([b.close(), sleep(2000)]); srv.close(); process.exit();
