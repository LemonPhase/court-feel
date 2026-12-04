# Verification

How Court Feel keeps a change from breaking the game, and how to decide where a
new rule should live. [AGENTS.md](../AGENTS.md) says what to do; this says why
the checks are arranged the way they are. The list of every test and what it
fails on is in the [README](../README.md#testing).

## The principle

**Hold each rule in the cheapest layer that can hold it.**

There are five places a rule can live. They are ordered by what each costs
every time a change is made:

| Layer | What it is | What it costs |
|---|---|---|
| 1. The codebase | The structure makes the wrong thing awkward or impossible to write | Paid once |
| 2. Static analysis | Types, lint, the architecture test, unit tests, CI | Seconds, every change |
| 3. Verification | Running the game and comparing what happens | Minutes, every change |
| 4. Prose | `AGENTS.md`, decision records, skills | Has to be read, remembered and followed |
| 5. Human review | A person looks | A person, every time |

A rule that lives only in prose is a rule that will be broken by someone who
did not read it, person or agent. A rule that lives only in review is paid for
with attention on every pull request. So when a rule is added, or broken, ask
how high up the table it can go.

The order is Lauren Tan's pyramid ("how do I trust my agents more?").

## Where a new rule goes

Ask these in order and stop at the first yes.

1. **Can the structure make it impossible?** A brain is handed an `AiHost`, so
   it cannot reach the HUD: there is nothing to forbid. A `Simulation` has no
   renderer, so a test can build one. This is the best answer when it exists.
2. **Can a check hold it without running the game?** A type, a lint rule, a
   rule in `tests/architecture.test.ts`, a unit test that states the fact.
3. **Can a run show it?** The trace comparison for "nothing changed", a
   property test for "true for every input", the end-to-end run for "it still
   works in the browser".
4. **Only then prose.** Write it in `AGENTS.md`, and say there why no check
   holds it.
5. **Review is for what only a person can judge:** the feel, a decision, a
   change to the checks themselves.

## What holds what

Each check says what it holds, what it fails on and what it cannot see at the top of its own file.
This is only the index: the rule, and the file to read.

| Rule | Held by |
|---|---|
| Every import points down, no circles, physics is pure, the simulation has no DOM and no renderer ([decision record 0010](adr/0010-the-simulation-runs-on-its-own.md)) | `tests/architecture.test.ts` from `tests/architecture.layers.json`; ESLint in the editor, from the same table |
| The simulation has no clock and no dice of its own | `tests/architecture.test.ts`; `npm run trace` |
| The autopilots roll their own dice | `tests/architecture.autopilot.test.ts` |
| All input goes through `Input` | `tests/architecture.input.test.ts`; the hands replay in `npm run trace` |
| Each layer reads the numbers it owns, and config has one door ([decision record 0014](adr/0014-config-is-one-folder-with-a-file-for-each-owner.md)) | `tests/architecture.config.test.ts` |
| A new number in the simulation has a name in `src/config/` | `tests/architecture.numbers.test.ts`, counts in `tests/architecture.numbers.json` that only go down |
| A test of the play is built on a real simulation, not a stand-in | `tests/architecture.test.ts` (four shapes of a stand-in), `tests/scene.ts`; ESLint (`as any` in a test, a skipped test) |
| Every drill, serve, lesson, setting, graphics level, venue and section of config says what holds it | `tests/verification.map.test.ts`, `tests/verification.map.json` |
| Agent instructions and skills live in one place; a feature file has its shape and its commands exist; assets and libraries are credited; a link in the docs leads somewhere | `tests/architecture.repo.test.ts` |
| The same start gives the same play, drawn and shown the same, with an autopilot and with a person's keys | `npm run trace` (`scripts/trace.mjs`: `RUNS`, `LESSONS`, `KEY_RUNS`, the hands replay, one painted frame) |
| Nobody's look changes the play | `tests/predictionReads.test.ts` |
| Only a `feat` or a `fix` may play differently from the branch it goes into | `npm run trace:compare`, `scripts/same-play-as-base.mjs` |
| A title and every commit subject start with a type | `scripts/title-has-a-type.mjs`, `scripts/pull-request.rule.mjs` |
| A `feat` or a `fix` brings a check, or says why not | `scripts/brings-a-check.mjs` ([below](#a-change-to-the-play-brings-a-check-or-says-why-not)) |
| Every drill plays with nobody watching, its invariants true at every step | `tests/drills.test.ts`, `tests/headlessGame.ts`, `tests/invariants.ts` |
| What the game does for a player, on a bare seat; two players in one simulation | `tests/seatRules.test.ts`, `tests/seats.test.ts` |
| A fact that must hold for every input | `tests/properties.test.ts` |
| Every drill works in a real browser through the real input path | `npm run e2e` (`scripts/e2e.mjs`) |
| What the block does with an attack: a measurement, not a pass or a fail | `node scripts/block-sweep.mjs` |
| A change works in the app | The `verify-court-feel` skill: an agent drives the game and looks |
| The feel, a decision, a change to the checks themselves | A person. The play-test that gates is before a release: `main` is not production |

## The checks cannot be loosened by the change they judge

A check is worth nothing if the change it judges can rewrite it.

- **CI runs the architecture rules as they are on the branch a pull request
  goes into**, as well as the pull request's own (`scripts/rules-from-base.mjs`).
  A pull request that loosens the test still has to pass the old one.
- **The known lists only get shorter.** `tests/architecture.known.ts` names
  every breach that still exists. A new entry fails CI, unless the list ends up
  shorter than it was: a refactor that moves a breach nearer to where it ends
  puts entries in and takes more out. Fix new code; do not list it.
- **The files that judge every change** are listed in
  [.github/CODEOWNERS](../.github/CODEOWNERS). A change to one of them is the
  owner's to approve. A check that a change needs (a new guard, a shorter list,
  a lower count) rides with that change, in a commit of its own. Loosening one
  (raising a count, lengthening a known list, weakening or removing a test) is
  never part of the change it would let through: it is a
  pull request of its own, for the owner to approve.
- **A test is never skipped, weakened or deleted to get CI green.**

## What a passing run does not tell you

Say these out loud in a pull request when they apply.

- **The trace proves what the autopilots and the runs with a person's keys
  play**, in the repeat check and in the comparison. A change they never reach
  passes. It does not cover the menus, touch input (the stick is a way to steer
  that no run has), effects or sound, and a lesson is covered as far as its
  scripted hands get: the spike and the float lesson to the end, the two jump
  serves to their last rep.
- **Two rules for a person that no key reaches**, so no run can: the walk back
  giving way to feet that something else is already moving (with a keyboard a
  move key is the only thing that moves them, and a move key already makes the
  walk back the player's), and every seat being stepped (the app has one seat).
  A unit test on a bare seat holds each (`tests/seatRules.test.ts`: "feet
  already going somewhere are left to it", "every seat's player goes up for
  their own set"). A run that prints `same play` says nothing about them.
- **First person is never played.** Every pass of the trace sets the camera to
  third person. Where a walk back that runs out of time leaves the player
  looking is held in third person (two runs look away first). What the same
  placement does to the first-person view (the eye is started again from the
  new spot, in `Game.userPlaced`) is held by nothing: a refactor that drops it
  prints `same play`. The seat's half is tested: it tells whoever runs the game
  of every placement and whether it was a snap. Until a run plays in first
  person, the rest is a look by a person: look away, get put back on the spot,
  in first person.
- **The trace sees one painted frame**, of the Spike Drill with a block on, and
  only that eight paints of it are one picture. It does not say the picture is
  the right one, and no other drill or moment is painted.
- **The end-to-end run checks that things work, not that they are unchanged.**
- **A property test proves its property**, on the inputs it generates. A fact
  nobody stated is not tested.
- **Passing tests do not prove a change to what the player sees.** Drive the
  app.

## A change to the play brings a check, or says why not

The `check` job holds this for a pull request whose title starts with `feat` or `fix`
(`scripts/brings-a-check.mjs`; the decision is a pure function, `scripts/brings-a-check.rule.mjs`,
held case by case by `tests/bringsACheck.test.ts`). Its description fills in "How it is held" and
"What no check holds". If it touches the play, one of its tests fails on the code of the branch it
goes into (`node scripts/red-on-base.mjs origin/main` says which), or it changes the trace's runs,
or a line `Unchecked: <reason>` stands under "What no check holds". If it touches only what is shown
and heard, a test, the end-to-end run, a feature file or a trace run changed with it, or the same
line stands. Which path is which is one table (`TIERS`), and a path nobody listed is the play.
Every failure says what to do.

What it cannot tell:

- **Whether the test states the fact.** For the play, any test that fails on
  the base passes it: one that only calls a new function is red there. For what
  is shown and heard, any changed test passes it, an empty one too. What a test
  holds is still found by breaking the line it is there for.
- **Whether the reason is a good one.** `Unchecked: no time` passes, on purpose:
  the reason is then written where the owner sees it, in the description and in
  the job's summary, and not left unsaid.
- **Whether a trace run was added.** A run taken out of the list changes the
  list too.
- **Anything about another title.** A change to the play that is called a
  `chore` is asked nothing here. The comparison with the base catches it where
  a run of the trace reaches it, and a title with no type fails its own check.
- **What a line is.** It goes by path, so a comment changed in a file of the
  play is a change to the play.

## Rules with no check yet

A rule that lives in prose only is the one most likely to be broken. List it here with the layer it
should move to, and take it off this list when it gets a check.

| Rule | Where it should go |
|---|---|
| A test holds nothing of the game still but the scene builder's two knobs | The architecture test sees a stub on `rng` or `contact` by name, and ESLint a cast to `any`. A stub through another name, or on a brain or a team, is seen by review only |
| A branch is named `<type>/<short-description>` | A step beside the title check could read the branch's name. It is not there because a tool that names its own branches (`claude/…`) would fail every pull request it opens: the owner's call |
| The README, the start screen's key list and the in-game hints say the same things | A test could read the keys from `src/ui/menu.ts` and look for each in the README's tables |
