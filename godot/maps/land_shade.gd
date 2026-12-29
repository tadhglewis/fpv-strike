class_name LandShade
extends Resource
## The ground of a map under one sky, for every metre: how much sun gets there past trees and buildings (255 is all of it), furrows, grass, paving
@export var tight: PackedByteArray
var ground: PackedByteArray:
	get: return Tight.unpack(tight)
	set(b): tight = Tight.pack(b, 2048)
