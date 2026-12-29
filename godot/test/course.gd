extends SceneTree
## Replays the recorded runs round every course: Godot --headless --path godot -s test/course.gd
var bad := 0
var worst := 0.0
func near(a: Variant, b: Variant, what: String) -> void:
	if a is Array or a is PackedFloat64Array:
		if b == null or a.size() != b.size(): bad += 1; print("  ", what, " differs in size"); return
		for i in a.size(): near(a[i], b[i], what)
	elif a is float or a is int:
		var d := absf(float(a) - float(b)) if b != null else 1e9; worst = maxf(worst, d)
		if d > 1e-9: bad += 1; print("  %s: %s, should be %s" % [what, a, b])
	elif a != b: bad += 1; print("  %s: %s, should be %s" % [what, a, b])
func _init() -> void:
	var ground := func(x: float, z: float) -> float: return sin(x * 0.11) * 1.5 + cos(z * 0.07) * 2.0
	var all: Array = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-course.json")); var events := 0
	for m: Dictionary in all:
		var was := bad; var gates := Course.lay_gates(m.course, ground)
		for i in gates.size(): var g := gates[i]; near([g.p, g.f, g.r, g.u, g.w, g.tall], m.gates[i], "gate %d" % i)
		for i in m.medal.size(): near(Course.medal_for(m.par, m.par * [0.9, 1.2, 1.5, 1.7][i]), m.medal[i] if m.medal[i] != null else "", "medal")
		for k: Dictionary in m.runs:
			var run := Course.Run.new(gates, int(m.course.get("laps", 0)), k.best if k.best != null else {}); var ghost := Course.Ghost.new(gates[0].p); var a := PackedFloat64Array(k.start); var ev := []
			for i in k.path.size():
				var p := PackedFloat64Array(k.path[i]); var e := run.step(a, p, 1.0 / 60.0); a = p
				if run.running or e != "": ghost.record(run.t, p, PackedFloat64Array([0, 0, 0, 1]))
				if e != "": ev.append([i, e, run.gate, run.lap, run.t, run.delta, run.target.i if run.target else -1, run.after.i if run.after else -1, run.last.i if run.last else -1])
			events += ev.size(); near(ev, k.ev, "events"); near(run.splits, k.splits, "splits"); near([run.t, run.done], [k.t, k.done], "finish"); near(ghost.buf.size(), Marshalls.base64_to_raw(k.ghost).size(), "ghost length")
			var kept := Marshalls.base64_to_raw(k.ghost); var mine := ghost.buf
			for i in kept.size():
				if i % 10 < 6 and kept[i] != mine[i]: bad += 1; print("  ghost byte ", i); break
			var g2 := Course.Ghost.unpack(k.ghost, gates[0].p)
			for x: Array in k.poses: var q := g2.pose(x[0]) if g2 else []; if x[1] != null or q.size(): near(q, [x[1].p, x[1].q] if x[1] != null else [], "ghost pose")
		print(m.id, ": ", "ok" if bad == was else "%d wrong" % (bad - was))
	print("%s, %d courses, %d gate events, largest difference %s" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, all.size(), events, String.num_scientific(worst)]); quit(1 if bad else 0)
