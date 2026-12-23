import * as THREE from 'three';
import { Input, type Controls } from './input';
import { World } from './world';
import { Effects } from './effects';
import { Post } from './post';
import { Sound } from './audio';
import { Game, type Phase } from './game';
import { Osd } from './osd';
import { Ui } from './ui';
import { Kit } from './kit';
import { loadSettings, QUALITY } from './settings';
import { MISSIONS, type MissionDef } from './missions';
import type { FlightMode } from './physics';
import type { SkyId } from './maps';

const settings = loadSettings(), input = new Input(), snd = new Sound(), osd = new Osd(document.getElementById('osd') as HTMLCanvasElement);
const cam = new THREE.PerspectiveCamera(settings.fov, 1, 0.05, 9000);
let renderer!: THREE.WebGLRenderer, post: Post, world: World | null = null, fx: Effects, game: Game | null = null, paused = false, mode: FlightMode = 'assist', modeSet = false, scale = 1, busy = false, rig: THREE.Group, shadowRig: THREE.Group, lens = 0.16, last = performance.now(), clock = 0, slow = 0, worldQ = '';

const ui = new Ui({
  settings, input, start: (m, sky) => void start(m, sky), launch: (t) => { if (!game || game.phase !== 'pick') return; snd.start(); modeSet = false; game.launch(t); },
  menu: () => { game?.dispose(); game = null; paused = false; ui.menu(); }, resume: () => { paused = false; ui.hide(); if (game) phase(game.phase); }, retry: () => { if (game) void start(game.mission, world!.skyId as SkyId); }, changed: apply,
});

function apply() { snd.setVolume(settings.volume); post?.setStyle(settings.feed); if (game) { game.tune = settings.tune; game.drone.tune = settings.tune; game.infinite = settings.infinite; } }
function fit() { if (!post) return; const d = Math.min(devicePixelRatio, QUALITY[settings.quality].dpr) * scale; renderer.setPixelRatio(d); renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; post.resize(innerWidth, innerHeight, d); osd.resize(); }

async function loadWorld(map: string, sky: SkyId, name: string) {
  const key = map + sky + settings.quality; if (world && worldQ === key) return; const prog = ui.loading(name); await new Promise((r) => setTimeout(r, 40));
  world?.dispose(); world = null; const w = new World(map, sky, QUALITY[settings.quality].world); await w.load(renderer, prog);
  fx = new Effects(w.sunDir, w.sun.color.clone().multiplyScalar(w.sun.intensity), w.amb, w.ground, w.wind, w.scene.fog as THREE.FogExp2); w.scene.add(fx.group, cam);
  // Nose hardware that stays in frame, and an invisible airframe that only casts a shadow
  cam.clear(); rig = new THREE.Group(); { const k = new Kit(); k.cyl('paint', 0.026, 0.1, 0, -0.15, -0.19, 'z', 20); k.cyl('dark', 0.028, 0.012, 0, -0.15, -0.225, 'z', 20); const g = new THREE.ConeGeometry(0.026, 0.06, 20); g.rotateX(-Math.PI / 2); k.geo('steel', g, 0, -0.15, -0.27); for (const s of [-1, 1]) k.box('dark', 0.0025, 0.0025, 0.13, s * 0.013, -0.137, -0.29, { ry: s * 0.1 }); rig.add(k.build(w.mats)); rig.traverse((o) => { o.castShadow = false; }); } cam.add(rig);
  shadowRig = new THREE.Group(); { const k = new Kit(); k.box('dark', 0.08, 0.06, 0.2, 0, 0, 0); for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { k.box('dark', 0.02, 0.01, 0.17, x * 0.055, 0, z * 0.055, { ry: x * z * 0.785 }); k.box('dark', 0.17, 0.004, 0.02, x * 0.105, 0.025, z * 0.105, { ry: x }); } const g = k.build(w.mats), inv = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = inv; }); shadowRig.add(g); } w.scene.add(shadowRig);
  world = w; worldQ = key;
  if (!post) post = new Post(renderer, w.scene, cam, QUALITY[settings.quality].samples); else { post.setScene(w.scene); post.setSamples(QUALITY[settings.quality].samples); }
  post.u.exposure.value = w.exposure; apply(); fit(); prog(0.97, 'Compiling shaders'); await renderer.compileAsync(w.scene, cam).catch(() => undefined); prog(1, 'Ready');
}
async function start(m: MissionDef, sky: SkyId) {
  if (busy) return; busy = true; snd.start(); paused = false;
  try { game?.dispose(); game = null; await loadWorld(m.map, sky, m.name); game = new Game(world!, fx, snd, m, settings.tune); game.infinite = settings.infinite; game.onPhase = phase; phase('pick'); } catch (e) { console.error(e); ui.error(e instanceof Error ? e.message : String(e)); } finally { busy = false; last = performance.now(); }
}
function phase(p: Phase) { if (!game) return; if (p === 'pick') ui.pick(game); else if (p === 'fly') { ui.hide(); (document.activeElement as HTMLElement | null)?.blur(); } else if (p === 'review') ui.review(game); else if (p === 'over') ui.over(game); else ui.hide(); }

const toggleArm = (c: Controls) => game?.tryArm(c, !game.drone.armed);
let ctl: Controls = input.read(0);
input.on('key', (k) => {
  if (k === 'Escape' && game && game.phase !== 'over') { if (paused) { if (ui.screen === 'pause') { paused = false; ui.hide(); phase(game.phase); } } else { paused = true; ui.pause(); } return; }
  if (!game || paused) return;
  if (game.phase === 'pick') { if (k === 'Digit1' || k === 'Digit2') { ui.pickSel = k === 'Digit1' ? 'strike' : 'dropper'; ui.pick(game); } if (k === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) { snd.start(); modeSet = false; game.launch(ui.pickSel); } return; }
  if (game.phase === 'review' && k === 'Enter' && game.phaseT > 0.4 && !(document.activeElement instanceof HTMLButtonElement)) { game.next(); return; }
  if (game.phase !== 'fly') return;
  if (k === 'Enter' && game.phaseT > 0.25) toggleArm(ctl); if (k === 'Space') game.fire(); if (k === 'KeyC') game.camMode = game.camMode === 'nose' ? 'belly' : 'nose';
  if (k === 'KeyM') { mode = mode === 'assist' ? 'angle' : mode === 'angle' ? 'acro' : 'assist'; modeSet = true; } if (k === 'KeyR') { if (game.type === 'strike') game.drone.crashed = true; else { game.drone.crashed = true; game.drone.armed = false; } }
});

function drive(c: Controls) {
  if (!game || game.phase !== 'fly') return;
  for (const e of c.events) { if (e.name === 'arm') { if (e.momentary) { if (e.on) toggleArm(c); } else game.tryArm(c, e.on); } if (e.name === 'fire' && e.on) game.fire(); if (e.name === 'camera' && (e.on || !e.momentary)) game.camMode = game.camMode === 'nose' ? 'belly' : 'nose'; if (e.name === 'mode') { if (e.momentary) { if (e.on) { mode = mode === 'assist' ? 'angle' : mode === 'angle' ? 'acro' : 'assist'; modeSet = true; } } else { mode = e.on ? 'angle' : 'acro'; modeSet = true; } } }
  // Self-centring throttles need altitude hold; a real radio defaults to acro or its mode switch.
  if (!modeSet) mode = c.centering ? 'assist' : c.switches.mode ? 'angle' : 'acro'; game.drone.mode = mode;
}

const look = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), eye = new THREE.Vector3();
function camera(dt: number) {
  const w = world!, u = post.u; let sig = 1, dead = 0, fov = 62, jello = 0; lens = 0.05; rig.visible = false;
  if (game && (game.phase === 'fly' || game.phase === 'lost')) {
    const d = game.drone, a = game.type === 'dropper' ? settings.tilt.dropper : settings.tilt.strike; fov = settings.fov; lens = 0.16; cam.position.set(...d.p); qa.set(...d.q);
    const vib = (Math.max(...d.om) - Math.min(...d.om)) / 3000 + (1 - Math.min(...d.eff)) * 1.2 + d.vrs * 0.5; jello = Math.min(2, vib);
    if (game.camMode === 'belly') { const R = d.matrix(), h = Math.atan2(-R[2], -R[8]); cam.up.set(Math.sin(h), 0, Math.cos(h)); cam.position.y -= 0.16; cam.lookAt(cam.position.x, cam.position.y - 1, cam.position.z); cam.up.set(0, 1, 0); fov = 70; lens = 0.08; }
    else { cam.quaternion.copy(qa).multiply(qb.setFromAxisAngle(X, a * Math.PI / 180)); eye.set(0, 0.035, -0.06).applyQuaternion(qa); cam.position.add(eye); rig.visible = game.type === 'strike' && game.phase === 'fly'; }
    shadowRig.position.set(...d.p); shadowRig.quaternion.copy(qa); shadowRig.scale.setScalar(d.air.wheelbase / 0.3); shadowRig.visible = game.phase === 'fly'; sig = game.video; if (game.phase === 'lost') dead = 1; else if (d.crashed) dead = Math.min(1, game.phaseT);
  } else {
    shadowRig.visible = false; const h = w.home; let t: [number, number, number], r: number, y: number, a: number;
    if (game && game.phase === 'review') { t = game.reviewAt; r = 24 + game.phaseT * 1.5; y = 10; a = game.reviewAt[0] + game.phaseT * 0.12; } else if (game) { t = [h[0], h[1] + 0.4, h[2]]; r = 7.5; y = 2.6; a = 0.5 + Math.sin(clock * 0.1) * 0.35; } else { t = [0, w.ground(0, 0) + 6, 0]; r = 190; y = 42; a = clock * 0.018 + 0.7; }
    cam.position.set(t[0] + Math.sin(a) * r, 0, t[2] + Math.cos(a) * r); cam.position.y = Math.max(t[1] + y, w.ground(cam.position.x, cam.position.z) + 2); cam.lookAt(t[0], t[1] + (game && game.phase !== 'review' ? 0.6 : 0), t[2]); if (!game) { cam.setViewOffset(innerWidth, innerHeight, innerWidth > 900 ? -210 : 0, 0, innerWidth, innerHeight); }
  }
  if (game && cam.view?.enabled) cam.clearViewOffset(); if (fx.shake > 0.01) { cam.rotateX((Math.random() - 0.5) * fx.shake * 0.06); cam.rotateZ((Math.random() - 0.5) * fx.shake * 0.06); }
  if (cam.fov !== fov) { cam.fov = fov; } cam.updateProjectionMatrix(); cam.updateMatrixWorld(); cam.getWorldDirection(look); u.lens.value = lens; u.sig.value = sig; u.dead.value = dead; u.jello.value = jello; post.setStyle(game && (game.phase === 'fly' || game.phase === 'lost') ? settings.feed : 'clean'); void dt;
}

let frames = 0, acc = 0;
function frame(now: number) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; if (busy || !world || !post) return; const dt = Math.min(0.05, Math.max(0, raw)); clock += paused ? 0 : dt;
  if (game && !paused && game.phase === 'fly') { ctl = input.read(dt); drive(ctl); } ui.tick();
  if (game && !paused) game.update(dt, ctl, cam.position); else if (!game) fx.update(dt, cam.position);
  const g = game; snd.update(g && !paused && g.phase === 'fly' ? g.drone : null, g && !paused && g.phase === 'fly' ? 1 - g.video : g?.phase === 'lost' ? 1 : 0); if (g && !paused && g.phase === 'fly' && g.drone.armed && (g.drone.vbat / g.drone.air.cells < 3.4 || g.link < 0.4)) snd.warn(now / 1000, 0.7);
  camera(dt); world.update(clock, cam.position, look); post.render(clock, dt);
  if (g) osd.draw(g, cam, lens, settings, mode, [], now / 1000, ctl.source === 'radio' && input.hasSwitch('arm')); else osd.clear();
  // Hold frame rate by trading resolution, checked every couple of seconds
  if (raw < 0.25) { acc += raw; frames++; } if (acc > 2) { const ms = acc / frames * 1000; api.fps = Math.round(1000 / ms); acc = frames = 0; const s = ms > 21 && scale > 0.6 ? scale - 0.1 : ms < 13.5 && scale < 1 ? scale + 0.1 : scale; if (s !== scale && ++slow > 1) { slow = 0; scale = Math.min(1, s); fit(); } else if (s === scale) slow = 0; }
}
/** Handles for automated playtests and console tinkering. */
const api = { fps: 0, get game() { return game; }, get world() { return world; }, get cam() { return cam; }, get mode() { return mode; }, get scale() { return scale; }, get gpu() { return { ...renderer.info.memory, programs: renderer.info.programs?.length }; }, input, settings, start: (id: string, sky?: SkyId) => { const m = MISSIONS.find((x) => x.id === id)!; return start(m, sky ?? m.sky); }, step: (s: number) => { for (let i = 0; i < s * 60; i++) { ctl = input.read(1 / 60); drive(ctl); game?.update(1 / 60, ctl, cam.position); } } };
(window as unknown as { lastMile: typeof api }).lastMile = api;

try {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping; document.getElementById('view')!.append(renderer.domElement);
  addEventListener('resize', fit); await loadWorld('lowlands', 'day', 'Last Mile'); ui.menu(); requestAnimationFrame(frame);
} catch (e) { console.error(e); ui.error(e instanceof Error ? e.message : 'This browser could not start WebGL 2. Try a recent version of Chrome, Edge or Safari.'); }
