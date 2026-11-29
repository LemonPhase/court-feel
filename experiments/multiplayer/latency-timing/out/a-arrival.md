# A. A command judged when it arrives

## The windows the game grades with (src/config/skills.ts)

| Touch | What is timed | Best grade (Perfect) | Good | Beyond |
| --- | --- | --- | --- | --- |
| Spike, serve | the release, against a swing’s time before the ball is at the hand | -30 to +70 ms | -70 to +110 ms | Early / Late; a miss when the hand is more than the stretch reach from the ball |
| Swing time | release to contact | 100 ms (90 ms fully charged) | at least 45 ms | at most 170 ms |
| Pass | the press, 260 ms before the ball arrives | ±100 ms | ±200 ms | Early / Late; under 50 ms of lead is always Late |
| Dig (ball over 22 m/s) | the press, 130 ms before the ball arrives | ±70 ms | ±150 ms (read as Late over 22 m/s) | Late; under 50 ms of lead is always Late |
| Set, Easy | the release, 150 ms after the catch; the catch within ±80 ms of the ball (early is free) | ±60 ms (±30.0 ms on the worst touch) | ±120 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Normal | the release, 150 ms after the catch; the catch within ±50 ms of the ball | ±38 ms (±19.5 ms on the worst touch) | ±94 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Hard | the release, 150 ms after the catch; the catch within ±30 ms of the ball | ±23 ms (±13.5 ms on the worst touch) | ±45 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Elite | the release, 150 ms after the catch; the catch within ±15 ms of the ball | ±14 ms (±9.0 ms on the worst touch) | ±20 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Block | where in the jump the hands meet the ball | at 88% of the jump’s height or more, arms up 120 ms | at 66% or more | Early / Late; no touch when the hands are not there |
| Input buffer | a press that cannot be acted on yet is retried for | 120 ms |  |  |

## How late each touch can be

To the tick (8.3 ms), delays 0 to 250 ms, dice held still. "Play lost": the first delay at which the ball is no longer under control (a pass or a set below Good or shanked; an attack, a serve or a block that does not come down in their court).

| Touch | Late by d means | Best grade holds through | First lower grade | Play lost at | Touch lost outright at |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | 92 ms | 100 ms: Good | 200 ms: Late, Platform late, in own side | never (to 250 ms) |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | 67 ms | 75 ms: Late | 75 ms: Late, in own side | 167 ms: never touched |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | 58 ms | 67 ms: Good | 125 ms: Late, +125 ms · Outside, out own side | 133 ms: LIFT · held too long |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 42 ms | 50 ms: Good | 67 ms: never touched | 67 ms: never touched |
| Set, easy, catch pressed as the ball arrives | press and release both delivered d later | 58 ms | 67 ms: never touched | 67 ms: never touched | 67 ms: never touched |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 33 ms | 42 ms: Good | 67 ms: never touched | 67 ms: never touched |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 17 ms | 25 ms: Good | 42 ms: Late, +42 ms · Outside · off the hands, out own side | 67 ms: never touched |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | 83 ms | 92 ms: Good | 108 ms: Good, out (net) their side | 167 ms: Swung late |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | 75 ms | 83 ms: Good | 108 ms: Good, out (net) their side | 167 ms: Swung late |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | 133 ms | 142 ms: Good | 208 ms: Good, Soft block, in own side | never (to 250 ms) |
| Standing float serve | the toss as delivered; the press and the release d later against it | 75 ms | 83 ms: Good | 192 ms: Swung late | 192 ms: Swung late |
| Standing float serve | the toss, the press and the release all delivered d later | 250 ms | never (to 250 ms) | never (to 250 ms) | never (to 250 ms) |

## Each touch at each delay

Dice held still (one line a delay). "Err" is the timing error the grade was read from (+ is late). "Shift" is how far the ball’s first floor contact moved from where it lands with no delay. The last three columns are 20 games with the simulation’s own dice: the share graded Perfect, the share still playable (see above), the share lost outright.

### Pass of a serve at a float serve’s pace

Hands: stands on the spot; the pass button goes down the pass lead before the ball arrives and stays down. Late by d: the press is delivered d later against the same ball.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | 2 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 258 | 100% | 100% | 0% |
| 8 | Perfect | – | 10 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 250 | 100% | 100% | 0% |
| 17 | Perfect | – | 18 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 242 | 100% | 100% | 0% |
| 25 | Perfect | – | 27 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 233 | 100% | 100% | 0% |
| 33 | Perfect | – | 35 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 225 | 100% | 100% | 0% |
| 42 | Perfect | – | 43 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 217 | 100% | 100% | 0% |
| 50 | Perfect | – | 52 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 208 | 100% | 100% | 0% |
| 67 | Perfect | – | 68 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 192 | 100% | 100% | 0% |
| 83 | Perfect | – | 85 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 175 | 100% | 100% | 0% |
| 100 | Good | – | 102 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 158 | 0% | 100% | 0% |
| 125 | Good | – | 127 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 133 | 0% | 100% | 0% |
| 150 | Good | – | 152 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 108 | 0% | 100% | 0% |
| 200 | Late | Platform late | 202 | 9.5 | 0.1, 0.0 | 0.99 | in own side | incoming 10.8, leadMs 58 | 0% | 0% | 0% |

### Dig of a hard-driven ball (25 m/s off the hand)

Hands: stands on the spot; the pass button goes down the dig lead before the ball arrives and stays down. Late by d: the press is delivered d later against the same ball.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -3 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 133 | 100% | 100% | 0% |
| 8 | Perfect | – | 5 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 125 | 100% | 100% | 0% |
| 17 | Perfect | – | 13 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 117 | 100% | 100% | 0% |
| 25 | Perfect | – | 22 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 108 | 100% | 100% | 0% |
| 33 | Perfect | – | 30 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 100 | 100% | 100% | 0% |
| 42 | Perfect | – | 38 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 92 | 100% | 100% | 0% |
| 50 | Perfect | – | 47 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 83 | 100% | 100% | 0% |
| 67 | Perfect | – | 63 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 67 | 100% | 100% | 0% |
| 83 | Late | – | 80 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 50 | 0% | 0% | 0% |
| 100 | Late | Platform late | 97 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 33 | 0% | 0% | 0% |
| 125 | Late | Platform late | 122 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 8 | 0% | 0% | 0% |
| 150 | Late | Side dig | 113 | 10.3 | -3.7, 0.0 | 4.58 | in own side | incoming 25, leadMs 17 | 0% | 0% | 0% |
| 200 | never touched | – | – | – | 0.4, 6.2 | 6.12 | no call | – | 0% | 0% | 100% |

### Set, easy, hands up 0.3 s early

Hands: stands still on the spot; right button down 0.3 s before the ball, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -302, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -294, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 8.7 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -286, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 8.7 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -277, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -269, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | 42 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -261, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 50 | Perfect | Green · Outside | 50 | 8.8 | -5.4, 1.0 | 0.00 | out own side | catchErrMs -252, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 67 | Good | +67 ms · Outside | 67 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -236, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 83 | Good | +83 ms · Outside | 83 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -219, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 100 | Good | +100 ms · Outside | 100 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -202, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 125 | Late | +125 ms · Outside | 125 | 8.9 | -6.1, 1.0 | 0.66 | out own side | catchErrMs -177, greenMs 60, goodMs 120 | 0% | 0% | 0% |
| 150 | Miss | LIFT · held too long | 133 | – | 1.0, 0.7 | 6.42 | no call | catchErrMs -152, greenMs 60, goodMs 120 | 0% | 0% | 100% |
| 200 | Miss | LIFT · held too long | 133 | – | 1.0, 0.7 | 6.42 | no call | catchErrMs -102, greenMs 60, goodMs 120 | 0% | 0% | 100% |

### Set, easy, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 58, goodMs 116 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 54, goodMs 108 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | 42 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 50, goodMs 100 | 100% | 100% | 0% |
| 50 | Good | +50 ms · Outside · off the hands | 50 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 46, goodMs 92 | 0% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

### Set, easy, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press and release both delivered d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | -0 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | -8 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | -8 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 58, goodMs 116 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | -8 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 54, goodMs 108 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | -8 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 50, goodMs 100 | 100% | 100% | 0% |
| 50 | Perfect | Green · Outside | -8 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 46, goodMs 92 | 100% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

### Set, normal, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 36, goodMs 90 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 34, goodMs 84 | 100% | 100% | 0% |
| 42 | Good | +42 ms · Outside · off the hands | 42 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 31, goodMs 78 | 0% | 100% | 0% |
| 50 | Good | +50 ms · Outside · off the hands | 50 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 29, goodMs 72 | 0% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

### Set, hard, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 25 | Good | +25 ms · Outside · off the hands | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 22, goodMs 43 | 0% | 100% | 0% |
| 33 | Good | +33 ms · Outside · off the hands | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 20, goodMs 40 | 0% | 100% | 0% |
| 42 | Late | +42 ms · Outside · off the hands | 42 | 9.3 | -6.2, 1.1 | 0.73 | out own side | catchErrMs 30, greenMs 19, goodMs 37 | 0% | 0% | 0% |
| 50 | Late | +50 ms · Outside · caught late · off the hands | 50 | 9.4 | -6.8, 1.1 | 1.37 | out own side | catchErrMs 38, greenMs 16, goodMs 33 | 0% | 0% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

### Approach, jump and spike (full wind-up)

Hands: runs in for 0.7 s, plants with a full load, attack button down 0.4 s, up a swing’s time before the ball is at the hand. Late by d: the run, the jump, the press and the release are all delivered d later against the same set.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 17 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 25 | Perfect | – | 9 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 33 | Perfect | – | 18 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 42 | Perfect | – | 26 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 50 | Perfect | – | 34 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 67 | Perfect | – | 51 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 83 | Perfect | – | 68 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 100 | Good | – | 73 | 25.9 | 0.0, -6.0 | 0.01 | in their side | jumpHeight 0.97 | 0% | 90% | 0% |
| 125 | Good | – | 98 | 25.9 | 2.7, -2.8 | 4.24 | in (net) their side | jumpHeight 0.97 | 0% | 70% | 0% |
| 150 | Late | Swing late | 115 | 16.3 | -1.5, 0.5 | 6.76 | in (net) own side | jumpHeight 0.97 | 0% | 0% | 0% |
| 200 | Miss | Swung late | 157 | – | -4.4, 1.5 | 8.71 | no call | jumpHeight 0.97 | 0% | 0% | 100% |

### Approach, jump and spike (full wind-up)

Hands: runs in for 0.7 s, plants with a full load, attack button down 0.4 s, up a swing’s time before the ball is at the hand. Late by d: the run and the jump on time; the attack button’s press and release d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 17 | Perfect | – | 9 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 25 | Perfect | – | 18 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 33 | Perfect | – | 26 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 42 | Perfect | – | 34 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 50 | Perfect | – | 43 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 67 | Perfect | – | 59 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 83 | Good | – | 73 | 25.9 | 0.0, -6.0 | 0.02 | in their side | jumpHeight 0.97 | 0% | 100% | 0% |
| 100 | Good | – | 90 | 25.9 | 0.0, -6.0 | 0.03 | in their side | jumpHeight 0.96 | 0% | 90% | 0% |
| 125 | Late | Swing late | 115 | 18.9 | -1.5, 0.4 | 6.63 | in (net) own side | jumpHeight 0.94 | 0% | 0% | 0% |
| 150 | Late | Swing late | 140 | 16.2 | -1.6, 0.5 | 6.75 | in (net) own side | jumpHeight 0.92 | 0% | 0% | 0% |
| 200 | Miss | Swung late | 190 | – | -4.4, 1.5 | 8.71 | no call | jumpHeight 0.85 | 0% | 0% | 100% |

### Block of a 22 m/s attack

Hands: stands at the net; right button down (hands up), then the jump button held for a full load; the ball is at the hands at the top of the jump. Late by d: the hands and the jump are delivered d later against the same attack.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Stuff! | – | 10.5 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.98, where both hands | 100% | 100% | 0% |
| 8 | Perfect | Stuff! | – | 10.4 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.98, where both hands | 100% | 100% | 0% |
| 17 | Perfect | Stuff! | – | 10.4 | -0.3, -1.9 | 0.01 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 25 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 33 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 42 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.01 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 50 | Perfect | Stuff! | – | 10.2 | -0.3, -1.9 | 0.02 | in their side | jumpHeight 0.96, where both hands | 100% | 100% | 0% |
| 67 | Perfect | Stuff! | – | 10.2 | -0.3, -2.0 | 0.03 | in their side | jumpHeight 0.95, where both hands | 100% | 100% | 0% |
| 83 | Perfect | Stuff! | – | 10.1 | -0.3, -2.0 | 0.06 | in their side | jumpHeight 0.94, where both hands | 100% | 100% | 0% |
| 100 | Perfect | Stuff! | – | 9.3 | -0.9, -1.7 | 0.68 | in their side | jumpHeight 0.92, where palm | 100% | 100% | 0% |
| 125 | Perfect | Stuff! | – | 9.9 | -0.3, -2.1 | 0.17 | in their side | jumpHeight 0.9, where both hands | 100% | 100% | 0% |
| 150 | Good | Stuff! | – | 9.3 | -0.6, -2.1 | 0.33 | in their side | jumpHeight 0.86, where both hands | 0% | 100% | 0% |
| 200 | Good | Off the block | – | 5.0 | 1.7, -1.0 | 2.25 | in their side | jumpHeight 0.76, where both hands | 0% | 100% | 0% |

### Standing float serve

Hands: toss button held for the serve’s own toss; attack button down 0.34 s, up a swing’s time before the toss is at the hand. Late by d: the toss as delivered; the press and the release d later against it.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 17 | Perfect | – | 9 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 25 | Perfect | – | 18 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 33 | Perfect | – | 26 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 42 | Perfect | – | 34 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 50 | Perfect | – | 43 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 67 | Perfect | – | 59 | 17.2 | 0.3, -7.6 | 0.01 | in their side | – | 100% | 100% | 0% |
| 83 | Good | – | 73 | 15.9 | 0.1, -6.8 | 0.88 | in their side | – | 0% | 100% | 0% |
| 100 | Good | – | 90 | 15.9 | 0.1, -6.8 | 0.88 | in their side | – | 0% | 100% | 0% |
| 125 | Late | Swing late | 115 | 14.0 | 0.0, -4.9 | 2.76 | in their side | – | 0% | 100% | 0% |
| 150 | Late | Swing late | 140 | 14.0 | 0.0, -4.9 | 2.76 | in their side | – | 0% | 100% | 0% |
| 200 | Miss | Swung late | 190 | – | 0.2, 9.5 | 17.16 | no call | – | 0% | 0% | 100% |

### Standing float serve

Hands: toss button held for the serve’s own toss; attack button down 0.34 s, up a swing’s time before the toss is at the hand. Late by d: the toss, the press and the release all delivered d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 8 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 17 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 25 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 33 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 42 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 50 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 67 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 83 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 100 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 125 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 150 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 200 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
