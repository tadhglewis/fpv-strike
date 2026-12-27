import * as THREE from 'three';
import type { Game } from './game';
import { LOAD } from './game';
import type { Settings } from './settings';
import type { FlightMode } from './physics';
import { STORES, type Reaper } from './reaper';
import type { Warthog } from './warthog';
import { sideOf } from './missions';
import { clock, lap } from './progress';
import { CAST } from './radio';

const AMBER = '#ffd05e', RED = '#ff7a5c', GREEN = '#8fe39a', BLUE = '#8fd0ff', SAID = '#cfe6ff';
const minus = (s: number) => `${s < 0 ? '-' : '+'}${Math.abs(s).toFixed(2)}`;

/** Betaflight-style on-screen display, drawn over the feed. */
export class Osd {
  g: CanvasRenderingContext2D; W = 0; H = 0; k = 1;
  constructor(public c: HTMLCanvasElement) { this.g = c.getContext('2d')!; }
  resize() { const d = Math.min(2, devicePixelRatio); this.W = innerWidth; this.H = innerHeight; this.c.width = this.W * d; this.c.height = this.H * d; this.g.setTransform(d, 0, 0, d, 0, 0); this.k = Math.max(0.72, Math.min(1.35, Math.min(this.W / 1280, this.H / 720))); }
  clear() { this.g.clearRect(0, 0, this.W, this.H); }
  text(s: string, x: number, y: number, a: CanvasTextAlign = 'left', size = 21, col = '#fff') { const g = this.g; g.font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`; g.textAlign = a; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4.2 * this.k; g.strokeStyle = 'rgba(0,0,0,.82)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
  /** Radio talk as a subtitle: who is speaking, then what they say, in two lines at most, or four on an upright phone. */
  subtitle(who: string, words: string, y: number) {
    const g = this.g, size = 17, w = Math.min(this.W * 0.62, 860 * this.k), name = who ? `${who}: ` : '', all = (name + words).split(' '), font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`, out: string[] = [''], most = this.W < this.H ? 4 : 2; g.font = font;
    for (const word of all) { const l = out[out.length - 1], t = l ? `${l} ${word}` : word; if (l && out.length < most && g.measureText(t).width > w) out.push(word); else out[out.length - 1] = t; }
    out.forEach((l, i) => { const line = this.cut(l, w, size), at = y + i * size * 1.4 * this.k; if (i || !name) return this.text(line, this.W / 2, at, 'center', size, SAID); g.font = font; const x = this.W / 2 - g.measureText(line).width / 2, n = g.measureText(name).width; this.text(line.slice(name.length), x + n, at, 'left', size, SAID); this.text(name.trimEnd(), x, at, 'left', size, AMBER); });
  }
  private line(p: number[][], col = '#fff', w = 2) { const g = this.g; for (const [c, q] of [['rgba(0,0,0,.75)', w + 2.6], [col, w]] as const) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); } }

  /** World point to screen, undoing the lens distortion the post pass applies. */
  project(v: THREE.Vector3, cam: THREE.PerspectiveCamera, lens: number): [number, number] | null {
    const p = v.clone().project(cam); if (p.z > 1 || p.z < -1) return null; const asp = this.W / this.H; let x = p.x, y = p.y;
    for (let i = 0; i < 6; i++) { const r2 = (x * asp * x * asp + y * y) / (asp * asp + 1), f = (1 + lens * r2) / (1 + lens); x = p.x / f; y = p.y / f; if (Math.abs(x) > 3 || Math.abs(y) > 3) return null; }
    return [(x + 1) / 2 * this.W, (1 - y) / 2 * this.H];
  }

  private targets(g: Game, cam: THREE.PerspectiveCamera, lens: number, s: Settings) {
    if (!s.markers) return; const { W, H, k } = this, mag = Math.max(1, 0.8 / Math.tan(cam.fov * Math.PI / 360)), off: { x: number; y: number; D: number; n: string; hue: string; tell: boolean }[] = [], named: { t: string; x: number; y: number; D: number; hue: string }[] = [];
    for (const u of g.marks) {
      const hue = u.friend ? GREEN : u.spot ? BLUE : AMBER, v = this.v.set(...u.p), D = v.distanceTo(cam.position), q = this.project(v, cam, lens);
      if (u.group && q && q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H) { // a squad: one arrowhead over the lot of them, seen from any distance
        const near = D / mag < 45, x = q[0], y = q[1] - Math.max(16, Math.min(90, 3 / D * H * mag)) * k, col = u.hot && Math.floor(g.time * 3) % 2 ? RED : hue; if (!near) this.arrow(x, y, Math.PI / 2, 9 * k, col); named.push({ t: `${u.n}${u.hot ? ' UNDER FIRE' : ''} ${Math.round(D)}m`, x, y: y - 17 * k, D: u.friend ? D * 0.2 : D, hue: col }); continue; }
      if (!q || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) { // the way to turn for it: camera space, where -z is ahead
        if (u.n && (!u.friend || u.spot || u.group)) { const c = this.v.set(...u.p).applyMatrix4(cam.matrixWorldInverse), l = Math.hypot(c.x, c.y) || 1; off.push({ x: c.x / l, y: -c.y / l, D, n: u.n, hue, tell: !!u.group && !!u.friend }); } continue; }
      if (D / mag > 1100 || (!u.n && !u.spot && D / mag > 260)) continue; const r = Math.max((g.guide ? 20 : 9) * k, Math.min(120, u.r / D * H * 0.62 * mag)), e = r * 0.35, [x, y] = q;
      if (u.hurt) { const c = 8 * k, h = y - r * 0.6; this.line([[x - c, h], [x + c, h]], RED, 4 * k); this.line([[x, h - c], [x, h + c]], RED, 4 * k); continue; } // a cross instead of brackets: he is out of the fight, waiting for help
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line([[x + sx * r, y + sy * (r - e)], [x + sx * r, y + sy * r], [x + sx * (r - e), y + sy * r]], hue, 1.6); if (u.n) named.push({ t: `${u.n} ${Math.round(D)}m`, x, y: y - r - 13 * k, D, hue });
    }
    // Vehicles nose to tail would write over each other: the nearest gets its name, the rest keep their brackets
    const kept: { x: number; y: number; w: number }[] = []; for (const q of named.sort((a, b) => a.D - b.D)) { const w = q.t.length * 8.6 * k; if (kept.some((o) => Math.abs(o.y - q.y) < 17 * k && Math.abs(o.x - q.x) < (o.w + w) / 2)) continue; kept.push({ x: q.x, y: q.y, w }); this.text(q.t, q.x, q.y, 'center', 14, q.hue); }
    // Only the nearest few, and never two on top of each other
    const put: number[][] = []; off.sort((a, b) => a.D - b.D); const mates = off.findIndex((o) => o.tell); if (mates > 0) off.unshift(...off.splice(mates, 1)); /* the way to our own people always shows */ for (const o of off) { if (put.length > 3) break; const x = W / 2 + o.x * W * 0.34, y = H / 2 + o.y * H * 0.25; if (put.some((p) => Math.hypot(p[0] - x, p[1] - y) < 74 * k)) continue; put.push([x, y]); this.arrow(x, y, Math.atan2(o.y, o.x), 10 * k, o.hue); this.text(o.tell ? `${o.n} ${Math.round(o.D)}m` : `${Math.round(o.D)}m`, x - o.x * 34 * k, y - o.y * 24 * k, 'center', 14, o.hue); }
  }
  private v = new THREE.Vector3();
  private arrow(x: number, y: number, a: number, r: number, col: string) { const c = this.g; c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.8, r * 0.85); c.lineTo(-r * 0.35, 0); c.lineTo(-r * 0.8, -r * 0.85); c.closePath(); c.lineWidth = 3.4; c.lineJoin = 'round'; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke(); c.fillStyle = col; c.fill(); c.restore(); }
  private cut(t: string, w: number, size: number) { const g = this.g; g.font = `700 ${size * this.k}px "SF Mono", Menlo, Consolas, monospace`; if (g.measureText(t).width <= w) return t; while (t.length > 4 && g.measureText(t + '\u2026').width > w) t = t.slice(0, -1); return t.trimEnd() + '\u2026'; }
  /** Goals, clock and radio of a staged mission. */
  private tasks(g: Game, s: Settings, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, dir = g.director; let y = m + L * 1.1; const row = L * 0.85;
    if (dir) {
      // A long list folds its finished goals into one line
      const all = dir.stage.goals.map((_, i) => i), fold = all.length > 3, open = all.filter((i) => !fold || !dir.done[i]), done = all.length - open.length; for (const i of open.slice(0, 5)) { this.text(this.cut(`${dir.done[i] ? '\u2713' : '\u203A'} ${dir.goalText(i)}`, W * 0.36, 15), m, y, 'left', 15, dir.done[i] ? GREEN : '#fff'); y += row; } if (open.length > 5) { this.text(`  ${open.length - 5} more`, m, y, 'left', 15); y += row; } if (done) { this.text(`\u2713 ${done} done`, m, y, 'left', 15, GREEN); y += row; }
      const left = dir.left; if (left !== null) this.text(clock(Math.ceil(left)), W - m, m + L * 2, 'right', 22, left < 20 && blink ? RED : AMBER);
      const said = g.flying ? g.flying.line : dir.line; if (said && (s.subtitles || !s.voice)) this.subtitle(g.flying ? CAST.coach.name : dir.who ? CAST[dir.who].name : '', said, H * 0.2);
    }
    // One block for each vehicle of ours: green, amber once hurt, hollow when it is gone
    const ours = g.units.filter((u) => u.def.friend && !u.def.fly); if (ours.length) { y += 3 * k; const c = this.g; ours.slice(0, 12).forEach((u, i) => { const x = m + i * 19 * k, gone = u.out, col = gone ? RED : u.hp < 0.65 || u.immobile ? AMBER : GREEN; c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeRect(x, y - 5 * k, 14 * k, 9 * k); if (gone) { c.lineWidth = 1.6; c.strokeStyle = col; c.strokeRect(x, y - 5 * k, 14 * k, 9 * k); } else { c.fillStyle = col; c.fillRect(x, y - 5 * k, 14 * k, 9 * k); } }); this.text('OURS', m + (Math.min(12, ours.length) * 19 + 5) * k, y, 'left', 14, GREEN); y += row; }
    const homes = g.mission.homes && dir ? dir.homes.hit : 0; if (homes) this.text(`HOMES HIT ${homes}`, m, y, 'left', 15, homes > g.mission.homes!.spare ? RED : AMBER);
    return dir;
  }
  /** Flying for its own sake: clock and gates on a course, tricks and combos off it. */
  private flying(g: Game, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, cx = W / 2, { course: c, style: s } = g; const f = g.flying; if (f && f.input !== 'radio' && g.drone.armed && f.flown < 10) this.text(`R ${c ? 'LAST GATE' : 'BACK TO PAD'}${c ? '   T START OVER' : ''}   C VIEW   M MODE`, cx, H - m - L * 1.4, 'center', 14);
    if (c) {
      this.text(lap(c.t), W - m, m + 3 * k, 'right', 30, c.done ? AMBER : '#fff'); this.text(c.done ? 'FINISH' : `GATE ${Math.min(c.of, c.gate)}/${c.of}`, W - m, m + L * 1.2, 'right', 19); let y = m + L * 2.1; if (c.laps && c.laps > 1) { this.text(`LAP ${c.lap}/${c.laps}`, W - m, y, 'right', 17); y += L * 0.85; } if (c.best) this.text(`BEST ${lap(c.best.t)}`, W - m, y, 'right', 15, SAID);
      if (c.delta !== null && c.since < 2.4) this.text(minus(c.delta), cx, H * 0.3, 'center', 30, c.delta <= 0 ? GREEN : RED); if (!c.done && (c.missed || c.back) && blink) this.text(c.back ? 'WRONG WAY' : 'MISSED THE GATE', cx, H * 0.36, 'center', 21, RED);
    }
    if (s && !c) {
      this.text(s.total.toLocaleString('en'), W - m, m + 3 * k, 'right', 30); let y = m + L * 1.2; if (s.best) { this.text(`BEST ${s.best.toLocaleString('en')}`, W - m, y, 'right', 15, SAID); y += L * 0.85; } if (s.gapsOf) this.text(`GAPS ${s.gaps}/${s.gapsOf}`, W - m, y, 'right', 15, SAID);
      const y0 = H * 0.7; if (s.chain.length) { const names = s.chain.slice(-3).map((t) => t.name).join('  '); this.text(this.cut(names, W * 0.5, 17), cx, y0, 'center', 17); this.text(`${s.points.toLocaleString('en')}${s.mult > 1 ? ` x${s.mult}` : ''}`, cx, y0 + 27 * k, 'center', 24, AMBER); const w = 120 * k, q = this.g; q.fillStyle = 'rgba(0,0,0,.6)'; q.fillRect(cx - w / 2 - 1.5, y0 + 43 * k - 1.5, w + 3, 4 * k + 3); q.fillStyle = AMBER; q.fillRect(cx - w / 2, y0 + 43 * k, w * s.hold, 4 * k); }
      else if (s.banked && s.banked.age < 2) this.text(`+${s.banked.pts.toLocaleString('en')}`, cx, y0 + 14 * k, 'center', 28, GREEN); else if (s.lost && s.lost.age < 2) this.text(`LOST ${s.lost.pts.toLocaleString('en')}`, cx, y0 + 14 * k, 'center', 21, RED);
    }
  }
  private say(g: Game, y: number) { g.notes.filter((n) => g.time - n.t < 4.5).slice(-3).forEach((n, i) => this.text(n.text, this.W / 2, this.H * y + i * 26 * this.k, 'center', 17, n.bad ? '#ff7a5c' : '#fff')); }
  /** Targeting picture of the Reaper's camera. */
  private pod(g: Game, R: Reaper, cam: THREE.PerspectiveCamera, s: Settings, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, cx = W / 2, cy = H / 2, red = RED, amber = AMBER; this.targets(g, cam, 0, s);
    if (!R.chase) { const a = 46 * k, b = 12 * k; for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) this.line([[cx + x * b, cy + y * b], [cx + x * a, cy + y * a]]); this.line([[cx - 1.5 * k, cy], [cx + 1.5 * k, cy]]); const q = Math.min(W, H) * 0.2, e = 24 * k; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line([[cx + x * q * 1.3, cy + y * (q - e)], [cx + x * q * 1.3, cy + y * q], [cx + x * (q * 1.3 - e), cy + y * q]], 'rgba(255,255,255,.75)', 1.5); if (R.lock) this.text(R.lock.ours ? 'FRIENDLY, HOLD FIRE' : 'LOCK', cx, cy + a + 16 * k, 'center', 17, R.lock.ours ? red : '#8fe39a'); }
    this.text('MQ-9 REAPER', m, m); const dir = this.tasks(g, s, blink); this.text(dir ? `STAGE ${dir.i + 1}` : `${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    if (R.hp < 1) this.text(`HULL ${Math.max(0, Math.round(R.hp * 100))}%`, m, H - m - L * 3, 'left', 20, R.hp < 0.5 ? blink ? red : '#fff' : amber); if (R.jolt > 0.08) this.text('HIT BY FLAK  BANK AWAY', cx, H * 0.27, 'center', 21, red);
    this.text(R.thermal ? 'THERMAL' : 'DAY TV', m, H - m - L * 2, 'left', 17); this.text(`ZOOM ${(36 / R.fov).toFixed(1)}X`, m, H - m - L, 'left', 22); this.text(`ALT ${Math.round(R.p[1] - g.w.ground(R.p[0], R.p[2]))} M  RNG ${Math.round(R.range)} M`, m, H - m, 'left', 17);
    this.text(`${STORES.agm.name} HELLFIRE  ${R.left.agm}`, W - m, H - m - L, 'right', 20, R.left.agm ? amber : red); this.text(`${STORES.gbu.name} BOMB  ${R.left.gbu}`, W - m, H - m, 'right', 20, R.left.gbu ? amber : red);
    R.shots.forEach((x, i) => this.text(`${x.kind === 'agm' ? 'HELLFIRE' : 'BOMB'} IMPACT ${Math.ceil(R.time(x))}`, cx, H - m - L * (i + 1.2), 'center', 20, blink ? red : '#fff')); if (g.flightT < 14) this.text('ARROWS AIM   W/S ZOOM   SPACE HELLFIRE   B BOMB   M THERMAL   C VIEW', cx, H - m, 'center', 14); this.say(g, dir ? 0.29 : 0.2);
    const n = Math.atan2(R.aim[0] - R.p[0], R.aim[2] - R.p[2]) + Math.PI, c = this.g; c.save(); c.translate(cx, m); c.rotate(n); c.beginPath(); c.moveTo(0, -12 * k); c.lineTo(6 * k, 9 * k); c.lineTo(-6 * k, 9 * k); c.closePath(); c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)'; c.stroke(); c.fillStyle = '#fff'; c.fill(); c.restore(); this.text('N', cx, m + 24 * k, 'center', 15);
  }
  /** Gunsight of the Warthog: a cross for the nose, and a ring where the rounds will land. */
  private sight(g: Game, P: Warthog, cam: THREE.PerspectiveCamera, s: Settings, blink: boolean) {
    const { W, H, k } = this, m = 34 * k, L = 28 * k, cx = W / 2, c = this.g; this.targets(g, cam, 0, s);
    const d = P.dir, n = this.project(this.v.set(P.p[0] + d[0] * 900, P.p[1] + d[1] * 900, P.p[2] + d[2] * 900), cam, 0); if (n) { const [x, y] = n; this.line([[x - 26 * k, y], [x - 9 * k, y]]); this.line([[x + 9 * k, y], [x + 26 * k, y]]); this.line([[x, y - 9 * k], [x, y - 22 * k]]); }
    const q = P.mark && this.project(this.v.set(...P.mark), cam, 0), ours = !!P.mark && [...g.units, ...g.squad].some((u) => u.ours && !u.out && Math.hypot(u.pos[0] - P.mark![0], u.pos[2] - P.mark![2]) < 9);
    if (q) { const hue = ours ? RED : P.lock ? GREEN : AMBER, r = 21 * k; for (const [col, w] of [['rgba(0,0,0,.6)', 3.6], [hue, 1.8]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.moveTo(q[0] + 1, q[1]); c.arc(q[0], q[1], 1, 0, 7); c.stroke(); } if (ours) this.text('FRIENDLY, HOLD FIRE', q[0], q[1] + r + 16 * k, 'center', 17, RED); }
    this.text('WARTHOG', m, m); const dir = this.tasks(g, s, blink); this.text(dir ? `STAGE ${dir.i + 1}` : `${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    if (P.hp < 1) this.text(`HULL ${Math.max(0, Math.round(P.hp * 100))}%`, m, H - m - L * 2, 'left', 20, P.hp < 0.4 ? blink ? RED : '#fff' : AMBER); this.text(`${Math.round(P.speed * 3.6)} KM/H`, m, H - m - L, 'left', 22); this.text(`ALT ${Math.round(P.p[1] - g.w.ground(P.p[0], P.p[2]))} M`, m, H - m, 'left', 17);
    this.text(`GUN  ${Math.floor(P.rounds)}`, W - m, H - m, 'right', 24, P.rounds > 200 ? AMBER : blink ? RED : '#fff'); if (P.low) this.text('PULLING UP', cx, H * 0.7, 'center', 21, blink ? RED : '#fff'); if (g.flightT < 14) this.text('ARROWS FLY   W/S SPEED   HOLD SPACE TO FIRE   C VIEW   R GO HOME', cx, H - m, 'center', 14); this.say(g, dir ? 0.29 : 0.2);
  }

  draw(g: Game, cam: THREE.PerspectiveCamera, lens: number, s: Settings, mode: FlightMode, warn: string[], t: number, rad: boolean) {
    this.clear(); if (g.phase !== 'fly') return; const { W, H, k } = this, d = g.drone, m = 34 * k, L = 28 * k, cx = W / 2, cy = H / 2, blink = t % 0.8 < 0.5, red = '#ff7a5c';
    if (g.reaper) { this.pod(g, g.reaper, cam, s, blink); return; } if (g.hog) { this.sight(g, g.hog, cam, s, blink); return; }
    if (g.video < 0.12 && Math.sin(t * 31) > 0) return;
    this.targets(g, cam, lens, s); const amber = AMBER, war = sideOf(g.mission) === 'war';
    if (g.camMode === 'nose') { this.line([[cx - 17 * k, cy], [cx - 6 * k, cy]]); this.line([[cx + 6 * k, cy], [cx + 17 * k, cy]]); this.line([[cx, cy + 6 * k], [cx, cy + 13 * k]]); }
    else if (!g.flying) { this.line([[cx - 60 * k, cy], [cx - 14 * k, cy]]); this.line([[cx + 14 * k, cy], [cx + 60 * k, cy]]); this.line([[cx, cy - 60 * k], [cx, cy - 14 * k]]); this.line([[cx, cy + 14 * k], [cx, cy + 60 * k]]); }
    if (s.dropAid && g.type === 'dropper' && g.bombsLeft > 0 && !d.onGround) { const p = g.predict(), q = this.project(new THREE.Vector3(...p), cam, lens); if (q) { const c = this.g; for (const [col, w] of [['rgba(0,0,0,.75)', 4.6], [amber, 2]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(q[0], q[1], 13 * k, 0, 7); c.moveTo(q[0] + 3, q[1]); c.arc(q[0], q[1], 3, 0, 7); c.stroke(); } } }
    const cell = d.vbat / d.air.cells, lq = Math.round(Math.min(1, g.link) * 100), low = cell < 3.4 || d.soc < 0.15, agl = d.p[1] - g.w.ground(d.p[0], d.p[2]);
    if (!g.course) this.text(`FLY ${clock(g.flightT)}`, m, m); const dir = this.tasks(g, s, blink); if (!war) this.flying(g, blink);
    if (war && !g.guide) this.text(dir ? `STAGE ${dir.i + 1}` : `${g.primaries.total - g.primaries.left}/${g.primaries.total} TGT`, W - m, m, 'right'); if (war && !g.guide) this.text(`${g.score} PTS`, W - m, m + L, 'right', 17);
    this.text(`${(d.speed * 3.6).toFixed(0).padStart(3)} KM/H`, m, cy); this.text(`${agl.toFixed(agl < 10 ? 1 : 0)} M`, W - m, cy, 'right');
    this.text(`${cell.toFixed(2)}V`, m, H - m - L, 'left', 24, low && blink ? red : '#fff'); this.text(`${d.vbat.toFixed(1)}V  ${d.current.toFixed(0)}A  ${d.mah.toFixed(0)}mAh`, m, H - m, 'left', 17);
    this.text(`LQ ${lq}%`, W - m, H - m - L, 'right', 24, lq < 50 && blink ? red : '#fff'); this.text(`THR ${Math.round(d.rcS[3] * 100)}%`, W - m, H - m, 'right', 17); this.text(mode === 'acro' ? 'ACRO' : mode === 'angle' ? 'ANGL' : 'ASST', cx, H - m, 'center', 20);
    if (g.type === 'dropper') this.text('\u25BC'.repeat(g.bombsLeft) + '\u25BD'.repeat(LOAD - g.bombsLeft), cx, H - m - L * 1.1, 'center', 24, amber); else if (d.armed && war) this.text('LIVE', cx, H - m - L * 1.1, 'center', 20, amber);
    const h = g.flying?.pad.p ?? g.w.home, D = Math.hypot(h[0] - d.p[0], h[2] - d.p[2]), R = d.matrix(), hd = Math.atan2(-R[2], -R[8]), rel = Math.atan2(h[0] - d.p[0], h[2] - d.p[2]) - hd; if (D > 12) { this.arrow(cx, m, -rel - Math.PI / 2, 11 * k, '#fff'); this.text(`${Math.round(D)}m`, cx, m + 24 * k, 'center', 16); }
    const w = [...warn]; if (!d.armed && !d.crashed && !g.guide) w.push(rad ? 'DISARMED' : 'DISARMED  PRESS ENTER'); if (low && d.armed) w.push('LAND NOW'); if (g.jam > 0.25) w.push('JAMMING'); else if (g.video < 0.45 && !d.crashed) w.push('WEAK SIGNAL'); if (d.vrs > 0.45 && d.armed && !d.onGround) w.push('PROP WASH'); if (Math.min(...d.eff) < 0.9 && !d.crashed) w.push('ROTOR DAMAGE'); if (g.rearming > 0) w.push(`REARMING ${Math.round(g.rearming * 100)}%`);
    w.forEach((x, i) => { if (blink || x.startsWith('REARM') || x.startsWith('DISARMED')) this.text(x, cx, cy + (74 + i * 28) * k, 'center', 21, x === 'DISARMED' || x.startsWith('DISARMED ') ? '#fff' : red); });
    g.notes.filter((n) => g.time - n.t < 4.5).slice(-3).forEach((n, i) => this.text(n.text, cx, H * (dir ? 0.29 : 0.2) + i * 26 * k, 'center', 17, n.bad ? red : '#fff'));
  }
}
