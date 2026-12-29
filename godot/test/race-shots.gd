extends Node
## Pictures of a race course from beside its first gates, to compare before and after a change
func _ready() -> void:
	await get_tree().process_frame
	var a := OS.get_cmdline_user_args(); var w := BakedMap.new(); w.open(a[0], a[1]); var p := Post.new(); add_child(p); p.setup(w, Viewport.MSAA_2X); p.resize(Vector2i(960, 540), Vector2(960, 540)); var out := SubViewport.new(); out.size = Vector2i(960, 540); out.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(out); var r := ColorRect.new(); r.size = Vector2(960, 540); r.material = p.u; out.add_child(r); p.u.set_shader_parameter("lens", 0.16)
	for m: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")).missions:
		if m.id != a[2]: continue
		var gates := Course.lay_gates(m.course, w.height); var g := Gear.new(w, m.id, m.course.get("start")); g.show_next(1); await get_tree().process_frame
		for i in a.slice(5):
			var at: Vector3; var to: Vector3
			if i == "pad": var s: Dictionary = m.course.start; to = Vector3(s.x, w.height(s.x, s.z), s.z); at = to + Vector3(1.6, 1.5, 1.2)
			else: var q: Course.Gate = gates[int(i)]; to = Vector3(q.p[0], q.p[1], q.p[2]); var f := Vector3(q.f[0], q.f[1], q.f[2]); at = to - f * 8 + Vector3(1.5, 1.2, 0) if absf(f.y) < 0.5 else to + Vector3(6, 4, 5)
			p.cam.look_at_from_position(at, to); p.cam.fov = 60
			for k in 10: p.draw(5.0, 0.0); await get_tree().process_frame; RenderingServer.force_draw(false)
			out.get_texture().get_image().save_png("%s/%s-%s-%s.png" % [a[4], a[2], i, a[3]])
	print("done"); get_tree().quit()
