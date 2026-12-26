import { AI, FACET_IDS, LEVELS, YOURS_AT_PRO, type AiTuning, type Facet, type LevelId } from '../config';

/**
 * The level of play as a team carries it (`LEVELS`): a copy of `AI` with the
 * level's overrides written in, facet by facet. Your team takes every facet but `YOURS_AT_PRO` from
 * the level; the other team takes all of them. `AI` is never written: it is Pro, and every drill
 * plays at it (the Serve Drill's receivers with two passing numbers of their own, `SERVE_DRILL.receive`).
 *
 * A level is a tuning each team carries, made of facets. It is built once when the rally starts and
 * handed to a team (`TeamAI.ai`), which hands it to each of its players (`Athlete.ai`), and every AI
 * decision reads the tuning of the player making it. Turned down:
 * - Writing the level into `AI` when the rally starts, Pro when it ends (the first build): one level
 *   for both teams, global state to reset, a level left applied leaks into the next drill or test,
 *   and two seats or two matches (#18) cannot hold two levels at once.
 * - Passing the tuning to each brain's constructor: the contact system and the body read AI numbers
 *   for an AI player too (an AI blocker's hands, an AI hitter's soft shot, the body's jump), and they
 *   have the athlete, not the brain. So the athlete carries it.
 * - One override list per level, with "yours" and "theirs" copies: two lists drift apart, and nobody
 *   can say which part of a level is its defence. A facet owns its keys instead (`FACETS`), and a
 *   team takes facets.
 * Your own attack's kills on the level card take your team-mates' level too: at Club your setter's
 * slower, higher balls give their block time to close (with your setter held at Pro, 8 seeds, your
 * kills read 59% at Club and 48% at College). The AI's passing was retuned when Pro's serves went
 * up (`AI.defenderSkill`, `AI.passPressure`) so a Pro side passes them about as well as the old ones:
 * in or semi-system 84% against 85%.
 * When the AI changes: a new AI number goes in `AI` as Pro plays it; if a level should change it, its
 * key goes in the one facet that owns that part of the game, each level that differs gets its
 * override, and it gets a direction in `LEVEL_ORDER` (tests/levels.test.ts). A change to how the
 * brains play: run `npm run levels` on `main` and on the branch and compare the pooled lines. If a
 * level's outcome moved, re-tune the facet that owns the cause at that level, never the outcome; a
 * test in tests/levels.test.ts that fails is a level that no longer plays like its league: fix the
 * tuning, not the test. A mode that plays more than one team (a full match, two seats online) makes
 * a `TeamAI` with `tuningFor(level, team)` for each team; nothing else needs to know the level.
 */

type Section = Record<string, unknown>;

/** which team a tuning is for: yours (the user's team-mates) or theirs */
export type TeamOf = 'yours' | 'theirs';

const isSection = (v: unknown): v is Section => !!v && typeof v === 'object' && !Array.isArray(v);

/** write `from` into `to`, key by key: nested sections in part, arrays as new copies */
function write(to: Section, from: Section): void {
  for (const [k, v] of Object.entries(from)) {
    if (v === undefined) continue;
    if (isSection(v) && isSection(to[k])) write(to[k] as Section, v);
    else to[k] = Array.isArray(v) ? [...(v as unknown[])] : v;
  }
}

/** the facets `team` takes from a level (the rest are Pro's) */
export function facetsFor(team: TeamOf): Facet[] {
  return team === 'theirs' ? [...FACET_IDS] : FACET_IDS.filter((f) => !YOURS_AT_PRO.includes(f));
}

/** how `team`'s AI players play at level `id`: a new tuning, Pro's numbers with the level's facets on top */
export function tuningFor(id: LevelId, team: TeamOf): AiTuning {
  const t = structuredClone(AI) as unknown as Section;
  const level = LEVELS[id].facets;
  for (const f of facetsFor(team)) {
    const o = level[f];
    if (o) write(t, o as Section);
  }
  return t as unknown as AiTuning;
}
