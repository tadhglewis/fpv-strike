// Finds the Godot this game is built with, and fetches it on a Linux build machine that has none. GODOT=<path> uses another.
import { execFileSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { inflateRawSync } from 'node:zlib';
export const VERSION = '4.8'; const from = `https://github.com/godotengine/godot/releases/download/${VERSION}-stable/`, dir = path.resolve(import.meta.dirname, '../../.engine');
/** The official builds, and the sha256 GitHub lists for each */
const BUILDS = { x64: [`Godot_v${VERSION}-stable_linux.x86_64`, 'df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893'], arm64: [`Godot_v${VERSION}-stable_linux.arm64`, '0d9b5588338eec74d190e0b48f2c5667a67dbfc6571be2ef1372a1363fdda8eb'] };
const right = (f) => { try { return execFileSync(f, ['--headless', '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).startsWith(`${VERSION}.stable`); } catch { return false; } };
/** The one file with this name in a zip */
function unzip(b, name) {
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip file'); let at = b.readUInt32LE(e + 16);
  for (let i = b.readUInt16LE(e + 10); i > 0; i--) { const n = b.readUInt16LE(at + 28), size = b.readUInt32LE(at + 20), head = b.readUInt32LE(at + 42); if (b.toString('utf8', at + 46, at + 46 + n) === name) { const s = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), d = b.subarray(s, s + size); return b.readUInt16LE(at + 10) ? inflateRawSync(d) : d; } at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32); }
  throw new Error(`${name} is not in the zip`);
}
export async function engine() {
  if (process.env.GODOT) return process.env.GODOT;
  const [name, sum] = (process.platform === 'linux' && BUILDS[process.arch]) || [], own = name && path.join(dir, name);
  for (const f of ['/Applications/Godot.app/Contents/MacOS/Godot', own, 'godot']) if (f && (f === 'godot' || existsSync(f)) && right(f)) return f;
  if (!name) throw new Error(`Install Godot ${VERSION} from https://godotengine.org/download, or say where it is with GODOT=<path>`);
  console.log(`fetching Godot ${VERSION}`); const r = await fetch(`${from}${name}.zip`); if (!r.ok) throw new Error(`${r.status} for ${r.url}`); const b = Buffer.from(await r.arrayBuffer()), is = createHash('sha256').update(b).digest('hex'); if (is !== sum) throw new Error(`${name}.zip is not the file it should be: ${is}`);
  mkdirSync(dir, { recursive: true }); writeFileSync(`${own}.new`, unzip(b, name)); chmodSync(`${own}.new`, 0o755); renameSync(`${own}.new`, own); if (!right(own)) throw new Error(`${own} does not run here`); return own;
}
