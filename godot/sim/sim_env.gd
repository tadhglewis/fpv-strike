class_name SimEnv
## What the drone flies in. The game overrides ground() and collide().

var wind: Array[float] = [0.0, 0.0, 0.0]
var gust := 0.0


func ground(_x: float, _z: float) -> float:
	return 0.0


## A Contact, or null when nothing is touched
func collide(_x: float, _y: float, _z: float, _r: float) -> Contact:
	return null


class Contact:
	var nx: float
	var ny: float
	var nz: float
	var depth: float
	var what := "object"
	var ref: Variant = null
	func _init(x: float, y: float, z: float, d: float, w := "object", r: Variant = null) -> void:
		nx = x; ny = y; nz = z; depth = d; what = w; ref = r
