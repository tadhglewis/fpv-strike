class_name Mats
## Builds every material from the exported description, and keeps the shared values (sun, haze, wind, shadow map) in step across all of them.

var all: Array[ShaderMaterial] = []
var root := ""
var tex := {}
## Kept from one map to the next: the same shader need not be compiled twice, which takes most of the time a map takes to load
static var codes := {}

static func include(name: String) -> String:
	return "#include \"res://world/shaders/%s.gdshaderinc\"\n" % name

func add(code_key: String, code: String) -> ShaderMaterial:
	if not codes.has(code_key):
		var s := Shader.new(); s.code = code; codes[code_key] = s
	var m := ShaderMaterial.new(); m.shader = codes[code_key]; all.append(m); return m

func file(path: String) -> ShaderMaterial:
	if not codes.has(path): codes[path] = load("res://world/shaders/%s.gdshader" % path)
	var m := ShaderMaterial.new(); m.shader = codes[path]; all.append(m); return m

var shared := {}
## Sent once for every shader: these change every frame, and setting them on each material would send every material again
const EVERYWHERE := ["uTime", "uLook", "uEye", "shadowM"]
func share(k: String, v: Variant) -> void:
	if k in EVERYWHERE: RenderingServer.global_shader_parameter_set(k, v); return
	shared[k] = v
	for m in all: m.set_shader_parameter(k, v)
## For materials made after the values were first handed out
func share_again() -> void:
	for k in shared: share(k, shared[k])

## A stored picture. sharp: never shown smaller than it is, so it needs no smaller copies
func image(id: String, sharp := false) -> Image:
	var i: Image = Store.image(id)
	if not sharp and not i.has_mipmaps(): i.generate_mipmaps()
	return i
func picture(p: Variant) -> Texture2D:
	if p == null: return null
	var id: String = p.id
	if not tex.has(id): tex[id] = ImageTexture.create_from_image(image(id))
	return tex[id]
## Several pictures of one size as the layers of one
func stack(ids: Array) -> Texture2DArray:
	var l: Array[Image] = []
	for id in ids: l.append(image(id))
	var t := Texture2DArray.new(); t.create_from_images(l); return t

const WEAR := {"building": ["WEATHER", "WR"], "sheet": ["WEATHER", "SHEET", "WR"], "roof": ["WEATHER", "ROOF", "WR"], "camo": ["CAMO", "WR"], "dusty": ["DUSTY", "WR"], "burnt": ["BURNT", "WR"]}

## A surface of one colour or picture, with whatever else is different about it
static func plain(c: Color, rough: float, more := {}) -> Dictionary:
	var l := c.srgb_to_linear(); var o := {"key": "", "color": [l.r, l.g, l.b], "rough": rough, "metal": 0.0, "emissive": [0, 0, 0], "opacity": 1.0, "transparent": false, "cut": 0.0, "two": false, "vcol": false, "coat": 0.0, "coatRough": 0.0, "normalScale": [1, 1], "map": null, "normal": null, "rmap": null, "mmap": null, "aomap": null}; o.merge(more, true); return o
## d: what it is like; more: extra switches such as TREE and LEAF
func surface(d: Dictionary, more: Array = []) -> ShaderMaterial:
	var f: Array = more.duplicate()
	if d.map != null: f.append("MAP")
	if d.normal != null: f.append("NOR")
	if d.rmap != null or d.mmap != null: f.append("ARM")
	if d.aomap != null: f.append("AO")
	if d.vcol: f.append("VCOL")
	if d.cut > 0.0: f.append("CUT")
	if d.two: f.append("TWO")
	if d.transparent: f.append("GLASSY")
	for k in WEAR:
		if String(d.key).begins_with("w" + k): f.append_array(WEAR[k])
	var mode := "unshaded" + (", cull_disabled" if d.two else ", cull_back") + (", blend_mix, depth_draw_never" if d.transparent else "")
	var code := "shader_type spatial;\nrender_mode %s;\n" % mode
	for x in f: code += "#define %s\n" % x
	var m := add("s" + mode + ",".join(f), code + include("surface"))
	m.set_shader_parameter("color", Vector3(d.color[0], d.color[1], d.color[2])); m.set_shader_parameter("rough", d.rough); m.set_shader_parameter("metal", d.metal); m.set_shader_parameter("cut", d.cut); m.set_shader_parameter("opacity", d.opacity if d.transparent else 1.0)
	m.set_shader_parameter("coat", d.coat); m.set_shader_parameter("coatRough", d.coatRough); m.set_shader_parameter("nScale", Vector2(d.normalScale[0], d.normalScale[1])); m.set_shader_parameter("emissive", Vector3(d.emissive[0], d.emissive[1], d.emissive[2]))
	var any: Variant = d.map if d.map != null else (d.normal if d.normal != null else d.rmap)
	if any != null: m.set_shader_parameter("rep", Vector2(any.repeat[0], any.repeat[1])); m.set_shader_parameter("flip", 1.0 if any.flip else 0.0)
	for p in [["tMap", d.map], ["tNor", d.normal], ["tArm", d.rmap if d.rmap != null else d.mmap]]:
		if p[1] != null: m.set_shader_parameter(p[0], picture(p[1]))
	return m

func caster(two: bool, map: Texture2D = null, cut := 0.0, tree_h := 0.0) -> ShaderMaterial:
	# One-sided things cast from their far side, which keeps lit faces clean
	var mode := "unshaded, " + ("cull_disabled" if two else "cull_front")
	var m := add("c" + mode + str(map != null), "shader_type spatial;\nrender_mode %s;\n%s%s" % [mode, "#define CUT\n" if map else "", include("caster")])
	if map: m.set_shader_parameter("tMap", map); m.set_shader_parameter("cut", cut)
	m.set_shader_parameter("treeH", tree_h); return m
