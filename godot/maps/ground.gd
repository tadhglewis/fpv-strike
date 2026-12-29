class_name MapGround
## Makes the land of one map from its layout in maps/<id>.json: how high it is, what covers it, its roads, and the hills past the edge.
## Metres, x east, z south, 2048 each way with the middle at 0. Rows are worked out on every core at once.
const SIZE := 2048
const HALF := 1024
const N := 2049
## The mosaic of farm fields: turned a little, and how big one is
const TURN := 0.31
const FIELD := Vector2(250, 190)
const KERB := 0.13

var map: Dictionary
var plan: Dictionary # the city's streets, when this is the city
var survey: Survey # measured heights, when this is a real place
var h: PackedFloat32Array
## For every metre: dirt track, bare mud, dry grass, forest floor
var cover: PackedByteArray
## For every metre: sunlight (left at full here), furrows, how thick the grass is, paving
var growth: PackedByteArray
## Streets only. metres to the kerb, metres from the middle, a wave along it for dashed lines, metres to the next junction
var lines: PackedByteArray
## Streets only. paving, asphalt yard, lawn, courtyard; two at once are a bed, sand or a ball court
var paving: PackedByteArray
var roads: Array = [] # {pts, width, paved}, a point every 2 m
var _seed: int; var _city := false

static func layout(id: String) -> Dictionary: return JSON.parse_string(FileAccess.get_file_as_string("res://maps/%s.json" % id))
## known: heights worked out before, when nothing else about the land is wanted
func _init(id: String, known := PackedFloat32Array()) -> void:
	map = layout(id); _seed = int(map.seed); _city = map.has("city")
	if _city: plan = layout("city")
	if map.get("survey", false): survey = Survey.new(id)
	if known.size():
		h = known; _trace(); return
	if survey: _measured()
	else: _invented()
	_pads()
	if _city:
		for s: Dictionary in plan.streets: roads.append({"pts": bend(s.pts, 2), "width": s.w, "paved": true})
		_streets()
	else:
		for r: Dictionary in map.roads: _road(r)
	if map.has("lawn"): _lawn(map.lawn)
	_craters()
	for t: Dictionary in map.trenches: _trench(t)

func _trace() -> void:
	for r: Dictionary in ([] if _city else map.roads): roads.append({"pts": bend(r.pts, 2), "width": r.width, "paved": r.paved})
# ---- shared
## Runs a job for each row, on all cores
static func rows(n: int, job: Callable) -> void: WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(job, n, -1, true))
static func joined(list: Array) -> PackedByteArray:
	var o := PackedByteArray()
	for q: PackedByteArray in list: o.append_array(q)
	return o
static func hyp(x: float, y: float) -> float: return sqrt(x * x + y * y)
## A smooth line through points, with one about every `step` metres
static func bend(p: Array, step: float) -> Array:
	var out := []
	for i in p.size() - 1:
		var a: Array = p[maxi(0, i - 1)]; var b: Array = p[i]; var c: Array = p[i + 1]; var d: Array = p[mini(p.size() - 1, i + 2)]; var n := maxi(1, floori(hyp(c[0] - b[0], c[1] - b[1]) / step + 0.5))
		for k in n:
			var t := float(k) / n; var t2 := t * t; var t3 := t2 * t; var q := [0.0, 0.0]
			for e in 2: q[e] = 0.5 * (2 * b[e] + (c[e] - a[e]) * t + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * t2 + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * t3)
			out.append(q)
	out.append(p[p.size() - 1]); return out
## The dots of a grid n wide within r of a point: calls f(its number, how far, offset x, offset z)
static func stamp(x: float, z: float, r: float, n: int, f: Callable) -> void:
	for j in range(maxi(0, floori(z - r + HALF)), mini(n - 1, ceili(z + r + HALF)) + 1):
		for i in range(maxi(0, floori(x - r + HALF)), mini(n - 1, ceili(x + r + HALF)) + 1):
			var dx := i - HALF - x; var dz := j - HALF - z; var d := sqrt(dx * dx + dz * dz)
			if d <= r: f.call(j * n + i, d, dx, dz)
## The nearest approach of a whole line to each dot within r of it: {dot: [how far, which point]}
static func near(pts: Array, r: float, n: int) -> Dictionary:
	var best := {}
	for k in pts.size():
		var x: float = pts[k][0]; var z: float = pts[k][1]
		for j in range(maxi(0, floori(z - r + HALF)), mini(n - 1, ceili(z + r + HALF)) + 1):
			for i in range(maxi(0, floori(x - r + HALF)), mini(n - 1, ceili(x + r + HALF)) + 1):
				var dx := i - HALF - x; var dz := j - HALF - z; var d := sqrt(dx * dx + dz * dz)
				if d > r: continue
				var b: Variant = best.get(j * n + i)
				if b == null or d < b[0]: best[j * n + i] = [d, k]
	return best

# ---- how high the land lies
## The broad shape, which also goes on past the edge of the map
func base(x: float, z: float) -> float:
	if survey: return survey.around(x, z)
	var hills: float = map.hills; var r := sqrt(x * x + z * z); var y := Rand.fbm(x / 620 + 7, z / 620, 3, _seed) * hills + Rand.fbm(x / 130, z / 130 + 3, 2, _seed + 9) * hills * 0.11
	y += Rand.smooth(900, 3200, r) * map.rim * (0.75 + 0.9 * Rand.vnoise(x / 700, z / 700, _seed + 20)) + Rand.smooth(700, 1300, r) * Rand.fbm(x / 340, z / 340, 3, _seed + 30) * hills * 0.6
	return y * (1 - level(x, z)) if _city else y * dip(map.id, x, z)
## 1 where the land is levelled for the city, fading into the hills round it
static func level(x: float, z: float) -> float: return (1 - Rand.smooth(1250, 2300, absf(x))) * (1 - Rand.smooth(1250, 2400, -z)) * (1 - Rand.smooth(1150, 1700, z))
## Where the middle of Kesten lies, seen from the country south of it. The hills sink towards it, so that it shows.
const SEEN := {"lowlands": Vector2(340, -4400), "fields": Vector2(340, -4400), "works": Vector2(0, -2200), "yard": Vector2(0, -2200)}
static func dip(id: String, x: float, z: float) -> float:
	if not SEEN.has(id) or z > -900: return 1.0
	var at: Vector2 = SEEN[id]; var t := (-900 - z) / (-900 - at.y); var side := absf(x - at.x * minf(1, t)); var w := 420 + 700 * minf(1, t)
	return 1 - 0.93 * Rand.smooth(0, 0.35, t) * (1 - Rand.smooth(w, w + 900, side)) * (1 - Rand.smooth(1.7, 2.6, t))
func height(x: float, z: float) -> float:
	var fx := x + HALF; var fz := z + HALF
	if fx < 0 or fz < 0 or fx >= SIZE or fz >= SIZE: return base(x, z)
	var i := int(fx); var j := int(fz); var u := fx - i; var v := fz - j; var o := j * N + i
	return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + N] * (1 - u) + h[o + N + 1] * u) * v
static func _curve(a: float, b: float, c: float, d: float, t: float) -> float: return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))

# ---- a real place
func _measured() -> void:
	var out := []; out.resize(N); var s := survey
	rows(N, func(j: int) -> void:
		var o := PackedFloat32Array(); o.resize(N)
		for i in N: var y := s.h[j * N + i]; o[i] = y + (Rand.vnoise(i / 2.3, j / 2.3, 3) - 0.5) * 0.12 if y > 0.6 else y
		out[j] = o)
	for o: PackedFloat32Array in out: h.append_array(o)
	var a := []; var b := []; a.resize(SIZE); b.resize(SIZE)
	rows(SIZE, func(j: int) -> void:
		var p := PackedByteArray(); var q := PackedByteArray(); p.resize(SIZE * 4); q.resize(SIZE * 4)
		for i in SIZE:
			var k := (j >> 1) * HALF + (i >> 1); var o := i * 4
			p[o] = s.cover[4][k] * 17; p[o + 1] = s.cover[0][k] * 17; p[o + 2] = s.cover[1][k] * 17; p[o + 3] = s.cover[2][k] * 17; q[o] = 255; q[o + 2] = s.cover[3][k] * 17
		a[j] = p; b[j] = q)
	cover = joined(a); growth = joined(b)

# ---- invented country
func _invented() -> void:
	# The broad shape every 8 m, a smooth curve between, and roughness a metre across
	var C := SIZE / 8 + 1; var co := PackedFloat32Array()
	for j in C:
		for i in C: co.append(base(i * 8 - HALF, j * 8 - HALF))
	var out := []; out.resize(N)
	rows(N, func(j: int) -> void:
		var o := PackedFloat32Array(); o.resize(N); var cj := mini(C - 2, j >> 3); var fz := j / 8.0 - cj; var line := PackedFloat32Array(); line.resize(C * 4)
		for k in 4:
			for i in C: line[k * C + i] = co[clampi(cj + k - 1, 0, C - 1) * C + i]
		for i in N:
			var ci := mini(C - 2, i >> 3); var fx := i / 8.0 - ci; var a := maxi(0, ci - 1); var d := mini(C - 1, ci + 2); var r := PackedFloat32Array([0, 0, 0, 0])
			for k in 4: var q := k * C; r[k] = _curve(line[q + a], line[q + ci], line[q + ci + 1], line[q + d], fx)
			o[i] = _curve(r[0], r[1], r[2], r[3], fz) + (Rand.vnoise(i / 5.0, j / 5.0, 3) - 0.5) * 0.22 + (Rand.vnoise(i / 1.7, j / 1.7, 4) - 0.5) * 0.07
		out[j] = o)
	for o: PackedFloat32Array in out: h.append_array(o)
	# What grows on it, field by field, every 2 m
	var a2 := []; var b2 := []; a2.resize(HALF); b2.resize(HALF); var dryness: float = map.dryness
	rows(HALF, func(j2: int) -> void:
		var p := PackedByteArray(); var g := PackedByteArray(); p.resize(SIZE * 4); g.resize(SIZE * 4); var z := j2 * 2.0 - HALF
		for i in range(0, SIZE, 2):
			var x := float(i - HALF); var f := field(x, z); var wood := forest(x, z); var inside := Rand.smooth(3, 7, f.y) * (1 - Rand.smooth(0.05, 0.4, wood)); var patch := Rand.vnoise(x / 26, z / 26, 8)
			var dry := dryness * (0.25 + 0.8 * patch); var mud := Rand.smooth(0.82, 0.97, Rand.vnoise(x / 11, z / 11, 12)) * 0.36; var fur := 0.0; var thick := 0.75 + 0.25 * patch
			match int(f.x):
				0: mud = mud + (0.96 - mud) * inside; fur = inside; thick *= 1 - inside * 0.97 # ploughed
				1: dry = dry + (0.98 - dry) * inside; fur = inside * 0.35; thick *= 1 - inside * 0.35 # stubble
				2: dry = dry + (0.7 - dry) * inside; mud = mud + (0.22 - mud) * inside # grazed
				3: dry = dry + (0.06 - dry) * inside # green
			for o: int in [i * 4, i * 4 + 4]:
				p[o + 1] = int(mud * 255); p[o + 2] = int(dry * 255); p[o + 3] = int(wood * 255); g[o] = 255; g[o + 1] = int(fur * 255); g[o + 2] = int(clampf(thick * (1 - wood * 0.75), 0, 1) * 255)
		p.append_array(p.duplicate()); g.append_array(g.duplicate()); a2[j2] = p; b2[j2] = g)
	cover = joined(a2); growth = joined(b2)
## Which kind of field a point lies in, 0 to 4, and how far it is from the edge of it
func field(x: float, z: float) -> Vector2:
	var wx := x + Rand.fbm(x / 260, z / 260, 2, 5) * 24; var wz := z + Rand.fbm(x / 260 + 9, z / 260, 2, 6) * 24; var c := cos(TURN); var s := sin(TURN); var a := wx * c + wz * s; var b := -wx * s + wz * c
	var j := floorf(b / FIELD.y); var a2 := a + Rand.hash2(j, 3, _seed) * FIELD.x; var i := floorf(a2 / FIELD.x); var fa := a2 - i * FIELD.x; var fb := b - j * FIELD.y
	return Vector2(floorf(Rand.hash2(i, j, _seed + 77) * 5), minf(minf(fa, FIELD.x - fa), minf(fb, FIELD.y - fb)))
## 0 in the open, 1 in a wood
func forest(x: float, z: float) -> float:
	if _city: return 0.0
	var n := Rand.vnoise(x / 210, z / 210, _seed + 50) * 0.7 + Rand.vnoise(x / 70, z / 70, _seed + 51) * 0.3; var want: float = map.forest * 0.75 + Rand.smooth(450, 1300, sqrt(x * x + z * z)) * 0.32
	return Rand.smooth(1 - want + 0.02, 1 - want + 0.1, n)

# ---- what people did to it
## Level ground under buildings and yards
func _pads() -> void:
	var list: Array = map.flats.duplicate()
	if not survey:
		for b: Dictionary in map.buildings:
			if b.kind != "tower": list.append({"x": b.x, "z": b.z, "r": hyp(b.get("w", 11.0), b.get("d", 9.0)) * 0.62 + 3})
	for p: Dictionary in list:
		var x: float = p.x; var z: float = p.z; var r: float = p.r; var y := height(x, z); var R := r * 1.6 + 6; var gravel: bool = p.get("gravel", false)
		stamp(x, z, R, N, func(i: int, d: float, _a: float, _b: float) -> void: h[i] = lerpf(h[i], y, 1 - Rand.smooth(r, R, d)))
		stamp(x, z, R, SIZE, func(i: int, d: float, dx: float, dz: float) -> void:
			var n := Rand.vnoise((dx + x) / 7, (dz + z) / 7, 31); var k := 1 - Rand.smooth(r * 0.85, r * 1.1 + 2, d + (n - 0.5) * r * 0.35); var o := i * 4
			cover[o + 3] = int(cover[o + 3] * (1 - k)); growth[o + 1] = int(growth[o + 1] * (1 - k))
			if gravel: cover[o] = int(maxf(cover[o], k * (110 + 90 * n))); cover[o + 1] = int(maxf(cover[o + 1], k * 170 * n)); growth[o + 2] = int(growth[o + 2] * (1 - k * 0.95))
			else: cover[o + 1] = int(maxf(cover[o + 1], k * 210 * n)); growth[o + 2] = int(growth[o + 2] * (1 - k * 0.6)))
## Cut to an even slope and pressed into the land, with ruts when it is dirt
func _road(r: Dictionary) -> void:
	var pts := bend(r.pts, 2); var hs := PackedFloat64Array(); var paved: bool = r.paved; var W: float = r.width / 2.0; var R := W + (4 if survey else 7)
	for p: Array in pts: hs.append(height(p[0], p[1]))
	for k in 30:
		var was := hs.duplicate(); var e := hs.size() - 1
		for i in hs.size(): hs[i] = (was[maxi(0, i - 1)] + was[i] * 2 + was[mini(e, i + 1)]) / 4
	roads.append({"pts": pts, "width": r.width, "paved": paved}); var best := near(pts, R, N)
	for i: int in best:
		var d: float = best[i][0]; var q := (d - W * 0.48) / 0.42; h[i] = lerpf(h[i], hs[best[i][1]] + 0.1 + (0.0 if paved else -0.1 * exp(-q * q)), 1 - Rand.smooth(W + 0.3, R, d))
	for p: Array in pts:
		stamp(p[0], p[1], W + 3, SIZE, func(i: int, d: float, _a: float, _b: float) -> void:
			var e := d + (Rand.vnoise((i % SIZE) / 3.0, (i / SIZE) / 3.0, 41) - 0.5) * (0.7 if paved else 2.2); var k := 1 - Rand.smooth(W - 0.5, W + (0.3 if paved else 1.2), e); var o := i * 4
			if paved: growth[o + 3] = int(maxf(growth[o + 3], k * 255)); cover[o + 1] = int(maxf(cover[o + 1], (1 - Rand.smooth(W, W + 2.4, e)) * 215))
			else: cover[o] = int(maxf(cover[o], k * 255))
			cover[o + 3] = int(cover[o + 3] * (1 - k)); growth[o + 2] = int(growth[o + 2] * (1 - (1 - Rand.smooth(W - 0.3, W + 1.8, e)) * 0.98)); growth[o + 1] = int(growth[o + 1] * (1 - k)))
const LAWN := 38 ## a paving value too faint to show as paving marks mown grass
func _lawn(l: Dictionary) -> void:
	var r: float = l.r
	stamp(l.x, l.z, r, SIZE, func(i: int, d: float, _a: float, _b: float) -> void:
		var k := 1 - Rand.smooth(r - 5, r, d); var o := i * 4
		if k < 0.5: return
		growth[o + 1] = int(growth[o + 1] * (1 - k))
		if growth[o + 3] < LAWN: growth[o + 2] = 255; growth[o + 3] = LAWN; cover[o] = int(cover[o] * (1 - k * 0.9)); cover[o + 1] = int(cover[o + 1] * (1 - k * 0.9))
		cover[o + 2] = int(cover[o + 2] * (1 - k)))
## Metres from a point to the edge of the nearest road
func road_away(x: float, z: float) -> float:
	var b := 1e9
	if _city:
		for s: Dictionary in plan.streets:
			var P: Array = s.pts
			for i in range(1, P.size()): b = minf(b, Geometry2D.get_closest_point_to_segment(Vector2(x, z), Vector2(P[i - 1][0], P[i - 1][1]), Vector2(P[i][0], P[i][1])).distance_to(Vector2(x, z)) - s.w / 2.0)
		for q: Dictionary in plan.heads: b = minf(b, hyp(q.x - x, q.z - z) - q.r)
		return b
	for r: Dictionary in roads:
		for i in range(0, r.pts.size(), 2): b = minf(b, hyp(r.pts[i][0] - x, r.pts[i][1] - z) - r.width / 2.0)
	return b
func _open(x: float, z: float) -> bool:
	for b: Dictionary in plan.feet:
		if hyp(b.x - x, b.z - z) > 110: continue
		for f: Dictionary in b.on:
			var u: float = x - f.x; var v: float = z - f.z; var c := cos(f.yaw); var s := sin(f.yaw)
			if absf(u * c - v * s) < f.w / 2.0 + 7 and absf(u * s + v * c) < f.d / 2.0 + 7: return false
	return true
func _craters() -> void:
	var rand := Rand.Rng.new(_seed + 5)
	for c: Dictionary in map.craters:
		for k in int(c.n):
			var a := rand.next() * 6.283; var q: float = sqrt(rand.next()) * c.r; var x: float = c.x + cos(a) * q; var z: float = c.z + sin(a) * q
			if map.buildings.any(func(b: Dictionary) -> bool: return hyp(b.x - x, b.z - z) < 13) or road_away(x, z) < 6 or (_city and not _open(x, z)): continue
			crater(x, z, 1.4 + rand.next() ** 2 * 3.6)
func crater(x: float, z: float, r: float) -> void:
	stamp(x, z, r * 2.2, N, func(i: int, d: float, _a: float, _b: float) -> void: var t := d / r; h[i] += -r * 0.36 * (1 - t * t) + r * 0.09 * t if t < 1 else r * 0.09 * exp(-((t - 1) * 2.6)))
	stamp(x, z, r * 2.6, SIZE, func(i: int, d: float, _a: float, _b: float) -> void:
		var k := 1 - Rand.smooth(0.9, 2.5, d / r + Rand.vnoise((i % SIZE) / 1.5, float(i) / SIZE / 1.5, 9) * 0.8); var o := i * 4
		cover[o + 1] = int(maxf(cover[o + 1], k * 255)); growth[o + 2] = int(growth[o + 2] * (1 - k)); growth[o + 1] = int(growth[o + 1] * (1 - k)))
func _trench(t: Dictionary) -> void:
	var pts := bend(t.pts, 0.5); var best := near(pts, 5, N)
	for i: int in best: var d: float = best[i][0]; var q := (d - 2.2) / 0.9; h[i] += -1.75 * (1 - Rand.smooth(0.75, 1.7, d)) + 0.25 * Rand.smooth(0.9, 1.7, d) if d < 1.7 else 0.5 * exp(-q * q)
	for p: Array in pts:
		stamp(p[0], p[1], 5, SIZE, func(i: int, d: float, _a: float, _b: float) -> void:
			var k := 1 - Rand.smooth(2.6, 4.8, d + Rand.vnoise((i % SIZE) / 2.0, float(i) / SIZE / 2.0, 5) * 1.4); var o := i * 4
			cover[o + 1] = int(maxf(cover[o + 1], k * 255)); growth[o + 2] = int(growth[o + 2] * (1 - k)); cover[o + 3] = int(cover[o + 3] * (1 - k)))

# ---- the city: level streets, kerbs, the river cut, and what the ground is painted from
const RIM := 10.5
const FAR := 20000
var _grid: PackedStringArray
func quarter(x: float, z: float) -> String:
	var i := floori((x + 1020) / 8 + 0.5); var j := floori((z + 1020) / 8 + 0.5)
	return "" if i < 0 or j < 0 or i > 255 or j > 255 or _grid[j][i] == "." else _grid[j][i]
## Every metre within R of a line: calls f(its number, how far, offset to the left or right, metres along, which stretch, how far into it)
static func along(p: Array, R: float, f: Callable) -> void:
	var at := 0.0
	for i in range(1, p.size()):
		var ax: float = p[i - 1][0]; var az: float = p[i - 1][1]; var bx: float = p[i][0]; var bz: float = p[i][1]; var u := bx - ax; var v := bz - az; var l := sqrt(u * u + v * v)
		if l == 0.0: l = 1e-6
		for j in range(maxi(0, ceili(minf(az, bz) - R + HALF)), mini(SIZE - 1, floori(maxf(az, bz) + R + HALF)) + 1):
			var z := j - HALF - az
			for k in range(maxi(0, ceili(minf(ax, bx) - R + HALF)), mini(SIZE - 1, floori(maxf(ax, bx) + R + HALF)) + 1):
				var x := k - HALF - ax; var off := (x * v - z * u) / l
				if absf(off) > R: continue
				var t := clampf((x * u + z * v) / (l * l), 0, 1); var dx := x - u * t; var dz := z - v * t; var d := sqrt(dx * dx + dz * dz)
				if d <= R: f.call(j * SIZE + k, d, off, at + t * l, i, t)
		at += l
static func area(p: Array, f: Callable) -> void:
	var lo := 1e9; var hi := -1e9
	for q: Array in p: lo = minf(lo, q[1]); hi = maxf(hi, q[1])
	for z in range(maxi(-HALF, floori(lo)), floori(minf(HALF - 1, hi)) + 1):
		var c := []; var j := p.size() - 1
		for i in p.size():
			if (p[i][1] > z) != (p[j][1] > z): c.append((p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])
			j = i
		c.sort()
		for i in range(0, c.size() - 1, 2):
			for x in range(maxi(-HALF, ceili(c[i])), floori(minf(HALF - 1, c[i + 1])) + 1): f.call((z + HALF) * SIZE + x + HALF)
static func _u8(v: float) -> int: return clampi(floori(v + 0.5), 0, 255)
## Every street traced onto the ground: how far each metre is from the kerbs, whose it is, and what the plots are used for. It takes a minute and only depends on the plan, so it is kept in baked/city/traced.res until the plan or this file changes.
func _traced() -> Dictionary:
	const AT := "res://baked/city/traced.res"; var key := FileAccess.get_md5("res://maps/city.json") + FileAccess.get_md5("res://maps/ground.gd")
	if ResourceLoader.exists(AT):
		var was: Models = load(AT)
		if was.all.key == key: return was.all
	var M := SIZE * SIZE; lines.resize(M * 4); var S: Array = plan.streets
	var d1 := PackedInt32Array(); var d2 := PackedInt32Array(); var id := PackedInt32Array(); for a: PackedInt32Array in [d1, d2, id]: a.resize(M)
	d1.fill(FAR); d2.fill(FAR); id.fill(-1)
	# Centimetres to the nearest kerb and to the second nearest, and whose it is
	for k in S.size():
		var s: Dictionary = S[k]; var half: float = s.w / 2.0; var lined: bool = s.w > 5.6; var meets: Array = s.meets
		along(s.pts, half + RIM, func(o: int, d: float, off: float, u: float, _i: int, _t: float) -> void:
			var e := floori((d - half) * 100 + 0.5)
			if id[o] != k:
				if e >= d1[o]:
					if e < d2[o]: d2[o] = e
					return
				d2[o] = d1[o]; id[o] = k
			elif e >= d1[o]: return
			d1[o] = e; var q := o * 4
			if e > 150: lines[q + 1] = 255; lines[q + 3] = 0; return
			var j := 25.0 if lined else 0.0
			for m: Array in meets: j = minf(j, absf(u - m[0]) - m[1])
			lines[q + 1] = _u8(128 + off * 8); lines[q + 2] = int(absf(fmod(u / 7.5, 1.0) - 0.5) * 510); lines[q + 3] = _u8(j * 10))
	for c: Dictionary in plan.heads:
		var r: float = c.r
		along([[c.x, c.z], [c.x + 0.01, c.z]], r + RIM, func(o: int, d: float, _off: float, _u: float, _i: int, _t: float) -> void:
			var e := floori((d - r) * 100 + 0.5)
			if e < d1[o]: d1[o] = e; id[o] = maxi(id[o], 0); lines[o * 4 + 1] = 255; lines[o * 4 + 3] = 0)
	var use := PackedByteArray(); use.resize(M) # 1 square, 2 yard, 3 lawn
	for q: Array in [["lawns", 3], ["parks", 3], ["squares", 1]]:
		for p: Array in plan[q[0]]: area(p, func(o: int) -> void: use[o] = q[1])
	for p: Array in plan.sidings: along(p, 3.2, func(o: int, _d: float, _f: float, _u: float, _i: int, _t: float) -> void: use[o] = 2)
	var bank := PackedFloat32Array(); bank.resize(SIZE * 520); bank.fill(99); var top := (HALF - 160) * SIZE; var wide: Array = plan.river.wide
	along(plan.river.line, 78, func(o: int, d: float, _f: float, _u: float, i: int, t: float) -> void:
		var b := o - top
		if b >= 0 and b < bank.size(): bank[b] = minf(bank[b], d - (wide[i - 1] + (wide[i] - wide[i - 1]) * t) / 2.0))
	var made := Models.new(); made.all = {"key": key, "lines": lines, "d1": d1, "d2": d2, "id": id, "use": use, "bank": bank}; ResourceSaver.save(made, AT, ResourceSaver.FLAG_COMPRESS); return made.all
func _streets() -> void:
	_grid = PackedStringArray(plan.quarters); paving.resize(SIZE * SIZE * 4); var S: Array = plan.streets; var was := _traced(); lines = was.lines; var d1: PackedInt32Array = was.d1; var d2: PackedInt32Array = was.d2; var id: PackedInt32Array = was.id; var use: PackedByteArray = was.use; var bank: PackedFloat32Array = was.bank; var top := (HALF - 160) * SIZE
	var out := []; out.resize(SIZE); var bed: float = plan.river.bed; var walks := PackedFloat32Array()
	for s: Dictionary in S: walks.append(s.walk)
	rows(SIZE, func(j: int) -> void:
		var H := h.slice(j * N, j * N + N); var A := j * SIZE * 4; var B := A + SIZE * 4; var ln := lines.slice(A, B); var pv := paving.slice(A, B); var cv := cover.slice(A, B); var gr := growth.slice(A, B); var z := float(j - HALF)
		for i in SIZE:
			var o := j * SIZE + i; var q := i * 4; var x := float(i - HALF); var b := o - top; var wet := bank[b] if b >= 0 and b < bank.size() else 99.0; var d := d1[o] / 100.0
			if d > 0 and d < 4 and d2[o] < 400 and d2[o] > 0: var u := 4 - d; var v := 4 - d2[o] / 100.0; d = minf(d, 4 - sqrt(u * u + v * v)) # rounded corners
			var walk := 0.0 if id[o] < 0 else walks[id[o]]; ln[q] = _u8(128 + clampf(d, -RIM, RIM) * 12)
			if id[o] < 0: ln[q + 1] = 255
			H[i] = -0.2 + (bed + 0.5 * Rand.vnoise(x / 9, z / 6, 71) + 0.2) * Rand.smooth(-0.2, -1.6, wet) if wet < -0.2 else KERB * Rand.smooth(-0.9, 0.9, d) # spread out: a sharper step would show the 1 m grid as a wobble
			var c := use[o]; var kind := quarter(x, z)
			if not c and kind == "": # strips along wide streets belong to the houses beside them
				for n: Vector2 in [Vector2(14, 0), Vector2(-14, 0), Vector2(0, 14), Vector2(0, -14)]:
					kind = quarter(x + n.x, z + n.y)
					if kind != "": break
			if wet > 34 and d > walk + 2 and kind == "" and not c: continue # open country keeps its own ground
			var pave := clampf((walk - d) / 3.0 + 0.5, 0, 1) if d > -2 else 0.0; var off := int(255 * (1 - pave))
			if pave > 0: pv[q] = int(255 * pave) # soft, so that the edge does not follow the 1 m grid
			if d > 0 and pave < 1 and wet > 0:
				if c == 1: pv[q] = 255
				elif c == 3 or (not c and wet < 34) or kind in ["h", "v", "a"]: pv[q + 2] = off
				elif c == 2 or kind == "s": pv[q + 1] = off
				elif kind != "": pv[q + (2 if (Rand.vnoise(x / 13, z / 13, 19) > 0.62 if kind == "o" else d > 17) else 3)] = off
			var river := wet < 0; var hard := d < 0.2 or pv[q] + pv[q + 1] + pv[q + 3] > 127; var lawn := not hard and not river
			cv[q] = 0; cv[q + 1] = 200 if river else 0; cv[q + 2] = 60 if lawn else 0; cv[q + 3] = 0; gr[q + 1] = 0; gr[q + 2] = 255 if lawn else 0; gr[q + 3] = 0 if river else 255 if hard else LAWN
		out[j] = [H, ln, pv, cv, gr])
	h = PackedFloat32Array()
	for o: Array in out: h.append_array(o[0])
	h.append_array(h.slice((SIZE - 1) * N)); lines = joined(out.map(func(o: Array) -> PackedByteArray: return o[1])); paving = joined(out.map(func(o: Array) -> PackedByteArray: return o[2])); cover = joined(out.map(func(o: Array) -> PackedByteArray: return o[3])); growth = joined(out.map(func(o: Array) -> PackedByteArray: return o[4]))
	for p: Dictionary in plan.patches: _patch(p)
	# Drives and paths that belong to one of the modelled houses: nothing grows through them
	for r: Dictionary in plan.drives:
		_turned(r, 0.45, func(o: int, inside: float) -> void:
			if inside >= 0: cover[o * 4 + 2] = 0; growth[o * 4 + 2] = 0; growth[o * 4 + 3] = 255)
	for j in N: h[j * N + SIZE] = h[j * N + SIZE - 1]
## Every metre in and round a turned box: calls f(its number, metres inside its edge)
static func _turned(p: Dictionary, more: float, f: Callable) -> void:
	var c := cos(p.yaw); var s := sin(p.yaw); var hw: float = p.w / 2.0 + more; var hd: float = p.d / 2.0 + more; var X := absf(c) * hw + absf(s) * hd + 2; var Z := absf(s) * hw + absf(c) * hd + 2
	for z in range(maxi(-HALF, floori(p.z - Z)), floori(minf(HALF - 1, p.z + Z)) + 1):
		for x in range(maxi(-HALF, floori(p.x - X)), floori(minf(HALF - 1, p.x + X)) + 1): var a: float = x - p.x; var b: float = z - p.z; f.call((z + HALF) * SIZE + x + HALF, minf(hw - absf(a * c - b * s), hd - absf(a * s + b * c)))
## Which of the four pavings make up each kind of ground between the houses
const MIX := {"path": [0], "square": [0], "lot": [1], "bed": [0, 3], "sand": [1, 3], "court": [0, 1]}
func _patch(p: Dictionary) -> void:
	var on: Array = MIX[p.kind]
	var lay := func(o: int, inside: float) -> void:
		var q := o * 4
		if inside < -1.5 or lines[q] <= 128 or h[(o / SIZE) * N + o % SIZE] < 0: return
		var v := clampf(0.5 + inside / 3, 0, 1) * 255
		for c in 4: paving[q + c] = int(maxf(paving[q + c], v) if c in on else minf(paving[q + c], 255 - v))
		if inside > -0.7: cover[q + 2] = 0; growth[q + 2] = 0
		if inside > 0: growth[q + 3] = 255
	if p.has("line"): along(p.line, p.r + 1.5, func(o: int, d: float, _f: float, _u: float, _i: int, _t: float) -> void: lay.call(o, p.r - d))
	else: _turned(p, 0, lay)

# ---- the land past the edge
## Hills out to 7 km, sunk a little where the map itself lies. Finer near by.
func horizon() -> Array:
	return _country() if survey else _hills()
func _hills() -> Array:
	const n := 200; const R := 7000.0; var line := PackedFloat64Array()
	for k in n + 1: var s := k / float(n) * 2 - 1; line.append(signf(s) * absf(s) ** 1.7 * R)
	var ps := []; var ns := []; ps.resize(n + 1); ns.resize(n + 1)
	rows(n + 1, func(j: int) -> void:
		var P := PackedVector3Array(); var Q := PackedVector3Array(); var z := line[j]; const e := 20.0
		for i in n + 1: var x := line[i]; P.append(Vector3(x, base(x, z) - 9 * Rand.smooth(1024, 960, maxf(absf(x), absf(z))), z)); Q.append(Vector3(base(x - e, z) - base(x + e, z), 2 * e, base(x, z - e) - base(x, z + e)).normalized())
		ps[j] = P; ns[j] = Q)
	var p := PackedVector3Array(); var nor := PackedVector3Array(); var ix := PackedInt32Array()
	for j in n + 1: p.append_array(ps[j]); nor.append_array(ns[j])
	for j in n:
		for i in n:
			if maxf(maxf(absf(line[i]), absf(line[i + 1])), maxf(absf(line[j]), absf(line[j + 1]))) < 930: continue
			var o := j * (n + 1) + i; ix.append_array([o, o + 1, o + n + 1, o + 1, o + n + 2, o + n + 1])
	return _mesh(p, nor, PackedVector2Array(), ix)
## The real country, wearing the wide photo: a ring that starts exactly on the edge of the map, at the same heights
func _country() -> Array:
	var line := PackedFloat64Array(); const R := Survey.REACH; var p := PackedVector3Array(); var uv := PackedVector2Array(); var ix := PackedInt32Array()
	for k in 130: line.append(-R + (R - HALF) * k / 130.0)
	for k in 129: line.append(-HALF + k * 16)
	for k in range(1, 131): line.append(HALF + (R - HALF) * k / 130.0)
	var n := line.size(); const E := HALF - 0.01
	for z in line:
		for x in line: p.append(Vector3(x, survey.around(x, z) if maxf(absf(x), absf(z)) > HALF else height(clampf(x, -HALF, E), clampf(z, -HALF, E)), z)); uv.append(Vector2((x / R + 1) / 2, (z / R + 1) / 2))
	for j in n - 1:
		for i in n - 1:
			if line[i] >= -HALF and line[i + 1] <= HALF and line[j] >= -HALF and line[j + 1] <= HALF: continue
			var o := j * n + i; ix.append_array([o, o + 1, o + n, o + 1, o + n + 1, o + n])
	var nor := PackedVector3Array(); nor.resize(p.size())
	for k in range(0, ix.size(), 3):
		var a := p[ix[k]]; var q := (p[ix[k + 2]] - a).cross(p[ix[k + 1]] - a)
		for e in 3: nor[ix[k + e]] += q
	for k in nor.size(): nor[k] = nor[k].normalized() if nor[k] != Vector3.ZERO else Vector3.UP
	return _mesh(p, nor, uv, ix)
static func _mesh(p: PackedVector3Array, n: PackedVector3Array, uv: PackedVector2Array, ix: PackedInt32Array) -> Array:
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = n; a[Mesh.ARRAY_INDEX] = ix
	if uv.size(): a[Mesh.ARRAY_TEX_UV] = uv
	return a

## A real place as it was measured: heights every metre, the country round it every 28 m, trees, and what covers the ground every 2 m
class Survey:
	const REACH := 7168.0
	const G := 512
	var h: PackedFloat32Array; var wide: PackedFloat32Array; var trees: PackedFloat32Array
	var cover: Array[PackedByteArray] = [] # bare ground, dry grass, woodland floor, grass, rock: 0 to 15
	func _init(id: String) -> void:
		var b := FileAccess.get_file_as_bytes("res://maps/%s.survey.gz" % id).decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP); var nt := b.decode_s32(4); var np := b.decode_s32(8); var out := []; out.resize(N)
		MapGround.rows(N, func(j: int) -> void:
			var o := PackedFloat32Array(); o.resize(N); var p := 0; var at := 16 + j * N * 2
			for i in N: p += b.decode_s16(at + i * 2); o[i] = p / 25.0
			out[j] = o)
		for o: PackedFloat32Array in out: h.append_array(o)
		var at := 16 + N * N * 2
		for i in G * G: wide.append(b.decode_s16(at + i * 2) / 10.0)
		at += G * G * 2
		for i in nt * 3: trees.append(b.decode_s16(at + i * 2) / (100.0 if i % 3 == 2 else 20.0))
		at += (nt + np) * 6
		for k in 5: cover.append(b.slice(at + k * HALF * HALF, at + (k + 1) * HALF * HALF))
	func around(x: float, z: float) -> float:
		var a := clampf((x + REACH) / (2 * REACH) * G - 0.5, 0, G - 1.001); var b := clampf((z + REACH) / (2 * REACH) * G - 0.5, 0, G - 1.001); var i := int(a); var j := int(b); var u := a - i; var v := b - j; var o := j * G + i
		return (wide[o] * (1 - u) + wide[o + 1] * u) * (1 - v) + (wide[o + G] * (1 - u) + wide[o + G + 1] * u) * v
