// Radio / gamepad / keyboard input.
// An EdgeTX (or similar) radio in "USB Joystick (HID)" mode shows up in the Gamepad API with its
// output channels as axes. OS and browser disagree about axis order, so everything is remappable
// and the wizard learns the layout by watching which axis moves.

const KEY = 'fpv-strike.input.v1';
export const STICKS = ['throttle', 'yaw', 'pitch', 'roll'] as const;
export const SWITCHES = ['arm', 'fire', 'mode', 'camera'] as const;
export type Stick = (typeof STICKS)[number];
export type SwitchName = (typeof SWITCHES)[number];
export interface AxisMap { axis: number; lo: number; mid: number; hi: number }
export type SwitchMap = { kind: 'button'; index: number; on: number; momentary: boolean }
  | { kind: 'axis'; index: number; on: number; off: number; momentary: boolean };
export interface PadConfig { sticks: Record<Stick, AxisMap>; switches: Partial<Record<SwitchName, SwitchMap>>; calibrated: boolean; centering: boolean; preset?: string }
export interface SwitchEvent { name: SwitchName; on: boolean; momentary: boolean }
export interface Controls extends Record<Stick, number> {
  events: SwitchEvent[]; source: 'radio' | 'keyboard'; id?: string; centering: boolean;
  /** current position of latching switches; absent when unmapped or momentary */
  switches: Partial<Record<SwitchName, boolean>>;
  /** The fire switch, or Space, is held down right now */ held?: boolean;
}
interface InputEvents { key: string; connect: Gamepad; disconnect: Gamepad }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// EdgeTX classic joystick default: channel order AETR
const radioDefault = (): PadConfig => ({
  sticks: {
    roll: { axis: 0, lo: -1, mid: 0, hi: 1 }, pitch: { axis: 1, lo: -1, mid: 0, hi: 1 },
    throttle: { axis: 2, lo: -1, mid: 0, hi: 1 }, yaw: { axis: 3, lo: -1, mid: 0, hi: 1 },
  }, switches: {}, calibrated: false, centering: false,
});
// Ready-made layouts for the RadioMaster Pocket (and other EdgeTX/ELRS radios), channels in AETR order.
// Bluetooth: ExpressLRS sends ch1-8 as X Y Ry Rz Z Rx Slider Slider and ch9-16 as buttons.
// USB: EdgeTX classic mode sends ch1-8 as X Y Z Rx Ry Rz Slider Dial and ch9-32 as buttons.
// Chromium numbers axes by HID usage. Safari numbers them in descriptor order and drops sliders.
export function presetFor(id: string): PadConfig | null {
  const ble = /expresslrs|elrs|e502.*bbab/i.test(id), usb = !ble && /pocket|radiomaster|edgetx|opentx|1209.*4f54/i.test(id);
  if (!ble && !usb) return null;
  const listed = /^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i.test(id); // Safari's "vid-pid-name" form
  const ch = usb ? [0, 1, 2, 3, 4, 5, 6] : listed ? [0, 1, 5, 3, 2, 4, 6] : [0, 1, 4, 5, 2, 3, 6];
  const c = radioDefault(), sw = (index: number): SwitchMap => ({ kind: 'axis', index, on: 1, off: 0, momentary: false }); // top third only, so a 3-position switch at centre is off
  STICKS.forEach((k) => { c.sticks[k].axis = ch[{ roll: 0, pitch: 1, throttle: 2, yaw: 3 }[k]]; });
  c.switches = { arm: sw(ch[4]), mode: sw(ch[5]) }; if (!listed) c.switches.fire = sw(ch[6]);
  c.calibrated = true; c.preset = ble ? 'ELRS Bluetooth' : /pocket/i.test(id) ? 'RadioMaster Pocket USB' : 'EdgeTX USB';
  return c;
}
const padDefault = (): PadConfig => ({
  sticks: {
    yaw: { axis: 0, lo: -1, mid: 0, hi: 1 }, throttle: { axis: 1, lo: 1, mid: 0, hi: -1 },
    roll: { axis: 2, lo: -1, mid: 0, hi: 1 }, pitch: { axis: 3, lo: 1, mid: 0, hi: -1 },
  }, switches: { fire: { kind: 'button', index: 0, on: 1, momentary: true }, arm: { kind: 'button', index: 9, on: 1, momentary: true },
    mode: { kind: 'button', index: 3, on: 1, momentary: true }, camera: { kind: 'button', index: 2, on: 1, momentary: true } },
  calibrated: true, centering: true,
});

export class Input {
  saved: Record<string, PadConfig>; keys = new Set<string>(); kb: Record<Stick, number> = { roll: 0, pitch: 0, yaw: 0, throttle: 0.5 };
  handlers: { [K in keyof InputEvents]?: ((v: InputEvents[K]) => void)[] } = {};
  swPrev: Record<string, boolean> = {}; deadband = 0.012; useKeyboard = false; wizard: Wizard | null = null;
  constructor() {
    this.saved = ((): Record<string, PadConfig> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') || {}; } catch { return {}; } })();
    for (const [id, c] of Object.entries(this.saved)) if (!c.calibrated || c.preset) delete this.saved[id]; // only the user's own calibration is kept
    addEventListener('keydown', (e) => {
      if ((e.target as Element | null)?.closest?.('input,select')) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code); this.emit('key', e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', (e) => this.emit('connect', e.gamepad));
    addEventListener('gamepaddisconnected', (e) => this.emit('disconnect', e.gamepad));
  }
  on<K extends keyof InputEvents>(n: K, f: (v: InputEvents[K]) => void) { ((this.handlers[n] ??= []) as ((v: InputEvents[K]) => void)[]).push(f); }
  emit<K extends keyof InputEvents>(n: K, v: InputEvents[K]) { this.handlers[n]?.forEach((f) => f(v)); }

  pad(): Gamepad | null {
    const pads = [...(navigator.getGamepads?.() || [])].filter((p): p is Gamepad => !!p && p.connected && p.axes.length >= 3);
    // Prefer something that is not a standard-layout gamepad, i.e. a radio
    return pads.find((p) => p.mapping !== 'standard') || pads[0] || null;
  }
  /** Plain-language account of what the browser exposes, for when a radio does not show up */
  diagnose() {
    if (typeof navigator.getGamepads !== 'function') return 'This browser has no gamepad support here. Open the game at localhost or over https.';
    const all = [...navigator.getGamepads()].filter((p): p is Gamepad => !!p);
    if (all.length) return all.map((p) => `${p.id}: ${p.axes.length} axes, ${p.buttons.length} buttons. ${p.axes.map((a) => a.toFixed(2)).join('  ')}`).join('\n');
    return document.hasFocus() ? 'The browser reports no controllers yet. It hides them until a stick or switch moves while this page is in front.' : 'This page is not in focus. Click it, then move a stick.';
  }
  config(pad: Gamepad | null = this.pad()): PadConfig | null {
    if (!pad) return null;
    return (this.saved[pad.id] ||= pad.mapping === 'standard' ? padDefault() : presetFor(pad.id) ?? radioDefault());
  }
  /** Drop the user's calibration for this radio and go back to its preset */
  reset(id: string) { delete this.saved[id]; this.swPrev = {}; this.save(); }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.saved)); } catch { /* private mode */ } }

  static norm(v: number, c: AxisMap) { // -> -1..1, handling reversed channels and off-centre mids
    const up = (c.hi - c.mid) || 1, dn = (c.mid - c.lo) || 1, d = v - c.mid;
    return clamp(Math.sign(d) === Math.sign(up) ? d / up : d / dn, -1, 1);
  }
  static switchOn(pad: Gamepad, s: SwitchMap) {
    if (s.kind === 'button') return !!pad.buttons[s.index]?.pressed === !!s.on;
    return s.on > s.off ? pad.axes[s.index] > (s.on + s.off) / 2 : pad.axes[s.index] < (s.on + s.off) / 2;
  }

  // Called once per frame. Returns stick state plus edge-triggered switch events.
  read(dt: number): Controls {
    const pad = this.pad(), out: Controls = { switches: {}, events: [], source: 'keyboard', roll: 0, pitch: 0, yaw: 0, throttle: 0, centering: true, held: this.keys.has('Space') };
    if (this.wizard) this.wizard.update(pad, dt);
    if (pad && !this.useKeyboard) {
      const c = this.config(pad)!;
      out.source = 'radio'; out.id = pad.id; out.centering = c.centering;
      for (const k of STICKS) {
        const s = c.sticks[k]; let v = Input.norm(pad.axes[s.axis] ?? 0, s);
        if (k !== 'throttle') { const d = c.centering ? 0.06 : this.deadband; v = Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d); }
        out[k] = k === 'throttle' ? (v + 1) / 2 : v;
      }
      for (const k of SWITCHES) {
        const s = c.switches[k]; if (!s) continue;
        const on = Input.switchOn(pad, s), key = pad.id + k; if (k === 'fire' && on) out.held = true;
        if (this.swPrev[key] !== undefined && on !== this.swPrev[key]) out.events.push({ name: k, on, momentary: !!s.momentary });
        this.swPrev[key] = on; if (!s.momentary) out.switches[k] = on;
      }
    } else {
      const K = (a: string, b: string) => (this.keys.has(a) ? 1 : 0) - (this.keys.has(b) ? 1 : 0);
      const go = (k: Stick, target: number, rate: number) => { const d = target - this.kb[k]; this.kb[k] += Math.sign(d) * Math.min(Math.abs(d), rate * dt); };
      go('roll', K('ArrowRight', 'ArrowLeft'), 3.5); go('pitch', K('ArrowUp', 'ArrowDown'), 3.5);
      go('yaw', K('KeyD', 'KeyA') * 0.55, 3); go('throttle', 0.5 + K('KeyW', 'KeyS') * 0.5, 3);
      Object.assign(out, this.kb);
    }
    return out;
  }
  hasSwitch(n: SwitchName) { const c = this.config(); return !this.useKeyboard && !!c?.switches[n]; }
}

// Step-by-step calibration. The UI renders `wizard.view` and calls next()/skip()/cancel().
interface Step { id: 'rest' | 'range' | Stick | SwitchName; title: string; text: string; manual?: boolean; sw?: boolean }
const STEPS: Step[] = [
  { id: 'rest', title: 'Let go of the sticks', text: 'Centre pitch, roll and yaw, pull throttle all the way down, and put every switch in its off position. Then press Next.', manual: true },
  { id: 'range', title: 'Move both sticks to every corner', text: 'Circle each stick around its full travel two or three times, then return them to rest and press Next.', manual: true },
  { id: 'throttle', title: 'Push throttle to full', text: 'Hold it at the top for a moment.' },
  { id: 'yaw', title: 'Push yaw fully right', text: 'Hold it there for a moment.' },
  { id: 'pitch', title: 'Push pitch fully forward', text: 'Forward means nose down, stick away from you.' },
  { id: 'roll', title: 'Push roll fully right', text: 'Hold it there for a moment.' },
  { id: 'arm', title: 'Flip your arm switch on', text: 'Skip this to arm with the Enter key.', sw: true },
  { id: 'fire', title: 'Flip or press your release switch', text: 'It drops a munition, or detonates a strike drone by hand. Skip to use Space.', sw: true },
  { id: 'mode', title: 'Flip your flight-mode switch', text: 'Off is acro, on is angle. Skip to use the M key.', sw: true },
  { id: 'camera', title: 'Flip a camera switch', text: 'Swaps between the nose and belly cameras. Skip to use the C key.', sw: true },
];
interface Snap { axes: number[]; buttons: boolean[] }
export class Wizard {
  i = 0; hold = 0; waitRest = false; cfg = radioDefault(); used = new Set<number>(); padId = '';
  error: string | null = null; rangeError: string | null = null; btn: { index: number; on: number } | null = null;
  last: Snap | null = null; rest: Snap = { axes: [], buttons: [] }; base: Snap = this.rest;
  min: number[] = []; max: number[] = []; stickAxes: number[] = [];
  constructor(public input: Input, public done: (ok: boolean) => void) {
    input.wizard = this;
  }
  get step() { return STEPS[this.i]; }
  get view() { return { ...this.step, n: this.i + 1, of: STEPS.length, waitRest: this.waitRest, hold: this.hold, error: this.error }; }
  snap(p: Gamepad): Snap { return { axes: [...p.axes], buttons: p.buttons.map((b) => b.pressed) }; }
  update(pad: Gamepad | null, dt: number) {
    if (!pad) { this.error = 'No radio detected. Plug it in, choose USB Joystick on the radio, and move a stick.'; return; }
    if (this.padId && this.padId !== pad.id) return this.cancel();
    this.padId = pad.id; this.error = this.rangeError; const last = this.last = this.snap(pad);
    const s = this.step;
    if (s.id === 'range') last.axes.forEach((v, i) => { this.min[i] = Math.min(this.min[i], v); this.max[i] = Math.max(this.max[i], v); });
    if (s.manual) return;
    if (this.waitRest) { // sticks must return before the next capture; switches re-baseline
      const quiet = last.axes.every((v, i) => !this.stickAxes.includes(i) || Math.abs(v - this.rest.axes[i]) < 0.25);
      if (quiet) { this.waitRest = false; this.base = last; this.hold = 0; }
      return;
    }
    const base = s.sw ? this.base : this.rest;
    let best = -1, bd = 0;
    last.axes.forEach((v, i) => { const d = Math.abs(v - base.axes[i]); if (!this.used.has(i) && (s.sw ? !this.stickAxes.includes(i) : this.stickAxes.includes(i)) && d > bd) { bd = d; best = i; } });
    const need = s.sw ? 0.4 : 0.6 * (s.id === 'throttle' ? 2 : 1) * (this.max[best] - this.min[best]) / 2;
    if (s.sw) {
      const b = last.buttons.findIndex((v, i) => v !== base.buttons[i]);
      if (b >= 0) { // keep watching briefly to tell a momentary button from a latching switch
        this.btn = { index: b, on: last.buttons[b] ? 1 : 0 }; this.hold += dt;
        if (this.hold > 0.6) this.capture({ kind: 'button', ...this.btn, momentary: false });
        return;
      }
      if (this.btn) { const m: SwitchMap = { kind: 'button', ...this.btn, momentary: true }; this.capture(m); return; }
    }
    if (best >= 0 && bd > need) {
      this.hold += dt;
      if (this.hold > 0.45) {
        if (s.sw) this.capture({ kind: 'axis', index: best, on: last.axes[best], off: base.axes[best], momentary: false });
        else {
          const up = last.axes[best] > this.rest.axes[best], lo = this.min[best], hi = this.max[best];
          const mid = s.id === 'throttle' ? (lo + hi) / 2 : this.rest.axes[best];
          this.cfg.sticks[s.id as Stick] = { axis: best, lo: up ? lo : hi, mid, hi: up ? hi : lo };
          this.used.add(best); this.advance();
        }
      }
    } else this.hold = 0;
  }
  capture(sw: SwitchMap) { this.btn = null; this.cfg.switches[this.step.id as SwitchName] = sw; if (sw.kind === 'axis') this.used.add(sw.index); this.advance(); }
  next() {
    if (!this.last) return;
    if (this.step.id === 'rest') { this.rest = this.last; this.min = [...this.last.axes]; this.max = [...this.last.axes]; this.advance(); this.waitRest = false; }
    else if (this.step.id === 'range') {
      this.stickAxes = this.max.map((v, i) => i).filter((i) => this.max[i] - this.min[i] > 0.7);
      if (this.stickAxes.length < 4) { this.rangeError = `Only ${this.stickAxes.length} of 4 stick axes moved far enough. Circle both sticks again.`; return; }
      this.rangeError = null; this.advance();
    }
  }
  skip() { if (this.step.sw) { this.btn = null; this.advance(); } }
  advance() {
    this.hold = 0; this.waitRest = true;
    if (++this.i >= STEPS.length) {
      this.cfg.calibrated = true; this.input.saved[this.padId] = this.cfg; this.input.swPrev = {}; this.input.save(); this.input.wizard = null; this.done(true);
    }
  }
  cancel() { this.input.wizard = null; this.done(false); }
}
