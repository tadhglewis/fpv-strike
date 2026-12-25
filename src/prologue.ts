// The first flight: the first few minutes of the game, and the prologue to the campaign. A mission like any other, flown with the coach from the lessons beside you.
// Each step waits for the player. Whoever is stuck gets a hand on the sticks, a little at first and as much as it takes in the end. A crash puts you back in the air where you were.
import { Coach, lead, ready, seen, SKILLS, wording, type Eye, type Input, type LineId } from './coach';
import { steady } from './flying';
import type { Controls } from './input';
import type { Game } from './game';
import type { P2 } from './maps';
import type { GoalDef, MissionDef, StageDef } from './missions';
import type { Mark } from './objectives';
import type { Osd } from './osd';
import type { Drone, Vec3 } from './physics';
import { CAST, lantern, type Line } from './radio';
import type { Unit } from './unit';

/** What Wren says here and nowhere else: [keyboard, gamepad, radio], like LINES in coach.ts */
export const WORDS = {
  lookRight: ['Hold D, and have a look round to the right.', 'Push the left stick to the right, and have a look round.', 'Yaw to the right, and have a look round.'],
  lookLeft: ['Now hold A, and look back to the road.', 'Now push the left stick to the left, and look back to the road.', 'Now yaw to the left, and look back to the road.'],
  road: ['Hold the Up arrow, and follow the road.', 'Push the right stick forward, and follow the road.', 'Push the pitch stick forward, and follow the road.'],
  higher: ['Hold W, and climb to forty metres. We dive from there.', 'Raise the throttle, and climb to forty metres. We dive from there.', 'Raise the throttle, and climb to forty metres. We dive from there.'],
  plunge: ['Hold S and the Up arrow, and dive at the marker.', 'Pull the throttle down, push forward, and dive at the marker.', 'Pull the throttle down, push forward, and dive at the marker.'],
  aim: ['Same again. Put the truck in the middle, and fly right into it.', 'Same again. Put the truck in the middle, and fly right into it.', 'Same again. Put the truck in the middle, and fly right into it.'],
  armKey: ['Press Enter to start the motors.', 'Press Enter to start the motors.', 'Pull the throttle all the way down, then press Enter.'],
  missed: ['You flew past it. Turn round, there is time.', 'You flew past it. Turn round, there is time.', 'You flew past it. Turn round, there is time.'],
  another: ['No harm done. Here is another one.', 'No harm done. Here is another one.', 'No harm done. Here is another one.'],
  hands: ['I have the sticks with you. Watch how it goes.', 'I have the sticks with you. Watch how it goes.', 'I have the sticks with you. Watch how it goes.'],
} satisfies Record<string, [string, string, string]>;
type Word = LineId | keyof typeof WORDS;
const phrase = (id: Word, input: Input): string => id in WORDS ? WORDS[id as keyof typeof WORDS][input === 'keys' ? 0 : input === 'pad' ? 1 : 2] : wording(id as LineId, input);

const FUEL = 'fuel';
/** One step is one stage, so there is one thing to do at a time */
const step = (id: string, text: string, skill: GoalDef['skill'], q: Partial<GoalDef> = {}, more: Partial<StageDef> = {}): StageDef => ({ id, goals: [{ kind: 'skill', text, skill, ...q }], ...more });
const ROAD: P2 = [-66, 450], VILLAGE: P2 = [-44, 235], CROSS: P2 = [8, 22], NORTH: P2 = [0, -118], LOW: P2 = [30, -262];
/** Height flown along the road: over every tree beside it */
const CRUISE = 27, HIGH = 40;
export const PROLOGUE: MissionDef = {
  id: 'prologue', group: 'borova', map: 'lowlands', name: 'First flight', sky: 'day', mode: 'assist', drones: { strike: 99, dropper: 0 }, relay: [0, -200],
  brief: 'Borova has heard engines in the north all night. Go and see.', hint: 'Take your time.', won: 'The rest of the column is still coming for Borova.',
  units: [{ kind: 'truck', variant: 1, name: 'Fuel truck', x: 0, z: 0, tag: FUEL, wait: true, hold: true, route: { road: 0, from: 0.7, to: 0.655, speed: 2.5 } }], squads: [],
  stages: [
    step('arm', 'Start the motors', 'arm', {}, { radio: ['Borova heard engines in the north last night. Go and have a look.'] }),
    step('up', 'Climb to 20 metres', 'climb', { up: 20 }),
    step('right', 'Look right', 'face', { at: [140, 560], up: 22, mark: 'Look' }),
    step('left', 'Look left, to the road', 'face', { at: ROAD, up: CRUISE, mark: 'Road' }),
    step('road', 'Follow the road', 'goto', { at: ROAD, up: CRUISE, r: 20, mark: 'Road' }),
    step('village', 'On to Borova', 'goto', { at: VILLAGE, up: CRUISE, r: 20, mark: 'Borova' }, { radio: [lantern('We can hear you up there. Eight of us, down in the cellars.')] }),
    step('over', 'Over the rooftops', 'goto', { at: CROSS, up: CRUISE, r: 20, mark: 'Crossroads' }, { spawn: [FUEL], radio: [lantern('That was you, right over the roof. It is good to have company.')] }),
    step('north', 'Keep north', 'goto', { at: NORTH, up: CRUISE, r: 20, mark: 'North' }, { radio: ['Keep going north. Something has stopped on that road.'] }),
    step('high', 'Climb to 40 metres', 'climb', { up: HIGH }),
    step('dive', 'Dive at the marker', 'dive', { at: LOW, up: 7, r: 13, mark: 'Dive' }),
    { id: 'strike', go: [FUEL], radio: ['There it is. A fuel truck, all alone, and it is one of theirs.'], goals: [{ kind: 'destroy', tag: FUEL, text: 'Hit the fuel truck' }] },
    { id: 'after', radio: [lantern('They will have seen that all the way to Kesten!'), 'That fuel was for tanks. The tanks will be right behind it.'], goals: [{ kind: 'hold', text: 'Watch it burn' }] },
  ],
};
/** Wren's own lines in the first flight, for the list of everything there is to record. The rest come from the mission and from coach.ts. */
export const spokenPrologue = (): Line[] => [...new Set(Object.values(WORDS).flat())].map((text): Line => ({ who: 'coach', text }));

/** One control, and which way to push it */
export type Axis = 'arm' | 'throttle' | 'yaw' | 'pitch' | 'roll';
export interface Push { axis: Axis; dir: 1 | -1 }
export interface Cue { text: string; push: Push[] }
const cue = (text: string, ...push: [Axis, 1 | -1][]): Cue => ({ text, push: push.map(([axis, dir]) => ({ axis, dir })) });
const UP = cue('CLIMB', ['throttle', 1]), DOWN = cue('LOWER', ['throttle', -1]), RIGHT = cue('TURN', ['yaw', 1]), LEFT = cue('TURN', ['yaw', -1]), AHEAD = cue('FORWARD', ['pitch', 1]), BACK = cue('SLOW DOWN', ['pitch', -1]), DIVE = cue('DIVE', ['throttle', -1], ['pitch', 1]), START = cue('MOTORS ON', ['arm', 1]);
/** What to push for the lines that ask for something */
const CUES: Partial<Record<Word, Cue>> = { arm: START, armKey: START, lift: UP, climb20: UP, higher: UP, low: UP, nearGround: UP, high: DOWN, gently: cue('LET GO'), turnRight: RIGHT, turnLeft: LEFT, lookRight: RIGHT, lookLeft: LEFT, onward: AHEAD, road: AHEAD, slow: BACK, plunge: DIVE };

/** `gap` is how much is left to do, in any unit: while it shrinks, nobody needs help. `aim` is where a helping hand would take the drone. */
interface Task { done: number; say: Word | null; now?: boolean; cue?: Cue | null; gap: number; aim?: Vec3; /** Top speed of the helping hand */ v?: number }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const flat = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const angleTo = (e: Eye, x: number, z: number) => { const s = seen(e, x, z); return Math.atan2(s.right, s.ahead) * 57.3; };

/** Seconds without getting anywhere before help begins, and how long it takes to come in fully */
const PATIENCE = 16, EASE = 9;
/** Helps the player through the first flight. Game makes one for PROLOGUE, as it makes a Flying for the lessons. */
export class Guide {
  private coach = new Coach<Word>(phrase); /** Where the controls come from, set each frame */ input: Input = 'keys'; /** A radio without a switch for it arms from the keyboard */ armSwitch = true;
  /** What to push right now, for the picture on screen */ cue: Cue | null = null; private raw: Record<'throttle' | 'yaw' | 'pitch' | 'roll', number> = { throttle: 0.5, yaw: 0, pitch: 0, roll: 0 };
  /** 0 leaves the player alone, 1 flies the step for them */ help = 0; /** Crashes on this step */ fails = 0; crashes = 0; /** Speed of the hit, in metres a second */ hitAt = 0;
  /** Seconds of flight, results left out */ flown = 0; /** Set once the hit has been watched for long enough */ over = false; /** Slow motion: 1 is ordinary time */ pace = 1;
  /** A camera outside the drone, for the hit and what follows */ look: { at: Vec3; dist: number; height: number; angle: number; fov: number } | null = null;
  private stage = ''; /** Seconds on this step */ private age = 0; private mem = { t: 0, n: 0 }; private best = Infinity; private idle = 0; private task: Task = { done: 0, say: null, gap: 0 }; private safe: Vec3 | null = null; private safeT = 0; private near = Infinity; private grace = 0; private burst = 0; private sunk = 0; private showT = 0; /** How long the right thing has been held: the picture goes once it is plain they have it */ private doing = 0; private told = false;
  constructor(private g: Game) { g.drone.env.wind = [0, 0, 0]; g.drone.env.gust = 0; }

  private get truck(): Unit | undefined { return this.g.units.find((u) => u.def.tag === FUEL); }
  private get goal(): GoalDef { return this.g.director!.stage.goals[0]; }
  /** The stage under way, by name */ get at() { return this.g.director!.stage.id; }

  private eye(): Eye {
    const d = this.g.drone, R = d.matrix(), l = Math.hypot(R[2], R[8]) || 1, ground = this.g.w.ground;
    return { p: d.p, v: d.v, agl: d.p[1] - ground(d.p[0], d.p[2]), up: R[4], nose: [-R[2] / l, 0, -R[8] / l], mode: d.mode, armed: d.armed, grounded: d.onGround, input: this.input, home: this.g.w.home, run: null, tricks: [], ground };
  }
  /** A new step says what it wants at once, over whatever Wren was still saying about the last one. */
  private open() { const w = ({ up: 'climb20', right: 'lookRight', left: 'lookLeft', high: 'higher', dive: 'plunge' } as Record<string, Word>)[this.stage], D = this.g.director!, l = w && this.coach.praise(w, this.input); if (l) D.say(D.who === 'coach' ? { ...l, rank: 'urgent' } : l); }
  /** What this step asks for, and how far along it is. */
  private judge(e: Eye, dt: number): Task {
    const q = this.goal, id = this.at, up = ready(e), spot = (): Vec3 => { const [x, z] = q.at!; return [x, e.ground(x, z) + (q.up ?? 0), z]; };
    if (id === 'after') return { done: 0, say: null, gap: 0 }; if (id !== 'arm' && up) return { ...up, gap: 1e3, aim: [e.p[0], e.p[1] + 6, e.p[2]] };
    switch (id) {
      case 'arm': return { ...SKILLS.arm(e, q, this.mem, dt), gap: 1 };
      case 'up': case 'high': { const s = SKILLS.climb(e, q, this.mem, dt); return { done: s.done, say: id === 'high' ? 'higher' : 'climb20', cue: UP, gap: (q.up! - e.agl) * 3, aim: [e.p[0], e.ground(e.p[0], e.p[2]) + q.up! + 4, e.p[2]] }; }
      case 'right': case 'left': { const p = spot(), a = angleTo(e, p[0], p[2]), off = Math.abs(a); this.mem.t = off < 14 ? this.mem.t + dt : 0; return { done: this.mem.t > 0.35 ? 1 : 0, say: a > 0 ? (id === 'right' ? 'lookRight' : 'turnRight') : id === 'left' ? 'lookLeft' : 'turnLeft', cue: off < 14 ? null : a > 0 ? RIGHT : LEFT, gap: off, aim: [p[0], e.p[1], p[2]], v: 0 }; }
      case 'dive': {
        const p = spot(), D = flat(e.p, p), a = angleTo(e, p[0], p[2]); if (D < q.r! && e.agl < q.up! + 9) return { done: 1, say: 'whatADrop', gap: 0 };
        const slope = (e.p[1] - p[1]) / Math.max(1, D), base = { done: 0, gap: Math.hypot(D, e.p[1] - p[1]), aim: p, v: 15 };
        if (e.agl < 4 && e.v[1] < 1) return { ...base, say: 'nearGround', now: true }; if (D > 8 && Math.abs(a) > 24) return { ...base, say: a > 0 ? 'turnRight' : 'turnLeft' };
        return { ...base, say: 'plunge', cue: slope < 0.12 ? AHEAD : DIVE };
      }
      case 'strike': {
        const u = this.truck; if (!u) return { done: 0, say: null, gap: 0 }; const c = u.centre, D = flat(e.p, c), a = angleTo(e, c[0], c[2]), t = D / 18, yaw = u.yaw, aim: Vec3 = [c[0] - Math.sin(yaw) * u.speed * t, c[1], c[2] - Math.cos(yaw) * u.speed * t];
        const want = c[1] + clamp((D - 12) * 0.22, 0, 14), dy = e.p[1] - want, base = { done: 0, gap: D, aim: [aim[0], want, aim[2]] as Vec3, v: 19 };
        if (e.agl < 1.6 && dy < 0) return { ...base, say: 'nearGround', now: true }; if (Math.abs(a) > (D > 40 ? 20 : 32)) return { ...base, say: this.mem.n ? 'missed' : a > 0 ? 'turnRight' : 'turnLeft', cue: a > 0 ? RIGHT : LEFT };
        return { ...base, say: 'aim', cue: dy > 3 ? DIVE : dy < -3 ? UP : AHEAD };
      }
      default: { // along the road, from marker to marker
        const p = spot(), D = flat(e.p, p), base = { gap: D, aim: p, v: 16 }; if (D < q.r!) return { ...base, done: 1, say: 'there' }; const s = lead(e, p[0], p[2]); if (e.agl < 14) return { ...base, done: 0, say: 'low', now: true };
        return { ...base, done: 0, now: s.now, say: s.say === 'slow' || !s.say || s.say === 'onward' ? 'road' : s.say };
      }
    }
  }

  /** Each frame in the air. */
  update(dt: number) {
    const { g } = this, d = g.drone, D = g.director!, u = this.truck; if (u) u.onBail = null; d.soc = Math.max(d.soc, 0.75); if (!d.crashed) d.eff.fill(1); if (d.crashed) return;
    if (this.stage !== D.stage.id) { this.stage = D.stage.id; this.age = 0; this.mem = { t: 0, n: 0 }; this.best = this.near = Infinity; this.idle = this.help > 0.5 ? PATIENCE - 6 : 0; this.fails = 0; this.told = false; this.open(); }
    const e = this.eye(), t = this.task = this.judge(e, dt); this.flown += dt; this.age += dt; this.grace -= dt;
    // Help comes to whoever has got nowhere for a while, or has crashed a few times here
    if (t.gap < this.best - 4) { this.best = t.gap; if (this.help < 0.1 || this.cue?.push.some((p) => this.held(p))) this.idle = Math.max(0, this.idle - 4); } this.idle = Math.min(PATIENCE + EASE + 1, this.idle + dt); const want = Math.max(clamp((this.idle - PATIENCE) / EASE, 0, 1), clamp((this.fails - 1) * 0.34, 0, 1)); this.help += (want - this.help) * Math.min(1, dt * 2);
    if (this.help > 0.95 && !d.armed) { d.armed = true; g.armedAt = g.time; }
    // Somewhere safe to come back to
    if (e.agl > 8 && d.armed && (this.safeT -= dt) < 0) { this.safeT = 1; this.safe = [...d.p]; }
    if (this.stage === 'strike' && u && !u.out) this.close(u, dt); else this.pace += (1 - this.pace) * Math.min(1, dt * 6);
    this.doing = this.cue?.push.length && this.cue.push.every((p) => this.held(p)) ? this.doing + dt : 0;
    // One voice at a time: Wren waits for the radio, unless it cannot wait
    let say = t.say; if (say === 'arm' && !this.armSwitch) say = 'armKey'; if (this.help > 0.5 && !this.told) { this.told = true; say = 'hands'; } const show = t.cue === undefined ? (say ? CUES[say] ?? null : null) : t.cue; if (show !== this.cue && (this.showT -= dt) < 0) { this.cue = show; this.showT = 0.25; this.doing = 0; }
    const doing = say && CUES[say]?.push; if (doing && doing.length && doing.every((p) => this.held(p))) say = null; // already at it, nothing to say
    if (t.done < 1 && (!D.line || t.now)) { const l = this.coach.step(say, !!t.now, this.input, dt); if (l) D.say(t.now ? { ...l, rank: 'urgent' } : l); }
  }
  /** The last stretch: time slows as the truck fills the picture, and near enough counts. */
  private close(u: Unit, dt: number) {
    const { g } = this, d = g.drone, c = u.centre, D = Math.hypot(d.p[0] - c[0], d.p[1] - c[1], d.p[2] - c[2]), away = ((d.p[0] - c[0]) * d.v[0] + (d.p[1] - c[1]) * d.v[1] + (d.p[2] - c[2]) * d.v[2]) / (D || 1); this.near = Math.min(this.near, D); if (D < 60 && d.speed > 3) this.hitAt = d.speed;
    const slow = D < 34 && away < -6 ? 0.45 : 1; this.pace += (slow - this.pace) * Math.min(1, dt / this.pace * 7); if (D < 5.5 && away > 0) { g.fire(); return; } if (this.near < 25 && D > this.near + 20) { this.near = D; this.mem.n = 1; this.fails++; }
  }
  /** Director asks how a step is going: 1 is done. */
  skill(): number { if (this.truck?.out) return 1; if (this.stage !== this.at || this.g.phase !== 'fly') return 0; const t = this.task; if (t.done >= 1 && this.goal.kind === 'skill' && this.goal.skill === 'face' && this.age < 4.5) return 0; /* long enough to have been told what to do, and to have looked */ if (t.done >= 1 && t.say) { const l = this.coach.praise(t.say, this.input); if (l && !this.g.director!.line) this.g.director!.say(l); } return t.done; }

  /** The controls, once a frame before the drone moves. The switches do one thing here: start the motors. */
  drive(c: Controls, armSwitch: boolean) {
    this.g.drone.mode = 'assist'; this.input = c.source === 'keyboard' ? 'keys' : c.centering ? 'pad' : 'radio'; this.armSwitch = this.input !== 'radio' || armSwitch; for (const e of c.events) if (e.name === 'arm' && e.on) this.g.tryArm(c, true); this.steer(c);
  }
  /** Between the sticks and the drone, always in assist: softer than the real thing, and a helping hand when one is due. */
  private steer(c: Controls) {
    const d = this.g.drone, t = this.task; this.raw = { throttle: c.throttle, yaw: c.yaw, pitch: c.pitch, roll: c.roll }; if (!d.armed || d.crashed) return; if (!d.onGround) steady(d, c); if (this.raw.pitch > -0.05) c.pitch = Math.max(c.pitch, this.stage === 'strike' ? -0.1 : -0.25); /* braking tips the camera up, so not so hard that the view is all sky */
    const free = Math.abs(c.throttle - 0.5) < 0.05, steep = this.stage === 'dive' || this.stage === 'strike', agl = d.p[1] - this.g.w.ground(d.p[0], d.p[2]); if (!steep) c.throttle = 0.5 + (c.throttle - 0.5) * (this.stage === 'high' ? 0.7 : 0.45); c.pitch = clamp(c.pitch, -0.5, steep ? 0.65 : 0.36); c.roll = clamp(c.roll, -0.5, 0.5); c.yaw *= 0.5;
    // Hands off the throttle, it keeps its height over the ground along the road
    if (free && t.say === 'road') c.throttle = 0.5 + clamp((CRUISE - agl) * 0.03, -0.15, 0.2); if (this.grace > 0) { c.throttle = 0.5; c.pitch = c.roll = c.yaw = 0; }
    if (!t.aim) return; const e = this.eye(), far = Math.hypot(t.aim[0] - e.p[0], t.aim[2] - e.p[2]), a = angleTo(e, t.aim[0], t.aim[2]), off = Math.abs(a);
    // Turning settles on what there is to look at, and stays on it while flying there
    if (this.goal.at && far > 25 && this.stage !== 'arm') { if (Math.abs(this.raw.yaw) < 0.08) { if (off < 32) c.yaw = clamp(a / 57.3 * 0.9, -0.3, 0.3); } else if (this.raw.yaw * a > 0) c.yaw *= clamp(off / 28, 0.3, 1); }
    const D = far, pull = this.stage === 'strike' && this.truck && D < 90 && off < 38 ? lerp(0.62, 0.2, D / 90) : 0, k = Math.max(this.help, pull); if (k < 0.02) return;
    const h = pilot(d, e, t.aim, t.v ?? 0, this.stage === 'strike'); for (const x of ['roll', 'pitch', 'yaw', 'throttle'] as const) c[x] = lerp(c[x], h[x], k);
  }

  /** Each frame while the drone is gone: another one after a crash, or the fire, seen from outside. */
  after(dt: number) {
    const { g } = this, u = this.truck, t = g.phaseT, d = g.drone; if (g.phase === 'over') { const L = this.look; if (L) { L.angle += dt * 0.05; const k = Math.min(dt * 5, 7 - this.sunk); this.sunk += k; L.at[1] -= k; L.height += k; } /* lifts the fire clear of the results */ if (u) g.fx.blaze(u.centre, dt); return; } if (g.phase !== 'lost') return;
    if (u && !u.out && this.stage === 'strike' && flat(g.reviewAt, u.pos) < 10) g.damage(u, 2, 'by the blast');
    if (!u?.out) { this.pace = 1; if (t < 1.1) return; this.crashes++; this.fails++; g.launch('strike'); this.back(); return; }
    const c = u.centre; if (!this.look) { const from = Math.atan2(d.p[0] - c[0], d.p[2] - c[2]); if (t < 0.12) { this.pace = 0.5; return; } g.director!.hush(1.2); this.look = { at: [c[0], c[1] + 2, c[2]], dist: 27, height: 5, angle: this.view(c, from), fov: 50 }; }
    // The hit throws up earth. Then the load goes, in two balls of fire over the truck, and burns under a black column
    if (this.burst < 2 && t > 0.4 + this.burst * 0.7) { const k = this.burst++, p: Vec3 = [c[0] + k * 2, c[1] + 2.5, c[2] - k]; g.fx.blaze(c, 0, 1, true); g.fx.explode(p, k ? 2.5 : 5, false); g.snd.explosion(p, k ? 7 : 14); g.fx.shake = Math.max(g.fx.shake, 0.6); }
    if (this.burst) g.fx.blaze(c, dt, Math.max(1, 1.7 - (t - 0.4) * 0.35));
    this.pace = t < 1.1 ? 0.35 : Math.min(1, this.pace + dt * 0.9); const L = this.look; L.angle += dt * 0.09; L.dist += dt * 1.1; L.height += dt * 0.5; L.at[1] = Math.min(c[1] + 6, L.at[1] + dt * 0.8); if (t > 10.5) this.over = true;
  }
  /** Which side to watch from: near the way it came in, with nothing in between. */
  private view(c: Vec3, from: number) { const { w } = this.g; for (const o of [0.6, -0.6, 1.1, -1.1, 0.2, 1.7, -1.7, 2.6]) if ([-0.1, 0.25, 0.6, 0.95].every((q) => { const a = from + o + q, x = c[0] + Math.sin(a) * 34, z = c[2] + Math.cos(a) * 34; return w.sees([x, Math.max(c[1] + 8, w.ground(x, z) + 2), z], [c[0], c[1] + 2, c[2]]); })) return from + o; return from + 0.6; }

  /** In the air again where it went wrong, facing what is next. */
  private back() {
    const { g } = this, { w } = g, d = g.drone, id = this.at, u = this.truck; if (id === 'arm' || (id === 'up' && !this.safe)) { const h = w.home; d.reset([h[0], h[1] + 0.09, h[2]], w.terrain.map.pad.yaw); d.armed = id !== 'arm'; return this.coming(); }
    let [x, , z] = this.safe ?? w.home, high = id === 'dive' ? HIGH : CRUISE; const q = this.goal.at; if (id === 'dive') [x, z] = NORTH; if (id === 'strike' && u) { const l = Math.hypot(u.pos[0] - NORTH[0], u.pos[2] - NORTH[1]) || 1; x = u.pos[0] + (NORTH[0] - u.pos[0]) / l * 115; z = u.pos[2] + (NORTH[1] - u.pos[2]) / l * 115; high = 22; } if (id === 'up') high = 6;
    const to: ArrayLike<number> = id === 'strike' && u ? u.pos : q ? [q[0], 0, q[1]] : [x, 0, z - 1]; d.reset([x, w.ground(x, z) + high, z], Math.atan2(x - to[0], z - to[2])); d.armed = true; d.onGround = false; const hover = Math.sqrt(d.m * 9.80665 / 4 / d.kT); d.om = [hover, hover, hover, hover]; d.rcS[3] = 0.5; d.mode = 'assist'; g.flightT = 2; w.gather(x, z); this.coming();
  }
  private coming() { this.grace = 0.8; this.idle = Math.min(this.idle, PATIENCE); this.best = this.near = Infinity; this.mem = { t: 0, n: 0 }; this.pace = 1; const l = this.coach.praise(this.crashes % 2 ? 'crashed' : 'another', this.input); if (l) this.g.director!.say({ ...l, rank: 'urgent' }); }

  /** Whether the player is pushing this right now */
  private held = (p: Push) => (p.axis === 'arm' ? false : p.axis === 'throttle' ? (this.raw.throttle - 0.5) * p.dir > 0.12 : this.raw[p.axis] * p.dir > 0.12);
  marks(): Mark[] {
    const { w } = this.g, q = this.goal, u = this.truck; if (this.at === 'strike') return u && !u.out ? [{ p: u.centre, n: 'Fuel truck', r: u.model.radius }] : [];
    if (!q.at || !q.mark) return []; return [{ p: [q.at[0], w.ground(q.at[0], q.at[1]) + (q.up ?? 2), q.at[1]], n: q.mark, r: 5, spot: true }];
  }

  /** The control to use, drawn as the thing in the player's hands: keys, a stick, or a switch. Words on the radio stay up while the hit is watched. */
  draw(o: Osd, t: number, subtitles: boolean) {
    const { g } = this, D = g.director!; if (g.phase === 'lost' && this.look) { if (subtitles && D.line) o.subtitle(D.who ? CAST[D.who].name : '', D.line, o.H * 0.86); return; } if (g.phase !== 'fly' || !this.cue || g.drone.crashed || this.doing > 2.4) return;
    const c = this.cue, k = o.k, q = o.g; q.save(); q.globalAlpha = Math.min(1, 6 - this.doing * 2.5); const y = o.H * 0.73, size = 46 * k, gapped = size * 1.25, pulse = 0.5 + 0.5 * Math.sin(t * 5), x0 = o.W / 2 - (c.push.length - 1) * gapped / 2;
    c.push.forEach((p, i) => {
      const x = x0 + i * gapped, held = this.held(p), ink = held ? '#1b1608' : '#fff', fill = held ? '#ffd05e' : 'rgba(18,20,15,.72)'; q.lineWidth = 2 * k; q.strokeStyle = held ? '#ffd05e' : `rgba(255,255,255,${0.55 + pulse * 0.45})`; q.fillStyle = fill; const stick = this.input !== 'keys' && p.axis !== 'arm';
      if (stick) { // the stick, and the way to push it
        const v = p.axis === 'throttle' || p.axis === 'pitch', r = size * 0.62, s = (held ? 1 : pulse) * r * 0.62 * p.dir, dx = v ? 0 : s, dy = v ? -s : 0; q.fillStyle = 'rgba(18,20,15,.72)'; q.beginPath(); q.arc(x, y, r, 0, 7); q.fill(); q.stroke(); q.fillStyle = held ? '#ffd05e' : '#fff'; q.beginPath(); q.arc(x + dx, y + dy, r * 0.32, 0, 7); q.fill(); return;
      }
      const label = keyFor(p, this.input, this.armSwitch), w = Math.max(size, label.length * 13 * k + 22 * k); q.beginPath(); q.roundRect(x - w / 2, y - size / 2, w, size, 7 * k); q.fill(); q.stroke(); q.font = `700 ${(label.length > 1 ? 18 : 24) * k}px "SF Mono", Menlo, Consolas, monospace`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = ink; q.fillText(label, x, y + k);
    });
    const names = this.input === 'keys' || c.push[0]?.axis === 'arm' ? '' : c.push.map((p) => stickFor(p, this.input)).filter((n, i, a) => a.indexOf(n) === i).join(' + '); o.text(names ? `${c.text}  ${names}` : c.text, o.W / 2, c.push.length ? y + size * 0.98 : y, 'center', 16, '#ffd05e'); q.restore();
  }
}
/** The key or button for a push. Only ever the ones on the device in use. */
export const keyFor = (p: Push, input: Input, armSwitch = true): string => p.axis === 'arm' ? (input === 'keys' || !armSwitch ? 'ENTER' : input === 'pad' ? 'START' : 'ARM SWITCH') : ({ throttle: ['W', 'S'], yaw: ['D', 'A'], pitch: ['\u2191', '\u2193'], roll: ['\u2192', '\u2190'] } as const)[p.axis][p.dir > 0 ? 0 : 1];
/** Gamepads have a left and a right stick. Radios come wired both ways, so there the control is named instead. */
export const stickFor = (p: Push, input: Input): string => (input === 'radio' ? p.axis.toUpperCase() : p.axis === 'throttle' || p.axis === 'yaw' ? 'LEFT STICK' : 'RIGHT STICK');

/** A calm pair of hands: turn to it, go to it, at the right height. */
function pilot(d: Drone, e: Eye, aim: Vec3, vmax: number, ram = false): Record<'roll' | 'pitch' | 'yaw' | 'throttle', number> {
  const s = seen(e, aim[0], aim[2]), a = Math.atan2(s.right, s.ahead), v = Math.min(vmax, ram ? vmax : s.far * 0.8) * clamp(1.3 - Math.abs(a) * 1.4, 0, 1), f = d.v[0] * e.nose[0] + d.v[2] * e.nose[2], r = -d.v[0] * e.nose[2] + d.v[2] * e.nose[0], t = Math.max(0.6, s.far / Math.max(4, v)), vy = clamp((aim[1] - d.p[1]) / t * 1.15, -7, 5);
  return { yaw: s.far > 1.5 || !vmax ? clamp(a * 1.1, -0.6, 0.6) : 0, pitch: clamp((v - f) * 0.09 + v * 0.016, -0.6, 0.6), roll: clamp(-r * 0.09, -0.5, 0.5), throttle: clamp(0.5 + vy / (vy > 0 ? 18 : 14), 0, 1) };
}
