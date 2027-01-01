extends SceneTree
## Plays the made-up radios of golden-input.ts to Controls and Wizard, then what only happens on a desktop: Godot --headless --path . -s res://test/input.gd
const KEYS := {"ArrowUp": KEY_UP, "ArrowDown": KEY_DOWN, "ArrowLeft": KEY_LEFT, "ArrowRight": KEY_RIGHT, "KeyW": KEY_W, "KeyA": KEY_A, "KeyS": KEY_S, "KeyD": KEY_D}
const FILE := "user://radio-test.cfg" # never the player's own
var bad := 0
var checked := 0
var pads: Array = []
var held: Array = []
var focus := true
var near := 1e-7 # Godot writes some numbers in its settings file with only 7 figures
var ended: Variant = null
func _initialize() -> void:
	var all: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-input.json"))
	for p: Array in all.presets: same(Controls.preset_for(p[0]), p[1], "preset for " + p[0])
	for r: Dictionary in all.runs: play(r)
	await desktop(); _forget(); print("%s, %d runs, %d values" % ["ALL MATCH" if bad == 0 else "%d FAILED" % bad, all.runs.size(), checked]); quit(1 if bad else 0)
func _forget() -> void:
	if FileAccess.file_exists(FILE): DirAccess.remove_absolute(FILE)
func fresh() -> Controls:
	var c := Controls.new(); c.file = FILE; c.restore()
	c.pads_from = func() -> Array: return pads
	c.key_from = func(k: Key) -> bool: return held.has(k)
	c.focus_from = func() -> bool: return focus
	return c
func same(a: Variant, b: Variant, what: String) -> void:
	if a is Dictionary and b is Dictionary:
		if a.size() != b.size() or not a.has_all(b.keys()): wrong(a, b, what); return
		for k: Variant in b: same(a[k], b[k], "%s.%s" % [what, k])
	elif a is Array and b is Array:
		if a.size() != b.size(): wrong(a, b, what); return
		for i in b.size(): same(a[i], b[i], "%s %d" % [what, i])
	else:
		checked += 1; var num := (a is float or a is int) and (b is float or b is int)
		if num and absf(a - b) > near or not num and (typeof(a) != typeof(b) or a != b): wrong(a, b, what)
func wrong(a: Variant, b: Variant, what: String) -> void:
	bad += 1
	if bad < 30: print("  ", what, ": ", a, " should be ", b)
func play(r: Dictionary) -> void:
	_forget(); var c := fresh(); var w: Wizard = null; var was := bad; var i := 0; pads = []; held = []; focus = true; ended = null
	for s: Dictionary in r.steps:
		if s.has("pads"): pads = s.pads; held = s.keys.map(func(k: String) -> int: return KEYS[k]); focus = s.focus
		match s.todo:
			"wizard": ended = null; w = Wizard.new(c, func(ok: bool) -> void: ended = ok)
			"next": w.next()
			"skip": w.skip()
			"cancel": w.cancel()
			"reset": c.reset(s.arg)
			"keyboard": c.use_keyboard = s.arg == "on"
			"again": c.free(); c = fresh(); w = null # the game is started again
		c.read(s.dt); var p := c.pad(); var on := c.config(p)
		same({"sticks": Controls.STICKS.map(func(k: String) -> float: return c.get(k)), "events": c.events, "source": c.source, "id": c.id, "centering": c.centering, "switches": c.switches, "pad": p.get("id", ""), "config": on, "has": Controls.SWITCHES.map(c.has_switch), "stand": Controls.SWITCHES.map(func(k: String) -> bool: return on.get("switches", {}).has(k) and c.switch_on(p, on.switches[k])), "said": c.diagnose(), "ended": ended, "view": w.view() if w and c.wizard == w else null}, s.out, "%s, step %d" % [r.name, i]); i += 1
	c.free(); print(r.name, ": ", "ok" if bad == was else "%d wrong" % (bad - was))

# ---- joysticks as Godot gives them, through its own events, as far as that goes without one
func ok(yes: bool, what: String) -> void:
	checked += 1
	if not yes: bad += 1; print("  desktop: ", what, " is wrong")
func axis(i: int, v: float) -> void: var e := InputEventJoypadMotion.new(); e.device = 5; e.axis = i as JoyAxis; e.axis_value = v; Input.parse_input_event(e)
func button(i: int, on: bool) -> void: var e := InputEventJoypadButton.new(); e.device = 5; e.button_index = i as JoyButton; e.pressed = on; Input.parse_input_event(e)
func desktop() -> void:
	_forget(); var was := bad; ended = null
	var radio := Controls.card(5, "RadioMaster Pocket Joystick", "0300abcd091200004f54000000020000".replace("4f54", "544f"), false)
	same(radio, {"id": "RadioMaster Pocket Joystick (Vendor: 1209 Product: 4f54)", "standard": false, "shuffled": false, "device": 5}, "desktop name")
	ok(not Controls.preset_for(Controls.card(5, "Joystick", "0300abcd091200004f54000000020000".replace("4f54", "544f"), false).id).is_empty(), "a radio known by its numbers alone")
	ok(Controls.card(1, "Xbox", "030000005e0400008e02000014010000", true).standard, "a gamepad")
	var c := fresh(); pads = [radio]; held = []; focus = true; root.add_child(c); await process_frame
	ok(not Input.use_accumulated_input, "input at once")
	c.read(0.02); ok(c.source == "radio" and c.throttle == 0.0 and c.roll == 0.0 and not c.switches.arm, "a radio that has not moved")
	axis(2, 0.5); axis(0, 1.0); axis(4, 1.0); c.read(0.02); ok(absf(c.throttle - 0.75) < 1e-6 and c.roll == 1.0 and c.switches.arm and c.events.size() == 1, "sticks in the frame they move")
	Input.set("ignore_joypad_on_unfocused_application", true); root.propagate_notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT); await process_frame; c.read(0.02); ok(absf(c.throttle - 0.75) < 1e-6 and c.switches.arm and c.events.is_empty(), "sticks after the window lost focus"); Input.set("ignore_joypad_on_unfocused_application", false)
	c._plugged(5, false); c._plugged(5, false); for i in JOY_AXIS_MAX: axis(i, 0.0)
	c._axes.clear() # as just plugged in: nothing has moved
	ok(c.diagnose() == radio.id + ": 0 axes, 0 buttons. ", "nothing to say yet")
	var w := Wizard.new(c, func(yes: bool) -> void: ended = yes); var go := func(sec: float) -> void: for k in int(sec / 0.05): c.read(0.05)
	go.call(0.2); w.next() # nobody touched a stick, so the throttle could not say that it is down
	for i in 4: for v: float in [0.98, -0.97, -0.97 if i == 2 else 0.01]: axis(i, v); go.call(0.05)
	w.next(); go.call(0.2)
	for i: int in [2, 3, 1, 0]: axis(i, 0.98); go.call(0.8); axis(i, -0.97 if i == 2 else 0.01); go.call(0.2)
	ok(w.i == 6, "the four sticks, step %d" % w.i); axis(4, 1.0); go.call(0.8); go.call(0.2); button(20, true); go.call(1.0); go.call(0.2); w.skip(); go.call(0.1); w.skip()
	ok(ended == true and c.wizard == null, "done"); var m: Dictionary = c.config()
	ok(m.sticks.throttle.axis == 2 and m.sticks.yaw.axis == 3 and m.sticks.pitch.axis == 1 and m.sticks.roll.axis == 0 and absf(m.sticks.throttle.mid - 0.005) < 1e-6 and m.switches.arm.index == 4 and m.switches.fire.index == 20 and not m.switches.fire.momentary, "what it learned: %s" % m)
	ok(c.diagnose().begins_with(radio.id + ": 5 axes, 21 buttons. 0.01  0.01  -0.97  0.01  1.00"), "what it says: " + c.diagnose())
	var bar := [["R", "back to pad"], ["camera", "view"], ["mode", "mode"]]
	c.read(0.02); ok(c.hands() == "radio" and c.name_of("arm") == "arm switch" and c.name_of("mode") == "M" and c.legend([["arm", "motors"]] + bar) == ["ARM SWITCH MOTORS", "ON THE KEYBOARD  R BACK TO PAD   C VIEW   M MODE"], "what a radio's controls are called: %s" % [c.legend([["arm", "motors"]] + bar)])
	for q: Array in [["Xbox", "Y", "Start", ["X VIEW   Y MODE", "ON THE KEYBOARD  R BACK TO PAD"]], ["Sony DualSense", "Triangle", "Options", ["SQUARE VIEW   TRIANGLE MODE", "ON THE KEYBOARD  R BACK TO PAD"]]]:
		pads = [{"id": q[0], "standard": true, "axes": [0.0, 0.0, 0.0, 0.0], "buttons": []}]; c.read(0.02); ok(c.hands() == "pad" and c.name_of("mode") == q[1] and c.name_of("arm") == q[2] and c.legend(bar) == q[3], "what a gamepad's buttons are called: %s" % [c.legend(bar)])
	pads = []; c.read(0.02); ok(c.hands() == "keys" and c.name_of("arm") == "Enter" and c.legend(bar) == ["R BACK TO PAD   C VIEW   M MODE"], "keys: %s" % [c.legend(bar)]); pads = [radio]; c.saved.erase("Xbox"); c.saved.erase("Sony DualSense")
	c.read(0.02); ok(c.has_switch("arm") and c.arm_switch and not c.has_switch("mode"), "switches it has"); c.use_keyboard = true; ok(not c.has_switch("arm"), "ignoring the radio"); c.use_keyboard = false
	var kept := fresh(); same(kept.saved, c.saved, "kept in the file"); kept.free()
	var f := FileAccess.open(FILE, FileAccess.WRITE); f.store_string("[radio]\nsaved={\"x\": {\"calibrated\": true}, \"y\": 3}\n"); f.close(); kept = fresh(); ok(kept.saved.is_empty(), "a broken file"); kept.free()
	var told := []; c.left.connect(func(p: Dictionary) -> void: told.append(p.id)); c.joined.connect(func(p: Dictionary) -> void: told.append(p.device)); c._cards[5] = radio; Input.joy_connection_changed.emit(5, false); Input.joy_connection_changed.emit(6, true); ok(told == [radio.id, 6], "plugged in and out: %s" % [told])
	var keys := []; c.key.connect(func(k: int) -> void: keys.append(k)); c.key_from = Callable(); pads = []
	for on: bool in [true, false]:
		var e := InputEventKey.new(); e.physical_keycode = KEY_D; e.pressed = on; Input.parse_input_event(e); c.read(0.1); ok(keys == [KEY_D] and (absf(c.yaw - 0.3) < 1e-9 if on else c.yaw == 0.0), "a real key")
	var box := LineEdit.new(); root.add_child(box); box.grab_focus(); var e := InputEventKey.new(); e.physical_keycode = KEY_D; e.keycode = KEY_D; e.unicode = 100; e.pressed = true; Input.parse_input_event(e); c.read(0.1); ok(c.yaw == 0.0 and keys.size() == 1 and box.text == "d", "typing"); box.queue_free(); c.queue_free(); print("desktop: ", "ok" if bad == was else "%d wrong" % (bad - was))
