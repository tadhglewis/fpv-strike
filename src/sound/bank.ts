import { rng } from '../noise';
import { LOOPED } from './loops';
import { SHOTS } from './shots';

/** Every finished sound, by name, several takes of each. Shared by all contexts and filled once. */
class Bank {
  private takes = new Map<string, AudioBuffer[]>(); private last = new Map<string, number>(); private started: Promise<void> | null = null; /** Longest the page was held up by one step, ms, and how long all of it took */ stall = 0; took = 0; ready = false; made: 'worker' | 'page' = 'worker';
  /** A take that is not the one used last, or nothing while it is still being made */
  get(key: string): AudioBuffer | null { const l = this.takes.get(key); if (!l) return null; let i = Math.floor(Math.random() * l.length); if (l.length > 1 && i === this.last.get(key)) i = (i + 1) % l.length; this.last.set(key, i); return l[i]; }
  get keys() { return [...this.takes.keys()]; } all(key: string) { return this.takes.get(key) ?? []; }
  private keep(key: string, sr: number, ch: Float32Array[]) { const b = new AudioBuffer({ length: ch[0].length, sampleRate: sr, numberOfChannels: ch.length }); ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i)); const l = this.takes.get(key); if (l) l.push(b); else this.takes.set(key, [b]); }
  load(): Promise<void> {
    return this.started ??= new Promise((ok) => {
      const t0 = performance.now(), end = () => { this.took = performance.now() - t0; this.ready = true; ok(); }, timed = (f: () => void) => { const t = performance.now(); f(); this.stall = Math.max(this.stall, performance.now() - t); };
      const page = () => { this.made = 'page'; this.takes.clear(); const jobs = [...SHOTS, ...LOOPED], r = rng(90210); let i = 0; const next = () => { timed(() => { const t = performance.now(); while (i < jobs.length && performance.now() - t < 5) { const j = jobs[i++], { sr, ch } = j.make(r); this.keep(j.key, sr, ch); } }); if (i < jobs.length) setTimeout(next, 12); else end(); }; next(); };
      try {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); w.onerror = () => { w.terminate(); if (!this.ready) page(); };
        w.onmessage = (e: MessageEvent<{ key: string; sr: number; ch: Float32Array[]; end?: boolean }>) => { if (e.data.end) { w.terminate(); end(); } else timed(() => this.keep(e.data.key, e.data.sr, e.data.ch)); };
      } catch { page(); }
    });
  }
}
export const bank = new Bank();
