extends Node
## A vehicle driving under the Reaper's long lens, with the camera keeping pace: its own shading must not jump from one picture to the next. Says how much of it does, and saves four pictures in a row.
func _ready() -> void:
	await get_tree().process_frame
	var w := BakedMap.new(); w.open("lowlands", "day"); var size := Vector2i(960, 540); var p := Post.new(); add_child(p); p.setup(w, Viewport.MSAA_2X); p.resize(size, Vector2(size)); p.screen.visible = false
	var out := SubViewport.new(); out.size = size; out.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(out); var r := ColorRect.new(); r.size = Vector2(size); r.material = p.u; out.add_child(r); p.u.set_shader_parameter("lens", 0.0)
	var a := OS.get_cmdline_user_args(); var name_: String = a[0] if a.size() else "now"; VehicleModel.load_all(w)
	for kind: String in ["tank", "apc", "truck"]:
		var v := VehicleModel.make(w, kind); w.add_child(v); var x := 0.0; var z := 40.0; var was: Image; var jumps := 0.0; var most := 0.0; var n := 0
		for i in 40:
			z -= 0.15; v.drive(0.0, 0.15, 0.15, 0.15); v.position = Vector3(x, w.height(x, z), z); var at := v.position + Vector3.UP
			p.cam.look_at_from_position(at + Vector3(315, 247, 0), at); p.cam.fov = 1.25; p.cam.near = 1.0; w.focus = {"at": [at.x, at.y, at.z], "m": 0.6 / tan(deg_to_rad(1.25) / 2)}
			p.draw(5.0, 1.0 / 60.0); await get_tree().process_frame; RenderingServer.force_draw(false)
			if i < 20: continue
			var pic := out.get_texture().get_image(); pic.convert(Image.FORMAT_RGB8)
			if i >= 36: pic.save_png("res://baked/shots/moving-%s-%s-%d.png" % [name_, kind, i - 36])
			if was:
				var A := was.get_data(); var B := pic.get_data(); var c := 0; var all := 0
				for y in range(300, 380):
					for q in range(300, 660): var k := (y * size.x + q) * 3 + 1; all += 1; c += int(absi(A[k] - B[k]) > 40)
				jumps += 100.0 * c / all; most = maxf(most, 100.0 * c / all); n += 1
			was = pic
		print("%s: %.2f%% of the wheels jumps each frame, worst %.2f%%" % [kind, jumps / n, most]); v.free()
	get_tree().quit()
