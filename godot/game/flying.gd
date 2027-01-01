class_name Flying
## The flying side of the game: courses, lessons, free flight, and getting back in the air after a crash.
const HEAVY_YAW := 0.7 # the loaded dropper turns more gently from the keyboard
const HEAVY_ROLL := 0.5 # and leans sideways less, so it gathers no more speed than it can soon stop
var g: Flight
var m: Dictionary
var w: BakedMap
var d: Drone
var run: Course.Run
var style: Freestyle.Style
var feat: Freestyle.Style
var lesson: Lesson
var result := {}
var coach := Coach.new()
var ask := ["", false]
var input := "keys"
var found := {}
var gaps: Array[Course.Gate] = []
var gear: Gear
var rec: Course.Ghost
var rival: Course.Ghost
var shadow: Craft
var prev := PackedFloat64Array([0, 0, 0])
var crash_t := 0.0
var flip_t := 0.0
var flip_from: Array = []
var done_t := 0.0
var mem := {"t": 0.0, "n": 0}
var goal: Variant = null
var tricks: Array = []
var edge_t := 0.0
var bumped := 0.0
var flown := 0.0
var was_armed := false
var dt := 0.0
var resets := 0
var beside := 0.0

func _init(game: Flight) -> void:
	g = game; m = g.mission; w = g.w; d = g.d
	if m.has("course"): var c: Dictionary = m.course; run = Course.Run.new(Course.lay_gates(c, w.height), int(c.get("laps", 0)), g.best()); gear = Gear.new(w, m.id, c.get("start"))
	if m.group == "roam":
		style = Freestyle.Style.new(); var defs := []
		for q: Dictionary in g.data.gaps.get(m.map, []): var o := q.duplicate(); o.kind = "dive" if q.get("dive", false) else "gap"; o.dir = q.get("dir", 0.0); defs.append(o)
		if defs.size(): gaps = Course.lay_gates({"gates": defs}, w.height)
		style.gaps_of = gaps.size(); style.on_bank = func(n: int) -> void: g.sound("beep", [1500, 0.07]); g.tell("bank", {"map": m.map, "run": style.total, "combo": n})
	elif m.group == "lessons": feat = Freestyle.Style.new(); lesson = Lesson.new(m.stages); var none: Array[float] = [0.0, 0.0, 0.0]; w.env.wind = none; w.env.gust = 0.0
## Gaps known from earlier visits, and the best score here
func remember(names: Array, best: int) -> void:
	if style == null: return
	for n in names:
		for q in gaps:
			if q.def.name == n: found[n] = true
	style.gaps = found.size(); style.best = best
## Where a flight begins: [place, heading]
func pad() -> Array:
	if m.has("course") and m.course.has("start"): var s: Dictionary = m.course.start; return [Course.v3(s.x, w.height(s.x, s.z), s.z), Course.yaw_of(s.dir)]
	var h := w.home(); return [Course.v3(h.x, h.y, h.z), float(w.d.pad.yaw)]

## Back to the start with a clean clock, or to the last gate with the clock still running
func reset(to := "start") -> void:
	var back: Course.Gate = run.last if to == "gate" and run and not run.done else null; var at := pad(); var p: PackedFloat64Array = at[0]; var yaw: float = at[1]
	if back:
		var n: Course.Gate = run.target if run.target else back; var aim := Course.v3(n.p[0] - back.p[0], 0, n.p[2] - back.p[2]); var flat := back.u if back.def.kind == "dive" else back.f; var x := back.p[0] + flat[0] * 1.5; var z := back.p[2] + flat[2] * 1.5
		p = Course.v3(x, floor_at(x, back.p[1], z), z); var f := aim if Course.hyp(aim[0], aim[2]) > 1 else flat; yaw = atan2(-f[0], -f[2])
	elif run:
		run = Course.Run.new(run.gates, run.laps, g.best()); rec = null; done_t = 0.0; result = {}; rival = Course.Ghost.unpack(run.best.ghost, run.gates[0].p) if run.best.get("ghost", "") else null
	var on := was_armed and resets > 0; d.reset(PackedFloat64Array([p[0], p[1] + 0.05, p[2]]), yaw); w.gather(p[0], p[2]); d.armed = on; prev = d.p.duplicate(); crash_t = 0.0; flip_t = 0.0; edge_t = 0.0; bumped = 0.0; flip_from = []
	if style: style.crash()
	if feat: feat.tricks.reset()
	g.link = 1.0; g.video = 1.0; resets += 1
	if shadow: shadow.visible = false
## Top of whatever is under a point: ground, or the floor of a building
func floor_at(x: float, y: float, z: float) -> float:
	var low := w.height(x, z); var t := 2.0; var a := Course.v3(x, y, z); var b := Course.v3(x, low - 0.5, z)
	if b[1] >= a[1]: return low
	for q in w.grid.near(x, z, 0.5):
		if q.what == "wire" or q.what == "gate": continue
		var h := Colliders.ray_box(q, a, b)
		if h > 0 and h < t: t = h
	return maxf(low, lerpf(y, low - 0.5, t)) if t <= 1 else low

func update(delta: float) -> void:
	dt = delta
	if lesson and lesson.state == "":
		var l := coach.step(ask[0], ask[1], input, dt); ask = ["", false]
		if l != "": g.tell("line", {"text": l})
	if d.armed: flown += dt
	bumped = maxf(0.0, bumped - dt); d.soc = maxf(d.soc, 0.75); d.eff.fill(1.0)
	if d.armed: was_armed = true
	elif not d.crashed and flip_from.is_empty(): was_armed = false
	# The link only ends where the map does
	var out := maxf(absf(d.p[0]), absf(d.p[2])) - BakedMap.HALF; var q := 1.0 - clampf((out - 60) / 180, 0, 1); g.video += (clampf(q + (randf() - 0.5) * 0.3 * (1 - q), 0, 1) - g.video) * minf(1.0, dt * 7); g.link = maxf(0.3, q)
	if out > 60 and edge_t == 0.0: g.say("Edge of the map. Turn back", true)
	edge_t = edge_t + dt if out > 60 else 0.0
	if out > 230: reset("gate"); return
	if not d.impact.is_empty() and d.impact.speed > 1.2: bumped = 0.5
	if d.crashed:
		if crash_t == 0.0:
			if style: style.crash()
			if feat: feat.tricks.reset()
		crash_t += dt
		if crash_t > 1.1: g.say(("Back to " + ("gate %d" % ((run.gate - 1) % run.gates.size() + 1) if run.gate > 1 else "the start gate")) if run and run.last and not run.done else "Back on the pad"); reset("gate")
		return
	_upright(); var s := _sample(); var done := run != null and run.done
	if s.near < 1.35 and d.speed() > 8 and bumped <= 0.0: g.sound("whoosh", [d.speed(), beside])
	if style:
		for t in gaps:
			var n: String = t.def.name; var c := Course.crossing(t, prev, d.p)
			if c.is_empty() or c[0] == "missed" or (t.def.kind == "dive" and c[0] != "through"): continue
			var first := not found.has(n); style.add(Freestyle.trick(n, "gap " + n, 500 if first else 250))
			if first: found[n] = true; style.gaps = found.size(); g.say("New gap: %s  %d/%d" % [n, style.gaps, style.gaps_of]); g.sound("beep", [1900, 0.12]); g.tell("gap", {"map": m.map, "name": n})
		style.step(s, dt)
	tricks = feat.tricks.step(s, dt) if feat else []
	if run and not done: _race()
	if run and run.done: done_t += dt
	prev = d.p.duplicate(); _follow()
	if gear: gear.show_next(run.target.i if run and run.target else -1)

func _sample() -> Freestyle.Sample:
	var c := w.collide(d.p[0], d.p[1], d.p[2], 1.6); var R := d.matrix(); var s := Freestyle.Sample.new()
	if c: beside = -(c.nx * R[0] + c.ny * R[3] + c.nz * R[6])
	s.p = d.p; s.v = d.v; s.R = R; s.w = d.w; s.agl = d.p[1] - w.height(d.p[0], d.p[2]); s.near = 1.6 - c.depth if c else 9.0; s.what = c.what if c else ""; s.touch = d.on_ground or bumped > 0; return s
func turtle() -> void:
	if not flip_from.is_empty() or d.crashed: return
	flip_from = [d.p.duplicate(), d.q.duplicate()]; flip_t = 0.0; g.sound("click")
## Lying on its back or side, it spins the props backwards and hops over, as a real one does
func _upright() -> void:
	var R := d.matrix()
	if not flip_from.is_empty():
		flip_t += dt; var k := minf(1.0, flip_t / 0.45); var e := k * k * (3 - 2 * k); var y := atan2(-R[2], -R[8]) + PI; var a: PackedFloat64Array = flip_from[1]; var to := PackedFloat64Array([0, sin(y / 2), 0, cos(y / 2)]); var dot := 0.0; var l := 0.0; var q := PackedFloat64Array([0, 0, 0, 0])
		for i in 4: dot += a[i] * to[i]
		for i in 4: q[i] = a[i] + (to[i] * (-1.0 if dot < 0 else 1.0) - a[i]) * e; l += q[i] * q[i]
		l = sqrt(l) if l > 0.0 else 1.0
		for i in 4: d.q[i] = q[i] / l
		var p: PackedFloat64Array = flip_from[0]; d.p = PackedFloat64Array([p[0], p[1] + 0.05 + sin(k * PI) * 0.22, p[2]]); d.v.fill(0.0); d.w.fill(0.0)
		if k >= 1.0: flip_from = []; flip_t = 0.0
		return
	flip_t = flip_t + dt if R[4] < 0.45 and d.speed() < 1.2 and (d.on_ground or bumped > 0.0) else 0.0
	if flip_t > 0.7: turtle()
## The reset key: over on its back, flip it; otherwise back to the last gate or the pad
func again() -> void:
	if not d.crashed and d.on_ground and d.matrix()[4] < 0.45: turtle()
	else: reset("gate")

func _race() -> void:
	var was := run.gate; var e := run.step(prev, d.p, dt)
	if run.running or e != "":
		if rec == null: rec = Course.Ghost.new(run.gates[0].p)
		rec.record(run.t, d.p, d.q)
	match e:
		"missed": var t := run.target; g.say("Missed %s. Go back for it" % t.def.get("name", "gate %d" % (t.i + 1) if t.i else "the start gate"), true); g.sound("missed")
		"back": g.say("Wrong way through", true)
		"through": g.sound("lap" if was and was % run.gates.size() == 0 else "gate", [was])
		"done":
			var old: Variant = run.best.get("t"); var record: bool = old == null or run.t < old; var medal := Course.medal_for(m.par, run.t) if m.has("par") else ""
			result = {"time": run.t, "best": old, "record": record, "medal": medal if medal else null, "splits": run.splits, "bestSplits": run.best.get("splits")}; g.sound("finish")
			if record and m.group == "courses": g.keep({"t": run.t, "splits": run.splits, "ghost": rec.pack()})
## Your best run, flown beside you: the same quad, half there
func _follow() -> void:
	var q := rival.pose(run.t) if run and rival and run.running else []
	if q.is_empty():
		if shadow: shadow.visible = false
		return
	if shadow == null: shadow = Craft.new(); w.add_child(shadow); shadow.build(w, "freestyle", true); w.mats.share_again()
	var p: PackedFloat64Array = q[0]; var a: PackedFloat64Array = q[1]; shadow.visible = Vector3(p[0] - d.p[0], p[1] - d.p[1], p[2] - d.p[2]).length() >= 0.7; shadow.transform = Transform3D(Basis(Quaternion(a[0], a[1], a[2], a[3])), Vector3(p[0], p[1], p[2])); shadow.spin(PackedFloat64Array([1700, 1700, 1700, 1700]), dt)

## How far along one step of a lesson is, 0 to 1. Picks what the instructor should say on the way.
func skill(q: Dictionary, delta: float) -> float:
	if not is_same(goal, q): goal = q; mem = {"t": 0.0, "n": 0}
	if not q.has("skill") or g.phase != "fly": return 0.0
	if d.crashed: ask = ["crashed", true]; return 0.0
	# A mode switch that already stands where the step wants it counts, as there is nothing to flip
	if q.skill == "mode" and g.c.switches.has("mode") and ("angle" if g.c.switches.mode else "acro") == q.get("tag", "angle"): g.mode = q.get("tag", "angle"); g.mode_set = true; d.mode = g.mode
	var R := d.matrix(); var l := Course.hyp(R[2], R[8]); l = l if l > 0.0 else 1.0; var e := Coach.Eye.new()
	e.p = d.p; e.v = d.v; e.agl = d.p[1] - w.height(d.p[0], d.p[2]); e.up = R[4]; e.nose = Course.v3(-R[2] / l, 0, -R[8] / l); e.mode = d.mode; e.armed = d.armed; e.grounded = d.on_ground; e.input = input; e.home = pad()[0]; e.run = run; e.tricks = tricks; e.ground = w.height
	var a := Coach.skill(e, q, mem, delta)
	if a.done < 1: ask = [_by_key(a.say), a.now]
	elif a.say != "":
		var t := coach.praise(a.say, input)
		if t != "": g.tell("line", {"text": t})
	return a.done
## On a radio without a switch for it, arming and the flight mode are on the keyboard
func _by_key(say: String) -> String:
	var sw: String = {"arm": "arm", "angle": "mode", "acro": "mode"}.get(say, ""); return say + "Key" if input == "radio" and sw and not g.c.has_switch(sw) else say
func _mark(p: PackedFloat64Array, n: String, r: float) -> Dictionary: return {"p": Vector3(p[0], p[1], p[2]), "n": n, "r": r}
func marks() -> Array:
	var o := []
	if run:
		var a := run.target; var b := run.after
		if a: o.append(_mark(a.p, a.def.get("name", "Start" if run.gate == 0 else "Finish" if run.gate == run.of - 1 else "Gate %d" % (run.gate + 1)), minf(minf(a.w, a.tall), 5) / 2))
		if b: o.append(_mark(b.p, "", 0.8))
	if lesson and lesson.state == "":
		var goals: Array = lesson.stage.goals; var home: PackedFloat64Array = pad()[0]
		for i in goals.size():
			var q: Dictionary = goals[i]; var land: bool = q.get("skill", "") == "land"
			if lesson.done[i] or q.kind != "skill" or not (q.has("at") or land): continue
			var at: Array = q.get("at", [home[0], home[2]]); o.append(_mark(Course.v3(at[0], w.height(at[0], at[1]) + (0.2 if land else float(q.get("up", 2))), at[1]), q.get("mark", ""), 1.5 if land else 2.0))
	if style:
		for t in gaps:
			var known := found.has(t.def.name)
			if (known or t.def.get("shown", false)) and Course.hyp(t.p[0] - d.p[0], t.p[2] - d.p[2]) < 220: o.append(_mark(t.p, t.def.name if known else "?", minf(t.w, t.tall) / 2))
	return o
## What to say on the results screen, a few seconds after the last thing is done. Empty until then.
func over() -> String:
	if lesson:
		if lesson.state == "": done_t = 0.0; return ""
		if done_t == 0.0:
			if coach.talking: coach.wait(dt); return ""
			g.tell("line", {"text": coach.tell(m.won)})
		done_t += dt; return m.get("won", "Lesson done.") if done_t > 3.6 else ""
	if result.is_empty() or done_t < 2.6: return ""
	return ("First time round. Now beat it." if result.best == null else "New best, %.2f s quicker." % (result.best - result.time)) if result.record else "%.2f s off your best." % (result.time - result.best)
func dispose() -> void:
	if style and style.chain.size(): style.bank()
	if gear: gear.dispose()
	if shadow: shadow.queue_free()
	var wd: Array[float] = [w.d.wind[0], w.d.wind[1], w.d.wind[2]]; w.env.wind = wd; w.env.gust = w.d.gust
