extends Node
## Draws the soldiers in figure-shots.json as the original does (tools/godot/bake-soldiers.mjs shots) and saves them, to compare side by side.
## With `-- bench` it counts instead: loading, making one, and frames with nobody, 25 and 84 people.
class Same extends Rand.Rng:
	func next() -> float: return 0.4
const SIZE := Vector2i(1280, 720)
var w: BakedMap; var p: Post
func men_of(list: Array, d: Callable) -> Array:
	var out := []
	for m: Dictionary in list:
		var k := Kitted.make(w, m.look, m.ours, d); var f := Figure.new(k); k.position = Vector3(m.at[0], w.height(m.at[0], m.at[1]), m.at[1]); k.quaternion = Quaternion(Vector3.UP, m.yaw); f.pose = m.pose; f.legs(m.get("clip", "Idle")); f.pitch = m.get("pitch", 0.0); f.busy = m.get("busy", ""); f.tube = m.get("tube", false); f.launcher.visible = f.tube or m.get("rocket", false); f.snap(); w.add_child(k); out.append(f)
	return out
func _ready() -> void:
	w = BakedMap.new(); w.open("lowlands", "day"); p = Post.new(); add_child(p); p.setup(w, Viewport.MSAA_2X); p.resize(SIZE, SIZE); p.screen.visible = false; var a := OS.get_cmdline_user_args(); var t0 := Time.get_ticks_usec(); Kitted.data(); var t1 := Time.get_ticks_usec(); Kitted._materials(w.mats); var t2 := Time.get_ticks_usec(); Figure.rest(); print("soldiers: files %.0f ms, pictures %.0f ms, skeleton and clips %.0f ms" % [(t1 - t0) / 1e3, (t2 - t1) / 1e3, (Time.get_ticks_usec() - t2) / 1e3])
	if a.has("bench"): await bench(); get_tree().quit(); return
	var out := SubViewport.new(); out.size = SIZE; out.render_target_update_mode = SubViewport.UPDATE_ALWAYS; add_child(out); var r := ColorRect.new(); r.size = SIZE; r.material = p.u; out.add_child(r); p.u.set_shader_parameter("lens", 0.16)
	for v: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://test/figure-shots.json")):
		if a.size() and not a.has(v.name): continue
		Rand.chance = Same.new(0); var men := men_of(v.men, Rand.Rng.new(7).next); v.from[1] += w.height(v.from[0], v.from[2]); v.to[1] += w.height(v.to[0], v.to[2]); p.cam.look_at_from_position(Vector3(v.from[0], v.from[1], v.from[2]), Vector3(v.to[0], v.to[1], v.to[2])); p.cam.fov = v.fov
		for f: Figure in men:
			f.detail(f.root.position.distance_to(p.cam.position))
			for i in 40: f.update(1.0 / 30.0)
		if v.get("hot", false):
			for f: Figure in men: f.kit.heat(true)
		for i in 8: p.draw(5.0, 0.0); await get_tree().process_frame; RenderingServer.force_draw(false)
		RenderingServer.force_draw(false); out.get_texture().get_image().save_png("res://baked/shots/godot-soldiers-%s.png" % v.name)
		for f: Figure in men: f.root.queue_free()
	print("done"); get_tree().quit()

func bench() -> void:
	p.screen.visible = true; DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED); var dice := Rand.Rng.new(7); var d := dice.next; var T: Array = Kitted.JOBS; var L := ["light", "medium", "heavy"]; var men: Array = []; p.cam.look_at_from_position(Vector3(20, w.height(20, 655) + 6, 655), Vector3(20, w.height(20, 620), 620)); p.cam.fov = 75
	var one := func(i: int) -> void:
		var t: String = T[i % 7]; var x := 2.0 + (i % 12) * 3.2; var z := 640.0 - (i / 12) * 7.0; var k := Kitted.make(w, {"type": t, "load": "light" if t == "crew" else L[i / 7 % 3]}, i % 2 == 0, d); var f := Figure.new(k); k.position = Vector3(x, w.height(x, z), z); k.quaternion = Quaternion(Vector3.UP, i * 0.7); f.pose = ["ready", "run", "aim", "stoop", "kneel", "prone"][i % 6]; f.legs(["Idle", "Run", "Idle", "Run", "Idle", "Idle"][i % 6]); f.snap(); w.add_child(k); f.detail(k.position.distance_to(p.cam.position)); men.append(f)
	for n: int in [0, 25, 84]:
		var a := Time.get_ticks_usec(); var had := men.size()
		while men.size() < n: one.call(men.size())
		if n: print("making %d more: %.2f ms each, with their meshes" % [n - had, (Time.get_ticks_usec() - a) / 1e3 / (n - had)])
		for i in 20: p.draw(5.0, 1.0 / 60.0); await get_tree().process_frame
		var us := 0; var t := Time.get_ticks_usec(); var cpu := 0.0; const N := 150
		for i in N:
			var b := Time.get_ticks_usec()
			for f: Figure in men: f.update(1.0 / 60.0)
			us += Time.get_ticks_usec() - b; p.draw(5.0, 1.0 / 60.0); await get_tree().process_frame; cpu += RenderingServer.get_frame_setup_time_cpu() + RenderingServer.viewport_get_measured_render_time_cpu(p.scene.get_viewport_rid())
		print("%d people: %.2f ms a frame, of which the figures %.2f ms; %d draws, %d triangles" % [n, (Time.get_ticks_usec() - t) / 1e3 / N, us / 1e3 / N, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME), Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)])
	var a := Time.get_ticks_usec(); var more := []
	for i in 100: var k := Kitted.make(w, {"type": "rifle", "load": "medium"}, true, d); more.append(Figure.new(k)); w.add_child(k)
	print("making one whose outfit is there already: %.3f ms" % ((Time.get_ticks_usec() - a) / 1e5))
	for f: Figure in more: f.root.free()
	Kitted._made.clear(); a = Time.get_ticks_usec(); Kitted.warm([[{"type": "at", "load": "heavy"}, false]], [0]); var b := Time.get_ticks_usec(); Kitted.warm([[{"type": "at", "load": "heavy"}, false]], [1]); print("one outfit's mesh: near %.1f ms, middle %.1f ms" % [(b - a) / 2e3, (Time.get_ticks_usec() - b) / 2e3])
