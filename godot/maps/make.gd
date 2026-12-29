extends SceneTree
## Makes finished maps out of their layouts: Godot --headless --path godot -s maps/make.gd -- [map ...]
## Run it again after changing anything in maps/. It takes about half a minute a map and writes baked/<map>/land.res and one shade-<sky>.res for each sky.
const SKIES := ["day", "sunset", "overcast", "night"]
func _init() -> void:
	var t := Time.get_ticks_msec()
	for id in OS.get_cmdline_user_args():
		if id.begins_with("sky"): # sky-day, or sky-day-low
			var q := id.split("-"); var sky := MapSky.new(); _save(sky.made(q[1], q.size() > 2), "res://baked/sky/%s.res" % id.trim_prefix("sky-"))
			if sky.pictures: _save(sky.pictures, "res://baked/sky/%s-photo.res" % id.trim_prefix("sky-"))
			print("%s: %.1f s" % [id, (Time.get_ticks_msec() - t) / 1000.0]); t = Time.get_ticks_msec(); continue
		if id == "lists": # only what has to be downloaded, after changing models or pictures
			for f in DirAccess.get_directories_at("res://baked"):
				if FileAccess.file_exists("res://baked/%s/land.res" % f): var l: LandMap = load("res://baked/%s/land.res" % f); l.id = f; print(f); _lists(l)
			_war_lists(); continue
		if id == "courses": _courses(); print("courses: %.1f s" % ((Time.get_ticks_msec() - t) / 1000.0)); t = Time.get_ticks_msec(); continue
		if id in ["town", "street"]: _shared(id); print("%s: %.1f s" % [id, (Time.get_ticks_msec() - t) / 1000.0]); t = Time.get_ticks_msec(); continue
		var m := LandMap.new(); var g := MapGround.new(id); m.id = id; m.layout = g.map.duplicate(); m.layout.erase("town"); m.layout.erase("fences"); m.height = g.h; m.cover = g.cover; m.roads = g.roads
		var a := g.horizon(); m.horizon = ArrayMesh.new(); m.horizon.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
		m.trees = MapTrees.new(g, JSON.parse_string(FileAccess.get_file_as_string("res://maps/trees.json"))).all; var b := MapBuildings.new(g); var k := b.k; m.wires = b.wires; m.tags = b.tags; m.homes = PackedInt32Array(b.homes)
		for mat in k.mats: m.built[mat] = k.skins[mat].arrays()
		m.mats = PackedStringArray(k.mats); m.parts = k.parts; m.owned = k.owned; m.frames = k.frames; m.floors = PackedFloat64Array(k.floors); var loose := MapProps.new(g); loose.walls(k); m.walls = k.walls; m.kinds = PackedStringArray(k.kinds)
		for p: String in loose.spots: m.props[p] = loose.spots[p].map(func(q: Array) -> Transform3D: return loose.spot(p, q))
		var dir := "res://baked/%s/" % id; DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(dir)); _save(m, dir + "land.res")
		for sky: String in SKIES:
			var s := LandShade.new(); var L: SkyLight = Store.res("sky/" + sky + ".res"); var q := MapTrees.shade(m.trees, L.sun_dir, b.shades); var ground := g.growth.duplicate()
			for i in q.size(): ground[i * 4] = q[i]
			s.ground = ground
			_save(s, dir + "shade-%s.res" % sky)
		if m.layout.has("city"): _city(m, MapBlocks.new(g), dir)
		_lists(m)
		print("%s: %d trees, %d parts, %d walls, %.1f s" % [id, m.trees.size() / 8, k.part_count, k.wall_count, (Time.get_ticks_msec() - t) / 1000.0]); t = Time.get_ticks_msec()
	quit()
## The gear of every race, stood on finished ground. Run maps/prints.gd first if what is printed on it has changed.
func _courses() -> void:
	var on := {}
	for m: Dictionary in JSON.parse_string(FileAccess.get_file_as_string("res://data/fly.json")).missions:
		if not m.has("course"): continue
		if not on.has(m.map): on[m.map] = MapGround.new(m.map)
		var g: MapGround = on[m.map]; var to := "%s/%s.res" % [m.map, m.id]; var up := func(x: float, z: float) -> PackedFloat64Array: var a := g.height(x - 1, z) - g.height(x + 1, z); var b := g.height(x, z - 1) - g.height(x, z + 1); var l := sqrt(a * a + 4 + b * b); return PackedFloat64Array([a / l, 2 / l, b / l])
		_save(MapGear.made(m.course, g.height, up), "res://baked/" + to); var sizes := {}
		for f: String in [to, "gear/prints.res"]: sizes[f] = FileAccess.get_size("res://baked/" + f)
		var o := FileAccess.open("res://baked/%s/%s.list.json" % [m.map, m.id], FileAccess.WRITE); o.store_string(JSON.stringify(sizes)); o.close()
## What the four maps of Kesten share: "town" its large buildings and ground, "street" its houses. The maps need both before they can be flown, but not to be made.
func _shared(what: String) -> void:
	var g := MapGround.new("kesten"); var b := MapBlocks.new(g); var models: Dictionary = Store.res("city/parts.res").all
	if what == "town": _save(MapCity.town(g, b, models.look), "res://baked/city/town.res")
	else: _save(MapCity.street(b, models, "res://baked/city"), "res://baked/city/street.res")
func _city(m: LandMap, b: MapBlocks, dir: String) -> void:
	var zones: Array = m.layout.city.war; _save(MapCity.war(b, zones), dir + "war.res"); var light := MapCityLight.new(b)
	for sky: String in SKIES: var s := CityShade.new(); var L: SkyLight = Store.res("sky/" + sky + ".res"); s.dots = light.made(zones, L.sun_dir, {"night": 1.0, "sunset": 0.4}.get(sky, 0.0)); _save(s, dir + "city-%s.res" % sky)
## What has to be downloaded for a map under each sky, at each graphics setting that needs other files, with sizes
func _lists(m: LandMap) -> void:
	var look: Dictionary = Store.res(m.id + "/look.res").all; var common: Dictionary = Store.res("models/common.res").all; var wood := "models/%s.res" % look.woods; var tex := {}
	for v: Variant in [_surfaces(common, m.built.keys() + ["brick", "concrete", "wood", "steel"] + _named(common.stand) + _named(common.drones) + _named(common.nose)), common.puff, common.drones, common.nose, common.stand, m.props.keys().map(func(p: String) -> Array: return common.props[p]), Store.res(wood).all, look.outerMat if look.has("outerMat") else null, look.get("photo"), look.cover]: _pictures(v, tex)
	var ground := {}; for t: String in look.albedo + look.detail: ground["tex/%s.res" % t] = true
	for sky: String in SKIES:
		for level: String in ["", "-low", "-high"]:
			var up := "sky/" + sky + ("-low" if level == "-low" else ""); if not Store.has(up + ".res") or (level == "-high" and not look.has("high")): continue
			var all := [m.id + "/land.res", m.id + "/shade-%s.res" % sky, m.id + "/look.res", "models/common.res", wood, up + ".res", "sky/%s.res" % (Store.res(up + ".res") as SkyLight).pictures] + tex.keys()
			if m.layout.has("city"): all.append_array(["city/town.res", "city/street.res", m.id + "/war.res", m.id + "/city-%s.res" % sky, "city/mirror-%s.res" % sky]); var T: Dictionary = Store.res("city/parts.res").all.look.tex; all.append_array(([T.sign.id, T.boards.id] + T.surf + T.bump).map(func(p: String) -> String: return "tex/%s.res" % p))
			if level == "-high": all.append_array((look.high.albedo + look.high.detail).map(func(t: String) -> String: return "tex/%s.res" % t))
			else: all.append_array(ground.keys())
			var sizes := {}
			for f: String in all: sizes[f] = FileAccess.get_size(Store.home() + f)
			var o := FileAccess.open("res://baked/%s/%s%s.list.json" % [m.id, sky, level], FileAccess.WRITE); o.store_string(JSON.stringify(sizes)); o.close()
			if level == "": print("  %s: %.0f MB to download" % [sky, sizes.values().reduce(func(a: int, b: int) -> int: return a + b) / 1e6])
## Some of the shared materials: only what can be seen is downloaded. Pieces come loose in brick, concrete, wood and steel whatever the map is built of.
func _surfaces(common: Dictionary, names: Array) -> Array: return names.map(func(n: String) -> Dictionary: return common.materials[n])
## The shared materials that saved pieces ask for by name
func _named(v: Variant) -> Array:
	var out := []
	if v is Array:
		for x: Variant in v: out.append_array(_named(x))
	elif v is Dictionary:
		for k: Variant in v:
			if k is String and k == "mat" and v[k] is String: out.append(v[k])
			else: out.append_array(_named(v[k]))
	return out
func _war_lists() -> void:
	# the shared materials of vehicles, wrecks and tracks in the mud
	var worn := {}; _pictures(_surfaces(load("res://baked/models/common.res").all, ["burnt", "earth"] + load("res://baked/war/vehicles.res").all.materials.filter(func(d: Dictionary) -> bool: return d.has("name")).map(func(d: Dictionary) -> String: return d.name)), worn); _list("war/surfaces", worn.keys())
	var tex := {}; _pictures(load("res://baked/war/vehicles.res").all.materials, tex); _list("war/vehicles", ["war/vehicles.res"] + tex.keys())
	var p: Dictionary = load("res://baked/war/soldiers.res").all.pictures; _list("war/soldiers", ["war/soldiers.res"] + (p.sheet + p.normal + p.print).map(func(t: String) -> String: return "tex/%s.res" % t))
func _list(to: String, files: Array) -> void:
	var sizes := {}
	for f: String in files: sizes[f] = FileAccess.get_size("res://baked/" + f)
	var o := FileAccess.open("res://baked/%s.list.json" % to, FileAccess.WRITE); o.store_string(JSON.stringify(sizes)); o.close(); print("  %s: %.0f MB to download" % [to, sizes.values().reduce(func(a: int, b: int) -> int: return a + b) / 1e6])
func _pictures(v: Variant, to: Dictionary) -> void:
	if v is Array:
		for x: Variant in v: _pictures(x, to)
	elif v is Dictionary:
		if v.has("id") and v.has("repeat"): to["tex/%s.res" % v.id] = true
		else:
			for x: Variant in v.values(): _pictures(x, to)
func _save(r: Resource, path: String) -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path.get_base_dir()))
	var e := ResourceSaver.save(r, path) # tools/godot/pack.mjs packs it, better than Godot would
	if e: push_error("Could not save %s: %s" % [path, error_string(e)])
	else: print("  %s %.1f MB" % [path.get_file(), FileAccess.get_size(path) / 1e6])
