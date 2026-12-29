class_name City
extends RefCounted
## Kesten as built: every tall block in one material, a damage map with one dot for each bay of each storey, and storeys that only get floors, rooms and their own colliders once something has blown a hole in them.

const NEAR_FINE := 420.0
const NEAR_GUTS := 430.0
const GLASS := 128
const GONE := 255
const KERB := 0.13
const LN := 1024

var w: BakedMap; var town: TownMap; var look: Dictionary; var solid: Array; var grid: Colliders; var plain := false; var group := Node3D.new()
var shells: Array[CityMesh.Shell] = []; var tall: Array[CityMesh.Shell] = []; var tops: PackedFloat32Array; var falls: CityFalls; var breaks: CityBreaks; var houses: CityHouses; var r := Rand.Rng.new(4243)
var throw_piece := Callable()
var on_dust := func(_p: PackedFloat64Array, _k: float) -> void: pass
var on_cloud := func(_p: PackedFloat64Array, _v: PackedFloat64Array, _k: float) -> void: pass
var on_burn := func(_p: PackedFloat64Array, _k: float) -> void: pass
var on_fall := func(_at: PackedFloat64Array, _volume: float, _r: float, _within: Callable, _count := true, _after := 0.5) -> void: pass
var homes: Array[CityMesh.Shell] = []
var busy: bool:
	get: return falls.busy
var _state: PackedByteArray; var _im: Image; var _tex: ImageTexture; var _sent := true; var _chunks: Array = []; var _near := {}; var _reach := 0.0; var _later: Array = []; var _watch: Array = []; var _turn := 0; var _cracked := false; var _mats := {}; var _lit: Array[ShaderMaterial] = []

func _init(map: BakedMap) -> void:
	w = map; grid = w.grid; plain = w.plain; var dir := w.id + "/"; town = Store.res("city/town.res"); var war: WarMap = Store.res(dir + "war.res"); look = town.look; CityMesh.load_tables(look); tops = town.tops.duplicate(); _state.resize(int(look.wide) * int(look.rows) * 2)
	solid = BakedMap.boxes_from(town.walls, town.kinds); var hung := BakedMap.boxes_from(town.hung, town.hung_kinds); var stood := BakedMap.boxes_from(war.walls, war.kinds); var n := 0
	for b in solid: grid.add(b)
	if not plain: _light(dir)
	breaks = CityBreaks.new(self); falls = CityFalls.new(self)
	for i in town.shells.size():
		var q: Dictionary = town.shells[i]; var s := CityMesh.Shell.new(); s.id = q.id; s.x = q.x; s.z = q.z; s.r = q.r; s.seed_ = q.seed; s.home = q.home; s.made = q.made; s.cells = q.cells; s.heap = war.heaps[i]; shells.append(s)
		if s.home: homes.append(s)
		if s.made: var k := Vector2i(floori(s.x / 64), floori(s.z / 64)); _reach = maxf(_reach, s.r); (_near.get_or_add(k, []) as Array).append(shells.size() - 1)
		else: tall.append(s)
		for j: int in q.vols.size():
			var e: Dictionary = q.vols[j]; var was: Dictionary = war.stacks[i][j]; var boxes := stood.slice(n, n + int(was.walls)); n += int(was.walls)
			if s.made: # a house modelled as a whole, or put together from parts: its storeys only stop drones
				s.plots.append([e.v, boxes + Array(e.own).map(func(k: int) -> Colliders.Box: return solid[k])])
				for b in boxes: grid.add(b)
				continue
			var f := CityMesh.Floors.new(); var v := CityMesh.Shape.new(e.v, KERB); f.shape = v; f.i = s.vols.size(); v.at0 = e.at[0]; v.at1 = e.at[1]; f.n = v.n; f.state0 = was.state; f.soot0 = was.soot; f.state = f.state0.duplicate(); f.soot = f.soot0.duplicate(); f.open0 = Array(was.open); f.at = PackedFloat64Array([v.x, KERB + v.y + v.H / 2, v.z]); f.R = CityMesh.hyp3(v.w, v.d, v.H + v.slant * 2) / 2
			for k in f.open0: f.open[k] = true
			f.extra = Array(e.extra).map(func(k: int) -> Colliders.Box: return solid[k]); f.boxes = boxes; f.hung = e.hung.map(func(g: Array) -> Array: return [hung[g[0]], g[1]]); f.spans = e.spans; s.vols.append(f); _write(f); hang(f)
			for b in boxes: grid.add(b)
	houses = CityHouses.new(self)
	if not plain: _draw(war.rooms)
## The town, its houses and what is broken all point at each other, and Godot never lets go of things that do. Called when the map closes.
func let_go() -> void:
	for b in houses.blocks:
		for h in b.houses: h.cell = null; h.node = null; h.ghost = null; h.close = null
		b.houses.clear(); b.hid.clear(); b.dark.clear()
	for m in houses.models: m.target = null
	for f: Variant in falls.live + falls.all:
		if f is CityFalls.Fall: f.c = null
	for q: Object in [houses, breaks, falls]: q.set("c", null)
	throw_piece = Callable(); on_dust = Callable(); on_cloud = Callable(); on_burn = Callable(); on_fall = Callable(); houses = null; breaks = null; falls = null
static func deck_of(list: Array, x: float, z: float) -> bool:
	if absf(z - 100) >= 260: return false
	for b in list:
		var u: float = x - b.x; var v: float = z - b.z; var c := cos(b.yaw); var s := sin(b.yaw)
		if absf(u * c - v * s) < b.w / 2 + b.walk and absf(u * s + v * c) < b.L / 2: return true
	return false
## Whether a bridge carries the street here
func deck(x: float, z: float) -> bool: return deck_of(look.bridges, x, z)

# ---- damage

## Things that hang on one bay of the wall go with it
func hang(f: CityMesh.Floors) -> void:
	for q in f.hung:
		grid.remove(q[0])
		if f.state[q[1]] != GONE and q[1] < f.n * f.shape.bays: grid.add(q[0])
func _write(f: CityMesh.Floors) -> void:
	var v := f.shape; var W := int(look.wide)
	for k in v.rows:
		var o := ((v.at1 + k) * W + v.at0) * 2; var e := k * v.bays
		for i in v.bays: _state[o] = f.state[e + i]; _state[o + 1] = f.soot[e + i]; o += 2
	_sent = false
func upload(f: CityMesh.Floors) -> void:
	if not plain: _write(f)
func _send() -> void:
	if _sent or plain: return
	_sent = true; _im.set_data(int(look.wide), int(look.rows), false, Image.FORMAT_RG8, _state); _tex.update(_im)
## Colliders of a stack: plain solids where it is whole, floors and what is left of the walls where it is open
func walls_of(f: CityMesh.Floors) -> void:
	hang(f)
	for b in f.boxes: grid.remove(b)
	f.boxes = solids_of(f)
	for b in f.boxes: grid.add(b)
static func solids_of(f: CityMesh.Floors) -> Array:
	var o := []; var s := f.shape; var n := f.n; var a := 0
	for k in n + 1:
		if k == n or f.open.has(k) or s.bare(k):
			if k > a: o.append_array(s.solid(a, k))
			a = k + 1
	for k: int in f.open:
		if k < n: o.append_array(storey(f, k, null))
	return o
## One opened storey: slabs, core, partitions and the walls that still stand. Draws it too when given somewhere to draw.
static func storey(f: CityMesh.Floors, k: int, B: CityMesh.Builder) -> Array:
	var s := f.shape; var out := []; var fh := s.fh; var y0 := k * fh; var y1 := y0 + fh; var fr := s.level(clampf((k + 0.5) / s.n, 0, 1)); var W := s.w * fr.sx; var D := s.d * fr.sz; var F := fr.F; var q := Rand.Rng.new(floori(s.at0 * 7 + s.at1 * 131 + k)); var lived: bool = s.st.home; var rr := s._num("r", 0); var bay: float = s.st.bay
	for y in [y0, y1]: out.append(CityMesh.box_at(F, 0, y - 0.14, 0, W - rr * 0.5, 0.28, D - rr * 0.5))
	var ins := minf(5.5, minf(W, D) * (0.4 if lived else 0.36)); var cw := W - ins * 2; var cd := D - ins * 2; out.append(CityMesh.box_at(F, 0, (y0 + y1) / 2, 0, cw, fh, cd)); var parts := []; var cols := []
	if lived:
		for e: int in [-1, 1]:
			var u := -W / 2 + bay * 2
			while u < W / 2 - 3: parts.append([u, e * (D / 2 - ins / 2 - 0.15), 0.14, ins - 0.3]); u += bay * (2 + floori(q.next() * 2))
	for p in parts: out.append(CityMesh.box_at(F, p[0], (y0 + y1) / 2, p[1], p[2], fh - 0.3, p[3]))
	if not lived:
		for e: int in [-1, 1]:
			for i in range(1, 5): cols.append([(i / 5.0 - 0.5) * W, e * (D / 2 - 0.4)])
	for p in cols: out.append(CityMesh.box_at(F, p[0], (y0 + y1) / 2, p[1], 0.5, fh, 0.5))
	var T := 0.25; var win: PackedFloat64Array = s.st.win; var l := win[0]; var ri := win[1]; var bot := win[2]; var top := win[3]
	for g in s.sides:
		var run := -1; var nb = g.nb
		for i in nb + 1:
			var c := -1 if i == nb else f.state[k * s.bays + g.b0 + i]
			if c == 0:
				if run < 0: run = i
				continue
			if run >= 0 and i > run: out.append(s.strip(g, float(run) / nb, float(i) / nb, y0, y1, T))
			run = -1
			if c != GLASS: continue
			var a = float(i) / nb; var b = float(i + 1) / nb; var e = b - a
			if bot * fh > 0.05: out.append(s.strip(g, a, b, y0, y0 + bot * fh, T))
			if (1 - top) * fh > 0.3: out.append(s.strip(g, a, b, y0 + top * fh, y1, T))
			if l > 0.03: out.append(s.strip(g, a, a + l * e, y0 + bot * fh, y0 + top * fh, T))
			if ri < 0.97: out.append(s.strip(g, a + ri * e, b, y0 + bot * fh, y0 + top * fh, T))
	if B == null: return out
	var burnt := 0.0
	for i in s.bays: burnt += f.soot[k * s.bays + i]
	var ash := int(clampf(burnt / s.bays * 3, 0, 235)); var P := [0xe9e2d2, 0xd9c7a8, 0xb9c9c4, 0xd8b5a0, 0xe6e6e2]; var paint: int = P[floori(q.next() * 5)] if lived else 0xdcdad4; var fin := CityMesh.fin; var inner: int = fin.inner; var S := B.soup
	for up: bool in [true, false]:
		var y := y0 + 0.01 if up else y1 - 0.28; var col := CityMesh.colour((0x9a7a58 if lived else 0x8d9192) if up else 0xd8d6cf); var kx := fr.sx * 0.998; var kz := fr.sz * 0.998
		for g in s.sides:
			var ax = g.ax if up else g.bx; var az = g.az if up else g.bz; var bx = g.bx if up else g.ax; var bz = g.bz if up else g.az; var mx = (ax + bx) / 2; var mz = (az + bz) / 2; S.quad(F.at(0, y, 0), F.at(ax * kx, y, az * kz), F.at(mx * kx, y, mz * kz), F.at(bx * kx, y, bz * kz), 0, 0, ax, az, mx, mz, bx, bz, inner, col, ash)
	B.box(F, 0, (y0 + y1) / 2, 0, cw, fh - 0.05, cd, inner, paint, "tb", ash)
	for p in parts: B.box(F, p[0], (y0 + y1) / 2, p[1], p[2], fh - 0.3, p[3], inner, P[floori(q.next() * 5)], "tb", ash)
	for p in cols: B.box(F, p[0], (y0 + y1) / 2, p[1], 0.5, fh, 0.5, inner, 0xc9c7c0, "tb", ash)
	# Ends of the slabs, the backs of the walls still standing, and what fell on the floor
	for g in s.sides:
		_wall(S, F, fr, g, 0, 1, y1 - 0.28, y1, 0.03, false, 0xa9a69e, ash); _wall(S, F, fr, g, 0, 1, y0 - 0.28, y0, 0.03, false, 0xa9a69e, ash)
		for i in g.nb:
			var c := f.state[k * s.bays + g.b0 + i]; var a = float(i) / g.nb; var b = float(i + 1) / g.nb
			if c == GONE:
				for _e in 4: var t = (i + q.next()) / g.nb; var z := 0.6 + q.next() * 3; var h := 0.12 + q.next() * 0.35; var turn := q.next() * 3; B.box(F, (g.ax + (g.bx - g.ax) * t) * fr.sx - g.nx * z, y0 + h * 0.4, (g.az + (g.bz - g.az) * t) * fr.sz - g.nz * z, h * 2, h, h * 1.4, inner, 0xb7afa2, "", ash, turn, q.next() * 0.5)
			elif c == GLASS and bot > 0.05: _wall(S, F, fr, g, a, b, y0, y0 + bot * fh, T, true, paint, ash)
			elif c == 0: _wall(S, F, fr, g, a, b, y0, y1 - 0.28, T, true, paint, ash)
	return out
static func _wall(S: CityMesh.Soup, F: CityMesh.Frame, fr: CityMesh.Level, g: CityMesh.Edge, t0: float, t1: float, a: float, b: float, k: float, back: bool, col: int, ash: int) -> void:
	var ux := (g.ax + (g.bx - g.ax) * t0) * fr.sx - g.nx * k; var uz := (g.az + (g.bz - g.az) * t0) * fr.sz - g.nz * k; var vx := (g.ax + (g.bx - g.ax) * t1) * fr.sx - g.nx * k; var vz := (g.az + (g.bz - g.az) * t1) * fr.sz - g.nz * k; var L := g.L * (t1 - t0); var c := CityMesh.colour(col)
	if back: S.quad(F.at(vx, a, vz), F.at(ux, a, uz), F.at(ux, b, uz), F.at(vx, b, vz), 0, a, L, a, L, b, 0, b, CityMesh.fin.inner, c, ash)
	else: S.quad(F.at(ux, a, uz), F.at(vx, a, vz), F.at(vx, b, vz), F.at(ux, b, uz), 0, a, L, a, L, b, 0, b, CityMesh.fin.concrete, c, ash)
## The insides of a building that has holes in it want drawing again. That is done a little at a time (see _rooms); what stops a drone changed at once.
func guts(s: CityMesh.Shell) -> void:
	if not plain: s.stale = true
var _work: Array = []; var _of: CityMesh.Shell; var _b: CityMesh.Builder
func _rooms(until: int) -> void:
	if _of == null:
		for s in tall:
			if s.stale: _of = s; break
		if _of == null: return
		_of.stale = false; _b = CityMesh.Builder.new(CityMesh.Soup.new()); _work = []
		for f in _of.vols:
			for k: int in f.open:
				if k < f.n: _work.append(storey.bind(f, k, _b))
		_work.append(rubble.bind(_of, _b))
	while _work.size():
		_work.pop_front().call()
		if Time.get_ticks_usec() > until: return
	var s := _of; _of = null
	if s.mesh: s.mesh.queue_free(); s.mesh = null
	if _b.soup.n: s.mesh = show_part(_b.soup.build(), facade(), facade_shade(), group)
static func rubble(s: CityMesh.Shell, B: CityMesh.Builder) -> void:
	var q := Rand.Rng.new(s.id * 31 + 7)
	if not s.vols.any(func(f: CityMesh.Floors) -> bool: return f.n == f.shape.n): return
	for h in s.heap:
		for _i in 26: var a := q.next() * 6.28; var o := sqrt(q.next()) * 4.2; var e := 0.2 + q.next() * q.next() * 1.1; var y := KERB + e * 0.2 + (1 - o / 4.2) * q.next() * 0.9; var kind: int = CityMesh.fin.concrete if q.next() < 0.3 else CityMesh.fin.inner; var col: int = [0xb9b0a0, 0xa9a69e, 0x8f6a55, 0xd2c7b2][floori(q.next() * 4)]; var turn := q.next() * 3; var rx := (q.next() - 0.5) * 1.4; B.box(CityMesh.Frame.new(h[0], 0, h[2], a), 0, y, o, e * 1.5, e * 0.5, e, kind, col, "", int(q.next() * 60), turn, rx)

## Blow in whatever is within reach. Returns whether anything broke.
func blast(p0: PackedFloat64Array, R0: float, burn := 0.5) -> bool:
	var reach := R0 * 3.4 + 1.5; _crack(p0, R0, burn); var any := _cracked; var q := r
	for s in tall:
		if CityMesh.hyp(s.x - p0[0], s.z - p0[2]) > s.r + reach: continue
		var broke := false; var p := falls.inside(s, p0, R0); var R := falls.reach; var px := p[0]; var py := p[1]; var pz := p[2]
		for f: CityMesh.Floors in s.vols:
			var v := f.shape; var fh := v.fh
			if CityMesh.hyp3(f.at[0] - px, f.at[1] - py, f.at[2] - pz) > f.R + reach: continue
			var y := py - v.F.y; var k0 := maxi(0, floori((y - reach) / fh)); var k1 := mini(f.n - 1, floori((y + reach) / fh)); var was := [f.state.duplicate(), f.soot.duplicate()]; var changed := false; var glass: bool = v.st.win[1] > 0
			if k1 < k0: continue
			for i in v.bays:
				for k in range(k0, k1 + 1):
					if v.bare(k): continue
					var o := k * v.bays + i; var c := v.cell(i, k); var bw = c.side.L / c.side.nb; var dx := px - c.x; var dy := py - c.y; var dz := pz - c.z; var D := CityMesh.hyp3(maxf(0, absf(dx * c.nz - dz * c.nx) - bw / 2), maxf(0, absf(dy) - fh / 2), dx * c.nx + dz * c.nz)
					if D > reach: continue
					var st := f.state[o]
					if st != GONE and D < R * (0.7 + 0.3 * q.next()):
						f.state[o] = GONE; changed = true; s.gone += 1; f.soot[o] = maxi(f.soot[o], 90)
						if q.next() < burn:
							for e in [[0, 230], [1, 225], [2, 120]]:
								if k + e[0] < v.rows: f.soot[o + e[0] * v.bays] = maxi(f.soot[o + e[0] * v.bays], e[1])
						_spill(c, bw, fh, p, st == 0, v.style == "brick")
					elif not st and glass and D < R * 3.4 * (0.45 + 0.55 * q.next()):
						f.state[o] = GLASS; changed = true
						if q.next() < 0.5: on_dust.call(PackedFloat64Array([c.x + c.nx * 0.4, c.y, c.z + c.nz * 0.4]), 0.35)
			if not changed: continue
			broke = true
			for k in range(k0, k1 + 1):
				if v.bare(k) or f.open.has(k): continue
				for i in v.bays:
					if f.state[k * v.bays + i]: f.open[k] = true; break
			walls_of(f); upload(f); falls.note(s, f, was[0], was[1])
		if broke:
			any = true; s.hit = true
			if s.gone >= maxf(5, s.cells * 0.09): s.lost = true
			guts(s)
		falls.strike(s, p, R0, p != p0)
		if broke and p != p0: _vent(s, p, R)
	return any
## A bomb that went off indoors blows smoke and fire out of the holes it made
func _vent(s: CityMesh.Shell, p: PackedFloat64Array, R: float) -> void:
	var n := 0
	for f: CityMesh.Floors in s.vols:
		var q := f.shape; var k := floori((p[1] - q.F.y) / q.fh)
		if k < 0 or k >= f.n: continue
		for i in q.bays:
			if n >= 14: break
			if f.state[k * q.bays + i] != GONE: continue
			var c := q.cell(i, k)
			if CityMesh.hyp(c.x - p[0], c.z - p[2]) > R: continue
			n += 1; var v := 9 + r.next() * 12; var up := r.next() * 3; on_cloud.call(PackedFloat64Array([c.x + c.nx, c.y, c.z + c.nz]), PackedFloat64Array([c.nx * v, up, c.nz * v]), 1.2 + r.next())
			if n % 5 == 1: on_burn.call(PackedFloat64Array([c.x - c.nx * 0.5, c.y - q.fh * 0.3, c.z - c.nz * 0.5]), 0.9)
func _spill(c: CityMesh.Cell, bw: float, fh: float, p: PackedFloat64Array, whole: bool, brick: bool) -> void:
	var q := r; var x := c.x - p[0]; var y := c.y - p[1]; var z := c.z - p[2]; var l := CityMesh.hyp3(x, y, z); l = l if l else 1.0; x /= l; y /= l; z /= l
	if absf(x * c.nx + z * c.nz) < 0.2: x += c.nx; z += c.nz
	if x * c.nx + z * c.nz < 0: x += c.nx * 1.3; z += c.nz * 1.3 # most of it lands in the street
	for _i in (4 if whole else 2):
		var m := "brick" if brick and q.next() < 0.6 else "concrete"; var ax := c.x + (q.next() - 0.5) * bw; var ay := c.y + (q.next() - 0.5) * fh; var az := c.z + (q.next() - 0.5) * bw; var k := 3 + q.next() * 8; var vx := x * k + (q.next() - 0.5) * 3; var vy := y * k + q.next() * 3; var vz := z * k + (q.next() - 0.5) * 3; var s0 := 0.25 + q.next() * 0.7; var s1 := 0.15 + q.next() * 0.35; throw_piece.call(m, PackedFloat64Array([ax, ay, az]), PackedFloat64Array([vx, vy, vz]), PackedFloat64Array([s0, s1, 0.2 + q.next() * 0.5]))
	on_dust.call(PackedFloat64Array([c.x, c.y, c.z]), 1.5)
func _targets(s: CityMesh.Shell) -> Array: return houses.targets(s.id, func() -> Array: return s.plots.map(func(f: Array) -> Array: return f[1]))
func _crack(p: PackedFloat64Array, R: float, burn: float) -> void:
	_cracked = false; var near := []; var far := _reach + R * 2.2 + 2; var some := []
	for i in range(floori((p[0] - far) / 64), floori((p[0] + far) / 64) + 1):
		for j in range(floori((p[2] - far) / 64), floori((p[2] + far) / 64) + 1): some.append_array(_near.get(Vector2i(i, j), []))
	some.sort()
	for i: int in some:
		var s := shells[i]
		if CityMesh.hyp(s.x - p[0], s.z - p[2]) > s.r + R * 2.2 + 2: continue
		var D := 1e9
		for f: Array in s.plots:
			var v: Dictionary = f[0]; var c := cos(v.yaw); var q := sin(v.yaw); var x: float = p[0] - v.x; var z: float = p[2] - v.z; var rise: Variant = v.get("rise")
			D = minf(D, CityMesh.hyp3(maxf(0, absf(x * c - z * q) - v.w / 2), maxf(0, absf(x * q + z * c) - v.d / 2), maxf(0, p[1] - (KERB + v.y) - v.n * v.fh - (rise if rise != null else 0.0) * 0.7)))
		if D > R * 2.2: continue
		near.append([D, i, s])
		if D < R * 0.9:
			_cracked = true
			if not s.hit: s.hit = true; _watch.append(s)
	# The nearest breaks at once; the others follow one a frame behind the flash
	near.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0] if a[0] != b[0] else a[1] < b[1])
	for i in near.size():
		var s: CityMesh.Shell = near[i][2]; var go := func() -> void: breaks.blast(p, R, _targets(s), burn)
		if i and near.size() > 1: _later.append(go)
		else: go.call()
	breaks.shove(p, R)
## Move on what is falling
func step(dt: float) -> void:
	falls.step(dt)
	if _later.size(): _later.pop_front().call()
	breaks.update(dt)
	if not _watch.is_empty():
		var t := _turn; _turn += 1
		if t % 4 == 0: # one house every few frames: asking all of them each time costs too much
			var i := (_turn >> 2) % _watch.size(); var s: CityMesh.Shell = _watch[i]
			if _targets(s).any(func(q: CityBreaks.Target) -> bool: return breaks.down(q)): s.lost = true; _watch.remove_at(i)
	if plain: return
	var until := Time.get_ticks_usec() + 3000
	while _sunny.size() and Time.get_ticks_usec() < until: _sunny.pop_front().call()
	_rooms(until); breaks.send(); _send()
## Everything as it was when the mission began
func reset() -> void:
	_later = []; breaks.reset(); _watch = []; falls.reset(); _of = null; _work = []
	for s in shells:
		if not s.hit: continue
		s.hit = false; s.lost = false
		if s.made: continue
		s.gone = 0
		for f: CityMesh.Floors in s.vols:
			f.state = f.state0.duplicate(); f.soot = f.soot0.duplicate(); f.open = {}
			for k in f.open0: f.open[k] = true
			upload(f); walls_of(f)
		guts(s)
	r = Rand.Rng.new(4243); breaks.send(); _send()
## How much of a building still stands, 0 to 1
func standing(id: int) -> float:
	for s in tall:
		if s.id == id: return falls.standing(s)
	return 1.0

# ---- drawing

## The sun gets through where something of this height stood. The light map is worked out again a few rows at a time.
func relight(x: float, z: float, rad: float, h: float) -> Callable:
	if plain: return Callable()
	var sun := w.sun_dir; var hl := maxf(1e-6, CityMesh.hyp(sun.x, sun.z)); var dx := sun.x / hl; var dz := sun.z / hl; var far := minf(700, h * hl / maxf(0.05, sun.y)); var ex := x - dx * far; var ez := z - dz * far; var c := func(q: float) -> int: return clampi(CityMesh.round_((q + 1024) / 2), 0, LN - 1)
	var i0: int = c.call(minf(x, ex) - rad); var i1: int = c.call(maxf(x, ex) + rad); var j0: int = c.call(minf(z, ez) - rad); var j1: int = c.call(maxf(z, ez) + rad); var big := maxf(absf(dx), absf(dz)); var by := absf(dx) >= absf(dz); var up := (dx if by else dz) > 0; var a0 := i0 if by else j0; var a1 := i1 if by else j1; var b0 := j0 if by else i0; var b1 := j1 if by else i1; var slip := (dz if by else dx) / big; var drop := 2 / big * sun.y / hl
	for n in a1 - a0 + 1: _sunny.append(_shade_row.bind(a1 - n if up else a0 + n, 1 if up else -1, b0, b1, by, slip, drop))
	var ci: int = c.call(x); var cj: int = c.call(z); var mass := PI * (rad / 2) * (rad / 2) * 0.6 * h
	for j in range(maxi(0, cj - 29), mini(LN - 1, cj + 29) + 1): _sunny.append(func() -> void:
		for i in range(maxi(0, ci - 29), mini(LN - 1, ci + 29) + 1): var o := (j * LN + i) * 8 + 2; _half.encode_half(o, maxf(0, _half.decode_half(o) - mass * (29 - absi(i - ci)) * (29 - absi(j - cj)) / 707281.0)))
	_sunny.append(_city_up); return func() -> void: _sunny = []; _half = _half0.duplicate(); _city_up()
func _city_up() -> void: _city.update(Image.create_from_data(LN, LN, false, Image.FORMAT_RGBAH, _half))
func _shade_row(a: int, st: int, b0: int, b1: int, by: bool, slip: float, drop: float) -> void:
	var p := a + st; var ok := p >= 0 and p < LN; var o := a if by else a * LN; var m := LN if by else 1; var o2 := p if by else p * LN; var s0 := floori(slip); var f := slip - s0; var was := 0.0; var fresh := true
	for b in range(b0, b1 + 1):
		var v := 0.0
		if ok:
			var q := b + s0; var g := was
			if fresh: g = maxf(_half.decode_half((o2 + q * m) * 8), tops[o2 + q * m]) if q >= 0 and q < LN else 0.0; fresh = false
			q += 1; was = maxf(_half.decode_half((o2 + q * m) * 8), tops[o2 + q * m]) if q >= 0 and q < LN else 0.0; v = maxf(0, g * (1 - f) + was * f - drop)
		_half.encode_half((o + b * m) * 8, v)

# ---- materials

## How much of the lamplight is on
func night() -> float: return {"night": 1.0, "sunset": 0.4}.get(w.sky_name, 0.0)
## What only this material needs to know of the light
func lit(m: ShaderMaterial) -> void:
	_lit.append(m); m.set_shader_parameter("tCity", _city); m.set_shader_parameter("uLamp", Vector3(1, 0.66, 0.36) * 0.9 * night() / w.light.exposure); m.set_shader_parameter("tStrip", _strip); m.set_shader_parameter("uStrip", Vector4(look.strip[0], look.strip[1], look.strip[2], look.strip[3]))
	for k in w.mats.shared: m.set_shader_parameter(k, w.mats.shared[k])
func facade(moving := false) -> ShaderMaterial:
	if not moving and _mats.has("f"): return _mats.f
	var m := w.mats.add("city" + str(moving), "shader_type spatial;\nrender_mode unshaded, cull_back;\n" + ("#define MOVING\n" if moving else "") + Mats.include("city_facade")); lit(m); var S := []; var A := []
	for q in look.S: S.append(Vector4(q[0], q[1], q[2], q[3]))
	for q in look.accent: A.append(Vector3(q[0], q[1], q[2]))
	for p in [["uS", S], ["uAccent", A], ["tState", _tex], ["tSign", w.mats.picture(look.tex.sign)], ["tMirror", _mirror], ["uNight", night()], ["uIn", 0.055 / w.light.exposure], ["uLit", (0.4 if night() > 0.6 else 0.34) / w.light.exposure], ["uMid", Vector4(look.mid[0], look.mid[1], look.mid[2], look.mid[3])]]: m.set_shader_parameter(p[0], p[1])
	if not moving: _mats.f = m
	return m
func facade_shade(moving := false) -> ShaderMaterial:
	if not moving and _mats.has("s"): return _mats.s
	var m := w.mats.add("cityshade" + str(moving), "shader_type spatial;\nrender_mode unshaded, cull_front;\n" + ("#define MOVING\n" if moving else "") + Mats.include("city_caster")); m.set_shader_parameter("tState", _tex); m.set_shader_parameter("far", w.mats.shared.get("far", w.HIGH * 2))
	if not moving: _mats.s = m
	return m
## One of each thing that is only ever seen once something breaks, for the loading screen to draw
func rehearsal() -> Array:
	var o := [show_part(_chunks[0].m, facade(true), facade_shade(true), group)] if _chunks.size() else []
	for m in houses.parts.values():
		if not m is ArrayMesh: continue
		o.append(houses.put(m, 1, group)); o.append(houses._node(m, houses.mat("glass"), 1, group))
		for k: Array in [["part", 1], ["part-glass", 1], ["part-shade", 2]]: var i := MultiMeshInstance3D.new(); i.multimesh = houses._multi(m, 1); i.material_override = houses.mat(k[0]); i.layers = k[1]; group.add_child(i); o.append(i)
		break
	return o
func show_part(m: Mesh, mt: Material, shade: Material, to: Node) -> MeshInstance3D:
	var i := MeshInstance3D.new(); i.mesh = m; i.material_override = mt; i.layers = 1; to.add_child(i); var c := MeshInstance3D.new(); c.mesh = m; c.material_override = shade; c.layers = 2; i.add_child(c); return i
var _city: ImageTexture; var _mirror: Cubemap; var _strip: ImageTexture; var _half: PackedByteArray; var _half0: PackedByteArray; var _sunny: Array = []
## What the windows show: the six sides of a cube
func show_glass(sides: Array[Image]) -> void:
	var all: Array[Image] = []
	for im in sides:
		if not im.has_mipmaps(): im = im.duplicate(); im.generate_mipmaps()
		all.append(im)
	_mirror = Cubemap.new(); _mirror.create_from_images(all)
	for m in _lit: m.set_shader_parameter("tMirror", _mirror)
func _light(dir: String) -> void:
	_half0 = (Store.res(dir + "city-%s.res" % w.sky_name) as CityShade).dots; _half = _half0.duplicate(); _city = ImageTexture.create_from_image(Image.create_from_data(LN, LN, false, Image.FORMAT_RGBAH, _half)); var shown: CityMirror
	if w.plain_glass: # the pictures are about to be taken
		shown = CityMirror.new(); shown.strip = Image.create_empty(8, 8, false, Image.FORMAT_RGBAH)
		for i in 6: shown.sides.append(Image.create_empty(8, 8, false, Image.FORMAT_RGBAH))
	else: shown = (Store.res("city/mirror-%s.res" % w.sky_name) as CityMirror).unpack()
	show_glass(shown.sides); _strip = ImageTexture.create_from_image(shown.strip); _im = Image.create_empty(int(look.wide), int(look.rows), false, Image.FORMAT_RG8); _tex = ImageTexture.create_from_image(_im)
func _draw(rooms: Dictionary) -> void:
	w.add_child(group)
	for q: Dictionary in town.chunks: _chunks.append({"m": q.mesh, "node": show_part(q.mesh, facade(), facade_shade(), group), "fine": q.fine, "x": q.x, "z": q.z, "ix": q.ix, "wide": q.wide})
	for s in tall:
		if rooms.has(s.id): s.mesh = show_part(rooms[s.id], facade(), facade_shade(), group)
	_sent = false; _send()
	var g := w.ground_mat; var lay := Image.create_from_data(2048, 2048, false, Image.FORMAT_RGBA8, town.lines); var cov := Image.create_from_data(2048, 2048, false, Image.FORMAT_RGBA8, town.paving); g.set_shader_parameter("tLay", ImageTexture.create_from_image(lay)); g.set_shader_parameter("tCov", ImageTexture.create_from_image(cov)); lit(g)
## Leave a stack of storeys out of the merged meshes, or put it back
func hide_floors(f: CityMesh.Floors, on: bool) -> void:
	if plain or f.hid == on: return
	f.hid = on
	for q in f.spans:
		var c: Dictionary = _chunks[q[0]]; var a: int = q[1] / 4 * 6 * c.wide; var b: int = q[2] / 4 * 6 * c.wide; var none := PackedByteArray(); none.resize(b - a); RenderingServer.mesh_surface_update_index_region(c.m.get_rid(), 0, a, none if on else (c.ix as PackedByteArray).slice(a, b))
static func _short(b: PackedByteArray) -> PackedByteArray:
	var o := PackedByteArray(); o.resize(b.size() / 2)
	for i in b.size() / 4: o[i * 2] = b[i * 4]; o[i * 2 + 1] = b[i * 4 + 1]
	return o
func update(eye: Vector3) -> void:
	houses.update(eye)
	for c in _chunks:
		if c.fine: c.node.visible = CityMesh.hyp(maxf(0, absf(c.x - eye.x) - 128), maxf(0, absf(c.z - eye.z) - 128)) < NEAR_FINE
	for s in tall:
		if s.mesh: s.mesh.visible = CityMesh.hyp(s.x - eye.x, s.z - eye.z) < NEAR_GUTS + s.r
