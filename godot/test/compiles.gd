extends SceneTree
## Every script and shader of the game loads: Godot --headless --path godot -s test/compiles.gd
func _init() -> void:
	var n := 0; var bad := 0
	for d: String in ["game", "maps", "sim", "sound", "ui", "view", "war", "world", "world/shaders", "view/shaders", "test"]:
		for f in DirAccess.get_files_at("res://" + d):
			if f.get_extension() in ["gd", "gdshader"]:
				n += 1; var r := load("res://%s/%s" % [d, f])
				if r == null or (r is GDScript and not r.can_instantiate() and not r.is_abstract()): bad += 1; print("does not load: %s/%s" % [d, f])
	print("%d files, %s" % [n, "ALL LOAD" if bad == 0 else "%d BROKEN" % bad]); quit(bad)
