extends SceneTree
## Draws the paper maps behind the menus and works out where on them everything lies: Godot --headless --path godot -s maps/chart.gd
## Pictures go to data/menu/, the places to data/menu/chart.json. What people wrote (names, sights, the front line, icons) is in data/menu.json.
## Everything comes from the same layouts the land is made of, so what a map shows is there when you fly.
const INK := "#ece7d8"; const DARK := "#10120d"; const WATER := "#436470"
## South to north: how far each map's ground is used before the next one takes over, in its own metres
const CHAIN := [["lowlands", "Borova", 1400.0, -760.0], ["works", "Kesten Works", 800.0, -700.0], ["kesten", "Kesten", 700.0, -1500.0]]
## A map in peacetime, by the one it is a copy of
const PEACE := {"lowlands": "fields", "works": "yard", "kesten": "downtown", "station": "downtown", "oldtown": "downtown"}
const RIVER_WIDE := 62.0 ## about how wide it is all along
const BIG := Vector2(1500, 1050)

var said: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/menu.json"))
var lands := {} # map -> MapGround, without its heights
var towns := {}
var places: Array = [] # {id, name, x, z, south, north}
var stream: Array = [] # the river through the whole region
var city: Dictionary = MapGround.layout("city")
var blocks: Array = []
var out := {"sheets": {}, "views": {}, "places": [], "maps": {}, "spots": {}}

## A drawing in vectors, which Godot turns into a picture
class Pen:
	var size: Vector2; var s := PackedStringArray(); var clips := 0
	func _init(z: Vector2) -> void: size = z
	static func n(v: float) -> String: return "%.2f" % v
	static func line(p: Array, shut := false) -> String:
		var o := PackedStringArray()
		for i in p.size(): o.append(("L" if i else "M") + n(p[i].x) + " " + n(p[i].y))
		return "".join(o) + ("Z" if shut else "")
	## A smooth line. Handles stay within a third of their own stretch, so close points next to far ones do not fold it.
	static func curve(p: Array) -> String:
		var o := PackedStringArray(["M%s %s" % [n(p[0].x), n(p[0].y)]])
		for i in range(1, p.size()):
			var b: Vector2 = p[i - 1]; var q: Vector2 = p[i]; var most := b.distance_to(q) / 3; var u: Vector2 = b + ((q - p[maxi(0, i - 2)]) / 6).limit_length(most); var v: Vector2 = q - ((p[mini(p.size() - 1, i + 1)] - b) / 6).limit_length(most)
			o.append("C%s %s %s %s %s %s" % [n(u.x), n(u.y), n(v.x), n(v.y), n(q.x), n(q.y)])
		return "".join(o)
	static func ring(c: Vector2, r: float) -> String: return "M%s %sa%s %s 0 1 0 %s 0a%s %s 0 1 0 %s 0Z" % [n(c.x - r), n(c.y), n(r), n(r), n(2 * r), n(r), n(r), n(-2 * r)]
	## A turned rectangle round c
	static func box(c: Vector2, w: float, d: float, yaw: float) -> String: var a := Vector2(w / 2, 0).rotated(-yaw); var b := Vector2(0, d / 2).rotated(-yaw); return line([c - a - b, c + a - b, c + a + b, c - a + b], true)
	func fill(d: String, c: String, a := 1.0) -> void: if d: s.append('<path d="%s" fill="%s" fill-opacity="%.3f"/>' % [d, c, a])
	func stroke(d: String, c: String, w: float, a := 1.0, cap := "round") -> void: if d: s.append('<path d="%s" fill="none" stroke="%s" stroke-opacity="%.3f" stroke-width="%.3f" stroke-linejoin="round" stroke-linecap="%s"/>' % [d, c, a, w, cap])
	func within(r: Rect2) -> void: clips += 1; s.append('<clipPath id="k%d"><path d="%s"/></clipPath><g clip-path="url(#k%d)">' % [clips, line([r.position, r.position + Vector2(r.size.x, 0), r.end, r.position + Vector2(0, r.size.y)], true), clips])
	func done() -> void: s.append("</g>")
	func onto(im: Image, dots: float) -> void:
		var o := Image.new(); var e := o.load_svg_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">%s</svg>' % [size.x, size.y, size.x, size.y, "".join(s)], dots)
		if e: push_error("could not be drawn: " + error_string(e)); return
		o.convert(Image.FORMAT_RGBA8); im.blend_rect(o, Rect2i(Vector2i.ZERO, o.get_size()), Vector2i.ZERO); s = PackedStringArray()

## How built up the ground is: every building's plot, run together and softened, so a town ends where its last houses do
class Town:
	const C := 20.0; const N := 170; const HALF := C * N / 2
	var plots := PackedFloat32Array(); var tall := PackedFloat32Array()
	func _init(list: Array) -> void: # x, z, yaw, w, d, h
		plots.resize(N * N); tall.resize(N * N)
		for q: Array in list:
			var a: float = q[3] / 2 + 17; var b: float = q[4] / 2 + 17; var R := sqrt(a * a + b * b); var c := cos(q[2]); var s := sin(q[2]); var k := clampf((q[5] - 16) / 45, 0, 1)
			for j in range(maxi(0, floori((q[1] - R + HALF) / C)), mini(N - 1, floori((q[1] + R + HALF) / C)) + 1):
				for i in range(maxi(0, floori((q[0] - R + HALF) / C)), mini(N - 1, floori((q[0] + R + HALF) / C)) + 1):
					var u: float = (i + 0.5) * C - HALF - q[0]; var v: float = (j + 0.5) * C - HALF - q[1]
					if absf(u * c - v * s) <= a and absf(u * s + v * c) <= b: plots[j * N + i] = 1; tall[j * N + i] = maxf(tall[j * N + i], k)
		plots = _soft(plots); tall = _soft(tall)
	static func _soft(p: PackedFloat32Array) -> PackedFloat32Array:
		for n in 4:
			var q := PackedFloat32Array(); q.resize(N * N); var d := N if n % 2 else 1
			for j in range(2, N - 2):
				for i in range(2, N - 2): var o := j * N + i; q[o] = (p[o - 2 * d] + p[o - d] + p[o] + p[o + d] + p[o + 2 * d]) / 5
			p = q
		return p
	static func _read(g: PackedFloat32Array, x: float, z: float) -> float:
		var u := (x + HALF) / C - 0.5; var v := (z + HALF) / C - 0.5; var i := floori(u); var j := floori(v)
		if i < 0 or j < 0 or i > N - 2 or j > N - 2: return 0.0
		var o := j * N + i; return lerpf(lerpf(g[o], g[o + 1], u - i), lerpf(g[o + N], g[o + N + 1], u - i), v - j)
	func area(x: float, z: float) -> float: var a := _read(plots, x, z); return 0.0 if a < 0.02 else Rand.smooth(0.2, 0.66, a + (Rand.vnoise(x / 70, z / 70, 12) - 0.5) * 0.34)
	func core(x: float, z: float) -> float: return Rand.smooth(0.12, 0.6, _read(tall, x, z))

func _init() -> void:
	var t := Time.get_ticks_msec(); blocks = JSON.parse_string(FileAccess.get_file_as_string("res://maps/city-blocks.json")).buildings; _lay_out(); var fly := _data("fly"); var war := _data("war"); var groups: Array = war.groups + fly.groups; var missions: Array = war.missions + fly.missions
	for m: Dictionary in missions:
		var s := spot(m); var home := place_of(m.map); var pad: Dictionary = m.pad if m.get("pad") else land(m.map).map.pad
		out.spots[m.id] = {"at": _two(s), "region": _two(s + Vector2(home.x, home.z)) if home else null, "pad": [pad.x, pad.z]}
	for id: String in war.maps: out.maps[id] = {"name": war.maps[id].name, "pad": [land(id).map.pad.x, land(id).map.pad.z], "place": place_of(id).get("id", "")}
	for plain: bool in [false, true]: var v := Paper.frame(said.bounds, 900, 800, 6, 1); v.k *= 1.25; _keep("region-fly" if plain else "region-war", region(Vector2(1500, 1100), v, plain, 2), v, Vector2(1500, 1100))
	var chapter := 0
	for g: Dictionary in groups:
		var list := missions.filter(func(m: Dictionary) -> bool: return m.group == g.id)
		if g.side == "war" and g.get("chapter", false): chapter += 1; var p := points(list, true, false, chapter); out.views[g.id] = p; var v := Paper.frame(p, 900, 680, 70); _keep(g.id, region(BIG, v, false, 2), v, BIG)
		elif g.side == "war" or g.id == "roam":
			var maps := {}
			for m: Dictionary in list: maps[m.map] = true
			for id: String in maps:
				if g.id == "roam" and place_of(id): continue
				var n := "%s-%s" % [g.id, id]; var p := points(list.filter(func(m: Dictionary) -> bool: return m.map == id), false, g.side == "fly", 0); out.views[n] = p; var v := Paper.frame(p, 900, 680, 70); _keep(n, one(id, BIG, v, g.side == "fly", 2), v, BIG)
	for m: Dictionary in fly.missions: _picture("tile-" + m.id, tile(m))
	var f := FileAccess.open("res://data/menu/chart.json", FileAccess.WRITE); f.store_string(_lines()); f.close(); print("%d maps, %d tiles in %.0f s" % [out.sheets.size(), fly.missions.size(), (Time.get_ticks_msec() - t) / 1000.0]); quit()
static func _data(n: String) -> Dictionary: return JSON.parse_string(FileAccess.get_file_as_string("res://data/%s.json" % n))
static func _two(v: Vector2) -> Array: return [snappedf(v.x, 0.01), snappedf(v.y, 0.01)]
func _picture(n: String, im: Image) -> void: im.convert(Image.FORMAT_RGB8); im.save_jpg("res://data/menu/%s.jpg" % n, 0.93)
func _keep(n: String, im: Image, v: Dictionary, size: Vector2) -> void: _picture(n, im); out.sheets[n] = {"x": v.x, "z": v.z, "k": v.k, "w": size.x / v.k, "h": size.y / v.k}; print("  ", n)

# ---- where things are
func land(id: String) -> MapGround:
	if not lands.has(id): lands[id] = MapGround.new(id, PackedFloat32Array([0]))
	return lands[id]
func is_city(id: String) -> bool: return land(id).map.has("city")
## A map's roads: {pts, w, rank, paved}. In a city, its streets
func roads_of(id: String) -> Array:
	if is_city(id): return city.streets.map(func(s: Dictionary) -> Dictionary: return {"pts": s.pts, "w": s.w, "rank": s.rank, "paved": true})
	return land(id).map.roads.map(func(r: Dictionary) -> Dictionary: return {"pts": r.pts, "w": r.width, "rank": 1, "paved": r.paved})
static func main_street(s: Dictionary) -> bool: return s.rank > 1 or s.w >= 13
func town(id: String) -> Town:
	var k := "city" if is_city(id) else id
	if not towns.has(k):
		var l := []
		if is_city(id):
			for b: Dictionary in blocks:
				for v: Dictionary in b.vols: if b.vols.size() == 1 or v.y < 3: l.append([v.x, v.z, v.yaw, v.w, v.d, b.h])
		for b: Dictionary in land(id).map.buildings: if b.kind not in ["bunker", "tower"]: var w: float = b.get("w", 11.0); l.append([b.x, b.z, b.yaw, w, b.get("d", b.get("w", 9.0)), b.get("h", 5.0)])
		towns[k] = Town.new(l)
	return towns[k]
## Where the widest paved road crosses a line from west to east
func _main_road(id: String, z: float) -> float:
	var l := roads_of(id).filter(func(r: Dictionary) -> bool: return r.paved); var at := range(l.size()); at.sort_custom(func(a: int, b: int) -> bool: return a < b if l[a].w == l[b].w else l[a].w > l[b].w)
	for i: int in at:
		var p: Array = l[i].pts
		for k in range(1, p.size()): var a: Array = p[k - 1]; var b: Array = p[k]; if a[1] != b[1] and (a[1] - z) * (b[1] - z) <= 0: return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])
	return 0.0
## The maps end to end, each shifted sideways until its main road meets the last one's
func _lay_out() -> void:
	for c: Array in CHAIN:
		var p := {"id": c[0], "name": c[1], "x": 0.0, "z": 0.0, "south": c[2], "north": c[3]}
		if places: var a: Dictionary = places[-1]; p.z = a.north - c[2]; p.x = a.x + _main_road(a.id, a.north - a.z) - _main_road(c[0], c[2]); p.south = a.north; p.north = p.z + c[3]
		places.append(p); out.places.append({"id": p.id, "name": p.name, "x": p.x, "z": p.z, "north": p.north})
	# From the east through the city, along the bed it has there, then south, well west of any ground that is flown over
	var k: Dictionary = places[2]; var l: Array = city.river.line.map(func(q: Array) -> Vector2: return Vector2(q[0] + k.x, q[1] + k.z)); var w: Vector2 = l[0]; var e: Vector2 = l[-1]; var on := (e - l[-4] as Vector2).normalized()
	for q: Array in [[8000, -900], [5000, -200], [2900, -560], [1500, -150], [800, -60]]: stream.append(e + Vector2(q[0], q[1]))
	stream.append(e + on * 300); l.reverse(); stream.append_array(l)
	for q: Array in [[-330, 130], [-540, 520], [-420, 980]]: stream.append(w + Vector2(q[0], q[1]))
	for q: Array in [[-1300, -1400], [-1200, -900], [-1420, -500], [-1330, 40], [-1540, 560], [-1450, 1200], [-1700, 2200]]: stream.append(Vector2(q[0], q[1]))
## The place a map belongs to, itself or as a copy. Places from the real world have none.
func place_of(id: String) -> Dictionary:
	for p: Dictionary in places: if p.id == id or PEACE[p.id] == id or (p.id == "kesten" and is_city(id)): return p
	return {}
static func _along(p: Array, f: float) -> Vector2:
	var all := 0.0
	for i in p.size() - 1: all += MapGround.hyp(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1])
	var d := clampf(f, 0, 1) * all
	for i in p.size() - 1:
		var a := Vector2(p[i][0], p[i][1]); var b := Vector2(p[i + 1][0], p[i + 1][1]); var l := a.distance_to(b)
		if d <= l and l > 0: return a.lerp(b, d / l)
		d -= l
	return Vector2(p[-1][0], p[-1][1])
func _unit(u: Dictionary, id: String) -> Vector2:
	if u.get("route"): var r := roads_of(id); if u.route.road < r.size(): return _along(r[int(u.route.road)].pts, (u.route.from + u.route.to) / 2)
	if u.get("track") and u.track.get("pts"): return _along(u.track.pts, 0.5)
	if u.get("fly"):
		for q: Array in u.fly.path: if q.size() > 3 and q[3]: return Vector2(q[0], q[1])
		var q: Array = u.fly.path[u.fly.path.size() >> 1]; return Vector2(q[0], q[1])
	return Vector2(u.x, u.z)
## Where on its own map a mission happens: of all the places it sends you, the one nearest to the rest, so a pin never lands on empty ground between two of them
func spot(m: Dictionary) -> Vector2:
	var tags := {}; var p: Array[Vector2] = []; var all: Array[Vector2] = []; var wanted: Array[Vector2] = []
	for s: Dictionary in (m.stages if m.get("stages") else []):
		for g: Dictionary in s.goals:
			if g.get("tag"): tags[g.tag] = true
			if g.get("gates"): p.append(_along(g.gates, 0.6))
			elif g.get("at"): p.append(Vector2(g.at[0], g.at[1]))
	for u: Dictionary in m.units + m.squads:
		var at := _unit(u, m.map) if u in m.units else Vector2(u.x, u.z); all.append(at)
		if u.get("primary") or (u.get("tag") and tags.has(u.tag)): wanted.append(at)
	p.append_array(wanted)
	for b: Dictionary in land(m.map).map.buildings: if b.get("tag") and tags.has(b.tag): p.append(Vector2(b.x, b.z))
	if p.is_empty(): p = all
	if p.is_empty(): var q: Dictionary = land(m.map).map.pad; return Vector2(m.relay[0], m.relay[1]) if m.get("relay") else Vector2(q.x, q.z)
	var best := p[0]; var least := INF
	for a in p:
		var far := 0.0
		for b in p: far += a.distance_to(b)
		if far < least - 1e-9: least = far; best = a
	return best
func _front(level: int, x: float) -> float:
	var f: Array = said.levels[level]
	for i in range(1, f.size()): if x <= f[i][0]: return f[i - 1][1] + (f[i][1] - f[i - 1][1]) * maxf(0, (x - f[i - 1][0]) / (f[i][0] - f[i - 1][0]))
	return f[-1][1]
## Everything a map with these missions has to show
func points(on: Array, whole: bool, plain: bool, level: int) -> Array:
	var o := []; var pads := []; var seen := {}; var x := 0.0; var top := INF
	for m: Dictionary in on:
		var q: Array = out.spots[m.id].region if whole else out.spots[m.id].at; o.append(q); x += q[0] / on.size(); top = minf(top, q[1])
		if not seen.has(m.map): seen[m.map] = true; var a: Dictionary = land(m.map).map.pad; var h := place_of(m.map) if whole else {"x": 0.0, "z": 0.0}; pads.append([a.x + h.x, a.z + h.z])
	if not whole and plain: for b: Dictionary in land(on[0].map).map.buildings: pads.append([b.x, b.z])
	if whole and not plain: var z := _front(level, x) - 40; if z > top - 560: pads.append([x, z])
	return o + pads

# ---- the paper
func region(size: Vector2, v: Dictionary, plain: bool, dots: float) -> Image: return _paint("", size, v, plain, dots)
func one(id: String, size: Vector2, v: Dictionary, plain: bool, dots: float) -> Image: return _paint(id, size, v, plain, dots)
## A layer worked out dot by dot, `step` apart, and laid over the sheet softly
static func _wash(im: Image, size: Vector2, step: float, dots: float, how: Callable) -> void:
	var nx := ceili(size.x / step) + 2; var ny := ceili(size.y / step) + 2; var rows := []; rows.resize(ny)
	MapGround.rows(ny, func(j: int) -> void:
		var o := PackedByteArray(); o.resize(nx * 4)
		for i in nx: var c: Color = how.call(i, j); o.encode_u32(i * 4, c.to_abgr32())
		rows[j] = o)
	var q := Image.create_from_data(nx, ny, false, Image.FORMAT_RGBA8, MapGround.joined(rows)); q.resize(int(nx * step * dots), int(ny * step * dots), Image.INTERPOLATE_CUBIC); im.blend_rect(q, Rect2i(Vector2i.ZERO, im.get_size()), Vector2i.ZERO)
func _paint(only: String, size: Vector2, v: Dictionary, plain: bool, dots: float) -> Image:
	var im := Image.create(int(size.x * dots), int(size.y * dots), false, Image.FORMAT_RGBA8); var pen := Pen.new(size); var k: float = v.k; var mid := Vector2(v.x, v.z); var w := size.x; var h := size.y; var far := k < 0.24
	var ux := func(x: float) -> float: return (x - w / 2) / k + mid.x
	var uz := func(y: float) -> float: return (y - h / 2) / k + mid.y
	var L: Array[MapGround] = []; var wild := true
	if only: L.append(land(only)); wild = not land(only).map.get("survey", false)
	else:
		for p in places: var g := MapGround.new(p.id, PackedFloat32Array([0])); g.map.rim = 0.0; L.append(g)
	# Which map's ground a place in the region has, and how far it has melted into the next
	var near := func(z: float) -> Vector2:
		for i in range(1, places.size()): var t: float = (places[i].south + 260 - z) / 520; if t < 1: return Vector2(i - 1, Rand.smooth(0, 1, t))
		return Vector2(places.size() - 1, 0)
	var mix := func(z: float, f: Callable) -> float:
		if only: return f.call(L[0], 0.0, 0.0)
		var q: Vector2 = near.call(z); var i := int(q.x); var a: float = f.call(L[i], places[i].x, places[i].z); return a if q.y == 0 else lerpf(a, f.call(L[i + 1], places[i + 1].x, places[i + 1].z), q.y)
	var wood := func(x: float, z: float) -> float: return mix.call(z, func(g: MapGround, ox: float, oz: float) -> float: return g.forest(x - ox, z - oz))
	var field := func(x: float, z: float) -> Vector2:
		if only: return L[0].field(x, z)
		var q: Vector2 = near.call(z); var i := int(q.x) + (1 if q.y > 0.5 else 0); var f := L[i].field(x - places[i].x, z - places[i].z); return Vector2(f.x, f.y * absf(2 * q.y - 1))
	const S := 4; var nx := ceili(w / S) + 2; var ny := ceili(h / S) + 2; var rows := []; rows.resize(ny)
	MapGround.rows(ny, func(j: int) -> void:
		var o := PackedFloat32Array(); o.resize(nx); var z: float = uz.call(j * S)
		for i in nx: var x: float = ux.call(i * S); o[i] = mix.call(z, func(g: MapGround, ox: float, oz: float) -> float: return g.base(x - ox, z - oz))
		rows[j] = o)
	# Paper: hill shade, fields and woods
	_wash(im, size, S, dots, func(i: int, j: int) -> Color:
		var a: float = rows[j][i]; var s := clampf((2 * a - rows[j][maxi(0, i - 1)] - rows[maxi(0, j - 1)][i]) * k * 1.5, -1, 1); var c := Vector3(40, 44, 32)
		if wild: var x: float = ux.call(i * S); var z: float = uz.call(j * S); var t: float = wood.call(x, z); var f: Vector2 = field.call(x, z); var y: float = [5, 9, 2, -3, 0][int(f.x)] * (1 - t) * minf(1, f.y * k / 5); c += Vector3(1.2, 1, 0.4) * y - Vector3(12, 2, 9) * t
		c += Vector3(15, 15, 12) * s; return Color(c.x / 255, c.y / 255, c.z / 255))
	# Woods as small tree marks on a jittered grid
	if wild:
		var marks := []; marks.resize(ceili(h / 9) + 1)
		MapGround.rows(marks.size(), func(j: int) -> void:
			var o := PackedStringArray()
			for i in ceili(w / 9) + 1: var r := sin(i * 127.1 + j * 311.7) * 43758.5; var a := r - floorf(r); var q := Vector2(i * 9 + a * 6, j * 9 + fmod(a * 7, 1) * 6); if wood.call(ux.call(q.x), uz.call(q.y)) >= 0.5: o.append(Pen.ring(q, 1.6 + a * 1.3))
			marks[j] = "".join(o))
		pen.fill("".join(marks), "#809260", 0.28)
	var lo := INF; var hi := -INF
	for r: PackedFloat32Array in rows: for y in r: lo = minf(lo, y); hi = maxf(hi, y)
	var step := 15 if far else 10 if only == "" or L[0].map.hills > 24 or not wild else 5
	for n in range(floori(lo / step), ceili(hi / step) + 1): pen.stroke(_level(rows, nx, ny, S, n * step + 0.013), INK, 1, 0.26 if n % 4 == 0 else 0.13)
	# A grid of 200 m squares, or a kilometre from far off
	var G := 1000.0 if far else 200.0; var grid := ""; var x := ceilf(ux.call(0) / G) * G; var z := ceilf(uz.call(0) / G) * G
	while (x - mid.x) * k + w / 2 < w: var p := roundf((x - mid.x) * k + w / 2) + 0.5; grid += Pen.line([Vector2(p, 0), Vector2(p, h)]); x += G
	while (z - mid.y) * k + h / 2 < h: var p := roundf((z - mid.y) * k + h / 2) + 0.5; grid += Pen.line([Vector2(0, p), Vector2(w, p)]); z += G
	pen.stroke(grid, INK, 1, 0.07); pen.onto(im, dots)
	var parts: Array = places if only == "" else [{"id": only, "x": 0.0, "z": 0.0, "south": 1e9, "north": -1e9}]; var at := func(q: Array, p: Dictionary) -> Vector2: return Vector2((q[0] + p.x - mid.x) * k + w / 2, (q[1] + p.z - mid.y) * k + h / 2)
	# Built-up ground, softly edged, over the fields and woods it has replaced
	if wild:
		var T := parts.map(func(p: Dictionary) -> Town: return town(p.id)); var thick := 0.94 if far else 0.5
		_wash(im, size, 2, dots, func(i: int, j: int) -> Color:
			var a := 0.0; var c := 0.0; var px: float = ux.call(i * 2); var pz: float = uz.call(j * 2)
			for n in parts.size():
				var p: Dictionary = parts[n]
				if pz < p.south + 300 and pz > p.north - 300: var q: float = T[n].area(px - p.x, pz - p.z); if q > a: a = q; c = T[n].core(px - p.x, pz - p.z)
			return Color((112 - c * 30) / 255, (105 - c * 29) / 255, (86 - c * 25) / 255, a * thick))
		for p in parts: if is_city(p.id): for q: Array in city.parks + city.lawns: pen.fill(Pen.line(q.map(func(e: Array) -> Vector2: return at.call(e, p)), true), "#4c5d3c")
	# One river, whichever map it runs through
	if only == "" or is_city(only):
		var l := Pen.curve((stream if only == "" else city.river.line.map(func(q: Array) -> Vector2: return Vector2(q[0], q[1]))).map(func(q: Vector2) -> Vector2: return (q - mid) * k + size / 2)); var t := maxf(4.5 if far else 4.0, RIVER_WIDE * k); pen.stroke(l, DARK, t + 2.4, 0.55); pen.stroke(l, WATER, t)
		if not far: for p in parts: if is_city(p.id): pen.fill(Pen.line(_banks().map(func(e: Array) -> Vector2: return at.call(e, p)), true), WATER)
	# Each map's own things, kept to its own stretch so the roads run through. A city spills over its edge.
	for p in parts:
		if only: _things(pen, only, size, v, plain, p, false); break
		var c := is_city(p.id); var t: float = -5.0 if c else (p.north - mid.y) * k + h / 2; var b: float = (p.south + (450 if c else 0) - mid.y) * k + h / 2
		if b < -20 or t > h + 20: continue
		pen.within(Rect2(-5, t - 0.6, w + 10, b - t + 1.2)); _things(pen, PEACE[p.id] if plain else p.id, size, v, plain, p, true); pen.done()
	pen.onto(im, dots); return im
func _banks() -> Array:
	var r: Dictionary = city.river; var o := MapBlocks.beside(r.line, func(i: int) -> float: return -r.wide[i] / 2); var far_side := MapBlocks.beside(r.line, func(i: int) -> float: return r.wide[i] / 2); far_side.reverse(); return o + far_side
## The line where the land crosses a height
static func _level(rows: Array, nx: int, ny: int, S: int, v: float) -> String:
	var o := PackedStringArray()
	for j in ny - 1:
		var up: PackedFloat32Array = rows[j]; var low: PackedFloat32Array = rows[j + 1]
		for i in nx - 1:
			var a := up[i]; var b := up[i + 1]; var c := low[i + 1]; var d := low[i]; var on := false
			if (a > v) == (b > v) and (b > v) == (c > v) and (c > v) == (d > v): continue
			for e: Array in [[a, b, i, j, 1, 0], [b, c, i + 1, j, 0, 1], [c, d, i + 1, j + 1, -1, 0], [d, a, i, j + 1, 0, -1]]:
				if (e[0] > v) != (e[1] > v): var t: float = (v - e[0]) / (e[1] - e[0]); o.append("%s%.2f %.2f" % ["L" if on else "M", (e[2] + e[4] * t) * S, (e[3] + e[5] * t) * S]); on = not on
	return "".join(o)

## The stretches of a street that lie in town, so none of them ends out in a field
static func _in_town(p: Array, t: Town) -> Array:
	var all := []; var run := []
	for i in p.size() - 1:
		var a: Array = p[i]; var b: Array = p[i + 1]; var n := maxi(1, roundi(MapGround.hyp(b[0] - a[0], b[1] - a[1]) / 30))
		for k in n + (1 if i == p.size() - 2 else 0):
			var q := [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]; var most := 0.0
			for e: Array in [[-30, -30], [30, 30], [30, -30], [-30, 30]]: most = maxf(most, t.area(q[0] + e[0], q[1] + e[1]))
			if most > 0.3: run.append(q); continue
			if run.size() > 4: all.append(run)
			run = []
	if run.size() > 4: all.append(run)
	return all
## Roads end at the edge of the flying ground. From further out they carry on across country, bending as roads do.
static func _carry(a: Array, b: Array, at: Dictionary) -> Array:
	var way := atan2(a[1] - b[1], a[0] - b[0]); var x: float = a[0]; var z: float = a[1]; var o := []
	for i in range(1, 14): var t := way + (Rand.vnoise((x + at.x) / 900 + 4, (z + at.z) / 900, 71) - 0.5) * 1.5 * minf(1, i / 2.0); x += cos(t) * 620; z += sin(t) * 620; o.append([x, z])
	return o
static func _grow(p: Array, at: Dictionary, from := true) -> Array:
	var edge := func(q: Array) -> bool: return maxf(absf(q[0]), absf(q[1])) > 990
	var o := p.duplicate()
	if edge.call(p[-1]): o.append_array(_carry(p[-1], p[-2], at))
	if from and edge.call(p[0]): var q := _carry(p[0], p[1], at); q.reverse(); o = q + o
	return o
## A map's roads as they look from far off. through: the one that ties the maps together; a city's stops where the next map's takes over. soft: ends inside the town, so it is drawn melting into it.
func _far_roads(id: String, at: Dictionary, south: float) -> Array:
	if not is_city(id):
		var l := roads_of(id)
		for i in l.size(): l[i].pts = _grow(l[i].pts, at); l[i].through = i == 0
		return l
	var t := town(id); var o := []; var main := roads_of(id).filter(main_street)
	for s: Dictionary in main: for p: Array in _in_town(s.pts, t): o.append({"pts": p, "w": s.w, "rank": s.rank, "paved": true, "soft": true})
	var first: Dictionary = roads_of(id)[0]; var own: Array = first.pts; var k := 0
	while k < own.size() and own[k][1] > south: k += 1
	if k == own.size(): k = 0
	if k: var a: Array = own[k - 1]; var b: Array = own[k]; own = [[a[0] + (b[0] - a[0]) * (south - a[1]) / (b[1] - a[1]), south]] + own.slice(k)
	o.append({"pts": _grow(own, at, k == 0), "w": first.w, "rank": 2, "paved": true, "through": true})
	# One road out to each side: the main street that reaches furthest towards the middle of that edge
	for s: int in [-1, 1]:
		var best := {}
		for m: Dictionary in main:
			var back: Array = m.pts.duplicate(); back.reverse()
			for p: Array in [m.pts, back]: if p[-1][0] * s > 900 and (best.is_empty() or absf(p[-1][1]) < absf(best.pts[-1][1])): best = {"pts": p, "w": m.w, "rank": 1, "paved": true}
		if best: best.pts = best.pts + _carry(best.pts[-1], best.pts[-2], at); o.append(best)
	return o
func _war_at(zones: Array, x: float, z: float) -> float:
	var k := 0.0
	for q: Dictionary in zones: k = maxf(k, q.k * (1 - Rand.smooth(q.r * 0.66, q.r, MapGround.hyp(q.x - x, q.z - z))))
	return clampf(k * (0.75 + 0.5 * Rand.vnoise(x / 45, z / 45, 33)), 0, 1)
## Roads, buildings, trenches and the pad of one map, which lies at `on`
func _things(pen: Pen, id: String, size: Vector2, v: Dictionary, plain: bool, on: Dictionary, whole: bool) -> void:
	var k: float = v.k; var far := k < 0.24; var m := land(id).map; var c := is_city(id); var real: bool = m.get("survey", false); var south: float = on.south - on.z; var paper := Rect2(Vector2.ZERO, size).grow(40)
	var at := func(q: Array) -> Vector2: return Vector2((q[0] + on.x - v.x) * k + size.x / 2, (q[1] + on.z - v.z) * k + size.y / 2)
	var path := func(p: Array, shut := false) -> String: return Pen.line(p.map(at), shut)
	var smooth := func(p: Array) -> String: return path.call(p) if real else Pen.curve(p.map(at))
	for d: Array in m.get("ponds", []): pen.fill(path.call(d, true), "#3c545c")
	if not real: for f: Dictionary in m.flats: if f.get("gravel"): pen.fill(Pen.ring(at.call([f.x, f.z]), f.r * k), INK, 0.07)
	# Footprints go under the streets, so blocks read as blocks
	if c and k > 0.09:
		var tone := {}
		for b: Dictionary in blocks:
			for q: Dictionary in b.vols:
				var p: Vector2 = at.call([q.x, q.z])
				if q.y >= 3 or not paper.has_point(p): continue
				var col := "#262319" if far else "#7d7664" if not plain and _war_at(m.city.get("war", []), b.x, b.z) > 0.55 else "#ece4c8" if b.h > 60 else "#cfc6a8" if b.h > 24 else "#aaa288"
				if not tone.has(col): tone[col] = PackedStringArray()
				tone[col].append(Pen.box(p, maxf(1, q.w * k), maxf(1, q.d * k), q.yaw))
		for col: String in tone: pen.fill("".join(tone[col]), col, 0.3 if far else 1.0)
	var roads := _far_roads(id, on, south) if far or whole else [] if c else roads_of(id)
	if c:
		for r: Dictionary in roads_of(id):
			if not far: pen.stroke(smooth.call(r.pts), "#b3aa8c" if main_street(r) else "#857e69", maxf(1, r.w * k))
			elif k > 0.09 and not main_street(r): pen.stroke(smooth.call(r.pts), INK, 1, 0.05)
	# Wide roads last. Casings all go down first, so crossings stay open
	for r: Dictionary in roads: r.wide = (3.2 if r.get("through") else (2.3 if r.rank > 1 else 1.7 if r.rank else 1.1) if c else 2.6 if r.paved else 1.3) if far else maxf(2.6 if r.paved else 1.5, r.w * k * 0.9)
	var drawn := roads.filter(func(r: Dictionary) -> bool: return far or not c or not r.get("through") or not whole); var order := range(drawn.size()); order.sort_custom(func(a: int, b: int) -> bool: return a < b if drawn[a].wide == drawn[b].wide else drawn[a].wide < drawn[b].wide)
	for i: int in order: var r: Dictionary = drawn[i]; if not r.get("soft"): pen.stroke(smooth.call(r.pts), DARK, r.wide + 2, 0.62)
	for i: int in order:
		var r: Dictionary = drawn[i]; var n: int = r.pts.size() - 1
		if r.get("soft"): for j in n: var a := minf(1, minf((j + 0.5) / 9, (n - j - 0.5) / 9)); pen.stroke(path.call([r.pts[j], r.pts[j + 1]]), "#c4ba9a", r.wide * (0.6 + a * 0.4), a * 0.75, "butt")
	for i: int in order: var r: Dictionary = drawn[i]; if not r.get("soft"): pen.stroke(smooth.call(r.pts), "#d6cba6" if r.get("through") else "#b9af90" if r.paved else "#857e65", r.wide)
	if not plain:
		var holes := ""
		for q: Dictionary in m.craters: for i in int(q.n): var a := i * 2.4; var r: float = q.r * sqrt((i + 0.5) / q.n); holes += Pen.ring(at.call([q.x + cos(a) * r, q.z + sin(a) * r]), maxf(0.5 if far else 0.9, 2.6 * k))
		pen.fill(holes, "#0e100b", 0.35)
		for t: Dictionary in m.trenches:
			pen.stroke(path.call(t.pts), DARK, 2.6 if far else 4.0, 0.8); pen.stroke(path.call(t.pts), "#cfc6a6", 1.2 if far else 1.6)
			if far: continue
			var teeth := ""
			for i in range(1, t.pts.size()): var a: Vector2 = at.call(t.pts[i - 1]); var b: Vector2 = at.call(t.pts[i]); var n := maxi(1, roundi(a.distance_to(b) / 7)); var s := (b - a).normalized(); for j in n: var p := a.lerp(b, (j + 0.5) / n); teeth += Pen.line([p, p + Vector2(s.y, -s.x) * 4])
			pen.stroke(teeth, "#cfc6a6", 1.4)
	if m.has("town"):
		var all := ""
		for b: Dictionary in m.town: if paper.has_point(at.call([b.r[0], b.r[1]])): all += path.call(b.p, true)
		pen.fill(all, "#98917a")
	if not (c and far):
		for b: Dictionary in m.buildings:
			var bw: float = b.get("w", 11.0); var s := maxf(1, (2.4 if far else 1.0 if c else 5.5) / (bw * k)); var p: Vector2 = at.call([b.x, b.z]); var d := Pen.ring(p, bw * s * k / 2) if b.kind == "tank" else Pen.box(p, bw * s * k, b.get("d", b.get("w", 9.0)) * s * k, b.yaw); pen.stroke(d, DARK, 1, 0.8); pen.fill(d, "#8c8570" if b.kind == "ruin" and not plain else "#d2c9ab")
	if not whole: var p: Vector2 = at.call([m.pad.x, m.pad.z]); pen.stroke(Pen.ring(p, 9), DARK, 3, 0.85); pen.fill(Pen.ring(p, 9), INK); pen.stroke(Pen.line([p + Vector2(-3, -4.5), p + Vector2(-3, 4.5)]) + Pen.line([p + Vector2(3, -4.5), p + Vector2(3, 4.5)]) + Pen.line([p + Vector2(-3, 0), p + Vector2(3, 0)]), "#1b1e15", 2, 1, "butt")

# ---- the small picture of one flight
func tile(m: Dictionary) -> Image:
	var size := Vector2(420, 236)
	if m.get("course"): return _track(m, size)
	if m.get("practice"): var l := land(m.map).map; return one(m.map, size, Paper.frame([[l.pad.x, l.pad.z]] + l.buildings.map(func(b: Dictionary) -> Array: return [b.x, b.z]), size.x, size.y, 18, 500), true, 3)
	return one(m.map, size, {"x": out.spots[m.id].at[0], "z": out.spots[m.id].at[1], "k": 1.0}, true, 3)
## A course seen from above: its line through the gates, start first
func _track(m: Dictionary, size: Vector2) -> Image:
	var g: Array = m.course.gates; var loop: bool = m.course.get("laps", 0) > 0; var v := Paper.frame(g.map(func(q: Dictionary) -> Array: return [q.x, q.z]), size.x, size.y, size.y * 0.16, 70); var im := one(m.map, size, v, true, 3); var pen := Pen.new(size)
	var P := g.map(func(q: Dictionary) -> Vector2: return Vector2(q.x - v.x, q.z - v.z) * v.k + size / 2); var n := P.size(); var at := func(i: int) -> Vector2: return P[posmod(i, n)] if loop else P[clampi(i, 0, n - 1)]
	pen.fill(Pen.line([Vector2.ZERO, Vector2(size.x, 0), size, Vector2(0, size.y)], true), "#12140f", 0.45); var d := "M%.2f %.2f" % [P[0].x, P[0].y]
	for i in (n if loop else n - 1): var b: Vector2 = at.call(i); var e: Vector2 = at.call(i + 1); var u: Vector2 = b + (e - at.call(i - 1)) / 6; var w: Vector2 = e - (at.call(i + 2) - b) / 6; d += "C%.2f %.2f %.2f %.2f %.2f %.2f" % [u.x, u.y, w.x, w.y, e.x, e.y]
	pen.stroke(d, "#0c0e0a", 6, 0.7); pen.stroke(d, "#d9d1b6", 2.4)
	for i in n:
		var way: Vector2 = (at.call(i + 1) - at.call(i - 1)).normalized().orthogonal() * (4 if i else 8); var bar := Pen.line([P[i] - way, P[i] + way]); var t := 2.0 if i else 3.4; pen.stroke(bar, "#0c0e0a", t + 2.6, 0.8); pen.stroke(bar, INK, t)
	pen.onto(im, 3); return im
## One entry a line, so that two changes only meet where they touch the same thing
func _lines() -> String:
	var parts: Array = []; var keys := out.keys(); keys.sort()
	for k: String in keys:
		var v: Variant = out[k]; var list: Array = []
		if v is Dictionary: var ids: Array = v.keys(); ids.sort(); for id: String in ids: list.append("  %s:%s" % [JSON.stringify(id), JSON.stringify(v[id])])
		else: for e: Variant in v: list.append("  " + JSON.stringify(e))
		parts.append(" %s:%s\n%s\n %s" % [JSON.stringify(k), "{" if v is Dictionary else "[", ",\n".join(list), "}" if v is Dictionary else "]"])
	return "{\n%s\n}\n" % ",\n".join(parts)
