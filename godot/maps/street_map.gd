class_name StreetMap
extends Resource
## The houses of Kesten and what stands in its streets. Close up each house is a packed piece in one of the files city/street_<x>_<z>.bin.
@export var parts: Dictionary ## "win-old/0/solid" -> ArrayMesh: shared models, at each distance
@export var ids: PackedStringArray ## the names of those, as the packed pieces number them
@export var houses: PackedFloat64Array ## ten numbers each: plot, x, z, turn, width, depth, height, seed, colour of its tiles, spare
@export var roofs: PackedStringArray
@export var files: PackedStringArray
@export var pieces: PackedInt32Array ## for each house: file, where in it, packed size, whole size
@export var spans: PackedInt32Array ## for each house: from and to among the triangles of its square
@export var starts: PackedInt32Array ## for each house: where its walls and openings begin
@export var bodies: PackedFloat64Array
@export var squares: Array ## {x, z, houses, mesh, ix, wide}: all of 256 m as seen from far
@export var marks: ArrayMesh ## lines painted on the ground
@export var names: PackedStringArray
@export var things: PackedFloat64Array ## what stands about, twelve numbers each: name, square, whether a blast moves it, x, y, z, turn, size, its two colours, its wall (-1: none), spare
@export var models: Array ## houses modelled as a whole: {id, x, y, z, yaw, lods: [[solid, glass]], body, tile}
