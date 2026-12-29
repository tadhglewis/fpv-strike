// Records soldiers moving with the original code, for the Godot port to replay: npx tsx tools/compare/golden-figure.ts
// Every pose, changes between them, legs at all sorts of paces, hands at work, weapons, slopes and distance. Also who a squad is made of.
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { rng } from '../../src/noise';
import { Figure, POSES, type PoseId } from '../../src/figure';
import { loadSoldiers, lodAt, makeSoldier, nextLook, outfit, type Load, type SoldierType } from '../../src/soldier-kit';
import type { SquadDef } from '../../src/missions';

const file = (p: string) => readFileSync(new URL(`../../public${p}`, import.meta.url)), cut = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
/** The sample figure without its pictures, which need a browser to decode */
function bare() { const b = file('/assets/models/Soldier.glb'), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString()); for (const k of ['images', 'textures', 'samplers']) delete j[k]; j.materials = j.materials.map((m: { name: string }) => ({ name: m.name })); let t = Buffer.from(JSON.stringify(j)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]); const h = Buffer.alloc(20); b.copy(h, 0, 0, 12); h.writeUInt32LE(t.length, 12); h.writeUInt32LE(0x4e4f534a, 16); const o = Buffer.concat([h, t, b.subarray(20 + n)]); o.writeUInt32LE(o.length, 8); return cut(o); }
let missing = false; const L = GLTFLoader.prototype; L.loadAsync = function (this: GLTFLoader, u: string) { if (u.endsWith('soldiers.glb') && missing) return Promise.reject(new Error('left out on purpose')); return this.parseAsync(u.endsWith('Soldier.glb') ? bare() : cut(file(u)), ''); } as typeof L.loadAsync;
THREE.TextureLoader.prototype.loadAsync = async () => Object.assign(new THREE.Texture(), { image: { width: 4, height: 4 } }) as never;
(globalThis as any).document = { createElement: () => ({ getContext: () => ({ drawImage: () => undefined, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8Array(w * h * 4) }) }) }) }; console.warn = () => undefined;

// three draws chance as well, to name its objects, and those draws are not the game's
let calls = 0; const chance = rng(99), names = rng(98); Error.stackTraceLimit = 3; Math.random = () => { if (new Error().stack!.includes('generateUUID')) return names(); calls++; return chance(); };
const T: SoldierType[] = ['leader', 'rifle', 'gunner', 'at', 'medic', 'marksman', 'crew'], LD: Load[] = ['light', 'medium', 'heavy'], P = Object.keys(POSES) as PoseId[], r5 = (x: number) => +x.toFixed(7), r = rng(5), any = <A>(l: readonly A[]) => l[Math.floor(r() * l.length)];
const JOINTS = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];
/** What is set before a frame: only what changes */
interface Set { pose?: PoseId; legs?: [string, number]; busy?: string; tube?: boolean; pitch?: number; kick?: number; feet?: number[]; snap?: boolean; rifle?: boolean; back?: boolean; far?: boolean }
type Step = [frames: number, dt: number, set: Set];
const runs: object[] = [], at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), out = new THREE.Vector3();
let gltf: GLTF;
function run(name: string, steps: Step[], every: number) {
  const type = any(T), load = type === 'crew' ? 'light' : any(LD), ours = r() < 0.5, seed = Math.floor(r() * 1e6), kit = makeSoldier({ type, load }, ours, rng(seed)), f = new Figure(gltf, kit), a = f as any, scale = f.root.scale.x, seen: number[][] = []; f.root.position.set(12.5, 3.25, -40); f.root.rotation.set(0.1, r() * 6, -0.05); const root = [...f.root.position.toArray(), ...f.root.quaternion.toArray()]; let n = 0, far = false;
  for (const [frames, dt, set] of steps) {
    if (set.pose) f.pose = set.pose; if (set.legs) f.legs(set.legs[0] as 'Idle', set.legs[1]); if (set.busy !== undefined) f.busy = set.busy as ''; if (set.tube !== undefined) f.tube = set.tube; if (set.pitch !== undefined) f.pitch = set.pitch; if (set.kick !== undefined) f.kick = set.kick; if (set.feet) f.feet = set.feet; if (set.rifle !== undefined) f.rifle.visible = set.rifle; if (set.back !== undefined) f.launcher.visible = set.back; if (set.far !== undefined) far = set.far; if (set.snap) f.snap();
    for (let i = 0; i < frames; i++) { f.update(dt, far); if (n++ % every) continue; f.root.updateMatrixWorld(true); const inv = f.root.matrixWorld.clone().invert(), row: number[] = [n - 1, f.lie, calls]; f.muzzle(out); row.push(...out.toArray());
      for (const o of [f.rifle, f.launcher]) row.push(...o.position.toArray(), ...o.quaternion.toArray()); const k = a.knife as THREE.Object3D | null; row.push(k?.visible ? 1 : 0, ...(k?.visible ? [...k.position.toArray(), ...k.quaternion.toArray()] : [0, 0, 0, 0, 0, 0, 1]));
      for (const j of JOINTS) { f.root.getObjectByName(`mixamorig${j}`)!.matrixWorld.clone().premultiply(inv).decompose(at, q, s); row.push(...at.toArray(), ...q.toArray()); } seen.push(row.map(r5)); }
  }
  runs.push({ name, type, load, ours, seed, scale, pace: kit.pace, gun: missing ? '' : outfit({ type, load }, ours, Math.floor(rng(seed)() * (type === 'rifle' ? 3 : 2))).gun, plain: missing, root, steps, every, seen }); f.dispose();
}
const CLIPS = ['Idle', 'Walk', 'Run'], legs = (): [string, number] => { const c = any(CLIPS); return [c, c === 'Idle' ? 1 : any([0.3, 0.75, 1, 1.2, 1.35, -0.7, -1])]; };
/** Anything at any moment, much faster than a battle would ask for it */
const wild = (n: number): Step[] => Array.from({ length: n }, () => { const e: Set = {}; if (r() < 0.6) e.pose = any(P); if (r() < 0.5) e.legs = legs(); if (r() < 0.2) e.busy = any(['', '', 'wave', 'work', 'crawl']); if (r() < 0.12) e.tube = r() < 0.5; if (r() < 0.3) e.pitch = r() < 0.4 ? 0 : (r() - 0.5) * 1.8; if (r() < 0.3) e.kick = any([1, 0.7, 2.5]); if (r() < 0.2) e.feet = r() < 0.4 ? [0, 0] : [(r() - 0.5) * 1.2, (r() - 0.5) * 1.2]; if (r() < 0.08) e.snap = true; if (r() < 0.1) e.rifle = r() < 0.7; if (r() < 0.2) e.back = r() < 0.6; if (r() < 0.12) e.far = r() < 0.4; return [1 + Math.floor(r() * 34), any([1 / 60, 1 / 60, 1 / 60, 1 / 30, 1 / 144, 0.05]), e]; });

async function all(some: boolean) {
  gltf = await loadSoldiers();
  if (some) { for (let i = 0; i < 12; i++) run(`plain ${i}`, wild(12), 9); return; }
  for (const p of P) { run(`${p}, up and down`, [[70, 1 / 60, { pose: p }], [30, 1 / 60, { pitch: 0.5, kick: 1 }], [30, 1 / 60, { pitch: -0.6, kick: 0.7 }], [20, 1 / 60, { pose: 'ready', pitch: 0 }]], 11); run(`${p} at once`, [[1, 1 / 60, { pose: p, snap: true }], [400, 1 / 60, {}]], 80); }
  for (const p of ['ready', 'run', 'stoop', 'aim', 'dash', 'drag'] as PoseId[]) for (const c of ['Walk', 'Run']) for (const pace of [0.3, 1, 1.35, -0.8]) run(`${p} ${c} ${pace}`, [[10, 1 / 60, { pose: p }], [100, 1 / 60, { legs: [c, pace] }], [30, 1 / 60, { legs: ['Idle', 1] }]], 13);
  for (const b of ['wave', 'work', 'crawl']) run(b, [[90, 1 / 60, { pose: b === 'wave' ? 'back' : b === 'work' ? 'treat' : 'crawl', busy: b }], [40, 1 / 60, { busy: '', pose: 'ready' }]], 9);
  run('launcher', [[60, 1 / 60, { back: true }], [60, 1 / 60, { pose: 'launch', tube: true, pitch: 0.12 }], [30, 1 / 60, { kick: 2.5 }], [60, 1 / 60, { pose: 'ready', tube: false, pitch: 0 }]], 7);
  run('uneven', [[40, 1 / 60, { feet: [0.2, -0.15] }], [40, 1 / 60, { feet: [-0.7, 0.6], pose: 'kneel' }], [40, 1 / 60, { pose: 'prone' }]], 7);
  run('far away', [[30, 1 / 30, { legs: ['Walk', 1] }], [30, 1 / 30, { far: true }], [30, 1 / 30, { pose: 'kneel' }], [30, 1 / 30, { pose: 'run', legs: ['Run', 1] }], [30, 1 / 30, { far: false }]], 7);
  run('quick changes', Array.from({ length: 40 }, (_, i): Step => [1 + (i % 9), 1 / 60, { legs: [CLIPS[(i * 2 + (i >> 2)) % 3], 1] }]), 5);
  run('stands and looks about', [[3000, 1 / 60, {}]], 150);
  for (let i = 0; i < 90; i++) run(`wild ${i}`, wild(14), 13);
}
await all(false); let asked = 0; const looks: object[] = [];
{ const squads = [{ n: 7 }, { n: 10, attack: 'x' }, { n: 3, load: 'heavy' }, { n: 5, mix: ['crew'] }, { n: 12, mix: ['rifle', 'medic', 'crew'], attack: 'x' }, { n: 0 }] as unknown as SquadDef[], d = rng(31); for (let i = 0; i < 400; i++) { const k = Math.floor(d() * squads.length), l = nextLook(squads[k], d), ours = d() < 0.5, kit = makeSoldier(l, ours, d); looks.push([k, l.type, l.load, ours, kit.pace, kit.root.scale.x, (kit.gun as THREE.Mesh).userData.hold.muzzle.z]); } }
const lods: number[][] = []; { let was = 1; for (let i = 0; i < 300; i++) { const d = r() * 80; was = lodAt(d, was); lods.push([d, was]); } }
missing = true; await all(true); asked = calls;
writeFileSync(new URL('../../godot/test/golden-figure.json', import.meta.url), JSON.stringify({ joints: JOINTS, runs, looks, lods, asked })); console.log(runs.length, 'runs,', runs.reduce((n, x: any) => n + x.seen.length, 0), 'moments,', calls, 'draws of chance');
