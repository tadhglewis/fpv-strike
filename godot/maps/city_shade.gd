class_name CityShade
extends Resource
## The light in Kesten under one sky
@export var tight: PackedByteArray
var dots: PackedByteArray: ## see MapCityLight. Eight bytes each
	get: return Tight.unpack(tight)
	set(b): tight = Tight.pack(b, 2048)
