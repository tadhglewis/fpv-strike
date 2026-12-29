extends SceneTree
## Replays what tools/godot/golden-combat.ts recorded: the rules by themselves, ways round houses, and whole battles. Godot --headless --path godot -s test/combat.gd [-- part of a battle's name | cost]
## Bodies, vehicles and the game round it all are simple stand-ins, the same as on the other side.
const DT := 1.0 / 30
var bad := 0
var n := 0
var cost := false

## Counts how often chance was asked
class Dice extends Rand.Rng:
	var k := 0
	func next() -> float: k += 1; return super()
## The one number the recorder gives for Math.random
class Fixed extends Rand.Rng:
	func next() -> float: return 0.37
class Body:
	var pose := "ready"; var pitch := 0.0; var kick := 0.0; var tube := false; var busy := ""; var feet := PackedFloat64Array([0, 0]); var lie := 0.0; var s: Soldier
	static var lies := {}
	static func lie_of(p: String) -> float: return lies[p]
	func _init(m: Soldier) -> void: s = m; Rand.any()
	func legs(_a: String, _b := 1.0) -> void: pass
	func detail(_d: float) -> void: pass
	func update(dt: float, _far := false) -> void: var fall := pose == "limp" or pose == "limpFront" or pose == "back"; lie = PackedFloat32Array([lie + (lie_of(pose) - lie) * (1 - exp(-dt * (7 if fall else 8.5)))])[0]; kick *= exp(-dt * 22)
	func snap() -> void: lie = PackedFloat32Array([lie_of(pose)])[0]
	func muzzle() -> PackedFloat64Array: return PackedFloat64Array([s.pos[0] - sin(s.yaw) * 0.6, s.pos[1] + (0.3 if lie > 0.6 else Soldier.EYES[s.stance]), s.pos[2] - cos(s.yaw) * 0.6])
	func dispose() -> void: s = null
class TestKit extends Node3D:
	var type: String; var load: String; var pace: float; var gun := Node3D.new(); var launcher := Node3D.new(); var round := Node3D.new()
	func _init(l: Dictionary) -> void: type = l.type; load = l.load; pace = {"light": 1.05, "medium": 1.0, "heavy": 0.9}[load]; launcher.visible = false; launcher.add_child(round); add_child(gun); add_child(launcher)
static func dress(s: Soldier) -> Array: return [TestKit.new(Kitted.next_look(s.squad, s.r)), Body.new(s)]
class Model:
	var radius := 3.2; var height := 2.4; var seats: Variant = null
## A box on wheels: follows its points, stops and lets its troops off when it is shot at or there, and is left by its crew when badly hit
class Cart:
	const ARMED: Array[String] = ["tank", "apc", "carrier", "flak", "rockets", "howitzer"]
	var def: Dictionary; var w: BakedMap; var held: bool; var falling := false; var alive := true; var abandoned := false; var arrived := false; var hostage: bool; var threat: Variant = null; var riders: Variant = null; var crew: int; var troops: int; var bound: Variant; var speed := 0.0; var hp := 1.0; var yaw: float; var pos: PackedFloat64Array; var on_bail := Callable(); var boxes: Array = []; var model := Model.new(); var group := Node3D.new()
	var leg := 0; var drop_t := 0.0; var out_at := -1.0; var bear := 0.0; var tilt := 0.0; var fall_t := 0.0
	var ours: bool: get = _ours
	var out: bool: get = _out
	var centre: PackedFloat64Array: get = _centre
	var passing: bool: get = _passing
	func _ours() -> bool: return def.get("friend", false)
	func _out() -> bool: return not alive or abandoned
	func _centre() -> PackedFloat64Array: return PackedFloat64Array([pos[0], pos[1] + 1.2, pos[2]])
	func _passing() -> bool: return ours and not out and def.has("track") and not arrived
	func _init(d: Dictionary, map: BakedMap) -> void:
		def = d; w = map; held = d.get("hold", false); hostage = d.get("hostage", false); troops = int(d.get("troops", 0)); crew = 3 + troops; yaw = d.get("yaw", 0.0); pos = PackedFloat64Array([d.x, 0, d.z]); bound = d.get("bound"); w.add_child(group)
		if d.has("seats"): model.seats = [-1, 0, 1].map(func(z: int) -> Dictionary: return {"p": Vector3(1.25, 2.25, z), "yaw": -PI / 2})
		var b := Colliders.Box.new(); b.c = PackedFloat64Array([0, 0, 0]); b.h = PackedFloat64Array([1.4, 1.2, 2.9]); b.m = PackedFloat64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); b.r = sqrt(1.4 * 1.4 + 1.2 * 1.2 + 2.9 * 2.9); b.what = "hull"; b.ref = self; boxes = [b]; settle()
	func settle() -> void: pos[1] = w.height(pos[0], pos[2]); var b: Colliders.Box = boxes[0]; var s := sin(yaw); var c := cos(yaw); b.c[0] = pos[0]; b.c[1] = pos[1] + 1.2; b.c[2] = pos[2]; b.m = PackedFloat64Array([c, 0, -s, 0, 1, 0, s, 0, c]); group.position = Vector3(pos[0], pos[1], pos[2]); group.rotation = Vector3(0, yaw, 0)
	func exit(i: int) -> Dictionary: var s := 1 if i % 2 else -1; var x := pos[0] + cos(yaw) * 2 * s; var z := pos[2] - sin(yaw) * 2 * s + i * 0.8; return {"p": PackedFloat64Array([x, w.height(x, z), z]), "yaw": yaw + s}
	func update(dt: float, t: float) -> void:
		if falling:
			fall_t += dt
			if fall_t > 2: falling = false
		if not alive: speed = 0.0; return
		var T: Variant = def.get("track"); var stop := troops > 0 and not passing and threat != null
		if T and not held and not out and not arrived and not stop:
			var p: Array = T.pts[leg]; var dx: float = p[0] - pos[0]; var dz: float = p[1] - pos[2]; var l := sqrt(dx * dx + dz * dz)
			if l < 1: leg += 1; arrived = arrived or leg >= T.pts.size()
			else: yaw = atan2(-dx, -dz); speed = T.speed; var k := minf(l, T.speed * dt); pos[0] += dx / l * k; pos[2] += dz / l * k
		else: speed = 0.0
		settle()
		if out: return
		if troops > 0 and speed == 0 and not held and (threat != null or arrived or def.has("fly")) and t >= drop_t: drop_t = t + 0.6; troops -= 1; crew -= 1; _let(1, [exit(troops)], "troops")
		if def.has("fly") and not troops: arrived = true
		if hp < 0.4 and crew > 0 and not def.has("fly"):
			if out_at < 0: out_at = t + 1.5
			if t >= out_at: bail()
	func _let(k: int, l: Array, how: String) -> void:
		if on_bail.is_valid(): on_bail.call(k, l, how)
	func bail() -> void:
		var k := crew
		if k <= 0 or not alive: return
		var l: Array = []
		for i in k: l.append(exit(i))
		crew = 0; troops = 0; abandoned = true; speed = 0.0; _let(k, l, "crew")
	func kill() -> void:
		if troops > 0: var k := troops; troops = 0; crew -= k; _let(k, [], "hurt")
		if crew > 0: _let(1, [], "crew")
		crew = 0; troops = 0; alive = false; hp = 0.0
		if def.has("fly"): falling = true
	func aim(p: Variant, dt: float) -> float:
		if not ARMED.has(def.kind) or out or crew - troops <= 0: return INF
		var y := 0.0; var u := 0.0
		if p != null: var dx: float = p[0] - pos[0]; var dz: float = p[2] - pos[2]; y = Soldier.turn(atan2(-dx, -dz) - yaw); u = maxf(-0.1, minf(1.4, atan2(p[1] - pos[1] - 1.92, sqrt(dx * dx + dz * dz))))
		var s := 0.9 * dt; bear = Soldier.turn(bear + maxf(-s, minf(s, Soldier.turn(y - bear)))); tilt += maxf(-s, minf(s, u - tilt)); var a := Soldier.turn(y - bear) * cos(u); return sqrt(a * a + (u - tilt) * (u - tilt))
	func muzzle_dir() -> PackedFloat64Array: var a := yaw + bear; var c := cos(tilt); return PackedFloat64Array([-sin(a) * c, sin(tilt), -cos(a) * c])
	func muzzle() -> PackedFloat64Array: var d := muzzle_dir(); return PackedFloat64Array([pos[0] + d[0] * 3, pos[1] + 1.92 + d[1] * 3, pos[2] + d[2] * 3])
class Kite:
	var p := PackedFloat64Array([0, 0, 0]); var v := PackedFloat64Array([0, 0, 0]); var w := PackedFloat64Array([0, 0, 0]); var eff: Array[float] = []; var armed := false; var crashed := false; var n := 4
	var speed: float: get = _speed
	func _speed() -> float: return sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
class Plane_:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var aim: PackedFloat64Array; var bank := 0.0; var hp := 1e9; var jolt := 0.0
class Boss:
	var stage: Dictionary; var live := true
	func ambushed(_k: String) -> void: pass
## What the fighting needs of src/game.ts, word for word where it asks chance or the fighting something
class Play:
	var unseen := false
	const VALUE := {"tank": 500, "apc": 350, "truck": 150, "jammer": 400, "howitzer": 300, "fueltank": 250, "ammo": 200, "heli": 1000, "flak": 450, "rockets": 600, "carrier": 400}
	var w: BakedMap; var fx: Object; var snd: Object; var mission: Dictionary; var combat: Combat; var phase := "pick"; var drone := Kite.new(); var units: Array = []; var squad: Array = []; var reaper: Variant = null; var notes: Array[String] = []; var score := 0; var kills := 0; var time := 0.0; var flight_t := 0.0; var director: Variant = null; var r := Dice.new(4242); var secondary: Array = []; var struck := 0
	func say(t: String, _bad := false) -> void:
		notes.append(t)
		if notes.size() > 5: notes.pop_front()
	func sync() -> void:
		w.dynamic = []
		for u: Cart in units: w.dynamic.append_array(u.boxes)
	func step(dt: float, cam: Vector3) -> void:
		time += dt; var due: Array = []; var rest: Array = []
		for s: Array in secondary:
			s[0] -= dt
			if s[0] <= 0: due.append(s)
			else: rest.append(s)
		secondary = rest
		for s: Array in due: s[1].call()
		for u: Cart in units: u.update(dt, time)
		sync()
		for s: Soldier in squad: s.update(dt, self, cam)
		combat.update(dt)
	func damage(u: Cart, dmg: float, _why := "", by := "you", from: Variant = null) -> void:
		if not u.alive or dmg <= 0: return
		var mine := by == "you"; var name: String = u.def.kind; var was := u.hp
		if mine and not u.out: combat.hurt(u, by, from if from != null else null if reaper else drone.p)
		u.hp -= dmg
		if u.hp <= 0:
			var ours := u.ours; var aboard := u.troops; var before := combat.freed; var left := u.out; u.kill(); combat.noise(u.pos, 260); var text := "%s %s%s" % [name, "hit" if u.def.has("fly") else "lost" if ours else "destroyed", ", " + _why if _why else ""]
			if combat.settle(u):
				credit(u)
				if not ours: var k := maxi(0, aboard - (combat.freed - before)); kills += k; score += 40 * k
			if mine: say(text)
			elif not left: say("%s lost" % name if ours else "Our side knocked out a %s" % name.to_lower())
			if u.def.has("fly"): sync(); return
			var c := u.centre; var K: String = u.def.kind; secondary.append([0.35 if K == "tank" else 0.12, blast.bind(c.duplicate(), 9.0 if K == "tank" else 4.0, 6.0, null, by)])
		else:
			if mine: say("%s damaged%s" % [name, ", " + _why if _why else ""])
			if floori(was * 3) != floori(u.hp * 3) or dmg > 0.2: fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25)
		sync()
	func credit(u: Cart) -> void:
		score += VALUE[u.def.kind] * (-1 if u.ours else 1)
		if not u.ours: kills += 1
	func abandoned(u: Cart, mine: bool) -> void:
		if not u.alive: return
		if mine: credit(u)
		say("%s abandoned" % u.def.kind)
	func fell(s: Soldier, p: PackedFloat64Array, push: float, dead: bool, by: String) -> void:
		var was := s.out
		if by != "you": combat.fall(s, p, by, push); return
		s.hit(p, push, dead)
		if was: return
		if s.yielded or (combat.over and not s.ours): score -= 200; say("They had given up, -200")
		elif s.ours: score -= 200; say("You hit your own people")
		else: score += 40; kills += 1
	func flak_hit(miss: float, gun := false) -> void:
		var d := drone; var i := floori(r.next() * d.n); var hurt := struck > 0; struck += 1; fx.spark(d.p, 12); snd.impact(d.p, "metal", 3)
		if hurt and (miss < 0.2 or r.next() < 0.4): d.crashed = true; d.armed = false; say("Shot down by a machine gun" if gun else "Shot down by flak"); return
		d.eff[i] *= 0.6 + r.next() * 0.2; d.w[0] += (r.next() - 0.5) * 9; d.w[2] += (r.next() - 0.5) * 9; say("%s hit. Motor losing thrust" % ("Machine gun" if gun else "Flak"))
	func reaper_hit(k: float) -> void: reaper.hp -= k; reaper.jolt = 1.0; snd.impact(reaper.p, "metal", 3); snd.flak_burst(reaper.p, true)
	static func smooth(a: float, b: float, x: float) -> float: var t := clampf((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
	func blast(p: PackedFloat64Array, size: float, lethal: float, direct: Variant, by := "you") -> void:
		var g := w.ground(p[0], p[2]); fx.explode(p, size, p[1] - g < 2.5); snd.explosion(p, size); combat.noise(p, 90 + size * 22)
		if by == "you": combat.shake(p, lethal * 2.4, 0.7, by)
		for s: Soldier in squad.duplicate():
			if not s.alive or time - s.born < 1.2: continue
			var c := s.chest; var d := Combat.dist3(p, c)
			if d > lethal * 1.5: continue
			var cover := 1.0 if w.clear(PackedFloat64Array([p[0], p[1] + 0.5, p[2]]), c) and not w.grid.blocked(PackedFloat64Array([p[0], p[1] + 0.3, p[2]]), c) else 0.15
			if r.next() < cover * (1 - smooth(lethal * 0.55, lethal * 1.5, d)): fell(s, p, 2.2 + 5 * pow(size, 0.3) / (1 + d * 0.5), d < lethal * 0.6 or r.next() < 0.5, by)
			else: s.alert = 8.0
		for u: Cart in units:
			if not u.alive or u == direct: continue
			var d := maxf(0, Combat.dist3(p, u.centre) - u.model.radius * 0.8); var k: String = u.def.kind; var heavy := lethal >= 30; var reach := lethal if heavy else lethal * 0.45; var soft := 1.2 if heavy else 0.12 if k == "tank" else 0.3 if k == "apc" else 0.45 if k == "carrier" else 1.0
			if d < reach:
				var h := soft * (1 - pow(d / reach, 4 if heavy else 1)) * minf(1.6, size / 2.2)
				if h > 0.12: damage(u, h if by == "you" else h * 0.3, "by the blast", by, p)
		var D := drone; var dd := Combat.dist3(p, D.p)
		if phase == "fly" and not reaper and by != "ours" and dd < lethal * 1.2:
			var k := (1 - dd / (lethal * 1.2)) * 9
			for i in 3: D.v[i] += (D.p[i] - p[i]) / (dd if dd else 1.0) * k
			D.w[0] += (r.next() - 0.5) * k * 2; D.w[2] += (r.next() - 0.5) * k * 2
			if dd < lethal * 0.5: D.crashed = true; D.armed = false
	func shoot_at(s: Soldier) -> void:
		var d := drone; var a := s.muzzle(); var D := Combat.dist3(a, d.p); var sp := d.speed; var e := 0.012 + sp * 0.0016; var dir := PackedFloat64Array([0, 0, 0])
		for i in 3: dir[i] = (d.p[i] - a[i]) / D + (r.next() - 0.5) * e * 2
		fx.flash(a, dir, 0.7); fx.tracer(a, dir, D * 1.6); snd.gunfire(a, "mg" if s.kit.type == "gunner" else "rifle")
		if D < 60 and r.next() < 0.4: snd.near_miss(d.p, 1 + r.next() * 3)
		if r.next() < 0.034 / (1 + (D / 32) * (D / 32)) / (1 + (sp / 9) * (sp / 9)):
			var i := floori(r.next() * d.n); d.eff[i] *= 0.55 + r.next() * 0.3; fx.spark(d.p); say("Hit by small arms. Motor losing thrust"); snd.click()
			if r.next() < 0.2: d.crashed = true; d.armed = false

## Quiet, but it counts who asked for what and adds up every number it was given
func tally() -> Object:
	var src := "extends Quiet\nvar n := {}\nfunc add(x: Variant) -> float:\n\tif x is float or x is int: return x\n\tvar s := 0.0\n\tif x is Array or x is PackedFloat64Array:\n\t\tfor y in x: s += add(y)\n\treturn s\nfunc note(k: String, a: Array) -> void:\n\tvar q: Array = n.get_or_add(k, [0, 0.0]); q[0] += 1; q[1] += add(a)\n"
	for m in (load("res://war/quiet.gd") as Script).get_script_method_list():
		if m.name.begins_with("_") or m.name.begins_with("@") or m.name == "add": continue
		var t: String = {TYPE_FLOAT: "float", TYPE_DICTIONARY: "Dictionary"}.get(m["return"].type, "Variant" if m["return"].usage & PROPERTY_USAGE_NIL_IS_VARIANT else "void"); src += "func %s(...a: Array) -> %s: note(\"%s\", a)%s\n" % [m.name, t, m.name, {"float": "; return 0.0", "Dictionary": "; return {}", "Variant": "; return null"}.get(t, "")]
	src = src.replace("func add(x: Variant) -> float:", "func sum(x: Variant) -> float:").replace("s += add(y)", "s += sum(y)").replace("q[1] += add(a)", "q[1] += sum(a)")
	var s := GDScript.new(); s.source_code = src; s.reload(); return s.new()

func near(a: Variant, b: Variant) -> bool:
	if a is bool or b is bool: return (true if a else false) == (true if b else false)
	if (a is float or a is int) and (b is float or b is int): return absf(a - b) <= 1e-6 * maxf(1, absf(b)) or (is_inf(a) and b > 1e98) or (is_inf(b) and is_inf(a))
	if a is Array or a is PackedFloat64Array:
		if a.size() != b.size(): return false
		for i in a.size():
			if not near(a[i], b[i]): return false
		return true
	return a == b
func wrong(what: String, got: Variant, want: Variant) -> void:
	bad += 1
	if bad < 25: print("DIFFERS ", what, "\n   got  ", str(got).left(700), "\n   want ", str(want).left(700))
func ask(k: String, a: Array) -> Variant:
	var p := func(q: Variant) -> PackedFloat64Array: return PackedFloat64Array(q)
	match k:
		"choose_target":
			var l: Array[Combat.Candidate] = []
			for c: Array in a[1]: l.append(Combat.Candidate.new(c[0], c[1], c[2], c[3], c[4], c[5]))
			return Combat.choose_target(a[0], l, a[2])
		"pick_rescuer":
			var l: Array[Combat.Mate] = []
			for c: Array in a[2]: l.append(Combat.Mate.new(c[0], c[1], c[2], c[3], c[4], c[5]))
			return Combat.pick_rescuer(a[0], a[1], l, a[3])
		"at_spot": return Combat.at_spot(p.call(a[0]), Combat.Spot.new(p.call(a[1]), p.call(a[2]), "", "", 0))
		"flak_miss": return Combat.flak_miss(p.call(a[0]), p.call(a[1]))
		"lead": return Combat.lead(p.call(a[0]), p.call(a[1]), a[2])
		"lob": return Combat.lob(p.call(a[0]), p.call(a[1]), a[2])
	return Callable(Combat, k).callv(a.map(func(x: Variant) -> Variant: return x))

func who(g: Play, x: Variant) -> String: return "-1" if x == null else x if x is String else str(g.squad.find(x)) if x is Soldier else str(1000 + g.units.find(x))
func b(x: Variant) -> int: return 1 if x else 0
func play(w: BakedMap, q: Dictionary) -> void:
	Rand.chance = Fixed.new(0); var deal := Rand.Rng.new(int(q.seed)); var g := Play.new(); g.w = w; g.fx = tally(); g.snd = tally(); g.mission = q.get("more", {}); w.sky_name = "night" if q.has("night") else "day"; w.eye = Vector3(0, 1e6, 0); w.view_planes = [] as Array[Plane]
	if q.has("view"): w.view_planes.append(Plane(Vector3(-1, 0, 0), -q.view))
	g.drone.n = int(q.props); g.drone.eff.resize(g.drone.n); g.drone.eff.fill(1.0)
	for s: Dictionary in q.squads:
		s.n = int(s.n)
		if s.get("attack") is Array: s.attack = PackedFloat64Array(s.attack)
		for i in s.n: g.squad.append(Soldier.new(w, s, g.r.next))
	for s: Soldier in g.squad: s.cool = 1 + deal.next() * 2
	g.r.k = 0; w.dynamic = []; g.combat = Combat.new(g); var dice := Dice.new(777); g.combat._r = dice
	if q.has("goals"): g.director = Boss.new(); g.director.stage = {"goals": q.goals}
	for u: Dictionary in q.get("units", []): g.units.append(Cart.new(u, w))
	g.sync(); var d := g.drone; var fly: Variant = q.get("drone"); var X := 200.0; var Z := 150.0
	if fly or q.has("reaper"): g.phase = "fly"; g.flight_t = 5.0; d.armed = true
	if q.has("reaper"): g.reaper = Plane_.new(); g.reaper.aim = PackedFloat64Array([X, w.ground(X, Z), Z])
	var due: Array = q.get("at", []).duplicate(); var F: Array = q.run.frames; var worst := 0; var all := 0; var was_bad := bad; var most := 0; var cam := Vector3(0, 1e5, 0)
	for i in F.size():
		var t := g.time + DT
		while due.size() and t >= due[0][0]:
			var a: Array = due.pop_front()
			match a[1]:
				"truce": g.combat.truce()
				"blast": g.blast(PackedFloat64Array([a[2], w.ground(a[2], a[3]) + 0.3, a[3]]), a[4], a[5], null)
				"damage": g.damage(g.units[int(a[2])], a[3])
				"caught": fly = [X, Z + 20, 25, 8]
		if fly and not d.crashed:
			var a := t * 0.21; var was := d.p.duplicate(); d.p = PackedFloat64Array([fly[0] + cos(a) * fly[2], w.ground(fly[0], fly[1]) + fly[3] + sin(t) * 3, fly[1] + sin(a * 1.3) * fly[2]])
			for j in 3: d.v[j] = (d.p[j] - was[j]) / DT if i else 0.0
			d.w.fill(0); d.eff.fill(1.0)
		if g.reaper: var R: Array = q.reaper; var a := t * 0.1; g.reaper.p = PackedFloat64Array([R[0] + cos(a) * R[2], R[3], R[1] + sin(a) * R[2]]); g.reaper.v = PackedFloat64Array([-sin(a) * R[2] * 0.1, 0, cos(a) * R[2] * 0.1]); g.reaper.bank = sin(t * 0.5) * 0.9
		var t0 := Time.get_ticks_usec(); g.step(DT, cam); var us := Time.get_ticks_usec() - t0; all += us; worst = maxi(worst, us); var sum := 0.0
		for j in g.squad.size(): var s: Soldier = g.squad[j]; sum += s.pos[0] * (j % 7 + 1) + s.pos[2] * (j % 5 + 1) + s.yaw
		most = maxi(most, g.squad.size()); n += 1
		if not near([dice.k, g.r.k, sum, g.squad.size()], F[i]): wrong("%s, %.2f s: asks of chance, sum of places, people" % [q.name, g.time], [dice.k, g.r.k, sum, g.squad.size()], F[i]); break
		if i % 30 == 29: compare(q.name, g, q.run.shots[i / 30])
		if bad > was_bad: break
	if bad == was_bad:
		if g.combat.log_ != Array(q.run.log, TYPE_STRING, "", null): wrong(q.name + " log", g.combat.log_, q.run.log)
		if g.notes != Array(q.run.notes, TYPE_STRING, "", null): wrong(q.name + " notes", g.notes, q.run.notes)
		for side: Array in [[g.fx, q.run.fx], [g.snd, q.run.snd]]:
			for k: String in side[1]:
				if not near(side[0].n.get(k.to_snake_case(), [0, 0]), side[1][k]): wrong("%s, calls of %s" % [q.name, k], side[0].n.get(k.to_snake_case()), side[1][k])
	print("%s %s: %d people, %.2f ms a frame, worst %.1f" % ["same   " if bad == was_bad else "DIFFERS", q.name, most, all / 1000.0 / F.size(), worst / 1000.0]); g.combat.dispose()
	for s: Soldier in g.squad: s.dispose()
	for u: Cart in g.units: u.group.queue_free(); u.boxes.clear(); u.on_bail = Callable()
	g.combat = null; g.secondary.clear(); w.dynamic = []
func compare(name: String, g: Play, S: Array) -> void:
	var C := g.combat; var at := "%s, %.0f s: " % [name, g.time]
	for j in g.squad.size():
		var s: Soldier = g.squad[j]; var a := [s.pos[0], s.pos[1], s.pos[2], s.yaw, s.supp, s.cool, s.alert, s.body.lie, s.body.pitch, s.stuck]; a.append_array(Array(s.goal) if s.goal else [0, 0]); a.append_array(Array(s.spot.at) + Array(s.spot.out) if s.spot else [0, 0, 0, 0])
		var e := " ".join([s.stance, s.pace, s.body.pose, s.body.busy, b(s.alive), b(s.down), b(s.safe), b(s.exposed), b(s.armed), b(s.yielded), b(s.ride), b(s.goal), b(s.spot), b(s.post), s.mag, s.burst, s.rockets, s.grenades, who(g, s.target), who(g, s.patient), who(g, s.helper), who(g, s.duel), C.teams.find(s.team)]); n += 1
		if not near(a, S[0][j][0]) or e != S[0][j][1]: wrong(at + "man %d" % j, [a, e], S[0][j])
	for j in C.teams.size():
		var t := C.teams[j]; var e := "%s %s %d %d %d %d %d %s" % [t.mode, t.plan, t.phase, b(t.quiet), t.start, t.up, t.falls.size(), ",".join(t.contacts.keys().map(func(x: Variant) -> String: return who(g, x)))]; n += 1
		if e != S[1][j]: wrong(at + "squad %d" % j, e, S[1][j])
	for j in g.units.size():
		var u: Cart = g.units[j]; var G := C._gun(u); var a := [u.pos[0], u.pos[1], u.pos[2], u.yaw, u.hp, G.big, G.gap, minf(99, G.off), G.heed]; var e := "%d %d %d %d %d %s %d" % [u.crew, u.troops, b(u.alive), b(u.abandoned), G.burst, who(g, G.target), b(u.threat)]; n += 1
		if not near(a, S[2][j][0]) or e != S[2][j][1]: wrong(at + "vehicle %d" % j, [a, e], S[2][j])
	var l := [C._shells.size(), C._nades.size(), C._puffs.size(), g.score, g.kills]
	if not near(l, S[3]): wrong(at + "in the air, score, kills", l, S[3])

func _initialize() -> void:
	var args := OS.get_cmdline_user_args(); var only: String = args[0] if args.size() else ""; var J: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-combat.json")); Body.lies = J.lies; Soldier.maker = dress
	if only == "":
		for k: String in J.rules:
			for q: Array in J.rules[k]:
				n += 1; var v: Variant = ask(k, q[0])
				if not near(v, q[1]): wrong("%s%s" % [k, q[0]], v, q[1])
	var w := BakedMap.new(); root.add_child(w); w.open("lowlands", "day")
	for i in range(0, w.trees.size(), 8): w.trees[i + 7] = w.trees[i + 6] * 0.34 # as wide as in the recorder, which has no leaves to measure
	if only == "":
		for q: Array in J.walks:
			n += 1; var v := Footpath.footpath(w.grid, w.height, PackedFloat64Array(q[0]), PackedFloat64Array(q[1]))
			if not near(Array(v), q[2]): wrong("way from %s to %s" % [q[0], q[1]], v, q[2])
	print("rules and ways: ", "same" if not bad else "%d differ" % bad)
	for q: Dictionary in J.plays:
		if only == "" or q.name.contains(only): play(w, q)
	print("ALL MATCH, %d questions" % n if bad == 0 else "%d of %d differ" % [bad, n]); quit(mini(bad, 1))
