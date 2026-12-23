// Browser playtest harness. In the console: const T = await import('/test/playtest.js'); T.setup(); ...
// Presents a fake EdgeTX radio through the Gamepad API and flies it with a simple autopilot.
const L = window.lastMile, cl = (v, a, b) => Math.min(b, Math.max(a, v));
export const PAD = { id: 'EdgeTX Test Radio', mapping: '', connected: true, axes: [0, 0, -1, 0, -1, -1, 0, 0], buttons: Array.from({ length: 24 }, () => ({ pressed: false })) };
export function setup() {
  navigator.getGamepads = () => [PAD]; const s = (axis) => ({ axis, lo: -1, mid: 0, hi: 1 });
  L.input.saved[PAD.id] = { sticks: { roll: s(0), pitch: s(1), throttle: s(2), yaw: s(3) }, switches: { arm: { kind: 'axis', index: 4, on: 1, off: -1, momentary: false }, mode: { kind: 'axis', index: 5, on: 1, off: -1, momentary: false }, fire: { kind: 'button', index: 0, on: 1, momentary: true } }, calibrated: true, centering: false };
}
export function ap(t, o = {}) { // steer the velocity vector at the target (or hold over it with o.stop)
  const g = L.game, d = g.drone, R = d.matrix(), dx = t[0] - d.p[0], dz = t[2] - d.p[2], D = Math.hypot(dx, dz), gy = L.world.ground(d.p[0], d.p[2]), cr = o.cruise ?? 25;
  const hd = Math.atan2(-R[2], -R[8]); let e = Math.atan2(dx, dz) - hd; e = Math.atan2(Math.sin(e), Math.cos(e)); const far = D > (o.dive ?? 60) || o.stop, S = o.stop ? cl(D * 0.45, 0, 14) : (o.sp ?? 20) * (Math.abs(e) < 0.6 ? 1 : 0.2);
  const y = o.stop ? Math.max(gy, L.world.ground(t[0], t[2])) + cr : gy + cr, len = far ? D : Math.hypot(D, t[1] - d.p[1]), vx = dx / (len || 1) * S, vz = dz / (len || 1) * S, vy = far ? cl((y - d.p[1]) * 1.2, -8, 8) : (t[1] - d.p[1]) / len * S;
  const fx = Math.sin(hd), fz = Math.cos(hd), ex = vx - d.v[0], ez = vz - d.v[2]; PAD.axes[1] = cl((ex * fx + ez * fz) * 0.13 + S * 0.012, -1, 1); PAD.axes[0] = cl((-ex * fz + ez * fx) * 0.13, -1, 1); PAD.axes[3] = D > 7 ? cl(-e * 1.2, -1, 1) : 0;
  PAD.axes[2] = cl((d.hoverThrottle / Math.max(0.5, R[4]) + (vy - d.v[1]) * 0.09) * 2 - 1, -1, 1); return Math.hypot(D, t[1] - d.p[1]);
}
export function ready(type) { const g = L.game; let n = 0; while (g.phase !== 'pick' && g.phase !== 'over' && n++ < 900) { PAD.axes[1] = 0; L.step(1 / 60); } if (g.phase !== 'pick') return false; g.launch(type); PAD.axes.fill(0); PAD.axes[2] = PAD.axes[4] = -1; PAD.axes[5] = 1; L.step(0.3); PAD.axes[4] = 1; L.step(0.2); return g.drone.armed; }
export function sortie(type, tfn, o = {}, max = 45) {
  const g = L.game; if (!ready(type)) return 'phase ' + g.phase; let md = 1e9, mx = 0, vid = 1;
  for (let i = 0; i < 60 * max; i++) { md = Math.min(md, ap(tfn(), o)); if (o.until && md < o.until) break; L.step(1 / 60); mx = Math.max(mx, g.drone.speed); vid = Math.min(vid, g.video); if (g.phase !== 'fly') break; }
  if (g.phase === 'fly' && !o.until) { g.drone.crashed = true; L.step(2.5); }
  return { t: +g.flightT.toFixed(1), phase: g.phase, min: +md.toFixed(1), kmh: +(mx * 3.6).toFixed(0), vid: +vid.toFixed(2), rev: g.reviewText, left: g.primaries.left, score: g.score };
}
export function fire() { PAD.buttons[0].pressed = true; L.step(1 / 60); PAD.buttons[0].pressed = false; L.step(1 / 60); }
