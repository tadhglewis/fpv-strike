class_name MapBlocks
## The large buildings of Kesten, its river, bridges and railway, out of maps/city-blocks.json. The houses in its streets are models: see world/city_house.gd.
const KERB := 0.13
const LN := 1024
const CHUNK := 256
var plan: Dictionary; var land: Dictionary
var chunks := {} # Vector2i -> [Site for what is seen from afar, Site for what is only drawn close by]
var walls: Array = [] # everything that stops a drone, as Colliders.Box
var shells: Array = []; var tops := PackedFloat32Array(); var width := 2048; var rows := 1
var first_solid := 0 # the walls of what stands in the streets begin here
var _x := 200; var _y := 0; var _shelf := 24

## Draws, and remembers what stops a drone
class Site extends CityMesh.Builder:
	var hung := [] # [box, bay]: goes when that bay of the wall does
	func _init() -> void: super(CityMesh.Soup.new())
	func put(F: CityMesh.Frame, u: float, y: float, v: float, w: float, h: float, d: float, id: String, col: int, o := {}) -> void:
		var lean: bool = o.has("rx") or o.has("rz"); var solid: String = o.get("solid", "")
		box(F, u, y, v, w, h, d, CityMesh.fin[id], col, o.get("skip", ""), int(o.get("seed", 0)) & 255, o.get("turn", 0.0), o.get("rx", 0.0), o.get("rz", 0.0), CityMesh.fin[o.end] if o.has("end") else -1, "" if lean else solid, o.get("under", true))
		if lean and solid != "":
			var b := CityMesh.box_at(F, u, y, v, w, h, d, solid); var a: float = F.yaw + o.get("turn", 0.0); var C := cos(a); var S := sin(a); var cx := cos(o.get("rx", 0.0)); var sx := sin(o.get("rx", 0.0)); var cz := cos(o.get("rz", 0.0)); var sz := sin(o.get("rz", 0.0))
			b.m = PackedFloat64Array([cz * C + sz * sx * S, sz * cx, -cz * S + sz * sx * C, -sz * C + cz * sx * S, cz * cx, sz * S + cz * sx * C, cx * S, -sx, cx * C]); hit.append(b)
	func face(a: Vector3, b: Vector3, c: Vector3, d: Vector3, uv: Array, id: String, col: int, bw := 1.0, fh := 1.0, seed_ := 0) -> void: soup.quad(a, b, c, d, uv[0], uv[1], uv[2], uv[3], uv[4], uv[5], uv[6], uv[7], CityMesh.fin[id], CityMesh.colour(col), seed_, 0, int(bw * 100), int(fh * 100))

## A finished stack of storeys: walls, roof and what stands on it, balconies and ways in
class Stack extends CityMesh.Shape:
	const Fin := {"green": "sedum", "deck": "decking"}
	func raise(B: Site, fine: Site, seed_: int) -> void: _walls(B, seed_); _roof(B, fine, seed_); _balconies(B); _doors(B, fine)
	func _run(B: Site, s: CityMesh.Edge, y0: float, y1: float, y2: float, sd: int, flag := 0) -> void:
		var up := y1 > fh * 1.01; B.soup.quad(p(s.ax, y0, s.az), p(s.bx, y0, s.bz), p(s.bx, y1, s.bz), p(s.ax, y2, s.az), s.b0, y0 / fh, s.b0 + s.nb, y0 / fh, s.b0 + s.nb, y1 / fh, s.b0, y2 / fh, id if up else look_id(0), CityMesh.colour(col if up else look_col(0)), sd, flag, int(s.L / s.nb * 100), int(fh * 100), at0, at1)
	func _walls(B: Site, seed_: int) -> void:
		var sd := seed_ & 255
		for s in sides:
			if not plain:
				for k in n:
					if not bare(k): _run(B, s, k * fh, (k + 1) * fh, (k + 1) * fh, sd)
				continue
			var a := 0
			for k in n + 1:
				var gap := bare(k)
				if k == 1 and v.get("foot") != null and k < n and not gap: _run(B, s, 0, fh, fh, sd); a = 1
				if k == n or gap:
					if k > a: _run(B, s, a * fh, top(s.bx) if k == n else k * fh, top(s.ax) if k == n else k * fh, sd)
					a = k + 1
	## A floor or a roof over the whole outline
	func _cap(B: Site, at: Callable, up: bool, id2: String, col2: int) -> void:
		var l := level(clampf(at.call(0.0) / H, 0, 1)); var P := func(u: float, q: float) -> Vector3: return l.F.at(u * l.sx, at.call(u), q * l.sz)
		for s in sides:
			var a := Vector2(s.ax, s.az) if up else Vector2(s.bx, s.bz); var b := Vector2(s.bx, s.bz) if up else Vector2(s.ax, s.az); var m := (a + b) / 2; B.face(P.call(0.0, 0.0), P.call(a.x, a.y), P.call(m.x, m.y), P.call(b.x, b.y), [0, 0, a.x, a.y, m.x, m.y, b.x, b.y], id2, col2)
	func _roof(B: Site, fine: Site, seed_: int) -> void:
		if y > 1.5: _cap(B, func(_u: float) -> float: return 0.0, false, "smooth", 0x8a8c8b)
		if slant: _cap(B, top, true, "metal", 0x767c80); return
		for q: Array in open: _terrace(B, fine, int(q[0]), int(q[1]))
		var crown := _num("crown", 0); var flat := func(_u: float) -> float: return H
		if crown:
			for s in sides: _run(B, s, H, H + crown, H + crown, seed_ & 255, 1)
			rim(B, H, crown, 0.25, "slats", 0x5d656a, true)
		if roof == "gable": _gable(B); return
		if roof == "none":
			if style in ["lobby", "shop", "base"]: _cap(B, flat, true, "gravel", 0x8f8d86)
			return
		var r2 := Rand.Rng.new(seed_ + 11); var l := level(1); var F1 := CityMesh.Frame.new(l.F.x, F.y + H, l.F.z, l.F.yaw); var W := w * l.sx; var D := d * l.sz; var inner := minf(W, D); var deck := roof == "deck"
		_cap(B, flat, true, Fin.get(roof, "gravel"), 0xa98058 if deck else [0xb9b6ac, 0x9b9a95, 0xc9c6bd][int(r2.next() * 3)])
		if not crown: rim(B, H, 0.35 if deck else 0.85, 0.24, "smooth", 0xc9c6bd if style in ["brick", "timber"] else 0x9ba0a2, true)
		if deck: rim(B, H + 0.35, 0.95, 0.03, "pane", 0x7f928e, true)
		if inner > 9: _plant(B, fine, F1, W, D, inner, seed_, r2)
		if roof == "heli": _helipad(B, fine, F1, maxf(crown, 4.4) + 1.1)
	func _gable(B: Site) -> void:
		var along: bool = w >= d and not v.get("across", false); var W := w if along else d; var D := d if along else w; var a := atan2(rise, D / 2); var G := CityMesh.Frame.new(x, F.y + H, z, yaw + (0.0 if along else PI / 2)); const E := 0.35; var S := CityMesh.hyp(rise, D / 2) + E; var tile: Variant = v.get("tile")
		for s: int in [-1, 1]: B.put(G, 0, rise / 2 - sin(a) * E / 2 + 0.06, s * (D / 4 + cos(a) * E / 2), W + 0.06, 0.16, S, "tiles", int(tile) if tile != null else 0x9c4a30, {"rx": s * a, "solid": "wall", "under": false, "end": "smooth", "skip": "k" if s > 0 else "f"})
		for s: int in [-1, 1]: B.face(G.at(s * W / 2, 0, s * D / 2), G.at(s * W / 2, 0, -s * D / 2), G.at(s * W / 2, rise, 0), G.at(s * W / 2, rise, 0), [0, 0, D, 0, D / 2, rise, D / 2, rise], "brick" if style == "brick" else "boards" if style in ["timber", "plant"] else "smooth", col)
	## Lift motor room, chillers and ducts, solar panels, vents, masts
	func _plant(B: Site, fine: Site, G: CityMesh.Frame, W: float, D: float, inner: float, seed_: int, r2: Rand.Rng) -> void:
		var big := inner > 20; var cw := minf(11.0 if big else 5.0, W * 0.4); var cd := minf(8.0 if big else 3.4, D * 0.4); var ch := 4.2 if big else 2.9; var stands := {"solid": "wall", "under": false}
		B.put(G, -W * 0.08, ch / 2, 0, cw, ch, cd, "metal" if roof == "heli" or big else "smooth", 0x868e92 if big else 0xb9bbb8, stands); fine.put(G, -W * 0.08 + cw * 0.3, 1.05, cd / 2 + 0.02, 0.95, 2.1, 0.06, "dark", 0x3c444a, {"skip": "kb"}); var many := int(2 + inner / 7)
		for i in many:
			var u := (i + 0.5) / many * W * 0.78 - W * 0.39; var q := D * (0.27 if i % 2 else -0.29)
			if absf(u + W * 0.08) < cw / 2 + 1.4 and absf(q) < cd / 2 + 1.2: continue
			var s := 1.1 + r2.next() * 1.2; var hh := s * 0.9 + 0.3; B.put(G, u, hh / 2, q, s * 1.5, hh, s, "metal", 0xc6cac9 if r2.next() < 0.5 else 0xa7adaf, stands); fine.disc(G, u, s * 0.9 + 0.33, q, s * 0.36, CityMesh.fin.dark, 0x22262a, 10)
		fine.put(G, W * 0.2, 0.55, -D * 0.02, maxf(2, W * 0.3), 0.5, 0.7, "metal", 0xb8bdbe)
		if roof != "heli" and roof != "deck" and (seed_ * 31 >> 2) % 5 < 2:
			for i in int(W * 0.3 / 1.2):
				var q := (1 if i % 2 else -1) * (cd / 2 + 1.5 + i / 2 * 1.9)
				if absf(q) <= D / 2 - 1.8: B.put(G, W * 0.22, 0.5, q, minf(W * 0.36, 12.6), 0.05, 1.7, "solar", 0x20252c, {"rx": 0.26, "skip": "bk"})
		for i in ceili(minf(14, W * D / 45)):
			var u := (r2.next() - 0.5) * (W - 2.4); var q := (r2.next() - 0.5) * (D - 2.4); var k := r2.next()
			if absf(u + W * 0.08) < cw / 2 + 0.6 and absf(q) < cd / 2 + 0.6: continue
			if k < 0.55: fine.put(G, u, 0.4, q, 0.16, 0.8, 0.16, "metal", 0x9aa0a2, {"skip": "b"}); fine.put(G, u, 0.84, q, 0.34, 0.08, 0.34, "metal", 0x858b8d)
			elif k < 0.8: fine.put(G, u, 0.22, q, 1.1, 0.44, 1.1, "smooth", 0xc9cccb, {"skip": "b"})
			else: fine.put(G, u, 0.09, q, 3.4, 0.12, 0.12, "metal", 0xa9adae); fine.put(G, u + 1.7, 0.09, q + 1, 0.12, 0.12, 2, "metal", 0xa9adae)
		if r2.next() < 0.8:
			var i := 0
			while i < 2 + r2.next() * 3: var u := -W * 0.08 + (r2.next() - 0.5) * cw * 0.8; var hh := ch + 1.6 + r2.next() * 1.5; var q := (r2.next() - 0.5) * cd * 0.7; fine.put(G, u, hh, q, 0.06, 3.2 + r2.next() * 3, 0.06, "metal", 0xd0d2d2); i += 1
	func _helipad(B: Site, fine: Site, G: CityMesh.Frame, hh: float) -> void:
		B.disc(G, 0, hh, 0, 9.4, CityMesh.fin.helipad, 0x555b5e, 32); B.drum(G, 0, hh - 0.31, 0, 9.4, 0.6, CityMesh.fin.metal, 0x7b8286, 32)
		for q: Array in [[-5, -5], [5, -5], [-5, 5], [5, 5]]: B.put(G, q[0] * 0.8, hh / 2 - 0.3, q[1] * 0.8, 0.4, hh - 0.6, 0.4, "metal", 0x7b8286)
		B.hit.append(CityMesh.box_at(G, 0, hh - 0.35, 0, 17.4, 0.7, 13)); B.hit.append(CityMesh.box_at(G, 0, hh - 0.35, 0, 13, 0.7, 17.4))
		for i in 8: fine.put(G, cos(i * 0.785) * 9.1, hh + 0.08, sin(i * 0.785) * 9.1, 0.2, 0.16, 0.2, "glow", 0x6fe08a)
	## A low wall standing on the outline: parapet, crown lining or rail
	func rim(B: Site, y0: float, h: float, thick: float, id2: String, col2: int, solid_: bool, out := 0.0) -> void:
		var l := level(clampf(y0 / H, 0, 1)); var run := 0.0
		var at := func(u: float, q: float, s: CityMesh.Edge, k: float, yy: float) -> Vector3: return l.F.at(u * l.sx + s.nx * k, yy, q * l.sz + s.nz * k) if r else l.F.at(u * l.sx + signf(u) * k, yy, q * l.sz + signf(q) * k)
		for s in sides:
			var A := func(k: float, yy: float) -> Vector3: return at.call(s.ax, s.az, s, k, yy)
			var C := func(k: float, yy: float) -> Vector3: return at.call(s.bx, s.bz, s, k, yy)
			var L := s.L; var i := out - thick; var y1 := y0 + h; var uv := [run, 0, run + L, 0, run + L, h, run, h]
			B.face(A.call(out, y0), C.call(out, y0), C.call(out, y1), A.call(out, y1), uv, id2, col2); B.face(C.call(i, y0), A.call(i, y0), A.call(i, y1), C.call(i, y1), uv, id2, col2)
			if thick > 0.1: B.face(A.call(out, y1), C.call(out, y1), C.call(i, y1), A.call(i, y1), [0, 0, L, 0, L, thick, 0, thick], "metal" if id2 == "slats" else id2, col2)
			run += L
			if solid_:
				var b := slab(s, y0, y1, maxf(0.12, thick), out)
				if not r and out: b.h[0] += out
				B.hit.append(b)
	## Like strip(), over a whole side and standing out from the wall
	func slab(s: CityMesh.Edge, y0: float, y1: float, thick: float, out: float) -> Colliders.Box:
		var l := level(clampf((y0 + y1) / 2 / H, 0, 1)); var dx := (s.bx - s.ax) * l.sx; var dz := (s.bz - s.az) * l.sz; var L := CityMesh.hyp(dx, dz); var k := out - thick / 2
		return CityMesh.box_at(l.F, s.ax * l.sx + dx * 0.5 - dz / L * k, (y0 + y1) / 2, s.az * l.sz + dz * 0.5 + dx / L * k, L + (0.05 if s.arc else 0.0), y1 - y0, thick, "wall", atan2(-dz, dx))
	func _terrace(B: Site, fine: Site, a: int, b: int) -> void:
		var y0 := a * fh; var h := (b - a + 1) * fh; var cw := w - 18; var cd := d - 18
		B.put(F, 0, y0 - 0.15, 0, w - 0.1, 0.3, d - 0.1, "decking", 0xa98058); B.put(F, 0, y0 + h + 0.15, 0, w - 0.1, 0.3, d - 0.1, "smooth", 0xd9d4c8); B.put(F, 0, y0 + h / 2, 0, cw, h, cd, "boards", 0xa87a4c, {"solid": "wall", "under": false, "skip": "t"})
		for s: int in [-1, 1]:
			for i in 5: B.put(F, (i - 2) * (w - 1.6) / 4, y0 + h / 2, s * (d / 2 - 0.55), 0.7, h, 0.7, "concrete", 0xd7d5cf, {"solid": "wall", "under": false})
		B.hit.append(CityMesh.box_at(F, 0, y0 - 0.15, 0, w, 0.3, d)); B.hit.append(CityMesh.box_at(F, 0, y0 + h + 0.15, 0, w, 0.3, d))
		for s: int in [-1, 1]:
			B.put(F, 0, y0 + 0.55, s * (d / 2 - 0.12), w, 1.1, 0.04, "pane", 0x7f928e, {"solid": "glass"})
			for i in 6: var u := (i - 2.5) * w / 7; B.put(F, u, y0 + 0.35, s * (cd / 2 + 0.7), 2.4, 0.7, 0.9, "smooth", 0x4b4f50, {"solid": "wall"}); fine.put(F, u, y0 + 1, s * (cd / 2 + 0.7), 2.2, 0.8, 0.8, "sedum", 0xffffff, {"turn": 0.05}); fine.put(F, u, y0 + h - 0.04, s * (cd / 2 + 3.5), 1.6, 0.06, 0.12, "glow", 0xffd9a0)
	## A slab and a rail for each, or one long gallery round every storey
	func _balconies(B: Site) -> void:
		var q: Variant = v.get("bal")
		if q == null: return
		if int(q.every) == 1 and (r > 0 or not plain or q.sides.length() == 4): _galleries(B); return
		var m := -1
		for s in sides:
			if s.arc: continue
			m += 1
			if not "frbl"[m] in q.sides: continue
			for i in range((m + 1) % int(q.every), s.nb - int(q.run) + 1, int(q.every)):
				for k in range(1, n): _balcony(B, s, i, k, q); var bw := s.L / s.nb; B.hung.append([CityMesh.box_at(side(s), (i + int(q.run) / 2.0) * bw - s.L / 2, k * fh + 0.48, 1.45 / 2, bw * int(q.run) - 0.25, 1.2, 1.45), k * bays + s.b0 + i])
	func _galleries(_B: Site) -> void: push_error("No building has galleries")
	## Ways in on the ground: a porch standing out from the wall with glazed doors, a canopy, lights, a mat and a name or number beside it
	func _doors(B: Site, fine: Site) -> void:
		var q: Variant = v.get("doors")
		if q == null: return
		var straight := sides.filter(func(e: CityMesh.Edge) -> bool: return not e.arc)
		if int(q.side) >= straight.size(): return
		var s: CityMesh.Edge = straight[int(q.side)]; var G := side(s); var hh := minf(3, fh - 0.25); var W := 4.4 if q.wide else 2.5; const D := 0.55; var tone := int(q.col); var bw := s.L / s.nb; var many := maxi(1, mini(int(q.n), int(s.L / (W + 4))))
		for j in many:
			var i := mini(s.nb - 1, int((j + 0.5) / many * s.nb)); var u := (i + 0.5) * bw - s.L / 2
			for S: Site in [B, fine]: S.soup.tagged = true; S.soup.t0 = at0 + s.b0 + i; S.soup.t1 = at1
			for e: int in [-1, 1]: B.put(G, u + e * (W / 2 + 0.14), hh / 2, D / 2, 0.28, hh, D, "smooth", tone, {"skip": "kb"})
			B.put(G, u, hh + 0.12, D / 2, W + 0.56, 0.26, D, "smooth", tone, {"skip": "k"}); B.put(G, u, hh + 0.02, 1.1, W + 0.9, 0.12, 2.2, "metal", 0x3c4246, {"skip": "k"})
			B.face(G.at(u - W / 2, 0.02, 0.14), G.at(u + W / 2, 0.02, 0.14), G.at(u + W / 2, hh, 0.14), G.at(u - W / 2, hh, 0.14), [0, 0, W, 0, W, hh, 0, hh], "door", 0x2b3034, W / 2 if q.wide else W, hh, (j * 37 + bays) & 255)
			B.hung.append([CityMesh.box_at(G, u, hh / 2, D / 2 - 0.2, W + 0.56, hh, 0.3), s.b0 + i]); B.hung.append([CityMesh.box_at(G, u, hh + 0.1, 1.1, W + 0.9, 0.3, 2.2), s.b0 + i])
			fine.put(G, u, 0.03, 1, W, 0.06, 1.7, "pavers", 0x8f8d86, {"skip": "kb"}); fine.put(G, u, 0.065, 0.95, W * 0.7, 0.02, 0.9, "dark", 0x2c2e30, {"skip": "b"})
			for e: int in [-1, 1]: fine.put(G, u + e * W * 0.28, hh - 0.05, 1.2, 0.18, 0.03, 0.18, "glow", 0xffe2b8, {"skip": "t"})
			fine.put(G, u + W / 2 + 0.14, 1.45, D + 0.02, 0.16, 0.34, 0.04, "metal", 0xb9bec0, {"skip": "k"})
			if not q.wide: fine.put(G, u - W / 2 - 0.75, 1.15, 0.12, 0.8, 0.75, 0.2, "metal", 0x8b9194, {"skip": "k"})
			for S: Site in [B, fine]: S.soup.tagged = false

func _init(ground: MapGround) -> void:
	plan = MapGround.layout("city-blocks"); land = ground.plan; tops.resize(LN * LN); CityMesh.load_tables({"styleIds": plan.order, "fin": plan.finishes, "styles": plan.styles})
	for b: Dictionary in plan.buildings: _raise(b)
	first_solid = walls.size()
	for q: Dictionary in plan.solids: walls.append(CityMesh.box_at(CityMesh.Frame.new(q.x, KERB, q.z, q.yaw), 0, q.h / 2, 0, q.w, q.h, q.d, q.what))
	_river(); _bridges(); _railway(); _sidings()
	while rows < _y + _shelf: rows *= 2
func _chunk(x: float, z: float) -> Array:
	var k := Vector2i(floori(x / CHUNK), floori(z / CHUNK))
	if not chunks.has(k): chunks[k] = [Site.new(), Site.new()]
	return chunks[k]
func _take(l: Array) -> void:
	for S: Site in l: walls.append_array(S.hit); S.hit = []
## Note how high something stands, for the shade it throws
func _stand(F: CityMesh.Frame, w: float, d: float, top: float) -> void:
	var R := CityMesh.hyp(w, d) / 2
	for j in range(maxi(0, floori((F.z - R + 1024) / 2)), mini(LN - 1, floori((F.z + R + 1024) / 2)) + 1):
		for i in range(maxi(0, floori((F.x - R + 1024) / 2)), mini(LN - 1, floori((F.x + R + 1024) / 2)) + 1):
			var u := i * 2 - 1024 - F.x; var v := j * 2 - 1024 - F.z
			if absf(u * F.c - v * F.s) <= w / 2 + 0.6 and absf(u * F.s + v * F.c) <= d / 2 + 0.6: tops[j * LN + i] = maxf(tops[j * LN + i], top)
func _raise(b: Dictionary) -> void:
	var made: bool = b.get("made", false); var c := [Site.new(), Site.new()] if made else _chunk(b.x, b.z); var B: Site = c[0]; var fine: Site = c[1]; var S := {"id": int(b.id), "x": b.x, "z": b.z, "r": b.r, "seed": int(b.seed), "home": b.home, "made": made, "cells": 0, "vols": []}; var tall: Dictionary; var best := -1e9
	for i: int in b.vols.size():
		var v: Dictionary = b.vols[i]; var s := Stack.new(v, KERB)
		if _x + s.bays + 2 > width: _x = 0; _y += _shelf + 1; _shelf = 0
		s.at0 = _x + 1; s.at1 = _y + 1; _x += s.bays + 2; _shelf = maxi(_shelf, s.rows + 2)
		var a := [B.soup.n, fine.soup.n]; s.raise(B, fine, int(b.seed) + i * 17); var own := B.hit + fine.hit; _take(c)
		var f := {"v": v, "shape": s, "at": [s.at0, s.at1], "spans": [[B, a[0], B.soup.n], [fine, a[1], fine.soup.n]], "extra": [] if made else own, "own": own if made else [], "hung": B.hung}; B.hung = []; S.vols.append(f); S.cells += s.bays * s.n
		if s.y + s.H > best: best = s.y + s.H; tall = f
		var even := s.tw == 1 and not s.slant
		for q in 1 if even else 4: _stand(s.F, s.w * (1 + (s.tw - 1) * (q + 0.5) / 4), s.d * (1 + (s.td - 1) * (q + 0.5) / 4), KERB + s.y + s.H + s._num("crown", 0) if even else KERB + s.y + s.H * (q + 1) / 4 + s.slant * 0.5)
		if s.style == "lobby" and s.y == 0: _canopy(B, fine, s); _take(c)
	var n := [B.soup.n, fine.soup.n]; var more := B.hit.size()
	if b.get("spire") != null: _spire(B, tall.shape, b.spire)
	if tall and not made: tall.spans.append([B, n[0], B.soup.n]); tall.spans.append([fine, n[1], fine.soup.n]); tall.extra.append_array(B.hit.slice(more))
	_take(c)
	if S.vols: shells.append(S)
## Glazed way in under a lit roof, front and back
func _canopy(B: Site, fine: Site, s: Stack) -> void:
	for e: int in [-1, 1]:
		if s.d < 25 and e < 0: continue
		var q := e * (s.d / 2 + 1.7); B.put(s.F, 0, 4.1, q, 9, 0.22, 3.6, "metal", 0x3a4045, {"solid": "wall"})
		for u: float in [-3, -1, 1, 3]: fine.put(s.F, u, 3.97, q, 0.22, 0.04, 0.22, "glow", 0xffe2b8, {"skip": "t"})
		for u: float in [-4.2, 4.2]: B.put(s.F, u, 2.05, q + e * 1.5, 0.12, 4.1, 0.12, "metal", 0x3a4045)
func _spire(B: Site, s: Stack, tall: float) -> void:
	var F := CityMesh.Frame.new(s.x, KERB, s.z, 0); var y0 := s.y + s.n * s.fh; var h := tall / 3
	for i in 3: var w: float = [1.6, 0.9, 0.35][i]; B.put(F, 0, y0 + 3 + h * (i + 0.5), 0, w, h, w, "metal", 0xdfe3e4, {"solid": "mast", "turn": 0.785 if i else 0.0})
	B.put(F, 0, y0 + 3 + tall, 0, 0.5, 0.5, 0.5, "glow", 0xff3a24)

## A line beside another; positive is to the right of travel
static func beside(p: Array, off: Callable) -> Array:
	var o := []
	for i in p.size(): var a: Array = p[maxi(0, i - 1)]; var b: Array = p[mini(p.size() - 1, i + 1)]; var l := CityMesh.hyp(b[0] - a[0], b[1] - a[1]); l = l if l else 1.0; var k: float = off.call(i); o.append([p[i][0] - (b[1] - a[1]) / l * k, p[i][1] + (b[0] - a[0]) / l * k])
	return o
const STONE := 0xcfc7b8
func _river() -> void:
	var L: Array = land.river.line; var wide: Array = land.river.wide; var banks := [-1, 1].map(func(e: int) -> Array: return beside(L, func(i: int) -> float: return e * wide[i] / 2)); var n: Array = banks[0]; var s: Array = banks[1]; var y: float = land.river.water
	for i in range(1, L.size()):
		var c := _chunk((L[i - 1][0] + L[i][0]) / 2, (L[i - 1][1] + L[i][1]) / 2); var B: Site = c[0]; var fine: Site = c[1]; var P := func(p: Array) -> Vector3: return Vector3(p[0], y, p[1])
		B.face(P.call(s[i - 1]), P.call(s[i]), P.call(n[i]), P.call(n[i - 1]), s[i - 1] + s[i] + n[i] + n[i - 1], "water", 0x2c3a34)
		for k in 2:
			var a0: Array = banks[k][i - 1]; var b0: Array = banks[k][i]; var dx: float = b0[0] - a0[0]; var dz: float = b0[1] - a0[1]; var l := CityMesh.hyp(dx, dz); var G := CityMesh.Frame.new((a0[0] + b0[0]) / 2, 0, (a0[1] + b0[1]) / 2, atan2(-dz, dx)); var e := -1 if k else 1
			B.put(G, 0, -2.6, e * 0.55, l + 0.4, 5.5, 1.7, "concrete", STONE, {"solid": "wall", "skip": "lrb"}); fine.put(G, 0, 0.7, e * 0.6, l, 1, 0.05, "bars", 0x2b3236, {"skip": "btlr"}); fine.put(G, 0, 1.22, e * 0.6, l, 0.07, 0.09, "metal", 0x2b3236, {"skip": "lr"})
			if not land.bridges.any(func(q: Dictionary) -> bool: return CityMesh.hyp(q.x - G.x, q.z - G.z) < q.L / 2 + 4 and absf((G.x - q.x) * cos(q.yaw) - (G.z - q.z) * sin(q.yaw)) < q.w / 2 + q.walk + l / 2): B.hit.append(CityMesh.box_at(G, 0, 0.7, e * 0.6, l, 1.1, 0.12, "fence"))
		_take(c)
func _bridges() -> void:
	for b: Dictionary in land.bridges:
		var w: float = b.w + b.walk * 2; var G := CityMesh.Frame.new(b.x, 0, b.z, b.yaw); var c := _chunk(b.x, b.z); var B: Site = c[0]; var fine: Site = c[1]; B.put(G, 0, -0.5, 0, w, 1.04, b.L, "road", 0x3b3c3d, {"solid": "wall", "seed": b.w * 5, "end": "concrete", "skip": "fk"})
		for e: int in [-1, 1]:
			B.put(G, e * (w / 2 - 0.15), -0.75, 0, 0.6, 1.5, b.L, "smooth", 0xe4e0d6, {"solid": "wall"}); B.put(G, e * (b.w / 2 + b.walk / 2), 0.08, 0, b.walk, 0.12, b.L, "pavers", 0xbdb7ab); fine.put(G, e * (w / 2 - 0.12), 0.72, 0, 0.05, 1.05, b.L, "pane", 0x7f928e, {"skip": "btfk"}); B.put(G, e * (w / 2 - 0.12), 1.27, 0, 0.12, 0.08, b.L, "metal", 0xb9bec0); B.hit.append(CityMesh.box_at(G, e * (w / 2 - 0.12), 0.7, 0, 0.15, 1.2, b.L, "fence"))
			for v: float in [-b.L / 5, b.L / 5]: B.put(G, e * w * 0.3, -3.4, v, w * 0.22, 4.9, 1.8, "concrete", STONE, {"solid": "wall"})
		_take(c)
func _rails(B: Site, G: CityMesh.Frame, l: float, y: float, z: float, col: int) -> void: B.face(G.at(-l / 2, y, z + 1.9), G.at(l / 2, y, z + 1.9), G.at(l / 2, y, z - 1.9), G.at(-l / 2, y, z - 1.9), [-1.9, 0, -1.9, l, 1.9, l, 1.9, 0], "track", col)
## Spans of one length following the curve, on piers that keep off the streets
func _railway() -> void:
	var V: Dictionary = plan.viaduct; const WHITE := 0xd6d2c8; var stops := [V.line[0]]; var seg := 1; var from: Array = V.line[0]
	while seg < V.line.size():
		var q: Array = V.line[seg]; var last: Array = stops[-1]; var l := CityMesh.hyp(q[0] - from[0], q[1] - from[1]); var need: float = V.pitch - CityMesh.hyp(from[0] - last[0], from[1] - last[1])
		if l < need: from = q; seg += 1
		else: from = [from[0] + (q[0] - from[0]) * need / l, from[1] + (q[1] - from[1]) * need / l]; stops.append(from)
	for i in range(1, stops.size()):
		var a: Array = stops[i - 1]; var b: Array = stops[i]; var l := CityMesh.hyp(b[0] - a[0], b[1] - a[1]) + 0.25; var G := CityMesh.Frame.new((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, atan2(-(b[1] - a[1]), b[0] - a[0]))
		if absf(G.x) > 1100: continue
		var c := _chunk(G.x, G.z); var B: Site = c[0]; var fine: Site = c[1]; B.put(G, 0, (V.under + V.deck) / 2 - 0.25, 0, l, V.deck - V.under - 0.5, V.w - 1.6, "concrete", WHITE, {"solid": "wall", "skip": "lr"}); B.put(G, 0, V.deck - 0.25, 0, l, 0.5, V.w, "concrete", WHITE, {"solid": "wall", "skip": "lr"})
		for z: float in [-2.4, 2.4]: _rails(B, G, l, V.deck + 0.05, z, 0x8d857a)
		for e: int in [-1, 1]: B.put(G, 0, V.deck + 0.5, e * (V.w / 2 - 0.12), l, 1, 0.18, "smooth", 0x9fb0b2, {"solid": "wall", "skip": "lr"})
		for u: float in [0, 5, -5, 9, -9]:
			if not [-3, 0, 3].all(func(v: float) -> bool: var s := G.exact(u, 0, v); return _kerb(s[0], s[2]) > 0.8): continue
			B.put(G, u, V.under / 2 - 0.4, 0, 1.6, V.under + 0.8, 5.6, "concrete", WHITE, {"solid": "wall", "skip": "tb"}); B.put(G, u, V.under - 0.4, 0, 2.2, 0.8, 9, "concrete", WHITE, {"solid": "wall"}); break
		if i % 2:
			for e: int in [-1, 1]: fine.put(G, 0, V.deck + 3.4, e * 5.1, 0.24, 6.8, 0.24, "metal", 0x7f888b)
			fine.put(G, 0, V.deck + 6.6, 0, 0.2, 0.2, 10.2, "metal", 0x7f888b)
		_take(c); _stand(G, l, V.w, V.deck)
## Metres to the nearest kerb, negative on the carriageway
func _kerb(x: float, z: float) -> float:
	var best := 1e9
	for s: Dictionary in land.streets:
		for i in range(1, s.pts.size()):
			var a: Array = s.pts[i - 1]; var b: Array = s.pts[i]; var u: float = b[0] - a[0]; var v: float = b[1] - a[1]; var q := u * u + v * v; var t := clampf(((x - a[0]) * u + (z - a[1]) * v) / (q if q else 1.0), 0, 1); best = minf(best, CityMesh.hyp(x - a[0] - u * t, z - a[1] - v * t) - s.w / 2)
	for q: Dictionary in land.heads: best = minf(best, CityMesh.hyp(x - q.x, z - q.z) - q.r)
	return best
func _sidings() -> void:
	for q: Array in land.sidings:
		for i in range(1, q.size()):
			var a: Array = q[i - 1]; var b: Array = q[i]; var c := _chunk(b[0], b[1]); var G := CityMesh.Frame.new((a[0] + b[0]) / 2, KERB + 0.06, (a[1] + b[1]) / 2, atan2(-(b[1] - a[1]), b[0] - a[0]))
			if _kerb(G.x, G.z) >= 1: _rails(c[0], G, CityMesh.hyp(b[0] - a[0], b[1] - a[1]), 0, 0, 0x7d756a)
