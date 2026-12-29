class_name Kitted
extends Node3D
## Who a soldier is, what he wears and what he carries. The parts of every outfit are in baked/war/soldiers.res; here each becomes
## one mesh with the weapons in it, shared by everyone who wears it. The drawing bends it: a small picture holds a row of turns and places for each man,
## so a man costs one draw, and one in the shadow map.

const JOBS := ["leader", "rifle", "gunner", "at", "medic", "marksman", "crew"]
## Dots in a man's row: a turn and a place for each of 20 joints, then gun, launcher and rocket, whose fourth number says whether they are there at all; last, whose colours body, gun, launcher and rocket wear
const WIDE := 47

## A weapon as others see it: something to show, to hide, and to leave lying about. In his hands it is drawn as part of the man; a duplicate() draws itself.
class Weapon extends Node3D:
	@export_storage var model := ""
	@export_storage var dye := 0
	@export_storage var level := 1
	func _notification(what: int) -> void:
		if what == NOTIFICATION_VISIBILITY_CHANGED: var k := _man(); if k: k.hands()
		elif what == NOTIFICATION_ENTER_TREE and _man() == null and get_child_count(true) < 2 and model != "": Kitted._alone(self)
	func _man() -> Kitted: var p := get_parent(); return p as Kitted if p is Kitted else (p.get_parent() as Kitted if p is Weapon and p.get_parent() is Kitted else null)

var type := ""
var load := ""
## Share of normal running speed he manages under this load
var pace := 1.0
var ours := false
## In his hands
var gun: Node3D
## Slung, unless he is about to fire it
var launcher: Node3D
var round: Node3D
## Where the wrists go and where shots leave: grip, support, muzzle, in the weapon's own space, nose along -z
var gun_hold: PackedVector3Array
var tube_hold: PackedVector3Array
## His row in the picture of turns, or -1 when nobody is going to look
var row := -1
var _key := ""; var _level := 1; var _tube := false; var _body: MultiMeshInstance3D; var _shade: MultiMeshInstance3D; var _knife: Node3D; var _hot := false

# ---------------------------------------------------------------- who is who
static var _joined := []
## What the i-th man of a squad does, and how much he carries. `r` is 0..1.
static func look_of(squad: Dictionary, i: int, r: float) -> Dictionary:
	var mix: Array = squad.mix if squad.get("mix") != null else data().mix; var t: String = mix[i % mix.size()]
	if t == "crew": return {"type": t, "load": "light"}
	if squad.get("load"): return {"type": t, "load": squad.load}
	# Those sent forward carry more than those who sit in a trench
	var on: Variant = squad.get("attack"); var a: bool = on != null and not (on is String and on == ""); return {"type": t, "load": "light" if r < (0.12 if a else 0.32) else ("medium" if r < (0.52 if a else 0.8) else "heavy")}
## The same for the next man made from this squad, counted here since they are made one by one.
static func next_look(squad: Dictionary, r: Callable) -> Dictionary:
	var e: Array = []
	for j: Array in _joined:
		if is_same(j[0], squad): e = j; break
	if e.is_empty(): e = [squad, 0]; _joined.append(e)
	var i: int = e[1]; e[1] = (i + 1) % maxi(1, int(squad.get("n", 1))); return look_of(squad, i, r.call())

## Without the soldier files, which is how the recorded battles in test/ were fought: no draws of chance for outfit and size, and the plain weapon
static var plain := false
## Off: nothing is drawn or worked out for drawing, as without a screen. null: decided by whether there is one.
static var drawn: Variant = null
static func make(w: Node3D, look: Dictionary, our: bool, r: Callable) -> Kitted:
	var k := Kitted.new(); var d := data(); k.type = look.type; k.load = look.load; k.pace = d.pace[k.load]; k.ours = our; var o := {}; var holds: Array = [d.plain.rifle, d.plain.launcher]
	if not plain:
		var v := int(floor(r.call() * (3 if k.type == "rifle" else 2))); k._key = "%s %s %s %d" % [k.type, k.load, "a" if our else "b", v]; o = d.outfits[k._key]; k.scale = Vector3.ONE * (0.965 + r.call() * 0.07); holds = [d.holds[o.gun], d.holds[o.launcher]]
	k.gun_hold = _hold(holds[0]); k.tube_hold = _hold(holds[1])
	for n: String in ["gun", "launcher", "round"]:
		var x := Weapon.new(); x.name = n; x.set_meta("hold", k.tube_hold if n == "launcher" else k.gun_hold); k.set(n, x)
		if o: x.model = o[n]; x.dye = _steel(o, o[n], 1)
	k.launcher.visible = false; k.launcher.add_child(k.round); k.add_child(k.gun); k.add_child(k.launcher); k._tube = k.type == "at"
	if not plain and (drawn if drawn != null else DisplayServer.get_name() != "headless"): k._show(w)
	return k
static func _hold(a: Array) -> PackedVector3Array: return PackedVector3Array(a.map(func(p: Array) -> Vector3: return Vector3(p[0], p[1], p[2])))
static func hold_of(weapon: Node) -> PackedVector3Array: return weapon.get_meta("hold") if weapon.has_meta("hold") else _hold(data().plain["launcher" if weapon.name == "launcher" else "rifle"])

# ---------------------------------------------------------------- the saved files
static var _d := {}
static func data() -> Dictionary:
	if _d.is_empty(): _d = Store.res("war/soldiers.res").all
	return _d
## True once the files are in memory. On the web `Store.fetch(host, "war", ["soldiers"])` comes first.
static func ready() -> bool: return not _d.is_empty()
## What need not be downloaded again: names as in Store.fetch
static func kept() -> Dictionary:
	var out := {}
	if ready(): out["war/soldiers"] = true
	if _pictures.size(): for t: String in _d.pictures.sheet + _d.pictures.normal + _d.pictures.print: out[t] = true
	return out

# ---------------------------------------------------------------- putting them together
static var _made := {}
## Weapons are dyed once for everybody with the same wood and paint, so their small parts keep the colours of whoever drew one first
static var _dyed := {}
static func _steel(o: Dictionary, n: String, l: int) -> int:
	var k := "%s %s %s %d" % [n, o.wood, o.paint, l]
	if not _dyed.has(k): _dyed[k] = int(o.row)
	return _dyed[k]
## One mesh out of several parts: [part, its slots and shade]
static func _join(list: Array) -> ArrayMesh:
	var p := PackedVector3Array(); var n := PackedVector3Array(); var uv := PackedVector2Array(); var hang := PackedFloat32Array(); var worn := PackedFloat32Array(); var ix := PackedInt32Array(); var at := 0
	for e: Array in list:
		var m: Dictionary = _d.meshes[e[0]]; var q: PackedVector3Array = m.p
		if String(e[0]).begins_with("gun_") and not String(e[0]).begins_with("gun_launcher"): q = Transform3D(Basis(), Vector3(0, 0, _d.ahead)) * q # hand-held guns sit further forward than they were modelled
		p.append_array(q); n.append_array(m.nor); uv.append_array(m.uv); hang.append_array(m.hang); worn.append_array(_d.shades[e[1]]); var i: PackedInt32Array = m.ix.duplicate()
		if at:
			for j in i.size(): i[j] += at
		ix.append_array(i); at += int(m.n)
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = n; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_CUSTOM0] = hang; a[Mesh.ARRAY_CUSTOM1] = worn; a[Mesh.ARRAY_INDEX] = ix
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_RGB_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT); return m
static func _wear(key: String, l: int, tubed: bool) -> ArrayMesh:
	var k := "%s %d %s" % [key, l, tubed]
	if not _made.has(k):
		var o: Dictionary = _d.outfits[key]; var e: Dictionary = o.lods[l]; var list := []
		for i in e.parts.size(): list.append([e.parts[i], e.worn[i]])
		for n: String in ([o.gun, o.launcher, o.round] if tubed else [o.gun]): list.append(["%s_%d" % [n, l], _d.meshes["%s_%d" % [n, l]].worn])
		_made[k] = _join(list)
	return _made[k]
## Makes the meshes of these looks before they are needed: [[look, ours], ...]. Otherwise each is made the first time somebody wears it.
static func warm(looks: Array, levels := [0, 1, 2]) -> void:
	data()
	for e: Array in looks:
		for v in (3 if e[0].type == "rifle" else 2):
			for l: int in levels: _wear("%s %s %s %d" % [e[0].type, e[0].load, "a" if e[1] else "b", v], l, e[0].type == "at")

# ---------------------------------------------------------------- the row of turns each man is drawn from
static var rows := PackedVector4Array()
static var stale := false
static var _free: Array[int] = []
static var _sheet: ImageTexture
static func _take() -> int:
	if _free.is_empty():
		var was := rows.size() / WIDE; var n := maxi(128, was * 2); rows.resize(n * WIDE); _sheet = null
		for i in range(n - 1, was - 1, -1): _free.append(i)
		if not RenderingServer.frame_pre_draw.is_connected(_hand_over): RenderingServer.frame_pre_draw.connect(_hand_over)
		if _set: _hand_over(true)
	return _free.pop_back()
## Once a frame, everybody's at once
static func _hand_over(all := false) -> void:
	if not stale and not all: return
	stale = false; var im := Image.create_from_data(WIDE, rows.size() / WIDE, false, Image.FORMAT_RGBAF, rows.to_byte_array())
	if _sheet: _sheet.update(im)
	else:
		_sheet = ImageTexture.create_from_image(im)
		for m: ShaderMaterial in _set.values(): m.set_shader_parameter("tSkin", _sheet)

# ---------------------------------------------------------------- cloth, skin and steel in one material
static var _set := {}
static var _for: WeakRef
static var _pictures := {}
static func _materials(mats: Mats) -> void:
	if _for and _for.get_ref() == mats: return
	_for = weakref(mats); var d := data();
	if _pictures.is_empty(): _pictures = {"tSheet": mats.stack(d.pictures.sheet), "tBump": mats.stack(d.pictures.normal), "tPrint": mats.stack(d.pictures.print), "tDye": ImageTexture.create_from_image(d.palette)}
	var b := []; var n: int = d.bones.size()
	for i in n + 3: var m: Array = d.bind[i] if i < n else [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; var j: int = d.drive[i] if i < n else 20 + i - n; b.append_array([Vector4(m[0], m[4], m[8], m[12]), Vector4(m[1], m[5], m[9], m[13]), Vector4(m[2], m[6], m[10], m[14]), Vector4(j * 2, 0, 0, 0)])
	_set = {"body": mats.file("soldier"), "shade": mats.file("soldier_shade"), "hot": mats.file("soldier_hot")}
	for m: ShaderMaterial in _set.values():
		m.set_shader_parameter("bind", b); m.set_shader_parameter("tSkin", _sheet)
		for k: String in _pictures: m.set_shader_parameter(k, _pictures[k])
		for k: String in mats.shared: m.set_shader_parameter(k, mats.shared[k])
	for i in d.knife.size(): var q: Dictionary = d.knife[i]; var m := mats.surface(Mats.plain(Color.WHITE, q.rough, {"color": q.color, "metal": q.metal})); _knives[i] = m; for k: String in mats.shared: m.set_shader_parameter(k, mats.shared[k])
	_knives.shade = mats.caster(false)
	for k: String in mats.shared: _knives.shade.set_shader_parameter(k, mats.shared[k])

## What the camera sees and what casts his shadow. It is a "many" of one only because that carries numbers of its own: `row`, or none and a `dye`. Numbers set on an instance run out at 256 things, or 64 on some phones.
static func _piece(m: Mesh, to: Node3D, box: AABB, man: int, dye := 0) -> Array:
	var out := []; var one := MultiMesh.new(); one.transform_format = MultiMesh.TRANSFORM_3D; one.use_custom_data = true; one.mesh = m; one.instance_count = 1; one.set_instance_transform(0, Transform3D.IDENTITY); one.set_instance_custom_data(0, Color(man + 1, dye, 0, 0))
	for i in 2: var x := MultiMeshInstance3D.new(); x.multimesh = one; x.layers = 1 + i; x.material_override = _set.body if i == 0 else _set.shade; x.custom_aabb = box; to.add_child(x, false, Node.INTERNAL_MODE_BACK); out.append(x)
	return out
func _show(w: Node3D) -> void:
	row = _take(); _materials(w.mats); var p := _piece(_wear(_key, _level, _tube), self, AABB(Vector3(-2.2, -1.4, -2.4), Vector3(4.4, 4.4, 4.8)), row); _body = p[0]; _shade = p[1]; _tell()
## Whose colours: his own, and those his weapons came in
func _tell() -> void:
	var o: Dictionary = _d.outfits[_key]; gun.level = _level; launcher.level = _level; round.level = _level; gun.dye = _steel(o, o.gun, _level); launcher.dye = _steel(o, o.launcher, _level); round.dye = _steel(o, o.round, _level); rows[row * WIDE + 46] = Vector4(o.row, gun.dye, launcher.dye, round.dye); stale = true
static func _alone(x: Weapon) -> void:
	if _set.is_empty(): return
	var k := "%s_%d" % [x.model, x.level]
	if not _made.has(k): _made[k] = _join([[k, _d.meshes[k].worn]])
	_piece(_made[k], x, AABB(Vector3(-0.6, -0.6, -1.5), Vector3(1.2, 1.2, 3)), -1, x.dye)
## A weapon was shown or hidden
func hands() -> void:
	if row < 0: return
	if launcher.visible and not _tube and _body: _tube = true; _dress()
	var o := row * WIDE; var g := rows[o + 41]; g.w = 1.0 if gun.visible else 0.0; rows[o + 41] = g; var l := rows[o + 43]; l.w = 1.0 if launcher.visible else 0.0; rows[o + 43] = l; l = rows[o + 45]; l.w = 1.0 if launcher.visible and round.visible else 0.0; rows[o + 45] = l; stale = true
func _dress() -> void: var m := _wear(_key, _level, _tube); _body.multimesh.mesh = m; _tell()

## How he glows in the thermal picture, with all he carries. What he puts on or draws later glows as well.
func heat(on: bool) -> void:
	if _hot == on: return
	_hot = on
	if _body: _body.material_override = _set.hot if on else _set.body
	if is_instance_valid(_knife):
		for i in _knife.get_child_count():
			if i % 2 == 0: _knife.get_child(i).material_override = _set.hot if on else _knives[i / 2]

static var _knives := {}
## A fighting knife, blade towards -z
func knife() -> Node3D:
	var n := Node3D.new(); add_child(n)
	if _body == null: return n
	for i in _d.knife.size():
		for j in 2: var x := MeshInstance3D.new(); x.mesh = _d.knife[i].mesh; x.layers = 1 + j; x.material_override = (_set.hot if _hot else _knives[i]) if j == 0 else _knives.shade; n.add_child(x)
	_knife = n; return n

## Distances where detail drops, in metres at a normal lens
static func lod_at(d: float, was := 0) -> int: var L: Array = data().lod; return 0 if d < L[0] * (0.9 if was > 0 else 1.0) else (1 if d < L[1] * (0.9 if was > 1 else 1.0) else 2)
## Fewer triangles further away; call it when the distance changes
func lod(distance: float) -> void:
	if plain: return
	var l := lod_at(distance, _level)
	if l == _level: return
	_level = l
	if _body: _dress()
func dispose() -> void:
	if row >= 0: _free.append(row); row = -1
	if _body: _body.visible = false; _shade.visible = false
func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE: dispose()
	elif what == NOTIFICATION_ENTER_TREE: hands()
