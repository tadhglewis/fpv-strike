class_name SoundSet
extends Resource
## Finished sounds by name, several takes of each: baked/sound/takes.res and voices.res
@export var all: Dictionary[String, Array] ## of AudioStreamWAV
@export var even: Dictionary[String, float] ## how much louder or softer a voice is played, so they all match
