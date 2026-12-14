# D. The server’s checks, and what gets past them

## The checks

A command carries the session it came in on, the seat it is for, its number in that client’s stream, and the tick the client says it is for. The validator (`lib/validate.ts`) answers with the tick the server takes it to be for. In layers, each added to the one before:

- **Membership.** The session is in this room and in the seat the command names; otherwise the command is refused.
- **The bound.** A stamp older than the bound is taken to be exactly the bound old (the rest is real lateness, and is judged as such). A stamp from the future is taken as now.
- **Order and rate.** Sequence numbers only go up (a command that was repeated in a later packet is dropped). The stamp moves with the sequence number, one tick a command; the difference between them may shift by one tick at most once a second (a client re-timing its clock), and any other stamp is replaced by the one its place in the stream gives. At most one command a tick, with room for the burst a stalled link lets through at once (the bound plus 50 ms).
- **The tie to the server’s own measurement.** The server pings each client four times a second and keeps the least of the last 16 round trips. A stamp may be as old as that round trip, plus the interpolation delay the protocol fixes (none here), plus a tolerance for jitter (2 ticks, 17 ms), and never older than the bound. Older is taken as that old.
- **Late button commands counted.** Of a client’s last 20 button commands, those more than one tick older than its measured round trip are counted; at 5 the client loses its tolerance.

## Part 1: how much earlier than the truth a button command is placed

Streams of 24000 commands (200 s), a moment worth timing every 2 s. Every dishonest client is really 20 ms away (its honest stamps would be 3 ticks, 25 ms, old). "Ahead": on its button commands, how much later the client had really seen the game than the tick the server placed the command on: time it had to watch before deciding. The most on any button command (ms), and the share of button commands placed at least a tick early. For the two honest clients the cell is what the checks cost them: the share of their button commands placed later than their stamp and the most by which (ms).

### Bound 50 ms

| Client | The bound alone | + stamps in step with the stream, and the rate | + tied to the measured round trip | + late button commands counted |
| --- | --- | --- | --- | --- |
| Honest, 20 ms away, clean link | untouched | untouched | untouched | untouched |
| Honest, 20 ms away, Wi-Fi that stalls | 5% placed late, at most 108 ms | 4% placed late, at most 25 ms (85 refused) | 6% placed late, at most 33 ms (85 refused) | 13% placed late, at most 33 ms (tolerance taken away, 85 refused) |
| 1. Stamps every command as early as the bound lets it | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2. Holds a touch until it has seen where the ball went, then back-dates it | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2b. The same, on one touch in eight | 25 ms, 13% of button commands | 25 ms, 13% of button commands | 17 ms, 13% of button commands | 17 ms, 13% of button commands |
| 3. Stamps that jump around | 25 ms, 100% of button commands | 25 ms, 94% of button commands (17915 stamps replaced) | 17 ms, 94% of button commands (17915 stamps replaced) | 17 ms, 14% of button commands (tolerance taken away, 17915 stamps replaced) |
| 4. Really 20 ms away, claims the bound | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 25 ms, 100% of button commands |

### Bound 100 ms

| Client | The bound alone | + stamps in step with the stream, and the rate | + tied to the measured round trip | + late button commands counted |
| --- | --- | --- | --- | --- |
| Honest, 20 ms away, clean link | untouched | untouched | untouched | untouched |
| Honest, 20 ms away, Wi-Fi that stalls | 1% placed late, at most 58 ms | 1% placed late, at most 58 ms (27 refused) | 7% placed late, at most 117 ms (27 refused) | 14% placed late, at most 117 ms (tolerance taken away, 27 refused) |
| 1. Stamps every command as early as the bound lets it | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2. Holds a touch until it has seen where the ball went, then back-dates it | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2b. The same, on one touch in eight | 75 ms, 13% of button commands | 75 ms, 13% of button commands | 17 ms, 13% of button commands | 17 ms, 13% of button commands |
| 3. Stamps that jump around | 75 ms, 100% of button commands | 75 ms, 88% of button commands (21472 stamps replaced) | 17 ms, 88% of button commands (21472 stamps replaced) | 17 ms, 12% of button commands (tolerance taken away, 21472 stamps replaced) |
| 4. Really 20 ms away, claims the bound | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 75 ms, 100% of button commands |

### Bound 150 ms

| Client | The bound alone | + stamps in step with the stream, and the rate | + tied to the measured round trip | + late button commands counted |
| --- | --- | --- | --- | --- |
| Honest, 20 ms away, clean link | untouched | untouched | untouched | untouched |
| Honest, 20 ms away, Wi-Fi that stalls | 1% placed late, at most 8 ms | 1% placed late, at most 8 ms (6 refused) | 7% placed late, at most 117 ms (6 refused) | 14% placed late, at most 117 ms (tolerance taken away, 6 refused) |
| 1. Stamps every command as early as the bound lets it | 125 ms, 100% of button commands | 125 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2. Holds a touch until it has seen where the ball went, then back-dates it | 125 ms, 100% of button commands | 125 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2b. The same, on one touch in eight | 125 ms, 13% of button commands | 125 ms, 13% of button commands | 17 ms, 13% of button commands | 17 ms, 13% of button commands |
| 3. Stamps that jump around | 125 ms, 100% of button commands | 83 ms, 98% of button commands (22295 stamps replaced) | 17 ms, 98% of button commands (22295 stamps replaced) | 17 ms, 8% of button commands (tolerance taken away, 22295 stamps replaced) |
| 4. Really 20 ms away, claims the bound | 125 ms, 100% of button commands | 125 ms, 100% of button commands | 125 ms, 100% of button commands | 125 ms, 100% of button commands |

What each client does:

- **Honest, 20 ms away, clean link**: stamps each command with the tick it is showing, sends it at once.
- **Honest, 20 ms away, Wi-Fi that stalls**: the same, over the latency experiments’ worst link: jitter with a heavy tail (median 4 ms, 99.9% under 89 ms) and a stall of 20 to 80 ms about every 4 s; a command never overtakes the one before it.
- **1. Stamps every command as early as the bound lets it**: really 20 ms away; subtracts a constant from every stamp so each reads exactly as old as the bound, and so acts on everything that much later than it claims. Answers pings at once.
- **2. Holds a touch until it has seen where the ball went, then back-dates it**: honest stamps, but at every moment worth timing it stops sending for as long as the bound lets it, watches, and then sends the held commands in one burst with the stamps they would have had.
- **2b. The same, on one touch in eight**: as 2, but only for the touches that matter most to it.
- **3. Stamps that jump around**: every command is stamped a different, random amount into the past, up to the bound; the button commands the full amount.
- **4. Really 20 ms away, claims the bound**: as 1, and it also holds back its answer to every ping by the same amount, so the server measures the round trip it claims.

## Part 2: what that is worth in grades, on the real simulation

The validator in front of experiment B’s replay server. The client is really 20 ms away and makes every touch as late as the bound lets it hide (bound less 25 ms: 25 ms, 75 ms, 125 ms), having watched the ball that much longer, and stamps each command as if it had been on time. Each cell, in order: what hands that late honestly earn → **what the bound alone gives them** → what the tie to the measured round trip gives them → **what it gives a client that also holds back its pings (client 4)**.

| Touch | bound 50 ms: 25 ms hidden | bound 100 ms: 75 ms hidden | bound 150 ms: 125 ms hidden |
| --- | --- | --- | --- |
| Pass (serve pace) | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Good, lands 0.32 m off → **Perfect, the on-time touch** → Good, lands 0.32 m off → **Perfect, the on-time touch** |
| Dig, 25 m/s | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Late, lands 3.17 m off → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Late (Platform late), lands 3.17 m off → **Perfect, the on-time touch** → Late (Platform late), lands 3.17 m off → **Perfect, the on-time touch** |
| Set, Easy, hands up early | Perfect (Green) → **Perfect, the on-time touch** → Perfect (Green) → **Perfect, the on-time touch** | Good → **Perfect, the on-time touch** → Perfect (Green) → **Perfect, the on-time touch** | Late, lands 0.66 m off → **Perfect, the on-time touch** → Good → **Perfect, the on-time touch** |
| Set, Hard | Perfect (Green) → **Perfect, the on-time touch** → Perfect (Green) → **Perfect, the on-time touch** | never touched → **Perfect, the on-time touch** → Perfect (Green), lands 0.07 m off → **Perfect, the on-time touch** | never touched → **Perfect, the on-time touch** → never touched → **Perfect, the on-time touch** |
| Approach and spike | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Good, lands 4.24 m off → **Perfect, the on-time touch** → Good, lands 4.65 m off → **Perfect, the on-time touch** |
| Block | Perfect (Stuff!) → **Perfect, the on-time touch** → Perfect (Stuff!) → **Perfect, the on-time touch** | Perfect (Stuff!), lands 0.05 m off → **Perfect, the on-time touch** → Perfect (Stuff!) → **Perfect, the on-time touch** | Perfect (Stuff!), lands 0.17 m off → **Perfect, the on-time touch** → Perfect (Stuff!), lands 0.10 m off → **Perfect, the on-time touch** |
| Float serve | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** | Perfect → **Perfect, the on-time touch** → Perfect → **Perfect, the on-time touch** |

## What the hidden time is worth to a body

With movement played at its stamp, the same back-dating moves the body too. How far an athlete gets from a standstill in the hidden time (a real `Athlete` stepped with the stick held over), and how far a ball travels in it.

| Hidden time | Libero, shuffling sideways (m) | Libero, sprinting sideways (m) | Middle, shuffling along the net (m) | A 25 m/s spike travels (m) | A 17 m/s serve travels (m) |
| --- | --- | --- | --- | --- | --- |
| 25 ms | 0.01 | 0.01 | 0.01 | 0.63 | 0.42 |
| 75 ms | 0.06 | 0.06 | 0.05 | 1.88 | 1.27 |
| 125 ms | 0.16 | 0.16 | 0.13 | 3.13 | 2.13 |
