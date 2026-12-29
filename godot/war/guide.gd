class_name Guide
## Helps the player through the first flight. Each step waits for the player; whoever is stuck gets a hand on the sticks, a little at first and as much as it takes in the end. A crash puts you back in the air where you were.
const CRUISE := 27.0
const HIGH := 40.0
const NORTH := [0.0, -118.0]
## Seconds without getting anywhere before help begins, and how long it takes to come in fully
const PATIENCE := 16.0
const EASE := 9.0
static func _cue(text: String, push: Array) -> Dictionary: return {"text": text, "push": push.map(func(p: Array) -> Dictionary: return {"axis": p[0], "dir": p[1]})}
static var UP := _cue("CLIMB", [["throttle", 1]])
static var DOWN := _cue("LOWER", [["throttle", -1]])
static var RIGHT := _cue("TURN", [["yaw", 1]])
static var LEFT := _cue("TURN", [["yaw", -1]])
static var AHEAD := _cue("FORWARD", [["pitch", 1]])
static var DIVE := _cue("DIVE", [["throttle", -1], ["pitch", 1]])
static var START := _cue("MOTORS ON", [["arm", 1]])
## What to push for the lines that ask for something
static var CUES := {"arm": START, "armKey": START, "lift": UP, "climb20": UP, "higher": UP, "low": UP, "nearGround": UP, "high": DOWN, "gently": _cue("LET GO", []), "turnRight": RIGHT, "turnLeft": LEFT, "lookRight": RIGHT, "lookLeft": LEFT, "onward": AHEAD, "road": AHEAD, "slow": _cue("SLOW DOWN", [["pitch", -1]]), "plunge": DIVE}

var g: Battle
var coach := Coach.new()
var input := "keys" # where the controls come from, set each frame
var arm_switch := true # a radio without a switch for it arms from the keyboard
var cue: Variant = null # what to push right now, for the picture on screen
var raw := {"throttle": 0.5, "yaw": 0.0, "pitch": 0.0, "roll": 0.0}
var help := 0.0 # 0 leaves the player alone, 1 flies the step for them
var fails := 0
var crashes := 0
var hit_at := 0.0 # speed of the hit, in metres a second
var flown := 0.0 # seconds of flight, results left out
var over := false # set once the hit has been watched for long enough
var pace := 1.0 # slow motion: 1 is ordinary time
var look: Variant = null # a camera outside the drone, for the hit and what follows
var _stage := ""
var _age := 0.0
var _mem := {"t": 0.0, "n": 0}
var _best := INF
var _idle := 0.0
var _task := {"done": 0.0, "say": "", "gap": 0.0}
var _safe: Variant = null
var _safe_t := 0.0
var _near := INF
var _grace := 0.0
var _burst := 0
var _sunk := 0.0
var _show_t := 0.0
var _doing := 0.0 # how long the right thing has been held: the picture goes once it is plain they have it
var _told := false
var at: String:
	get: return g.director.stage.id
var truck: Unit:
	get: return _truck()
var goal: Dictionary:
	get: return g.director.stage.goals[0]

func _init(game: Battle) -> void: g = game; coach.words = Director.book.words; var calm := BakedMap.Air.new(); calm.map = g.w; calm.wind = [0.0, 0.0, 0.0] as Array[float]; calm.gust = 0.0; g.drone.env = calm # only for its own drone
func _truck() -> Unit:
	for u: Unit in g.units:
		if u.def.get("tag", "") == "fuel": return u
	return null
static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func flat(a: Variant, b: Variant) -> float: return Coach.hyp(a[0] - b[0], a[2] - b[2])
static func angle_to(e: Coach.Eye, x: float, z: float) -> float: var s := Coach.seen(e, x, z); return atan2(s[1], s[0]) * 57.3
func _line(text: String, urgent := false) -> Dictionary: return {"who": "coach", "text": text, "rank": "urgent"} if urgent else {"who": "coach", "text": text}
func _eye() -> Coach.Eye:
	var d := g.drone; var R := d.matrix(); var l := Coach.hyp(R[2], R[8]); l = l if l > 0 else 1.0; var e := Coach.Eye.new(); e.p = d.p; e.v = d.v; e.agl = d.p[1] - g.w.ground(d.p[0], d.p[2]); e.up = R[4]; e.nose = v3(-R[2] / l, 0, -R[8] / l); e.mode = d.mode; e.armed = d.armed; e.grounded = d.on_ground; e.input = input; e.home = g.w.home_at; e.run = null; e.tricks = []; e.ground = g.w.ground; return e
## A new step says what it wants at once, over whatever Wren was still saying about the last one
func _open() -> void:
	var w: String = {"up": "climb20", "right": "lookRight", "left": "lookLeft", "high": "higher", "dive": "plunge"}.get(_stage, "")
	if w == "": return
	var l := coach.praise(w, input)
	if l != "": g.director.say(_line(l, g.director.who == "coach"))
static func _base(o: Dictionary, more: Dictionary) -> Dictionary: o.merge(more, true); return o
## What this step asks for, and how far along it is
func _judge(e: Coach.Eye, dt: float) -> Dictionary:
	var q := goal; var id := at; var up := Coach.ready(e); var p := v3(0, 0, 0)
	if q.has("at"): p = v3(q.at[0], e.ground.call(q.at[0], q.at[1]) + float(q.get("up", 0)), q.at[1])
	if id == "after": return {"done": 0.0, "say": "", "gap": 0.0}
	if id != "arm" and up: return _base(up, {"gap": 1e3, "aim": v3(e.p[0], e.p[1] + 6, e.p[2])})
	match id:
		"arm": return _base(Coach.skill(e, q, _mem, dt), {"gap": 1.0})
		"up", "high":
			var s := Coach.skill(e, q, _mem, dt); return {"done": s.done, "say": "higher" if id == "high" else "climb20", "cue": UP, "gap": (float(q.up) - e.agl) * 3, "aim": v3(e.p[0], e.ground.call(e.p[0], e.p[2]) + float(q.up) + 4, e.p[2])}
		"right", "left":
			var a := angle_to(e, p[0], p[2]); var off := absf(a); _mem.t = _mem.t + dt if off < 14 else 0.0
			return {"done": 1.0 if _mem.t > 0.35 else 0.0, "say": ("lookRight" if id == "right" else "turnRight") if a > 0 else "lookLeft" if id == "left" else "turnLeft", "cue": null if off < 14 else RIGHT if a > 0 else LEFT, "gap": off, "aim": v3(p[0], e.p[1], p[2]), "v": 0.0}
		"dive":
			var D := flat(e.p, p); var a := angle_to(e, p[0], p[2])
			if D < q.r and e.agl < q.up + 9: return {"done": 1.0, "say": "whatADrop", "gap": 0.0}
			var slope := (e.p[1] - p[1]) / maxf(1, D); var base := {"done": 0.0, "gap": Coach.hyp(D, e.p[1] - p[1]), "aim": p, "v": 15.0}
			if e.agl < 4 and e.v[1] < 1: return _base(base, {"say": "nearGround", "now": true})
			if D > 8 and absf(a) > 24: return _base(base, {"say": "turnRight" if a > 0 else "turnLeft"})
			return _base(base, {"say": "plunge", "cue": AHEAD if slope < 0.12 else DIVE})
		"strike":
			var u := _truck()
			if u == null: return {"done": 0.0, "say": "", "gap": 0.0}
			var c: PackedFloat64Array = u.centre; var D := flat(e.p, c); var a := angle_to(e, c[0], c[2]); var t := D / 18; var want := c[1] + clampf((D - 12) * 0.22, 0, 14); var dy := e.p[1] - want
			var base := {"done": 0.0, "gap": D, "aim": v3(c[0] - sin(u.yaw) * u.speed * t, want, c[2] - cos(u.yaw) * u.speed * t), "v": 19.0}
			if e.agl < 1.6 and dy < 0: return _base(base, {"say": "nearGround", "now": true})
			if absf(a) > (20 if D > 40 else 32): return _base(base, {"say": "missed" if _mem.n else "turnRight" if a > 0 else "turnLeft", "cue": RIGHT if a > 0 else LEFT})
			return _base(base, {"say": "aim", "cue": DIVE if dy > 3 else UP if dy < -3 else AHEAD})
	# Along the road, from marker to marker
	var D := flat(e.p, p); var base := {"gap": D, "aim": p, "v": 16.0}
	if D < q.r: return _base(base, {"done": 1.0, "say": "there"})
	var s := Coach.lead(e, p[0], p[2])
	if e.agl < 14: return _base(base, {"done": 0.0, "say": "low", "now": true})
	return _base(base, {"done": 0.0, "now": s.now, "say": "road" if s.say in ["slow", "", "onward"] else s.say})

## Each frame in the air
func update(dt: float) -> void:
	var d := g.drone; var D := g.director; var u := _truck()
	if u: u.on_bail = Callable()
	d.soc = maxf(d.soc, 0.75)
	if d.crashed: return
	d.eff.fill(1.0)
	if _stage != at: _stage = at; _age = 0; _mem = {"t": 0.0, "n": 0}; _best = INF; _near = INF; _idle = PATIENCE - 6 if help > 0.5 else 0.0; fails = 0; _told = false; _open()
	var e := _eye(); var t := _judge(e, dt); _task = t; flown += dt; _age += dt; _grace -= dt
	# Help comes to whoever has got nowhere for a while, or has crashed a few times here
	if t.gap < _best - 4:
		_best = t.gap
		if help < 0.1 or (cue != null and cue.push.any(_held)): _idle = maxf(0, _idle - 4)
	_idle = minf(PATIENCE + EASE + 1, _idle + dt); var want := maxf(clampf((_idle - PATIENCE) / EASE, 0, 1), clampf((fails - 1) * 0.34, 0, 1)); help += (want - help) * minf(1, dt * 2)
	if help > 0.95 and not d.armed: d.armed = true; g.armed_at = g.time
	# Somewhere safe to come back to
	if e.agl > 8 and d.armed:
		_safe_t -= dt
		if _safe_t < 0: _safe_t = 1; _safe = d.p.duplicate()
	if _stage == "strike" and u and not u.out: _close(u, dt)
	else: pace += (1 - pace) * minf(1, dt * 6)
	_doing = _doing + dt if cue != null and cue.push.size() and cue.push.all(_held) else 0.0
	# One voice at a time: Wren waits for the radio, unless it cannot wait
	var say: String = t.say; var now: bool = t.get("now", false)
	if say == "arm" and not arm_switch: say = "armKey"
	if help > 0.5 and not _told: _told = true; say = "hands"
	var show: Variant = t.cue if t.has("cue") else CUES.get(say)
	if not is_same(show, cue):
		_show_t -= dt
		if _show_t < 0: cue = show; _show_t = 0.25; _doing = 0
	if CUES.has(say) and CUES[say].push.size() and CUES[say].push.all(_held): say = "" # already at it, nothing to say
	if t.done < 1 and (D.line == "" or now):
		var l := coach.step(say, now, input, dt)
		if l != "": D.say(_line(l, now))
## The last stretch: time slows as the truck fills the picture, and near enough counts
func _close(u: Unit, dt: float) -> void:
	var d := g.drone; var c: PackedFloat64Array = u.centre; var x := d.p[0] - c[0]; var y := d.p[1] - c[1]; var z := d.p[2] - c[2]; var D := sqrt(x * x + y * y + z * z); var away := (x * d.v[0] + y * d.v[1] + z * d.v[2]) / (D if D > 0 else 1.0); _near = minf(_near, D)
	if D < 60 and d.speed() > 3: hit_at = d.speed()
	var slow := 0.45 if D < 34 and away < -6 else 1.0; pace += (slow - pace) * minf(1, dt / pace * 7)
	if D < 5.5 and away > 0: g.fire(); return
	if _near < 25 and D > _near + 20: _near = D; _mem.n = 1; fails += 1
## Director asks how a step is going: 1 is done
func skill() -> float:
	var u := _truck()
	if u and u.out: return 1.0
	if _stage != at or g.phase != "fly": return 0.0
	var t := _task
	if t.done >= 1 and goal.kind == "skill" and goal.skill == "face" and _age < 4.5: return 0.0 # long enough to have been told what to do, and to have looked
	if t.done >= 1 and t.say != "":
		var l := coach.praise(t.say, input)
		if l != "" and g.director.line == "": g.director.say(_line(l))
	return t.done

## The controls, once a frame before the drone moves. The switches do one thing here: start the motors.
func drive(c: Object, has_switch: bool) -> void:
	g.drone.mode = "assist"; input = "keys" if c.source == "keyboard" else "pad" if c.centering else "radio"; arm_switch = input != "radio" or has_switch
	for e: Dictionary in c.events:
		if e.name == "arm" and e.on: g.try_arm(c, true)
	_steer(c)
## Between the sticks and the drone, always in assist: softer than the real thing, and a helping hand when one is due
func _steer(c: Object) -> void:
	var d := g.drone; var t := _task; raw = {"throttle": c.throttle, "yaw": c.yaw, "pitch": c.pitch, "roll": c.roll}
	if not d.armed or d.crashed: return
	if not d.on_ground: Flight.steady(d, c)
	if raw.pitch > -0.05: c.pitch = maxf(c.pitch, -0.1 if _stage == "strike" else -0.25) # braking tips the camera up, so not so hard that the view is all sky
	var free := absf(c.throttle - 0.5) < 0.05; var steep := _stage == "dive" or _stage == "strike"; var agl := d.p[1] - g.w.ground(d.p[0], d.p[2])
	if not steep: c.throttle = 0.5 + (c.throttle - 0.5) * (0.7 if _stage == "high" else 0.45)
	c.pitch = clampf(c.pitch, -0.5, 0.65 if steep else 0.36); c.roll = clampf(c.roll, -0.5, 0.5); c.yaw *= 0.5
	# Hands off the throttle, it keeps its height over the ground along the road
	if free and t.say == "road": c.throttle = 0.5 + clampf((CRUISE - agl) * 0.03, -0.15, 0.2)
	if _grace > 0: c.throttle = 0.5; c.pitch = 0.0; c.roll = 0.0; c.yaw = 0.0
	if not t.has("aim"): return
	var aim: PackedFloat64Array = t.aim; var e := _eye(); var far := Coach.hyp(aim[0] - e.p[0], aim[2] - e.p[2]); var a := angle_to(e, aim[0], aim[2]); var off := absf(a)
	# Turning settles on what there is to look at, and stays on it while flying there
	if goal.has("at") and far > 25 and _stage != "arm":
		if absf(raw.yaw) < 0.08:
			if off < 32: c.yaw = clampf(a / 57.3 * 0.9, -0.3, 0.3)
		elif raw.yaw * a > 0: c.yaw *= clampf(off / 28, 0.3, 1)
	var pull := lerpf(0.62, 0.2, far / 90) if _stage == "strike" and _truck() and far < 90 and off < 38 else 0.0; var k := maxf(help, pull)
	if k < 0.02: return
	var h := _pilot(d, e, aim, t.get("v", 0.0), _stage == "strike"); c.roll = lerpf(c.roll, h.roll, k); c.pitch = lerpf(c.pitch, h.pitch, k); c.yaw = lerpf(c.yaw, h.yaw, k); c.throttle = lerpf(c.throttle, h.throttle, k)
## A calm pair of hands: turn to it, go to it, at the right height
static func _pilot(d: Drone, e: Coach.Eye, aim: PackedFloat64Array, vmax: float, ram := false) -> Dictionary:
	var s := Coach.seen(e, aim[0], aim[2]); var a := atan2(s[1], s[0]); var v: float = minf(vmax, vmax if ram else s[2] * 0.8) * clampf(1.3 - absf(a) * 1.4, 0, 1); var f := d.v[0] * e.nose[0] + d.v[2] * e.nose[2]; var r := -d.v[0] * e.nose[2] + d.v[2] * e.nose[0]; var t := maxf(0.6, s[2] / maxf(4, v)); var vy := clampf((aim[1] - d.p[1]) / t * 1.15, -7, 5)
	return {"yaw": clampf(a * 1.1, -0.6, 0.6) if s[2] > 1.5 or vmax == 0 else 0.0, "pitch": clampf((v - f) * 0.09 + v * 0.016, -0.6, 0.6), "roll": clampf(-r * 0.09, -0.5, 0.5), "throttle": clampf(0.5 + vy / (18 if vy > 0 else 14), 0, 1)}

## Each frame while the drone is gone: another one after a crash, or the fire, seen from outside
func after(dt: float) -> void:
	var u := _truck(); var t := g.phase_t; var d := g.drone
	if g.phase == "over":
		if look != null: look.angle += dt * 0.05; var k := minf(dt * 5, 7 - _sunk); _sunk += k; look.at.y -= k; look.height += k # lifts the fire clear of the results
		if u: g.fx.blaze(u.centre, dt)
		return
	if g.phase != "lost": return
	if u and not u.out and _stage == "strike" and flat(g.review_at, u.pos) < 10: g.damage(u, 2, "by the blast")
	if u == null or not u.out:
		pace = 1
		if t < 1.1: return
		crashes += 1; fails += 1; g.launch("strike"); _back(); return
	var c: PackedFloat64Array = u.centre
	if look == null:
		var from := atan2(d.p[0] - c[0], d.p[2] - c[2])
		if t < 0.12: pace = 0.5; return
		g.director.hush(1.2); look = {"at": Vector3(c[0], c[1] + 2, c[2]), "dist": 27.0, "height": 5.0, "angle": _view(c, from), "fov": 50.0}
	# The hit throws up earth. Then the load goes, in two balls of fire over the truck, and burns under a black column
	if _burst < 2 and t > 0.4 + _burst * 0.7:
		var k := _burst; _burst += 1; var p := v3(c[0] + k * 2, c[1] + 2.5, c[2] - k); g.fx.blaze(c, 0, 1, true); g.fx.explode(p, 2.5 if k else 5.0, false); g.snd.explosion(p, 7 if k else 14); g.fx.shake = maxf(g.fx.shake, 0.6)
	if _burst: g.fx.blaze(c, dt, maxf(1, 1.7 - (t - 0.4) * 0.35))
	pace = 0.35 if t < 1.1 else minf(1, pace + dt * 0.9); look.angle += dt * 0.09; look.dist += dt * 1.1; look.height += dt * 0.5; look.at.y = minf(c[1] + 6, look.at.y + dt * 0.8)
	if t > 10.5: over = true
## Which side to watch from: near the way it came in, with nothing in between
func _view(c: PackedFloat64Array, from: float) -> float:
	for o: float in [0.6, -0.6, 1.1, -1.1, 0.2, 1.7, -1.7, 2.6]:
		var clear := true
		for q: float in [-0.1, 0.25, 0.6, 0.95]:
			var a := from + o + q; var x := c[0] + sin(a) * 34; var z := c[2] + cos(a) * 34
			if not g.w.sees(v3(x, maxf(c[1] + 8, g.w.ground(x, z) + 2), z), v3(c[0], c[1] + 2, c[2])): clear = false; break
		if clear: return from + o
	return from + 0.6

## In the air again where it went wrong, facing what is next
func _back() -> void:
	var w := g.w; var d := g.drone; var id := at; var u := _truck()
	if id == "arm" or (id == "up" and _safe == null): var h: PackedFloat64Array = w.home_at; d.reset([h[0], h[1] + 0.09, h[2]], w.d.pad.yaw); d.armed = id != "arm"; _coming(); return
	var s: PackedFloat64Array = _safe if _safe != null else w.home_at; var x := s[0]; var z := s[2]; var high := HIGH if id == "dive" else CRUISE
	if id == "dive": x = NORTH[0]; z = NORTH[1]
	if id == "strike" and u: var l := Coach.hyp(u.pos[0] - NORTH[0], u.pos[2] - NORTH[1]); l = l if l > 0 else 1.0; x = u.pos[0] + (NORTH[0] - u.pos[0]) / l * 115; z = u.pos[2] + (NORTH[1] - u.pos[2]) / l * 115; high = 22
	if id == "up": high = 6
	var to: Variant = u.pos if id == "strike" and u else [goal.at[0], 0, goal.at[1]] if goal.has("at") else [x, 0, z - 1]; d.reset([x, w.ground(x, z) + high, z], atan2(x - to[0], z - to[2])); d.armed = true; d.on_ground = false
	d.om.fill(sqrt(d.m * 9.80665 / d.n / d.kT)); d.rc_s[3] = 0.5; d.mode = "assist"; g.flight_t = 2; w.gather(x, z); _coming()
func _coming() -> void:
	_grace = 0.8; _idle = minf(_idle, PATIENCE); _best = INF; _near = INF; _mem = {"t": 0.0, "n": 0}; pace = 1; var l := coach.praise("crashed" if crashes % 2 else "another", input)
	if l != "": g.director.say(_line(l, true))
## Whether the player is pushing this right now
func _held(p: Dictionary) -> bool: return p.axis != "arm" and ((raw.throttle - 0.5) * p.dir > 0.12 if p.axis == "throttle" else raw[p.axis] * p.dir > 0.12)
func marks() -> Array:
	var q := goal; var u := _truck()
	if at == "strike": return [{"p": u.centre, "n": "Fuel truck", "r": u.model.radius}] if u and not u.out else []
	if not q.has("at") or not q.has("mark"): return []
	return [{"p": v3(q.at[0], g.w.ground(q.at[0], q.at[1]) + float(q.get("up", 2)), q.at[1]), "n": q.mark, "r": 5.0, "spot": true}]
