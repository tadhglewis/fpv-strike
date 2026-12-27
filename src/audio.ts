import type { Drone } from './physics';
import { bank } from './sound/bank';
import { Crowd, type Ear } from './sound/crowd';
import { Motors, type View } from './sound/motors';
import { air, bearing, blastBake, blastSource, fade, placeOf, Pool, rangeOf, SOURCES, SPEED, type At, type Source, type SourceId, type Voice } from './sound/place';
import { RadioVoice, type VoiceOptions } from './sound/radio-voice';

/** What made a shot. Every call below says what happened and where; how it sounds from here is worked out in this file. */
export type Gunfire = 'rifle' | 'mg' | 'heavy' | 'autocannon' | 'tank' | 'howitzer' | 'launcher' | 'rockets' | 'flak' | 'chopper';
export type Surface = 'dirt' | 'metal' | 'mud' | 'water' | 'wood' | 'wall' | 'glass';
/** Where the sounds are made: the map, the sky, and which side of the game. Nothing is ever fired on the flying side. */
export interface Scene { map: string; sky: string; war: boolean; /** 0..1 how wet the ground is at a point */ mud?: (x: number, z: number) => number }
/** What a collision hits, by the name its collider carries, and what that is made of */
const STUFF: Record<string, string> = { ground: 'dirt', tree: 'wood', crate: 'wood', pole: 'wood', wire: 'wire', glass: 'glass', gate: 'cloth', shelter: 'cloth', wall: 'wall', rubble: 'wall', sandbags: 'dirt', prop: 'metal' };
export const stuffOf = (what: string) => STUFF[what] ?? 'metal';
interface Play { gain?: number; rate?: number; /** Seconds on top of the time the sound takes to get here */ late?: number; /** Metres, if not measured from p */ dist?: number; pan?: number; /** Highest pitch let through */ top?: number; flat?: boolean }
const rand = (a: number, b: number) => a + Math.random() * (b - a), clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/**
 * All sound is made in code: src/sound/shots.ts and loops.ts build it, in a worker, the first time sound is allowed.
 * effects, engines, background -> [ground station filter] -> with the drone's own motors -> [ears ringing] -> [steps back for the radio] -> volume -> limiter. Radio voice and interface sounds join at the volume.
 */
export class Sound {
  ctx: BaseAudioContext | null = null; master!: GainNode; volume = 0.6; voiceVolume = 0.8; /** Most one-shots heard at once */ static readonly ROOM = 26; readonly pool = new Pool(Sound.ROOM); readonly echoes = new Pool(8, 14);
  private fx!: GainNode; private motorBus!: GainNode; private beds!: GainNode; private remote!: BiquadFilterNode; private far!: GainNode; private muffle!: BiquadFilterNode; private duck!: GainNode; private uiBus!: GainNode; private link!: GainNode; private voiceBus!: GainNode; private own!: GainNode; private world!: GainNode; private out!: AudioNode;
  private motors!: Motors; private crowd!: Crowd; private radioVoice!: RadioVoice; private loops = new Map<string, { s: AudioBufferSourceNode; g: GainNode }>(); private moving: { pan: StereoPannerNode; low: BiquadFilterNode; top: number; p: At; to: number; was: number }[] = [];
  private beepT = 0; private last = new Map<string, number>(); private ears: { p: At; from: 'air' | 'station' | 'ground' } = { p: [0, 0, 0], from: 'ground' }; private ear: Ear = { p: [0, 0, 0], m: null, fixed: 60 }; private view: View = 'ground'; private paused = false; private leaves = 0.3; private agl = 0; private seenAt = -9; private at: Scene = { map: '', sky: 'day', war: true }; private menu = false; private jam = 0; private t = 0; private bangT = -99; private birdT = 2; private rumbleT = 3; private heliT = -9; private keyT = -9; private fireT = 0; private numb = 0;

  /** Call from a click or key press. A context can be handed in to render to a file. */
  start(own?: BaseAudioContext) {
    if (this.ctx) { if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') void this.ctx.resume(); return; }
    const c = this.ctx = own ?? new AudioContext(); void bank.load(); const gain = (v = 1) => { const g = c.createGain(); g.gain.value = v; return g; };
    this.master = gain(this.volume); const lim = c.createDynamicsCompressor(), roof = c.createWaveShaper(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.16;
    // The limiter lets the first milliseconds of a bang through; this rounds them off below full scale
    const curve = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); } roof.curve = curve; const half = gain(0.5); this.master.connect(lim).connect(half).connect(roof).connect(c.destination);
    this.duck = gain(); this.duck.connect(this.master); this.uiBus = gain(0.8); this.uiBus.connect(this.master); this.voiceBus = gain(this.voiceVolume); this.voiceBus.connect(this.master); this.link = gain(); this.link.connect(this.duck);
    this.muffle = c.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000; this.muffle.Q.value = 0.3; this.muffle.frequency.automationRate = 'k-rate'; this.muffle.connect(this.duck); this.far = gain(); this.remote = c.createBiquadFilter(); this.remote.type = 'lowpass'; this.remote.frequency.value = 20000; this.remote.Q.value = 0.3; this.remote.frequency.automationRate = 'k-rate'; this.world = gain(); this.remote.connect(this.far).connect(this.world).connect(this.muffle);
    this.fx = gain(); this.fx.connect(this.remote); this.motorBus = gain(); this.motorBus.connect(this.remote); this.beds = gain(); this.beds.connect(this.remote); this.own = gain(0.4); this.own.connect(this.muffle); this.out = roof;
    this.motors = new Motors(c, this.own); this.crowd = new Crowd(c, this.motorBus); this.radioVoice = new RadioVoice(c, this.voiceBus, (until) => {
      // The fight steps back a long way, or nobody could follow a word of it. Your own drone only a little, since you fly by it
      const t = c.currentTime; for (const [n, to] of [[this.duck, 0.36], [this.world, 0.5], [this.link, 0.7]] as const) { const g = n.gain; g.cancelScheduledValues(t); if (until > t) g.setTargetAtTime(to, t, 0.05); g.setTargetAtTime(1, Math.max(t, until), 0.22); }
    });
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  setVoice(v: number) { this.voiceVolume = v; if (this.ctx) this.voiceBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  // ------------------------------------------------------------ where and what
  /** A new place, or null for the menu. */
  scene(s: Scene | null) { this.menu = !s; this.at = s ?? { ...this.at, war: false }; this.crowd?.clear(); this.numb = 0; this.bangT = -99; if (this.ctx) { const t = this.ctx.currentTime, f = this.muffle.frequency; f.cancelScheduledValues(t); f.setTargetAtTime(20000, t, 0.05); this.radioVoice.stop(); } }
  /** Where the player hears from: in the air with the drone, in the Reaper's ground station far from everything, or standing by the pad. */
  listen(p: At, from: 'air' | 'station' | 'ground') { this.ears.p = p; this.ears.from = from; this.place(); }
  /** The camera's world matrix, so that left is left, and what kind of view it is. Every frame. */
  hear(o: { cam: At; view?: View; paused?: boolean; /** Metres above ground */ agl?: number; /** 0..1 how much foliage is around */ leaves?: number }) { this.ear.m = o.cam; this.view = o.view ?? this.view; if (this.paused !== !!o.paused) { this.paused = !!o.paused; this.radioVoice?.hold(this.paused); } this.agl = o.agl ?? 0; this.leaves = o.leaves ?? 0.3; this.seenAt = this.ctx?.currentTime ?? 0; this.place(); }
  private place() { const e = this.ears, m = this.ear.m, seen = m && (this.ctx?.currentTime ?? 0) - this.seenAt < 1; this.ear.fixed = e.from === 'station' ? 130 : e.from === 'ground' && !seen ? 60 : null; if (e.from === 'ground' && seen) { this.eye[0] = m[12]; this.eye[1] = m[13]; this.eye[2] = m[14]; this.ear.p = this.eye; } else this.ear.p = e.p; }
  private eye = [0, 0, 0];
  private dist(p: At) { const e = this.ear; return e.fixed ?? Math.hypot(p[0] - e.p[0], p[1] - e.p[1], p[2] - e.p[2]); }

  /** Once a frame. `noise` 0..1 is how bad the video link is. `remote`: flown from a ground station, so there is no wind in the microphone. `plane`: flying the Warthog instead of a drone, and whether its gun is going */
  update(d: Drone | null, noise: number, remote = false, plane: { firing: boolean; power: number } | null = null) { try { this.run(d, noise, remote, plane); } catch (e) { /* the game goes on without sound */ if (!this.broken) { this.broken = true; console.error('sound', e); } } }
  private broken = false;
  private burst = false;
  private run(d: Drone | null, noise: number, remote: boolean, plane: { firing: boolean; power: number } | null) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, dt = clamp(t - this.t, 0, 0.1); this.t = t; this.jam = noise; if (t - this.seenAt > 1) this.view = remote ? 'station' : d ? 'onboard' : 'ground'; const station = remote || this.ears.from === 'station' || this.view === 'station', view: View = station ? 'station' : this.view, set = (p: AudioParam, v: number, k: number) => p.setTargetAtTime(v, t, k);
    this.motors.update(station || plane ? null : d, view); set(this.remote.frequency, station ? 1300 : 20000, 0.1); set(this.far.gain, station ? 0.42 : 1, 0.1); set(this.fx.gain, this.paused ? 0.3 : 1, 0.1); set(this.motorBus.gain, this.paused || this.menu ? 0 : this.at.war && !station ? 1.6 : 1, 0.1); set(this.own.gain, this.at.war ? 0.6 : 0.4, 0.1); // guns are loud, so on the war side motors and engines have to be too
    if (!this.paused) this.crowd.update(this.ear, dt); if (this.ear.m && this.ear.fixed === null) for (let i = this.moving.length - 1; i >= 0; i--) { const q = this.moving[i]; if (q.to < t) { this.moving[i] = this.moving[this.moving.length - 1]; this.moving.pop(); continue; } const b = bearing(this.ear.m, q.p, this.ear.p); if (Math.abs(b.pan - q.was) < 0.02) continue; q.was = b.pan; set(q.pan.pan, b.pan, 0.04); set(q.low.frequency, q.top * (1 - 0.45 * b.behind), 0.05); }
    this.level('static', this.link, clamp(noise) * 0.085 + (station && d ? 0.008 : 0), 0.03); this.level('turboprop', this.link, station && d && !this.paused ? (this.view === 'chase' ? 0.12 : 0.022) : 0, 0.3); this.level('jet', this.own, plane ? (view === 'chase' ? 0.2 : 0.13) * (0.75 + 0.5 * plane.power) : 0, 0.3); this.strafe(!!plane?.firing); this.backdrop(t, dt, d, station);
  }
  /** The Warthog's gun, for as long as the trigger is held, and the growl rolling away when it is let go */
  private strafe(on: boolean) { this.level('strafe', this.own, on ? 1.35 : 0, on ? 0.012 : 0.025); if (this.burst && !on && !this.paused) this.plain('strafe/end', 0.8, this.own); if (on) this.bangT = this.t; this.burst = on; }
  private level(key: string, out: AudioNode, v: number, k: number) { let l = this.loops.get(key); const c = this.ctx!; if (!l) { if (v < 0.0005) return; const b = bank.get(key); if (!b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g).connect(out); s.start(c.currentTime, Math.random() * b.duration); l = { s, g }; this.loops.set(key, l); } l.g.gain.setTargetAtTime(v, c.currentTime, k); }
  /** Air, leaves, birds, insects, the hum of a city, and on the war side guns beyond the horizon */
  private backdrop(t: number, dt: number, d: Drone | null, station: boolean) {
    const s = this.at, night = s.sky === 'night', flying = !!d && !station && this.view !== 'ground', near = flying ? clamp(1 - this.agl / 70) : 1, k = station ? 0 : (this.menu ? 0.6 : 1) * (flying ? 0.45 : 1), town = placeOf(s.map) === 'city', hush = t - this.bangT < 7 ? 0.15 : 1;
    this.level('bed/wind', this.beds, k * (0.06 + 0.05 * clamp(this.agl / 80)), 0.6); this.level('bed/leaves', this.beds, k * near * (0.018 + 0.075 * this.leaves) * (town ? 0.3 : 1), 0.5); this.level('bed/insects', this.beds, night ? k * near * 0.03 * (town ? 0.3 : 1) * (0.4 + 0.6 * hush) : 0, 0.8); this.level('bed/city', this.beds, town ? k * (s.war ? 0.05 : 0.11) : 0, 0.8);
    if (station || this.paused) return; if ((this.birdT -= dt) < 0) { this.birdT = rand(1.2, 6) * (s.war ? 2.4 : 1) * (town ? 2 : 1); if (!night && near > 0.2 && hush === 1) { const a = rand(0, 6.283), r = rand(12, 70), p = [this.ear.p[0] + Math.cos(a) * r, this.ear.p[1] + 5, this.ear.p[2] + Math.sin(a) * r]; this.shot(`bird/${Math.floor(rand(0, 4))}`, SOURCES.bird, p, { gain: near * (flying ? 0.7 : 1) * rand(0.5, 1), rate: rand(0.92, 1.08) }); } }
    if (s.war && !this.menu && (this.rumbleT -= dt) < 0) { this.rumbleT = Math.random() < 0.45 ? rand(0.3, 1.1) : rand(4, 14); this.shot(Math.random() < 0.6 ? 'howitzer/far' : 'big/far', { ...SOURCES.howitzer, rank: 0.3 }, null, { gain: rand(0.02, 0.055) * (flying ? 0.7 : 1), dist: 0, pan: rand(-0.8, 0.8), top: rand(180, 420), rate: rand(0.75, 1), flat: true }); }
  }

  // ------------------------------------------------------------ one-shots
  /** Forty rifles must not drown everything: one sound of a kind per `gap` seconds, and the pool holds the total down. */
  private may(kind: string, gap: number) { const c = this.ctx; if (!c) return false; const t = c.currentTime; if (t - (this.last.get(kind) ?? -9) < gap) return false; this.last.set(kind, t); return true; }
  private shot(key: string, S: Source, p: At | null, o: Play = {}): Voice | null {
    const c = this.ctx, b = c && bank.get(key); if (!c || !b) return null; const t = c.currentTime, dist = o.dist ?? (p ? this.dist(p) : 0); if (dist > S.reach) return null; const flat = !p || this.ear.fixed !== null, dir = !flat && this.ear.m ? bearing(this.ear.m, p!, this.ear.p) : { pan: 0, behind: 0 }, g = (o.flat ? 1 : fade(S.level, S.r0, dist)) * (o.gain ?? 1); if (g < 0.004) return null;
    const from = t + (o.late ?? 0) + (this.ear.fixed === null && p ? dist / SPEED : 0), rate = o.rate ?? rand(0.955, 1.045), to = from + b.duration / rate, v = this.pool.ask(t, from, to, S.rank * (0.25 + g)); if (!v) return null;
    const s = c.createBufferSource(), low = c.createBiquadFilter(), q = c.createGain(), pan = c.createStereoPanner(), top = Math.min(o.top ?? 19000, air(dist)); s.buffer = b; s.playbackRate.value = rate; low.type = 'lowpass'; low.Q.value = 0.3; low.frequency.automationRate = 'k-rate'; low.frequency.value = top * (1 - 0.45 * dir.behind); q.gain.value = g * (1 - 0.18 * dir.behind); pan.pan.value = o.pan ?? dir.pan; s.connect(low).connect(q).connect(pan).connect(this.fx);
    if (S.wet > 0.02 && this.ear.fixed === null) this.echo(S, g, dist, from);
    s.start(from); s.onended = () => { pan.disconnect(); }; v.cut = () => { const n = c.currentTime; if (from > n) { s.stop(); return; } q.gain.setTargetAtTime(0, n, 0.012); s.stop(n + 0.06); };
    if (!flat && o.pan === undefined && to - t > 0.45) this.moving.push({ pan, low, top, p: [p![0], p![1], p![2]], to, was: dir.pan }); return v;
  }
  /** What the place gives back: field, village, yard or street. A handful at once is plenty, since the next shot covers the last one's echo. */
  private echo(S: Source, g: number, dist: number, from: number) {
    const c = this.ctx!, heavy = S.level >= 0.95, w = heavy ? 'heavy' : 'light', t = c.currentTime, k = g * S.wet * (0.7 + 1.1 * clamp(dist / 260)); if (k < 0.004 || !this.may('tail' + w, heavy ? 0.14 : 0.075)) return; const b = bank.get(`tail/${placeOf(this.at.map)}/${w}`); if (!b) return;
    const rate = rand(0.93, 1.07), v = this.echoes.ask(t, from, from + b.duration / rate, k); if (!v) return; const s = c.createBufferSource(), low = c.createBiquadFilter(), q = c.createGain(); s.buffer = b; s.playbackRate.value = rate; low.type = 'lowpass'; low.Q.value = 0.3; low.frequency.value = air(dist * 1.6); q.gain.value = k; s.connect(low).connect(q).connect(this.fx); s.start(from); s.onended = () => q.disconnect(); v.cut = () => { q.gain.setTargetAtTime(0, c.currentTime, 0.03); s.stop(Math.max(from, c.currentTime) + 0.12); };
  }
  /** A building coming down */
  collapse(p: At, volume: number) { if (!this.may('collapse', SOURCES.collapse.gap)) return; const k = clamp((volume / 40) ** 0.3, 0.45, 1.8), S = { ...SOURCES.collapse, r0: SOURCES.collapse.r0 * k, level: SOURCES.collapse.level * Math.min(1.4, k) }, d = this.dist(p); this.shot(d < 160 ? 'collapse/near' : 'collapse/far', S, p, { late: 0.1, rate: rand(0.92, 1.02) / k ** 0.25 }); this.bangT = this.ctx?.currentTime ?? 0; }
  /** An explosion on the ground, `size` as in Effects.explode. `away` moves it further off. */
  explosion(p: At, size: number, away = 0) {
    if (!this.at.war || !this.may('boom', SOURCES.blast.gap)) return; const S = blastSource(size), d = this.dist(p) + away; this.shot(`${blastBake(size)}/${rangeOf(d, S.r0)}`, S, p, { dist: d, rate: rand(0.93, 1.05) }); this.bangT = this.ctx!.currentTime;
    // Too close: the ears shut for a moment and come back slowly
    const reach = 5 + 7 * Math.max(0, size) ** 0.33; if (this.ear.fixed === null && d < reach) this.deafen(1 - d / reach, d / SPEED);
  }
  private deafen(k: number, late: number) { const t = this.ctx!.currentTime + late, f = this.muffle.frequency, back = 0.7 + 1.3 * k; if (t + back < this.numb) return; this.numb = t + back; f.cancelScheduledValues(t); f.setValueAtTime(20000, t + 0.05); f.exponentialRampToValueAtTime(1900 - 1350 * k, t + 0.16); f.setValueAtTime(1900 - 1350 * k, t + 0.16 + 0.35 * k); f.exponentialRampToValueAtTime(20000, t + 0.2 + back); }
  /** One shot of a weapon at p. */
  gunfire(p: At, w: Gunfire) {
    if (!this.at.war) return; const S: Source = SOURCES[w as SourceId], d = this.dist(p); if (d > S.reach) return; const r = rangeOf(d * rand(0.88, 1.12), S.r0); if (!this.may(w + r, S.gap * (r === 'near' ? 1 : 1.7))) return; this.shot(`${w}/${r}`, S, p, { gain: rand(0.78, 1.12) }); this.bangT = this.ctx!.currentTime;
  }
  /** A round going past the player at p, `miss` metres away. Give the muzzle it came `from` and the snap is heard when the bullet gets here, ahead of the shot itself. */
  nearMiss(p: At, miss: number, from?: At) { if (!this.at.war || !this.may('snap', SOURCES.snap.gap)) return; const late = from ? Math.hypot(from[0] - p[0], from[1] - p[1], from[2] - p[2]) / 850 : 0, pan = rand(0.15, 0.7) * (Math.random() < 0.5 ? -1 : 1); this.shot('snap', SOURCES.snap, p, { dist: miss, late, pan }); if (miss < 3 && Math.random() < 0.6) this.shot('whizz', { ...SOURCES.snap, rank: 1 }, p, { dist: miss, late: late + 0.004, gain: 0.35, pan: -pan * 0.5 }); }
  /** A round striking something */
  impact(p: At, on: Surface, big = 1) { if (!this.may('impact', SOURCES.impact.gap)) return; if (on === 'dirt' && this.at.mud && this.at.mud(p[0], p[2]) > 0.5) on = 'mud'; this.shot(`hit/${on === 'metal' && Math.random() < 0.3 ? 'zing' : on}`, SOURCES.impact, p, { gain: Math.min(2, big ** 0.6), rate: rand(0.88, 1.12) / big ** 0.12 }); }
  /** A flak shell bursting in the air */
  flakBurst(p: At, big = false) { if (!this.at.war || !this.may('burst', SOURCES.burst.gap)) return; const S = SOURCES.burst; this.shot('burst', big ? { ...S, level: 1.5, r0: 40 } : S, p, { rate: rand(0.9, 1.1) * (big ? 0.72 : 1), ...(this.ear.fixed !== null && { dist: big ? 60 : 130 }) }); }
  /** The drone hitting something, by the name of what it hit, at this many metres a second */
  crash(p: At, what: string, speed: number) { if (!this.may('crash', 0.09)) return; const k = clamp(speed / 12, 0.12, 1), S = SOURCES.crash; let on = stuffOf(what); if (on === 'dirt' && this.at.mud && this.at.mud(p[0], p[2]) > 0.5) on = 'mud'; this.shot(`hit/${on}`, S, p, { gain: 0.3 + k, rate: rand(0.93, 1.05) * (1.12 - 0.3 * k) }); if (k > 0.2) this.shot('hit/quad', S, p, { gain: k * 0.8, late: 0.004 }); }
  /** Something solid flashing past close by, `side` -1 left to 1 right */
  whoosh(speed: number, side = 0) { if (!this.may('whoosh', SOURCES.whoosh.gap)) return; const k = clamp((speed - 6) / 26); if (k > 0) this.shot('whoosh', SOURCES.whoosh, null, { gain: 0.35 + 0.85 * k, rate: 0.85 + 0.7 * k, pan: clamp(side, -1, 1) * 0.7, dist: 1 }); }

  // ------------------------------------------------------------ things that keep going
  /** A vehicle's engine, called every frame while it runs: who, where, what kind, and how hard it works (0..1). Speed in m/s and wheelspin 0..1 make it change gear and race. */
  engine(id: object, p: At, kind: string, effort: number, speed?: number, spin?: number) { if (!this.crowd) return; if (kind === 'heli') this.heliT = this.ctx!.currentTime; this.crowd.set(id, p, kind, { effort, speed, spin }); }
  /** It stops. `die`: it was knocked out, so it coughs and runs down. */
  engineOff(id: object, die = false) { if (!this.crowd) return; const e = this.crowd.all.get(id); if (die && e?.live && !e.dying) this.shot('cough', { ...SOURCES.crash, level: 0.6, r0: 14, rank: 2 }, e.p); this.crowd.off(id, die); }
  /** Shells, rockets and bombs on their way, called every frame until they land */
  flyer(id: object, p: At, kind: 'shell' | 'rocket' | 'bomb' | 'drone') { if (this.crowd && (this.at.war || kind === 'drone') && this.ear.fixed === null) this.crowd.set(id, p, kind, { keep: 0.12 }); }
  /** Everything that burns, with its place and how fierce the fire is */
  fires(list: { x: number; y: number; z: number; fire: number; size: number }[]) { if (!this.crowd || this.t - this.fireT < 0.2) return; this.fireT = this.t; for (const f of list) this.crowd.set(f, [f.x, f.y, f.z], 'fire', { effort: clamp(f.fire * 0.6 + f.size * 0.12), speed: 0, keep: 0.6 }); }
  /** One rotor blade passing. Only for callers that do not run the helicopter through engine(). */
  rotor(p: At) { if (this.crowd && this.t - this.heliT > 1) this.crowd.set(p as object, p, 'heli', { effort: 0.6, keep: 0.4 }); }
  get stats() { return { voices: this.pool.at(this.ctx?.currentTime ?? 0), echoes: this.echoes.at(this.ctx?.currentTime ?? 0), echoPeak: this.echoes.peak, peak: this.pool.peak, held: this.pool.list.length, refused: this.pool.refused, cut: this.pool.cut, engines: this.crowd?.playing ?? 0, made: bank.made, ready: bank.ready, took: Math.round(bank.took), stall: +bank.stall.toFixed(1) }; }

  // ------------------------------------------------------------ interface and radio
  private plain(key: string, gain: number, out: AudioNode, rate = 1, late = 0) { const c = this.ctx, b = c && bank.get(key); if (!c || !b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g).connect(out); s.start(c.currentTime + late); s.onended = () => g.disconnect(); }
  beep(f = 1900, len = 0.09, g = 0.05) { const c = this.ctx; if (!c) return; const t = c.currentTime, o = c.createOscillator(), q = c.createGain(); o.type = 'triangle'; o.frequency.value = f * 0.75; q.gain.setValueAtTime(0, t); q.gain.linearRampToValueAtTime(g * 1.5, t + 0.006); q.gain.setValueAtTime(g * 1.5, t + Math.max(0.007, len - 0.02)); q.gain.linearRampToValueAtTime(0, t + len + 0.02); o.connect(q).connect(this.uiBus); o.start(); o.stop(t + len + 0.03); o.onended = () => q.disconnect(); }
  warn(now: number, every: number) { if (now - this.beepT > every) { this.beepT = now; this.beep(2000, 0.07, 0.03); } }
  /** Through a gate: `n` counts up, and the chime climbs with it */
  gate(n = 0) { this.plain('gate', 0.2, this.uiBus, 2 ** ([0, 2, 4, 7, 9][n % 5] / 12)); }
  lap() { this.plain('lap', 0.24, this.uiBus); } finish() { this.plain('finish', 0.28, this.uiBus); } missed() { this.plain('miss', 0.22, this.uiBus); }
  /** Squelch tail and chirp ahead of a radio call. */
  radio() { this.keyT = this.ctx?.currentTime ?? 0; this.plain('squelch', 0.16, this.voiceBus); this.beep(1250, 0.05, 0.018); }
  /** Rocket motor lighting, heard over the crew's headset. */
  hellfire() { if (this.at.war) this.plain('hellfire', 0.42, this.link, 1, 0.1); }
  click() { this.plain('click', 0.3, this.uiBus, rand(0.95, 1.06)); }
  /** Play a recorded line through the radio (or clean), everything else stepping back while it lasts. Gives its length in seconds, 0 if there is nothing to play. A missing clip makes no sound and no fuss. */
  voice(clip: AudioBuffer | string, o: VoiceOptions = {}): number { const c = this.ctx; return c && clip ? this.radioVoice.say(clip, o, clamp(this.jam), c.currentTime - this.keyT < 0.3) : 0; }
  stopVoice() { this.radioVoice?.stop(); }
  /** Fetch a clip ahead of time; resolves to its length, 0 if missing. voiceLength() then gives the same at once. */
  loadVoice(url: string): Promise<number> { return this.radioVoice ? this.radioVoice.load(url) : Promise.resolve(0); }
  voiceLength(url: string) { return this.radioVoice?.length(url); }
  /** Everything that may be said in the mission about to start. Clips from the last one are let go. */
  keepVoices(urls: string[]) { this.radioVoice?.stop(); this.radioVoice?.keep(urls); }
}
