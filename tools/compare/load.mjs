// How long each version takes to load, and how much it downloads, in a hidden Chrome that has never seen it: node tools/compare/load.mjs <original|godot> [megabits a second, 0 for no limit] [mission ...]
// FRESH=1 loads as on a computer that has never run the game: each shader is made slightly different, so none comes out of the Mac's own store of finished ones.
// Both are served the same way: pages, scripts and wasm squeezed as a content network does it, the rest as it is. Bytes are counted by the server.
import { createServer } from 'node:http'; import { existsSync, readFileSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { brotliCompressSync, constants } from 'node:zlib'; import { build } from 'vite'; import { launch, sleep } from '../video/cdp.mjs'; import { PROBE } from '../godot/probe.mjs';
const [name, mbit = '0', ...ids] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '../..'), dist = path.join(tmpdir(), 'fpv-original-build'), ours = name === 'godot', list = ids.length ? ids : ['convoy', 'trench', 'homes', 'race-barns'];
if (!ours && !existsSync(path.join(dist, 'index.html'))) await build({ root, logLevel: 'error', configFile: false, publicDir: false, build: { outDir: dist, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 9000 } });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' }, packed = new Map(); let bytes = 0, files = 0;
const find = (u) => (ours ? [u.startsWith('/baked/') ? path.join(root, 'godot', u) : path.join(root, 'godot/build/web', u)] : [path.join(dist, u), path.join(root, 'public', u)]).find((f) => existsSync(f) && statSync(f).isFile());
const body = (f) => { const t = types[path.extname(f)]; if (!t) return [readFileSync(f), false]; if (!packed.has(f)) packed.set(f, brotliCompressSync(readFileSync(f), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })); return [packed.get(f), true]; };
if (ours) for (const f of ['game.wasm', 'game.js']) body(path.join(root, 'godot/build/web', f));
const srv = createServer((q, r) => { let u = path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (u === '/') u = '/index.html'; const f = find(u); if (!f) { r.statusCode = 404; r.end(); return; }
  let [b, small] = body(f); r.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream'); if (small) r.setHeader('Content-Encoding', 'br'); if (ours) { r.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); r.setHeader('Cross-Origin-Embedder-Policy', 'require-corp'); }
  const m = !small && /^bytes=(\d+)-(\d+)$/.exec(q.headers.range ?? ''); if (m) { r.statusCode = 206; r.setHeader('Content-Range', `bytes ${m[1]}-${m[2]}/${b.length}`); b = b.subarray(+m[1], +m[2] + 1); } r.setHeader('Content-Length', b.length); bytes += b.length; files++; r.end(b); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const b = await launch({ port: 9518, profile: path.join(tmpdir(), 'fpv-compare-load'), width: 1280, height: 720, secure: true }), js = (x) => b.evaluate(x).catch(() => null);
const until = async (x, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(x)) return true; await sleep(50); } throw new Error(`waited ${s} s for ${x}`); }, said = (what, s) => { console.log(`${name.padEnd(8)} ${what.padEnd(26)} ${s.toFixed(1).padStart(5)} s  ${(bytes / 1e6).toFixed(0).padStart(4)} MB  ${files} files`); bytes = files = 0; };
const FRESH = `{const n=(1+Math.random()).toFixed(7),G=WebGL2RenderingContext.prototype,o=G.shaderSource,k=new WeakMap(),c=G.createShader;G.createShader=function(t){const s=c.call(this,t);if(s)k.set(s,t);return s};G.shaderSource=function(s,t){const f=k.get(s)===0x8b30;if(/void\\s+main\\s*\\(/.test(t))t=t.replace(/void\\s+main\\s*\\(\\s*(void)?\\s*\\)/,'void mainWas()')+'\\nvoid main(){ '+(f?'if (gl_FragCoord.x < -'+n+') discard; mainWas();':'mainWas(); gl_Position.x += '+n+'e-9;')+' }\\n';o.call(this,s,t)}}`;
try {
  if (process.env.FRESH) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: FRESH });
  if (ours) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
  if (+mbit) { await b.send('Network.enable'); await b.send('Network.emulateNetworkConditions', { offline: false, latency: 25, downloadThroughput: +mbit * 125000, uploadThroughput: 2.5e6 }); }
  await b.send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/${ours ? '?test' : ''}` });
  await until(ours ? 'fpv?.up' : `window.lastMile?.world && document.querySelector('#ui button')`, 240); said('page to menu', (await js('performance.now()')) / 1000);
  await sleep(1500); if (bytes) said('(meanwhile, in the menu)', 0);
  for (const id of list) {
    const frames = `for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)`, there = ours ? `fpv.start('${id}');for(;;){await new Promise(r=>setTimeout(r,20));const s=fpv.state;if(s&&!s.busy&&(s.war?['pick','fly'].includes(s.war.phase):s.phase==='fly')&&performance.now()-t>300)break}` : `await lastMile.start('${id}')`;
    const s = await b.evaluate(`(async()=>{const t=performance.now();${there};${frames};return (performance.now()-t)/1000})()`); await sleep(1500); said(id, s);
  }
} catch (e) { console.error(name, String(e).slice(0, 300)); }
await Promise.race([b.close(), sleep(2000)]); srv.close(); process.exit();
