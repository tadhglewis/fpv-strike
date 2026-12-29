extends SceneTree
## Which functions a flight spends its time in: Godot -d --headless --path godot -s test/costs.gd -- homes [seconds] (add OFF for the plain time a step)
class Sticks:
	var roll := 0.0; var pitch := 0.2; var yaw := 0.0; var throttle := 0.55; var centering := true; var source := "keyboard"; var events: Array = []
func _initialize() -> void:
	var a := OS.get_cmdline_user_args(); var m := {}
	for x in Director.book.missions:
		if x.id == a[0]: m = x.duplicate(true)
	var w := BakedMap.new(); w.plain = true; root.add_child(w); w.open(m.map, m.get("sky", "day")); Rand.chance = Rand.Rng.new(99); var quiet := Quiet.new(); var g := Battle.new(w, quiet, quiet, m, Airframes.default_tune()); var c := Sticks.new(); var laps := {}; var last := [0]
	g.launch("strike"); g.try_arm(c); g.drone.armed = true; g.drone.p[1] += 25.0; g.drone.on_ground = false
	for i in 60: g.update(1.0 / 60, c, Vector3(0, 1e5, 0))
	w.on_lap = func(n: String) -> void: var t := Time.get_ticks_usec(); laps[n] = laps.get(n, 0) + t - last[0]; last[0] = t
	if not OS.has_environment("OFF"): EngineDebugger.profiler_enable("scripts", true, [60])
	var n := int(a[1] if a.size() > 1 else "10") * 60; var t0 := Time.get_ticks_usec(); var fly := 0
	for i in n: c.roll = sin(i * 0.02) * 0.2; last[0] = Time.get_ticks_usec(); g.update(1.0 / 60, c, Vector3(0, 1e5, 0)); fly += int(g.phase == "fly"); g.drone.soc = 1.0; if g.drone.p[1] - w.ground(g.drone.p[0], g.drone.p[2]) < 15: g.drone.p[1] += 20
	var all := (Time.get_ticks_usec() - t0) / 1000.0 / n
	if not OS.has_environment("OFF"): EngineDebugger.profiler_enable("scripts", false)
	print("COSTS %.3f ms a step, flying %d of %d" % [all, fly, n]); for k in laps: print("COSTS   ", k, " ", snappedf(laps[k] / 1000.0 / n, 0.001))
	quit()
