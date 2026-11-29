# Court Feel codebase: readiness for online multiplayer (local audit)

Audit of `/home/user/court-feel` at commit `1c87970` (2026-11-28, 416 commits, `package.json` version 0.2.0). Sources are local files only. Citations are `path:line`. A `~` before a line number means it was counted by hand from a nearby anchor and may be off by one or two lines; all others were read directly. 1 tick = 1/120 s = 8.33 ms throughout.

Short orientation for the report writer:

- Multiplayer is **planned and not built**. There is no networking code of any kind (no `WebSocket`, `RTCPeerConnection`, `RTCDataChannel`, `BroadcastChannel`, or `fetch` other than an optional error-report POST).
- A refactor series on 2026-11-14 to 2026-11-18 made the simulation runnable without a browser, turned a player's input into plain data (`Intent`), and introduced `Seat`s so one `Simulation` can hold more than one human. A unit test plays two humans on opposite sides of the net in one simulation.
- Of the four things ADR 0011 says the refactor "leaves in place" (seats, commands with a seat and a tick, athlete ids from the simulation, a plain-data snapshot), **only seats are fully there**. Commands carry a *frame*, not a tick; athlete ids come from a module-global counter; no snapshot type exists.

## 1. Simulation loop and time: where the tick is defined, who turns real time into ticks, and every mechanism that slows, freezes, pauses or rewinds time

### Takeaway
The simulation is a fixed 120 Hz step that only counts ticks (`simTime += dt`); every slow-down, freeze and pause lives above it in the app's frame loop (`Game.advance` + `Pace`), exactly as ADR 0011 requires. A rally rewind does not exist in code, and three time-affecting mechanisms (pause, replay freeze, the lesson's `stopAt`) sit outside `Pace`, so "run the host with the assists off" is not yet one switch.

### Cited Findings

**The tick**
- Tick rate is `SIM.hz = 120`; `SIM.maxFrameDt = 0.1` s clamps a long frame — `src/config/court.ts:31-34`.
- `Simulation.step(dt)` is the one step: `simTime += dt`, then brains, each seat's `beforeStep`, the assist magnet, athletes, each seat's held actions, contacts, action cleanup, the ball, ball events, the judge, the drill — `src/game/simulation.ts:155-188`.
- The simulation is documented as having "no renderer and no DOM, so it can be built and stepped in a unit test" — `src/game/simulation.ts:63-68`.

**Who turns real time into ticks**
- `Game.start()` runs a `requestAnimationFrame` loop — `src/app/game.ts:721-739`. `Game.frame(now)` computes `realDt = min((now - last)/1000, SIM.maxFrameDt)` — `src/app/game.ts:839-847`.
- `Game.tick` order per render frame: `frameInput(dt)` (read hands, seat plays the intent), `advance(dt)` (fixed steps), `mode.frame(dt)`, `render(dt)` — `src/app/game.ts:862-889`.
- `Game.advance(realDt)` asks `Pace.simSeconds` for the simulation seconds this frame is worth, adds them to `accum`, and runs `fixedStep(1/SIM.hz)` while `accum >= step`; it stops early at the lesson's `stopAt`, when a replay starts, or after 24 steps in one frame — `src/app/game.ts:1060-1105`.
- `Pace` doc: "How fast the play runs: turns a frame of real time into the simulation time it is worth. The simulation itself has no idea of speed; it is stepped as many fixed steps as this allows." — `src/app/pace.ts:40-43`.
- Rendering interpolates between the last two ticks with `alpha = accum / (1/SIM.hz)` — `src/app/game.ts:1167-1169`.
- Test hooks drive the same code on a manual clock at a fixed 1/60 s frame: `play(sec)`, `simulate(sec)` — `src/app/game.ts:760-773`; `manual` and `holdRender` flags — `src/app/game.ts:194-206`.

**Every mechanism that slows, freezes, pauses or rewinds time**

| # | Mechanism | Trigger | Numbers | Layer | Does the simulation know? |
|---|---|---|---|---|---|
| 1 | Hit-stop (freeze) | Display effect on a human's Perfect spike or serve, a human's stuff block, a human's Perfect kill hitting the floor | Spike: `(0.07 + 0.035 * power) * FX.intensity` s = 70 to 105 ms real (8.4 to 12.6 ticks not run); block: 0.05 s; floor: up to `0.035 * power` s | `src/fx/effects.ts:346,386,505` writes `g.hitStop`; `Pace.simSeconds` spends it in real seconds `src/app/pace.ts:60-63`; numbers `src/config/display.ts:595-600`, `intensity: 1.0` `src/config/display.ts:685` | No. The ball is drawn at the touch point while frozen (`BallEntity.holdDrawn`, "the simulation is not touched") `src/game/ballEntity.ts:199-216`; camera frozen `src/app/game.ts:1201` |
| 2 | Slow-mo assist (spike) | Setting `slowmoAssist` (default **off** `src/config/app.ts:181`), user airborne, ball within reach + 0.4 m, within 0.35 s before the best contact | scale 0.55, window 0.35 s, eased at 12 /s | `src/app/game.ts:1065-1066,1077`; `src/app/pace.ts:31`; `src/config/skills.ts:698-702` | No |
| 3 | Set slow-mo | Setting `setSlowmo` (default **on** `src/config/app.ts:182`), the user's set | 0.5 from 0.35 s before the catch until 0.08 s after; 0.25 while the ball loads in the hands (`TIMING.setLoad` 0.15 game-s shows as 0.6 s) | `src/app/game.ts:1069-1071,1078-1079`; `src/app/pace.ts:33-36`; `src/config/skills.ts:703-711`; `src/config/skills.ts:114` | No |
| 4 | Play wheel | Wheel open (C) in a drill that lets it slow (Setter Drill; the Mini Rally says no) | scale 0.2 | `src/app/game.ts:1076`; `src/app/pace.ts:29`; `src/config/skills.ts:718-723` | No |
| 5 | Lesson clock | First-run lesson (spike and three serve lessons) | `watchScale` 0.6, `runScale` 0.7, `plantScale` 0.5, `airScale` 0.35, `slowScale` 0.6, floor `crawl` 0.25, eased at `clockEase` 10 /s; snaps to the asked scale (0 while the ball waits) | `src/app/pace.ts:50,57-59`; `src/game/tutorial.ts:1062-1068`; `src/config/drills.ts:413-428,449` | Partly: `tutorial.ts` sits in `src/game/` and reads `simTime`, but the clock is applied by `Pace` |
| 6 | Lesson `stopAt` | "A moment the lesson's ball waits at is never simulated past" | a sim time; stepping halts when reached | `src/app/game.ts:1072-1073,1086-1089`; `src/game/tutorial.ts:1070-1072` | No (app loop refuses to step) |
| 7 | Lesson contact dip | Lesson step 3 | same dip as mechanism 2 | `src/app/game.ts:1066`; `src/game/tutorial.ts:1074-1076` | No |
| 8 | Replay | Auto after a Perfect spike, R tap (last attempt), R held 0.4 s (whole point); setting `replays` default on `src/config/app.ts:194` | plays at `replaySlow` 0.32; buffer 32 s at up to 70 frames/s | "a replay: the simulation is frozen" `src/app/game.ts:862-878`; cue per tick `src/app/game.ts:1121-1125`; `src/config/display.ts:616-643`; `src/fx/replay.ts:24-27` | No. Replay is pose playback, not resimulation (see Q5) |
| 9 | Pause | Esc, pointer-lock loss, tab hidden, lost graphics context | `advance` returns at once | `src/app/game.ts:1061`; `src/main.ts:259-265,288-291` (and other `game.paused = true` at `src/main.ts:173,253,276,307,355`) | No |
| 10 | `Pace.timeScale` | Tests and tools | a multiplier | `src/app/pace.ts:45-46` | No |
| 11 | Long-frame clamp and step cap | A frame over 0.1 s, or more than 24 steps owed | sim time falls behind real time | `src/app/game.ts:845,1097-1100`; `src/config/court.ts:33-34` | No |
| 12 | Rally rewind ("taking a rally back to an earlier touch") | **Not present** | n/a | Only named in `docs/adr/0011-a-shared-session-has-one-host-and-one-clock.md:7-9`; no match for `rewind`, `earlier touch`, `checkpoint`, `restore` in `src/` | n/a |

- `PaceFacts` doc states the intended host mode: "Every slow-down the game has is here, and they are all the one player's: a shared session has none of them (docs/adr/0011), so a host runs with `swing` and `set` null, the wheel shut and the lesson at 1." — `src/app/pace.ts:4-8`.
- The two assist slow-downs and the lesson never stack: "the play runs at the slower of the two" — `src/app/pace.ts:57-59`; tests in `tests/pace.test.ts:20-87` (eight tests, including "holds still for a hit-stop exactly as long as it was asked" and "never runs faster than the clock and never runs backwards").
- Some per-player logic runs on the **frame clock in real seconds**, not on ticks: the walk back between reps ("its clock is the frame's (real seconds), so a lesson that holds the simulation still does not stall it") — `src/game/seat.ts:124-126,178-205`; the press buffer (`realTime += dt`) — `src/game/userController.ts:27,41,66`; the lesson's per-frame work, including `wind.t0 -= realDt` which edits a simulation action in real time — `src/game/tutorial.ts:1168,1185`.
- N (`restartRep`) restarts a drill's rep; it is a reset of drill state, not a rewind of time — `src/app/game.ts:993`; `src/game/modes/mode.ts:143-144`.

### Inferences
- Hit-stop is decided by the **display layer** (an effects listener), keyed on `e.athlete.isUser` (`src/fx/effects.ts:309`). With two seats both athletes have `isUser = true` (`src/game/seat.ts:75`), so today's code would freeze the one clock on either human's Perfect hit. That matches ADR 0011's "hit-stop freezes everyone together", but the decision is made on whichever machine runs the effect, so a shared session has to move the decision to the host (or send it) or drop it.
- The `PaceFacts` comment overstates: replay freeze, pause and `stopAt` are outside `Pace`. A shared session must also stop the auto-replay after a Perfect spike, the pause on pointer-lock loss or hidden tab, and the play wheel slow-down on the host.
- The host's loop is `requestAnimationFrame`. Browsers stop or throttle rAF in a hidden tab, and `main.ts` pauses on `visibilitychange`. A browser host that tabs away would stop the game for everyone.
- Mechanism 11 means a slow host silently runs the shared clock slower than real time; guests need the host's tick count, not wall time.

### Gaps
- No code implements a rally rewind; whether it is a planned solo feature or a stale phrase in the ADR is for the owner.
- No "shared session" flag exists that switches the solo-only mechanisms off in one place.

## 2. Determinism: maths functions, clocks and dice, iteration order, the seeded rng, and what the trace proves

### Takeaway
On one engine the simulation is deterministic by construction and by test: no clock, one seeded mulberry32 stream, fixed step, and CI replays every drill from logged intents. Cross-engine determinism is unproven and unlikely as written: the simulation layers call implementation-defined `Math` functions about 230 times directly (plus helpers), including a `Math.sin`-based hash that decides how a float serve breaks.

### Cited Findings

**Direct `Math` calls in the simulation layers** (`src/physics`, `src/game`, `src/game/modes`, `src/ai`, `src/core`, `src/config`), counted by `grep`:

| Function | Count |
|---|---|
| `Math.hypot` | 126 |
| `Math.cos` | 45 |
| `Math.sin` | 40 |
| `Math.sqrt` | 22 |
| `Math.exp` | 7 |
| `Math.atan2` | 7 |
| `Math.pow` | 3 |
| `Math.log` | 1 |
| `Math.acos` | 1 |
| `Math.tan`, `Math.asin` | 0 |

Per file (transcendental = sin/cos/exp/log/pow/atan2/acos; three = references to `THREE.Vector3/Quaternion/Color/...`):

| File | transcendental | hypot | sqrt | three refs |
|---|---|---|---|---|
| `src/physics/ball.ts` | 20 | 19 | 8 | 0 |
| `src/physics/solve.ts` | 6 | 1 | 2 | 0 |
| `src/physics/handContact.ts` | 0 | 4 | 0 | 0 |
| `src/game/contact.ts` | 22 | 26 | 4 | 39 |
| `src/game/blockHands.ts` | 25 | 1 | 0 | 0 |
| `src/game/approach.ts` | 4 | 2 | 1 | 22 |
| `src/game/athlete.ts` | 0 | 5 | 1 | 26 |
| `src/game/attempt.ts` | 0 | 1 | 0 | 23 |
| `src/game/ballEntity.ts` | 0 | 2 | 0 | 10 |
| `src/game/intent.ts` | 4 | 1 | 0 | 0 |
| `src/game/seat.ts`, `setAssist.ts`, `setJump.ts`, `setTiming.ts`, `callRuns.ts`, `tutorial.ts` | 0 | 2, 3, 2, 1, 1, 2 | 0 | 0, 0, 1, 0, 2, 0 |
| `src/game/modes/*` (all drills) | 3 (freePlay 2, spikeDrill 1) | 11 | 0 | 8 |
| `src/ai/team.ts` | 9 | 20 | 1 | 1 |
| `src/ai/hitter.ts` | 2 | 5 | 2 | 18 |
| `src/ai/setter.ts` | 4 | 3 | 0 | 3 |
| `src/ai/blocker.ts` | 2 | 0 | 2 | 0 |
| `src/ai/giveWay.ts`, `openShot.ts`, `middle.ts`, `brain.ts`, `server.ts` | 0 | 5, 3, 1, 1, 0 | 0, 0, 1, 0, 0 | 0, 0, 0, 1, 4 |
| `src/core/mathx.ts` | 10 | 0 | 0 | 7 |

- `src/core/mathx.ts` helpers hide more calls: `damp` = `1 - Math.exp(-rate*dt)` (`src/core/mathx.ts:~26`), `dirFromYaw`/`rightFromYaw` = sin + cos, `yawFromDir` = atan2 (`src/core/mathx.ts:~69-71`), `easeOutCubic` = pow, `easeInOutSine` = cos (`src/core/mathx.ts:~15-17`). Call sites in simulation files: `athlete.ts` 9 (2 `damp`, 4 `dirFromYaw`, 3 `rightFromYaw`), `contact.ts` 9, `ai/team.ts` 4, `ai/hitter.ts` 2, `ai/brain.ts` 2, and one each in `setJump.ts`, `blockDrill.ts`, `receiveDrill.ts`, `setterDrill.ts`, `ai/blocker.ts`.
- Ball flight uses these every tick: spin decay `Math.exp(-dt / BALL.spinDecayTime)` — `src/physics/ball.ts:279`; floor and net `Math.exp` — `src/physics/ball.ts:355,399-400,448`; antenna mode shapes use `Math.cosh`/`Math.sinh`/`Math.cos`/`Math.sin` at module load — `src/physics/ball.ts:573-584`.
- **The float serve's randomness is a `Math.sin` hash**: `const x = Math.sin(seed * 127.1 + k * 311.7 + 0.5) * 43758.5453; return x - Math.floor(x);` — `src/physics/ball.ts:190-193`. It decides when each break starts, how long, which way and how strong (`floatPush`, `src/physics/ball.ts:201-229`) and the ball's critical speed (`src/physics/ball.ts:~258`).
- three.js in the simulation is maths types only (the architecture test forbids scene objects; `KNOWN_SCENE` is empty — `tests/architecture.known.ts:20-21`; `tests/architecture.test.ts:127`). 16 simulation files import `three`. Method use is light: `normalize`, `setFromAxisAngle`, `slerpQuaternions` in `approach.ts` (2), `ballEntity.ts` (2), `contact.ts` (2), `ai/brain.ts` (1), `ai/hitter.ts` (2). The quaternion in `BallEntity` is the ball's *drawn* rotation — `src/game/ballEntity.ts:187-194,215`.
- Physics is pure: "it imports config and itself, and no package" — `tests/architecture.test.ts:60`. Ball state uses its own `V3 {x,y,z}` and a `Float64Array` — `src/physics/ball.ts:13-56`.

**Clocks and dice**
- No `Math.random`, `Date.now`, `performance.now`, `setTimeout`, `setInterval` in `src/physics`, `src/game`, `src/game/modes`, `src/ai`, `src/config` (grep: zero hits). The architecture test holds it: "physics, the simulation, the brains and the drills read no clock and roll no dice of their own", with `KNOWN_CLOCK` empty — `tests/architecture.test.ts:133-134`; `tests/architecture.known.ts:29-30`.
- `src/core/input.ts` (DOM layer, not simulation) uses `performance.now()` for `downAt`, pointer-lock and emulated-mouse bookkeeping — `src/core/input.ts:34,129-130,160,173,231`. `src/core/errors.ts:95` uses `new Date()` for error reports.
- Display code uses `Math.random` on purpose: 34 call sites outside the simulation (22 in `src/fx/effects.ts`, 11 in `src/audio/audio.ts`). `scripts/trace.mjs:52-53`: "Two pages do not [paint the same]: the sparks are placed by `Math.random`, on purpose."
- The autopilots "roll dice of their own, never the simulation's" (`new Rng(AUTOPILOT_SEED)`) — `src/app/bot.ts:70,391,471,636`; `tests/architecture.autopilot.test.ts:22-23`.

**The seeded rng**
- `Rng` is mulberry32 with one 32-bit state word `s`; `next()`, `range`, `pick`, `gauss` (sum of four draws), `reseed(seed)` — `src/core/mathx.ts:~41-66`.
- One stream per simulation: `readonly rng = new Rng(2024)` — `src/game/simulation.ts:74`. Nothing in `src/` reseeds it; only the trace does (`g.rng.reseed(seed)` — `scripts/trace.mjs:428`).
- Consumers: the contact system through `rand: () => this.rng.next()` (`src/game/simulation.ts:99`; about 35 draws in `src/game/contact.ts`, for example target spread `:501-502`, float seed `:568`, shank and pass error `:888-942`, `:1059-1065`); brains through `AiHost.rng` (`src/game/brains.ts:~20`; draws per file: `ai/hitter.ts` 16, `ai/team.ts` 15, `ai/server.ts` 8, `ai/setter.ts` 7, `ai/blocker.ts` 4, `ai/middle.ts` 2, `ai/read.ts` 2); drills through `g.rng` (`freePlay.ts` 10, `receiveDrill.ts` 5, `setterDrill.ts` 3, `blockDrill.ts` 2, `miniRally.ts` 2, `spikeDrill.ts` 1).

**Iteration order and sorts**
- `Simulation.brains` is a `Map<Athlete, Brain>` iterated every tick (`for (const [, b] of this.brains)`) — `src/game/simulation.ts:75,158`. `TeamAI.players`/`brains`/`pinReads` and a per-step `jobs` Map are iterated in `src/ai/team.ts:542-548,705,1247,1293,1424,1725,1733,2058`. Drill Maps: `src/game/modes/miniRally.ts:69,625`; `src/game/modes/setterDrill.ts:49,63,206,368`. JS Maps iterate in insertion order, so this is deterministic if insertion order is.
- `Object.keys`/`Object.entries` over constant tables: `src/game/body.ts:50`; `src/ai/team.ts:746`.
- Five sorts with numeric comparators: `src/game/blockShadow.ts:27`, `src/game/contact.ts:1546`, `src/ai/hitter.ts:593`, `src/ai/openShot.ts:69`, `src/ai/server.ts:166`.
- `WeakMap`s (not iterable): `src/game/contact.ts:1127`; module-level `src/ai/giveWay.ts:12`.
- Module-level mutable state outside `Simulation`: `let nextId = 1` for athlete ids (`src/game/athlete.ts:77,86`); scratch-athlete caches `_sim` and `_peak` (`src/game/approach.ts:40,350`, each `new Athlete(...)` at `:111,:362` consumes an id); `giveWay`'s `sides` WeakMap (`src/ai/giveWay.ts:12`).
- The ball predictor stores samples in `Float32Array` — `src/physics/predict.ts:9-10,31-32`.

**What the trace records and compares**
- `npm run trace` = `node scripts/trace.mjs self`; `npm run trace:compare` = `node scripts/trace.mjs compare` — `package.json` scripts.
- It plays a production build in **headless Chromium** (Playwright pinned `1.63.0`, software GPU flags `--use-angle=swiftshader`) on the manual clock — `scripts/trace.mjs:8-13,355,398-414,1131`; `package.json` devDependencies.
- 15 runs: every drill, the Spike Drill with slow-mo assist and with a double block, and the Mini Rally from each of five positions, each 60 simulated seconds from seed 2024 with a seeded autopilot — `scripts/trace.mjs:68,75,80-96`.
- Per frame it hashes: `simTime`, `ballLive`, `rng.s`, ball active/rest/`p`/`v`/`w`/`knuckle`/`kt`/last touch kind and side, every athlete's `pos`, `vel`, `yaw`, `state`, action kind, the drill's `score`/`streak`/`reps`, and the count of contact/aiContact/outcome events — `scripts/trace.mjs:450-480`.
- A display pass compares "every call the HUD gets, the camera, and where the ball, the athletes (every joint) and the drill's floor markers are" — `scripts/trace.mjs:15-19`.
- The hands replay: "every drill is played again from the hands the game logged the first time (`Game.handsLog`: one intent a frame), with no autopilot and no key pressed, and has to give the same play. That is the promise a second player rests on (docs/adr/0011)" — `scripts/trace.mjs:35-38`; `docs/verification.md:~161-166`.
- `trace:compare` plays this checkout and the base commit and compares every frame; only a `feat` or `fix` may differ — `AGENTS.md` (Commands); `docs/verification.md:~140-151`.
- Stated limits: "not whether two pages, two machines or two builds paint the same one"; menus, touch input, effects and sound are not covered; first person is never played — `scripts/trace.mjs:44-52`.
- In Node, `tests/properties.test.ts:192-217` plays a rally for 12 random seeds and asserts "plays the same twice" in one process; `tests/seats.test.ts:107-119` replays a two-seat game from its command log and asserts identical paths and touches.

### Inferences
- What the trace proves: same build + same Chromium binary + same machine + same fixed 1/60 s frame partition gives bit-identical hashed state, and the play is a function of (start state, seed, per-frame intents) only. What it does not prove: equality across engines (V8 vs SpiderMonkey vs JavaScriptCore), across engine versions, Node vs browser, or across different frame rates.
- ADR 0011 already turned lockstep down for this reason: "it needs the same arithmetic in every browser, and JavaScript does not promise that for `Math.sin`, `Math.cos` and `Math.exp`, which the ball's flight uses" — `docs/adr/0011-a-shared-session-has-one-host-and-one-clock.md:17-20`. Background knowledge, not verifiable from the repo and worth confirming by the web effort: ECMAScript leaves sin, cos, exp, pow, atan2, hypot and friends "implementation-approximated"; basic arithmetic and (in practice) `Math.sqrt` are IEEE-exact.
- The simulation result depends on how real time was cut into frames, because the seat plays an intent once per *render frame* with the frame's dt (Q3). The trace hides this by fixing the frame at 1/60 s. Two machines at 60 Hz and 144 Hz feeding the same key presses would not produce the same play today.
- The fields the trace hashes are a subset of state (no brain memory, judge, contact-system fields, tape/antenna state). Divergence there would usually surface later in hashed values, but the hash is not a full-state checksum and could not serve as a lockstep desync detector as is.
- `Float32Array` storage and stable `Array.prototype.sort` are deterministic across engines; they are not hazards by themselves.

### Gaps
- No test runs the simulation in two different JS engines and compares. Whether Chrome, Firefox and Safari agree on this code is unknown.
- The trace's fixed frame cadence means frame-rate independence of the play is untested.

## 3. Input path: how input is represented, what a command is, where it enters the simulation, and how timing windows are judged

### Takeaway
Input is polled state with latched edges, converted once per render frame into a plain-data `Intent`, which is the only thing a `Seat` takes; it can already be logged and replayed without the DOM (CI does it every pull request). The gaps for networking are that intents are addressed by *frame* not tick, are applied on the render-frame clock, carry no timestamps for most actions, and that timing windows as tight as about one tick assume zero latency.

### Cited Findings
- `Input` holds polled state: `held`, latched `pressed`/`released` sets ("Edges are latched until the game consumes them so a press is never lost between fixed steps"), accumulated `mouseDX/DY`, and a touch `stick` — `src/core/input.ts:1-5,30-35,51`. It is not an event queue: presses carry no timestamp into the game (`downAt` is kept but nothing in `src/game` reads it) — `src/core/input.ts:33-34,227-232`.
- Keyboard, mouse and pointer lock are listened for in `Input`'s constructor — `src/core/input.ts:88-169`. Touch controls and the play wheel call `input.down/up` with the same codes; the autopilots call `g.input.down('Space')` and the like — `src/app/bot.ts:146-221,418-454`; `src/app/game.ts:295-298`. A test lists the only files allowed to listen to hand events — `tests/architecture.input.test.ts:18-27,56-71`.
- `Intent` is "everything the simulation takes from a player's hands, and it is plain data, so it can be logged, played back, or sent from another machine (docs/adr/0011)": `moveX`, `moveZ` (already in the court's frame), `sprint`, `steering`, `helped`, `yaw`, `pitch`, `firstPerson`, `pressed[]`, `released[]`, `held[]` (actions `jump|attack|block|pass|set|toss`), and `keys[]` (command keys) — `src/game/intent.ts:3-41`.
- `Command` exists as a type: `{ seat: number; frame: number; intent: Intent }`, "what a player's machine would send to the one that runs the game" — `src/game/intent.ts:43-53`. It is used only in `tests/seats.test.ts:4,60,109`; nothing in `src/` constructs or consumes one. ADR 0011 says "commands that carry a seat and a tick" (`docs/adr/0011-...md:37-39`); the code's field is `frame`.
- `readIntent(input, look)` builds the intent from `Input` and the camera's yaw/pitch, consuming button edges — `src/game/intent.ts:133-184`. Command keys (`Digit1-9`, B, G, H, N, F, T) are listed in `COMMAND_KEYS`; the play wheel and the lesson's "any key" are deliberately not in the intent: "they are this machine's only, and a shared session has neither" — `src/game/intent.ts:79-93`.
- Entry into the simulation: `Game.frameInput` → `this.user.intent = this.hands()` → `this.seat.frame(dt)` — `src/app/game.ts:962-1007`. `Game.hands()` reads `Input` or, when set, `handsFrom()`: "a recording being played back, or (one day) a player on another machine"; `handsLog` records one copied intent per frame — `src/app/game.ts:1009-1026`.
- `Seat.hear(dt, intent)` is the remote-ready door: "it does not matter whose hands they are: this machine's keys, a recording, or a player on another machine" — `src/game/seat.ts:45-56,113-116`.
- `Seat.frame(dt)` runs **once per render frame**: `UserController.frame` (writes `athlete.cmd`, runs press handlers, retries buffered presses), set-step assist, the lesson's `drive`, the walk back — `src/game/seat.ts:118-134`; `src/game/userController.ts:40-72`. `Seat.beforeStep()` and `seat.actions.step(dt)` run once per tick — `src/game/simulation.ts:160,165`; `src/game/seat.ts:136-153`; `src/game/userActions.ts:147-162`.
- Press buffer: `TIMING.bufferWindow = 0.12` s measured in **accumulated frame dt** (`realTime`), not sim time — `src/game/userController.ts:9,27,41,66`; `src/config/skills.ts:69-70`.
- "A seat that is sent nothing" keeps doing what it was last asked — `tests/seats.test.ts:121-127`.
- Actions start at the simulation clock of the frame: jump (`me.jumpPress()`), wind-up, pass (`startAction('pass', g.simTime)`), block, toss — `src/game/userActions.ts:39-74,78-121`.
- Only the set uses sub-tick time: `inputTime()` = `simTime - 1/SIM.hz + accum`, "the sim time of the frame on screen ... In heavy slow-mo a step spans several frames, so the step time alone would round your release to the step" — `src/app/game.ts:1112-1119`; used for the set's press and release — `src/game/userActions.ts:61,97`; a per-seat hook with a fallback to `simTime` — `src/game/seat.ts:12-17,83`.

**Timing windows are judged in simulation time** (so slow-mo widens them on screen, not in the grade). Sizes from `src/config/skills.ts`:

| Skill | How it is graded | Windows (s) | In ticks | Lines |
|---|---|---|---|---|
| Spike / serve swing | `act.err = clickT + lead - idealT`, `clickT` = sim time of the release tick (`src/game/contact.ts:~344-345`); grade at `src/game/contact.ts:~452-462` | Perfect 0.03 early to 0.07 late; Good 0.07 early to 0.11 late; `spikeOk` 0.15 | Perfect -3.6/+8.4; Good -8.4/+13.2 | `:77-86` |
| Swing travel | release to contact | nominal 0.10, charged 0.09, min 0.045, max 0.17 | 12, 10.8, 5.4, 20.4 | `:71-76` |
| Tap vs swing, full charge | hold length in sim time | `tapThreshold` 0.09; `chargeFull` 0.32 | 10.8; 38.4 | `:87-94` |
| Pass | lead between pressing E and the ball arriving, lerped to the dig numbers by ball speed (`src/game/contact.ts:851-853`) | lead 0.26, Perfect ±0.10, Good ±0.20 | 31.2, ±12, ±24 | `:97-100` |
| Dig | same | lead 0.13, Perfect ±0.07, Good ±0.15 | 15.6, ±8.4, ±18 | `:101-104` |
| Set | catch press, load 0.15 s, release; lift after `setHoldMax` 0.13 | green half-window (best touch, worst touch): Easy 0.06/0.03, Normal 0.0375/0.0195, Hard 0.0225/0.0135, Elite 0.0135/0.009; clean catch 0.08/0.05/0.03/0.015 | Easy ±7.2/±3.6; Elite ±1.6/±1.1 | `:107-124,152-177` |
| Block | jump height fraction at contact, not time (`src/game/contact.ts:1588-1589`) | Perfect ≥ 0.88 of jump, Good ≥ 0.66; arm time 0.12 | n/a | `:142-145` |

- The late side of the spike window is wider on purpose: "releasing as the ball arrives is the natural instinct, and a browser's input and display latency lands on that side too" — `src/config/skills.ts:80-85`.
- The set windows are sized against a frame: "The whole green never spans less than a 60 fps frame of game time (4.2 ms at quarter speed), so there is always a frame that lands in it" — `src/config/skills.ts:~166-167`. This relies on the set slow-mo (0.25 while loading), which ADR 0011 makes solo-only.
- README: "Every action starts on the frame you press it"; "Presses that can't happen yet ... are held for 120 ms" — `README.md:~957-972`.
- Some simulation-affecting input is read by drills once per **frame**, not per tick: `Mode.frame(dt)` in the Mini Rally reads the setter's call keys and H, and writes HUD in the same function — `src/game/modes/miniRally.ts:273-301`; the Spike Drill's `frame` reads call keys — `src/game/modes/spikeDrill.ts:459-481`. Drills with a `frame`: freePlay, miniRally, serveDrill, setterDrill, spikeDrill.

### Inferences
- Recording and replay without the DOM: yes, proven (`handsFrom`/`handsLog`, the trace's hands replay, `tests/seats.test.ts`). The recorded unit is "one intent per frame at an implied fixed dt"; the log does not store dt or tick.
- Delaying input by N ticks (lockstep) or re-applying it during a rollback is structurally possible through `Seat.hear`, but needs the intent to be applied per tick or stamped with a tick first: today `Seat.frame`, the buffer, the walk back and `Mode.frame` all run on the render frame. A host that receives a guest's intents has to decide which host frame or tick each belongs to; the code has no such mapping.
- `aimTargetFor` reads the seat's `intent.yaw/pitch` (`src/app/game.ts:674-685`; `src/game/simulation.ts:106-107`), so a guest's aim travels with the intent; the camera is not read by the simulation. That part is network-ready.
- With one-way latency of even 25 ms (3 ticks), a guest's spike release graded at the host's arrival tick would shift a Perfect to a Good or Late, and an Elite set (±1.1 to ±1.6 ticks) would be unplayable. The existing `inputTime` hook (the time the player *saw*) is the natural place for a guest-stamped time, but only the set uses it; swing, pass, jump, block and toss use `simTime` at the frame they arrive.
- The intent arrays (`pressed`, `released`) are edge lists for one frame; a dropped or duplicated packet loses or repeats an edge. `held[]` is redundant with edges, which helps recovery.

### Gaps
- No decision recorded on how a guest's press is timed (host arrival time vs guest's own time), which is the core lag-compensation question for this game.
- No serialisation format or size for `Intent`; as plain JSON it is roughly 150 to 250 bytes per frame (estimate from the field list).

## 4. Seats and players: how many can exist, how a human is bound, whether two humans are possible, and what the AI and drills assume

### Takeaway
The simulation supports any number of seats and a test plays two humans on opposite sides in one simulation, but the app shell, the drills, the team AI and the settings hooks all assume exactly one human ("the user", `g.me`). No drill for two humans exists.

### Cited Findings
- `Simulation.seats: Seat[]`, "the players: one seat each. Seat 0 is this machine's player; a game nobody is playing has none"; `addSeat(athlete, host)` appends with `id = seats.length`; `seatOf(a)`; `me` is seat 0's athlete — `src/game/simulation.ts:70-71,110-129`. There is no cap in the code.
- A `Seat` binds one athlete, one `UserController`, one `UserActions`, a `serveKind`, a private walk-back state; constructing it sets `athlete.isUser = true` — `src/game/seat.ts:57-95`.
- `tests/seats.test.ts`: "Two players in one game (docs/adr/0011, the first milestone) ... one simulation, two seats, each handed its own player's intent every frame. No keys, no camera, no browser" — `:10-12`. The two athletes are an OH on side +1 and an L on side -1 (opposite sides of the net) — `:25-30`. Four tests: seats do not move each other's athlete, the second seat's touch is graded as a player's, the game replays from the command log, a silent seat keeps its last command — `:78,96,107,121`.
- The app has one of everything: `readonly seat: Seat` ("A second player would be a second seat") built once — `src/app/game.ts:88-92,317-327`; one `Input` (`:283`), one camera rig (`:273`), one HUD.
- Simulation hooks answer for one player regardless of the athlete asked about: `aimAssist: () => this.settings.aimAssist`, `setAssist`, `setByFeel`, `setLevel` — `src/app/game.ts:244-256`; the contact system routes by `a.isUser`, not by seat — `src/game/simulation.ts:92-97`. `setByFeel` and `setLevel` take no athlete at all — `src/game/simulation.ts:24-25,44-45`.
- The seat itself flags the drill limit: "It answers for one player, as the drills have one: with a second seat it has to be asked about an athlete (docs/adr/0011, not built)" on `drill.userSetsNext?()` — `src/game/seat.ts:36-42`.
- `DrillHost` exposes a single user: `me`, `keyPressed(code)`, `settings`, `serveKind`, `autoUser`, `placeUser`, `returnUser`, `userReturning`, `wheelOpen`, `tutorial` — `src/game/modes/mode.ts:76-96`. Uses of `g.me` per drill file: miniRally 24, setterDrill 12, serveDrill 11, spikeDrill 10, freePlay 6, blockDrill 5, receiveDrill 5 (grep counts).
- Seven drills, all single-player: free, spike, block, receive, setter, serve, rally — `src/game/modes/mode.ts:14-27`.
- The Mini Rally is six-a-side: `SLOTS = ['S','OH1','MB','OPP','OH2','L']` — `src/ai/team.ts:40`. `setup()` builds two `TeamAI`s, puts the user's athlete in one slot of the **home** team, and creates the other 11 athletes with AI brains; its title is "Mini Rally · you are the ..." — `src/game/modes/miniRally.ts:75-130`.
- `TeamAI.add(slot, a, isUser)` records one `userSlot` — `src/ai/team.ts:678-680`. `isUser` is tested 36 times in `src/ai/team.ts` (for example the libero covering the user's seam `:1512-1535`, who sets the second ball `:1011-1013`) and 8 times in `miniRally.ts`.
- AI brains: `Brain { athlete; step(dt, g: AiHost); reset? }`; a brain sees only `AiHost` (clock, rng, ball, env, contact, athletes, `ballLive`) — `src/game/brains.ts:~7-39`. Brain classes: `TeamPlayer`/`TeamAI` (`src/ai/team.ts:147,541`), `HitterBrain`, `SetterBrain`, `BlockerBrain`, `MiddleBlocker`, `ServerBrain`. A drill can hand the user's athlete to a brain (`autoUser`) — `src/game/modes/miniRally.ts:93-94`.
- AI plays on reads with human reaction times (0.2 to 0.25 s), never on the ball's true future — `docs/adr/0005-ai-players-act-on-reads.md:3-11`. The AI gets a fixed assist `ASSIST.ai = 0.3` — `src/config/skills.ts:681-693`.
- Per-player settings that change the play (so they belong to a seat in a shared session): `aimAssist`, `setAimAssist`, `setLevel`, `setRing` (set by feel widens windows by 1.2), `autoJumpSet`, `hand`, and a custom body per position (height, jump, spike power) — `src/config/app.ts:124-173`; `src/config/skills.ts:712-717`; `src/app/game.ts:317`. Session-wide settings that change the play: `womenNet` (net height) and the venue's open sky (no ceiling) — `src/app/game.ts:~586,636-637`; `docs/adr/0009-a-venue-is-looks-and-sound-except-for-the-open-sky.md:3-13`.
- ADR 0011 plans the first shared mode as "a two-player drill on the same side of the net (one sets, one hits), where that matters least [the guest's latency]" — `docs/adr/0011-...md:34-36`.

### Inferences
- Two humans on the same side or on opposite sides are structurally possible at the `Simulation`/`Seat` level today. They are not possible in the running app: one `Game.seat`, one input device path, drills and HUD text written for one "you".
- The nearest existing content to ADR 0011's first mode is the Setter Drill (user sets, AI hitters hit) and the Spike Drill (AI setter sets, user hits); a two-human version means replacing one AI brain with a seat and rewriting that drill's single-user logic (who walks back, whose keys call the play, whose HUD shows which grade).
- A versus Mini Rally needs `TeamAI` to accept more than one human and a human on the away side; `userSlot` is a single field and `home` is hard-wired as the user's team.
- Per-seat assist settings raise a fairness question (one player at assist 1, another at 0, different set levels) that is a product decision, not only plumbing.

### Gaps
- No lobby, session, player identity or team-selection concept exists.
- No same-machine two-player input (second gamepad or split keys); `Input` has no gamepad support at all (no `Gamepad` reference in `src/`).

## 5. State and snapshots: whether a snapshot type exists, what a full save/restore would need, and the cost of a tick

### Takeaway
No snapshot type or save/restore exists; the word appears only in the ADRs. The ball is already small plain data with a copy function, but the rest of the state lives in class instances holding three.js vectors, references compared by object identity, closures and Maps keyed by athlete, so a full restore (needed for rollback or join-in-progress under lockstep) is a large job, while a presentation snapshot for a host-authoritative guest is a medium one. There is no benchmark of tick cost.

### Cited Findings
- `grep -i snapshot` over the repository finds only: the ADR texts (`docs/adr/0010-...md:22`, `docs/adr/0011-...md:6,30,39`), one unrelated comment (`src/game/athlete.ts:41`, "aim snapshot"), and the verify skill's page-state helper (`.agents/skills/verify-court-feel/court.mjs:245`). No type, no serializer.
- ADR 0010 turned plain data in the simulation down "for now: a large rewrite that changes nothing for the player. The snapshot converts to plain data at the edge." — `docs/adr/0010-the-simulation-runs-on-its-own.md:20-22`.

**What full simulation state consists of**
- Clock, flags, rng: `simTime`, `ballLive`, `env { netTop, ceiling? }`, `rng.s` (one uint32) — `src/game/simulation.ts:73-81`; `src/physics/ball.ts:58-62`; `src/core/mathx.ts:~41-55`.
- Ball physics (`BallState`, plain data): `p`, `v`, `w` (9 numbers), `knuckle`, `kt`, `seed`, `rest`, `rod`, `onTape`, `tapeY/Z/Vy/Vz`, and `ant: Float64Array` — `src/physics/ball.ts:19-56`. `ant` length is `2 * (4 * modes + 2)` = 28 with `modes: 3` — `src/physics/ball.ts:604-611`; `src/config/ball.ts:113`. `copyBall(src, dst)` exists — `src/physics/ball.ts:110`. The net top and antennae live in the ball state on purpose ("there is one ball ... A second ball in play would need it") — `src/physics/ball.ts:38-48`.
- Ball entity extras: previous state, drawn rotation quaternions, `version`, `lastTouch { athlete, kind, t, side, green?, recycle? }`, `touchesThisSide`, `active`, `visible`, `lastLaunchT`, `breaking`, `broke`, `readAge`, and a `FloatRead` ring of past ball states (`BALL.float.read / dt` entries) — `src/game/ballEntity.ts:37-59,137-142`; `src/physics/floatRead.ts:10-19`. It also holds display fields (`markerColor: THREE.Color`, `showMarker`, `onHide` callback) — `src/game/ballEntity.ts:55-57,219`.
- The predictor is a derived cache: two `Float32Array`s of `ceil(6 / (1/120)) + 1 = 721` samples × 3 — `src/physics/predict.ts:8-34`; `src/game/ballEntity.ts:45`.
- Athlete: about 50 fields, of which 8 are `THREE.Vector3` (`pos`, `prevPos`, `vel`, `rpos`, `takeoffPos`, `lookAt`, `aiAim`, `airNudge`), three are callbacks (`onStep`, `onLand`, `onTakeoff`), plus `cmd`, `stats` (a config-derived object), `action` and `lastAction` — `src/game/athlete.ts:85-173`. An `Action` has about 30 fields including two `THREE.Vector3`s, `hands`/`arms` (`HandPlate[]`), and `idealFor: unknown` — `src/game/athlete.ts:18-66`.
- Contact system: `serving: Athlete | null`, `serveKind`, `lastSet`, `lastSetResult`, `lastBlock`, `setPressFor: WeakMap<Athlete, unknown>` — `src/game/contact.ts:1127,1485-1493,1701-1703`.
- Judge: `armed`, `prevX/Y/Z`, `netTouch`, `crossings`, `wide` — `src/game/judge.ts:~39-45`.
- Seats: controller buffer and `realTime`, the held intent, `tossAt`, `serveKind`, the walk-back record — `src/game/userController.ts:21-34`; `src/game/userActions.ts:~113-114`; `src/game/seat.ts:61-65`.
- Brains and drills (approximate field counts by grep of class fields): `ai/team.ts` about 89 (two classes), `ai/blocker.ts` 32, `ai/middle.ts` 22, `ai/hitter.ts` 16, `ai/server.ts` 14, `ai/setter.ts` 13, `ai/read.ts` 7; drills: spikeDrill 24, miniRally 23, receiveDrill 17, setterDrill 16, serveDrill 14, blockDrill 10, freePlay 8, plus `Mode`'s `score`, `streak`, `bestStreak`, `reps`, `spawned` (`src/game/modes/mode.ts:113-125`); `tutorial.ts` about 88 (two classes).

**What makes a full restore hard**
- "This ball flight" is remembered as a reference to the `Touch` object and compared by identity in at least 25 fields across the simulation: `act.idealFor === this.host.ball.lastTouch` (`src/game/contact.ts:298,306-307`), `setPressFor` (`src/game/contact.ts:1127-1136`), `mineFor`, `callsFor`, `lastReceiverMsg` (`src/game/modes/miniRally.ts:53-67,474`), `plannedFor`, `earlyFor` (`src/game/modes/spikeDrill.ts:84,92,403,421`), `setRef`, `helpFor` (`src/ai/blocker.ts:49,74,296`), `quickFor`, `outOfReach` (`src/ai/hitter.ts:48,57,205,235`), `guessFor`, `committedFor`, `blockedFor` (`src/ai/middle.ts:55-60,140-212`), `ref` (`src/ai/read.ts:18`), `bumpFor` (`src/ai/setter.ts:42`), `userHelpFor` (`src/ai/team.ts:572`). A new `Touch` object is created at every contact (`src/game/contact.ts:623,943,1066`).
- Closures stored as state: `brain.isMySet = () => ...` (`src/game/modes/setterDrill.ts:89`), `home.onRead`, `setterCalls.canAsk/onAsk/canHold`, a `read` closure per hitter (`src/game/modes/miniRally.ts:~83,112-121`).
- Maps keyed by `Athlete` objects: `Simulation.brains` (`src/game/simulation.ts:75`), `TeamAI.players/brains/pinReads` (`src/ai/team.ts:542-548`), `BlockerBrain.reads` (`src/ai/blocker.ts:82`), `Scout.cross` (`src/ai/scout.ts:15`).
- State outside the `Simulation` object: the module-global athlete id counter and scratch athletes (`src/game/athlete.ts:77`; `src/game/approach.ts:40,111,350,362`), `giveWay`'s WeakMap (`src/ai/giveWay.ts:12`).
- Athlete ids: `readonly id = nextId++` — `src/game/athlete.ts:86`. ADR 0011 lists "athlete ids handed out by the simulation" as in place (`docs/adr/0011-...md:37-39`); in code the counter is global to the module and is also consumed by scratch athletes and by every test. Ids are read by `src/game/blockHands.ts:188` (plate ids) and by the view for per-player animation phase (`src/character/athleteView.ts:484,495,1660`).

**Existing save/restore or replay**
- `src/fx/replay.ts` is presentation recording: "Fixed-size ring buffer of rendered frames (ball + every athlete's root and bone rotations) and FX events, played back in slow motion from a cinematic camera" — `src/fx/replay.ts:7-23`. Per athlete it stores root xyz + yaw, hips position, and a quaternion per bone — `src/fx/replay.ts:24-25`. It records from the drawn meshes, at most 70 frames a second — `src/fx/replay.ts:27,123-140`; `src/app/game.ts:1243-1248`. Size note: "about 10 MB for twelve athletes" for 32 s — `src/config/display.ts:628-633`.
- The only true resimulation is replay-from-inputs from the start of a run: `handsFrom`/`handsLog` (`src/app/game.ts:1009-1015`) and `tests/seats.test.ts:107-119`.
- Precedent for copying one athlete forward in time: `simulateApproach` copies `pos`, `vel`, `yaw`, `state`, `stateT`, body into a cached scratch `Athlete` and steps it — `src/game/approach.ts:94-125`; `Athlete.copyBody` and `Athlete.predictAir` — `src/game/athlete.ts:202,315`.

**Cost of a tick**
- No benchmark or timing test exists (grep for `bench`, `ms per step`, `per tick` finds nothing relevant). The only measurement is live: `stepMs = (performance.now() - ts) / n`, shown in the F3 overlay as "physics X ms xN steps" — `src/app/game.ts:1083,1103`; `src/ui/debug.ts:5,54`.
- Known heavy parts of a tick by reading: the predictor re-runs up to 721 `stepBall` calls whenever the ball's `version` changes, and for a float every `BALL.float.readSteps` ticks (`src/game/ballEntity.ts:154-181`; `src/physics/predict.ts:44-80`); `stepBall` itself takes up to 10 sub-steps per tick for a fast ball (`src/physics/ball.ts:274-277`); `ContactSystem.ideal()` walks the prediction for each airborne swinger (`src/game/contact.ts:223-`); `TeamAI` (2,072 lines) runs for both teams.
- Node runs whole drills headless in unit tests (`tests/drills.test.ts`, `tests/headlessGame.ts:46-56`), which bounds the cost loosely (the suite of 65 test files runs under CI's 15-minute job; `.github/workflows/ci.yml:58-60`), but no per-tick figure is recorded.

### Inferences
- Size estimates (mine, from the field lists; not measured). Raw full ball state: about 44 doubles + flags ≈ 0.4 KB. One athlete's full state with its action: roughly 120 numbers ≈ 0.5 to 1 KB binary, 2 to 3 KB as JSON. Twelve athletes + ball + judge + clock ≈ 8 to 15 KB binary for the "physical" state. AI and drill memory add a few hundred fields but are the hard part because of identity references and closures, not size.
- A **presentation snapshot** for a host-authoritative guest is much smaller: the view reads about 34 athlete fields (`rpos`, `ryaw`, `action`, `vel`, `state`, `loadT`, `takeoffT`, `airIntent`, `reachX`, `splitT`, `low`, `alert`, and so on; counted from `src/character/athleteView.ts`). Quantised, about 60 to 120 bytes per athlete, so about 1 to 1.5 KB per snapshot for a Mini Rally, 30 to 45 KB/s at 30 Hz before delta compression. The guest does not need brain or drill memory.
- Roughly: ball, clock, rng and judge are plain data or nearly so (easy); athletes and actions are plain numbers wrapped in `THREE.Vector3` (mechanical conversion); brains, drills and the contact system's cross-references are object graphs (hard). A stable per-touch sequence number in place of `Touch` identity would remove the largest single obstacle.
- Rollback cost cannot be judged without a measurement. Resimulating, say, 12 ticks (100 ms) per frame multiplies tick cost by 7 at 60 fps (2 normal ticks + 12), and each resimulated contact recomputes a 721-step prediction.

### Gaps
- No measured tick cost in Node or in a browser, with or without 12 AI players. This is the first number a rollback or dedicated-server design needs.
- Exact field inventory of brain state was estimated by grep, not enumerated.

## 6. Events and presentation: how the simulation reports what happened, what would double-fire, and what could interpolate

### Takeaway
The simulation reports through synchronous callbacks fired inside the tick, carrying live object references; the display reacts immediately with sound, particles, HUD text, camera shake and hit-stop, and drills write HUD text directly from inside their step. None of it is tick-stamped, idempotent or separable, so prediction or rollback would double-fire nearly everything; rendering already interpolates between two simulation states, which suits snapshot interpolation.

### Cited Findings
- `SimulationHooks`: `touched`, `contact`, `aiContact`, `ballEvent`, `floatBreak`, `outcome` (plus questions asked of the host: `aimAssist`, `setAssist`, `setByFeel`, `aimTargetFor`, `setLevel`) — `src/game/simulation.ts:14-46`. They are called inside `step`: `touched` → judge armed → `drill.onContact` → `hooks.contact` (`:144-149`); ball events, float break, outcome (`:179-186`).
- `Game` forwards them to a typed bus: `this.events.emit('contact', ev)` and so on — `src/app/game.ts:244-256`. `Emitter` is a synchronous `Map<type, Set<handler>>`; a throwing handler is reported and the rest still run — `src/core/events.ts:4-39`.
- `GameEvents`: `toggleCam`, `contact`, `aiContact`, `outcome`, `ballEvent`, `floatBreak`, `crowd`, `step`, `land`, `takeoff`, `setterCall` — `src/game/gameEvents.ts:11-25`. Payloads hold `Athlete` object references; `ContactEvent` holds `athlete: Athlete`, `point`/`target`/`touch: THREE.Vector3` and no tick or sequence number — `src/game/contact.ts:25-56`.
- `land` and `takeoff` come from callbacks on the athlete fired inside `Athlete.step` (`src/game/athlete.ts:129-131,255,300,460,488`; wired at `src/app/game.ts:430-431`); `step` (footsteps) comes from the view's animation (`src/app/game.ts:432`).
- Listeners: effects (`contact`, `aiContact`, `floatBreak`, `ballEvent`, `land`, `step`, `takeoff`, `outcome`, `crowd`, `setterCall`) — `src/fx/effects.ts:233-297`; touch controls (`contact`) — `src/ui/touchControls.ts:397`; the arena's net shake (`ballEvent`) — `src/app/game.ts:282`.
- On a contact the effects code plays audio, spawns particles (with `Math.random`), adds camera trauma, punches FOV, sets `g.hitStop`, pins the drawn ball, cues the auto replay, records a replay event and excites the crowd — `src/fx/effects.ts:~309-392,~492-508`.
- The grade text and speed are shown from the `touched` hook, before the drill hears — `src/app/game.ts:687-708`.
- Drills write to the screen themselves through `DrillHud` (`setTitle`, `setScore`, `setStreak`, `showBanner`, `message`, `topCall`, `go`, `call`) — `src/game/modes/mode.ts:32-60`. The file says so: "The drills still say what to show, word for word. Reporting what happened and leaving the words to the display is the next step of docs/adr/0010." — `src/game/modes/mode.ts:33-36`. `.hud.` call sites: miniRally 14, serveDrill 9, setterDrill 9, spikeDrill 9, receiveDrill 8, freePlay 5, blockDrill 4; `tutorial.ts` 20.
- Drills also emit and read display things: `g.events.emit('setterCall', ...)` (`src/game/modes/miniRally.ts:193,285`), `g.crowd(...)`, `g.markers` (floor rings), and `DrillHost` exposes `rig { mode, pitch }`, `views.get(a)` and `fx.replay.contact` to drills — `src/game/modes/mode.ts:98-109`. One known breach remains: `src/game/modes/receiveDrill.ts reads FX (display.ts)` — `tests/architecture.known.ts:32-33`.
- Per frame, `render()` reads simulation state directly: `a.interpolate(alpha)` for every athlete, `ball.interpolate(alpha, hitStop > 0)`, each `AthleteView.update(animDt, tr)`, the camera follows `me.rpos`, the set ring/bar/guide/spot read `contact.setPreview/setSpot/setCatch`, the net mesh follows the ball — `src/app/game.ts:1165-1259`. `render()` also writes onto athletes for the animator (`a.ballPos`, `a.ballVel`, `a.lookAt`, `a.alert`) and calls `contact.platformPoint/handsPoint` — `src/app/game.ts:1178-1187`.
- The body and the net as drawn never feed back: "Everything drawn on top of that is drawn after the step and never read back by it" — `docs/adr/0008-what-the-body-and-the-net-show-never-feeds-back-into-play.md:3-9`.
- Athlete and ball each keep a previous-tick state for interpolation (`prevPos`, `prevYaw`, `rpos`, `ryaw`; ball `prev`, `rpos`, `rquat`) — `src/game/athlete.ts:87-94,495`; `src/game/ballEntity.ts:38-44,211-216`.

### Inferences
- Would double-fire under rollback resimulation, or fire early and then be contradicted under guest prediction: contact sounds, the Perfect chime, particles and sparks, camera trauma/kick/FOV punch, hit-stop, the fire trail, crowd reactions, the grade banner and speed readout, drill banners and score/streak changes, the setter's call, the whistle, the auto replay cue, replay event recording, touch-control haptics on contact, net shake, landing and take-off sounds, and the lesson's `noteContact`/`noteRepEnd` bookkeeping. Footsteps are safe (driven by the view's animation).
- The worst mis-fire for this game is the grade: a guest who predicts their own swing sees "Perfect" with hit-stop at once, and the host may later rule Good or Late. Either the guest's timing is authoritative for its own touch, or the grade display waits for the host.
- Systems that could interpolate between snapshots with little change: athlete root position and yaw (already two-state interpolated), the ball (same), the camera (follows `rpos`), the trail and net press (follow drawn positions). The character rig is harder: it derives arm and body pose from live `Action` fields (`contactPoint`, `contactT`, `hands`, `press`, `charge`), `loadT`, `takeoffT`, `airIntent` and the live ball, so a guest needs those in the snapshot or a locally re-run athlete step for remote athletes.
- To send events to a guest they must become plain data: athlete id instead of `Athlete`, `{x,y,z}` instead of `THREE.Vector3`, plus a tick. HUD text would have to be sent as text, or the drills refactored to report facts (the step ADR 0010 already names as next).

### Gaps
- No event carries a tick or a sequence number; no listener is idempotent.
- No separation between "simulation said X happened" and "show X to this particular player" (the HUD is written for one "you").

## 7. Ball and contacts: whether the post-contact trajectory is fixed at the instant of contact, and how flight is integrated

### Takeaway
A spike, serve, tip, pass, dig, shank and block each resolve in one tick into a single call that overwrites the ball's velocity, spin and float seed; after that the flight is a pure function of `BallState` and the environment until the next touch. Flight is numerical (semi-implicit Euler with adaptive sub-steps, drag, Magnus, float breaks, soft net, antennae), not closed-form. So "send the contact event with the resulting ball state" is viable as a sync primitive, with two caveats: a set is a two-phase contact held in the hands, and a block is a geometric collision between one player's ball and another player's hands.

### Cited Findings
- All velocity changes go through `BallEntity.hit(v, w, knuckle, t, seed)` (in place, bumps `version`) or `BallEntity.launch(p, v, w, knuckle, t, seed)` — `src/game/ballEntity.ts:79-135`. Call sites in the contact system: push `:531`, tip/roll `:541`, float serve `:571`, spike/jump serve `:617`, pass `:942`, shank `:1065`, set load `:1269`, set push `:1361`, block `:1614`, serve toss `:1693` (all `src/game/contact.ts`). Drills launch feeds, for example `src/game/modes/freePlay.ts:184`. An AI setter's set bypasses the contact system and reports through `onAiContact` — `src/game/simulation.ts:36-37,151-153`.
- Swing resolution (`resolveSwing`) happens on the tick `t >= act.contactT` and reads: ball position, athlete state (`pos.y / jumpH`, `vel`, `stats.power`, `loadApproach`, `swingCarry`), the release error fixed at release (`act.err`), the charge, the aim target from the seat's intent, the serve kind, and two to three rng draws (target spread; float seed) — `src/game/contact.ts:361-392,421-647`. The outgoing velocity is solved with `solveSpeedToFloor`/`solveApex` (`src/physics/solve.ts`) and written with `ball.hit(...)`; then `ball.lastTouch` is replaced and a `ContactEvent` emitted — `src/game/contact.ts:~500-647`.
- A float serve's future breaks are fully contained in the state: `seed` is drawn once at contact ("Which way it breaks is drawn here, once, and nobody is told") and the push at time `kt` is a pure function of `(seed, kt)` — `src/game/contact.ts:~564-571`; `src/physics/ball.ts:190-229`.
- The predictor is "Deterministic look-ahead of the ball, using exactly the same step function as the live simulation (so the landing marker, AI and timing windows agree with what will actually happen, until someone touches the ball)" — `src/physics/predict.ts:3-7`. A property test holds it: "lands where the predictor says it will, at the moment it says" — `tests/properties.test.ts:41-42`.
- Integration: `stepBall` splits a tick into `n = min(10, max(1, ceil(speed * dt / (R * 0.45))))` sub-steps; each `subStep` computes `aeroAccel` (quadratic drag, Magnus with a capped lift coefficient, gravity, float push and drag crisis), integrates with semi-implicit Euler (shorter steps near an antenna), then swings the tape and collides with the net, posts, floor and bounds; spin decays by `exp(-dt / spinDecayTime)` per tick — `src/physics/ball.ts:163-181,242-283,286-319`.
- The net top and both antennae are dynamic and carried in the ball state (`tapeY/Z/Vy/Vz`, `ant`) — `src/physics/ball.ts:38-55`.
- A pass draws its error at contact: shank chance, error angle and radius, apex jitter, spin — `src/game/contact.ts:888-942`.
- A set is two-phase: the catch (`pressSet`, one press per ball, `src/game/contact.ts:1133-1138`), then `loadInHands` sets the ball descending at `TIMING.setAbsorbSpeed` with the setter's air velocity (`src/game/contact.ts:1267-1269`), then `pushSet` on release sends it (`src/game/contact.ts:1299-1361`); held past `setHoldMax` it is a lift (`src/game/contact.ts:1219-1250`). Load time is 0.15 game-s (`src/config/skills.ts:114`).
- A block is a collision, not a dice roll: "A blocker is two hands: each a flat plate ... The ball is touched where it passes within its radius of a hand and comes off it as a ball comes off a hand ... Nothing is rolled for the outcome" — `src/config/skills.ts:~181-196`; `docs/adr/0013-a-block-is-two-hands-the-ball-bounces-off.md`. The hands are posed every tick from the blocker's action (`src/game/contact.ts:369-377`), `tryBlock` tests the ball's path this step against them and writes `ball.hit(v, w, 0, t)` (`src/game/contact.ts:1520-1614`); geometry in `src/physics/handContact.ts` and `src/game/blockHands.ts`.
- The assist magnet nudges a human's airborne body toward the ball path each tick, using the prediction — `src/game/contact.ts:394-419`; `src/game/simulation.ts:161-162`.
- The swing's contact time is scheduled at release onto the predicted best moment and "can stretch 45-170 ms to make it" — `src/game/contact.ts:~332-346`; `README.md:~958-960`.

### Inferences
- A contact message of roughly `{tick, athleteId, kind, grade, ball: {p, v, w, knuckle, seed}, tape/antenna state, lastTouch fields}` is enough for any machine to reproduce the flight to within cross-engine floating-point drift until the next touch, and each new contact resynchronises it. The `ContactEvent` type is the natural carrier but today holds object references and lacks the ball state and tick.
- Because the swing's release fixes `err` and `contactT` 45 to 170 ms before the ball is struck, a guest could send "I released at sim time T with charge C and aim A" and the host still has 5 to 20 ticks before contact resolves. That is a built-in latency budget for spikes and serves: up to about 45 ms one-way could be absorbed with no visible correction if the release is honoured at the guest's timestamp.
- Passes and digs have a similar structure (press starts a held action, contact resolves when the ball enters the zone; ideal lead 0.13 to 0.26 s).
- Sets and blocks are where ball authority handoff is hard: during a set the ball is "in the hands" for about 18 ticks under one player's control; a block is decided by the relative geometry of two players' states in the same tick, so if hitter and blocker are on different machines there is no single local owner.
- Because flight is numerical with adaptive sub-steps, a receiver cannot jump analytically to "ball at time t"; it must step from the contact state (cheap: `stepBall` is the same function the predictor runs 721 times per prediction).

### Gaps
- No notion of ball "ownership" or authority exists in the code.
- How large cross-engine drift is over one flight (about 1 to 3 s) is unmeasured; for a float serve the `Math.sin` hash could, in principle, flip a break's direction if a draw lands near a threshold.

## 8. The assist rule and the principle: what constrains a multiplayer design

### Takeaway
The project's written rules forbid the usual latency-hiding tricks that move the ball or bend one player's time: assist may help the body and never the ball, the simulation alone decides where the ball goes, effects may not hide the ball or flash the screen, and a shared session has one clock. They leave room for techniques that act on a player's own body and on when a press is counted.

### Cited Findings
- "**Assist may help the player's body, never the ball**, and it must be fully off at 0." — `AGENTS.md` (The rules of the code). README rule 3: "The physics is honest. The ball goes where your contact sends it, and the simulation, not a script, decides whether it clears the net. Aim assist only helps your body (a little reach, a gentle drift towards the ball; ...) ... at 0 each is off." — `README.md:~43-47`.
- "**Effects amplify, they never replace.** They scale with the quality and power of the touch, never hide the ball, and there are no full-screen flashes." — `AGENTS.md`; `README.md:~48-51` ("A Perfect spike gets a freeze frame, sparks and a floor boom because that is how it feels").
- "True to the court ... would someone who has played on a real court recognise it? Fun but wrong is a bug" — `README.md:24-32`; rule 2 "The skill is the volleyball skill" (graded on when you start the approach, leave the floor, swing) — `README.md:~38-41`; rule 5 "Players are the judge. Changes to the feel get played before they ship." — `README.md:~52-53`.
- "**The simulation has no clock and no dice of its own.** Time is `simTime` and chance is the simulation's seeded `rng`, so the same start gives the same play." and "**All input goes through `Input`** ... so timing windows are identical everywhere." — `AGENTS.md`.
- ADR 0008: "The same inputs give the same contact, to the millisecond, whatever is drawn. Where the picture and the simulation would disagree, the picture gives way" — `docs/adr/0008-...md:~13-16`.
- ADR 0011: one host, guests "predict their own athlete, so their timing still feels local"; "whatever slows or rewinds time for one player ... is for solo play only, and hit-stop freezes everyone together. If a shared freeze does not play well, a shared session goes without hit-stop."; turned down: "one player's time cannot run slower than the other's, or go back while the other's goes on" — `docs/adr/0011-...md:3-13,21-23`.
- ADR 0011 consequences: first milestone "two players on different machines play in the same working game"; transport "browser-to-browser data channels (WebRTC) behind a small interface, because a late snapshot can be dropped", needing "a small service that introduces two browsers: a server-side piece and a network dependency of its own, so it is asked about again when it is built"; "The host has no latency and the guest has some. The first shared mode is therefore a two-player drill on the same side of the net" — `docs/adr/0011-...md:27-36`.
- ADR 0005: AI acts on reads with human reaction time, "never the other team's plan" — `docs/adr/0005-...md:3-11`.
- Boundaries: "Ask first: anything that changes how the game plays (timing windows, physics constants, controls, AI decisions, a new drill or mechanic), a new dependency, and any art or audio asset." — `AGENTS.md` (Boundaries). The only runtime dependency today is `three` — `package.json`.
- The spike's late window is already widened for local input and display latency — `src/config/skills.ts:80-85`.
- Existing assists: reach bonus 0.22 m and air magnet 1.2 m/s at assist 1, set-step assist onto the spot — `src/config/skills.ts:694-697,724-730`; `src/game/setAssist.ts`.

### Inferences
- Lag compensation that **changes the ball** to match what a laggy player saw (snapping the ball back, rewinding the ball for a hit test, widening a remote player's reach after the fact) conflicts with "never the ball" and "the simulation, not a script, decides". Compensation on the **time a press is counted** (the host honours the guest's stamped press time, within a bound) changes no ball physics and fits the existing `inputTime` design; it still alters grading fairness, so it is an "ask first" change.
- Widening timing windows for the guest is a change to timing windows: allowed only with the owner's say, and the README's rule 1 asks that any bent number be written down with the reason.
- A guest's body correction (rubber-banding the predicted athlete) is "helping the body", which the rules permit, but a visible snap contradicts "true to the court"; the walk-back code shows the house style for corrections: no cut, a jog, and a screen "dip" only when out of time (`src/game/seat.ts:160-205`).
- Hit-stop under latency: a freeze that arrives late on the guest would show the ball already past the hand, which the solo code goes out of its way to avoid (`src/game/ballEntity.ts:199-209`). ADR 0011 already authorises dropping hit-stop in shared play.
- Hiding the ball during a correction, or a full-screen fade on resync, is ruled out by rule 4.
- Any new networking library or signalling service is a new dependency and a server-side piece: both are explicitly owner decisions.

### Gaps
- No written rule says whose view wins when host and guest disagree on a grade.
- No rule covers disconnects, pauses or a player leaving in a shared session.

## 9. Build and deploy facts relevant to infrastructure

### Takeaway
Court Feel is a static, client-only Vite build on Vercel with no backend, no service worker and one runtime dependency (`three`); there is nowhere today to run signalling or an authoritative server. Builds are stamped with version and commit, and the dev site (every merge to `main`) and the public site (version tags) will routinely be different builds.

### Cited Findings
- `vercel.json` contains only one header rule: `X-Robots-Tag: noindex` for host `court-feel-dev.jackzxq.dev`. No rewrites, functions, crons or env — `vercel.json:1-10`. There is no `api/` directory (top-level listing: `docs`, `scripts`, `src`, `tests`, config files).
- `package.json`: `"type": "module"`, `engines.node: "22.x"`, dependencies `three ^0.187.0` only; dev: `vite ^8.3.5`, `vitest ^5.1.0`, `typescript ^5.9.3`, `playwright 1.63.0`, eslint, prettier — `package.json`.
- `vite.config.ts`: `base: './'`, `build.target: 'es2022'`, no sourcemaps, `__BUILD__ = { version, commit (7 chars from VERCEL_GIT_COMMIT_SHA / GITHUB_SHA / git), time }` — `vite.config.ts:6-31`. `BUILD_LABEL = "v0.2.0 · abc1234"` is shown in the menus, `BUILD_ID = "0.2.0+abc1234"` goes with error reports — `src/core/build.ts:1-8`.
- No service worker, no `fetch` for game data, no WebSocket/WebRTC: the only network call is the optional error report (`navigator.sendBeacon` or `fetch` POST) to `VITE_ERROR_REPORT_URL`, unset by default — `src/core/errors.ts:46-47`; `src/env.d.ts:4-7`; `src/main.ts:22`.
- `index.html` has no Content-Security-Policy meta tag; `vercel.json` sets no CSP header — `index.html:1-19`; `vercel.json`.
- Persistence is `localStorage` only: settings, menu state, playbook, lesson progress, a graphics flag — `src/app/settings.ts:110,120`; `src/ui/menu.ts:227,937`; `src/app/playbook.ts:8,12`; `src/app/lessonStore.ts:6-7`; `src/app/game.ts:797,805`.
- Quick-start links already parse query parameters: `?mode=spike&pos=OH&cam=fp&bot=perfect&hand=left` and `venue=` — `src/app/launch.ts:5-43`; `src/main.ts:321,336`.
- Release flow: merging to `main` updates the dev site `court-feel-dev.jackzxq.dev`; the public site `court-feel.jackzxq.dev` changes only when a `v<x.y.z>` tag is pushed, which fast-forwards a `release` branch that Vercel deploys; pull requests get Vercel previews — `AGENTS.md` (Releasing); `.github/workflows/release.yml` (header comments and steps).
- CI jobs: check (typecheck, lint, format, unit tests, build), end-to-end in headless Chromium, and the trace, each on `ubuntu-latest` with Node from `.nvmrc` (22) — `.github/workflows/ci.yml:58-78,115-129,143-168`.
- Test and debug hooks are exposed on `window` (`__court`, `__menu`, `__touch`, `__errors`) — `src/env.d.ts:9-15`.

### Inferences
- Version skew between two connected clients is the normal case, not an edge case: dev site vs public site, a preview vs either, or a tab left open across a deploy (no service worker, so a reload fetches the new bundle, but nothing forces a reload). Under a host-authoritative model skew would show as mismatched snapshot or intent schemas and as guest prediction using different config numbers (`src/config/` holds every tunable) from the host's, so predicted jumps and timing cues would disagree with the host. Under lockstep or rollback any skew is an immediate desync. `BUILD_ID` already exists to compare in a handshake; nothing compares it today.
- Vercel static hosting cannot hold long-lived connections for a game server. Signalling for WebRTC needs a small always-reachable service (and TURN for players behind strict NATs, which the ADR does not mention); a dedicated authoritative server needs a host outside this deploy path. Both are new infrastructure with cost and operations.
- The absence of a CSP means no header currently blocks WebRTC or WebSocket connections from the page.
- Join links could reuse the existing query-parameter parser.
- The `window.__court` hook means any player can read and change the game from the console; with a browser host, cheating by the host is trivial. Probably acceptable for co-op drills between friends, an owner decision for anything competitive.

### Gaps
- Vercel project settings (regions, plan, whether serverless or edge functions are available to this project) are not in the repository.
- No bundle size was measured (no `dist/` in the checkout; builds were not run in this audit).

## 10. Readiness by netcode model, and open questions for the owner

### Takeaway
The code is closest to the model ADR 0011 already chose (host-authoritative, guests send intents and predict their own athlete), with medium-sized gaps around ticks, snapshots, events and single-user assumptions. Lockstep and rollback are blocked by cross-engine arithmetic and by the lack of any state save/restore. Contact-event sync is well supported by how the ball works and is best seen as a refinement of the host model. A Node server is feasible because the simulation already runs headless in tests, but nothing packages it and the hosting does not exist.

### Cited Findings

Size key: S = days, M = one to two weeks, L = several weeks, XL = a rewrite of a subsystem. Sizes are my estimates.

**A. Host-authoritative snapshots + guest prediction (the ADR 0011 plan)**

| | |
|---|---|
| Already exists | DOM-free `Simulation` with a seat list (`src/game/simulation.ts:63-129`); `Seat.hear(dt, intent)` (`src/game/seat.ts:113-116`); plain-data `Intent` and a `Command` type (`src/game/intent.ts:12-53`); `handsFrom`/`handsLog` (`src/app/game.ts:1009-1026`); a two-seat test with opposite sides, replay from a command log and a silent seat (`tests/seats.test.ts:78-127`); CI hands replay (`scripts/trace.mjs:35-38`); `Pace` isolated, with the host configuration described (`src/app/pace.ts:4-8`); plain-data ball with `copyBall` (`src/physics/ball.ts:19-56,110`); two-state render interpolation (`src/app/game.ts:1167-1169`); aim travels in the intent (`src/game/simulation.ts:106-107`); `BUILD_ID` (`src/core/build.ts:8`) |
| Gap 1 (M) | No snapshot type or serializer. Athletes and actions hold `THREE.Vector3`; ids are a module-global counter. Files: new `src/game/snapshot.ts`, `src/game/athlete.ts`, `src/game/ballEntity.ts`, `src/game/simulation.ts` |
| Gap 2 (M to L) | No guest-side world: views read live `Athlete` objects and about 34 of their fields; needs puppet athletes fed by snapshots, a snapshot buffer and interpolation delay, and reconciliation of the guest's own predicted athlete. Files: `src/app/game.ts`, `src/character/athleteView.ts`, new guest loop |
| Gap 3 (M) | Intents are per render frame with frame dt: `Command.frame`, `Seat.frame`, the press buffer and walk back in real seconds, `Mode.frame` reading command keys. Needs intents applied or stamped per tick. Files: `src/game/intent.ts`, `src/game/seat.ts`, `src/game/userController.ts`, `src/game/modes/*.ts` (five drills with `frame`), `src/app/game.ts` |
| Gap 4 (M + decision) | Press timing for the guest: only the set uses `inputTime`; swing, pass, jump, block and toss are stamped with host `simTime`. Files: `src/game/userActions.ts`, `src/game/contact.ts`, `src/game/intent.ts` |
| Gap 5 (M) | Events are synchronous callbacks with object references and no tick; drills write HUD text directly; effects fire immediately. Needs plain-data, tick-stamped events and per-player HUD routing. Files: `src/game/gameEvents.ts`, `src/game/contact.ts`, `src/game/modes/mode.ts` (DrillHud), `src/fx/effects.ts`, `src/ui/hud.ts` |
| Gap 6 (M for one co-op drill, L for versus) | Single-user assumptions: `Game.seat`, global settings hooks, `DrillHost.me/keyPressed/placeUser/returnUser`, `drill.userSetsNext()` with no athlete, `TeamAI.userSlot`. Files: `src/app/game.ts`, `src/game/simulation.ts` (hooks), `src/game/seat.ts`, `src/game/modes/mode.ts` + the chosen drill, `src/ai/team.ts` |
| Gap 7 (S to M) | Shared-clock mode: switch off slow-mo, wheel slow, lesson, auto replay freeze, pause on focus loss; hit-stop decided by host or dropped. Files: `src/app/pace.ts`, `src/app/game.ts`, `src/main.ts`, `src/fx/effects.ts` |
| Gap 8 (M + infra) | Transport interface, WebRTC data channels, signalling service, session and join UI, version handshake. Files: new `src/net/` (needs a layer in `tests/architecture.layers.json`), `src/ui/menu.ts`, `src/app/launch.ts`, a new server-side piece |
| Gap 9 (S) | Host loop depends on `requestAnimationFrame` and pauses when hidden. Files: `src/app/game.ts`, `src/main.ts` |

**B. Deterministic lockstep with input delay**

| | |
|---|---|
| Already exists | Fixed 120 Hz step; one seeded rng; no clocks or dice (tested); same-engine replay from intents (CI); intents as data; silent-seat behaviour |
| Gap 1 (L to XL) | Cross-engine arithmetic: about 230 direct calls to implementation-defined `Math` functions in the simulation layers plus helpers, including the float's `Math.sin` hash (`src/physics/ball.ts:190-193`) and `cosh`/`sinh` at load (`:573-584`). Needs a deterministic maths layer across `src/physics/*`, `src/game/*`, `src/ai/*`, `src/core/mathx.ts`, or a same-engine restriction. ADR 0011 turned this model down for this reason (`docs/adr/0011-...md:17-20`) |
| Gap 2 (M) | Frame-vs-tick input (same as A.3), and it becomes strict: every machine must apply the same intent on the same tick |
| Gap 3 (S to M) | All play-affecting settings must be identical everywhere: per-seat assists, set level, set-by-feel, auto jump set, bodies, hand; `womenNet`, venue open sky. Files: `src/app/game.ts`, `src/game/simulation.ts` |
| Gap 4 (S) | Module-level state: athlete id counter, scratch athletes, `giveWay` WeakMap. Files: `src/game/athlete.ts`, `src/game/approach.ts`, `src/ai/giveWay.ts` |
| Gap 5 (M) | Audit that nothing display-side reaches the play: `DrillHost.rig.pitch`, `views.get`, `fx.replay.contact`, `tutorial.frame` in real time (`src/game/modes/mode.ts:104-109`; `src/game/tutorial.ts:1185`) |
| Gap 6 (S) | A full-state checksum for desync detection (the trace's hash is partial and lives in `scripts/trace.mjs`) |
| Gap 7 (L) | Late join or reconnect needs a full state transfer, which is the same save/restore rollback needs |
| Design conflict | Input delay contradicts "Every action starts on the frame you press it" (`README.md:~957`) and windows as tight as ±1.1 ticks (Elite set); version skew is fatal |

**C. Rollback (predict remote inputs, restore and resimulate)**

| | |
|---|---|
| Already exists | Same as B |
| Gap 1 (XL) | Full save/restore of the simulation: object graphs with identity-keyed references (25+ fields), closures, Athlete-keyed Maps, WeakMaps, module state, caches. Touches nearly every file in `src/game`, `src/ai`, `src/game/modes` |
| Gap 2 (unknown, must measure) | Tick cost. No benchmark; each resimulated contact recomputes a 721-step prediction; two 6-player AI teams |
| Gap 3 (M to L) | Side effects during resimulation: synchronous hooks into audio, particles, HUD, hit-stop, crowd, replay recording; drills calling `g.hud.*` from `step`. Needs an effect ledger keyed by tick |
| Gap 4 (L to XL) | Cross-engine determinism, same as B.1, still required |
| Gap 5 (M) | Frame-vs-tick input, same as B.2 |
| Note | Not considered in the ADRs. The furthest model from the current code |

**D. Contact-event sync with ball authority handoff**

| | |
|---|---|
| Already exists | Every contact funnels through `ball.hit`/`ball.launch` (`src/game/ballEntity.ts:79-135`); small plain-data ball; float fully described by `(seed, kt)`; deterministic flight from state; dice are rolled at the contact instant; `ContactEvent` as the announcement; swing release fixes timing 45 to 170 ms before contact |
| Gap 1 (S to M) | A contact message with tick, athlete id and resulting ball state (including tape and antenna state). Files: `src/game/contact.ts`, `src/game/ballEntity.ts`, `src/game/gameEvents.ts` |
| Gap 2 (M) | Authority model: one rng stream and all AI brains live in one `Simulation`; who rolls for whom, and who owns AI touches. Files: `src/game/simulation.ts`, `src/game/brains.ts` |
| Gap 3 (M + decision) | Two-phase set (ball in the hands for about 18 ticks) and geometric block between two players' states. Files: `src/game/contact.ts:1163-1361,1520-1614` |
| Gap 4 | Remote athletes still need snapshots or interpolation (A.1, A.2), events still need serialising (A.5), drills and judge still need one owner (A.6) |
| Note | Fits as an optimisation on top of A (guest is authoritative for the timing of its own touch; the host applies the result), not as a stand-alone model |

**E. Dedicated headless server running the same simulation in Node**

| | |
|---|---|
| Already exists | The simulation and every drill run in Node under Vitest with no DOM (`tests/headlessGame.ts:46-163`; `tests/drills.test.ts`; `docs/verification.md:~196-199`); architecture tests keep DOM and scene objects out (`tests/architecture.test.ts:122-131`; `tests/architecture.known.ts:17-21`); only dependency is `three`, used as maths; Node 22 |
| Gap 1 (S to M) | No server entry point or build; Vite builds the browser bundle only. The headless `DrillHost` is test code. Files: new `server/` or `src/server/`, `package.json`, `tsconfig*.json`, move parts of `tests/headlessGame.ts` |
| Gap 2 (S) | A tick driver that is not `requestAnimationFrame` (`Game.advance` logic without rendering). Files: extract from `src/app/game.ts:1060-1130` |
| Gap 3 (M) | Per-tick intents (A.3), snapshots (A.1), events (A.5), multi-seat drills (A.6): all shared with A |
| Gap 4 (M + infra) | Transport on the server (WebSocket, WebTransport, or a WebRTC stack for Node) and hosting: Vercel here is static only (`vercel.json`) |
| Gap 5 (unknown) | Capacity per process: tick cost unmeasured |
| Note | ADR 0011 says "One machine runs the simulation, a player's browser at first" (`docs/adr/0011-...md:4-5`): a server is a later step by the ADR's own wording. It removes host advantage and host-tab problems, gives every player latency |

**History of the readiness work** (`git log`)
- `b866f6c` 2026-11-14 docs(adr): record the layered design and the shape of multiplayer; `aaaa322` 2026-11-17 docs(adr): a shared session has no rewind, and its first milestone is two players in one working game.
- `836ccaf` 2026-11-18 refactor(input): a player's hands reach the simulation as an intent; `1cce3e5` the keys a drill listens for come to it in the intent; `024bea0` 2026-11-18 refactor(sim): a player has a seat, and the simulation can hold more than one; `4c184e8` 2026-11-18 refactor(app): how fast the play runs is one module with its own tests; `5f54d3a` a drill is handed a host, and nothing below the app imports Game; `a66a789` 2026-11-18 test(drills): every drill plays in Node with nobody watching; `fddd5a2` the trace plays every drill back from its logged hands.
- Later: `016fd59`, `5048050`, `8c4300a` moved the set-step assist, the walk back and the auto jump set into the seat; `72b3fd7` the simulation gives an AI player its aim assist.

### Inferences
- Suggested order if the ADR 0011 plan is kept, smallest risk first: (1) per-tick intents and a shared-clock switch, verifiable with the existing trace; (2) a two-human co-op drill running locally with two seats fed from two intent sources (no network), which flushes out the single-user assumptions; (3) plain-data events and snapshot; (4) transport and signalling; (5) guest prediction and guest-stamped timing.
- Steps 1 to 3 are all `refactor`-type work that the repository's own gates can hold (`trace:compare` must print `same play`), which is how the earlier readiness steps were landed.
- The measured tick cost is the cheapest missing fact with the widest effect: it decides whether rollback is even thinkable and how many sessions a Node server could carry.

### Gaps (open questions only the owner can answer)
1. Is the first shared mode still a same-side two-player drill (one sets, one hits), and which existing drill does it grow from? Is versus (humans on opposite sides, 1v1 to 6v6) a goal at all, and with or without AI filling the other slots?
2. Whose clock grades a guest's touch: the host's arrival time, or the guest's own stamped time (within what bound)? This decides whether a guest can ever hit Perfect or play the higher set levels.
3. Hit-stop in a shared session: freeze everyone, or drop it? And the Perfect-spike auto replay, which freezes the simulation today?
4. With set slow-mo solo-only, are the set windows (sized for quarter-speed play) to be re-tuned for shared play? That is a change to timing windows.
5. May each player keep their own assists, set level, set-by-feel, auto jump set, custom body and hitting hand in a shared session, or does the session fix them? Who chooses net height and venue (open sky changes play)?
6. Is a signalling service (and TURN relay) acceptable as a server-side piece and a running cost, and where would it be hosted, given the site is static on Vercel? Is a new networking dependency acceptable?
7. Is a browser host (with host advantage, host-tab throttling, and trivially cheatable through `window.__court`) acceptable beyond the first milestone, or is a dedicated server wanted?
8. Which browsers must play together (Chrome only, or Chrome, Firefox and Safari, desktop and phone)? This decides whether cross-engine arithmetic matters for guest prediction quality, and rules lockstep in or out.
9. Must the dev site, the public site and previews interoperate, or may a session require identical `BUILD_ID`?
10. What happens when a player pauses, loses focus, lags badly or leaves: does the game wait, hand the athlete to an AI brain (the `autoUser` path exists), or end?
11. Is the rally rewind named in ADR 0011 a planned solo feature? No code for it exists.
12. What latency and region targets matter (friends on one continent, or worldwide)?
