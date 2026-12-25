// A real map, real soldiers and vehicles and the real fighting, without a picture. For tuning battles and testing them.
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { realWorld } from './realworld.ts';
import type { Game as GameT } from '../src/game.ts';
import type { MissionDef, SquadDef, UnitDef } from '../src/missions.ts';

/** The figure without its pictures, which need a browser to decode. */
function figure() {
  const b = readFileSync(new URL('../public/assets/models/Soldier.glb', import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()); for (const k of ['images', 'textures', 'samplers']) delete j[k]; j.materials = j.materials.map((m: { name: string }) => ({ name: m.name }));
  let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]); const head = Buffer.alloc(20); b.copy(head, 0, 0, 12); head.writeUInt32LE(t.length, 12); head.writeUInt32LE(0x4e4f534a, 16); const out = Buffer.concat([head, t, b.subarray(20 + n)]); out.writeUInt32LE(out.length, 8); return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}
const quiet = () => new Proxy({ shake: 0, wind: [0, 0, 0] } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: (o, k, v) => { o[k as string] = v; return true; } });
let ready: Promise<unknown> | null = null;
export async function battle(map: string, units: UnitDef[], squads: SquadDef[], more: Partial<MissionDef> = {}): Promise<{ g: GameT; run(s: number, each?: (g: GameT) => void): void }> {
  const w = await realWorld(map); ready ??= (async () => { const { loadSoldiers } = await import('../src/soldier-kit.ts'), P = GLTFLoader.prototype, was = P.loadAsync; P.loadAsync = function (this: GLTFLoader, u: string) { return u.endsWith('Soldier.glb') ? this.parseAsync(figure(), '') : was.call(this, u); } as typeof was; const s = await loadSoldiers(); P.loadAsync = was; return s; })();
  w.soldier = await ready as typeof w.soldier; const [{ Game }, { DEFAULT_TUNE }] = await Promise.all([import('../src/game.ts'), import('../src/physics.ts')]);
  const m = { id: 'test', group: 'x', map, name: 'Test', brief: '', hint: '', drones: { strike: 9, dropper: 9, reaper: 9 }, sky: 'day', units, squads, ...more } as MissionDef;
  const g = new Game(w, quiet() as never, quiet() as never, m, DEFAULT_TUNE), c = { roll: 0, pitch: 0, yaw: 0, throttle: 0, centering: false, events: [], switches: {} } as never, at = { x: 0, y: 1e5, z: 0 } as never;
  return { g, run(s, each) { for (let i = 0; i < s * 30; i++) { g.update(1 / 30, c, at); each?.(g); } } };
}
