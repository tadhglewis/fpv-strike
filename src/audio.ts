import type { Drone } from './physics';
/** All sound is synthesised: blade-pass tones per motor, prop wash, wind, blasts and gunfire. */
export class Sound {
  ctx: AudioContext | null = null; master!: GainNode; private motors: { o: OscillatorNode; o2: OscillatorNode; g: GainNode; g2: GainNode }[] = []; private noise!: AudioBuffer; private wash!: GainNode; private washF!: BiquadFilterNode; private wind!: GainNode; private stat!: GainNode; private beepT = 0; volume = 0.6;
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext(); this.master = c.createGain(); this.master.gain.value = this.volume; const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; const eq = c.createBiquadFilter(); eq.type = 'peaking'; eq.frequency.value = 1100; eq.gain.value = 5; lp.connect(eq).connect(this.master);
    for (let i = 0; i < 4; i++) { const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), g2 = c.createGain(); o.type = 'sawtooth'; o2.type = 'square'; g2.gain.value = 0.25; g.gain.value = 0; o.connect(g); o2.connect(g2).connect(g); g.connect(lp); o.start(); o2.start(); this.motors.push({ o, o2, g, g2 }); }
    const loop = (f: BiquadFilterType, hz: number) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const q = c.createBiquadFilter(); q.type = f; q.frequency.value = hz; const g = c.createGain(); g.gain.value = 0; s.connect(q).connect(g).connect(this.master); s.start(); return { q, g }; };
    const w = loop('bandpass', 1500); this.wash = w.g; this.washF = w.q; this.wind = loop('lowpass', 480).g; this.stat = loop('highpass', 1800).g;
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.value = v; }
  /** `remote`: flown from a ground station, so there is no wind in the microphone */
  update(d: Drone | null, noise: number, remote = false) {
    const c = this.ctx; if (!c) return; const t = c.currentTime;
    this.motors.forEach((m, i) => { const om = d ? d.om[i] : 0, f = Math.max(20, om / 6.283 * 3), l = d ? Math.min(1, om / 2600) : 0; m.o.frequency.setTargetAtTime(f, t, 0.012); m.o2.frequency.setTargetAtTime(f / 3, t, 0.012); m.g2.gain.setTargetAtTime(0.25 + (d ? 1 - d.eff[i] : 0) * 2.2, t, 0.05); /* a broken blade growls once a turn */ m.g.gain.setTargetAtTime(0.055 * l * l + (om > 60 ? 0.006 : 0), t, 0.02); });
    const a = d ? d.om.reduce((x, y) => x + y, 0) / 4 / 2600 : 0; this.washF.frequency.setTargetAtTime(900 + a * 2400, t, 0.03); this.wash.gain.setTargetAtTime(a * a * 0.11 + (d ? d.vrs * 0.12 : 0), t, 0.03); this.wind.gain.setTargetAtTime(remote ? 0.05 : d ? Math.min(0.5, (d.speed / 42) ** 2 * 0.5) : 0.02, t, 0.08); this.stat.gain.setTargetAtTime(noise * 0.09, t, 0.02);
  }
  private burst(dur: number, hz: number, end: number, gain: number, delay = 0, type: BiquadFilterType = 'lowpass') { const c = this.ctx; if (!c) return; const t = c.currentTime + delay, s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(hz, t); f.frequency.exponentialRampToValueAtTime(end, t + dur); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  /** A building coming down */
  rumble(dist: number, volume: number) { const g = Math.min(1.1, (volume / 40) ** 0.4 * 30 / (dist + 20)), d = Math.min(3, dist / 340); this.burst(2.6, 420, 45, g, d + 0.15); for (let i = 0; i < 7; i++) this.burst(0.25 + Math.random() * 0.4, 1400 + Math.random() * 1500, 160, g * 0.4, d + 0.3 + i * 0.2 + Math.random() * 0.2); }
  boom(dist: number, size: number) { const g = Math.min(1.6, size ** 0.4 * 26 / (dist + 14)), d = Math.min(3, dist / 340), dull = 1 / (1 + dist / 160); this.burst(1.3 + size * 0.12, 5200 * dull + 300, 60, g, d); this.burst(2.8, 260, 40, g * 0.9, d + 0.03); }
  shot(dist: number) { this.burst(0.13, 4200 / (1 + dist / 90) + 400, 300, Math.min(0.5, 9 / (dist + 12)), dist / 340); }
  beep(f = 1900, len = 0.09, g = 0.05) { const c = this.ctx; if (!c) return; const o = c.createOscillator(), q = c.createGain(); o.type = 'square'; o.frequency.value = f; q.gain.value = g; o.connect(q).connect(this.master); o.start(); o.stop(c.currentTime + len); }
  warn(now: number, every: number) { if (now - this.beepT > every) { this.beepT = now; this.beep(2300, 0.07, 0.03); } }
  /** Squelch tail and chirp ahead of a radio call. */
  radio() { this.burst(0.16, 2600, 1500, 0.1, 0, 'bandpass'); this.beep(1250, 0.05, 0.025); }
  /** One rotor blade passing. */
  chop(dist: number) { const g = Math.min(0.5, 26 / (dist + 30)); this.burst(0.09, 900 / (1 + dist / 260) + 90, 60, g, dist / 340); }
  /** Rocket motor lighting, heard over the crew's headset. */
  whoosh() { this.burst(1.1, 1500, 260, 0.35, 0.1); }
  click() { this.burst(0.05, 3000, 900, 0.3); }
}
