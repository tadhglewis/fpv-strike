class_name Post
extends Node
## The picture chain: 3D scene with shadow map, contact shading, shutter blur, bloom, edge smoothing, then the camera look.
## Each step is a viewport inside the one that uses it, because Godot draws inner viewports first.
var scene: SubViewport
var shadow: SubViewport
var cam: Camera3D
var world: BakedMap
var u: ShaderMaterial
var comp_m: ShaderMaterial
var ao_m: ShaderMaterial
var edge_m: ShaderMaterial
var depth_m: ShaderMaterial
var passes: Array = [] # [viewport, divisor]
var blurs: Array = []
var smooth_vp: SubViewport
var prev := Projection()
var was_at := Vector3(1e9, 0, 0)
var was_seen := false
var screen: ColorRect

## Drawing with Metal or Vulkan, not the browser's WebGL. There a picture only keeps its alpha, which carries the distance here, when it may be see-through.
static func direct() -> bool: return RenderingServer.get_current_rendering_method() != "gl_compatibility"
static func mat(name: String) -> ShaderMaterial: var m := ShaderMaterial.new(); m.shader = load("res://view/shaders/%s.gdshader" % name); return m
func pass_in(parent: Node, m: ShaderMaterial, div: float) -> SubViewport:
	var v := SubViewport.new(); v.use_hdr_2d = true; v.disable_3d = true; v.render_target_update_mode = SubViewport.UPDATE_ALWAYS; parent.add_child(v); var r := ColorRect.new(); r.material = m; r.set_anchors_preset(Control.PRESET_FULL_RECT); v.add_child(r); passes.append([v, div]); return v

func setup(w: BakedMap, msaa: int) -> void:
	world = w; u = mat("out"); comp_m = mat("comp"); ao_m = mat("ao"); edge_m = mat("edge"); depth_m = mat("depth"); var layer := CanvasLayer.new(); layer.layer = -10; add_child(layer); screen = ColorRect.new(); screen.material = u; screen.set_anchors_preset(Control.PRESET_FULL_RECT); layer.add_child(screen)
	smooth_vp = pass_in(self, edge_m, 1.0); var at := smooth_vp; var div := 128.0
	for i in range(4, -1, -1):
		var mv := mat("blur"); var mh := mat("blur"); div = 4.0 * pow(2.0, i); var v := pass_in(at, mv, div); var hz := pass_in(v, mh, div); mv.set_shader_parameter("t", hz.get_texture()); edge_m.set_shader_parameter("b%d" % (i + 1), v.get_texture())
		for m in [mv, mh]: m.set_shader_parameter("R", 3 + 2 * i)
		blurs.push_front([mh, mv, v, div]); at = hz
	var bm := mat("bright"); var bright := pass_in(at, bm, 4.0)
	for i in 5: blurs[i][0].set_shader_parameter("t", bright.get_texture() if i == 0 else blurs[i - 1][2].get_texture())
	var comp := pass_in(bright, comp_m, 1.0); bm.set_shader_parameter("t", comp.get_texture()); edge_m.set_shader_parameter("t", comp.get_texture()); var ao := pass_in(comp, ao_m, 2.0)
	scene = SubViewport.new(); scene.use_hdr_2d = true; scene.own_world_3d = true; scene.transparent_bg = direct(); scene.msaa_3d = msaa as Viewport.MSAA; scene.positional_shadow_atlas_size = 0; scene.render_target_update_mode = SubViewport.UPDATE_ALWAYS; ao.add_child(scene); passes.append([scene, 1.0])
	comp_m.set_shader_parameter("tScene", scene.get_texture()); comp_m.set_shader_parameter("tNear", scene.get_texture()); comp_m.set_shader_parameter("tAo", ao.get_texture()); ao_m.set_shader_parameter("tScene", scene.get_texture()); u.set_shader_parameter("tDiffuse", smooth_vp.get_texture())
	scene.add_child(w); cam = Camera3D.new(); cam.near = 0.05; cam.far = 9000.0; cam.cull_mask = 1; scene.add_child(cam); cam.make_current(); var e := Environment.new(); e.background_mode = Environment.BG_COLOR; e.background_color = Color.BLACK; e.ambient_light_source = Environment.AMBIENT_SOURCE_DISABLED; e.reflected_light_source = Environment.REFLECTION_SOURCE_DISABLED; cam.environment = e
	var q := MeshInstance3D.new(); var qm := QuadMesh.new(); q.mesh = qm; q.material_override = depth_m; depth_m.render_priority = 127; q.custom_aabb = AABB(Vector3.ONE * -1e4, Vector3.ONE * 2e4); cam.add_child(q); q.layers = 1
	shadow = SubViewport.new(); shadow.use_hdr_2d = true; shadow.size = Vector2i.ONE * w.shadow_px; shadow.render_target_update_mode = SubViewport.UPDATE_ONCE; scene.add_child(shadow); w.shadow_cam.environment = Environment.new(); w.shadow_cam.environment.background_mode = Environment.BG_COLOR; w.shadow_cam.environment.background_color = Color.WHITE; shadow.add_child(w.shadow_cam); w.shadow_cam.make_current(); w.mats.share("tShadow", shadow.get_texture())
	comp_m.set_shader_parameter("exposure", w.light.exposure); u.set_shader_parameter("tint", w.light.tint); u.set_shader_parameter("sat", w.light.sat); u.set_shader_parameter("gain", w.light.gain)

func resize(size: Vector2i, shown: Vector2) -> void:
	for p in passes: p[0].size = Vector2i(maxi(2, roundi(size.x / p[1])), maxi(2, roundi(size.y / p[1])))
	var px := Vector2.ONE / Vector2(size)
	for m in [comp_m, ao_m, edge_m, u]: m.set_shader_parameter("px", px)
	for b in blurs: b[0].set_shader_parameter("dir", Vector2(px.x * b[3], 0)); b[1].set_shader_parameter("dir", Vector2(0, px.y * b[3]))
	u.set_shader_parameter("res", Vector2(size)); u.set_shader_parameter("asp", shown.x / shown.y)

func draw(t: float, dt: float) -> void:
	u.set_shader_parameter("t", fmod(t, 100.0)); world.update(t, cam)
	world.aim_shadow(cam); shadow.render_target_update_mode = SubViewport.UPDATE_ONCE # every frame: with an old one, whatever moves is shaded by where it was, and flashes
	var tn := tan(deg_to_rad(cam.fov) / 2.0); var asp := float(scene.size.x) / scene.size.y; var pj := Projection.create_perspective(cam.fov, asp, 0.05, 9000.0); var at := cam.global_transform; var here := pj * Projection(at.affine_inverse())
	comp_m.set_shader_parameter("lens2", Vector2(tn * asp, tn)); comp_m.set_shader_parameter("reproj", prev * Projection(at)); depth_m.set_shader_parameter("scale", 0.5 / tn)
	var jump := not was_seen or was_at.distance_to(at.origin) > 4.0 + dt * 90.0; was_at = at.origin; was_seen = true; prev = here; comp_m.set_shader_parameter("shutter", 0.0 if jump or dt <= 0.0 else minf(1.0, 0.09 / 60.0 / maxf(dt, 1.0 / 240.0)))
