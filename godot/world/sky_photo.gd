class_name SkyPhoto
extends Resource
## The pictures of a sky, made by maps/sky.gd. Day and night share theirs: night is the same photo with less light.
@export var photo_wide := 0
@export var photo_tight: PackedByteArray
@export var mirror_wide := 0
@export var mirror_tight: PackedByteArray
var photo: Image: ## without its sun, top row first
	get: return Tight.lit(photo_tight, photo_wide)
	set(i): photo_wide = i.get_width(); photo_tight = Tight.light(i)
var mirror: Image: ## what surfaces reflect, sharp to blurred
	get: return Tight.whole(mirror_tight, mirror_wide)
	set(i): mirror_wide = i.get_width(); mirror_tight = Tight.halves(i)
