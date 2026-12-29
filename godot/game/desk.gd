class_name Desk
extends CanvasLayer
## Tools for looking under the bonnet. F1 opens them, F3 changes how much the counter shows, F11 is full screen.
var f: Flight
var panel: PanelContainer
var info: Label
var top: VBoxContainer
var graph: Control
var level := 0 if Store.web() else 1 # nothing, frames a second, everything
var times := PackedFloat32Array() # ms of the last frames
var at := 0
var told := 0.0
var god := false # nobody shoots at you

func _init(game: Flight) -> void: f = game; layer = 20
func _ready() -> void:
	process_mode = PROCESS_MODE_ALWAYS; times.resize(240); var s: Dictionary = f.settings
	if not Store.web() and not OS.has_environment("FPV_TEST"): get_window().size = Vector2i(Vector2(DisplayServer.screen_get_usable_rect().size) * 0.88); get_window().move_to_center(); Menu.full(self, s.full)
	get_window().title = "FPV Strike"; Engine.max_fps = 0
	if not Store.web(): _vsync(s.vsync)
	info = Kit.plain("", 13); info.add_theme_font_override("font", Kit.mono); info.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.85)); info.add_theme_constant_override("outline_size", 5)
	top = Kit.col(4); top.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP, Control.PRESET_MODE_MINSIZE, 78); top.grow_horizontal = Control.GROW_DIRECTION_BOTH; top.mouse_filter = Control.MOUSE_FILTER_IGNORE; add_child(top); info.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; top.add_child(info)
	graph = Control.new(); graph.custom_minimum_size = Vector2(240, 46); graph.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; graph.mouse_filter = Control.MOUSE_FILTER_IGNORE; graph.draw.connect(_graph); top.add_child(graph)
	var keep := func(k: String, on: bool) -> void: s[k] = on; Prefs.save(s)
	var c := Kit.col(8, [Kit.big("Tools", 24), _tick("Nobody shoots at me", false, func(on: bool) -> void: god = on), _tick("Endless battery", s.infinite, func(on: bool) -> void: keep.call("infinite", on); f.apply({})), _tick("Mark objectives", s.markers, func(on: bool) -> void: keep.call("markers", on)),
		_tick("Wait for the screen (vsync)", s.vsync, func(on: bool) -> void: _vsync(on); keep.call("vsync", on)) if not Store.web() else null, Kit.words("F3 shows more or fewer numbers. F11 is full screen.", 13, Kit.DIM), Kit.button("Close (F1)", func() -> void: panel.hide())])
	panel = Kit.box(Kit.flat(Color(Kit.PANEL, 0.95), Kit.LINE, 1, Vector2(18, 16), 4), c); panel.theme = Kit.theme; panel.custom_minimum_size.x = 270; panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT, Control.PRESET_MODE_MINSIZE, 24); panel.grow_horizontal = Control.GROW_DIRECTION_BEGIN; panel.grow_vertical = Control.GROW_DIRECTION_BOTH; panel.hide(); add_child(panel)
	for n: Node in c.get_children():
		if n is BaseButton: n.focus_mode = Control.FOCUS_NONE
static func _vsync(on: bool) -> void: DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED if on and not OS.has_environment("FPV_TEST") else DisplayServer.VSYNC_DISABLED)
static func _tick(t: String, on: bool, go: Callable) -> CheckButton: var b := CheckButton.new(); b.text = t; b.button_pressed = on; b.toggled.connect(go); return b
func _input(e: InputEvent) -> void:
	if not (e is InputEventKey and e.pressed and not e.echo): return
	match (e as InputEventKey).physical_keycode:
		KEY_F1: panel.visible = not panel.visible
		KEY_F3: level = (level + 1) % 3
		KEY_F11: f.settings.full = not Menu.is_full(self); Menu.full(self, f.settings.full); Prefs.save(f.settings)
		_: return
	get_viewport().set_input_as_handled()

func _process(dt: float) -> void:
	times[at] = dt * 1000.0; at = (at + 1) % times.size(); info.visible = level > 0; graph.visible = level == 2
	top.offset_top = 78.0 if f.menu.screen in ["", "pick", "review"] else 4.0
	if f.war: f.war.g.unseen = god
	if level == 2: graph.queue_redraw()
	told += dt
	if told < 0.25: return
	told = 0.0; var s := times.duplicate(); s.sort(); var sum := 0.0
	for t in s: sum += t
	var t := "%d fps   %.1f ms   slowest 1%% %.1f ms" % [roundi(1000.0 * s.size() / maxf(1.0, sum)), sum / s.size(), s[int(s.size() * 0.99)]]
	if level == 2:
		var P := Performance; var v := RenderingServer; t += "\n%d objects drawn   %.2fM triangles   %d MB graphics memory   %d MB memory" % [v.get_rendering_info(v.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), v.get_rendering_info(v.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1e6, v.get_rendering_info(v.RENDERING_INFO_VIDEO_MEM_USED) / 1048576, P.get_monitor(P.MEMORY_STATIC) / 1048576]
		if f.post: t += "\npicture %d x %d   %s" % [f.post.scene.size.x, f.post.scene.size.y, v.get_current_rendering_method()]
		var parts := f.spent.keys().filter(func(n: String) -> bool: return f.spent[n] >= 0.05); parts.sort_custom(func(a: String, b: String) -> bool: return f.spent[a] > f.spent[b])
		if parts: t += "\nms by part: " + "  ".join(parts.slice(0, 7).map(func(n: String) -> String: return "%s %.2f" % [n, f.spent[n]]))
	info.text = t
func _graph() -> void:
	graph.draw_rect(Rect2(0, 0, 240, 46), Color(0, 0, 0, 0.5))
	for i in times.size(): var ms := times[(at + i) % times.size()]; var h := minf(46, ms * 1.38); graph.draw_rect(Rect2(i, 46 - h, 1, h), Osd.GREEN if ms < 17.5 else Osd.AMBER if ms < 34 else Osd.RED)
	graph.draw_line(Vector2(0, 46 - 23), Vector2(240, 46 - 23), Color(1, 1, 1, 0.4))
