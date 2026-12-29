extends Node
## Several blasts and fires: a picture of them, and what they cost. Godot --path godot --position 0,0 --resolution 1280x720 res://test/puffs.tscn
func _ready() -> void:
	var w := BakedMap.new(); w.open("lowlands", "day"); var post := Post.new(); add_child(post); post.setup(w, Viewport.MSAA_2X); post.resize(Vector2i(1280, 720), Vector2(1280, 720)); var fx := Effects.new(w); w.mats.share_again()
	var at := PackedFloat64Array([0, w.height(0, 0), 0]); post.cam.fov = 60; post.cam.look_at_from_position(Vector3(22, at[1] + 7, 26), Vector3(0, at[1] + 4, 0)); var ms := 0.0; var worst := 0.0; var most := 0
	fx.burn(at[0] - 12, at[1] + 1, -8, 1.6, 0.9)
	for i in 240:
		if i % 60 == 5: fx.explode(at, [3.2, 9.0, 34.0, 16.0][i / 60])
		if i % 4 == 0: fx.tracer(PackedFloat64Array([-30, at[1] + 2, -20]), PackedFloat64Array([0.8, 0.05, 0.5]), 80, i % 8 == 0, 2)
		var t := Time.get_ticks_usec(); fx.update(1.0 / 60, post.cam.global_position); var q := (Time.get_ticks_usec() - t) / 1000.0; ms += q; worst = maxf(worst, q); most = maxi(most, fx.s.live.size())
		post.draw(i / 60.0, 1.0 / 60); await get_tree().process_frame
		if i in [9, 40, 75, 140, 180]: get_window().get_texture().get_image().save_png("res://baked/shots/puff%d.png" % i)
	print("particles at most %d, %.2f ms a frame, worst %.2f" % [most, ms / 240, worst]); get_tree().quit()
