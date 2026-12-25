# Court Feel

A 3D volleyball feel sandbox that runs in the browser: TypeScript, Vite and three.js, client-only, no backend. Every change is judged against one principle, **true to the court**: would someone who has played on a real court recognise it? Fun but wrong is a bug. [README.md](README.md#the-principle) explains the principle. This file is the working guide for everyone who changes the code, coding agents and people alike.

## Commands

```bash
source ~/.nvm/nvm.sh && nvm use   # Node 22 (.nvmrc). The default shell may be on another version.
npm ci                            # when node_modules is missing or package-lock.json changed
npm run dev                       # http://localhost:5173
npm run check                     # typecheck, lint, format check, unit tests. Run before every commit.
npm test                          # unit tests only (Vitest, tests/)
npm run format                    # fix formatting with Prettier
npm run e2e                       # every drill in headless Chromium, several minutes, writes scripts/out/
npm run trace                     # plays every drill twice and compares every frame: the same start gives the same play. CI runs it on every pull request.
npm run trace:compare             # plays every drill here and on main and compares every frame, the play and what is drawn. CI runs it on every pull request: only a feat or a fix may differ.
```

Run `npm run e2e` when a change touches a drill, the autopilots, input, touch controls or the menus. First time: `npx playwright install chromium`.

Run `npm run trace:compare` for anything that is not a `feat` or a `fix`: it must print `same play`, and CI fails a pull request of any other type that does not. A `feat` or a `fix` that changes the play will differ, and that is expected: read what it prints against what you meant to change. CI plays every pull request twice with `npm run trace`, which must print `repeatable`: run it when a change touches the simulation, a drill or what is drawn.

## Show it working in the app

Passing tests do not prove a change to the game, its menus, HUD or controls. Drive the real app and capture evidence with the verification skill: read [.agents/skills/verify-court-feel/SKILL.md](.agents/skills/verify-court-feel/SKILL.md), then the feature map in its `features/` directory. When a change adds or alters user-facing behaviour, update the matching feature file in the same pull request.

## The rules of the code

`npm test` holds the first four, and its failure says what to do. It holds part of the fifth. No tool holds the last three: they rest on you.

- **Every tunable number lives in `src/config/`**, in its owner's file and section (`src/config/index.ts` lists them), and is imported from `config`, never from a file inside it. No magic numbers in game code, so the feel can be tuned in one place. The test fails on a new number in a simulation file. The rest rests on you, and so does the doc comment: what the number is, when its name does not say, and where it comes from (the rules, a measurement, a video, a coach, your own play). If you bend reality to make something playable, say so and say why.
- **Every import points down** ([docs/adr/0010](docs/adr/0010-the-simulation-runs-on-its-own.md)): `config`, then `core` and `physics`, then the simulation (`game`, `ai`, the drills in `game/modes`), then everything a player sees or hears, then `main.ts`. No two files import each other in a circle, and `src/physics/` stays pure: only `config`, no three.js scene, no DOM.
- **The simulation has no clock and no dice of its own.** Time is `simTime` and chance is the simulation's seeded `rng`, so the same start gives the same play.
- **All input goes through `Input`** (`src/core/input.ts`). Keys, mouse, touch and the autopilots share that path, so timing windows are identical everywhere.
- **Every piece of game state is reachable from the snapshot's roots** (the simulation and the drill, `src/game/snapshot.ts`), so a flashback puts all of it back and a rally put back plays on as it did. Keep it in a field of an object the game holds, in a `Map` or a `Set`: never in a module's own `let`, a `let` inside a closure, an ES `#private` field, a `WeakMap` or a `WeakSet`. `Snapshot.take` refuses a `WeakMap` or `WeakSet` it can reach and names where it is; the other three rest on you ([docs/verification.md](docs/verification.md#rules-with-no-check-yet)).
- **Assist may help the player's body, never the ball**, and it must be fully off at 0.
- **Effects amplify, they never replace.** They scale with the quality and power of the touch, never hide the ball, and there are no full-screen flashes.
- **Units and frame:** metres, seconds, kilograms, radians (km/h is for display only). Y is up, the net is the plane z = 0, the home team plays on +z facing -z, and facing -z the right hand is +x.

## Before changing a mechanic

The reason a mechanic works the way it does is written down. Read the doc comments on its numbers in `src/config/` and on its code, the unit tests that state its real-court facts, and the records in [docs/adr/](docs/adr/README.md). Then check the change against the five rules of [the principle](README.md#the-principle). The pull request template asks one question for each.

When you make a call that someone would otherwise argue about again, write the reason down: in a doc comment next to the code, saying what was turned down, or as a record in `docs/adr/` when no single place in the code can hold it. [docs/adr/README.md](docs/adr/README.md) has the test and the format.

## How to work on a change

Why the checks are arranged as they are, and where a new rule should live, is in [docs/verification.md](docs/verification.md): hold each rule in the cheapest layer that can hold it.

- **Approach before code.** For a change to the simulation (physics, timing, contacts, AI, a drill's rules), say first what the real court does, which tests will state it and which files it touches. Code written to see whether an approach works is thrown away, not tidied up and kept.
- **The test comes first.** Write the test that states the real-court fact ("the middle leaves the floor on the setter's touch") and watch it fail. Then write the code that passes it. A test written after the code tends to describe the code. CI holds this for a `feat` or a `fix`: a change to the play brings a test that fails on `main`'s code (`node scripts/red-on-base.mjs origin/main` says which of yours do), a new trace run, or a line `Unchecked: <reason>` in the pull request ([docs/verification.md](docs/verification.md#a-change-to-the-play-brings-a-check-or-says-why-not)).
- **Three failed attempts, then stop.** If a fix has not worked after three tries, stop and say what was tried, what each showed and what you would look at next. A fourth guess costs more than the question.
- **A file that keeps growing is a prompt to look for a boundary**, not a failure. A large file with one job and a clear edge is fine. One that several features have to edit at once is where the next split belongs.

## Docs that move with a change

- README: controls, modes, settings and the sections of `src/config/`. The start screen's key list (`src/ui/menu.ts`) and the in-game hints say the same things, so keep them in step.
- The pull request: for a change to the feel, say what was reported, the cause, the fix and how it was measured. That write-up lives in the pull request, not in a file.
- `docs/screenshots/`: real frames only. Retake a shot when the moment it shows changes.
- [docs/verification.md](docs/verification.md): when a check is added, moved or removed, or a rule gets a check it did not have.
- `tests/verification.map.json`: when you add a drill, a serve, a lesson, a setting, a graphics level, a venue or a section of config, add its entry: the unit tests, trace runs and end-to-end checks that hold it, or `manual` and why no check can. `npm test` fails until it is there, and when a check an entry names is renamed or removed.

## Git

- Branch from `main`. A pull request is one task, a unit of work, of a sensible size: there is no fixed limit. Each commit is one concern, so it reads step by step. Fill in `.github/pull_request_template.md`.
- Name every branch `<type>/<short-description>`, in lowercase with hyphens: `feat/setter-calls-the-pass`, `fix/crash-screen-input`. Rename one a tool named for you (`claude/…`, `cursor/…`) before you push it.
- Commit and pull request titles are Conventional Commits, `type(area): what the player notices`, in plain words (CI fails a pull request whose title starts with none of the types below): `feat(rally): the setter calls the pass (HIGH! when out of system)`. For `feat`, `fix` and `perf` the description says what the player notices. For the other types it says what changes for the next contributor. Leave the area out when a change has no single one.
  - `feat`: something new the player can do, see, hear or feel.
  - `fix`: something that was wrong and is now right.
  - `perf`: the same behaviour, running faster or smoother.
  - `refactor`: code reshaped, with nothing changed for the player.
  - `test`: unit tests or the end-to-end run only.
  - `docs`: the README, this file, decision records, screenshots.
  - `ci`: the GitHub workflows.
  - `chore`: tooling, dependencies, agent files and other housework.
- Update a branch by rebasing it on `origin/main` and pushing with `--force-with-lease`. If the rebase or the force-push is not possible, merge `main` in and say so in the pull request.
- **Watch the pull requests you open.** As soon as you open one, follow it without being asked, if your tool can (its CI results, reviews and comments), until it is merged or closed: fix what fails at its cause, and answer each review comment. If your tool cannot follow a pull request, say so when you hand it over, so the person knows nobody is watching it.
- A pull request is merged once CI is green and it has been reviewed. GitHub then deletes its branch: start the next change on a new branch from `main`.
- **Remind the person to play it.** `main` is not production, so the play-test that gates is before a release, not before a merge. On the Vercel preview it is suggested, not enforced, and the developer's to do. When you hand the person a change that touches the game (anything the browser runs, in a `perf` or a `refactor` too), end your message with what to play on the preview (which drill, position, camera or device) and what to look, listen or feel for, and put the same lines under "What no check holds". A change to docs, CI, tooling or tests needs none.

## Releasing

- Merging to `main` updates the dev site, [court-feel-dev.jackzxq.dev](https://court-feel-dev.jackzxq.dev). The public site, [court-feel.jackzxq.dev](https://court-feel.jackzxq.dev), changes only when a version tag is pushed.
- `vercel.json` tells search engines not to index the dev site. Vercel does that itself for preview URLs, but not for a custom domain assigned to a branch. If the dev domain changes, change it there too.
- To release: play the dev site (this is the play-test that gates), then bump `version` in `package.json` in a pull request (`npm version <x.y.z> --no-git-tag-version`) with that version's What's new in `src/ui/whatsNew.ts` (players see it once after the update; a test fails without it), merge it, then tag that commit on `main` as `v<x.y.z>` and push the tag. [.github/workflows/release.yml](.github/workflows/release.yml) checks the tag, runs `npm run check` and the build, and fast-forwards the `release` branch, which Vercel deploys to production.
- `release` is moved by that workflow only. To take a bad release back, use Instant Rollback in Vercel, then fix `main` and tag again. After a rollback Vercel holds the next release until someone promotes it.

## Boundaries

- **Always:** run `npm run check` before committing, and verify user-facing changes in the app.
- **Ask first:** anything that changes how the game plays (timing windows, physics constants, controls, AI decisions, a new drill or mechanic), a new dependency, and any art or audio asset. Assets need an MIT-compatible licence and an entry in [CREDITS.md](CREDITS.md).
- **Never:** skip, weaken or delete a test to get CI green, or commit directly to `main` or `release`.
- **The checks are not yours to loosen.** A check that a change needs (a new guard, a shorter list, a lower count) rides with that change, in a commit of its own. Loosening one (raising a count, lengthening a known list, weakening or removing a test) is never part of the change it would let through: it is a pull request of its own, for the owner to approve. CI holds part of this: it runs the architecture rules and the scripts that judge a pull request as they are on the branch it goes into, and fails when `tests/architecture.known.ts` grows. The owner's review holds the rest ([.github/CODEOWNERS](.github/CODEOWNERS)).

## Agent conventions

Keep agent workflow files generic where possible, so every coding agent can use them:

- Project instructions go in this file, not in `CLAUDE.md` or another tool's equivalent.
- Skills go in `.agents/skills/<name>/SKILL.md`. `.claude/skills` is a symlink to that directory so Claude Code registers the same skills. Do not put real files under it.
- If a tool or plugin tells you to write to its own directory (`.claude/`, `.cursor/` and the like), use the generic location and add a symlink only when the tool cannot read it otherwise.
- Helper scripts under `.agents/` are linted and formatted like `scripts/`.
