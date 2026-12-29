class_name Rand
## 32-bit integer maths, done in 64 bits and masked.

const M := 0xFFFFFFFF
static var drawn := 0 # how many numbers were drawn in all, which is how tests find the moment two games part


class Rng:
	## mulberry32
	var s: int
	func _init(from: int) -> void:
		s = from & M
	func next() -> float:
		Rand.drawn += 1; s = (s + 0x6d2b79f5) & M
		var t := ((s ^ (s >> 15)) * (1 | s)) & M
		t = ((t + (((t ^ (t >> 7)) * (61 | t)) & M)) & M) ^ t
		return float((t ^ (t >> 14)) & M) / 4294967296.0
	## As many at once as the list is long, for what asks a lot of them
	func fill(out: PackedFloat64Array) -> void:
		var at := s
		for i in out.size():
			at = (at + 0x6d2b79f5) & M
			var t := ((at ^ (at >> 15)) * (1 | at)) & M
			t = ((t + (((t ^ (t >> 7)) * (61 | t)) & M)) & M) ^ t
			out[i] = float((t ^ (t >> 14)) & M) / 4294967296.0
		s = at
		Rand.drawn += out.size()


## Chance that nobody has seeded. Tests replace it with a counted one, so a whole battle can be replayed.
static var chance := Rng.new(int(Time.get_unix_time_from_system() * 1000.0))
static func any() -> float:
	return chance.next()


static func hash2(x: float, y: float, s := 0) -> float:
	var h := ((int(x) * 374761393) ^ (int(y) * 668265263) ^ (s * 1274126177)) & M
	h = ((h ^ (h >> 13)) * 1274126177) & M
	return float((h ^ (h >> 16)) & M) / 4294967296.0


static func vnoise(x: float, y: float, s := 0) -> float:
	var xi := floorf(x)
	var yi := floorf(y)
	var fx := x - xi
	var fy := y - yi
	var u := fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)
	var v := fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
	var a := hash2(xi, yi, s)
	var b := hash2(xi + 1.0, yi, s)
	var c := hash2(xi, yi + 1.0, s)
	var d := hash2(xi + 1.0, yi + 1.0, s)
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


static func fbm(x: float, y: float, oct: int, s := 0) -> float:
	var a := 0.5
	var r := 0.0
	var n := 0.0
	for i in oct:
		r += a * (vnoise(x, y, s + i) * 2.0 - 1.0)
		n += a
		a *= 0.5
		var t := x * 1.6 - y * 1.2
		y = x * 1.2 + y * 1.6
		x = t
	return r / n


static func smooth(a: float, b: float, x: float) -> float:
	var t := clampf((x - a) / (b - a), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)
