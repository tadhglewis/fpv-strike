// Each step of loading in the browser, for one or more builds: node tools/godot/load-steps.mjs <mission> <folder> [folder ...]
import { existsSync, readFileSync, readdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { launch, sleep } from '../video/cdp.mjs'; import { PROBE } from './probe.mjs';
const [id, ...dirs] = process.argv.slice(2);
for (const dir of dirs) {
  process.env.WEB = dir; const { serve } = await import(`./serve.mjs?${Math.random()}`), srv = await serve(), b = await launch({ port: 9518, profile: path.join(tmpdir(), 'fpv-load-steps'), width: 1280, height: 720, secure: true }), native = readdirSync(path.join(dir, 'assets')).some((f) => f.endsWith('.js') && readFileSync(path.join(dir, 'assets', f), 'utf8').includes('fpvShell'));
  const js = (x) => b.evaluate(x).catch(() => null), until = async (x, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(x)) return; await sleep(50); } throw new Error(`waited ${s} s for ${x}`); }, LOG = `window.steps=[];{const o=console.log;console.log=(...a)=>{steps.push((performance.now()/1000).toFixed(2)+' '+a.join(' ').slice(0,90));o(...a)}}`;
  try {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: LOG + (native ? PROBE : '') }); await b.send('Page.navigate', { url: srv.url + (native ? '?test' : '') }); await until('fpv?.up', 60); await js('steps.push((performance.now()/1000).toFixed(2)+" UP")'); await sleep(500);
    await js(`steps.push((performance.now()/1000).toFixed(2)+" START");fpv.start('${id}')`); await sleep(300); await until(`fpv.war?.phase === 'pick'`, 60); await js('steps.push((performance.now()/1000).toFixed(2)+" READY")');
    console.log(`== ${path.basename(dir)}`); console.log(await js('steps.join("\\n")')); console.log('downloads', await js(`performance.getEntriesByType('resource').map((r)=>[r.name.split('/').slice(-2).join('/'),r.startTime/1000,r.responseEnd/1000]).filter((r,i,a)=>i<8||r[2]-r[1]>.25).slice(0,24).map((r)=>r[0]+' '+r[1].toFixed(2)+'-'+r[2].toFixed(2)).join('\\n  ')`));
  } catch (e) { console.error(dir, String(e)); }
  await Promise.race([b.close(), sleep(2000)]); srv.close();
}
process.exit();
