import * as THREE from 'three';
import type { Game } from './game';
import type { Settings } from './settings';
import type { FlightMode } from './physics';
import { STORES, type Reaper } from './reaper';

/** Betaflight-style on-screen display, drawn over the feed. */
export class Osd {
  g: CanvasRenderingContext2D; W = 0; H = 0; k = 1;
  constructor(public c: HTMLCanvasElement) { this.g = c.getContext('2d')!; }
  resize() { const d = Math.min(2, devicePixelRatio); this.W = innerWidth; this.H = innerHeight; this.c.width = this.W * d; this.c.height = this.H * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.k = Math.max(0.72, Math.min(1.35, Math.min(this.W / 1280, this.H / 720))); }
  clear() { this.g.clearRect(0, 0, this.W, this.H); }
  text(s: string, x: number, y: number, a: CanvasTextAlign = 'left', size = 21, col = '#fff') { const g = this.g; g.font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`; g.textAlign = a; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4.2 * this.k; g.strokeStyle = 'rgba(0,0,0,.82)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
  private wrap(s: string, x: number, y: number, w: number, size: number, col: string) { const g = this.g; g.font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`; let l = '', n = 0; for (const word of s.split(' ')) { const t = l ? `${l} ${word}` : word; if (l && g.measureText(t).width > w) { this.text(l, x, y + n++ * size * 1.4 * this.k, 'center', size, col); l = word; } else l = t; } this.text(l, x, y + n * size * 1.4 * this.k, 'center', size, col); }
  private line(p: number[][], col = '#fff', w = 2) { const g = this.g; for (const [c, q] of [['rgba(0,0,0,.75)', w + 2.6], [col, w]] as const) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); } }

  /** World point to screen, undoing the lens distortion the post pass applies. */
  project(v: THREE.Vector3, cam: THREE.PerspectiveCamera, lens: number): [number, number] | null {
    const p = v.clone().project(cam); if (p.z > 1 || p.z < -1) return null; const asp = this.W / this.H; let x = p.x, y = p.y;
    for (let i = 0; i < 6; i++) { const r2 = (x * asp * x * asp + y * y) / (asp * asp + 1), f = (1 + lens * r2) / (1 + lens); x = p.x / f; y = p.y / f; if (Math.abs(x) > 3 || Math.abs(y) > 3) return null; }
    return [(x + 1) / 2 * this.W, (1 - y) / 2 * this.H];
  }

  private targets(g: Game, cam: THREE.PerspectiveCamera, lens: number, s: Settings) {
    const { W, H, k } = this, amber = '#ffd05e', mag = Math.max(1, 0.8 / Math.tan(cam.fov * Math.PI / 360));
    if (s.markers) for (const u of g.marks) { const hue = u.friend ? '#8fe39a' : u.spot ? '#8fd0ff' : amber;
      const v = new THREE.Vector3(...u.p), D = v.distanceTo(cam.position); if (D / mag > 1100 || (!u.n && !u.spot && D / mag > 260)) continue; const q = this.project(v, cam, lens); if (!q || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) continue; const r = Math.max(9 * k, Math.min(120, u.r / D * H * 0.62 * mag)), e = r * 0.35, [x, y] = q;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line([[x + sx * r, y + sy * (r - e)], [x + sx * r, y + sy * r], [x + sx * (r - e), y + sy * r]], hue, 1.6); if (u.n) this.text(`${u.n} ${Math.round(D)}m`, x, y - r - 13 * k, 'center', 14, hue); }
  }
  /** Goals, clock and radio of a staged mission. */
  private tasks(g: Game, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, cx = W / 2, amber = '#ffd05e', red = '#ff7a5c', time = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
    const dir = g.director; if (dir) { dir.stage.goals.forEach((_, i) => this.text(`${dir.done[i] ? '\u2713' : '\u203A'} ${dir.goalText(i)}`, m, m + L * (1.1 + i * 0.85), 'left', 15, dir.done[i] ? '#8fe39a' : '#fff')); const left = dir.left; if (left !== null) this.text(time(Math.ceil(left)), W - m, m + L * 2, 'right', 22, left < 20 && blink ? red : amber); if (dir.line) this.wrap(`HQ: ${dir.line}`, cx, H * 0.2, Math.min(W * 0.62, 860 * k), 17, '#cfe6ff'); } return dir;
  }
  private say(g: Game, y: number) { g.notes.filter((n) => g.time - n.t < 4.5).slice(-3).forEach((n, i) => this.text(n.text, this.W / 2, this.H * y + i * 26 * this.k, 'center', 17, n.bad ? '#ff7a5c' : '#fff')); }
  /** Targeting picture of the Reaper's camera. */
  private pod(g: Game, R: Reaper, cam: THREE.PerspectiveCamera, s: Settings, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, cx = W / 2, cy = H / 2, red = '#ff7a5c', amber = '#ffd05e'; this.targets(g, cam, 0, s);
    if (!R.chase) { const a = 46 * k, b = 12 * k; for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) this.line([[cx + x * b, cy + y * b], [cx + x * a, cy + y * a]]); this.line([[cx - 1.5 * k, cy], [cx + 1.5 * k, cy]]); const q = Math.min(W, H) * 0.2, e = 24 * k; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line([[cx + x * q * 1.3, cy + y * (q - e)], [cx + x * q * 1.3, cy + y * q], [cx + x * (q * 1.3 - e), cy + y * q]], 'rgba(255,255,255,.75)', 1.5); if (R.lock) this.text(R.lock.ours ? 'FRIENDLY, HOLD FIRE' : 'LOCK', cx, cy + a + 16 * k, 'center', 17, R.lock.ours ? red : '#8fe39a'); }
    this.text('MQ-9 REAPER', m, m); const dir = this.tasks(g, blink); this.text(dir ? `STAGE ${dir.i + 1}` : `${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    this.text(R.thermal ? 'THERMAL' : 'DAY TV', m, H - m - L * 2, 'left', 17); this.text(`ZOOM ${(36 / R.fov).toFixed(1)}X`, m, H - m - L, 'left', 22); this.text(`ALT ${Math.round(R.p[1] - g.w.ground(R.p[0], R.p[2]))} M  RNG ${Math.round(R.range)} M`, m, H - m, 'left', 17);
    this.text(`${STORES.agm.name} HELLFIRE  ${R.left.agm}`, W - m, H - m - L, 'right', 20, R.left.agm ? amber : red); this.text(`${STORES.gbu.name} BOMB  ${R.left.gbu}`, W - m, H - m, 'right', 20, R.left.gbu ? amber : red);
    R.shots.forEach((x, i) => this.text(`${x.kind === 'agm' ? 'HELLFIRE' : 'BOMB'} IMPACT ${Math.ceil(R.time(x))}`, cx, H - m - L * (i + 1.2), 'center', 20, blink ? red : '#fff')); if (g.flightT < 14) this.text('ARROWS AIM   W/S ZOOM   SPACE HELLFIRE   B BOMB   M THERMAL   C VIEW', cx, H - m, 'center', 14); this.say(g, dir ? 0.29 : 0.2);
    const n = Math.atan2(R.aim[0] - R.p[0], R.aim[2] - R.p[2]) + Math.PI, c = this.g; c.save(); c.translate(cx, m); c.rotate(n); c.beginPath(); c.moveTo(0, -12 * k); c.lineTo(6 * k, 9 * k); c.lineTo(-6 * k, 9 * k); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); c.restore(); this.text('N', cx, m + 24 * k, 'center', 15);
  }

  draw(g: Game, cam: THREE.PerspectiveCamera, lens: number, s: Settings, mode: FlightMode, warn: string[], t: number, rad: boolean) {
    this.clear(); if (g.phase !== 'fly') return; const { W, H, k } = this, d = g.drone, m = 34 * k, L = 28 * k, cx = W / 2, cy = H / 2, blink = t % 0.8 < 0.5, red = '#ff7a5c';
    if (g.reaper) { this.pod(g, g.reaper, cam, s, blink); return; }
    if (g.video < 0.12 && Math.sin(t * 31) > 0) return;
    this.targets(g, cam, lens, s); const amber = '#ffd05e';
    if (g.camMode === 'nose') { this.line([[cx - 17 * k, cy], [cx - 6 * k, cy]]); this.line([[cx + 6 * k, cy], [cx + 17 * k, cy]]); this.line([[cx, cy + 6 * k], [cx, cy + 13 * k]]); }
    else { this.line([[cx - 60 * k, cy], [cx - 14 * k, cy]]); this.line([[cx + 14 * k, cy], [cx + 60 * k, cy]]); this.line([[cx, cy - 60 * k], [cx, cy - 14 * k]]); this.line([[cx, cy + 14 * k], [cx, cy + 60 * k]]); }
    if (s.dropAid && g.type === 'dropper' && g.bombsLeft > 0 && !d.onGround) { const p = g.predict(), q = this.project(new THREE.Vector3(...p), cam, lens); if (q) { const c = this.g; for (const [col, w] of [['rgba(0,0,0,.75)', 4.6], [amber, 2]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(q[0], q[1], 13 * k, 0, 7); c.moveTo(q[0] + 3, q[1]); c.arc(q[0], q[1], 3, 0, 7); c.stroke(); } } }
    const cell = d.vbat / d.air.cells, lq = Math.round(Math.min(1, g.link) * 100), low = cell < 3.4 || d.soc < 0.15, time = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`, agl = d.p[1] - g.w.ground(d.p[0], d.p[2]);
    this.text(`FLY ${time(g.flightT)}`, m, m); const dir = this.tasks(g, blink);
    this.text(dir ? `STAGE ${dir.i + 1}` : `${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    this.text(`${(d.speed * 3.6).toFixed(0).padStart(3)} KM/H`, m, cy); this.text(`${agl.toFixed(agl < 10 ? 1 : 0)} M`, W - m, cy, 'right');
    this.text(`${cell.toFixed(2)}V`, m, H - m - L, 'left', 24, low && blink ? red : '#fff'); this.text(`${d.vbat.toFixed(1)}V  ${d.current.toFixed(0)}A  ${d.mah.toFixed(0)}mAh`, m, H - m, 'left', 17);
    this.text(`LQ ${lq}%`, W - m, H - m - L, 'right', 24, lq < 50 && blink ? red : '#fff'); this.text(`THR ${Math.round(d.rcS[3] * 100)}%`, W - m, H - m, 'right', 17); this.text(mode === 'acro' ? 'ACRO' : mode === 'angle' ? 'ANGL' : 'ASST', cx, H - m, 'center', 20);
    if (g.type === 'dropper') this.text('\u25BC'.repeat(g.bombsLeft) + '\u25BD'.repeat(4 - g.bombsLeft), cx, H - m - L * 1.1, 'center', 24, amber); else if (d.armed) this.text('LIVE', cx, H - m - L * 1.1, 'center', 20, amber);
    const h = g.w.home, D = Math.hypot(h[0] - d.p[0], h[2] - d.p[2]), R = d.matrix(), hd = Math.atan2(-R[2], -R[8]), rel = Math.atan2(h[0] - d.p[0], h[2] - d.p[2]) - hd; if (D > 12) { const c = this.g; c.save(); c.translate(cx, m); c.rotate(-rel); c.beginPath(); c.moveTo(0, -11 * k); c.lineTo(8 * k, 10 * k); c.lineTo(0, 5 * k); c.lineTo(-8 * k, 10 * k); c.closePath(); c.lineWidth = 3.4; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); c.restore(); this.text(`${Math.round(D)}m`, cx, m + 24 * k, 'center', 16); }
    const w = [...warn]; if (!d.armed && !d.crashed) w.push(rad ? 'DISARMED' : 'DISARMED  PRESS ENTER'); if (low && d.armed) w.push('LAND NOW'); if (g.jam > 0.25) w.push('JAMMING'); else if (g.video < 0.45 && !d.crashed) w.push('WEAK SIGNAL'); if (d.vrs > 0.45 && d.armed && !d.onGround) w.push('PROP WASH'); if (Math.min(...d.eff) < 0.9 && !d.crashed) w.push('ROTOR DAMAGE'); if (g.rearming > 0) w.push(`REARMING ${Math.round(g.rearming * 100)}%`);
    w.forEach((x, i) => { if (blink || x.startsWith('REARM') || x.startsWith('DISARMED')) this.text(x, cx, cy + (74 + i * 28) * k, 'center', 21, x === 'DISARMED' || x.startsWith('DISARMED ') ? '#fff' : red); });
    g.notes.filter((n) => g.time - n.t < 4.5).slice(-3).forEach((n, i) => this.text(n.text, cx, H * (dir ? 0.29 : 0.2) + i * 26 * k, 'center', 17, n.bad ? red : '#fff'));
  }
}
