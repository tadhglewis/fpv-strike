class_name MapGear
## Sets up a race course: sewn cloth on tube frames, inflated rings and cones, feather flags, light tubes, a fold-out landing mat. Real things you can clip.
## The pieces themselves are gear.glb, built by tools/build-gear.py; what is printed on them is drawn by maps/prints.gd.
const PANEL := 0.55; const RING := 0.16; const CONE := 5.2 # width of the cloth beside and above an opening, tube of a ring, height of a pylon
const ROWS := 20.0 # of the sheet of headers
const PRINTS := ["heads", "side", "vinyl", "sail"]
static var _models := {} # name -> [[material, arrays], ...]
var k := MapKit.new(); var out := CourseGear.new(); var ground: Callable; var solid := MapKit.new()

static func made(course: Dictionary, height: Callable, normal: Callable) -> CourseGear: return MapGear.new()._make(course, height, normal)
func _make(c: Dictionary, height: Callable, normal: Callable) -> CourseGear:
	ground = height; _load(); var gates := Course.lay_gates(c, height); var laps: bool = int(c.get("laps", 0)) > 0
	for g in gates: _gate(g, 19 if g.i == gates.size() - 1 and not laps and g.i else g.i); _solid(g)
	for m in k.mats: var a := ArrayMesh.new(); a.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, _joined(k.skins[m].arrays())); out.made[m] = a
	out.walls = solid.walls; out.kinds = PackedStringArray(solid.kinds)
	if c.get("start") != null: _pad(c.start.x, c.start.z, normal)
	return out
static func _load() -> void:
	if _models: return
	var d := GLTFDocument.new(); var s := GLTFState.new(); d.append_from_file(ProjectSettings.globalize_path("res://maps/gear.glb"), s); var top := d.generate_scene(s)
	for n in top.find_children("*", "ImporterMeshInstance3D", true, false) + top.find_children("*", "MeshInstance3D", true, false):
		var l := []; var m: Variant = n.mesh
		for i in m.get_surface_count(): l.append([m.get_surface_material(i).resource_name if m is ImporterMesh else m.surface_get_material(i).resource_name, m.get_surface_arrays(i) if m is ImporterMesh else m.surface_get_arrays(i)])
		_models[String(n.name)] = l
	top.free()
## Corners that are the same are kept once
static func _joined(a: Array) -> Array:
	var s := SurfaceTool.new(); s.create_from_arrays(a); s.deindex(); s.index(); return s.commit_to_arrays()

## A gate's own frame: x to the right across it, y up, z back towards whoever is flying at it
static func _frame(g: Course.Gate) -> PackedFloat64Array:
	var y := PackedFloat64Array([0, 1, 0]) if g.def.kind == "dive" else g.u; var z := g.u if g.def.kind == "dive" else g.f; return PackedFloat64Array([g.r[0], g.r[1], g.r[2], 0, y[0], y[1], y[2], 0, -z[0], -z[1], -z[2], 0, g.p[0], g.p[1], g.p[2], 1])
static func _xf(b: PackedFloat64Array) -> Transform3D: return Transform3D(Vector3(b[0], b[1], b[2]), Vector3(b[4], b[5], b[6]), Vector3(b[8], b[9], b[10]), Vector3(b[12], b[13], b[14]))
static func _cone(t: float) -> float: return 0.95 - 0.72 * t

## What a drone hits
func _solid(g: Course.Gate) -> void:
	var W := g.w / 2; var H := g.tall / 2; solid.base = _frame(g); var fl: float = ground.call(g.p[0], g.p[2]) - g.p[1]; var wall := func(w: float, h: float, d: float, x: float, y: float, z: float, rz := 0.0) -> void: solid.wall(w, h, d, x, y, z, "gate", 0, 0, rz)
	match g.def.kind:
		"gate":
			var h := H - fl + PANEL
			for s: int in [-1, 1]: wall.call(PANEL, h, 0.1, s * (W + PANEL / 2), fl + h / 2, 0)
			wall.call(g.w, PANEL, 0.1, 0, H + PANEL / 2, 0)
			if -H - fl > 0.5: wall.call(g.w, 0.3, 0.1, 0, -H - 0.15, 0)
		"hoop":
			var R := W + RING
			for i in 16: var a := (i + 0.5) / 16 * PI * 2; wall.call(2 * R * tan(PI / 16), RING * 1.8, RING * 1.8, sin(a) * R, cos(a) * R, 0, -a)
			for s: int in [-1, 1]:
				var h := -R * 0.5 - fl
				if h > 0: wall.call(0.08, h, 0.08, s * R * 0.87, fl + h / 2, 0)
		"dive":
			for s: int in [-1, 1]:
				wall.call(PANEL, 0.1, g.tall + PANEL * 2, s * (W + PANEL / 2), 0, 0); wall.call(g.w, 0.1, PANEL, 0, 0, s * (H + PANEL / 2))
				for q: int in [-1, 1]: wall.call(0.09, -fl, 0.09, s * (W + PANEL), fl / 2, q * (H + PANEL))
		"flag", "pylon":
			solid.place(g.def.x, ground.call(float(g.def.x), float(g.def.z)), g.def.z)
			if g.def.kind == "flag": wall.call(0.1, 4.2, 0.1, 0, 2.1, 0)
			else:
				for i in 5: var r := _cone((i + 0.5) / 5); wall.call(r * 1.7, CONE / 5, r * 1.7, 0, (i + 0.5) * CONE / 5, 0)

## Stands a modelled piece somewhere. uv: which share of the print it wears
func _piece(name: String, M: Transform3D, uv := Callable()) -> void:
	var N := M.basis.inverse().transposed(); var turned := M.basis.determinant() < 0
	for q: Array in _models[name]:
		var a: Array = q[1]; var s := k.skin(q[0]); var o := s.pos.size(); var p: PackedVector3Array = M * (a[Mesh.ARRAY_VERTEX] as PackedVector3Array); s.pos.append_array(p); var ix: PackedInt32Array = a[Mesh.ARRAY_INDEX]; var t: PackedVector2Array = a[Mesh.ARRAY_TEX_UV]
		for i in p.size():
			var n := (N * (a[Mesh.ARRAY_NORMAL][i] as Vector3)).normalized(); s.nor.append(n)
			if q[0] in PRINTS: s.uv.append(uv.call(t[i]) if uv.is_valid() else t[i])
			else: var b := n.abs(); var v := p[i]; s.uv.append(Vector2(v.x, v.z) if b.y > b.x and b.y > b.z else Vector2(v.z, v.y) if b.x > b.z else Vector2(v.x, v.y)) # by the metre
		for i in range(0, ix.size(), 3): s.index.append_array([o + ix[i], o + ix[i + (2 if turned else 1)], o + ix[i + (1 if turned else 2)]])
static func _fit(M: Transform3D, x: float, y: float, sx := 1.0, sy := 1.0, sz := 1.0) -> Transform3D: return M * Transform3D(Basis.from_scale(Vector3(sx, sy, sz)), Vector3(x, y, 0))
## Sewn cloth facing +z, w by h, stretched at its edges and creased between them. on: the part of the print it wears
func _cloth(mat: String, w: float, h: float, seed_: float, on: Rect2, M: Transform3D) -> void:
	var nx := maxi(2, roundi(w / 0.09)); var ny := maxi(2, roundi(h / 0.09)); var s := k.skin(mat); var o := s.pos.size(); var p := PackedVector3Array(); var nor := PackedVector3Array()
	for j in ny + 1:
		for i in nx + 1:
			var u := float(i) / nx; var v := 1 - float(j) / ny; var x := u * w; var y := v * h; var ex := minf(x, w - x); var ey := minf(y, h - y); var hold := minf(1, 6 * minf(minf(u, 1 - u), minf(v, 1 - v)))
			var crease := sin(x * 5.1 + y * 2.3 + seed_) * 0.5 + sin(y * 7.7 - x * 3.1 + seed_ * 2.7) * 0.35 + sin((x + y) * 13 + seed_ * 5) * 0.15; var tug := maxf(0, 1 - sqrt(ex * ex + ey * ey) * 3) * sin(atan2(ey, ex) * 9)
			p.append(Vector3(x - w / 2, y - h / 2, hold * (0.011 * crease + 0.006 * tug))); nor.append(Vector3()); s.uv.append(on.position + on.size * Vector2(u, 1 - v))
	for j in ny:
		for i in nx:
			var a := j * (nx + 1) + i; var c := a + nx + 1
			for t: Array in [[a, a + 1, c], [c, a + 1, c + 1]]:
				var n := (p[t[1]] - p[t[2]]).cross(p[t[0]] - p[t[2]])
				for q: int in t: nor[q] += n; s.index.append(o + q)
	s.pos.append_array(M * p)
	for n in nor: s.nor.append(M.basis * n.normalized())
## The same cloth from both sides, so print reads the right way round on each
func _both(mat: String, w: float, h: float, seed_: float, on: Rect2, M: Transform3D) -> void: var off := Transform3D(Basis(), Vector3(0, 0, 0.022)); _cloth(mat, w, h, seed_, on, M * off); _cloth(mat, w, h, seed_ + 3, on, M * Transform3D(Basis(Vector3.UP, PI), Vector3()) * off)
static func _torus(R: float, r: float, round_: int, along: int) -> Array:
	var o := [PackedVector3Array(), PackedVector3Array()]
	var at := func(i: int, j: int) -> void: var a := float(i) / along * TAU; var b := float(j) / round_ * TAU; var n := Vector3(cos(b) * cos(a), cos(b) * sin(a), sin(b)); o[0].append(Vector3(cos(a), sin(a), 0) * R + n * r); o[1].append(n)
	for j in round_:
		for i in along:
			for q: Array in [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]: at.call(i + q[0], j + q[1])
	return o

func _gate(g: Course.Gate, row: int) -> void:
	var at := _frame(g); var M := _xf(at); var W := g.w / 2; var H := g.tall / 2; var i := g.i; var fl: float = ground.call(g.p[0], g.p[2]) - g.p[1]; var light := MapKit.new(); light.base = at; k.base = at
	var tube := func(x: float, y: float, z: float, l: float, axis: String) -> void: light.bar("white", 0.022, l, x, y, z, 8, axis)
	var pole := func(x: float, a: float, b: float, z := 0.0, r := 0.028, mat := "white") -> void: k.bar(mat, r, b - a, x, (a + b) / 2, z, 10)
	var half := 0.504 if i % 2 else 0.004; var head := Rect2(0, row / ROWS, 1, 1 / ROWS); var all_side := Rect2(half, 0.02, 0.492, 0.96)
	match g.def.kind:
		"gate":
			var h := H - fl + PANEL; var share := minf(1, h / 2.2)
			for s: int in [-1, 1]:
				_piece("panel", _fit(M, s * (W + PANEL / 2), fl + 0.05, 1, (h - 0.07) / 3.6), func(t: Vector2) -> Vector2: return Vector2(half + t.x * 0.492, share * t.y)); _piece("elbow", _fit(M, s * (W + PANEL), H + PANEL, -s))
				pole.call(s * (W + 0.01), fl, H + PANEL); pole.call(s * (W + PANEL), fl, H + PANEL); _piece("foot", _fit(M, s * (W + PANEL / 2), fl)); tube.call(s * (W - 0.02), 0, 0, g.tall, "y")
			_piece("header", _fit(M, 0, H + PANEL / 2, g.w / 3.4), func(t: Vector2) -> Vector2: return Vector2(t.x, (row + t.y) / ROWS))
			for y: float in [H, H + PANEL]: k.bar("white", 0.028, g.w + PANEL * 2, 0, y, 0, 10, "x")
			tube.call(0, H - 0.02, 0, g.w, "x")
			if -H - fl > 0.5: k.bar("white", 0.028, g.w, 0, -H, 0, 10, "x"); _both("side", 0.28, g.w, i, all_side, M * Transform3D(Basis(Vector3.BACK, PI / 2), Vector3(0, -H - 0.15, 0))); tube.call(0, -H + 0.02, 0, g.w, "x")
		"hoop":
			var R := W + RING; var z := g.w / 4; _piece("hoop", _fit(M, 0, 0, z, z, z)); var t := _torus(W + 0.01, 0.02, 6, 48); light.shape("white", t[0], t[1])
			for s: int in [-1, 1]:
				var x := s * R * 0.87; pole.call(x, fl, -R * 0.5, 0, 0.035, "steel"); k.box("dark", 0.07, 0.05, 1.3, x, fl + 0.03, 0)
				for q: float in [-0.5, 0.5]: k.box("rubber", 0.26, 0.13, 0.3, x, fl + 0.11, q)
			k.box("rubber", 0.5, 0.06, 0.5, 0, maxf(fl, -R - RING - 0.05) + 0.03, 0)
		"dive":
			var flat := func(x: float, z: float, turn: float) -> Transform3D: return M * Transform3D(Basis(Vector3.RIGHT, -PI / 2) * Basis(Vector3.BACK, turn), Vector3(x, 0, z))
			for s: int in [-1, 1]:
				_both("side", PANEL, g.tall + PANEL * 2, i + s, all_side, flat.call(s * (W + PANEL / 2), 0, 0)); _both("side", PANEL, g.w, i + s * 3, all_side, flat.call(0, s * (H + PANEL / 2), PI / 2)); _both("heads", g.w + PANEL * 2, PANEL, i + s * 9, head, M * Transform3D(Basis(), Vector3(0, -PANEL / 2, s * (H + PANEL))))
				k.bar("white", 0.03, g.tall + PANEL * 2, s * (W + PANEL), 0, 0, 10, "z"); k.bar("white", 0.03, g.w + PANEL * 2, 0, 0, s * (H + PANEL), 10, "x"); k.bar("white", 0.024, g.tall, s * W, 0, 0, 8, "z"); k.bar("white", 0.024, g.w, 0, 0, s * H, 8, "x"); tube.call(s * (W - 0.02), 0.02, 0, g.tall, "z"); tube.call(0, 0.02, s * (H - 0.02), g.w, "x")
				for q: int in [-1, 1]: pole.call(s * (W + PANEL), fl, 0, q * (H + PANEL), 0.045, "steel"); k.box("rubber", 0.5, 0.12, 0.5, s * (W + PANEL), fl + 0.06, q * (H + PANEL))
			var across := g.w + PANEL * 2; var lean := sqrt(fl * fl + across * across)
			for s: int in [-1, 1]: k.box("steel", 0.03, lean, 0.03, 0, fl / 2, s * (H + PANEL), 0, 0, s * atan2(across, -fl))
		"gap":
			for s: int in [-1, 1]: tube.call(s * (W - 0.03), 0, 0, g.tall, "y"); tube.call(0, s * (H - 0.03), 0, g.w, "x")
		"flag", "pylon":
			light.place(g.def.x, ground.call(float(g.def.x), float(g.def.z)), g.def.z, atan2(-g.r[2], g.r[0]) + (PI if g.def.get("keep", "") == "left" else 0.0)); M = _xf(light.base)
			if g.def.kind == "flag": _piece("flag", M, func(t: Vector2) -> Vector2: return Vector2(half + t.x * 0.492, t.y)); light.bar("white", 0.02, 3, -0.035, 1.6, 0, 8)
			else:
				_piece("pylon", M)
				for t: float in [0.55, 0.25]: var q := _torus(_cone(t) + 0.06, 0.025, 6, 40); light.shape("white", q[0], q[1], 0, CONE * t, 0, PI / 2)
	var l: ArrayMesh = null
	if light.mats: l = ArrayMesh.new(); l.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, _joined(light.skins.white.arrays()))
	out.lights.append(l)
## The mat you take off from
func _pad(x: float, z: float, normal: Callable) -> void:
	var m := MapKit.new(); var n: PackedFloat64Array = normal.call(x, z); out.pad_at = Transform3D(Basis(Quaternion(Vector3.UP, Vector3(n[0], n[1], n[2]))), Vector3(x, ground.call(x, z) + 0.02, z)); m.bar("pad", 0.75, 0.02, 0, 0, 0, 40)
	out.pad = ArrayMesh.new(); out.pad.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, _joined(m.skins.pad.arrays())); var p := PackedVector3Array(); var q := PackedVector2Array(); var u := PackedVector3Array()
	for i in 40:
		for c: Vector2 in [Vector2.ZERO, Vector2.from_angle(TAU * i / 40), Vector2.from_angle(TAU * (i + 1) / 40)]: p.append(Vector3(c.x * 0.75, 0.0105, c.y * 0.75)); q.append(Vector2(c.y, -c.x) / 2 + Vector2.ONE / 2); u.append(Vector3.UP)
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = u; a[Mesh.ARRAY_TEX_UV] = q; out.pad_top = ArrayMesh.new(); out.pad_top.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
