# Lag compensation under a room server: what each touch looks like, and what a rewind costs

Measurements on the real simulation, headless, in one process. No networking code. The code measured is `src/` and `tests/` at commit `d2b35e2` (2026-11-29); the branch has moved on since (`1cc7551` when this was written), with experiment folders only: `git diff d2b35e2 HEAD -- src tests` is empty. Node 22.

The design being weighed is issue 18's: a dedicated room server owns outcomes, every player lags, nobody is the host. Clients send sequenced inputs stamped with simulation ticks; contacts are graded "against the validated input timeline with bounded lag compensation", about 150 ms to begin with.

All six parts (A to F) are measured; their tables follow the conclusion. Part E's delivery tails for the mix come from two places, each labelled: the latency experiments' link model, run again here, and the WebSocket figures of `../websocket-loss/RESULTS.md`, which appeared as this was being finished and are quoted, not measured here.

## Three ways a server can honour a stamped command

The brief names two. The measurements found that the second is really two different servers, and that the difference decides most of what follows.

- **AHEAD.** Each client runs its clock ahead of the server by its one-way delay plus a buffer, flies the ball itself to its own present, and stamps a command with its own tick. The command is at the server before that tick. Nothing is rewound. Everybody else's touches, the AI's included, are seen late by the viewer's own round trip plus buffer.
- **REWIND, movement on arrival.** The client shows the server's game one way late. The server moves a seat's athlete when the movement arrives, and tests everything that athlete does with the ball against the ball as it was d ago, d being that client's command age. Every touch by a lagging person is placed d into the past, and flown on d to the present.
- **REWIND, movement at its stamp (replay).** The server puts a seat's athlete, and the ball, back to the stamped tick and plays the ticks to the present again with the command in its place. Between a command and the present it takes the seat to hold what it last held. A touch whose deciding command was given more than d before the ball arrives then happens on the server's own tick, with no rewind at all: a released swing (92 ms), arms put out for a pass (250 ms) or a dig (125 ms), a block's jump. Only a touch decided later than that is placed into the past, and only by what is left of d.

The third is the one that fits the issue's wording ("graded against the validated input timeline"), and it is the one the conclusion recommends looking at. It is also the most code.

## Conclusion

### 1. With no compensation, is play acceptable at 20, 50, 100 and 150 ms round trip?

At 20 ms yes, for every touch but a Hard set. At 50 ms only if the client adds no interpolation delay. At 100 ms no. A press is judged a round trip plus the client's interpolation delay after the moment it was aimed at (experiment A; the scripted hands earn Perfect when on time).

| Touch | 20 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | Perfect | Perfect | Good, 0.3 m off | Good, 0.3 m off |
| Dig of a 25 m/s ball | Perfect | Perfect | Late, 2.7 m off | Late off the side of the arms, 3.8 m off |
| Set, Easy, hands up early | Perfect | Perfect | Good | a lift: the point is lost |
| Set, Easy or Normal, catch timed | Perfect | Good, off the hands | never touched | never touched |
| Set, Hard | Good, off the hands | Late, 0.9 m off | never touched | never touched |
| Approach and spike | Perfect, 29.9 m/s | Perfect, 29.9 m/s | Good, 25.9 m/s | Late, 16.3 m/s into the net |
| Block | Perfect, a stuff | Perfect, a stuff | Perfect, a stuff (slower off the hands) | Good, a stuff |
| Float serve, swung at the toss as shown | Perfect, 17.2 m/s | Perfect | Good, 15.9 m/s | Late, 14.0 m/s |

That table is with no interpolation delay. With 50 ms of it (three snapshots at 60 a second) every column moves about one to the right and worse: at 20 ms round trip the dig is already Late and a timed set is never touched on any level; at 50 ms the spike and the serve are down to Good and the pass too.

So the answer for friends in Europe on a Frankfurt server (20 to 50 ms): judging on arrival is playable for everything except the set only if clients show the newest state with no interpolation buffer, and the set needs help even then. Any interpolation buffer makes compensation necessary.

### 2. Can the server faithfully rewind a touch today? What has to be rewound or held? What is missing?

Yes: both REWIND servers, built in the harness from outside the simulation, reproduce the zero-latency touch exactly in all 72 cases (nine scenes, four round trips, two servers): same grade and note, same timing error, the same ball off the touch to a millionth of a metre, and the same ball on every later tick. But not with the brief's recipe as written, and not with anything the code offers today: the harness had to reach private state by reflection.

What the recipe "put the ball back, resolve the touch with the athlete as it now is, fly the ball on" does, rung by rung (experiment B):

| Rewound | Result |
| --- | --- |
| The ball only | No better than judging on arrival for a pass, a dig, a spike or a serve: the timing error is read from the simulation clock, and the clock is still the present. It does rescue a set whose ball had already gone through the hands |
| The ball and the clock | Exact for the pass, the dig, the serve and the set at 20 to 100 ms. At 150 ms every set is a lift: the server had already held the ball past the limit and called it before the release arrived |
| The ball, the clock and the athlete's action | Exact for every touch whose athlete stands still: pass, dig, all sets, standing serve, at every round trip. The lift is called and then replaced by the set (the contact system announces two touches) |
| ... for a moving body | Not exact. The spike keeps its grade and its timing, but the ball leaves 0.02 to 0.12 m/s off, because the hand is where the body is now, not where it was at the contact. The block is not helped at all (the same as on arrival: 2.4 m/s and 0.7 m off at 100 ms, Good instead of Perfect at 150 ms): a block is the body's place and nothing else |

So, for the result to equal the zero-latency touch:

- **The ball**, with everything `BallEntity` holds beside `BallState`: the previous step's ball (a block reads the ball's path this step), the last touch, the float's reader. `copyBall` covers the state only.
- **The simulation clock**, while the command is heard and the touch is resolved. Every timing error is a difference of clock readings: a pass's lead, a swing's release, a set's catch and release.
- **The action's own timers and state**: when it began, whether it is still held, whether it has already been resolved. A swing's contact is scheduled at the release, a set's bar starts at the catch, and a set held 130 ms past the bar has become a lift on the server before a release 150 ms old can arrive.
- **The athlete's body.** Under "movement applied on arrival" the athlete on the server is exactly where its player saw it when they pressed (0 m off), provided its assists (the air magnet) are given the ball d ago too; fed the present ball the hitter is 1 to 5 cm off. But on the tick the ball is at the hand in the server's present, that athlete is d behind: 0.05, 0.10, 0.20 and 0.31 m for the spike at 20, 50, 100 and 150 ms, up to 0.09 m for the block. So with movement on arrival the touch has to be resolved d later than its tick, against the ball d ago, every tick: not one rewind a command but a standing offset between that seat and the ball. Under "movement applied at its stamp" the athlete as it stands is exact (0 m on every tick), and what the server was showing everyone else in the meantime was off by up to 0.01, 0.03, 0.13 and 0.28 m in the spike scene.
- **The dice.** Replayed with the dice put back, the touch is exact. Resolved d late against a stream something else has rolled in between, it is another touch: the pass lands 0.07 to 0.12 m elsewhere, the dig 0.24 to 0.33 m, a float serve up to 0.9 m. Either the whole simulation is replayed (so everybody's rolls recur) or each contact has dice of its own, which is what the issue's "seeded contact events" asks for.
- **The prediction cache.** `BallEntity.ensurePrediction` dates a prediction by the clock of whoever asks first. Thrown away at a rewind and made again, the spike and the serve are met one tick late (+8 ms, the ball 5 cm and 0.2 m/s off). Kept from the present for the ball put back, a hands-up-early set is never touched. It has to be carried with the ball, or the dating has to stop depending on who asks.
- **The judge and what it has announced.** A bounce or a point on the old flight has to be held back for as long as a rewind could still come (see 3), and a touch that was announced and then replaced (the lift) has to be taken back from whoever heard of it.

What is missing in the code, and how large each is:

| Hook | Why | Size |
| --- | --- | --- |
| A way to copy and restore the ball entity | `prev`, `lastTouch`, `floatRead`, `breaking`, `readAge`, `version` and the prediction are private or not in `BallState` | Small: about 30 lines beside `copyBall` |
| A way to copy and restore an athlete and its action | 84 values a body, about 35 an action, no copy function | Small: about 60 lines |
| The same for the seat (the controller's press buffer, the toss timer), the judge (7 values) and the contact system's memory (`serving`, `setPressFor`, `lastSet`, `lastSetResult`, `blockAttack`, `lastBlock`) | Private fields; `setPressFor` is a `WeakMap` and cannot be walked | Small each; the `WeakMap` wants to be a field on the action |
| The clock handed to a touch, not read from the simulation | `simTime` is one number for everybody | Small in lines, wide in reach: every `h.simTime` in `contact.ts` |
| Dice of a contact's own | One shared stream (`rand: () => this.rng.next()`) | Medium: a seed per contact event, drawn where the touch is committed |
| The prediction dated by the ball, not by the asker | Already queued as the fix the earlier experiments found | Small |
| Contact events and judge calls that can be held or retracted | `touched`, `onContact`, `onOutcome` fire once and are final | Medium: the drill, the score and the effects all listen |
| The seat's assists fed a chosen ball | `magnet`, the auto jump set and the set-step assist read `host.ball` | Small, if the ball is a parameter |
| State that lives outside every object | Found by the whole-game copy of experiment C: the AI's give-way memory is a module-level `WeakMap` (`src/ai/giveWay.ts`); a copy without it plays other touches within seconds. Callbacks that are switched on and off (`hitter.passToSetter`) are state too | Small, once known |

Kept a tick for a one-seat scene: about 1,450 values for the ball, 4,450 for its prediction, 84 a body, about 70 for the actions, 100 for the contact system, 27 for the seat, 7 for the judge. A whole Mini Rally (twelve athletes, their brains, the drill) is about 12,000 to 18,000 values. A 200 ms history is 24 of these.

### 3. What does a 150 ms bound cost, and what bound to start with?

**Jumps** (experiment C, 1608 touches of ten Mini Rally games). When a touch is placed d into the past, the ball every other machine was showing is this far from the new one, median / 95th percentile:

| | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| Any touch | 0.47 / 0.83 m | 0.92 / 1.64 m | 1.76 / 3.19 m | 2.48 / 4.68 m |
| Spike | 0.73 / 0.86 m | 1.44 / 1.70 m | 2.84 / 3.34 m | 4.19 / 4.94 m |
| Dig | 0.69 / 0.84 m | 1.33 / 1.63 m | 2.23 / 2.84 m | 3.01 / 3.71 m |
| Set | 0.30 / 0.40 m | 0.61 / 0.79 m | 1.21 / 1.58 m | 1.80 / 2.35 m |

Under REWIND it is the toucher's lag that sets d and everybody sees the jump. Under AHEAD the same table is read with the viewer's own round trip plus buffer, for every touch that is not theirs, the AI's included.

With movement at its stamp most of that goes away, because the server already knew the action: with the brains' own leads, 99%, 97%, 90% and 61% of touches have no jump at all at 25, 50, 100 and 150 ms, and the spike's median jump at 150 ms is 1.09 m, not 4.19 m. The scenes of experiment B show the same: at 150 ms the replay server moves the ball 1.76 m for the spike where the server that tests against the ball d ago moves it 4.63 m, and for the pass and the block it moves nothing at all. A person's set is the exception: its push leaves on the tick the release is heard, so it is always placed the whole d back (about 0.3, 0.6, 1.2 and 1.8 m).

**Points taken back, and the hold.** With the touch held back and the rest of the game left to play (1612 touches, each played again from a copy of the whole game), the untouched ball had reached the floor and the judge had called the point before the server heard of the touch:

| | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| A pass | 2% | 13% | 78% | 85% |
| A dig | 12% | 25% | 96% | 98% |
| Every other kind | 0% | 0% | 0% | 0 to 1% |

A dig or a pass can be made on the very step the ball would have landed (the soonest in these games was 0 ms), so the hold before a floor call that never has to be taken back is the whole bound: 150 ms at a 150 ms bound, on every rally that ends on the floor (186 of 197 here). A hold sized by the slowest player now in the room, not by the bound, is the cheaper rule.

The block is the other kind that suffers: in 51 to 59% of blocks the untouched ball had already crossed the net's plane, in 10% another athlete had already touched it (a rewind has to take that touch back too), and at 150 ms in 17% somebody had begun an action on the old flight and in 25% somebody's reaction to the block is late. Away from the block the brains hardly move in the window: the furthest any other athlete had gone on the old flight is 0.02 m at 50 ms and 0.20 m at 150 ms (median).

**The AI against a person's attack.** A spike reaches the block 25 / 42 / 150 ms after it is hit (5th / 50th / 95th percentile) and crosses the net's plane after 33 / 50 / 92 ms. With a person's spike placed d back, the block that met it had already been due in 0%, 26%, 39% and 41% of spikes at 25, 50, 100 and 150 ms, and the ball was past the net in 0%, 41%, 96% and 100%. A blocker's hands can then only be tested after the fact, from where they were; the AI cannot react to the hit, and it never does anyway in this code (its hands are up before the hit). Diggers are not the problem: the dig of an unblocked spike is 242 ms away at the 5th percentile, a spike nobody touches is on the floor after 207 ms at the 5th percentile, and no defender had put its arms out within 150 ms of the hit. With movement at its stamp and a released swing's 92 ms of lead, a person's spike is only placed into the past at all beyond about 90 ms of command age.

**Room for cheating** (experiment D). A client that is really 20 ms away can hide the bound less its real 25 ms on every touch, having watched the ball that much longer: 25, 75 and 125 ms at bounds of 50, 100 and 150 ms.

| Check | What it closes | What is left, at bounds of 50 / 100 / 150 ms |
| --- | --- | --- |
| The bound alone | nothing below the bound | 25 / 75 / 125 ms on every touch, for all four dishonest clients |
| + stamps in step with the stream, and the rate | stamps that jump (they are replaced: 18,000 to 22,000 of 24,000) | the same: a constant offset, or a held burst, passes; an offset can also creep at the one tick a second a clock is allowed |
| + the allowed age tied to the server's measured round trip, plus 17 ms for jitter | constant early stamps and held touches, down to the tolerance | 17 ms; but a client that also holds back its pings (claims lag it does not have) keeps 25 / 75 / 125 ms |
| + late button commands counted | the tolerance, for a client that uses it on every touch (down to 4% of touches) | 17 ms on one touch in eight goes unnoticed; the false-lag client is untouched |

In grades, on the real simulation with the validator in front of the replay server: at a 50 ms bound the hidden 25 ms buys nothing (every scripted touch is Perfect 25 ms late anyway). At 100 ms the hidden 75 ms turns a Late dig that lands 3.2 m off, a Good Easy set and a Hard set that was never touched into the Perfect on-time touch. At 150 ms the hidden 125 ms does the same for a Good pass, a Late dig, a Late Easy set, a Hard set never touched and a Good spike landing 4.2 m off. The serve gains nothing at any bound (it is the server's own ball and pace), and the block little (Perfect either way, 0.05 to 0.17 m). With the tie to the measured round trip the client keeps only the 17 ms of tolerance. At 100 ms that is still enough to lift the dig over its threshold (75 ms late is Late, 58 ms late is Perfect) and to bring both sets back; at 150 ms it leaves the pass Good, the dig Late, the Hard set untouched and the spike Good, and lifts the Easy set from Late to Good. The client that fakes its ping gets the Perfect touch at every bound. The body gains little: from a standstill an athlete covers 0.01, 0.06 and 0.16 m in 25, 75 and 125 ms; the ball it is watching covers 0.6, 1.9 and 3.1 m at spike pace.

The checks cost honest players something too: on the latency experiments' Wi-Fi with stalls, the tie places 6 to 7% of an honest client's button commands later than their stamps, by up to 33 ms at a 50 ms bound and 117 ms at 100 and 150 ms, and the count of late button commands takes that client's tolerance away as well. The threshold used (5 of the last 20) cannot tell a stalling link from a client that holds touches; it would have to be tuned on real links.

The largest unfair advantage left after every check is the false-lag client's: the bound less the client's real command age. No rule on stamps closes it, because the server cannot know when a client saw something. So the bound is the only hard limit, and it is the price list: 25 ms and no grades at 50 ms; 75 ms and a dig and a set at 100 ms; 125 ms and every reactive touch at 150 ms.

**The bound to start with: not 150 ms.** Size it for the people who will play. 50 ms covers a 20 to 50 ms round trip with no interpolation delay, hides nothing worth a grade, takes a pass back 13% of the time and a dig 25% under the on-arrival server (far less under the replay server, whose pass and dig are known 250 and 125 ms ahead), and leaves the block late for the AI in a quarter of spikes at worst. 75 to 100 ms only if clients interpolate by 50 ms. Past the bound the rest is simply felt as lateness, and experiment A says how that plays.

### 4. AHEAD, REWIND or the mix, for friends at 20 to 50 ms from Frankfurt?

| | 20 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| **Own touch, no compensation** (no interpolation) | Perfect; Hard set Good | timed set Good, Hard set Late | dig Late, timed set never touched, spike and serve Good | spike into the net, Easy set a lift, dig off the side |
| **Own touch, AHEAD** | exact, if the command is on time | exact | exact | exact |
| **Own touch, REWIND** (either server) | exact | exact | exact, if the bound allows 100 ms | exact, if the bound allows 150 ms |
| **Others' touches, AHEAD**: late by the viewer's round trip + 17 ms | 33 ms: ball jumps 0.62 m (spike 0.97 m) | 67 ms: 1.22 m (1.91 m) | 117 ms: 2.01 m (3.29 m) | 167 ms: 2.70 m (4.64 m) |
| ... on every touch not the viewer's, AI included; share that could be announced in time if touches were resolved when committed (no such code today) | 63% | 56% | 43% | 26% |
| **Others' touches, REWIND on arrival**: a lagging person's touch jumps for everybody by that person's lag; an AI's never | 0.47 m (spike 0.73 m) | 0.92 m (1.44 m) | 1.76 m (2.84 m) | 2.48 m (4.19 m) |
| **Others' touches, REWIND at its stamp**: share of a lagging person's touches with no jump (brains' leads; a person's set push always jumps) | 99% | 97% | 90% | 61% |
| **The judge, under REWIND** | holds floor calls 25 ms | 50 ms | 100 ms | 150 ms |
| ... or takes back (on arrival): a pass / a dig | 2% / 12% | 13% / 25% | 78% / 96% | 85% / 98% |
| **The AI against a person's spike, under REWIND**: the block already due / the ball past the net | 0% / 0% | 26% / 41% | 39% / 96% | 41% / 100% |
| **Hidden time a dishonest client keeps** | none under AHEAD; under REWIND the bound less its real lag | | | |

Under REWIND every viewer also sees the whole game one way (plus any interpolation) late, smoothly, with no jump: 10 to 25 ms at these distances. Under AHEAD nothing is late but everything that is not yours jumps.

The mix (clients run AHEAD with a small buffer; a rewind rescues only a command that misses its tick). From the link model, with each packet repeating the last two commands: on a wired link with a 17 ms buffer 0.01% of commands miss, by 0.7 ms at the median and 3.3 ms at most; on Wi-Fi 1.9% miss, by 1.7 ms at the median, 7.8 ms at the 95th percentile and 55 ms at most; on Wi-Fi that stalls 3.2% miss, by 3.1 ms at the median and 43 ms at the 95th percentile. A rescue bounded at 25 ms leaves 0.003% of commands unrescued on Wi-Fi and 0.44% on Wi-Fi that stalls; at 50 ms, 0.001% and 0.09%. That model loses packets one at a time and nothing waits. Over a WebSocket one lost packet holds everything behind it: `../websocket-loss/RESULTS.md` (real kernel TCP over an impaired path, a 33 ms buffer) has 0.1% of commands missing their tick at 0.1% loss and a 20 ms round trip, 1.3% at 1% loss, and 0.3% and 3.4% at 50 ms; they are late by 13 ms at the median and 22 to 33 ms at the 95th percentile at 20 ms, and by 25 ms and 44 to 59 ms at 50 ms, all of them within 150 ms. So in the mix d is one to three ticks at the median and up to about 60 ms, the jump it causes is some 0.2 to 1 m on the rare command that needs it, and a rescue bound of 50 ms covers nearly all of it at these distances. What the mix does not do is remove AHEAD's own cost: every viewer still sees every other touch a round trip plus the buffer late.

What breaks, by design:

- **No compensation**: the set, at any distance; everything timed once clients interpolate.
- **AHEAD**: the picture of everybody else. At 50 ms a spike that is not yours jumps 1.9 m, an AI's too. The player's own touch, the judge, the AI and the checks are all untouched, and it needs the least new code on the server (commands on a tick) and the most on the client (the ball flown locally, the jumps hidden somehow).
- **REWIND on arrival**: the server's own game. Floor calls wait or are taken back, the block is decided after the fact, the AI is late against people, and every lagging person's touch jumps for everyone. It is the cheapest REWIND to write and the one with the worst side effects.
- **REWIND at its stamp**: the amount of state that has to be copied and replayed (the hook list in 2), and a person's set, which still jumps. In return the own touch is exact and other people's touches mostly arrive whole.
- **The mix**: nothing new breaks; it inherits AHEAD's jumps and needs the rewind machinery for a few commands in a thousand.

For friends at 20 to 50 ms from Frankfurt the numbers say:

1. Start with the least: stamped commands judged on arrival with **no interpolation of the ball** is already playable at 20 ms for everything but a Hard set. It is what stage 3 of the plan can try first, for free.
2. Then choose by which picture you would rather have. If the jump of other people's touches is acceptable at 1 to 2 m (the `?late=` switch shows it), **the mix** is the smallest step: AHEAD with a 17 to 25 ms buffer and a rescue bound of 25 to 50 ms, no hold, no take-backs, checks that are a single comparison.
3. If it is not, **REWIND at its stamp with a 50 ms bound** is the design that fits this game: a volleyball touch is committed before it happens (the swing's 92 ms, the pass's 250 ms), so at 20 to 50 ms nearly every touch but a person's set arrives without a jump, the judge holds a floor call 50 ms, and nothing worth a grade can be hidden. It needs the copy-and-replay hooks first, which the plan's stage 1 (a simulation that does not care who is asking) is the place for.

REWIND on arrival is not recommended at any distance: it has the rewind's costs without the replay's saving.

### 5. What local-only hit-stop and slow motion can honestly be

**Hit-stop: workable as a held picture that catches up.** The hitter's machine holds its own picture for the 70 to 105 ms the game holds today (50 ms for a stuff block, up to 140 ms for a spike onto the floor) while the match runs on. When it lets go the picture is that far behind, and the real ball 2.0 to 3.1 m (4.1 m) from the frozen one. Played back at 1.25x it is level again 280 to 420 ms after the hold (350 to 525 ms after the contact); at 1.5x, 140 to 210 ms (210 to 315 ms); at 1.1x it takes 0.7 to 1.05 s, too long. In the ten rally games nothing the hitter itself has to time falls in that window: after 292 spikes the same athlete began its next action 1.9 s later at the soonest and touched the ball again 2.4 s later at the soonest; after 54 stuff blocks, 1.2 s and 1.4 s. What does fall in it is for the hitter's team-mates, whose pictures are not held: a ball back off the block is played 233 ms after the spike at the soonest, with the arms out 108 ms after it. So: hold the hitter's picture, catch up at 1.25 to 1.5x, and stamp anything the hitter does press in the window with the tick their picture shows (which a REWIND server can honour, as it is under 105 ms old plus their lag; under AHEAD it is simply that late). Nobody else stops. This is reasoning from the recordings and arithmetic; the picture itself was not built.

**Slow motion before a contact: it cannot be local.** Played through the game's real clock, the spike assist (the last 350 ms at 0.55) takes 568 ms of real time: by the contact it is for, a private picture is 218 ms behind the match. The set's is worse: 267 ms behind at the catch and 635 ms behind at the push. The slow-down comes before the contact and the lateness is largest at the contact, so there is no time after which to catch up before the moment it matters: the press made at the contact on screen reaches the match 218 to 635 ms after the real ball was there, which no bound should cover (experiment D's price list), and everybody else would see the ball go through the hands and jump back. A local-only slow motion can therefore honestly be only one of:

- **a picture effect after the fact**: the contact replayed slowly once it has happened, in the dead time after the point or caught up like the hit-stop (a 218 ms lag takes 0.9 s to make up at 1.25x, so only where nothing has to be timed);
- **nothing**, with the windows played at full speed;
- **a rule of the room**: everybody's clock slows together, which is the earlier experiments' shared slow-mo (a quarter of a four-player game slowed) and not what the issue decides.

With nothing, these set windows from `src/config/skills.ts` are played at full speed, a quarter or a half of what they are on screen today: the green release window is ±60 ms on Easy (±240 ms on screen today), ±37.5 ms on Normal (±150), ±22.5 ms on Hard (±90) and ±13.5 ms on Elite (±54) with the best touch, and ±30, ±19.5, ±13.5 and ±9 ms with the worst; the clean catch is ±80, ±50, ±30 and ±15 ms (±160 to ±30 today); the ball is in the hands 150 ms before the top of the bar (600 ms today) and a lift 130 ms after it (520 ms today). A 60 Hz frame is 16.7 ms: Hard and Elite's green is one to three frames, and from Normal up the catch has to be timed too. Easy with hands up early is the level whose windows survive full speed, and it is also the one that survives lag in experiment A.

## How to rerun

From the repository root, Node 22:

```bash
npx vitest run --config experiments/multiplayer/server-lag-comp/vitest.config.ts            # everything, about three minutes
npx vitest run --config experiments/multiplayer/server-lag-comp/vitest.config.ts b-rewind   # one of them
node experiments/multiplayer/server-lag-comp/assemble.mjs                                   # RESULTS.md from results-head.md and out/*.md
npx tsc -p experiments/multiplayer/server-lag-comp && npx eslint experiments/multiplayer/server-lag-comp && npx prettier --check experiments/multiplayer/server-lag-comp
```

Each experiment is one file and runs alone. B and C copy a great deal of state; on a machine short of memory run the files one at a time. Each writes a Markdown file of tables under `out/`. The same seeds give the same numbers. Nothing under `src/`, `tests/` or `../latency-timing/` is changed; `npm test` does not run these.

| File | What it is |
| --- | --- |
| `a-arrival.exp.ts` | A: every touch scene judged on arrival, at a round trip plus 0 or 50 ms of interpolation (about 10 s) |
| `b-rewind.exp.ts` | B: six servers, nine scenes, four round trips; one thing left out at a time; the dice (one to two minutes) |
| `c-cost.exp.ts` | C: the jump, what the server's game did meanwhile, what the AI has left (one to two minutes) |
| `d-checks.exp.ts` | D: the validator against honest and dishonest clients, and in front of the simulation (about 10 s) |
| `e-compare.exp.ts` | E: how late and how far other people's touches are under each design, and the mix's missed commands (about 40 s) |
| `f-local.exp.ts` | F: a held picture that catches up, a private slow-down through the real clock, the set's windows at full speed (about 30 s) |
| `lib/lagServer.ts` | the lagging room server: wraps `Seat.hear` and `Simulation.step` for the length of a scene and decides what the seat hears on which tick and what is rewound first |
| `lib/snapshot.ts`, `lib/weak.ts` | a copy of part of a running simulation, taken and put back from outside by walking its objects; and the maps a walk cannot reach |
| `lib/fork.ts` | the Mini Rally played on with one touch held back, then put back |
| `lib/validate.ts` | the server's checks on a stamped command |

## What was used, and what stands in for what

Everywhere:

- A tick is 1/120 s. A delay is whole ticks, rounded up, because a command is played on the first step after it arrives: 20, 50, 100 and 150 ms are 3, 6, 12 and 18 ticks (25, 50, 100, 150 ms).
- A player has a new player's settings (aim assist and set aim assist 0.55).
- No slow motion and no hit-stop run anywhere: delays are game time at full speed, as the issue decides for a shared match.

The touch scenes (A, B, D) are the latency experiments' (`../latency-timing/lib/touchScenes.ts`), unchanged: one seat, scripted hands heard once a tick, the ball built for the hands so nobody has to move to it. The hands do exactly this. Pass, dig: stand on the spot, pass button down the ideal lead before the ball (260 ms; 130 ms for the dig), held. Set: stand still, right button down as the ball reaches the hands or 0.3 s before, up at the top of the bar. Spike: run in for 0.7 s, plant with a full load, attack button down 0.4 s, up a swing's time before the ball is at the hand. Block: stand at the net, hands up, jump held for a full load, the ball at the hands at the top of the jump. Serve: a standing float, the toss button held for the serve's own toss, attack button down 0.34 s, up a swing's time before the toss is at the hand. A real player with a late view also reads and moves late; that is not here.

A:

- The client shows the server's ball and predicts its own athlete. The loop delay is the round trip plus the interpolation delay (0 and 50 ms tried).
- "Late" is the scenes' own reading for a client like that: everything the seat does is late against the same ball; a set's release is dated from the catch the server made; a serve's swing is late against the toss as the server has it. For the spike both "everything late" and "only the arm late" are shown.

B:

- The truth is the scene's hands heard with no lag. Every command then reaches the server exactly d after its stamp: no jitter, no loss, no interpolation delay (with 50 ms of it read one column to the right).
- "Movement at its stamp" assumes that between the last command it has and the present, the seat holds what it last held (buttons and stick), with no new press.
- The servers are built around the simulation, not in it. They wrap two methods on their prototypes for the length of a scene, reach private fields through casts, and copy state by walking objects. That is the point of the list of missing hooks; it is not how a server would be written.
- In a one-seat scene nobody else rolls the dice and no other athlete's body is in the ball's way. The dice table adds a stand-in that rolls the shared stream once a tick. Chained rewinds (a block that has to be tested against a rewound spike) are not built.

C:

- Every touch is a brain's: the Mini Rally with twelve brains, seeds 1 to 10, 300 s each (the latency experiments' games). A brain stands in for a lagging person: its touch is held back for 150 ms while it goes on doing what its brain does and everyone else plays what they see. A person whose touch has not arrived would also not have been seen to press; a brain's action has begun on the server already.
- The game is put back by copying every object reachable from the simulation, the drill and the seat, and the AI's give-way memory. That the copy is exact is checked in the experiment: forked at every touch, the game plays the same touches as the game left alone, and with nobody held back a held-back stretch is the game as it really went.
- "A point called" is the real judge's call in the held-back game. "Another athlete touched it" is a real resolved touch.
- The leads in "when the server already knew the action" are the brains' commits. A person's are given beside them.

D:

- Part 1 has no game in it: streams of commands in ticks, a client really 20 ms away (the picture one tick old, a command played two ticks after it is sent: stamps 25 ms old), a moment worth timing every 2 s. The honest Wi-Fi client uses the latency experiments' chosen jitter (log-normal, median 4 ms, sigma 1.0, a stall of 20 to 80 ms about every 4 s), with commands never overtaking each other.
- The server measures a round trip with its own ping four times a second and keeps the least of the last 16. A dishonest client can hold a ping's answer back; it cannot answer sooner than its link allows.
- The tolerance (2 ticks), the clock's allowed creep (one tick a second) and the count of late button commands (5 of the last 20, more than one tick over the measured round trip) are this experiment's choices, not tuned on anything.
- In part 2 the dishonest client makes every command of the scene late by the hidden time and stamps each as on time; "what hands that late honestly earn" is the same hands judged on arrival that late.

E:

- An AHEAD client's buffer is 17 ms. "Could be announced" is the latency experiments' rule for a touch whose outcome is known at its commit, with the dice as they are; the game resolves no touch ahead of time today.
- The link model is the latency experiments' (their experiment D), written again here: independent jitter a packet, independent loss, each packet repeating the last two commands. It is not a measured network and it is not one ordered stream. The WebSocket rows are copied from `../websocket-loss/RESULTS.md`.

F:

- Brains stand in for people, and a brain's spike is not graded, so every spike and every stuff block of the rallies is taken to be one that would be held.
- The slow-downs are played through the real `Pace` clock with its easing, in steps of 1/600 s, with the facts the frame loop would feed it (a swing in reach from 350 ms out; a set from 350 ms before the catch, then loading for 150 ms).
- The held picture and its catch-up are arithmetic. Nothing was drawn.

## What was not measured

- A real network: jitter, loss and a WebSocket's head-of-line blocking are not in B or C. Every command is exactly d late.
- People's hands in whole rallies under any of the three servers.
- Chained rewinds: a person's block against a person's rewound spike, two lagging people at different lags touching within each other's windows.
- The replay server's cost in a full room. Experiment C's copy of a whole Mini Rally is 12,000 to 18,000 values; the earlier `tick-cost/` experiment puts a 6v6 step at about 50 µs, so replaying 18 ticks is about a millisecond a rewind.
- Clients that interpolate remote athletes: how a remote hitter's arm and the ball line up on screen.
- A WebSocket's delivery tails, here: part E quotes `../websocket-loss/RESULTS.md` for them and does not run them through the simulation.
- The held hit-stop picture and the after-the-fact slow motion themselves: part F is arithmetic and recordings, not something to look at. They belong in the plan's two-seat stage.
- A validator tuned on real links. Part D's thresholds flag an honest client on a stalling link.

## Found on the way

- **State that is not in any object.** `src/ai/giveWay.ts` keeps which side each AI player passes each team-mate on in a module-level `WeakMap`. A copy of the game that leaves it out stops being the game: put back without it, the Mini Rally plays other touches within seconds (checked in `c-cost.exp.ts`). Any save, replay or rollback of the simulation has to carry it.
- **Callbacks are state.** A hitter's `passToSetter` is a function or null, switched as the team's play changes. A copy that skips function-valued properties loses it, and the game diverges thousands of ticks later, at the next pass.
- **The prediction's dating changes the touch**, as the earlier experiments found: made again after a rewind, a swing is met one tick later.
- **A set held past the bar is a lift after 130 ms.** With any lag over that and no compensation of the action's state, a release that was on time is a lost point.

# The tables

## A. No compensation: a command judged when it reaches the server

Every player lags and nobody is the host. A press is aimed at the ball the client shows (the server’s, one way late, then held back by the client’s interpolation delay) and takes one way to get back, so it is judged a round trip plus the interpolation delay after the moment it was aimed at. A delay is whole fixed steps, rounded up, because a command is played on the first step after it arrives:

| Round trip | 20 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| loop delay with 0 ms of interpolation | 3 steps = 25 ms | 6 steps = 50 ms | 12 steps = 100 ms | 18 steps = 150 ms |
| loop delay with 50 ms of interpolation | 9 steps = 75 ms | 12 steps = 100 ms | 18 steps = 150 ms | 24 steps = 200 ms |

Each cell: the grade (with the game’s note when it changes), how far the timing error moved from the on-time touch, and what became of the ball: how far a pass or a set was sent from where the on-time one went, or an attack’s speed and the judge’s call. Dice held still, so only the delay changes. On time every scene is Perfect.

### Interpolation delay 0 ms

| Touch | What is late | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Good · +100 ms · 0.3 m off | Good · +150 ms · 0.3 m off |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Late (Platform late) · +100 ms · 2.7 m off | Late (Side dig) · +117 ms · 3.8 m off |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Good · +100 ms · 0.0 m off | **a lift: point lost** |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Good (off the hands) · +25 ms · 0.0 m off | Late (caught late, off the hands) · +50 ms · 0.9 m off | **never touched** | **never touched** |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | Perfect · +17 ms · 29.9 m/s, in their court | Perfect · +42 ms · 29.9 m/s, in their court | Good · +81 ms · 25.9 m/s, in their court | Late (Swing late) · +122 ms · 16.3 m/s, in (net) own court |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | Perfect · +25 ms · 29.9 m/s, in their court | Perfect · +50 ms · 29.9 m/s, in their court | Good · +97 ms · 25.9 m/s, in their court | Late (Swing late) · +147 ms · 16.2 m/s, in (net) own court |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | Perfect · 10.3 m/s, in their court | Perfect · 10.2 m/s, in their court | Perfect · 9.3 m/s, in their court | Good · 9.3 m/s, in their court |
| Standing float serve | the toss as delivered; the press and the release d later against it | Perfect · +25 ms · 17.2 m/s, in their court | Perfect · +50 ms · 17.2 m/s, in their court | Good · +97 ms · 15.9 m/s, in their court | Late (Swing late) · +147 ms · 14.0 m/s, in their court |

### Interpolation delay 50 ms

| Touch | What is late | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | Perfect · +75 ms · 0.0 m off | Good · +100 ms · 0.3 m off | Good · +150 ms · 0.3 m off | Late (Platform late) · +200 ms · 0.8 m off |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | Late · +75 ms · 2.7 m off | Late (Platform late) · +100 ms · 2.7 m off | Late (Side dig) · +117 ms · 3.8 m off | **never touched** |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Good · +75 ms · 0.0 m off | Good · +100 ms · 0.0 m off | **a lift: point lost** | **a lift: point lost** |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | **never touched** | **never touched** | **never touched** | **never touched** |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | Perfect · +67 ms · 29.9 m/s, in their court | Good · +81 ms · 25.9 m/s, in their court | Late (Swing late) · +122 ms · 16.3 m/s, in (net) own court | **Swung late** |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | Perfect · +75 ms · 29.9 m/s, in their court | Good · +97 ms · 25.9 m/s, in their court | Late (Swing late) · +147 ms · 16.2 m/s, in (net) own court | **Swung late** |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | Perfect · 10.1 m/s, in their court | Perfect · 9.3 m/s, in their court | Good · 9.3 m/s, in their court | Good (Off the block) · 5.0 m/s, in their court |
| Standing float serve | the toss as delivered; the press and the release d later against it | Perfect · +75 ms · 17.2 m/s, in their court | Good · +97 ms · 15.9 m/s, in their court | Late (Swing late) · +147 ms · 14.0 m/s, in their court | **Swung late** |

### With the game’s own dice

The same, over 10 games a cell with the simulation’s own dice: the share that are still Perfect / the share still playable (a pass or a set that is Perfect or Good and not shanked; an attack, a serve or a block that comes down in their court).

#### Interpolation delay 0 ms

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |
| Dig of a hard-driven ball (25 m/s off the hand) | 100% / 100% | 100% / 100% | 0% / 0% | 0% / 0% |
| Set, easy, hands up 0.3 s early | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 0% |
| Set, easy, catch pressed as the ball arrives | 100% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, normal, catch pressed as the ball arrives | 100% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, hard, catch pressed as the ball arrives | 0% / 100% | 0% / 0% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 100% / 100% | 0% / 90% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 100% / 100% | 0% / 90% | 0% / 0% |
| Block of a 22 m/s attack | 100% / 100% | 100% / 100% | 100% / 100% | 0% / 100% |
| Standing float serve | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |

#### Interpolation delay 50 ms

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | 100% / 100% | 0% / 100% | 0% / 100% | 0% / 0% |
| Dig of a hard-driven ball (25 m/s off the hand) | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, easy, hands up 0.3 s early | 0% / 100% | 0% / 100% | 0% / 0% | 0% / 0% |
| Set, easy, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, normal, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Set, hard, catch pressed as the ball arrives | 0% / 0% | 0% / 0% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 0% / 90% | 0% / 0% | 0% / 0% |
| Approach, jump and spike (full wind-up) | 100% / 100% | 0% / 90% | 0% / 0% | 0% / 0% |
| Block of a 22 m/s attack | 100% / 100% | 100% / 100% | 0% / 100% | 0% / 100% |
| Standing float serve | 100% / 100% | 0% / 100% | 0% / 100% | 0% / 0% |

## B. Placing a late touch into the ball’s past

Every command of a seat reaches the server d after its stamp: 20 ms round trip is 3 steps (25 ms), 50 ms round trip is 6 steps (50 ms), 100 ms round trip is 12 steps (100 ms), 150 ms round trip is 18 steps (150 ms). No interpolation delay is added; with 50 ms of it the same table is read one column to the right. "=": the touch is the touch made with no lag: the same grade and note, the same timing error, the same ball off it to the last digit kept (a millionth of a metre and of a metre a second), and the same ball on every later tick. Otherwise the cell says how it differs.

### Judged on arrival

What the server does: nothing is rewound (experiment A, with every command late by the same d).

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +100 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +25 ms | same grade; timing +50 ms | Late (Platform late); timing +100 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off | Late (Side dig); timing +117 ms; ball off it 3.08 m/s and 0.84 m off; lands 4.58 m off |
| Set, Easy, hands up early | same grade; timing +25 ms; ball off it 0.03 m/s and 0.02 m off; lands 0.01 m off | same grade; timing +50 ms; ball off it 0.05 m/s and 0.03 m off | Good (Outside); timing +100 ms; ball off it 0.10 m/s and 0.07 m off; lands 0.01 m off | **a lift** |
| Set, Easy, catch timed | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Set, Normal | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Set, Hard | same grade; timing −8 ms; ball off it 0.38 m/s and 0.28 m off; lands 0.03 m off | same grade; timing −8 ms; ball off it 0.67 m/s and 0.50 m off; lands 0.06 m off | **never touched** | **never touched** |
| Approach and spike | same grade; timing +17 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | Good; timing +81 ms; ball off it 4.20 m/s and 0.32 m off; lands 0.01 m off | Late (Swing late); timing +122 ms; ball off it 14.08 m/s and 0.67 m off; lands 6.76 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; the ball later 0.42 m off | same grade; the ball later 0.84 m off | same grade; the ball later 1.67 m off | same grade; the ball later 2.47 m off |

### Rewind the ball only

What the server does: on a button command: the ball put back to the stamped tick, the command heard, the seat’s touches tried tick by tick with the athlete as it now is, the ball flown on to the present. The clock is left where it is.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +100 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +25 ms | same grade; timing +50 ms | Late (Platform late); timing +100 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off | Late (Platform late); timing +133 ms; ball off it 1.98 m/s and 0 m off; lands 3.17 m off |
| Set, Easy, hands up early | same grade; timing +25 ms | same grade; timing +50 ms | Good (Outside); timing +100 ms | **a lift** |
| Set, Easy, catch timed | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Set, Normal | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Set, Hard | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms | same grade; timing +8 ms |
| Approach and spike | same grade; timing +17 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | Good; timing +81 ms; ball off it 4.20 m/s and 0.32 m off; lands 0.01 m off | Late (Swing late); timing +122 ms; ball off it 14.08 m/s and 0.67 m off; lands 6.76 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; timing +25 ms | same grade; timing +50 ms | Good; timing +97 ms; ball off it 1.57 m/s and 0.22 m off; lands 0.88 m off | Late (Swing late); timing +147 ms; ball off it 3.75 m/s and 0.46 m off; lands 2.76 m off |

### Rewind the ball and the clock

What the server does: the same, with the simulation clock put back too while the command is heard and the touches are tried.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | **a lift** |
| Set, Easy, catch timed | = | = | = | **a lift** |
| Set, Normal | = | = | = | **a lift** |
| Set, Hard | = | = | = | **a lift** |
| Approach and spike | same grade; the ball later 0 m off | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = | = | = |

### Rewind the ball, the clock and the athlete’s action

What the server does: the same, and the athlete’s action (its timers, whether it is held, whether it is resolved) and the contact system’s memory of it are put back to the stamped tick. The body stays where it now is.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | same grade; the ball later 0 m off | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.12 m/s and 0 m off | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 2.40 m/s and 0.01 m off; lands 0.68 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = | = | = |

### Movement on arrival, the seat’s ball d ago

What the server does: movement is played when it arrives, and everything this seat’s athlete does with the ball (its assists, its contacts) is tested every tick against the ball as it was d ticks ago; a touch is flown on d ticks to the present.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | = | = | = | = |
| Block | = | = | = | = |
| Float serve | = | = | = | = |

### Movement at its stamp: put back and replay

What the server does: the ball, the clock, the athlete (body and action), the seat, the contact system, the judge and the dice are put back to the stamped tick and the ticks to the present are played again with the command in its place; until a command arrives the seat is taken to hold what it last held.

| Touch | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | = | = | = | = |
| Dig, 25 m/s | = | = | = | = |
| Set, Easy, hands up early | = | = | = | = |
| Set, Easy, catch timed | = | = | = | = |
| Set, Normal | = | = | = | = |
| Set, Hard | = | = | = | = |
| Approach and spike | = | = | = | = |
| Block | = | = | = | = |
| Float serve | = | = | = | = |

The last two reproduce the touch in 72 of 72 cases.

### Where the athlete is on the server

Only the spike and the block are listed: in the other scenes the athlete stands still, and every column is 0. Distances in metres between the seat’s athlete on the server and the athlete its player saw. "At the press": when the last button command before the touch arrives, against where the player’s own athlete was when they pressed. "At the touch": on the tick the ball is at the hand in the server’s present (when a server that does not rewind has to resolve it), and d later (when a server that tests against the ball d ago resolves it). "Replay": with movement played at its stamp, how far the athlete as it stands is from the truth on any tick, and how far the athlete the server was showing everyone else was from where it turned out to be (the seat was taken to hold what it last held).

| Touch | d | On arrival, at the press (assists on the present ball) | On arrival, at the press (assists on the ball d ago) | On arrival, at the touch: the ball’s tick | On arrival, at the touch: d later | Replay: as it stands | Replay: shown to others, at most |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Approach and spike | 25 ms | 0.01 | 0 | 0.05 | 0 | 0 | 0.01 |
| Approach and spike | 50 ms | 0.02 | 0 | 0.10 | 0 | 0 | 0.03 |
| Approach and spike | 100 ms | 0.04 | 0 | 0.20 | 0 | 0 | 0.13 |
| Approach and spike | 150 ms | 0.05 | 0 | 0.31 | 0 | 0 | 0.28 |
| Block | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Block | 50 ms | 0 | 0 | 0.01 | 0 | 0 | 0 |
| Block | 100 ms | 0 | 0 | 0.04 | 0 | 0 | 0 |
| Block | 150 ms | 0 | 0 | 0.09 | 0 | 0 | 0 |

### One thing left as it is

The two ways that reproduce every touch, and the best of the brief’s own recipe, with one part not put back. The prediction is the ball’s cached flight (`BallEntity.ensurePrediction`): "made again" throws it away with every rewind, so it is dated by whoever asks first afterwards; "the present one kept" uses the prediction made for the ball as it now is for the ball put back.

#### Replay, the clock not put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | same grade; timing +50 ms | Good; timing +150 ms; ball off it 0.41 m/s and 0 m off; lands 0.32 m off |
| Dig, 25 m/s | same grade; timing +50 ms | = |
| Set, Easy, hands up early | same grade; timing +50 ms | Late (Outside); timing +150 ms; ball off it 0.93 m/s and 0 m off; lands 0.99 m off |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +42 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing −8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; ball off it 0.25 m/s and 0.22 m off; lands 0.02 m off | = |

#### Replay, the contact system’s memory not put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | = | = |
| Block | = | = |
| Float serve | = | = |

#### Replay, the prediction thrown away and made again

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

#### Replay, the present prediction kept for the ball put back

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | **never touched** | **never touched** |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +7 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +7 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +7 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +7 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

#### Seat’s ball d ago, the prediction made again every tick

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off | same grade; timing +8 ms; ball off it 0.19 m/s and 0.05 m off |
| Block | = | = |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

#### Ball, clock and action rewound, the prediction made again

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | = | = |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; timing +8 ms; ball off it 0.18 m/s and 0.05 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.20 m/s and 0.05 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off | same grade; timing +8 ms; ball off it 0.04 m/s and 0.03 m off; lands 0.01 m off |

#### Ball, clock and action rewound, the present prediction kept

| Touch | 50 ms round trip | 150 ms round trip |
| --- | --- | --- |
| Pass (serve pace) | = | = |
| Dig, 25 m/s | = | = |
| Set, Easy, hands up early | **never touched** | **never touched** |
| Set, Easy, catch timed | = | = |
| Set, Normal | = | = |
| Set, Hard | = | = |
| Approach and spike | same grade; ball off it 0.02 m/s and 0 m off | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Block | same grade; ball off it 0.26 m/s and 0 m off; lands 0.02 m off | Good (Stuff!); ball off it 1.66 m/s and 0.05 m off; lands 0.33 m off |
| Float serve | = | = |

### The dice

The same scenes with the simulation’s own dice (seed 101), read against the touch with no lag and the same dice. In the second half something else rolls the one shared stream once every tick, as a brain somewhere on the court does: a touch resolved d later than its tick then finds the dice d rolls further on. (The block throws no dice.)

| Touch | The dice | d | Replay, dice put back | Replay, dice not put back | Seat’s ball d ago | Ball, clock and action rewound |
| --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | nobody else rolls | 50 ms | = | = | = | = |
| Pass (serve pace) | nobody else rolls | 150 ms | = | = | = | = |
| Pass (serve pace) | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.10 m/s and 0 m off; lands 0.12 m off | same grade; ball off it 0.10 m/s and 0 m off; lands 0.12 m off | = |
| Pass (serve pace) | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.08 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.08 m/s and 0 m off; lands 0.07 m off | = |
| Dig, 25 m/s | nobody else rolls | 50 ms | = | = | = | = |
| Dig, 25 m/s | nobody else rolls | 150 ms | = | = | = | = |
| Dig, 25 m/s | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.22 m/s and 0 m off; lands 0.33 m off | same grade; ball off it 0.22 m/s and 0 m off; lands 0.33 m off | = |
| Dig, 25 m/s | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.14 m/s and 0 m off; lands 0.24 m off | same grade; ball off it 0.14 m/s and 0 m off; lands 0.24 m off | same grade; ball off it 0.31 m/s and 0 m off; lands 0.52 m off |
| Set, Easy, hands up early | nobody else rolls | 50 ms | = | = | = | = |
| Set, Easy, hands up early | nobody else rolls | 150 ms | = | = | = | = |
| Set, Easy, hands up early | something else rolls once a tick | 50 ms | = | same grade; ball off it 0.07 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.05 m/s and 0 m off; lands 0.07 m off | same grade; ball off it 0.05 m/s and 0 m off; lands 0.08 m off |
| Set, Easy, hands up early | something else rolls once a tick | 150 ms | = | same grade; ball off it 0.04 m/s and 0 m off; lands 0.04 m off | same grade; ball off it 0.02 m/s and 0 m off; lands 0.02 m off | same grade; ball off it 0.04 m/s and 0 m off; lands 0.03 m off |
| Approach and spike | nobody else rolls | 50 ms | = | = | = | same grade; ball off it 0.02 m/s and 0 m off |
| Approach and spike | nobody else rolls | 150 ms | = | = | = | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Approach and spike | something else rolls once a tick | 50 ms | = | = | = | same grade; ball off it 0.02 m/s and 0 m off |
| Approach and spike | something else rolls once a tick | 150 ms | = | = | = | same grade; ball off it 0.12 m/s and 0 m off; lands 0.01 m off |
| Float serve | nobody else rolls | 50 ms | = | = | = | = |
| Float serve | nobody else rolls | 150 ms | = | = | = | = |
| Float serve | something else rolls once a tick | 50 ms | = | same grade; lands 0.10 m off | same grade; lands 0.05 m off | = |
| Float serve | something else rolls once a tick | 150 ms | = | same grade; lands 0.30 m off | same grade; lands 0.88 m off | same grade; lands 0.05 m off |

### What each rewind costs in these scenes

For three servers: the furthest the present ball moved in one rewind (what every other machine sees as a jump), then in brackets how many times the server changed the past and how many fixed steps it played a second time for it (the ball’s step alone for the first two, the whole simulation’s for the replay). "Bounce taken back": a floor contact of the old flight the server had already seen. "Told n times": the contact system announced a touch by this athlete, and then another in its place (the lift, then the set).

| Touch | d | Ball, clock and action rewound | Movement on arrival, the seat’s ball d ago | Movement at its stamp: put back and replay |
| --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | none (0, 3) | 0.66 m (1, 3) | none (1, 3) |
| Pass (serve pace) | 50 ms | none (0, 6) | 1.16 m (1, 6) | none (1, 6) |
| Pass (serve pace) | 100 ms | none (0, 12) | 1.47 m (1, 12, 1 bounce taken back) | none (1, 12) |
| Pass (serve pace) | 150 ms | none (0, 18) | 1.78 m (1, 18, 1 bounce taken back) | none (1, 18) |
| Dig, 25 m/s | 25 ms | none (0, 3) | 1.06 m (1, 3) | none (1, 3) |
| Dig, 25 m/s | 50 ms | none (0, 6) | 1.74 m (1, 6) | none (1, 6) |
| Dig, 25 m/s | 100 ms | none (0, 12) | 2.66 m (1, 12, 1 bounce taken back) | none (1, 12) |
| Dig, 25 m/s | 150 ms | 0.80 m (1, 18) | 3.61 m (1, 18, 1 bounce taken back) | 0.80 m (1, 18) |
| Set, Easy, hands up early | 25 ms | 0.23 m (1, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Easy, hands up early | 50 ms | 0.45 m (1, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Easy, hands up early | 100 ms | 0.88 m (1, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Easy, hands up early | 150 ms | 1.29 m (1, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Easy, catch timed | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Easy, catch timed | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Easy, catch timed | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Easy, catch timed | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Normal | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Normal | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Normal | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Normal | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Set, Hard | 25 ms | 0.23 m (2, 6) | 0.31 m (20, 60) | 0.23 m (2, 6) |
| Set, Hard | 50 ms | 0.45 m (2, 12) | 0.54 m (20, 120) | 0.45 m (2, 12) |
| Set, Hard | 100 ms | 0.88 m (2, 24) | 1.00 m (20, 240) | 0.88 m (2, 24) |
| Set, Hard | 150 ms | 1.29 m (2, 36, told 2 times) | 1.46 m (20, 360) | 1.29 m (2, 36, told 2 times) |
| Approach and spike | 25 ms | none (0, 12) | 1.02 m (1, 3) | none (5, 15) |
| Approach and spike | 50 ms | none (0, 24) | 1.76 m (1, 6) | none (5, 30) |
| Approach and spike | 100 ms | 0.26 m (1, 48) | 3.22 m (1, 12) | 0.26 m (5, 60) |
| Approach and spike | 150 ms | 1.76 m (1, 72) | 4.63 m (1, 18) | 1.76 m (5, 90) |
| Block | 25 ms | none (0, 9) | 0.96 m (1, 3) | none (3, 9) |
| Block | 50 ms | none (0, 18) | 1.66 m (1, 6) | none (3, 18) |
| Block | 100 ms | none (0, 36) | 3.03 m (1, 12) | none (3, 36) |
| Block | 150 ms | none (0, 54) | 4.37 m (1, 18) | none (3, 54) |
| Float serve | 25 ms | none (1, 12) | 0.61 m (2, 6) | none (4, 12) |
| Float serve | 50 ms | none (1, 24) | 1.07 m (2, 12) | none (4, 24) |
| Float serve | 100 ms | 0.15 m (2, 48) | 1.97 m (2, 24) | 0.15 m (4, 48) |
| Float serve | 150 ms | 1.07 m (2, 72) | 2.86 m (2, 36) | 1.07 m (4, 72) |

### How much has to be kept a tick

The values the harness copied every tick to be able to put a one-seat scene back (numbers, flags and references; a 200 ms history is 24 of these). For a room, the bodies, actions and seats are per athlete.

| Part | Values |
| --- | --- |
| ball | 1456 |
| prediction | 4447 |
| judge | 7 |
| contact | 105 |
| bodies | 86 |
| actions | 70 |
| seat | 27 |
| dice | 3 |

## C. What a rewind costs everybody else

Ten games of the Mini Rally with twelve brains (seeds 1 to 10, 300 s each): 197 rallies played out, 1608 touches that changed the ball’s flight. Each touch in turn is taken to be a lagging person’s, placed d into the past: 20 ms round trip is 3 steps (25 ms), 50 ms round trip is 6 steps (50 ms), 100 ms round trip is 12 steps (100 ms), 150 ms round trip is 18 steps (150 ms).

### (1) How far the ball jumps

The distance (m) between the ball the server had, which every machine was showing, and the ball on its new flight, at the moment the server places the touch. Median / 95th percentile. Under REWIND it is the toucher’s lag that sets d, and everybody else sees the jump: the other players, the AI and the judge, whatever their own lag. Under AHEAD the same table is read with the viewer’s own lag (their round trip plus their buffer) for every touch that is not their own, an AI’s included, and the toucher’s lag does not matter.

| Kind | n | placed 25 ms back (20 ms round trip) | placed 50 ms back (50 ms round trip) | placed 100 ms back (100 ms round trip) | placed 150 ms back (150 ms round trip) |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0.46 / 0.62 | 0.92 / 1.22 | 1.83 / 2.41 | 2.73 / 3.56 |
| pass | 277 | 0.45 / 0.54 | 0.88 / 1.08 | 1.46 / 1.94 | 1.80 / 2.71 |
| dig | 241 | 0.69 / 0.84 | 1.33 / 1.63 | 2.23 / 2.84 | 3.01 / 3.71 |
| set | 362 | 0.30 / 0.40 | 0.61 / 0.79 | 1.21 / 1.58 | 1.80 / 2.35 |
| spike | 292 | 0.73 / 0.86 | 1.44 / 1.70 | 2.84 / 3.34 | 4.19 / 4.94 |
| tip | 77 | 0.28 / 0.35 | 0.55 / 0.69 | 1.10 / 1.38 | 1.64 / 2.06 |
| block | 156 | 0.48 / 0.97 | 0.77 / 1.81 | 1.38 / 3.41 | 1.97 / 4.98 |
| all | 1608 | 0.47 / 0.83 | 0.92 / 1.64 | 1.76 / 3.19 | 2.48 / 4.68 |

#### When the server already knew the action

A server that plays a seat’s commands at their stamps (experiment B’s replay) has heard the command that decides a touch d after it was given, which for most touches is before the ball gets there: a swing is released, the arms are put out, the hands go up. The touch then happens on the server’s own tick and nothing jumps. It is placed into the past only by what is left, d less the lead of the command. The leads here are the brains’ (the tick each began the action that made the touch; median in ms in the second column). A person’s differ: the scripted hands of experiment A lead a pass by 250 ms, a dig by 125 ms, a spike or a serve by 92 ms, and a set’s push by nothing at all (it leaves on the tick the release is heard), so a person’s set is always the table above. Median / 95th percentile of the jump (m), and the share of touches with no jump at all.

| Kind | Lead, median (ms) | 25 ms (20 ms round trip) | 50 ms (50 ms round trip) | 100 ms (100 ms round trip) | 150 ms (150 ms round trip) |
| --- | --- | --- | --- | --- | --- |
| serve | 125 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.15, 92% none | 0.61 / 1.22, 14% none |
| pass | 317 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 99% none | 0.00 / 0.00, 97% none | 0.00 / 0.27, 94% none |
| dig | 225 | 0.00 / 0.24, 93% none | 0.00 / 0.87, 80% none | 0.00 / 2.09, 67% none | 0.00 / 3.01, 59% none |
| set | 258 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 99% none |
| spike | 117 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.28, 84% none | 1.09 / 1.93, 4% none |
| tip | 125 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.08, 91% none | 0.29 / 0.60, 32% none |
| block | 450 | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none | 0.00 / 0.00, 100% none |
| all | 250 | 0.00 / 0.00, 99% none | 0.00 / 0.00, 97% none | 0.00 / 0.56, 90% none | 0.00 / 1.89, 61% none |

### (2) What had already happened on the server

1612 touches, each played again from the start of its frame with that touch held back for 150 ms and everything else left to play (the ball flies on untouched; the brains play what they see). Read at d = 25, 50, 100, 150 ms. The share of touches of each kind for which, by the time the server hears of the touch, the thing in the heading had happened.

#### The untouched ball reached the floor

The ball the touch should have met has bounced on the server (and on every machine that shows the server’s ball).

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 85% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 0% | 0% |
| all | 1612 | 2% | 6% | 28% | 29% |

#### The judge called the point

The server’s judge ended the rally on the untouched ball: a point that has to be taken back, or held until no touch can still arrive.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 85% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 1% | 1% | 1% | 1% |
| all | 1612 | 2% | 6% | 28% | 30% |

#### The untouched ball crossed the net’s plane

The ball went over (or under, or outside) on the server before the touch that would have stopped or redirected it.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 51% | 59% | 59% | 59% |
| all | 1612 | 5% | 6% | 6% | 6% |

#### The untouched ball hit the net, the tape, an antenna or a post



| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 1% | 3% | 4% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 3% |
| block | 158 | 1% | 2% | 3% | 3% |
| all | 1612 | 0% | 0% | 1% | 1% |

#### Another athlete touched the untouched ball

Somebody else’s touch was resolved on the old flight (the contact system announced it): a rewind has to take that touch back too.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 0% | 0% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 10% | 10% | 10% | 10% |
| all | 1612 | 1% | 1% | 1% | 1% |

#### Another athlete began something on the old flight

An athlete other than the toucher began an action, a jump or a dive in those d that it did not begin in the same ticks of the game as it really went: a brain acting on a ball that was no longer the ball.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 4% | 17% |
| all | 1612 | 0% | 0% | 0% | 2% |

#### Another athlete’s reaction is late

In the game as it really went, an athlete other than the toucher began an action, a jump or a dive within d of the touch that it did not begin with the touch held back: something done because of the touch, which a server that hears of the touch d late starts d late.

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 0% | 0% | 0% | 0% |
| dig | 243 | 0% | 0% | 0% | 0% |
| set | 362 | 0% | 0% | 2% | 5% |
| spike | 292 | 0% | 0% | 0% | 3% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 0% | 0% | 8% | 25% |
| all | 1612 | 0% | 0% | 1% | 4% |

#### Any of: a point called, another touch, an action begun on the old flight

What a rewind contradicts in the game itself (not only in the picture).

| Kind | n | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 0% | 0% | 0% | 0% |
| pass | 277 | 2% | 13% | 78% | 86% |
| dig | 243 | 12% | 25% | 96% | 98% |
| set | 362 | 0% | 0% | 1% | 1% |
| spike | 292 | 0% | 0% | 0% | 0% |
| tip | 77 | 0% | 0% | 0% | 0% |
| block | 158 | 11% | 11% | 15% | 28% |
| all | 1612 | 3% | 7% | 30% | 32% |

#### How far the other athletes had gone on the old flight

The furthest any athlete other than the toucher is, at the end of the d, from where it was in the game as it really went (m): median / 95th percentile. Touches after which the judge called the point in those d are left out (the drill then moves everybody).

| Kind | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| serve | 0.00 / 0.00 | 0.02 / 0.02 | 0.09 / 0.09 | 0.19 / 0.20 |
| pass | 0.01 / 0.01 | 0.02 / 0.04 | 0.08 / 0.16 | 0.19 / 0.27 |
| dig | 0.01 / 0.01 | 0.03 / 0.04 | 0.10 / 0.12 | 0.23 / 0.23 |
| set | 0.00 / 0.01 | 0.02 / 0.03 | 0.09 / 0.12 | 0.20 / 0.25 |
| spike | 0.00 / 0.01 | 0.02 / 0.04 | 0.08 / 0.16 | 0.18 / 0.32 |
| tip | 0.00 / 0.01 | 0.01 / 0.04 | 0.05 / 0.15 | 0.07 / 0.28 |
| block | 0.01 / 0.01 | 0.02 / 0.04 | 0.10 / 0.16 | 0.23 / 0.37 |
| all | 0.00 / 0.01 | 0.02 / 0.04 | 0.09 / 0.15 | 0.20 / 0.32 |

#### The hold before a point is called

A floor contact the server sees on tick F can be undone by a touch stamped before F that arrives up to the bound later. Of the touches above, those whose untouched ball came down within 150 ms, and how long after the touch (ms; 0 is the touch’s own step): the soonest, the median, the latest. A touch on the step the ball would have landed needs the call held for the whole bound. In these games 186 of 197 rallies ended on a floor contact: with a hold, every one of those calls comes that much later for everybody.

| Kind | Touches whose untouched ball is down within 150 ms | Soonest (ms) | Median (ms) | Latest (ms) | Hold needed at a 150 ms bound (ms) |
| --- | --- | --- | --- | --- | --- |
| serve | 0 of 203 | – | – | – | – |
| pass | 236 of 277 | 0 | 67 | 142 | 150 |
| dig | 238 of 243 | 0 | 58 | 125 | 150 |
| set | 0 of 362 | – | – | – | – |
| spike | 0 of 292 | – | – | – | – |
| tip | 0 of 77 | – | – | – | – |
| block | 0 of 158 | – | – | – | – |
| all | 474 of 1612 | 0 | 58 | 142 | 150 |

### (3) What the AI has left against a person’s attack

The 369 spikes and tips of the same games, each taken to be a person’s, placed d into the past. By the time the server knows of the hit, the new ball is d along its flight. The share of attacks for which, by then: the block that met it had already been due (the next touch was a block, sooner than d); the ball was past the net’s plane (a block can then only be worked out after the fact, from where the hands were); the ball was on the floor with nobody having touched it; the defender’s dig had already been due; the defender had, in the game as it went, already put its arms out (so a server that hears of the hit d late starts them late, or not at all).

#### spike (292)

| By the time the server knows | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| the block was already due | 0% | 26% | 39% | 41% |
| the ball is past the net’s plane | 0% | 41% | 96% | 100% |
| the ball is on the floor, untouched | 0% | 0% | 0% | 0% |
| the defender’s dig was already due | 0% | 0% | 0% | 0% |
| the defender’s arms were already out (of attacks that were dug) | 0% | 0% | 0% | 0% |
| a blocker or a digger had no chance to act: any of the first, third and fourth | 0% | 26% | 39% | 41% |

#### tip (77)

| By the time the server knows | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| the block was already due | 0% | 0% | 0% | 18% |
| the ball is past the net’s plane | 0% | 0% | 1% | 10% |
| the ball is on the floor, untouched | 0% | 0% | 0% | 0% |
| the defender’s dig was already due | 0% | 0% | 0% | 0% |
| the defender’s arms were already out (of attacks that were dug) | 0% | 0% | 0% | 0% |
| a blocker or a digger had no chance to act: any of the first, third and fourth | 0% | 0% | 0% | 18% |

#### The time an AI defender has (ms after the hit): 5th / 25th / 50th / 75th / 95th percentile

| From the hit to | n | ms |
| --- | --- | --- |
| the block’s touch | 144 | 25 / 33 / 42 / 85 / 150 |
| the dig of an unblocked spike | 94 | 242 / 275 / 300 / 342 / 406 |
| the floor, for a spike nobody touched | 77 | 207 / 242 / 300 / 375 / 510 |
| the net’s plane, every spike | 292 | 33 / 42 / 50 / 58 / 92 |

## D. The server’s checks, and what gets past them

### The checks

A command carries the session it came in on, the seat it is for, its number in that client’s stream, and the tick the client says it is for. The validator (`lib/validate.ts`) answers with the tick the server takes it to be for. In layers, each added to the one before:

- **Membership.** The session is in this room and in the seat the command names; otherwise the command is refused.
- **The bound.** A stamp older than the bound is taken to be exactly the bound old (the rest is real lateness, and is judged as such). A stamp from the future is taken as now.
- **Order and rate.** Sequence numbers only go up (a command that was repeated in a later packet is dropped). The stamp moves with the sequence number, one tick a command; the difference between them may shift by one tick at most once a second (a client re-timing its clock), and any other stamp is replaced by the one its place in the stream gives. At most one command a tick, with room for the burst a stalled link lets through at once (the bound plus 50 ms).
- **The tie to the server’s own measurement.** The server pings each client four times a second and keeps the least of the last 16 round trips. A stamp may be as old as that round trip, plus the interpolation delay the protocol fixes (none here), plus a tolerance for jitter (2 ticks, 17 ms), and never older than the bound. Older is taken as that old.
- **Late button commands counted.** Of a client’s last 20 button commands, those more than one tick older than its measured round trip are counted; at 5 the client loses its tolerance.

### Part 1: how much earlier than the truth a button command is placed

Streams of 24000 commands (200 s), a moment worth timing every 2 s. Every dishonest client is really 20 ms away (its honest stamps would be 3 ticks, 25 ms, old). "Ahead": on its button commands, how much later the client had really seen the game than the tick the server placed the command on: time it had to watch before deciding. The most on any button command (ms), and the share of button commands placed at least a tick early. For the two honest clients the cell is what the checks cost them: the share of their button commands placed later than their stamp and the most by which (ms).

#### Bound 50 ms

| Client | The bound alone | + stamps in step with the stream, and the rate | + tied to the measured round trip | + late button commands counted |
| --- | --- | --- | --- | --- |
| Honest, 20 ms away, clean link | untouched | untouched | untouched | untouched |
| Honest, 20 ms away, Wi-Fi that stalls | 5% placed late, at most 108 ms | 4% placed late, at most 25 ms (85 refused) | 6% placed late, at most 33 ms (85 refused) | 13% placed late, at most 33 ms (tolerance taken away, 85 refused) |
| 1. Stamps every command as early as the bound lets it | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2. Holds a touch until it has seen where the ball went, then back-dates it | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2b. The same, on one touch in eight | 25 ms, 13% of button commands | 25 ms, 13% of button commands | 17 ms, 13% of button commands | 17 ms, 13% of button commands |
| 3. Stamps that jump around | 25 ms, 100% of button commands | 25 ms, 94% of button commands (17915 stamps replaced) | 17 ms, 94% of button commands (17915 stamps replaced) | 17 ms, 14% of button commands (tolerance taken away, 17915 stamps replaced) |
| 4. Really 20 ms away, claims the bound | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 25 ms, 100% of button commands | 25 ms, 100% of button commands |

#### Bound 100 ms

| Client | The bound alone | + stamps in step with the stream, and the rate | + tied to the measured round trip | + late button commands counted |
| --- | --- | --- | --- | --- |
| Honest, 20 ms away, clean link | untouched | untouched | untouched | untouched |
| Honest, 20 ms away, Wi-Fi that stalls | 1% placed late, at most 58 ms | 1% placed late, at most 58 ms (27 refused) | 7% placed late, at most 117 ms (27 refused) | 14% placed late, at most 117 ms (tolerance taken away, 27 refused) |
| 1. Stamps every command as early as the bound lets it | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2. Holds a touch until it has seen where the ball went, then back-dates it | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 17 ms, 100% of button commands | 17 ms, 4% of button commands (tolerance taken away) |
| 2b. The same, on one touch in eight | 75 ms, 13% of button commands | 75 ms, 13% of button commands | 17 ms, 13% of button commands | 17 ms, 13% of button commands |
| 3. Stamps that jump around | 75 ms, 100% of button commands | 75 ms, 88% of button commands (21472 stamps replaced) | 17 ms, 88% of button commands (21472 stamps replaced) | 17 ms, 12% of button commands (tolerance taken away, 21472 stamps replaced) |
| 4. Really 20 ms away, claims the bound | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 75 ms, 100% of button commands | 75 ms, 100% of button commands |

#### Bound 150 ms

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

### Part 2: what that is worth in grades, on the real simulation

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

### What the hidden time is worth to a body

With movement played at its stamp, the same back-dating moves the body too. How far an athlete gets from a standstill in the hidden time (a real `Athlete` stepped with the stick held over), and how far a ball travels in it.

| Hidden time | Libero, shuffling sideways (m) | Libero, sprinting sideways (m) | Middle, shuffling along the net (m) | A 25 m/s spike travels (m) | A 17 m/s serve travels (m) |
| --- | --- | --- | --- | --- | --- |
| 25 ms | 0.01 | 0.01 | 0.01 | 0.63 | 0.42 |
| 75 ms | 0.06 | 0.06 | 0.05 | 1.88 | 1.27 |
| 125 ms | 0.16 | 0.16 | 0.13 | 3.13 | 2.13 |

## E. AHEAD, REWIND and the mix

### What a player sees of other people’s touches

The 1608 touches of the ten rally games (10 seeds, 300 s each). For each design: how late a touch that is not the viewer’s own is on their screen, how far the ball then jumps (median / 95th percentile, m; all touches, and spikes), and the share of touches that come with no jump at all. AHEAD: late by the viewer’s round trip plus a 17 ms buffer, every touch, an AI’s too; "no jump" is the share the server could announce that far ahead with its outcome if a touch were resolved when it is committed (the latency experiments’ rule; the game has no such code, so today it is 0%). REWIND, movement on arrival: a lagging person’s touch is late by that person’s command age for everybody; an AI’s touch is not late at all. REWIND, movement at its stamp: late only by what the command’s lead leaves (the brains’ leads; a person’s set push has none).

#### AHEAD: every touch that is not the viewer’s own

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 33 ms | 67 ms | 117 ms | 167 ms |
| jump, any touch | 0.62 / 1.11 | 1.22 / 2.16 | 2.01 / 3.68 | 2.70 / 5.17 |
| jump, a spike | 0.97 / 1.14 | 1.91 / 2.25 | 3.29 / 3.88 | 4.64 / 5.46 |
| no jump at all | 0% | 0% | 0% | 0% |
| no jump, if touches were resolved when committed | 63% | 56% | 43% | 26% |
| jump then, any touch | 0.00 / 0.95 | 0.00 / 1.90 | 1.28 / 3.63 | 2.48 / 5.17 |

#### REWIND, movement on arrival: a lagging person’s touch, for everybody

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 25 ms | 50 ms | 100 ms | 150 ms |
| jump, any touch | 0.47 / 0.83 | 0.92 / 1.64 | 1.76 / 3.19 | 2.48 / 4.68 |
| jump, a spike | 0.73 / 0.86 | 1.44 / 1.70 | 2.84 / 3.34 | 4.19 / 4.94 |
| no jump at all | 0% | 0% | 0% | 0% |

#### REWIND, movement at its stamp: a lagging person’s touch, for everybody

|  | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- |
| late by | 25 ms | 50 ms | 100 ms | 150 ms |
| jump, any touch | 0.00 / 0.00 | 0.00 / 0.00 | 0.00 / 0.56 | 0.00 / 1.89 |
| jump, a spike | 0.00 / 0.00 | 0.00 / 0.00 | 0.00 / 0.28 | 1.09 / 1.93 |
| no jump at all | 99% | 97% | 90% | 61% |

### The mix: how often a command misses its tick, and by how much

The latency experiments’ link model (their experiment D; chosen distributions, not a measured network): 600000 commands a case, a packet a tick, each packet carrying the last 2 commands again. A client runs AHEAD by its one-way delay plus the buffer in the first column. "Misses": the share of commands that are not at the server when their tick is played. For those, how late they are (ms): median / 95th percentile / the latest that arrived at all; and the share of all commands that a rewind bounded at 25, 50 and 100 ms would still not reach ("lost": no packet carrying the command arrived).

#### Wired, 1% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 1.03% | 1.3 / 3.2 / 12.3 | 0.000% | 0.000% | 0.000% | 0.0003% |
| 17 ms | 0.01% | 0.7 / 2.5 / 3.3 | 0.000% | 0.000% | 0.000% | 0.0003% |
| 25 ms | 0.00% | – | 0.000% | 0.000% | 0.000% | 0.0003% |
| 33 ms | 0.00% | – | 0.000% | 0.000% | 0.000% | 0.0003% |

#### Wi-Fi, 1% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 25.19% | 2.6 / 10.1 / 63.6 | 0.013% | 0.001% | 0.000% | 0.0003% |
| 17 ms | 1.89% | 1.7 / 7.8 / 54.6 | 0.003% | 0.001% | 0.000% | 0.0003% |
| 25 ms | 0.09% | 2.3 / 13.9 / 46.6 | 0.001% | 0.000% | 0.000% | 0.0003% |
| 33 ms | 0.01% | 4.2 / 18.6 / 38.6 | 0.001% | 0.000% | 0.000% | 0.0003% |

#### Wi-Fi with stalls, 2% loss

| Buffer | Misses its tick | Late by: median / 95th / most (ms) | Beyond a 25 ms rewind | Beyond 50 ms | Beyond 100 ms | Lost |
| --- | --- | --- | --- | --- | --- | --- |
| 8 ms | 26.88% | 2.8 / 13.2 / 95.8 | 0.637% | 0.183% | 0.000% | 0.0003% |
| 17 ms | 3.21% | 3.1 / 43.1 / 86.8 | 0.438% | 0.087% | 0.000% | 0.0003% |
| 25 ms | 0.94% | 15.3 / 47.2 / 78.8 | 0.296% | 0.032% | 0.000% | 0.0003% |
| 33 ms | 0.64% | 15.5 / 41.8 / 70.8 | 0.183% | 0.003% | 0.000% | 0.0003% |

#### Over a WebSocket (from ../websocket-loss/RESULTS.md)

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

## F. Hit-stop and slow motion that only one player sees

### A hit-stop that holds only the hitter’s own picture, then catches up

The game holds a Perfect spike for 70 ms plus up to 35 ms with the ball’s power (`FX.hitStopPerfect`, `hitStopPower`), a Perfect spike that slams the floor for up to 35 ms more, and a stuff block for 50 ms. With the match never stopping, the hitter’s picture is behind the match by the hold when it lets go. "Ball": how far the real ball is from the frozen one by then, at the median speed off a spike in the rallies (29.3 m/s). Played back at a rate r, the picture gains (r - 1) seconds a second: it is level again hold / (r - 1) after it lets go.

| Hold | Behind when it lets go (ms) | Ball (m) | Level again, at 1.1x: after the hold / after the contact (ms) | Level again, at 1.25x: after the hold / after the contact (ms) | Level again, at 1.5x: after the hold / after the contact (ms) |
| --- | --- | --- | --- | --- | --- |
| Stuff block | 50 | 1.5 | 500 / 550 | 200 / 250 | 100 / 150 |
| Perfect spike, least | 70 | 2.0 | 700 / 770 | 280 / 350 | 140 / 210 |
| Perfect spike, full power | 105 | 3.1 | 1050 / 1155 | 420 / 525 | 210 / 315 |
| Perfect spike, full power, onto the floor | 140 | 4.1 | 1400 / 1540 | 560 / 700 | 280 / 420 |

#### What the hitter could have to time in that window

From the ten rally games (10 seeds, 300 s each; every athlete is a brain): after each of the 292 spikes and 54 stuff blocks, how long (ms) until the things below. Soonest / 5th percentile / median, and how many times it happened at all. "Begins something": the same athlete’s next action or jump. A ball back off the block is the soonest thing a hitter’s side has to play: its touch, and the tick the arms for it went out.

| After | Until | ms: soonest / 5th / median (how many) |
| --- | --- | --- |
| a spike | the block’s touch on it | 25 / 25 / 42 (119) |
| a spike | the hitter begins something | 1867 / 2698 / 10754 (280) |
| a spike | the hitter’s own next touch | 2442 / 2715 / 4558 (59) |
| a spike | the next touch by the hitter’s side (a ball back off the block, or the next rally ball) | 233 / 278 / 3271 (108) |
| a spike | the arms for that touch go out | 108 / 161 / 2838 (108) |
| a stuff block | the blocker begins something | 1150 / 2082 / 10625 (49) |
| a stuff block | the blocker’s own next touch | 1442 / 1754 / 8850 (6) |

The hitter began its next action within 350 ms of the contact (a 70 ms hold caught up at 1.25x) after 0 of 292 spikes and 0 of 54 stuff blocks; within 525 ms (a 105 ms hold at 1.25x) after 0 of 292 spikes and 0 of 54 stuff blocks; within 210 ms (a 70 ms hold at 1.5x) after 0 of 292 spikes and 0 of 54 stuff blocks.

### A slow-motion that only one player sees, before a contact

The real clock (`Pace`, src/app/pace.ts, with its easing) played through each assist. A private slow-down does not slow the match: by the contact it is for, the player’s picture is behind the match by all the real time the slow-down added. "Behind" is that, in ms and in the distance the real ball has gone past the one on screen.

| Assist | Play it covers (ms) | Real time it takes (ms) | Behind at the contact (ms) | Ball (m) | To catch up after, at 1.1x (ms) | To catch up after, at 1.25x (ms) | To catch up after, at 1.5x (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Spike: the last 350 ms at 0.55 | 350 | 568 | 218 | 1.7 | 2183 | 873 | 437 |
| Set: the last 350 ms before the catch at 0.5 | 350 | 617 | 267 | 2.1 | 2667 | 1067 | 533 |
| Set: and the 150 ms in the hands at 0.25, to the push | 500 | 1135 | 635 | 0.4 | 6350 | 2540 | 1270 |

(Ball: a set coming down at about 8 m/s onto a hitter or a setter; in the hands it sinks at 0.6 m/s.) The slow-down is before the contact and the lateness is largest at the contact, so there is nothing after which to catch up before the moment it matters: the press the player makes at the contact they are shown reaches the match that many ms after the real ball was there.

### The set’s windows, played at full speed

With no slow-down the set’s windows are what `src/config/skills.ts` says in game time. Today the catch is shown at 0.5 speed and the load at 0.25, so each window is 2 or 4 times as long on screen as it is in play. Half-windows in ms (±), game time, which at full speed is what the player gets; in brackets what they have on screen today. A 60 Hz frame is 16.7 ms.

| Level | Clean catch ± | Green release ±, best touch | Green release ±, worst touch | Good release ±, best touch | Hands up early cost nothing |
| --- | --- | --- | --- | --- | --- |
| Easy | 80 (160) | 60.0 (240) | 30.0 (120) | 120 (480) | yes |
| Normal | 50 (100) | 37.5 (150) | 19.5 (78) | 94 (375) | no |
| Hard | 30 (60) | 22.5 (90) | 13.5 (54) | 45 (180) | no |
| Elite | 15 (30) | 13.5 (54) | 9.0 (36) | 20 (81) | no |

| The same for every level | Game time (ms), and at full speed | On screen today (ms) |
| --- | --- | --- |
| The ball in the hands before the top of the bar (`TIMING.setLoad`) | 150 | 600 |
| Held past the top of the bar before it is a lift (`TIMING.setHoldMax`) | 130 | 520 |
| A catch this late costs the touch the most (`TIMING.setCatchLate`) | 80 | 160 |
| A catch this early costs the touch the most (`TIMING.setCatchEarly`) | 300 | 600 |

(Spike windows for comparison, never slowed in a shared match: Perfect from -30 to +70 ms, Good to -70 and +110 ms. 8.33 ms is one fixed step.)
