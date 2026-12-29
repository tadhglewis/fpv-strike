class_name Tap
extends PanelContainer
## A button that can hold anything: an icon, a name, a row of dots. Pressed by mouse, Enter or a radio switch.
signal pressed(by_key: bool)
var styles := {} # normal, hover, on
var on := false: set = _set_on
var over := false
var inside: Control
static func make(normal: StyleBox, hover: StyleBox, chosen: StyleBox, kid: Control, go: Callable) -> Tap:
	var t := Tap.new(); t.styles = {"normal": normal, "hover": hover, "on": chosen}; t.inside = kid; t.add_child(kid); t.pressed.connect(go); t.focus_mode = Control.FOCUS_ALL; t.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND; t._dress(); return t
func _ready() -> void:
	_still(self)
	mouse_entered.connect(func() -> void: over = true; _dress()); mouse_exited.connect(func() -> void: over = false; _dress()); focus_entered.connect(queue_redraw); focus_exited.connect(queue_redraw)
static func _still(n: Node) -> void:
	for c in n.get_children():
		if c is Control and not c is Tap: c.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_still(c)
func _set_on(v: bool) -> void: on = v; _dress()
func _dress() -> void: add_theme_stylebox_override("panel", styles.on if on else styles.hover if over else styles.normal)
func _gui_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT and e.pressed: accept_event(); grab_focus(); pressed.emit(false)
	elif e.is_action_pressed("ui_accept"): accept_event(); pressed.emit(true)
func _draw() -> void:
	if has_focus() and Menu.keys: var s := Kit.flat(Kit.CLEAR, Kit.AMBER, 2, Vector2.ZERO, styles.normal.corner_radius_top_left + 2 if styles.normal is StyleBoxFlat else 4); s.draw_center = false; s.draw(get_canvas_item(), Rect2(Vector2.ZERO, size).grow(-1))
