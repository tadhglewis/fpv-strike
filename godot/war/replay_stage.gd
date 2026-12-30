class_name ReplayStage
## Strike replays, the part that knows the game: writes the tape while you fly, picks out the hits, and later puts the past back on the screen for a few seconds.
## While a replay runs the game stands still. Everything it moves is noted first and put back exactly as it was. How the tape, the scoring and the camera work is in replay.gd.

## What sits where on the tape: the drone, the Reaper, the spot it looks at, things in flight, then two places for each vehicle (body, turret) and one for each man
const DRONE := 0
const PLANE := 1
const AIM := 2
const SHOTS := 3
const CAST := 35
const FLYING := CAST - SHOTS
const STRIDE := 1024
const TYPES := ["strike", "dropper", "freestyle", "warthog"]
const BUSY := ["", "wave", "work", "crawl"]
enum K {explode = 1, dust, mud, rubble, trail, spark, tracer, flash, kick, gun, backblast, puff, cloud, burst}
const NONE := Transform3D(Vector3.ZERO, Vector3.ZERO, Vector3.ZERO, Vector3.ZERO)
static func away(a: PackedFloat64Array, p: Vector3) -> float: var x := a[0] - p.x; var y := a[1] - p.y; var z := a[2] - p.z; return sqrt(x * x + y * y + z * z)
static func at3(p: Variant) -> Vector3: return Vector3(p[0], p[1], p[2])

## The game's effects, which write every one of themselves onto the tape on their way to the screen. Fires last longer, so they have a list of their own.
class Fx extends Effects:
	var stage: ReplayStage = null; var _deep := 0
	func _mark(k: int, a: Vector3, b := Vector3.ZERO, c := Vector3.ZERO) -> void:
		if stage and stage.live and not stage.on and not stage.off and _deep == 0: stage.tape.mark(stage.now(), k, a, b, c)
	func explode(p: Variant, size: float, on_ground := true) -> void: _mark(K.explode, ReplayStage.at3(p), Vector3(size, 1 if on_ground else 0, 0)); super(p, size, on_ground)
	func dust(x: float, y: float, z: float, k: float, vx := 0.0, vz := 0.0) -> void: _mark(K.dust, Vector3(x, y, z), Vector3(k, vx, vz)); super(x, y, z, k, vx, vz)
	func mud(x: float, y: float, z: float, vx: float, vy: float, vz: float) -> void: _mark(K.mud, Vector3(x, y, z), Vector3(vx, vy, vz)); super(x, y, z, vx, vy, vz)
	func rubble(p: Variant, k: float) -> void: _mark(K.rubble, ReplayStage.at3(p), Vector3(k, 0, 0)); super(p, k)
	func trail(p: Variant, k := 1.0) -> void: _mark(K.trail, ReplayStage.at3(p), Vector3(k, 0, 0)); super(p, k)
	func spark(p: Variant, n := 8) -> void: _mark(K.spark, ReplayStage.at3(p), Vector3(n, 0, 0)); super(p, n)
	func puff(p: Variant, k: float) -> void: _mark(K.puff, ReplayStage.at3(p), Vector3(k, 0, 0)); super(p, k)
	func tracer(a: Variant, d: Variant, dist: float, ours := false, k := 1.0) -> void: _mark(K.tracer, ReplayStage.at3(a), ReplayStage.at3(d), Vector3(dist, k if ours else -k, 0)); super(a, d, dist, ours, k)
	func flash(a: Variant, d: Variant, k: float) -> void: _mark(K.flash, ReplayStage.at3(a), ReplayStage.at3(d), Vector3(k, 0, 0)); super(a, d, k)
	func kick(x: float, y: float, z: float, k: float) -> void: _mark(K.kick, Vector3(x, y, z), Vector3(k, 0, 0)); super(x, y, z, k)
	func burst(p: Variant, on_ground := true, metal := false) -> void: _mark(K.burst, ReplayStage.at3(p), Vector3(1 if on_ground else 0, 1 if metal else 0, 0)); super(p, on_ground, metal)
	func cloud(p: Variant, v: Variant, k: float) -> void: _mark(K.cloud, ReplayStage.at3(p), ReplayStage.at3(v), Vector3(k, 0, 0)); super(p, v, k)
	func gun(a: Variant, d: Variant) -> void: _mark(K.gun, ReplayStage.at3(a), ReplayStage.at3(d)); _deep += 1; super(a, d); _deep -= 1
	func backblast(a: Variant, yaw: float, k := 1.0) -> void: _mark(K.backblast, ReplayStage.at3(a), Vector3(yaw, k, 0)); super(a, yaw, k)
	func burn(x: float, y: float, z: float, size: float, fire: float, seconds := 1e9, follow: Node3D = null) -> Emitter:
		if stage and stage.live and not stage.on: stage.lit(x, y, z, size, fire, seconds, follow)
		return super(x, y, z, size, fire, seconds, follow)
	func update(dt: float, cam: Vector3) -> void: # the last thing the game does each step, once everything has moved
		super(dt, cam)
		if stage and not stage.on: stage.tick()
	func raw(dt: float, cam: Vector3) -> void: super.update(dt, cam)
	## Set off one effect from the tape
	func play(kind: int, p: Vector3, d: Vector3, e: Vector3) -> void:
		match kind:
			K.explode: explode(p, d.x, d.y > 0)
			K.dust: dust(p.x, p.y, p.z, d.x, d.y, d.z)
			K.mud: mud(p.x, p.y, p.z, d.x, d.y, d.z)
			K.rubble: rubble(p, d.x)
			K.trail: trail(p, d.x)
			K.spark: spark(p, int(d.x))
			K.tracer: tracer(p, d, e.x, e.y > 0, absf(e.y))
			K.flash: flash(p, d, e.x)
			K.kick: kick(p.x, p.y, p.z, d.x)
			K.gun: gun(p, d)
			K.backblast: backblast(p, d.x, d.y)
			K.puff: puff(p, d.x)
			K.cloud: cloud(p, d, e.x)
			K.burst: burst(p, d.x > 0, d.y > 0)

## What a camera must keep out of: ground, buildings as they stood at the time, trees and vehicles
class Walls extends Replay.Solid:
	const S := Colliders.S
	var w: BakedMap; var gone: Array; var _squares := {}
	## gone: boxes of parts that have come down since
	func _init(world: BakedMap, down: Array = []) -> void: w = world; gone = down.filter(func(b: Colliders.Box) -> bool: return b.what != "wire")
	func ground(x: float, z: float) -> float: return w.height(x, z)
	## What stands in one square of the grid, wires left out. Nothing moves while a camera is being placed, so each square is only looked through once.
	func _square(k: int) -> Array:
		if not _squares.has(k): _squares[k] = w.grid.g[k].filter(func(b: Colliders.Box) -> bool: return b.what != "wire") if w.grid.g.has(k) else []
		return _squares[k]
	static func _touch(b: Colliders.Box, x: float, y: float, z: float, r: float) -> bool:
		var c := b.c; var dx := x - c[0]; var dy := y - c[1]; var dz := z - c[2]; var far := r + b.r
		if dx * dx + dy * dy + dz * dz > far * far: return false
		var m := b.m; var h := b.h; var d2 := 0.0; var q := absf(dx * m[0] + dy * m[1] + dz * m[2]) - h[0]
		if q > 0: d2 = q * q
		q = absf(dx * m[3] + dy * m[4] + dz * m[5]) - h[1]
		if q > 0: d2 += q * q
		q = absf(dx * m[6] + dy * m[7] + dz * m[8]) - h[2]
		if q > 0: d2 += q * q
		return d2 <= 1e-12 or d2 < r * r
	func hits(p: PackedFloat64Array, r: float) -> bool:
		var x := p[0]; var y := p[1]; var z := p[2]
		if y - r < w.height(x, z): return true
		for i in range(floori((x - r) / S), floori((x + r) / S) + 1):
			for j in range(floori((z - r) / S), floori((z + r) / S) + 1):
				for b: Colliders.Box in _square((i + 512) * 2048 + j + 512):
					if _touch(b, x, y, z, r): return true
		for b: Colliders.Box in gone:
			if _touch(b, x, y, z, r): return true
		for b: Colliders.Box in w.dynamic:
			if b.what != "wire" and _touch(b, x, y, z, r): return true
		var T := w.trees
		for t in w.around(x, z, 1 + r):
			var o := t * 8
			if int(T[o + 5]) == 5 or w.down.has(t) or y >= T[o + 1] + T[o + 6] * 0.8: continue
			var dx := T[o] - x; var dz := T[o + 2] - z
			if sqrt(dx * dx + dz * dz) < 0.25 * T[o + 3] + r: return true
		return false
	func clear(a: PackedFloat64Array, b: PackedFloat64Array, leaves := false) -> float:
		var ax := a[0]; var ay := a[1]; var az := a[2]; var dx := b[0] - ax; var dy := b[1] - ay; var dz := b[2] - az; var L := sqrt(dx * dx + dy * dy + dz * dz); var n := mini(120, ceili(L / 0.8)); var t := 1.0
		for i in range(1, n + 1):
			var k := float(i) / n
			if ay + dy * k < w.height(ax + dx * k, az + dz * k): t = (i - 1.0) / n; break
		var L2 := L * L if L > 0 else 1.0; var seen := {}
		for i in range(floori(minf(ax, b[0]) / S), floori(maxf(ax, b[0]) / S) + 1):
			for j in range(floori(minf(az, b[2]) / S), floori(maxf(az, b[2]) / S) + 1):
				var cx := (i + 0.5) * S - ax; var cz := (j + 0.5) * S - az # how far the middle of the square is to the side of the line, seen from above
				if absf(cx * dz - cz * dx) > (absf(dx) + absf(dz)) * S * 0.501 + 1e-6: continue
				t = _ray(_square((i + 512) * 2048 + j + 512), a, b, ax, ay, az, dx, dy, dz, L2, t)
		if gone.size(): t = _ray(gone, a, b, ax, ay, az, dx, dy, dz, L2, t)
		if L < 90:
			var T := w.trees; var f2 := dx * dx + dz * dz
			for q in w.around(ax + dx * 0.5, az + dz * 0.5, L / 2 + 6):
				var o := q * 8; var h := T[o + 6]; var s := 0.25 * T[o + 3]; var wide := maxf(s, h * 0.3) if leaves else s; var ex := T[o] - ax; var ez := T[o + 2] - az; var u := clampf((ex * dx + ez * dz) / f2, 0, 1) if f2 > 0 else 0.0; var gx := ex - dx * u; var gz := ez - dz * u
				if gx * gx + gz * gz > wide * wide or int(T[o + 5]) == 5 or w.down.has(q): continue
				var top := T[o + 1] + h * 0.8
				for i in n + 1:
					var k := float(i) / n if n else 0.0
					if k >= t: break
					var x := dx * k - ex; var y := ay + dy * k; var z := dz * k - ez; var r := sqrt(x * x + z * z)
					if y < top and r < s: t = k; break
					if leaves: var e := r / (h * 0.3); var g := (y - T[o + 1] - h * 0.62) / (h * 0.42); if sqrt(e * e + g * g) < 0.85: t = k; break
		return t
	## The nearest of these boxes along the line, or t
	static func _ray(list: Array, a: PackedFloat64Array, b: PackedFloat64Array, ax: float, ay: float, az: float, dx: float, dy: float, dz: float, L2: float, t: float) -> float:
		for x: Colliders.Box in list:
			var c := x.c; var ex := c[0] - ax; var ey := c[1] - ay; var ez := c[2] - az; var u := (ex * dx + ey * dy + ez * dz) / L2; u = 0.0 if u < 0 else t if u > t else u; ex -= dx * u; ey -= dy * u; ez -= dz * u
			if ex * ex + ey * ey + ez * ez > x.r * x.r + 1e-9: continue
			var q := Colliders.ray_box(x, a, b)
			if q >= 0 and q < t: t = q
		return t

class Track:
	var slot: int; var u: Unit = null; var s: Soldier = null; var out := false; var speed := 0.0; var sig := 0; var again := 0.0; var looks: Array = []; var worn: Variant = null # looks: [from when, how it looked]; worn: the one it has on in a replay
	var home: Node = null; var still := false # where a turret belongs; somebody who will not move again
class Moment:
	var open := false; var hit := Replay.Hit.new(); var pts := 0.0
class Fire:
	var x: float; var y: float; var z: float; var size: float; var fire: float; var t: float; var seconds: float; var follow: Node3D; var tied := false
## Something that flew, and a copy of it to show later: the real one is thrown away when it lands
class Flown extends RefCounted:
	var real: Node3D; var copy: Node3D
	func _init(o: Node3D) -> void: real = o; copy = o.duplicate(0)
	func _notification(what: int) -> void:
		if what == NOTIFICATION_PREDELETE and is_instance_valid(copy): copy.free()
## Stands in for a vehicle when headlights are drawn
class Stand:
	var driver: Driving.Driver; var out := true; var speed := 0.0; var pos := PackedFloat64Array([0, 0, 0]); var yaw := 0.0

var tape := Replay.tape()
var best := Replay.Best.new()
var fresh: Replay.Clip = null # the last hit worth seeing, until it is seen
var off := false # turned off in the settings: nothing is written down
var live := false # a mission is on
var craft := {} # the drones to show, by type
var plane: ReaperModel = null
var w: BakedMap
var fx: Fx
var _g: Battle = null # the war side, or null
var _f: Flight = null # the flying side, or null
var _city_was := Callable() # who was told of falling houses in a city before we listened in
var _last := -1.0
var _n := CAST
var _tracks: Array[Track] = []
var _slot := {}
var _men: Array[Track] = []
var _shot := {} # which place each thing in flight has, by its number
var _who: Array = []
var _seen_at := PackedFloat64Array()
var _from: Array[Vector3] = []
var _mine := PackedByteArray()
var _moments: Array[Moment] = []
var _kills := 0
var _score := 0
var _fast := 0.0
var _resets := 0
var _gate := 0
var _trick: Variant = null
var _breaks: Array = [] # [part, when]
var _trees: Array = [] # [number, when]
var _scorched := 0
var _marks: Array = [] # [x, z, when]
var _fires: Array[Fire] = []
var _pools := {}
var _born := PackedFloat64Array()
var _spot := Replay.Pose.new()
var _poses := {}
var _names: Array = []
var _list: Array[Replay.Clip] = []

## Everything the tape and the kept hits will ever take, in bytes
var bytes: int:
	get: return tape.bytes + best.bytes

func _init() -> void:
	_who.resize(SLOTS_); _seen_at.resize(FLYING); _from.resize(FLYING); _mine.resize(FLYING)
	for i in 4: _moments.append(Moment.new())
const SLOTS_ := Replay.SLOTS

## A new map: listen in on its effects and its buildings. They live as long as the map does.
func open(map: BakedMap, effects: Fx) -> void:
	detach(); w = map; fx = effects; fx.stage = self; var D: Destruction = w.destruction; _pools = {}
	if D:
		D.on_break = func(n: Destruction.Part) -> void:
			if live and not on: _breaks.append([n, now()])
		for m in D.pools: _pools[m] = _pools.size()
	_born.resize(_pools.size() * STRIDE); _born.fill(-1)
func now() -> float: return _g.time if _g else _f.time
func _drone() -> Drone: return _g.drone if _g else _f.d
func _phase() -> String: return _g.phase if _g else _f.phase
## The mission is over and will be taken down.
func detach() -> void:
	if on: end()
	if _g: _g.on_blast = Callable()
	if _city_was.is_valid(): w.city.on_fall = _city_was; _city_was = Callable()
	live = false; _g = null; _f = null; craft = {}; plane = null; tape.clear(); best.clear(); fresh = null; _list = []; _last = -1.0; _n = CAST; _tracks = []; _slot = {}; _men = []; _shot = {}; _who.fill(null); _seen_at.fill(-99); _breaks = []; _trees = []; _marks = []; _fires = []; _born.fill(-1)
	for m in _moments: m.open = false
## Start on a mission: a battle, or a flight on the other side. drones: what to show them with, by type.
func attach(g: Battle, f: Flight, drones: Dictionary, big: ReaperModel = null) -> void:
	detach(); _g = g; _f = f; craft = drones; plane = big; live = true; _scorched = w.scorch_i; _trees = w.down.keys().map(func(i: int) -> Array: return [i, -1.0]); _kills = g.kills if g else 0; _score = g.score if g else f.score; var D: Destruction = w.destruction
	if _names.is_empty() and g:
		_names = Figure.pose_names()
		for i in _names.size(): _poses[_names[i]] = i
	if f: var F := f.flying; _resets = F.resets; _gate = F.run.gate if F.run else 0; _trick = F.style.last if F.style else null
	if g: g.on_blast = func(p: PackedFloat64Array, size: float) -> void:
		if not on and not off: _struck(p, size)
	if D:
		for c: Destruction.Chunk in D.chunks: c.rep = -1
		if g:
			var fall := D.on_fall
			D.on_fall = func(at: PackedFloat64Array, volume: float, id: int) -> void:
				var m := _near(at[0], at[1], at[2], 45)
				if m: m.hit.fell += volume
				fall.call(at, volume, id)
	if w.city and g:
		var fall: Callable = w.city.on_fall; _city_was = fall
		w.city.on_fall = func(at: PackedFloat64Array, volume: float, r: float, within: Callable, count := true, after := 0.5) -> void:
			var m := _near(at[0], at[1], at[2], 45 + r)
			if m: m.hit.fell += volume
			fall.call(at, volume, r, within, count, after)

# ------------------------------------------------------------ writing it down

func lit(x: float, y: float, z: float, size: float, fire: float, seconds: float, follow: Node3D) -> void:
	if _fires.size() > 255: _fires.pop_front()
	var q := Fire.new(); q.x = x; q.y = y; q.z = z; q.size = size; q.fire = fire; q.t = now(); q.seconds = seconds; q.follow = follow; q.tied = follow != null; _fires.append(q)
func _burn(q: Fire, seconds: float) -> void: fx.burn(q.x, q.y, q.z, q.size, q.fire, seconds, q.follow if q.tied and is_instance_valid(q.follow) else null)
func _track(x: Object, u: Unit, s: Soldier) -> Track:
	var t: Track = _slot.get(x)
	if t: return t
	if _n + (2 if u else 1) > SLOTS_: return null
	t = Track.new(); t.slot = _n; t.u = u; t.s = s; t.out = x.out
	if u: t.sig = _sign(u); t.looks = [[-1.0, u.model.look()]]; t.home = u.model.turret.get_parent() if u.model.turret else null
	_n += 2 if u else 1; _slot[x] = t; _tracks.append(t); return t
## Changes whenever a vehicle may look different
static func _sign(u: Unit) -> int: return int(u.alive) | int(u.immobile) << 1 | int(u.bogged) << 2 | int(u.abandoned) << 3 | int(maxf(0, u.hp) * 200 + 0.5) << 4
## A place for something in flight: the one that has been empty longest
func _lane(o: Node3D, t: float, mine: bool) -> void:
	var id := o.get_instance_id(); var i: int = _shot.get(id, -1); var p := o.position
	if i < 0:
		i = 0
		for k in range(1, FLYING):
			if _seen_at[k] < _seen_at[i]: i = k
		for q in _shot:
			if _shot[q] == i: _shot.erase(q); break
		_shot[id] = i; _who[SHOTS + i] = Flown.new(o); _from[i] = p
	_seen_at[i] = t; _mine[i] = 1 if mine else 0; tape.put(SHOTS + i, p, o.quaternion)
func tick() -> void:
	if not live or off: return
	var t := now(); _events(t); var d := _drone(); _fast = d.speed()
	if t - _last < 1.0 / Replay.RATE - 0.004: return
	_last = t; var F := tape; F.begin(t); var g := _g; var R: Reaper = g.reaper if g else null
	if _phase() == "fly":
		if R: F.put(PLANE, at3(R.p), Quaternion.from_euler(Vector3(0, R.yaw, R.bank)), Replay.pack(R.left.agm, R.left.gbu)); F.put(AIM, at3(R.aim), Quaternion.IDENTITY)
		else:
			var om := 0.0
			for x in d.om: om += x
			F.put(DRONE, at3(d.p), Quaternion(d.q[0], d.q[1], d.q[2], d.q[3]), Replay.pack(TYPES.find(g.type) if g else 2, g.bombs_left if g else 0, int(minf(255, om / d.n / 16))))
	if g: _cast(g, t, R)
	var D: Destruction = w.destruction
	if D and D.chunks.size():
		var at := F.bits; var most := F.bit_max; var room := Replay.PER; var code := F.bit_code; var ps := F.bit_pos; var rs := F.bit_rot
		for c: Destruction.Chunk in D.chunks:
			if c.rep < 0: _chunk(c, t)
			if room <= 0: continue
			var i := at % most; var q := c.q; at += 1; room -= 1; code[i] = c.rep; ps[i] = Vector3(c.x, c.y, c.z); rs[i] = Vector4(q.x, q.y, q.z, q.w)
		F.bits = at; F.bit_n[(F.head - 1) % F.n] = Replay.PER - room
	if w.down.size() > _trees.size():
		for i: int in w.down.keys().slice(_trees.size()): _trees.append([i, t])
	while _scorched < w.scorch_i:
		var v := w.scorch[_scorched % 24]; _scorched += 1; _marks.append([v.x, v.y, t])
		if _marks.size() > 24: _marks.pop_front()
## A loose piece seen for the first time: its number and size as the tape keeps them, and when it came off
func _chunk(c: Destruction.Chunk, t: float) -> void:
	if not _pools.has(c.mat):
		var n := _born.size(); _pools[c.mat] = _pools.size(); _born.resize(n + STRIDE)
		for i in range(n, n + STRIDE): _born[i] = -1
	var k: int = _pools[c.mat] * STRIDE + c.i; _born[k] = t - c.t; c.rep = Replay.Frames.code(k, c.s[0], c.s[1], c.s[2])
## Everybody and everything on the war side
func _cast(g: Battle, t: float, R: Reaper) -> void:
	for b in g.bombs: if b.mesh: _lane(b.mesh, t, true)
	if g.hog:
		for s in g.hog.shells: _lane(s.mesh, t, true)
	if R:
		for s in R.shots: _lane(s.mesh, t, true)
	for s: Object in g.combat.rounds:
		if s.mesh: _lane(s.mesh, t, false)
	var P := tape.P; var Q := tape.R; var A := tape.A; var O := tape.O
	for u: Unit in g.units:
		var k: Track = _slot.get(u)
		if k == null:
			k = _track(u, u, null)
			if k == null: continue
		var m: VehicleModel = u.model; var s := _sign(u); var i := k.slot
		if s != k.sig or (k.again > 0 and t > k.again):
			k.again = t + 0.25 if s != k.sig else 0.0; k.sig = s
			if k.looks.size() > 11: k.looks.remove_at(1)
			k.looks.append([t, m.look()])
		k.out = u.out; k.speed = u.speed
		if not m.visible: continue
		var q := m.quaternion; P[i] = m.position; Q[i] = Vector4(q.x, q.y, q.z, q.w); A[i] = 1 if k.out else 0; O[i] = 1; var T := m.turret
		if T: var v := int(clampf(((m.gun.rotation.x if m.gun else 0.0) + 0.5) / 2.5 * 65535, 0, 65535)); q = T.quaternion; i += 1; P[i] = T.position; Q[i] = Vector4(q.x, q.y, q.z, q.w); A[i] = (0 if T.get_parent() == k.home else 1) | (v >> 8) << 8 | (v & 255) << 16; O[i] = 1
	for n in g.squad.size():
		var s: Soldier = g.squad[n]; var k: Track = _men[n] if n < _men.size() else null
		if k == null or k.s != s:
			k = _track(s, null, s)
			if k == null: continue
			if n == _men.size(): _men.append(k)
			elif n < _men.size(): _men[n] = k
		var i := k.slot; O[i] = 1
		if k.still: continue # has long been lying there: the place and pose of the last sample are his
		k.out = s.out; k.still = not s.alive and s._fallen >= 2.5; var B: Figure = s.body; var q := s.root.quaternion; var busy := B.busy; P[i] = s.root.position; Q[i] = Vector4(q.x, q.y, q.z, q.w)
		var a := 0 if busy == "" else BUSY.find(busy)
		if B.tube: a |= 4
		if B.rifle.visible: a |= 8
		if B.launcher.visible: a |= 16
		if B.round.visible: a |= 32
		if s._lost: a |= 64
		if s.pace == "drag": a |= 128
		A[i] = _poses[B.pose] | a << 8 | int(clampf((B.pitch + 1) * 100, 0, 255)) << 16 | int(clampf(B.kick * 100, 0, 255)) << 24

# ------------------------------------------------------------ picking out the hits

## The hit still being watched that is nearest to a place
func _near(x: float, y: float, z: float, r: float) -> Moment:
	var b: Moment = null; var p := Vector3(x, y, z)
	for m in _moments:
		if m.open:
			var d := away(m.hit.at, p)
			if d < r: r = d; b = m
	return b
func _start(how: String, at: PackedFloat64Array, t: float, by: int, speed: float) -> Moment:
	for m in _moments:
		if not m.open: m.open = true; m.pts = 0; var h := Replay.Hit.new(); h.how = how; h.at = at.duplicate(); h.t = t; h.by = by; h.speed = speed; m.hit = h; return m
	return null
## Something of the player's went off. What it did is counted over the next moments.
func _struck(p: PackedFloat64Array, size: float) -> void:
	var g := _g; var t := g.time; var by := -1; var how := "strike"; var far := 0.0
	if g.phase == "lost" and g.phase_t == 0 and g.type == "strike": by = DRONE; far = away(p, at3(w.home_at))
	else:
		var r := 60.0
		for i in FLYING:
			var o: Flown = _who[SHOTS + i]
			if o == null or not _mine[i] or t - _seen_at[i] > 0.12: continue
			var q := o.real.position if is_instance_valid(o.real) else tape.P[SHOTS + i]; var d := away(p, q)
			if d < r: r = d; by = SHOTS + i; how = "shot" if g.reaper or g.hog else "drop"; far = away(p, _from[i])
		if by > 0: _seen_at[by - SHOTS] = minf(_seen_at[by - SHOTS], t - 0.2)
	var m := _near(p[0], p[1], p[2], 30)
	if m and t - m.hit.t < 1.5: m.hit.size = maxf(m.hit.size, size); return
	if by < 0: return
	var n := _start(how, p, t, by, _fast if by == DRONE else 0.0)
	if n: n.hit.size = size; n.hit.far = far
## A trick, a gap or a gate. One straight after another belongs to the same moment.
func _feat(how: String, pts: float, t: float) -> void:
	var d := _drone()
	for m in _moments:
		if m.open and absf(t - m.hit.t) < 1.5:
			m.hit.pts += pts
			if pts > m.pts or (how != "gate" and m.hit.how == "gate"): m.pts = pts; m.hit.how = how; m.hit.t = t; m.hit.at = d.p.duplicate()
			return
	var m := _start(how, d.p, t, DRONE, d.speed())
	if m: m.hit.pts = pts; m.pts = pts
func _events(t: float) -> void:
	var kills := (_g.kills if _g else 0) - _kills; var score := (_g.score if _g else _f.score) - _score
	if kills or score: _kills += kills; _score += score; _credit(kills, score)
	if _f:
		var F := _f.flying
		if F.resets != _resets: _resets = F.resets; flush()
		if _f.d.crashed:
			for m in _moments: m.hit.spoilt = true
		if F.style:
			var s := F.style.last
			if s.size() and not is_same(s, _trick): _feat("gap" if F.gaps.any(func(q: Course.Gate) -> bool: return q.def.get("name") == s.name) else "trick", s.pts, t - 0.45)
			_trick = s
		for q in F.tricks: _feat("trick", q.pts, t - 0.45)
		var n := F.run.gate if F.run else 0
		if n > _gate: _feat("gate", 0, t)
		_gate = n
	for m in _moments:
		if m.open and t >= m.hit.t + Replay.AFTER: _commit(m)
## Points and losses since the last step go to the hit nearest to whoever has just been knocked out
func _credit(kills: int, score: int) -> void:
	var m: Moment = null; var n := 0; var quick := 0.0
	for k in _tracks:
		if k.u and k.u.out and not k.out:
			var p: Vector3 = k.u.model.position; var q := _near(p.x, p.y, p.z, 70)
			if m == null: m = q
			if not k.u.ours and q: n += 1; quick = maxf(quick, k.speed)
	if m == null:
		for k in _tracks:
			if k.s and k.s.out and not k.out:
				var p := k.s.pos; m = _near(p[0], p[1], p[2], 40)
				if m: break
	if m == null:
		for q in _moments:
			if q.open and (m == null or q.hit.t > m.hit.t): m = q
	if m == null: return
	var H := m.hit; var men := maxi(0, kills - n); H.men += men; H.vehicles += mini(n, maxi(0, kills)); H.moving = maxf(H.moving, quick)
	if score < 0: H.spoilt = true
	else: H.worth += maxi(0, score - men * 40)
## Finish every hit still being watched with what there is.
func flush() -> void:
	for m in _moments:
		if m.open: _commit(m)
func _commit(m: Moment) -> void:
	m.open = false; var H := m.hit
	if H.t - tape.from < 0.6 or _last - H.t < 0.35: return
	if H.how != "drop" and H.how != "shot": H.gap = _squeeze(H)
	var score := Replay.rate(H); var c := best.room(score) if score > 0 else null
	if c == null: return
	c.frames.take(tape, H.t - Replay.BEFORE, H.t + Replay.AFTER); c.hit = H.copy(); c.score = score; c.seen = false; fresh = c; c.who = _who.duplicate(); _list = best.list
## Boxes that stood at time t and are gone now
func _fallen(t: float) -> Array:
	var o := []
	for b in _breaks:
		if b[1] > t: o.append_array(b[0].boxes)
	if w.city and _g: o.append_array(w.city.falls.gone(w.city.falls.now - (_g.time - t)))
	return o
## The narrowest place it came through on the way, wall to wall
func _squeeze(H: Replay.Hit) -> float:
	var W := Walls.new(w, _fallen(H.t - 2)); var P := _spot; const R := 4.0; var fly := H.how != "strike"; var x := 0.0; var z := 0.0; var least := INF; var u := -1.0 if fly else -1.7; var a := PackedFloat64Array([0, 0, 0]); var free := func(sx: float, sy: float, sz: float) -> float: return W.clear(a, PackedFloat64Array([a[0] + sx * R, a[1] + sy * R, a[2] + sz * R]))
	while u < (0.5 if fly else -0.12):
		if tape.pose(DRONE, H.t + u, P):
			var dx := P.p[0] - x; var dz := P.p[2] - z; var l := sqrt(dx * dx + dz * dz); x = P.p[0]; z = P.p[2]
			if l >= 0.02 and l <= 5:
				a[0] = x; a[1] = P.p[1]; a[2] = z; var p: float = free.call(-dz / l, 0.0, dx / l); var q: float = free.call(dz / l, 0.0, -dx / l) if p < 1 else 1.0
				if p < 1 and q < 1: least = minf(least, (p + q) * R)
				var up: float = free.call(0.0, 1.0, 0.0); var down: float = free.call(0.0, -1.0, 0.0) if up < 1 else 1.0
				if up < 1 and down < 1: least = minf(least, (up + down) * R)
		u += 0.04
	return least

# ------------------------------------------------------------ putting it back on

## How everything stood before a replay
class Kept:
	var units: Array = []; var men: Array = []; var trees: Array = []; var burns: Array = []; var loose := {}; var skins: Array = []; var air: Effects.Air_; var shots: Array = []; var dynamic: Array = []
class KeptUnit:
	var u: Unit; var look: Dictionary; var at: Transform3D; var seen: bool; var up: Node; var turret: Transform3D; var turret_seen := true; var rolled := 0.0; var stand: Stand
class KeptMan:
	var s: Soldier; var at: Transform3D; var seen: bool; var pose: String; var busy: String; var pitch: float; var kick: float; var tube: bool; var feet: PackedFloat64Array; var hands: Array; var lost: bool
var on := false
var done := false
var clip: Replay.Clip = null
var line: Replay.Timeline = null
var view := Replay.View.new() # where the camera is
var time := 0.0 # how far into it we are, in seconds on screen
var _u := 0.0
var _kept: Kept = null
var _director: Replay.Director_ = null
var _k := 0
var _at := 0.0
var _shot_t := 0.0
var _eye := Vector3.ZERO
var _dt := 0.0
var _flew := {}

static func _under(n: Node3D, up: Node) -> void:
	if n.get_parent() == up: return
	if n.get_parent(): n.get_parent().remove_child(n)
	up.add_child(n)
static func _dark() -> void:
	for i in 2: RenderingServer.global_shader_parameter_set("uFlash%d" % i, Vector4.ZERO)
func _play(a: float, b: float) -> void:
	var F := clip.frames
	for i in range(F.after(a), F.after(b)): var m := i % F.mark_max; fx.play(F.mark_kind[m], F.mark_a[m], F.mark_b[m], F.mark_c[m])
## Stop the world and go back to just before a hit. The caller must not run the game until end().
func begin(c: Replay.Clip) -> bool:
	var H := c.hit; var F := c.frames; var P := _spot
	if not live or on or F.head == 0: return false
	var before := minf(Replay.BEFORE, H.t - F.from - 0.03); var after := minf(Replay.AFTER, F.to - H.t); on = true; done = false; clip = c; c.seen = true
	if fresh == c: fresh = null
	var roam := H.how == "trick" or H.how == "gap" or H.how == "gate"; line = Replay.Timeline.new(before, after, not roam and (H.fell > 40 or H.size >= 6), F.pose(H.by, H.t - 0.6, P) if H.by >= 0 else false); time = 0; _u = line.first; _shot_t = 0; var t0 := H.t + line.first; _at = t0; _kept = _keep(t0)
	var path := func(u: float, out: PackedFloat64Array) -> bool:
		if (not roam and u > 0.001) or H.by < 0 or not F.pose(H.by, H.t + u, P): return false
		out[0] = P.p[0]; out[1] = P.p[1]; out[2] = P.p[2]; return true
	var avoid := []
	for k in _tracks:
		if k.u:
			for u: float in [-0.5, 0.5, 1.6]:
				if F.pose(k.slot, H.t + u, P):
					var d := Replay.far(H.at, P.p)
					if d > 4 and d < 60: avoid.append(PackedFloat64Array([P.p[0], P.p[1] + 1.2, P.p[2]]))
	w.dynamic = [] # vehicles are kept clear of by where they were, not where they are now
	_director = Replay.Director_.new(Walls.new(w, _fallen(H.t - 0.5)), path, H.at, H.size, {"roam": roam, "avoid": avoid, "wind": fx.wind, "behind": 7.0 if H.how == "shot" else 1.3 if H.how == "drop" else 1.7}); view = Replay.View.new(); _director.frame(line.shot(_u), _u, 0, 0, view)
	if w.city: w.city.falls.rewind(now() - t0)
	# Let smoke that was already in the air rise first
	_eye = at3(view.p); _place(t0, 0); _eye = at3(H.at)
	for i in 60:
		var a := t0 - 6 + i * 0.1
		for f in _fires:
			if f.t <= a + 0.1 and (i == 0 or f.t > a) and f.t + f.seconds > a: _burn(f, f.t + f.seconds - a)
		_play(a, a + 0.1); fx.raw(0.1, _eye)
	_eye = at3(view.p); return true
func _keep(t0: float) -> Kept:
	var D: Destruction = w.destruction; var k := Kept.new(); _kept = k; k.air = fx.swap(); _dark(); k.dynamic = w.dynamic; _flew = {}
	if _g:
		for u: Unit in _g.units:
			var q := KeptUnit.new(); var m: VehicleModel = u.model; q.u = u; q.look = m.look(); q.at = m.transform; q.seen = m.visible
			if m.turret: q.up = m.turret.get_parent(); q.turret = m.turret.transform; q.turret_seen = m.turret.visible
			if u.driver: q.stand = Stand.new(); q.stand.driver = u.driver
			k.units.append(q)
		for s: Soldier in _g.squad: var q := KeptMan.new(); var B: Figure = s.body; q.s = s; q.at = s.root.transform; q.seen = s.root.visible; q.pose = B.pose; q.busy = B.busy; q.pitch = B.pitch; q.kick = B.kick; q.tube = B.tube; q.feet = B.feet.duplicate(); q.hands = [B.rifle.visible, B.launcher.visible, B.round.visible]; q.lost = s._lost.visible if s._lost else false; k.men.append(q)
	var held := {}
	for o: Flown in _who + clip.who: # whatever is in the air right now waits out of sight
		if o and is_instance_valid(o.real) and not held.has(o.real): held[o.real] = true; k.shots.append([o.real, o.real.visible]); o.real.visible = false
	for i in FLYING:
		var o: Flown = clip.who[SHOTS + i]
		if o: _under(o.copy, w); o.copy.visible = false
	for q in _trees:
		if q[1] > t0 and w.down.has(q[0]): k.trees.append([q[0], q[1], w.down[q[0]]]); w.down.erase(q[0]); w._impostor(q[0], true)
	if k.trees.size(): w.near_at.x += 99
	var burnt := false
	for i in w.scorch.size():
		var v := w.scorch[i]
		if v.z > 0:
			for m in _marks:
				if m[0] == v.x and m[1] == v.y and m[2] > t0: k.burns.append([i, v.z, m[2]]); v.z = 0; w.scorch[i] = v; burnt = true; break
	if burnt: w.mats.share("uScorch", w.scorch)
	if D:
		var n := _breaks.size()
		while n and _breaks[n - 1][1] > t0: n -= 1
		_k = n; var whole := {}; var met := {}
		for i in range(n, _breaks.size()):
			var b: Destruction.Part = _breaks[i][0]
			if not b.block: whole[b.piece] = b
			_up(b, true)
		for s: Destruction.Site in D.sites:
			if s.hit:
				for b: Destruction.Part in s.parts:
					if b.block and b.skin.node and not met.has(b.skin): met[b.skin] = true; var o: Destruction.Part = whole.get(b.piece); k.skins.append([b.skin, o]); b.skin.node.visible = o == null
		for m in _pools:
			var e: Destruction.Pool = D.pools.get(m)
			if e == null or e.lit == null or e.count == 0: continue
			var was: Array[Transform3D] = []; var base: int = _pools[m] * STRIDE
			for j in e.count:
				was.append(e.lit.get_instance_transform(j))
				if _born[base + j] > t0: e.lit.set_instance_transform(j, NONE); e.shade.set_instance_transform(j, NONE)
			k.loose[_pools[m]] = [e, was]
	return k
## Draw a part of a building again, or leave it out
func _up(n: Destruction.Part, yes: bool) -> void:
	var s := n.skin
	if s.mesh == null: return
	if not yes: Destruction._blank(s, n.start, n.count)
	elif not n.block: Destruction._unblank(s, n.start, n.count)
	else: # blocks have their corners in order
		var z := PackedInt32Array(range(n.start, n.start + n.count)).to_byte_array()
		if s.wide == 2:
			z.resize(n.count * 2)
			for i in n.count: z.encode_u16(i * 2, n.start + i)
		RenderingServer.mesh_surface_update_index_region(s.mesh.get_rid(), 0, n.start * s.wide, z)

## Move on by dt seconds on screen. Returns how much game time that was.
func step(dt: float) -> float:
	_dt = dt
	if not on or done: return 0
	time += dt; var u := line.at(time); var du := u - _u; _u = u; _place(clip.hit.t + u, du); fx.raw(du, _eye)
	if time >= line.length: done = true
	return du
## Everything where it was at time t
func _place(t: float, du: float) -> void:
	var F := clip.frames; var P := _spot; var was := _at; _at = t; var D: Destruction = w.destruction; var stands: Array = []
	for k: KeptUnit in _kept.units:
		var u := k.u; var G: VehicleModel = u.model; var T := G.turret; var tr: Track = _slot.get(u); var there := tr != null and F.pose(tr.slot, t, P); G.visible = there
		if k.stand: stands.append(k.stand); k.stand.out = true
		if not there:
			if T and T.get_parent() != k.up and T.get_parent() == w: T.visible = false
			elif T and tr and T.get_parent() != tr.home: T.visible = false
			continue
		var L: Array = tr.looks[0]
		for q in tr.looks:
			if q[0] <= t: L = q
		if not is_same(tr.worn, L):
			tr.worn = L; G.wear(L[1])
			if T: T.visible = true
		var x := P.p[0] - G.position.x; var z := P.p[2] - G.position.z; G.position = at3(P.p); G.quaternion = P.q; var yaw := P.q.get_euler().y; var roll := -(x * sin(yaw) + z * cos(yaw)) if du > 0 else 0.0
		if u.driver and absf(roll) > 1e-5 and absf(roll) < 2: k.rolled += roll; G.drive(u.driver.steer, roll, roll, roll)
		if k.stand: var q := k.stand; q.out = P.byte(0) > 0; q.speed = sqrt(x * x + z * z) / du if du > 0 else 0.0; q.pos = P.p.duplicate(); q.yaw = yaw
		if T and F.pose(tr.slot + 1, t, P):
			_under(T, w if P.byte(0) else tr.home); T.visible = true; T.position = at3(P.p); T.quaternion = P.q
			if G.gun: G.gun.rotation.x = (P.byte(1) * 256 + P.byte(2)) / 65535.0 * 2.5 - 0.5
		if G.tail and not u.out: G.tail.rotation.x += du * 88
	var looks: Dictionary = Figure.rest().poses if _kept.men.size() else {}
	for k: KeptMan in _kept.men:
		var s := k.s; var tr: Track = _slot.get(s); var there := tr != null and F.pose(tr.slot, t, P); var R := s.root; var B: Figure = s.body; var lost: Node3D = s._lost
		if not there:
			R.visible = false
			if lost: lost.visible = false
			continue
		var a := P.byte(1); var p := at3(P.p); var v := Vector2(p.x - R.position.x, p.z - R.position.z).length() / du if du > 1e-5 else 0.0; var name: String = _names[P.byte(0)] if P.byte(0) < _names.size() else "ready"; R.position = p; R.quaternion = P.q; p.y += 1
		var far := _eye.distance_to(p); R.visible = far < 900 and (du == 0 or far < 14 or BakedMap.seen(w.view_planes, p, 3)); B.pose = name; B.busy = BUSY[a & 3]; B.tube = a & 4 != 0; B.rifle.visible = a & 8 != 0; B.launcher.visible = a & 16 != 0; B.round.visible = a & 32 != 0; B.pitch = P.byte(2) / 100.0 - 1; B.kick = P.byte(3) / 100.0; B.feet[0] = 0.0; B.feet[1] = 0.0
		if lost: lost.visible = a & 64 != 0
		if du == 0: B.snap()
		if not R.visible: continue
		var walks: bool = v > 0.4 and v < 8 and looks[name][12].y > 0; var run := name == "run" or name == "stoop"; B.legs(("Run" if run else "Walk") if walks else "Idle", (-1 if a & 128 else 1) * v / (4.35 if run else 1.7) if walks else 1.0)
		if s.alive: B.detail(far)
		B.update(du, far > 420)
	for i in FLYING:
		var o: Flown = clip.who[SHOTS + i]
		if o == null: continue
		var there := F.pose(SHOTS + i, t, P) and not (clip.hit.by == SHOTS + i and t > clip.hit.t)
		if there: o.copy.position = at3(P.p); o.copy.quaternion = P.q
		o.copy.visible = there
	for q in _kept.trees:
		if q[1] > t: continue
		var d: Variant = w.down.get(q[0])
		if d == null: w.down[q[0]] = [0.02, 0.0, q[2][2]]; w._impostor(q[0], false); w.near_at.x += 99
		elif d[0] < 1.5:
			d[1] += 14.7 / maxf(3, w.trees[q[0] * 8 + 6]) * sin(d[0] + 0.06) * du; d[0] = minf(1.5, d[0] + d[1] * du); w.near_at.x += 99
	for q in _kept.burns:
		if q[2] <= t:
			var v := w.scorch[q[0]]
			if v.z != q[1]: v.z = q[1]; w.scorch[q[0]] = v; w.mats.share("uScorch", w.scorch)
	for f in _fires:
		if f.t > was and f.t <= t: _burn(f, f.seconds)
	if D:
		_crumble(t); var now_ := {}
		for i in F.pieces(t):
			var key := F.piece_key[i]; var l: Variant = _kept.loose.get(key / STRIDE); now_[key] = true
			if l: var at := Transform3D(Basis(F.piece_turn[i]) * Basis.from_scale(F.piece_size[i]), F.piece_at[i]); l[0].lit.set_instance_transform(key % STRIDE, at); l[0].shade.set_instance_transform(key % STRIDE, at)
		for key: int in _flew: # come to rest where it still lies
			var l: Variant = _kept.loose.get(key / STRIDE)
			if l and not now_.has(key): l[0].lit.set_instance_transform(key % STRIDE, l[1][key % STRIDE]); l[0].shade.set_instance_transform(key % STRIDE, l[1][key % STRIDE])
		_flew = now_
	if du > 0:
		if w.city: w.city.falls.play(du)
		_play(was, t)
	if _g and _g.lights: _g.lights.update(du, stands, fx.burning, _eye)
## Take out again whatever had come away by time t
func _crumble(t: float) -> void:
	while _k < _breaks.size() and _breaks[_k][1] <= t:
		var n: Destruction.Part = _breaks[_k][0]; _k += 1; _up(n, false)
		if not n.block:
			for q in _kept.skins:
				if q[1] == n: q[0].node.visible = true

## Point the camera, and show what flies in front of it. Gives how wide the picture is, in degrees.
func shoot(cam: Camera3D) -> float:
	var dt := _dt; var H := clip.hit; var F := clip.frames; var P := _spot; var shot := line.shot(_u); _shot_t = _shot_t + dt if shot == view.shot else 0.0; var v := _director.frame(shot, _u, _shot_t, dt, view); _eye = at3(v.p); cam.look_at_from_position(_eye, at3(v.look)); var t := H.t + _u
	for m in craft.values(): m.visible = false
	if F.pose(DRONE, t, P) and not (H.by == DRONE and H.how == "strike" and _u > 0) and P.byte(0) < TYPES.size() and craft.has(TYPES[P.byte(0)]):
		var m: Craft = craft[TYPES[P.byte(0)]]; var om := PackedFloat64Array(); om.resize(6); om.fill(P.byte(2) * 16.0); m.visible = true; m.transform = Transform3D(Basis(P.q), at3(P.p)); m.ghost(false); m.damage(PackedFloat64Array()); m.spin(om, dt * 0.25); m.load_(P.byte(1))
	if plane:
		plane.visible = false
		if F.pose(PLANE, t, P): var e := P.q.get_euler(); var p := P.p.duplicate(); var left := {"agm": P.byte(0), "gbu": P.byte(1)}; F.pose(AIM, t, P); plane.show_at(p, e.y, e.z, P.p, left, dt * 0.25)
	return v.fov

## Put everything back exactly as it was. The game carries on from where it stopped.
func end() -> void:
	var k := _kept
	if not on or k == null: return
	if w.city: w.city.falls.present()
	if w.destruction: _crumble(INF)
	for q in k.skins: q[0].node.visible = q[0].left != 0
	for l in k.loose.values():
		for j in l[1].size(): l[0].lit.set_instance_transform(j, l[1][j]); l[0].shade.set_instance_transform(j, l[1][j])
	for q: KeptUnit in k.units:
		var u := q.u; var m: VehicleModel = u.model; var T := m.turret
		if q.rolled: m.drive(u.driver.steer, -q.rolled, -q.rolled, -q.rolled)
		if T and q.up: _under(T, q.up)
		m.wear(q.look); m.transform = q.at; m.visible = q.seen
		if T: T.transform = q.turret; T.visible = q.turret_seen
		var tr: Track = _slot.get(u)
		if tr: tr.worn = null
		if q.stand and _g.lights: _g.lights.on.erase(q.stand)
	for q: KeptMan in k.men:
		var s := q.s; var B: Figure = s.body; s.root.transform = q.at; s.root.visible = q.seen; B.pose = q.pose; B.busy = q.busy; B.pitch = q.pitch; B.kick = q.kick; B.tube = q.tube; B.feet[0] = q.feet[0]; B.feet[1] = q.feet[1]; B.rifle.visible = q.hands[0]; B.launcher.visible = q.hands[1]; B.round.visible = q.hands[2]
		if s._lost: s._lost.visible = q.lost
		if s.out: B.legs("Idle")
		B.snap(); B.update(0); B.kick = q.kick
	for q in k.trees:
		if not w.down.has(q[0]): w._impostor(q[0], false)
		w.down.erase(q[0]); w.down[q[0]] = q[2]
	if k.trees.size(): w.near_at.x += 99
	for q in k.burns: var v := w.scorch[q[0]]; v.z = q[1]; w.scorch[q[0]] = v
	if k.burns.size(): w.mats.share("uScorch", w.scorch)
	for q in k.shots: if is_instance_valid(q[0]): q[0].visible = q[1]
	for i in FLYING:
		var o: Flown = clip.who[SHOTS + i]
		if o and o.copy.get_parent(): o.copy.get_parent().remove_child(o.copy)
	for x in fx.swap(k.air).debris: x.m.queue_free()
	_dark(); w.dynamic = k.dynamic
	for m in craft.values(): m.visible = false
	if plane: plane.visible = false
	_kept = null; _director = null; line = null; clip = null; on = false; done = false

# ------------------------------------------------------------ the buttons

## The buttons ask for one of the kept hits. One already running gives way.
func watch(i: int) -> void:
	if on: end()
	if i >= 0 and i < best.all.size() and best.all[i].score > 0: begin(best.all[i])
