class_name CityMirror
extends Resource
## What the windows of Kesten show under one sky
@export var sides_tight: Array[PackedByteArray]
@export var strip_tight: PackedByteArray
const N := 512; const WIDE := 2048
var sides: Array[Image]
var strip: Image ## all round from the middle of the old town, for its shop windows
func pack() -> void: sides_tight.assign(sides.map(Tight.halves)); strip_tight = Tight.halves(strip)
func unpack() -> CityMirror: sides.assign(sides_tight.map(func(b: PackedByteArray) -> Image: return Tight.whole(b, N))); strip = Tight.whole(strip_tight, WIDE); return self
