import { sphereBox, type ColliderGrid } from './kit';
import type { P2 } from './maps';

// Finding a way on foot round houses, walls and wrecks, for people whose straight line has run into something.

const C = 0.8, SPAN = 46, N = SPAN * 2 + 1;
/** Corners to walk by from a to b, or as near to b as can be got within about 35 metres. Empty when there is nothing better than where he stands. */
export function footpath(grid: ColliderGrid, ground: (x: number, z: number) => number, a: P2, b: P2, most = 2600): P2[] {
  const X = (i: number) => a[0] + (i % N - SPAN) * C, Z = (i: number) => a[1] + (Math.floor(i / N) - SPAN) * C, shut = new Int8Array(N * N), cost = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), start = SPAN * N + SPAN;
  const solid = (x: number, z: number) => { const y = ground(x, z) + 0.8; for (const q of grid.near(x, z, 1)) if (q.what !== 'wire' && sphereBox(q, x, y, z, 0.42)) return true; return false; };
  const open = (i: number) => (shut[i] ||= i !== start && solid(X(i), Z(i)) ? 1 : 2) === 2, left = (i: number) => Math.hypot(X(i) - b[0], Z(i) - b[1]) / C;
  // Buckets by whole cells of distance: plenty for a walk of this length
  const rows: number[][] = []; const put = (i: number, f: number) => (rows[Math.round(f * 2)] ??= []).push(i); cost[start] = 0; put(start, left(start)); let best = start, near = left(start), seen = 0;
  for (let r = 0; r < rows.length && seen < most; r++) for (const row = rows[r] ?? []; row.length && seen < most;) {
    const i = row.pop()!, u = i % N, v = Math.floor(i / N), d = left(i); if (Math.round((cost[i] + d) * 2) < r) continue; seen++; if (d < near) { near = d; best = i; if (d < 1) { seen = most; break; } }
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { if ((!p && !q) || u + p < 0 || v + q < 0 || u + p >= N || v + q >= N) continue; const k = i + q * N + p; if (!open(k) || (p && q && !(open(i + p) && open(i + q * N)))) continue; const c = cost[i] + (p && q ? 1.414 : 1); if (c < cost[k] - 1e-4) { cost[k] = c; from[k] = i; put(k, Math.max(c + left(k), r / 2)); } }
  }
  if (best === start) return []; const cells: number[] = []; for (let i = best; i >= 0; i = from[i]) cells.push(i); cells.reverse();
  // Straighten it: skip every corner that can be seen past
  const clear = (i: number, j: number) => { const n = Math.ceil(Math.hypot(X(j) - X(i), Z(j) - Z(i)) / 0.5); for (let k = 1; k < n; k++) if (solid(X(i) + (X(j) - X(i)) * k / n, Z(i) + (Z(j) - Z(i)) * k / n)) return false; return true; };
  const out: P2[] = []; for (let i = 0; i < cells.length - 1;) { let j = Math.min(cells.length - 1, i + 24); while (j > i + 1 && !clear(cells[i], cells[j])) j = Math.max(i + 1, j - 3); out.push([X(cells[j]), Z(cells[j])]); i = j; } return out;
}
