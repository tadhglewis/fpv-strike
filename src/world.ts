import * as THREE from 'three';
import { decimate } from './decimate';
import { loadLorry, loadVehicles } from './vehicles';
import { loadSoldiers } from './soldier-kit';
import { once, sharedExponent, smallSky, squeeze, squeezeOne } from './squeeze';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MAPS, SKIES, type SkyId } from './maps';
import { HEIGHT_GLSL, HALF, Terrain, TerrainMesh } from './terrain';
import { Forest, makeGroundCover, onSite } from './trees';
import { windU } from './eye';
import { buildStatics } from './buildings';
import { breach, Destruction } from './destruction';
import { makeSky, makeSun } from './atmosphere';
import { loadSurvey } from './survey';
import { City } from './city';
import { deckHeight } from './city-ground';
import { ColliderGrid, Kit, makeMaterials, sphereBox, type Box } from './kit';
import { clamp, rng } from './noise';
import type { Contact, Vec3 } from './physics';


/** Keeps an instanced prop's visible copies at the front of its buffer, so copies out of view or too small to see cost nothing. */
class PropSet {
  private at: THREE.Vector3[] = []; private mats: THREE.Matrix4[] = []; private R: number; private ball = new THREE.Sphere(); private seen = 0; private lit = 0;
  constructor(private im: THREE.InstancedMesh, size: number) {
    im.geometry.computeBoundingSphere(); const M = new THREE.Matrix4(), b = im.geometry.boundingSphere!; let k = 0;
    for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, M); this.mats.push(M.clone()); this.at.push(b.center.clone().applyMatrix4(M)); k = Math.max(k, M.getMaxScaleOnAxis()); }
    this.R = b.radius * k; this.size = size; im.frustumCulled = false; im.onBeforeRender = () => { im.count = this.seen; }; im.onBeforeShadow = () => { im.count = this.lit; };
  }
  private size: number; get mesh() { return this.im; }
  update(cam: THREE.Vector3, view: THREE.Frustum) {
    const far = Math.max(90, this.R * this.size), reach = this.R < 1.3 ? 55 : SHADOW_R * 1.5 /* small things cast no visible shadow further off */, near: number[] = [], out: number[] = [], shade: number[] = [];
    this.at.forEach((p, i) => { const d = p.distanceTo(cam); if (d > far) return; this.ball.set(p, this.R); if (view.intersectsSphere(this.ball)) (d < reach ? near : out).push(i); else if (d < reach) shade.push(i); });
    let k = 0; for (const i of [...near, ...out, ...shade]) this.im.setMatrixAt(k++, this.mats[i]); this.seen = near.length + out.length; this.lit = shade.length ? k : near.length; this.im.count = k; this.im.instanceMatrix.needsUpdate = true;
  }
}

export interface Quality { albedo: number; shadow: number; grass: number; /** 4k sky */ sky4k: boolean; /** Multisampling is on, so leaf edges can be antialiased */ aa: boolean }
const SHADOW_R = 92;

export class World {
  scene = new THREE.Scene(); terrain: Terrain; mesh: TerrainMesh; forest: Forest; grid = new ColliderGrid(); mats = makeMaterials();
  sun = new THREE.DirectionalLight(); sunDir = new THREE.Vector3(0, 1, 0); amb = new THREE.Color(); exposure = 1; tint = new THREE.Vector3(1, 1, 1); sat = 1; /** What a thermal camera adds back when the world is dark */ gain = 1; wind: Vec3 = [2.2, 0, 0.9]; gust = 1.1; soldier!: GLTF;
  /** Moving colliders (vehicles), refreshed by the game */
  dynamic: Box[] = []; private view = new THREE.Frustum(); private sets: PropSet[] = []; private cover: Awaited<ReturnType<typeof makeGroundCover>> | null = null; private disc: THREE.Mesh | null = null; private envRT: THREE.WebGLRenderTarget | null = null; private nearBoxes: Box[] = []; private trunks: { x: number; z: number; y: number; h: number; r: number; crown: number }[] = [];
  /** Fetches what a map needs before it can be built */
  static async open(map: string, sky: SkyId, q: Quality) { if (MAPS[map].survey) await loadSurvey(map); return new World(map, sky, q); }
  constructor(public mapId: string, public skyId: SkyId, public quality: Quality) { this.terrain = new Terrain(MAPS[mapId]); this.mesh = new TerrainMesh(this.terrain); this.forest = new Forest(this.terrain, quality.aa); }

  async load(renderer: THREE.WebGLRenderer, progress: (f: number, s: string) => void, light = false) {
    const ground = this.mesh.init(this.quality.albedo, 105); ground.catch(() => undefined); // the biggest download by far, so it runs beside the rest
    progress(0.1, 'Sky'); await this.sky(renderer);
    progress(0.25, 'Trees'); await this.forest.init(renderer);
    progress(0.45, 'Buildings'); const st = buildStatics(this.terrain, this.terrain.map), g = st.kit.build(this.mats); this.scene.add(g); st.kit.boxes.forEach((b) => this.grid.add(b)); this.tags = st.tags; this.destruction = new Destruction(st.kit, g, this.mats, this.grid, this.ground); this.scene.add(this.destruction.group); this.lived = st.homes;
    if (this.terrain.map.city) { const c = this.city = new City(this.terrain, this.grid), d = this.destruction; c.throwPiece = (m, p, v, s) => d.throwPiece(m, p, v, s); c.onDust = (p, k) => d.onDust(p, k); d.stock('brick', 'concrete', 'wood', 'steel'); c.onShade = (x0, z0, x1, z1) => { const t = this.mesh.auxTex; for (let j = z0 * 2; j < z1 * 2 + 2; j++) t.addUpdateRange((j * 2048 + x0 * 2) * 4, (x1 - x0 + 1) * 8); t.needsUpdate = true; }; this.scene.add(c.group); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(st.wires, 3)); this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x14140f, transparent: true, opacity: 0.45 })));
    this.forest.bakeShadows(this.sunDir, st.shades); if (this.city) { this.city.light(this.sunDir, { night: this.skyId === 'night' ? 1 : this.skyId === 'sunset' ? 0.4 : 0, exposure: this.exposure, lamps: this.city.plan.props.filter((p) => p.id === 'lamp') }); this.city.furnish(this.skyId === 'night' ? 1 : this.skyId === 'sunset' ? 0.4 : 0, this.exposure); const g = this.mesh.cityU!; g.tCity.value = this.city.U.tCity.value; g.uLamp.value = this.city.U.uLamp.value; } this.mesh.auxTex.needsUpdate = true;
    progress(0.6, 'Props'); await this.city?.settle(renderer, this.sunDir); await this.props(renderer);
    progress(0.75, 'Ground'); await ground; await Promise.all(['tAlb', 'tDet'].map((k) => squeezeOne(renderer, this.mesh.uniforms[k].value as THREE.Texture))); this.scene.add(this.mesh.group, this.forest.group);
    this.cover = await makeGroundCover(this.terrain, { height: this.mesh.heightTex, splat: this.mesh.splatTex, aux: this.mesh.auxTex }, this.quality.grass, HEIGHT_GLSL, this.quality.aa); this.scene.add(this.cover.group);
    await squeeze(renderer, [...this.sets.map((s) => s.mesh), ...Object.values(this.mats)], true); await squeeze(renderer, this.forest.barks); /* the tree library keeps these between maps, so their copy stays */ progress(0.92, 'Troops'); await (light ? loadLorry() : this.rest()); this.pad();
    windU.uWind.value.set(this.wind[0], this.wind[2]).multiplyScalar(0.35);
    if (this.city) { const g = [this.forest.group, this.cover.group, ...this.sets.map((s) => s.mesh)]; g.forEach((o) => { o.visible = false; }); this.city.photograph(renderer, this.scene); g.forEach((o) => { o.visible = true; }); }
  }

  private more: Promise<void> | null = null; /** Set once everything the campaign needs is here */ whole = false;
  /** Everyone and everything the first flight does without. A `light` load leaves it for later. */
  rest(): Promise<void> { return this.more ??= (async () => { await loadVehicles(); this.soldier = await loadSoldiers(); this.whole = true; })(); }

  private async sky(renderer: THREE.WebGLRenderer) {
    const s = SKIES[this.skyId], tex = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(`/assets/hdri/${s.file}${this.quality.sky4k ? '_4k' : ''}.hdr`), { width: W, height: H } = tex.image, d = tex.image.data as unknown as Float32Array;
    const lum = (i: number) => d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; let best = 0, bi = 0, sum = 0, ws = 0; const hor = new THREE.Color(0, 0, 0); let hw = 0;
    for (let y = 0; y < H / 2; y++) { const w = Math.cos((0.5 - (y + 0.5) / H) * Math.PI); for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, l = lum(i); if (l > best) { best = l; bi = i; } sum += Math.min(l, 50) * w; ws += w; const el = (0.5 - (y + 0.5) / H) * 180; if (el > 0.5 && el < 7) { hor.r += Math.min(d[i], 6); hor.g += Math.min(d[i + 1], 6); hor.b += Math.min(d[i + 2], 6); hw++; } } }
    const avg = sum / ws, px = (bi / 4) % W, py = Math.floor(bi / 4 / W), dir = (x: number, y: number) => { const u = (x + 0.5) / W, v = 1 - (y + 0.5) / H, th = (u - 0.5) * 2 * Math.PI, ph = (v - 0.5) * Math.PI; return new THREE.Vector3(Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph)); };
    this.sunDir.copy(dir(px, py)); const seenAt = this.sunDir.clone(), clip = avg * 9, E = new THREE.Color(0, 0, 0), dA = (2 * Math.PI / W) * (Math.PI / H);
    // Move the sun's energy out of the image and into a directional light, so it can cast shadows without fireflies.
    for (let y = 0; y < H; y++) { const w = Math.cos((0.5 - (y + 0.5) / H) * Math.PI) * dA; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, l = lum(i); if (l > clip) { const k = 1 - clip / l; E.r += d[i] * k * w; E.g += d[i + 1] * k * w; E.b += d[i + 2] * k * w; for (let c = 0; c < 3; c++) d[i + c] *= clip / l; } } }
    // Reflections come from a 2k copy: at 4k the filtered set alone took 100 MB, for detail no surface here is smooth enough to show
    const near = smallSky(d, W, H, 2048); near.flipY = tex.flipY; { const t = tex as THREE.Texture; tex.image.data = sharedExponent(d, W * H) as unknown as typeof tex.image.data; t.format = THREE.RGBFormat; t.type = THREE.UnsignedInt5999Type; once(t); }
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
    const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromEquirectangular(near), env = rt.texture; this.envRT = rt; pm.dispose(); near.dispose(); this.scene.environment = env; this.scene.add(makeSky(tex));
    const I = Math.max(E.r, E.g, E.b), sunE = I > 1e-4 ? I : 0; const el = Math.asin(this.sunDir.y); if (el < 0.16) { const f = Math.cos(0.16) / Math.cos(el); this.sunDir.set(this.sunDir.x * f, Math.sin(0.16), this.sunDir.z * f).normalize(); }
    if (this.skyId === 'overcast') this.sunDir.set(this.sunDir.x, Math.max(this.sunDir.y, 0.7), this.sunDir.z).normalize();
    this.sun.color.setRGB(sunE ? E.r / I : 1, sunE ? E.g / I : 1, sunE ? E.b / I : 1); this.sun.intensity = Math.min(sunE, avg * Math.PI * 7) * s.sun; this.sun.color.multiply(new THREE.Color(...s.warm)); this.scene.backgroundIntensity = s.back; this.tint.set(...s.tint); this.sat = s.sat; this.gain = 1 / (s.dim ?? 1); this.scene.environmentIntensity = s.fill;
    this.exposure = s.exposure * 1.75 * Math.PI / (avg * Math.PI * 0.75 * s.fill + this.sun.intensity * Math.max(0.35, this.sunDir.y) * 0.8);
    if (this.skyId !== 'overcast') { this.disc = makeSun(seenAt, this.sun.color.clone().multiplyScalar(avg * 6 * (s.dim ?? 1))); this.scene.add(this.disc); }
    hor.multiplyScalar(1 / hw); this.scene.fog = new THREE.FogExp2(hor.multiplyScalar(s.back), s.fog); this.amb.setRGB(avg, avg, avg * 1.05).multiplyScalar(0.8 * (s.dim ?? 1));
    const sh = this.sun.shadow; this.sun.castShadow = true; sh.mapSize.setScalar(this.quality.shadow); const c = sh.camera; c.left = c.bottom = -SHADOW_R; c.right = c.top = SHADOW_R; c.near = 1; c.far = this.high * 2; sh.bias = -0.0004 * 210 / this.high; sh.normalBias = 0.06; sh.radius = 2; this.scene.add(this.sun, this.sun.target);
    console.info(`sky ${this.skyId}: avg ${avg.toFixed(3)} sunE ${sunE.toFixed(2)} dir ${this.sunDir.toArray().map((v) => v.toFixed(2))} exposure ${this.exposure.toFixed(3)}`);
  }

  private async props(_r: THREE.WebGLRenderer) {
    const m = this.terrain.map, r = rng(m.seed + 44), L = new GLTFLoader(), want: Record<string, { x: number; z: number; ry: number; s?: number; y?: number; rx?: number }[]> = {};
    const put = (id: string, x: number, z: number, ry = r() * 6.28, o = {}) => { if (m.peace && /military|ammo|green/.test(id)) return; (want[id] ??= []).push({ x, z, ry, ...o }); };
    for (const b of m.buildings) {
      const W = (b.w ?? 11) / 2, D = (b.d ?? 8) / 2, at = (u: number, v: number): [number, number] => [b.x + Math.cos(b.yaw) * u + Math.sin(b.yaw) * v, b.z - Math.sin(b.yaw) * u + Math.cos(b.yaw) * v];
      const side = (id: string, n: number, off = 1) => { for (let i = 0; i < n; i++) put(id, ...at((r() < 0.5 ? -1 : 1) * (W + off + r() * 0.8), (r() - 0.5) * D * 1.6)); };
      if (b.kind === 'house' || b.kind === 'ruin') { if (r() < 0.45) put('covered_car', ...at(W + 3.2, D + 1), b.yaw + (r() - 0.5) * 0.4); if (r() < 0.6) side('barrel_03', 1 + Math.floor(r() * 2)); if (r() < 0.5) side('old_tyre', 2); if (r() < 0.4) side('wooden_military_crate', 1); for (let i = 0; i < 4; i++) put('shrub_03', ...at((r() - 0.5) * W * 4.4, -D - 1 - r() * 2), r() * 6, { s: 1.6 + r() * 1.6 }); }
      if (b.kind === 'barn' || b.kind === 'warehouse') { side('Barrel_01', 3); side('barrel_03', 3); side('old_tyre', 4); side('wooden_military_crate', 3, 1.4); side('portable_generator', 1); side('metal_jerrycan_green', 3); }
      if (b.kind === 'bunker') { side('ammo_box', 4, 0.6); side('old_military_crate', 2); side('metal_jerrycan_green', 2); }
    }
    for (const f of m.flats) for (let i = 0; i < f.r / 6; i++) { const a = r() * 6.28; put(r() < 0.5 ? 'Barrel_01' : 'old_military_crate', f.x + Math.cos(a) * f.r * 0.8, f.z + Math.sin(a) * f.r * 0.8); }
    if (!m.survey && !m.city) for (const rd of this.terrain.roads.slice(0, 1)) for (let i = 40; i < rd.pts.length - 40; i += 190) { const p = rd.pts[i], q = rd.pts[i + 1], a = Math.atan2(q[0] - p[0], q[1] - p[1]); for (const s of [-1, 1]) for (let k = 0; k < 2; k++) put('concrete_road_barrier', p[0] + Math.cos(a) * s * (rd.width / 2 + 0.7) + Math.sin(a) * k * 2, p[1] - Math.sin(a) * s * (rd.width / 2 + 0.7) + Math.cos(a) * k * 2, a + 1.571 + (r() - 0.5) * 0.2); }
    for (let i = 0; i < 90; i++) { const x = (r() - 0.5) * 1700, z = (r() - 0.5) * 1700; if (this.terrain.roadDist(x, z) > 4 && !(m.city && z < 700)) put('boulder_01', x, z, r() * 6, { s: 0.5 + r() * 1.3 }); }
    const solid: Record<string, [number, number, number]> = { covered_car: [1.8, 1.4, 4.3], concrete_road_barrier: [1.54, 0.83, 0.6], barrel_03: [0.6, 0.93, 0.6], Barrel_01: [0.56, 0.88, 0.56], wooden_military_crate: [1.24, 0.46, 0.5], old_military_crate: [1.8, 0.3, 0.98], portable_generator: [0.8, 0.57, 0.56], boulder_01: [1.1, 0.8, 1.5] };
    await Promise.all(Object.entries(want).map(async ([id, list]) => {
      const g = await L.loadAsync(`/assets/models/${id}/${id}.gltf`); g.scene.updateMatrixWorld(true); const meshes: THREE.Mesh[] = []; g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      const split = id === 'shrub_03', M = new THREE.Matrix4(), q = new THREE.Quaternion(), k = new Kit();
      meshes.forEach((mesh, mi) => {
        const sub = split ? list.filter((_, i) => i % meshes.length === mi) : list; if (!sub.length) return; const mt = mesh.material as THREE.MeshPhysicalMaterial; if (mt.transmission) { mt.transmission = 0; mt.transparent = true; mt.opacity = 0.35; } /* real refraction makes three draw the whole scene a second time */ if (split) { mt.alphaTest = 0.4; mt.transparent = false; mt.side = THREE.DoubleSide; }
        const im = new THREE.InstancedMesh(split ? mesh.geometry : decimate(mesh.geometry, id === 'covered_car' ? 6000 : 2600), mt, sub.length); im.castShadow = im.receiveShadow = true;
        sub.forEach((p, i) => { const n = this.terrain.normal(p.x, p.z), s = p.s ?? 1; q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.ry)); M.compose(new THREE.Vector3(p.x, this.terrain.height(p.x, p.z) - (id === 'boulder_01' ? 0.25 : 0.01), p.z), q, new THREE.Vector3(s, s, s)); if (split) M.multiply(new THREE.Matrix4().extractRotation(mesh.matrixWorld)); else M.multiply(mesh.matrixWorld); im.setMatrixAt(i, M); });
        this.sets.push(new PropSet(im, 330)); this.scene.add(im);
      });
      const b = solid[id]; if (b) for (const p of list) { const s = p.s ?? 1; k.base.makeRotationY(p.ry).setPosition(p.x, this.terrain.height(p.x, p.z), p.z); k.collider(b[0] * s, b[1] * s, b[2] * s, 0, b[1] * s / 2, 0, { solid: 'prop' }); }
      k.boxes.forEach((x) => this.grid.add(x));
    }));
  }
  /** Where drones take off: the map's own pad, or one put up nearer the fight for a mission */
  spot: { x: number; z: number; yaw: number } | null = null; private stand: THREE.Object3D | null = null;
  private mown: [number, number][] = [];
  setOut(at: { x: number; z: number; yaw: number } | null) {
    this.spot = at; const [x, y, z] = this.home; this.stand?.position.set(x, y, z);
    // The map's own pad has gravel round it; one put up in a field gets the grass trodden flat
    const { aux } = this.terrain, n = 2048, R = 11, had = this.mown.length; for (const [o, v] of this.mown) aux[o] = v; this.mown = [];
    if (at) for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j), a = Math.round(x) + n / 2 + i, b = Math.round(z) + n / 2 + j; if (d > R || a < 0 || b < 0 || a >= n || b >= n) continue; const o = (b * n + a) * 4 + 2; this.mown.push([o, aux[o]]); aux[o] *= Math.max(0, Math.min(1, (d - 6) / 5)); }
    if (this.mesh && (had || at)) { this.mesh.auxTex.clearUpdateRanges(); this.mesh.auxTex.needsUpdate = true; }
  }
  get heading() { return (this.spot ?? this.terrain.map.pad).yaw; }
  private pad() {
    const k = new Kit(); k.box('floor', 3, 0.05, 3, 0, 0.0, 0); for (const s of [-1, 1]) { k.box('white', 0.12, 0.004, 2.6, s * 1.3, 0.026, 0); k.box('white', 2.48, 0.004, 0.12, 0, 0.026, s * 1.3); k.box('white', 0.12, 0.004, 0.9, s * 0.28, 0.026, 0); } k.box('white', 0.44, 0.004, 0.12, 0, 0.026, 0);
    k.cyl('steel', 0.04, 7, 5, 3.5, 5, 'y', 8); k.box('white', 0.35, 0.35, 0.08, 5, 6.6, 4.9); k.box('canvas', 4, 0.08, 3, 5, 2.3, 7, { rx: 0.08 }); for (const [a, b] of [[-1.9, -1.4], [1.9, -1.4], [-1.9, 1.4], [1.9, 1.4]]) k.box('wood', 0.08, 2.3, 0.08, 5 + a, 1.15, 7 + b); k.box('wood', 1.8, 0.08, 0.8, 5, 0.8, 7); this.stand = k.build(this.mats); this.scene.add(this.stand); this.setOut(null);
  }
  /** How much of the buildings with this tag is still up, 0..1 */
  standing(tag: string): number { const ids = this.tags.get(tag) ?? [], d = this.destruction; return d && ids.length ? ids.reduce((s, i) => s + d.standing(i), 0) / ids.length : 0; }
  city: City | null = null; private lived: number[] = [];
  /** Homes near the fighting: all of them, those damaged since the mission began, and those nobody can live in any more. What was wrecked before does not count. */
  homes(): { total: number; hit: number; lost: number; /** Of the damaged ones, how many each side did */ ours: number; theirs: number } {
    const d = this.destruction, c = this.city?.homes ?? []; let hit = 0, lost = 0; if (d) for (const id of this.lived) if (d.scratched(id)) { hit++; if (d.standing(id) < 0.72) lost++; } for (const s of c) { if (s.hit) hit++; if (s.lost) lost++; }
    return { total: this.lived.length + c.length, hit, lost, ...this.blame };
  }
  private blame = { ours: 0, theirs: 0 };
  destruction: Destruction | null = null; private tags = new Map<string, number[]>();
  /** An explosion of this size breaks what it reaches. */
  damage(p: Vec3, size: number, by: 'you' | 'ours' | 'theirs' = 'you') {
    const R = breach(size), was = this.city || this.lived.length ? this.homes().hit : 0; this.destruction?.blast(p, R); this.city?.blast(p, R); this.forest.fell(p, R); const more = this.lived.length || this.city ? this.homes().hit - was : 0; if (more > 0) this.blame[by === 'theirs' ? 'theirs' : 'ours'] += more;
  }
  /** Move on everything that is falling. */
  collapse(dt: number) { this.destruction?.update(dt); this.city?.step(dt); this.forest.topple(dt); }
  /** Everything stands again, for the next attempt. */
  rebuild() { this.destruction?.reset(); this.city?.reset(); this.forest.restore(); this.blame = { ours: 0, theirs: 0 }; }
  get home(): Vec3 { const p = this.spot ?? this.terrain.map.pad; return [p.x, this.terrain.height(p.x, p.z), p.z]; }

  ground = (x: number, z: number) => this.terrain.height(x, z);
  /** Ground below something at height y: the river, for a drone that is under a bridge */
  floor = (x: number, z: number, y: number) => this.city && y < -0.55 && deckHeight(x, z) !== null ? this.terrain.bed(x, z) : this.terrain.height(x, z);
  /** Gather collision candidates once per frame; collide() then tests only those at 1 kHz. */
  gather(x: number, z: number) {
    this.nearBoxes = [...this.grid.near(x, z, 5)]; for (const b of this.dynamic) if (Math.hypot(b.c[0] - x, b.c[2] - z) < b.r + 6) this.nearBoxes.push(b);
    this.trunks = []; this.forest.around(x, z, 10, (t) => { if (t.fall === undefined && Math.hypot(t.x - x, t.z - z) < 10) this.trunks.push({ x: t.x, z: t.z, y: t.y, h: t.h, r: t.sp === 5 ? 0 : 0.2 * t.s, crown: this.forest.crownOf(t) }); });
  }
  collide = (x: number, y: number, z: number, r: number): Contact | null => {
    let best: Contact | null = null;
    for (const b of this.nearBoxes) { const c = sphereBox(b, x, y, z, r); if (c && (!best || c.depth > best.depth)) best = c; }
    for (const t of this.trunks) { if (!t.r || y > t.y + t.h * 0.8) continue; const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz), R = t.r * clamp(1.15 - (y - t.y) / t.h, 0.3, 1.15) + r; if (d < R && (!best || R - d > best.depth)) best = { n: [dx / (d || 1), 0, dz / (d || 1)], depth: R - d, what: 'tree' }; }
    return best;
  };
  /** 0..1: how deep a point is inside foliage. */
  foliage(x: number, y: number, z: number) { let k = 0; for (const t of this.trunks) { const cy = t.y + t.h * 0.62, q = Math.hypot((x - t.x) / t.crown, (y - cy) / (t.h * 0.42), (z - t.z) / t.crown); if (q < 0.8) k = Math.max(k, 1 - q / 0.8); } return k; }
  /** Whether something this big at this spot can be seen, or is close enough for its shadow to be */
  inView(p: ArrayLike<number>, r: number, cam: THREE.Vector3) { this.probe.center.set(p[0], p[1], p[2]); this.probe.radius = r; return this.probe.center.distanceTo(cam) < 14 || this.view.intersectsSphere(this.probe); }
  /** How far up-sun shadows are looked for: towers throw them a long way */ private get high() { return this.terrain.map.city ? 460 : 210; }
  private probe = new THREE.Sphere();
  /** Whether leaves hide a drone at `b`, among or behind trees, from somebody at `a`. Only trees within 70 m of the drone are looked at. */
  leafy(a: ArrayLike<number>, b: ArrayLike<number>) {
    const dx = a[0] - b[0], dz = a[2] - b[2], L = Math.hypot(dx, dz) || 1, R = Math.min(70, L) / 2, ux = dx / L, uz = dz / L; let hidden = false;
    this.forest.around(b[0] + ux * R, b[2] + uz * R, R, (t) => { if (hidden || t.sp === 4 || t.fall !== undefined) return; const x = t.x - b[0], z = t.z - b[2], s = x * ux + z * uz; if (s < 0 || s > R * 2) return; const y = b[1] + (a[1] - b[1]) * s / L; if (y > t.y + t.h * 0.2 && y < t.y + t.h * 0.95 && Math.abs(x * uz - z * ux) < this.forest.crownOf(t) * 0.75) hidden = true; }); return hidden;
  }
  sees(a: ArrayLike<number>, b: ArrayLike<number>) { return this.terrain.clear(a, b) && !this.grid.blocked(a, b); }

  /** Set while a long lens looks at a far spot: the spot, and how many times it magnifies */ focus: { at: Vec3; m: number } | null = null; /** Where detail is judged from */ eye = new THREE.Vector3(); private wide = 1;
  update(t: number, view: THREE.PerspectiveCamera, look: THREE.Vector3) {
    const F = this.focus, cam = this.eye.copy(view.position); if (F) cam.set(...F.at).lerp(view.position, 1 / F.m); windU.uEye.value.set(cam.x, cam.y, cam.z, F ? 1 : 0); view.updateMatrixWorld(); this.view.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)); windU.uLook.value.set(look.x, look.z);
    windU.uTime.value = t; this.mesh.update(cam); this.forest.update(cam, this.view); this.cover?.update(cam, this.view, this.terrain); for (const p of this.sets) p.update(cam, this.view); this.city?.update(cam); if (this.disc) { this.disc.position.copy(view.position).addScaledVector(this.disc.userData.dir, 6000); this.disc.lookAt(view.position); }
    const l = Math.hypot(look.x, look.z) || 1, f = 34 * Math.min(1, l * 1.4), c = new THREE.Vector3(cam.x + look.x / l * f, 0, cam.z + look.z / l * f); if (F) c.set(...F.at); c.y = this.terrain.height(c.x, c.z);
    // The shadowed area grows with the picture when seen from high up, in coarse steps so edges do not swim
    const wide = F ? [1, 1.6, 2.6, 4].find((k) => SHADOW_R * k > F.at.reduce((q, x, i) => q + (x - view.position.getComponent(i)) ** 2, 0) ** 0.5 * 0.9 / F.m) ?? 4 : 1; if (wide !== this.wide) { this.wide = wide; const s = this.sun.shadow.camera; s.left = s.bottom = -SHADOW_R * wide; s.right = s.top = SHADOW_R * wide; s.far = this.high * 2 * wide; s.updateProjectionMatrix(); }
    // Snap the shadow frustum to texels to stop edges crawling
    const px = SHADOW_R * 2 * wide / this.quality.shadow, rt = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), this.sunDir).normalize(), up = new THREE.Vector3().crossVectors(this.sunDir, rt), a = c.dot(rt), b = c.dot(up); c.addScaledVector(rt, Math.round(a / px) * px - a).addScaledVector(up, Math.round(b / px) * px - b);
    this.sun.target.position.copy(c); this.sun.position.copy(c).addScaledVector(this.sunDir, this.high * wide);
  }
  dispose() {
    if (this.soldier) this.scene.add(this.soldier.scene);
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); m.geometry?.dispose(); for (const q of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) { for (const v of Object.values(q)) if (v instanceof THREE.Texture && !v.userData.keep) v.dispose(); for (const u of Object.values((q as THREE.ShaderMaterial).uniforms ?? {})) if (u?.value instanceof THREE.Texture) u.value.dispose(); q.dispose(); } });
    this.city?.dispose(); this.city = null;
    // Not reachable from materials: render targets, shader-only textures and the shadow map
    this.sun.shadow.map?.dispose(); this.sun.dispose(); this.forest.dispose(); this.mesh.dispose(); this.envRT?.dispose(); (this.scene.background as THREE.Texture | null)?.dispose(); for (const m of Object.values(this.mats)) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose(); m.dispose(); } this.scene.clear();
  }
  inBounds(x: number, z: number) { return Math.abs(x) < HALF + 250 && Math.abs(z) < HALF + 250; }
}
