# Can a room run inside a Cloudflare Durable Object?

**Verdict.** The real simulation runs unchanged in Cloudflare's runtime on this machine, as one authoritative object per room, and nothing found here stops it. It also shows no measured advantage over the Node process on the machine already rented: the step costs the same, the loop is a little less steady, and it would add about $5.50 to $8 a month where the machine adds nothing. Everything that could still decide it either way is something the local runtime does not reproduce: how late timers fire on Cloudflare's machines, what the clock reads inside a timer there, how often an object is reset, and where it is placed. **The object was run locally only. Nothing was deployed, no account was used, and no figure below is from Cloudflare's network.**

Measured at commit `d2b35e2` on 2026-12-12 and 2026-12-13, with wrangler 4.173.1, workerd 2026-12-08 (npm `workerd` 1.20261208.1), Miniflare 5.20261208.1 and Node 22.23.5, on a shared cloud machine (4 cores of a 2.3 GHz Xeon, 16 GB). Other work ran on that machine during most runs: each table says how busy it was.

| | Rented machine, Node | Durable Object |
|---|---|---|
| What was run here | The same room bundle in one Node process with the `ws` package, on this machine, over loopback | The same bundle in workerd through `wrangler dev --local` and through Miniflare, over loopback. Never on Cloudflare |
| Step cost, Mini Rally, 12 athletes | 42 to 46 µs a step (median of 5 runs, three seeds) | 40 to 43 µs a step, timed from outside. The same within the noise |
| Tick steadiness, a 1 ms timer paced by the clock | Snapshots late by 0.7 ms median, 1.6 ms at the 99th percentile, 2.3 ms worst | 1.5 ms median, 3.0 ms at the 99th percentile, 5.3 ms worst. On Cloudflare: not measured |
| Memory | 86 MiB process, of which the room is a few MiB | 1.6 MiB heap with the bundle loaded, 6.2 MiB holding four rooms after six minutes, against 128 MB for the isolate |
| CPU for one room in real time | 16 to 49 ms a second, by how often it is woken | 21 to 69 ms a second (the whole workerd process) |
| Cost at hobby scale (144 room-hours a month) | Nothing added: the machine is already paid for | $5 a month minimum plus $0.45 to $2.70 of requests. On the Free plan one small room an evening fits, four rooms do not |
| Deploys and restarts | You choose when. A restart loses the matches in memory unless you drain first | A deploy resets a running room after 5 minutes by default (up to 24 hours can be asked for). Cloudflare's own runtime updates reset rooms too. No shutdown hook. A reset closes every socket and loses the match in memory |
| Logs | Live, on the machine | `wrangler tail` holds a WebSocket request's lines until the socket closes |
| Limits | The machine's | 128 MB an isolate, 30 s of CPU between incoming messages (5 minutes if configured), a soft 1,000 requests a second an object, a clock that stands still while code runs |
| Latency | Every player's path to Frankfurt | The object is made near the first player and never moves. Better only for rooms far from Frankfurt |
| Unknown | Nothing that matters at this scale | Timer lateness in production, the clock inside a timer, how often rooms are reset, real placement, whether the Free plan's 10 ms CPU limit applies to an object |

**When the Durable Object would be worth choosing.** Only if a deployed test shows two things together: that its snapshots arrive no less steadily than the machine's (within a tick, 8.3 ms, at the 99th percentile over a whole match, with no resets during an evening), and that it puts players measurably nearer the room than Frankfurt does. For players in Europe the published figures leave 10 to 30 ms at most to gain, and nothing for anyone near Germany, so the case for it is a second group of players on another continent, or wanting to stop running a machine at all. Cost does not decide it either way at this scale. **The cheapest real test** is this folder's Worker deployed as it is, on the Workers Free plan, for ten minutes: run `client.mjs` against it and against `node-server.mjs` on the Frankfurt machine from the same home connection, once normally, once with `--quiet-from 5`, and once with `pace=count`. That gives lateness and round trip side by side, shows whether the room keeps time when no message arrives (the clock question below), and shows whether timers hold their period. It needs a Cloudflare account and a deploy, which are the owner's to decide.

## What ran, and how to run it again

Everything generated lives outside the repository. `<scratch>` is any empty folder.

```bash
mkdir -p <scratch> && cd <scratch> && npm init -y && npm install wrangler ws      # brings workerd and Miniflare
export WRANGLER_SEND_METRICS=false
cd /path/to/court-feel/experiments/multiplayer/durable-object
node build.mjs <scratch>/out                                  # worker.js for workerd, room.node.mjs for Node and the clients

# the Worker in workerd, either way (no account, no deploy)
(cd <scratch>/out && <scratch>/node_modules/.bin/wrangler dev --local --port 8787 --ip 127.0.0.1)
node miniflare.mjs <scratch>/out <scratch> 8788 9230          # one workerd process, prints its pid; inspector on 9230
# the rented machine's stand-in
node node-server.mjs <scratch>/out/room.node.mjs <scratch> 8790

curl 'http://127.0.0.1:8788/probe?in=object'                  # what the runtime has, and what its clock does
node bench.mjs 127.0.0.1:8788 ; node bench.mjs 127.0.0.1:8790 # step cost, timed from outside
node client.mjs <scratch>/out/room.node.mjs 'ws://127.0.0.1:8788/ws?room=a&driver=interval&period=1' --seconds 60 --pid <workerd pid>
node matrix.mjs <scratch>/out/room.node.mjs <scratch>/matrix 60 127.0.0.1:8788 <workerd pid> 127.0.0.1:8790 <node pid>
node hibernate.mjs <scratch>/out/room.node.mjs 127.0.0.1:8788 25
node soak.mjs <scratch>/out/room.node.mjs 127.0.0.1:8788 <workerd pid> <scratch>/soak --minutes 6 --rooms 4 --clients 2
node heap.mjs 9230 --gc
```

| File | What it is |
|---|---|
| `room.ts` | One room: the real Mini Rally through `latency-timing/lib/drillGame.ts` with `autoUser` (twelve brains), stepped a tick at a time, snapshots and contact events through `webrtc-loopback/codec.ts`, input packets decoded |
| `loop.ts` | What a room does when woken: play the ticks the clock says are due (or one, with `pace=count`), send what goes on the wire, count |
| `worker.ts`, `wrangler.jsonc` | The Worker and its Durable Object class `RoomObject`. Every way of driving the loop is a switch on the link |
| `node-server.mjs` | The same room and protocol in a Node process |
| `client.mjs`, `matrix.mjs`, `bench.mjs`, `soak.mjs`, `hibernate.mjs`, `heap.mjs` | The measuring: one client, every driver in turn, step cost, several rooms for minutes, the sleep test, the isolate's heap from the inspector |
| `build.mjs`, `node-entry.ts`, `miniflare.mjs` | The bundling (the cross-engine experiment's esbuild settings, as an ES module) and the Miniflare runner |

All timing is taken by the client on its own clock. Every snapshot carries its tick, and tick k belongs at k / 120 s on the room's schedule. "Late" is how long after that a snapshot arrived, with the earliest arrival of the run counted as 0: the room's lateness plus the socket's. "Ticks per client second" is ticks played between the first and last snapshot over the client's time between them: 120 means the room kept real time. CPU time is the scheduler's count for every thread of the server process (`/proc/<pid>/task/*/schedstat`).

## 1. In Cloudflare's runtime, locally

### The bundle loads and plays the same match

- **It loads and runs with no change to `src/`.** `wrangler dev --local` and Miniflare both served it. `wrangler deploy --dry-run` reports `Total Upload: 1036.47 KiB / gzip: 260.54 KiB` (494 KiB minified); the limit is 64 MiB uncompressed. three.js is 451 KiB of the bundle.
- **Start-up:** `wrangler check startup` measured 50 ms of work to load the script on this machine, against a 1 s limit. It warns that Cloudflare's CPUs differ.
- **No missing global.** The simulation's part of the bundle never reads `Date.now`, `performance.now`, `process`, `fetch` or a timer. `document` and `window` appear three times, all inside three.js functions the simulation does not call (`createElementNS` and the `__THREE__` version stamp, which is guarded). `/probe` reports that workerd has `setTimeout`, `setInterval`, `setImmediate`, `performance`, `WebSocketPair`, `process` and `Buffer`, and has no `window`, `document`, `requestAnimationFrame`, `require` or `Worker`.
- **The same match as Node.** For seeds 7, 11 and 23 over 120 s, workerd and Node 22 made the same touches at the same ticks with the same score (67, 76 and 60 touches; 3:5, 4:2, 6:3; equal touch fingerprints). The exact positions differ in their last bits from the sixth second on for seeds 7 and 11 and are bit-identical for seed 23: the two have different V8 versions, as `cross-engine/` found between engines. Each runtime repeats itself exactly.
- **One thing had to be handled.** With compatibility date 2026-12-01 a binary WebSocket message arrives in the object as a `Blob`, as in a browser, and the first version of the Worker silently counted no input packets. Setting `binaryType = 'arraybuffer'` on the server socket fixes it, for the Hibernation API's handler too.
- Two things about the tools, not the runtime: wrangler tries to fetch sample request metadata from `workers.cloudflare.com` at start (blocked here, and it carried on), and Miniflare 5 no longer takes the options its README documents (`convertV4MiniflareOptions` converts them).

### The step cost, from outside

`bench.mjs` asks the server to play 120 s of rally (14,400 steps) flat out in one request and times the request, less a request that plays nothing. Machine load 13 to 14 from other work; both servers at real-time priority.

| Seed | workerd, µs a step: first run, median of 5, best | Node 22, the same |
|---|---|---|
| 7 | 56.8, 41.5, 39.4 | 74.8, 46.0, 40.4 |
| 11 | 40.5, 40.3, 38.4 | 46.0, 41.9, 41.4 |
| 23 | 45.6, 43.3, 41.0 | 47.8, 42.3, 41.4 |
| 7, with 30 snapshots a second and the contact events encoded | 39.7, 39.7, 38.0 | 44.7, 42.1, 41.3 |

The two are the same within the noise, and agree with `tick-cost/` (about 50 µs). Encoding snapshots costs nothing measurable. The 99th percentile and the worst step could not be read in workerd even locally: its clock counts whole milliseconds.

A room stepped in real time costs more CPU than this suggests: 16 to 69 ms a second (below) where 120 steps flat out are 5 ms. Each wake finds the processor cold, and the timer and the socket writes are counted. That is still 2 to 7% of one core.

### How a 120 Hz loop can be driven, and how steady each way is

The loop reads the clock once when it is woken, plays the ticks that are due and sends a snapshot every fourth tick (30 a second; 352 to 450 bytes each, 11 kB a second a socket). One client, 60 input packets a second, 45 s a case, on 2026-12-12. Machine load was 7.6 falling to 0.9 during the first four rows' runs and under 1 for the rest; servers and client at real-time priority (`chrt -r 10`).

| What wakes the loop | Runtime | Wakes a second | Ticks per client second | Late: median, 99th pct, worst (ms) | Gap between snapshots: 1st pct, 99th pct, worst (ms) | CPU ms a second |
|---|---|---|---|---|---|---|
| `setInterval(1)` | Node | 952 | 120.001 | 0.66, 1.57, 2.27 | 32.3, 34.3, 35.4 | 49 |
| `setInterval(1)` | workerd | 504 | 120.010 | 1.53, 3.01, 5.34 | 31.2, 35.6, 36.2 | 59 |
| `setTimeout(1)`, set again each time | Node | 945 | 120.000 | 0.63, 1.51, 2.49 | 32.3, 34.4, 35.7 | 45 |
| `setTimeout(1)`, set again each time | workerd | 499 | 120.004 | 1.63, 3.62, 6.81 | 30.9, 35.7, 39.2 | 69 |
| `setInterval(4)` | Node | 247 | 120.007 | 2.02, 4.31, 7.00 | 30.8, 37.1, 39.5 | 26 |
| `setInterval(4)` | workerd | 196 | 119.995 | 2.93, 6.06, 8.44 | 29.3, 37.4, 39.5 | 43 |
| `setInterval(8)` | Node | 124 | 120.003 | 4.09, 8.13, 8.98 | 31.2, 40.8, 41.9 | 19 |
| `setInterval(8)` | workerd | 110 | 120.009 | 5.13, 9.91, 11.28 | 26.4, 38.3, 42.1 | 26 |
| `setInterval(8)`, one tick a wake, no clock | workerd | 110 | **109.5** | the room falls 4 s behind in 45 s | 34.9, 38.6, 47.6 | 28 |
| The alarm, set 1 ms ahead each time | workerd | 921 | 120.008 | 0.97, 3.22, 27.28 | 31.1, 35.4, 59.6 | **174** |
| The alarm, set 8 ms ahead | workerd | 121 | 120.013 | 4.68, 9.13, 10.78 | 25.2, 41.3, 42.9 | 59 |
| Each arriving input packet, 60 a second | Node | 62 | 120.002 | 7.98, 16.07, 16.68 | 31.0, 48.6, 48.9 | 16 |
| Each arriving input packet, 60 a second | workerd | 62 | 120.039 | 8.40, 16.75, 18.03 | 30.2, 48.7, 49.9 | 21 |
| Each arriving input packet, 120 a second | workerd | 124 | 120.015 | 4.50, 8.75, 10.15 | 31.0, 41.0, 41.9 | 28 |
| `setInterval(1)`, socket accepted with the Hibernation API | workerd | 493 | 120.005 | 1.53, 3.07, 5.85 | 31.2, 35.5, 36.9 | 39 |
| `setInterval(1)`, 20 snapshots a second | workerd | 492 | 119.999 | 1.31, 2.60, 8.03 | 48.0, 51.9, 55.6 | 48 |

What the table says:

- **A timer inside the object, with the tick count paced by the clock, works.** With a 1 ms timer the snapshots were at most 5 to 7 ms late in workerd, inside one tick, against 2 to 2.5 ms in Node. workerd's timers are coarser: `setInterval(n)` fired about every n + 1 ms (504 wakes a second for 1 ms, 196 for 4 ms, 110 for 8 ms), where Node fired 952, 247 and 124.
- **The loop must be paced by a clock, not by counting wakes.** One tick per 8 ms wake played 109.5 ticks a second: the game ran 9% slow and nothing inside the object could tell.
- **The alarm can be set a millisecond ahead and fired 921 times a second here**, but it is the costly way: three times the CPU, every alarm a billed request and a billed row written (section 2), and a worst case of 27 ms.
- **Stepping only when a packet arrives is as steady as the packets**: half a packet interval late on average, a whole one at worst, and it stops when they stop (below).
- **The whole matrix was run again on 2026-12-13 for 60 s a case with the machine at load 3 to 16.** Medians and 99th percentiles held (Node `setInterval(1)` 0.67 and 1.99 ms, workerd 1.55 and 3.78 ms) and single stalls of 12 to 160 ms appeared in both runtimes. An earlier run with no priority at load 33 starved the Node room to 83 ticks a second. A busy host hurts either runtime; these numbers describe the runtime only on a host with time to give.
- **Through `wrangler dev` itself** (a second workerd process in front as a proxy) a 15 s run with `setInterval(4)` gave 120.04 ticks a second, late 3.0 ms median, 6.0 ms at the 99th percentile, 7.2 ms worst.

### The clock

Cloudflare documents that on its network `Date.now()` and `performance.now()` "only advance or increment after I/O occurs", so `end - start` around a loop is 0, and that "in local development, however, timers will increment regardless" ([Performance and timers](https://developers.cloudflare.com/workers/runtime-apis/performance/), [Security model](https://developers.cloudflare.com/workers/reference/security-model/): "`Date.now()` returns the time of the last I/O"; both read 2026-12-12).

Measured locally, as documented: 200 million square roots moved both clocks by 318 ms; both count whole milliseconds; and a timer due after 5 ms whose callback ran 115 ms late read the real time, 115 ms (`/probe`). So the local runtime does not reproduce the restriction, and that is why every time here was taken by the client.

What the restriction means for a room on Cloudflare:

- **It cannot time its own step.** A room cannot notice that a tick took 10 ms, or log its own percentiles. Production profiling is the documented substitute.
- **It can still pace itself if the clock is fresh when a wake begins**, because `loop.ts` reads it once per wake and never again. An arriving input packet is I/O, so a wake caused by one has a fresh clock.
- **Not established: what the clock reads at the start of a timer callback on Cloudflare.** No page read says. If it reads the time the timer was due, and not the time it actually ran, a room woken only by timers would believe it is on time while it runs slow, exactly like the 109.5 ticks a second row, until the next packet arrives. With players sending 60 packets a second each that correction comes every few milliseconds, so the likely worst case is the packet-driven rows of the table. This is the first thing the deployed test settles (`--quiet-from 5`: no packets, so only timers move the room).

### Memory

The isolate's JavaScript heap, read from workerd's inspector (`Runtime.getHeapUsage`): this is what the 128 MB limit counts, and the limit is per isolate, which several objects of a class may share.

| Moment | Heap in use | Heap reserved | workerd process |
|---|---|---|---|
| Bundle loaded, no room | 1.6 MiB | 2.8 MiB | 91 MiB |
| Four rooms, eight sockets, after 1 minute | 25.5 MiB | 39.5 MiB | 192 MiB |
| After 3 minutes | 24.7 MiB | 80.0 MiB | 250 MiB |
| After 5 minutes | 31.5 MiB | 92.3 MiB | 269 MiB |
| After 6 minutes | 50.1 MiB | 94.3 MiB | 274 MiB |
| The same moment, garbage collected first | **6.2 MiB** | 8.3 MiB | |

Four rooms hold 6.2 MiB between them after six minutes, so a room is about 1.2 MiB and what it holds does not grow. What grows is garbage waiting to be collected: a room allocates about 10 MB for every second of play (85 KB a tick, from `node --trace-gc` over the same 120 s rally), and the local runtime lets the heap climb to 94 MiB before collecting. Whether Cloudflare's runtime collects sooner under its 128 MB cap, or counts the reserved heap against it, was not established. The four rooms kept time throughout (120.001 to 120.003 ticks a second, late 1.6 to 1.8 ms median, 5.0 to 5.3 ms at the 99th percentile, one stall of 65 ms that hit all four at once with the machine at load 15 to 17), using 194 CPU-ms a second together. The same soak against the Node server was not run.

### When no message arrives, and hibernation

- **A timer-driven room does not need messages.** With `setInterval(1)` and a client that sent nothing after 5 s, the room played 120.002 ticks a second for 240 s and every 30 s window delivered 899 to 901 snapshots.
- **A packet-driven room stops.** The client went silent at 10 s: the tick stayed at 1196 and no snapshot came for the remaining 20 s.
- **An active room cannot hibernate, and one that does loses the match** (`hibernate.mjs`, 25 s of silence, local workerd):

| Room | After the silence |
|---|---|
| Hibernation API, nothing driving the loop | A new object answered: the rally in memory was gone |
| Hibernation API, loop driven by input packets (3 s of play first) | A new object answered at tick `null`: the match was gone, and more input did not bring it back |
| Hibernation API, loop driven by `setInterval` | The same object, 3,005 ticks further on: it never slept |
| Standard WebSocket, nothing driving the loop | The same object: it never slept |

This is what the documentation says: hibernation needs "no `setTimeout`/`setInterval` scheduled callbacks" and "no WebSocket standard API", it happens after 10 s idle, and "when hibernated, the in-memory state is discarded" ([Lifecycle of a Durable Object](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/), read 2026-12-12). The Hibernation API can be used by a ticking room (the table's last-but-one row of the driver matrix shows no cost to it) and it saves nothing while the match runs. It is only useful for a lobby that waits.

- **Not run: what a room's timers do after every player has left.** The documentation says pending timers keep an object in memory, and billed, for up to 15 minutes each, so a room must clear its timers when its last socket closes (the Worker here does, unless `linger=1`).

## 2. The limits the local runtime does not enforce

All from Cloudflare's documentation, read live on 2026-12-12. The date after each is the page's own "modified" date. The November research notes agree with these except where marked.

| Limit | What the page says | Source |
|---|---|---|
| CPU time | 30 s for each invocation by default, up to 5 minutes with `limits.cpu_ms`. "Each incoming HTTP request or WebSocket message resets the remaining available CPU time to 30 seconds"; past it "there is a heightened chance that the individual Durable Object is evicted and reset". Waiting does not count | [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/), 2026-11-13 |
| Wall time | None while a WebSocket is connected. An alarm handler has 15 minutes | same |
| Memory | 128 MB per isolate, heap and WebAssembly together; objects of one class may share an isolate and its 128 MB. Past it the runtime starts a new isolate | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), 2026-11-25; [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) footnote 5 |
| Script size and start-up | 64 MiB uncompressed (new since the notes: they had no figure), 1 s to run the global scope | Workers limits |
| Requests to one object | A soft 1,000 a second, then "overloaded" errors. Twelve players at 60 packets a second are 720. The WebSocket page advises batching | Durable Objects limits; [Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/), 2026-11-28 |
| Free plan CPU | Workers Free allows 10 ms of CPU per invocation. The Durable Objects page gives 30 s with no plan named. Which holds for an object on the Free plan: **not established** | Workers limits; Durable Objects limits |
| Outbound data | "No additional charges for data transfer (egress) or throughput (bandwidth)". Outgoing WebSocket messages are not billed | [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), 2026-12-08 |
| Placement | "Instantiated in a data center close to where the initial `get()` request is made", not necessarily the same one. "Durable Objects do not currently change locations after they are created." A location hint (`weur`, `eeur`, `enam` and eight more) is "best effort and not a guarantee" and only the first `get()` counts. A jurisdiction (`eu`, `us`) is a guarantee but is a legal area, not a city. No way to pin a data centre | [Data location](https://developers.cloudflare.com/durable-objects/reference/data-location/), 2026-06-26 |
| Deploys | By default a running object keeps its old code for up to 300 s after a deploy, then "resets and adopts the new code"; `max_delay` can be raised to 86,400 s; "deferral is best effort". Standard WebSockets are disconnected at the reset (new since the notes, which said deploys reset objects at once) | [Code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/); [WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), 2026-11-18 |
| Other restarts | Objects are also shut down for "Cloudflare updates to the Workers runtime system" and "runtime decisions on where to host objects". "WebSocket connections are terminated automatically." There is no shutdown hook: "write state incrementally". How often: not stated | Lifecycle, 2026-10-30 |
| What a match in memory loses | Everything not written to storage: the whole simulation. `tick-cost/` already notes that the simulation's state cannot yet be saved and restored, so a reset ends the match on either host | Lifecycle; [In-memory state](https://developers.cloudflare.com/durable-objects/reference/in-memory-state/), 2026-06-29 |
| Logs | "`wrangler tail` logs from requests that are upgraded to WebSockets are delayed until the WebSocket is closed" | [Known issues](https://developers.cloudflare.com/durable-objects/platform/known-issues/), 2026-10-30 |

For a room, the CPU rule means: packets arrive many times a second, so the 30 s never runs down in play. If every client fell silent, a room using 5 ms (the bare steps) to 60 ms (everything measured here) of CPU a second would last between 8 and 100 minutes before the budget ran out. One keep-alive message a minute removes the question.

### What it costs

Prices from the [Durable Objects pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/) (modified 2026-12-11, read 2026-12-12). They match the November notes.

- Workers Paid: $5 a month minimum for the account. Included each month: 1 million requests, then $0.15 a million; 400,000 GB-s of duration, then $12.50 a million GB-s. Usage past the included amount "is rounded up to the next billable unit", a whole million.
- Duration is billed for wall-clock time while the object is active and cannot hibernate, as 128 MB whatever it uses: "calling `accept()` on a WebSocket in an Object will incur duration charges for the entire time the WebSocket is connected". A ticking room is billed for every second it exists.
- Requests are HTTP requests, WebSocket messages and alarm invocations. Opening a socket is one request. "A 20:1 ratio is applied to incoming WebSocket messages"; outgoing messages and protocol pings are free.
- Workers Free: 100,000 requests a day and 13,000 GB-s a day, SQLite-backed classes only (the class here is one). Past either, "further operations on your Durable Objects may fail with an error".

**One room-hour.** Duration: 3,600 s × 0.128 GB = 460.8 GB-s, $0.0058 at the overage rate. Requests: each player sending 60 input packets a second sends 216,000 an hour, billed as 10,800 requests, $0.0016.

| Players sending 60 packets a second | Requests a room-hour | A room-hour past the included amounts |
|---|---|---|
| 2 | 21,600 | $0.0090 |
| 4 | 43,200 | $0.0122 |
| 12 | 129,600 | $0.0252 |

**A typical month**, assumed as 4 rooms for 3 hours on 12 evenings: 144 room-hours.

- Duration: 66,355 GB-s, 17% of what is included. The included amount covers 868 room-hours a month; the 869th costs $12.50, because of the rounding.
- Requests: 3.1 million with 2 players a room, 6.2 million with 4, 18.7 million with 12. Less the included million and rounded up: **$0.45, $0.90 and $2.70**. Halving the packet rate to 30 a second halves these.
- **Total on Workers Paid: about $5.45 to $7.70 a month**, of which $5 is the plan. The Worker in front adds one request per connection, inside its own 10 million included.
- **On the rented machine: nothing added.** Four rooms use under a fifth of one core by the figures above, and 4 players in each for 144 hours send about 23 GB.
- **On Workers Free:** the duration fits (12 room-hours an evening are 5,530 of the 13,000 GB-s; the day's ceiling is 28 room-hours). The requests do not: 100,000 a day are 2 million incoming messages, which over 12 room-hours is 46 a second for a whole room. One room for 3 hours gets 185 a second, enough for 3 players at 60 packets a second. Four rooms would need packets batched to 12 to 23 a second per player, which delays what the room learns of a press.
- **Driving the loop with alarms would cost about forty times more**: 120 alarms a second are 432,000 requests a room-hour billed one for one ($0.065) and 432,000 rows written ($0.43 past the 50 million included). On the Free plan the 100,000 rows a day last one room 14 minutes.

## 3. Latency

Published figures only; nothing here was measured. With the machine in Frankfurt every player's delay is their own path to Frankfurt. With a Durable Object each player's socket ends at their nearest Cloudflare site, and Cloudflare carries it to the one data centre where the room was made, near the first player, where it stays. Cloudflare states its network is within "50 ms" of "95% of the Internet-connected population" (its [reference architecture](https://developers.cloudflare.com/reference-architecture/architectures/security/), read 2026-12-12): that is the distance to the nearest site, not to the room. Between European data centres the research notes found about 10 ms for Amsterdam to Paris and 10 to 30 ms in general, and 65 to 90 ms across the Atlantic (Scaleway and Hats Network figures in `web_transport_and_hosting.md`, read November 2026, not re-read: those hosts are blocked here). So for a room of friends in one European country away from Germany the object could be 10 to 30 ms of round trip nearer than Frankfurt; for players near Frankfurt it gains nothing; for a room spread over Europe the first player is favoured and the others carry the distance, which Frankfurt in the middle already shares out; for a room in North America it would save the Atlantic. Both are WebSocket, so delivery is in order on both and a lost packet stalls both alike. The object adds a hop through Cloudflare's site whose cost is not published, and which data centres hold objects could not be read here (`where.durableobjects.live` is blocked).

## What was not established

- **Anything on Cloudflare's network.** The object ran in workerd on this machine only. Timer lateness, stalls, CPU accounting and the 128 MB cap under their scheduler, with their other tenants, are unmeasured.
- **What the clock reads inside a timer callback in production**, and so whether a room with silent players keeps time.
- **How often a running object is reset** by Cloudflare's runtime updates or moves, and whether a match of 20 to 40 minutes commonly survives. No page gives a rate.
- **Whether the Free plan's 10 ms CPU limit applies to a Durable Object's invocations.**
- **Where an object is really placed** for a first player in a given city, and the delay of the hop through Cloudflare's site.
- **Whether the garbage a room makes (10 MB a second of play) matters under the 128 MB cap** when several rooms share an isolate.
- **A room with real players' hands.** Twelve brains played; the input packets were decoded and counted, and with `hands=1` they are played, but that path was not measured.
- **The worst single step in workerd**: its local clock counts whole milliseconds, and on Cloudflare it does not move at all.
- **Not run for lack of time:** the six-minute soak against the Node server, a 60 s run through `wrangler dev` (a 15 s one was), and what a room's timers do after everyone leaves (`linger=1`).
- **This machine was shared.** Other work ran beside every measurement. Priority kept the medians honest; the worst cases belong to the machine as much as to either runtime.
