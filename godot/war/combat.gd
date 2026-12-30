class_name Combat
extends RefCounted
## Who shoots at whom. Both sides look for each other, take cover, fire, pull their wounded back and give up.
## The rules are plain functions at the top, so they can be tested without a picture; the rest applies them.

# ---------------------------------------------------------------- rules

## Chance of noticing somebody in one look. `off` is the angle from where the watcher faces.
static func notice(dist: float, off: float, vehicle := false, firing := false, moving := false, low := false, alert := false) -> float:
	if dist < 7: return 1.0 # footsteps
	var far := 260.0 if vehicle else 125.0
	if firing: far *= 1.7
	if moving: far *= 1.25
	if low: far *= 0.55
	if alert: far *= 1.35
	far *= 1.0 if off < 1 else 0.6 if off < 1.9 else 0.45 if firing else 0.14
	return 0.0 if dist > far else clampf(1.25 * (1 - dist / far) + 0.12, 0, 1)
## Chance that one rifle round finds a man. `guard` is how much of him shows: 1 in the open, less behind cover.
static func rifle_hit(dist: float, guard: float, running := false, prone := false, supp := 0.0, moving := false, marksman := false) -> float:
	var q := dist / (120.0 if marksman else 45.0)
	return ((0.16 if marksman else 0.05) / (1 + q * q) + 0.3 * exp(-dist / 7)) * guard * (0.55 if running else 1.0) * (0.5 if prone else 1.0) * (1 - 0.75 * clampf(supp, 0, 1)) * (0.25 if moving else 1.0)
## Chance that a rocket aimed by eye, or a tank shell, hits a vehicle.
static func shell_hit(kind: String, dist: float, moving := false) -> float: return clampf((0.86 - dist / 620 if kind == "shell" else 0.8 - dist / 260) * (0.7 if moving else 1.0), 0.06, 0.9)
const LIGHT := {"cannon": 0.035, "heavy": 0.045, "mg": 0.004, "rifle": 0.0015}
## What a hit does to a vehicle, 1 being all of it. `along`: 1 from straight behind, -1 from straight ahead. The numbers are smaller than for the player's weapons, who is meant to decide the battle.
static func vehicle_hit(fire: String, kind: String, along_: float) -> float:
	var tank := kind == "tank"
	if kind == "ammo" or kind == "fueltank": return 0.0
	if fire == "shell": return (0.24 if along_ < -0.55 else 0.65 if along_ > 0.55 else 0.48) if tank else 0.9 if kind == "carrier" else 0.55
	if fire == "rocket": return (0.12 if along_ < -0.55 else 0.5 if along_ > 0.55 else 0.34) if tank else 0.9 if kind == "carrier" else 0.45 if kind == "apc" else 0.5
	if tank or kind == "howitzer": return 0.0
	if kind == "apc" or kind == "carrier": return 0.014 if fire == "cannon" else 0.004 if fire == "heavy" else 0.0
	return LIGHT[fire]
const WORTH := {"tank": 1.0, "carrier": 0.85, "apc": 0.8, "flak": 0.8, "rockets": 0.75, "heli": 0.7, "howitzer": 0.6, "truck": 0.5, "jammer": 0.4}
## One thing a vehicle might shoot at. danger: it is aiming back, or carries a launcher.
class Candidate:
	var kind: String; var dist: float; var danger: bool; var seen: bool; var current: bool; var air: bool
	func _init(k: String, d: float, s: bool, dng := false, cur := false, a := false) -> void: kind = k; dist = d; seen = s; danger = dng; current = cur; air = a
## Which of these a vehicle should shoot at, or -1. Armour first for a tank, thin skins and men for machine guns, aircraft for flak.
static func choose_target(kind: String, list: Array[Candidate], reach: float) -> int:
	var best := -1; var top := 0.0
	for i in list.size():
		var c := list[i]
		if not c.seen or c.dist > reach: continue
		var v: float = 0.3 if c.kind == "man" else WORTH.get(c.kind, 0.0)
		if v == 0.0: continue
		if kind == "apc" or kind == "carrier" or kind == "flak":
			if c.kind == "tank" or c.kind == "howitzer": v = 0.05
			elif c.kind == "man": v = 0.55
		if kind == "flak" and c.air: v = 2.0
		if kind != "flak" and c.air: v *= 0.3
		v *= 1.25 - 0.75 * c.dist / reach
		if c.danger: v *= 1.4
		if c.current: v *= 1.3
		if v > top: top = v; best = i
	return best
## Whether a squad keeps its nerve: "hold" or "break". Men without a launcher do not stand up to armour close by. leader: somebody is still giving orders.
static func morale(start: int, up: int, armour: float, launchers: int, support := false, leader := false) -> String:
	if up <= 0: return "hold"
	if start >= 3 and float(up) / start < (0.28 if leader else 0.4): return "break"
	if armour < 45 and not launchers and not support: return "break"
	return "hold"
class Mate:
	var x: float; var z: float; var out: bool; var supp: float; var busy: bool; var type: String
	func _init(px: float, pz: float, o: bool, s: float, b: bool, t := "") -> void: x = px; z = pz; out = o; supp = s; busy = b; type = t
## Who runs out for a wounded man: the medic if he can, or the nearest who is free and not pinned, as long as somebody is left to cover him. -1 for nobody.
static func pick_rescuer(ax: float, az: float, mates: Array[Mate], fighting: bool) -> int:
	var free := 0
	for m in mates:
		if not m.out and not m.busy: free += 1
	if free < (2 if fighting else 1): return -1
	var best := -1; var d := 45.0
	for i in mates.size():
		var m := mates[i]
		if m.out or m.busy or m.supp > 0.55: continue
		var q := _hyp(m.x - ax, m.z - az) + (12 if m.type == "at" or m.type == "gunner" else -25 if m.type == "medic" else 0)
		if q < d: d = q; best = i
	return best
## Whether a man is in the cover he was sent to, or at the corner of it he fires from.
static func at_spot(p: PackedFloat64Array, s: Spot) -> bool: return _hyp(p[0] - s.at[0], p[2] - s.at[1]) < 1.2 or _hyp(p[0] - s.out[0], p[2] - s.out[1]) < 1.2
## Metres within which a man drops what he is doing and fights whoever is in front of him, and within which he goes for him with a knife
const CLOSE := 20.0
const KNIFE := 6.0
## Chance in a second that he draws a knife instead of shooting: only right up close, and gladly with an empty magazine.
static func draws_knife(dist: float, empty: bool) -> float: return 0.0 if dist > KNIFE else 3.0 if dist < 2.2 else 2.5 if empty else 0.35
## Chance that a stab gets through. From behind there is hardly a defence, and a man already on the ground has little.
static func stab_hit(behind: bool, low: bool) -> float: return 0.92 if behind else 0.8 if low else 0.58
## Half a squad runs while the other half shoots, then they swap.
static func bounding(i: int, phase: int) -> bool: return (i + phase) % 2 == 0
## Whether a vehicle that has just been put out of action counts for the player: once, and only when it was his doing. by: "you", "ours", "theirs", or "" for nobody.
static func credited(by: String, out: bool, counted: bool) -> bool: return out and not counted and by == "you"
## How far the point where flak bursts is from the drone: it was aimed where a steady flyer would be by now.
static func flak_miss(at: PackedFloat64Array, aimed: PackedFloat64Array) -> float: return dist3(at, aimed)
## How close a round has to pass to hurt the drone. Hard turning, in m/s of speed changed a second, throws the gunner off.
static func flak_reach(shell: bool, turning: float) -> float: return (0.85 if shell else 0.4) / (1 + (turning / 14) * (turning / 14))
## Where something will be after t seconds if it does not turn.
static func lead(p: PackedFloat64Array, v: PackedFloat64Array, t: float) -> PackedFloat64Array: return PackedFloat64Array([p[0] + v[0] * t, p[1] + v[1] * t, p[2] + v[2] * t])
## Metres at which a flak crew can find a small drone at all
static func flak_sight(dark: bool) -> float: return 220.0 if dark else 300.0
## Seconds a flak crew needs to find a drone in plain view: long far away, longer in the dark or behind their backs, and short once they have been shooting at it.
static func flak_spot(dist: float, dark: bool, behind: bool, roused: bool) -> float: return (0.7 + 3.3 * pow(dist / 300, 1.4)) * (1.6 if dark else 1.0) * (1.8 if behind else 1.0) * (0.4 if roused else 1.0)
## How widely flak strays round the point it is aimed at, in metres: by distance, wild for the first second or two, and never perfect against something this small.
static func flak_stray(dist: float, tracking: float, dark: bool) -> float: return (dist * 0.018 + 3 + 5 * exp(-tracking / 1.2)) * (1.25 if dark else 1.0)
## The same for the machine gun on a carrier. Its rounds have to touch the drone, so it is dangerous close up and to anyone who flies at it for long.
static func gun_stray(dist: float, tracking: float) -> float: return dist * 0.022 + 0.8 + 4 * exp(-tracking / 1.5)
## Chance that one burst of flak finds the Reaper, which cannot dodge like a drone but can bank away.
static func reaper_hit(dist: float, bank: float) -> float: return 0.42 * clampf(1.35 - dist / 1500, 0, 1) * (0.35 if absf(bank) > 0.6 else 1.0)
const HEFT := {"tank": 9.0, "apc": 5.0, "carrier": 5.0, "flak": 3.0}
## What somebody is worth in a fight, one rifleman being 1. Anyone being shot at hard is worth half; armour counts for less against people who brought launchers.
static func weight(kind: String, type := "", supp := 0.0, launchers := 0) -> float:
	if kind != "man": var v: float = HEFT.get(kind, 0.0); return v * 0.55 if launchers else v
	return (1.7 if type == "gunner" else 1.2 if type == "at" or type == "marksman" else 0.3 if type == "crew" else 0.6 if type == "medic" else 1.0) * (0.5 if supp > 0.7 else 1.0)
## What a sensible leader does next, knowing the whole fight round him: "hold", "push", "flank", "back" or "help". us and them: what both sides are worth here, vehicles and neighbours included.
## room: metres he may still go forward. stale: seconds the fight has stood still. lost: men down in the last quarter minute. busy: a squad beside this one is on the move, so this one covers it.
## need: metres to people or a vehicle the mission depends on, when the enemy is close to them; -1 when there are none.
static func plan(men: int, us: float, them: float, dist: float, supp: float, room: float, stale: float, lost: int, orders := false, armour := false, busy_ := false, need := -1.0) -> String:
	var odds := us / maxf(0.6, them)
	if need > 22 and supp < 0.7: return "help"
	if need < 0 and them and dist > 20 and dist < 80 and (odds < 0.45 or (odds < 0.9 and (supp > 0.7 or lost > 1))): return "back" # any nearer than 20 and turning your back is worse
	if supp > 0.55 or armour or busy_: return "hold"
	if men >= 4 and them and stale > 18 and odds >= 1 and dist > 18 and dist < 110 and (room > 8 or orders): return "flank"
	return "push" if not orders and room > 8 and dist > 26 and (odds >= 1.4 if them else stale > 14) else "hold"
## Whether a grenade is worth it: he is behind something or there are several of them, it can be reached, and none of ours is close to where it lands.
static func worth_grenade(dist: float, hidden: bool, bunch: int, own: float) -> bool: return dist > 9 and dist < 34 and own > 9 and (hidden or bunch > 1)
## The throw that brings it there in T seconds
static func lob(a: PackedFloat64Array, b: PackedFloat64Array, T: float) -> PackedFloat64Array: return PackedFloat64Array([(b[0] - a[0]) / T, (b[1] - a[1]) / T + 4.9 * T, (b[2] - a[2]) / T])

# ---------------------------------------------------------------- the battle

static func _hyp(x: float, z: float) -> float: return sqrt(x * x + z * z)
static func flat(a: PackedFloat64Array, b: PackedFloat64Array) -> float: var x := a[0] - b[0]; var z := a[2] - b[2]; return sqrt(x * x + z * z)
static func dist3(a: PackedFloat64Array, b: PackedFloat64Array) -> float: var x := a[0] - b[0]; var y := a[1] - b[1]; var z := a[2] - b[2]; return sqrt(x * x + y * y + z * z)
static func _p2(a: Variant) -> PackedFloat64Array: return PackedFloat64Array([a[0], a[1]])
## Something on either side: a Soldier or a Unit. All of either's names used here are the same.
static func _aim_of(t: Variant) -> PackedFloat64Array: return t.chest if t is Soldier else t.centre
## A place to fight from: crouched at `at` nothing gets through, and from `out` he can fire. `guard`: share of him that shows while he fires.
class Spot:
	var at: PackedFloat64Array; var out: PackedFloat64Array; var hide: String; var fire: String; var guard: float
	func _init(a: PackedFloat64Array, o: PackedFloat64Array, h: String, f: String, g: float) -> void: at = a; out = o; hide = h; fire = f; guard = g
class Contact:
	var t: float; var p: PackedFloat64Array
	func _init(when: float, where: PackedFloat64Array) -> void: t = when; p = where
## The men who came as one squad, and what they know.
class Team:
	var ours: bool; var men: Array[Soldier] = []; var start := 0
	## Who they know about: a Soldier or Unit, and where and when he was last seen
	var contacts := {}
	## Last time anyone saw or heard the enemy
	var last := -99.0
	var heard: Variant = null; var mode := "hold"; var until := 0.0; var phase := 0; var phase_t := 0.0; var next := 0.0
	## Middle of the men still up
	var at: PackedFloat64Array
	var home: PackedFloat64Array
	## Lying in ambush
	var quiet := false
	## What they are trying now, since when, where that is, and what the flankers head for
	var plan := "hold"
	var plan_t := -99.0
	var aim: Variant = null
	var side: Variant = null
	## Last time the fight moved on
	var moved := -99.0
	## When men went down
	var falls: Array[float] = []
	var nade_t := -99.0
	func _init(is_ours: bool, x: float, z: float) -> void: ours = is_ours; at = PackedFloat64Array([x, z]); home = PackedFloat64Array([x, z])
	var up: int:
		get:
			var n := 0
			for m in men:
				if not m.out: n += 1
			return n
	## The first man still up
	func first() -> Soldier:
		for m in men:
			if not m.out: return m
		return null
	func forget() -> void: plan = "hold"; aim = null; side = null
	## Rough middle of where the enemy is, the nearest counting most. Null when nobody knows.
	func threat(now_: float) -> Variant:
		var x := 0.0; var y := 0.0; var z := 0.0; var s := 0.0
		for t: Variant in contacts:
			var c: Contact = contacts[t]
			if t.out or now_ - c.t > 25: continue
			var dx := c.p[0] - at[0]; var dz := c.p[2] - at[1]; var l := 20 + sqrt(dx * dx + dz * dz); var k := 1 / (l * l); x += c.p[0] * k; y += c.p[1] * k; z += c.p[2] * k; s += k
		if s: return PackedFloat64Array([x / s, y / s, z / s])
		return heard if now_ - last < 15 else null
## What a vehicle's gunner is up to. big: seconds to the next main gun shot. gap: seconds to the next round. since: when the target was last in sight. target: a Soldier, a Unit, "drone", "reaper" or null.
class Gun:
	var t := -99.0; var burst := 0; var big := 0.0; var gap := 0.0; var next := 0.0; var target: Variant = null; var since := 0.0; var sprung := 0.0; var at: Variant = null; var off := 9.0; var hit_t := -99.0; var from: Variant = null
	## Flak: how nearly it has found the drone, 0 to 1, when it last looked, and when it found it and lost it
	var heed := 0.0; var looked := 0.0; var found := 0.0; var lost := -99.0
	## Squads made of those who climbed out, and how many did
	var fight: Variant = null; var crew: Variant = null; var freed := 0
## A shell, rocket ("rocket") or salvo rocket ("arty") on its way. past: it flies on past what it was aimed at, and out of sight if nothing stops it.
class Shell:
	var fire: String; var p: PackedFloat64Array; var a: PackedFloat64Array; var b: PackedFloat64Array; var t := 0.0; var T := 0.0; var to: Variant = null; var by: String; var from: PackedFloat64Array; var high := 0.0; var smoke := 0.0; var mesh: Node3D = null; var past := false
class Nade:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var t := 0.0; var by: String; var mesh: Node3D; var down := false
## A flak burst to come. kind: "drone", "round", "show" or "hit".
class Puff:
	var t: float; var at: PackedFloat64Array; var kind: String
	func _init(when: float, where: PackedFloat64Array, k: String) -> void: t = when; at = where; kind = k
## Two men with knives. t: seconds since they came together, or since the last thrust
class Duel:
	var a: Soldier; var b: Soldier; var t := 0.0; var met := false; var done := false; var since: float; var behind: bool
## Machine-gun and cannon habits: rounds a second, rounds in a burst, seconds between bursts, reach, spread in radians
const AUTO := {"carrier": {"rate": 8.0, "burst": 10, "rest": 1.7, "reach": 300.0, "spread": 0.01, "fire": "heavy"}, "tank": {"rate": 11.0, "burst": 9, "rest": 2.8, "reach": 240.0, "spread": 0.013, "fire": "mg"}, "apc": {"rate": 9.0, "burst": 9, "rest": 1.9, "reach": 280.0, "spread": 0.011, "fire": "heavy"}, "flak": {"rate": 15.0, "burst": 24, "rest": 1.7, "reach": 420.0, "spread": 0.012, "fire": "cannon"}}
const MAIN := {"tank": {"reload": 8.0, "reach": 430.0}, "howitzer": {"reload": 11.0, "reach": 520.0}}
const SALVO := 24
const BIG := {"rifle": 1.0, "mg": 1.1, "heavy": 1.6, "cannon": 2.2}
const FEAR := {"rifle": 0.085, "mg": 0.08, "heavy": 0.13, "cannon": 0.22}

## Tells the drivers who is on foot out there: Unit.watch_for. Tests without vehicles leave it out.
static var watch := Callable()
var g: Variant
var w: BakedMap
var teams: Array[Team] = []
## Who fell when and to whom, for tuning
var log_: Array[String] = []
## Everybody who ever climbed out of a vehicle
var freed := 0
## The other side has been told to stop
var over := false
var _guns := {}
var _shells: Array[Shell] = []
var _puffs: Array[Puff] = []
var _nades: Array[Nade] = []
var _duels: Array[Duel] = []
var _r := Rand.Rng.new(777)
var _turn_s := 0
var _looks := 0
var _hunts := 0
var _counted := {}
var _blame := {}
var _quits := {}
var _warned := -99.0
var _warn_t := -99.0
var _flak_t := -9.0
## How hard the drone has been turning lately, and its speed a moment ago
var _jink := 0.0
var _last_v := PackedFloat64Array([0, 0, 0])
var _rocket: Mesh = null
var _pine: Mesh = null
var _olive: Material = null
var _ours: Array = []
var _theirs: Array = []
## What each side knows between them: everybody any of them has seen lately, passed on by radio
var _known_ours := {}
var _known_theirs := {}
var _told_at := -99.0
## Men walking round something: {soldier: [next corner, the corners after it]}
var _trails := {}

func _init(game: Variant) -> void: g = game; w = g.w
var now: float:
	get: return g.time
## Practice and flying maps have nobody to fight.
func _on() -> bool: return not g.mission.get("practice", false)
## How deadly hits on this side are
func _heat(ours: bool) -> float: return g.mission.get("heat", 1.0) * (0.8 * g.mission.get("frail", 1.0) if ours else 0.6)
## The same for vehicles. Our guns wear theirs down slowly: finishing them is the player's work.
func _toll(ours: bool) -> float: return g.mission.get("heat", 1.0) * (0.72 if ours else 0.3)
## Whether this soldier has something to do; if not he strolls about.
func busy(s: Soldier) -> bool:
	var t := s.team
	if not t: return false
	var n: float = g.time; return s.duel != null or s.post != null or s.fled > n or s.patient != null or n - t.last < 14 or t.quiet or t.mode == "break" or (true if s.squad.get("attack") else false)
func _note(what: String) -> void: log_.append("%d %s" % [floori(now + 0.5), what])
static func _side(ours: bool) -> String: return "our" if ours else "their"

# ------------------------------------------------------------ joining up
func _enrol(s: Soldier) -> void:
	var t: Team = null; var job: String = s.kit.type
	for x in teams:
		if x.men.size() and is_same(x.men[0].squad, s.squad): t = x; break
	if not t: t = Team.new(s.ours, s.squad.x, s.squad.z); teams.append(t)
	t.men.append(s); t.start += 1; s.team = t; s.born = now
	if job == "at": s.arm(4 if s.kit.load == "heavy" else 3)
	s.mag = _clip(s); s.next = now + _r.next() * 0.3; s.grenades = 0 if job == "crew" or job == "medic" else 2 if job == "rifle" or job == "leader" else 1
## Rounds before he has to reload
func _clip(s: Soldier) -> int: return 100 if s.kit.type == "gunner" else 10 if s.kit.type == "marksman" else 30
## People climbing out of a vehicle: a frightened crew ("crew"), or troops ready to fight ("troops", or "hurt" from a wreck).
func _bail(u: Variant, n: int, ways: Array, who: String) -> void:
	var G := _gun(u); var room: int = 84 - g.squad.size(); freed += n; n = mini(n, room)
	if n <= 0: return
	var troops := n if who != "crew" else maxi(0, n - 3); var from: Variant = u.threat if u.threat else G.from; var s := sin(u.yaw); var c := cos(u.yaw); var fly: Variant = u.def.get("fly")
	var away: float = atan2(u.pos[0] - from[0], u.pos[2] - from[2]) if from else u.yaw - PI / 2 if fly else u.yaw # straight out of its side door
	# Everyone out of one vehicle belongs together, however many climb out at a time
	if troops:
		if G.fight == null: G.fight = u.riders if u.riders != null else _squad_of(u, fly.get("drops") if fly else null)
		_walk_on(u, G)
	if n > troops and G.crew == null: G.crew = _squad_of(u, fly.get("drops") if fly else null, false); G.crew.erase("attack"); G.crew.mix = ["crew"]; G.crew.n = 3
	for i in n:
		var armed := i < troops; var k := G.freed; G.freed += 1; var side: int = (-1 if (from[0] - u.pos[0]) * c - (from[2] - u.pos[2]) * s > 0 else 1) if from and not armed else 1 if k % 2 else -1; var back := 2.6 + (i >> 1) * 0.9 if armed else -1.6 + i * 1.1
		var e: Variant = ways[i] if i < ways.size() else null; var x: float = e.p[0] if e else u.pos[0] + c * side * 2.1 + s * back; var z: float = e.p[2] if e else u.pos[2] - s * side * 2.1 + c * back
		var m := Soldier.new(w, G.fight if armed else G.crew, _r.next, [x, z], true); m.yaw = e.yaw if e else atan2(x - u.pos[0], z - u.pos[2]) + PI
		if not armed and _r.next() < 0.6: m.disarm()
		g.squad.append(m); _enrol(m)
		if m.team.men.size() == 1: m.team.at = PackedFloat64Array([x, z]); m.team.home = PackedFloat64Array([x, z])
		m.next = now + 0.3 + i * 0.12; m.pace = "run"
		if from: m.team.heard = from.duplicate(); m.team.last = now
		if armed:
			var q := away + PI / 2; var v := ((k % 8) - 3.5) * 3.4; var b := 15 if fly else 5 if from else 7; m.goal = PackedFloat64Array([u.pos[0] + sin(q) * v + sin(away) * b, u.pos[2] + cos(q) * v + cos(away) * b]); m.searched = now - 2
			if who == "hurt" and i < n - 3 and _r.next() < 0.6: fall(m, from if from else u.pos, "theirs", 1)
		else:
			m.fled = now + 14 + _r.next() * 8; var q := away + (_r.next() - 0.5) * 1.1; var d := 26 + _r.next() * 16; m.goal = PackedFloat64Array([u.pos[0] + sin(q) * d, u.pos[2] + cos(q) * d])
		if over and not u.ours: m.yield_up(); var q := _r.next() * 6.283; var d := 4 + _r.next() * 4; m.goal = PackedFloat64Array([u.pos[0] + sin(q) * d, u.pos[2] + cos(q) * d])
## A squad made of those out of this vehicle. taken: men on their way to someone else keep that name.
func _squad_of(u: Variant, tag: Variant, taken := true) -> Dictionary:
	var q := {"x": u.pos[0], "z": u.pos[2], "r": 8, "n": 8, "friend": u.def.get("friend", false)}; var takes: Variant = u.def.get("takes")
	if u.def.get("attack") != null: q.attack = u.def.attack
	if tag == null and taken and takes: tag = takes.get("tag")
	if tag != null: q.tag = tag
	return q
## Word gets round: nobody fires from here on. Theirs pull up, climb out and sit down, one after another; ours lower their weapons.
func truce() -> void:
	if over: return
	over = true
	for q in _duels: q.a.duel = null; q.b.duel = null
	_duels.clear()
	for n in _nades: _gone(n.mesh)
	_nades.clear()
	for t in teams:
		t.contacts.clear(); t.heard = null; t.last = -99.0; t.falls.clear(); t.mode = "hold"; t.forget()
		for m in t.men:
			if m.out or m.ride: continue
			m.target = null; m.aim_at = null; m.toss = null; m.spot = null; m.exposed = false; m.tube_t = 0.0; m.burst = 0; m.body.tube = false; m.kit.round.visible = false
			if not m.patient: m.goal = null
	for u: Variant in _guns: var G: Gun = _guns[u]; G.target = null; G.from = null; G.at = null; G.burst = 0; u.threat = null
func _due(k: Variant, a: float, b: float) -> bool:
	if not _quits.has(k): _quits[k] = now + a + _r.next() * b
	return now >= _quits[k]
func _stopping() -> void:
	for u: Variant in g.units:
		if u.ours or u.out or u.falling or u.def.get("fly"): continue
		u.held = true
		if u.speed < 0.4 and _due(u, 0.8, 4): _counted[u] = true; u.bail()
	for s: Soldier in g.squad.duplicate():
		if not s.ours and not s.out and not s.yielded and not (s.ride and not s.ride.u.out) and _due(s, 0.3, 3): s.yield_up()
## Those in a vehicle that has been caught step out with empty hands. It stays where it is.
func hand_over(u: Variant, tag: String) -> void:
	var q := {"x": u.pos[0], "z": u.pos[2], "r": 3, "n": 2, "tag": tag, "mix": ["leader", "crew"]}; var s := sin(u.yaw); var c := cos(u.yaw)
	for k: int in [1, -1]: var m := Soldier.new(w, q, _r.next, [u.pos[0] + c * 2.6 * k, u.pos[2] - s * 2.6 * k], true); m.disarm(); m.yield_up(); g.squad.append(m); _enrol(m)
	u.crew = 0; u.troops = 0
## Put on foot before the ride was over: they go on to where it was heading.
func _walk_on(u: Variant, G: Gun) -> void:
	if u.ours and not u.arrived and u.bound and G.fight != null and not G.fight.get("attack"): G.fight.attack = _p2(u.bound)
## Some of the troops ride on the roof until the shooting starts.
func _mount(u: Variant) -> void:
	var seats: Variant = u.model.seats; var n := mini(mini(seats.size() if seats else 0, 3), maxi(0, u.troops - 2))
	if not n: return
	var G := _gun(u)
	if G.fight == null: G.fight = _squad_of(u, null)
	for i in n: var m := Soldier.new(w, G.fight, _r.next, [u.pos[0], u.pos[2]], true); m.ride = {"u": u, "i": i}; m.root.visible = u.group.visible; g.squad.append(m); _enrol(m)
	u.troops -= n; u.crew -= n
## Time to get off: shots, trouble, or the end of the ride.
func _dismount(s: Soldier) -> void:
	var u: Variant = s.ride.u
	if u.passing: return
	var G := _gun(u)
	if not u.out and not u.threat and not u.falling and u.hp >= 1 and s.supp < 0.1 and now - s.team.last > 6 and not u.arrived and not G.freed > 0: return
	if u.speed > 5 and not u.out: return
	s.jump(); _walk_on(u, G); s.team.home = s.team.at.duplicate(); var from: Variant = u.threat if u.threat else G.from; var a: float = atan2(u.pos[0] - from[0], u.pos[2] - from[2]) if from else u.yaw
	var gx: float = u.pos[0] + sin(a) * 6 + (_r.next() - 0.5) * 9; s.goal = PackedFloat64Array([gx, u.pos[2] + cos(a) * 6 + (_r.next() - 0.5) * 9]); s.pace = "run"
	if from: s.team.heard = from.duplicate(); s.team.last = now
## A loud noise at p: those within `loud` metres turn towards it. `ours` tells whose it was, if anybody's: nobody jumps at his own side's guns.
func noise(p: PackedFloat64Array, loud: float, ours: Variant = null) -> void:
	if over: return
	var n := now; var x := p[0]; var z := p[2]
	for t in teams:
		if ours != null and t.ours == ours: continue
		var dx := x - t.at[0]; var dz := z - t.at[1]
		if sqrt(dx * dx + dz * dz) > loud: continue
		if n - t.last > 10: t.heard = PackedFloat64Array([x, p[1], z])
		t.last = maxf(t.last, n - 4)

# ------------------------------------------------------------ credit
## Every hit on a vehicle passes through here, so it is known whose doing it was when it stops.
func hurt(u: Variant, by: String, from: Variant = null) -> void:
	_blame[u] = by
	if from != null: var G := _gun(u); G.from = PackedFloat64Array([from[0], from[1], from[2]]); G.hit_t = now; u.threat = G.from
func by_of(u: Variant) -> String: return _blame.get(u, "you")
## Whether this loss is the player's to score. Asked once per vehicle.
func settle(u: Variant) -> bool:
	var mine := credited(_blame.get(u, ""), u.out, _counted.has(u))
	if u.out: _counted[u] = true
	return mine

# ------------------------------------------------------------ sight
## Their colonel rides in one of our vehicles, and it is in or near the line of fire: his own side will not risk a shell.
func _risky(ours: bool, a: PackedFloat64Array, b: PackedFloat64Array) -> bool:
	if ours: return false
	for u: Variant in g.units:
		if not u.hostage or u.out: continue
		var x := b[0] - a[0]; var z := b[2] - a[2]; var q := x * x + z * z; var k := clampf(((u.pos[0] - a[0]) * x + (u.pos[2] - a[2]) * z) / (q if q else 1.0), 0, 1)
		if _hyp(a[0] + x * k - u.pos[0], a[2] + z * k - u.pos[2]) < 16: return true
	return false
func _clear(a: PackedFloat64Array, b: PackedFloat64Array, ignore: Variant = null) -> bool:
	_looks += 1
	if not w.sees(a, b): return false
	var L := flat(a, b)
	for x: Colliders.Box in w.dynamic:
		var dx := x.c[0] - a[0]; var dz := x.c[2] - a[2]
		if sqrt(dx * dx + dz * dz) > L + x.r or is_same(x.ref, ignore): continue
		var t := Colliders.ray_box(x, a, b)
		if t > 0.02 and t < 0.97: return false
	return true
func _foes(ours: bool) -> Array: return _theirs if ours else _ours
func _sort() -> void:
	_ours.clear(); _theirs.clear()
	if over: return
	for u: Variant in g.units:
		if not u.out and not u.held and not u.falling and not (u.def.get("fly") and u.arrived) and not u.hostage and WORTH.has(u.def.kind): (_ours if u.ours else _theirs).append(u)
	for s: Soldier in g.squad:
		if not s.out and not s.yielded: (_ours if s.ours else _theirs).append(s)

# ------------------------------------------------------------ cover
## A spot that might do, and how good it is: the lower k the better
class Found:
	var s: Spot; var k: float; var box: bool; var i: int
	static func before(a: Found, b: Found) -> bool: return a.k < b.k or (a.k == b.k and a.i < b.i)
## How crowded a place is, 99 for taken
func _taken(s: Soldier, x: float, z: float) -> int:
	var k := 0
	for m: Soldier in g.squad:
		if m == s or m.out: continue
		var dx: float; var dz: float
		if m.spot: dx = m.spot.at[0] - x; dz = m.spot.at[1] - z
		else: dx = m.pos[0] - x; dz = m.pos[2] - z
		var d := dx * dx + dz * dz
		if d >= 9: continue
		d = sqrt(d)
		if d < 1.3: return 99
		if d < 3: k += 4
	return k
static func _free(B: Array, x: float, z: float, y: float) -> bool:
	for b: Colliders.Box in B:
		if Footpath.touches(b, x, y + 0.8, z, 0.34): return false
	return true
## Half the size of a box measured along a direction
static func _ext(b: Colliders.Box, x: float, y: float, z: float) -> float: var m := b.m; var h := b.h; return h[0] * absf(m[0] * x + m[1] * y + m[2] * z) + h[1] * absf(m[3] * x + m[4] * y + m[5] * z) + h[2] * absf(m[6] * x + m[7] * y + m[8] * z)
## Somewhere within R metres that puts something solid between him and the threat.
func cover(s: Soldier, threat: PackedFloat64Array, R: float, around: Variant = null) -> Spot:
	_hunts += 1; var B: Array = []; var ox: float = around[0] if around != null else s.pos[0]; var oz: float = around[1] if around != null else s.pos[2]; var sx := s.pos[0]; var sz := s.pos[2]
	for b: Colliders.Box in w.grid.near(ox, oz, R):
		if b.what != "wire" and _hyp(b.c[0] - ox, b.c[2] - oz) < R + b.r: B.append(b)
	for b: Colliders.Box in w.dynamic:
		if _hyp(b.c[0] - ox, b.c[2] - oz) < R + b.r and not (b.ref and not b.ref.out and b.ref.speed > 0.1): B.append(b)
	var found: Array[Found] = []; var tx0 := threat[0]; var tz0 := threat[2]; var T := PackedFloat64Array([tx0, threat[1] + 1.2, tz0])
	for b: Colliders.Box in B:
		var vy := _ext(b, 0, 1, 0); var y := w.height(b.c[0], b.c[2]); var top := b.c[1] + vy - y; var low := b.c[1] - vy - y
		if top < 0.6 or low > 0.8: continue # walls stand on a footing
		var ax := b.c[0] - tx0; var az := b.c[2] - tz0; var l := _hyp(ax, az)
		if l == 0.0: l = 1.0
		ax /= l; az /= l; var deep := _ext(b, ax, 0, az); var wide := _ext(b, -az, 0, ax)
		if wide < 0.42: continue
		var tall := top > 1.3
		# Behind a wall he leans out past the end; over something low he rises
		for side: int in [-1, 1]:
			var o := side * (wide - 0.3 if tall else wide * 0.5); var x := b.c[0] + ax * (deep + 0.55) - az * o; var z := b.c[2] + az * (deep + 0.55) + ax * o; var d := _hyp(x - ox, z - oz)
			if d > R: continue
			var k := d + _hyp(x - sx, z - sz) * 0.4 + (0 if tall else 1)
			if k < 60: k += _taken(s, x, z)
			if k >= 60: continue
			var e := side if tall else 0; var f := Found.new(); f.s = Spot.new(PackedFloat64Array([x, z]), PackedFloat64Array([x - az * e, z + ax * e]), "duck", "kneel" if tall else "aim" if top > 0.95 else "kneel", 0.42 if tall else 0.38); f.k = k; f.box = true; f.i = found.size(); found.append(f)
	# Folds in the ground: shell holes, trenches, banks
	var a0 := _r.next() * 6.28
	for i in 14:
		var a := a0 + i * 2.4; var q := R * sqrt(i / 14.0) if i else 0.0; var x := ox + sin(a) * q if i else sx; var z := oz + cos(a) * q if i else sz; var y := w.height(x, z); var l := _hyp(tx0 - x, tz0 - z)
		if l == 0.0: l = 1.0
		var tx := (tx0 - x) / l; var tz := (tz0 - z) / l; var rise := 0.0; var d := 0.8
		while d < 4.2: rise = maxf(rise, w.height(x + tx * d, z + tz * d) - y); d += 0.7
		if rise < 0.3: continue
		d = _hyp(x - ox, z - oz)
		if d > R: continue
		var k := d + _hyp(x - sx, z - sz) * 0.4 + (1 if rise > 0.65 else 6)
		if k < 60: k += _taken(s, x, z)
		if k >= 60: continue
		var f := Found.new(); f.s = Spot.new(PackedFloat64Array([x, z]), PackedFloat64Array([x, z]), "duck" if rise > 0.6 else "flat", "aim" if rise > 1.15 else "kneel" if rise > 0.65 else "prone", 0.4 if rise > 0.65 else 0.6); f.k = k; f.i = found.size(); found.append(f)
	found.sort_custom(Found.before); var tries := 0
	for f in found:
		var x := f.s.at[0]; var z := f.s.at[1]; var y := w.height(x, z); var px := f.s.out[0]; var pz := f.s.out[1]; var py := w.height(px, pz)
		if absf(y - s.pos[1]) > 4 or not _free(B, x, z, y) or (px != x and not _free(B, px, pz, py)): continue
		tries += 1
		if tries > 6: break
		if f.box and _clear(PackedFloat64Array([x, y + 0.9, z]), T): continue
		if tries < 4 and not w.sees(PackedFloat64Array([px, py + Soldier.EYES[f.s.fire], pz]), T): continue
		return f.s
	return null

# ------------------------------------------------------------ each frame
func update(dt: float) -> void:
	if watch.is_valid(): watch.call(w, g.squad)
	for s: Soldier in g.squad:
		if not s.team: _enrol(s)
	for u: Variant in g.units:
		if not _guns.has(u): _gun(u); u.on_bail = _bail_of.bind(u); _mount(u)
	_watch_drone(dt); _fly(dt); _burst_puffs(dt)
	for u: Variant in g.units:
		if u.out and not _counted.has(u): g.abandoned(u, settle(u))
	if over: _stopping()
	if not _on(): return
	_sort(); _looks = 0; _hunts = 0; var n: float = now
	for t in teams:
		if n > t.next and not t.men.any(func(m: Soldier) -> bool: return m.yielded): t.next = n + 0.5 + _r.next() * 0.2; _command(t)
	_ways() # Thinking is shared out: a handful of sight checks a frame, starting where the last frame left off
	var S: Array = g.squad; var many := S.size(); var i := 0
	while i < many and _looks < 6 and _hunts < 2:
		var s: Soldier = S[(_turn_s + i) % many]; i += 1
		if n < s.next or not s.alive or s.yielded: continue
		if s.ride: _dismount(s); continue
		s.next = n + 0.22 + _r.next() * 0.12; _think(s)
	_turn_s = (_turn_s + i) % many if many else 0
	_fence(dt); _bounce(dt)
	for s: Soldier in S:
		if not s.out and not s.ride and not s.duel and not s.yielded: _act(s, dt)
	for u: Variant in g.units: _unit(u, dt)
func _bail_of(n: int, ways: Array, who: String, u: Variant) -> void: _bail(u, n, ways, who)

## Whoever has walked into a wall gets a way round it, one search a frame.
func _ways() -> void:
	# Going round and round a place he cannot quite reach: near enough is there, and from further off he looks for a way
	var n := now
	for s: Soldier in g.squad:
		if not s.goal or s.out or s.ride or s.pace == "drag": continue
		var at: PackedFloat64Array = s.goal; var dx := at[0] - s.pos[0]; var dz := at[1] - s.pos[2]; var l := sqrt(dx * dx + dz * dz)
		if l < s.near_l - 0.3 or not is_same(s.near_goal, s.goal): s.near_goal = s.goal; s.near_l = l; s.near_t = n
		elif n - s.near_t > 4:
			s.near_t = n
			if l < 2: s.goal = null; s.stuck = 0.0
			else: s.stuck = maxf(s.stuck, 0.6)
	if _trails.size():
		for s: Soldier in _trails.keys():
			var q: Array = _trails[s]; var rest: Array = q[1]
			if s.out or (s.goal and not is_same(s.goal, q[0])): _trails.erase(s)
			elif not s.goal:
				if rest.size(): q[0] = rest.pop_front(); s.goal = q[0]; s.stuck = 0.0
				else: _trails.erase(s)
	for s: Soldier in g.squad:
		if s.stuck > 0.5 and s.goal and not s.out and not s.ride and s.pace != "drag" and n - s.asked > 3:
			s.asked = n; var way := Footpath.footpath(w.grid, w.height, PackedFloat64Array([s.pos[0], s.pos[2]]), s.goal)
			if way.size(): var at: PackedFloat64Array = way.pop_front(); s.goal = at; s.stuck = 0.0; _trails[s] = [s.goal, way]
			return
func _watch_drone(dt: float) -> void:
	var v: PackedFloat64Array = g.drone.v; var o := _last_v
	if dt > 0: _jink = maxf(minf(60, dist3(v, o) / dt), _jink * exp(-dt * 1.6))
	o[0] = v[0]; o[1] = v[1]; o[2] = v[2]
## What the squad as a whole does.
func _command(t: Team) -> void:
	var x := 0.0; var z := 0.0; var n := 0; var tubes := 0; var boss := false; var T := now
	for m in t.men:
		if m.out: continue
		x += m.pos[0]; z += m.pos[2]; n += 1
		if m.rockets: tubes += 1
		if m.kit.type == "leader": boss = true
	if not n: return
	t.at = PackedFloat64Array([x / n, z / n]); var ax := t.at[0]; var az := t.at[1]
	for k: Variant in t.contacts.keys():
		if k.out or T - t.contacts[k].t > 40: t.contacts.erase(k)
	# Beside a vehicle lying in ambush nobody gives it away
	var hushed := false
	for u: Variant in g.units:
		if not u.out and not u.held and u.def.get("ambush") and u.ours == t.ours and not _gun(u).sprung and _hyp(u.pos[0] - ax, u.pos[2] - az) < 32: hushed = true; break
	t.quiet = hushed and not t.men.any(func(m: Soldier) -> bool: return m.supp > 0.4)
	var armour := 1e9
	for k: Variant in t.contacts:
		if k is Soldier: continue
		var kind: String = k.def.kind
		if (kind == "tank" or kind == "apc" or kind == "carrier") and T - t.contacts[k].t < 6: armour = minf(armour, _hyp(k.pos[0] - ax, k.pos[2] - az))
	var support := false
	if armour < 1e9:
		for u: Variant in g.units:
			if not u.out and u.ours == t.ours and (u.def.kind == "tank" or u.def.kind == "apc") and _hyp(u.pos[0] - ax, u.pos[2] - az) < 90: support = true; break
	var th: Variant = t.threat(T)
	if t.mode == "hold" and th and T > t.until and morale(t.start, n, armour, tubes, support, boss) == "break":
		t.mode = "break"; t.until = T + 26 + _r.next() * 10; var a := atan2(ax - th[0], az - th[2]); var far := 32 if t.ours else 60
		for m in t.men:
			if m.out: continue
			m.let_go(); m.spot = null; m.exposed = false; var q := a + (_r.next() - 0.5) * 0.7; var d := far * (0.8 + _r.next() * 0.4); m.goal = PackedFloat64Array([clampf(m.pos[0] + sin(q) * d, -990, 990), clampf(m.pos[2] + cos(q) * d, -990, 990)]); m.pace = "run"; m.searched = T
		_note("%s squad falls back, %d/%d left" % [_side(t.ours), n, t.start])
	elif t.mode == "break" and T > t.until: t.mode = "hold"; t.until = T + 45
	# Someone goes for the wounded
	for m in t.men:
		if not m.down or not m.alive or m.safe or m.helper or not m.down_t > 3: continue
		var mates: Array[Mate] = []
		for q in t.men: mates.append(Mate.new(q.pos[0], q.pos[2], q.out, q.supp, q.patient != null or q.fled > T or q.alert > 1.5, q.kit.type))
		var i := pick_rescuer(m.pos[0], m.pos[2], mates, T - t.last < 10)
		if i >= 0: var h := t.men[i]; h.patient = m; m.helper = h; h.aid = 0; h.spot = null; h.goal = null; h.target = null; h.aim_at = null; h.exposed = false; h.stance = "duck"; h.next = 0.0
	_scheme(t, n, armour < 45 and not support and not tubes)
	if T > t.phase_t and (_goal_of(t, t.first()) or t.plan != "hold"): t.phase_t = T + 7 + _r.next() * 3; t.phase += 1
func _put(M: Dictionary, k: Variant, c: Contact) -> void:
	if k.out or not now - c.t < 25: return
	var q: Contact = M.get(k)
	if not q or q.t < c.t: M[k] = c
func _tell() -> void:
	var T := now
	if T < _told_at + 1: return
	_told_at = T; _known_ours.clear(); _known_theirs.clear()
	for t in teams:
		if t.up:
			for k: Variant in t.contacts: _put(_known_ours if t.ours else _known_theirs, k, t.contacts[k])
	for u: Variant in _guns:
		var G: Gun = _guns[u]
		if not u.out and G.target is Object and T - G.since < 3: _put(_known_ours if u.ours else _known_theirs, G.target, Contact.new(G.since, G.target.pos.duplicate()))
	# A squad hears about whoever is near it, though it still has to see them to shoot
	for t in teams:
		if t.quiet or not t.up: continue
		var K := _known_ours if t.ours else _known_theirs
		for k: Variant in K:
			var c: Contact = K[k]
			if not t.contacts.has(k) and _hyp(c.p[0] - t.at[0], c.p[2] - t.at[1]) < 150: t.contacts[k] = Contact.new(c.t, c.p.duplicate())
## Whoever of theirs the mission turns on: for us what has to be kept alive or brought through, for them what we were sent to destroy.
func _ward(t: Team) -> Variant:
	var D: Variant = g.director; var own: Variant = t.men[0].squad.get("tag")
	if not D: return null
	var tags := {}
	for q: Dictionary in D.stage.goals:
		if q.get("tag") and (q.kind == "protect" or q.kind == "arrive" if t.ours else q.kind == "destroy"): tags[q.tag] = true
	if t.ours:
		var lose: Variant = g.mission.get("lose")
		if lose:
			for l: Dictionary in lose:
				if l.how != "arrived": tags[l.tag] = true
	var best: Variant = null; var d := 130.0
	for u: Variant in g.units:
		var tag: Variant = u.def.get("tag")
		if u.out or u.held or not tag or not tags.has(tag) or (own != null and tag == own) or u.ours != t.ours or (u.def.get("fly") and u.pos[1] > w.height(u.pos[0], u.pos[2]) + 3): continue
		var q := _hyp(u.pos[0] - t.at[0], u.pos[2] - t.at[1])
		if q < d: d = q; best = u
	for m: Soldier in g.squad:
		var tag: Variant = m.squad.get("tag")
		if not m.alive or m.ride or not tag or not tags.has(tag) or (own != null and tag == own) or m.ours != t.ours: continue
		var q := _hyp(m.pos[0] - t.at[0], m.pos[2] - t.at[1])
		if q < d: d = q; best = m
	return best
## No further than L from the squad's own place
static func _leash(t: Team, p: PackedFloat64Array, L: float) -> PackedFloat64Array:
	var x := p[0] - t.home[0]; var z := p[1] - t.home[1]; var l := _hyp(x, z); return PackedFloat64Array([t.home[0] + x / l * L, t.home[1] + z / l * L]) if l > L else p
func _begin(t: Team, P: String) -> void: t.plan = P; t.plan_t = now; t.moved = now; t.phase_t = 0.0; t.aim = null; t.side = null; _note("%s squad: %s" % [_side(t.ours), P])
## The leader weighs up everything he knows every so often: go for them, send half round the side, cover the others, help somebody, or pull back to better ground.
func _scheme(t: Team, men: int, armour: bool) -> void:
	_tell(); var s := t.first(); var n := now; var orders: Variant = s.squad.get("attack"); var ax := t.at[0]; var az := t.at[1]
	if orders and not orders is String: t.home = _p2(orders)
	while t.falls.size() and n - t.falls[0] > 15: t.falls.pop_front()
	var K := _known_ours if t.ours else _known_theirs; var path := true if s.squad.get("path") else false; var fixed := path or t.quiet
	if t.mode == "break" or t.quiet or s.squad.get("on"): t.forget(); return
	if n - t.plan_t < (3 if t.plan == "hold" else 13 if t.plan == "back" else 15): return
	# Who has to be looked after, and is anybody after them?
	var ward: Variant = null if fixed or orders else _ward(t); var need := -1.0; var post: Variant = null
	if ward:
		var wx: float = ward.pos[0]; var wz: float = ward.pos[2]; t.home = PackedFloat64Array([wx, wz]); var d := 70.0
		for c: Contact in K.values():
			var q := _hyp(c.p[0] - wx, c.p[2] - wz)
			if q < d: d = q; var k := minf(12, q * 0.4) / (q if q else 1.0); post = PackedFloat64Array([wx + (c.p[0] - wx) * k, wz + (c.p[2] - wz) * k])
		if post: need = _hyp(post[0] - ax, post[1] - az)
	var th: Variant = t.threat(n)
	if not th or n - t.last > 20:
		if post and need > 22: _begin(t, "help"); t.aim = post; t.last = n; return
		t.forget(); t.moved = n
		if fixed or orders: return
		# Nothing going on here, but a squad close by is in a fight
		var best: Team = null; var d := 120.0
		for o in teams:
			if o == t or o.ours != t.ours or not n - o.last < 5 or not o.up: continue
			var fresh := false
			for k: Variant in o.contacts:
				if not k.out and n - o.contacts[k].t < 8: fresh = true; break
			if not fresh: continue
			var q := _hyp(o.at[0] - ax, o.at[1] - az)
			if q > 25 and q < d: d = q; best = o
		if best: var e: Variant = best.threat(n); var a := atan2(best.at[0] - e[0], best.at[1] - e[2]) + (0.7 if _r.next() < 0.5 else -0.7); _begin(t, "help"); t.aim = PackedFloat64Array([best.at[0] + sin(a) * 14, best.at[1] + cos(a) * 14])
		return
	var us := 0.0; var them := 0.0; var supp := 0.0; var tubes := 0; var others := false
	for m in t.men:
		if not m.out: us += weight("man", m.kit.type, m.supp); supp += minf(1, m.supp) / men; tubes += 1 if m.rockets else 0
	for o in teams:
		if o == t or o.ours != t.ours or o.mode != "hold": continue
		var up := o.up
		if not up: continue
		var q := _hyp(o.at[0] - ax, o.at[1] - az)
		if q < 70: us += up * 0.7
		if q < 90 and (o.plan == "push" or o.plan == "flank") and n - o.plan_t < 12: others = true
	for u: Variant in g.units:
		if u.ours == t.ours and not u.out and not u.held and not u.def.get("fly") and _hyp(u.pos[0] - ax, u.pos[2] - az) < 100: us += weight(u.def.kind) * 0.7
	for k: Variant in K:
		var c: Contact = K[k]; var far := _hyp(c.p[0] - ax, c.p[2] - az)
		if far > 150: continue
		if k is Soldier: them += weight("man", k.kit.type, k.supp)
		elif not k.def.get("fly"):
			var v := weight(k.def.kind, "", 0, tubes); them += v
			if v and (not tubes or far < 50): armour = true
	var dx: float = th[0] - ax; var dz: float = th[2] - az; var D := _hyp(dx, dz)
	if not D: D = 1.0
	var ux := dx / D; var uz := dz / D; var leash: float = s.squad.leash if s.squad.get("leash") != null else 9.0 if path else 38.0 if ward else 45.0; var step := minf(D - 20, 28); var aim := _leash(t, PackedFloat64Array([ax + ux * step, az + uz * step]), leash); var room := (aim[0] - ax) * ux + (aim[1] - az) * uz
	var P := plan(men, us, them, D, supp, room, n - t.moved, t.falls.size(), true if orders else false, armour, others, need)
	if P == "back" and t.plan == "back": P = "hold" # once is enough: stand here
	if P == "hold": t.forget(); t.plan_t = n; return
	_begin(t, P)
	if P == "help": t.aim = post
	elif P == "push": t.aim = aim
	elif P == "back": var L := minf(28, leash + 10); t.aim = _leash(t, PackedFloat64Array([ax - ux * L, az - uz * L]), leash + 15)
	else:
		var k := -1 if _r.next() < 0.5 else 1; var wide := minf(34, D * 0.75); var go := maxf(0, D - 16); t.side = PackedFloat64Array([ax + ux * go - uz * wide * k, az + uz * go + ux * wide * k])
		if not orders: t.side = _leash(t, t.side, leash + 12)
## Where the squad has been told to go: [x, z], or null.
func _goal_of(t: Team, s: Soldier) -> Variant:
	if t.mode == "break": return null
	if t.aim: return t.aim
	if t.side and s and t.men.find(s) % 2: return t.side
	var a: Variant = s.squad.get("attack") if s else null
	if not a: return null
	if not a is String: return _p2(a)
	var best: Variant = null; var d := 1e9
	for k: Variant in _foes(t.ours):
		var tag: Variant = k.squad.get("tag") if k is Soldier else k.def.get("tag")
		if tag == null or tag != a: continue
		var q := _hyp(k.pos[0] - t.at[0], k.pos[2] - t.at[1])
		if q < d: d = q; best = k
	return PackedFloat64Array([best.pos[0], best.pos[2]]) if best else null

## The first of these two who can be seen from here, no further off than `near`
func _look(s: Soldier, best: Variant, second: Variant, from: PackedFloat64Array, near := 1e9) -> Variant:
	for i in 2:
		var f: Variant = second if i else best
		if not f or flat(f.pos, s.pos) > near: continue
		var m := f as Soldier; var p: PackedFloat64Array = m.chest if m else f.centre
		if m and not m.moving and m.spot and m.exposed: p[1] = m.pos[1] + Soldier.EYES[m.spot.fire]
		if _clear(from, p, f): return f
	return null
## Look around and decide, a few times a second.
func _think(s: Soldier) -> void:
	var t := s.team; var n := now
	if s.duel or s.toss or s.dodge > n: return
	if s.down:
		if s.down_t > 1 and s.down_t < 9 and not s.goal and not s.helper and not s.safe: var who: Variant = t.threat(n); var a: float = atan2(s.pos[0] - who[0], s.pos[2] - who[2]) if who else _r.next() * 6.28; s.goal = PackedFloat64Array([s.pos[0] + sin(a) * 4, s.pos[2] + cos(a) * 4])
		return
	if s.patient: _rescue(s); return
	if s.alert > 1.5 and not s.ours and s.supp < 0.9: return
	if s.fled > n:
		if not s.goal and not s.spot:
			var who: Variant = t.threat(n); s.spot = cover(s, who if who else PackedFloat64Array([t.home[0], 0, t.home[1]]), 12); s.stance = "duck"
			if s.spot: s.goal = s.spot.at.duplicate(); s.pace = "run"
		return
	if s.fled: s.fled = 0.0; _join(s); return
	# Look for enemies, the likeliest first
	var dirx := -sin(s.yaw); var dirz := -cos(s.yaw); var hot := n - t.last < 12; var best: Variant = null; var top := 0.0; var second: Variant = null; var next := 0.0; var px := s.pos[0]; var pz := s.pos[2]; var rockets := s.rockets > 0; var known := t.contacts
	for f: Variant in _foes(s.ours):
		var at: PackedFloat64Array = f.pos; var dx := at[0] - px; var dz := at[2] - pz; var d := sqrt(dx * dx + dz * dz)
		if d > 260: continue
		var m := f as Soldier
		if not known.has(f):
			var off := acos(clampf((dx * dirx + dz * dirz) / (d if d else 1.0), -1, 1)); var chance: float
			if m: var mv := m.moving; chance = notice(d, off, false, n - m.fired < 2.5, mv, not mv and (m.stance == "duck" or m.stance == "flat"), hot)
			else: chance = notice(d, off, true, n - _gun(f).t < 2.5, f.speed > 1, false, hot)
			if _r.next() > chance: continue
		var v := 1 / (15 + d)
		if is_same(f, s.target): v *= 1.5
		if m:
			if m.supp > 0.8: v *= 0.6
			if m.patient: v *= 0.35 # most leave a stretcher party alone
		else: var kind: String = f.def.kind; v *= 3.0 if rockets else 0.25 if kind == "apc" or kind == "carrier" else 0.05 if kind == "tank" or kind == "howitzer" else 0.7
		if v > top: second = best; next = top; best = f; top = v
		elif v > next: second = f; next = v
	# Cover he never got to, because something was in the way, is no cover: he fights from where he stands and looks for another later
	if s.spot and not s.goal and not at_spot(s.pos, s.spot): s.spot = null; s.exposed = false; s.searched = n
	var from := PackedFloat64Array([s.spot.out[0], w.height(s.spot.out[0], s.spot.out[1]) + Soldier.EYES[s.spot.fire], s.spot.out[1]]) if s.spot and not s.goal else PackedFloat64Array([s.pos[0], s.pos[1] + (1.5 if s.goal else 1.08), s.pos[2]])
	var see: Variant = _look(s, best, second, from)
	if not see and s.spot and not s.goal: # Somebody has come round behind his cover: up, turn, and fight him in the open
		see = _look(s, best, second, PackedFloat64Array([s.pos[0], s.pos[1] + 1.5, s.pos[2]]), 30)
		if see: s.spot = null; s.exposed = false; s.searched = n
	if see: t.contacts[see] = Contact.new(n, see.pos.duplicate()); t.last = n; s.target = see; s.seen = n; s.post = null
	elif s.target and (n - s.seen > 6 or s.target.out): s.target = null
	if t.quiet: s.goal = null; s.stance = "duck"; return
	var th: Variant = t.threat(n); var goal: Variant = _goal_of(t, s); var foe := see as Soldier
	# Face to face: no running past each other to the next bit of cover
	if foe and s.armed and t.mode != "break" and flat(foe.pos, s.pos) < CLOSE: return
	if t.mode == "break":
		if not s.goal and not s.spot:
			s.spot = cover(s, th, 12) if th else null
			if s.spot: s.goal = s.spot.at.duplicate(); s.pace = "run"
			else: s.stance = "flat"
		return
	var far := _hyp(goal[0] - s.pos[0], goal[1] - s.pos[2]) if goal else 0.0; var contact := _hyp(th[0] - s.pos[0], th[2] - s.pos[2]) if th and n - t.last < 15 else 1e9; var attack := true if s.squad.get("attack") else false; var path := true if s.squad.get("path") else false
	# Moving up. Nobody about: jog there spread out. Under fire: by turns, from cover to cover
	var own: bool = goal != null and (is_same(goal, t.aim) or is_same(goal, t.side)); var back := own and (t.plan == "back" or t.plan == "help")
	if not s.goal: _consider(s)
	if s.toss: return
	if goal and far > (6 if own else 16 if contact < 1e9 and not s.squad.get("on") else 5):
		var i := t.men.find(s); var gx: float = goal[0]; var gz: float = goal[1]
		if contact > 170 and not own:
			if not s.goal or s.pace != "jog":
				var D := _hyp(gx - t.at[0], gz - t.at[1])
				if not D: D = 1.0
				var ux := (gx - t.at[0]) / D; var uz := (gz - t.at[1]) / D; var side := ((i % 5) - 2) * 5 * minf(1, D / 25); var d := minf(D, 24 + (i % 3) * 5); s.spot = null; s.exposed = false; s.goal = PackedFloat64Array([t.at[0] + ux * d - uz * side, t.at[1] + uz * d + ux * side]); s.pace = "jog"
			return
		if not s.goal and (is_same(goal, t.side) or bounding(i, t.phase)) and s.supp < (1.1 if back else 0.6) and n - s.bound > (4 if back else 6.5) and (contact > (22 if own else 38) or back or n - s.seen > 9):
			s.searched = n; s.bound = n; var step := minf(far, 17); var at := PackedFloat64Array([s.pos[0] + (gx - s.pos[0]) / far * step, s.pos[2] + (gz - s.pos[2]) / far * step]); var c := cover(s, th if th else PackedFloat64Array([gx, 0, gz]), 11, at); s.spot = c
			if c: s.goal = c.at.duplicate()
			else: var x := at[0] + (_r.next() - 0.5) * 5; s.goal = PackedFloat64Array([x, at[1] + (_r.next() - 0.5) * 5])
			s.pace = "run"; s.exposed = false; return
	# A launcher is for armour: round to its side, where the plate is thin
	if s.rockets and not s.goal and not path and s.supp < 0.6 and n - s.bound > 7 and not (see and not foe):
		var v: Variant = null; var d := 170.0
		for k: Variant in t.contacts:
			if k is Soldier or k.out or k.def.get("fly") or not weight(k.def.kind) > 2: continue
			var q := flat(k.pos, s.pos)
			if q < d: d = q; v = k
		if v and (d < 120 or attack):
			s.bound = n; var c := cos(v.yaw); var q := sin(v.yaw); var e: int = 1 if (s.pos[0] - v.pos[0]) * c - (s.pos[2] - v.pos[2]) * q > 0 else -1; var x: float = v.pos[0] + c * e * 60 - s.pos[0]; var z: float = v.pos[2] - q * e * 60 - s.pos[2]; var l := _hyp(x, z)
			if l > 12:
				var k := minf(l, 18) / l; var h := cover(s, v.pos, 10, PackedFloat64Array([s.pos[0] + x * k, s.pos[2] + z * k]))
				if h: s.spot = h; s.exposed = false; s.goal = h.at.duplicate(); s.pace = "stoop"; return
	# Nothing to shoot at from here and nothing to hide behind: work round to where he can see them
	if not s.goal and not s.spot and not see and contact < 120 and s.supp < 0.5 and n - s.seen > 5 and n - s.bound > 9 and s.armed and not path:
		s.bound = n; var a := atan2(th[0] - s.pos[0], th[2] - s.pos[2]) + (-1 if _r.next() < 0.5 else 1) * (0.7 + _r.next() * 0.6); var x := s.pos[0] + sin(a) * 9; var z := s.pos[2] + cos(a) * 9
		if _hyp(x - t.home[0], z - t.home[1]) < 60 or attack: var c := cover(s, th, 9, PackedFloat64Array([x, z])); s.spot = c; s.goal = c.at.duplicate() if c else PackedFloat64Array([x, z]); s.pace = "stoop"; s.exposed = false; return
	if contact > 1e8:
		if not goal: s.spot = null
		elif not s.goal: s.stance = "kneel"
		return
	# In a fight with nothing to hide behind yet, or where he is no longer hides him
	if not s.goal and n - s.searched > (14 if s.spot else 5):
		s.searched = n; var shift := s.spot != null and not path and _r.next() < 0.4 # they have his place worked out by now
		if shift:
			var going := 0
			for m in t.men:
				if not m.out and m.goal: going += 1
			shift = going * 3 <= t.up
		var c := cover(s, th, (10 if shift else 6) if s.spot else 30 if s.dry else 17); s.dry = not c and not s.spot
		if c and (not s.spot or ((s.supp > 0.5 or shift) and _hyp(c.at[0] - s.pos[0], c.at[1] - s.pos[2]) > 2)): s.spot = c; s.exposed = false; s.goal = c.at.duplicate(); s.pace = "stoop" if s.supp > 0.35 else "run"
## A crew that ran has caught its breath: fall in with a squad close by, or keep hiding.
func _join(s: Soldier) -> void:
	var best: Team = null; var d := 70.0
	for t in teams:
		if t == s.team or t.ours != s.ours or not t.up > 1: continue
		var q := _hyp(t.at[0] - s.pos[0], t.at[1] - s.pos[2])
		if q < d: d = q; best = t
	if not best: s.fled = now + 20; return
	s.team.men.remove_at(s.team.men.find(s)); best.men.append(s); s.team = best; s.spot = null; var x := best.at[0] + (_r.next() - 0.5) * 6; s.goal = PackedFloat64Array([x, best.at[1] + (_r.next() - 0.5) * 6]); s.pace = "jog"
static func _leave(s: Soldier, m: Soldier) -> void: s.patient = null; m.helper = null; s.goal = null; s.aim_at = null; s.stance = "flat"
## Run over, take hold, drag him behind something, and bandage him there.
func _rescue(s: Soldier) -> void:
	var m := s.patient; var t := s.team; var n := now
	if not m.alive or m.safe: _leave(s, m); return
	if s.aid == 0: # on the way
		if s.supp > 1.1: _leave(s, m); return
		var hx := m.pos[0] + sin(m.yaw) * Soldier.REACH; var hz := m.pos[2] + cos(m.yaw) * Soldier.REACH
		if _hyp(hx - s.pos[0], hz - s.pos[2]) > 0.9 and (s.goal or flat(m.pos, s.pos) > 1.6): s.goal = PackedFloat64Array([hx, hz]); s.pace = "stoop" if s.supp > 0.4 else "run"; return
		var th: Variant = t.threat(n); var c: Spot = cover(m, th, 20) if th else null; s.aid = 1; s.aim_at = null; s.goal = null; s.stuck = 0.0
		if c:
			s.spot = c
			if _hyp(c.at[0] - m.pos[0], c.at[1] - m.pos[2]) > 1.5: s.goal = c.at.duplicate()
		elif th: var a := atan2(m.pos[0] - th[0], m.pos[2] - th[2]); s.goal = PackedFloat64Array([m.pos[0] + sin(a) * 9, m.pos[2] + cos(a) * 9])
		s.pace = "drag"; s.phase_t = n + 28; return
	if s.aid == 1:
		if s.goal and n < s.phase_t: return
		s.goal = null; s.aid = 2; s.phase_t = n + (4 if s.kit.type == "medic" else 7) + _r.next() * 3
	s.stance = "treat"; s.aim_at = m.pos.duplicate()
	if n > s.phase_t: m.safe = true; _leave(s, m); s.stance = "duck"; s.searched = -99.0; _note("%s saved" % ("ours" if s.ours else "theirs"))

## One round of a burst gone: the magazine, the kick, and the pause until the next
func _spend(s: Soldier, mg: bool, pause: float) -> void:
	s.cool = pause
	if s.mag <= 0: s.reload = 6.0 if mg else 3.2; s.burst = 0
	s.fired = now; s.body.kick = 0.7 if mg else 1.0
## Back to where he hides, or out to where he fires
static func _to(s: Soldier, pace: String) -> void:
	if s.spot and s.spot.out[0] != s.spot.at[0]: s.goal = (s.spot.out if s.exposed else s.spot.at).duplicate(); s.pace = pace
## Aim, fire, reload and keep down, every frame.
func _act(s: Soldier, dt: float) -> void:
	var n := now
	if s.dodge > n or (s.toss and _throwing(s, dt)): return
	if s.patient or s.fled > n or (s.alert > 1.5 and not s.ours and s.supp < 0.9): return
	var t := s.team; var T: Variant = s.target; var man := T as Soldier; var since := n - t.last; var fight := since < 14; s.cool -= dt
	if s.reload > 0:
		s.reload -= dt
		if s.reload <= 0: s.mag = _clip(s)
	if not fight and since < 80 and not t.quiet and s.armed and not s.goal and not s.squad.get("attack") and not s.fled: _watch(s); return
	if fight or since >= 80: s.post = null
	if not fight or t.quiet or not s.armed:
		s.exposed = false; s.tube_t = 0.0
		if t.quiet or fight: s.stance = "duck" if t.quiet else "flat"
		s.aim_at = null; return
	if man and not man.out and n - s.seen < 0.9 and t.mode != "break":
		var D := flat(man.pos, s.pos)
		if D < CLOSE: _close_in(s, man, D, dt); return
	# On the run with somebody in his sights: stop, a quick burst, and on
	if s.goal and man and s.pace != "drag" and n - s.seen < 0.4 and s.supp < 0.5 and s.reload <= 0 and n > s.halt + 2.6 and flat(man.pos, s.pos) < 95: s.halt = n + 1.5
	if s.halt > n and man:
		s.stance = "kneel"; s.aim_at = man.chest
		if s.cool > 0 or s.reload > 0 or s.halt - n > 1.05: return
		var gunner: bool = s.kit.type == "gunner"
		if s.burst <= 0: s.burst = 8 if gunner else 3
		s.burst -= 1; s.mag -= 1; _spend(s, gunner, (0.085 if gunner else 0.11) if s.burst > 0 else 0.6); var a := s.muzzle(); var D := dist3(a, man.pos)
		_round(a, man, D, _r.next() < 0.6 * rifle_hit(D, _guard(man), man.moving, man.body.lie > 0.6, s.supp) * (0.45 if gunner else 1.0) * _heat(man.ours) / 0.7, 0.014 if gunner else 0.011, "mg" if gunner else "rifle", s.ours, s.pos); return
	# Up to fire, down to breathe
	if s.exposed or not s.goal:
		var pinned := s.supp > 0.75
		if pinned and s.exposed: s.exposed = false; s.phase_t = n + 2 + _r.next() * 2; _to(s, "stoop")
		elif n > s.phase_t:
			var was := s.exposed; s.exposed = not was and not pinned and s.reload <= 0 and T != null; s.phase_t = n + (3.2 + _r.next() * 3 if s.exposed else 1.6 + _r.next() * 2.6)
			if s.exposed != was: _to(s, "walk")
	if s.tube_t > 0 or (T and not man and s.rockets and s.exposed and not s.goal):
		_tube(s, T, dt)
		if s.tube_t > 0: return
	if s.exposed: s.stance = s.spot.fire if s.spot else "prone"
	elif s.spot: s.stance = s.spot.hide
	else:
		s.stance = "kneel" # nobody left to hide from
		if T: s.stance = "flat"
		else:
			for c: Variant in t.contacts:
				if not c.out: s.stance = "flat"; break
	s.aim_at = _aim_of(T) if T else t.threat(n)
	if not s.exposed or not T or s.goal or s.cool > 0 or s.reload > 0: return
	if not man and (T.def.kind == "tank" or T.def.kind == "howitzer"): return # rifles do nothing to it
	var job: String = s.kit.type; var mg := job == "gunner"; var far := job == "marksman"
	# A machine gunner keeps firing at where they were, a marksman takes one careful shot at a time
	if s.burst <= 0:
		if n - s.seen > (7.0 if mg else 5.0 if t.plan != "hold" else 2.5): return # keep their heads down while the others run
		s.burst = 8 + floori(_r.next() * 10) if mg else 1 if far else 2 + floori(_r.next() * 4)
	s.burst -= 1; s.mag -= 1; s.cool = (0.085 if mg else 0.11) if s.burst > 0 else 1.2 + _r.next() * 1.4 if mg else 2.4 + _r.next() * 1.8 if far else 0.8 + _r.next() * 1.7
	if s.mag <= 0: s.reload = 6.0 if mg else 3.2; s.burst = 0; s.exposed = false; s.phase_t = n + s.reload; _to(s, "walk")
	s.fired = n; s.body.kick = 0.7 if mg else 1.0; var a := s.muzzle(); var D := dist3(a, T.pos)
	var hit := n - s.seen < 1.8 and _r.next() < (rifle_hit(D, _guard(man), man.moving, man.body.lie > 0.6, s.supp, false, far) * (0.45 if mg else 1.0) * _heat(man.ours) / 0.7 if man else 0.5); _round(a, T, D, hit, 0.012 if mg else 0.004 if far else 0.009, "mg" if mg else "rifle", s.ours, s.pos)
## Somebody right in front of him: stop, shoulder the weapon and shoot, or go for him with the knife.
func _close_in(s: Soldier, T: Soldier, D: float, dt: float) -> void:
	if D < KNIFE and not T.duel and not T.ride and not s.tube_t and absf(T.pos[1] - s.pos[1]) < 1 and _r.next() < draws_knife(D, s.reload > 0) * dt: _engage(s, T); return
	if s.goal: s.goal = null; s.cool = maxf(s.cool, 0.25 + _r.next() * 0.3)
	if s.spot and not at_spot(s.pos, s.spot): s.spot = null
	s.tube_t = 0.0; s.exposed = true; s.phase_t = now + 1; s.stance = "aim" if D < 9 else "duck" if s.reload > 0 else s.spot.fire if s.spot else "kneel"; s.aim_at = T.chest
	if s.cool > 0 or s.reload > 0: return
	var mg: bool = s.kit.type == "gunner"
	if s.burst <= 0: s.burst = 6 + floori(_r.next() * 6) if mg else 3 + floori(_r.next() * 3)
	s.burst -= 1; s.mag -= 1; _spend(s, mg, (0.085 if mg else 0.12) if s.burst > 0 else 0.45 + _r.next() * 0.7); var a := s.muzzle()
	_round(a, T, D, _r.next() < rifle_hit(D, _guard(T), T.moving, T.body.lie > 0.6, s.supp * 0.5) * (0.45 if mg else 1.0) * _heat(T.ours) / 0.7, 0.012 if mg else 0.009, "mg" if mg else "rifle", s.ours, s.pos)

# ------------------------------------------------------------ hand to hand
## Somebody behind something, or several close together, near enough to reach: throw one.
func _consider(s: Soldier) -> void:
	var t := s.team; var n := now
	if not s.grenades or s.toss or s.goal or s.supp > 0.7 or n - t.nade_t < 7 or n - t.last > 6 or s.ride: return
	var at := PackedFloat64Array()
	for k: Variant in t.contacts:
		var c: Contact = t.contacts[k]; var m := k as Soldier
		if not m or m.out or m.duel or n - c.t > 7: continue
		var d := flat(c.p, s.pos)
		if d <= 9 or d >= 34: continue
		var own := INF; var bunch := 0
		for q: Soldier in g.squad:
			if q.alive and q.ours == s.ours: own = minf(own, flat(q.pos, c.p))
		for f: Variant in _foes(s.ours):
			if f is Soldier and flat(f.pos, c.p) < 4: bunch += 1
		if worth_grenade(d, (m.spot != null and not m.moving) or n - c.t > 1.5, bunch, own): at = c.p.duplicate(); break
	if at.is_empty(): return
	var h := PackedFloat64Array([s.pos[0], s.pos[1] + 1.9, s.pos[2]]); var D := flat(h, at); var up := PackedFloat64Array([(h[0] + at[0]) / 2, maxf(h[1], at[1]) + 2 + D * 0.18, (h[2] + at[2]) / 2]); _looks += 1
	if w.grid.blocked(h, up): return # no throwing it at the wall in front of him
	t.nade_t = n + _r.next() * 5; s.grenades -= 1; var e := 0.6 + D * 0.06; var a := _r.next() * 6.283; s.toss = Soldier.Toss.new(); s.toss.at = PackedFloat64Array([at[0] + cos(a) * e, at[1], at[2] + sin(a) * e]); s.exposed = false; s.tube_t = 0.0
## The throw itself. True while he is at it.
func _throwing(s: Soldier, dt: float) -> bool:
	var q := s.toss; q.t += dt; s.goal = null; s.aim_at = PackedFloat64Array([q.at[0], q.at[1] + 1.2, q.at[2]]); s.stance = "windup" if q.t < 0.55 else "fling"
	if q.t > 0.62 and not q.gone:
		q.gone = true; var n := Nade.new(); n.p = PackedFloat64Array([s.pos[0] - sin(s.yaw) * 0.45, s.pos[1] + 1.65, s.pos[2] - cos(s.yaw) * 0.45]); var b := PackedFloat64Array([q.at[0], w.height(q.at[0], q.at[2]) + 0.05, q.at[2]]); n.v = lob(n.p, b, 0.75 + flat(n.p, b) / 30); n.by = "ours" if s.ours else "theirs"
		if not _pine: var G := SphereMesh.new(); G.radius = 0.034; G.height = 0.068 * 1.3; G.radial_segments = 10; G.rings = 7; _pine = G
		n.mesh = _show(_pine, n.p); _nades.append(n)
	if q.t > 1: s.toss = null; s.stance = s.spot.hide if s.spot else "flat"; s.phase_t = now + 1.5 + _r.next()
	return true
## Something small in olive paint, flying through the air
func _show(m: Mesh, p: PackedFloat64Array) -> Node3D:
	if not _olive:
		_olive = w.named.get("olive")
		if not _olive: var c := Color.html("3b3d24").srgb_to_linear(); _olive = w.mats.surface({"map": null, "normal": null, "rmap": null, "mmap": null, "aomap": null, "vcol": false, "cut": 0.0, "two": false, "transparent": false, "key": "", "color": [c.r, c.g, c.b], "rough": 0.5, "metal": 0.2, "opacity": 1.0, "coat": 0.0, "coatRough": 0.0, "normalScale": [1.0, 1.0], "emissive": [0.0, 0.0, 0.0]}); w.named.olive = _olive; w.mats.share_again()
	return w.show_mesh(m, _olive, Transform3D(Basis(), Vector3(p[0], p[1], p[2])), w, false)
func _gone(m: Node3D) -> void:
	if m: m.queue_free()
## Grenades in the air and on the ground. Whoever sees one land at his feet runs.
func _bounce(dt: float) -> void:
	for i in range(_nades.size() - 1, -1, -1):
		var n := _nades[i]; n.t += dt
		if not n.down or _hyp(n.v[0], n.v[2]) > 0.2:
			var from := n.p.duplicate(); n.v[1] -= 9.8 * dt
			for j in 3: n.p[j] += n.v[j] * dt
			var h: Variant = w.grid.first(from, n.p) if n.t > 0.1 else null
			if h:
				n.p = from
				if n.v[1] < 0 and from[1] > h.box.c[1] + h.box.h[1] * 0.8: n.v = PackedFloat64Array([n.v[0] * 0.3, 0.6, n.v[2] * 0.3])
				else: n.v[0] *= -0.25; n.v[2] *= -0.25
			var y := w.height(n.p[0], n.p[2]) + 0.04
			if n.p[1] < y:
				n.p[1] = y
				if not n.down:
					n.down = true; g.snd.impact(n.p, "dirt", 0.4)
					for s: Soldier in g.squad:
						if not s.out and not s.ride and not s.duel and flat(s.pos, n.p) < 6 and _r.next() < 0.8: var a := atan2(s.pos[0] - n.p[0], s.pos[2] - n.p[2]) + (_r.next() - 0.5) * 0.8; s.let_go(); s.toss = null; s.spot = null; s.exposed = false; s.tube_t = 0.0; s.goal = PackedFloat64Array([s.pos[0] + sin(a) * 8, s.pos[2] + cos(a) * 8]); s.pace = "run"; s.dodge = now + 1.6
				n.v = PackedFloat64Array([n.v[0] * 0.35, absf(n.v[1]) * 0.18, n.v[2] * 0.35])
		n.mesh.position = Vector3(n.p[0], n.p[1], n.p[2])
		if not n.down: n.mesh.rotate_object_local(Vector3.RIGHT, dt * 9)
		if n.t < 2.9: continue
		_nades.remove_at(i); _gone(n.mesh); g.blast(PackedFloat64Array([n.p[0], n.p[1] + 0.15, n.p[2]]), 0.8, 2.9, null, n.by); shake(n.p, 10, 0.7, n.by)
func _engage(a: Soldier, b: Soldier) -> void:
	var q := Duel.new(); q.a = a; q.b = b; q.since = now; q.behind = (b.pos[0] - a.pos[0]) * -sin(b.yaw) + (b.pos[2] - a.pos[2]) * -cos(b.yaw) > 0
	for s: Soldier in [a, b]: s.let_go(); s.spot = null; s.exposed = false; s.tube_t = 0.0; s.burst = 0; s.goal = null; s.post = null; s.body.tube = false; s.kit.round.visible = false
	a.duel = b; b.duel = a; _duels.append(q)
func _part(i: int) -> void:
	var q := _duels[i]; _duels.remove_at(i)
	for s: Soldier in [q.a, q.b]:
		s.duel = null
		if not s.out: s.goal = null; s.aim_at = null; s.stance = "aim"; s.cool = 0.7; s.searched = now
## Run in, thrust, and either it lands or the other man throws him off and strikes back.
func _fence(dt: float) -> void:
	for i in range(_duels.size() - 1, -1, -1):
		var q := _duels[i]; var a := q.a; var b := q.b; var d := flat(a.pos, b.pos)
		if a.out or b.out:
			if q.done: q.t += dt
			if not q.done or q.t > 0.45: _part(i)
			continue
		if (not q.met and now - q.since > 3.5) or d > KNIFE + 3: _part(i); continue
		a.team.last = now; b.team.last = now
		if not q.met:
			if d > 0.98:
				a.goal = PackedFloat64Array([b.pos[0], b.pos[2]]); a.pace = "run"; a.stance = "knife"
				if not q.behind or d < 1.6: b.stance = "ward" if d < 2.1 else "aim"; b.aim_at = a.chest
				else: b.stance = "ready"
				continue
			q.met = true; q.t = 0.0; a.goal = null
		# They stand a blade's reach apart, circling a little
		q.t += dt; var mx := (a.pos[0] + b.pos[0]) / 2; var mz := (a.pos[2] + b.pos[2]) / 2; var turn := atan2(a.pos[0] - mx, a.pos[2] - mz) + dt * (0.5 if q.t < 0.35 else 0.0); var r := d / 2 + (0.45 - d / 2) * minf(1, dt * 9)
		for k: int in [1, -1]: var s := a if k > 0 else b; var x := mx + sin(turn) * r * k; var z := mz + cos(turn) * r * k; s.pos[0] = x; s.pos[2] = z; s.pos[1] = w.height(x, z); s.goal = null
		a.aim_at = b.chest; b.aim_at = a.chest; a.stance = "knife" if q.t < 0.3 or (q.done and q.t > 0.7) else "stab"; b.stance = "ward"
		if q.t > 0.56 and not q.done:
			if _r.next() < stab_hit(q.behind, b.body.lie > 0.4): q.done = true; q.t = 0.0; g.snd.impact(b.chest, "dirt", 0.8); fall(b, a.pos, "ours" if a.ours else "theirs", 0.7)
			else: q.done = true; q.t = 0.56; g.snd.impact(b.chest, "metal", 0.5)
		elif q.done and q.t > 0.95: q.a = b; q.b = a; q.t = 0.0; q.done = false; q.behind = false # thrown off: now it is his turn
## The shooting has stopped: spread out round the others, kneel and watch outwards, instead of wandering about among the fallen.
func _watch(s: Soldier) -> void:
	var t := s.team
	if not s.post:
		var up := 0; var i := 0
		for m in t.men:
			if m == s: i = up
			if not m.out: up += 1
		var a := float(i) / maxi(1, up) * 6.283 + t.phase; var r := 5.0 + (i % 2) * 3; var at := PackedFloat64Array([s.pos[0], s.pos[2]])
		for k: float in [r, r + 2, r - 2]:
			var x := t.at[0] + sin(a) * k; var z := t.at[1] + cos(a) * k; var y := w.height(x, z)
			if absf(y - s.pos[1]) < 2 and not _crowded(s, x, z) and w.sees(PackedFloat64Array([s.pos[0], s.pos[1] + 1, s.pos[2]]), PackedFloat64Array([x, y + 1, z])): at = PackedFloat64Array([x, z]); break
		s.post = Soldier.Picket.new(); s.post.at = at; s.post.yaw = a; s.spot = null; s.exposed = false; s.goal = at.duplicate(); s.pace = "stoop"; return
	var y := s.post.yaw; var q := y + sin(now * 0.23 + y * 5) * 0.7; s.stance = "kneel"; s.aim_at = PackedFloat64Array([s.pos[0] + sin(q) * 30, s.pos[1] + 1.1, s.pos[2] + cos(q) * 30])
func _crowded(s: Soldier, x: float, z: float) -> bool:
	for m: Soldier in g.squad:
		if m != s and _hyp(m.pos[0] - x, m.pos[2] - z) < 1.8: return true
	return false
## Share of a man that shows
func _guard(s: Soldier) -> float: return 1.0 if s.moving else (s.spot.guard if s.exposed else 0.12) if s.spot else 0.45 if s.stance == "flat" else 0.8
## One round on its way: the streak, what it strikes, and who flinches. fire: "rifle", "mg", "heavy" or "cannon".
func _round(a: PackedFloat64Array, T: Variant, D: float, hit: bool, spread: float, fire: String, ours: bool, from: PackedFloat64Array, more := 1.0) -> void:
	var man := T as Soldier; var n := now; var q: PackedFloat64Array = man.chest if man else T.centre; var ang := _r.next() * 6.283; var off := 0.0 if hit else (spread * D + 0.35) * (0.5 + _r.next()); var bx := q[0] + cos(ang) * off; var by_ := q[1] + sin(ang) * off * 0.55 - (0.0 if hit else 0.15); var bz := q[2] + sin(ang * 1.7 + 1) * off
	var L := sqrt((a[0] - bx) * (a[0] - bx) + (a[1] - by_) * (a[1] - by_) + (a[2] - bz) * (a[2] - bz))
	if not L: L = 1.0
	var dx := (bx - a[0]) / L; var dy := (by_ - a[1]) / L; var dz := (bz - a[2]) / L; var d := PackedFloat64Array([dx, dy, dz]); var end := L; var struck := false; var wall := false
	# A miss flies on until the ground stops it
	if not hit:
		var far := minf(L + 60, L * 1.6); end = far; var x := maxf(4, L - 10)
		while x < far:
			if a[1] + dy * x < w.height(a[0] + dx * x, a[2] + dz * x): end = x; struck = true; break
			x += 3
		if fire != "rifle":
			var h: Variant = w.grid.first(PackedFloat64Array([a[0] + dx * 3, a[1] + dy * 3, a[2] + dz * 3]), PackedFloat64Array([a[0] + dx * end, a[1] + dy * end, a[2] + dz * end]))
			if h: end = 3 + (end - 3) * h.t; struck = false; wall = true
	var big: float = BIG[fire]; g.fx.flash(a, d, 0.7 * big)
	if fire != "rifle" or _r.next() < 0.6: g.fx.tracer(a, d, end, ours, big)
	g.snd.gunfire(a, "flak" if fire == "cannon" else fire)
	if g.phase == "fly" and not g.reaper:
		var p: PackedFloat64Array = g.drone.p; var k := clampf((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz, 0, end); var x := a[0] + dx * k - p[0]; var y := a[1] + dy * k - p[1]; var z := a[2] + dz * k - p[2]; var m := sqrt(x * x + y * y + z * z)
		if m < 5 and k > 8: g.snd.near_miss(p, m, a)
	if wall: var x := a[0] + dx * end; var y := a[1] + dy * end; var z := a[2] + dz * end; g.fx.dust(x, y, z, 0.2 + big * 0.2); g.snd.impact(PackedFloat64Array([x, y, z]), "wall", big)
	elif struck: var x := a[0] + dx * end; var z := a[2] + dz * end; g.fx.kick(x, w.height(x, z), z, 0.35 + big * 0.35); g.snd.impact(PackedFloat64Array([x, a[1], z]), "dirt", big)
	elif hit and not man: g.fx.spark(q, 2 if fire == "rifle" else 4); g.snd.impact(q, "metal", big)
	# Everyone near the strike keeps his head down
	var fear: float = FEAR[fire]; var qx := q[0]; var qz := q[2]
	for f: Variant in _foes(ours):
		var m := f as Soldier
		if not m or absf(m.pos[0] - qx) >= 4 or absf(m.pos[2] - qz) >= 4: continue
		m.supp = minf(1.5, m.supp + fear * (1.0 if m == man else 0.6) * (0.4 if m.spot and not m.exposed else 1.0) * (1 - m.supp / 1.7))
		if n - m.team.last > 6: m.team.heard = from.duplicate()
		m.team.last = n
	noise(a, 150 if fire == "rifle" or fire == "mg" else 230, ours); var by := "ours" if ours else "theirs"
	if man:
		if hit: fall(man, from, by)
		return
	if not hit: _gun(T).from = from.duplicate(); return
	hurt(T, by, from); var k: float = vehicle_hit(fire, T.def.kind, along(T, from)) * _toll(T.ours) * more
	if k: g.damage(T, k, "", by)
## -1 when hit from in front, 1 from behind
func along(u: Variant, from: PackedFloat64Array) -> float:
	var dx: float = u.pos[0] - from[0]; var dz: float = u.pos[2] - from[2]; var l := _hyp(dx, dz); return (-dx * sin(u.yaw) - dz * cos(u.yaw)) / (l if l else 1.0)
## A man is hit by the other side. More are wounded than killed.
func fall(s: Soldier, from: PackedFloat64Array, _by: String, power := 1.1) -> void:
	if s.out: return
	if s.team: s.team.falls.append(now)
	var dead := _r.next() < 0.38; s.hit(from, power, dead); _note("%s %s" % ["ours" if s.ours else "theirs", "killed" if dead else "wounded"])
## Swap the rifle for the launcher, aim, and let go.
func _tube(s: Soldier, T: Variant, dt: float) -> void:
	if not T or T is Soldier or not s.rockets or T.out: s.tube_t = 0.0; return
	var D := dist3(s.pos, T.pos)
	if D > 210 or D < 14: s.tube_t = 0.0; return
	if s.tube_t <= 0:
		if s.reload > 0 or now - s.seen > 2: return
		s.tube_t = 1.7 + _r.next() * 0.9
	s.stance = "launch"; s.aim_at = T.centre; s.phase_t = now + 1.5; s.kit.round.visible = true; s.tube_t -= dt
	if s.tube_t > 0: return
	if _risky(s.ours, s.pos, T.pos): s.tube_t = 0.4; return
	s.tube_t = 0.0; s.rockets -= 1; s.reload = 8.5; s.mag = 0; s.kit.round.visible = false; s.body.kick = 2.5; s.fired = now; s.exposed = false; var a := s.muzzle(); _shoot("rocket", a, T, s.ours, s.pos); g.fx.backblast(a, s.yaw); g.snd.gunfire(a, "launcher"); noise(a, 260, s.ours)

# ------------------------------------------------------------ shells and rockets
func _shoot(fire: String, a: PackedFloat64Array, u: Variant, ours: bool, from: PackedFloat64Array) -> void:
	var man := u is Soldier; var speed := 620.0 if fire == "shell" else 105.0; var D := dist3(a, u.pos); var T := D / speed; var hit := not man and _r.next() < shell_hit(fire, D, u.speed > 1.5); var v := PackedFloat64Array([0, 0, 0]) if man else PackedFloat64Array([-sin(u.yaw) * u.speed, 0, -cos(u.yaw) * u.speed]); var b := lead(u.pos if man else u.centre, v, T)
	# A miss falls short, or goes past and flies on into whatever is behind
	var past := not hit and _r.next() < (0.35 if man else 0.6)
	if past:
		var e: float = (-1 if _r.next() < 0.5 else 1) * (1 + _r.next() * 2 if man else u.model.radius * 0.6 + 0.8 + _r.next() * 2.5); var x := (b[0] - a[0]) / D; var z := (b[2] - a[2]) / D; b[0] += z * e; b[2] -= x * e; b[1] += 0.3 + _r.next() * 1.8; _onward(a, b)
	elif not hit: var e: float = 3 + _r.next() * 6 if man else u.model.radius + 1.2 + _r.next() * 5; var k := _r.next() * 6.283; b[0] += cos(k) * e; b[2] += sin(k) * e; b[1] = w.height(b[0], b[2])
	var s := Shell.new(); s.fire = fire; s.p = a.duplicate(); s.a = a; s.b = b; s.T = maxf(0.05, dist3(a, b) / speed if past else T); s.past = past; s.to = u if hit else null; s.by = "ours" if ours else "theirs"; s.from = from.duplicate(); s.mesh = _missile(a) if fire == "rocket" else null; _shells.append(s)
	if fire == "shell": g.fx.tracer(a, PackedFloat64Array([(b[0] - a[0]) / D, (b[1] - a[1]) / D, (b[2] - a[2]) / D]), D, ours, 4)
## Carry a line on past its end, until it meets the ground or is too far off to matter
func _onward(a: PackedFloat64Array, b: PackedFloat64Array) -> void:
	var L := dist3(a, b)
	if not L: L = 1.0
	var dx := (b[0] - a[0]) / L; var dy := (b[1] - a[1]) / L; var dz := (b[2] - a[2]) / L; var x := L
	while x < L + 260:
		if a[1] + dy * x < w.height(a[0] + dx * x, a[2] + dz * x): break
		x += 4
	b[0] = a[0] + dx * x; b[1] = a[1] + dy * x; b[2] = a[2] + dz * x
## What a shell ran into on this bit of its way: a wall, or a vehicle of the other side or a wreck that it was not meant for. Nothing counts right in front of the barrel, or right beside its target. [point, unit or null], or nothing.
func _struck(s: Shell, from: PackedFloat64Array) -> Array:
	if s.t < 1.2 if s.fire == "arty" else dist3(s.a, s.p) < 5: return []
	if s.to and dist3(s.p, s.to.centre) < s.to.model.radius + 1.5: return []
	var h: Variant = w.grid.first(from, s.p); var t: float = h.t if h else 2.0; var unit: Variant = null
	for u: Variant in g.units:
		if is_same(u, s.to) or u.held or (u.alive and u.ours == (s.by == "ours")) or flat(u.pos, s.p) > u.model.radius + 14 or flat(u.pos, s.from) < 1: continue
		for x: Colliders.Box in u.boxes:
			var q := Colliders.ray_box(x, from, s.p)
			if q >= 0 and q < t: t = q; unit = u
	return [] if t > 1 else [PackedFloat64Array([from[0] + (s.p[0] - from[0]) * t, from[1] + (s.p[1] - from[1]) * t, from[2] + (s.p[2] - from[2]) * t]), unit]
## A rocket in the air, nose along -z
func _missile(p: PackedFloat64Array) -> Node3D:
	if not _rocket: var c := CylinderMesh.new(); c.top_radius = 0.05; c.bottom_radius = 0.05; c.height = 0.9; c.radial_segments = 8; c.rings = 1; var st := SurfaceTool.new(); st.append_from(c, 0, Transform3D(Basis(Vector3.RIGHT, 1.571), Vector3.ZERO)); _rocket = st.commit()
	return _show(_rocket, p)
func _fly(dt: float) -> void:
	for i in range(_shells.size() - 1, -1, -1):
		var s := _shells[i]; s.t += dt; var k := minf(1, s.t / s.T); var was := s.p.duplicate(); var arty := s.fire == "arty"
		if s.to and not s.to.out:
			var c: PackedFloat64Array = s.to.centre
			for j in 3: s.b[j] += (c[j] - s.b[j]) * minf(1, dt * 6)
		for j in 3: s.p[j] = s.a[j] + (s.b[j] - s.a[j]) * k
		s.p[1] += s.high * 4 * k * (1 - k); g.snd.flyer(s, s.p, "rocket" if s.fire == "rocket" or (arty and s.t < 1.6) else "shell")
		if s.fire != "shell":
			var dx := s.p[0] - was[0]; var dy := s.p[1] - was[1]; var dz := s.p[2] - was[2]; var L := sqrt(dx * dx + dy * dy + dz * dz); var gap := 1.6 if s.fire == "rocket" else 3.2 if s.t < 1.6 else 14.0; s.smoke += L; var n := mini(5, floori(s.smoke / gap))
			for q in n: var f := float(q) / n; g.fx.trail(PackedFloat64Array([was[0] + dx * f, was[1] + dy * f, was[2] + dz * f]), 0.55 if s.fire == "rocket" else 0.9)
			if n: s.smoke = 0.0
			if s.mesh:
				s.mesh.position = Vector3(s.p[0], s.p[1], s.p[2])
				if L > 1e-4: s.mesh.quaternion = Quaternion(Vector3.FORWARD, Vector3(dx / L, dy / L, dz / L).normalized()).normalized()
		var met := _struck(s, was)
		if k < 1 and met.is_empty(): continue
		_shells.remove_at(i); _gone(s.mesh)
		if met.size(): s.p = met[0]
		var u: Variant = met[1] if met.size() else s.to
		if met.size() and not u: g.blast(s.p, 3.0 if arty else 3.4 if s.fire == "shell" else 2.0, 5.0 if arty else 3.6 if s.fire == "shell" else 2.4, null, s.by); shake(s.p, 14, 0.6, s.by); continue
		if s.past and met.is_empty() and s.p[1] > w.height(s.p[0], s.p[2]) + 1: continue
		if u and u.alive and not arty:
			var al := along(u, s.from); hurt(u, s.by, s.from); g.fx.explode(s.p, 1.6 if s.fire == "shell" else 1.2, false); g.snd.explosion(s.p, 1.6)
			if al < -0.55 and u.def.kind == "tank": g.fx.spark(s.p, 14)
			g.damage(u, vehicle_hit(s.fire, u.def.kind, al) * _toll(u.ours), "", s.by, s.from); shake(s.p, 9, 0.5, s.by)
		else: g.blast(s.p, 2.6 if arty else 1.8 if s.fire == "shell" else 1.0, 5.0 if arty else 3.6 if s.fire == "shell" else 2.4, null, s.by); shake(s.p, 14, 0.6, s.by)
## Those near a blast duck.
func shake(p: PackedFloat64Array, r: float, k: float, by: String) -> void:
	var ours := by != "theirs"
	for s: Soldier in g.squad:
		if s.out or not s.team or s.ours == ours: continue
		var d := flat(p, s.pos)
		if d < r: s.supp = minf(1.5, s.supp + k * (1 - d / r) * 1.6); s.team.last = now

# ------------------------------------------------------------ vehicles
func _gun(u: Variant) -> Gun:
	var G: Gun = _guns.get(u)
	if not G: G = Gun.new(); G.big = 2 + _r.next() * 4; _guns[u] = G
	return G
func _unit(u: Variant, dt: float) -> void:
	var G := _gun(u); var k: String = u.def.kind; var n := now
	if over or u.out or u.held or u.falling or u.def.get("fly"): return
	if u.threat and n - G.hit_t > 12: u.threat = null
	if k == "rockets": _salvo(u, G, dt); return
	var auto: Variant = AUTO.get(k); var main: Variant = MAIN.get(k)
	if not auto and not main: return
	var amb: Variant = u.def.get("ambush")
	if amb and not G.sprung:
		var v := false
		for x: Variant in g.units:
			if x.def.get("tag") == amb.tag and not x.out and not x.held and not x.arrived and flat(x.pos, u.pos) < amb.r: v = true; break
		if not v and u.hp >= 1: u.aim(null, dt); return
		G.sprung = n; G.big = 3.2; G.next = 0.0
		if v and g.director: g.director.ambushed(k)
	if n > G.next and _looks < 9: G.next = n + 0.45 + _r.next() * 0.25; _pick(u, G, maxf(auto.reach if auto else 0.0, main.reach if main else 0.0))
	var T: Variant = G.target; var sky: String = T if T is String else ""; G.big -= dt
	if T == null or (sky == "" and T.out): G.target = null; G.big = maxf(1.2, G.big); u.aim(null, dt); return
	var man := T as Soldier if sky == "" else null; var m: PackedFloat64Array = u.muzzle(); var p: PackedFloat64Array; var D: float
	if sky == "drone": D = dist3(m, g.drone.p); p = lead(g.drone.p, g.drone.v, D / 850)
	elif sky == "reaper":
		if not g.reaper: G.target = null; return
		D = dist3(m, g.reaper.p); p = lead(g.reaper.p, g.reaper.v, D / 850)
	else:
		p = man.chest if man else T.centre; D = dist3(m, p)
		if not man and T.speed > 1: p = lead(p, PackedFloat64Array([-sin(T.yaw) * T.speed, 0, -cos(T.yaw) * T.speed]), D / 700)
	G.off = u.aim(p, dt)
	if k == "tank" and n - G.since > 1.6 and G.big <= 0 and not _risky(u.ours, m, p) and sky == "" and G.off < 0.03 and D < 260 and D > 25 and _r.next() < dt * 0.5 and w.grid.first(m, p): G.big = main.reload * 1.5; G.t = n; _shoot("shell", m, T, u.ours, u.pos); g.fx.gun(m, u.muzzle_dir()); g.snd.gunfire(m, "tank"); noise(m, 420, u.ours) # what it lost sight of went behind a wall, so the wall goes
	if n - G.since > 1.6 and G.burst <= 0: return
	var hard: bool = sky == "" and not man and (T.def.kind == "tank" or T.def.kind == "howitzer")
	if main and sky == "" and G.big <= 0 and not _risky(u.ours, m, p) and G.off < 0.03 and D < main.reach and D > 12 and (not man or not auto or _r.next() < dt * 0.25): G.big = main.reload * (0.9 + _r.next() * 0.3) * (1.6 if man else 1.0); G.t = n; _shoot("shell", m, T, u.ours, u.pos); g.fx.gun(m, u.muzzle_dir()); g.snd.gunfire(m, "howitzer" if k == "howitzer" else "tank"); noise(m, 420, u.ours)
	if not auto or hard or (sky == "" and D > auto.reach) or G.off > (0.2 if G.burst > 0 else 0.06): return
	G.gap -= dt
	if G.gap > 0: return
	if G.burst <= 0:
		G.burst = floori(auto.burst * (0.7 + _r.next() * 0.6) + 0.5)
		if sky == "reaper": _at_reaper(D)
	G.burst -= 1; G.t = n; G.gap = 1 / auto.rate if G.burst > 0 else auto.rest * (0.8 + _r.next() * 0.6)
	if sky != "":
		var e: float = (flak_stray(D, n - G.found, _night()) if k == "flak" else gun_stray(D, n - G.found)) if sky == "drone" else auto.spread * D * 1.5; var x := p[0] + (_r.next() - 0.5) * e; var y := p[1] + (_r.next() - 0.5) * e; var at := PackedFloat64Array([x, y, p[2] + (_r.next() - 0.5) * e]); var L := dist3(m, at); var d := PackedFloat64Array([(at[0] - m[0]) / L, (at[1] - m[1]) / L, (at[2] - m[2]) / L])
		g.fx.flash(m, d, 1.6); g.fx.tracer(m, d, L, u.ours, 2.2); g.snd.gunfire(m, "heavy" if auto.fire == "heavy" else "flak" if k == "flak" else "autocannon")
		if sky == "drone": _puffs.append(Puff.new(L / 850, at, "round" if auto.fire == "heavy" else "drone"))
		return
	var hit := _r.next() < (0.02 / (1 + (D / 90) * (D / 90)) * _guard(man) * (1.8 if k == "flak" else 1.0) * _heat(man.ours) / 0.7 if man else clampf(0.62 - D / 420, 0.08, 0.6)); _round(m, T, D, hit, auto.spread, auto.fire, u.ours, u.pos, 1.5 if amb and not man and T.def.get("tag") == amb.tag else 1.0)
## Look over what is out there and settle on one thing to shoot at.
func _pick(u: Variant, G: Gun, reach: float) -> void:
	var m := PackedFloat64Array([u.pos[0], u.pos[1] + u.model.height + 0.2, u.pos[2]]); var k: String = u.def.kind; var n := now; var R: Variant = g.reaper; var p: PackedFloat64Array = g.drone.p
	var low: bool = k == "carrier" and not R and p[1] - w.height(p[0], p[2]) < 45
	if (k == "flak" or low) and not g.unseen and not (u.held and u.def.get("startle")) and not u.ours and g.phase == "fly":
		if R:
			if dist3(m, R.p) < 1500: G.target = "reaper"; G.since = n; return
		elif g.drone.armed and not g.drone.crashed and g.flight_t > 1 and (not low or dist3(m, p) < 140) and _spots(u, G, m):
			if not (G.target is String and G.target == "drone"):
				G.gap = 1.1; G.burst = 0
				if n - _warn_t > 8: _warn_t = n; g.say("Heavy machine gun on you. Keep turning" if low else "Flak has seen you. Keep turning", true)
			G.target = "drone"; G.since = n; return
	if G.target is String:
		if n - G.since < 1.2: return
		G.target = null
	# A close look at the few most worth it: vehicles before men, near before far
	var who: Array = []; var far: Array[float] = []; var cars := 0; var at: PackedFloat64Array = u.pos; var amb: Variant = u.def.get("ambush")
	for f: Variant in _foes(u.ours):
		var d := dist3(f.pos, at)
		if not d < reach: continue
		var man := f is Soldier; var lo := cars if man else 0; var hi := who.size() if man else cars; var i := hi
		while i > lo and far[i - 1] > d: i -= 1
		if i - lo >= (2 if man else 3): continue
		who.insert(i, f); far.insert(i, d)
		if man:
			if who.size() - cars > 2: who.pop_back(); far.pop_back()
		elif cars == 3: who.remove_at(3); far.remove_at(3)
		else: cars += 1
	var list: Array[Candidate] = []; var i := -1
	for j in who.size():
		var f: Variant = who[j]; var man := f as Soldier; var danger: bool = man.tube_t > 0 if man else G.from != null and flat(G.from, f.pos) < 12
		list.append(Candidate.new("man" if man else f.def.kind, far[j], _clear(m, man.chest if man else f.centre, f), danger, is_same(f, G.target), not man and (true if f.def.get("fly") else false)))
		if i < 0 and amb and not man and f.def.get("tag") == amb.tag and list[j].seen: i = j
	if i < 0: i = choose_target(k, list, reach)
	if i >= 0:
		if not is_same(G.target, who[i]): G.target = who[i]; G.burst = 0; G.gap = 0.7 + _r.next()
		G.since = n
	elif n - G.since > 5: G.target = null
func _night() -> bool: return w.sky_name == "night"
## A flak crew, or the gunner on a carrier, looking for the drone. Anything solid between them hides it, and so do the crowns of trees; out of sight they soon lose it again.
func _spots(u: Variant, G: Gun, m: PackedFloat64Array) -> bool:
	var p: PackedFloat64Array = g.drone.p; var n := now; var D := dist3(m, p); var dt := minf(1, n - G.looked); var was := G.heed; G.looked = n
	if D > flak_sight(_night()) or not _clear(m, p, u) or w.leafy(m, p):
		if G.heed >= 1: G.lost = n
		G.heed = maxf(0, minf(0.9, G.heed) - dt / 4); return false
	var d: PackedFloat64Array = u.muzzle_dir(); var l := _hyp(d[0], d[2]); var L := flat(m, p); var behind := ((p[0] - m[0]) * d[0] + (p[2] - m[2]) * d[2]) / ((l if l else 1.0) * (L if L else 1.0)) < 0.1
	G.heed = minf(1, G.heed + dt / flak_spot(D, _night(), behind, n - G.lost < 15))
	if G.heed >= 1:
		if was < 1: G.found = n
		return true
	if u.def.kind == "flak" and was < 0.35 and G.heed >= 0.35 and n - _warn_t > 8: _warn_t = n - 6; g.say("Flak is searching for you. Get behind something", true)
	return false
## Bursts all round the aircraft, some of them in the camera's way, and now and then one that finds it.
func _at_reaper(D: float) -> void:
	var R: Variant = g.reaper
	if now - _warned > 14: _warned = now; g.say("Flak! Bank away or knock it out", true)
	for i in 5:
		var f := 0.08 + _r.next() * 0.2 if i < 2 else 0.0; var s := 14 if i < 2 else 34; var t := D / 850 + i * 0.16 + _r.next() * 0.1; var at := lead(R.p, R.v, 0.9)
		for j in 3: at[j] = at[j] + (R.aim[j] - R.p[j]) * f + (_r.next() - 0.5) * s
		_puffs.append(Puff.new(t, at, "show"))
	if _r.next() < reaper_hit(D, R.bank): _puffs.append(Puff.new(D / 850 + 0.5, R.p.duplicate(), "hit"))
## Flak shells reaching the place they were aimed at.
func _burst_puffs(dt: float) -> void:
	for i in range(_puffs.size() - 1, -1, -1):
		var q := _puffs[i]; q.t -= dt
		if q.t > 0: continue
		_puffs.remove_at(i)
		if g.phase != "fly": continue
		if q.kind == "drone" or q.kind == "round":
			var d: Variant = g.drone; var m := flak_miss(d.p, q.at); var shell := q.kind == "drone" # a plain bullet has to touch it
			if shell:
				if _r.next() < 0.3: g.fx.puff(q.at, 0.45)
				if m < 9: g.snd.flak_burst(q.at)
			elif m < 5: g.snd.near_miss(d.p, m)
			if g.reaper or d.crashed or m > flak_reach(shell, _jink) * (5.0 if g.get("hog") else 1.0) or now - _flak_t < 0.25: continue
			_flak_t = now; g.flak_hit(m, not shell)
		elif g.reaper:
			if q.kind == "show": g.fx.puff(q.at, 3.4); g.snd.flak_burst(q.at, true)
			else: g.reaper_hit(0.07 + _r.next() * 0.07)
## Rocket truck: one long salvo at somewhere far off, then quiet while it reloads.
func _salvo(u: Variant, G: Gun, dt: float) -> void:
	var p: PackedFloat64Array = u.pos; var n := now
	if not G.at:
		G.big -= dt
		if G.big > 0 or n < G.next: return
		G.next = n + 1.5; var best: Variant = null; var top := 0; var L := _foes(u.ours)
		for f: Variant in L:
			var d := flat(f.pos, p)
			if (not f is Soldier and f.def.get("fly")) or d < 160 or d > 1500: continue
			var c := 0
			for o: Variant in L:
				if flat(o.pos, f.pos) < 40: c += 1
			if c > top: top = c; best = f
		if not best: return
		G.at = best.pos.duplicate(); G.burst = SALVO; G.since = n
	var to: PackedFloat64Array = G.at; var D := flat(to, p); var off: float = u.aim(PackedFloat64Array([to[0], p[1] + D * 0.55, to[2]]), dt)
	if u.speed > 0.8 or (off > 0.06 and n - G.since < (5 if off == INF else 14)): return
	G.gap -= dt
	if G.gap > 0: return
	G.gap = 0.32; G.burst -= 1; G.t = n; var m: PackedFloat64Array = u.muzzle(); var a := _r.next() * 6.283; var q := 42 * sqrt(_r.next()); var b := PackedFloat64Array([to[0] + cos(a) * q, 0, to[2] + sin(a) * q]); b[1] = w.height(b[0], b[2])
	var s := Shell.new(); s.fire = "arty"; s.p = m.duplicate(); s.a = m; s.b = b; s.T = 1.6 + D / 170; s.by = "ours" if u.ours else "theirs"; s.from = p.duplicate(); s.high = D * 0.24; s.mesh = _missile(m); _shells.append(s); g.fx.backblast(m, u.yaw, 1.6); g.snd.gunfire(m, "rockets"); noise(m, 500, u.ours)
	if G.burst == SALVO - 1 and not u.ours: g.say("Rockets incoming", true)
	if G.burst <= 0: G.at = null; G.big = 38 + _r.next() * 14
## What is in flight, for replays
var rounds: Array:
	get: var l: Array = []; l.append_array(_shells); l.append_array(_nades); return l
func dispose() -> void:
	for n in _nades: _gone(n.mesh)
	for s in _shells: _gone(s.mesh)
	_nades.clear(); _shells.clear(); _pine = null; _rocket = null
	# Things that point at each other would never be let go of
	for t in teams: t.contacts.clear(); t.men.clear()
	for u: Variant in _guns: u.on_bail = Callable()
	_guns.clear(); _duels.clear(); _trails.clear(); _known_ours.clear(); _known_theirs.clear(); _ours.clear(); _theirs.clear()
