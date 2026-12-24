// Infantry pursuit run for the "trench" mission. Flies the strike quad to the gun line,
// cuts low behind one soldier, follows him while he runs, then closes in and detonates.
import * as T from '/test/playtest.js';

const L = window.lastMile, P = T.PAD, cl = (v, a, b) => Math.min(b, Math.max(a, v));
const { actualRate } = await import('/src/physics.ts');

function invRate(deg, rc) {
  const s = Math.sign(deg), a = Math.abs(deg); let lo = 0, hi = 1;
  if (actualRate(1, ...rc) <= a) return s;
  for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (actualRate(m, ...rc) < a) lo = m; else hi = m; }
  return s * (lo + hi) / 2;
}

export const K = {
  mission: 'trench', target: 9,
  transitAlt: 80, transitSpeed: 27, stageDist: 115, stageAlt: 7.2,
  chaseDist: 10.5, chaseAlt: 2.9, runBeforeHit: 7.5, strikeDist: 2.0,
  liveAt: 45, fov: 88,
};

let loop = null;
const raf = window.requestAnimationFrame.bind(window);
export function takeOver() {
  window.requestAnimationFrame = (f) => {
    if (f.name === 'frame') { loop = f; return 1; }
    return raf(f);
  };
}
export async function waitLoop() { while (!loop) await new Promise((r) => setTimeout(r, 50)); }

/** Velocity-vector autopilot for the game's angle mode, same control law as the stunt harness. */
function guide(vx, vy, vz, hd, yawFFDeg = 0) {
  const d = L.game.drone, R = d.matrix(), h = Math.atan2(-R[2], -R[8]);
  let e = hd - h; e = Math.atan2(Math.sin(e), Math.cos(e));
  const fx = Math.sin(h), fz = Math.cos(h), S = Math.hypot(vx, vz), ex = vx - d.v[0], ez = vz - d.v[2];
  P.axes[1] = cl((ex * fx + ez * fz) * 0.13 + S * 0.012, -1, 1);
  P.axes[0] = cl((-ex * fz + ez * fx) * 0.13, -1, 1);
  const yawDeg = yawFFDeg + cl(e * 57.2958 * 3, -540, 540);
  P.axes[3] = invRate(cl(-yawDeg, -600, 600), d.tune.rates.yaw);
  P.axes[2] = cl((d.hoverThrottle / Math.max(0.5, R[4]) + (vy - d.v[1]) * 0.09) * 2 - 1, -1, 1);
}

/**
 * State machine: climb -> transit -> stage (descend over approach point) -> chase -> strike.
 * Call once per 1/60 s before stepping or rendering the game.
 */
export function pilot(opts = {}) {
  const C = { ...K, ...opts }, g = L.game, d = g.drone, w = L.world, s = g.squad[C.target];
  const s0x = s.pos[0], s0z = s.pos[2], ux = w.home[0] - s0x, uz = w.home[2] - s0z, ul = Math.hypot(ux, uz);
  const stage = [s0x + ux / ul * C.stageDist, s0z + uz / ul * C.stageDist];
  let mode = 'climb', t = 0, flight = 0, runAt = -1, fireAt = -1, fireDone = false, prevT = 0;
  let prev = [s.pos[0], s.pos[2]], closeStart = -1;
  let prevH = null, omegaS = 0;
  let tiltSm = 0;
  const log = [];
  return {
    get mode() { return mode; }, get runAt() { return runAt; }, get fireAt() { return fireAt; },
    get log() { return log; }, get stage() { return stage; },
    /** @returns one of '', 'fire' */
    tick(dt = 1 / 60) {
      t += dt; const svx = (s.pos[0] - prev[0]) / dt, svz = (s.pos[2] - prev[1]) / dt; prev = [s.pos[0], s.pos[2]];
      P.buttons[0].pressed = false;
      if (g.phase !== 'fly') return '';
      const dx = s.pos[0] - d.p[0], dz = s.pos[2] - d.p[2], D = Math.hypot(dx, dz), gy = w.ground(d.p[0], d.p[2]);
      const agl = d.p[1] - gy, hTo = Math.atan2(dx, dz), R = d.matrix(), hHead = Math.atan2(-R[2], -R[8]);
      const losx = dx / (D || 1), losz = dz / (D || 1);
      if (prevH !== null) { let dh = hTo - prevH; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); omegaS += (cl(dh / dt * 57.2958, -180, 180) - omegaS) * 0.4; }
      prevH = hTo;
      const headingErr = Math.atan2(Math.sin(hTo - hHead), Math.cos(hTo - hHead)) * 57.2958;
      if (mode === 'climb') {
        guide(0, cl((gy + C.stageAlt - d.p[1]) * 1.2, -4, 5), 0, hHead);
        if (agl > Math.min(C.stageAlt - 1, 4.2)) mode = 'transit';
      } else if (mode === 'transit') {
        const wx = stage[0] - d.p[0], wz = stage[1] - d.p[2], wd = Math.hypot(wx, wz);
        const sp = Math.min(C.transitSpeed, Math.max(4, wd * 0.65)), wy = gy + C.transitAlt - d.p[1];
        guide(wx / (wd || 1) * sp, cl(wy * 1.1, -7, 8), wz / (wd || 1) * sp, Math.atan2(wx, wz));
        if (wd < Math.max(18, sp * 0.75)) mode = 'stage';
      } else if (mode === 'stage') {
        const sx = stage[0] - d.p[0], sz = stage[1] - d.p[2], sd = Math.hypot(sx, sz);
        const vx = cl(sx * 0.45, -6, 6), vz = cl(sz * 0.45, -6, 6);
        guide(vx, cl((gy + C.stageAlt - d.p[1]) * 1.25, -7, 5), vz, hTo, omegaS);
        if (agl < C.stageAlt + 0.9 && D < C.stageDist + 10) mode = 'chase';
      }
      if (mode === 'chase') {
        let goalD = C.chaseDist;
        if (runAt >= 0 && !fireDone && t - runAt > C.runBeforeHit) {
          if (closeStart < 0) closeStart = t;
          const k = cl((t - closeStart) / 0.85, 0, 1), ease = k * k * (3 - 2 * k);
          goalD = C.chaseDist + (C.strikeDist - C.chaseDist) * ease;
        }
        const closure = cl((D - goalD) * 0.5, -4, 18);
        const vx = svx + losx * closure, vz = svz + losz * closure;
        const targetY = Math.max(gy, w.ground(s.pos[0], s.pos[2])) + C.chaseAlt;
        const vy = cl((targetY - d.p[1]) * 1.5, -6, 5);
        guide(vx, vy, vz, hTo, omegaS);
        // Gimbal tilt: keep the runner framed as he gets close instead of sliding under the nose.
        const tiltWant = cl(4 - Math.atan2(Math.max(0.2, d.p[1] - s.chest[1]), Math.max(0.5, D)) * 57.2958, -32, 0);
        tiltSm += (tiltWant - tiltSm) * 0.08; L.settings.tilt.strike = tiltSm;
        if (!fireDone && runAt >= 0 && closeStart >= 0 && (t - closeStart) > 0.45 && D < 3.25) {
          P.buttons[0].pressed = true; fireDone = true; fireAt = t; return 'fire';
        }
      }
      if (runAt < 0 && s.cur === 'Run') runAt = t;
      if ((flight++ % 30) === 0) log.push({ t: +t.toFixed(1), mode, agl: +agl.toFixed(1), D: +D.toFixed(1), d3: +Math.hypot(D, s.chest[1] - d.p[1]).toFixed(1), sp: +d.speed.toFixed(1), sv: +Math.hypot(svx, svz).toFixed(1), he: +headingErr.toFixed(1), tilt: +tiltSm.toFixed(1), run: s.cur, runAt: runAt < 0 ? -1 : +(t - runAt).toFixed(1), fire: s.alive, ph: g.phase });
      return '';
    },
  };
}

/** Fast, render-free flight used to tune the route and controller. */
export async function rehearse(opts = {}) {
  T.setup(); L.settings.quality = opts.quality ?? 'high'; L.settings.feed = opts.feed ?? 'analog'; L.settings.fov = opts.fov ?? K.fov;
  await L.start(K.mission);
  if (!T.ready('strike')) return { error: 'could not arm', phase: L.game.phase };
  const c = pilot(opts), g = L.game; let i = 0, fired = false;
  for (; i < 60 * 130; i++) {
    const ev = c.tick(1 / 60); L.step(1 / 60); if (ev === 'fire') fired = true;
    if (g.phase === 'lost') break;
  }
  return { log: c.log, mode: c.mode, stage: c.stage, fired, phase: g.phase, i, t: g.flightT, review: g.reviewText,
    drone: g.drone.p.map((v) => +v.toFixed(1)), squad: g.squad.map((s) => ({ x: +s.pos[0].toFixed(1), y: +s.pos[1].toFixed(1), z: +s.pos[2].toFixed(1), alive: s.alive, cur: s.cur })),
    score: g.score, kills: g.kills, notes: g.notes.slice(-5), left: g.primaries.left };
}

function softenSignal(g, loss, base = 0) {
  let v = g.video;
  Object.defineProperty(g, 'video', { get: () => 1 - base - (1 - v) * loss, set: (x) => { v = x; } });
}

/** The game's own synth, rendered offline against the recorded frame clock. */
async function offlineSound(sec) {
  const { Sound } = await import('/src/audio.ts'), Real = window.AudioContext, ctx = new OfflineAudioContext(2, Math.ceil(sec * 48000), 48000);
  let now = 0; Object.defineProperty(ctx, 'currentTime', { get: () => now });
  const snd = new Sound(); snd.volume = 0.8; window.AudioContext = function () { return ctx; };
  try { snd.start(); } finally { window.AudioContext = Real; }
  return { snd, at: (t) => { now = t; }, async wav(len) {
    const b = await ctx.startRendering(), n = Math.min(b.length, Math.round(len * 48000)), ch = [b.getChannelData(0), b.getChannelData(1)]; let pk = 0;
    for (const c of ch) for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(c[i]));
    const k = pk > 0 ? 0.89 / pk : 1, o = new DataView(new ArrayBuffer(44 + n * 4)), s = (a, x) => [...x].forEach((c, i) => o.setUint8(a + i, c.charCodeAt(0)));
    s(0, 'RIFF'); o.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, 2, true); o.setUint32(24, 48000, true); o.setUint32(28, 192000, true); o.setUint16(32, 4, true); o.setUint16(34, 16, true); s(36, 'data'); o.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { const fade = Math.min(1, i / 4800, (n - i) / 24000); o.setInt16(44 + i * 4 + c * 2, ch[c][i] * k * fade * 32767, true); }
    return { data: o.buffer, peak: pk };
  } };
}

export const st = { k: 0, done: false };

/**
 * Fly the pursuit against the real game loop at a fixed 60 fps, posting JPEG frames and a WAV
 * to the local receiver at 5210. `every` > 1 renders only every Nth frame for quick previews.
 */
export async function record(opts = {}) {
  const C = { ...K, ...opts }, every = C.every ?? 1, g0 = window.lastMile;
  T.setup(); g0.settings.quality = C.quality ?? 'high'; g0.settings.feed = C.feed ?? 'analog'; g0.settings.tilt.strike = C.tilt ?? 0; g0.settings.fov = C.fov ?? 88;
  // Park the menu loop before changing mission so no time-varying frames sneak in while the world loads.
  takeOver(); await waitLoop();
  await g0.start(C.mission);
  // Establish a known frame time, then fly the transit with L.step without rendering.
  const nowSync = performance.now() + 100; loop(nowSync);
  const g = g0.game, d = g.drone, w = g0.world, s = g.squad[C.target];
  softenSignal(g, C.loss ?? 0.2, C.base ?? 0);
  if (!T.ready('strike')) throw new Error('Could not arm strike drone: ' + g.phase);

  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080;
  const cx = cv.getContext('2d', { willReadFrequently: true }), view = document.querySelector('#view canvas'), osd = document.getElementById('osd');
  const snap = (n) => {
    cx.drawImage(view, 0, 0, 1920, 1080); cx.drawImage(osd, 0, 0, 1920, 1080);
    const s64 = atob(cv.toDataURL('image/jpeg', 0.93).split(',')[1]), b = new Uint8Array(s64.length);
    for (let j = 0; j < s64.length; j++) b[j] = s64.charCodeAt(j);
    return fetch(`http://127.0.0.1:5210/soldier/${n}`, { method: 'POST', body: new Blob([b], { type: 'text/plain' }) });
  };
  const c = pilot(C), posts = []; let i = 0, k = 0, simK = 0, rv = 0, live = false, reviewAt = -1, fireAt = -1, au = null, liveAt = -1;
  const liveLog = [];
  for (; i < 60 * 130; i++) {
    const ev = c.tick(1 / 60); if (ev === 'fire') fireAt = simK;
    const d3 = Math.hypot(s.pos[0] - d.p[0], s.chest[1] - d.p[1], s.pos[2] - d.p[2]);
    if (!live && g.phase === 'fly' && c.mode === 'chase' && d3 < C.liveAt) {
      live = true; liveAt = simK;
      if (every === 1) { au = await offlineSound(C.audioSec ?? 40); g.snd = au.snd; au.at(0); }
    }
    if (!live) { L.step(1 / 60); if (g.phase !== 'fly') break; continue; }
    if (every > 1 && simK % every !== 0) { simK++; L.step(1 / 60); continue; }
    if (au) au.at(k / 60);
    loop(nowSync + (k + 1) * 1000 / 60);
    if (au) au.snd.update(g.phase === 'fly' ? g.drone : null, g.phase === 'fly' ? 1 - g.video : g.phase === 'lost' ? 1 : 0);
    if ((simK % 30 === 0) || g.phase !== 'fly') liveLog.push({ k, simK, ph: g.phase, d3: +Math.hypot(s.pos[0] - d.p[0], s.chest[1] - d.p[1], s.pos[2] - d.p[2]).toFixed(1), agl: +(d.p[1] - w.ground(d.p[0], d.p[2])).toFixed(1), sp: +d.speed.toFixed(1), sCur: s.cur, alive: s.alive, video: +g.video.toFixed(2) });
    if (g.phase === 'review') { if (reviewAt < 0) reviewAt = k; rv++; }
    posts.push(snap(k)); if (posts.length >= 6) await posts.shift();
    k++; simK++;
    if (g.phase === 'over' || (reviewAt >= 0 && rv >= (C.reviewFrames ?? 195))) break;
  }
  await Promise.all(posts);
  let peak = null;
  if (au) { const wav = await au.wav(k / 60); peak = wav.peak; await fetch('http://127.0.0.1:5210/soldier/audio', { method: 'POST', body: new Blob([wav.data], { type: 'text/plain' }) }); }
  st.k = k; st.done = true;
  return { frames: k, i, liveAt, fireAt, reviewAt, phase: g.phase, review: g.reviewText, result: g.result, kills: g.kills, score: g.score, left: g.primaries.left,
    sAlive: s.alive, sPos: s.pos.map((v) => +v.toFixed(1)), dPos: d.p.map((v) => +v.toFixed(1)), peak, notes: g.notes.slice(-6), log: liveLog };
}
