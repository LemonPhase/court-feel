# B. The notice the host has of a contact

10 games of the Mini Rally with twelve brains (seeds 1 to 10, 300 s each): 197 rallies played out, 1608 touches that changed the ball's flight (8.1 a rally, median 5, longest 31), rallies 5.4 s long at the median from the toss to the call (longest 32.3 s). 2 swings that met nothing are left out. Every touch is a brain's: nobody's hands play here.

## From the commit to the contact (ms)

The commit is the tick the athlete began the action that made the touch: a swing’s release, a pass’s or a dig’s platform, a set’s hands, a block’s hands (an AI blocker’s go up with its jump). Percentiles 5 / 25 / 50 / 75 / 95.

| Kind | n | Commit to contact | Touch before to contact (the ball’s flight in) | Notice: the lesser of the two | Contact to the next touch (the flight out) |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 92 / 108 / 125 / 133 / 191 | 958 / 1017 / 1175 / 1225 / 1258 | 92 / 108 / 125 / 133 / 191 | 725 / 775 / 958 / 1175 / 1342 |
| pass | 277 | 130 / 250 / 317 / 367 / 450 | 290 / 983 / 1183 / 1500 / 1948 | 130 / 250 / 317 / 367 / 450 | 935 / 1225 / 1325 / 1442 / 1857 |
| dig | 241 | 17 / 67 / 225 / 342 / 458 | 250 / 300 / 700 / 800 / 1000 | 17 / 67 / 225 / 342 / 458 | 1025 / 1317 / 1408 / 1558 / 1896 |
| set | 362 | 242 / 258 / 258 / 308 / 350 | 1133 / 1308 / 1333 / 1440 / 1624 | 242 / 258 / 258 / 308 / 350 | 425 / 917 / 1167 / 1285 / 1408 |
| spike | 292 | 92 / 100 / 117 / 125 / 142 | 425 / 900 / 1158 / 1225 / 1408 | 92 / 100 / 117 / 125 / 142 | 33 / 42 / 83 / 292 / 378 |
| tip | 77 | 92 / 108 / 125 / 158 / 217 | 632 / 1125 / 1317 / 1367 / 1425 | 92 / 108 / 125 / 158 / 217 | 117 / 167 / 1075 / 1208 / 1235 |
| block | 156 | 250 / 406 / 450 / 500 / 585 | 25 / 33 / 42 / 83 / 150 | 25 / 33 / 42 / 83 / 150 | 17 / 233 / 342 / 433 / 608 |
| all | 1608 | 75 / 117 / 250 / 333 / 467 | 42 / 733 / 1158 / 1317 / 1633 | 33 / 108 / 167 / 275 / 400 | 42 / 500 / 1150 / 1333 / 1667 |

## What is still open between the commit and the contact

Read between the first tick the host knows the touch is coming and the touch. "Own dice": rolls of the simulation’s one random stream thrown by the touch itself as it is resolved. "Others throw": the share of touches where something else rolled that stream in between, so the numbers the touch gets are not the next ones. "In the air": the athlete is off the floor the whole time (its path is decided). "Drift": for the others, how far the athlete ends from where its speed at the commit would have put it. "Timing slack": that drift over the ball’s speed, the error it puts on when the ball meets the body. "Aim moved": swings whose aim changed after the release. "On its tick": swings that met the ball on the tick scheduled at the release.

| Kind | Own dice (median) | Others throw | In the air | Drift on the floor, median / p95 (m) | Timing slack, median / p95 (ms) | Aim moved | On its tick |
| --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 2 | 0% | 61% | 0.09 / 0.20 | 24 / 54 | 0% | 100% |
| pass | 6 | 22% | 0% | 0.27 / 1.23 | 29 / 154 | – | – |
| dig | 6 | 13% | 0% | 0.14 / 0.86 | 7 / 52 | – | – |
| set | 13 | 0% | 73% | 0.13 / 0.86 | 18 / 156 | – | – |
| spike | 2 | 3% | 100% | – | – | 0% | 100% |
| tip | 2 | 4% | 100% | – | – | 0% | 100% |
| block | 0 | 84% | 99% | 0.04 / 0.04 | 1 / 1 | – | – |

## Share of contacts the host could announce at least X ms ahead: "a contact is coming at tick T"

The host knows the action is under way and the ball is in the flight it will be met in. For a swing T is exact; for the others it is where the ball’s flight meets the body (the slack above).

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 100% | 100% | 92% | 14% | 0% | 0% |
| pass | 277 | 100% | 99% | 98% | 97% | 94% | 86% | 60% |
| dig | 241 | 93% | 80% | 74% | 67% | 59% | 53% | 40% |
| set | 362 | 100% | 100% | 100% | 100% | 99% | 99% | 26% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 96% | 44% | 29% | 19% | 7% | 1% | 0% |
| all | 1608 | 98% | 91% | 89% | 82% | 52% | 46% | 22% |

## Share of contacts the host could announce at least X ms ahead: "and its outcome is known"

As above, and nothing that decides the outcome is still open: nobody else throws the shared dice in between, the athlete is in the air or does not drift (under 2 cm), and a swing’s aim does not move. The host would work the outcome out by resolving the touch ahead of time; the game has no such code today.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 18% | 18% | 17% | 17% | 17% | 16% | 7% |
| dig | 241 | 20% | 8% | 6% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 97% | 97% | 97% | 82% | 4% | 2% | 0% |
| tip | 77 | 96% | 96% | 96% | 88% | 31% | 6% | 0% |
| block | 156 | 95% | 43% | 28% | 19% | 7% | 1% | 0% |
| all | 1608 | 64% | 57% | 56% | 52% | 27% | 24% | 5% |

## The same, if every touch had dice of its own

As above without the dice: what the table would be if a touch drew from a stream nobody else rolls (a change to the simulation).

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 20% | 20% | 19% | 19% | 19% | 18% | 9% |
| dig | 241 | 22% | 10% | 7% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 95% | 43% | 28% | 19% | 7% | 1% | 0% |
| all | 1608 | 66% | 59% | 57% | 53% | 28% | 24% | 5% |

## If the host also flies the ball on from a touch whose outcome it already knows

With the dice as they are. A touch whose outcome is known ahead gives the ball’s next flight ahead too, so the touch after it can be announced from then: a block from the spike’s release, not from its contact. "Coming" and "outcome known" are then the same table but for the touches that are still open.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 18% | 18% | 17% | 17% | 17% | 16% | 7% |
| dig | 241 | 20% | 8% | 6% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 97% | 97% | 97% | 82% | 4% | 2% | 0% |
| tip | 77 | 96% | 96% | 96% | 88% | 31% | 6% | 0% |
| block | 156 | 96% | 96% | 96% | 93% | 66% | 27% | 3% |
| all | 1608 | 64% | 63% | 62% | 59% | 33% | 26% | 5% |

## The same chain: "a contact is coming"

As above, for the notice alone.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 100% | 100% | 92% | 14% | 0% | 0% |
| pass | 277 | 100% | 99% | 98% | 97% | 94% | 86% | 60% |
| dig | 241 | 93% | 80% | 74% | 67% | 59% | 53% | 40% |
| set | 362 | 100% | 100% | 100% | 100% | 99% | 99% | 26% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 100% | 99% | 99% | 97% | 70% | 30% | 3% |
| all | 1608 | 99% | 97% | 96% | 90% | 58% | 49% | 22% |

## In time for a guest that runs ahead

A guest's clock is one way plus its buffer ahead of the host's, and the news takes one way to reach it: a touch is on its screen on time only if the host tells it a round trip plus the buffer ahead. With a 17 ms buffer (two ticks: a wired link with some loss, experiment D), the share of touches the host could tell of that early. "Coming": that a touch will happen at tick T. "Known": and what it does to the ball. "Chained": when the host also flies the ball on from a touch it already knows the outcome of.

| Kind | n | 50 ms round trip (67 ms ahead): coming | known | chained: coming | chained: known | 100 ms round trip (117 ms ahead): coming | known | chained: coming | chained: known | 150 ms round trip (167 ms ahead): coming | known | chained: coming | chained: known |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 61% | 100% | 61% | 64% | 46% | 64% | 46% | 12% | 10% | 12% | 10% |
| pass | 277 | 98% | 17% | 98% | 17% | 96% | 17% | 96% | 17% | 92% | 17% | 92% | 17% |
| dig | 241 | 76% | 6% | 76% | 6% | 64% | 6% | 64% | 6% | 56% | 6% | 56% | 6% |
| set | 362 | 100% | 85% | 100% | 85% | 100% | 85% | 100% | 85% | 99% | 85% | 99% | 85% |
| spike | 292 | 100% | 97% | 100% | 97% | 51% | 50% | 51% | 50% | 3% | 2% | 3% | 2% |
| tip | 77 | 100% | 96% | 100% | 96% | 68% | 66% | 68% | 66% | 25% | 23% | 25% | 23% |
| block | 156 | 31% | 30% | 99% | 96% | 17% | 17% | 97% | 93% | 4% | 4% | 51% | 48% |
| all | 1608 | 89% | 56% | 96% | 62% | 71% | 43% | 79% | 50% | 50% | 26% | 55% | 30% |

## A player’s seat: from the hands to the contact

The scripted hands of experiment A at no delay (the timing that earns the best grade). These are the game’s own leads: a player can be earlier or later inside the windows of A. A guest that runs ahead adds its jitter buffer to each of them, because its command reaches the host that much before its tick.

| Touch | From → to | ms | Still open in between |
| --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | pass button down → contact | 250 | the body (the stick still moves it, the look still turns it), 5 to 12 dice at the contact |
| Dig of a hard-driven ball (25 m/s off the hand) | pass button down → contact | 125 | the body (the stick still moves it, the look still turns it), 5 to 12 dice at the contact |
| Set, easy, hands up 0.3 s early | right button down → the catch (the ball stops in the hands) | 300 | nothing once the ball is in reach: the catch is the ball meeting the hands |
| Set, easy, hands up 0.3 s early | right button up → the push (the ball leaves) | 0 | the push is resolved on the step the release is heard: no notice; 6 dice at the push |
| Set, easy, hands up 0.3 s early | the catch → the push, for a release at the top of the bar | 158 | the release itself: anywhere from at once to a lift 280 ms after the catch |
| Set, easy, catch pressed as the ball arrives | right button down → the catch (the ball stops in the hands) | 0 | nothing once the ball is in reach: the catch is the ball meeting the hands |
| Set, easy, catch pressed as the ball arrives | right button up → the push (the ball leaves) | 0 | the push is resolved on the step the release is heard: no notice; 6 dice at the push |
| Set, easy, catch pressed as the ball arrives | the catch → the push, for a release at the top of the bar | 158 | the release itself: anywhere from at once to a lift 280 ms after the catch |
| Approach, jump and spike (full wind-up) | attack button up (the release) → contact | 92 | the look (the aim is read at the contact), the stick’s air control, 2 dice at the contact (3 for a float serve) |
| Approach, jump and spike (full wind-up) | attack button down (the wind-up) → contact | 492 | the release: its moment decides the grade and the power |
| Approach, jump and spike (full wind-up) | jump button down (the plant) → contact | 733 | the release and the wind-up |
| Block of a 22 m/s attack | right button down (hands up) → contact | 842 | the jump, and the attack itself |
| Block of a 22 m/s attack | jump button down → contact | 675 | the attack itself: nothing is known of a block until the ball is hit at it |
| Block of a 22 m/s attack | their attack’s contact → the block’s | 33 | nothing: the blocker is in the air, the hands are where the jump has them, no dice |
| Standing float serve | attack button up (the release) → contact | 92 | the look (the aim is read at the contact), the stick’s air control, 2 dice at the contact (3 for a float serve) |
| Standing float serve | attack button down (the wind-up) → contact | 433 | the release: its moment decides the grade and the power |
| Standing float serve | toss button up (the toss) → contact | 992 | the swing |
