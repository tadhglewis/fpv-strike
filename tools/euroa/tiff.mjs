// Read a window of a cloud-optimised GeoTIFF over HTTP, without fetching the whole file. Handles deflate with or without horizontal differencing.
import { inflateSync } from 'node:zlib';
const get = async (url, a, n) => { for (let t = 0; ; t++) { try { const r = await fetch(url, { headers: { range: `bytes=${a}-${a + n - 1}`, 'user-agent': 'terrain-bake/1.0' } }); if (r.status !== 206 && r.status !== 200) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); } catch (e) { if (t > 3) throw e; await new Promise((k) => setTimeout(k, 800 * (t + 1))); } } };
export async function open(url) {
  const h = await get(url, 0, 65536), big = h.readUInt16LE(2) === 43, SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8, 13: 4 }, N8 = (b, o) => Number(b.readBigUInt64LE(o)); let ifd = big ? N8(h, 8) : h.readUInt32LE(4); const out = [];
  while (ifd) {
    const b = ifd + 8000 < h.length ? h.subarray(ifd) : await get(url, ifd, 8000), n = big ? N8(b, 0) : b.readUInt16LE(0), t = {}; let o = big ? 8 : 2; const E = big ? 20 : 12;
    for (let i = 0; i < n; i++, o += E) { const tag = b.readUInt16LE(o), ty = b.readUInt16LE(o + 2), c = big ? N8(b, o + 4) : b.readUInt32LE(o + 4), len = c * (SZ[ty] ?? 1), inl = big ? 8 : 4, at = o + (big ? 12 : 8); t[tag] = { ty, c, len, inline: len <= inl ? Buffer.from(b.subarray(at, at + inl)) : null, off: len <= inl ? 0 : big ? N8(b, at) : b.readUInt32LE(at) }; }
    ifd = big ? N8(b, o) : b.readUInt32LE(o); const rd = (d, ty, i) => ty === 3 ? d.readUInt16LE(i * 2) : ty === 4 ? d.readUInt32LE(i * 4) : ty === 16 ? N8(d, i * 8) : ty === 12 ? d.readDoubleLE(i * 8) : d[i];
    const val = async (k) => { const e = t[k]; if (!e) return null; const d = e.inline ?? (e.off + e.len < h.length ? h.subarray(e.off, e.off + e.len) : await get(url, e.off, e.len)); return Array.from({ length: e.c }, (_, i) => rd(d, e.ty, i)); };
    out.push({ rps: (await val(278))?.[0], W: (await val(256))[0], H: (await val(257))[0], tw: (await val(322))?.[0], th: (await val(323))?.[0], bits: (await val(258))[0], comp: (await val(259))[0], spp: (await val(277))?.[0] ?? 1, pred: (await val(317))?.[0] ?? 1, planar: (await val(284))?.[0] ?? 1, scale: await val(33550), tie: await val(33922), so: () => val(273), sl: () => val(279), offs: () => val(324), lens: () => val(325), sub: (await val(254))?.[0] ?? 0 });
  }
  return out.map((d) => ({ ...d, url }));
}
/** Window [x0, y0, w, h] of one level; returns bytes or 16-bit values, spp per pixel. */
export async function read(d, x0, y0, w, h) {
  const [offs, lens] = [await d.offs(), await d.lens()], nx = Math.ceil(d.W / d.tw), B = d.bits / 8, out = d.bits === 16 ? new Uint16Array(w * h * d.spp) : d.bits === 32 ? new Float32Array(w * h) : new Uint8Array(w * h * d.spp), jobs = [];
  for (let ty = Math.max(0, Math.floor(y0 / d.th)); ty <= Math.min(Math.ceil(d.H / d.th) - 1, Math.floor((y0 + h - 1) / d.th)); ty++) for (let tx = Math.max(0, Math.floor(x0 / d.tw)); tx <= Math.min(nx - 1, Math.floor((x0 + w - 1) / d.tw)); tx++) jobs.push([tx, ty]);
  const run = async () => { for (let j; (j = jobs.pop());) { const [tx, ty] = j, k = ty * nx + tx; if (!lens[k]) continue; let z = await get(d.url, offs[k], lens[k]); if (d.comp === 8 || d.comp === 32946) z = inflateSync(z); else if (d.comp !== 1) throw new Error('compression ' + d.comp);
    const row = d.tw * d.spp; let px = d.bits === 16 ? new Uint16Array(z.buffer.slice(z.byteOffset, z.byteOffset + z.length)) : d.bits === 32 ? new Float32Array(z.buffer.slice(z.byteOffset, z.byteOffset + z.length)) : z;
    if (d.pred === 2) for (let y = 0; y < d.th; y++) for (let i = d.spp; i < row; i++) px[y * row + i] += px[y * row + i - d.spp];
    for (let y = 0; y < d.th; y++) { const Y = ty * d.th + y - y0; if (Y < 0 || Y >= h) continue; for (let x = 0; x < d.tw; x++) { const X = tx * d.tw + x - x0; if (X < 0 || X >= w) continue; for (let c = 0; c < d.spp; c++) out[(Y * w + X) * d.spp + c] = px[y * row + x * d.spp + c]; } } } };
  await Promise.all([run(), run(), run(), run()]); return out;
}
