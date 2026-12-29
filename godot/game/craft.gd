class_name Craft
extends Node3D
## The drone itself: every piece of it, with blades that spin and blur as a camera sees them.
const SHUTTER := 1.0 / 1000
const READOUT := 0.0035
const COPIES := 20
var props: Array = [] # {n, casts, blur, m, a, turn}
var bells := {}
var solid: Array = [] # hidden from the drone's own camera, but still casting a shadow
var faint := false
var bombs: Array = [] # the pieces of each munition a dropper carries
var type := ""
func build(w: BakedMap, id: String, thin := false) -> void:
	faint = thin; type = id; var c: Dictionary = w.d.drones[id]; var hung := 0
	for p in c.pieces:
		var md: Dictionary = w.d.materials[p.mat] if p.mat is String else p.mat; var mt: Material
		if faint: md = md.duplicate(); md.transparent = true; md.opacity = 0.42; mt = w.mats.surface(md) # see-through, for the ghost of an earlier run
		else: mt = w.named[p.mat] if p.mat is String else w.mats.surface(md)
		var n := w.show_mesh(p.g, mt, BakedMap.xf(p.M), self, not faint, md.two)
		if not p.keep: solid.append(n)
		if id == "dropper" and absf(float(p.M[13]) + 0.08) < 1e-4: # three pieces to each munition
			if hung % 3 == 0: bombs.append([])
			bombs[-1].append(n); hung += 1
		if p.bell >= 0: bells.get_or_add(int(p.bell), []).append(n)
	for p in c.props:
		var md: Dictionary = w.d.materials[p.mat] if p.mat is String else p.mat; var at := Transform3D(Basis(), Vector3(p.at[0], p.at[1], p.at[2])); var mesh: ArrayMesh = p.g; var n := w.show_mesh(mesh, w.mats.surface(md), at, self, not faint, md.two); var see := md.duplicate(); see.transparent = true; var m := w.mats.surface(see, ["SWEEP"]); m.render_priority = 5
		var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = mesh; mm.instance_count = COPIES
		for i in COPIES: mm.set_instance_transform(i, Transform3D())
		var b := MultiMeshInstance3D.new(); b.multimesh = mm; b.material_override = m; b.transform = at; b.layers = 1; b.visible = false; b.extra_cull_margin = 1.0; add_child(b); props.append({"mesh": mesh, "R": float(p.R), "eff": 1.0, "n": n, "blur": b, "m": m, "a": float(p.a), "turn": float(p.turn)})
## Flown from its own camera: the whole craft still casts a shadow, but only the props, front motors and front arms are drawn
func ghost(on: bool) -> void:
	for n in solid: n.layers = 0 if on else 1
func load_(n: int) -> void:
	for i in bombs.size():
		for b in bombs[i]: b.visible = i < n
## How much of each blade is left when a rotor gives this share of its thrust. One blade breaks first, as an unlucky strike does.
static func blades_left(eff: float, seed_: int) -> Array:
	var loss := 1 - eff
	if loss < 0.02: return [1.0, 1.0, 1.0]
	var l := [maxf(0.2, 1 - minf(0.7, 0.14 + loss * 1.25)), maxf(0.2, 1 - maxf(0, loss - 0.22) * 1.3), maxf(0.2, 1 - maxf(0, loss - 0.45) * 1.1)]; return [l[seed_ % 3], l[(seed_ + 1) % 3], l[(seed_ + 2) % 3]]
## Snap or replace blades to match each rotor's remaining thrust. Only touches rotors that changed.
func damage(eff: PackedFloat64Array) -> void:
	for i in props.size():
		var p: Dictionary = props[i]; var e := roundf((eff[i] if i < eff.size() else 1.0) * 50) / 50
		if e == p.eff: continue
		p.eff = e
		if not p.has("whole"): p.whole = p.mesh.surface_get_arrays(0)
		var a: Array = p.whole.duplicate(); var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX].duplicate(); var left := blades_left(e, i * 2 + 1); var R: float = p.R
		if type == "freestyle": # whatever stuck out past the break folds down to a ragged end
			for k in v.size():
				var q := v[k]; var far := sqrt(q.x * q.x + q.z * q.z); var end: float = left[(int(floorf(atan2(-q.z, q.x) / 2.0944 + 0.5)) + 3) % 3]
				if end >= 1: continue
				end = (end + 0.05 * sin(q.x * 900 + q.z * 700)) * R
				if far > end: v[k] = Vector3(q.x * end / far, q.y, q.z * end / far)
		else: var nor: PackedVector3Array = a[Mesh.ARRAY_NORMAL].duplicate(); _blades(v, nor, R, -float(p.turn), left); a[Mesh.ARRAY_NORMAL] = nor
		a[Mesh.ARRAY_VERTEX] = v; var m: ArrayMesh = p.mesh; m.clear_surfaces(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
## Three twisted, cambered blades after the hub, shortened to a ragged snapped end. Points are kept in the order their triangles first ask for them, as they were saved.
static var _order := PackedInt32Array()
static func _blades(v: PackedVector3Array, nor: PackedVector3Array, R: float, dir: float, left: Array) -> void:
	const N := 16; const C := 6; const RAG := [0.0, -0.05, 0.035, -0.015, 0.05, -0.04, 0.01]; const EACH := (N + 1) * (C + 1); var from := v.size() - 3 * EACH
	if _order.is_empty():
		for i in N:
			for j in C:
				for o in [i * (C + 1) + j, i * (C + 1) + j + 1, (i + 1) * (C + 1) + j, (i + 1) * (C + 1) + j + 1]:
					if not _order.has(o): _order.append(o)
	var pos := PackedVector3Array(); pos.resize(EACH); var face := PackedVector3Array()
	for b in 3:
		var lb: float = left[b]; face.clear(); face.resize(EACH)
		for i in N + 1:
			var t0 := 0.06 + 0.94 * i / N; var t1 := minf(t0, lb); var ch := R * (0.12 + 0.13 * pow(sin(minf(1, t1 * 1.35) * 2.5), 1.2)) * (sqrt(maxf(0.02, 1 - pow((t1 - 0.93) / 0.071, 2))) if t1 > 0.93 else 1.0); var tw := atan2(0.21, t1 + 0.12) * dir
			for j in C + 1:
				var u := float(j) / C - 0.42; var t: float = minf(t0, lb + RAG[(j + b * 2) % 7]) if lb < 1 else t0; var cam := 0.09 * ch * (1 - pow(2.0 * j / C - 1, 2)); var x := t * R; var y := u * ch * sin(tw) + cam; var z := u * ch * cos(tw) * dir; var a := b * 2.0944 + 0.12 * t * t * dir
				pos[i * (C + 1) + j] = Vector3(x * cos(a) + z * sin(a), y, -x * sin(a) + z * cos(a))
		for i in N:
			for j in C:
				var o := i * (C + 1) + j
				for f in [[o, o + 1, o + C + 1], [o + 1, o + C + 2, o + C + 1]]:
					var n := (pos[f[2]] - pos[f[1]]).cross(pos[f[0]] - pos[f[1]])
					for k in f: face[k] += n
		for i in EACH: v[from + b * EACH + i] = pos[_order[i]]; nor[from + b * EACH + i] = face[_order[i]].normalized()
## Motor speeds in rad/s, in the order the physics uses
func spin(om: PackedFloat64Array, dt: float) -> void:
	for i in props.size():
		var p: Dictionary = props[i]; var s := om[i] if i < om.size() else 0.0; var arc := s * SHUTTER; var moving := arc > 0.03; p.a = fmod(p.a + s * dt * p.turn, 6.2832); p.n.rotation.y = p.a; p.n.layers = 0 if moving else 1; p.blur.visible = moving
		for b in bells.get(i, []): b.rotation.y = p.a
		if not moving: continue
		# Share of the exposure a blade spends over any one spot, split across the copies that land there
		var k := minf(1.0, 0.3 / maxf(arc, 1e-3)); var share := minf(0.985, 0.3 / maxf(arc, 1e-3)); var hits := maxf(1.0, COPIES * k); var m: ShaderMaterial = p.m
		m.set_shader_parameter("uAngle", p.a); m.set_shader_parameter("uSweep", arc * p.turn); m.set_shader_parameter("uBend", s * READOUT * p.turn); m.set_shader_parameter("uFaint", 1 - pow(1 - share, 1 / hits))
