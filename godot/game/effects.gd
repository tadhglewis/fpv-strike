class_name Effects
extends Node3D
## Dust, sparks, smoke and fire. The graphics card works out where every bit is from how it was thrown, so this script only throws, sorts from back to front, and bounces what falls.
const MAX := 3600
const SMOKE := 1500 # smoke from wrecks may only use part of the budget, so there is always room for the next explosion
const ROWS := 128
const F := 24 # six pixels of four numbers for each
enum {X, Y, Z, BORN, VX, VY, VZ, LIFE, S0, S1, ROT, VR, R, G, B, A, HEAT, DRAG, GRAV, TILE, STRETCH, SINCE, FLOOR, SPARE}
const RED := [1.0, 0.16, 0.05]
const GREEN := [0.12, 1.0, 0.3]
class Emitter:
	var x := 0.0; var y := 0.0; var z := 0.0; var t := 0.0; var until := 1e9; var size := 1.0; var fire := 0.0; var acc := 0.0; var follow: Node3D
class Debris:
	var m: Node3D; var v := Vector3.ZERO; var w := Vector3.ZERO; var t := 0.0; var smoke := false
## All that swap() sets aside
class Air_:
	var dat := PackedFloat32Array(); var live := PackedInt32Array(); var keys := PackedFloat32Array(); var free := PackedInt32Array(); var em: Array[Emitter] = []; var debris: Array[Debris] = []; var now := 0.0; var shake := 0.0; var dusty := 0.0; var lit := [[9.0, 0.0, Vector3.ZERO], [9.0, 0.0, Vector3.ZERO]]
	func _init() -> void:
		dat.resize(MAX_SLOTS * F); free.resize(MAX)
		for i in MAX: free[i] = MAX - 1 - i
const MAX_SLOTS := 4096
var w: BakedMap
var wind := PackedFloat64Array([0, 0, 0])
var s := Air_.new()
var shake: float: get = _get_shake, set = _set_shake
var burning: Array: get = _burning
var mm := MultiMesh.new()
var mat: ShaderMaterial
var tex: ImageTexture
var order_tex: ImageTexture
var dirty := false
var odd := 0
var chunk: ArrayMesh
var chunk_mat: ShaderMaterial
func _get_shake() -> float: return s.shake
func _set_shake(k: float) -> void: s.shake = k
func _burning() -> Array: return s.em.filter(func(e: Emitter) -> bool: return e.fire > 0.25 and e.t < e.until)
static func r() -> float: return randf()
static func h() -> float: return randf() - 0.5

func _init(map: BakedMap) -> void:
	w = map; wind = PackedFloat64Array([w.d.wind[0], w.d.wind[1], w.d.wind[2]]); mat = w.mats.file("puff"); mat.set_shader_parameter("map", w.mats.picture(w.d.puff)); mat.set_shader_parameter("amb", w.light.ambient); mat.set_shader_parameter("uDrift", Vector2(wind[0], wind[2]) * 0.7); mat.render_priority = 10
	tex = ImageTexture.create_from_image(Image.create_from_data(192, ROWS, false, Image.FORMAT_RGBAF, s.dat.to_byte_array())); var o := PackedFloat32Array(); o.resize(4096); order_tex = ImageTexture.create_from_image(Image.create_from_data(64, 64, false, Image.FORMAT_RF, o.to_byte_array())); mat.set_shader_parameter("uDat", tex); mat.set_shader_parameter("uOrder", order_tex)
	mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = QuadMesh.new(); mm.instance_count = MAX; mm.visible_instance_count = 0
	var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.material_override = mat; i.layers = 1; i.custom_aabb = AABB(Vector3.ONE * -1e4, Vector3.ONE * 2e4); add_child(i); w.add_child(self)
	# A small three-sided lump, for what an explosion throws about
	var a := []; a.resize(Mesh.ARRAY_MAX); var c := [Vector3(1, 1, 1), Vector3(-1, -1, 1), Vector3(-1, 1, -1), Vector3(1, -1, -1)]; var p := PackedVector3Array(); var n := PackedVector3Array()
	for q in [[2, 1, 0], [0, 3, 2], [1, 3, 0], [2, 3, 1]]:
		var A: Vector3 = c[q[0]]; var B: Vector3 = c[q[1]]; var C: Vector3 = c[q[2]]; var N := (A + B + C).normalized(); var turn := (B - A).cross(C - A).dot(N) > 0
		for v: Vector3 in ([A, C, B] if turn else [A, B, C]): p.append(v / sqrt(3.0) * 0.14); n.append(N)
	a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = n; chunk = ArrayMesh.new(); chunk.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
	chunk_mat = w.mats.surface({"map": null, "normal": null, "rmap": null, "mmap": null, "aomap": null, "vcol": false, "cut": 0.0, "two": false, "transparent": false, "key": "", "color": [0.01161, 0.01033, 0.00913], "rough": 0.9, "metal": 0.0, "opacity": 1.0, "coat": 0.0, "coatRough": 0.0, "normalScale": [1, 1], "emissive": [0, 0, 0]})

func add(x: float, y: float, z: float, vx: float, vy: float, vz: float, life: float, s0: float, s1: float, cr: float, cg: float, cb: float, a := 0.8, heat := 0.0, drag := 1.5, grav := 0.0, stretch := 0.0, on_floor := false, vr := 9.0) -> void:
	if s.free.is_empty(): return
	var k := s.free[-1]; s.free.resize(s.free.size() - 1); var o := k * F; var q := s.dat
	q[o] = x; q[o + 1] = y; q[o + 2] = z; q[o + 3] = s.now; q[o + 4] = vx; q[o + 5] = vy; q[o + 6] = vz; q[o + 7] = life; q[o + 8] = s0; q[o + 9] = s1; q[o + 10] = randf() * 6.28; q[o + 11] = (randf() - 0.5) * 0.7 if vr == 9.0 else vr
	q[o + 12] = cr; q[o + 13] = cg; q[o + 14] = cb; q[o + 15] = a; q[o + 16] = heat; q[o + 17] = drag; q[o + 18] = grav; q[o + 19] = randi() % 4; q[o + 20] = stretch; q[o + 21] = s.now; q[o + 22] = 1.0 if on_floor or grav > 2 else 0.0; s.dat = q; s.live.append(k); s.keys.append(k); dirty = true

## size 1 is roughly a grenade; 6 and more is an ammunition or fuel blast
func explode(p: Variant, size: float, on_ground := true) -> void:
	var x: float = p[0]; var y: float = p[1]; var z: float = p[2]; var S := sqrt(size)
	for i in ceili(16 * S): var a := r() * 6.28; var e := r() * 1.3; var v := (4 + r() * 9) * S; add(x, y + 0.3, z, cos(a) * cos(e) * v, sin(e) * v, sin(a) * cos(e) * v, 0.22 + r() * 0.3 * S, 0.7 * S, 2.6 * S, 0.05, 0.045, 0.04, 0.95, 1.7, 5)
	for i in ceili(24 * S): var v := (1.5 + r() * 6) * S; var a := r() * 6.28; add(x + h() * S, y + 0.4, z + h() * S, cos(a) * v * 0.7, (1 + r() * 5) * S, sin(a) * v * 0.7, 1.6 + r() * 3.2 * S, S, (3.4 + r() * 2.5) * S, 0.10, 0.095, 0.09, 0.8, 0.12, 1.7, -0.5)
	if on_ground:
		for i in ceili(34 * S): var a := r() * 6.28; var q := 0.15 + r() * 0.5; var v := (7 + r() * 13) * S; add(x, y, z, cos(a) * v * q, v * (1 - q * 0.6), sin(a) * v * q, 1.1 + r() * 1.4, 0.25 * S, (1 + r() * 1.3) * S, 0.125, 0.1, 0.076, 0.85, 0, 1.4, 9)
		for i in ceili(22 * S): var a := i / (22 * S) * 6.28; var v := (9 + r() * 6) * S; add(x, y + 0.2, z, cos(a) * v, 0.5 + r(), sin(a) * v, 1.5 + r() * 1.6, 0.8 * S, 3.6 * S, 0.3, 0.265, 0.215, 0.32, 0, 3.2)
	for i in ceili(26 * S): var v := (14 + r() * 34) * S; var a := r() * 6.28; var e := asin(r()); add(x, y + 0.2, z, cos(a) * cos(e) * v, sin(e) * v, sin(a) * cos(e) * v, 0.3 + r() * 0.9, 0.05, 0.02, 0, 0, 0, 1, 3, 1.2, 9.8, 0.022, true)
	for i in ceili(minf(16, 5 * S)):
		var d := Debris.new(); d.m = w.show_mesh(chunk, chunk_mat, Transform3D(Basis().scaled(Vector3.ONE * (0.25 + r() * 0.6 * S)), Vector3(x, y + 0.4, z)), self); var v := (7 + r() * 13) * S; var a := r() * 6.28; d.v = Vector3(cos(a) * v * 0.7, v * (0.4 + r() * 0.7), sin(a) * v * 0.7); d.w = Vector3(h(), h(), h()) * 28; d.smoke = size > 2 and i % 2 == 0; s.debris.append(d)
	var L: Array = s.lit[0] if s.lit[0][0] >= s.lit[1][0] else s.lit[1]; L[0] = 0.0; L[1] = 420 * pow(size, 0.55); L[2] = Vector3(x, y + 2 + 1.5 * S, z)
## A small explosive round going off. They come many a second, so each is only a handful of pieces. metal: against a vehicle, which gives more sparks
func burst(p: Variant, on_ground := true, metal := false) -> void:
	var x: float = p[0]; var y: float = p[1] + 0.2; var z: float = p[2]; var few := s.live.size() > MAX - 900
	add(x, y, z, 0, 0, 0, 0.08, 2.0, 3.4, 0, 0, 0, 0.9, 2.7)
	for i in 4: add(x, y, z, h() * 9, r() * 6, h() * 9, 0.18 + r() * 0.2, 0.7, 2.5, 0.05, 0.045, 0.04, 0.95, 1.8, 5)
	for i in (18 if metal else 9): var v := 9 + r() * 22; var a := r() * 6.28; var e := asin(r()); add(x, y, z, cos(a) * cos(e) * v, sin(e) * v, sin(a) * cos(e) * v, 0.25 + r() * 0.6, 0.045, 0.02, 0, 0, 0, 1, 3, 1.2, 9.8, 0.022, true)
	if few: return
	for i in 5: add(x + h(), y + 0.3, z + h(), h() * 5, 1 + r() * 3.5, h() * 5, 1.5 + r() * 2.0, 1.0, 3.8 + r() * 2.2, 0.13, 0.125, 0.12, 0.7, 0.1, 1.8, -0.4)
	if on_ground:
		for i in 7: add(x, y, z, h() * 6, 6 + r() * 9, h() * 6, 0.9 + r() * 0.8, 0.22, 0.9 + r() * 0.9, 0.14, 0.112, 0.082, 0.8, 0, 1.5, 9)
	var L: Array = s.lit[0] if s.lit[0][0] >= s.lit[1][0] else s.lit[1]; L[0] = 0.0; L[1] = 260.0; L[2] = Vector3(x, y + 2, z)
func dust(x: float, y: float, z: float, k: float, vx := 0.0, vz := 0.0) -> void: add(x + h() * 0.7, y + 0.1, z + h() * 0.7, vx + h() * 2, 0.4 + r() * 0.8, vz + h() * 2, 0.8 + r() * 1.4 * k, 0.35 * k, 2.1 * k, 0.40, 0.34, 0.25, 0.2, 0, 1.8)
## A clod of wet earth thrown up by spinning wheels
func mud(x: float, y: float, z: float, vx: float, vy: float, vz: float) -> void: add(x + h() * 0.5, y + 0.1, z + h() * 0.5, vx + h() * 2, vy + h() * 1.5, vz + h() * 2, 0.6 + r() * 0.6, 0.1 + r() * 0.12, 0.22 + r() * 0.2, 0.075, 0.055, 0.036, 0.95, 0, 0.4, 9.8, 0, true)
## Masonry dust: hangs in the air and drifts off
func rubble(p: Variant, k: float) -> void:
	if s.dusty > 90: return
	s.dusty += 1; add(p[0] + h() * k, p[1], p[2] + h() * k, h() * 4 * k, 0.3 + r() * 1.6, h() * 4 * k, 1.3 + r() * 2.1, 0.5 * k, (1.9 + r() * 1.6) * k, 0.36, 0.32, 0.27, 0.26, 0, 1.5, -0.04)
## A billow of the dust that rolls out from under a falling building: starts fast, then hangs for a while
func cloud(p: Variant, v: Variant, k: float) -> void:
	if s.live.size() > MAX - 700: return
	var c := 0.86 + r() * 0.28; add(p[0], p[1], p[2], v[0], v[1], v[2], 5 + r() * 9, 1.7 * k, (4.6 + r() * 3) * k, 0.29 * c, 0.262 * c, 0.225 * c, 0.85, 0, 0.85, -0.05, 0, false, h() * 0.35)
## One puff of a rocket's trail
func trail(p: Variant, k := 1.0) -> void: add(p[0], p[1], p[2], h(), h(), h(), 1.4 + r(), 0.35 * k, 1.8 * k, 0.55, 0.55, 0.55, 0.42, 0, 2); add(p[0], p[1], p[2], 0, 0, 0, 0.05, 0.5 * k, 0.3 * k, 0, 0, 0, 0.8, 2.6)
func spark(p: Variant, n := 8) -> void:
	for i in n: add(p[0], p[1], p[2], h() * 12, r() * 7, h() * 12, 0.2 + r() * 0.3, 0.03, 0.01, 0, 0, 0, 0.8, 2.4, 1.5, 9, 0.02)
## A streak from a towards d. Ours glow red, theirs green; k is how heavy the round is.
func tracer(a: Variant, d: Variant, dist: float, ours := false, k := 1.0) -> void: var c: Array = RED if ours else GREEN; add(a[0], a[1], a[2], d[0] * 420, d[1] * 420, d[2] * 420, maxf(0.05, dist / 420), 0.045 * k, 0.045 * k, c[0], c[1], c[2], 1, -3, 0, 0, 0.011 + 0.002 * k)
## Fire at a muzzle: a ball and a short tongue
func flash(a: Variant, d: Variant, k: float) -> void:
	add(a[0] + d[0] * 0.1 * k, a[1] + d[1] * 0.1 * k, a[2] + d[2] * 0.1 * k, 0, 0, 0, 0.045, 0.3 * k, 0.42 * k, 0, 0, 0, 0.8, 2.5); add(a[0] + d[0] * 0.3 * k, a[1] + d[1] * 0.3 * k, a[2] + d[2] * 0.3 * k, d[0] * 22, d[1] * 22, d[2] * 22, 0.05, 0.12 * k, 0.06, 0, 0, 0, 0.8, 2.8, 0, 0, 0.02 * k)
	if r() < 0.35: add(a[0] + d[0] * 0.4, a[1] + d[1] * 0.4, a[2] + d[2] * 0.4, d[0] * 2, 0.4, d[2] * 2, 0.7, 0.15 * k, 0.7 * k, 0.4, 0.4, 0.4, 0.16, 0, 3)
## Dirt jumping where a round lands
func kick(x: float, y: float, z: float, k: float) -> void:
	for i in 3: add(x, y + 0.05, z, h() * 1.6, (2.2 + r() * 3.2) * k, h() * 1.6, 0.45 + r() * 0.35, 0.12 * k, (0.5 + r() * 0.5) * k, 0.2, 0.165, 0.12, 0.6, 0, 1.6, 8)
	add(x, y + 0.1, z, 0, 0.5, 0, 1.1 + r() * 0.6, 0.3 * k, 1.5 * k, 0.38, 0.33, 0.25, 0.24, 0, 2)
## A tank gun going off: a tongue of fire, smoke, and dust blown off the ground
func gun(a: Variant, d: Variant) -> void:
	for i in 9: var v := 8 + r() * 26; add(a[0], a[1], a[2], d[0] * v + h() * 5, d[1] * v + h() * 5, d[2] * v + h() * 5, 0.12 + r() * 0.12, 0.7, 1.9, 0.05, 0.045, 0.04, 0.8, 1.9, 5)
	for i in 12: var v := 3 + r() * 12; add(a[0], a[1], a[2], d[0] * v + h() * 4, d[1] * v + r() * 1.5, d[2] * v + h() * 4, 1.2 + r() * 1.6, 0.6, 3 + r() * 1.5, 0.5, 0.49, 0.47, 0.3, 0, 3)
	var y := w.height(a[0], a[2])
	for i in 14: var q := r() * 6.28; dust(a[0] + cos(q) * 1.5, y, a[2] + sin(q) * 1.5, 1.8, cos(q) * 6 + d[0] * 4, sin(q) * 6 + d[2] * 4)
## Smoke and dust thrown out behind a rocket as it leaves. yaw: where the shooter faces
func backblast(a: Variant, yaw: float, k := 1.0) -> void:
	var x := sin(yaw); var z := cos(yaw); add(a[0] + x * 1.2, a[1], a[2] + z * 1.2, 0, 0, 0, 0.08, 0.9 * k, 1.3 * k, 0, 0, 0, 0.8, 2.4)
	for i in ceili(9 * k): var v := (5 + r() * 12) * k; add(a[0] + x, a[1], a[2] + z, x * v + h() * 3, (r() - 0.35) * 2, z * v + h() * 3, 0.9 + r() * 1.3, 0.35 * k, 1.9 * k, 0.52, 0.5, 0.46, 0.36, 0, 3.4)
## A flak shell bursting in the air
func puff(p: Variant, k: float) -> void:
	add(p[0], p[1], p[2], 0, 0, 0, 0.09, 0.8 * k, 1.2 * k, 0, 0, 0, 0.8, 2.6)
	for i in 5: add(p[0], p[1], p[2], h() * 5 * k, h() * 5 * k, h() * 5 * k, 1.4 + r() * 1.8, 0.5 * k, 1.7 * k, 0.018, 0.024, 0.034, 0.82, 0, 3.5)
## Fires in rooms that are no longer there go out
func douse(where: Callable) -> void:
	for e in s.em:
		if e.follow == null and where.call(PackedFloat64Array([e.x, e.y, e.z])): e.until = minf(e.until, e.t)
func burn(x: float, y: float, z: float, size: float, fire: float, seconds := 1e9, follow: Node3D = null) -> Emitter: var e := Emitter.new(); e.x = x; e.y = y; e.z = z; e.until = seconds; e.size = size; e.fire = fire; e.follow = follow; s.em.append(e); return e
var fed := 0.0
## A full load of fuel alight: tall flames you can see the wreck through, and a black column off the top of them. Call it every frame. first takes over the dust and smoke already hanging there.
func blaze(p: Variant, dt: float, k := 1.0, first := false) -> void:
	if first:
		s.em = s.em.filter(func(e: Emitter) -> bool: return Vector2(e.x - p[0], e.z - p[2]).length() > 8); var q := s.dat
		for i in s.live:
			var o := i * F; var age := s.now - q[o + BORN]; var life := q[o + LIFE]
			if q[o + HEAT] >= 0.5 or q[o + STRETCH] > 0 or life - age <= 1.2: continue
			var at := where(i); var x: float = at.x - p[0]; var z: float = at.z - p[2]
			if x * x + z * z < 900: var left := 1 - age / life; life = 0.9 + r() * 0.9; q[o + LIFE] = life; q[o + BORN] = s.now - life * (1 - left); q[o + 12] *= 0.3; q[o + 13] *= 0.28; q[o + 14] *= 0.26
		s.dat = q; dirty = true
	fed += dt * 70
	while fed > 1:
		fed -= 1; var a := r() * 6.28; var d := sqrt(r()) * 2.9; var c := 1 - d / 3.6; add(p[0] + sin(a) * d, p[1] - 0.8 + r() * (0.8 + 2.6 * c), p[2] + cos(a) * d, wind[0] * 0.3 - sin(a) * 0.8, (3 + r() * 5.5 * c) * k, wind[2] * 0.3 - cos(a) * 0.8, 0.6 + r() * 0.4, (1.1 + 1.3 * c) * k, 0.6, 0.02, 0.012, 0.01, 0.7, 1.75, 0.5)
		if r() < 0.26: add(p[0] + h() * 2.6 + wind[0] * 0.3, p[1] + 1.4 + r() * 1.6, p[2] + h() * 2.6 + wind[2] * 0.3, wind[0] * 0.6 + h() * 1.2, 4.5 + r() * 3, wind[2] * 0.6 + h() * 1.2, 5 + r() * 3.5, 1.9 * k, 8 + r() * 4, 0.014, 0.013, 0.013, 0.85, 0.95, 0.16, -0.1)

## Where one is now: the same sum the shader does
func where(i: int) -> Vector3:
	var q := s.dat; var o := i * F; var T := s.now - q[o + SINCE]; var D := q[o + DRAG]; var g := q[o + GRAV]; var on := 0.0 if q[o + STRETCH] > 0 else 0.7; var ux := wind[0] * on; var uz := wind[2] * on
	if D < 1e-5: return Vector3(q[o] + q[o + 4] * T, q[o + 1] + q[o + 5] * T - 0.5 * g * T * T, q[o + 2] + q[o + 6] * T)
	var f := (1 - exp(-D * T)) / D; var uy := -g / D; return Vector3(q[o] + ux * T + (q[o + 4] - ux) * f, q[o + 1] + uy * T + (q[o + 5] - uy) * f, q[o + 2] + uz * T + (q[o + 6] - uz) * f)
func update(dt: float, cam: Vector3) -> void:
	s.dusty = maxf(0, s.dusty - dt * 45); var thin := minf(1, 13.0 / maxi(1, s.em.size())); var gone := false
	for e in s.em:
		e.t += dt; var far := Vector2(e.x - cam.x, e.z - cam.z).length(); e.acc += dt * (3.5 if far > 500 else 8.0) * thin
		if e.follow and is_instance_valid(e.follow): e.x = e.follow.position.x; e.z = e.follow.position.z; e.y = e.follow.position.y + 1.6
		while e.acc > 1:
			e.acc -= 1
			if s.live.size() > SMOKE: continue
			var S := e.size; var big := 1.6 if far > 500 else 1.0
			add(e.x + h() * S, e.y, e.z + h() * S, wind[0] * 0.5, 2.6 + r() * 1.8, wind[2] * 0.5, 7 + r() * 5, 0.9 * S * big, (5 + r() * 3) * S * big, 0.045, 0.042, 0.04, 0.62, 0, 0.25, -0.12)
			if e.fire > 0 and far < 700 and r() < e.fire: add(e.x + h() * S * 1.4, e.y - 0.3, e.z + h() * S * 1.4, wind[0] * 0.2, 1.6 + r() * 2, wind[2] * 0.2, 0.5 + r() * 0.5, 0.9 * S, 0.35 * S, 0.04, 0.03, 0.03, 0.8, 1.25, 0.4)
		if e.t >= e.until: gone = true
	if gone: s.em = s.em.filter(func(e: Emitter) -> bool: return e.t < e.until)
	if s.debris.size(): _tumble(dt)
	s.now += dt; _sort(cam)
	for i in 2:
		var l: Array = s.lit[i]; l[0] += dt; var p: float = l[1] * exp(-l[0] * 14) if l[0] < 0.5 else 0.0
		if p > 0 or l[0] - dt < 0.5: RenderingServer.global_shader_parameter_set("uFlash%d" % i, Vector4(l[2].x, l[2].y, l[2].z, p))
	s.shake *= exp(-dt * 5)
func _tumble(dt: float) -> void:
	var kept: Array[Debris] = []
	for d in s.debris:
		d.t += dt; d.v.y -= 9.8 * dt; var m := d.m; var p := m.position + d.v * dt; m.rotation += Vector3(d.w.x, d.w.y, 0) * dt; var g := w.height(p.x, p.z) + 0.05
		if p.y < g: p.y = g; d.v.y = absf(d.v.y) * 0.25; d.v.x *= 0.5; d.v.z *= 0.5; d.w *= 0.4
		m.position = p
		if d.smoke and d.t < 1.6 and r() < dt * 40: add(p.x, p.y, p.z, 0, 0.5, 0, 1.4, 0.25, 1.1, 0.16, 0.15, 0.14, 0.4)
		if d.t > 14: m.queue_free()
		else: kept.append(d)
	s.debris = kept
func _sort(cam: Vector3) -> void:
	var live := s.live; var keys := s.keys; var q := s.dat; var n := live.size(); var i := 0; var wx := wind[0] * 0.7; var wz := wind[2] * 0.7; var now := s.now; var cx := cam.x; var cy := cam.y; var cz := cam.z; var every := 1 if n < 900 else 2; odd = 1 - odd
	while i < n:
		var k := live[i]; var o := k * F
		if now - q[o + 3] >= q[o + 7]: n -= 1; live[i] = live[n]; keys[i] = keys[n]; s.free.append(k); continue
		var falls := q[o + 22] > 0
		if falls or every == 1 or (i & 1) == odd:
			var T := now - q[o + 21]; var D := q[o + 17]; var x: float; var y: float; var z: float; var f := T; var g := q[o + 18]
			if D < 1e-5: x = q[o] + q[o + 4] * T; y = q[o + 1] + q[o + 5] * T - 0.5 * g * T * T; z = q[o + 2] + q[o + 6] * T
			else:
				f = (1 - exp(-D * T)) / D; var uy := -g / D; y = q[o + 1] + uy * T + (q[o + 5] - uy) * f
				if q[o + 20] > 0: x = q[o] + q[o + 4] * f; z = q[o + 2] + q[o + 6] * f
				else: x = q[o] + wx * T + (q[o + 4] - wx) * f; z = q[o + 2] + wz * T + (q[o + 6] - wz) * f
			if falls:
				var fl := w.height(x, z)
				if y < fl: # it bounces: thrown again from here
					var e := exp(-D * T); var on := 0.0 if q[o + 20] > 0 else 1.0; var vy := q[o + 5] - g * T if D < 1e-5 else (q[o + 5] + g / D) * e - g / D; q[o] = x; q[o + 1] = fl; q[o + 2] = z; q[o + 4] = (wx * on + (q[o + 4] - wx * on) * e) * 0.5; q[o + 5] = vy * -0.3; q[o + 6] = (wz * on + (q[o + 6] - wz * on) * e) * 0.5; q[o + 21] = now; dirty = true
			x -= cx; y -= cy; z -= cz; keys[i] = floorf((1.0 - (log(x * x + y * y + z * z + 0.01) + 5.0) * 0.05) * 4095.0) * 4096.0 + k # far ones first, and which it is
		i += 1
	if n < live.size(): live.resize(n); keys.resize(n)
	s.live = live; s.keys = keys; s.dat = q; mm.visible_instance_count = n; mat.set_shader_parameter("uNow", now)
	if n == 0: s.now = 0.0; return
	if dirty: dirty = false; tex.update(Image.create_from_data(192, ROWS, false, Image.FORMAT_RGBAF, q.to_byte_array()))
	var o2 := keys.duplicate(); o2.sort(); o2.resize(4096); order_tex.update(Image.create_from_data(64, 64, false, Image.FORMAT_RF, o2.to_byte_array()))
## Everything in the air, burning and tumbling, set aside for another lot. Hands back the old one, so a replay can put it back just as it was.
func swap(o: Air_ = null) -> Air_:
	var was := s; s = o if o else Air_.new()
	for d in was.debris: d.m.visible = false
	for d in s.debris: d.m.visible = true
	dirty = true; return was
func clear() -> void:
	for d in s.debris: d.m.queue_free()
	s = Air_.new(); dirty = true; mm.visible_instance_count = 0
	for i in 2: RenderingServer.global_shader_parameter_set("uFlash%d" % i, Vector4.ZERO)
