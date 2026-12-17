# A room server: what the experiments found, and a plan

Five experiments tested the shape in issue 18: a dedicated Node.js room server that owns the match, browsers on secure WebSockets, 1 to 12 people with AI in every other slot. They support it. A machine with two cores could hold 15 to 25 rooms, a WebSocket's stalls are small for players within about 50 ms of the server, players can come and go at any moment without breaking the match, and the same room runs unchanged in a Durable Object with no measured gain over the VM. Two parts of the issue need changing: a 150 ms lag-compensation bound is too generous and 50 ms is the place to start, and a slow motion before a contact cannot be one player's own. An earlier round of experiments tested one player's browser as the host; what it found about the simulation still holds, and what it found about browser-to-browser hosting no longer matters. Nothing ran over a real network, on the real VM, in a real browser or on a phone.

## How to read this folder

Everything under `experiments/multiplayer/` is throwaway: it measures, it is not the start of the feature. Each folder has a `RESULTS.md` with what ran, how to rerun it and what it does not show. All numbers are for the game code at commit `d2b35e2`, which is 205 commits behind `main`. The load test also ran the simulation from `main` at `3505e5a`: a step there costs 30 to 65% more.

| Folder | Round | What it measured |
|---|---|---|
| `room-server/` | server | A throwaway room server on two cores: step cost, tick lateness, memory and data for 1 to 120 rooms |
| `websocket-loss/` | server | Real kernel TCP over an impaired path: how long and how often delivery stalls, and what that does to commands and snapshots |
| `server-lag-comp/` | server | Every touch at 20 to 150 ms when all players lag, judged on arrival and rewound two ways; what a bound costs |
| `drop-in-out/` | server | An AI taking over at any moment, a join at the next dead ball, a return, the creator leaving, and a soak |
| `durable-object/` | server | The same room in Cloudflare's runtime, run locally |
| `tick-cost/`, `latency-timing/`, `cross-engine/`, `multi-seat/` | first | The step's cost, what delay does to each touch, the same play in ten engine builds, humans on both sides of a rally |
| `shared-clock/`, `webrtc-loopback/` | first | A slow-mo and hit-stop shared by a room, and browser-to-browser data channels |

Two switches in the game itself are marked PROTOTYPE in `src/app/game.ts`, `src/fx/effects.ts` and `src/main.ts`. With neither on the link the game is unchanged: `npm run trace:compare` printed `same play` against `1c87970`. `?late=<ms>` draws every touch that is not yours that late; it shows what the "client runs ahead" design below looks like. `?everyone=` shares slow-mo and hit-stop with every athlete; the issue makes those local, so it is no longer a question.

## The answers

| Question | Answer | Where |
|---|---|---|
| How many rooms fit on 2 vCPU and 4 GB? | 15 to 25 with headroom, as one event loop per core with about 10 rooms in each. 40 still plays, with about 1% of ticks a whole tick late | `room-server/` |
| What limits it first? | Tick punctuality. A step is about 50 µs but takes over 4 ms about 25 times a minute in each room, when the AI plans, and every room in that loop waits. CPU reaches 50% of two cores at 43 to 53 rooms; memory is 1.5 to 2 MB a room | `room-server/` |
| How much data? | At 30 snapshots a second a player costs about 120 kbit/s out and 91 kbit/s in with overheads. Ten rooms for three hours every evening is about 290 GB a month out with 6 players a room, 580 GB with 12 | `room-server/` |
| Does a WebSocket's in-order delivery hurt? | A little, at these distances. One lost packet stops delivery for 37, 47 and 67 ms at round trips of 20, 30 and 50 ms. With a 33 ms client buffer and a 20 to 30 ms round trip, 0.6 to 1.8% of commands are late at 0.5 to 1% loss, against 0.02% or less as datagrams | `websocket-loss/` |
| Does lag compensation rescue them? | Yes. Up to 2% loss at 20 to 50 ms, 98 to 100% of late commands are less than 150 ms late, and most less than 50 | `websocket-loss/`, `server-lag-comp/` |
| Is play acceptable with no compensation? | At 20 ms, for everything but a Hard set. At 50 ms a timed set drops to Good. At 100 ms a timed set is never touched | `server-lag-comp/` A |
| Can the server rewind a touch faithfully? | Yes in a test harness, exactly, in 72 of 72 cases. Not with what the code offers: it takes the clock, the action's state, the body and the dice as well as the ball | `server-lag-comp/` B |
| Is 150 ms the right bound? | No. It lets a nearby client hide 125 ms, and a touch placed that far back finds the point already called and the ball already past the block. Start at 50 ms | `server-lag-comp/` C, D |
| Can players drop in and out? | Yes. 6,861 takeovers, 3,254 dead-ball joins and 572 returns ran with no exception and no broken invariant, and solo play stayed identical | `drop-in-out/` |
| Does the match survive its creator leaving? | Nothing crashes. But the drill is still built around the first seat: an AI that replaces a creator who was setting never calls a play | `drop-in-out/` |
| Is a Durable Object worth it? | Not on cost or speed. It plays the same touches as Node at the same step cost. It is worth a deployed test only for players on another continent | `durable-object/` |

## Timing under a server

Under a server every player has lag and nobody is the host. There are three ways to honour a command stamped with a tick, and the choice decides what players see.

| | The player's own touch | Other touches at a 20 / 50 ms round trip | What the server has to do |
|---|---|---|---|
| **Judge on arrival** | Right at 20 ms, the set suffers at 50 ms | Seen one way late, smoothly | Nothing new |
| **Client runs ahead** by its delay plus a buffer | Exact, if the command is on time | Every touch that is not yours, the AI's too, is 33 / 67 ms late and the ball jumps a median 0.6 / 1.2 m | Apply a command on its tick. The client flies the ball itself |
| **Server replays from the stamp** | Exact | 99% / 97% arrive with no jump. A person's set push always jumps | Put the athlete and the ball back to the stamped tick and play forward; hold a floor call for the bound |

Those figures assume a 17 ms buffer. With the 33 ms buffer a WebSocket needs, the same arithmetic gives 53 and 83 ms late. `?late=` shows it: you found 100 very noticeable.

A fourth way was measured and is not recommended at any distance: testing a late touch against the ball as it was, without replaying the athlete. It has a rewind's costs without the replay's saving.

The replay works for volleyball because a touch is committed before it happens: a swing is released 92 ms before contact, arms go out for a pass 250 ms ahead. A command that reaches the server 50 ms after its stamp still arrives before the ball does, so the touch happens on the server's own tick and nobody sees it placed in the past.

### What the replay needs from the code

None of it exists today. Each piece is rated small to medium.

- Copy and restore for the ball, an athlete and its action, a seat, the judge and the contact system's memory.
- A clock handed to a touch, because timing errors are read from the clock.
- Dice for each contact (the issue already lists per-contact seeds). Resolved late against the shared stream, a float serve lands up to 0.9 m away.
- A ball prediction dated by the ball, not by whoever reads it first.
- Contact events and floor calls that can be held for the bound.
- Two things easy to miss: `src/ai/giveWay.ts` keeps state in a module-level map, and hitters carry callbacks that are switched on and off. A copy of the game without the first plays different touches within seconds.

### What the bound costs

A client 20 ms away can hide the bound less 25 ms: 25 ms at a 50 ms bound, 125 ms at 150. Tying the allowed age of a command to the server's own measurement of that client's round trip cuts it to about 17 ms. A client that also delays its pings keeps all of it, and no rule on stamps closes that. At a 50 ms bound the hidden time changes no grade; at 150 ms it turns every reactive touch into a Perfect.

## The transport

WebSockets hold up for friends in Europe playing through Frankfurt. The figures are real Linux TCP over an impaired path on one machine, with Node clients, not browsers.

- **Stalls:** about 20 a minute at 0.5% loss and 40 at 1%, each as long as the table above says. Stalls over 250 ms need a retransmission to be lost again and are rare up to 2% loss.
- **Where it breaks:** a round trip of 100 ms or more (3.8% of commands late at 0.5% loss; at 150 ms the stall outlasts any rescue), 5% loss at any distance, and Wi-Fi that drops out for 20 to 80 ms at a time, where it is about twice as bad as datagrams.
- **Settings to start with:** a 33 ms client buffer; 30 snapshots a second, 60 for rooms of two to four if the data allows, never 20; `TCP_NODELAY` on (off, 22 to 72% of commands were late with no loss at all); compression off; BBR on the server.
- **An unreliable path later:** plan the seam, not the build. A WebRTC data channel from headless Chromium to a Node server opened in 157 ms with no relay and carried the traffic; WebTransport datagrams did too. Build one only if real sessions show busy Wi-Fi or mobile problems. Cheaper first: the same inputs on two WebSocket connections cut late commands from 1.7% to 0.03% under independent loss, and not at all in a dropout.

## The server

- **One event loop per core, about 10 rooms in each.** The 99th-percentile tick lateness passes 4 ms at about 10 rooms in one loop. Past that, rooms run slow; nothing crashes.
- **Shutdown:** a killed server gives clients close code 1006 within milliseconds. A drain on SIGTERM tells clients, closes with 1012 and answers new joins with 503. A frozen server says nothing, so a client needs its own watchdog on the snapshot stream.
- **The machine was shared and busy during the runs**, and identical runs differ by up to a fifth. The ladder leans pessimistic. A VM's vCPU may be slower or shared: measure again there.
- **In a Durable Object** the room loads, plays the same touches and costs the same per step. Its timers are coarser (ticks 3.0 ms late at the 99th percentile against 1.6 ms in Node), an active room cannot hibernate, and a deploy or one of Cloudflare's own updates resets a running room. A typical month is about $5.45 to $7.70 where the VM adds nothing. It was run locally only.

## Players coming and going

A seat and an AI brain can be swapped on an athlete between any two steps, either way. The probe that showed it added 143 lines to five source files on top of the earlier multi-seat changes.

- **A bare takeover never breaks anything, but loses what was in hand.** A dropped server leaves the serve waiting 11.4 s for the serve clock instead of 1.9 s, and a ball in the setter's hands is set 1 time in 103. Telling the new brain what it is in the middle of fixes the serve (163 of 164) and the set (91 of 91). A swing in progress stays poor.
- **A takeover has to happen between steps.** A set pushed on the step its setter left belonged to nobody, and 69 of 73 of those points were lost in a first version.
- **A dead ball is the drill's `dead` or `prepare` phase.** A join in `prepare` needs the point set up again, or a newcomer serves from inside the court.
- **A return at the next dead ball is always safe**, with a mean wait of 3.3 s and a longest of 26 s. At once is not safe while the brain is in the air to attack, blocking or has a toss up.
- **When every person leaves, the match plays on with twelve brains for ever.**

## Hit-stop and slow motion

The issue makes both local. One works that way and one cannot.

- **Hit-stop works as a held picture that catches up.** After a 70 to 105 ms hold the picture is level again 280 to 420 ms later at 1.25 times speed. The hitter's next action is at least 1.2 s away in the recordings. This is arithmetic; the picture was not built.
- **A slow motion before a contact cannot be local.** A private slow-down leaves the picture 218 ms behind at a spike's contact and 635 ms behind at a set's push, furthest behind exactly when it matters. It can be an effect after the fact, nothing, or a rule for the whole room.
- **Without it the set is played at full speed:** green within 60 ms on Easy, 37.5 on Normal, 22.5 on Hard and 13.5 on Elite. The windows were sized for quarter speed. Only Easy with hands up early survives a 50 ms round trip uncompensated.

## What the first round's findings are worth now

| Finding | Under a server |
|---|---|
| A step costs about 50 µs | Holds, with a catch: the slow steps, not the average, set how many rooms share a loop |
| Judging a press on arrival loses the set | Holds, and now for every player |
| A stamped command makes the player's own timing exact | Holds. The buffer is 33 ms over a WebSocket, not 8 to 17 |
| Other people's touches arrive late and the ball jumps | Holds for "client runs ahead", for everyone, with no host spared. The replay avoids it |
| Engines agree on a ball's flight to a billionth of a millimetre | Holds, and it is what lets a client fly the ball between the server's contact events |
| The whole game differs between engines | No longer matters. One server runs it. Portable maths is not needed |
| Humans can sit on both sides of a rally after about a week of refactors | Holds, and it comes first |
| The ball's prediction is dated by whoever reads it first | Holds, and matters more: a server and a client read at different moments |
| Shared slow-mo and hit-stop, and what they cost a room | No longer matters. They are local |
| Data channels between browsers, a relay, signaling, a host's hidden tab | No longer matters for a first version. The data-channel result becomes the upgrade path to the server |
| Packet layouts and sizes | Hold. Over TCP an input need not repeat earlier ones |

## The plan

The same phases as issue 18, with what the experiments add.

| Phase | What it is | What the experiments add |
|---|---|---|
| 0. A headless match | The match split from the view; per-player controllers; local-only presentation; per-contact seeds | Fix the prediction dating first. Input applied per tick, not per frame. A cast that can change: seats removed and reseated, and a drill with nobody special in the first seat, which is the largest piece. Copy and restore for the state a replay touches. A test game whose cast changes, held by a trace run, before any of the rules below |
| 1. A simulated network | Server and client in one process with delay, jitter and loss | Feed it the measured stalls, not only independent loss. Play judging on arrival with no smoothing of the ball first, which is free; then build the replay with a 50 ms bound, the design chosen as the target. Build the hit-stop as a held picture. Decide the takeover and join rules here |
| 2. A room on the VM | Room codes, tokens, AI fill, takeover, dead-ball joins, limits, draining | One event loop per core. Admit 15 to 25 rooms at first and count late ticks. The settings in "The transport". A watchdog in the client. Confirm what the VM is, then run the load ladder on it |
| 3. Real networks | A club play-test; counters for round trip, jitter, late commands and stalls | Add the unreliable path only if the counters show the busy Wi-Fi or mobile rows. Test a Durable Object only for players on another continent |

Phase 0 can run alongside the match work now. With the replay chosen, copy and restore of simulation state is no longer optional: the replay's hooks, the changing cast and a late joiner's first snapshot all need it. It is worth building once, early, and holding with a test that a restored game plays the same touches as the one it was copied from.

## Decisions that are yours

1. **How a stamped command is honoured**: decided on 17 December 2026. The target is the server replay. Judging on arrival is still the first thing to play in phase 1, because it is free; "the client runs ahead" is dropped as a target and kept only as the picture `?late=` shows.
2. **The lag-compensation bound**: 50 ms to start, in place of 150.
3. **Slow motion**: an effect after the fact, nothing, or a room rule; and which set level a room plays at full speed.
4. **A takeover**: does a brain finish what a player left in mid-air, or let it go? Does a point in which a player dropped count?
5. **A return**: at once, at the dead ball, or at once only when the brain has nothing begun; and how long the grace period is.
6. **When everyone has left**: pause, play on, or end.
7. **A late joiner**: which athlete they get, whether they keep their own body and hitting hand, and what a full room does.
8. **The room's settings**: net height and roof are the room's. Set level and set by feel must be too, unless the contact system asks each athlete.
9. **Carried over from the first round**: who serves and the rules of a person's serve; a human setter with a human middle; the help a person gets against the AI, person against person; whose side is "home" on each screen.
10. **A deployed test of a Durable Object** needs a Cloudflare account and a deploy.

## What nobody has tested

- A real network, the real VM, a shared or throttled vCPU, and sessions longer than 15 minutes on the server.
- A real browser as the client, Firefox, Safari and phones.
- A person's hands in a whole rally under lag. Scripted hands and brains stood in everywhere.
- More than one human seat on the load-test server; the replay's cost in a full room; one person's block against another person's rewound spike.
- The hit-stop as a held picture, and the client's side of all three timing designs. Only "runs ahead" can be seen, through `?late=`.
- Anything on Cloudflare's network.
- A few single odd cases in the drop-in-and-out runs (a seat or a brain holding a ball or a wind-up for about 6 s) were found and not looked into. Their commands are in `drop-in-out/RESULTS.md`.
