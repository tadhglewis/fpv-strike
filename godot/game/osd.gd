class_name Osd
extends Control
## The flight display drawn over the picture.
const AMBER := Color("ffd05e"); const RED := Color("ff7a5c"); const GREEN := Color("8fe39a"); const BLUE := Color("8fd0ff"); const SAID := Color("cfe6ff")
var f: Node # the flight
var k := 1.0
var S := Vector2(1280, 720)
var font: Font
func _ready() -> void:
	set_anchors_preset(PRESET_FULL_RECT); mouse_filter = MOUSE_FILTER_IGNORE; font = Kit._font(["SF Mono", "Menlo", "Consolas", "monospace"], 700, "JetBrainsMono")
func _process(_d: float) -> void: queue_redraw()
func text(s: String, x: float, y: float, a := "left", size := 21.0, col := Color.WHITE) -> void:
	var z := roundi(size * k); var w := font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, z).x; var at := Vector2(x - (w if a == "right" else w / 2 if a == "center" else 0.0), y + (font.get_ascent(z) - font.get_descent(z)) / 2)
	draw_string_outline(font, at, s, HORIZONTAL_ALIGNMENT_LEFT, -1, z, roundi(4.2 * k), Color(0, 0, 0, 0.82)); draw_string(font, at, s, HORIZONTAL_ALIGNMENT_LEFT, -1, z, col)
func line(a: Vector2, b: Vector2, col := Color.WHITE, wide := 2.0) -> void: draw_line(a, b, Color(0, 0, 0, 0.75), wide + 2.6, true); draw_line(a, b, col, wide, true)
func arrow(x: float, y: float, a: float, r: float, col := Color.WHITE) -> void:
	var p := PackedVector2Array()
	for q in [Vector2(r, 0), Vector2(-r * .8, r * .85), Vector2(-r * .35, 0), Vector2(-r * .8, -r * .85)]: p.append(Vector2(x, y) + q.rotated(a))
	var o := p.duplicate(); o.append(p[0]); draw_polyline(o, Color(0, 0, 0, 0.8), 3.4, true); draw_colored_polygon(p, col)
static func clock(s: float) -> String: return "%d:%02d" % [int(s) / 60, int(s) % 60]
static func lap(s: float) -> String: return "%d:%04.1f" % [int(s / 60), floorf(fmod(s, 60) * 10) / 10]
static func comma(n: int) -> String:
	var s := str(absi(n)); var o := ""
	while s.length() > 3: o = "," + s.right(3) + o; s = s.left(-3)
	return ("-" if n < 0 else "") + s + o
func wide(s: String, size: float) -> float: return font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, roundi(size * k)).x
func cut(t: String, w: float, size: float) -> String:
	if wide(t, size) <= w: return t
	while t.length() > 4 and wide(t + "\u2026", size) > w: t = t.left(-1)
	return t.strip_edges(false) + "\u2026"
## Who is speaking, then what they say, in two lines at most, or four on an upright phone
func subtitle(who: String, words: String, y: float) -> void:
	var W := S.x; var z := 17.0; var w := minf(W * 0.62, 860 * k); var name := who + ": " if who else ""; var out := [""]; var most := 4 if W < S.y else 2
	for word in (name + words).split(" "):
		var l: String = out[-1]; var t := l + " " + word if l else word
		if l and out.size() < most and wide(t, z) > w: out.append(word)
		else: out[-1] = t
	for i in out.size():
		var l := cut(out[i], w, z); var at := y + i * z * 1.4 * k
		if i or not name: text(l, W / 2, at, "center", z, SAID); continue
		var x := W / 2 - wide(l, z) / 2; text(l.substr(name.length()), x + wide(name, z), at, "left", z, SAID); text(name.strip_edges(false), x, at, "left", z, AMBER)
## World point to screen, undoing the lens bend the picture gets. Empty if it is behind.
func project(v: Vector3) -> Array:
	var cam: Camera3D = f.post.cam; var q := cam.global_transform.affine_inverse() * v
	if q.z > -0.05: return []
	var asp := S.x / S.y; var tn := tan(deg_to_rad(cam.fov) / 2); var px := q.x / -q.z / tn / asp; var py := q.y / -q.z / tn; var x := px; var y := py; var lens: float = f.post.u.get_shader_parameter("lens")
	for i in 6:
		var r2 := (x * asp * x * asp + y * y) / (asp * asp + 1); var m := (1 + lens * r2) / (1 + lens); x = px / m; y = py / m
		if absf(x) > 3 or absf(y) > 3: return []
	return [(x + 1) / 2 * S.x, (1 - y) / 2 * S.y]
func targets(list: Array, guided := false) -> void:
	if not f.settings.markers: return
	var W := S.x; var H := S.y; var cam: Camera3D = f.post.cam; var mag := maxf(1.0, 0.8 / tan(deg_to_rad(cam.fov) / 2)); var off := []; var named := []
	for u: Dictionary in list:
		var at3 := Vector3(u.p[0], u.p[1], u.p[2]); var n: String = u.get("n", ""); var mate: bool = u.get("friend", false); var spot: bool = u.get("spot", false); var group: bool = u.get("group", false)
		var hue := GREEN if mate else BLUE if spot else AMBER; var D: float = at3.distance_to(cam.global_position); var q := project(at3); var seen: bool = not q.is_empty() and q[0] >= 0 and q[0] <= W and q[1] >= 0 and q[1] <= H
		if group and seen: # a squad: one arrowhead over the lot of them, seen from any distance
			var hot: bool = u.get("hot", false); var gy: float = q[1] - maxf(16, minf(90, 3 / D * H * mag)) * k; var c := RED if hot and int(f.clock * 3) % 2 else hue
			if D / mag >= 45: arrow(q[0], gy, PI / 2, 9 * k, c)
			named.append([D * 0.2 if mate else D, "%s%s %dm" % [n, " UNDER FIRE" if hot else "", roundi(D)], q[0], gy - 17 * k, c]); continue
		if not seen: # the way to turn for it
			if n and (not mate or spot or group): var c := cam.global_transform.affine_inverse() * at3; var l := Vector2(c.x, c.y).length(); l = l if l > 0 else 1.0; off.append([D, c.x / l, -c.y / l, hue, n if group and mate else ""])
			continue
		if D / mag > 1100 or (not n and not spot and D / mag > 260): continue
		var r := maxf((20 if guided else 9) * k, minf(120, u.r / D * H * 0.62 * mag)); var e := r * 0.35; var x: float = q[0]; var y: float = q[1]
		if u.get("hurt", false): # a cross instead of brackets: he is out of the fight, waiting for help
			var c := 8 * k; var h := y - r * 0.6; line(Vector2(x - c, h), Vector2(x + c, h), RED, 4 * k); line(Vector2(x, h - c), Vector2(x, h + c), RED, 4 * k); continue
		for s in [Vector2(-1, -1), Vector2(1, -1), Vector2(1, 1), Vector2(-1, 1)]: var at := Vector2(x + s.x * r, y + s.y * r); line(at - Vector2(0, s.y * e), at, hue, 1.6); line(at, at - Vector2(s.x * e, 0), hue, 1.6)
		if n: named.append([D, "%s %dm" % [n, roundi(D)], x, y - r - 13 * k, hue])
	var near := func(a: Array, b: Array) -> bool: return a[0] < b[0]
	named.sort_custom(near); off.sort_custom(near); var kept := []; var put := []
	for q in named:
		var w: float = q[1].length() * 8.6 * k
		if kept.any(func(o: Array) -> bool: return absf(o[1] - q[3]) < 17 * k and absf(o[0] - q[2]) < (o[2] + w) / 2): continue
		kept.append([q[2], q[3], w]); text(q[1], q[2], q[3], "center", 14, q[4])
	for i in off.size(): # the way to our own people always shows
		if off[i][4]: off.push_front(off.pop_at(i)); break
	for o in off:
		if put.size() > 3: break
		var at := Vector2(W / 2 + o[1] * W * 0.34, H / 2 + o[2] * H * 0.25)
		if put.any(func(p: Vector2) -> bool: return p.distance_to(at) < 74 * k): continue
		put.append(at); arrow(at.x, at.y, atan2(o[2], o[1]), 10 * k, o[3]); text("%s%dm" % [o[4] + " " if o[4] else "", roundi(o[0])], at.x - o[1] * 34 * k, at.y - o[2] * 24 * k, "center", 14, o[3])
## Goals, clock and radio of a staged mission
func war_tasks(g: Battle, blink: bool) -> void:
	var W := S.x; var L := 28 * k; var m := 34 * k; var y := m + L * 1.1; var row := L * 0.85; var D := g.director
	if D:
		var goals: Array = D.stage.goals; var fold := goals.size() > 3; var done := 0; var n := 0
		for i in goals.size():
			if fold and D.done[i]: done += 1; continue
			n += 1
			if n <= 5: text(cut(("\u2713 " if D.done[i] else "\u203A ") + D.goal_text(i), W * 0.36, 15), m, y, "left", 15, GREEN if D.done[i] else Color.WHITE); y += row
		if n > 5: text("  %d more" % (n - 5), m, y, "left", 15); y += row
		if done: text("\u2713 %d done" % done, m, y, "left", 15, GREEN); y += row
		if D.left >= 0: text(clock(ceilf(D.left)), W - m, m + L * 2, "right", 22, RED if D.left < 20 and blink else AMBER)
		if D.line and (f.settings.subtitles or not f.settings.voice): subtitle(Director.book.cast[D.who].name if D.who else "", D.line, S.y * 0.2)
	# One block for each vehicle of ours: green, amber once hurt, hollow when it is gone
	var ours := g.units.filter(func(u: Unit) -> bool: return Battle.friend(u.def) and not u.def.has("fly"))
	if ours.size():
		y += 3 * k
		for i in mini(12, ours.size()):
			var u: Unit = ours[i]; var r := Rect2(m + i * 19 * k, y - 5 * k, 14 * k, 9 * k); draw_rect(r, Color(0, 0, 0, 0.75), false, 4)
			if u.out: draw_rect(r, RED, false, 1.6)
			else: draw_rect(r, AMBER if u.hp < 0.65 or u.immobile else GREEN)
		text("OURS", m + (mini(12, ours.size()) * 19 + 5) * k, y, "left", 14, GREEN); y += row
	if g.mission.get("homes") and D and D.homes.hit: text("HOMES HIT %d" % D.homes.hit, m, y, "left", 15, RED if D.homes.hit > g.mission.homes.spare else AMBER)
func war_notes(g: Battle, y: float) -> void:
	var l := g.notes.filter(func(n: Dictionary) -> bool: return g.time - n.t < 4.5).slice(-3)
	for i in l.size(): text(l[i].text, S.x / 2, S.y * y + i * 26 * k, "center", 17, RED if l[i].get("bad", false) else Color.WHITE)
func stage(g: Battle) -> String: return "STAGE %d" % (g.director.i + 1) if g.director else "%d/%d TGT" % [g.primaries.total - g.primaries.left, g.primaries.total]
## Targeting picture of the Reaper's camera
func pod(g: Battle, blink: bool) -> void:
	var R := g.reaper; var W := S.x; var H := S.y; var m := 34 * k; var L := 28 * k; var cx := W / 2; var cy := H / 2; targets(g.marks())
	if not R.chase:
		var a := 46 * k; var b := 12 * k; var c := Vector2(cx, cy)
		for v in [Vector2.LEFT, Vector2.RIGHT, Vector2.UP, Vector2.DOWN]: line(c + v * b, c + v * a)
		line(c - Vector2(1.5 * k, 0), c + Vector2(1.5 * k, 0)); var q := minf(W, H) * 0.2; var e := 24 * k; var pale := Color(1, 1, 1, 0.75)
		for s in [Vector2(-1, -1), Vector2(1, -1), Vector2(1, 1), Vector2(-1, 1)]: var at := c + Vector2(s.x * q * 1.3, s.y * q); line(at - Vector2(0, s.y * e), at, pale, 1.5); line(at, at - Vector2(s.x * e, 0), pale, 1.5)
		if R.lock != null: text("FRIENDLY, HOLD FIRE" if R.lock.ours else "LOCK", cx, cy + a + 16 * k, "center", 17, RED if R.lock.ours else GREEN)
	text("MQ-9 REAPER", m, m); war_tasks(g, blink); text(stage(g), W - m, m, "right"); text("%d PTS" % g.score, W - m, m + L, "right", 17)
	if R.hp < 1: text("HULL %d%%" % maxi(0, roundi(R.hp * 100)), m, H - m - L * 3, "left", 20, (RED if blink else Color.WHITE) if R.hp < 0.5 else AMBER)
	if R.jolt > 0.08: text("HIT BY FLAK  BANK AWAY", cx, H * 0.27, "center", 21, RED)
	text("THERMAL" if R.thermal else "DAY TV", m, H - m - L * 2, "left", 17); text("ZOOM %.1fX" % (36 / R.fov), m, H - m - L, "left", 22); text("ALT %d M  RNG %d M" % [roundi(R.p[1] - f.w.ground(R.p[0], R.p[2])), roundi(R.range_)], m, H - m, "left", 17)
	text("%s HELLFIRE  %d" % [Reaper.STORES.agm.name, R.left.agm], W - m, H - m - L, "right", 20, AMBER if R.left.agm else RED); text("%s BOMB  %d" % [Reaper.STORES.gbu.name, R.left.gbu], W - m, H - m, "right", 20, AMBER if R.left.gbu else RED)
	for i in R.shots.size(): text("%s IMPACT %d" % ["HELLFIRE" if R.shots[i].kind == "agm" else "BOMB", ceili(R.time(R.shots[i]))], cx, H - m - L * (i + 1.2), "center", 20, RED if blink else Color.WHITE)
	if g.flight_t < 14: text("ARROWS AIM   W/S ZOOM   SPACE HELLFIRE   B BOMB   M THERMAL   C VIEW", cx, H - m, "center", 14)
	war_notes(g, 0.29 if g.director else 0.2); arrow(cx, m, atan2(R.aim[0] - R.p[0], R.aim[2] - R.p[2]) + PI / 2, 10 * k); text("N", cx, m + 24 * k, "center", 15)
## The sight and dials of the attack aircraft. The ring is where a round fired now would land.
func strafe(g: Battle, blink: bool) -> void:
	var H := g.hog; var W := S.x; var B := S.y; var m := 34 * k; var L := 28 * k; var cx := W / 2; targets(g.marks()); var to := H.predict(); var far := Battle.dist3(H.p, to); var low := H.height()
	var q := project(Vector3(to[0], to[1], to[2])); var n := H.nose() * 900 + Vector3(H.p[0], H.p[1], H.p[2]); var b := project(n)
	if b: var c := Vector2(b[0], b[1]); line(c - Vector2(15 * k, 0), c - Vector2(5 * k, 0)); line(c + Vector2(5 * k, 0), c + Vector2(15 * k, 0)); line(c - Vector2(0, 5 * k), c - Vector2(0, 12 * k))
	if q:
		var c := Vector2(q[0], q[1]); var hue := (RED if H.firing else AMBER) if far < 900 else Color(1, 1, 1, 0.55)
		for s in [[Color(0, 0, 0, 0.75), 4.6], [hue, 2.0]]: draw_arc(c, 20 * k, 0, TAU, 40, s[0], s[1], true); draw_arc(c, 2 * k, 0, TAU, 12, s[0], s[1], true)
		if far < 900: text("%d M" % roundi(far), c.x, c.y + 34 * k, "center", 14, hue)
	text("WARTHOG", m, m); war_tasks(g, blink); text(stage(g), W - m, m, "right"); text("%d PTS" % g.score, W - m, m + L, "right", 17)
	text("%3d KM/H" % roundi(H.speed * 3.6), m, B / 2); text("%d M" % roundi(low), W - m, B / 2, "right")
	if H.hull < 1: text("HULL %d%%" % maxi(0, roundi(H.hull * 100)), m, B - m - L, "left", 20, (RED if blink else Color.WHITE) if H.hull < 0.4 else AMBER)
	text("THR %d%%" % roundi(H.throttle * 100), m, B - m, "left", 17); text("GUN %d" % roundi(H.rounds), W - m, B - m, "right", 24, RED if H.rounds < 200 else AMBER)
	if H.sinking() >= 0 and blink: text("PULL UP", cx, B * 0.66, "center", 30, RED)
	elif H.away: text("TURNING BACK TO THE FIGHT", cx, B * 0.66, "center", 19, AMBER)
	if g.flight_t < 14: text("ARROWS BANK AND PITCH   W/S THROTTLE   A/D RUDDER   HOLD SPACE FOR THE GUN   C VIEW", cx, B - m, "center", 14)
	war_notes(g, 0.29 if g.director else 0.2); arrow(cx, m, H.yaw - PI / 2, 10 * k); text("N", cx, m + 24 * k, "center", 15)
func war(g: Battle) -> void:
	if g.phase != "fly": return
	var W := S.x; var H := S.y; var m := 34 * k; var L := 28 * k; var cx := W / 2; var cy := H / 2; var blink := fmod(f.clock, 0.8) < 0.5; var d := g.drone
	if g.reaper: pod(g, blink); return
	if g.hog: strafe(g, blink); return
	if g.video < 0.12 and sin(f.clock * 31) > 0: return
	targets(g.marks(), g.guide != null); var c := Vector2(cx, cy)
	if g.cam_mode == "nose": line(c - Vector2(17 * k, 0), c - Vector2(6 * k, 0)); line(c + Vector2(6 * k, 0), c + Vector2(17 * k, 0)); line(c + Vector2(0, 6 * k), c + Vector2(0, 13 * k))
	else:
		for v in [Vector2.LEFT, Vector2.RIGHT, Vector2.UP, Vector2.DOWN]: line(c + v * 14 * k, c + v * 60 * k)
	if f.settings.get("dropAid", true) and g.type == "dropper" and g.bombs_left > 0 and not d.on_ground:
		var p := g.predict(); var q := project(Vector3(p[0], p[1], p[2]))
		if q:
			for s in [[Color(0, 0, 0, 0.75), 4.6], [AMBER, 2.0]]: draw_arc(Vector2(q[0], q[1]), 13 * k, 0, TAU, 40, s[0], s[1], true); draw_arc(Vector2(q[0], q[1]), 3, 0, TAU, 16, s[0], s[1], true)
	var cell: float = d.vbat / float(d.air.cells); var lq := roundi(minf(1.0, g.link) * 100); var low := cell < 3.4 or d.soc < 0.15; var agl: float = d.p[1] - f.w.ground(d.p[0], d.p[2])
	text("FLY " + clock(g.flight_t), m, m); war_tasks(g, blink)
	if not g.guide: text(stage(g), W - m, m, "right"); text("%d PTS" % g.score, W - m, m + L, "right", 17)
	text("%3d KM/H" % roundi(d.speed() * 3.6), m, cy); text(("%.1f M" if agl < 10 else "%.0f M") % agl, W - m, cy, "right")
	text("%.2fV" % cell, m, H - m - L, "left", 24, RED if low and blink else Color.WHITE); text("%.1fV  %.0fA  %.0fmAh" % [d.vbat, d.current, d.mah], m, H - m, "left", 17)
	text("LQ %d%%" % lq, W - m, H - m - L, "right", 24, RED if lq < 50 and blink else Color.WHITE); text("THR %d%%" % roundi(d.rc_s[3] * 100), W - m, H - m, "right", 17); text({"acro": "ACRO", "angle": "ANGL", "assist": "ASST"}[f.mode], cx, H - m, "center", 20)
	if g.type == "dropper": text("\u25BC".repeat(g.bombs_left) + "\u25BD".repeat(Battle.LOAD - g.bombs_left), cx, H - m - L * 1.1, "center", 24, AMBER)
	elif d.armed: text("LIVE", cx, H - m - L * 1.1, "center", 20, AMBER)
	var h: PackedFloat64Array = f.w.home_at; var R := d.matrix(); var D := Vector2(h[0] - d.p[0], h[2] - d.p[2]).length()
	if D > 12: arrow(cx, m, -(atan2(h[0] - d.p[0], h[2] - d.p[2]) - atan2(-R[2], -R[8])) - PI / 2, 11 * k); text("%dm" % roundi(D), cx, m + 24 * k, "center", 16)
	var warn := []; var eff := 1.0
	for e in d.eff: eff = minf(eff, e)
	if not d.armed and not d.crashed and not g.guide: warn.append("DISARMED" if f.c.source == "radio" and f.c.has_switch("arm") else "DISARMED  PRESS ENTER")
	if low and d.armed: warn.append("LAND NOW")
	if g.jam > 0.25: warn.append("JAMMING")
	elif g.video < 0.45 and not d.crashed: warn.append("WEAK SIGNAL")
	if d.vrs > 0.45 and d.armed and not d.on_ground: warn.append("PROP WASH")
	if eff < 0.9 and not d.crashed: warn.append("ROTOR DAMAGE")
	if g.rearming > 0: warn.append("REARMING %d%%" % roundi(g.rearming * 100))
	for i in warn.size():
		if blink or warn[i].begins_with("REARM") or warn[i].begins_with("DISARMED"): text(warn[i], cx, cy + (74 + i * 28) * k, "center", 21, Color.WHITE if warn[i].begins_with("DISARMED") else RED)
	war_notes(g, 0.29 if g.director else 0.2)
## The steps of a lesson, and what the instructor is saying
func tasks() -> void:
	var L := 28 * k; var m := 34 * k; var y := m + L * 1.1; var row := L * 0.85; var l: Lesson = f.flying.lesson; var goals: Array = l.stage.goals; var fold := goals.size() > 3; var done := 0; var n := 0
	for i in goals.size():
		if fold and l.done[i]: done += 1; continue
		n += 1
		if n <= 5: text(cut(("\u2713 " if l.done[i] else "\u203A ") + l.goal_text(i), S.x * 0.36, 15), m, y, "left", 15, GREEN if l.done[i] else Color.WHITE); y += row
	if n > 5: text("  %d more" % (n - 5), m, y, "left", 15); y += row
	if done: text("\u2713 %d done" % done, m, y, "left", 15, GREEN)
	var said: String = f.flying.coach.line
	if said and (f.settings.subtitles or not f.settings.voice): subtitle(f.data.coach, said, S.y * 0.2)
## Clock and gates on a course, tricks and combos off it
func sport(blink: bool) -> void:
	var W := S.x; var H := S.y; var m := 34 * k; var L := 28 * k; var cx := W / 2; var F: Flying = f.flying; var c := F.run; var s := F.style
	if F.input != "radio" and f.d.armed and F.flown < 10: text("R LAST GATE   T START OVER   C VIEW   M MODE" if c else "R BACK TO PAD   C VIEW   M MODE", cx, H - m - L * 1.4, "center", 14)
	if c:
		text(lap(c.t), W - m, m + 3 * k, "right", 30, AMBER if c.done else Color.WHITE); text("FINISH" if c.done else "GATE %d/%d" % [mini(c.of, c.gate), c.of], W - m, m + L * 1.2, "right", 19); var y := m + L * 2.1
		if c.laps > 1: text("LAP %d/%d" % [c.lap, c.laps], W - m, y, "right", 17); y += L * 0.85
		if c.best: text("BEST " + lap(c.best.t), W - m, y, "right", 15, SAID)
		if c.delta != null and c.since < 2.4: text(("-" if c.delta < 0 else "+") + "%.2f" % absf(c.delta), cx, H * 0.3, "center", 30, GREEN if c.delta <= 0 else RED)
		if not c.done and (c.missed or c.back) and blink: text("WRONG WAY" if c.back else "MISSED THE GATE", cx, H * 0.36, "center", 21, RED)
	elif s:
		text(comma(s.total), W - m, m + 3 * k, "right", 30); var y := m + L * 1.2; var y0 := H * 0.7
		if s.best: text("BEST " + comma(s.best), W - m, y, "right", 15, SAID); y += L * 0.85
		if s.gaps_of: text("GAPS %d/%d" % [s.gaps, s.gaps_of], W - m, y, "right", 15, SAID)
		if s.chain.size():
			text(cut("  ".join(s.chain.slice(-3).map(func(t: Dictionary) -> String: return t.name)), W * 0.5, 17), cx, y0, "center", 17); text(comma(s.points) + (" x%d" % s.mult if s.mult > 1 else ""), cx, y0 + 27 * k, "center", 24, AMBER); var w := 120 * k
			draw_rect(Rect2(cx - w / 2 - 1.5, y0 + 43 * k - 1.5, w + 3, 4 * k + 3), Color(0, 0, 0, 0.6)); draw_rect(Rect2(cx - w / 2, y0 + 43 * k, w * s.hold, 4 * k), AMBER)
		elif s.banked and s.banked.age < 2: text("+" + comma(s.banked.pts), cx, y0 + 14 * k, "center", 28, GREEN)
		elif s.lost and s.lost.age < 2: text("LOST " + comma(s.lost.pts), cx, y0 + 14 * k, "center", 21, RED)

## The first flight: the control to use, drawn as the thing in the player's hands: keys, a stick, or a switch
func hints(G: Guide) -> void:
	var g: Battle = f.war.g; var D: Director = g.director; var subs: bool = f.settings.subtitles and not f.paused
	if g.phase == "lost" and G.look != null:
		if subs and D.line: subtitle(Director.book.cast[D.who].name if D.who else "", D.line, S.y * 0.86)
		return
	if g.phase != "fly" or G.cue == null or g.drone.crashed or G._doing > 2.4: return
	var push: Array = G.cue.push; var fade := minf(1.0, 6 - G._doing * 2.5); var y := S.y * 0.73; var size_ := 46 * k; var step := size_ * 1.25; var pulse := 0.5 + 0.5 * sin(f.clock * 5); var x0 := S.x / 2 - (push.size() - 1) * step / 2; var sun := Color("ffd05e"); var dark := Color(0.071, 0.078, 0.059, 0.72)
	for i in push.size():
		var p: Dictionary = push[i]; var x := x0 + i * step; var held: bool = G._held(p); var edge := sun if held else Color(1, 1, 1, 0.55 + pulse * 0.45)
		if G.input != "keys" and p.axis != "arm": # the stick, and the way to push it
			var up: bool = p.axis in ["throttle", "pitch"]; var r := size_ * 0.62; var s: float = (1.0 if held else pulse) * r * 0.62 * p.dir; draw_circle(Vector2(x, y), r, dark * Color(1, 1, 1, fade), true, -1, true); draw_arc(Vector2(x, y), r, 0, TAU, 48, edge * Color(1, 1, 1, fade), 2 * k, true); draw_circle(Vector2(x + (0.0 if up else s), y - (s if up else 0.0)), r * 0.32, (sun if held else Color.WHITE) * Color(1, 1, 1, fade), true, -1, true); continue
		var label: String = ("ENTER" if G.input == "keys" or not G.arm_switch else "START" if G.input == "pad" else "ARM SWITCH") if p.axis == "arm" else {"throttle": ["W", "S"], "yaw": ["D", "A"], "pitch": ["↑", "↓"], "roll": ["→", "←"]}[p.axis][0 if p.dir > 0 else 1]
		var px := roundi((18 if label.length() > 1 else 24) * k); var w := maxf(size_, label.length() * 13 * k + 22 * k); draw_style_box(Kit.flat((sun if held else dark) * Color(1, 1, 1, fade), edge * Color(1, 1, 1, fade), 2 * k, Vector2.ZERO, int(7 * k)), Rect2(x - w / 2, y - size_ / 2, w, size_))
		draw_string(font, Vector2(x - w / 2, y + px * 0.36), label, HORIZONTAL_ALIGNMENT_CENTER, w, px, (Color("1b1608") if held else Color.WHITE) * Color(1, 1, 1, fade))
	var names := []
	if G.input != "keys" and not (push.size() and push[0].axis == "arm"):
		for p: Dictionary in push: var n: String = p.axis.to_upper() if G.input == "radio" else "LEFT STICK" if p.axis in ["throttle", "yaw"] else "RIGHT STICK"; if not names.has(n): names.append(n)
	text("%s  %s" % [G.cue.text, " + ".join(names)] if names else G.cue.text, S.x / 2, y + size_ * 0.98 if push.size() else y, "center", 16, sun * Color(1, 1, 1, fade))

func _draw() -> void:
	if f and f.tour and not f.busy and not f.paused and f.tour.t < 9: S = get_viewport_rect().size; k = maxf(0.72, minf(1.35, minf(S.x / 1280, S.y / 720))); subtitle("", "Arrows move, A D turn, W S up and down. Drag to look. Shift is fast. Esc for the menu.", S.y * 0.9); return
	if f == null or f.d == null or f.busy or f.replays.on: return
	S = get_viewport_rect().size; k = maxf(0.72, minf(1.35, minf(S.x / 1280, S.y / 720)))
	if f.war:
		war(f.war.g)
		if f.war.g.guide: hints(f.war.g.guide)
		return
	if f.phase != "fly": return
	var d: Drone = f.d; var W := S.x; var H := S.y; k = maxf(0.72, minf(1.35, minf(W / 1280, H / 720))); var m := 34 * k; var L := 28 * k; var cx := W / 2; var cy := H / 2; var blink := fmod(f.clock, 0.8) < 0.5
	if f.video < 0.12 and sin(f.clock * 31) > 0: return
	targets(f.flying.marks().map(func(m: Dictionary) -> Dictionary: return m.merged({"spot": true})))
	if f.view == "nose": line(Vector2(cx - 17 * k, cy), Vector2(cx - 6 * k, cy)); line(Vector2(cx + 6 * k, cy), Vector2(cx + 17 * k, cy)); line(Vector2(cx, cy + 6 * k), Vector2(cx, cy + 13 * k))
	var cell: float = d.vbat / float(d.air.cells); var lq := roundi(minf(1.0, f.link) * 100); var low := cell < 3.4 or d.soc < 0.15; var agl: float = d.p[1] - f.w.height(d.p[0], d.p[2]); var sp := sqrt(d.v[0] * d.v[0] + d.v[1] * d.v[1] + d.v[2] * d.v[2])
	if f.flying.run == null: text("FLY " + clock(f.flight_t), m, m)
	if f.flying.lesson: tasks()
	sport(blink); text("%3d KM/H" % roundi(sp * 3.6), m, cy); text(("%.1f M" if agl < 10 else "%.0f M") % agl, W - m, cy, "right")
	text("%.2fV" % cell, m, H - m - L, "left", 24, RED if low and blink else Color.WHITE); text("%.1fV  %.0fA  %.0fmAh" % [d.vbat, d.current, d.mah], m, H - m, "left", 17)
	text("LQ %d%%" % lq, W - m, H - m - L, "right", 24, RED if lq < 50 and blink else Color.WHITE); text("THR %d%%" % roundi(d.rc_s[3] * 100), W - m, H - m, "right", 17); text({"acro": "ACRO", "angle": "ANGL", "assist": "ASST"}[d.mode], cx, H - m, "center", 20)
	var pd: PackedFloat64Array = f.flying.pad()[0]; var h := Vector3(pd[0], pd[1], pd[2]); var R := d.matrix(); var D := Vector2(h.x - d.p[0], h.z - d.p[2]).length(); var hd := atan2(-R[2], -R[8]); var rel := atan2(h.x - d.p[0], h.z - d.p[2]) - hd
	if D > 12: arrow(cx, m, -rel - PI / 2, 11 * k); text("%dm" % roundi(D), cx, m + 24 * k, "center", 16)
	var warn := []
	if not d.armed and not d.crashed: warn.append("DISARMED" if f.c.source == "radio" and f.c.has_switch("arm") else "DISARMED  PRESS ENTER")
	if low and d.armed: warn.append("LAND NOW")
	if f.video < 0.45 and not d.crashed: warn.append("WEAK SIGNAL")
	if d.vrs > 0.45 and d.armed and not d.on_ground: warn.append("PROP WASH")
	for i in warn.size():
		if blink or warn[i].begins_with("DISARMED"): text(warn[i], cx, cy + (74 + i * 28) * k, "center", 21, Color.WHITE if warn[i].begins_with("DISARMED") else RED)
	var notes: Array = f.notes.filter(func(n: Array) -> bool: return f.time - n[1] < 4.5).slice(-3)
	for i in notes.size(): text(notes[i][0], cx, H * (0.29 if f.flying.lesson else 0.2) + i * 26 * k, "center", 17, RED if notes[i][2] else Color.WHITE)
