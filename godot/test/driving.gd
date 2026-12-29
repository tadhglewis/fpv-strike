extends SceneTree
## Replays every recorded drive: Godot --headless --path godot -s test/driving.gd [-- words in the names of the cases to run, or 1/4 for the first quarter]
const D = preload("res://war/driving.gd")
## Flat ground, all one kind, with nothing on it but the posts given
class Plain extends RefCounted:
	var splat := PackedByteArray(); var aux_px := PackedByteArray(); var grid := Colliders.new(); var trees := PackedFloat64Array(); var cells := {}
	func _init(mud: float, paved: float, posts: Array) -> void:
		var a := PackedInt32Array(); a.resize(2048 * 2048); a.fill(int(mud * 255) << 8); splat = a.to_byte_array(); a.fill(int(paved * 255) << 24); aux_px = a.to_byte_array()
		for p: Array in posts:
			var k := floori(p[0] / 16) * 4096 + floori(p[1] / 16)
			if not cells.has(k): cells[k] = PackedInt32Array()
			cells[k].append(trees.size() / 8); trees.append_array(PackedFloat64Array([p[0], 0, p[1], p[2], 0, 0, 5, 2]))
	func ground(_x: float, _z: float) -> float: return 0.0
	func around(x: float, z: float, r: float) -> PackedInt32Array:
		var out := PackedInt32Array()
		for a in range(floori((x - r) / 16), floori((x + r) / 16) + 1):
			for b in range(floori((z - r) / 16), floori((z + r) / 16) + 1): out.append_array(cells.get(a * 4096 + b, PackedInt32Array()))
		return out
class Man:
	var pos: PackedFloat64Array; var alive := true; var ours := false; var ride: Variant = null
var bad := 0; var worst := 0.0; var checks := 0; var low: BakedMap; var worst_at := ""; var spent := 0; var frames := 0; var slowest := 0
func near(a: float, b: float, what: String, tol := 1e-6) -> bool:
	var d := absf(a - b); checks += 1
	if d > worst: worst = d; worst_at = what
	if d <= tol: return true
	bad += 1
	if bad < 40: print("  %s: %.9f, should be %.9f" % [what, a, b])
	return false
func lay(s: D.Streets, land: D.Land, way: Dictionary, shape: String) -> D.DrivePath:
	if way.has("road"): return s.gate(D.DrivePath.road(low.roads[way.road[0]].pts, way.road[1], way.road[2]))
	if way.has("pts"): return D.DrivePath.new(way.pts, int(way.get("round", 0)))
	if way.has("street"): return s.way(way.street[0], way.street[1])
	var pts := [way.cross[0]]
	for i in range(1, way.cross.size()): pts.append_array(D.cross_country(land, way.cross[i - 1], way.cross[i], D.SHAPES[shape]).slice(1))
	return D.DrivePath.new(pts, 6)
func play(c: Dictionary, towns: Dictionary) -> void:
	var land: D.Land
	if c.ground == "lowlands": land = D.Land.new(low)
	else: land = D.Land.new(Plain.new(c.get("mud", 0.0), c.get("paved", 1.0), towns.posts if c.ground == "town" else c.get("posts", [])))
	var S: D.Streets = towns.town if c.ground == "town" else towns.lowlands; var cars: Array[D.Driver] = []; var bodies := []; var acts: Array = c.get("acts", []); var gone := {}; var coast := {}
	for k: Dictionary in c.cars:
		var path := lay(S, land, k.way, k.shape); var p := path.at(0, 0, D.Spot.new()); var d := D.Driver.new(p.x, p.z, p.yaw, D.SHAPES[k.shape], land, path, Rand.Rng.new(int(k.seed)), k.get("friend", false), k.get("known", false)); d.cruise = k.speed; cars.append(d); bodies.append(d)
		if k.get("smart", false): var end := path.at(path.len, 0, D.Spot.new()); d.reroute = func() -> D.DrivePath: return S.way([d.x, d.z], [end.x, end.z], d.yaw, land.shut.filter(func(s: Dictionary) -> bool: return land.now - s.t < 240))
	for w: Dictionary in c.get("wrecks", []): bodies.append(D.Body.parked(w.x, w.z, w.yaw, D.Shape.new({"hl": w.hl, "hw": w.hw})))
	for m: Array in c.get("men", []): var x := Man.new(); x.pos = PackedFloat64Array([m[0], 0, m[1]]); land.men.append(x)
	var t := 0.0; var next := 0.0; var row := 0; var dt := 1.0 / roundf(1.0 / float(c.dt)); var ok := true; var t0 := Time.get_ticks_usec(); var most := 0; var n := 0
	while t < c.secs:
		land.now = t
		while acts.size() and acts[0].t <= t:
			var a: Dictionary = acts.pop_front(); var i := int(a.i); var d := cars[i]
			match a.do:
				"alarm": d.alarm(a.at, a.how)
				"go": d.go(lay(S, land, a.way, c.cars[i].shape))
				"halt": d.halt(a.yaw if a.yaw != null else NAN, bodies)
				"linger": d.linger(a.s, a.get("back", false), bodies)
				"bog": d.bog(a.get("back", false))
				"limp": d.limp = int(a.side)
				"engine": d.engine = false
				"track": d.engine = false; d.pull = a.side * -0.13
				"die": gone[i] = true; d.still = true; d.v = 0.0
				"coast": coast[i] = true
		var f0 := Time.get_ticks_usec()
		for i in cars.size():
			if gone.has(i): continue
			if coast.has(i): cars[i].coast(dt)
			else: cars[i].update(dt, bodies, true, not c.get("unseen", false))
		f0 = Time.get_ticks_usec() - f0; most = maxi(most, f0); n += 1
		if t >= next:
			next += c.get("every", 1.0); var done := true
			for i in cars.size():
				var d := cars[i]; done = done and (d.arrived or d.beaten or gone.has(i)); var q: Array = c.rows[row][i]; var got := [d.x, d.z, d.yaw, d.v, d.steer, d.prog, d.odo, d.sunk, d.off]
				for k in 9:
					if ok and not near(D.wrap_(got[k] - q[k]) if k == 2 else got[k], 0.0 if k == 2 else q[k], "%s, car %d at %.2f s, %s" % [c.name, i, t, ["x", "z", "yaw", "v", "steer", "prog", "odo", "sunk", "off"][k]]): ok = false
				if ok and [d.doing, d.mood, int(d.arrived), int(d.beaten), d.cheats] != [q[9], q[10], int(q[11]), int(q[12]), int(q[13])]: ok = false; bad += 1; print("  %s, car %d at %.2f s: %s, should be %s" % [c.name, i, t, [d.doing, d.mood, d.arrived, d.beaten, d.cheats], q.slice(9)])
			row += 1
			if done or not ok: break
		t += dt
	if ok and (row != c.rows.size() or land.shut.size() != int(c.shut)): bad += 1; ok = false; print("  %s: %d rows, should be %d; %d shut, should be %d" % [c.name, row, c.rows.size(), land.shut.size(), int(c.shut)])
	t0 = Time.get_ticks_usec() - t0; print("%s  %-34s %3d cars, %5.0f s, %.3f ms a step, worst %.1f" % ["ok " if ok else "BAD", c.name, cars.size(), t, t0 / 1000.0 / maxi(1, n), most / 1000.0])
	for d in cars: d.forget()
func _initialize() -> void:
	low = BakedMap.new(); root.add_child(low); low.open("lowlands", "day"); var all: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-driving.json")); var args := OS.get_cmdline_user_args(); var pick := " ".join(args); var part := pick.split("/"); var parts := part.size() == 2 and part[0].is_valid_int()
	var towns := {"lowlands": D.Streets.of(low), "posts": []}
	for i in range(-1, 5):
		for j in range(-1, 5):
			var q := 7.5
			while q <= 62.5:
				for p: Array in [[q, 7.5], [q, 62.5], [7.5, q], [62.5, q]]: towns.posts.append([i * 70 + p[0], j * 70 + p[1], 1.4])
				q += 1.25
	for net: Dictionary in all.nets:
		var S: D.Streets = towns.lowlands if net.roads == null else D.Streets.new(net.roads); towns[net.name] = S
		if pick != "" and (not parts or part[0] != "1"): continue
		var was := bad; near(int(S.town), int(net.town), net.name + " town"); near(S.nodes.size(), net.nodes.size(), net.name + " junctions"); near(S.edges.size(), net.edges.size(), net.name + " streets")
		for i in mini(S.nodes.size(), net.nodes.size()): near(S.nodes[i].x, net.nodes[i][0], net.name + " x"); near(S.nodes[i].z, net.nodes[i][1], net.name + " z"); near(S.nodes[i].n, net.nodes[i][2], net.name + " n")
		for i in mini(S.edges.size(), net.edges.size()): var e := S.edges[i]; var got := [e.a, e.b, e.len, e.width, e.pts.size()]; for k in 5: near(got[k], net.edges[i][k], net.name + " edge %d" % i)
		for i in net.ways.size():
			var g: Dictionary = net.ways[i]; var w := S.way(g.a, g.b, g.yaw if g.yaw != null else NAN, g.shut)
			if (w == null) != (g.out == null): bad += 1; print("  %s way %d: %s" % [net.name, i, w]); continue
			if w == null: continue
			var got := [w.len, w.x.size()]; got.append_array(w.gates)
			for k: float in [0.13, 0.4, 0.77, 1.0]: var p := w.at(w.len * k, 1, D.Spot.new()); got.append_array([p.x, p.z, p.yaw])
			near(got.size(), g.out.size(), "gates")
			for k in mini(got.size(), g.out.size()): near(got[k], g.out[k], "%s way %d number %d" % [net.name, i, k])
		print("ok " if bad == was else "BAD", "  streets of ", net.name)
	if pick == "" or part[0] == "1":
		var land := D.Land.new(low); var r := D.Ride.new(1.1, 2.4, 0.54, 0.2, 0.04)
		for i in all.ride.size(): r.update(1.0 / 40 if i else 0.0, -20 + i * 0.4, 30 + i * 0.3, i * 0.02, sin(i * 0.1) * 4, cos(i * 0.13) * 3, 0.5 if i > 100 else 0.0, land); near(r.y, all.ride[i][0], "ride y"); near(r.pitch, all.ride[i][1], "ride pitch"); near(r.roll, all.ride[i][2], "ride roll")
	var n := 0
	for i in all.cases.size():
		var c: Dictionary = all.cases[i]
		if pick != "" and not (i % int(part[1]) == int(part[0]) - 1 if parts else c.name.contains(pick)): continue
		play(c, towns); n += 1
	print("%s, %d drives, %d numbers, largest difference %s (%s)" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, n, checks, String.num_scientific(worst), worst_at]); quit(1 if bad else 0)
