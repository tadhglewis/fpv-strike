// Strike replays, the part you press: the offer after a good hit, the buttons on the results screen, skipping, and saving a clip to a file on this computer.
import type * as THREE from 'three';
import type { Settings } from './settings';
import type { Input } from './input';
import type { Game } from './game';
import type { World } from './world';
import type { Effects } from './effects';
import type { DroneModel } from './drone-model';
import type { ReaperModel } from './reaper';
import type { WarthogModel } from './warthog';
import type { AirframeId } from './physics';
import type { Clip } from './replay';
import { Stage } from './replay-stage';

/** What a browser may be able to write, best first. H.264 plays nearly everywhere. */
const FORMATS = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.4d0033', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
/** The format clips are saved in here, or null when this browser cannot record the picture */
export function clipFormat(): string | null { if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return null; return FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) ?? null; }

/** Records a canvas while a replay runs over it. Nothing leaves the computer: the file goes straight to downloads. */
export class Recorder {
  private rec: MediaRecorder; private parts: Blob[] = []; private keep = false; private stream: MediaStream;
  constructor(canvas: HTMLCanvasElement, private format: string, private name: string, private done: (ok: boolean) => void) {
    this.stream = canvas.captureStream(60); const bits = Math.min(40e6, Math.max(10e6, canvas.width * canvas.height * 60 * 0.13)); this.rec = new MediaRecorder(this.stream, { mimeType: format, videoBitsPerSecond: bits });
    this.rec.ondataavailable = (e) => { if (e.data.size) this.parts.push(e.data); }; this.rec.onstop = () => this.finish(); this.rec.onerror = () => { this.keep = false; this.finish(); }; this.rec.start();
  }
  /** Stop, and hand over the file unless it was cut short. */
  stop(keep: boolean) { this.keep = keep; if (this.rec.state !== 'inactive') this.rec.stop(); }
  private finish() {
    this.stream.getTracks().forEach((t) => t.stop()); const ok = this.keep && this.parts.length > 0; if (ok) { const url = URL.createObjectURL(new Blob(this.parts, { type: this.format.split(';')[0] })), a = document.createElement('a'); a.href = url; a.download = `${this.name}.${this.format.includes('mp4') ? 'mp4' : 'webm'}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3); } this.parts = []; this.done(ok);
  }
}

/** What the player calls it. No fighting words on the flying side. */
const noun = (c: Clip) => ({ strike: 'hit', drop: 'hit', shot: 'hit', trick: 'trick', gap: 'gap', gate: 'gate' })[c.hit.how];
const button = (text: string, f: () => void, cls = '') => { const b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = f; return b; };

export interface ReplayHost { settings: Settings; input: Input; canvas(): HTMLCanvasElement; /** Stop the game and clear the screen for a replay, or give both back */ hold(on: boolean): void }
export class Replays {
  stage = new Stage(); private bar = document.createElement('div'); private chip = button('', () => this.watch()); private g: Game | null = null; private paused = false; private rec: Recorder | null = null; private row: { el: HTMLElement; g: Game; shown: Clip | null } | null = null; private at = 0;
  constructor(private h: ReplayHost) { this.bar.className = 'replay'; this.chip.className = 'offer'; this.bar.hidden = this.chip.hidden = true; document.body.append(this.bar, this.chip); }
  get on() { return this.stage.on; }
  private get wanted() { return this.h.settings.replays !== false; }

  /** A new map has been loaded. */
  open(w: World, fx: Effects, craft: Record<AirframeId, DroneModel>, plane: ReaperModel, hog: WarthogModel) { this.g = null; this.stage.open(w, fx, craft, plane, hog); }
  /** Once a frame, before the game moves. Returns how much game time the replay moved on by. */
  frame(g: Game | null, paused: boolean, dt: number): number {
    if (g !== this.g) { this.g = g; this.row = null; this.stage.attach(g); } this.paused = paused; this.stage.off = !this.wanted; this.offer(); if (this.row) this.fill(this.row); if (!this.on) return 0;
    if (this.at > 0.4 && !this.h.input.useKeyboard && this.h.input.pad() && this.h.input.read(dt).events.some((e) => e.name === 'fire' && e.on)) { this.stop(); return 0; } this.at += dt; if (!this.stage.done) return this.stage.step(dt); this.finish(); return 0;
  }
  /** Nobody is flying: a drone has been picked up, lost or landed. On the flying side that is a quad standing still with its motors off. */
  private get idle() { const g = this.g; return !!g && (g.phase === 'pick' || g.phase === 'review' || (g.phase === 'fly' && !!g.flying && !g.drone.armed && !g.drone.crashed && g.drone.onGround && g.drone.speed < 0.3)); }
  private offer() { const c = this.stage.fresh, show = !!c && this.wanted && !this.on && !this.paused && this.idle; if (this.chip.hidden === !show) return; this.chip.hidden = !show; if (show) { const k = document.createElement('kbd'); k.textContent = 'V'; this.chip.replaceChildren(k, `Watch that ${noun(c!)}`); } }
  /** True when a key was meant for a replay and nobody else should have it. */
  key(k: string): boolean {
    if (this.on) { const own = (k === 'Enter' || k === 'Space') && document.activeElement instanceof HTMLButtonElement; if (!own && ['Escape', 'KeyV', 'Enter', 'Space', 'NumpadEnter'].includes(k)) this.stop(); return true; } if (k !== 'KeyV' || this.chip.hidden) return false; this.watch(); return true;
  }

  /** For the results screen. It fills itself in, as the last hit may still be settling. */
  results(g: Game): Node { const el = document.createElement('div'); el.className = 'row best'; el.hidden = true; el.dataset.nav = 'best'; this.row = { el, g, shown: null }; this.fill(this.row); return el; }
  private fill(r: { el: HTMLElement; g: Game; shown: Clip | null }) { const c = r.g === this.g && this.wanted ? this.stage.best.list[0] ?? null : null; if (c === r.shown) return; r.shown = c; r.el.hidden = !c; r.el.replaceChildren(...(c ? [button(`Watch best ${noun(c)}`, () => this.watch(this.stage.best.list[0])), ...(clipFormat() ? [button('Save clip', () => this.watch(this.stage.best.list[0], true))] : [])] : [])); }

  /** Play a hit, the last one unless told which, and record it when asked. */
  watch(c: Clip | null = this.stage.fresh, save = false) {
    if (!c || !this.g || !this.wanted) return; this.rec?.stop(false); this.rec = null; if (this.on) this.stage.end(); else this.h.hold(true); if (!this.stage.begin(c)) { this.h.hold(false); return; } this.at = 0; this.chip.hidden = true;
    const f = save ? clipFormat() : null; if (f) try { this.rec = new Recorder(this.h.canvas(), f, `fpv-best-${noun(c)}`, () => undefined); } catch (e) { console.warn('Could not record the clip', e); } this.buttons(c);
  }
  private buttons(c: Clip) { const all = this.stage.best.list, n = all[(all.indexOf(c) + 1) % all.length]; if (this.rec) { const s = document.createElement('span'); s.textContent = 'Saving clip'; this.bar.replaceChildren(s, button('Cancel', () => this.stop())); } else this.bar.replaceChildren(...(clipFormat() ? [button('Save clip', () => this.watch(c, true))] : []), ...(all.length > 1 && n !== c ? [button(`Next ${noun(n)}`, () => this.watch(n))] : []), button('Skip', () => this.stop())); this.bar.hidden = false; }
  /** Leave it early. */
  stop() { this.finish(false); }
  private finish(whole = true) { if (!this.on) return; this.rec?.stop(whole); this.rec = null; this.stage.end(); this.bar.hidden = true; this.h.hold(false); }
}
