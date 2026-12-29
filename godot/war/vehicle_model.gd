class_name VehicleModel
extends Node3D
## One vehicle, put together from its parts in baked/war/vehicles.res and moved here.
## Everything is visual except the numbers at the top: driving decides the motion. Without a screen only the joints and the numbers are made.

var kind := ""; var variant := 0; var friend := false; var roof := false
var turret: Node3D; var gun: Node3D; var tail: Node3D
## Where shots leave, in the gun's own space (nose along -z)
var muzzle := Vector3.ZERO
## Hit boxes in the vehicle's space: fresh ones for every vehicle, so they may be changed
var boxes: Array = []
var radius := 0.0; var height := 0.0; var wheels := 0
## Where people step out, on the ground, and places for men riding on the roof
var exits: Array[Vector3] = []; var seats: Array = []
var has_rig := false; var has_doors := false; var has_muzzle := false

# ---- everything that is shared
static var book := {}
static func mesh(id: int) -> ArrayMesh: return book.meshes[id]
static var pictures := {}
## How far every vehicle has rolled, one pixel each, so that turning all wheels and tracks on a map costs one small upload a frame
static var fleet := Image.create_empty(1024, 1, false, Image.FORMAT_RGBAF); static var fleet_tex: ImageTexture; static var fleet_new := false; static var free_slots: Array[int] = []; static var slots := 0
static func _upload() -> void:
	if fleet_new: fleet_new = false; fleet_tex.update(fleet)
static var draws := DisplayServer.get_name() != "headless"

## The finishes, in one map's light
class Paints:
	var w: BakedMap; var plain := {}; var hot: ShaderMaterial; var smear := {}
	func _init(world: BakedMap) -> void: w = world
	func made(m: ShaderMaterial) -> ShaderMaterial:
		for k in w.mats.shared: m.set_shader_parameter(k, w.mats.shared[k])
		m.set_shader_parameter("tRoll", VehicleModel.fleet_tex)
		return m
	func picture(p: Dictionary) -> Texture2D:
		var id: String = p.id
		if w.mats.tex.has(id): VehicleModel.pictures[id] = w.mats.tex[id]; return w.mats.tex[id] # kept for the next map, which may not have it
		if not VehicleModel.pictures.has(id): VehicleModel.pictures[id] = ImageTexture.create_from_image(w.mats.image(id, p.near))
		w.mats.tex[id] = VehicleModel.pictures[id]; return VehicleModel.pictures[id]
	## i: number in the VehicleModel.book. scorch and mire: burnt paint round the engine, and mud
	func of(i: int, scorch := false, mire := false) -> ShaderMaterial:
		var k := i * 4 + int(scorch) * 2 + int(mire)
		if plain.has(k): return plain[k]
		var d: Dictionary = VehicleModel.book.materials[i]; var m: ShaderMaterial
		if d.has("name"): m = w.named[d.name]
		elif not d.has("look"):
			for p in [d.map, d.normal, d.rmap]: if p != null: picture(p)
			m = made(w.mats.surface(d))
		else: m = _worn(d, scorch, mire)
		plain[k] = m; return m
	func _worn(d: Dictionary, scorch: bool, mire: bool) -> ShaderMaterial:
		var look: String = d.look; var f: Array[String] = [look.to_upper()]
		if d.map != null and d.map.near: f.append("FLAT")
		if d.normal != null: f.append("NOR")
		if d.vcol: f.append("VCOL")
		if d.cut > 0.0: f.append("CUT")
		if d.two: f.append("TWO")
		if d.scorch if d.has("scorch") and look != "scan" else false: f.append("DECK")
		var m := program(f, d.two)
		for p in [["color", Vector3(d.color[0], d.color[1], d.color[2])], ["rough", d.rough], ["metal", d.metal], ["cut", d.cut], ["nScale", Vector2(d.normalScale[0], d.normalScale[1])], ["armMetal", 1.0 if d.mmap != null else 0.0], ["lift", d.get("lift", 0.0)], ["scorch", 1.0 if scorch else d.get("scorch", 0.0)], ["mire", 1.0 if mire else d.get("mire", 0.0)], ["mark", d.get("mark", 0.0)], ["who", int(d.get("who", 0))]]: m.set_shader_parameter(p[0], p[1])
		for p in [["tMap", d.map], ["tNor", d.normal], ["tArm", d.rmap]]:
			if p[1] != null: m.set_shader_parameter(p[0], picture(p[1])); m.set_shader_parameter("rep", Vector2(p[1].repeat[0], p[1].repeat[1]))
		return m
	func program(f: Array[String], two: bool) -> ShaderMaterial:
		var code := "shader_type spatial;\nrender_mode unshaded, %s;\n" % ("cull_disabled" if two else "cull_back")
		for x in f: code += "#define %s\n" % x
		return made(w.mats.add("v" + ",".join(f) + str(two), code + Mats.include("vehicle")))
	func warm() -> ShaderMaterial:
		if not hot: hot = program(["HOT"], false)
		return hot
	## One-sided things cast from their far side
	func caster(two: bool, cut_from: Dictionary = {}) -> ShaderMaterial:
		var cut: float = cut_from.get("cut", 0.0); var k := "c%s%s" % [two, cut_from.map.id if cut > 0.0 else ""]
		if plain.has(k): return plain[k]
		var m := made(w.mats.add("vc%s%s" % [two, cut > 0.0], "shader_type spatial;\nrender_mode unshaded, %s;\n%s%s" % ["cull_disabled" if two else "cull_front", "#define CUT\n" if cut > 0.0 else "", Mats.include("vehicle_caster")]))
		if cut > 0.0: m.set_shader_parameter("tMap", picture(cut_from.map)); m.set_shader_parameter("cut", cut)
		plain[k] = m; return m
	## Everything a list of pieces needs, made ahead of time so nothing stops for it in play
	func ready(t: Dictionary, deck := false) -> void:
		for p in t.pieces:
			of(int(p.m)); var d: Dictionary = VehicleModel.book.materials[int(p.m)]
			if d.has("burnt"): of(int(d.burnt))
			if deck and d.has("deck"): of(int(d.deck))

static func paints(w: BakedMap) -> Paints:
	if not w.has_meta("vehicle_paints"): w.set_meta("vehicle_paints", Paints.new(w))
	return w.get_meta("vehicle_paints")
## What need not be downloaded again: names as in Store.fetch
static func kept() -> Dictionary:
	var out := {}
	if book.size(): out["war/vehicles"] = true
	for id: String in pictures: out[id] = true
	return out
static func name_of(k: String, v := 0, ours := false, up := false) -> String:
	var n := "%s%d%s" % [k, absi(v) % 2, "f" if ours else ""]; if not book.index.has(n): n = "%s0%s" % [k, "f" if ours else ""]
	return book.index.get(n + "r", book.index[n]) if up else book.index[n]
## Reads the file and makes every shape, finish and picture, so nothing stops for them in play. only: names from name_of, to make just those.
static func load_all(w: BakedMap, only: Array = []) -> void:
	if book.is_empty(): book = Store.res("war/vehicles.res").all
	if not draws: return
	if not fleet_tex: fleet_tex = ImageTexture.create_from_image(fleet); RenderingServer.frame_pre_draw.connect(_upload)
	var p := paints(w)
	for n in (only if only.size() else book.models.keys()): p.ready(book.models[n], book.models[n].rig != null and book.models[n].rig.deck)
	for n in book.things: p.ready(book.things[n])
	p.ready(book.reaper); p.warm()

static func joint(j: Dictionary) -> Node3D:
	var n := Node3D.new(); n.rotation_order = EULER_ORDER_XYZ; n.transform = j.M; n.name = j.name; return n
## slot: the vehicle's pixel in the fleet, for pieces that roll
static func piece(m: Mesh, mt: Material, p: Dictionary, to: Node3D, layer: int, slot := -1) -> GeometryInstance3D:
	var n: GeometryInstance3D
	if slot < 0: n = MeshInstance3D.new(); n.mesh = m
	else: var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true; mm.use_custom_data = true; mm.mesh = m; mm.instance_count = 1; mm.set_instance_transform(0, Transform3D()); mm.set_instance_color(0, Color.WHITE); mm.set_instance_custom_data(0, Color(slot, 0, 0, 0)); n = MultiMeshInstance3D.new(); n.multimesh = mm
	n.material_override = mt; n.layers = layer; if p.has("M"): n.transform = p.M
	to.add_child(n); return n

static func make(w: BakedMap, kind_: String, variant_ := 0, friend_ := false, roof_ := false) -> VehicleModel:
	if book.is_empty(): load_all(w)
	var v := VehicleModel.new(); v.kind = kind_; v.variant = variant_; v.friend = friend_; v.roof = roof_ and (kind_ == "flak" or kind_ == "jammer"); v._build(w); return v

# ---- one vehicle
var rig := {}; var joints: Array[Node3D] = []; var named := {}
var _p: Paints; var _parts: Array = []; var _shades: Array = []; var _slot := -1; var _front: Array[Node3D] = []; var _doors: Array = []
var _far := PackedFloat64Array([0, 0]); var _steer := 0.0
var _hurt: Array[String] = []; var _mired := false; var _burnt := false; var _hot := false

func _build(w: BakedMap) -> void:
	var d: Dictionary = book.models[name_of(kind, variant, friend, roof)]
	for b in d.boxes:
		var x := Colliders.Box.new(); x.c = PackedFloat64Array(b.c); x.h = PackedFloat64Array(b.h); x.m = PackedFloat64Array(b.m); x.r = b.r; x.what = b.what; boxes.append(x)
	radius = d.radius; height = d.height; wheels = int(d.wheels); has_muzzle = d.has("muzzle")
	if has_muzzle: muzzle = Vector3(d.muzzle[0], d.muzzle[1], d.muzzle[2])
	for e in d.get("exits", []): exits.append(Vector3(e[0], e[1], e[2]))
	for s in d.get("seats", []): seats.append({"p": Vector3(s.p[0], s.p[1], s.p[2]), "yaw": float(s.yaw)})
	for j in d.joints:
		if int(j.up) < 0: joints.append(self); continue
		var n := joint(j); joints[int(j.up)].add_child(n); joints.append(n); named[j.name] = n
	turret = named.get("turret"); gun = named.get("gun"); tail = named.get("tail")
	if d.rig != null:
		has_rig = true; rig = d.rig
		for i in int(rig.front): _front.append(named["front%d" % i])
	for s in d.swings: _doors.append([named["door%d" % int(s.door)], s.name, int(s.door)])
	has_doors = _doors.size() > 0
	if not draws: return
	_p = paints(w)
	if has_rig:
		if free_slots.size(): _slot = free_slots.pop_back()
		else: _slot = slots; slots += 1
		_roll()
	for p in d.pieces:
		var turns := _slot if book.rolls[int(p.g)] else -1; var n := piece(mesh(p.g), _p.of(int(p.m)), p, joints[int(p.j)], 1, turns); var c: GeometryInstance3D = null; var md: Dictionary = book.materials[int(p.m)]
		if p.cast and (p.has("torn") or p.has("belt") or md.get("cut", 0.0) > 0.0): c = piece(mesh(p.g), _p.caster(md.get("two", false), md), {}, n, 2, turns)
		_parts.append([n, p, c])
	for c in d.casts:
		var n := piece(mesh(c.g), _p.caster(c.two == 1), c, joints[int(c.j)], 2, _slot if book.rolls[int(c.g)] else -1); _shades.append([n, c.two == 1])
func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE and _slot >= 0: free_slots.append(_slot); _slot = -1

## Once a frame: front wheel angle in radians (left positive), metres rolled since the last call (negative in reverse), and metres the left and right tracks moved.
func drive(steer: float, metres: float, left: float, right: float) -> void:
	if not has_rig or (metres == 0.0 and left == 0.0 and right == 0.0 and steer == _steer): return
	if metres != 0.0 or left != 0.0 or right != 0.0: _far[0] += left if rig.tracks else metres; _far[1] += right if rig.tracks else metres; _roll()
	if steer != _steer and _front.size():
		_steer = steer; var axis: float = rig.axis; var k := tan(steer) / (axis - _front[0].position.z)
		for n in _front: n.rotation.y = atan((axis - n.position.z) * k / (1 + n.position.x * k))
func _roll() -> void:
	if _slot < 0: return
	var a := _far[0] / float(rig.pitch); var b := _far[1] / float(rig.pitch); fleet.set_pixel(_slot, 0, Color(_far[0], _far[1], a - floorf(a), b - floorf(b))); fleet_new = true
## Lasting damage: a shredded tyre or thrown track on that side, or a scorched bonnet
func wound(part: String) -> void:
	if not has_rig or _hurt.has(part): return
	_hurt.append(part); var s := -1.0 if part == "left" else 1.0; var both := _hurt.has("left") and _hurt.has("right"); var body: Node3D = named.body
	if part != "engine":
		if _front.size(): _front[0 if s < 0 else _front.size() / 2].position.y -= 0.13; body.rotation = Vector3(-0.045 if both else -0.022, 0, 0.0 if both else -s * 0.042); body.position.y = -0.03 if both else -0.02
		else: body.rotation.z = -s * 0.012
	_dress()
## Swing the crew doors: 0 shut, 1 open
func doors(k: float) -> void:
	for q in _doors:
		var n: Node3D = q[0]; var s := -1.0 if String(q[1]).ends_with("_l") else 1.0
		if String(q[1]).begins_with("door_up"): n.rotation.y = s * 2.5 * minf(1.0, k * 1.4) # the upper leaf swings forward against the hull
		elif String(q[1]).begins_with("door_low"): n.rotation.z = -s * 1.62 * maxf(0.0, k * 1.4 - 0.4) # the lower one drops to make a step
		else: n.rotation.y = (1.0 if q[2] else -1.0) * 1.9 * k
## Cake the lower body in mud
func mire() -> void:
	if has_rig and not _mired: _mired = true; _dress()
## Burnt out
func char() -> void:
	if not _burnt: _burnt = true; _dress()
## Shows it burnt, or torn and scorched, for one picture while the mission loads, so the browser has those looks ready. Nothing is kept.
func try_on(what: String) -> void:
	var was := [_burnt, _hurt.duplicate(), _mired]
	if what == "burnt": _burnt = true
	elif what == "hurt": _hurt.assign(["engine", "left"]); _mired = has_rig
	_dress(); _burnt = was[0]; _hurt.assign(was[1]); _mired = was[2]
## How it glows in the thermal picture
func heat(on: bool) -> void:
	if _hot != on: _hot = on; _dress()

## Puts on every part the shape and finish that its state asks for
func _dress() -> void:
	if not draws: return
	var l := _hurt.has("left"); var r := _hurt.has("right"); var e := _hurt.has("engine")
	for q in _parts:
		var n: GeometryInstance3D = q[0]; var p: Dictionary = q[1]; var c: GeometryInstance3D = q[2]; var i := int(p.m); var d: Dictionary = book.materials[i]
		if p.has("torn"):
			var side := "left" if l and p.torn.has("left") else ("right" if r and p.torn.has("right") else ""); var m := mesh(p.torn[side] if side else p.g); n.visible = not (p.has("belt") and l and r); n.multimesh.mesh = m # only wheels and tracks tear
			if c: c.multimesh.mesh = m
		if c: c.material_override = _p.caster(_burnt or d.get("two", false), d)
		if _hot: n.material_override = _p.warm(); continue
		if _burnt: n.material_override = _p.of(int(d.burnt)) if d.has("burnt") else _p.w.named.burnt; continue
		var scorch: bool = e and p.has("body")
		if d.get("look", "") == "scan": n.material_override = _p.of(i, scorch, _mired)
		else: n.material_override = _p.of(int(d.deck)) if scorch and rig.deck and d.has("deck") else _p.of(i)
	for q in _shades: q[0].material_override = _p.caster(_burnt or q[1])

## How it looks now: paint, parts and how they sit, for the replay. wear() goes back to it, except where the vehicle itself is.
func look() -> Dictionary:
	var t: Array[Transform3D] = []
	for i in range(1, joints.size()): t.append(joints[i].transform)
	return {"hurt": _hurt.duplicate(), "mired": _mired, "burnt": _burnt, "scale": scale, "joints": t}
func wear(l: Dictionary) -> void:
	var same: bool = _hurt == l.hurt and _mired == l.mired and _burnt == l.burnt; _hurt.assign(l.hurt); _mired = l.mired; _burnt = l.burnt; scale = l.scale
	for i in l.joints.size(): joints[i + 1].transform = l.joints[i]
	if not same: _dress()

## Something small that flies by itself: agm, gbu, munition (as it hangs under the dropper), drop and supply (as they fall), warhead
static func thing(w: BakedMap, what: String) -> Node3D:
	if book.is_empty(): load_all(w)
	var o := Node3D.new(); put_together(w, book.things[what], o); return o
## Pieces and shadows of a saved model that never changes its looks. Gives back its joints by name.
static func put_together(w: BakedMap, t: Dictionary, to: Node3D) -> Dictionary:
	var l: Array[Node3D] = [to]; var o := {}
	for j in t.joints:
		if int(j.up) >= 0: var n := joint(j); l[int(j.up)].add_child(n); l.append(n); o[j.name] = n
	if draws:
		var p := paints(w)
		for q in t.pieces: piece(mesh(q.g), p.of(int(q.m)), q, l[int(q.j)], 1)
		for c in t.casts: piece(mesh(c.g), p.caster(c.two == 1), c, l[int(c.j)], 2)
	return o
