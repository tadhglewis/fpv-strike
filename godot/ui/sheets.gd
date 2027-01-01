class_name Sheets
## The smaller sheets of the menu: controls, radio setup, settings, look around, pause, choosing a drone, and how a flight went.
var m: Menu
var f: Flight
var last := {} # the results as last shown
var report := {}
var _counted := 0 # the flight the report belongs to
var hold := 0.0
func _init(menu: Menu) -> void: m = menu; f = menu.f
static func wrap(b: Control) -> Control: b.size_flags_horizontal = Control.SIZE_EXPAND_FILL; return b
func note(title: String, t: String, back: Callable) -> void: m.sheet("note", [Kit.big(title, 34), Kit.words(t), Kit.row(10, [Kit.button("Back", back, "Go")])], 560)

# ---- controls, radio, settings
static func _kbd(t: String) -> Control: var l := Kit.plain(t, 13); l.add_theme_font_override("font", Kit.mono); return Kit.mid(Kit.box(Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(7, 3)), l))
static func _keys(title: String, list: Array, more := "") -> Control:
	var g := Kit.grid(2, 12, 7)
	for q: Array in list: var h := Kit.row(4, Array(q[0].split(" ")).map(_kbd)); h.custom_minimum_size.x = 92; g.add_child(h); g.add_child(Kit.mid(Kit.words(q[1], 14)))
	return Kit.grow(Kit.col(10, [Kit.big(title, 21), Kit.grow(g), Kit.words(more, 15, Kit.DIM) if more else null]))
func controls(back: Callable) -> void:
	var war: bool = (m.side if m.side else m.P.side) != "fly"
	var every := _keys("Every drone", [["W S", "Climb and descend"], ["A D", "Yaw"], ["↑ ↓", "Pitch"], ["← →", "Roll"], ["Enter", "Arm or disarm"], ["M", "Flight mode"], ["Esc", "Pause"]])
	var fly := _keys("Fly", [["R", "Back to the last gate or pad"], ["T", "Start over"], ["C", "View from behind"]], "Assist holds height. Angle levels itself. Acro does what your sticks do and nothing else, and it is the one for flips.")
	var fight := _keys("War", [["Space", "Detonate, or drop"], ["C", "Nose or belly camera"], ["R", "Give up this drone"]], "Strike drones go off on contact. Tanks are weak on the roof, the engine deck and square in the side.")
	var reaper := _keys("Reaper", [["Arrows", "Aim"], ["W S", "Zoom"], ["A D", "Bank"], ["Space", "Hellfire"], ["B", "Guided bomb"], ["M", "Thermal"], ["C", "Outside view"], ["R", "Send it home"]])
	m.sheet("controls", [Kit.big("Controls", 34), Kit.words(("With your gamepad, the left stick is throttle and yaw, and the right stick is pitch and roll. %s arms, %s releases, %s changes mode and %s changes the view. The keyboard always works." % ["arm", "fire", "mode", "camera"].map(f.c.name_of)) if f.c.hands() == "pad" else "With a radio, the sticks fly and your switches arm, release and change mode. The keyboard always works."), Kit.row(36, [Kit.grow(Kit.col(24, [every, fight])), reaper] if war else [every, fly]), Kit.row(10, [Kit.button("Back", back, "Go")])], 860)
func _radio_line() -> Control:
	var p := f.c.pad(); var c := f.c.config(p)
	if p.is_empty(): return Kit.words("No radio found. Connect it by USB or Bluetooth joystick, then move a stick or flip a switch. You can fly with the keyboard meanwhile.", 15, Kit.DIM)
	var ok: bool = c.get("calibrated", false); return Kit.flow(6, [Kit.bold(RegEx.create_from_string("\\s*\\(.*\\)$").sub(p.id, "")), Kit.plain("ready, %s preset" % c.preset if c.get("preset") else "calibrated" if ok else "needs calibrating", 15, Kit.GREEN if ok else Kit.RED)])
func radio(back: Callable) -> void:
	var c := f.c; var had: bool = not c.pad().is_empty(); var g := Kit.grid(3, 12, 7); var rows := []
	for k: String in ["roll", "pitch", "throttle", "yaw"]:
		var i := ColorRect.new(); i.color = Kit.AMBER; i.size = Vector2(4, 12); i.position.y = -2; var bg := ColorRect.new(); bg.color = Color(Kit.TEXT, 0.12); bg.custom_minimum_size.y = 8; bg.add_child(i); Kit.grow(bg); Kit.mid(bg); var v := Kit.plain("", 14); v.custom_minimum_size.x = 48; v.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; Kit.add(g, [Kit.plain(k.capitalize(), 14), bg, v]); rows.append([k, i, bg, v])
	var sw := Kit.words("", 15, Kit.DIM); var seen := Kit.words("", 13, Kit.DIM); var cal := Kit.button("Calibrate", wizard.bind(back), "Go"); cal.disabled = not had; var buttons := Kit.row(10, [cal])
	if had and not c.config().get("preset") and Controls.preset_for(c.pad().id): buttons.add_child(Kit.button("Use preset", func() -> void: c.reset(c.pad().id); radio(back)))
	buttons.add_child(Kit.button("Done", back)); var tick := _tick(c.use_keyboard, func(on: bool) -> void: c.use_keyboard = on); tick.text = "Ignore the radio and use the keyboard"; buttons.add_child(tick)
	m.sheet("radio", [Kit.big("Radio setup", 34), _radio_line(), Kit.words("USB: plug in the data port and choose USB Joystick (HID). Bluetooth: start BLE Joystick from the ExpressLRS Lua script and pair it with this computer. USB has less delay. The RadioMaster Pocket is set up for you: channels 1 to 4 are roll, pitch, throttle and yaw, 5 is arm, 6 is flight mode, 7 is release. Calibrate if yours differ.", 15, Kit.DIM), g, sw, seen, buttons])
	m.live = func() -> void:
		if c.pad().is_empty() == had: radio(back); return
		seen.text = c.diagnose()
		for q: Array in rows: var v: float = c.get(q[0]); q[1].position.x = (v if q[0] == "throttle" else (v + 1) / 2) * q[2].size.x - 2; q[3].text = "%d%%" % roundi(v * 100)
		var cf := c.config(); sw.text = "" if cf.is_empty() or c.use_keyboard else ", ".join(["arm", "fire", "camera", "mode"].map(func(s: String) -> String: return "%s: %s" % [s, "not mapped" if not cf.switches.get(s) else "on" if c.switch_on(c.pad(), cf.switches[s]) else "off"]))
func wizard(back: Callable) -> void:
	var w := Wizard.new(f.c, func(_ok: bool) -> void: radio.call_deferred(back)); var n := Kit.words("", 15, Kit.DIM); var t := Kit.big("", 34); t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; var p := Kit.words(""); var e := Kit.words("", 15, Kit.RED); var next := Kit.button("Next", w.next, "Go"); var skip := Kit.button("Skip", w.skip)
	m.sheet("wizard", [n, t, p, e, Kit.row(10, [next, skip, Kit.button("Cancel", w.cancel)])], 620)
	m.live = func() -> void:
		if f.c.wizard != w: return
		var v := w.view(); n.text = "Step %d of %d" % [v.n, v.of]; t.text = "Return the sticks to rest" if v.wait_rest and not v.sw and not v.manual else v.title; p.text = v.text; e.text = v.error; next.visible = v.manual; skip.visible = v.sw
func save() -> void: Prefs.save(f.settings); f.apply({})
static func _tick(on: bool, go: Callable) -> CheckBox: var b := CheckBox.new(); b.button_pressed = on; b.toggled.connect(go); b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND; return b
func _num(v: float, lo: float, hi: float, step: float, go: Callable) -> LineEdit:
	var form := func(x: float) -> String: return str(int(x)) if step >= 1 else str(snappedf(x, 0.01))
	var l := LineEdit.new(); l.text = form.call(v); l.custom_minimum_size = Vector2(78, 36); l.select_all_on_focus = true
	var done := func() -> void: var x := clampf(l.text.to_float(), lo, hi); l.text = form.call(x); go.call(x); save()
	l.text_submitted.connect(func(_t: String) -> void: done.call()); l.focus_exited.connect(done); return l
func _range(v: float, lo: float, hi: float, step: float, go: Callable) -> HSlider: var s := HSlider.new(); s.min_value = lo; s.max_value = hi; s.step = step; s.value = v; s.custom_minimum_size = Vector2(170, 24); s.value_changed.connect(func(x: float) -> void: go.call(x); save()); return s
func _choice(names: Array, now: int, go: Callable) -> OptionButton:
	var o := OptionButton.new(); o.custom_minimum_size.y = 36
	for n: String in names: o.add_item(n)
	o.select(maxi(0, now)); o.item_selected.connect(func(i: int) -> void: go.call(i); save()); return o
func settings(back: Callable) -> void:
	var s := f.settings; var cols := {"roll": Kit.AMBER, "pitch": Kit.GREEN, "yaw": Color("8fb3d9")}; var graph := Control.new(); graph.custom_minimum_size.y = 180
	graph.draw.connect(func() -> void:
		var W := graph.size.x; var H := graph.size.y; graph.draw_polyline([Vector2(0, 0), Vector2(0, H), Vector2(W, H)], Color(Kit.TEXT, 0.18), 1.0); var top := 400.0
		for a: String in cols: top = maxf(top, s.tune.rates[a][1])
		for a: String in cols:
			var r: Array = s.tune.rates[a]; var line := PackedVector2Array()
			for i in 101: line.append(Vector2(i / 100.0 * W, H - 2 - Drone.actual_rate(i / 100.0, r[0], r[1], r[2]) / top * (H - 10)))
			graph.draw_polyline(line, cols[a], 2.0, true))
	var rates := Kit.grid(4, 12, 6); for h: String in ["", "Centre °/s", "Max °/s", "Expo"]: rates.add_child(Kit.plain(h, 14, Kit.DIM))
	for a: String in cols:
		rates.add_child(Kit.mid(Kit.plain(a.capitalize(), 14, cols[a])))
		for q: Array in [[0, 10, 500, 5], [1, 100, 1800, 10], [2, 0, 1, 0.01]]: rates.add_child(_num(s.tune.rates[a][q[0]], q[1], q[2], q[3], func(x: float) -> void: s.tune.rates[a][q[0]] = x; graph.queue_redraw()))
	var set_ := Kit.grid(2, 20, 10); var row := func(n: String, about: String, c: Control) -> void: c.size_flags_horizontal = Control.SIZE_SHRINK_END; Kit.mid(c); set_.add_child(Kit.grow(Kit.mid(Kit.col(0, [Kit.words(n), Kit.words(about, 13, Kit.DIM) if about else null])))); set_.add_child(c)
	var flip := func(k: String) -> CheckBox: return _tick(s[k], func(on: bool) -> void: s[k] = on; save())
	row.call("Throttle expo", "Softens throttle around the midpoint", _range(s.tune.throttleExpo, 0, 0.9, 0.05, func(x: float) -> void: s.tune.throttleExpo = x)); row.call("Angle limit", "Maximum lean in angle and assist modes", _num(s.tune.angleLimit, 20, 80, 5, func(x: float) -> void: s.tune.angleLimit = x))
	for q: Array in [["strike", "Strike camera tilt", "Degrees up from level"], ["dropper", "Dropper camera tilt", ""], ["freestyle", "Freestyle camera tilt", ""]]: row.call(q[1], q[2], _num(s.tilt[q[0]], 0, 60, 1, func(x: float) -> void: s.tilt[q[0]] = x))
	row.call("Field of view", "", _range(s.fov, 70, 115, 1, func(x: float) -> void: s.fov = x)); row.call("Replays", "See your best moments again from outside", flip.call("replays"))
	var feeds := ["digital", "analog", "clean"]; row.call("Video feed", "", _choice(["HD digital", "Analog", "Clean"], feeds.find(s.feed), func(i: int) -> void: s.feed = feeds[i])); var qs := ["low", "medium", "high"]; row.call("Graphics", "Ground and shadow detail update on the next mission", _choice(["Low", "Medium", "High"], qs.find(s.quality), func(i: int) -> void: s.quality = qs[i]))
	var sh := [1.1, 1.5, 2.0]; row.call("Sharpness", "Turn this down first if it runs slowly", _choice(["Soft", "Sharp", "Full Retina"], sh.find(s.sharp), func(i: int) -> void: s.sharp = sh[i]; f.scale = 1.0; f.fit())); row.call("Full screen", "F11", _tick(Menu.is_full(m), func(on: bool) -> void: s.full = on; Menu.full(m, on); save()))
	row.call("Sound", "", _range(s.volume, 0, 1, 0.05, func(x: float) -> void: s.volume = x)); row.call("Radio voice", "", _range(s.voice, 0, 1, 0.05, func(x: float) -> void: s.voice = x)); row.call("Subtitles", "Radio talk on screen. Always shown while the voice is off", flip.call("subtitles")); row.call("Mark objectives", "Brackets around mission targets", flip.call("markers")); row.call("Drop point marker", "Shows where a munition would land", flip.call("dropAid")); row.call("Endless battery", "", flip.call("infinite"))
	m.sheet("settings", [Kit.big("Settings", 34), Kit.big("Rates", 21), Kit.words("Betaflight Actual rates, so you can copy the numbers from your own quad.", 15, Kit.DIM), rates, graph, set_, Kit.row(10, [Kit.button("Done", back, "Go")])], 720, 18, rates.get_child(5))

# ---- in a mission
func pause() -> void:
	var again := pause; var kids: Array = [Kit.big("Paused", 34), Kit.button("Resume", m.resume, "Go")]
	if m.touring: kids += [Kit.button("Somewhere else", sights.bind(again)), Kit.button("Settings", settings.bind(again)), Kit.button("Leave", m.leave)]
	else:
		var free: bool = f.war != null and f.mission.has("free") and f.war.g.reaper != null
		kids += [Kit.button("Restart", func() -> void: m.start(f.mission, f.w.sky_name)), Kit.button("Controls", controls.bind(again)), Kit.button("Settings", settings.bind(again)), Kit.button("Radio setup", radio.bind(again)), Kit.button("Finish here", func() -> void: m.resume(); f.war.g.leave()) if free else Kit.button("Leave", m.leave)]
	m.sheet("pause", kids, 340, 10)
var _tour_sky := "day"
func sights(back: Callable) -> void:
	var name_ := Kit.words(m.d.skies[_tour_sky], 15, Kit.DIM); var g := Kit.grid(2, 10, 10); var first: Control = null
	for s: Dictionary in m.d.sights: var t := Tap.make(Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(14, 12)), Kit.flat(Kit.CLEAR, Kit.TEXT, 1, Vector2(14, 12)), Kit.flat(Kit.CLEAR), Kit.col(4, [Kit.bold(s.name), Kit.words(s.text, 13, Kit.DIM)]), func(_k: bool) -> void: m.look(s, _tour_sky)); Kit.grow(t); g.add_child(t); first = first if first else t
	m.sheet("sights", [Kit.big("Look around", 34), Kit.words("No mission, and nobody shoots. Fly anywhere.", 15, Kit.DIM), m.skies(func() -> String: return _tour_sky, func(k: String) -> void: _tour_sky = k; name_.text = m.d.skies[k]), name_, g, Kit.row(10, [Kit.button("Back", back)])], 720, 14, first)
func fleet() -> Array: return ["strike", "dropper", "reaper"].filter(func(t: String) -> bool: return f.war.g.stock.get(t, 0) > 0 or f.mission.drones.get(t, 0) > 0)
func able() -> Array: return ["strike", "dropper", "reaper"].filter(func(t: String) -> bool: return f.war.g.stock.get(t, 0) > 0)
func _low(name_: String, kids: Array, width: float, first: Control = null) -> void:
	var p := Kit.box(Kit.flat(Kit.PANEL, Kit.CLEAR, 0, Vector2(22, 20), 4), Kit.col(14, kids)); p.custom_minimum_size.x = minf(width, m.root_size().x - 24); p.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM, Control.PRESET_MODE_MINSIZE, int(m.root_size().y * 0.05)); p.grow_horizontal = Control.GROW_DIRECTION_BOTH; p.grow_vertical = Control.GROW_DIRECTION_BEGIN; m.show_(name_, p, first)
func pick() -> void:
	var g := f.war.g; var D := g.director; var q := f.mission; var can := able(); hold = 0.0
	if not can.has(f.war.pick): f.war.pick = can[-1] if can else "strike"
	var goals := Kit.col(4); var goal := func(t: String, done: bool) -> void: goals.add_child(Kit.row(8, [Kit.icon("done" if done else "next", 16, Kit.GREEN if done else Kit.AMBER), Kit.words(t, 15, Kit.GREEN if done else Kit.TEXT)]))
	if D:
		var all := range(D.stage.goals.size()).filter(func(i: int) -> bool: return not D.done[i] or D.stage.goals.size() < 5)
		for i: int in all.slice(0, 5): goal.call(D.goal_text(i), D.done[i])
	elif g.primaries.total: goal.call("%d of %d targets left" % [g.primaries.left, g.primaries.total], false)
	var said: Control
	if D and D.stage.get("radio", []).size(): var l := RadioNet.line(D.stage.radio[-1]); var r := RichTextLabel.new(); r.fit_content = true; r.bbcode_enabled = false; r.add_theme_font_override("bold_font", Kit.strong); r.add_theme_color_override("default_color", Kit.DIM); r.push_bold(); r.add_text("%s: " % Director.book.cast[l.who].name); r.pop(); r.add_text(l.text); said = Kit.grow(r)
	else: said = Kit.words(q.get("hint", ""), 15, Kit.DIM)
	var kinds := fleet(); var pair := Kit.row(10); var first: Control = null
	for t: String in kinds:
		var n: int = g.stock.get(t, 0); var on: bool = t == f.war.pick; var b := Tap.make(Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(14, 12)), Kit.flat(Kit.CLEAR, Kit.TEXT, 1, Vector2(14, 12)), Kit.flat(Kit.CHOSEN, Kit.AMBER, 1, Vector2(14, 12)), Kit.col(3, [Kit.row(12, [Kit.icon(t, 34, Kit.AMBER if on else Kit.TEXT), Kit.grow(Kit.mid(Kit.big(Menu.CRAFT[t][0], 22))), Kit.mid(Kit.big("∞" if Progress.practice(q) else "×%d" % n, 22))]), Kit.words(Menu.CRAFT[t][1] if n else "None left", 14, Kit.DIM)]), _take.bind(t)); b.on = on; Kit.grow(b); pair.add_child(b)
		if n <= 0: b.modulate.a = 0.4; b.mouse_filter = Control.MOUSE_FILTER_IGNORE; b.focus_mode = Control.FOCUS_NONE
		if on: first = b
	var go := Kit.button("Launch", func() -> void: f.war.launch(f.war.pick), "Go"); Kit.grow(go); var kids := [Kit.row(24, [Kit.grow(Kit.col(8, [Kit.big(q.name, 34), goals])), said]), pair, Kit.row(10, [go, Kit.button("Leave", m.leave)])]
	if not f.c.pad().is_empty() and not f.c.use_keyboard: kids.append(Kit.words("Push the right stick left or right to choose, and hold it forward to launch." if f.c.hands() == "pad" else "On the radio: roll to choose, hold pitch forward to launch.", 15, Kit.DIM))
	_low("pick", kids, 940, first); var seen: int = D.version if D else 0; m.live = _pick_live.bind(seen)
func _take(_k: bool, t: String) -> void:
	if f.war.pick == t: f.war.launch(t)
	else: f.war.pick = t; pick()
func _pick_live(seen: int) -> void:
	var D := f.war.g.director if f.war else null
	if D and D.version != seen: pick(); return
	var c := f.c
	if c.pad().is_empty() or c.use_keyboard or f.war == null: return
	var step := 1 if c.roll > 0.6 else -1 if c.roll < -0.6 else 0; var can := able(); var i := can.find(f.war.pick) + step; var turn := step != 0 and not m.flick and i >= 0 and i < can.size(); m.flick = step != 0
	if turn: f.war.pick = can[i]; pick(); return
	hold = hold + m.get_process_delta_time() if c.pitch > 0.8 else 0.0
	if hold > 0.45: hold = -9.0; f.war.launch(f.war.pick)
func review() -> void:
	var g := f.war.g; var h := Kit.big(g.review_text if g.review_text else "Impact", 34); h.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; var go := Kit.button("Continue", func() -> void: g.next(), "Go"); go.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; _low("review", [h, go], 340, go)
	m.live = func() -> void: if g.review_text and h.text != g.review_text: h.text = g.review_text

# ---- how it went
func _outcome(r: Dictionary) -> Dictionary:
	if f.war == null: return {"win": r.win, "score": r.score, "time": r.time, "used": 0, "lost": 0, "left": 1}
	var g := f.war.g; var dead := g.units.filter(func(u: Unit) -> bool: return Battle.friend(u.def) and WarSide.lost(u)).size() + g.squad.filter(func(s: Soldier) -> bool: return Battle.friend(s.squad) and not s.alive).size(); var o := {"win": r.win, "score": r.score, "time": r.time, "used": r.used, "lost": dead, "left": g.spare, "homes": g.director.homes.hit if g.director else 0}
	if f.mission.has("free"): o.merge({"early": g.director == null or g.director.state != "win", "burst": g.burst, "fell": g.felled})
	return o
func _count(r: Dictionary) -> void:
	if _counted == f.flights: return
	_counted = f.flights; report = m.P.record(f.mission, _outcome(r)); m.save()
static func _stat(v: String, name_: String, about := "", best := false) -> Control: return Kit.grow(Kit.col(3, [Kit.big(v, 38), Kit.plain(name_, 14, Kit.DIM), Kit.plain(about, 14, Kit.AMBER if best else Kit.DIM) if about else null]))
func debrief() -> void:
	var g := f.war.g; var r: Dictionary = g.result; _count(r); var to := func(s: String, id: String) -> void: m.fresh = false; f.stop(); m.open(s, f.find(id))
	var on := Kit.button("Continue the campaign", to.bind("war", "convoy"), "Go"); var learn := Kit.button("Learn to fly", to.bind("fly", "fly-hover"))
	m.sheet("over", [Kit.col(6, [Kit.big("Good hit", 52, Kit.AMBER), Kit.words(r.text)]), Kit.row(12, [_stat(Progress.clock(r.time), "In the air"), _stat(str(r.used), "Drone used" if r.used == 1 else "Drones used"), _stat("%d km/h" % roundi(g.guide.hit_at * 3.6), "At impact")]), Kit.row(10, [Kit.grow(on), Kit.grow(learn)])], 620, 20, on)
func over(r: Dictionary) -> void:
	last = r; _count(r); var q := f.mission; var s := Progress.side_of(q); m.side = s; var R := report; var S := m.P.saved(q.id); var war := s == "war"; var win: bool = r.win; var n := m.P.next(s, q.id) if win else {}; var old: bool = R.before.done > 0
	var kids := [Kit.col(6, [Kit.words(q.name, 15, Kit.DIM), Kit.big(("Mission complete" if war else "Nicely flown") if win else "Mission failed" if war else "Not this time", 52, Kit.AMBER if win else Kit.TEXT), Kit.words(r.text)])]
	if R.medals.size():
		var a := Kit.row(12); kids += [Kit.line(), a, Kit.line()]
		for i: int in R.medals.size():
			var x: Dictionary = R.medals[i]; var had: bool = not x.got and S.medals.has(x.medal.id); var badge := Kit.medal(x.medal, x.got or had, 58); var t := Kit.words(x.medal.text, 15, Kit.TEXT if x.got or had else Kit.DIM); var small := Kit.words("New" if x.fresh else "Again" if x.got else "Earned before" if had else "Missed", 13, Kit.AMBER if x.got else Kit.DIM); t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; small.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; a.add_child(Kit.grow(Kit.col(6, [badge, t, small])))
			var wait := 0.35 + i * 0.45; small.modulate.a = 0; m.create_tween().tween_property(small, "modulate:a", 1.0, 0.3).set_delay(wait + 0.15)
			if x.got: badge.modulate.a = 0; badge.pivot_offset = Vector2(29, 29); badge.scale = Vector2.ONE * 2.1; var w := m.create_tween().set_parallel(); w.tween_property(badge, "modulate:a", 1.0, 0.2).set_delay(wait); w.tween_property(badge, "scale", Vector2.ONE, 0.42).set_delay(wait).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	var c: Variant = r.get("course")
	if c:
		var stats := Kit.row(12, [_stat(Progress.lap(c.time), "Time", "First finish" if not c.best else "New best" if c.record else "%.2f s off your best" % (c.time - c.best), c.record)])
		if c.best: stats.add_child(_stat(Progress.lap(c.best), "Old best" if c.record else "Your best"))
		kids.append(stats); var sp := _splits(c)
		if sp: kids.append(sp)
	elif war:
		var D := f.war.g.director; var stats := Kit.row(12, [_stat(Osd.comma(r.score), "Score", ("New best" if old else "First finish") if R.best_score else "Best %s" % Osd.comma(S.score) if S.done else "", R.best_score), _stat(Progress.clock(r.time), "Time", ("New best" if old else "") if R.best_time else "Best %s" % Progress.clock(S.time) if S.time >= 0 else "", R.best_time), _stat(str(r.used), "Drones used", "%d %s" % [r.kills, "hit" if r.kills == 1 else "hits"])])
		if q.has("homes") and D: stats.add_child(_stat(str(D.homes.hit), "Homes damaged", "-%d points" % D.cost if D.cost else "None"))
		kids.append(stats)
	var again := Kit.button("Fly it again" if win else "Try again", func() -> void: m.start(q, f.w.sky_name), "" if n else "Go"); var replay := Kit.button("", func() -> void: m.watch(f.replays.best.all.find(f.replays.best.list[0]))); replay.hide(); replay.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; kids.append(replay); var row := Kit.row(10); var first: Control = again
	if n: first = Kit.button("Next: %s" % n.name, func() -> void: f.stop(); m.open(s, n), "Go"); row.add_child(Kit.grow(first))
	else: Kit.grow(again)
	Kit.add(row, [again, Kit.button("Back to map" if war else "Back", func() -> void: f.stop(); m.open(s, q))]); kids.append(row); m.sheet("over", kids, 620, 20, first)
	m.live = func() -> void: if not replay.visible and f.settings.replays and f.replays.best.list.size(): replay.text = "Watch best %s" % m.noun(f.replays.best.list[0]); replay.show()
## Each stretch between gates against the same stretch of your best run
func _splits(c: Dictionary) -> Control:
	var s: Array = c.splits; var old: Variant = c.get("bestSplits"); var d := []; var most := 0.3; var longest := 0.01
	if s.size() < 3 or s.size() > 60: return null
	for i in range(1, s.size()): var t: float = s[i] - s[i - 1]; var x: Variant = t - (old[i] - old[i - 1]) if old and i < old.size() else null; d.append([t, x]); most = maxf(most, absf(x) if x != null else 0.0); longest = maxf(longest, t)
	var g := Control.new(); g.custom_minimum_size.y = 56; g.draw.connect(func() -> void:
		var w := (g.size.x + 3) / d.size(); g.draw_line(Vector2(0, 28 if old else 56), Vector2(g.size.x, 28 if old else 56), Color(Kit.TEXT, 0.25), 1.0)
		for i in d.size():
			var x: Variant = d[i][1]; var h := maxf(0.06, d[i][0] / longest * 2 if x == null else absf(x) / most) * 27.0; g.draw_rect(Rect2(i * w, 56 - h if x == null and not old else 28 - h if x == null or x <= 0 else 28.0, w - 3, h), Color(Kit.TEXT, 0.5) if x == null else Kit.GREEN if x <= 0 else Kit.RED))
	return Kit.col(6, [Kit.words("Gate by gate, against your best" if old else "Gate by gate", 15, Kit.DIM), g, Kit.words("Up faster, down slower", 13, Kit.DIM) if old else null])
