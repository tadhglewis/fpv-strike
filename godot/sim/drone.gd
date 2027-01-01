class_name Drone
## Runs at 1 kHz in 64-bit floats, never Vector3 (32-bit), so that a flight comes out the same everywhere. test/golden.gd replays recorded ones.
## World is Y-up. Body is x right, y up (thrust), z back (nose is -z).

const DT := 1.0 / 1000.0
const G := 9.80665
const RHO := 1.225
const DRAG := 0.16
const OCV := [[0.0, 3.2], [0.05, 3.5], [0.15, 3.68], [0.4, 3.80], [0.6, 3.90], [0.8, 4.03], [1.0, 4.2]]

var env: SimEnv
var tune: Dictionary
var rng: Rand.Rng
var type: String
var air: Dictionary
var arm: float
var mx: PackedFloat64Array
var mz: PackedFloat64Array
var spin: PackedFloat64Array
var n: int
var sx: PackedFloat64Array
var sz: PackedFloat64Array
var kv_rad: float
var kt: float
var kT: float
var j0: float
var area: float
var payload_frac: float
var m: float
var I: PackedFloat64Array
var hover_throttle: float
var kp: PackedFloat64Array
var ki: PackedFloat64Array
var kd: PackedFloat64Array
var kf: PackedFloat64Array
var p: PackedFloat64Array
var v: PackedFloat64Array
## x y z w
var q: PackedFloat64Array
var w: PackedFloat64Array
var om: PackedFloat64Array
var eff: PackedFloat64Array
var limp: PackedFloat64Array
var shake: PackedFloat64Array
var u: PackedFloat64Array
var wash: PackedFloat64Array
var gust_v: PackedFloat64Array
var i_term: PackedFloat64Array
var g_lp: PackedFloat64Array
var d_lp: PackedFloat64Array
var sp_lp: PackedFloat64Array
var rc_roll := 0.0
var rc_pitch := 0.0
var rc_yaw := 0.0
var rc_throttle := 0.0
var rc_s: PackedFloat64Array
var soc: float
var vbat: float
var current: float
var mah: float
var armed: bool
var mode: String
var crashed: bool
var on_ground: bool
var accel: PackedFloat64Array
var vrs: float
## {speed, n, what, ref, p}, or empty
var impact: Dictionary
var time: float
var alt_hold: float
## Climb that assist adds with the throttle in the middle, m/s, to get back to a height: see game/height.gd
var climb := 0.0

# Fixed per airframe, kept out of the dictionary because step() reads them 1,000 times a second
var _prop_d: float
var _i_max: float
var _r_motor: float
var _q_ratio: float
var _j_rotor: float
var _h: float
var _wash_k: float
var _feet: float
var _radius: float
var _cells: float
var _capacity: float
var _r_pack: float
var _cda: PackedFloat64Array
var _fast: float
var _fast_lean: float
var _slip: float
var _k_rc := 1.0 - exp(-DT / 0.008)
var _k_g := 1.0 - exp(-DT * TAU * 110.0)
var _k_d := 1.0 - exp(-DT * TAU * 65.0)
var _k_s := 1.0 - exp(-DT * TAU * 25.0)
var _k_w := 1.0 - exp(-DT * TAU * 14.0)
var _gust_k := DT / 0.9
var _gust_s := sqrt(2.0 * (DT / 0.9))
var _limp_k := DT / 0.22
var _limp_n := sqrt(2.0 * (DT / 0.22)) * 1.7
var _shake_k := DT / 0.6
var _shake_n := sqrt(2.0 * (DT / 0.6)) * 1.7
var _shear_ln := log(41.0)
# Worked out once a step, or kept between steps so nothing is made anew
var _broke := PackedFloat64Array()
var _dice := PackedFloat64Array()
var _mix := PackedFloat64Array()
var _c := PackedFloat64Array([0.0, 0.0, 0.0])
var _cell := PackedFloat64Array([1.0, 0.0, 0.0, 0.0, 1.0, 0.0]) # the stretch of the discharge curve in use: from, to, volts, rise, run, start


func _init(t := "strike", tn: Dictionary = Airframes.default_tune(), e: SimEnv = SimEnv.new()) -> void:
	env = e
	tune = tn
	rng = Rand.Rng.new(1234)
	set_airframe(t)
	reset([0.0, 0.05, 0.0], 0.0)


static func smooth(a: float, b: float, x: float) -> float:
	var t := clampf((x - a) / (b - a), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


## Betaflight "Actual" rates, deg/s
static func actual_rate(x: float, center: float, top: float, expo: float) -> float:
	var e := absf(x) * (pow(x, 5.0) * expo + x * (1.0 - expo))
	return x * center + maxf(0.0, top - center) * e


func _find_cell(s: float) -> bool:
	for i in range(1, OCV.size()):
		if s <= OCV[i][0]:
			var a: float = OCV[i - 1][0]
			var va: float = OCV[i - 1][1]
			_cell = PackedFloat64Array([a if i > 1 else -INF, OCV[i][0], va, float(OCV[i][1]) - va, float(OCV[i][0]) - a, a])
			return true
	return false


static func _far(a: PackedFloat64Array) -> PackedFloat64Array:
	var k := 0.0
	for x in a:
		k = maxf(k, absf(x))
	var out := PackedFloat64Array()
	for x in a:
		out.append(x / k)
	return out


func set_airframe(t: String) -> void:
	type = t
	air = Airframes.ALL[t]
	var wb: float = air.wheelbase
	var l := wb / 2.0 / sqrt(2.0)
	arm = l
	# front-right, front-left, back-right, back-left
	mx = PackedFloat64Array([l, -l, l, -l])
	mz = PackedFloat64Array([-l, -l, l, l])
	spin = PackedFloat64Array([1.0, -1.0, -1.0, 1.0])
	if air.rotors == 6:
		var L := wb / 2.0
		var s := L / 2.0
		var c := L * sqrt(3.0) / 2.0
		arm = c
		mx = PackedFloat64Array([s, -s, s, -s, L, -L])
		mz = PackedFloat64Array([-c, -c, c, c, 0.0, 0.0])
		spin = PackedFloat64Array([1.0, -1.0, 1.0, -1.0, -1.0, 1.0])
	n = mx.size()
	_broke = _each(0.0)
	_mix = _each(0.0)
	_dice.resize(n + 6)
	sx = _far(mx)
	sz = _far(mz)
	_prop_d = air.propD
	_i_max = air.iMax
	_r_motor = air.rMotor
	_q_ratio = air.qRatio
	_j_rotor = air.jRotor
	_h = air.h
	_wash_k = air.propwash
	_feet = air.feet
	_radius = air.radius
	_cells = air.cells
	_capacity = air.capacity
	_r_pack = air.rPack
	_cda = PackedFloat64Array(air.cda)
	_fast = air.get("fast", INF)
	_fast_lean = air.get("fastLean", INF)
	_slip = air.get("slip", 1.0)
	kv_rad = float(air.kv) * TAU / 60.0
	kt = 1.0 / kv_rad
	kT = float(air.ct) * RHO * pow(_prop_d, 4.0) / (TAU * TAU)
	j0 = (float(air.propP) / _prop_d) * 1.28
	area = PI * (_prop_d / 2.0) * (_prop_d / 2.0)
	set_payload(1.0)


func set_payload(frac: float) -> void:
	payload_frac = frac
	m = float(air.mass) + float(air.payload) * frac
	I = PackedFloat64Array([0.0, 0.0, 0.0])
	for i in 3:
		I[i] = float(air.inertia[i]) + float(air.payloadInertia[i]) * frac
	var w_hover := sqrt(m * G / n / kT)
	var vb := _cells * 3.9
	hover_throttle = (w_hover * kt + (kT * w_hover * w_hover * _q_ratio / kt) * _r_motor) / vb
	var dtdu := 2.0 * kT * w_hover * vb * kv_rad * 0.8
	var rx := 0.0
	var rz := 0.0
	for i in n:
		rx += mz[i] * sz[i]
		rz += mx[i] * sx[i]
	var auth := [rx * dtdu / I[0], n * (dtdu * _q_ratio + 0.35 * vb / _r_motor * kt) / I[1], rz * dtdu / I[2]]
	var wc := [30.0, 20.0, 32.0]
	var a_i := [6.0, 1.8, 6.0]
	var a_d := [0.016, 0.0, 0.016]
	var a_f := [0.45, 0.1, 0.45]
	kp = PackedFloat64Array([0.0, 0.0, 0.0])
	ki = kp.duplicate()
	kd = kp.duplicate()
	kf = kp.duplicate()
	for i in 3:
		kp[i] = wc[i] / auth[i]
		ki[i] = kp[i] * a_i[i]
		kd[i] = kp[i] * a_d[i]
		kf[i] = a_f[i] / auth[i]


func _each(x: float) -> PackedFloat64Array:
	var a := PackedFloat64Array()
	a.resize(n)
	a.fill(x)
	return a


func reset(pos: Array, heading := 0.0) -> void:
	var zero := PackedFloat64Array([0.0, 0.0, 0.0])
	p = PackedFloat64Array(pos)
	v = zero.duplicate()
	q = PackedFloat64Array([0.0, sin(heading / 2.0), 0.0, cos(heading / 2.0)])
	w = zero.duplicate()
	om = _each(0.0)
	eff = _each(1.0)
	limp = _each(0.0)
	shake = zero.duplicate()
	u = _each(0.0)
	wash = _each(0.0)
	gust_v = zero.duplicate()
	i_term = zero.duplicate()
	g_lp = zero.duplicate()
	d_lp = zero.duplicate()
	sp_lp = zero.duplicate()
	rc_roll = 0.0
	rc_pitch = 0.0
	rc_yaw = 0.0
	rc_throttle = 0.0
	rc_s = PackedFloat64Array([0.0, 0.0, 0.0, 0.0])
	soc = 1.0
	vbat = _cells * 4.2
	current = 0.0
	mah = 0.0
	armed = false
	mode = "acro"
	crashed = false
	on_ground = true
	accel = zero.duplicate()
	vrs = 0.0
	impact = {}
	time = 0.0
	alt_hold = 0.0
	climb = 0.0


## Row-major, body to world
func matrix() -> PackedFloat64Array:
	var x := q[0]
	var y := q[1]
	var z := q[2]
	var s := q[3]
	return PackedFloat64Array([1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * s), 2.0 * (x * z + y * s),
		2.0 * (x * y + z * s), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * s),
		2.0 * (x * z - y * s), 2.0 * (y * z + x * s), 1.0 - 2.0 * (x * x + y * y)])


func speed() -> float:
	return sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])


func rpm(i: int) -> float:
	return om[i] * 60.0 / TAU


func broken(i: int) -> float:
	return smooth(0.08, 0.6, 1.0 - eff[i])


func _wear() -> void:
	var worst := 0.0
	for i in n:
		var b := 0.0 if eff[i] == 1.0 else broken(i)
		_broke[i] = b
		if b > 0.0:
			limp[i] += -limp[i] * _limp_k + (rng.next() * 2.0 - 1.0) * _limp_n
		else:
			limp[i] = 0.0
		worst = maxf(worst, b * minf(1.0, om[i] / 900.0))
	for i in 3:
		shake[i] = shake[i] * (1.0 - _shake_k) + (rng.next() * 2.0 - 1.0) * _shake_n * worst if worst > 0.0 else 0.0


func _setpoints(R3: float, R4: float, R5: float) -> PackedFloat64Array:
	var r := rc_s[0]
	var pt := rc_s[1]
	var d := PI / 180.0
	var rates: Dictionary = tune.rates
	var yaw := -actual_rate(rc_s[2], rates.yaw[0], rates.yaw[1], rates.yaw[2]) * d
	if mode == "acro":
		return PackedFloat64Array([-actual_rate(pt, rates.pitch[0], rates.pitch[1], rates.pitch[2]) * d, yaw,
			-actual_rate(r, rates.roll[0], rates.roll[1], rates.roll[2]) * d])
	# Self-levelling: rotate the measured up vector (in body axes) onto the commanded one.
	var lim: float = float(tune.angleLimit) * d
	var a := pt * lim
	var b := r * lim
	var dx := -sin(b)
	var dy := cos(a) * cos(b)
	var dz := sin(a)
	var l := sqrt(dx * dx + dy * dy + dz * dz)
	dx /= l
	dy /= l
	dz /= l
	var ux := R3 + shake[2] * 0.16
	var uy := R4
	var uz := R5 + shake[0] * 0.16
	var ex := dy * uz - dz * uy
	var ez := dx * uy - dy * ux
	if dx * ux + dy * uy + dz * uz < 0.0:
		var s := sqrt(ex * ex + ez * ez)
		if s == 0.0:
			s = 1.0
		ex /= s
		ez /= s
		if s < 0.05:
			ez = 1.0
	return PackedFloat64Array([clampf(ex * 6.5, -5.5, 5.5) + yaw * ux, yaw * uy, clampf(ez * 6.5, -5.5, 5.5) + yaw * uz])


func _controller(R3: float, R4: float, R5: float) -> void:
	rc_s[0] += (rc_roll - rc_s[0]) * _k_rc
	rc_s[1] += (rc_pitch - rc_s[1]) * _k_rc
	rc_s[2] += (rc_yaw - rc_s[2]) * _k_rc
	rc_s[3] += (rc_throttle - rc_s[3]) * _k_rc
	if not armed:
		u.fill(0.0)
		i_term.fill(0.0)
		return

	var thr := clampf(rc_s[3], 0.0, 1.0)
	if mode == "assist": # stick = climb rate, FC holds hover thrust
		var vs := (rc_s[3] - 0.5) * 2.0
		var target := climb if absf(vs) < 0.06 else vs * (9.0 if vs > 0.0 else 7.0)
		var e := target - v[1]
		alt_hold = clampf(alt_hold + e * 0.12 * DT, -0.25, 0.25)
		thr = clampf((hover_throttle + alt_hold + e * 0.09) / maxf(0.45, R4), 0.02, 0.95)
		if on_ground and rc_s[3] < 0.55:
			thr = 0.0
			alt_hold = 0.0
	else:
		var mid: float = tune.throttleMid
		var expo: float = tune.throttleExpo
		var x := thr - mid
		var r := 1.0 - mid if x > 0.0 else mid
		thr = mid + x * (1.0 - expo + expo * (x * x) / (r * r))

	var sp := _setpoints(R3, R4, R5)
	var tpa := 1.0 - 0.38 * smooth(hover_throttle * 1.2, 1.0, thr)
	var c := _c
	var active := 0.0 if on_ground else 1.0
	for i in 3:
		var g_prev := g_lp[i]
		var g := g_prev + (w[i] + shake[i] * 0.55 - g_prev) * _k_g
		g_lp[i] = g
		var d_raw := -(g - g_prev) / DT
		d_lp[i] += (d_raw - d_lp[i]) * _k_d
		var sp_prev := sp_lp[i]
		var s := sp_prev + (sp[i] - sp_prev) * _k_s
		sp_lp[i] = s
		var ff := (s - sp_prev) / DT
		var err := sp[i] - g
		# I-term relax: stop integrating while the setpoint is moving fast. Yaw is weak and slow, so it stores nothing through a turn.
		var relax := 1.0 - clampf(maxf(absf(sp[1]), absf(err)) / 0.6 if i == 1 else absf(sp[i] - s) / 0.7, 0.0, 1.0)
		var it := active * clampf(i_term[i] + err * ki[i] * relax * DT, -0.35, 0.35)
		i_term[i] = it
		c[i] = clampf(tpa * (err * kp[i] + d_lp[i] * kd[i]) + it + ff * kf[i] + (sp[1] * kp[1] * DRAG if i == 1 else 0.0), -0.6, 0.6)
	c[1] = clampf(c[1], -0.4, 0.4)

	# Mixer with airmode: keep the full differential and shift collective to fit.
	var mix := _mix
	var hi := -INF
	var lo := INF
	for i in n:
		var x := -sz[i] * c[0] + sx[i] * c[2] - spin[i] * c[1]
		mix[i] = x
		hi = maxf(hi, x)
		lo = minf(lo, x)
	var rng_ := hi - lo
	if rng_ > 1.0:
		for i in n:
			mix[i] /= rng_
		hi /= rng_
		lo /= rng_
	if tune.airmode or thr > 0.05:
		# JavaScript's clamp tests the low end first, which matters when the two cross
		thr = -lo if thr < -lo else (1.0 - hi if thr > 1.0 - hi else thr)
	else:
		for i in n:
			mix[i] *= thr / 0.05
	if on_ground and rc_s[3] < 0.03:
		mix.fill(0.0)
		thr = 0.0
	const IDLE := 0.055
	for i in n:
		u[i] = clampf(IDLE + (thr + mix[i]) * (1.0 - IDLE), IDLE, 1.0 - 0.3 * _broke[i])


func step() -> void:
	var qx := q[0]
	var qy := q[1]
	var qz := q[2]
	var qw := q[3]
	# Row-major, body to world, as matrix() gives it
	var R0 := 1.0 - 2.0 * (qy * qy + qz * qz)
	var R1 := 2.0 * (qx * qy - qz * qw)
	var R2 := 2.0 * (qx * qz + qy * qw)
	var R3 := 2.0 * (qx * qy + qz * qw)
	var R4 := 1.0 - 2.0 * (qx * qx + qz * qz)
	var R5 := 2.0 * (qy * qz - qx * qw)
	var R6 := 2.0 * (qx * qz - qy * qw)
	var R7 := 2.0 * (qy * qz + qx * qw)
	var R8 := 1.0 - 2.0 * (qx * qx + qy * qy)
	_wear()
	_controller(R3, R4, R5)
	var w0 := w[0]
	var w1 := w[1]
	var w2 := w[2]
	var px := p[0]
	var py := p[1]
	var pz := p[2]

	# Wind: mean flow with a boundary layer, plus first-order (Dryden-like) gusts.
	var gnd := env.ground(px, pz)
	var agl := maxf(0.02, py - gnd)
	var shear := clampf(log(1.0 + agl * 2.0) / _shear_ln, 0.0, 1.4)
	var s_g := env.gust * _gust_s * 1.7
	rng.fill(_dice) # six for the wind, then one for each rotor's wash
	gust_v[0] += -gust_v[0] * _gust_k + (_dice[0] + _dice[1] - 1.0) * s_g
	gust_v[1] += -gust_v[1] * _gust_k + (_dice[2] + _dice[3] - 1.0) * s_g * 0.5
	gust_v[2] += -gust_v[2] * _gust_k + (_dice[4] + _dice[5] - 1.0) * s_g
	var ax := v[0] - (env.wind[0] + gust_v[0]) * shear
	var ay := v[1] - gust_v[1] * shear
	var az := v[2] - (env.wind[2] + gust_v[2]) * shear
	var bx := R0 * ax + R3 * ay + R6 * az
	var by := R1 * ax + R4 * ay + R7 * az
	var bz := R2 * ax + R5 * ay + R8 * az

	# How much of the usual drag is left: all of it, except on an airframe crossing the ground above its "fast"
	var ease := 1.0
	if _fast < INF:
		var fast := _fast if mode == "acro" else minf(_fast, _fast_lean * sqrt(tan(float(tune.angleLimit) * PI / 180.0)))
		var flat := sqrt(ax * ax + az * az)
		if flat > fast:
			ease = (fast + (flat - fast) * _slip) / flat

	var F0 := 0.0
	var F1 := 0.0
	var F2 := 0.0
	var T0 := 0.0
	var T1 := 0.0
	var T2 := 0.0
	var amps := 0.0
	var vrs_max := 0.0
	var half := _prop_d / 2.0
	var i_lo := -_i_max * (0.5 if armed or crashed else 0.06)
	for i in n:
		var o := om[i]
		var rps := o / TAU
		var xi := mx[i]
		var zi := mz[i]
		# Local airflow at this rotor, including body rotation (gives natural rate damping)
		var lx := bx + w1 * zi
		var ly := by + w2 * xi - w0 * zi
		var lz := bz - w1 * xi
		var lat := sqrt(lx * lx + lz * lz)
		var jr := ly / (rps * _prop_d) / j0 if rps > 5.0 else 0.0
		var ct := clampf(1.0 - jr, -0.35, 1.22)
		var tip := o * _prop_d / 2.0
		if tip > 10.0:
			var tl := lat / tip
			ct *= 1.0 + 2.2 * minf(0.12, tl * tl) # translational lift
		var thrust := kT * o * o * ct * eff[i]
		if _broke[i] > 0.0:
			thrust *= clampf(1.0 + limp[i] * 0.4 * _broke[i], 0.2, 1.5)

		# Vortex ring state / prop wash: descending into our own downwash with little lateral speed.
		var vi := sqrt(maxf(thrust, 0.02) / (2.0 * RHO * area))
		var x := -ly / vi
		wash[i] += ((_dice[6 + i] * 2.0 - 1.0) * 4.2 - wash[i]) * _k_w
		if x > 0.25 and x < 2.4:
			var in_wash := smooth(0.25, 0.8, x) * (1.0 - smooth(1.5, 2.4, x)) * (1.0 - smooth(0.6, 1.6, lat / vi))
			vrs_max = maxf(vrs_max, in_wash)
			thrust *= 1.0 - in_wash * _wash_k * (0.22 + 0.16 * wash[i])

		# Ground effect (Cheeseman-Bennett)
		var h := py + R3 * xi + R5 * zi - gnd + 0.05
		if h < half * 6.0 and R4 > 0.3:
			var ge := half / (4.0 * maxf(h, half * 0.55))
			thrust *= minf(1.3, 1.0 / (1.0 - ge * ge))

		# Motor: back-EMF, resistance, current limit both ways (damped-light braking)
		var cur := clampf((u[i] * vbat - o * kt) / _r_motor, i_lo, _i_max)
		var q_motor := kt * cur
		var q_prop := kT * o * o * _q_ratio * clampf(1.0 - 0.45 * jr, 0.25, 1.25) + 2.5e-7 * o + ((0.0012 if armed else 0.006) if o > 1.0 else 0.0)
		om[i] = maxf(0.0, o + (q_motor - q_prop) / _j_rotor * DT)
		amps += maxf(0.0, u[i] * cur)

		F1 += thrust
		var hf := _h * o * ease # rotor drag, linear in lateral airspeed
		F0 -= hf * lx
		F2 -= hf * lz
		T0 += -zi * thrust
		T2 += xi * thrust
		T1 -= spin[i] * q_motor
		# Gyroscopic precession of the spinning rotor
		var L := spin[i] * _j_rotor * o
		T0 += w2 * L
		T2 -= w0 * L
	vrs = vrs_max

	# Battery
	current += (amps + (0.6 if armed else 0.0) - current) * 0.05
	var mah_step := current * DT / 3.6
	mah += mah_step
	soc = maxf(0.0, soc - mah_step / (_capacity * 1000.0))
	var ocv := 4.2
	if (soc > _cell[0] and soc <= _cell[1]) or _find_cell(soc):
		ocv = _cell[2] + _cell[3] * (soc - _cell[5]) / _cell[4]
	vbat = maxf(_cells * 2.4, _cells * ocv - current * _r_pack)

	# Body drag, per axis
	var dyn := 0.5 * RHO * ease * ease
	var spd := sqrt(bx * bx + by * by + bz * bz)
	F0 -= dyn * _cda[0] * spd * bx
	F1 -= dyn * _cda[1] * spd * by
	F2 -= dyn * _cda[2] * spd * bz
	T0 -= (0.0009 * w0 + 0.00004 * w0 * absf(w0)) * (m / 1.5)
	T1 -= (0.0009 * w1 + 0.00004 * w1 * absf(w1)) * (m / 1.5)
	T2 -= (0.0009 * w2 + 0.00004 * w2 * absf(w2)) * (m / 1.5)

	var fx := R0 * F0 + R1 * F1 + R2 * F2
	var fy := R3 * F0 + R4 * F1 + R5 * F2
	var fz := R6 * F0 + R7 * F1 + R8 * F2
	fy -= m * G

	# Ground contact on four feet and the four corners of the top plate; terrain only, walls and props are handled as a sphere below.
	var touching := false
	if agl < 0.6:
		var k := m * 550.0
		var cd := m * 9.0
		for j in 8:
			var i := j & 3
			var rx := mx[i] * 1.15
			var ry := -_feet if j < 4 else 0.06
			var rz := mz[i] * 1.15
			var wx := R0 * rx + R1 * ry + R2 * rz
			var wy := R3 * rx + R4 * ry + R5 * rz
			var wz := R6 * rx + R7 * ry + R8 * rz
			var pen := env.ground(px + wx, pz + wz) - (py + wy)
			if pen <= 0.0:
				continue
			touching = true
			var cx := w1 * rz - w2 * ry
			var cy := w2 * rx - w0 * rz
			var cz := w0 * ry - w1 * rx
			var vx := v[0] + R0 * cx + R1 * cy + R2 * cz
			var vy := v[1] + R3 * cx + R4 * cy + R5 * cz
			var vz := v[2] + R6 * cx + R7 * cy + R8 * cz
			hit(-vy, 0.0, 1.0, 0.0, "ground")
			var N := maxf(0.0, k * minf(pen, 0.12) - cd * vy)
			var vt := sqrt(vx * vx + vz * vz)
			var mu := minf(0.7 * N, m * 60.0 * vt) / (vt if vt != 0.0 else 1.0)
			var f0 := -vx * mu
			var f2 := -vz * mu
			fx += f0
			fy += N
			fz += f2
			var lfx := R0 * f0 + R3 * N + R6 * f2
			var lfy := R1 * f0 + R4 * N + R7 * f2
			var lfz := R2 * f0 + R5 * N + R8 * f2
			T0 += ry * lfz - rz * lfy
			T1 += rz * lfx - rx * lfz
			T2 += rx * lfy - ry * lfx
	on_ground = touching

	# Integrate (semi-implicit Euler)
	accel[0] = fx / m
	accel[1] = fy / m + G
	accel[2] = fz / m
	v[0] += fx / m * DT
	v[1] += fy / m * DT
	v[2] += fz / m * DT
	var Lx := I[0] * w0
	var Ly := I[1] * w1
	var Lz := I[2] * w2
	# The rates change one after another, each seeing the ones before it
	w0 += (T0 - (w1 * Lz - w2 * Ly)) / I[0] * DT
	w1 += (T1 - (w2 * Lx - w0 * Lz)) / I[1] * DT
	w2 += (T2 - (w0 * Ly - w1 * Lx)) / I[2] * DT
	w0 = clampf(w0, -45.0, 45.0)
	w1 = clampf(w1, -45.0, 45.0)
	w2 = clampf(w2, -45.0, 45.0)
	px += v[0] * DT
	py += v[1] * DT
	pz += v[2] * DT
	var under := env.ground(px, pz)
	if py < under - 0.1:
		py = under
		v[1] = maxf(0.0, v[1])

	const HD := DT / 2.0
	var nx := qx + HD * (qw * w0 + qy * w2 - qz * w1)
	var ny := qy + HD * (qw * w1 + qz * w0 - qx * w2)
	var nz := qz + HD * (qw * w2 + qx * w1 - qy * w0)
	var nw := qw - HD * (qx * w0 + qy * w1 + qz * w2)
	var nl := sqrt(nx * nx + ny * ny + nz * nz + nw * nw)
	q[0] = nx / nl
	q[1] = ny / nl
	q[2] = nz / nl
	q[3] = nw / nl

	# Obstacles
	var c := env.collide(px, py, pz, _radius)
	if c:
		var vn := v[0] * c.nx + v[1] * c.ny + v[2] * c.nz
		px += c.nx * c.depth
		py += c.ny * c.depth
		pz += c.nz * c.depth
		if vn < 0.0:
			p[0] = px
			p[1] = py
			p[2] = pz
			hit(-vn, c.nx, c.ny, c.nz, c.what, c.ref)
			var e := vn - vn * 1.3
			v[0] = (v[0] - c.nx * vn) * 0.985 + c.nx * e
			v[1] = (v[1] - c.ny * vn) * 0.985 + c.ny * e
			v[2] = (v[2] - c.nz * vn) * 0.985 + c.nz * e
			# Off-centre contact kicks the attitude
			var lx := R0 * c.nx + R3 * c.ny + R6 * c.nz
			var lz := R2 * c.nx + R5 * c.ny + R8 * c.nz
			w0 += -clampf(-lz * vn * 1.6, -10.0, 10.0)
			w2 += clampf(lx * vn * 1.6, -10.0, 10.0)
			w1 += (rng.next() - 0.5) * -vn
	p[0] = px
	p[1] = py
	p[2] = pz
	w[0] = w0
	w[1] = w1
	w[2] = w2
	time += DT


func hit(s: float, nx: float, ny: float, nz: float, what: String, ref: Variant = null) -> void:
	if s > 1.2 and (impact.is_empty() or s > float(impact.speed)):
		impact = {"speed": s, "n": [nx, ny, nz], "what": what, "ref": ref, "p": [p[0], p[1], p[2]]}
	if crashed:
		return
	if s > 9.0:
		crashed = true
		armed = false
	elif s > 4.5 and what != "ground":
		eff[int(rng.next() * n)] *= 0.86 # chipped prop
