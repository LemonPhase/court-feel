# Players drop in and out of a Mini Rally: what the simulation needs, built headlessly

A structural probe for the room server of issue 18: a 6v6 match with 1 to 12 humans and AI in every other slot, where AI takes over a disconnected athlete, a newcomer takes over an AI athlete at the next dead ball, a player who returns with a token gets their athlete back, and the creator leaving ends nothing. All of it was built as throwaway code round the real simulation and the real Mini Rally (`src/game/modes/miniRally.ts`), run with nobody watching, and then wrapped in a thin real WebSocket room to show the events end to end.

- **Base commit:** `d2b35e2`. Every `file:line` below is for that commit, unpatched.
- **Starting point:** `../multi-seat/probe.patch` (made on `1b14aa8`) applied with `git apply`, no rejects. This probe adds 143 lines in five files under `src/` and eight files under `tests/probe/` on top of it.
- **`probe.patch`** (next to this file) is `git diff d2b35e2` of `src/` and `tests/` with both probes in: 3,524 lines, 23 files. It is throwaway and is not meant to be applied to `main`. Of `npm test` only `tests/architecture.test.ts` was run on it: 13 of 14 pass, and the one that fails is the multi-seat harness's stand-in for `Game` (as that probe says). The whole suite was not run.
- **Solo play is unchanged by the patch:** the multi-seat probe's fingerprint (`tests/probe/baseline.test.ts`: every position of every athlete and the ball on every frame, ten solo Mini Rally runs of 120 s) is the same on `d2b35e2` and on the patched worktree.
- **To run it again**, in a checkout of `d2b35e2` with `probe.patch` applied (each prints a block between `PROBE` and `PROBE-END`):

  ```bash
  npx vitest run tests/probe/takeover.test.ts --silent=false       # section 1: 420 runs of 240 s, roughly 20 minutes on one free core
  TAKE_MOMENTS=toss TAKE_KINDS=none,bare,fixed TAKE_SEEDS=1,2 npx vitest run tests/probe/takeover.test.ts --silent=false   # one cell of it
  JOIN_WHEN=deadBall npx vitest run tests/probe/join.test.ts --silent=false          # section 2 (JOIN_AGAIN=0, JOIN_WHEN=dead, JOIN_LETGO=0 for the other rows)
  npx vitest run tests/probe/seatAtOnce.test.ts --silent=false     # sections 2 and 3: a seat taken in the middle of a rally
  npx vitest run tests/probe/reconnect.test.ts --silent=false      # section 3 (RECO_HOLD=0 for the last row)
  npx vitest run tests/probe/creator.test.ts --silent=false        # section 4, the four scenarios
  TAKE_CREATOR=1 TAKE_KINDS=bare,fixed npx vitest run tests/probe/takeover.test.ts --silent=false   # section 4, seat 0 at every moment
  SOAK_BUILD=server,creator SOAK_SEEDS=1,2,3,4,5,6 npx vitest run tests/probe/soak.test.ts --silent=false   # section 5
  node build.mjs <the patched checkout> <out dir>  &&  node run.mjs <out dir>/room.mjs <dir whose node_modules holds ws>   # section 6
  ```

## The answer in short

Nothing blocked, and the simulation side is small. With 143 lines in `src/` a seat can be taken off an athlete and a brain put on it at any step, and the other way round, and the drill told. Over 6,861 takeovers at fourteen chosen moments, 3,254 dead-ball joins, 3,075 seats taken at once at nine chosen moments of the brain, and sixteen 22-minute matches with 6,619 joins, leaves and returns between them, there was no exception and no broken simulation invariant, every athlete had exactly one of a seat or a brain on every frame, and the score only ever moved as a live ball went dead.

What the numbers say about each of the three events:

1. **Takeover on disconnect.** The bare swap (remove the seat, make a brain) never breaks anything, and it is right for an athlete on the floor, running in, passing or blocking. It loses what the player had in hand: a serve waits for the serve clock (the next serve is struck 11.4 s later instead of 1.9 s), a ball in the hands is bumped or dropped (1 set in 103), an arm drawn back never swings (0 hits in 106). Telling the new brain what it is in the middle of costs about 65 lines and gives: served 163 of 164, set 91 of 91, hit 22 of 110 (the player themselves: 38 of 131). "Let go of every button first" is worse than doing nothing: a held swing goes at a random moment and misses 92 times in 116.
2. **Join at a dead ball.** "Dead ball" is a fact the drill already has: its phase is `dead` (the point is awarded, the banner is up) or `prepare` (everyone is on their spots, the serve has not been told to go). Held for that, 824 of 824 joins were applied with the ball dead, on both sides alike, every joiner was within 0.15 m of the drill's spot when the serve was told to go, every joiner who was the next server struck the serve (58 of 60; the other two were cut off by the end of the run), and human setters set human hitters. Two rules fell out: a join in `prepare` needs the drill to set the point up again (otherwise a newcomer who is the server serves from the brain's spot inside the court, up to 3 m from the serving spot: 9 such joins), and the newcomer must let go of what the brain was holding (otherwise a block or a platform is held for ever: 79 times in 821 joins).
3. **Reconnect.** A token and a grace period are bookkeeping outside the simulation. Back inside the grace period, 572 of 572 returns got their own athlete. "At once" is safe when the brain is on the floor, running in or going for a set; it is not when the brain is in the air to attack (79 hits in 169 become 0 in 128), blocking or serving. "At the next dead ball" has none of that and cost a mean wait of 3.3 s (longest 26 s), and needs one rule: the grace clock stops when the player is back, or one return in five loses its slot while waiting for the rally to end.
4. **The creator leaves.** With a host that has nobody in seat 0 (every player joins the same way) there is nothing to do. With the drill built round the creator as today, the match still goes on, at every moment tried, but two things go wrong for the players who stay: a brain that takes over a creator-setter never calls a play, and a newcomer who takes the home setter has their keys ignored. When every human leaves, the code today plays on with twelve brains for ever.

Three things were found that reading the code would not have shown:

- **A set pushed on the step its setter leaves is nobody's.** The coordinator works out whose set a human's set was by asking `isUser` of the setter one step later (`src/ai/team.ts:1195`), after the seat has gone. In the first version of the "buttons up" takeover, 69 of 73 points were lost that way. A takeover has to happen between steps, and a player's last input has to be played by a whole step before the seat goes.
- **A new brain cannot finish most things it inherits.** Each brain starts every action from its own first phase (`HitterBrain` at `ready`, `src/ai/hitter.ts:23`; `ServerBrain` at `idle`, `src/ai/server.ts:17`; the setter from a ball still on its way, `src/ai/setter.ts:96`), and the drill tells its server to serve once (`miniRally.ts:537`). So "the AI takes over" needs, for each thing a player can be in the middle of, either a way for a brain to adopt it or a rule that it is lost.
- **A reconnect at the next dead ball can lose its slot to its own grace period**, if the clock keeps running while the player waits for the rally to end.

## 0. What the probe had to change

Sizes: **S** under an hour, **M** a day, **L** several days, for the change done to the repository's standard (the probe's version is always smaller). All of it sits on the multi-seat probe's changes (a roster in the drill host, questions asked about an athlete, setter calls for each side), which are counted there and not again here.

| # | Change | Where (unpatched) | In the probe | Size | Why that size |
|---|---|---|---|---|---|
| 1 | A seat can be removed, and a seat's id is never reused. | `src/game/simulation.ts:71,111-113` | `removeSeat`, a counter: 16 lines | **S** | The seat list is already a list and `seatOf` already searches it; removal only has to clear `isUser` and the auto jump set the seat wrote. |
| 2 | A brain can be taken off an athlete. | `src/game/simulation.ts:131-137`, `src/game/brains.ts:28` | `removeBrain`: 3 lines | **S** | One `Map.delete`; the team's own map is change 3. |
| 3 | The team hands an athlete from a player to a brain and back. | `src/ai/team.ts:617,678-686` | `handToBrain`, `handToPlayer`, `userSlot` recounted: 24 lines | **S** | `add(slot, a, false)` already builds a whole `TeamPlayer` for a slot; the coordinator asks `a.isUser` afresh every step (`team.ts:1426`), so the new brain is given jobs on the next one. |
| 4 | The drill is told the cast changed. | `miniRally.ts:75-143` (worked out once in `setup`) | `reseat()`: 22 lines | **S to M** | Mechanical once the multi-seat "setter calls for each side" refactor exists; without it this is the drill's most tangled state. |
| 5 | The drill answers "is the ball dead". | `miniRally.ts:44,218,521-567` | `deadBall`, `pointPhase`: 8 lines | **S** | The phase is already there; it is private. |
| 6 | A new brain is told of a serve it is in the middle of. | `miniRally.ts:523-538`, `src/ai/server.ts:37-48,89-103` | `takeOverServe`: 32 lines | **S** | The drill tells its server once; this tells it again, and starts the server's brain at its `toss` phase when the toss is up. |
| 7 | A new brain sets a ball that is already in the hands. | `src/ai/setter.ts:96,124-127`, `src/game/contact.ts:1163-1173` | `SetterBrain.pushNow`, and hands that are up are taken down: 15 lines | **S** | The brain's own set (`doSet`) works on a ball at the hands; only its trigger does not fire for a ball that is already there. |
| 8 | A new brain finishes an attack that is already in the air. | `src/ai/hitter.ts:23,178,280-322`, `src/ai/team.ts:279` | `HitterBrain.adopt`: 15 lines, 6 in `handToBrain` | **S** crude, **M** proper | The crude version starts the brain at its `air` phase with no plan. It hits 22 of 110 where the player hit 38 of 131 and misses ten times as often: a brain timing a jump it did not start needs more than this. |
| 9 | A player who takes over a brain's athlete lets go of what the brain held. | `src/game/athlete.ts:518-523` (an action starts `held`), `src/game/userActions.ts:56-70` (only a release of the player's button ends it) | 12 lines in the room | **S** | A rule of the hand-over, not of the simulation. |
| 10 | The room: who plays each slot, the join queue, tokens and the grace period, and the checks. | none (new) | `tests/probe/room.ts`, 580 lines | **M** | It is the room server's cast management without the sockets, and the harness a soak test needs. |

Not changed, and worked round: the drill host's `me`. The probe's "server" build puts a bystander off the court in seat 0 (as the multi-seat probe did for a game with no humans), so that no player is the one the drill was built round. Done properly that is the multi-seat probe's steps 1, 2 and 8, the last of which is **L**.

## 1. A brain takes over a seated athlete

`tests/probe/takeover.test.ts`. Eight humans (the servers or the setters where the moment needs them, the rest drawn from the seed) and four brains, 240 s a run. The run waits for a seated athlete to be in the middle of the moment, hands it to a brain, watches what becomes of what it was doing, and seats a player on it again at a dead ball 12 s or more later, so one run holds many takeovers. Fourteen moments, five ways of taking over, six seeds: 420 runs, 28 simulated hours, 6,861 takeovers and 2,097 moments only noted (the control: the same moment with the player still there).

The ways:

- **Bare.** `sim.removeSeat(seat)`, `team.handToBrain(athlete)`, `drill.reseat()`, between two steps. Nothing else.
- **Buttons up.** The player's last input is "every button released", the seat plays it for one more frame (two steps), then bare.
- **The brain is told.** Bare, plus changes 6 to 8 of the table above.
- (**Both** was run too. It matches "buttons up" in every row but the serve, where it matches "told", and is left out of the table.)

| The athlete was | The player stays (control) | Bare | Buttons up, then bare | The brain is told |
|---|---|---|---|---|
| between points | 348 | 363 | 374 | 363 |
| the server, told to serve, before the toss | served 115/116, the serve struck 1.9 s later | served 0/58, the next serve struck 11.4 s later | served 0/58, 11.4 s | served 70/71, 1.7 s |
| serving, the toss in the air | served 115/116, 1.0 s | served 12/72 (the swing was already let go), else 9.7 s (longest 10.6 s) | served 15/73, 9.4 s | served 93/93, 1.0 s |
| on the floor, ball live, nothing in hand | 323 · point won 51% | 285 · 49% | 284 · 46% | 285 · 49% |
| platform out for a ball | passed 115/135 · 49% | passed 77/102 · 55% | passed 76/100 · 52% | passed 77/102 · 55% |
| running in to hit | hit 30/166 · 62% | hit 35/135 · 59% | hit 28/130 · 61% | hit 35/135 · 59% |
| off the floor to hit, arm not yet back | hit 47/138, missed 2 · 65% | hit 0/107 · 50% | hit 0/110 · 51% | hit 20/108, missed 26 · 58% |
| in the air, arm back (attack held) | hit 38/131, missed 2 · 65% | hit 0/106 · 47% | hit 24/116, missed 92 · 37% | hit 22/110, missed 20 · 58% |
| swing let go, not yet at the ball | hit 98/102 · 62% | hit 79/81 · 53% | hit 78/81 · 51% | hit 73/75 · 48% |
| off the floor to set, ball not yet caught | set 96/96 · 67% | set 67/68 (the brain's own set) · 35% | set 68/69 · 34% | set 67/68 · 35% |
| hands up for a set, ball not yet caught | set 28/29 · 66% | set 1/27, bumped 8, dropped 18 · 19% | set 20/22, all graded Early · 27% | set 1/27, bumped 8, dropped 18 · 19% |
| the ball in the hands | set 171/171 · 69% | set 1/103, bumped 53, dropped 49 · 47% | set 86/86, 85 graded Early · 35% | set 91/91 (the brain's own set) · 49% |
| off the floor at the net, hands not yet up | block touch 0/84 · 58% | 0/73 · 50% | 0/73 · 50% | 0/73 · 50% |
| blocking, hands up | block touch 22/142 · 33% | 11/127 · 22% | 0/124 · 31% | 11/127 · 22% |

"Point won" is the share of the points being played at that moment that the athlete's side went on to win. Each cell is about a hundred points, so differences under ten points of percentage are noise. "Hit" is a clean spike or tip by that athlete in the next 2 s (3.5 s for a run-in); the control's low rates are the autopilots' own (a middle goes up for every quick and is set few of them).

What the table says, moment by moment:

- **Does the play continue?** Yes, everywhere. No exception and no broken invariant of `tests/invariants.ts` in 420 runs. No lift was called on a ball left in the hands: nothing steps a held set once its seat is gone (`src/game/userActions.ts:147-155` is the seat's), so the ball simply falls from the hands and the point is played on or lost on the floor.
- **Does a jump land?** Always: 2,815 athletes were off the floor when taken over, and all were back on it within 1.4 s, apart from 7 cut off by the end of their run. A jump being loaded takes off by itself at the end of the load (`src/game/athlete.ts:424`).
- **A serve.** Bare, it is never struck unless the swing had already been let go, and nobody is told: the serve clock runs out (`MINI_RALLY.timing.serveMax`, 6 s), the drill sets the point up again and its brain server serves, 9 to 11 s after the takeover. No point is awarded for it. Told, the brain serves (163 of 164).
- **A ball in the hands.** Bare, it is bumped with the platform (53) or dropped (49). The brain's set does not fire for a ball already at the hands: it waits for a ball coming down to them (`src/ai/setter.ts:96`). Told, it is set every time (91 of 91), by the brain's own choice of hitter, and the side wins the point about as often as it loses it (49%, against 69% with the player still there: the hitters were running the player's calls, and go back to their own lanes when the player goes). **Hands up with the ball not yet caught is the one moment no variant handles**: the brain sets 1 of 27 and the side wins 19% of those points.
- **An attack.** A run-in is picked up by the brain as its own (hit 35 of 135, as the player does). Once the feet have left the floor, bare never swings; told, the brain swings at about two thirds of the player's rate and misses far more. A swing already let go resolves by itself.
- **A block or a pass.** The brain plays on with what is there (`src/ai/team.ts:286`, `:366`): no difference from the control that is larger than the noise, except that "buttons up" takes the hands down (0 block touches in 124).
- **"Buttons up" is not a neutral last input.** It makes a held swing go now (missed 92 of 116) and a held set go now (graded Early 85 of 86). If a disconnect is to be modelled as an input at all, it should be "nothing changes", which is what bare is.

**Is every role still filled once?** On every frame of every run the room checked that each of the twelve slots holds the athlete the team has in it, that the athlete has exactly one of a seat or a brain, that the team's brain is the one the simulation steps, that `isUser` agrees, and that the drill's roster, its human setter and its hitters' brains are the cast's (`Room.check`, `tests/probe/room.ts`). No frame failed.

**Does the team treat the athlete as one of its own afterwards?** By what it is given to do, yes. Minutes of play as a brain, in the runs whose takeovers were between points or on the floor (so that no ball in flight is inherited), bare and told together:

| Slot | Played by | Minutes | First balls a minute | Sets made | Attacks | Blocks | Serves | Sets to them | Time on each job |
|---|---|---|---|---|---|---|---|---|---|
| S | a brain from the start | 32 | 0.31 | 3.75 | | | | | base 85%, set 9%, cover 6% |
| S | a brain that took over | 69 | 0.55 | 3.70 | | | | | base 84%, set 9%, cover 7% |
| OH1 | a brain from the start | 80 | 1.67 | | 1.90 | 0.47 | | 1.97 | base 75%, attack 16%, block 4%, receive 3%, cover 2% |
| OH1 | a brain that took over | 46 | 1.81 | | 2.32 | 0.43 | | 2.32 | base 71%, attack 18%, block 5%, receive 4%, cover 2% |
| MB | a brain from the start | 64 | 0.22 | | 0.12 | 1.09 | | 0.12 | base 64%, block 16%, attack 14%, cover 6% |
| MB | a brain that took over | 49 | 0.41 | | 0.53 | 1.05 | | 0.53 | base 58%, attack 18%, block 17%, cover 7% |
| OPP | a brain from the start | 80 | 0.05 | | 0.55 | 0.20 | | 0.57 | base 76%, attack 15%, block 5%, cover 4% |
| OPP | a brain that took over | 47 | 0.08 | | 1.18 | 0.47 | | 1.18 | base 67%, attack 20%, block 8%, cover 5% |
| OH2 | a brain from the start | 32 | 0.25 | | 0.50 | | 2.56 | 0.50 | base 68%, serve 16%, attack 10%, cover 4% |
| OH2 | a brain that took over | 69 | 0.20 | | 0.35 | | 1.92 | 0.35 | base 69%, attack 13%, serve 12%, cover 6% |
| L | a brain from the start | 96 | 1.42 | 0.15 | | | | | base 91%, cover 6%, receive 2%, set 1% |
| L | a brain that took over | 41 | 1.59 | 0.14 | | | | | base 90%, cover 7%, receive 3%, set 1% |

A brain that took over is sent to receive, set, attack, block, cover and serve in the same shares as one that was there from the start, is set by its setter (AI or human: `reseat` puts it among a human setter's options), and serves in its turn. The rates differ between rows by what the casts happened to be (which slots were human in which run), not in kind. The coordinator needed no change for this: it decides who does what from `a.isUser` on every step.

**Problems.** Five in the 420 runs, all the same one, in the "buttons up" runs of one seed (`TAKE_MOMENTS=windup TAKE_KINDS=release TAKE_SEEDS=3`): `home S (a brain) has held a set for 6 s`. The likely cause, read from the code and not confirmed in a trace: a middle's held swing, let go by the takeover, struck the pass on its way to the setter; the AI setter's hands were already up, its job moved on, and nothing takes a brain's hands down when it is no longer sent to set (`src/ai/team.ts:264-276` does that for a platform only). It is a gap in the AI that solo play cannot reach, because a team-mate never plays the pass before the setter.

## 2. A newcomer takes over a brain at a dead ball

### The rule

The Mini Rally has four phases (`miniRally.ts:44`): `prepare` (both teams put on their spots, `:218`; 1.6 s), `serve` (the server has been told to serve, `:523-538`; a toss may be up), `live` (from the serve's contact, `:570-575`) and `dead` (the point is awarded, `:603-624`; the banner shows for 2.6 s). The judge is disarmed in `dead` and `prepare` (`:222`, `:609`) and `ballLive` is false. So:

> **Dead ball: the drill's phase is `dead` or `prepare`.** A join is queued, and applied on the first frame on which that is true, between two steps.

`serve` is left out on purpose although no ball is in play for most of it: the server's routine has begun, and section 3 shows what taking a server over in the middle of it does. Applying a join is `team.handToPlayer(athlete)`, `sim.removeBrain(athlete)`, `sim.addSeat(athlete)`, `drill.reseat()`, and nothing is placed: the athlete is where the brain left it, and the drill's own `prepare` walks every human back to their spot (the multi-seat probe's change), or has already put the brain there.

### What was checked

`tests/probe/join.test.ts`: a room of twelve brains; every slot is joined and left again on its own clock (a leave is made at a dead ball too, so that the run is about joins); 600 s, eight seeds, about 800 joins a row.

| Check | Joins held for `dead` or `prepare`, the drill sets the point up again after a join in `prepare` | The same, without setting up again | Joins held for `dead` only | `dead` only, and the newcomer does not let go of what the brain held |
|---|---|---|---|---|
| Joins (home / away) | 824 (410 / 414) | 806 (399 / 407) | 803 (403 / 400) | 821 (413 / 408) |
| Applied while the ball was live | 0 | 0 | 0 | 0 |
| Applied in `dead` / in `prepare` | 747 / 77 | 733 / 73 | 803 / 0 | 821 / 0 |
| Off the drill's spot when taken (median, furthest) | 2.57 m, 13.93 m | 2.4 m, 9.92 m | 2.8 to 3.1 m, 13.94 m | the same |
| Off the drill's spot when the serve is told to go (furthest) | 0.15 m | **3.03 m** (a server) | 0.15 m | 0.15 m |
| Joined as the next server, and struck that serve | 58 of 60 (2 cut off by the end of the run), 1.86 s after being told | 76 of 76, **9 of them from the brain's spot in the court** | 77 of 78 (1 cut off) | 74 of 75 (1 cut off) |
| The serve clock ran out on a joiner | 0 | 0 | 0 | 0 |
| A held action left on the athlete for 6 s or more | 0 | 0 | 0 | **79** |
| Exceptions, broken invariants, cast checks | none | none | none | none |

Home and away are alike in every row (the first column, per side: 410 and 414 joins; servers 30 and 30; furthest off the spot at the serve 0.15 m both).

**Does a joiner get the ball?** In the first column's 824 joins, by slot, home and away together:

| Slot joined | Joins | Touches while seated | Sets to them (from a human setter) | Attacks off a human's set | Never touched the ball before leaving |
|---|---|---|---|---|---|
| S | 138 | 437 sets, 19 first balls | | | 2 |
| OH1 | 137 | 209 passes, 177 attacks, 104 blocks | 178 (134) | 133 | 7 |
| MB | 135 | 172 blocks, 30 passes, 9 attacks | 9 (0) | 0 | 25 |
| OPP | 138 | 143 attacks, 7 passes | 147 (120) | 116 | 37 |
| OH2 | 134 | 260 serves, 75 attacks, 13 passes | 89 (74) | 72 | 8 |
| L | 142 | 187 digs, 32 passes, 10 sets | | | 33 |

A human who joins as setter sets, and sets human hitters who joined at other times (328 sets from a human setter to a human hitter, 321 of them attacked). That works because `reseat` builds the setter's options again from the cast as it is; without it the multi-seat probe measured 0. **A human middle is still not set by a human setter** (0 of 9): the multi-seat probe's crude option for a human hitter offers a middle only a quick they are already up for. That is that probe's change 7, not this one's.

### Why not in `prepare` without more, and why let go

- **A join in `prepare` finds the point already set up.** The drill picked its server and put every human on their spot at the start of `prepare`; the brain it put on a spot is not where the drill puts a human who serves (behind the end line: the multi-seat probe's change). A newcomer who takes the server then serves from the brain's formation spot, up to 3.03 m from the serving spot, inside the court (9 of 9 such joins). Two ways out, both tried: hold joins for `dead` only (third column), or have the drill set the point up again when the cast changes in `prepare` (first column: `restartRep`, the N key's path, `miniRally.ts:429-431`). The second restarts the 1.6 s wait, so a stream of joins could hold the serve off; 77 of the 824 joins did it here.
- **What the brain was holding.** A brain's block and platform are actions that start `held` (`src/game/athlete.ts:523`) and that the brain itself lets go of. Only the release of the player's own button ends a held action for a seat (`src/game/userActions.ts:56-70`), and the newcomer never pressed it. Without a rule, 79 of 821 newcomers stood with a block or a platform up until their next action replaced it. The rule in the probe: at the hand-over a held block, pass or set is released and a drawn-back arm is put down.

### Joining in the middle of a rally, on purpose

`tests/probe/seatAtOnce.test.ts`: twelve brains; the run waits for a brain to be in the middle of the moment and seats a player on its athlete that frame. Six seeds of 240 s a cell; the seat goes back to a brain at a dead ball 10 s later. "Lets go" is the rule above.

| The brain was | The brain plays on (control) | A player is seated, and lets go | A player is seated, and does not |
|---|---|---|---|
| between points | 345 | 379, no problem | 379, **10 held actions stuck** |
| walking to serve, before the toss | served 93/94, 3.8 s later | served 81/82, 1.9 s later | the same |
| serving, the toss in the air | served 93/94 | **served 0/75**; the next serve 6.8 s later | the same |
| on the floor, ball live | 314 · point won 49% | 281 · 49% | the same |
| running in to hit | hit 93/168 · 57% | hit 90/152 · 53% | the same |
| in the air (or loading) to hit | hit 79/169 · 57% | **hit 0/128, missed 3 · 33%** | the same |
| going for the second ball | set 155/169 · 55% | set 90/95 · 61% | set 86/92, 2 lifts or misses · 56% |
| going for a first ball | played 177/264 · 49% | played 130/201 · **35%** | the same |
| blocking, hands up | block touch 33/173 · 44% | **1/144 · 35%** | 65/148 · 41%, **53 held blocks stuck** |

Nothing throws and no invariant breaks at any of them. What goes wrong is the play: the brain's toss comes down unhit and the point is set up again; a hitter in the air never swings, and the side loses two points in three; a block either loses its hands (let go) or keeps them up for ever (not let go); a first ball is played as often but the point is lost more. And these are autopilots, which know from their first frame where the ball is and whose it is. A person seated in the middle of a rally would need a second or two to find their athlete at all. The safe moments are the ones in which the brain has nothing begun: on the floor, running in, going for a set.

## 3. A player drops and comes back

`tests/probe/reconnect.test.ts`: nine players; each drops at a moment of their own (any moment: the takeover is the "told" one of section 1) and comes back, three times in four inside a grace period of 15 s of play, else after it. When someone is going to be late a newcomer is queued for their slot. Six seeds of 600 s a row.

| | Back "at once" | Back "at the next dead ball" | At the next dead ball, the grace clock running on while they wait |
|---|---|---|---|
| Drops | 415 | 361 | 249 |
| Back inside the grace period | 303 | 269 | 182 |
| ...seated on their own athlete | 303 | 269 | **147** (35 lost the slot while waiting) |
| ...on another athlete | 0 | 0 | 0 |
| Wait from the return to the seat | 0 | mean 3.25 s, longest 26.4 s | mean 2.03 s, longest 11.3 s |
| Seated with the ball live | 137 (their side won 62 of those points, lost 75) | 0 | 0 |
| Back after the grace period | 106: all refused; 39 found their slot already someone else's; 81 were seated as newcomers by the end | 83: all refused; 23; 65 | 65: all refused; 10; 58 |
| Problems | 1 | 0 | 0 |

- **The same athlete, always.** A slot is kept for the token that left it until the grace period ends; a return inside it was never given another athlete, and a newcomer was never given a kept slot.
- **After the grace period the slot is anyone's.** The return is refused, and the player is a newcomer: they get the slot back only if nobody took it.
- **At once or at the dead ball.** What the brain was doing when a player came back at once: between points 157, on the floor 122, running in 5, in the air to attack 5, going for a set 5, serving 6, receiving 2, blocking 1. By the table of section 2 the first three and the set are safe and the others cost the point or the serve. So "at once" was safe on all but 10 of these 303 returns (the brain was in the air to attack, had a toss up, was receiving or was blocking) and costs the point or the serve on those; "at the next dead ball" is safe always and costs a mean wait of 3 s and at worst one long rally. A rule between the two is possible (at once unless the brain is off the floor, serving, receiving or blocking), and the room has what it needs to ask (`Room.brainMoment`).
- **The grace clock has to stop when the player is back.** Otherwise a rally longer than what is left of the grace period costs a returning player their slot: 35 of 182.
- **The one problem**: `RECO_SEEDS=6 RECO_WHEN=now`, at t = 417.77 s, `home S (a seat) has held a set for 6 s`: a setter seated at once kept their hands up for a ball that did not come. It was not looked into.
- **The grace period here is in seconds of play.** A real room would more likely count wall time. They are the same thing while nothing pauses the match.

## 4. The creator leaves

Two builds of the room were used throughout:

- **"creator"**: the drill and the host are built as the app builds them today, round one human at home in seat 0 (`host.me`, the drill's `position`), and everyone else joins afterwards.
- **"server"**: nobody is in seat 0 (a bystander athlete off the court holds it), all twelve slots start as brains, and the first player joins like any other.

### Seat 0 taken over at every moment

The matrix of section 1 again, with the creator as the only athlete ever taken over (`TAKE_CREATOR=1`), bare and told, six seeds a cell: 751 takeovers of seat 0 in 28 cells. No exception, no broken invariant, no cast check failed, and the outcomes follow section 1's: served 0 of 34 bare and 35 of 36 told before the toss, 4 of 37 and 42 of 42 with the toss up; a ball in the hands set 1 of 49 bare and 53 of 53 told; an attack in the air hit 0 of 15 bare and 9 of 13 told. One problem in the 168 runs: `TAKE_CREATOR=1 TAKE_KINDS=fixed TAKE_MOMENTS=air-block TAKE_SEEDS=2`, at t = 219.00 s, `home OH2 (a brain) has held a windup for 6 s`: an arm drawn back that the "told" takeover neither swung nor put down. It was not looked into; putting a wind-up down when the brain does not adopt it is the likely rule.

### Four scenarios (`tests/probe/creator.test.ts`)

| Scenario | What the code does today |
|---|---|
| 1. The creator is the home setter and leaves at 30 s. | `Simulation.me` becomes the athlete of the away setter (the next seat in the list). The drill still has `userSetter` and `userSetsKeys` true, read off the position it was built with. A newcomer who takes the home setter presses 3 (the opposite): the drill's pick for them is `none`. The away human setter presses 3: `OPP`. The match plays on: 12 points in 150 s, no problem. |
| 2. The same in the "server" build. | The newcomer's 3 gives `OPP`. 11 points in 150 s, no problem. |
| 3. The creator is the only human at home (OH1) and leaves at 60 s; two humans away play on. | 14 more points by 240 s (7:11); the away humans go on being given the ball. The score line still reads `YOU 7 : 11 THEM · your serve · call 1: High ball`: home is "you" whoever is left. |
| 4. Three humans, all leave at 60 s. | **The match goes on with twelve brains**: 13 more points by 240 s (9:9), no problem. There is no seat left, and `Simulation.me` throws (`Cannot read properties of undefined`). Nothing ends, pauses or waits: the Mini Rally has no end. |

Whether a room with no humans pauses, plays on or ends is the owner's choice. What the code does today is play on for ever, and the thin server of section 6 adds the one thing a server must have either way: a room with no sockets is closed after an idle timeout.

### What still treats the first seat, or "the user", as special

Read at `d2b35e2`, unpatched. "Needs" is what lets the match carry on with whoever is left. Most rows are the multi-seat probe's rows seen from the other end: there the question was a second human, here it is the first one going away.

| Where | What it reads | What happens when that player leaves | What it needs |
|---|---|---|---|
| `src/game/simulation.ts:123-129` | `me` is `seats[0].athlete`. | With seat 0 removed, `me` is the athlete of whoever was seated second (scenario 1 below), and with no seats it throws (scenario 4). The app reads it everywhere (`src/app/game.ts:401-402`). | Nothing in the simulation should offer `me`. "This machine's player" is the app's to know; a server has none. |
| `src/game/simulation.ts:111-113` | A seat's id is its index when it was added. | After a removal the next seat added gets an id someone else has. | An id that is never reused (probe: a counter, 3 lines). |
| `src/game/modes/mode.ts:77` (`DrillHost.me`), read 21 times in `miniRally.ts` | The one user. | In the probe's host `me` is a closure on the first seat's athlete, so the drill goes on reading an athlete a brain now plays as "you". Nothing throws. | A roster, and every question asked about an athlete (multi-seat steps 1 and 2). In the probe: a host whose `me` is a bystander off the court, so that no player is the special one. |
| `miniRally.ts:86` | `home.playsOn = !userSetter`, once in `setup`. | A creator who was the home setter leaves: the brain that takes the home setter over never calls a play, for the rest of the match. | Worked out again when the cast changes (probe: `reseat`). The coordinator already calls no play for a human setter (`team.ts:761`), so it can simply be on. |
| `miniRally.ts:246-253` | `userSetter` and `userSetsKeys` are `position === 'S'` or `'L'`: the position the drill was built with. | Still true with no human setter at home (scenario 1). The drill goes on reading seat 0's keys for the home setter's picks every frame (`:275-279`), and writes the call sheet for them (`:297`). | "The athlete in slot S, if a seat plays it" (the multi-seat probe's `SetSide.setter`), worked out again on a cast change. |
| `miniRally.ts:273-309`, `mode.ts:133` | The drill's keys are seat 0's (`g.keyPressed`). | A newcomer who takes the home setter after the creator left presses 3 and the drill's pick for them stays `none`: their athlete is still `g.me`, so the drill reads seat 0's keys, which nobody presses. The away human setter's 3 gives `OPP` (scenario 1). | `keyPressedBy(a)` for every setter, with no exception for `g.me`. |
| `miniRally.ts:108-127` | The home hitters' brains a human setter sets, and `canAsk`, `onAsk`, `canHold` bound to `g.me`, built once in `setup`. | A brain that takes over a hitter is not in the map: a human setter of that side cannot set it (the multi-seat probe's leave experiment: 0 attacks in 200 s). A human setter who leaves, leaves the hitters lined up for calls nobody makes. | `reseat`: the map built again; the hitters' brains back on their own lanes (`TeamPlayer.baseRun`, `team.ts:221`) when the human setter goes. |
| `miniRally.ts:131,144-152,309`; `team.ts:617-631,736-741` | The route call (keys 1 to 5) is seat 0's, stored on the home team as `userPlay`, and applied to "the user", who is `userSlot`: one field. | The creator's last call stays on the team after they leave, and is applied to whichever human `userSlot` names next. | A route for each human hitter, dropped when they leave. |
| `team.ts:617,678-686` | `userSlot` is set by `add` and never cleared. | With the last human of a side gone it still names their slot; `serve()` (`:2063-2064`) and the set bias (`:620`) read it. | The set of human slots, kept by whatever hands an athlete over (probe: recounted on each hand-over). |
| `miniRally.ts:523` | The serve waits while `g.wheelOpen`: the host's play wheel. | A host that drops with the wheel open would hold every serve (the app's flag, `src/app/game.ts:176,1104`; not reachable in the probe's host, where it is `false`). | No wheel in a shared match, or a wheel that cannot hold the serve (ADR 0011 already leans that way). |
| `miniRally.ts:429-431`, `src/app/game.ts:1021` | N restarts the point: the host's key. | Nobody can, once the host has gone. Fine: but the same call is what the probe uses to set a point up again. | A room rule for who may restart, if anyone. |
| `miniRally.ts:239,476,611`, `:299` | `g.settings.keepSetPick` and `g.settings.hitterSpots`: the host's settings. | The setting of a player who has left goes on deciding every setter's pick. | Per seat (`keepSetPick`), and this machine's (`hitterSpots`): section 7. |
| `src/app/game.ts:270-272,283` | The simulation's hooks answer one value, the host's, whoever asks. | As above: the room plays with the settings of someone who is not there. | Each seat's own answer, stored with the seat on the server. |
| `miniRally.ts:93-94` (`autoUser`) | "A brain plays the user's athlete" exists today, at `setup` only, for the start screen's demo. | It is the same idea as a takeover, with no way to turn it on or off during play. | `handToBrain` and `handToPlayer` make it a thing that can happen at any step; `autoUser` becomes one use of them. |
| `miniRally.ts:130,263-271,486-490,594-599,612-622` | The title, the score line, "Your ball!", "YOUR KILL", "POINT YOU", the streak, the crowd: home is "YOU". | With the creator gone and only away players left the score line still reads `YOU 7 : 11 THEM · your serve · call 1: High ball` (scenario 3). `score` and the streak are home's. | The drill reports facts, each machine words them (multi-seat step 8). Nothing in the play depends on it. |
| `miniRally.ts:507-517` | The jump-serve call is for `USER_SLOT[position]`, off `home.jumpServe`. | Display only. | As above. |
| `miniRally.ts:518-519` | The ball marker's colour is written into the simulation's ball for seat 0. | Display state in the simulation, for a player who is not there. | This machine's display. |
| `miniRally.ts:443-447` | "Their server" is an away brain. | A human away server, or a brain that took one over mid-serve, is not seen. | The server, whoever plays it. |
| `miniRally.ts:390-391`, `team.ts:2063-2069` | A human never serves; the server is a fixed slot and has a brain. | (Multi-seat probe.) With drop-in the server's player can change between the point being set up and the serve: section 1. | The server is picked when the point is set up and the drill is told when its player changes. |

Nothing in the list stops the match. Two rows change the play for the players who stay (the home AI setter that never calls a play, the newcomer setter whose keys are not read), one leaves `Simulation.me` pointing at the wrong athlete or throwing, and the rest are words and display.

## 5. A long soak

`tests/probe/soak.test.ts`. One match is 1,320 s of play (22 simulated minutes, 158,400 steps). Fourteen players, each on their own clock: they ask for a place (a side, a side and a slot, or anywhere), play for 6 to 70 s, drop at whatever moment that is, and come back with their token at once or at the next dead ball (half and half), inside the grace period of 15 s, after it, or not for a while. How many are wanted on court is drawn again from 1 to 12 every two minutes. Takeovers are the "told" ones of section 1; joins are held for a dead ball and the drill sets the point up again after one in `prepare`; a newcomer lets go of what the brain held; a returning player's slot is kept while they wait. Every seat is driven by the multi-seat probe's autopilots.

Checked every step: the simulation's invariants (`tests/invariants.ts`) and the multi-seat probe's four cast checks. Checked every frame (`Room.check`): every slot's athlete has exactly one of a seat or a brain, and the room, the simulation, the team and the drill agree who that is; a seat has hands on it; the score moves only by one, only as a live ball goes dead; no action is held for 6 s; a point is awarded at least every 150 s. Counted but not held as a failure: an athlete who stands on one spot for 90 s.

| Build | Seeds | Matches | Rallies | Takeovers | Joins | Returns | Seated with the ball live (returns "at once") | Humans on court | Failures |
|---|---|---|---|---|---|---|---|---|---|
| server (nobody in seat 0) | 1 to 8 | 8 | 805 | 1,716 | 804 | 949 | 199 | 0 to 12 | 0 |
| creator (the drill built round seat 0) | 1 to 8 | 8 | 790 | 1,555 | 698 | 897 | 198 | 0 to 12 | 0 |
| **all** | | **16** (352 simulated minutes, 2.5 million steps) | **1,595** | **3,271** | **1,502** | **1,846** | **397** | | **0** |

6,619 events applied (11,950 logged with the queued and the refused: 1,563 joins queued, 59 refused for want of an open slot, 943 returns queued, 1,367 returns refused after the grace period, 1,399 grace periods run out). The takeovers fell where a drop at a random time falls: between points 1,957, on the floor 1,104, blocking 57, arm back 49, running in 46, off the floor to hit 13, toss up 11, about to serve 10, off the floor at the net 8, off the floor to set 6, passing 5, ball in the hands 5. 261 held actions were let go of by a newcomer and the drill set a point up again 494 times. No athlete stood still for 90 s. Seeds 7 and 8 of each build were played twice: the same match four times out of four (the score, the number of touches and of events, and the ball's last position).

**Failures: none in the sixteen matches as delivered. One was found on the way and fixed**, and is worth keeping. In the first pass, `SOAK_BUILD=server SOAK_SEEDS=4` gave, at t = 488.85 s (tick 58,662): `home OH2 (a seat) has held a windup for 6 s`. The server's player dropped with the toss up and the arm already drawn back (t = 483.20). The "told" takeover started the server's brain at its `toss` phase, but that brain swings from a toss action, not from a wind-up (`src/ai/server.ts:101`), so it stood there; four seconds later the player came back at once and inherited an arm they had never drawn back. Two lines: the takeover puts the arm down and marks the toss again, and a returning player puts down a wind-up they find. The same cause was behind 5 unserved tosses of 42 in the first pass of section 1's "toss, told" cell, which is 93 of 93 now. (The first pass also still counted "has not moved for 60 s" as a failure; it fired on back-row players of a side that was serving point after point, and was made a count.)

## 6. A thin real layer

`build.mjs` bundles the patched simulation and `tests/probe/room.ts` with esbuild into one module outside the repository; `server.mjs` is a Node WebSocket server (the `ws` package, installed outside the repository) round one `Room`; `run.mjs` starts it and three scripted clients on this machine and runs in real time (120 steps a second, 65 s). A socket is a player. Its hands are the autopilots, run in the server: a client sends `hello` and nothing else, and nothing of the play is sent back. What arrives from the sockets is applied between frames, never inside a step.

The timeline of the run (seed 5, grace 8 s, idle timeout 4 s; `tick` is the simulation step):

```text
[tick      0 · play   0.00 s · wall +  0.03 s] ROOM OPENED: twelve brains, seed 5, grace 8 s, idle timeout 4000 ms
[tick      0 · play   0.00 s · wall +  0.03 s] A (the creator) connected and asks for home S: held until the next dead ball (the point is at "prepare")
[tick      2 · play   0.02 s · wall +  0.07 s] SEATED (tick 0): A (the creator) plays home S (athlete 2), point at "prepare", ball live: false
[tick    484 · play   4.03 s · wall +  4.08 s] B connected and asks for away OH1: held until the next dead ball (the point is at "serve")
[tick    664 · play   5.53 s · wall +  5.58 s] C connected and asks for home OH1: held until the next dead ball (the point is at "live")
[tick   1142 · play   9.52 s · wall +  9.62 s] point: 1:0 (1 players, 11 brains)
[tick   1144 · play   9.53 s · wall +  9.63 s] SEATED (tick 1142): B plays away OH1 (athlete 9), point at "dead", ball live: false
[tick   1144 · play   9.53 s · wall +  9.63 s] SEATED (tick 1142): C plays home OH1 (athlete 3), point at "dead", ball live: false
[tick   2112 · play  17.60 s · wall + 17.72 s] B's socket closed (seen at tick 2112): their seat on away OH1 is gone, a brain steps the athlete from tick 2113
[tick   2114 · play  17.62 s · wall + 17.72 s] TAKEOVER (tick 2112): a brain plays away OH1 (was B's, in the middle of "floor", point at "live")
[tick   2416 · play  20.13 s · wall + 20.25 s] B (back) is back with their token: their athlete is theirs again at the next dead ball
[tick   2558 · play  21.32 s · wall + 21.42 s] point: 2:0 (2 players, 10 brains)
[tick   2560 · play  21.33 s · wall + 21.43 s] RESEATED (tick 2558): B plays away OH1 (athlete 9), point at "dead", ball live: false
[tick   3510 · play  29.25 s · wall + 29.37 s] A (the creator)'s socket closed (seen at tick 3510): their seat on home S is gone, a brain steps the athlete from tick 3511
[tick   3512 · play  29.27 s · wall + 29.37 s] TAKEOVER (tick 3510): a brain plays home S (was A (the creator)'s, in the middle of "floor", point at "live")
[tick   3894 · play  32.45 s · wall + 32.55 s] point: 2:1 (2 players, 10 brains)
[tick   4474 · play  37.28 s · wall + 37.39 s] GRACE OVER (tick 4472): home S is no longer kept for A (the creator)
[tick   5326 · play  44.38 s · wall + 44.48 s] point: 2:2 (2 players, 10 brains)
[tick   6406 · play  53.38 s · wall + 53.50 s] A (back, late) is back with their token, after the grace period: refused, they join as a newcomer
[tick   6406 · play  53.38 s · wall + 53.50 s] A (back, late) connected and asks for home S: held until the next dead ball (the point is at "live")
[tick   7052 · play  58.77 s · wall + 58.87 s] point: 2:3 (2 players, 10 brains)
[tick   7054 · play  58.78 s · wall + 58.88 s] SEATED (tick 7052): A (back, late) plays home S (athlete 2), point at "dead", ball live: false
[tick   7294 · play  60.78 s · wall + 60.90 s] C's socket closed (seen at tick 7294): their seat on home OH1 is gone, a brain steps the athlete from tick 7295
[tick   7294 · play  60.78 s · wall + 60.90 s] B (back)'s socket closed (seen at tick 7294): their seat on away OH1 is gone, a brain steps the athlete from tick 7295
[tick   7294 · play  60.78 s · wall + 60.90 s] A (back, late)'s socket closed (seen at tick 7294): their seat on home S is gone, a brain steps the athlete from tick 7295
[tick   7294 · play  60.78 s · wall + 60.90 s] no sockets: the room closes in 4000 ms unless one connects (the match goes on with twelve brains meanwhile)
[tick   7774 · play  64.78 s · wall + 64.90 s] ROOM CLOSED (idle, no sockets): 5 points played, 2:3, problems 0
```

| Shown end to end | Result |
|---|---|
| A socket closes and the athlete is the AI's within a tick | The close is applied at the next frame and the brain steps the athlete on the next tick: 1 tick after the close was seen, five times of five. In wall time that is at most one frame, 17 ms. |
| A new socket is seated at the next dead ball | B asked at tick 484 (the point at `serve`), C at 664 (`live`); both were seated at tick 1142, the tick the point was awarded. |
| The first client to connect leaves and the room and the match carry on | A left at tick 3510 in a live rally; two more points were played with B and C before anything else happened, then three more. |
| A client returns with its token inside the grace period and gets its athlete back | B dropped at tick 2112, returned at 2416 (2.5 s later), and was reseated on athlete 9, the same one, at the dead ball of tick 2558. |
| A token that returns after the grace period | A returned 24 s after dropping: refused, queued as a newcomer, seated at the next dead ball (on the same slot, which nobody had taken). |
| A room with no sockets is closed after the idle timeout | Closed 4,015 ms after the last socket closed. The match played on with twelve brains meanwhile. |
| Nothing broke | 7,774 ticks, 17 room events, no problem. |

## 7. What a client needs to be told

### Messages

A starting point for a protocol, from what the thin layer sent (`server.mjs`) and what it visibly lacked. "Built" means the probe's server sends or reads it. Every server message carries `tick`, the simulation step it is true from.

| Message | Direction | Fields | Built | Notes |
|---|---|---|---|---|
| `hello` | client to server | `name?`, `token?` (a return), `want?: { side, slot }`, `when?: 'now' \| 'deadBall'` (a return), and, not built, the seat's settings (below) | yes, without settings | The first `hello` opens the room. A known token inside the grace period is a return; any other is a newcomer. |
| `welcome` | to that client | `tick`, `token` (private: sent to its owner only, never in a roster), `resumed`, `grace` (s), `roster`, `score`; not built: the room's settings, the point's phase, a snapshot | yes | `resumed: false` with a token sent means "too late, you are a newcomer". |
| `queued` | to that client | `tick`, `reason: 'dead-ball' \| 'room-full'`, and the `phase` now, so the client can say how long | no (the probe leaves the client to infer it from `welcome` with no `seated`) | A full room is `refused` in the probe; a real one would offer watching. |
| `seated` | to that client | `tick`, `side`, `slot`, `athlete` (the id), `phase`; not built: `serves` (they are the next server), their seat's settings as the server holds them, the setter's calls or the route as they stand for that slot | yes | Sent on the tick the seat exists. The client turns its camera to the athlete's facing (`SeatHost.placed` is the app's hook for it, `src/game/seat.ts:28`). |
| `reseated` | to that client | as `seated` | yes | Same athlete id as before, by construction. |
| `takeover` | to everyone | `tick`, `side`, `slot`, `moment` (what the athlete was in the middle of), `heldForReturn` (s) | yes | A client draws the athlete as an AI's from this tick. If the brain is given something to finish (section 1), that is a second field: `finishes: 'serve' \| 'set' \| 'swing' \| null`. |
| `roster` | to everyone | `tick`, `roster: [{ side, slot, athlete, by: 'player' \| 'ai', heldForReturn }]`; not built: a display name | yes | Sent whole on every change: twelve rows. It is the one message a late joiner needs to draw who is who. |
| `phase` | to everyone | `tick`, `phase: 'prepare' \| 'serve' \| 'live' \| 'dead'`, `serving` (side) | yes | The dead ball is a fact of the drill (`miniRally.ts:44`), not something a client can see in the ball. |
| `point` | to everyone | `tick`, `home`, `away`; not built: `winner`, `reason` as a code, `by` (athlete id) | yes | The reason is a word in home's voice today (`miniRally.ts:588-599`): it has to be a code before it can be sent. |
| `refused` | to that client | `tick`, `reason` | yes | |
| `goodbye` | client to server | none | no | A leave on purpose could free the slot at once, with no grace period. A closed socket cannot say which it was. |
| `closing` | to everyone | `reason` | no | The probe just closes the sockets' server. |
| `input` | client to server | the seat's intent for a tick (`src/game/intent.ts`) | no | Not this probe's subject: the autopilots ran in the server. |

Three things a join needs that no message above carries, and the probe did not have to solve because it sent no play: the state of the court at the tick of `seated` (a snapshot: where twelve athletes and the ball are), the tick itself as a clock to run from, and what the seat's side has called (a human setter's picks, a hitter's route). A reconnect needs the same snapshot: the client that comes back has nothing.

### Which settings a late joiner needs from the room

The multi-seat probe's table (`../multi-seat/RESULTS.md`, section 4) stands. What drop-in and drop-out change in it:

| Setting | In the multi-seat table | What a cast that changes adds |
|---|---|---|
| `womenNet`, the roof (`venue`) | One for the room. | Sent in `welcome`. A joiner cannot play at all without them: the net's height is the simulation's (`env.netTop`). |
| `setLevel`, set by feel (`setRing`) | A decision: each setter's own, or the room's. Both hooks take no athlete (`simulation.ts:25,45`). | The decision cannot wait: as the code stands the value is the host's (`src/app/game.ts:272,283`), and a room has no host once the creator can leave. Room-wide is the only reading that needs no change to the contact system. |
| `aimAssist`, `setAimAssist`, `autoJumpSet` | Per seat is possible: the hooks take the athlete. | They have to travel in `hello` and be stored with the seat on the server, and be kept with the token for the grace period. When a brain takes over, the athlete plays with `ASSIST.ai` by itself: the simulation asks `isUser` (`simulation.ts:94-95`), and `removeSeat` clears it. Auto jump set goes with the seat too (the probe clears `jumpSets`, which only the seat writes: `seat.ts:149`). |
| `keepSetPick` | Per seat: it belongs with each setter's calls. | Today the drill reads it from the host's settings (`miniRally.ts:239,476,611`): with the host gone it is the setting of nobody. Per seat, sent in `hello`. |
| `hand`, `bodies` | Per seat already: they are the athlete's. | They are fixed when the athlete is built (`src/app/game.ts:345`), and a late joiner takes an athlete that already exists, with the AI's stock body and a right hand. Either the athlete is rebuilt at the dead ball (its height, reach and jump change under the team's feet and under every plan a brain has made for it), or a late joiner plays the body that is there. **Decision.** The probe did the second. |
| `Seat.serveKind` | Per seat already; nothing in the rally sets it. | A joiner who is the next server serves a standing float: the seat's default (`seat.ts:61`), and no message or key of the rally changes it. |
| `slowmoAssist`, `setSlowmo`, `replays` | Solo only (ADR 0011). | Unchanged. A room with a join queue has one more reason: nothing may stretch a dead ball for one player. |
| `firstPerson`, the camera, sensitivity, graphics, cues | This machine's, or carried in each intent. | Unchanged. `hitterSpots` is read by the drill for seat 0 (`miniRally.ts:299`): this machine's. |
| The play wheel | Must not hold the serve in a shared match. | It also must not hold it for a player who has dropped with it open (`miniRally.ts:523`). |

So the room's settings, the minimum for a late joiner to play at all, are four: the net height, the roof, the set level and whether sets are by feel. Everything else is the seat's and rides in `hello`, or is the machine's and is never sent.

## 8. What was not tested

- **Real hands.** Every seat was the earlier probe's autopilots at "perfect" quality. An autopilot seated in the middle of a rally plays its first frame as well as its hundredth; a person needs to find their athlete, the ball and their bearings. Section 2's cost of a seat taken "at once" is therefore a floor, not an estimate.
- **Real browsers and the app.** Nothing was drawn. The app's `Game` has one seat, one camera and one HUD (`src/app/game.ts:345`), and what it does when its seat's athlete changes hands was not run: the camera turn on being seated, the HUD for a player who is waiting for a dead ball, the picture of an athlete changing from a player's to an AI's (a player's body is drawn as seen from its own eyes in first person, `src/app/game.ts:1259`).
- **A real network.** The WebSocket run was three clients on the loopback of one machine. No latency, no loss, no half-open socket: a close was always seen at once. A real server learns of a dead connection from a missing heartbeat, seconds late, and until then the seat holds its last input: what the seat does in that window (keep running, stop, let go) was not designed.
- **Inputs over the wire.** Clients sent `hello` and nothing else. Stamped inputs, the snapshot a joiner starts from, and the play itself are the netcode experiments' subjects.
- **A server restart, and more than one room.** The room lives in one process's memory. Tokens, the cast and the score are lost with it.
- **A match.** The Mini Rally has no set that ends, no rotation and no substitutions, so "the next dead ball" was always a few seconds away and a join never had to wait for, or was shut out by, the end of a set. Who serves is a fixed slot.
- **The other six drills.** `reseat` exists for the Mini Rally only.
- **The prediction's clock** (`src/game/ballEntity.ts:154-163`, the multi-seat probe's finding 3). A takeover changes who asks the ball for its path first in a step (a seat's autopilot asked before the step, a brain asks inside it), so a room that is replayed from a log, or mirrored on another machine, would diverge at a takeover until that is fixed. In one process the same seed and the same schedule gave the same match four times out of four (section 5).

## 9. Conclusion

The simulation is ready for a cast that changes: a seat and a brain can be swapped on an athlete between any two steps, in either direction, and the team coordinator, the contact system and the judge need no change for it, because they already ask `isUser` of each athlete on every step. What has to be built is small and is mostly rules: when a swap may happen, what the newcomer to an athlete (a brain or a player) does with what it finds in the athlete's hands, and who the drill thinks it is talking to.

### The changes, in order

After the multi-seat probe's steps 1 to 5 (a roster in the drill host, questions asked about an athlete, setter calls for each side, `TeamAI` without `userSlot`, a test game with several seats), which this probe stands on:

| # | Change | Size | Solo play |
|---|---|---|---|
| 1 | **The cast can change in the simulation**: `removeSeat`, seat ids that are never reused, `removeBrain`, and `TeamAI` handing an athlete between a player and a brain. | **S** | A refactor: nothing calls it in solo play. Held by `npm run trace:compare`. |
| 2 | **The drill is told**: `reseat()` works out again what `setup` worked out once (the roster, each side's human setter, the hitters' brains a human setter sets), and the brains of a side whose human setter left go back to their own lanes. | **S to M** | A refactor. |
| 3 | **A host with nobody in seat 0**: the drill built with no `me`, every player joining the same way. This is what makes "the creator leaves" nothing at all. | **M** for the rally's rules (it is the multi-seat probe's steps 1 and 2 finished); **L** with the words (its step 8) | A refactor, the largest one. |
| 4 | **A test game whose cast changes**, with the room's checks, and a soak run in the trace. It should come before 5 to 8, so each of them is held by a check. | **M** | Tests only. |
| 5 | **The takeover rule**: between steps; bare for everything a brain plays on by itself (the floor, a run-in, a pass, a block, a swing already let go); told for a serve and a ball in the hands; a drawn-back arm put down or finished. | **S** each | New behaviour, in a shared match only. **Ask first**: it is an AI decision. |
| 6 | **The dead-ball join**: the drill says when the ball is dead; the room queues; the newcomer lets go of what the brain held; a join after the point is set up sets it up again, or waits. | **S** | New behaviour, in a shared match only. |
| 7 | **The return**: a private token, a grace period, the slot kept while a returning player waits for the dead ball. Room bookkeeping, outside the simulation. | **S to M** | None. |
| 8 | **Everyone has left**: whatever the owner decides (below), and an idle timeout on the room. | **S** | None. |
| 9 | **The room server**: sockets to these calls, and the messages of section 7. The thin layer here is its skeleton and nothing more. | with the netcode work | None. |

Steps 1, 2 and 4 are a few days and give "AI takes over on a disconnect" and "a late joiner takes an AI athlete at the next dead ball" in a headless game. Step 3 is what gives "the creator leaves and the match goes on" for the players who stay, as opposed to "nothing crashes", which is already true.

### Only the owner can decide

1. **What a brain does with what a player leaves in mid-air.** Finish it as well as it can (a serve and a set work; a swing is poor), or let it go and play on. Measured both ways in section 1. A brain that finishes a human's swing or set is the AI playing a ball the human started.
2. **Hands up for a set that has not arrived** is lost in every variant tried (the side wins 19% of those points). Leave it, or make the setter's brain able to set from a standing start a few tenths of a second out.
3. **A serve whose server drops.** The brain serves at once (1.7 s), or the serve clock runs out and the point is set up again (11.4 s). Either way no point is awarded today.
4. **Does a point in which a player dropped count?** Today it does, and a side that loses its setter with the ball in the air wins that point about half as often.
5. **A return: at once, at the next dead ball, or at once when the brain has nothing begun.** Section 3 has the cost of each. And the grace period: how long, and in seconds of play or of the wall clock.
6. **Which athlete a newcomer gets.** The probe gave what was asked for if it was open, else any open slot on that side, else any. A choice of side and slot, a balance rule, a full room that becomes a queue or a stand: all open.
7. **A late joiner's body and hand**: the athlete rebuilt to the player's settings at the dead ball, or the body that is there (section 7).
8. **A join in `prepare`**: allowed, with the point set up again (the 1.6 s wait starts over), or held for the next awarded point.
9. **When every human has left**: pause, play on with twelve brains (what the code does), or end; and how long a room with no sockets lives.
10. **The room's settings**: the net height and the roof are the room's; the set level and set by feel have to be, unless the contact system is changed to ask per athlete.
11. Carried over from the multi-seat probe and met again here: who serves (a slot today), whether a human setter and a human middle can run a quick, and whose side is "home" on each screen.
