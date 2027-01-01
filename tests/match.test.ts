import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AI, CONTACT, COURT, MATCH, PLAYER, SERVE, SIM, type LevelId, type PositionId, type Settings } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { planFor } from '../src/game/approachAssist';
import type { CallSheetView } from '../src/game/callRuns';
import type { ContactEvent } from '../src/game/contact';
import { Match } from '../src/game/modes/match';
import { attackHeight, COVER_PLAY, D_PLAY, D_PLAYS, LANES, SETTER_PLAYS, SETTER_SPOT } from '../src/game/plays';
import { outOfOrder, type CourtPos, type Slot } from '../src/game/rotation';
import type { SetPick } from '../src/game/setterCalls';
import type { SetterRead } from '../src/ai/team';
import { solveApex } from '../src/physics/solve';
import { headlessGame } from './headlessGame';

type Side = 1 | -1;
const SLOTS: Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];

/** what a test reaches into: the point's end, the phase, and the next ball's set-up */
interface Inside {
  endPoint(winner: Side): void;
  prepare(): void;
  phase: string;
  /** seconds into the phase */
  t: number;
}

/**
 * `free`: the 2026 trial rule, the receivers may leave their order as the server tosses
 * (`MATCH.freeAtToss`); false: the rule of the book, not before the serve is hit.
 */
function start(pos: PositionId, opts: { seed?: number; bestOf?: 1 | 3 | 5; serve?: Side; free?: boolean } = {}) {
  const h = headlessGame('match', pos, opts.seed ?? 7);
  const match = h.mode as Match;
  if (opts.free !== undefined) match.freeAtToss = opts.free;
  if (opts.bestOf || opts.serve || opts.free !== undefined) {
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
  const run = (seconds: number, until?: () => boolean, afterStep?: () => void) => {
    for (let f = 0; f < seconds * 60; f++) {
      h.frame(undefined, afterStep);
      if (until?.()) return true;
    }
    return false;
  };
  return { ...h, match, inside, point, team, standing, run };
}

/** a touch by `a`, as the contact system reports it */
const touch = (a: Athlete, kind: ContactEvent['kind'], y: number, extra: Partial<ContactEvent> = {}): ContactEvent =>
  ({ athlete: a, kind, grade: 'Good', point: new THREE.Vector3(a.pos.x, y, a.pos.z), ...extra }) as ContactEvent;

/** a swing by `a` that finds no ball at height `y`, reported as the contact system reports it: to the simulation, which tells the match of a miss, not a touch */
const whiff = (g: { sim: unknown }, a: Athlete, y: number): void =>
  (g.sim as { touched(ev: ContactEvent): void }).touched(touch(a, 'spike', y, { grade: 'Miss', speed: 0 }));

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

  it('for the whistle the receiving team stands in rotational order, in every rotation (FIVB 7.4)', () => {
    const g = start('S', { serve: -1 });
    // twelve side-outs take both teams through all six rotations, receiving and serving
    for (let i = 0; i < 12; i++) {
      // (everyone walks to their place, you too: they are on it for the whistle)
      expect(g.run(6, () => g.inside.phase === 'serve')).toBe(true);
      const side = -g.match.servingSide as Side;
      expect(outOfOrder(g.standing(side)), `turn ${g.match.rotation(side).turns} of ${side}`).toBeNull();
      g.point(side);
    }
  });

  it('the serving team stands where it defends from, not in its order (FIVB 7.4 as changed for 2025-2028: it is free to stand anywhere on its court)', () => {
    const g = start('L', { serve: -1 });
    let free = 0;
    for (let i = 0; i < 12; i++) {
      expect(g.run(6, () => g.inside.phase === 'serve')).toBe(true);
      const side = g.match.servingSide;
      const team = g.team(side);
      const server = g.match.server(side);
      // the server behind the end line; the other five on their own places in defence: the middle in
      // the middle of the net with a blocker either side, the back row deep behind them
      expect(Math.abs(server.pos.z)).toBeGreaterThan(COURT.halfLength);
      for (const [slot, a] of team.players) {
        if (a === server || a.isUser) continue;
        const base = team.formSpot('defense', slot);
        // (each is a step off the book spot, their own habit: `AI.sit`)
        expect(Math.hypot(a.pos.x - base.x, a.pos.z - base.z), `${slot} of ${side}, turn ${g.match.rotation(side).turns}`).toBeLessThan(1);
      }
      const front = team.frontRow().filter((a) => a !== server);
      for (const a of front) expect(Math.abs(a.pos.z)).toBeLessThan(COURT.attackLine);
      if (outOfOrder(g.standing(side))) free++;
      g.point(-side as Side);
    }
    // (in most rotations that is not the order: before 2025 they stood in it and switched after the hit)
    expect(free).toBeGreaterThan(6);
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

  it('the eight seconds are for the hit: a toss still in the air when they are up does not save the serve', () => {
    const g = start('S', { serve: 1 });
    g.run(12, () => g.inside.phase === 'serve' && g.inside.t > MATCH.serveClock - 0.4);
    expect(g.match.scoreAway).toBe(0);
    expect(g.sim.contact.serveToss(g.host.me, 'float')).toBe(true);
    // the toss is up for more than a second: the whistle's eight are up before it is down
    g.run(0.6);
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('8 SECONDS'))).toBe(true);
  });

  it('the number keys pick your serve from the moment the point before ends, while the banner still shows: they call no route', () => {
    for (const pos of ['OH', 'S'] as const) {
      // an outside wins the serve back and rotates to 1; a setter starts there, and wins a point on their own serve
      const g = start(pos, { serve: pos === 'OH' ? -1 : 1 });
      g.inside.endPoint(1);
      expect(g.match.server(1)).toBe(g.host.me);
      expect(g.inside.phase).toBe('dead');
      g.seat.intent.keys.push('Digit3');
      g.frame();
      expect(g.said.filter((s) => s.includes('Calling'))).toEqual([]);
      expect(g.said.filter((s) => s.startsWith('message Serve'))).toEqual([`message Serve 3: ${SERVE.jump.name} ${MATCH.say.serve}`]);
      expect(g.host.serveKind).toBe('jump');
      // it is the serve you are given: you are walked to where a jump serve starts, and the line under the score says the keys
      expect(g.match.hint()).toContain(SERVE.jump.name);
      expect(g.run(10, () => g.inside.phase === 'serve' && !g.seat.walking)).toBe(true);
      // (the walk stops within a step of the spot)
      expect(Math.abs(g.host.me.pos.z - (COURT.halfLength + SERVE.jump.back))).toBeLessThan(0.2);
      // (they are the serve's until the ball is tossed)
      expect(g.match.userServing()).toBe(true);
    }
  });

  it('you are told the serve is yours, from the end of the point before it until your toss: at the top of the screen, on the score line and with your place', () => {
    const g = start('OH', { serve: -1 });
    const scoreLine = () => g.said.filter((s) => s.startsWith('score')).at(-1)!;
    // their serve, and they win the point: nothing says the serve is yours
    g.point(-1);
    expect(scoreLine()).toContain('their serve');
    expect(g.said.filter((s) => s.startsWith('topCall YOUR SERVE'))).toEqual([]);
    // we win the serve back: you rotate to 1
    g.inside.endPoint(1);
    g.frame();
    expect(g.match.server(1)).toBe(g.host.me);
    expect(g.said.filter((s) => s.startsWith('topCall')).at(-1)).toBe('topCall YOUR SERVE');
    expect(scoreLine()).toContain('YOU SERVE');
    // (the route you would run is not what the line is about now)
    expect(scoreLine()).not.toContain('call ');
    // the ball is set up: your place is said, and that you serve from it
    expect(g.run(10, () => g.inside.phase === 'serve' && !g.seat.walking && g.host.me.state === 'ground')).toBe(true);
    expect(g.said.filter((s) => s.startsWith('message Rotate'))).toEqual([
      `message Rotate · you are at 1, right back · you serve ${MATCH.say.place}`,
    ]);
    expect(g.said.filter((s) => s.startsWith('topCall')).at(-1)).toBe('topCall YOUR SERVE');
    // tossed: it is a rally now, and the line is the team's again, with your route
    expect(g.sim.contact.serveToss(g.host.me, 'float')).toBe(true);
    g.run(0.2);
    expect(g.said.filter((s) => s.startsWith('topCall')).at(-1)).toBe('topCall off');
    expect(scoreLine()).toContain('your serve');
    expect(scoreLine()).toContain('call ');
  });

  it('while the next serve is yours nothing on the screen is about a route, and the title says the place you serve from as the point ends', () => {
    const g = start('OH', { serve: -1 });
    expect(g.match.routes()).not.toBeNull();
    g.inside.endPoint(1);
    g.frame();
    expect(g.match.server(1)).toBe(g.host.me);
    // (the strip of routes names the number keys: they pick the serve now)
    expect(g.match.routes()).toBeNull();
    expect(g.said.filter((s) => s.startsWith('title')).at(-1)).toContain('at 1, right back');
    // tossed: your routes are back, the pipe's
    expect(g.run(10, () => g.inside.phase === 'serve' && !g.seat.walking && g.host.me.state === 'ground')).toBe(true);
    expect(g.match.routes()).toBeNull();
    expect(g.sim.contact.serveToss(g.host.me, 'float')).toBe(true);
    g.run(0.2);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.PIPE);
  });

  it('a team-mate’s serve is not called yours', () => {
    const g = start('OH', { serve: 1 });
    expect(g.match.server(1)).not.toBe(g.host.me);
    g.run(3);
    expect(g.said.filter((s) => s.startsWith('topCall YOUR SERVE'))).toEqual([]);
    expect(g.said.filter((s) => s.startsWith('score')).at(-1)).toContain('your serve');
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

  it('a swing that finds no ball is no attack: nothing is called on it', () => {
    const g = live('OH');
    const back = g.match.home.players.get('OH2')!;
    back.place(0, 2, 0);
    whiff(g, back, netTop + 0.6);
    const libero = g.match.home.players.get('L')!;
    whiff(g, libero, netTop + 0.4);
    expect(g.match.scoreAway).toBe(0);
    expect(g.inside.phase).toBe('live');
  });

  it("an attack above the net off the libero's hand set from the front zone loses the point, also after a swing that missed it (FIVB 19.3.1.4)", () => {
    const g = live('OH');
    const libero = g.match.home.players.get('L')!;
    const front = g.match.home.players.get('MB')!;
    libero.place(0, 2, 0);
    g.match.onContact(touch(libero, 'set', 2.2));
    front.place(1, 1, 0);
    whiff(g, front, netTop + 0.6);
    expect(g.match.scoreAway).toBe(0);
    g.match.onContact(touch(front, 'spike', netTop + 0.6));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes("LIBERO'S SET"))).toBe(true);
  });

  it("the libero's hand set from behind the 3 m line may be attacked", () => {
    const g = live('OH');
    const libero = g.match.home.players.get('L')!;
    const front = g.match.home.players.get('MB')!;
    libero.place(0, 4, 0);
    g.match.onContact(touch(libero, 'set', 2.2));
    front.place(1, 1, 0);
    g.match.onContact(touch(front, 'spike', netTop + 0.6));
    expect(g.match.scoreAway).toBe(0);
  });

  it('a serve hit from on or over the end line is a foot fault (FIVB 12.4.3)', () => {
    const g = start('S', { serve: 1 });
    g.run(3);
    g.match.onContact(touch(g.host.me, 'serve', 2.6, { footFault: true }));
    expect(g.match.scoreAway).toBe(1);
    expect(g.said.some((s) => s.includes('FOOT FAULT'))).toBe(true);
  });
});

describe('the match: the eyes of a player who goes off', () => {
  it('a player who goes off watches the ball from the side, you too: the eyes are not left on the point over the net they were on', () => {
    const g = start('MB', { serve: -1 });
    // two side-outs of ours: you are at 1, serving
    g.point(1);
    g.point(-1);
    g.point(1);
    expect(g.match.server(1)).toBe(g.host.me);
    // on our own serve every eye of ours is ahead, over the net (`TeamAI.gazeAt`), as the rally ends
    for (const a of g.sim.athletes) a.gaze = { x: a.pos.x, y: 1.6, z: -6 * a.side };
    // they win it: you go off for our libero, and their libero goes off for the middle who serves
    g.point(-1);
    expect(g.match.benched(1)).toBe(g.host.me);
    expect(g.match.benched(-1).role).toBe('L');
    g.run(0.5);
    for (const side of [1, -1] as const) expect(g.match.benched(side).gaze, `the one of ${side} who is off`).toBeNull();
  });
});

describe('the match: what the hint line tells a back-row player', () => {
  it('a back-row setter at the net is not told to block', () => {
    const g = start('S', { serve: -1 });
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    g.host.me.place(2, 0.8, 0);
    expect(g.match.hint()).not.toMatch(/block/i);
    // in the front row they are (three side-outs of ours bring the setter to 4)
    for (let i = 0; i < 3; i++) {
      g.point(1);
      if (i < 2) g.point(-1);
    }
    expect(g.match.rotation(1).setterFront).toBe(true);
    g.host.me.place(2, 0.8, 0);
    expect(g.match.hint()).toMatch(/block/i);
  });

  it('a middle who has served and plays the back row is not told to run the quick', () => {
    const g = start('MB', { serve: -1 });
    // two side-outs of ours: you are at 1, serving; with their serve next you would be off, so stay on our serve
    g.point(1);
    g.point(-1);
    g.point(1);
    expect(g.match.server(1)).toBe(g.host.me);
    // the rally is on and a pass is on its way to our setter: the quick is the front-row middle's
    (g.inside as unknown as { phase: string }).phase = 'live';
    g.match.home.passToSetter = () => ({ t: 1, x: 1, z: 1 });
    expect(g.match.hint()).not.toMatch(/QUICK/);
  });
});

describe('the match: your run (the approach assist and the run-up guide) goes by your place in the rotation', () => {
  type Game = ReturnType<typeof start>;
  /** a rally is on and a ball has just left `from` for `to`, played by `by` (not you) */
  const ball = (g: Game, by: Athlete, kind: 'pass' | 'set' | 'spike', from: number[], to: number[], apex: number) => {
    g.inside.phase = 'live';
    g.host.ballLive = true;
    const v = { x: 0, y: 0, z: 0 };
    const zero = { x: 0, y: 0, z: 0 };
    solveApex({ x: from[0], y: from[1], z: from[2] }, { x: to[0], y: to[1], z: to[2] }, apex, zero, v);
    g.sim.ball.launch({ x: from[0], y: from[1], z: from[2] }, v, zero, 0, g.sim.simTime);
    g.sim.ball.lastTouch = { athlete: by, kind, side: by.side, t: g.sim.simTime };
  };
  /** our pass is on its way to our setter, played by a team-mate */
  const ourPass = (g: Game) => {
    const home = g.match.home;
    const by = [...home.players.values()].find((a) => a !== g.host.me && a !== home.players.get('S'))!;
    ball(g, by, 'pass', [-2, 0.9, 6], [SETTER_SPOT.x, 2.4, SETTER_SPOT.z], 5);
    home.situation = 'ourFirstBall';
    home.touches = 1;
    home.receiver = null;
  };
  /** their attack is on its way down into our court, and a team-mate is sent to dig it */
  const theirHit = (g: Game) => {
    const home = g.match.home;
    ball(g, g.match.away.players.get('OH1')!, 'spike', [3, 3.2, -0.6], [-2.5, 0.2, 6], 3.3);
    home.situation = 'theirHit';
    home.touches = 0;
    home.receiver = [...home.players.values()].find((a) => a !== g.host.me)!;
  };

  it('a front-row outside comes off the net to their run as their attack is hit, and runs it on our pass (as in the Mini Rally)', () => {
    const g = start('OH', { serve: -1 });
    expect(g.match.rotation(1).frontRow('OHa')).toBe(true);
    theirHit(g);
    expect(g.match.userAttack()?.kind).toBe('start');
    ourPass(g);
    expect(g.match.userAttack()).not.toBeNull();
  });

  it('a back-row outside defends their attack (no run pulls them off their place), and on our pass goes to where the pipe starts', () => {
    const g = start('OH', { serve: 1 });
    // a side-out each: you are at 1, in the back row, and they serve
    g.point(-1);
    g.point(1);
    g.point(-1);
    expect(g.match.rotation(1).frontRow('OHa')).toBe(false);
    theirHit(g);
    expect(g.match.userAttack()).toBeNull();
    expect(g.match.runGuide()).toBeNull();
    ourPass(g);
    const pipe = SETTER_PLAYS.PIPE[0].lane;
    expect(g.match.userAttack()).toMatchObject({ kind: 'start', x: pipe.sx, z: pipe.sz });
    expect(pipe.sz).toBeGreaterThan(COURT.attackLine);
  });

  it('a back-row opposite (the setter in the front row) defends their attack, and on our pass goes to where the D starts', () => {
    const g = start('OPP', { serve: 1 });
    // three side-outs of ours: the setter is at 4, you are at 1
    for (let i = 0; i < 3; i++) {
      g.point(-1);
      g.point(1);
    }
    g.point(-1);
    expect(g.match.rotation(1).setterFront).toBe(true);
    theirHit(g);
    expect(g.match.userAttack()).toBeNull();
    ourPass(g);
    expect(g.match.userAttack()).toMatchObject({ kind: 'start', x: D_PLAY.lane.sx, z: D_PLAY.lane.sz });
  });

  it('the run to a back-row set leaves the floor behind the 3 m line, clear of it: the pipe and the D (FIVB 13.3.3)', () => {
    for (const [pos, points, play] of [
      ['OH', [-1, 1, -1], SETTER_PLAYS.PIPE[0]],
      ['OPP', [-1, 1, -1, 1, -1, 1, -1], D_PLAY],
    ] as const) {
      const g = start(pos, { serve: 1 });
      for (const p of points) g.point(p);
      const { home } = g.match;
      const me = g.host.me;
      expect(home.frontRow()).not.toContain(me);
      // our setter has just set it to you, waiting where your run starts
      const { lane } = play;
      me.place(lane.sx, lane.sz, 0);
      const y = attackHeight(me);
      ball(g, home.players.get('S')!, 'set', [SETTER_SPOT.x, 2.4, SETTER_SPOT.z], [lane.x, y, lane.z], y + lane.apexAbove);
      home.touches = 2;
      home.setFor = me;
      home.setForTouch = g.sim.ball.lastTouch;
      const target = g.match.userAttack()!;
      expect(target.kind, pos).toBe('ball');
      if (target.kind !== 'ball') return;
      // the run the assist and the guide are planned from, made by a player who follows it to the step
      const plan = planFor(me, target, g.sim.simTime, () => g.sim.ball.ensurePrediction(g.sim.env), false)!;
      const dt = 1 / SIM.hz;
      for (let t = g.sim.simTime; me.state !== 'air' && t < plan.tc; t += dt) {
        const running = t >= plan.tStart && t < plan.tPress;
        me.cmd = { moveX: running ? plan.dir.x : 0, moveZ: running ? plan.dir.z : 0, sprint: running, faceYaw: 0 };
        if (t >= plan.tPress && me.state === 'ground') me.jumpPress();
        if (t >= plan.tPress + plan.hold && me.state === 'load') me.jumpRelease();
        me.step(dt, t + dt);
      }
      expect(me.state, pos).toBe('air');
      expect(me.takeoffPos.z, pos).toBeGreaterThan(COURT.attackLine + 0.2);
    }
  });

  it('off a pass called HIGH! the back-row opposite gets one ball, whichever D they called: the D, put up high', () => {
    const g = start('OPP', { serve: 1 });
    for (const p of [-1, 1, -1, 1, -1, 1, -1] as const) g.point(p);
    const { home } = g.match;
    const setter = home.players.get('S')!;
    const balls = D_PLAYS.map((play) => {
      // (called before the pass: once the setter has called it, a route is for the next ball)
      home.read = null;
      home.userPlay = play;
      expect(home.userCall()).toBe(play);
      ourPass(g);
      home.read = { touch: g.sim.ball.lastTouch!, setter, call: 'out', zone: 'out', at: { x: SETTER_SPOT.x, z: 4 }, off: 4 };
      const guide = home.userHighSet(g.sim)!;
      for (let i = 0; i < 200; i++) {
        const { hitter, target, apex } = home.callSet(g.sim, setter);
        // (the run-up guide times the same ball, set from where the pass comes down)
        if (hitter === g.host.me) return { x: target.x, z: target.z, apex, guide: guide.apex, at: guide.target.x };
      }
      throw new Error('never set to you');
    });
    expect(balls[0].x).toBeCloseTo(D_PLAY.lane.x, 6);
    expect(balls[0].at).toBeCloseTo(D_PLAY.lane.x, 6);
    expect(balls[0].apex).toBeGreaterThan(attackHeight(g.host.me) + D_PLAY.lane.apexAbove);
    expect(balls[1]).toEqual(balls[0]);
  });

  it("blocked and covered as the back-row opposite, your next ball is still the D: the high ball of the cover is the front-row pin hitter's", () => {
    const g = start('OPP', { serve: 1 });
    const home = g.match.home;
    // in the front row (the setter in the back row) the cover brings you a high back set at the pin
    home.userBlocked = true;
    expect(home.userCall()).toBe(COVER_PLAY.OPP);
    // three side-outs of ours: the setter is at 4, you are at 1
    for (let i = 0; i < 3; i++) {
      g.point(-1);
      g.point(1);
    }
    g.point(-1);
    expect(g.match.rotation(1).setterFront).toBe(true);
    home.userBlocked = true;
    // (a high back set is hit at the net: from the back row it is a fault, FIVB 13.2.3)
    expect(home.coverPlay).toBeNull();
    expect(home.userCall()).toBe(D_PLAY);
  });

  it("off a semi-system pass the back-row outside is called the pipe the pass allows (BIC!, BACK BIC!), not the front-row outside's go or hut", () => {
    const said = (x: number) => {
      const g = start('OH', { serve: -1 });
      // two side-outs of ours and theirs: you are at 6, the back-row outside, and they serve
      for (let i = 0; i < 2; i++) {
        g.point(1);
        g.point(-1);
      }
      expect(g.match.home.slotOf(g.host.me)).toBe('OH2');
      (g.match as unknown as { selectCall(i: number): void }).selectCall(SETTER_PLAYS.PIPE.findIndex((p) => p.short === 'Bic'));
      const home = g.match.home as unknown as { onRead(r: SetterRead): void };
      const setter = g.match.home.players.get('S')!;
      const from = g.said.length;
      home.onRead({ touch: null, setter, call: 'semi', zone: 'semi', at: { x, z: 2.5 }, off: 2.5 });
      return {
        call: g.said
          .slice(from)
          .filter((l) => l.startsWith('call'))
          .join(' | '),
        g,
      };
    };
    expect(said(SETTER_SPOT.x).call).toBe('call SETTER BIC! semi-system semi');
    // (the setter pulled past the middle of the court: the bic behind them)
    expect(said(-2).call).toBe('call SETTER BACK BIC! semi-system semi');
  });

  it('a middle who served plays the back row for that rally: no run to the net, on our pass or on their attack', () => {
    const g = start('MB', { serve: -1 });
    g.point(1);
    g.point(-1);
    g.point(1);
    expect(g.match.server(1)).toBe(g.host.me);
    theirHit(g);
    expect(g.match.userAttack()).toBeNull();
    ourPass(g);
    expect(g.match.userAttack()).toBeNull();
    expect(g.match.runGuide()).toBeNull();
  });

  it('a middle who is off for the libero stays at the side: the approach assist, full on, never runs them onto the court', () => {
    const g = start('MB', { serve: -1 });
    (g.host.settings as Settings).approachAssist = 1;
    g.point(1);
    g.point(-1);
    g.point(1);
    g.point(-1);
    const me = g.host.me;
    expect(g.match.benched(1)).toBe(me);
    let run = false;
    let onCourt = false;
    let rallies = 0;
    let was = '';
    // our set or attack while you are off: the ball the assist would run you on for
    let ours = false;
    g.run(60, () => {
      // (their serve only: when we win it back you rotate, and are on again)
      if (g.match.benched(1) !== me) return true;
      if (g.inside.phase === 'live') {
        run ||= g.match.userAttack() !== null;
        onCourt ||= Math.abs(me.pos.x) < COURT.halfWidth;
        const lt = g.sim.ball.lastTouch;
        ours ||= lt?.side === 1 && (lt.kind === 'set' || lt.kind === 'spike' || lt.kind === 'tip');
      }
      if (g.inside.phase === 'dead' && was === 'live') rallies++;
      was = g.inside.phase;
      // (to the end of the first rally with one: two rallies played at Pro took 2 s, and timed out with other files)
      return rallies >= 1 && ours;
    });
    expect(rallies).toBeGreaterThanOrEqual(1);
    expect(ours).toBe(true);
    expect(run).toBe(false);
    expect(onCourt).toBe(false);
  });

  it('a setter and a libero have no run of their own, in any rotation', () => {
    for (const pos of ['S', 'L'] as const) {
      const g = start(pos, { serve: -1 });
      for (let turn = 0; turn < 6; turn++) {
        if (g.match.benched(1) !== g.host.me) {
          theirHit(g);
          expect(g.match.userAttack()).toBeNull();
          ourPass(g);
          expect(g.match.userAttack()).toBeNull();
        }
        g.point(1);
        g.point(-1);
      }
    }
  });
});

describe('the match: nobody is left in the pose of the last ball', () => {
  it('the one who comes off stands up at the side: no crouch, no arms out, whatever they were doing as the rally ended', () => {
    const g = start('S', { serve: -1 });
    g.point(1);
    g.point(-1);
    g.point(1);
    const middle = g.match.server(1);
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    // low behind a ball they do not reach, and we lose the rally: the libero comes on for them
    middle.startAction('pass', g.sim.simTime);
    middle.low = 1;
    middle.sent = middle.sentHands = true;
    middle.reachUp = 0.3;
    g.inside.endPoint(-1);
    expect(g.match.benched(1)).toBe(middle);
    g.run(1);
    expect(middle.action).toBeNull();
    expect([middle.low, middle.sent, middle.sentHands, middle.reachUp]).toEqual([0, false, false, 0]);
  });

  it('a platform or a set whose ball never comes is dropped, whoever holds it; only a button held down keeps yours', () => {
    const held = start('OH', { serve: -1 });
    held.host.me.startAction('pass', held.sim.simTime);
    held.host.me.action!.t0 -= PLAYER.poseHold;
    held.run(0.2);
    expect(held.host.me.action?.kind).toBe('pass');
    const g = start('OH', { serve: -1 });
    g.run(0.1);
    const me = g.host.me;
    const off = g.match.benched(-1);
    for (const kind of ['pass', 'set', 'block'] as const) {
      for (const a of [me, off]) a.startAction(kind, g.sim.simTime);
      me.action!.held = false;
      g.run(PLAYER.poseHold + 0.2);
      expect(me.action, `yours: ${kind}`).toBeNull();
      expect(off.action, `theirs: ${kind}`).toBeNull();
    }
  });
});

describe('the match: the one who is off is out of sight', () => {
  it('by the boards, well away from the side line, and not drawn from the moment they are there until they come on', () => {
    const g = start('S', { serve: -1 });
    g.run(0.1);
    for (const side of [1, -1] as const) {
      const off = g.match.benched(side);
      expect(Math.abs(off.pos.x)).toBeGreaterThan(COURT.halfWidth + 3);
      expect(off.shown).toBe(0);
      for (const a of g.team(side).players.values()) expect(a.shown).toBe(1);
    }
    // our middle serves and the libero is off; the serve is lost: they change, in sight while they walk
    g.point(1);
    g.point(-1);
    g.point(1);
    const middle = g.match.server(1);
    const libero = g.match.benched(1);
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    expect([middle.shown, libero.shown]).toEqual([1, 0]);
    g.inside.endPoint(-1);
    g.run(1);
    expect([middle.shown, libero.shown]).toEqual([1, 1]);
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    expect([middle.shown, libero.shown]).toEqual([0, 1]);
  });

  it('you are never hidden from yourself: off for the libero, you watch from the side', () => {
    const g = start('L', { serve: 1 });
    for (let i = 0; i < 12 && g.match.benched(1) !== g.host.me; i++) g.point(i % 2 ? 1 : -1);
    expect(g.match.benched(1)).toBe(g.host.me);
    g.run(3);
    expect(g.host.me.shown).toBe(1);
  });
});

describe('the match: between points', () => {
  type Game = ReturnType<typeof start>;
  /** the furthest any of `who` moved in one step of the simulation, from now until the whistle for the next serve */
  const biggestStep = (g: Game, who: readonly Athlete[]) => {
    const was = new Map(who.map((a) => [a, { x: a.pos.x, z: a.pos.z }]));
    let far = 0;
    const whistle = g.run(
      12,
      () => g.inside.phase === 'serve',
      () => {
        for (const a of who) {
          const p = was.get(a)!;
          far = Math.max(far, Math.hypot(a.pos.x - p.x, a.pos.z - p.z));
          p.x = a.pos.x;
          p.z = a.pos.z;
        }
      },
    );
    expect(whistle).toBe(true);
    return far;
  };
  const dist = (a: Athlete, to: { x: number; z: number }) => Math.hypot(a.pos.x - to.x, a.pos.z - to.z);

  it('a team that wins the serve back walks to its places of the new rotation: nobody is put on a place in a jump as the next ball is set up', () => {
    const g = start('S', { serve: -1 });
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    const others = g.sim.athletes.filter((a) => a !== g.host.me);
    // we win the rally: we rotate, and our outside who was at 2 goes back to serve
    g.inside.endPoint(1);
    expect(g.match.rotation(1).turns).toBe(1);
    // (a step of the simulation at a sprint is under 0.1 m)
    expect(biggestStep(g, others)).toBeLessThan(0.3);
    // and they are there for the whistle: the receivers in order, our front row at the net
    expect(outOfOrder(g.standing(-1))).toBeNull();
    for (const a of g.match.home.frontRow()) expect(a.pos.z).toBeLessThan(COURT.attackLine);
  });

  it('the whistle waits for a team-mate of the server who is still on the way to the net from the far corner: they walk the whole way, nobody is put there', () => {
    const g = start('S', { serve: -1 });
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    // our opposite ends the rally deep in the left corner (a ball chased down there), and we win it:
    // its place for our serve is at the net on the right, nine metres away
    const opp = g.match.home.players.get('OPP')!;
    opp.place(-4, 8, opp.yaw);
    g.inside.endPoint(1);
    expect(g.match.home.frontRow()).toContain(opp);
    expect(biggestStep(g, [opp])).toBeLessThan(0.3);
    expect(opp.pos.z).toBeLessThan(COURT.attackLine);
  });

  it('when a middle’s serve is lost the libero walks on for them and the middle walks off to the side: neither is put there', () => {
    const g = start('S', { serve: -1 });
    // two side-outs of ours: our middle is at 1 and serves, the libero is off
    g.point(1);
    g.point(-1);
    g.point(1);
    const middle = g.match.server(1);
    const libero = g.match.benched(1);
    expect([middle.role, libero.role]).toEqual(['MB', 'L']);
    expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
    const side = { x: libero.pos.x, z: libero.pos.z };
    g.inside.endPoint(-1);
    expect(g.match.benched(1)).toBe(middle);
    expect(biggestStep(g, [middle, libero])).toBeLessThan(0.3);
    // the libero is on the court for their serve, and the middle ends up where the libero stood
    expect(Math.abs(libero.pos.x)).toBeLessThan(COURT.halfWidth);
    expect(g.run(8, () => dist(middle, side) < 0.5)).toBe(true);
  });

  it(
    'the one who goes off and the one who comes on pass each other at the side, and nobody walks through the one going off (#52; issue #186)',
    { timeout: 60000 },
    () => {
      // all twelve played by the game, two matches of four minutes: every replacement of a libero and a middle in them
      let swaps = 0;
      const through: string[] = [];
      for (const seed of [5, 11]) {
        const h = headlessGame('match', 'S', seed, { autoUser: true });
        const match = h.mode as Match;
        const was = new Map<Side, Athlete>();
        for (let f = 0; f < 240 * 60; f++) {
          h.frame();
          for (const side of [1, -1] as const) {
            const off = match.benched(side);
            if (was.get(side) !== off) swaps++;
            was.set(side, off);
            // (on its feet and on its way: the one who is off, against each of the six of its team)
            if (Math.hypot(off.vel.x, off.vel.z) < 0.1) continue;
            for (const a of (side === 1 ? match.home : match.away).players.values()) {
              const d = Math.hypot(a.pos.x - off.pos.x, a.pos.z - off.pos.z);
              // (shoulders touch at 0.5 m, and two walking the same way may brush; a hand's width nearer is one body in the other)
              if (d < PLAYER.shoulder - 0.1)
                through.push(`seed ${seed}, ${h.sim.simTime.toFixed(1)} s: the ${off.role} going off and the ${a.role}, ${d.toFixed(2)} m`);
            }
          }
        }
      }
      expect(swaps).toBeGreaterThan(8);
      expect(through.slice(0, 5)).toEqual([]);
    },
  );

  it('for a reaction time after the whistle every player carries on as they were, whoever won the rally: a team that rotates too', () => {
    const after = (winner: Side) => {
      const g = start('S', { serve: -1 });
      expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
      // (the serve is on its way: the passers are moving to it)
      g.run(0.8);
      g.inside.endPoint(winner);
      g.run(0.15);
      return g.sim.athletes.filter((a) => a !== g.host.me).map((a) => [a.role, a.side, a.pos.x.toFixed(3), a.pos.z.toFixed(3)].join(' '));
    };
    // (they win it: nobody rotates; we win it: we rotate and are seated anew)
    expect(after(1)).toEqual(after(-1));
  });

  it('the server waits for the whistle behind the end line, where the serve they have in mind starts from: a float by the line, a jump serve a run-up back', () => {
    const g = start('L', { serve: -1 });
    const seen = new Set<string>();
    /** at the whistle: the server is where the serve is tossed from, with nowhere to walk to first */
    const atTheWhistle = () => {
      const side = g.match.servingSide;
      const server = g.match.server(side);
      const serve = g.team(side).brains.get(server)!.server;
      seen.add(serve.kind);
      expect(server.pos.z * side, `the server of ${side}`).toBeGreaterThan(COURT.halfLength);
      // (within a step of it)
      expect(dist(server, serve.spot), `a ${serve.kind} serve of ${side}`).toBeLessThan(0.7);
    };
    // the first ball of the match
    expect(g.run(8, () => g.inside.phase === 'serve')).toBe(true);
    atTheWhistle();
    // and after a point, a side-out each time: the next server was at the net, and goes back there on their feet
    // (until both serves have been seen. At Club about one serve in ten is a jump serve: up to 60
    // points, where 12 were enough when most serves were jump serves; here the first came on point 28)
    for (let i = 0; i < 60 && seen.size < 2; i++) {
      g.inside.endPoint(-g.match.servingSide as Side);
      const next = g.match.server(g.match.servingSide);
      expect(biggestStep(g, [next]), `the server after point ${i + 1}`).toBeLessThan(0.3);
      atTheWhistle();
    }
    // (the float of the level the match is played at: a standing one below College, a jump float from there up)
    expect([...seen].sort()).toEqual([g.match.away.ai.serve.float, 'jump'].sort());
    // up to 60 points at Club, where about one serve in ten is a jump serve: 4.0 s in CI
  }, 30_000);

  it('you are still over the net as the serve comes: you are put on your own place of this rotation', () => {
    const g = start('OH', { serve: 1 });
    // a side-out each: you are at 1, the back-row outside, and they serve
    g.point(-1);
    g.point(1);
    g.point(-1);
    const me = g.host.me;
    const home = g.match.home;
    expect(home.slotOf(me)).toBe('OH2');
    // you went round the post after the point and stayed out wide on their side
    const stay = () => {
      if (g.inside.phase === 'prepare') me.place(7, -3, 0);
    };
    stay();
    expect(g.run(6, () => g.inside.phase === 'serve', stay)).toBe(true);
    const mine = home.startSpot('receive', 'OH2');
    expect({ x: me.pos.x, z: me.pos.z }).toEqual(mine);
    // (the front-row outside's place is another player's: you were put on top of them)
    const theirs = home.players.get('OH1')!;
    expect(Math.hypot(me.pos.x - theirs.pos.x, me.pos.z - theirs.pos.z)).toBeGreaterThan(1);
  });

  it('when the match is over the timing rings are taken down, not left closing on the screen', () => {
    const g = start('OH', { bestOf: 1, serve: 1 });
    for (let i = 0; i < 24; i++) g.point(1);
    // the rings were closing on your run as the last ball came down
    g.host.hud.runRings(0.4, 0.9);
    expect(g.rings).toEqual({ run: 0.4, jump: 0.9 });
    g.inside.endPoint(1);
    expect(g.match.match.over).not.toBeNull();
    g.frame();
    expect(g.rings).toEqual({ run: null, jump: null });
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

  it('the referee’s stand is a place in the hall: after a change of ends it is solid by the other post, and leaving the match puts it back', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    expect(g.sim.refSide).toBe(1);
    for (let i = 0; i < 25; i++) g.point(1);
    expect(g.match.ends).toBe(-1);
    expect(g.sim.refSide).toBe(-1);
    // every body on the court meets it there
    g.frame();
    expect(g.sim.athletes.map((a) => a.refSide)).toEqual(g.sim.athletes.map(() => -1));
    g.match.teardown();
    expect(g.sim.refSide).toBe(1);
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
  it.each([
    ['as it is hit, by the book', false, 11],
    ['as the server tosses, by the 2026 trial rule', true, 3],
  ])(
    'rallies are played out as the teams rotate: at every serve the receiving team is in order %s, both teams serve from more than one rotation, and no AI player makes a fault of the back row',
    (_, free, seed) => {
      const g = start('L', { seed, serve: -1, free });
      let serves = 0;
      let tosses = 0;
      let tossed = false;
      const servedAt: Record<Side, Set<number>> = { 1: new Set(), [-1]: new Set() };
      const broken: string[] = [];
      const order = (when: string) => {
        const side = -g.match.servingSide as Side;
        const out = outOfOrder(g.standing(side));
        if (out) broken.push(`${when}, side ${side}, turn ${g.match.rotation(side).turns}: ${out.join(' and ')}`);
      };
      // at the moment that counts (FIVB 7.4): looked at on the very step, before anyone has moved off
      const atTheMoment = () => {
        const up = g.inside.phase === 'serve' && g.sim.ball.active;
        if (up && !tossed) {
          tosses++;
          if (free) order(`toss ${tosses}`);
        }
        tossed = up;
        const n = g.touches.filter((t) => t.includes(' serve ')).length;
        if (n === serves) return;
        serves = n;
        const serving = g.match.servingSide;
        servedAt[serving].add(g.match.rotation(serving).turns);
        if (!free) order(`serve ${n}`);
      };
      g.run(240, () => g.match.scoreHome + g.match.scoreAway >= 14, atTheMoment);
      expect(tosses).toBeGreaterThanOrEqual(serves);
      expect(g.match.scoreHome + g.match.scoreAway).toBeGreaterThanOrEqual(14);
      expect(g.touches.some((t) => t.includes('H serve'))).toBe(true);
      expect(g.touches.some((t) => t.includes('A serve'))).toBe(true);
      expect(g.touches.some((t) => t.includes('spike'))).toBe(true);
      const banners = g.said.filter((s) => s.startsWith('banner'));
      for (const fault of ['BACK-ROW ATTACK', 'BACK-ROW BLOCK', 'LIBERO ATTACK'])
        expect(banners.filter((b) => b.includes(fault))).toEqual([]);
      expect(broken).toEqual([]);
      expect(servedAt[1].size).toBeGreaterThan(1);
      expect(servedAt[-1].size).toBeGreaterThan(1);
    },
    120_000,
  );

  it('the same start gives the same match', () => {
    const play = () => {
      const g = start('MB', { seed: 5, serve: -1 });
      g.run(60);
      return [g.touches.join('\n'), g.said.join('\n'), g.match.scoreHome, g.match.scoreAway].join('|');
    };
    expect(play()).toBe(play());
  }, 60_000);

  it('all AI at Pro, every rotation: only the front row is ever sent to the net to block. On their HIGH! the wings that bunch in are the front-row pins (the setter at right front when it is in the front row), never the back-row opposite (FIVB 14.6.2)', () => {
    const sent = new Set<string>();
    const setterFront = new Set<number>();
    for (const seed of [3, 11]) {
      const h = headlessGame('match', 'OH', seed, { autoUser: true, level: 'pro' });
      const m = h.mode as Match;
      const inside = m as unknown as Inside;
      for (let f = 0; f < 160 * 60 && !m.match.over; f++) {
        h.frame();
        if (inside.phase !== 'live') continue;
        for (const team of [m.home, m.away]) {
          if (team.setterFront) setterFront.add(team.side);
          const front = team.frontRow();
          for (const [slot, a] of team.players)
            if (!a.isUser && !front.includes(a) && team.brains.get(a)?.job === 'block')
              sent.add(`seed ${seed}, side ${team.side} ${slot}, the setter in the front row ${team.setterFront}`);
        }
      }
    }
    // (the opposite at right back, sent to block on their HIGH! with the setter in the front row: on both sides by 160 s)
    expect(setterFront.size).toBe(2);
    expect([...sent]).toEqual([]);
  }, 120_000);
});

describe('the match: with the setter at 1, on their serve, the opposite hits the first ball from the left pin and the outside at 2 from the right', () => {
  /**
   * The owner's call (2026-12-17): "Opposite hits left". With the setter at 1 the opposite is at 4
   * and the outside at 2: for the first ball off their serve each hits from the pin it stands at,
   * and nobody crosses the court for it. (Turned down: the opposite going round the back of the
   * passers to the right, from issue #186: see `MATCH.receive`.)
   *
   * Their serves at `side` in rotation 1, all twelve played by the game. Each rally is played to
   * our first attack and on to their attack off it (or the end of the point), and given to them,
   * so `side` stays in rotation 1 (24 at most: the set is theirs at 25; a serve of theirs into the
   * net is our point and our turn, so the match starts again there). Kept of each, in the team's
   * own frame (`x` to its right): how far to the right the opposite got and how far to the left
   * the outside at 2, from the whistle to our first set (or to the touch that sent our first ball
   * over without one); who hit our first attack, from where, on what route; and once our first
   * ball was over the net, where the two were as their setter set, where each jumped to block,
   * and the nearest two of our front row on their feet came to each other.
   */
  /** an attack off our first set: where it was hit, and where the route it ran starts and is hit (`x` in the team's frame) */
  interface Hit {
    x: number;
    sx: number;
    laneX: number;
  }
  const rotationOne = (side: Side, seed: number, free: boolean, rallies: number, level?: LevelId) => {
    const h = headlessGame('match', 'L', seed, { autoUser: true, level });
    const match = h.mode as Match;
    match.freeAtToss = free;
    match.newMatch(-side as Side);
    const inside = match as unknown as Inside;
    const out = {
      rallies: 0,
      sets: 0,
      /** the sets of the first ball to the opposite and to the outside at 2, and the attacks they hit off them: from where, and the route they ran (where it starts and where it is hit) */
      toOpp: 0,
      toOh: 0,
      oppHits: [] as Hit[],
      ohHits: [] as Hit[],
      /** furthest right the opposite got, furthest left the outside at 2, before our first set (per rally) */
      oppRight: [] as number[],
      ohLeft: [] as number[],
      /** as their setter set, once our first ball was over: the opposite's x and the outside's */
      atTheirSet: [] as { opp: number; oh: number }[],
      /**
       * where the opposite and the outside at 2 jumped to block, once our first ball was over, and
       * whether it was as our far wing in a triple block (`third`, below)
       */
      oppBlocks: [] as { x: number; third: boolean }[],
      ohBlocks: [] as { x: number; third: boolean }[],
      /** the nearest two of our front row on their feet came to each other once our attack was over the net, until their attack, standing (`still`) and going past */
      near: [] as { d: number; who: string; still: boolean }[],
    };
    for (let rally = 0; rally < rallies; rally++) {
      const team = side === 1 ? match.home : match.away;
      expect(match.rotation(side).turns).toBe(0);
      const opp = team.players.get('OPP')!;
      const oh = team.players.get('OH1')!;
      for (let f = 0; f < 12 * 60 && inside.phase !== 'serve'; f++) h.frame();
      out.rallies++;
      let seen = h.sim.ball.lastTouch;
      // (the furthest across so far, and as it was at our last touch: the one that sent the ball over, if there was no set)
      let oppRight = -Infinity;
      let ohLeft = Infinity;
      let kept = { oppRight, ohLeft };
      let setTo: Athlete | null = null;
      let setT = 0;
      let attacked = false;
      let over = false;
      let theirSet = false;
      /** our triple block on their set (`AI.wing.triple`, Pro): the far wing who joins it, and where our pin blocker lines up */
      let triple: { wing: Athlete | null; pin: number } = { wing: null, pin: 0 };
      const near = { d: Infinity, who: '', still: false };
      const nearStill = { d: Infinity, who: '', still: true };
      let done = false;
      for (let f = 0; f < 20 * 60 && !done; f++) {
        h.frame();
        const now = h.sim.simTime;
        const lt = h.sim.ball.lastTouch;
        if (!setTo && !over) {
          oppRight = Math.max(oppRight, opp.pos.x * side);
          ohLeft = Math.min(ohLeft, oh.pos.x * side);
        }
        const attack = (by: Athlete) => {
          attacked = true;
          const lane = team.brains.get(by)?.hitter?.lane;
          const hit = { x: by.pos.x * side, sx: (lane?.sx ?? NaN) * side, laneX: (lane?.x ?? NaN) * side };
          if (by === opp && setTo === opp) out.oppHits.push(hit);
          if (by === oh && setTo === oh) out.ohHits.push(hit);
        };
        // (a set on top of the net is pushed against their block with the hands, a joust: an attack, though no spike or tip)
        const push = setTo?.action;
        if (!attacked && push?.joust && (push.heldT ?? -1) >= 0) attack(setTo!);
        if (lt && lt !== seen) {
          seen = lt;
          if (lt.side === side && !over) {
            kept = { oppRight, ohLeft };
            if (lt.kind === 'set' && !setTo) {
              setTo = team.setFor;
              setT = now;
              out.sets++;
              if (setTo === opp) out.toOpp++;
              if (setTo === oh) out.toOh++;
            } else if ((lt.kind === 'spike' || lt.kind === 'tip') && !attacked) {
              attack(lt.athlete!);
            }
          } else if (lt.side === -side && lt.kind !== 'serve' && lt.kind !== 'feed' && lt.kind !== 'block') {
            over = true;
            if (lt.kind === 'set' && !theirSet) {
              theirSet = true;
              out.atTheirSet.push({ opp: opp.pos.x * side, oh: oh.pos.x * side });
            }
            // (decided as their set is read: the same step)
            if (lt.kind === 'set') {
              const t = team as unknown as { tripleWing: Athlete | null; triplePin: number };
              triple = { wing: t.tripleWing, pin: t.triplePin };
            }
            // (their attack: nothing more to see in this rally)
            if (lt.kind === 'spike' || lt.kind === 'tip') done = true;
          }
        }
        if (over || (h.sim.ball.pos.z * side < 0 && lt?.side === side)) {
          const up = (a: Athlete) => a.state === 'air' && a.action?.kind === 'block';
          // (the far wing in our triple block on their high ball to a pin: on that pin's half of the
          // net, up beside our middle, the third blocker)
          const third = (a: Athlete) => a === triple.wing && up(team.players.get('MB')!) && Math.sign(a.pos.x) === Math.sign(triple.pin);
          if (up(opp)) out.oppBlocks.push({ x: opp.pos.x * side, third: third(opp) });
          if (up(oh)) out.ohBlocks.push({ x: oh.pos.x * side, third: third(oh) });
          // (over the net: on their feet, every two of the three at the net, who change places along it)
          const net = team.frontRow().filter((a) => a.state === 'ground' || a.state === 'land');
          for (let i = 0; i < net.length; i++)
            for (let j = i + 1; j < net.length; j++) {
              const d = Math.hypot(net[i].pos.x - net[j].pos.x, net[i].pos.z - net[j].pos.z);
              const still = Math.hypot(net[i].vel.x, net[i].vel.z) < 0.5 && Math.hypot(net[j].vel.x, net[j].vel.z) < 0.5;
              const n = still ? nearStill : near;
              if (d < n.d)
                Object.assign(n, {
                  d,
                  who: `seed ${seed}, ${now.toFixed(1)} s: the ${net[i].role} and the ${net[j].role}${still ? ', standing' : ''}`,
                });
            }
        }
        if (inside.phase === 'dead') done = true;
        // (a set nobody hit comes down within two seconds)
        if (setTo && !attacked && now - setT > 2.2) done = true;
      }
      // (to our set; with none, to the touch that sent it over)
      const upTo = setTo ? { oppRight, ohLeft } : kept;
      if (Number.isFinite(upTo.oppRight)) {
        out.oppRight.push(upTo.oppRight);
        out.ohLeft.push(upTo.ohLeft);
      }
      for (const n of [near, nearStill]) if (n.d < Infinity) out.near.push(n);
      if (inside.phase !== 'dead') inside.endPoint(-side as Side);
      if (match.rotation(side).turns === 0) inside.prepare();
      else match.newMatch(-side as Side);
    }
    return out;
  };
  type Run = ReturnType<typeof rotationOne>;
  const runs = new Map<string, Run>();
  /** the same runs for the tests below: three seeds (on two, 14 rallies decided a share), both rules, both teams, at the level a match is played at (Club) unless one is picked */
  const played = (side: Side, free: boolean, level?: LevelId) => {
    const key = `${side} ${free} ${level}`;
    let r = runs.get(key);
    if (!r) {
      const all = [3, 11, 5].map((seed) => rotationOne(side, seed, free, 24, level));
      r = all.reduce((a, b) => {
        for (const k of Object.keys(a) as (keyof Run)[]) {
          const v = a[k];
          if (Array.isArray(v)) (v as unknown[]).push(...(b[k] as unknown[]));
          else (a[k] as number) += b[k] as number;
        }
        return a;
      });
      runs.set(key, r);
    }
    return r;
  };
  // (and at Pro, which plays fastest and is the one level that triple blocks: `AI.wing.triple`)
  const CASES: readonly (readonly [string, Side, boolean, LevelId | undefined])[] = [
    ['our team, under the trial rule', 1, true, undefined],
    ['our team, by the book', 1, false, undefined],
    ['their team, under the trial rule', -1, true, undefined],
    ['our team, under the trial rule, at Pro', 1, true, 'pro'],
    ['our team, by the book, at Pro', 1, false, 'pro'],
    ['their team, under the trial rule, at Pro', -1, true, 'pro'],
  ];

  it.each(CASES)(
    "the opposite's first ball is the left pin's and the outside at 2's the right pin's: each runs in from its own pin, on one of that pin's routes, and nearly every set is hit: %s",
    (_, side, free, level) => {
      const r = played(side, free, level);
      expect(r.sets).toBeGreaterThan(30);
      // (the left pin's ball is the one a setter gives most: `AI.setWeight.outside`)
      expect(r.toOpp / r.sets).toBeGreaterThan(0.25);
      expect(r.toOh / r.sets).toBeGreaterThan(0.1);
      // (a set nobody gets to would say the run was too long; one in twenty is a set gone wrong, as on any pin)
      expect(r.oppHits.length / r.toOpp).toBeGreaterThan(0.9);
      expect(r.ohHits.length / r.toOh).toBeGreaterThanOrEqual(0.9);
      // Each runs in from its own pin and hits where the route it ran goes: the left pin's routes are
      // the outside's (the high ball, the go, the 3, the 2 inside), the right pin's the opposite's
      // (the red, the back 2, the X across to the 2). Most at the pin itself.
      for (const h of r.oppHits) {
        expect(h.sx, 'where the opposite runs in from').toBeLessThan(-3);
        expect(Math.abs(h.x - h.laneX), 'the opposite hits off its route by').toBeLessThan(1.5);
      }
      for (const h of r.ohHits) {
        // (its back 1 starts at 3 m, `SETTER_PLAYS.OPP`)
        expect(h.sx, 'where the outside at 2 runs in from').toBeGreaterThanOrEqual(3);
        expect(Math.abs(h.x - h.laneX), 'the outside at 2 hits off its route by').toBeLessThan(1.5);
      }
      expect(r.oppHits.filter((h) => h.x < -2).length / r.oppHits.length).toBeGreaterThan(0.75);
      expect(r.ohHits.filter((h) => h.x > 2).length / r.ohHits.length).toBeGreaterThan(0.75);
    },
    60_000,
  );

  it.each(CASES)(
    'nobody crosses the court for it: from the whistle to our first set (or the touch that sends our first ball over without one) the opposite stays on the left and the outside at 2 on the right: %s',
    (_, side, free, level) => {
      const r = played(side, free, level);
      expect(r.oppRight.length).toBeGreaterThan(30);
      // (the middle of the court; along the net to the right pin the opposite went 8 m across, round the back 7 m)
      expect(Math.max(...r.oppRight)).toBeLessThan(0);
      expect(Math.min(...r.ohLeft)).toBeGreaterThan(0);
    },
    60_000,
  );

  /**
   * The opposite blocks on the left and the outside at 2 on the right, but for one block: a triple
   * block (Pro, `AI.wing.triple`) on their high ball to a pin, where our far wing crosses to that
   * pin's half to close beside our middle, the third blocker.
   */
  it.each(CASES)(
    'they stay there until the rally is over: the opposite blocks only on the left and the outside at 2 only on the right (but as the third blocker in a triple block on the other pin), nobody has crossed by their set, and nobody walks through a team-mate: %s',
    (_, side, free, level) => {
      const r = played(side, free, level);
      expect(r.oppBlocks.length + r.ohBlocks.length).toBeGreaterThan(20);
      // (in to help on a ball in the middle of the net, a body's width over it at most)
      for (const b of r.oppBlocks) if (!b.third) expect(b.x, 'the opposite blocks at').toBeLessThan(PLAYER.shoulder);
      for (const b of r.ohBlocks) if (!b.third) expect(b.x, 'the outside at 2 blocks at').toBeGreaterThan(-PLAYER.shoulder);
      expect(r.atTheirSet.length).toBeGreaterThan(10);
      for (const at of r.atTheirSet) expect(at.opp, 'the opposite, as they set').toBeLessThan(at.oh);
      // Shoulders touch at 0.5 m. Standing, a hand's width nearer is one body in the other; going
      // past, one passes close behind the other, but never half into them.
      const S = PLAYER.shoulder;
      const through = r.near.filter((n) => n.d < (n.still ? S - 0.1 : S / 2)).map((n) => `${n.who}, ${n.d.toFixed(2)} m`);
      expect(through).toEqual([]);
    },
    60_000,
  );

  it('the setter runs to the net up the outside of the outside at 2, along the side line, not between the passers', () => {
    for (const side of [1, -1] as const)
      for (const free of [true, false]) {
        const h = headlessGame('match', 'L', 3, { autoUser: true });
        const match = h.mode as Match;
        match.freeAtToss = free;
        match.newMatch(-side as Side);
        const inside = match as unknown as Inside;
        let seen = 0;
        for (let rally = 0; rally < 6; rally++) {
          const team = side === 1 ? match.home : match.away;
          const S = team.players.get('S')!;
          const oh = team.players.get('OH1')!;
          for (let f = 0; f < 12 * 60 && inside.phase !== 'serve'; f++) h.frame();
          expect((S.pos.x - oh.pos.x) * side, 'behind its outside shoulder').toBeGreaterThan(0.5);
          for (let f = 0; f < 6 * 60 && inside.phase !== 'dead'; f++) {
            const behind = (S.pos.z - oh.pos.z) * side > 0;
            h.frame();
            if (behind && (S.pos.z - oh.pos.z) * side <= 0) {
              seen++;
              expect((S.pos.x - oh.pos.x) * side, `side ${side}, free ${free}, rally ${rally}: as it goes by`).toBeGreaterThan(
                PLAYER.shoulder,
              );
              break;
            }
          }
          match.newMatch(-side as Side);
        }
        expect(seen).toBeGreaterThan(3);
      }
  }, 60_000);

  /** they play our first ball: it is over the net to them (a dig of theirs, then a step) */
  const theyPlayIt = (g: ReturnType<typeof start>) => {
    g.sim.ball.lastTouch = { athlete: g.match.away.players.get('L')!, kind: 'dig', side: -1, t: g.sim.simTime };
    g.run(0.05);
  };

  it("you as the opposite: your routes, your run's start and the route strip are the left pin's for the whole rally, then the right pin's on your serve", () => {
    const g = start('OPP', { serve: -1 });
    const home = g.match.home;
    expect(g.match.rotation(1).oppositeLeft).toBe(true);
    g.run(0.05);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OH);
    // (the strip and its panel are the left pin's: its colour, and the others' routes drawn round yours)
    expect(g.match.routes()?.position).toBe('OH');
    // the approach assist and the run-up guide go to where your run starts: on the left (+x is the right hand facing the net)
    expect(home.userCall()!.lane.sx).toBeLessThan(-2);
    theyPlayIt(g);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OH);
    expect(home.userCall()!.lane.sx).toBeLessThan(-2);
    g.point(1);
    g.run(0.05);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OPP);
    expect(g.match.routes()?.position).toBe('OPP');
    expect(home.userCall()!.lane.sx).toBeGreaterThan(2);
  });

  it('the route you call for each pin is its own: the one you called for the left pin is yours again the next time you hit there', () => {
    const g = start('OPP', { serve: -1 });
    g.run(0.05);
    g.seat.intent.keys.push('Digit2');
    g.run(12, () => g.inside.phase === 'live');
    expect(g.match.routes()?.on).toBe(1);
    g.sim.ball.lastTouch = { athlete: g.match.home.players.get('L')!, kind: 'pass', side: 1, t: g.sim.simTime };
    g.frame();
    theyPlayIt(g);
    // (back on the right yourself: that pin's call is your first, you have not called one for it)
    g.host.me.place(3, 1, 0);
    g.run(0.05);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OPP);
    expect(g.match.routes()?.on).toBe(0);
    // their point: they serve again, you are still at 4
    g.point(-1);
    g.run(0.05);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OH);
    expect(g.match.routes()?.on).toBe(1);
  });

  it('the set you like is still yours when you have been round the back row: nobody has to call it again every time they come to the net', () => {
    const g = start('OH', { serve: 1 });
    g.run(0.05);
    const front = g.match.routes()!.plays;
    expect(front).toBe(SETTER_PLAYS.OH);
    g.seat.intent.keys.push('Digit3');
    g.run(0.05);
    expect(g.match.routes()!.on).toBe(2);
    // one side-out at a time, all the way round
    let back = 0;
    for (let i = 0; i < 6; i++) {
      g.point(-1);
      g.point(1);
      g.run(0.05);
      const v = g.match.routes();
      if (!v) continue;
      if (v.plays === SETTER_PLAYS.OH) expect(v.on, `turn ${g.match.rotation(1).turns}`).toBe(2);
      else if (v.plays === SETTER_PLAYS.PIPE) {
        // (and the pipe has a call of its own, kept the same way)
        if (back++ === 0) {
          g.seat.intent.keys.push('Digit2');
          g.run(0.05);
        }
        expect(g.match.routes()!.on, `turn ${g.match.rotation(1).turns}`).toBe(1);
      }
    }
    expect(back).toBeGreaterThan(0);
    expect(g.match.rotation(1).turns).toBe(0);
    expect(g.match.routes()!.on).toBe(2);
  });

  it('on our serve, and in every other rotation, each hits from their own pin: the opposite on the right', () => {
    const g = start('OPP', { serve: 1 });
    g.run(0.05);
    expect(g.match.rotation(1).oppositeLeft).toBe(true);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OPP);
    expect(g.match.home.userCall()!.lane.sx).toBeGreaterThan(2);
    // their side-out, our side-out: we receive in rotation 2, the opposite at 3 and still the right pin's
    g.point(-1);
    g.point(1);
    g.point(-1);
    g.run(0.05);
    expect(g.match.rotation(1).turns).toBe(1);
    expect(g.match.servingSide).toBe(-1);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OPP);
  });
});

describe('the match: with the setter at 1, on their serve, each plays the pin they start at for the whole rally', () => {
  /**
   * MatusGib, 2027-01-01: "In p1 you should stay after the first hit in as oppo if you are playing outside". The outside at 2
   * hits, blocks and defends on the right until the rally is over, the opposite on the left: nobody runs the length of the net
   * in the middle of a rally. (Before, the two changed back once the first ball was over, and a call told you to.)
   */
  type Game = ReturnType<typeof start>;
  const live = (g: Game) => expect(g.run(12, () => g.inside.phase === 'live')).toBe(true);
  /** a touch now, by a player of `side`, as the team sees it in its next step */
  const touchBy = (g: Game, side: Side, slot: Slot, kind: ContactEvent['kind']) => {
    const team = side === 1 ? g.match.home : g.match.away;
    g.sim.ball.lastTouch = { athlete: team.players.get(slot)!, kind, side, t: g.sim.simTime };
    g.frame();
  };
  /** their team plays our first ball: a dig of theirs (after our pass of their serve, if it is not played yet) */
  const theyPlayIt = (g: Game) => {
    if (g.sim.ball.lastTouch?.kind === 'serve') touchBy(g, 1, 'L', 'pass');
    touchBy(g, -1, 'L', 'dig');
  };
  const switched = (g: Game) => g.said.filter((l) => /switch/i.test(l));

  it('as the outside at 2 you keep the right: your routes, your place to block, and the opposite on the left; nothing tells you to cross', () => {
    const g = start('OH', { serve: -1 });
    live(g);
    theyPlayIt(g);
    expect(g.match.home.pinsSwapped).toBe(true);
    expect(g.match.routes()?.plays).toBe(SETTER_PLAYS.OPP);
    expect(g.match.home.formSpot('defense', 'OH1').x).toBeGreaterThan(2);
    expect(g.match.home.formSpot('defense', 'OPP').x).toBeLessThan(-2);
    expect(g.match.home.pinBlockers()).toEqual(['OPP', 'OH1']);
    expect(switched(g)).toEqual([]);
  });

  it('go back to your usual side yourself, with the ball theirs, and the other one takes the side you left', () => {
    for (const [pos, to] of [
      ['OH', -1],
      ['OPP', 1],
    ] as const) {
      const g = start(pos, { serve: -1 });
      live(g);
      theyPlayIt(g);
      // (a step past the middle to help there is no switch)
      g.host.me.place(to * (MATCH.switchBack - 0.3), 1, 0);
      g.frame();
      expect(g.match.home.pinsSwapped, pos).toBe(true);
      g.host.me.place(to * (MATCH.switchBack + 0.2), 1, 0);
      g.frame();
      g.frame();
      expect(g.match.home.pinsSwapped, pos).toBe(false);
      expect(g.match.routes()?.plays, pos).toBe(SETTER_PLAYS[pos]);
      expect(switched(g).length, pos).toBe(1);
      expect(Math.sign(g.match.home.formSpot('defense', pos === 'OH' ? 'OPP' : 'OH1').x), pos).toBe(-to);
    }
  });

  it.each(['set', 'spike', 'tip'] as const)(
    'across once their %s is up is helping with the block, or after the ball: no switch, and the outside at 2 stays on the pin. Still there on their next pass is',
    (kind) => {
      const g = start('OPP', { serve: -1 });
      live(g);
      theyPlayIt(g);
      touchBy(g, -1, kind === 'set' ? 'S' : 'OH1', kind);
      g.host.me.place(MATCH.switchBack + 1, 1, 0);
      g.frame();
      g.frame();
      expect(g.inside.phase).toBe('live');
      expect(g.match.home.pinsSwapped).toBe(true);
      expect(g.match.home.formSpot('defense', 'OH1').x).toBeGreaterThan(2);
      touchBy(g, -1, 'L', 'pass');
      g.host.me.place(MATCH.switchBack + 1, 1, 0);
      g.frame();
      expect(g.match.home.pinsSwapped).toBe(false);
    },
  );

  it('their middle leaning to the left pin costs the one who hits there, the opposite in this rotation', () => {
    const g = start('S', { serve: -1 });
    live(g);
    const home = g.match.home;
    expect(home.pinsSwapped).toBe(true);
    const them = (g.match.away as unknown as { brains: Map<Athlete, { blocker: { shows(p: unknown): string } }> }).brains;
    const weights = (shows: string) => {
      them.get(g.match.away.players.get('MB')!)!.blocker.shows = () => shows;
      const options = [
        { slot: 'OPP', a: home.players.get('OPP')!, lane: 'OH', w: 1 },
        { slot: 'OH1', a: home.players.get('OH1')!, lane: 'OPP', w: 1 },
      ];
      (home as unknown as { lookAcross(p: unknown, o: unknown): void }).lookAcross(null, options);
      return options.map((o) => o.w);
    };
    const [left, right] = weights('read');
    const [leaned, other] = weights('outside');
    expect(leaned).toBeLessThan(left);
    expect(other).toBe(right);
  });

  it('on our own ball a run across is a run, not a switch', () => {
    const g = start('OH', { serve: -1 });
    live(g);
    theyPlayIt(g);
    touchBy(g, 1, 'L', 'dig');
    g.host.me.place(-3, 2, 0);
    g.frame();
    expect(g.match.home.pinsSwapped).toBe(true);
  });

  it('the rally over, the next one starts the same way', () => {
    const g = start('OH', { serve: -1 });
    live(g);
    theyPlayIt(g);
    g.host.me.place(-3, 1, 0);
    g.frame();
    expect(g.match.home.pinsSwapped).toBe(false);
    g.point(-1);
    g.run(0.1);
    expect(g.match.home.pinsSwapped).toBe(true);
  });

  it('never on our serve, nor in rotation 2: each plays their own pin from the start', () => {
    const ours = start('OH', { serve: 1 });
    live(ours);
    expect(ours.match.home.pinsSwapped).toBe(false);
    const g = start('OPP', { serve: 1 });
    g.point(-1);
    g.point(1);
    g.point(-1);
    expect(g.match.rotation(1).turns).toBe(1);
    live(g);
    expect(g.match.home.pinsSwapped).toBe(false);
  });
});

describe('the match: the libero keeps out of the pipe (issue #186)', () => {
  /**
   * Two matches of four minutes, all twelve played by the game. Every time a team has the ball,
   * from its first touch to its third, with its libero free (on its feet, not the one playing the
   * ball) and its back-row outside waiting or running for the pipe (after the set: when the set is
   * the pipe): did the libero cross from one side of that hitter to the other in front of it, in
   * its run (`LANES.L`: straight at the net from where it starts, 3.25 m long), the libero the one
   * who moved across (a hitter walking to where its run starts passes behind a libero who stands
   * nearer the net); and as the setter set, how far to the side of that run it was when it was in
   * front of the hitter.
   */
  const possessions = () => {
    let n = 0;
    let sets = 0;
    const across: string[] = [];
    const inLane: string[] = [];
    const run = LANES.L.sz - LANES.L.z;
    for (const seed of [3, 11]) {
      const h = headlessGame('match', 'S', seed, { autoUser: true });
      const match = h.mode as Match;
      const inside = match as unknown as Inside;
      let seen = h.touches.length;
      /** the side that has the ball: its touches, which side of its pipe hitter its libero was on (and where the two were), and whether it has set */
      const has = new Map<Side, { touches: number; was: number; lx: number; px: number; set: boolean }>();
      for (let f = 0; f < 60 * 240 && !match.match.over; f++) {
        h.frame();
        for (; seen < h.touches.length; seen++) {
          const m = /^\S+ (\S+?)([HA]) (\w+)/.exec(h.touches[seen]);
          if (!m) continue;
          const side: Side = m[2] === 'H' ? 1 : -1;
          const team = side === 1 ? match.home : match.away;
          const libero = team.players.get('L')!;
          const pipe = team.players.get('OH2')!;
          has.delete(-side as Side);
          if (m[3] === 'serve' || m[3] === 'block') continue;
          let q = has.get(side);
          if (!q) {
            n++;
            has.set(side, (q = { touches: 0, was: 0, lx: 0, px: 0, set: false }));
          }
          q.touches++;
          // (the second ball: from here the pipe is on only when this is its set)
          if (q.touches === 2) q.set = true;
          if (q.touches === 2 && m[3] === 'set' && h.sim.ball.lastTouch?.athlete !== libero) {
            sets++;
            const ahead = (pipe.pos.z - libero.pos.z) * side;
            const off = Math.abs(libero.pos.x * side - LANES.L.sx);
            if (libero.state === 'ground' && ahead > 0 && ahead < run && off < AI.pipe.clear - 0.3)
              inLane.push(
                `seed ${seed}, ${h.sim.simTime.toFixed(1)} s: ${off.toFixed(2)} m from the pipe's run, ${ahead.toFixed(1)} m in front of its hitter`,
              );
          }
          if (q.touches >= 3) has.delete(side);
        }
        if (inside.phase !== 'live') has.clear();
        for (const [side, q] of has) {
          const team = side === 1 ? match.home : match.away;
          const libero = team.players.get('L')!;
          const pipe = team.players.get('OH2')!;
          const job = team.brains.get(libero)?.job;
          const on = q.set ? team.setFor === pipe : team.brains.get(pipe)?.job === 'attack';
          const free = on && (job === 'base' || job === 'cover') && libero.state === 'ground';
          const now = Math.sign(libero.pos.x - pipe.pos.x);
          const ahead = (pipe.pos.z - libero.pos.z) * side;
          const moved = Math.abs(libero.pos.x - q.lx) > Math.abs(pipe.pos.x - q.px);
          if (free && moved && now !== 0 && q.was !== 0 && now !== q.was && ahead > 0 && ahead < run)
            across.push(`seed ${seed}, ${h.sim.simTime.toFixed(1)} s, side ${side}: ${ahead.toFixed(1)} m in front of it`);
          q.lx = libero.pos.x;
          q.px = pipe.pos.x;
          if (now !== 0) q.was = free ? now : 0;
        }
      }
    }
    return { n, sets, across, inLane };
  };

  it(
    'while its team builds an attack the libero hardly ever crosses in front of the pipe hitter, in its run, and as the setter sets it is beside that run, not in it',
    { timeout: 60000 },
    () => {
      const r = possessions();
      expect(r.n).toBeGreaterThan(60);
      expect(r.sets).toBeGreaterThan(50);
      // (it crossed in front of the hitter in a third of them: after a serve passed on the right, on
      // its way to left back, where it defends from. Not none: a libero who has just played a short ball in the
      // middle still does now and then, 3 times in 143 on four other seeds before anything here changed)
      expect(r.across.length / r.n, r.across.join('\n')).toBeLessThan(0.05);
      // (it followed the pass towards the setter into the hitter's way: 1.1 m from the run on average)
      expect(r.inLane).toEqual([]);
    },
  );
});

describe('the match: blockers do not change sides when they need not (issue #186)', () => {
  it("the serving team's front row is on its blocking sides from the whistle: none of them passes another along the net around the serve", () => {
    // (while the serving team lined up in rotational order its three blockers changed places at
    // the net as the serve was hit, through each other: 141 times in 88 serves, measured on
    // a9f6db8. The serving team has no order to keep: FIVB 7.4. Two matches of three minutes: at
    // Club two and a half minutes held 19 serves, three hold 23)
    let serves = 0;
    const passed: string[] = [];
    for (const seed of [3, 11]) {
      const h = headlessGame('match', 'OH', seed, { autoUser: true });
      const match = h.mode as Match;
      const inside = match as unknown as Inside;
      let was = inside.phase;
      let hit = -1;
      const before = new Map<string, number>();
      for (let f = 0; f < 60 * 180; f++) {
        h.frame();
        const now = h.sim.simTime;
        if (was !== 'serve' && inside.phase === 'serve') {
          before.clear();
          hit = -1;
          serves++;
        }
        if (was === 'serve' && inside.phase === 'live') hit = now;
        was = inside.phase;
        // from the whistle until four seconds after the serve is hit
        if (inside.phase !== 'serve' && !(inside.phase === 'live' && hit > 0 && now - hit < 4)) continue;
        const front = (match.servingSide === 1 ? match.home : match.away).frontRow();
        for (let a = 0; a < front.length; a++)
          for (let b = a + 1; b < front.length; b++) {
            const [A, B] = [front[a], front[b]];
            const dx = A.pos.x - B.pos.x;
            const was = before.get(`${a}${b}`);
            before.set(`${a}${b}`, dx);
            const atNet = Math.abs(A.pos.z) < 2 && Math.abs(B.pos.z) < 2;
            if (atNet && was !== undefined && was * dx < 0)
              passed.push(`seed ${seed}, ${now.toFixed(1)} s: the ${A.role} and the ${B.role}`);
          }
      }
    }
    expect(serves).toBeGreaterThan(20);
    expect(passed).toEqual([]);
  }, 60_000);
});

describe("the match: the receiving team's order at the serve, by the book: until it is hit (FIVB 7.4, 7.5)", () => {
  type Game = ReturnType<typeof start>;
  /** their serve is whistled: you are a receiver, on your place */
  const receiving = (pos: PositionId, seed = 7) => {
    const g = start(pos, { seed, serve: -1, free: false });
    expect(g.run(8, () => g.inside.phase === 'serve')).toBe(true);
    return g;
  };
  const served = (g: Game) => g.touches.some((t) => t.includes('A serve'));
  const calls = (g: Game, what: string) => g.said.filter((l) => l.includes(what));

  it('a receiver out of order as the serve is hit loses the point, you included: a setter at 1 who has gone to the net early', () => {
    const g = receiving('S');
    // (rotation 1: you are at 1, behind the outside at 2, who passes from 5.8 m)
    g.host.me.place(1.1, 0.8, 0);
    expect(g.run(6, () => served(g))).toBe(true);
    expect(g.match.scoreAway).toBe(1);
    expect(calls(g, 'OUT OF ROTATION').some((l) => l.startsWith('banner'))).toBe(true);
    // and you are told what it was, by the place and the player
    expect(calls(g, 'message You were in front of the outside at 2').length).toBe(1);
  });

  it('before it costs you, you are told: OUT OF ROTATION at the top of the screen and the way back on the hint line, both gone once you are back', () => {
    const g = receiving('S');
    const home = g.match.home.startSpot('receive', 'S');
    expect(g.match.hint()).toMatch(/hold your place/i);
    g.host.me.place(1.1, 0.8, 0);
    g.frame();
    expect(g.said.filter((l) => l.startsWith('topCall')).at(-1)).toBe('topCall OUT OF ROTATION · get behind the outside at 2');
    expect(g.match.hint()).toMatch(/OUT OF ROTATION · get behind the outside at 2/);
    g.host.me.place(home.x, home.z, 0);
    g.frame();
    expect(g.said.filter((l) => l.startsWith('topCall')).at(-1)).toBe('topCall off');
    expect(g.match.hint()).not.toMatch(/OUT OF ROTATION/);
    expect(g.run(6, () => served(g))).toBe(true);
    expect(calls(g, 'OUT OF ROTATION').filter((l) => l.startsWith('banner'))).toEqual([]);
  });

  it('before the whistle too, against where your team-mates will stand: they are still walking to their places, and you are told all the same', () => {
    const g = start('S', { serve: -1, free: false });
    g.run(0.2);
    expect(g.inside.phase).toBe('prepare');
    expect(g.match.hint()).toMatch(/hold your place/i);
    expect(g.said.filter((l) => l.startsWith('topCall OUT OF ROTATION'))).toEqual([]);
    g.host.me.place(1.1, 0.8, 0);
    g.frame();
    expect(g.inside.phase).toBe('prepare');
    expect(g.said.filter((l) => l.startsWith('topCall')).at(-1)).toBe('topCall OUT OF ROTATION · get behind the outside at 2');
    expect(g.match.hint()).toMatch(/OUT OF ROTATION · get behind the outside at 2/);
  });

  it("the passers' call of a jump serve is not lost to it: back in order, Jump serve · step back is up again", () => {
    // (a seed whose first server has a jump serve in mind. At Club about one server in ten has: the
    // first 30 seeds are looked at, where 12 were enough when most serves were jump serves)
    const seed = Array.from({ length: 30 }, (_, i) => i + 1).find(
      (n) => (start('OH', { seed: n, serve: -1, free: false }).inside as unknown as { kindNext: string }).kindNext === 'jump',
    );
    expect(seed).toBeDefined();
    const g = receiving('OH', seed);
    const top = () => g.said.filter((l) => l.startsWith('topCall')).at(-1);
    expect(g.run(4, () => top() === 'topCall Jump serve · step back')).toBe(true);
    const at = { x: g.host.me.pos.x, z: g.host.me.pos.z };
    // (at 2 you are in front of the setter at 1: by the end line you are behind them)
    g.host.me.place(at.x, COURT.halfLength - 0.1, 0);
    g.frame();
    expect(top()).toBe('topCall OUT OF ROTATION · get in front of the setter at 1');
    g.host.me.place(at.x, at.z, 0);
    g.frame();
    expect(top()).toBe('topCall Jump serve · step back');
  });

  it('level with the player beside you is in order: the rule goes by the feet, and the game gives a foot', () => {
    const g = receiving('S');
    const front = g.match.home.players.get('OH1')!;
    g.host.me.place(g.host.me.pos.x, front.pos.z - MATCH.orderFault.slack + 0.05, 0);
    expect(g.run(6, () => served(g))).toBe(true);
    expect(calls(g, 'OUT OF ROTATION')).toEqual([]);
  });

  it('a step back is no fault: the team-mate behind you gives you the room', () => {
    const g = receiving('OH');
    // (rotation 1: you pass at 2, and the setter at 1 waits behind you)
    const setter = g.match.home.players.get('S')!;
    g.host.me.place(g.host.me.pos.x, setter.pos.z + 0.4, 0);
    g.run(1.2);
    expect(setter.pos.z).toBeGreaterThan(g.host.me.pos.z);
    expect(g.run(6, () => served(g))).toBe(true);
    // (the test puts you there in one frame, so the warning is up until the setter has stepped back; no fault is called)
    expect(calls(g, 'OUT OF ROTATION').filter((l) => !l.startsWith('topCall'))).toEqual([]);
  });

  it('but nobody follows you across the court: go to the end line as the outside at 2 and the setter stays within a step of their place, and the fault is yours', () => {
    const g = receiving('OH');
    const setter = g.match.home.players.get('S')!;
    const book = g.match.home.startSpot('receive', 'S');
    g.host.me.place(g.host.me.pos.x, COURT.halfLength - 0.1, 0);
    expect(g.run(6, () => served(g))).toBe(true);
    expect(setter.pos.z - book.z).toBeLessThanOrEqual(MATCH.orderFault.give + 0.05);
    expect(calls(g, 'message You were behind the setter at 1').length).toBe(1);
    expect(g.match.scoreAway).toBe(1);
  });

  it('the hint names the players you stay in order with, by what they are and where: for the setter at 1, behind the outside at 2 and right of the libero at 6', () => {
    const g = receiving('S');
    expect(g.match.hint()).toMatch(/behind the outside at 2 · right of the libero at 6/);
    // (and not once the serve is hit: the order is over)
    expect(g.run(6, () => served(g))).toBe(true);
    expect(g.match.hint()).not.toMatch(/hold your place/i);
  });

  it('no AI receiver is ever out of order, and nobody who stays where they were stood: there is no such call in every rotation, whatever you play, floats and jump serves', () => {
    for (const pos of ['S', 'OH', 'MB', 'OPP', 'L'] as const) {
      const g = start(pos, { seed: 5, serve: -1, free: false });
      for (let i = 0; i < 12; i++) {
        const receiving = g.match.servingSide === -1;
        expect(g.run(14, () => g.inside.phase === 'live' || g.inside.phase === 'dead')).toBe(true);
        expect(calls(g, 'OUT OF ROTATION')).toEqual([]);
        // (a side-out every time: both teams go through their six rotations; your own serve is not waited for)
        g.point(receiving ? 1 : -1);
        if (g.match.servingSide === 1 && g.match.server(1) === g.host.me) g.point(-1);
      }
    }
  }, 60_000);
});

describe('the match: the 2026 trial rule, the receivers may leave their order as the server tosses', () => {
  type Game = ReturnType<typeof start>;
  const receiving = (pos: PositionId, free: boolean, seed = 7) => {
    const g = start(pos, { seed, serve: -1, free });
    expect(g.run(8, () => g.inside.phase === 'serve')).toBe(true);
    return g;
  };
  const tossed = (g: Game) => g.inside.phase === 'serve' && g.sim.ball.active;
  const served = (g: Game) => g.touches.some((t) => t.includes(' serve '));
  const banners = (g: Game, what: string) => g.said.filter((l) => l.startsWith('banner') && l.includes(what));
  const off = (a: Athlete, at: { x: number; z: number }) => Math.hypot(a.pos.x - at.x, a.pos.z - at.z);

  it('it is the rule the match is played by, as a named setting (a trial: it may be withdrawn)', () => {
    expect(MATCH.freeAtToss).toBe(true);
    expect(start('S').match.freeAtToss).toBe(true);
  });

  it('our setter at 1 leaves for the net on the toss, and is well on the way as the serve is hit; by the book it is still on its place then', () => {
    const gone = (free: boolean) => {
      const g = receiving('OH', free);
      const setter = g.match.home.players.get('S')!;
      const place = g.match.home.startSpot('receive', 'S');
      // (until the toss it holds its place either way)
      expect(g.run(6, () => tossed(g))).toBe(true);
      expect(off(setter, place)).toBeLessThan(0.3);
      expect(g.run(6, () => served(g))).toBe(true);
      return place.z - setter.pos.z;
    };
    expect(gone(true)).toBeGreaterThan(1);
    expect(gone(false)).toBeLessThan(0.3);
  });

  it('their setter does too, under our serve: it is not a rule for your team only', () => {
    const g = start('OH', { serve: 1, free: true });
    const setter = g.match.away.players.get('S')!;
    const place = g.match.away.startSpot('receive', 'S');
    expect(g.run(8, () => tossed(g))).toBe(true);
    expect(off(setter, place)).toBeLessThan(0.3);
    expect(g.run(6, () => served(g))).toBe(true);
    // (their side of the net: towards it is towards z = 0 from -z)
    expect(setter.pos.z - place.z).toBeGreaterThan(1);
  });

  it('the passers stay to pass: the two outsides and the libero are on their places as the serve is hit', () => {
    const g = receiving('S', true);
    expect(g.run(8, () => served(g))).toBe(true);
    for (const slot of ['OH1', 'OH2', 'L'] as const) {
      const a = g.match.home.players.get(slot)!;
      // (a step back for a jump serve is theirs to take)
      expect(off(a, g.match.home.startSpot('receive', slot)), slot).toBeLessThan(AI.sit.jumpBack + 0.3);
    }
  });

  it('you may go on the toss: a setter at 1 who runs to the net once the ball is up is not out of rotation', () => {
    const g = receiving('S', true);
    expect(g.run(6, () => tossed(g))).toBe(true);
    g.host.me.place(1.1, 0.8, 0);
    expect(g.run(6, () => served(g))).toBe(true);
    g.run(0.2);
    expect(g.said.filter((l) => l.includes('OUT OF ROTATION'))).toEqual([]);
    expect(g.match.scoreAway).toBe(0);
  });

  it('and not before it: out of order as the ball leaves the hand is the fault, called there and then', () => {
    const g = receiving('S', true);
    g.host.me.place(1.1, 0.8, 0);
    g.frame();
    expect(g.said.filter((l) => l.startsWith('topCall')).at(-1)).toBe('topCall OUT OF ROTATION · get behind the outside at 2');
    expect(g.match.hint()).toMatch(/OUT OF ROTATION · get behind the outside at 2 before their server tosses/);
    expect(g.run(6, () => g.inside.phase === 'dead')).toBe(true);
    expect(banners(g, 'OUT OF ROTATION').length).toBe(1);
    expect(
      g.said.filter((l) =>
        l.startsWith('message You were in front of the outside at 2 · at 1 you stay behind them until their server tosses'),
      ).length,
    ).toBe(1);
    expect(g.match.scoreAway).toBe(1);
    // (the serve is not hit: the whistle has gone)
    expect(served(g)).toBe(false);
  });

  it('the hint says until when: hold your place until their server tosses, and nothing of it once the ball is up', () => {
    const g = receiving('S', true);
    expect(g.match.hint()).toMatch(/Hold your place until their server tosses: behind the outside at 2 · right of the libero at 6/);
    expect(g.run(6, () => tossed(g))).toBe(true);
    g.frame();
    expect(g.match.hint()).not.toMatch(/hold your place/i);
  });

  it('once the ball is up no team-mate keeps its side of you: the outside you ran past stays where it passes from', () => {
    const g = receiving('S', true);
    const outside = g.match.home.players.get('OH1')!;
    const place = g.match.home.startSpot('receive', 'OH1');
    expect(g.run(6, () => tossed(g))).toBe(true);
    g.host.me.place(place.x + 1, place.z - 0.5, 0);
    // (one who means to take a float with the hands steps up for it: this one means to pass it)
    const pass = () => void (g.match.home.brains.get(outside)!.high = false);
    expect(g.run(6, () => served(g), pass)).toBe(true);
    expect(outside.pos.z).toBeGreaterThan(place.z - 0.3);
  });

  it('nobody who stays where they were stood is called, in every rotation and whatever you play', () => {
    for (const pos of ['S', 'OH', 'MB', 'OPP', 'L'] as const) {
      const g = start(pos, { seed: 5, serve: -1, free: true });
      for (let i = 0; i < 12; i++) {
        const receiving = g.match.servingSide === -1;
        expect(g.run(14, () => g.inside.phase === 'live' || g.inside.phase === 'dead')).toBe(true);
        expect(g.said.filter((l) => l.includes('OUT OF ROTATION'))).toEqual([]);
        g.point(receiving ? 1 : -1);
        if (g.match.servingSide === 1 && g.match.server(1) === g.host.me) g.point(-1);
      }
    }
  }, 60_000);
});

describe('the match: an AI server hits the serve it tosses', () => {
  it("nobody runs past their own toss, whoever serves: no AI serve is taken again in five minutes each of three matches or more, the middles' jump serves among them", () => {
    // (a middle who had run inside as a hitter, a shoot or a back 1, kept that run's speed through
    // the plant of the next jump serve and flew past the toss: seed 3 at 157 s, seed 11 at 282 s,
    // and each serve after it. The ball came down untouched and the serve was taken again)
    const again: string[] = [];
    const jumps = { MB: 0, others: 0 };
    // (three matches, and more until six jump serves of a middle are in them: how many a match holds
    // moves with every change to the play. Two matches held enough until the opposite went round the
    // back with its setter at 1, three until the libero stayed out of the pipe, #186)
    const seeds = [3, 11, 5, 7, 13, 17, 19, 23];
    for (const [i, seed] of seeds.entries()) {
      if (i >= 3 && jumps.MB > 5 && jumps.others > 5) break;
      const g = start('L', { seed });
      const inside = g.inside as unknown as Inside & { kindNext: string };
      let was = inside.phase;
      for (let f = 0; f < 60 * 300 && !g.match.match.over; f++) {
        g.frame();
        const now = inside.phase;
        if (was === 'serve' && now !== 'serve') {
          const server = g.match.server(g.match.servingSide);
          if (now !== 'live') again.push(`seed ${seed}, ${(f / 60).toFixed(0)} s: the ${server.role}`);
          else if (inside.kindNext === 'jump') jumps[server.role === 'MB' ? 'MB' : 'others']++;
        }
        was = now;
      }
    }
    expect(again).toEqual([]);
    expect(jumps.MB).toBeGreaterThan(5);
    expect(jumps.others).toBeGreaterThan(5);
  }, 120_000);
});

describe('the match: your dump as the setter (issue #186)', () => {
  it('a second ball sent over with no set before it (your dump) does not send the team back to the cover of an attack long over, with a player in it who has since gone off for the libero: the game goes on', () => {
    const g = start('S', { serve: -1 });
    const home = g.match.home;
    const cover = home as unknown as { coverSpots: { a: Athlete }[] };
    // a rally of ours with a set in it: the team covers its hitter, the front-row middle with them
    const covering = () => cover.coverSpots.find((c) => c.a.role === 'MB')?.a;
    g.run(300, () => !!covering());
    const mb = covering();
    expect(mb, 'a middle of ours covered a hitter').toBeTruthy();
    // side-outs until that middle is off the court for the libero
    for (let i = 0; i < 12 && g.match.benched(1) !== mb; i++) {
      g.point(1);
      g.point(-1);
    }
    expect(g.match.benched(1)).toBe(mb);
    // their serve is passed: our first ball is in the air on our side
    const ours = () => {
      const lt = g.sim.ball.lastTouch;
      return g.inside.phase === 'live' && home.touches === 1 && lt?.side === 1 && lt.athlete !== g.host.me && g.sim.ball.pos.z > 0.5;
    };
    g.run(300, ours);
    expect(ours()).toBe(true);
    // you send it over on the second touch: the contact system reports your dump as a tip
    g.sim.ball.lastTouch = { athlete: g.host.me, kind: 'tip', t: g.sim.simTime, side: 1 };
    expect(() => g.run(0.2)).not.toThrow();
    // and nobody of ours runs to a hitter's cover: there was no set to cover
    for (const [a, b] of home.brains) expect(b.job, `${a.role}'s job`).not.toBe('cover');
  });

  /** you are the setter (at 4 in the front row, or at 1), their serve is passed and the second ball is yours; `strip()` is the call strip as the HUD is given it */
  const yourSet = (front: boolean) => {
    const g = start('S', { serve: -1 });
    // three side-outs of ours bring the setter to 4; then they win one, and serve
    for (let i = 0; front && i < 3; i++) {
      g.point(1);
      g.point(-1);
    }
    expect(g.match.rotation(1).setterFront).toBe(front);
    let sheet: CallSheetView | null = null;
    g.host.hud.setCallSheet = (v) => (sheet = v);
    for (let i = 0; i < 8 && !g.match.userSetsNext(); i++) {
      g.run(40, () => g.match.userSetsNext() || (g.inside.phase === 'dead' && g.inside.t > 0.5));
      if (!g.match.userSetsNext()) g.point(-1);
    }
    expect(g.match.userSetsNext()).toBe(true);
    const strip = () => {
      g.match.frame(1 / 60);
      return Object.fromEntries(sheet!.items.map((i) => [i.id, i])) as Record<SetPick, CallSheetView['items'][number]>;
    };
    return { ...g, strip };
  };

  it('with you at 1 on their serve the call strip says who is at each pin: the opposite on the left pin’s key, the outside at 2 on the right’s; with you at 4 each at their own', () => {
    let s = yourSet(false).strip();
    expect([s.OH.who, s.OPP.who]).toEqual(['OPP', 'OH']);
    s = yourSet(true).strip();
    expect([s.OH.who, s.OPP.who]).toEqual(['OH', 'OPP']);
  });

  it('in the front row the line under the score names the dump with your other keys while the ball is yours to set, as the Setter Drill does; in the back row there is none to name', () => {
    expect(yourSet(true).match.hint()).toMatch(/<kbd>5<\/kbd> dump/);
    const back = yourSet(false).match.hint();
    expect(back).toMatch(/Your set/);
    expect(back).not.toMatch(/dump/i);
  });

  it('the call strip does not light a dump that is not on: too far off the net your pick is dimmed and the strip lights the outside, where the ball will go; back at the net the dump is lit', () => {
    const g = yourSet(true);
    g.seat.intent.keys.push('Digit5');
    // 3 m off the net: further than a dump is on from (`CONTACT.dump.maxOff`)
    g.host.me.place(1, CONTACT.dump.maxOff + 1.4, Math.PI / 2);
    let s = g.strip();
    expect(s.DUMP.picked).toBe(true);
    expect([s.DUMP.off, s.DUMP.lit, s.OH.lit]).toEqual([true, false, true]);
    // (and still so once a team-mate is to take the second ball, here at your call for help: the pass is in the air, and the hands are yours if you get there)
    g.seat.intent.keys.push('KeyH');
    g.run(0.1);
    s = g.strip();
    expect(g.match.userSetsNext()).toBe(false);
    expect(g.match.home.touches).toBe(1);
    expect([s.DUMP.off, s.DUMP.lit, s.OH.lit]).toEqual([true, false, true]);
    // the ball goes where the strip says: to the outside
    expect(g.match.setOptions(g.host.me).some((o) => o.dump)).toBe(false);
    g.host.me.place(1, 0.8, Math.PI / 2);
    s = g.strip();
    expect([s.DUMP.off, s.DUMP.lit, s.OH.lit]).toEqual([false, true, false]);
    expect(g.match.setOptions(g.host.me).some((o) => o.dump)).toBe(true);
  });

  it('once the match is over the call strip is put away, your dump chip with it: there is no ball left to call; the next match brings it back', () => {
    const g = start('S', { serve: -1 });
    const sheets: (CallSheetView | null)[] = [];
    g.host.hud.setCallSheet = (v) => sheets.push(v);
    // (three side-outs of ours bring the setter to the front row: the strip has five chips, the dump the fifth)
    for (let i = 0; i < 3; i++) {
      g.point(1);
      g.point(-1);
    }
    g.match.frame(1 / 60);
    expect(sheets.at(-1)?.items.map((i) => i.id)).toContain('DUMP');
    for (let i = 0; i < 60 && !g.match.finished(); i++) g.point(-1);
    expect(g.match.finished()).toBe(true);
    expect(g.match.hint()).toMatch(/MATCH OVER/);
    g.match.frame(1 / 60);
    expect(sheets.at(-1)).toBeNull();
    // N: another match, and the strip is yours again
    g.match.newMatch(-1);
    g.match.frame(1 / 60);
    expect(sheets.at(-1)?.items.length).toBeGreaterThan(0);
  });
});

describe('the match: a flashback (X, #62) takes the match back with the play', () => {
  type Game = ReturnType<typeof start>;
  /** the moment kept nearest to `ago` s back, picked on the slider: it lands there in the next step */
  const rewind = (g: Game, ago: number) => {
    const want = g.sim.simTime - ago;
    const to = g.match.tapeMoments().reduce((b, m) => (Math.abs(m - want) < Math.abs(b - want) ? m : b));
    g.match.rewindTo(to);
    g.frame();
    return to;
  };
  /** the match as the end screen and the score line count it, and everyone where they are */
  const state = (g: Game) => {
    const m = g.match;
    return JSON.stringify({
      score: [m.scoreHome, m.scoreAway, m.servingSide],
      sets: [m.match.setsHome, m.match.setsAway, m.match.sets],
      turns: [m.rotation(1).turns, m.rotation(-1).turns],
      off: [m.benched(1).role, m.benched(-1).role],
      pins: [m.home.pinsSwapped, m.away.pinsSwapped],
      ends: m.ends,
      stats: m.stats,
      at: g.sim.athletes.map((a) => `${a.pos.x.toFixed(6)},${a.pos.z.toFixed(6)}`).join(' '),
      ball: [g.sim.ball.pos.x, g.sim.ball.pos.y, g.sim.ball.pos.z].map((v) => v.toFixed(6)),
    });
  };

  it('a point played since the moment picked is taken back, and the match plays on from there exactly as it did: the score, the rotations, who is off, the pins swapped and your numbers', () => {
    const g = start('S');
    // every step: the match as it stands, against the first time that moment was played
    const at = new Map<string, string>();
    let same = 0;
    const step = g.match.step.bind(g.match);
    g.match.step = (dt) => {
      step(dt);
      const key = g.sim.simTime.toFixed(4);
      const now = state(g);
      const was = at.get(key);
      if (was !== undefined) {
        expect(now).toBe(was);
        same++;
      }
      at.set(key, now);
    };
    // two points played, then two seconds more: the second point is on the tape
    const points = () => g.match.match.home + g.match.match.away + 25 * g.match.match.sets.length;
    expect(g.run(120, () => points() >= 2)).toBe(true);
    const before = { home: g.match.scoreHome, away: g.match.scoreAway, turns: g.match.rotation(1).turns + g.match.rotation(-1).turns };
    g.run(2);
    const t = g.sim.simTime;
    rewind(g, 5);
    expect(g.said).toContain('flashback taken 1');
    expect(points()).toBe(1);
    // (a side-out rotates the team that won it: that turn is taken back with the point, or there was none)
    expect(g.match.rotation(1).turns + g.match.rotation(-1).turns).toBeLessThanOrEqual(before.turns);
    expect(g.match.scoreHome + g.match.scoreAway).toBe(before.home + before.away - 1);
    same = 0;
    while (g.sim.simTime < t) g.frame();
    expect(same).toBeGreaterThan(500);
  }, 120_000);

  it('back across a change of ends, the hall turns back with the set point that brought it', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    const ends: number[] = [];
    const events = g.host.events as { emit: (type: string, e?: unknown) => void };
    const emit = events.emit.bind(events);
    events.emit = (type, e) => {
      if (type === 'changeEnds') ends.push((e as { ends: number }).ends);
      emit(type, e);
    };
    for (let i = 0; i < 24; i++) g.point(1);
    g.run(3);
    // the set point: the set is ours, and the next ball is served with the hall turned
    g.point(1);
    expect(g.match.match.setsHome).toBe(1);
    expect(g.match.ends).toBe(-1);
    expect(g.sim.refSide).toBe(-1);
    g.run(2);
    rewind(g, 3.5);
    expect(g.match.match.setsHome).toBe(0);
    expect([g.match.scoreHome, g.match.scoreAway]).toEqual([24, 0]);
    expect(g.match.ends).toBe(1);
    expect(g.sim.refSide).toBe(1);
    // (on the screen too: the hall is turned back as the game goes back)
    expect(ends.at(-1)).toBe(1);
  }, 60_000);

  it('a set point goes on the tape with the score that won the set, not the 0 : 0 of the next: the slider says the score goes back to 24 : 0', () => {
    const g = start('OH', { bestOf: 3, serve: 1 });
    const points: { won: boolean; home: number; away: number }[] = [];
    const events = g.host.events as { emit: (type: string, e?: unknown) => void };
    const emit = events.emit.bind(events);
    events.emit = (type, e) => {
      if (type === 'point') points.push(e as (typeof points)[number]);
      emit(type, e);
    };
    for (let i = 0; i < 24; i++) g.point(1);
    expect(points.at(-1)).toEqual({ won: true, home: 24, away: 0 });
    g.run(3);
    g.point(1);
    expect(g.match.match.setsHome).toBe(1);
    expect([g.match.scoreHome, g.match.scoreAway]).toEqual([0, 0]);
    // (the slider's line takes the point back from this: `scoreAt`, src/fx/tapeMarks.ts)
    expect(points.at(-1)).toEqual({ won: true, home: 25, away: 0 });
  }, 60_000);

  it('a new match starts with nothing on the tape: X does not go back into the one that is over', () => {
    const g = start('OH', { serve: 1 });
    for (let i = 0; i < 24; i++) g.point(1);
    g.run(3);
    g.point(1);
    expect(g.match.finished()).toBe(true);
    expect(g.match.tapeMoments().length).toBeGreaterThan(0);
    const n = g.said.length;
    g.match.restartRep();
    expect(g.match.finished()).toBe(false);
    expect(g.match.tapeMoments()).toEqual([]);
    // (and the count in the corner starts again)
    expect(g.said.slice(n)).toContain('flashback 0');
  });
});
