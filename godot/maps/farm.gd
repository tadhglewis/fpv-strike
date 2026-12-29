class_name MapFarm
## An invented farm in the style of old Victorian farm buildings, and the measured house in town. Every board, sheet, stud and post is a part of its own, so each can break off and drop.
const W := "wall"
const WALL := "render" # the house in town, matched to street photos
const TRIM := "charcoal"
const ROOF := "cement"
var k: MapKit; var r: Rand.Rng
func _init(kit: MapKit, rand: Rand.Rng) -> void: k = kit; r = rand
func build(kind: String) -> void: call(kind)
static func gap(a: float, b: float, lo: float, hi: float, kind: String) -> Dictionary: return {"a": a, "b": b, "lo": lo, "hi": hi, "kind": kind}
static func hyp(a: float, b: float) -> float: return sqrt(a * a + b * b)
## Lengths of a to b left over once the gaps that cross the band lo to hi are taken out
static func clear(a: float, b: float, lo: float, hi: float, gaps: Array) -> Array:
	var out := [[a, b]]
	for g: Dictionary in gaps:
		if g.lo >= hi - 0.02 or g.hi <= lo + 0.02: continue
		var next := []
		for q: Array in out: next.append_array([q] if g.b <= q[0] or g.a >= q[1] else [[q[0], g.a], [g.b, q[1]]])
		out = next
	return out.filter(func(q: Array) -> bool: return q[1] - q[0] > 0.03)
## A box in a wall's own terms: u along it, y up, o outward from its centre line
func put(m: String, ax: String, x: float, z: float, u: float, y: float, o: float, length: float, h: float, t: float, solid := "", rx := 0.0, rz := 0.0) -> void:
	if ax == "x": k.box(m, length, h, t, x + u, y, z + o, rx, 0, rz, solid)
	else: k.box(m, t, h, length, x + o, y, z + u, rx, 0, rz, solid)
## A beam from a to b, `w` wide and `h` deep, level across its width
func beam(m: String, a: Array, b: Array, w: float, h: float, solid := "") -> void:
	var x: float = b[0] - a[0]; var y: float = b[1] - a[1]; var z: float = b[2] - a[2]; var L := sqrt(x * x + y * y + z * z); k.box(m, w, h, L, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, -asin(y / L), atan2(x, z), 0, solid)

## Timber-framed wall: studs and plates, cladding outside, lining inside. `out` is the side the weather is on.
func framed(ax: String, x: float, z: float, y: float, length: float, h: float, out: int, gaps: Array, clad: String, lined: bool) -> void:
	var L := length / 2; const D := 0.09
	var bx := func(m: String, u: float, yy: float, o: float, l: float, hh: float, t: float, solid := "", tilt := 0.0) -> void: put(m, ax, x, z, u, y + yy, o * out, l, hh, t, solid, -tilt * out if ax == "x" else 0.0, 0.0 if ax == "x" else tilt * out)
	for q: Array in clear(-L, L, 0, 0.05, gaps): bx.call("wood", (q[0] + q[1]) / 2, 0.025, 0, q[1] - q[0], 0.05, D)
	bx.call("wood", 0, h - 0.04, 0, length, 0.08, D); var n := roundi(length / (1.2 if clad == "iron" else 0.6))
	for i in n + 1:
		var u := clampf(-L + i * length / n, -L + 0.045, L - 0.045); var lo := 0.05; var cross := gaps.filter(func(q: Dictionary) -> bool: return q.a < u and q.b > u); cross.sort_custom(func(p: Dictionary, q: Dictionary) -> bool: return p.lo < q.lo)
		for g: Dictionary in cross:
			if g.lo - lo > 0.1: bx.call("wood", u, (lo + g.lo) / 2, 0, 0.05, g.lo - lo, D)
			lo = g.hi
		if h - 0.08 - lo > 0.05: bx.call("wood", u, (lo + h - 0.08) / 2, 0, 0.05, h - 0.08 - lo, D)
	for g: Dictionary in gaps: # jambs, lintel, sill and trim
		var m: float = (g.a + g.b) / 2; var w: float = g.b - g.a; var hh: float = g.hi - g.lo
		for u: float in [g.a - 0.03, g.b + 0.03]: bx.call("wood", u, (g.hi + 0.02) / 2, 0, 0.06, g.hi - 0.02, D)
		bx.call("wood", m, g.hi + 0.07, 0, w + 0.12, 0.14, D)
		if g.kind == "open": continue
		for u: float in [g.a - 0.05, g.b + 0.05]: bx.call("white", u, g.lo + hh / 2, 0.085, 0.1, hh + 0.1, 0.03)
		bx.call("white", m, g.hi + 0.06, 0.09, w + 0.3, 0.13, 0.04)
		if g.kind != "window": continue
		bx.call("white", m, g.lo - 0.03, 0.12, w + 0.28, 0.06, 0.14)
		for q in 2:
			var yy: float = g.lo + hh * (q + 0.5) / 2; bx.call("white", m, g.lo + q * hh / 2 + 0.03, 0.02, w, 0.06, 0.05)
			if r.next() < 0.55:
				for s: int in [-1, 1]:
					if r.next() < 0.8: bx.call("glass", m + s * w / 4, yy + 0.02, 0.02, w / 2 - 0.05, hh / 2 - 0.07, 0.008)
		bx.call("white", m, g.hi - 0.03, 0.02, w, 0.06, 0.05); bx.call("white", m, g.lo + hh / 2, 0.022, 0.03, hh, 0.04)
	if clad == "boards":
		var rows := roundi(h / 0.19); var H := h / rows
		for i in rows:
			var lo := i * H
			for e: Array in clear(-L - 0.06, L + 0.06, lo, lo + H, gaps):
				var joints := [e[0]]; var u: float = e[0] + 0.9 + r.next() * 1.8
				while u < e[1] - 0.5: joints.append(u); u += 1.8 + r.next() * 1.2
				joints.append(e[1])
				for q in range(1, joints.size()):
					if r.next() < 0.012: continue
					var p0: float = joints[q - 1]; var p1: float = joints[q]; bx.call("wood" if r.next() < 0.07 else "shutter", (p0 + p1) / 2, lo + H / 2, 0.06, p1 - p0 - 0.006, H + 0.02, 0.024, W, 0.07)
		for u: float in [-L - 0.05, L + 0.05]: bx.call("white", u, h / 2, 0.075, 0.1, h, 0.04)
	else:
		for band: Array in [[0.0, h / 2], [h / 2 - 0.03, h]]:
			var a: float = band[0]; var b: float = band[1]; var p := -L - 0.05; var c := ceili((2 * L + 0.1) / 0.81); var e := (2 * L + 0.1) / c
			for i in c:
				var u0 := p + i * e; var u1 := u0 + e; var bits := [[u0, u1, a, b]] # sheets are cut round openings
				for g: Dictionary in gaps:
					if not (g.a < u1 - 0.02 and g.b > u0 + 0.02 and g.lo < b and g.hi > a): continue
					var next := []
					for q: Array in bits:
						if g.a > q[0]: next.append([q[0], g.a, q[2], q[3]])
						if g.b < q[1]: next.append([g.b, q[1], q[2], q[3]])
						var c0 := maxf(q[0], g.a); var c1 := minf(q[1], g.b)
						if g.lo > q[2]: next.append([c0, c1, q[2], g.lo])
						if g.hi < q[3]: next.append([c0, c1, g.hi, q[3]])
					bits = next
				for q: Array in bits:
					if q[1] - q[0] > 0.04 and q[3] - q[2] > 0.04 and r.next() > 0.02: bx.call("corrugated", (q[0] + q[1]) / 2, (q[2] + q[3]) / 2, 0.06 + (i % 2) * 0.006, q[1] - q[0], q[3] - q[2], 0.02, W)
		for yy: float in [h * 0.33, h * 0.66]:
			for q: Array in clear(-L, L, yy - 0.05, yy + 0.05, gaps): bx.call("wood", (q[0] + q[1]) / 2, yy, 0.03, q[1] - q[0], 0.09, 0.05)
	if not lined: return
	var c := ceili(length / 1.2); var e := length / c
	for i in c:
		var cuts := [-L + i * e, -L + (i + 1) * e]
		for g: Dictionary in gaps:
			for v: float in [g.a, g.b]:
				if v > cuts[0] and v < cuts[-1]: cuts.append(v)
		cuts.sort()
		for q in range(1, cuts.size()):
			var p0: float = cuts[q - 1]; var p1: float = cuts[q]; var m := (p0 + p1) / 2; var g: Variant = null
			for v: Dictionary in gaps:
				if g == null and v.a < m and v.b > m: g = v
			if p1 - p0 < 0.03: continue
			for t: Array in ([[0.0, g.lo], [g.hi, h]] if g != null else [[0.0, h / 2], [h / 2, h]]):
				if t[1] - t[0] > 0.04: bx.call("plaster", m, (t[0] + t[1]) / 2, -0.055, p1 - p0, t[1] - t[0], 0.022, W)
## Plastered wall between rooms, with doorways
func partition(ax: String, x: float, z: float, y: float, length: float, h: float, gaps: Array) -> void:
	for q: Array in clear(-length / 2, length / 2, 0, 0.1, gaps):
		var c := ceili((q[1] - q[0]) / 1.1); var e: float = (q[1] - q[0]) / c
		for i in c:
			for j in 2: put("plaster", ax, x, z, q[0] + (i + 0.5) * e, y + h * (j + 0.5) / 2, 0, e, h / 2, 0.1, W)
	for g: Dictionary in gaps:
		put("plaster", ax, x, z, (g.a + g.b) / 2, y + (g.hi + h) / 2, 0, g.b - g.a, h - g.hi, 0.1, W)
		for u: float in [g.a + 0.03, g.b - 0.03]: put("white", ax, x, z, u, y + g.hi / 2, 0, 0.06, g.hi, 0.15)
		put("white", ax, x, z, (g.a + g.b) / 2, y + g.hi - 0.03, 0, g.b - g.a, 0.06, 0.15)
## Timber floor on bearers and stumps, over the rectangle centred at (x, z). `top` is the height walked on.
func raised(w: float, d: float, x: float, z: float, top: float, reach := 2.2) -> void:
	var nx := maxi(1, roundi(w / reach)); var nz := maxi(1, roundi(d / reach))
	for j in nz + 1:
		var v := z - d / 2 + j * d / nz
		for i in nx + 1: k.box("wood", 0.17, top + 0.52, 0.17, x - w / 2 + i * w / nx, (top - 0.2 - 0.72) / 2, v, 0, 0, 0, W)
		for i in nx: k.box("wood", w / nx, 0.15, 0.1, x - w / 2 + (i + 0.5) * w / nx, top - 0.125, v)
	var c := ceili(w / 1.2); var rows := ceili(d / 2.4)
	for i in c:
		for j in rows: k.box("deck", w / c - 0.008, 0.05, d / rows - 0.004, x - w / 2 + (i + 0.5) * w / c, top - 0.025, z - d / 2 + (j + 0.5) * d / rows, 0, 0, 0, W)
## Sheets of iron on a slope: eave at (o0, y0) rising to (o1, y1), measured across the building. They run along `ax`.
func sheets(ax: String, x: float, z: float, length: float, o0: float, y0: float, o1: float, y1: float, rows: int, lost := 0.03) -> void:
	var dx := o1 - o0; var dy := y1 - y0; var s := hyp(dx, dy); var a := atan2(dy, dx); var c := maxi(1, roundi(length / 1.62)); var e := length / c
	for j in rows:
		for i in c:
			if r.next() < lost: continue
			var f := (j + 0.5) / rows; put("corrugated", ax, x, z, -length / 2 + (i + 0.5) * e, y0 + dy * f + 0.03 + (rows - j) * 0.004, o0 + dx * f, e - 0.004, 0.022, s / rows + 0.06, W, -a if ax == "x" else 0.0, 0.0 if ax == "x" else a)
## Gable roof with its ridge along `ax`: rafters, ridge board, iron, capping and bargeboards
func gable_roof(ax: String, x: float, z: float, y: float, length: float, wide: float, rise: float, over: float, ends: Array) -> void:
	var half := wide / 2; var a := atan2(rise, half); var eave := half + over * cos(a); var ey := y - over * sin(a); var L := length + 0.7; var n := roundi(length / 1.2); var X := ax == "x"
	var rafter := func(m: String, u: float, w: float, h: float, s: int) -> void: put(m, ax, x, z, u, (ey + y + rise) / 2 - 0.09, s * eave / 2, w, h, hyp(eave, rise + (y - ey)), "", s * a if X else 0.0, 0.0 if X else -s * a)
	put("wood", ax, x, z, 0, y + rise - 0.1, 0, L, 0.2, 0.05)
	for i in n + 1:
		for s: int in [-1, 1]: rafter.call("wood", -length / 2 + i * length / n, 0.06, 0.13, s)
	for s: int in [-1, 1]:
		for u: float in [-L / 2, L / 2]: rafter.call("white", u, 0.04, 0.22, s)
		sheets(ax, x, z, L, s * eave, ey, 0, y + rise, 2); var cn := roundi(L / 1.8)
		for i in cn: put("zinc", ax, x, z, -L / 2 + (i + 0.5) * L / cn, y + rise + 0.045, s * 0.1, L / cn, 0.015, 0.22, "", s * a if X else 0.0, 0.0 if X else -s * a)
		put("zinc", ax, x, z, 0, ey - 0.02, s * (eave + 0.06), L, 0.1, 0.12)
	for i in 2:
		var m: String = ends[i]
		if m == "": continue
		var side := 1 if i else -1; var u := side * (length / 2 - 0.045); var H := 0.19 if m == "boards" else 0.5
		for j in floori(rise / H):
			var w := 2 * half * (1 - (j + 0.5) * H / rise)
			if w < 0.25: continue
			var c := ceili(w / 2.4)
			for q in c: put("shutter" if m == "boards" else "corrugated", ax, x, z, u + side * 0.06, y + (j + 0.5) * H, -w / 2 + (q + 0.5) * w / c, 0.024, H + 0.015, w / c - 0.005, W)
		for o: float in [-half / 2, 0.0, half / 2]: var h := rise * (1 - absf(o) / half); put("wood", ax, x, z, u, y + h / 2, o, 0.08, h, 0.06)
func chimney(x: float, z: float, top: float) -> void:
	var y := -0.5
	while y < top: var h := minf(0.55, top - y); k.box("brick", 0.62 if y < 2.4 else 0.56, h, 1.35 if y < 2.4 else 0.84, x, y + h / 2, z, 0, 0, 0, W); y += h
	k.box("brick", 0.7, 0.16, 0.98, x, top + 0.08, z, 0, 0, 0, W)
	for s: int in [-1, 1]: k.box("tiles", 0.24, 0.42, 0.24, x, top + 0.37, z + s * 0.22)

## Weatherboard house: a hall right through the middle, two rooms each side, a gabled wing at the front left and verandahs round the rest. The front faces +z.
func farmhouse() -> void:
	const w := 13.2; const D := 9.6; const F := 0.55; const H := 3.05; const rise := 2.75; const wx := -4.2; const ww := 4.8; const wd := 2.4; const y := F; const front := D / 2
	var win := func(c: float, wide := 1.0) -> Dictionary: return gap(c - wide / 2, c + wide / 2, 0.7, 2.35, "window")
	var hall := gap(-0.65, 0.65, 0, 2.35, "door"); raised(w, D, 0, 0, F); raised(ww, wd, wx, front + wd / 2, F)
	framed("x", 0, -D / 2, y, w, H, -1, [win.call(-4.6), win.call(-2.4), hall, win.call(3), win.call(5)], "boards", true)
	var a0 := wx + ww / 2; var b0 := w / 2; var c0 := (a0 + b0) / 2; framed("x", c0, front, y, b0 - a0, H, 1, [gap(-0.65 - c0, 0.65 - c0, 0, 2.35, "door"), win.call(3.9 - c0, 1.5)], "boards", true)
	framed("z", -w / 2, 0, y, D, H, -1, [win.call(-3.3), win.call(2.9)], "boards", true); framed("z", w / 2, 0, y, D, H, 1, [win.call(-3.3), win.call(-1.6, 0.8), win.call(2.9)], "boards", true)
	framed("x", wx, front + wd, y, ww, H, 1, [win.call(-0.62, 1.05), win.call(0.62, 1.05)], "boards", true) # the wing opens into the front left room
	for s: int in [-1, 1]: framed("z", wx + s * ww / 2, front + wd / 2, y, wd, H, s, [], "boards", true)
	var door := func(c: float) -> Dictionary: return gap(c - 0.45, c + 0.45, 0, 2.15, "door")
	var room := w / 2 - 0.95
	for s: int in [-1, 1]: partition("z", s * 0.9, 0, y, D - 0.2, H, [door.call(-2.6), door.call(2.2)]); partition("x", s * (0.95 + room / 2), 0, y, room - 0.1, H, [door.call(-1.6)] if s > 0 else [])
	# Ceiling boards on joists. The attic above is open.
	const jn := 11
	for i in jn + 1: k.box("wood", 0.05, 0.14, D, -w / 2 + 0.05 + i * (w - 0.1) / jn, y + H + 0.06, 0)
	for i in jn:
		for j in 4:
			if r.next() > 0.05: k.box("plaster", (w - 0.1) / jn, 0.025, D / 4, -w / 2 + 0.05 + (i + 0.5) * (w - 0.1) / jn, y + H - 0.02, -D / 2 + (j + 0.5) * D / 4, 0, 0, 0, W)
	gable_roof("x", 0, 0, y + H, w, D, rise, 0.45, ["boards", "boards"]); var ln := wd + 2.2; gable_roof("z", wx, front + wd - ln / 2, y + H, ln, ww, rise * ww / D * 1.35, 0.35, ["", "boards"])
	for i in 4: k.box("plaster", ww / 4, 0.025, wd, wx - ww / 2 + (i + 0.5) * ww / 4, y + H - 0.02, front + wd / 2, 0, 0, 0, W)
	chimney(-w / 2 - 0.4, 0, y + H + rise + 0.7); chimney(w / 2 + 0.4, 0.4, y + H + rise + 0.5)
	var a := wx + ww / 2 + 0.1; var b := w / 2 + 2.3; verandah("x", (a + b) / 2, front + 0.08, b - a, 1, 4, 1); verandah("z", w / 2 + 0.08, -0.05, D - 0.1, 1, 4, 3); verandah("x", 0, -D / 2 - 0.08, w, -1, 5, 2)
	for s: int in [-1, 1]:
		for i in 2: k.box("wood", 1.7, 0.07, 0.34, 0, 0.32 - i * 0.18, s * (D / 2 + 2.3 + 0.24 + i * 0.32))
## Turned posts, a rail in places, fretwork under the beam
func verandah(ax: String, cx: float, cz: float, length: float, side: int, n: int, open: int) -> void:
	const vd := 2.3; const F := 0.55; const y := F; const vy := F + 3.05 - 0.32; const low := 2.35; var X := ax == "x"
	var at := func(u: float, o: float) -> Array: return [cx + u, cz + side * o] if X else [cx + side * o, cz + u]
	var lay := func(c: Array, yy: float, l: float, h: float, t: float) -> void: put("white", ax, 0.0 if X else c[0], c[1] if X else 0.0, c[0] if X else c[1], yy, 0, l, h, t)
	if X: raised(length, vd, cx, cz + side * vd / 2, F - 0.06, 2.4)
	else: raised(vd, length, cx + side * vd / 2, cz, F - 0.06, 2.4)
	var e := (length - 0.16) / n
	for i in n + 1:
		var u := -length / 2 + 0.08 + i * (length - 0.16) / n; var p: Array = at.call(u, vd - 0.1); k.box("white", 0.11, low + 0.35, 0.11, p[0], y + (low - 0.35) / 2, p[1], 0, 0, 0, W); k.box("white", 0.17, 0.16, 0.17, p[0], y + 0.1, p[1]); k.box("white", 0.17, 0.05, 0.17, p[0], y + low - 0.42, p[1])
		if i == n: break
		var b: Array = at.call(u + e / 2, vd - 0.1); lay.call(b, y + low + 0.06, e, 0.14, 0.09)
		for q in 7:
			if r.next() > 0.1: var t := 0.16 + 0.12 * absf(q - 3) / 3; lay.call(at.call(u + (q + 0.5) * e / 7, vd - 0.1), y + low - t / 2, e / 7 * 0.7, t, 0.025)
		if i != open and r.next() < 0.75:
			for h: float in [0.2, 0.92]: lay.call(b, y + h, e - 0.1, 0.06, 0.05)
	var rn := roundi(length / 1.3); var a := atan2(vy - low - 0.12 - y, vd + 0.1); var l := hyp(vd + 0.25, vy - low - y)
	for i in rn + 1:
		var p: Array = at.call(-length / 2 + 0.04 + i * (length - 0.08) / rn, vd / 2 + 0.05); var m := (vy + y + low + 0.12) / 2
		if X: k.box("wood", 0.05, 0.1, l, p[0], m, p[1], side * a)
		else: k.box("wood", l, 0.1, 0.05, p[0], m, p[1], 0, 0, -side * a)
	sheets(ax, cx, cz, length + 0.2, side * (vd + 0.2), y + low + 0.14, side * 0.06, vy + 0.08, 1, 0.05)
## Woolshed on tall stumps: iron over a timber frame, a door in each end you can fly through, pens inside and yards behind
func woolshed() -> void:
	const w := 19.2; const D := 10.8; const F := 1.15; const H := 3.4; const rise := 2.4; var big := gap(-1.7, 1.7, 0, 2.95, "open")
	var slot := func(c: float) -> Dictionary: return gap(c - 0.7, c + 0.7, 1.5, 2.4, "open")
	var port := func(c: float) -> Dictionary: return gap(c - 0.35, c + 0.35, 0, 0.95, "open")
	raised(w, D, 0, 0, F, 2.4)
	for s: int in [-1, 1]: framed("z", s * w / 2, 0, F, D, H, s, [big], "iron", false); framed("x", 0, s * D / 2, F, w, H, s, [slot.call(-6), slot.call(-2), slot.call(2), slot.call(6), port.call(-4), port.call(0), port.call(4)] if s > 0 else [slot.call(-7), gap(-1.4, 1.4, 0, 2.7, "open"), slot.call(5)], "iron", false)
	for i in range(1, 8): # posts, tie beams, king posts
		var x := -w / 2 + i * w / 8
		for s: int in [-1, 1]:
			if i != 4 or s > 0: k.box("wood", 0.2, H, 0.2, x, F + H / 2, s * 2.35, 0, 0, 0, W)
		k.box("wood", 0.09, 0.22, D, x, F + H, 0); k.box("wood", 0.1, rise - 0.2, 0.1, x, F + H + (rise - 0.2) / 2, 0)
	gable_roof("x", 0, 0, F + H, w, D, rise, 0.4, ["iron", "iron"])
	for i in 7:
		var x := -w / 2 + 1.2 + (i + 0.5) * w / 8
		for h: float in [0.25, 0.55, 0.85, 1.1]: k.box("wood", w / 8 - 0.2, 0.09, 0.03, x, F + h, 2.35)
		if i % 2:
			for h: float in [0.3, 0.65, 1.0]: k.box("wood", 0.03, 0.09, D / 2 - 2.5, x - w / 16, F + h, 3.8)
	k.box("wood", 2, 0.9, 1.2, -5, F + 0.45, -3.6, 0, 0, 0, "crate")
	for q: Array in [[4, -3.8], [5.1, -3.7], [4.5, -2.8], [7, -3.9]]: k.box("bag", 0.95, 0.85, 0.75, q[0], F + 0.425, q[1], 0, r.next(), 0, "crate")
	# A loading stage on one side, a ramp up at each end, and split-rail yards behind the ports
	raised(4.4, 2.4, 0, -D / 2 - 1.3, F, 2.2)
	for s: int in [-1, 1]:
		for i in 4: k.box("wood", 1.0, 0.08, 3.2, s * (w / 2 + 0.52 + i * 0.95), F * (1 - (i + 0.5) / 4) + 0.02, 0, 0, 0, -s * atan2(F, 3.9), W)
		for u: float in [0.9, 2.6]:
			for v: float in [-1.4, 1.4]: k.box("wood", 0.15, F, 0.15, s * (w / 2 + u), F / 2 - 0.35 - u * 0.12, v)
	const z0 := D / 2 + 1.2; const z1 := D / 2 + 9.6; _rail(-7.2, z0, -7.2, z1); _rail(-7.2, z1, 7.2, z1); _rail(7.2, z0, 7.2, z1); _rail(0, z0, 0, z1)
func _rail(x0: float, z0: float, x1: float, z1: float) -> void:
	var l := hyp(x1 - x0, z1 - z0); var n := roundi(l / 2.4); var ry := -atan2(z1 - z0, x1 - x0)
	for i in n + 1: k.box("wood", 0.16, 1.9, 0.16, x0 + (x1 - x0) * i / n, 0.45, z0 + (z1 - z0) * i / n, 0, 0, 0, W)
	for i in n:
		for h: float in [0.35, 0.7, 1.05, 1.3]:
			if r.next() > 0.06: k.box("wood", l / n, 0.12, 0.05, x0 + (x1 - x0) * (i + 0.5) / n, h, z0 + (z1 - z0) * (i + 0.5) / n, 0, ry, 0, W)
## Open-fronted machinery shed on bush poles, with hay and drums under it
func shed() -> void:
	const w := 13.5; const D := 7.2; const H := 3.6; const B := 2.9; const n := 3; var a := atan2(H - B, D)
	for i in n + 1:
		var x := -w / 2 + 0.1 + i * (w - 0.2) / n
		for q: Array in [[D / 2 - 0.1, H], [0.0, (H + B) / 2], [-D / 2 + 0.1, B]]: k.box("wood", 0.2, q[1] + 0.7, 0.2, x, (q[1] - 0.7) / 2, q[0], 0, 0, 0, W)
		k.box("wood", 0.08, 0.2, D + 0.5, x, (H + B) / 2 + 0.05, 0, -a)
	for f: float in [-0.48, -0.16, 0.16, 0.48]: k.box("wood", w + 0.3, 0.09, 0.07, 0, (H + B) / 2 + f * (H - B) + 0.18, f * D)
	sheets("x", 0, 0, w + 0.5, -D / 2 - 0.3, B + 0.18, D / 2 + 0.3, H + 0.26, 2, 0.04); framed("x", 0, -D / 2, 0, w, B, -1, [], "iron", false)
	for s: int in [-1, 1]: framed("z", s * w / 2, 0, 0, D, B, s, [], "iron", false)
	for i in 3:
		for j in 4:
			for q in (2 if i > 1 else 3): k.box("bag", 0.95, 0.42, 0.5, -w / 2 + 0.9 + i * 0.98, 0.21 + q * 0.42, -D / 2 + 0.7 + j * 0.53, 0, (r.next() - 0.5) * 0.08, 0, "crate")
	for q: Array in [[4.9, -2.6], [5.6, -2.5], [5.3, -1.9]]: k.bar("rust", 0.29, 0.88, q[0], 0.44, q[1], 14); k.wall(0.58, 0.88, 0.58, q[0], 0.44, q[1], "prop")
## Iron tank on a tall braced timber stand
func tankstand() -> void:
	const H := 5.0; const A := 1.45; const R := 1.5; const h := 2.3; const n := 18
	for x: float in [-A, A]:
		for z: float in [-A, A]:
			for i in 3: k.box("wood", 0.22, H / 3 if i else H / 3 + 0.6, 0.22, x, (i + 0.5) * H / 3 if i else H / 6 - 0.3, z, 0, 0, 0, W)
	for i in range(1, 4):
		for s: int in [-1, 1]: k.box("wood", A * 2, 0.16, 0.08, 0, i * H / 3 - 0.1, s * (A + 0.12), 0, 0, 0, W); k.box("wood", 0.08, 0.16, A * 2, s * (A + 0.12), i * H / 3 - 0.1, 0, 0, 0, 0, W)
	var g := atan2(H / 3, A * 2); var l := hyp(H / 3, A * 2)
	for i in 3:
		for s: int in [-1, 1]: var q := g * (1 if i % 2 else -1); k.box("wood", l, 0.09, 0.04, 0, (i + 0.5) * H / 3, s * (A + 0.14), 0, 0, q); k.box("wood", 0.04, 0.09, l, s * (A + 0.14), (i + 0.5) * H / 3, 0, q)
	for z: float in [-A, -A / 2, 0.0, A / 2, A]: k.box("wood", 3.5, 0.18, 0.1, 0, H + 0.09, z)
	for i in 9: k.box("deck", 0.38, 0.06, 3.6, -1.6 + i * 0.4, H + 0.21, 0, 0, 0, 0, W)
	const y := H + 0.24
	for q in 3:
		for i in n: var a := float(i) / n * TAU; k.box("corrugated", 2 * R * tan(PI / n) + 0.02, h / 3, 0.03, sin(a) * R, y + (q + 0.5) * h / 3, cos(a) * R, 0, a, 0, W)
	for i in 5: var x := -R * 0.8 + i * R * 0.4; var w := 2 * sqrt(R * R - x * x); k.box("corrugated", R * 0.4, 0.03, w, x, y + h + 0.015, 0, 0, 0, 0, W); k.box("corrugated", R * 0.4, 0.03, w, x, y + 0.02, 0)
	k.box("steel", 0.05, H + 0.9, 0.05, A + 0.3, H / 2 - 0.05, 0.4); k.box("steel", 0.4, 0.05, 0.05, A + 0.12, H + 0.38, 0.4)
## Farm windmill: lattice tower, a many-bladed wheel facing +z, a tail vane, and a trough at the foot
func windmill() -> void:
	const H := 9.5; const n := 6
	for i in n:
		var y0 := i * H / n; var y1 := (i + 1) * H / n; var a := 1.15 - 0.95 * y0 / H; var b := 1.15 - 0.95 * y1 / H; var L := y1 - y0; var m := (a + b) / 2; var y := (y0 + y1) / 2; var t := atan2(a - b, L)
		for x: int in [-1, 1]:
			for z: int in [-1, 1]: k.box("steel", 0.07, L + 0.03 if i else L + 0.5, 0.07, x * m, y if i else y - 0.24, z * m, -z * t, 0, x * t, W)
		var d := hyp(L, 2 * m); var g := atan2(L, 2 * m) * (1 if i % 2 else -1)
		for s: int in [-1, 1]: k.box("steel", 2 * b + 0.07, 0.05, 0.04, 0, y1, s * b); k.box("steel", 0.04, 0.05, 2 * b + 0.07, s * b, y1, 0); k.box("steel", d, 0.03, 0.02, 0, y, s * m, 0, 0, g); k.box("steel", 0.02, 0.03, d, s * m, y, 0, g)
	const y := H + 0.3; k.box("zinc", 0.5, 0.55, 0.6, 0, H + 0.2, 0, 0, 0, 0, W); k.box("steel", 0.09, 0.09, 0.75, 0, y, 0.55); const R := 1.5
	for i in 18: var a := i / 18.0 * TAU; k.box("zinc", 0.3, 0.95, 0.02, sin(a) * 1.02, y + cos(a) * 1.02, 0.86 + (i % 2) * 0.03, 0, 0, -a, W)
	for i in 6: k.box("steel", 0.03, R * 2, 0.03, 0, y, 0.86, 0, 0, i * PI / 6)
	k.box("steel", 0.05, 0.05, 2.1, 0, y, -1.3); k.box("white", 0.03, 0.75, 1.1, 0, y + 0.05, -2.3, 0, 0, 0, W); k.box("steel", 0.05, H, 0.05, 0, H / 2, 0)
	for s: int in [-1, 1]: k.box("concrete", 2.8, 0.55, 0.12, 2.9, 0.22, 1.4 + s * 0.42, 0, 0, 0, W); k.box("concrete", 0.12, 0.55, 0.96, 2.9 + s * 1.4, 0.22, 1.4, 0, 0, 0, W)
	k.box("pond", 2.7, 0.04, 0.74, 2.9, 0.38, 1.4)

# ---- the house in town
## A hip roof over a rectangle, tiled in one continuous pattern per slope and made of pieces that break off. Overlapping roofs make their own valleys.
func tiled_hip(m: String, x0: float, x1: float, z0: float, z1: float, eave: float, pitch: float, over: float) -> void:
	var wide := x1 - x0 + 2 * over; var D := z1 - z0 + 2 * over; var cx := (x0 + x1) / 2; var cz := (z0 + z1) / 2; var run := minf(wide, D) / 2; var a := atan(pitch); var c := cos(a); var sa := sin(a); var y := eave - over * pitch
	for f: Array in [[PI / 2, D, wide], [-PI / 2, D, wide], [0.0, wide, D], [PI, wide, D]]:
		var th: float = f[0]; var length: float = f[1]; var far: float = f[2]; var dx := sin(th); var dz := cos(th); var ox := cx - dx * far / 2; var oz := cz - dz * far / 2; var n := maxi(2, 2 * roundi(length / 2.2)); var w := length / n
		var lim := func(u: float) -> float: return maxf(0, minf(run, length / 2 - absf(u))) / c
		var at := func(u: float, o: float, h: float) -> Array: return [ox + u * dz + o * c * dx - h * sa * dx, y + o * sa + h * c, oz - u * dx + o * c * dz - h * sa * dz]
		for i in n:
			var u0 := -length / 2 + i * w; var u1 := u0 + w; var top: float = maxf(lim.call(u0), lim.call(u1)); var rows := maxi(1, roundi(top / 1.3))
			for j in rows:
				var o0 := top * j / rows; var o1 := top * (j + 1) / rows; var p := [[u0, o0], [u1, o0], [u1, o1], [u0, o1]]
				for s: int in [-1, 1]: # cut to the slope's outline
					var out := []
					for e in p.size():
						var q: Array = p[e]; var v: Array = p[(e + 1) % p.size()]; var fq: float = length / 2 + s * q[0] - q[1] * c; var fv: float = length / 2 + s * v[0] - v[1] * c
						if fq >= -1e-6: out.append(q)
						if fq * fv < -1e-9: var t := fq / (fq - fv); out.append([q[0] + (v[0] - q[0]) * t, q[1] + (v[1] - q[1]) * t])
					p = out
				if p.size() < 3: continue
				var up := p.map(func(q: Array) -> Vector3: return Vector3(q[0], 0.035, q[1])); var dn := p.map(func(q: Array) -> Vector3: return Vector3(q[0], 0, q[1])); var pos := PackedVector3Array()
				for e in range(1, p.size() - 1): pos.append_array([up[0], up[e + 1], up[e], dn[0], dn[e], dn[e + 1]])
				for e in p.size(): var v := (e + 1) % p.size(); pos.append_array([dn[e], up[v], dn[v], dn[e], up[e], up[v]])
				k.shape(m, pos, [], ox, y, oz, -a, th); var lo := [1e9, 1e9]; var hi := [-1e9, -1e9]; var mid := [0.0, 0.0]
				for q: Array in p:
					for e in 2: lo[e] = minf(lo[e], q[e]); hi[e] = maxf(hi[e], q[e]); mid[e] += q[e]
				var sq := 0.98 if p.size() == 4 else 0.6; var t: Array = at.call(mid[0] / p.size(), mid[1] / p.size(), 0); k.wall((hi[0] - lo[0]) * sq, 0.08, (hi[1] - lo[1]) * sq, t[0], t[1], t[2], W, -a, th)
		for i in n + 1:
			var u := clampf(-length / 2 + i * w, -length / 2 + 0.3, length / 2 - 0.3); var l: float = lim.call(u)
			if l > 0.4: beam("wood", at.call(u, 0.05, -0.08), at.call(u, l, -0.08), 0.05, 0.14)
		for e: Array in [[0.02, -0.1, 0.03, 0.2], [-0.05, -0.03, 0.12, 0.11]]:
			var q := ceili(length / 2.4)
			for i in q: beam(TRIM, at.call(-length / 2 + i * length / q, e[0], e[1]), at.call(-length / 2 + (i + 1) * length / q, e[0], e[1]), e[2], e[3])
	# Capping tiles along the ridge and hips, and the boards under them
	var long := D >= wide; var half := absf(D - wide) / 2; var peak := y + run * pitch; var A := [cx, peak, cz - half] if long else [cx - half, peak, cz]; var B := [cx, peak, cz + half] if long else [cx + half, peak, cz]
	if half > 0.1: _cap(m, A, B)
	for sx: int in [-1, 1]:
		for sz: int in [-1, 1]: _cap(m, [cx + sx * wide / 2, y, cz + sz * D / 2], (A if sz < 0 else B) if long else A if sx < 0 else B)
func _cap(m: String, p: Array, q: Array) -> void:
	var L := sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2); var n := maxi(1, roundi(L / 1.2))
	var e := func(t: float, h: float) -> Array: return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t + h, p[2] + (q[2] - p[2]) * t]
	for i in n: beam(m, e.call(float(i) / n, 0.07), e.call((i + 1.0) / n, 0.07), 0.22, 0.09); beam("wood", e.call(float(i) / n, -0.12), e.call((i + 1.0) / n, -0.12), 0.05, 0.18)
## Rendered wall in panels, plastered inside, with sash windows and doors in its gaps. `out` is the side the weather is on.
func rendered(ax: String, x: float, z: float, y: float, length: float, h: float, out: int, gaps: Array, panes: Array) -> void:
	var L := length / 2; var n := maxi(1, roundi(length / 1.1)); const T := 0.2; var o := -out * T / 2; var all := []
	for i in n + 1: all.append(-L + i * length / n)
	for g: Dictionary in gaps: all.append(g.a); all.append(g.b)
	all.sort(); var us := []
	for i in all.size():
		if i == 0 or all[i] - all[i - 1] > 0.02: us.append(all[i])
	for i in range(1, us.size()):
		var a: float = us[i - 1]; var b: float = us[i]; var g: Variant = null
		for q: Dictionary in gaps:
			if g == null and q.a < (a + b) / 2 and q.b > (a + b) / 2: g = q
		for t: Array in ([[0.0, g.lo], [g.hi, h]] if g != null else [[0.0, h / 2], [h / 2, h]]):
			if t[1] - t[0] > 0.03: put(WALL, ax, x, z, (a + b) / 2, y + (t[0] + t[1]) / 2, o + out * 0.02, b - a, t[1] - t[0], T - 0.04, W); put("plaster", ax, x, z, (a + b) / 2, y + (t[0] + t[1]) / 2, o - out * (T / 2 - 0.01), b - a, t[1] - t[0], 0.02)
	for i in n: put(WALL, ax, x, z, -L + (i + 0.5) * length / n, y - 0.17, out * 0.012, length / n, 0.34, 0.03) # carried down over the slab edge
	for i in gaps.size():
		var g: Dictionary = gaps[i]; var w: float = g.b - g.a; var m: float = (g.a + g.b) / 2; var hh: float = g.hi - g.lo
		var f := func(u: float, v: float, fw: float, fh: float) -> void: put(TRIM, ax, x, z, u, y + v, o, fw, fh, 0.07)
		if g.kind == "open": continue
		f.call(m, g.hi - 0.025, w, 0.05)
		for u: float in [g.a + 0.025, g.b - 0.025]: f.call(u, g.lo + hh / 2, 0.05, hh)
		if g.kind != "window": continue
		f.call(m, g.lo + 0.025, w, 0.05); put(WALL, ax, x, z, m, y + g.lo - 0.03, out * 0.03, w + 0.16, 0.06, 0.12); var q: int = panes[i] if i < panes.size() else 2
		for j in q:
			var u: float = g.a + (j + 0.5) * w / q
			if j: f.call(g.a + j * w / q, g.lo + hh / 2, 0.045, hh)
			put("pane", ax, x, z, u, y + g.lo + hh / 2, o, w / q - 0.02, hh - 0.04, 0.012, W); put("cloth", ax, x, z, u, y + g.lo + hh / 2, o - out * 0.13, w / q * 0.86, hh, 0.02)
## Measured from street photos: a rendered post-war house with a tiled hip roof. Front at +z, the side street at +x. Rooms are invented.
func home() -> void:
	const F := 0.28; const H := 2.25; const X := 4.6; const Z := 7.0; const R := 2.7; const front := 6.3; const back := -7.0; const y := F; const top := F + H; const lane := 1.65
	var win := func(c: float, w: float, lo := 0.72, hi := 2.05) -> Dictionary: return gap(c - w / 2, c + w / 2, lo, hi, "window")
	var door := func(c: float, w := 0.9) -> Dictionary: return gap(c - w / 2, c + w / 2, 0, 2.08, "door")
	var shift := func(gaps: Array, c: float) -> Array: return gaps.map(func(q: Dictionary) -> Dictionary: return gap(q.a - c, q.b - c, q.lo, q.hi, q.kind))
	var wall := func(ax: String, at: float, a: float, b: float, out: int, gaps := [], panes := []) -> void: var c := (a + b) / 2; rendered(ax, c if ax == "x" else at, at if ax == "x" else c, y, b - a, H, out, shift.call(gaps, c), panes)
	# Slab floor in tiles: the left wing, the middle, and the part that steps out to the side street
	for q: Array in [[-X, -1.8, 5.2, Z], [-0.35, R, 5.2, front], [-X, R, back, 5.2], [R, X, back, 1.0]]:
		var nx := ceili((q[1] - q[0]) / 2); var nz := ceili((q[3] - q[2]) / 2)
		for i in nx:
			for j in nz: k.box("floor", (q[1] - q[0]) / nx, 0.6, (q[3] - q[2]) / nz, q[0] + (i + 0.5) * (q[1] - q[0]) / nx, F - 0.3, q[2] + (j + 0.5) * (q[3] - q[2]) / nz, 0, 0, 0, W)
	wall.call("x", Z, -X, -1.8, 1, [win.call(-3.35, 1.75, 0.62, 1.95)], [2]); wall.call("z", -1.8, 5.2, Z, 1); wall.call("x", 5.2, -1.8, -0.35, 1, [door.call(-0.95, 0.76)]); wall.call("z", -0.35, 5.2, front, -1); wall.call("x", front, -0.35, R, 1)
	wall.call("z", R, 1.0, front, 1, [door.call(lane, 0.95), win.call(4.25, 3.1, 0.72, 2.08)], [1, 5]); wall.call("x", 1.0, R, X, 1); wall.call("z", X, back, 1.0, 1, [win.call(-0.1, 1.1), win.call(-4.6, 1.6)], [2, 2]); wall.call("x", back, -X, X, -1, [win.call(-2.6, 1.6), win.call(2.4, 1.6)])
	wall.call("z", -X, back, Z, -1, [win.call(4.6, 1.2, 1.0, 2.0), door.call(lane, 0.95), win.call(-2.4, 1.5), win.call(-5.4, 0.8, 1.2, 2.0)], [2, 1, 2, 1]); k.box("white", 0.72, 2.02, 0.04, -0.95, y + 1.02, 5.1, 0, 0, 0, W) # the side door in the recess stays shut
	# Rooms off a passage that runs from the porch door to the drive
	for q: Array in [[lane + 0.75, [door.call(-2.8), door.call(1.2)]], [lane - 0.75, [door.call(-3.2), door.call(0.4)]]]: partition("x", (R - X) / 2, q[0], y, R + X - 0.42, H, shift.call(q[1], (R - X) / 2))
	partition("z", -0.95, (lane + 0.8 + 5) / 2, y, 5 - lane - 0.85, H, []); partition("z", -1, (lane - 0.8 + back + 0.2) / 2, y, lane - 1 - back - 0.05, H, [door.call(1.8)]); partition("x", 1.85, -3, y, 5.4, H, [door.call(-1.6)])
	for q: Array in [[-X, R, back, 5.2], [R, X, back, 1.0], [-X, -1.8, 5.2, Z], [-0.35, R, 5.2, front]]:
		var nx := ceili((q[1] - q[0]) / 2); var nz := ceili((q[3] - q[2]) / 1.3)
		for j in nz + 1: k.box("wood", q[1] - q[0], 0.1, 0.05, (q[0] + q[1]) / 2, top + 0.05, q[2] + 0.05 + j * (q[3] - q[2] - 0.1) / nz)
		for i in nx:
			for j in nz: k.box("plaster", (q[1] - q[0]) / nx, 0.02, (q[3] - q[2]) / nz, q[0] + (i + 0.5) * (q[1] - q[0]) / nx, top - 0.01, q[2] + (j + 0.5) * (q[3] - q[2]) / nz, 0, 0, 0, W)
	const P := 0.42; tiled_hip(ROOF, -X, R, back, front, top + 0.1, P, 0.55); tiled_hip(ROOF, -X, -1.8, 2.4, Z, top + 0.1, P, 0.55); tiled_hip(ROOF, -0.4, X, back, 1, top + 0.095, P, 0.55)
	for q: Array in [[-3.2, 7.28, 2.8], [1.2, 6.58, 3.0], [3.6, 1.28, 2.0]]: k.box("white", q[2], 0.02, 0.5, q[0], top - 0.09, q[1])
	k.box("white", 1.5, 0.02, 1.6, -1.05, top - 0.09, 6.0) # soffits
	# Chimney: a broad rendered stack standing proud of the front wall
	for i in 8: k.box(WALL, 1.25, 4.55 / 8, 0.62, 0.35, (i + 0.5) * 4.55 / 8, front + 0.12, 0, 0, 0, W)
	k.box(WALL, 1.33, 0.07, 0.7, 0.35, 4.58, front + 0.12); k.bar("steel", 0.1, 0.32, 0.35, 4.75, front + 0.12, 10); k.bar("steel", 0.17, 0.05, 0.35, 4.93, front + 0.12, 10)
	# Grey canvas blind over the front window, on two arms
	var a := [-3.35, y + 2.03, Z + 0.05]; var b := [-3.35, y + 0.78, Z + 0.62]
	for q: Array in [[0.0, 0.5, "charcoal"], [0.5, 1.0, "white"]]:
		for u: float in [-0.5, 0.5]:
			var at := func(v: float) -> Array: return [a[0] + (b[0] - a[0]) * v + u * 0.98, a[1] + (b[1] - a[1]) * v, a[2] + (b[2] - a[2]) * v]
			beam(q[2], at.call(q[0]), at.call(q[1]), 0.98, 0.012, W)
	for u: float in [-0.97, 0.97]: beam("steel", [a[0] + u, y + 0.85, Z + 0.02], [b[0] + u, b[1], b[2]], 0.025, 0.025)
	# Air conditioner in the recess, gas meter on the front, porch slab and step, solar panels, aerial
	k.box("white", 0.86, 0.62, 0.32, -1.12, 0.45, 5.62, 0, 0, 0, W); k.box("concrete", 0.95, 0.14, 0.45, -1.12, 0.07, 5.62, 0, 0, 0, W); k.box("dark", 0.42, 0.42, 0.012, -1.28, 0.45, 5.785); k.box("white", 0.2, 0.26, 0.2, 1.35, 0.55, front + 0.16); k.box("steel", 0.03, 0.55, 0.03, 1.5, 0.28, front + 0.12); k.box("steel", 0.03, 2.1, 0.03, 1.75, 1.3, front + 0.03)
	for i in 3: k.box("concrete", 2.6, 0.3, 1.98, R + 1.3, 0.02, 2 + i * 2, 0, 0, 0, W)
	k.box("concrete", 1.1, 0.16, 1.2, R + 0.55, 0.2, lane, 0, 0, 0, W); k.box("wood", 0.9, 2.05, 0.045, R - 0.66, y + 1.03, lane + 0.63); var t := atan(P)
	for i in 4:
		for j in 2: var o := 1.35 + j * 1.66; var px := -X - 0.55 + o * cos(t); var py := top + 0.1 - 0.55 * P + o * sin(t) + 0.12; k.box("glass", 1.62, 0.035, 0.98, px, py, -1.9 + i * 1.02, 0, 0, t, W); k.box("steel", 1.64, 0.02, 1.0, px, py - 0.025, -1.9 + i * 1.02, 0, 0, t)
	const ay := 4.05; k.box("steel", 0.04, 4, 0.04, -0.2, ay + 1.7, 4.4); k.box("steel", 0.03, 0.03, 1.4, -0.2, ay + 3.2, 4.4); k.box("steel", 1.5, 0.03, 0.03, -0.2, ay + 3.6, 4.4)
	for i in 7: k.box("steel", 0.02, 0.85, 0.02, -0.2, ay + 3.15, 3.75 + i * 0.21)
	# Patio roof along the drive side at the back
	for i in 9: k.box("zinc", 2.7, 0.025, 1.08, -X - 1.3, 2.32, -6.3 + i * 1.09, 0, 0, 0.03, W)
	for i in 4: k.box("white", 0.09, 2.27, 0.09, -X - 2.55, 1.13, -6.6 + i * 3.1, 0, 0, 0, W); k.box("white", 2.6, 0.12, 0.06, -X - 1.3, 2.25, -6.6 + i * 3.1)
	k.box("white", 0.06, 0.14, 9.7, -X - 2.6, 2.22, -1.95)
	for i in 5: k.box("concrete", 2.7, 0.2, 1.95, -X - 1.35, 0, -5.8 + i * 1.95, 0, 0, 0, W)
	for q: Array in [[-3.4, 4.2, "blue"], [-3.4, -4.6, "olive"], [3.2, -5.0, "red"]]: # beds
		k.box("wood", 1.5, 0.25, 2, q[0], y + 0.16, q[1], 0, 0, 0, W); k.box("cloth", 1.45, 0.2, 1.92, q[0], y + 0.36, q[1], 0, 0, 0, W); k.box(q[2], 1.5, 0.06, 1.3, q[0], y + 0.48, q[1] + 0.33)
		for s: int in [-1, 1]: k.box("cloth", 0.6, 0.12, 0.38, q[0] + s * 0.36, y + 0.51, q[1] - 0.7)
	k.box("wood", 1.6, 0.06, 0.9, 1, y + 0.74, -1.2, 0, 0, 0, W)
	for u: float in [-0.7, 0.7]:
		for v: float in [-0.35, 0.35]: k.box("wood", 0.06, 0.72, 0.06, 1 + u, y + 0.36, -1.2 + v)
	k.box("charcoal", 0.85, 0.42, 1.9, -0.3, y + 0.21, 3.9, 0, 0, 0, W); k.box("charcoal", 0.2, 0.45, 1.9, -0.65, y + 0.62, 3.9, 0, 0, 0, W); k.box("dark", 0.05, 0.62, 1.1, 2.42, y + 0.95 - 0.3 * r.next(), 3.2); k.box("white", 0.6, 0.88, 2.6, 4.05, y + 0.44, -1.4, 0, 0, 0, W); k.box("concrete", 0.62, 0.04, 2.62, 4.05, y + 0.9, -1.4); k.box("white", 0.7, 1.7, 0.7, 2.6, y + 0.85, -2.55, 0, 0, 0, W)
