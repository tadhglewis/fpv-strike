class_name Warthog
## A heavy attack aircraft flown by hand. It leans into its turns, the nose follows the stick late and the flight path follows the nose later still, so a pass has to be lined up from far out.
## The gun is fixed in the nose: whoever flies it aims the whole aircraft. The rules of what a round does are in battle.gd.
const LOAD := 1150 # rounds in the drum
const EACH := 5 # rounds that every shell in the air stands for: the real gun fires too fast to follow each one
const RATE := 14.0 # shells a second
const MUZZLE := 620.0 # metres a second, on top of its own speed
const SPREAD := 0.0045
const LEAN := 1.15 # steepest bank, in radians
const ROLL := 1.2 # radians a second, about a tenth of what a strike drone does
const PULL := 0.42 # the same for raising the nose
const IDLE := 50.0 # level speed with the throttle shut, and what full throttle adds
const POWER := 32.0
const EDGE := 1000.0 # beyond this it turns back by itself
const GUN := Vector3(0, -0.3, -9.0) # end of the barrels, nose along -z
class Shell:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var t := 0.0; var mesh: Node3D; var heavy := false
var w: BakedMap
var p: PackedFloat64Array
var v := PackedFloat64Array([0, 0, 0])
var yaw := 0.0
var pitch := 0.0
var bank := 0.0 # positive to the left
var speed := 66.0
var throttle := 0.5
var roll_rate := 0.0
var pull := 0.0
var path := Vector3.FORWARD # where it is really going
var hull := 1.0
var trigger := false
var spin := 0.0 # of the barrels: it fires once they are up to speed
var firing: bool: get = _firing
var wait := 0.0
var rounds := float(LOAD)
var rested := 0.0 # seconds since the last round
var dry := 0.0
var fired := 0
var tally := 0 # what had been hit when this pass began
var shells: Array[Shell] = []
var away := false # past the edge, and on its way back
var last: Variant = null # where the last round burst
func _init(map: BakedMap, at: PackedFloat64Array, to: PackedFloat64Array) -> void:
	w = map; p = at.duplicate(); yaw = atan2(at[0] - to[0], at[2] - to[2]); var y := 0.0
	for i in 9: y = maxf(y, w.ground(lerpf(at[0], to[0], i / 8.0), lerpf(at[2], to[2], i / 8.0)))
	p[1] = y + 170; path = nose(); _go()
func _firing() -> bool: return trigger and spin > 0.9 and rounds > 0
func turned() -> Quaternion: return Quaternion.from_euler(Vector3(pitch, yaw, bank))
func nose() -> Vector3: return Vector3(-sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch))
func height() -> float: return p[1] - w.ground(p[0], p[2])
func _go() -> void: v[0] = path.x * speed; v[1] = path.y * speed; v[2] = path.z * speed
## c: the sticks. Forward lowers the nose, as on the drones.
func update(dt: float, c: Object) -> void:
	throttle += (clampf(c.throttle, 0, 1) - throttle) * minf(1, dt * 1.2); var want := -clampf(c.roll, -1, 1) * LEAN; var stick := -clampf(c.pitch, -1, 1) * (0.4 + 0.6 * minf(1, absf(c.pitch))); var low := height(); away = false
	if maxf(absf(p[0]), absf(p[2])) > EDGE:
		var home := wrapf(atan2(p[0], p[2]) - yaw, -PI, PI)
		if absf(home) > 0.6:
			away = true; want = clampf(home * 1.5, -LEAN, LEAN)
			if low < 160: stick = 0.6
	roll_rate += (clampf((want - bank) * 2.0, -ROLL, ROLL) - roll_rate) * minf(1, dt * 4); bank += roll_rate * dt
	var grip := clampf((speed - 34) / 26, 0.25, 1.0); pull += (stick * PULL * (1.0 if stick > 0 else 0.75) * grip - pull) * minf(1, dt * 2.6)
	pitch += pull * cos(bank) * dt; yaw += (9.81 * tan(bank) / speed * grip + pull * sin(bank) / maxf(0.4, cos(pitch)) - clampf(c.yaw, -1, 1) * 0.12) * dt
	if speed < 44: pitch -= (44 - speed) * 0.02 * dt # too slow to hold the nose up
	if pitch > 0 and (low > 600 or absf(c.pitch) < 0.05): pitch -= pitch * minf(1, dt * (1.5 if low > 600 else 0.5)) # let go in a climb and it levels off, but it holds a dive
	pitch = clampf(pitch, -1.05, 0.8); yaw = wrapf(yaw, -PI, PI)
	speed += ((IDLE + POWER * throttle - speed) * 0.12 - 5.4 * sin(pitch) - 4.0 * absf(pull) / PULL * absf(sin(bank)) - (1.2 if firing else 0.0)) * dt; speed = clampf(speed, 36, 112)
	path = path.lerp(nose(), minf(1, dt * 3)).normalized(); _go()
	for i in 3: p[i] += v[i] * dt
	spin = move_toward(spin, 1.0 if trigger and rounds > 0 else 0.0, dt * (6.0 if trigger else 1.5)); wait = maxf(0, wait - dt); rested = 0.0 if firing else rested + dt
func muzzle() -> PackedFloat64Array: var q := turned() * GUN; return PackedFloat64Array([p[0] + q.x, p[1] + q.y, p[2] + q.z])
## One more shell out of the barrels. a and b: chance, -1 to 1, of how far it strays
func shoot(a: float, b: float) -> Shell:
	var s := Shell.new(); var d := turned() * Vector3(a * SPREAD, b * SPREAD, -1).normalized(); s.p = muzzle(); s.v = PackedFloat64Array([v[0] + d.x * MUZZLE, v[1] + d.y * MUZZLE, v[2] + d.z * MUZZLE]); wait += 1 / RATE; rounds = maxf(0, rounds - EACH); fired += 1; s.heavy = fired % 3 == 0; shells.append(s); return s
static func step(q: PackedFloat64Array, u: PackedFloat64Array, dt: float) -> void:
	u[1] -= 9.807 * dt
	for i in 3: q[i] += u[i] * dt
## Where a round fired now would meet the ground, or a point far ahead if it would not
func predict() -> PackedFloat64Array:
	var q := muzzle(); var d := nose(); var u := PackedFloat64Array([v[0] + d.x * MUZZLE, v[1] + d.y * MUZZLE, v[2] + d.z * MUZZLE])
	for i in 60:
		step(q, u, 0.03)
		if q[1] < w.ground(q[0], q[2]): step(q, u, -0.015); break
	return q
## Seconds until it flies into the ground if nothing changes, or -1 if that is a long way off
func sinking() -> float:
	for i in range(1, 9):
		var t := i * 0.45
		if p[1] + v[1] * t < w.ground(p[0] + v[0] * t, p[2] + v[2] * t) + 4: return t
	return -1.0
