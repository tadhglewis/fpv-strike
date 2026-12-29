extends Node
## Proves the vehicles. With `--headless ... -- numbers`: joints, muzzles, boxes, exits and seats against golden-vehicles.json. Otherwise draws the views in vehicles.json, to lay beside the original's.
var bad := 0; var checked := 0
func same(what: String, a: Variant, b: Variant, e := 1e-6) -> void:
	checked += 1; var x := Array(a); var y := Array(b); var ok := x.size() == y.size()
	if ok:
		for i in x.size(): ok = ok and (x[i] == y[i] if x[i] is String else absf(float(x[i]) - float(y[i])) <= e)
	if not ok:
		bad += 1
		if bad < 30: print("DIFFERENT ", what, "\n   here ", x, "\n   was  ", y)
static func four(n: Node3D) -> Array: var t := n.global_transform; return [t.basis.x.x, t.basis.x.y, t.basis.x.z, 0, t.basis.y.x, t.basis.y.y, t.basis.y.z, 0, t.basis.z.x, t.basis.z.y, t.basis.z.z, 0, t.origin.x, t.origin.y, t.origin.z, 1]
static func three(v: Vector3) -> Array: return [v.x, v.y, v.z]

func numbers(w: BakedMap) -> void:
	VehicleModel.load_all(w);
	for g in JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-vehicles.json")):
		var v := VehicleModel.make(w, g.kind, int(g.variant), g.friend, g.roof); add_child(v); var n := "%s%d %s %s" % [g.kind, g.variant, g.friend, g.roof]; v.rotation_order = EULER_ORDER_YXZ; v.position = Vector3(3, 1.5, -2); v.rotation = Vector3(0.1, 0.7, -0.05)
		same(n + " size", [v.radius, v.height, v.wheels, int(v.has_rig), int(v.has_doors)], [g.radius, g.height, g.wheels, int(g.rig), int(g.doors)], 1e-12); same(n + " muzzle", three(v.muzzle) if v.has_muzzle else [], g.muzzle if g.muzzle != null else [])
		same(n + " box count", [v.boxes.size()], [g.boxes.size()])
		for i in g.boxes.size(): var b: Colliders.Box = v.boxes[i]; same(n + " box", Array(b.c) + Array(b.h) + Array(b.m) + [b.r, b.what], g.boxes[i], 1e-12)
		same(n + " exits", [v.exits.size(), v.seats.size()], [g.exits.size(), g.seats.size()])
		for i in g.exits.size(): same(n + " exit", three(v.exits[i]), g.exits[i])
		for i in g.seats.size(): same(n + " seat", three(v.seats[i].p) + [v.seats[i].yaw], g.seats[i])
		for s in g.steps:
			var a: Array = s.do; var at := n + " " + str(a)
			if a.size():
				match a[0]:
					"turret": v.turret.rotation.y = a[1]
					"gun": v.gun.rotation.x = a[1]
					"tail": v.tail.rotation.x = a[1]
					"drive": v.drive(a[1], a[2], a[3], a[4])
					"wound": v.wound(a[1])
			var l: Array = [v.named.get("body") if v.has_rig else null, v.turret, v.gun, v.tail]; l.append_array(v._front)
			for i in l.size():
				if (l[i] == null) != (s.m[i] == null): bad += 1; print("DIFFERENT ", at, " part ", i, " is missing")
				elif l[i] != null: same(at + " part %d" % i, four(l[i]), s.m[i], 2e-6)
			if s.muzzle != null: same(at + " muzzle", three(v.gun.global_transform * v.muzzle), s.muzzle, 2e-6)
			if s.far != null: same(at + " rolled", Array(v._far), s.far)
			if s.belt != null: same(at + " belt", [fposmod(v._far[0] / v.rig.pitch, 1.0), fposmod(v._far[1] / v.rig.pitch, 1.0)], s.belt.slice(0, 2)); 
		for d in VehicleModel.book.models[VehicleModel.name_of(g.kind, int(g.variant), g.friend, g.roof)].swings:
			for i in d.k.size(): v.doors(d.k[i]); same("%s door %s at %s" % [n, d.name, d.k[i]], three(v.named["door%d" % int(d.door)].rotation), d.turn[i])
		v.free()
	for g in VehicleModel.book.meshes.size(): # every corner of a wheel is within reach of its own axle
		if not VehicleModel.book.rolls[g]: continue
		var all: Array = VehicleModel.mesh(g).surface_get_arrays(0); var p: PackedVector3Array = all[Mesh.ARRAY_VERTEX]; var r := (all[Mesh.ARRAY_CUSTOM0] as PackedFloat32Array).to_byte_array().to_vector4_array(); var out := 0
		for i in p.size(): if r[i].z > 0.5 and r[i].z < 2.5 and Vector2(p[i].y - r[i].x, p[i].z - r[i].y).length() > r[i].w * 1.4: out += 1
		same("corners far from their axle", [out], [0])
	print("ALL MATCH, %d checks" % checked if bad == 0 else "%d of %d checks differ" % [bad, checked]); w.free(); get_tree().quit()

func _ready() -> void:
	var a := OS.get_cmdline_user_args(); var S: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/vehicles.json")); var w := BakedMap.new()
	if a.has("numbers"): numbers(w); return
	w.open(S.map, S.sky); var size := Vector2i(S.size[0], S.size[1]); var post := Post.new(); add_child(post); post.setup(w, Viewport.MSAA_2X); post.resize(size, Vector2(size)); post.screen.visible = false
	var out := SubViewport.new(); out.size = size; out.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(out); var r := ColorRect.new(); r.size = Vector2(size); r.material = post.u; out.add_child(r); post.u.set_shader_parameter("lens", 0.0)
	var t0 := Time.get_ticks_usec(); VehicleModel.load_all(w); print("everything loaded in %.0f ms" % ((Time.get_ticks_usec() - t0) / 1000.0))
	for k in ["tank", "apc", "carrier", "truck", "flak", "heli"]:
		t0 = Time.get_ticks_usec()
		for i in 10: var v := VehicleModel.make(w, k); w.add_child(v); v.queue_free()
		print("one %s in %.2f ms" % [k, (Time.get_ticks_usec() - t0) / 10000.0])
	var only := RegEx.create_from_string(a[0]) if a.size() else null
	for v in S.views:
		if only and not only.search(v.name): continue
		var here: Array[Node3D] = []
		for c in v.set: here.append(place(w, c))
		var x: float = v.at[0]; var z: float = v.at[1]; var y := w.height(x, z); post.cam.look_at_from_position(Vector3(x + v.from[0], y + v.from[1], z + v.from[2]), Vector3(x + v.to[0], y + v.to[1], z + v.to[2])); post.cam.fov = v.get("fov", 50.0); post.u.set_shader_parameter("therm", 1.0 if v.get("therm", false) else 0.0)
		post.comp_m.set_shader_parameter("exposure", w.light.exposure * v.get("dark", 1.0))
		for i in 6: post.draw(5.0, 0.0); await get_tree().process_frame; RenderingServer.force_draw(false)
		RenderingServer.force_draw(false); out.get_texture().get_image().save_png("res://baked/shots/veh-godot-%s.png" % v.name)
		for n in here: n.visible = false # once more without them, so that versus-vehicles.mjs knows which pixels are theirs
		for i in 3: post.draw(0.0, 0.0); await get_tree().process_frame
		RenderingServer.force_draw(false); out.get_texture().get_image().save_png("res://baked/shots/veh-empty-%s.png" % v.name)
		for n in here: n.free()
	print("done"); get_tree().quit()

func place(w: BakedMap, c: Dictionary) -> Node3D:
	var at := Vector3(c.x, w.height(c.x, c.z) + c.get("y", 0.0), c.z)
	if c.get("kind", "") == "reaper": var p := ReaperModel.make(w); w.add_child(p); p.show_at(PackedFloat64Array([at.x, at.y, at.z]), c.yaw, c.get("bank", 0.0), c.get("aim"), c.get("left", {"agm": 8, "gbu": 2}), c.get("dt", 0.0)); return p
	if c.has("thing"): var o := VehicleModel.thing(w, c.thing); w.add_child(o); o.position = at; o.rotation.y = c.yaw; return o
	var m := VehicleModel.make(w, c.kind, int(c.get("variant", 0)), c.get("friend", false), c.get("roof", false)); w.add_child(m); m.position = at; m.rotation.y = c.yaw
	if c.has("drive"): m.drive(c.drive[0], c.drive[1], c.drive[2], c.drive[3])
	for p in c.get("wound", []): m.wound(p)
	if c.has("doors"): m.doors(c.doors)
	if c.get("mire", false): m.mire()
	if c.has("turret") and m.turret: m.turret.rotation.y = c.turret
	if c.has("gun") and m.gun: m.gun.rotation.x = c.gun
	if c.has("tail") and m.tail: m.tail.rotation.x = c.tail
	if c.get("char", false): m.char()
	if c.get("heat", false): m.heat(true)
	return m
