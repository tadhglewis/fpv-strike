class_name Reaper
## The aircraft flies itself in a circle around whatever its camera is looking at. The player aims the camera, zooms, and may bank it by hand.
const STORES := {"agm": {"name": "AGM-114", "load": 8, "size": 7.0, "lethal": 11.0}, "gbu": {"name": "GBU-12", "load": 2, "size": 40.0, "lethal": 34.0}}
const SPEED := 62.0
const R := 600.0
class Shot:
	var kind := "agm"; var p: PackedFloat64Array; var v: PackedFloat64Array; var t := 0.0; var mesh: Node3D; var to: Variant = null
var w: BakedMap
var p: PackedFloat64Array
var yaw := -PI / 2
var bank := 0.0
var aim: PackedFloat64Array
var zoom := 0.12
var left := {"agm": 8, "gbu": 2}
var shots: Array[Shot] = []
var thermal := false
var chase := false
var hp := 1.0 # what flak has left of it
var jolt := 0.0
var hit_t := 0.0
var cool := 0.0
var empty := 0.0
var lock: Variant = null
var still := 0.0
var fov: float: get = _fov
var range_: float: get = _range
var width: float: get = _width # metres of ground across the height of the picture
var v: PackedFloat64Array: get = _v
func _init(map: BakedMap, at: PackedFloat64Array) -> void: w = map; var y := w.ground(at[0], at[2]); aim = PackedFloat64Array([at[0], y, at[2]]); p = PackedFloat64Array([at[0] + 150, y + 520, at[2] + R])
static func hyp(x: float, y: float, z := 0.0) -> float: return sqrt(x * x + y * y + z * z)
func _fov() -> float: return 36 * pow(2.0 / 36, zoom)
func _range() -> float: return hyp(p[0] - aim[0], p[1] - aim[1], p[2] - aim[2])
func _width() -> float: return 2 * _range() * tan(_fov() * PI / 360)
func _v() -> PackedFloat64Array: return PackedFloat64Array([-sin(yaw) * SPEED, 0, -cos(yaw) * SPEED])
## A shot chases the target it was fired at, or the crosshair if there was none
func _goal(s: Shot) -> PackedFloat64Array: return s.to.centre if s.to != null else aim
## Seconds until a shot lands
func time(s: Shot) -> float: var a := _goal(s); return hyp(s.p[0] - a[0], s.p[1] - a[1], s.p[2] - a[2]) / maxf(60, hyp(s.v[0], s.v[1], s.v[2]))
static func _falls(o: Object) -> bool: return o.get("falling") == true
static func _cu(x: float) -> float: return x * (0.35 + 0.65 * absf(x))
func update(dt: float, c: Object, things: Array) -> void:
	cool = maxf(0, cool - dt)
	if c.centering: zoom = clampf(zoom + (0.0 if absf(c.throttle - 0.5) < 0.04 else c.throttle - 0.5) * dt * 1.1, 0, 1)
	else: zoom += (clampf(c.throttle, 0, 1) - zoom) * minf(1, dt * 5)
	# Slew: stick deflection moves the crosshair a share of the picture per second, so it feels the same at any zoom
	var dx := aim[0] - p[0]; var dz := aim[2] - p[2]; var l := hyp(dx, dz); l = l if l > 0 else 1.0; var fx := dx / l; var fz := dz / l; var wd := _width(); var k := wd * 0.62 * dt
	if absf(c.roll) + absf(c.pitch) > 0.05: lock = null; still = 0; var cp := _cu(c.pitch); var cr := _cu(c.roll); aim[0] += (cp * fx * 1.4 - cr * fz) * k; aim[2] += (cp * fz * 1.4 + cr * fx) * k; aim[1] = w.ground(aim[0], aim[2])
	elif lock != null and lock.out and not _falls(lock): lock = null; still = -0.5
	elif lock == null:
		still += dt
		if still > 0.2:
			var best := maxf(4, wd * 0.06)
			for t: Object in things:
				if t.out: continue
				var s := _off_axis(t.centre)
				if s < best: best = s; lock = t
	if lock != null:
		var q: PackedFloat64Array = lock.centre; var e := minf(1, dt * 7)
		for i in 3: aim[i] += (q[i] - aim[i]) * e
		if e < 1 and hyp(q[0] - aim[0], q[2] - aim[2]) < 3: aim[0] = q[0]; aim[1] = q[1]; aim[2] = q[2]
	if jolt > 0.02: jolt *= exp(-dt * 4); hit_t += dt; var q := _width() * 0.05 * jolt; aim[0] += sin(hit_t * 61) * q; aim[2] += cos(hit_t * 47) * q; bank += sin(hit_t * 23) * jolt * dt
	aim[0] = clampf(aim[0], -1000, 1000); aim[2] = clampf(aim[2], -1000, 1000)
	var rx := p[0] - aim[0]; var rz := p[2] - aim[2]; var out := clampf((hyp(rx, rz) - R) / 260, -1.2, 1.35); var a := atan2(-rx, -rz) + PI + PI / 2 + out - (yaw + PI); var e := atan2(sin(a), cos(a))
	var b := -float(c.yaw) * 0.95 if absf(c.yaw) > 0.06 else clampf(e * 1.1, -0.72, 0.72); bank += clampf(b - bank, -0.55 * dt, 0.55 * dt); yaw += 9.81 * tan(bank) / SPEED * dt; var u := _v(); p[0] += u[0] * dt; p[2] += u[2] * dt; p[1] += (maxf(w.ground(p[0], p[2]) + 420, w.ground(aim[0], aim[2]) + 520) - p[1]) * minf(1, dt * 0.2)
## How far a point is from the line of sight
func _off_axis(q: PackedFloat64Array) -> float:
	var x := aim[0] - p[0]; var y := aim[1] - p[1]; var z := aim[2] - p[2]; var L := hyp(x, y, z); x /= L; y /= L; z /= L; var a := q[0] - p[0]; var b := q[1] - p[1]; var c := q[2] - p[2]; var t := a * x + b * y + c * z; return hyp(a - x * t, b - y * t, c - z * t)
## Steer a shot at the laser spot for one step
func guide(s: Shot, dt: float) -> void:
	s.t += dt; var to := _goal(s); var d := PackedFloat64Array([to[0] - s.p[0], to[1] - s.p[1], to[2] - s.p[2]]); var L := hyp(d[0], d[1], d[2]); L = L if L > 0 else 1.0
	if s.kind == "agm":
		var sp := hyp(s.v[0], s.v[1], s.v[2])
		if s.t < 0.3: s.v[1] -= 9.8 * dt
		else:
			var n := minf(400, sp + 420 * dt); var turn := minf(1, dt * (2.5 + 6 * Rand.smooth(0.3, 1.2, s.t))); var u := PackedFloat64Array([0, 0, 0])
			for i in 3: u[i] = s.v[i] / sp + (d[i] / L - s.v[i] / sp) * turn
			var U := hyp(u[0], u[1], u[2]); U = U if U > 0 else 1.0
			for i in 3: s.v[i] = u[i] / U * n
	else: s.v[1] -= 9.8 * dt; var h := maxf(0.5, -d[1]); var tg := maxf(0.12, (s.v[1] + sqrt(s.v[1] * s.v[1] + 19.6 * h)) / 9.8); var ax := (d[0] / tg - s.v[0]) * 1.6; var az := (d[2] / tg - s.v[2]) * 1.6; var A := hyp(ax, az); var q := minf(1, 45 / (A if A > 0 else 1.0)); s.v[0] += ax * q * dt; s.v[2] += az * q * dt
	for i in 3: s.p[i] += s.v[i] * dt
	if s.mesh: s.mesh.position = Vector3(s.p[0], s.p[1], s.p[2]); s.mesh.quaternion = Quaternion(Vector3.FORWARD, Vector3(s.v[0], s.v[1], s.v[2]).normalized())
