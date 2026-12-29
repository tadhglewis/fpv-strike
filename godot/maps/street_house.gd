class_name StreetHouse
## One house of a street in Kesten, put together from shared models and from walls, cornices and roofs cut to measure. Lengths in metres; x along the front, z towards the street, the middle of the front at 0.
const SLOT := {"wood": 3.6, "steel": 3.6, "fold": 3.6, "door": 1.75, "entry": 1.9, "gate": 3.3, "window": 1.75, "wide": 3.0, "blank": 1.0} # what the ground floor is divided into, and how wide each is
const WIN := {"win-old": [1.08, 1.9, 0.17], "win-old-open": [1.08, 1.9, 0.17], "win-bars": [1.0, 1.5, 0.13], "win-one": [1.1, 1.55, 0.15], "win-one-tilt": [1.1, 1.55, 0.15], "win-two": [1.7, 1.55, 0.15], "win-door": [1.1, 2.35, 0.16], "win-wide": [2.5, 2.35, 0.24]} # the opening each window is made for, and how deep its glass lies
const LAX := {"win-old": "win-old-open", "win-one": "win-one-tilt"}
const ROOMS := ["room-a", "room-b", "room-c", "room-d"]
const CLOTH := [0xe6e2d6, 0xd9d2c0, 0xb9b3a4, 0xc8c9c4, 0xa9846a]
const BLOOM := [0xb23a35, 0xc4516a, 0xd8d3c6, 0xc98a3a]
const CORNICE := [[[0.0, 0.3], [0.05, 0.32], [0.05, 0.5]], [[0.0, -0.35], [0.08, -0.3], [0.08, -0.16], [0.2, -0.1], [0.3, -0.02], [0.35, 0.06], [0.35, 0.12]], [[0.0, -0.6], [0.05, -0.56], [0.05, -0.38], [0.1, -0.36], [0.1, -0.24], [0.24, -0.18], [0.36, -0.06], [0.42, 0.02], [0.42, 0.1]], [[0.0, -0.62], [0.05, -0.58], [0.05, -0.38], [0.1, -0.3], [0.1, -0.2], [0.42, -0.16], [0.46, -0.06], [0.55, 0.02], [0.55, 0.12]]]
const FAR := {"render": 15, "brick": 16, "stone": 17} # walls only ever seen from far: their windows are drawn by the shader

## A flat wall: the foot of its left end, the way it looks, its openings [left, right, bottom, top], perhaps a gable
class Face:
	var x: float; var z: float; var yaw: float; var w: float; var y0 := 0.0; var h: float; var holes := []; var surf: String; var col: int; var rise := 0.0; var run := 0.0; var side: int; var c: float; var s: float
	func _init(px: float, pz: float, a: float, wide := 0.0) -> void: x = px; z = pz; yaw = a; w = wide; c = cos(a); s = sin(a)
	func at(u: float, y: float, n := 0.0) -> Vector3: return Vector3(x + u * c + n * s, y, z - u * s + n * c)
	func dir(u: float, y: float, n: float) -> Vector3: return Vector3(u * c + n * s, y, -u * s + n * c)
## One model: where it stands, turned by yaw and tipped by tip, its size and two colours. out: how much further out where the glass is solid
class Put:
	var id: String; var x: float; var y: float; var z: float; var yaw: float; var tip := 0.0; var s := Vector3.ONE; var a: int; var b: int; var piece: int; var out := 0.0
	func place() -> Transform3D: var B := Basis(Vector3.UP, yaw) * Basis(Vector3.RIGHT, tip - PI / 2 if tip else 0.0); return Transform3D(Basis(B.x * s.x, B.y * s.y, B.z * s.z), Vector3(x, y, z))

var f: Dictionary; var w: float; var d: float; var eave: float; var top: float; var out: float; var fl: PackedFloat64Array; var no: int
var faces: Array[Face] = []; var puts: Array[Put] = []; var signs := [] # [text, number, x, y, z, yaw, width, height, colour]
var _r: Rand.Rng; var _T: float

## Heights of the eaves and of the highest point of the roof
static func heights(q: Dictionary, deep: float) -> Array:
	var e := 0.0
	for h: float in q.floors: e += h
	return [e, e + 0.15 + ((deep / 2 + 0.1) * tan(q.get("pitch", 42.0) * PI / 180) if q.roof == "tile" else 2.9 if q.roof == "mansard" else 0.5)]
static func _half(x: float) -> int: return floori(x + 0.5)

## ends: which of its left and right sides stand open: 0 no, 1 yes, 2 it is a front as well
func _init(q: Dictionary) -> void:
	f = q.front; w = q.w; d = q.d; no = int(q.get("no", 0)); fl = PackedFloat64Array(f.floors); var h := heights(f, d); eave = h[0]; top = h[1]; out = [0.12, 0.35, 0.42, 0.55][int(f.cornice)]; _T = tan(f.get("pitch", 42.0) * PI / 180); _r = Rand.Rng.new(int(q.seed) * 131 + 7)
	var F := _face(-w / 2, 0, 0, w, 0); var B := _face(w / 2, -d, PI, w, 1); _ground(F, f.ground); _upper(F, int(f.axes), true); var y := 0.0; var n := maxi(1, _half(w / 3.4))
	for k in fl.size():
		for i in n: _window(B, "win-bars", (i + 0.5) * w / n, y + 0.95, 1.02, 1.42, "sur-sill", k, true)
		y += fl[k]
	for e in 2: _end(e, int(q.ends[e]))
	if f.roof == "flat": F.h = eave + 0.5; B.h = F.h
	_trim(F); _on_roof(F, B)
	if f.has("tower"): _tower()
	if f.get("scaffold", false): _scaffold(F)
func _face(x: float, z: float, yaw: float, wide: float, side: int) -> Face: var F := Face.new(x, z, yaw, wide); F.h = eave; F.side = side; F.surf = f.wall if side == 0 else "render"; F.col = int(f.col) if f.wall == "render" or side == 0 else 0xb9ae9c; faces.append(F); return F
## Which piece of the house something belongs to: 1 to 4 the roof, then eight to a storey. The same as in tools/build-houses.py.
func _piece(y: float, side: int, half: bool) -> int:
	var k := 0; var h := fl[0]
	while k < fl.size() - 1 and y >= h: k += 1; h += fl[k]
	return 5 + mini(k, 4) * 8 + side * 2 + int(half)
func _put(F: Face, id: String, u: float, y: float, n := 0.0, s := Vector3.ONE, a := -1, b := -1, piece := -1, tip := 0.0) -> Put:
	var p := Put.new(); var q := [F.x + u * F.c + n * F.s, F.z - u * F.s + n * F.c]; p.id = id; p.x = q[0]; p.y = y; p.z = q[1]; p.yaw = F.yaw; p.s = s; p.a = a if a >= 0 else int(f.frame); p.b = b if b >= 0 else int(f.trim); p.piece = piece if piece >= 0 else _piece(y + 0.5, F.side, u > F.w / 2); p.tip = tip; puts.append(p); return p
func _sign(F: Face, text: String, number: int, u: float, y: float, n: float, wide: float, high: float, ink: int) -> void: signs.append([text, number, F.x + u * F.c + n * F.s, y, F.z - u * F.s + n * F.c, F.yaw, wide, high, ink])
## A window with its frame, what is behind it, and what people have put out
func _window(F: Face, id: String, u: float, y: float, ww: float, hh: float, sur: String, k: int, plain := false) -> void:
	var kind: String = LAX[id] if LAX.has(id) and _r.next() < 0.13 else id; var o: Array = WIN[id]; var size := Vector3(ww / 1.08, hh / 1.9, 1); F.holes.append([u - ww / 2, u + ww / 2, y, y + hh])
	_put(F, kind, u, y, 0, Vector3(ww / o[0], hh / o[1], 1), -1, F.col if F.surf == "render" else -1); _put(F, ROOMS[floori(_r.next() * 4)], u, y, 0.26 - o[2] - 0.09, size)
	if sur != "": _put(F, sur, u, y, 0, size, -1, 0x7a5a4e if sur == "sur-brick" else -1)
	if _r.next() < 0.36: var drop: float = [0.22, 0.35, 0.5, 0.75, 0.95][floori(_r.next() * 5)] * hh * (0.95 if id == "win-old" else 1.0); _put(F, "blind", u, y + hh - 0.05, -o[2] - 0.06, Vector3(ww - 0.12, drop, 1), CLOTH[floori(_r.next() * 5)]).out = 0.056
	if plain: return
	if f.has("shutters"): _put(F, "shutter", u, y, 0, Vector3(ww, hh / 1.5, 1), int(f.shutters))
	if k > 0 and _r.next() < f.get("flowers", 0.0): _put(F, "flowers", u, y - 0.02, 0.03, Vector3(ww / 1.08, 1, 1), BLOOM[floori(_r.next() * 4)])
## The upper storeys of a street front
func _upper(F: Face, axes: int, main: bool) -> void:
	var y := fl[0]; var pitch := F.w / axes; var tower: float = f.get("tower", 0.0); var modern: bool = f.get("modern", false); var wide: bool = f.win == "win-wide"
	for k in range(1, fl.size()):
		var fh := fl[k]; var sur: String = f.sur[mini(k - 1, f.sur.size() - 1)] if f.sur.size() else ""
		for i in axes:
			var u := (i + 0.5) * pitch
			if tower and (absf(u - (w - 0.75 if tower > 0 else 0.75)) < 2.1 if main else tower < 0 and u > d - 2.7 if F.side == 2 else F.side == 3 and tower > 0 and u < 2.7): continue
			var bal: bool = main and f.get("balconies", []).any(func(q: Array) -> bool: return int(q[0]) == k and int(q[1]) == i); var tall: bool = bal or f.get("tall", []).any(func(q: float) -> bool: return int(q) == k); var id: String = "win-door" if tall and not wide else f.win; var o: Array = WIN[id]
			var ww := minf(minf(o[0] * 1.15, pitch * (0.8 if modern else 0.58)), maxf(o[0] * 0.88, pitch * 0.4)); var hh := minf(o[1], fh - 0.5) if tall or wide else minf(o[1] * 1.12, fh - 1.22); var sill := 0.06 if tall or wide else minf(0.9, fh - hh - 0.4)
			_window(F, id, u, y + sill, ww, hh, sur, k)
			if bal: _put(F, "balcony-new" if modern else "balcony-iron", u, y + 0.02, 0, Vector3(minf(1, pitch * 0.92 / 2.8) if modern else 1.0, 1, 1))
		y += fh
## The ground floor, slot by slot, the spare width shared out between them
func _ground(F: Face, slots: Array) -> void:
	var want := 0.0; var h := fl[0]; var u := 0.0; var shop := 0; var modern: bool = f.get("modern", false)
	for s: String in slots: want += SLOT[s]
	var k := minf(1.18, F.w / want); var gap := (F.w - want * k) / slots.size()
	for s: String in slots:
		var sw: float = SLOT[s] * k; var c := u + (sw + gap) / 2; u += sw + gap
		match s:
			"wood", "steel", "fold":
				var sx := (sw - 0.16) / 3.6; var sy := minf(1.12, (h - 0.35) / 3.4); var size := Vector3(sx, sy, 1); var names: Array = f.get("names", []); var text: String = names[shop] if shop < names.size() else ""; shop += 1
				F.holes.append([c - 1.8 * sx, c + 1.8 * sx, 0.0, (2.66 if s == "fold" else 3.0 if s == "wood" else 3.35) * sy]); _put(F, "shop-" + s, c, 0, 0, size, int(f.wood), F.col); _put(F, "shop-in-cafe" if s == "fold" else "shop-in-goods", c, 0, 0, size)
				if text != "": _sign(F, text, 0, c, 2.93 * sy, -0.1 if s == "steel" else 0.065 if s == "fold" else 0.085, 3.1 * sx, 0.4, 0xf2efe6 if s == "steel" else 0x2b2e2c if int(f.wood) == 0xd9d2c0 else 0xe9dcb6)
				if f.has("awning") and s != "steel": _put(F, "awning", c, 2.62 * sy, 0.16, Vector3(sx, 1, 1), int(f.awning))
			"door", "entry":
				var old := s == "door"; var ww := 1.3 if old else 1.5; F.holes.append([c - ww / 2, c + ww / 2, 0.0, 2.95 if old else 2.6]); _put(F, "door-old" if old else "door-new", c, 0, 0, Vector3.ONE, int(f.wood))
				if old: _put(F, "plate", c + 1, 1.5)
				if no: _sign(F, "", no, c - 1.02, 2.15, 0.02, 0.26, 0.26, 0xffffff)
				if old: _put(F, "lantern", c - 1.02, 2.5)
			"gate":
				F.holes.append([c - 1.35, c + 1.35, 0.0, 3.25]); _put(F, "gate", c, 0, 0, Vector3.ONE, int(f.wood))
				if no: _sign(F, "", no, c - 1.78, 2.15, 0.02, 0.26, 0.26, 0xffffff)
			"window":
				var id := "win-one" if modern else "win-old" if f.win == "win-old" else "win-bars"; var sur: String = f.sur[0] if f.sur.size() else ""; _window(F, id, c, 1.05, 1.12, minf(h - 1.75, 2.0 if id == "win-old" else 1.6), "" if modern else "sur-flat" if sur == "sur-ped" else sur, 0, true)
				if _r.next() < 0.6: _put(F, "grille", c, 0.12, 0.02)
			"wide": _window(F, "win-wide", c, 0.5, 2.5 * k, h - 1.3, "", 0, true)
## The wall between a house and the next, or its end when there is none
func _end(e: int, kind: int) -> void:
	var S := _face(w / 2, 0, PI / 2, d, 3) if e else _face(-w / 2, -d, -PI / 2, d, 2); var y := fl[0]
	if f.roof == "tile": S.rise = (d / 2 + 0.1) * _T; S.run = d / 2
	S.h = eave + (0.15 if f.roof == "tile" else 0.0 if f.roof == "mansard" else 0.5) # the end wall of a mansard roof stands on this one: were they to overlap, they would flicker
	if kind == 2:
		S.surf = f.wall; S.col = int(f.col); var n := maxi(2, _half(d / 3.1)); var shops: Array = f.ground.filter(func(s: String) -> bool: return s in ["wood", "fold", "steel"]); var row := []; row.resize(n); row.fill("window")
		_ground(S, [shops[0], "window", "window"] if shops.size() and d > 9 else row); _upper(S, n, false)
		if f.roof == "tile": _window(S, "win-bars", d / 2, eave + 0.75, 0.95, 1.35, "sur-sill", 9, true)
	elif kind == 1:
		for k in range(1, fl.size()):
			for q: float in [0.3, 0.7] if d > 9 else [0.5]:
				if _r.next() < 0.62: _window(S, "win-bars", d * q, y + 0.95, 0.95, 1.35, "sur-sill", k, true)
			y += fl[k]
## Corner stones and what holds the cornice up
func _trim(F: Face) -> void:
	if f.get("quoins", false):
		var y := fl[0] + 0.35; var i := 0
		while y < eave - 0.75:
			for e in 2: _put(F, "quoin-long" if i % 2 else "quoin-short", w - (0.5 if i % 2 else 0.34) if e else 0.0, y)
			y += 0.39; i += 1
	if int(f.cornice) == 3:
		var u := 0.25
		while u < w - 0.1: _put(F, "modillion", u, eave - 0.24); u += 0.46
	if int(f.cornice) == 2:
		var n := floori(w)
		for i in n: _put(F, "dentil", i * w / n, eave - 0.32, 0, Vector3(w / n, 1, 1))
## How far an old roof has sunk between its walls: x along it, v up the slope
static func settle(x: float, wide: float, v: float) -> float: return -(0.06 * sin(PI * clampf(x / wide, 0, 1)) + 0.022 * _wavy(x * 0.9, v * 0.8)) * minf(1, v / 1.6)
static func _wavy(x: float, y: float) -> float: return (sin(x * 1.7 + 1.3 * sin(y * 0.9)) + sin(y * 1.3 + 2.1 * sin(x * 0.7)) + sin((x + y) * 2.9)) / 3
func _on_roof(R: Face, B: Face) -> void:
	var up := func(v: float) -> float: return eave + 0.15 + (v + 0.1) * _T
	if f.roof == "tile":
		var n := int(f.get("nd", 0)); var id: String = f.get("dormers", "dormer-gable"); var tile := int(f.get("tile", 0)); var a := atan(_T); var wide := w - 0.56; var rows := maxi(1, _half(wide / 1.2)); var m := maxi(1, _half((w - 0.5) / 1.14))
		for i in n: var u := (i + 0.5) * w / n; _put(R, id, u, up.call(0.9), -0.9, Vector3.ONE, -1, 0x5f6668 if id == "dormer-flat" else 0xd5d0c3, 1 + int(u > w / 2))
		for G: Face in [R, B]:
			for i in rows: _put(G, "eave", 0.28 + i * wide / rows, eave + 0.15, 0.1, Vector3(wide / rows / 1.2, 1, 1), tile, -1, (1 if G == R else 3) + int(i >= rows / 2.0), a)
		for i in m: _put(R, "ridge", 0.25 + i * (w - 0.5) / m, top + 0.03 + 1.2 * settle((i + 0.5) * (w - 0.5) / m, w - 0.5, 9), -d / 2, Vector3((w - 0.5) / m / 1.14, 1, 1), tile, -1, 1 + int(i >= m / 2.0))
		if n < 3:
			for i in 2:
				var u: float = w * ([0.5, 0.94][i] if n else [0.3, 0.72][i]); var v := d / 2 * 0.52
				if n != 1 and u < w - 0.8: _put(R, "skylight", u, up.call(v), -v, Vector3.ONE, -1, -1, 1 + int(u > w / 2), a)
		for i in 2: _put(B, "skylight", w * (0.3 + 0.4 * i), up.call(d * 0.2), -d * 0.2, Vector3.ONE, -1, -1, 3 + i, a)
		_put(R, "chimney" if w > 8 else "chimney-slim", 0.85, top, -d / 2 - 0.4, Vector3.ONE, -1, -1, 3)
		if _r.next() < 0.6: _put(R, "chimney-slim", w - 0.8, top, -d / 2 + 0.6, Vector3.ONE, -1, -1, 2)
		if _r.next() < 0.6: _put(R, "aerial", w * 0.55, top, -d / 2, Vector3.ONE, -1, -1, 2).yaw = _r.next() * 3
		if _r.next() < 0.5: _put(R, "dish", 1.2, top + 0.5, -d / 2 + 0.05, Vector3.ONE, -1, -1, 1)
	elif f.roof == "mansard":
		var n := int(f.get("nd", f.axes))
		for i in n: _put(R, f.get("dormers", "dormer-gable"), (i + 0.5) * w / n, eave + 0.5, -0.13, Vector3.ONE, -1, 0xc9c4b6, 1 + int(i >= n / 2.0))
		_put(R, "chimney", 0.8, top + 0.2, -d / 2, Vector3.ONE, -1, -1, 3); _put(R, "chimney", w - 0.8, top + 0.1, -d * 0.35, Vector3.ONE, -1, -1, 2)
	else: _put(R, "aerial", w * 0.8, eave + 1, -d * 0.6, Vector3.ONE, -1, -1, 3); _put(R, "chimney-slim", w * 0.2, eave + 0.9, -d * 0.7, Vector3.ONE, -1, -1, 3)
## A round tower on the corner, from the first floor up: eight narrow walls
const RAD := 1.55
func _tower() -> void:
	var side := 2 * RAD * tan(PI / 8); var t := float(f.tower); var cx := t * (w / 2 - 0.75)
	for i in 8:
		var a := i * PI / 4; var G := _face(cx + sin(a) * RAD - cos(a) * side / 2, -0.75 + cos(a) * RAD + sin(a) * side / 2, a, side, 0); G.y0 = fl[0] + 0.1; G.h = eave + 1.9; var y := fl[0]
		if cos(a - t * PI / 4) <= 0.3: continue
		for k in range(1, fl.size()): _window(G, "win-old", side / 2, y + 0.9, 0.78, minf(1.9, fl[k] - 1.25), "", k, true); y += fl[k]
func _scaffold(F: Face) -> void:
	var n := ceili(w / 2.5); var rows := ceili(eave / 2) - 1; var u0 := (w - n * 2.5) / 2
	for j in rows + 1:
		for i in n: _put(F, "scaffold", u0 + i * 2.5, j * 2 + 0.02, 0, Vector3.ONE, -1, -1, 0)
		_put(F, "scaffold-brace", u0 + ((j * 2) % n) * 2.5, j * 2, 0, Vector3.ONE, -1, -1, 0)
		if j < rows: _put(F, "ladder", u0 + 2.5 + (j % 2) * 0.4, j * 2 + 0.02, 0.12, Vector3.ONE, -1, -1, 0)

# ---- what is cut to measure

var S: HouseSkin; var near: bool; var worn: float
## Everything of the house in one mesh. close: its walls and roof as seen from a few metres, without the models, which are drawn by themselves; otherwise the light one, with lighter models in it.
func skin(close: bool, models: Dictionary) -> HouseSkin:
	S = HouseSkin.new(); near = close; worn = f.get("worn", 0.3)
	for F in faces: _wall(F)
	_fittings(); _roof()
	if f.has("tower"): _tower_ends()
	if not close:
		for p in puts:
			var r: Variant = models.get(p.id + "/2")
			if r == null: continue
			S.piece = p.piece; var deep := 0.27 if p.id == "blind" else 0.05 if p.id.begins_with("win") else 0.0; S.stamp(r, p.place() * Transform3D(Basis.IDENTITY, Vector3(0, 0, deep)), HouseSkin.rgb(p.a), HouseSkin.rgb(p.b))
	return S
func _piece_at(F: Face, u: float, y: float) -> int: return (3 if F.side == 1 else 1) if y > eave + 0.2 else _piece(y, F.side, u > F.w / 2)
func _foot() -> int: return int(f.foot) if f.has("foot") else int(f.trim) if int(f.cornice) == 3 and f.wall != "brick" else -1
## A moulding drawn along a wall; its outline is [out, up] from the bottom
func _course(P: Face, u0: float, u1: float, y: float, prof: Array, surf: String, col: Vector3, dirt := 0.2, ends := true) -> void:
	var N := PackedVector2Array(); var run := 0.0
	for i in prof.size() - 1: var dx: float = prof[i + 1][0] - prof[i][0]; var dy: float = prof[i + 1][1] - prof[i][1]; N.append(Vector2(dy, -dx).normalized())
	var soft := func(i: int, j: int) -> Vector3:
		var a := N[i]
		if j < 0 or j >= N.size() or not near or a.dot(N[j]) < 0.2: return P.dir(0, a.y, a.x)
		var m := (a + N[j]).normalized(); return P.dir(0, m.y, m.x)
	for i in N.size():
		var a: Array = prof[i]; var b: Array = prof[i + 1]; var l := CityMesh.hyp(b[0] - a[0], b[1] - a[1]); var A: Vector3 = soft.call(i, i - 1); var B: Vector3 = soft.call(i, i + 1); var under := 0.55 if N[i].y < -0.3 else 0.95
		S.poly([P.at(u0, y + a[1], a[0]), P.at(u1, y + a[1], a[0]), P.at(u1, y + b[1], b[0]), P.at(u0, y + b[1], b[0])], P.dir(0, N[i].y, N[i].x), surf, col, [u0, run, u1, run, u1, run + l, u0, run + l], [under, under, 0.95, 0.95], dirt * (0.5 + worn), [A, A, B, B]); run += l
	if not ends or not near: return
	for e in 2:
		var q := PackedVector3Array(); var uv := PackedFloat64Array()
		for p: Array in prof: q.append(P.at(u1 if e else u0, y + p[1], p[0])); uv.append(p[0]); uv.append(p[1])
		S.poly(q, P.dir(1 if e else -1, 0, 0), surf, col, uv, 0.8, dirt)
## A pipe or a cable; half: an open gutter
func _tube(a: Vector3, b: Vector3, r: float, col: Vector3, seg := 7, half := false) -> void:
	if not near: return
	var l := a.distance_to(b); var along := (b - a).normalized(); var x := along.cross(Vector3.UP if absf(along.y) < 0.9 else Vector3.BACK).normalized(); var y := x.cross(along); var ring := func(k: float) -> Vector3: var t := PI + PI * k / seg if half else TAU * k / seg; return x * cos(t) + y * sin(t)
	for k in seg:
		var m: Vector3 = ring.call(k); var n: Vector3 = ring.call(k + 1); var mid: Vector3 = ring.call(k + 0.5); var uv := PackedFloat64Array([0, 0, 0.05, 0, 0.05, l, 0, l]); S.poly([a + m * r, a + n * r, b + n * r, b + m * r], mid, "metal", col, uv, 0.85, 0.2, [m, n, n, m])
		if half: var q := r * 0.92; S.poly([a + m * q, a + n * q, b + n * q, b + m * q], -mid, "metal", col * 0.5, uv, 0.5, 0.6)
## Cut lines in order, with more of them where two lie further apart than step
static func _filled(s: Array, step: float) -> PackedFloat64Array:
	s.sort(); var o := PackedFloat64Array([s[0]])
	for x: float in s.slice(1):
		var l := o[-1]
		if x - l < 0.004: continue
		var k := ceili((x - l) / step)
		for i in range(1, k + 1): o.append(l + (x - l) * i / k)
	return o
## Cut a polygon by a*u + b*v <= c. A corner on the line itself stays as it is.
static func _clip(q: Array, a: float, b: float, c: float) -> Array:
	var o := []
	for i in q.size():
		var p: Array = q[i]; var n: Array = q[(i + 1) % q.size()]; var g: float = a * p[0] + b * p[1] - c; var e: float = a * n[0] + b * n[1] - c
		if g < 1e-7: o.append(p)
		if g < -1e-7 and e > 1e-7 or g > 1e-7 and e < -1e-7: var t := g / (g - e); o.append([p[0] + (n[0] - p[0]) * t, p[1] + (n[1] - p[1]) * t])
	return o
func _dirt(F: Face, holes: Array, u: float, y: float) -> float:
	var o := (0.0 if F.y0 else 0.6 * exp(-(y - F.y0) / 0.4)) + 0.32 * exp(-maxf(0, F.h - y) / 0.4)
	for q: Array in holes:
		if y <= q[2] and q[2] > 0.3 and u > q[0] - 0.15 and u < q[1] + 0.15: o += exp(-(q[2] - y) / 0.55) * 0.4
	return minf(1, (o + 0.05) * (0.35 + worn))
func _shaded(F: Face, y: float) -> float: return maxf(0.35, 1 - (0.0 if F.y0 else 0.26 * exp(-y)) - ((0.4 if int(f.cornice) else 0.15) * exp(-maxf(0, F.h - y) / 0.45) if F.side < 2 else 0.05))
func _wall(F: Face) -> void:
	var holes := F.holes if near else F.holes.filter(func(q: Array) -> bool: return q[2] < 0.1); var foot := _foot(); var split := fl[0] if foot >= 0 and F.side != 1 and F.y0 == 0 else 0.0; var plain := HouseSkin.rgb(F.col); var low := HouseSkin.rgb(foot if foot >= 0 else F.col, 0.86); var us := [0.0, F.w]; var vs := [F.y0, F.h + F.rise, F.h]
	if split: vs.append(split)
	for q: Array in holes: us.append(q[0]); us.append(q[1]); vs.append(q[2]); vs.append(q[3])
	if near:
		vs.append(F.y0 + 0.4); vs.append(F.h - 0.6)
		for q: Array in holes:
			if q[2] > 0.3: vs.append(q[2] - 0.45)
	if F.run: us.append(F.w / 2)
	if not F.y0:
		var y := 0.0
		for h in fl:
			y += h
			if y < F.h: vs.append(y)
	var step := 1.5 if near else 99.0; var U := _filled(us, step); var Y := _filled(vs, step); var T := F.rise / F.run if F.run else 0.0; var out_ := F.dir(0, 0, 1); var surf := "old" if F.surf == "render" and not f.get("modern", false) and worn > (0.12 if F.side else 0.8) else F.surf
	for i in U.size() - 1:
		for j in Y.size() - 1:
			var a := U[i]; var b := U[i + 1]; var c := Y[j]; var g := Y[j + 1]; var mu := (a + b) / 2; var mv := (c + g) / 2; var open := false
			for q: Array in holes:
				if q[0] < mu and mu < q[1] and q[2] < mv and mv < q[3]: open = true; break
			if open: continue
			var q := [[a, c], [b, c], [b, g], [a, g]]
			if F.run and g > F.h:
				q = _clip(_clip(q, -T, 1, F.h), T, 1, F.h + F.w * T)
				if q.size() < 3: continue
			var base := mv < split; S.piece = 0 if F.y0 else _piece_at(F, mu, mv); var p := PackedVector3Array(); var uv := PackedFloat64Array(); var ao := PackedFloat64Array(); var di := PackedFloat64Array()
			for e: Array in q: p.append(F.at(e[0], e[1])); uv.append(e[0]); uv.append(e[1]); ao.append(_shaded(F, e[1])); di.append(_dirt(F, holes, e[0], e[1]))
			S.poly(p, out_, "stone" if base else surf, low if base else plain, uv, ao, di)
	if split and near:
		var y := 0.95 # joints between the courses of stone
		while y < split - 0.2: _between(F, holes.filter(func(q: Array) -> bool: return q[2] < y and q[3] > y), 0.22, 0.1, func(u: float, a: float) -> void: S.poly([F.at(u, y, 0.008), F.at(a, y, 0.008), F.at(a, y + 0.022, 0.008), F.at(u, y + 0.022, 0.008)], out_, "stone", low * 0.38, [u, y, a, y, a, y + 0.02, u, y + 0.02], 0.7, 0.4)); y += 0.44
	if not F.y0 and near and F.side != 1: _between(F, F.holes.filter(func(q: Array) -> bool: return q[2] < 0.3), 0.2, 0.15, func(u: float, a: float) -> void: S.piece = _piece_at(F, (u + a) / 2, 0.3); _course(F, u, a, 0, [[0.05, 0.0], [0.05, 0.5], [0.0, 0.56]], "stone", HouseSkin.rgb(foot if foot >= 0 else 0x86827a, 0.8), 0.8))
## Along a wall from opening to opening
func _between(F: Face, holes: Array, room: float, least: float, job: Callable) -> void:
	var cuts := holes.map(func(q: Array) -> Array: return [q[0] - room, q[1] + room]); cuts.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0]); cuts.append([F.w, F.w]); var u := 0.0
	for q: Array in cuts:
		if q[0] - u > least: job.call(u, q[0])
		u = maxf(u, q[1])
## Cornice, bands, gutter and downpipe, cables
func _fittings() -> void:
	var A := Face.new(-w / 2, 0, 0, w); var B := Face.new(w / 2, -d, PI, w); var trim := HouseSkin.rgb(int(f.trim)); var c := int(f.cornice); S.piece = 1
	if c: var p: Array = CORNICE[c]; var e: Array = p[-1]; _course(A, 0, w, eave, p, "stone", trim, 0.2); S.poly([A.at(0, eave + e[1], e[0]), A.at(w, eave + e[1], e[0]), A.at(w, eave + 0.2, 0), A.at(0, eave + 0.2, 0)], Vector3(0, 1, 0.1), "metal", HouseSkin.rgb(0x7f8587), [0, 0, w, 0, w, 0.6, 0, 0.6], 0.8, 0.3)
	if f.get("bands", false) and near:
		_course(A, 0, w, fl[0], [[0.0, -0.16], [0.05, -0.12], [0.1, -0.04], [0.15, 0.02], [0.15, 0.08], [0.0, 0.13]], "stone", trim, 0.25)
		if fl.size() > 3: _course(A, 0, w, eave - fl[-1], [[0.0, -0.1], [0.06, -0.06], [0.08, 0.02], [0.0, 0.08]], "stone", trim, 0.25)
	_course(B, 0, w, eave, CORNICE[1].map(func(q: Array) -> Array: return [q[0] * 0.7, q[1] * 0.6]), "render", HouseSkin.rgb(int(f.col), 0.9))
	if c: var grey := HouseSkin.rgb(0x858b8c); var g := out + 0.07; var u := w - 0.17; _tube(A.at(0.02, eave + 0.13, g), A.at(w - 0.02, eave + 0.13, g), 0.075, grey, 8, true); S.piece = 0; _tube(A.at(u, eave + 0.08, g), A.at(u, eave - 0.5, g), 0.045, grey); _tube(A.at(u, eave - 0.48, g), A.at(u, eave - 0.95, 0.16), 0.045, grey); _tube(A.at(u, eave - 0.93, 0.16), A.at(u, 0.05, 0.16), 0.045, grey)
	if near and f.wall != "stone": var y := fl[0] + 0.24; var black := HouseSkin.rgb(0x1d1e1f); _tube(A.at(0, y, 0.02), A.at(w * 0.62, y - 0.02, 0.02), 0.009, black, 4); _tube(A.at(w * 0.62, y - 0.02, 0.02), A.at(w * 0.62, y + 1.9, 0.02), 0.007, black, 4)
## Tiles from the eaves up: y0, n0 where they start, a how steep, len how far up
func _slope(P: Face, y0: float, n0: float, a: float, long: float, wide: float, tone: Vector3, sunk: bool, side: int) -> void:
	var c := cos(a); var s := sin(a); var nu := ceili(wide / 0.8) if near else 1; var nv := ceili(long / 0.8) if near else 1; var N := P.dir(0, c, s); var ku := _half(wide / 0.24) / wide; var kv := _half(long / 0.34) / long; sunk = sunk and near
	var pt := func(i: float, j: float) -> Vector3: var u := wide * i / nu; var v := long * j / nv; var h := 0.035 + (settle(u, wide, v) if sunk else 0.0); return P.at(0.28 + u, y0 + v * s + h * c, n0 - v * c + h * s)
	var P0 := PackedVector3Array(); var N0 := PackedVector3Array(); var moss := PackedFloat64Array(); var W := nu + 1
	for j in nv + 1:
		for i in W:
			P0.append(pt.call(i, j)); var u := wide * i / nu; var v := long * j / nv; moss.append(maxf(0, 0.15 + 0.6 * worn + 0.7 * (Rand.vnoise(u / 1.3 + side * 7, v / 1.1, 5) - 0.5)) * (1.1 - v / long))
			if sunk: var m: Vector3 = (pt.call(i + 0.5, j) - pt.call(i - 0.5, j)).cross(pt.call(i, j + 0.5) - pt.call(i, j - 0.5)).normalized(); N0.append(-m if m.dot(N) < 0 else m)
	for i in nu:
		for j in nv:
			S.piece = side + int(i >= nu / 2.0); var o := [j * W + i, j * W + i + 1, (j + 1) * W + i + 1, (j + 1) * W + i]; var q := PackedVector3Array(); var ns := PackedVector3Array(); var di := PackedFloat64Array(); var uv := PackedFloat64Array()
			for k: int in o:
				q.append(P0[k]); di.append(moss[k]); uv.append(wide * (k % W) / nu * ku * 0.24); uv.append(long * (k / W) / nv * kv * 0.34)
				if sunk: ns.append(N0[k])
			S.poly(q, N, "tiles", tone, uv, 0.95, di, ns)
func _roof() -> void:
	var A := Face.new(-w / 2, 0, 0, w); var B := Face.new(w / 2, -d, PI, w); var tone := HouseSkin.rgb(int(f.get("tile", 0x5f4a40)), 0.92); var al := atan(_T); var cap := HouseSkin.rgb(0x7b8183); var bare := HouseSkin.rgb(0xa79e8d); var sides := [[A, 1], [B, 3]]
	if f.roof == "tile":
		for q: Array in sides: _slope(q[0], eave + 0.15, 0.1, al, (d / 2 + 0.1) / cos(al), w - 0.56, tone, true, q[1])
		for e in 2:
			for q: Array in sides:
				var P: Face = q[0]; var u0 := w - 0.28 if e else 0.0; var ui := w - 0.28 if e else 0.28; var uo := w if e else 0.0; var y0 := eave + 0.2; var up := d / 2 * _T; var at := func(u: float, t: float, h: float) -> Vector3: return P.at(u, y0 + up * t + h, -d / 2 * t)
				S.piece = q[1] + e
				if near: S.poly([at.call(u0, 0, 0.18), at.call(u0 + 0.28, 0, 0.18), at.call(u0 + 0.28, 1, 0.18), at.call(u0, 1, 0.18)], P.dir(0, cos(al), sin(al)), "metal", cap, [0, 0, 0.28, 0, 0.28, 5, 0, 5], 0.95, 0.3); S.poly([at.call(ui, 0, -0.1), at.call(ui, 1, -0.1), at.call(ui, 1, 0.18), at.call(ui, 0, 0.18)], P.dir(-1 if e else 1, 0, 0), "render", bare, [0, 0, 6, 0, 6, 0.3, 0, 0.3], 0.7, 0.5)
				var on := 0.1 * _T - 0.05; S.poly([at.call(uo, 0, -0.05), at.call(uo, 1, on), at.call(uo, 1, 0.18), at.call(uo, 0, 0.18)], P.dir(1 if e else -1, 0, 0), "render", bare, [0, 0, 6, 0, 6, 0.3, 0, 0.3], 0.9, 0.4) # starts where the gable ends, as two walls in one place flicker
	elif f.roof == "mansard":
		var hi := eave + 2.6; var long := CityMesh.hyp(2.45, 0.95)
		for q: Array in sides:
			var P: Face = q[0]; _slope(P, eave + 0.15, 0, atan2(2.45, 0.95), long, w - 0.56, tone, false, q[1]); S.piece = q[1]; S.poly([P.at(0, hi, -0.95), P.at(w, hi, -0.95), P.at(w, hi + 0.7, -d / 2), P.at(0, hi + 0.7, -d / 2)], P.dir(0, 0.98, 0.15), "metal", HouseSkin.rgb(0x6f7678), [0, 0, w, 0, w, d / 2, 0, d / 2], 1.0, 0.25)
			if near: _course(P, -0.01, w + 0.01, hi, [[-0.95, -0.12], [-0.86, -0.1], [-0.82, 0.0], [-0.86, 0.06], [-1.0, 0.07]], "metal", cap)
		for e in 2:
			var u := w if e else 0.0; var x0 := w - 0.28 if e else 0.0; var q := [[eave, 0.0], [eave + 0.45, 0.02], [hi + 0.25, -0.72], [hi + 0.95, -d / 2], [hi + 0.25, -d + 0.72], [eave + 0.45, -d - 0.02], [eave, -d]]
			for g: Array in [[u, 1 if e else -1], [w - 0.28 if e else 0.28, -1 if e else 1]]:
				var p := PackedVector3Array(); var uv := PackedFloat64Array()
				for k: Array in q: p.append(A.at(g[0], k[0], k[1])); uv.append(k[1]); uv.append(k[0])
				S.poly(p, A.dir(g[1], 0, 0), "render", bare, uv, 0.9, 0.4)
			for i in range(1, q.size() - 2): S.poly([A.at(x0, q[i][0], q[i][1]), A.at(x0 + 0.28, q[i][0], q[i][1]), A.at(x0 + 0.28, q[i + 1][0], q[i + 1][1]), A.at(x0, q[i + 1][0], q[i + 1][1])], Vector3.UP, "metal", cap, [0, 0, 0.28, 0, 0.28, 2, 0, 2], 1.0, 0.3)
	else:
		var y := eave + 0.12; S.poly([A.at(0, y, 0), A.at(w, y, 0), A.at(w, y, -d), A.at(0, y, -d)], Vector3.UP, "gravel", HouseSkin.rgb(0x8f8a80), [0, 0, w, 0, w, d, 0, d], 0.8, 0.3)
		for P: Face in [A, B, Face.new(w / 2, 0, PI / 2, d), Face.new(-w / 2, -d, -PI / 2, d)]: _course(P, 0, P.w, eave + 0.5, [[0.04, -0.06], [0.04, 0.03], [-0.3, 0.05]], "metal", HouseSkin.rgb(0x55595a), 0.1, false); S.poly([P.at(0, y, -0.28), P.at(P.w, y, -0.28), P.at(P.w, eave + 0.54, -0.28), P.at(0, eave + 0.54, -0.28)], P.dir(0, 0, -1), "render", HouseSkin.rgb(int(f.col), 0.9), [0, 0, P.w, 0, P.w, 0.5, 0, 0.5], 0.7, 0.3)
## What closes the corner tower below and above
func _tower_ends() -> void:
	var cx := float(f.tower) * (w / 2 - 0.75); var y0 := fl[0] + 0.1; var h := eave + 1.9; var R := RAD / cos(PI / 8); var side := 2 * RAD * tan(PI / 8); var zinc := HouseSkin.rgb(0x5f706a); var trim := HouseSkin.rgb(int(f.trim)); S.piece = 0; var ring := func(i: int, q: Array) -> Vector3: var t := (i - 0.5) * PI / 4; return Vector3(cx + sin(t) * q[0], q[1], -0.75 + cos(t) * q[0])
	for i in 8:
		var t := i * PI / 4; var P := Face.new(cx + sin(t) * RAD - cos(t) * side / 2, -0.75 + cos(t) * RAD + sin(t) * side / 2, t); var n := Vector3(sin(t), 0, cos(t)); var foot := [[R, y0], [R * 0.86, y0 - 0.35], [R * 0.55, y0 - 0.8], [0.12, y0 - 1.15]]; var spire := [[R + 0.36, h + 0.1], [R * 0.72, h + 1], [R * 0.4, h + 2.3], [0.03, h + 4.1]]
		for k in 3: S.poly([ring.call(i, foot[k]), ring.call(i + 1, foot[k]), ring.call(i + 1, foot[k + 1]), ring.call(i, foot[k + 1])], Vector3(n.x * 0.6, -0.8, n.z * 0.6), "stone", trim, [0, 0, 1.2, 0, 1.2, 0.6, 0, 0.6], 0.6, 0.3)
		if near:
			var y := fl[0]
			for q in fl.slice(1): _course(P, -0.05, side + 0.05, y + 0.6, [[0.0, -0.12], [0.07, -0.06], [0.09, 0.03], [0.0, 0.09]], "stone", trim, 0.2, false); y += q
			_course(P, -0.05, side + 0.05, h, CORNICE[1], "stone", trim, 0.2, false)
		for k in 3: var a: Array = spire[k]; var b: Array = spire[k + 1]; var l := CityMesh.hyp(a[0] - b[0], b[1] - a[1]); S.poly([ring.call(i, a), ring.call(i + 1, a), ring.call(i + 1, b), ring.call(i, b)], Vector3(n.x * (b[1] - a[1]) / l, (a[0] - b[0]) / l, n.z * (b[1] - a[1]) / l), "metal", zinc, [0, 0, 1, 0, 0.8, l, 0.2, l], 1.0, 0.25)
	_tube(Vector3(cx, h + 4, -0.75), Vector3(cx, h + 5.1, -0.75), 0.03, HouseSkin.rgb(0x8d7e58))
