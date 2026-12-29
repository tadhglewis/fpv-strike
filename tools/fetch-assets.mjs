// Downloads what the model scripts in tools/ start from into art/assets: CC0 textures and models from Poly Haven, and the skeleton our soldiers are built on.
// Re-runnable: files that already have the right size are skipped.
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../art/assets');
const TEX2K = ['leafy_grass', 'withered_grass', 'brown_mud_leaves_01', 'muddy_tracks'];
const TEX1K = ['gravel_road', 'brown_mud_03', 'concrete_wall_008', 'worn_plaster_wall', 'red_brick_03', 'rusty_corrugated_iron',
  'rusty_metal_02', 'green_metal_rust', 'clay_roof_tiles_02', 'roof_07', 'concrete_floor_worn_001', 'asphalt_02'];
const MODELS = ['shrub_03', 'grass_medium_02', 'covered_car', 'concrete_road_barrier', 'Barrel_01', 'barrel_03', 'ammo_box',
  'wooden_military_crate', 'old_military_crate', 'portable_generator', 'old_tyre', 'boulder_01', 'metal_jerrycan_green', 'fern_02'];
// Scanned foliage atlases and bark, laid onto generated tree and grass geometry: [asset, map prefix, resolution, [api map, saved as, format]...]
const FOLIAGE = [
  ['pine_tree_01', 'pine_twig', '2k', ['twig_diff', 'diff', 'jpg'], ['twig_alpha', 'alpha', 'png']],
  ['fir_tree_01', 'fir_twig', '2k', ['twig_diff', 'diff', 'jpg'], ['twig_alpha', 'alpha', 'png']],
  ['island_tree_01', 'round_leaf', '2k', ['leaves_diff', 'diff', 'jpg'], ['leaves_alpha', 'alpha', 'png']],
  ['pine_tree_01', 'pine_bark', '1k', ['bark_diff', 'diff', 'jpg'], ['bark_nor_gl', 'nor', 'jpg']],
  ['fern_02', 'fern', '1k', ['Alpha', 'alpha', 'png']],
  ['grass_medium_01', 'grass_tall', '2k', ['Diffuse', 'diff', 'jpg'], ['dry_diff', 'dry', 'jpg'], ['Alpha', 'alpha', 'png']],
];
const HDRI = ['kloofendal_48d_partly_cloudy_puresky', 'qwantani_sunset_puresky', 'kloofendal_overcast_puresky'];
const headers = { 'User-Agent': 'fpv-strike-asset-fetch/1.0' };
const jobs = [];
const files = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`, { headers })).json();
for (const [res, list] of [['2k', TEX2K], ['1k', TEX1K]]) for (const id of list) {
  const f = await files(id);
  for (const [k, n] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['arm', 'arm']]) jobs.push([f[k][res].jpg, `tex/${id}_${n}.jpg`]);
}
for (const id of MODELS) {
  const g = (await files(id)).gltf['1k'].gltf;
  jobs.push([g, `models/${id}/${id}.gltf`]);
  for (const [p, inc] of Object.entries(g.include)) {
    if (p.includes('..') || p.startsWith('/')) throw new Error('bad path ' + p);
    jobs.push([inc, `models/${id}/${p}`]);
  }
}
for (const [id, name, res, ...maps] of FOLIAGE) { const f = await files(id); for (const [k, n, ext] of maps) jobs.push([f[k][res][ext], `foliage/${name}_${n}.${ext}`]); }
// 2k skies serve the low graphics setting, 4k the others
for (const id of HDRI) { const f = await files(id); jobs.push([f.hdri['2k'].hdr, `hdri/${id}.hdr`], [f.hdri['4k'].hdr, `hdri/${id}_4k.hdr`]); }
jobs.push([{ url: 'https://raw.githubusercontent.com/mrdoob/three.js/r180/examples/models/gltf/Soldier.glb' }, 'models/Soldier.glb']);
let total = 0;
const work = async () => {
  for (let j; (j = jobs.pop());) {
    const [{ url, size }, rel] = j, path = join(OUT, rel);
    const s = await stat(path).catch(() => null);
    if (s && (!size || s.size === size)) continue;
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    const b = Buffer.from(await r.arrayBuffer());
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, b); total += b.length;
  }
};
await Promise.all(Array.from({ length: 8 }, work));
console.log(`downloaded ${(total / 1e6).toFixed(1)} MB`);
