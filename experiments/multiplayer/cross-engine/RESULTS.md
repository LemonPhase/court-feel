# How far the simulation drifts between JavaScript engines

One bundle of the game's simulation, the same seeds and the same hands, run in ten engines on one
machine (Linux, x86-64) and compared tick by tick, bit by bit. Measured on 2026-11-29. Nothing in
`src/`, `tests/` or the tooling was changed.

## Conclusion

**The drift over one ball flight is far too small to see, the engines do not agree bit for bit,
and that disagreement did change a match once in the 59 minutes that were played.**

- **One flight, from the same start.** Forty balls flown from starts that were the same bits in
  every engine, 3 s each: the largest distance between any two engines' balls was
  **0.000 000 002 5 mm** (2.5e-9 mm), bounces off the floor and the net included, and
  2.0e-10 mm before the first bounce. Every bounce and net touch fell on the same tick in every
  engine. Served balls (18 serves, 6 s each, floor bounces included) stayed within 1.4e-8 mm. For
  scale: the ball is 210 mm across, and a pixel is millimetres of court.
- **A float serve never broke the other way.** The sine behind the float's draws
  (`src/physics/ball.ts:190`) differs in the last bit in 0.1 % to 3.3 % of calls between engines, and
  most floats had at least one draw that differed in its bits. No break changed direction: 0 of the
  floats in play (about 100 per pair of engines), and 0 of a million random seed and break pairs for
  every pair of engines. A draw moves by about 5e-12, so it would have to land that close to a
  threshold to flip (that last figure is arithmetic, not a measurement).
- **Whole rallies drift, and the drift grows at the touches, not in the air.** With nothing
  correcting it, the ball's distance between two engines at a touch was 0 to 1e-9 mm in most rallies,
  and millimetres in some long ones (2.4 mm at worst between old and new V8; 11 to 13 mm between V8
  and the other two engines, one touch before the rally below went another way). One touch multiplies
  the distance by 2 to 3 on average and by 100 or more one time in ten, and a new serve brings it back
  to almost nothing (0.000 06 mm at most).
- **It changed an outcome once.** Between V8 and JavaScriptCore, and between V8 and SpiderMonkey, 1
  of 12 Mini Rally runs (54 simulated minutes in all) became another match: in a long rally that began
  82 s into seed 4 the distance went from 9e-9 mm at the third touch to 11 mm at the fourteenth, the
  fifteenth (a set) came one tick early, the next rally was dug by another player, and from the
  eighth point on the two engines had different winners. In one more run (seed 7, SpiderMonkey) one
  set came a tick early and nothing else changed. Between old V8 (Node 18 to 26) and new V8 (Chromium 158, Deno) every one of the 1626
  touches kept its tick, its player and its grade, and every one of the 247 points its winner.
- **V8 is not one engine here.** Node 18, 20, 22, 24, 25 and 26 (V8 10.2 to 14.6) were the same bit
  for bit over all 422 640 ticks, although `Math.pow` changed at V8 13.6. Chromium 158 (V8 15.8) and
  Deno (V8 15.0) agree with each other bit for bit and not with the older V8s: their sin, cos, tan,
  asin, acos, atan2, exp, log, cosh and sinh answer differently in 3 % to 18 % of calls. So two
  Chrome users on different Chrome versions can be on different engines for this purpose.

What that means:

- **(a) A guest that flies the ball itself between the host's contact events: yes.** If the host
  sends the ball as it left the touch (position, velocity, spin, the float's knuckle, clock and
  seed, and the net's state, as exact numbers), a guest on any of these engines flies it to within
  1e-8 mm of the host's until the next touch, with the bounces on the same ticks and the float's
  breaks the same way. No correction that comes from the engines would be visible. Corrections will
  come from the network (a touch the guest predicted that the host resolved otherwise), which this
  experiment did not measure.
- **(b) Input-only lockstep, every machine simulating from the same inputs with nothing else sent:
  not as the code stands.** It would hold between machines on the same engine build. Across engines
  the state differs in its bits within seconds (from the first tick for JavaScriptCore and
  SpiderMonkey, whose `Math.hypot` differs from V8's in a third of calls), lockstep has nothing that
  pulls it back, and in this run one match in twelve went another way within 93 s. It becomes
  realistic in one of two ways. Either the touches stay the host's (as in (a)), with the state sent
  at each one. Or the simulation stops using the engine's inexact Math: with sin, cos, exp, pow,
  hypot and the rest replaced by JavaScript ones (the stretch below), **all ten engines agreed bit
  for bit over the whole run**, 422 640 ticks, 1636 touches, 247 points. Even then a cheap state hash
  sent now and then would be the check that it is still true on an engine nobody measured.

## What was not measured

- **Safari and Firefox themselves.** The session's network blocks the Playwright browser downloads
  (`cdn.playwright.dev`, `playwright.download.prss.microsoft.com`) and Mozilla's archive. Their
  engines ran in stand-ins: JavaScriptCore inside Bun 1.4.5, SpiderMonkey 157 (a nightly build)
  inside PythonMonkey 1.5.1. JavaScriptCore takes some functions from the system's maths library, so
  Safari on macOS or iOS may answer differently from Bun on Linux.
- **Other processors and systems.** Everything ran on one Intel x86-64 Linux machine. ARM (Apple
  silicon, phones), Windows and macOS were not run. The portable-Math result rests on IEEE 754
  arithmetic being the same there, which is expected and not shown here.
- **A person's hands in a rally.** The Mini Rally runs were played by brains (or with the seat idle).
  The only touch by a seat with scripted hands is one graded pass in the free-ball scene. Hands that
  arrive late or differ are the network's problem, not the engine's, and are not in this experiment.
- **What portable Math costs.** The portable bundle ran no slower than the other here (27 s against
  30 s for the whole suite in Node 22), but nothing was timed with care.
- **What is drawn.** Only the simulation ran: no renderer, no interpolation, no effects.
- **The other drills** (spike, block, receive, setter, free play), and the Serve drill's own rules:
  the serves here are the simulation's serve from where that drill stands the player, not the drill.

## The engines

| folder | runtime | engine | platform |
| --- | --- | --- | --- |
| node22 | Node 22.23.5 | V8 12.4.254.21-node.57 | linux x64 |
| node18 | Node 18.20.8 | V8 10.2.154.26-node.39 | linux x64 |
| node20 | Node 20.20.2 | V8 11.3.244.8-node.38 | linux x64 |
| node24 | Node 24.22.3 | V8 13.6.233.17-node.63 | linux x64 |
| node25 | Node 25.9.0 | V8 14.1.146.11-node.25 | linux x64 |
| node26 | Node 26.13.1 | V8 14.6.202.34-node.40 | linux x64 |
| deno | Deno 2.9.6 | V8 15.0.245.2-rusty | linux x64 |
| chromium | Chromium 158.0.8127.36 (Playwright, headless) | V8 15.8.62.31 | Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.8127.36 Safari/537.36 |
| bun | Bun 1.4.5 | JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5) | linux x64 |
| spidermonkey | PythonMonkey 1.5.1 | SpiderMonkey (libmozjs-157a1.so) | linux x86_64 |

Chromium is the one Playwright 1.63 already had. The others were installed outside the repository
(see "To run it again"). Node 22 is the reference because it is the project's Node.

## The scenarios

Every scenario runs a fixed number of 1/120 s ticks whatever happens in it, starts from a seed, and
takes the same hands (or none) in every engine. After every tick the bundle records a fingerprint
of the ball (position, velocity, spin, the float's knuckle, clock and seed, the net's top and both
antennae), a fingerprint of everything else (every athlete's position, velocity, facing and state,
the clock, the dice's own state), and the ball's position as raw bits. Numbers are written as the
hex digits of their float64, never as decimals. It also records every event with its tick: a touch
(who, what, the grade), a call, a bounce or net touch, a float breaking and which way.

| scenario | what it is | ticks |
| --- | --- | --- |
| `rally-6v6-brains-seed<N>` (10 runs: seeds 2024, 7, 1, 2, 3, 4, 5, 6, 8, 9) | the Mini Rally drill for 300 s with `autoUser`: a brain plays the seat's athlete too, so both teams play whole rallies (serve, pass, set, attack, block, dig) with no hands at all. About 150 touches and 20 points each | 36 000 each |
| `rally-idle-libero`, `rally-idle-setter` | the Mini Rally for 120 s as `tests/headlessGame.ts` builds it: a player in the seat, hands off | 14 400 each |
| `serve-<float, jumpFloat, jump>-<ai, player>-seed<1..6>` (18 runs) | one serve from the end line with the simulation's own seeded dice (the timing error, the grade, the float's knuckle and seed all come from the seed), then its flight and bounces for 6 s. `player`: the server is a player's athlete on the Serve drill's spot, so the touch is graded as a player's. Built as `tests/serveRun.ts`, without its fixed dice | 720 each |
| `free-ball-spin-two-seats` | the scene of `tests/seats.test.ts` with spin on the ball: two seats with scripted hands, one runs and jumps, the other holds a pass under a free ball with topspin and sidespin (a graded pass by a player's seat) | 720 |
| `spin-flights` | twelve balls launched with spin up to 60 rad/s about each axis (the launch speed from the game's own solver), 4 s each, nobody on court: drag, Magnus, floor, net, tape | 5 760 |
| `flights-from-identical-starts` | forty balls launched from positions, speeds and spins made by whole-number arithmetic only, so the start is the same bits in every engine; every third is a float. 3 s each. This is the guest's case | 14 400 |

In all: 33 runs, 422 640 ticks (58.7 simulated minutes), 1626 touches, 247 points and 102 floats
in the reference engine.

Each engine ran everything twice. Both times every engine wrote the same bytes as it had the first
time.

## Step 2: the simulation, on the engine's own Math

Every engine against Node 22, and the browsers' engines against each other. A tick is 1/120 s.
Distances are the ball's, between the two engines, in millimetres, and are taken up to the first
touch or call that is not the same one on the same tick (the whole run when there is none).

| engine | against | scenarios bit for bit the same | Mini Rally runs (of 12) with a touch or call on another tick | Mini Rally runs that became another rally (other touches, other points) | touches the same on the same tick | max mm at a touch, until then | max mm while a rally is on, until then | identical starts: max mm over a 3 s flight, bounces included | floats: draws differ / a break flips |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| node18 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node20 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node24 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node25 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node26 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| deno | node22 | 8 of 33 | 0 | 0 | 1626 of 1626 | 2.4 | 2.5 | 2.5e-9 | 96 / 0 of 102 |
| chromium | node22 | 8 of 33 | 0 | 0 | 1626 of 1626 | 2.4 | 2.5 | 2.5e-9 | 96 / 0 of 102 |
| bun | node22 | 2 of 33 | 1 | 1 | 1531 of 1626 | 11 | 12 | 2.5e-9 | 93 / 0 of 98 |
| spidermonkey | node22 | 1 of 33 | 2 | 1 | 1530 of 1626 | 13 | 13 | 3.6e-12 | 53 / 0 of 98 |
| deno | chromium | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| bun | chromium | 3 of 33 | 1 | 1 | 1531 of 1626 | 11 | 12 | 3.6e-12 | 10 / 0 of 98 |
| spidermonkey | chromium | 1 of 33 | 2 | 1 | 1530 of 1626 | 13 | 13 | 2.5e-9 | 91 / 0 of 98 |
| spidermonkey | bun | 1 of 33 | 1 | 0 | 1635 of 1636 | 3.4 | 3.4 | 2.5e-9 | 95 / 0 of 103 |

Chromium 158 against Node 22 (new V8 against old):

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 12045 (100.38 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 3881 (32.34 s) | 699 (5.83 s) | never | 153 of 153 | yes | yes (21) | 2.4 | 2.5 | 2.5 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 6 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 2731 (22.76 s) | 569 (4.74 s) | never | 166 of 166 | yes | yes (19) | 1.4e-5 | 1.2e-4 | 2.3e-4 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 4684 (39.03 s) | 569 (4.74 s) | never | 152 of 152 | yes | yes (20) | 2.4 | 2.5 | 2.5 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 9 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 1108 (9.23 s) | 968 (8.07 s) | never | 157 of 157 | yes | yes (19) | 0.13 | 0.13 | 0.13 at 15221 (126.84 s), after `15092 contact OHA#10 tip Good` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1461 (12.18 s) | 690 (5.75 s) | never | 140 of 140 | yes | yes (22) | 0.027 | 0.028 | 0.028 at 18268 (152.23 s), after `18129 ai SA#6 set ai` | 5 / 0 of 5 |
| rally-6v6-brains-seed5 | no | 2347 (19.56 s) | 702 (5.85 s) | never | 168 of 168 | yes | yes (20) | 1.9e-4 | 1.9e-4 | 3.9e-4 at 14491 (120.76 s), after `14451 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 6382 (53.18 s) | 671 (5.59 s) | never | 146 of 146 | yes | yes (22) | 0.0015 | 0.023 | 0.13 at 19813 (165.11 s), after `19780 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 631 (5.26 s) | never | 176 of 176 | yes | yes (21) | 0.21 | 0.21 | 0.21 at 29986 (249.88 s), after `29879 ai SA#6 set ai` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 512 (4.27 s) | 565 (4.71 s) | never | 138 of 138 | yes | yes (22) | 0.0027 | 0.0028 | 0.0046 at 29474 (245.62 s), after `29445 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 4290 (35.75 s) | 690 (5.75 s) | never | 147 of 147 | yes | yes (21) | 0.037 | 0.037 | 0.037 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 11695 (97.46 s) | 822 (6.85 s) | never | 40 of 40 | yes | yes (10) | 2.8e-12 | 2.8e-12 | 2.8e-12 at 11794 (98.28 s), after `11695 contact OHA#10 serve Early jump` | 5 / 0 of 5 |
| rally-idle-setter | no | never | 547 (4.56 s) | never | 24 of 24 | yes | yes (11) | 0 | 0 | 0 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights | yes | never | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 0 | 0 / 0 of 0 |

JavaScriptCore (Bun) against Chromium 158:

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 3.6e-12 at 5613 (46.77 s), after `5564 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 0.099 | 0.10 | 0.10 at 5485 (45.71 s), after `5433 contact OPPH#3 block Perfect` | 0 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.053 | 0.17 | 0.34 at 34891 (290.76 s), after `34769 hit floor` | 1 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 0.21 | 0.21 | 0.21 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 0 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 654 (5.45 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 0.051 | 0.19 | 0.56 at 26262 (218.85 s), after `26219 hit board` | 0 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 11 | 12 | 12 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 0 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 1218 (10.15 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.62 | 3.5 | 34 at 3100 (25.83 s), after `3062 hit floor` | 0 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.12 | 0.66 at 19813 (165.11 s), after `19780 hit floor` | 2 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | never | 176 of 176 | yes | yes (21) | 1.3 | 4.0 | 29 at 15767 (131.39 s), after `15755 hit floor` | 1 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 0.0063 | 0.40 | 1.2 at 22316 (185.97 s), after `22313 hit floor` | 1 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.0043 | 0.0043 | 0.0043 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 3 / 0 of 8 |
| rally-idle-libero | no | 806 (6.72 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 1.9e-5 | 1.9e-5 | 1.9e-5 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 0 / 0 of 5 |
| rally-idle-setter | no | 397 (3.31 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 0 / 0 of 5 |
| serve-float (6 serves) | 1 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 4.4e-13 | 1.8e-12 at 589 (4.91 s), after `564 hit floor` | 1 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.6e-12 | 3.7e-12 at 437 (3.64 s), after `353 outcome in side:-1 winner:1` | 1 / 0 of 6 |
| serve-jump (6 serves) | 1 of 6 | 4 of 6 runs | 3 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 1.8e-12 at 574 (4.78 s), after `542 hit floor` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.8e-12 at 882 (7.35 s), after `804 hit floor` | 0 / 0 of 0 |

SpiderMonkey against Chromium 158:

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 0.86 | 0.88 | 0.88 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 5 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.14 | 0.46 | 0.91 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 1.2 | 1.3 | 1.3 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 8 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 946 (7.88 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 3.3 | 3.4 | 3.8 at 15583 (129.86 s), after `15453 outcome in side:-1 winner:1` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 13 | 13 | 13 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 1 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 739 (6.16 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.77 | 4.4 | 42 at 3100 (25.83 s), after `3062 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.099 | 0.55 at 19813 (165.11 s), after `19780 hit floor` | 10 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | at 25578 (213.15 s): `25579 ai SH#0 set ai` became `25578 ai SH#0 set ai` | 175 of 176 | yes | yes (21) | 0.37 | 6.6 | 29 at 15767 (131.39 s), after `15755 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 5.1e-4 | 0.0059 | 0.020 at 18564 (154.70 s), after `18535 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.0091 | 0.0091 | 0.0091 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 389 (3.24 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 3.4e-6 | 3.4e-6 | 3.4e-6 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 5 / 0 of 5 |
| rally-idle-setter | no | 867 (7.22 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | 0 of 6 | 5 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.7e-12 | 7.1e-12 at 529 (4.41 s), after `415 outcome out side:-1 winner:-1` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.1e-11 at 1683 (14.03 s), after `1357 hit floor` | 0 / 0 of 0 |

Flights on their own, JavaScriptCore against Chromium (the other pairs are in
[results/tables.md](results/tables.md)):

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 24 | 0 | 0 | 3.6e-12 |
| spin-flights | 12 | 7 | 0 | 0 | 1.8e-12 |

In flight the engines mostly agree to the bit even where their `hypot` differs: one unit in the
last place of the ball's speed changes the drag by less than the rounding of the next step. The
differences come in at the collisions and, for a float, at the sine.

### How the difference grows inside a rally

The ball's distance between JavaScriptCore and Chromium at the 1st touch of a rally (the serve), the
2nd, the 3rd and so on, over every rally of the twelve Mini Rally runs:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 219 | 213 | 196 | 194 | 137 | 85 | 80 | 73 | 61 | 51 | 46 | 31 | 25 | 23 | 19 | 14 | 13 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 3.6e-14 | 1.3e-12 | 1.3e-12 | 1.8e-12 | 1.5e-11 | 7.4e-11 | 6.7e-11 | 1.4e-10 | 8.9e-10 | 2.9e-8 | 1.2e-7 | 4.2e-7 | 4.4e-5 | 3.4e-5 | 1.6e-6 | 1.5e-5 | 8.2e-8 | 8.6e-5 | 0.0034 | 0.051 | 0.033 | 0.0012 | 0.0082 | 0.017 |
| max mm | 4.9e-5 | 1.6e-4 | 4.6e-5 | 0.0034 | 0.0026 | 0.0025 | 0.11 | 0.052 | 0.057 | 1.3 | 0.26 | 0.37 | 0.64 | 11 | 0.21 | 0.19 | 0.62 | 0.53 | 0.027 | 0.039 | 0.44 | 0.090 | 0.43 | 0.0082 | 0.017 |

From one touch of a rally to the next (835 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.9 on (geometric) average, and by 111 or more at one touch in ten.

The rally that went another way (seed 4, JavaScriptCore against Chromium; SpiderMonkey's went the
same way at the same touch):

| tick | time | touch (Chromium) | ball apart (mm) | same touch on the same tick in JavaScriptCore |
| --- | --- | --- | --- | --- |
| 9828 | 81.90 s | `OHA#10 serve Early jump` | 0 | yes |
| 9948 | 82.90 s | `OHH#1 dig Good` | 0 | yes |
| 10100 | 84.17 s | `SH#0 set ai` | 9.5e-09 | yes |
| 10215 | 85.12 s | `OPPH#3 spike Perfect` | 9.9e-07 | yes |
| 10219 | 85.16 s | `OHA#7 block Perfect` | 3.0e-06 | yes |
| 10266 | 85.55 s | `SA#6 dig Perfect` | 1.1e-04 | yes |
| 10473 | 87.28 s | `LA#11 set ai` | 2.6e-05 | yes |
| 10631 | 88.59 s | `OHA#7 tip Good` | 2.3e-05 | yes |
| 10645 | 88.71 s | `MBH#2 block Perfect` | 2.4e-05 | yes |
| 10702 | 89.18 s | `MBA#8 pass Good` | 3.4e-04 | yes |
| 10846 | 90.38 s | `SA#6 set ai` | 0.0031 | yes |
| 10990 | 91.58 s | `OHA#7 spike Perfect` | 0.37 | yes |
| 10996 | 91.63 s | `MBH#2 block Perfect` | 0.64 | yes |
| 11023 | 91.86 s | `MBA#8 pass Late` | 11 | yes |
| 11151 | 92.92 s | `SA#6 set ai` | 112 | no |
| 11315 | 94.29 s | `OPPA#9 spike Perfect` | 278 | no |
| 11318 | 94.32 s | `OHH#1 block Perfect` | 315 | no |

The serve after this one is hit 2.6 m apart in the two engines, the next rally is dug by another
player, and the points differ from there on (45 of the run's 140 touches are the same touch on the
same tick).

Every touch of every run, with the ball's distance, is in
[results/contacts-native.tsv](results/contacts-native.tsv) for four pairs of engines; the first
difference of each run, the flight it came in and every other number are in
[results/tables.md](results/tables.md) and [results/summary.json](results/summary.json).

## Step 3: the raw functions

A million arguments for each function from a seeded stream (whole-number arithmetic, so the
arguments are the same bits everywhere), in ranges the game uses. Each cell: `same` when all million
answers have the same 64 bits, otherwise the share that differ, and how many of those by more than
one unit in the last place (judged from the last four bits of each answer).

Against Node 22:

| function | arguments | node18 | node20 | node24 | node25 | node26 | deno | chromium | bun | spidermonkey |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `acos` | -1..1 | same | same | same | same | same | 7.66 % | 7.66 % | 7.64 % | same |
| `asin` | -1..1 | same | same | same | same | same | 5.99 % | 5.99 % | 5.96 % | same |
| `atan2` | y, x in -20..20 | same | same | same | same | same | 17.8 % | 17.8 % | 17.8 % | same |
| `cos` | angle in -2π..2π | same | same | same | same | same | 3.35 % | 3.35 % | 3.31 % | 0.904 % |
| `cosh` | -5..5 | same | same | same | same | same | 8.17 % (109 by more than 1) | 8.17 % (109 by more than 1) | 8.16 % (110 by more than 1) | same |
| `exp` | -10..2 (damping: -rate*dt) | same | same | same | same | same | 9.81 % | 9.81 % | 9.81 % | same |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same | same | same | same | same | same | same | same | same |
| `hypot (2 args)` | each in -30..30 | same | same | same | same | same | same | same | 35.6 % (1836 by more than 1) | 37.2 % (3833 by more than 1) |
| `hypot (3 args)` | each in -30..30 | same | same | same | same | same | same | same | 4.53 % (11039 by more than 1) | 6.94 % (14606 by more than 1) |
| `log` | 0..100 | same | same | same | same | same | 3.38 % | 3.38 % | 3.38 % | same |
| `pow` | base 0..20, exponent -2..4 | same | same | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % |
| `pow(x, 3)` | base 0..1 (the easing curves) | same | same | 9.92 % | 9.92 % | 9.92 % | 9.92 % | 9.92 % | 27.5 % (28 by more than 1) | 27.5 % (28 by more than 1) |
| `sin` | angle in -2π..2π | same | same | same | same | same | 3.38 % | 3.38 % | 3.35 % | 0.932 % |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | same | same | same | same | same | 3.34 % | 3.34 % | 3.30 % | 0.927 % |
| `sinh` | -5..5 | same | same | same | same | same | 8.85 % (5088 by more than 1) | 8.85 % (5088 by more than 1) | 0.104 % (73 by more than 1) | same |
| `sqrt` | 0..1000 | same | same | same | same | same | same | same | same | same |
| `tan` | -1.5..1.5 | same | same | same | same | same | 3.85 % | 3.85 % | 3.85 % | same |

Against Chromium 158:

| function | arguments | deno | bun | spidermonkey |
| --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same |
| `acos` | -1..1 | same | 0.0662 % | 7.66 % |
| `asin` | -1..1 | same | 0.163 % | 5.99 % |
| `atan2` | y, x in -20..20 | same | 0.0867 % | 17.8 % |
| `cos` | angle in -2π..2π | same | 0.136 % | 3.14 % |
| `cosh` | -5..5 | same | 0.0752 % (1 by more than 1) | 8.17 % (109 by more than 1) |
| `exp` | -10..2 (damping: -rate*dt) | same | 0.0760 % | 9.81 % |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same | same | same |
| `hypot (2 args)` | each in -30..30 | same | 35.6 % (1836 by more than 1) | 37.2 % (3833 by more than 1) |
| `hypot (3 args)` | each in -30..30 | same | 4.53 % (11039 by more than 1) | 6.94 % (14606 by more than 1) |
| `log` | 0..100 | same | 0.0122 % | 3.38 % |
| `pow` | base 0..20, exponent -2..4 | same | same | same |
| `pow(x, 3)` | base 0..1 (the easing curves) | same | 25.7 % | 25.7 % |
| `sin` | angle in -2π..2π | same | 0.138 % | 3.15 % |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | same | 0.137 % | 3.11 % |
| `sinh` | -5..5 | same | 8.83 % (5069 by more than 1) | 8.85 % (5088 by more than 1) |
| `sqrt` | 0..1000 | same | same | same |
| `tan` | -1.5..1.5 | same | 0.246 % | 3.85 % |

Read down the columns: Node 24 to 26 changed only `pow`. V8 15 (Deno, Chromium) changed every
function but `hypot` and `sqrt`. JavaScriptCore is close to V8 15 for most functions (0.01 % to
0.25 % of answers differ) and has its own `hypot`, `sinh` and whole-number powers. SpiderMonkey
answers as old V8 does for most, has its own `sin`, `cos` and `hypot`, and its `pow` is new V8's for
general powers and JavaScriptCore's for whole-number ones. `sqrt` and plain arithmetic are the same
everywhere. `float break way` is the game's use
of the sine (down, left or right): the same for all million in every pair.

## Step 4 (stretch): portable Math

A second bundle, the same in everything but its first lines
([entry.portable.ts](entry.portable.ts), [portableMath.ts](portableMath.ts)): before any of the
game's code or three.js runs, `Math.sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`,
`expm1`, `log`, `log1p`, `log2`, `log10`, `pow`, `sinh`, `cosh`, `tanh`, `cbrt`, `asinh`, `acosh`
and `atanh` are replaced by `@stdlib`'s JavaScript ports of FreeBSD's msun (fdlibm), and `hypot` by
the square root of the sum of the squares. What they are built from is `+ - * /`, `Math.sqrt`,
`abs`, `floor`, `ceil`, and reading and writing the two 32-bit words of a float64 through typed
arrays. Both bundles are built for ES2015, so the simulation's `x ** 2` go through `Math.pow` too.

| engine | against | scenarios bit for bit the same | Mini Rally runs (of 12) with a touch or call on another tick | Mini Rally runs that became another rally (other touches, other points) | touches the same on the same tick | max mm at a touch, until then | max mm while a rally is on, until then | identical starts: max mm over a 3 s flight, bounces included | floats: draws differ / a break flips |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| node18 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node20 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node24 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node25 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node26 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| deno | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| chromium | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| bun | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| spidermonkey | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |

Every engine agrees with Node 22 bit for bit over the whole run, in every scenario, and so with
every other engine. The raw functions too: all million answers the same for every function in every
engine ([results/tables.md](results/tables.md), the last table).

Two things to know before using this:

- It is not the same play as today's. The portable functions are not the engine's to the last bit
  (the reference engine plays 1636 touches with them, 1626 without), so in the game this is a change
  to the play, to be made on purpose and checked as one (`npm run trace:compare` will say so).
- Replacing the functions on the global `Math` is the experiment's shortcut. In the game the
  simulation's calls would go through a module of its own (there are about 240 call sites of the
  inexact functions under `src/physics`, `src/game`, `src/ai`, `src/core` and `src/config`, 126 of
  them `Math.hypot`), and three.js's vector and quaternion maths, which the simulation uses, would
  need the same care or to be left out of the simulation.

## To run it again

Everything generated goes to a folder outside the repository. `$W` is that folder, `$E` where the
engines are installed.

```bash
source ~/.nvm/nvm.sh && nvm use          # Node 22, the reference
E=/tmp/cross-engine/engines; W=/tmp/cross-engine/work; mkdir -p $E/npm $E/stdlib

# the engines (any that is missing is skipped). Never run a plain `playwright install` here.
(cd $E/npm && npm init -y && npm install bun deno \
  node-v18@npm:node@18 node-v20@npm:node@20 node-v24@npm:node@24 node-v25@npm:node@25 node-v26@npm:node@26)
python3 -m venv $E/pmvenv && $E/pmvenv/bin/pip install pythonmonkey       # SpiderMonkey
# the portable functions, for the stretch
(cd $E/stdlib && npm init -y && npm install --ignore-scripts \
  @stdlib/math-base-special-{sin,cos,tan,asin,acos,atan,atan2,exp,expm1,ln,log1p,log2,log10,pow,cosh,sinh,tanh,cbrt,asinh,acosh,atanh})

cd experiments/multiplayer/cross-engine
node build.mjs $W/bundle --portable $E/stdlib   # sim.js and sim.portable.js
node run.mjs $W $E                              # every engine, both bundles: about 8 minutes, 1.1 GB in $W/out
node compare.mjs $W                             # writes results/
```

The versions installed that day: Bun 1.4.5, Deno 2.9.6, Node 18.20.8, 20.20.2, 24.22.3, 25.9.0 and
26.13.1, PythonMonkey 1.5.1, `@stdlib/math-base-special-*` 0.3.x. To add Firefox and WebKit where
the network allows it: `PLAYWRIGHT_BROWSERS_PATH=<a folder of your own> npx playwright install
firefox webkit`, then launch them as `run.mjs` launches Chromium, with that variable set for the
script alone.

## The files

- [entry.ts](entry.ts), [entry.portable.ts](entry.portable.ts): the two bundles' entries. A bundle
  defines `CrossEngine` on the global object and touches nothing else, so it runs in Node, Bun, Deno,
  a browser page and a bare engine.
- [scenarios.ts](scenarios.ts), [harness.ts](harness.ts): the plays, and the headless drill (after
  `tests/headlessGame.ts`, with `autoUser`).
- [record.ts](record.ts): the per-tick fingerprint and the event log.
- [mathFunctions.ts](mathFunctions.ts): the raw function runs. [portableMath.ts](portableMath.ts): the replacement.
- [build.mjs](build.mjs) (esbuild), [run.mjs](run.mjs), [driver.mjs](driver.mjs) (Node, Bun, Deno),
  [spidermonkey.py](spidermonkey.py), [compare.mjs](compare.mjs).
- [results/](results/): `tables.md` (every table, written by `compare.mjs`), `summary.json` (every
  number), `contacts-native.tsv` (every touch for four pairs of engines).
