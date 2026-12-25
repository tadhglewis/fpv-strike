// Flying lessons: what each step asks for, and what the instructor says while you try. Lines are heard as well as read, so each is a whole sentence, fixed, and written for the ear.
import type { GoalDef } from './missions';
import type { FlightMode, Vec3 } from './physics';
import type { Trick } from './freestyle';
import { heading, type Run } from './course';
import { lasts, type Line } from './radio';

export type SkillId = 'arm' | 'climb' | 'still' | 'goto' | 'face' | 'land' | 'mode' | 'height' | 'roll' | 'flip' | 'gates' | 'dive';
export type Input = 'keys' | 'pad' | 'radio';
/** What the coach can see. */
export interface Eye {
  p: ArrayLike<number>; v: ArrayLike<number>; agl: number; /** 1 level, -1 upside down */ up: number; /** Way the nose points, flat */ nose: Vec3; mode: FlightMode; armed: boolean; grounded: boolean; /** keys, a self-centring gamepad, or a radio whose throttle stays put */ input: Input;
  /** Take-off spot */ home: Vec3; run: Run | null; /** Flown since the last look */ tricks: Trick[]; ground(x: number, z: number): number;
}

/** Said the same way whatever you fly with, or [keyboard, sticks], or [keyboard, gamepad, radio]. */
type Wording = string | [string, string] | [string, string, string];
export const LINES = {
  arm: ['Press Enter to start the motors.', 'Press the arm button to start the motors.', 'Pull the throttle all the way down, then flip the arm switch.'],
  lift: ['Hold W to lift off.', 'Push the throttle up to lift off.'],
  climb3: ['Hold W, and climb to three metres.', 'Raise the throttle, and climb to three metres.'], climb6: ['Hold W, and climb to six metres.', 'Raise the throttle, and climb to six metres.'], climb20: ['Hold W, and climb to twenty metres. Height is time.', 'Raise the throttle, and climb to twenty metres. Height is time.'], climb38: ['Hold W, and keep climbing until you are above the mast.', 'Raise the throttle, and keep climbing until you are above the mast.'],
  gently: ['Gently. Let go of W for a moment.', 'Gently. Ease off the throttle.'],
  low: ['You are too low. Hold W for a moment.', 'You are too low. Add a little throttle.'], high: ['You are too high. Hold S for a moment.', 'You are too high. Ease off the throttle.'],
  nearGround: ['Watch the ground. Hold W.', 'Watch the ground. More throttle.'],
  sinking: ['You are sinking. Tap W.', 'You are sinking. Add some throttle.'], climbing: ['You are climbing. Tap S.', 'You are climbing. Take some throttle off.'],
  slideForward: ['You are sliding forward. Tap the Down arrow.', 'You are sliding forward. Bring the stick back a touch.'], slideBack: ['You are sliding backwards. Tap the Up arrow.', 'You are sliding backwards. Push the stick forward a touch.'],
  slideRight: ['You are sliding to the right. Tap the Left arrow.', 'You are sliding to the right. A touch of left stick.'], slideLeft: ['You are sliding to the left. Tap the Right arrow.', 'You are sliding to the left. A touch of right stick.'],
  backForward: ['It is just ahead of you. Tap the Up arrow.', 'It is just ahead of you. A touch of forward stick.'], backBack: ['It is just behind you. Tap the Down arrow.', 'It is just behind you. A touch of back stick.'], backRight: ['It is just to your right. Tap the Right arrow.', 'It is just to your right. A touch of right stick.'], backLeft: ['It is just to your left. Tap the Left arrow.', 'It is just to your left. A touch of left stick.'],
  steady: ['That is it. Hands off, and let it sit.', 'That is it. Tiny moves, and let it sit.'],
  turnRight: ['Turn right. Hold D.', 'Turn right with the left stick.'], turnLeft: ['Turn left. Hold A.', 'Turn left with the left stick.'],
  slow: ['Slow down. Tap the Down arrow.', 'Slow down. Ease the stick back.'], onward: ['Straight ahead. Hold the Up arrow.', 'Straight ahead. Push the stick forward.'],
  faceHome: ['Turn round until the marker for home is dead ahead.', 'Turn round until the marker for home is dead ahead.'],
  overPad: ['You are over the pad. Tap S, a little at a time.', 'You are over the pad. Lower the throttle slowly.'], tooFast: ['Too fast. Let go of S for a moment.', 'Too fast. Give it a touch more throttle.'], settle: 'Stop sliding before you go down.', offPad: 'You are down, but not on the pad. Hop back over to it.', landed: 'And you are down. Lovely.',
  angle: ['Press M until you are in angle mode.', 'Press the mode button until you are in angle mode.', 'Flip the mode switch to angle.'], acro: ['Press M until you are in acro mode.', 'Press the mode button until you are in acro mode.', 'Flip the mode switch to acro.'],
  hover: 'That is your hover throttle. Remember how it feels.',
  round: 'Keep it coming round.', higher: ['Too low for this. Climb a bit higher first.', 'Too low for this. Climb a bit higher first.'], falling: ['You are falling. Hold W.', 'You are falling. More throttle.'], level: 'Level out, then try again.',
  roll: ['Give it a burst of W, then hold the Right arrow until you are level again.', 'Punch the throttle, then hold full right stick until you are level again.'], flip: ['Give it a burst of W, then hold the Down arrow all the way round.', 'Punch the throttle, then pull the stick right back, all the way round.'],
  gotIt: 'That was it. Nicely done.', there: 'Good. That is the spot.', through: 'You are through. Look for the next one.', clean: 'Lovely line. Keep going.', allGates: 'That is all of them. Well flown.',
  wentPast: 'You went past it. Come round and try again.', wrongWay: 'That was the wrong way through. Come round to the other side.', above: 'Get above the gate first.', drop: ['You are right over it. Hold S, and drop through.', 'You are right over it. Throttle down, and drop through.'],
  tip: ['Now hold S and the Up arrow. Point it at the ground.', 'Now throttle down, and push the stick forward. Point it at the ground.'], fall: 'Let it fall.', pull: ['Pull out now. Hold W and the Down arrow.', 'Pull out now. Throttle up, and stick back.'], whatADrop: 'What a drop.',
  crashed: 'No harm done. You go straight back up.',
} satisfies Record<string, Wording>;
export type LineId = keyof typeof LINES;
const told = (text: string): Line => ({ who: 'coach', text });
export const wording = (id: LineId, input: Input): string => { const l: Wording = LINES[id]; return typeof l === 'string' ? l : l[input === 'keys' ? 0 : input === 'radio' ? l.length - 1 : 1]!; };
/** Every line the instructor can say, once each, for recording. Lessons' closing words are added by spokenFly() in missions-fly.ts. */
export const coachLines = (): Line[] => [...new Set((Object.values(LINES) as Wording[]).flat())].map(told);

const AGAIN = 10, SURE = 0.7;
/** Decides when to speak: only once a fault has lasted, never over the last line unless it is urgent, and never the same thing twice in ten seconds. */
export class Coach<K extends string = LineId> {
  constructor(/** Where the words come from: LINES, unless whoever is teaching has more to say */ private words: (id: K, input: Input) => string = wording as (id: string, input: Input) => string) {}
  /** On screen now, empty for nothing */ line = ''; private want: K | null = null; private held = 0; private busy = 0; private t = 0; private said = new Map<K, number>();
  /** What the pilot needs to hear this moment, or null. Returns a line when it is time to say it. */
  step(want: K | null, now: boolean, input: Input, dt: number): Line | null {
    this.t += dt; this.busy -= dt; if (want !== this.want) { this.want = want; this.held = 0; } else this.held += dt;
    if (this.busy <= 0 && this.line && (!want || this.line !== this.words(want, input))) this.line = '';
    if (!want || (!now && (this.busy > 0 || this.held < SURE)) || (now && this.held < 0.15) || this.t - (this.said.get(want) ?? -99) < AGAIN) return null;
    this.line = this.words(want, input); this.said.set(want, this.t); const l = told(this.line); this.busy = lasts(l); return l;
  }
  get talking() { return this.busy > 0; } wait(dt: number) { this.busy -= dt; }
  /** Praise for a step done, unless those words are still fresh. */
  praise(id: K, input: Input): Line | null { if (this.t - (this.said.get(id) ?? -99) < AGAIN) return null; this.said.set(id, this.t); return this.tell(this.words(id, input)); }
  /** Straight out with it, for praise and endings. */
  tell(text: string): Line { const l = told(text); this.line = text; this.busy = lasts(l) + 0.6; return l; }
}

/** done runs 0 to 1. now: the line cannot wait for the last one to finish. */
export interface Lesson { done: number; say: LineId | null; now?: boolean }
type Skill = (e: Eye, q: GoalDef, m: { t: number; n: number }, dt: number) => Lesson;

/** Where a flat offset lies as seen from the drone: metres ahead and to the right */
export const seen = (e: Eye, x: number, z: number) => { const dx = x - e.p[0], dz = z - e.p[2]; return { ahead: dx * e.nose[0] + dz * e.nose[2], right: -dx * e.nose[2] + dz * e.nose[0], far: Math.hypot(dx, dz) }; };
const back = (ahead: number, right: number): LineId => (Math.abs(ahead) > Math.abs(right) ? (ahead > 0 ? 'backForward' : 'backBack') : right > 0 ? 'backRight' : 'backLeft');
const slide = (e: Eye): LineId => { const f = e.v[0] * e.nose[0] + e.v[2] * e.nose[2], r = -e.v[0] * e.nose[2] + e.v[2] * e.nose[0]; return Math.abs(f) > Math.abs(r) ? (f > 0 ? 'slideForward' : 'slideBack') : r > 0 ? 'slideRight' : 'slideLeft'; };
export const ready = (e: Eye): Lesson | null => (!e.armed ? { done: 0, say: 'arm' } : e.grounded ? { done: 0, say: 'lift' } : null);
/** The way to a spot, one thing at a time: turn, height, then go. */
export function lead(e: Eye, x: number, z: number, y?: number): Lesson {
  const s = seen(e, x, z), a = Math.atan2(s.right, s.ahead) * 57.3, dy = y === undefined ? 0 : y - e.p[1], speed = Math.hypot(e.v[0], e.v[2]), r = ready(e); if (r) return r;
  if (e.agl < 1.2 && dy > -0.5) return { done: 0, say: 'nearGround', now: true }; if (s.far > 6 && Math.abs(a) > 25) return { done: 0, say: a > 0 ? 'turnRight' : 'turnLeft' };
  if (Math.abs(dy) > 2.5 && s.far < 40) return { done: 0, say: dy > 0 ? 'low' : 'high' }; if (s.far < 18 && speed > 9) return { done: 0, say: 'slow', now: true }; return { done: 0, say: speed > 3 ? null : 'onward' };
}
const flip = (kind: 'roll' | 'flip'): Skill => (e, _q, m) => {
  if (e.tricks.some((t) => t.kind.toLowerCase().endsWith(kind) || (kind === 'flip' && t.kind === 'Power loop'))) return { done: 1, say: 'gotIt' };
  const r = ready(e); if (r) return r; if (e.mode !== 'acro') return { done: 0, say: 'acro' }; if (e.up < 0) { m.n = 1; return { done: 0, say: 'round', now: true }; }
  if (e.agl < 12) return e.agl < 5 ? { done: 0, say: 'nearGround', now: true } : { done: 0, say: 'higher' }; if (e.v[1] < -5) return { done: 0, say: 'falling', now: true }; return { done: 0, say: m.n && e.up < 0.6 ? 'level' : kind };
};

export const SKILLS: Record<SkillId, Skill> = {
  arm: (e) => ({ done: e.armed ? 1 : 0, say: e.armed ? null : 'arm' }),
  climb: (e, q) => { const up = q.up ?? 3; if (!e.armed) return { done: 0, say: 'arm' }; if (e.v[1] > 4 && up < 10) return { done: 0, say: 'gently', now: true }; return { done: e.agl >= up ? 1 : 0, say: e.v[1] > 1 && !e.grounded ? null : up > 30 ? 'climb38' : up > 10 ? 'climb20' : up > 4 ? 'climb6' : 'climb3' }; },
  still: (e, q, m, dt) => {
    const at = q.at ?? [e.home[0], e.home[2]], s = seen(e, at[0], at[1]), r = q.r ?? 4, up = q.up ?? 3, speed = Math.hypot(e.v[0], e.v[2]), u = ready(e); if (u) return u;
    const ok = s.far < r && speed < 1.6 && e.agl > up - 1.8 && e.agl < up + 3; m.t = Math.max(0, m.t + (ok ? dt : -dt * 0.5)); const done = Math.min(1, m.t / (q.hold ?? 4));
    return { done, say: done >= 1 ? 'gotIt' : e.agl < up - 1.8 ? 'low' : e.agl > up + 3 ? 'high' : speed > 1.6 ? slide(e) : s.far >= r ? back(s.ahead, s.right) : 'steady' };
  },
  goto: (e, q) => { const [x, z] = q.at!, r = q.r ?? 6, y = q.up === undefined ? undefined : e.ground(x, z) + q.up; if (e.armed && !e.grounded && Math.hypot(x - e.p[0], z - e.p[2]) < r && (y === undefined || Math.abs(y - e.p[1]) < r)) return { done: 1, say: 'there' }; return lead(e, x, z, y); },
  face: (e, q) => { const f = heading(q.to ?? 0), a = Math.atan2(-f[0] * e.nose[2] + f[2] * e.nose[0], f[0] * e.nose[0] + f[2] * e.nose[2]) * 57.3; return ready(e) ?? { done: Math.abs(a) < 12 ? 1 : 0, say: 'faceHome' }; },
  land: (e, q, m, dt) => {
    const at = q.at ?? [e.home[0], e.home[2]], s = seen(e, at[0], at[1]), r = q.r ?? 3.5, speed = Math.hypot(e.v[0], e.v[2]); if (e.grounded && s.far < r) { m.t += dt; return { done: Math.min(1, m.t / 0.8), say: 'landed' }; } m.t = 0;
    if (e.grounded) return { done: 0, say: 'offPad' }; if (s.far > 9) return lead(e, at[0], at[1]); if (s.far > r) return { done: 0, say: back(s.ahead, s.right) }; if (e.v[1] < -2.6 && e.agl < 5) return { done: 0, say: 'tooFast', now: true }; return { done: 0, say: speed > 1.8 ? 'settle' : 'overPad' };
  },
  mode: (e, q) => { const m = (q.tag as FlightMode) ?? 'angle'; return { done: e.mode === m ? 1 : 0, say: e.mode === m ? null : m === 'acro' ? 'acro' : 'angle' }; },
  height: (e, q, m, dt) => {
    const up = q.up ?? 6, ok = e.armed && !e.grounded && Math.abs(e.agl - up) < (q.r ?? 2.5); if (!e.armed) return { done: 0, say: 'arm' }; m.t = Math.max(0, m.t + (ok ? dt : -dt * 0.5)); const done = Math.min(1, m.t / (q.hold ?? 6));
    if (e.v[1] < -1.5) return { done, say: 'sinking', now: e.agl < 3 }; if (e.v[1] > 1.8) return { done, say: 'climbing' }; return { done, say: done >= 1 ? 'gotIt' : ok ? 'hover' : e.agl < up ? 'low' : 'high' };
  },
  roll: flip('roll'), flip: flip('flip'),
  gates: (e) => {
    const r = e.run; if (!r) return { done: 1, say: null }; const done = r.done ? 1 : r.gate / r.of, g = r.target; if (!g) return { done, say: 'allGates' }; const u = ready(e); if (u) return { ...u, done }; if (r.missed) return { done, say: 'wentPast' }; if (r.back) return { done, say: 'wrongWay' }; if (r.since < 1.6 && r.gate) return { done, say: r.gate % 2 ? 'through' : 'clean' };
    // Come at it from in front, not from the side
    const off = (e.p[0] - g.p[0]) * g.f[0] + (e.p[2] - g.p[2]) * g.f[2], far = Math.hypot(e.p[0] - g.p[0], e.p[2] - g.p[2]); if (g.def.kind === 'dive') return far < 5 ? { done, say: e.p[1] > g.p[1] ? 'drop' : 'above' } : { ...lead(e, g.p[0], g.p[2], g.p[1] + 5), done };
    if (off > -2 && far > 6) return { ...lead(e, g.p[0] - g.f[0] * 14, g.p[2] - g.f[2] * 14, g.p[1]), done }; if (far < 14 && Math.abs(e.p[1] - g.p[1]) > g.tall * 0.4) return { done, say: e.p[1] < g.p[1] ? 'low' : 'high', now: true }; return { ...lead(e, g.p[0], g.p[2], g.p[1]), done };
  },
  dive: (e, q) => {
    if (e.tricks.some((t) => t.kind === 'Dive')) return { done: 1, say: 'whatADrop' }; const r = ready(e); if (r) return r; if (e.mode === 'assist') return { done: 0, say: 'angle' };
    if (e.v[1] < -6) return e.agl < 6 + (e.v[1] / 5) ** 2 ? { done: 0, say: 'pull', now: true } : { done: 0, say: 'fall' }; return { done: 0, say: e.agl < (q.up ?? 32) ? 'climb38' : 'tip' };
  },
};
