class_name Gear
extends Node3D
## The gates of one course, stood on the map. The one to fly next is lit.
var w: BakedMap
var boxes: Array = []
var lights: Array = []
var lit: ShaderMaterial
var dark: ShaderMaterial
var next := -2
var mown: Array = [] # [place, how high the grass was]

func _init(map: BakedMap, id: String, start: Variant) -> void:
	w = map; var s: CourseGear = Store.res("%s/%s.res" % [w.id, id]); var prints: CoursePrints = Store.res("gear/prints.res"); var M := w.mats
	for k in prints.all: M.tex["gear-" + k] = ImageTexture.create_from_image(prints.all[k])
	var cloth := {"heads": 0.82, "side": 0.82, "vinyl": 0.38, "sail": 0.85, "pad": 0.8}; var made := func(k: String) -> ShaderMaterial: return M.surface(Mats.plain(Color.WHITE, cloth[k], {"map": {"id": "gear-" + k, "flip": false, "repeat": [1, 1]}, "two": k == "sail"}))
	for k in s.made:
		if cloth.has(k): w.show_mesh(s.made[k], made.call(k), Transform3D(), self, true, k == "sail")
		else: w.show_building(s.made[k], k, self)
	if s.pad: w.show_mesh(s.pad, M.surface(Mats.plain(Color("222426"), 0.9)), s.pad_at, self); w.show_mesh(s.pad_top, made.call("pad"), s.pad_at, self, false)
	dark = M.surface(Mats.plain(Color("c9cdca"), 0.35)); lit = M.surface(Mats.plain(Color("9dffb0"), 0.35, {"emissive": Color("25ff52").srgb_to_linear() * (2.6 / w.light.exposure)}))
	for l in s.lights: lights.append(w.show_mesh(l, dark, Transform3D(), self, false) if l else null)
	boxes = BakedMap.boxes_from(s.walls, s.kinds); w.add_child(self); M.share_again()
	for b in boxes: w.grid.add(b)
	if start != null: _mow(start.x, start.z)
## Somebody has cut the grass where you take off
func _mow(x: float, z: float) -> void:
	for j in range(-6, 7):
		for i in range(-6, 7):
			var d := sqrt(i * i + j * j); var at := Vector2i(roundi(x) + 1024 + i, roundi(z) + 1024 + j)
			if d > 6 or not Rect2i(0, 0, 2048, 2048).has_point(at): continue
			var c := w.aux.get_pixelv(at); mown.append([at, c.b]); c.b = floorf(c.b * 255 * clampf((d - 3.5) / 2.5, 0, 1)) / 255; w.aux.set_pixelv(at, c)
	_sent()
func _sent() -> void: w.aux.generate_mipmaps(); w.aux_tex.update(w.aux)
func show_next(i: int) -> void:
	if i == next: return
	next = i
	for k in lights.size():
		if lights[k]: lights[k].material_override = lit if k == i else dark
func dispose() -> void:
	for q in mown: var c := w.aux.get_pixelv(q[0]); c.b = q[1]; w.aux.set_pixelv(q[0], c)
	if mown: _sent()
	for b in boxes: w.grid.remove(b)
	queue_free()
