class_name Colliders
## Turned boxes in a grid of 16 m squares.
const S := 16.0
class Box:
	var c: PackedFloat64Array; var h: PackedFloat64Array; var m: PackedFloat64Array; var r: float; var what: String; var ref: Variant = null
var g := {}

func key(a: int, b: int) -> int: return (a + 512) * 2048 + b + 512
func add(b: Box) -> void:
	for i in range(floori((b.c[0] - b.r) / S), floori((b.c[0] + b.r) / S) + 1):
		for j in range(floori((b.c[2] - b.r) / S), floori((b.c[2] + b.r) / S) + 1):
			var k := key(i, j)
			if not g.has(k): g[k] = []
			g[k].append(b)
func near(x: float, z: float, r: float) -> Array:
	var out := {}
	for i in range(floori((x - r) / S), floori((x + r) / S) + 1):
		for j in range(floori((z - r) / S), floori((z + r) / S) + 1):
			for b in g.get(key(i, j), []): out[b] = true
	return out.keys()

static func sphere_box(b: Box, x: float, y: float, z: float, r: float) -> SimEnv.Contact:
	var dx := x - b.c[0]; var dy := y - b.c[1]; var dz := z - b.c[2]; var R := r + b.r
	if dx * dx + dy * dy + dz * dz > R * R: return null
	var m := b.m; var h := b.h; var l := PackedFloat64Array([dx * m[0] + dy * m[1] + dz * m[2], dx * m[3] + dy * m[4] + dz * m[5], dx * m[6] + dy * m[7] + dz * m[8]])
	var q := PackedFloat64Array([0, 0, 0]); var d2 := 0.0
	for i in 3: q[i] = clampf(l[i], -h[i], h[i]); d2 += (l[i] - q[i]) * (l[i] - q[i])
	var n := PackedFloat64Array([0, 0, 0]); var depth := 0.0
	if d2 > 1e-12:
		if d2 >= r * r: return null
		var d := sqrt(d2); depth = r - d
		for i in 3: n[i] = (l[i] - q[i]) / d
	else:
		var bi := 0; var bd := 1e9
		for i in 3:
			var e := h[i] - absf(l[i])
			if e < bd: bd = e; bi = i
		n[bi] = -1.0 if l[bi] < 0.0 else 1.0; depth = bd + r
	return SimEnv.Contact.new(n[0] * m[0] + n[1] * m[3] + n[2] * m[6], n[0] * m[1] + n[1] * m[4] + n[2] * m[7], n[0] * m[2] + n[1] * m[5] + n[2] * m[8], depth, b.what, b.ref)
func remove(b: Box) -> void:
	for i in range(floori((b.c[0] - b.r) / S), floori((b.c[0] + b.r) / S) + 1):
		for j in range(floori((b.c[2] - b.r) / S), floori((b.c[2] + b.r) / S) + 1):
			var k := key(i, j)
			if g.has(k): g[k].erase(b)
## How far along a to e a line first meets a box, 0 to 1, or -1 for never
static func ray_box(b: Box, a: PackedFloat64Array, e: PackedFloat64Array) -> float:
	var m := b.m; var t0 := 0.0; var t1 := 1.0
	for i in 3:
		var o := i * 3; var p := (a[0] - b.c[0]) * m[o] + (a[1] - b.c[1]) * m[o + 1] + (a[2] - b.c[2]) * m[o + 2]; var d := (e[0] - a[0]) * m[o] + (e[1] - a[1]) * m[o + 1] + (e[2] - a[2]) * m[o + 2]
		if absf(d) < 1e-9:
			if absf(p) > b.h[i]: return -1.0
			continue
		var u := (-b.h[i] - p) / d; var v := (b.h[i] - p) / d
		t0 = maxf(t0, minf(u, v)); t1 = minf(t1, maxf(u, v))
		if t0 > t1: return -1.0
	return t0
func _along(a: PackedFloat64Array, e: PackedFloat64Array) -> Array:
	var L := sqrt((e[0] - a[0]) * (e[0] - a[0]) + (e[2] - a[2]) * (e[2] - a[2])); var n := maxi(1, ceili(L / 12)); var out := {}; var done := {}
	for i in n + 1:
		var x := a[0] + (e[0] - a[0]) * i / n; var z := a[2] + (e[2] - a[2]) * i / n
		for p in range(floori((x - 6) / S), floori((x + 6) / S) + 1):
			for q in range(floori((z - 6) / S), floori((z + 6) / S) + 1):
				var k := key(p, q)
				if done.has(k): continue
				done[k] = true
				for b in g.get(k, []): out[b] = true
	return out.keys()
## Whether anything solid stands between two points
func blocked(a: PackedFloat64Array, e: PackedFloat64Array) -> bool:
	var ax := a[0]; var az := a[2]; var dx := e[0] - ax; var dz := e[2] - az; var L := sqrt(dx * dx + dz * dz); var n := maxi(1, ceili(L / 12)); var done := {}; var ux := dx / L if L > 0 else 0.0; var uz := dz / L if L > 0 else 0.0
	for i in n + 1:
		var x := ax + dx * i / n; var z := az + dz * i / n
		for p in range(floori((x - 6) / S), floori((x + 6) / S) + 1):
			for q in range(floori((z - 6) / S), floori((z + 6) / S) + 1):
				var k := (p + 512) * 2048 + q + 512
				if done.has(k): continue
				done[k] = true
				var l: Variant = g.get(k)
				if l == null: continue
				for b: Box in l: # most boxes are nowhere near the line: ask that first
					if absf((b.c[0] - ax) * uz - (b.c[2] - az) * ux) <= b.r + 1e-6 and ray_box(b, a, e) >= 0.0: return true
	return false
## The first thing something flying from a to e runs into, {t, box}, or null. Wires and thin posts do not stop a shell.
func first(a: PackedFloat64Array, e: PackedFloat64Array) -> Variant:
	var best: Variant = null
	for b: Box in _along(a, e):
		if b.what == "wire" or b.h[0] + b.h[1] + b.h[2] - maxf(b.h[0], maxf(b.h[1], b.h[2])) - minf(b.h[0], minf(b.h[1], b.h[2])) < 0.2: continue
		var t := ray_box(b, a, e)
		if t >= 0.0 and (best == null or t < best.t): best = {"t": t, "box": b}
	return best
