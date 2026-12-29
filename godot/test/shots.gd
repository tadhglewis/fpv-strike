extends Node
## Draws the same views as the original and saves them, to compare side by side
func _ready() -> void:
	await get_tree().process_frame
	var t0 := Time.get_ticks_msec(); var w := BakedMap.new(); var a := OS.get_cmdline_user_args(); var map: String = a[0] if a.size() else "lowlands"; var sky: String = a[1] if a.size() > 1 else "day"; w.open(map, sky); print("loaded in ", Time.get_ticks_msec() - t0, " ms"); var p := Post.new(); add_child(p); p.setup(w, Viewport.MSAA_2X); p.resize(Vector2i(1280, 720), Vector2(1280, 720)); p.screen.visible = false
	var out := SubViewport.new(); out.size = Vector2i(1280, 720); out.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(out); var r := ColorRect.new(); r.size = Vector2(1280, 720); r.material = p.u; out.add_child(r); p.u.set_shader_parameter("lens", 0.16)
	for v in JSON.parse_string(FileAccess.get_file_as_string("res://test/%s" % (OS.get_environment("VIEWS") if OS.get_environment("VIEWS") else "views.json")))[map]:
		if a.size() > 2 and not v.name in a.slice(2): continue # only these views
		if v.has("agl"): v.from[1] = w.height(v.from[0], v.from[2]) + v.agl[0]; v.to[1] = w.height(v.to[0], v.to[2]) + v.agl[1]
		p.cam.look_at_from_position(Vector3(v.from[0], v.from[1], v.from[2]), Vector3(v.to[0], v.to[1], v.to[2])); p.cam.fov = v.fov; p.cam.near = v.get("near", 0.05); w.focus = {"at": v.to, "m": v.get("m", maxf(1, 0.6 / tan(deg_to_rad(v.fov) / 2)))} if v.has("near") else null # with a near edge it is the Reaper's long lens
		for i in 8: p.draw(5.0, 0.0); await get_tree().process_frame; RenderingServer.force_draw(false)
		if w.city: # houses close by are unpacked one or two a frame
			for i in 70: p.draw(5.0, 0.0); await get_tree().process_frame; RenderingServer.force_draw(false)
			print(v.name, " houses still to come: ", w.city.houses._todo.size())
		RenderingServer.force_draw(false); out.get_texture().get_image().save_png("res://baked/shots/godot-%s-%s-%s.png" % [map, sky, v.name])
	print("done, ", Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME), " triangles, ", Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME), " draws"); get_tree().quit()
