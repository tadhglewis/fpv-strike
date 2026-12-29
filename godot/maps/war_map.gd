class_name WarMap
extends Resource
## What the war had done to Kesten when a mission begins
@export var stacks: Array ## for each building, for each stack of storeys: {state, soot, open: storeys, walls: how many of those below}
@export var heaps: Array ## for each building: where rubble lies
@export var rooms: Dictionary ## building -> ArrayMesh: storeys that lie open
@export var walls: PackedFloat64Array ## what stops a drone at each stack, one after another
@export var kinds: PackedStringArray
