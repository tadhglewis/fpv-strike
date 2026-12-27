import * as THREE from 'three';
import { NightLights } from './night';
import { Drone, DT, type AirframeId, type Impact, type Tune, type Vec3 } from './physics';
import type { Controls } from './input';
import type { World } from './world';
import type { Effects } from './effects';
import type { Sound } from './audio';
import type { MissionDef } from './missions';
import type { VehicleKind } from './vehicles';
import { Unit } from './unit';
import { Soldier } from './soldier';
import { Combat, type By } from './combat';
import { Kit, rayBox } from './kit';
import { munition } from './drone-model';
import { clamp, lerp, rng, smooth } from './noise';
import { Director, type Mark } from './objectives';
import { Reaper, STORES, storeModel, type Store } from './reaper';
import { Warthog } from './warthog';
import { Flying, type CourseResult } from './flying';
import { Guide, PROLOGUE } from './prologue';


/** Munitions a dropper carries */
export const LOAD = 6;
export type Craft = 'strike' | 'dropper' | 'reaper' | 'warthog' | 'freestyle';

const VALUE: Record<VehicleKind | 'carrier', number> = { tank: 500, apc: 350, truck: 150, jammer: 400, howitzer: 300, fueltank: 250, ammo: 200, heli: 1000, flak: 450, rockets: 600, carrier: 400 };
/** What one burst from the Warthog's gun takes off a vehicle, 1 being all of it */
const BITE: Record<VehicleKind | 'carrier', number> = { tank: 0.024, apc: 0.05, truck: 0.09, jammer: 0.09, howitzer: 0.06, fueltank: 0.07, ammo: 0.09, heli: 0.08, flak: 0.08, rockets: 0.09, carrier: 0.045 };
const dist3 = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export interface Bomb { p: Vec3; v: Vec3; mesh: THREE.Object3D; supply?: boolean }
export type Phase = 'pick' | 'fly' | 'lost' | 'review' | 'over';
export interface Result { win: boolean; score: number; time: number; used: number; kills: number; text: string; /** Set after a timed course */ course?: CourseResult }
export interface Note { text: string; t: number; bad?: boolean }

export class Game {
  combat: Combat; phase: Phase = 'pick'; drone: Drone; units: Unit[] = []; squad: Soldier[] = []; stock: Record<Craft, number>; reaper: Reaper | null = null; /** The attack plane, while it is being flown */ hog: Warthog | null = null; bombs: Bomb[] = []; bombsLeft = 0; notes: Note[] = []; score = 0; kills = 0; used = 0; time = 0; /** Seconds since the first launch: the battle does not wait while another drone is chosen, so neither does the medal clock */ clock = 0; flightT = 0;
  link = 1; video = 1; jam = 0; private lostT = 0; phaseT = 0; private simAcc = 0; reviewAt: Vec3 = [0, 0, 0]; reviewText = ''; camMode: 'nose' | 'belly' = 'nose'; private rearm = 0; result: Result | null = null; onPhase: (p: Phase) => void = () => {}; private r = rng(4242); carried: THREE.Object3D[] = []; private secondary: { t: number; f: () => void }[] = []; infinite = false; private prevP: Vec3 = [0, 0, 0]; alpha = 0; director: Director | null = null; private reserve: Unit[] = []; private reserveMen: Soldier[] = []; private parcels: THREE.Object3D[] = []; private chopT = 0; type: Craft = 'strike'; armedAt = 0;
  /** Headlights and firelight, only after dark */ private lights: NightLights | null = null;
  constructor(public w: World, public fx: Effects, public snd: Sound, public mission: MissionDef, public tune: Tune) {
    w.setOut(mission.pad ?? null); if (w.gain > 1) { this.lights = new NightLights(w.ground); w.scene.add(this.lights.group); }
    this.stock = { reaper: 0, warthog: 0, freestyle: 0, ...mission.drones }; this.drone = new Drone('strike', tune, { groundHeight: (x, z) => w.floor(x, z, this.drone?.p[1] ?? 0), collide: w.collide, wind: w.wind, gust: w.gust });
    for (const u of mission.units) { const x = new Unit({ ...u, route: u.route && { ...u.route } }, w); if (mission.practice) x.crew = 0; /* derelicts */ x.onCrash = () => this.crashed(x); if (u.wait) { x.group.visible = false; this.reserve.push(x); } else this.units.push(x); }
    for (const s of mission.squads) for (let i = 0; i < s.n; i++) { const m = new Soldier(w, s, this.r); if (s.wait) { m.root.visible = false; this.reserveMen.push(m); } else this.squad.push(m); }
    if (mission.shuffle) { const c = [...this.units, ...this.reserve].filter((u) => u.def.tag === mission.shuffle); c[Math.floor(Math.random() * c.length)].real = true; }
    w.dynamic = []; this.combat = new Combat(this); if (mission.stages) this.director = new Director(this, mission.stages); if (mission.drones.freestyle) this.flying = new Flying(this); if (mission === PROLOGUE) this.guide = new Guide(this); this.syncBoxes();
    const x = w.destruction; if (x) { x.onDust = (p, k) => fx.rubble(p, k); x.onFall = (at, volume, id) => this.collapsed(at, volume, x.site(id)!.r, (p) => x.within(id, p)); } const c = w.city; if (c) { c.onFall = (at, volume, r, within, o) => this.collapsed(at, volume, r, within, o); c.onCloud = (p, v, k) => fx.cloud(p, v, k); c.onBurn = (p, k) => fx.burn(p[0], p[1], p[2], k, 0.7, 40); }
  }
  /** Bring on everything a stage was keeping back under this tag. */
  reveal(tag: string) { this.reserve = this.reserve.filter((u) => { if (u.def.tag !== tag) return true; u.group.visible = true; this.units.push(u); return false; }); this.reserveMen = this.reserveMen.filter((s) => { if (s.squad.tag !== tag) return true; s.root.visible = true; this.squad.push(s); return false; }); this.syncBoxes(); }
  private crashed(u: Unit) { const p = u.centre; this.say('Helicopter is down'); this.blast([p[0], this.w.ground(p[0], p[2]) + 1, p[2]], 22, 13, u, this.combat.byOf(u)); this.fx.burn(p[0], p[1] + 0.4, p[2], 3, 0.9); this.w.terrain.addScorch(p[0], p[2], 13); this.syncBoxes(); }
  /** The flying side: set when the mission is flown with the freestyle quad */ flying: Flying | null = null;
  /** The first flight: set when that is the mission */ guide: Guide | null = null;
  /** The race being flown, and the freestyle score, for the HUD */ get course() { return this.flying?.run ?? null; } get style() { return this.flying?.style ?? null; }
  get marks(): Mark[] { if (this.flying) return this.flying.marks(); if (this.guide) return this.guide.marks(); return this.director ? this.director.marks() : [...this.units.filter((u) => !u.out && u.def.primary).map((u) => ({ p: u.centre, n: u.name, r: u.model.radius })), ...this.squad.filter((x) => !x.out && x.squad.primary).map((x) => ({ p: x.chest, n: '', r: 0.8 }))]; }
  private syncBoxes() { this.w.dynamic = this.units.flatMap((u) => u.boxes); }
  say(text: string, bad = false) { this.notes.push({ text, t: this.time, bad }); if (this.notes.length > 5) this.notes.shift(); }
  private set(p: Phase) { this.phase = p; this.phaseT = 0; this.onPhase(p); }
  get primaries() { const u = this.units.filter((x) => x.def.primary), s = this.squad.filter((x) => x.squad.primary); return { total: u.length + s.length, left: u.filter((x) => !x.out).length + s.filter((x) => !x.out).length }; }

  get spare() { return this.stock.strike + this.stock.dropper + this.stock.reaper + this.stock.warthog + this.stock.freestyle; }
  launch(type: Craft) {
    if (this.stock[type] <= 0) return; this.type = type; this.down = ''; this.struck = 0; this.dropShots(); this.reaper = this.hog = null;
    const m = this.marks.filter((x) => !x.friend), c: Vec3 = m.length ? [m.reduce((s, x) => s + x.p[0], 0) / m.length, 0, m.reduce((s, x) => s + x.p[2], 0) / m.length] : [0, 0, 0];
    if (type === 'warthog') { const H = this.hog = new Warthog(this.w, c, this.w.home), d = this.drone; d.reset([...H.p]); d.onGround = false; d.armed = true; this.link = this.video = 1; this.jam = 0; this.flightT = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.director?.launched(); this.set('fly'); return; }
    if (type === 'reaper') { this.reaper = new Reaper(this.w, c); this.drone.reset([...this.reaper.p]); this.drone.onGround = false; this.link = this.video = 1; this.jam = 0; this.flightT = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.director?.launched(); this.set('fly'); return; }
    if (this.flying) { this.drone.setAirframe('freestyle'); this.type = 'freestyle'; this.camMode = 'nose'; this.flightT = 0; this.director?.launched(); this.flying.reset(); this.set('fly'); return; }
    if (type === 'freestyle') return; const h = this.w.home; this.drone.setAirframe(type); this.drone.reset([h[0], h[1] + 0.045 + (this.drone.air.feet ?? 0.045), h[2]], this.w.heading); this.w.gather(h[0], h[2]);
    this.bombsLeft = type === 'dropper' ? LOAD : 0; this.camMode = 'nose'; this.link = this.video = 1; this.lostT = 0; this.flightT = 0; this.rearm = 0; if (!this.mission.practice) this.stock[type]--; this.used++; this.director?.launched(); this.set('fly');
  }
  tryArm(c: Controls, on = true): void {
    const d = this.drone; if (this.phase !== 'fly' || this.reaper || this.hog) return; if (!on) { d.armed = false; return; } if (d.armed || d.crashed) return;
    if (!c.centering && c.throttle > 0.08) { this.say('Throttle must be down to arm', true); return; } d.armed = true; this.armedAt = this.time; this.snd.beep(1500, 0.08); 
  }
  /** Strike: detonate by hand. Dropper: release one munition. */
  fire(bomb = false) {
    if (this.flying || this.hog /* its gun fires for as long as the trigger is held, see flyHog */) return;
    if (this.reaper && this.phase === 'fly') { this.release(bomb ? 'gbu' : 'agm'); return; }
    const d = this.drone; if (this.phase !== 'fly' || d.crashed || bomb) return;
    if (this.type === 'strike') { if (d.armed && this.flightT > 1) this.detonate(null); return; }
    if (this.bombsLeft <= 0) { this.say('No munitions left. Land on the pad to rearm', true); return; }
    this.bombsLeft--; const supply = !!this.director?.supply, k = new Kit(); if (supply) { k.box('wrap', 0.2, 0.15, 0.26, 0, 0, 0); k.box('white', 0.205, 0.155, 0.04, 0, 0, 0); k.box('white', 0.04, 0.155, 0.265, 0, 0, 0); } else { k.base.makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(1.25, 1.25, 1.25)); munition(k, 0, 0, 0); }
    const mesh = k.build(this.w.mats), R = d.matrix(), p: Vec3 = [d.p[0] - R[1] * 0.22, d.p[1] - R[4] * 0.22, d.p[2] - R[7] * 0.22]; this.w.scene.add(mesh); this.bombs.push({ p, v: [d.v[0] - R[1] * 0.4, d.v[1] - R[4] * 0.4, d.v[2] - R[7] * 0.4], mesh, supply }); d.setPayload(this.bombsLeft / LOAD); this.snd.click();
  }
  private release(kind: Store) {
    const R = this.reaper!; if (R.cool > 0) return; if (R.left[kind] <= 0) { this.say(kind === 'agm' ? 'No Hellfires left' : 'No bombs left', true); return; }
    R.left[kind]--; R.cool = 1.1; const mesh = storeModel(this.w.mats, kind); this.w.scene.add(mesh); const v = R.v; R.shots.push({ kind, p: [R.p[0], R.p[1] - 1.2, R.p[2]], v: [v[0], -2, v[2]], t: 0, mesh, to: R.lock && !R.lock.out ? R.lock : null }); this.say(kind === 'agm' ? 'Rifle' : 'Bomb away'); this.snd.click(); if (kind === 'agm') this.snd.hellfire();
  }
  private dropShots() { this.reaper?.shots.forEach((s) => this.w.scene.remove(s.mesh)); if (this.reaper) this.reaper.shots = []; }
  /** Send the Warthog home, or be done with it. */
  leaveHog(text = 'Warthog is heading home') { const H = this.hog; if (!H || this.phase !== 'fly') return; this.reviewAt = H.mark ? [...H.mark] : [H.p[0], this.w.ground(H.p[0], H.p[2]), H.p[2]]; this.reviewText = text; this.hog = null; this.drone.armed = false; this.set('review'); }
  /** Send the Reaper home. */
  leave(text = 'Reaper is heading home') { const R = this.reaper; if (!R || this.phase !== 'fly') return; if (this.mission.free) { this.dropShots(); this.end(true); return; } this.reviewAt = [...R.aim]; this.reviewText = text; this.dropShots(); this.reaper = null; this.set('review'); }
  /** Most vehicles the player has knocked out with one shot, and buildings that have come down */ burst = 0; felled = 0; private run = 0; private runAt = -9;
  private refill = { agm: 0, gbu: 0 }; private flak = 0; private shell = 2;
  /** Tracers climbing towards the aircraft and shells falling on the village. Neither does any harm. */
  private chaos(dt: number) {
    const R = this.reaper, z = this.mission.shelling; if (!z || !this.director?.live || !this.units.some((u) => u.alive && !u.def.friend)) return;
    if (R && (this.flak -= dt) < 0) { this.flak = 0.12 + this.r() * 0.3; const g = this.units.filter((u) => !u.out && !u.def.friend && !u.falling && u.def.kind !== 'flak' && Math.hypot(u.pos[0] - R.aim[0], u.pos[2] - R.aim[2]) < Math.max(60, R.width)), u = g[Math.floor(this.r() * g.length)]; if (u) { const a: Vec3 = [u.pos[0], u.pos[1] + u.model.height + 0.3, u.pos[2]], D = dist3(a, R.p); for (let i = 0; i < 4; i++) { const e = () => (this.r() - 0.5) * 0.3, d: Vec3 = [(R.p[0] - a[0]) / D + e(), (R.p[1] - a[1]) / D + e(), (R.p[2] - a[2]) / D + e()]; this.fx.tracer([a[0] + d[0] * i * 9, a[1] + d[1] * i * 9, a[2] + d[2] * i * 9], d, 330); } } }
    if ((this.shell -= dt) < 0) { this.shell = 0.8 + this.r() * 2.4; const a = this.r() * 6.283, q = z.r * Math.sqrt(this.r()), x = z.x + Math.cos(a) * q, y = z.z + Math.sin(a) * q; if (!this.squad.some((s) => Math.hypot(s.pos[0] - x, s.pos[2] - y) < 14)) { const p: Vec3 = [x, this.w.ground(x, y), y]; this.fx.explode(p, 1.6 + this.r() * 2); this.snd.explosion(p, 1.5, 250); } }
  }
  private flyReaper(dt: number, c: Controls) {
    const R = this.reaper!, d = this.drone; if (this.mission.rearm) for (const k of ['agm', 'gbu'] as const) if (R.left[k] >= STORES[k].load) this.refill[k] = 0; else if ((this.refill[k] += dt) > (k === 'agm' ? 2.2 : this.mission.free ? 6 : 11)) { this.refill[k] = 0; R.left[k]++; this.snd.beep(1500, 0.05); } this.flightT += dt; R.update(dt, c, [...this.units, ...this.squad]); d.p = [...R.p]; d.v = R.v; d.om.fill(240);
    for (const s of [...R.shots]) {
      const a: Vec3 = [...s.p]; R.guide(s, dt); if (s.kind === 'agm' && s.t > 0.3 && s.t < 3.2) for (let i = 0; i < 3; i++) this.fx.trail([lerp(a[0], s.p[0], i / 3), lerp(a[1], s.p[1], i / 3), lerp(a[2], s.p[2], i / 3)]);
      const h = this.trace(a, s.p); if (!h && s.t < 25) continue; R.shots.splice(R.shots.indexOf(s), 1); this.w.scene.remove(s.mesh); if (!h) continue; this.run = 0; this.runAt = this.time; const k0 = this.kills, st = STORES[s.kind]; if (h.unit) this.damage(h.unit, 2, s.kind === 'agm' ? 'by a Hellfire' : 'by a direct hit'); this.blast(h.p, st.size, st.lethal, h.unit ?? null); if (this.kills > k0 + 1 || (this.kills > k0 && !h.unit)) this.say(`${this.kills - k0} hit`);
    }
    if (!this.mission.rearm && R.left.agm + R.left.gbu === 0 && !R.shots.length) { R.empty += dt; if (this.mission.practice || this.infinite) { if (R.empty > 3) { R.empty = 0; R.left = { agm: STORES.agm.load, gbu: STORES.gbu.load }; this.say('Rearmed'); this.snd.beep(1200, 0.15); } } else if (R.empty > 4) this.leave('Out of weapons. Reaper is heading home'); }
  }
  /** The strafing run: fly it, lay the gun, and follow every round down. */
  private flyHog(dt: number, c: Controls) {
    const P = this.hog!, d = this.drone, was: Vec3 = [...P.p], free = this.infinite || !!this.mission.practice; this.flightT += dt; P.update(dt, c, !!c.held); d.p = [...P.p]; d.v = P.v; this.w.gather(P.p[0], P.p[2]);
    if (this.w.grid.first(was, P.p)) { this.downHog('Flew into a building'); return; } P.settle(dt, [...this.units, ...this.squad.filter((s) => !s.yielded && !s.ride)], (t) => t instanceof Unit ? [-Math.sin(t.yaw) * t.speed, 0, -Math.cos(t.yaw) * t.speed] : [0, 0, 0]);
    const at = P.muzzle, far: Vec3 = [at[0] + P.line[0] * 900, at[1] + P.line[1] * 900, at[2] + P.line[2] * 900]; P.mark = this.meets(at, far)?.p ?? null;
    P.shoot(dt, this.r, free).forEach((s) => { const v: Vec3 = [s.v[0] / Warthog.MUZZLE, s.v[1] / Warthog.MUZZLE, s.v[2] / Warthog.MUZZLE]; this.fx.flash(s.p, v, 4); this.fx.tracer(s.p, v, P.mark ? dist3(s.p, P.mark) : 900, true, 5); }); if (P.firing) { this.fx.shake = Math.max(this.fx.shake, 0.14); this.combat.noise(P.p, 300, true); }
    for (const s of [...P.shells]) { const a: Vec3 = [...s.p]; s.t += dt; for (let i = 0; i < 3; i++) s.p[i] += s.v[i] * dt; const h = this.meets(a, s.p); if (!h && s.t < 2.2) continue; P.shells.splice(P.shells.indexOf(s), 1); if (h) this.shellLands(h); }
    if (P.hp < 0.4 && this.r() < dt * 24) this.fx.trail([P.p[0], P.p[1] + 1.2, P.p[2]], 0.9);
    if (this.mission.rearm && !P.firing && P.rounds < Warthog.ROUNDS) P.rounds = Math.min(Warthog.ROUNDS, P.rounds + dt * 30); else if (P.rounds <= 0 && !P.shells.length && (P.empty += dt) > 3) this.leaveHog('Out of rounds. Warthog is heading home');
  }
  /** The first thing on a straight line, however long: a vehicle, a building or the ground */
  private meets(a: Vec3, b: Vec3): { p: Vec3; unit?: Unit; part?: string } | null {
    let t = 2, unit: Unit | undefined, part: string | undefined; const at = (k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)], under = (k: number) => { const p = at(k); return p[1] < this.w.ground(p[0], p[2]); };
    const n = Math.ceil(dist3(a, b) / 6); for (let i = 1; i <= n; i++) if (under(i / n)) { let lo = (i - 1) / n, hi = i / n; for (let j = 0; j < 5; j++) { const k = (lo + hi) / 2; if (under(k)) hi = k; else lo = k; } t = hi; break; }
    const h = this.w.grid.first(a, t <= 1 ? at(t) : b); if (h) { t = t <= 1 ? h.t * t : h.t; part = h.box.what; } for (const u of this.units) for (const x of u.boxes) { const q = rayBox(x, a, b); if (q !== null && q < t) { t = q; unit = u; part = x.what; } }
    if (t > 1) return null; const p = at(t); return { p: part ? p : [p[0], this.w.ground(p[0], p[2]), p[2]], unit, part };
  }
  /** A burst from the gun strikes. Each round explodes: it chews through vehicles, throws men down, and knocks pieces out of walls. */
  shellLands({ p, unit: u, part }: { p: Vec3; unit?: Unit; part?: string }) {
    const l = this.hog?.line ?? [0, -1, 0]; this.fx.shell([p[0] - l[0] * 1.8, p[1] - l[1] * 1.8, p[2] - l[2] * 1.8] /* in front of what it hit, or the wall would hide it */, !part); this.snd.explosion(p, 0.8); this.combat.noise(p, 110); this.combat.shake(p, 11, 0.5, 'you');
    for (const s of [...this.squad]) { if (!s.alive || s.ride || this.time - s.born < 1.2) continue; const D = dist3(p, s.chest); if (D < 3.4 && this.r() < 0.75 - D * 0.15) this.fell(s, p, 2.6, this.r() < 0.7); else if (D < 12) s.alert = 8; }
    if (u) { this.fx.spark(p, 8); const front = u.def.kind === 'tank' && this.combat.along(u, this.drone.p) < -0.55; this.damage(u, BITE[u.def.kind] * (front ? 0.4 : 1), 'by the gun'); if (u.alive && this.r() < 0.035) u.wound(this.r() < 0.4 ? 'engine' : this.r() < 0.5 ? 'left' : 'right'); }
    else { if (!part && this.r() < 0.2) this.w.terrain.addScorch(p[0], p[2], 1.1); this.breaker = 'you'; this.w.damage(p, 0.9); } this.director?.struck('you', p);
  }
  /** Something got through to the Warthog, which takes a great deal of this. */
  private hogHit(k: number, by: string) { const P = this.hog!, was = P.hp; P.hp -= k; P.jolt = Math.min(1, P.jolt + k * 12); this.fx.spark(P.p, 6); this.snd.impact(P.p, 'metal', 2); if (P.hp <= 0) this.downHog(`Warthog shot down by ${by}`); else if (was > 0.4 && P.hp <= 0.4) this.say('Warthog badly hit. Turn away or send it home', true); }
  private downHog(text: string) { const p: Vec3 = [...this.hog!.p]; this.fx.explode(p, 8, false); this.snd.explosion(p, 8); this.fx.burn(p[0], this.w.ground(p[0], p[2]) + 0.4, p[2], 2, 0.8, 40); this.say(text, true); this.hog!.mark = p; this.leaveHog(text); }
  static bombStep(p: Vec3, v: Vec3, wind: Vec3, dt: number) { const ax = v[0] - wind[0], ay = v[1], az = v[2] - wind[2], s = Math.hypot(ax, ay, az), k = 0.5 * 1.225 * 0.42 * 0.0062 / 0.5 * s; v[0] -= ax * k * dt; v[1] -= (ay * k + 9.807) * dt; v[2] -= az * k * dt; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; }
  predict(): Vec3 { const d = this.drone, p: Vec3 = [...d.p], v: Vec3 = [...d.v]; for (let i = 0; i < 700; i++) { Game.bombStep(p, v, this.w.wind, 0.02); if (p[1] < this.w.ground(p[0], p[2])) break; } return p; }

  private trace(a: Vec3, b: Vec3): { p: Vec3; unit?: Unit; part?: string } | null { // swept point against everything solid
    let t = 2, unit: Unit | undefined, part: string | undefined; for (const u of this.units) for (const x of u.boxes) { const q = rayBox(x, a, b); if (q !== null && q < t) { t = q; unit = u; part = x.what; } }
    for (const x of this.w.grid.near(b[0], b[2], 1)) { if (x.what === 'wire') continue; const q = rayBox(x, a, b); if (q !== null && q < t) { t = q; unit = undefined; part = x.what; } }
    if (t <= 1) return { p: [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], unit, part }; const y = this.w.ground(b[0], b[2]); return b[1] < y ? { p: [b[0], y, b[2]] } : null;
  }

  /** Shaped-charge effect depends on where and how squarely it lands; blast handles everything nearby. */
  private strikeUnit(u: Unit, dir: Vec3, part: string | undefined, heavy: boolean) {
    const k = u.def.kind, l = Math.hypot(...dir) || 1, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), along = (dir[0] * fx + dir[2] * fz) / l, down = -dir[1] / l; let dmg = 1.2, why = '';
    if (k === 'tank') {
      if (part === 'cage') { dmg = 0.45; why = 'set off early by the roof cage'; }
      else if (down > 0.62) { dmg = heavy ? 1.2 : 0.62; why = 'through the roof'; }
      else if (along > 0.55) { dmg = 1.1; why = 'into the engine deck'; }
      else if (along < -0.55) { dmg = part === 'turret' ? 0.5 : 0.35; why = 'held by the frontal armour'; }
      else { dmg = Math.abs(along) < 0.42 ? 1.05 : 0.55; why = dmg > 1 ? 'square into the side' : 'glanced off the side'; }
      if (!heavy) dmg *= 0.75;
    } else if (k === 'heli') { why = part === 'tail' || part === 'boom' ? 'tail rotor gone' : part === 'engine' ? 'into the engines' : 'through the cabin'; } else if (k === 'carrier') { const bars = part === 'cage'; dmg = bars ? 0.35 : heavy ? 1.2 : down > 0.6 ? 0.85 : 0.6; why = bars ? 'set off early by the bar armour' : down > 0.6 ? 'through the roof' : 'through the hull'; } else if (k === 'apc') { dmg = heavy ? 1.2 : 0.7; why = down > 0.6 ? 'through the roof' : 'through the hull'; } else if (!heavy) dmg = k === 'fueltank' ? 0.55 : 1;
    this.damage(u, dmg, why); if (!u.out && dmg > 0.3) { const across = dir[0] * Math.cos(u.yaw) - dir[2] * Math.sin(u.yaw); if (part === 'engine' || (Math.abs(along) > 0.55 && down < 0.62)) u.wound('engine'); else if (Math.abs(across) / l > 0.3) u.wound(across > 0 ? 'left' : 'right'); }
  }
  /** A hit worth this share of a whole vehicle. `by` says whose doing it was: only the player's own hits score, and only his fill the review. */
  damage(u: Unit, dmg: number, why = '', by: By = 'you', from?: ArrayLike<number>) {
    if (!u.alive || dmg <= 0) return; const C = this.combat, mine = by === 'you', name = u.name, was = u.hp; if (mine && !u.out) C.hurt(u, by, from ?? (this.reaper ? undefined : this.drone.p)); u.hp -= dmg;
    if (u.hp <= 0) {
      const ours = !!u.def.friend, aboard = u.troops, before = C.freed, left = u.out; u.kill(this.fx); C.noise(u.pos, 260); const text = `${name} ${u.def.fly ? 'hit' : ours ? 'lost' : 'destroyed'}${why ? ', ' + why : ''}`; if (C.settle(u)) { this.credit(u); if (!ours) { const n = Math.max(0, aboard - (C.freed - before)); this.kills += n; this.score += 40 * n; } }
      if (mine) { this.reviewText = text; this.say(text, ours); } else if (!left) this.say(ours ? `${name} lost` : `Our side knocked out a ${name.toLowerCase()}`, ours); if (u.def.fly) { this.syncBoxes(); return; }
      if (this.mission.free && (u.def.kind === 'ammo' || u.def.kind === 'fueltank' || (u.def.kind === 'truck' && u.def.variant))) { const c = u.centre; this.secondary.push({ t: 0.25 + this.r() * 0.3, f: () => this.blast([c[0], c[1], c[2]], 20, 30, null, by) }); this.syncBoxes(); return; }
      const c = u.centre, k = u.def.kind, size = k === 'fueltank' ? 34 : k === 'ammo' ? 16 : k === 'tank' ? 9 : k === 'truck' && u.def.variant ? 12 : 4; this.secondary.push({ t: k === 'tank' ? 0.35 : 0.12, f: () => this.blast([c[0], c[1], c[2]], size, k === 'fueltank' ? 17 : k === 'ammo' ? 13 : 6, null, by) }); if (k === 'ammo') for (let i = 0; i < 9; i++) this.secondary.push({ t: 0.6 + this.r() * 5, f: () => { const p: Vec3 = [c[0] + (this.r() - 0.5) * 7, c[1], c[2] + (this.r() - 0.5) * 7]; this.fx.explode(p, 1.2); this.snd.explosion(p, 1.2); } }); }
    else { if (mine) { this.reviewText = `${name} damaged${why ? ', ' + why : ''}`; if (!this.hog || !this.notes.some((n) => n.text === this.reviewText && this.time - n.t < 4)) this.say(this.reviewText, true); } if (Math.floor(was * 3) !== Math.floor(u.hp * 3) || dmg > 0.2) this.fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25, u.group); }
    this.syncBoxes();
  }
  private credit(u: Unit) { const ours = !!u.def.friend; this.score += VALUE[u.def.kind] * (ours ? -1 : 1); if (ours) return; this.kills++; if (this.time - this.runAt < 4) this.burst = Math.max(this.burst, ++this.run); }
  /** Its crew has left it, so it is out of the fight without burning. Called once by combat. */
  abandoned(u: Unit, mine: boolean) { if (!u.alive) return; if (mine) { this.credit(u); this.reviewText = `${u.name} abandoned by its crew`; } this.say(`${u.name} abandoned`, !!u.def.friend); }
  ear(p: ArrayLike<number>) { return this.reaper ? 130 : this.phase === 'fly' ? dist3(p, this.drone.p) : 60; }
  /** A man caught by something the player set off, or by a shell. Nobody scores for one who was already down. */
  private fell(s: Soldier, p: Vec3, push: number, dead = true, by: By = 'you') { const was = s.out; if (by !== 'you') { this.combat.fall(s, p, by, push); return; } s.hit(p, push, dead); if (was) return; if (s.yielded || (this.combat.over && !s.squad.friend)) { this.score -= 200; this.say('They had given up, -200', true); } else if (s.squad.friend) { this.score -= 200; this.say('You hit your own people', true); } else { this.score += 40; this.kills++; } }
  /** What shot this drone down, for the screen after it, and how often flak or a machine gun has hit it */ down = ''; private struck = 0;
  /** Flak, or a heavy machine gun, found the drone, `miss` metres off. */
  flakHit(miss: number, gun = false) { if (this.hog) { this.hogHit(gun ? 0.02 : 0.05, gun ? 'a machine gun' : 'flak'); return; } const d = this.drone, i = Math.floor(this.r() * d.n), hurt = this.struck++ > 0; /* the first hit always leaves something to fly on with */ this.fx.spark(d.p, 12); this.snd.impact(d.p, 'metal', 3); if (hurt && (miss < 0.2 || this.r() < 0.4)) { d.crashed = true; d.armed = false; this.say(this.down = gun ? 'Shot down by a machine gun' : 'Shot down by flak', true); return; } d.eff[i] *= 0.6 + this.r() * 0.2; d.w[0] += (this.r() - 0.5) * 9; d.w[2] += (this.r() - 0.5) * 9; this.say(`${gun ? 'Machine gun' : 'Flak'} hit. Motor losing thrust`, true); }
  /** Flak found the Reaper. */
  reaperHit(k: number) { const R = this.reaper; if (!R || this.phase !== 'fly') return; const was = R.hp; R.hp -= k; R.jolt = 1; this.snd.impact(R.p, 'metal', 3); this.snd.flakBurst(R.p, true); if (R.hp <= 0 && this.mission.free) { R.hp = 1; this.say('Reaper shot down. The next one is already here', true); } else if (R.hp <= 0) { this.say('Reaper shot down', true); this.leave('Reaper shot down'); } else if (was > 0.35 && R.hp <= 0.35) this.say('Reaper badly hit. One more pass could finish it', true); }
  /** Whose blast was the last one */ private breaker: By = 'you';
  /** A building is coming down, with whoever is inside. */
  private collapsed(at: Vec3, volume: number, wide: number, within: (p: ArrayLike<number>) => boolean, o: { count: boolean; after: number } = { count: true, after: 0.5 }) {
    const by = this.breaker; this.fx.douse((p) => p[1] > at[1] + 3 && within(p)); if (o.count) this.felled++; this.snd.collapse(at, volume); this.fx.shake = Math.max(this.fx.shake, Math.min(0.6, volume / (this.ear(at) + 20))); const n = Math.min(26, 6 + volume * 0.25);
    for (let i = 0; i < n; i++) this.secondary.push({ t: 0.15 + this.r() * 1.1, f: () => { const a = this.r() * 6.283, q = Math.sqrt(this.r()) * wide * 0.7; this.fx.rubble([at[0] + Math.cos(a) * q, at[1] + 0.5 + this.r() * 2, at[2] + Math.sin(a) * q], 1.8); } });
    this.secondary.push({ t: o.after, f: () => { let k = 0; if (this.w.city) this.w.forest.fell([at[0], at[1] + 1, at[2]], wide * 0.8); for (const u of this.units) if (u.alive && within(u.centre)) this.damage(u, 2, 'under the rubble', by); for (const m of this.squad) if (m.alive && within(m.chest)) { this.fell(m, [m.pos[0], m.pos[1] + 3, m.pos[2]], 1, true, by); k++; } if (k) this.say(`${k} under the rubble`); } });
  }
  blast(p: Vec3, size: number, lethal: number, direct: Unit | null, by: By = 'you') {
    const g = this.w.ground(p[0], p[2]); this.fx.explode(p, size, p[1] - g < 2.5); this.snd.explosion(p, size); this.combat.noise(p, 90 + size * 22); if (by === 'you') this.combat.shake(p, lethal * 2.4, 0.7, by); if (p[1] - g < 2) this.w.terrain.addScorch(p[0], p[2], 1.3 + Math.sqrt(size) * 1.1); this.fx.shake = Math.max(this.fx.shake, Math.min(1, size * 3 / (this.ear(p) + 4)));
    for (const s of [...this.squad]) { if (!s.alive || this.time - s.born < 1.2) continue; const d = dist3(p, s.chest); if (d > lethal * 1.5) continue; const cover = this.w.terrain.clear([p[0], p[1] + 0.5, p[2]], s.chest) && !this.w.grid.blocked([p[0], p[1] + 0.3, p[2]], s.chest) ? 1 : 0.15; if (this.r() < cover * (1 - smooth(lethal * 0.55, lethal * 1.5, d))) { this.fell(s, p, 2.2 + 5 * size ** 0.3 / (1 + d * 0.5), d < lethal * 0.6 || this.r() < 0.5, by); } else s.alert = 8; }
    for (const u of this.units) { if (!u.alive || u === direct) continue; const d = Math.max(0, dist3(p, u.centre) - u.model.radius * 0.8); const k = u.def.kind, heavy = lethal >= 30, reach = heavy ? lethal : lethal * 0.45, soft = heavy ? 1.2 : k === 'tank' ? 0.12 : k === 'apc' ? 0.3 : (k as string) === 'carrier' ? 0.45 : 1; if (d < reach) { const h = soft * (1 - (d / reach) ** (heavy ? 4 : 1)) * Math.min(1.6, size / 2.2); if (h > 0.12) this.damage(u, by === 'you' ? h : h * 0.3, 'by the blast', by, p); } }
    const D = this.drone, dd = dist3(p, D.p); if (this.phase === 'fly' && !this.reaper && !this.hog && (by !== 'ours') && dd < lethal * 1.2) { const k = (1 - dd / (lethal * 1.2)) * 9; for (let i = 0; i < 3; i++) D.v[i] += (D.p[i] - p[i]) / (dd || 1) * k; D.w[0] += (this.r() - 0.5) * k * 2; D.w[2] += (this.r() - 0.5) * k * 2; if (dd < lethal * 0.5) { D.crashed = true; D.armed = false; } }
    this.breaker = by; if (size >= 0.85 /* a hand grenade does nothing to a wall */) this.w.damage(p, size, by); this.director?.struck(by, p);
  }
  private detonate(hit: Impact | null) {
    const d = this.drone, box = hit?.ref as Unit | undefined, u = box instanceof Unit ? box : null, p: Vec3 = hit ? [...hit.p] : [...d.p], dir: Vec3 = [...this.preV]; d.armed = false; d.crashed = true; this.reviewText = ''; this.phaseEnd(p); if (u) this.strikeUnit(u, dir, hit?.what, true); this.blast(p, 3.2, 7.5, u); if (!this.reviewText) this.reviewText = this.kills > this.killsBefore ? `${this.kills - this.killsBefore} hit by the blast` : hit?.what === 'tree' ? 'Hit a tree' : hit?.what === 'pole' || hit?.what === 'mast' ? 'Hit a mast' : hit && hit.what !== 'ground' && !u ? 'Hit an obstacle' : this.down || 'Missed'; 
  }
  private killsBefore = 0; private preV: Vec3 = [0, 0, 0]; private pendingWhat = '';
  private phaseEnd(p: Vec3) { this.reviewAt = p; this.killsBefore = this.kills; this.set('lost'); }

  shootAt(s: Soldier) {
    const d = this.drone, a = s.muzzle(), D = dist3(a, d.p), sp = d.speed, n: Vec3 = [(d.p[0] - a[0]) / D, (d.p[1] - a[1]) / D, (d.p[2] - a[2]) / D], e = 0.012 + sp * 0.0016; const dir: Vec3 = [n[0] + (this.r() - 0.5) * e * 2, n[1] + (this.r() - 0.5) * e * 2, n[2] + (this.r() - 0.5) * e * 2]; this.fx.flash(a, dir, 0.7); this.fx.tracer(a, dir, D * 1.6); this.snd.gunfire(a, s.kit.type === 'gunner' ? 'mg' : 'rifle'); if (D < 60 && this.r() < 0.4) this.snd.nearMiss(d.p, 1 + this.r() * 3);
    if (this.hog) { if (this.r() < 0.05) this.hogHit(0.006, 'small arms'); return; }
    const pHit = 0.034 / (1 + (D / 32) ** 2) / (1 + (sp / 9) ** 2); if (this.r() < pHit) { const i = Math.floor(this.r() * d.n); d.eff[i] *= 0.55 + this.r() * 0.3; this.fx.spark(d.p); this.say('Hit by small arms. Motor losing thrust', true); this.snd.click(); if (this.r() < 0.2) { d.crashed = true; d.armed = false; this.down = 'Shot down by small arms'; } }
  }

  update(dt: number, c: Controls, cam: THREE.Vector3) { this.lights?.update(dt, this.units, this.fx.burning, [cam.x, cam.y, cam.z]);
    this.time += dt; this.phaseT += dt; if (this.phase !== 'pick' || this.director?.live) this.clock += dt; const d = this.drone; if (this.reaper) this.snd.listen(this.reaper.p, 'station'); else this.snd.listen(d.p, this.phase === 'fly' ? 'air' : 'ground');
    this.chaos(dt); if (this.phase === 'fly' && this.reaper) this.flyReaper(dt, c); else if (this.phase === 'fly' && this.hog) this.flyHog(dt, c);
    else if (this.phase === 'fly') {
      Object.assign(d.rc, { roll: c.roll, pitch: c.pitch, yaw: c.yaw, throttle: c.throttle });
      if (this.link < 0.04) Object.assign(d.rc, { roll: 0, pitch: 0, yaw: 0 }); this.w.gather(d.p[0], d.p[2]); if (this.infinite || this.mission.practice) d.soc = Math.max(d.soc, 0.75);
      const fol = this.w.foliage(...d.p); d.impact = null; this.simAcc = Math.min(this.simAcc + dt, 0.05); this.preV = [...d.v]; let hit: Impact | null = null;
      while (this.simAcc >= DT) { this.simAcc -= DT; this.prevP = [...d.p]; const v0: Vec3 = [...d.v]; d.step(); if (fol > 0) for (let i = 0; i < 3; i++) { d.v[i] *= 1 - fol * 2.4 * DT; d.w[i] += (this.r() - 0.5) * fol * 0.5 * Math.min(1, d.speed / 6); } if (d.impact && !hit) { const im = d.impact as Impact; if (this.type === 'strike' && this.flightT > 1.5 && im.speed > 2.6 && !(im.what === 'wire' || im.what === 'glass')) { hit = im; this.preV = v0; break; } } }
      this.alpha = this.simAcc / DT; if (d.armed) this.flightT += dt;
      const im = d.impact as Impact | null;
      if (hit) { this.detonate(hit); }
      else if (im && im.speed > 1.5) { this.fx.spark(im.p, 5); this.snd.crash(im.p, im.what, im.speed); if (im.what === 'wire') { d.w[0] += (this.r() - 0.5) * 30; d.w[2] += (this.r() - 0.5) * 30; this.say('Hit a power line', true); } if (d.crashed) { this.pendingWhat = im.what; } }
      if (this.phase === 'fly') this.fly(dt);
      const agl = d.p[1] - this.w.ground(d.p[0], d.p[2]); if (d.armed && agl < 2.6 && d.om[0] * d.air.propD > 88 && Math.random() < dt * 26 * (1 - agl / 2.6)) this.fx.dust(d.p[0], d.p[1] - agl, d.p[2], 0.8, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7);
    } else if (this.guide) this.guide.after(dt); else if (this.phase === 'lost' && this.phaseT > 0.75) this.set('review');
    else if (this.phase === 'review' && this.phaseT > 5 && !this.bombs.length) this.next();
    for (const s of this.secondary) s.t -= dt; const due = this.secondary.filter((s) => s.t <= 0); this.secondary = this.secondary.filter((s) => s.t > 0); due.forEach((s) => s.f());
    for (const b of this.bombs) { const steps = Math.ceil(dt / 0.008); for (let i = 0; i < steps; i++) { const a: Vec3 = [...b.p]; Game.bombStep(b.p, b.v, this.w.wind, dt / steps); const h = this.trace(a, b.p); if (h && b.supply) { this.parcels.push(b.mesh); b.mesh.position.set(h.p[0], h.p[1] + 0.07, h.p[2]); b.mesh = null as unknown as THREE.Object3D; this.fx.dust(h.p[0], h.p[1], h.p[2], 0.7); this.director?.landed(h.p); break; } if (h) { this.w.scene.remove(b.mesh); b.mesh = null as unknown as THREE.Object3D; const k0 = this.kills; this.reviewText = ''; if (h.unit) this.strikeUnit(h.unit, b.v, h.part, false); this.blast(h.p, 1.5, 6, h.unit ?? null); if (this.kills > k0 && !this.reviewText) this.say(`${this.kills - k0} down`); break; } } if (b.mesh) { b.mesh.position.set(...b.p); b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...b.v).normalize()); } }
    this.bombs = this.bombs.filter((b) => b.mesh);
    let moved = false; if (!this.director || this.director.live) for (const u of this.units) { u.update(dt, this.time, this.units, this.fx); moved ||= u.speed > 0.05; if (u.falling && this.phase !== 'fly') this.reviewAt = [...u.pos]; if (u.def.fly && u.alive && !u.arrived && (this.chopT -= dt) < 0) { this.chopT = 0.062; const D = this.ear(u.pos); if (D < 900) this.snd.rotor(u.pos); } } if (moved) this.syncBoxes(); this.engines(); for (const s of this.squad) s.update(dt, this, this.w.focus ? this.w.eye : cam);
    if (!this.director || this.director.live) this.combat.update(dt); this.w.collapse(dt); this.fx.update(dt, this.w.focus ? this.w.eye : cam); this.director?.update(dt); this.checkEnd();
  }

  private fly(dt: number) {
    if (this.flying) { this.flying.update(dt); return; } this.guide?.update(dt); if (this.phase !== 'fly') return;
    const d = this.drone, h = this.w.home, rl = this.mission.relay; this.jam = 0; for (const u of this.units) if (u.alive && u.def.kind === 'jammer') this.jam = Math.max(this.jam, 1 - smooth(40, 330, dist3(d.p, u.pos)));
    // Terrain between you and the antenna costs far more video than distance does.
    const signal = (ant: Vec3) => { const D = dist3(d.p, ant), los = this.w.terrain.clear(ant, d.p), walls = !this.w.sees(ant, d.p) ? 0.12 : 0; return 1.12 - (D / 2600) ** 1.5 - (los ? 0 : 0.16 + 0.55 * smooth(250, 1400, D)) - walls * smooth(80, 700, D); };
    let base = signal([h[0] + 5, h[1] + 7, h[2] + 5]); if (rl) base = Math.max(base, signal([rl[0], this.w.ground(rl[0], rl[1]) + 140, rl[1]])); const q = Math.max(base - this.jam * 0.7, Math.min(base, 0.24)), flick = (this.r() - 0.5) * 0.4 * (1 - clamp(q, 0, 1)); this.video += (clamp(q + flick, 0, 1) - this.video) * Math.min(1, dt * 7); this.link += (clamp(q + 0.28, 0, 1) - this.link) * Math.min(1, dt * 4);
    if (!this.w.inBounds(d.p[0], d.p[2])) this.video = this.link = 0; this.lostT = this.video < 0.05 ? this.lostT + dt : 0;
    if (this.lostT > 2.5) { this.reviewText = 'Video link lost'; d.armed = false; d.crashed = true; this.say(this.reviewText, true); this.phaseEnd([...d.p]); return; }
    if (d.crashed) { this.lostT += dt; const t = this.pendingWhat; this.reviewText = t === 'tree' ? 'Crashed into a tree' : t === 'wire' ? 'Caught a power line' : this.down || 'Drone lost'; if (this.type === 'strike' && this.flightT > 1.5) { this.detonate(null); return; } if ((this.crashT += dt) > 1.6) { this.crashT = 0; this.say(this.reviewText, true); this.phaseEnd([...d.p]); } return; } this.crashT = 0;
    if (d.vbat / d.air.cells < 3.05 && d.soc < 0.06) { d.armed = false; this.say('Battery empty', true); }
    // Rearm on the pad
    if (this.type === 'dropper' && d.onGround && Math.hypot(d.p[0] - h[0], d.p[2] - h[2]) < 4 && (this.bombsLeft < LOAD || d.soc < 0.9 || Math.min(...d.eff) < 1) && this.flightT > 3) { this.rearm += dt; if (this.rearm > 3) { this.rearm = 0; this.bombsLeft = LOAD; d.setPayload(1); d.soc = 1; const fixed = Math.min(...d.eff) < 1; d.eff.fill(1); this.struck = 0; this.say(fixed ? 'Rearmed, fresh battery and new props' : 'Rearmed, fresh battery'); this.snd.beep(1200, 0.15); } } else this.rearm = 0;
  }
  /** Tell the sound which engines run, and how hard */
  private engines() { this.snd.fires(this.fx.burning); for (const b of this.bombs) this.snd.flyer(b, b.p, 'bomb'); for (const u of this.units) { if (u.def.fly) { if ((u.alive && !u.arrived && !u.held) || u.falling) this.snd.engine(u, u.pos, 'heli', u.falling ? 1 : 0.5, u.speed); else this.snd.engineOff(u); continue; } if (u.out || !u.crew || u.held) this.snd.engineOff(u, u.out); else if (u.def.route || u.def.track) this.snd.engine(u, u.pos, u.def.kind, Math.min(1, 0.15 + u.speed / 9), u.speed, Math.max(u.driver?.spin ?? 0, u.bogged && !u.immobile ? 0.5 : 0)); } }
  private crashT = 0;
  get rearming() { return this.rearm / 3; }
  next() { if (this.checkEnd(true)) return; this.set('pick'); }
  private endAt: number | null = null;
  /** It is decided, but you are still up there: a few seconds to watch the last hit go up, longer while something is falling or on its way down. True while there is more to see. */
  private watching(win: boolean, why = '') {
    if (this.phase !== 'fly') return false; if (this.endAt === null) { this.endAt = this.time; if (!win && why) this.say(why, true); }
    const t = this.time - this.endAt; return t < (win ? 8 : 5) || (t < (win ? 12 : 10) && (!!this.w.destruction?.busy || !!this.w.city?.busy || this.bombs.length > 0 || !!this.reaper?.shots.length));
  }
  private checkEnd(force = false): boolean {
    if (this.flying) { const o = this.phase === 'fly' ? this.flying.over : null; if (o) { const c = this.flying.result; this.end(true, '', { text: o.text, ...(c ? { course: c, time: c.time } : {}) }); } return this.phase === 'over'; }
    if (this.guide) { if (this.guide.over && this.phase === 'lost') this.end(true, '', { time: this.guide.flown }); return this.phase === 'over'; }
    if (this.phase === 'over' || (this.mission.practice && !force)) return this.phase === 'over'; const D = this.director; if (D) { if ((this.phase === 'lost' || this.phase === 'review' || this.secondary.length > 0 || this.units.some((u) => u.falling)) && !force) return false; if (D.state && !force && this.watching(D.state === 'win', D.why)) return false;
      if (D.state) { this.end(D.state === 'win', D.why); return true; } if (this.phase !== 'fly' && this.spare <= 0 && !this.bombs.length) { if (D.resupply()) return false; this.end(D.safe, D.safe ? '' : 'You are out of drones.'); return true; } return false; }
    const p = this.primaries, busy = this.phase === 'lost' || this.phase === 'review' || this.secondary.length > 0; if (this.mission.practice) { if (p.left === 0) { this.end(true); return true; } return false; }
    if (busy && !force) return false; if (p.left === 0) { if (!force && this.watching(true)) return false; this.end(true); return true; } if (this.mission.id === 'convoy' && this.units.some((u) => u.def.route && u.alive && u.arrived)) { if (!force && this.watching(false, 'The column got through')) return false; this.end(false); return true; }
    if (this.phase !== 'fly' && this.spare <= 0 && !this.bombs.length) { this.end(false); return true; } return false;
  }
  private end(win: boolean, why = '', more: Partial<Result> = {}) { const left = this.spare; this.result = { win, score: this.score + (win && !this.mission.practice ? left * 150 : 0), time: this.clock, used: this.used, kills: this.kills, text: win ? (this.director?.won ?? this.mission.won) ?? 'Every objective is down.' : why || (this.primaries.left ? `${this.primaries.left} of ${this.primaries.total} targets are still standing.` : ''), ...more }; this.drone.armed = false; this.set('over'); }
  /** Headlights and firelight, for replays; null by day */ get glow() { return this.lights; }
  /** Every vehicle model of this mission, those still to come included */
  models(): THREE.Object3D[] { return [...this.units, ...this.reserve].flatMap((u) => u.model.turret ? [u.group, u.model.turret] : [u.group]); }
  dispose() { this.lights?.dispose(); this.combat.dispose(); this.units.forEach((u) => this.snd.engineOff(u)); this.flying?.dispose(); this.w.rebuild(); this.dropShots(); [...this.units, ...this.reserve].forEach((u) => u.dispose()); [...this.squad, ...this.reserveMen].forEach((s) => s.dispose()); this.parcels.forEach((p) => this.w.scene.remove(p)); this.bombs.forEach((b) => this.w.scene.remove(b.mesh)); this.fx.clear(); this.w.dynamic = []; this.w.terrain.scorch.forEach((s) => s.set(0, 0, 0, 0)); }
}
