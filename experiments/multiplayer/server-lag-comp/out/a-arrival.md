# A. No compensation: a command judged when it reaches the server

Every player lags and nobody is the host. A press is aimed at the ball the client shows (the server’s, one way late, then held back by the client’s interpolation delay) and takes one way to get back, so it is judged a round trip plus the interpolation delay after the moment it was aimed at. A delay is whole fixed steps, rounded up, because a command is played on the first step after it arrives:

| Round trip | 20 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| loop delay with 0 ms of interpolation | 3 steps = 25 ms | 6 steps = 50 ms | 12 steps = 100 ms | 18 steps = 150 ms |
| loop delay with 50 ms of interpolation | 9 steps = 75 ms | 12 steps = 100 ms | 18 steps = 150 ms | 24 steps = 200 ms |

Each cell: the grade (with the game’s note when it changes), how far the timing error moved from the on-time touch, and what became of the ball: how far a pass or a set was sent from where the on-time one went, or an attack’s speed and the judge’s call. Dice held still, so only the delay changes. On time every scene is Perfect.

## Interpolation delay 0 ms

| Touch | What is late | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Good · +100 ms · 0.3 m off | Good · +150 ms · 0.3 m off |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Late (Platform late) · +100 ms · 2.7 m off | Late (Side dig) · +117 ms · 3.8 m off |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Good (+100 ms · Outside) · +100 ms · 0.0 m off | **a lift: point lost** |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (+50 ms · Outside · off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (+50 ms · Outside · off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Good (+25 ms · Outside · off the hands) · +25 ms · 0.0 m off | Late (+50 ms · Outside · caught late · off the hands) · +50 ms · 0.9 m off | **never touched** | **never touched** |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | Perfect · +17 ms · 29.9 m/s, in their court | Perfect · +42 ms · 29.9 m/s, in their court | Good · +81 ms · 25.9 m/s, in their court | Late (Swing late) · +122 ms · 16.3 m/s, in (net) own court |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | Perfect · +25 ms · 29.9 m/s, in their court | Perfect · +50 ms · 29.9 m/s, in their court | Good · +97 ms · 25.9 m/s, in their court | Late (Swing late) · +147 ms · 16.2 m/s, in (net) own court |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | Perfect · 10.3 m/s, in their court | Perfect · 10.2 m/s, in their court | Perfect · 9.3 m/s, in their court | Good · 9.3 m/s, in their court |
| Standing float serve | the toss as delivered; the press and the release d later against it | Perfect · +25 ms · 17.2 m/s, in their court | Perfect · +50 ms · 17.2 m/s, in their court | Good · +97 ms · 15.9 m/s, in their court | Late (Swing late) · +147 ms · 14.0 m/s, in their court |

## Interpolation delay 50 ms

| Touch | What is late | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | Perfect · +75 ms · 0.0 m off | Good · +100 ms · 0.3 m off | Good · +150 ms · 0.3 m off | Late (Platform late) · +200 ms · 0.8 m off |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | Late · +75 ms · 2.7 m off | Late (Platform late) · +100 ms · 2.7 m off | Late (Side dig) · +117 ms · 3.8 m off | **never touched** |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Good (+75 ms · Outside) · +75 ms · 0.0 m off | Good (+100 ms · Outside) · +100 ms · 0.0 m off | **a lift: point lost** | **a lift: point lost** |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | Perfect · +67 ms · 29.9 m/s, in their court | Good · +81 ms · 25.9 m/s, in their court | Late (Swing late) · +122 ms · 16.3 m/s, in (net) own court | **Swung late** |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | Perfect · +75 ms · 29.9 m/s, in their court | Good · +97 ms · 25.9 m/s, in their court | Late (Swing late) · +147 ms · 16.2 m/s, in (net) own court | **Swung late** |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | Perfect · 10.1 m/s, in their court | Perfect · 9.3 m/s, in their court | Good · 9.3 m/s, in their court | Good (Off the block) · 5.0 m/s, in their court |
| Standing float serve | the toss as delivered; the press and the release d later against it | Perfect · +75 ms · 17.2 m/s, in their court | Good · +97 ms · 15.9 m/s, in their court | Late (Swing late) · +147 ms · 14.0 m/s, in their court | **Swung late** |

## With the game’s own dice

The same, over 10 games a cell with the simulation’s own dice: the share that are still Perfect / the share still playable (a pass or a set that is Perfect or Good and not shanked; an attack, a serve or a block that comes down in their court).

### Interpolation delay 0 ms

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |
| Dig of a hard-driven ball (25 m/s off the hand) | 100% / 100% | 100% / 100% | 0% / 0% | 0% / 0% |
| Set, easy, hands up 0.3 s early | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 0% |
| Set, easy, catch pressed as the ball arrives | 100% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, normal, catch pressed as the ball arrives | 100% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, hard, catch pressed as the ball arrives | 0% / 100% | 0% / 0% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 100% / 100% | 0% / 90% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 100% / 100% | 0% / 90% | 0% / 0% |
| Block of a 22 m/s attack | 100% / 100% | 100% / 100% | 100% / 100% | 0% / 100% |
| Standing float serve | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |

### Interpolation delay 50 ms

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | 100% / 100% | 0% / 100% | 0% / 100% | 0% / 0% |
| Dig of a hard-driven ball (25 m/s off the hand) | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, easy, hands up 0.3 s early | 0% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, easy, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, normal, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, hard, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 0% / 90% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 0% / 90% | 0% / 0% | 0% / 0% |
| Block of a 22 m/s attack | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |
| Standing float serve | 100% / 100% | 0% / 100% | 0% / 100% | 0% / 0% |
