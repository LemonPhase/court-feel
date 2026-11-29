# Several humans in the Mini Rally: what breaks, tried headlessly

A structural probe, no networking: every seat is in one process. The Mini Rally (`src/game/modes/miniRally.ts`, mode id `rally`) was built headlessly with one to twelve human seats on either side of the net, each seat driven by the app's own autopilots, and played for five simulated minutes a run.

- **Base commit:** `1b14aa8` (this checkout's `HEAD`). Every `file:line` below is for that commit, unpatched. The worktree the probe ran in was created at `62f0cd9` (an older `main`); it was moved to `1b14aa8` and the probe ported, so the numbers here are from `1b14aa8`. Two "before" measurements were only taken on `62f0cd9` and say so. `origin/main` (`c9c2da6`) is a few pull requests ahead: in `src/ai/team.ts` it moves the lines after 446 down by 1 to 20 and changes nothing cited here.
- **`probe.patch`** (next to this file) is `git diff` of everything the probe changed: six files under `src/` (about 300 lines) and seven new files under `tests/probe/`. It is throwaway code and is not meant to be applied. Two architecture tests fail on it, as they should: it writes a number into a drill, and it hands the autopilots a stand-in for `Game` with a cast.
- **To run it again:** apply the patch on `1b14aa8`, then `PROBE_STEPS=z,a,b,c,d,s PROBE_SECONDS=300 PROBE_SEEDS=2024,7 npx vitest run tests/probe/steps.test.ts --silent=false`. `tests/probe/step0.test.ts` is the drill as it is on main: run it with only the `tests/probe/` part of the patch applied. `replay.test.ts`, `leaveJoin.test.ts` and `pipe.test.ts` are the three side experiments below.

## The answer in short

Nothing blocked. With about 300 lines changed in six files, rallies with humans on both sides ran for 300 s in each of 46 runs (23 casts, two seeds), up to twelve humans and no AI at all, with no exception, no broken invariant, every slot filled once, and not one step on which a brain was sent to a ball the coordinator had given to a human. Humans served from both sides. The same changes leave solo play exactly as it was: ten solo runs of 120 s give the same fingerprint before and after, and the 1040 play tests pass.

The simulation, the seat, the contact system and the judge are already seat-neutral and side-neutral. So is most of `TeamAI`: it asks `a.isUser` about each athlete, and `userSlot` only matters in four places. What assumes one human at home is concentrated in `MiniRally`: its cast, its setter calls, its serve, and every word it puts on the screen.

Three things were found that the static reading would not have shown:

1. **A setter in any seat but seat 0 gets no auto jump set**, and every other seat gets seat 0's: the seat asks the drill "is the next ball the player's to set" with no athlete (`src/game/seat.ts:148,217`, and the comment at `:38-41` says so). Measured: a home setter in seat 0 set 9 of 14 balls in the air; the same setter in seat 1 set 0 of 12, and an away setter 0 of 13. With the question asked about an athlete: 8 of 12 and 11 of 12.
2. **A human setter cannot set a human hitter.** The drill's set options are built from AI hitters' brains only (`miniRally.ts:109-120`, `callRuns.ts:50-59`). With a human setter and a human outside on one team, the outside got no set in 180 s.
3. **A replay from the log of every seat's intents does not give the same play**, although the same seed twice does. The ball's predicted path is worked out the first time anyone asks after a touch, with the asker's clock (`src/game/ballEntity.ts:154-163`). A brain asks after the step's clock has moved on (`simulation.ts:157-158`) and an autopilot or the display asks before, so who asks first shifts every predicted time by one step (1/120 s). With the ball read at the same moments in both runs the replay is identical. This is not about several seats, but any multi-seat tool that replays commands meets it.

## 1. The single-player assumptions

Classes: **rename** (a mechanical change, nothing to decide), **per seat** (one value has to become one for each seat or athlete), **decision** (the owner has to say what the game should do).

The key to the table: `Athlete.isUser` (`src/game/athlete.ts:104`, set by `Seat` at `seat.ts:75,103`) carries three meanings today. (a) "a seat plays this athlete, give it no brain and no job": that reading is right for any number of humans. (b) "this athlete gets the help the player gets": right per athlete, but a decision once humans face each other. (c) "this machine's player": wrong as soon as there is a second human, and it is only read that way in the display.

### The simulation, the seat, the contact system

| Where | What it assumes | For N humans on either side | Class |
|---|---|---|---|
| `src/game/simulation.ts:71,110-121` | Any number of seats, `seatOf(a)`. `Seat.id` is the index at the time it was added (`:112`) and there is no way to remove one. | Works. A player who leaves needs `removeSeat`. | rename |
| `src/game/simulation.ts:123-129` | `me` is seat 0's athlete. | Fine as "this machine's player" in the app. A drill must stop reading it for rules. | rename |
| `src/game/simulation.ts:160,162,165` | Every seat is stepped: `beforeStep`, the air magnet, the held actions. | Works for N. | none |
| `src/game/seat.ts:38-42,148,217` | `drill.userSetsNext()` takes no athlete: the drill answers for `g.me`. Auto jump set, what the arms get ready for, and the set-step assist all hang on it. | `userSetsNext(a)`. Probe: 6 lines in `seat.ts`, 1 in `simulation.ts:60`, 1 in `mode.ts:174`, 7 in `miniRally.ts:257-261`. | per seat |
| `src/game/seat.ts:23,61,156-176` | `autoJumpSet`, `serveKind`, `place`, `walkTo` are the seat's own. | Already per seat. | none |
| `src/game/simulation.ts:19-23,94-95` | `aimAssist(a)`, `setAssist(a)` take the athlete. The app answers with one setting whoever asks (`src/app/game.ts:256-257`). | Each seat's host answers its own. | per seat |
| `src/game/simulation.ts:25,45,96,103`; `src/game/contact.ts:76-77,1141,1147` | `setByFeel()` and `setLevel()` take no athlete: one set difficulty and one "by feel" for everyone who sets. | `setLevel(a)`, `setByFeel(a)`, or one value for the room. | decision, then per seat |
| `src/game/simulation.ts:107`; `src/game/contact.ts:1284,1488` | An attack is aimed where its seat looks. | Already per seat. Works for the away side: `aimTargetFromLook` takes `side`. | none |
| `src/game/contact.ts:1701-1703` | One `serving` athlete and one `serveKind` at a time. | Fine: one ball, one serve. | none |
| `src/game/contact.ts:1282` | A human's set with no key pressed goes to the outside (`DEFAULT_PICK`), never where they look. | Fine per athlete, but the "outside" option must exist when the outside is human (finding 2). | per seat |
| `src/game/contact.ts:488,504` | Only a human is judged for a foot fault; an AI serve is never out. | Per athlete already. Whether a human's rally serve can fault is section 3. | decision |
| `src/game/contact.ts:510,576,600,887`; `src/game/blockHands.ts:104-109,163,190`; `src/ai/hitter.ts:437,521-522,592`; `src/ai/blocker.ts:332`; `src/ai/greenBite.ts:52`; `src/ai/setter.ts:141`; `src/game/plays.ts:92` | Playability rules that tell a human from an AI: the AI shanks a human's hard spike more, an AI block is softer and narrower against a human's attack and beaten by a human's green set, an AI hitter now and then misreads a human's block, an AI setter never sets a human a sloppy ball. | All are per athlete, so they apply to every human on both sides without a change. Whether they should, when humans face humans, is the owner's. | decision |
| `src/game/intent.ts:47-53,85-107` | A `Command` carries its seat; the command keys are in each seat's intent. | Already per seat. Only seat 0's are read (next table). | none |

### The drill host and the Mini Rally

| Where | What it assumes | For N humans on either side | Class |
|---|---|---|---|
| `src/game/modes/mode.ts:76-96` (`DrillHost`) | One user: `me`, `keyPressed`, `settings`, `serveKind`, `autoUser`, `placeUser`, `returnUser`, `userReturning`, `wheelOpen`, `tutorial`. | A roster (`athlete`, `side`, `slot`) and questions asked about an athlete. `placeUser` and `returnUser` are `seatOf(a).place` and `.walkTo` already. | per seat |
| `src/game/modes/mode.ts:127-130` | A drill has one `position`. | The roster replaces it. | per seat |
| `src/game/modes/mode.ts:133` | The drill's keys are seat 0's. | `keyPressedBy(a, code)`. Probe: 8 lines. | per seat |
| `src/game/modes/mode.ts:122-125,189-193` | One `score`, `streak`, `bestStreak`: the user's. | A rally has a score for each side; a streak is this machine's display. | decision |
| `src/game/modes/mode.ts:158-160`; `miniRally.ts:450-457` | `userBall()`: is the ball in the air the user's rep (the replay key reads it). | `userBall(a)`, or leave it: replays are solo only (ADR 0011). | per seat |
| `miniRally.ts:89-106` | The user is at home in `USER_SLOT[position]`; every away athlete is an AI. | One loop over both teams from the roster. Probe: 16 lines, same seeds, same order, solo fingerprint unchanged. | per seat |
| `src/ai/team.ts:42` (`USER_SLOT`) | Five positions for six slots: nobody can be `OH2`, the back-row outside who hits the pipe and serves. | A seat needs a slot, not a position. | decision |
| `miniRally.ts:86,108-127,246-253` | `userSetter` and `userSetsKeys` are `this.position === 'S'` or `'L'`: the setter is seat 0 or nobody. One `SetterCalls`, one `hitters` map, for home. | The setter calls belong to a side. Probe: a `SetSide` for each team (about 80 lines), home's being the objects that are there now. | per seat |
| `miniRally.ts:109-120`; `src/game/callRuns.ts:39-59` | A hitter a human can set is an athlete plus a `HitterBrain`. | A human hitter needs an entry without a brain, and their own route in it. | decision |
| `miniRally.ts:351-357` | `setOptions(a)` answers with the home hitters and the home setter spot whatever side `a` is on. | By `a.side`, with `SETTER_SPOT` mirrored. | per seat |
| `miniRally.ts:359-361` | `setPick(a)` is only `g.me`'s. | The pick of the side's human setter. | per seat |
| `miniRally.ts:144-152,159-161,308-309`; `src/ai/team.ts:621-631,736-741` | One route call (keys 1 to 5), seat 0's, stored on the home team as `userPlay`. | A route for each human hitter, on either team. | per seat |
| `miniRally.ts:229-232` | Only `g.me` is put on a spot or walked back, facing yaw 0. `TeamAI.place` skips every human (`team.ts:707`). | Every human, through their seat, facing their own net. Probe: 15 lines. | per seat |
| `miniRally.ts:257-261` | `userSetsNext()` is about `g.me` and the home team. | About an athlete and their team. | per seat |
| `miniRally.ts:273-306` | Each frame: seat 0's keys (pick, call, H for help), the call sheet and the floor ring. Keys and display in one function. | The keys per seat; the sheet and the ring for this machine's seat only. | per seat |
| `miniRally.ts:391` | `canServe`: never a human. | The server may be a human. | decision |
| `miniRally.ts:523` | The serve waits while `g.wheelOpen`: one machine's play wheel holds the point. | A shared session has no wheel (`intent.ts:83`, ADR 0011), or it must not hold the serve. | decision |
| `miniRally.ts:429-431` | N restarts the point for the one user. | Who may, if anyone. | decision |
| `miniRally.ts:468-470,472-485` | `yours`, and `mine = lt.athlete === g.me`; the home calls lock and free on the home touches. | Per side, and `mine` is "a human of that side". | per seat |
| `miniRally.ts:130,135-141,168-194,263-271,284,394-427,486-503,507-519,595,617-621` | Every word is from seat 0's eyes at home: the title, "YOU a : b THEM", "your serve", "POINT YOU", "YOUR KILL" (said for any human's kill, the away side's too), the hints, "Your ball!", the setter's bubble, "MINE!", the jump-serve call, the ball marker's colour, the crowd. | The drill reports facts (who won the point and why, whose ball it is) and each machine words them for its own seat. The next step ADR 0010 already names (`mode.ts:33-35`). | per seat |
| `miniRally.ts:442-447`; `team.ts:1432-1436` | A jump serve is read off the server's brain. | A human server has no brain: read their toss from the contact system. | per seat |
| `miniRally.ts:577` | `userTouches` counts `g.me`'s touches. Nothing reads it. | Delete, or per seat. | rename |
| `miniRally.ts:612-621` | The score is home and away; the banner and the streak are "mine is home". | The score is already side-neutral. The words are not. | per seat |

### The team coordinator (`src/ai/team.ts`)

| Where | What it assumes | For N humans on either side | Class |
|---|---|---|---|
| `team.ts:678-686` | `add(slot, a, isUser)`: a human gets no brain. `userSlot` is one field, overwritten by the last human added. | The no-brain half is right for N. `userSlot` becomes the set of human slots. | per seat |
| `team.ts:617,731-741,773-787,797-825,924-939` | `user`, `userRoute()`, the play that "fits round your route", the hitter who gives way to you: one human hitter. | A route for each human hitter. A play has to fit round all of them, or the setter calls none. | per seat |
| `team.ts:620,939,1124-1127` | `userSetBias` 0.6: the AI setter sets "the user" six times in ten. With two human hitters only the last one added gets it. | Shared between the human hitters, or dropped. | decision |
| `team.ts:980-983,1144-1146` | A quick's place along the net, and a called tempo, come from the one `userPlay` for any human hitter. A human middle in another seat would get seat 0's call. | The route of the hitter being set. | per seat |
| `team.ts:563,570-575,1624` | `userHelpFor`: the one user's HELP on a second ball. | Per ball, so one field is enough: only one human sets a ball. | none |
| `team.ts:1255` | The seam preference: a ball between two players goes to the libero or to "the user". Two humans side by side both get it. | Who takes a seam ball between two humans. | decision |
| `team.ts:1426,1717,1726,1768,1950,2018,2053` | A human is never given a job, a read spot, a cover spot or a split step. | Right for N. A human who does not go for their ball is covered by nobody (as in solo). | decision |
| `team.ts:1500,1512,1527,1534-1535,1887` | The libero takes a ball off a human only early and with a call; the passers do not close in on a human's serve. | Per athlete already. | none |
| `team.ts:1616-1679` | A human setter (or a human libero backing up) is left the second ball unless they ask for help. | Per athlete already. Worked for a human setter on either side. | none |
| `team.ts:2063-2069` | The server is `OH2`, or `OPP` when `userSlot` is `OH2`, and has a brain (`this.brains.get(server)!`). | Throws when the server is human. Who serves is a decision. Probe: `server()`, 16 lines. | decision |
| `team.ts:38,1923` | No rotation: the setter is always back row, the front row is always `OH1`, `MB`, `OPP`. | Section 3. | decision |

### The app and the autopilots

| Where | What it assumes | For N humans on either side | Class |
|---|---|---|---|
| `src/app/game.ts:91,104,223-228,331-343,472-484` | One `seat`, one `Input`, one camera, one HUD. | Right for this machine's player. The other seats need a source of intents (ADR 0011). | per seat |
| `src/app/game.ts:256-258,269` | The settings hooks answer the same for every athlete. | Per seat, see section 4. | per seat |
| `src/app/game.ts:706` | The grade and the speed are shown for any human's touch. | `a === this.me`. | rename |
| `src/app/game.ts:1215` | Every human's body is drawn as "seen from its own eyes" in first person. | `a === this.me`. | rename |
| `src/fx/effects.ts:285,311`; `src/ui/touchControls.ts:398` | The landing shake, the attempt tracker and hit-stop, and the phone's buzz fire for any human. | `a === me`. (Hit-stop is ADR 0011's to settle.) | rename |
| `src/app/game.ts:1075-1099`; `src/app/pace.ts` | Slow-mo follows `me`. | Solo only (ADR 0011). | decision, made |
| `src/app/bot.ts:94,399,489,651` | An autopilot takes the whole `Game`. It uses 13 members: `me`, `ball`, `env`, `contact`, `simTime`, `athletes`, `input` (`down`, `up`, `isDown`), `rig` (`yaw`, `pitch`, `mode`), `mode`, `settings.setLevel`, `timeScale`, `slowmo`, `inputTime()`, `serveKind`. | A `BotHost` interface of those 13. Then a seat's autopilot needs no app and no cast. | rename |
| `src/app/bot.ts:36,115,502` | `mode.home` is "my team". | The seat's team. | rename |
| `src/app/bot.ts:150,164,304,309,337,410,536,623-627,709,739,745` | The home side: yaw 0 faces the net, the attack is aimed at `(2.5, -7)`, the serves at `z = -7.3`. | `netYaw(me.side)` and the aims mirrored. Probe: 15 edits, the home side unchanged. | rename |
| `src/app/game.ts:1049-1062` | One autopilot for a drill: in the rally an outside only attacks, a libero only passes, a setter only sets. | A rally seat needs all of them in turn, and feet between touches (the probe's `SeatHands`). | per seat |

## 2. Trying it

### The harness and the hands

`tests/probe/multiSeat.ts` is `tests/headlessGame.ts` with a list of humans (`side`, `slot`) in place of one position. Each human has an athlete, a seat with a new player's settings (`autoJumpSet` on, aim assists at their defaults), and hands.

**The autopilots can be reused, and were.** What it took:

- A stand-in for `Game` with the 13 members above, and a stand-in for `Input` (30 lines: `down`, `up`, `isDown`, the three edge readers and an idle stick). Each seat has its own, and its own "camera" (`yaw`, `pitch`). The frame is the app's: the autopilot presses, `readIntent` reads, the autopilot steers, the seat hears. **S**, but done properly it is the `BotHost` interface, since `tests/architecture.test.ts` forbids the cast: **M**.
- 15 edits in `src/app/bot.ts` so that an autopilot plays the away side. **S**: each is `0` to `netYaw(me.side)` or an aim times `me.side`, and the home side is unchanged.
- One autopilot is not enough for a rally seat. `SeatHands` picks one at a time from what the coordinator says is this athlete's (`receiver`, `secondBy`, `setFor`, `freeBall`, and the drill's `canServe`): serve, pass, set, block, spike. It makes a new one for each job and lets go of every button between jobs.
- Two things the app has no autopilot for, written in the probe: a platform under a ball of our own side (a HELP ball, a ball off our block: `BumpHands`, 45 lines), and feet between touches. An autopilot stands still between touches, and nobody moves a human, so each seat walks to `team.formSpot(form, slot)` when it has nothing to do.

All hands are "perfect" quality, so every seat is the same hands. That says nothing about balance: the spike autopilot always aims at the same spot and is blocked a lot, and a perfect set is a green set, which the game rewards. The scores below are those quirks.

### What was watched

For every step of every run: `brokenInvariants` (`tests/invariants.ts`), exceptions, and four checks of the cast: each team has six different athletes in six slots; no human athlete has a brain; at most one brain a team is sent to the ball (`job` is `receive`, `set` or `free`); no brain is sent to the ball while the coordinator's `receiver` or `secondBy` is a human. Also how often two team-mates on the floor are within 0.3 m of each other.

### Step 0: main as it is (`tests/probe/step0.test.ts`, 180 s each, seed 2024)

The drill is built for one human; the others are seated on athletes the drill made, after its setup.

| Run | Result |
|---|---|
| 0a one human at home, hands still | Runs. 17 points, 1 : 16. |
| 0b, 0c, 0d one human (OH1, S, L), autopilots | Runs: the autopilots drive a seat headlessly. 13, 14 and 10 points. The setter sets 7 of 7 perfect, 5 in the air. |
| 0e a second seat on the AI setter, its brain left on | Runs, and the seat never sets: 0 touches, 0 : 17. The brain steps first and writes the athlete's commands every step (`simulation.ts:158`), so the seat and the brain fight. `humanWithBrain` on all 21600 steps. |
| 0f the same, the brain taken off (`sim.brains` and `team.brains`) | Plays: 14 points, 8 : 6, the second seat sets 7 perfect. Two faults: 0 of 7 sets in the air (finding 1), and the human outside in seat 0 gets no set at all (finding 2). |
| 0g a second seat on the home back-row outside (the server) | **Throws** at 24.3 s, the first home serve: `TypeError: Cannot set properties of undefined (setting 'job')` at `TeamAI.serve` (`src/ai/team.ts:2066`). |
| 0h a seat on an away athlete, the brain taken off | Plays: 13 points. The simulation takes an away human. The autopilot does not: both its attacks lost the point (it aims at its own court). |

### Steps (a) to (d), with the probe's changes (300 s, seeds 2024 and 7)

Each failure, the smallest change that got past it, and its size (S under an hour, M a day, L several days):

| # | What broke | Where | The change in the probe | Size |
|---|---|---|---|---|
| 1 | A seat on an athlete with a brain: the two fight (0e). | `team.ts:678-686`, `simulation.ts:158` | The drill is told of every human before it builds the cast (`DrillHost.humans`), and gives those slots no brain. 16 lines in `miniRally.ts`, 12 in `mode.ts`. | **S**: `add(slot, a, true)` already does the right thing for any number. |
| 2 | A human who is not `g.me` is never put on their spot: they stand where they were made. | `miniRally.ts:229-232`, `team.ts:707` | A loop over the roster; `placeHuman` and `returnHuman` are `seatOf(a).place` and `.walkTo`. 15 lines. | **S**: the seat owns the walk back on this base. |
| 3 | The team's server is human: it throws (0g). With six humans on a side nobody else can serve. | `team.ts:2063-2069` | `TeamAI.server()`: the first of `OH2, OPP, OH1, MB, S, L` a brain plays, else a human; `serve()` gives a human no job. 16 lines. | **S** to stop the throw. |
| 4 | A human may not serve. | `miniRally.ts:391`, `:523-541` | The server is chosen at `prepare`, a human server is put behind their end line, and `canServe` lets them. 12 lines. | **S** in the probe, **M** done properly: section 3 lists what a human's serve in a rally still lacks, and each item is a rule of the game. |
| 5 | A human setter on the away side sets the home team's hitters, at the home side's spots. On `62f0cd9`, before the fix: 14 perfect sets, 11 of 15 points ended OUT, 14 : 1 to home. | `miniRally.ts:351-357` | A `SetSide` for each team: its `SetterCalls`, its hitters' brains, its `oos`. `setOptions`, `setPick`, the lock and the free of the calls go by side. About 80 lines. | **M**: mechanical, but it is the drill's most tangled state and every line of it is solo play. The probe's version leaves the solo fingerprint unchanged. |
| 6 | A human setter in a seat other than 0 is not "the user setter": the AI hitters do not run their calls, and the body does not go up for the set. 0 of 12 sets in the air, against 9 of 14 for the same slot in seat 0. | `miniRally.ts:246-253`, `seat.ts:148,217` | The setter is "the athlete in slot S, if a human plays it"; `userSetsNext(a)`. 15 lines. After: 8 of 12, 9 of 15; away setters 11 of 12. | **S**. |
| 7 | A human setter has no option that sets a human hitter. | `miniRally.ts:109-120`, `callRuns.ts:50-59` | An option for each human hitter in their slot's lane (`TeamAI.callSetFor`), keyed like the AI's so that the default pick, the outside, exists. 12 lines. After: the human outside attacks 5 or 6 sets a run. | **S** crude, **M to L** proper: the hitter's own route has to reach the setter's options, the call sheet and the timing window, and what two humans tell each other is a design. |
| 8 | Only seat 0's keys reach the drill, so another setter's pick is always the default. | `mode.ts:79,133`, `miniRally.ts:275-279` | `keyPressedBy(a, code)`; the drill reads each human setter's own keys. 15 lines. | **S**. |
| 9 | The autopilots aim at their own court from the away side. On `62f0cd9`: 8 of 8 and 13 of 13 attacks lost. | `src/app/bot.ts` (lines in section 1) | 15 edits. After: 0 lost of 10, 9, 15 and 14. | **S**. |

With these in, no run stopped:

| Run | Humans | 300 s of play, seed 2024 / seed 7 | Errors; cast checks; crowding |
|---|---|---|---|
| z0 | none (twelve brains) | 22 points (9:13), 5.5 clean touches a point / 19 (9:10), 7.8 | none; all zero; 0.01% / 0.06% |
| z1 | home OH1 (main's cast) | 23 (7:16), 5.1 / 21 (9:12), 6.7 | none; all zero; 0.10% / 0.05% |
| a1 | home OH1 + S | 23 (14:9), 4.5 / 23 (14:9), 4.2 | none; all zero; 0.16% / 0.09% |
| a2 | home OH1 + L | 25 (10:15), 4.2 / 20 (11:9), 7.0 | none; all zero; 0.28% / 0.07% |
| a3 | home OH1 + MB | 20 (7:13), 7.6 / 19 (5:14), 8.6 | none; all zero; 0.19% / 0.00% |
| a4 | home OH1 + OPP | 22 (11:11), 6.3 / 21 (10:11), 6.8 | none; all zero; 0.04% / 0.06% |
| a5 | home OH1 + OH2 | 25 (3:22), 3.2 / 24 (4:20), 3.4 | none; all zero; 0.01% / 0.06% |
| a6 | home S + L | 22 (14:8), 5.3 / 22 (17:5), 5.3 | none; all zero; 0.37% / 0.31% |
| a7 | home OH2 + L | 19 (11:8), 6.4 / 20 (11:9), 5.8 | none; all zero; 0.16% / 0.19% |
| b1 | home OH1 + away OH1 | 23 (9:14), 5.3 / 22 (5:17), 6.5 | none; all zero; 0.00% / 0.15% |
| b2 | home OH1 + away S | 25 (6:19), 4.0 / 25 (4:21), 4.4 | none; all zero; 0.14% / 0.14% |
| b3 | home OH1 + away L | 22 (4:18), 6.3 / 22 (7:15), 6.1 | none; all zero; 0.03% / 0.08% |
| b4 | home OH1 + away MB | 21 (8:13), 7.1 / 18 (1:17), 9.9 | none; all zero; 0.20% / 0.35% |
| b5 | away OH1 only | 23 (16:7), 5.3 / 23 (14:9), 5.4 | none; all zero; 0.00% / 0.00% |
| c1 | OH1 + S on each side | 25 (12:13), 3.0 / 26 (14:12), 2.9 | none; all zero; 0.73% / 0.71% |
| c2 | home OH1 + L, away MB + OPP | 22 (13:9), 6.1 / 22 (14:8), 6.3 | none; all zero; 0.17% / 0.21% |
| c3 | OH2 + S on each side | 21 (11:10), 4.1 / 22 (12:10), 3.6 | none; all zero; 0.40% / 0.62% |
| d1 | six at home | 25 (16:9), 4.5, 15 human serves / 25 (16:9), 4.5, 16 | none; all zero; 0.31% / 0.17% |
| d2 | six away | 23 (11:12), 5.5, 13 human serves / 25 (10:15), 4.6, 16 | none; all zero; 0.24% / 0.11% |
| d3 | twelve humans, no AI | 16 (10:6), 12.1, 16 human serves / 19 (13:6), 8.8, 20 | none; all zero; 0.41% / 1.01% |
| s1 | home OH2, and they serve | 25 (5:20), 3.5, 5 human serves / 23 (11:12), 4.8, 11 | none; all zero; 0.00% / 0.03% |
| s2 | home OH1 + away OH2, who serves | 25 (14:11), 4.2, 11 human serves / 22 (9:13), 6.5, 14 | none; all zero; 0.59% / 0.41% |
| s3 | OH2 + S on each side, the OH2s serve | 25 (11:14), 4.7, 26 human serves / 25 (11:14), 4.6, 25 | none; all zero; 0.97% / 1.01% |

"All zero" is: 0 steps with a bad cast, 0 with a human who has a brain, 0 with two brains sent to one ball, 0 with a brain sent to a human's ball. A second pass of c, d and s with "good" hands (off-timed sets, graded Good and Early) gave the same: nine runs, 300 s each, no error.

**Does the AI still play around the humans sensibly?** By these checks, yes: each ball has one owner, a human's ball is left to the human, the humans' slots are left alone, and two team-mates are within 0.3 m of each other on at most 1% of steps (with humans only: the walking feet of the probe do not give way, as a brain's do, `team.ts:252`). What the checks cannot see is whether a human would agree with the coordinator about whose ball it is: the autopilots go exactly where `receiver`, `secondBy` and `setFor` say. A person will not, and today nobody covers a ball that was given to a human who does not go.

### Three side experiments

**The same play again (`tests/probe/replay.test.ts`).** Five humans on two sides, both servers human, 180 s. The same seed twice: identical (every position on every frame, every touch, the score). From the log of every seat's intents, with no autopilot running: a different game (86 touches and 4 : 10, against 53 touches and 15 : 3). The cause is finding 3: `BallEntity.ensurePrediction(env, t)` (`src/game/ballEntity.ts:154-163`) computes from the ball's state with the `t` of whoever asks first after a touch. An autopilot asks between frames, with the clock of the last step. A brain asks inside the next step, after `simTime += dt` and before the ball moves (`simulation.ts:157-158`), so the same state is stamped one step later. With the prediction asked for at the same moments in both runs (before each seat's turn and after the last), the replay is identical. The app's own replay check passes because its display asks every frame in both runs. The fix is one line of intent (stamp the prediction with the time of the state, not of the asker), **S**, but it moves every AI read by a step when nothing else has asked, so it is a `fix` for the owner to weigh, and the trace will differ.

**A player leaves (`tests/probe/leaveJoin.test.ts`).** Four humans; at 100 s the home outside leaves and a brain is given their athlete (`a.isUser = false`, `team.add(slot, a, false)`, the seat taken out of `sim.seats`); at 200 s the away libero leaves. Play goes on through both, with no error and no broken invariant: 8, 9 and 8 points in the three 100 s parts. But the brain that took over the outside is never set by the human setter of its team: 0 attacks in 200 s, against the away outside's 4. The drill's hitters, its setter and its roster are worked out once in `setup`. A change of cast needs the drill to work them out again (a `reseat`): **S to M**. Step 0f is the other direction (a player takes over a brain's athlete after setup) and has the same gap.

**The back-row outside as a human (`tests/probe/pipe.test.ts`).** No position maps to `OH2` today. As a human slot it plays, passes and serves, but the spike autopilot misses the in-system pipe: 15 of 17 swings found nothing in a5, and the home team lost 3 : 22. The set comes down in front of the 3 m line for a hitter who takes off behind it and broad-jumps (`HitterBrain.backRow`, `team.ts:196`); the autopilot runs under where it would be at reach height and arrives 0.9 m short. That is the hands, not the simulation: the high pipe off a bad pass it hits. Two things for the owner all the same: a human in that slot needs to be taught that jump, and nothing judges a back-row attack from the front zone, by anyone.

## 3. Scoring and a match

### What exists

- **Points.** `scoreHome` and `scoreAway` (`miniRally.ts:51-52`), raised in `endPoint` (`:603-622`). Rally scoring: every rally is a point.
- **Who serves.** The winner of the point (`:615`): side-out serving is there. The first serve is always the away side's (`:133`). The server is always the same athlete (`team.ts:2064`), never the user (`:391`).
- **How a point ends.** The judge (`src/game/judge.ts:74-131`) calls in, out, the antenna, a ball outside the antenna and a ball under the net, and is side-neutral: `Outcome.winner` is a side. The drill adds four touches (`miniRally.ts:551-555`, `MINI_RALLY.maxTouches`), a serving team playing its own serve (`:546-550`, `team.ts:1176-1179`), a lift and a block of the serve (`:578-582`), and a ball at rest (`:558-561`). The reason is a string in home's words (`:588-599`).
- **Between points.** `prepare` (`:218-245`): both teams back in formation, 1.6 s, the serve, at most 6 s for it (`MINI_RALLY.timing`, `src/config/drills.ts:401`), 2.6 s of banner after the point.
- **The display.** `hud.setScore`, `showBanner`, `setStreak` (`:263-271`, `:617-619`), all "YOU" and "THEM".
- **Not there.** A set or a match that ends (the score counts up for ever), win by two, sets won, a deciding set, a change of ends, time-outs, rotation, the service order, substitutions (the libero is the sixth player for good), and these faults: a player in the net, the centre line, a back-row attack or block, a double contact, a foot fault and a dropped toss in a rally (the Serve Drill has both: `serveDrill.ts:279-280,333`; the contact event carries `footFault`, `contact.ts:44,640`, and the rally does not read it), a serve taken too late.

### What "a set to 25, win by 2, with rotation" needs beyond that

For the solo match the owner is building: the end of a set (25, two clear) and of a match, who serves first, and rotation. Rotation is the large part, because the six slots are six jobs, not six places: `FORM` has one line-up with the setter always back row (`team.ts:71-98`), each `TeamPlayer` is built for its slot with that slot's lane, blocker and setter brain (`team.ts:176-218`), the front row is three named slots (`team.ts:695-697`), and the comment at `team.ts:1923` says the setter is never front row. A match with rotation needs serve-receive line-ups for six rotations, a front-row setter, the libero going in and out for the middles, and the server being whoever is in position 1.

### What several seats add on top

1. **A human serves, on either side.** It works in the probe: 5 to 26 human serves a run from both ends, through the same contact system as the Serve Drill (`contact.ts:1676-1699`, `userActions.ts` toss and swing), after the small changes of rows 3 and 4. They are all standing floats (the serve autopilot with the seat's default `serveKind`), all graded Perfect, none ended a point as a serve fault or in the net, and where it can be read off (s3, 51 serves) every one was played on by the receivers. What is still missing, each a rule to decide:
   - where the server stands and who puts them there (the probe teleports or walks them to 1.1 m behind the end line);
   - the serve clock: after 6 s the drill sets the point up again with no fault (`miniRally.ts:541`);
   - a foot fault and a toss that drops: flagged or possible, and not a fault in a rally;
   - how a player picks float, jump float or jump: `Seat.serveKind` is per seat, but only the Serve Drill sets it, with the number keys the rally uses for routes and picks;
   - the read of a human's jump serve: the passers step back, and "Jump serve · step back" is shown, off the server's brain only (`team.ts:1432-1436`, `miniRally.ts:442-447,507-517`).
2. **The score and the words are each viewer's.** "YOU 3 : 5 THEM" for an away player is the wrong way round. The score itself is fine.
3. **Rotation moves humans between slots.** `userSlot`, `USER_SLOT`, the roster and the brains bound to slots at construction all have to follow the rotation. If the solo match rebinds slots on rotation in a way that does not special-case one user, several seats cost nothing more here.
4. **The serving order includes humans**, so the match cannot wait on a brain's `ServerBrain` phases to know the serve is under way.
5. **A set that ends in a shared session** has no pause to end into: the next set starts on a clock or on everyone's ready.
6. **A player who leaves** mid-set (the side experiment above).

## 4. Settings: per seat, per room, or this machine's

`Settings` is `src/config/app.ts:125-173` (which extends `DrillSettings`, `src/config/drills.ts:465-476`), with the defaults at `app.ts:175-205`; `src/app/settings.ts` only loads and checks them.

| Setting | Changes the play? | In one shared simulation | Today |
|---|---|---|---|
| `aimAssist` | Yes: reach, and the drift to the ball in the air. | **Per seat** is possible: the hook takes the athlete (`simulation.ts:21,94`). | One value for all (`game.ts:256`). |
| `setAimAssist` | Yes: the last steps onto a set, the drift in a jump set, reach. | **Per seat** is possible (`simulation.ts:23,95`, `seat.ts:213-222`). | One value (`game.ts:257`). |
| `autoJumpSet` | Yes: the body goes up for the set by itself. | **Per seat** already (`seat.ts:23,149`), once the drill is asked about an athlete. | Seat 0's host. |
| `setLevel` | Yes: how wide the green, the good band and the clean catch are. | Per seat needs `setLevel(a)` (`contact.ts:1141`). **Decision**: each setter's own, or one for the room. | One value, no athlete (`game.ts:269`). |
| `setRing` | Both: the ring and the bar are display, and off they widen the set's windows (`ASSIST.setByFeel`, `contact.ts:1147`). | The display half is this machine's. The window half needs `setByFeel(a)`. **Decision** with `setLevel`. | One value (`game.ts:258`). |
| `keepSetPick` | A little: which hitter is picked when no key is pressed. | **Per seat**: it belongs with each setter's calls. | The drill reads one (`miniRally.ts:239,476,611`). |
| `hand` | Yes: which shoulder the ball is hit from, so where to stand. Timing, power and reach are the same. | **Per seat** already: it is the athlete's (`game.ts:331,501`). | Per athlete. |
| `bodies` | Yes: height, jump, power for each position. | **Per seat** already (the athlete's). **Decision**: allowed when humans face humans? | Per athlete. |
| `womenNet` | Yes: the net's height (`game.ts:649-651`, `env.netTop`). | **One for the room.** | The simulation's `env`. |
| `venue` | Only the open sky: no ceiling, a longer prediction (`game.ts:600,606`, ADR 0009). The rest is looks and sound. | Roof or no roof is **one for the room**. The looks could be each machine's, but then two players see different halls. **Decision.** | One. |
| `slowmoAssist`, `setSlowmo` | They change time. | **Solo only** (ADR 0011). | The frame loop's (`game.ts:1079-1099`). |
| `replays` | They take the rally back. | **Solo only** (ADR 0011), or between points and for everyone. | Display. |
| `firstPerson` | The camera, and how the look's pitch maps to an aim depth. | **Per seat** already: it rides in each intent (`intent.ts:28,169`). | Per intent. |
| `sensitivity`, `invertY`, `touchControls`, `touchSensitivity` | No: how this machine's hands are read. | This machine's. | |
| `fov`, `touchFov`, `shake`, `volume`, `graphics`, `keyHints` | No. | This machine's. | |
| `setArc`, `hitterSpots`, `landingMarker`, `runUpGuide`, `spikeCollar` | No: cues drawn for the player. | This machine's. `hitterSpots` is read by the drill (`miniRally.ts:299`), which should not be the one to draw for one seat. | |
| (not a setting) `Seat.serveKind` | Yes: the serve tossed. | **Per seat** already (`seat.ts:61`). Nothing in the rally sets it. | |
| (not a setting) hit-stop | It freezes the clock. | Everyone together, or none (ADR 0011). | Fired for any human (`effects.ts:311`). |

## 5. Conclusion

The rally drill is closer to "N humans on either side, AI in the rest" than its code reads. The simulation, the seat, the contact system, the judge and most of the team coordinator already work for any number of humans on both sides; the probe shows it by playing up to twelve. The work is in the drill and in what is shown, and most of it can be done without changing solo play.

### The changes, in order

Refactors that leave solo play as it is (the probe's rough versions of 1 to 4, all applied together, give the same solo fingerprint on ten runs, and the play tests pass; done properly each is held by `npm run trace:compare`):

1. **A roster in the drill host.** `humans: { athlete, side, slot }[]` in place of `me` plus `position`, and one loop that builds both teams from it. **S.**
2. **Questions about an athlete.** `userSetsNext(a)`, `setPick(a)`, `keyPressedBy(a)`, placing and walking back through the athlete's seat. **S to M**: small in the rally, and the six other drills keep answering for their one player.
3. **Setter calls for each side.** One `SetSide` a team, and "the user setter" becomes "slot S, if a human plays it". **M.**
4. **`TeamAI` without `userSlot`.** The set of human slots; a route for each human hitter; `server()` on its own. **M**: fitting an AI setter's play round several human routes is the fiddly part.
5. **A game for tests with several seats.** The autopilots on a `BotHost` interface and playing either side; `tests/headlessGame.ts` taking a roster; a run of the trace with seats on both sides; entries in `tests/verification.map.json`. **M.** It should come early: every later step is then held by a check.
6. **`isUser` in the display means this machine's athlete.** Five places. **S.**
7. **The settings hooks take the athlete**, and each seat's host answers its own. **S**, after the decisions of section 4.
8. **The drill reports, the display words it.** The score, the banners, the hints, "your ball", the calls: facts about a side or an athlete, worded on each machine for its own seat. **L.** The largest single piece, and already the next step of ADR 0010.

Changes to the play (ask first; each needs its test):

9. **A human serves in the rally**: the spot, the clock, the faults, the choice of serve, the read of a human's jump serve. **M.**
10. **A human setter and a human hitter**: the hitter's route reaches the setter's options and timing. **M to L.**
11. **The cast can change**: a brain takes over a player's athlete and gives it back (`reseat`, `removeSeat`). **M.**
12. **The prediction's clock** (`ballEntity.ts:154-163`): stamp it with the state's time. **S**, and the trace will differ.
13. **Positions and service order for several humans**, and rotation with the match mode. **S** without rotation, **L** with it (the match mode's own cost).

Outside the drill, and with the netcode work: more than one seat in `Game` fed by commands, a room and a team picker, the away side's camera and touch controls (the simulation already takes an away seat's look; nothing in the app has been tried from that end).

Steps 1 to 5 are what the probe did in about 300 lines, and are roughly a week of small refactor pull requests done to the repository's standard. After them a headless game with any cast is a test.

### Only the owner can decide

1. **Slots or rotation.** Six fixed jobs as the Mini Rally has them, or real rotation. With fixed jobs: is the back-row outside (`OH2`) a seat a person can pick, and who serves.
2. **The human's serve in a rally**: the clock, whether a foot fault and a dropped toss cost the point, how the serve is picked.
3. **Whose ball it is between humans.** Today the coordinator decides and tells one user. With several: does it still assign balls to people (and which of two humans gets the seam), or do people call their own and the AI covers what nobody goes for. Today nobody covers a human who stands still.
4. **The help that tells a human from an AI** (section 1, the playability row of the first table): the set bias, the seam, the shanked dig of a human's spike, the softer AI block, the misread block, the AI's serve that is never out. For every human? When humans face humans?
5. **Which settings are the room's**: the net height and the roof are; the set difficulty, set by feel and custom bodies are the open ones.
6. **How a human setter and a human hitter talk**: the hitter calls their route as they do to the AI setter, or the setter calls it as they do to AI hitters.
7. **A player leaves or joins mid-set**: a brain takes over at once, at the next dead ball, or the set stops.
8. **The shared clock's leftovers** beyond ADR 0011: the play wheel holding the serve (`miniRally.ts:523`), the N key, the replay key.
9. **Whose side is "home" on screen.** If each machine draws its own player at +z, the camera, the touch controls and the words need far less work; the simulation would still have a home and an away.
