class_name Director
## Runs a mission in stages: what to do now, who turns up, what is said on the radio, and what ends it.
const RESERVE := {"drones": 2, "price": 300, "times": 3} # what headquarters sends when every drone is gone, what it takes off the score, and how often
const HOME := {"hit": 150, "lost": 350} # what damaging somebody's home costs, and what bringing it down costs on top
static var book: Dictionary: get = _book # every mission, stage and line: data/war.json
static var _b := {}
static func _book() -> Dictionary:
	if _b.is_empty(): _b = JSON.parse_string(FileAccess.get_file_as_string("res://data/war.json"))
	return _b
var g: Battle
var stages: Array
var i := 0
var t := 0.0
var live := false
var state := ""
var why := ""
var version := 0 # goes up whenever the briefing changes, so the menus know to redraw
var prog := PackedFloat64Array()
var done: Array[bool] = []
var net: RadioNet
var scanned := {}
var gate := 0
var said := {}
var calm := 0.0
var polled := 0.0
var boarded := 0 # soldiers who climbed into a helicopter
var stage: Dictionary: get = _stage
var won: Variant: get = _won # what to say when it is won
var left: float: get = _left # seconds, or -1 without a limit
var supply: bool: get = _supply
var safe: bool: get = _safe
var line: String: get = _line
var who: String: get = _who
func _init(game: Battle, s: Array) -> void: g = game; stages = s; net = RadioNet.new(func(_l: Dictionary) -> void: g.snd.radio()); _enter(0)
func _stage() -> Dictionary: return stages[i]
func _won() -> Variant: var o: Variant = stage.get("won"); return o if o != null else g.mission.get("won")
func _left() -> float: return maxf(0, stage.limit.s - t) if stage.get("limit") else -1.0
static func gone(s: Object) -> bool: return not s.alive or s.down
static func flat(a: PackedFloat64Array, b: PackedFloat64Array) -> float: return sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[2] - b[2]) * (a[2] - b[2]))
static func away(u: Object) -> bool: return _drops(u) != "" and u.arrived # a helicopter that has let its troops out and got clear: from then on it is the troops that count
static func _drops(u: Object) -> String: return u.def.fly.get("drops", "") if u.def.has("fly") else ""
static func friend(d: Dictionary) -> bool: return d.get("friend", false)
static func tag_of(q: Dictionary) -> String: return q.get("tag", "")
## People close together, as one mark for each bunch: far off, a squad is easier to find than a man
static func bunches(list: Array, wide: float) -> Array:
	var out := []
	for s: Object in list:
		var into: Variant = null
		for o: Array in out:
			for x: Object in o:
				if flat(x.pos, s.pos) < wide: into = o; break
			if into != null: break
		if into != null: into.append(s)
		else: out.append([s])
	return out
func units(tag := "") -> Array:
	if tag == "": return []
	return g.units.filter(func(u: Object) -> bool: return not friend(u.def) if tag == "enemy" else u.real if tag == "real" else tag_of(u.def) == tag)
func men(tag := "") -> Array: return g.squad.filter(func(s: Object) -> bool: return tag != "" and tag_of(s.squad) == tag)
## People with this tag who are sitting in a vehicle that picked them up
func _aboard(tag: String) -> int:
	var a := 0
	for u in g.units:
		if tag != "" and u.riders != null and tag_of(u.riders) == tag and not u.out: a += u.troops
	return a
## How many vehicles and soldiers with this tag are still in one piece, and how many there were. Counts troops still on their way in by helicopter.
func tally(tag := "") -> Dictionary:
	var l := 0; var n := 0
	if tag == "": return {"left": 0, "total": 0}
	for u in g.units:
		var d: Dictionary = u.def
		if (not friend(d) if tag == "enemy" else u.real if tag == "real" else tag_of(d) == tag): n += 1; l += 0 if u.out or away(u) else 1
		if _drops(u) == tag: l += 0 if u.out else int(u.troops); n += int(d.get("troops", 0)) - int(u.landed)
	for s in g.squad:
		if tag_of(s.squad) == tag: n += 1; l += 0 if gone(s) else 1
	var a := _aboard(tag); return {"left": l + a, "total": n + a}
## The dropper carries supplies instead of munitions while a delivery is wanted
func _supply() -> bool:
	for k in stage.goals.size():
		if stage.goals[k].kind == "deliver" and not done[k]: return true
	return false
func _at(q: Dictionary, own := true) -> PackedFloat64Array:
	var u := units(tag_of(q)) if own else []; var x: float; var z: float
	if u.size(): x = u[0].pos[0]; z = u[0].pos[2]
	else: x = q.at[0]; z = q.at[1]
	return PackedFloat64Array([x, g.w.ground(x, z) + float(q.get("up", 2)), z])

func _enter(n: int) -> void:
	i = n; var s: Dictionary = stages[n]; t = 0; prog = PackedFloat64Array(); prog.resize(s.goals.size()); done = []; done.resize(s.goals.size()); done.fill(false); gate = 0; version += 1
	for x in s.get("spawn", []): g.reveal(x)
	for x in s.get("go", []):
		for u in units(x): u.held = false
	if s.has("grant"):
		for k in ["strike", "dropper", "reaper", "warthog"]: g.stock[k] += int(s.grant.get(k, 0))
	for x in s.get("move", []):
		for u in units(x):
			if not u.out: _relocate(u)
	for c in s.get("chase", []):
		var to := units(c.to)
		if to.size():
			for u in units(c.tag):
				if not u.out: u.drive_to(to[0].pos)
	for x in s.get("stop", []):
		for u in units(x): u.held = true
	if s.get("truce", false): g.combat.truce()
	for o in s.get("order", []): _order(o.tag, o.to, o.get("via", []))
	net.clear()
	for l in s.get("radio", []): say(l)
## Send people somewhere else. Squads are told apart by their orders, so everyone in one gets the same new copy.
func _order(tag: String, to: Variant, via: Array = []) -> void:
	if to is String:
		for u in units(to):
			if u.out: to = [u.pos[0], u.pos[2]]; break # a wreck stays where it is
	var now := []
	for m in men(tag):
		var q: Variant = null
		for k in now:
			if is_same(k[0], m.squad): q = k[1]; break
		if q == null:
			q = m.squad.duplicate(); q.attack = via[0] if via.size() else to; q.on = via.size() > 0; now.append([m.squad, q]); _forget(m.squad)
			if via.size(): ways.append([q, via.slice(1) + [to]])
		m.squad = q
	for u in units(tag): u.def = u.def.duplicate(); u.def.attack = to
	for u in g.units:
		if u.riders != null and tag_of(u.riders) == tag: u.riders.attack = to
var ways: Array = [] # [squad, corners still to come]
func _forget(q: Dictionary) -> void: ways = ways.filter(func(x: Array) -> bool: return not is_same(x[0], q))
## A squad that has reached one corner is told the next
func _lead() -> void:
	for pair: Array in ways.duplicate():
		var q: Dictionary = pair[0]; var way: Array = pair[1]; var p: Variant = q.get("attack"); var up := g.squad.filter(func(s: Object) -> bool: return is_same(s.squad, q) and not s.out)
		if way.is_empty() or up.is_empty() or p == null or p is String: _forget(q); continue
		for s in up:
			if sqrt((s.pos[0] - p[0]) * (s.pos[0] - p[0]) + (s.pos[2] - p[1]) * (s.pos[2] - p[1])) < 8: q.attack = way.pop_front(); q.on = way.size() > 0; break
func _line() -> String: return net.now.text if net.now != null else ""
func _who() -> String: return net.now.who if net.now != null else ""
func say(l: Variant) -> void: net.say(l)
func hush(quiet := 0.0) -> void: net.hush(quiet)
## Something that was lying in wait has opened up on our people
func ambushed(k: String) -> void: say(book.ambush[k])
## A new drone is up: the clock starts with the first one, and a gate run begins again with each
func launched() -> void:
	live = true; gate = 0
	for k in prog.size():
		if stage.goals[k].kind == "gates": prog[k] = 0
func _finish(st: String, reason := "") -> void:
	if state == "": state = st; why = reason
func _advance(then := "") -> void:
	var id: String = then if then != "" else stage.get("next", ""); var n := i + 1
	if id != "":
		n = -1
		for k in stages.size():
			if stages[k].id == id: n = k; break
	if id == "win" or n >= stages.size() or n < 0: _finish("win")
	else: _enter(n)

func update(dt: float) -> void:
	if not live or state != "": return
	var d := g.drone; var fly: bool = g.phase == "fly" and (g.reaper != null or (d.armed and not d.crashed)); t += dt; net.update(dt)
	for l: Dictionary in g.mission.get("lose", []) + stage.get("lose", []):
		if l.how == "killed" and _delivered(l): continue # they got where they were going, and that was the job
		var n := 0
		if l.how == "wrecked":
			for u in units(l.tag): n += 0 if u.alive else 1
		elif l.how == "arrived": n = _settled(l)
		else:
			for u in units(l.tag): n += 1 if u.out else 0
			for s in men(l.tag): n += 1 if (gone(s) if l.how == "gone" else not s.alive) else 0
		if n >= int(l.get("count", 1)):
			var next: String = l.get("next", ""); var text: String = l.get("text", ""); var cost := int(l.get("cost", 0))
			if next == "": _finish("lose", text); return
			if cost: g.score -= cost
			if text != "": g.say("%s -%d" % [text, cost] if cost else text, true)
			_advance(next); return
	_watch(dt); _load(dt); _lift(); _lead(); _bolt(dt)
	var s := stage; var goals: Array = s.goals; var need := 0; var then := ""
	for q in goals:
		if q.kind != "protect" and not q.get("extra", false): need += 1
	for k in goals.size():
		var q: Dictionary = goals[k]
		if done[k] or not _check(q, k, dt, fly): continue
		done[k] = true; version += 1
		if then == "": then = q.get("then", "")
		if q.get("radio"): say(q.radio)
		if q.kind != "destroy" and q.kind != "arrive" and q.kind != "board": g.score += 100; g.snd.beep(1700, 0.12)
	var met := 0
	for k in goals.size():
		if done[k] and not goals[k].get("extra", false): met += 1
	if need and (met > 0 if s.get("any", false) else met >= need): _advance(then); return
	if s.has("limit") and t >= s.limit.s:
		if s.limit.get("fail", "") != "": _finish("lose", s.limit.fail)
		else: _advance(s.limit.get("next", ""))
		return
	if supply and g.stock.dropper <= 0 and g.bombs.is_empty() and not (g.phase == "fly" and g.type == "dropper"): _finish("lose", "No droppers left to carry the supplies.")
func _delivered(l: Dictionary) -> bool:
	for k in stage.goals.size():
		if stage.goals[k].kind == "arrive" and tag_of(stage.goals[k]) == l.tag and done[k]: return true
	for u in fetched:
		if u.def.takes.get("fetch", "") == l.tag: return true
	return false
## Homes the player has damaged and brought down. What the enemy hits is left out. They cost points and the medal, never the mission.
var homes := {"hit": 0, "lost": 0}
var seen := {"hit": 0, "lost": 0}
var mine := false
## Something has just gone off, and this is whose it was. Walls can take a moment to come down, so a home that falls later belongs to whoever hit one last.
func struck(by: String, p: Variant = null) -> void:
	if p != null: _rouse(p)
	if not g.mission.get("homes"): return
	var n := g.w.homes(); var more: int = n.hit - seen.hit
	if more > 0 or n.lost > seen.lost: mine = by == "you"
	if more > 0:
		if mine: homes.hit += more; _charge(more * HOME.hit)
		seen.hit = n.hit; version += 1
	_tally_homes()
var woken := {} # those who were asleep until now, and when each gets going
var scared := {} # those on foot who run for it, where to, and for how long
func _rouse(p: PackedFloat64Array) -> void:
	for u in g.units:
		if u.held and not u.out and u.def.get("startle", 0) and not woken.has(u) and flat(u.pos, p) < u.def.startle: woken[u] = 0.6 + Rand.any() * 3
	if g.mission.get("free"):
		for s in g.squad:
			if gone(s) or friend(s.squad) or flat(s.pos, p) > 45 or scared.has(s): continue
			var a := atan2(s.pos[0] - p[0], s.pos[2] - p[2]) + (Rand.any() - 0.5) * 1.2; var l := 22 + Rand.any() * 16; scared[s] = [[s.pos[0] + sin(a) * l, s.pos[2] + cos(a) * l], 4 + Rand.any() * 3]
func _bolt(dt: float) -> void:
	for u in woken.keys():
		if woken[u] > dt: woken[u] -= dt
		else: u.held = false; woken.erase(u)
	for s in scared.keys():
		var f: Array = scared[s]; f[1] -= dt
		if f[1] < 0 or gone(s) or sqrt((s.pos[0] - f[0][0]) ** 2 + (s.pos[2] - f[0][1]) ** 2) < 2: scared.erase(s); s.goal = null; continue
		s.goal = f[0].duplicate(); s.pace = "run"; s.spot = null
var cost := 0 # points the homes have cost so far
var there := {}
var warned: Array = []
## How many have been where they were going for long enough. Says so on screen when there are enough of them to lose by, with time left to stop them.
func _settled(l: Dictionary) -> int:
	var u := units(l.tag).filter(func(x: Object) -> bool: return not x.out and x.arrived); var after: float = l.get("after", 0)
	if after == 0: return u.size()
	var n := 0
	for x in u:
		if not there.has(x): there[x] = g.time
		if g.time - there[x] >= after: n += 1
	var known := warned.any(func(x: Dictionary) -> bool: return is_same(x, l))
	if u.size() < int(l.get("count", 1)): warned = warned.filter(func(x: Dictionary) -> bool: return not is_same(x, l))
	elif not known: warned.append(l); g.say("They are there. %d s to stop them" % int(after), true)
	return n
var sent := 0 # times two more drones have been sent because every one was used up
## Out of drones with a fight still on: two more turn up, at a price, a few times over. False when nobody sends any.
func resupply() -> bool:
	if safe or state != "" or sent >= RESERVE.times or not g.mission.drones.get("strike", 0): return false
	for k in stage.goals.size():
		if stage.goals[k].kind == "destroy" and not done[k]: sent += 1; g.stock.strike += RESERVE.drones; g.score -= RESERVE.price; g.say("%d more drones, -%d" % [RESERVE.drones, RESERVE.price], true); return true
	return false
func _charge(n: int) -> void: cost += n; g.score -= n; g.say("You hit a home, -%d" % n, true)
func _tally_homes() -> void:
	var n := g.w.homes(); var more: int = n.lost - seen.lost
	if more > 0:
		if mine: homes.lost += more; _charge(more * HOME.lost)
		seen.lost = n.lost
var hides := {}
## Send a hidden vehicle to its next place
func _relocate(u: Object) -> void:
	var n: int = hides.get(u, 0); var m: Array = u.def.get("move", [])
	if n < m.size(): hides[u] = n + 1; u.drive_to(PackedFloat64Array([m[n][0], g.w.ground(m[n][0], m[n][1]), m[n][1]]))
func _note(m: String, yes: Callable) -> bool:
	var own: Dictionary = g.mission.get("lines", {}); var l: Variant = own.get(m, book.moments[m])
	if said.has(m) or l == null or RadioNet.line(l).text == "" or not yes.call(): return false
	said[m] = true; calm = 0; say(l); return true
## Remarks on the fight as it goes, looked at twice a second
func _watch(dt: float) -> void:
	calm += dt; polled -= dt
	if polled > 0: return
	polled = 0.5
	if g.mission.get("homes"): _tally_homes()
	if net.busy(): calm = minf(calm, 0)
	if calm < 6: return
	var ours := g.units.filter(func(u: Object) -> bool: return friend(u.def) and not u.def.has("fly")); var theirs := g.units.filter(func(u: Object) -> bool: return not friend(u.def) and not u.def.has("fly"))
	if g.mission.get("homes"):
		if _note("ruin", func() -> bool: return homes.lost > 0): return
		if _note("homes", func() -> bool: return g.w.homes().total > 0 and not homes.hit and g.phase == "fly" and (g.reaper != null or theirs.any(func(u: Object) -> bool: return not u.out and flat(u.pos, g.drone.p) < 200))): return
	if _note("lost", func() -> bool: return ours.any(func(u: Object) -> bool: return u.out) and ours.any(func(u: Object) -> bool: return not u.out)): return
	if _note("down", func() -> bool: return g.squad.any(func(s: Object) -> bool: return friend(s.squad) and s.alive and gone(s))): return
	if _note("bogged", func() -> bool: return theirs.any(func(u: Object) -> bool: return u.bogged and not u.out)): return
	if _note("bail", func() -> bool: return not (g.combat and g.combat.over) and theirs.any(func(u: Object) -> bool: return u.abandoned and u.alive)): return
	_note("close", func() -> bool: return ours.size() > 2 and theirs.any(func(u: Object) -> bool: return not u.out and u.def.get("wait", false) and ours.any(func(o: Object) -> bool: return not o.out and flat(o.pos, u.pos) < 70)))
## He climbs in: gone from the field, until the vehicle lets him out again
func _climb(s: Object) -> void:
	g.squad.erase(s); s.team.men = s.team.men.filter(func(m: Object) -> bool: return m != s)
	if s.patient: s.patient.helper = null; s.patient = null
	s.dispose(); version += 1
var waited := {}
var fetched := {}
var held := {}
var afoot := {}
var next_ := {}
var called := {}
## The troops get off, run over to the other vehicle and bring out whoever is in it. True once they have them.
func _fetch(u: Object, q: Dictionary, dt: float) -> bool:
	if q.get("fetch", "") == "" or fetched.has(u): return true
	var c := units(q.fetch)
	if c.is_empty() or c[0].out: return true
	var car: Object = c[0]; var up := men(q.tag).filter(func(m: Object) -> bool: return not m.out); var s: float = waited.get(u, 0.0) + dt; waited[u] = s
	if u.unloading and s < 30: return false
	if s < 15 and (u.troops > 0 or up.any(func(m: Object) -> bool: return m.ride != null)): return false
	if up.is_empty() or s > 30 or up.any(func(m: Object) -> bool: return flat(m.pos, car.pos) < 5):
		g.combat.hand_over(car, q.tag); fetched[u] = true; waited[u] = 0.0
		for m in up: m.goal = null
		return true
	for m in up:
		if m.duel == null and (m.goal == null or s > called.get(m, -9.0) + 4): called[m] = s; var l := flat(m.pos, car.pos); l = l if l > 0 else 1.0; m.goal = [car.pos[0] + (m.pos[0] - car.pos[0]) / l * 3.2, car.pos[2] + (m.pos[2] - car.pos[2]) / l * 3.2]; m.pace = "run"; m.spot = null
	return false
## A truck at the end of its road loads people from the back, one after another, and drives them on
func _load(dt: float) -> void:
	for u in g.units:
		if not u.def.has("takes"): continue
		var q: Dictionary = u.def.takes
		if q.has("fetch") and u.out and not afoot.has(u):
			afoot[u] = true
			if fetched.has(u): _order(q.tag, q.to) # their ride is gone, so they walk
		if u.out or u.held or not u.arrived or u.speed > 0.3 or (u.riders != null and not u.loading) or afoot.has(u) or not _fetch(u, q, dt): continue
		u.loading = true; var n: float = waited.get(u, 0.0) + dt; waited[u] = n; var bx: float = u.pos[0] + sin(u.yaw) * 4.6; var bz: float = u.pos[2] + cos(u.yaw) * 4.6; var up := men(q.tag).filter(func(m: Object) -> bool: return not m.out)
		for m in up:
			if m.duel != null or (m.patient != null and n < 20): continue
			var d := sqrt((m.pos[0] - bx) * (m.pos[0] - bx) + (m.pos[2] - bz) * (m.pos[2] - bz))
			if d > 60: continue
			if d > (12.0 if m.yielded and n > 30 else 1.7):
				if m.goal == null or n > called.get(m, -9.0) + 5: called[m] = n; m.goal = [bx, bz] # told now and then, or he never gets round a wall
				m.pace = "run"; m.spot = null; continue
			if n < next_.get(u, 0.0): continue
			next_[u] = n + 0.7
			if m.yielded: held[u] = true; u.hostage = true; _climb(m); continue
			if u.riders == null: u.riders = m.squad.duplicate(); u.riders.mix = []; u.riders.attack = q.to; u.riders.on = false
			u.riders.mix.append(m.kit.type); u.troops += 1; u.crew += 1; _climb(m)
		if (u.troops > 0 or held.has(u)) and (n > 45 or not up.any(func(m: Object) -> bool: return (u.riders == null or not is_same(m.squad, u.riders)) and g.squad.has(m))):
			u.loading = false
			if q.has("fetch"): afoot[u] = true
			u.drive_to(PackedFloat64Array([q.to[0], g.w.ground(q.to[0], q.to[1]), q.to[1]]))
			for m in men(q.tag):
				if not m.out: m.goal = null
			_order(q.tag, q.to)
## Wounded walk to a helicopter that has set down for them, and climb in
func _lift() -> void:
	for u in g.units:
		if not u.def.has("fly") or u.out or u.def.fly.get("lifts", "") == "": continue
		var f: Dictionary = u.def.fly; var soon: bool = f.get("soon", false)
		if u.pos[1] - g.w.ground(u.pos[0], u.pos[2]) >= 1.2 or u.arrived: continue
		for s in men(f.lifts):
			if s.out: continue
			if flat(s.pos, u.pos) > 6.5:
				if not soon: s.disarm()
				s.goal = [u.pos[0], u.pos[2]]; s.pace = "run" if soon else "jog"; s.spot = null; continue
			_climb(s); boarded += 1
		if soon and boarded and not men(f.lifts).any(func(s: Object) -> bool: return not s.out): u.go = true
func _look(p: PackedFloat64Array, r: float, hold: float, k: int, dt: float, fly: bool) -> bool:
	var R := g.reaper; var d := g.drone; var near := false
	if fly: near = (R.width < 170 and flat(R.aim, p) < 14) if R else Battle.dist3(d.p, p) < r
	near = near and (hold == 0 or g.w.sees(d.p, p))
	if hold == 0: return near
	prog[k] = prog[k] + dt / hold if near else maxf(0, prog[k] - dt / hold); return prog[k] >= 1
func _check(q: Dictionary, k: int, dt: float, fly: bool) -> bool:
	var d := g.drone; var tag := tag_of(q)
	match q.kind:
		"destroy": var n := tally(tag); return n.total > 0 and n.left <= int(q.get("leave", 0)) and not units(tag).any(func(x: Object) -> bool: return x.falling)
		"arrive":
			if q.has("at"):
				var r: float = q.get("r", 25); var m := men(tag).filter(func(s: Object) -> bool: return not gone(s)); var ride := g.units.filter(func(u: Object) -> bool: return u.riders != null and tag_of(u.riders) == tag and not u.out and u.troops > 0); var at := PackedFloat64Array([q.at[0], 0, q.at[1]])
				if ride.any(func(u: Object) -> bool: return flat(u.pos, at) > r): return false
				return m.size() + ride.size() > 0 and m.filter(func(s: Object) -> bool: return flat(s.pos, at) > r).size() <= int(q.get("leave", 0))
			var u := units(tag).filter(func(x: Object) -> bool: return not x.out); return u.size() > 0 and u.all(func(x: Object) -> bool: return x.immobile or (x.arrived and (not x.def.has("takes") or not x.def.takes.has("fetch") or fetched.has(x))) or held.has(x)) # one that cannot move is left where it is, or this would never end
		"board": return units(tag).any(func(u: Object) -> bool: return u.riders != null and not u.loading)
		"find":
			var c: Object = null; var best := 1e18
			for u in units(tag):
				if u.real and u.out: return true
				var l := flat(u.pos, d.p)
				if not u.out and not scanned.has(u) and l < best: best = l; c = u
			if c == null: return false
			var m: PackedFloat64Array = c.centre
			if not _look(PackedFloat64Array([m[0], m[1] + 1.5, m[2]]), q.get("r", 40), q.get("hold", 2), k, dt, fly): return false
			prog[k] = 0; scanned[c] = true
			if not c.real: var no: Variant = q.get("decoy"); say(no if no != null else book.decoy); g.snd.beep(600, 0.15); version += 1
			return c.real
		"scan": return _look(_at(q), q.get("r", 45), q.get("hold", 0), k, dt, fly)
		"reach": return fly and Battle.dist3(d.p, _at(q)) < q.get("r", 12)
		"land": # motors may be off by now: being down, still and in one piece is what counts
			var on: bool = g.phase == "fly" and g.reaper == null and not d.crashed and d.on_ground and d.speed() < 0.6 and g.flight_t > 1 and flat(d.p, _at(q)) < q.get("r", 3); prog[k] = prog[k] + dt / float(q.get("hold", 1)) if on else 0.0; return prog[k] >= 1
		"gates":
			if not fly or gate >= q.gates.size(): return false
			var n: Array = q.gates[gate]
			if Battle.dist3(d.p, PackedFloat64Array([n[0], g.w.ground(n[0], n[1]) + n[2], n[1]])) < q.get("r", 7): gate += 1; prog[k] = float(gate) / q.gates.size(); g.snd.beep(1300 + gate * 90, 0.07)
			return gate >= q.gates.size()
		"skill": prog[k] = g.guide.skill() if g.guide else 0.0; return prog[k] >= 1
		"demolish": var up := g.w.standing(tag); var to: float = q.get("to", 0.3); prog[k] = minf(0.99 if up > to else 1.0, (1 - up) / (1 - to)); return up <= to
	return false
## Supplies have come down at p
func landed(p: PackedFloat64Array) -> void:
	var miss := 1e9
	for k in stage.goals.size():
		var q: Dictionary = stage.goals[k]
		if q.kind != "deliver" or done[k]: continue
		var m := flat(_at(q), p)
		if m < q.get("r", 10):
			done[k] = true; version += 1; g.score += 200; g.say("Supplies on target")
			if q.get("radio"): say(q.radio)
			return
		miss = minf(miss, m)
	if miss < 1e9: g.say("Supplies missed by %d m" % floori(miss + 0.5), true)
## No drones left, but nothing more to do than wait for friends who are out of danger
func _safe() -> bool:
	for k in stage.goals.size():
		if not done[k] and not stage.goals[k].kind in ["arrive", "protect", "board"]: return false
	return not g.units.any(func(u: Object) -> bool: return u.def.has("ambush") and not u.out and not u.held)
func goal_text(k: int) -> String:
	var q: Dictionary = stage.goals[k]
	if done[k]: return q.text
	if q.kind == "gates": return "%s %d/%d" % [q.text, gate, q.gates.size()]
	if q.kind == "protect": var c := tally(tag_of(q)); return "%s %d/%d" % [q.text, c.left, c.total]
	if prog[k] > 0: return "%s %d%%" % [q.text, floori(prog[k] * 100 + 0.5)]
	if q.kind == "destroy":
		var n := tally(tag_of(q))
		if n.total > 1: return "%s %d/%d" % [q.text, n.total - n.left, n.total]
	return q.text
## Where to look: {p, n, r} and friend, spot, hurt, group, hot
func marks() -> Array:
	var o := []; var goals: Array = stage.goals; var foes := {}
	for k in goals.size():
		if done[k]: continue
		var q: Dictionary = goals[k]; var tag := tag_of(q); var name: String = q.get("mark", "")
		match q.kind:
			"destroy":
				for u in units(tag):
					if not u.out and not away(u): o.append(_mark(u))
				for s in men(tag):
					if not gone(s): o.append({"p": s.chest, "n": "", "r": 0.8}); foes[s] = true
			"find":
				for u in units(tag):
					if not u.out and not scanned.has(u): o.append({"p": u.centre, "n": "Check", "r": u.model.radius})
			"gates":
				for e in 2:
					if gate + e < q.gates.size(): var n: Array = q.gates[gate + e]; o.append({"p": PackedFloat64Array([n[0], g.w.ground(n[0], n[1]) + n[2], n[1]]), "n": "" if e else "Gate %d" % (gate + 1), "r": 2.5 if e else q.get("r", 7), "spot": true})
			"demolish":
				for b in book.maps[g.w.id].buildings:
					if b.get("tag", "") == tag: o.append({"p": PackedFloat64Array([b.x, g.w.ground(b.x, b.z) + float(b.get("h", 5)) / 2, b.z]), "n": name, "r": maxf(b.get("w", 8), b.get("d", 8)) / 2, "spot": true})
			"arrive":
				if q.has("at"): o.append({"p": _at(q, false), "n": name, "r": 8.0, "spot": true, "friend": true})
			"scan", "deliver", "reach", "land": o.append({"p": _at(q), "n": name, "r": 8.0 if q.kind == "scan" else float(q.get("r", 3 if q.kind == "land" else 10)), "spot": true, "friend": q.kind == "deliver"})
	var ours := []
	for u in g.units:
		if friend(u.def) and not u.out: o.append(_mark(u))
	for s in g.squad:
		if friend(s.squad) and s.alive: o.append({"p": s.chest, "n": "", "r": 0.8, "friend": true, "hurt": s.down})
		if friend(s.squad) and not s.out and s.ride == null: ours.append(s)
	_groups(o, ours, "OURS", true); _groups(o, foes.keys(), "ENEMY", false); return o
func _mark(u: Object) -> Dictionary: return {"p": u.centre, "n": u.name, "r": u.model.radius, "friend": friend(u.def)}
func _groups(o: Array, list: Array, n: String, own: bool) -> void:
	for b: Array in bunches(list, 30 if own else 20):
		var x := 0.0; var y := -1e9; var z := 0.0; var hot := 0
		for s in b: x += s.pos[0]; z += s.pos[2]; y = maxf(y, s.pos[1]); hot += 1 if s.supp > 0.35 else 0
		o.append({"p": PackedFloat64Array([x / b.size(), y + 1.8, z / b.size()]), "n": "%s %d" % [n, b.size()], "r": 4.0, "group": true, "friend": own, "hot": own and hot * 3 >= b.size()})
