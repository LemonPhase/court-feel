# E. AHEAD, REWIND and the mix

## What a player sees of other people’s touches

The 1608 touches of the ten rally games (10 seeds, 300 s each). For each design: how late a touch that is not the viewer’s own is on their screen, how far the ball then jumps (median / 95th percentile, m; all touches, and spikes), and the share of touches that come with no jump at all. AHEAD: late by the viewer’s round trip plus a 17 ms buffer, every touch, an AI’s too; "no jump" is the share the server could announce that far ahead with its outcome if a touch were resolved when it is committed (the latency experiments’ rule; the game has no such code, so today it is 0%). REWIND, movement on arrival: a lagging person’s touch is late by that person’s command age for everybody; an AI’s touch is not late at all. REWIND, movement at its stamp: late only by what the command’s lead leaves (the brains’ leads; a person’s set push has none).

### AHEAD: every touch that is not the viewer’s own

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 33 ms | 67 ms | 117 ms | 167 ms |
| jump, any touch | 0.62 / 1.11 | 1.22 / 2.16 | 2.01 / 3.68 | 2.70 / 5.17 |
| jump, a spike | 0.97 / 1.14 | 1.91 / 2.25 | 3.29 / 3.88 | 4.64 / 5.46 |
| no jump at all | 0% | 0% | 0% | 0% |
| no jump, if touches were resolved when committed | 63% | 56% | 43% | 26% |
| jump then, any touch | 0.00 / 0.95 | 0.00 / 1.90 | 1.28 / 3.63 | 2.48 / 5.17 |

### REWIND, movement on arrival: a lagging person’s touch, for everybody

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 25 ms | 50 ms | 100 ms | 150 ms |
| jump, any touch | 0.47 / 0.83 | 0.92 / 1.64 | 1.76 / 3.19 | 2.48 / 4.68 |
| jump, a spike | 0.73 / 0.86 | 1.44 / 1.70 | 2.84 / 3.34 | 4.19 / 4.94 |
| no jump at all | 0% | 0% | 0% | 0% |

### REWIND, movement at its stamp: a lagging person’s touch, for everybody

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 25 ms | 50 ms | 100 ms | 150 ms |
| jump, any touch | 0.00 / 0.00 | 0.00 / 0.00 | 0.00 / 0.56 | 0.00 / 1.89 |
| jump, a spike | 0.00 / 0.00 | 0.00 / 0.00 | 0.00 / 0.28 | 1.09 / 1.93 |
| no jump at all | 99% | 97% | 90% | 61% |

## The mix: how often a command misses its tick, and by how much

The latency experiments’ link model (their experiment D; chosen distributions, not a measured network): 600000 commands a case, a packet a tick, each packet carrying the last 2 commands again. A client runs AHEAD by its one-way delay plus the buffer in the first column. "Misses": the share of commands that are not at the server when their tick is played. For those, how late they are (ms): median / 95th percentile / the latest that arrived at all; and the share of all commands that a rewind bounded at 25, 50 and 100 ms would still not reach ("lost": no packet carrying the command arrived).

### Wired, 1% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 1.03% | 1.3 / 3.2 / 12.3 | 0.000% | 0.000% | 0.000% | 0.0003% |
| 17 ms | 0.01% | 0.7 / 2.5 / 3.3 | 0.000% | 0.000% | 0.000% | 0.0003% |
| 25 ms | 0.00% | – | 0.000% | 0.000% | 0.000% | 0.0003% |
| 33 ms | 0.00% | – | 0.000% | 0.000% | 0.000% | 0.0003% |

### Wi-Fi, 1% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 25.19% | 2.6 / 10.1 / 63.6 | 0.013% | 0.001% | 0.000% | 0.0003% |
| 17 ms | 1.89% | 1.7 / 7.8 / 54.6 | 0.003% | 0.001% | 0.000% | 0.0003% |
| 25 ms | 0.09% | 2.3 / 13.9 / 46.6 | 0.001% | 0.000% | 0.000% | 0.0003% |
| 33 ms | 0.01% | 4.2 / 18.6 / 38.6 | 0.001% | 0.000% | 0.000% | 0.0003% |

### Wi-Fi with stalls, 2% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 26.88% | 2.8 / 13.2 / 95.8 | 0.637% | 0.183% | 0.000% | 0.0003% |
| 17 ms | 3.21% | 3.1 / 43.1 / 86.8 | 0.438% | 0.087% | 0.000% | 0.0003% |
| 25 ms | 0.94% | 15.3 / 47.2 / 78.8 | 0.296% | 0.032% | 0.000% | 0.0003% |
| 33 ms | 0.64% | 15.5 / 41.8 / 70.8 | 0.183% | 0.003% | 0.000% | 0.0003% |

### Over a WebSocket (from ../websocket-loss/RESULTS.md)

The model above loses packets one by one and nothing waits. A room server reached over a WebSocket is one ordered stream: a lost packet holds back everything behind it until it has been sent again. `../websocket-loss/RESULTS.md` measured that on real kernel TCP over an impaired path (not a real network); these rows are copied from its conclusion, not measured here. Inputs at 60 messages a second, a client buffer of 33 ms. A lost packet stalls delivery for about one message gap plus one and a quarter round trips: 37 ms at a 20 ms round trip, 47 ms at 30, 67 ms at 50, 115 to 130 ms at 100, up to 200 ms at 150.

| Round trip | Loss | Commands that miss their tick | Late by: median / 95th (ms) | Beyond a 150 ms rewind |
| --- | --- | --- | --- | --- |
| 20 ms | 0.1% | 0.10% | 13 / 22 | 0 |
| 20 ms | 1% | 1.3% | 13 / 33 | 0.02% |
| 20 ms | 2% | 2.5% | 13 / 31 | 0 |
| 30 ms | 0.1% | 0.17% | 15 / 39 | 0 |
| 30 ms | 1% | 1.8% | 15 / 39 | 0 |
| 50 ms | 0.1% | 0.32% | 26 / 44 | 0 |
| 50 ms | 1% | 3.4% | 25 / 45 | 0 |
| 50 ms | 2% | 7.0% | 21 / 59 | 0 |

So over a WebSocket the mix’s rescue is not a few milliseconds, as in the model, but one to three ticks at the median and 22 to 59 ms at the 95th percentile, for one command in 300 to 1000 on a good link and one in 15 to 80 at 1 to 2% loss. A rescue bound of 50 ms reaches the 95th percentile at 20 to 30 ms round trip and falls just short of it at 50 ms.
