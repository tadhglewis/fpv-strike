class_name Kit
## The look of the menus: colours, letters, and the few parts every screen is put together from.
const TEXT := Color("ece7d8"); const DIM := Color("b3ae9b"); const AMBER := Color("e9b44c"); const RED := Color("ee7a5c"); const GREEN := Color("9fc48a"); const INK := Color("12140f"); const ON := Color("1b1608")
const PANEL := Color(0.071, 0.078, 0.059, 0.9); const LINE := Color(0.914, 0.894, 0.824, 0.16); const CHOSEN := Color(0.914, 0.706, 0.298, 0.13); const CLEAR := Color(0, 0, 0, 0)
const MEDAL := {"silver": Color("d3d6d2"), "bronze": Color("c4845a")}
static var body: Font; static var strong: Font; static var cond: Font; static var mono: Font
static var icons := {} # name -> svg
static var _drawn := {}
static var theme: Theme: get = _theme

## The machine's own letters. A browser does not lend them out, so there the game brings its own (ui/fonts), the engine's filling in for signs they lack.
static func _font(names: Array, weight: int, web: String) -> Font:
	if Store.web():
		var v := FontVariation.new(); v.base_font = load("res://ui/fonts/%s.ttf" % web); v.fallbacks = [ThemeDB.fallback_font]
		if web != "BarlowCondensed-Bold": v.variation_opentype = {TextServerManager.get_primary_interface().name_to_tag("wght"): 700 if weight == 600 else weight} # its 600 is lighter than Avenir's
		return v
	var f := SystemFont.new(); f.font_names = PackedStringArray(names); f.font_weight = weight; f.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO; return f
static func flat(bg: Color, edge := CLEAR, wide := 0.0, pad := Vector2.ZERO, round_ := 3) -> StyleBoxFlat:
	var s := StyleBoxFlat.new(); s.bg_color = bg; s.border_color = edge; s.set_border_width_all(ceili(wide)); s.set_corner_radius_all(round_); s.content_margin_left = pad.x; s.content_margin_right = pad.x; s.content_margin_top = pad.y; s.content_margin_bottom = pad.y; return s
static func _theme() -> Theme:
	if theme: return theme
	body = _font(["Avenir", "Segoe UI", "Noto Sans", "sans-serif"], 400, "NunitoSans"); strong = _font(["Avenir Next", "Segoe UI", "Noto Sans", "sans-serif"], 600, "NunitoSans"); cond = _font(["DIN Condensed", "Avenir Next Condensed", "Bahnschrift Condensed", "Roboto Condensed", "Arial Narrow", "sans-serif"], 700, "BarlowCondensed-Bold"); mono = _font(["SF Mono", "Menlo", "Consolas", "monospace"], 600, "JetBrainsMono")
	var t := Theme.new(); t.default_font = body; t.default_font_size = 15; t.set_color("font_color", "Label", TEXT); var pad := Vector2(16, 9); var ring := flat(CLEAR, AMBER, 2, Vector2.ZERO, 5); ring.set_expand_margin_all(4); ring.draw_center = false
	for k in ["Button", "OptionButton"]:
		t.set_stylebox("normal", k, flat(CLEAR, LINE, 1, pad)); t.set_stylebox("hover", k, flat(CLEAR, TEXT, 1, pad)); t.set_stylebox("pressed", k, flat(CHOSEN, AMBER, 1, pad)); t.set_stylebox("disabled", k, flat(CLEAR, LINE, 1, pad)); t.set_stylebox("focus", k, ring)
		for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]: t.set_color(c, k, TEXT)
		t.set_color("font_disabled_color", k, Color(TEXT, 0.4))
	t.set_type_variation("Go", "Button"); t.set_stylebox("normal", "Go", flat(AMBER, AMBER, 1, pad)); t.set_stylebox("hover", "Go", flat(Color("f5c566"), CLEAR, 0, pad)); t.set_stylebox("pressed", "Go", flat(Color("f5c566"), CLEAR, 0, pad)); t.set_stylebox("disabled", "Go", flat(Color(AMBER, 0.4), CLEAR, 0, pad)); t.set_font("font", "Go", strong)
	var white := ring.duplicate(); white.border_color = TEXT; t.set_stylebox("focus", "Go", white)
	for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_disabled_color"]: t.set_color(c, "Go", ON)
	t.set_type_variation("Quiet", "Button"); t.set_stylebox("normal", "Quiet", flat(CLEAR, CLEAR, 1, Vector2(12, 8))); t.set_stylebox("hover", "Quiet", flat(CLEAR, LINE, 1, Vector2(12, 8)))
	var field := flat(Color("1d2018"), LINE, 1, Vector2(8, 6)); t.set_stylebox("normal", "LineEdit", field); t.set_stylebox("focus", "LineEdit", ring); t.set_color("font_color", "LineEdit", TEXT); t.set_stylebox("normal", "OptionButton", field.duplicate())
	t.set_stylebox("panel", "PopupMenu", flat(Color("1d2018"), LINE, 1, Vector2(8, 6))); t.set_stylebox("hover", "PopupMenu", flat(CHOSEN)); t.set_color("font_color", "PopupMenu", TEXT)
	for q in ["normal", "hover", "pressed", "hover_pressed", "disabled"]: t.set_stylebox(q, "CheckBox", flat(CLEAR, CLEAR, 0, Vector2(4, 4))); t.set_stylebox(q, "CheckButton", flat(CLEAR, CLEAR, 0, Vector2(4, 4)))
	for q in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color"]: t.set_color(q, "CheckBox", TEXT); t.set_color(q, "CheckButton", TEXT)
	for k in ["CheckBox", "CheckButton"]: t.set_stylebox("focus", k, ring)
	t.set_icon("checked", "CheckBox", _box_icon(true)); t.set_icon("unchecked", "CheckBox", _box_icon(false))
	t.set_stylebox("slider", "HSlider", flat(Color(TEXT, 0.18), CLEAR, 0, Vector2(0, 2))); t.set_stylebox("grabber_area", "HSlider", flat(AMBER, CLEAR, 0, Vector2(0, 2))); t.set_stylebox("grabber_area_highlight", "HSlider", flat(AMBER, CLEAR, 0, Vector2(0, 2)))
	var thumb := flat(Color(TEXT, 0.25), CLEAR, 0, Vector2(3, 3), 3); t.set_stylebox("scroll", "VScrollBar", flat(CLEAR, CLEAR, 0, Vector2(3, 0))); t.set_stylebox("grabber", "VScrollBar", thumb); t.set_stylebox("grabber_highlight", "VScrollBar", thumb); t.set_stylebox("grabber_pressed", "VScrollBar", thumb)
	theme = t; return t

static func _box_icon(on: bool) -> Texture2D:
	var i := Image.new(); var k := DisplayServer.screen_get_scale(); i.load_svg_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"><rect x="1" y="1" width="16" height="16" rx="3" fill="%s" stroke="%s" stroke-width="1.5"/>%s</svg>' % (["#e9b44c", "#e9b44c", '<path d="M4.6 9.4l3 3 5.8-6.4" fill="none" stroke="#1b1608" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'] if on else ["#1d2018", "#8d8a7b", ""]), k); var t := ImageTexture.create_from_image(i); t.set_size_override(Vector2i(18, 18)); return t

static func add(to: Node, kids: Array) -> Node:
	for k: Variant in kids:
		if k is Node: to.add_child(k)
	return to
static func col(gap: float, kids: Array = []) -> VBoxContainer: var b := VBoxContainer.new(); b.add_theme_constant_override("separation", int(gap)); add(b, kids); return b
static func row(gap: float, kids: Array = []) -> HBoxContainer: var b := HBoxContainer.new(); b.add_theme_constant_override("separation", int(gap)); add(b, kids); return b
static func flow(gap: float, kids: Array = []) -> HFlowContainer: var b := HFlowContainer.new(); b.add_theme_constant_override("h_separation", int(gap)); b.add_theme_constant_override("v_separation", int(gap)); add(b, kids); return b
static func grid(n: int, h: float, v: float, kids: Array = []) -> GridContainer: var b := GridContainer.new(); b.columns = n; b.add_theme_constant_override("h_separation", int(h)); b.add_theme_constant_override("v_separation", int(v)); add(b, kids); return b
static func grow(c: Control, much := 1.0) -> Control: c.size_flags_horizontal = Control.SIZE_EXPAND_FILL; c.size_flags_stretch_ratio = much; return c
static func tall(c: Control) -> Control: c.size_flags_vertical = Control.SIZE_EXPAND_FILL; return c
static func mid(c: Control) -> Control: c.size_flags_vertical = Control.SIZE_SHRINK_CENTER; return c
static func box(style: StyleBox, kid: Control = null) -> PanelContainer:
	var p := PanelContainer.new(); p.add_theme_stylebox_override("panel", style)
	if kid: p.add_child(kid)
	return p
static func pad(kid: Control, l: float, t: float, r: float, b: float) -> MarginContainer:
	var m := MarginContainer.new(); m.add_theme_constant_override("margin_left", int(l)); m.add_theme_constant_override("margin_top", int(t)); m.add_theme_constant_override("margin_right", int(r)); m.add_theme_constant_override("margin_bottom", int(b)); m.add_child(kid); return m
static func scroll(kid: Control) -> ScrollContainer: var s := ScrollContainer.new(); s.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; s.follow_focus = true; grow(kid); s.add_child(kid); return s
static func words(t: String, size := 15, c := TEXT, wrap := true) -> Label:
	var l := Label.new(); l.text = t; l.add_theme_color_override("font_color", c); l.add_theme_font_size_override("font_size", size); l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if wrap: l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; grow(l)
	return l
static func plain(t: String, size := 15, c := TEXT) -> Label: return words(t, size, c, false)
static func bold(t: String, size := 15, c := TEXT) -> Label: var l := plain(t, size, c); l.add_theme_font_override("font", strong); return l
## Narrow capitals and names. On the desktop the letters sit high in their line, so the line is let down a little.
static func big(t: String, size: int, c := TEXT) -> Label:
	var l := plain(t, size, c); var v := FontVariation.new(); v.base_font = cond; var low := 0.0 if Store.web() else 1.0; v.spacing_top = roundi(size * 0.09 * low); v.spacing_bottom = -roundi(size * 0.13 * low); l.add_theme_font_override("font", v); return l
static func button(t: String, go: Callable, kind := "") -> Button:
	var b := Button.new(); b.text = t; b.pressed.connect(go); b.custom_minimum_size.y = 40; b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	if kind: b.theme_type_variation = kind
	return b
static func line(c := LINE) -> ColorRect: var r := ColorRect.new(); r.color = c; r.custom_minimum_size.y = 1; r.mouse_filter = Control.MOUSE_FILTER_IGNORE; return r
static func space() -> Control: var c := Control.new(); c.mouse_filter = Control.MOUSE_FILTER_IGNORE; tall(c); grow(c); return c
static func meter(f: float) -> Control:
	var r := ColorRect.new(); r.color = Color(TEXT, 0.18); r.custom_minimum_size.y = 3; r.mouse_filter = Control.MOUSE_FILTER_IGNORE; r.size_flags_vertical = Control.SIZE_SHRINK_CENTER; grow(r); var i := ColorRect.new(); i.color = AMBER; i.anchor_right = clampf(f, 0, 1); i.anchor_bottom = 1; i.mouse_filter = Control.MOUSE_FILTER_IGNORE; r.add_child(i); return r
static func icon(name: String, size: float, c := TEXT) -> TextureRect:
	var r := TextureRect.new(); r.texture = picture(name, size); r.custom_minimum_size = Vector2(size, size); r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED; r.modulate = c; r.mouse_filter = Control.MOUSE_FILTER_IGNORE; r.size_flags_vertical = Control.SIZE_SHRINK_CENTER; r.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; return r
## Drawn afresh for every size, so its lines stay sharp
static func picture(name: String, size: float) -> Texture2D:
	var px := ceili(size * DisplayServer.screen_get_scale()); var key := "%s %d" % [name, px]
	if not _drawn.has(key): var i := Image.new(); i.load_svg_from_string(String(icons.get(name, icons.get("drone", ""))).replace("currentColor", "#ffffff").replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" '), px / 24.0); _drawn[key] = ImageTexture.create_from_image(i)
	return _drawn[key]
## A round badge with an icon in it
static func medal(m: Dictionary, on: bool, size := 28.0) -> Control:
	var c: Color = MEDAL.get(m.id, AMBER); var s := flat(c if on else CLEAR, c if on else Color(TEXT, 0.32), 1.5, Vector2.ONE * size * 0.18, int(size)); s.corner_detail = 16; var b := box(s, icon(m.icon if icons.has(m.icon) else "star", size * 0.6, ON if on else Color(TEXT, 0.6))); b.custom_minimum_size = Vector2(size, size); b.size_flags_vertical = Control.SIZE_SHRINK_CENTER; b.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; b.mouse_filter = Control.MOUSE_FILTER_IGNORE; return b
## A number, or a tick once it is done, in a ring
static func number(n: int, done: bool, c := DIM, size := 26.0) -> Control:
	if done: c = GREEN
	var s := flat(CLEAR, c, 1.5, Vector2.ZERO, int(size)); var i: Control = icon("done", size * 0.62, c) if done else big(str(n), 16, TEXT if c == DIM else c)
	if i is Label: i.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; i.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var b := box(s, i); b.custom_minimum_size = Vector2(size, size); b.size_flags_vertical = Control.SIZE_SHRINK_CENTER; b.mouse_filter = Control.MOUSE_FILTER_IGNORE; return b
static func clear(n: Node) -> void:
	for c in n.get_children(): n.remove_child(c); c.queue_free()
