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
## Light in a photograph, which is saved with nine bits a colour and a shared power of two
static func light(i: Image) -> PackedByteArray: var c: Image = i.duplicate(); c.convert(Image.FORMAT_RGBE9995); return pack(c.get_data(), c.get_width())
static func lit(b: PackedByteArray, wide: int) -> Image: var d := unpack(b); return Image.create_from_data(wide, d.size() / 4 / wide, false, Image.FORMAT_RGBE9995, d)
## A picture in half floats, eight bytes a dot, exactly as it is: red and green above, blue and alpha below, because neighbours have to be alike to be stored small
static func halves(i: Image) -> PackedByteArray:
	var w := i.get_width(); var n := i.get_height(); var all := Image.create_from_data(w * 2, n, false, Image.FORMAT_RGBA8, i.get_data()); var out := Image.create_empty(w, n * 2, false, Image.FORMAT_RGBA8)
	for x in w: out.blit_rect(all, Rect2i(x * 2, 0, 1, n), Vector2i(x, 0)); out.blit_rect(all, Rect2i(x * 2 + 1, 0, 1, n), Vector2i(x, n))
	var b := pack(out.get_data(), w)
	if whole(b, w).get_data() != i.get_data(): push_error("Could not save half floats as a picture: they came back different")
	return b
static func whole(b: PackedByteArray, w: int) -> Image:
	var d := unpack(b); var n := d.size() / 8 / w; var all := Image.create_from_data(w, n * 2, false, Image.FORMAT_RGBA8, d); var out := Image.create_empty(w * 2, n, false, Image.FORMAT_RGBA8)
	for x in w: out.blit_rect(all, Rect2i(x, 0, 1, n), Vector2i(x * 2, 0)); out.blit_rect(all, Rect2i(x, n, 1, n), Vector2i(x * 2 + 1, 0))
	return Image.create_from_data(w, n, false, Image.FORMAT_RGBAH, out.get_data())
