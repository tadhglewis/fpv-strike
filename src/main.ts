import * as THREE from 'three';
import { Input, type Controls } from './input';
import { World } from './world';
import { Effects } from './effects';
import { Post } from './post';
import { Sound } from './audio';
import { connectVoices } from './voices';
import { Game, type Phase } from './game';
import { Osd } from './osd';
import { PROLOGUE } from './prologue';
import { HEAVY_YAW, steady } from './flying';
import { Ui } from './ui';
import { loadGear } from './gates';
import { DroneModel, loadQuad, makeNose } from './drone-model';
import { AIRFRAMES } from './physics';
import { heat, ReaperModel } from './reaper';
import { WarthogModel } from './warthog';
import { loadSettings, QUALITY } from './settings';
import { MISSIONS, sideOf, type MissionDef } from './missions';
import type { AirframeId, FlightMode } from './physics';
import { foundGap, freestyle, hasProgress, saveProgress } from './progress';
import type { SkyId } from './maps';
import { Replays } from './replay-ui';
import { squeeze } from './squeeze';
import { LookAround, type Sight } from './look';
import { HALF } from './terrain';

const settings = loadSettings(), input = new Input(), snd = new Sound(), preloadVoices = connectVoices(snd), osd = new Osd(document.getElementById('osd') as HTMLCanvasElement);
const cam = new THREE.PerspectiveCamera(settings.fov, 1, 0.05, 9000);
let renderer!: THREE.WebGLRenderer, post: Post, world: World | null = null, fx: Effects, game: Game | null = null, paused = false, mode: FlightMode = 'assist', modeSet = false, scale = 1, busy = false, rig: THREE.Group, craft: Record<AirframeId, DroneModel>, plane: ReaperModel, hog: WarthogModel, warm = false, lens = 0.16, last = performance.now(), clock = 0, slow = 0, worldQ = '';

const ui = new Ui({
  replay: (g) => replays.results(g),
  settings, input, start: (m, sky) => void start(m, sky), look: (s, sky) => void lookRound(s, sky), launch: (t) => { if (!game || game.phase !== 'pick') return; snd.start(); modeSet = false; game.launch(t); },
  menu: () => { if (first || game?.guide) saveProgress(ui.progress); first = false; void rest(); game?.dispose(); game = null; tour = null; paused = false; snd.scene(null); ui.menu(); }, leave: () => { paused = false; ui.hide(); game?.leave(); }, resume: () => { paused = false; ui.hide(); if (game) phase(game.phase); }, retry: () => { if (game) void start(game.mission, world!.skyId as SkyId); }, changed: apply,
});
/** Sees the best moments again from outside. The game stands still meanwhile. */
const replays = new Replays({ settings, input, canvas: () => renderer.domElement, hold: (on) => { paused = on; if (on) ui.hide(); else if (game) phase(game.phase); } });

function apply() { snd.setVolume(settings.volume); snd.setVoice(settings.voice); post?.setStyle(settings.feed); if (game) { game.tune = settings.tune; game.drone.tune = settings.tune; game.infinite = settings.infinite; } }
function fit() { if (!post) return; const d = Math.min(devicePixelRatio, QUALITY[settings.quality].dpr) * scale; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; post.resize(innerWidth, innerHeight, d); osd.resize(); }

/** Nothing saved yet: a new player, who is offered the first flight instead of the menu */
let first = !hasProgress();
/** What a light load left out. Downloading it does not disturb a flight, unpacking it would, so that waits for the end. */
const rest = async () => { if (world && !world.whole) await Promise.all([world.rest(), loadGear()]); };
const fetchRest = () => { if (world && !world.whole) for (const f of ['vehicles/t10m', 'vehicles/mtlb', 'vehicles/zis2', 'vehicles/flak', 'vehicles/rockets', 'vehicles/carrier', 'vehicles/mg', 'soldier/soldiers', 'assets/models/Soldier', 'fly/gear', 'soldier/camo.webp', 'soldier/normal.webp', 'soldier/shade.webp', 'soldier/gun-normal.webp', 'soldier/gun-shade.webp']) void fetch(`/${f.includes('.') ? f : `${f}.glb`}`, { priority: 'low' }).then((r) => r.arrayBuffer()).catch(() => undefined); };
/** One map at a time. A second load that cut in would throw away what the first is still preparing, and the picture would stay black. */
let queue: Promise<unknown> = Promise.resolve();
function loadWorld(map: string, sky: SkyId, name: string, light = false): Promise<void> { const next = queue.then(() => openMap(map, sky, name, light)); queue = next.catch(() => undefined); return next; }
async function openMap(map: string, sky: SkyId, name: string, light: boolean) {
  const key = map + sky + settings.quality; if (world && worldQ === key) { if (!light && !world.whole) { ui.loading(name)(0.92, 'Troops'); await rest(); } return; } const prog = ui.loading(name); await new Promise((r) => setTimeout(r, 40));
  world?.dispose(); world = null; const w = await World.open(map, sky, QUALITY[settings.quality].world); await w.load(renderer, prog, light);
  fx = new Effects(w.sunDir, w.sun.color.clone().multiplyScalar(w.sun.intensity), w.amb, w.ground, w.wind, w.scene.fog as THREE.FogExp2); w.scene.add(fx.group, cam);
  // The load that stays in frame, and the full airframes: seen on the pad, casting a shadow in flight
  await Promise.all([loadQuad(), light || loadGear()]); cam.clear(); rig = makeNose(w.mats); cam.add(rig); const mk = (t: AirframeId) => { const a = AIRFRAMES[t], m = new DroneModel(w.mats, t, a.wheelbase, a.propD); w.scene.add(m.group); return m; }; craft = { strike: mk('strike'), dropper: mk('dropper'), freestyle: mk('freestyle') }; plane = new ReaperModel(w.mats); plane.group.visible = false; w.scene.add(plane.group); hog = new WarthogModel(w.mats); hog.group.visible = false; w.scene.add(hog.group);
  replays.open(w, fx, craft, plane, hog);
  world = w; worldQ = key;
  if (!post) post = new Post(renderer, w.scene, cam, QUALITY[settings.quality].samples); else { post.setScene(w.scene); post.setSamples(QUALITY[settings.quality].samples); }
  post.u.exposure.value = w.exposure; post.u.tint.value = w.tint; post.u.sat.value = w.sat; post.u.gain.value = w.gain; apply(); fit(); prog(0.94, 'Textures'); await squeeze(renderer, [w.scene, ...Object.values(w.mats)]); prog(0.97, 'Compiling shaders'); await Promise.race([renderer.compileAsync(w.scene, cam).catch(() => undefined), new Promise((ok) => setTimeout(ok, 15000))]); /* it never answers if a material goes away meanwhile, and what is left compiles as it is seen */ prog(1, 'Ready');
}
async function start(m: MissionDef, sky: SkyId) {
  if (busy) return; busy = true; snd.start(); preloadVoices(m); paused = false;
  try { game?.dispose(); game = null; tour = null; await loadWorld(m.map, sky, m.name, m === PROLOGUE); game = new Game(world!, fx, snd, m, settings.tune); await squeeze(renderer, [world!.scene, ...game.models()]); const T = world!.terrain; snd.scene({ map: m.map, sky, war: sideOf(m) === 'war', mud: (x, z) => (Math.max(Math.abs(x), Math.abs(z)) > 1020 ? 0 : T.splat[((Math.round(z) + 1024) * 2048 + Math.round(x) + 1024) * 4 + 1] / 255) }); game.infinite = settings.infinite; game.onPhase = phase; if (game.flying) takeOff(game); else if (game.guide) { void renderer.compileAsync(world!.scene, cam).catch(() => undefined); /* the truck's shaders now, not when it turns up */ game.launch('strike'); } else phase('pick'); } catch (e) { console.error(e); ui.error(e instanceof Error ? e.message : String(e)); } finally { busy = false; last = performance.now(); }
}
/** Flying round a map with nobody on it and nothing to do: only a camera. */
let tour: LookAround | null = null;
async function lookRound(s: Sight, sky: SkyId) {
  if (busy) return; busy = true; snd.start(); paused = false;
  try { game?.dispose(); game = null; tour = null; await loadWorld(s.map, sky, s.name, true); tour = new LookAround(s, world!.ground.bind(world), HALF + 200); snd.scene({ map: s.map, sky, war: false }); ui.hide(); } catch (e) { console.error(e); ui.error(e instanceof Error ? e.message : String(e)); } finally { busy = false; last = performance.now(); }
}
addEventListener('pointermove', (e) => { if (tour && !paused && e.buttons & 1) tour.drag(e.movementX, e.movementY); });
/** The flying side has nothing to choose: straight to the pad, motors off. */
function takeOff(g: Game) {
  const F = g.flying!, P = ui.progress, map = g.mission.map; F.remember(P.gaps[map] ?? [], P.tricks[map]?.run ?? 0); F.onGap = (n) => { foundGap(P, map, n); saveProgress(P); }; F.onBank = (run, combo) => { if (freestyle(P, map, run, combo)) saveProgress(P); };
  modeSet = false; g.launch('freestyle');
}
function phase(p: Phase) { if (!game) return; if (game.guide) { modeSet = false; if (p === 'over') void rest(); } if (p === 'pick') ui.pick(game); else if (p === 'fly') { ui.hide(); (document.activeElement as HTMLElement | null)?.blur(); } else if (p === 'review') ui.review(game); else if (p === 'over') ui.over(game); else ui.hide(); }

const toggleArm = (c: Controls) => game?.tryArm(c, !game.drone.armed);
let ctl: Controls = input.read(0);
input.on('key', (k) => {
  if (replays.key(k)) return;
  if (k === 'Escape' && game && game.phase !== 'over') { if (paused) { if (ui.screen === 'pause') { paused = false; ui.hide(); phase(game.phase); } } else { paused = true; ui.pause(!!game.mission.free && !!game.reaper); } return; }
  if (k === 'Escape' && tour && !replays.on) { if (paused && ui.screen === 'pause') { paused = false; ui.hide(); } else if (!paused) { paused = true; ui.pauseLook(() => { paused = false; ui.hide(); }); } return; }
  if (!game || paused) return;
  if (game.phase === 'pick') { if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(k)) { ui.pickSel = k === 'Digit1' ? 'strike' : k === 'Digit2' ? 'dropper' : k === 'Digit3' ? 'reaper' : 'warthog'; ui.pick(game); } if (k === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) { snd.start(); modeSet = false; game.launch(ui.pickSel); } return; }
  if (game.phase === 'review' && k === 'Enter' && game.phaseT > 0.4 && !(document.activeElement instanceof HTMLButtonElement)) { game.next(); return; }
  if (game.phase === 'over' && game.flying && k === 'KeyR') { void start(game.mission, world!.skyId as SkyId); return; }
  if (game.phase !== 'fly') return;
  if (game.guide) { if (k === 'Enter') game.tryArm(ctl, true); return; }
  if (game.reaper) { const R = game.reaper; if (k === 'Space') game.fire(); if (k === 'KeyB') game.fire(true); if (k === 'KeyM') R.thermal = !R.thermal; if (k === 'KeyC') R.chase = !R.chase; if (k === 'KeyR') game.leave(); return; }
  if (game.hog) { if (k === 'KeyC') game.hog.chase = !game.hog.chase; if (k === 'KeyR') game.leaveHog(); return; }
  if (k === 'Enter' && game.phaseT > 0.25) toggleArm(ctl); if (k === 'Space') game.fire(); if (k === 'KeyC') game.camMode = game.camMode === 'nose' ? 'belly' : 'nose';
  if (k === 'KeyM') { mode = mode === 'assist' ? 'angle' : mode === 'angle' ? 'acro' : 'assist'; modeSet = true; } if (game.flying) { if (k === 'KeyR') game.flying.again(); if (k === 'KeyT') game.flying.reset('start'); return; } if (k === 'KeyR') { if (game.type === 'strike') game.drone.crashed = true; else { game.drone.crashed = true; game.drone.armed = false; } }
});

function drive(c: Controls) {
  if (!game || game.phase !== 'fly') return;
  if (game.reaper) { const R = game.reaper; for (const e of c.events) { if (e.name === 'fire' && e.on) game.fire(); if (e.name === 'arm' && e.on) game.fire(true); if (e.name === 'mode' && (e.on || !e.momentary)) R.thermal = !R.thermal; if (e.name === 'camera' && (e.on || !e.momentary)) R.chase = !R.chase; } return; }
  if (game.hog) { for (const e of c.events) if (e.name === 'camera' && (e.on || !e.momentary)) game.hog.chase = !game.hog.chase; return; }
  if (game.guide) { mode = 'assist'; game.guide.drive(c, input.hasSwitch('arm')); return; }
  for (const e of c.events) { if (e.name === 'arm') { if (e.momentary) { if (e.on) toggleArm(c); } else game.tryArm(c, e.on); } if (e.name === 'fire' && e.on) game.fire(); if (e.name === 'camera' && (e.on || !e.momentary)) game.camMode = game.camMode === 'nose' ? 'belly' : 'nose'; if (e.name === 'mode') { if (e.momentary) { if (e.on) { mode = mode === 'assist' ? 'angle' : mode === 'angle' ? 'acro' : 'assist'; modeSet = true; } } else { mode = e.on ? 'angle' : 'acro'; modeSet = true; } } }
  // Self-centring throttles need altitude hold; a real radio defaults to acro or its mode switch.
  if (!modeSet) { const want = game.mission.mode; mode = c.centering ? want ?? 'assist' : want === 'assist' ? 'assist' : c.switches.mode || want === 'angle' ? 'angle' : 'acro'; } game.drone.mode = mode;
  if (game.type === 'dropper' && c.source === 'keyboard') c.yaw *= HEAVY_YAW;
  // Let go of the sticks and the dropper hangs still over the spot, which is what it is for
  if (!game.flying && game.type === 'dropper' && game.phase === 'fly' && !game.reaper && mode === 'assist' && !game.drone.onGround) steady(game.drone, c);
  if (!game.flying) return; const d = game.drone; game.flying.input = c.source === 'keyboard' ? 'keys' : c.centering ? 'pad' : 'radio';
  // Assist on this side brakes and holds its place against the wind once the sticks are let go, and climbs gently in lessons
  if (mode === 'assist' && !d.onGround) { steady(d, c); if (game.mission.group === 'lessons') c.throttle = 0.5 + (c.throttle - 0.5) * 0.42; }
  // Let go of W and S and the quad hangs where it is, rather than at half power. Keys are all or nothing, so acro turns more gently from them
  if (c.centering && mode !== 'assist') { const h = d.hoverThrottle, t = c.throttle; c.throttle = t < 0.5 ? t * 2 * h : h + (t - 0.5) * 2 * (1 - h) * 0.5; if (mode === 'acro' && c.source === 'keyboard') for (const k of ['roll', 'pitch', 'yaw'] as const) c[k] *= 0.68; }
}

const look = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), eye = new THREE.Vector3();
function camera(dt: number) {
  const w = world!, u = post.u; for (const c of Object.values(craft)) c.group.visible = false; let sig = 1, dead = 0, fov = 62, jello = 0; lens = 0.05; rig.visible = false; plane.group.visible = hog.group.visible = false; w.focus = null; const R = game?.phase === 'fly' ? game.reaper : null, P = game?.phase === 'fly' ? game.hog : null, hot = !!R?.thermal && !R.chase; let near = 0.05;
  if (hot || warm) { heat([...game?.units.map((x) => x.group) ?? [], ...game?.squad.map((s) => s.root) ?? []], hot); warm = hot; } u.therm.value = hot ? 1 : 0;
  if (R) {
    lens = 0; near = R.chase ? 0.5 : 15; if (R.chase) { plane.show(R.p, R.yaw, R.bank, R.aim, R.left, paused ? 0 : dt); const s = Math.sin(R.yaw), c = Math.cos(R.yaw); cam.position.set(R.p[0] + s * 17 + c * 7, R.p[1] + 4.5, R.p[2] + c * 17 - s * 7); cam.lookAt(R.p[0] - s * 6, R.p[1] - 1, R.p[2] - c * 6); fov = 58; }
    else { cam.position.set(R.p[0], R.p[1] - 1.5, R.p[2]); cam.lookAt(...R.aim); fov = R.fov; w.focus = { at: R.aim, m: Math.max(1, 0.6 / Math.tan(R.fov * Math.PI / 360)) }; }
  } else if (P) {
    lens = 0; const d = P.dir, e = 1 - Math.exp(-dt * 5); if (clock - tailed > 0.5) tail.set(...d); tailed = clock; tail.x += (d[0] - tail.x) * e; tail.y += (d[1] - tail.y) * e; tail.z += (d[2] - tail.z) * e; tail.normalize(); squint += ((P.firing ? 1 : 0) - squint) * e * 0.6;
    if (P.chase) { hog.show(P.p, P.q, P.firing, paused ? 0 : dt); cam.position.set(P.p[0] - tail.x * 25, P.p[1] - tail.y * 25 + 6.5, P.p[2] - tail.z * 25); cam.position.y = Math.max(cam.position.y, w.ground(cam.position.x, cam.position.z) + 2); cam.lookAt(P.p[0] + tail.x * 170, P.p[1] + tail.y * 170 + 2, P.p[2] + tail.z * 170); fov = 60 - 12 * squint; }
    else { cam.position.set(0, 0.95, -5.2).applyQuaternion(P.q).add(eye.set(...P.p)); cam.quaternion.copy(P.q); fov = 66 - 14 * squint; }
  } else if (game && (game.phase === 'fly' || game.phase === 'lost')) {
    const d = game.drone, own = game.type as AirframeId, a = settings.tilt[own]; fov = settings.fov; lens = 0.16; cam.position.set(...d.p); qa.set(...d.q);
    const vib = (Math.max(...d.om) - Math.min(...d.om)) / 3000 + (1 - Math.min(...d.eff)) * 1.2 + d.vrs * 0.5; jello = Math.min(2, vib);
    if (game.camMode === 'belly' && game.flying) follow(d.p, d.v, d.matrix(), dt); else if (game.camMode === 'belly') { const R = d.matrix(), h = Math.atan2(-R[2], -R[8]); cam.up.set(Math.sin(h), 0, Math.cos(h)); cam.position.y -= 0.16; cam.lookAt(cam.position.x, cam.position.y - 1, cam.position.z); cam.up.set(0, 1, 0); fov = 70; lens = 0.08; }
    else { cam.quaternion.copy(qa).multiply(qb.setFromAxisAngle(X, a * Math.PI / 180)); eye.set(0, own === 'freestyle' ? -0.018 : own === 'dropper' ? -0.045 : 0.048, own === 'dropper' ? -0.31 : own === 'freestyle' ? -0.1 : -0.066).applyQuaternion(qa); cam.position.add(eye); rig.visible = game.type === 'strike' && game.phase === 'fly'; }
    showCraft(game, paused ? 0 : dt); sig = game.video; if (game.phase === 'lost') dead = 1; else if (d.crashed) dead = Math.min(1, game.phaseT);
  } else {
    const h = w.home; const jet = game?.phase === 'pick' && ui.pickSel === 'warthog', big = jet || (game?.phase === 'pick' && ui.pickSel === 'reaper'); if (jet) hog.show([h[0], h[1] + WarthogModel.STAND, h[2] - 4], qa.setFromAxisAngle(eye.set(0, 1, 0), 0.5), false, 0, true); else if (big) plane.show([h[0], h[1] + ReaperModel.STAND, h[2] - 4], 0.5, 0, null, { agm: 8, gbu: 2 }, 0); else if (game?.phase === 'pick') park(h); let t: [number, number, number], r: number, y: number, a: number;
    if (game && game.phase === 'review') { t = game.reviewAt; r = 24 + game.phaseT * 1.5; y = 10; a = game.reviewAt[0] + game.phaseT * 0.12; } else if (big) { t = [h[0], h[1] + 1.6, h[2] - 4]; r = 13.5; y = 2.4; a = 2.7 + Math.sin(clock * 0.1) * 0.35; } else if (game) { t = [h[0], h[1], h[2]]; r = 1.75; y = 0.72; a = 0.5 + Math.sin(clock * 0.1) * 0.35; } else { t = [0, w.ground(0, 0) + 6, 0]; r = 190; y = 42; a = clock * 0.018 + 0.7; }
    cam.position.set(t[0] + Math.sin(a) * r, 0, t[2] + Math.cos(a) * r); cam.position.y = Math.max(t[1] + y, w.ground(cam.position.x, cam.position.z) + (game?.phase === 'pick' ? 0.5 : 2)); cam.lookAt(t[0], t[1] + (game && game.phase !== 'review' ? -0.34 : 0), t[2]); 
  }
  if (tour) { fov = 70; near = 0.1; lens = 0; cam.position.set(...tour.p); cam.rotation.set(tour.pitch, tour.yaw, 0, 'YXZ'); }
  if (replays.on) { fov = replays.stage.shoot(cam, dt).fov; near = 0.05; lens = 0; sig = 1; dead = 0; jello = 0; rig.visible = false; w.focus = null; }
  // A camera put anywhere by hand, for looking at things while building them
  const L: Look | null = api.look ?? game?.guide?.look ?? null; if (L) { const at = typeof L.at === 'function' ? L.at() : L.at, h = L.height ?? 3, r = L.dist ?? 10, k = L.angle ?? 0; cam.position.set(at[0] + Math.sin(k) * r, at[1] + h, at[2] + Math.cos(k) * r); if (!L.free) cam.position.y = Math.max(cam.position.y, w.ground(cam.position.x, cam.position.z) + 0.15); cam.lookAt(...at); fov = L.fov ?? 45; near = 0.05; lens = 0; sig = 1; dead = 0; jello = 0; rig.visible = false; w.focus = null; if (game && game.type !== 'reaper' && game.type !== 'warthog' && game.phase === 'fly') craft[game.type as AirframeId].ghost(false); }
  if (game && cam.view?.enabled) cam.clearViewOffset(); if (fx.shake > 0.01 && !R) { cam.rotateX((Math.random() - 0.5) * fx.shake * 0.06); cam.rotateZ((Math.random() - 0.5) * fx.shake * 0.06); }
  cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); cam.getWorldDirection(look); u.lens.value = lens; u.sig.value = sig; u.dead.value = dead; u.jello.value = jello; post.setStyle(game && !R && !P && !L && (game.phase === 'fly' || game.phase === 'lost') ? settings.feed : 'clean'); void dt;
  if (replays.on) post.setStyle('clean');
}

/** Where the camera behind the Warthog looks: it lags a little, so a turn can be seen, and leans in while the gun is going */
const tail = new THREE.Vector3(0, 0, -1); let tailed = -9, squint = 0;
/** Third person: behind and a little above, easing round as it turns, and never under the ground. */
const trail = new THREE.Vector3(), back = new THREE.Vector3(0, 0, 1); let trailing = 0;
function follow(p: readonly number[], v: readonly number[], R: number[], dt: number) {
  const fast = Math.hypot(v[0], v[2]), n = Math.hypot(R[2], R[8]) || 1; if (fast > 5) trail.set(-v[0] / fast, 0, -v[2] / fast); else if (R[4] > 0.4) trail.set(R[2] / n, 0, R[8] / n); if (clock - trailing > 0.5) back.copy(trail); trailing = clock; back.lerp(trail, 1 - Math.exp(-dt * 4)).normalize();
  cam.position.set(p[0] + back.x * 1.7, p[1] + 0.5, p[2] + back.z * 1.7); cam.position.y = Math.max(cam.position.y, world!.ground(cam.position.x, cam.position.z) + 0.2); cam.lookAt(p[0], p[1] + 0.12, p[2]); lens = 0.05;
}
/** The drone being flown. Its own camera sits inside it, so in flight it only casts a shadow. */
function showCraft(g: Game, dt: number) {
  if (g.phase !== 'fly') return; const m = craft[g.type as AirframeId], d = g.drone; m.group.visible = true; m.group.position.set(...d.p); m.group.quaternion.set(...d.q); m.ghost(!(g.flying && g.camMode === 'belly')); m.damage(d.crashed ? d.eff.map((e, i) => e * [0.5, 0.75, 0.6, 0.85, 0.7, 1][i]) : d.eff); m.spin(d.om, dt, world!.mats); m.bombs.forEach((b, i) => { b.visible = i < g.bombsLeft; });
}
/** Both airframes waiting on the pad while you choose. The one you have picked sits in front. */
function park([x, y, z]: readonly number[]) {
  for (const t of ['strike', 'dropper'] as const) { const m = craft[t]; if (game!.stock[t] <= 0 && !game!.mission.practice) continue; const on = ui.pickSel === t, s = t === 'strike' ? -1 : 1; m.group.visible = true; m.group.position.set(x + (t === 'strike' ? -0.62 : 0.42), y + (t === 'strike' ? 0.105 : 0.225), z + (on ? 0.12 : -0.12)); m.group.rotation.set(0, s * 0.3, 0); m.ghost(false); m.damage([]); m.spin([], 0, world!.mats); m.bombs.forEach((b) => { b.visible = true; }); }
}

let frames = 0, acc = 0;
function frame(now: number) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; if (busy || !world || !post) return; const dt = Math.min(0.05, Math.max(0, raw)) * (game?.guide?.pace ?? 1); clock += paused ? 0 : dt;
  clock += replays.frame(game, paused, dt);
  if (game && !paused && game.phase === 'fly') { ctl = input.read(dt); drive(ctl); } if (tour && !paused) { ctl = input.read(dt); tour.step(dt, ctl, input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') || !!ctl.switches.arm); } ui.tick();
  if (game && !paused) game.update(dt, ctl, cam.position); else if (!game) fx.update(dt, cam.position);
  const g = game; if (world) { const p = cam.position, up = !!g && (g.phase === 'fly' || g.phase === 'lost'); snd.hear({ cam: cam.matrixWorld.elements, view: !up ? 'ground' : g.reaper ? (g.reaper.chase ? 'chase' : 'station') : g.hog ? (g.hog.chase ? 'chase' : 'onboard') : g.flying && g.camMode === 'belly' ? 'chase' : 'onboard', paused, agl: p.y - world.ground(p.x, p.z), leaves: 0.25 + 0.75 * world.foliage(p.x, p.y, p.z) }); } snd.update(g && !paused && g.phase === 'fly' ? g.drone : null, g && !paused && g.phase === 'fly' ? 1 - g.video : g?.phase === 'lost' ? 1 : 0, !!g?.reaper, g?.hog && !paused && g.phase === 'fly' ? { firing: g.hog.firing, power: (g.hog.speed - 26) / 8 } : null); if (g && !paused && g.phase === 'fly' && g.drone.armed && (g.drone.vbat / g.drone.air.cells < 3.4 || g.link < 0.4)) snd.warn(now / 1000, 0.7);
  camera(dt); world.update(clock, cam, look); post.render(clock, dt);
  if (g) osd.draw(g, cam, lens, settings, mode, [], now / 1000, ctl.source === 'radio' && input.hasSwitch('arm')); else { osd.clear(); if (tour && !paused && tour.t < 9) osd.subtitle('', 'Arrows move, A D turn, W S up and down. Drag to look. Shift is fast. Esc for the menu.', osd.H * 0.9); } if (!replays.on) g?.guide?.draw(osd, clock, settings.subtitles && !paused);
  if (replays.on) osd.clear();
  // Hold frame rate by trading a little resolution, checked every couple of seconds. It never drops far: a soft picture is worse than a few lost frames
  if (raw < 0.25) { acc += raw; frames++; } if (acc > 2) { const ms = acc / frames * 1000; api.fps = Math.round(1000 / ms); acc = frames = 0; const s = ms > 30 && scale > 0.8 ? scale - 0.1 : ms < 19 && scale < 1 ? scale + 0.1 : scale; if (s !== scale && ++slow > 1) { slow = 0; scale = Math.min(1, s); fit(); } else if (s === scale) slow = 0; }
}
/** Handles for automated playtests and console tinkering. */
type Look = { at: [number, number, number] | (() => [number, number, number]); dist?: number; height?: number; angle?: number; fov?: number; free?: boolean };
const api = { fps: 0, get tour() { return tour; }, lookRound, look: null as Look | null, get game() { return game; }, get world() { return world; }, get cam() { return cam; }, get post() { return post; }, snd, get mode() { return mode; }, get scale() { return scale; }, get gpu() { return { ...renderer.info.memory, programs: renderer.info.programs?.length }; }, input, settings, start: (id: string, sky?: SkyId) => { const m = MISSIONS.find((x) => x.id === id)!; return start(m, sky ?? m.sky); }, step: (s: number) => { for (let i = 0; i < s * 60; i++) { ctl = input.read(1 / 60); drive(ctl); game?.update(1 / 60, ctl, cam.position); } } };
(window as unknown as { lastMile: typeof api }).lastMile = api;
Object.assign(api, { replays });

try {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping; document.getElementById('view')!.append(renderer.domElement);
  addEventListener('resize', fit); await loadWorld('lowlands', 'day', 'FPV Strike', first); if (first) ui.welcome(); else ui.menu(); fetchRest(); requestAnimationFrame(frame);
} catch (e) { console.error(e); ui.error(e instanceof Error ? e.message : 'This browser could not start WebGL 2. Try a recent version of Chrome, Edge or Safari.'); }
