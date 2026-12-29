class_name MapCity
## Puts Kesten together: what its four maps share, and what the war and the light make of it on each

static func pack(list: Array, kinds: PackedStringArray) -> PackedFloat64Array:
	var o := PackedFloat64Array()
	for b: Colliders.Box in list:
		if not kinds.has(b.what): kinds.append(b.what)
		o.append_array(b.c); o.append_array(b.h); o.append_array(b.m); o.append(b.r); o.append(kinds.find(b.what))
	return o
static func town(g: MapGround, b: MapBlocks, look: Dictionary) -> TownMap:
	var t := TownMap.new(); var number := {}; var hung := []; var chunk := {}
	t.look = look.duplicate(); t.look.merge({"styleIds": b.plan.order, "fin": b.plan.finishes, "styles": b.plan.styles, "bridges": g.plan.bridges, "wide": b.width, "rows": b.rows}); t.tops = b.tops; t.lines = g.lines; t.paving = g.paving
	for i in b.walls.size(): number[b.walls[i]] = i
	t.kinds = PackedStringArray(); var kinds := PackedStringArray(); t.walls = pack(b.walls, kinds); t.kinds = kinds
	for k: Vector2i in b.chunks:
		for i in 2:
			var S: MapBlocks.Site = b.chunks[k][i]
			if not S.soup.n: continue
			var ix := S.soup.ix.to_byte_array(); var wide := 4 if S.soup.n > 65535 else 2; chunk[S] = t.chunks.size(); t.chunks.append({"mesh": S.soup.build(), "ix": ix if wide == 4 else City._short(ix), "wide": wide, "fine": i == 1, "x": (k.x + 0.5) * MapBlocks.CHUNK, "z": (k.y + 0.5) * MapBlocks.CHUNK})
	var by_number := func(w: Colliders.Box) -> int: return number[w]
	for s: Dictionary in b.shells:
		var o := s.duplicate(); o.vols = []; t.shells.append(o)
		for f: Dictionary in s.vols:
			var spans := []
			for q: Array in f.spans:
				if q[2] > q[1] and chunk.has(q[0]): spans.append([chunk[q[0]], q[1], q[2]])
			var ledge := []
			for q: Array in f.hung: ledge.append([hung.size(), q[1]]); hung.append(q[0])
			o.vols.append({"v": f.v, "at": f.at, "extra": PackedInt32Array(f.extra.map(by_number)), "own": PackedInt32Array(f.own.map(by_number)), "hung": ledge, "spans": spans})
	kinds = PackedStringArray(); t.hung = pack(hung, kinds); t.hung_kinds = kinds; return t
static func war(b: MapBlocks, zones: Array) -> WarMap:
	var a := MapScars.new(b, zones); var m := WarMap.new(); var all := []
	for s in a.shells:
		m.heaps.append(s.heap); var l := []; m.stacks.append(l)
		for f: CityMesh.Floors in s.vols: l.append({"state": f.state, "soot": f.soot, "open": PackedInt32Array(f.open.keys()), "walls": f.boxes.size()}); all.append_array(f.boxes)
	for id: int in a.rooms: m.rooms[id] = (a.rooms[id] as CityMesh.Soup).build()
	var kinds := PackedStringArray(); m.walls = pack(all, kinds); m.kinds = kinds; return m
## The houses. to: the folder for their packed pieces
static func street(b: MapBlocks, models: Dictionary, to: String) -> StreetMap:
	var T := MapStreet.new(models.parts); var m := StreetMap.new(); T.squares(); m.roofs = PackedStringArray(["tile", "mansard", "flat"])
	for k: String in models.parts: m.parts[k] = HouseSkin.of(models.parts[k]).mesh(true)
	for id: String in ["hatch", "estate"]: m.parts[id + "/3/solid"] = T.car(T.models[id + "/2/solid"]).mesh(true)
	m.ids = PackedStringArray(T.ids); m.marks = T.marks().mesh(); var n: int = T.plan.fronts.size(); m.spans.resize(n * 2)
	for c: Dictionary in T.cells:
		var S: HouseSkin = c.skin; var was := 0
		for k in c.houses.size(): m.spans[c.houses[k] * 2] = was; was = c.ends[k]; m.spans[c.houses[k] * 2 + 1] = was
		m.squares.append({"x": c.x, "z": c.z, "houses": PackedInt32Array(c.houses), "mesh": S.mesh() if S.n else null, "ix": S.faces(S.n > 65535), "wide": 4 if S.n > 65535 else 2})
	_things(b, T, m); _whole(T, models, m)
	# Each house takes a fiftieth of a second, so they are made several at once
	var t := Time.get_ticks_msec(); var packed := []; packed.resize(n); var info := []; info.resize(n)
	var job := func(i: int) -> void: var h := StreetHouse.new(T.plan.fronts[i]); var p := T.piece(T.plan.fronts[i], h); info[i] = [h, p.size()]; packed[i] = p.compress(FileAccess.COMPRESSION_ZSTD)
	WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(job, n, maxi(1, OS.get_processor_count() - 2)))
	print("  houses: %.1f s" % ((Time.get_ticks_msec() - t) / 1000.0)); var files := {}; m.pieces.resize(n * 4); m.starts.resize(n)
	for i in n:
		var q: Dictionary = T.plan.fronts[i]; var h: StreetHouse = info[i][0]; m.houses.append_array([q.id, q.x, q.z, q.yaw, q.w, q.d, h.top, q.seed, q.front.get("tile", 0x6a4f44), 0]); m.starts[i] = m.bodies.size(); m.bodies.append_array([h.w, h.d, h.eave, m.roofs.find(h.f.roof), h.top - h.eave, h.fl.size()]); m.bodies.append_array(h.fl); m.bodies.append(h.faces.size())
		for F in h.faces:
			m.bodies.append_array([F.x, F.z, F.yaw, F.w, F.y0, F.holes.size()])
			for o: Array in F.holes: m.bodies.append_array(o)
		(files.get_or_add("%d_%d" % [floori(q.x / MapStreet.PER_FILE), floori(q.z / MapStreet.PER_FILE)], []) as Array).append(i)
	for name: String in files:
		var f := FileAccess.open("%s/street_%s.bin" % [to, name], FileAccess.WRITE)
		for i: int in files[name]: m.pieces[i * 4] = m.files.size(); m.pieces[i * 4 + 1] = f.get_position(); m.pieces[i * 4 + 2] = packed[i].size(); m.pieces[i * 4 + 3] = info[i][1]; f.store_buffer(packed[i])
		f.close(); m.files.append(name)
	return m
## What stands about, each with the wall that stops a drone there
static func _things(b: MapBlocks, T: MapStreet, m: StreetMap) -> void:
	var near := {}; var names := []
	for i in b.plan.solids.size(): var w: Colliders.Box = b.walls[b.first_solid + i]; (near.get_or_add(Vector2i(floori(w.c[0] / 2), floori(w.c[2] / 2)), []) as Array).append(b.first_solid + i)
	for s: Dictionary in T.things:
		if not s.id in names: names.append(s.id)
		var wall := -1
		if s.loose:
			for e: Vector2i in [Vector2i(0, 0), Vector2i(0, 1), Vector2i(0, -1), Vector2i(1, 0), Vector2i(-1, 0), Vector2i(1, 1), Vector2i(-1, -1), Vector2i(1, -1), Vector2i(-1, 1)]:
				for k: int in near.get(Vector2i(floori(s.x / 2), floori(s.z / 2)) + e, []):
					if wall < 0 and CityMesh.hyp(b.walls[k].c[0] - s.x, b.walls[k].c[2] - s.z) < 0.6: wall = k
		m.things.append_array([names.find(s.id), s.cell, int(s.loose), s.x, s.y, s.z, s.yaw, s.s, s.a, s.b, wall, 0])
	m.names = PackedStringArray(names)
static func _whole(T: MapStreet, models: Dictionary, m: StreetMap) -> void:
	for h: Dictionary in T.plan.whole:
		var fam: bool = h.house == "family"; var w := 10.6 if fam else 10.0; var d := 8.6 if fam else 11.0; var eave := 4.25 if fam else 13.6; var faces := MapStreet.openings(w, d, eave, models[h.house + "-0"].glass); var lods := []
		if not fam: faces[0].holes.append([3.7, 6.3, 0.0, 3.55])
		for k in 3: var r: Dictionary = models["%s-%d" % [h.house, k]]; lods.append([HouseSkin.of(r.solid).mesh(), HouseSkin.of(r.glass).mesh() if r.has("glass") else null])
		m.models.append({"id": int(h.id), "x": h.x, "y": h.y, "z": h.z, "yaw": h.yaw, "lods": lods, "tile": 0x8a4a34, "body": {"w": w, "d": d, "eave": eave, "roof": "tile", "rise": 4.6 if fam else 5.3, "floors": [2.75, 1.5] if fam else [3.9, 3.35, 3.2, 3.15], "faces": faces}})
