class_name MapKit
## Builds things out of simple solid parts: one mesh for each material, the walls you can hit, and a list of the parts of each building so they can be broken off later.
const ONE: Array[float] = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
## All the triangles made of one material
class Coat:
	var pos: PackedVector3Array; var nor: PackedVector3Array; var uv: PackedVector2Array; var index: PackedInt32Array
	func arrays() -> Array: var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = pos; a[Mesh.ARRAY_NORMAL] = nor; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_INDEX] = index; return a
var skins := {} # material -> Coat
var mats: Array[String] = []
## Walls, 17 numbers each: middle, half sizes, the three axes, reach, and which of `kinds` it is
var walls: PackedFloat64Array; var kinds: Array[String] = []; var wall_count := 0
## Parts, 27 numbers each: building, material, first corner, corners, placement (16), size (-1 unless a box), offset in the building, how many walls it owns
var parts: PackedFloat64Array; var part_count := 0
var owned: PackedInt32Array # the walls of each part, in order
var frames: PackedFloat64Array; var floors: Array[float] = []
var base := PackedFloat64Array(ONE)
var _in := -1
static var _cube: PackedVector3Array; static var _faces: PackedVector3Array; static var _zy: PackedVector2Array; static var _xz: PackedVector2Array; static var _xy: PackedVector2Array

func _init() -> void:
	if _cube.is_empty():
		# Six faces of four corners: +x, -x, +y, -y, +z, -z
		for f: Array in [[2, 1, 0, -1, -1, 1], [2, 1, 0, 1, -1, -1], [0, 2, 1, 1, 1, 1], [0, 2, 1, 1, -1, -1], [0, 1, 2, 1, -1, 1], [0, 1, 2, -1, -1, -1]]:
			for v in [-0.5, 0.5]:
				for u in [-0.5, 0.5]: var p := Vector3(); var n := Vector3(); p[f[0]] = u * f[3]; p[f[1]] = v * f[4]; p[f[2]] = 0.5 * f[5]; n[f[2]] = f[5]; _cube.append(p); _faces.append(n)
		for i in 8: var a := _cube[i]; var b := _cube[i + 8]; var c := _cube[i + 16]; _zy.append(Vector2(a.z, a.y)); _xz.append(Vector2(b.x, b.z)); _xy.append(Vector2(c.x, c.y))
## Where the next parts go: turned by yaw, at a point
func place(x: float, y: float, z: float, yaw := 0.0) -> void: var c := cos(yaw); var s := sin(yaw); base = PackedFloat64Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1])
func home() -> void: base = PackedFloat64Array(ONE)
## Everything added until end() belongs to one building that can be knocked down. Parts under `floor` + 0.5 m are its foundation and stay.
func begin(floor_at := 0.0) -> int: frames.append_array(base); floors.append(floor_at); _in = floors.size() - 1; return _in
func end() -> void: _in = -1

func at(x: float, y: float, z: float, rx := 0.0, ry := 0.0, rz := 0.0) -> PackedFloat64Array:
	var a := cos(rx); var b := sin(rx); var c := cos(ry); var d := sin(ry); var e := cos(rz); var f := sin(rz); var B := base
	var r := [c * e + d * f * b, a * f, c * f * b - d * e, d * e * b - c * f, a * e, d * f + c * e * b, a * d, -b, a * c, x, y, z]; var o := PackedFloat64Array(); o.resize(16)
	for k in 4:
		for i in 3: o[k * 4 + i] = B[i] * r[k * 3] + B[4 + i] * r[k * 3 + 1] + B[8 + i] * r[k * 3 + 2] + (B[12 + i] if k == 3 else 0.0)
	o[15] = 1; return o
func skin(mat: String) -> Coat:
	if not skins.has(mat): skins[mat] = Coat.new(); mats.append(mat)
	return skins[mat]
func _part(mat: String, s: Coat, count: int, M: PackedFloat64Array, w: float, h: float, d: float, x: float, y: float, z: float) -> void:
	if _in < 0: return
	parts.append_array([_in, mats.find(mat), s.index.size(), count]); parts.append_array(M); parts.append_array([w, h, d, x, y, z, 0]); part_count += 1
## Turned about its own middle: rz first, then rx, then ry. solid: what it is to fly into, or "" for nothing.
func box(mat: String, w: float, h: float, d: float, x: float, y: float, z: float, rx := 0.0, ry := 0.0, rz := 0.0, solid := "") -> void:
	var M := at(x, y, z, rx, ry, rz); var s: Coat = skin(mat); var o := s.pos.size(); _part(mat, s, 36, M, w, h, d, x, y, z)
	var X := Vector3(M[0], M[1], M[2]); var Y := Vector3(M[4], M[5], M[6]); var Z := Vector3(M[8], M[9], M[10])
	s.pos.append_array(Transform3D(X * w, Y * h, Z * d, Vector3(M[12], M[13], M[14])) * _cube); s.nor.append_array(Transform3D(X, Y, Z, Vector3()) * _faces)
	# Pictures lie on the walls by the metre
	s.uv.append_array(Transform2D(Vector2(d, 0), Vector2(0, h), Vector2(z, y)) * _zy); s.uv.append_array(Transform2D(Vector2(w, 0), Vector2(0, d), Vector2(x, z)) * _xz); s.uv.append_array(Transform2D(Vector2(w, 0), Vector2(0, h), Vector2(x, y)) * _xy)
	for f in range(o, o + 24, 4): s.index.append_array([f, f + 1, f + 2, f + 2, f + 1, f + 3])
	if solid: _wall(M, w, h, d, solid)
## Any other shape: corners in threes, each with the way it faces (worked out if left out). Seen from outside they run anticlockwise.
func shape(mat: String, p: PackedVector3Array, n: PackedVector3Array, x := 0.0, y := 0.0, z := 0.0, rx := 0.0, ry := 0.0, rz := 0.0) -> void:
	if n.is_empty():
		for i in range(0, p.size(), 3): var q := (p[i + 2] - p[i + 1]).cross(p[i] - p[i + 1]).normalized(); n.append(q); n.append(q); n.append(q)
	var M := at(x, y, z, rx, ry, rz); var s: Coat = skin(mat); var o := s.pos.size(); _part(mat, s, p.size(), M, -1, -1, -1, x, y, z); var B := Basis(Vector3(M[0], M[1], M[2]), Vector3(M[4], M[5], M[6]), Vector3(M[8], M[9], M[10]))
	s.pos.append_array(Transform3D(B, Vector3(M[12], M[13], M[14])) * p); s.nor.append_array(Transform3D(B, Vector3()) * n)
	for i in p.size(): var a := n[i].abs(); var q := p[i]; s.uv.append(Vector2(q.x + x, q.z + z) if a.y > a.x and a.y > a.z else Vector2(q.z + z, q.y + y) if a.x > a.z else Vector2(q.x + x, q.y + y))
	for i in range(o, o + p.size(), 3): s.index.append_array([i, i + 2, i + 1])
func wall(w: float, h: float, d: float, x: float, y: float, z: float, solid := "wall", rx := 0.0, ry := 0.0, rz := 0.0) -> void: _wall(at(x, y, z, rx, ry, rz), w, h, d, solid)
func _wall(M: PackedFloat64Array, w: float, h: float, d: float, what: String) -> void:
	var k := kinds.find(what)
	if k < 0: k = kinds.size(); kinds.append(what)
	walls.append_array([M[12], M[13], M[14], w / 2, h / 2, d / 2, M[0], M[1], M[2], M[4], M[5], M[6], M[8], M[9], M[10], sqrt(w * w + h * h + d * d) / 2, k]); wall_count += 1
	if _in >= 0: parts[parts.size() - 1] += 1; owned.append(wall_count - 1)

# ---- shapes
static func grid(p: PackedVector3Array, n: PackedVector3Array, ix: Array, to: Array) -> void: # corners listed by number
	for i: int in ix: to[0].append(p[i]); to[1].append(n[i])
## A round bar standing up in the middle, r wide at the foot and r2 at the top
static func round_bar(r: float, length: float, seg: int, r2: float) -> Array:
	var p := PackedVector3Array(); var n := PackedVector3Array(); var o := [PackedVector3Array(), PackedVector3Array()]; var ix := []; var lean := (r - r2) / length; var w := seg + 1
	for v in 2:
		for i in w: var t := float(i) / seg * TAU; var q := r if v else r2; p.append(Vector3(q * sin(t), length * (0.5 - v), q * cos(t))); n.append(Vector3(sin(t), lean, cos(t)).normalized())
	for i in seg: ix.append_array([i, i + w, i + 1, i + w, i + w + 1, i + 1])
	for e in 2:
		var s := 1 - e * 2; var q := r if e else r2; var c := p.size(); p.append(Vector3(0, length / 2 * s, 0)); n.append(Vector3(0, s, 0))
		for i in w: var t := float(i) / seg * TAU; p.append(Vector3(q * sin(t), length / 2 * s, q * cos(t))); n.append(Vector3(0, s, 0))
		for i in seg: ix.append_array([c + 1 + i, c + 2 + i, c] if e == 0 else [c + 2 + i, c + 1 + i, c])
	grid(p, n, ix, o); return o
func bar(mat: String, r: float, length: float, x: float, y: float, z: float, seg := 16, axis := "y", r2 := -1.0) -> void:
	var g := round_bar(r, length, seg, r if r2 < 0 else r2)
	if axis != "y":
		var B := Transform3D(Basis(Vector3.RIGHT if axis == "z" else Vector3.BACK, PI / 2)); g = [B * g[0], B * g[1]]
	shape(mat, g[0], g[1], x, y, z)
## A ball `size` wide each way, or only the top `down` of the way round it
static func ball(size: Vector3, across: int, up: int, round_ := TAU, down := PI) -> Array:
	var p := PackedVector3Array(); var n := PackedVector3Array(); var o := [PackedVector3Array(), PackedVector3Array()]; var ix := []; var w := across + 1
	for j in up + 1:
		for i in w: var a := float(i) / across * round_; var b := float(j) / up * down; var q := Vector3(-cos(a) * sin(b), cos(b), sin(a) * sin(b)); p.append(q * size); n.append((q / size).normalized())
	for j in up:
		for i in across:
			var a := j * w + i
			if j: ix.append_array([a + 1, a, a + w + 1])
			if j != up - 1 or down < PI: ix.append_array([a, a + w, a + w + 1])
	grid(p, n, ix, o); return o
## A three-cornered end wall: w wide, `rise` high, `deep` thick, standing across z
static func wedge(w: float, rise: float, deep: float) -> PackedVector3Array:
	var a := Vector3(-w / 2, 0, 0); var b := Vector3(w / 2, 0, 0); var c := Vector3(0, rise, 0); var u := Vector3(0, 0, deep); var o := PackedVector3Array([c, b, a, a + u, b + u, c + u])
	for e: Array in [[b, a], [c, b], [a, c]]: var q: Vector3 = e[0]; var v: Vector3 = e[1]; o.append_array([q, v + u, v, q, q + u, v + u])
	return o
static func quarter(p: PackedVector3Array) -> PackedVector3Array: return Transform3D(Basis(Vector3.UP, PI / 2)) * p
