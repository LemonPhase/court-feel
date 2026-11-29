# What the experiments found, and a plan

Seven experiments were run on the real simulation and the real app to test the multiplayer approach in `reports/Volleyball multiplayer netcode research.md`. They confirm the base (one host runs the game, over browser-to-browser data channels) and show that a room with people on both sides of a full rally hits no blocker. They also overturn one part of the earlier suggestion: a guest that runs ahead of the host sees every touch that is not its own late, with the ball jumping a metre or two, and that is now the main open question of feel. Shared slow-mo and hit-stop are not hard to build. The set slow-mo is intrusive when shared, and a shared freeze only lines up between players who are close on the network. Nothing here ran over a real network or on a phone.

## How to read this folder

Everything under `experiments/multiplayer/` is throwaway: it measures, it is not the start of the feature. Each folder has a `RESULTS.md` with what ran, how to rerun it, and what it does not show. Two switches in the game itself are marked PROTOTYPE in `src/app/game.ts`, `src/fx/effects.ts` and `src/main.ts`. With neither on the link the game is unchanged: `npm run trace:compare` prints `same play` against `1c87970`.

| Folder | What it measured |
|---|---|
| `tick-cost/` | The cost of one simulation step, drill by drill |
| `shared-clock/` | What the clock does when everyone's touches move it, in the real app, and a check of the late-touch switch |
| `latency-timing/` | What delay does to each touch, how much notice the host has of a contact, how far the ball jumps when a touch is seen late, and shared slow-mo and hit-stop under latency |
| `cross-engine/` | The same seeded play in ten builds of three JavaScript engines |
| `webrtc-loopback/` | Two browsers exchanging game-rate packets over data channels, packet layouts, loss, and a hidden host tab |
| `multi-seat/` | Humans seated on both sides of the Mini Rally, and every single-player assumption that broke |

## Two switches to play with

Add these to a link on the preview build of this branch. They work in any drill; the Mini Rally shows them best.

| Link ending | What it does | What to feel for |
|---|---|---|
| `?mode=rally&pos=OH&everyone=set` | Every set on court, on either side, slows the play as your own set does today | Does a slow-down for someone else's touch break your rhythm? |
| `?mode=rally&pos=OH&everyone=stop` | Anyone's Perfect spike or stuff block holds the play still | Does a freeze you did not earn read as impact, or as a stutter? |
| `?mode=rally&pos=OH&everyone=all` | Both | |
| `?mode=rally&pos=L&late=50` (then `100`, `150`) | A touch that is not yours is drawn that many milliseconds late: the ball flies on, then jumps to where it really is | Can you still read and dig a spike? At which number does it stop feeling like volleyball? |

The AI's set is one touch with no hold in the hands, so `everyone=set` plays the load's slow-down straight after the AI's touch. It stands in for another person's set; it is not an exact copy. With `late`, only the picture is late: your own touch is timed against the real ball, as a guest's would be.

## The answers

| Question | Answer | Where |
|---|---|---|
| Does the step cost limit any design? | No. A 6v6 rally step is about 50 µs in Node, 0.6% of a core at 120 Hz. Replaying 24 steps costs about 1.2 ms on average | `tick-cost/` |
| Can a press be judged when it arrives at the host? | No, past about 50 ms round trip. A spike holds Perfect to about 75 ms of delay and a pass to about 90 ms, but a timed set is never touched from 67 ms on any level | `latency-timing/` A |
| Does stamping a command with the guest's tick fix it? | Yes, exactly, if the guest runs ahead by its one-way delay plus a buffer: about 8 ms on a clean wired link, 17 ms with light loss, 25 to 33 ms on Wi-Fi. These come from a link model, not a measured network | `latency-timing/` D |
| What does running ahead cost? | Everyone else's touches are seen late by the round trip plus the buffer. At 67, 117 and 167 ms late the ball jumps a median 1.2, 2.0 and 2.7 m, and a spike 1.9, 3.3 and 4.6 m | `latency-timing/` C |
| Could the host announce touches before they happen? | Not as the code stands: every touch is resolved on its tick, with dice from one shared stream. If touches were resolved when they are committed, 43 to 50% could be announced with their outcome at 100 ms round trip. A person's spike or serve gives 92 ms of notice; a set push gives none | `latency-timing/` B |
| Can a guest fly the ball itself between touches? | Yes. From the same start, the largest difference between any two engines over a 3 s flight was 2.5 billionths of a millimetre | `cross-engine/` |
| Can every machine run the whole game from inputs alone? | Not as the code stands: 1 of 12 Mini Rally runs became a different match within 93 s. With portable maths swapped in, all ten engine builds agreed bit for bit over 59 simulated minutes | `cross-engine/` |
| Do data channels carry the traffic? | Yes on a clean path: no loss, no reordering, about 1 ms round trip on one machine. A two-player link is 230 to 330 kbit/s; a six-player host about 1.1 to 1.7 Mbit/s | `webrtc-loopback/` |
| Does the host survive a hidden tab? | Only if a Worker drives the tick. Main-thread timers drop to once a second; a Worker stays at 120 Hz and the channel keeps flowing, for at least five minutes | `webrtc-loopback/` |
| Can several people sit in a full rally? | Yes. With the probe's changes, rallies ran 300 simulated seconds in each of 46 runs, up to twelve humans, with no exception and no broken invariant, and solo play stayed identical | `multi-seat/` |

## Slow-mo and hit-stop in a shared game

It is not hard to build. Every slow-down is decided in one place above the simulation, and the `everyone` switch that shares it is about forty lines. The simulation can answer the same questions for any athlete that it answers for the player today.

Three things stand between that switch and a real shared session, and none is large:

- **The slow-mo eases once per frame, by the frame's real length.** After one set, machines at 30 to 240 frames a second are 0.5 to 2.3 ticks apart. A shared slow-mo has to be a schedule in ticks that the host sets.
- **The hit-stop is decided by the effects on each machine.** It has to be decided from the contact itself.
- **A freeze reaches other machines late.** A guest that only follows the host's tick count stops 8 to 26 ticks past the contact, with a spiked ball already 1.9 to 6 m from the hand. To freeze on the same tick the host must announce it first. A person's swing gives 92 ms of notice, which is enough at 25 ms one way and never at 50 ms. A slow-mo is kinder: 95% of set slow-mo starts could be announced in time at 50 ms one way, and a guest only runs 3 to 9 ticks ahead of its place and falls back.

The cost that matters is how it plays:

| Human players | Set slow-mo shared | Hit-stop shared |
|---|---|---|
| 1 setter (today) | 13% of real time slowed, a slow-down every 10 s | none |
| 4, two a side | 24% slowed, rallies 13% longer, every 5.6 s | 0.4% of time, every 19 s |
| 12 | 34% slowed, rallies 17% longer, every 3.4 s | 1.4% of time, every 5.5 s |

Brains stood in for people in these numbers, half of human swings were assumed Perfect, and only rally time is counted. The in-app measurement in `shared-clock/` counts the pauses between points too, so its shares read lower.

What is suggested, for you to overrule after playing the switches:

- **Set slow-mo: a room setting, off by default.** Shared, it slows a quarter of a four-player game for touches that are mostly someone else's. One player's time cannot run slower than another's, so there is no private version. Off, the set windows are played at full speed, and they were sized for quarter speed: which set level a room plays is a decision that comes with this one.
- **Hit-stop: each machine holds its own picture, and catches up.** The hitter's machine holds the frame for the 70 to 105 ms it does today, then runs its picture slightly fast for a moment to rejoin. Nobody else stops. This keeps the punch for the one who earned it and needs no agreement between machines. It is not built or tested: it is the first thing to try in the two-seat stage below. A shared freeze stays possible between players under about 50 ms round trip.
- **Slow-mo assist, the play wheel's slow-down, the lesson and the auto replay stay solo-only**, as the earlier decision record says.

## What changes in the earlier suggestion

- **Stamped commands: confirmed, and required.** Judging on arrival loses the set at any ordinary latency.
- **The ball flown locally from the host's contact events: confirmed as safe.** Engines agree on flight far below anything visible.
- **Running the guest ahead has a price the earlier report understated.** The report said corrections would come "only in the short interval after another human's contact". Measured, that interval follows every touch but the guest's own, AI touches included, and the jump is one to three metres. This is the Roblox games' known weakness, and the `late` switch shows it.
- **"Every machine simulates" is closer than the decision record assumed.** Portable maths made ten engine builds agree bit for bit. It is not needed for the plan below; it becomes interesting if verified replays or a different way of syncing are ever wanted. Safari and Firefox themselves could not be run here.
- **A bug that blocks any of this was found twice.** The ball's predicted flight is dated by the clock of whoever reads it first after a touch, so the play depends on which ticks a frame falls between. A replay from logged commands does not reproduce the play, and a host and a guest would not agree. It is queued as a task of its own.

## The plan

The goal you set: create a room, people join and pick a team, empty positions are filled with AI or left empty, and the room plays a game to a set score on different devices.

| Stage | What it is | Why here |
|---|---|---|
| 1. A simulation that does not care who is asking | The prediction dating fixed. Input applied per tick, not per frame. A roster in place of the one player; drill questions asked about an athlete; setter calls per side; the team AI without its single human slot. A test harness with seats on both sides and a trace run that holds it | All refactors that leave solo play the same, except the one fix. The probe estimates about a week of small pull requests. Everything later stands on it |
| 2. The match | A set to a score, win by two, service order, a person serving in a rally from either side, a human setter setting a human hitter, a seat handed to an AI and taken back | Overlaps the solo match mode you are building. Human serving and human-to-human sets change the play, so each is asked first |
| 3. Two seats, one machine, a pretend wire | A host and a guest in one page with a delay, jitter and loss you can turn. The guest's view is built for real: its own athlete predicted, the ball flown from contact events, everyone else from snapshots, commands stamped | This is where the feel questions are settled by playing, before any network: how late touches are shown, the hit-stop, the set slow-mo, the buffer. It also forces the pieces the wire needs: commands on a tick, plain-data events, a snapshot, a tick-based clock |
| 4. A real wire | The transport behind a small interface (a sketch is in `webrtc-loopback/transport.ts`), data channels, a room code, a signaling channel, a relay, a build check in the handshake, the host's tick in a Worker | First milestone on two devices: the same rally on both |
| 5. The room | The lobby: who is in, which team and position, ready, AI fill, the room's settings, the score and the end of the game, a player leaving or joining | Your milestone |
| 6. Holding up | Reconnecting, a log line per session, phones and Safari, relay-only for strangers | Only measurable on real networks |

Stages 1 and 2 can run alongside solo work now. Stage 3 should come before stage 4: every open question about feel can be answered there on one machine.

### Showing other people's touches

Stage 3 has to choose between these, by play:

| Option | What the player sees | Cost |
|---|---|---|
| Show them late and let the ball jump | What `?late=` shows today | Nothing to build. Fine near 50 ms, rough past 100 ms |
| Ease the drawn ball onto its real path over a few frames | A swerve in place of a jump | Small, and only the picture. The drawn ball is briefly not the real one, which the game's rule about the ball argues against |
| Resolve a swing when it is released, and announce it | Spikes and serves arrive on time up to about 75 ms late; sets, digs and blocks still jump | A change to how the simulation resolves a touch, and to where the dice are rolled |
| Hold everyone's view of the ball a fixed moment in the past, and judge each touch against what its player saw | No jumps for anyone | The largest: the host has to place a touch into the ball's recent past, hold the point decision while it might, and the AI reacts late to a person's hit. The one open-source volleyball game designed for latency does a version of this |

The first two are cheap enough to try in the same week. The suggestion is to start there and only reach for the third if play says so.

### Wire settings to start with

From the data-channel trial, all to be re-measured on real networks:

- Inputs at 60 packets a second, each carrying the last 8 intents (110 bytes). Later, every intent since the host's last acknowledged tick.
- Snapshots at 60 a second for two players, 30 for six. A 12-athlete snapshot is 352 to 520 bytes.
- Datagrams of at most 1100 bytes, so each is one packet.
- Skip a send while more than about 1200 bytes are queued. The unreliable channel is still slowed by the browser when the path loses packets: at 10% loss and a 100 ms round trip, 120 inputs and 60 snapshots a second did not fit, and 60 and 30 did.
- Events (a contact, a point, the lobby) on a reliable channel. They took up to 1 to 2 s at 10% loss, so nothing timed should wait on one.

## Decisions that are yours

1. **Other people's touches**: which of the four options above, after playing `?late=`.
2. **Set slow-mo in a room**: off, or a room setting; and which set level a room plays at full speed.
3. **Hit-stop in a room**: each machine's own picture, a shared freeze, or none.
4. **The match**: fixed positions or rotation, who serves, and the rules of a person's serve in a rally (clock, foot fault, a dropped toss).
5. **Whose ball it is between two people**: does the game assign it, or do people call it and the AI cover?
6. **The help a person gets against the AI** (the set bias, the softer block, the AI serve that is never out): does it apply to every person, and person against person?
7. **Which settings are the room's and which a player's own.** Net height and the roof are the room's. Set difficulty, set by feel and custom bodies are open.
8. **Leaving and joining mid-set**: wait, AI takes the seat, or the game ends.
9. **The services**: a signaling channel and a relay are new server-side pieces and need accounts. Supabase Realtime or a Cloudflare Durable Object for signaling; Cloudflare for the relay.
10. **Friends by room code only for the first version?** Strangers bring relay-only mode, host trust and moderation.

## What nobody has tested

- A real network: getting through home routers and phone carriers, the relay, real loss and jitter.
- Safari and Firefox themselves, phones, and any machine that is not x86-64 Linux.
- A person's hands in a whole rally under latency. Scripted hands and brains stood in.
- Five guests on one host at once, and long sessions.
- The suggested hit-stop (hold your own picture and catch up) and all four ways of showing other people's touches. Only the first exists, as `?late=`.
