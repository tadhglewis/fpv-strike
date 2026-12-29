extends SceneTree
## A real mission with the real models: things are hit, played back, and everything must stand exactly as it did before. Godot --path godot -s test/replay-war.gd -- [picture folder]   Without a folder it can run --headless, though then nothing is drawn.
var f: Flight
var dir := ""
var bad := 0
var shots := 0
func check(ok: bool, what: String) -> void:
	print("  %s %s" % ["ok " if ok else "BAD", what]); bad += 0 if ok else 1
func _initialize() -> void:
	var a := OS.get_cmdline_user_args(); dir = a[0] if a.size() else ""; DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED); f = Flight.new(); f.set_script(preload("res://test/replay-flight.gd")); root.add_child(f); run.call_deferred()
## Everything a replay may touch
func state() -> Dictionary:
	if f.war == null: return {"game": str([f.time, f.phase, f.score, f.d.p, f.flying.resets]), "air": str([f.fx.s.live.size(), f.fx.s.em.size()]), "children": f.w.get_child_count(), "dynamic": f.w.dynamic.size()}
	var o := {}; var g := f.war.g; var w := f.w; var D: Destruction = w.destruction; var i := 0
	for u in g.units:
		var l := [u.model.transform, u.model.visible, u.model.look()]
		if u.model.turret: l.append_array([u.model.turret.transform, u.model.turret.visible, u.model.turret.get_parent()])
		o["unit %d" % i] = str(l); i += 1
	i = 0
	for s in g.squad: var B: Figure = s.body; o["man %d" % i] = str([s.root.transform, s.root.visible, B.pose, B.busy, B.pitch, B.tube, B.feet, B.rifle.visible, B.launcher.visible, B.round.visible, s._lost.visible if s._lost else null]); i += 1
	o.down = str(w.down); o.scorch = str(w.scorch); o.dynamic = w.dynamic.size(); o.air = str([f.fx.s.live.size(), f.fx.s.em.size(), f.fx.s.debris.size(), f.fx.s.now]); o.chunks = D.chunks.size(); o.game = str([g.time, g.phase, g.score, g.kills, g.drone.p, w.dynamic.size()]); o.children = w.get_child_count()
	for m in D.pools:
		var e: Destruction.Pool = D.pools[m]
		if e.lit: o["pool " + m] = str(e.lit.buffer) + str(e.shade.buffer)
	i = 0
	for s in D.sites:
		if s.hit:
			for p in s.parts:
				var k: Destruction.Hide = p.skin
				if k.mesh and not o.has("skin %d" % k.get_instance_id()): o["skin %d" % k.get_instance_id()] = str(k.node.visible if k.node else null) + str(hash(k.mesh.surface_get_arrays(0)[Mesh.ARRAY_INDEX]))
	return o
func same(a: Dictionary, b: Dictionary) -> String:
	var l := []
	for k in a:
		if a[k] != b.get(k): l.append("%s: %s -> %s" % [k, str(a[k]).left(300), str(b.get(k)).left(300)])
	return "; ".join(l.slice(0, 3))
func snap(n: String) -> void:
	if dir == "": return
	await RenderingServer.frame_post_draw; root.get_texture().get_image().save_png("%s/%s.png" % [dir, n]); shots += 1
## What is drawn of these parts of a building
func parts(l: Array) -> int:
	if dir == "": return 0
	var ix := {}; var o := []
	for q: Destruction.Part in l:
		if not ix.has(q.skin): ix[q.skin] = q.skin.mesh.surface_get_arrays(0)[Mesh.ARRAY_INDEX]
		o.append(hash(ix[q.skin].slice(q.start, q.start + q.count)))
	return hash(o)
func snap_from(n: String, from: PackedFloat64Array, to: PackedFloat64Array) -> void:
	if dir == "": return
	f.war.look = {"at": Vector3(to[0], to[1], to[2]), "dist": 20.0, "height": 9.0, "angle": atan2(from[0] - to[0], from[2] - to[2])}; await go(0.3); await snap(n); f.war.look = null
func clip() -> Replay.Clip: return f.replays.best.list[0] if f.replays.best.list.size() else null
## Watch the best one through, taking pictures at these moments round the hit, then again and leave early
func look(n: String, moments: Array, saw := Callable()) -> void:
	var R := f.replays; var c := clip()
	if c == null: check(false, n + ": nothing was kept"); return
	f.paused = true; await go(0.05); var before := state(); var t0 := Time.get_ticks_usec(); R.watch(R.best.all.find(c)); var began := (Time.get_ticks_usec() - t0) / 1000.0; check(R.on, "%s: starts, in %.0f ms; %.1f s long, kept as %s, score %.0f, %d vehicles, %d people, gap %.1f" % [n, began, R.line.length, c.hit.how, c.score, c.hit.vehicles, c.hit.men, c.hit.gap]); var ms := 0.0; var k := 0; var shots_seen := {}
	var W := ReplayStage.Walls.new(f.w, R._fallen(c.hit.t - 0.5)); var stuck := 0
	while not R.done:
		await process_frame; stuck += int(W.hits(R.view.p, Replay.LENS * 0.85)); ms = maxf(ms, f.took); shots_seen[R.view.shot] = true
		if saw.is_valid(): saw.call(R._u)
		if k < moments.size() and R._u >= moments[k]: await snap("%s-%d" % [n, k]); k += 1
	check(stuck == 0, "%s: the camera is never inside anything" % n); R.watch(-1); await process_frame; var e := same(before, state()); check(e == "", "%s: all as before after watching; shots %s, slowest frame's work %.1f ms %s" % [n, shots_seen.keys(), ms, e])
	for early: float in ([0.0, 1.2, 3.0] if dir == "" else []):
		R.watch(R.best.all.find(c)); await go(early); R.watch(-1); await process_frame; e = same(before, state()); check(e == "", "%s: all as before when left after %.1f s %s" % [n, early, e])
	f.paused = false
func open(units: Array, squads := [], more := {}) -> Battle:
	var m := {}
	for x in Director.book.missions:
		if x.id == "convoy": m = x.duplicate(true)
	m.erase("stages"); m.merge({"id": "replay-test", "drones": {"strike": 9, "dropper": 9, "reaper": 9}, "units": units, "squads": squads, "practice": true}, true); m.merge(more, true); f.data.missions = f.data.missions.filter(func(x: Dictionary) -> bool: return x.id != m.id) + [m]; f.settings.quality = "low"; f.each = Callable(); await f.start(m.id, "day"); await go(1); return f.war.g if f.war else null
func go(s: float, each := Callable()) -> void:
	f.each = each
	for i in ceili(s * 60): await process_frame
	f.each = Callable()
static func at(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
## Hold the drone on a line to p at v metres a second until it goes off
func dive(to: Callable, from: PackedFloat64Array, v: float, s: float) -> void:
	var g := f.war.g; g.launch("strike"); var d := g.drone; g.flight_t = 5; f.settings.infinite = true; d.p = from.duplicate(); d.armed = true
	await go(s, func() -> void:
		if g.phase != "fly": return
		var p: PackedFloat64Array = to.call(); var l := Replay.far(p, d.p); d.crashed = false; d.on_ground = false; var w := Vector3(p[0] - d.p[0], p[1] - d.p[1], p[2] - d.p[2]) / l; d.v = at(w.x * v, w.y * v, w.z * v); var q := Basis.looking_at(w).get_rotation_quaternion(); d.q = PackedFloat64Array([q.x, q.y, q.z, q.w]))
static func _there(q: PackedFloat64Array) -> PackedFloat64Array: return q
static func _middle(u: Unit) -> PackedFloat64Array: return u.centre
func still(p: Array) -> Callable: return _there.bind(PackedFloat64Array(p))
const REST := {"kind": "howitzer", "x": -500, "z": -500, "primary": true}
func only(n: String) -> bool: var l := OS.get_environment("ONLY"); var y := l == "" or n in l.split(","); print(n if y else ""); return y
static func _up(s: Soldier) -> bool: return not s.body.pose.begins_with("limp")
static func burnt(u: Unit) -> bool: return u.model.look().burnt
func run() -> void:
	await process_frame; await process_frame; var R := f.replays
	if only("truck"):
		var g: Battle = await open([{"kind": "truck", "x": 0, "z": 0, "route": {"road": 0, "from": 0.4, "to": 0.7, "speed": 9}}, {"kind": "tank", "x": 200, "z": 150}, REST], [{"x": 206, "z": 152, "n": 4, "r": 4}]); await go(3); var u: Unit = g.units[0]; check(u.speed > 3, "the truck drives, at %.1f m/s" % u.speed)
		await dive(_middle.bind(u), at(u.pos[0] + cos(u.yaw) * 40, u.pos[1] + 14, u.pos[2] - sin(u.yaw) * 40), 24, 6); check(not u.alive, "it is hit"); var c := clip(); check(c != null and R.fresh == c and c.hit.by == 0 and c.hit.vehicles == 1 and c.hit.worth >= 150 and c.hit.moving > 3 and c.hit.speed > 15, "kept as it should be: worth %.0f, moving %.1f, speed %.1f" % [c.hit.worth, c.hit.moving, c.hit.speed])
		var o := {"clean": false, "charred": true, "moved": 0.0}; var p := u.model.position
		await look("truck", [-1.2, -0.4, -0.05, 0.12, 0.5, 1.3], func(t: float) -> void:
			if t < -0.05: o.clean = o.clean or not burnt(u); o.moved = maxf(o.moved, u.model.position.distance_to(p))
			if t > 0.1: o.charred = o.charred and burnt(u))
		check(o.clean and o.charred and o.moved > 3, "whole and driving before, burnt after: %s" % o); check(R.fresh == null, "no longer offered")
	if only("tank"):
		var g: Battle = await open([{"kind": "tank", "x": 200, "z": 150}, REST], [{"x": 204, "z": 152, "n": 5, "r": 3}]); var u: Unit = g.units[0]; await go(1); await dive(still([200, u.pos[1] + 2, 150]), at(200, u.pos[1] + 42, 160), 26, 5.5); var T: Node3D = u.model.turret; check(not u.alive and T.get_parent() == f.w, "the turret is off"); var men := g.squad.filter(func(s: Soldier) -> bool: return s.out); var o := {"on": false, "off": false, "up": 0.0, "stood": 0}
		await look("tank", [-0.4, 0.15, 0.6, 1.2], func(t: float) -> void:
			if t < 0: o.on = T.get_parent() != f.w
			else: o.off = T.get_parent() == f.w; o.up = maxf(o.up, T.position.y - u.pos[1])
			if t < -0.2: o.stood = men.filter(_up).size())
		check(o.on and o.off and o.up > 3 and men.size() > 0 and o.stood == men.size(), "turret on, then off and up; %d people stood before: %s" % [men.size(), o])
	if only("bomb"):
		var g: Battle = await open([{"kind": "truck", "x": 200, "z": 150}, {"kind": "fueltank", "x": 400, "z": 300}, REST]); g.launch("dropper"); var d := g.drone; var y: float = g.units[0].pos[1]; g.flight_t = 5; var hang := func() -> void: d.p = at(200, y + 35, 150); d.v = at(0, 0, 0); d.crashed = false; d.on_ground = false; d.armed = true
		hang.call(); await go(0.5, hang); g.fire(); await go(6, hang); var c := clip(); check(c != null and c.hit.how == "drop" and c.hit.by >= 3 and c.hit.far > 25, "a bomb is kept"); await look("bomb", [-1.0, -0.3, 0.1, 0.8]); d.crashed = true
		await go(8, func() -> void:
			if g.phase == "fly": d.crashed = true
			elif g.phase == "review": g.next())
		check(g.phase == "pick", "back at the pad"); g.launch("reaper"); var aim := func() -> void:
			if g.reaper: g.reaper.aim = g.units[1].centre.duplicate(); g.reaper.lock = g.units[1]
		aim.call(); await go(3, aim); g.fire(); await go(9, aim); check(not g.units[1].alive, "the missile lands"); c = clip(); check(c.hit.how == "shot", "a missile is kept, best of %d" % R.best.list.size()); g.leave(); await go(0.2); await look("missile", [-0.6, -0.1, 0.15, 1.0])
	if only("house"):
		var g: Battle = await open([], []); var D: Destruction = f.w.destruction; var l := D.sites.filter(func(q: Destruction.Site) -> bool: return q.vol > 20 and q.r < 14); l.sort_custom(func(a: Destruction.Site, b: Destruction.Site) -> bool: return a.vol < b.vol); var s: Destruction.Site = l[0]; var p := at(s.at[0], f.w.ground(s.at[0], s.at[2]) + 1.5, s.at[2]); g.launch("reaper"); var aim := func() -> void:
			if g.reaper: g.reaper.aim = p.duplicate(); g.reaper.lock = null
		var was := parts(s.parts); var its: Array = s.parts.duplicate(); await snap_from("house-before", at(p[0] + 14, p[1] + 9, p[2] + 14), p)
		aim.call(); await go(3, aim); g.fire(true); await go(16, aim); check(D.up(s.id) < 0.5, "%.2f of the house still stands" % D.up(s.id)); var c := clip(); check(c != null and c.hit.fell > 20, "kept, with %.0f cubic metres" % (c.hit.fell if c else 0.0)); g.leave(); await go(0.2); var o := {"n": 0}
		await look("house", [-0.4, 0.1, 0.5, 1.2, 2.2], func(t: float) -> void:
			if t < -0.1 and not o.has("up"): o.up = parts(its) == was; o.blocks = s.parts.any(func(q: Destruction.Part) -> bool: return q.block and q.skin.node != null and q.skin.node.visible)
			if t > 1: o.n += c.frames.pieces(c.hit.t + t))
		if dir != "": check(o.up and not o.blocks and parts(its) != was, "it is drawn whole before the hit, and only then")
		check(o.n > 100, "%d pieces drawn in the air" % o.n)
	if only("trees"):
		var g: Battle = await open([REST]); var T: PackedFloat64Array = f.w.trees; var i := 0
		while int(T[i * 8 + 5]) == 5 or T[i * 8 + 6] <= 6 or Vector2(T[i * 8], T[i * 8 + 2]).length() > 400: i += 1
		g = await open([{"kind": "truck", "x": T[i * 8] + 3, "z": T[i * 8 + 2]}, REST]); g.launch("reaper"); var aim := func() -> void:
			if g.reaper: g.reaper.aim = g.units[0].centre.duplicate(); g.reaper.lock = g.units[0]
		aim.call(); await go(3, aim); g.fire(true); await go(15, aim); check(f.w.down.has(i), "the tree is down"); g.leave(); await go(0.2); var o := {"stood": false, "tip": 0.0}
		await look("trees", [-0.4, 0.3, 1.0, 2.0], func(t: float) -> void:
			if t < -0.05: o.stood = not f.w.down.has(i)
			else: o.tip = maxf(o.tip, f.w.down[i][0] if f.w.down.has(i) else 0.0))
		check(o.stood and o.tip > 0.05, "it stood before and fell again: %s" % o)
	if only("never"):
		var g: Battle = await open([{"kind": "truck", "x": 200, "z": 150, "friend": true}, REST]); var y: float = g.units[0].pos[1]; await dive(still([200, y + 1, 150]), at(200, y + 30, 185), 20, 6); check(not g.units[0].alive and R.best.list.is_empty(), "one of our own is not kept")
		await go(6, func() -> void:
			if g.phase == "review": g.next())
		await dive(still([260, f.w.ground(260, 150), 150]), at(260, y + 30, 185), 20, 6); check(R.best.list.is_empty() and R.fresh == null, "nor a miss")
		f.settings.replays = false; g = await open([{"kind": "truck", "x": 200, "z": 150}, REST]); await dive(still([200, y + 1, 150]), at(200, y + 30, 185), 20, 6); check(not g.units[0].alive and R.tape.head == 0 and R.best.list.is_empty(), "nor anything when turned off"); f.settings.replays = true
	if only("trick"):
		f.settings.quality = "low"; await f.start("roam-lowlands" if not f.find("roam-lowlands").is_empty() else "roam-fields", "day"); var d := f.d; var h: PackedFloat64Array = f.flying.pad()[0]; var y: float = h[1] + 25; var o := {"t": 0.0, "done": false}
		await go(9, func() -> void:
			o.t += 1.0 / 60; var a := clampf((o.t - 4) * 9, 0, 6.283); d.armed = true; d.crashed = false; d.p = at(h[0], y, h[2] - o.t * 12); d.v = at(0, 0, -12); d.q = PackedFloat64Array([0, 0, sin(a / 2), cos(a / 2)])
			if a > 6 and not o.done: o.done = true; f.flying.style.add(_roll()))
		var c := clip(); check(c != null and c.hit.how == "trick" and c.hit.vehicles + c.hit.men == 0, "a roll is kept"); d.armed = false; await look("trick", [-1.0, -0.1, 0.2, 1.0])
	if only("cost"): await cost()
	f.quit_now(bad)
func _roll() -> Dictionary: return {"name": "Roll", "kind": "Roll", "pts": 100}
## What writing the tape takes in the biggest battles
func cost() -> void:
	for id: String in ["reaper", "ring"]:
		f.settings.quality = "low"; await f.start(id, "day"); var g := f.war.g; g.launch("dropper"); g.drone.armed = true; var h := f.w.home(); var o := {"us": 0, "most": 0, "n": 0, "samples": 0}; f.fx.stage = null
		await go(12, func() -> void:
			g.drone.p = at(h.x, h.y + 60, h.z); g.drone.v = at(0, 0, 0); g.drone.crashed = false; g.drone.on_ground = false; var n := f.replays.tape.head; var t := Time.get_ticks_usec(); f.replays.tick(); t = Time.get_ticks_usec() - t; o.us += t; o.n += 1
			if f.replays.tape.head > n: o.samples += 1; o.most = maxi(o.most, t))
		print("  %s, %d vehicles and %d people: %.3f ms a frame at 60 a second, %.3f ms for a sample, worst %.2f ms" % [id, g.units.size(), g.squad.size(), o.us / 1000.0 / o.n, o.us / 1000.0 / o.samples, o.most / 1000.0]); f.fx.stage = f.replays
	await open([REST]); var D: Destruction = f.w.destruction; var l := D.sites.filter(func(q: Destruction.Site) -> bool: return q.vol > 60); f.fx.stage = null; var most := 0; var sum := 0; var n := 0; var many := 0
	for i in 3: f.w.damage(at(l[i].at[0], l[i].at[1], l[i].at[2]), 28)
	for i in 90:
		await process_frame; var h := f.replays.tape.head; var t := Time.get_ticks_usec(); f.replays.tick(); t = Time.get_ticks_usec() - t
		if f.replays.tape.head > h and D.chunks.size() > 300: sum += t; n += 1; most = maxi(most, t); many = maxi(many, D.chunks.size())
	print("  three houses blown up, up to %d pieces in the air: %.2f ms for a sample, worst %.2f ms (every other frame)" % [many, sum / 1000.0 / maxi(n, 1), most / 1000.0]); f.fx.stage = f.replays
