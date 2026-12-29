// Makes godot/baked, everything the game loads, out of what is in git: node tools/godot/bake.mjs [map ...]
// It starts from godot/source (finished textures, models, sounds and sky photographs) and the layouts in godot/maps. Without names it only gets what is missing or no longer fits: finished from GitHub if it is there (maps.mjs), and otherwise it makes it. So it can be stopped and run again.
// With names it makes those again, for example after changing a layout: kesten, sky, town, street, courses. godot/baked can always be thrown away.
// Two things need a screen and a graphics card, which a build machine lacks, so what they make is kept in godot/source and only made again when named: prints (on the course gear) and mirrors (what the city's windows reflect).
import { spawn } from 'node:child_process'; import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { engine } from './engine.mjs'; import { courses, download, filesOf, MAPS, mark } from './maps.mjs';
const root = path.resolve(import.meta.dirname, '../..'), godot = path.join(root, 'godot'), baked = path.join(godot, 'baked'), again = new Set(process.argv.slice(2)), SKIES = ['day', 'sunset', 'overcast', 'night'];
const app = await engine(), t0 = Date.now(); let made = 0; const from = path.join(godot, 'source/finished');
const known = new Set([...MAPS, 'sky', 'prints', 'mirrors', 'town', 'street', 'courses']); for (const a of again) if (!known.has(a)) { console.error(`There is no ${a}. Known: ${[...known].join(', ')}`); process.exit(1); }
const run = (what, args) => new Promise((ok, no) => { const p = spawn(app, ['--path', godot, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log += d; if (/SCRIPT ERROR|Parse Error/.test(log)) p.kill(); }); p.on('error', no); p.on('close', (c) => { if (c || /SCRIPT ERROR|Parse Error|Could not save/.test(log)) no(new Error(`${what} went wrong\n${log.slice(-2500)}`)); else { say(what); ok(); } }); });
const there = (f) => existsSync(path.join(baked, f)), say = (what) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${what}`);
// Which mark each part had when it was made. A folder from before this was kept has none, and is trusted.
const noted = path.join(baked, '.marks.json'), marks = existsSync(noted) ? JSON.parse(readFileSync(noted, 'utf8')) : {}, save = () => writeFileSync(noted, JSON.stringify(marks)), note = (part) => { marks[part] = mark(part); save(); };
/** Gets one part: files it must have, and the runs that make it, each with what it is called */
async function get(part, files, runs) {
  const missing = () => files.filter((f) => !there(f)); if (!again.has(part) && !missing().length && [undefined, mark(part)].includes(marks[part])) { note(part); return; }
  delete marks[part]; delete marks.packed; save(); for (const f of filesOf(part)) if (f !== 'city/traced.res') rmSync(path.join(baked, f)); made++;
  if (!again.has(part) && await download(part) && !missing().length) say(`${part}, finished from GitHub`); else for (const [what, args] of runs) await run(what, args);
  if (missing().length) throw new Error(`${part} came without ${missing().join(', ')}`); note(part);
}
const keep = (f) => { copyFileSync(path.join(baked, f), path.join(from, f)); made++; };
const script = (s, ...a) => ['--headless', '-s', `maps/${s}.gd`, '--', ...a];
// What is finished already
for (const d of ['sky', 'city', 'gear', ...MAPS]) mkdirSync(path.join(baked, d), { recursive: true }); writeFileSync(path.join(baked, '.gdignore'), '');
for (const f of readdirSync(from, { recursive: true }).map(String)) { const a = path.join(from, f), b = path.join(baked, f); if (statSync(a).isDirectory()) mkdirSync(b, { recursive: true }); else if (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))) { mkdirSync(path.dirname(b), { recursive: true }); copyFileSync(a, b, constants.COPYFILE_FICLONE); made++; } }
await run('Godot has read the project', ['--headless', '--import']);
const skies = SKIES.flatMap((s) => [s, `${s}-low`]); await get('sky', [...skies, ...skies.filter((s) => !s.startsWith('night')).map((s) => `${s}-photo`)].map((s) => `sky/${s}.res`), skies.map((s) => [`sky: ${s}`, script('make', `sky-${s}`)]));
if (again.has('prints')) { await run('what is printed on the course gear', ['-s', 'maps/prints.gd']); keep('gear/prints.res'); }
await get('town', ['city/town.res'], [['the city: ground and large buildings', script('make', 'town')]]);
await get('street', ['city/street.res'], [['the city: houses', script('make', 'street')]]);
for (const m of MAPS) await get(m, ['land.res', ...SKIES.map((s) => `shade-${s}.res`)].map((f) => `${m}/${f}`), [[m, script('make', m)]]);
if (again.has('mirrors')) { await run('what windows reflect', ['-s', 'maps/photograph.gd', '--', ...SKIES.flatMap((s) => ['kesten', s])]); for (const s of SKIES) keep(`city/mirror-${s}.res`); }
await get('courses', courses.map((m) => `${m.map}/${m.id}.res`), [['race courses', script('make', 'courses')]]);
if (made || !marks.packed) { await run('what each map has to download', script('make', 'lists')); await new Promise((ok, no) => spawn(process.execPath, [path.join(import.meta.dirname, 'pack.mjs')], { stdio: 'inherit' }).on('close', (c) => (c ? no(new Error('pack.mjs stopped')) : ok()))); }
marks.packed = true; save(); console.log('everything is made');
