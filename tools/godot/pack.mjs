// Makes the baked files smaller to download without changing what is in them: node tools/godot/pack.mjs, after baking anything.
// Godot squeezes a file in pieces of 4 KB, too small to find much that repeats. This does it again in pieces of 8 MB, which Godot reads just the same. Files in pieces of 1 MB or more are left alone, and so are those straight from source/finished: every build copies them again, and doing 200 pictures over takes two minutes to save 4 MB.
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'; import path from 'node:path'; import { constants as C, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
const root = path.resolve(import.meta.dirname, '../../godot/baked'), from = path.resolve(root, '../source/finished'), PIECE = 8 << 20, DONE = 1 << 20, ZSTD = 2;
/** What a file holds. Layout: RSCC, method, piece size, full size, the size of each piece, the pieces, RSCC */
export function unpack(b) {
  if (b.toString('latin1', 0, 4) !== 'RSCC' || b.readUInt32LE(4) !== ZSTD) throw new Error('not packed by Godot'); const piece = b.readUInt32LE(8), full = b.readUInt32LE(12), n = Math.floor(full / piece) + 1, out = []; let at = 16 + n * 4;
  for (let i = 0; i < n; i++) { const s = b.readUInt32LE(16 + i * 4); if (s) out.push(zstdDecompressSync(b.subarray(at, at + s))); at += s; } const raw = Buffer.concat(out); if (raw.length !== full) throw new Error(`holds ${raw.length} bytes, not ${full}`); return raw;
}
function pack(raw) {
  const n = Math.floor(raw.length / PIECE) + 1, head = Buffer.alloc(16 + n * 4), out = [head]; head.write('RSCC', 'latin1'); head.writeUInt32LE(ZSTD, 4); head.writeUInt32LE(PIECE, 8); head.writeUInt32LE(raw.length, 12);
  for (let i = 0; i < n; i++) { const p = zstdCompressSync(raw.subarray(i * PIECE, (i + 1) * PIECE), { params: { [C.ZSTD_c_compressionLevel]: 19 } }); head.writeUInt32LE(p.length, 16 + i * 4); out.push(p); } out.push(Buffer.from('RSCC')); return Buffer.concat(out);
}
const pieceOf = (f) => { const h = Buffer.alloc(12), d = openSync(f); readSync(d, h, 0, 12, 0); closeSync(d); return h.toString('latin1', 0, 4) === 'RSCC' ? h.readUInt32LE(8) : 0; };
if (process.argv[1] === import.meta.filename) {
  const all = readdirSync(root, { recursive: true }).map(String).filter((f) => !f.startsWith('shots')), same = (f) => { const a = path.join(from, f), b = path.join(root, f); return existsSync(a) && statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b)); }, todo = all.filter((f) => { if (!f.endsWith('.res')) return false; const n = pieceOf(path.join(root, f)); return n && n < DONE && !same(f); }); let was = 0, now = 0;
  for (const f of todo) { const at = path.join(root, f), b = readFileSync(at), raw = unpack(b), p = pack(raw); if (!unpack(p).equals(raw)) throw new Error(`${f} came out different`); was += b.length; now += p.length; writeFileSync(`${at}.new`, p); renameSync(`${at}.new`, at); }
  // the lists say how much there is to download
  let lists = 0; for (const f of all.filter((x) => x.endsWith('.list.json'))) { const at = path.join(root, f), l = JSON.parse(readFileSync(at, 'utf8')); for (const k in l) l[k] = statSync(path.join(root, k)).size; const t = JSON.stringify(l); if (t !== readFileSync(at, 'utf8')) { writeFileSync(at, t); lists++; } }
  console.log(`${todo.length} files, ${(was / 1e6).toFixed(0)} MB, now ${(now / 1e6).toFixed(0)} MB; ${lists} lists`);
}
