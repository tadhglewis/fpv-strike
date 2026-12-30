extends SceneTree
## The dropper in assist, flown from the keyboard: let go of a key, and it soon stops and is level again.
##   Godot --headless --path godot -s test/steer.gd

class Keys:
	var roll := 0.0
	var pitch := 0.0
	var yaw := 0.0
	var throttle := 0.5
	var source := "keyboard"


## Holds the keys for a while, then lets go. Gives how long it leans and slides after that, in seconds, and how far it goes, in metres.
func fly(keys: Dictionary, on: Dictionary, hold: float, payload: float) -> Dictionary:
	var d := Drone.new("dropper")
	d.set_payload(payload)
	d.reset([0.0, 300.0, 0.0])
	d.armed = true
	d.mode = "assist"
	var c := Controls.new()
	var o := {"lean": 0.0, "slide": 0.0, "turn": 0.0, "far": 0.0}
	var from := PackedFloat64Array()
	for f in int((3.0 + hold + 6.0) * 60):
		var t := f / 60.0 - 3.0
		for k in ["roll", "pitch", "yaw"]:
			var to: float = keys.get(k, 0.0) if t >= 0 and t < hold else on.get(k, 0.0)
			c._go(k, to, (3.0 if k == "yaw" else 3.5) / 60.0)
		var i := Keys.new()
		i.roll = c.kb.roll
		i.pitch = c.kb.pitch
		i.yaw = c.kb.yaw
		Flight.heavy(d, i)
		d.rc_roll = i.roll
		d.rc_pitch = i.pitch
		d.rc_yaw = i.yaw
		d.rc_throttle = i.throttle
		for s in 17 if f % 3 else 16:
			d.step()
		if t < hold:
			continue
		if from.is_empty():
			from = d.p.duplicate()
		var m := d.matrix()
		if absf(rad_to_deg(asin(m[3]))) > (5.0 if on.is_empty() else 10.0):
			o.lean = t - hold
		if Vector2(d.v[0], d.v[2]).length() > 1.0:
			o.slide = t - hold
		if absf(rad_to_deg(d.w[1])) > 6.0:
			o.turn = t - hold
		o.far = maxf(o.far, Vector2(d.p[0] - from[0], d.p[2] - from[2]).length())
	c.free()
	return o


func _init() -> void:
	var bad := 0
	for payload: float in [1.0, 0.0]:
		for side: float in [1.0, -1.0]:
			for a: Array in [[0.3, 1.3, 3.0], [1.0, 1.8, 6.0], [2.5, 2.6, 15.0]]: # seconds held, seconds until level, metres
				var o := fly({"roll": side}, {}, a[0], payload)
				var ok: bool = o.lean < a[1] and o.slide < a[1] and o.far < a[2]
				bad += int(not ok)
				print("%s arrow for %.1f s, bombs %d: level after %.2f s, stopped after %.2f s and %.1f m  %s" % ["right" if side > 0 else "left", a[0], payload * 6, o.lean, o.slide, o.far, "ok" if ok else "WRONG"])
		for on: Dictionary in [{}, {"pitch": 1.0}]:
			for hold: float in [0.4, 1.5, 6.0]:
				var o := fly({"yaw": 0.55}.merged(on), on, hold, payload)
				var ok: bool = o.turn < 1.1 and o.lean < 1.1
				bad += int(not ok)
				print("turn for %.1f s %s, bombs %d: stops turning after %.2f s, level after %.2f s  %s" % [hold, "flying on" if on else "hovering", payload * 6, o.turn, o.lean, "ok" if ok else "WRONG"])
	print("ALL MATCH" if bad == 0 else "%d FAILED" % bad)
	quit(1 if bad else 0)
