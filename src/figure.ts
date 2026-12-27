import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { holdOf, type Kitted } from './soldier-kit';
import { clamp } from './noise';

// Puts a soldier into any pose. The model only comes with idle, walk and run clips, so those drive the legs and everything else is worked out here:
// where hips, chest and head are, where the feet stand, and where the weapon is. Arms and legs then reach for those points.
// All of it happens in the figure's own space: metres, standing at the origin, facing -z, left hand towards -x.

type Side = 'Left' | 'Right';
/** hip and chest and head: pitch (negative bends forward), yaw (positive turns left), roll. gun: offset from the chest joint, pitch, yaw, roll. */
export interface Pose { hip: number[]; hipR: number[]; chest: number[]; head: number[]; /** ankle x, y, z, pitch, yaw */ left: number[]; right: number[]; gun: number[]; /** 1: hands on the weapon */ hold: number; handL: number[]; handR: number[]; /** 1: legs and hips follow the clip */ legs: number; /** hips lowered while the clip walks */ drop: number; /** 1: lies on the ground, so the body follows the slope */ lie: number }
const FREE = { hold: 0, handL: [-0.3, 0.95, -0.1], handR: [0.3, 0.95, -0.1] }, ON = { hold: 1, handL: [-0.3, 0.95, -0.1], handR: [0.3, 0.95, -0.1] }, STAND = { hip: [0, 0.98, 0], hipR: [0, -0.3, 0], left: [-0.13, 0.13, -0.24, 0, 0.1], right: [0.12, 0.13, 0.2, 0, -0.5] };
export const POSES = {
  /** Weapon held low across the body */
  ready: { ...STAND, chest: [-0.08, -0.3, 0], head: [-0.03, 0, 0], gun: [0.1, -0.12, -0.33, -0.62, 0.62, 0.1], ...ON, legs: 1, drop: 0, lie: 0 },
  run: { ...STAND, chest: [-0.3, -0.12, 0], head: [-0.08, 0, 0], gun: [0.03, -0.1, -0.36, 0.42, 1.0, 0], ...ON, legs: 1, drop: 0.03, lie: 0 },
  /** Bent low while moving under fire */
  stoop: { ...STAND, chest: [-0.72, -0.2, 0], head: [-0.2, 0, 0], gun: [0.09, -0.12, -0.4, -0.25, 0.5, 0], ...ON, legs: 1, drop: 0.2, lie: 0 },
  aim: { ...STAND, chest: [-0.14, -0.72, 0], head: [-0.16, -0.04, -0.16], gun: [0.085, 0.1, -0.36, 0, 0, 0], ...ON, legs: 1, drop: 0.05, lie: 0 },
  kneel: { hip: [0.02, 0.56, 0.1], hipR: [0, -0.55, 0], chest: [-0.2, -0.72, 0], head: [-0.16, -0.04, -0.16], left: [-0.14, 0.12, -0.32, 0, 0.1], right: [0.13, 0.12, 0.5, -1.05, -0.35], gun: [0.085, 0.1, -0.36, 0, 0, 0], ...ON, legs: 0, drop: 0, lie: 0.35 },
  /** Behind cover, head down */
  duck: { hip: [0.02, 0.42, 0.12], hipR: [-0.2, -0.4, 0], chest: [-0.72, -0.25, 0], head: [-0.42, 0.05, 0], left: [-0.15, 0.12, -0.24, 0, 0.15], right: [0.14, 0.12, 0.36, -0.9, -0.3], gun: [0.07, -0.1, -0.3, 0.5, 0.75, 0], ...ON, legs: 0, drop: 0, lie: 0.35 },
  prone: { hip: [0, 0.13, 0.62], hipR: [-1.5, 0, 0], chest: [-1.12, -0.18, 0], head: [-0.12, 0, -0.12], left: [-0.32, 0.1, 1.42, -1.45, 0.4], right: [0.3, 0.1, 1.4, -1.45, -0.4], gun: [0.08, 0.06, -0.42, 0, 0, 0], ...ON, legs: 0, drop: 0, lie: 1 },
  flat: { hip: [0, 0.13, 0.62], hipR: [-1.55, 0, 0], chest: [-1.45, 0, 0], head: [-1.05, 0.5, 0], left: [-0.3, 0.1, 1.42, -1.45, 0.4], right: [0.28, 0.1, 1.4, -1.45, -0.4], gun: [0.16, -0.06, -0.42, 0, 0.12, 0.5], ...ON, legs: 0, drop: 0, lie: 1 },
  /** Launcher on the right shoulder, kneeling */
  launch: { hip: [0.02, 0.56, 0.1], hipR: [0, -0.4, 0], chest: [-0.08, -0.45, 0], head: [-0.06, 0, -0.14], left: [-0.14, 0.12, -0.32, 0, 0.1], right: [0.13, 0.12, 0.5, -1.05, -0.35], gun: [0.12, 0.17, -0.1, 0, 0, 0], ...ON, legs: 0, drop: 0, lie: 0.35 },
  /** On his back, one knee up */
  back: { hip: [0, 0.13, 0.05], hipR: [1.52, 0, 0], chest: [1.4, 0.05, 0], head: [1.15, 0.15, 0], left: [-0.16, 0.1, -0.52, 0.1, 0.25], right: [0.14, 0.08, -0.82, 1.2, -0.35], gun: [0.62, -0.1, 0.1, 0, 0.5, 1.5], hold: 0, handL: [-0.1, 0.33, 0.34], handR: [0.5, 0.06, 0.28], legs: 0, drop: 0, lie: 1 },
  /** Lying still */
  limp: { hip: [0, 0.12, 0.05], hipR: [1.55, 0, 0.08], chest: [1.52, 0.12, 0], head: [1.45, 0.55, 0], left: [-0.26, 0.08, -0.8, 1.1, 0.7], right: [0.2, 0.08, -0.83, 1.15, -0.7], gun: [0.66, -0.1, 0, 0, 0.8, 1.5], hold: 0, handL: [-0.56, 0.06, 0.3], handR: [0.5, 0.06, 0.05], legs: 0, drop: 0, lie: 1 },
  limpFront: { hip: [0, 0.13, 0.4], hipR: [-1.55, 0.1, 0], chest: [-1.52, 0.1, 0], head: [-1.45, 0.9, 0], left: [-0.24, 0.1, 1.22, -1.45, 0.4], right: [0.34, 0.1, 1.12, -1.45, -0.6], gun: [0.55, -0.08, -0.2, 0, 0.5, 1.5], hold: 0, handL: [-0.42, 0.05, -0.42], handR: [0.4, 0.05, 0.08], legs: 0, drop: 0, lie: 1 },
  crawl: { hip: [0, 0.16, 0.5], hipR: [-1.45, 0, 0], chest: [-1.25, 0, 0], head: [-0.5, 0, 0], left: [-0.26, 0.1, 1.24, -1.4, 0.4], right: [0.26, 0.1, 1.3, -1.4, -0.4], gun: [0.5, -0.1, 1.4, 0, 0.4, 1.5], hold: 0, handL: [-0.26, 0.05, -0.5], handR: [0.26, 0.05, -0.3], legs: 0, drop: 0, lie: 1 },
  /** Walking backwards, both hands on a wounded man's harness */
  drag: { ...STAND, chest: [-0.95, 0, 0], head: [-0.35, 0, 0], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.15, 0.46, -0.52], handR: [0.15, 0.46, -0.52], legs: 1, drop: 0.22, lie: 0 },
  /** On the edge of a roof, legs hanging */
  sit: { hip: [0, 0.13, 0.1], hipR: [0.05, 0, 0], chest: [-0.16, 0, 0], head: [0, 0, 0], left: [-0.13, -0.28, -0.42, -0.25, 0.1], right: [0.12, -0.3, -0.38, -0.3, -0.1], gun: [0.08, -0.26, -0.3, 0.75, 0.75, 0], ...ON, legs: 0, drop: 0, lie: 0 },
  treat: { hip: [0, 0.48, 0.16], hipR: [-0.25, 0, 0], chest: [-0.75, 0, 0], head: [-0.75, 0, 0], left: [-0.17, 0.12, 0.42, -1.05, 0.1], right: [0.17, 0.12, 0.44, -1.05, -0.1], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.13, 0.3, -0.42], handR: [0.13, 0.3, -0.4], legs: 0, drop: 0, lie: 0.35 },
  // New ones go at the end: replays keep a pose by its number
  /** Knife drawn back at the hip, left arm out in front to grab or to ward off */
  knife: { ...STAND, hip: [0, 0.88, 0.02], hipR: [0, -0.35, 0], chest: [-0.3, -0.55, 0], head: [-0.12, 0.05, 0], left: [-0.16, 0.13, -0.36, 0, 0.1], right: [0.16, 0.13, 0.3, -0.35, -0.5], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.1, 1.28, -0.56], handR: [0.3, 1.0, 0.02], legs: 0, drop: 0, lie: 0 },
  /** Thrown forward behind the blade */
  stab: { ...STAND, hip: [0, 0.86, -0.16], hipR: [0, 0.3, 0], chest: [-0.42, 0.55, 0], head: [-0.1, -0.1, 0], left: [-0.16, 0.13, -0.5, 0, 0.1], right: [0.16, 0.13, 0.36, -0.6, -0.3], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.2, 1.36, -0.62], handR: [0.04, 1.08, -0.74], legs: 0, drop: 0, lie: 0 },
  /** Running at somebody, knife in hand */
  dash: { ...STAND, chest: [-0.4, -0.25, 0], head: [-0.05, 0, 0], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.22, 1.2, -0.42], handR: [0.34, 1.05, -0.12], legs: 1, drop: 0.06, lie: 0 },
  /** Both arms up against somebody else's knife */
  ward: { ...STAND, hip: [0, 0.94, 0.08], hipR: [0, -0.35, 0], chest: [0.06, -0.4, 0], head: [-0.1, 0, 0], left: [-0.17, 0.13, -0.12, 0, 0.1], right: [0.16, 0.13, 0.36, -0.4, -0.4], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.08, 1.3, -0.36], handR: [0.2, 1.12, -0.3], legs: 0, drop: 0, lie: 0 },
  /** Arm back with a grenade, weapon hanging on its sling */
  windup: { ...STAND, hip: [0, 0.93, 0.1], hipR: [0, -0.7, 0], chest: [0.16, -0.95, -0.1], head: [-0.06, 0.1, 0], left: [-0.15, 0.13, -0.36, 0, 0.1], right: [0.14, 0.13, 0.32, -0.2, -0.6], gun: [0.04, -0.24, -0.24, -0.7, 1.1, 0.2], hold: 0, handL: [-0.22, 1.5, -0.46], handR: [0.44, 1.52, 0.36], legs: 0, drop: 0, lie: 0 },
  fling: { ...STAND, hip: [0, 0.9, -0.14], hipR: [0, 0.25, 0], chest: [-0.42, 0.4, 0], head: [-0.06, 0, 0], left: [-0.15, 0.13, -0.46, 0, 0.1], right: [0.14, 0.13, 0.4, -0.7, -0.3], gun: [0.04, -0.24, -0.24, -0.7, 1.1, 0.2], hold: 0, handL: [-0.34, 1.0, -0.1], handR: [0.1, 1.5, -0.68], legs: 0, drop: 0, lie: 0 },
  /** Given up: sitting on the ground, arms round his knees, looking at his boots */
  yield: { hip: [0, 0.1, 0.16], hipR: [0.75, 0, 0], chest: [-0.34, 0, 0], head: [-0.5, 0.08, 0], left: [-0.13, 0.1, -0.4, 0, 0.12], right: [0.14, 0.1, -0.44, 0, -0.16], gun: [0.02, -0.02, 0.34, 1.2, 1.2, 1.5], hold: 0, handL: [-0.05, 0.36, -0.3], handR: [0.06, 0.33, -0.3], legs: 0, drop: 0, lie: 0 },
} satisfies Record<string, Pose>;
export type PoseId = keyof typeof POSES;

const KEYS = ['hip', 'hipR', 'chest', 'head', 'left', 'right', 'gun', 'handL', 'handR'] as const, ONES = ['hold', 'legs', 'drop', 'lie'] as const;
const flat = (p: Pose) => new Float32Array([...KEYS.flatMap((k) => p[k]), ...ONES.map((k) => p[k])]);
const FLAT = Object.fromEntries(Object.entries(POSES).map(([k, p]) => [k, flat(p)])) as Record<PoseId, Float32Array>;
const HIP = 0, HIPR = 3, CHEST = 6, HEAD = 9, LEFT = 12, RIGHT = 17, GUN = 22, HANDL = 28, HANDR = 31, HOLD = 34, LEGS = 35, DROP = 36, LIE = 37;

/** A fighting knife, blade towards -z, shared by everybody who draws one */
let blade: THREE.Group | null = null; const knife = () => { if (!blade) { blade = new THREE.Group(); const steel = new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.38, metalness: 0.9 }), grip = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.85 }), b = new THREE.CylinderGeometry(0.003, 0.016, 0.17, 4); b.rotateX(-Math.PI / 2); b.scale(0.28, 1, 1); b.translate(0, 0, -0.135); const h = new THREE.CylinderGeometry(0.013, 0.014, 0.11, 8); h.rotateX(Math.PI / 2); const g = new THREE.BoxGeometry(0.016, 0.055, 0.008); g.translate(0, 0, -0.052); for (const [q, m] of [[b, steel], [h, grip], [g, grip]] as const) { const o = new THREE.Mesh(q, m); o.castShadow = true; blade.add(o); } } return blade.clone(); };
const UP = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] as const, LEG = ['UpLeg', 'Leg', 'Foot'] as const, ARM = ['Shoulder', 'Arm', 'ForeArm', 'Hand'] as const;
const NAMES = [...UP, ...(['Left', 'Right'] as const).flatMap((s) => [...LEG, ...ARM].map((n) => s + n))];
interface Rest { p: Map<string, THREE.Vector3>; q: Map<string, THREE.Quaternion>; clips: Map<string, THREE.AnimationClip>; curl: Map<string, THREE.Quaternion> }
const rests = new WeakMap<THREE.Object3D, Rest>();
/** Where every joint is in the model's own upright pose, and the clips cut down to the legs. Worked out once per loaded model. */
function restOf(gltf: GLTF): Rest {
  let r = rests.get(gltf.scene); if (r) return r; r = { p: new Map(), q: new Map(), clips: new Map(), curl: new Map() }; const parent = gltf.scene.parent; parent?.remove(gltf.scene); gltf.scene.updateMatrixWorld(true); const s = new THREE.Vector3();
  gltf.scene.traverse((o) => { if (!o.name.startsWith('mixamorig')) return; const n = o.name.replace(/^mixamorig:?/, ''), p = new THREE.Vector3(), q = new THREE.Quaternion(); o.matrixWorld.decompose(p, q, s); r.p.set(n, p); r.q.set(n, q);
    // Fingers close around whatever is held. The right hand has a grip in its fist, with the forefinger along the trigger; the left lies open under the barrel, fingers up one side and thumb up the other
    const f = /^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(n); if (f) { const a = q.clone().invert(), l = f[1] === 'Left' ? 1 : -1, thumb = f[2] === 'Thumb', by = (x: number, y: number, z: number, t: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).applyQuaternion(a), t);
      const k = +f[3] - 1, turn = l > 0 ? (!thumb ? by(0, 0, l, [0.8, 0.75, 0.45][k]) : k === 0 ? by(-1, 0, 0, 0.55) : by(0, l, 0, 0.15)) : !thumb ? by(0, 0, l, f[2] !== 'Index' ? 0.95 : k === 0 ? 0.4 : 0.6) : k === 0 ? by(-1, 0, 0, 1.15).multiply(by(0, l, 0, 0.15)) : by(0, l, 0, 0.5); r.curl.set(n, o.quaternion.clone().multiply(turn)); } });
  for (const c of gltf.animations) r.clips.set(c.name, new THREE.AnimationClip(c.name, c.duration, c.tracks.filter((t) => /Hips\.(position|quaternion)$|(UpLeg|Leg|Foot|ToeBase)\.quaternion$/.test(t.name))));
  parent?.add(gltf.scene); rests.set(gltf.scene, r); return r;
}

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ');
const C = Q().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), CI = C.clone().invert();
const euler = (out: THREE.Quaternion, x: number, y: number, z: number) => out.setFromEuler(E.set(x, y, z, 'YXZ'));
const m1 = new THREE.Matrix4(), bx = V(), by = V(), bz = V(), qa = Q(), qb = Q(), qc = Q();
/** Turn that takes direction d0 onto d1 while keeping the side pole0 pointed at pole1. */
function orient(out: THREE.Quaternion, d0: THREE.Vector3, pole0: THREE.Vector3, d1: THREE.Vector3, pole1: THREE.Vector3) {
  const basis = (q: THREE.Quaternion, d: THREE.Vector3, p: THREE.Vector3) => { by.copy(d); bx.crossVectors(d, p); if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0); bx.normalize(); bz.crossVectors(bx, by); return q.setFromRotationMatrix(m1.makeBasis(bx, by, bz)); };
  basis(qa, d1, pole1); basis(qb, d0, pole0).invert(); return out.copy(qa).multiply(qb);
}
const DOWN = new THREE.Vector3(0, -1, 0), FWD = new THREE.Vector3(0, 0, -1), BACK = new THREE.Vector3(0, 0, 1);
const SIDE = { Left: { sx: -1, dir: new THREE.Vector3(-1, 0, 0) }, Right: { sx: 1, dir: new THREE.Vector3(1, 0, 0) } };
const p = { hip: V(), chest: V(), neck: V(), sh: V(), a: V(), t: V(), mid: V(), u: V(), v: V(), pole: V(), gun: V(), tmp: V(), d: V(), palm: V() }, q = { hip: Q(), chest: Q(), head: Q(), gun: Q(), clip: Q(), foot: Q(), up: Q(), low: Q(), tmp: Q(), tmp2: Q(), want: Q() };
/** Which way fingers and palm point on the weapon: right hand, left hand. */
const RF = new THREE.Vector3(-0.25, -0.12, -1).normalize(), RP = new THREE.Vector3(-1, 0.1, 0.2).normalize(), LF = new THREE.Vector3(0.82, 0.1, -0.56).normalize(), LP = new THREE.Vector3(-0.1, 1, 0.05).normalize();

export class Figure {
  root: THREE.Object3D; private bones = new Map<string, THREE.Object3D>(); /** The clips play on stand-ins, since the real bones are overwritten every frame */ private ghost = new Map<string, THREE.Object3D>(); private rest: Rest; mixer: THREE.AnimationMixer; private acts = new Map<string, THREE.AnimationAction>(); private clip = 'Idle'; private cur = new Float32Array(38); private world = new Map<string, THREE.Quaternion>(); rifle: THREE.Object3D; launcher: THREE.Object3D; round: THREE.Object3D; private toes: THREE.Object3D[] = []; private toe0: THREE.Quaternion[] = [];
  pose: PoseId = 'ready'; /** Up or down angle to the target, and a kick after each shot */ pitch = 0; kick = 0; /** Launcher in his hands instead of on his back */ tube = false; /** Moves the free hands: a wave, first aid, crawling */ busy: '' | 'wave' | 'work' | 'crawl' = ''; private t = Math.random() * 9; /** Ground height under each foot against the middle, set by the owner when it matters */ feet = [0, 0]; private look = 0; private lookTo = 0;
  constructor(gltf: GLTF, private kit: Kitted) {
    this.rest = restOf(gltf); this.root = kit.root;
    this.root.traverse((o) => { const n = o.name.replace(/^mixamorig:?/, ''); if (NAMES.includes(n)) { this.bones.set(n, o); this.world.set(n, Q()); } const c = this.rest.curl.get(n); if (c) o.quaternion.copy(c); });
    this.rifle = kit.gun; this.launcher = kit.launcher; this.round = kit.round; this.launcher.rotation.order = this.rifle.rotation.order = 'YXZ';
    const ghosts = new THREE.Object3D(); for (const n of ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']) { const g = new THREE.Object3D(); g.name = 'mixamorig' + n; g.quaternion.copy(this.bones.get(n)?.quaternion ?? g.quaternion); ghosts.add(g); this.ghost.set(n, g); } for (const s of ['Left', 'Right']) { const o = this.root.getObjectByName(`mixamorig${s}ToeBase`)!; this.toes.push(o); this.toe0.push(o.quaternion.clone()); }
    this.mixer = new THREE.AnimationMixer(ghosts); for (const n of ['Idle', 'Walk', 'Run']) this.acts.set(n, this.mixer.clipAction(this.rest.clips.get(n)!)); this.acts.get('Idle')!.play(); this.mixer.update(this.t); this.cur.set(FLAT.ready);
  }
  private knife: THREE.Object3D | null = null;
  /** Legs play this clip at this pace; a negative one walks backwards. */
  legs(name: 'Idle' | 'Walk' | 'Run', pace = 1) { const a = this.acts.get(name)!; a.timeScale = pace; if (name === this.clip) return; const old = this.acts.get(this.clip)!; if (!a.isRunning() || a.getEffectiveWeight() < 0.05) a.reset(); a.timeScale = pace; a.enabled = true; a.fadeIn(0.22).play(); old.fadeOut(0.22); this.clip = name; }
  get lie() { return this.cur[LIE]; }
  /** Straight into the pose, for someone who was not seen getting there */
  snap() { this.cur.set(FLAT[this.pose]); }
  /** Fewer triangles further off */
  detail(distance: number) { this.kit.lod(distance); }

  private set(n: string, turn: THREE.Quaternion, parent: string | null) { // turn: from the rest pose, in figure space
    const w = this.world.get(n)!.copy(turn).multiply(this.rest.q.get(n)!), b = this.bones.get(n)!; b.quaternion.copy(parent ? qc.copy(this.world.get(parent)!).invert() : CI).multiply(w);
  }
  /** Two bones from `from` towards `to`, bending towards `pole`. Leaves the turns in q.up and q.low, and moves `to` within reach. */
  private reach(from: THREE.Vector3, to: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, d0: THREE.Vector3, pole0: THREE.Vector3) {
    p.u.copy(to).sub(from); let L = p.u.length(); const max = (l1 + l2) * 0.995; if (L > max) { to.copy(from).addScaledVector(p.u, max / L); L = max; } L = Math.max(L, Math.abs(l1 - l2) + 0.02); p.u.normalize(); p.v.copy(pole).addScaledVector(p.u, -pole.dot(p.u)); if (p.v.lengthSq() < 1e-6) p.v.set(p.u.y, -p.u.x, 0.01); p.v.normalize();
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); p.mid.copy(from).addScaledVector(p.u, x).addScaledVector(p.v, h);
    orient(q.up, d0, pole0, p.tmp.copy(p.mid).sub(from).normalize(), p.v); orient(q.low, d0, pole0, p.tmp.copy(to).sub(p.mid).normalize(), p.v);
  }
  /** `far`: too distant to notice, so only the pose changes and the legs hold still */
  update(dt: number, far = false) {
    const c = this.cur, T = FLAT[this.pose], fall = this.pose === 'limp' || this.pose === 'limpFront' || this.pose === 'back', k = 1 - Math.exp(-dt * (fall ? 7 : 8.5)); for (let i = 0; i < 38; i++) c[i] += (T[i] - c[i]) * k; this.t += dt; this.kick *= Math.exp(-dt * 22);
    if (far && c[LEGS] > 0.99) return; if (c[LEGS] > 0.01) this.mixer.update(dt);
    const R = this.rest, t = this.t, B = this.ghost, hips = B.get('Hips')!, L = c[LEGS], still = this.clip === 'Idle';
    // Where the clip has the hips and feet
    const RP0 = (n: string) => R.p.get(n)!, cl = q.clip.copy(C).multiply(hips.quaternion).multiply(q.tmp.copy(R.q.get('Hips')!).invert()); euler(q.hip, c[HIPR], c[HIPR + 1], c[HIPR + 2]); p.hip.set(c[HIP], c[HIP + 1], c[HIP + 2]); const foot: THREE.Vector3[] = FEET, turn = TURNS;
    for (let s = 0; s < 2; s++) { const S: Side = s ? 'Right' : 'Left', o = s ? RIGHT : LEFT; foot[s].set(c[o], c[o + 1], c[o + 2]); euler(turn[s], c[o + 3], c[o + 4], 0);
      if (L > 0.01) { // follow the clip down the leg
        p.a.copy(RP0(S + 'UpLeg')).sub(RP0('Hips')).applyQuaternion(cl).add(p.tmp.set(hips.position.x, hips.position.z, -hips.position.y).multiplyScalar(0.01)); q.up.copy(C).multiply(hips.quaternion).multiply(B.get(S + 'UpLeg')!.quaternion); q.tmp.copy(q.up).multiply(q.tmp2.copy(R.q.get(S + 'UpLeg')!).invert()); p.a.add(p.tmp.copy(RP0(S + 'Leg')).sub(RP0(S + 'UpLeg')).applyQuaternion(q.tmp));
        q.up.multiply(B.get(S + 'Leg')!.quaternion); q.tmp.copy(q.up).multiply(q.tmp2.copy(R.q.get(S + 'Leg')!).invert()); p.a.add(p.tmp.copy(RP0(S + 'Foot')).sub(RP0(S + 'Leg')).applyQuaternion(q.tmp)); q.up.multiply(B.get(S + 'Foot')!.quaternion).multiply(q.tmp2.copy(R.q.get(S + 'Foot')!).invert()); foot[s].lerp(p.a, L); turn[s].slerp(q.up, L); } }
    if (L > 0.01) { p.hip.lerp(p.tmp.set(hips.position.x, hips.position.z, -hips.position.y).multiplyScalar(0.01), L); q.hip.slerp(cl, L); }
    p.hip.y -= c[DROP]; if (c[DROP] > 0.12) p.hip.z += c[DROP] * 0.35; const g0 = clamp(this.feet[0], -0.4, 0.4), g1 = clamp(this.feet[1], -0.4, 0.4), up = 1 - c[LIE]; foot[0].y += g0 * up; foot[1].y += g1 * up; p.hip.y += Math.min(0, g0, g1) * up * 0.9;
    // Trunk
    const breathe = Math.sin(t * 1.7) * 0.012; if (still && (this.lookTo === 0 || Math.random() < dt * 0.35)) this.lookTo = (Math.random() - 0.5) * 1.5; const aiming = this.pose === 'aim' || this.pose === 'kneel' || this.pose === 'prone' || this.pose === 'launch', scan = this.pose === 'ready' && still ? this.lookTo : 0; this.look += (scan - this.look) * Math.min(1, dt * 2.5); const tilt = aiming ? this.pitch : 0;
    euler(q.chest, c[CHEST] + breathe + tilt * 0.55, c[CHEST + 1] + this.look * 0.25, c[CHEST + 2]); euler(q.head, c[HEAD] + tilt * 0.8, c[HEAD + 1] + this.look, c[HEAD + 2]);
    this.set('Hips', q.hip, null); this.bones.get('Hips')!.position.set(p.hip.x * 100, -p.hip.z * 100, p.hip.y * 100); p.chest.copy(p.hip); let last = 'Hips';
    for (let i = 1; i < 4; i++) { const n = UP[i]; q.tmp2.copy(q.hip).slerp(q.chest, (i - 1) / 3); p.chest.add(p.tmp.copy(RP0(n)).sub(RP0(last)).applyQuaternion(q.tmp2)); q.tmp2.copy(q.hip).slerp(q.chest, i / 3); this.set(n, q.tmp2, last); last = n; }
    this.set('Neck', q.tmp2.copy(q.chest).slerp(q.head, 0.45), 'Spine2'); this.set('Head', q.head, 'Neck');
    // Weapon
    const o = GUN, w = this.tube ? this.launcher : this.rifle, G = holdOf(w); euler(q.gun, c[o + 3] + (this.tube || aiming ? this.pitch : 0) + this.kick * 0.035, c[o + 4], c[o + 5]); p.gun.set(p.chest.x + c[o], Math.max(p.chest.y + c[o + 1], 0.03), p.chest.z + c[o + 2] + this.kick * 0.03); if (aiming && this.pitch) { p.gun.y += Math.sin(this.pitch) * 0.3; p.gun.z += (1 - Math.cos(this.pitch)) * 0.25; }
    w.position.copy(p.gun); w.quaternion.copy(q.gun); const b = this.tube ? this.rifle : this.launcher; if (b.visible) { b.position.set(this.tube ? 0.27 : 0.19, this.tube ? -0.12 : 0.02, this.tube ? 0.16 : 0.31).applyQuaternion(q.chest).add(p.chest); b.quaternion.copy(q.chest).multiply(this.tube ? SLUNG : SLUNG2); }
    // Arms
    const hold = c[HOLD]; for (const S of ['Left', 'Right'] as const) {
      const l = S === 'Left', { sx, dir } = SIDE[S], h = l ? HANDL : HANDR; q.tmp2.copy(q.chest); this.set(S + 'Shoulder', q.tmp2, 'Spine2'); p.sh.copy(RP0(S + 'Arm')).sub(RP0('Spine2')).applyQuaternion(q.chest).add(p.chest); p.t.set(c[h], c[h + 1], c[h + 2]);
      if (this.busy === 'wave' && l) p.t.set(-0.34 + Math.sin(t * 5) * 0.16, 0.6, 0.62 - Math.cos(t * 5) * 0.06); else if (this.busy === 'work') { p.t.x += Math.sin(t * (l ? 6.1 : 7.3)) * 0.05; p.t.y += Math.sin(t * (l ? 8.3 : 5.7)) * 0.045; } else if (this.busy === 'crawl') { const f = Math.sin(t * 2.6 + (l ? 0 : Math.PI)); p.t.z -= f * 0.16; p.t.y += Math.max(0, Math.cos(t * 2.6 + (l ? 0 : Math.PI))) * 0.09; }
      p.d.copy(p.t).sub(p.sh).normalize(); p.palm.set(0, -1, 0); if (hold > 0.02) { p.a.copy(l ? G.support : G.grip).applyQuaternion(q.gun).add(p.gun); p.t.lerp(p.a, hold); }
      p.pole.set(sx * (l ? 0.35 : 0.75), -1, 0.25); if (c[LIE] > 0.6) p.pole.set(sx * 0.9, -0.7, 0); this.reach(p.sh, p.t, 0.231, 0.241, p.pole, dir, BACK); this.set(S + 'Arm', q.up, S + 'Shoulder'); this.set(S + 'ForeArm', q.low, S + 'Arm');
      if (hold > 0.02) { orient(q.want, dir, DOWN, p.tmp.copy(l ? LF : RF).applyQuaternion(q.gun), p.palm.copy(l ? LP : RP).applyQuaternion(q.gun)); q.low.slerp(q.want, hold); } this.set(S + 'Hand', q.low, S + 'ForeArm');
    }
    // The knife in his right fist: q.low and p.t are still those of the right arm
    const cut = this.pose === 'dash' || this.pose === 'knife' || this.pose === 'stab'; if (cut && !this.knife) { this.knife = knife(); this.rifle.parent!.add(this.knife); } if (this.knife) { this.knife.visible = cut && hold < 0.4; if (this.knife.visible) { p.a.set(1, 0, 0).applyQuaternion(q.low); this.knife.position.copy(p.t).addScaledVector(p.a, 0.085); p.a.lerp(FWD, 0.55).normalize(); this.knife.quaternion.setFromUnitVectors(FWD, p.a); } }
    // Legs
    p.pole.copy(FWD).applyQuaternion(q.hip); for (let s = 0; s < 2; s++) { const S: Side = s ? 'Right' : 'Left'; p.a.copy(RP0(S + 'UpLeg')).sub(RP0('Hips')).applyQuaternion(q.hip).add(p.hip); p.d.copy(p.pole); p.d.x += SIDE[S].sx * 0.28 * (1 - L * 0.6); if (this.busy === 'crawl') foot[s].z -= Math.max(0, Math.sin(t * 2.6 + (s ? 0 : Math.PI))) * 0.14; this.reach(p.a, foot[s], 0.434, 0.445, p.d, DOWN, FWD); this.set(S + 'UpLeg', q.up, 'Hips'); this.set(S + 'Leg', q.low, S + 'UpLeg'); this.set(S + 'Foot', turn[s], S + 'Leg'); this.toes[s].quaternion.copy(this.toe0[s]); if (L > 0.01) this.toes[s].quaternion.slerp(B.get(S + 'ToeBase')!.quaternion, L); }
  }
  /** Where shots leave the weapon, and which way it points, in the world. */
  muzzle(out: THREE.Vector3) { const g = this.tube ? this.launcher : this.rifle; return out.copy(holdOf(g).muzzle).applyQuaternion(g.quaternion).add(g.position).applyQuaternion(this.root.quaternion).add(this.root.position); }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot() as THREE.Object3D); this.kit.dispose(); }
}
const FEET = [V(), V()], TURNS = [Q(), Q()], SLUNG = euler(Q(), 1.45, 0, -0.12), SLUNG2 = euler(Q(), 1.2, 0, -0.55);
