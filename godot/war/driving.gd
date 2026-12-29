class_name Driving
## How vehicles drive: pure logic, no meshes. Yaw 0 faces -z and grows to the left, like the models. A vehicle only ever moves along its own heading; everything else here decides what the steering, pedals and gears do.
const STEP := 2.0
const I0 := -1.0
const I1 := -1.0 + 2.0 / 3.0
const I2 := -1.0 + 2.0 / 3.0 + 2.0 / 3.0
const I3 := -1.0 + 2.0 / 3.0 + 2.0 / 3.0 + 2.0 / 3.0
static func wrap_(a: float) -> float: return a - TAU * floorf((a + PI) / TAU)
static func toward(v: float, to: float, by: float) -> float: return v + clampf(to - v, -by, by)
## As the browser's Math.hypot works it out, to the last digit: a vehicle exactly on a bend is otherwise before it in one version and past it in the other
static func hyp(a: float, b: float) -> float:
	var m := maxf(absf(a), absf(b))
	if m == 0.0: return 0.0
	var x := a / m; var y := b / m; return sqrt(x * x + y * y) * m

## Size and handling of a vehicle. Metres, seconds, radians.
class Shape:
	var tracked := false
	## Half length and half width
	var hl := 3.8; var hw := 1.35
	## Between front axle and the middle of the rear ones; from the origin back to those rear ones
	var base := 4.1; var back := 1.9; var lock := 0.56; var up := 1.4
	## How easily it sinks in: 0 never
	var sinks := 1.0
	## Fastest off the road, and in mud
	var rough := 4.6; var mud := 3.2
	## How far the driven wheels and the nose drop when it digs itself in
	var dig := 0.54; var nose := 0.2
	## Tightest curve it can hold, as 1 / radius
	var kmax: float
	func _init(o := {}) -> void:
		for k in o: set(k, o[k])
		kmax = 1 / 3.6 if tracked else tan(lock) / base
static var SHAPES := {
	"truck": Shape.new(), "fuel": Shape.new({"sinks": 1.5, "up": 1.2}), "heavy": Shape.new({"sinks": 1.4, "up": 1.2}),
	"tank": Shape.new({"tracked": true, "hl": 3.6, "hw": 1.8, "base": 4.4, "back": 0.0, "lock": 0.0, "up": 1.7, "sinks": 0.05, "rough": 6.5, "mud": 5.5, "dig": 0.42, "nose": 0.24}),
	# Eight driven wheels, the front four of them steering
	"carrier": Shape.new({"tracked": false, "hl": 3.85, "hw": 1.5, "base": 3.55, "back": 1.65, "lock": 0.46, "up": 2.0, "sinks": 0.3, "rough": 7.0, "mud": 5.0, "dig": 0.48, "nose": 0.24}),
	"apc": Shape.new({"tracked": true, "hl": 3.25, "hw": 1.42, "base": 3.8, "back": 0.0, "lock": 0.0, "up": 1.9, "sinks": 0.07, "rough": 7.0, "mud": 5.5, "dig": 0.38, "nose": 0.2}),
}

class Spot:
	var x := 0.0; var z := 0.0; var yaw := 0.0

## A line to follow, resampled so any distance along it is found at once.
class DrivePath:
	var x: PackedFloat64Array; var z: PackedFloat64Array; var len: float; var gap: float
	## Distances along at which it crosses other streets
	var gates := PackedFloat64Array()
	func _init(pts: Array, rounds := 0) -> void:
		var cum := PackedFloat64Array([0.0])
		for i in range(1, pts.size()): cum.append(cum[i - 1] + Driving.hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
		len = maxf(0.01, cum[cum.size() - 1]); var n := maxi(1, ceili(len / STEP)); gap = len / n; x.resize(n + 1); z.resize(n + 1); var i := 0
		for k in n + 1:
			var d := minf(len, k * gap)
			while i < pts.size() - 2 and cum[i + 1] < d: i += 1
			var w := cum[i + 1] - cum[i] if i + 1 < cum.size() else 0.0; var t := clampf((d - cum[i]) / (w if w != 0.0 else 1.0), 0.0, 1.0); var a: Array = pts[i]; var b: Array = pts[mini(i + 1, pts.size() - 1)]
			x[k] = a[0] + (b[0] - a[0]) * t; z[k] = a[1] + (b[1] - a[1]) * t
		for r in rounds: x = _soft(x, n); z = _soft(z, n)
	static func _soft(a: PackedFloat64Array, n: int) -> PackedFloat64Array:
		var p := a[0]
		for i in range(1, n): var q := a[i]; a[i] = (p + q * 2 + a[i + 1]) / 4; p = q
		return a
	## Part of a road, driven from one share of its length to another. The far end is carried on a little so nobody turns on the spot at the finish.
	static func road(pts: Array, from: float, to: float) -> DrivePath:
		var m := pts.size() - 1; var a := clampf(from, 0, 1) * m; var b := clampf(to, 0, 1) * m; var out := [_share(pts, a)]
		if b >= a:
			var i := floori(a) + 1
			while i < b: out.append(pts[i]); i += 1
		else:
			var i := ceili(a) - 1
			while i > b: out.append(pts[i]); i -= 1
		out.append(_share(pts, b)); return DrivePath.new(out)
	static func _share(pts: Array, f: float) -> Array:
		var i := mini(pts.size() - 2, floori(f)); var t := f - i; var p: Array = pts[i]; var q: Array = pts[i + 1]; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
	func yaw(d: float) -> float: var i := clampi(floori(d / gap), 0, x.size() - 2); return atan2(x[i] - x[i + 1], z[i] - z[i + 1])
	## Point at a distance along, `off` metres to the right of it. Runs on straight past both ends.
	func at(d: float, off: float, o: Spot) -> Spot:
		var f := d / gap; var i := clampi(floori(f), 0, x.size() - 2); var t := f - i; var dx := x[i + 1] - x[i]; var dz := z[i + 1] - z[i]; var l := sqrt(dx * dx + dz * dz)
		if l == 0.0: l = 1.0
		o.x = x[i] + dx * t - dz / l * off; o.z = z[i] + dz * t + dx / l * off; o.yaw = atan2(-dx, -dz); return o
	## Distance along of the nearest point, looked for between two distances
	func near(px: float, pz: float, a: float, b: float) -> float:
		var X := x; var Z := z; var g := gap; var top := X.size() - 2; var best := 1e18; var d := a
		for i in range(clampi(floori(a / g), 0, top), clampi(ceili(b / g), 0, top) + 1):
			var ax := X[i]; var az := Z[i]; var ux := X[i + 1] - ax; var uz := Z[i + 1] - az; var l := ux * ux + uz * uz
			if l == 0.0: l = 1.0
			var t := clampf(((px - ax) * ux + (pz - az) * uz) / l, 0.0, 1.0); var ex := ax + ux * t - px; var ez := az + uz * t - pz; var q := ex * ex + ez * ez
			if q < best: best = q; d = (i + t) * g
		return d

## Something in the way, seen from above: a rectangle with rounded edges. A tree trunk is one with no sides.
class Ob:
	var x := 0.0; var z := 0.0
	## Bounding radius
	var R := 0.0; var stamp := 0
	## All of it as one row of numbers, which is quicker to go through than the names: x, z, cos, sin, half width, half length, rounding, bounding radius, speed x, speed z, soft (tracks crush it), queue (alive and only waiting or moving along, so wait for it instead of passing)
	var f: PackedFloat64Array
	func _init(px: float, pz: float, c := 1.0, s := 0.0, hx := 0.0, hz := 0.0, r := 0.0, vx := 0.0, vz := 0.0, soft := false, queue := false) -> void:
		x = px; z = pz; R = sqrt(hx * hx + hz * hz) + r; f = PackedFloat64Array([px, pz, c, s, hx, hz, r, R, vx, vz, 1.0 if soft else 0.0, 1.0 if queue else 0.0])
const ROW := 12
## Metres between a point and thing number j of a list of rows, t seconds from now
static func gap_to(F: PackedFloat64Array, j: int, x: float, z: float) -> float:
	var dx := x - F[j]; var dz := z - F[j + 1]; var c := F[j + 2]; var s := F[j + 3]; var u := absf(dx * c - dz * s) - F[j + 4]; var v := absf(dx * s + dz * c) - F[j + 5]
	if u > 0.0: return (sqrt(u * u + v * v) if v > 0.0 else u) - F[j + 6]
	return (v if v > u else u) - F[j + 6]

## Anything with wheels as a driver sees it
class Body:
	var x := 0.0; var z := 0.0; var yaw := 0.0; var v := 0.0; var shape: Shape
	## Not going anywhere: wrecked, abandoned, stuck or parked
	var still := false
	## Metres someone in front wants it to back up
	var asked := 0.0
	## Backing or turning round, so give it room
	var busy: bool: get = _busy
	func _busy() -> bool: return false
	static func parked(px: float, pz: float, turned: float, s: Shape) -> Body: var b := Body.new(); b.x = px; b.z = pz; b.yaw = turned; b.shape = s; b.still = true; return b

const CELL := 16.0
const MAP := 2048
const HALF := 1024.0
## What drivers know about the ground: how hard it is and what stands on it. Shared by every vehicle on a map.
class Land:
	var now := 0.0
	## People on foot, so drivers do not run over their own side: anything with pos, alive, ours and ride
	var men: Array = []
	## Streets somebody found blocked, so that whoever comes behind need not look for himself: {x, z, t}
	var shut: Array = []
	var w: Object; var cells := {}; var boxes := {}; var stamp := 0; var aux: PackedByteArray; var splat: PackedByteArray
	func _init(world: Object) -> void: w = world; aux = world.aux_px; splat = world.splat
	## One picture of the ground for each world, shared by all drivers
	static func of(world: Object) -> Land:
		if not world.has_meta("land"): world.set_meta("land", Land.new(world))
		return world.get_meta("land")
	func h(x: float, z: float) -> float: return w.ground(x, z)
	func ground(x: float, z: float) -> float: return w.ground(x, z)
	func px(x: float, z: float) -> int: return (clampi(floori(z) + 1024, 0, MAP - 1) * MAP + clampi(floori(x) + 1024, 0, MAP - 1)) * 4
	## 1 on sealed road, less on dirt track, 0 on open ground
	func hard(x: float, z: float) -> float:
		if maxf(absf(x), absf(z)) >= HALF: return 0.8
		var o := px(x, z); var p := aux[o + 3]; return p / 255.0 if p > 60 else splat[o] / 255.0 * 0.8
	func sealed(x: float, z: float) -> bool: return aux[px(x, z) + 3] > 110
	## 0..1 how soft it is under the wheels
	func soft(x: float, z: float) -> float:
		if absf(x) >= HALF or absf(z) >= HALF: return 0.0
		var o := ((floori(z) + 1024) * MAP + floori(x) + 1024) * 4; return 0.0 if aux[o + 3] > 60 else splat[o + 1] / 255.0 * (1 - splat[o] / 255.0)
	func _box(b: Colliders.Box) -> Ob:
		if b.what == "wire": return null
		var m := b.m; var e := b.h; var y := h(b.c[0], b.c[2]); var tall := e[0] * absf(m[1]) + e[1] * absf(m[4]) + e[2] * absf(m[7])
		if b.c[1] - tall > y + 3 or b.c[1] + tall < y + 0.32: return null
		if boxes.has(b): return boxes[b]
		var i := 0 if absf(m[1]) < 0.7 else 6; var l := Driving.hyp(m[i], m[i + 2])
		if l == 0.0: l = 1.0
		var c := m[i] / l; var s := -m[i + 2] / l; var o := Ob.new(b.c[0], b.c[2], c, s, _reach(m, e, c, -s), _reach(m, e, s, c), 0.0, 0.0, 0.0, b.what == "prop" and b.r < 0.9); boxes[b] = o; return o
	static func _reach(m: PackedFloat64Array, e: PackedFloat64Array, ax: float, az: float) -> float: return e[0] * absf(m[0] * ax + m[2] * az) + e[1] * absf(m[3] * ax + m[5] * az) + e[2] * absf(m[6] * ax + m[8] * az)
	func _cell(i: int, j: int) -> Array:
		var k := (i + 512) * 1024 + j + 512; var had: Variant = cells.get(k)
		if had != null and now - had[0] < 4 and now >= had[0]: return had[1]
		var list := []; var x := (i + 0.5) * CELL; var z := (j + 0.5) * CELL; var R := CELL * 0.72
		for b: Colliders.Box in w.grid.near(x, z, CELL / 2 - 0.01):
			if Driving.hyp(b.c[0] - x, b.c[2] - z) < R + b.r:
				var o := _box(b)
				if o: list.append(o)
		var T: PackedFloat64Array = w.trees
		for n: int in w.around(x, z, CELL / 2 + 1):
			var o := n * 8; var s := T[o + 3]
			if s > 0 and T[o + 5] != 5.0 and absf(T[o] - x) <= CELL / 2 and absf(T[o + 2] - z) <= CELL / 2 and not (w.has_method("fallen") and w.fallen(n)): list.append(Ob.new(T[o], T[o + 2], 1.0, 0.0, 0.0, 0.0, 0.22 * s))
		cells[k] = [now, list]; return list
	## Everything standing within r metres, added to `out`
	func around(x: float, z: float, r: float, out: Array) -> Array:
		stamp += 1; var n := stamp
		for i in range(floori((x - r) / CELL), floori((x + r) / CELL) + 1):
			for j in range(floori((z - r) / CELL), floori((z + r) / CELL) + 1):
				for o: Ob in _cell(i, j):
					if o.stamp == n: continue
					o.stamp = n; var dx := o.x - x; var dz := o.z - z; var q := r + o.R
					if dx * dx + dz * dz < q * q: out.append(o)
		return out

## Smallest first
class Heap:
	var c := PackedFloat64Array(); var id := PackedInt32Array(); var size := 0
	func push(cost: float, k: int) -> void:
		if size == c.size(): c.append(0.0); id.append(0)
		var i := size; size += 1
		while i > 0:
			var p := (i - 1) >> 1
			if c[p] <= cost: break
			c[i] = c[p]; id[i] = id[p]; i = p
		c[i] = cost; id[i] = k
	## Cost of the smallest, and its number
	func top_cost() -> float: return c[0]
	func pop() -> int:
		var top := id[0]; size -= 1; var e := c[size]; var k := id[size]
		if size > 0:
			var i := 0
			while true:
				var q := i * 2 + 1
				if q >= size: break
				if q + 1 < size and c[q + 1] < c[q]: q += 1
				if c[q] >= e: break
				c[i] = c[q]; id[i] = id[q]; i = q
			c[i] = e; id[i] = k
		return top

## A way across country from one point to another: round woods, buildings, ditches and steep banks, and round deep mud if that is not far.
static func cross_country(land: Land, a: Array, b: Array, shape: Shape) -> Array: return Cross.new(land, a, b, shape).way
class Cross:
	const G := 6.0
	var land: Land; var S: Shape; var x0: float; var z0: float; var W: int; var H: int; var cost: PackedFloat32Array; var way: Array
	func _cell(x: float, z: float) -> int: return clampi(floori((z - z0) / G), 0, H - 1) * W + clampi(floori((x - x0) / G), 0, W - 1)
	func _price(k: int) -> float:
		if cost[k] >= 0: return cost[k]
		var x := x0 + (k % W + 0.5) * G; var z := z0 + (floorf(k / W) + 0.5) * G; var c := 1 + (0.0 if land.hard(x, z) > 0.4 else 0.35 + land.soft(x, z) * 1.6 * minf(1, S.sinks + 0.15))
		if maxf(absf(x), absf(z)) > HALF - 12: c += 60
		for o: Ob in land.around(x, z, 5, []):
			var g := Driving.gap_to(o.f, 0, x, z)
			if g < S.hw + 0.7: c += 40
			elif g < 4.5: c += 1.5
		var dip := 0.0; var y := land.h(x, z)
		for i in 4:
			var u: float = [3.0, 0.0, 2.1, 2.1][i]; var v: float = [0.0, 3.0, 2.1, -2.1][i]; var e := land.h(x + u, z + v); var f := land.h(x - u, z - v); dip = maxf(dip, maxf(absf(e - f) / 6, absf((e + f) / 2 - y) / 3))
		c += 30.0 if dip > (0.5 if S.tracked else 0.3) else maxf(0, dip - 0.12) * 14
		cost[k] = c; return c
	## What a straight line costs. Stops counting once past `most`.
	func _toll(p: Array, q: Array, most := INF) -> float:
		var l := Driving.hyp(q[0] - p[0], q[1] - p[1]); var n := maxi(1, ceili(l / 3)); var c := 0.0
		for i in n:
			var t := (i + 0.5) / n; c += _price(_cell(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
			if c * l / n > most: break
		return c * l / n
	func _init(on: Land, a: Array, b: Array, shape: Shape) -> void:
		land = on; S = shape; var pad := 60.0; x0 = minf(a[0], b[0]) - pad; z0 = minf(a[1], b[1]) - pad; W = ceili((absf(a[0] - b[0]) + pad * 2) / G); H = ceili((absf(a[1] - b[1]) + pad * 2) / G); cost.resize(W * H); cost.fill(-1)
		var A := _cell(a[0], a[1]); var B := _cell(b[0], b[1]); var g := PackedFloat32Array(); g.resize(W * H); g.fill(1e9); var from := PackedInt32Array(); from.resize(W * H); from.fill(-1); var heap := Heap.new(); var bi := B % W; var bj := B / W; g[A] = 0; heap.push(0, A)
		while heap.size > 0:
			var f := heap.top_cost(); var k := heap.pop()
			if k == B: break
			var i := k % W; var j := k / W; var gk := g[k]
			if f > gk + sqrt(float((i - bi) * (i - bi) + (j - bj) * (j - bj))) + 1e-3: continue
			for u in range(-1, 2):
				for v in range(-1, 2):
					if (u == 0 and v == 0) or i + u < 0 or j + v < 0 or i + u >= W or j + v >= H: continue
					var n := k + u + v * W; var c := gk + (1.4142135623730951 if u != 0 and v != 0 else 1.0) * (_price(k) + _price(n)) / 2
					if c < g[n]: g[n] = c; from[n] = k; var gi := i + u - bi; var gj := j + v - bj; heap.push(c + sqrt(float(gi * gi + gj * gj)), n)
		var out := [b]; var at := from[B]
		while at >= 0 and at != A: out.append([x0 + (at % W + 0.5) * G, z0 + (floorf(at / W) + 0.5) * G]); at = from[at]
		out.append(a); out.reverse()
		# The squares only allow eight directions, which leaves a kink every few metres that a driver would brake for. Go straight wherever that is as easy.
		var sum := PackedFloat64Array([0.0])
		for i in range(1, out.size()): sum.append(sum[i - 1] + _toll(out[i - 1], out[i]))
		way = [a]; var i := 0
		while i < out.size() - 1:
			var j := mini(out.size() - 1, i + 40)
			while j > i + 1:
				var most := (sum[j] - sum[i]) * 1.03 + 0.5
				if not _toll(out[i], out[j], most) > most: break
				j -= 1
			way.append(out[j]); i = j

class Junction:
	var x: float; var z: float; var n := 0
	func _init(px: float, pz: float) -> void: x = px; z = pz
class Edge:
	var a: int; var b: int; var pts: Array; var back: Array; var len: float; var width: float; var paved: bool
class Leg:
	var pts: Array; var end: int; var cost: float; var from: int; var last: bool; var key: int
## The road network of a map, for finding a way along it from anywhere to anywhere.
class Streets:
	var nodes: Array[Junction] = []; var edges: Array[Edge] = []; var at := {}
	## Enough crossings to be called a town
	var town := false
	const C := 8.0
	var _grid := {}
	static func of(world: Object) -> Streets:
		if world.has_meta("streets_task"): WorkerThreadPool.wait_for_task_completion(world.get_meta("streets_task")); world.remove_meta("streets_task"); world.set_meta("streets", world.get_meta("streets_out")[0]); world.remove_meta("streets_out")
		if not world.has_meta("streets"): world.set_meta("streets", Streets.new(world.roads))
		return world.get_meta("streets")
	## Works them out on another thread while the map is built. They come from the list of roads alone.
	static func begin(world: Object) -> void:
		var list: Array = world.roads; var out := [null]; world.set_meta("streets_out", out); world.set_meta("streets_task", WorkerThreadPool.add_task(func() -> void: out[0] = Streets.new(list)))
	static func _key(x: float, z: float) -> int: return floori(x / C) * 4096 + floori(z / C)
	static func _dir(pts: Array, i: int) -> Array: var a: Array = pts[maxi(0, i - 1)]; var b: Array = pts[mini(pts.size() - 1, i + 1)]; var l := Driving.hyp(b[0] - a[0], b[1] - a[1]); l = l if l != 0.0 else 1.0; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
	static func _across(a: Array, b: Array) -> float: return absf(a[0] * b[1] - a[1] * b[0])
	func _around(p: Array, n: int) -> Array:
		var out := []
		for u in range(-n, n + 1):
			for v in range(-n, n + 1): out.append_array(_grid.get(_key(p[0] + u * C, p[1] + v * C), []))
		return out
	func _node(x: float, z: float) -> int:
		for i in nodes.size():
			if Driving.hyp(nodes[i].x - x, nodes[i].z - z) < 6: return i
		nodes.append(Junction.new(x, z)); return nodes.size() - 1
	static func _stop(S: Array, i: int, n: int) -> void:
		for s: Array in S:
			if s[1] == n and absi(s[0] - i) < 8: return
		S.append([i, n])
	static func _order(S: Array) -> void:
		for i in range(1, S.size()):
			var e: Array = S[i]; var j := i
			while j > 0 and S[j - 1][0] > e[0]: S[j] = S[j - 1]; j -= 1
			S[j] = e
	func _init(list: Array) -> void:
		var roads := []; var stops := []
		for r in list: stops.append([])
		# Some maps draw a route on top of the streets it follows. Those add nothing, so the plain streets, which come last, are taken first.
		for n in range(list.size() - 1, -1, -1):
			var r: Dictionary = list[n]; var P: Array = r.pts; var same := 0
			for i in P.size():
				var p: Array = P[i]; var d := _dir(P, i)
				for m: Array in _around(p, 1):
					var Q: Array = roads[m[0]].pts; var q: Array = Q[m[1]]
					if Driving.hyp(q[0] - p[0], q[1] - p[1]) < 3.5 and _across(d, _dir(Q, m[1])) < 0.3: same += 1; break
			if same > P.size() * 0.75: continue
			roads.append(r)
			for i in P.size():
				var q := _key(P[i][0], P[i][1])
				if not _grid.has(q): _grid[q] = []
				_grid[q].append([roads.size() - 1, i])
		# Two roads meet where their middle lines cross, or where one ends at the side of the other
		for k in roads.size():
			var P: Array = roads[k].pts; var N := P.size() - 1
			for i in N + 1:
				var p: Array = P[i]; var end := i == 0 or i == N; var R := 12.0 if end else 3.0; var best: Variant = null; var bd := 1e9; var mine := _dir(P, i)
				for m: Array in _around(p, 2 if end else 1):
					if m[0] == k: continue
					var Q: Array = roads[m[0]].pts
					if not end and _across(mine, _dir(Q, m[1])) < 0.35: continue
					var q: Array = Q[m[1]]; var d := Driving.hyp(q[0] - p[0], q[1] - p[1])
					if d < minf(minf(bd, roads[m[0]].width / 2 + 4 if end else R), R): bd = d; best = m
				if best == null: continue
				var q: Array = roads[best[0]].pts[best[1]]; var n := _node(q[0], q[1]); _stop(stops[k], i, n); _stop(stops[best[0]], best[1], n)
		for k in roads.size():
			var r: Dictionary = roads[k]; var P: Array = r.pts; var N := P.size() - 1; var S: Array = stops[k]; _order(S)
			for i in [0, N]:
				if not S.any(func(s: Array) -> bool: return absi(s[0] - i) < 4): nodes.append(Junction.new(P[i][0], P[i][1])); S.append([i, nodes.size() - 1])
			_order(S)
			for i in range(1, S.size()):
				var A: Array = S[i - 1]; var B: Array = S[i]; var a := nodes[A[1]]; var b := nodes[B[1]]
				if A[1] == B[1]: continue
				var pts := [[a.x, a.z]]; pts.append_array(P.slice(A[0] + 1, maxi(A[0] + 1, B[0]))); pts.append([b.x, b.z]); var back := pts.duplicate(); back.reverse(); a.n += 1; b.n += 1
				var e := Edge.new(); e.a = A[1]; e.b = B[1]; e.pts = pts; e.back = back; e.len = Streets.long(pts); e.width = r.width; e.paved = r.paved; edges.append(e)
				for n: int in [A[1], B[1]]:
					if not at.has(n): at[n] = []
					at[n].append(edges.size() - 1)
		_grid = {}; var busy := 0
		for n in nodes: busy += int(n.n > 2)
		town = busy > 5
	static func long(pts: Array) -> float:
		var l := 0.0
		for i in range(1, pts.size()): l += Driving.hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
		return l
	## Mark where a path crosses other streets, so drivers slow down there
	func gate(p: DrivePath) -> DrivePath:
		if not town: return p
		var g := PackedFloat64Array(); var q := Spot.new()
		for n in nodes:
			if n.n <= 2: continue
			var d := p.near(n.x, n.z, 0, p.len); p.at(d, 0, q)
			if Driving.hyp(q.x - n.x, q.z - n.z) < 5: g.append(d)
		g.sort(); p.gates = g; return p
	## Nearest street to a point, and where along it: {e, at, d}
	func near(p: Array) -> Dictionary:
		var e := -1; var to := 0; var d := 1e9; var x: float = p[0]; var z: float = p[1]
		for k in edges.size():
			var P := edges[k].pts
			for i in P.size():
				var q: Array = P[i]; var l := Driving.hyp(q[0] - x, q[1] - z)
				if l < d: d = l; e = k; to = i
		return {"e": e, "at": to, "d": d}
	static func _back(a: Array) -> Array: a.reverse(); return a
	static func _head(p: Array, q: Array) -> float: return atan2(p[0] - q[0], p[1] - q[1])
	static func _rate(e: Edge) -> float: return (1.0 if e.paved else 1.25) * (1.2 if e.width < 5 else 1.0)
	var _legs: Array[Leg]; var _best: Dictionary; var _queue: Heap; var _shut: Array; var _yaw: float
	func _add(pts: Array, end: int, from: int, last: bool, key: int, rate: float) -> void:
		for s in _shut:
			for p: Array in pts:
				if Driving.hyp(p[0] - s.x, p[1] - s.z) < 3.5: return
		var cost := Streets.long(pts) * rate
		if from >= 0:
			var f := _legs[from]; cost += f.cost
			if pts.size() > 1 and f.pts.size() > 1: var n := f.pts.size(); var t := absf(Driving.wrap_(_head(pts[0], pts[1]) - _head(f.pts[n - 2], f.pts[n - 1]))); cost += 90.0 if t > 2.4 else 9.0 if t > 0.6 else 0.0
		elif not is_nan(_yaw) and pts.size() > 1: cost += 35.0 if absf(Driving.wrap_(_head(pts[0], pts[mini(3, pts.size() - 1)]) - _yaw)) > 1.75 else 0.0
		if _best.get(key, 1e9) <= cost: return
		_best[key] = cost; _queue.push(cost, _legs.size()); var l := Leg.new(); l.pts = pts; l.end = end; l.cost = cost; l.from = from; l.last = last; l.key = key; _legs.append(l)
	## The quickest way by street, corners rounded off. `yaw` is where the driver faces, since turning round costs time, NAN for no matter; `shut` lists places that nobody gets past. Null when there is no way.
	func way(from: Array, to: Array, yaw := NAN, shut: Array = []) -> DrivePath:
		var A := near(from); var B := near(to)
		if A.d > 40 or B.d > 60: return null
		_legs = []; _best = {}; _queue = Heap.new(); _shut = shut; _yaw = yaw; var a := edges[A.e]; var b := edges[B.e]; var ra := _rate(a); var rb := _rate(b); var start: Array = a.pts[A.at]
		if A.e == B.e: _add(a.pts.slice(A.at, B.at + 1) if A.at <= B.at else _back(a.pts.slice(B.at, A.at + 1)), -1, -1, true, -1, ra)
		_add(a.pts.slice(A.at), a.b, -1, false, A.e * 2, ra); _add(_back(a.pts.slice(0, A.at + 1)), a.a, -1, false, A.e * 2 + 1, ra); var goal := -1
		while true:
			if _queue.size == 0: return null
			var k := _queue.pop(); var l := _legs[k]
			if l.last: goal = k; break
			if l.cost > _best[l.key]: continue
			if b.a == l.end: _add(b.pts.slice(0, B.at + 1), -1, k, true, -1, rb)
			if b.b == l.end: _add(_back(b.pts.slice(B.at)), -1, k, true, -1, rb)
			for i: int in at[l.end]:
				var e := edges[i]; var r := _rate(e)
				if e.a == l.end: _add(e.pts, e.b, k, false, i * 2, r)
				if e.b == l.end: _add(e.back, e.a, k, false, i * 2 + 1, r)
		var chain := []
		while goal >= 0: chain.append(_legs[goal].pts); goal = _legs[goal].from
		chain.reverse(); var cross := []; var out := [start]
		for i in chain.size():
			if i > 0: cross.append(chain[i][0])
			for p: Array in chain[i]:
				var q: Array = out[out.size() - 1]
				if Driving.hyp(p[0] - q[0], p[1] - q[1]) > 0.5: out.append(p)
		var path := DrivePath.new(Driving.corners(out, cross)); var g := PackedFloat64Array()
		for p: Array in cross: g.append(path.near(p[0], p[1], 0, path.len))
		path.gates = g; return path
## Round off the turns at junctions so that a long vehicle can hold them.
static func corners(pts: Array, at: Array, cut := 9.5) -> Array:
	var out := pts
	for n in at.size():
		var c: Array = at[n]; var i := -1
		for k in out.size():
			if hyp(out[k][0] - c[0], out[k][1] - c[1]) < 0.6: i = k; break
		if i < 1 or i > out.size() - 2: continue
		var room := cut
		for m in [n - 1, n + 1]:
			if m >= 0 and m < at.size(): room = minf(room, hyp(at[m][0] - c[0], at[m][1] - c[1]) * 0.48)
		var a := _walk(out, i, -1, room); var b := _walk(out, i, 1, room); var p: Array = out[a]; var q: Array = out[b]; var turn := absf(wrap_(atan2(c[0] - p[0], c[1] - p[1]) - atan2(q[0] - c[0], q[1] - c[1])))
		if turn < 0.3 or turn > 2.7: continue
		var next := out.slice(0, a + 1)
		for k in range(1, 10): var t := k / 10.0; var u := 1 - t; next.append([u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]])
		next.append_array(out.slice(b)); out = next
	return out
static func _walk(out: Array, i: int, d: int, room: float) -> int:
	var j := i; var l := 0.0
	while j + d >= 0 and j + d < out.size() and l < room: l += hyp(out[j + d][0] - out[j][0], out[j + d][1] - out[j][1]); j += d
	return j

## Works out how to shuffle to a spot in tight quarters, back and forth as often as it takes, without touching anything. Done a slice at a time. One stretch of a manoeuvre is [s, k, turn]: `s` metres on a fixed lock, backwards when negative; for tracks turning on the spot, `turn` radians and no metres.
class Shuffle:
	const D := 1.3
	var land: Land; var F: PackedFloat64Array; var S: Shape; var x0: float; var z0: float; var goal: Spot; var side: float
	var X := PackedFloat64Array(); var Z := PackedFloat64Array(); var Y := PackedFloat64Array(); var G := PackedFloat64Array(); var from := PackedInt32Array(); var how := PackedInt32Array(); var moves: Array[PackedFloat64Array] = []
	var done := {}; var heap := Heap.new(); var n := 1; var r: float; var e: float; var gx: float; var gz: float; var margin: float; var close := PackedInt32Array()
	## The stretches to drive, or null when it cannot be done
	var value: Variant = null
	var paused := false
	func _init(on: Land, rows: PackedFloat64Array, shape: Shape, px: float, pz: float, yaw: float, to: Spot, wide: float) -> void:
		land = on; F = rows; S = shape; x0 = px; z0 = pz; goal = to; side = wide; r = S.hw * 0.98; e = S.hl - S.hw * 0.8; gx = -sin(goal.yaw); gz = -cos(goal.yaw); _near(px, pz, 0.0); margin = minf(0.36 if S.tracked else 0.24, _room(px, pz, yaw, -INF) - 0.02) # corners stick out past the rounded shape used here
		X.append(px); Z.append(pz); Y.append(yaw); G.append(0.0); from.append(-1); how.append(-1); var B := S.kmax
		for d: float in [-1.0, 1.0]:
			for k: float in [-B, 0.0, B]: moves.append(PackedFloat64Array([d * D, k, 0.0]))
		if S.tracked: moves.append(PackedFloat64Array([0.0, 0.0, 0.26])); moves.append(PackedFloat64Array([0.0, 0.0, -0.26]))
		heap.push(_rest(px, pz, yaw), 0)
	## Which things could matter within `by` metres of here
	func _near(x: float, z: float, by: float) -> void:
		close.clear()
		for j in range(0, F.size(), ROW):
			var dx := F[j] - x; var dz := F[j + 1] - z; var far := F[j + 7] + S.hl + 0.6 + by
			if dx * dx + dz * dz <= far * far: close.append(j)
	## Clear metres round it when it stands there. Any answer below `least` is as good as another.
	func _room(x: float, z: float, yaw: float, least: float) -> float:
		var c := 9.0; var sx := sin(yaw) * e; var cx := cos(yaw) * e; var f := F
		for j in close:
			var dx := f[j] - x; var dz := f[j + 1] - z; var far := f[j + 7] + S.hl + 0.6
			if dx * dx + dz * dz > far * far: continue
			for i: float in [I0, I1, I2, I3]: c = minf(c, Driving.gap_to(f, j, x - sx * i, z - cx * i))
			if c - r < least: return c - r
		return c - r
	func _rest(x: float, z: float, yaw: float) -> float:
		var dx := goal.x - x; var dz := goal.z - z; var on := absf(dx * gx + dz * gz); var out := maxf(0, absf(dx * gz - dz * gx) - side); return sqrt(on * on + out * out) + absf(Driving.wrap_(goal.yaw - yaw)) * (1.0 if S.tracked else 3.5)
	## Think for one slice. True once there is an answer.
	func next() -> bool:
		var bk := S.back; var by := D + bk * maxf(S.kmax * D, 0.26) + 1e-6
		while heap.size > 0 and n < 5200:
			if n % 110 == 0 and not paused: paused = true; return false
			paused = false; n += 1; var i := heap.pop(); var x := X[i]; var z := Z[i]; var yaw := Y[i]; var was := how[i]; var ws := moves[was][0] if was >= 0 else 0.0
			var key := ((floori((x - x0) / 0.7 + 0.5) + 64) * 128 + floori((z - z0) / 0.7 + 0.5) + 64) * 64 + (floori(yaw / 0.21 + 0.5) + 960) % 30 * 2 + (1 if was >= 0 and ws < 0 else 0)
			if done.has(key): continue
			done[key] = true; var dx := goal.x - x; var dz := goal.z - z
			if absf(dx * gx + dz * gz) < 2.2 and absf(dx * gz - dz * gx) < side + 0.4 and absf(Driving.wrap_(goal.yaw - yaw)) < 0.4:
				var out: Array[PackedFloat64Array] = []; var q := i
				while how[q] >= 0:
					var l := moves[how[q]]; var m := out.size() - 1
					if m >= 0 and out[m][1] == l[1] and signf(out[m][0]) == signf(l[0]) and signf(out[m][2]) == signf(l[2]): out[m][0] += l[0]; out[m][2] += l[2]
					else: out.append(l.duplicate())
					q = from[q]
				out.reverse(); value = out; return true
			_near(x, z, by)
			for mi in moves.size():
				var m := moves[mi]; var ms := m[0]; var nx := x; var nz := z; var ny := yaw; var ok := true; var near := 9.0; var d := ms / 2; var t := m[1] * d + m[2] / 2
				for h in 2:
					var mid := ny + t / 2; nx += sin(ny) * bk - sin(mid) * d; nz += cos(ny) * bk - cos(mid) * d; ny += t; nx -= sin(ny) * bk; nz -= cos(ny) * bk; near = minf(near, _room(nx, nz, ny, margin))
					if near < margin: ok = false; break
				if not ok or absf(nx - x0) > 40 or absf(nz - z0) > 40: continue
				var a := S.hl * 0.7; var ax := sin(ny) * a; var az := cos(ny) * a
				if absf(land.h(nx - ax, nz - az) - land.h(nx + ax, nz + az)) > a * (1.4 if S.tracked else 0.9): continue
				var g := G[i] + (absf(ms) if ms != 0.0 else 1.1) * (1.25 if ms < 0 else 1.0) + (2.6 if was >= 0 and signf(ws) != signf(ms) else 0.0) + (0.35 if was >= 0 and moves[was][1] != m[1] else 0.0) + maxf(0, 0.45 - near) * 2
				X.append(nx); Z.append(nz); Y.append(ny); G.append(g); from.append(i); how.append(mi); heap.push(g + _rest(nx, nz, ny) * 1.25, X.size() - 1)
		return true

## What a look ahead found
class Look:
	## Metres before something solid
	var free := 99.0
	## Metres before someone who is only in the queue, and that one's speed
	var wait := 99.0; var lead := 0.0; var who: Body = null; var mud := 0.0; var tilt := 0.0; var tight := 0.0
	func take(q: Look) -> void: free = q.free; wait = q.wait; lead = q.lead; who = q.who; mud = q.mud; tilt = q.tilt; tight = q.tight
## How hard it corners: long vehicles take a right angle at walking pace
static func grip(k: float) -> float: return 2.1 + (0.55 - 2.1) * clampf((k - 0.03) / 0.045, 0.0, 1.0)

class Driver extends Body:
	static var OFFS := PackedFloat64Array([0, -1.3, 1.3, -2.6, 2.6, -3.9, 3.9, -5.2, 5.2, -6.8, 6.8, -8.6, 8.6, -11, 11, -14, 14])
	static var WIDE := PackedFloat64Array([0, -1.3, 1.3, -2.6, 2.6, -3.9, 3.9, -5.2, 5.2, -6.8, 6.8, -8.6, 8.6, -11, 11, -14, 14, -18, 18, -23, 23])
	static var P := Spot.new()
	static var Q := Spot.new()
	## Angle of the front wheels, left positive; turn rate, left positive
	var steer := 0.0; var w := 0.0; var acc := 0.0
	## What it is doing: drive, reverse, turn or bog. And what a fright made of it: push, halt, back, cover, panic, or nothing.
	var doing := "drive"; var mood := ""
	## Metres the wheels turned and the left and right tracks ran in the last update, which is more than the ground covered when they spin
	var rolled := 0.0; var left := 0.0; var right := 0.0
	## 0..1 how hard the wheels are throwing dirt, and how deep it sits
	var spin := 0.0; var sunk := 0.0; var bogged := false
	## It will not get out on its own
	var beaten := false
	## In to the axles for as long as the mission lasts, though the driver keeps trying
	var mired := false
	var prog := 0.0; var arrived := false; var odo := 0.0
	## Metres to the right of the line it means to drive
	var off := 0.0; var cruise := 5.0
	## Damage: -1 left or 1 right wheel gone, 0 none
	var limp := 0; var engine := true
	## Fastest it goes on a flat tyre
	var crawl := 1.9
	## Swings it round as it stops, when a track has come off
	var pull := 0.0
	## Heading to end up on while stopping to let men out, or NAN
	var _face := NAN; var _face_t := 0.0; var _face_odo := 0.0; var _side: DrivePath = null; var _side_at := 0.0; var _side_v := 1.0; var _hold := 0.0; var _late := 0.0; var _next := ""; var _danger := false; var _dx := 0.0; var _dz := 0.0; var _calm := 0.0; var _rushing := 0.0
	## What stands close by, one row of numbers each, and which vehicle each row is
	var _obs := PackedFloat64Array(); var _whose: Array = []
	var _look := Look.new(); var _plan_t: float; var _stuck := 0.0; var _waited := 0.0; var _tries := 0; var _tried_at := 0.0; var _leg := 0.0; var _leg_k := 0.0; var _leg_along := false; var _leg_max := 0.0; var _turn_to := 1.0
	## Metres left before the current leg of a turn touches something
	var _slack := 4.0; var _polite := 0.0; var _flips := 0
	## A worked-out manoeuvre: being thought about, or being driven leg by leg
	var _think: Shuffle = null; var _legs: Array[PackedFloat64Array] = []; var _left_over := 0.0; var _balked := 0.0
	## Even that found no way
	var _hopeless := false; var _ghost := 0.0; var _expo := 0.0; var _bog_t := 0.0; var _cycles := 0; var _rocks := 0; var _rock := 0.0; var _firm := 0.0; var _turn_room: float; var _patience: float
	## Times it squeezed through something, which nobody may ever see
	var cheats := 0
	## Finds another way once this one turns out to be blocked: gives a DrivePath or null
	var reroute := Callable()
	var _heard := 0; var _given := 0; var _passing := {}
	## -1..1 timid to reckless
	var nerve: float; var _keep: float
	var land: Land; var path: DrivePath; var rand: Rand.Rng; var friend: bool
	## Mission sends it across fields on purpose, by a way the crew has walked
	var known: bool
	## The last look a driver took aside from the one it drives by
	static var A := Look.new()
	func _init(px: float, pz: float, turned: float, s: Shape, on: Land, along: DrivePath, r: Rand.Rng, ours := false, walked := false) -> void:
		x = px; z = pz; yaw = turned; shape = s; land = on; path = along; rand = r; friend = ours; known = walked
		_plan_t = r.next() * 0.35; nerve = r.next() * 2 - 1; _patience = 1 + r.next() * 1.6; _turn_room = 1 + r.next() * 5; _keep = -1.0 if r.next() < 0.5 else 1.0
	var rem: float: get = _rem
	func _rem() -> float: return path.len - prog if path else 0.0
	## Has been stuck for so long that it may cheat if nobody is looking
	var stuck_long: bool: get = _stuck_long
	func _stuck_long() -> bool: return _tries > 4 or _ghost > 0
	func _busy() -> bool: return doing == "turn" or doing == "reverse"
	var detour: bool: get = _detour
	func _detour() -> bool: return _side != null
	## Lets go of everyone it knew, so that nothing keeps anything else alive
	func forget() -> void: _passing.clear(); _whose.clear(); _obs.clear(); _look.who = null; A.who = null; reroute = Callable(); _think = null
	## New orders. It carries on from where it stands and turns round if it has to.
	func go(p: DrivePath) -> void: path = p; prog = p.near(x, z, 0, p.len); _side = null; arrived = false; off = 0.0; doing = "drive"; _tries = 0; _hold = 0.0
	## Another way to the same place, by a path that starts here
	func _divert() -> bool:
		var p: DrivePath = reroute.call() if reroute.is_valid() else null
		if p == null: return false
		go(p); prog = p.near(x, z, 0, minf(p.len, 20)); _stuck = 0.0; _plan_t = 0.0; return true
	## Stop here, turned to this heading if there is room for it. NAN for no matter which.
	func halt(to: float, bodies: Array) -> void:
		_face = NAN; _side = null; _next = ""; _hold = 0.0; _rushing = 0.0
		if doing != "bog": doing = "drive"
		if is_nan(to) or bogged or not engine or limp: return
		var e := Driving.wrap_(to - yaw)
		if absf(e) < 0.45: return
		_gather(bodies, 24)
		if not shape.tracked:
			var q := _probe(null, 0, 0, 9, 1, signf(e) * shape.kmax, A, 0.6)
			if minf(q.free, q.wait) < 9 or q.tilt > 0.22 or q.mud > 5: return
		_face = to; _face_t = 7.0; _face_odo = odo
	## Walls or railings close by, so stopping here holds up everyone behind
	var narrow: bool: get = _narrow
	func _narrow() -> bool: return _look.tight < 6
	## Still swinging round to the heading asked for
	var swinging: bool: get = _swinging
	func _swinging() -> bool: return not is_nan(_face)
	## Wait for so long before driving on, or back away first
	func linger(s: float, back: bool, bodies: Array) -> void:
		_hold = s
		if back and path and not bogged and engine: _gather(bodies, 30); _reverse(14, true, bodies)
	## Something bad happened, at `from` ([x, z] or null). After a human moment the driver does whatever this driver does.
	func alarm(from: Variant, how: String) -> void:
		if _calm > 0 or bogged or arrived: return
		_next = how; _late = 0.5 + rand.next() * 1.5; _danger = from != null
		if _danger: _dx = from[0]; _dz = from[1]
		_calm = 26 + rand.next() * 14

	## One look along a way: how far it is clear, and what it crosses. `fixed` holds the wheel at a curvature instead of following the line; NAN follows it.
	func _probe(line: DrivePath, along: float, aside: float, H: float, dir: int, fixed: float, into: Look, margin: float, end: Spot = null) -> Look:
		var S := shape; var B := S.kmax; var back := S.back; var hl := S.hl; var hw := S.hw; var tracked := S.tracked; var r := hw * 0.98; var e := hl - hw * 0.8; var v0 := maxf(1.5, absf(v)); var ds := 0.8; var ld := clampf(4.4 + v0 * 0.95, 6.0, 14.0)
		var F := _obs; var px := x; var pz := z; var py := yaw; var k := 0.0 if tracked else tan(steer) / S.base; var mud := 0.0; var tilt := 0.0; var tight := 9.0; var wait := H; var lead := 0.0; var who: Body = null; var free_ := H; var gain := 0.12 if tracked else 0.045; var dd := ds * dir; var follow := is_nan(fixed); var aim := fixed
		var LX: PackedFloat64Array; var LZ: PackedFloat64Array; var gap := 1.0; var top := 0; var n := 0; var count := F.size() / ROW; var hl7 := hl * 0.7; var worst := 0.8 if tracked else 0.5; var ground := land
		if line: LX = line.x; LZ = line.z; gap = line.gap; top = LX.size() - 2
		# The first step at which each thing can be close enough to matter: neither side covers more ground than this in one
		var reach := ds * (1 + back * B) + 1e-6; var due := PackedInt32Array(); due.resize(count); var s := ds
		while s <= H:
			var t := s / v0; var want := aim; var i: int; var ty := 0.0
			if follow: # curvature that swings the vehicle onto the line some way ahead
				var f := (along + ld) / gap; i = clampi(floori(f), 0, top); ty = f - i; var ax := LX[i]; var az := LZ[i]; var ux := LX[i + 1] - ax; var uz := LZ[i + 1] - az; var l := sqrt(ux * ux + uz * uz)
				if l == 0.0: l = 1.0
				var ex := ax + ux * ty - uz / l * aside - px - sin(py) * back; var ez := az + uz * ty + ux / l * aside - pz - cos(py) * back; var a := atan2(-ex, -ez) - py; a -= TAU * floorf((a + PI) / TAU)
				want = signf(a) * B if absf(a) > 1.5 else 2 * sin(a) / maxf(3, sqrt(ex * ex + ez * ez))
			k += clampf(clampf(want, -B, B) - k, -gain, gain); var mid := py + k * ds * dir / 2; px += sin(py) * back; pz += cos(py) * back; px -= sin(mid) * ds * dir; pz -= cos(mid) * ds * dir; py += k * ds * dir; var sx := sin(py); var cx := cos(py); px -= sx * back; pz -= cx * back
			if follow: i = clampi(floori(along / gap), 0, top); along += ds * maxf(0.1, cos(atan2(LX[i] - LX[i + 1], LZ[i] - LZ[i + 1]) - py))
			var hit := false; var sxe := sx * e; var cxe := cx * e
			for j in count:
				if due[j] > n: continue
				var o := j * ROW; var vx := F[o + 8] * t; var vz := F[o + 9] * t; var ox := F[o] + vx - px; var oz := F[o + 1] + vz - pz; var R := F[o + 7]; var far := R + hl + 1.6; var d2 := ox * ox + oz * oz
				if d2 > far * far:
					due[j] = n + maxi(1, floori((sqrt(d2) - far) / (reach + (absf(F[o + 8]) + absf(F[o + 9])) * ds / v0))); continue
				var queue := F[o + 11] > 0.0
				if queue and wait < H: continue
				# Too far off to be the closest thing yet, or to be touched
				var low := sqrt(d2) - R - e - r - 1e-6
				if low >= margin and (queue or low >= tight): continue
				var c := 1e9; var bx := F[o]; var bz := F[o + 1]; var fc := F[o + 2]; var fs := F[o + 3]; var hx := F[o + 4]; var hz := F[o + 5]; var fr := F[o + 6]
				for q: float in [I0, I1, I2, I3]:
					var gx := px - sxe * q - bx - vx; var gz := pz - cxe * q - bz - vz; var u := absf(gx * fc - gz * fs) - hx; var w_ := absf(gx * fs + gz * fc) - hz; var g := ((sqrt(u * u + w_ * w_) if w_ > 0.0 else u) if u > 0.0 else (w_ if w_ > u else u)) - fr
					if g < c: c = g
				c -= r
				if F[o + 10] > 0.0: c += 0.25
				if not queue and c < tight: tight = c
				if c < margin:
					var c0 := 1e9; var sa := sin(yaw) * e; var ca := cos(yaw) * e # how close it is as things stand
					for q: float in [I0, I1, I2, I3]: c0 = minf(c0, Driving.gap_to(F, o, x - sa * q, z - ca * q))
					c0 -= r
					if c < c0 - (0.004 if c0 < 0.15 else 0.04):
						if queue: wait = s - ds; who = _whose[j]; lead = maxf(0, who.v * cos(who.yaw - yaw)) if who else 0.0
						else: hit = true
			if n & 1 == 0:
				var ax := sx * hl7; var az := cx * hl7; var bx := cx * hw; var bz := sx * hw; var a: float = ground.ground(px - ax, pz - az) - ground.ground(px + ax, pz + az); var b: float = ground.ground(px + bx, pz - bz) - ground.ground(px - bx, pz + bz); var g := maxf(absf(a) / (hl * 1.4), absf(b) / (hw * 2) * 1.25)
				if g > worst: hit = true
				tilt = maxf(tilt, g); mud += land.soft(px, pz) * ds * 2
			n += 1
			if hit: free_ = s - ds; break
			s += ds
		into.free = free_; into.wait = wait; into.lead = lead; into.who = who; into.mud = mud; into.tilt = tilt; into.tight = tight
		if end: end.x = px; end.z = pz; end.yaw = py
		return into
	func _ahead(speed: float) -> float: return clampf(4.4 + speed * 0.95, 6.0, 14.0)
	func _curve(line: DrivePath, px: float, pz: float, py: float, along: float, aside: float, ld: float) -> float:
		line.at(along + ld, aside, P); var b := shape.back; var dx := P.x - px - sin(py) * b; var dz := P.z - pz - cos(py) * b; var a := Driving.wrap_(atan2(-dx, -dz) - py); return signf(a) * shape.kmax if absf(a) > 1.5 else 2 * sin(a) / maxf(3, sqrt(dx * dx + dz * dz))

	func _gather(bodies: Array, R: float) -> void:
		var F := PackedFloat64Array(); _obs = F; _whose.clear()
		if _ghost > 0: return
		var tracked := shape.tracked
		for o: Ob in land.around(x, z, R, []):
			if not tracked or o.f[10] == 0.0: F.append_array(o.f); _whose.append(null)
		for m in land.men:
			if not m.alive or m.ride or m.ours != friend: continue
			var mx: float = m.pos[0]; var mz: float = m.pos[2]; var dx := mx - x; var dz := mz - z
			if dx * dx + dz * dz < R * R: F.append_array(PackedFloat64Array([mx, mz, 1.0, 0.0, 0.0, 0.0, 0.4, 0.4, 0.0, 0.0, 0.0, 0.0])); _whose.append(null)
		var turning_me := _busy()
		for b: Body in bodies:
			if b == self: continue
			var dx := b.x - x; var dz := b.z - z
			if dx * dx + dz * dz > (R + 14) * (R + 14): continue
			var bb := b.busy; var same := cos(b.yaw - yaw); var moving := absf(b.v) > 0.4; var turning := bb and not b.still and not turning_me; var meet := moving and same < -0.4 and not turning and not turning_me
			# Someone turning round swings wide, so stay clear of all of it. While turning, the way a moving vehicle is about to cover counts as taken.
			var on := clampf(b.v * 1.7, -4.0, 9.0) if turning_me and moving and not bb else 0.0; var wide := 1.1 if turning else 0.0; var pad := 0.3 if turning_me and not b.still else 0.12; var s := sin(b.yaw); var c := cos(b.yaw); var hx := b.shape.hw + pad + wide; var hz := b.shape.hl + pad + wide * 1.8 + absf(on) / 2
			F.append_array(PackedFloat64Array([b.x - s * on / 2, b.z - c * on / 2, c, s, hx, hz, 0.0, sqrt(hx * hx + hz * hz), -s * b.v if meet else 0.0, -c * b.v if meet else 0.0, 0.0, 1.0 if not b.still and not meet and _passing.get(b, -INF) <= land.now else 0.0])); _whose.append(b)
		_obs = F
	## Which side to take, if anything is in the way at all
	func _choose(line: DrivePath, along: float) -> void:
		var H := clampf(13 + absf(v) * 3.4, 17.0, 36.0); var near := 0.12 if _tries > 1 else 0.38; var L := _look; var S := shape; var tough := _side != null or known; var room := 0.12 if tough else 0.3; var best := 1e9; var pick := off
		for o in WIDE if _tries > 2 else OFFS:
			var least := absf(o) * room + absf(o - off) * 0.4 + (0.3 if o * _keep < 0 else 0.0)
			if least > best + 1e-9: continue # it cannot win, however clear it is
			var q := _probe(line, along, o, H, 1, NAN, A, near)
			if o == 0 and q.free >= H and (not tough or (q.mud / H < 0.5 and q.tilt < 0.25)): off = 0.0; L.take(q); return
			var cost := (30 + 90 * (1 - q.free / H) if q.free < H else 0.0) + absf(o) * room + absf(o - off) * 0.4 + (q.mud / H) * 9 * minf(1, S.sinks + 0.1) + maxf(0, q.tilt - 0.2) * 30 + maxf(0, 0.9 - q.tight) * 3 + (0.3 if o * _keep < 0 else 0.0)
			if cost < best: best = cost; pick = o; L.take(q)
		off = pick
	## Work out a way to a spot some metres on along the line, which may lie behind it.
	func _ponder(line: DrivePath, at: float, on: float, bodies: Array) -> void:
		_gather(bodies, 34); var g := line.at(minf(line.len, at + on), 0, Spot.new()); _think = Shuffle.new(land, _obs, shape, x, z, yaw, g, 3.0 if land.hard(g.x, g.z) > 0.7 else 5.0); doing = "turn"; _legs = []
	## Drives the legs of a manoeuvre one after another, stopping to turn the wheels between them. False once it is over.
	func _follow(dt: float, plan: bool) -> bool:
		if _think:
			_move(dt, 0, 0.0 if shape.tracked else tan(steer) / shape.base, 4)
			if absf(v) > 0.01: return true
			if not _think.next(): return true
			var got: Variant = _think.value; _think = null; _hopeless = got == null; _legs = []; _balked = 0.0
			if got != null: _legs = got
			if _legs.size(): _left_over = _long(_legs[0])
			return _legs.size() > 0
		if _legs.is_empty(): return false
		var l := _legs[0]; var S := shape
		if l[2] != 0.0:
			var a := yaw; _pivot(dt, signf(l[2]) * minf(0.5, _left_over * 1.5 + 0.05)); _left_over -= absf(Driving.wrap_(yaw - a))
			if _left_over < 0.03: w = 0.0; _next_leg()
			return _legs.size() > 0
		var dir := 1 if l[0] > 0 else -1; var set_ := S.tracked or absf(tan(steer) / S.base - l[1]) < 0.012
		if plan:
			var far := minf(3, _left_over + 0.4); var q := _probe(null, 0, 0, far, dir, l[1], A, 0.05); var d := minf(q.free, q.wait); _slack = 9.0 if d >= far - 0.9 else d
			if _slack < 0.6:
				_balked += 0.33
				if _balked > 5: _legs = []; return false
		var was := odo; _move(dt, dir * minf(minf(2.2 if dir > 0 else 1.6, sqrt(2.4 * maxf(0.02, _left_over))), sqrt(3 * maxf(0, _slack - 0.3))) if set_ else 0.0, l[1], 4); _left_over -= odo - was
		if _left_over < 0.04: v = 0.0; _next_leg()
		return _legs.size() > 0
	static func _long(l: PackedFloat64Array) -> float: return absf(l[0] if l[0] != 0.0 else l[2])
	func _next_leg() -> void:
		_legs.pop_front(); _slack = 9.0
		if _legs.size(): _left_over = _long(_legs[0])
	## Nobody can turn round in a queue all at once: the last one goes first, and the rest hold still meanwhile.
	func _crowded(bodies: Array) -> bool:
		for b: Body in bodies:
			if b == self or b.still: continue
			var dx := b.x - x; var dz := b.z - z; var d := sqrt(dx * dx + dz * dz)
			if d < 14 and (b.busy or dx * sin(yaw) + dz * cos(yaw) > d * 0.5): return true
		return false
	## Back up: along the line it came by, or on whichever lock opens the best way forward. Returns false when there is no room behind.
	func _reverse(metres: float, along: bool, bodies: Array) -> bool:
		var best := 0.0; var k := 0.0; var room := 0.0
		for f: float in ([0.0] if along else [_keep, -_keep, 0.0]):
			var q := _probe(null, 0, 0, metres, -1, f * shape.kmax * 0.85, A, 0.25, Q); var d := minf(q.free, q.wait)
			if d < 1.6: continue
			var open := 0.0
			if not along and path:
				var kx := x; var kz := z; var ky := yaw; var line := _side if _side else path; var at := line.near(Q.x, Q.z, 0, line.len); x = Q.x; z = Q.z; yaw = Q.yaw
				for o in OFFS:
					if 18 - absf(o) * 0.2 > open: open = maxf(open, _probe(line, at, o, 18, 1, NAN, A, 0.3).free - absf(o) * 0.2)
				x = kx; z = kz; yaw = ky
			var score := open + d * 0.6 + 1
			if score > best: best = score; k = f * shape.kmax * 0.85; room = d
		if best == 0.0:
			var who: Body = null; var near := 16.0
			for b: Body in bodies:
				if b == self or b.still: continue
				var dx := b.x - x; var dz := b.z - z; var d := sqrt(dx * dx + dz * dz)
				if dx * sin(yaw) + dz * cos(yaw) > d * 0.7 and d < near: near = d; who = b
			if who: who.asked = maxf(who.asked, 7)
			return false
		doing = "reverse"; _slack = room; _leg = maxf(1.4, room - 0.3); _leg_k = k; _leg_along = along; _leg_max = 0.0; return true
	## Leave the road for cover, or just to get away
	func _flee(panic: bool) -> void:
		if path == null: return
		var r := rand; var best := 1e9; var bx := 0.0; var bz := 0.0
		for i in 12:
			var s := 1.0 if i % 2 else -1.0; var out := 26 + r.next() * 26 if panic else 8.5 + r.next() * 9; var on := 14 + r.next() * 24 if panic else 12 + r.next() * 16; path.at(prog + on, s * out, P); var px := P.x; var pz := P.z
			if absf(px) > 990 or absf(pz) > 990: continue
			var c := r.next() * 3 + land.soft(px, pz) * (0.0 if panic else 5.0)
			for o: Ob in land.around(px, pz, 26, []):
				var g := Driving.gap_to(o.f, 0, px, pz)
				if g < shape.hl + 0.6: c += 40
				elif _danger and g < 16:
					var tx := _dx - px; var tz := _dz - pz; var l := sqrt(tx * tx + tz * tz); l = l if l != 0.0 else 1.0
					if ((o.x - px) * tx + (o.z - pz) * tz) / l / Driving.hyp(o.x - px, o.z - pz) > 0.8: c -= minf(4, o.R)
			if _danger: c -= Driving.hyp(px - _dx, pz - _dz) * (0.12 if panic else 0.05)
			c += (absf(land.h(px + 2, pz) - land.h(px - 2, pz)) + absf(land.h(px, pz + 2) - land.h(px, pz - 2))) * 8
			if c < best: best = c; bx = px; bz = pz
		if best > 30: _hold = 6 + r.next() * 10; return
		var run := maxf(3, absf(v)); _side = DrivePath.new([[x, z], [x - sin(yaw) * run, z - cos(yaw) * run], [bx, bz]], 2); _side_at = 0.0; _side_v = 1.3 if panic else 1.0; off = 0.0
	func _act(m: String, bodies: Array) -> void:
		mood = m
		match m:
			"push": _rushing = 9 + rand.next() * 7
			"halt": _hold = 9 + rand.next() * 16
			"back": _gather(bodies, 26); _hold = 7 + rand.next() * 12 if _reverse(9 + rand.next() * 9, true, bodies) else 3.0
			_: _flee(m == "panic")

	## Move on by dt seconds. `want` is false to stand still; `seen` says whether anyone could notice a cheat.
	func update(dt: float, bodies: Array, want: bool, seen := true) -> void:
		rolled = 0.0; left = 0.0; right = 0.0; spin = 0.0
		if dt <= 0: return
		var S := shape; var was := v; _calm -= dt; _rushing -= dt
		if _ghost > 0:
			_ghost -= dt
			if seen: _ghost = 0.0
		if not bogged and sunk > 0: sunk = maxf(0, sunk - dt * 0.12 - absf(v) * dt * 0.5)
		if _next != "":
			_late -= dt
			if _late < 0:
				var m := _next; _next = ""
				if want and path and engine: _act(m, bodies)
		if bogged: _wallow(dt, want); acc = 0.0; return
		if not is_nan(_face): # swing round on the move, easing off all the way
			var e := Driving.wrap_(_face - yaw); var done := absf(e) < 0.3 or (S.tracked and _snag(signf(e)))
			if not done: _face_t -= dt; done = _face_t < 0 or (not S.tracked and odo - _face_odo > 9)
			if S.tracked and not done and absf(v) < 0.5: _pivot(dt, clampf(e * 1.4, -0.55, 0.55)); acc = 0.0; return
			_move(dt, 0.0 if done or S.tracked else minf(3, maxf(1.5, absf(e) * 2.6)), signf(e) * S.kmax, 3.4); acc = (v - was) / dt
			if done and absf(v) < 0.05: _face = NAN; w = 0.0
			return
		if not engine or path == null: _move(dt, 0, pull if S.tracked else tan(steer) / S.base, 4.0 if engine else 0.9); acc = (v - was) / dt; return
		var line := _side if _side else path
		if _side: _side_at = _side.near(x, z, _side_at, _side_at + 8)
		elif not arrived: prog = path.near(x, z, prog - 1, prog + 8)
		var at := _side_at if _side else prog; var ahead := line.len - at; var err := Driving.wrap_(line.yaw(at) - yaw)
		var speed := cruise * (_side_v if _side else 1.3 if _rushing > 0 else 1.0); var k := 0.0; var brake := 4.0
		if not want or arrived: speed = 0.0
		if _hold > 0 and not _side and doing != "reverse": _hold -= dt; speed = 0.0
		# Follow a side path to its end, sit there a while, then find the road again
		if _side and ahead < 1.2:
			speed = 0.0
			if _hold <= 0: _hold = (4.0 if mood == "panic" else 11.0) + rand.next() * 12
			_hold -= dt
			if _hold <= 0: _side = null; _hold = 0.0; off = 0.0; mood = ""; prog = path.near(x, z, prog, prog + 90)
		_plan_t -= dt; var plan := _plan_t < 0
		if plan:
			_plan_t = 0.28 + rand.next() * 0.1
			if speed > 0 or doing != "drive" or absf(v) > 0.2: _gather(bodies, clampf(20 + absf(v) * 3, 22.0, 40.0))
		# Word gets round about a blocked street
		if plan and _heard != land.shut.size() and not _side and doing == "drive" and reroute.is_valid():
			_heard = land.shut.size(); var s: Variant = land.shut[_heard - 1] if _heard else null
			if s != null and land.now - s.t < 240:
				var d := path.near(s.x, s.z, prog, path.len); path.at(d, 0, P)
				if d > prog + 3 and Driving.hyp(P.x - s.x, P.z - s.z) < 4 and _divert(): return
		if asked > 0:
			if doing == "drive" and absf(v) < 0.3: _gather(bodies, 24); _reverse(asked, true, bodies)
			asked = 0.0
		if doing == "drive" and speed > 0 and absf(err) > 1.75:
			var held := _crowded(bodies)
			if held: _polite += dt; held = _polite < 25
			if held: speed = 0.0
			else: _polite = 0.0; doing = "turn"; _flips = 0; _slack = 4.0; _turn_to = signf(err) if err != 0.0 else 1.0; _leg = 1.0; _leg_max = 0.0
		if doing == "turn" and (_think or _legs.size()):
			if want or absf(v) > 0.05 or _think:
				if not _follow(dt, plan):
					doing = "drive"; _plan_t = 0.0
					if _hopeless and absf(err) > 1.2: _hold = 5.0
			else: _move(dt, 0, 0, 4)
			acc = (v - was) / dt; return
		if doing == "reverse":
			if plan:
				var q := _probe(null, 0, 0, minf(6, _leg + 1), -1, _leg_k, A, 0.2); var d := minf(q.free, q.wait); _slack = d
				if d < 0.6: _leg = 0.0
			_slack -= absf(v) * dt; _leg += minf(0, v) * dt; _leg_max += dt
			if _leg_along: line.at(at - 7, off, P); var b := S.back; var dx := P.x - x - sin(yaw) * b; var dz := P.z - z - cos(yaw) * b; _leg_k = clampf(-2 * sin(Driving.wrap_(atan2(dx, dz) - yaw)) / maxf(4, sqrt(dx * dx + dz * dz)), -S.kmax, S.kmax)
			speed = -minf(minf(2, sqrt(2 * 1.5 * _leg) + 0.25), sqrt(3 * maxf(0, _slack - 0.2)) + 0.05) if want and _leg > 0 else 0.0; k = _leg_k
			if (_leg <= 0 and v > -0.15) or _leg_max > 16: doing = "drive"; _plan_t = 0.0
		elif doing == "turn":
			# Tracks turn on the spot. Wheels go forward and back on full lock until it points the right way.
			if absf(err) < 0.55 or (not want and absf(v) < 0.1): doing = "drive"; _plan_t = 0.0
			if absf(err) > 0.4 and absf(err) < 2.4: _turn_to = signf(err)
			if S.tracked and plan and _snag(signf(err)): w = 0.0; _ponder(line, at, 7, bodies); acc = 0.0; return
			if S.tracked:
				speed = 0.0; k = 0.0
				if absf(v) < 0.5: _pivot(dt, clampf(err * 1.4, -0.55, 0.55)); acc = 0.0; return
			else:
				var dir := 1 if _leg > 0 else -1; var moved := absf(v) * dt; _leg_max += moved; _slack -= moved
				if plan:
					_slack = _see(dir); var pass_ := A.who; var yielding := pass_ != null and A.wait <= A.free and absf(pass_.v) > 0.4; line.at(at, 0, P); var lat := Driving.hyp(P.x - x, P.z - z); var away := -dir * (sin(yaw) * (x - P.x) + cos(yaw) * (z - P.z)) > 0
					if not yielding and (_slack < 1 or (lat > 1.6 + _turn_room and away and _leg_max > 2.5) or _leg_max > 13):
						_leg = -dir; _slack = _see(-dir); _leg_max = 0.0; _flips += 1
						if _flips > 4 or _slack < 1.6: _ponder(line, at, 9, bodies); _move(dt, 0, 0, 4); return
				var go_ := 1 if _leg > 0 else -1; speed = go_ * minf(2.4 if go_ > 0 else 1.7, sqrt(3 * maxf(0, _slack - 0.3))) if want else 0.0
				if v * go_ < -0.1: speed = 0.0
				k = _turn_to * go_ * S.kmax
		else:
			if plan and (speed > 0 or absf(v) > 0.3): _choose(line, at)
			var L := _look; k = _curve(line, x, z, yaw, at, off, _ahead(absf(v)))
			if speed > 0:
				speed = minf(minf(speed, sqrt(Driving.grip(absf(k)) / maxf(0.004, absf(k)))), sqrt(1.4 * maxf(0.12, ahead))); var d := 4.0; var far := 4 + v * 2.6
				while d < far: var c := absf(Driving.wrap_(line.yaw(at + d + 4) - line.yaw(at + d))) / 4; speed = minf(speed, sqrt(Driving.grip(c) / maxf(0.004, c) + 3 * d)); d += 4
				if not _side:
					for g in path.gates:
						if g > at - 6: speed = minf(speed, sqrt(20 + 2.6 * maxf(0, g - at - 8))); break
				if land.hard(x, z) < 0.35: speed = minf(speed, (S.rough + (S.mud - S.rough) * _expo) * (1.25 if mood == "panic" or _rushing > 0 else 1.0))
				if L.tilt > 0.24: speed = minf(speed, 3)
				if L.tight < 0.7: speed = minf(speed, 3.4)
				if limp: speed = minf(speed, crawl)
				speed = minf(speed, sqrt(2 * 1.9 * maxf(0, L.free - 1))); var gap := 2.6 + absf(v) * 1.1
				if L.who and L.wait < 34: speed = minf(speed, maxf(0, L.lead * clampf((L.wait - 0.4) / 1.6, 0.0, 1.0) + (L.wait - gap) * 0.55))
				if v < 0.25 and speed < 0.3 and ahead > 1: _jam(dt, L, ahead, bodies, seen)
				elif v > 0.8:
					_stuck = maxf(0, _stuck - dt); _waited = 0.0
					if at > _tried_at + 18: _tries = 0
			if _side and _stuck > 5: _side = null; _hold = 5.0; _stuck = 0.0
			if not _side and ahead < 0.6: arrived = true
		# A dead wheel drags its side
		if limp and absf(v) > 0.3: k -= limp * 0.035 * sin(odo * 0.7 + 1)
		_move(dt, speed, k, brake); acc = (v - was) / dt; _sink()
	func _see(d: int) -> float: var q := _probe(null, 0, 0, 4, d, _turn_to * d * shape.kmax, A, 0.22); return minf(q.free, q.wait)
	## Standing still when it wants to go: wait, back up and try another way, and in the end squeeze past.
	func _jam(dt: float, L: Look, ahead: float, bodies: Array, seen: bool) -> void:
		if L.who and L.wait <= L.free:
			_waited += dt
			if _waited > 9 + _patience * 6: _passing[L.who] = land.now + 25; _waited = 0.0; _plan_t = 0.0
			if ahead < 14 and _waited > 5 and not _side: arrived = true
			return
		_stuck += dt
		if _stuck < _patience: return
		_stuck = 0.0
		if ahead < 13 and not _side and _tries: arrived = true; return
		_tries += 1; _tried_at = prog
		if _side: _side = null; off = 0.0
		if _tries == 2 or _tries == 6: _hopeless = false; _ponder(path, prog, minf(_rem(), L.free + shape.hl + (13.0 if _tries == 2 else 20.0)), bodies); return
		if _tries > 1 and reroute.is_valid() and path:
			path.at(prog + shape.hl + minf(L.free, 20) + 1.5, 0, P); var S := land.shut; var told := false
			for s in S:
				if Driving.hyp(s.x - P.x, s.z - P.z) < 3 and land.now - s.t < 60: told = true; break
			if not told: S.append({"x": P.x, "z": P.z, "t": land.now})
			_heard = S.size()
			if _divert(): return
		# Out of ideas. Nobody ever sees it slip through: with someone watching, it sits there, and in the end the crew walks.
		if _tries > 5 and not seen: _ghost = 7.0; cheats += 1; _tries = 0; off = 0.0; _plan_t = 0.0; return
		if _tries > 9:
			_tries = 6; _hold = 10.0; _given += 1
			if _given > 2 and not friend: beaten = true; engine = false
			return
		_gather(bodies, 28); _reverse(4.5 + _tries * 1.6, false, bodies)
	## Nobody is driving any more: it rolls on a little and stops.
	func coast(dt: float) -> void: rolled = 0.0; left = 0.0; right = 0.0; spin = 0.0; _move(dt, 0, pull if pull != 0.0 else 0.0 if shape.tracked else tan(steer) / shape.base, 4.5); acc = 0.0
	## Would swinging a little further that way put a corner into something?
	func _snag(dir: float) -> bool: var a := _clear_at(yaw + dir * 0.14); return a < 0.36 and a < _clear_at(yaw) - 0.005
	func _clear_at(turned: float) -> float:
		var S := shape; var e := S.hl - S.hw * 0.8; var sx := sin(turned) * e; var cx := cos(turned) * e; var c := 1e9; var F := _obs
		for o in range(0, F.size(), ROW):
			var dx := F[o] - x; var dz := F[o + 1] - z; var q := F[o + 7] + S.hl + 1
			if dx * dx + dz * dz < q * q:
				for i: float in [I0, I1, I2, I3]: c = minf(c, Driving.gap_to(F, o, x - sx * i, z - cx * i))
		return c - S.hw * 0.98
	func _pivot(dt: float, rate: float) -> void: w = Driving.toward(w, rate, 0.9 * dt); yaw = Driving.wrap_(yaw + w * dt); v = Driving.toward(v, 0, 4 * dt); var a := w * shape.hw * 0.85 * dt; left = -a; right = a; odo += absf(a); steer = 0.0
	func _move(dt: float, speed: float, k: float, brake: float) -> void:
		var S := shape; var slow := (v > speed if speed >= 0 else v < speed) or v * speed < 0; v = Driving.toward(v, speed, (brake if slow else S.up) * dt)
		if absf(v) < 1e-3 and speed == 0: v = 0.0
		if S.tracked: w = Driving.toward(w, clampf(k * v, -0.6, 0.6), 1.4 * dt); steer = 0.0
		else: steer = Driving.toward(steer, clampf(atan(S.base * clampf(k, -S.kmax, S.kmax)), -S.lock, S.lock), (0.75 - 0.03 * absf(v)) * dt); w = v * tan(steer) / S.base
		if v == 0:
			if not S.tracked: return
			w = Driving.toward(w, 0, 3 * dt)
		# The rear axle rolls straight ahead; the nose swings. Tracks turn about the middle.
		var b := S.back; var d := v * dt; var mid := yaw + w * dt / 2; x += sin(yaw) * b - sin(mid) * d; z += cos(yaw) * b - cos(mid) * d; yaw = Driving.wrap_(yaw + w * dt); x -= sin(yaw) * b; z -= cos(yaw) * b
		odo += absf(d); rolled = d; var a := w * S.hw * 0.85 * dt; left = d - a; right = d + a
	## Soft ground takes hold of whoever stays on it for long. Crossing a verge is not enough.
	func _sink() -> void:
		var d := absf(rolled)
		if d == 0.0: return
		var soft := land.soft(x, z)
		if soft > 0.0: soft = 0.0 if land.hard(x, z) > 0.3 else soft * (0.62 + 0.75 * Rand.vnoise(x / 9, z / 9, 77))
		_expo += (clampf(soft, 0.0, 1.0) - _expo) * minf(1, d / 7)
		if _firm > 0: _firm -= d; return
		var deep := maxf(0, _expo - 0.5) * 2; var slip := 1.3 if absf(v) < 2 else 1.0; spin = deep * 0.35 * clampf(acc, 0.0, 1.0)
		if deep > 0 and rand.next() < d * 0.0045 * deep * shape.sinks * slip * (0.12 if known else 1.0) * (0.4 if friend else 1.0): bog()
	## Sink in now. `for_good` means for the whole mission, since before anyone was looking.
	func bog(for_good := false) -> void:
		if for_good: mired = true; sunk = 0.85
		elif bogged or land.hard(x, z) > 0.3: return
		bogged = true; v = 0.0; w = 0.0; _bog_t = 0.0; _cycles = 0; _rocks = 4 + floori(rand.next() * 5); doing = "drive"; _rock = 0.0
	## Wheels turning, going nowhere: forward, back, forward, a little further each time, until it climbs out or the driver gives up.
	func _wallow(dt: float, want: bool) -> void:
		sunk = minf(1, sunk + dt * (0.3 if sunk < 0.6 else 0.035)); doing = "bog"; steer = Driving.toward(steer, sin(_bog_t * 0.9) * shape.lock * 0.6, 0.5 * dt)
		if beaten or not want or not engine: v = 0.0; return
		_bog_t += dt
		if mired and fmod(floorf(_bog_t / 13.5 + (nerve + 1) * 2), 3) != 0: v = 0.0; return # the driver rests between goes
		const T := 2.7
		var f := fmod(_bog_t, T) / T; var on := 1.0 if f < 0.42 else -1.0 if f > 0.52 and f < 0.92 else 0.0; var reach := minf(0.42, 0.12 + _cycles * 0.05); var d := clampf(on * reach - _rock, -0.55 * dt, 0.55 * dt); _rock += d; x -= sin(yaw) * d; z -= cos(yaw) * d; v = 0.0
		rolled = on * (3.6 + 1.6 * sin(_bog_t * 5)) * dt; left = rolled; right = rolled; spin = 1.0 if on != 0.0 else 0.0
		var n := floori(_bog_t / T)
		if n > _cycles:
			_cycles = n
			if mired: return
			if rand.next() < (0.3 if friend else 0.13) + n * 0.02 + (0.2 if shape.tracked else 0.0): _climb_out()
			elif n >= _rocks:
				if friend or rand.next() < 0.45: _climb_out()
				else: beaten = true
	func _climb_out() -> void:
		bogged = false; doing = "drive"; _expo = 0.0; _firm = 90.0; v = 0.4; _rock = 0.0; _plan_t = 0.0
		if _side: _side = null; _hold = 0.0
		if path: prog = path.near(x, z, prog, prog + 60)

## How the body sits on its wheels: follows the ground under them and leans a little when it brakes, pulls away or corners.
class Ride:
	var y := 0.0; var pitch := 0.0; var roll := 0.0; var _lean := 0.0; var _lean_v := 0.0; var _dive := 0.0; var _dive_v := 0.0; var _set := false; var hx: float; var hz: float; var dig: float; var nose: float; var list: float
	## `dig`, `nose`: how far the back and front go down when it is stuck in the mud, `list` how far it leans over then
	func _init(wide: float, long: float, down := 0.2, front := 0.2, over := 0.0) -> void: hx = wide; hz = long; dig = down; nose = front; list = over
	## `land` answers h(x, z)
	func update(dt: float, x: float, z: float, yaw: float, acc: float, side: float, sunk: float, land: Land) -> void:
		var s := sin(yaw); var c := cos(yaw); var X := hx; var Z := hz; var cX := c * X; var sX := s * X; var sZ := s * Z; var cZ := c * Z; var a := land.h(x - cX - sZ, z + sX - cZ); var b := land.h(x + cX - sZ, z - sX - cZ); var e := land.h(x - cX, z + sX); var f := land.h(x + cX, z - sX); var g := land.h(x - cX + sZ, z + sX + cZ); var i := land.h(x + cX + sZ, z - sX + cZ); var ends := (a + b + g + i) / 4; var mid := (e + f) / 2
		var to := ends * 0.7 + mid * 0.3 + maxf(0, mid - ends) * 0.35 - sunk * (dig + nose) / 2; var p := atan2(a + b - g - i, 4 * Z) + sunk * atan2(dig - nose, 2 * Z); var r := atan2(b + f + i - a - e - g, 6 * X) + sunk * list; var k := 1 - exp(-dt * 13) if _set and dt != 0.0 else 1.0; _set = true
		y += (to - y) * k; var n := ceili(dt / 0.02)
		for q in n: var t := dt / n; _dive_v += ((clampf(acc * 0.0065, -0.02, 0.014) - _dive) * 46 - _dive_v * 6) * t; _dive += _dive_v * t; _lean_v += ((clampf(-side * 0.011, -0.022, 0.022) - _lean) * 42 - _lean_v * 5) * t; _lean += _lean_v * t
		pitch += (p + _dive - pitch) * k; roll += (r + _lean - roll) * k
