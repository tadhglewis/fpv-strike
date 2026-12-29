class_name CityMirror
extends Resource
## What the windows of Kesten show under one sky
@export var sides_tight: Array[PackedByteArray]
@export var strip_tight: PackedByteArray
const N := 512; const WIDE := 2048
var sides: Array[Image]
var strip: Image ## all round from the middle of the old town, for its shop windows
func pack() -> void: sides_tight.assign(sides.map(Tight.light)); strip_tight = Tight.pack(strip.get_data(), WIDE * 2)
func unpack() -> CityMirror:
	sides.assign(sides_tight.map(func(b: PackedByteArray) -> Image: return Tight.lit(b, N))); var s := Tight.unpack(strip_tight); strip = Image.create_from_data(WIDE, s.size() / 8 / WIDE, false, Image.FORMAT_RGBAH, s); return self
