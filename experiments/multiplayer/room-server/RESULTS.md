# What a dedicated room server costs: one room, many rooms, two cores

A throwaway headless room server was built and loaded on this machine to find out what a 2 vCPU / 4 GB machine could hold if the server ran the simulation (GitHub issue 18). This is measurement, not the start of the feature.

- **Commit measured:** `d2b35e2` (this checkout's `HEAD`). The comparison in section 7 is against `origin/main` at `3505e5a`, in a separate worktree outside the checkout.
- **Nothing here ran over a real network, on the real VM, or with a real browser.** The server and its clients were processes on one machine, talking over the loopback interface. The clients are bots: they send inputs and read snapshots, and do not draw, predict or play.
- **The machine:** a shared cloud VM with 4 cores of an Intel Xeon (it was restarted between sessions and came back as a 2.3 GHz model, then a 2.1 GHz one), 16 GB, Linux 6.18, Node 22.23.5. The server was pinned to cores 0 and 1 with `taskset` to stand in for 2 vCPU, and the bots to cores 2 and 3. A rented VM's vCPU may be slower than one of these cores, and may be shared with other tenants: every number below is for this machine.
- **The machine was not quiet for the main runs.** Other programs (other experiments in this repository) kept all four cores busy during the room ladders: 1.3 to 3.9 cores of other work in each window. Those runs were given real-time priority (`chrt -r 10`, SCHED_RR) so the server and the bots had the CPU the moment they asked. The same run on a quiet machine without the priority came out about 20% cheaper per step and about 15% better on late ticks (section 2, last rows), so the ladder numbers lean pessimistic. Each table says which runs were which ("other work").

## The answer in short

| Question | Answer |
|---|---|
| What does one room cost? | About 2% of a core with 6 to 12 clients at 30 snapshots a second, of which the simulation step is about 1% (65 to 100 µs a step, 120 steps a second). About 1.5 to 2 MB of memory. About 0.5 Mbit/s out with 6 clients and 1.1 Mbit/s with 12 |
| What limits a 2 vCPU / 4 GB machine first? | **Tick punctuality**, not CPU, memory or bandwidth. A room's step is usually 50 µs but takes over 4 ms about 25 times a minute and over a whole tick (8.33 ms) about 5 times a minute, when brains plan. Every room in the same event loop waits for it |
| How many rooms before the 99th-percentile tick is over 4 ms late? | About 10 rooms in one event loop. So about 20 on two cores with one loop a core |
| How many before CPU passes 50% and 70% of two cores? | With one loop a core and 12 clients a room: about 43 rooms and about 70. With 6 clients: about 52 and about 73. One loop alone is full (one core) at about 40 rooms with 12 clients and about 50 with 6 |
| How many before memory passes 2 GB? | Not reached. The slope is 1.5 to 2 MB a room, so on the order of 1000 rooms. No growth over 15 minutes |
| Suggested admission limit | **15 to 25 rooms** on 2 vCPU with one event loop per core (about 10 per loop), which is 90 to 300 players. A ceiling of 40 if ticks up to one tick late 1% of the time are acceptable. Assumptions in section 6 |
| Snapshot rate to start with | **30 a second.** 60 doubles the outbound data for no measured gain on the server side, and 20 saves a third of the data and almost no CPU |
| Outbound data for a month | About 0.29 GB for each room-hour with 6 players at 30 snapshots a second (0.24 measured as WebSocket frames, the rest an estimate for TCP, IP and TLS). Ten such rooms for three hours every evening: about **260 GB a month**. Twelve players a room: about 520 GB |

## What was built

Everything is in this folder. Bundles, `node_modules` and raw results are kept in a scratch directory outside the repository.

| File | What it is |
|---|---|
| `room.ts` | One room: a real Mini Rally (12 athletes) built headlessly as `../cross-engine/harness.ts` builds it. It steps one tick at a time, turns every touch into an encoded contact event and encodes a snapshot of the 12 athletes and the ball with the codec of `../webrtc-loopback/codec.ts` |
| `server.ts` | The server: N rooms, WebSocket clients (`ws` 8.23.2, or uWebSockets.js 20.51 with `--lib uws`), the tick loop, input checks, and every measurement |
| `bot.ts`, `hands.ts` | The clients, as separate processes: each bot sends a 110-byte input packet 60 times a second (the newest intent and the eight before it) and reads everything the room sends |
| `run.mjs`, `sweep.mjs`, `tables.mjs` | One measurement; a list of them; the tables below from the result files |
| `offline.ts` | Checks with no socket: step cost in plain Node, slow steps against garbage collection, rooms sharing a process, wire sizes |
| `shutdown.mjs` | What a client sees when the server is killed, drained or frozen |
| `tcpinfo_probe.py` | One hand-written client that asks the kernel how many TCP segments its connection carried |
| `build.mjs` | Bundles the above with esbuild, as `../cross-engine/build.mjs` does. `--root <checkout>` takes `src/` and `tests/` from another checkout |

**How rooms are driven.** A *host* is one event loop with one timer. Tick `n` is due at `t0 + n/120 s`, and the timer is always aimed at the next tick's own time, so one late wake-up does not push the ticks after it. On each tick the host makes one pass over all its rooms: play the seat's intent (every second tick, as the game's frame does), `Simulation.step`, the drill's frame, send any contact events, and on the room's turn build one snapshot and send each client its own copy. Rooms take turns for snapshots, so at 30 a second a quarter of the rooms send on each tick. A wake-up plays at most 4 ticks. If it is further behind than that, the older ticks are let go: the rooms run slow by that much and nothing spirals ("ticks let go" below).

Three ways to use two cores were tried: one host on the main thread (`--workers 0`, "one loop"), two worker threads each with its own loop and its own port (`--workers 2`), and two processes each pinned to one core (`--procs 2`).

**The timer.** Node's `setTimeout` works in whole milliseconds. The default here sleeps to the first millisecond at or after the tick, so a tick starts 0 to 2 ms late (mean 0.7 to 0.8 ms) and never early. The alternative (`--timer spin`) sleeps to a millisecond before and polls: the wake-up is then 0.07 ms late on average, but it costs 10% of a core doing nothing at one room, and makes 7 times as many garbage collections.

**Inputs.** Each message is checked before anything is decoded: binary, the right type byte, 1 to 9 intents and exactly the length that implies, the client's own seat number, a rate limit (72 a second with a burst of 12), a tick newer than the last one taken from that client, and a tick within half a second of the room's own. One that passes is decoded in full. **Client 0 holds the room's one seat** and its newest intent is handed to the seat on the next frame (`Seat.hear`). **Every other client's input is decoded, checked and dropped**: a drill has one seat today (`../multi-seat/RESULTS.md`). There is no jitter buffer and no use of the history.

**Who plays.** In the capacity runs a brain plays the seat's athlete as well (`autoUser`), so twelve brains play whole rallies. This is the heavier case: 60 µs a step in a tight loop against 27 to 39 µs with a human seat that loses each rally at its own touch. The seat still receives and runs the decoded intent every frame; the brain's commands win. One run (`human-`) has a human seat with bot hands that move the athlete and press buttons.

**The socket.** `perMessageDeflate` is off. **TCP_NODELAY is on** (Nagle's algorithm off): `ws` calls `setNoDelay()` on every socket, and `strace` showed `setsockopt(TCP_NODELAY, 1)` on the accepted socket for both `ws` and uWebSockets.js. So each snapshot leaves as its own TCP segment at once. A client more than 64 kB behind gets no snapshot until it drains (this never happened here).

**Rooms share a process safely.** A room played alone and the same room with four others stepped between each of its ticks gave the same play, tick for tick, for three seeds over 120 s (`offline.mjs isolation`), on this commit and on `origin/main`.

### To run it again

```bash
S=/tmp/room-server                      # any folder outside the repository
mkdir -p $S && (cd $S && npm init -y && npm install ws@8)
node experiments/multiplayer/room-server/build.mjs $S/dist
node $S/dist/offline.mjs cost 300 2     # step cost in a tight loop (cases 0 to 3), also: spikes, isolation, sizes
node experiments/multiplayer/room-server/run.mjs $S try --rooms 10 --clients 6 --snap 30
node experiments/multiplayer/room-server/sweep.mjs $S capacity cores rates bandwidth variants memory
node experiments/multiplayer/room-server/tables.mjs $S
node experiments/multiplayer/room-server/shutdown.mjs $S
```

Each run warms up for 10 s after the last client joins and measures for 45 s (the memory run 900 s). Before anyone joins, the server plays a throwaway room for 120 simulated seconds so the engine has compiled the hot paths, as a server that has been up for a while would have.

## 1. Step cost

The time inside `Simulation.step`, for each room on each tick.

| Where | Rooms | Mean | Median | 99th | 99.9th | Worst | Other work |
|---|---|---|---|---|---|---|---|
| Vitest, human seat with idle hands (`../tick-cost/`) | 1 | 50 µs | 26 µs | 613 µs | | 9.6 ms | quiet |
| Plain Node, tight loop, human seat with idle hands | 1 | 27 µs | 10 µs | 360 µs | 3.6 ms | 16 ms | quiet |
| Plain Node, tight loop, human seat, bot hands with buttons | 1 | 39 µs | 15 µs | 405 µs | 5.2 ms | 20 ms | quiet |
| Plain Node, tight loop, twelve brains | 1 | 60 µs | 20 µs | 870 µs | 7.1 ms | 27 to 39 ms | quiet |
| Server, 6 clients, 30 snapshots | 1 | 107 µs | 85 µs | 595 µs | 2.1 ms | 4.0 ms | quiet |
| Server, 6 clients, 30 snapshots | 1 | 136 µs | 110 µs | 620 µs | 2.6 ms | 4.2 ms | 3.9 cores |
| | 5 | 107 µs | 80 µs | 625 µs | 3.0 ms | 14 ms | 3.8 cores |
| | 10 | 101 µs | 75 µs | 645 µs | 3.0 ms | 15 ms | 3.6 cores |
| | 20 | 86 µs | 60 µs | 605 µs | 2.8 ms | 19 ms | 3.0 cores |
| | 20 | 68 µs | 45 µs | 550 µs | 2.5 ms | 13 ms | quiet |
| | 40 | 85 µs | 60 µs | 685 µs | 3.0 ms | 19 ms | 2.9 cores |
| | 80 (overloaded) | 97 µs | 65 µs | 850 µs | 3.6 ms | 24 ms | 2.3 cores |
| Server, 12 clients, 30 snapshots | 20 | 91 µs | 65 µs | 635 µs | 3.0 ms | 20 ms | 3.1 cores |
| | 40 | 86 µs | 60 µs | 650 µs | 3.0 ms | 19 ms | 2.5 cores |
| Server, human seat with bot hands, 6 clients | 20 | 66 µs | 45 µs | 565 µs | 2.3 ms | 22 ms | quiet |

The three "plain Node" rows were measured in the first session on the 2.3 GHz model; the server rows on the 2.1 GHz one.

- **It differs from the Vitest figure, in both directions.** The same case (human seat, idle hands) in plain Node is cheaper than under Vitest: 27 µs against 50. But a server does not run that case. With twelve brains playing whole rallies a step is 60 µs in a tight loop, and inside the server it is 65 to 135 µs.
- **A step costs more when it is the only thing the processor does every 8 ms.** With one room the median is 85 to 110 µs against 20 µs in a tight loop: the caches have gone cold between ticks. With 20 or more rooms played back to back the median falls to 45 to 60 µs.
- **The tail is the finding.** In 300 s of one room's play, 342 steps took over 1 ms and together made up 59% of all step time. A step is over 4 ms about 25 times a minute and over 8.33 ms about 5 times a minute. Only 131 of the 342 had a garbage collection inside, and collection was 22% of their time. The rest is the simulation: a profile puts it in the brains' planning (`act`, `evaluate`, `simulateApproach`, `chooseAim`, `planTo`) and in ball prediction (`ensurePrediction`), a third of them on the tick of a touch.
- Building and encoding a snapshot costs 12 µs on average. Decoding an input packet costs 0.6 µs.

## 2. Tick punctuality

How late a room's tick starts against its own time: the wake-up's lateness plus every room played before it in the same pass. All at 30 snapshots a second unless said.

| Hosts | Clients a room | Rooms | Mean | 99th | 99.9th | Worst | Over 4 ms | Over 8.33 ms | Wake-ups that played 2 to 4 ticks | Ticks let go | Other work |
|---|---|---|---|---|---|---|---|---|---|---|---|
| one loop | 6 | 1 | 0.74 ms | 1.60 ms | 3.2 ms | 17 ms | 0.09% | 0.06% | 0.04% | 0 | 3.9 cores |
| | 6 | 5 | 1.08 ms | 2.74 ms | 7.6 ms | 18 ms | 0.43% | 0.08% | 0.02% | 0 | 3.8 cores |
| | 6 | 10 | 1.41 ms | **4.22 ms** | 10 ms | 17 ms | 1.13% | 0.15% | 0.04% | 0 | 3.6 cores |
| | 6 | 20 | 1.82 ms | 6.28 ms | 14 ms | 22 ms | 3.47% | 0.55% | 0.17% | 0 | 3.0 cores |
| | 6 | 40 | 3.52 ms | 17.9 ms | 28 ms | 42 ms | 26.8% | 5.41% | 1.62% | 1 of 5400 | 2.9 cores |
| | 6 | 80 | 40 ms | 69 ms | 87 ms | 100 ms | 100% | 99.9% | 99.3% | 1901 of 5405 | 2.3 cores |
| one loop | 12 | 1 | 0.85 ms | 2.36 ms | 18 ms | 93 ms | 0.41% | 0.20% | 0.09% | 9 of 5400 | 3.9 cores |
| | 12 | 5 | 1.00 ms | 2.91 ms | 11 ms | 29 ms | 0.42% | 0.13% | 0.06% | 0 | 3.7 cores |
| | 12 | 10 | 1.30 ms | 3.87 ms | 10 ms | 21 ms | 0.89% | 0.12% | 0.06% | 0 | 3.5 cores |
| | 12 | 20 | 2.08 ms | 8.20 ms | 20 ms | 26 ms | 5.76% | 0.97% | 0.26% | 0 | 3.1 cores |
| | 12 | 40 | 7.30 ms | 39 ms | 50 ms | 62 ms | 50.5% | 23.3% | 8.51% | 58 of 5401 | 2.5 cores |
| | 12 | 80 | 46 ms | 75 ms | 92 ms | 106 ms | 100% | 100% | 100% | 2696 of 5412 | 1.9 cores |
| one loop, 60 snapshots | 12 | 10 | 1.44 ms | 3.75 ms | 11 ms | 20 ms | 0.80% | 0.13% | 0.04% | 0 | 3.5 cores |
| | 12 | 20 | 2.04 ms | 6.45 ms | 15 ms | 24 ms | 4.18% | 0.60% | 0.19% | 0 | 3.2 cores |
| | 12 | 40 | 3.53 ms | 16.0 ms | 28 ms | 35 ms | 30.0% | 4.37% | 1.22% | 0 | 2.6 cores |
| one loop, 20 snapshots | 12 | 20 | 1.73 ms | 5.32 ms | 13 ms | 23 ms | 2.40% | 0.38% | 0.09% | 0 | 3.1 cores |
| | 12 | 40 | 2.94 ms | 13.1 ms | 23 ms | 41 ms | 17.9% | 3.16% | 1.07% | 2 of 5400 | 1.6 cores |
| one loop, 1 client | 1 | 80 | 5.18 ms | 26 ms | 36 ms | 45 ms | 51.4% | 14.2% | 3.36% | 1 of 5401 | 1.7 cores |
| two worker threads | 6 | 40 | 1.94 ms | 7.33 ms | 17 ms | 29 ms | 4.66% | 0.75% | 0.23% | 0 | 2.9 cores |
| | 6 | 80 | 4.27 ms | 22 ms | 32 ms | 38 ms | 34.9% | 10.0% | 3.18% | 10 of 10801 | 1.8 cores |
| | 6 | 120 | 16 ms | 56 ms | 94 ms | 220 ms | 77.1% | 56.9% | 26.8% | 927 of 10794 | 1.3 cores |
| two worker threads | 12 | 40 | 1.93 ms | 9.34 ms | 21 ms | 34 ms | 5.46% | 1.24% | 0.46% | 0 | 2.5 cores |
| | 12 | 80 | 3.10 ms | 15.2 ms | 26 ms | 42 ms | 23.6% | 4.58% | 1.59% | 5 of 10801 | 1.5 cores |
| two processes | 12 | 40 | 2.11 ms | 11.6 ms | 32 ms | 94 ms | 5.16% | 1.33% | 0.51% | 23 of 10800 | 2.4 cores |
| | 12 | 80 | 5.28 ms | 35 ms | 66 ms | 93 ms | 35.5% | 14.7% | 5.17% | 147 of 10801 | 1.4 cores |
| one loop, quiet machine, no priority | 6 | 1 | 0.72 ms | 1.84 ms | 2.2 ms | 3.5 ms | 0.00% | 0.00% | 0.00% | 0 | quiet |
| | 6 | 20 | 1.70 ms | 5.25 ms | 13 ms | 16 ms | 2.42% | 0.23% | 0.02% | 0 | quiet |
| one loop, quiet, TLS in the process | 12 | 20 | 2.05 ms | 7.31 ms | 14 ms | 21 ms | 4.93% | 0.72% | 0.28% | 0 | quiet |
| one loop, quiet, polling timer | 6 | 20 | 1.08 ms | 5.21 ms | 13 ms | 19 ms | 1.95% | 0.31% | 0.07% | 0 | quiet |
| one loop, quiet, uWebSockets.js | 12 | 20 | 1.87 ms | 6.75 ms | 18 ms | 30 ms | 3.62% | 0.70% | 0.24% | 0 | quiet |
| | 12 | 40 | 3.05 ms | 14.3 ms | 27 ms | 40 ms | 19.8% | 3.92% | 1.16% | 0 | quiet |

- **The 99th-percentile tick passes 4 ms late at about 10 rooms in one loop**, at a quarter of a core of CPU. It is not load: it is one room's slow step holding up the rooms behind it in the pass, and with N rooms there are N times as many slow steps.
- **It follows rooms per loop, not rooms per machine.** 40 rooms in two worker threads (20 each) are as punctual as 20 rooms in one loop (7.3 to 9.3 ms against 6.3 to 8.2 ms). So the first lever is more loops with fewer rooms each. Two cores give two loops; more loops than cores were not tried.
- **Catch-up stays bounded.** Below about 40 rooms in a loop, under 2% of wake-ups play more than one tick, and at most a handful of ticks in 5400 are let go. Past the knee (80 rooms in one loop) the loop cannot keep up at all: every wake-up plays 4 ticks, a third to a half of all ticks are let go, and the rooms run at 50 to 65% of real speed. Nothing crashed and no client was disconnected.
- **Worker threads and processes are equal within the noise** at 40 rooms. At 80 the two processes were worse (35 ms against 15 ms at the 99th), with full garbage collections of 70 ms in one of them.
- **Snapshot rate barely moves punctuality.** At 20 rooms: 5.3, 8.2 and 6.5 ms for 20, 30 and 60 a second, which is inside the spread between runs.
- The single worst values at one room (17 ms, 93 ms) came on the busy machine and not on the quiet one (3.5 ms): they are this machine's other work, not the server.

## 3. Event-loop delay, CPU and garbage collection

Event-loop delay is `perf_hooks.monitorEventLoopDelay` at 1 ms resolution (an idle loop reads about 1.1 ms). CPU is user plus system for every thread of the server process from `process.cpuUsage()`; the loop's own thread is from `/proc/thread-self/stat`. Collections are from a `PerformanceObserver` on `gc`.

| Hosts | Clients a room | Rooms | Loop delay: mean / 99th / worst | CPU (user + system) | Of two cores | Busiest loop's thread | Collections a minute (full ones) | Longest | Paused a minute |
|---|---|---|---|---|---|---|---|---|---|
| one loop | 6 | 1 | 1.07 / 1.65 / 21 ms | 6.8% of a core (5 + 1) | 3.4% | 6% | 75 (0) | 1.3 ms | 37 ms |
| | 6 | 5 | 1.15 / 2.41 / 18 ms | 16.3% (13 + 3) | 8.1% | 15% | 255 (0) | 1.5 ms | 151 ms |
| | 6 | 10 | 1.25 / 3.38 / 18 ms | 27.2% (22 + 5) | 13.6% | 26% | 404 (0) | 1.8 ms | 294 ms |
| | 6 | 20 | 1.44 / 5.00 / 23 ms | 42.0% (35 + 7) | 21.0% | 40% | 800 (0) | 7.4 ms | 654 ms |
| | 6 | 40 | 2.38 / 10.6 / 45 ms | 75.5% (64 + 12) | 37.8% | 73% | 1559 (0) | 14 ms | 1481 ms |
| | 6 | 80 | 51 / 91 / 116 ms | 105.9% (88 + 18) | 53.0% | 98% | 2006 (13) | 18 ms | 3470 ms |
| one loop | 12 | 1 | 1.09 / 1.76 / 77 ms | 7.0% (6 + 1) | 3.5% | 6% | 91 (0) | 0.8 ms | 39 ms |
| | 12 | 5 | 1.13 / 2.19 / 31 ms | 16.9% (13 + 3) | 8.4% | 16% | 303 (0) | 2.6 ms | 175 ms |
| | 12 | 10 | 1.23 / 3.14 / 21 ms | 28.9% (23 + 6) | 14.4% | 27% | 481 (0) | 1.8 ms | 324 ms |
| | 12 | 20 | 1.52 / 5.70 / 25 ms | 55.3% (44 + 12) | 27.6% | 53% | 963 (0) | 7.4 ms | 799 ms |
| | 12 | 40 | 3.63 / 27 / 65 ms | 94.5% (74 + 20) | 47.2% | 90% | 1803 (0) | 2.6 ms | 1830 ms |
| | 12 | 80 | 66 / 107 / 121 ms | 106.7% (81 + 26) | 53.3% | 98% | 1927 (17) | 37 ms | 4145 ms |
| one loop, 60 snapshots | 12 | 20 | 1.50 / 5.24 / 23 ms | 49.6% (37 + 13) | 24.8% | 47% | 1016 (0) | 1.8 ms | 715 ms |
| | 12 | 40 | 2.49 / 10.2 / 33 ms | 83.1% (62 + 21) | 41.5% | 80% | 1969 (0) | 19 ms | 1652 ms |
| one loop, 20 snapshots | 12 | 20 | 1.35 / 4.42 / 29 ms | 43.7% (35 + 9) | 21.9% | 42% | 952 (0) | 7.5 ms | 708 ms |
| | 12 | 40 | 2.03 / 8.99 / 49 ms | 76.5% (61 + 15) | 38.2% | 73% | 1841 (0) | 2.7 ms | 1680 ms |
| one loop, 1 client | 1 | 80 | 3.95 / 17 / 45 ms | 84.6% (77 + 8) | 42.3% | 80% | 2517 (3) | 7.5 ms | 2657 ms |
| one loop, 2 clients, 60 snapshots | 2 | 80 | 5.64 / 29 / 59 ms | 95.0% (82 + 13) | 47.5% | 90% | 2678 (8) | 8.1 ms | 2749 ms |
| two worker threads | 6 | 40 | 1.49 / 5.63 / 30 ms | 80.1% (68 + 12) | 40.0% | 39% | 1608 (0) | 5.4 ms | 1211 ms |
| | 6 | 80 | 2.64 / 15 / 96 ms | 152.3% (129 + 23) | 76.1% | 75% | 3116 (1) | 64 ms | 3355 ms |
| | 6 | 120 | 8.07 / 60 / 224 ms | 183.5% (156 + 27) | 91.8% | 90% | 4084 (36) | 75 ms | 9092 ms |
| two worker threads | 12 | 40 | 1.54 / 5.85 / 36 ms | 93.8% (75 + 18) | 46.9% | 46% | 1961 (23) | 19 ms | 2155 ms |
| | 12 | 80 | 2.36 / 10.4 / 62 ms | 158.4% (124 + 35) | 79.2% | 78% | 3716 (0) | 10 ms | 3679 ms |
| two processes | 12 | 40 | 1.48 / 5.74 / 99 ms | 99.5% (79 + 21) | 49.8% | 49% | 1940 (0) | 2.9 ms | 1514 ms |
| | 12 | 80 | 3.07 / 17 / 112 ms | 166.0% (133 + 33) | 83.0% | 81% | 3662 (21) | 72 ms | 6153 ms |
| one loop, quiet machine | 6 | 20 | 1.42 / 4.44 / 17 ms | 34.2% (28 + 6) | 17.1% | 33% | 803 (0) | 3.2 ms | 707 ms |
| one loop, quiet, TLS in the process | 12 | 20 | 1.63 / 5.74 / 28 ms | 55.7% (46 + 9) | 27.9% | 54% | 955 (1) | 6.6 ms | 939 ms |
| one loop, quiet, uWebSockets.js | 12 | 20 | 1.44 / 4.98 / 30 ms | 41.9% (31 + 11) | 21.0% | 40% | 859 (0) | 7.2 ms | 764 ms |
| | 12 | 40 | 2.45 / 9.84 / 53 ms | 69.9% (53 + 17) | 35.0% | 67% | 1644 (0) | 9.0 ms | 1670 ms |
| one loop, quiet, human seat | 6 | 20 | 1.40 / 4.49 / 38 ms | 36.3% (30 + 6) | 18.2% | 32% | 777 (0) | 5.4 ms | 711 ms |

- **A room costs about 2% of a core.** An empty server with one room is 7%. Each room after that adds 1.8% with 6 clients and 2.2 to 2.5% with 12, at 30 snapshots a second. About 1% of that is the simulation step; the rest is the sockets, of which a fifth to a quarter is kernel time. 80 rooms with one client each cost 85% of a core: the simulation dominates, and the clients add to it.
- **One loop is one core.** It is full at about 40 rooms with 12 clients and about 50 with 6. Two loops reach 1.5 to 1.6 cores at 80 rooms and are close to their end at 120.
- **Per core, from `/proc/stat`:** on the quiet machine with 20 rooms the two server cores were 15% and 21% busy, softirq included, against 34% of a core counted to the process: the process figure does not hide kernel work. On the busy machine the per-core figure is the other programs' and says nothing about the server (it read 90 to 100% throughout).
- **Garbage collection is frequent and short.** About 40 young-generation collections a minute for each room, 0.8 ms each on average, so a 20-room loop is paused about 0.7 s in every minute (1.2%). Full collections do not happen below the knee; past it they do, and the longest pauses seen were 64 to 75 ms.
- **uWebSockets.js** saves about a quarter of the CPU at 12 clients a room (42% against 55% at 20 rooms, 70% against 95% at 40) and does nothing for punctuality below the knee, because the slow steps are the simulation's.
- **TLS inside Node** cost nothing measurable at 240 connections (55.7% against 55.3% of a core). If a reverse proxy on the same machine ends TLS instead, its CPU comes out of the same two cores and was not measured.
- 60 snapshots a second costs no more CPU than 30 in these runs (the difference is inside the run-to-run spread); 20 saves about a fifth at 12 clients.

## 4. Memory

Resident set and V8 heap of the server process at the end of the window. (With worker threads the heap figure is the main thread's only, so it is left out.)

| Hosts | Rooms | Connections | Resident set | Heap used | Heap reserved |
|---|---|---|---|---|---|
| one loop | 1 | 6 | 92 MB | 18 MB | 36 MB |
| | 10 | 60 | 120 MB | 26 MB | 57 MB |
| | 20 | 120 | 121 MB | 34 MB | 65 MB |
| | 40 | 240 | 150 MB | 48 MB | 78 MB |
| | 40 | 480 | 154 MB | 57 MB | 87 MB |
| | 80 | 80 | 191 MB | 34 MB | 74 MB |
| | 80 (overloaded) | 960 | 236 MB | 65 MB | 129 MB |
| two worker threads | 40 | 480 | 283 MB | | |
| | 80 | 960 | 275 MB | | |
| | 120 (overloaded) | 720 | 413 MB | | |
| two processes | 80 | 960 | 404 MB | 84 MB | 177 MB |

Fifteen minutes with 20 rooms and 120 connections (one loop, quiet machine, sampled every 30 s):

| Minute | Resident set | Heap used | Heap reserved |
|---|---|---|---|
| 0 | 126 MB | 24 MB | 55 MB |
| 1 | 127 MB | 35 MB | 65 MB |
| 5 | 112 MB | 34 MB | 62 MB |
| 10 | 116 MB | 34 MB | 62 MB |
| 15 | 119 MB | 35 MB | 62 MB |

- **No growth.** The least heap in use in the first, middle and last five minutes was 23.9, 22.3 and 21.5 MB. The resident set ended below where it began.
- **About 1.5 to 2 MB a room**, on a base of about 90 MB for a process (each worker thread adds its own engine, about 50 to 60 MB). 2 GB would be on the order of 1000 rooms. Memory does not limit a 4 GB machine: CPU and punctuality stop it two orders of magnitude sooner.
- This holds only because `room.ts` empties the test scene's lists of touches and outcomes as they fill. `tests/scene.ts` keeps every touch for a test to read, and a server built on it unchanged would leak.

## 5. Bandwidth

Read off the server's sockets (`bytesWritten`, `bytesRead`), so WebSocket framing is in and TCP, IP and TLS are not. Four rooms, 20 s. A snapshot was 364 bytes on average (352 to 422) plus a 4-byte frame header; a contact event is 105 bytes, 0.56 times a second for each room; an input packet is 110 bytes plus a 6-byte masked header.

| Clients a room | Snapshots a second | Out, each client | Out, a room | Out, a room | In, each client | In, a room |
|---|---|---|---|---|---|---|
| 1 | 20 | 59.4 kbit/s | 59 kbit/s | 0.027 GB/h | 55.7 kbit/s | 56 kbit/s |
| 1 | 30 | 88.8 kbit/s | 89 kbit/s | 0.040 GB/h | 55.7 kbit/s | 56 kbit/s |
| 1 | 60 | 177.1 kbit/s | 177 kbit/s | 0.080 GB/h | 55.7 kbit/s | 56 kbit/s |
| 2 | 20 | 59.4 kbit/s | 119 kbit/s | 0.053 GB/h | 55.7 kbit/s | 111 kbit/s |
| 2 | 30 | 88.8 kbit/s | 178 kbit/s | 0.080 GB/h | 55.7 kbit/s | 111 kbit/s |
| 2 | 60 | 177.1 kbit/s | 354 kbit/s | 0.159 GB/h | 55.7 kbit/s | 111 kbit/s |
| 6 | 20 | 59.4 kbit/s | 356 kbit/s | 0.160 GB/h | 55.7 kbit/s | 334 kbit/s |
| 6 | 30 | 88.8 kbit/s | 533 kbit/s | 0.240 GB/h | 55.7 kbit/s | 334 kbit/s |
| 6 | 60 | 177.1 kbit/s | 1063 kbit/s | 0.478 GB/h | 55.7 kbit/s | 334 kbit/s |
| 12 | 20 | 59.4 kbit/s | 713 kbit/s | 0.321 GB/h | 55.6 kbit/s | 668 kbit/s |
| 12 | 30 | 88.8 kbit/s | 1066 kbit/s | 0.480 GB/h | 55.7 kbit/s | 668 kbit/s |
| 12 | 60 | 177.2 kbit/s | 2127 kbit/s | 0.957 GB/h | 55.7 kbit/s | 668 kbit/s |

**TCP, IP and TLS on top: an estimate, not a measurement.** Each snapshot is one TCP segment (TCP_NODELAY). Assume IPv4 (20 bytes), TCP with the timestamp option (32 bytes) and one TLS 1.3 record for each message (22 bytes): 74 bytes a message.

| Direction | Messages a second | WebSocket frames (measured) | With TCP, IP and TLS (estimate) |
|---|---|---|---|
| Server to one client, 20 snapshots | 20.6 | 59 kbit/s | about 72 kbit/s |
| Server to one client, 30 snapshots | 30.6 | 89 kbit/s | about 107 kbit/s |
| Server to one client, 60 snapshots | 60.6 | 177 kbit/s | about 213 kbit/s |
| One client to the server | 60 | 56 kbit/s | about 91 kbit/s |

The estimate leaves out the bare acknowledgements each side sends when it has no data to carry them (at most one 52-byte segment for every one or two received, so up to about 12 kbit/s more toward a client), the handshake, and retransmissions on a path that loses packets. IPv6 adds 20 bytes a segment. The rounded figure used below is **0.29 GB for each room-hour** with 6 players at 30 snapshots a second, and 0.58 GB with 12.

For scale: 20 rooms of 12 at 30 snapshots a second send about 26 Mbit/s and receive about 22 Mbit/s with the overheads. A snapshot here carries every athlete to every client, with nothing left out and no deltas.

## 6. Where the limits are, and a suggested admission limit

| Limit | Rooms on two cores | From |
|---|---|---|
| 99th-percentile tick over 4 ms late | about 10 in one loop; about 20 with one loop a core | section 2: 10 rooms read 3.9 to 4.2 ms, 20 read 5.3 to 8.2 ms; 40 in two loops read 7.3 to 9.3 ms |
| 99th-percentile tick over one whole tick late | about 20 in one loop with 12 clients (8.2 ms), about 25 with 6; about 40 to 45 with one loop a core | section 2 |
| CPU over 50% of two cores | about 43 with 12 clients a room, about 52 with 6 (two loops). One loop cannot use more than one core, and is full at about 40 and about 50 | section 3: two worker threads read 47% at 40 and 79% at 80 (12 clients), 40% and 76% (6 clients) |
| CPU over 70% of two cores | about 70 with 12 clients, about 73 with 6 (two loops) | the same |
| The loop falls behind and lets ticks go | from about 40 in one loop with 12 clients; 80 in one loop and 120 in two do not hold | section 2 |
| Memory over 2 GB | not reached: on the order of 1000 | section 4 |
| Outbound data | 20 rooms of 12 need about 26 Mbit/s; a month of evenings is a few hundred GB | section 5 |

**Suggested admission limit: 15 to 25 rooms on a 2 vCPU machine, run as one event loop per core with about 10 rooms in each.** That is 90 to 300 players. Stop admitting at 25, and treat 40 as the ceiling where play is still served but 1% of ticks are a whole tick late.

What the range assumes:

- **The 4 ms criterion is the one that binds**, and it is the brief's. Whether a tick that starts 4 to 8 ms late 1% of the time can be felt was not tested. A client on a real network sees more jitter than that from the path. If one whole tick is the limit instead, the number is about 40.
- **The VM's vCPU is about as fast as one of these cores and is not shared.** A vCPU half as fast halves the CPU limits and makes the slow steps twice as long, so punctuality gets worse, not only capacity. The bottom of the range (15) is there for that.
- **Every room is at its heaviest**: twelve brains playing whole rallies, 6 to 12 clients connected, every room in play at once. A lobby or a room between sets costs less. A room where humans replace brains costs less in planning (the human-seat run was 66 µs a step against 68 to 86).
- **The ladder was measured on a busy machine** with real-time priority. The quiet-machine check at 20 rooms was about 20% cheaper, so the CPU limits are more likely higher than lower on an idle machine of the same speed.
- **Nothing else runs on the machine.** A TLS proxy, a log shipper or a second service takes its share of the two cores.
- **The server does only what this one does.** It has no lag compensation, no rewind, no replays of steps, no per-client snapshots, and one seat. Each of those adds cost for each room (see `../server-lag-comp/` if it exists by the time this is read).

**What would raise the limit**, in the order the measurements suggest: spread the brains' planning so no step takes a whole tick (the slow steps are the simulation's own, and are also frame hitches in the browser); more loops than cores, so a slow step holds up fewer rooms; then uWebSockets.js, which saves a quarter of the CPU and none of the lateness.

## 7. The same on `origin/main` (`3505e5a`)

`origin/main` is about 205 commits ahead of this branch. A worktree of `3505e5a` was added in the scratch directory, `npm ci` run there, and the same files built against its `src/` and `tests/` with `build.mjs --root`.

**What broke.** The drill host this branch builds no longer fits: on main the HUD has `runRings`, the lesson has `step`, the host has `chase` (the simulation's wide chase) and the seat's host has `approachAssist`. The first run threw `g.hud.runRings is not a function` in `MiniRally.frame`. `room.ts` now supplies those four (marked `NEWER`), which this branch's drill never asks for, and with that the Mini Rally plays whole rallies on main, rooms still share a process safely, and the server runs.

| What | This branch (`d2b35e2`) | `origin/main` (`3505e5a`) | Change |
|---|---|---|---|
| Tight loop, human seat with idle hands, 300 s, mean step | 60 µs | 98 µs | +64% |
| The same, 99th percentile | 990 µs | 1840 µs | |
| The same, steps a minute over 4 ms / over 8.33 ms | 10 / 2 | 24 / 4 | |
| Tight loop, twelve brains, 300 s, mean step | 122 µs | 163 µs | +34% |
| The same, 99th percentile | 2.5 ms | 3.0 ms | |
| The same, steps a minute over 4 ms / over 8.33 ms | 32 / 8 | 44 / 11 | |
| Server, 1 room, 6 clients, quiet machine: mean / median / 99th step | 107 / 85 / 595 µs | 157 / 120 / 825 µs | +47% |
| The same: CPU | 6.8% of a core | 7.3% of a core | |

The two tight-loop pairs were run back to back on a machine other programs were loading (without priority), which is why both columns are about twice the figures of section 1: read the change, not the values. **The step on main costs a third to two thirds more than on this branch, and its slow steps are more frequent**, so the room limits above would be lower on main. The 20-room server run on main did not complete in the sweep and is not reported.

## 8. Restart and shutdown

`shutdown.mjs` has not been run yet at the time of writing: this section is filled in below once it has.

## What was not measured

- A real network, the real VM, real browsers, phones. Loss, jitter, a home router, a relay or proxy in front, and TLS ended anywhere but inside Node.
- A vCPU that is shared or throttled by the provider.
- More than one human seat in a room: inputs from clients 1 to 11 are checked and dropped. Lag compensation, rewinding or replaying steps, and any per-client work beyond a copy of the snapshot.
- Whether a tick that starts 4 or 8 ms late can be felt.
- More event loops than cores, and rooms moved between loops.
- Rooms joining and leaving while others play; a lobby; rooms that are not all in play.
- Sessions longer than 15 minutes.
- Bare TCP acknowledgements and real TLS record sizes on the wire (section 5 is an estimate).
- The 20-room run on `origin/main`.
- The ladder on a quiet machine: only two points (1 and 20 rooms, 6 clients) were repeated quiet.
