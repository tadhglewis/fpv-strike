extends SceneTree
## How far two folders of pictures differ: Godot --headless --path godot -s test/same-pictures.gd -- <one> <other>
func _init() -> void:
	var a := OS.get_cmdline_user_args()
	for f in DirAccess.get_files_at(a[0]):
		if not f.ends_with(".png") or not FileAccess.file_exists(a[1] + "/" + f): continue
		var x := Image.load_from_file(a[0] + "/" + f); var y := Image.load_from_file(a[1] + "/" + f); x.convert(Image.FORMAT_RGB8); y.convert(Image.FORMAT_RGB8); var p := x.get_data(); var q := y.get_data(); var off := 0; var sum := 0.0; var worst := 0
		for i in range(0, p.size(), 3):
			var e := maxi(absi(p[i] - q[i]), maxi(absi(p[i + 1] - q[i + 1]), absi(p[i + 2] - q[i + 2]))); sum += e; worst = maxi(worst, e)
			if e > 8: off += 1
		print("%s: %.3f%% of dots differ visibly, on average %.3f of 255, at most %d" % [f, off * 300.0 / p.size(), sum * 3 / p.size(), worst])
	quit()
