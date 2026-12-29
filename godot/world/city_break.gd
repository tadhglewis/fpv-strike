class_name CityBreaks
## How the modelled houses break.
## A house keeps its own list of blasts in a small table on the card, and the shader leaves out whatever lies inside one, so a hole has the same ragged edge in every version of the house and in its shadow. What shows through the hole (the thickness of the walls, floors, rooms, roof timbers) is only built once a house has been hit.

const SLOTS := 256
const COLS := 32
const HOLES := 27
## Row that things burnt out all over share, and row for those that only lost their windows
const BURNT := 255
const GLASSLESS := 254
const WHOLE := 999.0
const WALL := 0.32
const SLAB := 0.26
const PAINT := [0xd9cfb8, 0xc3cdbd, 0xd4b9a2, 0xb9c4cc, 0xddd8cc, 0xc9b07f]
const BRICK := [0x8d5a47, 0x9a6650, 0x7f5344]
const WOOD := 0x8a6846
const CARS := ["hatch", "estate"]
const POLES := ["street-lamp", "sign"]
const FIXED := ["manhole", "drain", "grate"]

## One wall of a house: where it starts, how wide, and its openings as [from, to, bottom, top]
class Face:
	var x: float; var z: float; var yaw: float; var w: float; var y0: float; var c: float; var s: float; var holes: Array
	func _init(q: Dictionary) -> void: x = q.x; z = q.z; yaw = q.yaw; w = q.w; y0 = q.y0; c = cos(yaw); s = sin(yaw); holes = q.holes
	func at(u: float, y: float, n: float) -> Vector3: return Vector3(x + u * c + n * s, y, z - u * s + n * c)
	static func plain(px: float, pz: float, a: float, width: float, h := []) -> Face: return Face.new({"x": px, "z": pz, "yaw": a, "w": width, "y0": 0.0, "holes": h})
## What has to be known of a house to break it. Its front stands on z = 0 and it reaches back to -d; y is up from the pavement.
class Body:
	var w: float; var d: float; var floors: Array; var eave: float; var roof: String; var rise: float; var faces: Array[Face] = []
	func _init(q: Dictionary) -> void:
		w = q.w; d = q.d; floors = q.floors; eave = q.eave; roof = q.roof; rise = q.rise
		for f in q.faces: faces.append(Face.new(f))
## One house that can be broken
class Target:
	var id: int; var body: Body; var frame: CityMesh.Frame; var seed_: int; var tile: int; var boxes: Array; var house: Variant
	## From the world into the house
	func into(p: PackedFloat64Array) -> PackedFloat64Array: var x := p[0] - frame.x; var z := p[2] - frame.z; return PackedFloat64Array([frame.c * x - frame.s * z, p[1] - frame.y, frame.s * x + frame.c * z])
	func xf() -> Transform3D: return Transform3D(Basis(Vector3(frame.c, 0, -frame.s), Vector3.UP, Vector3(frame.s, 0, frame.c)), Vector3(frame.x, frame.y, frame.z))
class Broken:
	var t: Target; var slot: int; var holes: Array = []; var cut := WHOLE; var mesh: Node3D; var boxes: Array = []; var hurt := false; var dirty := false; var work: Array = []
class Falling:
	var b: Broken; var wait: float; var t := 0.0; var slot := 0; var mesh: Node3D; var from: float; var lean: PackedFloat64Array; var h: float
## Something standing in the street by itself
class Stray:
	var id: String; var i: int; var x: float; var y: float; var z: float; var slot := 0; var p: PackedFloat64Array; var q: Quaternion; var size: float; var gone := false; var box: Colliders.Box; var a: Color; var b: Color; var key: int
class Flung:
	var o: Stray; var v: PackedFloat64Array; var spin: PackedFloat64Array; var p: PackedFloat64Array; var q: Quaternion; var end: Quaternion; var t := 0.0; var floor_: float

static func inside(holes: Array, x: float, y: float, z: float, k := 0.95) -> bool:
	for h: PackedFloat64Array in holes:
		var a := h[0] - x; var b := h[1] - y; var c := h[2] - z; var r := h[3] * k
		if a * a + b * b + c * c < r * r: return true
	return false
## Add a blast to a list, joining it with one already there when they are nearly the same
static func add_hole(list: Array, h: PackedFloat64Array) -> void:
	for i in list.size():
		var q: PackedFloat64Array = list[i]
		if CityMesh.hyp3(q[0] - h[0], q[1] - h[1], q[2] - h[2]) < minf(q[3], h[3]) * 0.35: q[3] = minf(maxf(q[3], h[3]) * 1.14, 9); q[4] = maxf(q[4], h[4]); list[i] = q; return
	list.append(h.duplicate())
	if list.size() > HOLES:
		var k := 0
		for i in list.size():
			if list[i][3] < list[k][3]: k = i
		list.remove_at(k)
## The lowest storey that no longer carries what is above it, or -1
static func fails(b: Body, holes: Array) -> int:
	var y := 0.0
	for i in b.floors.size():
		var fh: float = b.floors[i]; var n := 0; var g := 0; var worst := 0.0; var live := []
		for h: PackedFloat64Array in holes: # those that reach this storey at all
			if h[1] + h[3] > y and h[1] - h[3] < y + fh: live.append(h)
		for F in b.faces:
			if F.y0: continue
			var m := 0; var k := 0; var u := 0.25
			while u < F.w:
				m += 3
				if live.size():
					var x := F.x + u * F.c; var z := F.z - u * F.s
					for t in [0.2, 0.5, 0.8]:
						if inside(live, x, y + fh * t, z): k += 1
				u += 0.5
			n += m; g += k
			if m: worst = maxf(worst, float(k) / m)
		y += fh; var all := float(g) / maxi(1, n)
		if all > 0.33 or (worst > 0.82 and all > 0.24): return i
	return -1
## Height of the heap a fallen house leaves, over a spot of its ground
static func heap(b: Body, cut: float, x: float, z: float, sd: int) -> float:
	var u := maxf(0, absf(x) - b.w * 0.36) / (b.w * 0.14 + 1.7); var v := maxf(0, absf(z + b.d / 2) - b.d * 0.34) / (b.d * 0.16 + 1.9); var k := maxf(0, 1 - CityMesh.hyp(u, v)); return minf(0.7 + (b.eave + b.rise * 0.4 - maxf(0, cut)) * 0.2, 3.4) * pow(k, 0.7) * (0.55 + 0.9 * Rand.vnoise(x / 1.9 + sd, z / 1.9, 7))

## Boxes that stop a drone in a broken house: what is left of its walls, floors, middle wall and roof. With a hole through it a drone can fly in.
static func solids(b: Body, F: CityMesh.Frame, holes: Array, cut: float, sd: int) -> Array:
	var out := []; var top := cut + 0.3 if cut < WHOLE else INF; var y := 0.0
	for k in b.floors.size():
		var fh: float = b.floors[k]; var y0 := y; y += fh
		if y0 > top: continue
		var h := fh / 3
		for f in b.faces:
			if f.y0: continue
			var n := maxi(1, CityMesh.round_(f.w / 0.7)); var s := f.w / n
			for j in 3:
				var yy := y0 + (j + 0.5) * h
				if yy > top: continue
				var a := -1
				for i in n + 1:
					var ok := false
					if i < n:
						var u := (i + 0.5) * s; var x := f.x + u * f.c; var z := f.z - u * f.s; ok = not inside(holes, x, yy, z)
						if ok:
							for w in f.holes:
								if u > w[0] and u < w[1] and yy > w[2] and yy < w[3]: ok = not inside(holes, x, yy, z, 2.4); break
					if ok and a < 0: a = i
					if not ok and a >= 0: var u := (a + i) / 2.0 * s; var n0 := -WALL / 2; out.append(CityMesh.box_at(F, f.x + u * f.c + n0 * f.s, yy, f.z - u * f.s + n0 * f.c, (i - a) * s, h, WALL, "wall", f.yaw)); a = -1
		if k:
			var m := maxi(2, CityMesh.round_(b.d / 1.1)); var n := maxi(2, CityMesh.round_(b.w / 1.1)); var sx := b.w / n; var sz := b.d / m
			for j in m: _rows(n, sx, b, y0, -(j + 0.5) * sz, holes, INF, func(u: float, w: float) -> void: out.append(CityMesh.box_at(F, u, y0 - SLAB / 2, -(j + 0.5) * sz, w, SLAB, sz)))
		var n2 := CityMesh.round_(b.w / 0.8); var s2 := b.w / n2; var zm := -b.d * 0.5; _rows(n2, s2, b, y0 + fh / 2, zm, holes, top, func(u: float, w: float) -> void: out.append(CityMesh.box_at(F, u, y0 + fh / 2, zm, w, fh, 0.14)))
	if cut < WHOLE:
		var s := 1.6; var nx := ceili((b.w + 4) / s); var nz := ceili((b.d + 4) / s)
		for i in nx:
			for j in nz:
				var x := (i + 0.5 - nx / 2.0) * s; var z := -b.d / 2 + (j + 0.5 - nz / 2.0) * s; var h := heap(b, cut, x, z, sd)
				if h > 0.25: out.append(CityMesh.box_at(F, x, h / 2, z, s, h, s, "rubble"))
		return out
	# Roof, in strips up each slope, so that a hole in it is one
	if b.roof == "tile":
		var a := atan2(b.rise, b.d / 2); var L := CityMesh.hyp(b.rise, b.d / 2); var n := maxi(2, CityMesh.round_(b.w / 1.2)); var s := b.w / n
		for e: int in [1, -1]:
			for j in 4:
				var t := (j + 0.5) / 4; var yy := b.eave + b.rise * t; var z := -b.d / 2 + e * b.d / 2 * (1 - t); _rows(n, s, b, yy, z, holes, INF, func(u: float, w: float) -> void: out.append(_tilted(F, u, yy, z, w, 0.2, L / 4, e * a)))
	else:
		var flat := b.roof == "flat"; var n := maxi(2, CityMesh.round_(b.w / 1.1)); var m := maxi(2, CityMesh.round_(b.d / 1.1)); var sx := b.w / n; var sz := b.d / m; var h := 0.4 if flat else b.rise
		for j in m: _rows(n, sx, b, b.eave + (0.0 if flat else h * 0.6), -(j + 0.5) * sz, holes, INF, func(u: float, w: float) -> void: out.append(CityMesh.box_at(F, u, b.eave + (0.0 if flat else h / 2), -(j + 0.5) * sz, w, h, sz)))
	return out
## Runs of whole cells across a house at one height, and what to do with each: its middle and width
static func _rows(n: int, s: float, b: Body, y: float, z: float, holes: Array, top: float, add: Callable) -> void:
	var a := -1
	for i in n + 1:
		var ok := i < n and y < top and not inside(holes, -b.w / 2 + (i + 0.5) * s, y, z)
		if ok and a < 0: a = i
		if not ok and a >= 0: add.call(-b.w / 2 + (a + i) / 2.0 * s, (i - a) * s); a = -1
## A box leaning about its own long side
static func _tilted(F: CityMesh.Frame, u: float, y: float, v: float, w: float, h: float, d: float, rx: float) -> Colliders.Box:
	var b := CityMesh.box_at(F, u, y, v, w, h, d); var c := cos(rx); var s := sin(rx); var m := b.m.duplicate()
	for i in 3: b.m[3 + i] = m[3 + i] * c + m[6 + i] * s; b.m[6 + i] = -m[3 + i] * s + m[6 + i] * c
	return b

## Polygons gathered into one mesh, with the same corners as the houses from the bake
class Crust:
	const SURF := {"paint": [0, 1.0, 1.0], "render": [1, 1.4, 1.4], "clay": [2, 0.5, 0.5], "brick": [3, 1.5, 1.5], "wood": [4, 0.8, 0.8], "metal": [5, 1.0, 1.0], "paver": [6, 1.2, 1.2], "tiles": [7, 1.92, 2.04], "stone": [8, 1.1, 1.1], "gravel": [9, 0.8, 0.8], "old": [18, 1.4, 1.4], "cloth": [11, 0.5, 0.5]}
	var n := 0; var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array(); var mat := PackedFloat32Array(); var nor := PackedFloat32Array(); var ix := PackedInt32Array(); var piece := 0
	func quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, N: Vector3, surf: String, tint: Color, ua: Vector2, ub: Vector2, uc: Vector2, ud: Vector2, lo: float, hi: float, dirt: float) -> void:
		var S: Array = SURF[surf]; var k := Vector2(1.0 / S[1], 1.0 / S[2]); var o := (ua * k).floor(); pos.append(a); pos.append(b); pos.append(c); pos.append(d); uv.append(ua * k - o); uv.append(ub * k - o); uv.append(uc * k - o); uv.append(ud * k - o)
		var e := Color(tint, lo); col.append(e); col.append(e); e.a = hi; col.append(e); col.append(e); var z := int(N.x * 127) + 128 | int(N.y * 127) + 128 << 8 | int(N.z * 127) + 128 << 16; var q: int = S[0] | int(dirt * 255) << 8 | piece << 16
		for _i in 4: mat.append(q); nor.append(z)
		var flip := (c - a).cross(d - b).dot(N) < 0; var p := 1 if flip else 2; var r := 3 - p; ix.append(n); ix.append(n + p); ix.append(n + r); p += 1 if flip else 1; r += 1; ix.append(n); ix.append(n + p); ix.append(n + r); n += 4
	func solid(c: Vector3, w: float, h: float, d: float, B: Basis, surf: String, tint: Color, ao := 0.8, dirt := 0.4) -> void:
		var X := B.x * w / 2; var Y := B.y * h / 2; var Z := B.z * d / 2; var o := Vector2.ZERO; var U := Vector2(d, 0); var V := Vector2(0, h)
		quad(c + X + Z - Y, c + X - Z - Y, c + X - Z + Y, c + X + Z + Y, B.x, surf, tint, o, U, U + V, V, ao, ao, dirt); quad(c - X - Z - Y, c - X + Z - Y, c - X + Z + Y, c - X - Z + Y, -B.x, surf, tint, o, U, U + V, V, ao, ao, dirt)
		U = Vector2(w, 0); quad(c + Z - X - Y, c + Z + X - Y, c + Z + X + Y, c + Z - X + Y, B.z, surf, tint, o, U, U + V, V, ao, ao, dirt); quad(c - Z + X - Y, c - Z - X - Y, c - Z - X + Y, c - Z + X + Y, -B.z, surf, tint, o, U, U + V, V, ao, ao, dirt)
		V = Vector2(0, d); quad(c + Y - X + Z, c + Y + X + Z, c + Y + X - Z, c + Y - X - Z, B.y, surf, tint, o, U, U + V, V, ao, ao, dirt); quad(c - Y - X - Z, c - Y + X - Z, c - Y + X + Z, c - Y - X + Z, -B.y, surf, tint, o, U, U + V, V, ao * 0.6, ao * 0.6, dirt)
	func build() -> ArrayMesh:
		var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = pos; a[Mesh.ARRAY_COLOR] = col; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_CUSTOM0] = mat; a[Mesh.ARRAY_CUSTOM1] = nor; a[Mesh.ARRAY_INDEX] = ix
		var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT); return m
static func rgb(c: int, k := 1.0) -> Color: return Color(minf(1, ((c >> 16) & 255) * k / 255), minf(1, ((c >> 8) & 255) * k / 255), minf(1, (c & 255) * k / 255))
static func turned(x: float, y: float, z: float) -> Basis: return Basis.from_euler(Vector3(x, y, z), EULER_ORDER_XYZ)

## Everything behind the skin of a house that has been opened, made in small steps over several frames
class Rooms:
	var b: Body; var holes: Array; var cut: float; var sd: int; var tile: Color; var r: Rand.Rng; var S := Crust.new(); var W: float; var D: float; var z0: float; var z1: float; var jobs: Array = []
	func _init(q: Broken) -> void:
		b = q.t.body; holes = q.holes.duplicate(true); cut = q.cut; sd = q.t.seed_; tile = CityBreaks.rgb(q.t.tile); r = Rand.Rng.new(sd * 17 + 5); W = b.w - WALL * 2; D = b.d - WALL * 2; z0 = -WALL; z1 = -b.d + WALL; var y := 0.0
		for k in b.floors.size():
			var y0 := y; y += b.floors[k]
			if _near(y0, y) and not (cut < WHOLE and y0 > cut + 3): _storey(k, y0, y)
		if b.roof == "tile" and cut >= WHOLE and _near(b.eave, b.eave + b.rise, 1.3): jobs.append(_timbers)
		elif b.roof != "tile" and cut >= WHOLE and _near(b.eave - 0.5, b.eave + b.rise): jobs.append(func() -> void: _tough(5); S.solid(Vector3(0, b.eave - 0.1, -b.d / 2), W, 0.24, D, Basis(), "stone", CityBreaks.rgb(0xa9a69e), 0.55, 0.3))
		if cut < WHOLE:
			for i in range(0, 26, 4): jobs.append(_mound.bind(i))
			for i in range(0, 150, 4): jobs.append(_lumps.bind(i))
		else:
			for h: PackedFloat64Array in holes:
				if h[1] - h[3] < 7: jobs.append(_outside.bind(h))
	func _tough(n: int) -> void: S.piece = 200 + n
	func _near(y0: float, y1: float, k := 2.0) -> bool:
		if cut < WHOLE: return true
		for h: PackedFloat64Array in holes:
			if h[1] + h[3] * k > y0 and h[1] - h[3] * k < y1: return true
		return false
	func _storey(k: int, y0: float, y1: float) -> void:
		var o := {}; jobs.append(func() -> void: o.paint = CityBreaks.rgb(PAINT[floori(r.next() * 6)]); o.brick = CityBreaks.rgb(BRICK[floori(r.next() * 3)]))
		# The wall in depth: plaster is gone further than brick, and brick a little further with every course
		for F in b.faces:
			if not F.y0: jobs.append(func() -> void:
				for i in 4: _tough(3 + i * 2); _layer(F, y0, y1, [0.03, 0.1, 0.17, 0.24][i], "brick", o.brick, 0.75, 0.75, y0, y1, 0.15)
				_tough(1); _layer(F, y0, y1, WALL, "render", o.paint, 0.5, 0.7, y0, y1, 0.12))
		# Floor: boards on joists, lath and plaster under them
		if k: jobs.append(func() -> void: _tough(12); _sheet(y0 + 0.01, true, "wood", CityBreaks.rgb(WOOD, 0.95), 0.62); _tough(4); _sheet(y0 - SLAB, false, "render", CityBreaks.rgb(0xd6d1c4), 0.5)); jobs.append(_joists.bind(y0))
		jobs.append(_rooms.bind(k, y0, y1, o))
		for h: PackedFloat64Array in holes: jobs.append(func() -> void:
			_tough(30)
			if cut >= WHOLE and h[1] > y0 - h[3] and h[1] < y1 + h[3] and r.next() < 0.95: _litter(Vector3(maxf(-W / 2 + 1, minf(W / 2 - 1, h[0])), y0 + 0.02, maxf(z1 + 1, minf(z0 - 1, h[2] - signf(h[2] + b.d / 2) * h[3] * 0.7))), minf(2.2, h[3]), 26, 0.5))
	func _sheet(yy: float, up: bool, surf: String, col: Color, ao: float) -> void:
		for i in 4:
			for j in 4: var xa := -W / 2 + W * i / 4; var xb := xa + W / 4; var za := z1 + D * j / 4; var zb := za + D / 4; S.quad(Vector3(xa, yy, za), Vector3(xb, yy, za), Vector3(xb, yy, zb), Vector3(xa, yy, zb), Vector3(0, 1 if up else -1, 0), surf, col, Vector2(za, xa), Vector2(za, xb), Vector2(zb, xb), Vector2(zb, xa), ao, ao, 0.25)
	func _joists(y0: float) -> void:
		var n := CityMesh.round_(W / 0.62)
		for i in n + 1: _tough(14 + floori(r.next() * 26)); S.solid(Vector3(-W / 2 + W * i / n, y0 - SLAB / 2, (z0 + z1) / 2), 0.09, SLAB - 0.05, D, Basis(), "wood", CityBreaks.rgb(0x6d5138), 0.6, 0.3)
	func _layer(F: Face, lo: float, hi: float, n: float, surf: String, col: Color, a0: float, a1: float, y0: float, y1: float, dirt: float) -> void:
		var us := [0.0, F.w]; var vs := [lo, hi]; var cuts := []; var N := Vector3(F.s, 0, F.c)
		for q in F.holes:
			if q[3] > lo and q[2] < hi: cuts.append(q); us.append(q[0]); us.append(q[1]); vs.append(maxf(lo, q[2])); vs.append(minf(hi, q[3]))
		us = us.filter(func(u: float) -> bool: return u >= 0 and u <= F.w); us.sort(); vs.sort()
		for i in range(1, us.size()):
			for j in range(1, vs.size()):
				var a: float = us[i - 1]; var e: float = us[i]; var c: float = vs[j - 1]; var d: float = vs[j]
				if e - a < 0.01 or d - c < 0.01: continue
				var u := (a + e) / 2; var v := (c + d) / 2; var hole := false
				for q in cuts: hole = hole or (q[0] < u and q[1] > u and q[2] < v and q[3] > v)
				if not hole: S.quad(F.at(a, c, -n), F.at(e, c, -n), F.at(e, d, -n), F.at(a, d, -n), N, surf, col, Vector2(a, c), Vector2(e, c), Vector2(e, d), Vector2(a, d), lerpf(a0, a1, minf(1, (c - y0) / (y1 - y0))), lerpf(a0, a1, minf(1, (d - y0) / (y1 - y0))), dirt)
	## A wall along the middle, two across, and something in each room
	func _rooms(k: int, y0: float, y1: float, o: Dictionary) -> void:
		var mid := z0 - D * (0.46 + r.next() * 0.1); var rgb_ := CityBreaks.rgb; var wall := func(F: Face) -> void:
			for n in [0.0, 0.06, 0.12]: var m: bool = n == 0.06; _tough(6 if m else 2); _layer(F, y0, y1 - SLAB, n, "brick" if m else "render", o.brick if m else rgb_.call(PAINT[(k + (2 if n else 0) + sd) % 6]), 0.5, 0.7, y0, y1, 0.12)
		var door := W * (0.2 + r.next() * 0.3); wall.call(Face.plain(-W / 2, mid, 0, W, [[door, door + 0.9, y0, y0 + 2.05]]))
		for front: bool in [true, false]:
			var x := (r.next() - 0.5) * W * 0.4
			if W > 5.5: wall.call(Face.plain(x, mid if front else z1, -PI / 2, z0 - mid if front else mid - 0.12 - z1))
			for e in [-1, 1]:
				var cx := (-W / 2 + x) / 2 if e < 0 else (W / 2 + x) / 2; var back := mid + 0.02 if front else z1 + 0.02; var no := Basis(Vector3.UP, (r.next() - 0.5) * 0.12); var q := r.next(); _tough(18)
				if CityBreaks.inside(holes, cx, y0 + 0.5, back + 0.6, 1.1): continue
				if q < 0.3: S.solid(Vector3(cx, y0 + 0.28, back + 1.05), 1.5, 0.3, 2, no, "cloth", rgb_.call([0xb9b3a4, 0x7d8ea0, 0xa86f5c][floori(r.next() * 3)]), 0.6, 0.2); S.solid(Vector3(cx, y0 + 0.5, back + 0.05), 1.6, 0.9, 0.07, no, "wood", rgb_.call(0x5e4430), 0.6)
				elif q < 0.55: S.solid(Vector3(cx, y0 + 1, back + 0.3), 1.3, 2, 0.55, no, "wood", rgb_.call([0x7a5a3c, 0xcfc8b8, 0x4c3a2c][floori(r.next() * 3)]), 0.6)
				elif q < 0.8:
					S.solid(Vector3(cx, y0 + 0.72, back + 1.2), 1.4, 0.05, 0.85, no, "wood", rgb_.call(0x9a744c), 0.65)
					for g in [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]: S.solid(Vector3(cx + g[0], y0 + 0.36, back + 1.2 + g[1]), 0.06, 0.7, 0.06, no, "wood", rgb_.call(0x7d5c3a), 0.6)
				else: S.solid(Vector3(cx, y0 + 0.24, back + 0.5), 1.9, 0.42, 0.85, no, "cloth", rgb_.call(0x5d6b62), 0.6, 0.2); S.solid(Vector3(cx, y0 + 0.62, back + 0.14), 1.9, 0.6, 0.2, no, "cloth", rgb_.call(0x5d6b62), 0.6, 0.2)
	## Bricks, slabs and timbers lying about
	func _litter(at: Vector3, spread: float, n: int, size: float, on := false) -> void:
		for i in n:
			var a := r.next() * 6.283; var q := sqrt(r.next()) * spread; var k := r.next(); var ex := (r.next() - 0.5) * 1.1; var ey := r.next() * 6.283; var B := CityBreaks.turned(ex, ey, (r.next() - 0.5) * 1.1); var c := Vector3(at.x + cos(a) * q, at.y, at.z + sin(a) * q); var s := size * (0.5 + r.next())
			if on: c.y = CityBreaks.heap(b, cut, c.x, c.z, sd) - 0.01
			if k < 0.5: c.y += 0.05; S.solid(c, 0.24, 0.075, 0.115, B, "brick", CityBreaks.rgb(BRICK[i % 3], 0.9 + r.next() * 0.3))
			elif k < 0.74: c.y += s * 0.12; var f := "brick" if r.next() < 0.5 else "stone"; S.solid(c, s * 0.9, s * 0.3, s * 0.6, B, f, CityBreaks.rgb(0xb5aa98 if r.next() < 0.5 else BRICK[i % 3]))
			elif k < 0.87: c.y += 0.12; var w := 0.09 + r.next() * 0.08; var l := 0.8 + r.next() * 1.9; S.solid(c, w, 0.1, l, B, "wood", CityBreaks.rgb(WOOD, 0.6 + r.next() * 0.5))
			else: c.y += 0.05; S.solid(c, 0.24, 0.025, 0.34, B, "clay", tile)
	func _timbers() -> void:
		var a := atan2(b.rise, b.d / 2); var L := CityMesh.hyp(b.rise, b.d / 2) - 0.2; var n := CityMesh.round_(W / 0.85)
		for e: int in [1, -1]:
			var B := Basis(Vector3.RIGHT, e * a); var c := func(o: float, x: float) -> Vector3: return Vector3(x, b.eave + 0.1 + b.rise / 2 - cos(a) * o, -b.d / 2 + e * (b.d / 4) - e * sin(a) * o)
			for i in n + 1: _tough(12 + floori(r.next() * 30)); S.solid(c.call(0.16, -W / 2 + W * i / n), 0.09, 0.17, L, B, "wood", CityBreaks.rgb(0x77593b), 0.6, 0.2)
			_tough(3); S.solid(c.call(0.05, 0.0), W, 0.03, L, B, "wood", CityBreaks.rgb(0x8f704b), 0.6, 0.2)
		_tough(4); S.solid(Vector3(0, b.eave - 0.05, -b.d / 2), W, 0.2, D, Basis(), "wood", CityBreaks.rgb(WOOD), 0.55, 0.3)
	func _hill(i: int, j: int) -> Vector3: var x := (i / 26.0 - 0.5) * (b.w + 5); var z := -b.d / 2 + (j / 26.0 - 0.5) * (b.d + 5); var h := CityBreaks.heap(b, cut, x, z, sd); return Vector3(x, h - 0.04 + ((Rand.vnoise(x * 2.3 + 9, z * 2.3, sd) - 0.5) * 0.5 if h > 0.1 else 0.0), z)
	func _mound(i0: int) -> void:
		_tough(55); var was := []
		for i in range(i0, mini(26, i0 + 4) + 1):
			var row := []
			for j in 27: row.append(_hill(i, j))
			if was.size():
				for j in 26:
					var p0: Vector3 = was[j]; var p1: Vector3 = row[j]; var p2: Vector3 = row[j + 1]; var p3: Vector3 = was[j + 1]
					if p0.y < 0 and p1.y < 0 and p2.y < 0 and p3.y < 0: continue
					var N := (p3 - p1).cross(p2 - p0).normalized(); N = -N if N.y < 0 else N; S.quad(p0, p1, p2, p3, N, "gravel", CityBreaks.rgb([0xa08877, 0x8f8478, 0x9b7a68][((i - 1) * 3 + j) % 3]), Vector2(p0.x, p0.z), Vector2(p1.x, p1.z), Vector2(p2.x, p2.z), Vector2(p3.x, p3.z), 0.8, 0.8, 0.5)
			was = row
	func _lumps(i0: int) -> void:
		_tough(55)
		for i in range(i0, mini(150, i0 + 4)):
			var x := (r.next() - 0.5) * (b.w + 3.4); var z := -b.d / 2 + (r.next() - 0.5) * (b.d + 3.8); var h := CityBreaks.heap(b, cut, x, z, sd)
			if h <= 0.05: continue
			_litter(Vector3(x, h - 0.02, z), 0.75, 8, 0.75, true)
			if i % 7 == 0: var l := 2 + r.next() * 2.6; var ex := (r.next() - 0.5) * 0.9; S.solid(Vector3(x, h + 0.15, z), 0.14, 0.18, l, CityBreaks.turned(ex, r.next() * 6, 0), "wood", CityBreaks.rgb(0x6d5138))
			if i % 15 == 0: var w := 0.9 + r.next() * 1.1; var d := 0.7 + r.next() * 0.8; var ex := (r.next() - 0.5) * 0.9; var ey := r.next() * 6; S.solid(Vector3(x, h + 0.1, z), w, 0.3, d, CityBreaks.turned(ex, ey, (r.next() - 0.5) * 0.7), "brick", CityBreaks.rgb(BRICK[i % 3]))
	func _outside(h: PackedFloat64Array) -> void:
		_tough(55); var g := [absf(h[2]), absf(-b.d - h[2]), absf(b.w / 2 - h[0]), absf(h[0] + b.w / 2)]; var i := 0; var o := 0.9 + h[3] * 0.35
		for k in 4:
			if g[k] < g[i]: i = k
		var at := Vector3(h[0], 0, o) if i == 0 else (Vector3(h[0], 0, -b.d - o) if i == 1 else Vector3((1 if i == 2 else -1) * (b.w / 2 + o), 0, h[2])); _litter(at, 0.8 + h[3] * 0.7, CityMesh.round_(16 + h[3] * 16), 0.6)

var group := Node3D.new(); var done := {}; var falling: Array[Falling] = []; var flung: Array[Flung] = []; var moved := {}; var r := Rand.Rng.new(77); var c: City
var data := PackedFloat32Array(); var free: Array = []; var tex: ImageTexture; var _im: Image; var _sent := false; var _kept := {}
var budget := 3.0
func _init(city: City) -> void:
	c = city; data.resize(SLOTS * COLS * 4)
	for i in range(GLASSLESS - 1, 0, -1): free.append(i)
	data[(BURNT * COLS + 3) * 4 + 1] = 3; data[(GLASSLESS * COLS + 3) * 4 + 1] = 4
	_im = Image.create_from_data(COLS, SLOTS, false, Image.FORMAT_RGBAF, data.to_byte_array()); tex = ImageTexture.create_from_image(_im)
func send() -> void:
	if _sent or c.plain: return
	_sent = true; _im.set_data(COLS, SLOTS, false, Image.FORMAT_RGBAF, data.to_byte_array()); tex.update(_im)
func take() -> int: return free.pop_back() if free.size() else 0
func give(s: int) -> void:
	if s <= 0 or s >= GLASSLESS: return
	for i in COLS * 4: data[s * COLS * 4 + i] = 0
	free.append(s); _sent = false
## mode 0: what stands, mode 1: what is falling, with `crumble` of it gone. T: from the house to the world
func write(s: int, T: Transform3D, holes: Array, cut := WHOLE, mode := 0, crumble := 0.0) -> void:
	var e := T.affine_inverse(); var o := s * COLS * 4; _sent = false
	for k in 3: data[o + k * 4] = e.basis.x[k]; data[o + k * 4 + 1] = e.basis.y[k]; data[o + k * 4 + 2] = e.basis.z[k]; data[o + k * 4 + 3] = e.origin[k]
	data[o + 12] = cut; data[o + 13] = mode; data[o + 14] = crumble; data[o + 15] = mini(HOLES, holes.size())
	for i in mini(HOLES, holes.size()): var h: PackedFloat64Array = holes[i]; var k := o + 16 + i * 4; data[k] = h[0]; data[k + 1] = h[1]; data[k + 2] = h[2]; data[k + 3] = CityMesh.round_(h[3] * 100) + minf(0.98, h[4])

## Out of the house from a spot on it
func _way(b: Body, l: PackedFloat64Array) -> PackedFloat64Array:
	var s := [[absf(l[2]), [0, 0, 1]], [absf(l[2] + b.d), [0, 0, -1]], [absf(b.w / 2 - l[0]), [1, 0, 0]], [absf(b.w / 2 + l[0]), [-1, 0, 0]], [absf(b.eave + b.rise * 0.6 - l[1]), [0, 1, 0]]]; var q: Array = s[0]
	for e in s:
		if e[0] < q[0]: q = e
	return PackedFloat64Array(q[1])
func _throw(m: String, x: float, y: float, z: float, vx: float, vy: float, vz: float, a: float, b: float, d: float) -> void: c.throw_piece.call(m, PackedFloat64Array([x, y, z]), PackedFloat64Array([vx, vy, vz]), PackedFloat64Array([a, b, d]))
## Throw out what a blast knocked loose
func _burst(p: PackedFloat64Array, o: PackedFloat64Array, R: float) -> void:
	for _i in mini(26, CityMesh.round_(5 + R * 3.4)):
		var qx := p[0] + (r.next() - 0.5) * R * 1.3; var qy := p[1] + (r.next() - 0.5) * R * 1.3; var qz := p[2] + (r.next() - 0.5) * R * 1.3; var big := r.next() < 0.3; var wood := r.next() < 0.2; var m := "wood" if wood else ("brick" if r.next() < 0.7 else "concrete"); var k := 3 + r.next() * 9; var vx := o[0] * k + (r.next() - 0.5) * 7; var vy := o[1] * k + 1 + r.next() * 5; var vz := o[2] * k + (r.next() - 0.5) * 7
		if wood: _throw(m, qx, qy, qz, vx, vy, vz, 0.1, 0.1, 0.7 + r.next() * 1.1)
		elif big: var a := 0.4 + r.next() * 0.5; var b := 0.2 + r.next() * 0.2; _throw(m, qx, qy, qz, vx, vy, vz, a, b, 0.3 + r.next() * 0.4)
		else: _throw(m, qx, qy, qz, vx, vy, vz, 0.22, 0.08, 0.11)
	var i := 0
	while i < 2 + R * 0.6: i += 1; var x := p[0] + (r.next() - 0.5) * R + o[0]; var y := p[1] + (r.next() - 0.5) * R; c.on_dust.call(PackedFloat64Array([x, y, p[2] + (r.next() - 0.5) * R + o[2]]), 1 + R * 0.35)
func _out(t: Target, l: PackedFloat64Array) -> PackedFloat64Array: var f := t.frame; return PackedFloat64Array([f.c * l[0] + f.s * l[2], l[1], -f.s * l[0] + f.c * l[2]])
## Break whatever of these the blast reaches. Returns those with a new hole in them.
func blast(p: PackedFloat64Array, R: float, list: Array, burn: float) -> Array:
	var out := []
	for t: Target in list:
		var b := t.body; var l := t.into(p); var top := b.eave + b.rise
		if CityMesh.hyp3(maxf(0, absf(l[0]) - b.w / 2), maxf(0, maxf(l[1] - top, -l[1])), maxf(0, maxf(l[2], -b.d - l[2]))) > R * 2.2: continue
		var D := CityMesh.hyp3(maxf(0, absf(l[0]) - b.w / 2), maxf(0, maxf(l[1] - top, -l[1])), maxf(0, maxf(l[2], -b.d - l[2]))); var q: Broken = done.get(t)
		if q == null:
			var slot := take()
			if not slot: continue
			q = Broken.new(); q.t = t; q.slot = slot; done[t] = q; c.houses.mark(t, slot)
		var open := D < R * 0.9 and l[1] < q.cut + 1.5; add_hole(q.holes, PackedFloat64Array([l[0], l[1], l[2], R, 0.95 if r.next() < burn else 0.6])); write(q.slot, t.xf(), q.holes, q.cut); c.houses.stale = true
		if not open: continue
		if not q.hurt:
			for o in t.boxes: c.grid.remove(o)
		q.hurt = true; q.dirty = true; out.append(t); _burst(p, _out(t, _way(b, l)), R); _walls(q); _trim(q)
		if q.cut < WHOLE or falling.any(func(f: Falling) -> bool: return f.b == q): continue
		var k := fails(b, q.holes)
		if k < 0: continue
		var f := Falling.new(); f.b = q; f.from = 0.0
		for i in k: f.from += b.floors[i]
		f.from += 0.4 if k else 1.1 + r.next(); f.wait = 0.25 + r.next() * 0.35; f.lean = _way(b, l); f.h = top; falling.append(f)
	return out
func _trim(q: Broken) -> void: c.houses.trim(q.t, func(x: float, y: float, z: float, room: bool) -> bool: return y > q.cut or inside(q.holes, x, y, z, 2.0 if room else 1.0))
func _walls(q: Broken) -> void:
	for o in q.boxes: c.grid.remove(o)
	q.boxes = solids(q.t.body, q.t.frame, q.holes, q.cut, q.t.seed_)
	for o in q.boxes: c.grid.add(o)
func _start(f: Falling) -> void:
	var q := f.b; var t := q.t; var b := t.body; var at := t.frame.exact(0, 0, -b.d / 2); f.slot = take()
	if f.slot and not c.plain: f.mesh = c.houses.copy_of(t, f.slot); group.add_child(f.mesh); f.mesh.transform = t.xf()
	if f.slot: write(f.slot, t.xf(), q.holes, f.from, 1, 0)
	q.cut = f.from; q.dirty = true; write(q.slot, t.xf(), q.holes, q.cut); _walls(q); _trim(q); c.houses.stale = true; var h := f.h
	c.on_fall.call(PackedFloat64Array([at[0], 0.1, at[2]]), b.w * b.d * (h - f.from) * 0.35, CityMesh.hyp(b.w, b.d) / 2, func(p: PackedFloat64Array) -> bool: var l := t.into(p); return absf(l[0]) < b.w / 2 + 1 and l[2] < 1 and l[2] > -b.d - 1 and l[1] < h, true, 0.5)
	for _i in 16:
		var x := (r.next() - 0.5) * b.w; var y := f.from + r.next() * (b.eave - f.from); var z := 0.3 if r.next() < 0.5 else -b.d - 0.3; var o := _out(t, PackedFloat64Array([0, 0, 1 if z > 0 else -1])); var p := t.frame.exact(x, y, z); var m := "brick" if r.next() < 0.6 else ("wood" if r.next() < 0.5 else "concrete"); var k := 1.5 + r.next() * 4; var up := r.next() * 2; var s := 0.3 + r.next() * 0.8; var s2 := 0.15 + r.next() * 0.2; _throw(m, p[0], p[1], p[2], o[0] * k, o[1] * k + up, o[2] * k, s, s2, 0.2 + r.next() * 0.5)
func update(dt: float) -> void:
	for f: Falling in falling.duplicate():
		f.wait -= dt
		if f.wait > 0: continue
		if not f.t: _start(f)
		f.t += dt; var b := f.b.t.body; var drop := 3.6 * f.t * f.t; var k := minf(1, drop / maxf(2.5, (f.h - f.from) * 0.8))
		if r.next() < dt * 34: var x := (r.next() - 0.5) * (b.w + 2); var y := f.from * 0.5 + r.next() * 2.5; c.on_dust.call(f.b.t.frame.exact(x, y, -r.next() * b.d * 1.1 + 0.8), 2.6)
		if f.mesh: f.mesh.transform = f.b.t.xf() * Transform3D(turned(f.lean[2] * 0.2 * k, 0, -f.lean[0] * 0.2 * k), Vector3(0, -drop, 0)); write(f.slot, f.mesh.transform, f.b.holes, f.from, 1, 0.12 + 0.8 * k)
		if k >= 1:
			if f.mesh: f.mesh.queue_free()
			give(f.slot); falling.erase(f); c.houses.stale = true
	if not c.plain: _build()
	for f: Flung in flung.duplicate(): _fly(f, dt)
## Rooms, a little in every frame. What was there before stays until the new ones are ready.
func _build() -> void:
	var until := Time.get_ticks_usec() + int(budget * 1000)
	for q: Broken in done.values():
		if q.dirty: q.dirty = false; var n := Rooms.new(q); q.work = [n]; q.work.append_array(n.jobs)
		if q.work.is_empty(): continue
		while q.work.size() > 1:
			(q.work.pop_at(1) as Callable).call()
			if Time.get_ticks_usec() > until: return
		var S: Crust = q.work[0].S; q.work = []
		if q.mesh: q.mesh.queue_free(); q.mesh = null
		if S.n: q.mesh = c.houses.put(S.build(), q.slot, group); q.mesh.transform = q.t.xf()
		return
func _fly(f: Flung, dt: float) -> void:
	f.t += dt; f.v[1] -= 9.8 * dt
	for i in 3: f.p[i] += f.v[i] * dt
	var a := CityMesh.hyp3(f.spin[0], f.spin[1], f.spin[2]); var rest := false; var o := f.o
	if a > 0.01: f.q = Quaternion(Vector3(f.spin[0] / a, f.spin[1] / a, f.spin[2] / a).normalized(), a * dt) * f.q
	if f.p[1] <= f.floor_ and f.v[1] < 0:
		f.p[1] = f.floor_; f.v[0] *= 0.5; f.v[1] = 0.0 if absf(f.v[1]) < 1.6 else -f.v[1] * 0.22; f.v[2] *= 0.5; f.q = f.q.normalized().slerp(f.end, 0.45); rest = not f.v[1] and CityMesh.hyp3(f.v[0], f.v[1], f.v[2]) < 0.6
		for i in 3: f.spin[i] *= 0.4
	if rest or f.t > 5:
		f.q = f.end; f.p[1] = f.floor_; flung.erase(f); var m: Dictionary = moved[o]
		if m.box:
			var e: PackedFloat64Array = m.box.h; var B := Basis(f.q); var n := Colliders.Box.new(); n.h = e; n.r = m.box.r; n.what = m.box.what; n.ref = m.box.ref; n.c = PackedFloat64Array([f.p[0], f.p[1] + (e[1] if absf(B.y.y) > 0.7 else minf(e[0], e[2])), f.p[2]]); n.m = PackedFloat64Array([B.x.x, B.x.y, B.x.z, B.y.x, B.y.y, B.y.z, B.z.x, B.z.y, B.z.z]); m.now = n; c.grid.add(n)
	# Where it is drawn: on its side a car rests on its doors
	var up := (f.q * Vector3.UP).y; var lift := 1.45 if up < -0.6 else ((0.8 if o.id in CARS else 0.06) if absf(up) < 0.6 else 0.0); o.p = PackedFloat64Array([f.p[0], f.p[1] + lift, f.p[2]]); o.q = f.q; o.x = f.p[0]; o.y = f.p[1] + 0.7; o.z = f.p[2]; c.houses.touch(o)
## Cars, lamps, bicycles and what else stands about
func shove(p: PackedFloat64Array, R: float) -> void:
	for o: Stray in c.houses.strays_near(p[0], p[2], R * 2.6 + 2, moved):
		if o.id in FIXED: continue
		var dx := o.x - p[0]; var dy := o.y - p[1]; var dz := o.z - p[2]; var d := CityMesh.hyp3(dx, dy, dz); var car := o.id in CARS
		if d > R * 2.6 + (1.5 if car else 0.0) or flung.any(func(f: Flung) -> bool: return f.o == o): continue
		if not moved.has(o): moved[o] = {"p": o.p, "q": o.q, "x": o.x, "y": o.y, "z": o.z, "box": o.box, "now": null}
		var m: Dictionary = moved[o]
		if m.box: _kept[o] = m.box
		if car:
			if d < R + 1.6:
				if o.slot != BURNT: c.on_burn.call(PackedFloat64Array([o.x, o.y, o.z]), 1.6)
				o.slot = BURNT; c.houses.touch(o)
			else:
				if not o.slot: o.slot = GLASSLESS
				c.houses.touch(o)
				if d > R * 1.6 + 1.5: continue
		elif d < R * 0.75:
			o.gone = true; o.slot = BURNT
			if m.box: c.grid.remove(m.now if m.now else m.box)
			m.box = null; m.now = null
			for _i in 3: var vx := dx * 3 + (r.next() - 0.5) * 6; var vy := 3 + r.next() * 4; var vz := dz * 3 + (r.next() - 0.5) * 6; _throw("steel", o.x, o.y, o.z, vx, vy, vz, 0.05, 0.05, 0.3 + r.next() * 0.4)
			c.houses.touch(o); continue
		if o.gone: continue
		if m.box: c.grid.remove(m.now if m.now else m.box)
		m.now = null; var l := CityMesh.hyp(dx, dz); l = l if l else 1.0; var push := maxf(0.15, 1 - d / (R * 2.6 + 1.5)) * (1.5 + R * 1.1 if car else (0.5 if o.id in POLES else 5 + R)); var ax := dx / l; var az := dz / l; var axis := Vector3(az, 0, -ax)
		var roll := ((PI if R > 5 else PI / 2) if d < R * 0.8 + 1 and R > 2.4 else 0.0) if car else PI / 2; var turn := Quaternion(Vector3.UP, (r.next() - 0.5) * (0.9 if car else 3.0)); var f := Flung.new(); f.o = o; f.q = o.q; f.p = o.p.duplicate()
		if car: f.end = turn * o.q * Quaternion(Vector3.BACK, roll * (1 if r.next() < 0.5 else -1))
		else: f.end = Quaternion(axis.normalized(), roll) * turn * o.q
		f.v = PackedFloat64Array([ax * push, push * (0.75 if car else 0.6), az * push]); var k := roll * 1.4 if car else 3 + r.next() * 3; f.spin = PackedFloat64Array([az * k, 0, -ax * k]); f.floor_ = minf(o.p[1], 0.09 if car else 0.13); flung.append(f)
## Everything as it was
func reset() -> void:
	for f in falling:
		if f.mesh: f.mesh.queue_free()
		give(f.slot)
	falling = []; flung = []
	for t: Target in done:
		var q: Broken = done[t]; c.houses.mark(t, 0); give(q.slot)
		if q.mesh: q.mesh.queue_free()
		if q.hurt:
			for o in q.boxes: c.grid.remove(o)
			for o in t.boxes: c.grid.add(o)
	done.clear()
	for o: Stray in moved:
		var m: Dictionary = moved[o]
		if m.now: c.grid.remove(m.now)
		o.p = m.p; o.q = m.q; o.x = m.x; o.y = m.y; o.z = m.z; o.slot = 0; o.gone = false; c.houses.touch(o)
		if _kept.has(o): c.grid.remove(_kept[o]); c.grid.add(_kept[o])
	moved.clear(); c.houses.stale = true; r = Rand.Rng.new(77)
func down(t: Target) -> bool: return done.has(t) and done[t].cut < WHOLE
