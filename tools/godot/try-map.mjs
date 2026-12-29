// Opens missions one after another in a hidden Chrome and says how long each took to load, and what went wrong: node tools/godot/try-map.mjs <picture folder> <mission ...>
import { mkdirSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { launch, PATIENCE, sleep } from '../video/cdp.mjs'; import { serve } from './serve.mjs'; import { PROBE } from './probe.mjs';
const [dir, ...list] = process.argv.slice(2), out = path.resolve(dir); mkdirSync(out, { recursive: true }); const srv = await serve(), b = await launch({ port: 9518, profile: path.join(tmpdir(), 'fpv-godot-browser'), width: 1280, height: 720, secure: true }); let code = 0;
const js = (x) => b.evaluate(x).catch(() => null), until = async (x, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(x)) return ((Date.now() - t) / 1000).toFixed(1); await sleep(100); } return null; };
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE }); await b.send('Page.navigate', { url: srv.url + '?test' }); console.log(`menu after ${await until('fpv.up', 40 * PATIENCE)} s`); let seen = 0;
for (const m of list) {
  await js(`fpv.start('${m}')`); await sleep(400); const s = await until('fpv.phase && !fpv.state.busy', 25 * PATIENCE); await sleep(1200); writeFileSync(path.join(out, `${m}.png`), Buffer.from((await b.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const logs = JSON.parse(await js('JSON.stringify(logs)') ?? '[]'), bad = [...new Set(logs.slice(seen).filter((l) => /ERROR|rror:/.test(l) && !/   at:|could not be had, try|signal is aborted/.test(l)).map((l) => l.replace(/^[\d.]+s /, '')))]; seen = logs.length; if (bad.length || s === null) code = 1; console.log(`${m}: ${s === null ? 'STUCK' : `up after ${s} s`}${bad.length ? `\n  ${bad.slice(0, 8).join('\n  ')}` : ''}`); if (s === null) break;
}
await Promise.race([b.close(), sleep(2000)]); srv.close(); process.exit(code);
