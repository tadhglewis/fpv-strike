class_name CityHouses
## The modelled houses of Kesten and what stands in its streets.
## Every house comes ready made from the bake, packed by itself, and is unpacked as the eye comes near it. Close by, a window is one of many copies of the same window; further off each house is one light mesh with its windows in it; beyond that it is a few triangles in a block shared with its neighbours, which is there from the start, so nothing is ever missing.

const FLOATS := 20
const REACH := [72.0, 115.0]
const KEEP := [140.0, 185.0]
const PART := [16.0, 60.0, 200.0]
const CARS := [9.0, 34.0, 90.0, 420.0]
const FAR := {"mesh": 95, "shrub-a": 130, "shrub-b": 130, "shrub-c": 95, "sand-edge": 80, "bed-edge": 130, "rider": 60, "bin": 90, "hoop": 60, "bench": 120, "bicycle": 90, "hedge-low": 150}
## These throw no wide shadow of their own: they are low, or their block does it
const QUIET := ["mesh", "shrub-a", "shrub-b", "shrub-c", "sand-edge", "bed-edge", "rider", "bin", "hoop", "bench", "bicycle", "hedge-low", "hedge", "fence", "cage", "goal", "climber", "path-lamp", "ping-pong"]
const CELL := 256.0
const GROUND := 0.13
const SIGNS := 400
const FINE := 24.0

class House:
	var i: int; var id: int; var x: float; var z: float; var yaw: float; var w: float; var d: float; var h: float; var seed_: int; var tile: int; var cell: Block; var from: int; var to: int; var file: int; var off: int; var size: int; var full: int
	var got := false; var near: ArrayMesh; var light: ArrayMesh; var kinds: PackedInt32Array; var parts: PackedFloat32Array; var signs: PackedFloat32Array; var parts0: PackedFloat32Array; var signs0: PackedFloat32Array
	var node: MeshInstance3D; var ghost: MeshInstance3D; var close: MeshInstance3D; var shown := 2; var slot := 0; var frame: CityMesh.Frame; var asked := false
class Block:
	var x: float; var z: float; var houses: Array[House] = []; var loose: Array[CityBreaks.Stray] = []; var mesh: MeshInstance3D; var cast: MeshInstance3D; var ix: PackedByteArray; var wide: int; var near := false; var hid := {}; var dark := {}
## What stands in a square of 32 m of street, piled by kind, so that most of it can be handed over at once
class Lot:
	var lo := Vector3.ONE * 1e9; var hi := Vector3.ONE * -1e9; var kinds := {}; var bufs := {}
class Pool:
	var mm: MultiMesh; var glass: MultiMesh; var shade: MultiMesh; var fine: MultiMesh; var nodes: Array = []; var buf := PackedFloat32Array(); var was := 0
class Model:
	var id: int; var x: float; var y: float; var z: float; var yaw: float; var slot := 0; var lods: Array = []; var nodes: Array = []; var target: CityBreaks.Target; var shown := -1

var c: City; var d: StreetMap; var group := Node3D.new(); var stale := false
var all: Array[House] = []; var blocks: Array[Block] = []; var strays: Array[CityBreaks.Stray] = []; var loose: Array[CityBreaks.Stray] = []; var by_id := {}; var models: Array[Model] = []; var parts := {}; var pools := {}; var targets_ := {}
var _start: PackedInt32Array; var _body: PackedFloat64Array; var _street := {}; var _mats := {}; var _files := {}; var _asked := {}; var _last := Vector3(1e9, 0, 0); var _todo: Array = []; var _put := 0; var _boards: MultiMesh; var _fine_at := Vector3(1e9, 0, 0); var _fine_cam: Camera3D; var _fine_vp: SubViewport; var _fine_casts: Array = []; var surf: Texture2DArray; var bump: Texture2DArray; var _models_near := {}

func _init(city: City) -> void:
	c = city; d = Store.res("city/street.res"); var row := d.houses; var at := d.pieces; var from := d.spans; _start = d.starts; _body = d.bodies
	for i in row.size() / 10:
		var h := House.new(); var o := i * 10; h.i = i; h.id = int(row[o]); h.x = row[o + 1]; h.z = row[o + 2]; h.yaw = row[o + 3]; h.w = row[o + 4]; h.d = row[o + 5]; h.h = row[o + 6]; h.seed_ = int(row[o + 7]); h.tile = int(row[o + 8]); o = i * 4; h.file = at[o]; h.off = at[o + 1]; h.size = at[o + 2]; h.full = at[o + 3]; h.from = from[i * 2]; h.to = from[i * 2 + 1]; all.append(h)
		if not by_id.has(h.id): by_id[h.id] = []
		by_id[h.id].append(h)
	for q: Dictionary in d.squares:
		var b := Block.new(); b.x = q.x; b.z = q.z; blocks.append(b)
		for i: int in q.houses: var h := all[i]; h.cell = b; b.houses.append(h)
	var L := d.things
	for i in L.size() / 12:
		var o := i * 12; var s := CityBreaks.Stray.new(); s.id = d.names[int(L[o])]; s.i = i; s.key = i; s.x = L[o + 3]; s.y = L[o + 4] + 0.7; s.z = L[o + 5]; s.a = _tone(int(L[o + 8])); s.b = _tone(int(L[o + 9])); s.p = L.slice(o + 3, o + 6); s.q = Quaternion(Vector3.UP, L[o + 6]); s.size = L[o + 7]; loose.append(s); blocks[int(L[o + 1])].loose.append(s)
		if L[o + 2]:
			strays.append(s); s.box = c.solid[int(L[o + 10])] if L[o + 10] >= 0 else null; var g := Vector2i(floori(s.x / 16), floori(s.z / 16))
			if not _street.has(g): _street[g] = []
			_street[g].append(s)
	if not c.plain: _draw_all()
static func _tone(k: int) -> Color: return Color(((k >> 16) & 255) / 255.0, ((k >> 8) & 255) / 255.0, (k & 255) / 255.0, 0)
## y of what stands about is the height a blast is measured to, p its foot
## What stands within r metres, in the order of the list; whatever has been moved already is looked at wherever it is now
func strays_near(x: float, z: float, r: float, moved: Dictionary) -> Array:
	var out := []
	for i in range(floori((x - r) / 16), floori((x + r) / 16) + 1):
		for j in range(floori((z - r) / 16), floori((z + r) / 16) + 1):
			for s: CityBreaks.Stray in _street.get(Vector2i(i, j), []):
				if not moved.has(s): out.append(s)
	out.append_array(moved.keys()); out.sort_custom(func(a: CityBreaks.Stray, b: CityBreaks.Stray) -> bool: return a.i < b.i); return out

# ---- houses as things to break

func body_of(h: House) -> CityBreaks.Body:
	var f := _body; var o := _start[h.i]; var q := {"w": f[o], "d": f[o + 1], "eave": f[o + 2], "roof": d.roofs[int(f[o + 3])], "rise": f[o + 4], "floors": [], "faces": []}; var n := int(f[o + 5]); o += 6
	for i in n: q.floors.append(f[o + i])
	o += n; n = int(f[o]); o += 1
	for i in n:
		var e := {"x": f[o], "z": f[o + 1], "yaw": f[o + 2], "w": f[o + 3], "y0": f[o + 4], "holes": []}; var m := int(f[o + 5]); o += 6
		for k in m: e.holes.append([f[o], f[o + 1], f[o + 2], f[o + 3]]); o += 4
		q.faces.append(e)
	return CityBreaks.Body.new(q)
## The houses of a plot. boxes: what stops a drone at each of them, in the order of the plot's volumes
func targets(id: int, boxes: Callable) -> Array:
	if targets_.has(id): return targets_[id]
	var out := []; var own: Array = boxes.call()
	for q in d.models:
		if int(q.id) != id: continue
		var t := CityBreaks.Target.new(); t.id = id; t.body = CityBreaks.Body.new(q.body); t.frame = CityMesh.Frame.new(q.x + sin(q.yaw) * q.body.d / 2, q.y, q.z + cos(q.yaw) * q.body.d / 2, q.yaw); t.seed_ = id; t.tile = int(q.tile); t.boxes = own[0] if own.size() else []; out.append(t)
		for m in models:
			if m.id == id: t.house = m
	if out.is_empty():
		var i := 0
		for h: House in by_id.get(id, []): var t := CityBreaks.Target.new(); t.id = id; t.body = body_of(h); h.frame = CityMesh.Frame.new(h.x, GROUND, h.z, h.yaw); t.frame = h.frame; t.seed_ = h.seed_; t.tile = h.tile; t.boxes = own[i] if i < own.size() else []; t.house = h; out.append(t); i += 1
	if out.size(): targets_[id] = out
	return out
## Told of a house's row in the table of blasts: 0 when it is whole again
func mark(t: CityBreaks.Target, slot: int) -> void:
	if t.house == null: return
	t.house.slot = slot; stale = true
	if t.house is House and not slot and t.house.parts0.size(): t.house.parts = t.house.parts0; t.house.signs = t.house.signs0; t.house.parts0 = PackedFloat32Array(); t.house.signs0 = PackedFloat32Array()
var _trims := {}
## Take away its loose parts (what is painted behind windows, names) where the test says so
func trim(t: CityBreaks.Target, gone: Callable) -> void:
	if c.plain or not t.house is House: return
	_trims[t.house] = [t, gone]; _trim(t.house)
func _trim(h: House) -> void:
	if not h.got or not _trims.has(h) or not h.slot: return
	var t: CityBreaks.Target = _trims[h][0]; var gone: Callable = _trims[h][1]
	if h.parts0.is_empty(): h.parts0 = h.parts; h.signs0 = h.signs
	var o := 0
	for k in h.kinds.size() / 2:
		var n := h.kinds[k * 2 + 1]
		if String(d.ids[h.kinds[k * 2]]).begins_with("room-"):
			for i in range(o, o + n): _drop(t, h.parts, i * FLOATS, 1, true, gone)
		o += n
	for i in h.signs.size() / FLOATS: _drop(t, h.signs, i * FLOATS, 0, false, gone)
func _drop(t: CityBreaks.Target, a: PackedFloat32Array, o: int, up: float, room: bool, gone: Callable) -> void:
	var l := t.into(PackedFloat64Array([a[o + 3], a[o + 7] + up, a[o + 11]]))
	if gone.call(l[0], l[1], l[2], room):
		for k in 3: a[o + k] = 0; a[o + 4 + k] = 0; a[o + 8 + k] = 0

# ---- drawing

## One of the baked meshes, straight onto the card
static func mesh_from(n: int, ni: int, box: PackedFloat32Array, v: PackedByteArray, at: PackedByteArray, ix: PackedByteArray, kit := false) -> ArrayMesh:
	var f := Mesh.ARRAY_FORMAT_VERTEX | (Mesh.ARRAY_FORMAT_TEX_UV2 if kit else Mesh.ARRAY_FORMAT_COLOR) | Mesh.ARRAY_FORMAT_TEX_UV | Mesh.ARRAY_FORMAT_CUSTOM0 | Mesh.ARRAY_FORMAT_CUSTOM1 | Mesh.ARRAY_FORMAT_INDEX | Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT | Mesh.ARRAY_FLAG_COMPRESS_ATTRIBUTES | RenderingServer.ARRAY_FLAG_FORMAT_CURRENT_VERSION
	var m := ArrayMesh.new(); m.set("_surfaces", [{"primitive": Mesh.PRIMITIVE_TRIANGLES, "format": f, "vertex_data": v, "attribute_data": at, "vertex_count": n, "index_data": ix, "index_count": ni, "aabb": AABB(Vector3(box[0], box[1], box[2]), Vector3(box[3], box[4], box[5])), "uv_scale": Vector4(64, 64, 1, 1)}]); return m
## The "whole" ones never leave a dot out, which only leaves, scattered dirt and broken houses need. A graphics card can then skip what stands behind a wall instead of lighting all of it first
func mat(kind: String, slot := 0) -> ShaderMaterial:
	var k := kind + str(slot)
	if _mats.has(k): return _mats[k]
	var defs := {"solid": ["cull_disabled", ""], "part": ["cull_disabled", "#define KIT\n"], "glass": ["cull_back, blend_mix, depth_draw_never", "#define GLASS\n"], "part-glass": ["cull_back, blend_mix, depth_draw_never", "#define KIT\n#define GLASS\n"], "paint": ["cull_disabled", "#define PAINT\n"], "shade": ["cull_disabled", ""], "whole": ["cull_disabled", "#define WHOLE\n"], "whole-shade": ["cull_disabled", "#define WHOLE\n"], "part-shade": ["cull_disabled", "#define KIT\n"]}; var q: Array = defs[kind]
	var m := c.w.mats.add("house-" + kind, "shader_type spatial;\nrender_mode unshaded, %s;\n%s%s" % [q[0], q[1], Mats.include("city_house_caster" if "shade" in kind else "city_house")]); m.set_shader_parameter("tSurf", surf); m.set_shader_parameter("tBump", bump); m.set_shader_parameter("tBreak", c.breaks.tex); m.set_shader_parameter("uSlot", float(slot)); c.lit(m)
	for p in _late: m.set_shader_parameter(p, _late[p])
	_mats[k] = m; return m
var _late := {}
func _share(k: String, v: Variant) -> void:
	_late[k] = v
	for m in _mats.values(): m.set_shader_parameter(k, v)
func _node(m: Mesh, mt: Material, layers: int, to: Node) -> MeshInstance3D: var i := MeshInstance3D.new(); i.mesh = m; i.material_override = mt; i.layers = layers; to.add_child(i); return i
## A mesh in the space of a house that has a row in the table, with its shadow
func put(m: ArrayMesh, slot: int, to: Node) -> Node3D: var n := _node(m, mat("solid", slot), 1, to); _node(m, mat("shade", slot), 2, n); return n
## A house as it falls: all of it in one piece that can lean
func copy_of(t: CityBreaks.Target, slot: int) -> Node3D:
	var g := Node3D.new()
	if t.house is Model: put(t.house.lods[1][0], slot, g); return g
	var h: House = t.house
	if h == null or not _unpack(h): return g
	put(h.near, slot, g); var inv := t.xf().affine_inverse(); var o := 0
	for k in h.kinds.size() / 2:
		var id: String = d.ids[h.kinds[k * 2]]; var n := h.kinds[k * 2 + 1]; var mesh: Mesh = parts.get(id + "/1/solid")
		if mesh:
			var mm := _multi(mesh, n); var b := h.parts.slice(o * FLOATS, (o + n) * FLOATS)
			for i in n: b[i * FLOATS + 15] = slot / 255.0
			mm.buffer = b; var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.material_override = mat("part"); i.transform = inv; g.add_child(i)
		o += n
	return g
func _multi(m: Mesh, n: int) -> MultiMesh: var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true; mm.use_custom_data = true; mm.mesh = m; mm.instance_count = n; return mm
func _many(mm: MultiMesh, mt: Material, layers: int) -> MultiMeshInstance3D: var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.material_override = mt; i.layers = layers; i.custom_aabb = AABB(Vector3(-2048, -100, -2048), Vector3(4096, 400, 4096)); group.add_child(i); return i

func _draw_all() -> void:
	c.group.add_child(group); group.add_child(c.breaks.group); _lay_out(); surf = c.w.mats.stack(c.look.tex.surf); bump = c.w.mats.stack(c.look.tex.bump)
	parts = d.parts
	for i in blocks.size():
		var q: Dictionary = d.squares[i]; var b := blocks[i]
		if q.mesh == null: continue
		b.ix = q.ix; b.wide = q.wide; b.mesh = _node(q.mesh, mat("whole"), 1, group); b.cast = _node(q.mesh.duplicate(), mat("whole-shade"), 2, group) # its own triangles: houses are left out of one at other times than of the other
	_node(d.marks, mat("paint"), 1, group)
	for q in d.models:
		var m := Model.new(); m.id = int(q.id); m.x = q.x; m.y = q.y; m.z = q.z; m.yaw = q.yaw; models.append(m)
		m.lods = q.lods
		for l in m.lods:
			var n := _node(l[0], mat("solid"), 1, group); n.transform = Transform3D(Basis(Vector3.UP, m.yaw), Vector3(m.x, m.y, m.z)); n.visible = false; _node(l[0], mat("shade"), 6, n); m.nodes.append(n)
			if l[1]: _node(l[1], mat("glass"), 1, n)
	var qm := QuadMesh.new(); qm.size = Vector2.ONE; _boards = _multi(qm, SIGNS); _boards.visible_instance_count = 0; var bm := c.w.mats.file("city_boards"); bm.set_shader_parameter("tMap", c.w.mats.picture(c.look.tex.boards)); c.lit(bm); _many(_boards, bm, 1)
func _pool(id: String, k: int) -> Pool:
	var name := "%s/%d" % [id, k]
	if pools.has(name): return pools[name]
	var p: Pool = null
	if parts.has(name + "/solid"):
		p = Pool.new(); p.mm = _multi(parts[name + "/solid"], 24); p.nodes.append(_many(p.mm, mat("part"), 1))
		if parts.has(name + "/glass"): p.glass = _multi(parts[name + "/glass"], 24); p.nodes.append(_many(p.glass, mat("part-glass"), 1))
		if id in d.names and not id in QUIET and (k > 0 or not id in CityBreaks.CARS): p.shade = p.mm; p.nodes.append(_many(p.mm, mat("part-shade"), 2))
	if p: # empty until _send fills it: Godot would draw the places nobody has filled in yet, with whatever was in memory
		p.mm.visible_instance_count = 0
		if p.glass: p.glass.visible_instance_count = 0
		for i in p.nodes: i.visible = false
	pools[name] = p; return p
static func _record(s: CityBreaks.Stray) -> PackedFloat32Array: var B := Basis(s.q).scaled(Vector3.ONE * (0.0 if s.gone else s.size)); return PackedFloat32Array([B.x.x, B.y.x, B.z.x, s.p[0], B.x.y, B.y.y, B.z.y, s.p[1], B.x.z, B.y.z, B.z.z, s.p[2], s.a.r, s.a.g, s.a.b, s.slot / 255.0, s.b.r, s.b.g, s.b.b, 0])
var lots := {}; var _lot_of := {}
func _lay_out() -> void:
	for o in loose:
		var k := Vector2i(floori(o.x / 32), floori(o.z / 32)); var l: Lot = lots.get(k)
		if l == null: l = Lot.new(); lots[k] = l
		if not l.kinds.has(o.id): l.kinds[o.id] = []; l.bufs[o.id] = PackedFloat32Array()
		var v := Vector3(o.x, o.y, o.z); l.lo = l.lo.min(v); l.hi = l.hi.max(v); l.kinds[o.id].append(o); l.bufs[o.id].append_array(_record(o)); _lot_of[o] = l
## Something was pushed about or burnt
func touch(o: CityBreaks.Stray) -> void:
	stale = true; var l: Lot = _lot_of.get(o)
	if l == null: return
	var v := Vector3(o.x, o.y, o.z); l.lo = l.lo.min(v); l.hi = l.hi.max(v); var r := _record(o); var a: PackedFloat32Array = l.bufs[o.id]; var i: int = l.kinds[o.id].find(o) * FLOATS
	for k in FLOATS: a[i + k] = r[k]
	l.bufs[o.id] = a
static func _level(car: bool, far: float, q: float) -> int:
	if car: return 0 if q < CARS[0] else (1 if q < CARS[1] else (2 if q < CARS[2] else (3 if q < CARS[3] else -1)))
	return -1 if q >= far else (0 if q < PART[0] else (1 if q < PART[1] else 2))
func _streets(eye: Vector3) -> void:
	for id in d.names:
		for k in 4:
			var p: Pool = pools.get("%s/%d" % [id, k])
			if p: p.buf = PackedFloat32Array()
	for l: Lot in lots.values():
		var a := (l.lo - eye).max(eye - l.hi).max(Vector3.ZERO).length()
		if a >= CARS[3]: continue
		var b := (l.hi - eye).abs().max((eye - l.lo).abs()).length()
		for id: String in l.kinds:
			var car := id in CityBreaks.CARS; var far: float = FAR.get(id, PART[2]); var k0 := _level(car, far, a)
			if k0 < 0: continue
			var buf: PackedFloat32Array = l.bufs[id]
			if k0 == _level(car, far, b):
				var p := _pool(id, k0)
				if p: p.buf.append_array(buf)
			else:
				var list: Array = l.kinds[id]
				for i in list.size():
					var o: CityBreaks.Stray = list[i]; var k := _level(car, far, Vector3(o.x, o.y, o.z).distance_to(eye))
					if k < 0: continue
					var p := _pool(id, k)
					if p: p.buf.append_array(buf.slice(i * FLOATS, i * FLOATS + FLOATS))

# ---- one house

## The packed pieces of a block of 128 m, or an empty array while they are on their way
func _piece(h: House) -> PackedByteArray:
	var name := "city/street_%s.bin" % d.files[h.file]
	if Store.got.has(name): _files[name] = Time.get_ticks_msec(); return Store.got[name].slice(h.off, h.off + h.size)
	if not Store.web():
		if not _files.has(name): _files[name] = FileAccess.open(Store.home() + name, FileAccess.READ)
		var f: FileAccess = _files[name]; f.seek(h.off); return f.get_buffer(h.size)
	if not _asked.has(name):
		var r := HTTPRequest.new(); _asked[name] = r; group.add_child(r); r.request_completed.connect(func(_res: int, code: int, _head: PackedStringArray, body: PackedByteArray) -> void:
			_asked.erase(name); r.queue_free()
			if code == 200: Store.got[name] = body; _files[name] = Time.get_ticks_msec(); stale = true)
		r.request(Store.root() + name)
	return PackedByteArray()
func _unpack(h: House) -> bool:
	if h.got: return true
	var z := _piece(h)
	if z.is_empty(): return false
	var b := z.decompress(h.full, FileAccess.COMPRESSION_ZSTD); var n := b.slice(0, 32).to_int32_array(); var box := b.slice(32, 80).to_float32_array(); var o := 80; var made := []
	for k in 2: var v := n[k * 2] * 8; var a := n[k * 2] * 16; var i := n[k * 2 + 1] * 2; made.append(mesh_from(n[k * 2], n[k * 2 + 1], box.slice(k * 6, k * 6 + 6), b.slice(o, o + v), b.slice(o + v, o + v + a), b.slice(o + v + a, o + v + a + i))); o += v + a + (i + 3 & ~3)
	h.near = made[0]; h.light = made[1]; h.kinds = b.slice(o, o + n[4] * 8).to_int32_array(); o += n[4] * 8; h.parts = b.slice(o, o + n[5] * FLOATS * 4).to_float32_array(); o += n[5] * FLOATS * 4; h.signs = b.slice(o, o + n[6] * FLOATS * 4).to_float32_array(); h.got = true; _trim(h); return true
func _free(h: House) -> void:
	h.got = false; h.near = null; h.light = null; h.parts = PackedFloat32Array(); h.signs = PackedFloat32Array(); h.parts0 = PackedFloat32Array(); h.signs0 = PackedFloat32Array(); h.kinds = PackedInt32Array()
	if h.node: h.node.queue_free(); h.node = null
	if h.ghost: h.ghost.queue_free(); h.ghost = null
	if h.close: h.close.queue_free(); h.close = null
## Metres from the eye to a house
static func _far(h: House, x: float, y: float, z: float) -> float:
	var k := cos(h.yaw); var q := sin(h.yaw); var dx := x - h.x; var dz := z - h.z; var u := maxf(0, absf(dx * k - dz * q) - h.w / 2); var v := dx * q + dz * k; v = maxf(0, maxf(v, -h.d - v)); var e := maxf(0, y - h.h); return sqrt(u * u + e * e + v * v)
## Leave a house out of its block, or put it back
func _span(m: MeshInstance3D, b: Block, h: House, on: bool) -> void: var a := h.from * b.wide; var n := (h.to - h.from) * b.wide; var px := PackedByteArray(); px.resize(n); RenderingServer.mesh_surface_update_index_region(m.mesh.get_rid(), 0, a, b.ix.slice(a, a + n) if on else px)
func _dress(h: House, k: int, eye: Vector3) -> void:
	h.shown = k; var b := h.cell; var out := k < 2
	if b.mesh and b.hid.has(h) != out:
		if out: b.hid[h] = true
		else: b.hid.erase(h)
		_span(b.mesh, b, h, not out)
	if b.cast and b.dark.has(h) != (h.slot > 0):
		if h.slot: b.dark[h] = true
		else: b.dark.erase(h)
		_span(b.cast, b, h, h.slot == 0)
	if not h.got: return
	if h.node == null: h.node = _node(null, null, 1, group); h.node.transform = Transform3D(Basis(Vector3.UP, h.yaw), Vector3(h.x, GROUND, h.z))
	h.node.visible = out
	if out: h.node.mesh = h.near if k == 0 else h.light; h.node.material_override = mat("solid", h.slot) if h.slot else mat("whole")
	# Throws the shadow close by, and the wide one too once the house is broken, as its block no longer does
	var fine := _far(h, eye.x, 0, eye.z) < FINE + 14
	if h.slot:
		if h.ghost == null: h.ghost = _node(h.light, null, 2, group); h.ghost.transform = h.node.transform
		h.ghost.material_override = mat("shade", h.slot)
	elif h.ghost: h.ghost.queue_free(); h.ghost = null
	# Close by it has to be the house as drawn: the light one's roof lies a little higher, and would shade the real one
	if fine:
		if h.close == null: h.close = _node(h.near, null, 4, group); h.close.transform = h.node.transform
		h.close.material_override = mat("shade", h.slot) if h.slot else mat("whole-shade")
	elif h.close: h.close.queue_free(); h.close = null

var worst := 0
func update(eye: Vector3) -> void:
	if c.plain: return
	var moved := _last.distance_squared_to(eye) >= 4
	if _turn: _turn = false; var t2 := Time.get_ticks_usec(); _streets(eye); _send(true); worst = maxi(worst, Time.get_ticks_usec() - t2); return # the street comes a frame after the houses
	if not moved and not stale and _todo.is_empty(): _aim(eye); return
	# A house or two in every frame, more after a jump to somewhere new; a frame does either that or the round of everything
	_put += 1
	if _todo.size() and _put % 3 and not stale:
		var t0 := Time.get_ticks_usec(); var most := 9000 if _todo.size() > 40 else 2200
		while _todo.size() and Time.get_ticks_usec() - t0 < most: var h: House = _todo.pop_back(); h.asked = false; _unpack(h)
		if _todo.is_empty(): stale = true
		return
	stale = false; _last = eye; var t1 := Time.get_ticks_usec(); var want := []; var signs := PackedFloat32Array()
	for id in pools:
		if pools[id] and not id.get_slice("/", 0) in d.names: pools[id].buf = PackedFloat32Array()
	for b in blocks:
		var gx := maxf(0, absf(b.x - eye.x) - CELL / 2 - 20); var gz := maxf(0, absf(b.z - eye.z) - CELL / 2 - 20); var gy := maxf(0, eye.y - 40); var gap := sqrt(gx * gx + gy * gy + gz * gz); var near := gap < KEEP[1]
		if near or b.near:
			for h in b.houses:
				var q := _far(h, eye.x, eye.y, eye.z); var k := 0 if q < REACH[0] else (1 if q < REACH[1] or h.slot else 2)
				if q < REACH[1] + 30 and not h.got: want.append([q, h])
				if h.got and q > KEEP[1] and not h.slot: _free(h); k = 2
				if not h.got: k = 2
				if k < 2 or h.shown < 2 or h.ghost or h.close or h.slot or h.cell.dark.has(h): _dress(h, k, eye)
				if k == 0: signs.append_array(_parts_of(h, q, eye))
		b.near = near
	want.sort_custom(func(a: Array, b: Array) -> bool: return a[0] > b[0]); _todo = want.map(func(a: Array) -> House: return a[1]); _send(false); var m := mini(SIGNS, signs.size() / FLOATS); signs.resize(SIGNS * FLOATS); _boards.buffer = signs; _boards.visible_instance_count = m; _show_models(eye); _fine_at.x = 1e9; _aim(eye); _turn = true; worst = maxi(worst, Time.get_ticks_usec() - t1)
## Its windows, doors and pipes go to the piles of their kinds; close up in full, otherwise the lighter ones
func _parts_of(h: House, q: float, eye: Vector3) -> PackedFloat32Array:
	var o := 0; var near := q < PART[0]; var s := h.slot / 255.0
	for k in h.kinds.size() / 2:
		var id: String = d.ids[h.kinds[k * 2]]; var n := h.kinds[k * 2 + 1]; var a := o * FLOATS; o += n; var lo := _pool(id, 1); var hi := _pool(id, 0) if near else null; var part := h.parts.slice(a, o * FLOATS)
		if h.slot:
			for i in n: part[i * FLOATS + 15] = s
		if not near:
			if lo: lo.buf.append_array(part)
			continue
		for i in n:
			var e := i * FLOATS; var dx := part[e + 3] - eye.x; var dy := part[e + 7] - eye.y; var dz := part[e + 11] - eye.z; var p := hi if dx * dx + dy * dy + dz * dz < PART[0] * PART[0] else lo
			if p: p.buf.append_array(part.slice(e, e + FLOATS))
	return h.signs
var _turn := false
func _send(street: bool) -> void:
	for id: String in pools:
		var p: Pool = pools[id]
		if p == null or (id.get_slice("/", 0) in d.names) != street: continue
		var n := p.buf.size() / FLOATS
		if n == 0 and p.was == 0: continue
		p.was = n
		for i in p.nodes: i.visible = n > 0
		for mm: MultiMesh in ([p.mm, p.glass] if p.glass else [p.mm]):
			if n > mm.instance_count: mm.instance_count = maxi(n, mm.instance_count * 2)
			if n: var b := p.buf.duplicate(); b.resize(mm.instance_count * FLOATS); mm.buffer = b
			mm.visible_instance_count = n
func _show_models(eye: Vector3) -> void:
	for m in models:
		var q := Vector3(m.x, m.y + 5, m.z).distance_to(eye); var k := 0 if q < 34 else (1 if q < 130 else 2)
		for i in 3:
			var n: MeshInstance3D = m.nodes[i]; n.visible = i == k; n.material_override = mat("solid", m.slot); n.get_child(0).material_override = mat("shade", m.slot)
			if n.get_child_count() > 1: n.get_child(1).material_override = mat("glass", m.slot)

# ---- the sun close up

## One finely drawn shadow picture of what stands round the eye: the shadow map of the whole view has 6 cm to a dot, coarser than a window frame, which made its edges into saws
func _aim(eye: Vector3) -> void:
	var at := Vector3(roundf(eye.x / 7) * 7, 6, roundf(eye.z / 7) * 7)
	if at == _fine_at: return
	_fine_at = at; var sun: Vector3 = c.w.sun_dir
	if _fine_vp == null:
		_fine_vp = SubViewport.new(); _fine_vp.use_hdr_2d = true; _fine_vp.size = Vector2i(2560, 2560); _fine_cam = Camera3D.new(); _fine_cam.projection = Camera3D.PROJECTION_ORTHOGONAL; _fine_cam.size = FINE * 2; _fine_cam.near = 1; _fine_cam.far = 110; _fine_cam.cull_mask = 4; var e := Environment.new(); e.background_mode = Environment.BG_COLOR; e.background_color = Color.WHITE; _fine_cam.environment = e; _fine_vp.add_child(_fine_cam); group.add_child(_fine_vp); _fine_cam.make_current(); _share("tSun", _fine_vp.get_texture()); _share("uSunOn", 1.0)
	_fine_cam.global_transform = Transform3D(Basis.looking_at(-sun, Vector3.UP), at + sun * 55); _fine_vp.render_target_update_mode = SubViewport.UPDATE_ONCE
	var v := Projection(_fine_cam.global_transform.affine_inverse()); _share("uSunM", Projection(Vector4(0.5 / FINE, 0, 0, 0), Vector4(0, 0.5 / FINE, 0, 0), Vector4(0, 0, -1.0 / 109, 0), Vector4(0.5, 0.5, -1.0 / 109, 1)) * v)
	# What stands in the street throws its shade there too
	var got := {}
	for b in blocks:
		if absf(b.x - at.x) > CELL / 2 + 50 or absf(b.z - at.z) > CELL / 2 + 50: continue
		for o in b.loose:
			if o.gone or CityMesh.hyp(o.p[0] - at.x, o.p[2] - at.z) > FINE + 6 or not parts.has(o.id + "/1/solid"): continue
			if not got.has(o.id): got[o.id] = PackedFloat32Array()
			got[o.id].append_array(_record(o))
	for id in _fine_pools:
		if not got.has(id): _fine_pools[id].visible_instance_count = 0
	for id in got:
		var b: PackedFloat32Array = got[id]; var n := b.size() / FLOATS
		if not _fine_pools.has(id): var mm := _multi(parts[id + "/1/solid"], maxi(32, n)); _many(mm, mat("part-shade"), 4); _fine_pools[id] = mm
		var mm: MultiMesh = _fine_pools[id]
		if mm.instance_count < n: mm.instance_count = n * 2
		b.resize(mm.instance_count * FLOATS); mm.buffer = b; mm.visible_instance_count = n
var _fine_pools := {}
