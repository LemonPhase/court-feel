# What a dedicated room server costs: one room, many rooms, two cores

A throwaway headless room server was built and loaded on this machine to find out what a 2 vCPU / 4 GB machine could hold if the server ran the simulation (GitHub issue 18). This is measurement, not the start of the feature.

- **Commit measured:** `d2b35e2` (this checkout's `HEAD`). The comparison in section 7 is against `origin/main` at `3505e5a`, in a separate worktree outside the checkout.
- **Nothing here ran over a real network, on the real VM, or with a real browser.** The server and its clients were processes on one machine, talking over the loopback interface. The clients are bots: they send inputs and read snapshots, and do not draw, predict or play.
- **The machine:** a shared cloud VM with 4 cores of an Intel Xeon (it was restarted between sessions: a 2.3 GHz model in the first and third, a 2.1 GHz one in the second, where the first ladder, the quiet checks and the memory run were made), 16 GB, Linux 6.18, Node 22.23.5. The server was pinned to cores 0 and 1 with `taskset` to stand in for 2 vCPU, and the bots to cores 2 and 3. A rented VM's vCPU may be slower than one of these cores, and may be shared with other tenants: every number below is for this machine.
- **The machine was not quiet for the main runs.** Other programs (other experiments in this repository) kept the cores busy during the room ladders: 0.4 to 3.9 cores of other work in each window. Those runs were given real-time priority (`chrt -r 10`, SCHED_RR) so the server and the bots had the CPU the moment they asked. The same run on a quiet machine without the priority came out about 20% cheaper per step and about 15% better on late ticks (section 2), so the ladder numbers lean pessimistic. Each table says which runs were which ("other work").
- **The ladder was run twice**, in two sessions, on the two processor models. The two agree on every limit below to within one rung.

## The answer in short

| Question | Answer |
|---|---|
| What does one room cost? | About 2% of a core with 6 to 12 clients at 30 snapshots a second, of which the simulation step is about 1% (65 to 100 µs a step, 120 steps a second). About 1.5 to 2 MB of memory. About 0.7 Mbit/s out on the wire with 6 clients and 1.4 Mbit/s with 12 |
| What limits a 2 vCPU / 4 GB machine first? | **Tick punctuality**, not CPU, memory or bandwidth. A room's step is usually 50 µs but takes over 4 ms about 25 times a minute and over a whole tick (8.33 ms) about 5 times a minute, when brains plan. Every room in the same event loop waits for it |
| How many rooms before the 99th-percentile tick is over 4 ms late? | About 10 rooms in one event loop. So about 20 on two cores with one loop a core |
| How many before CPU passes 50% and 70% of two cores? | With one loop a core and 12 clients a room: 43 to 53 rooms, and 70 to 73. With 6 clients: about 52 and about 73. One loop alone is full (one core) at 40 to 50 rooms |
| How many before memory passes 2 GB? | Not reached. The slope is 1.5 to 2 MB a room, so on the order of 1000 rooms. No growth over 15 minutes |
| Suggested admission limit | **15 to 25 rooms** on 2 vCPU with one event loop per core (about 10 per loop), which is 90 to 300 players. A ceiling of 40 if ticks up to one tick late 1% of the time are acceptable. Assumptions in section 6 |
| Snapshot rate to start with | **30 a second.** 60 costs 1.8 times the outbound data for no measured gain on the server side. 20 saves a third of the data and at most a fifth of the CPU, and its price (a picture 17 ms staler between snapshots) can only be judged by playing |
| Outbound data for a month | About 0.32 GB for each room-hour with 6 players at 30 snapshots a second (0.24 measured as WebSocket frames; TCP and IP headers from segments counted on loopback; TLS an estimate). Ten such rooms for three hours every evening: about **290 GB a month**. Twelve players a room: about 580 GB |
| What does a client see when the server dies? | Killed: close code 1006 within 6 ms on this machine. Drained: a notice, then close code 1012 a second later, and new joins get HTTP 503. Frozen or cut off without a word: nothing at all, so a client needs its own watchdog on the snapshot stream (section 8) |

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
node experiments/multiplayer/room-server/sweep.mjs $S capacity cores rates bandwidth variants memory quiet trio
node experiments/multiplayer/room-server/tables.mjs $S
node experiments/multiplayer/room-server/shutdown.mjs $S
# one client's TCP segments, against a server left running: node $S/dist/server.mjs --port 9450 --rooms 1 --clients 1 --measure 600
python3 experiments/multiplayer/room-server/tcpinfo_probe.py 9450 0 0 23
# section 7: the same against origin/main
git worktree add --detach $S/main-worktree 3505e5a && (cd $S/main-worktree && npm ci)
node experiments/multiplayer/room-server/build.mjs $S/dist-main --root $S/main-worktree
node experiments/multiplayer/room-server/sweep.mjs $S main
# uWebSockets.js (plan uws, and the third run of trio): cd $S && npm install uNetworking/uWebSockets.js#v20.51.0
```

`sweep.mjs` looks at the machine before each run. If other programs are using more than 4% of it, the run's own processes get real-time priority (`chrt -r 10`, which needs root), and the result file says so. The plan called `quiet` is the second ladder: it was named in hope.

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

The second ladder, a session later, on the 2.3 GHz model, with real-time priority again (the machine was busy again):

| Hosts | Clients a room | Rooms | Mean | 99th | 99.9th | Worst | Over 4 ms | Over 8.33 ms | Wake-ups that played 2 to 4 ticks | Ticks let go | Other work |
|---|---|---|---|---|---|---|---|---|---|---|---|
| one loop | 6 | 1 | 0.71 ms | 1.70 ms | 3.2 ms | 6.2 ms | 0.06% | 0.00% | 0.00% | 0 | 3.3 cores |
| | 6 | 5 | 0.93 ms | 2.62 ms | 8.4 ms | 25 ms | 0.38% | 0.10% | 0.04% | 0 | 0.4 cores |
| | 6 | 10 | 1.20 ms | 3.85 ms | 9.5 ms | 15 ms | 0.89% | 0.12% | 0.04% | 0 | 2.0 cores |
| | 6 | 20 | 1.75 ms | 5.54 ms | 16 ms | 29 ms | 2.88% | 0.43% | 0.11% | 0 | 1.8 cores |
| | 6 | 40 | 3.47 ms | 20.2 ms | 34 ms | 44 ms | 23.0% | 6.28% | 2.13% | 2 of 5400 | 2.5 cores |
| one loop | 12 | 10 | 1.28 ms | **4.08 ms** | 22 ms | 36 ms | 1.02% | 0.35% | 0.11% | 0 | 2.0 cores |
| | 12 | 20 | 1.80 ms | 5.69 ms | 14 ms | 22 ms | 2.85% | 0.44% | 0.15% | 0 | 1.8 cores |
| | 12 | 40 | 4.38 ms | 27 ms | 39 ms | 46 ms | 32.2% | 11.2% | 4.10% | 6 of 5401 | 1.8 cores |
| two worker threads | 6 | 20 | 1.35 ms | 4.77 ms | 12 ms | 22 ms | 1.81% | 0.24% | 0.09% | 0 | 0.7 cores |
| two worker threads | 12 | 20 | 1.18 ms | 3.60 ms | 11 ms | 18 ms | 0.75% | 0.17% | 0.08% | 0 | 2.7 cores |
| | 12 | 40 | 1.83 ms | 8.13 ms | 76 ms | 115 ms | 3.48% | 0.96% | 0.36% | 56 of 10800 | 2.7 cores |
| | 12 | 80 | 4.38 ms | 28 ms | 43 ms | 113 ms | 31.3% | 12.5% | 4.76% | 52 of 10804 | 0.7 cores |

- **The 99th-percentile tick passes 4 ms late at about 10 rooms in one loop**, at a quarter of a core of CPU. Both ladders put 10 rooms at 3.9 to 4.2 ms and 20 rooms at 5.3 to 8.5 ms (the quiet runs included). Twenty rooms in two loops (10 each) read 3.6 and 4.8 ms. It is not load: it is one room's slow step holding up the rooms behind it in the pass, and with N rooms there are N times as many slow steps.
- **It follows rooms per loop, not rooms per machine.** 40 rooms in two worker threads (20 each) are as punctual as 20 rooms in one loop (7.3 to 9.3 ms against 5.5 to 8.2 ms). So the first lever is more loops with fewer rooms each. Two cores give two loops; more loops than cores were not tried.
- **Catch-up stays bounded.** Below about 40 rooms in a loop, under 2% of wake-ups play more than one tick, and at most a handful of ticks in 5400 are let go. Past the knee (80 rooms in one loop) the loop cannot keep up at all: every wake-up plays 4 ticks, a third to a half of all ticks are let go, and the rooms run at 50 to 65% of real speed. Nothing crashed and no client was disconnected.
- **Worker threads and processes are equal within the noise** at 40 rooms. At 80 the two processes were worse (35 ms against 15 ms at the 99th), with full garbage collections of 70 ms in one of them.
- **Snapshot rate barely moves punctuality.** At 20 rooms: 5.3, 8.2 and 6.5 ms for 20, 30 and 60 a second, which is inside the spread between runs.
- The single worst values at one room (17 ms, 93 ms) and the 76 to 115 ms stalls in the second ladder's two-thread runs (with 56 ticks let go at once) came on the busy machine and not on the quiet one (3.5 ms at one room). They are most likely this machine's other work or the hypervisor, not the server, but that was not proven.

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
| one loop, quiet, polling timer | 6 | 1 | 1.13 / 2.08 / 30 ms | 17.5% (16 + 2) | 8.7% | 17% | 517 (0) | 3.8 ms | 319 ms |
| | 6 | 20 | 1.28 / 4.33 / 20 ms | 47.1% (40 + 7) | 23.6% | 45% | 1004 (0) | 4.7 ms | 928 ms |
| one loop, quiet, human seat | 6 | 20 | 1.40 / 4.49 / 38 ms | 36.3% (30 + 6) | 18.2% | 32% | 777 (0) | 5.4 ms | 711 ms |

The second ladder (2.3 GHz model, real-time priority):

| Hosts | Clients a room | Rooms | Loop delay: mean / 99th / worst | CPU (user + system) | Of two cores | Busiest loop's thread | Collections a minute (full ones) | Longest | Paused a minute |
|---|---|---|---|---|---|---|---|---|---|
| one loop | 6 | 1 | 1.07 / 1.64 / 6.6 ms | 6.2% of a core (5 + 1) | 3.1% | 6% | 75 (0) | 1.0 ms | 38 ms |
| | 6 | 5 | 1.13 / 2.09 / 28 ms | 13.3% (11 + 3) | 6.7% | 12% | 252 (0) | 4.7 ms | 180 ms |
| | 6 | 10 | 1.18 / 2.99 / 17 ms | 20.9% (17 + 4) | 10.5% | 20% | 401 (0) | 1.8 ms | 265 ms |
| | 6 | 20 | 1.36 / 4.88 / 25 ms | 36.9% (30 + 7) | 18.5% | 35% | 808 (0) | 9.2 ms | 616 ms |
| | 6 | 40 | 2.13 / 10.5 / 76 ms | 73.2% (60 + 13) | 36.6% | 68% | 1608 (24) | 7.4 ms | 1957 ms |
| one loop | 12 | 10 | 1.17 / 3.11 / 37 ms | 24.3% (19 + 6) | 12.2% | 23% | 483 (0) | 2.8 ms | 306 ms |
| | 12 | 20 | 1.38 / 4.78 / 23 ms | 45.0% (35 + 10) | 22.5% | 43% | 973 (0) | 5.7 ms | 727 ms |
| | 12 | 40 | 2.96 / 14.9 / 55 ms | 80.8% (63 + 18) | 40.4% | 78% | 1804 (0) | 3.9 ms | 1678 ms |
| two worker threads | 6 | 20 | 1.29 / 4.03 / 28 ms | 38.7% (32 + 7) | 19.3% | 18% | 812 (0) | 6.1 ms | 887 ms |
| two worker threads | 12 | 20 | 1.18 / 3.13 / 21 ms | 47.1% (37 + 11) | 23.6% | 23% | 980 (0) | 3.1 ms | 611 ms |
| | 12 | 40 | 1.42 / 4.85 / 142 ms | 80.3% (62 + 18) | 40.2% | 39% | 1913 (0) | 25 ms | 1452 ms |
| | 12 | 80 | 2.53 / 16.0 / 104 ms | 150.4% (119 + 31) | 75.2% | 75% | 3703 (21) | 58 ms | 5078 ms |

- **A room costs about 2% of a core.** An empty server with one room is 6 to 7%. Each room after that adds 1.6 to 1.8% with 6 clients and 1.9 to 2.5% with 12, at 30 snapshots a second (the lower figures are the faster processor's). About 1% of that is the simulation step; the rest is the sockets, of which a fifth to a quarter is kernel time. 80 rooms with one client each cost 85% of a core: the simulation dominates, and the clients add to it.
- **One loop is one core.** It is full at 40 to 50 rooms with 12 clients and about 50 to 55 with 6. Two loops reach 1.5 to 1.6 cores at 80 rooms and are close to their end at 120.
- **Per core, from `/proc/stat`:** on the quiet machine with 20 rooms the two server cores were 15% and 21% busy, softirq included, against 34% of a core counted to the process: the process figure does not hide kernel work. On the busy machine the per-core figure is the other programs' and says nothing about the server (it read 90 to 100% throughout).
- **Garbage collection is frequent and short.** About 40 young-generation collections a minute for each room, 0.8 ms each on average, so a 20-room loop is paused about 0.7 s in every minute (1.2%). Full collections do not happen below the knee; past it they do, and the longest pauses seen were 64 to 75 ms.
- **Identical runs differ by up to a fifth.** Four runs back to back on a quiet machine, 20 rooms of 12, one loop (2.3 GHz model):

  | Run | CPU | Mean step | Room tick late, 99th |
  |---|---|---|---|
  | `ws` | 54.3% of a core | 82 µs | 7.9 ms |
  | `ws`, TLS inside Node (`wss://`) | 50.9% | 64 µs | 8.5 ms |
  | uWebSockets.js | 39.9% | 68 µs | 6.4 ms |
  | `ws` again | 44.3% | 68 µs | 8.2 ms |

  The first and last are the same run and are 10 points apart, with the step itself 20% dearer in the first. So a difference under about a fifth between two rows of this document is not a finding.
- **uWebSockets.js** saves between a tenth and a quarter of the CPU at 12 clients a room (40% against 44 to 54% here; 70% against 81 to 95% at 40 rooms across sessions). It does nothing for punctuality, because the slow steps are the simulation's.
- **TLS inside Node** cost nothing that can be told from the spread at 240 connections. If a reverse proxy on the same machine ends TLS instead, its CPU comes out of the same two cores and was not measured.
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

**TCP and IP headers: segments counted, on loopback.** `tcpinfo_probe.py` joined a room as its one client and read the kernel's `TCP_INFO` for its own connection over 20 s. With 52 bytes a segment (IPv4 20, TCP 20, the timestamp option 12):

| Snapshots a second | Segments a second, server to client (with data / bare acknowledgements) | Segments a second, client to server | Server to client: frames | with TCP and IP | Client to server: frames | with TCP and IP |
|---|---|---|---|---|---|---|
| 20 | 40.5 (20.6 / 19.9) | 60.3 | 59.7 kbit/s | 76.5 kbit/s | 55.7 kbit/s | 80.8 kbit/s |
| 30 | 60.3 (30.6 / 29.7) | 60.4 | 89.2 kbit/s | 114.3 kbit/s | 55.7 kbit/s | 80.8 kbit/s |
| 60 | 60.6 (60.6 / 0) | 60.9 | 178.0 kbit/s | 203.2 kbit/s | 55.7 kbit/s | 81.0 kbit/s |

- Every snapshot and every input is one segment, as TCP_NODELAY promises.
- **The server acknowledges 60 inputs a second.** At 60 snapshots a second every acknowledgement rides on a snapshot. At 30 and at 20, half and two thirds of them are bare segments of their own. So on the wire 60 snapshots a second costs 1.8 times what 30 does, not twice, and 20 saves a third.
- This is loopback: no loss, so no retransmission. A real path adds those, and a path with a 1500-byte limit changes nothing here (the largest message is 426 bytes).

**TLS on top: an estimate.** One TLS 1.3 record for each message adds 22 bytes (5 of header, 1 of type, 16 of tag): 5.4 kbit/s toward a client at 30 snapshots a second and 10.6 kbit/s from it. The handshake is left out. IPv6 would add 20 bytes a segment (9.6 kbit/s each way).

| Each client, with TCP, IPv4 and TLS | 20 snapshots | 30 snapshots | 60 snapshots |
|---|---|---|---|
| Server to client | about 80 kbit/s | about 120 kbit/s | about 214 kbit/s |
| Client to server | about 91 kbit/s | about 91 kbit/s | about 92 kbit/s |
| A room of 6, out | 0.48 Mbit/s, 0.22 GB/h | 0.72 Mbit/s, 0.32 GB/h | 1.28 Mbit/s, 0.58 GB/h |
| A room of 12, out | 0.96 Mbit/s, 0.43 GB/h | 1.44 Mbit/s, 0.65 GB/h | 2.57 Mbit/s, 1.16 GB/h |

**A month of evenings.** Assume ten rooms in play for three hours every evening, 30 evenings: 900 room-hours. With 6 players a room at 30 snapshots a second that is about **290 GB out** (and about 220 GB in). With 12 players a room, about 580 GB out. At 60 snapshots a second, about 520 GB and 1040 GB. A snapshot here carries every athlete to every client, with nothing left out and no deltas.

For scale: 20 rooms of 12 at 30 snapshots a second send about 29 Mbit/s and receive about 22 Mbit/s.

## 6. Where the limits are, and a suggested admission limit

| Limit | Rooms on two cores | From |
|---|---|---|
| 99th-percentile tick over 4 ms late | about 10 in one loop; about 20 with one loop a core | section 2: 10 rooms in a loop read 3.9 to 4.2 ms and 20 read 5.3 to 8.5 ms; 20 in two loops read 3.6 and 4.8 ms, and 40 in two loops 7.3 to 9.3 ms |
| 99th-percentile tick over one whole tick late | about 20 in one loop with 12 clients (8.2 ms), about 25 with 6; about 40 to 45 with one loop a core | section 2 |
| CPU over 50% of two cores | 43 to 53 with 12 clients a room, about 52 with 6 (two loops). One loop cannot use more than one core, and is full at 40 to 55 | section 3: two worker threads read 47% and 40% at 40 rooms and 79% and 75% at 80 (12 clients, the two ladders), and 40% and 76% (6 clients) |
| CPU over 70% of two cores | 70 to 73 with 12 clients, about 73 with 6 (two loops) | the same |
| The loop falls behind and lets ticks go | from about 40 in one loop with 12 clients; 80 in one loop and 120 in two do not hold | section 2 |
| Memory over 2 GB | not reached: on the order of 1000 | section 4 |
| Outbound data | 20 rooms of 12 need about 29 Mbit/s; a month of evenings is a few hundred GB | section 5 |

**Suggested admission limit: 15 to 25 rooms on a 2 vCPU machine, run as one event loop per core with about 10 rooms in each.** That is 90 to 300 players. Stop admitting at 25, and treat 40 as the ceiling where play is still served but 1% of ticks are a whole tick late.

What the range assumes:

- **The 4 ms criterion is the one that binds**, and it is the brief's. Whether a tick that starts 4 to 8 ms late 1% of the time can be felt was not tested. A client on a real network sees more jitter than that from the path. If one whole tick is the limit instead, the number is about 40.
- **The VM's vCPU is about as fast as one of these cores and is not shared.** A vCPU half as fast halves the CPU limits and makes the slow steps twice as long, so punctuality gets worse, not only capacity. The bottom of the range (15) is there for that.
- **Every room is at its heaviest**: twelve brains playing whole rallies, 6 to 12 clients connected, every room in play at once. A lobby or a room between sets costs less. A room where humans replace brains costs less in planning (the human-seat run was 66 µs a step against 68 to 86).
- **Both ladders were measured on a busy machine** with real-time priority. The quiet-machine check at 20 rooms was about 20% cheaper, so the CPU limits are more likely higher than lower on an idle machine of the same speed.
- **Nothing else runs on the machine.** A TLS proxy, a log shipper or a second service takes its share of the two cores.
- **The server does only what this one does.** It has no lag compensation, no rewind, no replays of steps, no per-client snapshots, and one seat. Each of those adds cost for each room (see `../server-lag-comp/` if it exists by the time this is read).

**What would raise the limit**, in the order the measurements suggest: spread the brains' planning so no step takes a whole tick (the slow steps are the simulation's own, and are also frame hitches in the browser); more loops than cores, so a slow step holds up fewer rooms; then uWebSockets.js, which saves a tenth to a quarter of the CPU and none of the lateness.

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
| Server, 20 rooms, 6 clients (second session): mean / median / 99th step | 72 / 50 / 595 µs | 93 / 60 / 645 µs | +29% |
| The same: room tick late, 99th / over 4 ms / over 8.33 ms | 5.54 ms / 2.9% / 0.43% | 7.50 ms / 4.8% / 0.74% | |
| The same: CPU | 36.9% of a core | 35.6% of a core | |

The two tight-loop pairs were run back to back on a machine other programs were loading (without priority), which is why both columns are about twice the figures of section 1: read the change, not the values. **The step on main costs about a third to two thirds more than on this branch, and its slow steps are more frequent**, so the punctuality limit would be reached sooner on main: 20 rooms in one loop read 7.5 ms at the 99th percentile against 5.5 ms. The CPU of the whole process did not move at 20 rooms (the two 20-room runs were not on an equally quiet machine: this branch's had 1.8 cores of other work and real-time priority, main's had a quiet machine and none). In both 20-room runs on main one of the two bot processes wrote no result file, twice; the server's own numbers are complete and are what is shown. The cause was not found (the kernel killed a process for lack of memory in this shared session during one of them).

## 8. Restart and shutdown

`shutdown.mjs`: two rooms, two bots each, 30 snapshots a second, all on this machine. Times are from the moment the signal was sent, as the bots saw them.

| What happened to the server | What each client saw | When |
|---|---|---|
| **Killed** (`SIGKILL`: a crash, the out-of-memory killer, `kill -9`) | The socket closes with code **1006** (abnormal: no close frame was sent) | 6 ms, 19 to 27 ms after its last snapshot |
| **Drained** (`SIGTERM`) | A text message `{"t":"drain","inMs":1000,"reason":"the server is restarting"}` | 1 ms |
| | Snapshots keep coming for the second of grace | |
| | The socket closes with code **1012** ("service restart"), reason `restart` | 1005 ms |
| | A new client that asks to join during the drain gets `HTTP 503` | asked at 300 ms |
| | The server process exits with code 0 | 2007 ms |
| **Frozen** for 3 s (`SIGSTOP`, then `SIGCONT`): nothing is said and no socket closes | Nothing from the socket. The bot's own watchdog (no snapshot for 500 ms) calls the room stalled | 545 ms |
| | Snapshots again, with no close in between | 3001 ms, 1 ms after `SIGCONT` |

- **A killed process is noticed at once only because the machine is still there**: its kernel closes the sockets. On this machine that took 6 ms; over a real network it is one trip of the path.
- **A machine or a path that goes away without a word looks like the frozen case, forever.** TCP says nothing until something is sent and not acknowledged, which can take many seconds to minutes. A client has to watch the snapshot stream itself: with 30 snapshots a second, half a second of silence is 15 missed snapshots. In the runs with 20 rooms or fewer in a loop the worst gap between two snapshots was 36 to 71 ms, and three times 90 to 125 ms on the busy machine.
- After the freeze the server found itself 360 ticks behind, played 4, let the rest go and carried on (the catch-up rule of section 2). The rooms lost 3 s of play and nobody was disconnected.
- A drain as built here ends the rooms. Moving a room to another process (handing over its state) was not tried: the simulation's state cannot be saved and restored today (`../tick-cost/RESULTS.md`).
- A restart therefore means: drain, exit, start. A new process takes a second or two to listen on this machine (it plays a throwaway room first so the engine has compiled the hot paths; not timed more closely than that), and every room has to be created again.

## What was not measured

- A real network, the real VM, real browsers, phones. Loss, jitter, a home router, a relay or proxy in front, and TLS ended anywhere but inside Node.
- A vCPU that is shared or throttled by the provider.
- More than one human seat in a room: inputs from clients 1 to 11 are checked and dropped. Lag compensation, rewinding or replaying steps, and any per-client work beyond a copy of the snapshot.
- Whether a tick that starts 4 or 8 ms late can be felt.
- More event loops than cores, and rooms moved between loops.
- Rooms joining and leaving while others play; a lobby; rooms that are not all in play.
- Sessions longer than 15 minutes.
- Real TLS record sizes on the wire, and TCP segments anywhere but loopback (section 5 counts segments on loopback and estimates TLS).
- The ladder on a quiet machine: only two points (1 and 20 rooms, 6 clients) were measured quiet. Both ladders ran beside other programs, with real-time priority.
- Why one bot process wrote nothing in the two 20-room runs on `origin/main`.
- A room handed from one process to another, and how long a restart takes with rooms to rebuild.
