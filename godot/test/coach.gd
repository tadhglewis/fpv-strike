extends SceneTree
## Replays the recorded lessons and tricks: Godot --headless --path godot -s test/coach.gd
func _init() -> void:
	Coach.lines = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")).lines
	var all: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-coach.json")); var bad := 0; var n := 0; var spoken := 0
	var ground := func(x: float, z: float) -> float: return sin(x * 0.11) * 1.5 + cos(z * 0.07) * 2.0
	for l: Dictionary in all.lessons:
		var c := Coach.new(); var m := {"t": 0.0, "n": 0}; var gates: Array[Course.Gate] = []; var e := Coach.Eye.new(); var here := 0
		if l.course != null: gates = Course.lay_gates(l.course, ground)
		for i in l.steps.size():
			var s: Array = l.steps[i]
			if s[0] is Dictionary:
				var q: Dictionary = s[0]; e = Coach.Eye.new(); e.p = PackedFloat64Array(q.p); e.v = PackedFloat64Array(q.v); e.agl = q.agl; e.up = q.up; e.nose = PackedFloat64Array(q.nose); e.mode = q.mode; e.armed = q.armed; e.grounded = q.grounded; e.input = l.input; e.home = PackedFloat64Array(l.home); e.ground = ground; e.tricks = q.tricks.map(func(k: String) -> Dictionary: return {"kind": k}); e.run = null
				if q.run != null: var g := int(q.run.gate); e.run = {"gate": g, "of": int(q.run.of), "missed": q.run.missed, "back": q.run.back, "since": q.run.since, "done": g >= gates.size(), "target": gates[g] if g < gates.size() else null}
			var a := Coach.skill(e, l.q, m, 1.0 / 30.0); var t := c.praise(a.say, l.input) if s[4] else c.step(a.say, a.now, l.input, 1.0 / 30.0); n += 1
			if t != "": spoken += 1
			if absf(a.done - s[1]) > 1e-9 or a.say != s[2] or a.now != bool(s[3]) or t != s[5] or c.line != s[6]:
				bad += 1; here += 1
				if here < 3: print("  %s step %d: %s %s, should be %s" % [l.id, i, a, [t, c.line], s.slice(1)])
	print("%d moments of teaching, %d lines spoken, %d wrong" % [n, spoken, bad]); var tricks := 0
	for f: Dictionary in all.flights:
		var st := Freestyle.Style.new(); st.best = int(f.best); var banks := []; st.on_bank = func(k: int) -> void: banks.append(k)
		var wrong := 0
		for i in f.rows.size():
			var w: Variant = f.rows[i]
			if w is String:
				if w == "crash": st.crash()
				else: st.add(Freestyle.trick("East barn", "gap East barn", 500))
				continue
			var s := Freestyle.Sample.new(); s.p = PackedFloat64Array(w[0]); s.v = PackedFloat64Array(w[1]); s.R = PackedFloat64Array(w[2]); s.w = PackedFloat64Array(w[3]); s.agl = w[4]; s.near = w[5]; s.what = w[6]; s.touch = bool(w[7]); st.step(s, 1.0 / 60.0); n += 1
			var got := [st.total, st.points, st.mult, floorf(st.hold * 1e4 + 0.5) / 1e4, st.chain.size(), st.last.get("name", ""), st.lost.get("pts", 0), st.best]
			for k in got.size():
				if (got[k] != w[8 + k] if got[k] is String else absf(float(got[k]) - w[8 + k]) > 1.1e-4): wrong += 1; if wrong < 4: print("  flight step %d: %s, should be %s" % [i, got, w.slice(8)]); break
		if banks != f.banks.map(func(v: float) -> int: return int(v)): wrong += 1; print("  banked ", banks, " should be ", f.banks)
		bad += wrong; tricks += banks.size()
	print("%s, %d moments, %d combos banked" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, n, tricks]); quit(1 if bad else 0)
