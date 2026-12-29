class_name SkyLight
extends Resource
## One sky and everything lit by it, made by maps/sky.gd
@export var pictures := "" ## the file with its SkyPhoto: sky/<pictures>.res
@export var sun_dir: Vector3; @export var sun_color: Vector3; @export var sun_power: float
@export var disc_dir: Vector3; @export var disc_color: Vector3 ## the sun as it is seen; none under cloud
@export var ambient: Vector3; @export var fog: Vector3; @export var haze: float
@export var fill: float; @export var back: float; @export var exposure: float; @export var gain: float; @export var tint: Vector3; @export var sat: float
