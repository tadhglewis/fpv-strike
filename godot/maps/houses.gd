class_name MapHouses
## The buildings of the villages, the factory and the front line, each made from its kind and a number
const T := 0.32
const W := "wall"
var k: MapKit; var r: Rand.Rng

func _init(kit: MapKit) -> void: k = kit
static func odd(a: float, b: float, c: float) -> float: return fmod(absf(sin(a * 12.9 + b * 78.2 + c * 37.7) * 43758.5), 1.0)
static func gap(a: float, b: float, lo: float, hi: float, glass := false) -> Dictionary: return {"a": a, "b": b, "lo": lo, "hi": hi, "glass": glass}
## A wall along x or z with real openings that you can fly through
func wall(mat: String, length: float, h: float, holes: Array, x: float, y: float, z: float, along: String, ruin := 0.0) -> void:
	var X := along == "x"
	var seg := func(a: float, b: float, lo: float, hi: float) -> void:
		if b - a < 0.02 or hi - lo < 0.02: return
		var m := (a + b) / 2; var w := b - a
		if X: k.box(mat, w, hi - lo, T, x + m, y + (lo + hi) / 2, z, 0, 0, 0, W)
		else: k.box(mat, T, hi - lo, w, x, y + (lo + hi) / 2, z + m, 0, 0, 0, W)
	var col := func(a: float, b: float, lo: float, hi: float) -> void:
		if not ruin: seg.call(a, b, lo, hi); return
		var q := a
		while q < b - 0.01:
			var e := minf(b, q + 0.45); var m := (q + e) / 2; seg.call(q, e, lo, minf(hi, maxf(0.5, h * (1 - ruin * (0.25 + 0.75 * absf(sin(m * 1.7 + x + z * 3))) * (0.5 + r.next() * 0.8))))); q += 0.45
	var list := holes.duplicate(); list.sort_custom(func(p: Dictionary, q: Dictionary) -> bool: return p.a < q.a); var c := -length / 2
	for o: Dictionary in list:
		col.call(c, o.a, 0, h); col.call(o.a, o.b, 0, o.lo); col.call(o.a, o.b, o.hi, h); c = o.b
		if ruin: continue
		var m: float = (o.a + o.b) / 2; var w: float = o.b - o.a; var hh: float = o.hi - o.lo; var yy: float = y + o.lo + hh / 2
		var f := func(ww: float, hhh: float, dx: float, dy: float, mt := "white", t := 0.07) -> void:
			if X: k.box(mt, ww, hhh, t, x + m + dx, yy + dy, z)
			else: k.box(mt, t, hhh, ww, x, yy + dy, z + m + dx)
		f.call(0.07, hh, -w / 2, 0); f.call(0.07, hh, w / 2, 0); f.call(w, 0.07, 0, hh / 2)
		if o.lo > 0.1: f.call(w + 0.2, 0.07, 0, -hh / 2, "concrete", T + 0.16)
		if o.glass:
			f.call(w, hh, 0, 0, "glass", 0.02); f.call(0.05, hh, 0, 0); f.call(w, 0.05, 0, hh * 0.12)
			if X: k.wall(w, hh, 0.06, x + m, yy, z, "glass")
			else: k.wall(0.06, hh, w, x, yy, z + m, "glass")
	col.call(c, length / 2, 0, h)
func gable(mat: String, w: float, rise: float, x: float, y: float, z: float) -> void:
	k.shape(mat, MapKit.quarter(Transform3D(Basis(), Vector3(0, 0, -T / 2)) * MapKit.wedge(w, rise, T)), [], x, y, z)
	for i in 4: k.wall(T, rise / 4, w * (1 - (i + 0.5) / 4), x, y + rise * (i + 0.5) / 4, z)
## Two slopes with the ridge along x. skip(i, side) leaves out the i-th of n lengths.
func roof(mat: String, L: float, wide: float, rise: float, y: float, over := 0.5, skip := Callable(), n := 1) -> void:
	var a := atan2(rise, wide / 2); var s := MapGround.hyp(rise, wide / 2) + over; var seg := (L + over * 2) / n
	for d: int in [-1, 1]:
		for i in n:
			if not skip.is_valid() or not skip.call(i, d): k.box(mat, seg, 0.14, s, -(L + over * 2) / 2 + seg * (i + 0.5), y + rise - (s / 2) * sin(a) + 0.09, d * (s / 2) * cos(a), d * a, 0, 0, W)
func rubble(mat: String, n: int, x: float, z: float, rad: float) -> void:
	for i in n:
		var a := r.next() * 6.28; var q := sqrt(r.next()) * rad; var s := 0.12 + r.next() * r.next() * 0.7; var m := "concrete" if r.next() < 0.25 else mat; var d := s * (0.6 + r.next()); var y := 0.08 + (1 - q / rad) * 0.5 * r.next()
		k.box(m, s, s * 0.6, d, x + cos(a) * q, y, z + sin(a) * q, r.next() * 3, r.next() * 3, r.next() * 3)
	k.wall(rad * 1.1, 0.5, rad * 1.1, x, 0.15, z, "rubble")
func house(ruined: bool) -> void:
	var w := 9.5 + r.next() * 2.5; var d := 7 + r.next() * 1.4; var h := 2.9; var rise := 2.5 + r.next() * 0.8; var m := "plaster" if r.next() < 0.5 else "brick"; var ruin := 0.75 if ruined else 0.0; var rm := "tiles" if r.next() < 0.55 else "slate"; var y := 0.25
	var win := func(c: float) -> Dictionary: return gap(c - 0.6, c + 0.6, 0.85, 2.2, not r.next() < 0.35)
	k.box("concrete", w + 0.3, 1.2, d + 0.3, 0, -0.35, 0, 0, 0, 0, W)
	wall(m, w, h, [win.call(-w * 0.32), gap(-0.55, 0.55, 0, 2.15), win.call(w * 0.32)], 0, y, d / 2, "x", ruin)
	wall(m, w, h, [win.call(-w * 0.3), win.call(0), win.call(w * 0.3)], 0, y, -d / 2, "x", ruin)
	wall(m, d - T, h, [win.call(0)], -w / 2, y, 0, "z", ruin); wall(m, d - T, h, [win.call(-d * 0.22), win.call(d * 0.22)], w / 2, y, 0, "z", ruin)
	wall("plaster", d - T, h, [gap(-0.6, 0.6, 0, 2.2)], w * 0.12, y, 0, "z", ruin * 0.9); k.box("floor", w - 0.4, 0.06, d - 0.4, 0, y + 0.01, 0)
	if not ruined:
		gable(m, d, rise, -w / 2 + T / 2, y + h, 0); gable(m, d, rise, w / 2 - T / 2, y + h, 0); roof(rm, w, d, rise, y + h)
		k.box("wood", w, 0.12, d, 0, y + h + 0.02, 0, 0, 0, 0, W); k.box("brick", 0.55, 1.7, 0.55, w * 0.24, y + h + rise + 0.1, d * 0.12, 0, 0, 0, W)
		if r.next() < 0.6: k.box(rm, 2.4, 0.09, 1.7, 0, y + 2.65, d / 2 + 0.8, 0.2, 0, 0, W); k.box("wood", 0.11, 2.5, 0.11, -1, y + 1.2, d / 2 + 1.45); k.box("wood", 0.11, 2.5, 0.11, 1, y + 1.2, d / 2 + 1.45)
		return
	if r.next() < 0.6: gable(m, d, rise, -w / 2 + T / 2, y + h, 0)
	roof(rm, w, d, rise, y + h, 0.4, func(i: int, s: int) -> bool: return i > 1 or odd(i, s, w) < 0.4, 7); var a := atan2(rise, d / 2)
	for i in 6:
		for s: int in [-1, 1]:
			if r.next() < 0.75: k.box("wood", 0.12, 0.16, MapGround.hyp(rise, d / 2), -w / 2 + (i + 0.5) * w / 6, y + h + rise / 2, s * d / 4, s * a)
	rubble(m, 90, w * 0.3, d * 0.35, 3.4); rubble(m, 70, -w * 0.1, -d * 0.55, 2.8); rubble(m, 40, w * 0.2, 0, 2.4)
## A modern family house: two storeys, a garage, a tiled or flat roof. `hurt` is the same house after a shell came through the roof.
func villa(w: float, d: float, hurt: bool) -> void:
	var h := 2.75; var m: String = ["render", "cream", "white", "brick", "render", "blue", "stucco", "charcoal"][int(r.next() * 8)]; var up := m
	if r.next() < 0.35: up = "deck" if r.next() < 0.5 else "charcoal"
	var flat := r.next() < 0.3; var rm := "tiles" if r.next() < 0.65 else "slate"; var ruin := 0.8 if hurt else 0.0; var y := 0.2; var y2 := y + h + 0.25
	var win := func(c: float, ww := 1.5, lo := 0.8, hi := 2.25) -> Dictionary: return gap(c - ww / 2, c + ww / 2, lo, hi, not hurt or r.next() < 0.2)
	k.box("concrete", w + 0.2, 1, d + 0.2, 0, -0.32, 0, 0, 0, 0, W)
	wall(m, w, h, [win.call(-w * 0.3, 2.2, 0.5), gap(-0.5, 0.5, 0, 2.15), win.call(w * 0.3)], 0, y, d / 2, "x", ruin * 0.25); wall(m, w, h, [win.call(-w * 0.26, 3.2, 0.05, 2.3), win.call(w * 0.12), win.call(w * 0.36, 1.0)], 0, y, -d / 2, "x", ruin * 0.25)
	for s: int in [-1, 1]: wall(m, d - T, h, [win.call(0)] if s < 0 else [], s * w / 2, y, 0, "z", ruin * 0.3)
	wall("plaster", d - T, h, [gap(-0.6, 0.6, 0, 2.2)], w * 0.1, y, 0, "z", ruin * 0.3)
	if not hurt: k.box("concrete", w, 0.25, d, 0, y + h + 0.125, 0, 0, 0, 0, W)
	else:
		for i in 5:
			if odd(i, w, d) < 0.62: k.box("concrete", w / 5, 0.25, d, -w / 2 + (i + 0.5) * w / 5, y + h + 0.125, 0, 0, 0, 0, W)
	wall(up, w, h, [win.call(-w * 0.32), win.call(0, 1.0), win.call(w * 0.32)], 0, y2, d / 2, "x", ruin); wall(up, w, h, [win.call(-w * 0.3, 2.2, 0.05, 2.3), win.call(w * 0.28)], 0, y2, -d / 2, "x", ruin)
	for s: int in [-1, 1]: wall(up, d - T, h, [win.call(0, 1.2)] if s > 0 else [], s * w / 2, y2, 0, "z", ruin)
	k.box("charcoal", 1.1, 2.15, 0.06, 0, y + 1.08, d / 2); k.box("concrete", 2.2, 0.12, 1.5, 0, 0.06, d / 2 + 0.85)
	if not hurt: k.box("charcoal", 2.2, 0.1, 1.3, 0, y + 2.5, d / 2 + 0.75, 0, 0, 0, W)
	var top := y2 + h; var rise := 2.4 + r.next() * 0.8; var a := atan2(rise, d / 2)
	if flat:
		if not hurt: k.box("concrete", w + 0.7, 0.28, d + 0.7, 0, top + 0.14, 0, 0, 0, 0, W); k.box("charcoal", w + 0.8, 0.16, d + 0.8, 0, top + 0.34, 0)
	else:
		if not hurt or r.next() < 0.7: gable(up, d, rise, -w / 2 + T / 2, top, 0)
		if not hurt: gable(up, d, rise, w / 2 - T / 2, top, 0)
		roof(rm, w, d, rise, top, 0.45, func(i: int, s: int) -> bool: return hurt and (i < 2 or odd(i, s, w) < 0.5), 7 if hurt else 1)
		if not hurt:
			k.box("concrete", w, 0.12, d, 0, top + 0.02, 0, 0, 0, 0, W); k.box("brick" if m == "brick" else "charcoal", 0.6, 1.5, 0.6, w * 0.28, top + rise + 0.1, -d * 0.1, 0, 0, 0, W)
			for u: float in [-w * 0.2, w * 0.06]: k.box("glass", 0.8, 0.06, 1.1, u, top + rise * 0.52 + 0.17, d * 0.24, a)
		else:
			for i in 8:
				for s: int in [-1, 1]:
					if r.next() < 0.75: k.box("dark", 0.1, 0.18, MapGround.hyp(rise, d / 2), -w / 2 + (i + 0.5) * w / 8, top + rise / 2, s * d / 4, s * a)
	var x := w / 2 + 1.75; var gd := 6.0; var z := d / 2 - gd / 2 - 0.4; var gm := "white" if up == m else m # the garage
	k.box(gm, 0.16, 2.5, gd, x + 1.62, 1.35, z, 0, 0, 0, W); k.box("concrete", 3.3, 0.2, gd, x, 0.02, z); k.box(gm, 3.3, 2.5, 0.16, x, 1.35, z - gd / 2 + 0.08, 0, 0, 0, W); k.box("zinc", 2.9, 2.2, 0.07, x, 1.2, z + gd / 2 - 0.1, 0, 0, 0, W); k.box("charcoal", 3.5, 0.2, gd + 0.3, x, 2.7, z, 0, 0, 0, W)
	if hurt: rubble(m, 90, w * 0.25, d * 0.5, 3.6); rubble(m, 60, -w * 0.1, -d * 0.6, 3); rubble("tiles", 50, -w * 0.2, d * 0.2, 2.8)
func warehouse(w: float, d: float, h: float) -> void:
	k.box("concrete", w + 0.4, 1.4, d + 0.4, 0, -0.55, 0, 0, 0, 0, W); var y := 0.15; var dw := minf(6, w * 0.26); var n := roundi(d / 6)
	for s: int in [-1, 1]:
		wall("brick", d, 1.4, [gap(-2.4, 2.4, 0, 1.4)], s * w / 2, y, 0, "z"); var strip := []
		for i in n:
			var c := -d / 2 + (i + 0.5) * d / n; var o := gap(c - d / n * 0.32, c + d / n * 0.32, h - 2.6 - 1.4, h - 1.1 - 1.4, r.next() < 0.55)
			if o.a > 2.5 or o.b < -2.5: strip.append(o)
		strip.append(gap(-2.4, 2.4, 0, 3)); wall("corrugated", d, h - 1.4, strip, s * w / 2, y + 1.4, 0, "z"); wall("corrugated", w, h, [gap(-dw / 2, dw / 2, 0, h * 0.62)], 0, y, s * d / 2, "x")
	# A shallow roof with its ridge along z and some sheets missing
	var rise := w * 0.12; var a := atan2(rise, w / 2); var sl := MapGround.hyp(rise, w / 2) + 0.5; var sg := d / n
	for s: int in [-1, 1]:
		for i in n:
			if r.next() >= 0.09: k.box("corrugated", sl, 0.1, sg, s * (sl / 2) * cos(a), y + h + rise - (sl / 2) * sin(a), -d / 2 + sg * (i + 0.5), 0, 0, -s * a, W)
	for s: int in [-1, 1]: k.shape("corrugated", MapKit.wedge(w, rise, 0.15), [], 0, y + h, s * d / 2 - 0.08); k.wall(w * 0.6, rise, 0.3, 0, y + h + rise / 2, s * d / 2)
	for i in n + 1:
		var z := -d / 2 + 0.4 + i * (d - 0.8) / n; k.box("steel", w, 0.16, 0.16, 0, y + h - 0.2, z)
		for s: int in [-1, 1]: k.box("steel", 0.22, h, 0.22, s * (w / 2 - 0.35), y + h / 2, z, 0, 0, 0, W)
		for s: int in [-1, 1]: k.box("steel", sl, 0.1, 0.1, s * w / 4, y + h + rise / 2 - 0.12, z, 0, 0, -s * a)
	for i in 14:
		var s := 0.9 + r.next() * 0.7; var x := (-1 if r.next() < 0.5 else 1) * (w * 0.3 + r.next() * w * 0.1); var z := (r.next() - 0.5) * d * 0.85; var st := 2 if r.next() < 0.4 else 1
		for q in st: k.box("wood", s, s * 0.8, s, x, y + s * 0.4 + q * s * 0.8, z, 0, r.next() * 0.4, 0, "crate")
func barn() -> void:
	var w := 16.0; var d := 9.0; var h := 4.0; var rise := 2.6; k.box("concrete", w + 0.2, 1, d + 0.2, 0, -0.4, 0, 0, 0, 0, W); var y := 0.1
	wall("brick", w, h, [gap(-2.2, 2.2, 0, 3.5)], 0, y, d / 2, "x"); wall("brick", w, h, [gap(-2.2, 2.2, 0, 3.5), gap(5, 6.2, 1.5, 2.6)], 0, y, -d / 2, "x")
	wall("brick", d - T, h, [], -w / 2, y, 0, "z"); wall("brick", d - T, h, [gap(-0.7, 0.7, 1.6, 2.8)], w / 2, y, 0, "z")
	gable("wood", d, rise, -w / 2 + 0.16, y + h, 0); gable("wood", d, rise, w / 2 - 0.16, y + h, 0); roof("corrugated", w, d, rise, y + h, 0.5, func(i: int, s: int) -> bool: return odd(i, s, 4) < 0.1, 6)
	for i in 5: k.box("wood", 0.16, 0.2, d, -w / 2 + (i + 0.5) * w / 5, y + h, 0)
static func sandbags(kit: MapKit, n: int, rows: int, x: float, y: float, z: float, ry: float, rand: Rand.Rng) -> void:
	var c := cos(ry); var s := sin(ry); var g := MapKit.ball(Vector3(0.58, 0.24, 0.36) * 0.5, 8, 6)
	for j in rows:
		for i in n: var u := (i - (n - 1) / 2.0 + (j % 2) * 0.5) * 0.52; var yaw := ry + (rand.next() - 0.5) * 0.16; kit.shape("bag", g[0], g[1], x + u * c, y + 0.1 + j * 0.19, z - u * s, 0, yaw, (rand.next() - 0.5) * 0.08)
	kit.wall(n * 0.52, rows * 0.2, 0.4, x, y + rows * 0.1, z, "sandbags", 0, ry)
func bunker() -> void:
	var w := 6.0; var d := 5.0; var h := 2.1; wall("concrete", w, h, [gap(-0.6, 0.6, 0, 1.95)], 0, 0, d / 2, "x"); wall("concrete", w, h, [gap(-1.6, 1.6, 1.15, 1.55)], 0, 0, -d / 2, "x")
	wall("concrete", d - T, h, [], -w / 2, 0, 0, "z"); wall("concrete", d - T, h, [], w / 2, 0, 0, "z"); k.box("concrete", w + 0.8, 0.5, d + 0.8, 0, h + 0.25, 0, 0, 0, 0, W); k.box("floor", w, 0.6, d, 0, -0.26, 0, 0, 0, 0, W)
	var g := MapKit.ball(Vector3(w * 0.62, 1, d * 0.62), 24, 10, 6.29, 1.57); k.shape("earth", g[0], g[1], 0, h + 0.25, 0)
	for i in 9: k.bar("wood", 0.13, d + 1.4, -w / 2 + 0.3 + i * 0.68, h + 0.62, 0, 8, "z")
	sandbags(k, 5, 5, -2, 0, d / 2 + 0.8, 0, r); sandbags(k, 5, 5, 2, 0, d / 2 + 0.8, 0, r); sandbags(k, 11, 4, 0, h + 0.5, d / 2 + 0.1, 0, r); sandbags(k, 11, 4, 0, h + 0.5, -d / 2 - 0.1, 0, r)
func tower() -> void:
	var H := 34.0; var n := 14; k.box("concrete", 3, 0.8, 3, 0, 0, 0, 0, 0, 0, W)
	for i in n:
		var y0 := i * H / n; var y1 := (i + 1) * H / n; var a := 1 - float(i) / n * 0.65; var b := 1 - (i + 1.0) / n * 0.65; var L := y1 - y0; var y := (y0 + y1) / 2 + 0.3
		for c: Array in [[1, 1], [1, -1], [-1, 1], [-1, -1]]: k.box("rust" if i % 4 < 2 else "white", 0.1, L * 1.02, 0.1, c[0] * (a + b) / 2, y, c[1] * (a + b) / 2, -c[1] * (a - b) / L, 0, c[0] * (a - b) / L)
		var dg := MapGround.hyp(L, 2 * a); var an := atan2(2 * a, L) * (1 if i % 2 else -1)
		for s: int in [-1, 1]: k.box("steel", 0.05, dg, 0.05, 0, y, s * (a + b) / 2, 0, 0, an); k.box("steel", 0.05, dg, 0.05, s * (a + b) / 2, y, 0, an)
		k.wall(a * 2, L, a * 2, 0, y, 0, "mast")
	for i in 6: k.box("white", 0.28, 1.9, 0.14, cos(i * 1.05) * 0.75, H - 1 - (i % 2) * 3, sin(i * 1.05) * 0.75, 0, -i * 1.05 + 1.57)
	k.bar("steel", 0.03, 4, 0, H + 2, 0, 6)
