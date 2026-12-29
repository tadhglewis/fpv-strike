#!/bin/sh
# Holds the game's rules against the recordings in godot/test, one check at a time: sh tools/godot/test.sh [check ...], for example: golden "driving 1/4" "battle convoy-fine"
cd "$(dirname "$0")/../.." || exit 1
if [ $# = 0 ]; then
  set -- golden course coach input progress replay sound world combat unit craft figure "driving 1/4" "driving 2/4" "driving 3/4" "driving 4/4" city
  for f in godot/test/golden-battle-*.json; do n=$(basename "$f" .json); set -- "$@" "battle ${n#golden-battle-}"; done
fi
bad=0; known=",city,battle pickup,battle pickup-fine,"
for t; do
  name=${t%% *}; rest=${t#"$name"}
  out=$(python3 tools/godot/gd.py 170 --headless --path godot -s "test/$name.gd" ${rest:+-- $rest} </dev/null 2>&1)
  # only what the check itself says counts: Godot being stopped or going wrong is no pass
  if echo "$out" | grep -q "ALL MATCH" && ! echo "$out" | grep -q "SCRIPT ERROR\|CUT SHORT"; then echo "ok    $t"; elif echo "$known" | grep -q ",$t," && echo "$out" | grep -q "differ" && ! echo "$out" | grep -q "SCRIPT ERROR\|CUT SHORT"; then echo "known $t: differs from the first version, see godot/NATIVE.md"; else bad=1; echo "FAIL  $t"; echo "$out" | grep -v "^load\|WARN\|   at:\|Godot Engine\|leaked\|^$" | tail -12 | cut -c1-300; fi
done
exit $bad
