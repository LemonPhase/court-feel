import { describe, expect, it } from 'vitest';
import { SET_LEVEL_IDS, SET_LEVELS, TIMING } from '../../../src/config';
import { TICK_MS } from './lib/record';
import { csv, f0, f1, f2, pc, table, writeOut, type Cell } from './lib/report';
import { TOUCH_SCENES, type TouchResult, type TouchScene } from './lib/touchScenes';

// Experiment A: what judging a command when it arrives does to each touch.
//
// Each scene's scripted hands earn the best grade when they are heard on time. They are then
// delivered d ms late against the same ball, and the touch is graded as the game grades it.
// Writes out/a-arrival.md, out/a-arrival.csv and out/a-arrival-fine.csv (every tick to 250 ms).

/** the delays asked for (ms), as whole ticks of 1/120 s */
const DELAYS_MS = [0, 8, 17, 25, 33, 42, 50, 67, 83, 100, 125, 150, 200];
const ticksOf = (ms: number): number => Math.round(ms / TICK_MS);
/** every tick up to 250 ms, for where a grade is lost to the tick */
const FINE = Array.from({ length: 31 }, (_, i) => i);
/** games played with the simulation's own dice, for what the dice add to a late touch */
const SEEDS = Array.from({ length: 20 }, (_, i) => 101 + i);

/** the touch was lost outright: the ball was never touched, a swing met nothing, or the set was a lift */
const lost = (r: TouchResult): boolean => r.grade === 'none' || r.grade === 'Miss';

/** how a lost touch was lost */
const how = (r: TouchResult): string => (r.grade === 'none' ? 'never touched' : r.note || 'missed');

/** the play is still alive and under control after the touch */
function playable(sc: TouchScene, r: TouchResult): boolean {
  if (lost(r)) return false;
  if (sc.id === 'pass' || sc.id === 'dig') return r.note !== 'Shanked' && (r.grade === 'Perfect' || r.grade === 'Good');
  if (sc.id.startsWith('set')) return r.grade === 'Perfect' || r.grade === 'Good';
  // an attack, a serve, a block: the ball comes down in their court
  return r.call.startsWith('in') && r.call.endsWith('their side');
}

const dist = (a: { x: number; z: number } | null, b: { x: number; z: number } | null): number =>
  a && b ? Math.hypot(a.x - b.x, a.z - b.z) : NaN;

interface Row {
  scene: string;
  delayMs: number;
  grade: string;
  note: string;
  errMs: number;
  speed: number;
  land: string;
  landShift: number;
  targetShift: number;
  call: string;
  lost: boolean;
  extra: Record<string, number | string>;
  /** with the simulation's own dice, over SEEDS: the share with the best grade, still playable, and lost */
  seededBest: number;
  seededPlayable: number;
  seededLost: number;
  seededShank: number;
}

describe('A: a command judged when it arrives', () => {
  const rows: Row[] = [];
  const summary: Cell[][] = [];
  const fineRows: (string | number | null)[][] = [];

  for (const sc of TOUCH_SCENES) {
    it(`${sc.id}: ${sc.label}`, () => {
      const zero = sc.run(0);
      // the hands are worth measuring only if they earn the best grade on time
      expect(zero.grade, `${sc.id} on time`).toBe('Perfect');

      // ---- to the tick: how long the best grade holds, and when the touch is lost
      const fine = FINE.map((k) => ({ k, r: sc.run(k) }));
      let holds = 0;
      for (const f of fine) {
        if (f.r.grade !== zero.grade) break;
        holds = f.k;
      }
      const firstLower = fine.find((f) => f.r.grade !== zero.grade);
      const firstLost = fine.find((f) => lost(f.r));
      const firstDead = fine.find((f) => !playable(sc, f.r));
      summary.push([
        sc.label,
        sc.late,
        `${f0(holds * TICK_MS)} ms`,
        firstLower
          ? `${f0(firstLower.k * TICK_MS)} ms: ${firstLower.r.grade === 'none' ? 'never touched' : firstLower.r.grade}`
          : 'never (to 250 ms)',
        firstDead
          ? `${f0(firstDead.k * TICK_MS)} ms: ${lost(firstDead.r) ? how(firstDead.r) : `${firstDead.r.grade}${firstDead.r.note ? `, ${firstDead.r.note}` : ''}, ${firstDead.r.call}`}`
          : 'never (to 250 ms)',
        firstLost ? `${f0(firstLost.k * TICK_MS)} ms: ${how(firstLost.r)}` : 'never (to 250 ms)',
      ]);

      // ---- the delays asked for
      for (const ms of DELAYS_MS) {
        const d = ticksOf(ms);
        const r = d === 0 ? zero : sc.run(d);
        const seeded = SEEDS.map((seed) => sc.run(d, seed));
        rows.push({
          scene: sc.id,
          delayMs: ms,
          grade: r.grade,
          note: r.note,
          errMs: r.errMs,
          speed: r.speed,
          land: r.land ? `${f1(r.land.x)}, ${f1(r.land.z)}` : '–',
          landShift: dist(r.land, zero.land),
          targetShift: dist(r.target, zero.target),
          call: r.call,
          lost: lost(r),
          extra: r.extra,
          seededBest: seeded.filter((x) => x.grade === 'Perfect').length / seeded.length,
          seededPlayable: seeded.filter((x) => playable(sc, x)).length / seeded.length,
          seededLost: seeded.filter(lost).length / seeded.length,
          seededShank: seeded.filter((x) => x.note === 'Shanked').length / seeded.length,
        });
      }
      for (const f of fine)
        fineRows.push([
          sc.id,
          Math.round(f.k * TICK_MS),
          f.r.grade,
          f.r.note,
          Number.isNaN(f.r.errMs) ? null : Math.round(f.r.errMs),
          f.r.call,
        ]);
    });
  }

  it('writes the tables', () => {
    const out: string[] = ['# A. A command judged when it arrives', ''];

    out.push('## The windows the game grades with (src/config/skills.ts)', '');
    out.push(
      table(
        ['Touch', 'What is timed', 'Best grade (Perfect)', 'Good', 'Beyond'],
        [
          [
            'Spike, serve',
            'the release, against a swing’s time before the ball is at the hand',
            `${ms(-TIMING.spikePerfect)} to +${f0(TIMING.spikePerfectLate * 1000)} ms`,
            `${ms(-TIMING.spikeGood)} to +${f0(TIMING.spikeGoodLate * 1000)} ms`,
            'Early / Late; a miss when the hand is more than the stretch reach from the ball',
          ],
          [
            'Swing time',
            'release to contact',
            `${f0(TIMING.swingNominal * 1000)} ms (${f0(TIMING.swingCharged * 1000)} ms fully charged)`,
            `at least ${f0(TIMING.swingMin * 1000)} ms`,
            `at most ${f0(TIMING.swingMax * 1000)} ms`,
          ],
          [
            'Pass',
            `the press, ${f0(TIMING.passLead * 1000)} ms before the ball arrives`,
            `±${f0(TIMING.passPerfect * 1000)} ms`,
            `±${f0(TIMING.passGood * 1000)} ms`,
            'Early / Late; under 50 ms of lead is always Late',
          ],
          [
            'Dig (ball over 22 m/s)',
            `the press, ${f0(TIMING.digLead * 1000)} ms before the ball arrives`,
            `±${f0(TIMING.digPerfect * 1000)} ms`,
            `±${f0(TIMING.digGood * 1000)} ms (read as Late over 22 m/s)`,
            'Late; under 50 ms of lead is always Late',
          ],
          ...SET_LEVEL_IDS.map((id): Cell[] => {
            const L = SET_LEVELS[id];
            return [
              `Set, ${L.label}`,
              `the release, ${f0(TIMING.setLoad * 1000)} ms after the catch; the catch within ±${f0(L.catch * 1000)} ms of the ball${L.handsEarly ? ' (early is free)' : ''}`,
              `±${f0(L.green[0] * 1000)} ms (±${f1(L.green[1] * 1000)} ms on the worst touch)`,
              `±${f0(L.green[0] * L.goodMul * 1000)} ms`,
              `a lift ${f0(TIMING.setHoldMax * 1000)} ms past the top of the bar; a catch ${f0(TIMING.setCatchLate * 1000)} ms late costs the most`,
            ];
          }),
          [
            'Block',
            'where in the jump the hands meet the ball',
            `at ${f0(TIMING.blockPerfectHeight * 100)}% of the jump’s height or more, arms up ${f0(TIMING.blockArmTime * 1000)} ms`,
            `at ${f0(TIMING.blockGoodHeight * 100)}% or more`,
            'Early / Late; no touch when the hands are not there',
          ],
          ['Input buffer', 'a press that cannot be acted on yet is retried for', `${f0(TIMING.bufferWindow * 1000)} ms`, '', ''],
        ],
      ),
      '',
    );

    out.push('## How late each touch can be', '');
    out.push(
      'To the tick (8.3 ms), delays 0 to 250 ms, dice held still. "Play lost": the first delay at which the ball is no longer under control (a pass or a set below Good or shanked; an attack, a serve or a block that does not come down in their court).',
      '',
    );
    out.push(
      table(
        ['Touch', 'Late by d means', 'Best grade holds through', 'First lower grade', 'Play lost at', 'Touch lost outright at'],
        summary,
      ),
      '',
    );

    out.push('## Each touch at each delay', '');
    out.push(
      `Dice held still (one line a delay). "Err" is the timing error the grade was read from (+ is late). "Shift" is how far the ball’s first floor contact moved from where it lands with no delay. The last three columns are ${SEEDS.length} games with the simulation’s own dice: the share graded Perfect, the share still playable (see above), the share lost outright.`,
      '',
    );
    for (const sc of TOUCH_SCENES) {
      out.push(`### ${sc.label}`, '', `Hands: ${sc.hands}. Late by d: ${sc.late}.`, '');
      out.push(
        table(
          [
            'd (ms)',
            'Grade',
            'Note',
            'Err (ms)',
            'Ball speed (m/s)',
            'Lands (x, z)',
            'Shift (m)',
            'Call',
            'More',
            'Perfect',
            'Playable',
            'Lost',
          ],
          rows
            .filter((r) => r.scene === sc.id)
            .map((r) => [
              r.delayMs,
              r.grade === 'none' ? 'never touched' : r.grade,
              r.note || '–',
              f0(r.errMs),
              r.lost ? '–' : f1(r.speed),
              r.land,
              f2(r.landShift),
              r.call,
              Object.entries(r.extra)
                .map(([k, v]) => `${k} ${v}`)
                .join(', ') || '–',
              pc(r.seededBest),
              pc(r.seededPlayable),
              pc(r.seededLost),
            ]),
        ),
        '',
      );
    }
    writeOut('a-arrival.md', out.join('\n'));
    writeOut(
      'a-arrival.csv',
      csv(
        [
          'scene',
          'delayMs',
          'grade',
          'note',
          'errMs',
          'speed',
          'lands',
          'landShift',
          'targetShift',
          'call',
          'seededPerfect',
          'seededPlayable',
          'seededLost',
          'seededShank',
        ],
        rows.map((r) => [
          r.scene,
          r.delayMs,
          r.grade,
          r.note,
          f1(r.errMs),
          f2(r.speed),
          r.land,
          f2(r.landShift),
          f2(r.targetShift),
          r.call,
          r.seededBest,
          r.seededPlayable,
          r.seededLost,
          r.seededShank,
        ]),
      ),
    );
    writeOut('a-arrival-fine.csv', csv(['scene', 'delayMs', 'grade', 'note', 'errMs', 'call'], fineRows));
    expect(rows.length).toBe(TOUCH_SCENES.length * DELAYS_MS.length);
  });
});

function ms(seconds: number): string {
  return f0(seconds * 1000);
}
