# Playtest results: the war missions

Every war mission except the practice range, played whole by four simulated pilots with the real game code: 22 missions × 4 pilots × 20 seeds, 1760 runs before the numbers were tuned and the same after. "Before" is commit f5848e9. A run is stopped after 1200 s of play. No run raised an error.

With 20 seeds a win rate is only good to about ±10 points near 90 % and ±20 points near 50 %. The seeds used for tuning are the seeds in the table, so expect fresh seeds to do slightly worse.

```
node --import tsx tools/playtest/run.ts --missions guns,last --seeds 20      # tables like the one below
node --import tsx tools/playtest/trace.ts line expert 13                     # one battle, told as it happens
PLAYTEST=all node --import tsx --test test/playtest.test.ts                  # every mission once, about 90 s of processor time
```

`npm test` plays only five of the missions (bird, hunt, needle, guns, last: 27 s of processor time), because all of them do not fit in 30 s.

## In short

- **Three missions could not be won by anybody: `race`, `guns` and `bog`.** `last` was won by a third of the good pilots and `night` by a third of the decent ones. All five can be won now.
- Doing nothing never wins a mission.
- **Not on target:** the novice still never wins `race`, `line`, `guns`, `bog`, `reaper` or `last` (the target was 15 to 40 %). Numbers that let the novice through made them too easy for the decent pilot, or were not found.
- The decent pilot is below the 65 to 90 % target in `bog` (55 %) and `depot` (60 %), and above it in `convoy`, `medevac` (both 100 %), `escort`, `patrol` and `needle` (all 95 %).
- The expert is below "nearly always" in `bog` and `reaper` (both 85 %).
- Difficulty rises from chapter to chapter for the novice, but not smoothly: `medevac` is the easiest of the first five, and the decent pilot finds `last` easier than `bog`.
- Medal times now lie near the expert's usual time, except `medevac`, `push` and `trench`, where a novice who wins is sometimes inside it as well. In the first two the helicopter and the armour set the pace, so time cannot tell the pilots apart.
- Runs are long. The decent pilot needs 10 to 15 minutes for `race`, `line`, `trench`, `guns`, `armour`, `night` and `bog`, and most of that is flying there again. In 16 of the 22 missions even the expert usually has a stretch of over 40 s in which nothing happens.

## All missions and pilots

"Won", "median win" show before → after. Everything else is after tuning. "Longest quiet" is the median over the runs of the longest stretch without a shot, a blast, a message on screen or a goal done.

| mission | par before → after | pilot | won before → after | median win, s | within par | drones used | drones left | vehicles / people lost | longest quiet, s | why it was lost (after) |
|---|---|---|---|---|---|---|---|---|---|---|
| convoy | 170 → 320 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 6.8 | 193 | The column reached the crossroads. Borova is lost. ×20 |
| convoy | 170 → 320 | novice | 5 % → **50 %** | 480 → 620 | 0 % | 8.2 | 4.4 | 0.0 / 4.5 | 100 | The column reached the crossroads. Borova is lost. ×9; The last APC got into the village. ×1 |
| convoy | 170 → 320 | decent | 70 % → **100 %** | 344 → 407 | 0 % | 7.5 | 5.5 | 0.0 / 1.0 | 70 |  |
| convoy | 170 → 320 | expert | 100 % → **100 %** | 257 → 289 | 80 % | 6.2 | 6.8 | 0.0 / 0.2 | 55 |  |
| escort | 230 → 190 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 2.0 / 0.0 | 102 | Both trucks were lost. ×20 |
| escort | 230 → 190 | novice | 40 % → **40 %** | 290 → 290 | 0 % | 4.2 | 4.4 | 1.4 / 0.8 | 34 | Both trucks were lost. ×12 |
| escort | 230 → 190 | decent | 95 % → **95 %** | 197 → 197 | 30 % | 4.8 | 3.2 | 0.2 / 0.8 | 25 | Both trucks were lost. ×1 |
| escort | 230 → 190 | expert | 100 % → **100 %** | 161 → 161 | 70 % | 4.4 | 3.6 | 0.0 / 0.8 | 65 |  |
| patrol | 330 → 400 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "drop" ×20 |
| patrol | 330 → 400 | novice | 15 % → **35 %** | 547 → 829 | 0 % | 3.0 | 9.7 | 0.2 / 1.0 | 76 | The patrol was overrun. ×8; The rescue truck was lost. ×4 |
| patrol | 330 → 400 | decent | 85 % → **95 %** | 388 → 416 | 35 % | 6.3 | 8.6 | 0.0 / 0.5 | 66 | The patrol was overrun. ×1 |
| patrol | 330 → 400 | expert | 100 % → **100 %** | 324 → 384 | 65 % | 5.3 | 9.7 | 0.0 / 0.5 | 98 |  |
| bird | 240 → 180 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.2 | 88 | The helicopter got away. ×20 |
| bird | 240 → 180 | novice | 50 % → **50 %** | 217 → 217 | 0 % | 3.0 | 3.8 | 0.0 / 0.3 | 66 | The rescue party reached the wreck. ×8; The helicopter got away. ×2 |
| bird | 240 → 180 | decent | 80 % → **80 %** | 172 → 172 | 50 % | 3.6 | 3.6 | 0.0 / 0.4 | 61 | The rescue party reached the wreck. ×4 |
| bird | 240 → 180 | expert | 100 % → **100 %** | 148 → 148 | 75 % | 3.2 | 3.8 | 0.0 / 0.0 | 56 |  |
| medevac | 210 → 200 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.9 / 0.7 | 90 | The helicopter was lost. ×19; The wounded did not make it. ×1 |
| medevac | 210 → 200 | novice | 75 % → **75 %** | 204 → 204 | 35 % | 3.0 | 8.1 | 0.3 / 1.3 | 49 | The helicopter was lost. ×5 |
| medevac | 210 → 200 | decent | 100 % → **100 %** | 183 → 183 | 60 % | 4.0 | 7.0 | 0.1 / 1.2 | 38 |  |
| medevac | 210 → 200 | expert | 100 % → **100 %** | 196 → 196 | 55 % | 3.9 | 7.1 | 0.1 / 1.1 | 38 |  |
| battery | 240 → 170 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.7 / 7.8 | 45 | Five salvos. There is nothing left of Borova to hold. ×20 |
| battery | 240 → 170 | novice | 35 % → **35 %** | 257 → 257 | 0 % | 3.4 | 7.0 | 0.3 / 6.7 | 44 | Five salvos. There is nothing left of Borova to hold. ×13 |
| battery | 240 → 170 | decent | 80 % → **80 %** | 200 → 200 | 35 % | 4.2 | 6.2 | 0.3 / 5.8 | 36 | Five salvos. There is nothing left of Borova to hold. ×4 |
| battery | 240 → 170 | expert | 100 % → **100 %** | 126 → 126 | 95 % | 3.1 | 5.1 | 0.3 / 4.8 | 44 |  |
| trench | 300 → 560 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "all" ×20 |
| trench | 300 → 560 | novice | 40 % → **60 %** | 826 → 890 | 10 % | 5.3 | 3.9 | 0.0 / 0.0 | 106 | You are out of drones. ×7; still in "all" ×1 |
| trench | 300 → 560 | decent | 90 % → **80 %** | 662 → 658 | 25 % | 6.2 | 2.2 | 0.0 / 0.0 | 72 | You are out of drones. ×4 |
| trench | 300 → 560 | expert | 85 % → **100 %** | 688 → 555 | 50 % | 4.6 | 3.4 | 0.0 / 0.0 | 70 |  |
| hunt | 250 → 190 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "find" ×20 |
| hunt | 250 → 190 | novice | 30 % → **30 %** | 246 → 246 | 0 % | 3.3 | 5.3 | 0.0 / 0.5 | 89 | Their relief force reached the village. ×8; The command truck got away. ×6 |
| hunt | 250 → 190 | decent | 75 % → **75 %** | 209 → 209 | 25 % | 3.3 | 5.7 | 0.0 / 0.3 | 64 | The command truck got away. ×3; Their relief force reached the village. ×2 |
| hunt | 250 → 190 | expert | 100 % → **100 %** | 173 → 173 | 60 % | 3.8 | 5.2 | 0.0 / 0.0 | 50 |  |
| push | 320 → 315 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 3.0 / 5.8 | 15 | We ran out of vehicles before they ran out of trench. ×20 |
| push | 320 → 315 | novice | 30 % → **30 %** | 318 → 318 | 10 % | 2.9 | 8.5 | 2.3 / 6.8 | 25 | We ran out of vehicles before they ran out of trench. ×14 |
| push | 320 → 315 | decent | 65 % → **65 %** | 333 → 333 | 20 % | 5.4 | 6.5 | 1.4 / 6.7 | 18 | We ran out of vehicles before they ran out of trench. ×7 |
| push | 320 → 315 | expert | 95 % → **95 %** | 316 → 316 | 40 % | 6.0 | 5.9 | 0.6 / 5.8 | 18 | We ran out of vehicles before they ran out of trench. ×1 |
| race | 230 → 480 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 7.8 | 136 | Three of them unloaded at the trench. The ridge is gone. ×20 |
| race | 230 → 480 | novice | 0 % → **0 %** | – → – | 0 % | 5.0 | – | 0.0 / 7.5 | 91 | Three of them unloaded at the trench. The ridge is gone. ×20 |
| race | 230 → 480 | decent | 0 % → **75 %** | – → 706 | 0 % | 9.4 | 3.5 | 0.0 / 6.6 | 75 | Three of them unloaded at the trench. The ridge is gone. ×4; You are out of drones. ×1 |
| race | 230 → 480 | expert | 0 % → **100 %** | – → 428 | 75 % | 8.4 | 4.5 | 0.0 / 3.1 | 49 |  |
| depot | 240 → 440 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "all" ×20 |
| depot | 240 → 440 | novice | 70 % → **50 %** | 666 → 652 | 0 % | 6.7 | 0.5 | 0.0 / 0.0 | 96 | You are out of drones. ×9; still in "all" ×1 |
| depot | 240 → 440 | decent | 90 % → **60 %** | 468 → 518 | 5 % | 6.5 | 0.8 | 0.0 / 0.0 | 64 | You are out of drones. ×8 |
| depot | 240 → 440 | expert | 100 % → **100 %** | 343 → 442 | 50 % | 6.3 | 0.7 | 0.0 / 0.0 | 63 |  |
| armour | 260 → 500 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "all" ×20 |
| armour | 260 → 500 | novice | 15 % → **35 %** | 935 → 998 | 0 % | 12.6 | 1.1 | 0.0 / 0.0 | 88 | You are out of drones. ×10; still in "all" ×3 |
| armour | 260 → 500 | decent | 65 % → **75 %** | 524 → 642 | 10 % | 11.8 | 1.5 | 0.0 / 0.0 | 68 | You are out of drones. ×4; still in "all" ×1 |
| armour | 260 → 500 | expert | 85 % → **100 %** | 411 → 456 | 65 % | 10.9 | 2.1 | 0.0 / 0.0 | 56 |  |
| needle | 130 → 130 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "run" ×20 |
| needle | 130 → 130 | novice | 40 % → **40 %** | 160 → 160 | 0 % | 1.8 | 6.9 | 0.0 / 0.0 | 105 | The Colonel drove back into the city. ×12 |
| needle | 130 → 130 | decent | 95 % → **95 %** | 93 → 93 | 65 % | 1.4 | 6.6 | 0.0 / 0.0 | 71 | The Colonel drove back into the city. ×1 |
| needle | 130 → 130 | expert | 100 % → **100 %** | 80 → 80 | 95 % | 1.1 | 6.8 | 0.0 / 0.0 | 50 |  |
| line | 330 → 480 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.8 / 4.6 | 131 | The crossroads fell. ×19; still in "w1" ×1 |
| line | 330 → 480 | novice | 0 % → **0 %** | – → – | 0 % | 5.9 | – | 0.9 / 3.5 | 66 | The crossroads fell. ×19; You are out of drones. ×1 |
| line | 330 → 480 | decent | 30 % → **85 %** | 658 → 667 | 0 % | 11.2 | 4.6 | 0.7 / 2.2 | 62 | The crossroads fell. ×2; You are out of drones. ×1 |
| line | 330 → 480 | expert | 100 % → **95 %** | 483 → 435 | 65 % | 9.3 | 6.6 | 0.1 / 0.5 | 59 | The crossroads fell. ×1 |
| guns | 300 → 340 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 1200 | still in "flak" ×20 |
| guns | 300 → 340 | novice | 0 % → **0 %** | – → – | 0 % | 16.0 | – | 0.0 / 0.0 | 51 | You are out of drones. ×20 |
| guns | 300 → 340 | decent | 0 % → **80 %** | – → 612 | 5 % | 10.8 | 8.4 | 0.0 / 0.0 | 82 | You are out of drones. ×3; still in "flak" ×1 |
| guns | 300 → 340 | expert | 0 % → **95 %** | – → 306 | 65 % | 7.0 | 11.5 | 0.0 / 0.0 | 59 | You are out of drones. ×1 |
| night | 260 → 600 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 117 | Their reserve reached the yard and drove the rest out. ×20 |
| night | 260 → 600 | novice | 15 % → **20 %** | 972 → 994 | 0 % | 7.6 | 1.8 | 0.0 / 0.0 | 100 | Their reserve reached the yard and drove the rest out. ×7; still in "yard" ×5 |
| night | 260 → 600 | decent | 35 % → **75 %** | 852 → 717 | 15 % | 9.4 | 1.6 | 0.0 / 0.0 | 74 | Their reserve reached the yard and drove the rest out. ×3; You are out of drones. ×2 |
| night | 260 → 600 | expert | 85 % → **95 %** | 730 → 567 | 65 % | 10.2 | 1.7 | 0.0 / 0.0 | 70 | You are out of drones. ×1 |
| bog | 220 → 600 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 0.0 | 463 | They pulled the rocket truck out and drove off with it. ×20 |
| bog | 220 → 600 | novice | 0 % → **0 %** | – → – | 0 % | 15.6 | – | 0.0 / 0.0 | 40 | They pulled the rocket truck out and drove off with it. ×20 |
| bog | 220 → 600 | decent | 0 % → **55 %** | – → 874 | 0 % | 14.8 | 5.4 | 0.4 / 0.8 | 84 | still in "tow" ×3; They pulled the rocket truck out and drove off with it. ×3 |
| bog | 220 → 600 | expert | 0 % → **85 %** | – → 657 | 25 % | 13.7 | 6.8 | 0.7 / 1.1 | 62 | still in "tow" ×1; still in "home" ×1 |
| ring | 330 → 200 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 4.0 / 7.2 | 1 | Four vehicles gone. The ring is broken. ×20 |
| ring | 330 → 200 | novice | 20 % → **15 %** | 298 → 261 | 0 % | 1.0 | 2.0 | 3.9 / 7.9 | 8 | Four vehicles gone. The ring is broken. ×17 |
| ring | 330 → 200 | decent | 100 % → **90 %** | 216 → 220 | 0 % | 1.0 | 2.0 | 1.5 / 3.4 | 8 | Four vehicles gone. The ring is broken. ×2 |
| ring | 330 → 200 | expert | 95 % → **100 %** | 187 → 188 | 90 % | 1.0 | 2.0 | 0.8 / 3.0 | 12 |  |
| reaper | 280 → 240 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 1.4 / 5.2 | 32 | Too many got through. The village is lost. ×20 |
| reaper | 280 → 240 | novice | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 1.2 / 6.0 | 8 | Too many got through. The village is lost. ×20 |
| reaper | 280 → 240 | decent | 85 % → **75 %** | 227 → 254 | 10 % | 1.0 | 5.0 | 0.5 / 2.9 | 12 | The village was overrun. ×4; Too many got through. The village is lost. ×1 |
| reaper | 280 → 240 | expert | 75 % → **85 %** | 195 → 223 | 65 % | 1.0 | 5.0 | 0.5 / 4.5 | 12 | Too many got through. The village is lost. ×2; There is nobody left to hold the village. ×1 |
| last | 480 → 430 | idle | 0 % → **0 %** | – → – | 0 % | 1.0 | – | 0.0 / 7.4 | 994 | still in "sky" ×20 |
| last | 480 → 430 | novice | 0 % → **0 %** | – → – | 0 % | 8.0 | – | 0.0 / 7.2 | 44 | You are out of drones. ×20 |
| last | 480 → 430 | decent | 35 % → **85 %** | 537 → 452 | 40 % | 5.4 | 10.9 | 0.3 / 6.8 | 47 | You are out of drones. ×2; The column is gone, and the road stays shut. ×1 |
| last | 480 → 430 | expert | 30 % → **90 %** | 423 → 408 | 60 % | 5.2 | 11.1 | 0.2 / 4.3 | 14 | You are out of drones. ×2 |
| home | – → – | idle | 0 % → **0 %** | – → – | – | 1.0 | – | 0.0 / 0.0 | 1200 | still in "breach" ×20 |
| home | – → – | novice | 100 % → **100 %** | 21 → 21 | – | 1.0 | 11.0 | 0.0 / 0.0 | 10 |  |
| home | – → – | decent | 100 % → **100 %** | 20 → 20 | – | 1.0 | 11.0 | 0.0 / 0.0 | 10 |  |
| home | – → – | expert | 100 % → **100 %** | 20 → 20 | – | 1.0 | 11.0 | 0.0 / 0.0 | 10 |  |
| farm | – → – | idle | 0 % → **0 %** | – → – | – | 1.0 | – | 0.0 / 0.0 | 1200 | still in "breach" ×20 |
| farm | – → – | novice | 100 % → **100 %** | 518 → 518 | – | 9.1 | 6.9 | 0.0 / 0.0 | 99 |  |
| farm | – → – | decent | 100 % → **100 %** | 419 → 419 | – | 11.3 | 4.7 | 0.0 / 0.0 | 68 |  |
| farm | – → – | expert | 85 % → **85 %** | 351 → 351 | – | 11.4 | 4.9 | 0.0 / 0.0 | 56 | You are out of drones. ×2; still in "level" ×1 |
## What was changed

Only numbers in `src/missions-war.ts`, one commit for each mission with its figures. The larger ones:

- `guns`, `last`: flak moved from open ground to beside buildings, which gives a way in. In a test of the truck at (-402, -438) alone, 48 of 50 expert drones failed to kill it; the other three each took two to four drones.
- `race`: carriers drive at 2.6 m/s instead of 7, with 220 s between waves instead of 75. A flight there takes about 50 s. **This looks slow and somebody should watch it.** The same goes for the column in `convoy` (1.5 m/s) and the recovery vehicles in `bog` (1.4 m/s).
- `bog`: help comes after 270 s, and there are 17 strike drones in all. It is still a long list of targets. Taking vehicles out would work better, but the radio says "six vehicles in the mud".
- `patrol`: the attack is slower, so the radio's "two minutes out" is now nearer three.

## Bugs and oddities, worst first

Line numbers and causes are from reading the code. Nothing in `src/` other than numbers was changed.

### Serious

1. **Soldiers go blind when they stop short of cover.** `Combat.think` looks from the cover spot a man was sent to, not from where he is, as soon as he has no goal left (`const from = s.spot && !s.goal ? …`, src/combat.ts:213). If he gives up on the way, that spot may be behind a wall. Two enemies then stand 3 m apart with full magazines and do not see each other. `trace.ts reaper decent 1`, from about 180 s to 218 s near (-62, 45): one man is 1.7 m short of his spot and the other 4.9 m; from where they stand the view is clear, from their spots it is not. The monitor flagged soldiers who stood idle for 20 s with an enemy in view within 35 m in 21 of the 1760 runs, in `line`, `reaper`, `race`, `push`, `ring` and `last`; only this case was followed to its cause. More: `line idle 4` at 277 s, `push expert 4` at 204 s.
2. **Trees do not hide a drone from flak, though the hint in `guns` says "come in low behind the trees".** `World.sees` tests the ground and buildings only. Following the hint costs drones. Buildings do work.
3. **Flak is close to unbeatable in assist mode, the mode for beginners.** One flak truck, 16 expert flights from each side: 0 kills from the front, 0 from the side, 1 from behind. In acro mode: 1, 2 and 7. This is why the novice never gets past `guns` and `last`. In `medevac` the flak waits for the helicopter and ignores drones, and there the novice manages.

### Medium

4. **The medal clock stands still while the player chooses a drone, but the battle and the stage timers go on.** Waiting in the picker costs nothing towards `par`. In `ring` and other missions where our side also shoots, waiting may even help.
5. **Missions that never end if nothing is done:** `patrol`, `trench`, `hunt`, `depot`, `armour`, `needle`, `guns`, `last`, `home` and `farm`. Idle was still in its first stage after 1200 s. That may be intended, but the fuel, the Colonel and the flak all wait for ever. In `line`, one idle run in 20 (seed 13) also held for the full 1200 s, still in the first wave.
6. **`home` is over in 20 s** for every pilot. The Reaper is in stock from the start, and its first shots end both stages.
7. **`ring` partly clears itself.** Whole groups die to our own ring without a hit by the player, in 8 of the 20 idle runs. The mission is still lost without help. Seed 1, idle, from 36 s.

### Minor

8. **Vehicles overlap** in 8 of 1760 runs. In `race` the next wave appears as soon as the last is destroyed, on top of carriers that have not left yet: `race expert 2` at 274 s, 1.8 m into each other at (-47, -635). The slower speeds make this more likely. In `hunt` the relief force drives into the fleeing command truck: `hunt decent 15` at 111 s, 3.0 m at (66, -747).
9. **A truck drives through a warehouse wall:** `line expert 13` at 461 s, (-39, -100). It had been stuck for a while and used the game's own way out for vehicles that nobody is watching.
10. **"Shot down by flak"** is also shown when the machine gun of a carrier did it (`flakHit`, src/game.ts).
11. **In `last`, up to seven of our own men die in the first 90 s or so**, before the player can have done anything, in nearly every run: `last idle 1`, from 51 s.
12. **Three tests failed before any of this:** `outfits use parts and slots that exist`, `triangle budgets` (test/soldier-kit.test.ts) and `takes of one sound differ` (test/sound.test.ts). They still do.

No vehicle stood still for 45 s without a reason, and none jumped, in the runs after tuning.

## How the pilots play, and where they are simpler than people

They choose drones, move sticks and press buttons. The game decides the rest: battery, signal, jamming, flak, bomb fall, reload, stock.

| | flies at | picks | hits, without flak or terrain in the way |
|---|---|---|---|
| idle | launches one drone and leaves it on the pad | – | – |
| novice | 14 m/s, 5 s to choose, 3.5 s to read the result | the nearest target | aims right half the time |
| decent | 21 m/s | the target that matters, weak sides | about 75 % |
| expert | 29 m/s | the same | about 95 % |

- The hit rates are aimed for in open country. Over all missions, flak included, they are lower.
- Decent and expert fly strike drones in acro mode through a steadying controller, which is better than most hands. The novice flies in assist mode. All fly the dropper in assist mode.
- They know exactly where targets, guns and barrels are. A person has to find them on screen. Misses are put in on purpose.
- They never learn, tire, panic or change plan, and never read the briefing or hint.
- Poor video makes them aim worse by a number. They do not see a picture.
- Dodging is a fixed weave. Routes go round guns that they already know about.
- The game runs at 30 frames a second, soldiers are not posed, and tree crowns have a typical size, not one measured from the picture.

The same seed repeats exactly. After any change to the game a seed gives a different battle, so the seeds above belong to this commit.

## What this cannot tell

Whether it is fun. Nor whether a mission is clear to somebody new, whether slow columns look silly, whether 12 minutes of flying back to the same place is dull, how frightening flak is, or how hard finding a target on a jammed screen really is. The win rates are those of these pilots, not of people. They are good for finding missions that are broken and for comparing one mission with another. A few people should play `race`, `guns`, `bog` and `last` before these numbers are trusted.
