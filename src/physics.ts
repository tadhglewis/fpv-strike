// FPV multirotor flight model, for four or six rotors. No rendering dependencies, so it runs in Node tests.
//
// Frames: world is Y-up. Body is x = right, y = up (thrust axis), z = back (nose is -z).
// Integrated at 1 kHz, the same rate as the simulated flight controller loop.
//
// What is modelled, per rotor: BLDC electrical dynamics (Kv, winding resistance, active braking),
// prop thrust/torque that fall off with advance ratio, translational lift, H-force rotor drag,
// ground effect, and vortex-ring / prop-wash disturbance. Plus battery sag and discharge, body drag
// per axis, gusting wind, gyroscopic coupling, and contacts.

export const DT = 1 / 1000;
const G = 9.80665, RHO = 1.225, TAU = Math.PI * 2;
export type Vec3 = [number, number, number];
type Quad4 = [number, number, number, number];
export type AirframeId = 'strike' | 'dropper' | 'freestyle' | 'tusker';
export type FlightMode = 'acro' | 'angle' | 'assist';
export interface Airframe {
  name: string; mass: number; payload: number; wheelbase: number; inertia: Vec3; payloadInertia: Vec3;
  kv: number; rMotor: number; iMax: number; propD: number; propP: number; ct: number; qRatio: number; jRotor: number;
  cells: number; capacity: number; rPack: number; cda: Vec3; h: number; radius: number; camTilt: number; propwash: number;
  /** Rotors, 4 unless given, and how far the feet reach below the frame, m */ rotors?: 4 | 6; feet?: number; /** Plated: hits wear it down instead of breaking it */ armoured?: boolean;
}
export interface Tune { rates: Record<'roll' | 'pitch' | 'yaw', Vec3>; throttleMid: number; throttleExpo: number; angleLimit: number; airmode: boolean }
export interface Contact { n: Vec3; depth: number; what?: string; ref?: unknown }
export interface Impact { speed: number; n: Vec3; what: string; ref?: unknown; p: Vec3 }
export interface Env {
  groundHeight(x: number, z: number): number;
  collide: ((x: number, y: number, z: number, r: number) => Contact | null) | null;
  wind: Vec3; gust: number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The 7" strike quad follows published builds (2807 1300KV, ~1.2 kg + 1 kg payload). The dropper is a small heavy-lift
// hexacopter: 13" props on low-KV motors, 8S, six munitions of 0.5 kg. The Tusker is a bigger one still, with plating and a cannon built in.
export const AIRFRAMES: Record<AirframeId, Airframe> = {
  strike: {
    name: '7-inch strike', mass: 1.25, payload: 0.95, wheelbase: 0.295, inertia: [0.0088, 0.0150, 0.0098],
    payloadInertia: [0.0040, 0.0040, 0.0010],
    kv: 1300, rMotor: 0.085, iMax: 58, propD: 0.1778, propP: 0.1016, ct: 0.112, qRatio: 0.0128, jRotor: 1.9e-5,
    cells: 6, capacity: 4.2, rPack: 0.017, cda: [0.026, 0.044, 0.016], h: 0.000052, radius: 0.17, camTilt: 28, propwash: 1,
  },
  dropper: {
    name: 'Six-rotor bomber', mass: 6.4, payload: 3.0, wheelbase: 0.780, inertia: [0.140, 0.225, 0.145],
    payloadInertia: [0.022, 0.030, 0.020],
    kv: 420, rMotor: 0.055, iMax: 65, propD: 0.3302, propP: 0.1397, ct: 0.108, qRatio: 0.0215, jRotor: 2.4e-4,
    cells: 8, capacity: 16, rPack: 0.011, cda: [0.085, 0.170, 0.065], h: 0.00026, radius: 0.42, camTilt: 15, propwash: 0.7,
    rotors: 6, feet: 0.2,
  },
  freestyle: {
    name: '5-inch freestyle', mass: 0.68, payload: 0, wheelbase: 0.225, inertia: [0.0028, 0.0049, 0.0032],
    payloadInertia: [0, 0, 0],
    kv: 1950, rMotor: 0.085, iMax: 48, propD: 0.1295, propP: 0.1092, ct: 0.125, qRatio: 0.0118, jRotor: 6.5e-6,
    cells: 6, capacity: 1.3, rPack: 0.019, cda: [0.013, 0.026, 0.009], h: 0.000024, radius: 0.13, camTilt: 30, propwash: 1,
  },
  tusker: {
    name: 'Tusker attack drone', mass: 11.5, payload: 0, wheelbase: 0.920, inertia: [0.205, 0.240, 0.215],
    payloadInertia: [0, 0, 0],
    kv: 340, rMotor: 0.048, iMax: 80, propD: 0.3810, propP: 0.1397, ct: 0.108, qRatio: 0.0280, jRotor: 4.2e-4,
    cells: 10, capacity: 24, rPack: 0.010, cda: [0.170, 0.260, 0.215], h: 0.00032, radius: 0.48, camTilt: 25, propwash: 0.6,
    rotors: 6, feet: 0.2, armoured: true,
  },
};

// Betaflight "Actual" rates, ported from applyActualRates() in src/main/fc/rc.c.
export function actualRate(x: number, center: number, max: number, expo: number) {
  const a = Math.abs(x);
  const e = a * (Math.pow(x, 5) * expo + x * (1 - expo));
  return x * center + Math.max(0, max - center) * e; // deg/s
}

export const DEFAULT_TUNE: Tune = {
  rates: { roll: [70, 670, 0.0], pitch: [70, 670, 0.0], yaw: [70, 600, 0.0] },
  throttleMid: 0.5, throttleExpo: 0.0, angleLimit: 55, airmode: true,
};

const cellOCV = (soc: number) => { // LiPo open-circuit voltage
  const p = [[0, 3.2], [0.05, 3.5], [0.15, 3.68], [0.4, 3.80], [0.6, 3.90], [0.8, 4.03], [1, 4.2]];
  for (let i = 1; i < p.length; i++) if (soc <= p[i][0]) {
    const [a, va] = p[i - 1], [b, vb] = p[i];
    return va + (vb - va) * (soc - a) / (b - a);
  }
  return 4.2;
};

function rng(seed: number) { // mulberry32: deterministic, so tests repeat
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Drone {
  env: Env; tune: Tune; rand: () => number;
  type!: AirframeId; air!: Airframe; arm!: number; mx!: number[]; mz!: number[]; spin!: number[]; /** Rotors, and each one's share of a full roll or pitch command */ n!: number; private sx!: number[]; private sz!: number[];
  kvRad!: number; kt!: number; kT!: number; j0!: number; area!: number;
  payloadFrac!: number; m!: number; I!: Vec3; hoverThrottle!: number;
  kp!: number[]; ki!: number[]; kd!: number[]; kf!: number[];
  /** position, velocity (world), attitude quaternion xyzw, body rates */
  p!: Vec3; v!: Vec3; q!: Quad4; w!: Vec3;
  om!: number[]; eff!: number[]; /** Slow random lurch of each damaged rotor, and the drift its shaking puts on the gyro and level */ limp!: number[]; shake!: Vec3; u!: number[]; wash!: number[]; gustV!: Vec3;
  iTerm!: Vec3; gLP!: Vec3; dLP!: Vec3; spLP!: Vec3;
  rc!: { roll: number; pitch: number; yaw: number; throttle: number }; rcS!: Quad4;
  soc!: number; vbat!: number; current!: number; mah!: number;
  armed!: boolean; mode!: FlightMode; crashed!: boolean; onGround!: boolean;
  accel!: Vec3; vrs!: number; impact!: Impact | null; time!: number; altHold!: number;

  constructor(type: AirframeId = 'strike', tune: Tune = DEFAULT_TUNE, env: Partial<Env> = {}) {
    this.env = { groundHeight: () => 0, collide: null, wind: [0, 0, 0], gust: 0, ...env };
    this.tune = tune;
    this.rand = rng(1234);
    this.setAirframe(type);
    this.reset([0, 0.05, 0], 0);
  }

  setAirframe(type: AirframeId) {
    this.type = type;
    const a = this.air = AIRFRAMES[type];
    const l = a.wheelbase / 2 / Math.SQRT2;
    this.arm = l;
    // order: front-right, front-left, back-right, back-left
    this.mx = [l, -l, l, -l];
    this.mz = [-l, -l, l, l];
    this.spin = [1, -1, -1, 1];
    // Six: the same four, then right and left. Neighbours turn opposite ways.
    if (a.rotors === 6) { const L = a.wheelbase / 2, s = L / 2, c = L * Math.sqrt(3) / 2; this.arm = c; this.mx = [s, -s, s, -s, L, -L]; this.mz = [-c, -c, c, c, 0, 0]; this.spin = [1, -1, 1, -1, -1, 1]; }
    this.n = this.mx.length; const far = (m: number[]) => { const k = Math.max(...m.map(Math.abs)); return m.map((x) => x / k); }; this.sx = far(this.mx); this.sz = far(this.mz);
    this.kvRad = a.kv * TAU / 60;
    this.kt = 1 / this.kvRad;
    this.kT = a.ct * RHO * a.propD ** 4 / (TAU * TAU); // N per (rad/s)^2
    this.j0 = (a.propP / a.propD) * 1.28;               // zero-thrust advance ratio
    this.area = Math.PI * (a.propD / 2) ** 2;
    this.setPayload(1);
  }

  setPayload(frac: number) {
    const a = this.air;
    this.payloadFrac = frac;
    this.m = a.mass + a.payload * frac;
    this.I = a.inertia.map((v, i) => v + a.payloadInertia[i] * frac) as Vec3;
    // The FC is tuned for each build: gains come from the control authority around hover.
    const wHover = Math.sqrt(this.m * G / this.n / this.kT), vb = a.cells * 3.9;
    this.hoverThrottle = (wHover * this.kt + (this.kT * wHover ** 2 * a.qRatio / this.kt) * a.rMotor) / vb;
    const dTdu = 2 * this.kT * wHover * vb * this.kvRad * 0.8;
    const reach = (m: number[], s: number[]) => m.reduce((t, x, i) => t + x * s[i], 0), auth = [reach(this.mz, this.sz) * dTdu / this.I[0], 0, reach(this.mx, this.sx) * dTdu / this.I[2]];
    auth[1] = this.n * (dTdu * a.qRatio + 0.35 * vb / a.rMotor * this.kt) / this.I[1];
    const wc = [30, 20, 32];
    this.kp = wc.map((w, i) => w / auth[i]);
    this.ki = this.kp.map((p, i) => p * [6, 1.8, 6][i]);
    this.kd = this.kp.map((p, i) => p * [0.016, 0, 0.016][i]);
    this.kf = auth.map((x, i) => [0.45, 0.1, 0.45][i] / x);
  }

  reset(pos: Vec3, heading = 0) {
    this.p = [...pos]; this.v = [0, 0, 0];
    this.q = [0, Math.sin(heading / 2), 0, Math.cos(heading / 2)]; // x y z w
    this.w = [0, 0, 0];
    const each = (v: number) => new Array<number>(this.n).fill(v); this.om = each(0); this.eff = each(1); this.limp = each(0); this.shake = [0, 0, 0]; this.u = each(0);
    this.wash = each(0); this.gustV = [0, 0, 0];
    this.iTerm = [0, 0, 0]; this.gLP = [0, 0, 0]; this.dLP = [0, 0, 0]; this.spLP = [0, 0, 0];
    this.rc = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    this.rcS = [0, 0, 0, 0];
    this.soc = 1; this.vbat = this.air.cells * 4.2; this.current = 0; this.mah = 0;
    this.armed = false; this.mode = 'acro'; this.crashed = false; this.onGround = true;
    this.accel = [0, 0, 0]; this.vrs = 0; this.impact = null; this.time = 0;
    this.altHold = 0;
  }

  // Rotation matrix (row-major), body -> world
  matrix() {
    const [x, y, z, w] = this.q;
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }

  get speed() { return Math.hypot(...this.v); }
  rpm(i: number) { return this.om[i] * 60 / TAU; }

  /** How badly a rotor is broken, 0 to 1. A light chip barely counts; losing half the thrust is close to 1. */
  broken(i: number) { return smooth(0.08, 0.6, 1 - this.eff[i]); }
  /** An unbalanced prop shakes the frame: that rotor's pull surges and the motion sensors wander, so the drone will not hold still. */
  private wear() {
    let worst = 0; const k = DT / 0.22, n = Math.sqrt(2 * k) * 1.7;
    for (let i = 0; i < this.n; i++) { const b = this.broken(i); if (b > 0) this.limp[i] += -this.limp[i] * k + (this.rand() * 2 - 1) * n; else this.limp[i] = 0; worst = Math.max(worst, b * Math.min(1, this.om[i] / 900)); }
    const ks = DT / 0.6, ns = Math.sqrt(2 * ks) * 1.7; for (let i = 0; i < 3; i++) this.shake[i] = worst > 0 ? this.shake[i] * (1 - ks) + (this.rand() * 2 - 1) * ns * worst : 0;
  }

  setpoints(R: number[]): Vec3 {
    const [r, p, y] = this.rcS, t = this.tune, d = Math.PI / 180;
    const yaw = -actualRate(y, ...t.rates.yaw) * d;
    if (this.mode === 'acro') return [-actualRate(p, ...t.rates.pitch) * d, yaw, -actualRate(r, ...t.rates.roll) * d];
    // Self-levelling: rotate the measured up vector (in body axes) onto the commanded one.
    const lim = t.angleLimit * d, a = p * lim, b = r * lim;
    let dx = -Math.sin(b), dy = Math.cos(a) * Math.cos(b), dz = Math.sin(a);
    const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
    const ux = R[3] + this.shake[2] * 0.16, uy = R[4], uz = R[5] + this.shake[0] * 0.16;
    let ex = dy * uz - dz * uy, ez = dx * uy - dy * ux;
    if (dx * ux + dy * uy + dz * uz < 0) { const s = Math.hypot(ex, ez) || 1; ex /= s; ez /= s; if (s < 0.05) ez = 1; }
    // Turn about the world vertical so a banked yaw does not tip the nose.
    return [clamp(ex * 6.5, -5.5, 5.5) + yaw * ux, yaw * uy, clamp(ez * 6.5, -5.5, 5.5) + yaw * uz];
  }

  controller(R: number[]) {
    const t = this.tune, rc = this.rc;
    // RC link smoothing (~250 Hz packets through a low-pass)
    const k = 1 - Math.exp(-DT / 0.008), raw = [rc.roll, rc.pitch, rc.yaw, rc.throttle];
    for (let i = 0; i < 4; i++) this.rcS[i] += (raw[i] - this.rcS[i]) * k;
    if (!this.armed) { this.u.fill(0); this.iTerm.fill(0); return; }

    let thr = clamp(this.rcS[3], 0, 1);
    if (this.mode === 'assist') { // stick = climb rate, FC holds hover thrust
      const vs = (this.rcS[3] - 0.5) * 2, target = Math.abs(vs) < 0.06 ? 0 : vs * (vs > 0 ? 9 : 7);
      const e = target - this.v[1];
      this.altHold = clamp(this.altHold + e * 0.12 * DT, -0.25, 0.25);
      thr = clamp((this.hoverThrottle + this.altHold + e * 0.09) / Math.max(0.45, R[4]), 0.02, 0.95);
      if (this.onGround && this.rcS[3] < 0.55) { thr = 0; this.altHold = 0; }
    } else {
      const m = t.throttleMid, x = thr - m, r = x > 0 ? 1 - m : m;
      thr = m + x * (1 - t.throttleExpo + t.throttleExpo * (x * x) / (r * r));
    }

    const sp = this.setpoints(R);
    const kg = 1 - Math.exp(-DT * TAU * 110), kd = 1 - Math.exp(-DT * TAU * 65), ks = 1 - Math.exp(-DT * TAU * 25);
    const tpa = 1 - 0.38 * smooth(this.hoverThrottle * 1.2, 1, thr);
        const c = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const gPrev = this.gLP[i];
      this.gLP[i] += (this.w[i] + this.shake[i] * 0.55 - gPrev) * kg;
      const dRaw = -(this.gLP[i] - gPrev) / DT;
      this.dLP[i] += (dRaw - this.dLP[i]) * kd;
      const spPrev = this.spLP[i];
      this.spLP[i] += (sp[i] - spPrev) * ks;
      const ff = (this.spLP[i] - spPrev) / DT;
      const err = sp[i] - this.gLP[i];
      // I-term relax: stop integrating while the setpoint is moving fast.
      const relax = 1 - clamp(Math.abs(sp[i] - this.spLP[i]) / 0.7, 0, 1);
      const active = this.onGround ? 0 : 1;
      this.iTerm[i] = active * clamp(this.iTerm[i] + err * this.ki[i] * relax * DT, -0.35, 0.35);
      c[i] = clamp(tpa * (err * this.kp[i] + this.dLP[i] * this.kd[i]) + this.iTerm[i] + ff * this.kf[i], -0.6, 0.6);
    }
    c[1] = clamp(c[1], -0.4, 0.4);

    // Mixer with airmode: keep the full differential and shift collective to fit.
    const mix = this.spin.map((s, i) => -this.sz[i] * c[0] + this.sx[i] * c[2] - s * c[1]);
    let hi = Math.max(...mix), lo = Math.min(...mix);
    const range = hi - lo;
    if (range > 1) { for (let i = 0; i < this.n; i++) mix[i] /= range; hi /= range; lo /= range; }
    if (t.airmode || thr > 0.05) thr = clamp(thr, -lo, 1 - hi);
    else for (let i = 0; i < this.n; i++) mix[i] *= thr / 0.05;
    if (this.onGround && this.rcS[3] < 0.03) { mix.fill(0); thr = 0; }
    const idle = 0.055;
    for (let i = 0; i < this.n; i++) this.u[i] = clamp(idle + (thr + mix[i]) * (1 - idle), idle, 1 - 0.3 * this.broken(i)); // a shaking motor overheats and is held back
  }

  step() {
    const a = this.air, R = this.matrix(), { p, v, w, om, I } = this;
    this.wear(); this.controller(R);

    // Wind: mean flow with a boundary layer, plus first-order (Dryden-like) gusts.
    const ground = this.env.groundHeight(p[0], p[2]);
    const agl = Math.max(0.02, p[1] - ground);
    const shear = clamp(Math.log(1 + agl * 2) / Math.log(41), 0, 1.4);
    const kG = DT / 0.9, sG = this.env.gust * Math.sqrt(2 * kG) * 1.7;
    for (let i = 0; i < 3; i++) this.gustV[i] += -this.gustV[i] * kG + (this.rand() + this.rand() - 1) * sG * (i === 1 ? 0.5 : 1);
    const ax = v[0] - (this.env.wind[0] + this.gustV[0]) * shear, ay = v[1] - this.gustV[1] * shear, az = v[2] - (this.env.wind[2] + this.gustV[2]) * shear;
    // Airspeed in body axes
    const bx = R[0] * ax + R[3] * ay + R[6] * az, by = R[1] * ax + R[4] * ay + R[7] * az, bz = R[2] * ax + R[5] * ay + R[8] * az;

    const F: Vec3 = [0, 0, 0], T: Vec3 = [0, 0, 0];
    let amps = 0, vrsMax = 0;
    const kW = 1 - Math.exp(-DT * TAU * 14);
    for (let i = 0; i < this.n; i++) {
      const o = om[i], n = o / TAU;
      // Local airflow at this rotor, including body rotation (gives natural rate damping)
      const lx = bx + w[1] * this.mz[i], ly = by + w[2] * this.mx[i] - w[0] * this.mz[i], lz = bz - w[1] * this.mx[i];
      const lat = Math.hypot(lx, lz);
      const jr = n > 5 ? ly / (n * a.propD) / this.j0 : 0;
      let ct = clamp(1 - jr, -0.35, 1.22);
      const tip = o * a.propD / 2;
      if (tip > 10) ct *= 1 + 2.2 * Math.min(0.12, (lat / tip) ** 2); // translational lift
      let thrust = this.kT * o * o * ct * this.eff[i] * clamp(1 + this.limp[i] * 0.4 * this.broken(i), 0.2, 1.5);

      // Vortex ring state / prop wash: descending into our own downwash with little lateral speed.
      const vi = Math.sqrt(Math.max(thrust, 0.02) / (2 * RHO * this.area));
      const x = -ly / vi;
      const inWash = smooth(0.25, 0.8, x) * (1 - smooth(1.5, 2.4, x)) * (1 - smooth(0.6, 1.6, lat / vi));
      vrsMax = Math.max(vrsMax, inWash);
      this.wash[i] += ((this.rand() * 2 - 1) * 4.2 - this.wash[i]) * kW;
      thrust *= 1 - inWash * a.propwash * (0.22 + 0.16 * this.wash[i]);

      // Ground effect (Cheeseman-Bennett)
      const h = p[1] + R[3] * this.mx[i] + R[5] * this.mz[i] - ground + 0.05;
      const r = a.propD / 2;
      if (h < r * 6 && R[4] > 0.3) thrust *= Math.min(1.3, 1 / (1 - (r / (4 * Math.max(h, r * 0.55))) ** 2));

      // Motor: back-EMF, resistance, current limit both ways (damped-light braking). Disarmed, the controller brakes gently; after a crash the blades are fouled
      const cur = clamp((this.u[i] * this.vbat - o * this.kt) / a.rMotor, -a.iMax * (this.armed || this.crashed ? 0.5 : 0.06), a.iMax);
      const qMotor = this.kt * cur;
      const qProp = this.kT * o * o * a.qRatio * clamp(1 - 0.45 * jr, 0.25, 1.25) + 2.5e-7 * o + (o > 1 ? (this.armed ? 0.0012 : 0.006) : 0);
      om[i] = Math.max(0, o + (qMotor - qProp) / a.jRotor * DT);
      amps += Math.max(0, this.u[i] * cur);

      F[1] += thrust;
      const hf = a.h * o; // rotor drag, linear in lateral airspeed
      F[0] -= hf * lx; F[2] -= hf * lz;
      T[0] += -this.mz[i] * thrust; T[2] += this.mx[i] * thrust;
      T[1] -= this.spin[i] * qMotor;
      // Gyroscopic precession of the spinning rotor
      const L = this.spin[i] * a.jRotor * o;
      T[0] += w[2] * L; T[2] -= w[0] * L;
    }
    this.vrs = vrsMax;

    // Battery
    this.current += (amps + (this.armed ? 0.6 : 0) - this.current) * 0.05;
    const mahStep = this.current * DT / 3.6;
    this.mah += mahStep; this.soc = Math.max(0, this.soc - mahStep / (a.capacity * 1000));
    this.vbat = Math.max(a.cells * 2.4, a.cells * cellOCV(this.soc) - this.current * a.rPack);

    // Body drag, per axis
    const q = 0.5 * RHO, sp = Math.hypot(bx, by, bz);
    F[0] -= q * a.cda[0] * sp * bx; F[1] -= q * a.cda[1] * sp * by; F[2] -= q * a.cda[2] * sp * bz;
    for (let i = 0; i < 3; i++) T[i] -= (0.0009 * w[i] + 0.00004 * w[i] * Math.abs(w[i])) * (this.m / 1.5);

    let fx = R[0] * F[0] + R[1] * F[1] + R[2] * F[2], fy = R[3] * F[0] + R[4] * F[1] + R[5] * F[2], fz = R[6] * F[0] + R[7] * F[1] + R[8] * F[2];
    fy -= this.m * G;

    // Ground contact on four feet and the four corners of the top plate; terrain only, walls and props are handled as a sphere below.
    let touching = false;
    if (agl < 0.6) {
      const k = this.m * 550, c = this.m * 9;
      for (let j = 0; j < 8; j++) {
        const i = j & 3, rx = this.mx[i] * 1.15, ry = j < 4 ? -(a.feet ?? 0.045) : 0.06, rz = this.mz[i] * 1.15;
        const wx = R[0] * rx + R[1] * ry + R[2] * rz, wy = R[3] * rx + R[4] * ry + R[5] * rz, wz = R[6] * rx + R[7] * ry + R[8] * rz;
        const pen = this.env.groundHeight(p[0] + wx, p[2] + wz) - (p[1] + wy);
        if (pen <= 0) continue;
        touching = true;
        // Velocity of this foot
        const cx = w[1] * rz - w[2] * ry, cy = w[2] * rx - w[0] * rz, cz = w[0] * ry - w[1] * rx;
        const vx = v[0] + R[0] * cx + R[1] * cy + R[2] * cz, vy = v[1] + R[3] * cx + R[4] * cy + R[5] * cz, vz = v[2] + R[6] * cx + R[7] * cy + R[8] * cz;
        this.hit(-vy, [0, 1, 0], 'ground');
        const N = Math.max(0, k * Math.min(pen, 0.12) - c * vy);
        const vt = Math.hypot(vx, vz), mu = Math.min(0.7 * N, this.m * 60 * vt) / (vt || 1);
        const f = [-vx * mu, N, -vz * mu];
        fx += f[0]; fy += f[1]; fz += f[2];
        const lfx = R[0] * f[0] + R[3] * f[1] + R[6] * f[2], lfy = R[1] * f[0] + R[4] * f[1] + R[7] * f[2], lfz = R[2] * f[0] + R[5] * f[1] + R[8] * f[2];
        T[0] += ry * lfz - rz * lfy; T[1] += rz * lfx - rx * lfz; T[2] += rx * lfy - ry * lfx;
      }
    }
    this.onGround = touching;

    // Integrate (semi-implicit Euler)
    this.accel = [fx / this.m, fy / this.m + G, fz / this.m];
    for (let i = 0; i < 3; i++) v[i] += [fx, fy, fz][i] / this.m * DT;
    const Lx = I[0] * w[0], Ly = I[1] * w[1], Lz = I[2] * w[2];
    w[0] += (T[0] - (w[1] * Lz - w[2] * Ly)) / I[0] * DT;
    w[1] += (T[1] - (w[2] * Lx - w[0] * Lz)) / I[1] * DT;
    w[2] += (T[2] - (w[0] * Ly - w[1] * Lx)) / I[2] * DT;
    for (let i = 0; i < 3; i++) { w[i] = clamp(w[i], -45, 45); p[i] += v[i] * DT; }
    if (p[1] < this.env.groundHeight(p[0], p[2]) - 0.1) { p[1] = this.env.groundHeight(p[0], p[2]); v[1] = Math.max(0, v[1]); }

    const [qx, qy, qz, qw] = this.q, h = DT / 2;
    const nq = [qx + h * (qw * w[0] + qy * w[2] - qz * w[1]), qy + h * (qw * w[1] + qz * w[0] - qx * w[2]),
      qz + h * (qw * w[2] + qx * w[1] - qy * w[0]), qw - h * (qx * w[0] + qy * w[1] + qz * w[2])];
    const nl = Math.hypot(...nq);
    this.q = nq.map((c) => c / nl) as Quad4;

    // Obstacles
    const c = this.env.collide && this.env.collide(p[0], p[1], p[2], a.radius);
    if (c) {
      const vn = v[0] * c.n[0] + v[1] * c.n[1] + v[2] * c.n[2];
      for (let i = 0; i < 3; i++) p[i] += c.n[i] * c.depth;
      if (vn < 0) {
        this.hit(-vn, c.n, c.what || 'object', c.ref);
        const e = 1.3;
        for (let i = 0; i < 3; i++) v[i] = (v[i] - c.n[i] * vn) * 0.985 + c.n[i] * (vn - vn * e);
        // Off-centre contact kicks the attitude
        const lx = R[0] * c.n[0] + R[3] * c.n[1] + R[6] * c.n[2], lz = R[2] * c.n[0] + R[5] * c.n[1] + R[8] * c.n[2];
        w[0] += clamp(-lz * vn * 1.6, -10, 10) * -1; w[2] += clamp(lx * vn * 1.6, -10, 10);
        w[1] += (this.rand() - 0.5) * -vn;
      }
    }
    this.time += DT;
  }

  hit(speed: number, n: Vec3, what: string, ref?: unknown) {
    if (speed > 1.2 && (!this.impact || speed > this.impact.speed)) this.impact = { speed, n, what, ref, p: [...this.p] };
    if (this.crashed) return;
    if (speed > 9) { this.crashed = true; this.armed = false; }
    else if (speed > 4.5 && what !== 'ground') this.eff[Math.floor(this.rand() * this.n)] *= 0.86; // chipped prop
  }
}
