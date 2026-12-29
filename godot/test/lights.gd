extends "res://test/gpu.gd"
## Our own lighting against Godot's, same view: how long a frame takes with each. FPV_TEST=1 Godot --path godot res://test/lights.tscn -- <mission> <drone> <folder>
func shot(to: String) -> void: await RenderingServer.frame_post_draw; get_window().get_texture().get_image().save_png(to)
func go(what: PackedStringArray) -> void:
	while busy: await get_tree().process_frame
	menu.fresh = false; menu.start(find(what[0])); await wait(0.1)
	while busy: await get_tree().process_frame
	war.launch(what[1]); await wait(0.6); paused = true; menu.hide_(); scale = 1.0; fit(); var sc := post.scene
	var list := []; var cast := []; var mats_ := {}
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if not n.is_visible_in_tree() or n is not MeshInstance3D and n is not MultiMeshInstance3D: continue
		if n.layers == 2: cast.append(n); continue
		var m: Material = n.material_override
		if m == null and n is MeshInstance3D and n.mesh and n.mesh.get_surface_count(): m = n.get_active_material(0)
		if m is not ShaderMaterial or not m.shader: continue
		var code: String = m.shader.code
		if "blend_" in code or "sky" in m.shader.resource_path or "depth_test_disabled" in code: continue
		if not mats_.has(m):
			var s := StandardMaterial3D.new(); s.roughness = 0.9; s.vertex_color_use_as_albedo = false; s.albedo_color = Color(0.5, 0.48, 0.42)
			for p in m.shader.get_shader_uniform_list():
				var v: Variant = m.get_shader_parameter(p.name)
				if v is Texture2D and s.albedo_texture == null and v.get_width() <= 2048 and p.name in ["map", "tMap", "albedoMap", "uMap", "t"]: s.albedo_texture = v
			s.uv1_triplanar = false; mats_[m] = s
		list.append([n, n.material_override, mats_[m]])
	print(list.size(), " things, ", cast.size(), " shadow things, ", mats_.size(), " materials")
	var sun := DirectionalLight3D.new(); sun.light_energy = 2.0; sun.shadow_enabled = true; sun.directional_shadow_max_distance = 300.0; sun.directional_shadow_blend_splits = false; sun.visible = false; sc.add_child(sun); sun.look_at_from_position(w.sun_dir * 10.0, Vector3.ZERO)
	RenderingServer.directional_shadow_atlas_set_size(3072, true)
	var ours := func() -> void:
		sun.visible = false; w.shadow_cam.cull_mask = 2; paused = true
		for x in list: x[0].material_override = x[1]; x[0].cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var godots := func(splits: int, shadow_: bool) -> void:
		sun.visible = true; sun.shadow_enabled = shadow_; sun.directional_shadow_mode = splits as DirectionalLight3D.ShadowMode; w.shadow_cam.cull_mask = 0
		for x in list: x[0].material_override = x[2]; x[0].cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	var sets := {"ours": ours, "Godot, no shadow": godots.bind(0, false), "Godot, one shadow": godots.bind(0, true), "Godot, four cascades": godots.bind(2, true)}; var got := {}
	for k: String in sets: got[k] = []; sets[k].call(); await wait(1.2); await shot("%s/%s.png" % [what[2], k.replace(", ", "-").replace(" ", "-")]); print("%s: %d draws" % [k, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)])
	for i in 4:
		for k: String in sets: sets[k].call(); await frames_(1.0, got[k])
	for k: String in sets: print("%-22s quick %.1f ms, middle %.1f ms" % [k, low(got[k]), got[k][got[k].size() / 2]])
	print("done"); get_tree().quit()
