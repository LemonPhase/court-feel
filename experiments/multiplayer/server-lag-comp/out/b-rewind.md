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

Distances in metres between the seat’s athlete on the server and the athlete its player saw. "At the press": when the last button command before the touch arrives, against where the player’s own athlete was when they pressed. "At the touch": on the tick the ball is at the hand in the server’s present (when a server that does not rewind has to resolve it), and d later (when a server that tests against the ball d ago resolves it). "Replay": with movement played at its stamp, how far the athlete as it stands is from the truth on any tick, and how far the athlete the server was showing everyone else was from where it turned out to be (the seat was taken to hold what it last held).

| Touch | d | On arrival, at the press (assists on the present ball) | On arrival, at the press (assists on the ball d ago) | On arrival, at the touch: the ball’s tick | On arrival, at the touch: d later | Replay: as it stands | Replay: shown to others, at most |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Approach and spike | 25 ms | 0.01 | 0 | 0.05 | 0 | 0 | 0.01 |
| Approach and spike | 50 ms | 0.02 | 0 | 0.10 | 0 | 0 | 0.03 |
| Approach and spike | 100 ms | 0.04 | 0 | 0.20 | 0 | 0 | 0.13 |
| Approach and spike | 150 ms | 0.05 | 0 | 0.31 | 0 | 0 | 0.28 |
| Block | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Block | 50 ms | 0 | 0 | 0.01 | 0 | 0 | 0 |
| Block | 100 ms | 0 | 0 | 0.04 | 0 | 0 | 0 |
| Block | 150 ms | 0 | 0 | 0.09 | 0 | 0 | 0 |
| Float serve | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |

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

"Rewinds": how many times the server changed the past. "Steps again": fixed steps played a second time for them (the ball’s step alone for the first four, the whole simulation’s for the replay). "Jump": the furthest the present ball moved in one rewind. "Bounces taken back": floor contacts of the old flight the server had already seen. "Told": how many times the contact system announced a touch by this athlete (1 is the touch itself; more means a touch was announced and then replaced).

| Touch | d | Server | Rewinds | Steps again | Jump (m) | Bounces taken back | Told |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | Rewind the ball only | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Rewind the ball and the clock | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 0.66 | 0 | 1 |
| Pass (serve pace) | 25 ms | Movement at its stamp: put back and replay | 1 | 3 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball only | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball and the clock | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.16 | 0 | 1 |
| Pass (serve pace) | 50 ms | Movement at its stamp: put back and replay | 1 | 6 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 1.47 | 1 | 1 |
| Pass (serve pace) | 100 ms | Movement at its stamp: put back and replay | 1 | 12 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball only | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball and the clock | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball, the clock and the athlete’s action | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 1.78 | 1 | 1 |
| Pass (serve pace) | 150 ms | Movement at its stamp: put back and replay | 1 | 18 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball only | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball and the clock | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 1.06 | 0 | 1 |
| Dig, 25 m/s | 25 ms | Movement at its stamp: put back and replay | 1 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball only | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball and the clock | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.74 | 0 | 1 |
| Dig, 25 m/s | 50 ms | Movement at its stamp: put back and replay | 1 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 2.66 | 1 | 1 |
| Dig, 25 m/s | 100 ms | Movement at its stamp: put back and replay | 1 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball only | 1 | 18 | 0.81 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball and the clock | 1 | 18 | 0.80 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 18 | 0.80 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 3.61 | 1 | 1 |
| Dig, 25 m/s | 150 ms | Movement at its stamp: put back and replay | 1 | 18 | 0.80 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball only | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball and the clock | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball, the clock and the athlete’s action | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball only | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball and the clock | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball, the clock and the athlete’s action | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball only | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball and the clock | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball, the clock and the athlete’s action | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball only | 0 | 36 | – | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball and the clock | 0 | 36 | – | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 36 | 1.29 | 0 | 2 |
| Set, Easy, hands up early | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Easy, catch timed | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Easy, catch timed | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Normal | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Normal | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Normal | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Normal | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Normal | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Normal | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Hard | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Hard | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Hard | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Hard | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Hard | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Hard | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Approach and spike | 25 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 1.02 | 0 | 1 |
| Approach and spike | 25 ms | Movement at its stamp: put back and replay | 5 | 15 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball only | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball and the clock | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.76 | 0 | 1 |
| Approach and spike | 50 ms | Movement at its stamp: put back and replay | 5 | 30 | – | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball only | 0 | 48 | – | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball and the clock | 1 | 48 | 0.26 | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball, the clock and the athlete’s action | 1 | 48 | 0.26 | 0 | 1 |
| Approach and spike | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 3.22 | 0 | 1 |
| Approach and spike | 100 ms | Movement at its stamp: put back and replay | 5 | 60 | 0.26 | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball only | 0 | 72 | – | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball and the clock | 1 | 72 | 1.76 | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 72 | 1.76 | 0 | 1 |
| Approach and spike | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 4.63 | 0 | 1 |
| Approach and spike | 150 ms | Movement at its stamp: put back and replay | 5 | 90 | 1.76 | 0 | 1 |
| Block | 25 ms | Rewind the ball only | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Rewind the ball and the clock | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 0.96 | 0 | 1 |
| Block | 25 ms | Movement at its stamp: put back and replay | 3 | 9 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball only | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball and the clock | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.66 | 0 | 1 |
| Block | 50 ms | Movement at its stamp: put back and replay | 3 | 18 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball only | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball and the clock | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 3.03 | 0 | 1 |
| Block | 100 ms | Movement at its stamp: put back and replay | 3 | 36 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball only | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball and the clock | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball, the clock and the athlete’s action | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 4.37 | 0 | 1 |
| Block | 150 ms | Movement at its stamp: put back and replay | 3 | 54 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball only | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball and the clock | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball, the clock and the athlete’s action | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Movement on arrival, the seat’s ball d ago | 2 | 6 | 0.61 | 0 | 1 |
| Float serve | 25 ms | Movement at its stamp: put back and replay | 4 | 12 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball only | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball and the clock | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball, the clock and the athlete’s action | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Movement on arrival, the seat’s ball d ago | 2 | 12 | 1.07 | 0 | 1 |
| Float serve | 50 ms | Movement at its stamp: put back and replay | 4 | 24 | – | 0 | 1 |
| Float serve | 100 ms | Rewind the ball only | 1 | 48 | – | 0 | 1 |
| Float serve | 100 ms | Rewind the ball and the clock | 2 | 48 | 0.15 | 0 | 1 |
| Float serve | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 48 | 0.15 | 0 | 1 |
| Float serve | 100 ms | Movement on arrival, the seat’s ball d ago | 2 | 24 | 1.97 | 0 | 1 |
| Float serve | 100 ms | Movement at its stamp: put back and replay | 4 | 48 | 0.15 | 0 | 1 |
| Float serve | 150 ms | Rewind the ball only | 1 | 72 | – | 0 | 1 |
| Float serve | 150 ms | Rewind the ball and the clock | 2 | 72 | 1.07 | 0 | 1 |
| Float serve | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 72 | 1.07 | 0 | 1 |
| Float serve | 150 ms | Movement on arrival, the seat’s ball d ago | 2 | 36 | 2.86 | 0 | 1 |
| Float serve | 150 ms | Movement at its stamp: put back and replay | 4 | 72 | 1.07 | 0 | 1 |

## How much has to be kept a tick

The values the harness copied every tick to be able to put a one-seat scene back (numbers, flags and references; a 200 ms history is 24 of these). For a room, the bodies, actions and seats are per athlete.

| Part | Values |
| --- | --- |
| ball | 1454 |
| prediction | 4447 |
| judge | 7 |
| contact | 100 |
| bodies | 84 |
| actions | 70 |
| seat | 27 |
| dice | 1 |
