class_name MapCityLight
## Daylight between the buildings of Kesten, a dot for every 2 m: how high up the shade reaches, how built up it is round about, how hard the war hit, and lamplight. Read by the city's own shaders.
const LN := 1024
var shade := PackedFloat32Array(); var crowd := PackedFloat32Array()
var _b: MapBlocks

func _init(blocks: MapBlocks) -> void: _b = blocks; _crowding(blocks.tops)
## sun: towards it. night: how much of the lamplight is on, 0 to 1. Four half floats for each dot.
func made(zones: Array, sun: Vector3, night: float) -> PackedByteArray:
	_shade(_b.tops, sun); var glow := PackedFloat32Array(); glow.resize(LN * LN)
	if night > 0: _shops(glow)
	var rows := []; rows.resize(LN)
	MapGround.rows(LN, func(j: int) -> void:
		var o := PackedByteArray(); o.resize(LN * 8)
		for i in LN: var k := j * LN + i; o.encode_half(i * 8, shade[k]); o.encode_half(i * 8 + 2, crowd[k]); o.encode_half(i * 8 + 4, MapScars.war_at(zones, i * 2 - 1024, j * 2 - 1024)); o.encode_half(i * 8 + 6, glow[k])
		rows[j] = o)
	return MapGround.joined(rows)
## The tops of the buildings swept away from the sun. Each dot has the shade of the one before it towards the sun, a little lower.
func _shade(tops: PackedFloat32Array, sun: Vector3) -> void:
	shade = PackedFloat32Array(); shade.resize(LN * LN); var hl := maxf(1e-6, CityMesh.hyp(sun.x, sun.z)); var dx := sun.x / hl; var dz := sun.z / hl; var by := absf(dx) >= absf(dz); var big := maxf(absf(dx), absf(dz)); var step := 1 if (dx if by else dz) > 0 else -1; var slip := (dz if by else dx) / big; var drop := 2 / big * sun.y / hl; var s0 := floori(slip); var f := slip - s0
	for a0 in range(1, LN):
		var a := LN - 1 - a0 if step > 0 else a0; var p := a + step; var o := a if by else a * LN; var from := p if by else p * LN; var m := LN if by else 1; var was := 0.0
		if s0 >= 0 and s0 < LN: was = maxf(shade[from + s0 * m], tops[from + s0 * m])
		for b in LN:
			var q := b + s0 + 1; var now := 0.0
			if q >= 0 and q < LN: now = maxf(shade[from + q * m], tops[from + q * m])
			shade[o + b * m] = maxf(0, was * (1 - f) + now * f - drop); was = now
## The mean height within about 30 m: a running sum each way, twice
func _crowding(tops: PackedFloat32Array) -> void:
	const R := 14; crowd = tops.duplicate(); var tmp := PackedFloat32Array(); tmp.resize(LN * LN)
	for turn in 4:
		var from := tmp if turn % 2 else crowd; var to := PackedFloat32Array(); to.resize(LN * LN); var line := LN if turn % 2 == 0 else 1; var step := 1 if turn % 2 == 0 else LN
		for j in LN:
			var s := 0.0
			for i in range(-R, LN):
				if i + R < LN: s += from[j * line + (i + R) * step]
				if i - R - 1 >= 0: s -= from[j * line + (i - R - 1) * step]
				if i >= 0: to[j * line + i * step] = s / (R * 2 + 1)
		if turn % 2: crowd = to
		else: tmp = to
## Shops and lobbies light the pavement in front of them
func _shops(glow: PackedFloat32Array) -> void:
	const R := 7.0
	for b: Dictionary in _b.shells:
		for e: Dictionary in b.vols:
			var v: CityMesh.Shape = e.shape
			if v.y != 0 or not v.style in ["shop", "lobby"]: continue
			for s in v.sides:
				for i in range(0, ceili(s.L), 5):
					var p := v.F.exact((s.ax + (s.bx - s.ax) * i / s.L) * 1.06, 0, (s.az + (s.bz - s.az) * i / s.L) * 1.06)
					for j in range(-4, 5):
						for k in range(-4, 5):
							var a := CityMesh.round_((p[0] + 1024) / 2) + k; var c := CityMesh.round_((p[2] + 1024) / 2) + j; var q := CityMesh.hyp(a * 2 - 1024 - p[0], c * 2 - 1024 - p[2]) / R
							if a >= 0 and c >= 0 and a < LN and c < LN and q < 1: glow[c * LN + a] = minf(1.6, glow[c * LN + a] + 0.32 * (1 - q) * (1 - q) * (1 + q))
