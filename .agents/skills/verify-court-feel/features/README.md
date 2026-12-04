# Court Feel verification map

This directory is the maintained source for verifying the user-facing behaviour of Court Feel. Read this index before driving the app, then use the matching feature file as the recipe. `../SKILL.md` explains the helper, the clocks and the proof standards.

## Baseline preconditions

- A session you launched is running and `court doctor` ends with `HEALTHY`. Desktop recipes need `court launch`, touch recipes `court launch --touch`. A recipe says which.
- Every recipe starts with its own `court open ...`. Recipes that do not test persistence open with `--fresh`, which is a first visit with default settings. Without a link, a first visit shows the welcome on Home. Recipes that need the drills click `Skip to the drills` first, which opens Train with Outside Hitter, Spike Drill and third person selected.

## Driving conventions

- `court <args>` in a recipe means `.agents/skills/verify-court-feel/court.mjs <args>`, run from the repo root. Keep the quoting exactly as written.
- Run the bullets of a recipe in order. Later bullets build on the state of earlier ones.
- "The state line" is the `state {...}` line the command prints. `court state` prints the full snapshot, with fields such as `start.section`, `start.position`, `settingsPanel.rows`, `hud.camera`, `game.pointerLocked` and `saved.settings.fov`.
- The start screen keeps the sections that are not showing in the page, and a sheet keeps the screen under it. Use the recipes' selectors as written: where one starts with `.view.on`, `.sheet` or `.pause`, a shorter one matches a hidden copy too.
- Numbers in the expected results (points, km/h, target zone) are what a `--fresh --manual` run gives at the time of writing. A change to tuning in `src/config/` can move them. The shape of the result is the contract, not the number.

## Proof and skip reporting

`../SKILL.md` has the proof standards. For a recipe, also:

- Record the feature ID and the entry point with every artifact, for example `spike-set-call via key 2`.
- Report an unreachable path with the command you tried and what it printed.
- Do not report a skipped entry point as verified through a different one.

## Adding a feature file

Copy the shape of an existing one and link it under Features. `npm test` holds the shape (`tests/architecture.repo.test.ts`). Keep implementation details out: name only user paths, stable handles, required state, commands and observable proof.

## Features

- [Start screen](./start-screen.md) covers the first-visit welcome and skipping it, the Home, Train, Play and Learn sections, choosing a drill, a position and a view, the three ways to start, and Continue with the remembered selection.
- [Block Drill](./block-drill.md) covers a block rep, the graded touch and where it met the hands, the score by where the ball landed, and the replay.
- [Spike Drill](./spike-drill.md) covers a scored rep, your route and the route panel, the opposing block, replays, the camera toggle and resetting a rep.
- [Pause and settings](./pause-settings.md) covers pausing, resuming, restarting, quitting, the quick settings, the Settings sheet and its tabs, the Athlete sheet, resetting to defaults, and persistence.
- [Quick-start links](./quick-start-links.md) covers the URL parameters and their fallbacks for bad values.
- [Serve Drill](./serve-drill.md) covers picking one of the three serves, the toss, serving a float, a jump float and a jump serve by hand, the 0 to 4 rating by the pass forced, and the toss and foot faults.
- [Serve lessons](./serve-lessons.md) covers Learn's lesson for each serve: entering it, the together ball for the standing float and the jump serve, the toss ring's white mark, the end dialog and the tick under Learn.
- [Mini Rally](./mini-rally.md) covers the 6 v 6 rally: the serve, your route and the AI setters' plays, the point and the score, and re-serving.
- [Touch controls](./touch-controls.md) covers the phone layout: the stick, the hold buttons, aiming, the top-row buttons and the setting that turns them on.

## Not mapped yet

These are user-facing and have no feature file. A proof that touches one must say the map does not cover it, and should add the file.

- The first-run tutorial: `START THE TUTORIAL` on the welcome, the three guided balls (together, slow motion, full speed), `Skip tutorial`, the lesson's button under Learn (`START`, `CONTINUE`, `TAKE IT AGAIN`), `CONTINUE THE TUTORIAL` on the welcome of a lesson left part-way, the end dialog (`KEEP HITTING`, `Choose another drill`) and `?tutorial=N` links. `court state` reports it under `tutorial` and `saved.tutorial`, but no recipe drives it yet.
- Learn's controls list and its `Keyboard and mouse` and `Touch` chips.
- Free Play: feed types `1` to `4`, `f` feed now, `t` auto-feed, a toss of your own with `q`.
- Serve Receive / Dig: pass ratings 0 to 3, the setter and hitter finishing a good pass.
- Setter Drill: picking a hitter with `1` to `4` (the same key again steps their call), the catch and the bar (right mouse), the play wheel (`C`), the front row and the dump (`G`, `5`).
- Plays (the start screen's top bar): the play designer, a saved play on the wheel and the call strip.
- The set settings in Settings → Assists → Setting (difficulty, ring and bar, set slow-mo, auto jump set, set aim assist, arc and marker, hitter spots, keep my pick).
- The setter's touch chips (`OH`, `MB`, `OPP`, `PIPE`, `DUMP`, `PLAY`, `ROW`, `HELP`): `PLAY` by touch has a recipe in [touch controls](./touch-controls.md).
- Crash screen and error reports: `RELOAD`, `Copy details`, the lost-graphics-context message.
- Debug overlay (`F3`).
- Keyboard-only menus (Tab order, the arrow keys between Settings tabs, focus returning to the button that opened a sheet) and reduced motion.
- The production build (`npm run build`, `npm run preview`) and Vercel preview deployments. The helper only drives the dev server.
