class_name Paper
extends Control
## The paper map behind the missions: a finished sheet, and on it the front, names, pins and routes. Moves smoothly from one view to the next.
const OURS := Color8(159, 196, 138); const THEIRS := Color8(255, 122, 92); const PALE := Color("ece7d8")
var d: Dictionary # data/menu.json
var view := {} # x, z, k as shown now
var goal := {}
var from := {}
var sheets: Array = [] # names, first at the bottom
var war := true
var front := 0.0 # how far the campaign has come, as drawn
var was := 0.0
var level := 0.0
var glow := 0.0
var t := -1.0
var hold := 0.0
var pins: Array = [] # {node, p: Vector2 in metres, done, held}
var route := false # the campaign's line from pin to pin
var pad := Vector2.INF # where the picked one takes off
var pads: Array = []
var picked := -1
var names := false # of the places, on the whole region
var pockets := false
var settled := Callable() # told once the front has moved
var _at: Array = []

func _init() -> void: clip_contents = true; mouse_filter = MOUSE_FILTER_PASS; resized.connect(func() -> void: if goal.has("pts"): _aim(false))
static var _kept := {} # drawing one does not keep it
static func sheet(n: String) -> Texture2D:
	if not _kept.has(n): _kept[n] = load("res://data/menu/%s.jpg" % n)
	return _kept[n]
## Fit places into the map, `edge` pixels clear of its sides
static func frame(pts: Array, w: float, h: float, edge: float, least := 620.0) -> Dictionary:
	var a := Vector2(1e9, 1e9); var b := -a
	for p: Array in pts: a = a.min(Vector2(p[0], p[1])); b = b.max(Vector2(p[0], p[1]))
	return {"x": (a.x + b.x) / 2, "z": (a.y + b.y) / 2, "k": minf(minf((w - edge * 2) / maxf(1, b.x - a.x), (h - edge * 2) / maxf(1, b.y - a.y)), minf(w, h) / least)}
## Go to where all of pts can be seen
func look(pts: Array, whole: bool, smooth: bool) -> void: goal = {"pts": pts, "whole": whole}; _aim(smooth and view.size() > 0)
func _aim(smooth: bool) -> void:
	if size.x < 40: return
	var v := frame(goal.pts, size.x, size.y, 6.0, 1.0) if goal.whole else frame(goal.pts, size.x, size.y, minf(70, size.x * 0.14)); v.merge({"pts": goal.pts, "whole": goal.whole}); goal = v; hold = 1.9 if level > front + 1e-6 and war else 0.0; was = front
	if not smooth and hold == 0.0: view = goal.duplicate(); t = -1.0; front = level; _place(); return
	from = view.duplicate() if view and smooth else goal.duplicate(); view = from.duplicate(); t = 0.0; _place()
static func ease_(x: float) -> float: return 4 * x * x * x if x < 0.5 else 1 - pow(2 - 2 * x, 3) / 2
func _process(dt: float) -> void:
	if t < 0: return
	t += dt; var p := ease_(clampf((t - hold) / 0.75, 0, 1))
	if hold: var q := clampf((t - 0.35) / 1.0, 0, 1); front = was + (level - was) * ease_(q); glow = maxf(0, minf(1, q * 3) if q < 1 else 1 - (t - 1.35) / 0.55)
	var k: float = from.k * pow(goal.k / from.k, p); var s: float = p if absf(goal.k - from.k) < 1e-4 * from.k else (1 / from.k - 1 / k) / (1 / from.k - 1 / goal.k)
	view = {"x": lerpf(from.x, goal.x, s), "z": lerpf(from.z, goal.z, s), "k": k}
	if t >= hold + 0.75:
		t = -1.0; view = {"x": goal.x, "z": goal.z, "k": goal.k}; front = level; glow = 0.0
		if settled.is_valid(): settled.call()
	_place()
func at(p: Vector2) -> Vector2: return Vector2((p.x - view.x) * view.k, (p.y - view.z) * view.k) + size / 2
## Push pins apart until none touch, keeping them on the map
static func spread(pts: Array, w: float, h: float, gap: float, edge: float) -> Array:
	var o := pts.duplicate()
	for n in 200:
		var moved := false
		for i in o.size():
			for j in range(i + 1, o.size()):
				var v: Vector2 = o[j] - o[i]; var l := v.length()
				if l >= gap - 0.01: continue
				if l < 0.01: v = Vector2(cos(j * 2.4), sin(j * 2.4)); l = 1.0
				var s := (gap - minf(l, gap)) / 2 / l + 0.001; o[i] -= v * s; o[j] += v * s; moved = true
		for i in o.size(): o[i] = o[i].clamp(Vector2(edge, edge), Vector2(w - edge, h - edge))
		if not moved: break
	return o
func _place() -> void:
	if view.is_empty(): return
	_at = spread(pins.map(func(q: Dictionary) -> Vector2: return at(q.p)), size.x, size.y, 44.0 if goal.whole else 42.0, 26.0 if goal.whole else 30.0)
	for i in pins.size(): pins[i].node.position = _at[i] - Vector2(17, 17)
	queue_redraw()
func front_at(l: float) -> PackedVector2Array:
	var L: Array = d.levels; l = clampf(l, 0, L.size() - 1); var i := mini(L.size() - 2, int(l)); var f := l - i; var p := PackedVector2Array()
	for j in L[i].size(): p.append(at(Vector2(L[i][j][0], lerpf(L[i][j][1], L[i + 1][j][1], f))))
	return _curve(p)
static func _curve(p: PackedVector2Array) -> PackedVector2Array:
	var o := PackedVector2Array([p[0]]); var arm := func(v: Vector2, most: float) -> Vector2: var l := v.length() / 6; return v / 6 * (most / l if l > most else 1.0)
	for i in range(1, p.size()):
		var a := p[maxi(0, i - 2)]; var b := p[i - 1]; var q := p[i]; var c := p[mini(p.size() - 1, i + 1)]; var most := b.distance_to(q) / 3; var m := b + (arm.call(q - a, most) as Vector2); var n := q - (arm.call(c - b, most) as Vector2)
		for s in range(1, 17): o.append(b.bezier_interpolate(m, n, q, s / 16.0))
	return o
func front_z(x: float) -> float: # at the level shown
	var L: Array = d.levels; var l := clampf(front, 0, L.size() - 1); var i := mini(L.size() - 2, int(l)); var f := l - i; var pz := 0.0
	for j in L[i].size():
		var z := lerpf(L[i][j][1], L[i + 1][j][1], f)
		if x <= L[i][j][0]: return z if j == 0 else lerpf(pz, z, maxf(0, (x - L[i][j - 1][0]) / (L[i][j][0] - L[i][j - 1][0])))
		pz = z
	return pz
func _side(p: PackedVector2Array, up: bool) -> PackedVector2Array:
	var o := p.duplicate(); var y := -40.0 if up else size.y + 40.0
	for q in p: y = minf(y, q.y - 40) if up else maxf(y, q.y + 40)
	o.append(Vector2(p[-1].x, y)); o.append(Vector2(p[0].x, y)); return o
func _draw() -> void:
	if view.is_empty() or size.x < 40: return
	draw_rect(Rect2(Vector2.ZERO, size), Color("282c20"))
	for n: String in sheets:
		if n not in d.sheets: continue
		var s: Dictionary = d.sheets[n]; var r := Rect2(at(Vector2(s.x - s.w / 2, s.z - s.h / 2)), Vector2(s.w, s.h) * view.k)
		if r.intersects(Rect2(Vector2.ZERO, size)): draw_texture_rect(sheet(n), r, false)
	if war: _front()
	if names:
		var f := Kit.cond
		for p: Dictionary in d.places: var q := at(Vector2(p.x, p.z)) + Vector2(0, 640 * view.k + 14 if p.id == "kesten" else maxf(30, 170 * view.k + 14)); var w := f.get_string_size(p.name, HORIZONTAL_ALIGNMENT_LEFT, -1, 18).x; draw_string_outline(f, q + Vector2(-w / 2, 7), p.name, HORIZONTAL_ALIGNMENT_LEFT, -1, 18, 4, Color8(16, 18, 13, 217)); draw_string(f, q + Vector2(-w / 2, 7), p.name, HORIZONTAL_ALIGNMENT_LEFT, -1, 18, PALE)
	for p: Vector2 in pads:
		var q := at(p); draw_circle(q, 10.5, Color8(16, 18, 13, 217), true, -1, true); draw_circle(q, 9, PALE, true, -1, true)
		for l in [[-3, -4.5, -3, 4.5], [3, -4.5, 3, 4.5], [-3, 0, 3, 0]]: draw_line(q + Vector2(l[0], l[1]), q + Vector2(l[2], l[3]), Color("1b1e15"), 2, true)
	if goal.get("whole", false): return
	for i in pins.size():
		if pockets and not pins[i].done and pins[i].p.y > front_z(pins[i].p.x): var c := at(pins[i].p); var r := maxf(24, 105 * view.k); draw_circle(c, r, Color8(128, 38, 24, 107), true, -1, true); draw_arc(c, r, 0, TAU, 64, Color(THEIRS, 0.75), 1.6, true)
	for i in pins.size():
		var a := at(pins[i].p)
		if a.distance_to(_at[i]) > 8: draw_line(_at[i], a, Color(PALE, 0.75), 1.4, true); draw_circle(a, 2.6, PALE, true, -1, true)
	if route:
		for i in range(1, pins.size()):
			var a: Vector2 = _at[i - 1]; var b: Vector2 = _at[i]; var both: bool = pins[i - 1].done; var v := (b - a).normalized() * 20
			if a.distance_to(b) < 44: continue
			for s in [[Color8(16, 18, 13, 178), 4.5], [Color(PALE, 0.9 if both else 0.45), 1.8]]:
				if both: draw_line(a + v, b - v, s[0], s[1], true)
				else: draw_dashed_line(a + v, b - v, s[0], s[1], 5, true, true)
	if picked >= 0 and picked < _at.size() and pad != Vector2.INF:
		var a := at(pad); var b: Vector2 = _at[picked]; var v := (b - a).normalized()
		if a.distance_to(b) > 50: draw_dashed_line(a + v * 14, b - v * 21, Kit.AMBER, 2, 7, true, true)
func _front() -> void:
	var p := front_at(front); var up := _side(p, true); draw_colored_polygon(up, Color8(128, 44, 28, 48)); var x := -size.y
	while x < size.x:
		for l in Geometry2D.intersect_polyline_with_polygon(PackedVector2Array([Vector2(x, size.y), Vector2(x + size.y, 0)]), up): draw_polyline(l, Color(THEIRS, 0.12), 1.5, true)
		x += 11
	draw_colored_polygon(_side(p, false), Color(OURS, 0.09))
	if glow > 0.01 and was < front:
		for q in Geometry2D.intersect_polygons(_side(p, false), _side(front_at(was), true)): draw_colored_polygon(q, Color(OURS, 0.42 * glow))
	for s in [[Color8(14, 16, 11, 217), 7.0, 0.0], [THEIRS, 2.0, -1.6], [OURS, 2.6, 1.6]]: draw_set_transform(Vector2(0, s[2])); draw_polyline(p, s[0], s[1], true)
	draw_set_transform(Vector2.ZERO)
