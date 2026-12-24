import * as THREE from 'three';

/** Vertex clustering. Scanned props ship at film density; this keeps the silhouette and UV islands at a game budget. */
export function decimate(g: THREE.BufferGeometry, maxTris: number): THREE.BufferGeometry {
  const src = g.index ? g : (() => { const c = g.clone(); c.setIndex([...Array(c.getAttribute('position').count).keys()]); return c; })(), ix = src.index!, p = src.getAttribute('position'), n = src.getAttribute('normal'), uv = src.getAttribute('uv');
  if (ix.count / 3 <= maxTris) return g; src.computeBoundingBox(); const b = src.boundingBox!, sz = b.getSize(new THREE.Vector3()), D = Math.max(sz.x, sz.y, sz.z);
  for (let cells = 60; ; cells = Math.floor(cells * 0.8)) {
    const cell = D / cells, /* Texture patches are kept apart, in fewer groups as the mesh gets coarser */ seams = cells > 40 ? 7 : cells > 22 ? 4 : 2, ids = new Map<string, number>(), rep: number[] = [], sum: number[][] = [], map = new Int32Array(p.count);
    for (let i = 0; i < p.count; i++) { const k = `${Math.round((p.getX(i) - b.min.x) / cell)},${Math.round((p.getY(i) - b.min.y) / cell)},${Math.round((p.getZ(i) - b.min.z) / cell)},${uv ? Math.floor(uv.getX(i) * seams) + '_' + Math.floor(uv.getY(i) * seams) : ''},${Math.round(n.getX(i))}${Math.round(n.getY(i))}${Math.round(n.getZ(i))}`; let q = ids.get(k); if (q === undefined) { q = rep.length; ids.set(k, q); rep.push(i); sum.push([0, 0, 0, 0, 0, 0, 0]); } map[i] = q; const s = sum[q]; s[0] += p.getX(i); s[1] += p.getY(i); s[2] += p.getZ(i); s[3] += n.getX(i); s[4] += n.getY(i); s[5] += n.getZ(i); s[6]++; }
    const out: number[] = []; for (let t = 0; t < ix.count; t += 3) { const a = map[ix.getX(t)], c = map[ix.getX(t + 1)], d = map[ix.getX(t + 2)]; if (a !== c && c !== d && a !== d) out.push(a, c, d); }
    if (out.length / 3 > maxTris && cells > 11) continue;
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(sum.flatMap((s) => [s[0] / s[6], s[1] / s[6], s[2] / s[6]]), 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(sum.flatMap((s) => { const l = Math.hypot(s[3], s[4], s[5]) || 1; return [s[3] / l, s[4] / l, s[5] / l]; }), 3));
    if (uv) o.setAttribute('uv', new THREE.Float32BufferAttribute(rep.flatMap((i) => [uv.getX(i), uv.getY(i)]), 2)); o.setIndex(out); return o;
  }
}
