import { describe, expect, it } from 'vitest';
import { Athlete } from '../src/game/athlete';
import type { Touch, TouchKind } from '../src/game/ballEntity';
import type { Outcome, OutcomeKind } from '../src/game/judge';
import { FAULTS, RallyRecord, SECOND_MAY_SHOW, type Fault, type RefereeCall } from '../src/game/refereeCall';

/**
 * What the referees call, and how, against the FIVB Official Volleyball Rules 2025-2028 (Diagram 11 is
 * the hand signals) and its Refereeing Guidelines 2025 (28.11: "ball touched" or "ball out").
 */

type Side = 1 | -1;
/** the referee's stand is on the +x side, as the hall is built */
const STAND: Side = 1;

/** a rally of these touches, in order (the side, then the touch), and how it ended */
function rally(
  touches: [Side, TouchKind][],
  end: { kind?: OutcomeKind; side: Side; x?: number; netTouch?: boolean },
  you?: number,
): RefereeCall {
  const record = new RallyRecord();
  let last!: Touch;
  touches.forEach(([side, kind], t) => {
    const athlete = new Athlete('OH', side);
    athlete.isUser = t === you;
    last = { athlete, kind, t, side };
    record.see(last);
  });
  const kind = end.kind ?? 'in';
  const winner = (kind === 'in' ? -end.side : -last.side) as Side;
  const o: Outcome = { kind, side: end.side, x: end.x ?? 0, z: 3 * end.side, winner, netTouch: end.netTouch ?? false };
  return record.call(o, STAND);
}
const ATTACK: [Side, TouchKind][] = [
  [-1, 'serve'],
  [1, 'pass'],
  [1, 'set'],
  [1, 'spike'],
];

describe('the call says what happened, as a volleyball player would', () => {
  it('off the block and out is BLOCK OUT, shown as "ball touched" and nothing else (guidelines 28.11)', () => {
    const c = rally([...ATTACK, [-1, 'block']], { kind: 'out', side: -1 });
    expect(c).toMatchObject({ words: 'BLOCK OUT', signal: 'touched', winner: 1, whistle: 'first' });
  });

  it('off the block and out on the hitter’s own side is "out", and the blocker is pointed at', () => {
    const c = rally([...ATTACK, [-1, 'block']], { kind: 'out', side: 1 });
    expect(c).toMatchObject({ words: 'BLOCK OUT', signal: 'out', winner: 1 });
    expect(c.player?.side).toBe(-1);
  });

  it('an attack that lands in is a KILL, yours YOUR KILL: the hand points at the floor of that court', () => {
    expect(rally(ATTACK, { side: -1 })).toMatchObject({ words: 'KILL', signal: 'in', side: -1 });
    expect(rally(ATTACK, { side: -1 }, 3).words).toBe('YOUR KILL');
  });

  it('an attack the defence shanks is a KILL too, not "ball down": dropped it is "in", out it is "touched"', () => {
    expect(rally([...ATTACK, [-1, 'dig']], { side: -1 })).toMatchObject({ words: 'KILL', signal: 'in' });
    expect(rally([...ATTACK, [-1, 'dig']], { kind: 'out', side: -1 })).toMatchObject({ words: 'KILL', signal: 'touched' });
    expect(rally([...ATTACK, [-1, 'block'], [-1, 'dig']], { side: -1 }).words).toBe('KILL');
  });

  it('an attack dug and set is in play: the error after it is the other team’s, not a kill', () => {
    const c = rally([...ATTACK, [-1, 'dig'], [-1, 'set']], { side: -1 });
    expect(c).toMatchObject({ words: 'DROPPED', signal: 'in', winner: 1 });
  });

  it('an attack past the line is OUT; into the net and down is INTO THE NET', () => {
    expect(rally(ATTACK, { kind: 'out', side: -1 })).toMatchObject({ words: 'OUT', signal: 'out', winner: -1 });
    expect(rally(ATTACK, { side: 1, netTouch: true })).toMatchObject({ words: 'INTO THE NET', signal: 'in', side: 1 });
  });

  it('a block that puts it down on the hitter’s floor is BLOCKED', () => {
    expect(rally([...ATTACK, [-1, 'block']], { side: 1 })).toMatchObject({ words: 'BLOCKED', signal: 'in', side: 1, winner: -1 });
  });

  it('a serve that lands, or that the passer cannot keep up, is an ACE', () => {
    expect(rally([[1, 'serve']], { side: -1 })).toMatchObject({ words: 'ACE', signal: 'in' });
    expect(
      rally(
        [
          [1, 'serve'],
          [-1, 'pass'],
        ],
        { kind: 'out', side: -1 },
      ),
    ).toMatchObject({ words: 'ACE', signal: 'touched' });
  });

  it('a serve out is SERVE OUT; one that does not get over the net is shown at the net (signal 19)', () => {
    expect(rally([[1, 'serve']], { kind: 'out', side: -1 })).toMatchObject({ words: 'SERVE OUT', signal: 'out' });
    expect(rally([[1, 'serve']], { side: 1, netTouch: true })).toMatchObject({ words: 'SERVE IN THE NET', signal: 'net', side: 1 });
    expect(rally([[1, 'serve']], { kind: 'under-net', side: -1, netTouch: true })).toMatchObject({
      words: 'SERVE IN THE NET',
      signal: 'net',
    });
  });

  it('a ball under the net points to the centre line; one played in their space is reaching over', () => {
    expect(rally(ATTACK, { kind: 'under-net', side: -1 })).toMatchObject({ signal: 'penetration', line: 'centre', whistle: 'first' });
    expect(rally(ATTACK, { kind: 'their-space', side: -1 })).toMatchObject({ signal: 'reach', whistle: 'first' });
  });
});

describe('who blows the whistle', () => {
  it('each referee calls the antenna on their own side of the court (23.3.2.3, 24.3.2)', () => {
    for (const kind of ['antenna', 'outside-antenna'] as const) {
      expect(rally(ATTACK, { kind, side: -1, x: 4.6 })).toMatchObject({ whistle: 'first', signal: 'out' });
      expect(rally(ATTACK, { kind, side: -1, x: -4.6 })).toMatchObject({ whistle: 'second', signal: 'out' });
    }
  });

  it('the server’s faults and the ball handling are the first referee’s, the receivers’ order the second’s', () => {
    const first: Fault[] = ['FOOT FAULT', '8 SECONDS', 'TOSS NOT HIT', 'LIFT', 'FOUR TOUCHES', 'SERVE FAULT', 'BLOCKED THE SERVE'];
    for (const f of first) expect(FAULTS[f].whistle, f).toBe('first');
    expect(FAULTS['OUT OF ROTATION'].whistle).toBe('second');
  });

  it('a back-row block and a back-row or libero attack are shown by both (22.2.3.3)', () => {
    for (const f of ['BACK-ROW BLOCK', 'BACK-ROW ATTACK', 'LIBERO ATTACK', "ATTACK OFF THE LIBERO'S SET"] as Fault[])
      expect(FAULTS[f].both, f).toBe(true);
  });

  it('every fault has its own signal of Diagram 11', () => {
    expect(Object.fromEntries(Object.entries(FAULTS).map(([f, c]) => [f, c.signal]))).toEqual({
      LIFT: 'catch',
      'FOUR TOUCHES': 'four',
      'SERVE FAULT': 'net',
      'BLOCKED THE SERVE': 'block',
      'OUT OF ROTATION': 'rotation',
      '8 SECONDS': 'delay',
      'TOSS NOT HIT': 'toss',
      'FOOT FAULT': 'penetration',
      'BACK-ROW BLOCK': 'block',
      'BACK-ROW ATTACK': 'attack',
      'LIBERO ATTACK': 'attack',
      "ATTACK OFF THE LIBERO'S SET": 'attack',
    });
  });

  it('the second referee never shows a signal that is the first’s alone (Diagram 11: F)', () => {
    for (const [f, c] of Object.entries(FAULTS)) if (c.whistle === 'second' || c.both) expect(SECOND_MAY_SHOW, f).toContain(c.signal);
  });
});
