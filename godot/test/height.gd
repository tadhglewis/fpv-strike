extends SceneTree
## Assist keeps the height with the throttle in the middle, and climbs with it full, however hard the war's drones lean.
##   Godot --headless --path godot -s test/height.gd

class Keys:
	var roll := 0.0
	var pitch := 0.0
	var yaw := 0.0
	var throttle := 0.5
	var source := "keyboard"


## Flies ahead for 20 seconds. Gives the most height lost and gained, the slowest climb after 8 seconds, how much the lean nods at the end, and the speed.
func fly(type: String, load: float, battery: float, throttle: float, windy: bool, hurt: bool) -> Dictionary:
	var e := SimEnv.new()
	if windy:
		e.wind.assign([4.0, 0.0, 2.0])
		e.gust = 1.0
	var d := Drone.new(type, Airframes.default_tune(), e)
	d.set_payload(load)
	d.reset([0.0, 300.0, 0.0])
	d.armed = true
	d.mode = "assist"
	d.soc = battery
	if hurt:
		d.eff[0] = 0.86
	var c := Controls.new()
	var h := Height.new()
	var o := {"lost": 0.0, "won": 0.0, "climb": INF, "nod": 0.0, "speed": 0.0}
	var from := 0.0
	var second := 0.0
	var lo := INF
	var hi := 0.0
	for f in 23 * 60:
		var t := f / 60.0 - 3.0
		c._go("pitch", 1.0 if t >= 0 else 0.0, 3.5 / 60.0)
		c._go("throttle", throttle if t >= 0 else 0.5, 3.0 / 60.0)
		var i := Keys.new()
		i.pitch = c.kb.pitch
		i.throttle = c.kb.throttle
		if type == "dropper":
			Flight.heavy(d, i, 1 / 60.0)
		h.hold(d, i, 1 / 60.0)
		d.rc_roll = i.roll
		d.rc_pitch = i.pitch
		d.rc_throttle = i.throttle
		for s in 17 if f % 3 else 16:
			d.step()
		if t < 0:
			from = d.p[1]
			second = from
			continue
		o.lost = maxf(o.lost, from - d.p[1])
		o.won = maxf(o.won, d.p[1] - from)
		if f % 60 == 0:
			if t > 8:
				o.climb = minf(o.climb, d.p[1] - second)
			second = d.p[1]
		if t > 14:
			lo = minf(lo, h.lean)
			hi = maxf(hi, h.lean)
	o.nod = (hi - lo) * 55.0
	o.speed = Vector2(d.v[0], d.v[2]).length() * 3.6
	c.free()
	return o


func _init() -> void:
	var bad := 0
	for type: String in ["strike", "dropper"]:
		for load: float in [1.0, 0.0]:
			for how: Array in [[1.0, false, false], [0.5, false, false], [0.2, false, false], [0.8, true, false], [0.8, false, true]]: # battery, wind, a chipped propeller
				var keep := fly(type, load, how[0], 0.5, how[1], how[2])
				var full := fly(type, load, how[0], 1.0, how[1], how[2])
				var ok: bool = keep.lost < 1.5 and keep.won < 1.5 and full.climb > 2.0 and full.nod < (8.0 if how[1] else 3.0) # gusts are worth some
				bad += int(not ok)
				print("%s %s, battery %d%%%s%s: throttle in the middle loses %.1f m, gains %.1f m, %.0f km/h; full throttle climbs %.1f m/s or more, %.0f km/h, nods %.1f deg  %s" % [type, "loaded" if load else "empty", how[0] * 100, ", windy" if how[1] else "", ", chipped" if how[2] else "", keep.lost, keep.won, keep.speed, full.climb, full.speed, full.nod, "ok" if ok else "WRONG"])
	print("ALL MATCH" if bad == 0 else "%d FAILED" % bad)
	quit(1 if bad else 0)
