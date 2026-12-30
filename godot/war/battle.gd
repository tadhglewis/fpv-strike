class_name Battle
## The war side: one mission from the first launch to the result.
const LOAD := 6 # munitions a dropper carries
const DT := 0.001
const VALUE := {"tank": 500, "apc": 350, "truck": 150, "jammer": 400, "howitzer": 300, "fueltank": 250, "ammo": 200, "heli": 1000, "flak": 450, "rockets": 600, "carrier": 400}
class Bomb:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var mesh: Node3D; var supply := false; var gone := false
class Hit:
	var p: PackedFloat64Array; var unit: Unit = null; var part := ""
var w: BakedMap
var fx: Object
var snd: Object
var mission: Dictionary
var tune: Dictionary
var combat: Combat
var phase := "pick" # pick, fly, lost, review, over
var unseen := false # nobody on the ground shoots at the player, for looking round
var drone: Drone
var units: Array = []
var squad: Array = []
var stock := {"strike": 0, "dropper": 0, "reaper": 0, "warthog": 0, "freestyle": 0}
var reaper: Reaper = null
var hog: Warthog = null # while one is flown, `drone` sits where it is, so that everybody on the ground sees and shoots at it
var bombs: Array[Bomb] = []
var bombs_left := 0
var notes: Array = [] # {text, t, bad}
var score := 0
var kills := 0
var used := 0
var time := 0.0
var clock := 0.0 # seconds since the first launch: the battle does not wait while another drone is chosen, so neither does the medal clock
var flight_t := 0.0
var link := 1.0
var video := 1.0
var jam := 0.0
var lost_t := 0.0
var phase_t := 0.0
var sim_acc := 0.0
var review_at := PackedFloat64Array([0, 0, 0])
var review_text := ""
var cam_mode := "nose"
var rearm := 0.0
var result: Variant = null
var on_phase := Callable()
var r := Rand.Rng.new(4242)
var secondary: Array = [] # [seconds left, what then]
var infinite := false
var alpha := 0.0
var director: Director = null
var reserve: Array = []
var reserve_men: Array = []
var parcels: Array[Node3D] = []
var chop_t := 0.0
var type := "strike"
var armed_at := 0.0
var lights: NightLights = null # headlights and firelight, only after dark
var guide: Object = null # the first flight: set when that is the mission
var burst := 0 # most vehicles the player has knocked out with one shot
var felled := 0 # buildings that have come down
var run := 0
var run_at := -9.0
var refill := {"agm": 0.0, "gbu": 0.0}
var flak := 0.0
var shell := 2.0
var down := "" # what shot this drone down, for the screen after it
var struck := 0
var breaker := "you" # whose blast was the last one
var kills_before := 0
var pre_v := PackedFloat64Array([0, 0, 0])
var pending_what := ""
var crash_t := 0.0
var end_at := -1.0
var primaries: Dictionary: get = _primaries
var spare: int: get = _spare
var rearming: float: get = _rearming

static func dist3(a: PackedFloat64Array, b: PackedFloat64Array) -> float: var x := a[0] - b[0]; var y := a[1] - b[1]; var z := a[2] - b[2]; return sqrt(x * x + y * y + z * z)
static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func at(p: PackedFloat64Array) -> Vector3: return Vector3(p[0], p[1], p[2])
static func friend(d: Dictionary) -> bool: return d.get("friend", false)

func _init(map: BakedMap, effects: Object, sound: Object, m: Dictionary, t: Dictionary, make_guide := Callable()) -> void:
	w = map; fx = effects; snd = sound; mission = m; tune = t; w.set_out(m.get("pad")); if w.gain > 1: lights = NightLights.new(w)
	for k in m.drones: stock[k] = int(m.drones[k])
	drone = Drone.new("strike", tune, w.env)
	for q: Dictionary in m.units:
		var u: Dictionary = q.duplicate()
		if u.has("route"): u.route = u.route.duplicate()
		var x := Unit.new(u, w)
		if m.get("practice"): x.crew = 0 # derelicts
		x.on_crash = _crashed.bind(x)
		if u.get("wait", false): x.group.visible = false; reserve.append(x)
		else: units.append(x)
	var pick := r.next
	for s: Dictionary in m.squads:
		for i in int(s.n):
			var x := Soldier.new(w, s, pick)
			if s.get("wait", false): x.root.visible = false; reserve_men.append(x)
			else: squad.append(x)
	if m.get("shuffle"): var c := (units + reserve).filter(func(u: Unit) -> bool: return u.def.get("tag", "") == m.shuffle); c[int(Rand.any() * c.size())].real = true
	w.dynamic = []; Combat.watch = Unit.watch_for; combat = Combat.new(self)
	if m.has("stages"): director = Director.new(self, m.stages)
	if make_guide.is_valid(): guide = make_guide.call(self)
	_sync_boxes()
	if w.destruction: w.destruction.watch(self)
	if w.city:
		w.city.on_fall = collapsed; w.city.on_cloud = func(p: PackedFloat64Array, v: PackedFloat64Array, k: float) -> void: fx.cloud(p, v, k)
		w.city.on_burn = func(p: PackedFloat64Array, k: float) -> void: fx.burn(p[0], p[1], p[2], k, 0.7, 40)
func say(text: String, bad := false) -> void:
	notes.append({"text": text, "t": time, "bad": bad})
	if notes.size() > 5: notes.pop_front()
func _go(p: String) -> void:
	phase = p; phase_t = 0
	if on_phase.is_valid(): on_phase.call(p)
## Bring on everything a stage was keeping back under this tag
func reveal(tag: String) -> void:
	var u2 := []; var m2 := []
	for u in reserve:
		if u.def.get("tag", "") != tag: u2.append(u); continue
		u.group.visible = true; units.append(u)
	for s in reserve_men:
		if s.squad.get("tag", "") != tag: m2.append(s); continue
		s.root.visible = true; squad.append(s)
	reserve = u2; reserve_men = m2; _sync_boxes()
func _crashed(u: Unit) -> void: var p: PackedFloat64Array = u.centre; say("Helicopter is down"); blast(v3(p[0], w.ground(p[0], p[2]) + 1, p[2]), 22, 13, u, combat.by_of(u)); fx.burn(p[0], p[1] + 0.4, p[2], 3, 0.9); w.add_scorch(p[0], p[2], 13); _sync_boxes()
func marks() -> Array:
	if guide: return guide.marks()
	if director: return director.marks()
	var o := []
	for u in units:
		if not u.out and u.def.get("primary", false): o.append({"p": u.centre, "n": u.name, "r": u.model.radius})
	for s in squad:
		if not s.out and s.squad.get("primary", false): o.append({"p": s.chest, "n": "", "r": 0.8})
	return o
func _sync_boxes() -> void:
	var o := []
	for u in units: o.append_array(u.boxes)
	w.dynamic = o
func _primaries() -> Dictionary:
	var n := 0; var l := 0
	for u in units:
		if u.def.get("primary", false): n += 1; l += 0 if u.out else 1
	for s in squad:
		if s.squad.get("primary", false): n += 1; l += 0 if s.out else 1
	return {"total": n, "left": l}
func _spare() -> int: return stock.strike + stock.dropper + stock.reaper + stock.warthog + stock.freestyle
func _rearming() -> float: return rearm / 3

func launch(kind: String) -> void:
	if stock[kind] <= 0: return
	type = kind; down = ""; struck = 0; _drop_shots(); reaper = null; hog = null
	if kind == "reaper":
		var x := 0.0; var z := 0.0; var n := 0
		for m in marks():
			if not m.get("friend", false): x += m.p[0]; z += m.p[2]; n += 1
		reaper = Reaper.new(w, v3(x / n, 0, z / n) if n else v3(0, 0, 0)); drone.reset(Array(reaper.p)); drone.on_ground = false; link = 1; video = 1; jam = 0; flight_t = 0
	elif kind == "warthog": _scramble()
	else:
		if kind == "freestyle": return
		var h := w.home_at; drone.set_airframe(kind); drone.reset([h[0], h[1] + 0.045 + float(drone.air.get("feet", 0.045)), h[2]], w.heading); w.gather(h[0], h[2])
		bombs_left = LOAD if kind == "dropper" else 0; cam_mode = "nose"; link = 1; video = 1; lost_t = 0; flight_t = 0; rearm = 0
	if not mission.get("practice"): stock[kind] -= 1
	used += 1
	if director: director.launched()
	_go("fly")
func try_arm(c: Object, on := true) -> void:
	var d := drone
	if phase != "fly" or reaper or hog: return
	if not on: d.armed = false; return
	if d.armed or d.crashed: return
	if not c.centering and c.throttle > 0.08: say("Throttle must be down to arm", true); return
	d.armed = true; armed_at = time; snd.beep(1500, 0.08)
## Strike: detonate by hand. Dropper: release one munition.
func fire(bomb := false) -> void:
	if reaper and phase == "fly": _release("gbu" if bomb else "agm"); return
	var d := drone
	if phase != "fly" or d.crashed or bomb or hog: return
	if type == "strike":
		if d.armed and flight_t > 1: _detonate({})
		return
	if bombs_left <= 0: say("No munitions left. Land on the pad to rearm", true); return
	bombs_left -= 1; var b := Bomb.new(); b.supply = director != null and director.supply; b.mesh = VehicleModel.thing(w, "supply") if b.supply else VehicleModel.thing(w, "drop"); var R := d.matrix(); b.p = v3(d.p[0] - R[1] * 0.22, d.p[1] - R[4] * 0.22, d.p[2] - R[7] * 0.22); b.v = v3(d.v[0] - R[1] * 0.4, d.v[1] - R[4] * 0.4, d.v[2] - R[7] * 0.4); w.add_child(b.mesh); b.mesh.position = at(b.p); bombs.append(b); d.set_payload(float(bombs_left) / LOAD); snd.click()
func _release(kind: String) -> void:
	var R := reaper
	if R.cool > 0: return
	if R.left[kind] <= 0: say("No Hellfires left" if kind == "agm" else "No bombs left", true); return
	R.left[kind] -= 1; R.cool = 1.1; var s := Reaper.Shot.new(); s.kind = kind; s.mesh = VehicleModel.thing(w, kind); w.add_child(s.mesh); var v := R.v; s.p = v3(R.p[0], R.p[1] - 1.2, R.p[2]); s.v = v3(v[0], -2, v[2]); s.to = R.lock if R.lock != null and not R.lock.out else null; R.shots.append(s); say("Rifle" if kind == "agm" else "Bomb away"); snd.click()
	if kind == "agm": snd.hellfire()
func _drop_shots() -> void:
	if hog:
		for s in hog.shells: s.mesh.queue_free()
		hog.shells = []
	if reaper == null: return
	for s in reaper.shots: s.mesh.queue_free()
	reaper.shots = []
## Send the Reaper home
func leave(text := "Reaper is heading home") -> void:
	if reaper == null or phase != "fly": return
	if mission.get("free"): _drop_shots(); _end(true); return
	review_at = reaper.aim.duplicate(); review_text = text; _drop_shots(); reaper = null; _go("review")
## The attack aircraft comes in from the side of the pad, already flying, with the enemy ahead of it
func _scramble() -> void:
	var x := 0.0; var z := 0.0; var n := 0
	for m in marks():
		if not m.get("friend", false): x += m.p[0]; z += m.p[2]; n += 1
	var to := v3(x / n, 0, z / n) if n else v3(0, 0, 0); var h := w.home_at; var dx := h[0] - to[0]; var dz := h[2] - to[2]; var l := sqrt(dx * dx + dz * dz)
	if l < 1: dx = 0; dz = 1; l = 1
	hog = Warthog.new(w, v3(clampf(to[0] + dx / l * 850, -950, 950), 0, clampf(to[2] + dz / l * 850, -950, 950)), to); hog.tally = kills
	drone.reset(Array(hog.p)); drone.on_ground = false; drone.armed = true; cam_mode = "chase"; link = 1; video = 1; jam = 0; flight_t = 0; lost_t = 0; review_text = ""
## The end of that flight, one way or another
func recall(text := "Warthog is heading home") -> void:
	if hog == null or phase != "fly": return
	var p := hog.p; review_at = hog.last.duplicate() if hog.last != null and hog.hull > 0 else v3(p[0], w.ground(p[0], p[2]), p[2]); review_text = text; _drop_shots(); hog = null; drone.armed = false; _go("review")
func _wreck(text: String) -> void: var p := hog.p.duplicate(); hog.hull = 0; say(text, true); blast(p, 9, 9); fx.burn(p[0], w.ground(p[0], p[2]) + 0.5, p[2], 2.5, 0.9, 40); recall(text)
## Something found it. It takes a good deal more than a drone does.
func hog_hit(k: float) -> void:
	var was := hog.hull; hog.hull -= k; fx.spark(hog.p, 6); snd.impact(hog.p, "metal", 3); fx.shake = maxf(fx.shake, minf(0.5, k * 4))
	if hog.hull <= 0: down = "Warthog shot down"
	elif was > 0.4 and hog.hull <= 0.4: say("Badly hit. Break off, or it will not get home", true)
func _fly_hog(dt: float, c: Object) -> void:
	var H := hog; var d := drone; flight_t += dt; H.update(dt, c); d.p = H.p.duplicate(); d.v = H.v.duplicate(); var q := H.turned(); d.q = PackedFloat64Array([q.x, q.y, q.z, q.w])
	while H.firing and H.wait <= 0:
		if H.shells.is_empty() and H.rested > 1.5: H.tally = kills
		var s := H.shoot(r.next() + r.next() - 1, r.next() + r.next() - 1); s.mesh = WarthogModel.shell(w); w.add_child(s.mesh); _place(s); fx.shake = maxf(fx.shake, 0.12)
		if H.fired % 2: fx.add(s.p[0], s.p[1], s.p[2], d.v[0] * 0.8, d.v[1] * 0.8, d.v[2] * 0.8, 0.9, 0.3, 1.6, 0.45, 0.45, 0.45, 0.3, 0, 2)
	for s: Warthog.Shell in H.shells.duplicate():
		var steps := ceili(dt / 0.008); s.t += dt; var h: Hit = null
		for i in steps:
			var a := s.p.duplicate(); Warthog.step(s.p, s.v, dt / steps); h = _trace(a, s.p)
			if h: break
		if h: s.p = h.p; _place(s); _burst(s, h)
		else: _place(s)
		if h or s.t > 3: H.shells.erase(s); s.mesh.queue_free()
	if H.rested > 0.6 and H.shells.is_empty() and kills > H.tally: say("%d hit on that pass" % (kills - H.tally)); H.tally = kills
	if H.rounds < Warthog.LOAD and (mission.get("rearm") or mission.get("practice") or infinite):
		if H.rested > 2: H.rounds = minf(Warthog.LOAD, H.rounds + 120 * dt)
	elif H.rounds <= 0 and H.shells.is_empty():
		H.dry += dt
		if H.dry > 4: recall("Out of rounds. Warthog is heading home"); return
	if H.hull < 0.4 and r.next() < dt * 30: fx.add(H.p[0], H.p[1] + 1, H.p[2], 0, 0.5, 0, 2.2, 0.6, 3, 0.05, 0.05, 0.05, 0.6)
	w.gather(H.p[0], H.p[2]); var hit := w.collide(H.p[0], H.p[1], H.p[2], 2.0)
	if H.hull <= 0: _wreck(down)
	elif H.height() < 1.6: _wreck("Flew into the ground")
	elif hit and hit.what != "wire": _wreck("Flew into a tree" if hit.what == "tree" else "Flew into an obstacle")
static func _place(s: Warthog.Shell) -> void: s.mesh.position = at(s.p); s.mesh.quaternion = Quaternion(Vector3.FORWARD, at(s.v).normalized())
## What one shell of the gun is worth against each kind of vehicle. A tank shrugs most of it off in front.
const BITE := {"tank": 0.11, "apc": 0.2, "carrier": 0.24, "howitzer": 0.22, "heli": 0.34}
## A round goes off where it lands. Every third one is big enough to knock a hole in a wall.
func _burst(s: Warthog.Shell, h: Hit) -> void:
	hog.last = h.p.duplicate()
	if h.unit: _chip(h.unit, 0.05 if h.unit.def.kind == "tank" and combat.along(h.unit, drone.p) < -0.55 else BITE.get(h.unit.def.kind, 0.34), "by gunfire")
	blast(h.p, 1.5 if s.heavy else 0.8, 4.2, h.unit, "you", true)
## Damage that comes in many small bites: only says so when a third of the vehicle has gone
func _chip(u: Unit, dmg: float, why: String) -> void:
	if not u.alive: return
	if u.hp <= dmg: damage(u, 2, why); return
	combat.hurt(u, "you", drone.p); var was: float = u.hp; u.hp -= dmg
	if floorf(was * 3) != floorf(u.hp * 3): review_text = "%s damaged %s" % [u.name, why]; say(review_text, true); fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25, u.group)
## Tracers climbing towards the aircraft and shells falling on the village. Neither does any harm.
func _chaos(dt: float) -> void:
	var R := reaper; var z: Variant = mission.get("shelling")
	if z == null or director == null or not director.live or not units.any(func(u: Unit) -> bool: return u.alive and not friend(u.def)): return
	if R:
		flak -= dt
		if flak < 0:
			flak = 0.12 + r.next() * 0.3; var wide := maxf(60, R.width); var g := units.filter(func(u: Unit) -> bool: return not u.out and not friend(u.def) and not u.falling and u.def.kind != "flak" and Director.flat(u.pos, R.aim) < wide); var n := int(r.next() * g.size())
			if n < g.size():
				var u: Unit = g[n]; var a := v3(u.pos[0], u.pos[1] + u.model.height + 0.3, u.pos[2]); var D := dist3(a, R.p)
				for i in 4: var d := v3((R.p[0] - a[0]) / D + (r.next() - 0.5) * 0.3, (R.p[1] - a[1]) / D + (r.next() - 0.5) * 0.3, (R.p[2] - a[2]) / D + (r.next() - 0.5) * 0.3); fx.tracer(v3(a[0] + d[0] * i * 9, a[1] + d[1] * i * 9, a[2] + d[2] * i * 9), d, 330)
	shell -= dt
	if shell < 0:
		shell = 0.8 + r.next() * 2.4; var a := r.next() * 6.283; var q: float = z.r * sqrt(r.next()); var x: float = z.x + cos(a) * q; var y: float = z.z + sin(a) * q
		if not squad.any(func(s: Soldier) -> bool: return sqrt((s.pos[0] - x) ** 2 + (s.pos[2] - y) ** 2) < 14): var p := v3(x, w.ground(x, y), y); fx.explode(p, 1.6 + r.next() * 2); snd.explosion(p, 1.5, 250)
func _fly_reaper(dt: float, c: Object) -> void:
	var R := reaper; var d := drone; var free: bool = true if mission.get("free") else false
	if mission.get("rearm"):
		for k in ["agm", "gbu"]:
			if R.left[k] >= Reaper.STORES[k].load: refill[k] = 0.0; continue
			refill[k] += dt
			if refill[k] > (2.2 if k == "agm" else 6.0 if free else 11.0): refill[k] = 0.0; R.left[k] += 1; snd.beep(1500, 0.05)
	flight_t += dt; R.update(dt, c, units + squad); d.p = R.p.duplicate(); d.v = R.v; d.om.fill(240)
	for s: Reaper.Shot in R.shots.duplicate():
		var a := s.p.duplicate(); R.guide(s, dt)
		if s.kind == "agm" and s.t > 0.3 and s.t < 3.2:
			for i in 3: fx.trail(v3(lerpf(a[0], s.p[0], i / 3.0), lerpf(a[1], s.p[1], i / 3.0), lerpf(a[2], s.p[2], i / 3.0)))
		var h := _trace(a, s.p)
		if h == null and s.t < 25: continue
		R.shots.erase(s); s.mesh.queue_free()
		if h == null: continue
		run = 0; run_at = time; var k0 := kills; var st: Dictionary = Reaper.STORES[s.kind]
		if h.unit: damage(h.unit, 2, "by a Hellfire" if s.kind == "agm" else "by a direct hit")
		blast(h.p, st.size, st.lethal, h.unit)
		if kills > k0 + 1 or (kills > k0 and h.unit == null): say("%d hit" % (kills - k0))
	if not mission.get("rearm") and R.left.agm + R.left.gbu == 0 and R.shots.is_empty():
		R.empty += dt
		if mission.get("practice") or infinite:
			if R.empty > 3: R.empty = 0; R.left = {"agm": Reaper.STORES.agm.load, "gbu": Reaper.STORES.gbu.load}; say("Rearmed"); snd.beep(1200, 0.15)
		elif R.empty > 4: leave("Out of weapons. Reaper is heading home")
static func bomb_step(p: PackedFloat64Array, v: PackedFloat64Array, wind: Array, dt: float) -> void: var ax: float = v[0] - wind[0]; var ay := v[1]; var az: float = v[2] - wind[2]; var k := 0.5 * 1.225 * 0.42 * 0.0062 / 0.5 * sqrt(ax * ax + ay * ay + az * az); v[0] -= ax * k * dt; v[1] -= (ay * k + 9.807) * dt; v[2] -= az * k * dt; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt
## Where a munition let go now would land
func predict() -> PackedFloat64Array:
	var p := drone.p.duplicate(); var v := drone.v.duplicate()
	for i in 700:
		bomb_step(p, v, w.env.wind, 0.02)
		if p[1] < w.ground(p[0], p[2]): break
	return p
## Swept point against everything solid
func _trace(a: PackedFloat64Array, b: PackedFloat64Array) -> Hit:
	var t := 2.0; var o := Hit.new(); var far := dist3(a, b) + 25
	for u in units:
		if absf(u.pos[0] - a[0]) > far or absf(u.pos[2] - a[2]) > far: continue
		for x in u.boxes:
			var q := Colliders.ray_box(x, a, b)
			if q >= 0 and q < t: t = q; o.unit = u; o.part = x.what
	for x in w.grid.near(b[0], b[2], 1.0):
		if x.what == "wire": continue
		var q := Colliders.ray_box(x, a, b)
		if q >= 0 and q < t: t = q; o.unit = null; o.part = x.what
	if t <= 1: o.p = v3(lerpf(a[0], b[0], t), lerpf(a[1], b[1], t), lerpf(a[2], b[2], t)); return o
	var y := w.ground(b[0], b[2])
	if b[1] < y: o.p = v3(b[0], y, b[2]); o.unit = null; o.part = ""; return o
	return null

## A shaped charge's effect depends on where and how squarely it lands; the blast handles everything near by
func _strike_unit(u: Unit, dir: PackedFloat64Array, part: String, heavy: bool) -> void:
	var k: String = u.def.kind; var l := sqrt(dir[0] ** 2 + dir[1] ** 2 + dir[2] ** 2); l = l if l > 0 else 1.0; var fx_ := -sin(u.yaw); var fz := -cos(u.yaw); var along := (dir[0] * fx_ + dir[2] * fz) / l; var dn := -dir[1] / l; var dmg := 1.2; var why := ""
	if k == "tank":
		if part == "cage": dmg = 0.45; why = "set off early by the roof cage"
		elif dn > 0.62: dmg = 1.2 if heavy else 0.62; why = "through the roof"
		elif along > 0.55: dmg = 1.1; why = "into the engine deck"
		elif along < -0.55: dmg = 0.5 if part == "turret" else 0.35; why = "held by the frontal armour"
		else: dmg = 1.05 if absf(along) < 0.42 else 0.55; why = "square into the side" if dmg > 1 else "glanced off the side"
		if not heavy: dmg *= 0.75
	elif k == "heli": why = "tail rotor gone" if part == "tail" or part == "boom" else "into the engines" if part == "engine" else "through the cabin"
	elif k == "carrier": var bars := part == "cage"; dmg = 0.35 if bars else 1.2 if heavy else 0.85 if dn > 0.6 else 0.6; why = "set off early by the bar armour" if bars else "through the roof" if dn > 0.6 else "through the hull"
	elif k == "apc": dmg = 1.2 if heavy else 0.7; why = "through the roof" if dn > 0.6 else "through the hull"
	elif not heavy: dmg = 0.55 if k == "fueltank" else 1.0
	damage(u, dmg, why)
	if not u.out and dmg > 0.3:
		var across := dir[0] * cos(u.yaw) - dir[2] * sin(u.yaw)
		if part == "engine" or (absf(along) > 0.55 and dn < 0.62): u.wound("engine")
		elif absf(across) / l > 0.3: u.wound("left" if across > 0 else "right")
## A hit worth this share of a whole vehicle. by says whose doing it was: only the player's own hits score, and only theirs fill the review.
func damage(u: Unit, dmg: float, why := "", by := "you", from: Variant = null) -> void:
	if not u.alive or dmg <= 0: return
	var C := combat; var mine := by == "you"; var name: String = u.name; var was: float = u.hp; var fly: bool = u.def.has("fly")
	if mine and not u.out: C.hurt(u, by, from if from != null else null if reaper else drone.p)
	u.hp -= dmg
	if u.hp <= 0:
		var ours := friend(u.def); var aboard: int = u.troops; var before: int = C.freed; var left: bool = u.out; u.kill(fx); C.noise(u.pos, 260); var text := "%s %s%s" % [name, "hit" if fly else "lost" if ours else "destroyed", ", " + why if why else ""]
		if C.settle(u):
			_credit(u)
			if not ours: var n := maxi(0, aboard - (C.freed - before)); kills += n; score += 40 * n
		if mine: review_text = text; say(text, ours)
		elif not left: say("%s lost" % name if ours else "Our side knocked out a %s" % name.to_lower(), ours)
		if fly: _sync_boxes(); return
		var c: PackedFloat64Array = u.centre; var k: String = u.def.kind; var full: bool = k == "truck" and int(u.def.get("variant", 0)) != 0
		if mission.get("free") and (k == "ammo" or k == "fueltank" or full): secondary.append([0.25 + r.next() * 0.3, func() -> void: blast(c.duplicate(), 20, 30, null, by)]); _sync_boxes(); return
		var size := 34.0 if k == "fueltank" else 16.0 if k == "ammo" else 9.0 if k == "tank" else 12.0 if full else 4.0; var kill := 17.0 if k == "fueltank" else 13.0 if k == "ammo" else 6.0
		secondary.append([0.35 if k == "tank" else 0.12, func() -> void: blast(c.duplicate(), size, kill, null, by)])
		if k == "ammo":
			for i in 9: secondary.append([0.6 + r.next() * 5, func() -> void: var p := v3(c[0] + (r.next() - 0.5) * 7, c[1], c[2] + (r.next() - 0.5) * 7); fx.explode(p, 1.2); snd.explosion(p, 1.2)])
	else:
		if mine: review_text = "%s damaged%s" % [name, ", " + why if why else ""]; say(review_text, true)
		if floorf(was * 3) != floorf(u.hp * 3) or dmg > 0.2: fx.burn(u.pos[0], u.pos[1] + 1.8, u.pos[2], 0.5, 0, 25, u.group)
	_sync_boxes()
func _credit(u: Unit) -> void:
	var ours := friend(u.def); score += VALUE[u.def.kind] * (-1 if ours else 1)
	if ours: return
	kills += 1
	if time - run_at < 4: run += 1; burst = maxi(burst, run)
## Its crew has left it, so it is out of the fight without burning. Called once by combat.
func abandoned(u: Unit, mine: bool) -> void:
	if not u.alive: return
	if mine: _credit(u); review_text = "%s abandoned by its crew" % u.name
	say("%s abandoned" % u.name, friend(u.def))
func ear(p: PackedFloat64Array) -> float: return 130.0 if reaper else dist3(p, drone.p) if phase == "fly" else 60.0
## A man caught by something the player set off, or by a shell. Nobody scores for one who was already down.
func _fell(s: Soldier, p: PackedFloat64Array, push: float, dead := true, by := "you") -> void:
	var was: bool = s.out
	if by != "you": combat.fall(s, p, by, push); return
	s.hit(p, push, dead)
	if was: return
	if s.yielded or (combat.over and not friend(s.squad)): score -= 200; say("They had given up, -200", true)
	elif friend(s.squad): score -= 200; say("You hit your own people", true)
	else: score += 40; kills += 1
## Flak, or a heavy machine gun, found the drone, miss metres off
func flak_hit(miss: float, gun := false) -> void:
	if hog: hog_hit(0.05 if gun else 0.13); return
	var d := drone; var i := int(r.next() * d.n); var hurt := struck > 0; struck += 1; fx.spark(d.p, 12); snd.impact(d.p, "metal", 3) # the first hit always leaves something to fly on with
	if hurt and (miss < 0.2 or r.next() < 0.4): d.crashed = true; d.armed = false; down = "Shot down by a machine gun" if gun else "Shot down by flak"; say(down, true); return
	d.eff[i] *= 0.6 + r.next() * 0.2; d.w[0] += (r.next() - 0.5) * 9; d.w[2] += (r.next() - 0.5) * 9; say("%s hit. Motor losing thrust" % ("Machine gun" if gun else "Flak"), true)
## Flak found the Reaper
func reaper_hit(k: float) -> void:
	var R := reaper
	if R == null or phase != "fly": return
	var was := R.hp; R.hp -= k; R.jolt = 1; snd.impact(R.p, "metal", 3); snd.flak_burst(R.p, true)
	if R.hp <= 0 and mission.get("free"): R.hp = 1; say("Reaper shot down. The next one is already here", true)
	elif R.hp <= 0: say("Reaper shot down", true); leave("Reaper shot down")
	elif was > 0.35 and R.hp <= 0.35: say("Reaper badly hit. One more pass could finish it", true)
## A building is coming down, with whoever is inside
func collapsed(p: PackedFloat64Array, volume: float, wide: float, within: Callable, count := true, after := 0.5) -> void:
	var by := breaker; fx.douse(func(q: PackedFloat64Array) -> bool: return q[1] > p[1] + 3 and within.call(q))
	if count: felled += 1
	snd.collapse(p, volume); fx.shake = maxf(fx.shake, minf(0.6, volume / (ear(p) + 20))); var n := minf(26, 6 + volume * 0.25)
	for i in ceili(n): secondary.append([0.15 + r.next() * 1.1, func() -> void: var a := r.next() * 6.283; var q := sqrt(r.next()) * wide * 0.7; fx.rubble(v3(p[0] + cos(a) * q, p[1] + 0.5 + r.next() * 2, p[2] + sin(a) * q), 1.8)])
	secondary.append([after, _under.bind(p, wide, within, by)])
func _under(p: PackedFloat64Array, wide: float, within: Callable, by: String) -> void:
	var k := 0
	if w.city: w.fell(v3(p[0], p[1] + 1, p[2]), wide * 0.8)
	for u in units:
		if u.alive and within.call(u.centre): damage(u, 2, "under the rubble", by)
	for m in squad:
		if m.alive and within.call(m.chest): _fell(m, v3(m.pos[0], m.pos[1] + 3, m.pos[2]), 1, true, by); k += 1
	if k: say("%d under the rubble" % k)
## For replays: told where and how big, just before something of the player's goes off
var on_blast := Callable()
## light: a round from the nose gun, many of them a second, so with less smoke and fuss about each
func blast(p: PackedFloat64Array, size: float, lethal: float, direct: Unit = null, by := "you", light := false) -> void:
	if by == "you" and on_blast.is_valid(): on_blast.call(p, size)
	var g := w.ground(p[0], p[2])
	if light: fx.burst(p, p[1] - g < 1.2, direct != null); snd.explosion(p, size * 1.6, -0.55 * ear(p)) # heard nearer than it is, or a pass would be silent from the cockpit
	else: fx.explode(p, size, p[1] - g < 2.5); snd.explosion(p, size)
	combat.noise(p, 90 + size * 22)
	if by == "you": combat.shake(p, lethal * 2.4, 0.7, by)
	if p[1] - g < 2 and (not light or size > 1): w.add_scorch(p[0], p[2], 1.3 + sqrt(size) * 1.1)
	fx.shake = maxf(fx.shake, minf(1, size * 3 / (ear(p) + 4))); var p5 := v3(p[0], p[1] + 0.5, p[2]); var p3 := v3(p[0], p[1] + 0.3, p[2])
	for s in squad.duplicate():
		if not s.alive or time - s.born < 1.2: continue
		var chest: PackedFloat64Array = s.chest; var d := dist3(p, chest)
		if d > lethal * 1.5: continue
		var cover := 1.0 if w.clear(p5, chest) and not w.grid.blocked(p3, chest) else 0.15
		if r.next() < cover * (1 - Rand.smooth(lethal * 0.55, lethal * 1.5, d)): _fell(s, p, 2.2 + 5 * pow(size, 0.3) / (1 + d * 0.5), d < lethal * 0.6 or r.next() < 0.5, by)
		else: s.alert = 8
	for u in units.duplicate():
		if not u.alive or u == direct: continue
		var d := maxf(0, dist3(p, u.centre) - u.model.radius * 0.8); var k: String = u.def.kind; var heavy := lethal >= 30; var reach := lethal if heavy else lethal * 0.45; var soft := 1.2 if heavy else 0.12 if k == "tank" else 0.3 if k == "apc" else 0.45 if k == "carrier" else 1.0
		if d < reach:
			var h := soft * (1 - pow(d / reach, 4 if heavy else 1)) * minf(1.6, size / 2.2)
			if h > 0.12 and light: _chip(u, h * 0.7, "by gunfire")
			elif h > 0.12: damage(u, h if by == "you" else h * 0.3, "by the blast", by, p)
	var D := drone; var dd := dist3(p, D.p)
	if phase == "fly" and reaper == null and hog == null and by != "ours" and dd < lethal * 1.2:
		var k := (1 - dd / (lethal * 1.2)) * 9
		for i in 3: D.v[i] += (D.p[i] - p[i]) / (dd if dd > 0 else 1.0) * k
		D.w[0] += (r.next() - 0.5) * k * 2; D.w[2] += (r.next() - 0.5) * k * 2
		if dd < lethal * 0.5: D.crashed = true; D.armed = false
	breaker = by
	if size >= 0.85: w.damage(p, size, by) # a hand grenade does nothing to a wall
	if director: director.struck(by, p)
func _detonate(hit: Dictionary) -> void:
	var d := drone; var none := hit.is_empty(); var ref: Variant = null if none else hit.get("ref"); var u: Unit = ref if ref is Unit else null; var p: PackedFloat64Array = PackedFloat64Array(d.p if none else hit.p); var dir := pre_v.duplicate(); var what: String = "" if none else hit.what
	d.armed = false; d.crashed = true; review_text = ""; _phase_end(p)
	if u: _strike_unit(u, dir, what, true)
	blast(p, 3.2, 7.5, u)
	if review_text == "": review_text = "%d hit by the blast" % (kills - kills_before) if kills > kills_before else "Hit a tree" if what == "tree" else "Hit a mast" if what == "pole" or what == "mast" else "Hit an obstacle" if not none and what != "ground" and u == null else down if down else "Missed"
func _phase_end(p: PackedFloat64Array) -> void: review_at = p; kills_before = kills; _go("lost")
func shoot_at(s: Soldier) -> void:
	var d := drone; var a: PackedFloat64Array = s.muzzle(); var D := dist3(a, d.p); var sp := d.speed(); var e := 0.012 + sp * 0.0016; var dir := v3((d.p[0] - a[0]) / D + (r.next() - 0.5) * e * 2, (d.p[1] - a[1]) / D + (r.next() - 0.5) * e * 2, (d.p[2] - a[2]) / D + (r.next() - 0.5) * e * 2); fx.flash(a, dir, 0.7); fx.tracer(a, dir, D * 1.6); snd.gunfire(a, "mg" if s.kit.type == "gunner" else "rifle")
	if D < 60 and r.next() < 0.4: snd.near_miss(d.p, 1 + r.next() * 3)
	if r.next() < 0.034 / (1 + (D / 32) ** 2) / (1 + (sp / 9) ** 2):
		if hog: hog_hit(0.02); return
		var i := int(r.next() * d.n); d.eff[i] *= 0.55 + r.next() * 0.3; fx.spark(d.p); say("Hit by small arms. Motor losing thrust", true); snd.click()
		if r.next() < 0.2: d.crashed = true; d.armed = false; down = "Shot down by small arms"

func update(dt: float, c: Object, cam: Vector3) -> void:
	if lights: lights.update(dt, units, fx.burning, cam)
	time += dt; phase_t += dt
	if phase != "pick" or (director and director.live): clock += dt
	var d := drone
	if reaper: snd.listen(reaper.p, "station")
	else: snd.listen(d.p, "air" if phase == "fly" else "ground")
	_chaos(dt)
	if phase == "fly" and reaper: _fly_reaper(dt, c)
	elif phase == "fly" and hog: _fly_hog(dt, c)
	elif phase == "fly": _airborne(dt, c)
	elif guide: guide.after(dt)
	elif phase == "lost" and phase_t > 0.75: _go("review")
	elif phase == "review" and phase_t > 5 and bombs.is_empty(): next()
	var due := []; var later := []
	for s in secondary:
		s[0] -= dt
		if s[0] <= 0: due.append(s)
		else: later.append(s)
	secondary = later
	for s in due: s[1].call()
	w.took("flight")
	if bombs.size(): _fall(dt)
	w.took("bombs"); var fighting: bool = director == null or director.live; var see: Vector3 = w.eye if w.focus != null else cam
	if fighting:
		var moved := false
		for u in units:
			u.update(dt, time, units, fx); moved = moved or u.speed > 0.05
			if u.falling and phase != "fly": review_at = u.pos.duplicate()
			if u.def.has("fly") and u.alive and not u.arrived:
				chop_t -= dt
				if chop_t < 0:
					chop_t = 0.062
					if ear(u.pos) < 900: snd.rotor(u.pos)
		if moved: _sync_boxes()
	_engines()
	w.took("units")
	for s in squad: s.update(dt, self, see)
	w.took("squad")
	if fighting: combat.update(dt)
	w.took("combat"); w.collapse(dt); w.took("collapse"); fx.update(dt, see); w.took("effects")
	if director: director.update(dt)
	_check_end()
func _airborne(dt: float, c: Object) -> void:
	var d := drone; d.rc_roll = c.roll; d.rc_pitch = c.pitch; d.rc_yaw = c.yaw; d.rc_throttle = c.throttle
	if link < 0.04: d.rc_roll = 0; d.rc_pitch = 0; d.rc_yaw = 0
	w.gather(d.p[0], d.p[2])
	if infinite or mission.get("practice"): d.soc = maxf(d.soc, 0.75)
	var fol := w.foliage(d.p[0], d.p[1], d.p[2]); d.impact = {}; sim_acc = minf(sim_acc + dt, 0.05); pre_v = d.v.duplicate(); var hit := {}
	while sim_acc >= DT:
		sim_acc -= DT; var a := d.v[0]; var b := d.v[1]; var e := d.v[2]; d.step()
		if fol > 0:
			for i in 3: d.v[i] *= 1 - fol * 2.4 * DT; d.w[i] += (r.next() - 0.5) * fol * 0.5 * minf(1, d.speed() / 6)
		if not d.impact.is_empty() and type == "strike" and flight_t > 1.5 and d.impact.speed > 2.6 and d.impact.what != "wire" and d.impact.what != "glass": hit = d.impact; pre_v = v3(a, b, e); break
	alpha = sim_acc / DT
	if d.armed: flight_t += dt
	var im := d.impact
	if not hit.is_empty(): _detonate(hit)
	elif not im.is_empty() and im.speed > 1.5:
		fx.spark(im.p, 5); snd.crash(im.p, im.what, im.speed)
		if im.what == "wire": d.w[0] += (r.next() - 0.5) * 30; d.w[2] += (r.next() - 0.5) * 30; say("Hit a power line", true)
		if d.crashed: pending_what = im.what
	if phase == "fly": _fly(dt)
	var agl := d.p[1] - w.ground(d.p[0], d.p[2])
	if d.armed and agl < 2.6 and d.om[0] * float(d.air.propD) > 88 and Rand.any() < dt * 26 * (1 - agl / 2.6): fx.dust(d.p[0], d.p[1] - agl, d.p[2], 0.8, (Rand.any() - 0.5) * 7, (Rand.any() - 0.5) * 7)
## Everything let go of by a dropper, on its way down
func _fall(dt: float) -> void:
	for b: Bomb in bombs.duplicate():
		var steps := ceili(dt / 0.008)
		for i in steps:
			var a := b.p.duplicate(); bomb_step(b.p, b.v, w.env.wind, dt / steps); var h := _trace(a, b.p)
			if h == null: continue
			b.gone = true
			if b.supply:
				parcels.append(b.mesh); b.mesh.position = Vector3(h.p[0], h.p[1] + 0.07, h.p[2]); fx.dust(h.p[0], h.p[1], h.p[2], 0.7)
				if director: director.landed(h.p)
				break
			b.mesh.queue_free(); var k0 := kills; review_text = ""
			if h.unit: _strike_unit(h.unit, b.v, h.part, false)
			blast(h.p, 1.5, 6, h.unit)
			if kills > k0 and review_text == "": say("%d down" % (kills - k0))
			break
		if not b.gone: b.mesh.position = at(b.p); b.mesh.quaternion = Quaternion(Vector3.DOWN, at(b.v).normalized())
	bombs = bombs.filter(func(b: Bomb) -> bool: return not b.gone)
func _signal(ant: PackedFloat64Array) -> float:
	var D := dist3(drone.p, ant); var los := w.clear(ant, drone.p); var walls := 0.12 if not los or w.grid.blocked(ant, drone.p) else 0.0; return 1.12 - pow(D / 2600, 1.5) - (0.0 if los else 0.16 + 0.55 * Rand.smooth(250, 1400, D)) - walls * Rand.smooth(80, 700, D)
func _fly(dt: float) -> void:
	if guide: guide.update(dt)
	if phase != "fly": return
	var d := drone; var h := w.home_at; var rl: Variant = mission.get("relay"); jam = 0
	for u in units:
		if u.alive and u.def.kind == "jammer": jam = maxf(jam, 1 - Rand.smooth(40, 330, dist3(d.p, u.pos)))
	# Terrain between you and the antenna costs far more video than distance does
	var base := _signal(v3(h[0] + 5, h[1] + 7, h[2] + 5))
	if rl != null: base = maxf(base, _signal(v3(rl[0], w.ground(rl[0], rl[1]) + 140, rl[1])))
	var q := maxf(base - jam * 0.7, minf(base, 0.24)); var flick := (r.next() - 0.5) * 0.4 * (1 - clampf(q, 0, 1)); video += (clampf(q + flick, 0, 1) - video) * minf(1, dt * 7); link += (clampf(q + 0.28, 0, 1) - link) * minf(1, dt * 4)
	if not w.in_bounds(d.p[0], d.p[2]): video = 0; link = 0
	lost_t = lost_t + dt if video < 0.05 else 0.0
	if lost_t > 2.5: review_text = "Video link lost"; d.armed = false; d.crashed = true; say(review_text, true); _phase_end(d.p.duplicate()); return
	if d.crashed:
		lost_t += dt; review_text = "Crashed into a tree" if pending_what == "tree" else "Caught a power line" if pending_what == "wire" else down if down else "Drone lost"
		if type == "strike" and flight_t > 1.5: _detonate({}); return
		crash_t += dt
		if crash_t > 1.6: crash_t = 0; say(review_text, true); _phase_end(d.p.duplicate())
		return
	crash_t = 0
	if d.vbat / float(d.air.cells) < 3.05 and d.soc < 0.06: d.armed = false; say("Battery empty", true)
	# Rearm on the pad
	var worst := 1.0
	for e in d.eff: worst = minf(worst, e)
	if type == "dropper" and d.on_ground and Director.flat(d.p, h) < 4 and (bombs_left < LOAD or d.soc < 0.9 or worst < 1) and flight_t > 3:
		rearm += dt
		if rearm > 3: rearm = 0; bombs_left = LOAD; d.set_payload(1); d.soc = 1; d.eff.fill(1); struck = 0; say("Rearmed, fresh battery and new props" if worst < 1 else "Rearmed, fresh battery"); snd.beep(1200, 0.15)
	else: rearm = 0
## Tell the sound which engines run, and how hard
func _engines() -> void:
	snd.fires(fx.burning)
	for b in bombs: snd.flyer(b, b.p, "bomb")
	for u in units:
		if u.def.has("fly"):
			if (u.alive and not u.arrived and not u.held) or u.falling: snd.engine(u, u.pos, "heli", 1.0 if u.falling else 0.5, u.speed)
			else: snd.engine_off(u)
			continue
		if u.out or not u.crew or u.held: snd.engine_off(u, u.out)
		elif u.def.has("route") or u.def.has("track"): snd.engine(u, u.pos, u.def.kind, minf(1, 0.15 + u.speed / 9), u.speed, maxf(u.driver.spin if u.driver else 0.0, 0.5 if u.bogged and not u.immobile else 0.0))
func next() -> void:
	if not _check_end(true): _go("pick")
## It is decided, but you are still up there: a few seconds to watch the last hit go up, longer while something is falling or on its way down. True while there is more to see.
func _watching(win: bool, reason := "") -> bool:
	if phase != "fly": return false
	if end_at < 0:
		end_at = time
		if not win and reason: say(reason, true)
	var t := time - end_at; return t < (8 if win else 5) or (t < (12 if win else 10) and ((w.destruction != null and w.destruction.busy) or (w.city != null and w.city.busy) or bombs.size() > 0 or (reaper != null and reaper.shots.size() > 0)))
func _check_end(force := false) -> bool:
	if guide:
		if guide.over and phase == "lost": _end(true, "", {"time": guide.flown})
		return phase == "over"
	if phase == "over" or (mission.get("practice") and not force): return phase == "over"
	var D := director; var after := phase == "lost" or phase == "review" or secondary.size() > 0
	if D:
		if not force and (after or units.any(func(u: Unit) -> bool: return u.falling)): return false
		if D.state and not force and _watching(D.state == "win", D.why): return false
		if D.state: _end(D.state == "win", D.why); return true
		if phase != "fly" and spare - int(stock.warthog) <= 0 and bombs.is_empty():
			if D.resupply() or stock.warthog > 0: return false
			_end(D.safe, "" if D.safe else "You are out of drones."); return true
		return false
	var p := primaries
	if mission.get("practice"):
		if p.left == 0: _end(true); return true
		return false
	if after and not force: return false
	if p.left == 0:
		if not force and _watching(true): return false
		_end(true); return true
	if phase != "fly" and spare <= 0 and bombs.is_empty(): _end(false); return true
	return false
func _end(win: bool, reason := "", more := {}) -> void:
	var left := spare - int(stock.warthog); var p := primaries; var won: Variant = director.won if director else mission.get("won"); result = {"win": win, "score": score + (left * 150 if win and not mission.get("practice") else 0), "time": clock, "used": used, "kills": kills, "text": (won if won != null else "Every objective is down.") if win else reason if reason else "%d of %d targets are still standing." % [p.left, p.total] if p.left else ""}
	result.merge(more, true); drone.armed = false; _go("over")
func dispose() -> void:
	if lights: lights.queue_free()
	combat.dispose()
	for u in units: snd.engine_off(u)
	w.rebuild(); _drop_shots()
	for u in units + reserve: u.dispose()
	for s in squad + reserve_men: s.dispose()
	for p in parcels: p.queue_free()
	for b in bombs: b.mesh.queue_free()
	fx.clear(); w.dynamic = []; w.set_out(null)
	# These all point back here, and things that point at each other are never let go of
	combat = null; director = null; lights = null; units.clear(); reserve.clear(); squad.clear(); reserve_men.clear(); parcels.clear(); bombs.clear(); secondary.clear()
