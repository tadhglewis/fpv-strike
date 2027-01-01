class_name Menu
extends CanvasLayer
## The menus: the title, the campaign map, the shelves of lessons and courses, and moving between them and a flight. The smaller sheets are in sheets.gd.
const CRAFT := {"strike": ["7-inch strike", "Fast and one-way. Fly it into the target."], "dropper": ["Six-rotor dropper", "Big and steady. Carries six munitions. Lands on the pad to rearm."], "reaper": ["MQ-9 Reaper", "Circles high overhead with missiles, bombs and thermal."], "freestyle": ["5-inch freestyle", "Light, quick and tough."]}
const CREDITS := {"home": ["Map data © OpenStreetMap contributors and others", "© OpenStreetMap contributors (openstreetmap.org/copyright). Fences and heights: © State of Victoria (Department of Transport and Planning) and © Commonwealth of Australia (Geoscience Australia) 2024, CC BY 4.0. Contains modified Copernicus Sentinel data 2025–2026. Canopy height: Meta and World Resources Institute, CC BY 4.0. Data changed for the game."],
	"euroa": ["Map data © State of Victoria and others", "Map: © State of Victoria (Department of Transport and Planning) and © Commonwealth of Australia (Geoscience Australia) 2024, CC BY 4.0. Contains modified Copernicus Sentinel data 2025–2026. Canopy height: Meta and World Resources Institute, CC BY 4.0. Data changed for the game."]}
static var keys := false # the last thing touched was a key or a stick, so show where the focus is
var f: Flight
var d: Dictionary = _data() # what people wrote in data/menu.json, and what maps/chart.gd worked out
static func _data() -> Dictionary: var o: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/menu.json")); o.merge(JSON.parse_string(FileAccess.get_file_as_string("res://data/menu/chart.json"))); return o
var P: Progress
var root: Control # what is on screen
var screen := ""
var live := Callable() # called every frame by the screen that is up
var side := ""
var sel := {}
var sky := ""
var sheets: Sheets
var fresh: bool # a new player is offered the first flight instead of the menu
var touring := false
var wide := false
var seen := {} # the region map as last looked at
var seen_front := 0.0
var shown := 0
var flick := false
var bar: Control
var bar_text: Label
var chip: Button # offers the last hit again
var strip: HBoxContainer # the buttons while a replay runs
var watching := -1

## kept: what saves.gd had
func _init(game: Flight, kept: Dictionary) -> void: f = game; P = Progress.of(Progress._obj(kept.get("progress"))); f.bests = Progress._obj(kept.get("runs")); fresh = not kept.get("progress"); layer = 10; Kit.icons = d.icons
func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS; Progress.groups = Director.book.groups + f.data.groups; Progress.all = Director.book.missions + f.data.missions; seen_front = P.level(); sheets = Sheets.new(self); sel = up_next(P.side if P.side else "war"); sky = sel.sky
	chip = Kit.button("", func() -> void: watch(f.replays.best.all.find(f.replays.fresh))); chip.theme = Kit.theme; chip.add_theme_stylebox_override("normal", Kit.flat(Kit.PANEL, Kit.LINE, 1, Vector2(16, 9))); chip.focus_mode = Control.FOCUS_NONE; chip.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT, Control.PRESET_MODE_MINSIZE, 24); chip.grow_horizontal = Control.GROW_DIRECTION_BEGIN; chip.grow_vertical = Control.GROW_DIRECTION_BEGIN; chip.hide(); add_child(chip)
	strip = Kit.row(10); strip.theme = Kit.theme; strip.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM, Control.PRESET_MODE_MINSIZE, 28); strip.grow_horizontal = Control.GROW_DIRECTION_BOTH; strip.grow_vertical = Control.GROW_DIRECTION_BEGIN; strip.hide(); add_child(strip)
	f.told.connect(_heard); f.c.key.connect(key)

# ---- showing screens
func up_next(s: String, from := "") -> Dictionary:
	var m := P.next(s, from)
	return m if m else Progress.ordered(s)[0]
func show_(name_: String, kid: Control = null, first: Control = null) -> void:
	screen = name_; live = Callable(); shown = Time.get_ticks_msec()
	if root: remove_child(root); root.queue_free(); root = null
	if kid == null: f.fit(); return
	root = Control.new(); root.theme = Kit.theme; root.set_anchors_preset(Control.PRESET_FULL_RECT); root.mouse_filter = Control.MOUSE_FILTER_IGNORE; add_child(root); move_child(root, 0); root.add_child(kid)
	if first: first.set_meta("first", true)
	if keys and screen != "settings" or screen not in ["browse", "settings"]: _first.call_deferred()
	f.fit()
func hide_() -> void: show_("")
func _first() -> void:
	if root == null: return
	var at := _find(root, func(c: Control) -> bool: return c.has_meta("first"))
	if at == null: at = _find(root, func(c: Control) -> bool: return c is Button and c.theme_type_variation == "Go" and not c.disabled)
	if at and at.is_inside_tree(): at.grab_focus(not keys)
static func _find(n: Node, ok: Callable) -> Control:
	for c in n.get_children():
		if c is Control and c.visible:
			if c.focus_mode != Control.FOCUS_NONE and ok.call(c): return c
			var x := _find(c, ok)
			if x: return x
	return null
## A panel in the middle of the screen that scrolls when it is taller than the window
func sheet(name_: String, kids: Array, width := 720.0, gap := 18.0, first: Control = null) -> void:
	var body := Kit.col(gap, kids); var pad := Kit.pad(body, 28, 26, 28, 26); var s := Kit.scroll(pad); var p := Kit.box(Kit.flat(Color(Kit.PANEL, 0.95), Kit.LINE, 1), s); p.set_anchors_preset(Control.PRESET_CENTER); show_(name_, p, first)
	var fit := func() -> void: if is_instance_valid(p) and p.is_inside_tree(): var v := p.get_viewport_rect().size; var w := minf(width, v.x - 24); body.custom_minimum_size.x = w - 72; var h := minf(pad.get_combined_minimum_size().y + 2, v.y - 24); p.custom_minimum_size = Vector2(w, h); p.size = p.custom_minimum_size; p.position = ((v - p.size) / 2).round()
	pad.minimum_size_changed.connect(fit); p.get_viewport().size_changed.connect(fit); p.tree_exiting.connect(func() -> void: if p.get_viewport().size_changed.is_connected(fit): p.get_viewport().size_changed.disconnect(fit)); fit.call(); fit.call_deferred()
static func is_full(n: Node) -> bool: return n.get_window().mode in [Window.MODE_FULLSCREEN, Window.MODE_EXCLUSIVE_FULLSCREEN]
static func full(n: Node, on: bool) -> void: n.get_window().mode = Window.MODE_FULLSCREEN if on else Window.MODE_WINDOWED
func save() -> void: Saves.keep(P, f.bests)
func menu() -> void:
	if side: browse()
	else: home()

# ---- starting, pausing and leaving
func start(m: Dictionary, s := "") -> void:
	if f.busy: return
	sel = m; sky = s if s else m.sky; touring = false; f.paused = false; var q: Dictionary = P.tricks.get(m.map, {}); f.remembered = [P.gaps.get(m.map, []), q.get("run", 0)]; loading(m.name); f.start(m.id, sky)
func fly() -> void: P.last = sel.id; save(); start(sel, sky)
func look(s: Dictionary, k: String) -> void: touring = true; f.paused = false; loading(s.name); f.look_round(s.map, k, s.from)
func leave() -> void:
	if fresh or f.mission.get("id", "") == "prologue": save()
	fresh = false; touring = false; f.paused = false; f.stop(); menu()
func resume() -> void:
	f.paused = false; hide_()
	if f.war: _phase(f.war.g.phase)
func pause() -> void: f.paused = true; sheets.pause()
func loading(name_: String) -> void:
	var back := ColorRect.new(); back.color = Color("0c0d0a"); back.set_anchors_preset(Control.PRESET_FULL_RECT); var v := Kit.col(14); v.set_anchors_and_offsets_preset(Control.PRESET_CENTER); v.grow_horizontal = Control.GROW_DIRECTION_BOTH; v.grow_vertical = Control.GROW_DIRECTION_BOTH; back.add_child(v); var t := Kit.big(name_, 46); t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; bar = Kit.meter(0.0); bar.custom_minimum_size.x = 260; bar.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; bar_text = Kit.plain("Starting", 15, Kit.DIM); bar_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; Kit.add(v, [t, bar, bar_text]); show_("load", back)
func _heard(kind: String, what: Variant) -> void:
	match kind:
		"loading":
			if screen == "load": bar.get_child(0).anchor_right = what[0]; bar_text.text = what[1]
		"error": sheet("error", [Kit.big("Something went wrong", 34), Kit.words(what), Kit.button("Back to the menu", leave, "Go")], 520)
		"up":
			if fresh: welcome()
			else: menu()
		"touring": hide_()
		"ready":
			if not what.get("war", false): hide_()
		"phase": _phase(what)
		"gap":
			if P.found_gap(what.map, what.name): save()
		"bank":
			if P.freestyle(what.map, what.run, what.combo): save()
		"best": save()
		"result": sheets.over.call_deferred({"win": true, "score": what.score + (0 if Progress.practice(f.mission) else 150), "time": what.time, "used": 0, "kills": 0, "text": what.text, "course": what.course})
func _phase(p: String) -> void:
	if f.war == null or f.paused: return
	match p:
		"pick": sheets.pick()
		"review": sheets.review()
		"over":
			if f.war.g.guide: sheets.debrief.call_deferred()
			else: sheets.over.call_deferred(f.war.g.result)
		_: hide_()
func key(k: int) -> void:
	if f.replays.on:
		if k in [KEY_ESCAPE, KEY_V, KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]: unwatch()
		return
	if k == KEY_V and chip.visible: chip.pressed.emit(); return
	if k == KEY_ESCAPE:
		if screen == "pause": resume()
		elif f.busy or f.paused: return
		elif touring or f.phase == "fly" or (f.war and f.war.g.phase != "over"): pause()
		return
	if f.paused: return
	if f.phase == "over" and not f.war:
		if k == KEY_R: start(f.mission, f.w.sky_name)
	elif f.war and f.war.g.phase == "pick":
		var i := [KEY_1, KEY_2, KEY_3].find(k); var l: Array = sheets.able()
		if i >= 0 and i < 3 and l.has(["strike", "dropper", "reaper"][i]): f.war.pick = ["strike", "dropper", "reaper"][i]; sheets.pick()
		elif k == KEY_ENTER or k == KEY_KP_ENTER: f.war.launch(f.war.pick)
	else: f._on_key(k)

func _input(e: InputEvent) -> void:
	var at := get_viewport().gui_get_focus_owner()
	if e is InputEventMouseButton: keys = false
	elif e is InputEventKey and e.pressed: keys = true
	if e is InputEventMouseButton and at: at.queue_redraw()
	if e is InputEventKey and e.pressed and root and not (e as InputEventKey).echo and at == null and e.physical_keycode in [KEY_UP, KEY_DOWN, KEY_LEFT, KEY_RIGHT, KEY_TAB]: _first(); get_viewport().set_input_as_handled()
	if touring and not f.paused and f.tour and e is InputEventMouseMotion and e.button_mask & MOUSE_BUTTON_MASK_LEFT: f.tour.drag(e.relative.x, e.relative.y)
func _process(_dt: float) -> void:
	if live.is_valid(): live.call()
	if screen in ["home", "browse", "over", "pause", "review", "controls", "sights"]: _sticks()
	_replays()
## Radio sticks walk the menus: roll and pitch move, the release switch presses
func _sticks() -> void:
	var c := f.c
	if c.pad().is_empty() or c.use_keyboard: return
	var x := signf(c.roll) if absf(c.roll) > 0.6 else 0.0; var y := -signf(c.pitch) if x == 0.0 and absf(c.pitch) > 0.6 else 0.0; var at := get_viewport().gui_get_focus_owner()
	if (x or y) and not flick:
		keys = true
		if at == null: _first()
		else:
			var to := at.find_valid_focus_neighbor(SIDE_LEFT if x < 0 else SIDE_RIGHT if x > 0 else SIDE_TOP if y < 0 else SIDE_BOTTOM)
			if to: to.grab_focus()
	flick = x != 0 or y != 0
	if at and Time.get_ticks_msec() - shown > 600 and c.events.any(func(e: Dictionary) -> bool: return e.name == "fire" and e.on):
		if at is Tap: at.pressed.emit(true)
		elif at is Button and not at.disabled: at.pressed.emit()

# ---- seeing a hit again
func noun(c: Replay.Clip) -> String: return {"trick": "trick", "gap": "gap", "gate": "gate"}.get(c.hit.how, "hit")
func _replays() -> void:
	var R := f.replays
	if R.on:
		if R.done or (f.c.source == "radio" and not f.c.use_keyboard and Time.get_ticks_msec() - shown > 400 and f.c.events.any(func(e: Dictionary) -> bool: return e.name == "fire" and e.on)): unwatch()
		return
	if watching >= 0: unwatch(); return
	var idle: bool = false
	if f.war: idle = f.war.g.phase in ["pick", "review"]
	elif f.phase == "fly" and f.d: idle = not f.d.armed and not f.d.crashed and f.d.on_ground and f.d.speed() < 0.3
	var on: bool = R.fresh != null and f.settings.replays and not f.paused and not f.busy and idle
	if on and not chip.visible: chip.text = ("V   Watch that %s" if f.c.source == "keyboard" else "Watch that %s: V on the keyboard") % noun(R.fresh)
	chip.visible = on
func watch(i: int) -> void:
	var all := f.replays.best.all
	if i < 0 or i >= all.size() or all[i].score <= 0: return
	f.replays.watch(i)
	if not f.replays.on: return
	watching = i; f.paused = true; hide_(); shown = Time.get_ticks_msec(); chip.hide(); Kit.clear(strip); var l := f.replays.best.list; var n: Replay.Clip = l[(l.find(all[i]) + 1) % l.size()]
	if l.size() > 1 and n != all[i]: strip.add_child(_still(Kit.button("Next %s" % noun(n), func() -> void: watch(all.find(n)))))
	if Browser.records(): strip.add_child(_still(Kit.button("Save clip", record.bind(i))))
	strip.add_child(_still(Kit.button("Skip", unwatch))); strip.show()
var saving := false # a clip is being recorded: from the start, with no buttons over it
func record(i: int) -> void: watch(i); strip.hide(); saving = true; Browser.record("fpv-strike-%s" % f.mission.id)
func _still(b: Button) -> Button: b.focus_mode = Control.FOCUS_NONE; b.add_theme_stylebox_override("normal", Kit.flat(Kit.PANEL, Kit.LINE, 1, Vector2(16, 9))); return b
func unwatch() -> void:
	if saving: saving = false; Browser.recorded(f.replays.done or not f.replays.on)
	watching = -1; strip.hide(); f.replays.watch(-1); f.paused = false
	if f.war: _phase(f.war.g.phase)
	elif f.phase == "over": sheets.over(sheets.last)
	else: hide_()

# ---- the title
func tools(back: Callable) -> HFlowContainer:
	var p := f.c.pad(); var c := f.c.config(p); var ok: bool = c.get("calibrated", false); var dot := Kit.box(Kit.flat(Kit.CLEAR if p.is_empty() else Kit.GREEN if ok else Kit.AMBER, Kit.DIM if p.is_empty() else Kit.GREEN if ok else Kit.AMBER, 1.5, Vector2.ZERO, 5)); dot.custom_minimum_size = Vector2(9, 9); Kit.mid(dot)
	var q := Kit.flat(Kit.CLEAR, Kit.CLEAR, 1, Vector2(12, 9)); var radio := Tap.make(q, Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(12, 9)), q, Kit.row(8, [dot, Kit.plain("Radio" if p.is_empty() else "Radio ready" if ok else "Set up radio")]), func(_k: bool) -> void: sheets.radio(back))
	return Kit.flow(4, [radio, Kit.button("Settings", func() -> void: sheets.settings(back), "Quiet"), Kit.button("Controls", func() -> void: sheets.controls(back), "Quiet"), Kit.button("Look around", func() -> void: sheets.sights(back), "Quiet")])
## Redraws when a radio is plugged in or out
func plug(again: Callable) -> void:
	var id: String = f.c.pad().get("id", ""); live = func() -> void: if f.c.pad().get("id", "") != id: again.call()
static func shade(top: float, bottom: float, from := 0.25, to := 0.78) -> TextureRect:
	var g := Gradient.new(); g.set_color(0, Color(0.047, 0.051, 0.039, top)); g.set_color(1, Color(0.047, 0.051, 0.039, bottom)); g.set_offset(0, from); g.set_offset(1, to); var t := GradientTexture2D.new(); t.gradient = g; t.fill_to = Vector2(0, 1); t.width = 4; t.height = 256; var r := TextureRect.new(); r.texture = t; r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; r.set_anchors_preset(Control.PRESET_FULL_RECT); r.mouse_filter = Control.MOUSE_FILTER_IGNORE; return r
func _title(kids: Array) -> Control:
	var v := root_size(); var h := Kit.big("FPV Strike", int(clampf(v.y * 0.15, 64, 190))); h.add_theme_color_override("font_shadow_color", Color(0.047, 0.051, 0.039, 0.45)); h.add_theme_constant_override("shadow_offset_y", 2); h.add_theme_constant_override("shadow_outline_size", 14)
	var col := Kit.col(26, [Kit.space(), h] + kids); var x := clampf(v.x * 0.05, 20, 96); var y := clampf(v.y * 0.05, 20, 64); var pad := Kit.pad(col, x, y, x, y); pad.set_anchors_preset(Control.PRESET_FULL_RECT); var c := Control.new(); c.set_anchors_preset(Control.PRESET_FULL_RECT); c.mouse_filter = Control.MOUSE_FILTER_IGNORE; return Kit.add(c, [shade(0, 0.82), pad])
func root_size() -> Vector2: return get_viewport().get_visible_rect().size
## The very first screen: one thing to press, over the live scene
func welcome() -> void:
	var go := Kit.button("Fly", func() -> void: start(Director.book.prologue, "day"), "Go"); go.custom_minimum_size = Vector2(200, 52); var row := Kit.row(10, [go, Kit.button("Skip to menu", leave, "Quiet")])
	if f.c.pad() and not f.c.config().get("calibrated", false): row.add_child(Kit.button("Set up radio", func() -> void: sheets.radio(welcome), "Quiet"))
	show_("home", _title([row]), go); plug(welcome)
func home() -> void:
	side = ""; var last: String = P.side if P.side else "war"; var cards := Kit.row(18, [_side("war", "War", "A campaign told in chapters, and side jobs"), _side("fly", "Fly", "Lessons, courses and free flight")]); cards.custom_minimum_size = Vector2(0, clampf(root_size().y * 0.32, 190, 330))
	var t := tools(home); t.add_child(Kit.button("First flight", func() -> void: start(Director.book.prologue, "day"), "Quiet"))
	if not Store.web(): t.add_child(Kit.button("Quit", func() -> void: get_tree().quit(), "Quiet"))
	var hold := Kit.row(0, [cards]); Kit.grow(cards); show_("home", _title([hold, t]), cards.get_child(0 if last == "war" else 1)); plug(home)
	if root_size().x > 1370: cards.custom_minimum_size.x = 1180; cards.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
func _side(s: String, name_: String, text: String) -> Tap:
	var t := P.total(Progress.all.filter(func(m: Dictionary) -> bool: return Progress.side_of(m) == s)); var n := up_next(s); var in_ := Control.new(); in_.clip_contents = true
	if s == "war":
		var m := Paper.new(); m.d = d; m.sheets = ["region-war"]; m.names = true; m.front = P.level(); m.level = m.front; m.set_anchors_preset(Control.PRESET_FULL_RECT); in_.add_child(m)
		m.resized.connect(func() -> void: var k := maxf(m.size.x / 3600, 0.13); m.view = {"x": 0.0, "z": 0.0, "k": k}; var x := _front_place(m); m.view = {"x": x, "z": m.front_z(x) + m.size.y * 0.14 / k, "k": k}; m.queue_redraw())
	else: var a := art(n); a.set_anchors_preset(Control.PRESET_FULL_RECT); in_.add_child(a)
	in_.add_child(shade(0, 0.94, 0.2, 0.82)); var big := Kit.big(name_, int(clampf(root_size().y * 0.08, 44, 76))); var txt := Kit.col(6, [Kit.space(), big, Kit.plain(text, 15, Kit.DIM), Kit.meter(float(t.done) / t.of if t.of else 0.0), Kit.row(12, [Kit.grow(Kit.plain("%s: %s" % ["Next" if t.done else "Start with", n.name])), Kit.plain("%d of %d" % [t.done, t.of], 15, Kit.DIM)])]); var pad := Kit.pad(txt, 20, 18, 20, 16); pad.set_anchors_preset(Control.PRESET_FULL_RECT); in_.add_child(pad)
	var b := Tap.make(Kit.flat(Color("22261b"), Kit.LINE, 1, Vector2.ONE), Kit.flat(Color("22261b"), Kit.AMBER, 1, Vector2.ONE), Kit.flat(Color("22261b"), Kit.AMBER, 1, Vector2.ONE), in_, func(_k: bool) -> void: open(s)); b.mouse_entered.connect(func() -> void: big.add_theme_color_override("font_color", Kit.AMBER)); b.mouse_exited.connect(func() -> void: big.add_theme_color_override("font_color", Kit.TEXT)); Kit.grow(b); Kit.tall(b); return b
func _front_place(m: Paper) -> float:
	var z := m.front_z(0.0)
	for p: Dictionary in d.places:
		if z > p.north: return p.x
	return d.places[0].x
func art(m: Dictionary) -> TextureRect: var r := TextureRect.new(); r.texture = Paper.sheet("tile-" + m.id); r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED; return r
func open(s: String, m := {}) -> void: side = s; P.side = s; save(); sel = m if m else up_next(s); sky = sel.sky; browse()

# ---- one side of the game
var _picks: Array = [] # [mission id, button]
var _card: VBoxContainer
var _end: VBoxContainer # the buttons under it, always in sight
var _paper: Paper
func choose(m: Dictionary) -> void:
	if m.id == sel.id: return
	sel = m; sky = m.sky; wide = false; _mark(true)
func _mark(moved := false) -> void:
	for p: Array in _picks: p[1].on = p[0] == sel.id
	_fill_card()
	if _paper: _map(moved)
func _go(m: Dictionary) -> void: sel = m; sky = m.sky; browse()
func _enter(g: Dictionary) -> void:
	var l := Progress.in_group(g.id); var n := l.filter(func(m: Dictionary) -> bool: return not P.done(m.id) and not Progress.practice(m)); _go(n[0] if n else l[0])
## A press picks it; Enter on the one already picked flies it
func _picker(m: Dictionary, styles: Array, kid: Control) -> Tap:
	var t := Tap.make(styles[0], styles[1], styles[2], kid, _press.bind(m)); t.focus_entered.connect(_reached.bind(m)); _picks.append([m.id, t]); return t
func _press(by_key: bool, m: Dictionary) -> void:
	if m.id == sel.id and by_key: fly()
	else: choose(m)
func _reached(m: Dictionary) -> void:
	if keys: choose(m)
func _chapter(_k: bool, q: Dictionary) -> void:
	wide = false
	if q.id == sel.group: _map(true)
	else: _enter(q)
func pips(m: Dictionary) -> HBoxContainer:
	var s := P.saved(m.id); var r := Kit.row(4)
	for x: Dictionary in m.get("medals", []): var on: bool = s.medals.has(x.id); var c: Color = Kit.MEDAL.get(x.id, Kit.AMBER); var i := Kit.box(Kit.flat(c if on else Kit.CLEAR, c if on else Color(Kit.TEXT, 0.35), 1.5, Vector2.ZERO, 4)); i.custom_minimum_size = Vector2(8, 8); r.add_child(Kit.mid(i))
	Kit.mid(r); return r
func here() -> Dictionary: return Progress.groups.filter(func(g: Dictionary) -> bool: return g.id == sel.group)[0]
func browse() -> void:
	if Progress.side_of(sel) != side: sel = up_next(side); sky = sel.sky
	_picks = []; _paper = null; var v := root_size(); var low := v.y < 760; var g := here(); var groups := Progress.shelves(side); var steps := Kit.row(8); var first: Control = null
	for q: Dictionary in groups:
		var t := P.total(Progress.in_group(q.id)); var full: bool = t.of > 0 and t.done == t.of; var name_ := Kit.big(q.name, 20); name_.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS; Kit.grow(name_); var top := Kit.row(9, [Kit.number(groups.find(q) + 1, full) if q.get("chapter", false) else null, name_]); var col := Kit.col(5, [top])
		if t.of: col.add_child(Kit.row(10, [Kit.meter(float(t.done) / t.of), Kit.plain("%d/%d" % [t.done, t.of], 13, Kit.DIM)]))
		var b := Tap.make(Kit.flat(Kit.PANEL, Kit.LINE, 1, Vector2(12, 8)), Kit.flat(Kit.PANEL, Kit.TEXT, 1, Vector2(12, 8)), Kit.flat(Color("2b2819"), Kit.AMBER, 1, Vector2(12, 8)), col, func(_k: bool) -> void: wide = false; _enter(q)); b.on = q.id == g.id; Kit.grow(b); steps.add_child(b)
	var brand := Kit.button("FPV Strike", home, "Quiet"); brand.add_theme_font_override("font", Kit.cond); brand.add_theme_font_size_override("font_size", 30); var tabs := Kit.row(4)
	for s: String in ["war", "fly"]:
		var a := StyleBoxFlat.new(); a.bg_color = Kit.CLEAR; a.border_color = Kit.AMBER; a.border_width_bottom = 3; a.content_margin_left = 18; a.content_margin_right = 18; a.content_margin_top = 9; a.content_margin_bottom = 4; var n := a.duplicate(); n.border_color = Kit.CLEAR
		var b := Tap.make(n, n, a, Kit.big(s.capitalize(), 24, Kit.TEXT if s == side else Kit.DIM), func(_k: bool) -> void: if s != side: open(s)); b.on = s == side; tabs.add_child(b)
	var tl := tools(browse); tl.alignment = FlowContainer.ALIGNMENT_END; Kit.grow(tl); var head := Kit.row(26, [brand, tabs, tl])
	_card = Kit.col(9 if low else 14); _end = Kit.col(10); var m := 16 if low else 20; var card := Kit.box(Kit.flat(Kit.PANEL, Kit.CLEAR, 0, Vector2.ZERO, 4), Kit.col(0, [Kit.tall(Kit.scroll(Kit.pad(_card, m, m, m, 10))), Kit.pad(_end, m, 8, m, m)])); card.custom_minimum_size.x = 440 if v.x >= 1700 else clampf(v.x * 0.27, 300, 380)
	var mid := Kit.row(14); Kit.tall(mid)
	if side == "war" or g.id == "roam": first = _ops(g, mid, v)
	else: first = _shelf(g, mid, v)
	mid.add_child(card); var x := clampf(v.x * 0.022, 16, 44); var pad := Kit.pad(Kit.col(11 if low else 14, [head, steps, mid]), x, 8 if low else 14, x, 14 if low else 20); pad.set_anchors_preset(Control.PRESET_FULL_RECT); var all := Control.new(); all.set_anchors_preset(Control.PRESET_FULL_RECT); Kit.add(all, [shade(0.82, 0.62, 0.0, 0.45), pad]); show_("browse", all, first); _mark(); plug(browse)
func _gaps(m: Dictionary, form: String) -> String: var n: int = f.data.gaps.get(m.map, []).size(); return form % [P.gaps.get(m.map, []).size(), n] if n else ""
func _ops(g: Dictionary, into: HBoxContainer, v: Vector2) -> Control:
	var list := Progress.in_group(g.id); var plain := side == "fly"; var up := P.next(side); var rows := Kit.col(0, [Kit.pad(Kit.words(g.text, 15, Kit.DIM), 16, 0, 16, 10)]); var first: Control = null
	for i in list.size():
		var m: Dictionary = list[i]; var is_up: bool = up.get("id", "") == m.id; var name_ := Kit.big(m.name, 19 if v.x < 1700 else 22); name_.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS; Kit.grow(name_); var n := Kit.flat(Kit.CLEAR, Kit.CLEAR, 0, Vector2(14, 7), 0); n.border_width_left = 3; var h: StyleBoxFlat = n.duplicate(); h.bg_color = Color(Kit.TEXT, 0.06); var on: StyleBoxFlat = n.duplicate(); on.bg_color = Kit.CHOSEN; on.border_color = Kit.AMBER
		var b := _picker(m, [n, h, on], Kit.row(12, [Kit.number(i + 1, P.done(m.id), Kit.AMBER if is_up else Kit.DIM), name_, Kit.mid(Kit.plain(_gaps(m, "%d of %d gaps"), 13, Kit.DIM)) if plain else pips(m)])); b.custom_minimum_size.y = 46 if v.y >= 760 else 40; rows.add_child(b)
		if m.id == sel.id: first = b
	var box := Kit.box(Kit.flat(Kit.PANEL, Kit.CLEAR, 0, Vector2.ZERO, 4), Kit.scroll(Kit.pad(rows, 0, 14, 0, 14))); box.custom_minimum_size.x = 320 if v.x >= 1700 else clampf(v.x * 0.21, 210, 270); into.add_child(box)
	_paper = Paper.new(); _paper.d = d; _paper.set_anchors_preset(Control.PRESET_FULL_RECT); _paper.war = false; _paper.front = seen_front; _paper.level = seen_front
	if seen: _paper.view = seen.duplicate()
	var map := Kit.box(Kit.flat(Color("282c20"), Color(Kit.LINE, 0.28), 1, Vector2.ONE, 4), _paper); map.name = "map"; Kit.grow(map); Kit.tall(map); into.add_child(map); var over := Control.new(); over.mouse_filter = Control.MOUSE_FILTER_IGNORE; over.name = "over"; map.add_child(over); _map_key = ""; return first
var _map_key := ""
## Points the map at what is picked: a chapter of the region, all of it, or a place of its own
func _map(moved: bool) -> void:
	var g := here(); var plain := side == "fly"; var place: String = d.maps[sel.map].place; var region: bool = (g.get("chapter", false) or plain) and place != ""; var whole := region and (plain or wide); var list := Progress.in_group(g.id); var on := list.filter(func(m: Dictionary) -> bool: return (d.maps[m.map].place != "") if region else m.map == sel.map); var up := P.next(side); var p := _paper; var key_ := "%s %s %s" % [region, whole, "" if region else sel.map]
	if key_ != _map_key:
		_map_key = key_; Kit.clear(p); p.pins = []; var add := func(at: Array, done: bool, is_up: bool, n: int, hint: String, id: String, go: Callable) -> void:
			var c: Color = Kit.GREEN if done else Kit.AMBER if is_up else Kit.TEXT; var i: Control = Kit.icon("done", 20, c) if done else Kit.big(str(n), 19, c)
			if i is Label: i.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; i.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			var chosen := Kit.flat(Kit.AMBER, Color("12140f"), 3, Vector2.ZERO, 17); var b := Tap.make(Kit.flat(Color("1b1e15"), c, 2, Vector2.ZERO, 17), Kit.flat(Color("33372a"), Color.WHITE, 2, Vector2.ZERO, 17), chosen, i, go); b.custom_minimum_size = Vector2(34, 34); b.size = Vector2(34, 34); b.tooltip_text = hint; p.add_child(b); p.pins.append({"node": b, "p": Vector2(at[0], at[1]), "done": done}); _picks = _picks.filter(func(q: Array) -> bool: return is_instance_valid(q[1]) and q[1] != b)
			if id: _picks.append([id, b]); b.focus_entered.connect(_reached.bind(Progress.all.filter(func(m: Dictionary) -> bool: return m.id == id)[0]))
			b.set_meta("ink", [i, c])
		if whole and not plain:
			var ch := Progress.shelves("war").filter(func(q: Dictionary) -> bool: return q.get("chapter", false))
			for i in ch.size():
				var q: Dictionary = ch[i]; var s: Array = Progress.in_group(q.id).map(func(m: Dictionary) -> Array: return d.spots[m.id].region); var x := 0.0; var z := 0.0; var t := P.total(Progress.in_group(q.id))
				for r: Array in s: x += r[0] / s.size(); z += r[1] / s.size()
				add.call([x, z], t.of > 0 and t.done == t.of, up.get("group", "") == q.id, i + 1, q.name, "", _chapter.bind(q)); p.pins[-1].node.on = q.id == g.id
		else:
			for m: Dictionary in on:
				var at: Array = d.spots[m.id].region if region else d.spots[m.id].at
				if whole: var q: Array = d.places.filter(func(x: Dictionary) -> bool: return x.id == d.maps[m.map].place); at = [q[0].x, q[0].z]
				add.call(at, P.done(m.id), up.get("id", "") == m.id, list.find(m) + 1, m.name, m.id, _press.bind(m))
		for q: Array in _picks: q[1].on = q[0] == sel.id
	for q: Dictionary in p.pins:
		var ink: Array = q.node.get_meta("ink"); var c: Color = Kit.ON if q.node.on else ink[1]
		if ink[0] is Label: ink[0].add_theme_color_override("font_color", c)
		else: ink[0].modulate = c
	p.war = region and not plain; p.names = whole; p.route = g.get("chapter", false); p.pockets = p.war; p.picked = -1; p.pads = []; p.sheets = (["region-fly" if plain else "region-war"] + ([] if whole else [g.id])) if region else ["%s-%s" % [g.id, sel.map]]
	var place_of := func(id: String) -> Vector2: var q: Dictionary = d.places.filter(func(x: Dictionary) -> bool: return x.id == d.maps[id].place)[0]; return Vector2(q.x, q.z)
	if region and not whole:
		for m: Dictionary in on: var a: Vector2 = place_of.call(m.map) + Vector2(d.maps[m.map].pad[0], d.maps[m.map].pad[1]); if not p.pads.has(a): p.pads.append(a)
	for i in on.size():
		if on[i].id == sel.id and not whole: p.picked = i
	p.pad = Vector2(d.spots[sel.id].pad[0], d.spots[sel.id].pad[1]) + (place_of.call(sel.map) if region else Vector2.ZERO); p.level = P.level(); var pts: Array = d.bounds if whole else d.views[g.id if region and not plain else "%s-%s" % [g.id, sel.map]]
	if not region: p.view = {}
	p.settled = func() -> void: seen_front = p.level; if region: seen = {"x": p.view.x, "z": p.view.z, "k": p.view.k}
	if p.goal.get("pts") != pts or p.level > p.front: p.look(pts, whole, region)
	else: p._place()
	var over: Control = p.get_parent().get_node("over"); Kit.clear(over)
	if region and not plain: var z := Kit.button("Back to chapter" if whole else "Whole region", func() -> void: wide = not wide; _map(true)); z.add_theme_stylebox_override("normal", Kit.flat(Kit.PANEL, Kit.LINE, 1, Vector2(14, 7))); z.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT, Control.PRESET_MODE_MINSIZE, 10); z.grow_horizontal = Control.GROW_DIRECTION_BEGIN; over.add_child(z)
	var cap := Kit.row(18); cap.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE, Control.PRESET_MODE_MINSIZE, 12); cap.grow_vertical = Control.GROW_DIRECTION_BEGIN; cap.mouse_filter = Control.MOUSE_FILTER_IGNORE; over.add_child(cap)
	if region and not plain:
		for q: Array in [["Ours", Paper.OURS], ["Theirs", Paper.THEIRS]]: var s := ColorRect.new(); s.color = q[1]; s.custom_minimum_size = Vector2(14, 3); cap.add_child(Kit.row(7, [Kit.mid(s), _out(Kit.plain(q[0], 13))]))
	elif not region: cap.add_child(_out(Kit.big(d.maps[sel.map].name, 20)))
	var unit := Control.new(); unit.mouse_filter = Control.MOUSE_FILTER_IGNORE; unit.custom_minimum_size = Vector2(80, 18); unit.draw.connect(func() -> void:
		if p.view.is_empty(): return
		var k: float = p.goal.get("k", p.view.k); unit.set_deferred("custom_minimum_size", Vector2((200 if k > 0.24 else 500 if k > 0.15 else 1000) * k, 18)); var n := 200 if k > 0.24 else 500 if k > 0.15 else 1000; var w := n * k; var y := 17.0; unit.draw_polyline([Vector2(0, y - 6), Vector2(0, y), Vector2(w, y), Vector2(w, y - 6)], Kit.TEXT, 1.5); unit.draw_string(Kit.body, Vector2(0, y - 5), "1 km" if n == 1000 else "%d m" % n, HORIZONTAL_ALIGNMENT_CENTER, w, 13, Kit.TEXT)); cap.add_child(unit); p.draw.connect(unit.queue_redraw)
	if CREDITS.has(sel.map): var t: Array = CREDITS[sel.map]; var b := Kit.button(t[0], func() -> void: sheets.note("Map data", t[1], browse), "Quiet"); b.add_theme_font_size_override("font_size", 13); b.custom_minimum_size.y = 0; b.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT, Control.PRESET_MODE_MINSIZE, 4); b.grow_horizontal = Control.GROW_DIRECTION_BEGIN; over.add_child(b)
	if not moved and not region: p.queue_redraw()
static func _out(l: Label) -> Label: l.add_theme_constant_override("outline_size", 4); l.add_theme_color_override("font_outline_color", Color(0.063, 0.071, 0.051, 0.8)); l.size_flags_vertical = Control.SIZE_SHRINK_END; return l
## Fly: lessons in order, and courses drawn from above
func _shelf(g: Dictionary, into: HBoxContainer, v: Vector2) -> Control:
	var list := Progress.in_group(g.id); var ordered := list.all(func(m: Dictionary) -> bool: return m.has("stages") and not m.get("par", 0)); var first: Control = null; var card := clampf(v.x * 0.27, 300, 380) if v.x < 1700 else 440.0; var room := v.x - 2 * clampf(v.x * 0.022, 16, 44) - card - 14 - 38; var n := maxi(1, int((room + 12) / ((180 if v.x < 1700 else 270) + 12))); var w := (room - 12 * (n - 1)) / n; var tiles := Kit.grid(n, 12, 12)
	for i in list.size():
		var m: Dictionary = list[i]; var s := P.saved(m.id); var a := art(m); a.custom_minimum_size = Vector2(0, roundf(w / (2.5 if v.y < 760 else 2.0)))
		if ordered: var num := Kit.number(i + 1, P.done(m.id)); num.position = Vector2(8, 8); (num.get_theme_stylebox("panel") as StyleBoxFlat).bg_color = Color(Kit.INK, 0.8); num.size = Vector2(26, 26); a.add_child(num)
		var note: String = "Best " + Progress.lap(s.time) if m.get("par", 0) and s.time >= 0 else "%d gates%s" % [m.course.gates.size(), ", %d laps" % int(m.course.laps) if m.course.get("laps", 0) > 1 else ""] if m.has("course") and not ordered else "Done" if s.done else d.maps[m.map].name
		var name_ := Kit.big(m.name, 21); name_.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS; Kit.grow(name_); var t := _picker(m, [Kit.flat(Color(Kit.TEXT, 0.04), Kit.LINE, 1, Vector2.ONE), Kit.flat(Color(Kit.TEXT, 0.04), Kit.TEXT, 1, Vector2.ONE), Kit.flat(Kit.CHOSEN, Kit.AMBER, 1, Vector2.ONE)], Kit.col(7, [a, Kit.pad(Kit.col(3, [Kit.row(8, [name_, pips(m) if m.get("par", 0) else null]), Kit.plain(note, 14, Kit.DIM)]), 12, 0, 12, 11)])); Kit.grow(t); tiles.add_child(t)
		if m.id == sel.id: first = t
	var box := Kit.box(Kit.flat(Kit.PANEL, Kit.CLEAR, 0, Vector2.ZERO, 4), Kit.scroll(Kit.pad(Kit.col(12, [Kit.words(g.text, 15, Kit.DIM), tiles]), 16, 16, 22, 16))); Kit.grow(box); into.add_child(box); return first
## Everything about the picked mission
func _fill_card() -> void:
	Kit.clear(_card); Kit.clear(_end); var m := sel; var s := P.saved(m.id); var war := side == "war"; var tall := root_size().y >= 760; var place := Kit.words("", 15, Kit.DIM); var set_place := func() -> void: place.text = "%s, %s" % [d.maps[m.map].name, String(d.skies[sky])]
	set_place.call(); var title := Kit.big(m.name, 44 if root_size().x >= 1700 else 36 if tall else 32); title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; Kit.add(_card, [title, place, Kit.words(m.brief)])
	var kinds: Array = ["strike", "dropper", "reaper", "freestyle"].filter(func(t: String) -> bool: return m.drones.get(t, 0) > 0)
	if kinds and kinds != ["freestyle"]:
		var fl := Kit.flow(20)
		for t: String in kinds: fl.add_child(Kit.row(7, [Kit.icon(t, 26), Kit.big("∞" if Progress.practice(m) else str(int(m.drones[t])), 22), Kit.mid(Kit.plain(t.capitalize(), 15, Kit.DIM))]))
		_card.add_child(fl)
	if m.get("medals", []).size():
		_card.add_child(Kit.line())
		for x: Dictionary in m.medals: var on: bool = s.medals.has(x.id); _card.add_child(Kit.row(11, [Kit.medal(x, on), Kit.mid(Kit.words(x.text, 15, Kit.TEXT if on else Kit.DIM))]))
	var tr: Dictionary = P.tricks.get(m.map, {}); var best: String = "Your best %s" % Progress.lap(s.time) if s.done and m.get("par", 0) and not war else "Best %s in %s" % [Osd.comma(s.score), Progress.clock(s.time)] if s.done and war else "Best run %s, best combo %s" % [Osd.comma(tr.run), Osd.comma(tr.combo)] if Progress.practice(m) and tr.get("run", 0) else ""
	if best: _card.add_child(Kit.words(best, 15, Kit.DIM))
	if m.get("hint", "") and (tall or not best): _card.add_child(Kit.words(m.hint if m.hint is String else m.hint[["keys", "pad", "radio"].find(f.c.hands())], 14, Kit.DIM))
	var up := P.next(side)
	if up and up.id != m.id: _end.add_child(Tap.make(Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(16, 9)), Kit.flat(Kit.CLEAR, Kit.TEXT, 1, Vector2(16, 9)), Kit.flat(Kit.CLEAR), Kit.row(5, [Kit.plain("Continue:", 14, Kit.DIM), Kit.grow(Kit.bold(up.name, 14)), Kit.icon("next", 20)]), func(_k: bool) -> void: _go(up)))
	_end.add_child(skies(func() -> String: return sky, func(k: String) -> void: sky = k; set_place.call())); var go := Kit.button("Fly", fly, "Go"); go.custom_minimum_size.y = 50 if tall else 46; go.add_theme_font_override("font", Kit.cond); go.add_theme_font_size_override("font_size", 26); _end.add_child(go)
func skies(now: Callable, set_: Callable) -> HBoxContainer:
	var r := Kit.row(6); var dress := func() -> void: for b: Tap in r.get_children(): b.on = b.get_meta("sky") == now.call(); b.inside.modulate = Kit.AMBER if b.on else Kit.DIM
	for k: String in d.skies: var b := Tap.make(Kit.flat(Kit.CLEAR, Kit.LINE, 1, Vector2(6, 8)), Kit.flat(Kit.CLEAR, Kit.TEXT, 1, Vector2(6, 8)), Kit.flat(Kit.CLEAR, Kit.AMBER, 1, Vector2(6, 8)), Kit.icon(k, 22), func(_k: bool) -> void: set_.call(k); dress.call()); b.set_meta("sky", k); b.tooltip_text = d.skies[k]; Kit.grow(b); r.add_child(b)
	dress.call(); return r
