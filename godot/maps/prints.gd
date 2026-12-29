extends SceneTree
## Draws what is printed on course gear: Godot --path godot -s maps/prints.gd (it needs a graphics card, so not --headless)
const TEAL := Color("0a6f7c"); const DEEP := Color("07303a"); const ORANGE := Color("f26a1b"); const WHITE := Color("f3f1ea"); const BLACK := Color("15171a")
## Rows of the header sheet: START, 2 up to 19, FINISH
const ROWS := 20; const ROW := 128
class Sheet extends Node2D:
	var how: Callable
	func _draw() -> void: how.call(self)
func _init() -> void: _all.call_deferred()
func _all() -> void:
	var out := CoursePrints.new(); var font := SystemFont.new(); font.font_names = PackedStringArray(["Arial Black", "Helvetica Neue", "Arial"]); font.font_weight = 900
	var word := func(c: Node2D, s: String, y: float, size: int) -> void: var w := font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x; c.draw_string(font, Vector2(512 - w / 2, y + ROW / 2.0 + 6 + size * 0.355), s, HORIZONTAL_ALIGNMENT_LEFT, -1, size, WHITE)
	out.all.heads = await _drawn(1024, ROWS * ROW, func(c: Node2D) -> void:
		for i in ROWS:
			var y := i * ROW; var end := i == 0 or i == ROWS - 1; c.draw_rect(Rect2(0, y, 1024, ROW), BLACK if end else ORANGE if i % 2 else TEAL)
			if end:
				for a in 32:
					for b in 4:
						if (a + b) % 2 == 0 and (a <= 8 or a >= 23): c.draw_rect(Rect2(a * 32, y + b * 32, 32, 32), WHITE)
			else:
				for q: Array in [[60, 70], [160, 26], [210, 14], [736, 14], [776, 26], [830, 70]]: c.draw_colored_polygon(PackedVector2Array([Vector2(q[0], y + ROW), Vector2(q[0] + 64, y), Vector2(q[0] + 64 + q[1], y), Vector2(q[0] + q[1], y + ROW)]), WHITE)
			word.call(c, "START" if i == 0 else "FINISH" if end else str(i + 1), y, 92 if end else 112)
			for t: int in [0, ROW - 3]: c.draw_rect(Rect2(0, y + t, 1024, 3), Color(0, 0, 0, 0.28)))
	# Left half teal, right half orange: chevrons climbing the side of a gate
	out.all.side = await _drawn(512, 1024, func(c: Node2D) -> void:
		for i in 2:
			var x := i * 256; c.draw_rect(Rect2(x, 0, 256, 1024), ORANGE if i else TEAL)
			for y in range(40, 1024, 250):
				for q: Array in [[0, 46], [72, 16]]:
					for h: Array in [[0, 110, 128, 0], [128, 0, 256, 110]]: c.draw_colored_polygon(PackedVector2Array([Vector2(x + h[0], y + q[0] + h[1]), Vector2(x + h[2], y + q[0] + h[3]), Vector2(x + h[2], y + q[0] + h[3] + q[1]), Vector2(x + h[0], y + q[0] + h[1] + q[1])]), WHITE)
			c.draw_rect(Rect2(x, 984, 256, 40), DEEP); c.draw_rect(Rect2(x, 0, 256, 14), DEEP))
	out.all.sail = out.all.side
	out.all.vinyl = await _drawn(512, 64, func(c: Node2D) -> void:
		c.draw_rect(Rect2(0, 0, 512, 64), ORANGE); c.draw_rect(Rect2(0, 0, 190, 64), WHITE); c.draw_rect(Rect2(190, 0, 22, 64), BLACK); c.draw_rect(Rect2(490, 0, 22, 64), BLACK)
		for x in range(0, 512, 128): c.draw_rect(Rect2(x, 0, 2, 64), Color(0, 0, 0, 0.25)))
	out.all.pad = await _drawn(512, 512, func(c: Node2D) -> void:
		var m := Vector2(256, 256); c.draw_rect(Rect2(0, 0, 512, 512), ORANGE); c.draw_arc(m, 196, 0, TAU, 128, WHITE, 16)
		for x: int in [172, 296]: c.draw_rect(Rect2(x, 140, 44, 232), WHITE)
		c.draw_rect(Rect2(216, 234, 80, 44), WHITE); c.draw_arc(m, 251, 0, TAU, 128, Color(0, 0, 0, 0.35), 8))
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://baked/gear")); ResourceSaver.save(out, "res://baked/gear/prints.res", ResourceSaver.FLAG_COMPRESS); print("prints: %.2f MB" % (FileAccess.get_size("res://baked/gear/prints.res") / 1e6)); quit()
func _drawn(w: int, h: int, how: Callable) -> Image:
	var v := SubViewport.new(); v.size = Vector2i(w, h) * 3; v.render_target_update_mode = SubViewport.UPDATE_ALWAYS; var s := Sheet.new(); s.how = how; s.scale = Vector2.ONE * 3; v.add_child(s); root.add_child(v)
	for i in 4: await process_frame; RenderingServer.force_draw(false)
	var im := v.get_texture().get_image(); v.queue_free(); im.convert(Image.FORMAT_RGBA8); im.resize(w, h, Image.INTERPOLATE_LANCZOS) # drawn three times too big, for smooth edges
	if OS.has_environment("SHOW"): im.save_png("%s/print-%dx%d.png" % [OS.get_environment("SHOW"), w, h])
	im.generate_mipmaps()
	if h > 64: im.compress(Image.COMPRESS_BPTC, Image.COMPRESS_SOURCE_SRGB)
	return im
