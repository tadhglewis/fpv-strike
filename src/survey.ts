import * as THREE from 'three';
import { clamp } from './noise';

const N = 2049, C = 1024, G = 512;
/** Half width of the wider region round a surveyed map, in metres */
export const REGION = 7168;

/** A real place, packed by tools/euroa: heights, ground cover, trees where they stand, and photos from above. */
export interface Survey {
  /** Metre grid */ h: Float32Array;
  /** Surrounding land on a 28 m grid */ region: Float32Array;
  /** x, z, height for each */ trees: Float32Array;
  /** 0..15 on a 2 m grid: bare ground, dry grass, woodland floor, grass density, rock */ cover: Uint8Array[];
  photo: THREE.Texture; wide: THREE.Texture;
}
const cache = new Map<string, Survey>();
export const surveyOf = (id: string) => cache.get(id);

export async function loadSurvey(id: string): Promise<void> {
  if (cache.has(id)) return;
  const tex = (n: string) => new THREE.TextureLoader().loadAsync(`/${id}/${n}.jpg`).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.userData.keep = true; return t; });
  const [photo, wide, raw] = await Promise.all([tex('ground'), tex('region'), fetch(`/${id}/survey.bin`).then(async (r) => {
    if (!r.ok) throw new Error('Could not load the survey of ' + id);
    const b = await r.arrayBuffer(), z = new Uint8Array(b); // some servers unpack gzip on the way, some do not
    return z[0] === 0x1f && z[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b;
  })]);
  const [, nt, np] = new Int32Array(raw, 0, 4); let o = 16;
  const take = (n: number) => { const a = new Int16Array(raw, o, n); o += n * 2; return a; }, d = take(N * N), h = new Float32Array(N * N);
  for (let j = 0; j < N; j++) { let p = 0; for (let i = 0; i < N; i++) h[j * N + i] = (p += d[j * N + i]) / 25; }
  const region = Float32Array.from(take(G * G), (v) => v / 10), list = (n: number) => Float32Array.from(take(n * 3), (v, i) => (i % 3 === 2 ? v / 100 : v / 20)), trees = list(nt); o += np * 6;
  const cover = [0, 1, 2, 3, 4].map((k) => new Uint8Array(raw, o + k * C * C, C * C)); cache.set(id, { h, region, trees, cover, photo, wide });
}
/** Height of the wider region, for the horizon and anything past the detailed square. */
export function regionHeight(s: Survey, x: number, z: number) {
  const a = clamp((x + REGION) / (2 * REGION) * G - 0.5, 0, G - 1.001), b = clamp((z + REGION) / (2 * REGION) * G - 0.5, 0, G - 1.001), i = a | 0, j = b | 0, u = a - i, v = b - j, r = s.region, o = j * G + i;
  return (r[o] * (1 - u) + r[o + 1] * u) * (1 - v) + (r[o + G] * (1 - u) + r[o + G + 1] * u) * v;
}
