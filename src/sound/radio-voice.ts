import { bank } from './bank';

// People talking on the radio: a narrow band, a bit of bite, a click as the key goes down and a tail as it comes up, and holes torn in it when the link is jammed.
export interface VoiceOptions { /** Higher cuts in on lower; equal waits its turn by replacing nothing */ priority?: number; /** Through the radio, which is the default, or clean */ radio?: boolean; /** 0..1 how broken up the link is; the current jamming if left out */ jam?: number }
/** Gaps in a jammed call: [start, length], in seconds. Nothing below a fifth, a third of it gone at the worst. */
export function tears(seconds: number, jam: number, r: () => number = Math.random): [number, number][] { const out: [number, number][] = []; if (jam < 0.2) return out; let t = 0.15 + r() * 0.4; while (t < seconds - 0.08) { const n = (0.025 + r() * 0.1) * (0.6 + jam); out.push([t, Math.min(n, seconds - t)]); t += n + (0.12 + r() * 0.75) * (1.25 - jam); } return out; }
export class RadioVoice {
  private inn: GainNode; private clean: GainNode; private clips = new Map<string, AudioBuffer | null>(); private loading = new Map<string, Promise<AudioBuffer | null>>(); private now: { s: AudioBufferSourceNode; nodes: AudioScheduledSourceNode[]; g: GainNode; until: number; rank: number } | null = null; private asked = 0;
  constructor(private c: BaseAudioContext, out: AudioNode, /** Called when talk starts, with the moment it ends, so the rest can step back */ private onTalk: (until: number) => void) {
    const hp = c.createBiquadFilter(), hp2 = c.createBiquadFilter(), mid = c.createBiquadFilter(), bite = c.createWaveShaper(), lp = c.createBiquadFilter(), lp2 = c.createBiquadFilter(), post = c.createGain(), comp = c.createDynamicsCompressor(); hp.type = hp2.type = 'highpass'; hp.frequency.value = 310; hp2.frequency.value = 360; mid.type = 'peaking'; mid.frequency.value = 1750; mid.gain.value = 6; mid.Q.value = 0.8; lp.type = lp2.type = 'lowpass'; lp.frequency.value = 2950; lp2.frequency.value = 3300;
    const curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4) / Math.tanh(2.4); } bite.curve = curve; bite.oversample = '2x'; comp.threshold.value = -20; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.12; post.gain.value = 0.62;
    this.inn = c.createGain(); this.inn.connect(hp).connect(hp2).connect(mid).connect(comp).connect(bite).connect(lp).connect(lp2).connect(post).connect(out); this.clean = c.createGain(); this.clean.connect(out);
  }
  /** Fetch a clip ahead of time. Gives its length in seconds, or 0 if there is none. */
  async load(url: string): Promise<number> { return (await this.clip(url))?.duration ?? 0; }
  /** Length of a clip already fetched; undefined before that, or if it is missing */
  length(url: string) { return this.clips.get(url)?.duration; }
  private clip(url: string) { let p = this.loading.get(url); if (!p) { p = fetch(url).then(async (r) => { if (!r.ok || /text\/html/.test(r.headers.get('content-type') ?? '')) return null; return this.c.decodeAudioData(await r.arrayBuffer()); }).catch(() => null).then((b) => { this.clips.set(url, b); return b; }); this.loading.set(url, p); } return p; }
  /** Say something. Gives its length at once if it is known, else 0; a clip still on its way is played if it turns up within a second and a half. */
  say(src: AudioBuffer | string, o: VoiceOptions, jam: number, keyed: boolean): number {
    if (typeof src === 'string') { const b = this.clips.get(src); if (b === undefined) { const t = this.c.currentTime, n = ++this.asked; void this.clip(src).then((x) => { if (x && n === this.asked && this.c.currentTime - t < 1.5) this.say(x, o, jam, true); }); return 0; } if (!b) return 0; src = b; }
    const c = this.c, t = c.currentTime, rank = o.priority ?? 0; if (!src.duration) return 0; if (this.now && this.now.until > t && this.now.rank > rank) return 0; this.stop(); this.asked++;
    const s = c.createBufferSource(), g = c.createGain(), radio = o.radio !== false, nodes: AudioScheduledSourceNode[] = [], T = src.duration, at = t + (radio ? 0.07 : 0); s.buffer = src; s.connect(g).connect(radio ? this.inn : this.clean);
    if (radio) {
      const noise = (when: number, len: number, loud: number) => { const b = bank.get('static'); if (!b) return; const n = c.createBufferSource(), q = c.createGain(); n.buffer = b; n.loop = true; q.gain.setValueAtTime(0, when); q.gain.linearRampToValueAtTime(loud, when + 0.006); q.gain.setValueAtTime(loud, Math.max(when + 0.006, when + len - 0.008)); q.gain.linearRampToValueAtTime(0, when + len); n.connect(q).connect(this.inn); n.start(when, Math.random() * 2); n.stop(when + len + 0.01); nodes.push(n); };
      const J = o.jam ?? jam; if (!keyed) noise(t, 0.05, 0.16); noise(at, T, 0.012 + J * 0.05); noise(at + T, 0.11, 0.2); for (const [a, n] of tears(T, J)) { g.gain.setValueAtTime(0.04, at + a); g.gain.setValueAtTime(1, at + a + n); noise(at + a, n, 0.1 + J * 0.12); }
    }
    s.start(at); const until = at + T + (radio ? 0.12 : 0); this.now = { s, nodes, g, until, rank }; this.onTalk(until); return until - t;
  }
  stop() { const n = this.now; this.asked++; if (!n) return; this.now = null; if (n.until <= this.c.currentTime) return; for (const s of [n.s, ...n.nodes]) try { s.stop(); } catch { /* not begun */ } n.g.gain.cancelScheduledValues(0); this.onTalk(this.c.currentTime); }
  get talking() { return !!this.now && this.now.until > this.c.currentTime; }
}
