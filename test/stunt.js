// Stunt run for the "armour" mission: low through the warehouse, climb, backflip, dive on an APC staged at the end of the line.
// In the console: (await import('/test/stunt.js')).record('analog', 0.2). Frames are POSTed to a local receiver on port 5210.
import * as T from '/test/playtest.js';
const L = window.lastMile, P = T.PAD, cl = (v, a, b) => Math.min(b, Math.max(a, v)), X = -62;
let loop = null; const raf = window.requestAnimationFrame.bind(window);
function takeOver() { window.requestAnimationFrame = (f) => { if (f.name === 'frame') { loop = f; return 1; } return raf(f); }; } // only the game's loop
function guide(vx, vy, vz, hd) {
  const d = L.game.drone, R = d.matrix(), h = Math.atan2(-R[2], -R[8]); let e = hd - h; e = Math.atan2(Math.sin(e), Math.cos(e));
  const fx = Math.sin(h), fz = Math.cos(h), S = Math.hypot(vx, vz), ex = vx - d.v[0], ez = vz - d.v[2];
  P.axes[1] = cl((ex * fx + ez * fz) * 0.13 + S * 0.012, -1, 1); P.axes[0] = cl((-ex * fz + ez * fx) * 0.13, -1, 1); P.axes[3] = cl(-e * 1.2, -1, 1);
  P.axes[2] = cl((d.hoverThrottle / Math.max(0.5, R[4]) + (vy - d.v[1]) * 0.09) * 2 - 1, -1, 1); return Math.abs(e);
}
export const K = { tx: 10, tz: -98, turn: 0.75, bank: 0.11, exit: -50, up: 17, fwd: 21, flipAt: 19, exitPitch: -22, divePitch: -45, decel: 1800, lag: 14, kp: 0.05, kd: 0.09, acro: false }, log = [];
const rateStick = (r) => (-70 + Math.sqrt(4900 + 2400 * Math.abs(r))) / 1200 * Math.sign(r); // inverse of the 70/670 Actual rate curve, deg/s
// With K.acro the quad stays in acro for the whole flight (OSD reads ACRO). The run, climb and dive are still planned as tilt
// targets, but the script turns them into rate sticks itself each frame, as a pilot does in acro: same self-levelling law as the FC's angle mode.
const { actualRate } = await import('/src/physics.ts');
const invRate = (deg, rc) => { const s = Math.sign(deg), a = Math.abs(deg); let lo = 0, hi = 1; if (actualRate(1, ...rc) <= a) return s; for (let n = 0; n < 32; n++) { const m = (lo + hi) / 2; if (actualRate(m, ...rc) < a) lo = m; else hi = m; } return s * (lo + hi) / 2; };
const undead = (v, db = 0.012) => (v === 0 ? 0 : Math.sign(v) * (Math.abs(v) * (1 - db) + db)); // the input layer cuts a small deadband and rescales
function toAcro(d, R) {
  const t = d.tune, D = Math.PI / 180, r = P.axes[0], p = P.axes[1], yaw = -actualRate(P.axes[3], ...t.rates.yaw) * D, lim = t.angleLimit * D, a = p * lim, b = r * lim;
  let dx = -Math.sin(b), dy = Math.cos(a) * Math.cos(b), dz = Math.sin(a); const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
  const ux = R[3], uy = R[4], uz = R[5]; let ex = dy * uz - dz * uy, ez = dx * uy - dy * ux;
  if (dx * ux + dy * uy + dz * uz < 0) { const s = Math.hypot(ex, ez) || 1; ex /= s; ez /= s; if (s < 0.05) ez = 1; }
  const sp = [cl(ex * 6.5, -5.5, 5.5) + yaw * ux, yaw * uy, cl(ez * 6.5, -5.5, 5.5) + yaw * uz]; // body rates, rad/s
  P.axes[1] = undead(invRate(-sp[0] / D, t.rates.pitch)); P.axes[3] = undead(invRate(-sp[1] / D, t.rates.yaw)); P.axes[0] = undead(invRate(-sp[2] / D, t.rates.roll));
}
/** The run-in and flip are on one line (x = -62): through the doors, up, one flip that stops level, then a banked right turn into the dive. */
export function stunt() {
  const g = L.game, apc = g.units[3], W = L.world, floor = W.ground(X, -20); let st = 'run', left = 0, rv = 0, q = null, t = 0, v0 = 0; log.length = 0; const f = [0, 0, 0, -1]; if (K.acro) P.axes[5] = -1;
  apc.pos[0] = K.tx; apc.pos[2] = K.tz; apc.yaw = 0; apc.place(0); // staged side-on, off to the right of the flip
  const smooth = (k) => { for (let i = 0; i < 4; i++) f[i] += (P.axes[i] - f[i]) * k, P.axes[i] = f[i]; };
  return (i) => {
    if (g.phase === 'review') return ++rv < 210; if (g.phase !== 'fly') return g.phase === 'lost';
    const d = g.drone, p = d.p, R = d.matrix(), nose = Math.asin(cl(-R[5], -1, 1)) * 57.3; if (i < 30) { P.axes[0] = P.axes[1] = P.axes[3] = 0; P.axes[2] = 0.1; if (K.acro) { P.axes[5] = -1; toAcro(d, R); } return true; }
    const side = cl((X - p[0]) * 1.1, -8, 8); P.axes[5] = st === 'flip' || K.acro ? -1 : 1; t++;
    if (st === 'run') {
      const ahead = Math.max(W.ground(p[0], p[2]), W.ground(X, p[2] - 14), W.ground(X, p[2] - 28)), y = p[2] < 75 ? floor + 4 : ahead + (p[2] > 330 ? 38 : 2.2);
      guide(side, cl((y - p[1]) * 2.2, -9, 9), -27, Math.PI); smooth(0.5); if (p[2] < K.exit) st = 'climb';
    } else if (st === 'climb') {
      guide(side, K.up, -K.fwd, Math.PI); smooth(0.35);
      if (p[1] > floor + K.flipAt) { st = 'flip'; left = 360 + K.exitPitch - nose; q = [...d.q]; t = 0; P.axes[5] = -1; }
    }
    if (st === 'flip') {
      left -= 2 * Math.acos(Math.min(1, Math.abs(q[0] * d.q[0] + q[1] * d.q[1] + q[2] * d.q[2] + q[3] * d.q[3]))) * 57.3; q = [...d.q];
      P.axes[0] = P.axes[3] = 0; P.axes[1] = -rateStick(Math.min(620, Math.sqrt(2 * K.decel * Math.max(0, left - K.lag)))); P.axes[2] = R[4] > 0.4 ? 0.1 : -0.9;
      if (left < K.lag + 2) { st = 'dive'; t = 0; P.axes[5] = 1; v0 = Math.hypot(d.v[0], d.v[2]); f[0] = f[3] = 0; f[1] = -K.exitPitch / 55; f[2] = 0; }
    }
    if (st === 'dive') {
      const c = apc.centre, dx = c[0] - p[0], dy = c[1] - p[1], dz = c[2] - p[2], dist = Math.hypot(dx, dz), h = Math.atan2(-R[2], -R[8]), T0 = K.turn, k = Math.min(1, t / 60 / T0), ease = k * k * (3 - 2 * k), rate = k < 1 ? 6 * k * (1 - k) / T0 : 0;
      const los = Math.atan2(dx, dz), total = los - Math.PI, want = Math.PI + total * ease; let e = want - h; e = Math.atan2(Math.sin(e), Math.cos(e)); const fx = Math.sin(h), fz = Math.cos(h); // total is about -90 deg: a right turn
      const right = -d.v[0] * fz + d.v[2] * fx, fwd = d.v[0] * fx + d.v[2] * fz, off = (-dx * fz + dz * fx) / dist, dive = Math.min(1, t / 60 / (T0 + 0.5)), pitch = K.exitPitch + (K.divePitch - K.exitPitch) * dive;
      const along = (d.v[0] * dx + d.v[2] * dz) / dist, vy = t < 40 ? 0 : cl(dy / dist * Math.max(4, along), -16, 0);
      const yawRate = (total * rate + e * 5) * 57.3; P.axes[3] = cl(-(-70 + Math.sqrt(4900 + 2120 * Math.abs(yawRate))) / 1060 * Math.sign(yawRate), -1, 1);
      f[0] += (cl((fwd * off * 1.5 - right) * K.bank, -0.85, 0.85) * Math.min(1, t / 18) - f[0]) * 0.2; P.axes[0] = f[0]; P.axes[1] = f[1] = -pitch / 55;
      P.axes[2] = f[2] += (cl((d.hoverThrottle / Math.max(0.5, R[4]) + (vy - d.v[1]) * 0.09) * 2 - 1, -1, 1) - f[2]) * 0.2;
    }
    if (K.acro && st !== 'flip') toAcro(d, R);
    const roll = Math.asin(cl(R[1] === undefined ? 0 : R[3], -1, 1)) * 57.3;
    if (st !== 'run' && (i % 6 === 0)) log.push([st, i, +(p[0] - X).toFixed(2), +(p[1] - floor).toFixed(1), +p[2].toFixed(0), 'nose', +nose.toFixed(0), 'roll', +roll.toFixed(0), 'hd', +(Math.atan2(-R[2], -R[8]) * 57.3).toFixed(0), 'miss', +(((g.units[3].centre[0] - p[0]) * d.v[2] - (g.units[3].centre[2] - p[2]) * d.v[0]) / Math.max(1, Math.hypot(d.v[0], d.v[2]))).toFixed(1), 'v', +d.speed.toFixed(0)]);
    return true;
  };
}
/** Fly it without rendering. */
export async function rehearse() { T.setup(); await L.start('armour'); T.ready('strike'); const c = stunt(); let i = 0; for (; i < 4000; i++) { if (c(i) === false) break; L.step(1 / 60); } return [L.game.reviewText, i, log]; }

/** The game's own synth, rendered offline against the video clock. */
async function offlineSound(sec) {
  const { Sound } = await import('/src/audio.ts'), Real = window.AudioContext, ctx = new OfflineAudioContext(2, Math.ceil(sec * 48000), 48000); let now = 0; Object.defineProperty(ctx, 'currentTime', { get: () => now });
  const snd = new Sound(); snd.volume = 0.8; window.AudioContext = function () { return ctx; }; try { snd.start(); } finally { window.AudioContext = Real; }
  return { snd, at: (t) => { now = t; }, async wav(len) {
    const b = await ctx.startRendering(), n = Math.min(b.length, Math.round(len * 48000)), ch = [b.getChannelData(0), b.getChannelData(1)]; let pk = 0; for (const c of ch) for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(c[i])); const k = pk > 0 ? 0.89 / pk : 1;
    const o = new DataView(new ArrayBuffer(44 + n * 4)), s = (a, x) => [...x].forEach((c, i) => o.setUint8(a + i, c.charCodeAt(0))); s(0, 'RIFF'); o.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, 2, true); o.setUint32(24, 48000, true); o.setUint32(28, 192000, true); o.setUint16(32, 4, true); o.setUint16(34, 16, true); s(36, 'data'); o.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { const fade = Math.min(1, i / 4800, (n - i) / 24000); o.setInt16(44 + i * 4 + c * 2, ch[c][i] * k * fade * 32767, true); } return { data: o.buffer, peak: pk };
  } };
}
export const st = { k: 0 };
/** Video loss grows with range in the game. loss scales it, 1 = as in the game, 0 = none, and base adds static everywhere; a demo wants it readable. */
function softenSignal(g, loss, base = 0) { let v = g.video; Object.defineProperty(g, 'video', { get: () => 1 - base - (1 - v) * loss, set: (x) => { v = x; } }); }
export async function record(feed = 'analog', loss = 1, base = 0, every = 1) {
  T.setup(); L.settings.quality = 'high'; L.settings.feed = feed; await L.start('armour'); takeOver(); while (!loop) await new Promise((r) => setTimeout(r, 50));
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const cx = cv.getContext('2d', { willReadFrequently: true }), view = document.querySelector('#view canvas'), osd = document.getElementById('osd');
  const snap = (n) => { cx.drawImage(view, 0, 0, 1920, 1080); if (L.game.phase !== 'review') cx.drawImage(osd, 0, 0, 1920, 1080); const s = atob(cv.toDataURL('image/jpeg', 0.92).split(',')[1]), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return fetch(`http://127.0.0.1:5210/stunt/${n}`, { method: 'POST', body: new Blob([b], { type: 'text/plain' }) }); };
  softenSignal(L.game, loss, base); const au = await offlineSound(40); L.game.snd = au.snd; T.ready('strike'); const c = stunt(), g = L.game, posts = []; let now = performance.now() + 100, i = 0, preview = 0;
  for (; i < 4000; i++) {
    if (c(i) === false) break; const z = g.drone.p[2], live = g.phase !== 'fly' || z < 275; if (!live && z > 330) { L.step(1 / 60); continue; }
    if (live && every > 1 && preview++ % every) { L.step(1 / 60); continue; } if (live) au.at(st.k / 60); const before = g.flightT; now += 1000 / 60; loop(now); if (live) au.snd.update(g.phase === 'fly' ? g.drone : null, g.phase === 'fly' ? 1 - g.video : g.phase === 'lost' ? 1 : 0); if (every === 1 && live && i % 60 === 0 && g.phase === 'fly' && g.flightT === before) throw new Error('game is not advancing');
    if (live) { posts.push(snap(st.k++)); if (posts.length >= 6) await posts.shift(); }
  }
  await Promise.all(posts); const w = await au.wav(st.k / 60); st.peak = w.peak; await fetch('http://127.0.0.1:5210/stunt/audio', { method: 'POST', body: new Blob([w.data], { type: 'text/plain' }) }); st.result = [g.reviewText, g.phase, i]; st.done = true;
}

/** Audio only: the same flight, without rendering. Resolves to the frame count, which must match the picture. */
export async function sound(loss = 1, base = 0) {
  T.setup(); await L.start('armour'); softenSignal(L.game, loss, base); const au = await offlineSound(40), g = L.game; g.snd = au.snd; T.ready('strike'); const c = stunt(); let k = 0;
  for (let i = 0; i < 4000; i++) { if (c(i) === false) break; const live = g.phase !== 'fly' || g.drone.p[2] < 275; if (live) au.at(k++ / 60); L.step(1 / 60); if (live) au.snd.update(g.phase === 'fly' ? g.drone : null, g.phase === 'fly' ? 1 - g.video : g.phase === 'lost' ? 1 : 0); }
  const w = await au.wav(k / 60); await fetch('http://127.0.0.1:5210/stunt/audio', { method: 'POST', body: new Blob([w.data], { type: 'text/plain' }) }); return [k, w.peak, g.reviewText];
}
