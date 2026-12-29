class_name LookAround
## A camera that flies where you point it, through anything but the ground.
const EDGE := 1224.0
var p: Vector3
var v := Vector3.ZERO
var yaw: float
var pitch := -0.06
var turning := 0.0
var t := 0.0
var ground: Callable
func _init(from: Array, g: Callable) -> void: ground = g; p = Vector3(from[0], g.call(from[0], from[2]) + from[1], from[2]); yaw = -from[3] * PI / 180
static func soft(x: float, d := 0.07) -> float: return 0.0 if absf(x) < d else (x - signf(x) * d) / (1 - d)
## Same sticks as a drone: throttle climbs, yaw turns, pitch and roll slide. It stops when you let go.
func step(dt: float, c: Controls, fast: bool) -> void:
	t += dt; var top := 60.0 if fast else 14.0; var s := sin(yaw); var q := cos(yaw); var f := soft(c.pitch) * top; var r := soft(c.roll) * top
	v += (Vector3(-s * f + q * r, soft((c.throttle - 0.5) * 2, 0.12) * top * 0.6, -q * f - s * r) - v) * (1 - exp(-dt * 5)); p += v * dt
	turning += (soft(c.yaw) * 2.6 - turning) * (1 - exp(-dt * 9)); yaw -= turning * dt; p.x = clampf(p.x, -EDGE, EDGE); p.z = clampf(p.z, -EDGE, EDGE); var g: float = ground.call(p.x, p.z); p.y = clampf(p.y, g + 0.4, g + 600)
func drag(x: float, y: float) -> void: yaw += x * 0.0032; pitch = clampf(pitch + y * 0.0032, -1.5, 1.2)
