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
  touches: [Side, TouchKind, boolean?][],
  end: { kind?: OutcomeKind; side: Side; x?: number; netTouch?: boolean },
  you?: number,
): RefereeCall {
  const record = new RallyRecord();
  let last!: Touch;
  touches.forEach(([side, kind, recycle], t) => {
    const athlete = new Athlete('OH', side);
    athlete.isUser = t === you;
    last = { athlete, kind, t, side, recycle };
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

/** how the rally got to its last touch, by our side: whoever touched it last, they are "own" */
const BEFORE: Record<Exclude<TouchKind, 'feed'>, [Side, TouchKind][]> = {
  serve: [[1, 'serve']],
  pass: [
    [-1, 'serve'],
    [1, 'pass'],
  ],
  dig: [
    [-1, 'spike'],
    [1, 'dig'],
  ],
  set: [
    [-1, 'serve'],
    [1, 'pass'],
    [1, 'set'],
  ],
  free: [
    [-1, 'serve'],
    [1, 'pass'],
    [1, 'set'],
    [1, 'free'],
  ],
  spike: ATTACK,
  tip: [
    [-1, 'serve'],
    [1, 'pass'],
    [1, 'tip'],
  ],
  block: [
    [-1, 'spike'],
    [1, 'block'],
  ],
};
type Ended = 'in, own side' | 'in, over the net' | 'out, own side' | 'out, over the net';

/**
 * The sign for every last touch and every place it can come down, off the net's top or clear of it, as the
 * rules and the guidelines have it. "+ who": the player is pointed at after it.
 */
const SIGN: Record<keyof typeof BEFORE, Record<Ended, [clear: string, offTheNet: string]>> = {
  // 12.6.2.1: a serve that does not get over is shown at the net; 8.4.1
  serve: {
    'in, own side': ['net', 'net'],
    'in, over the net': ['in', 'in'],
    'out, own side': ['out', 'net'],
    'out, over the net': ['out', 'out'],
  },
  // 28.11.3: out on its own side after the team's first, second or third hit is "ball touched"
  ...(Object.fromEntries(
    (['pass', 'dig', 'set', 'free'] as const).map((k) => [
      k,
      {
        'in, own side': ['in', 'in'],
        'in, over the net': ['in', 'in'],
        'out, own side': ['touched', 'touched'],
        'out, over the net': ['out', 'out'],
      },
    ]),
  ) as Record<'pass' | 'dig' | 'set' | 'free', Record<Ended, [string, string]>>),
  // 28.11.4: an attack off the net's top and out on the hitter's side is "out", and the hitter is pointed at
  ...(Object.fromEntries(
    (['spike', 'tip'] as const).map((k) => [
      k,
      {
        'in, own side': ['in', 'in'],
        'in, over the net': ['in', 'in'],
        'out, own side': ['touched', 'out + who'],
        'out, over the net': ['out', 'out'],
      },
    ]),
  ) as Record<'spike' | 'tip', Record<Ended, [string, string]>>),
  // 28.11.1, 28.11.2, 28.11.4: off the block and out is "touched" on the block's side, "out" and the blocker on the hitter's
  block: {
    'in, own side': ['in', 'in'],
    'in, over the net': ['in', 'in'],
    'out, own side': ['touched', 'touched'],
    'out, over the net': ['out + who', 'out + who'],
  },
};

describe('every way a ball can come down', () => {
  const ENDS: Ended[] = ['in, own side', 'in, over the net', 'out, own side', 'out, over the net'];
  for (const kind of Object.keys(SIGN) as (keyof typeof BEFORE)[]) {
    it(`after a ${kind}`, () => {
      const got = Object.fromEntries(
        ENDS.map((e) => [
          e,
          [false, true].map((netTouch) => {
            const c = rally(BEFORE[kind], { kind: e.startsWith('in') ? 'in' : 'out', side: e.endsWith('own side') ? 1 : -1, netTouch });
            expect(c.whistle, `${e}: the lines are the first referee's`).toBe('first');
            // the point goes to the team on whose floor it did not land in, or that did not send it out
            expect(c.winner, e).toBe(e === 'in, over the net' ? 1 : -1);
            if (c.player) expect(c.player.side, `${e}: the one who touched it`).toBe(1);
            return c.signal + (c.player ? ' + who' : '');
          }),
        ]),
      );
      expect(got).toEqual(SIGN[kind]);
    });
  }

  it('the words and the sign never say two things: BLOCK OUT is only ever off a block', () => {
    for (const kind of Object.keys(BEFORE) as (keyof typeof BEFORE)[])
      for (const side of [1, -1] as const)
        for (const end of ['in', 'out'] as const)
          for (const netTouch of [false, true]) {
            const c = rally(BEFORE[kind], { kind: end, side, netTouch });
            expect(c.words === 'BLOCK OUT', `${kind} ${end} ${side}`).toBe(kind === 'block' && end === 'out');
            if (c.signal === 'in') expect(c.words).not.toMatch(/OUT/);
            if (c.words.includes('OUT')) expect(['out', 'touched', 'net']).toContain(c.signal);
          }
  });
});

describe('the calls a player asks about', () => {
  it('your set that nobody hits and that comes down out is no block out: it is out off your own set, and "ball touched" (28.11.3)', () => {
    const c = rally(BEFORE.set, { kind: 'out', side: 1 }, 2);
    expect(c).toMatchObject({ words: 'OUT OFF THE SET', signal: 'touched', winner: -1, side: 1 });
    // inside the lines it is just dropped; over the net and out, nobody there touched it: "out"
    expect(rally(BEFORE.set, { side: 1 })).toMatchObject({ words: 'DROPPED', signal: 'in', winner: -1 });
    expect(rally(BEFORE.set, { kind: 'out', side: -1 })).toMatchObject({ words: 'OUT', signal: 'out', winner: -1 });
  });

  it('a spike hit straight out on your own side, clear of the net, is out off the hit', () => {
    expect(rally(ATTACK, { kind: 'out', side: 1 })).toMatchObject({ words: 'OUT OFF THE HIT', signal: 'touched' });
    expect(rally(ATTACK, { kind: 'out', side: 1, netTouch: true })).toMatchObject({ words: 'INTO THE NET', signal: 'out' });
  });

  it('a serve that drops short is a serve fault at the net, not a dropped ball (12.6.2.1)', () => {
    expect(rally([[1, 'serve']], { side: 1 })).toMatchObject({ words: 'SERVE SHORT', signal: 'net', winner: -1, side: 1 });
    expect(rally([[1, 'serve']], { kind: 'out', side: 1, netTouch: true })).toMatchObject({ words: 'SERVE IN THE NET', signal: 'net' });
  });

  it('a stuff the cover cannot keep up is still BLOCKED; one that came back soft was theirs to play', () => {
    const cover = (recycle: boolean): [Side, TouchKind, boolean?][] => [...ATTACK, [-1, 'block', recycle], [1, 'dig']];
    expect(rally(cover(false), { side: 1 })).toMatchObject({ words: 'BLOCKED', signal: 'in', winner: -1 });
    expect(rally(cover(false), { kind: 'out', side: 1 })).toMatchObject({ words: 'BLOCKED', signal: 'touched' });
    expect(rally(cover(true), { side: 1 })).toMatchObject({ words: 'DROPPED', signal: 'in' });
    expect(rally([...cover(false), [1, 'set']], { side: 1 }).words).toBe('DROPPED');
    // (and with no touch after it, soft or not, the block put it down)
    expect(rally([...ATTACK, [-1, 'block', true]], { side: 1 }).words).toBe('BLOCKED');
  });

  it('a ball played in the other team’s space is pointed at the player who did it', () => {
    expect(rally(ATTACK, { kind: 'their-space', side: -1 }).player?.side).toBe(1);
  });
});

describe('a joust: two opponents on the ball over the net (9.1.2.2)', () => {
  /** a joust that falls on `to`'s side (the last touch is the other team's, as the play has it), and then what happened */
  const joust = (to: Side, kind: OutcomeKind, before: [Side, TouchKind][], after: [Side, TouchKind][] = [], strong = true) => {
    const record = new RallyRecord();
    const by = new Athlete('OH', -to as Side);
    const touch = (side: Side, k: TouchKind, t: number): Touch => ({ athlete: new Athlete('OH', side), kind: k, t, side });
    before.forEach(([side, k], t) => record.see(touch(side, k, t)));
    record.see({ athlete: by, kind: 'block', t: 50, side: by.side as Side, joust: true, recycle: !strong });
    after.forEach(([side, k], t) => record.see(touch(side, k, 60 + t)));
    const last = after.at(-1)?.[0] ?? by.side;
    const winner = (kind === 'in' ? -to : -last) as Side;
    return { by, call: record.call({ kind, side: to, x: 0, z: 3 * to, winner, netTouch: false }, STAND) };
  };
  const OVERPASS: [Side, TouchKind][] = [
    [-1, 'serve'],
    [1, 'pass'],
  ];

  it('down in a court it is a JOUST, and a ball in: for the other team, soft or hard', () => {
    for (const to of [1, -1] as const)
      for (const strong of [true, false])
        expect(joust(to, 'in', OVERPASS, [], strong).call).toMatchObject({ words: 'JOUST', signal: 'in', side: to, winner: -to });
  });

  it('out it is the fault of the team across from where it lands: "out", that player pointed at, and no block out', () => {
    for (const to of [1, -1] as const) {
      const { by, call } = joust(to, 'out', OVERPASS);
      expect(call).toMatchObject({ words: 'OUT OFF THE JOUST', signal: 'out', winner: to });
      expect(call.player).toBe(by);
    }
  });

  it('is no ace and no kill of what came over before it', () => {
    expect(joust(1, 'in', OVERPASS).call.words).toBe('JOUST');
    expect(joust(-1, 'out', [...ATTACK, [-1, 'dig']]).call.words).toBe('OUT OFF THE JOUST');
  });

  it('one that a hit cannot keep up is still the joust’s; one that came down soft was theirs to play', () => {
    expect(joust(1, 'in', OVERPASS, [[1, 'dig']]).call).toMatchObject({ words: 'JOUST', winner: -1 });
    expect(joust(1, 'in', OVERPASS, [[1, 'dig']], false).call).toMatchObject({ words: 'DROPPED', winner: -1 });
  });
});

describe('nobody hits the ball twice in a row (9.1.1)', () => {
  const me = new Athlete('S', 1);
  const mate = new Athlete('OH', 1);
  const them = new Athlete('MB', -1);
  const twice = (...touches: [Athlete, TouchKind][]) => {
    const r = new RallyRecord();
    touches.forEach(([athlete, kind], t) => r.see({ athlete, kind, t, side: athlete.side }));
    return r.twice;
  };

  it('a pass you then hit yourself is a double contact', () => {
    expect(twice([them, 'serve'], [me, 'pass'], [me, 'spike'])).toBe(me);
    expect(twice([them, 'serve'], [me, 'pass'], [me, 'set'])).toBe(me);
  });

  it('not with a team-mate’s touch between, or theirs', () => {
    expect(twice([them, 'serve'], [me, 'pass'], [mate, 'set'], [me, 'spike'])).toBeNull();
    expect(twice([me, 'spike'], [them, 'block'], [me, 'dig'])).toBeNull();
  });

  it('not after your own block: that is none of the three hits, and you may play it next (14.4.2)', () => {
    expect(twice([them, 'spike'], [me, 'block'], [me, 'set'])).toBeNull();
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
    const first: Fault[] = [
      'FOOT FAULT',
      '8 SECONDS',
      'TOSS NOT HIT',
      'LIFT',
      'FOUR TOUCHES',
      'DOUBLE CONTACT',
      'SERVE FAULT',
      'BLOCKED THE SERVE',
    ];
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
      'DOUBLE CONTACT': 'double',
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
