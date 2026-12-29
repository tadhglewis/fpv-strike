extends SceneTree
## Blades rebuilt by Craft._blades have to equal the original's own, which came with the model
func _initialize() -> void:
	var d: Dictionary = Store.res("models/common.res").all; var b := BakedMap.new(); b.d = d; var worst := 0.0; var wn := 0.0
	for t in ["strike", "dropper"]:
		for p in d.drones[t].props:
			var a: Array = p.g.surface_get_arrays(0); var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var n: PackedVector3Array = a[Mesh.ARRAY_NORMAL]; var v2 := v.duplicate(); var n2 := n.duplicate(); Craft._blades(v2, n2, p.R, -float(p.turn), [1.0, 1.0, 1.0])
			for i in v.size(): worst = maxf(worst, v[i].distance_to(v2[i])); wn = maxf(wn, n[i].distance_to(n2[i]))
	print("ALL MATCH" if worst < 1e-5 and wn < 0.01 else "DIFFERENT", " blades off by %.7f m, facing by %.4f" % [worst, wn]); b.free(); quit()
