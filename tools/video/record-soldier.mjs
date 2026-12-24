// Drives a headless Chrome through test/soldier.js, receives JPEG frames + WAV, then encodes an MP4.
// Usage: node tools/video/record-soldier.mjs preview|final
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const exec = promisify(execFile), mode = process.argv[2] ?? 'preview';
const preview = mode === 'preview';
const gameUrl = process.env.GAME_URL ?? 'http://localhost:5199/';
const outRoot = path.join(root, '.tmp', preview ? 'soldier-preview' : 'soldier-final');
rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

let posts = 0, bytes = 0;
const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const m = /^\/soldier\/(\d+|audio)$/.exec(req.url ?? '');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST' || !m) { res.statusCode = 404; return res.end(); }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const dir = path.join(outRoot, 'soldier');
    mkdirSync(dir, { recursive: true });
    const file = m[1] === 'audio' ? path.join(dir, 'audio.wav') : path.join(dir, m[1].padStart(5, '0') + '.jpg');
    writeFileSync(file, body); posts++; bytes += body.length;
    if (posts % 120 === 0) console.log(`received ${posts} files, ${(bytes / 1e6).toFixed(1)} MB`);
    res.end('ok');
  });
});
await new Promise((resolve) => server.listen(5210, '127.0.0.1', resolve));

const b = await launch({ url: 'about:blank', port: 9360 });
try {
  await b.send('Page.navigate', { url: gameUrl });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    await sleep(400);
    try { if ((await b.evaluate('document.body.innerText')).includes('Proving ground')) { ready = true; break; } } catch {}
  }
  if (!ready) throw new Error('Game menu did not load');
  const opts = preview
    ? { every: 8, reviewFrames: 12, quality: 'high', feed: 'analog', loss: 0.2 }
    : { every: 1, reviewFrames: 97, quality: 'high', feed: 'analog', loss: 0.2, audioSec: 40 };
  console.log('recording', mode, JSON.stringify(opts));
  const t0 = Date.now();
  const raw = await b.evaluate(`(async()=>{ const S=await import('/test/soldier.js'); window._soldierMeta = await S.record(${JSON.stringify(opts)}); return JSON.stringify(window._soldierMeta); })()`);
  const meta = JSON.parse(raw);
  writeFileSync(path.join(outRoot, 'meta.json'), JSON.stringify(meta, null, 2));
  console.log('done in', ((Date.now() - t0) / 1000).toFixed(1), 's:', JSON.stringify({ ...meta, log: meta.log?.slice(-8) }, null, 2));
  if (!preview) {
    const frames = path.join(outRoot, 'soldier'), audio = path.join(frames, 'audio.wav'), silent = path.join(outRoot, 'video-only.mp4'), aac = path.join(outRoot, 'audio-aac.m4a');
    const final = path.join(root, 'videos', 'infantry-chase-strike.mp4');
    const env = { ...process.env, CLANG_MODULE_CACHE_PATH: path.join(root, '.tmp/swift-cache'), SWIFT_MODULECACHE_PATH: path.join(root, '.tmp/swift-cache'), TMPDIR: path.join(root, '.tmp/tmp') };
    mkdirSync(env.CLANG_MODULE_CACHE_PATH, { recursive: true }); mkdirSync(env.TMPDIR, { recursive: true });
    console.log('encoding video...');
    console.log((await exec('swift', [path.join(root, 'tools/video/enc.swift'), frames, silent], { cwd: root, env, maxBuffer: 1e7 })).stdout.trim());
    console.log('encoding AAC audio...');
    await exec('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '192000', audio, aac], { cwd: root });
    console.log('muxing audio...');
    console.log((await exec('swift', [path.join(root, 'tools/video/mux.swift'), silent, aac, final], { cwd: root, env, maxBuffer: 1e7 })).stdout.trim());
    console.log('final:', final);
  }
} finally {
  await b.close();
  await new Promise((resolve) => server.close(resolve));
}
