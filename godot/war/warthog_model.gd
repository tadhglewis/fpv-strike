class_name WarthogModel
extends Craft
## The attack aircraft as it is seen from outside, built here from rings of points: straight wings, two engines high on the back, twin fins, and the seven barrels of the gun under the nose.
const STAND := 2.45
const TILE := 4.0 # metres of skin across the picture of its panels
const UPPER := Color("8f989c"); const UNDER := Color("b9bfc0"); const PALE := Color("c6cbcc"); const INK := Color("2a2d2f")
var gun: Node3D; var fire: Node3D; var gear: Node3D; var tucked: Node3D; var fans: Array[Node3D] = []

func build(w: BakedMap, id: String, _thin := false) -> void:
	type = id; if not VehicleModel.draws: return
	if not w.mats.tex.has("warthog"): w.mats.tex["warthog"] = ImageTexture.create_from_image(_panels())
	var map := {"map": {"id": "warthog", "repeat": [1, 1], "flip": false}, "vcol": true}
	var skin := w.mats.surface(Mats.plain(Color.WHITE, 0.62, map)); var dark := w.mats.surface(Mats.plain(Color.WHITE, 0.42, {"vcol": true, "metal": 0.55})); var glass := w.mats.surface(Mats.plain(Color("1c2a30"), 0.07, {"coat": 1.0, "coatRough": 0.04}))
	var s := _tool(); _body(s); w.show_mesh(_done(s), skin, Transform3D(), self); s = _tool(); _fittings(s); w.show_mesh(_done(s), dark, Transform3D(), self); s = _tool(); _canopy(s); w.show_mesh(_done(s), glass, Transform3D(), self, false)
	gun = _joint(Vector3(0, -0.3, -7.7)); s = _tool()
	for i in 7: var a := TAU * i / 7; tube(s, Vector3(cos(a) * 0.115, sin(a) * 0.115, 0.3), Vector3(cos(a) * 0.115, sin(a) * 0.115, -1.3), 0.04, 0.04, INK, 8)
	tube(s, Vector3(0, 0, 0.3), Vector3(0, 0, -0.95), 0.07, 0.05, INK, 8); tube(s, Vector3(0, 0, -0.78), Vector3(0, 0, -0.86), 0.185, 0.185, INK, 16); tube(s, Vector3(0, 0, -1.2), Vector3(0, 0, -1.26), 0.18, 0.18, INK, 16); w.show_mesh(_done(s), dark, Transform3D(), gun)
	for side: float in [-1.0, 1.0]:
		var f := _joint(Vector3(side * 1.25, 1.3, 2.25)); s = _tool(); tube(s, Vector3(0, 0, 0.1), Vector3(0, 0, -0.3), 0.2, 0.02, PALE, 14)
		for i in 18: var a := TAU * i / 18; var o := Vector3(cos(a), sin(a), 0); var e := Vector3(-sin(a), cos(a), 0); _blade(s, o * 0.17, o * 0.69, e * 0.07 + Vector3(0, 0, 0.06), e * 0.05 + Vector3(0, 0, 0.12))
		w.show_mesh(_done(s), dark, Transform3D(), f, false); fans.append(f)
	gear = _joint(Vector3.ZERO); s = _tool(); tube(s, Vector3(0.3, -0.7, -5.3), Vector3(0.3, -2.15, -5.5), 0.08, 0.06, PALE, 10); wheel(s, Vector3(0.3, -2.15, -5.5), 0.3, 0.2)
	for side: float in [-1.0, 1.0]: tube(s, Vector3(side * 2.95, -1.0, -0.9), Vector3(side * 2.95, -2.0, -0.7), 0.11, 0.09, PALE, 10); tube(s, Vector3(side * 2.95, -1.0, -0.1), Vector3(side * 2.95, -1.7, -0.68), 0.05, 0.05, PALE, 8); wheel(s, Vector3(side * 2.95, -2.0, -0.7), 0.45, 0.3)
	w.show_mesh(_done(s), dark, Transform3D(), gear); tucked = _joint(Vector3.ZERO); s = _tool()
	for side: float in [-1.0, 1.0]: wheel(s, Vector3(side * 2.95, -1.12, -1.5), 0.42, 0.28)
	w.show_mesh(_done(s), dark, Transform3D(), tucked)
	for q: Array in [[Vector3(-8.72, -0.13, 0.2), [3.0, 0.1, 0.05]], [Vector3(8.72, -0.13, 0.2), [0.08, 2.4, 0.5]], [Vector3(0, 0.3, 8.02), [2.2, 2.2, 2.0]]]: s = _tool(); ball(s, q[0], 0.06); w.show_mesh(_done(s), _glow(w, q[1]), Transform3D(), self, false)
	fire = _joint(Vector3(0, -0.3, -9.0)); s = _tool(); tube(s, Vector3.ZERO, Vector3(0, 0, -0.45), 0.09, 0.26, Color.WHITE, 9); tube(s, Vector3(0, 0, -0.45), Vector3(0, 0, -2.1), 0.26, 0.01, Color.WHITE, 9)
	for i in 5: var a := TAU * i / 5 + 0.3; tube(s, Vector3.ZERO, Vector3(cos(a) * 0.62, sin(a) * 0.62, -0.5), 0.09, 0.01, Color.WHITE, 6)
	w.show_mesh(_done(s), _glow(w, [5.0, 2.3, 0.6]), Transform3D(), fire, false); fire.visible = false; park(true)
func _joint(at: Vector3) -> Node3D: var n := Node3D.new(); n.position = at; add_child(n); return n
static func _glow(w: BakedMap, c: Array) -> ShaderMaterial: return w.mats.surface(Mats.plain(Color.BLACK, 1.0, {"emissive": c}))
## One tracer round in the air, nose along -z
static func shell(w: BakedMap) -> Node3D:
	var n := Node3D.new()
	if not VehicleModel.draws: return n
	if not w.has_meta("warthog_shell"): var s := _tool(); tube(s, Vector3(0, 0, 3.2), Vector3(0, 0, -0.4), 0.02, 0.09, Color.WHITE, 6); w.set_meta("warthog_shell", [_done(s), _glow(w, [5.0, 1.9, 0.45])])
	var q: Array = w.get_meta("warthog_shell"); w.show_mesh(q[0], q[1], Transform3D(), n, false); return n

# ---- how it stands or flies
func park(on: bool) -> void:
	if gear: gear.visible = on; tucked.visible = not on; fire.visible = false
func show_at(H: Warthog, dt: float) -> void:
	visible = true; transform = Transform3D(Basis(H.turned()), Vector3(H.p[0], H.p[1], H.p[2])); spin(PackedFloat64Array(), dt)
	if gun: gun.rotation.z += H.spin * dt * 38; fire.visible = H.firing and randf() < 0.75; fire.rotation.z = randf() * TAU; fire.scale = Vector3(1, 1, 1) * (0.45 + randf() * 0.55)
func spin(_om: PackedFloat64Array, dt: float) -> void:
	park(false)
	for f in fans: f.rotation.z = fmod(f.rotation.z + dt * 31, TAU)
func ghost(_on: bool) -> void: pass
func load_(_n: int) -> void: pass
func damage(_eff: PackedFloat64Array) -> void: pass

# ---- shapes
static func _tool() -> SurfaceTool: var s := SurfaceTool.new(); s.begin(Mesh.PRIMITIVE_TRIANGLES); return s
static func _done(s: SurfaceTool) -> ArrayMesh: s.generate_normals(); s.index(); return s.commit()
## A ring round an axis along z, between a circle (e = 2) and a box
static func ring(z: float, x: float, y: float, wide: float, high: float, n := 28, e := 2.0) -> PackedVector3Array:
	var o := PackedVector3Array()
	for i in n: var a := TAU * i / n; var c := cos(a); var s := sin(a); o.append(Vector3(x + wide * signf(c) * pow(absf(c), 2 / e), y + high * signf(s) * pow(absf(s), 2 / e), z))
	return o
## The outline of a wing: front edge at `at`, so long, so thick for its length, and standing up if it is a fin
static func foil(at: Vector3, long: float, thick: float, fin := false, n := 20) -> PackedVector3Array:
	var o := PackedVector3Array()
	for i in n: var a := TAU * i / n; var c := (1 - cos(a)) / 2; var t := 5 * thick * long * (0.2969 * sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c * c * c - 0.1036 * c * c * c * c) * (1.0 if sin(a) > 0 else -0.7 if not fin else -1.0); o.append(at + (Vector3(t, 0, c * long) if fin else Vector3(0, t, c * long)))
	return o
static func _mid(r: PackedVector3Array) -> Vector3:
	var o := Vector3.ZERO
	for p in r: o += p
	return o / r.size()
static func _face(s: SurfaceTool, p: Array, uv: Array, from: Vector3, col: Variant, inside := false) -> void:
	var a: Vector3 = p[0]; var b: Vector3 = p[1]; var c: Vector3 = p[2]; var n := (a - c).cross(a - b)
	if n.length_squared() < 1e-12: return
	var turn := (n.dot((a + b + c) / 3 - from) < 0) != inside
	for i: int in ([0, 2, 1] if turn else [0, 1, 2]): s.set_color((col.call(p[i]) if col is Callable else col).srgb_to_linear()); s.set_uv(uv[i] / TILE); s.add_vertex(p[i])
## Skin stretched over rings that all have the same number of points. inside: seen from within, like an intake
static func loft(s: SurfaceTool, rings: Array, col: Variant, flat := false, ends := true, inside := false) -> void:
	s.set_smooth_group(0); var n: int = rings[0].size(); var round_ := 0.0
	for j in n: round_ += (rings[rings.size() / 2][j] as Vector3).distance_to(rings[rings.size() / 2][(j + 1) % n])
	for i in rings.size() - 1:
		var A: PackedVector3Array = rings[i]; var B: PackedVector3Array = rings[i + 1]; var from := (_mid(A) + _mid(B)) / 2
		for j in n:
			var k := (j + 1) % n; var q := [A[j], B[j], B[k], A[k]]; var uv := []
			for m in 4: var p: Vector3 = q[m]; uv.append(Vector2(p.x if absf(p.x) > absf(p.y) * 1.2 else p.y + 1.3, p.z) if flat else Vector2(p.z, round_ * (j + (1 if m > 1 else 0)) / n))
			_face(s, [q[0], q[1], q[2]], [uv[0], uv[1], uv[2]], from, col, inside); _face(s, [q[0], q[2], q[3]], [uv[0], uv[2], uv[3]], from, col, inside)
	if not ends: return
	s.set_smooth_group(-1)
	for e in [[rings[0], rings[1]], [rings[-1], rings[-2]]]:
		var m := _mid(e[0]); var from := _mid(e[1])
		for j in n: var a: Vector3 = e[0][j]; var b: Vector3 = e[0][(j + 1) % n]; _face(s, [m, a, b], [Vector2(m.x, m.y), Vector2(a.x, a.y), Vector2(b.x, b.y)], from, col)
static func tube(s: SurfaceTool, a: Vector3, b: Vector3, ra: float, rb: float, col: Variant, n := 12) -> void:
	var d := (b - a).normalized(); var u := d.cross(Vector3.UP if absf(d.y) < 0.9 else Vector3.RIGHT).normalized(); var v := d.cross(u); var A := PackedVector3Array(); var B := PackedVector3Array()
	for i in n: var t := TAU * i / n; var o := u * cos(t) + v * sin(t); A.append(a + o * ra); B.append(b + o * rb)
	loft(s, [A, B], col)
static func ball(s: SurfaceTool, at: Vector3, r: float) -> void: loft(s, range(5).map(func(i: int) -> PackedVector3Array: var a := PI * (i + 0.15) / 4.3; return ring(at.z - cos(a) * r * 1.6, at.x, at.y, sin(a) * r, sin(a) * r, 8)), Color.WHITE)
static func wheel(s: SurfaceTool, at: Vector3, r: float, wide: float) -> void:
	var x := Vector3(wide / 2, 0, 0); tube(s, at - x, at + x, r * 0.97, r * 0.97, Color("17181a"), 22); tube(s, at - x * 0.7, at + x * 0.7, r, r, Color("17181a"), 22); tube(s, at - x * 1.06, at + x * 1.06, r * 0.5, r * 0.5, PALE, 14)
static func box(s: SurfaceTool, at: Vector3, half: Vector3, col: Variant) -> void:
	var r := []
	for z: float in [-half.z, half.z]: r.append(PackedVector3Array([at + Vector3(-half.x, -half.y, z), at + Vector3(half.x, -half.y, z), at + Vector3(half.x, half.y, z), at + Vector3(-half.x, half.y, z)]))
	loft(s, r, col)
static func _blade(s: SurfaceTool, a: Vector3, b: Vector3, da: Vector3, db: Vector3) -> void:
	s.set_smooth_group(-1); var uv := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]
	for z: float in [9.0, -9.0]: _face(s, [a - da, b - db, b + db], uv, Vector3(0, 0, z), Color("50565a")); _face(s, [a - da, b + db, a + da], uv, Vector3(0, 0, z), Color("50565a"))

# ---- its parts
## Darker above than below, with a soft edge between
static func _paint(p: Vector3) -> Color: return UNDER.lerp(UPPER, smoothstep(-0.35, 0.25, p.y + sin(p.z * 1.7) * 0.12))
static func _body(s: SurfaceTool) -> void:
	var hull := []
	for q: Array in [[-7.95, -0.02, 0.24, 0.26], [-7.8, -0.02, 0.42, 0.45], [-7.4, 0.0, 0.56, 0.62], [-6.7, 0.02, 0.62, 0.72], [-5.8, 0.04, 0.7, 0.84], [-4.6, 0.05, 0.75, 0.9], [-2.5, 0.03, 0.76, 0.88], [0.0, 0.0, 0.75, 0.85], [2.4, 0.02, 0.72, 0.8], [4.2, 0.1, 0.62, 0.68], [5.8, 0.2, 0.46, 0.52], [7.2, 0.28, 0.26, 0.32], [8.0, 0.3, 0.1, 0.13]]: hull.append(ring(q[0], 0, q[1], q[2], q[3], 32, 2.5))
	loft(s, hull, _paint); var spine := []
	for q: Array in [[-3.2, 0.72, 0.46, 0.56], [-2.4, 0.7, 0.47, 0.5], [-1.0, 0.66, 0.42, 0.36], [1.0, 0.62, 0.34, 0.26], [3.4, 0.55, 0.2, 0.18]]: spine.append(ring(q[0], 0, q[1], q[2], q[3], 24))
	loft(s, spine, UPPER)
	for side: float in [-1.0, 1.0]:
		var x := side; loft(s, [foil(Vector3(x * 0.5, -0.52, -1.35), 3.3, 0.15), foil(Vector3(x * 0.9, -0.55, -1.2), 3.05, 0.15), foil(Vector3(x * 2.95, -0.55, -1.2), 3.05, 0.15), foil(Vector3(x * 8.0, 0.07, -0.72), 2.05, 0.13), foil(Vector3(x * 8.45, 0.04, -0.6), 1.85, 0.12), foil(Vector3(x * 8.72, -0.16, -0.35), 1.45, 0.08)], _paint, true)
		var pod := []
		for q: Array in [[-2.5, 0.05, 0.05], [-2.3, 0.2, 0.2], [-1.8, 0.31, 0.33], [-0.8, 0.35, 0.38], [0.6, 0.32, 0.34], [1.8, 0.18, 0.2], [2.4, 0.04, 0.05]]: pod.append(ring(q[0], x * 2.95, -0.82, q[1], q[2], 20))
		loft(s, pod, UNDER)
		var shell_ := []; var shade := func(p: Vector3) -> Color: return UNDER.lerp(UPPER, smoothstep(0.9, 1.6, p.y))
		for q: Array in [[1.72, 0.76], [1.78, 0.81], [2.1, 0.86], [3.0, 0.87], [3.9, 0.8], [4.8, 0.66], [5.4, 0.55]]: shell_.append(ring(q[0], x * 1.25, 1.3, q[1], q[1], 32))
		loft(s, shell_, shade, false, false); loft(s, [ring(1.72, x * 1.25, 1.3, 0.76, 0.76, 32), ring(1.85, x * 1.25, 1.3, 0.71, 0.71, 32), ring(2.5, x * 1.25, 1.3, 0.73, 0.73, 32)], PALE, false, false, true)
		loft(s, [foil(Vector3(x * 0.3, 0.55, 2.3), 2.6, 0.24), foil(Vector3(x * 1.05, 1.05, 2.5), 2.3, 0.2)], UPPER, true)
		loft(s, [foil(Vector3(0, 0.36, 5.55), 2.0, 0.1), foil(Vector3(x * 2.95, 0.36, 5.65), 1.85, 0.1)], _paint, true)
		loft(s, [foil(Vector3(x * 2.95, -0.32, 5.95), 1.4, 0.09, true), foil(Vector3(x * 2.95, 0.05, 5.45), 2.15, 0.1, true), foil(Vector3(x * 2.95, 1.9, 5.75), 1.75, 0.1, true), foil(Vector3(x * 2.95, 2.45, 6.05), 1.35, 0.08, true), foil(Vector3(x * 2.95, 2.62, 6.45), 0.75, 0.05, true)], func(p: Vector3) -> Color: return UPPER.lerp(INK, smoothstep(2.2, 2.35, p.y) * 0.5), true)
		for at: float in [1.55, 4.1, 5.2, 6.3]: var y := -0.72 + maxf(0, at - 2.95) * 0.123; box(s, Vector3(x * at, y - 0.05, 0.15), Vector3(0.06, 0.2, 0.85), UNDER)
static func _fittings(s: SurfaceTool) -> void:
	loft(s, [ring(-8.15, 0, -0.3, 0.2, 0.2, 20), ring(-7.9, 0, -0.3, 0.25, 0.25, 20), ring(-7.2, 0, -0.28, 0.3, 0.32, 20)], INK)
	tube(s, Vector3(0.45, 0.05, -7.5), Vector3(0.5, 0.05, -8.5), 0.025, 0.012, PALE, 6); box(s, Vector3(0, 1.02, 0.4), Vector3(0.02, 0.16, 0.18), INK); box(s, Vector3(0, -0.92, -2.6), Vector3(0.02, 0.14, 0.2), INK); box(s, Vector3(0, 0.76, -6.05), Vector3(0.16, 0.012, 0.3), INK)
	# hoops of the canopy
	for q: Array in [[-5.35, 0.42, 0.42], [-4.55, 0.49, 0.67], [-3.45, 0.48, 0.64]]: loft(s, [ring(q[0] - 0.05, 0, 0.72, q[1] * 1.03, q[2] * 1.03, 24), ring(q[0] + 0.05, 0, 0.72, q[1] * 1.03, q[2] * 1.03, 24)], UPPER.darkened(0.25))
	for side: float in [-1.0, 1.0]:
		var x := side * 1.25; loft(s, [ring(2.45, x, 1.3, 0.73, 0.73, 24), ring(2.5, x, 1.3, 0.73, 0.73, 24)], INK); loft(s, [ring(5.4, x, 1.3, 0.55, 0.55, 24), ring(4.9, x, 1.3, 0.5, 0.5, 24)], INK, false, false, true); loft(s, [ring(4.9, x, 1.3, 0.52, 0.52, 24), ring(4.95, x, 1.3, 0.5, 0.5, 24)], INK); tube(s, Vector3(x, 1.3, 4.9), Vector3(x, 1.3, 5.75), 0.26, 0.05, Color("4a4238"), 16)
		# gaps round the ailerons, the flaps, the elevator and the rudder
		box(s, Vector3(side * 1.95, -0.445, 1.05), Vector3(1.0, 0.012, 0.014), INK); box(s, Vector3(side * 2.95, -0.445, 1.35), Vector3(0.014, 0.02, 0.32), INK); box(s, Vector3(side * 1.55, 0.44, 6.85), Vector3(1.3, 0.012, 0.014), INK); box(s, Vector3(side * 2.95, 1.15, 6.95), Vector3(0.085, 0.95, 0.014), INK)
		loft(s, [PackedVector3Array([Vector3(side * 3.4, -0.375, 1.0), Vector3(side * 3.4, -0.375, 1.03), Vector3(side * 3.4, -0.42, 1.03), Vector3(side * 3.4, -0.42, 1.0)]), PackedVector3Array([Vector3(side * 7.9, 0.15, 0.85), Vector3(side * 7.9, 0.15, 0.88), Vector3(side * 7.9, 0.1, 0.88), Vector3(side * 7.9, 0.1, 0.85)])], INK)
	# a sensor pod, the only thing it carries under a wing
	loft(s, [ring(-1.5, 4.1, -1.05, 0.05, 0.05, 14), ring(-1.35, 4.1, -1.05, 0.12, 0.12, 14), ring(-1.0, 4.1, -1.05, 0.16, 0.16, 14), ring(0.9, 4.1, -1.05, 0.16, 0.16, 14), ring(1.2, 4.1, -1.05, 0.09, 0.09, 14)], UNDER.darkened(0.2))
static func _canopy(s: SurfaceTool) -> void:
	var r := []
	for q: Array in [[-6.0, 0.18, 0.06], [-5.75, 0.33, 0.22], [-5.35, 0.42, 0.42], [-4.95, 0.47, 0.6], [-4.55, 0.49, 0.67], [-4.0, 0.49, 0.69], [-3.45, 0.48, 0.64], [-3.0, 0.45, 0.56]]: r.append(ring(q[0], 0, 0.72, q[1], q[2], 24))
	loft(s, r, Color.WHITE)
## Panels, their seams and rivets, and a little dirt, on a square of skin
static func _panels() -> Image:
	const N := 512; var m := Image.create_empty(N, N, false, Image.FORMAT_RGB8); m.fill(Color(0.93, 0.93, 0.93)); var r := Rand.Rng.new(10); var y := 0
	while y < N:
		var high := mini(N - y, 40 + int(r.next() * 60)); var x := 0
		while x < N:
			var wide := mini(N - x, 50 + int(r.next() * 130)); var k := 0.84 + r.next() * 0.16; m.fill_rect(Rect2i(x, y, wide, high), Color(k, k, k * 0.99)); var seam := Color(0.5, 0.5, 0.5)
			for i in range(8, wide - 4, 10): m.fill_rect(Rect2i(x + i, y + 4, 1, 1), seam); m.fill_rect(Rect2i(x + i, y + high - 4, 1, 1), seam)
			if r.next() < 0.3 and wide > 60 and high > 45: var at := Rect2i(x + 16, y + 12, 26, 18); m.fill_rect(at, Color(0.6, 0.6, 0.6)); m.fill_rect(at.grow(-1), Color(k * 0.95, k * 0.95, k * 0.95))
			m.fill_rect(Rect2i(x, y, 2, high), seam); m.fill_rect(Rect2i(x, y, wide, 2), seam); x += wide
		y += high
	m.generate_mipmaps(); return m
