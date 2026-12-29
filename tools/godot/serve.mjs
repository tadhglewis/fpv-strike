// The built Godot version on a local address, with its maps beside it
import { createServer } from 'node:http'; import { createReadStream, existsSync, statSync } from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..'), at = [['/baked/', path.join(root, 'godot/baked')], ['/', path.resolve(process.env.WEB ?? path.join(root, 'godot/build/web'))]], types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.m4a': 'audio/mp4', '.png': 'image/png' };
export function serve(port = 0) {
  const s = createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u === '/') u = '/index.html'; const [k, dir] = at.find(([k]) => u.startsWith(k)), f = path.join(dir, path.normalize(u.slice(k.length - 1))); if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { r.statusCode = 404; r.end(); return; } r.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream'); r.setHeader('Content-Length', statSync(f).size); r.setHeader('Cache-Control', 'no-cache'); createReadStream(f).pipe(r); });
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })));
}
if (process.argv[1] === import.meta.filename) console.log((await serve(Number(process.argv[2] ?? 5210))).url);
