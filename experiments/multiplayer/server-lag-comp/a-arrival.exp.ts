import { describe, expect, it } from 'vitest';
import { TOUCH_SCENES, type TouchResult, type TouchScene } from '../latency-timing/lib/touchScenes';
import { ROUND_TRIPS, f0, f1, msOf, pc, table, ticksOf, writeOut, type Cell } from './lib/report';

// Experiment A: no compensation. Every player lags, and a command is judged on the tick it reaches
// the room server.
//
// A client shows the server's latest state and its own athlete predicted. What its player times a
// press against is the server's ball, one way late and then held back by the client's
// interpolation delay; the press takes one way to get back. So a press lands on the server a round
// trip plus the interpolation delay after the moment it was aimed at. The scenes and their
// scripted hands are the latency experiments' (../latency-timing/lib/touchScenes.ts): each earns
// the best grade when heard on time and is here delivered late by that loop delay.
// Writes out/a-arrival.md.

/** the client's interpolation delay (ms): none, and 50 ms (three snapshots at 60 a second) */
const INTERP_MS = [0, 50];
/** games with the simulation's own dice, for what the dice add to a late touch */
const SEEDS = Array.from({ length: 10 }, (_, i) => 101 + i);

const lost = (r: TouchResult): boolean => r.grade === 'none' || r.grade === 'Miss';

/** the play is still alive and under control after the touch (the latency experiments' rule) */
function playable(sc: TouchScene, r: TouchResult): boolean {
  if (lost(r)) return false;
  if (sc.id === 'pass' || sc.id === 'dig') return r.note !== 'Shanked' && (r.grade === 'Perfect' || r.grade === 'Good');
  if (sc.id.startsWith('set')) return r.grade === 'Perfect' || r.grade === 'Good';
  return r.call.startsWith('in') && r.call.endsWith('their side');
}

const dist = (a: { x: number; z: number } | null, b: { x: number; z: number } | null): number =>
  a && b ? Math.hypot(a.x - b.x, a.z - b.z) : NaN;

const signed = (ms: number): string => (Number.isNaN(ms) ? '' : `${ms >= 0 ? '+' : '−'}${f0(Math.abs(ms))} ms`);

/** one cell: the grade, how far the timing moved, and what became of the ball */
function cell(sc: TouchScene, r: TouchResult, zero: TouchResult): string {
  if (r.grade === 'none') return '**never touched**';
  if (r.grade === 'Miss') return `**${r.note.startsWith('LIFT') ? 'a lift: point lost' : r.note || 'missed'}**`;
  // (a set's note leads with the timing and the hitter it went to: the cell has both already)
  const note = r.note
    .split(' · ')
    .filter((p) => !/^[+−-]?\d/.test(p) && p !== 'Outside' && p !== 'Green')
    .join(', ');
  const parts: string[] = [note && r.note !== zero.note ? `${r.grade} (${note})` : r.grade];
  const err = signed(r.errMs - zero.errMs);
  if (err) parts.push(err);
  if (sc.id === 'pass' || sc.id === 'dig' || sc.id.startsWith('set')) {
    const off = dist(r.target, zero.target);
    if (!Number.isNaN(off)) parts.push(`${f1(off)} m off`);
  } else {
    const where = r.call === 'no call' ? '' : r.call.replace('their side', 'their court').replace('own side', 'own court');
    parts.push(`${f1(r.speed)} m/s${where ? `, ${where}` : ''}`);
  }
  return parts.join(' · ');
}

/** which reading of "late" a client that predicts its own athlete and shows the server's ball has */
const SERVER_ROWS = new Set([
  'pass',
  'dig',
  'set-easy-early-bar',
  'set-easy-ontime-bar',
  'set-normal-ontime-bar',
  'set-hard-ontime-bar',
  'spike',
  'spike-arm',
  'block',
  'serve-toss',
]);

describe('A: no compensation, every player lagging', () => {
  const rows = new Map<string, Cell[]>();
  const dice = new Map<string, Cell[]>();

  for (const sc of TOUCH_SCENES.filter((s) => SERVER_ROWS.has(s.id))) {
    it(`${sc.id}: ${sc.label}`, () => {
      const zero = sc.run(0);
      expect(zero.grade, `${sc.id} on time`).toBe('Perfect');
      for (const interp of INTERP_MS) {
        const cells: Cell[] = [];
        const seeded: Cell[] = [];
        for (const rt of ROUND_TRIPS) {
          const d = ticksOf(rt + interp);
          const r = sc.run(d);
          cells.push(cell(sc, r, zero));
          const games = SEEDS.map((seed) => sc.run(d, seed));
          seeded.push(
            `${pc(games.filter((g) => g.grade === 'Perfect').length / games.length)} / ${pc(games.filter((g) => playable(sc, g)).length / games.length)}`,
          );
        }
        rows.set(`${sc.id}/${interp}`, cells);
        dice.set(`${sc.id}/${interp}`, seeded);
      }
    });
  }

  it('writes the table', () => {
    const out: string[] = ['# A. No compensation: a command judged when it reaches the server', ''];
    out.push(
      'Every player lags and nobody is the host. A press is aimed at the ball the client shows (the server’s, one way late, then held back by the client’s interpolation delay) and takes one way to get back, so it is judged a round trip plus the interpolation delay after the moment it was aimed at. A delay is whole fixed steps, rounded up, because a command is played on the first step after it arrives:',
      '',
    );
    out.push(
      table(
        ['Round trip', ...ROUND_TRIPS.map((r) => `${r} ms`)],
        INTERP_MS.map((i): Cell[] => [
          `loop delay with ${i} ms of interpolation`,
          ...ROUND_TRIPS.map((r) => `${ticksOf(r + i)} steps = ${f0(msOf(ticksOf(r + i)))} ms`),
        ]),
      ),
      '',
    );
    out.push(
      'Each cell: the grade (with the game’s note when it changes), how far the timing error moved from the on-time touch, and what became of the ball: how far a pass or a set was sent from where the on-time one went, or an attack’s speed and the judge’s call. Dice held still, so only the delay changes. On time every scene is Perfect.',
      '',
    );
    for (const interp of INTERP_MS) {
      out.push(`## Interpolation delay ${interp} ms`, '');
      out.push(
        table(
          ['Touch', 'What is late', ...ROUND_TRIPS.map((r) => `${r} ms round trip`)],
          TOUCH_SCENES.filter((s) => SERVER_ROWS.has(s.id)).map((sc): Cell[] => [
            sc.label,
            sc.late,
            ...(rows.get(`${sc.id}/${interp}`) ?? []),
          ]),
        ),
        '',
      );
    }
    out.push('## With the game’s own dice', '');
    out.push(
      `The same, over ${SEEDS.length} games a cell with the simulation’s own dice: the share that are still Perfect / the share still playable (a pass or a set that is Perfect or Good and not shanked; an attack, a serve or a block that comes down in their court).`,
      '',
    );
    for (const interp of INTERP_MS) {
      out.push(`### Interpolation delay ${interp} ms`, '');
      out.push(
        table(
          ['Touch', ...ROUND_TRIPS.map((r) => `${r} ms round trip`)],
          TOUCH_SCENES.filter((s) => SERVER_ROWS.has(s.id)).map((sc): Cell[] => [sc.label, ...(dice.get(`${sc.id}/${interp}`) ?? [])]),
        ),
        '',
      );
    }
    writeOut('a-arrival.md', out.join('\n'));
  });
});
