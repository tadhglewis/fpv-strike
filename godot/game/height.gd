class_name Height
## Assist puts height before speed, as real flight controllers do. Leaning hard, a heavy drone has no thrust left to stay up on, so it leans a little less, until it has.
## Throttle in the middle keeps the height it had when it got there. Full throttle climbs, whatever the lean.
const CLIMB := 3.0 # m/s that full throttle always gets, before the lean does
var at := NAN # the height to keep, NAN while climbing or going down
var rising := 0.0 # m/s each second, smoothed
var lean := 1.0 # the share of the asked lean that it can afford

func hold(q: Drone, i: Object, dt: float) -> void:
	q.climb = 0.0
	if q.mode != "assist" or q.on_ground or not q.armed: at = NAN; lean = 1.0; rising = 0.0; return
	var vs: float = (i.throttle - 0.5) * 2.0; var up := q.v[1]; var want := vs * (9.0 if vs > 0.0 else 7.0)
	if absf(vs) < 0.06:
		if is_nan(at) and absf(up) < 0.6: at = q.p[1]
		if not is_nan(at): at = clampf(at, q.p[1] - 4.0, q.p[1] + 4.0); q.climb = clampf((at - q.p[1]) * 0.8, -1.5, 1.5)
		want = q.climb
	else: at = NAN
	var most := 0.0
	for x in q.u: most = maxf(most, x)
	rising = lerpf(rising, q.accel[1] - Drone.G, 1.0 - exp(-dt / 0.3))
	var short := minf(want, CLIMB) - up - rising # a look ahead, or it would nod
	if short < 0.0: lean -= maxf(short, -1.0) * 0.1 * dt
	elif most > 0.93: lean -= minf(short, 2.0) * 0.2 * dt
	elif most < 0.9: lean += 0.1 * dt
	lean = clampf(lean, 0.5, 1.0); i.pitch *= lean; i.roll *= lean
