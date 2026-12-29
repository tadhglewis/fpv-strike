class_name ReaperModel
extends Node3D
## The aircraft as it is seen from outside: long straight wings, a pusher propeller, a camera ball and what hangs under the wings.
const STAND := 1.72
var prop: Node3D; var blades: Node3D; var blur: Node3D; var gear: Node3D; var ball: Node3D; var stores := {"agm": [], "gbu": []}

static func make(w: BakedMap) -> ReaperModel:
	if VehicleModel.book.is_empty(): VehicleModel.load_all(w)
	var r := ReaperModel.new(); var t: Dictionary = VehicleModel.book.reaper; var o := VehicleModel.put_together(w, t, r); r.prop = o.prop; r.blades = o.blades; r.blur = o.blur; r.gear = o.gear; r.ball = o.ball; r.ball.rotation_order = EULER_ORDER_YXZ
	for k in r.stores:
		var i := 0
		while o.has(k + str(i)): r.stores[k].append(o[k + str(i)]); i += 1
	if VehicleModel.draws: # at speed each blade smears into a soft wedge over a faint disc
		var p := VehicleModel.paints(w); var n := 0
		for s in t.smears:
			var key := str(s.opacity)
			if not p.smear.has(key): var m := p.made(w.mats.file("smear")); m.set_shader_parameter("color", Vector3(s.color[0], s.color[1], s.color[2])); m.set_shader_parameter("opacity", s.opacity); p.smear[key] = m
			var q := VehicleModel.piece(VehicleModel.mesh(s.g), p.smear[key], {}, r.blur, 1); q.position.z = s.z; q.sorting_offset = n * 0.001; n += 1
	return r

## p: middle of the body. aim: what the camera ball looks at, or null while it stands on the ground. left: how many of each store still hang there
func show_at(p: PackedFloat64Array, yaw: float, bank: float, aim: Variant, left: Dictionary, dt: float) -> void:
	visible = true; position = Vector3(p[0], p[1], p[2]); rotation = Vector3(0, yaw, bank); var flying := aim != null; gear.visible = not flying; blades.visible = not flying; blur.visible = flying; prop.rotation.z = fmod(prop.rotation.z + dt * 170, TAU)
	for k in stores:
		for i in stores[k].size(): stores[k][i].visible = i < int(left[k])
	if flying: var l: Vector3 = transform.affine_inverse() * Vector3(aim[0], aim[1], aim[2]) - ball.position; ball.rotation = Vector3(atan2(l.y, Vector2(l.x, l.z).length()), atan2(-l.x, -l.z), 0)
	else: ball.rotation = Vector3(-0.3, 0, 0)
