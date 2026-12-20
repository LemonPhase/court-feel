# A level is a tuning each team carries, made of facets

ADR 0012 left open how a level's overrides reach the code. They reach it as a
tuning: a copy of `AI` with the level's overrides written in, built once when
the rally starts and handed to a team (`TeamAI.ai`), which hands it to each
of its players (`Athlete.ai`). Every AI decision reads the tuning of the
player making it, and `AI` itself is never written: it is Pro, the default
for anyone without a team (the drills). A level is not one list of numbers
but a set of facets (body, serve, pass, set, attack, block, dig), each the
overrides of its own top-level `AI` keys (`FACETS`), so the two teams can
take different facets from one level: the other team plays the whole level,
while yours keeps its pass and dig at Pro (`YOURS_AT_PRO`), because the
player is the one who should make the difference, not their team-mates'
defence. Writing the level into the shared `AI` was turned down: both teams
then play the same level, a level left applied leaks into the next drill or
test, and two seats or two matches (#18) cannot hold two levels at once.

## Considered options

- **Write the level into `AI` when the rally starts, Pro when it ends.** It
  was the first build. One level for both teams, global state to reset, and a
  read that forgets the reset plays the wrong level.
- **Pass the tuning to each brain's constructor.** It works for the brains,
  but the contact system and the body also read AI numbers for an AI player
  (an AI blocker's hands, an AI hitter's soft shot, the body's jump), and
  they have the athlete, not the brain. The athlete carries it.
- **One override list per level, with "yours" and "theirs" copies.** Two
  lists drift apart, and nobody can say which part of a level is its defence.

## Consequences

- No file under `src/ai/` imports `AI`, and no file reads a number a facet
  names from `AI` itself: it reads `athlete.ai` or `team.ai` (held by
  `tests/architecture.levels.test.ts`). A new AI number is per team from the
  day it is added, and a level can override it by naming it in a facet.
- A number a level overrides is in exactly one facet, and the type of each
  facet only takes its own keys. A new override has to say whether it rises
  or falls with the level (`LEVEL_ORDER` in `tests/levels.test.ts`), so a
  level that is out of order fails a test, not a playtest.
- The AI's block hands that
  [0013](0013-a-block-is-two-hands-the-ball-bounces-off.md) put in `BLOCK.ai`
  are `AI.blockHands`, so each team carries its own: how firm they are, how
  far the outside hand turns in, how hard they press over the net and how wide
  they are (`width`, `press`: 1 at Pro). A lower level's block is a smaller,
  softer pair of hands the ball meets where they are, never a dice roll.
- What a level is for is written as outcomes, not numbers: the level card
  (`npm run levels`) plays seeded all-AI rallies at each level and prints, for
  each team, the points, the kills, the errors, the attacks played soft (tips
  and light hits), the attacks dug and how often the attack was in system.
  `tests/levels.test.ts` holds the facts that must stay true whatever the
  numbers are (at Rec the other team plays soft far more often than at Pro
  (tips and light hits), hardly hits out, kills far less, sets a ball it cannot hit
  back over, and most attacks are in system). When an AI change moves an
  outcome, the card shows which level moved, and the facet to re-tune is the
  one that owns the cause, never the outcome. The card fails when a level is
  clearly easier than the one below it: your team's share of the points or
  your own attack's kills higher by more than two standard errors of the gap.
  Neighbouring levels are a few points apart on four seeds, so a strict order
  would fail on the dice. Your own attack's line takes your team-mates' level
  too: at Club your setter's slower, higher balls give their block time to
  close (with your setter held at Pro, 8 seeds, your kills read 59% at Club
  and 48% at National, now College).
- A brain takes some numbers from `athlete.ai` as it is made and reads the
  rest as it plays, so the tuning is set before the brains are made
  (`TeamAI.add`). A player who plays at another level than their team (the
  card's Pro stand-in) is added with that tuning, never handed it later.
- Pro has none of the bends toward you that every mode had before
  (`AI.userSpikeShank`, `AI.userBlockMisread`), and the drills play Pro. The
  shank floor reached only the Mini Rally, where an AI defender digs your
  spike, so no drill changed with it. The misread did reach the Block Drill,
  which gave the user more stuffs without it, not fewer. The AI's hands are
  the same against your attack as against anyone's at every level
  ([0016](0016-the-ai-is-kinder-to-a-person-through-its-skill-never-its-body.md)):
  a lower level's block is easier to beat by its skill, its reads and its
  timing (`AI.blocking`), and its smaller, softer hands, for everyone.
- `AI` passes better since Pro's serves went up to men's international speeds
  (`defenderSkill` 0.75, `passPressure` 1.2), so the Mini Rally's reception
  at Pro stays where it was. The Serve Drill's receivers keep the numbers from before
  (0.7 and 3.5, `SERVE_DRILL.receive`): your serve there did not get faster,
  and with `AI`'s numbers your jump serve rated 1.93 out of 4 instead of 2.31.
- What the levels are for (round 4, MatusGib, 2026-12-16): Pro is the real
  game with nothing bent for you; College is the game as it was before the
  levels, a little softer; Rec and Club are the steps down. So below College a
  set to you comes down on its spot (`AI.setToYou`). The help goes to the
  other team and to what you are given, never to your own touch: a level
  makes their block worse rather than your sets quicker (MatusGib,
  2026-12-16), so your own set misses as it does at Pro. Serves slow down with the league
  (`AI.serve.pace`), and a Pro server never stands to serve: a jump serve or a jump float
  (`AI.serve.float`; MatusGib, 2026-12-17), a standing float only below Pro. A semi-system pass is a high ball at Club and in system
  at Rec (`AI.semiAs`); at Rec the high ball cost your team 14 points in 100
  on the card, more than a social league's setter would.
- Round 5 (MatusGib, 2026-12-17): Pro is meant to match the real game as
  closely as it can, so a Pro jump serve takes the men's international
  numbers (a 2024 men's first-division study, 1,270 jump serves, mean 88 km/h,
  a quarter over 98; the World League 2006 serves, a tenth over 105): 76-112
  km/h, about 94 on average, one in 20 up to 125. College takes the serves the
  game had before the levels, with jump floats where it had standing ones. The
  AI's passing was retuned (`defenderSkill`, `passPressure`) so a Pro side
  passes the faster serves about as well as it passed the old ones (in or
  semi-system 84% against 85%). The higher the league, the faster the sets
  (`tempo`: every in-system pin set fast at Pro), the more plays (`plays`) and
  the more the middle moves its quick (`middleRoute`); a Rec setter sets the
  pins and the pipe high and the middle its 1. Lower down a light roll shot at
  one of your back-row defenders takes the place of many tips (`lightHit`): a
  tip makes you run to the net, a light hit at a defender is still a ball to
  move to. A Pro block goes up three on a high ball to a pin (`wing.triple`)
  when the far wing can get there in time, and you can be that wing: while
  their set is in the air you stop at a team-mate's shoulder on the floor, so
  the middle stops you and the block closes, instead of the middle giving way.
  The block closes on the pin: the far wing's place is counted from the pin
  blocker, not from the middle on its way there, and no team-mates at the net
  pass through each other while the set flies.

## When the AI changes

1. A new AI number goes in `AI` as Pro plays it. If a level should change it,
   add its key to the one facet that owns that part of the game, give each
   level that differs its override, and give it a direction in `LEVEL_ORDER`.
2. A change to how the brains play: run `npm run levels` on `main` and on the
   branch and compare the pooled lines (one seed is too few points to read).
3. If a level's outcome moved, find the cause and re-tune the facet that owns
   it at that level. A test in `tests/levels.test.ts` that fails is a level
   that no longer plays like its league: fix the tuning, not the test.
4. A mode that plays more than one team (a full match, two seats online) makes
   a `TeamAI` with `tuningFor(level, team)` for each team; nothing else needs
   to know the level.
