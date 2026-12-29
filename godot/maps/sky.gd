class_name MapSky
## Turns a photo of the whole sky into what a map is lit with: the photo without its sun, a sun of its own that can cast shadows, how bright and how hazy it all is, and the blurred copies that surfaces reflect.
const NIGHT := 0.2
## sun: strength against the photo, whose sun is clipped. fill: light from the sky. back: how bright the photo is drawn. tint and sat: the camera. warm: laid over the sunlight. dim: how much of the photo's light is left
const ALL := {
	"day": {"file": "kloofendal_48d_partly_cloudy_puresky", "exposure": 1.7, "sun": 2.2, "fill": 0.75, "fog": 0.00022, "back": 0.84, "tint": [1.03, 1.0, 0.95], "sat": 1.22, "warm": [1.0, 0.93, 0.8]},
	"sunset": {"file": "qwantani_sunset_puresky", "exposure": 1.5, "sun": 1.5, "fill": 0.85, "fog": 0.00032, "back": 0.5, "tint": [1.02, 1.0, 0.98], "sat": 1.18, "warm": [0.97, 1.06, 1.25]},
	"overcast": {"file": "kloofendal_overcast_puresky", "exposure": 1.0, "sun": 1.0, "fill": 1.0, "fog": 0.00055, "back": 0.62, "tint": [1.05, 1.0, 0.93], "sat": 1.3, "warm": [1.0, 1.0, 1.0]},
	# The midday photo with nearly all its light taken away. Its sun stands in for a high moon, so shadows and cloud edges stay crisp.
	"night": {"file": "kloofendal_48d_partly_cloudy_puresky", "exposure": 1.7 * NIGHT, "sun": 2.4 * NIGHT, "fill": 0.7 * NIGHT, "fog": 0.0004, "back": 0.35 * NIGHT, "tint": [0.82, 0.96, 1.2], "sat": 0.72, "warm": [0.72, 0.86, 1.1], "dim": NIGHT},
}
var W: int; var H: int; var px: PackedFloat32Array
## Rows shared out over the processor: one(row) for each, answers in order
static func rows(n: int, one: Callable) -> Array:
	var out := []; out.resize(n); WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(func(i: int) -> void: out[i] = one.call(i), n, 2)); return out
func _toward(x: int, y: int) -> Vector3:
	var th := ((x + 0.5) / W - 0.5) * TAU; var ph := (0.5 - (y + 0.5) / H) * PI; return Vector3(cos(th) * cos(ph), sin(ph), sin(th) * cos(ph))
## Godot cuts brightness off at 65,408 when it opens a photo, and the sun is brighter. Rows that reach it are read again from the file: four runs of packed bytes to a row, red, green, blue and the power of two they share.
func _sun_rows(path: String) -> void:
	var bright := {}
	for y in H / 2:
		var line := px.slice(y * W * 3, (y + 1) * W * 3); line.sort()
		if line[-1] > 65000: bright[y] = true
	if bright.is_empty(): return
	var b := FileAccess.get_file_as_bytes(path); var at := 0
	while not (b[at] == 10 and b[at + 1] == 10): at += 1
	at += 2
	while b[at] != 10: at += 1 # the line that gives the size
	at += 1
	for y in int(bright.keys().max()) + 1:
		at += 4; var row := PackedByteArray(); var keep := bright.has(y)
		for c in 4:
			var x := 0
			while x < W:
				var n := b[at]; at += 1
				if n > 128:
					n -= 128
					if keep: var run := PackedByteArray(); run.resize(n); run.fill(b[at]); row.append_array(run)
					at += 1
				else:
					if keep: row.append_array(b.slice(at, at + n))
					at += n
				x += n
		if keep:
			for x in W:
				var k := pow(2.0, row[W * 3 + x] - 128) / 255.0
				for c in 3: px[(y * W + x) * 3 + c] = row[W * c + x] * k
var pictures: SkyPhoto ## none if another sky has the same ones
func made(id: String, low := false) -> SkyLight:
	var s: Dictionary = ALL[id]; var im := Image.load_from_file(ProjectSettings.globalize_path("res://source/sky/%s%s.hdr" % [s.file, "" if low else "_4k"])); im.convert(Image.FORMAT_RGBF); W = im.get_width(); H = im.get_height(); px = im.get_data().to_float32_array(); var o := SkyLight.new()
	for i in px.size(): px[i] *= 256.0 / 255.0 # full in a photo is 255; Godot reads it as 256
	_sun_rows(ProjectSettings.globalize_path("res://source/sky/%s%s.hdr" % [s.file, "" if low else "_4k"]))
	# The brightest spot, the average of the upper half, and the colour just over the horizon
	var top := rows(H / 2, func(y: int) -> Array:
		var best := 0.0; var at := 0; var sum := 0.0; var el := (0.5 - (y + 0.5) / H) * 180; var low_ := el > 0.5 and el < 7; var r := 0.0; var g := 0.0; var b := 0.0; var i := y * W * 3
		for x in W:
			var l := px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722; sum += minf(l, 50)
			if l > best: best = l; at = x
			if low_: r += minf(px[i], 6); g += minf(px[i + 1], 6); b += minf(px[i + 2], 6)
			i += 3
		return [best, at, sum * cos((0.5 - (y + 0.5) / H) * PI), r, g, b, W if low_ else 0])
	var best := 0.0; var sun := Vector2i(); var sum := 0.0; var ws := 0.0; var hor := [0.0, 0.0, 0.0]; var hw := 0.0
	for y in H / 2:
		var q: Array = top[y]; sum += q[2]; ws += W * cos((0.5 - (y + 0.5) / H) * PI); hw += q[6]
		for c in 3: hor[c] += q[3 + c]
		if q[0] > best: best = q[0]; sun = Vector2i(q[1], y)
	var avg := sum / ws; var clip := avg * 9; var seen := _toward(sun.x, sun.y); var d_a := TAU / W * (PI / H)
	# The sun's energy moves out of the photo and into a light that can cast shadows
	var parts := rows(H, func(y: int) -> Array:
		var w := cos((0.5 - (y + 0.5) / H) * PI) * d_a; var line := px.slice(y * W * 3, (y + 1) * W * 3); var r := 0.0; var g := 0.0; var b := 0.0; var i := 0
		for x in W:
			var l := line[i] * 0.2126 + line[i + 1] * 0.7152 + line[i + 2] * 0.0722
			if l > clip: var k := (1 - clip / l) * w; r += line[i] * k; g += line[i + 1] * k; b += line[i + 2] * k; var f := clip / l; line[i] *= f; line[i + 1] *= f; line[i + 2] *= f
			i += 3
		return [line, r, g, b])
	var E := [0.0, 0.0, 0.0]; px = PackedFloat32Array()
	for q: Array in parts:
		px.append_array(q[0]); for c in 3: E[c] += q[1 + c]
	parts.clear(); var from: String = ALL.keys().filter(func(k: String) -> bool: return ALL[k].file == s.file)[0]; o.pictures = from + ("-low" if low else "") + "-photo"
	if from == id: pictures = SkyPhoto.new(); pictures.photo = Image.create_from_data(W, H, false, Image.FORMAT_RGBF, px.to_byte_array()); pictures.mirror = _blurred()
	var I: float = maxf(maxf(E[0], E[1]), E[2]); var e := I if I > 1e-4 else 0.0; var dir := seen; var el := asin(dir.y); var dim: float = s.get("dim", 1.0)
	if el < 0.16: var f := cos(0.16) / cos(el); dir = Vector3(dir.x * f, sin(0.16), dir.z * f).normalized()
	if id == "overcast": dir = Vector3(dir.x, maxf(dir.y, 0.7), dir.z).normalized()
	o.sun_dir = dir; o.sun_power = minf(e, avg * PI * 7) * s.sun
	o.sun_color = Vector3((E[0] / I if e else 1.0) * s.warm[0], (E[1] / I if e else 1.0) * s.warm[1], (E[2] / I if e else 1.0) * s.warm[2])
	o.back = s.back; o.tint = Vector3(s.tint[0], s.tint[1], s.tint[2]); o.sat = s.sat; o.gain = 1 / dim; o.fill = s.fill
	o.exposure = s.exposure * 1.75 * PI / (avg * PI * 0.75 * s.fill + o.sun_power * maxf(0.35, dir.y) * 0.8)
	if id != "overcast": o.disc_dir = seen; o.disc_color = o.sun_color * avg * 6 * dim
	o.fog = Vector3(hor[0], hor[1], hor[2]) / hw * s.back; o.haze = s.fog; o.ambient = Vector3(avg, avg, avg * 1.05) * 0.8 * dim
	return o

# ---------------------------------------------------------------- what surfaces reflect
## Six faces of a cube side by side, sharp at the bottom of the sheet and more blurred the higher up, as world/shaders/common.gdshaderinc reads it
const WIDE := 1536; const TALL := 2048; const TOP := 9; const LEAST := 4
const EXTRA := [0.125, 0.215, 0.35, 0.446, 0.526, 0.582]
const G := 1.618033988749895
const AXES: Array[Vector3] = [Vector3(-G, 1 / G, 0), Vector3(G, 1 / G, 0), Vector3(-1 / G, 0, G), Vector3(1 / G, 0, G), Vector3(0, G, -1 / G), Vector3(0, G, 1 / G), Vector3(-1, 1, -1), Vector3(1, 1, -1), Vector3(-1, 1, 1), Vector3(1, 1, 1)]
static func _direction(u: float, v: float, face: int) -> Vector3:
	u = 2 * u - 1; v = 2 * v - 1
	match face:
		0: return Vector3(1, v, u)
		1: return Vector3(-u, 1, -v)
		2: return Vector3(-u, v, 1)
		3: return Vector3(-1, v, -u)
		4: return Vector3(-u, -1, v)
	return Vector3(u, v, -1)
static func _size(lod: int) -> int: return 1 << maxi(TOP - lod, LEAST)
static func _corner(lod: int) -> Vector2i: return Vector2i(3 * _size(lod) * maxi(0, lod - TOP + LEAST), 4 * (512 - _size(lod)))
## Works out one level: one(direction) -> colour for every dot of its six faces, put into the sheet afterwards
static func _level(sheet: PackedFloat32Array, lod: int, one: Callable) -> PackedFloat32Array:
	var n := _size(lod); var at := _corner(lod); var t := 1.0 / (n - 2)
	var lines := rows(n * 2, func(y: int) -> PackedFloat32Array:
		var out := PackedFloat32Array(); out.resize(n * 9); var v := -t + (1 + 2 * t) * (y % n + 0.5) / n; var o := 0
		for x in n * 3:
			var c: Vector3 = one.call(_direction(-t + (1 + 2 * t) * (x % n + 0.5) / n, v, x / n + (3 if y >= n else 0))); out[o] = c.x; out[o + 1] = c.y; out[o + 2] = c.z; o += 3
		return out)
	for y in n * 2:
		var o := ((at.y + y) * WIDE + at.x) * 3; var l: PackedFloat32Array = lines[y]
		for i in l.size(): sheet[o + i] = l[i]
	return sheet
func _blurred() -> Image:
	# At most 2,048 wide: no surface in the game is smooth enough to show more
	var s := maxi(1, roundi(W / 2048.0)); var w := W / s; var h := H / s; var small := px
	if s > 1:
		var got := rows(h, func(y: int) -> PackedFloat32Array:
			var out := PackedFloat32Array(); out.resize(w * 3)
			for x in w:
				for c in 3:
					var v := 0.0
					for j in s:
						for i in s: v += px[((y * s + j) * W + x * s + i) * 3 + c]
					out[x * 3 + c] = minf(v / (s * s), 6e4)
			return out)
		small = PackedFloat32Array(); for l: PackedFloat32Array in got: small.append_array(l)
	var sheet := PackedFloat32Array(); sheet.resize(WIDE * TALL * 3)
	sheet = _level(sheet, 0, func(d: Vector3) -> Vector3:
		d = d.normalized(); var x := clampf((atan2(d.z, d.x) / TAU + 0.5) * w - 0.5, 0, w - 1); var y := clampf((0.5 - asin(clampf(d.y, -1, 1)) / PI) * h - 0.5, 0, h - 1); var i := int(x); var j := int(y); var fx := x - i; var fy := y - j; var a := (j * w + i) * 3; var b := a + (3 if i < w - 1 else 0); var down := w * 3 if j < h - 1 else 0
		return Vector3(small[a], small[a + 1], small[a + 2]) * (1 - fx) * (1 - fy) + Vector3(small[b], small[b + 1], small[b + 2]) * fx * (1 - fy) + Vector3(small[a + down], small[a + down + 1], small[a + down + 2]) * (1 - fx) * fy + Vector3(small[b + down], small[b + down + 1], small[b + down + 2]) * fx * fy)
	var sig := [0.0]
	for i in range(1, TOP - LEAST + 1): sig.append(1.0 / _size(i))
	sig.append_array(EXTRA); var other := sheet.duplicate()
	for i in range(1, sig.size()):
		var sigma: float = sqrt(sig[i] * sig[i] - sig[i - 1] * sig[i - 1]); var pole := AXES[(sig.size() - i - 1) % AXES.size()]
		other = _half(sheet, other, i - 1, i, sigma, pole, true); sheet = _half(other, sheet, i, i, sigma, pole, false)
	var im := Image.create_from_data(WIDE, TALL, false, Image.FORMAT_RGBF, sheet.to_byte_array()); im.convert(Image.FORMAT_RGBAH); return im
## One half of a round blur: along the lines about the pole, or towards it
static func _half(from: PackedFloat32Array, to: PackedFloat32Array, lod_in: int, lod_out: int, sigma: float, pole: Vector3, along: bool) -> PackedFloat32Array:
	var step := PI / (2 * (_size(lod_in) - 1)); var wide := sigma / step; var n := mini(20, 1 + int(3 * wide)); var weight := PackedFloat64Array(); var sum := 0.0
	for i in n: var k := exp(-pow(i / wide, 2) / 2); weight.append(k); sum += k if i == 0 else 2 * k
	for i in n: weight[i] /= sum
	var size := float(_size(lod_in)); var at := _corner(lod_in)
	return _level(to, lod_out, func(d: Vector3) -> Vector3:
		var axis := pole if along else pole.cross(d)
		if axis == Vector3.ZERO: axis = Vector3(d.z, 0, -d.x)
		axis = axis.normalized(); var side := axis.cross(d); var up := axis * axis.dot(d); var out := Vector3.ZERO
		for i in range(1 - n, n):
			var c := cos(step * i); var q := d * c + side * sin(step * i) + up * (1 - c); var a := q.abs(); var face := (0 if q.x > 0 else 3) if a.x > a.z and a.x > a.y else (2 if q.z > 0 else 5) if a.x <= a.z and a.z > a.y else (1 if q.y > 0 else 4); var u: float; var v: float
			match face:
				0: u = q.z / a.x; v = q.y / a.x
				1: u = -q.x / a.y; v = -q.z / a.y
				2: u = -q.x / a.z; v = q.y / a.z
				3: u = -q.z / a.x; v = q.y / a.x
				4: u = -q.x / a.y; v = q.z / a.y
				_: u = q.x / a.z; v = q.y / a.z
			var x := at.x + (face % 3) * size + (u + 1) * 0.5 * (size - 2) + 0.5; var y := at.y + (size if face > 2 else 0.0) + (v + 1) * 0.5 * (size - 2) + 0.5; var ix := int(x); var iy := int(y); var fx := x - ix; var fy := y - iy; var o := (iy * WIDE + ix) * 3; var e := o + WIDE * 3
			out += (Vector3(from[o], from[o + 1], from[o + 2]).lerp(Vector3(from[o + 3], from[o + 4], from[o + 5]), fx)).lerp(Vector3(from[e], from[e + 1], from[e + 2]).lerp(Vector3(from[e + 3], from[e + 4], from[e + 5]), fx), fy) * weight[absi(i)]
		return out)
