class_name BakedMap
extends Node3D
## A finished map, drawn and collided with. maps/make.gd makes them.

class Air extends SimEnv:
	var map: BakedMap
	func ground(x: float, z: float) -> float: return map.height(x, z)
	func collide(x: float, y: float, z: float, r: float) -> SimEnv.Contact: return map.collide(x, y, z, r)

const HALF := 1024.0
const N := 2049
const SHADOW_R := 92.0
var HIGH := 210.0 # how far up-sun shadows are looked for; towers throw them a long way, so more in the city
var d: Dictionary
var id := ""
var sky_name := ""
var quality := "medium" # the sky is smaller on low, and the ground sharper on high
var aux: Image
var aux_tex: ImageTexture
var splat: PackedByteArray
var splat_tex: ImageTexture
var h: PackedFloat32Array
var mats := Mats.new()
var grid := Colliders.new()
var env: SimEnv
var named := {}
var sun_dir: Vector3
var chunks: Array = []
var lods: Array[ArrayMesh] = []
var species: Array = []
var stand: Node3D
var trees: PackedFloat64Array
var tree_grid := {}
var near_trees: PackedInt32Array
var near_at := Vector3(1e9, 0, 0)
var props: Array = []
var covers: Array = []
var disc: MeshInstance3D
var sky: MeshInstance3D
var near_boxes: Array = []
var trunks: Array = []
var shadow_cam: Camera3D
var shadow_px := 3072
var cast_root := Node3D.new()

## Reach of a mesh from its middle
static func ball(m: Mesh) -> float:
	var c := m.get_aabb().get_center(); var r := 0.0
	for p: Vector3 in m.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]: r = maxf(r, p.distance_to(c))
	return r
static func xf(m: Array) -> Transform3D: return Transform3D(Vector3(m[0], m[1], m[2]), Vector3(m[4], m[5], m[6]), Vector3(m[8], m[9], m[10]), Vector3(m[12], m[13], m[14]))

var plain := false # for tests of the rules: no sky, no grass
var plain_glass := false # windows that reflect nothing yet, for maps/photograph.gd
var _t0 := 0
## Load times, one line per stage
func stage(n: String) -> void: print("load %s %d ms" % [n, Time.get_ticks_msec() - _t0]); _t0 = Time.get_ticks_msec()

var fight := false # there will be traffic
var land := LandMap.new()
var light: SkyLight
var sky_photo: SkyPhoto
## A map made in Godot, with the models it is furnished with
func _finished(dir: String) -> void:
	land = Store.res(dir + "land.res"); var look: Dictionary = Store.res(dir + "look.res").all; d = Store.res("models/common.res").all.duplicate(); d.merge(look, true); d.merge(Store.res("models/%s.res" % look.woods).all); h = land.height; roads = land.roads
	for k: String in ["pad", "seed", "hills", "rim"]: d[k] = land.layout[k]
	d.real = land.layout.get("survey", false)
	if land.layout.has("city"): d.city = land.layout.city
func open(map: String, sky_id: String) -> void:
	_t0 = Time.get_ticks_msec()
	var dir := map + "/"; id = map; sky_name = sky_id
	_finished(dir)
	var up := "sky/" + sky_id + ("-low" if quality == "low" and Store.has("sky/%s-low.res" % sky_id) else "")
	light = Store.res(up + ".res"); sky_photo = Store.res("sky/%s.res" % light.pictures)
	if quality == "high" and d.has("high"): d.merge(d.high, true)
	HIGH = 460.0 if d.has("city") else 210.0
	if fight: Driving.Streets.begin(self)
	sun_dir = light.sun_dir; add_child(cast_root)
	dress()
	stage("files"); _ground(dir); stage("ground"); _statics(); stage("buildings"); _trees(dir); stage("trees"); _props(); stage("props"); if not plain: _cover(dir); stage("grass"); _sky(); stage("sky")
	_boxes(); stage("boxes")
	env = Air.new(); env.map = self; var wd: Array[float] = [d.wind[0], d.wind[1], d.wind[2]]; env.wind = wd; env.gust = d.gust
	shadow_cam = Camera3D.new(); shadow_cam.projection = Camera3D.PROJECTION_ORTHOGONAL; shadow_cam.size = SHADOW_R * 2.0; shadow_cam.near = 1.0; shadow_cam.far = HIGH * 2.0; shadow_cam.cull_mask = 2
	for p in [["tEnv", ImageTexture.create_from_image(sky_photo.mirror)], ["sunDir", sun_dir], ["sunCol", light.sun_color * light.sun_power], ["fill", light.fill], ["skyBack", light.back], ["fogDensity", light.haze], ["fogColor", light.fog], ["uWind", Vector2(d.wind[0], d.wind[2]) * 0.35], ["uEye", Vector4()], ["shadowPx", Vector2.ONE / shadow_px]]: mats.share(p[0], p[1])

func show_mesh(m: Mesh, mt: Material, at: Transform3D, to: Node = self, casts := true, two := false, cut_from: Dictionary = {}) -> MeshInstance3D:
	var i := MeshInstance3D.new(); i.mesh = m; i.material_override = mt; i.transform = at; i.layers = 1; to.add_child(i)
	if casts:
		var c := MeshInstance3D.new(); c.mesh = m; c.layers = 2; c.material_override = mats.caster(two, mats.picture(cut_from.map) if cut_from.get("cut", 0.0) > 0.0 else null, cut_from.get("cut", 0.0)); i.add_child(c)
	return i

## Makes every shared material whose pictures are here. In the browser only those are downloaded that this map, or a war on it, can show.
func dress() -> void:
	for k in d.materials: if not named.has(k) and _here(d.materials[k]): named[k] = mats.surface(d.materials[k])
func _here(m: Dictionary) -> bool: return ["map", "normal", "rmap", "mmap", "aomap"].all(func(x: String) -> bool: return m[x] == null or mats.tex.has(m[x].id) or Store.has("tex/%s.res" % m[x].id))
## A list of saved pieces, in the map's own materials or ones of their own
func pieces(list: Array, to: Node) -> void:
	for s in list:
		var own: bool = s.mat is Dictionary; var m: Dictionary = s.mat if own else d.materials[s.mat]; var mt: Material
		if own:
			var k := JSON.stringify(s.mat)
			if not named.has(k): named[k] = mats.surface(s.mat)
			mt = named[k]
		else: mt = named[s.mat]
		show_mesh(s.g, mt, xf(s.M), to, s.get("cast", true), m.two, m)
var building_meshes := {}
func show_building(g: ArrayMesh, mat: String, to: Node) -> Node3D: var m: Dictionary = d.materials[mat]; return show_mesh(g, named[mat], Transform3D(), to, true, m.two, m)
func _statics() -> void:
	for mat: String in land.built: var g := ArrayMesh.new(); g.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, land.built[mat]); building_meshes[mat] = g; show_building(g, mat, self)
	var st := Node3D.new(); st.position = home(); add_child(st); pieces(d.stand, st); stand = st
	var wires := land.wires
	if wires.is_empty(): return
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = wires; var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_LINES, a)
	var l := mats.file("line"); l.set_shader_parameter("color", Color(0.007, 0.007, 0.0048, 0.45)); show_mesh(m, l, Transform3D(), self, false)

# ---- ground
## The land past the edge, where roads begin and end. Surveyed maps carry on flat.
func _outside(x: float, z: float) -> float:
	var s := int(d.seed); var hills: float = d.hills; var r := sqrt(x * x + z * z); var y := Rand.fbm(x / 620 + 7, z / 620, 3, s) * hills + Rand.fbm(x / 130, z / 130 + 3, 2, s + 9) * hills * 0.11
	y += Rand.smooth(900, 3200, r) * d.rim * (0.75 + 0.9 * Rand.vnoise(x / 700, z / 700, s + 20)) + Rand.smooth(700, 1300, r) * Rand.fbm(x / 340, z / 340, 3, s + 30) * hills * 0.6
	if id == "kesten" or id == "station" or id == "oldtown": y *= 1 - (1 - Rand.smooth(1250, 2300, absf(x))) * (1 - Rand.smooth(1250, 2400, -z)) * (1 - Rand.smooth(1150, 1700, z))
	var at := Vector2(340, -4400) if id == "lowlands" or id == "fields" else Vector2(0, -2200) if id == "works" or id == "yard" else Vector2.ZERO
	if at.y == 0 or z > -900: return y
	var t := (-900 - z) / (-900 - at.y); var side := absf(x - at.x * minf(1, t)); var wide := 420 + 700 * minf(1, t); return y * (1 - 0.93 * Rand.smooth(0, 0.35, t) * (1 - Rand.smooth(wide, wide + 900, side)) * (1 - Rand.smooth(1.7, 2.6, t)))
func height(x: float, z: float) -> float: return 0.02 if city and absf(z - 100) < 260 and city.deck(x, z) else bed(x, z)
## The ground itself, under any bridge
func bed(x: float, z: float) -> float:
	if (absf(x) > HALF or absf(z) > HALF) and d.has("rim") and not d.get("real", false): return _outside(x, z)
	var fx := clampf(x + HALF, 0.0, 2047.999); var fz := clampf(z + HALF, 0.0, 2047.999); var i := int(fx); var j := int(fz); var u := fx - i; var v := fz - j; var o := j * N + i
	return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + N] * (1 - u) + h[o + N + 1] * u) * v
func ground(x: float, z: float) -> float: return height(x, z)
## ---- what the rules ask about the ground
var dynamic: Array = []; var eye := Vector3.ZERO; var focus: Variant = null; var view_planes: Array[Plane] = []; var spot: Variant = null; var destruction: Object = null; var city: Object = null; var scorch := PackedVector4Array(); var scorch_i := 0
var roads: Array = [] # {pts, width, paved}
var aux_px: PackedByteArray: get = _aux_px
var gain: float: get = _gain
var home_at: PackedFloat64Array: get = _home_at
var heading: float: get = _heading
var _aux_all := PackedByteArray()
func _aux_px() -> PackedByteArray:
	if _aux_all.is_empty(): _aux_all = aux.get_data().slice(0, 2048 * 2048 * 4)
	return _aux_all
func _gain() -> float: return light.gain
func _heading() -> float: return (spot if spot != null else d.pad).yaw
func _home_at() -> PackedFloat64Array: var p: Dictionary = spot if spot != null else d.pad; return PackedFloat64Array([p.x, height(p.x, p.z), p.z])
func floor_(x: float, z: float, y: float) -> float: return bed(x, z) if city and y < -0.55 else height(x, z)
func normal(x: float, z: float, e := 1.0) -> PackedFloat64Array:
	var nx := height(x - e, z) - height(x + e, z); var nz := height(x, z - e) - height(x, z + e); var l := sqrt(nx * nx + 4 * e * e + nz * nz); return PackedFloat64Array([nx / l, 2 * e / l, nz / l])
## True when no ground is in the way between two points
func clear(a: PackedFloat64Array, b: PackedFloat64Array) -> bool:
	var L := sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[2] - a[2]) * (b[2] - a[2])); var n := maxi(2, ceili(L / 6))
	for i in range(1, n):
		var t := float(i) / n
		if a[1] + (b[1] - a[1]) * t < height(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t): return false
	return true
func sees(a: PackedFloat64Array, b: PackedFloat64Array) -> bool: return clear(a, b) and not grid.blocked(a, b)
## Whether leaves hide something at b from somebody at a
func leafy(a: PackedFloat64Array, b: PackedFloat64Array) -> bool:
	var dx := a[0] - b[0]; var dz := a[2] - b[2]; var L := sqrt(dx * dx + dz * dz); L = L if L > 0 else 1.0; var R := minf(70, L) / 2; var ux := dx / L; var uz := dz / L
	for i in around(b[0] + ux * R, b[2] + uz * R, R):
		var o := i * 8; var x := trees[o] - b[0]; var z := trees[o + 2] - b[2]; var s := x * ux + z * uz
		if int(trees[o + 5]) == 4 or down.has(i) or s < 0 or s > R * 2: continue
		var y := b[1] + (a[1] - b[1]) * s / L
		if y > trees[o + 1] + trees[o + 6] * 0.2 and y < trees[o + 1] + trees[o + 6] * 0.95 and absf(x * uz - z * ux) < trees[o + 7] * 0.75: return true
	return false
## 0 to 1: how deep a point is inside leaves. Only near where gather() was last called.
func foliage(x: float, y: float, z: float) -> float:
	var k := 0.0
	for t in trunks:
		var cx: float = (x - t[0]) / t[5]; var cy: float = (y - (t[1] + t[3] * 0.62)) / (t[3] * 0.42); var cz: float = (z - t[2]) / t[5]; var q := sqrt(cx * cx + cy * cy + cz * cz)
		if q < 0.8: k = maxf(k, 1 - q / 0.8)
	return k
func in_view(p: PackedFloat64Array, r: float) -> bool: var c := Vector3(p[0], p[1], p[2]); return c.distance_to(eye) < 14 or seen(view_planes, c, r)
func in_bounds(x: float, z: float) -> bool: return absf(x) < HALF + 250 and absf(z) < HALF + 250
func add_scorch(x: float, z: float, r: float) -> void:
	if scorch.is_empty(): scorch.resize(24)
	scorch[scorch_i % 24] = Vector4(x, z, r, Rand.hash2(x * 10, z * 10) * 6.28); scorch_i += 1; mats.share("uScorch", scorch)
func damage(p: PackedFloat64Array, size: float, by := "you") -> void:
	var R := clampf(0.95 * pow(size, 0.6), 0.6, 9); var was: int = homes().hit
	if destruction: destruction.blast(p, R)
	if city: city.blast(p, R)
	fell(p, R); var more: int = homes().hit - was
	if more > 0 and destruction: destruction.blame["theirs" if by == "theirs" else "ours"] += more
var _mown: Array = []
## Where drones take off: the map's own pad (null), or one put up nearer the fight for a mission. That one gets the grass trodden flat.
func set_out(at: Variant) -> void:
	if at == null and spot == null: return
	spot = at; stand.position = home(); var a := _aux_px(); var fresh := []
	for m in _mown: a[m[0]] = m[1]
	if at != null:
		var x := roundi(float(at.x)) + 1024; var z := roundi(float(at.z)) + 1024
		for j in range(-11, 12):
			for i in range(-11, 12):
				var q := sqrt(i * i + j * j); var u := x + i; var v := z + j
				if q <= 11 and u >= 0 and v >= 0 and u < 2048 and v < 2048: var o := (v * 2048 + u) * 4 + 2; fresh.append([o, a[o]]); a[o] = int(a[o] * clampf((q - 6) / 5, 0, 1))
	_mown = fresh; _aux_all = a; aux = Image.create_from_data(2048, 2048, false, Image.FORMAT_RGBA8, a); aux.generate_mipmaps(); aux_tex.update(aux)
# ---- trees going over: how far each has tipped, how fast, and which way
var down := {}
var toppling: Array = []
func fallen(i: int) -> bool: return down.has(i)
## Knock over the trees a blast opening a hole of radius R would break, away from it
func fell(p: PackedFloat64Array, R: float) -> void:
	for i in around(p[0], p[2], R * 2 + 1):
		var o := i * 8; var hh := trees[o + 6]
		if down.has(i) or p[1] > trees[o + 1] + hh or p[1] < trees[o + 1] - 2: continue
		var x := trees[o] - p[0]; var z := trees[o + 2] - p[2]; var q := sqrt(x * x + z * z)
		if q > R * clampf(9 / hh, 0.7, 1.7) or (R < 1.3 and hh > 7): continue
		down[i] = [0.02, 0.0, atan2(x, z) if q > 0.05 else trees[o + 4]]; toppling.append(i); _impostor(i, false)
func _impostor(i: int, on: bool) -> void:
	if far_trees == null: return
	var T := far_trees.get_instance_transform(i); T.origin.x = species[int(trees[i * 8 + 5])].size * trees[i * 8 + 3] if on else 0.0; far_trees.set_instance_transform(i, T)
func _topple(dt: float) -> void:
	if toppling.is_empty(): return
	toppling = toppling.filter(func(i: int) -> bool:
		var t: Array = down[i]; t[1] += 14.7 / maxf(3, trees[i * 8 + 6]) * sin(t[0] + 0.06) * dt; t[0] += t[1] * dt
		if t[0] < 1.5: return true
		t[0] = 1.5; return false)
	near_at.x += 99.0 # their shadows move too
func standing(tag: String) -> float: return destruction.standing_tag(tag) if destruction else 0.0
func homes() -> Dictionary:
	var o := _homes()
	if city:
		o.total += city.homes.size()
		for s in city.homes: o.hit += int(s.hit); o.lost += int(s.lost)
	return o
func _homes() -> Dictionary: return destruction.homes() if destruction else {"total": land.homes.size(), "hit": 0, "lost": 0, "ours": 0, "theirs": 0}
func collapse(dt: float) -> void:
	if destruction: destruction.update(dt)
	if city: city.step(dt)
	_topple(dt)
func rebuild() -> void:
	if destruction: destruction.reset()
	if city: city.reset()
	var was := down.keys(); down = {}; toppling = []
	for i in was: _impostor(i, true)
	scorch.clear(); scorch.resize(24); mats.share("uScorch", scorch)
## Mud, going by how it sounds underfoot
func wet(x: float, z: float) -> bool: return maxf(absf(x), absf(z)) <= 1020 and splat[((roundi(z) + 1024) * 2048 + roundi(x) + 1024) * 4 + 1] > 127
func home() -> Vector3: var p := _home_at(); return Vector3(p[0], p[1], p[2])

func _grid_mesh(st: int) -> ArrayMesh:
	var n := 128 / st; var w := n + 3; var p := PackedVector3Array(); var uv := PackedVector2Array(); var ix := PackedInt32Array()
	for j in range(-1, n + 2):
		for i in range(-1, n + 2): p.append(Vector3(clampi(i, 0, n) * st, 0, clampi(j, 0, n) * st)); uv.append(Vector2(st, 1.0 if i < 0 or j < 0 or i > n or j > n else 0.0))
	for j in w - 1:
		for i in w - 1: var o := j * w + i; ix.append_array([o, o + 1, o + w, o + 1, o + w + 1, o + w])
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_INDEX] = ix; var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a); return m

var height_tex: ImageTexture; var ground_mat: ShaderMaterial
func _ground(dir: String) -> void:
	height_tex = ImageTexture.create_from_image(Image.create_from_data(N, N, false, Image.FORMAT_RF, h.to_byte_array()))
	splat = land.cover; var si := Image.create_from_data(2048, 2048, false, Image.FORMAT_RGBA8, splat); si.generate_mipmaps(); splat_tex = ImageTexture.create_from_image(si)
	aux = Image.create_from_data(2048, 2048, false, Image.FORMAT_RGBA8, Store.res(dir + "shade-%s.res" % sky_name).ground); aux.generate_mipmaps(); aux_tex = ImageTexture.create_from_image(aux)
	for st in [1, 4, 16]: lods.append(_grid_mesh(st))
	var inc := Mats.include("terrain"); var m := mats.add("t" + str(d.real) + str(d.has("city")), "shader_type spatial;\nrender_mode unshaded;\n" + ("#define REAL\n" if d.real else "") + ("#define CITY\n" if d.has("city") else "") + inc); var o := mats.add("to", "shader_type spatial;\nrender_mode unshaded;\n#define OUTER\n" + inc); ground_mat = m; var gain := []; var alb := mats.stack(d.albedo); var det := mats.stack(d.detail)
	for g in d.gain7: gain.append(Vector3(g[0], g[1], g[2]))
	var sc := []; sc.resize(24); sc.fill(Vector4())
	for q in [m, o]:
		for p in [["tHeight", height_tex], ["tAlb", alb], ["tDet", det], ["tSplat", splat_tex], ["tAux", aux_tex], ["uGain", gain], ["uScorch", sc], ["furrow", Vector2(-sin(0.31), cos(0.31))]]: q.set_shader_parameter(p[0], p[1])
	for z in range(-1024, 1024, 128):
		for x in range(-1024, 1024, 128):
			var lo := 1e9; var hi := -1e9
			for j in range(0, 129, 8):
				for i in range(0, 129, 8): var y := h[(z + 1024 + j) * N + x + 1024 + i]; lo = minf(lo, y); hi = maxf(hi, y)
			var i := show_mesh(lods[2], m, Transform3D(Basis(), Vector3(x, 0, z)), self, false); i.custom_aabb = AABB(Vector3(0, lo - 12, 0), Vector3(128, hi - lo + 16, 128)); i.sorting_offset = -4000.0
			chunks.append([i, x, z, height(x + 64, z + 64), 2])
	if d.real: m.set_shader_parameter("tPhoto", mats.picture(d.photo))
	show_mesh(land.horizon, mats.surface(d.outerMat) if d.real else o, Transform3D(), self, false).sorting_offset = -4500.0

# ---- trees
var far_trees: MultiMesh = null
func _trees(dir: String) -> void:
	trees = land.trees
	for s in d.species:
		var e := {"height": s.height, "size": s.size, "crown": s.crown, "sets": [], "shade": []}
		var parts := [[s.branches, mats.surface(s.bark, ["TREE"]), mats.caster(false, null, 0.0, s.height), s.branches]]
		if s.leaf != null:
			var lm := mats.surface(s.leaf, ["TREE", "LEAF"] + (["FACE"] if s.leaf.face != null else [])); lm.set_shader_parameter("leafK", 1.0)
			if s.leaf.face != null: lm.set_shader_parameter("tFace", mats.picture(s.leaf.face))
			parts.append([s.leaves, lm, mats.caster(true, mats.picture(s.leaf.map), s.leaf.cut, s.height), s.shade])
		for p in parts:
			p[1].set_shader_parameter("treeH", s.height)
			for lit in 2:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = p[0] if lit == 0 else p[3]; mm.instance_count = 340; mm.visible_instance_count = 0
				var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.material_override = p[1] if lit == 0 else p[2]; i.layers = 1 + lit; i.custom_aabb = AABB(Vector3(-1e4, -1e3, -1e4), Vector3(2e4, 2e3, 2e4)); add_child(i); (e.sets if lit == 0 else e.shade).append(mm)
		species.append(e)
	var n := trees.size() / 8; var buf := PackedFloat32Array(); buf.resize(n * 12)
	for i in n:
		var o := i * 8; var x := trees[o]; var y := trees[o + 1]; var z := trees[o + 2]; var s := trees[o + 3]; var sp := int(trees[o + 5]); var e: Dictionary = species[sp]; var k := i * 12
		buf[k] = x; buf[k + 1] = y + e.height / 2.0 * s; buf[k + 2] = z; buf[k + 3] = e.size * s; buf[k + 4] = trees[o + 4]; buf[k + 5] = sp; buf[k + 6] = 0.8 + Rand.hash2(i, 7) * 0.4; buf[k + 7] = Rand.hash2(i, 9); buf[k + 11] = 0.0
		if absf(x) < HALF and absf(z) < HALF:
			var c := floori((x + 4096) / 16) * 1024 + floori((z + 4096) / 16)
			if not tree_grid.has(c): tree_grid[c] = PackedInt32Array()
			tree_grid[c].append(i)
	var fm := mats.file("far_tree"); fm.set_shader_parameter("tMap", mats.picture(d.far)); fm.set_shader_parameter("tN", mats.picture(d.farn)); fm.set_shader_parameter("species", float(d.species.size()))
	far_trees = _packed(buf, n, _quad(), fm).multimesh

func _quad() -> ArrayMesh:
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = PackedVector3Array([Vector3(-.5, .5, 0), Vector3(.5, .5, 0), Vector3(-.5, -.5, 0), Vector3(.5, -.5, 0)]); a[Mesh.ARRAY_TEX_UV] = PackedVector2Array([Vector2(0, 1), Vector2(1, 1), Vector2(0, 0), Vector2(1, 0)]); a[Mesh.ARRAY_INDEX] = PackedInt32Array([0, 1, 2, 2, 1, 3]); var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a); return m
## Many copies whose twelve placement numbers mean whatever the shader says they mean
func _packed(buf: PackedFloat32Array, n: int, mesh: Mesh, mt: Material) -> MultiMeshInstance3D:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = mesh; mm.instance_count = n; mm.buffer = buf
	var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.material_override = mt; i.layers = 1; i.custom_aabb = AABB(Vector3(-1e4, -1e3, -1e4), Vector3(2e4, 2e3, 2e4)); add_child(i); return i

func around(x: float, z: float, r: float) -> PackedInt32Array:
	var out := PackedInt32Array()
	for a in range(floori((x - r + 4096) / 16), floori((x + r + 4096) / 16) + 1):
		for b in range(floori((z - r + 4096) / 16), floori((z + r + 4096) / 16) + 1):
			if tree_grid.has(a * 1024 + b): out.append_array(tree_grid[a * 1024 + b])
	return out

static func seen(view: Array[Plane], c: Vector3, r: float) -> bool:
	for p in view:
		if p.distance_to(c) > r: return false
	return true

func _trees_update(cam: Vector3, view: Array[Plane]) -> void:
	var moved := Vector2(cam.x - near_at.x, cam.z - near_at.z).length() >= 3.0
	if moved:
		near_at = cam; near_trees = PackedInt32Array()
		for i in around(cam.x, cam.z, 66.0):
			if Vector2(trees[i * 8] - cam.x, trees[i * 8 + 2] - cam.z).length() <= 66.0: near_trees.append(i)
	var n := PackedInt32Array(); n.resize(species.size()); var c := n.duplicate()
	for i in near_trees:
		var o := i * 8; var sp := int(trees[o + 5]); var e: Dictionary = species[sp]; var s := trees[o + 3]; var at := Vector3(trees[o], trees[o + 1], trees[o + 2]); var lie: Variant = down.get(i); var vis := seen(view, at + Vector3(0, e.height * s / 2.0, 0), e.size * s * (0.72 if lie == null else 1.3))
		if not vis and not moved: continue
		var t := Transform3D(Basis(Vector3.UP, trees[o + 4]).scaled(Vector3.ONE * s), at)
		if lie != null: t.basis = Basis(Vector3(cos(lie[2]), 0, -sin(lie[2])), lie[0]) * t.basis
		if vis and n[sp] < 340:
			for m in e.sets: m.set_instance_transform(n[sp], t)
			n[sp] += 1
		if moved and c[sp] < 340:
			for m in e.shade: m.set_instance_transform(c[sp], t)
			c[sp] += 1
	for k in species.size():
		for m in species[k].sets: m.visible_instance_count = n[k]
		if moved:
			for m in species[k].shade: m.visible_instance_count = c[k]

# ---- props
func _props() -> void:
	for id2: String in land.props:
		for p: Dictionary in d.props[id2]:
			var all: Array = land.props[id2]; var mt := mats.surface(p.mat); var big := 0.0; var r := ball(p.mesh)
			if id2 == "shrub_03": all = range(p.part, all.size(), 4).map(func(i: int) -> Transform3D: return all[i]) # four kinds of bush, taken in turn
			for t: Transform3D in all: big = maxf(big, r * t.basis.x.length() * p.at.basis.x.length())
			for t: Transform3D in all:
				var n := show_mesh(p.mesh, mt, t * p.at, self, not p.mat.transparent, p.mat.two, p.mat); n.visibility_range_end = maxf(90, big * 330)
				if n.get_child_count(): n.get_child(0).visibility_range_end = (55.0 if big < 1.3 else SHADOW_R * 1.5) + HIGH # small things cast no shadow you could see further off
				props.append(n)

var lens := false
## Through a long lens it is the spot looked at that counts, not where the camera is
func _props_lens(p: Vector3) -> void:
	if focus == null and not lens: return
	var was := lens; lens = focus != null
	for n: MeshInstance3D in props:
		if not n.has_meta("far"): n.set_meta("far", n.visibility_range_end)
		var far: float = n.get_meta("far")
		if lens != was: n.visibility_range_end = 0.0 if lens else far
		n.layers = 1 if not lens or n.global_position.distance_to(p) < far else 0

# ---- grass
const COVER := [
	{"def": "#define BLADE\n#define RAD 18.\n#define FADE .55\n#define SWAY .22\n#define COVER (ax.b*open_)\n#define SIZE (mix(.26,.46,dry)*(.6+.7*fract(iO.w*7.31))*(.7+.6*vn(w*.22)))\n", "R": 18.0, "n": 1.0, "seed": 5, "near": 7.0, "gone": [16.0, 34.0], "rough": 0.72},
	{"def": "#define TUFT\n#define RAD 78.\n#define FADE .6\n#define SWAY .16\n#define COVER (ax.b*open_)\n#define SIZE (mix(.75,1.05,dry)*(.65+.7*fract(iO.w*7.31))*(.75+.5*vn(w*.22)))\n", "R": 78.0, "n": 1.25, "seed": 6, "near": 0.0, "gone": [110.0, 200.0], "rough": 0.85},
	{"def": "#define FERN\n#define RAD 34.\n#define FADE .7\n#define SWAY .1\n#define COVER (smoothstep(.45,.85,sp.a)*.8*(1.-smoothstep(.1,.4,sp.r))*(1.-step(.2,ax.a)))\n#define SIZE (1.1+1.3*fract(iO.w*7.31))\n", "R": 34.0, "n": 1.0 / 240.0, "seed": 20, "near": 0.0, "gone": [50.0, 90.0], "rough": 1.0}]
var grass := 22000
func _cover(dir: String) -> void:
	for i in d.cover.size():
		var c: Dictionary = d.cover[i]; var o: Dictionary = COVER[mini(i, 2)]; var R: float = o.R; var count := roundi(grass * o.n); var r := Rand.Rng.new(o.seed + maxi(0, i - 2)); var cells := []; cells.resize(144)
		for k in 144: cells[k] = PackedFloat32Array()
		for k in count: var x := r.next() * R * 2; var z := r.next() * R * 2; var a := r.next() * 6.28; var w := r.next(); cells[mini(11, int(z / (R / 6))) * 12 + mini(11, int(x / (R / 6)))].append_array(PackedFloat32Array([x, z, a, w, 0, 0, 0, 0, 0, 0, 0, 0]))
		var m := mats.add("g" + str(mini(i, 2)), "shader_type spatial;\nrender_mode unshaded, cull_disabled, skip_vertex_transform;\n" + ("#define ARID\n" if d.arid and i < 2 else "") + o.def + Mats.include("cover")); var gm: Dictionary = c.mat
		for p in [["tHeight", height_tex], ["tSplat", splat_tex], ["tAux", aux_tex], ["rough", gm.rough], ["color", Vector3(gm.color[0], gm.color[1], gm.color[2])], ["tMap", mats.picture(gm.map)], ["tMask", mats.picture(gm.alpha)]]:
			if p[1] != null: m.set_shader_parameter(p[0], p[1])
		if c.has("uGreen"): m.set_shader_parameter("uGreen", Vector3(c.uGreen[0], c.uGreen[1], c.uGreen[2])); m.set_shader_parameter("uDryC", Vector3(c.uDryC[0], c.uDryC[1], c.uDryC[2]))
		var shapes := []; var made := []
		for s in c.shapes: shapes.append(s)
		for k in 144: made.append(_packed(cells[k], cells[k].size() / 12, shapes[0], m) if cells[k].size() else null)
		var sets := made.map(func(n: MultiMeshInstance3D) -> Array:
			if n == null or shapes.size() < 2: return []
			var far := MultiMesh.new(); far.transform_format = MultiMesh.TRANSFORM_3D; far.mesh = shapes[1]; far.instance_count = n.multimesh.instance_count; far.buffer = cells[made.find(n)]; return [n.multimesh, far])
		var was := []; was.resize(144); covers.append({"sets": sets, "o": o, "m": m, "shapes": shapes, "cells": made, "was": was})

## Which patches of grass are out, and where each one is. Godot leaves out those that are out of view, so this only has to be gone through again once the camera has moved by part of a patch.
func _cover_update(cam: Vector3, look: Vector3) -> void:
	var up := cam.y - height(cam.x, cam.z)
	for c in covers:
		var o: Dictionary = c.o; var R: float = o.R; var w := R / 6.0; var keep := 1.0 - smoothstep(float(o.gone[0]), float(o.gone[1]), up); var here := Vector2(cam.x, cam.z); var mid := here + Vector2(look.x, look.z) * R * 0.55; var slack := w * 0.25
		if keep != c.get("keep"): c.keep = keep; c.m.set_shader_parameter("uGone", Vector4(keep, 0, 0, 0))
		var out := keep > 0.0
		if out == c.get("out") and (not out or (mid.distance_to(c.mid) < slack and here.distance_to(c.here) < slack)): continue
		c.out = out; c.mid = mid; c.here = here; var on := {}; var near := {}
		if out:
			var reach := R + w * 0.71 + slack; var close := float(o.near) + w * 0.71 + slack
			for j in range(floori((mid.y - reach) / w), floori((mid.y + reach) / w) + 1):
				for i in range(floori((mid.x - reach) / w), floori((mid.x + reach) / w) + 1):
					var at := Vector2((i + 0.5) * w, (j + 0.5) * w)
					if at.distance_to(mid) > reach: continue
					var k := posmod(j + 6, 12) * 12 + posmod(i + 6, 12)
					if at.distance_to(here) < close: near[k] = true
					if on.has(k): on[k].append(at)
					else: on[k] = [at]
		for k in 144:
			var n: MultiMeshInstance3D = c.cells[k]
			if n == null: continue
			var l: Variant = on.get(k)
			n.visible = l != null
			if l == null: continue
			if c.was[k] != l:
				c.was[k] = l; var half := w * 0.5 + 1.2; var box := AABB()
				for i in l.size(): var at: Vector2 = l[i]; var one := AABB(Vector3(at.x - half, height(at.x, at.y) + 0.3 - half, at.y - half), Vector3.ONE * half * 2); box = one if i == 0 else box.merge(one)
				n.custom_aabb = box
			if c.shapes.size() > 1:
				# one set of copies for each shape: giving a set another shape makes Godot read all of it back from the graphics card
				var s: MultiMesh = c.sets[k][0 if near.has(k) else 1]
				if n.multimesh != s: n.multimesh = s

# ---- sky
func _sky() -> void:
	var b := BoxMesh.new(); b.size = Vector3.ONE * 2; var m := mats.file("sky"); m.set_shader_parameter("tSky", ImageTexture.create_from_image(sky_photo.photo)); m.set_shader_parameter("skyFlip", 1.0)
	sky = show_mesh(b, m, Transform3D(), self, false); sky.custom_aabb = AABB(Vector3.ONE * -1e4, Vector3.ONE * 2e4); sky.sorting_offset = -9000.0
	if light.disc_dir:
		var q := QuadMesh.new(); q.size = Vector2.ONE * 2160; var s := mats.file("sun"); s.set_shader_parameter("c", light.disc_color); disc = show_mesh(q, s, Transform3D(), self, false); s.render_priority = -10

# ---- things to hit
func _boxes() -> void:
	var all := boxes_from(land.walls, land.kinds)
	for b in all: grid.add(b)
	if not land.layout.get("peace", false): destruction = Destruction.new(self, all); add_child(destruction)
	if d.has("city"): city = load("res://world/city.gd").new(self); stage("city"); if destruction: city.throw_piece = destruction.throw_piece; city.on_dust = func(p: PackedFloat64Array, k: float) -> void: destruction.on_dust.call(p, k); destruction.stock(["brick", "concrete", "wood", "steel"])
static func boxes_from(f: PackedFloat64Array, kinds: Array) -> Array:
	var out := []
	for i in f.size() / 17:
		var o := i * 17; var b := Colliders.Box.new(); b.c = f.slice(o, o + 3); b.h = f.slice(o + 3, o + 6); b.m = f.slice(o + 6, o + 15); b.r = f[o + 15]; b.what = kinds[int(f[o + 16])]; out.append(b)
	return out
func gather(x: float, z: float) -> void:
	near_boxes = grid.near(x, z, 5.0); trunks = []
	for b in dynamic:
		if sqrt((b.c[0] - x) * (b.c[0] - x) + (b.c[2] - z) * (b.c[2] - z)) < b.r + 6: near_boxes.append(b)
	for i in around(x, z, 10.0):
		var o := i * 8
		if not down.has(i) and Vector2(trees[o] - x, trees[o + 2] - z).length() < 10.0: trunks.append([trees[o], trees[o + 1], trees[o + 2], trees[o + 6], 0.0 if int(trees[o + 5]) == 5 else 0.2 * trees[o + 3], trees[o + 7]])
func collide(x: float, y: float, z: float, r: float) -> SimEnv.Contact:
	var best: SimEnv.Contact = null
	for b in near_boxes:
		var c := Colliders.sphere_box(b, x, y, z, r)
		if c and (best == null or c.depth > best.depth): best = c
	for t in trunks:
		if t[4] == 0.0 or y > t[1] + t[3] * 0.8: continue
		var dx: float = x - t[0]; var dz: float = z - t[2]; var q := sqrt(dx * dx + dz * dz); var R: float = t[4] * clampf(1.15 - (y - t[1]) / t[3], 0.3, 1.15) + r
		if q < R and (best == null or R - q > best.depth): var l := q if q > 0.0 else 1.0; best = SimEnv.Contact.new(dx / l, 0.0, dz / l, R - q, "tree", null)
	return best

func _process(_dt: float) -> void: pass

## Everything that depends on where the camera is
var on_lap := Callable() # called after each part of a frame, for timing
func took(n: String) -> void:
	if on_lap.is_valid(): on_lap.call(n)
func update(t: float, cam: Camera3D) -> void:
	var real := cam.global_position; var p := real; var look := -cam.global_basis.z; var view := cam.get_frustum(); view_planes = view
	if focus != null: p = Vector3(focus.at[0], focus.at[1], focus.at[2]).lerp(real, 1.0 / focus.m)
	eye = p
	for c in chunks:
		var dx := maxf(maxf(c[1] - p.x, 0.0), p.x - c[1] - 128); var dz := maxf(maxf(c[2] - p.z, 0.0), p.z - c[2] - 128); var q := Vector3(dx, dz, maxf(0.0, p.y - c[3] - 20) * 0.7).length(); var l := 0 if q < 130 else (1 if q < 520 else 2)
		if c[4] != l: c[4] = l; c[0].mesh = lods[l]
	took("land"); _trees_update(p, view); took("trees"); _cover_update(p, look); took("grass"); _props_lens(p); took("props")
	if city: city.update(p); took("city")
	if sky: sky.position = real
	if disc: disc.position = real + light.disc_dir * 6000.0; disc.look_at(real, Vector3.UP, true)
	mats.share("uTime", t); mats.share("uLook", Vector2(look.x, look.z)); mats.share("uEye", Vector4(p.x, p.y, p.z, 1.0 if focus != null else 0.0))

## Where the shadow map looks from: ahead of the camera, moved in whole pixels so edges do not crawl. With a long lens it is round what the lens looks at, and wider the more of the ground is in the picture, in coarse steps so edges do not swim.
func aim_shadow(cam: Camera3D) -> void:
	var look := -cam.global_basis.z; var l := Vector2(look.x, look.z).length(); l = l if l > 0.0 else 1.0; var f := 34.0 * minf(1.0, l * 1.4); var c := Vector3(eye.x + look.x / l * f, 0, eye.z + look.z / l * f); var wide := 1.0
	if focus != null:
		c = Vector3(focus.at[0], 0, focus.at[2]); wide = 4.0; var need := Vector3(focus.at[0], focus.at[1], focus.at[2]).distance_to(cam.global_position) * 0.9 / float(focus.m)
		for k in [1.0, 1.6, 2.6]:
			if SHADOW_R * k > need: wide = k; break
	c.y = height(c.x, c.z); var R := SHADOW_R * wide; var H := HIGH * wide; shadow_cam.size = R * 2.0; shadow_cam.far = H * 2.0
	if mats.shared.get("far") != H * 2.0: mats.share("far", H * 2.0)
	var px := R * 2.0 / shadow_px; var rt := Vector3.UP.cross(sun_dir).normalized(); var up := sun_dir.cross(rt); var a := c.dot(rt); var b := c.dot(up); c += rt * (roundf(a / px) * px - a) + up * (roundf(b / px) * px - b)
	shadow_cam.global_transform = Transform3D(Basis(rt, up, sun_dir), c + sun_dir * H)
	var v := Projection(shadow_cam.global_transform.affine_inverse()); var o := Projection(Vector4(0.5 / R, 0, 0, 0), Vector4(0, 0.5 / R, 0, 0), Vector4(0, 0, -1.0 / (H * 2 - 1), 0), Vector4(0.5, 0.5, -1.0 / (H * 2 - 1), 1)); mats.share("shadowM", o * v)
func _notification(what: int) -> void:
	if what != NOTIFICATION_PREDELETE: return
	if has_meta("streets_task"): WorkerThreadPool.wait_for_task_completion(get_meta("streets_task"))
	if city: city.let_go(); city = null
