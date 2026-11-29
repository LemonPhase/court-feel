# Latency and timing: what online play would do to each touch

Five measurements on the real simulation, headless, in one process. No networking code. They were run on `src/` and `tests/` as they stand at commit `e167ff1` (2026-11-29), Node 22.

The design being weighed: one host runs the simulation. A guest runs its clock ahead of the host's by its one-way latency plus a buffer, flies the ball itself from the last contact it was told of, predicts its own athlete, and stamps each command with its own tick, so the host applies it exactly on that tick. The other way is to judge a guest's command when it arrives.

## Conclusion

### 1. Is judging a command when it arrives acceptable at 50, 100, 150 ms round trip?

No, past about 50 ms, and not for a timed set even there. The hands that earn the best grade on time were delivered late by the round trip (experiment A; delays are game time at full speed):

| Touch | 50 ms round trip | 100 ms | 150 ms | Best grade holds through | Lost outright from |
| --- | --- | --- | --- | --- | --- |
| Pass (serve pace) | Perfect | Good, 0.3 m off | Good | 92 ms | never (Late from 200 ms) |
| Dig of a 25 m/s ball | Perfect | Late, 3.2 m off | Late, off the side of the arms | 67 ms | 167 ms: never touched |
| Set, Easy, hands up early | Perfect | Good | a lift: the point is lost | 58 ms | 133 ms: lift |
| Set, Easy, catch timed | Good | never touched | never touched | 42 ms | 67 ms: never touched |
| Set, Normal | Good | never touched | never touched | 33 ms | 67 ms |
| Set, Hard | Late, 1.4 m long | never touched | never touched | 17 ms | 67 ms |
| Approach and spike | Perfect, 29.9 m/s | Good, 25.9 m/s | Late, into the net | 75 to 83 ms | 167 ms: swung at nothing |
| Block | Perfect, a stuff | Perfect, a stuff | Good, a stuff | 133 ms | never (a soft block from 208 ms) |
| Float serve | Perfect, 17.2 m/s | Good, 15.9 m/s | Late, 14 m/s, 2.8 m shorter | 75 ms | 192 ms: swung at nothing |

- At 50 ms every touch but the set keeps its best grade. A set whose catch is timed drops to Good on Easy and Normal and to Late on Hard, and at 67 ms the ball has fallen through the hands on every level.
- At 100 ms a hard-driven dig is always Late, a set with a timed catch is never touched, and a spike and a serve lose a grade and 8 to 13% of their pace. The pass and Easy's hands-up-early set are one grade down; only the block is untouched.
- At 150 ms the spike goes into the net, the Easy set is a lift, and the dig is nearly gone.
- A serve is the one touch whose own earlier action (the toss) is its ball. If the swing is timed off the toss as shown one way late, it is late by the round trip like a spike. If the whole serve is simply late, nothing changes.
- The set slow-mo would soften this for the set only (a real delay is half as long in game time before the catch and a quarter while the ball loads). That is arithmetic, not a run, and the decision record says a shared session has no slow-mo.

With the guest running ahead and its commands stamped, its own timing is exact at any latency by construction, as long as the command arrives before its tick. Experiment D says what that costs: a buffer of 8 ms on a clean wired link, 17 ms with 1 to 2% loss when each packet repeats the last 2 commands, 25 to 33 ms on Wi-Fi, 67 ms if the Wi-Fi stalls for 20 to 80 ms now and then. Without repeats any loss at all puts more than 1 command in 1000 late whatever the buffer. Sending a packet a frame (60 a second) and not a tick costs 8 to 25 ms more buffer.

### 2. With a guest running ahead, how late are other people's contacts, how often can the host announce them, and how big is the snap?

They are late by the round trip plus the buffer: 67 / 117 / 167 ms at 50 / 100 / 150 ms round trip on a wired link with a 17 ms buffer, 75 to 83 / 125 to 133 / 175 to 183 ms on Wi-Fi, 117 / 167 / 217 ms on Wi-Fi that stalls.

How often the host could tell a guest in time, over the 1608 touches of 197 AI rallies (experiment B), with a 17 ms buffer:

| | 50 ms round trip | 100 ms | 150 ms |
| --- | --- | --- | --- |
| "A contact is coming at tick T" | 89% | 71% | 50% |
| "and this is what it does to the ball" (the dice as they are) | 56% | 43% | 26% |
| The same when the host also flies the ball on from a touch it already knows (a block from the spike's release) | 62% | 50% | 30% |

By kind at 100 ms round trip: a set 100% coming and 85% known, a pass 96% and 17%, a dig 64% and 6%, a serve 64% and 46%, a spike 51% and 50%, a tip 68% and 66%, a block 17% (97% coming and 93% known when chained from the spike's release). The short ones are the swing (released 92 to 142 ms before its contact, the middle half of them 100 to 125 ms), the dig (a quarter of the AI's digs commit 67 ms or less before the ball) and above all the block (a spike reaches the block 25 to 150 ms after it is hit, median 42 ms). A pass, a dig and a standing serve are on the floor and still being steered, so their outcome is not fixed at the commit even when their moment is.

The game has no code today that resolves a touch ahead of time, so today the answer is 0%: every touch is resolved on its tick, with dice thrown at that moment from the one stream every brain shares. The table is what a host could do if a touch could be resolved at its commit. What stands in the way is small for swings (the aim is read at the contact, two dice are thrown at the contact) and real for touches on the floor (the body is still moving).

For a person's touch the notice is the game's own lead: a spike or a serve 92 ms from the release to the contact (plus the guest's buffer, since its command is at the host that much early), a pass 250 ms, a dig 125 ms, a block 33 ms after the attack is hit. A person's set has none: the push happens on the tick the release is heard, and the catch the tick the ball meets the hands.

The snap when a touch is not announced (experiment C: how far the new flight is from where the old one would have put the ball), median / 95th percentile:

| | 67 ms late (50 ms round trip) | 117 ms (100 ms) | 167 ms (150 ms) |
| --- | --- | --- | --- |
| Any touch | 1.2 / 2.2 m | 2.0 / 3.7 m | 2.7 / 5.2 m |
| Spike | 1.9 / 2.3 m | 3.3 / 3.9 m | 4.6 / 5.5 m |
| Dig | 1.7 / 2.1 m | 2.5 / 3.1 m | 3.3 / 4.1 m |
| Serve | 1.2 / 1.6 m | 2.1 / 2.8 m | 3.0 / 3.9 m |
| Pass | 1.2 / 1.4 m | 1.6 / 2.2 m | 1.9 / 3.0 m |
| Set (AI) | 0.8 / 1.1 m | 1.4 / 1.8 m | 2.0 / 2.6 m |
| Block | 1.0 / 2.3 m | 1.6 / 4.0 m | 2.2 / 5.5 m |
| A person's set: the push (read between the table's columns) | about 0.6 m | about 1.1 m | about 1.5 m |

Even 25 ms late, 95% of touches are more than a ball's width off and 46% more than half a metre. A host that announces the outcomes it knows ahead brings the median snap over all touches to 0 / 0.4 / 1.4 m, but the 95th percentile stays at 1.8 / 2.6 / 3.6 m: the digs and passes. After a spike the next touch (the block) has already happened within 100 ms in 39% of cases, so a guest that late is told of two touches at once.

### 3. How intrusive are a shared slow-mo and a shared hit-stop, and is there an obstacle beyond the lateness?

A shared set slow-mo grows quickly with the number of setters, a shared hit-stop hardly at all (experiment E, the same rallies through the real frame clock; share of a rally's real time under full speed, how much longer a rally lasts, and how often the clock slows):

| People | Set slow-mo only (today's default) | Set and spike slow-mo | Hit-stop only, half of people's swings Perfect |
| --- | --- | --- | --- |
| 1, the setter | 13% slowed, 6.5% longer, every 10 s | 14%, 6.7%, every 10 s | none |
| 1, an outside hitter | 0.2% | 6.7%, 1.8%, every 9.5 s | 0.2% stopped, one stop every 35 s |
| 2, setter and outside on one side | 13%, 6.5%, every 10 s | 20%, 8.5%, every 5.2 s | 0.2%, every 36 s |
| 4, setter and outside on both sides | 24%, 12.6%, every 5.6 s | 34%, 16%, every 3.0 s | 0.4%, every 19 s |
| 6, one whole side | 19%, 8.7%, every 6.0 s | 31%, 12.8%, every 2.9 s | 0.7%, every 11 s |
| 12, everyone | 34%, 17%, every 3.4 s | 50%, 24%, every 1.9 s | 1.4%, every 5.5 s |

With two human setters a quarter of every rally is in slow motion for everyone, most of it for a touch that is not theirs. With the spike assist as well and both teams human, half of the rally is. A stop is 50 to 105 ms at a time (78 to 105 ms for a Perfect spike, 50 ms for a stuff) and all of them together stay under 1.5% of the time even with twelve people.

Beyond the lateness of question 2, three obstacles were measured:

- **The clock is not the same on two machines.** `Pace` eases its speed once a frame by the frame's real length and reads its facts once a frame. Given the same set, machines drawing at 30, 50, 60, 75, 120, 144 and 240 frames a second are 0.5 to 2.3 ticks apart afterwards. A shared slow-mo has to be the host's schedule ("this speed from tick S"), or an easing counted in ticks.
- **The start of a slow-mo can mostly be told in time, its end and a hit-stop mostly cannot.** For every machine to start on the same tick the host must know a round trip plus the buffer ahead. The set slow-mo's start is known that early 96 / 95 / 72 / 70% of the time at 25 / 50 / 75 / 100 ms one way; the spike slow-mo's 100 / 89 / 87 / 86% counted from the jump button (73 / 39 / 37 / 36% from the take-off). A hit-stop on a Perfect spike is known from the release, 92 to 142 ms ahead for the AI's swings: in time 100 / 51 / 3 / 1% of the time. A person's swing is 92 ms from the release to the contact: in time at 25 ms one way (67 ms needed), never at 50 ms (117 ms needed). A hit-stop on a stuff block is in time 18% of the time at 25 ms one way and never beyond, unless it is chained from the attack's release (98 / 95 / 34 / 0%). The set slow-mo's deepest part ends on the setter's release, which has no notice at all.
- **A guest that simply follows the host's tick count overruns every stop.** When the host stops at a contact, the guest's picture stops 67 / 117 / 167 / 217 ms of play past it (8 / 14 / 20 / 26 ticks at 25 / 50 / 75 / 100 ms one way), with the spiked ball already 1.9 / 3.3 / 4.7 / 6.0 m from the hand: the frame a hit-stop exists to hold is not the one it holds. Through a set slow-mo the same guest only runs 3 to 9 ticks ahead of its place and falls back (0.10 to 0.30 m on the ball at the catch); it never falls behind, so its commands are not late for it.

Nothing stops the host from working out the assists for any athlete: this experiment read `contact.ideal` and `contact.setPreview` for all twelve athletes every tick. One thing found on the way matters to any shared or replayed session: the reads the frame loop makes of the player's timing cue between steps change the play (see "Found on the way").

## How to rerun

From the repository root, Node 22:

```bash
source ~/.nvm/nvm.sh && nvm use
npx vitest run --config experiments/multiplayer/latency-timing/vitest.config.ts   # all five, about a minute
npx vitest run --config experiments/multiplayer/latency-timing/vitest.config.ts a-arrival   # one of them
node experiments/multiplayer/latency-timing/assemble.mjs                         # RESULTS.md from results-head.md and out/*.md
npx tsc -p experiments/multiplayer/latency-timing && npx eslint experiments/multiplayer/latency-timing && npx prettier --check experiments/multiplayer/latency-timing
```

Each experiment is one file and runs alone: `a-arrival`, `b-notice`, `c-snap`, `d-delivery`, `e-shared-clock` (20 to 40 s each). Each writes a Markdown file of tables and a CSV of the numbers under `out/`. The same seeds give the same numbers. Nothing under `src/` or `tests/` is changed; `npm test` does not run these.

| File | What it is |
| --- | --- |
| `lib/record.ts` | the instrument: wraps methods on the instances of one simulation and reads the rest after each step |
| `lib/drillGame.ts`, `lib/rally.ts`, `lib/rallySet.ts` | a drill with nobody watching (as `tests/headlessGame.ts`, with `autoUser`), and the rallies B, C and E play |
| `lib/hands.ts`, `lib/touchScenes.ts` | scripted hands for a seat, and one scene a touch |
| `lib/notice.ts` | the notice of each touch, from a recording |
| `lib/report.ts`, `assemble.mjs` | tables, percentiles, and RESULTS.md |

## What was used

- **Rallies (B, C, E):** the Mini Rally drill through a copy of `tests/headlessGame.ts` that sets `autoUser`, so the player's athlete is handed to a brain and twelve brains play whole points. Seeds 1 to 10, 300 s each (points and the waits between them): 197 rallies, 1608 touches that changed the ball's flight, 8.1 a rally (median 5, longest 31). It was the cheapest way to long rallies: 300 s of play takes about 3 s.
- **A person's touches (A, and the seat rows of B and C):** small scenes on `tests/scene.ts` with one seat that is handed scripted hands as intents, once a tick.

## Assumptions and stand-ins

Everywhere:

- A tick is 1/120 s. Delays are whole ticks: 8, 17, 25, 33, 42, 50, 67, 83, 100, 125, 150, 200 ms are 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 24 ticks.
- A player has a new player's settings (aim assist and set aim assist 0.55), as `tests/headlessGame.ts` gives them.

A:

- A delay is game time at full speed. No slow-mo runs.
- The seat is heard once a tick (a 120 frames a second client), so a delay can be any number of ticks.
- The scripted hands do exactly this. Pass, dig: stand on the spot, pass button down the ideal lead before the ball arrives (260 ms; 130 ms for the dig), held. Set: stand still on the spot, right button down as the ball reaches the hands ("catch timed") or 0.3 s before ("hands up early"), up at the top of the bar. Spike: run in for 0.7 s, plant with a full load, attack button down 0.4 s, up a swing's time before the ball is at the hand. Block: stand at the net, right button down, then the jump button held for a full load, the ball at the hands at the top of the jump. Serve: a standing float, toss button held for the serve's own toss, attack button down 0.34 s, up a swing's time before the toss is at the hand. Each scene reads when its ball arrives from a first run of itself and dates its hands from that.
- The balls are built for the hands: a pass at 10.8 m/s into the platform, a dig at 25.3 m/s, a pass dropping onto the setter's hands at 8.5 m/s, a set through the hitter's hand at the top of the jump, a 22 m/s attack through the middle of the blocker's hands. Nobody has to move to the ball, so what is measured is the timing alone. A real player with a late view also reads and moves late; that is not here.
- "Late by d" is every intent of the seat d later against the same ball, with two exceptions that are both shown beside the plain reading: a set's release is dated from the top of the bar the host's catch gives (a player lets go when the bar they are shown is full), and a serve's swing is late against the toss as the host has it. For the spike both "everything late" and "only the attack button late" are shown.
- The dice are held still (every roll 0.5; 0.25 in the set scenes, which makes the set's spread zero), so a grade and a landing spot change with the delay alone. The last three columns of each table are 20 games with the simulation's own dice.
- "Play lost" and "playable" are this file's words: a pass or a set that is Perfect or Good and not shanked; an attack, a serve or a block that comes down in their court.

B:

- Every touch in the rallies is a brain's. A person's notice is read from A's scenes at no delay; it is the lead the game's windows ask for, not what people do.
- The commit is the tick the action that made the touch began: `startAction('swing')` (the release), `'pass'`, `'set'`, `'block'`. The AI blocker's hands go up with its jump; the AI setter's hands 0.4 s before the catch; the AI setter's set is one touch (no catch and push).
- "A contact is coming" assumes the host can tell when the ball's flight meets the body. For a swing that tick is scheduled at the release and was right every time. For the others it was not predicted here; the table gives how far the body drifts in between and what that is in time.
- "Its outcome is known" is this rule, for a host that would resolve the one touch ahead of time: nobody else throws the shared dice between the commit and the touch (unless the touch throws none itself), the athlete is in the air the whole time or ends within 2 cm of where its speed at the commit would have put it, and a swing's aim does not move. It is a conservative rule: a host that could step a copy of the whole simulation ahead would know more of the AI's touches, up to the next input from a person that matters.
- The buffer is 17 ms wherever one is needed (two ticks: experiment D's wired link with some loss).

C:

- Both flights are flown with `stepBall` from the ball just before the touch and just after it, with no later touch applied. A floating serve's path is part of its state, so it is flown as it will go.
- A serve's toss is left out (the ball is not in flight before it).

D:

- A model of the link, with no game code. Jitter is drawn for each packet on its own: wired, log-normal with median 1 ms and sigma 0.6 (99.9% under 6.4 ms); Wi-Fi, log-normal with median 4 ms and sigma 1.0 (99% under 42 ms, 99.9% under 89 ms); Wi-Fi with stalls, the same plus a stall on average every 4 s that holds everything for 20 to 80 ms. These are chosen, not measured on a network. Real jitter comes in runs, which the first two leave out and the third stands for.
- Loss is independent, 0, 1, 2 or 5%. A lost packet is never sent again; each packet carries the last N commands again.
- The guest knows its base latency exactly and its clock does not drift. An error in either adds to the buffer one for one.
- Lateness depends only on `k = lead - base`, so the base (10 to 100 ms) appears only in the last table.

E:

- The clock is the real `Pace` and `slowTarget` (`src/app/pace.ts`), stepped at 60 frames a second, fed the facts `Game.advance` feeds it: `contact.ideal` for an athlete in the air that is not going up to set, in reach when the ball comes within the reach of a 0.55 aim assist plus 0.4 m; `contact.setPreview` when pressed or within reach plus 0.4 m of the hands.
- A brain stands in for each person: it moves, jumps and touches when the AI does. With several people the clock runs at the slowest speed any of them asks for, and any of them can stop it.
- A person's set has a load the AI's does not: 150 ms of play with the ball in the hands (the release at the top of the bar) is put in at each of their sets, at a quarter speed when the set slow-mo is on. Those 150 ms are in the baseline too.
- Who is a person: 1, each of five positions on one side in turn; 2, the setter and an outside hitter on one side (the decision record's first shared mode); 4, the same on both sides; 6, one whole side; 12, everyone.
- Hit-stop: a person's spike or serve is Perfect with a chance of 20% or 50% (drawn once a touch, so the 20% are among the 50%), and stops the clock for `(0.07 + 0.035 x power from the ball's speed)` s, the speed being the AI's own swing's. A Perfect spike that reaches the floor stops it again for up to 35 ms. A person's block that is a stuff (as the AI's recorded block was) stops it for 50 ms.
- The stand-in setter jumps for most sets without the flag a person's auto jump set has (`Athlete.jumpSets`), so the catch it is predicted to make moves by about 6 ticks when it leaves the floor. That shows in "how well its start can be told ahead" at 75 and 100 ms one way and would be smaller for a person.

## What was not measured, and the instrument it would need

- **People playing whole rallies.** The app's autopilots (`src/app/bot.ts`) need a `Game` (its `Input` and camera), which needs a browser. An autopilot that takes a simulation and returns an `Intent` would let B, C and E be run with seats in the rallies.
- **Outcomes known by stepping ahead.** A way to copy a `Simulation` (or to resolve one touch as a pure function of state) is what the "outcome is known" tables assume and the code does not have. With it the rule above could be replaced by a test: step the copy to the touch and compare.
- **The app's own frame loop.** `Game.advance` needs a renderer. Its small block was written again for any athlete in `lib/record.ts` and `e-shared-clock.exp.ts`; the lesson's clock, the play wheel and replays are left out.
- **When the ball meets a body, told ahead.** Only the drift was measured. A predictor of the contact tick for a pass, a set and a block (flying the ball against the body's path) would turn "roughly when" into a number of ticks.
- **A real network.** D's distributions are stand-ins.

## Found on the way

The ball's prediction is computed for whoever asks first after a touch, dated from the clock as that asker sees it (`BallEntity.ensurePrediction`). A brain asks inside a step, after the clock has moved on. The frame loop asks between steps: `Game.fixedStep` reads the player's timing cue and `Game.advance` reads the set coming to them. Making only those reads of the player's athlete, when the app makes them, the same seed plays other touches than it does with nobody reading: in the first 90 s of seed 3 the 13th touch, a serve, is hit two ticks earlier, and the game goes another way from there (`b-notice.exp.ts` holds this as a check). So the play depends on which ticks a frame falls between, which a host, a replay from a command log and a headless run do not share. The instrument reads with the clock put one step on, which leaves the play as it is (also checked). This was not looked into further.

## Reading the tables

- Kinds are the game's: serve, pass, dig (a pass of a ball over 14 m/s), set, spike, tip, block.
- "Round trip" is twice the one-way latency. "Late" for a guest that runs ahead is the round trip plus its buffer.
- Percentiles are over touches, not over rallies, unless a table says otherwise.
