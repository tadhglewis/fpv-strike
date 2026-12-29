class_name CityMesh
## Shapes of the blocks of Kesten and the pieces they break into. Only what is needed while the game runs; whole buildings come ready made with the map.

## Finishes by name, and one row of numbers for each style of wall, both from the bake
static var fin := {}
static var styles := {}
static var style_ids: Array = []
const LOOSE := 4
const PLAIN := 8
const HUNG := 16

static func load_tables(d: Dictionary) -> void:
	style_ids = d.styleIds; fin = {}; styles = {}
	for k in d.fin: fin[k] = int(d.fin[k])
	for k in d.styles: var s: Dictionary = d.styles[k]; styles[k] = {"bay": float(s.bay), "win": PackedFloat64Array(s.win), "m": PackedFloat64Array(s.m), "home": s.m[2] == 0 or k == "hotel"}

static func hyp(a: float, b: float) -> float: return sqrt(a * a + b * b)
static func hyp3(a: float, b: float, c: float) -> float: return sqrt(a * a + b * b + c * c)
static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func round_(x: float) -> int: return floori(x + 0.5)
static func colour(c: int) -> Color: return Color8((c >> 16) & 255, (c >> 8) & 255, c & 255)

## A place to build in: a turned origin. Local x is right and z is forward as seen from the front.
class Frame:
	var x: float; var y: float; var z: float; var yaw: float; var c: float; var s: float
	func _init(px: float, py: float, pz: float, a: float) -> void: x = px; y = py; z = pz; yaw = a; c = cos(a); s = sin(a)
	func at(u: float, h: float, v: float) -> Vector3: return Vector3(x + c * u + s * v, y + h, z - s * u + c * v)
	func exact(u: float, h: float, v: float) -> PackedFloat64Array: return PackedFloat64Array([x + c * u + s * v, y + h, z - s * u + c * v])

static func box_at(F: Frame, u: float, y: float, v: float, w: float, h: float, d: float, what := "wall", turn := 0.0) -> Colliders.Box:
	var b := Colliders.Box.new(); var c := F.c; var s := F.s
	if turn != 0.0: c = cos(F.yaw + turn); s = sin(F.yaw + turn)
	b.c = F.exact(u, y, v); b.h = PackedFloat64Array([w / 2, h / 2, d / 2]); b.m = PackedFloat64Array([c, 0, -s, 0, 1, 0, s, 0, c]); b.r = sqrt(w * w + h * h + d * d) / 2; b.what = what; return b

## Quads for the city material
class Soup:
	var n := 0; var pos := PackedVector3Array(); var nor := PackedVector3Array(); var uv := PackedVector2Array(); var f := PackedFloat32Array(); var c := PackedColorArray(); var b := PackedFloat32Array(); var ix := PackedInt32Array()
	## The bay what is drawn next hangs on, by its place in the damage map
	var tagged := false; var t0 := 0; var t1 := 0
	## Corners go round anticlockwise as seen from the front
	func quad(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, u0: float, v0: float, u1: float, v1: float, u2: float, v2: float, u3: float, v3_: float, kind: int, col: Color, seed_ := 0, flag := 0, bw := 100, fh := 100, s0 := 0, s1 := 0) -> void:
		var N := (p2 - p0).cross(p3 - p1).normalized()
		if tagged: flag |= CityMesh.HUNG; s0 = t0; s1 = t1
		pos.append(p0); pos.append(p1); pos.append(p2); pos.append(p3)
		uv.append(Vector2(u0, v0)); uv.append(Vector2(u1, v1)); uv.append(Vector2(u2, v2)); uv.append(Vector2(u3, v3_))
		for _k in 4: nor.append(N); f.append(kind | seed_ << 8 | flag << 16); c.append(col); b.append(bw); b.append(fh); b.append(s0); b.append(s1)
		ix.append(n); ix.append(n + 2); ix.append(n + 1); ix.append(n); ix.append(n + 3); ix.append(n + 2); n += 4
	func build() -> ArrayMesh: return CityMesh.build(pos, nor, uv, f, c, b, ix)
static func build(pos: PackedVector3Array, nor: PackedVector3Array, uv: PackedVector2Array, f: PackedFloat32Array, c: PackedColorArray, b: PackedFloat32Array, ix: PackedInt32Array) -> ArrayMesh:
	var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = pos; a[Mesh.ARRAY_NORMAL] = nor; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_COLOR] = c; a[Mesh.ARRAY_CUSTOM0] = f; a[Mesh.ARRAY_CUSTOM1] = b; a[Mesh.ARRAY_INDEX] = ix
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT); return m

## Collects drawn boxes and the boxes drones bump into
class Builder:
	var soup: Soup; var hit: Array = []
	func _init(s: Soup) -> void: soup = s
	## Centre, size, finish and colour. skip: faces to leave out, t b f k l r. end: finish of the two ends.
	func box(F: Frame, u: float, y: float, v: float, w: float, h: float, d: float, id: int, col: int, skip := "", seed_ := 0, turn := 0.0, rx := 0.0, rz := 0.0, end := -1, solid := "", under := true) -> void:
		var C := F.c; var S := F.s
		if turn != 0.0: C = cos(F.yaw + turn); S = sin(F.yaw + turn)
		var X := Vector3(C, 0, -S); var Y := Vector3(0, 1, 0); var Z := Vector3(S, 0, C)
		if rx != 0.0 or rz != 0.0: var cx := cos(rx); var sx := sin(rx); var cz := cos(rz); var sz := sin(rz); X = Vector3(cz * C + sz * sx * S, sz * cx, -cz * S + sz * sx * C); Y = Vector3(-sz * C + cz * sx * S, cz * cx, sz * S + cz * sx * C); Z = Vector3(cx * S, -sx, cx * C)
		var o := F.at(u, y, v); X *= w / 2; Y *= h / 2; Z *= d / 2; var e := end if end >= 0 else id; var k := CityMesh.colour(col)
		if not "f" in skip: soup.quad(o - X - Y + Z, o + X - Y + Z, o + X + Y + Z, o - X + Y + Z, 0, 0, w, 0, w, h, 0, h, id, k, seed_)
		if not "k" in skip: soup.quad(o + X - Y - Z, o - X - Y - Z, o - X + Y - Z, o + X + Y - Z, 0, 0, w, 0, w, h, 0, h, id, k, seed_)
		if not "r" in skip: soup.quad(o + X - Y + Z, o + X - Y - Z, o + X + Y - Z, o + X + Y + Z, 0, 0, d, 0, d, h, 0, h, e, k, seed_)
		if not "l" in skip: soup.quad(o - X - Y - Z, o - X - Y + Z, o - X + Y + Z, o - X + Y - Z, 0, 0, d, 0, d, h, 0, h, e, k, seed_)
		if not "t" in skip: soup.quad(o - X + Y + Z, o + X + Y + Z, o + X + Y - Z, o - X + Y - Z, -w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2, id, k, seed_)
		if under and not "b" in skip: soup.quad(o - X - Y - Z, o + X - Y - Z, o + X - Y + Z, o - X - Y + Z, -w / 2, -d / 2, w / 2, -d / 2, w / 2, d / 2, -w / 2, d / 2, id, k, seed_)
		if solid != "": hit.append(CityMesh.box_at(F, u, y, v, w, h, d, solid, turn))
	## A flat disc facing up
	func disc(F: Frame, u: float, y: float, v: float, r: float, id: int, col: int, seg := 28) -> void:
		var o := F.at(u, y, v); var k := CityMesh.colour(col); var p := func(i: int) -> Vector3: var a := float(i) / seg * PI * 2; return F.at(u + cos(a) * r, y, v - sin(a) * r)
		for i in range(0, seg, 2):
			var a: Vector3 = p.call(i); var b: Vector3 = p.call(i + 1); var c: Vector3 = p.call(i + 2); var t := float(i) / seg * PI * 2; var q := float(i + 1) / seg * PI * 2; var e := float(i + 2) / seg * PI * 2
			soup.quad(o, a, b, c, 0, 0, cos(t) * r, sin(t) * r, cos(q) * r, sin(q) * r, cos(e) * r, sin(e) * r, id, k)
	func drum(F: Frame, u: float, y: float, v: float, r: float, h: float, id: int, col: int, seg := 14) -> void:
		var L := PI * 2 * r / seg; var k := CityMesh.colour(col)
		for i in seg:
			var a := float(i) / seg * PI * 2; var b := float(i + 1) / seg * PI * 2; var x0 := u + sin(a) * r; var z0 := v + cos(a) * r; var x1 := u + sin(b) * r; var z1 := v + cos(b) * r
			soup.quad(F.at(x0, y - h / 2, z0), F.at(x1, y - h / 2, z1), F.at(x1, y + h / 2, z1), F.at(x0, y + h / 2, z0), i * L, 0, (i + 1) * L, 0, (i + 1) * L, h, i * L, h, id, k)
		disc(F, u, y + h / 2, v, r, id, col, seg - seg % 2)

## One straight run of a storey's outline, corner to corner, anticlockwise from the front left as seen from above the front
class Edge:
	var ax: float; var az: float; var bx: float; var bz: float; var L: float; var nb: int; var b0: int; var arc: bool; var nx: float; var nz: float
## Frame and scale at one height
class Level:
	var F: Frame; var sx: float; var sz: float
## A bay of one storey: its middle on the outside of the wall, and the way out
class Cell:
	var x: float; var y: float; var z: float; var nx: float; var nz: float; var side: Edge

## The outline of a stack of storeys and the grid of bays on it
class Shape:
	var sides: Array[Edge] = []; var bays := 0; var H: float; var rows: int; var plain: bool; var F: Frame; var at0 := 0; var at1 := 0; var r: float; var v: Dictionary
	var w: float; var d: float; var n: int; var fh: float; var yaw: float; var y: float; var x: float; var z: float; var slant: float; var twist: float; var tw: float; var td: float; var col: int; var style: String; var roof: String; var open: Array; var st: Dictionary; var id: int; var rise: float
	var _levels := {}
	func _init(q: Dictionary, ground: float) -> void:
		v = q; w = q.w; d = q.d; n = int(q.n); fh = q.fh; yaw = q.yaw; x = q.x; y = q.y; z = q.z; slant = _num("slant", 0); twist = _num("twist", 0); tw = _num("tw", 1); td = _num("td", 1); col = int(q.col); style = q.style; roof = q.get("roof", ""); rise = _num("rise", 3); open = q.get("open") if q.get("open") != null else []; st = CityMesh.styles[style]; id = CityMesh.style_ids.find(style)
		var a := w / 2; var b := d / 2; r = minf(_num("r", 0), minf(a, b)); H = n * fh; rows = n + ceili(slant / fh); plain = twist == 0.0 and _num("tw", 0) == 0.0 and _num("td", 0) == 0.0; F = Frame.new(x, ground + y, z, yaw)
		_add(-a + r, b, a - r, b, false); _arc(a - r, b - r, 0); _add(a, b - r, a, -b + r, false); _arc(a - r, -b + r, PI / 2); _add(a - r, -b, -a + r, -b, false); _arc(-a + r, -b + r, PI); _add(-a, -b + r, -a, b - r, false); _arc(-a + r, b - r, PI * 1.5)
	func _num(k: String, other: float) -> float: var q: Variant = v.get(k); return other if q == null else float(q)
	func _add(ax: float, az: float, bx: float, bz: float, arc: bool) -> void:
		var L := CityMesh.hyp(bx - ax, bz - az)
		if L < 0.05: return
		var s := Edge.new(); s.ax = ax; s.az = az; s.bx = bx; s.bz = bz; s.L = L; s.nb = 1 if arc else maxi(1, CityMesh.round_(L / st.bay)); s.b0 = bays; s.arc = arc; s.nx = -(bz - az) / L; s.nz = (bx - ax) / L; sides.append(s); bays += s.nb
	func _arc(cx: float, cz: float, t0: float) -> void:
		if r < 0.1: return
		var k := maxi(2, CityMesh.round_(PI / 2 * r / st.bay))
		for i in k: var a := t0 + float(i) / k * PI / 2; var b := t0 + float(i + 1) / k * PI / 2; _add(cx + sin(a) * r, cz + cos(a) * r, cx + sin(b) * r, cz + cos(b) * r, true)
	## Frame and scale at a height share t
	func level(t: float) -> Level:
		var l: Level = _levels.get(t)
		if l == null: l = Level.new(); l.F = F if twist == 0.0 else Frame.new(x, F.y, z, yaw + twist * t); l.sx = 1 + (tw - 1) * t; l.sz = 1 + (td - 1) * t; _levels[t] = l
		return l
	func p(u: float, h: float, q: float) -> Vector3: var l := level(clampf(h / H, 0, 1)); return l.F.at(u * l.sx, h, q * l.sz)
	## Height of the roof over a local x
	func top(u: float) -> float: return H + slant * (u / w + 0.5)
	## Whether a storey has no walls at all, by design
	func bare(k: int) -> bool:
		for q in open:
			if k >= q[0] and k <= q[1]: return true
		return false
	func cell(i: int, k: int) -> Cell:
		var s: Edge
		for q in sides:
			if i < q.b0 + q.nb: s = q; break
		var o := Cell.new(); var t = (i - s.b0 + 0.5) / s.nb; var h := (k + 0.5) * fh; var l := level(clampf(h / H, 0, 1)); var u = (s.ax + (s.bx - s.ax) * t) * l.sx; var q = (s.az + (s.bz - s.az) * t) * l.sz; var c := l.F.c; var e := l.F.s
		o.x = l.F.x + c * u + e * q; o.y = l.F.y + h; o.z = l.F.z - e * u + c * q; o.nx = c * s.nx + e * s.nz; o.nz = -e * s.nx + c * s.nz; o.side = s; return o
	## Solid boxes for storeys a up to b, with nobody inside yet
	func solid(a: int, b: int) -> Array:
		var o := []; var y0 := a * fh
		if plain: _one(o, y0, b * fh)
		else:
			for k in range(a, b): _one(o, k * fh, (k + 1) * fh)
		if slant != 0.0 and b >= n:
			for i in 4: var h := slant * (i + 0.5) / 4; o.append(CityMesh.box_at(F, w * ((i + 0.5) / 4 - 0.5), H + h / 2, 0, w / 4, h, d))
		return o
	func _one(o: Array, y0: float, y1: float) -> void:
		var l := level(clampf((y0 + y1) / 2 / H, 0, 1)); var ww := w * l.sx; var dd := d * l.sz; var h := y1 - y0; var m := (y0 + y1) / 2
		if r < 0.6: o.append(CityMesh.box_at(l.F, 0, m, 0, ww, h, dd)); return
		if ww - 2 * r > 0.3: o.append(CityMesh.box_at(l.F, 0, m, 0, ww - 2 * r * l.sx, h, dd))
		if dd - 2 * r > 0.3: o.append(CityMesh.box_at(l.F, 0, m, 0, ww, h, dd - 2 * r * l.sz))
		for s in sides:
			if s.arc: o.append(strip(s, 0, 1, y0, y1, r * 0.75))
	## A slab standing just inside the outline, over part of one side
	func strip(s: Edge, t0: float, t1: float, y0: float, y1: float, thick: float) -> Colliders.Box:
		var l := level(clampf((y0 + y1) / 2 / H, 0, 1)); var t := (t0 + t1) / 2; var dx = (s.bx - s.ax) * l.sx; var dz = (s.bz - s.az) * l.sz; var L := CityMesh.hyp(dx, dz); var u = s.ax * l.sx + dx * t; var q = s.az * l.sz + dz * t; var k := -thick / 2
		return CityMesh.box_at(l.F, u - dz / L * k, (y0 + y1) / 2, q + dx / L * k, L * (t1 - t0) + (0.05 if s.arc else 0.0), y1 - y0, thick, "wall", atan2(-dz, dx))
	## How a storey is dressed: the ground floor may differ
	func look_id(k: int) -> int: return CityMesh.style_ids.find(v.foot.style) if k == 0 and v.get("foot") != null else id
	func look_col(k: int) -> int: return int(v.foot.col) if k == 0 and v.get("foot") != null else col
	func _wall(S: Soup, s: Edge, y0: float, y1: float, y2: float, seed_: int) -> void:
		var up := y1 > fh * 1.01; S.quad(p(s.ax, y0, s.az), p(s.bx, y0, s.bz), p(s.bx, y1, s.bz), p(s.ax, y2, s.az), s.b0, y0 / fh, s.b0 + s.nb, y0 / fh, s.b0 + s.nb, y1 / fh, s.b0, y2 / fh, id if up else look_id(0), CityMesh.colour(col if up else look_col(0)), seed_, 0, int(s.L / s.nb * 100), int(fh * 100), at0, at1)
	## The walls of the lowest storeys, for what is left of it: no roof
	func draw(B: Builder, seed_: int, up: int) -> void:
		var S := B.soup; var sd := seed_ & 255
		for s in sides:
			if not plain:
				for k in up:
					if not bare(k): _wall(S, s, k * fh, (k + 1) * fh, (k + 1) * fh, sd)
			else:
				var a := 0
				for k in up + 1:
					var gap := bare(k)
					if k == 1 and v.get("foot") != null and k < up and not gap: _wall(S, s, 0, fh, fh, sd); a = 1
					if k == up or gap:
						if k > a: _wall(S, s, a * fh, k * fh, k * fh, sd)
						a = k + 1
		if y > 1.5:
			var o := F.at(0, 0, 0)
			for s in sides: var mx = (s.ax + s.bx) / 2; var mz = (s.az + s.bz) / 2; S.quad(o, F.at(s.bx, 0, s.bz), F.at(mx, 0, mz), F.at(s.ax, 0, s.az), 0, 0, s.bx, s.bz, mx, mz, s.ax, s.az, CityMesh.fin.smooth, CityMesh.colour(0x8a8c8b))
		for q in open:
			if q[1] < up: _garden(B, int(q[0]), int(q[1]))
	## Storeys left open as a garden: floor, columns and a rail, round the lift core
	func _garden(B: Builder, a: int, b: int) -> void:
		var f := CityMesh.fin; var y0 := a * fh; var h := (b - a + 1) * fh; var cw := w - 18; var cd := d - 18
		B.box(F, 0, y0 - 0.15, 0, w - 0.1, 0.3, d - 0.1, f.decking, 0xa98058); B.box(F, 0, y0 + h + 0.15, 0, w - 0.1, 0.3, d - 0.1, f.smooth, 0xd9d4c8)
		B.box(F, 0, y0 + h / 2, 0, cw, h, cd, f.boards, 0xa87a4c, "t", 0, 0, 0, 0, -1, "wall", false)
		for s in [-1, 1]:
			for i in 5: B.box(F, (i - 2) * (w - 1.6) / 4, y0 + h / 2, s * (d / 2 - 0.55), 0.7, h, 0.7, f.concrete, 0xd7d5cf, "", 0, 0, 0, 0, -1, "wall", false)
		B.hit.append(CityMesh.box_at(F, 0, y0 - 0.15, 0, w, 0.3, d)); B.hit.append(CityMesh.box_at(F, 0, y0 + h + 0.15, 0, w, 0.3, d))
		for s in [-1, 1]:
			B.box(F, 0, y0 + 0.55, s * (d / 2 - 0.12), w, 1.1, 0.04, f.pane, 0x7f928e, "", 0, 0, 0, 0, -1, "glass")
			for i in 6: var u := (i - 2.5) * w / 7; B.box(F, u, y0 + 0.35, s * (cd / 2 + 0.7), 2.4, 0.7, 0.9, f.smooth, 0x4b4f50, "", 0, 0, 0, 0, -1, "wall"); B.box(F, u, y0 + 1, s * (cd / 2 + 0.7), 2.2, 0.8, 0.8, f.sedum, 0xffffff, "", 0, 0.05); B.box(F, u, y0 + h - 0.04, s * (cd / 2 + 3.5), 1.6, 0.06, 0.12, f.glow, 0xffd9a0)
	## The balconies on part of a storey, for a piece of wall that is coming down
	func rails_in(B: Builder, s: Edge, a: int, b: int, k: int) -> void:
		var q: Variant = v.get("bal")
		if q == null or k < 1 or s.arc: return
		var m := -1
		for e in sides:
			if not e.arc: m += 1
			if e == s: break
		if not "frbl"[m] in q.sides: return
		var i := (m + 1) % int(q.every)
		while i + int(q.run) <= s.nb:
			if i >= a and i < b: _balcony(B, s, i, k, q)
			i += int(q.every)
	func _balcony(B: Builder, s: Edge, i: int, k: int, q: Dictionary) -> void:
		var f := CityMesh.fin; var bw = s.L / s.nb; var D := 1.45; var ww = bw * int(q.run) - 0.25; var u = (i + int(q.run) / 2.0) * bw - s.L / 2; var y0 := k * fh; var G := side(s); var h := (i * 7 + k * 13 + bays) % 11; var own: bool = q.get("col") != null; var c: int = int(q.col) if own else 0x8a9c98; var kind: int = f.pane if not own else (f.bars if bays & 1 else f.smooth); var S := B.soup
		S.tagged = true; S.t0 = at0 + s.b0 + i; S.t1 = at1 + k
		B.box(G, u, y0 - 0.02, D / 2, ww, 0.18, D, f.smooth, 0xd3d0c8, "k"); B.box(G, u, y0 + 0.57, D - 0.04, ww, 0.96, 0.03, kind, c, "btlr")
		for e in [-1, 1]: B.box(G, u + e * (ww / 2 - 0.02), y0 + 0.57, D / 2, 0.03, 0.96, D, kind, c, "btfk")
		B.box(G, u, y0 + 1.07, D - 0.04, ww, 0.04, 0.07, f.metal, 0x4a5054, "lr")
		if h < 2: B.box(G, u - ww * 0.22, y0 + 0.35, D * 0.55, 0.5, 0.55, 0.5, f.smooth, [0x5b6b4c, 0x8a5a44][h])
		elif h == 2: B.box(G, u + ww * 0.2, y0 + 0.8, D - 0.1, ww * 0.45, 0.5, 0.04, f.boards, 0x8d7a60)
		elif h == 3: B.box(G, u + ww / 2 - 0.05, y0 + 1.3, D / 2, 0.05, 2.3, D * 0.9, f.boards, 0x9a917f, "tb")
		S.tagged = false
	## Frame standing on the middle of a side, facing out
	func side(s: Edge) -> Frame: var q := F.exact((s.ax + s.bx) / 2, 0, (s.az + s.bz) / 2); return Frame.new(q[0], F.y, q[2], yaw + atan2(-(s.bz - s.az), s.bx - s.ax))

## One stack of storeys of a building, and what has become of it
class Floors:
	var shape: Shape; var n: int; var cut := PackedByteArray(); var spans: Array = []; var extra: Array = []; var hung: Array = []; var state: PackedByteArray; var soot: PackedByteArray; var state0: PackedByteArray; var soot0: PackedByteArray; var open := {}; var open0: Array = []; var boxes: Array = []; var own: Array = []; var at: PackedFloat64Array; var R: float; var posts: Array = []; var i := 0; var hid := false
## One building
class Shell:
	var id: int; var x: float; var z: float; var r: float; var seed_: int; var home: bool; var made: bool; var vols: Array = []; var mesh: MeshInstance3D; var heap: Array = []; var gone := 0; var cells := 0; var hit := false; var lost := false; var stale := false; var plots: Array = [] # of a modelled house: [its stack, what stops a drone there]
