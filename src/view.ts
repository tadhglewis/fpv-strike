// Developer viewer: /view.html?map=lowlands&sky=day  then window.look(x,y,z, tx,ty,tz)
import * as THREE from 'three';
import { World } from './world'; import { Post } from './post'; import { makeVehicle, type VehicleKind } from './vehicles';
const q = new URLSearchParams(location.search), r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); document.body.append(r.domElement);
r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.info.autoReset = false; r.toneMapping = THREE.NoToneMapping;
const w = new World(q.get('map') ?? 'lowlands', (q.get('sky') ?? 'day') as 'day', { albedo: 1024, shadow: 4096, grass: 60000 }), cam = new THREE.PerspectiveCamera(75, 1, 0.05, 9000);
const t0 = performance.now(); await w.load(r, (f, s) => console.info('load', f, s, Math.round(performance.now() - t0))); console.info('loaded', Math.round(performance.now() - t0));
const post = new Post(r, w.scene, cam, 4); post.u.exposure.value = w.exposure; post.u.lens.value = 0.1; const fit = () => { r.setPixelRatio(1); r.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); post.resize(innerWidth, innerHeight, 1); }; fit(); addEventListener('resize', fit);
const [hx, hy, hz] = w.home, G = window as unknown as Record<string, unknown>;
(['tank', 'apc', 'truck', 'jammer', 'howitzer', 'ammo', 'tank', 'truck'] as VehicleKind[]).forEach((k, i) => { const v = makeVehicle(k, w.mats, i > 5 ? 1 : 0), x = hx - 22 + i * 6.5, z = hz - 26; v.group.position.set(x, w.ground(x, z), z); v.group.rotation.y = 2.5; w.scene.add(v.group); });
G.look = (x: number, y: number, z: number, a: number, b: number, c: number) => { cam.position.set(x, y + w.ground(x, z), z); cam.lookAt(a, b + w.ground(a, c), c); }; (G.look as (...n: number[]) => void)(hx, 4, hz + 14, hx, 1, hz - 26);
G.w = w; G.post = post; G.r = r; let n = 0, last = performance.now(); const d = new THREE.Vector3();
const frame = (t: number) => { cam.getWorldDirection(d); w.update(t / 1000, cam.position, d); r.info.reset(); post.render(t / 1000, 0.016); if (++n % 60 === 0) { G.fps = Math.round(60000 / (t - last)); last = t; G.info = { ...r.info.render }; } requestAnimationFrame(frame); }; requestAnimationFrame(frame); void hy; G.ready = true;
