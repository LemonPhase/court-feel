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
about 330 kbit/s, and a six-player host handles about 1.1 to 1.7 Mbit/s in total.

Start with:

| setting | start with | why |
| --- | --- | --- |
| channels | one unordered with `maxRetransmits: 0` for inputs and snapshots, one reliable and ordered for events, both negotiated up front | connects in about 25 ms here with no flags and no STUN |
| input packets | 60 a second, each carrying the two new ticks and the 8 before the newest (N = 8, 110 bytes) | 95 kbit/s up. A lone lost packet never costs an input. N = 2 at 60 Hz loses 1% of inputs at 2% loss |
| snapshots | 60 a second for two players (394 bytes typical, 235 kbit/s down), 30 a second for six | six players at 60 Hz is 1.2 Mbit/s of upload at the host, at 30 Hz 0.66 |
| datagram size | at most 1100 bytes | 1160 still rides in one packet, 1170 is split in two, and half a datagram is none |
| backlog | skip an unreliable send while `bufferedAmount` is above about one packet (1200 bytes) | the channel is unreliable but still congestion-controlled: with no limit, a bad path queued inputs for 6 s |
| the host's loop | tick in a Worker, with a timer aimed at each tick's own time | exact 60 and 120 Hz, and it is the only loop that survives the tab going into the background |
| round trip | the transport's own ping and pong, a few a second | `getStats` gives the same value but only to the millisecond |

Three things the spike found that the plan should carry:

1. **The redundancy is a length of time, not a count.** Eight intents at 120 Hz are 67 ms of
   history. Pikachu Volleyball's eight are 320 ms, because it runs at 25 FPS. Against losses that
   come in bursts (Wi-Fi) eight ticks are thin: 5% loss in outages of 50 ms on average still cost
   1.1% of inputs at N = 8, and 0.02% at N = 32 (section 7). Start at N = 8, keep N a number in
   `src/config/`, and plan to send every intent since the last one the host acknowledged (the
   snapshot already carries that tick), which sizes the history to the link by itself. That last
   step was not measured here.
2. **A background host tab keeps going only if a Worker drives it.** In a hidden tab the main
   thread's timers drop to one a second and `requestAnimationFrame` stops. A Worker's timer keeps
   its 120 Hz, the main thread still answers the Worker's messages at 120 Hz, and the data channel
   keeps flowing, for the six and a half minutes measured (section 8). A host whose simulation is
   stepped from `requestAnimationFrame` or a main-thread timer freezes the game for everyone the
   moment its player switches tabs.
3. **"Unreliable" does not mean "unthrottled".** On a path with 10% loss and 75 to 125 ms of delay
   each way, the browser's congestion control let through less than 120 inputs and 60 snapshots a
   second ask for. Halving both rates fixed the first and eased the second (section 7). The
   transport should watch `bufferedAmount` and the game should be ready to lower its rates.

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
node run.mjs relay                 # section 7, 6 minutes
xvfb-run -a node run.mjs background                                 # section 8, 3 minutes
BG_ONLY=real BG_HIDDEN_MS=400000 xvfb-run -a node run.mjs background  # section 8, the long run
node run.mjs serve                 # by hand on real devices, section 8
```

Each prints the tables below as Markdown and writes its raw samples outside the repository
(`SPIKE_OUT`, by default a folder in the system's temp directory). The page is bundled with the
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
21, unreliable channel open at 25.1, reliable at 25.6. The handshake is about four round trips
after the offer and answer have crossed, so on a real path expect several times the round trip on
top of the signalling: through the relay of section 7 it took about 0.5 s at 50 ms each way and
1 to 2.5 s at 125 ms with 10% loss.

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
  degrades together, whatever woke it: at 120 Hz under 1 in 50 ticks land within a millisecond.
  The Worker's own ticks stay steady (98%).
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
payload**: 28 of SCTP, 22 of DTLS 1.3, 28 of IPv4 and UDP (and the payload is padded to a multiple
of 4). An input packet of 110 bytes is 190 on the wire. Acknowledgements cost 16 bytes for each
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

SECTION7

SECTION8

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

SECTION10
