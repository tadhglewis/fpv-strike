import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { once, sharedExponent, smallSky } from '../src/squeeze';

test('a packed sky keeps its colours, from starlight to the glare round the sun', () => {
  const px = [[0, 0, 0], [0.0004, 0.0007, 0.0011], [0.18, 0.42, 0.97], [1, 1, 1], [511.6, 3, 0.2], [60000, 41000, 20000], [0.9999, 0.5, 0.25]], d = new Float32Array(px.flatMap((p) => [...p, 1])), out = sharedExponent(d, px.length);
  px.forEach((p, i) => { const v = out[i], k = 2 ** ((v >>> 27) - 24), got = [v & 511, (v >>> 9) & 511, (v >>> 18) & 511].map((x) => x * k), top = Math.max(...p); got.forEach((g, c) => assert.ok(Math.abs(g - p[c]) <= top / 500 + 1e-7, `pixel ${i}: ${g} for ${p[c]}`)); });
});
test('the sky for reflections is an even average', () => {
  const W = 8, H = 4, d = new Float32Array(W * H * 4).fill(1); for (let i = 0; i < W * H; i++) d[i * 4] = i % 2 ? 3 : 1; const t = smallSky(d, W, H, 4); assert.deepEqual([t.image.width, t.image.height], [4, 2]); assert.equal((t.image.data as unknown as Uint16Array)[0], 0x4000); // 2.0
});
test('a picture let go with its map can still be asked for', () => {
  const t = new THREE.CompressedTexture([{ data: new Uint8Array(4096), width: 64, height: 64 }], 64, 64, THREE.RGBA_BPTC_Format); once(t); (t.onUpdate as unknown as (t: unknown) => void)(t); assert.equal(t.mipmaps!.length, 0, 'the copy is gone once the card has it');
  t.dispose(); assert.equal(t.mipmaps!.length, 1, 'a small stand-in'); assert.equal((t.mipmaps![0] as unknown as { data: Uint8Array }).data.length, 16);
});
