import { describe, expect, it } from 'vitest';
import { MatchScore, type BestOf } from '../src/game/matchScore';

type Side = 1 | -1;

/** a match whose tosses come up as given, in order (then home) */
const match = (bestOf: BestOf, ...tosses: Side[]) => {
  let i = 0;
  return new MatchScore(bestOf, () => tosses[i++] ?? 1);
};

/** `side` wins `n` points in a row */
const run = (m: MatchScore, side: Side, n: number) => {
  let last = m.point(side);
  for (let i = 1; i < n; i++) last = m.point(side);
  return last;
};

/** a set played to `a` : `b`, the points traded so nobody gets ahead by more than they must */
const playSet = (m: MatchScore, home: number, away: number) => {
  const low = Math.min(home, away);
  for (let i = 0; i < low; i++) {
    m.point(1);
    m.point(-1);
  }
  return run(m, home > away ? 1 : -1, Math.abs(home - away));
};

describe('a set', () => {
  it('is won at 25 with two clear (FIVB 6.2)', () => {
    const m = match(5);
    run(m, 1, 24);
    run(m, -1, 23);
    expect(m.point(1).set).toBe(1);
    expect(m.sets).toEqual([{ home: 25, away: 23 }]);
  });

  it('goes on past 25 until one team is two clear', () => {
    const m = match(5);
    for (let i = 0; i < 24; i++) {
      m.point(1);
      m.point(-1);
    }
    expect(m.point(1).set).toBeNull();
    expect([m.home, m.away]).toEqual([25, 24]);
    expect(m.point(-1).set).toBeNull();
    expect(m.point(-1).set).toBeNull();
    expect(m.point(-1).set).toBe(-1);
    expect(m.sets).toEqual([{ home: 25, away: 27 }]);
  });

  it('starts the next one at 0 : 0', () => {
    const m = match(5);
    playSet(m, 25, 20);
    expect([m.home, m.away, m.setNo]).toEqual([0, 0, 2]);
    expect([m.setsHome, m.setsAway]).toEqual([1, 0]);
  });

  it('says who is one point from it', () => {
    const m = match(5);
    run(m, 1, 23);
    expect(m.setPoint).toBeNull();
    m.point(1);
    expect(m.setPoint).toBe(1);
    run(m, -1, 24);
    expect(m.setPoint).toBeNull();
    m.point(-1);
    expect(m.setPoint).toBe(-1);
  });
});

describe('a match', () => {
  it('best of five is won with three sets, and nothing is played after it', () => {
    const m = match(5);
    playSet(m, 25, 20);
    playSet(m, 20, 25);
    playSet(m, 25, 20);
    expect(m.over).toBeNull();
    const last = playSet(m, 25, 20);
    expect(last.match).toBe(1);
    expect(m.over).toBe(1);
    expect([m.setsHome, m.setsAway]).toEqual([3, 1]);
    expect(() => m.point(1)).toThrow();
  });

  it('best of three is won with two sets, best of one with one', () => {
    const three = match(3);
    playSet(three, 25, 20);
    expect(playSet(three, 25, 20).match).toBe(1);
    const one = match(1);
    expect(playSet(one, 21, 25).match).toBe(-1);
  });

  it('the deciding set is played to 15, with two clear (FIVB 6.3.2)', () => {
    const five = match(5);
    playSet(five, 25, 20);
    playSet(five, 20, 25);
    playSet(five, 25, 20);
    playSet(five, 20, 25);
    expect(five.deciding).toBe(true);
    expect(five.target).toBe(15);
    run(five, 1, 14);
    run(five, -1, 14);
    expect(five.point(1).match).toBeNull();
    expect(five.point(1).match).toBe(1);
    expect(five.sets[4]).toEqual({ home: 16, away: 14 });

    const three = match(3);
    playSet(three, 25, 20);
    playSet(three, 20, 25);
    expect(three.target).toBe(15);
  });

  it('a match of one set has no deciding set: it is played to 25', () => {
    const m = match(1);
    expect(m.deciding).toBe(false);
    expect(m.target).toBe(25);
  });

  it('says who is one point from the match', () => {
    const m = match(3);
    playSet(m, 25, 20);
    run(m, 1, 23);
    expect(m.matchPoint).toBeNull();
    m.point(1);
    expect(m.matchPoint).toBe(1);
  });
});

describe('the serve', () => {
  it('goes to whoever won the point: a side-out when it changes hands', () => {
    const m = match(5, 1);
    expect(m.serving).toBe(1);
    expect(m.point(1).sideOut).toBe(false);
    expect(m.serving).toBe(1);
    expect(m.point(-1).sideOut).toBe(true);
    expect(m.serving).toBe(-1);
    expect(m.point(-1).sideOut).toBe(false);
  });

  it('is tossed for before the first set, and the next set starts with the team that did not serve first in the last (FIVB 12.1.1, 12.1.2)', () => {
    const m = match(5, -1);
    expect(m.serving).toBe(-1);
    playSet(m, 25, 20);
    expect(m.serving).toBe(1);
    playSet(m, 25, 20);
    expect(m.serving).toBe(-1);
  });

  it('is tossed for again before the deciding set (FIVB 12.1.1)', () => {
    const m = match(3, 1, 1);
    playSet(m, 25, 20);
    expect(m.serving).toBe(-1);
    playSet(m, 20, 25);
    expect(m.deciding).toBe(true);
    expect(m.serving).toBe(1);
  });
});

describe('changing ends', () => {
  it('after every set but the last (FIVB 18.2.1; before a deciding set the rules toss for the side, and the game always changes: one of the two results)', () => {
    const m = match(3);
    expect(playSet(m, 25, 20).changeEnds).toBe(true);
    expect(playSet(m, 20, 25).changeEnds).toBe(true);
    expect(playSet(m, 15, 10).changeEnds).toBe(false);
  });

  it('not on an ordinary point', () => {
    const m = match(5);
    for (let i = 0; i < 20; i++) expect(m.point(i % 2 ? 1 : -1).changeEnds).toBe(false);
  });

  it('in the deciding set, once, when the first team gets to 8 (FIVB 18.2.2)', () => {
    const m = match(3);
    playSet(m, 25, 20);
    playSet(m, 20, 25);
    run(m, 1, 7);
    run(m, -1, 7);
    expect(m.point(-1).changeEnds).toBe(true);
    expect(m.point(1).changeEnds).toBe(false);
    expect(m.point(1).changeEnds).toBe(false);
  });
});
