class_name MapScars
## What the war did to Kesten before the player got here: walls blown in, soot, rubble in the street, and the rooms that lie open. Each map of the town has its own.

var shells: Array[CityMesh.Shell] = [] # the buildings of MapBlocks, in the same order, as they stand when a mission begins
var rooms := {} # building -> CityMesh.Soup: storeys that are open to the street
var _r := Rand.Rng.new(4242)

## How hard the war has hit a place, 0 to 1
static func war_at(zones: Array, x: float, z: float) -> float:
	var k := 0.0
	for q: Dictionary in zones: k = maxf(k, q.k * (1 - Rand.smooth(q.r * 0.66, q.r, CityMesh.hyp(q.x - x, q.z - z))))
	return clampf(k * (0.75 + 0.5 * Rand.vnoise(x / 45, z / 45, 33)), 0, 1) if k else 0.0

func _init(blocks: MapBlocks, zones: Array) -> void:
	for q: Dictionary in blocks.shells:
		var s := CityMesh.Shell.new(); s.id = q.id; s.x = q.x; s.z = q.z; s.r = q.r; s.made = q.made; s.cells = q.cells; shells.append(s)
		for e: Dictionary in q.vols:
			var v: CityMesh.Shape = e.shape; var f := CityMesh.Floors.new(); f.shape = v; f.n = v.n; f.state.resize(v.bays * v.rows); f.soot.resize(v.bays * v.rows); f.at = CityMesh.v3(v.x, City.KERB + v.y + v.H / 2, v.z); f.R = CityMesh.hyp3(v.w, v.d, v.H + v.slant * 2) / 2; s.vols.append(f)
	var r := Rand.Rng.new(9)
	for s in shells:
		var k := war_at(zones, s.x, s.z)
		if k < 0.1: continue
		for i in mini(7, floori(k * k * s.cells / 55.0 + r.next() * k * 3.2)):
			var v: CityMesh.Shape = s.vols[floori(r.next() * s.vols.size())].shape; var bay := floori(r.next() * v.bays); var c := v.cell(bay, floori(r.next() * v.n)); _hit(CityMesh.v3(c.x + c.nx * 0.3, c.y, c.z + c.nz * 0.3), 1.4 + r.next() * 2.4 * (0.4 + k), 0.35 + k * 0.4)
	for s in shells:
		for f: CityMesh.Floors in s.vols: f.boxes = City.solids_of(f)
		if not s.vols.any(func(f: CityMesh.Floors) -> bool: return f.open.size() > 0): continue
		var B := CityMesh.Builder.new(CityMesh.Soup.new()); rooms[s.id] = B.soup
		for f: CityMesh.Floors in s.vols:
			for k: int in f.open: City.storey(f, k, B)
		City.rubble(s, B)
## One old hit. Like City.blast, but nothing flies about any more.
func _hit(p: PackedFloat64Array, R: float, burn: float) -> void:
	var reach := R * 3.4 + 1.5; var q := _r
	for s in shells:
		if s.made or CityMesh.hyp(s.x - p[0], s.z - p[2]) > s.r + reach: continue
		for f: CityMesh.Floors in s.vols:
			var v := f.shape; var fh := v.fh; var y := p[1] - v.F.y; var k0 := maxi(0, floori((y - reach) / fh)); var k1 := mini(f.n - 1, floori((y + reach) / fh)); var glass: bool = v.st.win[1] > 0; var changed := false
			if CityMesh.hyp3(f.at[0] - p[0], f.at[1] - p[1], f.at[2] - p[2]) > f.R + reach: continue
			for i in v.bays:
				for k in range(k0, k1 + 1):
					if v.bare(k): continue
					var o := k * v.bays + i; var c := v.cell(i, k); var dx := p[0] - c.x; var dy := p[1] - c.y; var dz := p[2] - c.z; var D := CityMesh.hyp3(maxf(0, absf(dx * c.nz - dz * c.nx) - c.side.L / c.side.nb / 2), maxf(0, absf(dy) - fh / 2), dx * c.nx + dz * c.nz)
					if D > reach: continue
					if f.state[o] != City.GONE and D < R * (0.7 + 0.3 * q.next()):
						f.state[o] = City.GONE; changed = true; f.soot[o] = maxi(f.soot[o], 90)
						if q.next() < burn:
							for e: Array in [[0, 230], [1, 225], [2, 120]]:
								if k + e[0] < v.rows: f.soot[o + e[0] * v.bays] = maxi(f.soot[o + e[0] * v.bays], e[1])
						if q.next() < 0.25 and v.y < 1 + fh * 6: s.heap.append([c.x + c.nx * 2.4, 0, c.z + c.nz * 2.4])
					elif not f.state[o] and glass and D < R * 3.4 * (0.45 + 0.55 * q.next()): f.state[o] = City.GLASS; changed = true
			if not changed: continue
			for k in range(k0, k1 + 1):
				if v.bare(k) or f.open.has(k): continue
				for i in v.bays:
					if f.state[k * v.bays + i]: f.open[k] = true; break
