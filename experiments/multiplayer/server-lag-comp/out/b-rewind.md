# B. Placing a late touch into the ball’s past

Every command of a seat reaches the server d after its stamp: 20 ms round trip is 3 steps (25 ms), 50 ms round trip is 6 steps (50 ms), 100 ms round trip is 12 steps (100 ms), 150 ms round trip is 18 steps (150 ms). No interpolation delay is added; with 50 ms of it the same table is read one column to the right. "=": the touch is the touch made with no lag: the same grade and note, the same timing error, the same ball off it to the last digit kept (a millionth of a metre and of a metre a second), and the same ball on every later tick. Otherwise the cell says how it differs.

## Judged on arrival

What the server does: nothing is rewound (experiment A, with every command late by the same d).

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +100 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +25 ms | same grade; timing +50 ms | Late (Platform late); timing +100 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off | Late (Side dig); timing +117 ms; ball off it 3.08 m/s and 0.84 m off; lands 4.58 m off |
| Set, Easy, hands up early | same grade; timing +25 ms; ball off it 0.03 m/s and 0.02 m off; lands 0.01 m off | same grade; timing +50 ms; ball off it 0.05 m/s and 0.03 m off | Good (Outside); timing +100 ms; ball off it 0.10 m/s and 0.07 m off; lands 0.01 m off | **a lift** |
| Set, Easy, catch timed | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Set, Normal | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Set, Hard | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Approach and spike | same grade; timing +17 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | Good; timing +81 ms; ball off it 4.20 m/s and 0.32 m off; lands 0.01 m off | Late (Swing late); timing +122 ms; ball off it 14.08 m/s and 0.67 m off; lands 6.76 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; the ball later 0.42 m off | same grade; the ball later 0.84 m off | same grade; the ball later 1.67 m off | same grade; the ball later 2.47 m off |

## Rewind the ball only

What the server does: on a button command: the ball put back to the stamped tick, the command heard, the seat’s touches tried tick by tick with the athlete as it now is, the ball flown on to the present. The clock is left where it is.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +100 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +25 ms | same grade; timing +50 ms | Late (Platform late); timing +100 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off | Late (Platform late); timing +133 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off |
| Set, Easy, hands up early | same grade; timing +25 ms | same grade; timing +50 ms | Good (Outside); timing +100 ms | **a lift** |
| Set, Easy, catch timed | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Set, Normal | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Set, Hard | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Approach and spike | same grade; timing +17 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | Good; timing +81 ms; ball off it 4.20 m/s and 0.32 m off; lands 0.01 m off | Late (Swing late); timing +122 ms; ball off it 14.08 m/s and 0.67 m off; lands 6.76 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +97 ms; ball off it 1.57 m/s and 0.22 m off; lands 0.88 m off | Late (Swing late); timing +147 ms; ball off it 3.75 m/s and 0.46 m off; lands 2.76 m off |

## Rewind the ball and the clock

What the server does: the same, with the simulation clock put back too while the command is heard and the touches are tried.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | **a lift** |
| Set, Easy, catch timed | = | = | = | **a lift** |
| Set, Normal | = | = | = | **a lift** |
| Set, Hard | = | = | = | **a lift** |
| Approach and spike | same grade; the ball later 0 m off | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = | = | = |

## Rewind the ball, the clock and the athlete’s action

What the server does: the same, and the athlete’s action (its timers, whether it is held, whether it is resolved) and the contact system’s memory of it are put back to the stamped tick. The body stays where it now is.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | same grade; the ball later 0 m off | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = | = | = |

## Movement on arrival, the seat’s ball d ago

What the server does: movement is played when it arrives, and everything this seat’s athlete does with the ball (its assists, its contacts) is tested every tick against the ball as it was d ticks ago; a touch is flown on d ticks to the present.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | = | = | = | = |
| Block | = | = | = | = |
| Float serve | = | = | = | = |

## Movement at its stamp: put back and replay

What the server does: the ball, the clock, the athlete (body and action), the seat, the contact system, the judge and the dice are put back to the stamped tick and the ticks to the present are played again with the command in its place; until a command arrives the seat is taken to hold what it last held.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | = | = | = | = |
| Block | = | = | = | = |
| Float serve | = | = | = | = |

The last two reproduce the touch in 72 of 72 cases.

## Where the athlete is on the server

Only the spike and the block are listed: in the other scenes the athlete stands still, and every column is 0. Distances in metres between the seat’s athlete on the server and the athlete its player saw. "At the press": when the last button command before the touch arrives, against where the player’s own athlete was when they pressed. "At the touch": on the tick the ball is at the hand in the server’s present (when a server that does not rewind has to resolve it), and d later (when a server that tests against the ball d ago resolves it). "Replay": with movement played at its stamp, how far the athlete as it stands is from the truth on any tick, and how far the athlete the server was showing everyone else was from where it turned out to be (the seat was taken to hold what it last held).

| Touch | d | On arrival, at the press (assists on the present ball) | On arrival, at the press (assists on the ball d ago) | On arrival, at the touch: the ball’s tick | On arrival, at the touch: d later | Replay: as it stands | Replay: shown to others, at most |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Approach and spike | 25 ms | 0.01 | 0 | 0.05 | 0 | 0 | 0.01 |
| Approach and spike | 50 ms | 0.02 | 0 | 0.10 | 0 | 0 | 0.03 |
| Approach and spike | 100 ms | 0.04 | 0 | 0.20 | 0 | 0 | 0.13 |
| Approach and spike | 150 ms | 0.05 | 0 | 0.31 | 0 | 0 | 0.28 |
| Block | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Block | 50 ms | 0 | 0 | 0.01 | 0 | 0 | 0 |
| Block | 100 ms | 0 | 0 | 0.04 | 0 | 0 | 0 |
| Block | 150 ms | 0 | 0 | 0.09 | 0 | 0 | 0 |

## One thing left as it is

The two ways that reproduce every touch, and the best of the brief’s own recipe, with one part not put back. The prediction is the ball’s cached flight (`BallEntity.ensurePrediction`): "made again" throws it away with every rewind, so it is dated by whoever asks first afterwards; "the present one kept" uses the prediction made for the ball as it now is for the ball put back.

### Replay, the clock not put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | same grade; timing +50 ms | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +50 ms | = |
| Set, Easy, hands up early | same grade; timing +50 ms | Late (Outside); timing +150 ms; ball off it 0.93 m/s and 0 m off; lands 0.99 m off |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing −8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; ball off it 0.25 m/s and 0.22 m off; lands 0.02 m off | = |

### Replay, the contact system’s memory not put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | = | = |
| Block | = | = |
| Float serve | = | = |

### Replay, the prediction thrown away and made again

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

### Replay, the present prediction kept for the ball put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | **never touched** | **never touched** |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +7 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +7 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +7 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +7 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

### Seat’s ball d ago, the prediction made again every tick

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

### Ball, clock and action rewound, the prediction made again

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.18 m/s and 0.05 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.20 m/s and 0.05 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

### Ball, clock and action rewound, the present prediction kept

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | **never touched** | **never touched** |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = |

## The dice

The same scenes with the simulation’s own dice (seed 101), read against the touch with no lag and the same dice. In the second half something else rolls the one shared stream once every tick, as a brain somewhere on the court does: a touch resolved d later than its tick then finds the dice d rolls further on. (The block throws no dice.)

| Touch | The dice | d | Replay, dice put back | Replay, dice not put back | Seat’s ball d ago | Ball, clock and action rewound |
| --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | nobody else rolls | 50 ms | = | = | = | = |
| Pass (serve pace) | nobody else rolls | 150 ms | = | = | = | = |
| Pass (serve pace) | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.10 m/s and 0 m off; lands 0.12 m off | same grade; ball off it 0.10 m/s and 0 m off; lands 0.12 m off | = |
| Pass (serve pace) | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.08 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.08 m/s and 0 m off; lands 0.07 m off | = |
| Dig, 25 m/s | nobody else rolls | 50 ms | = | = | = | = |
| Dig, 25 m/s | nobody else rolls | 150 ms | = | = | = | = |
| Dig, 25 m/s | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.22 m/s and 0 m off; lands 0.33 m off | same grade; ball off it 0.22 m/s and 0 m off; lands 0.33 m off | = |
| Dig, 25 m/s | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.14 m/s and 0 m off; lands 0.24 m off | same grade; ball off it 0.14 m/s and 0 m off; lands 0.24 m off | same grade; ball off it 0.31 m/s and 0 m off; lands 0.52 m off |
| Set, Easy, hands up early | nobody else rolls | 50 ms | = | = | = | = |
| Set, Easy, hands up early | nobody else rolls | 150 ms | = | = | = | = |
| Set, Easy, hands up early | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.07 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.05 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.05 m/s and 0 m off; lands 0.08 m off |
| Set, Easy, hands up early | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.04 m/s and 0 m off; lands 0.04 m off | same grade; ball off it 0.02 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 0.04 m/s and 0 m off; lands 0.03 m off |
| Approach and spike | nobody else rolls | 50 ms | = | = | = | same grade; ball off it 0.02 m/s and 0 m off |
| Approach and spike | nobody else rolls | 150 ms | = | = | = | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Approach and spike | something else rolls once a tick | 50 ms | = | = | = | same grade; ball off it 0.02 m/s and 0 m off |
| Approach and spike | something else rolls once a tick | 150 ms | = | = | = | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Float serve | nobody else rolls | 50 ms | = | = | = | = |
| Float serve | nobody else rolls | 150 ms | = | = | = | = |
| Float serve | something else rolls once a tick | 50 ms | = | same grade; lands 0.10 m off | same grade; lands 0.05 m off | = |
| Float serve | something else rolls once a tick | 150 ms | = | same grade; lands 0.30 m off | same grade; lands 0.88 m off | same grade; lands 0.05 m off |

## What each rewind costs in these scenes

For three servers: the furthest the present ball moved in one rewind (what every other machine sees as a jump), then in brackets how many times the server changed the past and how many fixed steps it played a second time for it (the ball’s step alone for the first two, the whole simulation’s for the replay). "Bounce taken back": a floor contact of the old flight the server had already seen. "Told n times": the contact system announced a touch by this athlete, and then another in its place (the lift, then the set).

| Touch | d | Ball, clock and action rewound | Movement on arrival, the seat’s ball d ago | Movement at its stamp: put back and replay |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | none (0, 3) | 0.66 m (1, 3) | none (1, 3) |
| Pass (serve pace) | 50 ms | none (0, 6) | 1.16 m (1, 6) | none (1, 6) |
| Pass (serve pace) | 100 ms | none (0, 12) | 1.47 m (1, 12, 1 bounce taken back) | none (1, 12) |
| Pass (serve pace) | 150 ms | none (0, 18) | 1.78 m (1, 18, 1 bounce taken back) | none (1, 18) |
| Dig, 25 m/s | 25 ms | none (0, 3) | 1.06 m (1, 3) | none (1, 3) |
| Dig, 25 m/s | 50 ms | none (0, 6) | 1.74 m (1, 6) | none (1, 6) |
| Dig, 25 m/s | 100 ms | none (0, 12) | 2.66 m (1, 12, 1 bounce taken back) | none (1, 12) |
| Dig, 25 m/s | 150 ms | 0.80 m (1, 18) | 3.61 m (1, 18, 1 bounce taken back) | 0.80 m (1, 18) |
| Set, Easy, hands up early | 25 ms | 0.23 m (1, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Easy, hands up early | 50 ms | 0.45 m (1, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Easy, hands up early | 100 ms | 0.88 m (1, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Easy, hands up early | 150 ms | 1.29 m (1, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Easy, catch timed | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Easy, catch timed | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Easy, catch timed | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Easy, catch timed | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Normal | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Normal | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Normal | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Normal | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Hard | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Hard | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Hard | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Hard | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Approach and spike | 25 ms | none (0, 12) | 1.02 m (1, 3) | none (5, 15) |
| Approach and spike | 50 ms | none (0, 24) | 1.76 m (1, 6) | none (5, 30) |
| Approach and spike | 100 ms | 0.26 m (1, 48) | 3.22 m (1, 12) | 0.26 m (5, 60) |
| Approach and spike | 150 ms | 1.76 m (1, 72) | 4.63 m (1, 18) | 1.76 m (5, 90) |
| Block | 25 ms | none (0, 9) | 0.96 m (1, 3) | none (3, 9) |
| Block | 50 ms | none (0, 18) | 1.66 m (1, 6) | none (3, 18) |
| Block | 100 ms | none (0, 36) | 3.03 m (1, 12) | none (3, 36) |
| Block | 150 ms | none (0, 54) | 4.37 m (1, 18) | none (3, 54) |
| Float serve | 25 ms | none (1, 12) | 0.61 m (2, 6) | none (4, 12) |
| Float serve | 50 ms | none (1, 24) | 1.07 m (2, 12) | none (4, 24) |
| Float serve | 100 ms | 0.15 m (2, 48) | 1.97 m (2, 24) | 0.15 m (4, 48) |
| Float serve | 150 ms | 1.07 m (2, 72) | 2.86 m (2, 36) | 1.07 m (4, 72) |

## How much has to be kept a tick

The values the harness copied every tick to be able to put a one-seat scene back (numbers, flags and references; a 200 ms history is 24 of these). For a room, the bodies, actions and seats are per athlete.

| Part | Values |
| --- | --- |
| ball | 1456 |
| prediction | 4447 |
| judge | 7 |
| contact | 105 |
| bodies | 86 |
| actions | 70 |
| seat | 27 |
| dice | 3 |
