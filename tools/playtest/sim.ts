// A whole mission with the real game logic and no picture: real ground, trees, buildings that break, vehicles, soldiers and flight physics.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Game } from '../../src/game.ts';
import type { Controls } from '../../src/input.ts';
import type { MissionDef } from '../../src/missions.ts';
import type { World } from '../../src/world.ts';
import type { TreeInst } from '../../src/trees.ts';

export const FRAME = 1 / 30;
/** A model file without its pictures, which need a browser to decode. */
function bare(path: string): ArrayBuffer {
  const b = readFileSync(new URL('../../public' + path, import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString());
  for (const k of ['images', 'textures', 'samplers']) delete j[k];
  const drop = (o: Record<string, unknown>) => { for (const k of Object.keys(o)) if (/Texture$/.test(k)) delete o[k]; else if (o[k] && typeof o[k] === 'object') drop(o[k] as Record<string, unknown>); };
  (j.materials ?? []).forEach(drop);
  let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]);
  const head = Buffer.alloc(20); b.copy(head, 0, 0, 12); head.writeUInt32LE(t.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([head, t, b.subarray(20 + n)]); out.writeUInt32LE(out.length, 8);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}
const blank = () => new THREE.Texture();
Object.assign(THREE.TextureLoader.prototype, { load: blank, loadAsync: async () => blank() });
const missing: string[] = [];
/** Model files that could not be read. The decorative ones from Poly Haven change nothing in the rules: World places their hit boxes itself. */
export const missingModels = missing;
Object.assign(GLTFLoader.prototype, { async loadAsync(this: GLTFLoader, u: string) {
  if (u.endsWith('.gltf')) return { scene: new THREE.Group(), animations: [] };
  try { return await this.parseAsync(bare(u.endsWith('Soldier.glb') ? '/assets/models/Soldier.glb' : u), ''); } catch (e) { missing.push(`${u}: ${(e as Error).message}`); throw e; }
} });
const net = globalThis.fetch;
globalThis.fetch = (async (u: string) => (typeof u === 'string' && u.startsWith('/') ? new Response(readFileSync(new URL('../../public' + u, import.meta.url))) : net(u))) as typeof fetch;

/** mulberry32, as in src/noise.ts */
export function seeded(seed: number) { let s = seed | 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const worlds = new Map<string, Promise<World>>();
/** Where the player looks from: soldiers are never drawn, but vehicles only "cheat" themselves loose when nobody can see them. */
const seen = { from: [0, 0, 0] as number[], dir: [0, 0, 1] as number[], cos: 0.5 };
export function openWorld(map: string): Promise<World> {
  if (!worlds.has(map)) worlds.set(map, (async () => {
    const warn = console.warn; console.warn = () => {};
    const [{ World }, { buildStatics }, { Destruction }, { loadVehicles }, { loadSoldiers }] = await Promise.all([import('../../src/world.ts'), import('../../src/buildings.ts'), import('../../src/destruction.ts'), import('../../src/vehicles.ts'), import('../../src/soldier-kit.ts')]);
    const w = await World.open(map, 'day', { albedo: 1, shadow: 1, grass: 1, sky4k: false, aa: false }), st = buildStatics(w.terrain, w.terrain.map), group = st.kit.build(w.mats);
    st.kit.boxes.forEach((b) => w.grid.add(b)); w.destruction = new Destruction(st.kit, group, w.mats, w.grid, w.ground);
    const inner = w as unknown as { tags: Map<string, number[]>; props(r: null): Promise<void> }; inner.tags = st.tags; await inner.props(null);
    // Crowns are measured from pictures in the game; this is the usual share of the height
    w.forest.crownOf = (t: TreeInst) => t.h * 0.34; (w.forest as unknown as { impostor(): void }).impostor = () => {};
    await loadVehicles(); w.soldier = await loadSoldiers(); console.warn = warn;
    w.inView = (p, r) => { if (r < 5) return false; const d = [0, 1, 2].map((i) => p[i] - seen.from[i]), l = Math.hypot(...d) || 1; return (d[0] * seen.dir[0] + d[1] * seen.dir[1] + d[2] * seen.dir[2]) / l > seen.cos; };
    return w;
  })());
  return worlds.get(map)!;
}

const warm = new Set<string>();
const quiet = () => new Proxy({ shake: 0, wind: [0, 0, 0], burning: [] } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: (o, k, v) => { o[k as string] = v; return true; } });

/** Starts a mission. Everything the game leaves to chance comes from `seed`, including what the browser would draw from Math.random. */
export async function open(m: MissionDef, seed: number): Promise<{ g: Game; w: World; step(c: Controls): void; close(): void }> {
  const w = await openWorld(m.map), [{ Game }, { DEFAULT_TUNE }] = await Promise.all([import('../../src/game.ts'), import('../../src/physics.ts')]), random = Math.random;
  // three.js draws its ids from Math.random too, more of them the first time a model is built. One dry start evens that out, so a seed always gives the same battle.
  if (!warm.has(m.id)) { warm.add(m.id); new Game(w, quiet() as never, quiet() as never, m, DEFAULT_TUNE).dispose(); }
  Math.random = seeded(seed * 7919 + 13); const g = new Game(w, quiet() as never, quiet() as never, m, DEFAULT_TUNE);
  // The game starts these streams from fixed numbers, so a second try would play out much like the first
  Object.assign(g, { r: seeded(seed * 104729 + 1) }); Object.assign(g.combat, { r: seeded(seed * 15485863 + 2) }); g.drone.rand = seeded(seed * 32452843 + 3);
  if (w.destruction) Object.assign(w.destruction, { r: seeded(seed * 86028121 + 4) });
  const known = new WeakSet<object>(), cools = seeded(seed * 49979693 + 5), greet = () => { for (const s of g.squad) if (!known.has(s)) { known.add(s); s.cool = 1 + cools() * 2; } }; // the one thing in the rules that a soldier draws from Math.random
  const cam = new THREE.Vector3();
  return { g, w, step(c) {
    const R = g.phase === 'fly' ? g.reaper : null, d = g.drone;
    if (R) { const v = [0, 1, 2].map((i) => R.aim[i] - R.p[i]), l = Math.hypot(...v) || 1; seen.from = R.p; seen.dir = v.map((x) => x / l); seen.cos = Math.cos(R.fov * Math.PI / 360 * 1.5); w.focus = { at: R.aim, m: 1 / Math.tan(R.fov * Math.PI / 360) }; cam.set(...R.p); w.eye.set(...R.aim); }
    else { const M = d.matrix(), fly = g.phase === 'fly' || g.phase === 'lost'; seen.from = fly ? d.p : g.phase === 'review' ? g.reviewAt : w.home; seen.dir = fly ? [-M[2], -M[5], -M[8]] : [0, 1, 0]; seen.cos = fly ? 0.55 : 0.99; w.focus = null; cam.set(...(seen.from as [number, number, number])); w.eye.copy(cam); }
    greet(); g.update(FRAME, c, cam);
  }, close() { g.dispose(); w.focus = null; Math.random = random; } };
}
