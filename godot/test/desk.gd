extends Flight
## Walks through the desktop game's own screens in a window and saves a picture of each: FPV_TEST=1 Godot --path godot res://test/desk.tscn -- <folder> menus
## Or flies missions and times them: ... -- <folder> <mission> <drone>...
var dir := ""
func _ready() -> void:
	var a := OS.get_cmdline_user_args(); dir = a[0]; get_window().size = Vector2i(2560, 1500) / (1 if DisplayServer.screen_get_scale() > 1.5 else 2); super(); go.call_deferred(Array(a.slice(1)))
func snap(n: String) -> void:
	for i in 4: await get_tree().process_frame
	RenderingServer.force_draw(false); get_window().get_texture().get_image().save_png("%s/%s.png" % [dir, n])
func press(k: Key, both := true) -> void:
	for on: bool in [true, false] if both else [true]: var e := InputEventKey.new(); e.physical_keycode = k; e.keycode = k; e.pressed = on; Input.parse_input_event(e)
	await get_tree().process_frame
func wait(s: float) -> void: await get_tree().create_timer(s).timeout
func up() -> void:
	await get_tree().process_frame
	while busy: await get_tree().process_frame
	await wait(0.6)
func go(what: Array) -> void:
	await up(); var m := menu; var S := m.sheets
	if what[0] == "menus":
		await snap("01-welcome"); m.start(Director.book.prologue, "day"); await up(); await wait(1.5); await snap("01b-first-flight"); await press(KEY_ENTER); await press(KEY_W, false); await wait(2.0); await snap("01c-first-flight"); m.leave(); m.fresh = false; m.P = Progress.new(); m.home(); await snap("02-home")
		for id: String in ["convoy", "escort", "assault"]:
			if find(id): m.P.record(find(id), {"win": true, "score": 1200, "time": 200.0, "used": 3, "lost": 0, "left": 3, "homes": 0})
		m.open("war"); await snap("03-front-moving"); await wait(3.2); await snap("04-war"); m.wide = true; m._map(true); await wait(1.0); await snap("05-region"); m.wide = false
		m._go(find("homes")); await wait(1.0); await snap("06-city"); m._go(Progress.in_group("jobs")[0]); await snap("07-jobs"); m.open("fly"); await snap("08-lessons"); m._go(Progress.in_group("courses")[0]); await snap("09-courses"); m._go(Progress.in_group("roam")[0]); await wait(0.5); await snap("10-roam"); m._go(Progress.in_group("roam")[-1]); await snap("11-roam-place")
		S.settings(m.browse); await snap("12-settings"); S.controls(m.browse); await snap("13-controls"); S.radio(m.browse); await snap("14-radio"); S.wizard(m.browse); await snap("15-wizard"); m.sheets.sights(m.browse); await snap("16-sights")
		m.browse(); await press(KEY_DOWN); await press(KEY_DOWN); await snap("17-keys"); m.start(find("convoy")); await snap("18-loading"); await up(); await snap("19-pick"); war.launch("strike"); await wait(0.5); await press(KEY_ESCAPE); await snap("20-pause"); await press(KEY_ESCAPE); war.g.review_text = "Tank destroyed"; S.review(); await snap("21-review")
		m.hide_(); war.g.result = {"win": true, "score": 2350, "time": 212.0, "used": 4, "kills": 6, "text": find("convoy").won}; S.over(war.g.result); await wait(2.2); await snap("22-win"); flights += 1; S.over({"win": false, "score": 300, "time": 90.0, "used": 8, "kills": 1, "text": "No drones left."}); await wait(2.0); await snap("23-lose")
		stop(); m.start(find("race-paddock")); await up(); await snap("24-race"); S.over({"win": true, "score": 150, "time": 61.2, "used": 0, "kills": 0, "text": "Clean round.", "course": {"time": 61.2, "best": 63.0, "record": true, "splits": [0.0, 7.0, 15.5, 22.0, 31.0, 40.0, 61.2], "bestSplits": [0.0, 8.0, 15.0, 23.0, 32.0, 43.0, 63.0]}}); await wait(2.0); await snap("25-course")
	else:
		m.fresh = false
		for n in find_children("*", "Desk", true, false): n.level = 2
		for i in range(0, what.size(), 2):
			var t := Time.get_ticks_msec(); m.start(find(what[i])); await up(); print("%s ready after %.1f s" % [what[i], (Time.get_ticks_msec() - t) / 1000.0]); await snap(what[i] + "-pick")
			if war: war.launch(what[i + 1]); await wait(0.6)
			if not (war and war.g.reaper): await press(KEY_ENTER); await wait(0.4)
			await press(KEY_W, false); await wait(5.0); var ms := 0.0; var desk: Desk = find_children("*", "Desk", true, false)[0]
			for x in desk.times: ms += x
			print("  %s as %s: %.2f ms a frame, picture %s, parts %s" % [what[i], what[i + 1], ms / desk.times.size(), post.scene.size, spent]); await snap("%s-%s" % [what[i], what[i + 1]]); var e := InputEventKey.new(); e.physical_keycode = KEY_W; e.keycode = KEY_W; Input.parse_input_event(e)
	print("done"); get_tree().quit()
