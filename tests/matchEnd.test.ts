import { describe, expect, it } from 'vitest';
import type { BestOf, PositionId } from '../src/config';
import { noStats, type MatchReport, type MatchStats } from '../src/game/matchStats';
import { MODE_INFO } from '../src/game/modes/mode';
import { matchEndView } from '../src/ui/matchEnd';

/** an outside hitter's three-set win, with the numbers of a match played */
function played(): MatchStats {
  const s = noStats();
  s.attack = { swings: 24, kills: 11, errors: 3, blocked: 2, fastest: 25.8 };
  s.serve = { serves: 12, aces: 2, errors: 1, fastest: 21.7 };
  s.pass.ratings = [3, 3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 0];
  s.dig = { digs: 7, lost: 2 };
  s.block = { touches: 5, stuffs: 2, lost: 1 };
  s.set = { sets: 3, green: 1, lifts: 0, kills: 1 };
  s.timing.attack = { Perfect: 6, Good: 14, Early: 2, Late: 2, Miss: 2 };
  s.timing.pass = { Perfect: 4, Good: 10, Early: 3, Late: 8, Miss: 0 };
  s.timing.serve = { Perfect: 3, Good: 8, Early: 1, Late: 0, Miss: 0 };
  s.timing.block = { Perfect: 1, Good: 3, Early: 0, Late: 1, Miss: 0 };
  return s;
}

function report(over: Partial<MatchReport> = {}): MatchReport {
  return {
    position: 'OH',
    bestOf: 3,
    winner: 1,
    setsHome: 2,
    setsAway: 1,
    sets: [
      { home: 25, away: 21 },
      { home: 22, away: 25 },
      { home: 15, away: 12 },
    ],
    stats: played(),
    ...over,
  };
}

const tile = (r: MatchReport, title: string) => matchEndView(r).tiles.find((t) => t.title === title)!;

describe('the end of a match: who won, and by what', () => {
  it('a win says YOU WIN, the sets won and lost, and each set with the points of it', () => {
    const v = matchEndView(report());
    expect(v.label).toBe('Match over · Best of 3');
    expect(v.title).toBe('YOU WIN');
    expect(v.won).toBe(true);
    expect(v.score).toBe('2 : 1');
    expect(v.sets).toEqual([
      { text: '25 : 21', won: true },
      { text: '22 : 25', won: false },
      { text: '15 : 12', won: true },
    ]);
  });

  it('a loss says THEY WIN, with your points still on the left and the same numbers of yours', () => {
    const lost = report({
      winner: -1,
      setsHome: 0,
      setsAway: 2,
      sets: [
        { home: 21, away: 25 },
        { home: 23, away: 25 },
      ],
    });
    const v = matchEndView(lost);
    expect(v.title).toBe('THEY WIN');
    expect(v.won).toBe(false);
    expect(v.score).toBe('0 : 2');
    expect(v.sets.map((s) => s.won)).toEqual([false, false]);
    expect(v.tiles).toEqual(matchEndView(report()).tiles);
    expect(v.timing).toEqual(matchEndView(report()).timing);
    expect(v.next).toEqual(matchEndView(report()).next);
  });

  it('a one-set match shows the points of the set, not 1 : 0', () => {
    const v = matchEndView(report({ bestOf: 1, setsHome: 1, setsAway: 0, sets: [{ home: 27, away: 25 }] }));
    expect(v.label).toBe('Match over · One set');
    expect(v.score).toBe('27 : 25');
    // the one set is the big score: it is not said twice
    expect(v.sets).toEqual([]);
  });

  it('a best of five says so, with every set played', () => {
    const sets = [
      { home: 25, away: 20 },
      { home: 20, away: 25 },
      { home: 25, away: 23 },
      { home: 19, away: 25 },
      { home: 13, away: 15 },
    ];
    const v = matchEndView(report({ bestOf: 5, winner: -1, setsHome: 2, setsAway: 3, sets }));
    expect(v.label).toBe('Match over · Best of 5');
    expect(v.title).toBe('THEY WIN');
    expect(v.score).toBe('2 : 3');
    expect(v.sets.map((s) => s.text)).toEqual(['25 : 20', '20 : 25', '25 : 23', '19 : 25', '13 : 15']);
    expect(v.sets.map((s) => s.won)).toEqual([true, false, true, false, false]);
  });
});

describe('the end of a match: your numbers, by what you played', () => {
  const titles = (position: PositionId) => matchEndView(report({ position })).tiles.map((t) => t.title);

  it('says which position the numbers are of', () => {
    expect(matchEndView(report()).position).toBe('Outside Hitter');
    expect(matchEndView(report({ position: 'L' })).position).toBe('Libero');
  });

  it('an outside hitter sees the attack, the pass, the serve and the block', () => {
    expect(titles('OH')).toEqual(['Attack', 'Pass', 'Serve', 'Block']);
  });

  it('an opposite and a middle, who pass no serve, see the dig in place of the pass', () => {
    expect(titles('OPP')).toEqual(['Attack', 'Serve', 'Block', 'Dig']);
    expect(titles('MB')).toEqual(['Attack', 'Serve', 'Block', 'Dig']);
  });

  it('a setter sees the set first, in place of the attack', () => {
    expect(titles('S')).toEqual(['Set', 'Serve', 'Block', 'Dig']);
  });

  it('a libero, who never serves, attacks or blocks, sees the pass and the dig only', () => {
    expect(titles('L')).toEqual(['Pass', 'Dig']);
  });

  it('the attack: kills from swings, then errors, blocked and the fastest ball in km/h', () => {
    expect(tile(report(), 'Attack')).toEqual({
      title: 'Attack',
      big: '11',
      unit: 'kills from 24 swings',
      small: '3 errors · 2 blocked · fastest 93 km/h',
    });
  });

  it('the pass: the average of 3 with one decimal, the count, and how many of each rating', () => {
    expect(tile(report(), 'Pass')).toEqual({
      title: 'Pass',
      big: '2.1',
      unit: 'of 3, over 18 passes',
      small: '7 on the setter · 6 good · 4 out of system · 1 unplayable',
    });
  });

  it('the serve: aces from serves, then errors and the fastest in km/h', () => {
    expect(tile(report(), 'Serve')).toEqual({
      title: 'Serve',
      big: '2',
      unit: 'aces from 12 serves',
      small: '1 error · fastest 78 km/h',
    });
  });

  it('the block: stuffs from touches, then those that kept the ball in play and those lost', () => {
    expect(tile(report(), 'Block')).toEqual({
      title: 'Block',
      big: '2',
      unit: 'stuffs from 5 touches',
      small: '2 kept the ball in play · 1 lost off your hands',
    });
  });

  it('the dig: those kept in play, from the attacks you got a touch on', () => {
    expect(tile(report({ position: 'OPP' }), 'Dig')).toEqual({
      title: 'Dig',
      big: '5',
      unit: 'kept in play from 7 digs',
      small: '2 not played on after you',
    });
  });

  it('the set: those released in the green, the kills off them, the lifts, and your own attacks', () => {
    const s = played();
    s.set = { sets: 31, green: 12, lifts: 1, kills: 14 };
    s.attack = { swings: 4, kills: 1, errors: 0, blocked: 0, fastest: 12 };
    expect(tile(report({ position: 'S', stats: s }), 'Set')).toEqual({
      title: 'Set',
      big: '12',
      unit: 'GREEN from 31 sets',
      small: '14 kills off your sets · 1 lift · 4 attacks of your own, 1 kill',
    });
    s.attack.swings = 0;
    expect(tile(report({ position: 'S', stats: s }), 'Set').small).toBe('14 kills off your sets · 1 lift');
  });

  it('one of anything is said in the singular', () => {
    const s = played();
    s.attack = { swings: 1, kills: 1, errors: 1, blocked: 1, fastest: 20 };
    s.serve = { serves: 1, aces: 1, errors: 0, fastest: 20 };
    s.pass.ratings = [2];
    s.block = { touches: 1, stuffs: 1, lost: 0 };
    const r = report({ stats: s });
    expect(tile(r, 'Attack').unit).toBe('kill from 1 swing');
    expect(tile(r, 'Attack').small).toBe('1 error · 1 blocked · fastest 72 km/h');
    expect(tile(r, 'Serve').unit).toBe('ace from 1 serve');
    expect(tile(r, 'Serve').small).toBe('0 errors · fastest 72 km/h');
    expect(tile(r, 'Pass').unit).toBe('of 3, over 1 pass');
    expect(tile(r, 'Block').unit).toBe('stuff from 1 touch');
  });

  it('a skill with no attempt says so, and gives no number', () => {
    for (const position of ['OH', 'OPP', 'MB', 'S', 'L'] as PositionId[]) {
      const v = matchEndView(report({ position, stats: noStats() }));
      for (const t of v.tiles) expect(t, `${position} ${t.title}`).toEqual({ title: t.title, big: '', unit: 'none this match', small: '' });
    }
  });

  it('a ball that was never clocked gives no fastest', () => {
    const s = played();
    s.attack.fastest = 0;
    expect(tile(report({ stats: s }), 'Attack').small).toBe('3 errors · 2 blocked');
  });
});

describe('the end of a match: your timing', () => {
  it('every graded touch is in the bar once, by grade, in the order Perfect, Good, Early, Late, Miss', () => {
    const v = matchEndView(report());
    expect(v.timing.parts).toEqual([
      { grade: 'Perfect', n: 14 },
      { grade: 'Good', n: 35 },
      { grade: 'Early', n: 6 },
      { grade: 'Late', n: 11 },
      { grade: 'Miss', n: 2 },
    ]);
    expect(v.timing.total).toBe(68);
    expect(v.timing.parts.reduce((n, p) => n + p.n, 0)).toBe(v.timing.total);
  });

  it('a match with no graded touch has an empty bar', () => {
    const v = matchEndView(report({ stats: noStats() }));
    expect(v.timing.total).toBe(0);
    expect(v.timing.parts.every((p) => p.n === 0)).toBe(true);
  });
});

describe('the end of a match: what to work on next', () => {
  it('names the skill most often off its timing, how often, and which way, and offers its drill', () => {
    // the pass: 11 of 25 off (0.44), above the attack's 6 of 26 and the rest
    const v = matchEndView(report());
    expect(v.next.lead).toBe('Work on next:');
    expect(v.next.text).toBe('passing. Your timing was off on 11 of 25, late on 8 of those.');
    expect(v.next.drill).toBe('receive');
    expect(v.next.button).toBe('Practise passing');
  });

  it('every skill has a drill that exists, and a button that names it', () => {
    const want = { attack: 'spike', pass: 'receive', serve: 'serve', set: 'setter', block: 'block' } as const;
    const say = { attack: 'attacking', pass: 'passing', serve: 'serving', set: 'setting', block: 'blocking' } as const;
    for (const skill of ['attack', 'pass', 'serve', 'set', 'block'] as const) {
      const s = noStats();
      s.timing[skill] = { Perfect: 0, Good: 2, Early: 5, Late: 1, Miss: 0 };
      const next = matchEndView(report({ stats: s })).next;
      expect(next.drill, skill).toBe(want[skill]);
      expect(MODE_INFO[next.drill!], skill).toBeDefined();
      expect(next.button, skill).toBe(`Practise ${say[skill]}`);
      expect(next.text, skill).toBe(`${say[skill]}. Your timing was off on 6 of 8, early on 5 of those.`);
    }
  });

  it('says so when every one of them was off the same way, and calls a miss a miss', () => {
    const s = noStats();
    s.timing.attack = { Perfect: 1, Good: 2, Early: 0, Late: 0, Miss: 4 };
    expect(matchEndView(report({ stats: s })).next.text).toBe('attacking. Your timing was off on 4 of 7, a miss every time.');
    s.timing.attack = { Perfect: 1, Good: 2, Early: 1, Late: 0, Miss: 3 };
    expect(matchEndView(report({ stats: s })).next.text).toBe('attacking. Your timing was off on 4 of 7, a miss on 3 of those.');
    s.timing.attack = { Perfect: 1, Good: 2, Early: 0, Late: 4, Miss: 0 };
    expect(matchEndView(report({ stats: s })).next.text).toBe('attacking. Your timing was off on 4 of 7, late every time.');
  });

  it('when nothing stands out it names what went best, with no drill to send you to', () => {
    const s = noStats();
    s.timing.serve = { Perfect: 5, Good: 6, Early: 1, Late: 0, Miss: 0 };
    s.timing.attack = { Perfect: 2, Good: 5, Early: 1, Late: 1, Miss: 0 };
    const next = matchEndView(report({ stats: s })).next;
    expect(next.lead).toBe('Went best:');
    expect(next.text).toBe('serving. 11 of 12 were a Perfect or a Good.');
    expect(next.drill).toBeNull();
  });

  it('with too few touches in any one skill it says only that, with no drill', () => {
    const next = matchEndView(report({ stats: noStats() })).next;
    expect(next.lead).toBe('');
    expect(next.text).toBe('Too few touches in any one skill to say what to work on next.');
    expect(next.drill).toBeNull();
  });
});

describe('the end of a match: every length', () => {
  it.each([1, 3, 5] as BestOf[])('best of %i has a label of its own', (bestOf) => {
    const labels = { 1: 'Match over · One set', 3: 'Match over · Best of 3', 5: 'Match over · Best of 5' };
    expect(matchEndView(report({ bestOf })).label).toBe(labels[bestOf]);
  });
});
