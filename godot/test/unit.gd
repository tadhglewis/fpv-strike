extends SceneTree
## Replays recorded vehicles in real missions: Godot --headless --path godot -s test/unit.gd [-- words in the names of the cases to run, or 1/2 for the first half; add "cost" to time each three times]
class Doll extends Node3D:
	var turret: Node3D; var gun: Node3D; var tail: Node3D; var muzzle: Vector3; var has_muzzle := false; var boxes := []; var radius := 0.0; var height := 0.0; var wheels := 0; var exits: Array[Vector3] = []; var seats := []; var has_rig := false
	func drive(_s: float, _r: float, _l: float, _m: float) -> void: pass
	var frame: Node3D; var steers := false; var hurt := {}
	## Leans on a flat tyre like the plain models that node makes; their tanks carry the turret beside the hull, which does not lean, which carries the gun along
	func wound(p: String) -> void:
		hurt[p] = 1; var both := hurt.has("left") and hurt.has("right")
		if p != "engine" and steers: frame.rotation = Vector3(-0.045 if both else -0.022, 0, 0.0 if both else (0.042 if p == "left" else -0.042)); frame.position.y = -0.03 if both else -0.02
	func doors(_k: float) -> void: pass
	func mire() -> void: pass
	func char() -> void: pass
	func _part(p: Variant, to: Node3D) -> Node3D:
		if p == null: return null
		var n := Node3D.new(); n.position = Vector3(p[0], p[1], p[2]); to.add_child(n); return n
	func _init(d: Dictionary) -> void:
		frame = Node3D.new(); frame.rotation_order = EULER_ORDER_XYZ; add_child(frame); turret = _part(d.get("turret"), frame); gun = _part(d.get("gun"), turret); tail = _part(d.get("tail"), self); has_muzzle = d.get("muzzle") != null; radius = d.radius; height = d.height; wheels = int(d.wheels); has_rig = d.rig; steers = d.steers
		if has_muzzle: muzzle = Vector3(d.muzzle[0], d.muzzle[1], d.muzzle[2])
		for e: Array in d.exits: exits.append(Vector3(e[0], e[1], e[2]))
		for q: Dictionary in d.boxes: var b := Colliders.Box.new(); b.c = PackedFloat64Array(q.c); b.h = PackedFloat64Array(q.h); b.m = PackedFloat64Array(q.m); b.r = q.r; b.what = q.what; boxes.append(b)
## Counts what is asked of the effects
class Tally:
	var calls := {}
	func _add(n: String, a: Array) -> void:
		if not calls.has(n): calls[n] = [0, 0.0]
		calls[n][0] += 1
		for v: Variant in a:
			if v is float or v is int: calls[n][1] += v
	func dust(...a: Array) -> void: _add("dust", a)
	func mud(...a: Array) -> void: _add("mud", a)
	func burn(...a: Array) -> void: _add("burn", a)
## Dice that count how often they are thrown
class Dice extends Rand.Rng:
	var n := 0
	func next() -> float: n += 1; return super()
class Man:
	var pos: PackedFloat64Array; var alive := true; var ours := false; var ride: Variant = null
const NAMES := ["x", "y", "z", "yaw", "speed", "hp", "s", "crew", "troops", "landed", "aim", "box x", "box y", "box z", "last x", "last y", "last z", "m0", "m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "muzzle x", "muzzle y", "muzzle z", "way x", "way y", "way z", "turret x", "turret y", "turret z", "odo", "sunk"]
var bad := 0; var worst := 0.0; var worst_at := ""; var checks := 0; var w: BakedMap; var models: Dictionary
func near(a: float, b: float, what: String, tol := 1e-6) -> bool:
	var d := absf(a - b); checks += 1
	if d <= tol:
		if d > worst: worst = d; worst_at = what
		return true
	bad += 1
	if bad < 40: print("  %s: %.9f, should be %.9f" % [what, a, b])
	return false
var each := PackedInt32Array() # microseconds of every frame of the last case
func play(c: Dictionary) -> void:
	c = c.duplicate(true); each.clear()
	var dice := Dice.new(99); Rand.chance = dice; var units := []; var fx := Tally.new(); var bails := []; var clock := [0.0]; var was := bad; var dt := 1.0 / roundf(1.0 / float(c.dt)); var acts: Array = c.get("acts", []); var razed := []; var men := []; var M := Marks.of(w)
	for d: Dictionary in c.units:
		var u := Unit.new(d, w); var i := units.size(); units.append(u)
		u.on_bail = func(n: int, ways: Array, who: String) -> void: bails.append([clock[0], i, n, who, ways.map(func(e: Dictionary) -> Array: return [e.p[0], e.p[1], e.p[2], e.yaw])])
		u.on_crash = func() -> void: bails.append([clock[0], i, 0, "crash", []])
	for m: Array in c.get("men", []): var x := Man.new(); x.pos = PackedFloat64Array([m[0], 0, m[1]]); men.append(x)
	Unit.watch_for(w, men); var t := 0.0; var next := 0.0; var row := 0; var spent := 0; var most := 0; var most_t := 0.0; var n := 0; var ok := true; var slow := []
	while t < c.secs and ok:
		clock[0] = t
		while acts.size() and acts[0].t <= t:
			var a: Dictionary = acts.pop_front(); var u: Unit = units[int(a.i)]; var p := PackedFloat64Array(a.get("at", []))
			match a.do:
				"hurt": u.hp -= a.v
				"threat": u.threat = PackedFloat64Array([u.pos[0] + p[0], u.pos[1] + p[1], u.pos[2] + p[2]])
				"calm": u.threat = null
				"wound": u.wound(a.part)
				"kill": u.kill(fx)
				"bail": u.bail()
				"unload": u.unload()
				"drive": u.drive_to(p)
				"free": u.held = false
				"hold": u.held = true
				"go": u.go = true
				"riders": u.riders = {"n": 1}; u.troops += int(a.v); u.crew += int(a.v); u.loading = false
				"raze":
					for b: Colliders.Box in w.grid.near(u.pos[0], u.pos[2], 14): razed.append(b); w.grid.remove(b)
		var off := PackedFloat64Array(); off.resize(units.size()); off.fill(-1)
		for a: Dictionary in c.get("aims", []):
			if t >= a.from and t < a.to: var d: float = units[int(a.i)].aim(PackedFloat64Array(a.at) if a.at != null else null, dt); off[int(a.i)] = 99.0 if d == INF else d
		var t0 := Time.get_ticks_usec()
		for u: Unit in units: u.update(dt, t, units, fx)
		t0 = Time.get_ticks_usec() - t0; spent += t0; n += 1; slow.append(t0); each.append(t0)
		if t0 > most: most = t0; most_t = t
		if t >= next:
			next += c.get("every", 1.0); var R: Dictionary = c.rows[row]; row += 1; var at := "%s at %.2f s, " % [c.name, t]
			for i in units.size():
				var u: Unit = units[i]; var q: Array = R.u[i]; var l: Colliders.Box = u.boxes[-1]; var T := u.toss; var m := u.muzzle(); var e := u.muzzle_dir(); var got := [u.pos[0], u.pos[1], u.pos[2], u.yaw, u.speed, u.hp, u.s, u.crew, u.troops, u.landed, off[i]]; got.append_array(Array(u.boxes[0].c)); got.append_array(Array(l.c)); got.append_array(Array(l.m)); got.append_array(Array(m)); got.append_array(Array(e)); got.append_array(Array(T.p) if T else [0.0, 0.0, 0.0]); var dr := u.driver; got.append_array([dr.odo if dr else 0.0, dr.sunk if dr else 0.0])
				for k in 37:
					if not near(got[k], q[k], at + "%s %d %s" % [u.kind, i, NAMES[k]]): ok = false
				var flags := ""
				for f: bool in [u.alive, u.abandoned, u.bogged, u.immobile, u.held, u.falling, u.unloading, u.arrived, u.passing, u.toss != null]: flags += "1" if f else "0"
				if [dr.doing if dr else "", dr.mood if dr else "", flags] != q.slice(37): ok = false; bad += 1; print("  ", at, u.kind, " ", i, " ", [dr.doing if dr else "", dr.mood if dr else "", flags], " should be ", q.slice(37))
			ok = near(dice.n, R.dice, at + "throws of the dice") and ok; ok = near(M.n, R.marks, at + "marks") and ok; ok = near(M.bent.size(), R.bent, at + "pressed grass") and ok
			if ok and M.n:
				for k in 4:
					for j in 3: near(M.at[k * 3 + j], R.last[k * 3 + j], at + "mark", 1e-4); near(M.says[k * 8 + 4 + j], R.last[12 + k * 3 + j], at + "mark normal", 1e-4)
					for j in 4: near(M.says[k * 8 + j], R.last[24 + k * 4 + j], at + "mark data", 1e-4)
		t += dt
	if ok:
		var sum := [M.bent.size(), 0, 0]; var A := w.aux_px
		for o: int in M.bent: sum[1] += o - 2 + 2; sum[2] += A[o]
		near(sum[2], c.press[2], c.name + " pressed grass"); near(sum[1] - 2 * sum[0], c.press[1], c.name + " where it is pressed"); near(bails.size(), c.bails.size(), c.name + " got out")
		for i in mini(bails.size(), c.bails.size()):
			var a: Array = bails[i]; var b: Array = c.bails[i]; near(a[0], b[0], "time of getting out"); near(a[1], b[1], "who got out"); near(a[2], b[2], "how many"); near(a[4].size(), b[4].size(), "ways out")
			if a[3] != b[3]: bad += 1; print("  ", a, " should be ", b)
			for k in mini(a[4].size(), b[4].size()):
				for j in 4: near(a[4][k][j], b[4][k][j], c.name + " way out")
		for k: String in c.calls: near(fx.calls.get(k, [0, 0])[0], c.calls[k][0], c.name + " calls of " + k); near(fx.calls.get(k, [0, 0])[1] / maxf(1, absf(c.calls[k][1])), c.calls[k][1] / maxf(1, absf(c.calls[k][1])), c.name + " sum of " + k)
		near(Rand.any(), c.after, c.name + " chance")
	for b: Colliders.Box in razed: w.grid.add(b)
	slow.sort(); print("%s  %-20s %2d units, %3.0f s, %5d marks, %.3f ms a frame, one in a hundred over %.1f, worst %.1f at %.1f s" % ["ok " if bad == was else "BAD", c.name, units.size(), t, M.n, spent / 1000.0 / n, slow[slow.size() * 99 / 100] / 1000.0, most / 1000.0, most_t])
	for u: Unit in units: u.dispose()
func _initialize() -> void:
	w = BakedMap.new(); root.add_child(w); w.open("lowlands", "day"); w.eye = Vector3(0, 60, 0); var all: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-unit.json")); models = all.models; var args := Array(OS.get_cmdline_user_args())
	var cost := args.has("cost"); args.erase("cost")
	Unit.maker = func(_w: Object, kind: String, variant: int, friend: bool, roof: bool) -> Node3D: return Doll.new(models["%s %d %s %s" % [kind, variant, friend, roof]])
	var pick := " ".join(args); var part := pick.split("/"); var parts := part.size() == 2 and part[0].is_valid_int(); var n := 0
	for i in all.cases.size():
		var c: Dictionary = all.cases[i]
		if pick != "" and not (i % int(part[1]) == int(part[0]) - 1 if parts else c.name.contains(pick)): continue
		play(c); n += 1
		if not cost: continue
		var best := each.duplicate() # the machine is shared, so each frame's best of three is what it takes
		for q in 2:
			play(c)
			for k in best.size(): best[k] = mini(best[k], each[k])
		var sum := 0; var top := 0
		for k in best.size(): sum += best[k]; top = k if best[k] > best[top] else top
		var line := best.duplicate(); line.sort(); print("COST %s: %.3f ms a frame, one in a hundred over %.2f, worst %.2f at %.1f s" % [c.name, sum / 1000.0 / best.size(), line[best.size() * 99 / 100] / 1000.0, best[top] / 1000.0, top * c.dt])
	print("%s, %d cases, %d numbers, largest difference %s (%s)" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, n, checks, String.num_scientific(worst), worst_at]); Unit.maker = Callable(); Rand.chance = Rand.Rng.new(1); quit(1 if bad else 0)
