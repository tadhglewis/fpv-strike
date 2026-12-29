// One war mission in the built web version, in Safari's engine (WebKit): node tools/godot/speed-safari.mjs [mission]. PICS=<folder> keeps pictures
import { writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { serve } from './serve.mjs'; import { PROBE } from './probe.mjs';
const root = path.resolve(import.meta.dirname, '../..'), [id = 'convoy'] = process.argv.slice(2);
import { execFileSync, spawn } from 'node:child_process';
const bin = path.join(tmpdir(), 'fpv-try-safari'); execFileSync('swiftc', ['-O', path.join(root, 'tools/godot/try-safari.swift'), '-o', bin], { stdio: 'ignore' });
const name = 'godot', war = 'fpv.war';
{
  const srv = await serve(), file = path.join(tmpdir(), 'fpv-safari-steps'), pic = (k) => process.env.PICS ? [`snap ${process.env.PICS}/${name}-${id}-${k}.png`] : [];
  const measure = [`js (window.q=[],window.t0=performance.now(),(function f(){q.push(performance.now());if(performance.now()-t0<8000)requestAnimationFrame(f)})(),'')`, 'wait 9', `js (()=>{const d=q.slice(2).map((v,i)=>v-q[i+1]).sort((a,b)=>a-b);return '${name} '+Math.round(1000*d.length/d.reduce((a,b)=>a+b,0))+' fps, slowest 1% '+Math.round(d[Math.floor(d.length*.99)])+' ms, pixels per point '+(fpv.state.scale*1.5).toFixed(2)})()`];
  writeFileSync(file, [`until 20 document.getElementById('bar') && window.fpvShell`, `js (()=>{${PROBE.replace(/\n/g, '')};return 'threads '+crossOriginIsolated+', '+(document.getElementById('bar').hidden?document.getElementById('note').textContent:'starting')})()`, 'until 30 window.fpv?.up', "js 'menu after '+(performance.now()/1000).toFixed(1)+' s'", "wait 1", `js (fpv.start('${id}'),'')`, `until 60 ${war}?.phase==='pick'`, "js 'pick after '+(performance.now()/1000).toFixed(1)+' s'", 'wait 3', ...pic('pick'), "js (()=>{const c=document.getElementById('game'),k=(t)=>c.dispatchEvent(new KeyboardEvent(t,{code:'Enter',key:'Enter',keyCode:13,bubbles:true,cancelable:true}));c.focus();k('keydown');setTimeout(()=>k('keyup'),90);return ''})()", `until 15 ${war}?.phase==='fly'`, 'wait 1', ...measure, ...pic('fly')].join('\n'));
  await new Promise((ok) => { const p = spawn(bin, [srv.url + '?test', file], { stdio: 'inherit' }), t = setTimeout(() => { console.log('CUT SHORT'); p.kill(); }, 110000); p.on('exit', () => { clearTimeout(t); ok(); }); }); srv.close();
}
process.exit(0);
