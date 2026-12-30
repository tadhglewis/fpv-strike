class_name Quiet
extends RefCounted
## Stands in for sound and effects where nobody listens or looks: every call either of them knows is answered with nothing.
var shake := 0.0
var wind := [0.0, 0.0, 0.0]
var burning := []
var dusty := 0.0
var jam := 0.0
# ---- sound
func start(..._a: Array) -> void: pass
func set_volume(..._a: Array) -> void: pass
func set_voice(..._a: Array) -> void: pass
func scene(..._a: Array) -> void: pass
func listen(..._a: Array) -> void: pass
func hear(..._a: Array) -> void: pass
func collapse(..._a: Array) -> void: pass
func explosion(..._a: Array) -> void: pass
func gunfire(..._a: Array) -> void: pass
func near_miss(..._a: Array) -> void: pass
func impact(..._a: Array) -> void: pass
func flak_burst(..._a: Array) -> void: pass
func crash(..._a: Array) -> void: pass
func whoosh(..._a: Array) -> void: pass
func engine(..._a: Array) -> void: pass
func engine_off(..._a: Array) -> void: pass
func flyer(..._a: Array) -> void: pass
func fires(..._a: Array) -> void: pass
func rotor(..._a: Array) -> void: pass
func beep(..._a: Array) -> void: pass
func warn(..._a: Array) -> void: pass
func gate(..._a: Array) -> void: pass
func lap(..._a: Array) -> void: pass
func finish(..._a: Array) -> void: pass
func missed(..._a: Array) -> void: pass
func radio(..._a: Array) -> void: pass
func hellfire(..._a: Array) -> void: pass
func click(..._a: Array) -> void: pass
func voice(..._a: Array) -> float: return 0.0
func stop_voice(..._a: Array) -> void: pass
# ---- effects
func add(..._a: Array) -> void: pass
func explode(..._a: Array) -> void: pass
func burst(..._a: Array) -> void: pass
func dust(..._a: Array) -> void: pass
func mud(..._a: Array) -> void: pass
func rubble(..._a: Array) -> void: pass
func cloud(..._a: Array) -> void: pass
func trail(..._a: Array) -> void: pass
func spark(..._a: Array) -> void: pass
func tracer(..._a: Array) -> void: pass
func flash(..._a: Array) -> void: pass
func kick(..._a: Array) -> void: pass
func gun(..._a: Array) -> void: pass
func backblast(..._a: Array) -> void: pass
func puff(..._a: Array) -> void: pass
func douse(..._a: Array) -> void: pass
func burn(..._a: Array) -> Dictionary: return {}
func blaze(..._a: Array) -> void: pass
func swap(..._a: Array) -> Dictionary: return {}
func clear(..._a: Array) -> void: pass
# ---- both
func update(..._a: Array) -> void: pass
