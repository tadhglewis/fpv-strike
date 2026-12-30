extends SceneTree
## Flies the attack aircraft with a simple pilot: how it handles, and that its gun does its work: Godot --headless --path godot -s test/warthog.gd
class Sticks:
	var roll := 0.0; var pitch := 0.0; var yaw := 0.0; var throttle := 0.5; var centering := true; var source := "keyboard"; var events: Array = []
const DT := 1.0 / 60
var bad := 0; var n := 0
func check(what: String, ok: bool, got: Variant = "") -> void:
	n += 1
	if not ok: bad += 1; print("DIFFERENT ", what, " ", got)
func battle(w: BakedMap, id: String) -> Battle:
	var m: Dictionary = {}
	for x: Dictionary in Director.book.missions:
		if x.id == id: m = x.duplicate(true)
	Rand.chance = Rand.Rng.new(99); var q := Quiet.new(); var g := Battle.new(w, q, q, m, Airframes.default_tune()); g.launch("warthog"); return g
## Turns towards a point, and fires when the nose is close to it
static func pilot(g: Battle, c: Sticks, to: PackedFloat64Array) -> void:
	var H := g.hog; var D := Battle.dist3(H.p, to); var side := wrapf(atan2(H.p[0] - to[0], H.p[2] - to[2]) - H.yaw, -PI, PI); var fall := D / 690.0; var up := atan2(to[1] + 4.9 * fall * fall - H.p[1], Vector2(to[0] - H.p[0], to[2] - H.p[2]).length()) - H.pitch
	var out := H.height() < 50 or D < 230; var lined := absf(side) < 0.5 and D < 800 and not out; c.roll = clampf(-side * 2.6, -1, 1); c.yaw = clampf(-side * 8, -1, 1) if lined else 0.0
	c.pitch = -1.0 if out else clampf(-up * 12 + H.pull * 3, -1, 1) if lined else clampf((H.height() - 170) / 80 + H.pitch * 5, -1, 1); H.trigger = lined and D < 650 and absf(side) < 0.02 and absf(up) < 0.02
func _initialize() -> void:
	var w := BakedMap.new(); w.plain = true; root.add_child(w); w.open("lowlands", "day"); w.destruction = null; var c := Sticks.new()
	# how it handles
	var g := battle(w, "range"); var H := g.hog; check("it is in the air", g.phase == "fly" and H != null and H.height() > 100); var y0 := H.p[1]
	for i in 300: g.update(DT, c, Vector3.ZERO)
	check("hands off it holds height and speed", absf(H.p[1] - y0) < 3 and absf(H.speed - 66) < 3, [H.p[1] - y0, H.speed]); c.roll = 1.0; var t := 0
	while H.bank > -Warthog.LEAN * 0.9 and t < 600: g.update(DT, c, Vector3.ZERO); t += 1
	var lean := t * DT; check("it takes about a second to lean over", lean > 0.8 and lean < 2.0, lean); var was := H.yaw
	for i in 60: g.update(DT, c, Vector3.ZERO)
	var turn := rad_to_deg(wrapf(was - H.yaw, -PI, PI)); check("it turns right, slowly", turn > 8 and turn < 30, turn); c.roll = 0.0; c.throttle = 1.0
	for i in 900: g.update(DT, c, Vector3.ZERO)
	var fast := H.speed; check("it never leaves the map", maxf(absf(H.p[0]), absf(H.p[2])) < 1300, H.p); c.throttle = 0.5; print("leans over in %.1f s, turns %.0f degrees a second, %.0f km/h at full throttle" % [lean, turn, fast * 3.6]); g.dispose()
	# what the gun does to vehicles
	g = battle(w, "range"); var worst := 0.0; var sum := 0.0; var steps := 0
	for i in 60 * 240:
		if g.phase != "fly": break
		var left := g.units.filter(func(u: Unit) -> bool: return not u.out)
		if left.is_empty(): break
		pilot(g, c, left[0].centre); var t0 := Time.get_ticks_usec(); g.update(DT, c, Vector3.ZERO); var ms := (Time.get_ticks_usec() - t0) / 1000.0; worst = maxf(worst, ms); sum += ms; steps += 1
	check("the gun knocks out everything on the range", g.kills == 5, [g.kills, g.review_text]); print("the range took %.0f s, %d shells; %.2f ms a step, worst %.1f" % [g.time, g.hog.fired if g.hog else 0, sum / steps, worst]); g.dispose()
	# and to people, and that it runs dry
	g = battle(w, "escort"); check("one of them is used up", g.stock.warthog == 0, g.stock); var man: Soldier = g.squad.filter(func(s: Soldier) -> bool: return not s.ours)[0]; g._burst(g.hog.shoot(0, 0), _hit(man.pos)); check("a burst beside a man takes him down", man.out and g.kills > 0); g.hog.shells.clear(); g.hog.rounds = 0
	for i in 60 * 5: g.update(DT, c, Vector3.ZERO)
	check("out of rounds it goes home", g.hog == null and g.phase in ["review", "pick"], g.phase); g.dispose()
	# the ground
	g = battle(w, "range"); c.roll = 0.0; c.yaw = 0.0; c.pitch = 1.0
	for i in 60 * 20:
		if g.phase == "fly": g.update(DT, c, Vector3.ZERO)
	check("flying into the ground ends it", g.phase != "fly" and g.review_text == "Flew into the ground", g.review_text); g.dispose()
	print("ALL MATCH, %d checks" % n if bad == 0 else "%d of %d checks differ" % [bad, n]); quit(bad)
static func _hit(p: PackedFloat64Array) -> Battle.Hit: var h := Battle.Hit.new(); h.p = p.duplicate(); return h
