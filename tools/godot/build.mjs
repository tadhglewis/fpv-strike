// Builds the web version into godot/build/web: node tools/godot/build.mjs [other folder]. serve.mjs shows it with the maps in godot/baked beside it.
// Without another folder it also puts everything a web host needs in dist, maps and all.
import { spawn } from 'node:child_process'; import { constants, copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'; import path from 'node:path'; import { engine } from './engine.mjs';
const root = path.resolve(import.meta.dirname, '../..'), out = path.resolve(process.argv[2] ?? path.join(root, 'godot/build/web')); mkdirSync(out, { recursive: true }); rmSync(path.join(out, 'assets'), { recursive: true, force: true });
const run = (name, cmd, args) => new Promise((ok, no) => { const p = spawn(cmd, args, { cwd: root, env: { ...process.env, WEB_OUT: out } }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log += d; }); p.on('close', (c) => { const bad = log.split('\n').filter((l) => /SCRIPT ERROR|Parse Error|^ERROR|error/i.test(l)).slice(0, 12).join('\n'); if (bad) console.log(`${name}:\n${bad}`); c ? no(new Error(`${name} stopped with ${c}\n${log.slice(-1500)}`)) : ok(); }); });
await run('Godot', await engine(), ['--headless', '--path', 'godot', '--export-release', 'Web', path.join(out, 'game.html')]); await run('Page', path.join(root, 'node_modules/.bin/vite'), ['build', '-c', 'tools/godot/page/vite.config.ts', '--logLevel', 'warn']);
console.log(readdirSync(out).filter((f) => /^(game\.(js|wasm|pck)|index\.html)$/.test(f)).map((f) => `${f} ${(statSync(path.join(out, f)).size / 1e6).toFixed(1)} MB`).join(', '));
if (!process.argv[2]) {
  const dist = path.join(root, 'dist'), baked = path.join(root, 'godot/baked'), put = (a, b) => { mkdirSync(path.dirname(b), { recursive: true }); copyFileSync(a, b, constants.COPYFILE_FICLONE); }; rmSync(dist, { recursive: true, force: true }); let n = 0, size = 0;
  for (const f of readdirSync(out, { recursive: true }).map(String)) if (/^(game\.|index\.html$|assets\/)/.test(f) && f !== 'game.html' && statSync(path.join(out, f)).isFile()) put(path.join(out, f), path.join(dist, f));
  for (const f of readdirSync(baked, { recursive: true }).map(String)) if (!/^shots|\.gdignore$|^city\/traced\.res$/.test(f) && statSync(path.join(baked, f)).isFile()) { put(path.join(baked, f), path.join(dist, 'baked', f)); n++; size += statSync(path.join(baked, f)).size; }
  console.log(`dist is ready to host, with ${n} files of maps, models and sounds, ${(size / 1e6).toFixed(0)} MB`);
}
