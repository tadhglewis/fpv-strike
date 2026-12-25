// The real maps without a GPU: ground, trees, buildings, wires and props as colliders, for checking that courses can be flown.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { World } from '../src/world.ts';
import type { TreeInst } from '../src/trees.ts';

const blank = () => new THREE.Texture();
Object.assign(THREE.TextureLoader.prototype, { load: blank, loadAsync: async () => blank() });
Object.assign(GLTFLoader.prototype, { loadAsync: async () => ({ scene: new THREE.Group(), animations: [] }) });
const net = globalThis.fetch; globalThis.fetch = (async (u: string) => (u.startsWith('/') ? new Response(readFileSync(new URL('../public' + u, import.meta.url))) : net(u))) as typeof fetch;

const open = new Map<string, Promise<World>>();
export function realWorld(map: string): Promise<World> {
  if (!open.has(map)) open.set(map, (async () => {
    // Loaded late: the tree library asks for its pictures as soon as it is imported
    const [{ World }, { buildStatics }] = await Promise.all([import('../src/world.ts'), import('../src/buildings.ts')]);
    const w = await World.open(map, 'day', { albedo: 1, shadow: 1, grass: 1, sky4k: false, aa: false }); buildStatics(w.terrain, w.terrain.map).kit.boxes.forEach((b) => w.grid.add(b));
    await (w as unknown as { props(r: null): Promise<void> }).props(null); w.forest.crownOf = (t: TreeInst) => t.h * 0.34; return w;
  })()); return open.get(map)!;
}
