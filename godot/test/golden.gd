extends SceneTree
## Replays flights recorded from the original physics and compares every checkpoint:
##   Godot --headless --path godot -s test/golden.gd


class Yard extends SimEnv:
	var hills := false
	var wall := false
	func ground(x: float, z: float) -> float:
		return sin(x * 0.11) * 1.5 + cos(z * 0.07) * 2.0 if hills else 0.0
	func collide(_x: float, y: float, z: float, r: float) -> SimEnv.Contact:
		if not wall:
			return null
		var d := z + 30.0
		if y < 12.0 and absf(d) < r + 0.5:
			return SimEnv.Contact.new(0.0, 0.0, -1.0 if d < 0.0 else 1.0, r + 0.5 - absf(d), "wall")
		return null


func _init() -> void:
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden.json"))
	var bad := 0
	var r := Rand.Rng.new(77)
	for x: float in data.noise.rng:
		bad += int(absf(r.next() - x) > 1e-12)
	for h: Array in data.noise.hash:
		bad += int(absf(Rand.hash2(h[0], h[1], int(h[2])) - h[3]) > 1e-12)
	for h: Array in data.noise.fbm:
		bad += int(absf(Rand.fbm(h[0], h[1], 3, int(h[2])) - h[3]) > 1e-12)
	print("noise: ", "ok" if bad == 0 else "%d wrong" % bad)
	for run: Dictionary in data.runs:
		var e := Yard.new()
		e.hills = run.hills
		e.wall = run.wall
		e.wind.assign(run.wind)
		e.gust = run.gust
		var d := Drone.new(run.type, run.tune, e)
		d.set_payload(run.payload)
		d.reset(run.start, run.heading)
		d.mode = run.mode
		d.armed = true
		for i in run.eff.size():
			d.eff[i] = run.eff[i]
		var s := 0
		var worst := 0.0
		var at := ""
		var t0 := Time.get_ticks_usec()
		for i in int(run.seconds * 1000):
			while s < run.sticks.size() and i >= roundi(run.sticks[s][0] * 1000.0):
				var k: Array = run.sticks[s]
				d.rc_roll = k[1]
				d.rc_pitch = k[2]
				d.rc_yaw = k[3]
				d.rc_throttle = k[4]
				s += 1
			if i == int(run.disarmAt * 1000):
				d.armed = false
			d.step()
			if i % 100 == 99:
				var got: Array = Array(d.p) + Array(d.v) + Array(d.q) + Array(d.w) + Array(d.om) + Array(d.eff)
				got += [d.vbat, d.soc, d.current, d.vrs, float(d.crashed), float(d.armed), float(d.on_ground), float(d.impact.get("speed", 0.0))]
				var want: Array = run.want[i / 100]
				if got.size() != want.size():
					worst = INF
					break
				for j in got.size():
					var diff := absf(got[j] - want[j]) / maxf(1.0, absf(want[j]))
					if diff > worst or is_nan(diff):
						worst = INF if is_nan(diff) else diff
						at = "value %d at %.1f s" % [j, (i + 1) / 1000.0]
		var us: float = float(Time.get_ticks_usec() - t0) / (run.seconds * 1000.0)
		var ok := worst < 1e-6
		bad += int(not ok)
		print("%-24s %s  largest difference %s %s  (%.0f us a step)" % [run.name, "ok   " if ok else "WRONG", String.num_scientific(worst), at, us])
	print("ALL MATCH" if bad == 0 else "%d FAILED" % bad)
	quit(1 if bad else 0)
