// Unpacks QOA, the format Godot keeps sounds in (https://qoaformat.org): 20 samples in 8 bytes, each guessed from the four before it and corrected in 3 bits.
const ROUND = [0.75, -0.75, 2.5, -2.5, 4.5, -4.5, 7, -7], FIX = Array.from({ length: 16 }, (_, s) => { const k = Math.round((s + 1) ** 2.75); return ROUND.map((r) => Math.sign(r) * Math.round(Math.abs(r * k))); }).map((x) => Int32Array.from(x));
/** Each side's samples, -1 to 1, or null if it is something else */
export function decode(d: Uint8Array): Float32Array<ArrayBuffer>[] | null {
  const v = new DataView(d.buffer, d.byteOffset, d.length); if (d.length < 16 || v.getUint32(0) !== 0x716f6166) return null; // "qoaf"
  const total = v.getUint32(4), sides = v.getUint8(8), out = Array.from({ length: sides }, () => new Float32Array(total)), was = out.map(() => new Int32Array(4)), by = out.map(() => new Int32Array(4)); let at = 8, done = 0;
  while (done < total && at + 8 <= d.length) {
    const n = Math.min(v.getUint16(at + 4), total - done); at += 8; if (!n) break;
    for (let s = 0; s < sides; s++) { for (let i = 0; i < 4; i++) was[s][i] = v.getInt16(at + i * 2); for (let i = 0; i < 4; i++) by[s][i] = v.getInt16(at + 8 + i * 2); at += 16; }
    for (let from = 0; from < n; from += 20) for (let s = 0; s < sides; s++) {
      const hi = v.getUint32(at), lo = v.getUint32(at + 4), h = was[s], w = by[s], o = out[s], fix = FIX[hi >>> 28], to = Math.min(20, n - from); at += 8;
      for (let i = 0; i < to; i++) {
        const shift = 57 - i * 3, k = shift >= 32 ? (hi >>> (shift - 32)) & 7 : shift > 29 ? ((hi << (32 - shift)) | (lo >>> shift)) & 7 : (lo >>> shift) & 7, r = fix[k];
        const guess = (Math.imul(h[0], w[0]) + Math.imul(h[1], w[1]) + Math.imul(h[2], w[2]) + Math.imul(h[3], w[3])) >> 13; let x = guess + r; x = x < -32768 ? -32768 : x > 32767 ? 32767 : x;
        const step = r >> 4; w[0] += h[0] < 0 ? -step : step; w[1] += h[1] < 0 ? -step : step; w[2] += h[2] < 0 ? -step : step; w[3] += h[3] < 0 ? -step : step; h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = x; o[done + from + i] = x / 32768;
      }
    }
    done += n;
  }
  return out;
}
