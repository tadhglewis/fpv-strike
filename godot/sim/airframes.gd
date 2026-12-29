class_name Airframes
## The two drones: weight, motors, props, drag and how they answer the sticks

const ALL := {
	"strike": {
		"name": "7-inch strike", "mass": 1.25, "payload": 0.95, "wheelbase": 0.295, "inertia": [0.0088, 0.0150, 0.0098],
		"payloadInertia": [0.0040, 0.0040, 0.0010],
		"kv": 1300.0, "rMotor": 0.085, "iMax": 58.0, "propD": 0.1778, "propP": 0.1016, "ct": 0.112, "qRatio": 0.0128, "jRotor": 1.9e-5,
		"cells": 6.0, "capacity": 4.2, "rPack": 0.017, "cda": [0.026, 0.044, 0.016], "h": 0.000052, "radius": 0.17, "camTilt": 28.0, "propwash": 1.0,
		"rotors": 4, "feet": 0.045,
	},
	"dropper": {
		"name": "Six-rotor bomber", "mass": 6.4, "payload": 3.0, "wheelbase": 0.780, "inertia": [0.140, 0.225, 0.145],
		"payloadInertia": [0.022, 0.030, 0.020],
		"kv": 420.0, "rMotor": 0.055, "iMax": 65.0, "propD": 0.3302, "propP": 0.1397, "ct": 0.108, "qRatio": 0.0215, "jRotor": 2.4e-4,
		"cells": 8.0, "capacity": 16.0, "rPack": 0.011, "cda": [0.085, 0.170, 0.065], "h": 0.00026, "radius": 0.42, "camTilt": 15.0, "propwash": 0.7,
		"rotors": 6, "feet": 0.2,
	},
	"freestyle": {
		"name": "5-inch freestyle", "mass": 0.68, "payload": 0.0, "wheelbase": 0.225, "inertia": [0.0028, 0.0049, 0.0032],
		"payloadInertia": [0.0, 0.0, 0.0],
		"kv": 1950.0, "rMotor": 0.085, "iMax": 48.0, "propD": 0.1295, "propP": 0.1092, "ct": 0.125, "qRatio": 0.0118, "jRotor": 6.5e-6,
		"cells": 6.0, "capacity": 1.3, "rPack": 0.019, "cda": [0.013, 0.026, 0.009], "h": 0.000024, "radius": 0.13, "camTilt": 30.0, "propwash": 1.0,
		"rotors": 4, "feet": 0.045,
		# Above "fast" m/s of level airspeed drag grows at only "slip" of its usual rate, so the top speed is higher and everything slower flies the same.
		# Angle and assist modes top out sooner, at a speed set by the angle limit, so there it starts at "fastLean" times the root of its tangent.
		"fast": 30.0, "fastLean": 19.0, "slip": 0.4,
	},
}


static func default_tune() -> Dictionary:
	return {
		"rates": {"roll": [70.0, 670.0, 0.0], "pitch": [70.0, 670.0, 0.0], "yaw": [70.0, 600.0, 0.0]},
		"throttleMid": 0.5, "throttleExpo": 0.0, "angleLimit": 55.0, "airmode": true,
	}
