import type { VehicleKind } from './vehicles';

// Everybody who talks on the radio, and the lines that come from events instead of a mission's own script. All of it is plain data, so voices can be recorded from it.

export type Who = 'hq' | 'borova' | 'driver' | 'sensor' | 'coach';
/** `name` is the callsign shown and heard; `voice` is a note for whoever records it. */
export const CAST: Record<Who, { name: string; voice: string }> = {
  hq: { name: 'Anvil', voice: 'Controller at headquarters. Calm, level, a little tired. Never raises their voice.' },
  borova: { name: 'Lantern', voice: 'Ground commander. Close to the fighting, dry sense of humour, quick when it gets bad.' },
  driver: { name: 'Mule', voice: 'Convoy driver. Practical, plain, talks over engine noise.' },
  sensor: { name: 'Kestrel', voice: 'Sensor operator in the Reaper crew. Precise and quiet, almost bored.' },
  coach: { name: 'Wren', voice: 'Flying instructor. Friendly, unhurried. Only on the flying side and in the first flight.' },
};
/** urgent cuts in on whoever is talking; chatter is dropped if it cannot be said soon. */
export type Rank = 'urgent' | 'chatter';
export interface Line { who: Who; text: string; rank?: Rank }
/** A bare string is HQ. */
export type Say = string | Line;
export const line = (s: Say): Line => typeof s === 'string' ? { who: 'hq', text: s } : s;
const by = (who: Who) => (text: string, rank?: Rank): Line => rank ? { who, text, rank } : { who, text };
export const lantern = by('borova'), mule = by('driver'), kestrel = by('sensor'), anvil = by('hq');

/** Things worth a word the first time they happen. A mission may give its own words, or an empty string for silence. */
export type Moment = 'lost' | 'down' | 'bogged' | 'bail' | 'close' | /** About to shoot among homes */ 'homes' | /** One of them has come down, and it was us */ 'ruin';
export const MOMENTS: Record<Moment, Line> = {
  lost: lantern('We\'ve lost a vehicle! Shit! Keep them off the rest!', 'urgent'), down: lantern('Man down! We\'re pulling him back!', 'chatter'), bogged: anvil('One of theirs is stuck in the mud.', 'chatter'),
  bail: anvil('The crew is getting out and running.', 'chatter'), close: lantern('They\'re right on top of us! We need help! Now!', 'urgent'),
  homes: lantern('Those are family homes down there. Mind what you drop.'), ruin: lantern('That was somebody\'s house.'),
};
/** Our people have driven into something that was waiting for them. */
const AMBUSH: Partial<Record<VehicleKind, Line>> = {
  tank: mule('Contact! Contact! Tank! Right beside the road! Back up! Back up!', 'urgent'), apc: mule('Contact! They\'ve got a carrier here! Shit! Get us out of here!', 'urgent'), howitzer: lantern('Shit! That field gun\'s seen us! Get down!', 'urgent'), flak: anvil('Their flak truck has opened fire!', 'urgent'),
};
const TAKEN = mule('Contact! Contact! We\'re taking fire! We\'re taking fire!', 'urgent');
export const ambushLine = (k: VehicleKind) => AMBUSH[k] ?? TAKEN;
export const DECOY = anvil('Not that one. Keep looking.');
export const STOCK: Line[] = [...Object.values(MOMENTS), ...Object.values(AMBUSH), TAKEN, DECOY];

/** Hooks for whoever plays the voices. `seconds` gives the length of a recording if there is one; without it the time is guessed from the words. `speak` answers true if it has a recording, which brings its own radio clicks. */
export const voice: { seconds?: (l: Line) => number | undefined; speak?: (l: Line) => boolean | void; stop?: () => void } = {};
export const lasts = (l: Line) => voice.seconds?.(l) ?? Math.max(1.8, 0.8 + l.text.length * 0.066);

/** One radio net: a line at a time, with a breath between them. */
export class Net {
  now: Line | null = null; private left = 0; private queue: { l: Line; age: number }[] = [];
  constructor(private start: (l: Line) => void = () => {}) {}
  get busy() { return !!this.now || this.queue.length > 0; }
  say(s: Say) {
    const l = line(s); if (!l.text) return; if (l.rank !== 'urgent') { this.queue.push({ l, age: 0 }); return; }
    const n = this.queue.findIndex((q) => q.l.rank !== 'urgent'); this.queue.splice(n < 0 ? this.queue.length : n, 0, { l, age: 0 }); if (this.now && this.now.rank !== 'urgent') { voice.stop?.(); this.now = null; this.left = 0; }
  }
  /** The story has moved on: what nobody has said yet is no longer true. */
  clear() { this.queue = this.queue.filter((q) => q.l.rank === 'urgent'); }
  /** Cut short whoever is talking, and leave a moment of quiet before the next line. */
  hush(quiet = 0) { if (this.now) voice.stop?.(); this.now = null; this.left = quiet; }
  update(dt: number) {
    this.left -= dt; for (const q of this.queue) q.age += dt; if (this.now && this.left <= 0) { this.now = null; this.left = this.queue.length ? 0.7 : 0; }
    if (this.now || this.left > 0) return; this.queue = this.queue.filter((q) => q.l.rank !== 'chatter' || q.age < 4); const q = this.queue.shift(); if (!q) return; this.now = q.l; this.left = lasts(q.l); if (!voice.speak?.(q.l)) this.start(q.l);
  }
}
