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

# The tables

## A. A command judged when it arrives

### The windows the game grades with (src/config/skills.ts)

| Touch | What is timed | Best grade (Perfect) | Good | Beyond |
| --- | --- | --- | --- | --- |
| Spike, serve | the release, against a swing’s time before the ball is at the hand | -30 to +70 ms | -70 to +110 ms | Early / Late; a miss when the hand is more than the stretch reach from the ball |
| Swing time | release to contact | 100 ms (90 ms fully charged) | at least 45 ms | at most 170 ms |
| Pass | the press, 260 ms before the ball arrives | ±100 ms | ±200 ms | Early / Late; under 50 ms of lead is always Late |
| Dig (ball over 22 m/s) | the press, 130 ms before the ball arrives | ±70 ms | ±150 ms (read as Late over 22 m/s) | Late; under 50 ms of lead is always Late |
| Set, Easy | the release, 150 ms after the catch; the catch within ±80 ms of the ball (early is free) | ±60 ms (±30.0 ms on the worst touch) | ±120 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Normal | the release, 150 ms after the catch; the catch within ±50 ms of the ball | ±38 ms (±19.5 ms on the worst touch) | ±94 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Hard | the release, 150 ms after the catch; the catch within ±30 ms of the ball | ±23 ms (±13.5 ms on the worst touch) | ±45 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Set, Elite | the release, 150 ms after the catch; the catch within ±15 ms of the ball | ±14 ms (±9.0 ms on the worst touch) | ±20 ms | a lift 130 ms past the top of the bar; a catch 80 ms late costs the most |
| Block | where in the jump the hands meet the ball | at 88% of the jump’s height or more, arms up 120 ms | at 66% or more | Early / Late; no touch when the hands are not there |
| Input buffer | a press that cannot be acted on yet is retried for | 120 ms |  |  |

### How late each touch can be

To the tick (8.3 ms), delays 0 to 250 ms, dice held still. "Play lost": the first delay at which the ball is no longer under control (a pass or a set below Good or shanked; an attack, a serve or a block that does not come down in their court).

| Touch | Late by d means | Best grade holds through | First lower grade | Play lost at | Touch lost outright at |
| --- | --- | --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | the press is delivered d later against the same ball | 92 ms | 100 ms: Good | 200 ms: Late, Platform late, in own side | never (to 250 ms) |
| Dig of a hard-driven ball (25 m/s off the hand) | the press is delivered d later against the same ball | 67 ms | 75 ms: Late | 75 ms: Late, in own side | 167 ms: never touched |
| Set, easy, hands up 0.3 s early | press delivered d later; release d after the top of the bar the host’s catch gives | 58 ms | 67 ms: Good | 125 ms: Late, +125 ms · Outside, out own side | 133 ms: LIFT · held too long |
| Set, easy, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 42 ms | 50 ms: Good | 67 ms: never touched | 67 ms: never touched |
| Set, easy, catch pressed as the ball arrives | press and release both delivered d later | 58 ms | 67 ms: never touched | 67 ms: never touched | 67 ms: never touched |
| Set, normal, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 33 ms | 42 ms: Good | 67 ms: never touched | 67 ms: never touched |
| Set, hard, catch pressed as the ball arrives | press delivered d later; release d after the top of the bar the host’s catch gives | 17 ms | 25 ms: Good | 42 ms: Late, +42 ms · Outside · off the hands, out own side | 67 ms: never touched |
| Approach, jump and spike (full wind-up) | the run, the jump, the press and the release are all delivered d later against the same set | 83 ms | 92 ms: Good | 108 ms: Good, out (net) their side | 167 ms: Swung late |
| Approach, jump and spike (full wind-up) | the run and the jump on time; the attack button’s press and release d later | 75 ms | 83 ms: Good | 108 ms: Good, out (net) their side | 167 ms: Swung late |
| Block of a 22 m/s attack | the hands and the jump are delivered d later against the same attack | 133 ms | 142 ms: Good | 208 ms: Good, Soft block, in own side | never (to 250 ms) |
| Standing float serve | the toss as delivered; the press and the release d later against it | 75 ms | 83 ms: Good | 192 ms: Swung late | 192 ms: Swung late |
| Standing float serve | the toss, the press and the release all delivered d later | 250 ms | never (to 250 ms) | never (to 250 ms) | never (to 250 ms) |

### Each touch at each delay

Dice held still (one line a delay). "Err" is the timing error the grade was read from (+ is late). "Shift" is how far the ball’s first floor contact moved from where it lands with no delay. The last three columns are 20 games with the simulation’s own dice: the share graded Perfect, the share still playable (see above), the share lost outright.

#### Pass of a serve at a float serve’s pace

Hands: stands on the spot; the pass button goes down the pass lead before the ball arrives and stays down. Late by d: the press is delivered d later against the same ball.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | 2 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 258 | 100% | 100% | 0% |
| 8 | Perfect | – | 10 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 250 | 100% | 100% | 0% |
| 17 | Perfect | – | 18 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 242 | 100% | 100% | 0% |
| 25 | Perfect | – | 27 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 233 | 100% | 100% | 0% |
| 33 | Perfect | – | 35 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 225 | 100% | 100% | 0% |
| 42 | Perfect | – | 43 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 217 | 100% | 100% | 0% |
| 50 | Perfect | – | 52 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 208 | 100% | 100% | 0% |
| 67 | Perfect | – | 68 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 192 | 100% | 100% | 0% |
| 83 | Perfect | – | 85 | 9.3 | 1.1, -0.0 | 0.00 | under-net their side | incoming 10.8, leadMs 175 | 100% | 100% | 0% |
| 100 | Good | – | 102 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 158 | 0% | 100% | 0% |
| 125 | Good | – | 127 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 133 | 0% | 100% | 0% |
| 150 | Good | – | 152 | 9.5 | 0.8, 0.0 | 0.32 | in own side | incoming 10.8, leadMs 108 | 0% | 100% | 0% |
| 200 | Late | Platform late | 202 | 9.5 | 0.1, 0.0 | 0.99 | in own side | incoming 10.8, leadMs 58 | 0% | 0% | 0% |

#### Dig of a hard-driven ball (25 m/s off the hand)

Hands: stands on the spot; the pass button goes down the dig lead before the ball arrives and stays down. Late by d: the press is delivered d later against the same ball.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -3 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 133 | 100% | 100% | 0% |
| 8 | Perfect | – | 5 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 125 | 100% | 100% | 0% |
| 17 | Perfect | – | 13 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 117 | 100% | 100% | 0% |
| 25 | Perfect | – | 22 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 108 | 100% | 100% | 0% |
| 33 | Perfect | – | 30 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 100 | 100% | 100% | 0% |
| 42 | Perfect | – | 38 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 92 | 100% | 100% | 0% |
| 50 | Perfect | – | 47 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 83 | 100% | 100% | 0% |
| 67 | Perfect | – | 63 | 9.2 | 0.9, 0.1 | 0.00 | in own side | incoming 25.3, leadMs 67 | 100% | 100% | 0% |
| 83 | Late | – | 80 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 50 | 0% | 0% | 0% |
| 100 | Late | Platform late | 97 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 33 | 0% | 0% | 0% |
| 125 | Late | Platform late | 122 | 9.5 | -2.3, 0.1 | 3.17 | in own side | incoming 25.3, leadMs 8 | 0% | 0% | 0% |
| 150 | Late | Side dig | 113 | 10.3 | -3.7, 0.0 | 4.58 | in own side | incoming 25, leadMs 17 | 0% | 0% | 0% |
| 200 | never touched | – | – | – | 0.4, 6.2 | 6.12 | no call | – | 0% | 0% | 100% |

#### Set, easy, hands up 0.3 s early

Hands: stands still on the spot; right button down 0.3 s before the ball, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -302, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -294, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 8.7 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -286, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 8.7 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -277, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -269, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | 42 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -261, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 50 | Perfect | Green · Outside | 50 | 8.8 | -5.4, 1.0 | 0.00 | out own side | catchErrMs -252, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 67 | Good | +67 ms · Outside | 67 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -236, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 83 | Good | +83 ms · Outside | 83 | 8.8 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -219, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 100 | Good | +100 ms · Outside | 100 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -202, greenMs 60, goodMs 120 | 0% | 100% | 0% |
| 125 | Late | +125 ms · Outside | 125 | 8.9 | -6.1, 1.0 | 0.66 | out own side | catchErrMs -177, greenMs 60, goodMs 120 | 0% | 0% | 0% |
| 150 | Miss | LIFT · held too long | 133 | – | 1.0, 0.7 | 6.42 | no call | catchErrMs -152, greenMs 60, goodMs 120 | 0% | 0% | 100% |
| 200 | Miss | LIFT · held too long | 133 | – | 1.0, 0.7 | 6.42 | no call | catchErrMs -102, greenMs 60, goodMs 120 | 0% | 0% | 100% |

#### Set, easy, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 58, goodMs 116 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 54, goodMs 108 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | 42 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 50, goodMs 100 | 100% | 100% | 0% |
| 50 | Good | +50 ms · Outside · off the hands | 50 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 46, goodMs 92 | 0% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

#### Set, easy, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press and release both delivered d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | -0 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | -8 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 60, goodMs 120 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | -8 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 58, goodMs 116 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | -8 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 54, goodMs 108 | 100% | 100% | 0% |
| 42 | Perfect | Green · Outside | -8 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 50, goodMs 100 | 100% | 100% | 0% |
| 50 | Perfect | Green · Outside | -8 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 46, goodMs 92 | 100% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

#### Set, normal, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 38, goodMs 94 | 100% | 100% | 0% |
| 25 | Perfect | Green · Outside | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 36, goodMs 90 | 100% | 100% | 0% |
| 33 | Perfect | Green · Outside | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 34, goodMs 84 | 100% | 100% | 0% |
| 42 | Good | +42 ms · Outside · off the hands | 42 | 9.2 | -5.4, 1.0 | 0.05 | out own side | catchErrMs 30, greenMs 31, goodMs 78 | 0% | 100% | 0% |
| 50 | Good | +50 ms · Outside · off the hands | 50 | 9.3 | -5.4, 1.0 | 0.06 | out own side | catchErrMs 38, greenMs 29, goodMs 72 | 0% | 100% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

#### Set, hard, catch pressed as the ball arrives

Hands: stands still on the spot; right button down as the ball reaches the hands, up at the top of the bar. Late by d: press delivered d later; release d after the top of the bar the host’s catch gives.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Green · Outside | -0 | 8.7 | -5.5, 1.0 | 0.00 | out own side | catchErrMs -2, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 8 | Perfect | Green · Outside | 8 | 8.8 | -5.4, 1.0 | 0.01 | out own side | catchErrMs -2, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 17 | Perfect | Green · Outside | 17 | 9.0 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 6, greenMs 23, goodMs 45 | 100% | 100% | 0% |
| 25 | Good | +25 ms · Outside · off the hands | 25 | 9.1 | -5.4, 1.0 | 0.03 | out own side | catchErrMs 14, greenMs 22, goodMs 43 | 0% | 100% | 0% |
| 33 | Good | +33 ms · Outside · off the hands | 33 | 9.1 | -5.4, 1.0 | 0.04 | out own side | catchErrMs 22, greenMs 20, goodMs 40 | 0% | 100% | 0% |
| 42 | Late | +42 ms · Outside · off the hands | 42 | 9.3 | -6.2, 1.1 | 0.73 | out own side | catchErrMs 30, greenMs 19, goodMs 37 | 0% | 0% | 0% |
| 50 | Late | +50 ms · Outside · caught late · off the hands | 50 | 9.4 | -6.8, 1.1 | 1.37 | out own side | catchErrMs 38, greenMs 16, goodMs 33 | 0% | 0% | 0% |
| 67 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 83 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 100 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 125 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 150 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |
| 200 | never touched | – | – | – | 1.2, 0.0 | 6.76 | no call | – | 0% | 0% | 100% |

#### Approach, jump and spike (full wind-up)

Hands: runs in for 0.7 s, plants with a full load, attack button down 0.4 s, up a swing’s time before the ball is at the hand. Late by d: the run, the jump, the press and the release are all delivered d later against the same set.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 17 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 25 | Perfect | – | 9 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 33 | Perfect | – | 18 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 42 | Perfect | – | 26 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 50 | Perfect | – | 34 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 67 | Perfect | – | 51 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 83 | Perfect | – | 68 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 100 | Good | – | 73 | 25.9 | 0.0, -6.0 | 0.01 | in their side | jumpHeight 0.97 | 0% | 90% | 0% |
| 125 | Good | – | 98 | 25.9 | 2.7, -2.8 | 4.24 | in (net) their side | jumpHeight 0.97 | 0% | 70% | 0% |
| 150 | Late | Swing late | 115 | 16.3 | -1.5, 0.5 | 6.76 | in (net) own side | jumpHeight 0.97 | 0% | 0% | 0% |
| 200 | Miss | Swung late | 157 | – | -4.4, 1.5 | 8.71 | no call | jumpHeight 0.97 | 0% | 0% | 100% |

#### Approach, jump and spike (full wind-up)

Hands: runs in for 0.7 s, plants with a full load, attack button down 0.4 s, up a swing’s time before the ball is at the hand. Late by d: the run and the jump on time; the attack button’s press and release d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 17 | Perfect | – | 9 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 25 | Perfect | – | 18 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 33 | Perfect | – | 26 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 42 | Perfect | – | 34 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 50 | Perfect | – | 43 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.98 | 100% | 100% | 0% |
| 67 | Perfect | – | 59 | 29.9 | 0.0, -6.0 | 0.00 | in their side | jumpHeight 0.97 | 100% | 100% | 0% |
| 83 | Good | – | 73 | 25.9 | 0.0, -6.0 | 0.02 | in their side | jumpHeight 0.97 | 0% | 100% | 0% |
| 100 | Good | – | 90 | 25.9 | 0.0, -6.0 | 0.03 | in their side | jumpHeight 0.96 | 0% | 90% | 0% |
| 125 | Late | Swing late | 115 | 18.9 | -1.5, 0.4 | 6.63 | in (net) own side | jumpHeight 0.94 | 0% | 0% | 0% |
| 150 | Late | Swing late | 140 | 16.2 | -1.6, 0.5 | 6.75 | in (net) own side | jumpHeight 0.92 | 0% | 0% | 0% |
| 200 | Miss | Swung late | 190 | – | -4.4, 1.5 | 8.71 | no call | jumpHeight 0.85 | 0% | 0% | 100% |

#### Block of a 22 m/s attack

Hands: stands at the net; right button down (hands up), then the jump button held for a full load; the ball is at the hands at the top of the jump. Late by d: the hands and the jump are delivered d later against the same attack.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | Stuff! | – | 10.5 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.98, where both hands | 100% | 100% | 0% |
| 8 | Perfect | Stuff! | – | 10.4 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.98, where both hands | 100% | 100% | 0% |
| 17 | Perfect | Stuff! | – | 10.4 | -0.3, -1.9 | 0.01 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 25 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 33 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.00 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 42 | Perfect | Stuff! | – | 10.3 | -0.3, -1.9 | 0.01 | in their side | jumpHeight 0.97, where both hands | 100% | 100% | 0% |
| 50 | Perfect | Stuff! | – | 10.2 | -0.3, -1.9 | 0.02 | in their side | jumpHeight 0.96, where both hands | 100% | 100% | 0% |
| 67 | Perfect | Stuff! | – | 10.2 | -0.3, -2.0 | 0.03 | in their side | jumpHeight 0.95, where both hands | 100% | 100% | 0% |
| 83 | Perfect | Stuff! | – | 10.1 | -0.3, -2.0 | 0.06 | in their side | jumpHeight 0.94, where both hands | 100% | 100% | 0% |
| 100 | Perfect | Stuff! | – | 9.3 | -0.9, -1.7 | 0.68 | in their side | jumpHeight 0.92, where palm | 100% | 100% | 0% |
| 125 | Perfect | Stuff! | – | 9.9 | -0.3, -2.1 | 0.17 | in their side | jumpHeight 0.9, where both hands | 100% | 100% | 0% |
| 150 | Good | Stuff! | – | 9.3 | -0.6, -2.1 | 0.33 | in their side | jumpHeight 0.86, where both hands | 0% | 100% | 0% |
| 200 | Good | Off the block | – | 5.0 | 1.7, -1.0 | 2.25 | in their side | jumpHeight 0.76, where both hands | 0% | 100% | 0% |

#### Standing float serve

Hands: toss button held for the serve’s own toss; attack button down 0.34 s, up a swing’s time before the toss is at the hand. Late by d: the toss as delivered; the press and the release d later against it.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 8 | Perfect | – | 1 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 17 | Perfect | – | 9 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 25 | Perfect | – | 18 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 33 | Perfect | – | 26 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 42 | Perfect | – | 34 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 50 | Perfect | – | 43 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 67 | Perfect | – | 59 | 17.2 | 0.3, -7.6 | 0.01 | in their side | – | 100% | 100% | 0% |
| 83 | Good | – | 73 | 15.9 | 0.1, -6.8 | 0.88 | in their side | – | 0% | 100% | 0% |
| 100 | Good | – | 90 | 15.9 | 0.1, -6.8 | 0.88 | in their side | – | 0% | 100% | 0% |
| 125 | Late | Swing late | 115 | 14.0 | 0.0, -4.9 | 2.76 | in their side | – | 0% | 100% | 0% |
| 150 | Late | Swing late | 140 | 14.0 | 0.0, -4.9 | 2.76 | in their side | – | 0% | 100% | 0% |
| 200 | Miss | Swung late | 190 | – | 0.2, 9.5 | 17.16 | no call | – | 0% | 0% | 100% |

#### Standing float serve

Hands: toss button held for the serve’s own toss; attack button down 0.34 s, up a swing’s time before the toss is at the hand. Late by d: the toss, the press and the release all delivered d later.

| d (ms) | Grade | Note | Err (ms) | Ball speed (m/s) | Lands (x, z) | Shift (m) | Call | More | Perfect | Playable | Lost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 8 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 17 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 25 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 33 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 42 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 50 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 67 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 83 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 100 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 125 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 150 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |
| 200 | Perfect | – | -7 | 17.2 | 0.3, -7.6 | 0.00 | in their side | – | 100% | 100% | 0% |

## B. The notice the host has of a contact

10 games of the Mini Rally with twelve brains (seeds 1 to 10, 300 s each): 197 rallies played out, 1608 touches that changed the ball's flight (8.1 a rally, median 5, longest 31), rallies 5.4 s long at the median from the toss to the call (longest 32.3 s). 2 swings that met nothing are left out. Every touch is a brain's: nobody's hands play here.

### From the commit to the contact (ms)

The commit is the tick the athlete began the action that made the touch: a swing’s release, a pass’s or a dig’s platform, a set’s hands, a block’s hands (an AI blocker’s go up with its jump). Percentiles 5 / 25 / 50 / 75 / 95.

| Kind | n | Commit to contact | Touch before to contact (the ball’s flight in) | Notice: the lesser of the two | Contact to the next touch (the flight out) |
| --- | --- | --- | --- | --- | --- |
| serve | 203 | 92 / 108 / 125 / 133 / 191 | 958 / 1017 / 1175 / 1225 / 1258 | 92 / 108 / 125 / 133 / 191 | 725 / 775 / 958 / 1175 / 1342 |
| pass | 277 | 130 / 250 / 317 / 367 / 450 | 290 / 983 / 1183 / 1500 / 1948 | 130 / 250 / 317 / 367 / 450 | 935 / 1225 / 1325 / 1442 / 1857 |
| dig | 241 | 17 / 67 / 225 / 342 / 458 | 250 / 300 / 700 / 800 / 1000 | 17 / 67 / 225 / 342 / 458 | 1025 / 1317 / 1408 / 1558 / 1896 |
| set | 362 | 242 / 258 / 258 / 308 / 350 | 1133 / 1308 / 1333 / 1440 / 1624 | 242 / 258 / 258 / 308 / 350 | 425 / 917 / 1167 / 1285 / 1408 |
| spike | 292 | 92 / 100 / 117 / 125 / 142 | 425 / 900 / 1158 / 1225 / 1408 | 92 / 100 / 117 / 125 / 142 | 33 / 42 / 83 / 292 / 378 |
| tip | 77 | 92 / 108 / 125 / 158 / 217 | 632 / 1125 / 1317 / 1367 / 1425 | 92 / 108 / 125 / 158 / 217 | 117 / 167 / 1075 / 1208 / 1235 |
| block | 156 | 250 / 406 / 450 / 500 / 585 | 25 / 33 / 42 / 83 / 150 | 25 / 33 / 42 / 83 / 150 | 17 / 233 / 342 / 433 / 608 |
| all | 1608 | 75 / 117 / 250 / 333 / 467 | 42 / 733 / 1158 / 1317 / 1633 | 33 / 108 / 167 / 275 / 400 | 42 / 500 / 1150 / 1333 / 1667 |

### What is still open between the commit and the contact

Read between the first tick the host knows the touch is coming and the touch. "Own dice": rolls of the simulation’s one random stream thrown by the touch itself as it is resolved. "Others throw": the share of touches where something else rolled that stream in between, so the numbers the touch gets are not the next ones. "In the air": the athlete is off the floor the whole time (its path is decided). "Drift": for the others, how far the athlete ends from where its speed at the commit would have put it. "Timing slack": that drift over the ball’s speed, the error it puts on when the ball meets the body. "Aim moved": swings whose aim changed after the release. "On its tick": swings that met the ball on the tick scheduled at the release.

| Kind | Own dice (median) | Others throw | In the air | Drift on the floor, median / p95 (m) | Timing slack, median / p95 (ms) | Aim moved | On its tick |
| --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 2 | 0% | 61% | 0.09 / 0.20 | 24 / 54 | 0% | 100% |
| pass | 6 | 22% | 0% | 0.27 / 1.23 | 29 / 154 | – | – |
| dig | 6 | 13% | 0% | 0.14 / 0.86 | 7 / 52 | – | – |
| set | 13 | 0% | 73% | 0.13 / 0.86 | 18 / 156 | – | – |
| spike | 2 | 3% | 100% | – | – | 0% | 100% |
| tip | 2 | 4% | 100% | – | – | 0% | 100% |
| block | 0 | 84% | 99% | 0.04 / 0.04 | 1 / 1 | – | – |

### Share of contacts the host could announce at least X ms ahead: "a contact is coming at tick T"

The host knows the action is under way and the ball is in the flight it will be met in. For a swing T is exact; for the others it is where the ball’s flight meets the body (the slack above).

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 100% | 100% | 92% | 14% | 0% | 0% |
| pass | 277 | 100% | 99% | 98% | 97% | 94% | 86% | 60% |
| dig | 241 | 93% | 80% | 74% | 67% | 59% | 53% | 40% |
| set | 362 | 100% | 100% | 100% | 100% | 99% | 99% | 26% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 96% | 44% | 29% | 19% | 7% | 1% | 0% |
| all | 1608 | 98% | 91% | 89% | 82% | 52% | 46% | 22% |

### Share of contacts the host could announce at least X ms ahead: "and its outcome is known"

As above, and nothing that decides the outcome is still open: nobody else throws the shared dice in between, the athlete is in the air or does not drift (under 2 cm), and a swing’s aim does not move. The host would work the outcome out by resolving the touch ahead of time; the game has no such code today.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 18% | 18% | 17% | 17% | 17% | 16% | 7% |
| dig | 241 | 20% | 8% | 6% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 97% | 97% | 97% | 82% | 4% | 2% | 0% |
| tip | 77 | 96% | 96% | 96% | 88% | 31% | 6% | 0% |
| block | 156 | 95% | 43% | 28% | 19% | 7% | 1% | 0% |
| all | 1608 | 64% | 57% | 56% | 52% | 27% | 24% | 5% |

### The same, if every touch had dice of its own

As above without the dice: what the table would be if a touch drew from a stream nobody else rolls (a change to the simulation).

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 20% | 20% | 19% | 19% | 19% | 18% | 9% |
| dig | 241 | 22% | 10% | 7% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 95% | 43% | 28% | 19% | 7% | 1% | 0% |
| all | 1608 | 66% | 59% | 57% | 53% | 28% | 24% | 5% |

### If the host also flies the ball on from a touch whose outcome it already knows

With the dice as they are. A touch whose outcome is known ahead gives the ball’s next flight ahead too, so the touch after it can be announced from then: a block from the spike’s release, not from its contact. "Coming" and "outcome known" are then the same table but for the touches that are still open.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 61% | 61% | 61% | 60% | 12% | 0% | 0% |
| pass | 277 | 18% | 18% | 17% | 17% | 17% | 16% | 7% |
| dig | 241 | 20% | 8% | 6% | 6% | 6% | 6% | 5% |
| set | 362 | 85% | 85% | 85% | 85% | 85% | 85% | 12% |
| spike | 292 | 97% | 97% | 97% | 82% | 4% | 2% | 0% |
| tip | 77 | 96% | 96% | 96% | 88% | 31% | 6% | 0% |
| block | 156 | 96% | 96% | 96% | 93% | 66% | 27% | 3% |
| all | 1608 | 64% | 63% | 62% | 59% | 33% | 26% | 5% |

### The same chain: "a contact is coming"

As above, for the notice alone.

| Kind | n | ≥ 25 ms | ≥ 50 ms | ≥ 75 ms | ≥ 100 ms | ≥ 150 ms | ≥ 200 ms | ≥ 300 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 100% | 100% | 92% | 14% | 0% | 0% |
| pass | 277 | 100% | 99% | 98% | 97% | 94% | 86% | 60% |
| dig | 241 | 93% | 80% | 74% | 67% | 59% | 53% | 40% |
| set | 362 | 100% | 100% | 100% | 100% | 99% | 99% | 26% |
| spike | 292 | 100% | 100% | 100% | 84% | 4% | 2% | 0% |
| tip | 77 | 100% | 100% | 100% | 91% | 32% | 8% | 0% |
| block | 156 | 100% | 99% | 99% | 97% | 70% | 30% | 3% |
| all | 1608 | 99% | 97% | 96% | 90% | 58% | 49% | 22% |

### In time for a guest that runs ahead

A guest's clock is one way plus its buffer ahead of the host's, and the news takes one way to reach it: a touch is on its screen on time only if the host tells it a round trip plus the buffer ahead. With a 17 ms buffer (two ticks: a wired link with some loss, experiment D), the share of touches the host could tell of that early. "Coming": that a touch will happen at tick T. "Known": and what it does to the ball. "Chained": when the host also flies the ball on from a touch it already knows the outcome of.

| Kind | n | 50 ms round trip (67 ms ahead): coming | known | chained: coming | chained: known | 100 ms round trip (117 ms ahead): coming | known | chained: coming | chained: known | 150 ms round trip (167 ms ahead): coming | known | chained: coming | chained: known |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 100% | 61% | 100% | 61% | 64% | 46% | 64% | 46% | 12% | 10% | 12% | 10% |
| pass | 277 | 98% | 17% | 98% | 17% | 96% | 17% | 96% | 17% | 92% | 17% | 92% | 17% |
| dig | 241 | 76% | 6% | 76% | 6% | 64% | 6% | 64% | 6% | 56% | 6% | 56% | 6% |
| set | 362 | 100% | 85% | 100% | 85% | 100% | 85% | 100% | 85% | 99% | 85% | 99% | 85% |
| spike | 292 | 100% | 97% | 100% | 97% | 51% | 50% | 51% | 50% | 3% | 2% | 3% | 2% |
| tip | 77 | 100% | 96% | 100% | 96% | 68% | 66% | 68% | 66% | 25% | 23% | 25% | 23% |
| block | 156 | 31% | 30% | 99% | 96% | 17% | 17% | 97% | 93% | 4% | 4% | 51% | 48% |
| all | 1608 | 89% | 56% | 96% | 62% | 71% | 43% | 79% | 50% | 50% | 26% | 55% | 30% |

### A player’s seat: from the hands to the contact

The scripted hands of experiment A at no delay (the timing that earns the best grade). These are the game’s own leads: a player can be earlier or later inside the windows of A. A guest that runs ahead adds its jitter buffer to each of them, because its command reaches the host that much before its tick.

| Touch | From → to | ms | Still open in between |
| --- | --- | --- | --- |
| Pass of a serve at a float serve’s pace | pass button down → contact | 250 | the body (the stick still moves it, the look still turns it), 5 to 12 dice at the contact |
| Dig of a hard-driven ball (25 m/s off the hand) | pass button down → contact | 125 | the body (the stick still moves it, the look still turns it), 5 to 12 dice at the contact |
| Set, easy, hands up 0.3 s early | right button down → the catch (the ball stops in the hands) | 300 | nothing once the ball is in reach: the catch is the ball meeting the hands |
| Set, easy, hands up 0.3 s early | right button up → the push (the ball leaves) | 0 | the push is resolved on the step the release is heard: no notice; 6 dice at the push |
| Set, easy, hands up 0.3 s early | the catch → the push, for a release at the top of the bar | 158 | the release itself: anywhere from at once to a lift 280 ms after the catch |
| Set, easy, catch pressed as the ball arrives | right button down → the catch (the ball stops in the hands) | 0 | nothing once the ball is in reach: the catch is the ball meeting the hands |
| Set, easy, catch pressed as the ball arrives | right button up → the push (the ball leaves) | 0 | the push is resolved on the step the release is heard: no notice; 6 dice at the push |
| Set, easy, catch pressed as the ball arrives | the catch → the push, for a release at the top of the bar | 158 | the release itself: anywhere from at once to a lift 280 ms after the catch |
| Approach, jump and spike (full wind-up) | attack button up (the release) → contact | 92 | the look (the aim is read at the contact), the stick’s air control, 2 dice at the contact (3 for a float serve) |
| Approach, jump and spike (full wind-up) | attack button down (the wind-up) → contact | 492 | the release: its moment decides the grade and the power |
| Approach, jump and spike (full wind-up) | jump button down (the plant) → contact | 733 | the release and the wind-up |
| Block of a 22 m/s attack | right button down (hands up) → contact | 842 | the jump, and the attack itself |
| Block of a 22 m/s attack | jump button down → contact | 675 | the attack itself: nothing is known of a block until the ball is hit at it |
| Block of a 22 m/s attack | their attack’s contact → the block’s | 33 | nothing: the blocker is in the air, the hands are where the jump has them, no dice |
| Standing float serve | attack button up (the release) → contact | 92 | the look (the aim is read at the contact), the stick’s air control, 2 dice at the contact (3 for a float serve) |
| Standing float serve | attack button down (the wind-up) → contact | 433 | the release: its moment decides the grade and the power |
| Standing float serve | toss button up (the toss) → contact | 992 | the swing |

## C. The snap when a contact is seen late

The 1608 touches of experiment B's rallies (10 seeds, 300 s each). For each, the distance (m) between where the ball is on its new flight and where the old flight would have put it, X ms after the touch. This is how far a guest's ball jumps when it learns of someone else's touch X ms late.

### Median / 95th percentile (m)

| Kind | n | 25 ms late | 50 ms late | 75 ms late | 100 ms late | 150 ms late | 200 ms late |
| --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 0.46 / 0.62 | 0.92 / 1.22 | 1.38 / 1.82 | 1.83 / 2.41 | 2.73 / 3.56 | 3.61 / 4.68 |
| pass | 277 | 0.45 / 0.54 | 0.88 / 1.08 | 1.24 / 1.59 | 1.46 / 1.94 | 1.80 / 2.71 | 2.19 / 3.60 |
| dig | 241 | 0.69 / 0.84 | 1.33 / 1.63 | 1.83 / 2.38 | 2.23 / 2.84 | 3.01 / 3.71 | 3.79 / 4.69 |
| set | 362 | 0.30 / 0.40 | 0.61 / 0.79 | 0.91 / 1.19 | 1.21 / 1.58 | 1.80 / 2.35 | 2.39 / 3.12 |
| spike | 292 | 0.73 / 0.86 | 1.44 / 1.70 | 2.14 / 2.53 | 2.84 / 3.34 | 4.19 / 4.94 | 5.51 / 6.48 |
| tip | 77 | 0.28 / 0.35 | 0.55 / 0.69 | 0.83 / 1.04 | 1.10 / 1.38 | 1.64 / 2.06 | 2.18 / 2.74 |
| block | 156 | 0.48 / 0.97 | 0.77 / 1.81 | 1.08 / 2.60 | 1.38 / 3.41 | 1.97 / 4.98 | 2.51 / 6.48 |
| all | 1608 | 0.47 / 0.83 | 0.92 / 1.64 | 1.35 / 2.42 | 1.76 / 3.19 | 2.48 / 4.68 | 3.13 / 6.13 |

### 25th / 75th percentile / largest (m)

| Kind | n | 25 ms late | 50 ms late | 75 ms late | 100 ms late | 150 ms late | 200 ms late |
| --- | --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 0.45 / 0.56 / 0.62 | 0.89 / 1.12 / 1.24 | 1.33 / 1.67 / 1.85 | 1.77 / 2.21 / 2.44 | 2.62 / 3.26 / 3.61 | 3.45 / 4.29 / 4.74 |
| pass | 277 | 0.40 / 0.50 / 0.57 | 0.80 / 1.00 / 1.15 | 1.12 / 1.41 / 1.71 | 1.27 / 1.78 / 2.07 | 1.46 / 2.32 / 2.85 | 1.67 / 2.81 / 3.78 |
| dig | 241 | 0.60 / 0.75 / 0.91 | 1.19 / 1.44 / 1.82 | 1.67 / 2.00 / 2.71 | 1.97 / 2.42 / 3.27 | 2.56 / 3.25 / 4.37 | 3.19 / 4.11 / 5.50 |
| set | 362 | 0.28 / 0.34 / 0.63 | 0.55 / 0.67 / 1.25 | 0.83 / 1.00 / 1.87 | 1.10 / 1.33 / 2.48 | 1.64 / 1.99 / 3.70 | 2.18 / 2.65 / 4.90 |
| spike | 292 | 0.67 / 0.80 / 0.90 | 1.33 / 1.59 / 1.79 | 1.99 / 2.37 / 2.67 | 2.63 / 3.13 / 3.54 | 3.89 / 4.62 / 5.23 | 5.10 / 6.07 / 6.88 |
| tip | 77 | 0.23 / 0.32 / 0.37 | 0.46 / 0.63 / 0.73 | 0.70 / 0.94 / 1.10 | 0.93 / 1.26 / 1.46 | 1.38 / 1.87 / 2.18 | 1.84 / 2.49 / 2.89 |
| block | 156 | 0.20 / 0.81 / 1.08 | 0.35 / 1.46 / 1.92 | 0.51 / 2.15 / 2.79 | 0.66 / 2.83 / 3.65 | 0.95 / 4.06 / 5.33 | 1.24 / 5.31 / 6.95 |
| all | 1608 | 0.33 / 0.68 / 1.08 | 0.64 / 1.33 / 1.92 | 0.95 / 1.89 / 2.79 | 1.23 / 2.40 / 3.65 | 1.74 / 3.46 / 5.33 | 2.27 / 4.41 / 6.95 |

### Share of touches whose snap is over a ball’s width (0.21 m) and over half a metre

| Kind | 25 ms late | 50 ms late | 75 ms late | 100 ms late | 150 ms late | 200 ms late |
| --- | --- | --- | --- | --- | --- | --- |
| serve | 100% / 36% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% |
| pass | 98% / 26% | 99% / 94% | 100% / 96% | 100% / 97% | 100% / 99% | 100% / 99% |
| dig | 100% / 95% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% |
| set | 96% / 1% | 100% / 87% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% |
| spike | 100% / 97% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% |
| tip | 82% / 0% | 100% / 65% | 100% / 95% | 100% / 97% | 100% / 100% | 100% / 100% |
| block | 73% / 49% | 84% / 60% | 85% / 76% | 86% / 79% | 87% / 82% | 88% / 83% |
| all | 95% / 46% | 98% / 90% | 99% / 97% | 99% / 97% | 99% / 98% | 99% / 98% |

### Why: the ball’s speed into and out of each touch, and how soon the next touch comes

"Next touch already made": the share of touches after which the next touch of the rally comes sooner than X ms, so a guest that late is told of two touches at once.

| Kind | Speed in, median (m/s) | Speed out, median (m/s) | Next touch already made, 50 ms late | Next touch already made, 100 ms late | Next touch already made, 150 ms late | Next touch already made, 200 ms late |
| --- | --- | --- | --- | --- | --- | --- |
| serve | 5.1 | 19.1 | 0% | 0% | 0% | 0% |
| pass | 9.4 | 9.1 | 0% | 0% | 0% | 0% |
| dig | 20.0 | 9.8 | 0% | 0% | 0% | 0% |
| set | 6.1 | 7.6 | 0% | 0% | 0% | 0% |
| spike | 6.5 | 29.3 | 26% | 39% | 41% | 41% |
| tip | 6.7 | 6.8 | 0% | 0% | 18% | 31% |
| block | 27.5 | 11.4 | 8% | 8% | 8% | 8% |
| all | 6.8 | 9.8 | 5% | 8% | 9% | 10% |

### What a guest that runs ahead sees

A guest sees someone else's touch a round trip plus its buffer late (17 ms here), less whatever notice the host gave. Three hosts: one that tells of a touch when it happens; one that tells of it ahead when its outcome is known ahead (experiment B, with the dice as they are); one that also flies the ball on from a touch it already knows (chained). "On time": the share of touches the guest shows with no snap at all. The snap is over all touches, 0 for those on time: median / 95th percentile (m).

#### 50 ms round trip: 67 ms late

| Kind | n | Told when it happens: snap | Told ahead when known: on time | snap | Chained: on time | snap |
| --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 1.23 / 1.62 | 61% | 0.00 / 1.23 | 61% | 0.00 / 1.23 |
| pass | 277 | 1.15 / 1.43 | 17% | 1.07 / 1.43 | 17% | 1.07 / 1.43 |
| dig | 241 | 1.70 / 2.13 | 6% | 1.58 / 2.03 | 6% | 1.58 / 2.03 |
| set | 362 | 0.81 / 1.05 | 85% | 0.00 / 0.97 | 85% | 0.00 / 0.97 |
| spike | 292 | 1.91 / 2.25 | 97% | 0.00 / 0.00 | 97% | 0.00 / 0.00 |
| tip | 77 | 0.74 / 0.92 | 96% | 0.00 / 0.00 | 96% | 0.00 / 0.00 |
| block | 156 | 0.97 / 2.34 | 30% | 0.29 / 1.37 | 96% | 0.00 / 0.00 |
| all | 1608 | 1.22 / 2.16 | 56% | 0.00 / 1.76 | 62% | 0.00 / 1.76 |

#### 100 ms round trip: 117 ms late

| Kind | n | Told when it happens: snap | Told ahead when known: on time | snap | Chained: on time | snap |
| --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 2.13 / 2.80 | 46% | 0.21 / 2.14 | 46% | 0.21 / 2.14 |
| pass | 277 | 1.59 / 2.16 | 17% | 1.42 / 2.14 | 17% | 1.42 / 2.14 |
| dig | 241 | 2.48 / 3.13 | 6% | 2.40 / 2.97 | 6% | 2.40 / 2.97 |
| set | 362 | 1.40 / 1.84 | 85% | 0.00 / 1.69 | 85% | 0.00 / 1.69 |
| spike | 292 | 3.29 / 3.88 | 50% | 0.20 / 1.01 | 50% | 0.20 / 1.01 |
| tip | 77 | 1.28 / 1.61 | 66% | 0.00 / 0.28 | 66% | 0.00 / 0.28 |
| block | 156 | 1.59 / 3.95 | 17% | 1.01 / 2.94 | 93% | 0.00 / 1.11 |
| all | 1608 | 2.01 / 3.68 | 43% | 0.41 / 2.64 | 50% | 0.00 / 2.58 |

#### 150 ms round trip: 167 ms late

| Kind | n | Told when it happens: snap | Told ahead when known: on time | snap | Chained: on time | snap |
| --- | --- | --- | --- | --- | --- | --- |
| serve | 203 | 3.02 / 3.94 | 10% | 1.41 / 3.04 | 10% | 1.41 / 3.04 |
| pass | 277 | 1.92 / 3.01 | 17% | 1.63 / 2.76 | 17% | 1.63 / 2.76 |
| dig | 241 | 3.28 / 4.06 | 6% | 3.16 / 3.85 | 6% | 3.16 / 3.85 |
| set | 362 | 2.00 / 2.61 | 85% | 0.00 / 2.41 | 85% | 0.00 / 2.41 |
| spike | 292 | 4.64 / 5.46 | 2% | 1.59 / 2.62 | 2% | 1.59 / 2.62 |
| tip | 77 | 1.82 / 2.29 | 23% | 0.46 / 0.85 | 23% | 0.46 / 0.85 |
| block | 156 | 2.15 / 5.49 | 4% | 1.66 / 4.47 | 48% | 0.04 / 2.29 |
| all | 1608 | 2.70 / 5.17 | 26% | 1.43 / 3.56 | 30% | 1.21 / 3.42 |

### A player’s set

An AI setter’s set is one touch: the ball leaves the hands the tick it arrives. A player’s is two: the catch, when the ball stops falling and loads in the hands, and the push 150 ms later (at the top of the bar). From the Easy set scene of experiment A, on time. The catch’s row is the ball held in the hands against the fall it was in (past 150 ms the push has gone too, which the row leaves out).

| Change of flight | Speed in (m/s) | Speed out (m/s) | 25 ms late | 50 ms late | 75 ms late | 100 ms late | 150 ms late | 200 ms late |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| a player’s set: the catch | 8.5 | 0.6 | 0.20 | 0.40 | 0.61 | 0.82 | 1.26 | 1.72 |
| a player’s set: the push | 0.7 | 8.7 | 0.23 | 0.47 | 0.70 | 0.93 | 1.39 | 1.84 |

(One fixed step is 8.3 ms: 25 ms is 3 steps, 50 ms is 6 steps, 75 ms is 9 steps, 100 ms is 12 steps, 150 ms is 18 steps, 200 ms is 24 steps.)

## D. On-time delivery when a guest runs ahead

A model of the link only: 600,000 commands a case (83 minutes of play at 120 commands a second). The guest's clock is ahead of the host's by `lead = base + k`. "Late": the share of commands the host did not have when it played their tick (it plays the last intent it has instead). Lateness depends on k alone, whatever the base. "Smallest k": the least whole number of ticks of k that keeps late commands under 1 in 1000.

The three links:

- Wired: jitter log-normal, median 1 ms, sigma 0.6, each packet on its own: median 1.0 ms, 95% under 2.7, 99% under 4.1, 99.9% under 6.4 ms.
- Wi-Fi: jitter log-normal, median 4 ms, sigma 1.0 (heavy tail), each packet on its own: median 4.0 ms, 95% under 20.9, 99% under 41.6, 99.9% under 88.6 ms.
- Wi-Fi with stalls: the same, and on average every 4 s the link holds everything for 20 to 80 ms: median 4.1 ms, 95% under 22.8, 99% under 49.0, 99.9% under 90.2 ms.

Loss is independent, packet by packet. A lost packet is not sent again; its commands ride on the next N packets.

### Wired, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 2 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 4 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 8 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 1% | 0 | 100% | 1.0% | 1.0% | 1.0% | 1.0% | 1.0% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 4 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 8 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 0 | 100% | 2.0% | 2.0% | 2.0% | 2.0% | 2.0% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 4 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 8 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 5% | 0 | 100% | 5.0% | 5.0% | 5.0% | 5.0% | 5.0% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 5.0% | 0.24% | 0.01% | 0.01% | 0.01% | 25 ms |
| 5% | 4 | 100% | 5.0% | 0.24% | 0.01% | 0.00% | 0.00% | 25 ms |
| 5% | 8 | 100% | 5.0% | 0.24% | 0.01% | 0.00% | 0.00% | 25 ms |

### Wi-Fi, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 24% | 7.4% | 3.4% | 1.8% | 0.58% | 92 ms |
| 0% | 2 | 100% | 24% | 1.6% | 0.06% | 0.01% | 0.00% | 25 ms |
| 0% | 4 | 100% | 24% | 1.6% | 0.06% | 0.00% | 0.00% | 25 ms |
| 0% | 8 | 100% | 24% | 1.6% | 0.06% | 0.00% | 0.00% | 25 ms |
| 1% | 0 | 100% | 25% | 8.4% | 4.3% | 2.7% | 1.6% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 25% | 1.9% | 0.09% | 0.01% | 0.00% | 25 ms |
| 1% | 4 | 100% | 25% | 1.9% | 0.09% | 0.00% | 0.00% | 25 ms |
| 1% | 8 | 100% | 25% | 1.9% | 0.09% | 0.00% | 0.00% | 25 ms |
| 2% | 0 | 100% | 26% | 9.3% | 5.3% | 3.7% | 2.6% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 26% | 2.2% | 0.12% | 0.02% | 0.00% | 33 ms |
| 2% | 4 | 100% | 26% | 2.2% | 0.12% | 0.00% | 0.00% | 33 ms |
| 2% | 8 | 100% | 26% | 2.2% | 0.12% | 0.00% | 0.00% | 33 ms |
| 5% | 0 | 100% | 28% | 12% | 8.2% | 6.7% | 5.5% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 28% | 3.1% | 0.27% | 0.07% | 0.02% | 33 ms |
| 5% | 4 | 100% | 28% | 3.1% | 0.27% | 0.02% | 0.00% | 33 ms |
| 5% | 8 | 100% | 28% | 3.1% | 0.27% | 0.02% | 0.00% | 33 ms |

### Wi-Fi with stalls, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 25% | 8.4% | 4.2% | 2.4% | 0.93% | 100 ms |
| 0% | 2 | 100% | 25% | 2.6% | 0.84% | 0.60% | 0.28% | 67 ms |
| 0% | 4 | 100% | 25% | 2.6% | 0.84% | 0.59% | 0.27% | 67 ms |
| 0% | 8 | 100% | 25% | 2.6% | 0.84% | 0.59% | 0.26% | 67 ms |
| 1% | 0 | 100% | 26% | 9.3% | 5.2% | 3.4% | 1.9% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 26% | 2.9% | 0.88% | 0.61% | 0.28% | 67 ms |
| 1% | 4 | 100% | 26% | 2.9% | 0.88% | 0.59% | 0.27% | 67 ms |
| 1% | 8 | 100% | 26% | 2.9% | 0.88% | 0.59% | 0.27% | 67 ms |
| 2% | 0 | 100% | 27% | 10% | 6.1% | 4.4% | 2.9% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 27% | 3.2% | 0.92% | 0.62% | 0.29% | 67 ms |
| 2% | 4 | 100% | 27% | 3.2% | 0.92% | 0.60% | 0.27% | 67 ms |
| 2% | 8 | 100% | 27% | 3.2% | 0.92% | 0.60% | 0.27% | 67 ms |
| 5% | 0 | 100% | 29% | 13% | 9.0% | 7.3% | 5.9% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 29% | 4.1% | 1.1% | 0.68% | 0.31% | 75 ms |
| 5% | 4 | 100% | 29% | 4.1% | 1.1% | 0.62% | 0.28% | 67 ms |
| 5% | 8 | 100% | 29% | 4.1% | 1.1% | 0.62% | 0.27% | 67 ms |

### Wired, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 2 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 4 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 8 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 0 | 100% | 51% | 1.0% | 1.0% | 1.0% | 1.0% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.01% | 33 ms |
| 1% | 4 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.00% | 33 ms |
| 1% | 8 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.00% | 33 ms |
| 2% | 0 | 100% | 51% | 2.0% | 2.0% | 2.0% | 2.0% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.04% | 33 ms |
| 2% | 4 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.00% | 33 ms |
| 2% | 8 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.00% | 33 ms |
| 5% | 0 | 100% | 53% | 5.1% | 5.0% | 5.0% | 5.0% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.25% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.01% | 50 ms |
| 5% | 8 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.01% | 50 ms |

### Wi-Fi, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 62% | 15% | 5.6% | 2.6% | 0.78% | 100 ms |
| 0% | 2 | 100% | 62% | 15% | 4.3% | 0.50% | 0.03% | 42 ms |
| 0% | 4 | 100% | 62% | 15% | 4.3% | 0.50% | 0.00% | 42 ms |
| 0% | 8 | 100% | 62% | 15% | 4.3% | 0.50% | 0.00% | 42 ms |
| 1% | 0 | 100% | 63% | 16% | 6.5% | 3.6% | 1.8% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 63% | 16% | 4.9% | 0.69% | 0.07% | 50 ms |
| 1% | 4 | 100% | 63% | 16% | 4.9% | 0.69% | 0.01% | 50 ms |
| 1% | 8 | 100% | 63% | 16% | 4.9% | 0.69% | 0.01% | 50 ms |
| 2% | 0 | 100% | 63% | 17% | 7.5% | 4.6% | 2.8% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 63% | 17% | 5.5% | 0.90% | 0.13% | 58 ms |
| 2% | 4 | 100% | 63% | 17% | 5.5% | 0.90% | 0.03% | 50 ms |
| 2% | 8 | 100% | 63% | 17% | 5.5% | 0.90% | 0.03% | 50 ms |
| 5% | 0 | 100% | 64% | 19% | 10% | 7.5% | 5.8% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 64% | 19% | 7.3% | 1.6% | 0.44% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 64% | 19% | 7.3% | 1.6% | 0.09% | 50 ms |
| 5% | 8 | 100% | 64% | 19% | 7.3% | 1.6% | 0.09% | 50 ms |

### Wi-Fi with stalls, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 63% | 16% | 6.5% | 3.5% | 1.3% | 100 ms |
| 0% | 2 | 100% | 63% | 16% | 5.2% | 1.3% | 0.46% | 75 ms |
| 0% | 4 | 100% | 63% | 16% | 5.2% | 1.3% | 0.43% | 75 ms |
| 0% | 8 | 100% | 63% | 16% | 5.2% | 1.3% | 0.43% | 75 ms |
| 1% | 0 | 100% | 63% | 17% | 7.4% | 4.4% | 2.3% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 63% | 17% | 5.8% | 1.5% | 0.51% | 83 ms |
| 1% | 4 | 100% | 63% | 17% | 5.8% | 1.5% | 0.44% | 75 ms |
| 1% | 8 | 100% | 63% | 17% | 5.8% | 1.5% | 0.44% | 75 ms |
| 2% | 0 | 100% | 63% | 17% | 8.4% | 5.4% | 3.3% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 63% | 17% | 6.4% | 1.7% | 0.59% | 83 ms |
| 2% | 4 | 100% | 63% | 17% | 6.4% | 1.7% | 0.46% | 75 ms |
| 2% | 8 | 100% | 63% | 17% | 6.4% | 1.7% | 0.46% | 75 ms |
| 5% | 0 | 100% | 65% | 20% | 11% | 8.3% | 6.2% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 65% | 20% | 8.3% | 2.5% | 0.90% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 65% | 20% | 8.3% | 2.5% | 0.54% | 83 ms |
| 5% | 8 | 100% | 65% | 20% | 8.3% | 2.5% | 0.54% | 75 ms |

### The lateness of other people’s contacts: 2 x base + k

A touch the host resolves at tick T leaves at once and takes `base` (plus its own jitter, which is left out here) to reach a guest whose clock already reads T + base + k: in the guest’s timeline it is `2 x base + k` late. With the smallest k of each case, a packet every tick:

| Link | k (ms) | base 10 ms (round trip 20) | base 25 ms (round trip 50) | base 50 ms (round trip 100) | base 75 ms (round trip 150) | base 100 ms (round trip 200) |
| --- | --- | --- | --- | --- | --- | --- |
| Wired, no loss, no repeats | 8 | 28 ms | 58 ms | 108 ms | 158 ms | 208 ms |
| Wired, 1% loss, last 2 repeated | 17 | 37 ms | 67 ms | 117 ms | 167 ms | 217 ms |
| Wi-Fi, 1% loss, last 2 repeated | 25 | 45 ms | 75 ms | 125 ms | 175 ms | 225 ms |
| Wi-Fi, 2% loss, last 4 repeated | 33 | 53 ms | 83 ms | 133 ms | 183 ms | 233 ms |
| Wi-Fi, 5% loss, last 8 repeated | 33 | 53 ms | 83 ms | 133 ms | 183 ms | 233 ms |
| Wi-Fi with stalls, 2% loss, last 8 repeated | 67 | 87 ms | 117 ms | 167 ms | 217 ms | 267 ms |

## E. One clock for everyone: shared slow-mo and hit-stop

The 197 rallies of experiment B (10 seeds, 300 s each), each played again through the real frame clock at 60 frames a second, from the toss to the call. "Slowed": the share of real time the clock is under full speed (below 0.99) or stopped. "Longer": how much more real time a rally takes than the same ticks at full speed. "A slow-down every": real seconds of rally for each slow-mo episode or hit-stop.

### (i) Set slow-mo only (today’s default)

| People | Slowed | of it stopped | Longer, mean | Longer, p95 | Extra real time a rally (s) | Slow-mo episodes a rally | Hit-stops a rally | A slow-down every (s) | Longest stretch at full speed, median (s) | Rallies with none |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1: the setter | 13.1% | 0.0% | 6.5% | 13.9% | 0.56 | 0.90 | 0.00 | 10.3 | 4.9 | 34% |
| 1: an outside hitter | 0.2% | 0.0% | 0.1% | 0.0% | 0.01 | 0.02 | 0.00 | 561.7 | 5.4 | 98% |
| 1: the middle | 1.4% | 0.0% | 0.3% | 2.1% | 0.03 | 0.21 | 0.00 | 40.2 | 5.4 | 79% |
| 1: the opposite | 0.1% | 0.0% | 0.0% | 0.0% | 0.00 | 0.01 | 0.00 | 1684.1 | 5.4 | 99% |
| 1: the libero | 1.2% | 0.0% | 0.5% | 2.7% | 0.04 | 0.09 | 0.00 | 99.6 | 5.4 | 92% |
| 2: setter and outside, one side | 13.3% | 0.0% | 6.5% | 13.9% | 0.57 | 0.91 | 0.00 | 10.1 | 4.9 | 33% |
| 4: setter and outside, both sides | 24.2% | 0.0% | 12.6% | 16.2% | 1.11 | 1.79 | 0.00 | 5.6 | 3.3 | 4% |
| 6: one whole side | 19.0% | 0.0% | 8.7% | 13.9% | 0.76 | 1.56 | 0.00 | 6.0 | 3.7 | 2% |
| 12: everyone | 34.3% | 0.0% | 16.9% | 21.3% | 1.49 | 3.07 | 0.00 | 3.4 | 2.2 | 0% |

### (ii) Set slow-mo and the spike slow-mo assist

| People | Slowed | of it stopped | Longer, mean | Longer, p95 | Extra real time a rally (s) | Slow-mo episodes a rally | Hit-stops a rally | A slow-down every (s) | Longest stretch at full speed, median (s) | Rallies with none |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1: the setter | 13.6% | 0.0% | 6.7% | 14.6% | 0.59 | 0.90 | 0.00 | 10.3 | 4.9 | 34% |
| 1: an outside hitter | 6.7% | 0.0% | 1.8% | 5.3% | 0.16 | 0.92 | 0.00 | 9.5 | 5.0 | 47% |
| 1: the middle | 6.7% | 0.0% | 1.3% | 6.1% | 0.11 | 1.31 | 0.00 | 6.6 | 4.7 | 24% |
| 1: the opposite | 3.5% | 0.0% | 0.8% | 3.9% | 0.07 | 0.54 | 0.00 | 16.0 | 5.1 | 61% |
| 1: the libero | 1.2% | 0.0% | 0.5% | 2.7% | 0.04 | 0.09 | 0.00 | 99.6 | 5.4 | 92% |
| 2: setter and outside, one side | 19.5% | 0.0% | 8.5% | 18.1% | 0.74 | 1.81 | 0.00 | 5.2 | 4.6 | 22% |
| 4: setter and outside, both sides | 34.1% | 0.0% | 16.0% | 20.7% | 1.41 | 3.42 | 0.00 | 3.0 | 3.2 | 4% |
| 6: one whole side | 30.7% | 0.0% | 12.8% | 20.8% | 1.11 | 3.41 | 0.00 | 2.9 | 3.2 | 2% |
| 12: everyone | 50.1% | 0.0% | 24.3% | 29.5% | 2.15 | 5.90 | 0.00 | 1.9 | 1.9 | 0% |

### (iii) Hit-stop only, 20% of people’s swings Perfect

| People | Slowed | of it stopped | Longer, mean | Longer, p95 | Extra real time a rally (s) | Slow-mo episodes a rally | Hit-stops a rally | A slow-down every (s) | Longest stretch at full speed, median (s) | Rallies with none |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1: the setter | 0.0% | 0.0% | 0.0% | 0.0% | 0.00 | 0.00 | 0.00 | – | 5.5 | 100% |
| 1: an outside hitter | 0.1% | 0.1% | 0.1% | 1.0% | 0.01 | 0.00 | 0.14 | 60.2 | 5.4 | 88% |
| 1: the middle | 0.1% | 0.1% | 0.1% | 1.0% | 0.01 | 0.00 | 0.14 | 60.2 | 5.4 | 87% |
| 1: the opposite | 0.0% | 0.0% | 0.0% | 0.0% | 0.00 | 0.00 | 0.04 | 210.6 | 5.4 | 96% |
| 1: the libero | 0.0% | 0.0% | 0.0% | 0.0% | 0.00 | 0.00 | 0.00 | – | 5.4 | 100% |
| 2: setter and outside, one side | 0.1% | 0.1% | 0.1% | 0.9% | 0.01 | 0.00 | 0.14 | 61.2 | 5.5 | 88% |
| 4: setter and outside, both sides | 0.2% | 0.2% | 0.2% | 1.1% | 0.02 | 0.00 | 0.20 | 43.5 | 5.5 | 83% |
| 6: one whole side | 0.3% | 0.3% | 0.3% | 2.0% | 0.03 | 0.00 | 0.43 | 20.5 | 5.4 | 66% |
| 12: everyone | 0.6% | 0.6% | 0.6% | 2.6% | 0.06 | 0.00 | 0.80 | 11.1 | 5.3 | 47% |

### (iii) Hit-stop only, 50% of people’s swings Perfect

| People | Slowed | of it stopped | Longer, mean | Longer, p95 | Extra real time a rally (s) | Slow-mo episodes a rally | Hit-stops a rally | A slow-down every (s) | Longest stretch at full speed, median (s) | Rallies with none |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1: the setter | 0.0% | 0.0% | 0.0% | 0.0% | 0.00 | 0.00 | 0.00 | – | 5.5 | 100% |
| 1: an outside hitter | 0.2% | 0.2% | 0.2% | 1.9% | 0.02 | 0.00 | 0.24 | 35.2 | 5.4 | 81% |
| 1: the middle | 0.1% | 0.1% | 0.1% | 1.0% | 0.01 | 0.00 | 0.20 | 43.2 | 5.4 | 84% |
| 1: the opposite | 0.1% | 0.1% | 0.1% | 0.6% | 0.01 | 0.00 | 0.09 | 93.6 | 5.4 | 92% |
| 1: the libero | 0.0% | 0.0% | 0.0% | 0.0% | 0.00 | 0.00 | 0.00 | – | 5.4 | 100% |
| 2: setter and outside, one side | 0.2% | 0.2% | 0.2% | 1.9% | 0.02 | 0.00 | 0.24 | 35.7 | 5.4 | 81% |
| 4: setter and outside, both sides | 0.4% | 0.4% | 0.4% | 2.0% | 0.04 | 0.00 | 0.47 | 19.0 | 5.4 | 68% |
| 6: one whole side | 0.7% | 0.7% | 0.7% | 2.4% | 0.06 | 0.00 | 0.81 | 10.8 | 5.2 | 43% |
| 12: everyone | 1.4% | 1.4% | 1.4% | 4.3% | 0.13 | 0.00 | 1.64 | 5.5 | 4.9 | 18% |

### All three together, 50% Perfect

| People | Slowed | of it stopped | Longer, mean | Longer, p95 | Extra real time a rally (s) | Slow-mo episodes a rally | Hit-stops a rally | A slow-down every (s) | Longest stretch at full speed, median (s) | Rallies with none |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1: the setter | 13.6% | 0.0% | 6.7% | 14.6% | 0.59 | 0.90 | 0.00 | 10.3 | 4.9 | 34% |
| 1: an outside hitter | 6.7% | 0.2% | 2.0% | 6.7% | 0.17 | 0.91 | 0.24 | 7.5 | 5.0 | 47% |
| 1: the middle | 6.7% | 0.1% | 1.4% | 6.2% | 0.12 | 1.31 | 0.20 | 5.7 | 4.7 | 24% |
| 1: the opposite | 3.5% | 0.1% | 0.9% | 4.3% | 0.08 | 0.54 | 0.09 | 13.7 | 5.1 | 61% |
| 1: the libero | 1.2% | 0.0% | 0.5% | 2.7% | 0.04 | 0.09 | 0.00 | 99.6 | 5.4 | 92% |
| 2: setter and outside, one side | 19.5% | 0.2% | 8.7% | 18.8% | 0.76 | 1.81 | 0.24 | 4.6 | 4.6 | 22% |
| 4: setter and outside, both sides | 34.0% | 0.4% | 16.4% | 21.4% | 1.44 | 3.42 | 0.47 | 2.6 | 3.2 | 4% |
| 6: one whole side | 30.6% | 0.6% | 13.3% | 22.0% | 1.16 | 3.41 | 0.81 | 2.3 | 3.3 | 2% |
| 12: everyone | 50.2% | 1.1% | 25.6% | 30.9% | 2.26 | 5.90 | 1.64 | 1.5 | 1.9 | 0% |

### How much warning the host has before each effect starts

For every machine to start an effect on the same tick, the host has to know of it one round trip and one buffer ahead: a guest's clock runs one way plus the buffer ahead of the host's, and the news takes one way to reach it. The buffer is taken as 17 ms (two ticks; experiment D). 560 set slow-mo episodes that ended in that athlete's set (of 696 the trigger would fire for), 1341 spike slow-mo episodes, 292 spikes, 56 stuff blocks, any athlete, as if a person played it.

| Effect: warning counted from | n | Warning, 5 / 25 / 50 / 75 / 95 (ms) | Same tick everywhere at 25 ms one way (needs 67 ms) | Same tick everywhere at 50 ms one way (needs 117 ms) | Same tick everywhere at 75 ms one way (needs 167 ms) | Same tick everywhere at 100 ms one way (needs 217 ms) |
| --- | --- | --- | --- | --- | --- | --- |
| Set slow-mo starts (0.35 s before the catch): since the set was seen coming | 560 | 100 / 125 / 675 / 1017 / 1175 | 96% | 95% | 72% | 70% |
| Spike slow-mo starts (0.35 s before the ball’s best moment): since the athlete left the floor | 1341 | 0 / 50 / 75 / 300 / 458 | 73% | 39% | 37% | 36% |
| Spike slow-mo starts: since the jump button went down | 1341 | 83 / 283 / 358 / 383 / 575 | 100% | 89% | 87% | 86% |
| Hit-stop on a Perfect spike: since its release (the grade is fixed there) | 292 | 92 / 100 / 117 / 125 / 142 | 100% | 51% | 3% | 1% |
| Hit-stop on a stuff block: since the attack’s contact | 56 | 25 / 33 / 42 / 52 / 92 | 18% | 0% | 0% | 0% |
| Hit-stop on a stuff block: since the attack’s release, when its outcome was known then | 56 | 108 / 140 / 154 / 175 / 202 | 98% | 95% | 34% | 0% |

#### Set slow-mo: how well its start can be told ahead

The start is "the catch is 0.35 s away", and the catch moves while the setter does. Told one round trip and a buffer ahead from the catch as then predicted, how many ticks off the real start is the start that was told (episodes with that much warning only).

| One way (ms) | n | Right to the tick | Within 2 ticks | Off by, 5 / 50 / 95 (ticks) |
| --- | --- | --- | --- | --- |
| 25 | 536 | 67% | 100% | 0 / 0 / 1 |
| 50 | 530 | 65% | 94% | 0 / 0 / 6 |
| 75 | 403 | 30% | 39% | 0 / 6 / 7 |
| 100 | 393 | 30% | 39% | 0 / 6 / 7 |

### A guest whose clock follows the host’s tick count

Its clock is the last host tick it heard, plus the time since, plus its lead (one way plus the 17 ms buffer): right while the host runs at full speed. When the host stops for a hit-stop at tick T (78 to 105 ms for these spikes, median 104 ms), the guest hears of it one way later and has already run on. "Past the contact": how far past tick T its picture is when it stops. "Past its place": how far that is beyond where it should be (its lead ahead of the host). The ball: how far down its new flight a spiked ball is in that picture (the 292 spikes of the rallies).

| One way (ms) | Past the contact (ms) | Past the contact (ticks) | Past its place (ticks) | Ball from the hand, median (m) | Ball from the hand, p95 (m) |
| --- | --- | --- | --- | --- | --- |
| 25 | 67 | 8 | 3 | 1.91 | 2.11 |
| 50 | 117 | 14 | 6 | 3.30 | 3.64 |
| 75 | 167 | 20 | 9 | 4.66 | 5.13 |
| 100 | 217 | 26 | 12 | 5.98 | 6.59 |

The same guest through a person’s set with the set slow-mo on (the host at half speed for the 0.35 s before the catch, a quarter while the ball loads): its clock runs ahead of its place while the host slows, and falls back when the host speeds up. It never falls behind, so its commands are never late for this reason. The ball falls onto a setter’s hands at 6.1 m/s (median of the rallies’ sets) and moves at 0.6 m/s in them.

| One way (ms) | Furthest ahead of its place (ticks) | (ms of play) | Ahead at the catch (ticks) | Ball lower than it should be at the catch (m) | Ball off in the hands, at worst (m) |
| --- | --- | --- | --- | --- | --- |
| 25 | 3.0 | 25 | 2.0 | 0.10 | 0.01 |
| 50 | 4.5 | 37 | 3.0 | 0.15 | 0.02 |
| 75 | 7.5 | 62 | 5.0 | 0.25 | 0.04 |
| 100 | 9.0 | 75 | 6.0 | 0.30 | 0.04 |

### The clock eases in real frames: the same set on machines that draw at different rates

`Pace` eases its speed once a frame, by the frame’s real length, and reads the assists’ facts once a frame. Two machines that are handed the same facts but draw at different rates therefore give the same four real seconds a different number of ticks. One person’s set (0.35 s at half speed, the load at a quarter), 4 s of real time:

| Frames a second | Play in 4 s of real time (s) | Against 60 a second (ms of play) | (ticks) |
| --- | --- | --- | --- |
| 30 | 3.3000 | 4.2 | 0.5 |
| 50 | 3.3150 | 19.2 | 2.3 |
| 60 | 3.2958 | 0.0 | 0.0 |
| 75 | 3.3067 | 10.8 | 1.3 |
| 120 | 3.3000 | 4.2 | 0.5 |
| 144 | 3.3056 | 9.7 | 1.2 |
| 240 | 3.3063 | 10.4 | 1.2 |
