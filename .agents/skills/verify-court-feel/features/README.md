# Court Feel verification map

This directory is the maintained source for verifying the user-facing behaviour of Court Feel. Read this index before driving the app, then use the matching feature file as the recipe. `../SKILL.md` explains the helper, the clocks and the proof standards.

## Baseline preconditions

- You are in the repo root, on Node 22 (`source ~/.nvm/nvm.sh && nvm use`).
- A session you launched is running and `court doctor` ends with `HEALTHY`.
- Desktop recipes need a session from `court launch`. Touch recipes need one from `court launch --touch`. A recipe says which.
- Never drive a session that this verification run did not start.
- Every recipe starts with its own `court open ...`. Recipes that do not test persistence open with `--fresh`, which is a first visit with default settings. Without a link, a first visit shows the welcome on Home. Recipes that need the drills click `Skip to the drills` first, which opens Train with Outside Hitter, Spike Drill and third person selected.

## Driving conventions

- `court <args>` in a recipe means `.agents/skills/verify-court-feel/court.mjs <args>`, run from the repo root. Keep the quoting exactly as written.
- Run the bullets of a recipe in order. Later bullets build on the state of earlier ones.
- "The state line" is the `state {...}` line the command prints. `court state` prints the full snapshot, with fields such as `start.section`, `start.position`, `settingsPanel.rows`, `hud.camera`, `game.pointerLocked` and `saved.settings.fov`.
- Recipes that play a ball use the manual clock. After a `key` in play, the next `court step` is what makes the game read it.
- In `--until` expressions `g` is the running game and `window.__verify.events` is the recorded list that `court events` prints.
- Prefer the handles in the recipes (ARIA roles and names, the row, chip and card selectors) over coordinates.
- The start screen keeps the sections that are not showing in the page, and a sheet keeps the screen under it. Use the recipes' selectors as written: where one starts with `.view.on`, `.sheet` or `.pause`, a shorter one matches a hidden copy too.
- Numbers in the expected results (points, km/h, target zone) are what a `--fresh --manual` run gives at the time of writing. A change to tuning in `src/config/` can move them. The shape of the result is the contract, not the number.

## Proof and skip reporting

- Capture the action and the resulting state, not only the final screen: quote the state line or the `events` entry, and take a `court shot` after the step that matters.
- A setting or selection is proven when it shows in the UI, in `saved` in `court state`, and again after a reload with `court open`.
- A played rep is proven by its `events` entries (contact, grade, km/h, outcome) and the HUD score.
- End with `court errors` and report its count.
- Record the feature ID and the entry point with every artifact, for example `spike-set-call via key 2`.
- Name the hooks and stand-ins the proof used: manual clock, autopilot, `look`, `esc`, `set`.
- Report an unreachable path with the command you tried and what it printed.
- Do not report a skipped entry point as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behaviour. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behaviour.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with court.mjs` starts with `Preconditions:` and uses labelled bullets that pair each user action with an exact command and the observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands and observable proof.

## Features

- [Start screen](./start-screen.md) covers the first-visit welcome and skipping it, the Home, Train, Play and Learn sections, choosing a drill, a position and a view, the three ways to start, and Continue with the remembered selection.
- [Block Drill](./block-drill.md) covers a block rep, the graded touch and where it met the hands, the score by where the ball landed, and the replay.
- [Spike Drill](./spike-drill.md) covers a scored rep, your route and the route panel, the opposing block, replays, the camera toggle and resetting a rep.
- [Pause and settings](./pause-settings.md) covers pausing, resuming, restarting, quitting, the quick settings, the Settings sheet and its tabs, the Athlete sheet, resetting to defaults, and persistence.
- [Quick-start links](./quick-start-links.md) covers the URL parameters and their fallbacks for bad values.
- [Serve Drill](./serve-drill.md) covers picking one of the three serves, the toss, serving a float, a jump float and a jump serve by hand, the 0 to 4 rating by the pass forced, and the toss and foot faults.
- [Serve lessons](./serve-lessons.md) covers Learn's lesson for each serve: entering it, the together ball for the standing float and the jump serve, the toss ring's white mark, the end dialog and the tick under Learn.
- [Mini Rally](./mini-rally.md) covers the 6 v 6 rally: the serve, your route and the AI setters' plays, the point and the score, and re-serving.
- [Serve Receive / Dig](./receive-drill.md) covers a serve by hand on the manual clock, the ace, and the dead ball: no grade and no pass rating for a ball that has already landed.
- [Match](./match.md) covers a match: picking its length, the rotation and your place in it, your own serve, the libero's replacements, the back-row faults, the end of a set, the change of ends, and the end screen with the player's own numbers.
- [Touch controls](./touch-controls.md) covers the phone layout: the stick, the hold buttons, aiming, the top-row buttons and the setting that turns them on.

## Not mapped yet

These are user-facing and have no feature file. A proof that touches one must say the map does not cover it, and should add the file.

- The first-run tutorial: `START THE TUTORIAL` on the welcome (from the top, it first asks "How much have you played games like this?": four cards, `.level-ask`, each sets every assist; Escape goes back), the three guided balls (together, slow motion, full speed), `Skip tutorial`, the lesson's button under Learn (`START`, `CONTINUE`, `TAKE IT AGAIN`), `CONTINUE THE TUTORIAL` on the welcome of a lesson left part-way, the end dialog (`KEEP HITTING`, `Choose another drill`) and `?tutorial=N` links. `court state` reports it under `tutorial` and `saved.tutorial`, but no recipe drives it yet.
- Learn's controls list and its `Keyboard and mouse` and `Touch` chips.
- Free Play: feed types `1` to `4`, `f` feed now, `t` auto-feed, a toss of your own with `q`.
- Serve Receive / Dig beyond the ace and the dead ball ([its file](./receive-drill.md)): pass ratings 0 to 3, the setter and hitter finishing a good pass.
- Setter Drill: picking a hitter with `1` to `4` (the same key again steps their call), the catch and the bar (right mouse), the play wheel (`C`), the front row and the dump (`G`, `5`: one hand at the top of the jump, `One hand · Dump short` on the grade line; the match page has a recipe), and the far side's defence after a rep (it pulls up after a reaction time, watches the ball down and walks back to its spots; nobody keeps running through the result).
- Plays (the start screen's top bar): the play designer, a saved play on the wheel and the call strip.
- Approach assist (Settings → Assists → Hitting, a slider, 0 by default; `g.settings.approachAssist`, `g.seat.approach.plan`): the body follows the perfect run to a set to you in the Spike Drill and the Mini Rally; at 100% a hitter who only jumps meets the ball. The spike lesson's help level sets it (100 / 60 / 30 / 0%) and it works in the lesson's slow and full-speed balls; the end dialog offers another level only when those two balls say so (`suggestHelpLevel`), and only when both were played (begun at step 2 or earlier: `director.soloRecord`). Settings → Assists → All assists → Help level shows the level, or Custom; on fresh settings no chip is lit, Custom is hidden and the row asks you to pick one (`helpLevelOf` is `unset`).
- Timing rings (Settings → Run-up spot and timing, on by default; `g.mode.runCue.plan` in the Mini Rally, the Spike Drill's `line.tGo` / `line.tPlant`): two rings close in on you, white on the start of a straight sprint, gold on the jump press, green at the moment. Third person: on the floor round your feet (`?cam=tp`); first person: round the crosshair (`.run-ring`). They begin 2 s before their moment (`RUN_RINGS.lead`), timed off the toss / our pass, with the path on the floor before the set; the Mini Rally's `g.mode.runGuide()` gives the run for the set your call would get, and keeps it when the set goes elsewhere (a pass that won't reach the setter: the run's start only). GO is gone from the Spike Drill (the Serve Drill keeps it).
- The set settings in Settings → Assists → Setting (difficulty, ring and bar, set slow-mo, auto jump set, auto help call, set aim assist, arc and marker, hitter spots, keep my pick).
- The setter's touch chips (`OH`, `MB`, `OPP`, `PIPE`, `DUMP`, `PLAY`, `ROW`, `HELP`): `PLAY` by touch has a recipe in [touch controls](./touch-controls.md).
- Crash screen and error reports: `RELOAD`, `Copy details`, the lost-graphics-context message.
- Debug overlay (`F3`).
- Keyboard-only menus (Tab order, the arrow keys between Settings tabs, focus returning to the button that opened a sheet) and reduced motion.
- The production build (`npm run build`, `npm run preview`) and Vercel preview deployments. The helper only drives the dev server.
