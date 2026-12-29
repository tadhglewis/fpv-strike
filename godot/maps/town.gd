class_name MapTown
## The real streets round the house in town: neighbours from their mapped outlines, back fences, letterboxes, kerbs. Heights, materials, windows and roofs are plausible guesses.
const W := "wall"
var k: MapKit; var g: MapGround; var shades: Array; var town: Array; var HOME: Array; var fences: Array; var lanes: Array
var _lines: Array = []; var _lot: Array = [[-11.9, -4.1], [9.2, -17.0], [19.7, 0.2], [-1.4, 13.1]] # the house's own title: front at the drive, back, back at the side street, and the street corner

func _init(kit: MapKit, ground: MapGround, shade: Array) -> void:
	k = kit; g = ground; shades = shade; town = g.map.town; HOME = g.map.house; fences = g.map.fences; lanes = g.map.lanes
	for i in lanes.size():
		var p: Array = lanes[i].pts
		for j in range(1, p.size()): var a: Array = p[j - 1]; var b: Array = p[j]; _lines.append([i, a, b, lanes[i].width / 2.0, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, hyp(a[0] - b[0], a[1] - b[1]) / 2])
	for i in town.size(): var d := hyp(town[i].r[0] - HOME[0], town[i].r[1] - HOME[1]); _building(i, 0 if d < 120 else 1 if d < 260 else 2)
	k.home(); var drives := _frontages(); k.home(); drives.append(_garden()); k.home(); _fences(drives); _kerbs(drives)

static func hyp(a: float, b: float) -> float: return sqrt(a * a + b * b)
static func inside(p: Array, x: float, z: float) -> bool:
	var o := false; var j := p.size() - 1
	for i in p.size():
		if (p[i][1] > z) != (p[j][1] > z) and x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]: o = not o
		j = i
	return o
## Metres to a line between two points
static func toward(x: float, z: float, a: Array, b: Array) -> float:
	var dx: float = b[0] - a[0]; var dz: float = b[1] - a[1]; var l := dx * dx + dz * dz; var t := clampf(((x - a[0]) * dx + (z - a[1]) * dz) / (l if l else 1.0), 0, 1); return hyp(a[0] + dx * t - x, a[1] + dz * t - z)
## Metres from the edge of the nearest street, negative on it, or 60 if none is that close. `skip` leaves one street out, `least` leaves out narrow ones.
func kerbside(x: float, z: float, skip := -1, least := 0.0) -> float:
	var d := 60.0
	for l: Array in _lines:
		if l[0] == skip or l[3] * 2 < least: continue
		var q: float = d + l[3] + l[6]; var u: float = x - l[4]; var v: float = z - l[5]
		if u * u + v * v <= q * q: d = minf(d, toward(x, z, l[1], l[2]) - l[3])
	return d
static func local(R: Array, px: float, pz: float) -> Array: var u: float = px - R[0]; var v: float = pz - R[1]; var c := cos(R[4]); var s := sin(R[4]); return [u * c - v * s, u * s + v * c]
static func world(R: Array, u: float, v: float) -> Array: var c := cos(R[4]); var s := sin(R[4]); return [R[0] + u * c + v * s, R[1] - u * s + v * c]
static func on(R: Array, x: float, z: float, room: float) -> bool:
	var q: float = (R[2] + R[3]) / 2 + room * 1.5
	if absf(x - R[0]) > q or absf(z - R[1]) > q: return false
	var p := local(R, x, z); return absf(p[0]) < R[2] / 2 + room and absf(p[1]) < R[3] / 2 + room
## Whether a building other than `but` covers a point
func taken(x: float, z: float, room: float, but := -1) -> bool:
	if on(HOME, x, z, room): return true
	for i in town.size():
		if i != but and on(town[i].r, x, z, room) and (room > 0 or inside(town[i].p, x, z)): return true
	return false
static func split(length: float, most: float) -> Array:
	var n := maxi(1, ceili(length / most)); var o := []
	for i in n: o.append([-length / 2 + (i + 0.5) * length / n, length / n])
	return o
## Rectangles, overlapping where wings meet, that cover an outline whose walls run along the axes
static func wings(p: Array) -> Array:
	var cut := [[], []]
	for a in 2:
		var v := p.map(func(q: Array) -> float: return q[a]); v.sort()
		for q: float in v:
			if cut[a].is_empty() or q - cut[a][-1] > 0.9: cut[a].append(q)
	var X: Array = cut[0]; var Z: Array = cut[1]; var nx := X.size() - 1; var nz := Z.size() - 1; var full := {}; var done := {}; var out := []
	for j in nz:
		for i in nx:
			var n := 0
			for u: float in [0.25, 0.5, 0.75]:
				for v: float in [0.25, 0.5, 0.75]: n += int(inside(p, X[i] + (X[i + 1] - X[i]) * u, Z[j] + (Z[j + 1] - Z[j]) * v))
			if n >= 5: full[j * nx + i] = true
	for _guard in 8:
		var best := []
		for i in nx:
			for j in nz:
				var end := nz; var e := i
				while e < nx and full.has(j * nx + e):
					var f := j
					while f < end and full.has(f * nx + e): f += 1
					end = f; var cells := []; var gain := 0.0
					for b in range(j, end):
						for a in range(i, e + 1):
							cells.append(b * nx + a)
							if not done.has(b * nx + a): gain += (X[a + 1] - X[a]) * (Z[b + 1] - Z[b])
					var w: float = X[e + 1] - X[i]; var d: float = Z[end] - Z[j]
					if gain > (best[0] if best else 0.0) + 0.01 or (best and absf(gain - best[0]) < 0.01 and w * d > best[1][2] * best[1][3] + 0.01): best = [gain, [(X[i] + X[e + 1]) / 2, (Z[j] + Z[end]) / 2, w, d], cells]
					e += 1
		if best.is_empty() or best[0] < 3: break
		out.append(best[1])
		for c: int in best[2]: done[c] = true
	return out

# ---- roofs
## One sloping face: `half` its half-width at the eave and `top` at the ridge, falling away towards `turn`
func _slope(m: String, cx: float, cz: float, turn: float, half: float, top: float, out: float, inn: float, y0: float, y1: float) -> void:
	var c := cos(turn); var s := sin(turn)
	var at := func(u: float, v: float, y: float) -> Vector3: return Vector3(u * c + v * s, y, -u * s + v * c)
	var up := [at.call(-half, out, y0), at.call(half, out, y0), at.call(top, inn, y1)]
	if top > 0.05: up.append(at.call(-top, inn, y1))
	var n: Vector3 = (up[1] - up[0]).cross(up[2] - up[0]).normalized() * -0.09; var dn := up.map(func(p: Vector3) -> Vector3: return p + n); var q := PackedVector3Array(); var N := up.size()
	for i in range(1, N - 1): q.append_array([up[0], up[i], up[i + 1], dn[0], dn[i + 1], dn[i]])
	for i in N: var j := (i + 1) % N; q.append_array([up[i], dn[i], dn[j], up[i], dn[j], up[j]])
	k.shape(m, q, [], cx, 0, cz); var v := (out + inn) / 2; k.wall((half + top) * 0.98, 0.14, hyp(out - inn, y1 - y0), cx + v * s, (y0 + y1) / 2, cz + v * c, W, atan2(y1 - y0, out - inn), turn)
func _hip(m: String, R: Array, y: float, steep: float, over: float) -> void:
	var w: float = R[2] / 2 + over; var D: float = R[3] / 2 + over; var a := minf(w, D); var y0 := y - over * steep + 0.12
	for i in 4: var half := D if i % 2 else w; var out := w if i % 2 else D; _slope(m, R[0], R[1], i * PI / 2, half, maxf(0, half - a), out, out - a, y0, y0 + a * steep)
func _gable(m: String, wall: String, R: Array, y: float, steep: float, over: float, trim: bool) -> void:
	var x: float = R[0]; var z: float = R[1]; var long: bool = R[2] >= R[3]; var far := maxf(R[2], R[3]); var L := far + over; var half := minf(R[2], R[3]) / 2; var a := atan(steep); var rise := half * steep; var s := (half + over) / cos(a)
	var put := func(mt: String, l: float, h: float, t: float, u: float, yy: float, v: float, tilt: float, solid := "") -> void:
		if long: k.box(mt, l, h, t, x + u, yy, z + v, tilt, 0, 0, solid)
		else: k.box(mt, t, h, l, x + v, yy, z + u, 0, 0, -tilt, solid)
	for e: int in [-1, 1]:
		for q: Array in split(L, 9): put.call(m, q[1], 0.09, s, q[0], y + rise - s / 2 * sin(a) + 0.12, e * s / 2 * cos(a), e * a, W)
		if trim: put.call("white", L, 0.13, 0.06, 0, y - over * steep + 0.04, e * (half + over), 0)
	var end := Transform3D(Basis(), Vector3(0, 0, -0.075)) * MapKit.wedge(half * 2, rise, 0.15)
	if long: end = MapKit.quarter(end)
	for e: int in [-1, 1]:
		var u := e * (far / 2 - 0.08); var px := x + (u if long else 0.0); var pz := z + (0.0 if long else u); k.shape(wall, end, [], px, y, pz)
		for q: Array in [[0.72, 0.25], [0.28, 0.72]]: var l: float = half * 2 * q[0]; k.wall(0.15 if long else l, rise * 0.46, l if long else 0.15, px, y + rise * q[1], pz)

# ---- one building from its outline
## tier 0 is close to the house and gets real openings, boards and rooms. 2 is far off.
func _building(id: int, tier: int) -> void:
	var p: Array = town[id].p; var R: Array = town[id].r; var r := Rand.Rng.new(9100 + id * 7); var A := 0.0; var hi := -1e9; var lowest := 1e9; var spots := [[R[0], R[1]]]
	for i in p.size(): var b: Array = p[(i + 1) % p.size()]; A += (p[i][0] * b[1] - b[0] * p[i][1]) / 2; spots.append(p[i]); spots.append([(p[i][0] + b[0]) / 2, (p[i][1] + b[1]) / 2])
	for q: Array in spots: var y := g.height(q[0], q[1]); hi = maxf(hi, y); lowest = minf(lowest, y)
	var Y := hi + 0.18; var low := lowest - Y - 0.35; var plain: bool = A / (R[2] * R[3]) > 0.9; var q: Array = [[-R[2] / 2, -R[3] / 2], [R[2] / 2, -R[3] / 2], [R[2] / 2, R[3] / 2], [-R[2] / 2, R[3] / 2]] if plain else p.map(func(v: Array) -> Array: return local(R, v[0], v[1])); var bits := [[0.0, 0.0, R[2], R[3]]] if plain else wings(q)
	if bits.is_empty(): bits = [[0.0, 0.0, R[2] * 0.8, R[3] * 0.8]]
	var shed := A < 45; var big := A > 350; var works := big and r.next() < 0.55; var pick := r.next(); var wall: String
	if shed: wall = "corrugated" if pick < 0.7 else "shutter"
	elif big: wall = "corrugated" if works else "brick" if pick < 0.6 else "stucco"
	else: wall = "brick" if pick < 0.46 else "shutter" if pick < 0.64 else "white" if pick < 0.78 else "stucco" if pick < 0.9 else "plaster"
	var boards := not big and not shed and wall in ["shutter", "white"]; var H := 2.3 if shed else 4.4 + r.next() * 1.6 if works else 3.9 + r.next() * 0.8 if big else 2.65 + r.next() * 0.35; var T := 0.12 if boards or wall == "corrugated" else 0.22; var near := tier < 2; var roof := "corrugated"; var parapet := big and not works
	if not big and not shed:
		if r.next() < (0.12 if boards else 0.62): roof = "tiles" if r.next() < 0.6 else "slate"
		elif r.next() >= 0.75 and r.next() < 0.5: roof = "zinc"
	k.place(R[0], Y, R[1], R[4]); k.begin()
	for i in bits.size(): var b: Array = bits[i]; k.box("floor", b[2], 0.03 - low - i * 0.008, b[3], b[0], (low + 0.03 - i * 0.008) / 2, b[1], 0, 0, 0, W)
	var N := q.size(); var ln := func(i: int) -> float: return hyp(q[(i + 1) % N][0] - q[i][0], q[(i + 1) % N][1] - q[i][1])
	var best := func(s: int) -> int:
		var b := -1
		for i in N:
			if (q[i][0] - q[(i + 1) % N][0]) / ln.call(i) * s > 0.7 and (b < 0 or ln.call(i) > ln.call(b)): b = i
		return b
	var front: int = best.call(1); var back: int = best.call(-1)
	for i in N:
		var v: Array = q[i]; var w: Array = q[(i + 1) % N]; var L: float = ln.call(i)
		if L < 0.12: continue
		var dx: float = (w[0] - v[0]) / L; var dz: float = (w[1] - v[1]) / L; var ry := -atan2(dz, dx)
		var put := func(m: String, a: float, b: float, lo: float, top: float, o: float, th: float, solid := "", tilt := 0.0) -> void: var u := (a + b) / 2; k.box(m, b - a, top - lo, th, v[0] + dx * u + dz * o, (lo + top) / 2, v[1] + dz * u - dx * o, tilt, ry, 0, solid)
		var seg := func(a: float, b: float, lo: float, top: float) -> void:
			if b - a < 0.03 or top - lo < 0.03: return
			for s: Array in split(b - a, 8): var c: float = (a + b) / 2 + s[0]; put.call(wall, c - s[1] / 2, c + s[1] / 2, lo, top, -T / 2, T, W)
			if boards and tier == 0:
				var n := maxi(1, roundi((top - lo) / 0.21)); var e := (top - lo) / n
				for j in n: put.call(wall, a, b, lo + j * e, lo + (j + 1) * e + 0.012, 0.012, 0.02, "", 0.08)
		put.call("wood" if boards else "concrete" if wall == "corrugated" else wall, 0.01, L - 0.01, low, 0.02, -T / 2 - 0.02, T); var top := H + 0.9 if parapet else H; var holes := []
		if shed or works:
			if i == front and L > 3:
				var n := clampi(floori(L / 9), 1, 3) if works else 1; var dw := minf(4.0 if works else 2.6, L - 0.8)
				for j in n: var c := L * (j + 0.5) / n; holes.append([c - dw / 2, c + dw / 2, 0.0, minf(H - 0.5, 3.6 if works else 2.05), true])
		else:
			var n := mini(12, floori((L - 0.7) / (4.2 if big else 3.1) + 0.35)); var entry := n >> 1 if i == front else 0 if i == back else -1
			for j in n:
				var c := L * (j + 0.5) / n
				if j == entry and not (big and i == back and L < 6): var hw := 0.9 if big else 0.45; holes.append([c - hw, c + hw, 0.0, 2.1, true])
				elif i == front and big: holes.append([c - 1.4, c + 1.4, 0.45, 2.6, false])
				elif r.next() < (0.4 if big else 0.88): var hw := minf(L * 0.3, 0.9 if r.next() < 0.3 else 0.6); holes.append([c - hw, c + hw, 0.85, 2.1, false])
		if near:
			var c := 0.0
			for h: Array in holes: seg.call(c, h[0], 0, top); seg.call(h[0], h[1], 0, h[2]); seg.call(h[0], h[1], h[3], top); c = h[1]
			seg.call(c, L, 0, top)
		else:
			for s: Array in split(L - 0.008, 9): put.call(wall, L / 2 + s[0] - s[1] / 2, L / 2 + s[0] + s[1] / 2, 0, top, -T / 2, T, W)
		for h: Array in holes: # frames, then glass or a door
			var a: float = h[0]; var b: float = h[1]; var lo: float = h[2]; var up: float = h[3]; var o := -T * 0.55 if near else 0.02
			if h[4]:
				put.call("zinc" if works or shed else "wood" if r.next() < 0.5 else "white", a, b, lo, up, o, 0.05, W if near else "")
				if not near: continue
			elif near: put.call("glass", a, b, lo, up, o, 0.02, W); var m := (a + b) / 2; put.call("white", m - 0.025, m + 0.025, lo, up, o + 0.01, 0.05); put.call("white", a - 0.05, b + 0.05, lo - 0.07, lo, 0.03, 0.12)
			else: put.call("white", a - 0.07, b + 0.07, lo - 0.07, up + 0.07, 0.01, 0.04); put.call("glass", a, b, lo, up, 0.02, 0.05); continue
			if tier == 0: put.call("white", a - 0.09, a, lo, up, 0.02, 0.06); put.call("white", b, b + 0.09, lo, up, 0.02, 0.06)
			put.call("white", a - 0.09, b + 0.09, up, up + 0.09, 0.02, 0.06)
	var steep := 0.09 + r.next() * 0.06 if big else 0.2 if shed else 0.4 + r.next() * 0.08 if roof in ["tiles", "slate"] else 0.36 + r.next() * 0.14; var hip := not big and not shed and (not plain or r.next() < 0.55); var over := 0.2 if big or shed else 0.5
	for i in bits.size():
		var b: Array = bits[i]; var x: float = b[0]; var z: float = b[1]; var w: float = b[2]; var d: float = b[3]; var lift := i * 0.012; var flat := func(m: String, thick: float, y: float) -> void:
			for s: Array in split(w, 9):
				for e: Array in split(d, 9): k.box(m, s[1], thick, e[1], x + s[0], y, z + e[0], 0, 0, 0, W)
		if parapet: flat.call("corrugated", 0.12, H + 0.02 + lift)
		else:
			if not big and not shed: flat.call("plaster", 0.09, H + 0.03 + lift)
			if hip: _hip(roof, b, H + lift, steep, over)
			else: _gable(roof, wall if boards or wall == "corrugated" else "white" if r.next() < 0.4 else wall, b, H + lift, steep, over, near)
		if big:
			var nx := floori((w - 4) / 8); var nz := floori((d - 4) / 8)
			for e in nx:
				for f in nz: var u := (e + 0.5) / nx - 0.5; var v := (f + 0.5) / nz - 0.5; var h := H if parapet else H + (minf(w, d) / 2 - absf(v * d if w >= d else u * w)) * steep; k.box("steel", 0.2, h, 0.2, x + u * w, h / 2, z + v * d, 0, 0, 0, W)
		elif not shed and near and i == 0: # rooms
			var rail := func(across: bool, c: float, l: float) -> void:
				for s: Array in [[-l / 2, -0.45, 0.0], [0.45, l / 2, 0.0], [-0.45, 0.45, 2.1]]:
					if across: k.box("plaster", s[1] - s[0], H - s[2], 0.1, x + (s[0] + s[1]) / 2, (H + s[2]) / 2, z + c, 0, 0, 0, W)
					else: k.box("plaster", 0.1, H - s[2], s[1] - s[0], x + c, (H + s[2]) / 2, z + (s[0] + s[1]) / 2, 0, 0, 0, W)
			rail.call(w >= d, (r.next() - 0.5) * 1.4, maxf(w, d) - T * 2.2)
			if tier == 0: rail.call(w < d, maxf(w, d) * 0.17, minf(w, d) - T * 2.2)
		var s := world(R, x, z); shades.append({"x": s[0], "z": s[1], "r": minf(w, d) * 0.6, "h": H + (0.9 if parapet else minf(w, d) / 2 * steep)})
	if not big and not shed:
		var b: Array = bits[0]; var x: float = b[0]; var z: float = b[1]; var w: float = b[2]; var d: float = b[3]; var long := w >= d
		if r.next() < 0.4: var u := (r.next() - 0.5) * 0.5 * maxf(w, d); var h := minf(w, d) / 2 * steep; k.box("brick", 0.6, h + 0.8, 0.6, x + (u if long else 0.5), H + 0.08 + (h + 0.8) / 2, z + (0.5 if long else u), 0, 0, 0, W)
		const vd := 1.9; var vw := w * (0.96 if r.next() < 0.5 else 0.6); var free: bool = [-0.5, 0.0, 0.5].all(func(f: float) -> bool: var s := world(R, x + f * vw, z + d / 2 + vd + 0.3); return not taken(s[0], s[1], 0.3, id) and kerbside(s[0], s[1]) > 1)
		if plain and near and free and vw > 3.5 and r.next() < 0.6: # verandah or porch along the front, under the eave
			var n := maxi(1, roundi(vw / 2.6)); var z0 := d / 2; var ey := H - over * steep - 0.1; var fy := minf(ey - 0.12, 2.3); k.box("deck", vw, 0.02 - low, vd, 0, (0.02 - low) / 2 + low, z0 + vd / 2, 0, 0, 0, W)
			for i in n + 1: k.box("white", 0.1, fy, 0.1, -vw / 2 + 0.06 + i * (vw - 0.12) / n, fy / 2, z0 + vd - 0.12, 0, 0, 0, W)
			k.box("white", vw, 0.14, 0.08, 0, fy - 0.05, z0 + vd - 0.12); k.box("corrugated", vw + 0.2, 0.05, hyp(vd, ey - fy) + 0.1, 0, (fy + ey) / 2 + 0.05, z0 + vd / 2, atan2(ey - fy, vd), 0, 0, W)
	k.end()

# ---- between the buildings
## A strip laid on the ground in short lengths from a to b
func _strip(m: String, a: Array, b: Array, w: float, up: float, thick: float, step: float, keep := Callable()) -> void:
	var L := hyp(b[0] - a[0], b[1] - a[1]); var n := maxi(1, roundi(L / step)); var ry := atan2(b[0] - a[0], b[1] - a[1])
	var f := func(q: float) -> Array: return [a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n]
	for i in n:
		var p: Array = f.call(i); var q: Array = f.call(i + 1); var c: Array = f.call(i + 0.5)
		if keep.is_valid() and not keep.call(c[0], c[1]): continue
		var y0 := g.height(p[0], p[1]); var y1 := g.height(q[0], q[1]); k.box(m, w, thick, hyp(L / n, y1 - y0) + 0.02, c[0], (y0 + y1) / 2 + up - thick / 2, c[1], -atan2(y1 - y0, L / n), ry)
## Drives and letterboxes for the house and what stands near it. Gives each drive's ends, the last on the street.
func _frontages() -> Array:
	var drives := []
	for i in town.size():
		var b: Dictionary = town[i]; var a := 0.0
		for e in b.p.size(): var u: Array = b.p[e]; var v: Array = b.p[(e + 1) % b.p.size()]; a += (u[0] * v[1] - v[0] * u[1]) / 2
		if a > 60 and a < 350 and hyp(b.r[0] - HOME[0], b.r[1] - HOME[1]) < 120: _drive(b.r, i, Rand.Rng.new(4100 + i), drives)
	return drives
func _drive(R: Array, id: int, r: Rand.Rng, drives: Array) -> void:
	var first := 1 if r.next() < 0.5 else -1
	for s: Array in [[first, false], [-first, false], [first, true], [-first, true]]: # a side clear of fences if there is one, beside the building and straight out to the street
		var u: float = s[0] * (R[2] / 2 + 1.9); var v0: float = -R[3] / 2 + minf(R[3] * 0.6, 5); var v := v0; var met := false
		while v < R[3] / 2 + 42:
			var p := world(R, u, v); var x: float = p[0]; var z: float = p[1]
			if taken(x, z, 1.5, id) or (not s[1] and fences.any(func(f: Array) -> bool: return toward(x, z, f[0], f[1]) < 1.45)): break
			if kerbside(x, z, -1, 5) < 0.1: met = true; break
			v += 0.5
		if not met: continue
		var end := world(R, u, v); _strip("concrete" if r.next() < 0.5 else "floor", world(R, u, v0), end, 2.7, 0.05, 0.16, 2.5); drives.append([world(R, u, v0), end]); var p := world(R, u - s[0] * 2.1, v - 3.2)
		if kerbside(p[0], p[1]) < 1 or taken(p[0], p[1], 0.5): return
		k.place(p[0], g.height(p[0], p[1]), p[1], R[4]); k.begin(); k.box("wood", 0.09, 1.25, 0.09, 0, 0.4, 0, 0, 0, 0, W); k.box("zinc" if r.next() < 0.5 else "brick", 0.3, 0.26, 0.4, 0, 1.13, 0, 0, 0, 0, W); k.end(); k.home(); return
static func _go(p: Array, d: Array, m: float, e := [0.0, 0.0], n := 0.0) -> Array: return [p[0] + d[0] * m + e[0] * n, p[1] + d[1] * m + e[1] * n]
static func _way(p: Array, q: Array) -> Array: var L := hyp(q[0] - p[0], q[1] - p[1]); return [L, [(q[0] - p[0]) / L, (q[1] - p[1]) / L]]
## Breakable lengths of something, each in its own frame: x along it, up from the ground
func _run(p: Array, q: Array, step: float, draw: Callable) -> void:
	var e := _way(p, q); var d: Array = e[1]; var n := maxi(1, roundi(e[0] / step)); var l: float = e[0] / n
	for i in n:
		var a := _go(p, d, i * l); var b := _go(p, d, (i + 1) * l); var c := _go(p, d, (i + 0.5) * l); var y0 := g.height(a[0], a[1]); var y1 := g.height(b[0], b[1])
		k.place(c[0], (y0 + y1) / 2, c[1], -atan2(d[1], d[0])); k.begin(-absf(y1 - y0) / 2); draw.call(l, atan2(y1 - y0, l)); k.end()
	k.home()
func _sheet(l: float, rz: float) -> void:
	const h := 1.75; var n := roundi(l / 0.2)
	for i in n: var u := -l / 2 + (i + 0.5) * l / n; k.box("cream", l / n + 0.012, h, 0.02, u, h / 2 + tan(rz) * u, 0.008 if i % 2 else -0.004)
	k.wall(l, h, 0.08, 0, h / 2, 0, W, 0, 0, rz)
	for y: float in [0.06, h]: k.box("cream", l, 0.07, 0.07, 0, y, 0, 0, 0, rz)
	k.box("cream", 0.08, h + 0.3, 0.08, -l / 2, h / 2 - 0.12, 0)
func _iron(l: float, rz: float) -> void:
	const w := 0.028; const H := 0.82
	var bar := func(x: float, y: float, a: float, b: float) -> void: k.box("charcoal", a, b, w, x, y, 0, 0, 0, rz)
	k.box("charcoal", 0.06, H + 0.35, 0.06, -l / 2, H / 2 - 0.12, 0, 0, 0, 0, W); bar.call(0, H - 0.03, l, w); bar.call(0, 0.12, l, w); k.wall(l, H, 0.05, 0, H / 2, 0, W, 0, 0, rz)
	for q: Array in [[-0.27, 0.36], [0.05, 0.54], [0.33, 0.36]]: var x: float = q[0] * l; var y: float = q[1]; var a := l * 0.27; const b := 0.27; bar.call(x, y - b / 2, a, w); bar.call(x, y + b / 2, a, w); bar.call(x - a / 2, y, w, b); bar.call(x + a / 2, y, w, b)
	for u: float in [-0.38, -0.1, 0.2, 0.42]: bar.call(u * l, 0.17, w, 0.11); bar.call(u * l, 0.73, w, 0.12)
## The garden round the house, from street photos: hedge, patterned metal fence, cream sheet fence, drive, path, lamp and letterbox. Gives the drive.
func _garden() -> Array:
	var A: Array = _lot[0]; var B: Array = _lot[1]; var C: Array = _lot[2]; var D: Array = _lot[3]; var r := Rand.Rng.new(1500); var front := _way(A, D); var side := _way(D, C); var deep := _way(A, B); var inward: Array = deep[1]; var up := [-front[1][0], -front[1][1]]; var turn := _go(D, side[1], 16.6, up, 0.15)
	var leaves := func(l: float, _s: float) -> void:
		k.box("hedge", l, 0.6, 0.46, 0, 0.29, 0, 0, 0, 0, W)
		for i in 90: var s := 0.07 + r.next() * 0.07; var top := r.next() < 0.45; var u := (r.next() - 0.5) * 0.5; var x := (r.next() - 0.5) * l; var y := 0.6 if top else 0.05 + r.next() * 0.55; var ry := r.next() * 3; var rx := r.next() * 3; k.box("hedge", s, s * 0.8, s, x, y, u if top else -0.24 if u < 0 else 0.24, rx, ry, r.next() * 3)
	_run(_go(A, front[1], 4.4, inward, 0.45), _go(A, front[1], front[0] - 0.4, inward, 0.45), 1, leaves); _run(_go(A, front[1], 4.4, inward, 1), _go(A, front[1], front[0] - 0.6, inward, 1), 2.4, _iron); _run(_go(D, side[1], 2.2, up, 0.15), turn, 2.4, _iron)
	_run(turn, C, 2.4, _sheet); _run(C, B, 2.4, _sheet); _run(_go(A, deep[1], 8), B, 2.4, _sheet); _run(world(HOME, 4.75, -6.4), turn, 2.4, _sheet); _run(world(HOME, -8.3, 3.7), world(HOME, -4.7, 3.7), 1.8, _sheet)
	var mouth := _go(A, front[1], 2.4); var drive := [_go(mouth, deep[1], 9), _go(mouth, deep[1], -5.5)]
	_strip("concrete", drive[0], drive[1], 3.1, 0.06, 0.16, 2.2, func(x: float, z: float) -> bool: return not on(HOME, x, z, -0.1)); _strip("concrete", world(HOME, 5.4, 4.6), _go(D, side[1], 1.5, up, -1), 1.1, 0.06, 0.16, 1.4)
	# Footpaths along both streets, outside the title
	_strip("concrete", _go(A, front[1], -2, inward, -0.9), _go(D, front[1], 2.2, inward, -0.9), 1.3, 0.05, 0.14, 2.2); _strip("concrete", _go(D, side[1], -2, up, -1.1), _go(C, side[1], 3, up, -1.1), 1.3, 0.05, 0.14, 2.2)
	var p := world(HOME, -4.95, 7.75); k.place(p[0], g.height(p[0], p[1]), p[1], HOME[4]); k.begin(); k.bar("charcoal", 0.09, 0.5, 0, 0.2, 0, 10); k.bar("charcoal", 0.04, 1.7, 0, 1.2, 0, 8); k.wall(0.1, 2.2, 0.1, 0, 1.1, 0); k.box("glass", 0.17, 0.26, 0.17, 0, 2.16, 0); k.box("charcoal", 0.25, 0.05, 0.25, 0, 2.31, 0); k.end()
	p = _go(A, front[1], 4.7, inward, 1.2); k.place(p[0], g.height(p[0], p[1]), p[1], HOME[4]); k.begin(); k.box("charcoal", 0.09, 1.2, 0.09, 0, 0.45, 0, 0, 0, 0, W); k.box("charcoal", 0.3, 0.24, 0.42, 0, 1.12, 0, 0, 0, 0, W)
	for s: int in [-1, 1]: k.box("charcoal", 0.2, 0.02, 0.46, s * 0.08, 1.29, 0, 0, 0, -s * 0.55)
	k.end(); return drive
## Back and side fences on title boundaries: low in front gardens, full height behind
func _fences(drives: Array) -> void:
	var own := func(p: Array) -> bool: return _lot.any(func(q: Array) -> bool: return hyp(p[0] - q[0], p[1] - q[1]) < 0.6)
	for f in fences.size():
		var a: Array = fences[f][0]; var b: Array = fences[f][1]
		if own.call(a) and own.call(b): continue
		var r := Rand.Rng.new(700 + f); var L := hyp(b[0] - a[0], b[1] - a[1]); var n := maxi(1, roundi(L / 2.4)); var l := L / n; var iron := r.next() < 0.4; var m := "bark"
		if iron: m = "corrugated" if r.next() < 0.6 else "zinc"
		if L < 0.8: continue
		for i in n:
			var ends := [0.0, 0.25, 0.5, 0.75, 1.0].map(func(q: float) -> Array: return [a[0] + (b[0] - a[0]) * ((i + q) / n), a[1] + (b[1] - a[1]) * ((i + q) / n)])
			if ends.any(func(e: Array) -> bool: return taken(e[0], e[1], 0.35) or kerbside(e[0], e[1]) < 0.8 or drives.any(func(d: Array) -> bool: return toward(e[0], e[1], d[0], d[1]) < 1.45)): continue
			var y0 := g.height(ends[0][0], ends[0][1]); var y1 := g.height(ends[4][0], ends[4][1]); var y := (y0 + y1) / 2; var rz := atan2(y1 - y0, l); var low := ends.any(func(e: Array) -> bool: return kerbside(e[0], e[1], -1, 5) < 11); var h := 0.95 if low else 1.7; var e := hyp(l, y1 - y0)
			k.place(ends[2][0], y, ends[2][1], -atan2(b[1] - a[1], b[0] - a[0])); k.begin(-absf(y1 - y0) / 2)
			if not iron and hyp(ends[2][0] - HOME[0], ends[2][1] - HOME[1]) < 65:
				var c := roundi(e / 0.16)
				for j in c:
					var u := -l / 2 + (j + 0.5) * l / c; k.box(m, l / c - 0.008, h + (r.next() - 0.5) * 0.05, 0.02, u, u * (y1 - y0) / l + h / 2 - 0.02, 0.03)
					if not j: k.wall(e, h, 0.08, 0, h / 2, 0, W, 0, 0, rz)
			else: k.box(m, e, h, 0.04, 0, h / 2 - 0.03, 0.02, 0, 0, rz, W)
			k.box("wood", 0.1, h + 0.25, 0.1, -l / 2, y0 - y + h / 2 - 0.12, -0.05)
			for q: float in ([0.6] if low else [0.35, 1.35]): k.box("wood", e, 0.07, 0.04, 0, q, -0.03, 0, 0, rz)
			k.end()
	k.home()
func _kerbs(drives: Array) -> void:
	for i in lanes.size():
		var s: Dictionary = lanes[i]
		if not s.paved or s.width < 6: continue
		for j in range(1, s.pts.size()):
			var a: Array = s.pts[j - 1]; var b: Array = s.pts[j]; var L := hyp(b[0] - a[0], b[1] - a[1])
			if toward(HOME[0], HOME[1], a, b) > 190: continue
			for e: int in [-1, 1]:
				var o: float = e * (s.width / 2 + 0.08) / (L if L else 1.0); var nx: float = -(b[1] - a[1]) * o; var nz: float = (b[0] - a[0]) * o
				_strip("concrete", [a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], 0.16, 0.12, 0.3, 3, func(x: float, z: float) -> bool: return hyp(x - HOME[0], z - HOME[1]) < 200 and kerbside(x, z, i, 5) > 0.2 and not drives.any(func(d: Array) -> bool: return hyp(d[1][0] - x, d[1][1] - z) < 2.4))
