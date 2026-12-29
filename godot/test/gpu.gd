extends Flight
## What each part of the picture costs. Turns one thing off and on again several times and compares the quicker frames, so that other programs on the graphics card matter less.
## FPV_TEST=1 Godot --path godot res://test/gpu.tscn -- <mission> <drone>
func _ready() -> void: get_window().size = Vector2i(2560, 1500); super(); go.call_deferred(OS.get_cmdline_user_args())
func wait(s: float) -> void: await get_tree().create_timer(s).timeout
func frames_(s: float, into: Array) -> void:
	for i in 4: await get_tree().process_frame
	var end := Time.get_ticks_usec() + s * 1e6; var was := Time.get_ticks_usec()
	while was < end: await get_tree().process_frame; var now := Time.get_ticks_usec(); into.append((now - was) / 1000.0); was = now
static func low(a: Array) -> float: a.sort(); return a[int(a.size() * 0.25)] # a quarter of the way up
func cost(n: String, off: Callable, on: Callable) -> void:
	var a := []; var b := []
	for i in 4: await frames_(0.22, a); off.call(); await frames_(0.22, b); on.call()
	print("  %-26s all %.1f ms, without %.1f ms, costs %.1f" % [n, low(a), low(b), low(a) - low(b)])
func go(what: PackedStringArray) -> void:
	while busy: await get_tree().process_frame
	menu.fresh = false; menu.start(find(what[0])); await wait(0.1)
	while busy: await get_tree().process_frame
	if war: war.launch(what[1])
	await wait(0.6); paused = true; menu.hide_(); print(what[0]); var p := post; var sc := p.scene
	if what.size() > 2 and what[2] == "frame": await frame(); print("done"); get_tree().quit(); return
	if what.size() > 2 and what[2] == "whole": await whole(); print("done"); get_tree().quit(); return
	if what.size() > 2 and what[2] == "kinds": await kinds(); print("done"); get_tree().quit(); return
	if what.size() > 2: await why(); print("done"); get_tree().quit(); return
	await cost("sharpness 1.5, not 1.1", func() -> void: settings.sharp = 1.1; fit(), func() -> void: settings.sharp = 1.5; fit())
	await cost("smoothing (msaa 2x)", func() -> void: sc.msaa_3d = Viewport.MSAA_DISABLED, func() -> void: sc.msaa_3d = Viewport.MSAA_2X)
	var small := p.shadow.size; await cost("far shadow", func() -> void: p.shadow.size = Vector2i(16, 16), func() -> void: p.shadow.size = small)
	var set_passes := func(m: int) -> void:
		for q in p.passes:
			if q[0] != sc: q[0].render_target_update_mode = m
	await cost("picture passes", set_passes.bind(SubViewport.UPDATE_DISABLED), set_passes.bind(SubViewport.UPDATE_ALWAYS))
	await cost("the scene", func() -> void: sc.render_target_update_mode = SubViewport.UPDATE_DISABLED, func() -> void: sc.render_target_update_mode = SubViewport.UPDATE_ALWAYS)
	await cost("all but 1/36 of the pixels", func() -> void: settings.sharp = 0.25; fit(), func() -> void: settings.sharp = 1.5; fit())
	var groups := {}; var tris := {}; var names := {}
	for k in w.named:
		if w.named[k] is Material: names[w.named[k]] = k
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if not n.is_visible_in_tree(): continue
		var mm := n as MultiMeshInstance3D; var mesh: Mesh = mm.multimesh.mesh if mm and mm.multimesh else (n as MeshInstance3D).mesh if n is MeshInstance3D else null
		if mesh == null: continue
		var c := mm.multimesh.instance_count if mm else 1
		if mm and mm.multimesh.visible_instance_count >= 0: c = mm.multimesh.visible_instance_count
		var m: Material = n.material_override
		if m == null: m = (n as MeshInstance3D).get_active_material(0) if n is MeshInstance3D else mesh.surface_get_material(0)
		var k: String = str(names[m]) if names.has(m) else m.resource_name if m and m.resource_name else m.shader.resource_path.get_file().get_basename() if m is ShaderMaterial and m.shader.resource_path else "under %s" % (n.get_parent().get_script().get_global_name() if n.get_parent().get_script() else str(n.get_parent().name))
		groups.get_or_add(k, []).append(n); var t := 0
		for i in mesh.get_surface_count(): t += (mesh.surface_get_array_index_len(i) if mesh is ArrayMesh and mesh.surface_get_array_index_len(i) else mesh.surface_get_array_len(i) if mesh is ArrayMesh else 36) / 3
		tris[k] = tris.get(k, 0) + t * c
	var order := groups.keys(); order.sort_custom(func(a: String, b: String) -> bool: return tris[a] > tris[b])
	for k: String in order: print("    %-34s %5d nodes %9d triangles" % [k, groups[k].size(), tris[k]])
	groups = {} if what.size() > 2 else groups
	for k: String in order.slice(0, 14):
		if not groups.has(k): break
		var show_ := func(on: bool) -> void:
			for n: Node3D in groups[k]: n.visible = on
		await cost("%s x%d" % [k, groups[k].size()], show_.bind(false), show_.bind(true))
	print("done"); get_tree().quit()

## Where a frame goes: the engine getting things ready on the processor, or the graphics card
func why() -> void:
	var R := RenderingServer; var vps := {"scene": post.scene, "shadow": post.shadow, "window": get_window()}
	for q in post.passes:
		if q[0] != post.scene: vps["pass %d" % vps.size()] = q[0]
	if w.city and w.city.get("_fine_vp"): vps["fine shadow"] = w.city._fine_vp
	for k in vps: R.viewport_set_measure_render_time(vps[k].get_viewport_rid(), true)
	for sharp: float in [1.5, 0.25]:
		settings.sharp = sharp; fit(); await wait(0.5); var n := 0; var sum := {}; var t0 := Time.get_ticks_usec(); var proc := 0.0; var setup := 0.0
		while Time.get_ticks_usec() - t0 < 2000000:
			await R.frame_post_draw; n += 1; proc += Performance.get_monitor(Performance.TIME_PROCESS) * 1000; setup += R.get_frame_setup_time_cpu()
			for k in vps: var v: RID = vps[k].get_viewport_rid(); var a: Array = sum.get_or_add(k, [0.0, 0.0]); a[0] += R.viewport_get_measured_render_time_cpu(v); a[1] += R.viewport_get_measured_render_time_gpu(v)
		print("sharp %.2f: frame %.1f ms, process %.1f, setup %.2f" % [sharp, (Time.get_ticks_usec() - t0) / 1000.0 / n, proc / n, setup / n])
		var ct := 0.0; var gt := 0.0
		for k in sum:
			ct += sum[k][0] / n; gt += sum[k][1] / n
			if sum[k][0] / n > 0.15 or sum[k][1] / n > 0.15: print("   %-12s cpu %.2f ms  gpu %.2f ms" % [k, sum[k][0] / n, sum[k][1] / n])
		print("   total cpu %.2f gpu %.2f" % [ct, gt])
	var by := {}
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if not n.is_visible_in_tree(): continue
		var mm := n as MultiMeshInstance3D; var mesh: Mesh = mm.multimesh.mesh if mm and mm.multimesh else (n as MeshInstance3D).mesh if n is MeshInstance3D else null
		if mesh == null: continue
		var c := mm.multimesh.instance_count if mm else 1; var top: Node = n
		if mm and mm.multimesh.visible_instance_count >= 0: c = mm.multimesh.visible_instance_count
		while top.get_parent() != w: top = top.get_parent()
		var t := 0
		for i in mesh.get_surface_count(): t += (mesh.surface_get_array_index_len(i) if mesh is ArrayMesh and mesh.surface_get_array_index_len(i) else mesh.surface_get_array_len(i) if mesh is ArrayMesh else 36) / 3
		var k := "%s %s layers %d" % ["direct" if top == n else str(top.get_script().get_global_name() if top.get_script() else top.name), "multi x%d" % (c if c < 10 else 10 if c < 100 else 100) if mm else "mesh %d tris" % int(pow(4, roundf(log(maxf(1, t)) / log(4)))), n.layers]; var a: Array = by.get_or_add(k, [0, 0, 0]); a[0] += 1; a[1] += t * c; a[2] += mesh.get_surface_count()
	var o := by.keys(); o.sort_custom(func(a: String, b: String) -> bool: return by[a][1] > by[b][1])
	for k: String in o.slice(0, 22): print("  %-50s %5d nodes %5d surfaces %9d tris" % [k, by[k][0], by[k][2], by[k][1]])

## Just the frame time, to compare one way of drawing with another
func frame() -> void:
	var a := []; await frames_(5.0, a); print("%s: quick %.1f ms, middle %.1f ms, slow %.1f ms, %d MB graphics" % [RenderingServer.get_current_rendering_method(), low(a), a[a.size() / 2], a[int(a.size() * 0.95)], Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576])

## What each kind of surface costs: everything drawn with one shader hidden and shown again
func kinds() -> void:
	var g := {}
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if not n.is_visible_in_tree(): continue
		var m: Material = n.material_override
		if m == null and n is MeshInstance3D and n.mesh and n.mesh.get_surface_count(): m = n.get_active_material(0)
		if m == null and n is MultiMeshInstance3D and n.multimesh and n.multimesh.mesh and n.multimesh.mesh.get_surface_count(): m = n.multimesh.mesh.surface_get_material(0)
		var k := "other"
		if m is ShaderMaterial and m.shader:
			var words := PackedStringArray()
			for l in m.shader.code.split("\n"):
				if l.begins_with("#define ") and l.length() < 24: words.append(l.substr(8))
				if l.begins_with("#include"): words.append(l.get_file().get_basename())
			k = " ".join(words) if words.size() else m.shader.resource_path.get_file()
		k += " | shadow" if n.layers == 2 else ""; g.get_or_add(k, []).append(n)
	var res := []; var base := []; await frames_(1.5, base); print("everything %.1f" % low(base))
	var end := Time.get_ticks_msec() + 34000
	for k: String in g:
		if Time.get_ticks_msec() > end: print("not all looked at"); break
		var a := []; var b := []
		for i in 2:
			await frames_(0.13, a)
			for n: Node3D in g[k]: n.visible = false
			await frames_(0.13, b)
			for n: Node3D in g[k]: n.visible = true
		res.append([low(a) - low(b), k, g[k].size()])
	res.sort_custom(func(x: Array, y: Array) -> bool: return x[0] > y[0])
	for r in res.slice(0, 14): print("  costs %5.1f ms  %4d x  %s" % [r[0], r[2], r[1]])

## Houses drawn with and without the shader that never leaves a dot out, by turns
func whole() -> void:
	var H: CityHouses = w.city.houses; var now := {}
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if n.material_override == H.mat("whole"): now[n] = [H.mat("whole"), H.mat("solid")]
		elif n.material_override == H.mat("whole-shade"): now[n] = [H.mat("whole-shade"), H.mat("shade")]
	await frames_(1.0, []); var a := []; var b := []
	for i in 14:
		await frames_(0.4, a)
		for n in now: n.material_override = now[n][1]
		await frames_(0.4, b)
		for n in now: n.material_override = now[n][0]
	print("new: quick %.1f middle %.1f   old: quick %.1f middle %.1f" % [low(a), a[a.size() / 2], low(b), b[b.size() / 2]])

## FPV_WARM=1: draws the rehearsal one shader at a time and says which take long to compile
func _rehearse() -> void:
	if OS.get_environment("FPV_WARM") == "": await super(); return
	if get_meta("warmed", false): return
	set_meta("warmed", true); var all := {}
	for n: GeometryInstance3D in w.find_children("*", "GeometryInstance3D", true, false):
		if not n.visible or n is not MeshInstance3D and n is not MultiMeshInstance3D: continue
		var m: Material = n.material_override
		if m == null and n is MeshInstance3D and n.mesh and n.mesh.get_surface_count(): m = n.get_active_material(0)
		var k := "none"
		if m is ShaderMaterial and m.shader:
			var words := PackedStringArray()
			for l in m.shader.code.split("\n"):
				if l.begins_with("#define ") and l.length() < 24: words.append(l.substr(8))
				if l.begins_with("#include"): words.append(l.get_file().get_basename())
			k = " ".join(words) + " " + m.shader.resource_path.get_file()
		k += (" multi" if n is MultiMeshInstance3D else "") + " L%d" % n.layers; all.get_or_add(k, []).append(n); n.visible = false
	var t := Time.get_ticks_usec(); post.was_seen = false; post.draw(clock, 0.0); RenderingServer.force_draw(false); print("empty scene and passes %d ms" % ((Time.get_ticks_usec() - t) / 1000)); var res := []
	for k: String in all:
		for n: Node3D in all[k]: n.visible = true
		t = Time.get_ticks_usec(); post.was_seen = false; post.draw(clock, 0.0); RenderingServer.force_draw(false); res.append([(Time.get_ticks_usec() - t) / 1000, k])
	res.sort_custom(func(x: Array, y: Array) -> bool: return x[0] > y[0])
	var sum := 0
	for r in res: sum += r[0]
	print("shaders %d, %d ms" % [res.size(), sum])
	for r in res.slice(0, 24): print("  first %5d ms  %s" % r)
