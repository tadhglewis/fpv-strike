class_name Lesson
## The steps of a flying lesson, one after another.
var stages: Array
var i := 0
var done: Array = []
var prog: Array = []
var state := ""
var t := 0.0
func _init(s: Array) -> void: stages = s; _enter(0)
var stage: Dictionary: get = _stage
func _stage() -> Dictionary: return stages[i]
func _enter(n: int) -> void:
	i = n; t = 0.0; done = []; prog = []
	for q in stages[n].goals: done.append(false); prog.append(0.0)
func _advance(then: String) -> void:
	var id: String = then if then != "" else stage.get("next", ""); var n := i + 1
	if id != "":
		n = -1
		for k in stages.size():
			if stages[k].id == id: n = k
	if id == "win" or n >= stages.size() or n < 0: state = "win"
	else: _enter(n)
func goal_text(k: int) -> String: return stage.goals[k].text + ("" if done[k] or prog[k] <= 0 else " %d%%" % Freestyle.rnd(prog[k] * 100))
func update(f: Flying, dt: float) -> void:
	if state != "": return
	t += dt; var goals: Array = stage.goals; var need := 0; var met := 0; var then := ""
	for k in goals.size():
		if not done[k]:
			prog[k] = f.skill(goals[k], dt)
			if prog[k] >= 1.0:
				done[k] = true; f.g.score += 100; f.g.sound("beep", [1700, 0.12])
				if then == "": then = goals[k].get("then", "")
		if not goals[k].get("extra", false): need += 1; met += int(done[k])
	if need and (met > 0 if stage.get("any", false) else met >= need): _advance(then)
