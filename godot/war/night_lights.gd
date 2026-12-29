class_name NightLights
extends Node3D
## What gives people away after dark: headlights on anything that is driving, and the glow round anything that burns. Pools of light brighten what is already drawn there.
const POOLS := 28
const LAMPS := 96
var pools: Array = []
var lamp := ImmediateMesh.new()
var lamp_mat: ShaderMaterial
var on := {}
var t := 0.0
var n := 0
var dots: Array = []
func _init(w: BakedMap) -> void:
	var g := PlaneMesh.new(); g.size = Vector2(1, 1); g.subdivide_width = 5; g.subdivide_depth = 5
	for i in POOLS:
		var m := w.mats.file("pool"); m.set_shader_parameter("tHeight", w.height_tex); m.render_priority = 4; var q := MeshInstance3D.new(); q.mesh = g; q.material_override = m; q.layers = 1; q.visible = false; q.custom_aabb = AABB(Vector3(-1, -500, -1), Vector3(2, 1000, 2)); add_child(q); pools.append([q, m])
	lamp_mat = w.mats.file("lamp"); lamp_mat.render_priority = 11; var l := MeshInstance3D.new(); l.mesh = lamp; l.material_override = lamp_mat; l.layers = 1; l.custom_aabb = AABB(Vector3.ONE * -1e4, Vector3.ONE * 2e4); add_child(l); w.add_child(self); w.mats.share_again()
## One patch of light, wide across and long, lying on the ground
func _pool(x: float, z: float, yaw: float, wide: float, long: float, round_: bool, c: Vector3) -> void:
	if n >= POOLS: return
	var q: MeshInstance3D = pools[n][0]; var m: ShaderMaterial = pools[n][1]; n += 1; q.visible = true; q.transform = Transform3D(Basis(Vector3.UP, yaw).scaled_local(Vector3(wide, 1, long)), Vector3(x, 0, z)); m.set_shader_parameter("tone", c); m.set_shader_parameter("uRound", 1.0 if round_ else 0.0)
func _lamp(x: float, y: float, z: float, c: Vector3, size: float) -> void:
	if dots.size() < LAMPS: dots.append([Vector3(x, y, z), Color(c.x, c.y, c.z, 1), size])
func update(dt: float, units: Array, fires: Array, eye: Vector3) -> void:
	t += dt; n = 0; dots = []; var near := func(x: float, z: float) -> float: return (x - eye.x) ** 2 + (z - eye.z) ** 2
	fires.sort_custom(func(a: Object, b: Object) -> bool: return near.call(a.x, a.z) < near.call(b.x, b.z))
	for e in fires.slice(0, 12): var f: float = e.fire * (0.8 + 0.2 * sin(t * 11 + e.x) * sin(t * 7.3 + e.z)); var R: float = 14 + e.size * 9; _pool(e.x, e.z, 0, R * 2, R * 2, true, Vector3(13, 5.2, 1.3) * f); _lamp(e.x, e.y + e.size * 0.5, e.z, Vector3(5, 1.5, 0.25) * f, 2.4 + e.size * 2.6); _lamp(e.x, e.y + e.size * 2, e.z, Vector3(1.5, 0.4, 0.06) * f, 5 + e.size * 6) # and through its own smoke
	for u in units:
		var S: Variant = u.driver.shape if u.driver else null
		if S == null: continue
		var v := clampf(on.get(u, 0.0) + (dt * 2 if not u.out and u.speed > 0.4 else -dt * 4 if u.out else -dt / 5), 0, 1); on[u] = v
		if v < 0.05: continue
		var s := sin(u.yaw); var c := cos(u.yaw); var x: float = u.pos[0]; var z: float = u.pos[2]; var y: float = u.pos[1] + (1.15 if S.get("tracked", false) else 1.0); var hw: float = S.hw * 0.72; var F: float = S.hl + 0.1; var ahead := (eye.x - x) * -s + (eye.z - z) * -c; var facing := clampf(ahead / maxf(1, sqrt(near.call(x, z))) + 0.25, 0, 1)
		for a: float in [-hw, hw]:
			if facing > 0: _lamp(x - s * F + c * a, y, z - c * F - s * a, Vector3(7, 6.2, 4.6) * v * facing, 0.55)
			if ahead < 0: _lamp(x + s * F + c * a, y, z + c * F - s * a, Vector3(1.4, 0.08, 0.04) * v, 0.22)
		_pool(x - s * (F + 15), z - c * (F + 15), u.yaw, 20, 30, false, Vector3(11, 10, 7.6) * v)
	for i in range(n, POOLS): pools[i][0].visible = false
	lamp.clear_surfaces()
	if dots.is_empty(): return
	lamp.surface_begin(Mesh.PRIMITIVE_POINTS)
	for d in dots: lamp.surface_set_color(Color(d[1].r / 16.0, d[1].g / 16.0, d[1].b / 16.0)); lamp.surface_set_uv(Vector2(d[2], 0)); lamp.surface_add_vertex(d[0])
	lamp.surface_end()
