class_name MapBuildings
## Everything built on a map outside the city: puts each building of the layout on the land, then ponds and power lines
const FARM := {"farmhouse": [8.0, 5.0], "woolshed": [10.0, 6.0], "shed": [5.0, 4.0], "tankstand": [1.8, 6.0], "windmill": [0.0, 0.0], "home": [6.0, 5.0]} # reach and height of the shade each throws
var g: MapGround; var k := MapKit.new(); var wires: PackedVector3Array; var tags := {}; var homes: Array[int] = []
var shades: Array = [] # {x, z, r, h}
func _init(ground: MapGround) -> void:
	g = ground; var m := g.map; var make := MapHouses.new(k); var i := -1
	for b: Dictionary in m.buildings:
		i += 1
		if b.kind == "tank": continue
		var r := Rand.Rng.new(int(m.seed) * 100 + i); k.place(b.x, g.height(b.x, b.z), b.z, b.yaw); var id := k.begin(); make.r = r
		if b.has("tag"):
			if not tags.has(b.tag): tags[b.tag] = []
			tags[b.tag].append(id)
		if b.get("home", b.kind in ["house", "home", "farmhouse"]): homes.append(id)
		match b.kind:
			"house", "ruin": make.house(b.kind == "ruin")
			"villa": make.villa(b.w, b.d, b.get("hurt", false))
			"warehouse": make.warehouse(b.w, b.d, b.h)
			"barn": make.barn()
			"bunker": make.bunker()
			_:
				if FARM.has(b.kind): MapFarm.new(k, r).build(b.kind)
				else: make.tower()
		k.end(); var f: Variant = FARM.get(b.kind); var wide := maxf(b.get("w", 0.0), b.get("d", 0.0)) * 0.45
		if f != null:
			if f[0]: shades.append({"x": b.x, "z": b.z, "r": wide if b.has("w") and b.has("d") else f[0], "h": b.get("h", f[1])})
		elif b.kind != "tower": shades.append({"x": b.x, "z": b.z, "r": wide if b.kind == "warehouse" else 5.5, "h": b.get("h", 5.0)})
	k.home()
	for p: Array in m.get("ponds", []): _pond(p)
	if m.has("town"): MapTown.new(k, g, shades)
	for l: Array in m.poles: _poles(l)
	k.home()
func _pond(p: Array) -> void:
	var x := 0.0; var z := 0.0; var flat := PackedVector2Array(); var c := PackedVector3Array(); var n := PackedVector3Array()
	for q: Array in p: x += q[0] / p.size(); z += q[1] / p.size(); flat.append(Vector2(q[0], q[1]))
	var t := Geometry2D.triangulate_polygon(flat)
	for i in range(0, t.size(), 3):
		var a := flat[t[i]]; var b := flat[t[i + 1]]; var d := flat[t[i + 2]]
		for q: Vector2 in ([a, b, d] if (b - a).cross(d - a) < 0 else [a, d, b]): c.append(Vector3(q.x, 0, q.y)); n.append(Vector3.UP)
	k.shape("pond", c, n, 0, g.height(x, z) + 0.12, 0)
## Poles about every 42 m with three wires hanging between them
func _poles(line: Array) -> void:
	var was: Variant = null; const H := 8.4
	for i in range(1, line.size()):
		var a: Array = line[i - 1]; var b: Array = line[i]; var n := maxi(1, floori(MapGround.hyp(b[0] - a[0], b[1] - a[1]) / 42 + 0.5)); var yaw := atan2(b[0] - a[0], b[1] - a[1])
		for q in range(1 if i > 1 else 0, n + 1):
			var x: float = a[0] + (b[0] - a[0]) * q / n; var z: float = a[1] + (b[1] - a[1]) * q / n; var y := g.height(x, z); k.place(x, y, z, yaw)
			k.bar("concrete", 0.16, H + 1, 0, H / 2 - 0.5, 0, 8, "y", 0.1); k.box("steel", 2, 0.1, 0.1, 0, H - 0.4, 0)
			for s: float in [-0.9, 0.0, 0.9]: k.bar("white", 0.05, 0.22, s, H - 0.22 + (0.0 if s else 0.35), 0, 8)
			k.wall(0.28, H, 0.28, 0, H / 2, 0, "pole"); var now := [x, y + H - 0.1, z, yaw]
			if was != null:
				for s: float in [-0.9, 0.0, 0.9]: _wire(_hook(was, s), _hook(now, s))
			was = now
static func _hook(p: Array, s: float) -> Array: return [p[0] + cos(p[3]) * s, p[1] + (0.0 if s else 0.35), p[2] - sin(p[3]) * s]
func _wire(a: Array, b: Array) -> void:
	var last := a
	if not "wire" in k.kinds: k.kinds.append("wire")
	for e in range(1, 9):
		var u := e / 8.0; var v := [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 4 * u * (1 - u) * 0.9, a[2] + (b[2] - a[2]) * u]; wires.append(Vector3(last[0], last[1], last[2])); wires.append(Vector3(v[0], v[1], v[2]))
		var x: float = v[0] - last[0]; var y: float = v[1] - last[1]; var z: float = v[2] - last[2]; var l := sqrt(x * x + y * y + z * z); x /= l; y /= l; z /= l; var w := sqrt(z * z + x * x); var rx := z / w; var rz := -x / w
		k.walls.append_array([(last[0] + v[0]) * 0.5, (last[1] + v[1]) * 0.5, (last[2] + v[2]) * 0.5, 0.01, 0.01, l / 2, rx, 0, rz, y * rz, z * rx - x * rz, -y * rx, x, y, z, l / 2, k.kinds.find("wire")]); k.wall_count += 1; last = v
