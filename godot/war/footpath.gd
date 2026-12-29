class_name Footpath
## Finding a way on foot round houses, walls and wrecks, for people whose straight line has run into something.
const C := 0.8
const SPAN := 46
const N := SPAN * 2 + 1
const DP: Array[int] = [-1, -1, -1, 0, 0, 1, 1, 1]
const DQ: Array[int] = [-1, 0, 1, -1, 1, -1, 0, 1]

## Whether a ball touches a box: Colliders.sphere_box without working out where and how deep
static func touches(b: Colliders.Box, x: float, y: float, z: float, r: float) -> bool:
	var c := b.c; var dx := x - c[0]; var dy := y - c[1]; var dz := z - c[2]; var R := r + b.r
	if dx * dx + dy * dy + dz * dz > R * R: return false
	var m := b.m; var h := b.h; var e := absf(dx * m[0] + dy * m[1] + dz * m[2]) - h[0]; var f := absf(dx * m[3] + dy * m[4] + dz * m[5]) - h[1]; var g := absf(dx * m[6] + dy * m[7] + dz * m[8]) - h[2]
	return (e * e if e > 0 else 0.0) + (f * f if f > 0 else 0.0) + (g * g if g > 0 else 0.0) < r * r

const TILE := 4 ## cells
const ACROSS := N / TILE + 1
const DK: Array[int] = [-N - 1, -1, N - 1, -N, N, 1 - N, 1, N + 1]
const DC: Array[float] = [1.414, 1.0, 1.414, 1.0, 1.0, 1.414, 1.0, 1.414]

## The ground round one walker, in tiles of a few cells. Each tile gathers what stands on or beside it the first time somebody asks, so that a cell only has to look at a handful of things.
class Yard:
	var grid: Colliders; var ground: Callable; var ax: float; var az: float; var tiles: Array = []
	func _init(g: Colliders, f: Callable, x: float, z: float) -> void: grid = g; ground = f; ax = x; az = z; tiles.resize(ACROSS * ACROSS)
	func gather(t: int) -> Array:
		var l: Array = []; var x0 := ax + (t % ACROSS * TILE - 0.5 - SPAN) * C - 0.43; var z0 := az + (t / ACROSS * TILE - 0.5 - SPAN) * C - 0.43; var x1 := x0 + TILE * C + 0.86; var z1 := z0 + TILE * C + 0.86; var S := Colliders.S
		for i in range(floori(x0 / S), floori(x1 / S) + 1):
			for j in range(floori(z0 / S), floori(z1 / S) + 1):
				var q: Variant = grid.g.get((i + 512) * 2048 + j + 512)
				if q == null: continue
				for b: Colliders.Box in q:
					var x := b.c[0]; var z := b.c[2]; var r := b.r
					if x + r < x0 or x - r > x1 or z + r < z0 or z - r > z1 or b.what == "wire": continue
					var m := b.m; var h := b.h; var ex := absf(m[0]) * h[0] + absf(m[3]) * h[1] + absf(m[6]) * h[2]; var ez := absf(m[2]) * h[0] + absf(m[5]) * h[1] + absf(m[8]) * h[2]
					if x + ex < x0 or x - ex > x1 or z + ez < z0 or z - ez > z1 or l.has(b): continue
					l.append(b)
		tiles[t] = l; return l
	## Whether a man standing here would be inside something
	func solid(x: float, z: float) -> bool:
		var t := floori((z - az) / C + SPAN + 0.5) / TILE * ACROSS + floori((x - ax) / C + SPAN + 0.5) / TILE; var l: Variant = tiles[t]
		if l == null: l = gather(t)
		if l.is_empty(): return false
		var y: float = ground.call(x, z) + 0.8
		for b: Colliders.Box in l:
			if Footpath.touches(b, x, y, z, 0.42): return true
		return false
	func clear(x: float, z: float, tx: float, tz: float) -> bool:
		var n := ceili(sqrt((tx - x) * (tx - x) + (tz - z) * (tz - z)) / 0.5)
		for k in range(1, n):
			if solid(x + (tx - x) * k / n, z + (tz - z) * k / n): return false
		return true

## Corners to walk by from a to b, or as near to b as can be got within about 35 metres. Empty when there is nothing better than where he stands.
static func footpath(grid: Colliders, ground: Callable, a: PackedFloat64Array, b: PackedFloat64Array, most := 2600) -> Array[PackedFloat64Array]:
	var start := SPAN * N + SPAN; var ax := a[0]; var az := a[1]; var bx := b[0]; var bz := b[1]; var yard := Yard.new(grid, ground, ax, az)
	var shut := PackedByteArray(); shut.resize(N * N); shut[start] = 2; var cost := PackedFloat32Array(); cost.resize(N * N); cost.fill(1e9); var from := PackedInt32Array(); from.resize(N * N); from.fill(-1)
	# Buckets by whole cells of distance, last in first out: `top` is the newest entry of each, `below` the one under it
	var top := PackedInt32Array(); var item := PackedInt32Array(); var below := PackedInt32Array()
	var dx := ax - bx; var dz := az - bz; var near := sqrt(dx * dx + dz * dz) / C; var best := start; var seen := 0; cost[start] = 0
	var o := floori(near * 2 + 0.5); top.resize(o + 1); top.fill(-1); top[o] = 0; item.append(start); below.append(-1); var r := 0
	while r < top.size() and seen < most:
		while top[r] >= 0 and seen < most:
			var e := top[r]; top[r] = below[e]; var i := item[e]; var u := i % N; var v := i / N; dx = ax + (u - SPAN) * C - bx; dz = az + (v - SPAN) * C - bz; var d := sqrt(dx * dx + dz * dz) / C; var ci := cost[i]
			if floori((ci + d) * 2 + 0.5) < r: continue
			seen += 1
			if d < near:
				near = d; best = i
				if d < 1: seen = most; break
			var edge := u == 0 or v == 0 or u == N - 1 or v == N - 1
			for n in 8:
				# Cheap questions first: a square that would not get any closer need not be looked at
				var c := ci + DC[n]; var k := i + DK[n]
				if edge and (u + DP[n] < 0 or v + DQ[n] < 0 or u + DP[n] >= N or v + DQ[n] >= N): continue
				if shut[k] == 1 or not c < cost[k] - 1e-4: continue
				var p := DP[n]; var q := DQ[n]; var x := ax + (u + p - SPAN) * C; var z := az + (v + q - SPAN) * C
				if shut[k] == 0:
					shut[k] = 1 if yard.solid(x, z) else 2
					if shut[k] == 1: continue
				if p and q:
					var g := i + p; var h := i + q * N
					if shut[g] == 0: shut[g] = 1 if yard.solid(x, az + (v - SPAN) * C) else 2
					if shut[g] != 2: continue
					if shut[h] == 0: shut[h] = 1 if yard.solid(ax + (u - SPAN) * C, z) else 2
					if shut[h] != 2: continue
				cost[k] = c; from[k] = i; dx = x - bx; dz = z - bz
				o = floori(maxf(c + sqrt(dx * dx + dz * dz) / C, r / 2.0) * 2 + 0.5); var was := top.size()
				if o >= was:
					top.resize(o + 1)
					for w in range(was, o + 1): top[w] = -1
				below.append(top[o]); top[o] = item.size(); item.append(k)
		r += 1
	var out: Array[PackedFloat64Array] = []
	if best == start: return out
	var cells := PackedInt32Array(); var at := best
	while at >= 0: cells.append(at); at = from[at]
	cells.reverse()
	# Straighten it: skip every corner that can be seen past
	var i := 0; var last := cells.size() - 1
	while i < last:
		var j := mini(last, i + 24)
		while j > i + 1 and not yard.clear(_x(cells[i], ax), _z(cells[i], az), _x(cells[j], ax), _z(cells[j], az)): j = maxi(i + 1, j - 3)
		out.append(PackedFloat64Array([_x(cells[j], ax), _z(cells[j], az)])); i = j
	return out
static func _x(i: int, ax: float) -> float: return ax + (i % N - SPAN) * C
static func _z(i: int, az: float) -> float: return az + (i / N - SPAN) * C
