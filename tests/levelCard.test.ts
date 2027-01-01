import { describe, expect, it } from 'vitest';
import { LEVEL_IDS } from '../src/config';
import { cardLine, playLevel, poolCards, type LevelCard } from './levelProbe';

/**
 * The level card (`npm run levels`; src/core/level.ts): seeded all-AI Mini Rallies at every level, team
 * by team. Not part of `npm test` (it plays an hour of rallies a level, about two minutes to run):
 * run it after an AI change and before re-tuning a level, and compare it with the facts in
 * `tests/levels.test.ts`. One seed is 30 to 40 points, too few to tune on: read the pooled line.
 * It fails when a level is clearly easier than the one below it.
 */
const SECONDS = 900;
const SEEDS = [7, 2024, 11, 99];
/** how many standard errors one level may read easier than the one below before the card fails */
const NOISE = 2;

// It takes minutes, so `npm test` passes it by and `npm run levels` runs it: no test is skipped to get CI green.
// eslint-disable-next-line no-restricted-syntax
describe.runIf(import.meta.env.MODE === 'card')('the level card', () => {
  it('plays every level and prints what each team did', () => {
    const lines: string[] = [];
    const pooled: LevelCard[] = [];
    for (const level of LEVEL_IDS) {
      const cards = SEEDS.map((seed) => playLevel(level, SECONDS, seed));
      pooled.push(poolCards(cards));
      lines.push(...cards.map(cardLine), cardLine(pooled[pooled.length - 1]));
    }
    console.log(`\n${lines.join('\n\n')}\n`);
    expect(lines).toHaveLength(LEVEL_IDS.length * (SEEDS.length + 1));
    // no level clearly easier than the one below it: on the pooled line, neither your team's share of
    // the points nor your own attack's kills is higher than at the level below by more than the
    // noise (`NOISE` standard errors of the gap). Neighbouring levels are only a few points apart on
    // four seeds (PR #165's review read Club as harder to attack against than National (now College), 43% kills
    // against 48%: 8 seeds put it at 47% and 49%), so a strict order would fail on the dice
    const rates = (c: LevelCard) => ({ won: [c.yours.won, c.points], kills: [c.you.kills, c.you.attacks] }) as const;
    for (let i = 1; i < LEVEL_IDS.length; i++) {
      const [lo, hi] = [rates(pooled[i - 1]), rates(pooled[i])];
      for (const k of ['won', 'kills'] as const) {
        const [p0, p1] = [lo[k][0] / lo[k][1], hi[k][0] / hi[k][1]];
        const se = Math.sqrt((p0 * (1 - p0)) / lo[k][1] + (p1 * (1 - p1)) / hi[k][1]);
        expect(p1 - p0, `${k} at ${LEVEL_IDS[i]} against ${LEVEL_IDS[i - 1]}`).toBeLessThan(NOISE * se);
      }
    }
  }, 900_000);
});
