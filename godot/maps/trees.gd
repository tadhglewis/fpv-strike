class_name MapTrees
## Where every tree of a map stands, worked out from its land. Eight numbers each: x, y, z, size, turn, kind, height, crown.
enum { OAK, ASH, ASPEN, PINE, DEAD, BUSH, SPRUCE, BIRCH }
const TALL := [13.0, 15.0, 14.0, 18.0, 10.0, 2.4, 17.0, 12.0]
const HALF := 1024
var g: MapGround; var m: Dictionary; var all := PackedFloat64Array(); var crowns: Array
var _r: Rand.Rng; var _near := {}; var _big: Array = []; var _wires: Array = []; var _seed: int

func _init(ground: MapGround, crown: Array) -> void:
	g = ground; m = g.map; crowns = crown; _seed = int(m.seed); _r = Rand.Rng.new(_seed + 900)
	if g.survey: _measured()
	else: _grown()
func count() -> int: return all.size() / 8
func _add(x: float, z: float, kind: int, size := 0.0, tall := 0.0) -> void:
	var s := 0.72 + _r.next() * 0.62; var turn := _r.next() * 6.283
	if size > 0: s = size
	all.append_array([x, g.height(x, z) - 0.12, z, s, turn, kind, tall if tall > 0 else TALL[kind] * s, crowns[kind] * s])
static func _on(b: Dictionary, x: float, z: float, w: float, d: float, room: float) -> bool: var u: float = x - b.x; var v: float = z - b.z; var c := cos(b.yaw); var s := sin(b.yaw); return absf(u * c - v * s) < w / 2 + room and absf(u * s + v * c) < d / 2 + room

## Every tree where it was measured, as tall as it was. Ones under two and a half metres are scrub.
func _measured() -> void:
	var a := g.survey.trees; var P: Dictionary = m.pad; var planted: Array = m.get("planted", []); var town: Array = m.get("town", [])
	for i in range(0, a.size(), 3):
		var x := a[i]; var z := a[i + 1]; var h := a[i + 2]
		if MapGround.hyp(x - P.x, z - P.z) < 17 or (z < P.z and z > P.z - 120 and absf(x - P.x) < 14): continue
		if planted.any(func(q: Dictionary) -> bool: return MapGround.hyp(q.x - x, q.z - z) < 4) or m.buildings.any(func(b: Dictionary) -> bool: return _on(b, x, z, b.get("w", 11.0), b.get("d", 9.0), 2)): continue
		if town.any(func(t: Dictionary) -> bool: var q: Array = t.r; return absf(q[0] - x) < 40 and absf(q[1] - z) < 40 and _on({"x": q[0], "z": q[1], "yaw": q[4]}, x, z, q[2], q[3], 1.2)): continue
		var low := h < 2.6 or (h < 4.2 and _r.next() < 0.45); var kind := BUSH if low else OAK if _r.next() < 0.7 else ASH; _add(x, z, kind, clampf(h / 2, 0.45, 1.9) if low else h / TALL[kind] * 1.08)
	for q: Dictionary in planted: _add(q.x, q.z, int(q.sp), q.h / TALL[int(q.sp)], q.h)

static func _key(x: float, z: float) -> int: return floori((x + 4096) / 16) * 1024 + floori((z + 4096) / 16)
func _keep_off(x: float, z: float, r: float) -> void:
	for a in [-16, 0, 16]:
		for b in [-16, 0, 16]:
			var k := _key(x + a, z + b)
			if not _near.has(k): _near[k] = []
			_near[k].append(Vector3(x, z, r))
func _free(x: float, z: float) -> bool:
	var dx: float = x - m.pad.x; var dz: float = z - m.pad.z
	if dx * dx + dz * dz < 34 * 34 or (dz < 0 and dz > -170 and absf(dx) < 20 - dz * 0.12): return false # an open lane in front of the pad
	for b: Array in _big:
		if MapGround.hyp(b[0] - x, b[1] - z) < b[2]: return false
	for o: Vector3 in _near.get(_key(x, z), []):
		if MapGround.hyp(o.x - x, o.y - z) < o.z: return false
	for l: Array in _wires:
		var a: Array = l[0]; var b: Array = l[1]; var vx: float = b[0] - a[0]; var vz: float = b[1] - a[1]; var q := clampf(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz), 0, 1)
		if MapGround.hyp(a[0] + vx * q - x, a[1] + vz * q - z) < 3.5: return false
	return true
func _pick(x: float, z: float) -> int:
	var war := 0.0
	for c: Dictionary in m.craters: war = maxf(war, 1 - Rand.smooth(c.r * 0.5, c.r * 1.1, MapGround.hyp(c.x - x, c.z - z)))
	if _r.next() < 0.04 + war * 0.6: return DEAD
	if Rand.vnoise(x / 160, z / 160, _seed + 70) >= m.pine * 0.9: return int(_r.next() * 3)
	return (PINE if Rand.vnoise(x / 55, z / 55, 15) + Rand.hash2(x, z, 4) * 0.5 > 0.92 else SPRUCE) if _r.next() < 0.9 else ASH
func _grown() -> void:
	for q: Dictionary in g.roads:
		for p: Array in q.pts: _keep_off(p[0], p[1], q.width / 2.0 + 2.6)
	for t: Dictionary in m.trenches:
		for p: Array in t.pts: _keep_off(p[0], p[1], 5)
	for f: Dictionary in m.flats: _big.append([f.x, f.z, f.r + 3])
	for b: Dictionary in m.buildings: _big.append([b.x, b.z, MapGround.hyp(b.get("w", 11.0), b.get("d", 9.0)) * 0.6 + 3])
	for l: Array in m.poles:
		for i in range(1, l.size()): _wires.append([l[i - 1], l[i]])
	if g.plan:
		for q: Array in g.plan.trees: _add(q[0], q[1], ASH if q[3] < 0.36 else OAK if q[3] < 0.64 else BIRCH if q[3] < 0.915 else ASPEN if q[3] < 0.95 else SPRUCE, q[2])
	else: _hedgerows()
	for b: Dictionary in m.buildings:
		if b.kind != "house" and b.kind != "ruin": continue
		for k in 3:
			var a := _r.next() * 6.28; var q := 12 + _r.next() * 10; var x: float = b.x + cos(a) * q; var z: float = b.z + sin(a) * q
			if _free(x, z): _add(x, z, BUSH if _r.next() < 0.5 else _pick(x, z))
	# Woods past the edge, only ever seen from far off
	for k in 26000:
		if count() >= 22000: break
		var a := _r.next() * 6.283; var q := sqrt(1030.0 ** 2 + _r.next() * (3300.0 ** 2 - 1030.0 ** 2)); var x := cos(a) * q; var z := sin(a) * q
		if (g.plan and MapGround.level(x, z) > 0.02) or maxf(absf(x), absf(z)) < HALF + 6 or Rand.vnoise(x / 210, z / 210, _seed + 50) < 0.5 - m.forest * 0.25: continue
		_add(x, z, OAK if _pick(x, z) == DEAD else _pick(x, z)); all[all.size() - 5] *= 1.15; all[all.size() - 1] *= 1.15
## Lines of trees between the fields, and the woods
func _hedgerows() -> void:
	var z0 := -HALF + 6.0
	while z0 < HALF - 6:
		var x0 := -HALF + 6.0
		while x0 < HALF - 6:
			var x := x0 + (_r.next() - 0.5) * 3.6; var z := z0 + (_r.next() - 0.5) * 3.6; var edge := g.field(x, z).y; var wood := g.forest(x, z); x0 += 4.5
			var line := edge < 3.2 and Rand.vnoise(x / 170, z / 170, _seed + 60) > 0.46 and Rand.vnoise(x / 23, z / 23, 61) > 0.27
			if not (line or (wood > 0.5 and _r.next() < 0.62)):
				if edge < 4 and _r.next() < 0.05 and _free(x, z): _add(x, z, BUSH)
			elif _free(x, z): _add(x, z, BUSH if _r.next() < (0.3 if line else 0.12) else _pick(x, z))
		z0 += 4.5

## The soft shade trees and buildings lay on the ground far off, as a value for each metre (255 is full sun). sun points at it. blocks: {x, z, r, h}
static func shade(all: PackedFloat64Array, sun: Vector3, blocks: Array) -> PackedByteArray:
	var dx := -sun.x / maxf(0.12, sun.y); var dz := -sun.z / maxf(0.12, sun.y); var far := MapGround.hyp(dx, dz); var ux := dx / far if far else 0.0; var uz := dz / far if far else 0.0; far = far if far else 1.0; var blobs := []
	for i in range(0, all.size(), 8):
		var x := all[i]; var z := all[i + 2]
		if absf(x) > HALF or absf(z) > HALF: continue
		var c := maxf(0.7, all[i + 7]); var L := minf(all[i + 6] * 0.6 * far, 60); blobs.append([x + ux * L, z + uz * L, c * MapGround.hyp(1, far * 0.6), c, 0.3 if int(all[i + 5]) == DEAD else 0.85])
	for b: Dictionary in blocks: var L := minf(b.h * far, 60) / 2; blobs.append([b.x + ux * L, b.z + uz * L, b.r + L, b.r * 0.9, 0.9])
	# Each strip of ground 32 m deep on its own core
	var strips := []; strips.resize(64)
	for i in 64: strips[i] = []
	for b: Array in blobs:
		var Z := 1.25 * sqrt((b[2] * uz) ** 2 + (b[3] * ux) ** 2)
		for k in range(maxi(0, floori(b[1] - Z + HALF) >> 5), mini(63, floori(b[1] + Z + HALF) >> 5) + 1): strips[k].append(b)
	var out := []; out.resize(64)
	MapGround.rows(64, func(k: int) -> void:
		var o := PackedByteArray(); o.resize(2048 * 32); o.fill(255)
		for b: Array in strips[k]:
			var x: float = b[0]; var z: float = b[1]; var a: float = b[2]; var w: float = b[3]; var X := 1.25 * sqrt((a * ux) ** 2 + (w * uz) ** 2); var Z := 1.25 * sqrt((a * uz) ** 2 + (w * ux) ** 2)
			for j in range(maxi(k * 32, floori(z - Z + HALF)), mini(k * 32 + 31, floori(z + Z + HALF)) + 1):
				var pz := j - HALF - z
				for i in range(maxi(0, floori(x - X + HALF)), mini(2047, floori(x + X + HALF)) + 1):
					var px := i - HALF - x; var u := (px * ux + pz * uz) / a; var v := (-px * uz + pz * ux) / w; var q := u * u + v * v
					if q >= 1.5625: continue
					var l: float = 255 * (1 - b[4] * (1 - Rand.smooth(0.6, 1.25, sqrt(q)))); var e := (j - k * 32) * 2048 + i
					if l < o[e]: o[e] = int(l)
		out[k] = o)
	return MapGround.joined(out)
