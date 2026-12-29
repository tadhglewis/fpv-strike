extends SceneTree
## Blows up the same parts of the town as the original and compares what falls, what still stops a drone and who lost a home: Godot --headless --path godot -s test/city.gd
var bad := 0; var n := 0; var log := []
func same(a: Variant, b: Variant, what: String, tol := 1e-4) -> bool:
	n += 1; var ok := typeof(a) == typeof(b) or (a is Array and b is Array) or (typeof(a) in [2, 3] and typeof(b) in [2, 3])
	if ok and a is Array:
		ok = a.size() == b.size()
		for i in a.size():
			if ok and (a[i] is Array or b[i] is Array): ok = same(a[i], b[i], what + "/%d" % i, tol)
			elif ok: ok = a[i] == b[i] if a[i] is String or b[i] is String else absf(a[i] - b[i]) <= tol * maxf(1, absf(b[i]))
	elif ok: ok = absf(a - b) <= tol * maxf(1, absf(b))
	if not ok:
		bad += 1
		if bad < 16: print("%s\n   got  %s\n   want %s" % [what, str(a).left(260), str(b).left(260)])
	return ok
func ev(k: String, parts: Array) -> void:
	var o: Array = [k]
	for p in parts:
		if p is PackedFloat64Array or p is Array: o.append_array(Array(p))
		else: o.append(float(p))
	log.append(o)
func sum(w: BakedMap, p: PackedFloat64Array) -> Array:
	var o := [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
	for b in w.grid.near(p[0], p[2], 40):
		o[0] += 1
		for i in 3: o[1 + i] += b.c[i]; o[4 + i] += b.h[i]
	return o
func _initialize() -> void:
	var g: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-city.json")); var w := BakedMap.new(); w.plain = true; root.add_child(w); w.open("kesten", OS.get_environment("SKY") if OS.get_environment("SKY") else "overcast"); var c: City = w.city; c.falls.budget = -1
	c.throw_piece = func(m: String, p: Variant, v: Variant, s: Variant) -> void: ev(m, [p, v, s])
	c.on_dust = func(p: Variant, k: float) -> void: ev("dust", [p, k])
	c.on_cloud = func(p: Variant, v: Variant, k: float) -> void: ev("cloud", [p, v, k])
	c.on_burn = func(p: Variant, k: float) -> void: ev("burn", [p, k])
	c.on_fall = func(at: Variant, v: float, r: float, _in: Callable, count := true, after := 0.5) -> void: ev("fall", [at, v, r, float(count), after])
	var half: int = g.out.size() / 2; Rand.chance = Rand.Rng.new(99); var worst := 0.0; var blast := 0.0; var homes := func() -> Array: return [float(c.homes.filter(func(s: CityMesh.Shell) -> bool: return s.hit).size()), float(c.homes.filter(func(s: CityMesh.Shell) -> bool: return s.lost).size())]
	same(float(c.homes.size()), g.all, "homes")
	for i in half: same(sum(w, PackedFloat64Array(g.out[i].p)), g.start[i], "start %d" % i)
	for i in g.out.size():
		if i == half:
			var see := func() -> Array: return g.seen.map(func(p: Array) -> Array: return sum(w, PackedFloat64Array(p)))
			var ns := func() -> Array: return g.watched.map(func(id: float) -> Array: return c.shells.filter(func(s: CityMesh.Shell) -> bool: return s.id == int(id))[0].vols.map(func(f: CityMesh.Floors) -> float: return float(f.n)))
			var o := 0
			for ago in [2.0, 8.0, 1e6]:
				c.falls.rewind(ago); same(see.call(), g.back[o], "%s s ago" % ago); same(ns.call(), g.back[o + 1], "%s s ago storeys" % ago)
				for k in 60: c.falls.play(1.0 / 30)
				same(ns.call(), g.back[o + 2], "played on from %s" % ago); c.falls.present(); same(see.call(), g.back[o + 3], "back from %s" % ago); o += 4
			c.reset(); same(homes.call(), g.homes, "homes after reset")
			for k in half: same(sum(w, PackedFloat64Array(g.out[k].p)), g.after[k], "after reset %d" % k)
		var q: Dictionary = g.out[i]; var p := PackedFloat64Array(q.p); log = []; var t := Time.get_ticks_usec(); c.blast(p, q.R); blast = maxf(blast, (Time.get_ticks_usec() - t) / 1000.0); same(sum(w, p), q.first, "blast %d boxes" % i); var m := []
		for k in int(q.wait):
			t = Time.get_ticks_usec(); c.step(1.0 / 60); worst = maxf(worst, (Time.get_ticks_usec() - t) / 1000.0)
			if k % 30 == 29: m.append(float(log.size()))
		same(m, q.n, "blast %d how much happened by when" % i)
		for k in mini(log.size(), q.log.size()):
			if not same(log[k], q.log[k], "blast %d event %d" % [i, k]): break
		same(sum(w, p), q.sum, "blast %d boxes at rest" % i); same(homes.call(), q.homes, "blast %d homes" % i)
		for k in mini(log.size(), q.end.size()):
			if not same(log[log.size() - q.end.size() + k], q.end[k], "blast %d last events %d" % [i, k]): break
		same(g.watched.map(func(id: float) -> float: return c.standing(int(id))), q.stand, "blast %d what stands" % i); same(float(c.busy), q.busy, "blast %d still falling" % i)
	print("worst blast %.1f ms, worst step %.1f ms" % [blast, worst]); print("ALL MATCH, %d questions" % n if bad == 0 else "%d of %d differ" % [bad, n]); quit(bad)
