class_name Marks
extends RefCounted
## What vehicles leave on the ground: tyre and track marks, scrapes, a shed track, and the churned mud round one that has sunk in.
## Pieces kept before the oldest give way to new ones
const MAX := 9000
## Pieces in one mesh. A mesh is only made once it is needed.
const PART := 1000
const TYRE := 0
const TRACK := 1
const GOUGE := 2
## One line being drawn: where it got to, and which way it was going
class Line:
	var x := 0.0; var z := 0.0; var dx := 0.0; var dz := 0.0; var v := 0.0; var on := false
	## Mud still stuck to the tread, carried onto the road
	var dirt := 0.0
static func of(world: Object) -> Marks:
	if not world.has_meta("marks"): world.set_meta("marks", Marks.new(world))
	return world.get_meta("marks")

var n := 0; var extra: Array[Node3D] = []; var parts: Array[MeshInstance3D] = []; var skin: ShaderMaterial; var plate: ArrayMesh; var steel: ShaderMaterial; var wet: ShaderMaterial; var _w: WeakRef
var w: Object: get = _world
func _world() -> Object: return _w.get_ref() if _w else null
var land: Driving.Land: get = _land
func _land() -> Driving.Land: return Driving.Land.of(w)
## The last piece laid, as sent to the graphics card
var at := PackedFloat32Array(); var says := PackedFloat32Array()
func _init(world: Object) -> void: _w = weakref(world); at.resize(12); says.resize(32)
## A material made after the sun and the haze were handed out
func _lit(m: ShaderMaterial) -> ShaderMaterial:
	var shared: Dictionary = w.mats.shared
	for k in shared: m.set_shader_parameter(k, shared[k])
	return m
func _part(i: int) -> RID:
	while parts.size() <= i:
		if skin == null: skin = _lit(w.mats.file("marks")); skin.render_priority = 1
		var a := []; a.resize(Mesh.ARRAY_MAX); var p := PackedVector3Array(); p.resize(PART * 4); var c := PackedFloat32Array(); c.resize(PART * 16); var ix := PackedInt32Array(); ix.resize(PART * 6)
		for q in PART:
			for k in 6: ix[q * 6 + k] = q * 4 + [0, 1, 2, 1, 3, 2][k]
		a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_CUSTOM0] = c; a[Mesh.ARRAY_CUSTOM1] = c; a[Mesh.ARRAY_INDEX] = ix; var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT | Mesh.ARRAY_FLAG_USE_DYNAMIC_UPDATE)
		var s := MeshInstance3D.new(); s.mesh = m; s.material_override = skin; s.layers = 1; s.custom_aabb = AABB(Vector3.ONE * -1e4, Vector3.ONE * 2e4); s.sorting_offset = parts.size(); w.add_child(s); parts.append(s) # the same middle for all, so that they are laid over one another in the order they were made
	return parts[i].mesh.get_rid()
func _corner(c: int, px: float, pz: float, ux: float, uz: float, s: float, half: float, v: float, kd: float, k: float) -> void:
	var X := px + uz * s * half; var Z := pz - ux * s * half; var nx: float = land.h(X - 0.5, Z) - land.h(X + 0.5, Z); var nz: float = land.h(X, Z - 0.5) - land.h(X, Z + 0.5); var nl := sqrt(nx * nx + 1 + nz * nz); var o := c * 3
	at[o] = X; at[o + 1] = land.h(X, Z); at[o + 2] = Z; o = c * 8; says[o] = s; says[o + 1] = v; says[o + 2] = kd; says[o + 3] = k; says[o + 4] = nx / nl; says[o + 5] = 1 / nl; says[o + 6] = nz / nl; says[o + 7] = n
## Carry a line on to x, z. `half` is half its width, `hard` 0 on soil to 1 on a sealed road, `k` how strong it shows.
func draw(l: Line, x: float, z: float, half: float, kind: int, hard: float, k: float) -> void:
	if not l.on or k < 0.03: l.on = k >= 0.03; l.x = x; l.z = z; l.dx = 0.0; l.dz = 0.0; return
	var dx := x - l.x; var dz := z - l.z; var d := sqrt(dx * dx + dz * dz)
	if d < 0.25: return
	if d > 9: l.x = x; l.z = z; l.dx = 0.0; l.dz = 0.0; return
	dx /= d; dz /= d
	if l.dx == 0.0 and l.dz == 0.0: l.dx = dx; l.dz = dz
	var i := n % MAX; n += 1; var kd := kind + clampf(hard, 0.0, 1.0) * 0.499
	_corner(0, l.x, l.z, l.dx, l.dz, -1, half, l.v, kd, k); _corner(1, l.x, l.z, l.dx, l.dz, 1, half, l.v, kd, k); _corner(2, x, z, dx, dz, -1, half, l.v + d, kd, k); _corner(3, x, z, dx, dz, 1, half, l.v + d, kd, k)
	# The last stretch bends to meet this one
	l.x = x; l.z = z; l.dx = dx; l.dz = dz; l.v = fmod(l.v + d, 858); var m := _part(i / PART); var q := i % PART
	RenderingServer.mesh_surface_update_vertex_region(m, 0, q * 48, at.to_byte_array()); RenderingServer.mesh_surface_update_attribute_region(m, 0, q * 128, says.to_byte_array())
	if n > MAX - 1000: skin.set_shader_parameter("uHead", float(n))

# ---- pressed grass
## Grass pressed down where something heavy went, to at most this share of its density. Sent to the graphics card as squares of 256 m, only those that changed: tBent holds the share left, 1 where nobody drove.
var bent := {}; var fresh := {}; var sent := 0.0; var squares: Array[Image] = []; var tex: Texture2DArray
func flatten(x: float, z: float, keep: float) -> void:
	var i := floori(x) + 1024; var j := floori(z) + 1024
	if i < 0 or j < 0 or i > 2047 or j > 2047: return
	var o := (j * 2048 + i) * 4 + 2; var A: PackedByteArray = w.aux_px; var was: int = bent.get(o, A[o]); var to := floori(was * keep + 0.5)
	if A[o] <= to: return
	bent[o] = was; A[o] = to; _press(i, j, float(to) / was)
func _press(i: int, j: int, share: float) -> void:
	if tex == null:
		for k in 64: var m := Image.create_empty(256, 256, false, Image.FORMAT_R8); m.fill(Color.WHITE); squares.append(m)
		tex = Texture2DArray.new(); tex.create_from_images(squares); w.mats.share("tBent", tex)
	var s := (j >> 8) * 8 + (i >> 8); squares[s].set_pixel(i & 255, j & 255, Color(share, 0, 0)); fresh[s] = true
## Send pressed grass to the graphics card, not more than once in a while
func tidy(t: float) -> void:
	if fresh.size() and absf(t - sent) > 1.2: sent = t; _send()
func _send() -> void:
	for s: int in fresh: tex.update_layer(squares[s], s)
	fresh.clear()

# ---- a thrown track
func _paint(more: Dictionary, hex: int) -> ShaderMaterial:
	var d: Dictionary = w.d.materials.earth.duplicate(); d.merge(more, true); var c := Color.hex(hex << 8 | 255).srgb_to_linear(); d.color = [c.r, c.g, c.b]; d.vcol = true; d.rmap = null; d.mmap = null; return _lit(w.mats.surface(d))
## A thrown track, link by link, flat on the ground along `way`, which starts under the front wheel and runs back.
func shed(way: Array, width: float, length: float, side: float) -> MultiMeshInstance3D:
	const PITCH := 0.165
	var count := floori(length / PITCH + 0.5); var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true
	if plate == null:
		var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); var all := [[0.96, 0.035, 0.148, 0.0, 0.03, 0.0], [1.0, 0.03, 0.035, 0.0, 0.05, 0.045], [0.1, 0.085, 0.07, -0.17, 0.085, 0.0], [0.1, 0.085, 0.07, 0.17, 0.085, 0.0]]
		for x: float in [-0.36, -0.12, 0.12, 0.36]: all.append([0.13, 0.045, 0.07, x, 0.03, 0.083])
		for b: Array in all: var m := BoxMesh.new(); m.size = Vector3(b[0], b[1], b[2]); st.append_from(m, 0, Transform3D(Basis(), Vector3(b[3], b[4], b[5])))
		plate = st.commit(); steel = _paint({"rough": 0.58, "metal": 0.6, "map": null, "normal": null}, 0x4b4842)
	mm.mesh = plate; mm.instance_count = count; var seg := 0; var x: float = way[0][0]; var z: float = way[0][1]; var px := x; var pz := z; var g := land.ground
	for i in count:
		# Walk back along the way, straight on past its end, with the slack lying in a slight snake
		while seg < way.size() - 1 and Driving.hyp(way[seg + 1][0] - x, way[seg + 1][1] - z) < PITCH * 1.5: seg += 1
		var q: Array = way[mini(seg + 1, way.size() - 1)]; var tx: float = q[0] - x; var tz: float = q[1] - z
		if sqrt(tx * tx + tz * tz) < PITCH: tx = x - px; tz = z - pz
		var L := sqrt(tx * tx + tz * tz); L = L if L != 0.0 else 1.0; tx /= L; tz /= L; var t := float(i) / count; var late := maxf(0, t - 0.55); var s := (sin(i * 0.17) * 0.09 + side * 0.5 * late * late * 5) * minf(1, i / 14.0); var cx := x - tz * s; var cz := z + tx * s; var dw := cos(i * 0.17) * 0.093 + side * 0.4 * late
		var Z := Vector3(tx - tz * dw, 0, tz + tx * dw).normalized(); Z.y = (g.call(cx + Z.x * 0.4, cz + Z.z * 0.4) - g.call(cx - Z.x * 0.4, cz - Z.z * 0.4)) / 0.8; Z = Z.normalized(); var X := Vector3(Z.z, 0, -Z.x).normalized(); var Y := Z.cross(X)
		mm.set_instance_transform(i, Transform3D(Basis(X * width, Y, Z), Vector3(cx, g.call(cx, cz) + 0.012 + 0.012 * Rand.hash2(i, 3, 7), cz)))
		if i % 3 == 0: flatten(cx, cz, 0.12)
		var k := 0.55 + 0.6 * Rand.hash2(i, 9, 4); var r := Rand.hash2(i, 5, 8); mm.set_instance_color(i, Color(k, k * lerpf(0.94, 1, r), k * lerpf(0.84, 0.97, r))); px = x; pz = z; x += tx * PITCH; z += tz * PITCH
	var im := MultiMeshInstance3D.new(); im.multimesh = mm; im.material_override = steel; im.layers = 1; var c := MultiMeshInstance3D.new(); c.multimesh = mm; c.material_override = _lit(w.mats.caster(false)); c.layers = 2; im.add_child(c); w.add_child(im); _keep(im); return im
func _keep(m: Node3D) -> void:
	extra.append(m)
	if extra.size() > 40: extra.pop_front().queue_free()

# ---- churned mud
## Mud heaped along both sides of wheels that dug themselves in, with the deep ruts that led there.
class Mire:
	const U := [-3.1, -2.3, -1.75, -1.3, -0.95, -0.6, 0.6, 0.95, 1.3, 1.75, 2.3, 3.1]
	const H := [-0.05, 0.3, 0.85, 1.0, 0.5, 0.0, 0.0, 0.5, 1.0, 0.85, 0.3, -0.05]
	var P := PackedVector3Array(); var uv := PackedVector2Array(); var up := PackedFloat32Array(); var col := PackedColorArray(); var ix := PackedInt32Array(); var was := -1.0; var mesh := ArrayMesh.new()
	## Which way each point faces: a part that stays and a part that grows with the height of the heaps, since only the heights change
	var flat := PackedVector3Array(); var lean := PackedVector3Array()
	## How deep it has got, 0..1
	func deepen(k: float) -> void:
		if absf(k - was) < 0.04: return
		was = k; var e := minf(1, k * 1.15); var low := 0.04 * (1 - k); var p := P.duplicate(); var nor := PackedVector3Array(); nor.resize(p.size())
		for i in p.size(): p[i].y += up[i] * e - low; nor[i] = (flat[i] + lean[i] * e).normalized()
		var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = nor; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_COLOR] = col; a[Mesh.ARRAY_INDEX] = ix; mesh.clear_surfaces(); mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
## Sizes in metres: `track` and `half` as for the marks, from `front` to `back` and a tail behind; `stands` is where the driven wheels are
func mire(x: float, z: float, yaw: float, track: float, half: float, front: float, back: float, tail: float, stands: Array) -> Mire:
	var o := Mire.new(); var W := Mire.U.size(); var dz := 0.22; var rows := ceili((back + tail - front) / dz); var s := sin(yaw); var c := cos(yaw)
	for side: float in [-1.0, 1.0]:
		for j in rows + 1:
			var v := front + j * dz; var behind := v - back; var end := clampf(j / 3.0, 0.0, 1.0) * clampf((rows - j) / 7.0, 0.0, 1.0); var wheel := 0.0
			for a: float in stands: wheel = maxf(wheel, 1 - absf(v - a) / 1.15)
			var b0 := (behind - 0.75) / 0.7; var b1 := (behind - 0.9) / 0.6; var h := (0.11 + 0.17 * maxf(0, wheel) + 0.17 * exp(-(b0 * b0))) * end
			for i in W:
				var u: float = Mire.U[i]; var H: float = Mire.H[i]; var n1 := Rand.vnoise(v * 2.6 + side * 9, i * 0.8 + x, 5); var n2 := Rand.vnoise(v * 6.5, i * 1.9 + side * 5 + z, 6); var a := side * track + u * half * (1 + (n1 - 0.5) * 0.3); var b := v + (n2 - 0.5) * 0.16; var px := x + c * a + s * b; var pz := z - s * a + c * b; var heap := 0.13 * exp(-(b1 * b1)) if behind > 0.1 and absf(u) < 1 else 0.0
				var rise := maxf(-0.05, H * h * (0.5 + n1 * 0.75 + n2 * 0.4) + heap * n2 * 1.6) + (0.025 if H <= 0 and absf(u) < 1 else 0.0); var k := 0.55 if absf(u) < 1 else 0.85 + minf(0.4, rise * 1.5)
				o.P.append(Vector3(px, land.h(px, pz), pz)); o.uv.append(Vector2(a, b)); o.up.append(rise); o.col.append(Color(k, k * 0.97, k * 0.93))
			if j < rows:
				for i in W - 1: var q := ((rows + 1) * W if side > 0 else 0) + j * W + i; o.ix.append_array(PackedInt32Array([q, q + 1, q + W, q + 1, q + W + 1, q + W]))
	for side: float in [-1.0, 1.0]:
		var v := front
		while v < back + tail: flatten(x + c * side * track + s * v, z - s * side * track + c * v, 0.08); v += 0.6
	o.flat.resize(o.P.size()); o.lean.resize(o.P.size())
	for i in range(0, o.ix.size(), 3):
		var a := o.ix[i]; var b := o.ix[i + 1]; var d := o.ix[i + 2]; var e := o.P[d] - o.P[a]; var f := o.P[b] - o.P[a]; var ey := o.up[d] - o.up[a]; var fy := o.up[b] - o.up[a]; var stays := e.cross(f); var grows := Vector3(ey * f.z - e.z * fy, 0, e.x * fy - ey * f.x)
		for q: int in [a, b, d]: o.flat[q] += stays; o.lean[q] += grows
	if wet == null: wet = _paint({"rough": 0.93, "metal": 0.0, "normalScale": [0.7, 0.7]}, 0xb09a80) # its own gloss looks like foil on heaps
	_keep(w.show_mesh(o.mesh, wet, Transform3D())); _lit(extra[-1].get_child(0).material_override); return o
## A clean field for the next attempt
func clear() -> void:
	if bent.size():
		var A: PackedByteArray = w.aux_px
		for o: int in bent: A[o] = bent[o]; var p := o >> 2; _press(p & 2047, p >> 11, 1.0)
		bent.clear(); _send()
	n = 0
	for m in parts: m.queue_free()
	for m in extra: m.queue_free()
	parts.clear(); extra.clear()
	if skin: skin.set_shader_parameter("uHead", 0.0)
