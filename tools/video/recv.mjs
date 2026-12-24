import http from 'node:http'; import fs from 'node:fs';
const root = process.argv[2];
http.createServer((q, r) => { r.setHeader('Access-Control-Allow-Origin', '*'); const m = /^\/([a-z0-9-]+)\/(\d+|audio)$/.exec(q.url ?? ''); if (q.method !== 'POST' || !m) { r.statusCode = 404; return r.end(); }
  const b = []; q.on('data', (c) => b.push(c)); q.on('end', () => { fs.mkdirSync(`${root}/${m[1]}`, { recursive: true }); fs.writeFileSync(`${root}/${m[1]}/${m[2] === 'audio' ? 'audio.wav' : m[2].padStart(5, '0') + '.jpg'}`, Buffer.concat(b)); r.end('ok'); }); }).listen(5210, '127.0.0.1');
