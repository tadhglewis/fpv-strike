// Four players. They see what the screen shows (goal markers, warnings, the predicted drop point) and act only through the
// sticks and buttons: src/game.ts decides everything else. The novice flies in assist mode, the one the keyboard starts in. The other two fly strike
// drones in acro mode through a steady hand of their own, and the dropper in assist.
import { sphereBox } from '../../src/kit.ts';
import { STORES } from '../../src/reaper.ts';
import { Soldier } from '../../src/soldier.ts';
import type { Game } from '../../src/game.ts';
import type { Controls } from '../../src/input.ts';
import type { GoalDef } from '../../src/missions.ts';
import { actualRate, type Vec3 } from '../../src/physics.ts';
import type { Unit } from '../../src/unit.ts';
import { FRAME, seeded } from './sim.ts';

export type PilotId = 'idle' | 'novice' | 'decent' | 'expert';
export interface Skill {
  /** Seconds: choosing a drone, arming it, reading the result of the last one */ choose: number; arm: number; review: number;
  /** m/s on the way and in the attack, and height above ground on the way */ cruise: number; dive: number; high: number;
  /** Chance that an attack is aimed right. What terrain, flak and jamming spoil comes on top. */ aim: number; dropAim: number; lockAim: number;
  /** Strays this far from the line he means to fly, m */ sway: number;
  /** Turns hard under fire, 0 to 1 */ jink: number;
  /** Picks the side of a tank that gives way */ weakSpot: boolean; /** Judges which target matters, not only which is near */ judges: boolean;
  /** Height for dropping, and seconds between drops */ dropFrom: number; dropGap: number;
  /** Reaper: seconds to settle on a target, waits to see each shot land, metres of ground on screen */ settle: number; waits: boolean; width: number;
}
export const SKILLS: Record<Exclude<PilotId, 'idle'>, Skill> = {
  novice: { choose: 5, arm: 1.5, review: 3.5, cruise: 14, dive: 11, high: 38, aim: 0.5, dropAim: 0.5, lockAim: 0.5, sway: 1.6, jink: 0.25, weakSpot: false, judges: false, dropFrom: 26, dropGap: 3, settle: 1.8, waits: true, width: 90 },
  decent: { choose: 2.5, arm: 0.8, review: 1.2, cruise: 21, dive: 17, high: 28, aim: 0.8, dropAim: 0.75, lockAim: 0.78, sway: 0.7, jink: 0.7, weakSpot: true, judges: true, dropFrom: 42, dropGap: 1.6, settle: 0.7, waits: false, width: 120 },
  expert: { choose: 1, arm: 0.4, review: 0.5, cruise: 29, dive: 23, high: 22, aim: 0.98, dropAim: 0.95, lockAim: 0.96, sway: 0.2, jink: 1, weakSpot: true, judges: true, dropFrom: 62, dropGap: 0.8, settle: 0.25, waits: false, width: 150 },
};
type Thing = Unit | Soldier;
type Spot = { p: Vec3; /** Part of a building: flown into, not blown up beside */ wall?: boolean };
type Target = Thing | Spot;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), isMan = (t: Target): t is Soldier => t instanceof Soldier, isSpot = (t: Target): t is Spot => 'p' in t && !('hp' in t) && !isMan(t);
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]), dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const centre = (t: Target): Vec3 => isSpot(t) ? t.p : t.centre, gone = (t: Target) => !isSpot(t) && t.out;
const velocity = (t: Target): Vec3 => isSpot(t) || isMan(t) ? [0, 0, 0] : [-Math.sin(t.yaw) * t.speed, 0, -Math.cos(t.yaw) * t.speed];

export interface Sortie { craft: string; at: number; end: number; target: string; result: string; hit: boolean; aimed: boolean }
export class Pilot {
  readonly c: Controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5, centering: true, source: 'keyboard', events: [], switches: {} } as unknown as Controls;
  sorties: Sortie[] = []; private r: () => number; private wait = 0; private phase = ''; private S: Skill | null;
  private target: Target | null = null; private plan: { ip: Vec3; run: Vec3; t: number } | null = null; private diving = false; private aimOff: Vec3 = [0, 0, 0]; private good = true; private diveT = 0; private near = 1e9;
  private extra = 0; private flyT = 0; private blockedT = 0; private swayAt = 0; private sway: Vec3 = [0, 0, 0]; private gate = 0; private dropT = 0; private dropOff: Vec3 | null = null; private home = false; private think = 0; private fakeAim: { off: Vec3; shots: number; t: number } | null = null; private pickT = 0; private route: number;
  constructor(readonly id: PilotId, private g: Game, seed: number) { this.r = seeded(seed * 49979687 + id.length * 101 + 7); this.S = id === 'idle' ? null : SKILLS[id]; this.route = seed; }
  private about(s: number) { return s * (0.7 + this.r() * 0.6); }
  private get w() { return this.g.w; }

  /** One frame of a player's hands. */
  act() {
    const g = this.g, c = this.c, S = this.S; c.roll = c.pitch = c.yaw = 0; c.throttle = 0.5;
    if (!S) { if (g.phase === 'pick' && !g.used) g.launch(g.stock.strike > 0 ? 'strike' : g.stock.dropper > 0 ? 'dropper' : 'reaper'); return; } // launches, then puts the controls down
    if (g.phase !== this.phase) { this.phase = g.phase; this.wait = this.about(g.phase === 'pick' ? S.choose : g.phase === 'review' ? S.review : S.arm); if (g.phase === 'lost' || g.phase === 'review') this.finish(); }
    if ((this.wait -= FRAME) > 0) return;
    if (g.phase === 'review') { if (g.phaseT > 0.4) g.next(); return; }
    if (g.phase === 'pick') { if ((this.pickT -= FRAME) > 0) return; this.pickT = 0.3; const k = this.choose(); if (k) { this.start(k); g.launch(k); } return; }
    if (g.phase !== 'fly') return;
    if (g.reaper) this.watchFrom(S); else this.fly(S);
  }
  private name(t: Target | null) { return !t ? '-' : isMan(t) ? `men:${t.squad.tag ?? ''}` : isSpot(t) ? 'place' : `${t.def.kind}:${t.def.tag ?? ''}`; }
  /** What he is after right now */ get aim() { const t = this.target; return t ? `${this.name(t)} ${centre(t).map(Math.round)}` : '-'; }
  private start(craft: string) { this.sorties.push({ craft, at: this.g.time, end: 0, target: '-', result: '', hit: false, aimed: true }); this.plan = null; this.way = null; this.run = false; this.side = 0; this.diving = false; this.target = null; this.home = false; this.flyT = 0; this.extra = 0; this.gate = 0; this.dropOff = null; this.fakeAim = null; this.near = 1e9; this.score0 = this.g.kills; }
  private score0 = 0;
  private finish() { const s = this.sorties[this.sorties.length - 1]; if (!s || s.end) return; s.end = this.g.time; s.result = this.g.reviewText; s.target = this.name(this.target); s.aimed = this.good; s.hit = this.g.kills > this.score0 || /damaged|destroyed|hit by the blast|abandoned|^Helicopter hit/.test(s.result); }

  // ------------------------------------------------------------ what to go for
  private goals() { const D = this.g.director; return D ? D.stage.goals.filter((_, i) => !D.done[i]) : []; }
  /** What the goal markers point at, then whatever is closing in on our people. */
  private targets(): Thing[] {
    const g = this.g, D = g.director, out = new Set<Thing>(); if (!D) return g.units.filter((u) => u.def.primary && !u.out);
    for (const q of this.goals()) if (q.kind === 'destroy') { for (const u of D.units(q.tag)) if (!u.out && !u.falling && !(u.def.fly && u.arrived)) out.add(u); for (const s of D.men(q.tag)) if (!s.out) out.add(s); }
    if (!out.size) { const pals = [...g.units.filter((u) => u.def.friend && !u.out), ...g.squad.filter((s) => s.squad.friend && !s.out)]; for (const t of [...g.units, ...g.squad]) if (!t.ours && !t.out && !(!isMan(t) && (t.falling || t.held)) && pals.some((o) => flat(o.pos, t.pos) < 110)) out.add(t); }
    return [...out];
  }
  /** Seconds until it does harm, as far as a player can tell */
  private urgency(t: Thing) { if (isMan(t)) return 60 + flat(t.pos, this.w.home) / 40; const d = t.driver; if (t.def.fly) return this.g.reaper ? (t.speed < 5 ? 4 : 95) : 5; if (d?.path && !t.held && !d.arrived && !t.immobile && !t.halted) return d.rem / Math.max(2, d.cruise) * (t.def.kind === 'carrier' ? 0.7 : 1) + (t.bogged ? 60 : 0); return t.def.kind === 'jammer' ? 20 : t.def.kind === 'flak' ? 25 : t.def.ambush ? 30 : 70 + flat(t.pos, this.w.home) / 40; }
  private precious(p: ArrayLike<number>, r: number) { const lose = new Set((this.g.mission.lose ?? []).filter((l) => l.how === 'wrecked').map((l) => l.tag)); return this.g.units.some((u) => u.alive && (u.def.friend || lose.has(u.def.tag ?? '')) && flat(u.pos, p) < r + u.model.radius) || this.g.squad.some((s) => s.ours && !s.out && flat(s.pos, p) < r); }
  /** `danger`: how far off our own people have to be */
  private pickTarget(from: ArrayLike<number>, danger: number, skip?: (t: Thing) => boolean): Thing | null {
    const S = this.S!, all = this.targets().filter((t) => !skip?.(t) && !(this.g.reaper && Math.max(Math.abs(t.pos[0]), Math.abs(t.pos[2])) > 990)); if (!all.length) return null; const safe = all.filter((t) => !this.precious(t.pos, danger)), list = safe.length ? safe : this.id === 'novice' ? all : []; let best: Thing | null = null, top = 1e9;
    for (const t of list) { let v = S.judges ? this.urgency(t) + flat(t.pos, from) / S.cruise * (this.g.reaper ? 0.05 : 0.5) : flat(t.pos, from) * (isMan(t) ? 1.15 : 1); if (isMan(t)) v -= list.filter((o) => isMan(o) && flat(o.pos, t.pos) < 5).length * (S.judges ? 4 : 8); if (S.judges && !this.g.reaper && !isMan(t) && (t.def.kind === 'flak' || t.def.kind === 'jammer')) v += (this.entry(t)?.hurt ?? 0) * 12; v *= S.judges ? 0.95 + this.r() * 0.1 : 0.75 + this.r() * 0.5; if (v < top) { top = v; best = t; } } return best;
  }
  private still(t: Target) { return isMan(t) || isSpot(t) || (t.speed < 0.3 && (!t.driver?.path || t.held || t.immobile || t.halted || t.bogged || t.driver.arrived)); }
  /** Which aircraft to take, or null to wait and watch */
  private choose(): 'strike' | 'dropper' | 'reaper' | null {
    const g = this.g, s = g.stock, q = this.goals(), has = (k: GoalDef['kind']) => q.some((x) => x.kind === k); if (has('deliver')) return s.dropper > 0 ? 'dropper' : null;
    if (has('gates') || has('find') || has('scan')) return s.strike > 0 ? 'strike' : s.dropper > 0 ? 'dropper' : null; if (s.reaper > 0 && (this.targets().length || has('demolish'))) return 'reaper'; if (has('demolish')) return s.strike > 0 ? 'strike' : s.dropper > 0 ? 'dropper' : null;
    const t = this.pickTarget(this.w.home, 9) ?? (this.targets().length ? this.targets()[0] : null); if (!t) return null; if (s.dropper <= 0) return s.strike > 0 ? 'strike' : null; if (s.strike <= 0) return 'dropper';
    if (isMan(t)) return 'dropper'; if (!this.S!.judges) return 'strike'; const hard = this.targets().filter((x) => !isMan(x) && (!this.still(x) || x.def.kind === 'tank')).length; return this.still(t) && !['tank', 'flak'].includes(t.def.kind) && s.strike <= hard ? 'dropper' : 'strike';
  }

  // ------------------------------------------------------------ sticks
  /** Fly with this speed over the ground and this climb, nose towards `face`. */
  private steer(vx: number, vz: number, climb: number, face?: Vec3, hard = 0) {
    if (this.id !== 'novice' && this.g.type === 'strike') { this.acro(vx, vz, climb, face, hard !== 0); return; }
    if (hard) climb += this.bob(Math.abs(hard));
    const d = this.g.drone, c = this.c, R = d.matrix(), l = Math.hypot(R[2], R[8]) || 1, nx = -R[2] / l, nz = -R[8] / l, ex = vx - d.v[0], ez = vz - d.v[2], f = ex * nx + ez * nz, s = -ex * nz + ez * nx, vf = vx * nx + vz * nz, vs = -vx * nz + vz * nx, ff = (v: number) => v * 0.018 + v * Math.abs(v) * 0.00033;
    const most = this.g.type === 'dropper' ? 0.62 : 1, sink = d.v[1] < -8.5 ? 0.25 : 1; /* leaning hard costs lift, and a loaded dropper has little to spare */ c.pitch = clamp(f * 0.07 + ff(vf), -most, most) * sink; c.roll = clamp(s * 0.07 + ff(vs) + hard, -most, most) * sink; c.throttle = clamp(0.5 + climb / (climb > 0 ? 18 : 14), 0, 1); const to = face ? [face[0] - d.p[0], face[2] - d.p[2]] : [vx, vz]; if (Math.hypot(to[0], to[1]) > 1) c.yaw = clamp(Math.atan2(-to[0] * nz + to[1] * nx, to[0] * nx + to[1] * nz) * 1.4, -1, 1);
  }
  /** The expert's hands: rates and throttle, nothing levelled for him. `hard`: breaks left, right and up under fire. */
  private acro(vx: number, vz: number, climb: number, face: Vec3 | undefined, hard: boolean) {
    const g = this.g, d = g.drone, c = this.c, R = d.matrix(), v = d.v, sp = d.speed, lim = (x: number, m: number) => clamp(x, -m, m); d.mode = 'acro';
    let ax = lim((vx - v[0]) * 2.2, 22), ay = lim((climb - v[1]) * 3, 16), az = lim((vz - v[2]) * 2.2, 22);
    if (hard) { const l = Math.hypot(v[0], v[2]) || 1, t = this.g.time * 6.3, w = Math.sin(t) > 0 ? 1 : -1, u = Math.sin(t * 0.53 + 1) > 0 ? 9 : -4; ax += -v[2] / l * 32 * w; az += v[0] / l * 32 * w; ay += u; }
    const k = 0.0114 * sp; let fx = ax + k * v[0], fy = Math.max(3, ay + 9.8 + k * v[1]), fz = az + k * v[2]; const F = Math.hypot(fx, fy, fz); fx /= F; fy /= F; fz /= F;
    const bx = R[0] * fx + R[3] * fy + R[6] * fz, by = R[1] * fx + R[4] * fy + R[7] * fz, bz = R[2] * fx + R[5] * fy + R[8] * fz, ang = Math.atan2(Math.hypot(bx, bz), by), n = Math.hypot(bx, bz) || 1, l = Math.hypot(R[2], R[8]) || 1, nx = -R[2] / l, nz = -R[8] / l, to = face ? [face[0] - d.p[0], face[2] - d.p[2]] : [vx, vz], turn = Math.hypot(to[0], to[1]) > 1 ? Math.atan2(-to[0] * nz + to[1] * nx, to[0] * nx + to[1] * nz) : 0;
    const stick = (rate: number, r: [number, number, number]) => { const w = Math.abs(rate) * 180 / Math.PI; let a = 0, b = 1; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (actualRate(m, ...r) < w) a = m; else b = m; } return Math.sign(rate) * (a + b) / 2; };
    c.pitch = stick(-lim(bz / n * ang * 9, 10), d.tune.rates.pitch); c.roll = stick(lim(bx / n * ang * 9, 10), d.tune.rates.roll); c.yaw = stick(lim(turn * 3, 4), d.tune.rates.yaw); c.throttle = clamp(d.hoverThrottle * Math.sqrt(F * Math.max(0.25, by) / 9.8) * (1 + sp * 0.012), 0.03, 1);
  }
  /** Whether a drone fits along this line, as far as one can see from the air */
  private open(a: ArrayLike<number>, b: ArrayLike<number>, r: number, but?: Target): number {
    const L = dist(a, b), n = Math.max(1, Math.ceil(L / 1.6)), w = this.w; let bad = 0; for (let i = 0; i <= n; i++) { const t = i / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t, g = w.ground(x, z); if (y < g + 0.3) return 9; if (y > g + 30) continue;
      for (const q of w.grid.near(x, z, 1)) if (sphereBox(q, x, y, z, r)) return 9; w.forest.around(x, z, 3, (k) => { if (k.fall === undefined && y < k.y + k.h * 1.02) { const D = Math.hypot(k.x - x, k.z - z); if (D < 0.7 + r) bad = Math.max(bad, 6); else if (D < k.h * 0.3 && y > k.y + k.h * 0.25) bad = Math.max(bad, 1.5); } }); if (bad >= 6) return bad; }
    for (const u of this.g.units) if (u !== but && (u.alive || !u.def.fly) && flat(u.pos, b) > 0.1) { const A = [a[0], a[2]], ux = b[0] - a[0], uz = b[2] - a[2], k = clamp(((u.pos[0] - A[0]) * ux + (u.pos[2] - A[1]) * uz) / (ux * ux + uz * uz || 1), 0, 1), y = a[1] + (b[1] - a[1]) * k; if (Math.hypot(A[0] + ux * k - u.pos[0], A[1] + uz * k - u.pos[2]) < 2.5 && y < u.pos[1] + u.model.height + 0.5) bad = Math.max(bad, 4); }
    return bad;
  }
  /** Choose where to come in from: a clear line, not too far round, and for those who know, the soft side of a tank. */
  private approach(t: Target): { ip: Vec3; run: Vec3; t: number } {
    const S = this.S!, d = this.g.drone, L = this.id === 'novice' ? 55 : 65, eta = Math.min(12, flat(d.p, centre(t)) / S.cruise), v = velocity(t), c = centre(t), at: Vec3 = [c[0] + v[0] * eta, 0, c[2] + v[2] * eta]; at[1] = isSpot(t) || (!isMan(t) && t.def.fly) ? c[1] : this.w.ground(at[0], at[2]) + (isMan(t) ? 0.6 : 1.3);
    let best: Vec3 = [at[0], at[1] + 25, at[2] + L], top = 1e9; const tank = !isMan(t) && !isSpot(t) && t.def.kind === 'tank', a0 = Math.atan2(d.p[0] - at[0], d.p[2] - at[2]);
    for (let i = 0; i < 12; i++) for (const slope of [0.36, 0.2, 0.07]) { const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 6, ip: Vec3 = [at[0] + Math.sin(a) * L, at[1] + L * slope, at[2] + Math.cos(a) * L]; let k = flat(d.p, ip) / S.cruise + (slope < 0.1 ? 1.5 : 0); if (tank && S.weakSpot) { const al = Math.sin(a) * Math.sin((t as Unit).yaw) + Math.cos(a) * Math.cos((t as Unit).yaw); if (al > 0.62) k += 0; else if (Math.abs(al) < 0.3) k += 0.5; else k += 9; } if (k >= top) continue; const o = this.open(ip, at, 0.45, t); k += o * 6; if (k < top) { top = k; best = ip; } }
    return { ip: best, run: at, t: this.g.time };
  }
  private cruiseTo(to: Vec3, S: Skill, speed = S.cruise, high = S.high) {
    const d = this.g.drone, dx = to[0] - d.p[0], dz = to[2] - d.p[2], l = Math.hypot(dx, dz) || 1; let floor = -1e9; for (const s of [0, 0.7, 1.5, 2.5, 3.5]) floor = Math.max(floor, this.w.ground(d.p[0] + d.v[0] * s, d.p[2] + d.v[2] * s));
    // Losing the picture: climb. Some notice sooner than others
    const low = this.id === 'novice' ? 0.25 : 0.42; if (this.g.video < low && this.g.jam < 0.3) this.extra = Math.min(90, this.extra + 9 * FRAME); else this.extra = Math.max(0, this.extra - 2 * FRAME);
    const low2 = this.g.type === 'strike' && S.jink > 0.5 && this.run && this.danger(); // the run in: as low as the treetops allow
    if (low2) { high = this.id === 'expert' ? 9 : 13; floor = Math.max(floor, this.canopy(2.4) + 3 - high); } const v = Math.min(speed, (low2 ? 99 : 3) + l * (this.g.type === 'dropper' ? 0.33 : 0.6)), want = floor + high + this.extra; let climb = (want - d.p[1]) * 0.8; const agl = d.p[1] - this.w.ground(d.p[0], d.p[2]);
    if ((this.blockedT -= FRAME) < 0) { this.blockedT = 0.1; this.wall = agl < 45 && this.open(d.p, [d.p[0] + d.v[0] * 1.7, d.p[1] + Math.min(0, d.v[1]) * 0.6, d.p[2] + d.v[2] * 1.7], 0.9) >= 6; } if (this.wall) climb = 9;
    const go = this.wall ? (low2 ? v * 0.55 : 4) : agl < Math.min(9, high * 0.6) && l > 30 ? 5 : v; this.steer(dx / l * go, dz / l * go, clamp(climb, -7, 9), undefined, this.dodge(S));
  }
  /** Height of the highest treetop on the way, for the next `t` seconds */
  private canopy(t: number) { const d = this.g.drone; let top = -1e9; for (let s = 0.3; s <= t; s += 0.4) { const x = d.p[0] + d.v[0] * s, z = d.p[2] + d.v[2] * s; this.w.forest.around(x, z, 5, (k) => { if (k.fall === undefined && Math.hypot(k.x - x, k.z - z) < 4) top = Math.max(top, k.y + k.h); }); } return top; }
  private wall = false; private way: { p: Vec3 | null; t: number } | null = null; private run = false;
  /** Flak and heavy machine guns announce themselves on screen. */
  private dodge(S: Skill) { const G = (this.g.combat as unknown as { guns: Map<Unit, { target: unknown }> }).guns; let on = false; for (const [u, q] of G) if (q.target === 'drone' && !u.out) on = true; return on ? Math.sin(this.g.time * 4.4) > 0 ? S.jink * 1.4 : -S.jink * 1.4 : 0; }
  /** Stabs of throttle on top of the weave: it is the change of speed that throws a gunner off */
  private bob(k: number) { return Math.sin(this.g.time * 7.5 + 1) > 0 ? 5 * k : -3.5 * k; }
  /** Somebody down there can shoot this drone down from where it is about to be */
  private danger() { const d = this.g.drone, x = d.p[0] + d.v[0] * 2, z = d.p[2] + d.v[2] * 2; return this.g.units.some((u) => !u.ours && !u.out && !u.held && (u.def.kind === 'flak' ? Math.hypot(u.pos[0] - x, u.pos[2] - z) < 330 : u.def.kind === 'carrier' && Math.hypot(u.pos[0] - x, u.pos[2] - z) < 170)); }
  /** Guns that can reach a small drone: flak from 300 m, and the heavy machine gun on a carrier from 140 m */
  private guns() { return this.g.units.filter((u) => !u.ours && !u.out && !u.held && !u.falling && (u.def.kind === 'flak' || u.def.kind === 'carrier')).map((u) => ({ u, r: u.def.kind === 'flak' ? 300 : 140, turn: u.def.kind === 'flak' ? 1.05 : 0.9 })); }
  /** Where to start the run at a target that guns can cover: from there the barrels have furthest to turn and least to see. Null when nothing covers it. */
  private entry(t: Target): { p: Vec3; hurt: number } | null {
    const S = this.S!, d = this.g.drone, c0 = centre(t), v = velocity(t), eta = Math.min(12, flat(d.p, c0) / S.cruise), c: Vec3 = [c0[0] + v[0] * eta, c0[1], c0[2] + v[2] * eta], G = this.guns(), near = G.filter((q) => flat(q.u.pos, c0) < q.r); if (!near.length || S.jink < 0.5) return null;
    const far = Math.max(...near.map((q) => q.r + flat(q.u.pos, c0) * 0.5)) + 25, w = this.w, fast = S.cruise * 1.15, n = this.id === 'expert' ? 24 : 12, a0 = Math.atan2(d.p[0] - c[0], d.p[2] - c[2]); let best: { p: Vec3; hurt: number } | null = null, top = 1e9;
    for (let i = 0; i < n; i++) {
      const a = Pilot.from !== null ? near[0].u.yaw + near[0].u.bearing + Math.PI + Pilot.from : a0 + i / n * Math.PI * 2, s = Math.sin(a), k = Math.cos(a), at = (L: number): Vec3 => { const x = c[0] + s * L, z = c[2] + k * L; return [x, L < 45 ? c[1] + L * 0.16 : w.ground(x, z) + 9, z]; }, seen = G.map(() => 0), lag = G.map(() => -1); let hurt = 0;
      if (!w.inBounds(at(far)[0], at(far)[2])) continue;
      for (let L = far; L > 8; L -= 10) { const p = at(L); G.forEach((q, j) => { const m: Vec3 = [q.u.pos[0] + (q.u === t ? v[0] * eta : 0), q.u.pos[1] + 2.6, q.u.pos[2] + (q.u === t ? v[2] * eta : 0)], D = dist(m, p); if (D > q.r || !w.sees(m, p)) return; if (lag[j] < 0) lag[j] = Math.abs(Math.atan2(Math.sin(Math.atan2(m[0] - p[0], m[2] - p[2]) - q.u.yaw - q.u.bearing), Math.cos(Math.atan2(m[0] - p[0], m[2] - p[2]) - q.u.yaw - q.u.bearing))) / q.turn + 1.4; seen[j] += 10 / fast; if (seen[j] > lag[j]) hurt += 10 / fast * Math.min(3, (120 / D) ** 2); }); }
      hurt += (this.open(at(60), at(2), 0.45, t) >= 6 ? 6 : 0) + Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0))) * far / S.cruise * 0.03 + this.r() * S.sway * 0.2; hurt += this.guns().some((q) => flat(q.u.pos, at(far)) < q.r) ? 4 : 0; if (hurt < top) { top = hurt; best = { p: at(far), hurt }; }
    } return best;
  }
  /** Experiments only: come in from this many radians off the barrels */ static from: number | null = null;
  private side = 0;
  /** On towards `to`, round whatever can shoot on the way */
  private round(to: Vec3, S: Skill) {
    const d = this.g.drone, G = this.guns().filter((q) => flat(q.u.pos, to) > q.r + 5), a = Math.atan2(to[0] - d.p[0], to[2] - d.p[2]), step = Math.min(70, flat(to, d.p)), bad = (h: number) => { const x = d.p[0] + Math.sin(h) * step, z = d.p[2] + Math.cos(h) * step; return !this.w.inBounds(x, z) || G.some((q) => { const D = Math.hypot(q.u.pos[0] - x, q.u.pos[2] - z); return D < q.r + 12 && D < flat(q.u.pos, d.p) + 4; }); }; let h = a;
    for (let i = 0; i <= 12; i++) { const o = i * Math.PI / 14; if (this.side >= 0 && !bad(a + o)) { h = a + o; if (i) this.side = 1; else this.side = 0; break; } if (this.side <= 0 && !bad(a - o)) { h = a - o; this.side = -1; break; } }
    this.cruiseTo(h === a ? to : [d.p[0] + Math.sin(h) * 90, 0, d.p[2] + Math.cos(h) * 90], S);
  }
  private wander(S: Skill) { if (this.g.time > this.swayAt) { this.swayAt = this.g.time + 1 + this.r(); this.sway = [(this.r() - 0.5) * 2 * S.sway, (this.r() - 0.5) * S.sway, (this.r() - 0.5) * 2 * S.sway]; } return this.sway; }

  /** R, "give this drone up": when the Reaper has come, or when there are plenty of fresh drones on the pad and this one would have to go home first. */
  private leave() { this.g.drone.crashed = true; this.g.drone.armed = false; }
  private fly(S: Skill) {
    const g = this.g, d = g.drone; d.mode = 'assist'; if (d.crashed) return;
    if (g.stock.reaper > 0 && !this.diving && this.goals().some((q) => q.kind === 'destroy' || q.kind === 'demolish') && !this.goals().some((q) => q.kind === 'deliver') && this.flyT > 1) { this.leave(); return; } this.flyT += FRAME; if (!d.armed) { if (this.flyT < 5 && d.onGround) g.tryArm(this.c); return; }
    if (g.link < 0.05) return; const q = this.goals(), first = (k: GoalDef['kind']) => q.find((x) => x.kind === k);
    if (d.p[1] - this.w.home[1] < 6 && flat(d.p, this.w.home) < 12 && !this.home) { this.steer(0, 0, 6); return; } // up off the pad
    const gates = first('gates'), find = first('find'), scan = q.filter((x) => x.kind === 'scan'), wreck = first('demolish');
    if (gates) { this.gates(gates, S); return; } if (find) { this.look(find, S); return; }
    if (scan.length) { const s = scan[this.route % scan.length], u = g.director!.units(s.tag)[0], at = u ? u.pos : [s.at![0], 0, s.at![1]] as Vec3; this.hoverBy(at, Math.min(30, (s.r ?? 45) * 0.45), S); return; }
    if (g.type === 'dropper') { this.drop(S, first('deliver'), wreck); return; }
    if (first('deliver')) { this.cruiseTo(this.w.home, S, 5); return; } // took the wrong one: cannot happen, choose() sees to it
    if (!this.target || gone(this.target)) { this.target = wreck ? { p: this.weak(wreck), wall: true } : this.pickTarget(d.p, 9); this.plan = null; this.way = null; this.run = false; this.diving = false; if (!this.target) { this.idleOver(S); return; } }
    const t = this.target, c = centre(t), heli = !isMan(t) && !isSpot(t) && !!t.def.fly;
    if (heli) { const u = t as Unit, stop = u.def.fly!.path.find((p, i) => p[3] && i >= (u as unknown as { leg: number }).leg); // a helicopter on the move is met where it is seen to come down
      if (!this.diving) { const slow = u.speed < (this.id === 'expert' ? 14 : 6), D = flat(d.p, c); if ((slow && D < 170) || (D < 110 && this.id !== 'novice' && u.speed < S.dive - 4)) { this.beginDive(S, t); } else { const to: Vec3 = stop && (u.speed < 20 || flat([stop[0], 0, stop[1]], c) < 420) ? [stop[0], 0, stop[1] + 45] : [c[0] + velocity(t)[0] * 3, 0, c[2] + velocity(t)[2] * 3]; this.cruiseTo(to, S); return; } } this.dive(S, t); return; }
    if (this.diving) { this.dive(S, t); return; }
    if (!this.run) { if (!this.way || g.time - this.way.t > (this.still(t) ? 99 : 3)) this.way = { p: this.entry(t)?.p ?? null, t: g.time }; const E = this.way.p; if (E && flat(d.p, E) > 40 && this.flyT < 75) { this.round(E, S); return; } this.run = true; if (E) this.plan = null; }
    if (!this.plan || (g.time - this.plan.t > 2.5 && (!this.still(t) || flat(d.p, this.plan.ip) < 60))) this.plan = this.approach(t);
    const ip = this.plan.ip, D = flat(d.p, ip), up = ip[1] - this.w.ground(ip[0], ip[2]);
    const hot = S.jink > 0.5 && this.danger(); // under fire nobody lines up: straight in, as fast as it goes
    if (hot && ((D < 30 && flat(d.p, c) < 95) || (flat(d.p, c) < 75 && this.open(d.p, c, 0.45, t) < 4))) { this.beginDive(S, t); return; }
    if (D < 9 && Math.abs(d.p[1] - ip[1]) < 6) { this.beginDive(S, t); return; } if (D < 45 && !hot) { const l = D || 1, v = clamp(D * 0.6, 2, Math.min(S.cruise, 16)); this.steer((ip[0] - d.p[0]) / l * v, (ip[2] - d.p[2]) / l * v, clamp((Math.max(ip[1], this.w.ground(d.p[0], d.p[2]) + Math.min(up, 6)) - d.p[1]) * 0.9, -7, 9), c, this.dodge(S)); return; } this.cruiseTo(ip, S);
  }
  private beginDive(S: Skill, t: Target) {
    this.diving = true; this.diveT = 0; this.near = 1e9; const blur = 1 - 0.5 * clamp((0.55 - this.g.video) / 0.4, 0, 1); this.good = this.r() < S.aim * blur; const a = this.r() * 6.283, e = this.good ? this.r() * S.sway * 0.35 : 6 + this.r() * 5 + (isSpot(t) ? 4 : isMan(t) ? 5 : 0) + (this.id === 'novice' ? 5 : 0); this.aimOff = [Math.cos(a) * e, this.good ? 0 : -1, Math.sin(a) * e];
  }
  private dive(S: Skill, t: Target) {
    const g = this.g, d = g.drone, c = centre(t), v = velocity(t), D = dist(d.p, c); this.diveT += FRAME; const heli = !isMan(t) && !isSpot(t) && !!t.def.fly, hot = S.jink > 0.5 && this.danger(), fast = Math.max(hot ? S.cruise * 1.15 : S.dive, Math.hypot(v[0], v[2]) + 7), tgo = D / fast, to: Vec3 = [c[0] + v[0] * tgo + this.aimOff[0], c[1] + this.aimOff[1] + (heli ? 0 : -0.1), c[2] + v[2] * tgo + this.aimOff[2]];
    if (!isMan(t) && !isSpot(t) && this.good && D > this.near + 0.15 && this.near < 5 && D < 6.5 && S.jink > 0.5) { g.fire(); return; } // sliding past: set it off while it is close
    this.near = Math.min(this.near, D); if ((D > this.near + 14 && this.diveT > 1.5) || this.diveT > 14) { this.diving = false; this.plan = null; return; } // flew past: come round again
    if ((isMan(t) || (isSpot(t) && !t.wall)) && dist(d.p, [to[0], c[1], to[2]]) < 2.6 && g.flightT > 1) { g.fire(); return; } /* the button, for men and other things too small to fly into */ if (g.video < 0.08) { this.steer(d.v[0], d.v[2], d.v[1]); return; } const dx = to[0] - d.p[0], dy = to[1] - d.p[1], dz = to[2] - d.p[2], l = Math.hypot(dx, dz) || 0.1, turn = clamp(1 - Math.abs(Math.atan2(dx * d.v[2] - dz * d.v[0], dx * d.v[0] + dz * d.v[2])) / 2.2, 0.35, 1), speed = Math.min(fast * (this.diveT < 2.5 && !heli ? turn : 1), Math.abs(dy) > 1 ? Math.max(5, l / Math.abs(dy) * 6.2) : 99);
    let climb = dy / Math.max(0.25, l / speed); if (l > 28 && !heli) { const glide = to[1] + l * 0.15, over = l > 55 ? this.canopy(1) + 2 : -1e9; climb = Math.max(climb, (Math.max(glide, over) - d.p[1]) * 1.2); } // no long run just above the grass
    this.steer(dx / l * speed, dz / l * speed, clamp(climb, -7, 9), to, D > 16 ? this.dodge(S) * 0.8 : 0);
  }
  /** Where a building gives: low down on a wall, a new place each time */
  private weak(q: GoalDef): Vec3 { const b = this.standing(q), s = Math.sin(b.yaw), c = Math.cos(b.yaw), side = this.sorties.length % 4, W = (b.w ?? 10) / 2 - 1.5, L = (b.d ?? 8) / 2 - 1.5, k = (this.r() - 0.5) * 1.2, u = side < 2 ? (side ? 1 : -1) * W : k * W, v = side < 2 ? k * L : (side === 3 ? 1 : -1) * L, x = b.x + c * u + s * v, z = b.z - s * u + c * v; return [x, this.w.ground(x, z) + 1.6, z]; }
  private standing(q: GoalDef) { const all = this.w.terrain.map.buildings.filter((b) => b.tag === q.tag); return all[this.sorties.length % all.length]; }
  private idleOver(S: Skill) { const pals = this.g.units.filter((u) => u.def.friend && !u.out), p = pals[0]?.pos ?? this.w.home; this.hoverBy(p, 35, S); if (this.g.drone.soc < 0.12) this.g.drone.crashed = true; }
  private hoverBy(at: ArrayLike<number>, off: number, S: Skill) { const d = this.g.drone, dx = d.p[0] - at[0], dz = d.p[2] - at[2], l = Math.hypot(dx, dz) || 1, to: Vec3 = [at[0] + dx / l * off, 0, at[2] + dz / l * off]; if (flat(d.p, to) > 60) { this.cruiseTo(to, S); return; } const e = flat(d.p, to) || 1, v = Math.min(12, e * 0.5), y = Math.max(this.w.ground(d.p[0], d.p[2]) + 20, this.w.ground(at[0], at[2]) + 20); this.steer((to[0] - d.p[0]) / e * v, (to[2] - d.p[2]) / e * v, clamp((y - d.p[1]) * 0.7, -5, 7), [at[0], at[1], at[2]]); }
  private look(q: GoalDef, S: Skill) { const D = this.g.director!, seen = (D as unknown as { scanned: Set<Unit> }).scanned, d = this.g.drone, u = D.units(q.tag).filter((x) => !x.out && !seen.has(x)).sort((a, b) => flat(a.pos, d.p) - flat(b.pos, d.p))[0]; if (u) { this.target = u; this.plan = null; this.diving = false; this.hoverBy(u.pos, 18, S); } }
  private gates(q: GoalDef, S: Skill) {
    const D = this.g.director as unknown as { gate: number }, i = D.gate, G = q.gates!, at = (k: number): Vec3 => { const n = G[Math.min(k, G.length - 1)]; return [n[0], this.w.ground(n[0], n[1]) + n[2], n[1]]; }, d = this.g.drone, a = i ? at(i - 1) : [d.p[0], d.p[1], d.p[2]] as Vec3, b = at(i), e = this.wander(S), L = flat(a, b) || 1, k = clamp(((d.p[0] - a[0]) * (b[0] - a[0]) + (d.p[2] - a[2]) * (b[2] - a[2])) / L ** 2 + Math.min(12, S.cruise * 0.55) / L, 0, 1);
    if (!i && flat(d.p, b) > 40) { this.cruiseTo(b, S, S.cruise, 18); return; } const to: Vec3 = [a[0] + (b[0] - a[0]) * k + e[0], a[1] + (b[1] - a[1]) * k + e[1], a[2] + (b[2] - a[2]) * k + e[2]], dx = to[0] - d.p[0], dz = to[2] - d.p[2], l = Math.hypot(dx, dz) || 1, v = S.cruise * 0.6; let y = to[1]; y = Math.max(y, this.w.ground(d.p[0] + d.v[0], d.p[2] + d.v[2]) + Math.min(4, G[i][2])); this.steer(dx / l * v, dz / l * v, clamp((y - d.p[1]) * 1.4, -6, 8));
  }

  // ------------------------------------------------------------ dropper
  private drop(S: Skill, deliver: GoalDef | undefined, wreck: GoalDef | undefined) {
    const g = this.g, d = g.drone, h = this.w.home, empty = g.bombsLeft <= 0 || d.soc < 0.18;
    if (empty && !this.home) { const left = this.targets(), men = left.filter(isMan).length, need = (left.length - men) * 1.3 + men * 0.5; if (!deliver && this.id !== 'novice' && flat(d.p, h) > 150 && (g.stock.strike + g.stock.dropper >= need + 1 || (g.stock.strike > 0 && !men))) { this.leave(); return; } this.home = true; } // R: give this one up and take a fresh drone
    if (this.home) { if (!empty && Math.min(...d.eff) > 0.85) { this.home = false; return; } const D = flat(d.p, h); if (D > 40) { this.cruiseTo(h, S); return; } const v = Math.min(6, D * 0.5), l = D || 1; this.steer((h[0] - d.p[0]) / l * v, (h[2] - d.p[2]) / l * v, D > 2.2 ? clamp((h[1] + 9 - d.p[1]) * 0.7, -5, 5) : d.p[1] - h[1] > 3 ? -3.5 : -1.2, h[0] === d.p[0] ? undefined : undefined); if (d.onGround) { this.c.throttle = 0; this.c.pitch = this.c.roll = this.c.yaw = 0; } return; }
    if (deliver) this.target = { p: [deliver.at![0], this.w.ground(...deliver.at!), deliver.at![1]] }; else if (wreck) { const b = this.standing(wreck); this.target = { p: [b.x, this.w.ground(b.x, b.z), b.z] }; }
    else if (!this.target || gone(this.target) || isSpot(this.target)) { this.target = this.pickTarget(d.p, 7); this.dropOff = null; if (!this.target) { this.idleOver(S); return; } }
    const t = this.target, c = centre(t), D = flat(d.p, c); if (D > 60) { this.cruiseTo(c, S, S.cruise, Math.max(S.high, S.dropFrom)); return; }
    if (!this.dropOff) { this.good = this.r() < S.dropAim * (1 - 0.4 * clamp((0.5 - g.video) / 0.4, 0, 1)); const a = this.r() * 6.283, e = this.good ? this.r() * S.sway * 0.5 : (deliver ? 11 : 5) + this.r() * 5; this.dropOff = [Math.cos(a) * e, 0, Math.sin(a) * e]; }
    const p = g.predict(), v = velocity(t), fall = Math.sqrt(2 * Math.max(2, d.p[1] - c[1]) / 9.8), to: Vec3 = [c[0] + v[0] * fall + this.dropOff[0], c[1], c[2] + v[2] * fall + this.dropOff[2]], ex = to[0] - p[0], ez = to[2] - p[2], e = Math.hypot(ex, ez), cap = clamp(e * 0.55, 0, 9) / (e || 1); let y = this.w.ground(d.p[0], d.p[2]) + S.dropFrom; if (this.open([d.p[0], d.p[1] - 3, d.p[2]], [to[0], d.p[1] - 3, to[2]], 1.5) >= 6) y = d.p[1] + 4;
    this.steer(ex * cap + v[0], ez * cap + v[2], clamp((y - d.p[1]) * 0.7, -5, 7), undefined, this.dodge(S)); this.dropT -= FRAME; if (e < 0.8 + S.sway * 0.5 + (this.still(t) ? 0 : 0.5) && Math.hypot(d.v[0] - v[0], d.v[2] - v[2]) < 2.5 && d.p[1] - c[1] < S.dropFrom + 12 && this.dropT < 0) { g.fire(); this.dropT = this.about(S.dropGap) + (S.waits ? 2 : 0) + (deliver ? 3 : 0); this.dropOff = null; if (!isSpot(t) && !this.still(t)) this.target = null; }
  }

  // ------------------------------------------------------------ Reaper
  private watchFrom(S: Skill) {
    const g = this.g, R = g.reaper!, c = this.c, wreck = this.goals().find((q) => q.kind === 'demolish'), D = g.director!; if (this.fakeAim) { this.fakeAim.t -= FRAME; if (this.fakeAim.t < 0 && (!R.shots.length || !S.waits)) { if (!R.shots.some((s) => !s.to)) this.fakeAim = null; } return; } // watching a shot that was let go too early
    if (S.waits && R.shots.length) return; const taken = (t: Thing) => R.shots.some((s) => s.to === t || flat(s.p[1] > 0 && s.to ? s.to.centre : R.aim, t.pos) < (s.kind === 'gbu' ? 24 : 5));
    // Flak: bank away
    if (this.id !== 'novice' && R.hp < 0.6 && g.units.some((u) => u.def.kind === 'flak' && !u.out && !u.ours && dist(u.pos, R.p) < 1300)) c.yaw = Math.sin(g.time * 0.35) > 0 ? 0.9 : -0.9;
    let to: Vec3; if (wreck) { const b = this.standing(wreck); to = [b.x, 0, b.z]; this.target = null; if (R.shots.length) return; } else { if (!this.target || gone(this.target) || isSpot(this.target) || taken(this.target as Thing)) { const was = this.target; this.target = this.pickTarget(R.aim, this.id === 'novice' ? 7 : 12, taken); if (this.target instanceof Soldier === false && (this.target as Unit | null)?.def.fly && (this.target as Unit).speed > 5 && this.id !== 'novice') this.target = null; if (was !== this.target) this.think = this.about(S.settle); } if (!this.target) { const p = g.units.find((u) => u.def.friend && !u.out); if (p) this.slew(p.pos, S); return; } to = centre(this.target); const v = velocity(this.target); const ahead = 0.3 + (this.id === 'novice' ? 0.45 : this.id === 'decent' ? 0.35 : 0.25); to[0] += v[0] * ahead; to[2] += v[2] * ahead; /* the crosshair is led, or it trails a moving truck for ever */ } void D;
    const want = 2 * Math.atan(S.width / 2 / R.range) * 180 / Math.PI; c.throttle = R.fov > want * 1.12 ? 1 : R.fov < want * 0.88 ? 0 : 0.5; const off = flat(R.aim, to), mine = R.lock && (R.lock as unknown) === this.target;
    if (!wreck && R.lock && !mine && !(!R.lock.ours && !R.lock.out && !taken(R.lock as unknown as Thing))) { if (off > 1) this.slew(to, S, 0.4); return; } if (!wreck && !R.lock) { if (this.letGo > 0) { this.letGo -= FRAME; return; } if (off > Math.max(2.5, R.width * 0.03)) { this.slew(to, S); return; } this.letGo = 0.35; return; } /* the lock comes to a hand that is off the stick */ this.letGo = 0; if (wreck && off > 2) { this.slew(to, S); return; }
    if ((this.think -= FRAME) > 0 || R.cool > 0) return; if (!wreck && !R.lock) return;
    const men = this.targets().filter((x) => flat(x.pos, to) < 24).length, bomb = R.left.gbu > 0 && (wreck ? true : (men >= (this.id === 'novice' ? 5 : 3) && !this.precious(to, 42))); if (R.left.agm <= 0 && !bomb) return; if (wreck && !bomb && this.id !== 'novice' && R.left.agm < 3) return;
    this.good = this.r() < S.lockAim; this.think = this.about(S.settle); this.shots++; if (!this.good && !wreck) { const a = this.r() * 6.283, e = 9 + this.r() * 7; R.lock = null; R.aim[0] += Math.cos(a) * e; R.aim[2] += Math.sin(a) * e; R.aim[1] = this.w.ground(R.aim[0], R.aim[2]); c.roll = 0.06; this.fakeAim = { off: [0, 0, 0], shots: 1, t: 0.5 }; } g.fire(bomb);
  }
  private letGo = 0;
  /** Reaper shots let go */ shots = 0;
  private slew(to: ArrayLike<number>, S: Skill, k = 1) {
    const R = this.g.reaper!, c = this.c, ex = to[0] - R.aim[0], ez = to[2] - R.aim[2], dx = R.aim[0] - R.p[0], dz = R.aim[2] - R.p[2], l = Math.hypot(dx, dz) || 1, fx = dx / l, fz = dz / l, rate = this.id === 'novice' ? 1.6 : this.id === 'decent' ? 2.6 : 4, W = R.width * 0.62, un = (v: number) => { const a = Math.min(1, Math.abs(v)); return Math.sign(v) * (-0.35 + Math.sqrt(0.1225 + 2.6 * a)) / 1.3; };
    c.pitch = clamp(un((ex * fx + ez * fz) * rate * k / W / 1.4), -1, 1); c.roll = clamp(un((-ex * fz + ez * fx) * rate * k / W), -1, 1); if (Math.abs(c.pitch) + Math.abs(c.roll) < 0.06) c.pitch = 0.06; void STORES;
  }
}
