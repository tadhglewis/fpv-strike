import * as THREE from 'three';
import type { Game } from './game';
import type { Settings } from './settings';
import type { FlightMode } from './physics';

/** Betaflight-style on-screen display, drawn over the feed. */
export class Osd {
  g: CanvasRenderingContext2D; W = 0; H = 0; k = 1;
  constructor(public c: HTMLCanvasElement) { this.g = c.getContext('2d')!; }
  resize() { const d = Math.min(2, devicePixelRatio); this.W = innerWidth; this.H = innerHeight; this.c.width = this.W * d; this.c.height = this.H * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.k = Math.max(0.72, Math.min(1.35, Math.min(this.W / 1280, this.H / 720))); }
  clear() { this.g.clearRect(0, 0, this.W, this.H); }
  text(s: string, x: number, y: number, a: CanvasTextAlign = 'left', size = 21, col = '#fff') { const g = this.g; g.font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`; g.textAlign = a; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4.2 * this.k; g.strokeStyle = 'rgba(0,0,0,.82)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
  private line(p: number[][], col = '#fff', w = 2) { const g = this.g; for (const [c, q] of [['rgba(0,0,0,.75)', w + 2.6], [col, w]] as const) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); } }

  /** World point to screen, undoing the lens distortion the post pass applies. */
  project(v: THREE.Vector3, cam: THREE.PerspectiveCamera, lens: number): [number, number] | null {
    const p = v.clone().project(cam); if (p.z > 1 || p.z < -1) return null; const asp = this.W / this.H; let x = p.x, y = p.y;
    for (let i = 0; i < 6; i++) { const r2 = (x * asp * x * asp + y * y) / (asp * asp + 1), f = (1 + lens * r2) / (1 + lens); x = p.x / f; y = p.y / f; if (Math.abs(x) > 3 || Math.abs(y) > 3) return null; }
    return [(x + 1) / 2 * this.W, (1 - y) / 2 * this.H];
  }

  draw(g: Game, cam: THREE.PerspectiveCamera, lens: number, s: Settings, mode: FlightMode, warn: string[], t: number, rad: boolean) {
    this.clear(); if (g.phase !== 'fly') return; const { W, H, k } = this, d = g.drone, m = 34 * k, L = 28 * k, cx = W / 2, cy = H / 2, blink = t % 0.8 < 0.5, amber = '#ffd05e', red = '#ff7a5c';
    if (g.video < 0.12 && Math.sin(t * 31) > 0) return;
    if (s.markers) for (const u of [...g.units.filter((u) => u.alive && u.def.primary).map((u) => ({ p: u.centre, n: u.name, r: u.model.radius })), ...g.squad.filter((x) => x.alive && x.squad.primary).map((x) => ({ p: x.chest, n: '', r: 0.8 }))]) {
      const v = new THREE.Vector3(...u.p), D = v.distanceTo(cam.position); if (D > 1100 || (!u.n && D > 260)) continue; const q = this.project(v, cam, lens); if (!q || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) continue; const r = Math.max(9 * k, Math.min(120, u.r / D * H * 0.62)), e = r * 0.35, [x, y] = q;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line([[x + sx * r, y + sy * (r - e)], [x + sx * r, y + sy * r], [x + sx * (r - e), y + sy * r]], amber, 1.6); if (u.n) this.text(`${u.n} ${Math.round(D)}m`, x, y - r - 13 * k, 'center', 14, amber); }
    if (g.camMode === 'nose') { this.line([[cx - 17 * k, cy], [cx - 6 * k, cy]]); this.line([[cx + 6 * k, cy], [cx + 17 * k, cy]]); this.line([[cx, cy + 6 * k], [cx, cy + 13 * k]]); }
    else { this.line([[cx - 60 * k, cy], [cx - 14 * k, cy]]); this.line([[cx + 14 * k, cy], [cx + 60 * k, cy]]); this.line([[cx, cy - 60 * k], [cx, cy - 14 * k]]); this.line([[cx, cy + 14 * k], [cx, cy + 60 * k]]); }
    if (s.dropAid && g.type === 'dropper' && g.bombsLeft > 0 && !d.onGround) { const p = g.predict(), q = this.project(new THREE.Vector3(...p), cam, lens); if (q) { const c = this.g; for (const [col, w] of [['rgba(0,0,0,.75)', 4.6], [amber, 2]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(q[0], q[1], 13 * k, 0, 7); c.moveTo(q[0] + 3, q[1]); c.arc(q[0], q[1], 3, 0, 7); c.stroke(); } } }
    const cell = d.vbat / d.air.cells, lq = Math.round(Math.min(1, g.link) * 100), low = cell < 3.4 || d.soc < 0.15, time = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`, agl = d.p[1] - g.w.ground(d.p[0], d.p[2]);
    this.text(`FLY ${time(g.flightT)}`, m, m); this.text(`${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    this.text(`${(d.speed * 3.6).toFixed(0).padStart(3)} KM/H`, m, cy); this.text(`${agl.toFixed(agl < 10 ? 1 : 0)} M`, W - m, cy, 'right');
    this.text(`${cell.toFixed(2)}V`, m, H - m - L, 'left', 24, low && blink ? red : '#fff'); this.text(`${d.vbat.toFixed(1)}V  ${d.current.toFixed(0)}A  ${d.mah.toFixed(0)}mAh`, m, H - m, 'left', 17);
    this.text(`LQ ${lq}%`, W - m, H - m - L, 'right', 24, lq < 50 && blink ? red : '#fff'); this.text(`THR ${Math.round(d.rcS[3] * 100)}%`, W - m, H - m, 'right', 17); this.text(mode === 'acro' ? 'ACRO' : mode === 'angle' ? 'ANGL' : 'ASST', cx, H - m, 'center', 20);
    if (g.type === 'dropper') this.text('\u25BC'.repeat(g.bombsLeft) + '\u25BD'.repeat(4 - g.bombsLeft), cx, H - m - L * 1.1, 'center', 24, amber); else if (d.armed) this.text('LIVE', cx, H - m - L * 1.1, 'center', 20, amber);
    const h = g.w.home, D = Math.hypot(h[0] - d.p[0], h[2] - d.p[2]), R = d.matrix(), hd = Math.atan2(-R[2], -R[8]), rel = Math.atan2(h[0] - d.p[0], h[2] - d.p[2]) - hd; if (D > 12) { const c = this.g; c.save(); c.translate(cx, m); c.rotate(-rel); c.beginPath(); c.moveTo(0, -11 * k); c.lineTo(8 * k, 10 * k); c.lineTo(0, 5 * k); c.lineTo(-8 * k, 10 * k); c.closePath(); c.lineWidth = 3.4; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); c.restore(); this.text(`${Math.round(D)}m`, cx, m + 24 * k, 'center', 16); }
    const w = [...warn]; if (!d.armed && !d.crashed) w.push(rad ? 'DISARMED' : 'DISARMED  PRESS ENTER'); if (low && d.armed) w.push('LAND NOW'); if (g.jam > 0.25) w.push('JAMMING'); else if (g.video < 0.45 && !d.crashed) w.push('WEAK SIGNAL'); if (d.vrs > 0.45 && d.armed && !d.onGround) w.push('PROP WASH'); if (Math.min(...d.eff) < 0.9 && !d.crashed) w.push('MOTOR DAMAGE'); if (g.rearming > 0) w.push(`REARMING ${Math.round(g.rearming * 100)}%`);
    w.forEach((x, i) => { if (blink || x.startsWith('REARM') || x.startsWith('DISARMED')) this.text(x, cx, cy + (74 + i * 28) * k, 'center', 21, x === 'DISARMED' || x.startsWith('DISARMED ') ? '#fff' : red); });
    g.notes.filter((n) => g.time - n.t < 4.5).slice(-3).forEach((n, i) => this.text(n.text, cx, H * 0.2 + i * 26 * k, 'center', 17, n.bad ? red : '#fff'));
  }
}
