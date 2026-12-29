extends "res://test/gpu.gd"
## The same mission before and after others: does anything stay behind? ... res://test/again.tscn
func go(_what: PackedStringArray) -> void:
	while busy: await get_tree().process_frame
	menu.fresh = false
	for id: String in ["bridge", "convoy", "bridge", "convoy"]:
		menu.start(find(id)); await wait(0.1)
		while busy: await get_tree().process_frame
		war.launch("strike"); await wait(0.5); paused = true; scale = 1.0; fit(); var a := []; await frames_(2.5, a)
		print("%s: quick %.1f middle %.1f | %d MB graphics, %d MB memory, %d objects, %d nodes, %d orphans" % [id, low(a), a[a.size() / 2], Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576, OS.get_static_memory_usage() / 1048576, Performance.get_monitor(Performance.OBJECT_COUNT), Performance.get_monitor(Performance.OBJECT_NODE_COUNT), Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT)]); paused = false
	print_orphan_nodes(); print("done"); get_tree().quit()
