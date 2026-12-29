extends SceneTree
## Plays the same missions as battle-page.ts with the same scripted player, and compares second by second: Godot --headless --path godot -s test/battle.gd -- convoy [escort-strike ...]
class Sticks:
	var roll := 0.0; var pitch := 0.0; var yaw := 0.0; var throttle := 0.5; var centering := true; var source := "keyboard"; var events: Array = []
const ORDER := ["strike", "dropper", "strike", "reaper"]
var maps := {}
func _initialize() -> void:
	var bad := 0; Coach.lines = JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")).lines
	for a in OS.get_cmdline_user_args(): bad += play(a)
	quit(bad)
func play(id: String) -> int:
	var rec: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-battle-%s.json" % id)); var m := {}
	for x in Director.book.missions:
		if x.id == rec.id: m = x.duplicate(true)
	if rec.id == "prologue": m = Director.book.prologue.duplicate(true)
	m.merge(rec.more, true); var w: BakedMap = maps.get(rec.map)
	if w and rec.get("breaks", false) and w.destruction == null: w.queue_free(); w = null # one that an earlier recording switched off
	if w == null: w = BakedMap.new(); w.plain = true; root.add_child(w); w.open(rec.map, "day"); maps[rec.map] = w
	if rec.get("breaks", false): maps.erase(rec.map)
	else: w.destruction = null
	Rand.chance = Rand.Rng.new(99); var quiet := Quiet.new(); var g := Battle.new(w, quiet, quiet, m, Airframes.default_tune(), Guide.new if rec.id == "prologue" else Callable()); Rand.drawn = 0; var c := Sticks.new(); var k := 0; var worst := 0.0; var sum := 0.0; var n := 0; var parts := {}
	for i in int(rec.secs) * 30:
		if g.phase == "over": break
		var t := i / 30.0
		if rec.plan == "wreck":
			if i % 45 == 0:
				var L: Array = w.destruction.sites; var q := i / 45; var s: Destruction.Site = L[(q * 7) % L.size()]; var a := q * 2.4; var e := s.r * 0.6 * (q % 3) / 2; var t1 := Time.get_ticks_usec(); w.damage(PackedFloat64Array([s.at[0] + sin(a) * e, s.at[1] + ((q % 4) - 1.5) * 0.8, s.at[2] + cos(a) * e]), [1.5, 3.0, 6.0, 12.0, 20.0, 28.0][q % 6])
				if OS.has_environment("TIMES"): print("   blast %d on building %d with %d parts: %.1f ms" % [q, s.id, s.parts.size(), (Time.get_ticks_usec() - t1) / 1000.0])
		elif g.phase == "review" or g.phase == "pick":
			if g.phase == "review" and g.phase_t > 1: g.next()
			if g.phase == "pick" and (i % 150 == 0 or not (g.director and g.director.live)):
				var want: String = ORDER[k % 4] if rec.plan == "mixed" else rec.plan; var kind := ""
				if rec.plan == "mixed": k += 1
				if g.stock[want] > 0: kind = want
				else:
					for x in ["strike", "dropper", "reaper"]:
						if g.stock[x] > 0: kind = x; break
				if kind != "":
					g.launch(kind); g.try_arm(c)
					if g.reaper == null and g.guide == null: g.drone.armed = true
		if g.guide == null and g.phase == "fly" and g.reaper == null and g.flight_t > 2 and g.flight_t < 2.04:
			for u in g.units:
				if not u.out and not u.def.get("friend", false): var q: PackedFloat64Array = u.centre; var s := 9.0 if g.type == "strike" else 0.0; g.drone.p = PackedFloat64Array([q[0] + s, q[1] + (1.0 if s > 0 else 14.0), q[2] + s * 0.3]); g.drone.v = PackedFloat64Array([-20, -1, -6] if s > 0 else [0, 0, 0]); g.drone.on_ground = false; break
		if g.phase == "fly" and g.type == "dropper" and g.reaper == null and g.flight_t > 2.1 and i % 45 == 0: g.fire()
		if g.reaper:
			c.roll = sin(t * 0.7) * 0.4 * (1.0 if i % 300 < 60 else 0.0); c.throttle = 0.7
			if i % 90 == 0: g.fire(i % 270 == 0)
		else: c.roll = 0; c.throttle = 0.5
		if g.guide == null and g.phase == "fly" and g.reaper == null and g.flight_t > 12: g.drone.crashed = true
		var slow := 1.0
		if g.guide:
			c.pitch = 0.0; c.yaw = 0.0; c.roll = 0.0; c.throttle = 0.5
			if g.phase == "fly": g.guide.drive(c, true)
			if i == 1500: g.drone.crashed = true
			slow = g.guide.pace
		var t0 := Time.get_ticks_usec(); g.update(1.0 / 30 * slow, c, Vector3(0, 1e5, 0)); var ms := (Time.get_ticks_usec() - t0) / 1000.0; sum += ms; worst = maxf(worst, ms); n += 1
		if OS.has_environment("MAN") and i > int(OS.get_environment("FROM")): var z: Soldier = g.squad[int(OS.get_environment("MAN"))]; print(i, " ", z.pos, " ", z.yaw, " goal ", z.goal)
		if i % int(rec.every) == int(rec.every) - 1:
			var at: int = i / int(rec.every); var e := _differs(g, rec.out[at] if at < rec.out.size() else {})
			if e.size():
				print("%s: first difference at %.2f s" % [id, (i + 1) / 30.0])
				for x in e.slice(0, 12): print("  ", x)
				if at < rec.out.size() and rec.out[at].has("inside"):
					for u in g.units.size():
						var o: Variant = rec.out[at].inside[u]; var q: Variant = g.units[u].driver
						if o == null or q == null: continue
						for key: String in o:
							if o[key] == null: continue
							var mine: Variant = q.get(key) if key in q else q.get("_" + key.to_snake_case())
							if key == "look": var l: Object = q._look; mine = [l.free, l.wait, l.lead, l.mud, l.tilt, l.tight]; o[key] = [o[key].free, o[key].wait, o[key].lead, o[key].mud, o[key].tilt, o[key].tight]
							if key == "obs": mine = range(q._whose.size()).map(func(z: int) -> Array: var W: int = q._obs.size() / q._whose.size(); return [snappedf(q._obs[z * W], 1e-5), snappedf(q._obs[z * W + 1], 1e-5)])
							if (absf(mine - o[key]) > 1e-3 if mine is float and o[key] is float else str(mine) != str(o[key])): print("  driver %d %s: %s, original %s" % [u, key, mine, o[key]])
				g.dispose(); return 1
	print("%s ALL MATCH: %d moments, %d points, %d kills, %s; %.2f ms a step, worst %.1f" % [id, rec.out.size(), g.score, g.kills, g.director.state if g.director else "", sum / n, worst]); g.dispose(); return 0
func _differs(g: Battle, o: Dictionary) -> Array:
	var e := []; var goals := []
	if o.is_empty(): return ["the original had already ended"]
	if g.director:
		for j in g.director.stage.goals.size(): goals.append(g.director.goal_text(j))
	if Rand.drawn != int(o.draws): e.append("%d random numbers drawn, original %d" % [Rand.drawn, o.draws])
	if o.has("guide"):
		var G: Guide = g.guide; var q: Dictionary = o.guide
		if absf(G.help - q.help) > 1e-3 or absf(G.pace - q.pace) > 1e-3 or absf(G.flown - q.flown) > 0.01 or (G.cue.text if G.cue != null else "") != q.cue or G.crashes != int(q.crashes) or absf((G.look.angle if G.look != null else 0.0) - q.look) > 0.01: e.append("guide %s, original %s" % [G.state(), q])
	if o.has("ruin"):
		var D: Destruction = g.w.destruction; var stand := 0.0; var heap := 0.0
		for q in D.sites: stand += D.up(q.id)
		for q in D.pile.values(): heap += q[0]
		var mine := [stand, D.falling.size(), D.chunks.size(), D.pile.size(), heap, g.w.down.size()]
		for q in 6:
			if absf(mine[q] - o.ruin[q]) > (0.02 if q == 4 else 0.002): e.append("ruins (standing, about to fall, in the air, heaps, height of them, trees down): %s, original %s" % [mine, o.ruin]); break
	for x in [["phase", g.phase], ["type", g.type], ["score", g.score], ["kills", g.kills], ["stage", g.director.i if g.director else 0], ["state", g.director.state if g.director else ""], ["line", g.director.line if g.director else ""], ["notes", g.notes.map(func(q: Dictionary) -> String: return q.text)], ["goals", goals], ["marks", g.marks().size()]]:
		var a: Variant = x[1]; var b: Variant = o[x[0]]
		if (float(a) != float(b) if a is int else str(a) != str(b)): e.append("%s: %s, original %s" % [x[0], a, b])
	for i in 3:
		if absf(g.drone.p[i] - o.d[i]) > 0.02: e.append("drone at %s, original %s" % [g.drone.p, o.d]); break
	if g.units.size() != o.units.size() or g.squad.size() != o.men.size(): e.append("%d vehicles and %d people, original %d and %d" % [g.units.size(), g.squad.size(), o.units.size(), o.men.size()]); return e
	for i in g.units.size():
		var u: Unit = g.units[i]; var q: Array = o.units[i]; var a := [u.pos[0], u.pos[1], u.pos[2], u.yaw, u.speed, u.hp, float(u.out), float(u.troops)]
		for j in 8:
			if absf(a[j] - float(q[j + 1])) > 0.01: e.append("vehicle %d %s: %s, original %s" % [i, u.def.kind, a, q]); break
	for i in g.squad.size():
		var s: Soldier = g.squad[i]; var q: Array = o.men[i]; var a := [s.pos[0], s.pos[1], s.pos[2], s.yaw, float(s.alive), float(s.down)]; var off: bool = s.stance != q[6] or absf(s.supp - q[7]) > 0.01
		for j in 6: off = off or absf(a[j] - float(q[j])) > 0.01
		if off: e.append("person %d: %s %s %.3f, original %s" % [i, a, s.stance, s.supp, q])
	return e
