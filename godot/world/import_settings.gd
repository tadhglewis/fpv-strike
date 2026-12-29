extends SceneTree
## Tells Godot how to store each picture: packed for the graphics card, colours under clear pixels left alone.
func _init() -> void:
	for dir in ["res://baked/tex", "res://baked/lowlands", "res://assets/tex", "res://assets/foliage", "res://baked/ground"]:
		for f in DirAccess.get_files_at(dir):
			if not (f.ends_with(".png") or f.ends_with(".jpg")): continue
			var p: String = dir + "/" + f; var strip: bool = dir.ends_with("ground"); var exact := f in ["splat.png", "aux.png"]; var c := ConfigFile.new()
			c.set_value("remap", "importer", "2d_array_texture" if strip else "texture"); c.set_value("remap", "type", "CompressedTexture2DArray" if strip else "CompressedTexture2D"); c.set_value("deps", "source_file", p)
			c.set_value("params", "compress/mode", 0 if exact else 2); c.set_value("params", "compress/high_quality", true); c.set_value("params", "compress/hdr_compression", 1); c.set_value("params", "compress/channel_pack", 1); c.set_value("params", "compress/normal_map", 2); c.set_value("params", "mipmaps/generate", true); c.set_value("params", "mipmaps/limit", -1); c.set_value("params", "process/fix_alpha_border", false); c.set_value("params", "process/premult_alpha", false); c.set_value("params", "detect_3d/compress_to", 0); c.set_value("params", "roughness/mode", 1)
			if strip: c.set_value("params", "slices/horizontal", 1); c.set_value("params", "slices/vertical", 7)
			if not FileAccess.file_exists(p + ".import"): c.save(p + ".import")
	quit()
