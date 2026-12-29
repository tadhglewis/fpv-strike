// Makes godot/baked, everything the game loads, out of what is in git: node tools/godot/bake.mjs [map ...]
// It starts from godot/source (finished textures, models, sounds and sky photographs) and the layouts in godot/maps. Without names it makes only what is missing, so it can be stopped and run again.
// With names it makes those again, for example after changing a layout: kesten, sky, town, street, courses. godot/baked can always be thrown away.
// Two things need a screen and a graphics card, which a build machine lacks, so what they make is kept in godot/source and only made again when named: prints (on the course gear) and mirrors (what the city's windows reflect).
import { spawn } from 'node:child_process'; import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { engine } from './engine.mjs';
const root = path.resolve(import.meta.dirname, '../..'), godot = path.join(root, 'godot'), baked = path.join(godot, 'baked'), again = new Set(process.argv.slice(2)), SKIES = ['day', 'sunset', 'overcast', 'night'], MAPS = ['lowlands', 'works', 'yard', 'fields', 'euroa', 'home', 'kesten', 'station', 'oldtown', 'downtown'];
const app = await engine(), t0 = Date.now(); let made = 0; const from = path.join(godot, 'source/finished');
const known = new Set([...MAPS, 'sky', 'prints', 'mirrors', 'town', 'street', 'courses']); for (const a of again) if (!known.has(a)) { console.error(`There is no ${a}. Known: ${[...known].join(', ')}`); process.exit(1); }
const run = (what, args) => new Promise((ok, no) => { const p = spawn(app, ['--path', godot, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log += d; if (/SCRIPT ERROR|Parse Error/.test(log)) p.kill(); }); p.on('error', no); p.on('close', (c) => { if (c || /SCRIPT ERROR|Parse Error|Could not save/.test(log)) no(new Error(`${what} went wrong\n${log.slice(-2500)}`)); else { console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${what}`); ok(); } }); });
const there = (f) => existsSync(path.join(baked, f)), make = async (what, name, files, args) => { if (!again.has(name) && files.every(there)) return; await run(what, args); const gone = files.filter((f) => !there(f)); if (gone.length) throw new Error(`${what} did not make ${gone.join(', ')}`); made++; };
const keep = (f) => { copyFileSync(path.join(baked, f), path.join(from, f)); made++; };
const script = (s, ...a) => ['--headless', '-s', `maps/${s}.gd`, '--', ...a];
// What is finished already
for (const d of ['sky', 'city', 'gear', ...MAPS]) mkdirSync(path.join(baked, d), { recursive: true }); writeFileSync(path.join(baked, '.gdignore'), '');
for (const f of readdirSync(from, { recursive: true }).map(String)) { const a = path.join(from, f), b = path.join(baked, f); if (statSync(a).isDirectory()) mkdirSync(b, { recursive: true }); else if (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))) { mkdirSync(path.dirname(b), { recursive: true }); copyFileSync(a, b, constants.COPYFILE_FICLONE); made++; } }
await run('Godot has read the project', ['--headless', '--import']);
for (const s of SKIES) for (const low of ['', '-low']) await make(`sky: ${s}${low}`, 'sky', [`sky/${s}${low}.res`], script('make', `sky-${s}${low}`));
if (again.has('prints')) { await run('what is printed on the course gear', ['-s', 'maps/prints.gd']); keep('gear/prints.res'); }
await make('the city: ground and large buildings', 'town', ['city/town.res'], script('make', 'town'));
await make('the city: houses', 'street', ['city/street.res'], script('make', 'street'));
for (const m of MAPS) await make(m, m, ['land.res', ...SKIES.map((s) => `shade-${s}.res`)].map((f) => `${m}/${f}`), script('make', m));
if (again.has('mirrors')) { await run('what windows reflect', ['-s', 'maps/photograph.gd', '--', ...SKIES.flatMap((s) => ['kesten', s])]); for (const s of SKIES) keep(`city/mirror-${s}.res`); }
const courses = JSON.parse(readFileSync(path.join(godot, 'data/fly.json'), 'utf8')).missions.filter((m) => m.course).map((m) => `${m.map}/${m.id}.res`); await make('race courses', 'courses', courses, script('make', 'courses'));
if (made || !there('war/soldiers.list.json')) { await run('what each map has to download', script('make', 'lists')); await new Promise((ok, no) => spawn(process.execPath, [path.join(import.meta.dirname, 'pack.mjs')], { stdio: 'inherit' }).on('close', (c) => (c ? no(new Error('pack.mjs stopped')) : ok()))); }
console.log('everything is made');
