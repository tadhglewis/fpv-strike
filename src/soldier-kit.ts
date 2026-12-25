import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { SquadDef } from './missions';
import { dressSoldier, TAPE } from './soldier-plain';

// Who a soldier is, what he wears and what he carries. tools/build-soldier.py makes the parts; here they are put together into a set of
// outfits, one merged mesh each, shared by everyone who wears it. All stand on the same skeleton, so figure.ts can pose any of them.

export type SoldierType = 'leader' | 'rifle' | 'gunner' | 'at' | 'medic' | 'marksman' | 'crew';
/** How much he carries: chest rig and cap, plate carrier and helmet, or everything he owns */
export type Load = 'light' | 'medium' | 'heavy';
export interface Look { type: SoldierType; load: Load }
/** Points on a weapon in its own space, nose along -z: where the wrists go and where shots leave. */
export interface Hold { grip: THREE.Vector3; support: THREE.Vector3; muzzle: THREE.Vector3 }
export interface Kitted extends Look {
  root: THREE.Object3D; /** In his hands */ gun: THREE.Object3D; /** Slung, unless he is about to fire it */ launcher: THREE.Object3D; round: THREE.Object3D;
  /** Share of normal running speed he manages under this load */ pace: number; /** Fewer triangles further away; call it when the distance changes */ lod(distance: number): void; dispose(): void;
}

// ---------------------------------------------------------------- who is who

/** Jobs in the order men join a squad. Small squads still get a leader, a launcher and a machine gun. */
export const MIX: SoldierType[] = ['leader', 'at', 'gunner', 'rifle', 'medic', 'rifle', 'at', 'marksman', 'rifle', 'gunner'];
export const PACE: Record<Load, number> = { light: 1.05, medium: 1, heavy: 0.9 };
/** What the i-th man of a squad does, and how much he carries. `r` is 0..1. */
export function lookOf(squad: Pick<SquadDef, 'mix' | 'load' | 'attack'>, i: number, r: number): Look {
  const mix = squad.mix ?? MIX, type = mix[i % mix.length]; if (type === 'crew') return { type, load: 'light' }; if (squad.load) return { type, load: squad.load };
  // Those sent forward carry more than those who sit in a trench
  const [light, medium] = squad.attack ? [0.12, 0.52] : [0.32, 0.8]; return { type, load: r < light ? 'light' : r < medium ? 'medium' : 'heavy' };
}
const joined = new WeakMap<object, number>();
/** The same for the next man made from this squad, counted here since they are made one by one. */
export function nextLook(squad: SquadDef, r: () => number): Look { const i = joined.get(squad) ?? 0; joined.set(squad, (i + 1) % Math.max(1, squad.n)); return lookOf(squad, i, r()); }

/** Colour of a material slot, or the number of the camouflage print it is cut from. Prints 1 and 2 belong to our side, 3 and 4 to theirs. */
export type Dye = number | [number, number, number];
export interface Outfit { parts: string[]; dye: Record<string, Dye>; gun: string }
const TWO = 2; /** Outfits of the same job and load, so two riflemen seldom match */
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
/** What a man of this job and load has on. Same words in, same outfit out. */
export function outfit(look: Look, ours: boolean, v = 0): Outfit {
  const { type, load } = look, r = hash(`${type} ${load} ${ours ? 'a' : 'b'} ${v}`), some = (p: number) => r() < p, of = <T>(...a: T[]) => a[Math.floor(r() * a.length)], P: string[] = ['trousers', 'boots', 'head', 'band_leg'], put = (...a: string[]) => { P.push(...a); };
  const light = load === 'light', heavy = load === 'heavy', crew = type === 'crew', hood = type === 'marksman' && !heavy;
  // Clothes. Lighter men roll their sleeves up more often
  if (!crew && !hood && some(light ? 0.7 : 0.2)) put('shirt', 'forearms', 'band_arm_s'); else put('jacket', 'band_arm'); put(some(light ? 0.4 : 0.8) ? 'gloves' : 'hands');
  // Head
  let hat = ''; if (crew) hat = 'helmet_tank'; else if (hood) hat = 'ghillie'; else if (light) hat = ours ? of('cap', 'beanie', 'cap', 'hair') : of('beanie', 'cap', 'helmet_steel', 'helmet_steel'); else hat = ours ? 'helmet_a' : heavy || some(0.75) ? 'helmet_b' : 'helmet_steel'; put(hat);
  if (hat === 'helmet_a') { put('strap', 'band_helmet_a'); if (type !== 'rifle' || some(0.6)) put('headset'); } if (hat === 'helmet_b' || hat === 'helmet_steel') put('strap'); if (hat === 'helmet_b') put('band_helmet_b'); if (hat === 'cap' && type === 'leader') put('headset');
  const face = hood ? 'mask' : hat === 'beanie' ? of('beard', 'wrap') : of('mask', 'mask', 'wrap', 'beard', 'beard', 'bare'); if (face !== 'bare') put(face); if (face !== 'mask') { put('eyes', 'brows'); if (face !== 'wrap' && !heavy && some(0.45)) put('scarf'); } else put('eyes'); const eye = hood ? '' : heavy ? of('goggles', 'glasses') : of('glasses', '', '', hat.startsWith('helmet_') ? 'goggles' : 'glasses'); if (eye) put(eye); if ((hat === 'cap') && !P.includes('mask')) put('hair');
  // Body
  if (crew) put('belt'); else if (light) { put('rig'); if (some(0.6)) put('belt'); if (some(0.5) || type === 'leader') put('radio_l'); }
  else { put(ours ? 'carrier_a' : 'carrier_b', 'belt'); if (type !== 'gunner') put(ours ? 'mags_a' : 'mags_b'); if (some(0.6) || heavy || type === 'leader') put('radio'); if (some(0.6) || heavy) put('tourniquet'); if (heavy) put('armour', 'mags_side', 'kneepads'); else if (some(0.35)) put('kneepads'); }
  if (type === 'gunner') put('mags_drum'); if (type === 'medic') put('medic'); if (type === 'leader') put('binoculars');
  // Back
  if (type === 'at') put('pack_rockets'); else if (type === 'medic') put('pack_medic'); else if (type === 'leader' && !light) put('pack_radio'); else if (heavy) put(type === 'marksman' ? 'pack' : 'rucksack'); else if (load === 'medium' && !hood && some(0.45)) put('pack');
  // Uniforms are issued, the rest is whatever he could get
  const main = ours ? 1 : 3, other = main + 1, plain: Dye[] = ours ? [[0.13, 0.135, 0.07], [0.19, 0.155, 0.085]] : [[0.10, 0.115, 0.052], [0.085, 0.09, 0.05]], cloth: Dye = crew ? (ours ? [0.125, 0.135, 0.075] : [0.055, 0.06, 0.05]) : some(0.7) ? main : other, green: Dye = ours ? of([0.115, 0.125, 0.06], [0.17, 0.14, 0.075]) : of([0.085, 0.105, 0.045], [0.12, 0.12, 0.06]);
  const dye: Record<string, Dye> = {
    cloth, cover: hood ? of(main, other) : hat === 'cap' ? of(cloth, plain[0]) : some(0.75) ? main : other, carrier: some(ours ? 0.4 : 0.55) ? main : green, web: ours ? of([0.17, 0.14, 0.08], [0.115, 0.12, 0.062]) : of([0.095, 0.11, 0.05], [0.13, 0.115, 0.065]), pack: some(0.3) ? main : of([0.105, 0.11, 0.058], [0.15, 0.125, 0.075]),
    boot: ours ? of([0.19, 0.13, 0.075], [0.10, 0.075, 0.05]) : of([0.028, 0.026, 0.024], [0.075, 0.052, 0.034]), rubber: [0.028, 0.027, 0.026], glove: of([0.04, 0.04, 0.036], [0.13, 0.11, 0.07], [0.075, 0.085, 0.045]), skin: of([0.42, 0.245, 0.165], [0.36, 0.205, 0.135], [0.46, 0.28, 0.20]), hair: of([0.035, 0.022, 0.014], [0.075, 0.045, 0.025], [0.11, 0.075, 0.045]),
    black: [0.022, 0.023, 0.024], metal: [0.045, 0.046, 0.05], paint: ours ? [0.085, 0.09, 0.055] : [0.055, 0.07, 0.035], band: ours ? [0.02, 0.13, 0.55] : [0.5, 0.025, 0.02], lens: [0.012, 0.014, 0.017], wood: [0.17, 0.062, 0.022], white: [0.62, 0.62, 0.58], green: [0.045, 0.12, 0.05], mat: of([0.075, 0.10, 0.065], [0.055, 0.06, 0.06]), scarf: ours ? of([0.24, 0.2, 0.125], [0.10, 0.115, 0.06]) : of([0.085, 0.095, 0.05], [0.05, 0.05, 0.048]), mask: ours ? of([0.10, 0.105, 0.06], [0.035, 0.036, 0.034]) : of([0.032, 0.033, 0.032], [0.07, 0.08, 0.04]), eye: [0.55, 0.52, 0.48], tan: [0.24, 0.17, 0.09], lips: [0.3, 0.14, 0.1],
  };
  const gun = type === 'gunner' ? 'gun_mg' : type === 'marksman' ? 'gun_marksman' : crew ? 'gun_short' : type === 'at' && some(0.5) ? 'gun_short' : ours ? (light && some(0.35) ? 'gun_rifle_b' : 'gun_rifle_a') : 'gun_rifle_b'; return { parts: P, dye, gun };
}

// ---------------------------------------------------------------- weapons
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const hold = (muzzle: number, support = -0.15): Hold => ({ grip: v3(0.035, -0.055, 0.155), support: v3(-0.045, -0.055, support), muzzle: v3(0, 0, muzzle) });
const PLAIN: Record<'rifle' | 'launcher', Hold> = { rifle: { grip: v3(0.035, -0.055, 0.165), support: v3(-0.045, -0.055, -0.1), muzzle: v3(0, 0, -0.66) }, launcher: { grip: v3(0.035, -0.055, -0.03), support: v3(-0.04, -0.06, -0.2), muzzle: v3(0, 0, -0.95) } };
const HOLD: Record<string, Hold> = { gun_rifle_a: hold(-0.68), gun_rifle_b: hold(-0.65), gun_mg: hold(-0.75, -0.17), gun_marksman: hold(-0.83, -0.18), gun_short: hold(-0.41, -0.09), gun_launcher: PLAIN.launcher };
/** Hand-held guns sit this much further forward than they were modelled, so the butt meets the shoulder */
const AHEAD = 0.07;
export const holdOf = (weapon: THREE.Object3D): Hold => (weapon.userData.hold as Hold | undefined) ?? (weapon.name === 'launcher' ? PLAIN.launcher : PLAIN.rifle);

// ---------------------------------------------------------------- cloth, skin and steel in one material
/** Roughness, how much mud it takes, and how far it hides what is under it, by slot */
const FEEL: Record<string, [number, number]> = { cloth: [0.95, 1], carrier: [0.92, 0.7], web: [0.9, 0.7], pack: [0.9, 0.6], boot: [0.72, 1.3], rubber: [0.85, 1.4], glove: [0.85, 0.8], skin: [0.56, 0.25], hair: [0.8, 0], black: [0.5, 0.3], metal: [0.36, 0.1], cover: [0.95, 0.3], band: [0.62, 0.2], lens: [0.08, 0], wood: [0.5, 0.1], white: [0.8, 0.4], green: [0.9, 0.5], paint: [0.62, 0.3], mat: [0.95, 0.5], scarf: [0.97, 0.3], mask: [0.97, 0.2], eye: [0.15, 0], tan: [0.6, 0.2], lips: [0.5, 0] };
const FRAG = {
  head: `uniform sampler2DArray uPrint; varying vec3 vTint, vRest, vRestN; varying vec4 vMat; float sAo = 1., sRough = .9; vec2 sCloth = vec2(0.); float sFine = 0.;
    float weave(vec2 p) { vec2 q = p*5200.; float t = sin(q.x)*sin(q.y); vec2 r = abs(fract(p*160.)-.5); return t*.5 + smoothstep(.44, .49, max(r.x, r.y))*1.1; }`,
  color: `vec3 sheet = texture2D(map, vMapUv).rgb; { vec3 a = abs(vRestN), dx = dFdx(vRest), dy = dFdy(vRest), base = vTint*vTint; vec2 u, ux, uy;
    if (a.x > a.y && a.x > a.z) { u = vRest.zy; ux = dx.zy; uy = dy.zy; } else if (a.y > a.z) { u = vRest.xz; ux = dx.xz; uy = dy.xz; } else { u = vRest.xy; ux = dx.xy; uy = dy.xy; }
    float print = floor(vMat.w*255. + .5); if (print > .5) base = textureGrad(uPrint, vec3(u, print - 1.), ux, uy).rgb;
    sCloth = u; sFine = vMat.x > .84 ? 1. - smoothstep(.0002, .0009, length(ux) + length(uy)) : 0.; if (sFine > 0.) base *= 1. + (weave(u) - .15)*.13*sFine;
    float shade = sheet.r/.78, mud = clamp(sheet.g*vMat.y*1.5, 0., .92); base *= mix(1., shade*shade, .85); base = mix(base, vec3(.125, .088, .052)*(.6 + .5*shade), mud);
    sAo = sheet.b*vMat.z; sRough = mix(vMat.x, .97, mud); diffuseColor.rgb = base*mix(.55, 1., sAo); }`,
  normal: `if (sFine > 0.) { float h = weave(sCloth)*.00016*sFine; vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1)*faceDirection; vec3 g = sign(det)*(dFdx(h)*r1 + dFdy(h)*r2); normal = normalize(abs(det)*normal - g); }`,
};
function material(sheet: THREE.Texture, normal: THREE.Texture, print: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map: sheet, normalMap: normal, normalScale: new THREE.Vector2(1.15, 1.15), side: THREE.FrontSide }); m.onBeforeCompile = (s) => {
    s.uniforms.uPrint = { value: print }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 tint; attribute vec4 mat; varying vec3 vTint, vRest, vRestN; varying vec4 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint; vMat = mat; vRest = position; vRestN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; ${FRAG.head}`).replace('#include <map_fragment>', FRAG.color).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG.normal}`).replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= sAo; reflectedLight.indirectSpecular *= sAo;'); };
  m.customProgramCacheKey = () => 'soldier-kit'; return m;
}
/** Cuts the sheet of four prints into layers, so each repeats without bleeding into the next. */
function layers(im: CanvasImageSource & { width: number; height: number }): THREE.DataArrayTexture {
  const n = im.width / 2, c = document.createElement('canvas'); c.width = c.height = im.width; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0); const all = new Uint8Array(n * n * 4 * 4); for (let i = 0; i < 4; i++) all.set(g.getImageData((i % 2) * n, (i < 2 ? 1 : 0) * n, n, n).data, i * n * n * 4);
  const t = new THREE.DataArrayTexture(all, n, n, 4); t.colorSpace = THREE.SRGBColorSpace; t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// ---------------------------------------------------------------- putting them together
interface Kit { parts: Map<string, THREE.BufferGeometry>; slots: string[]; bones: string[]; inverses: THREE.Matrix4[]; body: THREE.Material; steel: THREE.Material; made: Map<string, (THREE.BufferGeometry | null)[]> }
let base: GLTF | null = null, kit: Kit | null = null;

/** Dyes one part, and darkens it where something is worn right over it. */
function dyed(k: Kit, name: string, dye: Record<string, Dye>, over: THREE.Box3[], ahead = 0): THREE.BufferGeometry | null {
  const src = k.parts.get(name); if (!src) return null; const g = new THREE.BufferGeometry(), n = src.attributes.position.count, slot = src.attributes._slot, P = src.attributes.position, tint = new Uint8Array(n * 4), mat = new Uint8Array(n * 4), p = new THREE.Vector3(), b8 = (x: number) => Math.round(THREE.MathUtils.clamp(x, 0, 1) * 255);
  for (let i = 0; i < n; i++) { const s = k.slots[slot.getX(i)], d = dye[s] ?? [0.1, 0.1, 0.1], f = FEEL[s] ?? [0.9, 0.5]; if (typeof d !== 'number') for (let j = 0; j < 3; j++) tint[i * 4 + j] = b8(Math.sqrt(d[j])); p.fromBufferAttribute(P, i); let dark = 1; for (const o of over) dark *= 1 - 0.42 * Math.exp(-o.distanceToPoint(p) / 0.028); mat.set([b8(f[0]), b8(f[1] / 1.5), b8(Math.max(0.4, dark)), typeof d === 'number' ? d : 0], i * 4); }
  g.setIndex(src.index); for (const a of ['position', 'normal', 'uv', ...(ahead < 0 ? [] : ['skinIndex', 'skinWeight'])]) g.setAttribute(a, src.attributes[a]); g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true)); g.setAttribute('mat', new THREE.BufferAttribute(mat, 4, true)); return g;
}
const COVERS = /^(carrier|pack|rucksack|rig|armour|belt|mags|helmet|cap|beanie|scarf|wrap|kneepads|medic|ghillie)/, LAYER = (n: string) => /^(jacket|shirt|trousers|head|mask|eyes|brows|beard|hair|forearms|hands)/.test(n) ? 0 : /^(carrier|rig|belt|strap)/.test(n) ? 1 : 2;
function wear(k: Kit, key: string, o: Outfit, l: number): THREE.BufferGeometry {
  let m = k.made.get(key); if (!m) k.made.set(key, (m = [null, null, null])); if (m[l]) return m[l]!;
  const box = new Map(o.parts.filter((p) => COVERS.test(p)).map((p) => { const g = k.parts.get(`${p}_0`); g?.computeBoundingBox(); return [p, g?.boundingBox?.clone().expandByScalar(-0.012)] as const; })), gs: THREE.BufferGeometry[] = [];
  for (const p of o.parts) { const over = LAYER(p) === 2 ? [] : [...box].filter(([q, b]) => b && q !== p && LAYER(q) > LAYER(p)).map(([, b]) => b!), g = dyed(k, `${p}_${l}`, o.dye, over); if (g) gs.push(g); }
  return (m[l] = mergeGeometries(gs)!);
}
function weapon(k: Kit, name: string, o: Outfit, ours: boolean, l: number): THREE.BufferGeometry {
  const key = `${name} ${ours}`; let m = k.made.get(key); if (!m) k.made.set(key, (m = [null, null, null])); if (m[l]) return m[l]!;
  const g = dyed(k, `${name}_${l}`, o.dye, [], -1)!; if (/^gun_(?!launcher)/.test(name)) { g.setAttribute('position', g.attributes.position.clone()); g.translate(0, 0, -AHEAD); } return (m[l] = g);
}
/** Where each bone stands when the parts are bound to it: as in the T pose, but with the arms hanging half bent, the way they were modelled. */
function bindPose(scene: THREE.Object3D, names: string[], arm: { down: number; fore: number; bend: number }): THREE.Matrix4[] {
  scene.updateMatrixWorld(true); const at = (n: string) => scene.getObjectByName('mixamorig' + n)!.matrixWorld.clone(), pos = (n: string) => new THREE.Vector3().setFromMatrixPosition(at(n)), T = (p: THREE.Vector3) => new THREE.Matrix4().makeTranslation(p), swing = new Map<string, [THREE.Matrix4, THREE.Matrix4]>();
  for (const s of ['Left', 'Right']) { const k = s === 'Right' ? 1 : -1, up = new THREE.Matrix4().makeRotationY(k * arm.fore).multiply(new THREE.Matrix4().makeRotationZ(-k * arm.down)), d = v3(k, 0, 0).applyMatrix4(up), fwd = v3(0, 0, -1), ax = fwd.clone().cross(d).negate().normalize(), bend = new THREE.Matrix4().makeRotationAxis(ax, ax.clone().cross(d).dot(fwd) < 0 ? -arm.bend : arm.bend), sh = pos(s + 'Arm'), el = pos(s + 'ForeArm'), U = T(sh).multiply(up).multiply(T(sh.clone().negate())), e2 = el.clone().applyMatrix4(U); swing.set(s, [U, T(e2).multiply(bend).multiply(T(e2.clone().negate())).multiply(U)]); }
  return names.map((n) => { const m = at(n), s = /^(Left|Right)(Arm|ForeArm|Hand)/.exec(n); return (s ? swing.get(s[1])![s[2] === 'Arm' ? 0 : 1].clone().multiply(m) : m).invert(); });
}

/** Loads the figures. The result holds the skeleton and the walking clips. */
export async function loadSoldiers(): Promise<GLTF> {
  const gltf = new GLTFLoader(), tex = new THREE.TextureLoader(); base = await gltf.loadAsync('/assets/models/Soldier.glb'); kit = null;
  try {
    const [g, sheet, normal, prints] = await Promise.all([gltf.loadAsync('/soldier/soldiers.glb'), tex.loadAsync('/soldier/shade.webp'), tex.loadAsync('/soldier/normal.webp'), tex.loadAsync('/soldier/camo.webp')]), x = g.scene.userData as { bones: string[]; slots: string[]; arm: { down: number; fore: number; bend: number } };
    for (const t of [sheet, normal]) { t.flipY = false; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; } const parts = new Map<string, THREE.BufferGeometry>(); g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) parts.set(m.name, m.geometry); });
    // Only the bones are kept from the sample figure
    const old: THREE.SkinnedMesh[] = []; base.scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) { m.skeleton.pose(); old.push(m); } }); const inverses = bindPose(base.scene, x.bones, x.arm); for (const m of old) { m.removeFromParent(); m.geometry.dispose(); } const print = layers(prints.image as HTMLImageElement); kit = { parts, slots: x.slots, bones: x.bones, inverses, body: material(sheet, normal, print), steel: material(sheet, normal, print), made: new Map() };
  } catch (e) { console.warn('Soldier models are missing, using the plain ones', e); dressSoldier(base); }
  return base;
}

/** Distances where detail drops, in metres at a normal lens */
export const LOD = [14, 55]; export const lodAt = (d: number, was = 0) => { const k = (i: number) => LOD[i] * (was > i ? 0.9 : 1); return d < k(0) ? 0 : d < k(1) ? 1 : 2; };
export function makeSoldier(look: Look, ours: boolean, r: () => number): Kitted {
  const root = cloneSkinned(base!.scene); root.visible = true; root.position.set(0, 0, 0); const pace = PACE[look.load]; if (!kit) return plain(root, look, ours);
  const k = kit, v = look.type === 'rifle' ? Math.floor(r() * 3) : Math.floor(r() * TWO), key = `${look.type} ${look.load} ${ours} ${v}`, o = outfit(look, ours, v), find = new Map<string, THREE.Object3D>(); root.traverse((b) => { find.set(b.name, b); }); root.scale.setScalar(0.965 + r() * 0.07);
  const sk = new THREE.Skeleton(k.bones.map((n) => find.get('mixamorig' + n) as THREE.Bone), k.inverses), body = new THREE.SkinnedMesh(wear(k, key, o, 1), k.body); body.bind(sk, new THREE.Matrix4()); body.name = 'body';
  const piece = (n: string, name: string) => { const m = new THREE.Mesh(weapon(k, n, o, ours, 1), k.steel); m.name = name; m.userData.hold = HOLD[n]; return m; }, gun = piece(o.gun, 'rifle'), launcher = piece('gun_launcher', 'launcher'), round = piece('rocket', 'round'); launcher.visible = false; launcher.add(round); root.add(body, gun, launcher); for (const m of [body, gun, launcher, round]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; }
  let now = 1; return { ...look, root, gun, launcher, round, pace, dispose: () => sk.dispose(), lod: (d) => { const l = lodAt(d, now); if (l === now) return; now = l; body.geometry = wear(k, key, o, l); gun.geometry = weapon(k, o.gun, o, ours, l); launcher.geometry = weapon(k, 'gun_launcher', o, ours, l); round.geometry = weapon(k, 'rocket', o, ours, l); gun.castShadow = l < 2; } };
}
function plain(root: THREE.Object3D, look: Look, ours: boolean): Kitted {
  const tape: THREE.Object3D[] = []; root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = o.name !== 'tape'; m.frustumCulled = false; } if (o.name === 'tape') { m.material = ours ? TAPE.ours : TAPE.theirs; tape.push(o); } });
  return { ...look, root, gun: root.getObjectByName('rifle')!, launcher: root.getObjectByName('launcher')!, round: root.getObjectByName('round')!, pace: PACE[look.load], lod: (d) => { for (const t of tape) t.visible = d < 130; }, dispose: () => root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose()) };
}
