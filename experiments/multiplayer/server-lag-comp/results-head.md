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
