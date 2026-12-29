// Builds the Mac app into godot/build/mac, maps and all: node tools/godot/build-mac.mjs. It is signed for this Mac only; giving it to others needs a developer certificate.
import { execFileSync, spawnSync } from 'node:child_process'; import { cpSync, mkdirSync, readdirSync, rmSync, constants, statSync } from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, 'godot/build.noindex/mac'), app = path.join(out, 'FPV Strike.app'), baked = path.join(root, 'godot/baked.noindex'), maps = path.join(app, 'Contents/Resources/maps');
mkdirSync(out, { recursive: true }); rmSync(app, { recursive: true, force: true });
const r = spawnSync(process.env.GODOT ?? '/Applications/Godot.app/Contents/MacOS/Godot', ['--headless', '--path', 'godot', '--export-release', 'Mac', app], { cwd: root, encoding: 'utf8', timeout: 110000 }), bad = (r.stdout + r.stderr).split('\n').filter((l) => /SCRIPT ERROR|Parse Error|^ERROR|error/i.test(l)).slice(0, 12).join('\n'); if (bad) console.log(bad); if (r.status) throw new Error(`Godot stopped with ${r.status}`);
// Copies share their space on disk with the originals. Test pictures stay behind.
mkdirSync(maps); for (const n of readdirSync(baked)) if (n !== 'shots') cpSync(path.join(baked, n), path.join(maps, n), { recursive: true, mode: constants.COPYFILE_FICLONE });
execFileSync('codesign', ['--force', '--deep', '-s', '-', app], { stdio: 'pipe' }); execFileSync('codesign', ['--verify', '--deep', app]);
const size = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : statSync(path.join(d, e.name)).size), 0); console.log(`${app}  ${(size(app) / 1e6).toFixed(0)} MB`);
