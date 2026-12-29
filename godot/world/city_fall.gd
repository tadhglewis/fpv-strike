class_name CityFalls
## How the blocks of Kesten come down.
## Every storey stands on its walls and on columns inside. A heavy blast takes some of them out for good, and once too few are left everything above goes: it drops and leans towards the hole, breaks into slabs and wall panels as it reaches the pile, and leaves a heap with a jagged stump in it.

## Holes smaller than this never touch what carries a building
const HEAVY := 2.4
const POST := 1.7
const BAY := 3.2
const G := 9.81
const KERB := 0.13
const LN := 1024
const PLASTER := [0xe9e2d2, 0xd9c7a8, 0xb9c9c4, 0xd8b5a0, 0xe6e6e2, 0xc9d0b4]
const HELD := 0
const FREE := 1
const SETTLING := 2
const STILL := 3

## Rooms are darker than the street
static func dim(c: int) -> int: return int(((c >> 16) & 255) * 0.55) << 16 | int(((c >> 8) & 255) * 0.55) << 8 | int((c & 255) * 0.55)
static func cell_of(x: float, z: float) -> int:
	var i := floori((x + 1024) / 2 + 0.5); var j := floori((z + 1024) / 2 + 0.5); return -1 if i < 0 or j < 0 or i >= LN or j >= LN else j * LN + i
static func _row(L: float) -> Array:
	var n := maxi(1, floori((L - 5.4) / 5.5 + 0.5) + 1); var o := []
	for i in n: o.append(0.0 if n == 1 else (float(i) / (n - 1) - 0.5) * (L - 5.4))
	return o
## Columns inside a storey, in the plan of the ground floor
static func posts(f: CityMesh.Floors) -> Array:
	if f.posts.size(): return f.posts
	var s := f.shape; var w := s.w; var d := s.d; var r := s.r; var o := []
	for u in _row(w):
		for z in _row(d):
			if CityMesh.hyp(maxf(0, absf(u) - w / 2 + r), maxf(0, absf(z) - d / 2 + r)) <= maxf(r - 1, 0.01): o.append([u, z])
	f.posts = o; return o
## Stacks of storeys that stand on one another, from the ground up
static func chains_of(vols: Array) -> Array:
	var left := range(vols.size()); left.sort_custom(func(a: int, b: int) -> bool: var p: float = vols[a].shape.y; var q: float = vols[b].shape.y; return p < q if p != q else a < b); var out := []
	for i: int in left:
		var f: CityMesh.Floors = vols[i]; var v := f.shape; var on: Variant = null
		if v.y >= 1:
			for c: Array in out:
				var q: CityMesh.Shape = c[-1].shape; var x := v.x - q.x; var z := v.z - q.z; var k := cos(q.yaw); var s := sin(q.yaw)
				if absf(q.y + q.H - v.y) < 0.3 and absf(x * k - z * s) < q.w / 2 and absf(x * s + z * k) < q.d / 2: on = c; break
		if on != null: on.append(f)
		else: out.append([f])
	return out
## What a storey has left to stand on: the share that is gone, how far what remains sits to one side, and the way it would tip
static func footing(f: CityMesh.Floors, k: int) -> Array:
	var s := f.shape; var P := posts(f); var N := s.bays + P.size(); var all := 0.0; var left := 0.0; var x := 0.0; var z := 0.0; var cut := f.cut; var any := cut.size() > 0
	if not s.bare(k):
		for q in s.sides:
			var w = q.L / q.nb / BAY
			for i in q.nb:
				all += w
				if any and cut[k * N + q.b0 + i]: continue
				var t = (i + 0.5) / q.nb; left += w; x += (q.ax + (q.bx - q.ax) * t) * w; z += (q.az + (q.bz - q.az) * t) * w
	for i in P.size():
		all += POST
		if any and cut[k * N + s.bays + i]: continue
		left += POST; x += P[i][0] * POST; z += P[i][1] * POST
	if left > 0: x /= left; z /= left
	var l := CityMesh.hyp(x, z); var c := cos(s.yaw); var e := sin(s.yaw); var u := -x / l if l > 0.05 else 0.0; var v := -z / l if l > 0.05 else 1.0
	return [1 - left / all if all else 0.0, minf(1, l / (minf(s.w, s.d) / 2)), [c * u + e * v, -e * u + c * v]]
## Whether that is too little, with so many storeys on top of it
static func gives(q: Array, above: float) -> bool: return q[0] > 0.12 and q[0] + 0.5 * q[1] >= 0.4 + 0.055 * clampf((above - 14) / 16, 0, 1)
static func size(f: CityMesh.Floors, n: int) -> float: return f.shape.w * f.shape.d * f.shape.fh * n

## One storey, or a few, moving as one until it reaches the pile
class Deck:
	var y: float; var h: float; var x: float; var z: float; var w: float; var d: float; var yaw: float; var low: bool; var out := false; var from := 1 << 30; var to := 0; var px: float; var py: float; var pz: float; var q := Quaternion.IDENTITY; var vx := 0.0; var vy := 0.0; var vz := 0.0; var box: Colliders.Box
	## Where it was a step ago, which is where its pieces are when they come away
	var lp: Vector3; var lq := Quaternion.IDENTITY

## One stack coming down. Its pieces are one mesh; where each of them is goes to the card as a small picture.
class Fall:
	var group := Node3D.new(); var done := false; var t := 0.0; var t0 := 0.0; var r: float; var volume: float; var r1: Rand.Rng; var c: City; var s0: CityMesh.Shell; var parts: Array; var total: bool; var dir: Array; var lit: float
	var F: CityMesh.Frame; var w: float; var d: float; var yk: float; var deck: Array[Deck] = []; var height: float; var grown := 0.0; var s := 0.0; var u := 0.0; var a := 0.0; var o := 0.0; var dust_t := 0.0; var surged := false; var box_t := 0.0; var lean: float; var axis: Vector3; var shift := 0.0; var spread: float
	var node: MeshInstance3D; var heaps: Array = []; var stump: MeshInstance3D; var stump_box: Array = []; var boxes: Array = []; var heaped := false; var old: Array = []; var unlit := Callable(); var before: Array = []; var kids: Array = []; var gone := false
	# Pieces: where they are, how they turn, and what they are doing
	var n := 0; var P: PackedVector3Array; var Q := PackedVector4Array(); var V: PackedVector3Array; var W: PackedVector3Array; var O: PackedVector3Array; var T: PackedVector3Array; var Z := PackedVector4Array(); var S: PackedByteArray; var M: PackedFloat32Array; var E: PackedFloat32Array; var D: PackedInt32Array; var A: PackedInt32Array; var B: PackedInt32Array; var Hh: PackedFloat32Array; var rad: PackedFloat32Array; var wall: PackedByteArray; var loc: PackedVector3Array; var left := 0
	# The heap: height over every metre or so, inside a turned frame
	var nu := 0; var nv := 0; var cell := 1.0; var hu := 0.0; var hv := 0.0; var low: PackedFloat32Array; var top := PackedFloat32Array()
	var px: PackedFloat32Array; var im: Image; var tex: ImageTexture; var mat: ShaderMaterial; var shade: ShaderMaterial; var _soup: CityMesh.Soup; var _list: Array = []; var _jobs: Array = []

	func _init(city: City, shell: CityMesh.Shell, what: Array, all: bool, at: CityMesh.Floors, k: int, way: Array, high: float) -> void:
		c = city; s0 = shell; parts = what; total = all; dir = way; lit = high; var base: CityMesh.Floors = parts[0].f if total else at; var v := base.shape; var q := at.shape
		r1 = Rand.Rng.new(s0.id * 97 + CityMesh.round_(v.x * 7 + v.z * 3) + k); w = v.w; d = v.d; F = CityMesh.Frame.new(v.F.x, 0, v.F.z, v.F.yaw); yk = q.F.y + k * q.fh
		for p in parts: before.append(p.f.n)
		var end: CityMesh.Shape = parts[-1].f.shape; var y1 := end.F.y + end.H; var y0 := KERB if total else yk; height = y1 - y0; volume = 0.0; spread = clampf(2 + height * 0.11, 2.5, 10)
		for p in parts: volume += p.f.shape.w * p.f.shape.d * (p.f.n - p.from) * p.f.shape.fh
		volume *= 0.03; r = CityMesh.hyp(v.w, v.d) / 2 + spread; lean = minf(1, CityFalls.footing(at, k)[1]); axis = Vector3(dir[1], 0, -dir[0])

	# ------------------------------------------------------------ building the pieces, a step at a time

	## All of it, in small bites
	func work() -> Array:
		_soup = CityMesh.Soup.new(); var B2 := CityMesh.Builder.new(_soup); var storeys := 0; var per := 0.0; var jobs := []
		for p in parts:
			var q: CityMesh.Shape = p.f.shape; var L := 0.0; storeys += p.f.n - p.from
			for e in q.sides: L += e.L
			per = maxf(per, L / 4.6 + q.w * q.d / 40 + 4)
		var gs := clampi(ceili(storeys * per / 430), 1, 5)
		for p in parts:
			var runs := _runs(p.f.shape)
			for k in range(p.from, p.f.n, gs): jobs.append(_storey.bind(B2, p.f, k, gs, runs, jobs))
		jobs.append(_gather); jobs.append(_leave); jobs.append(_mound.bind(jobs)); return jobs
	func _runs(q: CityMesh.Shape) -> Array:
		var runs := []; var run := []; var L := 0.0
		for e in q.sides:
			if e.arc:
				run.append([e, 0, 1]); L += e.L
				if L > 4: runs.append(run); run = []; L = 0.0
				continue
			if run.size(): runs.append(run); run = []; L = 0.0
			var m := maxi(1, mini(e.nb, CityMesh.round_(e.L / 4.6)))
			for i in m: runs.append([[e, CityMesh.round_(float(i) * e.nb / m), CityMesh.round_(float(i + 1) * e.nb / m)]])
		if run.size(): runs.append(run)
		return runs
	func _note(from: int, dk: int, thin: Vector3, h: float, is_wall: bool) -> void:
		if _soup.n > from: _list.append([from, _soup.n, dk, thin, h, is_wall])
	func _slab(B2: CityMesh.Builder, q: CityMesh.Shape, dk: int, y: float, at: float, roof: bool) -> void:
		var fr := q.level(at); var ww := q.w * fr.sx - 0.3; var dd := q.d * fr.sz - 0.3; var nx := maxi(1, CityMesh.round_(ww / 4.8)); var nz := maxi(1, CityMesh.round_(dd / 4.8)); var rr := minf(q._num("r", 0), minf(ww / 2, dd / 2)); var fn := "sedum" if q.roof == "green" else ("decking" if q.roof == "deck" else "gravel"); var up := Vector3(0, 1, 0)
		for i in nx:
			for j in nz:
				var x := ((i + 0.5) / nx - 0.5) * ww; var z := ((j + 0.5) / nz - 0.5) * dd
				if rr > 1 and CityMesh.hyp(maxf(0, absf(x) - ww / 2 + rr), maxf(0, absf(z) - dd / 2 + rr)) > rr - 1.5: continue
				var from := _soup.n; B2.box(fr.F, x, y - 0.15, z, ww / nx - 0.04, 0.28, dd / nz - 0.04, CityMesh.fin.concrete, 0xb4b1a8, "t")
				B2.box(fr.F, x, y - 0.15, z, ww / nx - 0.04, 0.28, dd / nz - 0.04, CityMesh.fin[fn] if roof else CityMesh.fin.inner, (0xa98058 if fn == "decking" else 0xb9b6ac) if roof else (0x9a7a58 if q.st.home else 0x8d9192), "fklrb", 40); _note(from, dk, up, 0.15, false)
	## One storey, or a few, cut into wall panels, floor slabs and what stood on the roof
	func _storey(B2: CityMesh.Builder, f: CityMesh.Floors, k: int, gs: int, runs: Array, jobs: Array) -> void:
		var q := f.shape; var K := mini(gs, f.n - k); var y0 := k * q.fh; var y1 := (k + K) * q.fh; var last := k + K >= q.n; var at := clampf((k + K / 2.0) / q.n, 0, 1); var fr := q.level(at); var dk := deck.size(); var wy := q.F.y + y0; var g := Deck.new(); var sd := (s0.seed_ + s0.vols.find(f) * 17) & 255; var homes: bool = q.st.home
		g.y = wy; g.h = y1 - y0; g.x = q.x; g.z = q.z; g.w = q.w * fr.sx; g.d = q.d * fr.sz; g.yaw = fr.F.yaw; g.low = wy < yk - 0.1; g.px = q.x; g.py = wy; g.pz = q.z; g.lp = Vector3(q.x, wy, q.z); deck.append(g); var more := []
		if not q.bare(k):
			for run: Array in runs:
				var whole := false
				for e in run:
					for j in K:
						for i in (1 if e[0].arc else e[2] - e[1]):
							if f.state[(k + j) * q.bays + e[0].b0 + (0 if e[0].arc else e[1] + i)] != 255: whole = true
				if not whole: continue
				var paint := CityFalls.dim(PLASTER[floori(r1.next() * PLASTER.size())]) if homes else 0x85847f; more.append(_panel.bind(B2, f, k, K, run, dk, sd, fr, last, paint))
		var room := CityFalls.dim(PLASTER[floori(r1.next() * PLASTER.size())]); more.append(_inner.bind(B2, f, k, K, gs, dk, fr, last, room)); var i := 0
		for j in more: jobs.insert(i, j); i += 1
	func _panel(B2: CityMesh.Builder, f: CityMesh.Floors, k: int, K: int, run: Array, dk: int, sd: int, fr: CityMesh.Level, last: bool, paint: int) -> void:
		var q := f.shape; var from := _soup.n; var y0 := k * q.fh; var y1 := (k + K) * q.fh; var g0: CityMesh.Edge = run[0][0]; var fin := CityMesh.fin; var grey := CityMesh.colour(0xa9a69e); var ph := CityMesh.colour(paint); var fh := int(q.fh * 100); var up3 := Vector3(0, 1, 0)
		for gi in run.size():
			var e: CityMesh.Edge = run[gi][0]; var a: int = run[gi][1]; var b: int = run[gi][2]; var nb := e.nb; var ta := 0.0 if e.arc else float(a) / nb; var tb := 1.0 if e.arc else float(b) / nb; var xa := e.ax + (e.bx - e.ax) * ta; var xb := e.ax + (e.bx - e.ax) * tb; var za := e.az + (e.bz - e.az) * ta; var zb := e.az + (e.bz - e.az) * tb
			var h0 := q.top(xa) if last and q.slant else y1; var h1 := q.top(xb) if last and q.slant else y1; var p0 := q.p(xa, y0, za); var p1 := q.p(xb, y0, zb); var p2 := q.p(xb, h1, zb); var p3 := q.p(xa, h0, za); var dx := p1.x - p0.x; var dz := p1.z - p0.z; var l := CityMesh.hyp(dx, dz); l = l if l else 1.0; var m := Vector3(-dz / l * 0.24, 0, dx / l * 0.24)
			var i0 := p0 - m; var i1 := p1 - m; var i2 := p2 - m; var i3 := p3 - m; var u0 := e.b0 + ta * nb; var u1 := e.b0 + tb * nb; var bw := int(e.L / nb * 100); var S2 := _soup; var v0 := y0 / q.fh
			S2.quad(p0, p1, p2, p3, u0, v0, u1, v0, u1, h1 / q.fh, u0, h0 / q.fh, q.look_id(k) if K == 1 else q.id, CityMesh.colour(q.look_col(k) if K == 1 else q.col), sd, 0, bw, fh, q.at0, q.at1)
			if not e.arc:
				for j in K: q.rails_in(B2, e, a, b, k + j)
			S2.quad(i1, i0, i3, i2, u1, v0, u0, v0, u0, h0 / q.fh, u1, h1 / q.fh, q.id, ph, sd, CityMesh.LOOSE | CityMesh.PLAIN, bw, fh, q.at0, q.at1); _edge(p3, p2, i2, i3, l, fin.concrete, grey); _edge(i0, i1, p1, p0, l, fin.concrete, grey)
			if gi == 0: _edge(i0, p0, p3, i3, y1 - y0, fin.concrete, grey)
			if gi == run.size() - 1: _edge(p1, i1, i2, p2, y1 - y0, fin.concrete, grey)
			var crown: Variant = q.v.get("crown"); var rim := 0.0
			if last: rim = float(crown) if crown != null else (0.0 if q.roof == "gable" or q.roof == "none" or q.slant else (0.35 if q.roof == "deck" else 0.85))
			if rim:
				var up := up3 * rim; var cr := crown != null and float(crown) != 0.0; var c2 := CityMesh.colour(0xc9c6bd if q.style == "brick" or q.style == "timber" else 0x9ba0a2); var nn := q.n
				if cr: S2.quad(p3, p2, p2 + up, p3 + up, u0, nn, u1, nn, u1, nn + rim / q.fh, u0, nn + rim / q.fh, q.id, CityMesh.colour(q.col), sd, 1, bw, fh, q.at0, q.at1)
				else: S2.quad(p3, p2, p2 + up, p3 + up, 0, 0, l, 0, l, rim, 0, rim, fin.smooth, c2)
				S2.quad(i2, i3, i3 + up, i2 + up, 0, 0, l, 0, l, rim, 0, rim, fin.slats if cr else fin.smooth, CityMesh.colour(0x5d656a) if cr else c2)
				if not cr: S2.quad(p3 + up, p2 + up, i2 + up, i3 + up, 0, 0, l, 0, l, 0.24, 0, 0.24, fin.smooth, c2)
		var cc := fr.F.c; var ss := fr.F.s; _note(from, dk, Vector3(cc * g0.nx + ss * g0.nz, 0, -ss * g0.nx + cc * g0.nz), 0.12, true)
	func _edge(a0: Vector3, a1: Vector3, a2: Vector3, a3: Vector3, L: float, id: int, col: Color) -> void: _soup.quad(a0, a1, a2, a3, 0, 0, L, 0, L, 0.24, 0, 0.24, id, col)
	func _box(B2: CityMesh.Builder, dk: int, thin: Vector3, h: float, is_wall: bool, args: Array) -> void: var from := _soup.n; B2.box.callv(args); _note(from, dk, thin, h, is_wall)
	func _inner(B2: CityMesh.Builder, f: CityMesh.Floors, k: int, K: int, gs: int, dk: int, fr: CityMesh.Level, last: bool, room: int) -> void:
		var q := f.shape; var y0 := k * q.fh; var y1 := (k + K) * q.fh; var fin := CityMesh.fin; var top_ok := q.roof != "gable" and q.roof != "none" and not q.slant; var up := Vector3(0, 1, 0)
		for j in range(1, K + 1):
			if j == K or (gs > 2 and j % 2 == 0): _slab(B2, q, dk, y0 + j * q.fh, clampf(float(k + j) / q.n, 0, 1), last and j == K and top_ok)
		var ww := q.w * fr.sx; var dd := q.d * fr.sz; var ins := minf(5.5, minf(ww, dd) * 0.38); var cw := ww - ins * 2; var cd := dd - ins * 2; var ym := (y0 + y1) / 2; var zz := Vector3(fr.F.s, 0, fr.F.c); var xx := Vector3(fr.F.c, 0, -fr.F.s)
		for e in [-1, 1]: _box(B2, dk, zz, 0.1, true, [fr.F, 0, ym, e * cd / 2, cw, y1 - y0 - 0.3, 0.2, fin.inner, room]); _box(B2, dk, xx, 0.1, true, [fr.F, e * cw / 2, ym, 0, 0.2, y1 - y0 - 0.3, cd, fin.inner, room])
		if not last: return
		var L := q.level(1); var R := CityMesh.Frame.new(L.F.x, q.F.y + q.H, L.F.z, L.F.yaw); var WW := q.w * L.sx; var Dp := q.d * L.sz; var inner := minf(WW, Dp); var S2 := _soup
		if q.roof == "gable":
			var along := q.w >= q.d; var gw := q.w if along else q.d; var gd := q.d if along else q.w; var rise := q.rise; var an := atan2(rise, gd / 2); var H := CityMesh.Frame.new(R.x, R.y, R.z, q.yaw + (0.0 if along else PI / 2)); var S3 := CityMesh.hyp(rise, gd / 2) + 0.35; var m := maxi(1, CityMesh.round_(gw / 4.5)); var tile: int = int(q.v.tile) if q.v.get("tile") != null else 0x9c4a30
			for e in [-1, 1]:
				for i in m: _box(B2, dk, Vector3(H.s * e * sin(an), cos(an), H.c * e * sin(an)), 0.08, false, [H, ((i + 0.5) / m - 0.5) * gw, rise / 2 - sin(an) * 0.175 + 0.06, e * (gd / 4 + cos(an) * 0.175), gw / m, 0.16, S3, fin.tiles, tile, "", 0, 0, e * an, 0, fin.smooth])
				var from := S2.n; var x0: float = e * (gw / 2 - 0.02); var A0 := H.at(x0, 0, e * gd / 2); var C0 := H.at(x0, 0, -e * gd / 2); var T0 := H.at(x0, rise, 0); var id: int = fin.brick if q.style == "brick" else (fin.boards if q.style == "timber" or q.style == "plant" else fin.smooth)
				S2.quad(A0, C0, T0, T0, 0, 0, gd, 0, gd / 2, rise, gd / 2, rise, id, CityMesh.colour(q.col)); S2.quad(C0, A0, T0, T0, 0, 0, gd, 0, gd / 2, rise, gd / 2, rise, fin.inner, CityMesh.colour(0xc9c1b0)); _note(from, dk, Vector3(H.c, 0, -H.s), 0.12, true)
			return
		if q.roof == "none" or q.slant or inner < 9: return
		var big := inner > 20; var bw := minf(11 if big else 5, WW * 0.4); var bd := minf(8.0 if big else 3.4, Dp * 0.4); var bh := 4.2 if big else 2.9; var col := 0x868e92 if big else 0xb9bbb8; var id2: int = fin.metal if big else fin.smooth; var x1 := -WW * 0.08; var X := Vector3(R.c, 0, -R.s); var Z3 := Vector3(R.s, 0, R.c)
		_box(B2, dk, up, 0.1, false, [R, x1, bh - 0.1, 0, bw, 0.2, bd, id2, col])
		for e in [-1, 1]: _box(B2, dk, Z3, 0.1, true, [R, x1, bh / 2 - 0.1, e * (bd / 2 - 0.1), bw, bh - 0.2, 0.2, id2, col]); _box(B2, dk, X, 0.1, true, [R, x1 + e * (bw / 2 - 0.1), bh / 2 - 0.1, 0, 0.2, bh - 0.2, bd - 0.4, id2, col])
		for e in [-1, 1]: _box(B2, dk, up, 0.6, false, [R, WW * 0.25 * e, 0.7, Dp * 0.27 * e, 2.4, 1.4, 1.6, fin.metal, 0xc6cac9])
		if q.roof == "heli": var from := S2.n; var y := maxf(q._num("crown", 0), 4.4) + 1.1; B2.disc(R, 0, y, 0, 9.4, fin.helipad, 0x555b5e, 32); B2.drum(R, 0, y - 0.31, 0, 9.4, 0.6, fin.metal, 0x7b8286, 32); _note(from, dk, up, 0.4, false)
	func _gather() -> void:
		n = _list.size(); left = n; P.resize(n); V.resize(n); W.resize(n); O.resize(n); T.resize(n); Q.resize(n); Z.resize(n); M.resize(n); E.resize(n); Hh.resize(n); rad.resize(n); S.resize(n); D.resize(n); A.resize(n); B.resize(n); wall.resize(n); loc = _soup.pos; var id := PackedVector2Array(); id.resize(_soup.n)
		for i in n:
			var p: Array = _list[i]; var a0: int = p[0]; var b0: int = p[1]; var lo := loc[a0]; var hi := lo
			for k in range(a0 + 1, b0): lo = lo.min(loc[k]); hi = hi.max(loc[k])
			var g := deck[p[2]]; var x := (float(lo.x) + hi.x) / 2; var y := (float(lo.y) + hi.y) / 2; var z := (float(lo.z) + hi.z) / 2; var m := Vector3(x, y, z); var k2 := Vector2(i, 0)
			for k in range(a0, b0): loc[k] -= m; id[k] = k2
			P[i] = m; O[i] = Vector3(x - g.x, y - g.y, z - g.z); Q[i] = Vector4(0, 0, 0, 1); T[i] = p[3]; Hh[i] = p[4]; rad[i] = CityMesh.hyp3(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) / 2; D[i] = p[2]; A[i] = a0; B[i] = b0; wall[i] = 1 if p[5] else 0; g.from = mini(g.from, i); g.to = i + 1
		_list = []
		if c.plain: return
		var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = loc; a[Mesh.ARRAY_NORMAL] = _soup.nor; a[Mesh.ARRAY_TEX_UV] = _soup.uv; a[Mesh.ARRAY_TEX_UV2] = id; a[Mesh.ARRAY_COLOR] = _soup.c; a[Mesh.ARRAY_CUSTOM0] = _soup.f; a[Mesh.ARRAY_CUSTOM1] = _soup.b; a[Mesh.ARRAY_INDEX] = _soup.ix
		var am := ArrayMesh.new(); am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_CUSTOM_R_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT | Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT); am.custom_aabb = AABB(Vector3(F.x - 400, -50, F.z - 400), Vector3(800, 700, 800)); _soup = null
		px.resize(maxi(n, deck.size()) * 16); im = Image.create_from_data(px.size() / 16, 4, false, Image.FORMAT_RGBAF, px.to_byte_array()); tex = ImageTexture.create_from_image(im); mat = c.facade(true); shade = c.facade_shade(true)
		for m in [mat, shade]: m.set_shader_parameter("tPiece", tex)
		node = c.show_part(am, mat, shade, group); write()

	## What is left standing: the storeys below, and walls broken off at all heights
	func _leave() -> void:
		var S2 := CityMesh.Soup.new(); var B2 := CityMesh.Builder.new(S2); var f: CityMesh.Floors = parts[0].f; var k0: int = parts[0].from; var q := f.shape; var sd := s0.seed_ + s0.vols.find(f) * 17; var y := k0 * q.fh; var most := minf(2.7 if total else 1.4, f.n - k0) * q.fh * 0.97; var N := q.bays; var fin := CityMesh.fin; var r := r1
		if k0 > 0:
			q.draw(B2, sd, k0)
			for e in q.sides: var mx = (e.ax + e.bx) / 2; var mz = (e.az + e.bz) / 2; S2.quad(q.p(0, y, 0), q.p(e.ax, y, e.az), q.p(mx, y, mz), q.p(e.bx, y, e.bz), 0, 0, e.ax, e.az, mx, mz, e.bx, e.bz, fin.concrete, CityMesh.colour(0xa29f97))
		# How high the wall still stands at the edge of each bay, with a corner or two left as tall teeth
		var along := PackedFloat64Array(); var where := []; var L := 0.0
		for e in q.sides:
			for i in e.nb:
				along.append(L + e.L * i / e.nb); where.append([e.ax + (e.bx - e.ax) * i / e.nb, e.az + (e.bz - e.az) * i / e.nb])
				if i == e.nb - 1: L += e.L
		var hs := PackedFloat64Array()
		for i in along.size(): var a1 := r.next(); hs.append(q.fh * (0.08 + pow(a1, 1.7) * 0.95) * (0.2 if f.state[k0 * N + i] == 255 or f.state[k0 * N + (i + N - 1) % N] == 255 else 1.0))
		var cc := cos(q.yaw); var sn := sin(q.yaw); var teeth := []
		for i in where.size(): var p: Array = where[i]; teeth.append([-((cc * p[0] + sn * p[1]) * dir[0] + (-sn * p[0] + cc * p[1]) * dir[1]) + r.next() * 4 + (7.0 if absf(absf(p[0]) - q.w / 2) < 1 and absf(absf(p[1]) - q.d / 2) < 1 else 0.0), i])
		teeth.sort_custom(func(x: Array, z: Array) -> bool: return x[0] > z[0] if x[0] != z[0] else x[1] < z[1]); teeth = teeth.slice(0, 1 + floori(r.next() * 2.2))
		for g in teeth:
			var h := q.fh * (1.3 + r.next() * 1.5 if total else 0.7 + r.next() * 0.8); var ww := 2.5 + r.next() * 3.5
			for i in along.size():
				var e := absf(along[i] - along[g[1]]); var dd := minf(e, L - e)
				if dd < ww: hs[i] = maxf(hs[i], h * (1 - pow(dd / ww, 1.6)) * (0.75 + 0.4 * r.next()))
		for e in q.sides:
			for i in e.nb:
				var j = e.b0 + i; var h0 := minf(most, hs[j]); var h1 := minf(most, hs[(j + 1) % N])
				if maxf(h0, h1) < 0.15: continue
				var ta = float(i) / e.nb; var tb = float(i + 1) / e.nb; var bw := int(e.L / e.nb * 100); var fh := int(q.fh * 100); var l = e.L / e.nb; var xa = e.ax + (e.bx - e.ax) * ta; var xb = e.ax + (e.bx - e.ax) * tb; var za = e.az + (e.bz - e.az) * ta; var zb = e.az + (e.bz - e.az) * tb; var a := 0.03; var b := 0.27; var va := k0 + h0 / q.fh; var vb := k0 + h1 / q.fh; var nx = e.nx; var nz = e.nz
				var A0 := q.p(xa - nx * a, y, za - nz * a); var A1 := q.p(xb - nx * a, y, zb - nz * a); var A2 := q.p(xb - nx * a, y + h1, zb - nz * a); var A3 := q.p(xa - nx * a, y + h0, za - nz * a); var B0 := q.p(xa - nx * b, y, za - nz * b); var B1 := q.p(xb - nx * b, y, zb - nz * b); var B3 := q.p(xa - nx * b, y + h0, za - nz * b); var B4 := q.p(xb - nx * b, y + h1, zb - nz * b)
				S2.quad(A0, A1, A2, A3, j, k0, j + 1, k0, j + 1, vb, j, va, q.look_id(k0), CityMesh.colour(q.look_col(k0)), sd & 255, CityMesh.LOOSE, bw, fh, q.at0, q.at1); S2.quad(B1, B0, B3, B4, j + 1, k0, j, k0, j, va, j + 1, vb, q.id, CityMesh.colour(PLASTER[(j * 7 + k0) % PLASTER.size()]), sd & 255, CityMesh.LOOSE | CityMesh.PLAIN, bw, fh, q.at0, q.at1); S2.quad(A3, A2, B4, B3, 0, 0, l, 0, l, 0.24, 0, 0.24, fin.concrete, CityMesh.colour(0xa9a69e))
				for _e in 2: var g = ta + r.next() / e.nb; var h = h0 + (h1 - h0) * (g - ta) * e.nb; var ww := 0.4 + r.next() * 0.9; var rx := (r.next() - 0.5) * 0.9; var rz := (r.next() - 0.5) * 0.9; B2.box(q.F, e.ax + (e.bx - e.ax) * g - nx * 0.15, y + h + ww * 0.42, e.az + (e.bz - e.az) * g - nz * 0.15, 0.035, ww, 0.035, fin.metal, 0x5b3826, "tb", 0, 0, rx, rz)
				var hh := (h0 + h1) / 2
				if hh > 0.5: stump_box.append(q.strip(e, ta, tb, y, y + hh, 0.27))
		kids.append_array(B2.hit)
		if S2.n and not c.plain: stump = c.show_part(S2.build(), c.facade(), c.facade_shade(), group)
		elif S2.n: stump = MeshInstance3D.new(); group.add_child(stump)
		if stump: stump.visible = not total
	## The heap it ends as: a mound of broken slabs that grows while it falls. Its heights and dice come first, and what is drawn of it a bit at a time.
	func _mound(jobs: Array) -> void:
		var e := spread; var EE := e * (1.15 if total else 1.7) + 1; cell = clampf(sqrt((w + EE * 2) * (d + EE * 2) / 1000), 1, 2.4); nu = ceili((w + EE * 2) / cell) + 1; nv = ceili((d + EE * 2) / cell) + 1; hu = (nu - 1) * cell / 2; hv = (nv - 1) * cell / 2; low.resize(nu * nv)
		if not total: top.resize(nu * nv)
		var i := 0
		for j in nv: jobs.insert(i, _heights.bind(j)); i += 1
		jobs.insert(i, _dress.bind(low, KERB, w * d)); i += 1
		if not total: jobs.insert(i, _dress.bind(top, yk, w * d))
	func _heights(j: int) -> void:
		var H := height; var area := w * d; var per := (w + d) * 2; var e := spread; var sd := s0.id & 1023; var cc := F.c; var ss := F.s; var du: float = cc * dir[0] - ss * dir[1]; var dv: float = ss * dir[0] + cc * dir[1]; var bulk := area * H * 0.2; var Hc := clampf(bulk / (area * 0.9 + per * e * 0.35), 0.8, 12); var Ht := clampf(H * 0.06, 0.6, 2.2); var Hg := clampf(H * 0.12, 0.9, 5)
		for i in nu:
			var x := i * cell - hu; var v := j * cell - hv; var qx := absf(x) - w / 2; var qz := absf(v) - d / 2; var DD := CityMesh.hyp(maxf(qx, 0), maxf(qz, 0)) + minf(maxf(qx, qz), 0); var l := CityMesh.hyp(x, v); l = l if l else 1.0; var to := maxf(0, (x * du + v * dv) / l); var lump := 0.66 + 0.68 * Rand.vnoise(x / 4.6 + 50, v / 4.6 + 50, sd); var jag := (r1.next() - 0.5) * 0.75; var k := j * nu + i; var rim := i == 0 or j == 0 or i == nu - 1 or j == nv - 1
			if total:
				var m := 1 - Rand.smooth(-minf(4, minf(w, d) * 0.3), e * (0.6 + 0.55 * to) * (0.75 + 0.5 * Rand.vnoise(x / 6, v / 6, sd + 5)), DD); low[k] = -0.2 if rim else (Hc * m * lump + jag * minf(1, m * 4) - 0.12 if m > 0.004 else -0.2)
			else:
				var m := (1 - Rand.smooth(0, e * (0.35 + 1.3 * to) * (0.75 + 0.5 * Rand.vnoise(x / 6, v / 6, sd + 5)), maxf(0, DD))) * (0.25 + 0.75 * to); low[k] = -0.2 if rim else (Hg * m * lump + jag * minf(1, m * 4) - 0.12 if DD > -cell * 1.5 and m > 0.01 else -0.2)
				top[k] = -0.2 if DD > -0.35 else Ht * lump * (0.5 + 0.9 * Rand.vnoise(x / 3, v / 3, sd + 9)) * (0.65 + 0.35 * to) + jag * 0.5 - 0.1
	func _dress(h: PackedFloat32Array, y: float, room: float) -> void:
		var col: int = parts[0].f.shape.col; var S2 := CityMesh.Soup.new(); var B2 := CityMesh.Builder.new(S2); var r := r1; var on := 0; var fin := CityMesh.fin; var later := []; var from := 0
		for j in nv - 1:
			for i in nu - 1:
				var k := j * nu + i
				if maxf(maxf(h[k], h[k + 1]), maxf(h[k + nu], h[k + nu + 1])) >= 0: on += 1
		for j in range(0, nv - 1, 4): later.append(_sheet.bind(S2, h, j, col))
		var many := clampf(on * cell * cell * 1.1, 30, 700); var q := 0; var pack := []; var kinds := [fin.concrete, fin.brick, fin.smooth, fin.inner]
		while q < many:
			var x := (r.next() - 0.5) * 2 * (hu - 1); var v := (r.next() - 0.5) * 2 * (hv - 1); var g := sample(h, x, v); q += 1
			if g < 0.02 or (g < 0.3 and r.next() < 0.5): continue
			var k := 0.22 + pow(r.next(), 2.4) * 1.5; var z := r.next(); var bw := k * (1 + r.next() * 0.9); var bh := k * (0.25 + r.next() * 0.35); var turn := r.next() * 6.3; var rx := (r.next() - 0.5) * 1.5; var rz := (r.next() - 0.5) * 0.9; var sd := int(30 + r.next() * 50); var kind := 0 if z < 0.5 else (1 if z < 0.62 else (2 if z < 0.8 else 3))
			pack.append([F, x, g + k * 0.08, v, bw, bh, k, kinds[kind], [0xa39f95, 0x9a5a44, col, PLASTER[(q - 1) % 6]][kind], "", sd, turn, rx, rz])
		q = 0
		while q < minf(70, room / 7):
			var x := (r.next() - 0.5) * w; var v := (r.next() - 0.5) * d; var g := sample(h, x, v); q += 1
			if g < 0.4: continue
			var l := 0.8 + r.next() * 1.7; var rx := (r.next() - 0.5) * 2; var rz := (r.next() - 0.5) * 2; pack.append([F, x, g + l * 0.3, v, 0.035, l, 0.035, fin.metal, 0x5b3826, "tb", 0, 0, rx, rz])
		if c.plain: return
		while from < pack.size(): later.append(_strew.bind(B2, pack.slice(from, from + 24))); from += 24
		later.append(_heap.bind(S2, y)); _jobs.append_array(later)
	func _sheet(S2: CityMesh.Soup, h: PackedFloat32Array, j0: int, col: int) -> void:
		var id: int = CityMesh.fin.rubble; var cl := CityMesh.colour(col); var k := cell
		for j in range(j0, mini(j0 + 4, nv - 1)):
			for i in nu - 1:
				var q := j * nu + i
				if maxf(maxf(h[q], h[q + 1]), maxf(h[q + nu], h[q + nu + 1])) < 0: continue
				var x := i * k; var v := j * k; S2.quad(F.at(x - hu, h[q + nu], v + k - hv), F.at(x + k - hu, h[q + nu + 1], v + k - hv), F.at(x + k - hu, h[q + 1], v - hv), F.at(x - hu, h[q], v - hv), x, -v - k, x + k, -v - k, x + k, -v, x, -v, id, cl)
	func _strew(B2: CityMesh.Builder, some: Array) -> void:
		for a2 in some: B2.box.callv(a2)
	func _heap(S2: CityMesh.Soup, y: float) -> void:
		if not S2.n: return
		var m := c.show_part(S2.build(), c.facade(), c.facade_shade(), group); m.position.y = y; m.scale.y = 0.02; m.visible = false; heaps.append([m, y])
		if gone and heaps.size() > 1 and _eaten: m.visible = false
	## What is drawn of the heap may come a moment after it gave way
	func finish_drawing(until: int) -> void:
		while _jobs.size() and Time.get_ticks_usec() < until: _jobs.pop_front().call()
		if _jobs.is_empty(): _show_heaps()
	## Height of the heap at a place in its own frame, once it is all there
	func sample(h: PackedFloat32Array, x: float, v: float) -> float:
		var a1 := (x + hu) / cell; var b1 := (v + hv) / cell; var i := floori(a1); var j := floori(b1)
		if i < 0 or j < 0 or i >= nu - 1 or j >= nv - 1: return -0.2
		var fx := a1 - i; var fy := b1 - j; var k := j * nu + i; return (h[k] * (1 - fx) + h[k + 1] * fx) * (1 - fy) + (h[k + nu] * (1 - fx) + h[k + nu + 1] * fx) * fy
	## What something falling at this place lands on now
	func floor_at(x: float, y: float, z: float) -> float:
		var dx := x - F.x; var dz := z - F.z; var x1 := dx * F.c - dz * F.s; var v := dx * F.s + dz * F.c; var h: float
		if not total and absf(x1) < w / 2 and absf(v) < d / 2 and y > yk - 1.5: h = yk + maxf(0, sample(top, x1, v)) * grown
		else: h = KERB + maxf(0, sample(low, x1, v)) * grown
		var i := floori((x + 1024) / 2 + 0.5); var j := floori((z + 1024) / 2 + 0.5)
		if i < 0 or j < 0 or i >= LN or j >= LN: return h
		var g := c.tops[j * LN + i]; return g if g < y + 0.6 and g > h else h
	func depth(x: float, z: float) -> float: var dx := x - F.x; var dz := z - F.z; return maxf(0, sample(low, dx * F.c - dz * F.s, dx * F.s + dz * F.c))
	func within(p: PackedFloat64Array) -> bool:
		var dx := p[0] - F.x; var dz := p[2] - F.z; var x := absf(dx * F.c - dz * F.s); var v := absf(dx * F.s + dz * F.c); return (x < w / 2 + 0.5 and v < d / 2 + 0.5 and (total or p[1] > yk - 1)) or (p[1] < KERB + 4 and depth(p[0], p[2]) > 0.55)

	# ------------------------------------------------------------ coming down

	## Everything is ready: take the building out of the city and let go
	func start() -> void:
		gone = true
		for f in c.falls.over(self): f.eat(true); f.drop(true)
		for p in parts:
			c.hide_floors(p.f, true)
			for b in p.f.extra: c.grid.remove(b)
			p.f.n = p.from; c.hang(p.f)
		for p in parts: c.walls_of(p.f)
		for b in kids: c.grid.add(b)
		if not total:
			for b in stump_box: c.grid.add(b)
		for q in _cells(0): old.append([q[0], c.tops[q[0]]]); c.tops[q[0]] = KERB if total else yk
		c.group.add_child(group); _solid(true)
	func _cells(more: float) -> Array:
		var R := CityMesh.hyp(w, d) / 2 + more; var out := []; var z := ceilf((F.z - R) / 2) * 2
		while z <= F.z + R:
			var x := ceilf((F.x - R) / 2) * 2
			while x <= F.x + R:
				var x1 := x - F.x; var v := z - F.z; var k := CityFalls.cell_of(x, z)
				if k >= 0 and absf(x1 * F.c - v * F.s) <= w / 2 + 0.6 + more and absf(x1 * F.s + v * F.c) <= d / 2 + 0.6 + more: out.append([k, x, z])
				x += 2
			z += 2
		return out
	## Boxes that go down with the storeys, so a drone cannot fly into them, nor bump into where they were
	func _solid(on: bool) -> void:
		for g in deck:
			if g.box: c.grid.remove(g.box); g.box = null
			if not on or g.out: continue
			var X := g.q * Vector3(cos(g.yaw), 0, -sin(g.yaw)); var Y := g.q * Vector3(0, 1, 0); var Z3 := g.q * Vector3(sin(g.yaw), 0, cos(g.yaw)); var b := Colliders.Box.new()
			b.c = PackedFloat64Array([g.px + Y.x * g.h / 2, g.py + Y.y * g.h / 2, g.pz + Y.z * g.h / 2]); b.h = PackedFloat64Array([g.w / 2, g.h / 2, g.d / 2]); b.m = PackedFloat64Array([X.x, X.y, X.z, Y.x, Y.y, Y.z, Z3.x, Z3.y, Z3.z]); b.r = CityMesh.hyp3(g.w, g.h, g.d) / 2; b.what = "wall"; g.box = b; c.grid.add(b)
	## mute: seen again in a replay, whose tape has the dust already
	func step(dt: float, mute := false) -> void:
		if done: return
		var rest := minf(dt, 0.1)
		while rest > 1e-6: var h := minf(rest, 1.0 / 60); _tick(h, mute); rest -= h
		write()
	func _tick(h: float, mute: bool) -> void:
		t += h; var r := r1; var hold := 0.18; var out := 0.0; var mass := 0.0; var pi := P; var qi := Q; var vi := V; var wi := W; var si := S
		if t > hold: # The storeys above drop as one, leaning further the longer they fall
			var live := false
			for g in deck: live = live or not g.out
			if live: u += G * 0.8 * minf(1, 0.15 + (t - hold) * 1.4) * h; s += u * h; var k := G / (height * 0.7 + 12); o += ((0.03 if total else 0.07) + 0.12 * lean + a) * k * h; a = minf(0.34 if total else 0.85, a + o * h); shift += (0.5 if total else 1.4) * u * 0.08 * h
			var ground := KERB + grown * 2 if total else yk + 0.2; var front := maxf(ground, yk - 0.55 * s) if total else yk; var tall := maxf(1, height - (yk - KERB if total else 0.0)); var turn := (Rand.hash2(s0.id, 3) - 0.5) * 0.3
			for g in deck:
				var m := g.w * g.d * g.h; mass += m
				if g.out: out += m; continue
				if g.low:
					if front < g.y + g.h * 0.55 and s > 0.8: _release(g, mute)
					continue
				var up := g.y - yk; var f := a * (0.55 + 0.45 * minf(1, up / tall)); var x := g.px; var y := g.py; var z := g.pz; var sway := sin(f) * up + shift; g.lp = Vector3(x, y, z); g.lq = g.q; g.px = g.x + dir[0] * sway; g.py = yk + cos(f) * up - s; g.pz = g.z + dir[1] * sway; g.q = Quaternion(axis, f) * Quaternion(Vector3.UP, turn * f); g.vx = (g.px - x) / h; g.vy = (g.py - y) / h; g.vz = (g.pz - z) / h
				var land := front
				if not total:
					var du := g.px - F.x; var dv := g.pz - F.z
					if absf(du * dir[0] + dv * dir[1]) > (w + d) / 4: land = KERB
				if g.py < land + g.h * 0.12: _release(g, mute)
			if mass: grown += (out / mass - grown) * minf(1, h * 2.6)
			if out == mass and grown > 0.985: grown = 1
			# Panels shaken off on the way down
			if live and u > 3:
				for _i in 2:
					var p := floori(r.next() * n)
					if si[p] == HELD and wall[p] and not deck[D[p]].low and r.next() < 0.5: var g := deck[D[p]]; _let(p, 0.5, g.lp, g.lq)
			if not mute: _dust(h, front, live)
		var ease := 1 - exp(-11 * h); var slow := exp(-5 * h); var drag := 1 - 0.12 * h; var tops := c.tops
		for i in n:
			var st := si[i]
			if st == STILL or st == HELD: continue
			var p := pi[i]; var v := vi[i]
			if st == FREE:
				v.y -= G * h; var x := p.x + v.x * h; var z := p.z + v.z * h; v.x *= drag; v.z *= drag; p.y += v.y * h; var ci := floori((x + 1024) / 2 + 0.5); var cj := floori((z + 1024) / 2 + 0.5)
				if ci >= 0 and cj >= 0 and ci < LN and cj < LN and tops[cj * LN + ci] > p.y + 1.2: v.x *= -0.25; v.z *= -0.25
				else: p.x = x; p.z = z
				var W1 := wi[i]; var ww := W1.length(); var q4 := qi[i]; var q := Quaternion(q4.x, q4.y, q4.z, q4.w)
				if ww > 1e-3: q = (Quaternion(W1 / ww, ww * h) * q).normalized(); qi[i] = Vector4(q.x, q.y, q.z, q.w)
				var e := q * T[i]; var flat := minf(1, absf(e.y)); var reach := Hh[i] * flat + rad[i] * 0.55 * sqrt(1 - flat * flat); pi[i] = p; vi[i] = v
				var y := floor_at(p.x, p.y, p.z)
				if p.y - reach > y and t < 30: continue
				# Down: it slaps flat on the slope, or stays stuck in the heap at an angle
				var steep := wall[i] and r.next() < 0.16; var tilt: float
				if steep: tilt = 0.6 + r.next() * 0.6
				else: tilt = r.next(); tilt = tilt * r.next() * 0.6
				var way := r.next() * 6.283; var sg := -1.0 if e.y < 0 else 1.0; var g2 := Vector3(sin(way) * sin(tilt), cos(tilt), cos(way) * sin(tilt)); var z4 := Quaternion((e * sg).normalized(), g2.normalized()) * q; Z[i] = Vector4(z4.x, z4.y, z4.z, z4.w); M[i] = 0; E[i] = Hh[i] * 0.8 + sin(tilt) * rad[i] * (0.3 if steep else 0.18) + r.next() * 0.12; si[i] = SETTLING; v.x *= 0.35; v.z *= 0.35
				if v.y < -7 and not mute and r.next() < 0.12: var ax := (r.next() - 0.5) * 8; var ay := 1 + r.next() * 2; var az := (r.next() - 0.5) * 8; c.on_cloud.call(PackedFloat64Array([p.x, y + 0.4, p.z]), PackedFloat64Array([ax, ay, az]), 1.3)
				v.y = 0; vi[i] = v; continue
			M[i] += h; var m := M[i]; v.x *= slow; v.z *= slow; p.x += v.x * h; p.z += v.z * h
			if i % 5 < 3 or m < 0.6: var y := floor_at(p.x, p.y + 1.5, p.z) + E[i]; p.y += (y - p.y) * ease
			var q5 := qi[i]; var z5 := Z[i]; var q6 := Quaternion(q5.x, q5.y, q5.z, q5.w).slerp(Quaternion(z5.x, z5.y, z5.z, z5.w), ease); qi[i] = Vector4(q6.x, q6.y, q6.z, q6.w); pi[i] = p; vi[i] = v
			if m > 0.8 and grown == 1: si[i] = STILL; left -= 1; _put(i)
		box_t += h
		if box_t > 0.12:
			box_t = 0
			if not mute:
				var up := false
				for g in deck: up = up or not g.out
				_solid(up)
				if grown > 0.8: _pile()
		if stump and not stump.visible and (grown > 0.16 or s > 6):
			stump.visible = true
			if not mute:
				for b in stump_box: c.grid.add(b)
		if not mute and not unlit.is_valid() and grown > 0.35: unlit = c.relight(F.x, F.z, CityMesh.hyp(w, d) / 2 + 4, lit)
		if grown == 1 and t > 1 and left == 0: _finish(mute)
	## A storey reaches the pile and goes to pieces
	func _release(g: Deck, mute: bool) -> void:
		g.out = true; var r := r1
		for i in range(g.from, g.to):
			if S[i] == HELD: _let(i, 1, g.lp, g.lq)
		if mute: return
		var cc := cos(g.yaw); var ss := sin(g.yaw); var y := maxf(g.py, KERB) + 1; var k := 0; var many := clampf((g.w + g.d) / 9, 2, 8)
		while k < many:
			k += 1; var e := floori(r.next() * 4); var q := r.next() - 0.5; var x1 := q * g.w if e < 2 else (e - 2.5) * g.w; var v := (e - 0.5) * g.d if e < 2 else q * g.d; var x := cc * x1 + ss * v; var z := -ss * x1 + cc * v; var l := CityMesh.hyp(x, z); l = l if l else 1.0; var p := 5 + r.next() * 9
			var mt := "concrete" if r.next() < 0.7 else "brick"; var vy := 1 + r.next() * 5; var s1 := 0.3 + r.next() * 0.9; var s2 := 0.18 + r.next() * 0.3; var s3 := 0.25 + r.next() * 0.6; c.throw_piece.call(mt, PackedFloat64Array([g.px + x, y, g.pz + z]), PackedFloat64Array([x / l * p, vy, z / l * p]), PackedFloat64Array([s1, s2, s3]))
	## One piece comes away. push: how hard the air and rubble under it throw it out. p, q: where its storey was when the piece last moved.
	func _let(i: int, push: float, p: Vector3, q: Quaternion) -> void:
		var r := r1; var g := deck[D[i]]; var at := p + q * O[i]; P[i] = at; Q[i] = Vector4(q.x, q.y, q.z, q.w); var x := at.x - g.px; var z := at.z - g.pz; var l := CityMesh.hyp(x, z); l = l if l else 1.0; var k := push
		if wall[i]: var a1 := r.next(); k *= 1 + a1 * r.next() * 7
		else: k *= r.next() * 1.5
		S[i] = FREE; V[i] = Vector3(g.vx * 0.6 + x / l * k, g.vy * (0.95 if push < 1 else 0.4) + r.next() * 1.5, g.vz * 0.6 + z / l * k); var ww := 0.6 + r.next() * 2.4 if wall[i] else r.next() * 0.9; var a2 := (r.next() - 0.5) * 2 * ww; var b2 := (r.next() - 0.5) * 2 * ww; W[i] = Vector3(a2, b2, (r.next() - 0.5) * 2 * ww)
	func _side(o1: float) -> Array:
		var e := floori(r1.next() * 4); var q := r1.next() - 0.5; var x := q * w if e < 2 else (e - 2.5) * (w + o1); var v := (e - 0.5) * (d + o1) if e < 2 else q * d; var a1 := q * 0.7 if e < 2 else (e - 2.5) * 2; var b1 := (e - 0.5) * 2 if e < 2 else q * 0.7; return [F.x + F.c * x + F.s * v, F.z - F.s * x + F.c * v, F.c * a1 + F.s * b1, -F.s * a1 + F.c * b1]
	func _cloud(x: float, y: float, z: float, vx: float, vy: float, vz: float, k: float) -> void: c.on_cloud.call(PackedFloat64Array([x, y, z]), PackedFloat64Array([vx, vy, vz]), k)
	## Dust squeezed out where it breaks, a wave of it along the ground, and what hangs about afterwards
	func _dust(h: float, front: float, live: bool) -> void:
		var r := r1; var big := clampf((w + d) / 28 * sqrt(maxf(1, height / 45)), 0.6, 3); var tall := minf(1, height / 12)
		if live:
			dust_t += h * 70 * big * tall
			while dust_t > 1: var q := _side(0.6); var v := 5 + r.next() * 9; var y := front + r.next() * 3; var vy := 0.5 + r.next() * 4; _cloud(q[0], y, q[1], q[2] * v, vy, q[3] * v, (1.9 + r.next() * 1.7) * sqrt(big) * (0.6 + 0.4 * tall)); dust_t -= 1
		if not surged and grown > (0.2 if total else 0.45):
			surged = true; var i := 0
			while i < 85 * big * tall + 6: i += 1; var q := _side(2); var v := (8 + r.next() * 13) * (0.5 + 0.5 * tall); var y := KERB + 0.8 + r.next() * 1.5; var vy := 0.3 + r.next() * 2.4; _cloud(q[0], y, q[1], q[2] * v, vy, q[3] * v, (2.1 + r.next() * 2.1) * (0.55 + 0.45 * tall))
			i = 0
			while i < 34 * big * tall + 3: i += 1; var q := _side(-r.next() * w * 0.8); var y := KERB + 2 + r.next() * 4; var vx := (r.next() - 0.5) * 5; var vy := 2 + r.next() * 5 * tall; var vz := (r.next() - 0.5) * 5; _cloud(q[0], y, q[1], vx, vy, vz, 2 + r.next() * 1.5 * big)
	var _eaten := false; var _cut := {}
	## The stump this left behind goes down with a later fall, and what lay on it
	func eat(on: bool) -> void:
		if _eaten == on: return
		_eaten = on; _cut = {}
		if stump: stump.visible = not on
		if heaps.size() > 1: heaps[1][0].visible = not on
		if on:
			for i in n:
				var p := where(i)
				if p.y > yk - 1 and _over(p.x, p.z): _cut[i] = true
		write(true)
	func where(i: int) -> Vector3:
		if S[i] != HELD: return P[i]
		var g := deck[D[i]]; return Vector3(g.px, g.py, g.pz) + g.q * O[i]
	func _over(x: float, z: float) -> bool: x -= F.x; z -= F.z; return absf(x * F.c - z * F.s) < w / 2 + 1.5 and absf(x * F.s + z * F.c) < d / 2 + 1.5
	func drop(on: bool) -> void:
		for b in kids + stump_box + boxes:
			if b.c[1] > yk - 1 or b in kids:
				if on: c.grid.remove(b)
				else: c.grid.add(b)
	func _put(i: int) -> void:
		if px.is_empty(): return
		var k := i * 4; var wd := px.size() / 4; var q := Q[i]
		if S[i] == HELD: px[k] = O[i].x; px[k + 1] = O[i].y; px[k + 2] = O[i].z; px[k + 3] = D[i]
		else: var p := P[i]; px[k] = p.x; px[k + 1] = p.y; px[k + 2] = p.z; px[k + 3] = -1; px[wd + k] = q.x; px[wd + k + 1] = q.y; px[wd + k + 2] = q.z; px[wd + k + 3] = q.w
		if _cut.has(i): px[k + 3] = -2
	## Tell the card where everything is now
	func write(all := false) -> void:
		if px.is_empty(): return
		var wd := px.size() / 4
		for i in n:
			var st := S[i]
			if (st == STILL or st == HELD) and not all and t > 0: continue
			_put(i)
		for i in deck.size(): var g := deck[i]; var k := wd * 2 + i * 4; px[k] = g.px; px[k + 1] = g.py; px[k + 2] = g.pz; k += wd; px[k] = g.q.x; px[k + 1] = g.q.y; px[k + 2] = g.q.z; px[k + 3] = g.q.w
		im.set_data(wd / 4, 4, false, Image.FORMAT_RGBAF, px.to_byte_array()); tex.update(im); _show_heaps()
	func _show_heaps() -> void:
		for i in heaps.size(): var m: Node3D = heaps[i][0]; m.visible = grown > 0.02 and not (i == 1 and _eaten); m.scale.y = maxf(0.02, grown)
	## The heap stops drones and vehicles as soon as it is nearly there
	func _pile() -> void:
		if heaped: return
		heaped = true; var k := maxi(1, CityMesh.round_(2.6 / cell)); var both := [[low, KERB]]
		if not total: both.append([top, yk])
		for q in both:
			var h: PackedFloat32Array = q[0]; var G2 := CityMesh.Frame.new(F.x, q[1], F.z, F.yaw)
			for j in range(0, nv - 1, k):
				for i in range(0, nu - 1, k):
					var i1 := mini(nu - 1, i + k); var j1 := mini(nv - 1, j + k); var e := 0.0; var m := 0
					for b in range(j, j1 + 1):
						for a1 in range(i, i1 + 1): e += maxf(0, h[b * nu + a1]); m += 1
					e /= m
					if e >= 0.3: boxes.append(CityMesh.box_at(G2, (i + i1) / 2.0 * cell - hu, e / 2, (j + j1) / 2.0 * cell - hv, (i1 - i) * cell, e, (j1 - j) * cell, "rubble"))
		for b in boxes: c.grid.add(b)
	func _finish(mute: bool) -> void:
		done = true; write()
		if mute: return
		_solid(false); _pile(); var more := []
		# Slabs that stick up out of the heap are as solid as they look
		for i in n:
			var q4 := Q[i]; var q := Quaternion(q4.x, q4.y, q4.z, q4.w); var p := P[i]; var e := q * T[i]; var up := sqrt(1 - minf(1, e.y * e.y)) * rad[i] * 0.7 + Hh[i]
			if p.y + up < floor_at(p.x, p.y, p.z) + 0.8: continue
			var nn := T[i]; var sd := Vector3(1, 0, 0) if absf(nn.y) > 0.9 else Vector3(-nn.z, 0, nn.x).normalized(); var ax := Basis(sd, nn, nn.cross(sd)); var lo := Vector3.ONE * 1e9; var hi := -lo
			for v in range(A[i], B[i]): var k := loc[v] * ax; lo = lo.min(k); hi = hi.max(k)
			var mid := q * (ax * ((lo + hi) / 2)); var b := Colliders.Box.new(); var h := (hi - lo) / 2; var m := Basis(q) * ax; b.c = PackedFloat64Array([p.x + mid.x, p.y + mid.y, p.z + mid.z]); b.h = PackedFloat64Array([h.x, h.y, h.z]); b.m = PackedFloat64Array([m.x.x, m.x.y, m.x.z, m.y.x, m.y.y, m.y.z, m.z.x, m.z.y, m.z.z]); b.r = h.length(); b.what = "rubble"; more.append(b)
		for b in more: c.grid.add(b)
		boxes.append_array(more); var own := {}
		for q in old: own[q[0]] = true
		for q in _cells(spread):
			var k: int = q[0]; var h := floor_at(q[1], 0.0 if total else yk + 3, q[2])
			if not own.has(k):
				if c.tops[k] >= h: continue
				old.append([k, c.tops[k]]); c.tops[k] = maxf(c.tops[k], h)
			else: c.tops[k] = maxf(0, h)

	# ------------------------------------------------------------ going back

	## As if it had never fallen. The latest fall has to go first.
	func undo() -> void:
		for f in c.falls.over(self): f.eat(false); f.drop(false)
		_solid(false)
		for b in boxes + kids + stump_box: c.grid.remove(b)
		if unlit.is_valid(): unlit.call()
		old.reverse()
		for q in old: c.tops[q[0]] = q[1]
		for i in parts.size():
			var f: CityMesh.Floors = parts[i].f; c.hide_floors(f, false); f.n = before[i]
			for b in f.extra: c.grid.add(b)
			c.hang(f)
		dispose()
	func dispose() -> void:
		_jobs = []
		if is_instance_valid(group): group.queue_free()
	## For replays: stands again, colliders apart
	func show_(on: bool) -> void:
		for f in c.falls.over(self): f.eat(on)
		group.visible = on
		for i in parts.size(): c.hide_floors(parts[i].f, on); parts[i].f.n = parts[i].from if on else before[i]
	## Note everything, to come back to after a replay
	func keep() -> Callable:
		var was := [P.duplicate(), Q.duplicate(), V.duplicate(), W.duplicate(), Z.duplicate(), S.duplicate(), M.duplicate(), E.duplicate()]; var ds := deck.map(func(g: Deck) -> Array: return [g.out, g.px, g.py, g.pz, g.q, g.vx, g.vy, g.vz, g.lp, g.lq]); var n1 := [t, s, u, a, o, grown, shift, surged, dust_t, done, r1, left]; var st := stump.visible if stump else false
		return func() -> void:
			P = was[0]; Q = was[1]; V = was[2]; W = was[3]; Z = was[4]; S = was[5]; M = was[6]; E = was[7]
			for i in ds.size(): var g := deck[i]; var q: Array = ds[i]; g.out = q[0]; g.px = q[1]; g.py = q[2]; g.pz = q[3]; g.q = q[4]; g.vx = q[5]; g.vy = q[6]; g.vz = q[7]; g.lp = q[8]; g.lq = q[9]
			t = n1[0]; s = n1[1]; u = n1[2]; a = n1[3]; o = n1[4]; grown = n1[5]; shift = n1[6]; surged = n1[7]; dust_t = n1[8]; done = n1[9]; r1 = n1[10]; left = n1[11]
			if stump: stump.visible = st
			write(true)
	## Back to the moment it gave way, for a replay
	func rewind() -> void:
		t = 0; s = 0; u = 0; a = 0; o = 0; grown = 0; shift = 0; done = false; surged = true; left = n; r1 = Rand.Rng.new(s0.id); S.fill(0); M.fill(0)
		for g in deck: g.out = false; g.px = g.x; g.py = g.y; g.pz = g.z; g.q = Quaternion.IDENTITY; g.lp = Vector3(g.x, g.y, g.z); g.lq = g.q; g.vx = 0; g.vy = 0; g.vz = 0
		if stump: stump.visible = not total
		write(true)
	## Boxes it had while it stood, for cameras that must not go through it
	func standing() -> Array: return deck.map(func(g: Deck) -> Colliders.Box: return CityMesh.box_at(CityMesh.Frame.new(g.x, g.y, g.z, g.yaw), 0, g.h / 2, 0, g.w, g.h, g.d))

# ------------------------------------------------------------ watches what every blast does to the frames of buildings, and runs the ones that are falling

var now := 0.0; var live: Array = []; var all: Array = []; var reach := 0.0; var c: City
## Thousandths of a second a frame may spend on getting a fall ready; below 0 it is all done at once
var budget := 5.0
var _queue: Array = []; var _stacks := {}; var _busy := {}; var _notes: Array = []; var _told := {}; var _back := {}
var busy: bool:
	get: return _queue.size() + live.size() > 0
func _init(city: City) -> void: c = city
func over(f: Fall) -> Array: return all.filter(func(q: Fall) -> bool: return q != f and not q.total and q.t0 < f.t0 and f.parts.any(func(p: Dictionary) -> bool: return p.f == q.parts[0].f))
func _chains(s: CityMesh.Shell) -> Array:
	if not _stacks.has(s): _stacks[s] = chains_of(s.vols)
	return _stacks[s]
## Share of a building that still stands
func standing(s: CityMesh.Shell) -> float:
	var whole := 0.0; var left := 0.0
	for f in s.vols: whole += size(f, f.shape.n); left += size(f, f.n)
	return left / whole if whole else 0.0

## A bomb goes through the roof and a few floors, or through a wall, before it bursts. Where it does its work in this building:
func inside(s: CityMesh.Shell, p: PackedFloat64Array, R: float) -> PackedFloat64Array:
	reach = R
	if R < 5 or s.made: return p
	for f in s.vols:
		var v: CityMesh.Shape = f.shape; var F := v.F; var x := p[0] - F.x; var z := p[2] - F.z; var cc := cos(v.yaw); var q := sin(v.yaw); var rise := v._num("rise", 0); var top: float = F.y + f.n * v.fh + (v.rise if v.roof == "gable" else 0.0) + v.slant
		if not f.n or absf(x * cc - z * q) > v.w / 2 + 0.8 or absf(x * q + z * cc) > v.d / 2 + 0.8 or p[1] > top + 6 or p[1] < F.y: continue
		if p[1] < top - 4 - v.slant - rise:
			var u := x * cc - z * q; var w := x * q + z * cc; var a := v.w / 2 - absf(u); var b := v.d / 2 - absf(w); var m := minf(R * 0.6, minf(v.w, v.d) / 2) - minf(a, b)
			if minf(a, b) > 1.5: return p
			reach = R * 1.5; var du := -signf(u) * m if a < b else 0.0; var dw := 0.0 if a < b else -signf(w) * m; return PackedFloat64Array([p[0] + du * cc + dw * q, maxf(KERB + 2, p[1] - 2), p[2] - du * q + dw * cc])
		var on := false
		for g in s.vols:
			if g != f and g.n and absf(g.shape.y - v.y - v.H) < 0.3 and CityMesh.hyp3(g.at[0] - f.at[0], g.at[1] - f.at[1], g.at[2] - f.at[2]) < f.R + g.R and CityMesh.hyp(g.shape.x - v.x, g.shape.z - v.z) < 6: on = true
		if on: continue
		reach = clampf(minf(v.w, v.d) * 0.62, R * 1.5, R * 2); return PackedFloat64Array([p[0], maxf(KERB + minf(3, R * 0.4), minf(p[1], top) - minf(R * 2.8, 0.62 * (top - KERB))), p[2]])
	return p
## Take away what a blast breaks of the frame, and bring down whatever that no longer carries
func strike(s: CityMesh.Shell, p: PackedFloat64Array, R: float, deep := false) -> void:
	if R < HEAVY or s.made: return
	var E := R * (1.02 if deep else 0.82) # shut in, it does more
	for chain: Array in _chains(s):
		var hurt := false
		for f: CityMesh.Floors in chain:
			var q := f.shape
			if not f.n or CityMesh.hyp(f.at[0] - p[0], f.at[2] - p[2]) > CityMesh.hyp(q.w, q.d) / 2 + E: continue
			var y := p[1] - q.F.y; var k0 := maxi(0, floori((y - E) / q.fh)); var k1 := mini(f.n - 1, floori((y + E) / q.fh)); var P := posts(f); var N := q.bays + P.size()
			if k1 < k0: continue
			if f.cut.is_empty(): f.cut.resize(N * q.n)
			for k in range(k0, k1 + 1):
				var fr := q.level(clampf((k + 0.5) / q.n, 0, 1)); var dy := maxf(0, absf(y - (k + 0.5) * q.fh) - q.fh / 2)
				if not q.bare(k):
					for S in q.sides:
						for i in S.nb:
							var o = k * N + S.b0 + i
							if f.cut[o]: continue
							var e := q.cell(S.b0 + i, k); var dx := p[0] - e.x; var dz := p[2] - e.z; var along := maxf(0, absf(dx * e.nz - dz * e.nx) - S.L / S.nb / 2)
							if CityMesh.hyp3(along, dy, dx * e.nx + dz * e.nz) < E: f.cut[o] = 1; hurt = true
				for i in P.size():
					var o := k * N + q.bays + i
					if f.cut[o]: continue
					var w := fr.F.exact(P[i][0] * fr.sx, 0, P[i][1] * fr.sz)
					if CityMesh.hyp3(w[0] - p[0], w[2] - p[2], dy) < E: f.cut[o] = 1; hurt = true
		if not hurt or chain.any(func(f: CityMesh.Floors) -> bool: return _busy.has(f)): continue
		var left := 0
		for f in chain: left += f.n
		var fell := false
		for f: CityMesh.Floors in chain:
			for k in f.n:
				left -= 1
				if f.cut.is_empty(): continue
				var q := footing(f, k)
				if gives(q, left): _topple(s, chain, f, k, q[2], p); fell = true; break
			if fell: break
func _topple(s: CityMesh.Shell, chain: Array, f: CityMesh.Floors, k: int, to: Array, p: PackedFloat64Array) -> void:
	var up := chain.filter(func(g: CityMesh.Floors) -> bool: return g.n > 0); var last: CityMesh.Floors = up[-1]; var q := f.shape; var y := q.F.y + k * q.fh - KERB; var high := last.shape.F.y + last.n * last.shape.fh - KERB - y; var total := y < 7 or high > y * 1.1; var parts := []
	if total:
		for g in up: parts.append({"f": g, "from": 0})
	else:
		for g in chain.slice(chain.find(f)):
			if g.n: parts.append({"f": g, "from": k if g == f else 0})
	# It leans towards the hole, but not into a neighbour if there is a side with room
	var cc := cos(q.yaw); var n := sin(q.yaw); var best: Array = []
	for w in [[cc, -n, q.w], [-cc, n, q.w], [n, cc, q.d], [-n, -cc, q.d]]:
		var at := cell_of(q.x + w[0] * (w[2] / 2 + 5), q.z + w[1] * (w[2] / 2 + 5)); var room := at < 0 or c.tops[at] < maxf(6, (y + high) * 0.5); var e: float = w[0] * to[0] + w[1] * to[1] - (0 if room else 3)
		if best.is_empty() or e > best[2]: best = [w[0], w[1], e]
	var a := (Rand.hash2(s.id, k) - 0.5) * 0.5; var dir := [best[0] * cos(a) + best[1] * sin(a), best[1] * cos(a) - best[0] * sin(a)]
	for g in parts: _busy[g.f] = true
	var fall := Fall.new(c, s, parts, total, f, k, dir, high + y); _queue.append({"fall": fall, "work": fall.work(), "ready": false, "gone": false, "t": 0.12 + CityMesh.hyp(q.x - p[0], q.z - p[2]) * 0.02 + _queue.size() * 0.22}); s.hit = true
## Note what a stack of storeys looked like before and after, so a replay can go back
func note(s: CityMesh.Shell, f: CityMesh.Floors, state: PackedByteArray, soot: PackedByteArray) -> void:
	_notes.append({"t": now, "s": s, "f": f, "was": [state, soot], "now": [f.state.duplicate(), f.soot.duplicate()]})
	if _notes.size() > 900: _notes = _notes.slice(100)

func step(dt: float) -> void:
	if _back.size(): return
	now += dt; var raw: Variant = null; var next: Variant = null; var until := Time.get_ticks_usec() + int(budget * 1000) if budget >= 0 else 1 << 62
	for q in _queue:
		q.t -= dt
		if raw == null and not q.ready: raw = q
		if next == null and q.ready and q.t <= 0: next = q
	if next != null:
		if not next.gone: next.gone = true; _go(next.fall)
		else: _queue.erase(next); _tear(next.fall)
	elif raw != null: # a few milliseconds of the work each frame, so a big one does not make the picture stutter
		while true:
			raw.work.pop_front().call(); raw.ready = raw.work.is_empty()
			if raw.ready or Time.get_ticks_usec() >= until: break
	else:
		for f: Fall in all:
			if f._jobs.size(): f.finish_drawing(until); break
	for f in live: f.step(dt)
	if live.any(func(f: Fall) -> bool: return f.done):
		for f in live:
			if f.done:
				for p in f.parts: _busy.erase(p.f)
		live = live.filter(func(f: Fall) -> bool: return not f.done)
func _go(f: Fall) -> void:
	f.t0 = now; f.start(); live.append(f); all.append(f); _notes.append({"t": now, "fall": f}); var s := f.s0; var up := standing(s); var first := not _told.has(s) and up < 0.55
	if first: _told[s] = true
	if up < 0.75: s.lost = true
	var v: CityMesh.Shape = f.parts[0].f.shape; c.on_fall.call(PackedFloat64Array([v.x, KERB, v.z]), f.volume, f.r, f.within, first, 1.3 + sqrt(maxf(0, 0.0 if f.total else v.y + f.parts[0].from * v.fh) / 5))
## Rooms next door are laid open where the fallen part was joined on
func _tear(fall: Fall) -> void:
	var r := Rand.Rng.new(fall.s0.id + 5); var dirty := {fall.s0: true}
	for s: CityMesh.Shell in c.shells:
		if s.made or CityMesh.hyp(s.x - fall.s0.x, s.z - fall.s0.z) > s.r + fall.s0.r + 2: continue
		for g: CityMesh.Floors in s.vols:
			if not g.n or _busy.has(g): continue
			var q := g.shape; var was := []
			for part in fall.parts:
				var v: CityMesh.Shape = part.f.shape; var F := v.F
				if CityMesh.hyp(v.x - q.x, v.z - q.z) > (CityMesh.hyp(v.w, v.d) + CityMesh.hyp(q.w, q.d)) / 2 + 1: continue
				var cc := cos(v.yaw); var n := sin(v.yaw); var y0: float = F.y + part.from * v.fh; var y1 := F.y + v.H
				for i in q.bays:
					var e := q.cell(i, 0); var x := e.x + e.nx * 0.8 - F.x; var z := e.z + e.nz * 0.8 - F.z
					if absf(x * cc - z * n) > v.w / 2 or absf(x * n + z * cc) > v.d / 2: continue
					for k in g.n:
						var y := q.F.y + (k + 0.5) * q.fh; var o := k * q.bays + i
						if y < y0 + 1 or y > y1 or g.state[o] == 255: continue
						if was.is_empty(): was = [g.state.duplicate(), g.soot.duplicate()]
						g.state[o] = 255 if r.next() < 0.8 else 128; g.soot[o] = int(maxf(g.soot[o], 20 + r.next() * 50)); g.open[k] = true
			if was.size(): s.hit = true; dirty[s] = true; c.walls_of(g); c.upload(g); note(s, g, was[0], was[1])
	for s in dirty: c.guts(s)

## Everything as it was when the mission began. The city puts the damage map and colliders right afterwards.
func reset() -> void:
	present()
	for q in _queue:
		if not q.gone: q.fall.dispose()
	_queue = []; all.reverse()
	for f in all.duplicate(): f.undo()
	for l in _stacks.values():
		for q in l:
			for f in q: f.n = f.shape.n; f.cut = PackedByteArray()
	all = []; live = []; _notes = []; _stacks = {}; _busy = {}; _told = {}; now = 0

# ------------------------------------------------------------ replays

func _wear(n: Dictionary, d: Array, dirty: Dictionary) -> void:
	var f: CityMesh.Floors = n.f; f.state = d[0].duplicate(); f.soot = d[1].duplicate(); var N := f.shape.bays; f.open = {}
	for k in f.open0: f.open[k] = true
	for k in f.shape.n:
		for i in N:
			if d[0][k * N + i]: f.open[k] = true; break
	c.upload(f); dirty[n.s] = true
## Boxes of what has come down since a moment
func gone(t: float) -> Array:
	var o := []
	for n in _notes:
		if n.has("fall") and n.t > t: o.append_array(n.fall.standing())
	return o
## Show the city as it was at a moment, so many seconds back. Colliders stay as they are now.
func rewind(ago: float) -> void:
	if _back.size() or _notes.is_empty(): return
	var t := now - ago; var dirty := {}; var undo := []; var k := _notes.size()
	if _notes[k - 1].t <= t: return
	while k and _notes[k - 1].t > t:
		k -= 1; var n: Dictionary = _notes[k]
		if n.has("fall"): undo.append(n.fall.keep()); n.fall.show_(false); dirty[n.fall.s0] = true
		else: _wear(n, n.was, dirty)
	_back = {"undo": undo, "k": k, "run": [], "at": t}
	for s in dirty: c.guts(s)
## Move a replay on
func play(dt: float) -> void:
	if _back.is_empty(): return
	_back.at += dt; var dirty := {}
	while _back.k < _notes.size() and _notes[_back.k].t <= _back.at:
		var n: Dictionary = _notes[_back.k]; _back.k += 1
		if n.has("fall"): n.fall.rewind(); n.fall.show_(true); _back.run.append(n.fall); dirty[n.fall.s0] = true
		else: _wear(n, n.now, dirty)
	for s in dirty: c.guts(s)
	for f in _back.run: f.step(dt, true)
## Back to now
func present() -> void:
	if _back.is_empty(): return
	var b := _back; _back = {}; var dirty := {}
	while b.k < _notes.size():
		var n: Dictionary = _notes[b.k]; b.k += 1
		if n.has("fall"): n.fall.show_(true); dirty[n.fall.s0] = true
		else: _wear(n, n.now, dirty)
	for f in b.undo: f.call()
	for s in dirty: c.guts(s)
