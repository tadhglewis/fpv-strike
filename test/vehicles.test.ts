import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { makeVehicle, type VehicleKind } from '../src/vehicles';
import { onto, pitchOf, takeApart, type Taken } from '../src/vehicle-parts';

/** Reads the meshes straight out of a .glb, without textures, which need a browser. */
function read(file: string) {
  const b = readFileSync(new URL(`../public/vehicles/${file}.glb`, import.meta.url)), l = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + l).toString()), bin = b.subarray(28 + l);
  const at = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type], T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array, o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return new THREE.BufferAttribute(new T(new Uint8Array(bin.subarray(o, o + a.count * n * T.BYTES_PER_ELEMENT)).buffer), n); };
  return (j.nodes as { name: string; mesh?: number }[]).filter((n) => n.mesh !== undefined).flatMap((n) => (j.meshes[n.mesh!].primitives as { material: number; indices: number; attributes: Record<string, number> }[]).map((p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', at(p.attributes.POSITION)); g.setAttribute('normal', at(p.attributes.NORMAL)); g.setAttribute('uv', at(p.attributes.TEXCOORD_0)); g.setIndex(at(p.indices)); return { node: n.name, mat: j.materials[p.material].name as string, g }; }));
}
const split = (file: string) => read(file).map((m) => ({ ...m, got: takeApart(file, m.node, m.mat, m.g) })), tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
const all = (s: ReturnType<typeof split>, part: string): Taken[] => s.flatMap((m) => m.got.filter((t) => t.part === part));
/** Where a corner ends up for the given blend shape weights, the way the graphics card works it out. */
const blend = (g: THREE.BufferGeometry, w: number[], i: number) => { const P = g.getAttribute('position'), M = g.morphAttributes.position!, base = 1 - w.reduce((a, b) => a + b, 0); return [0, 1, 2].map((k) => P.getComponent(i, k) * base + w.reduce((s, x, j) => s + x * M[j].getComponent(i, k), 0)); };

for (const file of ['ural', 'mtlb', 't10m', 'zis2']) test(`${file}: no triangle is lost or doubled when it is taken apart`, () => { for (const m of split(file)) assert.equal(m.got.reduce((s, t) => s + tris(t.geometry), 0), tris(m.g), `${m.node} ${m.mat}`); });

test('the truck has two steered wheels and four driven ones, all the same size', () => {
  const s = split('ural'), [l] = all(s, 'left'), [r] = all(s, 'right'), [rear] = all(s, 'rear'); assert.equal(l.wheels!.length, 1); assert.equal(r.wheels!.length, 1); assert.equal(rear.wheels!.length, 4); assert.ok(l.wheels![0].x < -1 && r.wheels![0].x > 1);
  for (const w of [...l.wheels!, ...r.wheels!, ...rear.wheels!]) { assert.ok(Math.abs(w.r - 0.595) < 0.01); assert.ok(Math.abs(w.y - w.r) < 0.02, 'stands on the ground'); }
  // Nothing round is left where the wheels were: the hull keeps no surface at tyre radius
  const hull = s.find((m) => m.node === 'hull')!.got.find((t) => t.part === 'rest')!.geometry.getAttribute('position'); for (const w of [...l.wheels!, ...rear.wheels!]) for (let i = 0; i < hull.count; i++) if (Math.abs(hull.getX(i)) > 1.1 && hull.getX(i) * w.x > 0) assert.ok(Math.hypot(hull.getY(i) - w.y, hull.getZ(i) - w.z) > w.r * 0.9 || hull.getY(i) > w.y, 'wheel piece left on the hull');
});
test('the tracked vehicles have the right running gear', () => {
  const count = (f: string) => all(split(f), 'wheels').flatMap((t) => t.wheels!), a = count('mtlb'), t = count('t10m'); assert.equal(a.length, 16); assert.equal(t.length, 24); for (const w of [a, t]) assert.equal(w.filter((q) => q.x < 0).length, w.length / 2);
  assert.equal(t.filter((w) => w.y < 0.5).length, 14, 'seven road wheels a side'); assert.equal(a.filter((w) => w.y < 0.4).length, 12, 'six road wheels a side');
});
test('tracks are closed loops of evenly spaced links', () => {
  for (const [f, n, pitch] of [['mtlb', 92, 0.114], ['t10m', 86, 0.166]] as const) for (const L of all(split(f), 'track')[0].links!) { assert.equal(L.length, n); assert.ok(Math.abs(pitchOf(L) - pitch) < 0.002); L.forEach((l, i) => { const q = L[(i + 1) % n]; assert.ok(Math.hypot(q.y - l.y, q.z - l.z) < pitch * 1.45, `${f} gap at ${i}`); }); const low = L.filter((l) => l.y < 0.2 && Math.abs(l.z) < 1); low.forEach((l) => { const q = L[(L.indexOf(l) + 1) % n]; assert.ok(q.z > l.z, 'ground run moves back as it drives forward'); }); }
});
test('a wheel keeps its shape and its axle at every angle', () => {
  for (const t of [...all(split('ural'), 'rear'), ...all(split('t10m'), 'wheels')]) { const P = t.geometry.getAttribute('position'), axle = t.geometry.morphAttributes.position!; for (let g = 0; g < t.rolls!.length; g++) for (const a of [0.7, 2.4, 4]) { const w = new Array(t.rolls!.length * 2).fill(0); w[g * 2] = 1 - Math.cos(a) - Math.sin(a); w[g * 2 + 1] = Math.sin(a);
    for (let i = 0; i < P.count; i += 97) { const q = blend(t.geometry, w, i), mine = Math.abs(axle[g * 2].getY(i) - P.getY(i)) + Math.abs(axle[g * 2].getZ(i) - P.getZ(i)) > 1e-6; if (!mine) { assert.ok(Math.abs(q[1] - P.getY(i)) < 1e-5 && Math.abs(q[2] - P.getZ(i)) < 1e-5, 'other wheels stay put'); continue; } const cy = axle[g * 2].getY(i), cz = axle[g * 2].getZ(i); assert.ok(Math.abs(Math.hypot(q[1] - cy, q[2] - cz) - Math.hypot(P.getY(i) - cy, P.getZ(i) - cz)) < 1e-5); assert.ok(Math.abs(q[0] - P.getX(i)) < 1e-5); } } }
});
test('rolling forward turns the top of a wheel forward', () => { const [t] = all(split('ural'), 'left'), P = t.geometry.getAttribute('position'); let top = 0; for (let i = 0; i < P.count; i++) if (P.getY(i) > P.getY(top)) top = i; const a = -0.2; assert.ok(blend(t.geometry, [1 - Math.cos(a) - Math.sin(a), Math.sin(a)], top)[2] < P.getZ(top)); });
test('a link carried to the next place sits on it squarely', () => { const a = { y: 1, z: 2, a: 0.1 }, b = { y: 1.1, z: 2.2, a: 0.6 }; assert.deepEqual(onto(a, b, a.y, a.z), [b.y, b.z]); const [y, z] = onto(a, b, a.y + Math.sin(a.a), a.z + Math.cos(a.a)); assert.ok(Math.abs(y - b.y - Math.sin(b.a)) < 1e-9 && Math.abs(z - b.z - Math.cos(b.a)) < 1e-9); });
test('the tank gun and the APC turret come away from their mounts', () => { const gun = all(split('t10m'), 'gun')[0].geometry; gun.computeBoundingBox(); assert.ok(gun.boundingBox!.min.z < -6 && gun.boundingBox!.max.z < -0.9); assert.ok(gun.boundingBox!.max.x < 0.5 && gun.boundingBox!.min.x > -0.5); const s = split('mtlb'); assert.ok(all(s, 'turret').length >= 1); assert.ok(all(s, 'gun').length >= 1); });
test('our own models have the nodes the game looks for, with shade and wear in their colours', () => {
  for (const [f, names] of [['flak', ['bed', 'turret', 'gun', 'mark', 'muzzle']], ['rockets', ['bed', 'turret', 'gun', 'mark', 'muzzle']], ['mg', ['gun', 'muzzle']], ['carrier', ['bed', 'turret', 'gun', 'muzzle', 'wheel', 'cage', 'mark', 'door_up_l', 'door_up_r', 'door_low_l', 'door_low_r']]] as const) { const b = readFileSync(new URL(`../public/vehicles/${f}.glb`, import.meta.url)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()), have = j.nodes.map((n: { name: string }) => n.name); for (const n of names) assert.ok(have.includes(n), `${f} has no ${n}`); for (const m of j.meshes) for (const p of m.primitives) assert.ok('COLOR_0' in p.attributes && 'TEXCOORD_0' in p.attributes); for (const m of j.materials) assert.ok(['paint', 'kit'].includes(m.name)); }
});
test('the APC has two rear doors that come off the hull', () => { const s = split('mtlb'); for (const [name, side] of [['doorL', -1], ['doorR', 1]] as const) { const g = all(s, name).map((t) => t.geometry).sort((a, b) => tris(b) - tris(a)); assert.ok(g.length >= 1); g[0].computeBoundingBox(); const b = g[0].boundingBox!; assert.ok(b.max.x - b.min.x > 0.7 && b.max.x - b.min.x < 0.9); assert.ok((b.min.x + b.max.x) * side > 0 && b.min.z > 2.85); } });
test('every vehicle still works when its model file is missing', () => {
  const mats = new Proxy({}, { get: (o: Record<string, THREE.Material>, k: string) => o[k] ??= new THREE.MeshStandardMaterial() }) as Parameters<typeof makeVehicle>[1];
  for (const kind of ['tank', 'apc', 'carrier', 'truck', 'jammer', 'flak', 'rockets'] as VehicleKind[]) for (const friend of [false, true]) {
    const m = makeVehicle(kind, mats, 0, { friend }); assert.ok(m.boxes.length, kind); assert.ok(m.rig, `${kind} has no rig`); m.rig!.drive(0.3, 1, 1, 1); m.rig!.wound('left'); m.rig!.wound('right'); m.rig!.wound('engine'); m.rig!.doors?.(1); if (['flak', 'rockets', 'apc', 'carrier'].includes(kind)) assert.ok(m.gun && m.muzzle && m.turret, `${kind} has no gun`);
    m.group.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(m.group), s = b.getSize(new THREE.Vector3()); assert.ok(s.x > 2 && s.x < 5 && s.z > 5 && s.z < 13, `${kind} is ${s.toArray().map((v) => v.toFixed(1))}`);
  }
});
