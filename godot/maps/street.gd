class_name MapStreet
## The streets of Kesten: 5,686 houses put together from shared models, each packed as one piece the game opens as somebody comes near, and what they look like from far off.
const GROUND := 0.13
const PER_FILE := 128.0 # houses of a square this wide share a file
const BOARDS := 122 # as many names as there is room for on the picture of them

var plan: Dictionary; var models: Dictionary # "win-old/0/solid" -> {pos, nor, uv, tint, mat, ix}, from Blender
var ids: Array = []; var light := {} # "win-old/2" -> the same, solid parts only
var _names := {}

func _init(parts: Dictionary) -> void:
	plan = MapGround.layout("city-street"); models = parts
	for k: String in models:
		var id := k.get_slice("/", 0)
		if not id in ids: ids.append(id)
		if k.ends_with("/solid"): light[k.trim_suffix("/solid")] = models[k]
	for q: Dictionary in plan.fronts:
		for n: String in q.front.get("names", []):
			if n != "" and not _names.has(n) and _names.size() < BOARDS: _names[n] = _names.size()
## Where a name or a number is on the picture of them
func _board(text: String, no: int) -> PackedFloat32Array:
	if no: var k := no % 40; k = k if k else 1; return [(k % 16) / 16.0, (2 - k / 16) / 64.0, 1 / 16.0, 1 / 64.0]
	if not _names.has(text): return []
	var i: int = _names[text]; return [(i % 2) / 2.0, 1 - (i / 2 + 1) / 64.0, 0.5, 1 / 64.0]
static func _rows(M: Transform3D) -> Array: var B := M.basis; var o := M.origin; return [B.x.x, B.y.x, B.z.x, o.x, B.x.y, B.y.y, B.z.y, o.y, B.x.z, B.y.z, B.z.z, o.z]
static func _tone(c: int) -> Array: return [((c >> 16) & 255) / 255.0, ((c >> 8) & 255) / 255.0, (c & 255) / 255.0]
## One house, packed: sizes, two boxes, two meshes, then its models and signs, twenty numbers each
func piece(q: Dictionary, h: StreetHouse) -> PackedByteArray:
	var made := [h.skin(true, light), h.skin(false, light)]; var M := Transform3D(Basis(Vector3.UP, q.yaw), Vector3(q.x, GROUND, q.z)); var kinds := PackedInt32Array(); var parts := PackedFloat32Array(); var signs := PackedFloat32Array(); var by := {}
	for p in h.puts: (by.get_or_add(ids.find(p.id), []) as Array).append(p)
	var order := by.keys(); order.sort()
	for k: int in order:
		kinds.append(k); kinds.append(by[k].size())
		for p: StreetHouse.Put in by[k]: parts.append_array(_rows(M * p.place()) + _tone(p.a) + [0.0] + _tone(p.b) + [0.0])
	for s: Array in h.signs:
		var b := _board(s[0], s[1])
		if b.is_empty(): continue
		var B := Basis(Vector3.UP, s[5]); var o := Vector3(s[2], s[3], s[4]) + B.z * 0.012; signs.append_array(_rows(M * Transform3D(Basis(B.x * s[6], B.y * s[7], B.z), o)) + _tone(s[8]) + [1.0] + Array(b))
	var out := PackedInt32Array([made[0].n, made[0].ix.size(), made[1].n, made[1].ix.size(), kinds.size() / 2, parts.size() / 20, signs.size() / 20, 0]).to_byte_array(); var boxes: Array = made.map(func(s: HouseSkin) -> PackedFloat32Array: return s.box())
	for b: PackedFloat32Array in boxes: out.append_array(b.to_byte_array())
	for i in 2: var ix: PackedByteArray = made[i].faces(); ix.resize((ix.size() + 3) & ~3); out.append_array(made[i].places(boxes[i])); out.append_array(made[i].at); out.append_array(ix)
	out.append_array(kinds.to_byte_array()); out.append_array(parts.to_byte_array()); out.append_array(signs.to_byte_array()); return out

# ---- what the street looks like from further off

const CELL := 256.0
const ROOTED := ["shrub-a", "shrub-b", "shrub-c", "mesh", "cage", "sand-edge", "bed-edge", "hedge", "hedge-low", "fence"] # a blast does not push these about
const RUNS := {"hedge": [3.0, 1.12, 0.42, 11, 0x455c30], "hedge-low": [2.4, 0.48, 0.34, 11, 0x4b6035], "fence": [2.5, 1.44, 0.02, 4, 0x7d6144]} # length, height, thickness, kind of surface, colour
const SQUARE: Array[float] = [0, 0, 1024, 0, 1024, 1024, 0, 1024]
var cells: Array = [] # {x, z, houses: numbers, loose: numbers, skin: HouseSkin, ends: where each house stops among its triangles, rest}
var things: Array = [] # what stands about, square by square: {id, cell, loose, x, y, z, yaw, s, a, b}

## Everything seen from beyond a hundred metres, in squares of 256 m: a few triangles for each house, and the hedges and fences
func squares() -> void:
	var by := {}; var cell := func(x: float, z: float) -> Dictionary:
		var k := Vector2i(floori(x / CELL), floori(z / CELL))
		if not by.has(k): by[k] = {"x": (k.x + 0.5) * CELL, "z": (k.y + 0.5) * CELL, "houses": [], "loose": [], "ends": []}; cells.append(by[k])
		return by[k]
	for i: int in plan.fronts.size(): cell.call(plan.fronts[i].x, plan.fronts[i].z).houses.append(i)
	for l: Dictionary in plan.loose: cell.call(l.x, l.z).loose.append(l)
	for i in cells.size():
		var c: Dictionary = cells[i]; var S := HouseSkin.new(); c.skin = S
		for h: int in c.houses: _distant(plan.fronts[h], S); c.ends.append(S.ix.size())
		c.rest = S.ix.size()
		for l: Dictionary in c.loose:
			if RUNS.has(l.id): _run(l, S)
			things.append({"id": l.id, "cell": i, "loose": not l.id in ROOTED, "x": l.x, "y": l.y, "z": l.z, "yaw": l.yaw, "s": l.get("s", 1.0), "a": int(l.get("a", 0x3a4043)), "b": int(l.get("b", 0x9a958a))})
## A house as seen from some hundred metres: about fifty triangles, straight in the world
func _distant(q: Dictionary, S: HouseSkin) -> void:
	var f: Dictionary = q.front; var w: float = q.w; var d: float = q.d; var hs := StreetHouse.heights(f, d); var eave: float = hs[0]; var top: float = hs[1]; var P := StreetHouse.Face.new(q.x, q.z, q.yaw); var at := func(x: float, y: float, z: float) -> Vector3: return P.at(x, GROUND + y, z)
	var fl: Array = f.floors; var g: float = fl[0]; var n := fl.size(); var flat: bool = f.roof == "flat"; var high := eave + 0.5 if flat else eave; var col := HouseSkin.rgb(int(f.col)); var side := HouseSkin.rgb(int(f.col) if f.wall == "render" else 0xb9ae9c); var R: int = StreetHouse.FAR.render; var W: int = StreetHouse.FAR[f.wall]; var axes := int(f.axes)
	var wall := func(a: Vector2, b: Vector2, nn: Vector3, kind: int, c: Vector3, rows: int, open: float, front: bool) -> void: # the ground floor and what is over it
		var quad := func(lo: float, hi: float, v: float, cc: Vector3, o: float, u: float) -> void: var e := 0.95 if lo else 0.78; S.flat([at.call(a.x, lo, a.y), at.call(b.x, lo, b.y), at.call(b.x, hi, b.y), at.call(a.x, hi, a.y)], nn, kind, cc, [0, 0, u * 1024, 0, u * 1024, v * 1024, 0, v * 1024], [e, e, 0.9, 0.9], o)
		var shops: bool = front and f.ground.any(func(x: String) -> bool: return x in ["wood", "steel", "fold"]); quad.call(0.0, g, 1.0, HouseSkin.rgb(int(f.foot)) if front and f.has("foot") else HouseSkin.rgb(int(f.wood)) * 0.45 + c * 0.55 if shops else c, 0.62 if shops else open * 0.95, f.ground.size() if front else rows)
		if n > 1: quad.call(g, eave, n - 1.0, c, open, rows)
		if high > eave: quad.call(eave, high, 0.0, c, 0.0, 0.0)
	var F := P.dir(0, 0, 1); var pitch := w / axes; wall.call(Vector2(-w / 2, 0), Vector2(w / 2, 0), F, W, col, axes, 0.74 if f.win == "win-wide" else 0.6 if f.win == "win-two" else minf(0.56, 1.12 / pitch), true); wall.call(Vector2(w / 2, -d), Vector2(-w / 2, -d), P.dir(0, 0, -1), R, side, maxi(1, floori(w / 3.4 + 0.5)), 0.3, false)
	for e in 2:
		var x := w / 2 if e else -w / 2; var N := P.dir(1 if e else -1, 0, 0); var k := int(q.ends[e])
		if k: wall.call(Vector2(x, 0 if e else -d), Vector2(x, -d if e else 0.0), N, W if k == 2 else R, col if k == 2 else side, maxi(2, floori(d / 3.1 + 0.5)) if k == 2 else 2, 0.4 if k == 2 else 0.12, false)
		var cap: Array = [at.call(x, eave, 0.1), at.call(x, eave, -d - 0.1), at.call(x, top, -d / 2)] if f.roof == "tile" else [] if flat else [at.call(x, eave, 0), at.call(x, eave, -d), at.call(x, eave + 2.6, -d + 0.95), at.call(x, top, -d / 2), at.call(x, eave + 2.6, -0.95)]
		if cap.size(): var uv := PackedFloat64Array(); uv.resize(cap.size() * 2); S.flat(cap, N, R, side if f.roof == "tile" and k else HouseSkin.rgb(0xa79e8d), uv, 0.9, 0.0)
	var tone := HouseSkin.rgb(int(f.get("tile", 0x5f4a40)), 0.92); var out := 0.4 if int(f.cornice) else 0.15; var T := tan(f.get("pitch", 42.0) * PI / 180); var al := atan(T); var roof := func(p: Array, nn: Vector3, surf: String, c: Vector3, l: float) -> void: S.poly(p, nn, surf, c, [0, 0, w, 0, w, l, 0, l], 0.95, 0.25)
	if flat: var y := eave + 0.12; roof.call([at.call(-w / 2, y, 0), at.call(w / 2, y, 0), at.call(w / 2, y, -d), at.call(-w / 2, y, -d)], Vector3.UP, "gravel", HouseSkin.rgb(0x8f8a80), d) # behind its edge and as high as the one drawn close by, which stands in this one's shadow
	else:
		for e: int in [1, -1]:
			var z := func(v: float) -> float: return -v if e > 0 else -d + v
			if f.roof == "tile": roof.call([at.call(-w / 2, eave + 0.05, z.call(-out)), at.call(w / 2, eave + 0.05, z.call(-out)), at.call(w / 2, top, -d / 2), at.call(-w / 2, top, -d / 2)], P.dir(0, cos(al), e * sin(al)), "tiles", tone, CityMesh.hyp(d / 2, top - eave)); continue
			roof.call([at.call(-w / 2, eave + 0.1, z.call(-0.3)), at.call(w / 2, eave + 0.1, z.call(-0.3)), at.call(w / 2, eave + 2.6, z.call(0.95)), at.call(-w / 2, eave + 2.6, z.call(0.95))], P.dir(0, 0.36, e * 0.93), "tiles", tone, 2.6); roof.call([at.call(-w / 2, eave + 2.6, z.call(0.95)), at.call(w / 2, eave + 2.6, z.call(0.95)), at.call(w / 2, top, -d / 2), at.call(-w / 2, top, -d / 2)], P.dir(0, 0.98, e * 0.15), "metal", HouseSkin.rgb(0x6f7678), d / 2)
	# Dormers, balconies, a chimney and the tower, for its outline
	var box := func(x: float, z0: float, z1: float, lo: float, hi: float, wide: float, c: Vector3, face: float) -> void:
		var h := wide / 2; S.flat([at.call(x - h, lo, z0), at.call(x + h, lo, z0), at.call(x + h, hi, z0), at.call(x - h, hi, z0)], F, R, c, SQUARE, 0.9, face)
		if not face: S.flat([at.call(x - h, lo, z1), at.call(x + h, lo, z1), at.call(x + h, hi, z1), at.call(x - h, hi, z1)], P.dir(0, 0, -1), R, c, SQUARE, 0.9, 0.0)
		S.flat([at.call(x - h, hi, z0), at.call(x + h, hi, z0), at.call(x + h, hi, z1), at.call(x - h, hi, z1)], Vector3.UP, R, c, SQUARE, 0.9, 0.0)
		for e: int in [-1, 1]: S.flat([at.call(x + e * h, lo, z0), at.call(x + e * h, lo, z1), at.call(x + e * h, hi, z1), at.call(x + e * h, hi, z0)], P.dir(e, 0, 0), R, c, SQUARE, 0.9, 0.0)
	var nd := 0 if flat else int(f.get("nd", axes if f.roof == "mansard" else 0)); var lead := HouseSkin.rgb(0x5f6668 if f.get("dormers", "") == "dormer-flat" else 0xb5b0a6)
	for i in nd:
		var x := -w / 2 + (i + 0.5) * w / nd; var y := eave + 0.15 + T
		if f.roof == "tile": box.call(x, -0.9, -0.9 - 1.45 / T, y, y + 1.45, 1.35, lead, 0.62)
		else: box.call(x, -0.13, -0.95, eave + 0.5, eave + 2.3, 1.35, lead, 0.62)
	for b: Array in f.get("balconies", []):
		var k := int(b[0]); var y := 0.0
		for h: float in fl.slice(0, k): y += h
		if k and k < n: box.call(-w / 2 + (int(b[1]) + 0.5) * pitch, 1.15, 0.0, y - 0.15, y + 0.95, minf(2.6, pitch * 0.85), HouseSkin.rgb(int(f.frame) if f.get("modern", false) else 0x3a3d3e, 1.2), 0.0)
	if not flat: box.call(-w / 2 + 0.85, -d / 2 + 0.1, -d / 2 - 0.9, top - 0.6, top + 1.1, 0.75, HouseSkin.rgb(0x8d6a5c), 0.0)
	if f.has("tower"):
		var x: float = f.tower * (w / 2 - 0.75); var h := eave + 1.9; box.call(x, 0.75, -2.2, g + 0.1, h, 2.9, col, 0.3); var tip: Vector3 = at.call(x, h + 4.1, -0.75); var p := [[-1.8, 1.1], [1.8, 1.1], [1.8, -2.6], [-1.8, -2.6]].map(func(a: Array) -> Vector3: return at.call(x + a[0], h, a[1]))
		for i in 4: var m: Vector3 = (p[i] + p[(i + 1) % 4]) / 2; S.poly([p[i], p[(i + 1) % 4], tip], Vector3(m.x - tip.x, 0.9, m.z - tip.z).normalized(), "metal", HouseSkin.rgb(0x5f706a), [0, 0, 2, 0, 1, 3], 1.0, 0.25)
## The body of a hedge or a board fence: there at any distance, inside the real one when that is on show
func _run(l: Dictionary, S: HouseSkin) -> void:
	var q: Array = RUNS[l.id]; var u: float = q[0] / 2; var n: float = q[2] / 2; var h: float = q[1]; var M := Transform3D(Basis(Vector3.UP, l.yaw) * l.get("s", 1.0), Vector3(l.x, l.y, l.z)); var uv := [0.0, 0.0, q[0] * 1024, 0.0, q[0] * 1024, h * 1024, 0.0, h * 1024]; var ao := [0.45, 0.45, 0.85, 0.85] if q[3] == 11 else [0.7, 0.7, 0.95, 0.95]; var col := HouseSkin.rgb(q[4]); var p := func(x: float, y: float, z: float) -> Vector3: var o := M * Vector3(x, 0, z); return Vector3(o.x, l.y + y, o.z)
	for s: int in [1, -1]: S.flat([p.call(-u, 0, n * s), p.call(u, 0, n * s), p.call(u, h, n * s), p.call(-u, h, n * s)], Vector3(M.basis.z.x * s, 0, M.basis.z.z * s), q[3], col, uv, ao, 0.2)
	if q[2] > 0.1: S.flat([p.call(-u, h, n), p.call(u, h, n), p.call(u, h, -n), p.call(-u, h, -n)], Vector3.UP, q[3], col, uv, 1.0, 0.1)
## Lines painted on the ground: courts and parking places
func marks() -> HouseSkin:
	var S := HouseSkin.new()
	for m: Array in plan.marks: var P := StreetHouse.Face.new(m[0], m[1], m[2]); var w: float = m[3]; var d: float = m[4]; var y := GROUND + 0.012; S.flat([P.at(-w / 2, y, -d / 2), P.at(w / 2, y, -d / 2), P.at(w / 2, y, d / 2), P.at(-w / 2, y, d / 2)], Vector3.UP, 9, Vector3(186, 184, 176), [0, 0, w * 1280, 0, w * 1280, d * 1280, 0, d * 1280], 1.0, 0.5)
	return S
## A car as seen from a hundred metres or more: its own outline from the side, cut from the lightest model, with glass above the belt
func car(r: Dictionary) -> HouseSkin:
	const N := 9; const BELT := 0.92; const W := 0.84; var S := HouseSkin.new(); var p: PackedVector3Array = r.pos; var ix: PackedInt32Array = r.ix; var z0 := 1e9; var z1 := -1e9; var zs := []; var top := []; var paint := Vector3(255, 0, 255); var glass := Vector3(30, 36, 40)
	for v in p: z0 = minf(z0, v.z); z1 = maxf(z1, v.z)
	for i in N + 1:
		var z := z0 + 0.03 + (z1 - z0 - 0.06) * i / N; var y := 0.55
		for t in range(0, ix.size(), 3):
			for e in 3:
				var a := p[ix[t + e]]; var b := p[ix[t + (e + 1) % 3]]; var u := (z - a.z) / (b.z - a.z) if b.z != a.z else -1.0
				if u >= 0 and u <= 1 and absf(a.x + (b.x - a.x) * u) < 0.5: y = maxf(y, a.y + (b.y - a.y) * u)
		zs.append(z); top.append(y)
	var half := func(y: float) -> float: return W - (y - BELT) * 0.32 if y > BELT else W
	for i in N:
		var a: float = zs[i]; var b: float = zs[i + 1]; var A: float = top[i]; var B: float = top[i + 1]; var l := CityMesh.hyp(b - a, B - A); var screen := absf(B - A) > 0.17 and maxf(A, B) > BELT + 0.15; var ha: float = half.call(A); var hb: float = half.call(B); S.flat([Vector3(-ha, A, a), Vector3(ha, A, a), Vector3(hb, B, b), Vector3(-hb, B, b)], Vector3(0, (b - a) / l, (A - B) / l), 11 if screen else 13, glass if screen else paint, SQUARE, 0.9, 0.15)
		for e: int in [-1, 1]:
			var lo := minf(A, BELT); var hi := minf(B, BELT); S.flat([Vector3(e * W, 0.3, a), Vector3(e * W, 0.3, b), Vector3(e * W, hi, b), Vector3(e * W, lo, a)], Vector3(e, 0, 0), 13, paint, SQUARE, 0.75, 0.15)
			if maxf(A, B) > BELT + 0.1: S.flat([Vector3(e * W, lo, a), Vector3(e * W, hi, b), Vector3(e * hb, maxf(hi, B - 0.07), b), Vector3(e * ha, maxf(lo, A - 0.07), a)], Vector3(e * 0.95, 0.31, 0), 11, glass, SQUARE, 0.9, 0.15)
	for e: Array in [[zs[0], -1, top[0]], [zs[N], 1, top[N]]]: S.flat([Vector3(-W, 0.3, e[0]), Vector3(W, 0.3, e[0]), Vector3(W, e[2], e[0]), Vector3(-W, e[2], e[0])], Vector3(0, 0, e[1]), 13, paint, SQUARE, 0.8, 0.15)
	for z: float in [z0 + 0.72, z1 - 0.76]:
		for e: int in [-1, 1]: var x := e * (W + 0.01); S.flat([Vector3(x, 0, z - 0.31), Vector3(x, 0, z + 0.31), Vector3(x, 0.6, z + 0.26), Vector3(x, 0.6, z - 0.26)], Vector3(e, 0, 0), 11, Vector3(20, 21, 22), SQUARE, 0.6, 0.15)
	return S
## The four walls of a house modelled as a whole, with its windows found from the panes in them
static func openings(w: float, d: float, h: float, glass: Dictionary) -> Array:
	var F: Array = [[-w / 2, 0.0, 0.0, w], [w / 2, -d, PI, w], [-w / 2, -d, -PI / 2, d], [w / 2, 0.0, PI / 2, d]].map(func(q: Array) -> Dictionary: return {"x": q[0], "z": q[1], "yaw": q[2], "w": q[3], "y0": 0.0, "h": h, "holes": []}); var p: PackedVector3Array = glass.pos; var ix: PackedInt32Array = glass.ix
	for i in range(0, ix.size(), 3):
		var v := [p[ix[i]], p[ix[i + 2]], p[ix[i + 1]]].map(func(q: Vector3) -> Vector3: return q - Vector3(0, 0, d / 2)); var n: Vector3 = (v[1] - v[0]).cross(v[2] - v[0]).normalized()
		if absf(n.y) > 0.3: continue
		for f: Dictionary in F:
			var c := cos(f.yaw); var s := sin(f.yaw)
			if n.x * s + n.z * c < 0.9 or absf((v[0].x - f.x) * s + (v[0].z - f.z) * c) > 0.7: continue
			var u := v.map(func(q: Vector3) -> float: return (q.x - f.x) * c - (q.z - f.z) * s); var y := v.map(func(q: Vector3) -> float: return q.y); var q := [u.min() - 0.08, u.max() + 0.08, y.min() - 0.08, y.max() + 0.08]
			while true:
				var k: int = f.holes.find_custom(func(o: Array) -> bool: return o[0] < q[1] and o[1] > q[0] and o[2] < q[3] and o[3] > q[2])
				if k < 0: break
				var o: Array = f.holes.pop_at(k); q = [minf(o[0], q[0]), maxf(o[1], q[1]), minf(o[2], q[2]), maxf(o[3], q[3])]
			f.holes.append(q)
	return F
