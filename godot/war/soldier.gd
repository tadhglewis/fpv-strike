class_name Soldier
extends RefCounted
## One man on the ground: his body, his legs and his nerves. Whom to fight and where to go is decided in combat.gd.

## Metres a second, and the clip that goes with it at the pace where its feet do not slide
const PACE := {"walk": {"v": 1.45, "clip": "Walk", "rate": 1.45 / 1.68, "pose": "ready"}, "jog": {"v": 2.9, "clip": "Run", "rate": 2.9 / 4.26, "pose": "run"}, "run": {"v": 4.6, "clip": "Run", "rate": 4.6 / 4.27, "pose": "run"}, "stoop": {"v": 3.3, "clip": "Run", "rate": 3.3 / 4.18, "pose": "stoop"}, "drag": {"v": 0.95, "clip": "Walk", "rate": -0.95 / 1.61, "pose": "drag"}, "crawl": {"v": 0.22, "clip": "Walk", "rate": 0.0, "pose": "crawl"}}
## Height of the eyes above the ground, by stance
const EYES := {"ready": 1.6, "aim": 1.5, "kneel": 1.08, "launch": 1.1, "duck": 0.72, "treat": 0.8, "prone": 0.42, "flat": 0.25, "knife": 1.4, "stab": 1.3, "ward": 1.4, "windup": 1.5, "fling": 1.4}
## How far in front of a man on his back his helper stands, facing him
const REACH := 1.16
const TRIES: Array[float] = [0.0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3]
## A grenade he is about to throw: where to, and seconds since he drew it
class Toss:
	var at: PackedFloat64Array; var t := 0.0; var gone := false
## Where he keeps watch once the shooting has stopped
class Picket:
	var at: PackedFloat64Array; var yaw := 0.0

## Makes the body: given the soldier and his look, returns [kit, figure]. Tests put a simple stand-in here.
static var maker := Callable()
static func _dress(s: Soldier) -> Array:
	var k: Variant = load("res://war/kitted.gd"); var look: Variant = k.next_look(s.squad, s.r); var kit_: Variant = k.make(s.w, look, s.ours, s.r); return [kit_, load("res://war/figure.gd").new(kit_)]

var w: BakedMap
var squad: Dictionary
var r: Callable
var late := false
## His job, his load and what he carries
var kit: Variant
var body: Variant
var root: Node3D
var pos: PackedFloat64Array
var yaw := 0.0
## Dead or lying wounded, so no longer a target or a threat
var out := false
var alive := true:
	set(v): alive = v; out = not alive or down
## Wounded: out of the fight, but not dead
var down := false:
	set(v): down = v; out = not alive or down
var down_t := 0.0
## Pulled into cover and bandaged
var safe := false
## Being dragged by
var helper: Soldier = null
## On his way to, or busy with
var patient: Soldier = null
var aid := 0
## Worked up about the player's drone, 0..8
var alert := 0.0
## Rounds landing close by, 0..1.6
var supp := 0.0
## Hand to hand with this man
var duel: Soldier = null
var post: Picket = null
## Stopped on the way to fire, until then
var halt := -99.0
## Hand grenades left
var grenades := 0
var toss: Toss = null
## Getting away from one until then
var dodge := -99.0
## Where he is going, [x, z], or null. Compared with is_same, so give it a fresh array for a new order.
var goal: Variant = null
var pace := "walk"
var stance := "ready"
var aim_at: Variant = null
var stuck := 0.0
var team: Combat.Team = null
var spot: Combat.Spot = null
# Kept by combat.gd
var target: Variant = null
var seen := -99.0
var cool := 0.0
var burst := 0
var mag := 30
var reload := 0.0
var rockets := 0
var tube_t := 0.0
var exposed := false
var phase_t := 0.0
var next := 0.0
var searched := -99.0
var bound := -99.0
## Found no cover near by, so he looks further next time
var dry := false
## Ran from a wreck
var fled := 0.0
var armed := true
var fired := -99.0
## When he got here; whoever has just climbed out of a wreck survives the next second
var born := -99.0
## Riding on the roof of this vehicle, at this seat: {u, i}, or null
var ride: Variant = null
## Has given up: he puts his weapon down, does as he is told, and nobody shoots at him
var yielded := false
## When he last asked for a way round, and how he is getting on with the goal he has
var asked := -9.0
var near_goal: Variant = null
var near_l := 0.0
var near_t := 0.0
var ours := false
var _wait := 0.0
var _vx := 0.0
var _vy := 0.0
var _vz := 0.0
var _leg := 0
var _dir := 0.0
var _side := 1
var _probe := 0.0
## Things he could bump into before he next feels about, and whether there was anything near at all
var _near: Array = []
var _crowd := false
var _fallen := 0.0
var _lost: Node3D = null
var _tilt := Quaternion.IDENTITY
var _flee: Variant = null
var _speed := 0.0
var _flow := 0.0

static func turn(a: float) -> float: return atan2(sin(a), cos(a))

func _init(world: BakedMap, team_def: Dictionary, rand: Callable, at: Variant = null, later := false) -> void:
	cool = 1 + Rand.any() * 2; w = world; squad = team_def; r = rand; late = later; ours = true if squad.get("friend", false) else false
	var a: float = r.call() * 6.28; var q: float = sqrt(r.call()) * squad.r; pos = PackedFloat64Array([squad.x + cos(a) * q, 0, squad.z + sin(a) * q]); var path: Variant = squad.get("path")
	if path != null: _leg = floori(r.call() * path.size()); pos = PackedFloat64Array([path[_leg][0], 0, path[_leg][1]])
	if at != null: pos = PackedFloat64Array([at[0], 0, at[1]])
	pos[1] = w.height(pos[0], pos[2]); _dir = r.call() * 6.28; yaw = _dir
	var made: Array = maker.call(self) if maker.is_valid() else _dress(self); kit = made[0]; body = made[1]; root = kit; w.add_child(root); _place(1)
## Give him a launcher tube to carry on his back.
func arm(n: int) -> void: rockets = n; kit.launcher.visible = n > 0
## Empty hands, for crews who left everything behind
func disarm() -> void: armed = false; kit.gun.visible = false
func yield_up() -> void:
	if out or yielded: return
	jump(); let_go(); goal = null; aim_at = null; duel = null; post = null; toss = null; spot = null; target = null; exposed = false; tube_t = 0.0; burst = 0; rockets = 0; supp = 0.0
	body.tube = false; kit.round.visible = false; _drop(); disarm(); kit.launcher.visible = false; stance = "ready"; yielded = true
## Leave the man he was helping
func let_go() -> void:
	if patient: patient.helper = null; patient = null
## Same words as a vehicle uses, so the Reaper can lock either
var centre: PackedFloat64Array:
	get: return PackedFloat64Array([pos[0], pos[1] + height, pos[2]])
var chest: PackedFloat64Array:
	get: return PackedFloat64Array([pos[0], pos[1] + height, pos[2]])
var height: float:
	get:
		if ride: return 0.5
		if out or body.lie > 0.6: return 0.3
		if goal: return 1.35
		return 0.65 if stance == "duck" else 0.95 if stance == "kneel" else 1.35
var moving: bool:
	get: return _speed > 0.6
## Where his shots leave from
func muzzle() -> PackedFloat64Array: return body.muzzle()

## Hit hard enough to fall: for good, or only wounded. `power` throws him.
func hit(from: PackedFloat64Array, power: float, dead := true) -> void:
	if not alive: return
	var was := down
	if down and not dead: return
	if dead: alive = false
	else: down = true; down_t = 0.0; safe = false
	if helper: helper.patient = null; helper = null
	let_go(); goal = null; aim_at = null; duel = null; post = null; toss = null; body.busy = ""; _speed = 0.0; ride = null
	var dx := pos[0] - from[0]; var dz := pos[2] - from[2]; var l := sqrt(dx * dx + dz * dz)
	if not l > 0: l = 1.0
	_vx = dx / l * power; _vy = power * 0.75; _vz = dz / l * power; _drop()
	# Thrown away from the hit: onto his back when it came from the front
	var front := (dx * sin(yaw) + dz * cos(yaw)) / l > 0; body.pose = "limp" if was or front else "limpFront"; _fallen = 0.0
## The weapon he dropped, for replays
var dropped: Node3D:
	get: return _lost
## Leave the weapon lying where he fell.
func _drop() -> void:
	if _lost or not armed: return
	var g: Node3D = kit.launcher if body.tube else kit.gun; var a: float = yaw + 0.6 + r.call() * 1.2; var x := pos[0] + cos(a) * 0.6; var z := pos[2] - sin(a) * 0.6
	_lost = g.duplicate(); _lost.visible = true; _lost.transform = Transform3D(Basis.from_euler(Vector3(0, a + r.call(), 1.5)), Vector3(x, w.height(x, z) + 0.035, z)); w.add_child(_lost); kit.gun.visible = false; kit.launcher.visible = false

func _solid(x: float, z: float) -> bool:
	var y := w.height(x, z)
	if absf(y - pos[1]) > 0.9: return true
	for b: Colliders.Box in _near:
		if Footpath.touches(b, x, y + 0.75, z, 0.32): return true
	return false
## Everything solid within three metres, straight out of the grid's squares. Of that he keeps only what he could reach before the next time: he looks 1.5 m ahead and gets no further than 1.2 m.
func _feel() -> void:
	_near = []; _crowd = false; var px := pos[0]; var pz := pos[2]; var S := Colliders.S
	for i in range(floori((px - 3) / S), floori((px + 3) / S) + 1):
		for j in range(floori((pz - 3) / S), floori((pz + 3) / S) + 1):
			var l: Variant = w.grid.g.get((i + 512) * 2048 + j + 512)
			if l == null: continue
			for b: Colliders.Box in l:
				var c := b.c; var dx := c[0] - px; var dz := c[2] - pz; var R := b.r + 3
				if dx * dx + dz * dz < R * R and b.what != "wire":
					_crowd = true; var m := b.m; var h := b.h
					if absf(dx) - absf(m[0]) * h[0] - absf(m[3]) * h[1] - absf(m[6]) * h[2] < 3.2 and absf(dz) - absf(m[2]) * h[0] - absf(m[5]) * h[1] - absf(m[8]) * h[2] < 3.2 and not _near.has(b): _near.append(b)
	for b: Colliders.Box in w.dynamic:
		var dx := b.c[0] - px; var dz := b.c[2] - pz; var R := b.r + 3
		if dx * dx + dz * dz < R * R: _near.append(b); _crowd = true
## Step towards the goal, round whatever is in the way. True on arrival, or when there is no way through.
func _go(dt: float, sp: float) -> bool:
	var g: PackedFloat64Array = goal; var px := pos[0]; var pz := pos[2]; var dx := g[0] - px; var dz := g[1] - pz; var l := sqrt(dx * dx + dz * dz)
	if l < 0.35: stuck = 0.0; return true
	var want := atan2(dx, dz); _probe -= dt
	if _probe < 0:
		_probe = 0.16 + r.call() * 0.08; _feel(); var best := want
		if _crowd:
			var free := not _solid(px, pz) # the first step has to be free too, or the end of a thin fence holds him for good
			var far := minf(1.5, l)
			for k in TRIES:
				var a := want + k * _side; var s := sin(a); var c := cos(a)
				if (free and (_solid(px + s * 0.06, pz + c * 0.06) or _solid(px + s * 0.25, pz + c * 0.25))) or _solid(px + s * 0.5, pz + c * 0.5) or _solid(px + s * far, pz + c * far): continue
				best = a
				if k != 0.0: _side = 1 if k * _side > 0 else -1
				break
		_flow = best
	_dir += clampf(turn(_flow - _dir), -9 * dt, 9 * dt); var slow := maxf(0.25, cos(turn(_flow - _dir))); var step := minf(l, sp * slow * dt); var nx := px + sin(_dir) * step; var nz := pz + cos(_dir) * step
	if _crowd and _solid(nx, nz) and not _solid(px, pz): _speed = 0.0; _probe = 0.0; stuck += dt; return stuck > 1.3
	stuck = maxf(0, stuck - dt * 0.2) + (dt * 0.5 if absf(turn(_flow - want)) > 1.4 else 0.0); _speed = sp * slow; pos[0] = nx; pos[2] = nz; pos[1] = w.height(nx, nz); return stuck > 3

func update(dt: float, g: Variant, cam: Vector3) -> void:
	var B: Variant = body; var cx := pos[0] - cam.x; var cz := pos[2] - cam.z; var far := sqrt(cx * cx + cz * cz); root.visible = far < 900 and w.in_view(chest, 3); supp = maxf(0, supp - dt * 0.2); _speed = 0.0
	if _vx * _vx + _vy * _vy + _vz * _vz > 0.001: _thrown(dt)
	if not alive:
		_fallen += dt
		if _fallen < 2.5: B.legs("Idle"); B.update(dt); _place(dt)
		return
	if ride: _seated(dt, far); return
	if down: _wounded(dt)
	elif yielded:
		B.pitch *= exp(-dt * 5)
		if goal: _walk(dt, "jog")
		if not goal: B.legs("Idle"); B.pose = "yield"; B.busy = ""
	elif duel or not _drone(dt, g): _act(dt, g)
	B.detail(far / (w.focus.m if w.focus else 1.0))
	if root.visible:
		if far < 60 and not moving and B.lie < 0.5:
			var s := sin(yaw); var c := cos(yaw)
			for i in 2: var k := 1.0 if i else -1.0; B.feet[i] = w.height(pos[0] + c * 0.12 * k + s * 0.2 * k, pos[2] - s * 0.12 * k + c * 0.2 * k) - pos[1]
		else: B.feet[0] = 0.0; B.feet[1] = 0.0
		B.update(dt, far > 420)
	else: B.snap()
	_place(dt)
## In the air after a blast or a jump
func _thrown(dt: float) -> void:
	_vy -= 9.8 * dt; var nx := pos[0] + _vx * dt; var nz := pos[2] + _vz * dt; _near = w.grid.near(nx, nz, 1); _crowd = not _near.is_empty(); var struck := false
	for b: Colliders.Box in _near:
		if b.what != "wire" and Footpath.touches(b, nx, pos[1] + 0.8, nz, 0.25): struck = true; break
	if struck: _vx = 0.0; _vz = 0.0
	else: pos[0] = nx; pos[2] = nz
	pos[1] += _vy * dt; var y := w.height(pos[0], pos[2])
	if pos[1] <= y:
		pos[1] = y; _vx *= 0.35; _vy = 0.0; _vz *= 0.35
		if _vx * _vx + _vz * _vz < 0.3: _vx = 0.0; _vz = 0.0
## On the roof, legs over the side, going where the vehicle goes.
func _seated(dt: float, far: float) -> void:
	var u: Variant = ride.u; var seat: Dictionary = u.model.seats[ride.i]; var B: Variant = body; B.legs("Idle"); B.pose = "sit"; B.busy = ""
	var at: Transform3D = u.group.transform; var p := at * (seat.p as Vector3); pos[0] = p.x; pos[1] = p.y; pos[2] = p.z; yaw = u.yaw + seat.yaw
	if root.visible: B.update(dt, far > 420)
	root.position = p; root.quaternion = (at.basis.get_rotation_quaternion() * Quaternion(Vector3.UP, seat.yaw)).normalized(); _tilt = Quaternion.IDENTITY
## Off the roof and onto the ground beside it.
func jump() -> void:
	if not ride: return
	var u: Variant = ride.u; var a: float = u.yaw + u.model.seats[ride.i].yaw; ride = null; var x := -sin(a); var z := -cos(a); pos[0] += x * 0.7; pos[2] += z * 0.7; _vx = x * 2.4; _vy = 0.8; _vz = z * 2.4; yaw = a
## Shoot at the player's drone, and scatter when it comes close. True while that is all he thinks about.
func _drone(dt: float, g: Variant) -> bool:
	if ours: # never sees it as an enemy: only his nerves calm down
		alert = maxf(0, alert - dt); _flee = null; return false
	var d: Variant = g.drone; var live: bool = not g.combat.over and not g.reaper and g.phase == "fly" and d.armed and not d.crashed; var D := 1e9; var p: PackedFloat64Array
	if live: p = d.p; var ax := p[0] - pos[0]; var ay := p[1] - pos[1]; var az := p[2] - pos[2]; D = sqrt(ax * ax + ay * ay + az * az)
	if D < 85 and not g.mission.get("practice", false): alert = minf(8, alert + dt * (5 if D < 45 else 2))
	else: alert = maxf(0, alert - dt)
	if alert <= 1.5 or not live or supp > 0.9: _flee = null; return false
	let_go(); body.tube = false; cool -= dt
	if D < 26 and squad.r > 3:
		if not _flee: var a: float = atan2(pos[0] - p[0], pos[2] - p[2]) + (r.call() - 0.5) * 1.6; _flee = PackedFloat64Array([pos[0] + sin(a) * 14, pos[2] + cos(a) * 14])
		goal = _flee; spot = null; _walk(dt, "run")
		if not goal: _flee = null
		return true
	_flee = null; goal = null; var dx := p[0] - pos[0]; var dz := p[2] - pos[2]; face(atan2(dx, dz) + PI, dt, 7); body.legs("Idle"); var up := atan2(p[1] - pos[1] - 1.4, sqrt(dx * dx + dz * dz)); body.pose = "aim" if armed else "duck"; body.pitch += (up - body.pitch) * minf(1, dt * 8)
	if armed and D < 130 and cool < 0:
		if burst <= 0:
			if not w.sees(PackedFloat64Array([pos[0], pos[1] + 1.4, pos[2]]), p): cool = 0.4; return true
			burst = 3 + floori(r.call() * 4)
		burst -= 1; cool = 0.1 if burst > 0 else 0.9 + r.call() * 1.8; fired = g.time; body.kick = 1.0; g.shoot_at(self)
	return true
func face(to: float, dt: float, k: float) -> void: yaw += turn(to - yaw) * minf(1, dt * k); _dir = yaw + PI
func _walk(dt: float, how: String) -> void:
	var P: Dictionary = PACE[how]; var B: Variant = body; var v: float = P.v; B.tube = false; B.pitch *= exp(-dt * 6)
	if _go(dt, v * (kit.pace if how == "run" or how == "jog" else 1.0)): goal = null; stuck = 0.0; _speed = 0.0; return
	yaw += turn(_dir + (0.0 if how == "drag" else PI) - yaw) * minf(1, dt * 9); B.pose = "dash" if duel else P.pose; var k := _speed / v; B.legs(P.clip if k > 0.1 else "Idle", P.rate * maxf(0.2, k) / root.scale.x)
func _act(dt: float, g: Variant) -> void:
	var B: Variant = body
	if not g.combat.busy(self): _stroll(dt)
	if goal and not halt > g.time:
		_walk(dt, pace)
		if goal: return
	B.legs("Idle"); B.pose = stance if armed or stance == "treat" else "ready" if stance == "ready" else "duck"; B.tube = stance == "launch"; B.busy = "work" if stance == "treat" else ""
	if aim_at:
		var a: PackedFloat64Array = aim_at; var dx := a[0] - pos[0]; var dz := a[2] - pos[2]; face(atan2(dx, dz) + PI, dt, 7); var e := clampf(atan2(a[1] - pos[1] - EYES[stance], sqrt(dx * dx + dz * dz)), -0.6, 0.9); B.pitch += (e - B.pitch) * minf(1, dt * 8)
	else: B.pitch *= exp(-dt * 5)
## Nothing going on: stand about, or walk a few steps.
func _stroll(dt: float) -> void:
	stance = "ready"; pace = "walk"; aim_at = null; _wait -= dt
	if goal or _wait > 0: return
	_wait = 3 + r.call() * 7; var p: Variant = squad.get("path")
	if p != null: _leg = clampi(_leg + (-1 if r.call() < 0.5 else 1), 0, p.size() - 1); goal = PackedFloat64Array([p[_leg][0], p[_leg][1]])
	else:
		var a: float = r.call() * 6.28; var q: float = r.call() * squad.r; var x: float = team.at[0] if late else squad.x; var z: float = team.at[1] if late else squad.z; goal = PackedFloat64Array([x + cos(a) * q, z + sin(a) * q])
## Drag himself a little way, then lie on his back and wave until somebody comes.
func _wounded(dt: float) -> void:
	var B: Variant = body; down_t += dt; B.legs("Idle"); B.pitch = 0.0; var h := helper
	if h and h.patient == self and h.pace == "drag" and h.goal:
		B.busy = ""; B.pose = "back"; yaw += turn(h.yaw - yaw) * minf(1, dt * 6); var x := h.pos[0] - sin(h.yaw) * REACH; var z := h.pos[2] - cos(h.yaw) * REACH; var k := minf(1, dt * 6); pos[0] += (x - pos[0]) * k; pos[2] += (z - pos[2]) * k; pos[1] = w.height(pos[0], pos[2]); return
	if safe or h: goal = null; B.busy = ""; B.pose = "back"; return
	if down_t < 1.6: return
	if down_t < 11 and goal:
		B.busy = "crawl"
		if _go(dt, 0.22): goal = null
		yaw += turn(_dir + PI - yaw) * minf(1, dt * 1.5); B.pose = "crawl"
	else: goal = null; B.pose = "back"; B.busy = "wave"
## Stand the body where he is, leaning with the slope when he lies down
func _place(dt: float) -> void:
	var L: float = body.lie; var to := Quaternion.IDENTITY
	if L > 0.05: var n := w.normal(pos[0], pos[2], 0.7); to = to.slerp(Quaternion(Vector3.UP, Vector3(n[0], n[1], n[2]).normalized()).normalized(), L)
	_tilt = _tilt.slerp(to, minf(1, dt * 8)).normalized(); root.position = Vector3(pos[0], pos[1], pos[2]); root.quaternion = (_tilt * Quaternion(Vector3.UP, yaw)).normalized()
func dispose() -> void:
	if body.has_method("dispose"): body.dispose()
	w.remove_child(root); root.queue_free()
	if _lost: _lost.queue_free(); _lost = null
	let_go()
	if helper: helper.patient = null; helper = null
	# Two men who point at each other would never be let go of
	duel = null; target = null; team = null; ride = null; spot = null
