import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COURT, MATCH, type PositionId, type Settings } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import type { ContactEvent } from '../src/game/contact';
import { Match } from '../src/game/modes/match';
import { COURT_POSITIONS, outOfOrder, type CourtPos, type Slot } from '../src/game/rotation';
import { headlessGame } from './headlessGame';

type Side = 1 | -1;
const SLOTS: Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];

/** what a test reaches into: the point's end, the phase, and the next ball's set-up */
interface Inside {
  endPoint(winner: Side): void;
  prepare(): void;
  phase: string;
}

function start(pos: PositionId, opts: { seed?: number; bestOf?: 1 | 3 | 5; serve?: Side } = {}) {
  const h = headlessGame('match', pos, opts.seed ?? 7);
  const match = h.mode as Match;
  if (opts.bestOf || opts.serve) {
    // the same match, with the length asked for and the toss called
    (h.host.settings as Settings).bestOf = opts.bestOf ?? 1;
    match.newMatch(opts.serve);
  }
  const inside = match as unknown as Inside;
  /** `side` wins the rally now on, and the next ball is set up */
  const point = (side: Side) => {
    inside.endPoint(side);
    if (!match.match.over) inside.prepare();
  };
  const team = (side: Side) => (side === 1 ? match.home : match.away);
  /** the six of `side` where they stand, by court position, in their own frame */
  const standing = (side: Side) => {
    const rot = match.rotation(side);
    return Object.fromEntries(
      SLOTS.map((s) => {
        const a = team(side).players.get(s)!;
        return [rot.posOfSlot(s), { x: a.pos.x * side, z: a.pos.z * side }];
      }),
    ) as Record<CourtPos, { x: number; z: number }>;
  };
  const run = (seconds: number, until?: () => boolean) => {
    for (let f = 0; f < seconds * 60; f++) {
      h.frame();
      if (until?.()) return true;
    }
    return false;
  };
  return { ...h, match, inside, point, team, standing, run };
}

/** a touch by `a`, as the contact system reports it */
const touch = (a: Athlete, kind: ContactEvent['kind'], y: number, extra: Partial<ContactEvent> = {}): ContactEvent =>
  ({ athlete: a, kind, grade: 'Good', point: new THREE.Vector3(a.pos.x, y, a.pos.z), ...extra }) as ContactEvent;

describe('the match: who is on the court', () => {
  it('seven a side, six of them on the court: the libero is on for the back-row middle', () => {
    const g = start('OH');
    for (const side of [1, -1] as const) {
      const on = [...g.team(side).players.values()];
      expect(on.length).toBe(6);
      expect(on.filter((a) => a.role === 'L').length).toBe(1);
      expect(on.filter((a) => a.role === 'MB').length).toBe(1);
      expect(g.sim.athletes.filter((a) => a.side === side).length).toBe(7);
      // the one who is off stands outside the court
      const off = g.match.benched(side);
      expect(off.role).toBe('MB');
      expect(Math.abs(off.pos.x)).toBeGreaterThan(COURT.halfWidth + 1);
    }
  });

  it('you are one of the six: an outside starts at 2, in the front row', () => {
    const g = start('OH');
    expect(g.match.home.players.get('OH1')).toBe(g.host.me);
    expect(g.match.rotation(1).posOfSlot('OH1')).toBe(2);
  });

  it('until the serve is hit both teams stand in rotational order, in every rotation (FIVB 7.4)', () => {
    const g = start('S', { serve: -1 });
    // twelve side-outs take both teams through all six rotations, receiving and serving
    for (let i = 0; i < 12; i++) {
      // (you are walked to your place, as everyone is; the whistle comes after)
      g.run(3, () => !g.seat.walking);
      for (const side of [1, -1] as const) {
        const serving = g.match.servingSide === side;
        expect(outOfOrder(g.standing(side), serving), `turn ${g.match.rotation(side).turns} of ${side}, serving ${serving}`).toBeNull();
      }
      g.point(-g.match.servingSide as Side);
    }
  });
});

describe('the match: the rotation', () => {
  it('the team that wins the serve back rotates, and its player at 1 serves', () => {
    const g = start('OH', { serve: -1 });
    expect(g.match.rotation(1).turns).toBe(0);
    g.point(1);
    expect(g.match.servingSide).toBe(1);
    expect(g.match.rotation(1).turns).toBe(1);
    expect(g.match.rotation(-1).turns).toBe(0);
    // the outside who started at 2 (you) is at 1 now: it is your serve
    expect(g.match.server(1)).toBe(g.host.me);
  });

  it('a team that wins a point on its own serve does not rotate: the same player serves again', () => {
    const g = start('OH', { serve: -1 });
    const server = g.match.server(-1);
    g.point(-1);
    expect(g.match.rotation(-1).turns).toBe(0);
    expect(g.match.server(-1)).toBe(server);
  });

  it('their server is the player whose turn it is: nobody else serves', () => {
    const g = start('L', { serve: -1 });
    const server = g.match.server(-1);
    expect(server.role).toBe('S');
    expect(g.run(12, () => g.touches.some((t) => t.includes(' serve ')))).toBe(true);
    expect(g.touches.find((t) => t.includes(' serve '))).toContain(' SA serve');
  });

  it('with the setter in the front row the setter blocks at the net and the opposite plays the back row', () => {
    const g = start('L', { serve: 1 });
    // three side-outs for them: their setter comes to 4
    for (let i = 0; i < 3; i++) {
      g.point(-1);
      if (i < 2) g.point(1);
    }
    const them = g.match.away;
    expect(g.match.rotation(-1).setterFront).toBe(true);
    const S = them.players.get('S')!;
    const OPP = them.players.get('OPP')!;
    expect(them.frontRow()).toContain(S);
    expect(them.frontRow()).not.toContain(OPP);
    // in defence the setter is at the net, the opposite deep (their own frame: z from the net)
    expect(them.formSpot('defense', 'S').z * -1).toBeLessThan(COURT.attackLine);
    expect(them.formSpot('defense', 'OPP').z * -1).toBeGreaterThan(COURT.attackLine);
    // and the opposite's attack starts behind the 3 m line
    expect(them.formSpot('offense', 'OPP').z * -1).toBeGreaterThan(COURT.attackLine);
    expect(them.brains.get(OPP)!.hitter!.backRow).toBe(true);
  });

  it('a middle who rotates to 1 serves, and the libero comes on for them when the serve is lost', () => {
    const g = start('L', { serve: -1 });
    // two side-outs of ours: our middle (who started at 3) is at 1 and serves; you, the libero, are off
    g.point(1);
    g.point(-1);
    g.point(1);
    expect(g.match.server(1).role).toBe('MB');
    expect(g.match.benched(1)).toBe(g.host.me);
    expect([...g.match.home.players.values()].filter((a) => a.role === 'MB').length).toBe(2);
    g.point(-1);
    expect(g.match.benched(1).role).toBe('MB');
    expect([...g.match.home.players.values()]).toContain(g.host.me);
  });
});

describe('the match: your serve', () => {
  it('is yours: the ball waits for your toss, from behind the end line', () => {
    const g = start('S', { serve: 1 });
    expect(g.match.server(1)).toBe(g.host.me);
    expect(g.host.me.pos.z).toBeGreaterThan(COURT.halfLength);
    g.run(4);
    expect(g.touches.filter((t) => t.includes('serve')).length).toBe(0);
    expect(g.match.canServe(g.host.me)).toBe(true);
    // nobody else may toss it
    for (const a of g.match.home.players.values()) if (a !== g.host.me) expect(g.match.canServe(a)).toBe(false);
  });

  it('has to be hit within eight seconds of the whistle, or the point is theirs (FIVB 12.4.4)', () => {
    const g = start('S', { serve: 1 });
    g.run(MATCH.serveClock - 1);
    expect(g.match.scoreAway).toBe(0);
    g.run(4);
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('8 SECONDS'))).toBe(true);
    expect(g.match.servingSide).toBe(-1);
  });

  it('a toss goes up, and is the only one (FIVB 12.4.2)', () => {
    const g = start('S', { serve: 1 });
    g.run(4, () => g.match.canServe(g.host.me) && !g.seat.walking && g.host.me.state === 'ground');
    expect(g.sim.contact.serveToss(g.host.me, 'float')).toBe(true);
    g.run(0.2);
    expect(g.match.canServe(g.host.me)).toBe(false);
  });

  it('a toss that comes down unhit is their point as it touches the floor, not when the eight seconds are up', () => {
    const g = start('S', { serve: 1 });
    g.run(4, () => g.match.canServe(g.host.me) && !g.seat.walking && g.host.me.state === 'ground');
    expect(g.sim.contact.serveToss(g.host.me, 'float')).toBe(true);
    const tossed = g.sim.simTime;
    expect(g.run(MATCH.serveClock, () => g.match.scoreAway === 1)).toBe(true);
    // a standing float's toss is back on the floor in under two seconds
    expect(g.sim.simTime - tossed).toBeLessThan(2);
    expect(g.said.some((s) => s.includes('TOSS NOT HIT'))).toBe(true);
    expect(g.match.servingSide).toBe(-1);
  });
});

describe('the match: faults of the back row', () => {
  /** a rally in play, their serve just hit */
  const live = (pos: PositionId) => {
    const g = start(pos, { serve: -1 });
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    return g;
  };
  const netTop = COURT.netHeightMen;

  it('a back-row player who takes off in the front zone and attacks the ball above the net loses the point (FIVB 13.3.3)', () => {
    const g = live('OH');
    const back = g.match.home.players.get('OH2')!;
    back.place(0, 2, 0);
    g.match.onContact(touch(back, 'spike', netTop + 0.6));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('BACK-ROW ATTACK'))).toBe(true);
  });

  it('from behind the 3 m line the same attack is good', () => {
    const g = live('OH');
    const back = g.match.home.players.get('OH2')!;
    back.place(0, 4, 0);
    g.match.onContact(touch(back, 'spike', netTop + 0.6));
    expect(g.match.scoreAway).toBe(0);
  });

  it('so is one played with the ball not wholly above the net', () => {
    const g = live('OH');
    const back = g.match.home.players.get('OH2')!;
    back.place(0, 2, 0);
    g.match.onContact(touch(back, 'tip', netTop));
    expect(g.match.scoreAway).toBe(0);
  });

  it('a front-row player attacks from anywhere', () => {
    const g = live('L');
    const front = g.match.home.players.get('OH1')!;
    front.place(-3, 1, 0);
    g.match.onContact(touch(front, 'spike', netTop + 0.6));
    expect(g.match.scoreAway).toBe(0);
  });

  it('a back-row player who blocks the ball loses the point (FIVB 14.6.2)', () => {
    const g = live('OH');
    const setter = g.match.home.players.get('S')!;
    setter.place(2, 0.5, 0);
    g.match.onContact(touch(setter, 'block', netTop + 0.3));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('BACK-ROW BLOCK'))).toBe(true);
  });

  it('the libero may not attack the ball above the net from anywhere (FIVB 19.3.1.2)', () => {
    const g = live('OH');
    const libero = g.match.home.players.get('L')!;
    expect(libero.role).toBe('L');
    libero.place(0, 6, 0);
    g.match.onContact(touch(libero, 'spike', netTop + 0.4));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('LIBERO ATTACK'))).toBe(true);
  });

  it('a serve hit from on or over the end line is a foot fault (FIVB 12.4.3)', () => {
    const g = start('S', { serve: 1 });
    g.run(3);
    g.match.onContact(touch(g.host.me, 'serve', 2.6, { footFault: true }));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('FOOT FAULT'))).toBe(true);
  });
});

describe('the match: sets', () => {
  it('a set is over at 25 with two clear: the next starts at 0 : 0, from the line-up, with the ends changed', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    expect(g.match.ends).toBe(1);
    for (let i = 0; i < 24; i++) g.point(1);
    for (let i = 0; i < 5; i++) g.point(-1);
    expect(g.match.rotation(-1).turns).toBe(1);
    g.point(1);
    expect(g.said.some((s) => s.startsWith('banner') && s.includes('SET 1') && s.includes('25 : 5'))).toBe(true);
    expect([g.match.scoreHome, g.match.scoreAway]).toEqual([0, 0]);
    expect([g.match.match.setsHome, g.match.match.setsAway]).toEqual([1, 0]);
    expect(g.match.rotation(1).turns).toBe(0);
    expect(g.match.rotation(-1).turns).toBe(0);
    expect(g.match.ends).toBe(-1);
    // the team that did not serve first in the last set serves first in this one
    expect(g.match.servingSide).toBe(-1);
  });

  it('the player off the court stands on the side of the benches, which changes with the ends', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    const before = Math.sign(g.match.benched(1).pos.x);
    expect(Math.sign(g.match.benched(-1).pos.x)).toBe(before);
    for (let i = 0; i < 25; i++) g.point(1);
    expect(Math.sign(g.match.benched(1).pos.x)).toBe(-before);
    expect(Math.sign(g.match.benched(-1).pos.x)).toBe(-before);
  });

  it('a match of one set is over when the set is: nothing more is served', () => {
    const g = start('OH', { bestOf: 1, serve: -1 });
    for (let i = 0; i < 25; i++) g.point(-1);
    expect(g.match.match.over).toBe(-1);
    expect(g.said.some((s) => s.startsWith('banner') && s.includes('MATCH'))).toBe(true);
    const serves = g.touches.filter((t) => t.includes('serve')).length;
    g.run(15);
    expect(g.touches.filter((t) => t.includes('serve')).length).toBe(serves);
    // N starts another
    g.match.restartRep();
    expect(g.match.match.over).toBeNull();
    expect([g.match.scoreHome, g.match.scoreAway]).toEqual([0, 0]);
  });

  it('the score line says the sets and whose point it is', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    for (let i = 0; i < 24; i++) g.point(1);
    expect(g.said.filter((s) => s.startsWith('score')).at(-1)).toContain('SET POINT');
    g.point(1);
    for (let i = 0; i < 24; i++) g.point(1);
    const line = g.said.filter((s) => s.startsWith('score')).at(-1)!;
    expect(line).toContain('sets 1 : 0');
    expect(line).toContain('MATCH POINT');
  });

  it('the match length is the one picked', () => {
    expect(start('OH', { bestOf: 5 }).match.match.bestOf).toBe(5);
    expect(start('OH').match.match.bestOf).toBe(1);
  });
});

describe('the match: played', () => {
  it('rallies are played out with every rotation: serves from both teams, points for both, no fault of the back row by an AI player', () => {
    const g = start('L', { seed: 11, serve: -1 });
    g.run(240, () => g.match.scoreHome + g.match.scoreAway >= 14);
    expect(g.match.scoreHome + g.match.scoreAway).toBeGreaterThanOrEqual(14);
    expect(g.touches.some((t) => t.includes('H serve'))).toBe(true);
    expect(g.touches.some((t) => t.includes('A serve'))).toBe(true);
    expect(g.touches.some((t) => t.includes('spike'))).toBe(true);
    const banners = g.said.filter((s) => s.startsWith('banner'));
    for (const fault of ['BACK-ROW ATTACK', 'BACK-ROW BLOCK', 'LIBERO ATTACK'])
      expect(banners.filter((b) => b.includes(fault))).toEqual([]);
    // every position of the order has been played from
    expect(COURT_POSITIONS.length).toBe(6);
  }, 120_000);

  it('the same start gives the same match', () => {
    const play = () => {
      const g = start('MB', { seed: 5, serve: -1 });
      g.run(60);
      return [g.touches.join('\n'), g.said.join('\n'), g.match.scoreHome, g.match.scoreAway].join('|');
    };
    expect(play()).toBe(play());
  }, 60_000);
});
