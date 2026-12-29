class_name Tight
## Numbers laid out as a picture, four bytes a dot, and stored as a lossless WebP: that finds what a dot has in common with its neighbours, which Godot's own packing of files cannot. Every byte comes back as it was.
static func pack(raw: PackedByteArray, wide: int) -> PackedByteArray:
	ProjectSettings.set_setting("rendering/textures/webp_compression/lossless_compression_factor", 75); ProjectSettings.set_setting("rendering/textures/webp_compression/compression_method", 4)
	var b := Image.create_from_data(wide, raw.size() / 4 / wide, false, Image.FORMAT_RGBA8, raw).save_webp_to_buffer(false)
	if unpack(b) != raw: push_error("Could not save numbers as a picture: they came back different")
	return b
static func unpack(b: PackedByteArray) -> PackedByteArray:
	if b.is_empty(): return b
	var i := Image.new(); i.load_webp_from_buffer(b); i.convert(Image.FORMAT_RGBA8); return i.get_data() # one that is solid all over comes back without its fourth byte
## Light in a photograph: nine bits a colour and a shared power of two, which is finer than a screen can show
static func light(i: Image) -> PackedByteArray: var c: Image = i.duplicate(); c.convert(Image.FORMAT_RGBE9995); return pack(c.get_data(), c.get_width())
static func lit(b: PackedByteArray, wide: int) -> Image: var d := unpack(b); return Image.create_from_data(wide, d.size() / 4 / wide, false, Image.FORMAT_RGBE9995, d)
