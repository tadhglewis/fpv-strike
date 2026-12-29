#!/bin/sh
# Holds the game's rules against the recordings in godot/test, one check at a time: sh tools/godot/test.sh [check ...], for example: golden "driving 1/4" "battle convoy-fine"
cd "$(dirname "$0")/../.." || exit 1
if [ $# = 0 ]; then
  set -- golden course coach input progress replay sound world combat unit craft figure "driving 1/4" "driving 2/4" "driving 3/4" "driving 4/4" city
  for f in godot/test/golden-battle-*.json; do n=$(basename "$f" .json); set -- "$@" "battle ${n#golden-battle-}"; done
fi
bad=0
for t; do
  name=${t%% *}; rest=${t#"$name"}
  if out=$(python3 tools/godot/gd.py 150 --headless --path godot -s "test/$name.gd" ${rest:+-- $rest} </dev/null 2>&1); then echo "ok    $t"; else bad=1; echo "FAIL  $t"; echo "$out" | grep -v "^load\|WARN\|   at:\|Godot Engine\|^$" | tail -12; fi
done
exit $bad
