class_name MapProps
## The loose things lying about a map: barrels, crates, old tyres, wrecked cars, boulders
const SOLID := {"covered_car": [1.8, 1.4, 4.3], "concrete_road_barrier": [1.54, 0.83, 0.6], "barrel_03": [0.6, 0.93, 0.6], "Barrel_01": [0.56, 0.88, 0.56], "wooden_military_crate": [1.24, 0.46, 0.5], "old_military_crate": [1.8, 0.3, 0.98], "portable_generator": [0.8, 0.57, 0.56], "boulder_01": [1.1, 0.8, 1.5]}
var g: MapGround; var r: Rand.Rng; var spots := {} # model -> [[x, z, turn, size], ...]
func _init(ground: MapGround) -> void:
	g = ground; var m := g.map; r = Rand.Rng.new(int(m.seed) + 44)
	for b: Dictionary in m.buildings: _round(b)
	for f: Dictionary in m.flats:
		for i in ceili(f.r / 6.0): var a := r.next() * 6.28; _put("Barrel_01" if r.next() < 0.5 else "old_military_crate", f.x + cos(a) * f.r * 0.8, f.z + sin(a) * f.r * 0.8, r.next() * 6.28)
	if not g.survey and not m.has("city") and g.roads.size(): _barriers(g.roads[0])
	for i in 90:
		var x := (r.next() - 0.5) * 1700; var z := (r.next() - 0.5) * 1700
		if g.road_away(x, z) > 4 and not (m.has("city") and z < 700): var ry := r.next() * 6; _put("boulder_01", x, z, ry, 0.5 + r.next() * 1.3)
func _put(id: String, x: float, z: float, turn: float, size := 1.0) -> void:
	if g.map.get("peace", false) and (id.contains("military") or id.contains("ammo") or id.contains("green")): return
	if not spots.has(id): spots[id] = []
	spots[id].append([x, z, turn, size])
func _round(b: Dictionary) -> void:
	var w: float = b.get("w", 11.0) / 2; var d: float = b.get("d", 8.0) / 2; var c := cos(b.yaw); var s := sin(b.yaw)
	var at := func(u: float, v: float) -> Array: return [b.x + c * u + s * v, b.z - s * u + c * v]
	var beside := func(id: String, n: int, off := 1.0) -> void:
		for i in n: var side := -1 if r.next() < 0.5 else 1; var u := side * (w + off + r.next() * 0.8); var p: Array = at.call(u, (r.next() - 0.5) * d * 1.6); _put(id, p[0], p[1], r.next() * 6.28)
	match b.kind:
		"house", "ruin":
			if r.next() < 0.45: var p: Array = at.call(w + 3.2, d + 1); _put("covered_car", p[0], p[1], b.yaw + (r.next() - 0.5) * 0.4)
			if r.next() < 0.6: beside.call("barrel_03", 1 + int(r.next() * 2))
			if r.next() < 0.5: beside.call("old_tyre", 2)
			if r.next() < 0.4: beside.call("wooden_military_crate", 1)
			for i in 4: var u := (r.next() - 0.5) * w * 4.4; var p: Array = at.call(u, -d - 1 - r.next() * 2); var ry := r.next() * 6; _put("shrub_03", p[0], p[1], ry, 1.6 + r.next() * 1.6)
		"barn", "warehouse": beside.call("Barrel_01", 3); beside.call("barrel_03", 3); beside.call("old_tyre", 4); beside.call("wooden_military_crate", 3, 1.4); beside.call("portable_generator", 1); beside.call("metal_jerrycan_green", 3)
		"bunker": beside.call("ammo_box", 4, 0.6); beside.call("old_military_crate", 2); beside.call("metal_jerrycan_green", 2)
## Concrete blocks in pairs on both sides of the main road
func _barriers(road: Dictionary) -> void:
	for i in range(40, road.pts.size() - 40, 190):
		var p: Array = road.pts[i]; var q: Array = road.pts[i + 1]; var a := atan2(q[0] - p[0], q[1] - p[1]); var o: float = road.width / 2 + 0.7
		for s: int in [-1, 1]:
			for k in 2: _put("concrete_road_barrier", p[0] + cos(a) * s * o + sin(a) * k * 2, p[1] - sin(a) * s * o + cos(a) * k * 2, a + 1.571 + (r.next() - 0.5) * 0.2)
## Where one stands, leaning with the ground
func spot(id: String, q: Array) -> Transform3D:
	var x: float = q[0]; var z: float = q[1]; var n := Vector3(g.height(x - 1, z) - g.height(x + 1, z), 2, g.height(x, z - 1) - g.height(x, z + 1)).normalized()
	return Transform3D(Basis(Quaternion(Vector3.UP, n)) * Basis(Vector3.UP, q[2]).scaled(Vector3.ONE * q[3]), Vector3(x, g.height(x, z) - (0.25 if id == "boulder_01" else 0.01), z))
## The walls you can hit
func walls(k: MapKit) -> void:
	for id: String in spots:
		if SOLID.has(id):
			var b: Array = SOLID[id]
			for q: Array in spots[id]: var s: float = q[3]; k.place(q[0], g.height(q[0], q[1]), q[1], q[2]); k.wall(b[0] * s, b[1] * s, b[2] * s, 0, b[1] * s / 2, 0, "prop")
	k.home()
