# Court Feel

A 3D volleyball feel sandbox that runs in the browser: TypeScript, Vite and three.js, client-only, no backend. Every change is judged against one principle, **true to the court**: would someone who has played on a real court recognise it? Fun but wrong is a bug ([README.md](README.md#the-principle)).

This file holds only what no check can. Everything a test, the type checker, the linter or CI can hold is held there, and its failure says what to do ([docs/verification.md](docs/verification.md)).

## Commands

Node 22 (`.nvmrc`), `npm ci` when `node_modules` is missing.

```bash
npm run check          # typecheck, lint, format check, unit tests. Run before every commit.
npm run trace          # for a change to the simulation, a drill or what is drawn: must print `repeatable`
npm run trace:compare  # for anything that is not a feat or a fix: must print `same play`
npm run e2e            # for a change to a drill, the autopilots, input, touch or the menus. Several minutes.
```

## What rests on you

- **A number's doc comment.** A tunable number goes in its owner's file in `src/config/`. Say what it is, when its name does not, and where it comes from: the rules, a measurement, a video, a coach, your own play. If you bend reality to make something playable, say so and say why.
- **Assist may help the player's body, never the ball**, and it is fully off at 0.
- **Effects amplify, they never replace.** They scale with the quality and power of the touch, never hide the ball, and there are no full-screen flashes.
- **Units and frame:** metres, seconds, kilograms, radians (km/h is for display only). Y is up, the net is the plane z = 0, the home team plays on +z facing -z, and facing -z the right hand is +x.

## Before changing a mechanic

The reason a mechanic works the way it does is written down: in the doc comments on its numbers in `src/config/` and on its code, in the unit tests that state its real-court facts, and in [docs/adr/](docs/adr/README.md). Read them, then check the change against the five rules of [the principle](README.md#the-principle).

When you make a call that someone would otherwise argue about again, write the reason down: in a doc comment next to the code, saying what was turned down, or as a record in `docs/adr/` when no single place in the code can hold it.

## How to work on a change

- **Approach before code.** For a change to the simulation (physics, timing, contacts, AI, a drill's rules), say first what the real court does, which tests will state it and which files it touches.
- **The test comes first.** Write the test that states the real-court fact ("the middle leaves the floor on the setter's touch") and watch it fail. Then write the code that passes it.
- **Three failed attempts, then stop.** Say what was tried, what each showed and what you would look at next.
- **Show it working in the app.** Passing tests do not prove a change to the game, its menus, HUD or controls. Drive the real app with the `verify-court-feel` skill ([.agents/skills/verify-court-feel/SKILL.md](.agents/skills/verify-court-feel/SKILL.md)), and update its feature file when user-facing behaviour changes.
- **Docs move with the change.** The README documents controls, modes, settings and the sections of `src/config/`. The start screen's key list (`src/ui/menu.ts`) and the in-game hints say the same things. `docs/screenshots/` holds real frames only.

## Git

- Branch from `main`, named `<type>/<short-description>`. A pull request is one task; each commit is one concern. Update a branch by rebasing on `origin/main` and pushing with `--force-with-lease`.
- Titles and commit subjects are `type(area): what the player notices`, in plain words. For `refactor`, `test`, `docs`, `ci` and `chore`, say what changes for the next contributor.
  - `feat`: something new the player can do, see, hear or feel.
  - `fix`: something that was wrong and is now right.
  - `perf`: the same behaviour, running faster or smoother.
  - `refactor`: code reshaped, with nothing changed for the player.
  - `test`: unit tests or the end-to-end run only.
  - `docs`: the README, this file, decision records, screenshots.
  - `ci`: the GitHub workflows.
  - `chore`: tooling, dependencies, agent files and other housework.
- Fill in `.github/pull_request_template.md`. For a change to the feel, say what was reported, the cause, the fix and how it was measured.
- **Remind the person to play it.** When you hand over a change that touches the game (anything the browser runs), end your message with what to play on the preview (which drill, position, camera or device) and what to look, listen or feel for, and put the same lines under "What no check holds".

## Boundaries

- **Ask first:** anything that changes how the game plays (timing windows, physics constants, controls, AI decisions, a new drill or mechanic), a new dependency, and any art or audio asset.
- **Never** weaken or delete a test to get CI green, and never commit directly to `main` or `release`.
- **The checks are not yours to loosen.** A check that a change needs rides with that change, in a commit of its own. Loosening one (raising a count, lengthening a known list, an exemption in the lint config) is a pull request of its own, for the owner to approve.
