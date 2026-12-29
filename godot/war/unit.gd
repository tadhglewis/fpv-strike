class_name Unit
extends RefCounted
## A vehicle, gun, stack or helicopter in a mission: its driver, the people in it, what breaks and how it dies.
const NAMES := {"tank": "Tank", "apc": "APC", "truck": "Truck", "jammer": "Jammer", "howitzer": "Field gun", "fueltank": "Fuel tank", "ammo": "Ammo stack", "heli": "Helicopter", "flak": "Flak truck", "rockets": "Rocket truck", "carrier": "Troop carrier"}
## Who runs it, not counting troops
const CREW := {"tank": 3, "apc": 2, "truck": 2, "jammer": 2, "howitzer": 3, "fueltank": 0, "ammo": 0, "heli": 0, "flak": 3, "rockets": 3, "carrier": 3}
## Guns: turn and tilt in radians a second, lowest and highest tilt, and how far to each side without moving the whole thing. `lob` lobs its shots, so only the bearing counts.
const GUNS := {"tank": {"turn": 0.36, "tilt": 0.16, "lo": -0.09, "hi": 0.3, "side": 9.0}, "carrier": {"turn": 0.9, "tilt": 0.7, "lo": -0.07, "hi": 1.0, "side": 9.0}, "apc": {"turn": 0.7, "tilt": 0.5, "lo": -0.1, "hi": 0.9, "side": 9.0}, "flak": {"turn": 1.05, "tilt": 0.9, "lo": -0.09, "hi": 1.45, "side": 9.0}, "rockets": {"turn": 0.16, "tilt": 0.12, "lo": 0.0, "hi": 0.9, "side": 9.0, "lob": 0.62}, "howitzer": {"turn": 0.2, "tilt": 0.12, "lo": -0.08, "hi": 0.6, "side": 0.45}}
static func shape_of(d: Dictionary) -> Driving.Shape:
	if d.get("roof", false): return null
	match d.kind:
		"carrier", "tank", "apc": return Driving.SHAPES[d.kind]
		"truck": return Driving.SHAPES.fuel if int(d.get("variant", 0)) % 2 else Driving.SHAPES.truck
		"jammer", "flak", "rockets": return Driving.SHAPES.heavy
	return null
## Room taken by things that never drive
static var PARKED := {"howitzer": Driving.Shape.new({"hl": 2.6, "hw": 1.2}), "fueltank": Driving.Shape.new({"hl": 8.0, "hw": 8.0}), "ammo": Driving.Shape.new({"hl": 1.6, "hw": 2.7}), "heli": Driving.Shape.new({"hl": 8.0, "hw": 2.0}), "": Driving.Shape.new({"hl": 2.0, "hw": 2.0})}
## Where wheels or tracks touch the ground: distance out from the middle, half their width, the rearmost and the driven axles, and the length of one whole track
const LORRY := {"x": 1.0, "half": 0.21, "rear": 2.55, "at": [1.3, 2.6]}
const TREAD := {"tank": {"x": 1.36, "half": 0.35, "rear": 2.6, "at": [-2.0, -1.0, 0.0, 1.0, 2.0], "belt": 12.4}, "apc": {"x": 1.23, "half": 0.19, "rear": 2.4, "at": [-2.0, -1.0, 0.0, 1.0, 2.0], "belt": 10.6}, "carrier": {"x": 1.22, "half": 0.2, "rear": 2.4, "at": [-2.25, -0.95, 0.8, 2.1]}}
## Tell the drivers who is on foot out there.
static func watch_for(world: Object, men: Array) -> void: Driving.Land.of(world).men = men
## Everyone a driver has to look out for, gathered once a frame
static var _bodies: Array = []; static var _listed: Variant = null; static var _listed_at := -1.0
static func traffic(units: Array, t: float) -> Array:
	if not is_same(_listed, units) or _listed_at != t:
		_listed = units; _listed_at = t; _bodies.clear()
		for u: Unit in units:
			if not (u.fly and (u.alive or u.falling)): _bodies.append(u.body)
	return _bodies
## How far the top of the building at this spot is above the ground
static func roof_at(world: Object, x: float, z: float) -> float:
	var g: float = world.ground(x, z); var lo := 0.0; var hi := 260.0; var top := PackedFloat64Array([x, g + hi, z])
	if not world.grid.blocked(top, PackedFloat64Array([x + 0.01, g + 0.5, z])): return 0.0
	for i in 14:
		var m := (lo + hi) / 2
		if world.grid.blocked(top, PackedFloat64Array([x + 0.01, g + m, z])): lo = m
		else: hi = m
	return lo
## Makes the picture and the hit boxes: tests put a plain one here
static var maker := Callable()

## Waiting for a stage to send it; the one that matters among lookalikes; shot down and on the way to the ground
var held := false; var real := false; var falling := false
var _path_leg := 0; var _hover := 0.0; var _vel := PackedFloat64Array([0, 0, 0]); var _twist := 0.0; var on_crash := Callable()
## Troops a helicopter has let out so far, and what it is doing about the rest
var landed := 0; var _lot := 0; var _lot_t := 0.0
var model: Node3D; var pos := PackedFloat64Array([0, 0, 0]); var yaw := 0.0; var hp := 1.0; var alive := true; var boxes: Array = []; var speed := 0.0
var group: Node3D: get = _group
func _group() -> Node3D: return model
## A turret on its way through the air
class Toss:
	var p: PackedFloat64Array; var v: PackedFloat64Array; var turn: Vector3; var wx: float; var wz: float
var toss: Toss = null
## People aboard: crew, and any troops riding along
var crew := 0; var troops := 0; var abandoned := false
## Sunk in soft ground, wheels spinning
var bogged := false
## Track or tyre gone, engine dead, or in too deep: it will not move again
var immobile := false
## Called with how many people just got out, where each of them steps down ({p, yaw} each), and who they are: "troops", "crew" or "hurt". Troops come one at a time, a crew all at once.
var on_bail := Callable()
## The squad it has picked up, once somebody has climbed in, and whether it is still waiting for the rest
var riders: Variant = null; var loading := false
## Helicopter: leave now, whatever the plan says
var go := false
## Where danger comes from, set by combat: a new list of three each time, or null
var threat: Variant = null
## One of theirs sits in it, so they do not shoot at it
var hostage := false
## Where it was last told to go ([x, z] or null), and how long it has been standing
var bound: Variant = null; var _idle := 0.0
## One of ours with somewhere to be: whoever rides along stays on, or it would drive off without them
var passing: bool: get = _passing
func _passing() -> bool: var d := driver; return ours and not out and not immobile and d != null and d.path != null and not d.arrived and (held or _idle < 45)
var driver: Driving.Driver = null; var body: Driving.Body; var _ride: Driving.Ride = null; var land: Driving.Land; var rand: Rand.Rng; var _parts: Array = []; var _route: Variant = null; var now := 0.0
var _hp_was := 1.0; var _hit_at := -99.0; var _threat_was: Variant = null; var _threat_at := -99.0; var _out_at := INF; var _drop_at := INF; var _flats := 0; var _torn := 0.0; var _seen := {}; var bearing := 0.0; var tilt := 0.0; var _aimed := -99.0
var def: Dictionary; var kind: String; var w: Object; var fly := false; var marks: Marks; var _gun: Variant; var _tread: Dictionary
## How it is turned, in full precision: pitch, yaw and roll for what drives or flies, and always its three axes, x y z each
var turned := PackedFloat64Array([0, 0, 0]); var axes := PackedFloat64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); var _size := Vector3.ONE; var _spin := 0.0; var _tail_spin := 0.0
func _init(d: Dictionary, world: Object) -> void:
	def = d; w = world; kind = def.kind; fly = def.get("fly") != null; _gun = GUNS.get(kind); _tread = TREAD.get(kind, LORRY); var variant := int(def.get("variant", 0)); ours = def.get("friend", false); marks = Marks.of(w)
	model = maker.call(w, kind, variant, ours, def.get("roof", false)) if maker.is_valid() else load("res://war/vehicle_model.gd").make(w, kind, variant, ours, bool(def.get("roof", false)))
	for n: Node3D in [model.turret, model.gun, model.tail]:
		if n: n.rotation_order = EULER_ORDER_XYZ
	_parts = model.boxes
	for p: Colliders.Box in _parts: var b := Colliders.Box.new(); b.c = p.c.duplicate(); b.h = p.h; b.m = p.m.duplicate(); b.r = p.r; b.what = p.what; b.ref = self; boxes.append(b)
	yaw = def.get("yaw", 0.0); pos = PackedFloat64Array([def.x, 0, def.z])
	if def.get("roof", false): _up = roof_at(w, def.x, def.z)
	troops = int(def.get("troops", 0)); crew = CREW[kind] + troops; held = bool(def.get("hold", false)); land = Driving.Land.of(w); var r: Variant = def.get("route"); var shape := shape_of(def); var track: Variant = def.get("track")
	rand = Rand.Rng.new(int(Rand.hash2(floorf(((r.from * 9973 + r.road * 77) if r else float(def.x)) * 10 + 0.5), floorf((r.to * 9973 if r else float(def.z)) * 10 + 0.5), kind.length() * 31 + variant) * 2147483648.0))
	if fly:
		var a: Array = def.fly.path[0]; var b: Array = def.fly.path[1]; pos = PackedFloat64Array([a[0], land.h(a[0], a[1]) + a[2], a[1]]); yaw = atan2(a[0] - b[0], a[1] - b[1]); _turn(0, yaw, 0); _pose()
	elif shape:
		var lean := -1.0 if rand.next() < 0.5 else 1.0; _ride = Driving.Ride.new(shape.hw * 0.8, shape.hl * 0.66, shape.dig, shape.nose, lean * (0.03 + rand.next() * 0.05))
		_start(shape, Driving.Streets.of(w).gate(Driving.DrivePath.road(w.roads[int(r.road)].pts, r.from, r.to)) if r else _overland(track.pts, shape) if track else null)
		if r: _route = [r.from, r.to]
	body = driver if driver else Driving.Body.parked(pos[0], pos[2], yaw, PARKED.get(kind, PARKED[""]))
	if not fly: _settle(0)
	if model.turret and kind != "jammer" and not fly and not (driver and driver.path): bearing = (0.35 if variant else -0.25) if kind == "tank" else 0.0; model.turret.rotation.y = bearing
	w.add_child(model)
## Near enough to the camera, and in its picture, for a cheat to be noticed
func _watched() -> bool: var e: Vector3 = w.eye; var dx := e.x - pos[0]; var dy := e.y - pos[1]; var dz := e.z - pos[2]; var l := sqrt(dx * dx + dy * dy + dz * dz); return l < 70 or (l < 300 and w.in_view(pos, 7))
var ours := false
var name: String: get = _name
func _name() -> String: return def.get("name", NAMES[kind])
var centre: PackedFloat64Array: get = _centre
func _centre() -> PackedFloat64Array: return PackedFloat64Array([pos[0], pos[1] + (2.2 if fly and not falling else model.height * 0.5), pos[2]])
## Knocked out: wrecked, or left behind by its crew
var out: bool: get = _out
func _out() -> bool: return not alive or abandoned
## How far along its road it is, as a share of the road's length
var s: float: get = _s
func _s() -> float: return _route[0] + (_route[1] - _route[0]) * clampf(driver.prog / driver.path.len, 0.0, 1.0) if driver and driver.path and _route else 0.0
var arrived: bool: get = _arrived
func _arrived() -> bool: return _path_leg >= def.fly.path.size() if fly else driver != null and driver.path != null and driver.arrived

## Joins points with a way that a driver could really take between them
func _overland(pts: Array, shape: Driving.Shape) -> Driving.DrivePath:
	var S := Driving.Streets.of(w)
	if S.town and pts.size() > 1: # in a town, by the streets
		var y := yaw if driver else NAN; var all := []; var gates := PackedFloat64Array(); var long := 0.0
		for i in range(1, pts.size()):
			var p: Driving.DrivePath = S.way(pts[i - 1], pts[i], y) if S.near(pts[i - 1]).d < 12 and S.near(pts[i]).d < 12 else null
			if p == null: all.clear(); break
			for g in p.gates: gates.append(long + g)
			for k in range(1 if all.size() else 0, p.x.size()): all.append([p.x[k], p.z[k]])
			long += p.len; y = p.yaw(p.len)
		if all.size(): var p := Driving.DrivePath.new(all); p.gates = gates; return p
	var out_ := [pts[0]]
	for i in range(1, pts.size()): out_.append_array(Driving.cross_country(land, pts[i - 1], pts[i], shape).slice(1))
	return Driving.DrivePath.new(out_, 6)
func _start(shape: Driving.Shape, path: Driving.DrivePath) -> void:
	if path: var p := path.at(0, 0, Driving.Spot.new()); pos[0] = p.x; pos[2] = p.z; yaw = p.yaw
	var d := Driving.Driver.new(pos[0], pos[2], yaw, shape, land, path, rand, ours, def.get("track") != null); var plan: Variant = def.route if def.get("route") else def.get("track"); d.cruise = plan.get("speed", 5.0) if plan else 5.0; d.reroute = _detour; driver = d; body = d
	if def.get("stuck", false): d.bog(true)
static func _share_near(pts: Array, x: float, z: float) -> float:
	var b := 1e9; var k := 0.0; var n := float(pts.size() - 1)
	for i in pts.size():
		var d := Driving.hyp(pts[i][0] - x, pts[i][1] - z)
		if d < b: b = d; k = i / n
	return k
## Head for the point of its road closest to p. Fresh arrivals start from whichever end is further off; anyone already on the move turns round if need be.
func drive_to(p: PackedFloat64Array) -> void:
	bound = [p[0], p[2]]
	if driver == null: return
	if _route == null or not def.get("route"): driver.go(_overland([[pos[0], pos[2]], [p[0], p[2]]], driver.shape)); held = false; return
	var r: Dictionary = def.route; var pts: Array = w.roads[int(r.road)].pts; var to := _share_near(pts, p[0], p[2]); var S := Driving.Streets.of(w)
	if driver.odo > 1: var from := _share_near(pts, pos[0], pos[2]); _route = [from, to]; driver.go(S.gate(Driving.DrivePath.road(pts, from, to)))
	else:
		if absf(to - r.from) * (pts.size() - 1) * 2 < 350: r.from = 1 - r.from
		_route = [r.from, to]; _start(driver.shape, S.gate(Driving.DrivePath.road(pts, r.from, to))); _settle(0)
	held = false

func _turn(x: float, y: float, z: float) -> void:
	turned[0] = x; turned[1] = y; turned[2] = z; var a := cos(x); var b := sin(x); var c := cos(y); var d := sin(y); var e := cos(z); var f := sin(z)
	axes = PackedFloat64Array([c * e + d * f * b, a * f, c * f * b - d * e, d * e * b - c * f, a * e, d * f + c * e * b, a * d, -b, a * c])
## Set the model on the ground the way it is standing, and carry the hit boxes along.
func _settle(dt: float) -> void:
	var d := driver
	if d and _ride: pos[0] = d.x; pos[2] = d.z; yaw = d.yaw; _ride.update(dt, d.x, d.z, d.yaw, d.acc, d.v * d.w, d.sunk, land); pos[1] = _ride.y; _turn(_ride.pitch, yaw, _ride.roll)
	else:
		pos[1] = land.h(pos[0], pos[2]) + _up; var n: PackedFloat64Array = w.normal(pos[0], pos[2], 2.2); var l := sqrt(n[2] * n[2] + n[0] * n[0] + (n[1] + 1) * (n[1] + 1)); var qx := n[2] / l; var qz := -n[0] / l; var qw := (n[1] + 1) / l; var sy := sin(yaw / 2); var cy := cos(yaw / 2)
		var x := qx * cy - qz * sy; var y := qw * sy; var z := qz * cy + qx * sy; var v := qw * cy
		axes = PackedFloat64Array([1 - 2 * (y * y + z * z), 2 * (x * y + v * z), 2 * (x * z - v * y), 2 * (x * y - v * z), 1 - 2 * (x * x + z * z), 2 * (y * z + v * x), 2 * (x * z + v * y), 2 * (y * z - v * x), 1 - 2 * (x * x + y * y)])
	_pose()
func _show() -> void: var A := axes; model.transform = Transform3D(Vector3(A[0], A[1], A[2]) * _size.x, Vector3(A[3], A[4], A[5]) * _size.y, Vector3(A[6], A[7], A[8]) * _size.z, Vector3(pos[0], pos[1], pos[2]))
func _pose() -> void:
	_show(); var A := axes; var X := pos[0]; var Y := pos[1]; var Z := pos[2]
	if _size != Vector3.ONE:
		A = A.duplicate()
		for i in 9: A[i] *= [1.02, 0.72, 1.02][i / 3]
	var a := A[0]; var b := A[1]; var c := A[2]; var d := A[3]; var e := A[4]; var f := A[5]; var g := A[6]; var h := A[7]; var i := A[8]
	for q in boxes.size():
		var p: Colliders.Box = _parts[q]; var o: Colliders.Box = boxes[q]; var C := p.c; var m := p.m; var x := C[0]; var y := C[1]; var z := C[2]; o.c = PackedFloat64Array([a * x + d * y + g * z + X, b * x + e * y + h * z + Y, c * x + f * y + i * z + Z])
		if m[0] == 1.0 and m[4] == 1.0 and m[8] == 1.0: o.m = A; continue # most stand square on it, and then share its axes
		var M := PackedFloat64Array(); M.resize(9)
		for k in [0, 3, 6]: x = m[k]; y = m[k + 1]; z = m[k + 2]; M[k] = a * x + d * y + g * z; M[k + 1] = b * x + e * y + h * z; M[k + 2] = c * x + f * y + i * z
		o.m = M

## Metres of building under it
var _up := 0.0; var _drop := 0.0
## The roof it stood on is gone: down it goes, to the next floor that holds.
func _sink(dt: float) -> void:
	var x := pos[0]; var y := pos[1]; var z := pos[2]
	if w.grid.blocked(PackedFloat64Array([x, y + 0.3, z]), PackedFloat64Array([x + 0.01, y - 0.35, z])): _drop = 0.0; return
	_drop += 9.8 * dt; _up = maxf(0, _up - _drop * dt); _settle(0)
func _tumble(dt: float, fx: Object) -> void:
	var T := toss; var g: Node3D = model.turret; T.v[1] -= 9.8 * dt
	for i in 3: T.p[i] += T.v[i] * dt
	T.turn.x += T.wx * dt; T.turn.z += T.wz * dt; var y: float = land.h(T.p[0], T.p[2]) + 0.35
	if T.p[1] < y:
		T.p[1] = y
		if T.v[1] < -3: T.v[0] *= 0.3; T.v[2] *= 0.3; T.v[1] *= 0.3 * -0.25; T.wx *= 0.4; T.wz *= 0.4; fx.dust(T.p[0], y, T.p[2], 2.5)
		else: toss = null
	g.position = Vector3(T.p[0], T.p[1], T.p[2]); g.rotation = T.turn

func update(dt: float, t: float, units: Array, fx: Object) -> void:
	now = t; land.now = t
	if kind == "jammer" and alive and not abandoned: model.turret.rotation.y = fmod(t * 0.9, TAU)
	if toss: _tumble(dt, fx)
	if fly: _fly_by(dt, t, fx); return
	if _up > 0: _sink(dt)
	var d := driver
	if not alive:
		if d and d.v != 0: d.coast(dt); _settle(dt)
		speed = absf(d.v) if d else 0.0; return
	_people(units, fx, dt)
	if d == null: return
	var n := maxi(1, ceili(dt / 0.05)); var off := not alive or abandoned; var drive := not off and _step == "" and not held and not immobile; var near := traffic(units, t); var was := d.yaw; var odo := d.odo; var sunk := d.sunk; var rock := d.x; var rolled := 0.0; var left := 0.0; var right := 0.0
	d.still = off or held or immobile or d.bogged or (d.path == null and d.v == 0) or (d.arrived and d.v == 0)
	if d.path or d.v != 0:
		for i in n:
			if abandoned or d.path == null: d.coast(dt / n)
			else: d.update(dt / n, near, drive, _watched() if d._stuck_long() else true)
			rolled += d.rolled; left += d.left; right += d.right
	speed = absf(d.v); bogged = d.bogged
	if d.beaten: immobile = true
	if rolled != 0 or left != 0 or right != 0 or speed != 0 or d.yaw != was or d.odo != odo or d.sunk != sunk or d.x != rock or _settle_t > 0:
		_settle_t = 1.5 if speed != 0 or d.odo != odo else _settle_t - dt; _settle(dt)
		if model.has_rig: model.drive(d.steer, rolled, 0.0 if _lame < 0 else left, 0.0 if _lame > 0 else right)
		_print(); _dirt(dt, fx)
	if speed > 0.5 and t - _aimed > 4 and _gun: _slew(0, 0, dt)
var _settle_t := 0.0; var _lines: Array[Marks.Line] = [Marks.Line.new(), Marks.Line.new()]; var _way := [[], []]; var _marked := 0.0; var _churn: Marks.Mire = null; var _lame := 0
## Another way to where it is going, by other streets. Null when there is none, or it is too far round.
func _detour() -> Driving.DrivePath:
	var d := driver; var p := d.path
	if p == null or def.get("track"): return null
	var end := p.at(p.len, 0, Driving.Spot.new()); var q := Driving.Streets.of(w).way([d.x, d.z], [end.x, end.z], d.yaw, land.shut.filter(func(e: Dictionary) -> bool: return now - e.t < 240)); return q if q and q.len < d._rem() + 420 else null
## Marks under the wheels as it goes, and mud heaped round them when it digs in.
func _print() -> void:
	var d := driver; var S := d.shape; var T := _tread; var m := marks; m.tidy(now)
	if d.sunk > 0.05 and d.bogged:
		if _churn == null:
			_churn = m.mire(d.x, d.z, d.yaw, T.x, T.half + 0.05, -S.hl * 0.86, T.rear, 6, T.at)
			if model.has_rig: model.mire()
		_churn.deepen(d.sunk)
	elif not d.bogged: _churn = null
	var bend := 0.55 if absf(d.w) > 0.12 else 1.8
	if absf(d.odo - _marked) < bend: return
	_marked = d.odo; var sn := sin(d.yaw); var c := cos(d.yaw); var hard := land.hard(d.x, d.z); var paved := land.sealed(d.x, d.z); var soft := land.soft(d.x, d.z); var back: float = -T.rear if d.v < 0 else T.rear; var tracked := S.tracked
	for i in 2:
		var a: float = (1 if i else -1) * T.x; var x := d.x + c * a + sn * back; var z := d.z - sn * a + c * back; var l := _lines[i]; var bare := tracked and _lame == (1 if i else -1)
		if paved: l.dirt *= exp(-bend / 14)
		else: l.dirt = maxf(l.dirt * 0.9, 0.25 + soft * 0.75)
		if hard < 0.4: m.flatten(x, z, 0.3 if tracked else 0.45)
		m.draw(l, x, z, T.half * 0.6 if bare else T.half, Marks.GOUGE if bare else Marks.TRACK if tracked else Marks.TYRE, 1.0 if paved else 0.25 if hard > 0.3 else 0.0, 1.0 if bare else (0.34 if tracked else 0.0) + l.dirt * 0.8 if paved else (0.5 if hard > 0.3 else 0.9 if tracked else 0.72) + soft * 0.3)
		var way: Array = _way[i]; way.append([x, z])
		if way.size() > 24: way.pop_front()
## Lay the thrown track where it ran: from under the front wheel back along the ground it has just covered.
func _shed(side: int) -> void:
	var d := driver; var T: Dictionary = TREAD.get(kind, {})
	if not T.has("belt"): return
	_lame = side; var sn := sin(d.yaw); var c := cos(d.yaw); var way := []
	for v: float in [-1.8, 0.0, T.rear]: way.append([d.x + c * side * T.x + sn * v, d.z - sn * side * T.x + c * v])
	var ran: Array = _way[1 if side > 0 else 0]
	for i in range(ran.size() - 1, -1, -1):
		var p: Array = ran[i]
		if (p[0] - d.x) * sn + (p[1] - d.z) * c > T.rear + 0.4: way.append(p)
	marks.shed(way, T.half * 2, T.belt, side)
## Dust off dry ground, clods from wheels that spin.
func _dirt(dt: float, fx: Object) -> void:
	var d := driver; var sn := sin(d.yaw); var c := cos(d.yaw); var T := _tread; var n := dt * 150 * d.spin if d.spin > 0.05 else 0.0; var way := signf(d.rolled) if d.rolled != 0.0 else 1.0
	while n > 0:
		if Rand.any() > n: break
		var side := -1.0 if Rand.any() < 0.5 else 1.0; var u: float = side * (T.x + (Rand.any() - 0.5) * T.half * 2); var z: float = way * (T.rear + 0.45); var x := d.x + c * u + sn * z; var y := d.z - sn * u + c * z; var q := Rand.any(); var back := way * (2.5 + q * 5.5); fx.mud(x, land.h(x, y) + 0.1, y, sn * back, 1.5 + Rand.any() * 3 + q * 1.5, c * back); n -= 1
	var v := speed
	if v < 0.6: return
	var hard := land.hard(d.x, d.z); var dry := 0.12 if hard > 0.82 else (1 - land.soft(d.x, d.z) * 0.7) * (1.0 if hard > 0.3 else 0.55)
	if Rand.any() < dt * v * 2 * dry: var u := (-1.0 if Rand.any() < 0.5 else 1.0) * d.shape.hw * 0.75; var z := signf(d.v) * d.shape.hl * 0.85; var x := d.x + c * u + sn * z; var y := d.z - sn * u + c * z; fx.dust(x, land.h(x, y), y, clampf(0.6 + v * 0.17, 0.6, 2.0), -sn * d.v * 0.3, -c * d.v * 0.3)

func _danger() -> Variant: return [threat[0], threat[2]] if threat != null else null
## What the people inside do about being shot at.
func _people(units: Array, fx: Object, dt: float) -> void:
	var t := now; var d := driver; var r := rand; var way := d != null and d.path != null
	if hp < _hp_was - 0.02:
		var lost := _hp_was - hp; _hp_was = hp; _hit_at = t; _breakdown(lost, fx)
		if way: d.alarm(_danger(), _pick(false))
	if not is_same(threat, _threat_was):
		var fresh := _threat_was == null or t - _threat_at > 20; _threat_was = threat
		if threat != null:
			_threat_at = t
			if fresh and way and speed > 0.2: d.alarm(_danger(), _pick(false))
	if not alive or abandoned: return
	_idle = _idle + dt if speed < 0.3 else 0.0
	# Seeing one of their own go up just ahead
	if way and not held:
		for u: Unit in units:
			if (u.alive and not u.abandoned) or u == self or u.fly or u.ours != ours or _seen.has(u): continue
			_seen[u] = true; var dx := u.pos[0] - pos[0]; var dz := u.pos[2] - pos[2]
			if dx * dx + dz * dz < 22500 and -dx * sin(yaw) - dz * cos(yaw) > -6: d.alarm(_danger(), _pick(true))
	var hot := t - _hit_at < 14 or (threat != null and t - _threat_at < 20); var stuck := immobile
	if not (crew > 0 and (hp < 0.4 or (stuck and hot) or (d != null and d.beaten and not ours))): _out_at = INF
	elif _out_at == INF: _out_at = t + (0.8 + r.next() * 2.2 if hp < 0.4 else 9 + r.next() * 14 if not hot else 9 + r.next() * 16 if _gun and hp > 0.5 else 1 + r.next() * 2.5)
	if t >= _out_at and speed < 1.2: _out_at = INF; bail(); return
	_let_out(dt)
	var drop := troops > 0 and _step == "" and not loading and not (riders != null and not arrived and not immobile) and not (ours and way and not d.arrived and d.narrow) and not passing and (((hot or arrived) and speed < 0.3) or (hot and _near_fight()))
	if not drop: _drop_at = INF
	elif _drop_at == INF: _drop_at = t + 0.5 + r.next() * 1.2
	if t >= _drop_at: _drop_at = INF; unload()
## Under fire close enough that armoured carriers put their men on the ground rather than drive on. Ours have orders to keep moving.
func _near_fight() -> bool: return threat != null and not ours and (kind == "carrier" or kind == "apc") and now - _threat_at < 6 and Driving.hyp(threat[0] - pos[0], threat[2] - pos[2]) < 130
## Which way this driver's nerve breaks. Our own people have orders to keep going.
func _pick(loss: bool) -> String:
	var q := rand.next() + driver.nerve * 0.12; var tank := kind == "tank"
	if ours: return "push" if q > 0.3 or driver.narrow else "halt"
	if loss: return "push" if q > 0.88 else "halt" if q > 0.45 else "back" if q > 0.28 else "cover" if q > 0.08 or tank else "panic"
	if tank: return "push" if q > 0.55 else "halt" if q > 0.25 else "back" if q > 0.1 else "cover"
	return "push" if q > 0.62 else "halt" if q > 0.42 else "back" if q > 0.3 else "cover" if q > 0.12 else "panic"
## A hit that did not kill may still break something.
func _breakdown(lost: float, fx: Object) -> void:
	var q := rand.next()
	if driver == null or driver.path == null or _torn == now or lost < 0.15: return
	if q < 0.5: wound("left" if rand.next() < 0.5 else "right")
	elif q < 0.5 + lost * 0.6: wound("engine"); fx.burn(pos[0], pos[1] + 1.8, pos[2], 0.6, 0, 70, model)
## Lasting damage: left, right or engine. A lorry limps on a flat tyre; a tank with a thrown track slews round and stops.
func wound(part: String) -> void:
	if not alive or abandoned: return
	_torn = now
	if model.has_rig: model.wound(part)
	var d := driver
	if d == null:
		if part == "engine": immobile = true
		return
	var side := -1 if part == "left" else 1
	if part == "engine": d.engine = false; immobile = true; return
	if d.shape.tracked:
		d.engine = false; d.pull = -side * 0.13; immobile = true
		if not _lame: _shed(side)
		return
	_flats += 1
	if _flats > (2 if kind == "carrier" else 1): d.engine = false; immobile = true
	else: d.limp = side; d.crawl = 4.0 if kind == "carrier" and _flats < 2 else 1.9
func _exits(n: int) -> Array: return range(n).map(_exit)
func _tell(n: int, ways: Array, who: String) -> void:
	if on_bail.is_valid(): on_bail.call(n, ways, who)
## Everyone gets out and leaves it.
func bail() -> void:
	if riders != null and troops > 0 and alive: var k := troops; var ways := _exits(k); troops = 0; crew -= k; _tell(k, ways, "troops")
	var n := crew
	if n <= 0 or not alive or fly: return
	var ways := [] if def.get("roof", false) else _exits(n); crew = 0; troops = 0; _step = ""; abandoned = true; speed = absf(driver.v) if driver else 0.0; _doors(1)
	if ways.size(): _tell(n, ways, "crew")
## Pull up, turned to shield the way out, and let the troops off one after another. The crew stays.
func unload() -> void:
	if troops <= 0 or _step != "" or not alive or abandoned or fly: return
	_step = "stop"; _step_t = now; _step_n = 0; var d := driver; var T: Variant = threat
	if d == null: return
	var to := NAN
	if T != null:
		to = atan2(pos[0] - T[0], pos[2] - T[2])
		if kind == "carrier": to = to + 1.57 if absf(Driving.wrap_(to + 1.57 - yaw)) < 1.57 else to - 1.57
	d.halt(to, _bodies) # rear doors away from the danger, or the side of a carrier, whose doors are in its flanks
## Busy letting troops off
var unloading: bool: get = _unloading
func _unloading() -> bool: return _step != ""
## How far letting them off has got: stop, out, shut, or nothing
var _step := ""; var _step_t := 0.0; var _step_n := 0; var _open := 0.0
func _doors(k: float) -> void:
	if k == _open: return
	_open = k
	if model.has_rig: model.doors(k)
func _let_out(dt: float) -> void:
	var t := now; var d := driver
	match _step:
		"":
			if _open: _doors(maxf(0, _open - dt / 1.5))
		"stop":
			if speed < 0.15 and not (d and d.swinging): _step = "out"; _step_t = maxf(_step_t, t + 0.75)
		"out":
			_doors(minf(1, _open + dt / 0.7))
			if t < _step_t: return
			if troops > 0: var e := _exit(_step_n); _step_n += 1; troops -= 1; crew -= 1; _tell(1, [e], "troops"); _step_t = t + 0.5 + rand.next() * 0.2
			else: _step = "shut"; _step_t = t + 0.6
		"shut":
			if t < _step_t: return
			_doors(maxf(0, _open - dt / 1.5))
			if _open > 0: return
			_step = ""
			if d and d.path and threat != null: var wait := 2.0 if ours else 8 + rand.next() * 12; d.linger(wait, not ours and rand.next() < (0.35 if _gun else 0.75), _bodies) # stay and shoot, or pull back
## Where the next man steps down: through a door on the side away from the danger
func _exit(i: int) -> Dictionary:
	var S := body.shape; var T: Variant = threat; var sn := sin(yaw); var c := cos(yaw); var far := ((-1.0 if (T[0] - pos[0]) * c - (T[2] - pos[2]) * sn > 0 else 1.0) if T != null else 1.0 if i % 2 else -1.0); var u := far * (S.hw + 0.5); var v := (i % 3 - 1) * 0.9
	if model.exits.size():
		var ok: Array = model.exits.filter(func(e: Vector3) -> bool: return absf(e.x) < S.hw or signf(e.x) == far); var e: Vector3 = ok[i % ok.size()] if ok.size() else model.exits[0]; u = snappedf(e.x, 1e-6); v = snappedf(e.z, 1e-6)
	elif kind == "apc" or kind == "truck": u = 0.5 if i % 2 else -0.5; v = S.hl + 0.6 # out at the back
	var x := pos[0] + c * u + sn * v; var z := pos[2] - sn * u + c * v; return {"p": PackedFloat64Array([x, land.h(x, z), z]), "yaw": Driving.wrap_(yaw + (-signf(u) * PI / 2 if absf(u) >= S.hw else PI))}

func _slew(to: float, high: float, dt: float) -> void:
	var G: Dictionary = _gun; bearing = Driving.wrap_(bearing + clampf(to - bearing if G.side < 3 else Driving.wrap_(to - bearing), -G.turn * dt, G.turn * dt)); tilt += clampf(high - tilt, -G.tilt * dt, G.tilt * dt)
	if model.turret and kind != "jammer": model.turret.rotation.y = bearing
	if model.gun: model.gun.rotation.x = tilt
## Turn turret and gun towards p, or back to rest for null. Returns how far off they still are in radians, or INF when nobody can fire.
func aim(p: Variant, dt: float) -> float:
	if not _gun or not alive or abandoned or crew - troops <= 0: return INF
	if p == null: _slew(0, 0, dt); return absf(bearing) + absf(tilt)
	_aimed = now; var G: Dictionary = _gun; var A := axes; var dx: float = p[0] - pos[0]; var dy: float = p[1] - pos[1] - model.height * 0.8; var dz: float = p[2] - pos[2]; var vx := A[0] * dx + A[1] * dy + A[2] * dz; var vy := A[3] * dx + A[4] * dy + A[5] * dz; var vz := A[6] * dx + A[7] * dy + A[8] * dz
	var to := atan2(-vx, -vz); var high: float = G.lob if G.has("lob") else atan2(vy, sqrt(vx * vx + vz * vz))
	if absf(to) > G.side and driver == null: yaw = Driving.wrap_(yaw + clampf(to, -0.12 * dt, 0.12 * dt)); body.yaw = yaw; _settle(0) # the crew heaves the trails round
	_slew(clampf(to, -G.side, G.side), clampf(high, G.lo, G.hi), dt); var a := Driving.wrap_(to - bearing) * cos(high); var b := high - tilt; return sqrt(a * a + b * b)
## Takes a point (or, with `at` 0, a direction) from the space of the turret or gun out into the world, in full precision
func _outward(from: Node3D, p: PackedFloat64Array, at: float) -> PackedFloat64Array:
	var x := p[0]; var y := p[1]; var z := p[2]; var n: Node3D = from
	while n != model:
		var o := n.position; var a := x; var b := y; var c := z
		if n == model.gun: var q := cos(tilt); var r := sin(tilt); y = q * b - r * c; z = r * b + q * c
		elif n == model.turret: var q := cos(bearing); var r := sin(bearing); x = q * a + r * c; z = q * c - r * a
		else: var B := n.basis; x = B.x.x * a + B.y.x * b + B.z.x * c; y = B.x.y * a + B.y.y * b + B.z.y * c; z = B.x.z * a + B.y.z * b + B.z.z * c
		x += o.x * at; y += o.y * at; z += o.z * at; n = n.get_parent()
	var A := axes; return PackedFloat64Array([A[0] * x + A[3] * y + A[6] * z + pos[0] * at, A[1] * x + A[4] * y + A[7] * z + pos[1] * at, A[2] * x + A[5] * y + A[8] * z + pos[2] * at])
func muzzle() -> PackedFloat64Array:
	if model.gun and model.has_muzzle: var m: Vector3 = model.muzzle; return _outward(model.gun, PackedFloat64Array([m.x, m.y, m.z]), 1)
	var q := muzzle_dir(); var l := 5.5 if kind == "tank" else 2.4; return PackedFloat64Array([pos[0] + q[0] * l, pos[1] + model.height * 0.8 + q[1] * l, pos[2] + q[2] * l])
func muzzle_dir() -> PackedFloat64Array: return _outward(model.gun, PackedFloat64Array([0, 0, -1]), 0) if model.gun else _outward(model, PackedFloat64Array([-sin(bearing) * cos(tilt), sin(tilt), -cos(bearing) * cos(tilt)]), 0)
func _fly_by(dt: float, t: float, fx: Object) -> void:
	var f: Dictionary = def.fly; var V := _vel
	if alive or falling: _spin = fmod(_spin + dt * (20 if alive else 9), TAU); model.turret.rotation.y = _spin; _tail_spin = fmod(_tail_spin + dt * (88 if alive else 4), TAU); model.tail.rotation.x = _tail_spin
	if falling: # the tail is gone: it spins faster and faster and drops
		V[1] -= dt * (3.2 + _twist); V[0] *= 1 - dt * 0.35; V[2] *= 1 - dt * 0.35; _twist = minf(4.6, _twist + dt * 2.4); yaw += _twist * dt
		for i in 3: pos[i] += V[i] * dt
		_turn(-0.2 - _twist * 0.05, yaw, sin(t * 3.1) * 0.14 + 0.16); var y: float = land.h(pos[0], pos[2])
		if pos[1] <= y:
			pos[1] = y - 0.35; falling = false; _turn(-0.1, yaw, 0.34); model.turret.rotation.z = 0.16; speed = 0.0; model.char()
			if on_crash.is_valid(): on_crash.call()
		else: speed = 5.0
		_pose(); return
	speed = 0.0; var path: Array = f.path
	if not alive or held or _path_leg >= path.size():
		if _path_leg >= path.size(): model.visible = false
		return
	var p: Array = path[_path_leg]; var dx: float = p[0] - pos[0]; var dz: float = p[1] - pos[2]; var D := sqrt(dx * dx + dz * dz); var stay: float = p[3] if p.size() > 3 else 0.0; var stop := stay != 0; var gy: float = land.h(pos[0], pos[2]); var want: float = minf(f.speed, D * 0.32) if stop else f.speed; var l := D if D != 0 else 1.0; var ax := clampf(dx / l * want - V[0], -4.5, 4.5); var az := clampf(dz / l * want - V[2], -4.5, 4.5)
	V[0] += ax * dt; V[2] += az * dt; var high: float = p[2] + minf(38, D * 0.22) if stop else p[2]; V[1] += (clampf((gy + high - pos[1]) * 0.6, -5.0, 6.0) - V[1]) * minf(1, dt * 1.6); pos[0] += V[0] * dt; pos[1] = maxf(gy, pos[1] + V[1] * dt); pos[2] += V[2] * dt; var flat := sqrt(V[0] * V[0] + V[2] * V[2]); speed = sqrt(V[0] * V[0] + V[1] * V[1] + V[2] * V[2]) + 0.1
	if flat > 2.5: var h := atan2(V[0], V[2]) + PI; yaw += atan2(sin(h - yaw), cos(h - yaw)) * minf(1, dt * 0.9)
	var sn := sin(yaw); var c := cos(yaw); var fwd := -(ax * sn + az * c); var side := ax * c - az * sn; var k := minf(1, dt * 2.2); _turn(turned[0] + (clampf(-fwd * 0.05 - flat * 0.003, -0.3, 0.22) - turned[0]) * k, yaw, turned[2] + (clampf(-side * 0.07, -0.35, 0.35) - turned[2]) * k); _pose()
	var agl := pos[1] - gy
	if agl < 16 and Rand.any() < dt * 34 * (1 - agl / 16): var a := Rand.any() * 6.28; var R := 4 + Rand.any() * 8; fx.dust(pos[0] + cos(a) * R, gy, pos[2] + sin(a) * R, 3.2, cos(a) * 9, sin(a) * 9)
	if not (D < 6 and agl < p[2] + 1.2 if stop else D < 30): return
	# The troops go out of the side door one at a time, an equal share at each landing. It waits for them, and whoever is still aboard when it is hit goes down with it.
	if stop and _hover == 0:
		var stops := 0
		for i in range(_path_leg, path.size()): stops += int(path[i].size() > 3 and path[i][3] != 0)
		_lot = ceili(float(troops) / maxi(1, stops)); _lot_t = 1.4
	if stop and _lot > 0:
		_lot_t -= dt
		if _lot_t <= 0: _lot -= 1; _lot_t = 0.7 + rand.next() * 0.3; landed += 1; troops -= 1; crew -= 1; var x := pos[0] - c * 2.1 - sn * 3.55; var z := pos[2] + sn * 2.1 - c * 3.55; _tell(1, [{"p": PackedFloat64Array([x, land.h(x, z), z]), "yaw": Driving.wrap_(yaw + PI / 2)}], "troops")
	if stop and not go and (_hover < stay or _lot > 0): _hover += dt
	else: _path_leg += 1; _hover = 0.0
func kill(fx: Object) -> void:
	# Now and then somebody is out of the hatch before the fire gets there
	if riders != null and troops > 0 and alive: var n := troops; var ways := _exits(n); troops = 0; crew -= n; _tell(n, ways, "hurt")
	var aboard := 0 if def.get("roof", false) else crew
	if alive and not fly and aboard > 0 and rand.next() < (0.25 if kind == "tank" else 0.4): var n := mini(aboard, 1 if rand.next() < 0.6 else 2); _tell(n, _exits(n) if on_bail.is_valid() else [], "crew")
	crew = 0; troops = 0; _step = ""; alive = false; hp = 0.0
	if fly: falling = true; _twist = 0.8; fx.burn(pos[0], pos[1] + 3, pos[2], 1.6, 0.7, 60, model); return
	model.char(); var d := driver; var roll := d.v * absf(d.v) / 9 if d else 0.0
	if d: d.still = true
	var c := _centre()
	if kind == "fueltank": _size = Vector3(1.02, 0.72, 1.02); _show()
	if kind == "tank" and model.turret:
		var g: Node3D = model.turret; var rel := g.transform; var up: Node = g.get_parent()
		while up != model: rel = up.transform * rel; up = up.get_parent()
		var T := Toss.new(); T.p = _outward(g, PackedFloat64Array([0, 0, 0]), 1); var b := (model.transform.basis * rel.basis).orthonormalized(); T.turn = b.get_euler(EULER_ORDER_XYZ); g.get_parent().remove_child(g); g.basis = b; g.rotation = T.turn; g.position = Vector3(T.p[0], T.p[1], T.p[2]); w.add_child(g)
		var x := (Rand.any() - 0.5) * 6; var y := 9 + Rand.any() * 5; var z := (Rand.any() - 0.5) * 6; T.v = PackedFloat64Array([x, y, z]); T.wx = 3 + Rand.any() * 3; T.wz = Rand.any() * 4 - 2; toss = T; var keep := []; var kept := []
		for i in _parts.size():
			if _parts[i].what == "hull": keep.append(_parts[i]); kept.append(boxes[i])
		_parts = keep; boxes = kept
	if kind == "jammer": model.turret.rotation.z = 1.2; model.turret.position.y = 3.4
	var tank := kind == "fueltank"; fx.burn(c[0], c[1] + 0.6, c[2], 4.0 if tank else 0.9 if kind == "howitzer" or kind == "ammo" else 1.5, 1.0 if tank else 0.75, 40.0 if kind == "howitzer" else 1e9, model if roll else null); w.add_scorch(pos[0] - sin(yaw) * roll, pos[2] - cos(yaw) * roll, 16.0 if tank else 6.5)
func dispose() -> void:
	marks.clear(); land.shut.clear(); land.men = []
	if model.turret and not model.is_ancestor_of(model.turret): model.turret.queue_free()
	model.queue_free()
	# Nothing may go on holding on to anything else
	_seen.clear(); on_bail = Callable(); on_crash = Callable(); _churn = null; _listed = null; _bodies.clear()
	for b: Colliders.Box in boxes: b.ref = null
	if driver: driver.forget()
