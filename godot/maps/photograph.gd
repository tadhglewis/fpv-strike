extends SceneTree
## Photographs Kesten from its middle for its windows to reflect: Godot --path godot -s maps/photograph.gd -- kesten day [kesten sunset ...]
## It needs a graphics card, so not --headless. Run it after changing buildings or skies; it writes baked/city/mirror-<sky>.res, which all four city maps share: from up there they look the same.
const N := 512
const LONG := 230.0; const HIGH := 25.0 # metres of street in the picture of its two sides
## What each side of a cube looks along, and which way is up in its picture
const SIDES := [[Vector3.RIGHT, Vector3.UP], [Vector3.LEFT, Vector3.UP], [Vector3.UP, Vector3.FORWARD], [Vector3.DOWN, Vector3.BACK], [Vector3.BACK, Vector3.UP], [Vector3.FORWARD, Vector3.UP]]
var w: BakedMap; var p: Post
func _init() -> void: _all.call_deferred()
func _all() -> void:
	var a := OS.get_cmdline_user_args()
	for i in range(0, a.size() - 1, 2): await _one(a[i], a[i + 1])
	print("done"); quit()
func _frames(n: int, live := true) -> void:
	for i in n:
		if live: p.draw(5.0, 0.0)
		await process_frame; RenderingServer.force_draw(false) # a window with another in front of it draws nothing by itself
func _taken() -> Image: RenderingServer.force_draw(false); var im := p.scene.get_texture().get_image(); im.convert(Image.FORMAT_RGBAH); return im
func _one(map: String, sky: String) -> void:
	var t := Time.get_ticks_msec(); w = BakedMap.new(); w.plain_glass = true; w.open(map, sky); p = Post.new(); root.add_child(p); p.setup(w, Viewport.MSAA_4X); p.resize(Vector2i(N, N), Vector2(N, N)); p.scene.transparent_bg = true
	var mid: Array = w.city.look.mid; var at := Vector3(mid[0], mid[1], mid[2]); var out := CityMirror.new(); p.cam.fov = 90; p.cam.near = 1; p.cam.far = 5000
	# Twice round: first the sky and the land alone, then the town with those in its windows
	for again in 2:
		w.city.group.visible = again == 1; out.sides.clear()
		for s: Array in SIDES:
			p.cam.look_at_from_position(at, at + s[0], s[1]); print("  round ", again + 1, " side ", out.sides.size() + 1, " at ", (Time.get_ticks_msec() - t) / 1000.0, " s"); await _frames(80 if again and out.sides.is_empty() else 6); var im := _taken(); im.flip_x(); im.convert(Image.FORMAT_RGBH); im.convert(Image.FORMAT_RGBAH); out.sides.append(im)
		w.city.show_glass(out.sides)
	# The two sides of the main street of the old town, for the shop windows across from them
	var l: Array = w.city.look.strip; var c := Vector3(l[0], 0, l[1]); var along := Vector3(l[2], 0, l[3]); p.cam.look_at_from_position(c + Vector3.UP * 8, c + Vector3.UP * 8 + along); await _frames(120); print("  houses still to come: ", w.city.houses._todo.size())
	w.sky.visible = false
	if w.disc: w.disc.visible = false
	for n in p.cam.get_children(): n.visible = false
	p.scene.size = Vector2i(roundi(256 * LONG / HIGH), 256); p.cam.projection = Camera3D.PROJECTION_ORTHOGONAL; p.cam.size = HIGH; p.cam.near = 100; p.cam.far = 150; out.strip = Image.create_empty(2048, 512, false, Image.FORMAT_RGBAH)
	for s: int in [1, -1]:
		var look := Vector3(-along.z, 0, along.x) * s; var from := c - look * 100 + Vector3.UP * HIGH / 2; p.cam.look_at_from_position(from, from + look); await _frames(3, false); var im := _taken(); im.flip_y(); im.resize(2048, 256, Image.INTERPOLATE_BILINEAR); out.strip.blit_rect(im, Rect2i(0, 0, 2048, 256), Vector2i(0, 0 if s > 0 else 256))
	var to := "res://baked/city/mirror-%s.res" % sky
	if OS.has_environment("COMPARE"): _compare(out, (load(to) as CityMirror).unpack())
	else: out.pack(); ResourceSaver.save(out, to, ResourceSaver.FLAG_COMPRESS); print("  %s %s: %.1f MB, %.1f s" % [map, sky, FileAccess.get_size(to) / 1e6, (Time.get_ticks_msec() - t) / 1000.0])
	p.queue_free(); w = null; await process_frame; await process_frame; Store.forget()
## How far off each picture is from the one there was, whichever way up
func _compare(a: CityMirror, b: CityMirror) -> void:
	var dir: String = OS.get_environment("COMPARE")
	for i in 7:
		var x: Image = a.sides[i].duplicate() if i < 6 else a.strip.duplicate(); var y: Image = b.sides[i].duplicate() if i < 6 else b.strip.duplicate(); y.clear_mipmaps(); x.clear_mipmaps(); _view(x, "%s/%d-now.png" % [dir, i]); _view(y, "%s/%d-was.png" % [dir, i])
		var said := []
		for turn in (8 if i < 6 else 4):
			var z: Image = x.duplicate()
			if turn & 1: z.flip_x()
			if turn & 2: z.flip_y()
			if turn & 4: z.rotate_90(CLOCKWISE)
			var e := 0.0; var sum := 0.0
			for v in range(3, y.get_height(), 8):
				for u in range(3, y.get_width(), 8): var m := z.get_pixel(u, v); var n := y.get_pixel(u, v); e += absf(m.r * m.a - n.r * n.a) + absf(m.g * m.a - n.g * n.a) + absf(m.b * m.a - n.b * n.a); sum += (n.r + n.g + n.b) * n.a
			said.append("%.0f%%" % (100 * e / sum))
		print("  picture %d, as is and other ways up: %s" % [i, " ".join(said)])
func _view(im: Image, to: String) -> void:
	var o: Image = im.duplicate(); var e := w.light.exposure * 0.5
	for y in o.get_height():
		for x in o.get_width(): var c := o.get_pixel(x, y) * e; o.set_pixel(x, y, Color(c.r / (1 + c.r), c.g / (1 + c.g), c.b / (1 + c.b)).linear_to_srgb())
	o.convert(Image.FORMAT_RGB8); o.save_png(to)
