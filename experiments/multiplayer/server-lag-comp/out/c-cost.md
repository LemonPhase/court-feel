# C. What a rewind costs everybody else

Ten games of the Mini Rally with twelve brains (seeds 1 to 10, 300 s each): 197 rallies played out, 1608 touches that changed the ball’s flight. Each touch in turn is taken to be a lagging person’s, placed d into the past: 20 ms round trip is 3 steps (25 ms), 50 ms round trip is 6 steps (50 ms), 100 ms round trip is 12 steps (100 ms), 150 ms round trip is 18 steps (150 ms).

## (1) How far the ball jumps

The distance (m) between the ball the server had, which every machine was showing, and the ball on its new flight, at the moment the server places the touch. Median / 95th percentile. Under REWIND it is the toucher’s lag that sets d, and everybody else sees the jump: the other players, the AI and the judge, whatever their own lag. Under AHEAD the same table is read with the viewer’s own lag (their round trip plus their buffer) for every touch that is not their own, an AI’s included, and the toucher’s lag does not matter.

| Kind | n | placed 25 ms back (20 ms round trip) | placed 50 ms back (50 ms round trip) | placed 100 ms back (100 ms round trip) | placed 150 ms back (150 ms round trip) |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0.46 / 0.62 | 0.92 / 1.22 | 1.83 / 2.41 | 2.73 / 3.56 |
| pass | 277 | 0.45 / 0.54 | 0.88 / 1.08 | 1.46 / 1.94 | 1.80 / 2.71 |
| dig | 241 | 0.69 / 0.84 | 1.33 / 1.63 | 2.23 / 2.84 | 3.01 / 3.71 |
| set | 362 | 0.30 / 0.40 | 0.61 / 0.79 | 1.21 / 1.58 | 1.80 / 2.35 |
| spike | 292 | 0.73 / 0.86 | 1.44 / 1.70 | 2.84 / 3.34 | 4.19 / 4.94 |
| tip | 77 | 0.28 / 0.35 | 0.55 / 0.69 | 1.10 / 1.38 | 1.64 / 2.06 |
| block | 156 | 0.48 / 0.97 | 0.77 / 1.81 | 1.38 / 3.41 | 1.97 / 4.98 |
| all | 1608 | 0.47 / 0.83 | 0.92 / 1.64 | 1.76 / 3.19 | 2.48 / 4.68 |

### When the server already knew the action

A server that plays a seat’s commands at their stamps (experiment B’s replay) has heard the command that decides a touch d after it was given, which for most touches is before the ball gets there: a swing is released, the arms are put out, the hands go up. The touch then happens on the server’s own tick and nothing jumps. It is placed into the past only by what is left, d less the lead of the command. The leads here are the brains’ (the tick each began the action that made the touch; median in ms in the second column). A person’s differ: the scripted hands of experiment A lead a pass by 250 ms, a dig by 125 ms, a spike or a serve by 92 ms, and a set’s push by nothing at all (it leaves on the tick the release is heard), so a person’s set is always the table above. Median / 95th percentile of the jump (m), and the share of touches with no jump at all.

| Kind | Lead, median (ms) | 25 ms (20 ms round trip) | 50 ms (50 ms round trip) | 100 ms (100 ms round trip) | 150 ms (150 ms round trip) |
| --- | --- | --- | --- | --- | --- |
| serve | 125 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.15, 92% none | 0.61 / 1.22, 14% none |
| pass | 317 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 99% none | 0.00 / 0.00, 97% none | 0.00 / 0.27, 94% none |
| dig | 225 | 0.00 / 0.24, 93% none | 0.00 / 0.87, 80% none | 0.00 / 2.09, 67% none | 0.00 / 3.01, 59% none |
| set | 258 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 99% none |
| spike | 117 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.28, 84% none | 1.09 / 1.93, 4% none |
| tip | 125 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.08, 91% none | 0.29 / 0.60, 32% none |
| block | 450 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none |
| all | 250 | 0.00 / 0.00, 99% none | 0.00 / 0.00, 97% none | 0.00 / 0.56, 90% none | 0.00 / 1.89, 61% none |

## (2) What had already happened on the server

1612 touches, each played again from the start of its frame with that touch held back for 150 ms and everything else left to play (the ball flies on untouched; the brains play what they see). Read at d = 25, 50, 100, 150 ms. The share of touches of each kind for which, by the time the server hears of the touch, the thing in the heading had happened.

### The untouched ball reached the floor

The ball the touch should have met has bounced on the server (and on every machine that shows the server’s ball).

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 85% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 0% | 0% |
| all | 1612 | 2% | 6% | 28% | 29% |

### The judge called the point

The server’s judge ended the rally on the untouched ball: a point that has to be taken back, or held until no touch can still arrive.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 85% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 1% | 1% | 1% | 1% |
| all | 1612 | 2% | 6% | 28% | 30% |

### The untouched ball crossed the net’s plane

The ball went over (or under, or outside) on the server before the touch that would have stopped or redirected it.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 51% | 59% | 59% | 59% |
| all | 1612 | 5% | 6% | 6% | 6% |

### The untouched ball hit the net, the tape, an antenna or a post



| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 1% | 3% | 4% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 3% |
| block | 158 | 1% | 2% | 3% | 3% |
| all | 1612 | 0% | 0% | 1% | 1% |

### Another athlete touched the untouched ball

Somebody else’s touch was resolved on the old flight (the contact system announced it): a rewind has to take that touch back too.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 10% | 10% | 10% | 10% |
| all | 1612 | 1% | 1% | 1% | 1% |

### Another athlete began something on the old flight

An athlete other than the toucher began an action, a jump or a dive in those d that it did not begin in the same ticks of the game as it really went: a brain acting on a ball that was no longer the ball.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 4% | 17% |
| all | 1612 | 0% | 0% | 0% | 2% |

### Another athlete’s reaction is late

In the game as it really went, an athlete other than the toucher began an action, a jump or a dive within d of the touch that it did not begin with the touch held back: something done because of the touch, which a server that hears of the touch d late starts d late.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 2% | 5% |
| spike | 292 | 0% | 0% | 0% | 3% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 8% | 25% |
| all | 1612 | 0% | 0% | 1% | 4% |

### Any of: a point called, another touch, an action begun on the old flight

What a rewind contradicts in the game itself (not only in the picture).

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 86% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 11% | 11% | 15% | 28% |
| all | 1612 | 3% | 7% | 30% | 32% |

### How far the other athletes had gone on the old flight

The furthest any athlete other than the toucher is, at the end of the d, from where it was in the game as it really went (m): median / 95th percentile. Touches after which the judge called the point in those d are left out (the drill then moves everybody).

| Kind | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| serve | 0.00 / 0.00 | 0.02 / 0.02 | 0.09 / 0.09 | 0.19 / 0.20 |
| pass | 0.01 / 0.01 | 0.02 / 0.04 | 0.08 / 0.16 | 0.19 / 0.27 |
| dig | 0.01 / 0.01 | 0.03 / 0.04 | 0.10 / 0.12 | 0.23 / 0.23 |
| set | 0.00 / 0.01 | 0.02 / 0.03 | 0.09 / 0.12 | 0.20 / 0.25 |
| spike | 0.00 / 0.01 | 0.02 / 0.04 | 0.08 / 0.16 | 0.18 / 0.32 |
| tip | 0.00 / 0.01 | 0.01 / 0.04 | 0.05 / 0.15 | 0.07 / 0.28 |
| block | 0.01 / 0.01 | 0.02 / 0.04 | 0.10 / 0.16 | 0.23 / 0.37 |
| all | 0.00 / 0.01 | 0.02 / 0.04 | 0.09 / 0.15 | 0.20 / 0.32 |

### The hold before a point is called

A floor contact the server sees on tick F can be undone by a touch stamped before F that arrives up to the bound later. Of the touches above, those whose untouched ball came down within 150 ms, and how long after the touch (ms; 0 is the touch’s own step): the soonest, the median, the latest. A touch on the step the ball would have landed needs the call held for the whole bound. In these games 186 of 197 rallies ended on a floor contact: with a hold, every one of those calls comes that much later for everybody.

| Kind | Touches whose untouched ball is down within 150 ms | Soonest (ms) | Median (ms) | Latest (ms) | Hold needed at a 150 ms bound (ms) |
| --- | --- | --- | --- | --- | --- |
| serve | 0 of 203 | – | – | – | – |
| pass | 236 of 277 | 0 | 67 | 142 | 150 |
| dig | 238 of 243 | 0 | 58 | 125 | 150 |
| set | 0 of 362 | – | – | – | – |
| spike | 0 of 292 | – | – | – | – |
| tip | 0 of 77 | – | – | – | – |
| block | 0 of 158 | – | – | – | – |
| all | 474 of 1612 | 0 | 58 | 142 | 150 |

## (3) What the AI has left against a person’s attack

The 369 spikes and tips of the same games, each taken to be a person’s, placed d into the past. By the time the server knows of the hit, the new ball is d along its flight. The share of attacks for which, by then: the block that met it had already been due (the next touch was a block, sooner than d); the ball was past the net’s plane (a block can then only be worked out after the fact, from where the hands were); the ball was on the floor with nobody having touched it; the defender’s dig had already been due; the defender had, in the game as it went, already put its arms out (so a server that hears of the hit d late starts them late, or not at all).

### spike (292)

| By the time the server knows | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| the block was already due | 0% | 26% | 39% | 41% |
| the ball is past the net’s plane | 0% | 41% | 96% | 100% |
| the ball is on the floor, untouched | 0% | 0% | 0% | 0% |
| the defender’s dig was already due | 0% | 0% | 0% | 0% |
| the defender’s arms were already out (of attacks that were dug) | 0% | 0% | 0% | 0% |
| a blocker or a digger had no chance to act: any of the first, third and fourth | 0% | 26% | 39% | 41% |

### tip (77)

| By the time the server knows | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| the block was already due | 0% | 0% | 0% | 18% |
| the ball is past the net’s plane | 0% | 0% | 1% | 10% |
| the ball is on the floor, untouched | 0% | 0% | 0% | 0% |
| the defender’s dig was already due | 0% | 0% | 0% | 0% |
| the defender’s arms were already out (of attacks that were dug) | 0% | 0% | 0% | 0% |
| a blocker or a digger had no chance to act: any of the first, third and fourth | 0% | 0% | 0% | 18% |

### The time an AI defender has (ms after the hit): 5th / 25th / 50th / 75th / 95th percentile

| From the hit to | n | ms |
| --- | --- | --- |
| the block’s touch | 144 | 25 / 33 / 42 / 85 / 150 |
| the dig of an unblocked spike | 94 | 242 / 275 / 300 / 342 / 406 |
| the floor, for a spike nobody touched | 77 | 207 / 242 / 300 / 375 / 510 |
| the net’s plane, every spike | 292 | 33 / 42 / 50 / 58 / 92 |
