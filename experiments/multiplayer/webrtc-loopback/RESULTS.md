# WebRTC loopback: can data channels carry a shared session?

A transport spike for the multiplayer plan ([ADR 0011](../../../docs/adr/0011-a-shared-session-has-one-host-and-one-clock.md)):
two browsers joined by WebRTC data channels, a host that would run the simulation and a guest that
sends inputs and receives state. No game code is networked. The packets are the real encodings of
the game's `Intent`, a contact and a pose snapshot, sent at game rates.

**Everything here ran on one machine.** Two Chromium processes on the same Linux VM, no second
device, no internet peers. The numbers are the API's behaviour and its overheads, not a network's.
What a real network adds was emulated two ways (section 7), and the list of what could not be
tested at all is in section 10.

## Conclusion

Data channels carry this game's traffic comfortably. On the local path a 60 s run at every rate
tried lost nothing, reordered nothing and duplicated nothing, with a round trip of about 1 ms and
jitter under 4 ms at the 99th percentile. A two-player link at the suggested starting rates is
about 330 kbit/s, and a six-player host handles about 1.1 to 1.7 Mbit/s in total. With delay and
loss added on the real path it still carried everything up to 5% loss at a 100 ms round trip;
worse links than that need lower rates, and the worst tried (10% loss, 250 ms) was beyond it.

Start with:

| setting | start with | why |
| --- | --- | --- |
| channels | one unordered with `maxRetransmits: 0` for inputs and snapshots, one reliable and ordered for events, both negotiated up front | connects in about 25 ms here with no flags and no STUN |
| input packets | 60 a second, each carrying nine intents: the two new ticks and the seven before them (N = 8, 110 bytes) | 99 kbit/s up. Three packets lost in a row cost nothing. N = 2 at 60 Hz loses 1% of inputs at 2% loss; N = 8 loses none at 2% and 0.006% at 10% |
| snapshots | 60 a second for two players (394 bytes typical, 235 kbit/s down), 30 a second for six | six players at 60 Hz is 1.2 Mbit/s of upload at the host, at 30 Hz 0.66 |
| datagram size | at most 1100 bytes | 1160 still rides in one packet, 1170 is split in two, and half a datagram is none |
| backlog | skip an unreliable send while `bufferedAmount` is above about one packet (1200 bytes) | the channel is unreliable but still congestion-controlled: with no limit, a bad path delivered snapshots 5 s old |
| the host's loop | tick in a Worker, with a timer aimed at each tick's own time | exact 60 and 120 Hz, and it is the only loop that survives the tab going into the background |
| round trip | the transport's own ping and pong, a few a second | `getStats` gives the same value but only to the millisecond |

Three things the spike found that the plan should carry:

1. **The redundancy is a length of time, not a count.** Eight intents at 120 Hz are 67 ms of
   history. Pikachu Volleyball's eight are 320 ms, because it runs at 25 FPS. Against losses that
   come in bursts (Wi-Fi) eight ticks are thin: 5% loss in outages of 50 ms on average still cost
   1.2% of inputs at N = 8, and 0.02% at N = 32 (section 7). Start at N = 8, keep N a number in
   `src/config/`, and plan to send every intent since the last one the host acknowledged (the
   snapshot already carries that tick), which sizes the history to the link by itself and keeps
   an input alive through a skipped send. That last step was not measured here.
2. **A background host tab keeps going only if a Worker drives it.** In a hidden tab the main
   thread's timers drop to one a second and `requestAnimationFrame` stops. A Worker's timer keeps
   its 120 Hz, the main thread still answers the Worker's messages at 120 Hz, and the data channel
   keeps flowing, for the six and a half minutes measured (section 8). A host whose simulation is
   stepped from `requestAnimationFrame` or a main-thread timer freezes the game for everyone the
   moment its player switches tabs.
3. **"Unreliable" does not mean "unthrottled".** The channel does not resend, but the browser
   still slows it down when packets are lost. Through a relay that really lost packets, everything
   fitted up to 5% loss at a 100 ms round trip. At 10% loss with a 100 ms round trip, or 5% with
   250 ms, 120 inputs and 60 snapshots a second no longer fitted (a quarter to a third of input
   packets had to be skipped, and 16% to 26% of inputs never came even with N = 8), while 60
   inputs and 30 snapshots a second still lost no input. At 10% and 250 ms nothing tried fitted
   (section 7). So: send inputs at 60 Hz, not 120; watch `bufferedAmount`; and be ready to lower
   the snapshot rate on a bad link.

## 0. What ran and how to run it again

Chromium 158.0.8127.36 (Playwright 1.63, the headless shell unless a row says otherwise), Node 22,
a 4-core Linux VM. The host page and the guest page are in **separate browser processes** (two
`chromium.launch()` calls). The runner relays their handshake with `page.exposeFunction`.
`iceServers` is empty everywhere: no STUN, no TURN, no outside service.

```bash
cd experiments/multiplayer/webrtc-loopback
node check.ts                      # the encodings' round trips and the loopback transport, a second
node run.mjs sizes                 # packet sizes and the bandwidth tables, no browser
xvfb-run -a node run.mjs connect   # section 1 (without xvfb-run it skips the windowed browser)
node run.mjs cadence               # section 2, 8 minutes
node run.mjs traffic               # section 3, 5 minutes
node run.mjs limits                # section 4
node run.mjs wire                  # section 6, 5 minutes
node run.mjs impair                # section 7, 8 minutes
node run.mjs relay                 # section 7b, 6 minutes
RELAY_SET=factors node run.mjs relay   # section 7b: delay, loss and reordering one at a time
xvfb-run -a node run.mjs background                                 # section 8, 3 minutes
BG_ONLY=real BG_HIDDEN_MS=400000 xvfb-run -a node run.mjs background  # section 8, the long run
node run.mjs serve                 # by hand on real devices, section 8
```

Each prints its tables as Markdown (the ones below are those, trimmed) and writes its raw samples
outside the repository (`SPIKE_OUT`, by default a folder in the system's temp directory). The page is bundled with the
repository's own esbuild on each run; nothing is installed and nothing outside this folder is
touched.

| file | what it is |
| --- | --- |
| `codec.ts` | the three encodings, typed against the game's `Intent`, `ActionKind`, `Grade`, `AState` and `BallState` |
| `transport.ts` | the `Transport` interface, the WebRTC pair behind it, and the in-memory loopback |
| `impair.ts` | the delay, jitter and loss shim: pure, so it runs in the page and in Node |
| `page.ts`, `tick-worker.ts`, `index.html` | the test page and its Worker |
| `run.mjs`, `lib/` | the runner and its helpers (a UDP relay, a raw DevTools driver for the background test) |
| `check.ts` | the round-trip check |

## 1. Connecting

It connects with no STUN server and **no flags** in every setup tried. By default Chromium does not
put its address in a candidate: it offers an mDNS name (`<uuid>.local`), and the other browser
process resolved it here. `--disable-features=WebRtcHideLocalIpsWithMdns` makes it offer the
interface's address instead and is not needed (the relay experiment of section 7 uses it, to read
the ports). Only UDP host candidates were offered, and the machine's interface address was used,
not 127.0.0.1.

| setup | connects | candidate the host offered | the guest's candidate in use |
| --- | --- | --- | --- |
| headless shell, two browser processes, no flags | yes | host, UDP, mDNS name | peer-reflexive, UDP |
| headless shell, two browser processes, mDNS names off | yes | host, UDP, interface address | host, UDP |
| headless shell, one browser, two contexts, no flags | yes | host, UDP, mDNS name | host, UDP |
| full Chromium (new headless), two browser processes, no flags | yes | host, UDP, mDNS name | host, UDP |
| full Chromium (new headless), two browser processes, mDNS names off | yes | host, UDP, interface address | host, UDP |
| full Chromium (new headless), one browser, two contexts, no flags | yes | host, UDP, mDNS name | host, UDP |
| full Chromium with a window (xvfb), two browser processes, no flags | yes | host, UDP, mDNS name | host, UDP |
| full Chromium with a window (xvfb), two browser processes, mDNS names off | yes | host, UDP, interface address | host, UDP |

Time to both channels open, 10 runs each, headless shell, two browser processes, no flags (ms):

| runs | measured | min | median | mean | max |
| --- | --- | --- | --- | --- | --- |
| cold: two new browser processes each run | host page: `RTCPeerConnection` made to both channels open | 19.8 | 22.5 | 23.6 | 33.2 |
| cold | guest page: offer received to both channels open | 11.5 | 14.5 | 14.7 | 18.5 |
| cold | runner: host told to start to both pages open | 23.6 | 26.5 | 28.0 | 38.6 |
| warm: new pages in the same two processes | host page | 16.7 | 24.8 | 24.8 | 30.0 |
| warm | guest page | 8.7 | 14.6 | 14.5 | 18.8 |
| warm | runner | 19.9 | 29.6 | 29.3 | 35.3 |

One run's steps at the host: offer made at 6 ms, answer in at 15, ICE connected at 20, DTLS done at
21, unreliable channel open at 25.1, reliable at 25.6. The handshake is four to five round trips
after the offer and answer have crossed, so on a real path expect several times the round trip on
top of the signalling: through the relay of section 7 it took about 0.2 s at 25 ms each way, 0.5 s
at 50 ms, 0.9 s at 125 ms, and up to 2.5 s when 10% of the handshake's packets were lost.

## 2. Send cadence: which timer

Browser timers are coarse, so the same 60 and 120 Hz were asked of six drivers for 15 s each, and
the time of every tick taken at the point where `send()` would be called. "Busy" keeps the main
thread spinning for 8 ms of every frame, as drawing the game would. Gaps in ms; one run a cell on a
shared VM, so a few tenths of a millisecond between rows mean nothing.

Main thread idle:

| driver | 60 Hz asked: got | sd | p99 | max | within 1 ms | 120 Hz asked: got | sd | p99 | max | within 1 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main thread, `setInterval(1000 / hz)` | 62.5 | 1.05 | 19.8 | 24.2 | 90% | 125.0 | 0.56 | 10.8 | 11.3 | 95% |
| main thread, `setTimeout` aimed at each tick's own time | 60.0 | 0.94 | 20.0 | 21.3 | 92% | 120.0 | 0.40 | 9.3 | 11.0 | 98% |
| `requestAnimationFrame`, sending what has fallen due | 60.0 | 2.54 | 22.2 | 63.0 | 80% | 120.0 | 8.35 | 18.8 | 23.3 | 0.1% |
| Worker `setInterval`, wakes the main thread | 62.5 | 0.35 | 16.7 | 19.9 | 97% | 125.0 | 0.31 | 8.7 | 13.1 | 99% |
| Worker `setTimeout` aimed at each tick, wakes the main thread | 60.0 | 0.66 | 18.2 | 21.0 | 96% | 119.9 | 0.55 | 9.7 | 16.3 | 95% |
| Worker `Atomics.wait` to each tick, wakes the main thread | 60.0 | 0.67 | 19.2 | 21.6 | 93% | 120.0 | 0.48 | 10.0 | 14.6 | 97% |
| Worker that owns its channel and sends by itself | 60.0 | 0.69 | 18.8 | 20.8 | 95% | 120.0 | 0.43 | 9.3 | 13.4 | 98% |

Main thread busy 8 ms a frame:

| driver | 60 Hz asked: got | sd | p99 | max | within 1 ms | 120 Hz asked: got | sd | p99 | max | within 1 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| main thread, `setInterval(1000 / hz)` | 62.5 | 1.84 | 19.1 | 26.6 | 90% | 116.2 | 4.59 | 16.6 | 21.0 | 14% |
| main thread, `setTimeout` aimed at each tick's own time | 59.8 | 6.95 | 26.6 | 44.2 | 31% | 119.0 | 2.42 | 14.2 | 21.4 | 2% |
| `requestAnimationFrame`, sending what has fallen due | 60.0 | 6.96 | 32.0 | 86.1 | 54% | 120.1 | 8.35 | 17.6 | 24.7 | 0.1% |
| Worker `setInterval`, wakes the main thread | 62.0 | 7.02 | 28.4 | 173.8 | 70% | 125.1 | 4.67 | 16.2 | 19.3 | 15% |
| Worker `setTimeout` aimed at each tick, wakes the main thread | 59.8 | 4.81 | 32.1 | 93.7 | 72% | 119.8 | 5.76 | 14.9 | 26.6 | 0.6% |
| the same ticks, as the Worker made them | 59.8 | 1.97 | 22.0 | 38.8 | 88% | 119.8 | 0.64 | 9.3 | 26.6 | 98% |
| Worker `Atomics.wait` to each tick, wakes the main thread | 60.0 | 1.60 | 21.3 | 36.0 | 89% | 120.0 | 6.67 | 16.2 | 22.4 | 0.9% |
| Worker that owns its channel and sends by itself | 60.0 | 0.94 | 19.9 | 22.9 | 91% | 119.8 | 0.71 | 9.3 | 24.0 | 98% |
| the same packets, arriving at the guest | 60.0 | 2.47 | 25.9 | 32.4 | 75% | 119.8 | 0.99 | 10.6 | 25.0 | 92% |

What it says:

- **`setInterval` runs at the wrong rate.** A timer's delay is cut to whole milliseconds, so 16.67
  becomes 16 (62.5 Hz) and 8.33 becomes 8 (125 Hz). A loop has to aim each timer at its tick's own
  time (`t0 + k * period`) and round the delay up. Done that way, the main thread and a Worker both
  hold exactly 60 and 120 Hz with a standard deviation of half a millisecond to a millisecond.
- **`requestAnimationFrame` cannot give 120 Hz**: it runs at the display's rate (60 here), so 120
  packets a second leave as 60 pairs.
- **The steadiest is a Worker timer aimed at each tick**, and it is the only one that is not at the
  mercy of the main thread. Once the main thread is busy, every driver that ends on the main thread
  degrades together, whatever woke it: at 120 Hz between 0.1% and 15% of ticks land within a
  millisecond. The Worker's own ticks stay steady (98%).
- **A Worker can own a data channel.** `RTCDataChannel` is transferable in this Chromium: the page
  creates the channel, posts it to the Worker, and the Worker sends on it. Its sends stay as steady
  with a busy main thread as with an idle one. `Atomics.wait` bought nothing over a timer and needs
  the page to be cross-origin isolated (two response headers the site does not send today).

## 3. Traffic at game rates, 60 s a run

The guest sent input packets (N = 8, 110 bytes) and the host snapshots (twelve athletes, three of
them mid-action, 394 bytes), both driven by the Worker timer, with a contact event four times a
second on the reliable channel and a ping twenty times a second each way. Every packet also
carried 8 bytes that a game would not send: the sender's `performance.now()`, which is what the
jitter and latency below are computed from.

Delivery:

| run | direction | bytes with the stamp | sent | received | lost | duplicates | out of order | `send` refused |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| input 60 / snapshot 60 | guest to host | 118 | 3599 | 3599 | 0 | 0 | 0 | 0 |
| input 60 / snapshot 60 | host to guest | 402 | 3599 | 3599 | 0 | 0 | 0 | 0 |
| input 60 / snapshot 30 | guest to host | 118 | 3598 | 3598 | 0 | 0 | 0 | 0 |
| input 60 / snapshot 30 | host to guest | 402 | 1799 | 1799 | 0 | 0 | 0 | 0 |
| input 120 / snapshot 60 | guest to host | 118 | 7198 | 7198 | 0 | 0 | 0 | 0 |
| input 120 / snapshot 60 | host to guest | 402 | 3599 | 3599 | 0 | 0 | 0 | 0 |
| input 120 / snapshot 120 | guest to host | 118 | 7188 | 7188 | 0 | 0 | 0 | 0 |
| input 120 / snapshot 120 | host to guest | 402 | 7187 | 7187 | 0 | 0 | 0 | 0 |

All 240 reliable events of each run arrived, in order.

Timing (ms). Jitter is how much the gap between two arrivals differs from the gap between their
sends. One-way latency uses the far clock's offset as the pings measured it.

| run | direction | send gap sd | send gap max | arrival gap sd | arrival gap max | jitter mean | p95 | p99 | max | latency mean | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| input 60 / snapshot 60 | guest to host | 0.70 | 32.2 | 0.87 | 32.2 | 0.23 | 0.70 | 2.60 | 5.80 | 0.84 | 1.06 | 2.55 | 6.45 |
| input 60 / snapshot 60 | host to guest | 0.66 | 27.0 | 0.84 | 27.0 | 0.21 | 0.50 | 2.30 | 7.00 | 0.82 | 1.10 | 2.10 | 7.80 |
| input 60 / snapshot 30 | guest to host | 0.85 | 35.6 | 1.25 | 39.3 | 0.41 | 1.50 | 3.70 | 22.30 | 0.84 | 1.25 | 3.65 | 22.65 |
| input 60 / snapshot 30 | host to guest | 0.68 | 39.9 | 1.29 | 55.3 | 0.36 | 1.50 | 3.10 | 21.80 | 0.81 | 1.30 | 3.30 | 22.20 |
| input 120 / snapshot 60 | guest to host | 0.58 | 20.6 | 0.88 | 21.0 | 0.27 | 0.90 | 3.00 | 7.60 | 0.66 | 0.95 | 2.95 | 8.05 |
| input 120 / snapshot 60 | host to guest | 0.67 | 24.4 | 0.83 | 24.4 | 0.21 | 0.60 | 2.80 | 4.60 | 0.69 | 0.95 | 2.15 | 5.25 |
| input 120 / snapshot 120 | guest to host | 0.93 | 67.6 | 1.30 | 84.2 | 0.25 | 0.50 | 2.90 | 76.00 | 0.70 | 0.95 | 2.56 | 76.55 |
| input 120 / snapshot 120 | host to guest | 1.00 | 78.1 | 1.22 | 77.6 | 0.23 | 0.60 | 2.60 | 26.70 | 0.67 | 0.95 | 2.35 | 30.05 |

The worst gaps (20 to 80 ms, once or twice a run) are the sender stalling, not the channel: the
largest send gap and the largest arrival gap of a run match. They are the browser or the VM being
descheduled, and a real device will have its own.

Round trip by ping and pong on the unreliable channel (ms), 1200 samples a side:

| run | pinged by | mean | median | p95 | p99 | max | `getStats`' own figure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| input 60 / snapshot 60 | guest | 1.11 | 1.00 | 1.80 | 3.30 | 16.50 | 1 |
| input 60 / snapshot 60 | host | 1.04 | 0.90 | 1.60 | 3.40 | 16.30 | 1 |
| input 60 / snapshot 30 | guest | 1.25 | 1.00 | 2.61 | 5.50 | 12.30 | 1 |
| input 60 / snapshot 30 | host | 1.13 | 0.90 | 2.60 | 5.30 | 8.70 | 1 |
| input 120 / snapshot 60 | guest | 1.07 | 0.90 | 2.10 | 4.00 | 12.60 | 1 |
| input 120 / snapshot 60 | host | 1.08 | 0.90 | 2.00 | 4.00 | 10.00 | 1 |
| input 120 / snapshot 120 | guest | 0.85 | 0.70 | 1.40 | 3.70 | 31.70 | 1 |
| input 120 / snapshot 120 | host | 1.05 | 0.90 | 1.50 | 3.70 | 32.30 | 1 |

`RTCIceCandidatePairStats.currentRoundTripTime` agrees but is given in whole milliseconds and is
refreshed only every few seconds: use the transport's own ping.

`bufferedAmount` of the unreliable channel (bytes):

| run | direction | most found waiting before a send | sends that found anything waiting | most just after a send |
| --- | --- | --- | --- | --- |
| input 60 / snapshot 60 | guest to host | 0 | 0% | 118 |
| input 60 / snapshot 60 | host to guest | 9 | 0.03% | 411 |
| input 60 / snapshot 30 | guest to host | 0 | 0% | 118 |
| input 60 / snapshot 30 | host to guest | 0 | 0% | 402 |
| input 120 / snapshot 60 | guest to host | 118 | 0.17% | 236 |
| input 120 / snapshot 60 | host to guest | 0 | 0% | 402 |
| input 120 / snapshot 120 | guest to host | 245 | 0.11% | 363 |
| input 120 / snapshot 120 | host to guest | 419 | 0.21% | 821 |

`send()` adds the message to `bufferedAmount` at once and the browser's network thread takes it
off again within the same tick. On a clear path the queue is empty at the next send (at most one
earlier packet still there, in 0.2% of sends). So a `bufferedAmount` above a packet or two at send
time means the path is not keeping up, which is what section 7 uses it for.

## 4. Limits

`RTCSctpTransport.maxMessageSize` is 262144 and `maxChannels` 65535.

| what | result |
| --- | --- |
| one message of 1 KiB, 16 KiB, 64 KiB, 256 KiB (262144) | accepted and delivered whole, on both channels |
| one message of 262145 bytes, or 1 MiB | `send()` throws `TypeError: ... larger than max-message-size`; the channel stays open |
| the largest datagram that is one packet | 1160 bytes is one packet, 1170 is two (2400 is three) |
| 16384 messages of 1 KiB sent in one loop | accepted, `bufferedAmount` reaches 16 MiB |
| the 16385th | `send()` throws `OperationError: ... send queue is full`; the channel stays open |
| what arrives of such a flood | reliable channel: all 16384. Unreliable channel: 92% to 99% |
| 1000 messages of 1 KiB sent in one loop on the unreliable channel | all accepted; 92.5% arrived in one run, all of them in another |
| time for the 16 MiB to leave | 0.7 to 12 s, very different from run to run |

For the game: a snapshot must stay **under about 1160 bytes** to ride in one packet. Past that it
is split, and on the unreliable channel a split message arrives only if every piece does. The
twelve-athlete snapshot is 352 to 520 bytes. The transport's `MAX_DATAGRAM_BYTES` is set at 1100
to leave room. Nothing the game sends comes near the message-size or queue limits: the queue limit
matters only as proof that the unreliable channel **does queue** when it is sent faster than the
path takes, and that it drops packets under a burst even with no network between the two ends.

## 5. Packet layouts

Implemented in [`codec.ts`](codec.ts), little-endian, with a round-trip check in
[`check.ts`](check.ts) (2000 random packets of each kind; `node check.ts`). The first byte of every
packet is its type; 0xFE and 0xFF are the transport's ping and pong.

### (a) Input packet: `11 + 11 x (1 + N)` bytes, unreliable channel

One intent is 11 bytes:

| offset | type | field |
| --- | --- | --- |
| 0 | i8 | `moveX` x 127 |
| 1 | i8 | `moveZ` x 127 |
| 2 | u16 | `yaw`, 65536 steps a turn (0.0055 degrees) |
| 4 | i16 | `pitch`, 32767 = pi |
| 6 | u24 | bits 0-5 `pressed`, 6-11 `released`, 12-17 `held` (jump, attack, block, set, pass, toss), 18 `sprint`, 19 `steering`, 20 `helped`, 21 `firstPerson` |
| 9 | u16 | `keys`, one bit for each of `COMMAND_KEYS` (Digit1-9, B, G, H, N, F, T) |

The packet:

| offset | type | field |
| --- | --- | --- |
| 0 | u8 | type (1) |
| 1 | u8 | seat |
| 2 | u32 | tick of the newest intent |
| 6 | u32 | `ackTick`: the newest snapshot tick this guest has seen |
| 10 | u8 | count (1 + N) |
| 11 | 11 x count | intents, newest first: entry k is for tick `tick - k` |

| N | 0 | 2 | 4 | 8 | 16 | 32 |
| --- | --- | --- | --- | --- | --- | --- |
| bytes | 22 | 44 | 66 | 110 | 198 | 374 |

Notes for whoever builds on it:

- `pressed`, `released` and `held` are lists in the game and bit masks on the wire. Nothing is
  lost: `readIntent` always produces them in the order of its bindings, and decoding lists them in
  that order. A test in the game should hold that order if this encoding is adopted.
- The guest should predict with the intent as it comes back off the wire (`quantiseIntent`), so it
  and the host act on the same numbers. `yaw` comes back wrapped to -pi..pi.
- `keys` in the game is "pressed and not yet acted on", so it repeats frame after frame until a
  drill takes it. Across a link that needs a decision: send the press once (an edge, like
  `pressed`) and let the host hold it.
- Consecutive intents mostly differ in `yaw` and `pitch` only. Sending the older ones as
  differences would cut them to 1 to 5 bytes each. Not done here: the plain form is already small.

### (b) Contact event: 105 bytes, reliable channel

| offset | type | field |
| --- | --- | --- |
| 0 | u8 | type (2) |
| 1 | u32 | tick |
| 5 | u8 | athlete id |
| 6 | u8 | kind (swing, windup, block, pass, set, toss, serve) |
| 7 | u8 | grade (0 none, then Perfect, Good, Early, Late, Miss) |
| 8 | f64 x 9 | ball `p`, `v`, `w` |
| 80 | f64 x 3 | `knuckle`, `kt`, `seed` |
| 104 | u8 | bit 0 `rest`, bit 1 `onTape`, bits 2-3 `rod` + 1 |

The ball is sent as doubles so a guest starts the new flight from the host's numbers exactly; as
floats the event would be 57 bytes, and at a few events a second that buys nothing. The net's top
and the antennae (`tapeY` and the rest, `ant`) are not in it: a hand does not move them.

### (c) Pose snapshot: 352 to 520 bytes for twelve athletes, unreliable channel

Asked for as an estimate; it has a working encoder too, so the traffic above carried its real
size. `10 + 25 x athletes + 14 x athletes mid-action + 42`.

| part | offset | type | field |
| --- | --- | --- | --- |
| header (10) | 0 | u8 | type (3) |
| | 1 | u32 | tick |
| | 5 | u32 | `ackTick`: the newest input tick of this guest the host has acted on |
| | 9 | u8 | athletes |
| athlete (25) | 0 | u8 | id |
| | 1 | i16 x 3 | feet `pos`, mm |
| | 7 | i16 x 3 | `vel`, mm/s |
| | 13 | u16 | `yaw` |
| | 15 | u8 | bits 0-2 `state`, 3-4 `airIntent`, 7 an action follows |
| | 16 | u8 x 4 | ticks in this state (`stateT`), since take-off (`takeoffT`), into the plant (`loadT`), since the split step (`splitT`), each up to 255 |
| | 20 | u8 | `jumpH`, cm |
| | 21 | u8 x 3 | `landImpact`, `sprint`, and `low` and `alert` in 4 bits each |
| | 24 | i8 | `reachX`, cm |
| action (14) | 0 | u8 | bits 0-2 `kind`, 3-5 `grade`, 6 `held`, 7 `resolved` |
| | 1 | u8 | `tip`, `push`, `miss`, `absorbing`, left hand |
| | 2 | u16 | ticks since `t0` |
| | 4 | i16 | ticks until `contactT` |
| | 6 | i16 x 3 | `contactPoint`, mm |
| | 12 | u8 x 2 | `charge`, `press` |
| ball (42) | 0 | f32 x 3 | `p` |
| | 12 | f32 x 3 | `v` |
| | 24 | i16 x 3 | `w`, 0.01 rad/s |
| | 30 | u8 | `knuckle` |
| | 31 | u16 | ticks since the float's hit (`kt`) |
| | 33 | u8 | `rest`, `onTape`, `rod` |
| | 34 | i16 x 4 | the net's top: `tapeY`, `tapeZ` (0.1 mm), `tapeVy`, `tapeVz` (mm/s) |

The fields are the ones `src/character/athleteView.ts` reads to draw an athlete. Left out, and why:
`gaitPhase`, `lookAt`, `ballPos`, `ballVel` (the guest can derive them from what it has), a block's
`hands` and `arms` plates (four plates of positions each: they would add about 50 bytes to a
blocker and are better rebuilt on the guest from the pose), the antennae's bends (`ant`, about a
dozen doubles, for looks only), and everything the guest's own athlete needs to be *predicted*
rather than drawn (`loadApproach`, `hopH`, `plantCarry`, `stillT` and the rest of the athlete's
simulation state). That last one is a separate, larger packet for one athlete and is the plan's to
size.

## 6. Bandwidth

Measured from `getStats` over 20 s for each row: the browser's count of bytes handed to UDP, plus
28 bytes of IPv4 and UDP headers for each packet. **Each data packet costs 78 bytes on top of its
payload**: 28 of SCTP, 22 of DTLS 1.3 (`tlsVersion` FEFC with TLS_AES_128_GCM_SHA256, by
`getStats`), 28 of IPv4 and UDP (and the payload is padded to a multiple of 4). An input packet of 110 bytes is 190 on the wire. Acknowledgements cost 16 bytes for each
packet received when they can ride on a packet going the other way, or a 78-byte packet of their
own for every two received when not.

As measured, packets carrying the spike's 8-byte stamp:

| guest sends | packets/s | kbit/s | host sends | packets/s | kbit/s | link, kbit/s |
| --- | --- | --- | --- | --- | --- | --- |
| 60 Hz x 110 B (N = 8) | 60 | 94.9 | nothing (acknowledgements only) | 30 | 18.7 | 113.6 |
| 120 Hz x 110 B | 120 | 189.8 | nothing | 60 | 37.4 | 227.3 |
| nothing | 15 | 9.4 | 30 Hz x 394 B | 30 | 115.5 | 124.8 |
| nothing | 30 | 18.7 | 60 Hz x 394 B | 60 | 231.2 | 249.9 |
| nothing | 60 | 37.4 | 120 Hz x 394 B | 120 | 462.3 | 499.8 |
| 60 Hz x 110 B | 60 | 98.7 | 30 Hz x 394 B | 60 | 134.3 | 233.0 |
| 60 Hz x 110 B | 60 | 102.6 | 60 Hz x 394 B | 60 | 238.9 | 341.5 |
| 120 Hz x 110 B | 120 | 197.5 | 60 Hz x 394 B | 119 | 273.3 | 470.8 |
| 120 Hz x 110 B | 131 | 209.9 | 120 Hz x 394 B | 131 | 482.7 | 692.5 |
| 60 Hz x 44 B (N = 2) | 60 | 70.1 | 60 Hz x 394 B | 60 | 238.7 | 308.8 |
| 120 Hz x 44 B (N = 2) | 120 | 132.3 | 60 Hz x 394 B | 120 | 268.5 | 400.9 |
| 120 Hz x 66 B (N = 4) | 120 | 155.4 | 60 Hz x 394 B | 120 | 268.6 | 424.0 |

A model built from those constants (`node run.mjs sizes`) reproduces the measured rows to within
2%, and gives the tables below for packets without the stamp.

One stream, nothing coming back:

| packet | bytes | on the wire | kbit/s at 30 Hz | 60 Hz | 120 Hz |
| --- | --- | --- | --- | --- | --- |
| input, N = 0 | 22 | 102 | 24 | 49 | 98 |
| input, N = 2 | 44 | 122 | 29 | 59 | 117 |
| input, N = 4 | 66 | 146 | 35 | 70 | 140 |
| input, N = 8 | 110 | 190 | 46 | 91 | 182 |
| snapshot, 12 athletes, none acting | 352 | 430 | 103 | 206 | 413 |
| snapshot, 12 athletes, 3 acting | 394 | 474 | 114 | 228 | 455 |
| snapshot, 12 athletes, all acting | 520 | 598 | 144 | 287 | 574 |

A session (kbit/s, IPv4, snapshot with 3 of 12 acting). Two players are one link. Six players are
one host and five guests in a star, so five links meet at the host.

| input Hz | N | snapshot Hz | guest to host, a link | host to guest, a link | a link both ways (two players) | host sends, six players | host receives, six players | host total, six players |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 8 | 30 | 49 | 118 | 167 | 588 | 247 | 835 |
| 60 | 2 | 30 | 62 | 132 | 195 | 662 | 312 | 974 |
| 60 | 8 | 30 | 95 | 132 | 228 | 662 | 475 | 1138 |
| 60 | 2 | 60 | 66 | 235 | 301 | 1176 | 331 | 1507 |
| 60 | 4 | 60 | 78 | 235 | 313 | 1176 | 389 | 1565 |
| **60** | **8** | **60** | **99** | **235** | **334** | **1176** | **494** | **1670** |
| 120 | 4 | 60 | 148 | 265 | 413 | 1325 | 739 | 2064 |
| 120 | 8 | 60 | 190 | 265 | 455 | 1325 | 950 | 2275 |
| 120 | 8 | 120 | 198 | 470 | 668 | 2352 | 989 | 3341 |

Reading it:

- **Headers are most of an input packet.** Going from N = 2 to N = 8 adds 66 bytes to a packet
  that already costs 122 on the wire: 33 kbit/s at 60 Hz. Redundancy is cheap.
- **Sending inputs at 120 Hz instead of 60 doubles the upstream for no more history.** A 60 Hz
  packet carries both new ticks. What 120 Hz buys is up to 8 ms less wait for an input to leave.
- **The snapshot stream is what the host's upload pays for**, and it grows with the number of
  guests: 235 kbit/s a guest at 60 Hz. Six players at 60 Hz is 1.2 Mbit/s of upload at the host;
  at 30 Hz it is 0.66. In a real six-player session the snapshot for each guest could also leave
  out what that guest predicts itself.
- An IPv6 path adds 20 bytes a packet (about 10 kbit/s for each 60 Hz stream), and a peer that
  only speaks DTLS 1.2 about 15 more.

## 7. Impairment: delay, jitter, loss

`tc netem` could not be used: there is no `tc` in this container, and its kernel is built without
netem (`CONFIG_NET_SCH_NETEM is not set`) and without loadable modules. Two things stand in for it.

### 7a. The shim in the page

[`impair.ts`](impair.ts), switched on with `transport.impair({ delayMs, jitterMs, loss, burst?, seed? })`
on either transport. It acts on **receive**: each datagram is dropped with the chance asked for
(on its own draw, or in bursts of a mean length), or handed over after `delayMs` moved by a uniform
draw in `-jitterMs..+jitterMs`, so packets overtake each other. Reliable events are only delayed
and keep their order. It keeps no clock and no timer of its own, so the same code runs live in the
page and at any speed in Node over the loopback. The same seed drops the same packets.

Live on both pages of a real link, 10 s each, inputs at 120 Hz up and snapshots at 60 Hz down:

| asked: delay ms | jitter ms | loss | round trip measured: mean | min | max | inputs lost | snapshots lost | inputs arriving out of order | inputs missed, N = 0 | N = 2, 4, 8 | events |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 25 | +-10 | 2% | 53.7 | 32.5 | 72.5 | 2.2% | 1.2% | 17% | 2.3% | 0 | 40 of 40 |
| 50 | +-10 | 2% | 104.4 | 83.8 | 122.8 | 1.9% | 3.5% | 17% | 1.9% | 0 | 40 of 40 |
| 75 | +-10 | 2% | 154.1 | 134.7 | 175.7 | 2.3% | 3.5% | 18% | 2.3% | 0 | 40 of 40 |
| 125 | +-10 | 2% | 253.7 | 232.6 | 274.4 | 1.9% | 3.3% | 17% | 1.9% | 0 | 40 of 40 |
| 50 | +-30 | 0% | 103.2 | 46.0 | 160.7 | 0% | 0% | 51% | 0 | 0 | 40 of 40 |
| 50 | +-30 | 5% | 105.8 | 50.8 | 160.0 | 5.6% | 4.3% | 49% | 5.7% | 0 | 40 of 40 |
| 75 | +-30 | 10% | 153.5 | 95.0 | 209.5 | 10.8% | 10.7% | 49% | 11.1% | 0 | 40 of 40 |
| 125 | +-30 | 10% | 253.8 | 196.6 | 308.9 | 9.9% | 11.7% | 47% | 10.1% | 0 | 40 of 40 |

The round trip comes out at twice the delay plus about 4 ms (a timer hands each packet over, to the
millisecond). With jitter wider than the gap between packets, a sixth to a half of them arrive out
of order: the receiver must go by the tick in the packet, never by arrival order.

### How many packets in a row must be lost before an input is missed

Every packet carries the newest intent and the N before it, so a packet that is lost is made up
for by the next one that is not. Lose exactly k packets in a row (loopback, scripted):

| packets lost in a row | 120 packets/s, 1 tick each: N = 0 | N = 2 | N = 4 | N = 8 | 60 packets/s, 2 ticks each: N = 2 | N = 4 | N = 8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| 2 | 2 | 0 | 0 | 0 | 3 | 1 | 0 |
| 3 | 3 | 1 | 0 | 0 | 5 | 3 | 0 |
| 4 | 4 | 2 | 0 | 0 | 7 | 5 | 1 |
| 5 | 5 | 3 | 1 | 0 | 9 | 7 | 3 |
| 8 | 8 | 6 | 4 | 0 | 15 | 13 | 9 |
| 9 | 9 | 7 | 5 | 1 | 17 | 15 | 11 |
| 10 | 10 | 8 | 6 | 2 | 19 | 17 | 13 |

At one tick a packet an input is missed only when **N + 1 packets in a row** are lost. At two
ticks a packet the history is spent twice as fast: N = 8 survives three in a row and the fourth
costs one input, and N = 2 does not survive even one. N = 8 is 67 ms of ticks either way: eight
packets in a row at 120 a second (67 ms with nothing arriving), three in a row at 60 (50 ms). (At
60 packets a second N = 0 would leave out every other tick with nothing lost at all; the least
that works there is N = 1.)

### How many inputs are missed at each loss level

Over the loopback through the shim, 2,000,000 ticks a row (4.6 hours of play), each packet lost
on its own draw:

| packets lost | 120 packets/s: N = 0 | N = 2 | N = 4 | N = 8 | 60 packets/s: N = 2 | N = 4 | N = 8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2% | 2.01% | 0.0011% (21) | 0 | 0 | 1.03% | 0.018% (362) | 0 |
| 5% | 5.01% | 0.014% (271) | 0.0001% (2) | 0 | 2.63% | 0.14% | 0.0008% (16) |
| 10% | 10.01% | 0.10% (2060) | 0.0008% (16) | 0 | 5.51% | 0.56% | 0.0058% (115) |

At 120 packets a second this is `loss^(N + 1)` to the digit (0.1% is 10% cubed). The same shim on a
**real data channel**, one 60 s run at each rate, every loss level drawn eight times over for each
packet received (57,000 ticks judged a row):

| packets lost | 120 packets/s: N = 0 | N = 2 | N = 4 | N = 8 | 60 packets/s: N = 2 | N = 4 | N = 8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2% | 1.95% | 0 | 0 | 0 | 1.00% | 0.019% (11) | 0 |
| 5% | 4.89% | 0.0053% (3) | 0 | 0 | 2.48% | 0.098% (56) | 0 |
| 10% | 10.02% | 0.12% (66) | 0.0053% (3) | 0 | 5.36% | 0.52% | 0.011% (6) |

Real loss comes in runs, and then the count of packets matters less than the length of time the
history spans. The same 5% and 10%, in bursts of three packets on average:

| packets lost | 120 packets/s: N = 0 | N = 2 | N = 4 | N = 8 | 60 packets/s: N = 2 | N = 4 | N = 8 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 5%, bursts of 3 | 5.00% | 2.21% | 0.98% | 0.19% | 4.15% | 2.76% | 1.23% |
| 10%, bursts of 3 | 10.01% | 4.44% | 1.98% | 0.40% | 8.33% | 5.54% | 2.45% |

And 5% lost in outages of a mean length, with longer histories (500,000 ticks a row):

| packets/s | mean outage | N = 8 (67 ms of history, 110 B) | N = 16 (133 ms, 198 B) | N = 32 (267 ms, 374 B) |
| --- | --- | --- | --- | --- |
| 120 | 25 ms | 0.21% | 0.011% | 0 |
| 120 | 50 ms | 1.21% | 0.28% | 0.022% |
| 120 | 100 ms | 2.53% | 1.29% | 0.33% |
| 60 | 25 ms | 0.12% | 0.0004% | 0 |
| 60 | 50 ms | 1.31% | 0.29% | 0.017% |
| 60 | 100 ms | 2.58% | 1.23% | 0.30% |

The send rate barely moves these: what matters is whether the history is longer than the outage.

An input the redundancy saves arrives late, by a packet's gap for each packet lost before it. From
an input being made to the host having it, 50 ms one way, 120 packets a second (ms, loopback):

| jitter | loss | N = 2: median | p99 | p99.9 | max | N = 8: median | p99 | p99.9 | max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none | 0% | 50 | 50 | 50 | 50 | 50 | 50 | 50 | 50 |
| none | 5% | 50 | 58 | 67 | 67 | 50 | 58 | 67 | 83 |
| none | 10% | 50 | 58 | 67 | 67 | 50 | 67 | 75 | 100 |
| +-10 ms | 0% | 49 | 59 | 60 | 60 | 49 | 59 | 60 | 60 |
| +-10 ms | 5% | 50 | 63 | 68 | 77 | 50 | 63 | 68 | 85 |
| +-10 ms | 10% | 50 | 66 | 75 | 77 | 50 | 66 | 75 | 96 |
| +-30 ms | 0% | 40 | 74 | 79 | 80 | 40 | 69 | 76 | 80 |
| +-30 ms | 5% | 41 | 76 | 85 | 97 | 41 | 71 | 78 | 95 |
| +-30 ms | 10% | 42 | 79 | 90 | 97 | 42 | 73 | 81 | 103 |

So a host that wants 99.9% of inputs in hand when it steps a tick has to run the guest's inputs
about `delay + jitter + two or three packet gaps` behind: 75 ms at 50 +-10 ms and 10% loss. The
other delays (25, 75, 125 ms) shift every number by the difference and change nothing else. With
jitter the redundancy also helps with no loss at all: a later packet that travelled faster brings
the input sooner (p99 69 against 74 ms).

### 7b. A relay on the real path

The shim cannot show what the browser itself does when packets go missing, because the browser
never knows. So the runner can also stand between the two browsers ([`lib/relay.mjs`](lib/relay.mjs)):
it rewrites each side's candidate as it relays the handshake, so each browser sends its UDP to a
socket of the runner, which passes it on late, or not at all. This loses and delays everything:
the browsers' acknowledgements, retransmissions and keep-alives too. 20 s a row, N = 8, ten
reliable events a second from the host, the transport skipping a datagram when more than 1200
bytes are waiting. Trips are one way, median / p95 / max in ms.

| relay adds each way | input / snapshot Hz | round trip median | input trip | input packets skipped | inputs missed, N = 2 | N = 8 | snapshots skipped | snapshot trip | reliable event trip |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| nothing | 120 / 60 | 1 | 1 / 2 / 10 | 0% | 0 | 0 | 0% | 1 / 1 / 11 | 1 / 3 / 9 |
| 25 +-10 ms, 2% loss | 120 / 60 | 51 | 25 / 34 / 114 | 0% | 0.04% (1) | 0 | 0% | 26 / 34 / 113 | 25 / 35 / 137 |
| 50 +-10 ms, 2% | 120 / 60 | 100 | 51 / 59 / 95 | 0% | 0 | 0 | 0% | 50 / 59 / 101 | 53 / 61 / 216 |
| 50 +-30 ms, 5% | 120 / 60 | 101 | 51 / 78 / 86 | 0% | 0.04% (1) | 0 | 0% | 51 / 77 / 83 | 51 / 106 / 333 |
| 50 +-30 ms, 10% | 120 / 60 | 103 | 55 / 167 / 1053 | 31% | 30% | 26% | 0% | 50 / 76 / 79 | 50 / 185 / 920 |
| 50 +-30 ms, 10% | 60 / 30 | 101 | 53 / 78 / 82 | 0% | 4.7% | 0 | 0% | 52 / 77 / 81 | 59 / 234 / 510 |
| 75 +-30 ms, 10% | 120 / 60 | 158 | 82 / 544 / 1472 | 48% | 49% | 44% | 30% | 81 / 184 / 912 | 101 / 762 / 1373 |
| 75 +-30 ms, 10% | 60 / 30 | 154 | 79 / 241 / 1208 | 13% | 16% | 10% | 0.8% | 76 / 102 / 267 | 92 / 332 / 638 |
| 125 ms, no jitter, no loss | 120 / 60 | 251 | 126 / 127 / 137 | 0% | 0 | 0 | 0% | 126 / 127 / 136 | 126 / 127 / 130 |
| 125 +-30 ms, no loss | 120 / 60 | 257 | 126 / 154 / 157 | 0% | 0 | 0 | 18% | 140 / 197 / 261 | 139 / 191 / 235 |
| 125 ms, no jitter, 5% | 120 / 60 | 271 | 126 / 326 / 1707 | 23% | 21% | 16% | 48% | 147 / 290 / 591 | 186 / 450 / 657 |
| 125 +-30 ms, 5% | 120 / 60 | 272 | 129 / 343 / 1102 | 38% | 35% | 29% | 33% | 148 / 230 / 409 | 145 / 371 / 510 |
| 125 +-30 ms, 5% | 60 / 30 | 251 | 124 / 151 / 155 | 0% | 2.3% | 0 | 6% | 127 / 153 / 561 | 139 / 493 / 1091 |
| 125 +-30 ms, 10% | 120 / 60 | 273 | 141 / 538 / 2358 | 63% | 63% | 55% | 47% | 154 / 268 / 1055 | 192 / 769 / 1062 |
| 125 +-30 ms, 10% | 60 / 30 | 264 | 137 / 531 / 1307 | 28% | 30% | 23% | 15% | 128 / 169 / 758 | 258 / 1361 / 1923 |

In the rows for 50 +-30 ms at 10% and for 125 +-30 ms at 5% and 60 / 30, the relay's jitter kept
packets in order; in the others it reordered them. It made no difference: 125 +-30 ms with no loss
gave the same row both ways.

The same two worst paths with **no backlog limit** (every packet handed to the channel):

| relay adds each way | input / snapshot Hz | round trip median | input trip | snapshot trip | inputs missed, N = 8 |
| --- | --- | --- | --- | --- | --- |
| 75 +-30 ms, 10% | 120 / 60 | 314 | 127 / 2475 / 2796 | 84 / 233 / 1277 | 0.6% |
| 125 +-30 ms, 10% | 120 / 60 | 7990 | 1104 / 1620 / 1753 | 5056 / 12121 / 12633 | 1.3% (and half the snapshots had not arrived when the run ended) |

What the relay shows that the shim does not:

- **Up to 5% loss at a 100 ms round trip, the real path behaves as the shim says.** Nothing is
  skipped, no input is missed at N = 8, and the lost packets are simply gone.
- **Past that, the channel cannot keep up with the game, and it queues.** The unreliable channel
  does not resend, but the browser's congestion control still slows it down whenever packets are
  lost, and then it sends less than it is given. With no limit the surplus waits in the browser:
  snapshots arrived 5 s old and inputs over a second old. With the limit the surplus is thrown away
  instead, so what arrives is fresh, but a third to two thirds of input packets were skipped and N =
  8 no longer covered the gaps. Loss is the cause: 125 ms of plain delay, and jitter with or
  without reordering, starved nothing on their own (jitter alone made the host skip a sixth of its
  snapshots, harmlessly).
- **Sending less fixes it up to a point.** At 60 inputs and 30 snapshots a second, 10% loss at a
  100 ms round trip and 5% at 250 ms lost no input at N = 8. At 10% and a 250 ms round trip nothing
  tried fitted: that link is below what this transport can carry at any rate tried.
- **A reliable event can be very late.** Its median trip is the path's delay, but with 5% loss one
  in twenty took 100 to 500 ms, and with 10% the slowest took 1 to 2 s, because a lost event waits
  for a retransmission and everything behind it waits too. A guest must not need the contact event
  to arrive before the snapshot that shows the ball's new flight.
- Connecting took about 0.2 s at 25 ms each way, 0.5 s at 50 ms and 0.9 s at 125 ms (four to five
  round trips), and up to 2.5 s when 10% of the handshake's packets were lost.

These rows are single 20 s runs of a random process, and the same row run twice differs by ten
points or more once the channel is starved. Read them for where the cliff is, not for the digits.

## 8. The host's tab in the background

The host page ran three loops at 120 Hz, each sending a 16-byte packet a tick: a main-thread timer;
a Worker's timer that wakes the main thread, which sends; and a Worker that owns a channel and
sends by itself. The guest counted what arrived of each.

What was tried, and what it took to hide a tab at all:

| way of hiding the host's tab | did the page become hidden |
| --- | --- |
| headless shell under Playwright, another page brought to the front | no: `visibilityState` stays `visible`, every loop keeps 120 Hz |
| headless shell under Playwright, `Page.setWebLifecycleState` `frozen` over the DevTools protocol | no: no `freeze` event, every loop keeps 120 Hz |
| Chromium with a window (xvfb) under Playwright, a second tab in front, with and without Playwright's three no-throttle flags | no: still `visible`. Playwright switches on focus emulation for every page it drives, and turning it off from a second DevTools session did not undo it |
| Chromium with a window (xvfb) under Playwright, window minimised (`Browser.setWindowBounds`) | no: there is no window manager under xvfb and the window stays `normal` |
| **Chromium with a window (xvfb) started by hand and driven over the raw DevTools protocol, a second tab opened in front** | **yes: `visibilitychange` to `hidden`, and back to `visible` when the host's tab is activated again** |

The last one is a real background tab of a real Chromium with its default settings (none of
Playwright's flags, no emulation), and it is what the numbers below come from
([`lib/cdp.mjs`](lib/cdp.mjs)). Rate, and the longest gap in the window:

| 120 Hz asked of each | in front | hidden, first 10 s | hidden, 10 to 40 s | in front again |
| --- | --- | --- | --- | --- |
| host: main-thread timer loop | 120.0 Hz, 10 ms | **1.0 Hz, 1000 ms** | **1.0 Hz, 1000 ms** | 120.0 Hz, 13 ms |
| host: Worker timer loop, in the Worker | 120.0 Hz, 12 ms | 120.0 Hz, 11 ms | 120.0 Hz, 13 ms | 120.0 Hz, 11 ms |
| host: the Worker's ticks reaching the main thread | 120.0 Hz, 12 ms | 120.0 Hz, 11 ms | 120.0 Hz, 16 ms | 120.0 Hz, 11 ms |
| host: `requestAnimationFrame` | 51 Hz, 54 ms | **0** | **0** | 51 Hz, 35 ms |
| guest: packets the host sent from its main-thread loop | 120.0 Hz, 13 ms | **1.0 Hz, 1000 ms** | **1.0 Hz, 1000 ms** | 119.9 Hz, 13 ms |
| guest: packets the host's main thread sent on a Worker tick | 120.0 Hz, 16 ms | 120.0 Hz, 16 ms | 120.0 Hz, 21 ms | 120.0 Hz, 12 ms |
| guest: packets a Worker of the host sent on its own channel | 120.0 Hz, 16 ms | 120.0 Hz, 16 ms | 120.0 Hz, 18 ms | 120.0 Hz, 12 ms |

And hidden for 400 s, to look for the harder throttling Chromium applies to a tab hidden for five
minutes:

| 120 Hz asked of each | hidden, first minute | minute 2 | minute 3 | minute 4 | minute 5 | minute 6 | in front again |
| --- | --- | --- | --- | --- | --- | --- | --- |
| host: main-thread timer loop | 1.0 Hz | 1.0 Hz | 1.0 Hz | 1.0 Hz | 1.0 Hz | 1.0 Hz | 120.1 Hz |
| host: Worker timer loop, in the Worker | 120.0 Hz, 22 ms | 119.9 Hz, 33 ms | 119.9 Hz, 29 ms | 120.0 Hz, 19 ms | 120.0 Hz, 14 ms | 120.0 Hz, 25 ms | 119.9 Hz, 9 ms |
| host: `requestAnimationFrame` | 0 | 0 | 0 | 0 | 0 | 0 | 51 Hz |
| guest: packets the host's main thread sent on a Worker tick | 120.0 Hz, 27 ms | 119.9 Hz, 33 ms | 119.9 Hz, 66 ms | 120.0 Hz, 28 ms | 120.0 Hz, 14 ms | 120.0 Hz, 33 ms | 119.9 Hz, 13 ms |
| guest: packets a Worker of the host sent on its own channel | 120.0 Hz, 24 ms | 119.9 Hz, 37 ms | 120.0 Hz, 64 ms | 120.0 Hz, 27 ms | 120.0 Hz, 20 ms | 120.0 Hz, 32 ms | 119.9 Hz, 13 ms |

So, in desktop Chromium:

- A hidden tab's **main-thread timers fire once a second** and **`requestAnimationFrame` stops**.
  A host that steps the simulation from either stops the game for every guest when its player
  looks at another tab.
- A **Worker's timer is not throttled**, the main thread still runs when the Worker posts to it,
  and **the data channel keeps flowing** at the full 120 packets a second, from the main thread
  and from a Worker that owns its channel alike. Nothing changed at five minutes: the main thread
  stayed at one timer a second and the Worker at 120 Hz.
- So the host's clock belongs in a Worker. The cheap form keeps the simulation on the main thread
  and lets a Worker's tick wake it. The thorough form runs the simulation and the channel in the
  Worker, which also takes the sends off a main thread that is busy drawing (section 2). The game
  will still stop *drawing* while hidden, which is as it should be.

What this does not cover: xvfb has no window manager, so a minimised or covered *window* (as
opposed to a tab behind another tab) could not be made; nor a laptop on battery with Energy Saver
on, a tab that Memory Saver discards, Firefox, Safari, or any phone. A phone is the case that
matters most and is expected to be the worst: a mobile browser that goes to the background, or a
phone that locks, usually stops the whole page, Workers included.

### What to test on a real device, and how

```bash
node run.mjs serve     # prints two addresses; PORT=8787 by default
```

Open the first address on the device that will host and the second on another device on the same
network (they find each other through a small mailbox in the runner; add `&stun=stun:host:port` to
both for a STUN server of your own when the two are not on one network). Each page shows a line of
counts for each of the last 20 seconds. Then, on the host device:

1. Switch to another tab for a minute. Read the guest: its three rows should stay near 120 (in
   desktop Chromium the first row drops to 1). Note any row that drops.
2. Minimise the window, then cover it fully with another window, a minute each.
3. Leave the tab hidden for ten minutes.
4. On a phone as the host: switch to another app, and lock the screen, 30 s each. Note whether the
   guest's rows go to 0, whether the link shows `closed`, and whether the rows come back by
   themselves when the phone returns.
5. On a laptop: the same as 1 on battery with the browser's energy saver on.
6. Repeat 1 in Firefox and Safari. The third row will say "not possible here" where a data channel
   cannot be handed to a Worker.

Write down the browser, its version, the device, and the three rows for each case.

## 9. The `Transport` interface

In [`transport.ts`](transport.ts), with two implementations used above: `WebRtcTransport` (the
pair of channels, opened by `openWebRtc`) and `LoopbackTransport` (`loopbackPair()`, in memory).
Both take the impairment of section 7 through `impair(config)`. A link is one of these: the host
holds one for each guest, a guest holds one to the host.

```ts
export type TransportState = 'connecting' | 'open' | 'closed';

/** one link: the host holds one for each guest, a guest holds one to the host */
export interface Transport {
  readonly state: TransportState;
  onState: ((state: TransportState) => void) | null;
  /**
   * Unreliable and unordered, for inputs and snapshots: a packet arrives once, late, out of order
   * or never. Keep it under `MAX_DATAGRAM_BYTES`. The first byte must be below 0xFE. False: not
   * sent (the link is not open, or it is backed up and a stale packet is better dropped).
   */
  sendDatagram(bytes: Uint8Array): boolean;
  onDatagram: ((bytes: Uint8Array) => void) | null;
  /** reliable and in order, for events (a contact, a point, a seat change) */
  sendEvent(bytes: Uint8Array): void;
  onEvent: ((bytes: Uint8Array) => void) | null;
  /** the round trip (ms), smoothed, or null before the first measurement */
  readonly rttMs: number | null;
  close(): void;
}

/** how two browsers are introduced: whatever carries `send`'s strings to the other side's `receive` */
export function openWebRtc(opts: {
  host: boolean;
  send: (msg: string) => void;
  iceServers?: RTCIceServer[];
}): { transport: WebRtcTransport; opened: Promise<WebRtcTransport>; receive(msg: string): Promise<void> };

/** two ends in one thread, for tests and for a solo game that runs through the same code path */
export function loopbackPair(now?: () => number): [LoopbackTransport, LoopbackTransport];
```

What the spike suggests the real one keeps:

- **Callbacks, not an event emitter, and bytes, not objects.** The encodings sit above it.
- **The transport owns ping and pong** (two reserved type bytes on the unreliable channel), so the
  round trip is measured on the path the game's packets take. The pong carries the far clock's
  reading, which also gives the clock offset the guest needs to place the host's ticks in time.
- **`sendDatagram` may say no.** It returns false when the link is backed up (`backlogLimit`), and
  the caller drops the packet: the next one carries the news.
- **Nothing about signalling is in the interface.** `openWebRtc` takes a `send` and returns a
  `receive`; the small service that introduces two browsers plugs in there, and so did the test
  runner and the by-hand mailbox.
- It does not have: a connection for more than two (the host holds a list), reconnection, or a
  Worker-side variant. If the host's simulation moves to a Worker (section 8), the transport's
  sending half moves with it; the interface does not change.

## 10. What could not be tested here

Everything below needs real devices, other browsers or a real network.

- **NAT traversal.** No STUN server was used and none was needed: both browsers were on one
  machine. Whether two homes can connect directly (and how often they cannot: symmetric and
  carrier-grade NAT) is untested, and so is how long gathering and connecting take with STUN.
- **TURN relay.** The fallback when a direct path fails: its latency, its bandwidth cost, and TURN
  over TCP or TLS, which puts the unreliable channel on a reliable pipe and brings head-of-line
  blocking back.
- **The signalling service.** The runner relayed the handshake. A real service, its latency and
  what happens when it is unreachable are the plan's.
- **mDNS candidates between devices.** They resolved between two processes on one machine. On a
  home network they usually resolve between devices; on guest and office networks often not.
- **Other browsers.** Only Chromium 158 ran. Firefox, desktop Safari, and above all **mobile
  Safari** (every browser on an iPhone is WebKit) differ in the SCTP implementation and its
  congestion control, the DTLS version (22 bytes a packet here, about 37 with DTLS 1.2),
  `maxMessageSize`, timer rules, and whether a data channel can be handed to a Worker.
- **Real background tabs.** One case was measured for real (a desktop Chromium tab behind another
  tab, section 8). Minimised and covered windows, energy and memory savers, other browsers and
  every phone case are in the by-hand list there.
- **Real networks.** Wi-Fi's bursts of loss and jitter, cellular, paths with an MTU under 1200
  bytes, IPv6, and queues that bloat under load. The shim and the relay lose packets by a dice
  roll; real loss is correlated with load and with time. The 10% rows of section 7 are a warning
  about the shape of the cliff, not a prediction of where a given link sits.
- **More than one guest.** One link was measured and multiplied by five. Five peer connections in
  one host page, with five encodes and sends a tick beside the game's rendering, were not run.
- **Long sessions.** Clock drift between host and guest over an hour, a network change mid-session
  (Wi-Fi to cellular, an ICE restart), and the consent checks that close an idle link.
- **The real game's main thread.** The 8 ms busy loop of section 2 stands in for rendering. Garbage
  collection pauses and a frame that takes 30 ms were not modelled.
- **`tc netem`.** Not available in this container (section 7). The relay is the nearest thing; it
  runs in Node with millisecond timers and does not shape bandwidth.
