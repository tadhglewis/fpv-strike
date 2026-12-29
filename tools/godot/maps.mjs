// Finished maps, kept on GitHub so that a build machine needn't make them again. Making all of them takes 13 to 24 minutes, downloading them about one.
// Every part of godot/baked that takes long to make has a mark: a checksum of all it is made from. The release "maps" has a file for each part, named after its mark, so a part is only made again when something it is made from has changed.
// The workflow in .github/workflows/maps.yml adds new ones after a change on main. bake.mjs downloads those that fit, and makes the others.
// node tools/godot/maps.mjs             what isn't on GitHub yet
// node tools/godot/maps.mjs <folder>    puts those parts in a folder, ready to upload
import { execFileSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..'), godot = path.join(root, 'godot'), baked = path.join(godot, 'baked'), from = process.env.MAPS_FROM ?? 'https://github.com/tadhglewis/fpv-strike/releases/download/maps';
export const MAPS = ['lowlands', 'works', 'yard', 'fields', 'euroa', 'home', 'kesten', 'station', 'oldtown', 'downtown'], PARTS = ['sky', 'town', 'street', ...MAPS, 'courses'];
/** Raise this when the same sources should give other files, such as after a change in pack.mjs */
const FORMAT = 2;
/** The Godot whose maps these are. 4.8 makes the same ones, checked value by value, so they weren't made again for it. Set this to the new version when one makes them differently. */
const MADE_BY = '4.7.2';
const text = (f) => readFileSync(path.join(godot, f), 'utf8'), list = (d) => readdirSync(path.join(godot, d)).sort().map((f) => `${d}/${f}`);
export const courses = JSON.parse(text('data/fly.json')).missions.filter((m) => m.course);
/** The scripts that make maps, and the game's own classes that they use. Store only finds files, and the other three aren't used here. */
function scripts() {
  const own = list('maps').filter((f) => f.endsWith('.gd') && !/\/(chart|photograph|prints)\.gd$/.test(f)), words = new Set(own.flatMap((f) => text(f).match(/\b[A-Z]\w+/g) ?? []));
  return [...own, ...['sim', 'war', 'world'].flatMap(list).filter((f) => f.endsWith('.gd') && words.has(/^class_name (\w+)/m.exec(text(f))?.[1]) && f !== 'world/store.gd')];
}
const layout = (m) => [`maps/${m}.json`, `maps/${m}.survey.gz`], city = ['maps/city.json', 'maps/city-blocks.json', 'maps/city-street.json', 'source/finished/city/parts.res'];
/** What a part is made from, besides the scripts */
function sources(part) {
  if (part === 'sky') return list('source/sky'); if (part === 'town' || part === 'street') return [...city, ...layout('kesten')];
  if (part === 'courses') return [...new Set(courses.map((m) => m.map))].flatMap(layout).concat('maps/gear.glb', 'maps/gear.glb.import', city);
  return [...layout(part), 'maps/trees.json', ...list('source/sky'), ...(JSON.parse(text(`maps/${part}.json`)).city ? city : [])];
}
const sums = new Map(), sum = (f) => { if (!sums.has(f)) sums.set(f, createHash('sha256').update(readFileSync(path.join(godot, f))).digest('hex')); return sums.get(f); }; let made;
export function mark(part) {
  made ??= scripts(); const h = createHash('sha256').update(JSON.stringify([FORMAT, MADE_BY, part, part === 'courses' ? courses.map((m) => [m.map, m.id, m.course]) : 0]));
  for (const f of [...made, ...sources(part)]) if (existsSync(path.join(godot, f))) h.update(`\n${f} ${sum(f)}`); return h.digest('hex').slice(0, 16);
}
/** The files of a part that are in godot/baked now */
export function filesOf(part) {
  const is = { sky: /^sky\/[\w-]+\.res$/, town: /^city\/(town|traced)\.res$/, street: /^city\/street[\w-]*\.(res|bin)$/, courses: new RegExp(`^(${courses.map((m) => `${m.map}/${m.id}`).join('|')})\\.(res|list\\.json)$`) }[part] ?? new RegExp(`^${part}/(land|war|shade-\\w+|city-\\w+)\\.res$`);
  return !existsSync(baked) ? [] : readdirSync(baked, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => is.test(f)).sort();
}
const name = (part) => `${part}-${mark(part)}.tar`;
/** Puts a finished part in godot/baked. False when GitHub hasn't got it, or can't be reached. */
export async function download(part) {
  const to = path.join(root, '.engine', name(part)); mkdirSync(path.dirname(to), { recursive: true });
  for (let n = 1; ; n++) {
    try { // taken in whole: written to disk as it comes, a connection that closes early can stop Node itself, which nothing here could catch
      const r = await fetch(`${from}/${name(part)}`); if (r.status === 404) { await r.body?.cancel(); return false; } if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      writeFileSync(to, Buffer.from(await r.arrayBuffer())); execFileSync('tar', ['-xf', to, '-C', baked]); return true;
    } catch (e) { if (n === 3) { console.log(`${part} could not be downloaded: ${e.cause?.message ?? e.message}`); return false; } await new Promise((ok) => setTimeout(ok, 2000 * n)); } finally { rmSync(to, { force: true }); }
  }
}
if (process.argv[1] === import.meta.filename) {
  const to = process.argv[2]; if (to) mkdirSync(to, { recursive: true });
  for (const part of PARTS) { const r = await fetch(`${from}/${name(part)}`, { method: 'HEAD' }); if (r.ok) continue; if (r.status !== 404) throw new Error(`GitHub answered ${r.status} for ${name(part)}`); if (to) execFileSync('tar', ['-cf', path.join(to, name(part)), '-C', baked, ...filesOf(part)]); console.log(name(part)); }
}
