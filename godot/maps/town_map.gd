class_name TownMap
extends Resource
## What the four maps of Kesten share, made ahead of time by maps/make.gd: its large buildings, everything solid, and what lies on its ground
@export var look: Dictionary ## styles, finishes, their colours and pictures, bridges, and how large the map of damage is
@export var chunks: Array ## {mesh, ix: its triangles, wide: bytes for each corner of them, fine: only drawn close by, x, z}
@export var shells: Array ## {id, x, z, r, seed, home, made, cells, vols: [{v, at, extra, own: walls by number, hung: [[wall, bay]], spans: [[chunk, from, to]]}]}
@export var walls: PackedFloat64Array ## as in LandMap
@export var kinds: PackedStringArray
@export var hung: PackedFloat64Array ## walls that go with one bay of a building
@export var hung_kinds: PackedStringArray
@export var tops: PackedFloat32Array ## how high the town stands, every 2 m
@export var lines: PackedByteArray ## where the kerbs and lines of the streets are, a dot a metre
@export var paving: PackedByteArray ## what the ground is paved with
