extends SceneTree
## Repeats what tools/godot/golden-replay.ts recorded with the original's own replay code: Godot --headless --path godot -s test/replay.gd
const SCENES := [[[-3, 0, 0.4, 8, 30], [3, 0, 0.4, 8, 30], [0, -8, 6, 8, 0.4]], [[4, 0, 0.5, 12, 40], [0, 4, 40, 12, 0.5]], [], [[9, 5, 6, 7, 5], [-12, 8, 8, 5, 9], [2, -14, 9, 10, 6], [-9, -9, 4, 14, 4], [16, -6, 0.5, 9, 0.5]]]
var bad := 0
var worst := {}
func near(what: String, a: Variant, b: Variant, most := 1e-6) -> void:
	var x: float = a; var y: float = b
	if absf(x) == INF: x = 1e99
	var e := 0.0 if x == y else absf(x - y); worst[what] = maxf(worst.get(what, 0.0), e)
	if e > most or is_nan(x):
		bad += 1
		if bad < 25: print("%s: %s, original %s" % [what, a, b])
class Block extends Replay.Solid:
	var n := 0; var B: Array
	func _init(k: int) -> void: n = k; B = SCENES[k]
	func ground(x: float, z: float) -> float: return 6 * exp(-((x - 7) ** 2 + z * z) / 30) if n == 2 else sin(x * 0.2) if n == 3 else 0.0
	func hits(p: PackedFloat64Array, r: float) -> bool:
		if p[1] - r < ground(p[0], p[2]): return true
		for b in B:
			if absf(p[0] - b[0]) < b[2] / 2.0 + r and absf(p[2] - b[1]) < b[4] / 2.0 + r and p[1] - r < b[3]: return true
		return false
	func clear(a: PackedFloat64Array, b: PackedFloat64Array, _leaves := false) -> float:
		for i in range(1, 61):
			if hits(PackedFloat64Array([a[0] + (b[0] - a[0]) * i / 60, a[1] + (b[1] - a[1]) * i / 60, a[2] + (b[2] - a[2]) * i / 60]), 0.01): return (i - 1) / 60.0
		return 1.0

var t := 0.0
var r := Rand.Rng.new(5)
func at(s: int, u: float) -> Vector3: return Vector3(sin(u * (0.5 + s * 0.1)) * 60 + (400.0 if s == 3 and floori(u / 2) % 2 else 0.0), u * s * 0.7, cos(u * 0.8 + s) * 40)
func turn(s: int, u: float) -> Quaternion: var a := u * (1 + s * 0.6); var n := sqrt(1 + 0.25 + 0.04); return Quaternion(sin(a) / n, sin(a) * 0.5 / n, sin(a) * 0.2 / n, cos(a))
func write(G: Replay.Frames, n: int) -> void:
	for i in n:
		t += 0.028 + r.next() * 0.012; G.begin(t)
		for s in 8:
			if r.next() < 0.06: continue
			G.put(s, at(s, t), turn(s, t), Replay.pack(s, i & 255, 200 - s, 255))
		var many := floori(r.next() * r.next() * 460)
		for k in many: G.bit(Replay.Frames.code((k * 7 + (i >> 4)) % 5000, 0.1 + k * 0.01, 0.33, 6), Vector3(k + t, k * 0.5 - t, t), Quaternion(0, sin(t), 0, cos(t)))
		var m := floori(r.next() * 14)
		for k in m: G.mark(t, 1 + (k % 13), Vector3(i, k, t), Vector3(k * 2, 1, 2), Vector3(3, 4, 5))
func read(what: String, G: Replay.Frames, o: Dictionary) -> void:
	near(what + " from", G.from, o.from); near(what + " to", G.to, o.to); near(what + " head", G.head, o.head); var P := Replay.Pose.new()
	for q in o.poses:
		var there := G.pose(int(q[1]), q[0], P)
		if there != (q[2] != null): bad += 1; print("%s: slot %d at %s there: %s" % [what, q[1], q[0], there]); continue
		if not there: continue
		for i in 3: near(what + " place", P.p[i], q[2][i], 1e-3)
		var Q := [P.q.x, P.q.y, P.q.z, P.q.w]
		for i in 4: near(what + " turn", Q[i], q[2][3 + i], 1e-4); near(what + " small", P.byte(i), q[2][7 + i], 0)
	for q in o.bits:
		var n := G.pieces(q[0]); var sum := 0.0; near(what + " pieces", n, q[1], 0)
		for i in n: var p := G.piece_at[i]; var z := G.piece_size[i]; sum += G.piece_key[i] + p.x + p.y * 2.0 + p.z * 3.0 + z.x + z.y + z.z
		near(what + " pieces' places", sum, q[2], 0.02)
		if q[3] != null:
			var l := [G.piece_key[3], G.piece_at[3].x, G.piece_at[3].y, G.piece_at[3].z, G.piece_turn[3].x, G.piece_turn[3].y, G.piece_turn[3].z, G.piece_turn[3].w, G.piece_size[3].x, G.piece_size[3].y, G.piece_size[3].z]
			for i in 11: near(what + " one piece", l[i], q[3][i], 1e-4)
	for q in o.marks:
		var a := G.after(q[0]); var b := G.after(q[1]); var sum := 0.0; near(what + " effects", b - a, q[2], 0)
		for i in range(a, b): var m := i % G.mark_max; sum += G.mark_kind[m] + G.mark_a[m].x + G.mark_a[m].y + G.mark_b[m].x + G.mark_c[m].z + G.mark_t[m]
		near(what + " effects' numbers", sum, q[3], 1e-2)
func _initialize() -> void:
	var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://test/golden-replay.json")); var o: Dictionary = d.tape
	var F := Replay.tape(); var small := Replay.Frames.new(40, 900, 60); var c := Replay.Clip.new().frames
	write(F, int(o.N)); near("clock", t - 6, o.mid); read("tape", F, o.one); c.take(F, o.mid - Replay.BEFORE, o.mid + Replay.AFTER); small.take(F, o.mid - 1, o.mid + 3); read("small", small, o.small); write(F, int(o.more)); read("tape later", F, o.three); read("kept hit", c, o.clip)
	for q in d.hits:
		var h := Replay.Hit.new()
		for k in ["how", "size", "worth", "vehicles", "men", "speed", "far", "gap", "moving", "fell", "pts", "spoilt"]: h.set(k, q[0][k])
		if h.gap > 1e98: h.gap = INF
		near("score", Replay.rate(h), q[1])
	var B := Replay.Best.new()
	for q in d.best:
		var k := B.room(q[0])
		if k: k.score = q[0]
		if (k != null) != q[1] or B.list.map(func(x: Replay.Clip) -> float: return x.score) != q[2]: bad += 1; print("best three: ", q)
	for q in d.time:
		var L := Replay.Timeline.new(q.a[0], q.a[1], q.a[2], q.a[3]); near("time", L.length, q.length); near("time", L.first, q.first); near("time", L.last, q.last)
		for x in q.l:
			near("time", L.at(x[0]), x[1])
			if L.shot(x[1]) != x[2]: bad += 1; print("shot ", x)
	for q in d.films: film(q)
	var s := ReplayStage.new(); print("memory for tape and kept hits: %d bytes of %d" % [s.bytes, Replay.LIMIT])
	if s.bytes > Replay.LIMIT: bad += 1
	var w := BakedMap.new(); w.plain = true; root.add_child(w); w.open("lowlands", "day"); var W := ReplayStage.Walls.new(w); var off := 0
	for q in d.walls:
		var a := PackedFloat64Array(q[0]); var b := PackedFloat64Array(q[1]); var l := [float(W.hits(a, 0.22)), float(W.hits(b, 0.6)), W.clear(a, b), W.clear(a, b, true)]
		for i in 4:
			if absf(l[i] - q[2 + i]) > 1e-3:
				off += 1
				if off < 8: print("walls %d: %s, original %s, from %s to %s" % [i, l[i], q[2 + i], a, b])
	print("walls: %d of %d answers differ" % [off, d.walls.size() * 4]); bad += off
	print(worst); print("ALL MATCH" if bad == 0 else "%d differences" % bad); quit(1 if bad else 0)
func film(q: Dictionary) -> void:
	var s := Block.new(int(q.n)); var roam: bool = q.roam; var fast: float = q.fast; var y: float = q.y; var way: float = q.way
	var path := func(u: float, o: PackedFloat64Array) -> bool:
		if (not roam and u > 0.001) or u < -2.6: return false
		o[0] = sin(u) * 0.4; o[1] = y - u * 6 * (0.0 if roam else 1.0) + (3.0 if roam else 0.0); o[2] = -u * fast * way; return true
	var avoid := (q.avoid as Array).map(func(x: Array) -> PackedFloat64Array: return PackedFloat64Array(x))
	var D := Replay.Director_.new(s, path, PackedFloat64Array([0, y, 0]), q.size, {"roam": roam, "avoid": avoid, "behind": 1.7 if roam else 7.0, "wind": q.wind}); var v := Replay.View.new()
	for l in q.l:
		D.frame(l[1], l[0], l[2], 1.0 / 60, v); var mine := [v.p[0], v.p[1], v.p[2], v.look[0], v.look[1], v.look[2], v.fov]
		for i in 7: near("camera", mine[i], l[3 + i], 1e-5)
