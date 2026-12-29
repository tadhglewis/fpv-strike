class_name HouseSkin
## Flat pieces gathered into one mesh, in the packed form the houses of Kesten are drawn from: a corner is 8 bytes for its place and 16 for the rest (tint and wear, picture, kind of surface, facing).
const SURF := {"paint": [0, 1, 1], "render": [1, 1.4, 1.4], "clay": [2, 0.5, 0.5], "brick": [3, 1.5, 1.5], "wood": [4, 0.8, 0.8], "metal": [5, 1, 1], "paver": [6, 1.2, 1.2], "tiles": [7, 1.92, 2.04], "stone": [8, 1.1, 1.1], "gravel": [9, 0.8, 0.8], "old": [18, 1.4, 1.4], "cloth": [11, 0.5, 0.5]} # old: render that has begun to fall off the bricks
var pos := PackedVector3Array(); var at := PackedByteArray(); var ix := PackedInt32Array(); var piece := 0
var n: int:
	get: return pos.size()

static func rgb(c: int, k := 1.0) -> Vector3: return Vector3(((c >> 16) & 255) * k, ((c >> 8) & 255) * k, (c & 255) * k)
func corner(p: Vector3, nx: float, ny: float, nz: float, u: float, v: float, r: float, g: float, b: float, ao: int, kind: int, dirt: int) -> void:
	var o := at.size(); at.resize(o + 16); pos.append(p); at[o] = int(r) & 255; at[o + 1] = int(g) & 255; at[o + 2] = int(b) & 255; at[o + 3] = ao & 255
	at.encode_u16(o + 4, (int(u) + 32768) & 65535); at.encode_u16(o + 6, (int(v) + 32768) & 65535); at.encode_float(o + 8, kind + dirt * 256 + piece * 65536); at.encode_float(o + 12, (int(nx) + 128) + (int(ny) + 128) * 256 + (int(nz) + 128) * 65536)
## A flat convex piece looking towards f. uv in metres, two numbers a corner; ao and dirt one number, or one for each corner; ns: where each corner faces, if not all the same way
func poly(q: PackedVector3Array, f: Vector3, surf: String, col: Vector3, uv: PackedFloat64Array, ao: Variant = 1.0, dirt: Variant = 0.1, ns := PackedVector3Array()) -> void:
	var s: Array = SURF[surf]; var su := float(s[1]); var sv := float(s[2]); var u0 := floorf(uv[0] / su); var v0 := floorf(uv[1] / sv); var o := uv.duplicate()
	for i in q.size(): o[i * 2] = (uv[i * 2] / su - u0) * 1024; o[i * 2 + 1] = (uv[i * 2 + 1] / sv - v0) * 1024
	flat(q, f, s[0], col, o, ao, dirt, ns)
## The same with a finished kind of surface and picture places
func flat(q: PackedVector3Array, f: Vector3, kind: int, col: Vector3, uv: PackedFloat64Array, ao: Variant, dirt: Variant, ns := PackedVector3Array()) -> void:
	var o := pos.size(); var c := Vector3.ZERO; var one_ao := ao is float; var one_dirt := dirt is float
	for i in range(1, q.size() - 1): c += (q[i] - q[0]).cross(q[i + 1] - q[0])
	for i in q.size(): var m := ns[i] if ns.size() else f; corner(q[i], m.x * 127, m.y * 127, m.z * 127, uv[i * 2], uv[i * 2 + 1], col.x, col.y, col.z, int((ao if one_ao else ao[i]) * 255), kind, int(minf(1, dirt if one_dirt else dirt[i]) * 255))
	var a := 0 if c.dot(f) < 0 else 1 # Godot winds triangles the other way round
	for i in range(1, q.size() - 1): ix.append(o); ix.append(o + i + a); ix.append(o + i + 1 - a)
## Copy a model in, its open colours filled
func stamp(r: Dictionary, M: Transform3D, a: Vector3, b: Vector3) -> void:
	var o := pos.size(); var X := M.basis.x / M.basis.x.length_squared(); var Y := M.basis.y / M.basis.y.length_squared(); var Z := M.basis.z / M.basis.z.length_squared(); var P: PackedVector3Array = r.pos; var N: PackedByteArray = r.nor; var U: PackedByteArray = r.uv; var T: PackedByteArray = r.tint; var K: PackedByteArray = r.mat
	for i in P.size():
		var e := i * 4; var f := (X * N.decode_s8(e) + Y * N.decode_s8(e + 1) + Z * N.decode_s8(e + 2)).normalized() * 127; var c := Vector3(T[e], T[e + 1], T[e + 2]); var k := (T[e] if T[e] else T[e + 1]) / 255.0
		if T[e] and not T[e + 1] and T[e + 2]: c = a * k
		elif not T[e] and T[e + 1]: c = b * k
		corner(M * P[i], f.x, f.y, f.z, U.decode_s16(e), U.decode_s16(e + 2), c.x, c.y, c.z, T[e + 3], K[e], K[e + 1])
	for i: int in r.ix: ix.append(o + i)
## How far it reaches: the low corner, then its size
func box() -> PackedFloat32Array:
	var lo := Vector3.ONE * 1e9; var hi := -lo
	for p in pos: lo = lo.min(p); hi = hi.max(p)
	var s := (hi - lo).max(Vector3.ONE * 1e-3); return PackedFloat32Array([lo.x, lo.y, lo.z, s.x, s.y, s.z])
## Places in 65535ths of the box
func places(b: PackedFloat32Array) -> PackedByteArray:
	var o := PackedByteArray(); o.resize(pos.size() * 8)
	for i in pos.size():
		var p := pos[i]; var k := i * 8
		for e in 3: o.encode_u16(k + e * 2, floori((p[e] - b[e]) / b[e + 3] * 65535 + 0.5))
	return o
func faces(big := false) -> PackedByteArray:
	if big: return ix.to_byte_array()
	var o := PackedByteArray(); o.resize(ix.size() * 2)
	for i in ix.size(): o.encode_u16(i * 2, ix[i])
	return o
## As one mesh. kit: a model that is drawn many times over, whose tint goes where the picture's place is otherwise, because Godot mixes a corner's colour with that of the copy it belongs to
func mesh(kit := false) -> ArrayMesh:
	var b := box(); var a := at
	if kit:
		a = at.duplicate()
		for i in range(0, a.size(), 16): var t := at.decode_u32(i); a.encode_u32(i, at.decode_u32(i + 4)); a.encode_u32(i + 4, t)
	return CityHouses.mesh_from(n, ix.size(), b, places(b), a, faces(n > 65535), kit)
## One of the models by itself
static func of(r: Dictionary) -> HouseSkin:
	var s := HouseSkin.new(); var N: PackedByteArray = r.nor; var U: PackedByteArray = r.uv; var T: PackedByteArray = r.tint; var K: PackedByteArray = r.mat; s.pos = r.pos; s.ix = r.ix; s.at.resize(s.n * 16)
	for i in s.n:
		var e := i * 4; var o := i * 16; s.at.encode_u32(o, T.decode_u32(e)); s.at.encode_u16(o + 4, U.decode_s16(e) + 32768); s.at.encode_u16(o + 6, U.decode_s16(e + 2) + 32768)
		s.at.encode_float(o + 8, K[e] + K[e + 1] * 256 + K[e + 2] * 65536); s.at.encode_float(o + 12, N.decode_s8(e) + 128 + (N.decode_s8(e + 1) + 128) * 256 + (N.decode_s8(e + 2) + 128) * 65536)
	return s
