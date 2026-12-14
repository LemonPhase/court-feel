# WebSocket under loss: what in-order delivery does to this game's traffic

A transport experiment for the room-server plan (issue 18): a dedicated Node.js server that browsers
reach over secure WebSockets. The earlier spike ([webrtc-loopback](../webrtc-loopback/RESULTS.md))
measured unreliable data channels. This is the matching measurement for a WebSocket, which rides on
TCP: one lost packet holds up everything behind it until it has been sent again.

**The numbers are real kernel TCP, not a model.** Both ends of every connection are the Linux
kernel's own TCP (6.18, CUBIC unless a row says BBR). The path between them is a TUN device whose
far end is a small forwarder that delays, jitters, reorders and drops IP packets with a seeded
random generator. **Nothing ran over a real network.** Everything was on one Linux VM. The
WebSocket clients are Node's `ws` package, not a browser. A real browser (headless Chromium) ran
only in the two upgrade-path checks of section 7. Both ends being Linux matters: in a real session
the inputs are sent by the player's own operating system (Windows, macOS, iOS, Android), whose
recovery timers differ. Section 10 lists this and the rest of what was not tested.

## Conclusion

**For friends in Europe playing on a server in Frankfurt (20 to 50 ms round trip), a WebSocket's
stall is real but small, and the planned 150 ms lag compensation covers nearly all of it.**

What a loss does, measured: with 60 messages a second, one lost packet stops delivery for about one
message gap plus one and a quarter round trips, because the sender only learns of the loss from
the acknowledgement of the *next* packet. That is a stall of 37 ms at a 20 ms round trip, 47 ms at
30, 67 ms at 50, about 115 to 130 ms at 100 and up to 200 ms at 150. After it, three messages
arrive in one burst (the median; the most seen was 39). A datagram stream loses the one packet and
nothing else waits.

How often: one stall for each lost packet. At 0.1% loss that is 3 to 4 a minute on each
connection in each direction, at 0.5% about 20, at 1% about 40, at 2% 65 to 100.

How badly, with a client buffer of 33 ms (4 ticks) and inputs at 60 messages a second:

| round trip | loss | commands late, WebSocket | the same commands as datagrams (N = 8) | late by: median / p95 (ms) | late ones within the 150 ms rescue | late and beyond rescue |
| --- | --- | --- | --- | --- | --- | --- |
| 20 ms | 0.1% | 0.10% | 0 | 13 / 22 | all | 0 |
| 20 ms | 0.5% | 0.63% | 0 | 12 / 29 | all | 0 |
| 20 ms | 1% | 1.3% | 0.02% | 13 / 33 | 98% | 0.02% |
| 20 ms | 2% | 2.5% | 0.05% | 13 / 31 | all | 0 |
| 30 ms | 0.1% | 0.17% | 0.002% | 15 / 39 | all | 0 |
| 30 ms | 0.5% | 1.0% | 0.003% | 15 / 32 | all | 0 |
| 30 ms | 1% | 1.8% | 0 | 15 / 39 | all | 0 |
| 30 ms | 2% | 3.9% | 0.10% | 15 / 44 | 99% | 0.05% |
| 50 ms | 0.1% | 0.32% | 0 | 26 / 44 | all | 0 |
| 50 ms | 0.5% | 1.6% | 0 | 26 / 47 | all | 0 |
| 50 ms | 1% | 3.4% | 0.03% | 25 / 45 | all | 0 |
| 50 ms | 2% | 7.0% | 0.03% | 21 / 59 | all | 0 |

Read it like this: on a wired or good Wi-Fi link (0 to 0.1% loss) one command in 300 to 1000 reaches
the server after its tick, late by one to three ticks, and the server can place every one of them
with the lag compensation the design already has. With that rescue in place the stall does not
show in the judging of a touch. Without it, a touch pressed inside a stall is judged 12 to 45 ms
late: small against the windows measured in [latency-timing](../latency-timing/RESULTS.md) A (a
spike holds Perfect to about 75 ms of delay, a pass to about 90 ms), but it is one touch in 100 at
0.5% loss and one in 50 at 1%. Datagrams with the plan's redundancy keep late commands under 1 in
1000 in every one of these rows.

What a player sees of *other* people is the snapshot stream. At 60 snapshots a second the newest
snapshot a client holds is stale by at most 17 ms 99% of the time with no loss. Over a WebSocket at
a 30 ms round trip that 99th percentile becomes 18 ms at 0.1% loss, 39 ms at 0.5%, 48 ms at 1% and
60 ms at 2% (datagrams: 17, 17, 18, 25). A freeze of more than 100 ms with no update did not happen
at up to 1% loss at 20 to 50 ms round trip, at 60 snapshots a second. At 20 snapshots a second
every lost packet makes one (2 to 5 a minute at 0.5 to 1% loss).

**Where it becomes a problem:**

- **Round trip of 100 ms and more.** The stall grows with the round trip. At 100 ms and 0.5% loss
  3.8% of commands are late at a 33 ms buffer, at 1% loss 7.8%, and at 150 ms the stall (up to
  200 ms) is longer than the rescue: 0.7% to 1.4% of all commands are late and beyond it at 0.5 to
  1% loss. A friend on another continent, or on a mobile link, is in these rows.
- **Loss of 5%, at any round trip.** A retransmission is itself lost often enough that the
  retransmission timer (at least 200 ms on Linux) runs out several times a minute: stalls of 250 to
  800 ms, 8% to 21% of commands late, 0.5% to 0.8% beyond rescue, snapshots frozen for more than
  100 ms up to 8 times a minute even at 60 a second.
- **Wi-Fi that drops out.** When the link is gone for 20 to 80 ms (both directions), TCP needs the
  outage plus a recovery: at 1% of time in outages and a 30 ms round trip the stall is 100 ms at
  the median and 170 ms at the 95th percentile, 2.4% of commands are late and 0.12% beyond rescue.
  Datagrams suffer here too (1.4% late): nothing arrives during an outage whatever the transport.
  The WebSocket is about twice as bad, not ten times.
- **A link that only holds packets back** (Wi-Fi resending at its own layer, nothing lost) costs
  a WebSocket exactly what it costs datagrams. Much of what a home Wi-Fi does is this.

**Start with:**

| setting | start with | why |
| --- | --- | --- |
| client buffer | 33 ms (4 ticks) | 17 ms is enough only with no loss at all: at 0.5% loss 1.2% to 2.7% of commands are late at 17 ms, 0.6% to 1.6% at 33, 0.1% to 1.1% at 50. Beyond 50 ms the buffer buys little, since a stall is 40 to 70 ms long, and every millisecond of it is added to how late everyone else's touches are seen. Let the rescue take what the buffer does not |
| lag compensation | keep the 150 ms bound | at 20 to 50 ms round trip and up to 2% loss, 98% to 100% of late commands are late by less than it |
| snapshots | 60 a second for two to four players, 30 for six | over TCP a faster stream is also a faster loss detector: the stall is one message gap plus the recovery. 20 a second is the one rate to avoid |
| inputs | 60 messages a second, two commands each, no repeats | 120 a second shortens a stall by 8 ms and helps a little at 30 ms round trip (late at 33 ms: 1.2% against 1.9% at 1% loss); at 100 ms it is worse, because twice the packets are twice the losses |
| `TCP_NODELAY` | on, both ends (`ws` and browsers do this) | with Nagle on, 22% to 72% of commands were late at a 33 ms buffer with **no loss at all** |
| `perMessageDeflate` | off | the messages are small binary; compression only adds delay and CPU |
| the server's congestion control | BBR (`net.ipv4.tcp_congestion_control`) | the same as CUBIC up to 2% loss, clearly better at 5% and in outages. It only governs what the server sends |
| `wss` | yes | TLS changed no delay figure and adds about 20 bytes a packet |
| after a stall | apply only the newest snapshot of a burst; feed a burst of inputs through in order, judging the late ones through the rescue | the tables of T4 already assume the first |

**Should a WebSocket-first server plan an unreliable path from day one? Plan the seam, not the
build.** For the stated first step (friends, Europe, Frankfurt) a WebSocket with a 33 ms buffer and
the 150 ms rescue keeps commands that are late *and* unrescued at 1 in 2000 or fewer up to 2%
loss. That
is good enough to ship and play-test. What should exist from day one is the shape that lets an
unreliable path be added without touching game code: the `Transport` interface of the earlier
spike (`sendDatagram` and `sendEvent`), tick and acknowledgement fields in every input and
snapshot, a client that never assumes a snapshot arrives or arrives in order, and a counter on the
server for late commands and for stalls per client, so real sessions say when the upgrade is due.
The upgrade itself is cheap to add later: both candidates were opened from headless Chromium to a
Node server on this machine (section 7). The first to build is a WebRTC data channel between the
browser and the server, with the WebSocket kept for signalling, reliable events and as the
fallback where UDP is blocked.

## 1. What ran and how to run it again

Node 22, Python 3.13, Linux 6.18 on a 4-core VM, `ws` 8.23. Each case runs in a network namespace
of its own, with one WebSocket server, one client process that opens three connections, and the
forwarder between them, for 180 s (360 or 600 s where losses are rare). Timestamps are inside the
messages and both ends read the same clock (`CLOCK_MONOTONIC`), so no clock offset is estimated.
127 cases were run, plus the 16 of the second run noted in section 6.

```bash
# once: a scratch folder outside the repository
mkdir -p "$WSL_SCRATCH" && (cd "$WSL_SCRATCH" && npm init -y && npm install ws)
cd experiments/multiplayer/websocket-loss
export WSL_SCRATCH=/path/to/scratch              # run as root: namespaces and a TUN device
node run.mjs smoke                               # four 8 s cases, to see that it works
node run.mjs grid burst mix jitter hold nagle bbr tls soften rtomin thin   # about 50 minutes, 12 cases at a time
node analyze.mjs > "$WSL_SCRATCH/tables.md"      # the tables T1 to T7 below, as they are
# the upgrade-path checks (section 7), each in a scratch folder of its own
(mkdir -p "$WSL_SCRATCH/rtc" && cd "$WSL_SCRATCH/rtc" && npm init -y && npm install node-datachannel)
(mkdir -p "$WSL_SCRATCH/wt" && cd "$WSL_SCRATCH/wt" && npm init -y && npm install @fails-components/webtransport @fails-components/webtransport-transport-http3-quiche)
node rtc-check.mjs 30
node wt-check.mjs 30
```

| file | what it is |
| --- | --- |
| `impair.py` | the forwarder: makes the TUN device, sets its address by ioctl, delays, jitters, reorders and drops packets |
| `tcpcc.c` | a preload shim that asks for a congestion control socket by socket, so the machine's default is not touched |
| `traffic.mjs` | packet sizes, the stamp inside each message, the send timer, the record of arrivals |
| `server.mjs`, `client.mjs` | the two ends: WebSocket streams and the same traffic as UDP datagrams |
| `case.mjs`, `run.mjs` | one case inside its namespace; the list of cases and the runner |
| `metrics.mjs`, `analyze.mjs` | stalls, the lead a command needed, staleness; the tables |
| `rtc-check.mjs`, `wt-check.mjs` | the two upgrade-path checks against headless Chromium |

The traffic on each connection, at the game's sizes (the stamp takes the place of game bytes, so
the sizes on the wire are the game's):

| stream | direction | rate | bytes |
| --- | --- | --- | --- |
| inputs | client to server | 60 a second, two commands each, no repeats | 33 |
| snapshots | server to client | 60, 30 and 20 a second, one rate on each of the three connections | 352 to 520, mostly 394 |
| events | server to client, in the same stream | 4 a second | 105 |
| the same as datagrams (UDP) | both | 60 inputs and 60 snapshots a second, a ping 10 times a second | 110 and 394 |

A tick is 1/120 s. A command for tick G is made when the client's clock reads G. The server reaches
G one lead later (`lead = one-way delay + buffer`). So the lead a command needed is the time from
its tick coming up at the client to the message that carries it arriving, and a command is late
when that is more than the lead. This is the same definition as latency-timing D. At 60 messages a
second half the commands wait 8.3 ms to be sent.

## 2. The path, and how it was checked

There is no `tc`, no `ip` and no netem here. The first thing tried worked:

- `unshare -n` gives a case a network namespace of its own. Nothing in it exists on the machine's
  own network, and it is gone when the case's processes exit.
- Inside it the forwarder opens `/dev/net/tun`, makes one device (`wsl0`), gives it 10.77.0.1/24 and
  brings it up, all by ioctl. The kernel then routes 10.77.0.0/24 into the device.
- The server listens on 10.77.0.1. The client connects to 10.77.0.2. Its packets come to the
  forwarder, which holds or drops them, swaps the source and destination addresses and writes them
  back. The kernel receives a packet from 10.77.0.2 for 10.77.0.1 and hands it to the server's
  socket. Replies go the same way round. Swapping two addresses leaves every checksum valid, so
  TCP packets are not touched otherwise. Both sockets are ordinary kernel sockets.
- Loss is drawn for each packet, data and acknowledgements alike, at the same rate in both
  directions. Outages (the bursty cases) take both directions down at once for 20 to 80 ms, as a
  radio link does. A hold keeps packets back for 20 to 80 ms and then lets them through in order.
  Jitter moves each packet's delay by a uniform draw in ±J, either keeping the order (as a queue
  does) or letting packets overtake.

Checked against the path itself in every case (T1): a UDP ping ten times a second gave a least
round trip equal to the one asked for and a median 1 ms above it; the loss counted on the datagram
streams and on the TCP packets matched the rate asked for (for example 0.52% and 0.53% up and down
for 0.5%, 4.82% and 5.17% for 5%); the kernel's own counters show the recoveries (T7).

**The machine was shared and busy, and the tables leave out the moments when it was itself late.**
Other work ran on the same four cores during the runs. The forwarder writes into each of the
experiment's datagrams the time it came in and the time it was due out, so for every datagram the
analysis knows how much of its delay was the path and how much was this machine (a process not
scheduled in time). Where a datagram arrived more than 2 ms later than the path made it, or was
sent more than 2 ms after its timer was due, the stretch of time around it is left out of every
figure, for the WebSocket and the datagrams alike: 20% to 43% of each run in the main tables
(the last column of T1). This cannot favour either transport, since the choice is made on the
datagrams' machine lateness alone and never on a WebSocket message's delay. With it the
rows with no loss are clean: a WebSocket message arrives 0.3 ms after the path's delay at the
median and under 2 ms 99% of the time, and no stall is counted.

One thing a busy machine still does: a moment of lateness inside a stall adds a little to that
stall. The stall lengths agree with the arithmetic (a message gap plus 1.0 to 1.3 round trips) to
within a few milliseconds.

## 3. What a loss does to a WebSocket

The tables are T2 (delay and stalls) and T7 (the kernel's counters). Inputs, 60 messages a second,
delay beyond the path's own, per connection:

| round trip | loss | p99 (ms) | p99.9 (ms) | max (ms) | stalls a minute over 25 ms | over 50 ms | over 100 ms | over 150 ms | over 250 ms | stall: median / p95 / max (ms) | burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 ms | 0 | 1.3 | 2.6 | 5.6 | 0 | 0 | 0 | 0 | 0 | | |
| 20 ms | 0.5% | 20 | 39 | 75 | 18 | 1.8 | 0 | 0 | 0 | 37 / 54 / 75 | 3 / 4 |
| 20 ms | 1% | 37 | 55 | 273 | 37 | 5.5 | 0.1 | 0.1 | 0.1 | 37 / 55 / 273 | 3 / 4 |
| 20 ms | 2% | 38 | 58 | 93 | 65 | 11 | 0 | 0 | 0 | 37 / 56 / 93 | 3 / 5 |
| 20 ms | 5% | 144 | 587 | 755 | 157 | 38 | 4.1 | 3.1 | 3.0 | 38 / 75 / 755 | 3 / 9 |
| 30 ms | 0 | 1.4 | 2.7 | 5.0 | 0 | 0 | 0 | 0 | 0 | | |
| 30 ms | 0.5% | 30 | 49 | 78 | 21 | 2.8 | 0 | 0 | 0 | 47 / 64 / 78 | 3 / 4 |
| 30 ms | 1% | 46 | 64 | 97 | 37 | 4.8 | 0 | 0 | 0 | 47 / 64 / 97 | 3 / 4 |
| 30 ms | 2% | 48 | 94 | 349 | 79 | 15 | 0.3 | 0.1 | 0.1 | 47 / 66 / 349 | 3 / 5 |
| 30 ms | 5% | 133 | 339 | 808 | 189 | 77 | 6.3 | 3.5 | 2.9 | 48 / 95 / 808 | 3 / 18 |
| 50 ms | 0 | 1.5 | 2.8 | 6.1 | 0 | 0 | 0 | 0 | 0 | | |
| 50 ms | 0.5% | 50 | 69 | 135 | 23 | 18 | 0.2 | 0 | 0 | 67 / 84 / 135 | 3 / 7 |
| 50 ms | 1% | 67 | 83 | 135 | 47 | 36 | 0.2 | 0 | 0 | 67 / 84 / 135 | 3 / 6 |
| 50 ms | 2% | 68 | 118 | 159 | 98 | 71 | 2.6 | 0.3 | 0 | 67 / 85 / 159 | 3 / 8 |
| 50 ms | 5% | 133 | 359 | 425 | 269 | 157 | 23 | 5.9 | 1.5 | 60 / 112 / 425 | 3 / 14 |
| 100 ms | 0 | 1.8 | 4.0 | 6.8 | 0 | 0 | 0 | 0 | 0 | | |
| 100 ms | 0.5% | 113 | 134 | 150 | 32 | 25 | 20 | 0.09 | 0 | 117 / 135 / 150 | 4 / 9 |
| 100 ms | 1% | 131 | 201 | 255 | 70 | 55 | 40 | 2.2 | 0.8 | 113 / 136 / 255 | 3 / 16 |
| 100 ms | 2% | 134 | 224 | 371 | 169 | 107 | 70 | 7.0 | 1.2 | 60 / 140 / 371 | 3 / 12 |
| 100 ms | 5% | 206 | 386 | 767 | 370 | 249 | 124 | 49 | 4.5 | 52 / 180 / 767 | 3 / 20 |
| 30 ms | 1% of time in outages | 97 | 226 | 441 | 21 | 21 | 9.7 | 2.7 | 0.4 | 98 / 168 / 441 | 4 / 9 |

(A stall over X is a run of messages each more than X ms late. Where one stall follows another
before delivery has caught up, the counts over 25 ms run together or split, so at 5% they are not
a count of losses.)

The snapshots' direction gives the same picture at 60 a second and longer stalls at 30 and 20,
by one message gap (T2). What the rows say:

- **The usual stall is a fast retransmit and is a fixed length**: the gap to the next message
  (17 ms at 60 a second), a round trip for that message's acknowledgement to report the hole, a
  quarter of a round trip that Linux waits in case the packet was only out of order, and the trip
  of the packet sent again. The kernel's counters agree: up to 2% loss, 99% of what was sent again
  was a fast retransmit (T7).
- **The long stalls are retransmissions lost again.** Then nothing tells the sender, and it waits
  for the retransmission timer: 200 ms at least, doubling each time. That happens to about one
  loss in a hundred at 1% and one in twenty at 5%: 0 to 0.1 stalls a minute over 250 ms up to 2%
  loss at 20 to 50 ms, 1.5 to 3 a minute at 5%.
- **An outage is worse than the same loss spread out**, because every packet of it is lost, the
  acknowledgements too: the median stall at 1% of time in outages and 30 ms is 98 ms.
- **Reliable events on the same stream wait with the snapshots** (T5): at a 30 ms round trip the
  99th percentile is 37 ms beyond the path at 0.5% loss, 41 ms at 1%, 242 ms at 5%. On a data
  channel a lost event holds up only other events.
- **Jitter alone costs a WebSocket nothing that it does not cost datagrams**, whether packets
  keep their order or overtake (T3, jitter). ±10 ms needs a buffer of 24 to 28 ms on a WebSocket
  and 20 ms on datagrams.

## 4. Commands: beside the data-channel figures

T3 has every row. "Datagrams" are the same inputs sent as UDP through the same path at the same
moments, never sent again, each carrying its two new commands and the seven before them (N = 8,
the data-channel plan), judged the same way. The last column is the earlier link model
(latency-timing D, wired link, a packet every frame, N = 8), which has 1 ms of jitter and rounds up
to whole ticks.

Each packet lost on its own:

| round trip | loss | smallest buffer for under 1 late in 100: WebSocket | under 1 in 1000: WebSocket | under 1 in 1000: datagrams | latency-timing D | late at 17 / 33 / 50 ms: WebSocket | late at 17 / 33 / 50 ms: datagrams |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20 ms | 0 | 11 ms | 13 ms | 10 ms | 17 ms | 0.004% / 0 / 0 | 0 / 0 / 0 |
| 20 ms | 0.1% | 11 | 31 | 18 | | 0.20% / 0.10% / 0.01% | 0.12% / 0 / 0 |
| 20 ms | 0.5% | 22 | 48 | 27 | | 1.2% / 0.63% / 0.07% | 0.53% / 0 / 0 |
| 20 ms | 1% | 38 | 63 | 27 | 33 | 2.5% / 1.3% / 0.23% | 1.3% / 0.02% / 0.006% |
| 20 ms | 2% | 46 | 66 | 28 | 33 | 4.6% / 2.5% / 0.47% | 2.2% / 0.05% / 0 |
| 20 ms | 5% | 142 | 580 | 42 | 50 | 13% / 8.0% / 3.2% | 5.9% / 0.23% / 0 |
| 30 ms | 0 | 11 | 14 | 10 | 17 | 0.009% / 0 / 0 | 0 / 0 / 0 |
| 30 ms | 0.1% | 11 | 48 | 17 | | 0.39% / 0.17% / 0.07% | 0.11% / 0.002% / 0 |
| 30 ms | 0.5% | 33 | 58 | 27 | | 2.5% / 0.98% / 0.39% | 0.67% / 0.003% / 0 |
| 30 ms | 1% | 48 | 72 | 28 | 33 | 4.4% / 1.8% / 0.71% | 1.3% / 0 / 0 |
| 30 ms | 2% | 57 | 95 | 34 | 33 | 9.3% / 3.9% / 1.7% | 2.8% / 0.10% / 0.03% |
| 30 ms | 5% | 140 | 348 | 42 | 50 | 24% / 13% / 7.3% | 6.0% / 0.27% / 0 |
| 50 ms | 0 | 11 | 13 | 10 | 17 | 0.02% / 0 / 0 | 0 / 0 / 0 |
| 50 ms | 0.1% | 12 | 68 | 17 | | 0.50% / 0.32% / 0.22% | 0.11% / 0 / 0 |
| 50 ms | 0.5% | 51 | 78 | 27 | | 2.7% / 1.6% / 1.1% | 0.67% / 0 / 0 |
| 50 ms | 1% | 68 | 86 | 28 | 33 | 5.8% / 3.4% / 2.2% | 1.3% / 0.03% / 0 |
| 50 ms | 2% | 76 | 120 | 28 | 33 | 12% / 7.0% / 4.4% | 2.5% / 0.03% / 0 |
| 50 ms | 5% | 136 | 362 | 42 | 50 | 36% / 21% / 14% | 5.6% / 0.27% / 0 |
| 100 ms | 0 | 11 | 14 | 10 | 17 | 0.01% / 0 / 0 | 0 / 0 / 0 |
| 100 ms | 0.5% | 115 | 143 | 27 | | 5.9% / 3.8% / 3.1% | 0.68% / 0.01% / 0.008% |
| 100 ms | 1% | 133 | 194 | 29 | 33 | 12% / 7.8% / 6.2% | 1.6% / 0.03% / 0 |
| 100 ms | 2% | 143 | 237 | 35 | 33 | 27% / 17% / 12% | 3.0% / 0.15% / 0.03% |
| 100 ms | 5% | 213 | 401 | 43 | 50 | 58% / 40% / 29% | 6.6% / 0.38% / 0.02% |

The 150 ms rescue, with a 33 ms buffer, over a WebSocket:

| round trip | loss | late | late by: median / p95 / max (ms) | of the late ones, rescued | late and beyond rescue, of all commands |
| --- | --- | --- | --- | --- | --- |
| 20 ms | 0.5% | 0.63% | 12 / 29 / 50 | 100% | 0 |
| 20 ms | 1% | 1.3% | 13 / 33 / 248 | 98% | 0.023% |
| 20 ms | 2% | 2.5% | 13 / 31 / 69 | 100% | 0 |
| 20 ms | 5% | 8.0% | 13 / 234 / 730 | 90% | 0.81% |
| 30 ms | 0.5% | 0.98% | 15 / 32 / 57 | 100% | 0 |
| 30 ms | 1% | 1.8% | 15 / 39 / 73 | 100% | 0 |
| 30 ms | 2% | 3.9% | 15 / 44 / 324 | 99% | 0.048% |
| 30 ms | 5% | 13% | 22 / 188 / 784 | 94% | 0.77% |
| 50 ms | 0.5% | 1.6% | 26 / 47 / 111 | 100% | 0 |
| 50 ms | 1% | 3.4% | 25 / 45 / 111 | 100% | 0 |
| 50 ms | 2% | 7.0% | 21 / 59 / 135 | 100% | 0 |
| 50 ms | 5% | 21% | 26 / 101 / 417 | 98% | 0.53% |
| 100 ms | 0.5% | 3.8% | 51 / 108 / 129 | 100% | 0 |
| 100 ms | 1% | 7.8% | 51 / 110 / 230 | 99% | 0.11% |
| 100 ms | 2% | 17% | 41 / 110 / 346 | 99% | 0.21% |
| 100 ms | 5% | 40% | 38 / 146 / 743 | 95% | 1.9% |
| 150 ms | 1% | 13% | 60 / 165 / 294 | 89% | 1.4% |

Loss in outages of 20 to 80 ms (both directions at once), 33 ms buffer. "All": datagrams that carry
every command not yet acknowledged, which the earlier spike suggested as the next step after N = 8.

| round trip | share of time in outages | buffer for under 1 in 1000: WebSocket | datagrams, N = 8 | datagrams, all | late at 33 ms: WebSocket | datagrams | never arrived, N = 8 | WebSocket: late and beyond rescue |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 ms | 0.5% | 104 ms | 60 ms | 60 ms | 0.76% | 0.39% | 0.04% | 0 |
| 20 ms | 1% | 267 | none: 0.19% never arrive | 77 | 2.8% | 1.4% | 0.19% | 0.20% |
| 20 ms | 2% | 267 | none | 85 | 5.8% | 2.7% | 0.34% | 0.17% |
| 30 ms | 0.5% | 147 | none | 93 | 1.7% | 0.96% | 0.24% | 0.007% |
| 30 ms | 1% | 207 | none | 85 | 2.4% | 1.4% | 0.23% | 0.12% |
| 30 ms | 2% | 180 | none | 85 | 6.8% | 3.1% | 0.45% | 0.09% |
| 50 ms | 0.5% | 200 | none | 78 | 1.6% | 0.81% | 0.12% | 0.13% |
| 50 ms | 1% | 160 | none | 80 | 2.3% | 1.1% | 0.17% | 0.06% |
| 50 ms | 2% | 356 | none | 105 | 7.2% | 3.0% | 0.40% | 1.1% |
| 100 ms | 1% | 358 | none | 84 | 4.5% | 1.4% | 0.19% | 0.43% |

The link held for 20 to 80 ms at a time for 1.25% of the time, nothing lost by it (the "Wi-Fi with
stalls" of latency-timing D, which gave a smallest buffer of 75 ms and 1.3% late at 33 ms with its
heavier jitter):

| round trip | loss | buffer for under 1 in 1000: WebSocket | datagrams | late at 33 ms: WebSocket | datagrams |
| --- | --- | --- | --- | --- | --- |
| 30 ms | none | 64 ms | 62 ms | 0.49% | 0.48% |
| 30 ms | 1% | 77 | 63 | 2.6% | 0.53% |
| 100 ms | none | 57 | 57 | 0.35% | 0.35% |
| 100 ms | 1% | 167 | 65 | 8.3% | 0.63% |

Row by row against the data-channel figures:

- **With nothing lost the two are the same**: 13 ms against 10 ms of buffer (the 3 ms are the
  residue of this machine's lateness, section 2), against 17 ms in the model.
- **The datagram columns reproduce the earlier figures.** The model's 33 ms at 1% and 2% and 50 ms
  at 5% are 27 to 35 ms and 42 ms here. The spike's "N = 8 loses no input at 2%, 0.0008% at 5%"
  is 0 never-arrived here in every row of independent loss, and its "5% in outages of 50 ms
  costs 1.2% of inputs at N = 8" is 1.0% to 1.6% never arrived here at 5% in outages (T3).
- **Under independent loss the WebSocket needs two to three times the buffer at 20 to 50 ms** to
  keep late commands under 1 in 1000 (48 to 86 ms against 27 to 28 ms at 0.5% to 1%), and no
  buffer does it from 5% on.
- **In outages the gap is smaller and the datagrams' redundancy runs out**: an outage longer than
  the 67 ms of history loses inputs for good at N = 8. Datagrams that carry everything
  unacknowledged need 77 to 105 ms of buffer where the WebSocket needs 160 to 360 ms.
- **A link that holds without losing is the same for both.**

## 5. Snapshots: how stale, and how often nothing new

T4 has every row and rate. "Stale by" is the age of the newest snapshot a client holds beyond the
path's delay, sampled every millisecond; with nothing lost it runs from 0 to one period. A gap is
counted from 105 ms, so that one snapshot lost at 20 a second (100 ms exactly) falls on one side.
The client keeps only the newest snapshot, which is the catch-up rule of section 6.

| round trip | loss | 60 a second, WebSocket: p95 / p99 / max (ms) | gaps over 100 ms a minute | 60 a second, datagrams: p95 / p99 / max | 30 a second, WebSocket: p95 / p99 / max | gaps a minute | 30 a second, datagrams: p95 / p99 / max | 20 a second, WebSocket: p99, gaps a minute | 20 a second, datagrams: p99, gaps a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 ms | 0 | 16 / 17 / 24 | 0 | 16 / 17 / 19 | 32 / 34 / 44 | 0 | 32 / 33 / 35 | 50, 0 | 50, 0 |
| 20 ms | 0.5% | 16 / 26 / 69 | 0 | 16 / 17 / 35 | 32 / 35 / 282 | 0 | 32 / 34 / 68 | 51, 2.2 | 50, 0 |
| 20 ms | 1% | 17 / 36 / 90 | 0 | 16 / 19 / 63 | 32 / 56 / 314 | 0 | 32 / 39 / 100 | 70, 5.3 | 61, 0 |
| 20 ms | 2% | 23 / 49 / 292 | 0 | 17 / 26 / 50 | 34 / 78 / 316 | 0.4 | 33 / 53 / 100 | 92, 6.9 | 78, 0 |
| 20 ms | 5% | 45 / 210 / 765 | 0.4 | 18 / 31 / 64 | 75 / 278 / 807 | 5.2 | 35 / 62 / 114 | 247, 17 | 93, 3.0 |
| 30 ms | 0.5% | 17 / 39 / 95 | 0 | 16 / 17 / 35 | 32 / 50 / 132 | 0 | 32 / 34 / 68 | 59, 1.9 | 50, 0 |
| 30 ms | 1% | 18 / 48 / 113 | 0 | 16 / 18 / 48 | 33 / 61 / 300 | 0 | 32 / 35 / 67 | 84, 4.1 | 57, 0 |
| 30 ms | 2% | 30 / 60 / 125 | 0.4 | 16 / 25 / 51 | 44 / 90 / 340 | 0.4 | 33 / 52 / 99 | 106, 7.8 | 73, 0.9 |
| 30 ms | 5% | 72 / 640 / 1770 | 2.3 | 17 / 30 / 66 | 78 / 216 / 344 | 2.7 | 35 / 61 / 134 | 244, 14 | 92, 1.4 |
| 50 ms | 0.5% | 17 / 49 / 100 | 0 | 16 / 17 / 48 | 32 / 53 / 126 | 1.4 | 32 / 34 / 68 | 57, 2.6 | 50, 0 |
| 50 ms | 1% | 23 / 70 / 162 | 0 | 16 / 18 / 34 | 34 / 96 / 409 | 6.9 | 32 / 38 / 81 | 96, 3.2 | 54, 0 |
| 50 ms | 2% | 42 / 78 / 150 | 0.9 | 16 / 26 / 50 | 54 / 108 / 383 | 11 | 32 / 53 / 100 | 128, 7.9 | 78, 0 |
| 50 ms | 5% | 84 / 172 / 409 | 8.4 | 18 / 30 / 52 | 98 / 147 / 410 | 29 | 34 / 61 / 101 | 322, 18 | 93, 0.9 |
| 100 ms | 0.5% | 26 / 122 / 267 | 2.2 | 16 / 17 / 51 | 33 / 102 / 200 | 1.1 | 32 / 34 / 79 | 110, 0.5 | 50, 0 |
| 100 ms | 1% | 70 / 135 / 235 | 1.8 | 16 / 19 / 35 | 58 / 144 / 300 | 2.4 | 32 / 39 / 68 | 114, 1.8 | 51, 0 |
| 100 ms | 2% | 102 / 142 / 315 | 6.1 | 16 / 25 / 50 | 74 / 150 / 281 | 1.8 | 32 / 53 / 67 | 177, 0 | 78, 0 |
| 30 ms | 1% of time in outages | 17 / 74 / 276 | 1.5 | 16 / 36 / 101 | 33 / 79 / 298 | 1.5 | 32 / 48 / 135 | 91, 1.9 | 61, 0.4 |

- **At 20 to 50 ms and up to 1% loss a WebSocket at 60 snapshots a second never left a client
  more than 100 ms without an update.** The median is untouched and the 95th percentile barely
  moves. The 99th goes from 17 ms to 26 to 70 ms: other players' motion hitches for two to four
  frames a few times a minute.
- **Over a WebSocket the lower rate is worse twice**: the snapshot is older to begin with, and the
  loss is found one longer message gap later. At 20 a second every loss is a gap of over 100 ms.
- **Datagrams at 30 a second are as fresh at the 99th percentile as a WebSocket at 60** up to 1%.
  That is the measure of what in-order delivery costs the snapshot stream: about a factor of two in
  rate.
- The few gaps-a-minute cells that fall as loss rises (100 ms, 20 a second) are single runs of a
  random process with a handful of events each.

## 6. What softens it

Measured, in T6 unless a row says otherwise.

| measure | what was measured | verdict |
| --- | --- | --- |
| `TCP_NODELAY` | off once, on everywhere else. With Nagle on and **no loss**: inputs delayed 18, 26 and 51 ms on average at 20, 50 and 100 ms round trip (about half a round trip, as each small message waits for the one before it to be acknowledged), 22%, 46% and 72% of commands late at a 33 ms buffer | never turn it off. `ws` turns Nagle off by default, and browsers do for their WebSockets |
| sending each input as it is made | 120 messages a second of 22 bytes, against 60 of 33 and 30 of 55. At 30 ms and 1% loss the buffer for 1 in 1000 is 48, 67 and 90 ms, late at 33 ms 1.2%, 1.9% and 2.8%. At 100 ms and 1%: 11%, 8.5% and 5.6% late, the other way round | a small gain at low latency for twice the packets. Coalescing to 30 a second is worse at low latency. Stay at 60 |
| two or three connections, the same inputs on each | a command counts when its first copy arrives. 30 ms, 1% loss, late at 33 ms: 1.7% on one, 0.03% on two, 0 on three; buffer for 1 in 1000: 62, 24 and 12 ms. 100 ms, 1%: 9.4%, 1.0%, 0.05%. **In outages: no change at all** (1.73%, 1.72%, 1.71% at 30 ms, 1% of time) | it hides independent loss almost completely and a dropped-out link not at all. Real connections between the same two machines share a path, so real loss is less independent than here: expect less than these rows. Twice the bytes. Worth keeping as the cheap stopgap if play-tests show stalls before the unreliable path exists |
| snapshots on two connections | 30 ms, 1% loss, stale by at the 99th percentile: 53 ms on one connection at 60 a second, 17 ms duplicated on two, 27 ms alternated (30 a second on each, half a period apart), 18 ms as datagrams. Outages: no gain | duplicating works as for inputs. Alternating costs no extra bytes and still halves the tail, because a stall on one connection leaves the other's half of the stream flowing |
| catch-up after a stall | not a separate run: T4 is a client that keeps only the newest snapshot, and T2 gives the burst it has to skip through (3 messages at the median, up to 39) | do it. A client that plays every snapshot of a burst in turn stays behind for as long as the stall was |
| TLS | `wss` against `ws` at 50 ms: every delay figure the same within the noise (late at 33 ms: 3.36% against 3.41% at 1% loss). An input packet is 110 bytes against 89, a snapshot packet 340 against 325 | no cost in recovery, as expected: a TLS record is just more bytes in the stream |
| BBR against CUBIC | the same up to 2% independent loss (late at 33 ms, 30 ms round trip: 1.72% against 1.75% at 1%). Better at 5% (9.8% against 13%; snapshots stale by 77 ms against 640 ms at the 99th percentile) and in outages (2% of time, 30 ms: 4.0% against 6.8%) | set it on the server. It does nothing for inputs, which the player's own system sends |
| the retransmission timer's floor, and linear timeouts | `net.ipv4.tcp_rto_min_us` at 50 ms and `net.ipv4.tcp_thin_linear_timeouts`, set inside the namespace: see the second run below | for a link that is already bad, and for the snapshots only |

The second run: the two settings of the table's last row and the four player-like links of section 8 were run again later with nothing else running on the machine. The floor of the retransmission timer at 50 ms removes most of the long stalls and nothing else: at a 30 ms round trip and 5% loss the longest input stall went from 808 ms to 296 ms, commands late and beyond rescue from 0.77% to 0.06%, and the snapshots' 99th percentile of staleness from 640 ms to 87 ms, while the share of late commands stayed where it was (12% against 13%). At 2% loss, where the timer hardly ever runs, nothing changed. Linear timeouts did less (551 ms, 0.57%, 100 ms). Both are a server's to set and so reach the snapshots only; in these cases both ends had them. They are for a link that is already bad.

Reasoned, not measured: a server cannot change how the *player's* system recovers a lost input
packet, so every server-side setting above helps the snapshot direction only. Lowering the snapshot
rate under loss, which helps a data channel that is short of bandwidth, would make a WebSocket's
stalls longer.

What it costs in bytes (T7): 60 inputs a second are 44 kbit/s up over a plain WebSocket (89 bytes
a packet with IPv4, TCP with timestamps and the 6-byte WebSocket header), against 99 kbit/s for the
data channel's 110-byte packets with N = 8. Snapshots at 60 a second are about 225 kbit/s down,
against 235. Retransmissions at 2% loss add 3%.

## 7. The upgrade paths that keep a central server

Both were opened on this machine, between the preinstalled headless Chromium (Playwright 1.63) and
a Node 22 server, over the machine's own interface or loopback: no network, no loss, a busy
machine. They show that the pieces exist and fit, not how they behave on a real path.

**A WebRTC data channel between the browser and the server** (`rtc-check.mjs`, with
`node-datachannel` 0.33, which wraps libdatachannel 0.24 and installs as a prebuilt binary). The
browser creates a channel with `ordered: false, maxRetransmits: 0` and an offer; the server answers
and offers its own UDP host candidate; no STUN and no TURN are configured. It opened in 157 ms and
carried 60 inputs of 110 bytes up and 60 snapshots of 394 bytes down for 30 s: 1800 of 1800 inputs
received, 1800 of 1801 snapshots (the last was sent as the page stopped counting), none out of
order, gaps between arrivals 16.6 ms at the median and 21 ms at the 99th percentile, a round trip
of 1.9 ms by ping. The offer and answer were carried by the test runner; a real server would carry
them over the WebSocket it already has. A server with a public address needs no relay: the browser
reaches the server's candidate directly and the server learns the browser's address from the first
packet. It needs one UDP port open on the VM, and it keeps what the earlier spike measured about
data channels (78 bytes of overhead a packet, congestion control that starves the channel past
about 5% loss at a 100 ms round trip). This works in every browser that has WebRTC, old Safari
included. `werift` (a WebRTC stack in TypeScript, no native code) was installed and not tried.

**WebTransport datagrams** (`wt-check.mjs`, with `@fails-components/webtransport` 1.6.12 and its
prebuilt HTTP/3 binding). Chromium opened a session to the Node server with a short-lived
certificate trusted by its hash, in 34 ms, and carried the same traffic for 30 s: 1800 of 1800
inputs, 1801 of 1801 snapshots, none out of order, the largest datagram the browser offers 1211
bytes. On the server side Node has no WebTransport of its own: its `node:quic` module is behind a
flag and at "early development" (search extract from the Node documentation), so today it means a
third-party package with a native binding, as here, or a proxy in front. On the browser side
(search extracts from caniuse, MDN and Apple's release notes, not checked in a browser): Chrome and
Edge since 97, Firefox since 114, Safari since 26.4, released on 24 March 2026, on macOS and iOS;
MDN lists it as Baseline 2026. One secondary source says the floor is the operating system's
version, not Safari's. The protocol is still an IETF draft. So every current browser has it, and a
player on an iPhone that has not been updated since March 2026 does not. The same UDP port
question applies, and it is the cleaner design of the two (one connection carries reliable streams
and datagrams, no signalling), but the younger.

The fallback for both is the WebSocket itself: where UDP is blocked (an extract of a 2016
measurement puts impaired UDP at about 5% of networks, mostly offices) the unreliable path does not
open and the game stays on the WebSocket.

## 8. What real networks look like, and which rows a player lives in

Read, not measured. Everything here is from search extracts (the pages themselves could not be
opened from this session), so treat each figure as an extract.

Round trip to Frankfurt:

| from | between the cities, on a backbone | at home, estimated |
| --- | --- | --- |
| Netherlands | 5.9 ms Amsterdam (one provider's probes between its own sites) | 10 to 25 ms |
| France | 7.6 ms Paris (the same source) | 12 to 30 ms |
| UK | 12.9 to 13.8 ms London (the same source) | 18 to 35 ms |
| Italy | about 13 ms Milan (AWS between its regions); 5.2 ms is the floor the distance sets | 18 to 40 ms, more from the south |
| Poland | 9.0 ms is the floor the distance sets for Warsaw; no measurement found | 20 to 40 ms |
| Scandinavia | 24.5 ms Stockholm (AWS between its regions); the floor is 12 ms | 25 to 45 ms |
| Spain | 35 to 36 ms (AWS between Frankfurt and its region in Aragon); the floor for Madrid is 14 ms | 35 to 55 ms |

The home column is this file's arithmetic, not a source: the backbone figure plus the last mile (a
2017 study with RIPE Atlas and SamKnows probes found about 16 ms for DSL and 8 ms for cable to the
first hops, stable through the day; fibre is lower) plus a few milliseconds of Wi-Fi.

Loss and jitter:

- Fixed broadband: the FCC's measurement programme says loss of "a few tenths of a percent" is
  common and sorts homes into under 0.4%, 0.4 to 1% and over 1% at peak time (US homes). Ofcom
  measured the same for the UK; its figures were not in the extracts.
- Wi-Fi: no source gave home loss percentiles. A vendor guide says 0.1 to 2% "under normal
  conditions" (a claim, not a measurement). The measurements found are about delay: a campus study
  (2016) put the Wi-Fi hop's 90th percentile at about 20 ms and its 99th at about 250 ms; a 2026
  study of 200 access points found waits of over 200 ms at the 99.99th percentile from contention;
  a games magazine's tests saw spikes on 2.4 GHz under load and none on an idle network. Wi-Fi
  resends at its own layer, so most of its trouble reaches TCP as a hold, not a loss (general
  knowledge, not from these sources).
- Mobile: 25 to 40 ms median round trip on 4G in good conditions (a 2020 test); 37 to 150 ms on 5G
  in a London study; 33 ms average jitter for UK mobile gaming in a 2025 report, the highest in
  Europe; one 2020 test found 10% loss on one London operator.

Which rows:

| player | the rows | over a WebSocket, 33 ms buffer |
| --- | --- | --- |
| wired, or Wi-Fi next to the router, in western or central Europe | 20 to 50 ms, 0 to 0.1% loss, jitter ±1 to ±3 ms | late commands 0 to 0.3%, all rescued; snapshots never frozen for 100 ms at 60 a second |
| ordinary home Wi-Fi | 20 to 50 ms, 0.1 to 0.5% loss, some holds | late 0.2% to 1.6%, all rescued. About half of it is the holds, which datagrams would suffer too |
| busy or distant Wi-Fi | 30 to 50 ms, 0.5 to 2% loss, outages and holds | late 2% to 7%, about 0.1% beyond rescue. Datagrams a third to a half as many late. This player notices |
| phone on mobile data | 60 to 100 ms, 1% loss, jitter ±15 ms | late 7% to 8% (datagrams 1.2%). The first player for whom the unreliable path is worth building |

Four links put together to look like these players, run through the same harness (chosen, not
measured on anyone's network; T3 and T4, "Links like a player's"): 

| link, as built | round trip | commands late at 33 ms: WebSocket | datagrams | WebSocket: late and beyond rescue | buffer for under 1 in 1000: WebSocket | datagrams | snapshots at 60, stale by at the 99th percentile: WebSocket | datagrams | gaps over 100 ms a minute: WebSocket | datagrams |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired: ±1 ms, 0.05% loss | 30 ms | 0.09% | 0 | 0 | 32 ms | 11 ms | 18 ms | 18 ms | 0 | 0 |
| wired | 50 ms | 0.10% | 0 | 0 | 34 | 11 | 18 | 18 | 0 | 0 |
| good Wi-Fi: ±3 ms, 0.1% loss, held 0.5% of the time | 30 ms | 0.40% | 0.18% | 0 | 59 | 49 | 20 | 20 | 0 | 0 |
| good Wi-Fi | 50 ms | 0.55% | 0.24% | 0 | 71 | 53 | 22 | 20 | 0 | 0 |
| busy Wi-Fi: ±8 ms, 0.5% loss, 0.5% of time in outages, held 2% | 30 ms | 2.9% | 1.1% | 0.12% | 200 | 71 | 65 | 40 | 1.8 | 0 |
| busy Wi-Fi | 50 ms | 4.1% | 1.3% | 0.11% | 190 | 73 | 89 | 45 | 3.1 | 0 |
| mobile: ±15 ms, 1% loss, held 2% | 60 ms | 6.6% | 1.2% | 0.02% | 130 | 65 | 97 | 41 | 9.8 | 0 |
| mobile | 80 ms | 8.4% | 1.2% | 0.04% | 156 | 68 | 124 | 40 | 19 | 0 |

On the wired and the good Wi-Fi link the WebSocket and the datagrams are close, and what there is
of late commands is rescued. On the busy Wi-Fi and the mobile link the WebSocket has three to six
times the late commands and the only frozen snapshots.

## 9. What was changed on this machine, and that it is gone

- **Nothing on the machine's own network.** No route, address, device, iptables or nft rule and no
  sysctl was added or changed there. After the last run: the interfaces are `lo`, `ifb0`, `ifb1` and
  `eth0` as before, the default route is as before, `net.ipv4.tcp_congestion_control` is `bbr`,
  `tcp_allowed_congestion_control` is `reno bbr`, `tcp_rto_min_us` is 200000 and
  `tcp_thin_linear_timeouts` is 0, all as found, the rule sets are empty as found, and no process
  of the experiment is running.
- **Inside each case's own network namespace** (made by `unshare -n`, gone when the case's
  processes exit): one TUN device `wsl0` with 10.77.0.1/24, MTU 1500. In the `rtomin` and `thin`
  cases also `net.ipv4.tcp_rto_min_us` or `net.ipv4.tcp_thin_linear_timeouts`, which are the
  namespace's own.
- **Congestion control** was asked for socket by socket through a preload shim (`tcpcc.c`), because
  a namespace may not make CUBIC its default while the machine does not list it as allowed, and
  that list was not touched.
- **Priority.** The cases' processes ran at `nice -15` and each forwarder under `chrt -f 10`.
- **One thing went wrong and was undone.** A first attempt ran a whole case under `chrt -f`. Four
  Node processes spun at full CPU for about two minutes and starved the rest of the machine,
  other work on it included, until they were stopped by process id. Only the single-threaded
  forwarder has real-time priority since.
- The upgrade-path checks listened on 127.0.0.1 (an HTTP port and UDP 4433) and on a UDP port of
  the machine's interface for the time they ran.
- Files: this folder, and the scratch folder (`node_modules`, the compiled shim, test
  certificates, raw records). Nothing else in the repository was modified.

## 10. What was not tested

- **A real network, and a real browser as the WebSocket client.** The path is a forwarder that
  rolls dice. Real loss comes with load and in runs, real jitter comes from queues, and a real
  path has a bottleneck with a queue of its own, which this one has not: nothing here shows what
  happens when someone else in the house starts a download.
- **The player's own TCP.** Both ends were Linux 6.18 with selective acknowledgements, RACK and
  tail loss probes. The inputs' recovery is done by the player's system: Windows, macOS, iOS and
  Android have their own timers and may recover a thin stream more slowly. The input rows are
  therefore "a Linux client"; the snapshot rows are what a Linux server will do.
- **A proxy or load balancer in front of the server**, which would split the TCP connection in two.
- **More than three connections on a path, and a room's worth of clients on one server.**
- **`werift`, Firefox, Safari, any phone**, and both upgrade paths under loss: the earlier spike
  measured data channels under loss between two browsers, not to this server library.
- **Real loss on parallel connections.** The duplicate-connection rows assume each connection
  loses packets on its own draws.
- **Home networks themselves.** Section 8 is reading, and thin where it matters most (loss on home
  Wi-Fi).
- **The machine's own lateness** was taken out by leaving out 15% to 43% of each run (section 2).
  A quiet machine would not need that.
- A row is one run of 3 to 10 minutes of a random process. Rare events (a stall over 250 ms at 1%
  loss, a gap at 0.1%) rest on a handful of occurrences: read them for the order of magnitude.

# The tables

Generated by `analyze.mjs`. Delays are in ms. "Each packet lost on its own" is the main set;
"loss in outages" loses everything for 20 to 80 ms at a time in both directions.

## T1. The path, checked

Each row is one case: what the forwarder was asked for, and what a ping ten times a second, the datagram streams and the TCP packets saw of it during the run. "The machine late": how much later a datagram arrived than the delay the forwarder gave it, which is this machine's own scheduling and nothing a network does. "Left out": the share of the run in which that, or the sender's own lateness in sending, was over 2 ms, which every table below leaves out, for the WebSocket and the datagrams alike.

### Each packet lost on its own

| round trip asked (ms) | jitter (ms) | loss asked | run (s) | ping round trip: least / median (ms) | pings with no answer | datagrams lost: up / down | TCP packets lost: up / down | outages or holds | the machine late: median / p99 / worst (ms) | left out: up / down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | none | 0 | 180 | 20 / 21 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 3.7 / 68 | 23% / 24% |
| 20 | none | 0.1% | 600 | 20 / 21 | 0.29% | 0.11% / 0.079% | 0.10% / 0.095% |  | 0.3 / 4.8 / 169 | 28% / 27% |
| 20 | none | 0.5% | 360 | 20 / 21 | 0.79% | 0.45% / 0.39% | 0.52% / 0.53% |  | 0.3 / 4.0 / 109 | 23% / 24% |
| 20 | none | 1% | 180 | 20 / 21 | 1.36% | 0.96% / 1.03% | 1.07% / 0.94% |  | 0.3 / 3.5 / 24 | 22% / 23% |
| 20 | none | 2% | 180 | 20 / 21 | 3.75% | 1.94% / 2.13% | 1.95% / 2.15% |  | 0.3 / 3.8 / 23 | 21% / 21% |
| 20 | none | 5% | 180 | 20 / 21 | 9.09% | 4.94% / 5.14% | 4.82% / 5.17% |  | 0.3 / 3.5 / 70 | 20% / 20% |
| 30 | none | 0 | 180 | 30 / 31 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 4.1 / 27 | 28% / 28% |
| 30 | none | 0.1% | 600 | 30 / 31 | 0.17% | 0.090% / 0.11% | 0.090% / 0.10% |  | 0.3 / 5.4 / 249 | 30% / 30% |
| 30 | none | 0.5% | 360 | 30 / 31 | 0.65% | 0.53% / 0.44% | 0.52% / 0.56% |  | 0.3 / 4.3 / 54 | 29% / 29% |
| 30 | none | 1% | 180 | 30 / 31 | 2.44% | 1.13% / 1.10% | 0.91% / 1.00% |  | 0.3 / 3.9 / 61 | 26% / 25% |
| 30 | none | 2% | 180 | 30 / 31 | 3.41% | 2.22% / 1.81% | 2.01% / 1.99% |  | 0.3 / 3.8 / 18 | 22% / 21% |
| 30 | none | 5% | 180 | 30 / 31 | 9.77% | 5.03% / 4.73% | 5.12% / 4.95% |  | 0.3 / 3.8 / 72 | 24% / 25% |
| 50 | none | 0 | 180 | 50 / 51 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 3.8 / 61 | 26% / 27% |
| 50 | none | 0.1% | 600 | 50 / 51 | 0.17% | 0.088% / 0.10% | 0.10% / 0.095% |  | 0.3 / 6.8 / 214 | 34% / 32% |
| 50 | none | 0.5% | 360 | 50 / 51 | 0.81% | 0.50% / 0.47% | 0.49% / 0.45% |  | 0.3 / 5.7 / 231 | 29% / 29% |
| 50 | none | 1% | 180 | 50 / 51 | 1.70% | 1.00% / 1.03% | 0.97% / 1.03% |  | 0.3 / 4.0 / 58 | 27% / 26% |
| 50 | none | 2% | 180 | 50 / 51 | 4.26% | 2.01% / 2.12% | 1.94% / 2.00% |  | 0.3 / 3.9 / 35 | 27% / 27% |
| 50 | none | 5% | 180 | 50 / 51 | 9.03% | 4.62% / 4.95% | 5.11% / 5.31% |  | 0.3 / 3.9 / 53 | 23% / 22% |
| 100 | none | 0 | 180 | 100 / 101 | 0 | 0 / 0 | 0 / 0 |  | 0.4 / 4.6 / 57 | 35% / 35% |
| 100 | none | 0.1% | 600 | 100 / 101 | 0.17% | 0.086% / 0.10% | 0.10% / 0.10% |  | 0.3 / 7.0 / 118 | 33% / 33% |
| 100 | none | 0.5% | 360 | 100 / 101 | 0.98% | 0.52% / 0.52% | 0.52% / 0.51% |  | 0.4 / 7.4 / 136 | 37% / 37% |
| 100 | none | 1% | 180 | 100 / 101 | 1.70% | 0.91% / 1.05% | 1.00% / 0.99% |  | 0.4 / 10 / 115 | 42% / 43% |
| 100 | none | 2% | 180 | 100 / 101 | 3.64% | 2.05% / 1.97% | 1.97% / 1.88% |  | 0.4 / 9.9 / 113 | 43% / 44% |
| 100 | none | 5% | 180 | 100 / 101 | 8.75% | 4.93% / 5.09% | 4.87% / 5.05% |  | 0.4 / 10 / 93 | 35% / 36% |
| 150 | none | 0 | 180 | 150 / 151 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 9.7 / 256 | 40% / 40% |
| 150 | none | 0.1% | 600 | 150 / 151 | 0.17% | 0.11% / 0.090% | 0.085% / 0.10% |  | 0.3 / 11 / 176 | 41% / 40% |
| 150 | none | 0.5% | 360 | 150 / 151 | 1.07% | 0.56% / 0.46% | 0.47% / 0.48% |  | 0.3 / 6.1 / 123 | 27% / 27% |
| 150 | none | 1% | 180 | 150 / 151 | 2.44% | 1.06% / 0.87% | 0.97% / 0.98% |  | 0.3 / 4.5 / 96 | 25% / 25% |
| 150 | none | 2% | 180 | 150 / 151 | 3.75% | 2.15% / 1.91% | 1.92% / 2.05% |  | 0.2 / 5.2 / 91 | 23% / 22% |
| 150 | none | 5% | 180 | 150 / 151 | 10% | 5.40% / 4.75% | 5.00% / 4.92% |  | 0.3 / 5.4 / 133 | 18% / 19% |

### Loss in outages of 20 to 80 ms, both directions at once

| round trip asked (ms) | jitter (ms) | loss asked | run (s) | ping round trip: least / median (ms) | pings with no answer | datagrams lost: up / down | TCP packets lost: up / down | outages or holds | the machine late: median / p99 / worst (ms) | left out: up / down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | none | 0.1% in outages | 600 | 20 / 21 | 0.15% | 0.13% / 0.12% | 0.13% / 0.10% | 16 | 0.4 / 31 / 171 | 46% / 46% |
| 20 | none | 0.5% in outages | 360 | 20 / 21 | 0.59% | 0.40% / 0.35% | 0.35% / 0.30% | 33 | 0.3 / 9.6 / 168 | 38% / 36% |
| 20 | none | 1% in outages | 360 | 20 / 21 | 1.63% | 1.15% / 0.99% | 0.90% / 0.80% | 87 | 0.3 / 12 / 189 | 43% / 42% |
| 20 | none | 2% in outages | 180 | 20 / 21 | 3.64% | 2.62% / 2.26% | 1.97% / 1.74% | 101 | 0.3 / 9.4 / 105 | 35% / 33% |
| 20 | none | 5% in outages | 180 | 20 / 21 | 7.22% | 5.61% / 4.98% | 3.85% / 3.55% | 200 | 0.5 / 15 / 217 | 50% / 49% |
| 30 | none | 0.1% in outages | 600 | 30 / 31 | 0.12% | 0.067% / 0.069% | 0.065% / 0.047% | 8 | 0.5 / 36 / 212 | 52% / 52% |
| 30 | none | 0.5% in outages | 360 | 30 / 31 | 0.67% | 0.58% / 0.50% | 0.54% / 0.42% | 39 | 0.5 / 43 / 182 | 54% / 54% |
| 30 | none | 1% in outages | 360 | 30 / 31 | 1.15% | 0.92% / 0.83% | 0.82% / 0.76% | 66 | 0.5 / 46 / 299 | 54% / 54% |
| 30 | none | 2% in outages | 180 | 30 / 31 | 3.18% | 2.29% / 2.09% | 1.94% / 1.65% | 80 | 0.4 / 21 / 192 | 47% / 47% |
| 30 | none | 5% in outages | 180 | 30 / 31 | 6.59% | 4.89% / 4.47% | 3.82% / 3.64% | 180 | 0.5 / 17 / 133 | 55% / 56% |
| 50 | none | 0.1% in outages | 600 | 50 / 51 | 0.13% | 0.11% / 0.093% | 0.11% / 0.087% | 14 | 0.4 / 33 / 213 | 49% / 48% |
| 50 | none | 0.5% in outages | 360 | 50 / 51 | 0.79% | 0.51% / 0.49% | 0.48% / 0.46% | 39 | 0.5 / 45 / 196 | 55% / 54% |
| 50 | none | 1% in outages | 360 | 50 / 51 | 1.43% | 0.86% / 0.78% | 0.82% / 0.75% | 65 | 0.4 / 43 / 192 | 50% / 48% |
| 50 | none | 2% in outages | 180 | 50 / 52 | 2.90% | 1.85% / 1.81% | 1.76% / 1.68% | 68 | 0.5 / 61 / 212 | 58% / 58% |
| 50 | none | 5% in outages | 180 | 50 / 52 | 7.50% | 5.00% / 4.45% | 4.31% / 3.81% | 183 | 0.5 / 62 / 153 | 58% / 58% |
| 100 | none | 0.1% in outages | 600 | 100 / 101 | 0.34% | 0.16% / 0.17% | 0.16% / 0.16% | 19 | 0.6 / 52 / 197 | 60% / 60% |
| 100 | none | 0.5% in outages | 360 | 100 / 101 | 0.98% | 0.47% / 0.48% | 0.49% / 0.46% | 34 | 0.5 / 48 / 234 | 51% / 51% |
| 100 | none | 1% in outages | 360 | 100 / 101 | 1.77% | 0.99% / 1.00% | 0.98% / 0.98% | 76 | 0.5 / 48 / 205 | 51% / 50% |
| 100 | none | 2% in outages | 180 | 100 / 101 | 3.81% | 2.02% / 2.08% | 2.00% / 1.98% | 78 | 0.4 / 15 / 171 | 37% / 38% |
| 100 | none | 5% in outages | 180 | 100 / 101 | 10% | 5.62% / 5.22% | 5.30% / 5.17% | 195 | 0.3 / 18 / 252 | 33% / 34% |
| 150 | none | 0.1% in outages | 600 | 150 / 151 | 0.22% | 0.11% / 0.10% | 0.11% / 0.11% | 14 | 0.5 / 46 / 196 | 56% / 56% |
| 150 | none | 0.5% in outages | 360 | 150 / 151 | 1.12% | 0.59% / 0.58% | 0.58% / 0.59% | 41 | 0.3 / 28 / 176 | 50% / 50% |
| 150 | none | 1% in outages | 360 | 150 / 151 | 1.83% | 0.92% / 0.86% | 0.90% / 0.87% | 63 | 0.4 / 45 / 179 | 58% / 57% |
| 150 | none | 2% in outages | 180 | 150 / 151 | 3.58% | 1.74% / 1.77% | 1.79% / 1.86% | 70 | 0.3 / 10 / 146 | 35% / 34% |
| 150 | none | 5% in outages | 180 | 150 / 152 | 8.64% | 4.37% / 4.34% | 4.21% / 4.24% | 165 | 0.8 / 40 / 155 | 61% / 61% |

### Jitter

| round trip asked (ms) | jitter (ms) | loss asked | run (s) | ping round trip: least / median (ms) | pings with no answer | datagrams lost: up / down | TCP packets lost: up / down | outages or holds | the machine late: median / p99 / worst (ms) | left out: up / down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 180 | 17 / 23 | 0 | 0 / 0 | 0 / 0 |  | 0.5 / 69 / 249 | 57% / 57% |
| 20 | ±2, in order | 1% | 180 | 17 / 23 | 1.99% | 1.02% / 1.10% | 1.05% / 1.00% |  | 0.7 / 55 / 222 | 62% / 63% |
| 20 | ±2, overtaking | 0 | 180 | 17 / 22 | 0 | 0 / 0 | 0 / 0 |  | 0.4 / 56 / 248 | 53% / 53% |
| 20 | ±2, overtaking | 1% | 180 | 17 / 25 | 1.70% | 0.93% / 0.99% | 1.04% / 1.01% |  | 1.7 / 127 / 332 | 74% / 74% |
| 20 | ±10, in order | 0 | 180 | 9.5 / 33 | 0 | 0 / 0 | 0 / 0 |  | 1.0 / 134 / 318 | 67% / 69% |
| 20 | ±10, in order | 1% | 180 | 12 / 33 | 2.27% | 0.97% / 1.05% | 0.95% / 1.05% |  | 1.0 / 115 / 280 | 67% / 67% |
| 20 | ±10, overtaking | 0 | 180 | 1.3 / 26 | 0 | 0 / 0 | 0 / 0 |  | 0.9 / 131 / 386 | 66% / 66% |
| 20 | ±10, overtaking | 1% | 180 | 1.0 / 25 | 1.48% | 1.05% / 0.99% | 0.88% / 0.98% |  | 0.7 / 266 / 789 | 66% / 66% |
| 50 | ±2, in order | 0 | 180 | 47 / 53 | 0 | 0 / 0 | 0 / 0 |  | 0.6 / 26 / 190 | 63% / 63% |
| 50 | ±2, in order | 1% | 180 | 47 / 53 | 2.33% | 1.02% / 1.11% | 1.01% / 0.95% |  | 0.6 / 49 / 376 | 67% / 68% |
| 50 | ±2, overtaking | 0 | 180 | 47 / 52 | 0 | 0 / 0 | 0 / 0 |  | 0.5 / 31 / 303 | 64% / 64% |
| 50 | ±2, overtaking | 1% | 180 | 47 / 53 | 1.53% | 0.86% / 0.87% | 0.91% / 0.95% |  | 0.8 / 54 / 314 | 62% / 63% |
| 50 | ±10, in order | 0 | 180 | 41 / 63 | 0 | 0 / 0 | 0 / 0 |  | 0.7 / 50 / 375 | 61% / 62% |
| 50 | ±10, in order | 1% | 180 | 41 / 63 | 1.93% | 1.05% / 0.98% | 0.99% / 0.94% |  | 0.8 / 58 / 409 | 67% / 66% |
| 50 | ±10, overtaking | 0 | 180 | 32 / 55 | 0 | 0 / 0 | 0 / 0 |  | 0.6 / 53 / 252 | 60% / 60% |
| 50 | ±10, overtaking | 1% | 180 | 31 / 57 | 2.22% | 1.16% / 0.87% | 1.04% / 0.99% |  | 1.1 / 72 / 307 | 66% / 67% |
| 100 | ±2, in order | 0 | 180 | 97 / 105 | 0 | 0 / 0 | 0 / 0 |  | 1.2 / 69 / 231 | 69% / 70% |
| 100 | ±2, in order | 1% | 180 | 97 / 104 | 1.48% | 0.87% / 1.09% | 0.92% / 0.92% |  | 1.1 / 65 / 315 | 67% / 67% |
| 100 | ±2, overtaking | 0 | 180 | 97 / 104 | 0 | 0 / 0 | 0 / 0 |  | 0.8 / 58 / 332 | 64% / 65% |
| 100 | ±2, overtaking | 1% | 180 | 97 / 103 | 2.44% | 1.00% / 0.96% | 1.08% / 1.06% |  | 0.5 / 69 / 309 | 57% / 56% |
| 100 | ±10, in order | 0 | 180 | 94 / 112 | -0.057% | 0 / 0 | 0 / 0 |  | 0.4 / 73 / 367 | 48% / 48% |
| 100 | ±10, in order | 1% | 180 | 90 / 110 | 2.61% | 1.04% / 1.16% | 1.00% / 1.12% |  | 0.3 / 88 / 330 | 36% / 36% |
| 100 | ±10, overtaking | 0 | 180 | 81 / 104 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 77 / 439 | 44% / 43% |
| 100 | ±10, overtaking | 1% | 180 | 82 / 103 | 2.27% | 1.07% / 0.87% | 1.00% / 1.05% |  | 0.2 / 102 / 288 | 34% / 33% |
| 100 | ±30, in order | 0 | 180 | 88 / 138 | 0 | 0 / 0 | 0 / 0 |  | 0.3 / 111 / 296 | 37% / 36% |
| 100 | ±30, in order | 1% | 180 | 88 / 138 | 2.16% | 0.98% / 0.92% | 0.96% / 1.09% |  | 0.3 / 107 / 249 | 38% / 38% |
| 100 | ±30, overtaking | 0 | 180 | 42 / 105 | 0 | 0 / 0 | 0 / 0 |  | 0.2 / 113 / 601 | 34% / 34% |
| 100 | ±30, overtaking | 1% | 180 | 42 / 101 | 1.88% | 1.03% / 0.95% | 1.06% / 0.97% |  | 0.2 / 9.0 / 104 | 28% / 28% |

### The link held for 20 to 80 ms at a time, nothing lost by it

| round trip asked (ms) | jitter (ms) | loss asked | run (s) | ping round trip: least / median (ms) | pings with no answer | datagrams lost: up / down | TCP packets lost: up / down | outages or holds | the machine late: median / p99 / worst (ms) | left out: up / down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | none | 1.25% of time held | 360 | 30 / 31 | 0 | 0 / 0 | 0 / 0 | 79 | 0.3 / 7.3 / 96 | 27% / 27% |
| 30 | none | 1% + 1.25% of time held | 360 | 30 / 31 | 2.30% | 1.08% / 0.93% | 1.05% / 1.06% | 86 | 0.3 / 12 / 152 | 40% / 40% |
| 100 | none | 1.25% of time held | 360 | 100 / 101 | 0 | 0 / 0 | 0 / 0 | 80 | 0.3 / 12 / 205 | 34% / 35% |
| 100 | none | 1% + 1.25% of time held | 360 | 100 / 101 | 1.83% | 1.03% / 0.93% | 1.00% / 0.97% | 87 | 0.3 / 11 / 153 | 44% / 44% |

### Links put together to look like a player’s

| link | round trip asked (ms) | jitter (ms) | loss asked | run (s) | ping round trip: least / median (ms) | pings with no answer | datagrams lost: up / down | TCP packets lost: up / down | outages or holds | the machine late: median / p99 / worst (ms) | left out: up / down |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 600 | 28 / 31 | 0.084% | 0.040% / 0.062% | 0.056% / 0.062% |  | 0.2 / 6.4 / 110 | 19% / 18% |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 600 | 25 / 32 | 0.13% | 0.10% / 0.10% | 0.11% / 0.12% | 52 | 0.2 / 7.3 / 117 | 15% / 15% |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 600 | 18 / 37 | 1.38% | 0.92% / 0.84% | 0.84% / 0.82% | 50 | 0.2 / 7.1 / 123 | 21% / 21% |
| wired | 50 | ±1, in order | 0.05% | 600 | 48 / 51 | 0.18% | 0.045% / 0.048% | 0.039% / 0.059% |  | 0.2 / 8.5 / 113 | 22% / 23% |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 600 | 45 / 52 | 0.20% | 0.10% / 0.088% | 0.10% / 0.092% | 57 | 0.2 / 7.7 / 90 | 20% / 20% |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 600 | 41 / 58 | 1.90% | 1.04% / 1.03% | 1.00% / 0.99% | 70 | 0.2 / 7.5 / 121 | 21% / 21% |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 360 | 45 / 74 | 1.94% | 0.96% / 1.03% | 0.99% / 1.03% | 164 | 0.2 / 6.9 / 117 | 19% / 19% |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 360 | 68 / 97 | 2.36% | 1.05% / 0.87% | 0.96% / 1.07% | 152 | 0.2 / 7.2 / 120 | 21% / 20% |

## T2. Delivery delay over a WebSocket

### Each packet lost on its own: inputs, client to server, 60 messages a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 0.3 | 0.3 | 0.7 | 1.3 | 2.6 | 5.6 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | 0.1% | 0.4 | 0.2 | 0.9 | 1.6 | 21 | 54 | 2.6 | 0.3 | 0 | 0 | 0 | 38 / 54 / 54 | 3 / 4 |
| 20 | 0.5% | 0.7 | 0.2 | 1.0 | 20 | 39 | 75 | 18 | 1.8 | 0 | 0 | 0 | 37 / 54 / 75 | 3 / 4 |
| 20 | 1% | 1.3 | 0.3 | 2.4 | 37 | 55 | 273 | 37 | 5.5 | 0.1 | 0.1 | 0.1 | 37 / 55 / 273 | 3 / 4 |
| 20 | 2% | 1.9 | 0.3 | 5.6 | 38 | 58 | 93 | 65 | 11 | 0 | 0 | 0 | 37 / 56 / 93 | 3 / 5 |
| 20 | 5% | 7.9 | 0.3 | 37 | 144 | 587 | 755 | 157 | 38 | 4.1 | 3.1 | 3.0 | 38 / 75 / 755 | 3 / 9 |
| 30 | 0 | 0.4 | 0.3 | 0.8 | 1.4 | 2.7 | 5.0 | 0 | 0 | 0 | 0 | 0 |  |  |
| 30 | 0.1% | 0.5 | 0.3 | 0.9 | 1.8 | 47 | 66 | 3.5 | 0.5 | 0 | 0 | 0 | 48 / 65 / 66 | 3 / 4 |
| 30 | 0.5% | 1.1 | 0.3 | 1.4 | 30 | 49 | 78 | 21 | 2.8 | 0 | 0 | 0 | 47 / 64 / 78 | 3 / 4 |
| 30 | 1% | 1.8 | 0.3 | 12 | 46 | 64 | 97 | 37 | 4.8 | 0 | 0 | 0 | 47 / 64 / 97 | 3 / 4 |
| 30 | 2% | 3.5 | 0.3 | 24 | 48 | 94 | 349 | 79 | 15 | 0.3 | 0.1 | 0.1 | 47 / 66 / 349 | 3 / 5 |
| 30 | 5% | 12 | 0.4 | 49 | 133 | 339 | 808 | 189 | 77 | 6.3 | 3.5 | 2.9 | 48 / 95 / 808 | 3 / 18 |
| 50 | 0 | 0.4 | 0.3 | 1.0 | 1.5 | 2.8 | 6.1 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | 0.1% | 0.6 | 0.3 | 1.0 | 2.1 | 66 | 85 | 4.4 | 4.0 | 0 | 0 | 0 | 67 / 78 / 85 | 3 / 6 |
| 50 | 0.5% | 1.4 | 0.3 | 1.3 | 50 | 69 | 135 | 23 | 18 | 0.2 | 0 | 0 | 67 / 84 / 135 | 3 / 7 |
| 50 | 1% | 2.6 | 0.3 | 17 | 67 | 83 | 135 | 47 | 36 | 0.2 | 0 | 0 | 67 / 84 / 135 | 3 / 6 |
| 50 | 2% | 5.0 | 0.3 | 35 | 68 | 118 | 159 | 98 | 71 | 2.6 | 0.3 | 0 | 67 / 85 / 159 | 3 / 8 |
| 50 | 5% | 16 | 0.8 | 69 | 133 | 359 | 425 | 269 | 157 | 23 | 5.9 | 1.5 | 60 / 112 / 425 | 3 / 14 |
| 100 | 0 | 0.4 | 0.3 | 1.0 | 1.8 | 4.0 | 6.8 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | 0.1% | 1.0 | 0.2 | 1.0 | 15 | 130 | 136 | 5.1 | 4.8 | 4.1 | 0 | 0 | 131 / 135 / 136 | 6 / 9 |
| 100 | 0.5% | 3.9 | 0.3 | 17 | 113 | 134 | 150 | 32 | 25 | 20 | 0.09 | 0 | 117 / 135 / 150 | 4 / 9 |
| 100 | 1% | 7.8 | 0.4 | 64 | 131 | 201 | 255 | 70 | 55 | 40 | 2.2 | 0.8 | 113 / 136 / 255 | 3 / 16 |
| 100 | 2% | 15 | 0.7 | 99 | 134 | 224 | 371 | 169 | 107 | 70 | 7.0 | 1.2 | 60 / 140 / 371 | 3 / 12 |
| 100 | 5% | 37 | 17 | 136 | 206 | 386 | 767 | 370 | 249 | 124 | 49 | 4.5 | 52 / 180 / 767 | 3 / 20 |
| 150 | 0 | 0.4 | 0.3 | 1.1 | 1.7 | 3.5 | 5.2 | 0 | 0 | 0 | 0 | 0 |  |  |
| 150 | 0.1% | 1.4 | 0.3 | 1.1 | 18 | 180 | 204 | 6.1 | 4.3 | 4.0 | 3.1 | 0 | 159 / 199 / 204 | 4 / 12 |
| 150 | 0.5% | 6.8 | 0.3 | 34 | 165 | 198 | 229 | 53 | 25 | 21 | 19 | 0 | 42 / 199 / 229 | 3 / 14 |
| 150 | 1% | 14 | 0.3 | 111 | 183 | 201 | 318 | 117 | 51 | 40 | 36 | 0.3 | 41 / 198 / 318 | 3 / 13 |
| 150 | 2% | 29 | 3.1 | 160 | 202 | 317 | 419 | 290 | 134 | 68 | 60 | 4.0 | 43 / 201 / 419 | 3 / 20 |
| 150 | 5% | 65 | 35 | 219 | 338 | 567 | 808 | 425 | 294 | 154 | 85 | 28 | 67 / 253 / 808 | 4 / 24 |

### Each packet lost on its own: snapshots, server to client, 60 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 0.3 | 0.2 | 0.7 | 1.2 | 2.2 | 4.0 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | 0.1% | 0.4 | 0.2 | 0.8 | 1.5 | 28 | 39 | 3.2 | 0 | 0 | 0 | 0 | 37 / 39 / 39 | 3 / 3 |
| 20 | 0.5% | 0.7 | 0.2 | 0.9 | 20 | 38 | 56 | 18 | 0.4 | 0 | 0 | 0 | 37 / 39 / 56 | 3 / 3 |
| 20 | 1% | 1.0 | 0.3 | 1.1 | 21 | 41 | 74 | 26 | 1.3 | 0 | 0 | 0 | 37 / 74 / 74 | 3 / 4 |
| 20 | 2% | 2.3 | 0.3 | 11 | 38 | 211 | 277 | 69 | 2.1 | 1.3 | 0.9 | 0.9 | 37 / 43 / 277 | 3 / 4 |
| 20 | 5% | 9.4 | 0.3 | 37 | 221 | 678 | 755 | 152 | 19 | 3.9 | 4.3 | 4.7 | 37 / 71 / 755 | 3 / 4 |
| 30 | 0 | 0.3 | 0.3 | 0.7 | 1.2 | 2.3 | 4.4 | 0 | 0 | 0 | 0 | 0 |  |  |
| 30 | 0.1% | 0.4 | 0.2 | 0.8 | 1.5 | 31 | 49 | 3.3 | 0 | 0 | 0 | 0 | 47 / 48 / 49 | 3 / 3 |
| 30 | 0.5% | 1.2 | 0.3 | 1.2 | 30 | 48 | 78 | 24 | 1.7 | 0 | 0 | 0 | 47 / 57 / 78 | 3 / 4 |
| 30 | 1% | 1.6 | 0.3 | 11 | 45 | 49 | 97 | 38 | 1.8 | 0 | 0 | 0 | 47 / 48 / 97 | 3 / 3 |
| 30 | 2% | 3.4 | 0.3 | 23 | 48 | 66 | 109 | 80 | 14 | 0.4 | 0 | 0 | 47 / 64 / 109 | 3 / 4 |
| 30 | 5% | 28 | 0.4 | 62 | 799 | 1686 | 1753 | 194 | 61 | 8.1 | 6.3 | 5.9 | 47 / 95 / 1753 | 3 / 9 |
| 50 | 0 | 0.3 | 0.2 | 0.9 | 1.3 | 2.0 | 3.2 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | 0.1% | 0.5 | 0.2 | 0.9 | 1.7 | 64 | 68 | 4.2 | 4.0 | 0 | 0 | 0 | 66 / 68 / 68 | 4 / 5 |
| 50 | 0.5% | 1.3 | 0.2 | 1.2 | 50 | 68 | 84 | 21 | 18 | 0 | 0 | 0 | 67 / 69 / 84 | 3 / 5 |
| 50 | 1% | 2.5 | 0.3 | 16 | 66 | 84 | 151 | 46 | 38 | 0.9 | 0.5 | 0 | 67 / 70 / 151 | 3 / 6 |
| 50 | 2% | 4.5 | 0.2 | 34 | 68 | 118 | 135 | 89 | 62 | 2.3 | 0 | 0 | 67 / 85 / 135 | 3 / 8 |
| 50 | 5% | 18 | 1.0 | 76 | 153 | 359 | 420 | 272 | 163 | 24 | 4.8 | 1.8 | 60 / 112 / 420 | 3 / 10 |
| 100 | 0 | 0.4 | 0.3 | 0.9 | 1.4 | 3.0 | 5.9 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | 0.1% | 0.9 | 0.2 | 1.0 | 5.2 | 117 | 135 | 5.6 | 4.2 | 3.5 | 0 | 0 | 117 / 134 / 135 | 4 / 9 |
| 100 | 0.5% | 4.1 | 0.3 | 17 | 116 | 136 | 250 | 35 | 30 | 24 | 0.5 | 0 | 118 / 135 / 250 | 4 / 12 |
| 100 | 1% | 7.8 | 0.3 | 60 | 130 | 147 | 219 | 77 | 52 | 39 | 1.2 | 0 | 99 / 135 / 219 | 3 / 9 |
| 100 | 2% | 15 | 0.6 | 101 | 134 | 235 | 319 | 146 | 108 | 73 | 6.1 | 0.6 | 85 / 138 / 319 | 3 / 12 |
| 100 | 5% | 71 | 34 | 250 | 869 | 1001 | 1056 | 315 | 239 | 151 | 64 | 17 | 62 / 205 / 1056 | 3 / 14 |
| 150 | 0 | 0.3 | 0.2 | 0.9 | 1.4 | 2.4 | 4.5 | 0 | 0 | 0 | 0 | 0 |  |  |
| 150 | 0.1% | 1.3 | 0.2 | 0.9 | 12 | 182 | 203 | 5.7 | 4.2 | 3.9 | 3.5 | 0 | 178 / 199 / 203 | 4 / 12 |
| 150 | 0.5% | 9.2 | 0.3 | 63 | 176 | 252 | 419 | 70 | 33 | 26 | 22 | 0.5 | 43 / 199 / 419 | 3 / 16 |
| 150 | 1% | 13 | 0.3 | 102 | 182 | 220 | 292 | 90 | 45 | 38 | 35 | 0.9 | 44 / 199 / 292 | 3 / 13 |
| 150 | 2% | 32 | 8.8 | 166 | 226 | 370 | 472 | 302 | 133 | 71 | 65 | 5.7 | 42 / 200 / 472 | 3 / 21 |
| 150 | 5% | 184 | 104 | 676 | 976 | 1163 | 1264 | 248 | 193 | 122 | 102 | 60 | 60 / 293 / 1264 | 3 / 19 |

### Each packet lost on its own: snapshots, server to client, 30 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 0.3 | 0.3 | 0.7 | 1.2 | 2.4 | 4.8 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | 0.1% | 0.4 | 0.2 | 0.8 | 1.6 | 48 | 57 | 1.8 | 1.5 | 0 | 0 | 0 | 54 / 57 / 57 | 1 / 2 |
| 20 | 0.5% | 0.9 | 0.2 | 0.9 | 20 | 139 | 251 | 7.1 | 6.6 | 0.4 | 0.4 | 0.2 | 54 / 250 / 251 | 2 / 2 |
| 20 | 1% | 1.4 | 0.3 | 1.1 | 53 | 104 | 249 | 18 | 16 | 0.4 | 0.4 | 0 | 54 / 59 / 249 | 2 / 2 |
| 20 | 2% | 2.9 | 0.3 | 8.2 | 55 | 251 | 284 | 27 | 23 | 1.3 | 1.3 | 1.3 | 54 / 56 / 284 | 2 / 2 |
| 20 | 5% | 13 | 0.3 | 54 | 259 | 725 | 773 | 87 | 75 | 7.7 | 6.9 | 5.6 | 54 / 255 / 773 | 2 / 7 |
| 30 | 0 | 0.3 | 0.3 | 0.7 | 1.3 | 3.0 | 5.6 | 0 | 0 | 0 | 0 | 0 |  |  |
| 30 | 0.1% | 0.5 | 0.2 | 0.8 | 1.6 | 63 | 123 | 2.6 | 1.9 | 0.1 | 0 | 0 | 64 / 123 / 123 | 2 / 2 |
| 30 | 0.5% | 1.0 | 0.3 | 1.0 | 30 | 65 | 98 | 13 | 6.7 | 0 | 0 | 0 | 54 / 65 / 98 | 1 / 2 |
| 30 | 1% | 1.6 | 0.3 | 1.1 | 31 | 66 | 303 | 21 | 14 | 0.5 | 0.5 | 0.5 | 63 / 66 / 303 | 2 / 2 |
| 30 | 2% | 3.9 | 0.3 | 29 | 65 | 274 | 308 | 45 | 32 | 1.3 | 1.3 | 1.3 | 63 / 68 / 308 | 2 / 3 |
| 30 | 5% | 10 | 0.3 | 64 | 200 | 303 | 312 | 93 | 68 | 6.8 | 5.4 | 4.5 | 64 / 200 / 312 | 2 / 6 |
| 50 | 0 | 0.4 | 0.3 | 0.9 | 1.4 | 2.3 | 3.9 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | 0.1% | 0.5 | 0.3 | 0.9 | 1.7 | 51 | 87 | 1.8 | 1.8 | 0 | 0 | 0 | 83 / 87 / 87 | 2 / 3 |
| 50 | 0.5% | 1.3 | 0.3 | 1.2 | 50 | 85 | 134 | 10 | 9.9 | 0.2 | 0 | 0 | 83 / 85 / 134 | 2 / 3 |
| 50 | 1% | 3.2 | 0.3 | 16 | 83 | 260 | 360 | 25 | 23 | 1.8 | 0.9 | 0.5 | 83 / 124 / 360 | 2 / 4 |
| 50 | 2% | 5.1 | 0.2 | 41 | 84 | 232 | 350 | 48 | 44 | 1.4 | 0.5 | 0.5 | 83 / 91 / 350 | 2 / 4 |
| 50 | 5% | 14 | 0.4 | 84 | 134 | 341 | 375 | 115 | 103 | 13 | 5.7 | 1.3 | 84 / 142 / 375 | 2 / 5 |
| 100 | 0 | 0.4 | 0.3 | 1.0 | 1.7 | 3.3 | 3.7 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | 0.1% | 0.7 | 0.2 | 0.9 | 1.8 | 101 | 136 | 2.3 | 2.1 | 2.1 | 0 | 0 | 133 / 136 / 136 | 3 / 5 |
| 100 | 0.5% | 2.3 | 0.3 | 1.4 | 100 | 135 | 167 | 13 | 12 | 11 | 0.3 | 0 | 132 / 138 / 167 | 3 / 5 |
| 100 | 1% | 6.2 | 0.3 | 36 | 134 | 170 | 267 | 39 | 32 | 28 | 1.2 | 0.6 | 122 / 148 / 267 | 2 / 5 |
| 100 | 2% | 8.0 | 0.4 | 68 | 134 | 153 | 268 | 50 | 42 | 38 | 1.8 | 0.6 | 117 / 138 / 268 | 2 / 5 |
| 100 | 5% | 26 | 0.9 | 134 | 202 | 341 | 386 | 158 | 124 | 86 | 23 | 4.3 | 100 / 201 / 386 | 2 / 7 |
| 150 | 0 | 0.4 | 0.3 | 1.0 | 1.5 | 3.6 | 8.3 | 0 | 0 | 0 | 0 | 0 |  |  |
| 150 | 0.1% | 1.4 | 0.3 | 1.0 | 18 | 196 | 201 | 4.4 | 3.9 | 3.4 | 3.0 | 0 | 192 / 201 / 201 | 2 / 6 |
| 150 | 0.5% | 4.4 | 0.2 | 17 | 144 | 199 | 227 | 21 | 15 | 12 | 11 | 0 | 127 / 200 / 227 | 2 / 6 |
| 150 | 1% | 9.7 | 0.3 | 67 | 192 | 209 | 218 | 44 | 33 | 23 | 22 | 0 | 98 / 209 / 218 | 2 / 6 |
| 150 | 2% | 22 | 0.3 | 156 | 201 | 368 | 408 | 105 | 77 | 50 | 43 | 2.2 | 76 / 215 / 408 | 2 / 11 |
| 150 | 5% | 61 | 24 | 226 | 400 | 616 | 715 | 199 | 166 | 112 | 84 | 23 | 69 / 284 / 715 | 2 / 13 |

### Each packet lost on its own: snapshots, server to client, 20 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 0.3 | 0.3 | 0.7 | 1.1 | 1.5 | 4.2 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | 0.1% | 0.4 | 0.3 | 0.9 | 1.5 | 5.7 | 30 | 0.3 | 0 | 0 | 0 | 0 | 30 / 30 / 30 | 1 / 1 |
| 20 | 0.5% | 0.8 | 0.3 | 0.9 | 20 | 72 | 122 | 5.3 | 4.9 | 0.2 | 0 | 0 | 71 / 72 / 122 | 2 / 2 |
| 20 | 1% | 1.4 | 0.3 | 0.9 | 69 | 72 | 74 | 12 | 11 | 0 | 0 | 0 | 71 / 72 / 74 | 2 / 2 |
| 20 | 2% | 2.1 | 0.3 | 1.4 | 71 | 74 | 120 | 24 | 18 | 0.4 | 0 | 0 | 70 / 74 / 120 | 1 / 2 |
| 20 | 5% | 10 | 0.3 | 70 | 227 | 667 | 746 | 61 | 48 | 7.3 | 3.9 | 3.0 | 71 / 250 / 746 | 2 / 3 |
| 30 | 0 | 0.4 | 0.3 | 0.8 | 1.3 | 2.1 | 3.9 | 0 | 0 | 0 | 0 | 0 |  |  |
| 30 | 0.1% | 0.4 | 0.3 | 0.7 | 1.3 | 31 | 82 | 1.1 | 0.4 | 0 | 0 | 0 | 46 / 82 / 82 | 1 / 2 |
| 30 | 0.5% | 1.1 | 0.3 | 1.0 | 31 | 81 | 81 | 9.1 | 5.0 | 0 | 0 | 0 | 79 / 81 / 81 | 1 / 2 |
| 30 | 1% | 1.7 | 0.3 | 1.2 | 45 | 82 | 85 | 18 | 9.6 | 0 | 0 | 0 | 79 / 84 / 85 | 1 / 2 |
| 30 | 2% | 3.0 | 0.3 | 11 | 81 | 201 | 321 | 29 | 16 | 0.9 | 0.9 | 0.4 | 80 / 83 / 321 | 1 / 3 |
| 30 | 5% | 10 | 0.3 | 80 | 247 | 320 | 326 | 61 | 37 | 7.7 | 5.9 | 5.0 | 80 / 316 / 326 | 1 / 4 |
| 50 | 0 | 0.4 | 0.3 | 1.0 | 1.5 | 2.4 | 3.3 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | 0.1% | 0.5 | 0.3 | 0.9 | 1.7 | 100 | 102 | 1.3 | 1.2 | 0.9 | 0 | 0 | 100 / 102 / 102 | 2 / 2 |
| 50 | 0.5% | 1.1 | 0.3 | 0.9 | 24 | 101 | 104 | 6.9 | 6.9 | 3.8 | 0 | 0 | 100 / 104 / 104 | 2 / 3 |
| 50 | 1% | 1.9 | 0.3 | 1.1 | 70 | 104 | 117 | 14 | 12 | 4.6 | 0 | 0 | 99 / 107 / 117 | 2 / 3 |
| 50 | 2% | 4.6 | 0.3 | 50 | 101 | 109 | 156 | 36 | 36 | 18 | 0.9 | 0 | 100 / 104 / 156 | 2 / 3 |
| 50 | 5% | 18 | 0.3 | 101 | 282 | 880 | 929 | 74 | 75 | 46 | 8.8 | 3.1 | 100 / 220 / 929 | 2 / 4 |
| 100 | 0 | 0.4 | 0.3 | 1.0 | 1.7 | 3.7 | 4.9 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | 0.1% | 0.9 | 0.2 | 0.9 | 2.4 | 150 | 157 | 2.7 | 2.7 | 2.6 | 0.9 | 0 | 150 / 157 / 157 | 2 / 4 |
| 100 | 0.5% | 2.3 | 0.3 | 1.3 | 100 | 151 | 160 | 11 | 9.7 | 8.1 | 3.5 | 0 | 131 / 152 / 160 | 2 / 4 |
| 100 | 1% | 2.3 | 0.3 | 1.5 | 84 | 152 | 153 | 11 | 10 | 6.5 | 2.4 | 0 | 101 / 153 / 153 | 1 / 4 |
| 100 | 2% | 7.7 | 0.4 | 52 | 151 | 158 | 211 | 38 | 37 | 25 | 12 | 0 | 101 / 154 / 211 | 2 / 4 |
| 100 | 5% | 26 | 0.7 | 150 | 218 | 480 | 577 | 99 | 93 | 72 | 44 | 4.3 | 115 / 202 / 577 | 2 / 6 |
| 150 | 0 | 0.4 | 0.3 | 1.0 | 2.0 | 2.5 | 3.0 | 0 | 0 | 0 | 0 | 0 |  |  |
| 150 | 0.1% | 1.1 | 0.3 | 1.0 | 3.3 | 193 | 202 | 2.8 | 2.7 | 2.0 | 1.8 | 0 | 150 / 202 / 202 | 2 / 4 |
| 150 | 0.5% | 3.7 | 0.3 | 1.4 | 150 | 201 | 203 | 9.7 | 10 | 8.5 | 8.5 | 0 | 195 / 201 / 203 | 3 / 5 |
| 150 | 1% | 7.7 | 0.3 | 51 | 195 | 209 | 258 | 27 | 24 | 19 | 16 | 0.5 | 151 / 203 / 258 | 2 / 5 |
| 150 | 2% | 14 | 0.3 | 101 | 200 | 302 | 403 | 48 | 41 | 29 | 26 | 0.9 | 143 / 202 / 403 | 2 / 6 |
| 150 | 5% | 37 | 0.7 | 200 | 290 | 426 | 458 | 112 | 103 | 70 | 55 | 11 | 102 / 299 / 458 | 2 / 10 |

### Loss in outages: inputs, client to server, 60 messages a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 0.6 | 0.2 | 0.9 | 1.8 | 73 | 160 | 2.8 | 2.7 | 0.7 | 0.06 | 0 | 81 / 131 / 160 | 4 / 8 |
| 20 | 0.5% in outages | 0.9 | 0.3 | 1.0 | 13 | 99 | 147 | 7.7 | 7.4 | 1.7 | 0 | 0 | 71 / 133 / 147 | 4 / 9 |
| 20 | 1% in outages | 3.2 | 0.3 | 1.7 | 94 | 274 | 368 | 23 | 21 | 8.5 | 1.0 | 0.7 | 87 / 149 / 368 | 4 / 20 |
| 20 | 2% in outages | 5.6 | 0.3 | 44 | 114 | 273 | 363 | 46 | 44 | 19 | 2.8 | 0.5 | 93 / 151 / 363 | 4 / 18 |
| 20 | 5% in outages | 19 | 0.5 | 109 | 267 | 513 | 808 | 113 | 107 | 63 | 9.6 | 6.2 | 104 / 254 / 808 | 4 / 14 |
| 30 | 0.1% in outages | 0.5 | 0.3 | 1.1 | 1.9 | 65 | 162 | 1.7 | 1.7 | 0.4 | 0.07 | 0 | 91 / 115 / 162 | 4 / 6 |
| 30 | 0.5% in outages | 2.0 | 0.3 | 1.4 | 76 | 138 | 187 | 14 | 13 | 5.0 | 1.4 | 0 | 97 / 168 / 187 | 4 / 10 |
| 30 | 1% in outages | 3.1 | 0.3 | 1.7 | 97 | 226 | 441 | 21 | 21 | 9.7 | 2.7 | 0.4 | 98 / 168 / 441 | 4 / 9 |
| 30 | 2% in outages | 7.3 | 0.3 | 63 | 135 | 174 | 308 | 49 | 47 | 27 | 8.8 | 0.2 | 111 / 170 / 308 | 4 / 10 |
| 30 | 5% in outages | 20 | 0.4 | 123 | 219 | 443 | 840 | 110 | 113 | 70 | 26 | 3.8 | 113 / 184 / 840 | 4 / 13 |
| 50 | 0.1% in outages | 0.6 | 0.3 | 1.0 | 2.2 | 99 | 168 | 2.7 | 2.4 | 1.4 | 0.2 | 0 | 100 / 160 / 168 | 4 / 11 |
| 50 | 0.5% in outages | 2.1 | 0.3 | 1.2 | 84 | 207 | 298 | 13 | 13 | 7.8 | 2.6 | 0.4 | 103 / 223 / 298 | 3 / 11 |
| 50 | 1% in outages | 2.5 | 0.3 | 1.4 | 87 | 151 | 238 | 21 | 18 | 11 | 1.3 | 0 | 100 / 151 / 238 | 3 / 13 |
| 50 | 2% in outages | 9.5 | 0.3 | 84 | 189 | 354 | 439 | 49 | 42 | 33 | 14 | 2.7 | 109 / 257 / 439 | 3 / 15 |
| 50 | 5% in outages | 30 | 0.3 | 187 | 354 | 794 | 1001 | 110 | 95 | 71 | 45 | 13 | 119 / 350 / 1001 | 4 / 18 |
| 100 | 0.1% in outages | 1.6 | 0.3 | 1.2 | 17 | 169 | 460 | 4.6 | 4.6 | 4.7 | 3.2 | 0.3 | 156 / 265 / 460 | 7 / 12 |
| 100 | 0.5% in outages | 3.2 | 0.3 | 1.5 | 130 | 235 | 470 | 12 | 11 | 10 | 6.2 | 0.3 | 151 / 234 / 470 | 7 / 27 |
| 100 | 1% in outages | 6.2 | 0.3 | 18 | 151 | 372 | 674 | 28 | 25 | 22 | 14 | 0.9 | 150 / 221 / 674 | 5 / 22 |
| 100 | 2% in outages | 11 | 0.3 | 85 | 169 | 354 | 532 | 53 | 43 | 39 | 23 | 1.3 | 136 / 232 / 532 | 5 / 15 |
| 100 | 5% in outages | 47 | 0.9 | 248 | 432 | 751 | 1145 | 170 | 115 | 79 | 61 | 22 | 67 / 381 / 1145 | 4 / 39 |
| 150 | 0.1% in outages | 1.2 | 0.3 | 1.1 | 2.5 | 201 | 220 | 2.8 | 2.8 | 2.8 | 2.8 | 0 | 202 / 220 / 220 | 4 / 13 |
| 150 | 0.5% in outages | 4.4 | 0.2 | 2.2 | 183 | 220 | 328 | 17 | 14 | 13 | 13 | 0.2 | 201 / 234 / 328 | 4 / 15 |
| 150 | 1% in outages | 7.6 | 0.3 | 27 | 200 | 235 | 297 | 29 | 23 | 22 | 22 | 0.8 | 200 / 235 / 297 | 4 / 15 |
| 150 | 2% in outages | 15 | 0.3 | 127 | 218 | 385 | 470 | 72 | 44 | 33 | 32 | 3.5 | 70 / 235 / 470 | 3 / 25 |
| 150 | 5% in outages | 71 | 1.7 | 304 | 703 | 2298 | 2448 | 196 | 131 | 91 | 85 | 28 | 68 / 422 / 2448 | 3 / 22 |

### Loss in outages: snapshots, server to client, 60 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 0.5 | 0.2 | 0.9 | 1.6 | 72 | 128 | 2.8 | 2.6 | 0.6 | 0 | 0 | 86 / 128 / 128 | 3 / 5 |
| 20 | 0.5% in outages | 0.8 | 0.2 | 0.9 | 5.3 | 102 | 137 | 7.9 | 6.6 | 2.1 | 0 | 0 | 63 / 129 / 137 | 3 / 8 |
| 20 | 1% in outages | 2.9 | 0.2 | 1.4 | 89 | 258 | 358 | 22 | 21 | 11 | 0.6 | 0.6 | 97 / 130 / 358 | 4 / 8 |
| 20 | 2% in outages | 5.2 | 0.2 | 37 | 107 | 274 | 358 | 46 | 40 | 25 | 1.0 | 0.5 | 102 / 133 / 358 | 4 / 11 |
| 20 | 5% in outages | 19 | 0.4 | 107 | 292 | 418 | 471 | 107 | 99 | 74 | 8.1 | 7.4 | 106 / 312 / 471 | 3 / 7 |
| 30 | 0.1% in outages | 0.5 | 0.3 | 1.0 | 1.6 | 71 | 154 | 1.7 | 1.7 | 0.4 | 0.2 | 0 | 98 / 154 / 154 | 3 / 5 |
| 30 | 0.5% in outages | 1.8 | 0.3 | 1.3 | 65 | 145 | 167 | 13 | 12 | 5.1 | 1.1 | 0 | 88 / 161 / 167 | 3 / 9 |
| 30 | 1% in outages | 2.9 | 0.3 | 1.5 | 95 | 173 | 260 | 21 | 20 | 8.9 | 2.6 | 0.4 | 95 / 172 / 260 | 3 / 9 |
| 30 | 2% in outages | 7.7 | 0.3 | 68 | 141 | 196 | 307 | 44 | 43 | 30 | 13 | 0.6 | 134 / 172 / 307 | 4 / 9 |
| 30 | 5% in outages | 23 | 0.4 | 136 | 277 | 460 | 551 | 108 | 108 | 76 | 27 | 5.5 | 134 / 189 / 551 | 3 / 9 |
| 50 | 0.1% in outages | 0.6 | 0.2 | 1.0 | 1.7 | 99 | 143 | 2.3 | 2.1 | 1.3 | 0 | 0 | 102 / 143 / 143 | 3 / 7 |
| 50 | 0.5% in outages | 2.1 | 0.3 | 1.1 | 84 | 208 | 243 | 13 | 13 | 7.3 | 1.8 | 0 | 101 / 230 / 243 | 3 / 6 |
| 50 | 1% in outages | 2.7 | 0.2 | 1.2 | 92 | 185 | 227 | 19 | 18 | 10 | 2.6 | 0 | 100 / 207 / 227 | 3 / 11 |
| 50 | 2% in outages | 11 | 0.2 | 96 | 220 | 375 | 408 | 50 | 43 | 31 | 18 | 4.0 | 109 / 276 / 408 | 3 / 9 |
| 50 | 5% in outages | 40 | 0.3 | 228 | 428 | 563 | 624 | 100 | 92 | 76 | 57 | 14 | 159 / 467 / 624 | 3 / 14 |
| 100 | 0.1% in outages | 1.6 | 0.3 | 1.1 | 18 | 167 | 461 | 5.0 | 5.0 | 4.7 | 3.5 | 0.2 | 154 / 461 / 461 | 3 / 11 |
| 100 | 0.5% in outages | 4.1 | 0.3 | 1.4 | 147 | 354 | 453 | 10 | 10 | 10 | 6.9 | 1.0 | 153 / 356 / 453 | 4 / 20 |
| 100 | 1% in outages | 6.6 | 0.3 | 20 | 151 | 387 | 436 | 24 | 23 | 23 | 14 | 1.4 | 151 / 267 / 436 | 4 / 10 |
| 100 | 2% in outages | 12 | 0.3 | 105 | 185 | 350 | 375 | 47 | 46 | 39 | 25 | 3.3 | 150 / 268 / 375 | 5 / 11 |
| 100 | 5% in outages | 112 | 1.3 | 605 | 1427 | 1826 | 1876 | 136 | 101 | 79 | 62 | 26 | 133 / 439 / 1876 | 3 / 21 |
| 150 | 0.1% in outages | 1.2 | 0.3 | 1.1 | 1.9 | 200 | 218 | 3.0 | 3.0 | 3.0 | 3.0 | 0 | 200 / 218 / 218 | 3 / 13 |
| 150 | 0.5% in outages | 4.7 | 0.2 | 2.4 | 184 | 218 | 244 | 19 | 15 | 13 | 12 | 0 | 200 / 235 / 244 | 3 / 13 |
| 150 | 1% in outages | 7.0 | 0.3 | 18 | 200 | 266 | 311 | 27 | 22 | 21 | 20 | 1.2 | 201 / 234 / 311 | 3 / 12 |
| 150 | 2% in outages | 17 | 0.3 | 150 | 234 | 419 | 469 | 73 | 46 | 33 | 32 | 4.2 | 65 / 250 / 469 | 3 / 21 |
| 150 | 5% in outages | 261 | 8.1 | 1952 | 2676 | 3350 | 3448 | 153 | 102 | 73 | 74 | 28 | 67 / 477 / 3448 | 2 / 14 |

### Loss in outages: snapshots, server to client, 30 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 0.6 | 0.2 | 1.0 | 1.8 | 84 | 131 | 2.6 | 2.6 | 0.2 | 0 | 0 | 86 / 131 / 131 | 2 / 3 |
| 20 | 0.5% in outages | 0.9 | 0.3 | 1.0 | 20 | 111 | 120 | 7.1 | 6.9 | 1.6 | 0 | 0 | 56 / 120 / 120 | 2 / 3 |
| 20 | 1% in outages | 2.9 | 0.3 | 1.4 | 87 | 231 | 327 | 20 | 20 | 6.7 | 1.5 | 0.6 | 87 / 151 / 327 | 2 / 4 |
| 20 | 2% in outages | 5.7 | 0.3 | 46 | 118 | 295 | 362 | 40 | 40 | 11 | 3.1 | 1.0 | 87 / 155 / 362 | 2 / 4 |
| 20 | 5% in outages | 20 | 0.4 | 114 | 306 | 734 | 815 | 91 | 90 | 45 | 11 | 5.4 | 98 / 317 / 815 | 2 / 5 |
| 30 | 0.1% in outages | 0.5 | 0.3 | 1.0 | 1.8 | 64 | 130 | 1.5 | 1.3 | 0.4 | 0 | 0 | 65 / 130 / 130 | 2 / 4 |
| 30 | 0.5% in outages | 2.0 | 0.3 | 1.3 | 66 | 164 | 186 | 11 | 11 | 4.8 | 1.5 | 0 | 99 / 173 / 186 | 2 / 5 |
| 30 | 1% in outages | 3.1 | 0.3 | 1.6 | 98 | 201 | 268 | 20 | 19 | 7.0 | 3.3 | 0.4 | 98 / 177 / 268 | 2 / 4 |
| 30 | 2% in outages | 6.5 | 0.3 | 63 | 131 | 173 | 176 | 41 | 40 | 15 | 5.1 | 0 | 98 / 173 / 176 | 2 / 5 |
| 30 | 5% in outages | 22 | 0.4 | 126 | 250 | 953 | 985 | 96 | 98 | 49 | 20 | 3.1 | 100 / 179 / 985 | 2 / 5 |
| 50 | 0.1% in outages | 0.7 | 0.3 | 1.1 | 2.5 | 109 | 162 | 2.1 | 2.1 | 1.2 | 0.2 | 0 | 117 / 162 / 162 | 3 / 5 |
| 50 | 0.5% in outages | 2.0 | 0.3 | 1.1 | 83 | 178 | 217 | 11 | 11 | 6.9 | 1.5 | 0 | 116 / 214 / 217 | 2 / 5 |
| 50 | 1% in outages | 2.7 | 0.2 | 1.3 | 85 | 164 | 261 | 18 | 18 | 7.8 | 2.6 | 0.3 | 85 / 164 / 261 | 2 / 6 |
| 50 | 2% in outages | 9.8 | 0.3 | 83 | 190 | 358 | 399 | 43 | 42 | 27 | 11 | 4.8 | 116 / 281 / 399 | 2 / 8 |
| 50 | 5% in outages | 36 | 0.3 | 201 | 569 | 945 | 997 | 86 | 86 | 63 | 44 | 12 | 125 / 390 / 997 | 2 / 8 |
| 100 | 0.1% in outages | 1.6 | 0.3 | 1.2 | 25 | 173 | 277 | 5.0 | 4.7 | 4.7 | 2.5 | 0.2 | 138 / 277 / 277 | 3 / 5 |
| 100 | 0.5% in outages | 3.2 | 0.3 | 1.4 | 134 | 201 | 265 | 11 | 10 | 9.6 | 6.2 | 0.7 | 166 / 261 / 265 | 3 / 6 |
| 100 | 1% in outages | 6.0 | 0.3 | 33 | 160 | 253 | 410 | 23 | 22 | 22 | 10 | 1.0 | 136 / 239 / 410 | 3 / 6 |
| 100 | 2% in outages | 13 | 0.3 | 101 | 201 | 572 | 638 | 48 | 43 | 38 | 20 | 2.2 | 134 / 235 / 638 | 3 / 7 |
| 100 | 5% in outages | 56 | 0.5 | 302 | 611 | 802 | 802 | 96 | 87 | 75 | 55 | 26 | 157 / 465 / 802 | 3 / 11 |
| 150 | 0.1% in outages | 1.3 | 0.3 | 1.1 | 3.8 | 209 | 219 | 2.7 | 2.7 | 2.5 | 2.5 | 0 | 214 / 219 / 219 | 3 / 7 |
| 150 | 0.5% in outages | 4.8 | 0.2 | 2.3 | 185 | 237 | 294 | 16 | 14 | 12 | 12 | 0.7 | 202 / 249 / 294 | 2 / 7 |
| 150 | 1% in outages | 7.8 | 0.3 | 26 | 210 | 254 | 278 | 27 | 22 | 20 | 19 | 2.0 | 199 / 254 / 278 | 2 / 8 |
| 150 | 2% in outages | 16 | 0.3 | 129 | 218 | 424 | 491 | 46 | 41 | 31 | 30 | 2.6 | 197 / 260 / 491 | 3 / 9 |
| 150 | 5% in outages | 87 | 1.1 | 443 | 896 | 1371 | 1421 | 120 | 102 | 85 | 77 | 32 | 194 / 549 / 1421 | 2 / 7 |

### Loss in outages: snapshots, server to client, 20 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 0.6 | 0.3 | 0.9 | 1.4 | 78 | 123 | 1.9 | 1.9 | 0.9 | 0 | 0 | 115 / 123 / 123 | 2 / 3 |
| 20 | 0.5% in outages | 1.0 | 0.3 | 1.1 | 20 | 92 | 138 | 6.3 | 6.1 | 0.8 | 0 | 0 | 72 / 121 / 138 | 2 / 3 |
| 20 | 1% in outages | 3.0 | 0.3 | 1.4 | 77 | 198 | 347 | 19 | 18 | 4.4 | 0.6 | 0.3 | 73 / 139 / 347 | 2 / 3 |
| 20 | 2% in outages | 4.6 | 0.3 | 21 | 119 | 132 | 148 | 36 | 36 | 12 | 0 | 0 | 72 / 122 / 148 | 2 / 3 |
| 20 | 5% in outages | 17 | 0.4 | 120 | 243 | 348 | 373 | 84 | 84 | 36 | 9.4 | 4.0 | 88 / 225 / 373 | 1 / 4 |
| 30 | 0.1% in outages | 0.5 | 0.3 | 1.0 | 2.0 | 78 | 81 | 1.3 | 1.3 | 0 | 0 | 0 | 79 / 81 / 81 | 2 / 2 |
| 30 | 0.5% in outages | 2.2 | 0.3 | 1.5 | 81 | 155 | 162 | 11 | 11 | 4.0 | 1.5 | 0 | 84 / 161 / 162 | 2 / 3 |
| 30 | 1% in outages | 3.3 | 0.3 | 1.7 | 92 | 157 | 259 | 18 | 17 | 5.9 | 1.8 | 0.4 | 81 / 154 / 259 | 1 / 3 |
| 30 | 2% in outages | 6.8 | 0.3 | 71 | 132 | 162 | 163 | 40 | 38 | 21 | 3.9 | 0 | 111 / 158 / 163 | 2 / 3 |
| 30 | 5% in outages | 19 | 0.4 | 116 | 172 | 406 | 421 | 83 | 79 | 43 | 10 | 1.6 | 97 / 167 / 421 | 2 / 8 |
| 50 | 0.1% in outages | 0.6 | 0.3 | 1.0 | 2.4 | 101 | 104 | 1.9 | 1.9 | 1.5 | 0 | 0 | 101 / 104 / 104 | 2 / 3 |
| 50 | 0.5% in outages | 2.2 | 0.3 | 1.2 | 100 | 161 | 222 | 9.1 | 9.1 | 8.0 | 4.0 | 0 | 109 / 183 / 222 | 1 / 3 |
| 50 | 1% in outages | 2.6 | 0.3 | 1.0 | 101 | 151 | 157 | 15 | 15 | 13 | 3.6 | 0 | 101 / 151 / 157 | 2 / 4 |
| 50 | 2% in outages | 9.6 | 0.3 | 100 | 156 | 325 | 376 | 40 | 40 | 35 | 10 | 1.6 | 105 / 244 / 376 | 2 / 4 |
| 50 | 5% in outages | 34 | 0.3 | 175 | 495 | 893 | 943 | 72 | 73 | 59 | 33 | 8.1 | 147 / 345 / 943 | 2 / 5 |
| 100 | 0.1% in outages | 2.0 | 0.3 | 1.2 | 50 | 382 | 528 | 4.5 | 4.5 | 4.0 | 3.0 | 0.2 | 151 / 528 / 528 | 2 / 4 |
| 100 | 0.5% in outages | 3.4 | 0.3 | 1.7 | 149 | 201 | 245 | 9.6 | 9.6 | 8.9 | 6.9 | 0 | 152 / 202 / 245 | 3 / 5 |
| 100 | 1% in outages | 6.6 | 0.3 | 50 | 152 | 328 | 426 | 20 | 20 | 19 | 15 | 0.7 | 151 / 226 / 426 | 3 / 4 |
| 100 | 2% in outages | 12 | 0.3 | 101 | 198 | 449 | 499 | 34 | 37 | 32 | 26 | 1.1 | 151 / 239 / 499 | 2 / 4 |
| 100 | 5% in outages | 56 | 0.5 | 266 | 710 | 1259 | 1361 | 74 | 73 | 68 | 61 | 20 | 154 / 380 / 1361 | 2 / 7 |
| 150 | 0.1% in outages | 1.4 | 0.3 | 1.1 | 3.1 | 202 | 267 | 2.5 | 2.7 | 2.3 | 2.3 | 0.2 | 201 / 267 / 267 | 2 / 4 |
| 150 | 0.5% in outages | 5.4 | 0.2 | 2.7 | 200 | 250 | 251 | 13 | 13 | 11 | 11 | 0.3 | 200 / 250 / 251 | 2 / 5 |
| 150 | 1% in outages | 7.3 | 0.3 | 9.8 | 202 | 257 | 295 | 19 | 19 | 17 | 17 | 3.2 | 201 / 257 / 295 | 2 / 6 |
| 150 | 2% in outages | 16 | 0.3 | 150 | 270 | 419 | 470 | 34 | 29 | 28 | 25 | 3.6 | 201 / 325 / 470 | 2 / 5 |
| 150 | 5% in outages | 112 | 0.8 | 580 | 2134 | 2432 | 2432 | 82 | 77 | 70 | 65 | 24 | 201 / 611 / 2432 | 2 / 6 |

### Jitter: inputs, client to server, 60 messages a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 1.0 | 1.2 | 2.4 | 3.2 | 6.0 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, in order | 1% | 1.9 | 1.3 | 3.7 | 37 | 55 | 78 | 31 | 4.2 | 0 | 0 | 0 | 38 / 57 / 78 | 3 / 4 |
| 20 | ±2, overtaking | 0 | 0.4 | 0.4 | 2.2 | 3.5 | 7.2 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, overtaking | 1% | 1.5 | 0.5 | 3.6 | 37 | 112 | 244 | 34 | 4.0 | 0.4 | 0.4 | 0 | 38 / 54 / 244 | 3 / 12 |
| 20 | ±10, in order | 0 | 3.9 | 4.9 | 9.8 | 10 | 12 | 15 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, in order | 1% | 5.0 | 5.4 | 10 | 42 | 62 | 75 | 39 | 12 | 0 | 0 | 0 | 43 / 65 / 75 | 2 / 5 |
| 20 | ±10, overtaking | 0 | 0.6 | 0.7 | 9.5 | 10 | 13 | 19 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, overtaking | 1% | 1.5 | 1.1 | 10 | 33 | 57 | 72 | 33 | 5.4 | 0 | 0 | 0 | 40 / 62 / 72 | 2 / 5 |
| 50 | ±2, in order | 0 | 0.9 | 1.1 | 2.2 | 3.3 | 8.4 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, in order | 1% | 3.1 | 1.2 | 15 | 67 | 88 | 152 | 40 | 32 | 0.7 | 0.3 | 0 | 68 / 86 / 152 | 4 / 8 |
| 50 | ±2, overtaking | 0 | 0.4 | 0.3 | 2.1 | 5.6 | 9.1 | 16 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, overtaking | 1% | 2.9 | 0.6 | 16 | 67 | 86 | 160 | 46 | 36 | 0.9 | 0.3 | 0 | 68 / 84 / 160 | 3 / 10 |
| 50 | ±10, in order | 0 | 3.9 | 5.1 | 9.8 | 10 | 12 | 21 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±10, in order | 1% | 6.4 | 5.2 | 22 | 73 | 97 | 221 | 58 | 35 | 1.7 | 0.7 | 0 | 63 / 96 / 221 | 3 / 8 |
| 50 | ±10, overtaking | 0 | 0.5 | 0.7 | 9.3 | 10 | 15 | 22 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±10, overtaking | 1% | 4.0 | 1.5 | 28 | 79 | 102 | 216 | 61 | 46 | 1.7 | 1.0 | 0 | 77 / 96 / 216 | 4 / 8 |
| 100 | ±2, in order | 0 | 1.0 | 1.2 | 2.2 | 2.9 | 7.3 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, in order | 1% | 8.1 | 1.4 | 55 | 130 | 184 | 251 | 63 | 46 | 36 | 2.1 | 0.3 | 116 / 137 / 251 | 4 / 15 |
| 100 | ±2, overtaking | 0 | 0.3 | 0.2 | 2.0 | 2.8 | 11 | 28 | 0.6 | 0 | 0 | 0 | 0 | 28 / 28 / 28 | 1 / 1 |
| 100 | ±2, overtaking | 1% | 8.4 | 0.8 | 64 | 134 | 181 | 305 | 74 | 47 | 35 | 9.7 | 0.3 | 85 / 164 / 305 | 4 / 18 |
| 100 | ±10, in order | 0 | 3.7 | 4.9 | 9.9 | 11 | 12 | 22 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, in order | 1% | 11 | 6.0 | 60 | 131 | 196 | 277 | 93 | 45 | 36 | 3.2 | 0.4 | 44 / 146 / 277 | 3 / 16 |
| 100 | ±10, overtaking | 0 | 0.4 | 0.4 | 9.4 | 10 | 13 | 23 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, overtaking | 1% | 11 | 2.8 | 87 | 150 | 240 | 332 | 94 | 53 | 44 | 19 | 0.9 | 57 / 175 / 332 | 3 / 15 |
| 100 | ±30, in order | 0 | 15 | 15 | 29 | 30 | 31 | 40 | 483 | 0 | 0 | 0 | 0 | 28 / 30 / 40 | 1 / 3 |
| 100 | ±30, in order | 1% | 25 | 19 | 87 | 161 | 210 | 335 | 510 | 81 | 39 | 26 | 0.4 | 29 / 145 / 335 | 1 / 12 |
| 100 | ±30, overtaking | 0 | 4.6 | 5.3 | 27 | 30 | 31 | 64 | 272 | 0.2 | 0 | 0 | 0 | 28 / 30 / 64 | 2 / 4 |
| 100 | ±30, overtaking | 1% | 20 | 9.7 | 124 | 190 | 319 | 374 | 298 | 71 | 57 | 40 | 1.7 | 29 / 186 / 374 | 2 / 17 |

### Jitter: snapshots, server to client, 60 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 0.8 | 1.0 | 2.3 | 3.2 | 7.4 | 10 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, in order | 1% | 1.4 | 1.1 | 2.8 | 24 | 40 | 43 | 26 | 0 | 0 | 0 | 0 | 38 / 40 / 43 | 3 / 3 |
| 20 | ±2, overtaking | 0 | 0.4 | 0.3 | 2.2 | 3.4 | 5.2 | 16 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, overtaking | 1% | 1.5 | 0.5 | 4.4 | 37 | 42 | 49 | 45 | 0 | 0 | 0 | 0 | 37 / 43 / 49 | 3 / 3 |
| 20 | ±10, in order | 0 | 3.7 | 4.6 | 9.7 | 10 | 12 | 21 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, in order | 1% | 4.6 | 4.9 | 10 | 40 | 56 | 58 | 40 | 8.3 | 0 | 0 | 0 | 43 / 57 / 58 | 2 / 4 |
| 20 | ±10, overtaking | 0 | 0.7 | 0.9 | 9.5 | 10 | 14 | 18 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, overtaking | 1% | 1.6 | 1.1 | 10 | 31 | 62 | 74 | 30 | 7.1 | 0 | 0 | 0 | 41 / 64 / 74 | 2 / 5 |
| 50 | ±2, in order | 0 | 0.8 | 0.9 | 2.2 | 2.8 | 7.7 | 15 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, in order | 1% | 2.3 | 1.0 | 5.2 | 53 | 71 | 84 | 33 | 28 | 0 | 0 | 0 | 66 / 71 / 84 | 3 / 6 |
| 50 | ±2, overtaking | 0 | 0.4 | 0.3 | 2.1 | 3.8 | 11 | 17 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, overtaking | 1% | 2.0 | 0.5 | 3.9 | 61 | 92 | 108 | 31 | 26 | 0.9 | 0 | 0 | 67 / 95 / 108 | 3 / 6 |
| 50 | ±10, in order | 0 | 3.9 | 4.7 | 9.8 | 10 | 15 | 55 | 0.9 | 0.9 | 0 | 0 | 0 | 55 / 55 / 55 | 1 / 1 |
| 50 | ±10, in order | 1% | 6.6 | 5.3 | 24 | 71 | 104 | 153 | 70 | 38 | 1.0 | 1.0 | 0 | 57 / 95 / 153 | 3 / 7 |
| 50 | ±10, overtaking | 0 | 0.5 | 0.7 | 9.4 | 10 | 18 | 34 | 1.7 | 0 | 0 | 0 | 0 | 34 / 34 / 34 | 2 / 2 |
| 50 | ±10, overtaking | 1% | 4.3 | 1.5 | 33 | 75 | 92 | 114 | 64 | 57 | 2.0 | 0 | 0 | 70 / 92 / 114 | 4 / 6 |
| 100 | ±2, in order | 0 | 0.9 | 1.1 | 2.1 | 2.8 | 8.6 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, in order | 1% | 7.1 | 1.3 | 53 | 121 | 137 | 152 | 47 | 40 | 35 | 1.0 | 0 | 129 / 137 / 152 | 6 / 9 |
| 100 | ±2, overtaking | 0 | 0.3 | 0.3 | 2.1 | 2.7 | 11 | 17 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, overtaking | 1% | 11 | 1.0 | 83 | 133 | 176 | 183 | 107 | 67 | 47 | 7.0 | 0 | 67 / 151 / 183 | 3 / 10 |
| 100 | ±10, in order | 0 | 3.5 | 4.3 | 9.8 | 10 | 11 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, in order | 1% | 12 | 5.8 | 73 | 136 | 229 | 275 | 84 | 47 | 42 | 4.8 | 1.6 | 62 / 151 / 275 | 3 / 16 |
| 100 | ±10, overtaking | 0 | 0.4 | 0.4 | 9.4 | 10 | 12 | 20 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, overtaking | 1% | 11 | 2.6 | 89 | 148 | 248 | 316 | 79 | 49 | 47 | 18 | 1.0 | 116 / 171 / 316 | 4 / 13 |
| 100 | ±30, in order | 0 | 15 | 15 | 29 | 30 | 30 | 31 | 450 | 0 | 0 | 0 | 0 | 28 / 30 / 31 | 1 / 4 |
| 100 | ±30, in order | 1% | 26 | 19 | 99 | 165 | 236 | 308 | 491 | 93 | 46 | 30 | 0.6 | 29 / 157 / 308 | 1 / 14 |
| 100 | ±30, overtaking | 0 | 5.1 | 5.5 | 27 | 30 | 31 | 35 | 268 | 0 | 0 | 0 | 0 | 28 / 30 / 35 | 2 / 4 |
| 100 | ±30, overtaking | 1% | 17 | 9.2 | 113 | 176 | 208 | 219 | 283 | 64 | 52 | 33 | 0 | 29 / 181 / 219 | 2 / 13 |

### Jitter: snapshots, server to client, 30 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 0.7 | 0.7 | 2.2 | 2.9 | 7.4 | 11 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, in order | 1% | 1.3 | 0.8 | 2.4 | 21 | 54 | 65 | 13 | 6.4 | 0 | 0 | 0 | 52 / 65 / 65 | 1 / 2 |
| 20 | ±2, overtaking | 0 | 0.4 | 0.4 | 2.2 | 3.2 | 6.5 | 8.8 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, overtaking | 1% | 1.3 | 0.4 | 2.7 | 25 | 149 | 257 | 10 | 9.0 | 1.3 | 1.3 | 1.3 | 54 / 257 / 257 | 2 / 2 |
| 20 | ±10, in order | 0 | 2.9 | 3.6 | 9.5 | 10 | 11 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, in order | 1% | 3.7 | 4.0 | 9.9 | 27 | 73 | 76 | 15 | 6.3 | 0 | 0 | 0 | 46 / 76 / 76 | 2 / 2 |
| 20 | ±10, overtaking | 0 | 0.4 | 0.6 | 9.2 | 10 | 17 | 18 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, overtaking | 1% | 1.7 | 0.6 | 10 | 47 | 143 | 287 | 24 | 11 | 1.0 | 1.0 | 1.0 | 49 / 68 / 287 | 1 / 3 |
| 50 | ±2, in order | 0 | 0.6 | 0.7 | 2.1 | 3.2 | 9.2 | 11 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, in order | 1% | 3.1 | 0.8 | 17 | 83 | 88 | 90 | 28 | 24 | 0 | 0 | 0 | 84 / 88 / 90 | 3 / 3 |
| 50 | ±2, overtaking | 0 | 0.3 | 0.3 | 2.1 | 3.4 | 8.3 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, overtaking | 1% | 2.4 | 0.4 | 6.7 | 74 | 138 | 319 | 22 | 21 | 2.8 | 0.9 | 0.9 | 83 / 138 / 319 | 2 / 3 |
| 50 | ±10, in order | 0 | 3.5 | 4.4 | 9.7 | 10 | 15 | 15 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±10, in order | 1% | 5.0 | 4.5 | 10 | 67 | 110 | 127 | 25 | 17 | 3.0 | 0 | 0 | 75 / 110 / 127 | 2 / 3 |
| 50 | ±10, overtaking | 0 | 0.4 | 0.6 | 9.5 | 10 | 18 | 26 | 0.9 | 0 | 0 | 0 | 0 | 26 / 26 / 26 | 1 / 1 |
| 50 | ±10, overtaking | 1% | 1.9 | 0.8 | 9.9 | 66 | 103 | 109 | 17 | 13 | 4.1 | 0 | 0 | 82 / 109 / 109 | 2 / 4 |
| 100 | ±2, in order | 0 | 0.8 | 1.0 | 2.1 | 2.5 | 8.0 | 10 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, in order | 1% | 5.1 | 0.9 | 33 | 132 | 151 | 171 | 27 | 23 | 20 | 2.1 | 0 | 134 / 151 / 171 | 4 / 5 |
| 100 | ±2, overtaking | 0 | 0.3 | 0.2 | 2.1 | 3.0 | 13 | 14 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, overtaking | 1% | 4.4 | 0.5 | 18 | 130 | 162 | 262 | 23 | 20 | 20 | 1.6 | 0.8 | 132 / 162 / 262 | 3 / 5 |
| 100 | ±10, in order | 0 | 2.8 | 3.5 | 9.5 | 10 | 11 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, in order | 1% | 8.0 | 4.1 | 38 | 134 | 152 | 175 | 32 | 25 | 22 | 3.2 | 0 | 134 / 153 / 175 | 3 / 5 |
| 100 | ±10, overtaking | 0 | 0.4 | 0.3 | 9.3 | 10 | 12 | 13 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, overtaking | 1% | 6.3 | 1.0 | 40 | 140 | 281 | 382 | 32 | 25 | 24 | 10 | 0.5 | 133 / 170 / 382 | 4 / 7 |
| 100 | ±30, in order | 0 | 13 | 14 | 28 | 30 | 30 | 31 | 206 | 0 | 0 | 0 | 0 | 28 / 30 / 31 | 1 / 2 |
| 100 | ±30, in order | 1% | 22 | 16 | 81 | 175 | 234 | 280 | 233 | 45 | 30 | 19 | 0.6 | 28 / 175 / 280 | 1 / 6 |
| 100 | ±30, overtaking | 0 | 1.4 | 0.4 | 28 | 30 | 31 | 35 | 129 | 0 | 0 | 0 | 0 | 28 / 30 / 35 | 1 / 2 |
| 100 | ±30, overtaking | 1% | 11 | 4.8 | 82 | 174 | 247 | 280 | 161 | 34 | 30 | 19 | 1.4 | 29 / 180 / 280 | 1 / 6 |

### Jitter: snapshots, server to client, 20 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 0.6 | 0.7 | 2.2 | 3.2 | 8.3 | 10 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, in order | 1% | 1.6 | 0.7 | 2.4 | 31 | 73 | 76 | 11 | 9.1 | 0 | 0 | 0 | 71 / 76 / 76 | 2 / 2 |
| 20 | ±2, overtaking | 0 | 0.4 | 0.3 | 2.3 | 3.5 | 5.7 | 7.4 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±2, overtaking | 1% | 1.2 | 0.5 | 2.4 | 37 | 76 | 76 | 10 | 5.2 | 0 | 0 | 0 | 70 / 76 / 76 | 1 / 1 |
| 20 | ±10, in order | 0 | 3.1 | 4.0 | 9.8 | 10 | 14 | 14 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, in order | 1% | 6.5 | 4.4 | 11 | 92 | 300 | 300 | 20 | 14 | 2.1 | 2.1 | 2.1 | 70 / 300 / 300 | 1 / 2 |
| 20 | ±10, overtaking | 0 | 0.8 | 1.2 | 9.6 | 10 | 17 | 17 | 0 | 0 | 0 | 0 | 0 |  |  |
| 20 | ±10, overtaking | 1% | 1.8 | 1.2 | 10 | 38 | 106 | 106 | 12 | 8.1 | 1.0 | 0 | 0 | 74 / 106 / 106 | 1 / 2 |
| 50 | ±2, in order | 0 | 0.3 | 0.3 | 2.1 | 2.3 | 7.0 | 9.6 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, in order | 1% | 2.1 | 0.5 | 2.4 | 51 | 103 | 103 | 13 | 9.7 | 3.2 | 0 | 0 | 99 / 103 / 103 | 2 / 3 |
| 50 | ±2, overtaking | 0 | 0.3 | 0.2 | 2.1 | 4.9 | 7.7 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±2, overtaking | 1% | 2.0 | 0.4 | 2.4 | 66 | 104 | 105 | 14 | 13 | 6.4 | 0 | 0 | 100 / 105 / 105 | 2 / 3 |
| 50 | ±10, in order | 0 | 2.2 | 3.1 | 9.5 | 10 | 10 | 12 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±10, in order | 1% | 4.0 | 2.9 | 9.8 | 73 | 222 | 222 | 11 | 10 | 3.0 | 1.0 | 0 | 86 / 222 / 222 | 2 / 4 |
| 50 | ±10, overtaking | 0 | 0.4 | 0.4 | 9.5 | 10 | 12 | 16 | 0 | 0 | 0 | 0 | 0 |  |  |
| 50 | ±10, overtaking | 1% | 2.2 | 0.7 | 9.7 | 75 | 99 | 103 | 15 | 14 | 1.0 | 0 | 0 | 89 / 103 / 103 | 2 / 3 |
| 100 | ±2, in order | 0 | 0.6 | 0.7 | 2.1 | 2.3 | 2.9 | 2.9 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, in order | 1% | 3.0 | 0.7 | 2.7 | 102 | 153 | 153 | 11 | 11 | 10 | 5.2 | 0 | 149 / 153 / 153 | 3 / 4 |
| 100 | ±2, overtaking | 0 | 0.3 | 0.3 | 2.0 | 2.6 | 9.6 | 18 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±2, overtaking | 1% | 4.2 | 0.4 | 14 | 113 | 155 | 158 | 20 | 20 | 15 | 4.7 | 0 | 128 / 155 / 158 | 2 / 4 |
| 100 | ±10, in order | 0 | 1.7 | 2.5 | 9.4 | 10 | 11 | 11 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, in order | 1% | 5.3 | 2.3 | 11 | 136 | 164 | 166 | 18 | 17 | 13 | 8.6 | 0 | 148 / 165 / 166 | 3 / 4 |
| 100 | ±10, overtaking | 0 | 0.3 | 0.4 | 9.4 | 10 | 13 | 15 | 0 | 0 | 0 | 0 | 0 |  |  |
| 100 | ±10, overtaking | 1% | 5.3 | 1.2 | 26 | 137 | 177 | 194 | 25 | 22 | 17 | 6.1 | 0 | 124 / 177 / 194 | 2 / 4 |
| 100 | ±30, in order | 0 | 13 | 13 | 28 | 30 | 30 | 31 | 135 | 0 | 0 | 0 | 0 | 27 / 30 / 31 | 1 / 2 |
| 100 | ±30, in order | 1% | 19 | 13 | 68 | 178 | 214 | 218 | 115 | 30 | 22 | 16 | 0 | 28 / 197 / 218 | 1 / 4 |
| 100 | ±30, overtaking | 0 | -0.1 | -0.2 | 27 | 30 | 31 | 31 | 81 | 0 | 0 | 0 | 0 | 28 / 30 / 31 | 1 / 2 |
| 100 | ±30, overtaking | 1% | 5.1 | 1.3 | 30 | 157 | 200 | 216 | 90 | 18 | 15 | 11 | 0 | 28 / 173 / 216 | 1 / 4 |

### The link held: inputs, client to server, 60 messages a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 0.6 | 0.2 | 0.9 | 3.1 | 56 | 75 | 9.9 | 4.9 | 0 | 0 | 0 | 50 / 72 / 75 | 3 / 5 |
| 30 | 1% + 1.25% of time held | 2.2 | 0.2 | 14 | 47 | 71 | 121 | 51 | 12 | 0.3 | 0 | 0 | 47 / 68 / 121 | 2 / 6 |
| 100 | 1.25% of time held | 0.5 | 0.2 | 0.9 | 2.5 | 50 | 69 | 8.2 | 2.8 | 0 | 0 | 0 | 42 / 65 / 69 | 2 / 4 |
| 100 | 1% + 1.25% of time held | 7.9 | 0.3 | 63 | 130 | 165 | 286 | 83 | 56 | 37 | 2.5 | 0.2 | 71 / 137 / 286 | 3 / 18 |

### The link held: snapshots, server to client, 60 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 0.5 | 0.2 | 0.8 | 2.0 | 52 | 73 | 9.2 | 4.1 | 0 | 0 | 0 | 47 / 72 / 73 | 3 / 4 |
| 30 | 1% + 1.25% of time held | 2.1 | 0.2 | 14 | 47 | 66 | 124 | 50 | 6.5 | 0.3 | 0 | 0 | 47 / 65 / 124 | 3 / 5 |
| 100 | 1.25% of time held | 0.6 | 0.2 | 0.9 | 6.5 | 53 | 70 | 11 | 3.9 | 0 | 0 | 0 | 46 / 65 / 70 | 3 / 5 |
| 100 | 1% + 1.25% of time held | 7.7 | 0.3 | 63 | 121 | 146 | 173 | 80 | 55 | 38 | 1.5 | 0 | 85 / 136 / 173 | 3 / 11 |

### The link held: snapshots, server to client, 30 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 0.5 | 0.2 | 0.8 | 2.8 | 52 | 73 | 6.9 | 1.6 | 0 | 0 | 0 | 42 / 64 / 73 | 2 / 2 |
| 30 | 1% + 1.25% of time held | 2.0 | 0.2 | 2.2 | 62 | 73 | 102 | 31 | 18 | 0.3 | 0 | 0 | 57 / 73 / 102 | 1 / 4 |
| 100 | 1.25% of time held | 0.6 | 0.2 | 0.9 | 5.0 | 53 | 70 | 9.0 | 2.1 | 0 | 0 | 0 | 40 / 67 / 70 | 2 / 3 |
| 100 | 1% + 1.25% of time held | 4.4 | 0.2 | 31 | 101 | 167 | 233 | 35 | 23 | 17 | 0.9 | 0 | 77 / 138 / 233 | 2 / 6 |

### The link held: snapshots, server to client, 20 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| round trip (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 0.6 | 0.2 | 0.8 | 2.6 | 59 | 72 | 4.6 | 2.1 | 0 | 0 | 0 | 48 / 72 / 72 | 1 / 2 |
| 30 | 1% + 1.25% of time held | 2.0 | 0.2 | 1.7 | 77 | 94 | 277 | 19 | 11 | 0.6 | 0.3 | 0.3 | 66 / 94 / 277 | 1 / 3 |
| 100 | 1.25% of time held | 0.7 | 0.2 | 1.0 | 7.9 | 58 | 70 | 7.2 | 2.1 | 0 | 0 | 0 | 42 / 64 / 70 | 1 / 2 |
| 100 | 1% + 1.25% of time held | 5.1 | 0.3 | 33 | 150 | 162 | 252 | 26 | 22 | 16 | 8.7 | 0.3 | 101 / 158 / 252 | 2 / 5 |

### Links like a player’s: inputs, client to server, 60 messages a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| link | round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 0.6 | 0.7 | 1.3 | 1.9 | 30 | 65 | 2.0 | 0.2 | 0 | 0 | 0 | 48 / 64 / 65 | 3 / 6 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 1.5 | 1.6 | 3.1 | 4.6 | 52 | 120 | 7.6 | 4.0 | 0.04 | 0 | 0 | 51 / 69 / 120 | 3 / 7 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 5.2 | 4.2 | 9.2 | 59 | 200 | 422 | 42 | 25 | 2.8 | 1.1 | 0.3 | 55 / 109 / 422 | 3 / 15 |
| wired | 50 | ±1, in order | 0.05% | 0.6 | 0.6 | 1.2 | 1.9 | 19 | 85 | 1.5 | 1.3 | 0 | 0 | 0 | 67 / 83 / 85 | 4 / 5 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 1.6 | 1.6 | 3.1 | 6.6 | 67 | 128 | 8.8 | 6.0 | 0.04 | 0 | 0 | 59 / 75 / 128 | 4 / 8 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 6.1 | 4.3 | 21 | 80 | 186 | 421 | 50 | 34 | 6.7 | 2.3 | 0.2 | 63 / 144 / 421 | 3 / 18 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 10 | 8.6 | 37 | 90 | 125 | 214 | 98 | 45 | 11 | 0.6 | 0 | 46 / 111 / 214 | 3 / 13 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 12 | 8.8 | 49 | 113 | 148 | 295 | 114 | 51 | 31 | 1.6 | 0.07 | 44 / 133 / 295 | 3 / 16 |

### Links like a player’s: snapshots, server to client, 60 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| link | round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 0.6 | 0.6 | 1.2 | 1.9 | 31 | 51 | 2.6 | 0.1 | 0 | 0 | 0 | 47 / 49 / 51 | 3 / 3 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 1.4 | 1.5 | 3.1 | 3.9 | 51 | 79 | 8.4 | 3.2 | 0 | 0 | 0 | 45 / 70 / 79 | 3 / 5 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 4.8 | 3.7 | 9.1 | 59 | 195 | 389 | 43 | 22 | 2.7 | 1.8 | 0.3 | 51 / 121 / 389 | 3 / 12 |
| wired | 50 | ±1, in order | 0.05% | 0.6 | 0.5 | 1.2 | 1.8 | 51 | 76 | 2.6 | 2.2 | 0 | 0 | 0 | 67 / 76 / 76 | 4 / 5 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 1.4 | 1.3 | 3.1 | 14 | 67 | 74 | 9.8 | 6.5 | 0 | 0 | 0 | 63 / 71 / 74 | 4 / 5 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 6.4 | 4.0 | 23 | 88 | 225 | 357 | 54 | 35 | 6.6 | 2.4 | 0.3 | 61 / 142 / 357 | 3 / 17 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 10 | 8.1 | 36 | 87 | 121 | 161 | 91 | 48 | 11 | 0.4 | 0 | 51 / 109 / 161 | 3 / 9 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 13 | 8.8 | 58 | 115 | 168 | 268 | 130 | 58 | 37 | 1.9 | 0.2 | 44 / 131 / 268 | 3 / 16 |

### Links like a player’s: snapshots, server to client, 30 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| link | round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 0.5 | 0.5 | 1.2 | 1.8 | 31 | 65 | 1.4 | 1.0 | 0 | 0 | 0 | 63 / 65 / 65 | 2 / 2 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 1.1 | 1.1 | 3.0 | 3.7 | 65 | 76 | 5.8 | 3.7 | 0 | 0 | 0 | 57 / 70 / 76 | 2 / 3 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 4.2 | 2.9 | 8.1 | 69 | 248 | 560 | 28 | 14 | 3.6 | 0.9 | 0.3 | 51 / 139 / 560 | 2 / 6 |
| wired | 50 | ±1, in order | 0.05% | 0.4 | 0.4 | 1.2 | 1.8 | 50 | 86 | 1.0 | 1.0 | 0 | 0 | 0 | 84 / 86 / 86 | 3 / 3 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 1.0 | 1.0 | 3.1 | 4.0 | 63 | 91 | 5.7 | 2.4 | 0 | 0 | 0 | 46 / 86 / 91 | 2 / 3 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 5.8 | 3.6 | 19 | 89 | 210 | 363 | 34 | 23 | 5.2 | 2.2 | 0.3 | 67 / 158 / 363 | 2 / 7 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 8.7 | 6.7 | 31 | 99 | 128 | 216 | 47 | 32 | 16 | 0.4 | 0 | 76 / 124 / 216 | 2 / 5 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 9.1 | 6.7 | 32 | 115 | 149 | 254 | 44 | 28 | 17 | 1.5 | 0.2 | 70 / 148 / 254 | 2 / 5 |

### Links like a player’s: snapshots, server to client, 20 a second

Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.

| link | round trip (ms) | jitter (ms) | loss | mean | p50 | p95 | p99 | p99.9 | max | stalls/min over 25 ms | stalls/min over 50 ms | stalls/min over 100 ms | stalls/min over 150 ms | stalls/min over 250 ms | stall length: median / p95 / max | messages in the burst after: median / max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 0.4 | 0.4 | 1.2 | 1.7 | 31 | 83 | 1.4 | 0.9 | 0 | 0 | 0 | 80 / 83 / 83 | 2 / 2 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 1.0 | 1.0 | 3.0 | 3.8 | 57 | 86 | 3.4 | 1.5 | 0 | 0 | 0 | 46 / 84 / 86 | 1 / 2 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 4.1 | 2.8 | 8.2 | 78 | 168 | 348 | 22 | 12 | 2.0 | 0.5 | 0.3 | 58 / 141 / 348 | 1 / 3 |
| wired | 50 | ±1, in order | 0.05% | 0.4 | 0.3 | 1.2 | 2.0 | 50 | 103 | 0.9 | 0.8 | 0.5 | 0 | 0 | 101 / 103 / 103 | 2 / 3 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 0.9 | 0.7 | 3.1 | 4.2 | 96 | 104 | 5.4 | 2.9 | 0.8 | 0 | 0 | 51 / 103 / 104 | 1 / 3 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 4.3 | 2.6 | 8.5 | 101 | 160 | 218 | 23 | 18 | 9.2 | 1.4 | 0 | 73 / 154 / 218 | 2 / 5 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 7.1 | 5.0 | 20 | 98 | 137 | 176 | 29 | 18 | 10 | 0.2 | 0 | 65 / 136 / 176 | 2 / 3 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 7.6 | 4.9 | 31 | 114 | 164 | 190 | 32 | 21 | 13 | 3.8 | 0 | 78 / 163 / 190 | 2 / 4 |

## T3. Commands: late, rescued, and the buffer they need

### Each packet lost on its own: commands over a WebSocket

A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.

| round trip (ms) | loss | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | late by, at 33 ms: median / p95 / max (ms) | rescued at 17 ms | rescued at 33 ms | rescued at 50 ms | beyond rescue at 17 ms | beyond rescue at 33 ms | beyond rescue at 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 11 | 13 | 0.004% | 0 | 0 |  | 100% |  |  | 0 | 0 | 0 |
| 20 | 0.1% | 11 | 31 | 0.20% | 0.10% | 0.010% | 13 / 22 / 33 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | 0.5% | 22 | 48 | 1.19% | 0.63% | 0.072% | 12 / 29 / 50 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | 1% | 38 | 63 | 2.50% | 1.32% | 0.23% | 13 / 33 / 248 | 99% | 98% | 92% | 0.027% | 0.023% | 0.019% |
| 20 | 2% | 46 | 66 | 4.55% | 2.46% | 0.47% | 13 / 31 / 69 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | 5% | 142 | 580 | 13% | 7.99% | 3.22% | 13 / 234 / 730 | 93% | 90% | 77% | 0.89% | 0.81% | 0.74% |
| 30 | 0 | 11 | 14 | 0.009% | 0 | 0 |  | 100% |  |  | 0 | 0 | 0 |
| 30 | 0.1% | 11 | 48 | 0.39% | 0.17% | 0.071% | 15 / 39 / 78 | 100% | 100% | 100% | 0 | 0 | 0 |
| 30 | 0.5% | 33 | 58 | 2.48% | 0.98% | 0.39% | 15 / 32 / 57 | 100% | 100% | 100% | 0 | 0 | 0 |
| 30 | 1% | 48 | 72 | 4.37% | 1.75% | 0.71% | 15 / 39 / 73 | 100% | 100% | 100% | 0 | 0 | 0 |
| 30 | 2% | 57 | 95 | 9.30% | 3.89% | 1.70% | 15 / 44 / 324 | 99% | 99% | 97% | 0.053% | 0.048% | 0.044% |
| 30 | 5% | 140 | 348 | 24% | 13% | 7.33% | 22 / 188 / 784 | 97% | 94% | 90% | 0.85% | 0.77% | 0.71% |
| 50 | 0 | 11 | 13 | 0.018% | 0 | 0 |  | 100% |  |  | 0 | 0 | 0 |
| 50 | 0.1% | 12 | 68 | 0.50% | 0.32% | 0.22% | 26 / 44 / 62 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | 0.5% | 51 | 78 | 2.69% | 1.61% | 1.05% | 26 / 47 / 111 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | 1% | 68 | 86 | 5.84% | 3.41% | 2.20% | 25 / 45 / 111 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | 2% | 76 | 120 | 12% | 6.99% | 4.43% | 21 / 59 / 135 | 100% | 100% | 100% | 0.002% | 0 | 0 |
| 50 | 5% | 136 | 362 | 36% | 21% | 14% | 26 / 101 / 417 | 98% | 98% | 97% | 0.63% | 0.53% | 0.47% |
| 100 | 0 | 11 | 14 | 0.010% | 0 | 0 |  | 100% |  |  | 0 | 0 | 0 |
| 100 | 0.1% | 17 | 131 | 1.01% | 0.73% | 0.63% | 56 / 108 / 113 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | 0.5% | 115 | 143 | 5.92% | 3.82% | 3.06% | 51 / 108 / 129 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | 1% | 133 | 194 | 12% | 7.83% | 6.17% | 51 / 110 / 230 | 99% | 99% | 98% | 0.13% | 0.11% | 0.094% |
| 100 | 2% | 143 | 237 | 27% | 17% | 12% | 41 / 110 / 346 | 99% | 99% | 99% | 0.33% | 0.21% | 0.15% |
| 100 | 5% | 213 | 401 | 58% | 40% | 29% | 38 / 146 / 743 | 95% | 95% | 95% | 2.76% | 1.89% | 1.32% |
| 150 | 0 | 11 | 13 | 0.014% | 0 | 0 |  | 100% |  |  | 0 | 0 | 0 |
| 150 | 0.1% | 27 | 188 | 1.28% | 0.91% | 0.77% | 80 / 168 / 179 | 84% | 87% | 94% | 0.20% | 0.12% | 0.049% |
| 150 | 0.5% | 172 | 206 | 9.21% | 5.82% | 4.45% | 68 / 167 / 204 | 87% | 87% | 93% | 1.18% | 0.73% | 0.30% |
| 150 | 1% | 190 | 210 | 21% | 13% | 9.31% | 60 / 165 / 294 | 89% | 89% | 94% | 2.30% | 1.41% | 0.58% |
| 150 | 2% | 210 | 319 | 43% | 28% | 20% | 43 / 170 / 394 | 89% | 89% | 91% | 4.71% | 3.13% | 1.75% |
| 150 | 5% | 344 | 569 | 74% | 58% | 46% | 52 / 227 / 784 | 84% | 83% | 83% | 12% | 9.77% | 7.68% |

### Each packet lost on its own: the same commands as datagrams through the same path, beside the WebSocket

Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.

| round trip (ms) | loss | WebSocket: buffer for 1 in 1000 (ms) | datagrams N = 8 | datagrams, all | late at 17 ms: WebSocket | late at 33 ms: WebSocket | late at 50 ms: WebSocket | late at 17 ms: datagrams N = 8 | late at 33 ms: datagrams N = 8 | late at 50 ms: datagrams N = 8 | never, N = 8 | late at 17 ms: datagrams, all | late at 33 ms: datagrams, all | late at 50 ms: datagrams, all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 13 | 10 | 10 | 0.004% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 20 | 0.1% | 31 | 18 | 18 | 0.20% | 0.10% | 0.010% | 0.12% | 0 | 0 | 0 | 0.12% | 0 | 0 |
| 20 | 0.5% | 48 | 27 | 27 | 1.19% | 0.63% | 0.072% | 0.53% | 0 | 0 | 0 | 0.53% | 0 | 0 |
| 20 | 1% | 63 | 27 | 27 | 2.50% | 1.32% | 0.23% | 1.25% | 0.019% | 0.006% | 0 | 1.25% | 0.019% | 0.006% |
| 20 | 2% | 66 | 28 | 28 | 4.55% | 2.46% | 0.47% | 2.21% | 0.050% | 0 | 0 | 2.21% | 0.050% | 0 |
| 20 | 5% | 580 | 42 | 42 | 13% | 7.99% | 3.22% | 5.87% | 0.23% | 0 | 0 | 5.87% | 0.23% | 0 |
| 30 | 0 | 14 | 10 | 10 | 0.009% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 30 | 0.1% | 48 | 17 | 17 | 0.39% | 0.17% | 0.071% | 0.11% | 0.002% | 0 | 0 | 0.11% | 0.002% | 0 |
| 30 | 0.5% | 58 | 27 | 27 | 2.48% | 0.98% | 0.39% | 0.67% | 0.003% | 0 | 0 | 0.67% | 0.003% | 0 |
| 30 | 1% | 72 | 28 | 28 | 4.37% | 1.75% | 0.71% | 1.33% | 0 | 0 | 0 | 1.33% | 0 | 0 |
| 30 | 2% | 95 | 34 | 34 | 9.30% | 3.89% | 1.70% | 2.76% | 0.10% | 0.025% | 0 | 2.76% | 0.10% | 0.025% |
| 30 | 5% | 348 | 42 | 42 | 24% | 13% | 7.33% | 6.03% | 0.27% | 0 | 0 | 6.03% | 0.27% | 0 |
| 50 | 0 | 13 | 10 | 10 | 0.018% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 50 | 0.1% | 68 | 17 | 17 | 0.50% | 0.32% | 0.22% | 0.11% | 0 | 0 | 0 | 0.11% | 0 | 0 |
| 50 | 0.5% | 78 | 27 | 27 | 2.69% | 1.61% | 1.05% | 0.67% | 0 | 0 | 0 | 0.67% | 0 | 0 |
| 50 | 1% | 86 | 28 | 28 | 5.84% | 3.41% | 2.20% | 1.27% | 0.027% | 0 | 0 | 1.27% | 0.027% | 0 |
| 50 | 2% | 120 | 28 | 28 | 12% | 6.99% | 4.43% | 2.46% | 0.027% | 0 | 0 | 2.46% | 0.027% | 0 |
| 50 | 5% | 362 | 42 | 42 | 36% | 21% | 14% | 5.59% | 0.27% | 0 | 0 | 5.59% | 0.27% | 0 |
| 100 | 0 | 14 | 10 | 10 | 0.010% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 100 | 0.1% | 131 | 17 | 17 | 1.01% | 0.73% | 0.63% | 0.12% | 0.004% | 0.004% | 0 | 0.12% | 0.004% | 0.004% |
| 100 | 0.5% | 143 | 27 | 27 | 5.92% | 3.82% | 3.06% | 0.68% | 0.012% | 0.008% | 0.004% | 0.68% | 0.012% | 0.008% |
| 100 | 1% | 194 | 29 | 29 | 12% | 7.83% | 6.17% | 1.57% | 0.026% | 0 | 0 | 1.57% | 0.026% | 0 |
| 100 | 2% | 237 | 35 | 35 | 27% | 17% | 12% | 3.04% | 0.15% | 0.027% | 0 | 3.04% | 0.15% | 0.027% |
| 100 | 5% | 401 | 43 | 43 | 58% | 40% | 29% | 6.57% | 0.38% | 0.015% | 0 | 6.57% | 0.38% | 0.015% |
| 150 | 0 | 13 | 10 | 10 | 0.014% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 150 | 0.1% | 188 | 18 | 18 | 1.28% | 0.91% | 0.77% | 0.13% | 0.005% | 0 | 0 | 0.13% | 0.005% | 0 |
| 150 | 0.5% | 206 | 27 | 27 | 9.21% | 5.82% | 4.45% | 0.69% | 0.017% | 0 | 0 | 0.69% | 0.017% | 0 |
| 150 | 1% | 210 | 27 | 27 | 21% | 13% | 9.31% | 1.16% | 0.013% | 0 | 0 | 1.16% | 0.013% | 0 |
| 150 | 2% | 319 | 35 | 35 | 43% | 28% | 20% | 2.62% | 0.12% | 0 | 0 | 2.62% | 0.12% | 0 |
| 150 | 5% | 569 | 43 | 43 | 74% | 58% | 46% | 6.00% | 0.38% | 0.036% | 0 | 6.00% | 0.38% | 0.036% |

### Loss in outages: commands over a WebSocket

A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.

| round trip (ms) | loss | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | late by, at 33 ms: median / p95 / max (ms) | rescued at 17 ms | rescued at 33 ms | rescued at 50 ms | beyond rescue at 17 ms | beyond rescue at 33 ms | beyond rescue at 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 12 | 79 | 0.37% | 0.27% | 0.21% | 37 / 90 / 144 | 100% | 100% | 100% | 0.002% | 0 | 0 |
| 20 | 0.5% in outages | 15 | 104 | 0.96% | 0.76% | 0.57% | 31 / 90 / 122 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | 1% in outages | 92 | 267 | 3.33% | 2.82% | 2.24% | 44 / 203 / 343 | 93% | 93% | 92% | 0.22% | 0.20% | 0.18% |
| 20 | 2% in outages | 115 | 267 | 6.97% | 5.79% | 4.47% | 41 / 120 / 338 | 97% | 97% | 97% | 0.21% | 0.17% | 0.15% |
| 20 | 5% in outages | 264 | 497 | 18% | 16% | 13% | 56 / 254 / 785 | 89% | 89% | 88% | 1.91% | 1.78% | 1.60% |
| 30 | 0.1% in outages | 12 | 73 | 0.30% | 0.19% | 0.16% | 41 / 91 / 138 | 100% | 100% | 100% | 0.001% | 0 | 0 |
| 30 | 0.5% in outages | 74 | 147 | 2.15% | 1.67% | 1.43% | 49 / 119 / 163 | 98% | 100% | 100% | 0.035% | 0.007% | 0 |
| 30 | 1% in outages | 96 | 207 | 3.15% | 2.43% | 2.11% | 54 / 154 / 417 | 95% | 95% | 95% | 0.17% | 0.12% | 0.11% |
| 30 | 2% in outages | 135 | 180 | 8.45% | 6.84% | 5.71% | 53 / 126 / 284 | 97% | 99% | 99% | 0.23% | 0.086% | 0.054% |
| 30 | 5% in outages | 208 | 440 | 20% | 17% | 15% | 59 / 206 / 807 | 92% | 93% | 93% | 1.63% | 1.21% | 1.06% |
| 50 | 0.1% in outages | 12 | 95 | 0.42% | 0.29% | 0.24% | 51 / 110 / 143 | 99% | 100% | 100% | 0.005% | 0 | 0 |
| 50 | 0.5% in outages | 80 | 200 | 1.82% | 1.56% | 1.36% | 60 / 185 / 273 | 90% | 92% | 93% | 0.17% | 0.13% | 0.10% |
| 50 | 1% in outages | 93 | 160 | 2.94% | 2.33% | 1.99% | 53 / 124 / 214 | 97% | 98% | 98% | 0.087% | 0.058% | 0.040% |
| 50 | 2% in outages | 187 | 356 | 8.68% | 7.19% | 6.25% | 68 / 217 / 415 | 85% | 85% | 86% | 1.34% | 1.07% | 0.86% |
| 50 | 5% in outages | 354 | 670 | 23% | 19% | 17% | 85 / 323 / 978 | 74% | 73% | 75% | 6.17% | 5.23% | 4.38% |
| 100 | 0.1% in outages | 17 | 176 | 1.00% | 0.86% | 0.78% | 89 / 234 / 436 | 87% | 91% | 92% | 0.13% | 0.080% | 0.061% |
| 100 | 0.5% in outages | 126 | 238 | 2.71% | 2.21% | 1.92% | 85 / 202 / 446 | 86% | 89% | 91% | 0.38% | 0.25% | 0.18% |
| 100 | 1% in outages | 151 | 358 | 5.51% | 4.48% | 3.90% | 78 / 201 / 641 | 89% | 90% | 91% | 0.63% | 0.43% | 0.35% |
| 100 | 2% in outages | 176 | 357 | 11% | 8.36% | 7.11% | 76 / 192 / 508 | 89% | 90% | 91% | 1.24% | 0.85% | 0.65% |
| 100 | 5% in outages | 428 | 772 | 38% | 29% | 24% | 93 / 359 / 1122 | 74% | 71% | 70% | 9.81% | 8.47% | 7.37% |
| 150 | 0.1% in outages | 12 | 201 | 0.63% | 0.56% | 0.52% | 119 / 185 / 205 | 60% | 66% | 78% | 0.25% | 0.19% | 0.11% |
| 150 | 0.5% in outages | 177 | 228 | 3.59% | 2.83% | 2.53% | 110 / 193 / 303 | 67% | 67% | 76% | 1.18% | 0.94% | 0.60% |
| 150 | 1% in outages | 202 | 254 | 5.87% | 4.81% | 4.27% | 118 / 198 / 278 | 63% | 64% | 74% | 2.15% | 1.71% | 1.13% |
| 150 | 2% in outages | 219 | 385 | 14% | 11% | 8.82% | 85 / 227 / 445 | 75% | 73% | 78% | 3.58% | 2.84% | 1.97% |
| 150 | 5% in outages | 695 | 2282 | 42% | 32% | 27% | 117 / 542 / 2457 | 65% | 59% | 59% | 15% | 13% | 11% |

### Loss in outages: the same commands as datagrams through the same path, beside the WebSocket

Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.

| round trip (ms) | loss | WebSocket: buffer for 1 in 1000 (ms) | datagrams N = 8 | datagrams, all | late at 17 ms: WebSocket | late at 33 ms: WebSocket | late at 50 ms: WebSocket | late at 17 ms: datagrams N = 8 | late at 33 ms: datagrams N = 8 | late at 50 ms: datagrams N = 8 | never, N = 8 | late at 17 ms: datagrams, all | late at 33 ms: datagrams, all | late at 50 ms: datagrams, all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 79 | 53 | 53 | 0.37% | 0.27% | 0.21% | 0.25% | 0.19% | 0.12% | 0.041% | 0.25% | 0.19% | 0.12% |
| 20 | 0.5% in outages | 104 | 60 | 60 | 0.96% | 0.76% | 0.57% | 0.59% | 0.39% | 0.18% | 0.036% | 0.59% | 0.39% | 0.18% |
| 20 | 1% in outages | 267 | never | 77 | 3.33% | 2.82% | 2.24% | 2.00% | 1.38% | 0.75% | 0.19% | 2.00% | 1.38% | 0.75% |
| 20 | 2% in outages | 267 | never | 85 | 6.97% | 5.79% | 4.47% | 3.95% | 2.70% | 1.47% | 0.34% | 3.95% | 2.70% | 1.47% |
| 20 | 5% in outages | 497 | never | 99 | 18% | 16% | 13% | 11% | 8.32% | 4.91% | 1.41% | 11% | 8.32% | 4.91% |
| 30 | 0.1% in outages | 73 | 35 | 35 | 0.30% | 0.19% | 0.16% | 0.15% | 0.11% | 0.066% | 0.016% | 0.15% | 0.11% | 0.066% |
| 30 | 0.5% in outages | 147 | never | 93 | 2.15% | 1.67% | 1.43% | 1.29% | 0.96% | 0.59% | 0.24% | 1.29% | 0.96% | 0.59% |
| 30 | 1% in outages | 207 | never | 85 | 3.15% | 2.43% | 2.11% | 1.92% | 1.44% | 0.84% | 0.23% | 1.92% | 1.44% | 0.84% |
| 30 | 2% in outages | 180 | never | 85 | 8.45% | 6.84% | 5.71% | 4.27% | 3.13% | 1.79% | 0.45% | 4.27% | 3.13% | 1.79% |
| 30 | 5% in outages | 440 | never | 93 | 20% | 17% | 15% | 11% | 7.80% | 4.28% | 1.01% | 11% | 7.80% | 4.28% |
| 50 | 0.1% in outages | 95 | 42 | 42 | 0.42% | 0.29% | 0.24% | 0.19% | 0.14% | 0.075% | 0.017% | 0.19% | 0.14% | 0.075% |
| 50 | 0.5% in outages | 200 | never | 78 | 1.82% | 1.56% | 1.36% | 1.07% | 0.81% | 0.46% | 0.12% | 1.07% | 0.81% | 0.46% |
| 50 | 1% in outages | 160 | never | 80 | 2.94% | 2.33% | 1.99% | 1.51% | 1.12% | 0.61% | 0.17% | 1.51% | 1.12% | 0.61% |
| 50 | 2% in outages | 356 | never | 105 | 8.68% | 7.19% | 6.25% | 4.05% | 3.03% | 1.80% | 0.40% | 4.05% | 3.03% | 1.80% |
| 50 | 5% in outages | 670 | never | 153 | 23% | 19% | 17% | 10% | 7.89% | 4.94% | 1.57% | 10% | 7.89% | 4.94% |
| 100 | 0.1% in outages | 176 | 60 | 60 | 1.00% | 0.86% | 0.78% | 0.41% | 0.31% | 0.19% | 0.037% | 0.41% | 0.31% | 0.19% |
| 100 | 0.5% in outages | 238 | never | 78 | 2.71% | 2.21% | 1.92% | 0.95% | 0.71% | 0.43% | 0.15% | 0.95% | 0.71% | 0.43% |
| 100 | 1% in outages | 358 | never | 84 | 5.51% | 4.48% | 3.90% | 1.96% | 1.39% | 0.74% | 0.19% | 1.96% | 1.39% | 0.74% |
| 100 | 2% in outages | 357 | never | 86 | 11% | 8.36% | 7.11% | 3.25% | 2.28% | 1.20% | 0.26% | 3.25% | 2.28% | 1.20% |
| 100 | 5% in outages | 772 | never | 94 | 38% | 29% | 24% | 8.12% | 5.67% | 3.17% | 0.97% | 8.12% | 5.67% | 3.17% |
| 150 | 0.1% in outages | 201 | 48 | 48 | 0.63% | 0.56% | 0.52% | 0.24% | 0.17% | 0.092% | 0.021% | 0.24% | 0.17% | 0.092% |
| 150 | 0.5% in outages | 228 | never | 77 | 3.59% | 2.83% | 2.53% | 1.12% | 0.86% | 0.53% | 0.12% | 1.12% | 0.86% | 0.53% |
| 150 | 1% in outages | 254 | never | 92 | 5.87% | 4.81% | 4.27% | 2.04% | 1.53% | 0.93% | 0.29% | 2.04% | 1.53% | 0.93% |
| 150 | 2% in outages | 385 | never | 76 | 14% | 11% | 8.82% | 2.67% | 1.84% | 0.94% | 0.17% | 2.67% | 1.84% | 0.94% |
| 150 | 5% in outages | 2282 | never | 117 | 42% | 32% | 27% | 11% | 8.00% | 4.73% | 1.40% | 11% | 8.00% | 4.73% |

### Jitter: commands over a WebSocket

A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.

| round trip (ms) | jitter (ms) | loss | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | late by, at 33 ms: median / p95 / max (ms) | rescued at 17 ms | rescued at 33 ms | rescued at 50 ms | beyond rescue at 17 ms | beyond rescue at 33 ms | beyond rescue at 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 13 | 21 | 0.20% | 0.012% | 0.004% | 8.5 / 55 / 55 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±2, in order | 1% | 40 | 63 | 2.84% | 1.37% | 0.30% | 13 / 32 / 58 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±2, overtaking | 0 | 13 | 19 | 0.17% | 0.025% | 0.007% | 16 / 62 / 62 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±2, overtaking | 1% | 44 | 112 | 3.25% | 1.68% | 0.43% | 12 / 104 / 232 | 98% | 97% | 88% | 0.059% | 0.052% | 0.052% |
| 20 | ±10, in order | 0 | 20 | 25 | 19% | 0.037% | 0.010% | 1.3 / 76 / 76 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±10, in order | 1% | 47 | 70 | 21% | 2.04% | 0.80% | 13 / 36 / 95 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±10, overtaking | 0 | 20 | 28 | 9.55% | 0.035% | 0.010% | 3.2 / 69 / 69 | 100% | 100% | 100% | 0 | 0 | 0 |
| 20 | ±10, overtaking | 1% | 41 | 67 | 12% | 1.52% | 0.50% | 12 / 36 / 67 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | ±2, in order | 0 | 14 | 20 | 0.32% | 0.023% | 0.009% | 1.5 / 55 / 55 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | ±2, in order | 1% | 69 | 97 | 5.70% | 3.04% | 2.04% | 27 / 60 / 237 | 100% | 100% | 100% | 0.005% | 0.005% | 0.005% |
| 50 | ±2, overtaking | 0 | 15 | 23 | 0.52% | 0.014% | 0.005% | 7.9 / 18 / 18 | 100% | 100% | 100% | 0 | 0 | 0 |
| 50 | ±2, overtaking | 1% | 75 | 95 | 6.31% | 3.58% | 2.39% | 27 / 59 / 137 | 100% | 100% | 100% | 0.009% | 0 | 0 |
| 50 | ±10, in order | 0 | 20 | 24 | 18% | 0.009% | 0 | 0.5 / 0.5 / 0.5 | 100% | 100% |  | 0 | 0 | 0 |
| 50 | ±10, in order | 1% | 78 | 106 | 21% | 4.20% | 2.71% | 26 / 64 / 201 | 100% | 100% | 100% | 0.015% | 0.010% | 0.010% |
| 50 | ±10, overtaking | 0 | 19 | 26 | 7.70% | 0.021% | 0.012% | 70 / 163 / 163 | 100% | 60% | 100% | 0.008% | 0.008% | 0 |
| 50 | ±10, overtaking | 1% | 84 | 116 | 15% | 4.89% | 3.41% | 30 / 66 / 191 | 100% | 100% | 100% | 0.034% | 0.015% | 0.015% |
| 100 | ±2, in order | 0 | 12 | 21 | 0.14% | 0.021% | 0.005% | 0.6 / 26 / 26 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | ±2, in order | 1% | 132 | 197 | 12% | 7.66% | 6.00% | 49 / 110 / 245 | 99% | 98% | 98% | 0.17% | 0.12% | 0.10% |
| 100 | ±2, overtaking | 0 | 12 | 22 | 0.28% | 0.009% | 0 | 3.8 / 3.8 / 3.8 | 100% | 100% |  | 0 | 0 | 0 |
| 100 | ±2, overtaking | 1% | 141 | 190 | 14% | 8.34% | 6.36% | 51 / 127 / 280 | 98% | 98% | 99% | 0.29% | 0.14% | 0.069% |
| 100 | ±10, in order | 0 | 20 | 23 | 15% | 0.019% | 0.013% | 31 / 50 / 50 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | ±10, in order | 1% | 136 | 201 | 26% | 8.59% | 6.28% | 45 / 117 / 253 | 99% | 99% | 98% | 0.17% | 0.13% | 0.10% |
| 100 | ±10, overtaking | 0 | 19 | 26 | 7.70% | 0.041% | 0.018% | 7.6 / 125 / 125 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | ±10, overtaking | 1% | 156 | 240 | 22% | 11% | 8.24% | 54 / 136 / 308 | 97% | 97% | 98% | 0.64% | 0.30% | 0.18% |
| 100 | ±30, in order | 0 | 39 | 40 | 65% | 12% | 0.016% | 3.0 / 5.9 / 37 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | ±30, in order | 1% | 167 | 216 | 72% | 25% | 10% | 7.4 / 128 / 310 | 99% | 98% | 98% | 1.03% | 0.47% | 0.20% |
| 100 | ±30, overtaking | 0 | 38 | 40 | 35% | 5.59% | 0.020% | 3.1 / 6.1 / 95 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | ±30, overtaking | 1% | 196 | 320 | 47% | 20% | 12% | 35 / 163 / 369 | 95% | 93% | 93% | 2.35% | 1.46% | 0.90% |

### Jitter: the same commands as datagrams through the same path, beside the WebSocket

Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.

| round trip (ms) | jitter (ms) | loss | WebSocket: buffer for 1 in 1000 (ms) | datagrams N = 8 | datagrams, all | late at 17 ms: WebSocket | late at 33 ms: WebSocket | late at 50 ms: WebSocket | late at 17 ms: datagrams N = 8 | late at 33 ms: datagrams N = 8 | late at 50 ms: datagrams N = 8 | never, N = 8 | late at 17 ms: datagrams, all | late at 33 ms: datagrams, all | late at 50 ms: datagrams, all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 21 | 12 | 12 | 0.20% | 0.012% | 0.004% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 20 | ±2, in order | 1% | 63 | 39 | 39 | 2.84% | 1.37% | 0.30% | 1.68% | 0.16% | 0 | 0 | 1.68% | 0.16% | 0 |
| 20 | ±2, overtaking | 0 | 19 | 12 | 12 | 0.17% | 0.025% | 0.007% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 20 | ±2, overtaking | 1% | 112 | 33 | 33 | 3.25% | 1.68% | 0.43% | 1.87% | 0.10% | 0.039% | 0 | 1.87% | 0.10% | 0.039% |
| 20 | ±10, in order | 0 | 25 | 20 | 20 | 19% | 0.037% | 0.010% | 22% | 0 | 0 | 0 | 22% | 0 | 0 |
| 20 | ±10, in order | 1% | 70 | 37 | 37 | 21% | 2.04% | 0.80% | 22% | 0.42% | 0.015% | 0 | 22% | 0.42% | 0.015% |
| 20 | ±10, overtaking | 0 | 28 | 20 | 20 | 9.55% | 0.035% | 0.010% | 8.26% | 0 | 0 | 0 | 8.26% | 0 | 0 |
| 20 | ±10, overtaking | 1% | 67 | 41 | 41 | 12% | 1.52% | 0.50% | 9.67% | 0.35% | 0.030% | 0.015% | 9.67% | 0.35% | 0.030% |
| 50 | ±2, in order | 0 | 20 | 12 | 12 | 0.32% | 0.023% | 0.009% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 50 | ±2, in order | 1% | 97 | 37 | 37 | 5.70% | 3.04% | 2.04% | 1.46% | 0.18% | 0 | 0 | 1.46% | 0.18% | 0 |
| 50 | ±2, overtaking | 0 | 23 | 12 | 12 | 0.52% | 0.014% | 0.005% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 50 | ±2, overtaking | 1% | 95 | 42 | 42 | 6.31% | 3.58% | 2.39% | 1.25% | 0.20% | 0.040% | 0.013% | 1.25% | 0.20% | 0.040% |
| 50 | ±10, in order | 0 | 24 | 20 | 20 | 18% | 0.009% | 0 | 21% | 0 | 0 | 0 | 21% | 0 | 0 |
| 50 | ±10, in order | 1% | 106 | 44 | 44 | 21% | 4.20% | 2.71% | 20% | 0.64% | 0.045% | 0 | 20% | 0.64% | 0.045% |
| 50 | ±10, overtaking | 0 | 26 | 20 | 20 | 7.70% | 0.021% | 0.012% | 7.33% | 0 | 0 | 0 | 7.33% | 0 | 0 |
| 50 | ±10, overtaking | 1% | 116 | 41 | 41 | 15% | 4.89% | 3.41% | 8.58% | 0.44% | 0.044% | 0 | 8.58% | 0.44% | 0.044% |
| 100 | ±2, in order | 0 | 21 | 12 | 12 | 0.14% | 0.021% | 0.005% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 100 | ±2, in order | 1% | 197 | 45 | 45 | 12% | 7.66% | 6.00% | 1.38% | 0.23% | 0.061% | 0 | 1.38% | 0.23% | 0.061% |
| 100 | ±2, overtaking | 0 | 22 | 12 | 12 | 0.28% | 0.009% | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 100 | ±2, overtaking | 1% | 190 | 28 | 28 | 14% | 8.34% | 6.36% | 1.23% | 0.034% | 0.023% | 0 | 1.23% | 0.034% | 0.023% |
| 100 | ±10, in order | 0 | 23 | 20 | 20 | 15% | 0.019% | 0.013% | 18% | 0 | 0 | 0 | 18% | 0 | 0 |
| 100 | ±10, in order | 1% | 201 | 35 | 35 | 26% | 8.59% | 6.28% | 19% | 0.20% | 0 | 0 | 19% | 0.20% | 0 |
| 100 | ±10, overtaking | 0 | 26 | 20 | 20 | 7.70% | 0.041% | 0.018% | 6.88% | 0 | 0 | 0 | 6.88% | 0 | 0 |
| 100 | ±10, overtaking | 1% | 240 | 34 | 34 | 22% | 11% | 8.24% | 7.86% | 0.10% | 0.022% | 0.007% | 7.86% | 0.10% | 0.022% |
| 100 | ±30, in order | 0 | 40 | 40 | 40 | 65% | 12% | 0.016% | 71% | 15% | 0 | 0 | 71% | 15% | 0 |
| 100 | ±30, in order | 1% | 216 | 54 | 54 | 72% | 25% | 10% | 70% | 15% | 0.25% | 0 | 70% | 15% | 0.25% |
| 100 | ±30, overtaking | 0 | 40 | 39 | 39 | 35% | 5.59% | 0.020% | 17% | 1.13% | 0 | 0 | 17% | 1.13% | 0 |
| 100 | ±30, overtaking | 1% | 320 | 40 | 40 | 47% | 20% | 12% | 18% | 1.31% | 0.034% | 0 | 18% | 1.31% | 0.034% |

### The link held: commands over a WebSocket

A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.

| round trip (ms) | loss | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | late by, at 33 ms: median / p95 / max (ms) | rescued at 17 ms | rescued at 33 ms | rescued at 50 ms | beyond rescue at 17 ms | beyond rescue at 33 ms | beyond rescue at 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 13 | 64 | 0.81% | 0.49% | 0.24% | 16 / 40 / 51 | 100% | 100% | 100% | 0 | 0 | 0 |
| 30 | 1% + 1.25% of time held | 55 | 77 | 5.75% | 2.60% | 1.17% | 15 / 41 / 98 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | 1.25% of time held | 12 | 57 | 0.67% | 0.35% | 0.16% | 15 / 40 / 47 | 100% | 100% | 100% | 0 | 0 | 0 |
| 100 | 1% + 1.25% of time held | 132 | 167 | 13% | 8.33% | 6.23% | 43 / 109 / 262 | 99% | 99% | 99% | 0.10% | 0.066% | 0.048% |

### The link held: the same commands as datagrams through the same path, beside the WebSocket

Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.

| round trip (ms) | loss | WebSocket: buffer for 1 in 1000 (ms) | datagrams N = 8 | datagrams, all | late at 17 ms: WebSocket | late at 33 ms: WebSocket | late at 50 ms: WebSocket | late at 17 ms: datagrams N = 8 | late at 33 ms: datagrams N = 8 | late at 50 ms: datagrams N = 8 | never, N = 8 | late at 17 ms: datagrams, all | late at 33 ms: datagrams, all | late at 50 ms: datagrams, all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 64 | 62 | 62 | 0.81% | 0.49% | 0.24% | 0.79% | 0.48% | 0.23% | 0 | 0.79% | 0.48% | 0.23% |
| 30 | 1% + 1.25% of time held | 77 | 63 | 63 | 5.75% | 2.60% | 1.17% | 2.32% | 0.53% | 0.21% | 0 | 2.32% | 0.53% | 0.21% |
| 100 | 1.25% of time held | 57 | 57 | 57 | 0.67% | 0.35% | 0.16% | 0.64% | 0.35% | 0.15% | 0 | 0.64% | 0.35% | 0.15% |
| 100 | 1% + 1.25% of time held | 167 | 65 | 65 | 13% | 8.33% | 6.23% | 2.54% | 0.63% | 0.26% | 0 | 2.54% | 0.63% | 0.26% |

### Links like a player’s: commands over a WebSocket

A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.

| link | round trip (ms) | jitter (ms) | loss | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | late by, at 33 ms: median / p95 / max (ms) | rescued at 17 ms | rescued at 33 ms | rescued at 50 ms | beyond rescue at 17 ms | beyond rescue at 33 ms | beyond rescue at 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 11 | 32 | 0.22% | 0.089% | 0.036% | 15 / 32 / 62 | 100% | 100% | 100% | 0 | 0 | 0 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 13 | 59 | 0.76% | 0.40% | 0.19% | 16 / 40 / 96 | 100% | 100% | 100% | 0 | 0 | 0 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 65 | 200 | 9.12% | 2.90% | 1.75% | 22 / 137 / 397 | 98% | 96% | 94% | 0.15% | 0.12% | 0.10% |
| wired | 50 | ±1, in order | 0.05% | 11 | 34 | 0.17% | 0.10% | 0.066% | 25 / 45 / 61 | 100% | 100% | 100% | 0 | 0 | 0 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 14 | 71 | 0.88% | 0.55% | 0.32% | 21 / 48 / 103 | 100% | 100% | 100% | 0 | 0 | 0 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 86 | 190 | 11% | 4.14% | 2.82% | 29 / 122 / 397 | 99% | 97% | 97% | 0.16% | 0.11% | 0.082% |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 95 | 130 | 33% | 6.60% | 4.09% | 25 / 78 / 189 | 100% | 100% | 100% | 0.033% | 0.019% | 0.006% |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 119 | 156 | 35% | 8.36% | 5.55% | 31 / 100 / 271 | 100% | 100% | 99% | 0.064% | 0.040% | 0.030% |

### Links like a player’s: the same commands as datagrams through the same path, beside the WebSocket

Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.

| link | round trip (ms) | jitter (ms) | loss | WebSocket: buffer for 1 in 1000 (ms) | datagrams N = 8 | datagrams, all | late at 17 ms: WebSocket | late at 33 ms: WebSocket | late at 50 ms: WebSocket | late at 17 ms: datagrams N = 8 | late at 33 ms: datagrams N = 8 | late at 50 ms: datagrams N = 8 | never, N = 8 | late at 17 ms: datagrams, all | late at 33 ms: datagrams, all | late at 50 ms: datagrams, all |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 32 | 11 | 11 | 0.22% | 0.089% | 0.036% | 0.044% | 0 | 0 | 0 | 0.044% | 0 | 0 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 59 | 49 | 49 | 0.76% | 0.40% | 0.19% | 0.41% | 0.18% | 0.090% | 0 | 0.41% | 0.18% | 0.090% |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 200 | 71 | 71 | 9.12% | 2.90% | 1.75% | 8.22% | 1.11% | 0.50% | 0.042% | 8.22% | 1.11% | 0.50% |
| wired | 50 | ±1, in order | 0.05% | 34 | 11 | 11 | 0.17% | 0.10% | 0.066% | 0.046% | 0 | 0 | 0 | 0.046% | 0 | 0 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 71 | 53 | 53 | 0.88% | 0.55% | 0.32% | 0.51% | 0.24% | 0.12% | 0 | 0.51% | 0.24% | 0.12% |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 190 | 73 | 73 | 11% | 4.14% | 2.82% | 8.10% | 1.34% | 0.64% | 0.053% | 8.10% | 1.34% | 0.64% |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 130 | 65 | 65 | 33% | 6.60% | 4.09% | 31% | 1.20% | 0.37% | 0 | 31% | 1.20% | 0.37% |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 156 | 68 | 68 | 35% | 8.36% | 5.55% | 31% | 1.21% | 0.40% | 0 | 31% | 1.21% | 0.40% |

## T4. Snapshots: how stale, and how often nothing new

### Each packet lost on its own: the newest snapshot a client holds, 60 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 17 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 8.5 | 16 | 17 | 24 | 0 | 22 | 8.5 | 16 | 17 | 19 | 0 | 19 |
| 20 | 0.1% | 8.6 | 16 | 17 | 55 | 0 | 55 | 8.5 | 16 | 17 | 34 | 0 | 34 |
| 20 | 0.5% | 8.7 | 16 | 26 | 69 | 0 | 66 | 8.5 | 16 | 17 | 35 | 0 | 35 |
| 20 | 1% | 8.8 | 17 | 36 | 90 | 0 | 90 | 8.6 | 16 | 19 | 63 | 0 | 51 |
| 20 | 2% | 9.2 | 23 | 49 | 292 | 0 | 72 | 8.8 | 17 | 26 | 50 | 0 | 50 |
| 20 | 5% | 10 | 45 | 210 | 765 | 0.4 | 282 | 8.9 | 18 | 31 | 64 | 0 | 51 |
| 30 | 0 | 8.6 | 16 | 17 | 27 | 0 | 21 | 8.5 | 16 | 17 | 19 | 0 | 19 |
| 30 | 0.1% | 8.5 | 16 | 18 | 66 | 0 | 64 | 8.5 | 16 | 17 | 34 | 0 | 34 |
| 30 | 0.5% | 8.8 | 17 | 39 | 95 | 0 | 66 | 8.5 | 16 | 17 | 35 | 0 | 35 |
| 30 | 1% | 9.1 | 18 | 48 | 113 | 0 | 64 | 8.6 | 16 | 18 | 48 | 0 | 35 |
| 30 | 2% | 9.7 | 30 | 60 | 125 | 0.4 | 110 | 8.7 | 16 | 25 | 51 | 0 | 50 |
| 30 | 5% | 13 | 72 | 640 | 1770 | 2.3 | 307 | 8.9 | 17 | 30 | 66 | 0 | 66 |
| 50 | 0 | 8.6 | 16 | 17 | 28 | 0 | 21 | 8.5 | 16 | 17 | 19 | 0 | 19 |
| 50 | 0.1% | 8.6 | 16 | 18 | 85 | 0 | 84 | 8.5 | 16 | 17 | 35 | 0 | 35 |
| 50 | 0.5% | 8.7 | 17 | 49 | 100 | 0 | 85 | 8.5 | 16 | 17 | 48 | 0 | 49 |
| 50 | 1% | 9.1 | 23 | 70 | 162 | 0 | 99 | 8.6 | 16 | 18 | 34 | 0 | 35 |
| 50 | 2% | 9.6 | 42 | 78 | 150 | 0.9 | 150 | 8.6 | 16 | 26 | 50 | 0 | 50 |
| 50 | 5% | 14 | 84 | 172 | 409 | 8.4 | 168 | 8.9 | 18 | 30 | 52 | 0 | 51 |
| 100 | 0 | 8.6 | 16 | 17 | 23 | 0 | 22 | 8.5 | 16 | 17 | 18 | 0 | 19 |
| 100 | 0.1% | 8.6 | 16 | 18 | 150 | 0.9 | 151 | 8.5 | 16 | 17 | 35 | 0 | 35 |
| 100 | 0.5% | 9.1 | 26 | 122 | 267 | 2.2 | 150 | 8.6 | 16 | 17 | 51 | 0 | 51 |
| 100 | 1% | 9.9 | 70 | 135 | 235 | 1.8 | 148 | 8.5 | 16 | 19 | 35 | 0 | 35 |
| 100 | 2% | 11 | 102 | 142 | 315 | 6.1 | 150 | 8.6 | 16 | 25 | 50 | 0 | 51 |
| 100 | 5% | 39 | 239 | 885 | 1068 | 12 | 216 | 9.0 | 18 | 30 | 51 | 0 | 51 |
| 150 | 0 | 8.5 | 16 | 17 | 24 | 0 | 21 | 8.4 | 16 | 17 | 19 | 0 | 19 |
| 150 | 0.1% | 8.6 | 16 | 23 | 215 | 0.2 | 199 | 8.4 | 16 | 17 | 35 | 0 | 35 |
| 150 | 0.5% | 10 | 71 | 184 | 431 | 3.7 | 229 | 8.5 | 16 | 17 | 35 | 0 | 35 |
| 150 | 1% | 11 | 113 | 192 | 309 | 5.9 | 217 | 8.6 | 16 | 18 | 35 | 0 | 34 |
| 150 | 2% | 17 | 174 | 234 | 520 | 14 | 251 | 8.7 | 16 | 25 | 51 | 0 | 51 |
| 150 | 5% | 111 | 676 | 983 | 1280 | 71 | 334 | 9.0 | 17 | 31 | 51 | 0 | 51 |

### Each packet lost on its own: the newest snapshot a client holds, 30 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 33 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 17 | 32 | 34 | 44 | 0 | 37 | 17 | 32 | 33 | 35 | 0 | 35 |
| 20 | 0.1% | 17 | 32 | 34 | 91 | 0 | 89 | 16 | 32 | 33 | 68 | 0 | 67 |
| 20 | 0.5% | 17 | 32 | 35 | 282 | 0 | 88 | 17 | 32 | 34 | 68 | 0 | 68 |
| 20 | 1% | 17 | 32 | 56 | 314 | 0 | 88 | 17 | 32 | 39 | 100 | 0 | 100 |
| 20 | 2% | 18 | 34 | 78 | 316 | 0.4 | 316 | 17 | 33 | 53 | 100 | 0 | 100 |
| 20 | 5% | 20 | 75 | 278 | 807 | 5.2 | 292 | 18 | 35 | 62 | 114 | 0 | 101 |
| 30 | 0 | 17 | 32 | 34 | 43 | 0 | 39 | 17 | 32 | 33 | 35 | 0 | 35 |
| 30 | 0.1% | 17 | 32 | 34 | 100 | 0 | 100 | 17 | 32 | 33 | 68 | 0 | 68 |
| 30 | 0.5% | 17 | 32 | 50 | 132 | 0 | 98 | 17 | 32 | 34 | 68 | 0 | 68 |
| 30 | 1% | 17 | 33 | 61 | 300 | 0 | 98 | 17 | 32 | 35 | 67 | 0 | 68 |
| 30 | 2% | 18 | 44 | 90 | 340 | 0.4 | 340 | 17 | 33 | 52 | 99 | 0 | 100 |
| 30 | 5% | 20 | 78 | 216 | 344 | 2.7 | 336 | 18 | 35 | 61 | 134 | 0 | 101 |
| 50 | 0 | 17 | 32 | 34 | 41 | 0 | 37 | 16 | 32 | 33 | 35 | 0 | 35 |
| 50 | 0.1% | 17 | 32 | 34 | 118 | 0.1 | 117 | 17 | 32 | 33 | 67 | 0 | 67 |
| 50 | 0.5% | 17 | 32 | 53 | 126 | 1.4 | 117 | 17 | 32 | 34 | 68 | 0 | 67 |
| 50 | 1% | 18 | 34 | 96 | 409 | 6.9 | 119 | 17 | 32 | 38 | 81 | 0 | 68 |
| 50 | 2% | 19 | 54 | 108 | 383 | 11 | 141 | 17 | 32 | 53 | 100 | 0 | 101 |
| 50 | 5% | 22 | 98 | 147 | 410 | 29 | 201 | 17 | 34 | 61 | 101 | 0 | 101 |
| 100 | 0 | 16 | 32 | 33 | 39 | 0 | 37 | 16 | 31 | 33 | 35 | 0 | 35 |
| 100 | 0.1% | 17 | 32 | 34 | 168 | 0.2 | 166 | 16 | 31 | 33 | 94 | 0 | 69 |
| 100 | 0.5% | 17 | 33 | 102 | 200 | 1.1 | 168 | 16 | 32 | 34 | 79 | 0 | 68 |
| 100 | 1% | 18 | 58 | 144 | 300 | 2.4 | 168 | 16 | 32 | 39 | 68 | 0 | 67 |
| 100 | 2% | 19 | 74 | 150 | 281 | 1.8 | 168 | 17 | 32 | 53 | 67 | 0 | 68 |
| 100 | 5% | 25 | 152 | 226 | 447 | 12 | 237 | 18 | 36 | 62 | 114 | 0 | 68 |
| 150 | 0 | 16 | 32 | 33 | 45 | 0 | 38 | 16 | 31 | 33 | 35 | 0 | 35 |
| 150 | 0.1% | 17 | 32 | 37 | 234 | 0.2 | 230 | 16 | 31 | 33 | 68 | 0 | 67 |
| 150 | 0.5% | 18 | 35 | 159 | 248 | 1.4 | 228 | 17 | 32 | 34 | 68 | 0 | 67 |
| 150 | 1% | 19 | 87 | 198 | 250 | 3.2 | 232 | 17 | 32 | 34 | 68 | 0 | 69 |
| 150 | 2% | 23 | 158 | 226 | 440 | 12 | 286 | 17 | 32 | 50 | 68 | 0 | 68 |
| 150 | 5% | 42 | 247 | 409 | 749 | 38 | 348 | 18 | 34 | 61 | 102 | 0 | 101 |

### Each packet lost on its own: the newest snapshot a client holds, 20 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 50 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 25 | 48 | 50 | 55 | 0 | 55 | 25 | 47 | 50 | 51 | 0 | 51 |
| 20 | 0.1% | 25 | 47 | 50 | 122 | 0 | 79 | 25 | 47 | 50 | 101 | 0 | 101 |
| 20 | 0.5% | 25 | 48 | 51 | 172 | 2.2 | 122 | 25 | 47 | 50 | 101 | 0 | 101 |
| 20 | 1% | 26 | 48 | 70 | 121 | 5.3 | 122 | 26 | 48 | 61 | 101 | 0 | 101 |
| 20 | 2% | 26 | 49 | 92 | 148 | 6.9 | 127 | 26 | 49 | 78 | 101 | 0 | 101 |
| 20 | 5% | 28 | 87 | 247 | 845 | 17 | 357 | 26 | 51 | 93 | 150 | 3.0 | 151 |
| 30 | 0 | 25 | 47 | 50 | 55 | 0 | 54 | 24 | 47 | 50 | 51 | 0 | 52 |
| 30 | 0.1% | 25 | 47 | 50 | 133 | 0.4 | 131 | 25 | 47 | 50 | 101 | 0 | 101 |
| 30 | 0.5% | 26 | 48 | 59 | 131 | 1.9 | 131 | 25 | 47 | 50 | 101 | 0 | 102 |
| 30 | 1% | 25 | 49 | 84 | 164 | 4.1 | 132 | 25 | 48 | 57 | 101 | 0 | 101 |
| 30 | 2% | 27 | 50 | 106 | 371 | 7.8 | 132 | 26 | 48 | 73 | 150 | 0.9 | 150 |
| 30 | 5% | 28 | 93 | 244 | 376 | 14 | 181 | 26 | 51 | 92 | 163 | 1.4 | 150 |
| 50 | 0 | 25 | 47 | 50 | 57 | 0 | 54 | 25 | 47 | 50 | 51 | 0 | 52 |
| 50 | 0.1% | 25 | 47 | 50 | 150 | 0.1 | 148 | 24 | 47 | 50 | 100 | 0 | 52 |
| 50 | 0.5% | 26 | 48 | 57 | 151 | 2.6 | 151 | 25 | 48 | 50 | 101 | 0 | 100 |
| 50 | 1% | 26 | 49 | 96 | 168 | 3.2 | 151 | 25 | 48 | 54 | 147 | 0 | 100 |
| 50 | 2% | 27 | 68 | 128 | 199 | 7.9 | 159 | 25 | 48 | 78 | 200 | 0 | 101 |
| 50 | 5% | 30 | 125 | 322 | 979 | 18 | 250 | 26 | 52 | 93 | 151 | 0.9 | 150 |
| 100 | 0 | 25 | 47 | 50 | 56 | 0 | 55 | 25 | 47 | 50 | 51 | 0 | 52 |
| 100 | 0.1% | 25 | 48 | 50 | 207 | 0.3 | 200 | 25 | 47 | 50 | 101 | 0 | 101 |
| 100 | 0.5% | 26 | 48 | 110 | 201 | 0.5 | 200 | 25 | 47 | 50 | 101 | 0 | 101 |
| 100 | 1% | 25 | 48 | 114 | 201 | 1.8 | 201 | 25 | 47 | 51 | 101 | 0 | 101 |
| 100 | 2% | 27 | 92 | 177 | 310 | 0 | 98 | 25 | 48 | 78 | 145 | 0 | 101 |
| 100 | 5% | 34 | 169 | 263 | 679 | 7.5 | 216 | 26 | 53 | 93 | 151 | 1.1 | 150 |
| 150 | 0 | 25 | 47 | 50 | 58 | 0 | 54 | 25 | 47 | 50 | 51 | 0 | 52 |
| 150 | 0.1% | 25 | 48 | 51 | 250 | 0 | 65 | 25 | 47 | 50 | 101 | 0 | 101 |
| 150 | 0.5% | 26 | 49 | 161 | 252 | 0.5 | 252 | 25 | 47 | 50 | 101 | 0 | 101 |
| 150 | 1% | 27 | 82 | 211 | 309 | 3.6 | 251 | 25 | 48 | 51 | 150 | 0 | 101 |
| 150 | 2% | 28 | 140 | 231 | 453 | 5.3 | 251 | 25 | 48 | 80 | 150 | 0 | 102 |
| 150 | 5% | 38 | 220 | 312 | 508 | 21 | 505 | 26 | 51 | 91 | 201 | 0.4 | 201 |

### Loss in outages: the newest snapshot a client holds, 60 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 17 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 8.5 | 16 | 17 | 202 | 0 | 104 | 8.4 | 16 | 17 | 101 | 0 | 101 |
| 20 | 0.5% in outages | 8.6 | 16 | 18 | 144 | 0.5 | 135 | 8.5 | 16 | 17 | 101 | 0 | 101 |
| 20 | 1% in outages | 8.7 | 17 | 80 | 373 | 3.2 | 139 | 8.5 | 16 | 34 | 100 | 0 | 100 |
| 20 | 2% in outages | 9.1 | 30 | 104 | 374 | 11 | 374 | 8.7 | 17 | 52 | 116 | 0.5 | 117 |
| 20 | 5% in outages | 10 | 93 | 269 | 480 | 10 | 138 | 9.2 | 39 | 71 | 146 | 0 | 101 |
| 30 | 0.1% in outages | 8.5 | 16 | 17 | 131 | 0 | 99 | 8.4 | 16 | 17 | 97 | 0 | 66 |
| 30 | 0.5% in outages | 8.7 | 16 | 51 | 178 | 1.1 | 145 | 8.5 | 16 | 18 | 100 | 0 | 100 |
| 30 | 1% in outages | 8.7 | 17 | 74 | 276 | 1.5 | 150 | 8.5 | 16 | 36 | 101 | 0 | 101 |
| 30 | 2% in outages | 9.2 | 45 | 129 | 319 | 5.2 | 188 | 8.7 | 17 | 56 | 100 | 0 | 100 |
| 30 | 5% in outages | 10 | 110 | 202 | 553 | 7.0 | 282 | 9.1 | 36 | 65 | 106 | 0 | 101 |
| 50 | 0.1% in outages | 8.6 | 16 | 17 | 163 | 0.8 | 159 | 8.5 | 16 | 17 | 83 | 0 | 83 |
| 50 | 0.5% in outages | 8.7 | 16 | 44 | 260 | 0.7 | 133 | 8.5 | 16 | 18 | 97 | 0 | 84 |
| 50 | 1% in outages | 8.7 | 17 | 78 | 244 | 1.6 | 223 | 8.5 | 16 | 24 | 84 | 0 | 85 |
| 50 | 2% in outages | 9.3 | 54 | 179 | 398 | 2.4 | 239 | 8.7 | 17 | 55 | 146 | 0 | 83 |
| 50 | 5% in outages | 11 | 190 | 368 | 530 | 8.1 | 244 | 9.1 | 36 | 73 | 168 | 0 | 101 |
| 100 | 0.1% in outages | 8.6 | 16 | 21 | 477 | 0.5 | 184 | 8.5 | 16 | 17 | 99 | 0 | 100 |
| 100 | 0.5% in outages | 8.8 | 17 | 130 | 469 | 1.4 | 470 | 8.6 | 16 | 17 | 100 | 0 | 101 |
| 100 | 1% in outages | 9.0 | 22 | 146 | 464 | 2.4 | 184 | 8.6 | 16 | 36 | 146 | 0 | 100 |
| 100 | 2% in outages | 9.6 | 90 | 186 | 389 | 8.3 | 193 | 8.8 | 17 | 48 | 101 | 0 | 101 |
| 100 | 5% in outages | 15 | 616 | 1321 | 1893 | 12 | 372 | 9.1 | 32 | 69 | 144 | 0 | 100 |
| 150 | 0.1% in outages | 8.6 | 16 | 18 | 236 | 0.5 | 217 | 8.5 | 16 | 17 | 84 | 0 | 84 |
| 150 | 0.5% in outages | 8.8 | 17 | 141 | 259 | 1.3 | 234 | 8.5 | 16 | 18 | 100 | 0 | 101 |
| 150 | 1% in outages | 8.9 | 21 | 173 | 296 | 0.8 | 233 | 8.5 | 16 | 31 | 100 | 0 | 100 |
| 150 | 2% in outages | 10 | 122 | 228 | 485 | 4.2 | 233 | 8.6 | 16 | 44 | 101 | 0 | 101 |
| 150 | 5% in outages | 16 | 1864 | 2655 | 3413 | 12 | 300 | 9.3 | 35 | 67 | 180 | 0 | 100 |

### Loss in outages: the newest snapshot a client holds, 30 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 33 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 16 | 32 | 34 | 204 | 0.6 | 121 | 16 | 31 | 33 | 101 | 0 | 101 |
| 20 | 0.5% in outages | 17 | 32 | 34 | 151 | 1.1 | 151 | 16 | 32 | 34 | 133 | 0.3 | 133 |
| 20 | 1% in outages | 17 | 33 | 87 | 364 | 3.2 | 154 | 17 | 32 | 50 | 133 | 0 | 101 |
| 20 | 2% in outages | 18 | 41 | 122 | 395 | 11 | 396 | 17 | 33 | 70 | 135 | 2.0 | 134 |
| 20 | 5% in outages | 20 | 99 | 270 | 846 | 11 | 174 | 18 | 51 | 87 | 146 | 2.0 | 134 |
| 30 | 0.1% in outages | 16 | 32 | 34 | 152 | 0 | 99 | 16 | 31 | 33 | 130 | 0 | 66 |
| 30 | 0.5% in outages | 17 | 32 | 62 | 220 | 1.1 | 220 | 17 | 32 | 34 | 134 | 0.4 | 135 |
| 30 | 1% in outages | 17 | 33 | 79 | 298 | 1.5 | 144 | 16 | 32 | 48 | 135 | 0 | 101 |
| 30 | 2% in outages | 18 | 49 | 121 | 205 | 5.2 | 177 | 17 | 33 | 70 | 133 | 0.6 | 132 |
| 30 | 5% in outages | 20 | 98 | 194 | 1008 | 6.3 | 169 | 18 | 51 | 87 | 162 | 0.8 | 133 |
| 50 | 0.1% in outages | 16 | 32 | 34 | 396 | 0.6 | 176 | 16 | 31 | 33 | 101 | 0 | 100 |
| 50 | 0.5% in outages | 17 | 32 | 49 | 230 | 1.5 | 153 | 16 | 32 | 34 | 100 | 0 | 100 |
| 50 | 1% in outages | 17 | 33 | 83 | 294 | 3.9 | 184 | 16 | 32 | 35 | 101 | 0 | 101 |
| 50 | 2% in outages | 18 | 55 | 154 | 330 | 4.0 | 290 | 17 | 33 | 64 | 164 | 0 | 101 |
| 50 | 5% in outages | 21 | 162 | 363 | 981 | 11 | 290 | 18 | 49 | 91 | 168 | 2.4 | 166 |
| 100 | 0.1% in outages | 17 | 32 | 36 | 264 | 0.5 | 200 | 16 | 31 | 33 | 133 | 0 | 100 |
| 100 | 0.5% in outages | 17 | 32 | 112 | 298 | 1.0 | 294 | 16 | 32 | 34 | 113 | 0 | 101 |
| 100 | 1% in outages | 18 | 34 | 150 | 443 | 1.4 | 201 | 17 | 32 | 49 | 146 | 0 | 101 |
| 100 | 2% in outages | 19 | 98 | 208 | 666 | 7.8 | 201 | 17 | 33 | 61 | 127 | 0 | 101 |
| 100 | 5% in outages | 25 | 298 | 572 | 893 | 11 | 369 | 18 | 47 | 90 | 200 | 1.6 | 200 |
| 150 | 0.1% in outages | 17 | 32 | 34 | 258 | 0.5 | 234 | 16 | 31 | 33 | 100 | 0 | 100 |
| 150 | 0.5% in outages | 17 | 33 | 146 | 298 | 1.3 | 249 | 17 | 32 | 34 | 131 | 0 | 101 |
| 150 | 1% in outages | 17 | 39 | 185 | 312 | 0.8 | 251 | 16 | 32 | 44 | 134 | 0 | 101 |
| 150 | 2% in outages | 20 | 122 | 231 | 524 | 2.6 | 250 | 17 | 32 | 60 | 134 | 0.5 | 133 |
| 150 | 5% in outages | 27 | 359 | 884 | 1453 | 11 | 343 | 18 | 46 | 85 | 197 | 0 | 101 |

### Loss in outages: the newest snapshot a client holds, 20 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 50 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0.1% in outages | 25 | 47 | 50 | 220 | 0.4 | 171 | 25 | 47 | 50 | 150 | 0.4 | 150 |
| 20 | 0.5% in outages | 25 | 48 | 51 | 186 | 1.9 | 186 | 24 | 47 | 50 | 149 | 0.3 | 149 |
| 20 | 1% in outages | 25 | 49 | 101 | 382 | 4.7 | 190 | 25 | 48 | 70 | 200 | 0.9 | 151 |
| 20 | 2% in outages | 26 | 50 | 114 | 197 | 11 | 197 | 25 | 49 | 84 | 151 | 2.0 | 151 |
| 20 | 5% in outages | 29 | 104 | 214 | 414 | 12 | 221 | 27 | 67 | 115 | 250 | 4.1 | 199 |
| 30 | 0.1% in outages | 25 | 47 | 50 | 131 | 0.4 | 131 | 25 | 47 | 50 | 100 | 0 | 99 |
| 30 | 0.5% in outages | 25 | 48 | 75 | 212 | 1.5 | 180 | 24 | 47 | 51 | 148 | 0 | 101 |
| 30 | 1% in outages | 26 | 48 | 91 | 297 | 1.9 | 130 | 25 | 48 | 61 | 149 | 0.4 | 148 |
| 30 | 2% in outages | 26 | 57 | 133 | 211 | 8.4 | 212 | 25 | 49 | 87 | 151 | 1.9 | 151 |
| 30 | 5% in outages | 28 | 106 | 176 | 470 | 7.8 | 212 | 26 | 64 | 98 | 151 | 0.8 | 150 |
| 50 | 0.1% in outages | 25 | 47 | 50 | 405 | 0.8 | 150 | 25 | 47 | 50 | 101 | 0 | 101 |
| 50 | 0.5% in outages | 25 | 48 | 70 | 247 | 0.4 | 151 | 25 | 47 | 50 | 149 | 0.4 | 149 |
| 50 | 1% in outages | 25 | 48 | 95 | 207 | 3.3 | 157 | 25 | 48 | 51 | 150 | 0 | 101 |
| 50 | 2% in outages | 26 | 63 | 156 | 398 | 4.0 | 201 | 25 | 49 | 82 | 197 | 0 | 101 |
| 50 | 5% in outages | 29 | 158 | 411 | 991 | 8.9 | 202 | 26 | 66 | 121 | 198 | 4.9 | 151 |
| 100 | 0.1% in outages | 24 | 48 | 51 | 577 | 0.5 | 200 | 24 | 47 | 50 | 150 | 0 | 101 |
| 100 | 0.5% in outages | 26 | 48 | 124 | 294 | 1.0 | 294 | 25 | 47 | 50 | 150 | 0 | 102 |
| 100 | 1% in outages | 26 | 50 | 165 | 476 | 1.0 | 201 | 25 | 48 | 66 | 199 | 0 | 101 |
| 100 | 2% in outages | 27 | 104 | 206 | 548 | 4.4 | 251 | 25 | 49 | 82 | 151 | 1.7 | 151 |
| 100 | 5% in outages | 35 | 269 | 727 | 1409 | 9.3 | 371 | 27 | 61 | 98 | 200 | 2.6 | 200 |
| 150 | 0.1% in outages | 25 | 47 | 50 | 297 | 0.2 | 249 | 25 | 47 | 50 | 147 | 0 | 102 |
| 150 | 0.5% in outages | 26 | 49 | 157 | 300 | 1.0 | 251 | 25 | 47 | 51 | 151 | 0.3 | 150 |
| 150 | 1% in outages | 26 | 50 | 191 | 315 | 0.4 | 251 | 25 | 47 | 56 | 150 | 0.4 | 150 |
| 150 | 2% in outages | 27 | 131 | 263 | 519 | 3.1 | 251 | 25 | 48 | 79 | 151 | 1.0 | 151 |
| 150 | 5% in outages | 36 | 426 | 2072 | 2483 | 12 | 300 | 27 | 62 | 97 | 197 | 0.9 | 150 |

### Jitter: the newest snapshot a client holds, 60 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 17 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 8.9 | 17 | 18 | 143 | 0 | 28 | 9.0 | 17 | 18 | 104 | 0 | 21 |
| 20 | ±2, in order | 1% | 9.1 | 17 | 34 | 161 | 0 | 58 | 9.1 | 17 | 20 | 161 | 0 | 36 |
| 20 | ±2, overtaking | 0 | 8.6 | 16 | 18 | 54 | 0 | 25 | 8.5 | 16 | 18 | 33 | 0 | 22 |
| 20 | ±2, overtaking | 1% | 9.0 | 18 | 41 | 62 | 0 | 58 | 8.5 | 16 | 20 | 36 | 0 | 37 |
| 20 | ±10, in order | 0 | 12 | 23 | 26 | 55 | 0 | 35 | 13 | 24 | 27 | 55 | 0 | 36 |
| 20 | ±10, in order | 1% | 12 | 25 | 47 | 181 | 0 | 69 | 13 | 24 | 28 | 181 | 0 | 43 |
| 20 | ±10, overtaking | 0 | 8.9 | 22 | 26 | 72 | 0 | 37 | 8.5 | 22 | 25 | 43 | 0 | 36 |
| 20 | ±10, overtaking | 1% | 9.3 | 24 | 43 | 226 | 0 | 85 | 8.6 | 22 | 27 | 56 | 0 | 61 |
| 50 | ±2, in order | 0 | 9.0 | 17 | 19 | 55 | 0 | 28 | 9.1 | 17 | 18 | 44 | 0 | 21 |
| 50 | ±2, in order | 1% | 9.2 | 19 | 63 | 100 | 0 | 99 | 9.0 | 17 | 20 | 60 | 0 | 48 |
| 50 | ±2, overtaking | 0 | 8.6 | 16 | 18 | 37 | 0 | 30 | 8.4 | 16 | 18 | 45 | 0 | 22 |
| 50 | ±2, overtaking | 1% | 9.1 | 19 | 72 | 121 | 1.8 | 110 | 8.6 | 16 | 20 | 36 | 0 | 37 |
| 50 | ±10, in order | 0 | 12 | 24 | 27 | 320 | 0 | 36 | 13 | 24 | 27 | 320 | 0 | 37 |
| 50 | ±10, in order | 1% | 13 | 32 | 79 | 170 | 0 | 104 | 13 | 24 | 30 | 90 | 0 | 40 |
| 50 | ±10, overtaking | 0 | 8.9 | 22 | 25 | 282 | 0 | 37 | 8.5 | 21 | 25 | 48 | 0 | 37 |
| 50 | ±10, overtaking | 1% | 9.9 | 42 | 84 | 119 | 5.1 | 118 | 8.5 | 22 | 26 | 56 | 0 | 48 |
| 100 | ±2, in order | 0 | 9.1 | 17 | 19 | 53 | 0 | 29 | 9.2 | 17 | 19 | 126 | 0 | 21 |
| 100 | ±2, in order | 1% | 10 | 55 | 130 | 163 | 15 | 155 | 9.2 | 17 | 21 | 54 | 0 | 36 |
| 100 | ±2, overtaking | 0 | 8.6 | 16 | 18 | 46 | 0 | 30 | 8.5 | 16 | 18 | 28 | 0 | 22 |
| 100 | ±2, overtaking | 1% | 11 | 90 | 141 | 199 | 18 | 185 | 8.5 | 16 | 19 | 36 | 0 | 36 |
| 100 | ±10, in order | 0 | 12 | 23 | 26 | 62 | 0 | 37 | 13 | 23 | 26 | 69 | 0 | 36 |
| 100 | ±10, in order | 1% | 14 | 76 | 142 | 291 | 11 | 279 | 13 | 24 | 27 | 76 | 0 | 53 |
| 100 | ±10, overtaking | 0 | 8.7 | 21 | 25 | 55 | 0 | 45 | 8.6 | 21 | 25 | 49 | 0 | 37 |
| 100 | ±10, overtaking | 1% | 11 | 96 | 157 | 297 | 14 | 195 | 8.8 | 22 | 25 | 58 | 0 | 61 |
| 100 | ±30, in order | 0 | 24 | 40 | 44 | 138 | 0 | 61 | 26 | 41 | 45 | 138 | 0 | 59 |
| 100 | ±30, in order | 1% | 27 | 109 | 174 | 325 | 11 | 250 | 25 | 41 | 45 | 111 | 0 | 61 |
| 100 | ±30, overtaking | 0 | 14 | 37 | 43 | 129 | 0 | 74 | 4.6 | 30 | 39 | 60 | 0 | 75 |
| 100 | ±30, overtaking | 1% | 17 | 122 | 182 | 265 | 9.5 | 223 | 4.0 | 30 | 39 | 80 | 0 | 73 |

### Jitter: the newest snapshot a client holds, 30 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 33 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 16 | 32 | 34 | 154 | 0 | 39 | 17 | 32 | 35 | 104 | 0 | 38 |
| 20 | ±2, in order | 1% | 17 | 33 | 43 | 161 | 0 | 89 | 17 | 33 | 37 | 161 | 0 | 67 |
| 20 | ±2, overtaking | 0 | 17 | 32 | 34 | 64 | 0 | 38 | 16 | 32 | 34 | 51 | 0 | 39 |
| 20 | ±2, overtaking | 1% | 17 | 32 | 53 | 324 | 0 | 88 | 16 | 32 | 35 | 70 | 0 | 65 |
| 20 | ±10, in order | 0 | 20 | 38 | 42 | 69 | 0 | 51 | 22 | 39 | 42 | 66 | 0 | 50 |
| 20 | ±10, in order | 1% | 20 | 39 | 62 | 181 | 0 | 104 | 22 | 40 | 48 | 181 | 0 | 81 |
| 20 | ±10, overtaking | 0 | 16 | 36 | 41 | 73 | 0 | 53 | 16 | 36 | 41 | 65 | 0 | 53 |
| 20 | ±10, overtaking | 1% | 17 | 38 | 68 | 320 | 1.0 | 110 | 17 | 37 | 44 | 73 | 0 | 78 |
| 50 | ±2, in order | 0 | 17 | 32 | 34 | 67 | 0 | 45 | 17 | 32 | 35 | 49 | 0 | 37 |
| 50 | ±2, in order | 1% | 18 | 35 | 91 | 122 | 9.7 | 122 | 17 | 33 | 36 | 71 | 0 | 71 |
| 50 | ±2, overtaking | 0 | 17 | 32 | 34 | 50 | 0 | 42 | 16 | 31 | 34 | 48 | 0 | 38 |
| 50 | ±2, overtaking | 1% | 17 | 33 | 84 | 172 | 5.5 | 118 | 17 | 32 | 36 | 68 | 0 | 68 |
| 50 | ±10, in order | 0 | 20 | 38 | 42 | 325 | 0 | 53 | 22 | 39 | 43 | 320 | 0 | 53 |
| 50 | ±10, in order | 1% | 21 | 40 | 86 | 397 | 5.0 | 122 | 22 | 40 | 47 | 90 | 0 | 73 |
| 50 | ±10, overtaking | 0 | 17 | 36 | 41 | 61 | 0 | 53 | 16 | 36 | 41 | 67 | 0 | 53 |
| 50 | ±10, overtaking | 1% | 18 | 38 | 81 | 147 | 7.2 | 150 | 17 | 36 | 42 | 77 | 0 | 73 |
| 100 | ±2, in order | 0 | 17 | 32 | 35 | 65 | 0 | 38 | 17 | 33 | 35 | 142 | 0 | 38 |
| 100 | ±2, in order | 1% | 18 | 41 | 141 | 205 | 7.3 | 183 | 17 | 33 | 36 | 69 | 0 | 70 |
| 100 | ±2, overtaking | 0 | 17 | 32 | 34 | 49 | 0 | 39 | 16 | 32 | 34 | 45 | 0 | 38 |
| 100 | ±2, overtaking | 1% | 18 | 38 | 134 | 295 | 5.5 | 171 | 17 | 32 | 37 | 68 | 0 | 70 |
| 100 | ±10, in order | 0 | 20 | 37 | 41 | 104 | 0 | 51 | 22 | 39 | 42 | 80 | 0 | 52 |
| 100 | ±10, in order | 1% | 21 | 52 | 144 | 208 | 7.0 | 206 | 22 | 39 | 44 | 86 | 0 | 82 |
| 100 | ±10, overtaking | 0 | 17 | 36 | 41 | 71 | 0 | 53 | 17 | 36 | 40 | 65 | 0 | 54 |
| 100 | ±10, overtaking | 1% | 18 | 61 | 162 | 414 | 5.1 | 206 | 17 | 36 | 42 | 93 | 0 | 85 |
| 100 | ±30, in order | 0 | 30 | 53 | 59 | 154 | 0 | 77 | 35 | 56 | 61 | 154 | 0 | 79 |
| 100 | ±30, in order | 1% | 33 | 94 | 191 | 355 | 3.3 | 206 | 34 | 56 | 62 | 117 | 0 | 89 |
| 100 | ±30, overtaking | 0 | 18 | 49 | 58 | 130 | 0 | 91 | 17 | 47 | 56 | 77 | 0 | 91 |
| 100 | ±30, overtaking | 1% | 22 | 99 | 190 | 313 | 5.7 | 227 | 16 | 48 | 58 | 98 | 0 | 90 |

### Jitter: the newest snapshot a client holds, 20 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 50 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | ±2, in order | 0 | 25 | 47 | 51 | 207 | 0 | 56 | 25 | 48 | 51 | 116 | 0 | 55 |
| 20 | ±2, in order | 1% | 25 | 48 | 64 | 161 | 3.7 | 123 | 25 | 49 | 70 | 161 | 0 | 104 |
| 20 | ±2, overtaking | 0 | 25 | 47 | 50 | 78 | 0 | 59 | 25 | 47 | 50 | 66 | 0 | 55 |
| 20 | ±2, overtaking | 1% | 25 | 48 | 58 | 146 | 0 | 92 | 24 | 47 | 52 | 101 | 0 | 100 |
| 20 | ±10, in order | 0 | 27 | 53 | 58 | 82 | 0 | 69 | 29 | 55 | 59 | 90 | 0 | 66 |
| 20 | ±10, in order | 1% | 27 | 56 | 116 | 348 | 2.1 | 149 | 29 | 55 | 60 | 181 | 0 | 104 |
| 20 | ±10, overtaking | 0 | 25 | 51 | 57 | 70 | 0 | 70 | 25 | 50 | 57 | 89 | 0 | 69 |
| 20 | ±10, overtaking | 1% | 26 | 53 | 75 | 344 | 1.0 | 120 | 25 | 52 | 61 | 109 | 1.0 | 110 |
| 50 | ±2, in order | 0 | 25 | 47 | 50 | 84 | 0 | 54 | 26 | 48 | 51 | 73 | 0 | 54 |
| 50 | ±2, in order | 1% | 25 | 49 | 99 | 209 | 6.5 | 151 | 25 | 48 | 52 | 105 | 0 | 101 |
| 50 | ±2, overtaking | 0 | 25 | 47 | 50 | 76 | 0 | 55 | 25 | 47 | 50 | 72 | 0 | 55 |
| 50 | ±2, overtaking | 1% | 26 | 49 | 94 | 247 | 0.9 | 114 | 25 | 48 | 51 | 101 | 0 | 103 |
| 50 | ±10, in order | 0 | 27 | 52 | 57 | 331 | 0 | 69 | 30 | 55 | 58 | 331 | 0 | 67 |
| 50 | ±10, in order | 1% | 27 | 55 | 97 | 273 | 4.0 | 158 | 30 | 55 | 61 | 136 | 1.0 | 111 |
| 50 | ±10, overtaking | 0 | 25 | 51 | 57 | 77 | 0 | 69 | 25 | 50 | 56 | 81 | 0 | 68 |
| 50 | ±10, overtaking | 1% | 26 | 54 | 109 | 239 | 6.1 | 156 | 25 | 51 | 60 | 113 | 3.1 | 117 |
| 100 | ±2, in order | 0 | 25 | 48 | 50 | 80 | 0 | 54 | 26 | 48 | 51 | 142 | 0 | 54 |
| 100 | ±2, in order | 1% | 26 | 49 | 140 | 203 | 3.1 | 201 | 26 | 49 | 55 | 102 | 0 | 101 |
| 100 | ±2, overtaking | 0 | 25 | 48 | 50 | 70 | 0 | 54 | 25 | 47 | 50 | 61 | 0 | 54 |
| 100 | ±2, overtaking | 1% | 27 | 52 | 151 | 214 | 3.9 | 202 | 25 | 48 | 52 | 102 | 0 | 103 |
| 100 | ±10, in order | 0 | 27 | 52 | 57 | 96 | 0 | 68 | 30 | 54 | 58 | 100 | 0 | 68 |
| 100 | ±10, in order | 1% | 28 | 56 | 153 | 281 | 5.4 | 218 | 30 | 55 | 70 | 203 | 2.1 | 111 |
| 100 | ±10, overtaking | 0 | 25 | 50 | 56 | 74 | 0 | 70 | 25 | 50 | 56 | 81 | 0 | 71 |
| 100 | ±10, overtaking | 1% | 27 | 59 | 163 | 231 | 5.6 | 240 | 26 | 51 | 58 | 117 | 0.5 | 106 |
| 100 | ±30, in order | 0 | 38 | 68 | 75 | 157 | 0 | 96 | 42 | 71 | 77 | 155 | 0 | 91 |
| 100 | ±30, in order | 1% | 39 | 93 | 204 | 362 | 2.8 | 234 | 43 | 71 | 78 | 125 | 1.1 | 112 |
| 100 | ±30, overtaking | 0 | 25 | 62 | 72 | 147 | 1.0 | 107 | 26 | 63 | 73 | 111 | 2.6 | 109 |
| 100 | ±30, overtaking | 1% | 26 | 74 | 181 | 303 | 6.6 | 242 | 26 | 64 | 76 | 127 | 5.7 | 153 |

### The link held: the newest snapshot a client holds, 60 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 17 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 8.5 | 16 | 18 | 91 | 0 | 81 | 8.5 | 16 | 17 | 91 | 0 | 81 |
| 30 | 1% + 1.25% of time held | 9.1 | 23 | 55 | 110 | 0 | 92 | 8.6 | 16 | 27 | 108 | 0 | 92 |
| 100 | 1.25% of time held | 8.6 | 16 | 18 | 86 | 0 | 83 | 8.6 | 16 | 18 | 86 | 0 | 83 |
| 100 | 1% + 1.25% of time held | 9.8 | 70 | 134 | 281 | 11 | 181 | 8.6 | 16 | 28 | 94 | 0 | 84 |

### The link held: the newest snapshot a client holds, 30 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 33 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 17 | 32 | 34 | 106 | 0 | 96 | 17 | 32 | 34 | 105 | 0 | 96 |
| 30 | 1% + 1.25% of time held | 18 | 33 | 70 | 135 | 0 | 100 | 17 | 32 | 47 | 108 | 0 | 101 |
| 100 | 1.25% of time held | 17 | 32 | 34 | 104 | 0 | 99 | 17 | 32 | 34 | 104 | 0 | 99 |
| 100 | 1% + 1.25% of time held | 18 | 45 | 138 | 267 | 4.2 | 267 | 17 | 32 | 47 | 114 | 0 | 101 |

### The link held: the newest snapshot a client holds, 20 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 50 ms. A gap: the time between two updates; counted from 105 ms.

| round trip (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1.25% of time held | 25 | 48 | 50 | 124 | 0.2 | 113 | 25 | 47 | 50 | 123 | 0.2 | 114 |
| 30 | 1% + 1.25% of time held | 26 | 49 | 88 | 373 | 2.5 | 132 | 25 | 48 | 57 | 149 | 0.8 | 124 |
| 100 | 1.25% of time held | 25 | 48 | 51 | 119 | 0.5 | 114 | 25 | 47 | 50 | 118 | 0.3 | 105 |
| 100 | 1% + 1.25% of time held | 26 | 55 | 160 | 347 | 4.8 | 268 | 25 | 48 | 61 | 131 | 0.9 | 118 |

### Links like a player’s: the newest snapshot a client holds, 60 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 17 ms. A gap: the time between two updates; counted from 105 ms.

| link | round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 8.8 | 16 | 18 | 68 | 0 | 66 | 8.8 | 16 | 18 | 35 | 0 | 35 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 9.5 | 18 | 20 | 88 | 0 | 88 | 9.8 | 18 | 20 | 88 | 0 | 88 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 11 | 24 | 65 | 405 | 1.8 | 230 | 12 | 23 | 40 | 112 | 0 | 102 |
| wired | 50 | ±1, in order | 0.05% | 8.7 | 16 | 18 | 92 | 0 | 93 | 8.8 | 16 | 18 | 34 | 0 | 34 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 9.4 | 18 | 22 | 99 | 0 | 91 | 9.6 | 18 | 20 | 106 | 0 | 89 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 12 | 32 | 89 | 364 | 3.1 | 323 | 12 | 23 | 45 | 112 | 0 | 102 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 16 | 46 | 97 | 193 | 9.8 | 152 | 16 | 29 | 41 | 126 | 0 | 89 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 17 | 66 | 124 | 284 | 19 | 280 | 16 | 29 | 40 | 159 | 0 | 83 |

### Links like a player’s: the newest snapshot a client holds, 30 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 33 ms. A gap: the time between two updates; counted from 105 ms.

| link | round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 17 | 32 | 34 | 100 | 0 | 97 | 17 | 32 | 34 | 68 | 0 | 68 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 17 | 33 | 36 | 110 | 0 | 102 | 18 | 33 | 36 | 103 | 0 | 102 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 19 | 38 | 78 | 592 | 3.3 | 228 | 21 | 38 | 56 | 141 | 0.5 | 146 |
| wired | 50 | ±1, in order | 0.05% | 17 | 32 | 34 | 119 | 0.7 | 118 | 17 | 32 | 34 | 68 | 0 | 66 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 17 | 33 | 36 | 123 | 0.9 | 124 | 18 | 33 | 36 | 122 | 0.1 | 106 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 20 | 40 | 101 | 397 | 7.9 | 402 | 21 | 38 | 60 | 148 | 0.3 | 132 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 23 | 49 | 116 | 215 | 11 | 180 | 25 | 44 | 60 | 126 | 0 | 98 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 23 | 54 | 133 | 287 | 7.6 | 188 | 25 | 44 | 57 | 181 | 0.2 | 114 |

### Links like a player’s: the newest snapshot a client holds, 20 snapshots a second

Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to 50 ms. A gap: the time between two updates; counted from 105 ms.

| link | round trip (ms) | jitter (ms) | loss | WebSocket: stale by, p50 | WebSocket: stale by, p95 | WebSocket: stale by, p99 | WebSocket: stale by, max | WebSocket: gaps over 100 ms a minute | WebSocket: longest gap | datagrams: stale by, p50 | datagrams: stale by, p95 | datagrams: stale by, p99 | datagrams: stale by, max | datagrams: gaps over 100 ms a minute | datagrams: longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wired | 30 | ±1, in order | 0.05% | 25 | 48 | 50 | 133 | 0.4 | 130 | 26 | 48 | 50 | 101 | 0 | 99 |
| Wi-Fi, good | 30 | ±3, in order | 0.1% + 0.5% of time held | 26 | 48 | 52 | 136 | 1.0 | 129 | 26 | 49 | 52 | 122 | 0.5 | 120 |
| Wi-Fi, busy | 30 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 28 | 54 | 95 | 348 | 5.3 | 226 | 29 | 54 | 71 | 156 | 1.1 | 154 |
| wired | 50 | ±1, in order | 0.05% | 25 | 48 | 50 | 154 | 0.3 | 149 | 25 | 48 | 50 | 101 | 0 | 102 |
| Wi-Fi, good | 50 | ±3, in order | 0.1% + 0.5% of time held | 25 | 48 | 52 | 154 | 1.3 | 152 | 26 | 49 | 52 | 120 | 0.8 | 117 |
| Wi-Fi, busy | 50 | ±8, in order | 0.5% + 0.5% in outages + 2% of time held | 28 | 54 | 110 | 266 | 6.8 | 254 | 29 | 54 | 77 | 157 | 2.6 | 154 |
| mobile | 60 | ±15, in order | 1% + 2% of time held | 30 | 60 | 121 | 224 | 6.0 | 228 | 34 | 60 | 78 | 161 | 2.5 | 138 |
| mobile | 80 | ±15, in order | 1% + 2% of time held | 30 | 62 | 145 | 239 | 6.2 | 221 | 34 | 59 | 73 | 181 | 1.3 | 126 |

## T5. Reliable events on the same WebSocket

### A 105-byte event four times a second, in the same stream as the snapshots

Delay beyond the one-way delay (ms), the three connections of a case together.

| round trip (ms) | loss | mean | p50 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | 0.4 | 0.3 | 1.3 | 2.8 | 4.5 |
| 20 | 0.1% | 0.5 | 0.2 | 1.6 | 3.7 | 62 |
| 20 | 0.5% | 1.1 | 0.2 | 1.9 | 20 | 278 |
| 20 | 1% | 1.3 | 0.3 | 1.9 | 31 | 163 |
| 20 | 2% | 2.7 | 0.3 | 17 | 51 | 259 |
| 20 | 5% | 11 | 0.4 | 48 | 245 | 718 |
| 30 | 0 | 0.4 | 0.3 | 1.1 | 2.7 | 4.4 |
| 30 | 0.1% | 0.5 | 0.2 | 1.5 | 4.6 | 74 |
| 30 | 0.5% | 1.3 | 0.3 | 2.4 | 37 | 88 |
| 30 | 1% | 1.8 | 0.3 | 4.9 | 41 | 107 |
| 30 | 2% | 3.6 | 0.3 | 24 | 58 | 224 |
| 30 | 5% | 15 | 0.3 | 56 | 242 | 1630 |
| 50 | 0 | 0.4 | 0.3 | 1.4 | 3.3 | 6.2 |
| 50 | 0.1% | 0.7 | 0.3 | 1.8 | 4.0 | 95 |
| 50 | 0.5% | 1.6 | 0.3 | 2.6 | 44 | 95 |
| 50 | 1% | 3.7 | 0.3 | 26 | 70 | 269 |
| 50 | 2% | 6.2 | 0.4 | 45 | 93 | 289 |
| 50 | 5% | 19 | 0.7 | 93 | 177 | 909 |
| 100 | 0 | 0.5 | 0.2 | 1.5 | 4.8 | 9.5 |
| 100 | 0.1% | 1.1 | 0.3 | 2.1 | 10 | 143 |
| 100 | 0.5% | 3.8 | 0.3 | 11 | 112 | 144 |
| 100 | 1% | 7.8 | 0.3 | 60 | 133 | 213 |
| 100 | 2% | 13 | 0.5 | 98 | 143 | 248 |
| 100 | 5% | 45 | 11 | 162 | 367 | 992 |
| 150 | 0 | 0.6 | 0.3 | 1.9 | 3.5 | 7.5 |
| 150 | 0.1% | 1.7 | 0.3 | 2.2 | 26 | 214 |
| 150 | 0.5% | 7.4 | 0.3 | 43 | 177 | 362 |
| 150 | 1% | 13 | 0.4 | 103 | 193 | 245 |
| 150 | 2% | 24 | 0.9 | 151 | 217 | 398 |
| 150 | 5% | 96 | 43 | 378 | 802 | 1117 |
| 20 | 0.1% in outages | 0.7 | 0.3 | 1.9 | 4.3 | 118 |
| 20 | 0.5% in outages | 0.9 | 0.3 | 2.3 | 8.3 | 130 |
| 20 | 1% in outages | 2.8 | 0.3 | 4.3 | 81 | 340 |
| 20 | 2% in outages | 3.9 | 0.3 | 14 | 91 | 275 |
| 20 | 5% in outages | 17 | 0.4 | 103 | 244 | 694 |
| 30 | 0.1% in outages | 0.6 | 0.3 | 2.0 | 4.3 | 30 |
| 30 | 0.5% in outages | 1.8 | 0.3 | 2.9 | 55 | 178 |
| 30 | 1% in outages | 4.1 | 0.4 | 5.9 | 110 | 294 |
| 30 | 2% in outages | 7.9 | 0.4 | 65 | 151 | 249 |
| 30 | 5% in outages | 19 | 0.3 | 114 | 275 | 963 |
| 50 | 0.1% in outages | 0.8 | 0.3 | 2.3 | 5.1 | 96 |
| 50 | 0.5% in outages | 2.4 | 0.3 | 3.5 | 64 | 177 |
| 50 | 1% in outages | 3.2 | 0.3 | 4.8 | 94 | 271 |
| 50 | 2% in outages | 7.7 | 0.3 | 43 | 194 | 344 |
| 50 | 5% in outages | 33 | 0.6 | 200 | 424 | 835 |
| 100 | 0.1% in outages | 1.3 | 0.3 | 2.5 | 8.0 | 421 |
| 100 | 0.5% in outages | 3.3 | 0.3 | 2.9 | 94 | 362 |
| 100 | 1% in outages | 5.5 | 0.3 | 25 | 144 | 420 |
| 100 | 2% in outages | 11 | 0.3 | 77 | 199 | 492 |
| 100 | 5% in outages | 76 | 1.7 | 364 | 953 | 1737 |
| 150 | 0.1% in outages | 1.6 | 0.3 | 2.4 | 10 | 251 |
| 150 | 0.5% in outages | 4.0 | 0.4 | 4.4 | 141 | 253 |
| 150 | 1% in outages | 8.2 | 0.5 | 42 | 196 | 286 |
| 150 | 2% in outages | 16 | 0.4 | 127 | 242 | 461 |
| 150 | 5% in outages | 129 | 2.1 | 635 | 2187 | 3408 |

## T6. What softens it

### TCP_NODELAY off (Nagle on)

| round trip (ms) | loss | case | input delay: mean | p50 | p99 | max | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms | snapshots at 60: stale by, p95 | p99 | gaps over 100 ms a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | WebSocket as in T2 to T4 | 0.3 | 0.3 | 1.3 | 5.6 | 11 | 13 | 0.004% | 0 | 0 | 0 | 16 | 17 | 0 |
| 20 | 0 | Nagle on | 18 | 14 | 46 | 118 | 54 | 67 | 66% | 22% | 5.10% | 0 | 31 | 36 | 0 |
| 20 | 1% | WebSocket as in T2 to T4 | 1.3 | 0.3 | 37 | 273 | 38 | 63 | 2.50% | 1.32% | 0.23% | 0.023% | 17 | 36 | 0 |
| 20 | 1% | Nagle on | 34 | 16 | 267 | 1063 | 275 | 775 | 70% | 31% | 15% | 4.13% | 51 | 98 | 1.6 |
| 50 | 0 | WebSocket as in T2 to T4 | 0.4 | 0.3 | 1.5 | 6.1 | 11 | 13 | 0.018% | 0 | 0 | 0 | 16 | 17 | 0 |
| 50 | 0 | Nagle on | 26 | 26 | 50 | 125 | 59 | 73 | 79% | 46% | 13% | 0 | 58 | 63 | 0 |
| 50 | 1% | WebSocket as in T2 to T4 | 2.6 | 0.3 | 67 | 135 | 68 | 86 | 5.84% | 3.41% | 2.20% | 0 | 23 | 70 | 0 |
| 50 | 1% | Nagle on | 41 | 28 | 338 | 703 | 342 | 579 | 80% | 50% | 21% | 4.37% | 62 | 115 | 4.0 |
| 100 | 0 | WebSocket as in T2 to T4 | 0.4 | 0.3 | 1.8 | 6.8 | 11 | 14 | 0.010% | 0 | 0 | 0 | 16 | 17 | 0 |
| 100 | 0 | Nagle on | 51 | 51 | 100 | 146 | 109 | 113 | 89% | 72% | 56% | 0 | 62 | 66 | 0 |
| 100 | 1% | WebSocket as in T2 to T4 | 7.8 | 0.4 | 131 | 255 | 133 | 194 | 12% | 7.83% | 6.17% | 0.11% | 70 | 135 | 1.8 |
| 100 | 1% | Nagle on | 64 | 54 | 407 | 768 | 411 | 522 | 90% | 74% | 59% | 3.80% | 66 | 162 | 3.6 |

### BBR in place of CUBIC

| round trip (ms) | loss | case | input delay: mean | p50 | p99 | max | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms | snapshots at 60: stale by, p95 | p99 | gaps over 100 ms a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1% | WebSocket as in T2 to T4 | 1.8 | 0.3 | 46 | 97 | 48 | 72 | 4.37% | 1.75% | 0.71% | 0 | 18 | 48 | 0 |
| 30 | 1% | BBR | 1.5 | 0.2 | 46 | 96 | 48 | 73 | 3.75% | 1.72% | 0.75% | 0 | 18 | 49 | 0 |
| 30 | 2% | WebSocket as in T2 to T4 | 3.5 | 0.3 | 48 | 349 | 57 | 95 | 9.30% | 3.89% | 1.70% | 0.048% | 30 | 60 | 0.4 |
| 30 | 2% | BBR | 3.0 | 0.2 | 48 | 309 | 56 | 94 | 7.64% | 3.67% | 1.61% | 0.037% | 27 | 57 | 0 |
| 30 | 2% in outages | WebSocket as in T2 to T4 | 7.3 | 0.3 | 135 | 308 | 135 | 180 | 8.45% | 6.84% | 5.71% | 0.086% | 45 | 129 | 5.2 |
| 30 | 2% in outages | BBR | 3.8 | 0.3 | 96 | 139 | 91 | 125 | 5.55% | 4.02% | 3.23% | 0 | 23 | 86 | 7.1 |
| 30 | 5% | WebSocket as in T2 to T4 | 12 | 0.4 | 133 | 808 | 140 | 348 | 24% | 13% | 7.33% | 0.77% | 72 | 640 | 2.3 |
| 30 | 5% | BBR | 8.3 | 0.3 | 80 | 788 | 87 | 455 | 18% | 9.78% | 5.07% | 0.40% | 54 | 77 | 0.5 |
| 30 | 5% in outages | WebSocket as in T2 to T4 | 20 | 0.4 | 219 | 840 | 208 | 440 | 20% | 17% | 15% | 1.21% | 110 | 202 | 7.0 |
| 30 | 5% in outages | BBR | 11 | 0.3 | 131 | 778 | 136 | 670 | 14% | 11% | 8.66% | 0.72% | 69 | 153 | 15 |
| 100 | 1% | WebSocket as in T2 to T4 | 7.8 | 0.4 | 131 | 255 | 133 | 194 | 12% | 7.83% | 6.17% | 0.11% | 70 | 135 | 1.8 |
| 100 | 1% | BBR | 6.6 | 0.3 | 129 | 286 | 130 | 143 | 9.24% | 7.27% | 5.94% | 0.004% | 86 | 137 | 13 |
| 100 | 2% | WebSocket as in T2 to T4 | 15 | 0.7 | 134 | 371 | 143 | 237 | 27% | 17% | 12% | 0.21% | 102 | 142 | 6.1 |
| 100 | 2% | BBR | 13 | 0.3 | 134 | 356 | 141 | 231 | 17% | 14% | 11% | 0.22% | 110 | 143 | 26 |
| 100 | 2% in outages | WebSocket as in T2 to T4 | 11 | 0.3 | 169 | 532 | 176 | 357 | 11% | 8.36% | 7.11% | 0.85% | 90 | 186 | 8.3 |
| 100 | 2% in outages | BBR | 11 | 0.3 | 166 | 480 | 161 | 328 | 11% | 9.15% | 7.86% | 0.61% | 88 | 165 | 12 |
| 100 | 5% | WebSocket as in T2 to T4 | 37 | 17 | 206 | 767 | 213 | 401 | 58% | 40% | 29% | 1.89% | 239 | 885 | 12 |
| 100 | 5% | BBR | 29 | 0.5 | 186 | 351 | 194 | 261 | 35% | 30% | 26% | 1.18% | 136 | 207 | 46 |
| 100 | 5% in outages | WebSocket as in T2 to T4 | 47 | 0.9 | 432 | 1145 | 428 | 772 | 38% | 29% | 24% | 8.47% | 616 | 1321 | 12 |
| 100 | 5% in outages | BBR | 28 | 0.3 | 383 | 2314 | 379 | 1899 | 18% | 16% | 14% | 2.94% | 177 | 1164 | 23 |
| 150 | 1% | WebSocket as in T2 to T4 | 14 | 0.3 | 183 | 318 | 190 | 210 | 21% | 13% | 9.31% | 1.41% | 113 | 192 | 5.9 |
| 150 | 1% | BBR | 13 | 0.3 | 192 | 352 | 194 | 244 | 13% | 11% | 10% | 1.61% | 118 | 190 | 11 |
| 150 | 2% | WebSocket as in T2 to T4 | 29 | 3.1 | 202 | 419 | 210 | 319 | 43% | 28% | 20% | 3.13% | 174 | 234 | 14 |
| 150 | 2% | BBR | 23 | 0.3 | 197 | 358 | 204 | 329 | 21% | 19% | 17% | 2.97% | 167 | 202 | 23 |
| 150 | 2% in outages | WebSocket as in T2 to T4 | 15 | 0.3 | 218 | 470 | 219 | 385 | 14% | 11% | 8.82% | 2.84% | 122 | 228 | 4.2 |
| 150 | 2% in outages | BBR | 14 | 0.3 | 204 | 679 | 210 | 505 | 12% | 11% | 9.42% | 2.66% | 122 | 208 | 12 |
| 150 | 5% | WebSocket as in T2 to T4 | 65 | 35 | 338 | 808 | 344 | 569 | 74% | 58% | 46% | 9.77% | 676 | 983 | 71 |
| 150 | 5% | BBR | 54 | 1.6 | 301 | 685 | 304 | 447 | 46% | 41% | 38% | 7.72% | 195 | 278 | 37 |
| 150 | 5% in outages | WebSocket as in T2 to T4 | 71 | 1.7 | 703 | 2448 | 695 | 2282 | 42% | 32% | 27% | 13% | 1864 | 2655 | 12 |
| 150 | 5% in outages | BBR | 28 | 0.3 | 235 | 586 | 243 | 420 | 21% | 20% | 18% | 5.84% | 186 | 273 | 13 |

### TLS (wss) in place of plain ws

| round trip (ms) | loss | case | input delay: mean | p50 | p99 | max | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms | snapshots at 60: stale by, p95 | p99 | gaps over 100 ms a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 0 | WebSocket as in T2 to T4 | 0.4 | 0.3 | 1.5 | 6.1 | 11 | 13 | 0.018% | 0 | 0 | 0 | 16 | 17 | 0 |
| 50 | 0 | wss | 0.3 | 0.3 | 1.3 | 9.3 | 11 | 15 | 0.057% | 0.015% | 0 | 0 | 16 | 17 | 0 |
| 50 | 1% | WebSocket as in T2 to T4 | 2.6 | 0.3 | 67 | 135 | 68 | 86 | 5.84% | 3.41% | 2.20% | 0 | 23 | 70 | 0 |
| 50 | 1% | wss | 2.5 | 0.3 | 66 | 136 | 68 | 86 | 5.83% | 3.36% | 2.23% | 0 | 21 | 69 | 0.8 |
| 50 | 2% | WebSocket as in T2 to T4 | 5.0 | 0.3 | 68 | 159 | 76 | 120 | 12% | 6.99% | 4.43% | 0 | 42 | 78 | 0.9 |
| 50 | 2% | wss | 4.8 | 0.3 | 68 | 153 | 76 | 104 | 12% | 6.84% | 4.33% | 0 | 46 | 79 | 1.2 |

### The retransmission timer’s floor at 50 ms in place of 200 ms (net.ipv4.tcp_rto_min_us)

| round trip (ms) | loss | case | input delay: mean | p50 | p99 | max | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms | snapshots at 60: stale by, p95 | p99 | gaps over 100 ms a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 2% | WebSocket as in T2 to T4 | 3.5 | 0.3 | 48 | 349 | 57 | 95 | 9.30% | 3.89% | 1.70% | 0.048% | 30 | 60 | 0.4 |
| 30 | 2% | floor 50 ms | 3.6 | 0.2 | 48 | 159 | 57 | 90 | 10% | 4.33% | 1.98% | 0 | 29 | 58 | 0.4 |
| 30 | 5% | WebSocket as in T2 to T4 | 12 | 0.4 | 133 | 808 | 140 | 348 | 24% | 13% | 7.33% | 0.77% | 72 | 640 | 2.3 |
| 30 | 5% | floor 50 ms | 9.5 | 0.3 | 79 | 296 | 86 | 166 | 24% | 12% | 6.55% | 0.056% | 55 | 87 | 3.0 |
| 100 | 2% | WebSocket as in T2 to T4 | 15 | 0.7 | 134 | 371 | 143 | 237 | 27% | 17% | 12% | 0.21% | 102 | 142 | 6.1 |
| 100 | 2% | floor 50 ms | 16 | 0.5 | 134 | 269 | 143 | 205 | 29% | 17% | 12% | 0.16% | 115 | 172 | 19 |
| 100 | 5% | WebSocket as in T2 to T4 | 37 | 17 | 206 | 767 | 213 | 401 | 58% | 40% | 29% | 1.89% | 239 | 885 | 12 |
| 100 | 5% | floor 50 ms | 39 | 18 | 233 | 478 | 235 | 358 | 61% | 43% | 31% | 2.50% | 161 | 254 | 46 |

### Timeouts that do not back off for a thin stream (net.ipv4.tcp_thin_linear_timeouts)

| round trip (ms) | loss | case | input delay: mean | p50 | p99 | max | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms | snapshots at 60: stale by, p95 | p99 | gaps over 100 ms a minute |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 2% | WebSocket as in T2 to T4 | 3.5 | 0.3 | 48 | 349 | 57 | 95 | 9.30% | 3.89% | 1.70% | 0.048% | 30 | 60 | 0.4 |
| 30 | 2% | linear timeouts | 3.9 | 0.2 | 52 | 314 | 58 | 112 | 10% | 4.55% | 2.13% | 0.055% | 29 | 58 | 0.4 |
| 30 | 5% | WebSocket as in T2 to T4 | 12 | 0.4 | 133 | 808 | 140 | 348 | 24% | 13% | 7.33% | 0.77% | 72 | 640 | 2.3 |
| 30 | 5% | linear timeouts | 10 | 0.3 | 100 | 551 | 108 | 307 | 23% | 12% | 6.63% | 0.57% | 57 | 100 | 5.7 |
| 100 | 2% | WebSocket as in T2 to T4 | 15 | 0.7 | 134 | 371 | 143 | 237 | 27% | 17% | 12% | 0.21% | 102 | 142 | 6.1 |
| 100 | 2% | linear timeouts | 16 | 0.3 | 135 | 386 | 144 | 236 | 29% | 18% | 13% | 0.32% | 108 | 145 | 38 |
| 100 | 5% | WebSocket as in T2 to T4 | 37 | 17 | 206 | 767 | 213 | 401 | 58% | 40% | 29% | 1.89% | 239 | 885 | 12 |
| 100 | 5% | linear timeouts | 38 | 17 | 234 | 560 | 235 | 394 | 59% | 41% | 30% | 2.37% | 178 | 396 | 57 |

### How often inputs are sent

One connection each. 120 a second: each command as it is made (22 bytes). 60: two commands a message (33 bytes), the average of connections 1 to 3. 30: four (55 bytes).

| round trip (ms) | loss | messages a second | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1% | 120 | 39 | 48 | 3.37% | 1.24% | 0.068% | 0 |
| 30 | 1% | 60 | 48 | 67 | 4.90% | 1.86% | 0.76% | 0 |
| 30 | 1% | 30 | 59 | 90 | 51% | 2.79% | 1.50% | 0 |
| 30 | 1% in outages | 120 | 88 | 155 | 2.38% | 1.98% | 1.67% | 0.021% |
| 30 | 1% in outages | 60 | 65 | 141 | 2.38% | 1.73% | 1.32% | 0.004% |
| 30 | 1% in outages | 30 | 80 | 163 | 51% | 2.34% | 1.66% | 0.026% |
| 30 | 2% | 120 | 40 | 63 | 6.76% | 2.63% | 0.32% | 0 |
| 30 | 2% | 60 | 56 | 79 | 8.93% | 3.64% | 1.53% | 0.031% |
| 30 | 2% | 30 | 89 | 225 | 53% | 5.90% | 3.67% | 0.16% |
| 30 | 2% in outages | 120 | 178 | 698 | 6.88% | 6.00% | 5.26% | 0.98% |
| 30 | 2% in outages | 60 | 145 | 715 | 6.85% | 5.36% | 4.32% | 0.75% |
| 30 | 2% in outages | 30 | 143 | 311 | 53% | 6.19% | 4.86% | 0.48% |
| 100 | 1% | 120 | 126 | 187 | 18% | 11% | 8.30% | 0.11% |
| 100 | 1% | 60 | 132 | 168 | 14% | 8.52% | 6.57% | 0.084% |
| 100 | 1% | 30 | 134 | 160 | 52% | 5.55% | 4.29% | 0.031% |
| 100 | 1% in outages | 120 | 274 | 448 | 5.77% | 5.01% | 4.48% | 1.77% |
| 100 | 1% in outages | 60 | 134 | 275 | 4.15% | 3.24% | 2.81% | 0.25% |
| 100 | 1% in outages | 30 | 177 | 274 | 52% | 4.66% | 4.03% | 0.97% |
| 100 | 2% | 120 | 146 | 228 | 37% | 23% | 15% | 0.38% |
| 100 | 2% | 60 | 141 | 218 | 24% | 15% | 11% | 0.17% |
| 100 | 2% | 30 | 151 | 177 | 55% | 10% | 8.19% | 0.10% |
| 100 | 2% in outages | 120 | 359 | 454 | 9.57% | 7.79% | 6.84% | 3.08% |
| 100 | 2% in outages | 60 | 152 | 311 | 7.59% | 5.42% | 4.58% | 0.49% |
| 100 | 2% in outages | 30 | 245 | 503 | 54% | 8.09% | 7.01% | 2.01% |

### The same inputs on one, two and three connections at once

A command counts as arrived when its first copy does. One connection is connection 1, not the pool.

| round trip (ms) | loss | connections | smallest buffer, 1 in 100 (ms) | 1 in 1000 (ms) | late at 17 ms | late at 33 ms | late at 50 ms | beyond rescue at 33 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1% | 1 | 48 | 62 | 4.53% | 1.73% | 0.70% | 0 |
| 30 | 1% | 2 | 10 | 24 | 0.28% | 0.034% | 0.011% | 0 |
| 30 | 1% | 3 | 10 | 12 | 0.034% | 0 | 0 | 0 |
| 30 | 1% in outages | 1 | 65 | 141 | 2.39% | 1.73% | 1.32% | 0.003% |
| 30 | 1% in outages | 2 | 65 | 141 | 2.36% | 1.72% | 1.31% | 0.003% |
| 30 | 1% in outages | 3 | 64 | 138 | 2.34% | 1.71% | 1.30% | 0.003% |
| 30 | 2% | 1 | 56 | 73 | 8.11% | 3.40% | 1.48% | 0 |
| 30 | 2% | 2 | 14 | 39 | 0.79% | 0.13% | 0.029% | 0 |
| 30 | 2% | 3 | 10 | 17 | 0.11% | 0.011% | 0 | 0 |
| 30 | 2% in outages | 1 | 166 | 715 | 6.94% | 5.46% | 4.45% | 0.93% |
| 30 | 2% in outages | 2 | 141 | 715 | 6.62% | 5.19% | 4.16% | 0.70% |
| 30 | 2% in outages | 3 | 137 | 715 | 6.54% | 5.10% | 4.05% | 0.59% |
| 100 | 1% | 1 | 134 | 193 | 16% | 9.35% | 7.06% | 0.12% |
| 100 | 1% | 2 | 32 | 113 | 2.26% | 0.99% | 0.64% | 0 |
| 100 | 1% | 3 | 10 | 26 | 0.25% | 0.052% | 0.010% | 0 |
| 100 | 1% in outages | 1 | 134 | 267 | 4.14% | 3.24% | 2.81% | 0.24% |
| 100 | 1% in outages | 2 | 134 | 266 | 4.03% | 3.21% | 2.79% | 0.23% |
| 100 | 1% in outages | 3 | 131 | 266 | 3.98% | 3.20% | 2.78% | 0.21% |
| 100 | 2% | 1 | 140 | 193 | 23% | 14% | 10% | 0.12% |
| 100 | 2% | 2 | 51 | 113 | 5.89% | 2.08% | 1.07% | 0.016% |
| 100 | 2% | 3 | 19 | 69 | 1.43% | 0.40% | 0.20% | 0 |
| 100 | 2% in outages | 1 | 151 | 322 | 7.53% | 5.41% | 4.55% | 0.48% |
| 100 | 2% in outages | 2 | 150 | 278 | 7.02% | 5.20% | 4.44% | 0.39% |
| 100 | 2% in outages | 3 | 150 | 277 | 6.96% | 5.19% | 4.43% | 0.39% |

### Snapshots on more than one connection

60 snapshots a second in every row. Duplicated: every snapshot on each connection, the client keeps the newest. Alternated: two connections with 30 a second each, half a period apart.

| round trip (ms) | loss | how | client: stale by, p50 | client: stale by, p95 | client: stale by, p99 | client: stale by, max | gaps over 100 ms a minute | longest gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 1% | one connection | 9.1 | 21 | 53 | 312 | 0.4 | 312 |
| 30 | 1% | duplicated on two | 8.5 | 16 | 17 | 55 | 0 | 56 |
| 30 | 1% | duplicated on three | 8.4 | 16 | 17 | 32 | 0 | 32 |
| 30 | 1% | alternated on two | 8.8 | 17 | 27 | 80 | 0 | 80 |
| 30 | 1% | datagrams | 8.6 | 16 | 18 | 50 | 0 | 51 |
| 30 | 1% in outages | one connection | 8.8 | 17 | 67 | 194 | 4.3 | 182 |
| 30 | 1% in outages | duplicated on two | 8.7 | 17 | 66 | 194 | 4.3 | 182 |
| 30 | 1% in outages | duplicated on three | 8.7 | 17 | 65 | 194 | 4.3 | 182 |
| 30 | 1% in outages | alternated on two | 8.9 | 17 | 55 | 182 | 5.1 | 181 |
| 30 | 1% in outages | datagrams | 8.7 | 16 | 18 | 148 | 0 | 101 |
| 30 | 2% | one connection | 9.8 | 32 | 60 | 111 | 1.2 | 111 |
| 30 | 2% | duplicated on two | 8.6 | 16 | 25 | 64 | 0 | 64 |
| 30 | 2% | duplicated on three | 8.4 | 16 | 17 | 41 | 0 | 30 |
| 30 | 2% | alternated on two | 9.2 | 22 | 32 | 81 | 0 | 81 |
| 30 | 2% | datagrams | 8.6 | 16 | 25 | 51 | 0 | 50 |
| 30 | 2% in outages | one connection | 9.3 | 50 | 182 | 857 | 11 | 304 |
| 30 | 2% in outages | duplicated on two | 9.1 | 42 | 150 | 857 | 10 | 164 |
| 30 | 2% in outages | duplicated on three | 9.0 | 42 | 148 | 857 | 10 | 164 |
| 30 | 2% in outages | alternated on two | 9.2 | 32 | 103 | 568 | 13 | 184 |
| 30 | 2% in outages | datagrams | 8.7 | 17 | 48 | 165 | 0.4 | 134 |
| 100 | 1% | one connection | 9.8 | 58 | 131 | 269 | 15 | 181 |
| 100 | 1% | duplicated on two | 8.6 | 16 | 26 | 149 | 0.7 | 149 |
| 100 | 1% | duplicated on three | 8.5 | 16 | 17 | 100 | 0 | 49 |
| 100 | 1% | alternated on two | 9.0 | 18 | 32 | 151 | 1.1 | 151 |
| 100 | 1% | datagrams | 8.6 | 16 | 18 | 50 | 0 | 50 |
| 100 | 1% in outages | one connection | 9.0 | 17 | 139 | 583 | 9.1 | 251 |
| 100 | 1% in outages | duplicated on two | 8.9 | 17 | 139 | 583 | 9.1 | 251 |
| 100 | 1% in outages | duplicated on three | 8.8 | 17 | 138 | 583 | 9.1 | 250 |
| 100 | 1% in outages | alternated on two | 9.1 | 18 | 155 | 299 | 8.3 | 299 |
| 100 | 1% in outages | datagrams | 8.7 | 16 | 25 | 100 | 0 | 100 |
| 100 | 2% | one connection | 12 | 105 | 146 | 267 | 31 | 267 |
| 100 | 2% | duplicated on two | 9.3 | 27 | 64 | 166 | 2.3 | 150 |
| 100 | 2% | duplicated on three | 8.7 | 16 | 27 | 100 | 0 | 100 |
| 100 | 2% | alternated on two | 9.7 | 27 | 35 | 168 | 1.5 | 167 |
| 100 | 2% | datagrams | 8.8 | 16 | 25 | 50 | 0 | 50 |
| 100 | 2% in outages | one connection | 9.3 | 50 | 168 | 562 | 13 | 562 |
| 100 | 2% in outages | duplicated on two | 9.2 | 46 | 159 | 562 | 13 | 562 |
| 100 | 2% in outages | duplicated on three | 9.2 | 46 | 159 | 562 | 13 | 562 |
| 100 | 2% in outages | alternated on two | 9.4 | 63 | 187 | 479 | 12 | 480 |
| 100 | 2% in outages | datagrams | 8.7 | 16 | 38 | 134 | 0.4 | 133 |

## T7. How the kernel recovered, and what it cost in bytes

### The namespace’s own TCP counters, three connections together, per minute

Fast retransmit: sent again on the evidence of later packets being acknowledged. Loss probe: the last packet sent again after about two round trips of silence. Timeout: the retransmission timer (at least 200 ms) ran out.

| round trip (ms) | loss | congestion control | segments sent | sent again | fast retransmits | loss probes | timeouts | retransmissions lost again |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | 0 | cubic | 20868 | 0 | 0 | 0 | 0 | 0 |
| 20 | 0.1% | cubic | 21286 | 17 | 17 | 0 | 0 | 0 |
| 20 | 0.5% | cubic | 21314 | 95 | 95 | 0 | 0.3 | 0.7 |
| 20 | 1% | cubic | 21213 | 178 | 177 | 0 | 0.6 | 2.3 |
| 20 | 2% | cubic | 21510 | 362 | 359 | 1.0 | 1.6 | 8.4 |
| 20 | 5% | cubic | 21996 | 842 | 819 | 12 | 20 | 47 |
| 30 | 0 | cubic | 21054 | 0 | 0 | 0 | 0 | 0 |
| 30 | 0.1% | cubic | 21519 | 16 | 16 | 0 | 0 | 0 |
| 30 | 0.5% | cubic | 21540 | 100 | 100 | 0.2 | 0 | 0.7 |
| 30 | 1% | cubic | 21373 | 169 | 169 | 0 | 0.3 | 1.3 |
| 30 | 2% | cubic | 21639 | 349 | 347 | 0 | 2.3 | 6.5 |
| 30 | 5% | cubic | 21789 | 843 | 820 | 6.5 | 19 | 53 |
| 50 | 0 | cubic | 21013 | 0 | 0 | 0 | 0 | 0 |
| 50 | 0.1% | cubic | 21453 | 16 | 16 | 0 | 0 | 0 |
| 50 | 0.5% | cubic | 21479 | 85 | 85 | 0 | 0 | 0.7 |
| 50 | 1% | cubic | 21404 | 176 | 175 | 0.3 | 0.3 | 1.9 |
| 50 | 2% | cubic | 21535 | 344 | 343 | 0 | 0.6 | 7.1 |
| 50 | 5% | cubic | 20350 | 806 | 795 | 2.6 | 7.8 | 42 |
| 100 | 0 | cubic | 21991 | 0 | 0 | 0 | 0 | 0 |
| 100 | 0.1% | cubic | 22259 | 18 | 18 | 0 | 0 | 0 |
| 100 | 0.5% | cubic | 22063 | 94 | 94 | 0 | 0 | 0.3 |
| 100 | 1% | cubic | 21571 | 168 | 168 | 0 | 0.3 | 1.9 |
| 100 | 2% | cubic | 20537 | 300 | 299 | 0.3 | 0.3 | 5.5 |
| 100 | 5% | cubic | 15995 | 600 | 595 | 1.6 | 1.9 | 29 |
| 150 | 0 | cubic | 21019 | 0 | 0 | 0 | 0 | 0 |
| 150 | 0.1% | cubic | 21526 | 16 | 16 | 0.1 | 0 | 0 |
| 150 | 0.5% | cubic | 21531 | 86 | 86 | 0 | 0 | 0.3 |
| 150 | 1% | cubic | 20973 | 161 | 161 | 0 | 0.3 | 0.6 |
| 150 | 2% | cubic | 18370 | 283 | 282 | 0 | 0.3 | 5.2 |
| 150 | 5% | cubic | 12497 | 457 | 456 | 1.0 | 0.6 | 21 |
| 20 | 0.1% in outages | cubic | 21440 | 9.6 | 9.1 | 0.6 | 0 | 0 |
| 20 | 0.5% in outages | cubic | 21217 | 32 | 32 | 4.6 | 0 | 0 |
| 20 | 1% in outages | cubic | 21200 | 81 | 78 | 19 | 2.0 | 0.7 |
| 20 | 2% in outages | cubic | 20896 | 179 | 177 | 49 | 1.6 | 1.9 |
| 20 | 5% in outages | cubic | 20473 | 356 | 333 | 138 | 18 | 7.8 |
| 30 | 0.1% in outages | cubic | 21818 | 5.5 | 5.1 | 0.6 | 0 | 0 |
| 30 | 0.5% in outages | cubic | 21735 | 38 | 38 | 3.1 | 0 | 0 |
| 30 | 1% in outages | cubic | 21752 | 65 | 63 | 7.4 | 0.8 | 0.7 |
| 30 | 2% in outages | cubic | 21126 | 154 | 150 | 35 | 2.6 | 2.6 |
| 30 | 5% in outages | cubic | 20895 | 331 | 316 | 89 | 9.4 | 8.8 |
| 50 | 0.1% in outages | cubic | 21567 | 8.2 | 8.1 | 0.1 | 0 | 0 |
| 50 | 0.5% in outages | cubic | 21522 | 39 | 39 | 3.5 | 0 | 0 |
| 50 | 1% in outages | cubic | 21581 | 64 | 64 | 1.8 | 0 | 0 |
| 50 | 2% in outages | cubic | 21221 | 131 | 129 | 15 | 1.0 | 2.3 |
| 50 | 5% in outages | cubic | 20233 | 326 | 297 | 63 | 18 | 14 |
| 100 | 0.1% in outages | cubic | 22274 | 12 | 11 | 0 | 0.4 | 0.5 |
| 100 | 0.5% in outages | cubic | 22167 | 33 | 32 | 1.0 | 0.3 | 0.3 |
| 100 | 1% in outages | cubic | 22081 | 77 | 74 | 0.8 | 1.6 | 1.8 |
| 100 | 2% in outages | cubic | 21522 | 153 | 151 | 1.9 | 1.0 | 1.6 |
| 100 | 5% in outages | cubic | 18426 | 366 | 337 | 46 | 15 | 17 |
| 150 | 0.1% in outages | cubic | 21638 | 8.5 | 7.9 | 0 | 0.3 | 0 |
| 150 | 0.5% in outages | cubic | 21551 | 42 | 42 | 0 | 0 | 0 |
| 150 | 1% in outages | cubic | 21672 | 62 | 62 | 0.2 | 0 | 0 |
| 150 | 2% in outages | cubic | 20818 | 134 | 134 | 0.6 | 0 | 4.2 |
| 150 | 5% in outages | cubic | 17880 | 295 | 269 | 15 | 12 | 18 |
| 30 | 1% | bbr | 21538 | 174 | 174 | 0 | 0 | 1.6 |
| 30 | 2% | bbr | 21978 | 346 | 342 | 0.6 | 2.6 | 5.2 |
| 30 | 2% in outages | bbr | 21677 | 146 | 146 | 0.6 | 0 | 0 |
| 30 | 5% | bbr | 22990 | 885 | 870 | 0.3 | 11 | 47 |
| 30 | 5% in outages | bbr | 21769 | 390 | 375 | 1.6 | 9.7 | 11 |
| 100 | 1% | bbr | 22330 | 187 | 187 | 0 | 0 | 1.6 |
| 100 | 2% | bbr | 22889 | 340 | 340 | 0 | 0.3 | 7.1 |
| 100 | 2% in outages | bbr | 22056 | 174 | 173 | 0.6 | 0.6 | 1.6 |
| 100 | 5% | bbr | 24270 | 835 | 834 | 1.0 | 0.3 | 45 |
| 100 | 5% in outages | bbr | 22128 | 375 | 347 | 2.3 | 12 | 23 |
| 150 | 1% | bbr | 22097 | 164 | 163 | 0.6 | 0 | 1.6 |
| 150 | 2% | bbr | 23218 | 332 | 332 | 0 | 0 | 6.2 |
| 150 | 2% in outages | bbr | 21825 | 155 | 154 | 1.6 | 0 | 0.3 |
| 150 | 5% | bbr | 25558 | 819 | 819 | 0 | 0 | 36 |
| 150 | 5% in outages | bbr | 22500 | 344 | 341 | 2.9 | 0.3 | 8.8 |

### Bytes on the path, IPv4 headers included

Three connections together: 180 inputs a second up; 110 snapshots and 12 events a second down. The datagram rows are 60 inputs of 110 bytes up and 60 snapshots of 394 bytes down, with a ping.

| case | up: packets/s | up: kbit/s | bytes a packet | down: packets/s | down: kbit/s | bytes a packet |
| --- | --- | --- | --- | --- | --- | --- |
| ws, 0 loss: the WebSockets | 185 | 132 | 89 | 166 | 431 | 325 |
| ws, 0 loss: the datagrams | 68 | 70 | 128 | 68 | 203 | 371 |
| ws, 2% loss: the WebSockets | 191 | 137 | 89 | 174 | 444 | 319 |
| ws, 2% loss: the datagrams | 68 | 70 | 128 | 68 | 203 | 372 |
| wss, 0 loss: the WebSockets | 185 | 163 | 110 | 167 | 453 | 340 |
| wss, 0 loss: the datagrams | 68 | 70 | 128 | 68 | 203 | 371 |

