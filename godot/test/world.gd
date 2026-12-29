extends SceneTree
## Asks the exported maps the same questions as the original: Godot --headless --path godot -s test/world.gd
func _initialize() -> void:
	var bad := 0; var n := 0
	for m in JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-world.json")):
		var w := BakedMap.new(); root.add_child(w); w.open(m.id, "day")
		for q in m.out:
			var a := PackedFloat64Array(q[0]); var b := PackedFloat64Array(q[1]); var f: Variant = w.grid.first(a, b); var nn := w.normal(a[0], a[2], 0.7); n += 1
			var got := [float(w.clear(a, b)), float(w.grid.blocked(a, b)), float(w.sees(a, b)), -1.0 if f == null else f.t]; var ok := absf(nn[0] - q[2][0]) + absf(nn[1] - q[2][1]) + absf(nn[2] - q[2][2]) < 1e-6
			for i in 4: ok = ok and absf(got[i] - q[3 + i]) < 1e-6
			if not ok: bad += 1; if bad < 6: print(m.id, " ", q, " got ", got, nn)
		w.queue_free()
	print("ALL MATCH, %d questions" % n if bad == 0 else "%d of %d differ" % [bad, n]); quit(bad)
