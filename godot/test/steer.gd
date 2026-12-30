extends SceneTree
## The dropper in assist, flown from the keyboard: let go of any keys held together, and it leans back to stop, as a real one has to, is level when it stands still, and keeps its height.
##   Godot --headless --path godot -s test/steer.gd

class Keys:
	var roll := 0.0
	var pitch := 0.0
	var yaw := 0.0
	var throttle := 0.5
	var source := "keyboard"


## Holds the keys for a while, then lets go of all but `on`. Gives how long it leans, turns and slides after that, in seconds, how far it goes and the most height it loses, in metres.
func fly(keys: Dictionary, on: Dictionary, hold: float, payload: float, wind := false) -> Dictionary:
	var e := SimEnv.new()
	if wind:
		e.wind.assign([4.0, 0.0, 2.0])
		e.gust = 1.0
	var d := Drone.new("dropper", Airframes.default_tune(), e)
	d.set_payload(payload)
	d.reset([0.0, 300.0, 0.0])
	d.armed = true
	d.mode = "assist"
	var c := Controls.new()
	var h := Height.new()
	var o := {"lean": 0.0, "slide": 0.0, "turn": 0.0, "far": 0.0, "sank": 0.0, "speed": 0.0}
	var from := PackedFloat64Array()
	for f in int((1.5 + hold + 8.0) * 60):
		var t := f / 60.0 - 1.5
		for k in ["roll", "pitch", "yaw"]:
			var to: float = keys.get(k, 0.0) if t >= 0 and t < hold else on.get(k, 0.0)
			c._go(k, to * (0.55 if k == "yaw" else 1.0), (3.0 if k == "yaw" else 3.5) / 60.0)
		var i := Keys.new()
		i.roll = c.kb.roll
		i.pitch = c.kb.pitch
		i.yaw = c.kb.yaw
		Flight.heavy(d, i)
		h.hold(d, i, 1 / 60.0)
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
			o.speed = Vector2(d.v[0], d.v[2]).length()
		var m := d.matrix()
		# still held forward, only the sideways lean counts
		var lean := rad_to_deg(asin(absf(m[3])) if on.has("pitch") else acos(minf(1.0, m[4])))
		if lean > (9.0 if wind else 6.0):
			o.lean = t - hold
		if Vector2(d.v[0], d.v[2]).length() > 1.0:
			o.slide = t - hold
		if absf(rad_to_deg(d.w[1])) > 6.0:
			o.turn = t - hold
		o.sank = maxf(o.sank, from[1] - d.p[1])
		o.far = maxf(o.far, Vector2(d.p[0] - from[0], d.p[2] - from[2]).length())
	c.free()
	return o


func _init() -> void:
	var bad := 0
	var n := 0
	for how: Array in [[1.0, false], [0.0, false], [1.0, true]]: # bombs, wind
		for hold: float in [0.3, 1.0, 4.0]:
			var worst := {"lean": 0.0, "slide": 0.0, "turn": 0.0, "far": 0.0, "sank": 0.0}
			for roll in [-1.0, 0.0, 1.0]:
				for pitch in [-1.0, 0.0, 1.0]:
					for yaw in [0.0, 1.0]: # the other way round is the same in a mirror
						var keys := {"roll": roll, "pitch": pitch, "yaw": yaw}
						var all := [fly(keys, {}, hold, how[0], how[1])]
						if pitch > 0 and (roll or yaw):
							all.append(fly(keys, {"pitch": 1.0}, hold, how[0], how[1]))
						for k in all.size():
							var o: Dictionary = all[k]
							n += 1
							var wrong: bool = o.turn > 1.1 or o.sank > 2.0
							if k: # flying on: only what is left of the slide sideways
								wrong = wrong or o.lean > (4.5 if how[1] else 3.5)
							else: # level when it stands still, or as soon as it can tip back. A short press is over soon
								wrong = wrong or o.slide > (6.5 if how[1] else 5.0) or o.far > (95.0 if how[1] else 70.0) or o.lean > maxf(o.slide + 0.5, 1.2) or (o.speed < 5.0 and o.lean > 2.2)
							if wrong:
								bad += 1
								print("WRONG: %s held for %.1f s%s, bombs and wind %s: %s" % [keys, hold, ", flying on" if k else "", how, o])
							for w in worst:
								if k == 0 or w in ["turn", "sank"]:
									worst[w] = maxf(worst[w], o[w])
			print("held for %.1f s, bombs %d%s: at worst level after %.2f s, stops turning after %.2f s, stands still after %.2f s and %.0f m, sinks %.1f m" % [hold, how[0] * 6, ", windy" if how[1] else "", worst.lean, worst.turn, worst.slide, worst.far, worst.sank])
	print("%d flights: %s" % [n, "ALL MATCH" if bad == 0 else "%d FAILED" % bad])
	quit(1 if bad else 0)
