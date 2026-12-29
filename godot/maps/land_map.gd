class_name LandMap
extends Resource
## One finished map, made ahead of time by maps/make.gd and read by the game as it is
@export var id := ""
@export var layout: Dictionary ## maps/<id>.json, as it was when this was made
@export var height_tight: PackedByteArray
@export var cover_tight: PackedByteArray
var height: PackedFloat32Array: ## 2049 each way, a metre apart
	get: return Tight.unpack(height_tight).to_float32_array()
	set(f): height_tight = Tight.pack(f.to_byte_array(), 2049)
var cover: PackedByteArray: ## dirt track, mud, dry grass, forest floor for every metre
	get: return Tight.unpack(cover_tight)
	set(b): cover_tight = Tight.pack(b, 2048)
@export var horizon: ArrayMesh ## the land past the edge
@export var trees: PackedFloat64Array ## eight numbers each, see MapTrees
@export var roads: Array ## {pts, width, paved}, a point about every 2 m
@export var props: Dictionary ## model -> [Transform3D, ...]
@export var wires: PackedVector3Array ## power lines, two points each
# What is built: see MapKit
@export var built: Dictionary[String, Array] ## material -> the corners of everything made of it, as for add_surface_from_arrays
@export var mats: PackedStringArray
@export var parts: PackedFloat64Array
@export var owned: PackedInt32Array
@export var walls: PackedFloat64Array
@export var kinds: PackedStringArray
@export var frames: PackedFloat64Array
@export var floors: PackedFloat64Array
@export var tags: Dictionary
@export var homes: PackedInt32Array
