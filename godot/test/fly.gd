extends Flight
## A scripted pilot that flies real missions with the sticks, start to results. Quick and unseen: Godot --headless --fixed-fps 60 --path . res://test/fly.tscn -- fly-hover race-paddock
## With SHOTS set it runs in a window and saves pictures along the way.
var todo: Array = []
var now := ""
var tt := 0.0
var bad := 0
var seen := {}
var bumps := 0
var told_at := 0.0
var shot := 0.0
var shots := OS.get_environment("SHOTS") != ""
func _ready() -> void:
	todo = Array(OS.get_cmdline_user_args()); told.connect(_heard); auto = "pilot"; super()
func _next() -> void:
	if todo.is_empty(): print("PASS" if bad == 0 else "FAIL"); get_tree().quit(bad); return
	now = todo.pop_front(); tt = 0.0; seen = {}; bumps = 0; shot = 0.0; want = "assist"; trick = ""; told_at = 0.0; start(now)
func _heard(kind: String, what: Variant) -> void:
	seen[kind] = seen.get(kind, 0) + 1
	if kind == "sound": seen[what[0]] = seen.get(what[0], 0) + 1
	if kind == "error": bad += 1; print("ERROR ", what)
	if kind == "line": print("    %5.1f s  Wren: %s" % [tt, what.text])
	if kind == "result": print("%s: %s  %.2f s, %d crashes, heard %s" % [now, what.text, what.time, seen.get("crash", 0), seen]); if what.course: print("    medal %s, %d splits, ghost %d letters" % [what.course.medal, what.course.splits.size(), bests.get(now, {}).get("ghost", "").length()])
	if kind == "result": again.call_deferred()
var twice := false
var want := "assist"
var trick := ""
var over_once := false
func again() -> void:
	await get_tree().create_timer(0.2).timeout
	if mission.group == "courses" and not twice: twice = true; print("  again, with a ghost to beat"); tt = 0.0; seen = {}; start(now); return
	twice = false; _next()
func pilot() -> void:
	var dt := minf(0.05, get_process_delta_time()); tt += dt; c.roll = 0.0; c.pitch = 0.0; c.yaw = 0.0; c.throttle = 0.5; mode = want; mode_set = true
	if mission.group == "roam" and tt > 25: print("%s: flown for 25 s, %.0f m from the pad, %d crashes, best combo %s" % [now, Vector2(d.p[0] - flying.pad()[0][0], d.p[2] - flying.pad()[0][2]).length(), seen.get("crash", 0), seen.get("bank", 0)]); _next(); return
	if tt > 240: bad += 1; print("%s: STUCK at %s, step %s, gate %s" % [now, d.p, flying.lesson.stage.id if flying.lesson else "-", flying.run.gate if flying.run else 0]); _next(); return
	if tt > 0.5 and not d.armed and not d.crashed: arm(true)
	var p := Vector3(d.p[0], d.p[1], d.p[2])
	if OS.get_environment("TRACK") != "" and tt > told_at + 1.0: told_at = tt; print("%5.1f at %.1f %.1f %.1f, off the ground %.1f, v %.1f %.1f %.1f, gate %s to %s, armed %s crashed %s hit %s" % [tt, p.x, p.y, p.z, p.y - w.height(p.x, p.z), d.v[0], d.v[1], d.v[2], flying.run.gate if flying.run else -1, flying.run.target.p if flying.run and flying.run.target else null, d.armed, d.crashed, d.impact])
	var goal_at := Vector3.INF; var fast := 7.0
	var aim: String = "" if not flying.lesson or flying.lesson.state != "" else flying.lesson.stage.goals[0].get("skill", ""); var top := d.matrix()[4]; var high: float = p.y - w.height(p.x, p.z)
	if aim == "mode": want = flying.lesson.stage.goals[0].get("tag", "angle"); mode = want
	if _stunt(aim, top, high): return
	if flying.run and flying.run.target and aim in ["", "gates"]:
		var t := flying.run.target; var q := Vector3(t.p[0], t.p[1], t.p[2]); var f := Vector3(t.f[0], t.f[1], t.f[2]); var off := (p - q).dot(f); var side := (p - q - f * off).length()
		# In front of the gate and lined up: straight on through. Otherwise round to a point ahead of it, up high
		goal_at = q + f * 3 if off < 0 and side < 1.2 - off * 0.12 else q - f * 9; if off > -1.0 and goal_at != q + f * 3: goal_at += Vector3(0, 6, 0)
	elif flying.lesson and flying.lesson.state == "":
		for i in flying.lesson.stage.goals.size():
			if flying.lesson.done[i]: continue
			var q: Dictionary = flying.lesson.stage.goals[i]; var h: PackedFloat64Array = flying.pad()[0]; var at: Array = q.get("at", [h[0], h[2]]); var up: float = q.get("up", 3.0); goal_at = Vector3(at[0], w.height(at[0], at[1]) + up + 0.3, at[1])
			if q.skill in ["roll", "flip", "climb", "dive"]: goal_at = Vector3(h[0], w.height(h[0], h[2]) + (up_to(q)), h[2])
			if q.skill == "land": fast = 3.0; if Vector2(p.x - at[0], p.z - at[1]).length() < 1: goal_at.y = p.y - 1.5
			if q.skill == "face": var n := Course.heading(q.get("to", 0.0)); _turn(n[0], n[2])
			break
	if mission.group == "courses" and goal_at != Vector3.INF: # over rising ground, not into it
		var on := Vector2(goal_at.x - p.x, goal_at.z - p.z).limit_length(1.0)
		for k in [3.0, 7.0, 12.0]:
			if k < Vector2(goal_at.x - p.x, goal_at.z - p.z).length(): goal_at.y = maxf(goal_at.y, w.height(p.x + on.x * k, p.z + on.y * k) + 1.6)
	if mission.group == "roam": goal_at = p + Vector3(6, 0, -10); goal_at.y = maxf(w.height(p.x, p.z), w.height(goal_at.x, goal_at.z)) + 22
	if goal_at != Vector3.INF and d.armed: _go(goal_at - p, fast)
	if shots:
		shot += dt
		if shot > 1.4: shot = 0.0; _snap("%s-%03d" % [now, int(tt * 10)])
		if int(tt) % 6 > 2: view = "belly"
		else: view = "nose"
## Rolls, flips and dives. True while one is being flown.
func _stunt(aim: String, up: float, high: float) -> bool:
	if trick == "" and aim in ["roll", "flip"] and high > 19 and up > 0.97 and absf(d.v[1]) < 2: trick = aim; over_once = false
	if trick == "" and aim == "dive" and high > 36: trick = "dive"
	if trick == "": return false
	if trick == "dive":
		c.pitch = 1.0; c.throttle = 0.0
		if high < 17: trick = "" # pull out: the usual flying levels it and climbs
		return trick != ""
	if up < -0.5: over_once = true
	c.throttle = 0.5; c.roll = 1.0 if trick == "roll" else 0.0; c.pitch = -1.0 if trick == "flip" else 0.0
	if over_once and up > 0.5: trick = ""
	return trick != ""
func _turn(x: float, z: float) -> float:
	var R := d.matrix(); var a := atan2(R[2] * z - R[8] * x, -R[2] * x - R[8] * z); c.yaw = clampf(-a * 0.8, -0.6, 0.6); return a
func _go(to: Vector3, fast: float) -> void:
	var R := d.matrix(); var n := Vector2(R[2], R[8]).length(); var fx := -R[2] / n; var fz := -R[8] / n; var far := Vector2(to.x, to.z).length(); var v := minf(fast, far * 0.9)
	if far > 2.0: _turn(to.x / far, to.z / far)
	var vx := to.x / maxf(far, 0.1) * v - d.v[0]; var vz := to.z / maxf(far, 0.1) * v - d.v[2]; c.pitch = clampf((vx * fx + vz * fz) * 0.12, -0.6, 0.6); c.roll = clampf((-vx * fz + vz * fx) * 0.12, -0.6, 0.6)
	if mode == "acro": # hold the same lean by hand: turn at a rate that closes the gap
		var lim := 0.6; c.pitch = clampf((clampf(c.pitch, -lim, lim) * 0.9 - asin(clampf(R[5], -1, 1))) * 1.6, -0.7, 0.7); c.roll = clampf((clampf(c.roll, -lim, lim) * 0.9 + asin(clampf(R[3], -1, 1))) * 1.6, -0.7, 0.7)
	if mode == "assist" and absf(c.pitch) < 0.05: c.pitch = 0.051 * signf(c.pitch)
	c.throttle = clampf(0.5 + (to.y * 1.2 - d.v[1]) * 0.25, 0.05, 1.0)
	if mission.group == "lessons" and mode == "assist": c.throttle = clampf(0.5 + (c.throttle - 0.5) * 2.4, 0, 1)
func _snap(n: String) -> void: await RenderingServer.frame_post_draw; get_viewport().get_texture().get_image().save_png("res://baked/shots/fly-%s.png" % n)
func up_to(q: Dictionary) -> float: return {"roll": 24.0, "flip": 24.0, "dive": 40.0}.get(q.skill, float(q.get("up", 3.0)) + 1.0)
