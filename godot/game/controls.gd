class_name Controls
extends Node
## Radio, gamepad and keyboard.
## A radio in "USB Joystick (HID)" mode shows its channels as axes. Systems disagree about their order, so everything can be mapped, and the Wizard learns the layout by watching which axis moves.
## A pad is a Dictionary: id, standard (a gamepad whose buttons are known), axes, buttons (bools). One from this computer has `device` too, and leaves axes and buttons out until `whole` fills them in.
signal key(code: int)
signal joined(pad: Dictionary)
signal left(pad: Dictionary)
const STICKS := ["throttle", "yaw", "pitch", "roll"]
const SWITCHES := ["arm", "fire", "mode", "camera"]
const FILE := "user://radio.cfg"
var kb := {"roll": 0.0, "pitch": 0.0, "yaw": 0.0, "throttle": 0.5}
var file := FILE
var saved := {} # pad id -> layout; only the user's own calibration outlives the game
var sw_prev := {}
var deadband := 0.012
var use_keyboard := false
var wizard: Wizard
# what read() found
var roll := 0.0
var pitch := 0.0
var yaw := 0.0
var throttle := 0.0
var centering := true
var source := "keyboard"
var id := "" # of the radio, empty on the keyboard
var events: Array = [] # {name, on, momentary}
var switches := {} # where latching switches stand; missing when unmapped or momentary
var arm_switch := false # told by the page, or found by read()
# for tests: () -> Array of pads, (key) -> bool, () -> bool
var pads_from := Callable()
var key_from := Callable()
var focus_from := Callable()
var native := false # a program of its own, not a web page
var _reads := false # the page never calls read(), it fills in the results itself
var _cards := {} # device -> its pad
var _axes := {} # device -> what each axis last said, null until it first does
var _buttons := {}

func _init() -> void: restore(); Input.joy_connection_changed.connect(_plugged)
func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS
	Input.use_accumulated_input = false # otherwise a stick's move waits for the next frame
func _unhandled_key_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo: key.emit(e.physical_keycode)
## Godot forgets where axes and buttons stand when its window loses focus, and a stick or switch that stays put does not say so again. So remember it here.
func _input(e: InputEvent) -> void:
	if e is InputEventJoypadMotion: _of(_axes, e.device, JOY_AXIS_MAX, null)[e.axis] = e.axis_value
	elif e is InputEventJoypadButton: _of(_buttons, e.device, JOY_BUTTON_MAX, false)[e.button_index] = e.pressed
static func _of(all: Dictionary, device: int, n: int, empty: Variant) -> Array:
	if not all.has(device): var a := []; a.resize(n + 1); a.fill(empty); all[device] = a
	return all[device]
func _plugged(device: int, on: bool) -> void:
	var was: Dictionary = _cards.get(device, {}); _cards.erase(device); _axes.erase(device); _buttons.erase(device)
	if on: joined.emit(_card(device))
	elif was: left.emit(was)

static func _axis(i: int, lo := -1.0, hi := 1.0) -> Dictionary: return {"axis": i, "lo": lo, "mid": 0.0, "hi": hi}
static func _button(i: int) -> Dictionary: return {"kind": "button", "index": i, "on": 1, "momentary": true}
## EdgeTX classic joystick default: channel order AETR
static func radio_default() -> Dictionary: return {"sticks": {"roll": _axis(0), "pitch": _axis(1), "throttle": _axis(2), "yaw": _axis(3)}, "switches": {}, "calibrated": false, "centering": false}
## Browsers call a gamepad's Start button 9, Godot calls it 6. The others have the same numbers.
static func pad_default(start := JOY_BUTTON_START as int) -> Dictionary: return {"sticks": {"yaw": _axis(0), "throttle": _axis(1, 1, -1), "roll": _axis(2), "pitch": _axis(3, 1, -1)}, "switches": {"fire": _button(0), "arm": _button(start), "mode": _button(3), "camera": _button(2)}, "calibrated": true, "centering": true}
static var _res := {}
static func _like(s: String, what: String) -> bool:
	if not _res.has(what): _res[what] = RegEx.create_from_string("(?i)" + what)
	return _res[what].search(s) != null
## Ready-made layouts for the RadioMaster Pocket (and other EdgeTX/ELRS radios), channels in AETR order. {} when the radio is not one of them.
## Bluetooth: ExpressLRS sends ch1-8 as X Y Ry Rz Z Rx Slider Slider and ch9-16 as buttons. USB: EdgeTX classic mode sends ch1-8 as X Y Z Rx Ry Rz Slider Dial and ch9-32 as buttons.
## SDL, which reads joysticks for Godot, numbers axes by HID usage as Chromium does. Safari's own order is kept so both games know the same names.
static func preset_for(name_: String) -> Dictionary:
	var ble := _like(name_, "expresslrs|elrs|e502.*bbab"); var usb := not ble and _like(name_, "pocket|radiomaster|edgetx|opentx|1209.*4f54")
	if not ble and not usb: return {}
	var listed := _like(name_, "^[0-9a-f]{1,4}-[0-9a-f]{1,4}-"); var ch := [0, 1, 2, 3, 4, 5, 6] if usb else [0, 1, 5, 3, 2, 4, 6] if listed else [0, 1, 4, 5, 2, 3, 6]
	var c := radio_default(); var sw := func(i: int) -> Dictionary: return {"kind": "axis", "index": i, "on": 1, "off": 0, "momentary": false} # top third only, so a 3-position switch at centre is off
	c.sticks.roll.axis = ch[0]; c.sticks.pitch.axis = ch[1]; c.sticks.throttle.axis = ch[2]; c.sticks.yaw.axis = ch[3]
	c.switches = {"arm": sw.call(ch[4]), "mode": sw.call(ch[5])}
	if not listed: c.switches.fire = sw.call(ch[6])
	c.calibrated = true; c.preset = "ELRS Bluetooth" if ble else "RadioMaster Pocket USB" if _like(name_, "pocket") else "EdgeTX USB"; return c

## A joystick by name and numbers, "Name (Vendor: 1209 Product: 4f54)", which the presets and the saved calibrations go by. The numbers sit in Godot's id for it (SDL's: bus, checksum, maker, 0, product, 0, version).
static func card(device: int, name_: String, guid: String, known: bool) -> Dictionary:
	var g := guid.to_lower(); var full := name_
	if g.length() == 32 and g.substr(12, 4) == "0000" and g.substr(20, 4) == "0000" and g.substr(8, 4) != "0000": full += " (Vendor: %s Product: %s)" % [g.substr(10, 2) + g.substr(8, 2), g.substr(18, 2) + g.substr(16, 2)]
	# a radio that the system takes for a gamepad has its axes shuffled: still a radio, but no preset fits
	var radio := not preset_for(full).is_empty(); return {"id": full, "standard": known and not radio, "shuffled": known and radio, "device": device}
func _card(device: int) -> Dictionary:
	if not _cards.has(device): _cards[device] = card(device, Input.get_joy_name(device), Input.get_joy_guid(device), Input.is_joy_known(device))
	return _cards[device]
## The radio or gamepad in use, {} when there is none
func pad() -> Dictionary:
	var first := {}
	for p: Dictionary in pads():
		if p.has("axes") and p.axes.size() < 3: continue
		if not p.standard: return p # rather a radio than a gamepad
		if first.is_empty(): first = p
	return first
func pads() -> Array: return pads_from.call() if pads_from.is_valid() else Input.get_connected_joypads().map(_card)
## Has this axis said anything yet? A joystick here keeps quiet about each one until it moves, and until then it reads exactly 0, which no real one ever does.
func _said(p: Dictionary, i: int) -> bool: return not p.has("device") or i >= 0 and i < JOY_AXIS_MAX and (_axes.has(p.device) and _axes[p.device][i] != null or Input.get_joy_axis(p.device, i) != 0.0)
func axis_of(p: Dictionary, i: int) -> float:
	if not p.has("device"): return p.axes[i] if i >= 0 and i < p.axes.size() else 0.0
	if i < 0 or i >= JOY_AXIS_MAX: return 0.0
	if _axes.has(p.device) and _axes[p.device][i] != null: return _axes[p.device][i]
	return Input.get_joy_axis(p.device, i)
func button_of(p: Dictionary, i: int) -> bool:
	if not p.has("device"): return i >= 0 and i < p.buttons.size() and p.buttons[i]
	if i < 0 or i >= JOY_BUTTON_MAX: return false
	return _buttons[p.device][i] if _buttons.has(p.device) else Input.is_joy_button_pressed(p.device, i)
## A pad with every axis and button in it, for the wizard. Godot has room for 10 axes and 128 buttons and does not say how many there are; `quiet` lists the axes that have not moved yet.
func whole(p: Dictionary) -> Dictionary:
	if not p.has("device"): return p
	var o := p.duplicate(); o.axes = range(JOY_AXIS_MAX).map(func(i: int) -> float: return axis_of(p, i)); o.buttons = range(JOY_BUTTON_MAX).map(func(i: int) -> bool: return button_of(p, i)); o.quiet = range(JOY_AXIS_MAX).filter(func(i: int) -> bool: return not _said(p, i)); return o

## JavaScript's toFixed(2): halves go up, where %.2f sends them to the even side
static func _fixed(v: float) -> String: var r := int(floorf(absf(v) * 100.0 + 0.5)); return "%s%d.%02d" % ["-" if v < 0.0 else "", r / 100, r % 100]
## Plain-language account of what there is, for when a radio does not show up. Of a joystick here it counts what has moved so far.
func diagnose() -> String:
	var all := pads()
	if all.size():
		return "\n".join(all.map(func(q: Dictionary) -> String:
			var p := whole(q); var a: Array = p.axes; var n: int = p.buttons.size()
			if q.has("device"):
				a = a.slice(0, 1 + range(-1, JOY_AXIS_MAX).filter(func(i: int) -> bool: return i < 0 or not p.quiet.has(i)).back()); n = maxi(_most.get(q.device, 0), 1 + p.buttons.rfind(true)); _most[q.device] = n
			return "%s: %d axes, %d buttons. %s" % [p.id, a.size(), n, "  ".join(a.map(_fixed))]))
	var here: bool = focus_from.call() if focus_from.is_valid() else get_window().has_focus() if is_inside_tree() else true
	if native: return "No controller has been seen yet. Move a stick or flip a switch, with this window in front."
	return "The browser reports no controllers yet. It hides them until a stick or switch moves while this page is in front." if here else "This page is not in focus. Click it, then move a stick."
var _most := {} # device -> how many buttons have shown themselves

## The layout in use for a pad, {} without one
func config(p := pad()) -> Dictionary:
	if p.is_empty(): return {}
	if not saved.has(p.id):
		var c := {}
		if p.standard: c = pad_default(JOY_BUTTON_START if p.has("device") else 9)
		elif not p.get("shuffled", false): c = preset_for(p.id)
		saved[p.id] = c if c else radio_default()
	return saved[p.id]
## Drop the user's calibration for this radio and go back to its preset
func reset(name_: String) -> void: saved.erase(name_); sw_prev = {}; save()
func save() -> void:
	var f := ConfigFile.new(); f.set_value("radio", "saved", saved.duplicate(true)); var e := f.save(file)
	if e: push_warning("The calibration could not be saved: " + error_string(e))
func restore() -> void:
	saved = {}; var f := ConfigFile.new()
	if not FileAccess.file_exists(file) or f.load(file) != OK: return
	var all: Variant = f.get_value("radio", "saved", {})
	if all is Dictionary:
		for n: Variant in all: if n is String and _sound(all[n]) and all[n].calibrated and not all[n].has("preset"): saved[n] = all[n] # only the user's own calibration is kept
## Is a saved layout whole? A file can be cut short or edited.
static func _sound(c: Variant) -> bool:
	if not (c is Dictionary and c.get("sticks") is Dictionary and c.get("switches") is Dictionary and c.get("calibrated") is bool and c.get("centering") is bool): return false
	var num := func(d: Variant, names: Array) -> bool: return d is Dictionary and names.all(func(n: String) -> bool: return d.get(n) is float or d.get(n) is int)
	return STICKS.all(func(k: String) -> bool: return num.call(c.sticks.get(k), ["axis", "lo", "mid", "hi"])) and c.switches.keys().all(func(k: Variant) -> bool: return k in SWITCHES and num.call(c.switches[k], ["index", "on"] if c.switches[k] is Dictionary and c.switches[k].get("kind") == "button" else ["index", "on", "off"]) and c.switches[k].get("kind") in ["button", "axis"])

## -> -1..1, handling reversed channels and off-centre mids
static func norm(v: float, c: Dictionary) -> float:
	var up: float = c.hi - c.mid; var dn: float = c.mid - c.lo; var d: float = v - c.mid; up = up if up else 1.0; dn = dn if dn else 1.0; return clampf(d / (up if signf(d) == signf(up) else dn), -1.0, 1.0)
func switch_on(p: Dictionary, s: Dictionary) -> bool:
	if s.kind == "button": return button_of(p, s.index) == bool(s.on)
	if p.has("axes") and s.index >= p.axes.size(): return false
	var v := axis_of(p, s.index); return v > (s.on + s.off) / 2.0 if s.on > s.off else v < (s.on + s.off) / 2.0
func has_switch(n: String) -> bool:
	if n == "arm" and not _reads: return arm_switch
	return not use_keyboard and config().get("switches", {}).has(n)

## What the player has in their hands: "keys", "pad" for a gamepad, or "radio"
func hands() -> String: return "keys" if source == "keyboard" else "pad" if centering else "radio"
const KEYS := {"arm": "Enter", "fire": "Space", "mode": "M", "camera": "C"}
## The buttons of pad_default by what is printed on them: most gamepads, and Sony's
const BUTTONS := {"arm": ["Start", "Options"], "fire": ["A", "Cross"], "mode": ["Y", "Triangle"], "camera": ["X", "Square"]}
const SWITCH_NAMES := {"arm": "arm switch", "fire": "release switch", "mode": "mode switch", "camera": "camera switch"}
## What to press or flip for one of the SWITCHES, as the player knows it. Without a switch for it, its key.
func name_of(what: String) -> String:
	if source == "keyboard" or not has_switch(what): return KEYS[what]
	return BUTTONS[what][int(_like(id, "sony|playstation|dualshock|dualsense|054c"))] if centering else SWITCH_NAMES[what]
## Controls for the screen, a text for each place they are, from [one of the SWITCHES, or a key, and what it does]. On a gamepad or a radio, whatever only the keyboard does goes last and says so.
func legend(list: Array) -> Array:
	var here := []; var keys := []
	for q: Array in list:
		var to := here if source == "keyboard" or q[0] in SWITCHES and has_switch(q[0]) or q[0].length() > 1 and not q[0] in SWITCHES else keys
		to.append("%s %s" % [name_of(q[0]) if q[0] in SWITCHES else q[0], q[1]])
	return ([] if here.is_empty() else ["   ".join(here).to_upper()]) + ([] if keys.is_empty() else ["ON THE KEYBOARD  " + "   ".join(keys).to_upper()])

## Called once per frame. Finds the sticks, and switches that changed since the last time.
func read(dt: float) -> void:
	_reads = true; events = []; switches = {}; id = ""; source = "keyboard"; centering = true; var p := pad()
	if wizard: wizard.update(whole(p), dt)
	if p and not use_keyboard:
		var c := config(p); source = "radio"; id = p.id; centering = c.centering
		for k: String in STICKS:
			var s: Dictionary = c.sticks[k]; var v := norm(axis_of(p, s.axis), s)
			if k != "throttle": var d := 0.06 if centering else deadband; v = 0.0 if absf(v) < d else (v - signf(v) * d) / (1.0 - d)
			elif not centering and not _said(p, s.axis): v = -1.0 # it has not moved since it was plugged in: down, not halfway up
			set(k, (v + 1.0) / 2.0 if k == "throttle" else v)
		for k: String in SWITCHES:
			if not c.switches.has(k): continue
			var s: Dictionary = c.switches[k]; var on := switch_on(p, s); var n: String = p.id + k; var tap: bool = s.get("momentary", false)
			if sw_prev.has(n) and on != sw_prev[n]: events.append({"name": k, "on": on, "momentary": tap})
			sw_prev[n] = on
			if not tap: switches[k] = on
	else:
		_go("roll", _k(KEY_RIGHT, KEY_LEFT), 3.5 * dt); _go("pitch", _k(KEY_UP, KEY_DOWN), 3.5 * dt); _go("yaw", _k(KEY_D, KEY_A) * 0.55, 3 * dt); _go("throttle", 0.5 + _k(KEY_W, KEY_S) * 0.5, 3 * dt)
		for k: String in kb: set(k, kb[k])
	arm_switch = has_switch("arm")
## Looking round goes fast while Shift is held or the arm switch is on
func fast() -> bool: return _down(KEY_SHIFT) or switches.get("arm", false)
func _go(k: String, target: float, most: float) -> void: var d: float = target - kb[k]; kb[k] += signf(d) * minf(absf(d), most)
func _k(a: Key, b: Key) -> float: return float(_down(a)) - float(_down(b))
func _down(k: Key) -> bool:
	if key_from.is_valid(): return key_from.call(k)
	if not Input.is_physical_key_pressed(k): return false
	var o := get_viewport().gui_get_focus_owner() if is_inside_tree() else null; return not (o is LineEdit or o is TextEdit) # typing is not flying
