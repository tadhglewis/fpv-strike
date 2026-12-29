class_name Destruction
extends Node3D
## Everything built that can be knocked down. Untouched buildings stay in the map's own meshes and cost nothing extra.
## The rules (what breaks, what it leaned on, where rubble piles up) are plain numbers; pictures of the pieces are made when they are first needed.

const SOFT := {"glass": 2.6, "wood": 1.35, "corrugated": 1.4, "tiles": 1.4, "cement": 1.4, "slate": 1.4, "plaster": 1.1, "white": 1.6, "shutter": 1.7, "concrete": 0.65, "steel": 0.75, "rust": 0.8, "earth": 0.7, "bag": 1.2}
const REACH := {"brick": 1.5, "plaster": 1.5, "concrete": 2.4, "stucco": 1.6, "render": 1.6, "tiles": 4.5, "cement": 4.5, "slate": 4.5, "corrugated": 5.5, "wood": 4.5, "steel": 9.0, "rust": 9.0}
const CELL := {"corrugated": 1.35, "steel": 1.6, "rust": 1.6, "wood": 1.0, "concrete": 1.0, "floor": 1.2, "earth": 1.4}
const MAX_BLOCKS := 640
const MAX_CHUNKS := 620
const PILE := 0.8
const FACES := [[1, 3, 7, 5, 0], [6, 2, 0, 4, 0], [2, 6, 7, 3, 1], [0, 1, 5, 4, 1], [4, 5, 7, 6, 2], [0, 2, 3, 1, 2]]

## A part as it was built
class Piece:
	var group: int; var mat: String; var start: int; var count: int; var M: PackedFloat64Array; var size: Variant; var off: PackedFloat64Array; var boxes: Array = []
## A mesh whose triangles can be taken out one part at a time
class Hide:
	var mesh: ArrayMesh; var wide := 4; var index: PackedInt32Array; var pos: PackedVector3Array; var nor: PackedVector3Array; var uv: PackedVector2Array; var left := 0; var node: Node3D; var job: Callable; var gone: Array = []
## Something that can be broken off: a whole part, or one block of a part that has been hit
class Part:
	var mat: String; var piece: Piece; var block := false; var c: PackedFloat64Array; var h: PackedFloat64Array; var lo: PackedFloat64Array; var hi: PackedFloat64Array; var vol := 0.0; var boxes: Array = []; var base := false; var slab := false
	var tie: Part = null; var reach := 0.0; var dead := false; var skin: Hide; var start := 0; var count := 0; var near: Array = []; var cost := INF; var i := -1
class Site:
	var id: int; var parts: Array = []; var frame: PackedFloat64Array; var inv: PackedFloat64Array; var at: PackedFloat64Array; var r := 0.0; var vol := 0.0; var floor_at := 0.0; var down := false; var hit := false; var skins: Array = []; var slabs: Array = []; var lo: PackedFloat64Array; var hi: PackedFloat64Array; var linked := false
class Chunk:
	var mat: String; var i: int; var x: float; var y: float; var z: float; var vx: float; var vy: float; var vz: float; var q: Quaternion; var w: Vector3; var s: PackedFloat64Array; var t := 0.0; var site: Site; var flat: Quaternion; var rep := -1 # rep: what replays call it
class Pool:
	var lit: MultiMesh; var shade: MultiMesh; var next := 0; var live := {}; var count := 0
class Falling:
	var n: Part; var s: Site; var t: float

var sites: Array = []
var on_dust := func(_p: PackedFloat64Array, _k: float) -> void: pass
var on_fall := func(_at: PackedFloat64Array, _volume: float, _id: int) -> void: pass
## For replays: told of every part or block that comes away
var on_break := Callable()
var falling: Array = []
var chunks: Array = []
var pools := {}
var saved: Array = []
var pile := {}
var tags := {}
var lived: Array = []
var blame := {"ours": 0, "theirs": 0}
var map: BakedMap
var _r := Rand.Rng.new(777)
var _by: Array = []
var _skins := {}
var _frames: PackedFloat64Array
var _floors: PackedFloat64Array
var _jobs: Array = []
var _shape: ArrayMesh
var busy: bool:
	get: return falling.size() + chunks.size() > 0

static func v3(x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([x, y, z])
static func ap(e: PackedFloat64Array, x: float, y: float, z: float) -> PackedFloat64Array: return PackedFloat64Array([e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]])
## The way back through a placement that only turns and moves
static func back(e: PackedFloat64Array) -> PackedFloat64Array:
	var x := e[12]; var y := e[13]; var z := e[14]
	return PackedFloat64Array([e[0], e[4], e[8], 0, e[1], e[5], e[9], 0, e[2], e[6], e[10], 0, -(e[0] * x + e[1] * y + e[2] * z), -(e[4] * x + e[5] * y + e[6] * z), -(e[8] * x + e[9] * y + e[10] * z), 1])
static func times(a: PackedFloat64Array, b: PackedFloat64Array) -> PackedFloat64Array:
	var o := PackedFloat64Array(); o.resize(16)
	for c in 4:
		for r in 4: o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
	return o
static func basis_of(e: PackedFloat64Array) -> Basis: return Basis(Vector3(e[0], e[1], e[2]), Vector3(e[4], e[5], e[6]), Vector3(e[8], e[9], e[10]))
static func round_(x: float) -> int: return floori(x + 0.5)
## Bounds of a box after a placement: [lo, hi]
static func span(e: PackedFloat64Array, c: PackedFloat64Array, h: PackedFloat64Array) -> Array:
	var m := ap(e, c[0], c[1], c[2]); var x := absf(e[0]) * h[0] + absf(e[4]) * h[1] + absf(e[8]) * h[2]; var y := absf(e[1]) * h[0] + absf(e[5]) * h[1] + absf(e[9]) * h[2]; var z := absf(e[2]) * h[0] + absf(e[6]) * h[1] + absf(e[10]) * h[2]
	return [v3(m[0] - x, m[1] - y, m[2] - z), v3(m[0] + x, m[1] + y, m[2] + z)]
static func span_of(e: PackedFloat64Array, pts: PackedFloat64Array) -> Array:
	var lo := v3(1e9, 1e9, 1e9); var hi := v3(-1e9, -1e9, -1e9)
	for i in range(0, pts.size(), 3):
		var x := pts[i]; var y := pts[i + 1]; var z := pts[i + 2]
		for a in 3: var v := e[a] * x + e[a + 4] * y + e[a + 8] * z + e[a + 12]; lo[a] = minf(lo[a], v); hi[a] = maxf(hi[a], v)
	return [lo, hi]
const ONE := [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
static func one() -> PackedFloat64Array: return PackedFloat64Array(ONE)
static func soft(m: String) -> float: return SOFT.get(m, 1.0)
static func reach_of(n: Part) -> float:
	var s: Variant = n.piece.size; return maxf(REACH.get(n.mat, 2.2), 4.5 if s != null and s[1] < 0.5 and s[0] > 2.5 and s[2] > 2.5 else 0.0)

func _init(m: BakedMap, boxes: Array) -> void:
	map = m; var b := m.land; tags = b.tags; lived = Array(b.homes); _floors = b.floors; _frames = b.frames; var f := b.parts; var own := b.owned; var k := 0
	for i in f.size() / 27:
		var o := i * 27; var p := Piece.new(); p.group = int(f[o]); p.mat = b.mats[int(f[o + 1])]; p.start = int(f[o + 2]); p.count = int(f[o + 3]); p.M = f.slice(o + 4, o + 20); p.size = f.slice(o + 20, o + 23) if f[o + 20] >= 0 else null; p.off = f.slice(o + 23, o + 26)
		for _j in int(f[o + 26]): p.boxes.append(boxes[own[k]]); k += 1
		while _by.size() <= p.group: _by.append([])
		_by[p.group].append(p)
	for i in _by.size(): sites.append(_site(i))
	if not m.plain:
		_shape = _lump()
		for q in b.mats:
			if q != "glass": _pool(q)

func _skin(mat: String) -> Hide:
	if not _skins.has(mat):
		var g: Array = map.land.built[mat]; var s := Hide.new(); s.pos = g[Mesh.ARRAY_VERTEX]; s.index = g[Mesh.ARRAY_INDEX].duplicate(); s.mesh = map.building_meshes.get(mat); s.wide = 2 if s.pos.size() <= 65536 else 4; _skins[mat] = s
	return _skins[mat]
## A part's own corners, where they stand
func _points(p: Piece) -> PackedFloat64Array:
	var s := _skin(p.mat); var o := PackedFloat64Array()
	for i in range(p.start, p.start + p.count): var v: Vector3 = s.pos[s.index[i]]; o.append(v.x); o.append(v.y); o.append(v.z)
	return o
func _site(id: int) -> Site:
	var s := Site.new(); s.id = id; s.frame = _frames.slice(id * 16, id * 16 + 16); s.inv = back(s.frame); s.floor_at = _floors[id]; s.lo = v3(1e9, 1e9, 1e9); s.hi = v3(-1e9, -1e9, -1e9); var A := v3(1e9, 1e9, 1e9); var B := v3(-1e9, -1e9, -1e9); var zero := v3(0, 0, 0)
	for p: Piece in _by[id]:
		var n := Part.new(); var all: Array; var sp: Array
		if p.size != null: var h := v3(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2); sp = span(times(s.inv, p.M), zero, h); all = span(p.M, zero, h)
		else: var pts := _points(p); sp = span_of(s.inv, pts); all = span_of(one(), pts)
		n.lo = sp[0]; n.hi = sp[1]; n.mat = p.mat; n.piece = p; n.boxes = p.boxes; n.start = p.start; n.count = p.count; n.skin = _skin(p.mat)
		n.vol = p.size[0] * p.size[1] * p.size[2] if p.size != null else minf((n.hi[0] - n.lo[0]) * (n.hi[1] - n.lo[1]) * (n.hi[2] - n.lo[2]) * 0.1, 4)
		n.slab = n.hi[1] < s.floor_at + 0.5; n.base = n.slab or n.lo[1] < s.floor_at + 0.12
		for a in 3: s.lo[a] = minf(s.lo[a], n.lo[a]); s.hi[a] = maxf(s.hi[a], n.hi[a]); A[a] = minf(A[a], all[0][a]); B[a] = maxf(B[a], all[1][a])
		if not n.slab: s.vol += n.vol
		elif (n.hi[0] - n.lo[0]) * (n.hi[2] - n.lo[2]) > 1.5: s.slabs.append(n)
		s.parts.append(n)
	s.at = v3((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2); s.r = sqrt((B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2 + (B[2] - A[2]) ** 2) / 2; return s

## What is still up, 0 to 1
func up(id: int) -> float:
	if id >= sites.size(): return 0.0
	var s: Site = sites[id]
	if s.down: return 0.0
	if not s.hit: return 1.0 if s.vol > 0 else 0.0
	var v := 0.0
	for n: Part in s.parts:
		if not n.dead and not n.slab: v += n.vol
	return v / (s.vol if s.vol > 0 else 1.0)
func standing_tag(tag: String) -> float:
	var ids: Array = tags.get(tag, []); var v := 0.0
	for i in ids: v += up(int(i))
	return v / ids.size() if ids.size() else 0.0
## Whether a point is inside a building's outline
func within(id: int, p: Variant) -> bool:
	var s: Site = sites[id]; var a := ap(s.inv, p[0], p[1], p[2]); return a[0] > s.lo[0] and a[0] < s.hi[0] and a[2] > s.lo[2] and a[2] < s.hi[2] and a[1] < s.hi[1]
## Whether a building has lost anything since the start
func scratched(id: int) -> bool:
	var s: Site = sites[id]
	if s.down: return true
	if s.hit:
		for n: Part in s.parts:
			if n.dead and not n.slab: return true
	return false
func homes() -> Dictionary:
	var hit := 0; var lost := 0
	for id: int in lived:
		if scratched(id):
			hit += 1
			if up(id) < 0.72: lost += 1
	return {"total": lived.size(), "hit": hit, "lost": lost, "ours": blame.ours, "theirs": blame.theirs}
func watch(g: Object) -> void:
	on_dust = func(p: PackedFloat64Array, k: float) -> void: g.fx.rubble(p, k)
	on_fall = func(at: PackedFloat64Array, volume: float, id: int) -> void: g.collapsed(at, volume, sites[id].r, func(p: Variant) -> bool: return within(id, p))

# ---- what leans on what
const E_ := 0.13
static func _touch(a: Part, b: Part) -> bool: return a.lo[0] <= b.hi[0] + E_ and b.lo[0] <= a.hi[0] + E_ and a.lo[1] <= b.hi[1] + E_ and b.lo[1] <= a.hi[1] + E_ and a.lo[2] <= b.hi[2] + E_ and b.lo[2] <= a.hi[2] + E_
static func _link(list: Array) -> void:
	list.sort_custom(func(a: Part, b: Part) -> bool: return a.lo[0] < b.lo[0])
	for a in list.size():
		var A: Part = list[a]; var far := A.hi[0] + E_; var y0 := A.lo[1] - E_; var y1 := A.hi[1] + E_; var z0 := A.lo[2] - E_; var z1 := A.hi[2] + E_
		for b in range(a + 1, list.size()):
			var B: Part = list[b]; var l := B.lo
			if l[0] > far: break
			if l[1] <= y1 and l[2] <= z1 and B.hi[1] >= y0 and B.hi[2] >= z0: A.near.append(B); B.near.append(A)
## For each part, how far sideways its weight has to travel to reach the ground, left in `cost`; INF when nothing holds it. Who touches whom is kept between calls, since only parts that break change it.
func _load(s: Site, list: Array) -> void:
	if not s.linked:
		for n: Part in s.parts: n.near = []
		_link(s.parts.duplicate()); s.linked = true
	for n: Part in s.parts: n.i = -1
	var ties := {}; var hc := PackedFloat64Array(); var hn: Array = []
	for n: Part in list: n.i = 1; n.cost = INF
	for n: Part in list:
		if n.tie and n.tie.i == 1: ties.get_or_add(n, []).append(n.tie); ties.get_or_add(n.tie, []).append(n)
		if n.base: n.cost = 0.0; hc.append(0.0); hn.append(n)
	while hc.size():
		var c := hc[0]; var A: Part = hn[0]; var ec := hc[-1]; var en: Part = hn[-1]; hc.resize(hc.size() - 1); hn.resize(hn.size() - 1); var L := hc.size()
		if L:
			var k := 0
			while true:
				var m := 2 * k + 1
				if m >= L: break
				if m + 1 < L and hc[m + 1] < hc[m]: m += 1
				if hc[m] >= ec: break
				hc[k] = hc[m]; hn[k] = hn[m]; k = m
			hc[k] = ec; hn[k] = en
		if c > A.cost: continue
		var x0 := A.lo[0]; var x1 := A.hi[0]; var y0 := A.lo[1]; var z0 := A.lo[2]; var z1 := A.hi[2]; var top := A.hi[1] - 0.15; var half := maxf(x1 - x0, z1 - z0) / 2
		for B: Part in (A.near + ties[A] if ties.has(A) else A.near):
			if B.i != 1 or B.cost <= c: continue
			var l := B.lo; var u := B.hi; var x := (l[0] + u[0]) / 2; var y := (l[1] + u[1]) / 2; var z := (l[2] + u[2]) / 2; var dx := maxf(maxf(x0 - x, 0.0), x - x1); var dz := maxf(maxf(z0 - z, 0.0), z - z1); var d := sqrt(dx * dx + dz * dz); var k := c + d + (minf(d, half) if l[1] < top else 0.0) + maxf(0.0, y0 - y) * 0.8
			if k < B.cost - 1e-6:
				B.cost = k; var j := hc.size(); hc.append(k); hn.append(B)
				while j:
					var p := (j - 1) >> 1
					if hc[p] <= k: break
					hc[j] = hc[p]; hn[j] = hn[p]; j = p
				hc[j] = k; hn[j] = B
static func _apart(a: Part, b: Part) -> float:
	var x := maxf(maxf(0.0, a.lo[0] - b.hi[0]), b.lo[0] - a.hi[0]); var y := maxf(maxf(0.0, a.lo[1] - b.hi[1]), b.lo[1] - a.hi[1]); var z := maxf(maxf(0.0, a.lo[2] - b.hi[2]), b.lo[2] - a.hi[2]); return sqrt(x * x + y * y + z * z)
## Work out what every part leans on while the building is whole, so nothing falls that was built to stand
func _settle(s: Site) -> void:
	_load(s, s.parts)
	for _guard in 40: # tie on anything drawn a little apart from its support
		var loose := s.parts.filter(func(n: Part) -> bool: return n.cost == INF); var held := s.parts.filter(func(n: Part) -> bool: return n.cost < INF)
		if loose.is_empty() or held.is_empty(): break
		var best := []; var least := INF
		for n: Part in loose:
			var bd := 1e9; var bh: Part = held[0]
			for h: Part in held:
				var d := _apart(n, h)
				if d < bd: bd = d; bh = h
			best.append([bd, bh]); least = minf(least, bd)
		for i in loose.size():
			if best[i][0] <= least * 1.2 + 0.01: loose[i].tie = best[i][1]
		_load(s, s.parts)
	for n: Part in s.parts: n.reach = maxf(reach_of(n), n.cost * 1.2 + 0.4)
	s.hit = true

# ---- blasts
## Open a hole of about this radius, then bring down whatever is no longer held up
func blast(p: PackedFloat64Array, R: float) -> bool:
	var any := false
	for s: Site in sites:
		var ex := s.at[0] - p[0]; var ey := s.at[1] - p[1]; var ez := s.at[2] - p[2]
		if s.down or sqrt(ex * ex + ey * ey + ez * ez) > s.r + R * 2.6: continue
		var broke := false; var seen := {}; var here := ap(s.inv, p[0], p[1], p[2]); var hits := []
		for n: Part in s.parts:
			if not n.dead and not n.slab and _gap(n, p, here, seen) < R * soft(n.mat): hits.append(n)
		if hits.is_empty(): continue
		if not s.hit: _settle(s)
		for n: Part in hits:
			for b: Part in ([n] if n.block else _fracture(s, n)):
				var d := _gap(b, p, here, seen); var e := R * soft(b.mat)
				if d < e * (0.62 + 0.38 * _r.next()): _drop(b, s, p, maxf(2.5, 15 * (1 - d / e)) * minf(1.5, sqrt(R / 2))); broke = true
		if broke: any = true; _check(s, p)
	return any
func _gap(n: Part, p: PackedFloat64Array, here: PackedFloat64Array, seen: Dictionary) -> float:
	var q := p; var x: float; var y: float; var z: float
	if n.piece.size != null:
		if not seen.has(n.piece): seen[n.piece] = ap(back(n.piece.M), p[0], p[1], p[2])
		q = seen[n.piece]
		if not n.block: var h: PackedFloat64Array = n.piece.size; x = maxf(0, absf(q[0]) - h[0] / 2); y = maxf(0, absf(q[1]) - h[1] / 2); z = maxf(0, absf(q[2]) - h[2] / 2); return sqrt(x * x + y * y + z * z)
	elif not n.block: q = here; x = maxf(maxf(0, n.lo[0] - q[0]), q[0] - n.hi[0]); y = maxf(maxf(0, n.lo[1] - q[1]), q[1] - n.hi[1]); z = maxf(maxf(0, n.lo[2] - q[2]), q[2] - n.hi[2]); return sqrt(x * x + y * y + z * z)
	x = maxf(0, absf(q[0] - n.c[0]) - n.h[0]); y = maxf(0, absf(q[1] - n.c[1]) - n.h[1]); z = maxf(0, absf(q[2] - n.c[2]) - n.h[2]); return sqrt(x * x + y * y + z * z)
func _check(s: Site, p: PackedFloat64Array) -> void:
	var wait := {}; var near := ap(s.inv, p[0], p[1], p[2]); var lose := []; var all := false
	for f: Falling in falling: wait[f.n] = true
	var still := s.parts.filter(func(n: Part) -> bool: return not n.dead and not wait.has(n))
	for _k in 12: # what falls takes the parts leaning on it along
		var left := 0.0
		for n: Part in still:
			if not n.slab: left += n.vol
		all = left < s.vol * 0.42; var go := []; var keep := []
		if not all: _load(s, still)
		for n: Part in still:
			if not n.slab and (all or n.cost > n.reach): go.append(n)
			else: keep.append(n)
		if go.is_empty(): break
		lose.append_array(go); still = keep
		if all: break
	for n: Part in lose:
		for b: Part in ([n] if n.block else _fracture(s, n)):
			var y := b.lo[1] - s.floor_at; var dx := (b.lo[0] + b.hi[0]) / 2 - near[0]; var dz := (b.lo[2] + b.hi[2]) / 2 - near[2]; var f := Falling.new(); f.n = b; f.s = s; f.t = 0.1 + y * 0.06 + sqrt(dx * dx + dz * dz) * 0.035 + _r.next() * 0.14; falling.append(f)
	if all and not s.down:
		s.down = true
		if s.vol > 6: on_fall.call(v3(s.at[0], map.height(s.at[0], s.at[2]), s.at[2]), s.vol, s.id)

# ---- breaking a part into blocks
## Swap a whole part for the blocks it breaks into
func _fracture(s: Site, n: Part) -> Array:
	var p := n.piece; var cell: float = CELL.get(n.mat, 0.72) * (1.5 if n.vol > 30 else 1.0); var from := p.start * 7 + p.count
	if p.size != null and maxf(p.size[0], maxf(p.size[1], p.size[2])) < cell * 1.5: return [n]
	var sk := Hide.new(); var out: Array = _break_box(s, n, sk, cell, from) if p.size != null else _break_mesh(s, n, sk, cell, from); var at := 0; var what: String = n.boxes[0].what if n.boxes.size() else ""; var e := p.M; var turn := PackedFloat64Array([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]); var reach := reach_of(n)
	for b: Part in out:
		b.mat = n.mat; b.piece = p; b.block = true; b.vol = n.vol / out.size(); b.base = n.base and b.lo[1] < s.floor_at + 0.12; b.slab = n.slab or (n.base and b.hi[1] < s.floor_at + 0.5) # stumps stay
		b.reach = reach; b.skin = sk; b.start = at; at += b.count
		if what:
			var x := Colliders.Box.new(); x.c = ap(e, b.c[0], b.c[1], b.c[2]) if p.size != null else b.c.duplicate(); x.h = b.h.duplicate(); x.m = turn; x.r = sqrt(b.h[0] ** 2 + b.h[1] ** 2 + b.h[2] ** 2); x.what = what; b.boxes = [x]; map.grid.add(x)
	sk.left = out.size(); s.skins.append(sk)
	if n.tie: _close(out, n.tie).tie = n.tie
	for m: Part in s.parts:
		if m.tie == n: m.tie = _close(out, m)
	if s.linked: # only the parts that touched the old one can touch its blocks
		var round := n.near; n.near = []; _link(out.duplicate())
		for m: Part in round:
			m.near.erase(n)
			for b: Part in out:
				if _touch(m, b): m.near.append(b); b.near.append(m)
	_hide(n)
	if sk.job.is_valid(): _jobs.append([sk, n])
	var i := s.parts.find(n); s.parts = s.parts.slice(0, i) + out + s.parts.slice(i + 1); return out
static func _close(out: Array, to: Part) -> Part:
	var best: Part = out[0]; var bd := _apart(best, to)
	for m: Part in out:
		var d := _apart(m, to)
		if d < bd: bd = d; best = m
	return best
## Cut a box into blocks whose inner corners are knocked about, so a hole has a ragged edge and the outer faces stay flat
func _break_box(s: Site, n: Part, sk: Hide, cell: float, from: int) -> Array:
	var size: PackedFloat64Array = n.piece.size; var c := [0, 0, 0]
	while true:
		for a in 3: c[a] = maxi(1, round_(size[a] / cell))
		if c[0] * c[1] * c[2] <= MAX_BLOCKS: break
		cell *= 1.15
	var nx: int = c[0]; var ny: int = c[1]; var nz: int = c[2]; var r := Rand.Rng.new(from); var X := PackedFloat64Array(); var Y := PackedFloat64Array(); var Z := PackedFloat64Array(); var gx := 0.62 * size[0] / nx; var gy := 0.62 * size[1] / ny; var gz := 0.62 * size[2] / nz
	for k in nz + 1:
		for j in ny + 1:
			for i in nx + 1:
				X.append((float(i) / nx - 0.5) * size[0] + (0.0 if i == 0 or i == nx else (r.next() - 0.5) * gx)); Y.append((float(j) / ny - 0.5) * size[1] + (0.0 if j == 0 or j == ny else (r.next() - 0.5) * gy)); Z.append((float(k) / nz - 0.5) * size[2] + (0.0 if k == 0 or k == nz else (r.next() - 0.5) * gz))
	var L := times(s.inv, n.piece.M); var out := []; var row := nx + 1; var lay := row * (ny + 1); var first := PackedInt32Array()
	for k in nz:
		for j in ny:
			for i in nx:
				var o := k * lay + j * row + i; var b := Part.new(); var x0 := INF; var x1 := -INF; var y0 := INF; var y1 := -INF; var z0 := INF; var z1 := -INF
				for q in [o, o + 1, o + row, o + row + 1, o + lay, o + lay + 1, o + lay + row, o + lay + row + 1]: x0 = minf(x0, X[q]); x1 = maxf(x1, X[q]); y0 = minf(y0, Y[q]); y1 = maxf(y1, Y[q]); z0 = minf(z0, Z[q]); z1 = maxf(z1, Z[q])
				b.c = v3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); b.h = v3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2); var sp := span(L, b.c, b.h); b.lo = sp[0]; b.hi = sp[1]; b.count = 36; out.append(b); first.append(o)
	if not map.plain: sk.job = _draw_box.bind(X, Y, Z, first, row, lay, n.piece)
	return out
func _draw_box(X: PackedFloat64Array, Y: PackedFloat64Array, Z: PackedFloat64Array, first: PackedInt32Array, row: int, lay: int, p: Piece) -> Array:
	var B := basis_of(p.M); var O := Vector3(p.M[12], p.M[13], p.M[14]); var W := PackedVector3Array(); var pos := PackedVector3Array(); var nor := PackedVector3Array(); var uv := PackedVector2Array(); var ox := p.off[0]; var oy := p.off[1]; var oz := p.off[2]; var step := [0, 1, row, row + 1, lay, lay + 1, lay + row, lay + row + 1]
	for i in X.size(): W.append(B * Vector3(X[i], Y[i], Z[i]) + O)
	for o in first:
		for f in FACES:
			var a: int = o + step[f[0]]; var d: int = o + step[f[1]]; var e: int = o + step[f[2]]; var g: int = o + step[f[3]]; var A := W[a]; var D := W[d]; var C := W[e]; var G := W[g]; var m := (D - A).cross(C - A).normalized(); var q := (C - A).cross(G - A).normalized()
			pos.append(A); pos.append(C); pos.append(D); pos.append(A); pos.append(G); pos.append(C); nor.append(m); nor.append(m); nor.append(m); nor.append(q); nor.append(q); nor.append(q)
			for v in [a, e, d, a, g, e]: uv.append(Vector2(X[v] + ox, Z[v] + oz) if f[4] == 1 else (Vector2(Z[v] + oz, Y[v] + oy) if f[4] == 0 else Vector2(X[v] + ox, Y[v] + oy)))
	return [pos, nor, uv]
static func _clip(poly: Array, a: int, v: float, s: float) -> Array:
	var o := []; var n := poly.size()
	for i in n:
		var p: PackedFloat64Array = poly[i]; var q: PackedFloat64Array = poly[(i + 1) % n]; var dp := (p[a] - v) * s; var dq := (q[a] - v) * s
		if dp >= 0: o.append(p)
		if dp * dq < 0:
			var t := dp / (dp - dq); var x := PackedFloat64Array(); x.resize(8)
			for k in 8: x[k] = p[k] + (q[k] - p[k]) * t
			o.append(x)
	return o
## Cut any other shape by clipping its triangles to a grid of cells, where it stands
func _break_mesh(s: Site, n: Part, sk: Hide, cell: float, from: int) -> Array:
	var src := n.skin; var g: Array = map.land.built[n.mat]
	if src.nor.is_empty(): src.nor = g[Mesh.ARRAY_NORMAL]; src.uv = g[Mesh.ARRAY_TEX_UV]
	var pts := _points(n.piece); var sp := span_of(one(), pts); var lo: PackedFloat64Array = sp[0]; var hi: PackedFloat64Array = sp[1]; var r := Rand.Rng.new(from); var c := [0, 0, 0]
	while true:
		for a in 3: c[a] = maxi(1, round_((hi[a] - lo[a]) / cell))
		if c[0] * c[1] * c[2] <= MAX_BLOCKS * 3: break
		cell *= 1.15
	var cuts := []
	for a in 3:
		var l := PackedFloat64Array()
		for i in c[a] + 1: l.append(-1e9 if i == 0 else (1e9 if i == c[a] else lo[a] + (hi[a] - lo[a]) * (i + (r.next() - 0.5) * 0.5) / c[a]))
		cuts.append(l)
	var cells := {}
	for t in range(n.piece.start, n.piece.start + n.piece.count, 3):
		var tri := []
		for k in [0, 2, 1]: # Godot winds triangles the other way round from how the cuts go
			var i := src.index[t + k]; var v: Vector3 = src.pos[i]; var m: Vector3 = src.nor[i]; var u: Vector2 = src.uv[i]; tri.append(PackedFloat64Array([v.x, v.y, v.z, m.x, m.y, m.z, u.x, u.y]))
		var sa := []
		for a in 3:
			var A := minf(tri[0][a], minf(tri[1][a], tri[2][a])); var B := maxf(tri[0][a], maxf(tri[1][a], tri[2][a])); var i := 0; var j: int = c[a] - 1; var u: PackedFloat64Array = cuts[a]
			while i < j and u[i + 1] <= A: i += 1
			while j > i and u[j] >= B: j -= 1
			sa.append([i, j, A, B])
		for i in range(sa[0][0], sa[0][1] + 1):
			for j in range(sa[1][0], sa[1][1] + 1):
				for k in range(sa[2][0], sa[2][1] + 1):
					var p := tri; var ijk := [i, j, k]
					for a in 3:
						# a triangle that does not reach past a cut comes out of it as it was
						if p.size() and sa[a][2] < cuts[a][ijk[a]]: p = _clip(p, a, cuts[a][ijk[a]], 1)
						if p.size() and sa[a][3] > cuts[a][ijk[a] + 1]: p = _clip(p, a, cuts[a][ijk[a] + 1], -1)
					if p.size() < 3: continue
					var id: int = (k * c[1] + j) * c[0] + i; var b: Array = cells.get_or_add(id, [[], []]); b[0].append_array(p)
					for q in range(1, p.size() - 1): b[1].append_array([p[0], p[q + 1], p[q]])
	var out := []; var draw := []
	for b: Array in cells.values():
		var n2 := Part.new(); var l := v3(1e9, 1e9, 1e9); var h := v3(-1e9, -1e9, -1e9); var P := PackedFloat64Array()
		for v: PackedFloat64Array in b[0]:
			P.append(v[0]); P.append(v[1]); P.append(v[2])
			for a in 3: l[a] = minf(l[a], v[a]); h[a] = maxf(h[a], v[a])
		n2.c = v3((l[0] + h[0]) / 2, (l[1] + h[1]) / 2, (l[2] + h[2]) / 2); n2.h = v3(maxf(0.03, (h[0] - l[0]) / 2), maxf(0.03, (h[1] - l[1]) / 2), maxf(0.03, (h[2] - l[2]) / 2)); var w := span_of(s.inv, P); n2.lo = w[0]; n2.hi = w[1]; n2.count = b[1].size(); out.append(n2); draw.append_array(b[1])
	if not map.plain: sk.job = _draw_mesh.bind(draw)
	return out
func _draw_mesh(list: Array) -> Array:
	var pos := PackedVector3Array(); var nor := PackedVector3Array(); var uv := PackedVector2Array()
	for v: PackedFloat64Array in list: pos.append(Vector3(v[0], v[1], v[2])); nor.append(Vector3(v[3], v[4], v[5]).normalized()); uv.append(Vector2(v[6], v[7]))
	return [pos, nor, uv]

# ---- pictures of blocks. The old part stays in view until its blocks are drawn, which is at the end of the same step.
func _draw(sk: Hide, n: Part) -> void:
	if sk.left > 0:
		var g: Array = sk.job.call(); var a := []; a.resize(Mesh.ARRAY_MAX); a[Mesh.ARRAY_VERTEX] = g[0]; a[Mesh.ARRAY_NORMAL] = g[1]; a[Mesh.ARRAY_TEX_UV] = g[2]; var ix := PackedInt32Array(); ix.resize(g[0].size())
		for i in ix.size(): ix[i] = i
		for q in sk.gone:
			for i in range(q[0], q[0] + q[1]): ix[i] = 0
		a[Mesh.ARRAY_INDEX] = ix; sk.mesh = ArrayMesh.new(); sk.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a); sk.wide = 2 if ix.size() <= 65536 else 4; sk.node = map.show_building(sk.mesh, n.mat, self)
	sk.gone = []; sk.job = Callable()
static func _blank(sk: Hide, start: int, count: int) -> void:
	if sk.mesh == null: sk.gone.append([start, count]); return
	var z := PackedByteArray(); z.resize(count * sk.wide); RenderingServer.mesh_surface_update_index_region(sk.mesh.get_rid(), 0, start * sk.wide, z)
static func _unblank(sk: Hide, start: int, count: int) -> void:
	if sk.mesh == null: return
	var z := PackedByteArray(); z.resize(count * sk.wide)
	for i in count:
		if sk.wide == 2: z.encode_u16(i * 2, sk.index[start + i])
		else: z.encode_u32(i * 4, sk.index[start + i])
	RenderingServer.mesh_surface_update_index_region(sk.mesh.get_rid(), 0, start * sk.wide, z)

## Take a part out of its mesh and out of the way of drones
func _hide(n: Part) -> void:
	n.dead = true
	for b in n.boxes: map.grid.remove(b)
	if not n.block: saved.append(n)
	if not map.plain: _blank(n.skin, n.start, n.count)
	if n.block:
		n.skin.left -= 1
		if n.skin.left == 0 and n.skin.node: n.skin.node.visible = false
	if on_break.is_valid(): on_break.call(n)

# ---- loose pieces
func _drop(n: Part, s: Site, P: Variant, speed: float) -> void:
	if n.dead: return
	_hide(n); var c := v3(0, 0, 0); var h := v3(0.3, 0.1, 0.3); var q := Quaternion.IDENTITY
	if n.block: c = n.c.duplicate(); h = n.h.duplicate()
	elif n.piece.size != null: h = v3(n.piece.size[0] / 2, n.piece.size[1] / 2, n.piece.size[2] / 2)
	if n.piece.size != null: c = ap(n.piece.M, c[0], c[1], c[2]); q = basis_of(n.piece.M).orthonormalized().get_rotation_quaternion()
	elif not n.block: c = ap(s.frame, (n.lo[0] + n.hi[0]) / 2, (n.lo[1] + n.hi[1]) / 2, (n.lo[2] + n.hi[2]) / 2)
	if n.mat == "glass": return
	if n.piece.size == null: h = v3(minf(h[0], 0.5), minf(h[1], 0.5), minf(h[2], 0.5))
	var ax := 0.0; var ay := 0.0; var az := 0.0
	if P != null:
		ax = c[0] - P[0]; ay = c[1] - P[1]; az = c[2] - P[2]; var l := sqrt(ax * ax + ay * ay + az * az); l = speed / (l if l > 0 else 1.0); ax = ax * l + (_r.next() - 0.5) * speed * 0.5; ay = ay * l + _r.next() * speed * 0.45; az = az * l + (_r.next() - 0.5) * speed * 0.5
	else: ax = (_r.next() - 0.5) * 1.6; az = (_r.next() - 0.5) * 1.6
	var big: bool = P != null and maxf(h[0], maxf(h[1], h[2])) > 0.22
	for i in (2 if big else 1):
		var k := 2 * (0.5 + _r.next() * 0.4 if big else 0.86 + _r.next() * 0.12); var z := v3(maxf(0.05, h[0] * k), maxf(0.05, h[1] * k), maxf(0.05, h[2] * k)); var x := c[0]; var y := c[1]; var w := c[2]; var f := 1.0
		if i: x += (_r.next() - 0.5) * h[0]; y += (_r.next() - 0.5) * h[1]; w += (_r.next() - 0.5) * h[2]; f = 0.6 + _r.next() * 0.6
		_chunk(n.mat, x, y, w, ax * f, ay * f, az * f, q, z, s)
	if _r.next() < (0.4 if P != null else 0.16): on_dust.call(c, 1.1 if P != null else 1.6)
## Have these loose pieces at hand before the first is thrown, so that it does not make the game stutter
func stock(list: Array) -> void:
	for m in list: _pool(m)
func _pool(mat: String) -> Pool:
	if not pools.has(mat):
		var e := Pool.new(); pools[mat] = e
		if not map.plain:
			for k in 2:
				var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = _shape; mm.instance_count = MAX_CHUNKS; mm.visible_instance_count = 0; var i := MultiMeshInstance3D.new(); i.multimesh = mm; i.layers = 1 + k; i.custom_aabb = AABB(Vector3(-1e4, -1e3, -1e4), Vector3(2e4, 2e3, 2e4)); i.material_override = map.named[mat] if k == 0 else map.mats.caster(false); add_child(i)
				if k == 0: e.lit = mm
				else: e.shade = mm
	return pools[mat]
func _chunk(mat: String, x: float, y: float, z: float, vx: float, vy: float, vz: float, q: Quaternion, s: PackedFloat64Array, site: Variant) -> void:
	var e := _pool(mat); var i := e.next; var k := 0
	while k < MAX_CHUNKS and e.live.has(i): i = (i + 1) % MAX_CHUNKS; k += 1
	if e.live.has(i): return
	e.next = (i + 1) % MAX_CHUNKS; e.live[i] = true
	if i + 1 > e.count:
		e.count = i + 1
		if e.lit: e.lit.visible_instance_count = e.count; e.shade.visible_instance_count = e.count
	var thin := 0 if s[0] <= s[1] and s[0] <= s[2] else (1 if s[1] <= s[2] else 2); var a := (_r.next() - 0.5) * 0.7; var b := _r.next() * 6.28; var d := (_r.next() - 0.5) * 0.7; var c := Chunk.new(); c.flat = Quaternion.from_euler(Vector3(a, b, d))
	if thin != 1: c.flat *= Quaternion(Vector3.RIGHT if thin else Vector3.BACK, PI / 2)
	c.mat = mat; c.i = i; c.x = x; c.y = y; c.z = z; c.vx = vx; c.vy = vy; c.vz = vz; c.q = q; var g := 2 + sqrt(vx * vx + vy * vy + vz * vz) * 0.9; var wx := _r.next() - 0.5; var wy := _r.next() - 0.5; var wz := _r.next() - 0.5; c.w = Vector3(wx, wy, wz) * g; c.s = s; c.site = site; chunks.append(c)
## Throw a loose piece that came off something this class does not keep
func throw_piece(mat: String, p: PackedFloat64Array, v: PackedFloat64Array, size: PackedFloat64Array) -> void: _chunk(mat, p[0], p[1], p[2], v[0], v[1], v[2], Quaternion.IDENTITY, size, null)
func _key(x: float, z: float) -> int: return (floori(x / PILE) + 8192) * 16384 + floori(z / PILE) + 8192
func _top(x: float, z: float, s: Site) -> float:
	var g := map.height(x, z); var e: Variant = pile.get(_key(x, z)); var up_ := g
	if s:
		var a := ap(s.inv, x, g, z)
		for n: Part in s.slabs:
			if a[0] > n.lo[0] and a[0] < n.hi[0] and a[2] > n.lo[2] and a[2] < n.hi[2]: up_ = maxf(g, g + n.hi[1] - a[1]); break
	return up_ + (e[0] if e != null else 0.0)
func _rest(c: Chunk) -> void:
	var k := _key(c.x, c.z); var e: Array = pile.get_or_add(k, [0.0, null]); var under: float = _top(c.x, c.z, c.site) - e[0]; e[0] = minf(1.9, e[0] + minf(0.5, c.s[0] * c.s[1] * c.s[2] / (PILE * PILE) * 0.8))
	if e[0] > 0.3:
		if e[1]: map.grid.remove(e[1])
		var h: float = e[0] / 2; var b := Colliders.Box.new(); b.c = v3((floorf(c.x / PILE) + 0.5) * PILE, under + h, (floorf(c.z / PILE) + 0.5) * PILE); b.h = v3(PILE / 2, h, PILE / 2); b.m = PackedFloat64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]); b.r = sqrt(PILE * PILE / 2 + h * h); b.what = "rubble"; e[1] = b; map.grid.add(b)
## Quick enough to call every step: does nothing once the dust settles
func update(dt: float) -> void:
	if falling.size():
		var now := []; var later := []
		for f: Falling in falling:
			f.t -= dt
			if f.t <= 0: now.append(f)
			else: later.append(f)
		falling = later
		for f: Falling in now: _drop(f.n, f.s, null, 0)
	for j: Array in _jobs: _draw(j[0], j[1])
	_jobs.clear()
	if chunks.is_empty(): return
	var keep := []; var slow := 1 - 0.12 * dt
	for c: Chunk in chunks:
		c.t += dt; c.vy -= 9.81 * dt; c.vx *= slow; c.vy *= slow; c.vz *= slow; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; var a := c.w.length() * dt
		if a > 1e-4: c.q = (Quaternion(c.w.normalized(), a) * c.q).normalized()
		var y := _top(c.x, c.z, c.site) + minf(c.s[0], minf(c.s[1], c.s[2])) / 2 * 0.8; var done := false
		if c.y < y:
			c.y = y
			if c.vy < -5 and _r.next() < 0.1: on_dust.call(v3(c.x, y, c.z), 1.3)
			c.vy = absf(c.vy) * 0.18; c.vx *= 0.55; c.vz *= 0.55; c.w *= 0.5; c.q = c.q.slerp(c.flat, 0.4)
			if sqrt(c.vx * c.vx + c.vy * c.vy + c.vz * c.vz) < 0.7 or c.t > 9: c.q = c.flat; _rest(c); done = true
		var e: Pool = pools[c.mat]
		if e.lit: var T := Transform3D(Basis(c.q) * Basis.from_scale(Vector3(c.s[0], c.s[1], c.s[2])), Vector3(c.x, c.y, c.z)); e.lit.set_instance_transform(c.i, T); e.shade.set_instance_transform(c.i, T)
		if done: e.live.erase(c.i)
		else: keep.append(c)
	chunks = keep
## Put every building back for the next attempt
func reset() -> void:
	falling = []; chunks = []; _jobs.clear(); blame = {"ours": 0, "theirs": 0}
	for s: Site in sites:
		if not s.hit: continue
		for n: Part in s.parts:
			if n.block and not n.dead:
				for b in n.boxes: map.grid.remove(b)
		for k: Hide in s.skins:
			if k.node: k.node.queue_free()
	for n: Part in saved:
		if not map.plain: _unblank(n.skin, n.start, n.count)
		for b in n.boxes: map.grid.add(b)
	for i in sites.size():
		if sites[i].hit: sites[i] = _site(i)
	saved = []
	for e: Array in pile.values():
		if e[1]: map.grid.remove(e[1])
	pile.clear()
	for e: Pool in pools.values():
		e.count = 0; e.next = 0; e.live.clear()
		if e.lit: e.lit.visible_instance_count = 0; e.shade.visible_instance_count = 0

## A cube with its corners and edges knocked about
func _lump() -> ArrayMesh:
	var b := BoxMesh.new(); b.size = Vector3.ONE; b.subdivide_width = 1; b.subdivide_height = 1; b.subdivide_depth = 1; var a := b.get_mesh_arrays(); var pos := PackedVector3Array(); var nor := PackedVector3Array(); var uv := PackedVector2Array(); var ix: PackedInt32Array = a[Mesh.ARRAY_INDEX]
	var h := func(p: Vector3, k: float) -> float: var s := sin(roundf(p.x * 2) * 12.9 + roundf(p.y * 2) * 78.2 + roundf(p.z * 2) * 37.7 + k * 9.1) * 43758.5; return (s - floorf(s) - 0.5) * 0.24
	for t in range(0, ix.size(), 3):
		var q: Array[Vector3] = []; var ax := 0; var n: Vector3 = a[Mesh.ARRAY_NORMAL][ix[t]].abs(); ax = n.max_axis_index()
		for k in 3: var p: Vector3 = a[Mesh.ARRAY_VERTEX][ix[t + k]]; uv.append(Vector2(p.z if ax == 0 else p.x, p.z if ax == 1 else p.y) + Vector2(0.5, 0.5)); q.append(p + Vector3(h.call(p, 1.0), h.call(p, 2.0), h.call(p, 3.0)))
		var m := (q[2] - q[0]).cross(q[1] - q[0]).normalized()
		for p in q: pos.append(p); nor.append(m)
	var o := []; o.resize(Mesh.ARRAY_MAX); o[Mesh.ARRAY_VERTEX] = pos; o[Mesh.ARRAY_NORMAL] = nor; o[Mesh.ARRAY_TEX_UV] = uv; var r := ArrayMesh.new(); r.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, o); return r
