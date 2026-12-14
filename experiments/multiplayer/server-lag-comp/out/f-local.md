# F. Hit-stop and slow motion that only one player sees

## A hit-stop that holds only the hitter’s own picture, then catches up

The game holds a Perfect spike for 70 ms plus up to 35 ms with the ball’s power (`FX.hitStopPerfect`, `hitStopPower`), a Perfect spike that slams the floor for up to 35 ms more, and a stuff block for 50 ms. With the match never stopping, the hitter’s picture is behind the match by the hold when it lets go. "Ball": how far the real ball is from the frozen one by then, at the median speed off a spike in the rallies (29.3 m/s). Played back at a rate r, the picture gains (r - 1) seconds a second: it is level again hold / (r - 1) after it lets go.

| Hold | Behind when it lets go (ms) | Ball (m) | Level again, at 1.1x: after the hold / after the contact (ms) | Level again, at 1.25x: after the hold / after the contact (ms) | Level again, at 1.5x: after the hold / after the contact (ms) |
| --- | --- | --- | --- | --- | --- |
| Stuff block | 50 | 1.5 | 500 / 550 | 200 / 250 | 100 / 150 |
| Perfect spike, least | 70 | 2.0 | 700 / 770 | 280 / 350 | 140 / 210 |
| Perfect spike, full power | 105 | 3.1 | 1050 / 1155 | 420 / 525 | 210 / 315 |
| Perfect spike, full power, onto the floor | 140 | 4.1 | 1400 / 1540 | 560 / 700 | 280 / 420 |

### What the hitter could have to time in that window

From the ten rally games (10 seeds, 300 s each; every athlete is a brain): after each of the 292 spikes and 54 stuff blocks, how long (ms) until the things below. Soonest / 5th percentile / median, and how many times it happened at all. "Begins something": the same athlete’s next action or jump. A ball back off the block is the soonest thing a hitter’s side has to play: its touch, and the tick the arms for it went out.

| After | Until | ms: soonest / 5th / median (how many) |
| --- | --- | --- |
| a spike | the block’s touch on it | 25 / 25 / 42 (119) |
| a spike | the hitter begins something | 1867 / 2698 / 10754 (280) |
| a spike | the hitter’s own next touch | 2442 / 2715 / 4558 (59) |
| a spike | the next touch by the hitter’s side (a ball back off the block, or the next rally ball) | 233 / 278 / 3271 (108) |
| a spike | the arms for that touch go out | 108 / 161 / 2838 (108) |
| a stuff block | the blocker begins something | 1150 / 2082 / 10625 (49) |
| a stuff block | the blocker’s own next touch | 1442 / 1754 / 8850 (6) |

The hitter began its next action within 350 ms of the contact (a 70 ms hold caught up at 1.25x) after 0 of 292 spikes and 0 of 54 stuff blocks; within 525 ms (a 105 ms hold at 1.25x) after 0 of 292 spikes and 0 of 54 stuff blocks; within 210 ms (a 70 ms hold at 1.5x) after 0 of 292 spikes and 0 of 54 stuff blocks.

## A slow-motion that only one player sees, before a contact

The real clock (`Pace`, src/app/pace.ts, with its easing) played through each assist. A private slow-down does not slow the match: by the contact it is for, the player’s picture is behind the match by all the real time the slow-down added. "Behind" is that, in ms and in the distance the real ball has gone past the one on screen.

| Assist | Play it covers (ms) | Real time it takes (ms) | Behind at the contact (ms) | Ball (m) | To catch up after, at 1.1x (ms) | To catch up after, at 1.25x (ms) | To catch up after, at 1.5x (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Spike: the last 350 ms at 0.55 | 350 | 568 | 218 | 1.7 | 2183 | 873 | 437 |
| Set: the last 350 ms before the catch at 0.5 | 350 | 617 | 267 | 2.1 | 2667 | 1067 | 533 |
| Set: and the 150 ms in the hands at 0.25, to the push | 500 | 1135 | 635 | 0.4 | 6350 | 2540 | 1270 |

(Ball: a set coming down at about 8 m/s onto a hitter or a setter; in the hands it sinks at 0.6 m/s.) The slow-down is before the contact and the lateness is largest at the contact, so there is nothing after which to catch up before the moment it matters: the press the player makes at the contact they are shown reaches the match that many ms after the real ball was there.

## The set’s windows, played at full speed

With no slow-down the set’s windows are what `src/config/skills.ts` says in game time. Today the catch is shown at 0.5 speed and the load at 0.25, so each window is 2 or 4 times as long on screen as it is in play. Half-windows in ms (±), game time, which at full speed is what the player gets; in brackets what they have on screen today. A 60 Hz frame is 16.7 ms.

| Level | Clean catch ± | Green release ±, best touch | Green release ±, worst touch | Good release ±, best touch | Hands up early cost nothing |
| --- | --- | --- | --- | --- | --- |
| Easy | 80 (160) | 60.0 (240) | 30.0 (120) | 120 (480) | yes |
| Normal | 50 (100) | 37.5 (150) | 19.5 (78) | 94 (375) | no |
| Hard | 30 (60) | 22.5 (90) | 13.5 (54) | 45 (180) | no |
| Elite | 15 (30) | 13.5 (54) | 9.0 (36) | 20 (81) | no |

| The same for every level | Game time (ms), and at full speed | On screen today (ms) |
| --- | --- | --- |
| The ball in the hands before the top of the bar (`TIMING.setLoad`) | 150 | 600 |
| Held past the top of the bar before it is a lift (`TIMING.setHoldMax`) | 130 | 520 |
| A catch this late costs the touch the most (`TIMING.setCatchLate`) | 80 | 160 |
| A catch this early costs the touch the most (`TIMING.setCatchEarly`) | 300 | 600 |

(Spike windows for comparison, never slowed in a shared match: Perfect from -30 to +70 ms, Good to -70 and +110 ms. 8.33 ms is one fixed step.)
