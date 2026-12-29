class_name CourseGear
extends Resource
## Everything standing on one race course, made by maps/gear.gd
@export var made: Dictionary[String, ArrayMesh] ## material, or name of a print -> all of it on the course
@export var lights: Array[ArrayMesh] ## the light tube of each gate
@export var walls: PackedFloat64Array; @export var kinds: PackedStringArray
@export var pad: ArrayMesh; @export var pad_top: ArrayMesh; @export var pad_at: Transform3D
