# Lag compensation under a room server: what each touch looks like, and what a rewind costs

Measurements on the real simulation, headless, in one process. No networking code. The code measured is `src/` and `tests/` at commit `d2b35e2` (2026-11-29); the branch has moved on since, to `f4e726a`, with experiment folders only (`git diff d2b35e2 f4e726a -- src tests` is empty). Node 22.

The design being weighed is issue 18's: a dedicated room server owns outcomes, every player lags, nobody is the host. Clients send sequenced inputs stamped with simulation ticks; contacts are graded "against the validated input timeline with bounded lag compensation", about 150 ms to begin with.

**Status of this file.** Parts A, B and C are measured and their tables are below. Parts D, E and F are marked where they are not yet measured; what is said of them is reasoning from the earlier experiments and is labelled so.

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

Kept a tick for a one-seat scene: about 1,450 values for the ball, 4,450 for its prediction, 84 a body, about 70 for the actions, 100 for the contact system, 27 for the seat, 7 for the judge. A whole Mini Rally (twelve athletes, their brains, the drill) is about 12,000 to 14,000 values. A 200 ms history is 24 of these.

### 3. What does a 150 ms bound cost, and what bound to start with?

Jumps (experiment C, 1608 touches of ten Mini Rally games). When a touch is placed d into the past, the ball every other machine was showing is this far from the new one, median / 95th percentile:

| | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| Any touch | 0.47 / 0.83 m | 0.92 / 1.64 m | 1.76 / 3.19 m | 2.48 / 4.68 m |
| Spike | 0.73 / 0.86 m | 1.44 / 1.70 m | 2.84 / 3.34 m | 4.19 / 4.94 m |
| Dig | 0.69 / 0.84 m | 1.33 / 1.63 m | 2.23 / 2.84 m | 3.01 / 3.71 m |
| Set | 0.30 / 0.40 m | 0.61 / 0.79 m | 1.21 / 1.58 m | 1.80 / 2.35 m |

Under REWIND it is the toucher's lag that sets d and everybody sees the jump. Under AHEAD the same table is read with the viewer's own round trip plus buffer, for every touch that is not theirs, the AI's included.

With movement at its stamp most of that goes away, because the server already knew the action: with the brains' own leads, 99%, 97%, 90% and 61% of touches have no jump at all at 25, 50, 100 and 150 ms, and the spike's median jump at 150 ms is 1.09 m, not 4.19 m. A person's set is the exception: its push leaves on the tick the release is heard, so it is always placed the whole d back (about 0.3, 0.6, 1.2 and 1.8 m).

Points taken back, and the hold. With the touch held back and the rest of the game left to play, the untouched ball had reached the floor, and the judge had called the point, before the server heard of the touch:

| | 25 ms | 50 ms | 100 ms | 150 ms |
| --- | --- | --- | --- | --- |
| A pass | 2% | 12% | 79% | 87% |
| A dig | 12% | 25% | 95% | 98% |
| Every other kind | 0% | 0% | 0% | 0 to 1% |

A dig can be made on the very step the ball would have landed, so the hold before a floor call that never has to be taken back is the whole bound: 150 ms at a 150 ms bound, for every rally that ends on the floor (186 of 197 here). A hold sized by the slowest player in the room, not by the bound, is the cheaper rule.

The block is the other kind that suffers: in 52 to 61% of blocks the untouched ball had already crossed the net's plane, in 9% another athlete had already touched it (a rewind has to take that touch back too), and at 150 ms in 19% somebody had begun an action on the old flight.

The AI against a person's attack. A spike reaches the block 25 / 42 / 150 ms after it is hit (5th / 50th / 95th percentile) and crosses the net's plane after 33 / 50 / 92 ms. With a person's spike placed d back, the block that met it had already been due in 0%, 26%, 39% and 41% of spikes at 25, 50, 100 and 150 ms, and the ball was past the net in 0%, 41%, 96% and 100%. A blocker's hands can then only be tested after the fact, from where they were; the AI cannot react to the hit. Diggers are not the problem: the dig of an unblocked spike is 242 ms away at the soonest (5th percentile), and no defender had put its arms out within 150 ms of the hit.

Room for cheating: see 5 below (part D), not yet measured. By reasoning: a bound alone lets a client that is 20 ms away hide the bound less 25 ms on every touch, and the server cannot tell a client that claims lag it does not have.

The bound to start with: not 150 ms. Size it for the people who will play: 50 ms covers a 20 to 50 ms round trip with no interpolation, and at that size a pass is taken back 12% of the time, a dig 25%, and no block is yet late for the AI in more than a quarter of spikes. 75 to 100 ms if clients interpolate by 50 ms. Past the bound, the rest is simply felt as lateness, and experiment A says how that plays.

### 4. AHEAD, REWIND or the mix, for friends at 20 to 50 ms from Frankfurt?

Part E's table is not yet assembled. From what is measured:

- **AHEAD** costs every viewer a jump on every touch that is not theirs, AI touches included: at a 20 ms round trip with a 17 ms buffer (37 ms late) a median of about 0.7 m and 1.1 m for a spike; at 50 ms (67 ms late) 1.2 m and 1.9 m (the earlier experiments' table). It needs nothing rewound, nothing held, and the checks are simple: a command for a tick that has passed is late.
- **REWIND with movement on arrival** moves the cost from the viewer to the toucher's lag and to the server: every person's touch jumps for everyone by the toucher's lag, the judge holds every floor call, and the AI is late against people.
- **REWIND with movement at its stamp** keeps the player's own touch exact and removes most jumps, at the price of the replay machinery in 2.
- **The mix** (AHEAD with a small buffer, a rewind only for a command that misses its tick) keeps AHEAD's jumps and adds the rewind's machinery for a few commands in a thousand.

At 20 to 50 ms the honest ranking is by what has to be built. Nothing at all (judge on arrival, no interpolation) is playable at 20 ms and marginal at 50 ms, and loses the set. The next step that fixes the set and everything else exactly is stamped commands replayed at their stamp with a bound of about 50 ms, and it is the only design in which other people's touches mostly arrive without a jump.

### 5. The server's checks (part D)

Not yet measured; the validator is written (`lib/validate.ts`).

### 6. What local-only hit-stop and slow motion can honestly be (part F)

Not yet measured.

## How to rerun

From the repository root, Node 22:

```bash
npx vitest run --config experiments/multiplayer/server-lag-comp/vitest.config.ts            # everything
npx vitest run --config experiments/multiplayer/server-lag-comp/vitest.config.ts b-rewind   # one of them
node experiments/multiplayer/server-lag-comp/assemble.mjs                                   # RESULTS.md from results-head.md and out/*.md
npx tsc -p experiments/multiplayer/server-lag-comp && npx eslint experiments/multiplayer/server-lag-comp && npx prettier --check experiments/multiplayer/server-lag-comp
```

Each experiment is one file and runs alone. Each writes a Markdown file of tables under `out/`. The same seeds give the same numbers. Nothing under `src/`, `tests/` or `../latency-timing/` is changed; `npm test` does not run these.

| File | What it is |
| --- | --- |
| `a-arrival.exp.ts` | A: every touch scene judged on arrival, at a round trip plus 0 or 50 ms of interpolation (about 10 s) |
| `b-rewind.exp.ts` | B: six servers, nine scenes, four round trips; one thing left out at a time; the dice (about a minute) |
| `c-cost.exp.ts` | C: the jump, what the server's game did meanwhile, what the AI has left (about three minutes) |
| `d-checks.exp.ts` | D: the validator against honest and dishonest clients, and in front of the simulation |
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

## What was not measured

- A real network: jitter, loss and a WebSocket's head-of-line blocking are not in B or C. Every command is exactly d late.
- People's hands in whole rallies under any of the three servers.
- Chained rewinds: a person's block against a person's rewound spike, two lagging people at different lags touching within each other's windows.
- The replay server's cost in a full room. Experiment C's copy of a whole Mini Rally is 12,000 to 14,000 values; the earlier `tick-cost/` experiment puts a 6v6 step at about 50 µs, so replaying 18 ticks is about a millisecond a rewind.
- Clients that interpolate remote athletes: how a remote hitter's arm and the ball line up on screen.

## Found on the way

- **State that is not in any object.** `src/ai/giveWay.ts` keeps which side each AI player passes each team-mate on in a module-level `WeakMap`. A copy of the game that leaves it out stops being the game: put back without it, the Mini Rally plays other touches within seconds (checked in `c-cost.exp.ts`). Two games in one process also share it. Any save, replay or rollback of the simulation has to carry it.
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
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Perfect · +50 ms · 0.0 m off | Good (+100 ms · Outside) · +100 ms · 0.0 m off | **a lift: point lost** |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (+50 ms · Outside · off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Perfect · +25 ms · 0.0 m off | Good (+50 ms · Outside · off the hands) · +50 ms · 0.0 m off | **never touched** | **never touched** |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | Good (+25 ms · Outside · off the hands) · +25 ms · 0.0 m off | Late (+50 ms · Outside · caught late · off the hands) · +50 ms · 0.9 m off | **never touched** | **never touched** |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | Perfect · +17 ms · 29.9 m/s, in their court | Perfect · +42 ms · 29.9 m/s, in their court | Good · +81 ms · 25.9 m/s, in their court | Late (Swing late) · +122 ms · 16.3 m/s, in (net) own court |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | Perfect · +25 ms · 29.9 m/s, in their court | Perfect · +50 ms · 29.9 m/s, in their court | Good · +97 ms · 25.9 m/s, in their court | Late (Swing late) · +147 ms · 16.2 m/s, in (net) own court |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | Perfect · 10.3 m/s, in their court | Perfect · 10.2 m/s, in their court | Perfect · 9.3 m/s, in their court | Good · 9.3 m/s, in their court |
| Standing float serve | the toss as delivered; the press and the release d later against it | Perfect · +25 ms · 17.2 m/s, in their court | Perfect · +50 ms · 17.2 m/s, in their court | Good · +97 ms · 15.9 m/s, in their court | Late (Swing late) · +147 ms · 14.0 m/s, in their court |

### Interpolation delay 50 ms

| Touch | What is late | 20 ms round trip | 50 ms round trip | 100 ms round trip | 150 ms round trip |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | Perfect · +75 ms · 0.0 m off | Good · +100 ms · 0.3 m off | Good · +150 ms · 0.3 m off | Late (Platform late) · +200 ms · 0.8 m off |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | Late · +75 ms · 2.7 m off | Late (Platform late) · +100 ms · 2.7 m off | Late (Side dig) · +117 ms · 3.8 m off | **never touched** |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | Good (+75 ms · Outside) · +75 ms · 0.0 m off | Good (+100 ms · Outside) · +100 ms · 0.0 m off | **a lift: point lost** | **a lift: point lost** |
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

Distances in metres between the seat’s athlete on the server and the athlete its player saw. "At the press": when the last button command before the touch arrives, against where the player’s own athlete was when they pressed. "At the touch": on the tick the ball is at the hand in the server’s present (when a server that does not rewind has to resolve it), and d later (when a server that tests against the ball d ago resolves it). "Replay": with movement played at its stamp, how far the athlete as it stands is from the truth on any tick, and how far the athlete the server was showing everyone else was from where it turned out to be (the seat was taken to hold what it last held).

| Touch | d | On arrival, at the press (assists on the present ball) | On arrival, at the press (assists on the ball d ago) | On arrival, at the touch: the ball’s tick | On arrival, at the touch: d later | Replay: as it stands | Replay: shown to others, at most |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Pass (serve pace) | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Dig, 25 m/s | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, hands up early | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Easy, catch timed | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Normal | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Set, Hard | 150 ms | – | 0 | 0 | 0 | 0 | 0 |
| Approach and spike | 25 ms | 0.01 | 0 | 0.05 | 0 | 0 | 0.01 |
| Approach and spike | 50 ms | 0.02 | 0 | 0.10 | 0 | 0 | 0.03 |
| Approach and spike | 100 ms | 0.04 | 0 | 0.20 | 0 | 0 | 0.13 |
| Approach and spike | 150 ms | 0.05 | 0 | 0.31 | 0 | 0 | 0.28 |
| Block | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Block | 50 ms | 0 | 0 | 0.01 | 0 | 0 | 0 |
| Block | 100 ms | 0 | 0 | 0.04 | 0 | 0 | 0 |
| Block | 150 ms | 0 | 0 | 0.09 | 0 | 0 | 0 |
| Float serve | 25 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 50 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 100 ms | 0 | 0 | 0 | 0 | 0 | 0 |
| Float serve | 150 ms | 0 | 0 | 0 | 0 | 0 | 0 |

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

"Rewinds": how many times the server changed the past. "Steps again": fixed steps played a second time for them (the ball’s step alone for the first four, the whole simulation’s for the replay). "Jump": the furthest the present ball moved in one rewind. "Bounces taken back": floor contacts of the old flight the server had already seen. "Told": how many times the contact system announced a touch by this athlete (1 is the touch itself; more means a touch was announced and then replaced).

| Touch | d | Server | Rewinds | Steps again | Jump (m) | Bounces taken back | Told |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | 25 ms | Rewind the ball only | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Rewind the ball and the clock | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 3 | – | 0 | 1 |
| Pass (serve pace) | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 0.66 | 0 | 1 |
| Pass (serve pace) | 25 ms | Movement at its stamp: put back and replay | 1 | 3 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball only | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball and the clock | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 6 | – | 0 | 1 |
| Pass (serve pace) | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.16 | 0 | 1 |
| Pass (serve pace) | 50 ms | Movement at its stamp: put back and replay | 1 | 6 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Pass (serve pace) | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 1.47 | 1 | 1 |
| Pass (serve pace) | 100 ms | Movement at its stamp: put back and replay | 1 | 12 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball only | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball and the clock | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Rewind the ball, the clock and the athlete’s action | 0 | 18 | – | 0 | 1 |
| Pass (serve pace) | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 1.78 | 1 | 1 |
| Pass (serve pace) | 150 ms | Movement at its stamp: put back and replay | 1 | 18 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball only | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball and the clock | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 1.06 | 0 | 1 |
| Dig, 25 m/s | 25 ms | Movement at its stamp: put back and replay | 1 | 3 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball only | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball and the clock | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.74 | 0 | 1 |
| Dig, 25 m/s | 50 ms | Movement at its stamp: put back and replay | 1 | 6 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 2.66 | 1 | 1 |
| Dig, 25 m/s | 100 ms | Movement at its stamp: put back and replay | 1 | 12 | – | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball only | 1 | 18 | 0.81 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball and the clock | 1 | 18 | 0.80 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 18 | 0.80 | 0 | 1 |
| Dig, 25 m/s | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 3.61 | 1 | 1 |
| Dig, 25 m/s | 150 ms | Movement at its stamp: put back and replay | 1 | 18 | 0.80 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball only | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball and the clock | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Rewind the ball, the clock and the athlete’s action | 1 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Easy, hands up early | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball only | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball and the clock | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Rewind the ball, the clock and the athlete’s action | 1 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Easy, hands up early | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball only | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball and the clock | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Rewind the ball, the clock and the athlete’s action | 1 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Easy, hands up early | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball only | 0 | 36 | – | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball and the clock | 0 | 36 | – | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 36 | 1.29 | 0 | 2 |
| Set, Easy, hands up early | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Easy, hands up early | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Easy, catch timed | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Easy, catch timed | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Easy, catch timed | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Easy, catch timed | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Easy, catch timed | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Easy, catch timed | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Normal | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Normal | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Normal | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Normal | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Normal | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Normal | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Normal | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Set, Hard | 25 ms | Rewind the ball only | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Rewind the ball and the clock | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Rewind the ball, the clock and the athlete’s action | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 25 ms | Movement on arrival, the seat’s ball d ago | 20 | 60 | 0.31 | 0 | 1 |
| Set, Hard | 25 ms | Movement at its stamp: put back and replay | 2 | 6 | 0.23 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball only | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball and the clock | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Rewind the ball, the clock and the athlete’s action | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 50 ms | Movement on arrival, the seat’s ball d ago | 20 | 120 | 0.54 | 0 | 1 |
| Set, Hard | 50 ms | Movement at its stamp: put back and replay | 2 | 12 | 0.45 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball only | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball and the clock | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 100 ms | Movement on arrival, the seat’s ball d ago | 20 | 240 | 1.00 | 0 | 1 |
| Set, Hard | 100 ms | Movement at its stamp: put back and replay | 2 | 24 | 0.88 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball only | 2 | 36 | 1.28 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball and the clock | 1 | 36 | 1.26 | 0 | 1 |
| Set, Hard | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 36 | 1.29 | 0 | 2 |
| Set, Hard | 150 ms | Movement on arrival, the seat’s ball d ago | 20 | 360 | 1.46 | 0 | 1 |
| Set, Hard | 150 ms | Movement at its stamp: put back and replay | 2 | 36 | 1.29 | 0 | 2 |
| Approach and spike | 25 ms | Rewind the ball only | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Rewind the ball and the clock | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 12 | – | 0 | 1 |
| Approach and spike | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 1.02 | 0 | 1 |
| Approach and spike | 25 ms | Movement at its stamp: put back and replay | 5 | 15 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball only | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball and the clock | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 24 | – | 0 | 1 |
| Approach and spike | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.76 | 0 | 1 |
| Approach and spike | 50 ms | Movement at its stamp: put back and replay | 5 | 30 | – | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball only | 0 | 48 | – | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball and the clock | 1 | 48 | 0.26 | 0 | 1 |
| Approach and spike | 100 ms | Rewind the ball, the clock and the athlete’s action | 1 | 48 | 0.26 | 0 | 1 |
| Approach and spike | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 3.22 | 0 | 1 |
| Approach and spike | 100 ms | Movement at its stamp: put back and replay | 5 | 60 | 0.26 | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball only | 0 | 72 | – | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball and the clock | 1 | 72 | 1.76 | 0 | 1 |
| Approach and spike | 150 ms | Rewind the ball, the clock and the athlete’s action | 1 | 72 | 1.76 | 0 | 1 |
| Approach and spike | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 4.63 | 0 | 1 |
| Approach and spike | 150 ms | Movement at its stamp: put back and replay | 5 | 90 | 1.76 | 0 | 1 |
| Block | 25 ms | Rewind the ball only | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Rewind the ball and the clock | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Rewind the ball, the clock and the athlete’s action | 0 | 9 | – | 0 | 1 |
| Block | 25 ms | Movement on arrival, the seat’s ball d ago | 1 | 3 | 0.96 | 0 | 1 |
| Block | 25 ms | Movement at its stamp: put back and replay | 3 | 9 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball only | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball and the clock | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Rewind the ball, the clock and the athlete’s action | 0 | 18 | – | 0 | 1 |
| Block | 50 ms | Movement on arrival, the seat’s ball d ago | 1 | 6 | 1.66 | 0 | 1 |
| Block | 50 ms | Movement at its stamp: put back and replay | 3 | 18 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball only | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball and the clock | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Rewind the ball, the clock and the athlete’s action | 0 | 36 | – | 0 | 1 |
| Block | 100 ms | Movement on arrival, the seat’s ball d ago | 1 | 12 | 3.03 | 0 | 1 |
| Block | 100 ms | Movement at its stamp: put back and replay | 3 | 36 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball only | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball and the clock | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Rewind the ball, the clock and the athlete’s action | 0 | 54 | – | 0 | 1 |
| Block | 150 ms | Movement on arrival, the seat’s ball d ago | 1 | 18 | 4.37 | 0 | 1 |
| Block | 150 ms | Movement at its stamp: put back and replay | 3 | 54 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball only | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball and the clock | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Rewind the ball, the clock and the athlete’s action | 1 | 12 | – | 0 | 1 |
| Float serve | 25 ms | Movement on arrival, the seat’s ball d ago | 2 | 6 | 0.61 | 0 | 1 |
| Float serve | 25 ms | Movement at its stamp: put back and replay | 4 | 12 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball only | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball and the clock | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Rewind the ball, the clock and the athlete’s action | 1 | 24 | – | 0 | 1 |
| Float serve | 50 ms | Movement on arrival, the seat’s ball d ago | 2 | 12 | 1.07 | 0 | 1 |
| Float serve | 50 ms | Movement at its stamp: put back and replay | 4 | 24 | – | 0 | 1 |
| Float serve | 100 ms | Rewind the ball only | 1 | 48 | – | 0 | 1 |
| Float serve | 100 ms | Rewind the ball and the clock | 2 | 48 | 0.15 | 0 | 1 |
| Float serve | 100 ms | Rewind the ball, the clock and the athlete’s action | 2 | 48 | 0.15 | 0 | 1 |
| Float serve | 100 ms | Movement on arrival, the seat’s ball d ago | 2 | 24 | 1.97 | 0 | 1 |
| Float serve | 100 ms | Movement at its stamp: put back and replay | 4 | 48 | 0.15 | 0 | 1 |
| Float serve | 150 ms | Rewind the ball only | 1 | 72 | – | 0 | 1 |
| Float serve | 150 ms | Rewind the ball and the clock | 2 | 72 | 1.07 | 0 | 1 |
| Float serve | 150 ms | Rewind the ball, the clock and the athlete’s action | 2 | 72 | 1.07 | 0 | 1 |
| Float serve | 150 ms | Movement on arrival, the seat’s ball d ago | 2 | 36 | 2.86 | 0 | 1 |
| Float serve | 150 ms | Movement at its stamp: put back and replay | 4 | 72 | 1.07 | 0 | 1 |

### How much has to be kept a tick

The values the harness copied every tick to be able to put a one-seat scene back (numbers, flags and references; a 200 ms history is 24 of these). For a room, the bodies, actions and seats are per athlete.

| Part | Values |
| --- | --- |
| ball | 1454 |
| prediction | 4447 |
| judge | 7 |
| contact | 100 |
| bodies | 84 |
| actions | 70 |
| seat | 27 |
| dice | 1 |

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
