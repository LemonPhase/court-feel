import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COURT, MATCH, type PositionId, type Settings } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import type { Touch } from '../src/game/ballEntity';
import type { ContactEvent } from '../src/game/contact';
import type { OutcomeKind } from '../src/game/judge';
import { GRADES, reviewOf, SKILLS, type GradeCount, type MatchReport, type MatchStats, type Skill } from '../src/game/matchStats';
import { Match } from '../src/game/modes/match';
import { idleIntent } from '../src/game/intent';
import { ratePass } from '../src/game/modes/receiveDrill';
import { SETTER_TARGET } from '../src/game/plays';
import type { Slot } from '../src/game/rotation';
import { solveApex } from '../src/physics/solve';
import { headlessGame, type HeadlessOptions } from './headlessGame';

type Side = 1 | -1;

/** what a test reaches into: the point's end, the phase, and the next ball's set-up */
interface Inside {
  endPoint(winner: Side): void;
  prepare(): void;
  phase: string;
  t: number;
}

/**
 * A match with the player in `pos`, and the hands to play its points by: each touch is given to
 * the match as the simulation gives it (the ball's last touch, the judge's count of the team's
 * hits, then the touch as the contact system reports it), and the ball is called down as the judge
 * calls it. Whose serve it is, who is in which row and what the score does are the match's own.
 */
function start(pos: PositionId, opts: { seed?: number; bestOf?: 1 | 3 | 5; serve?: Side; game?: HeadlessOptions } = {}) {
  const h = headlessGame('match', pos, opts.seed ?? 7, opts.game);
  const match = h.mode as Match;
  (h.host.settings as Settings).bestOf = opts.bestOf ?? 1;
  match.newMatch(opts.serve ?? -1);
  const inside = match as unknown as Inside;
  const me = h.host.me;
  const ball = h.sim.ball;
  const of = (side: Side, slot: Slot): Athlete => (side === 1 ? match.home : match.away).players.get(slot)!;
  /** `a` touches the ball: seen by the judge and the match as a touch in play is */
  const play = (a: Athlete, kind: Touch['kind'], extra: Partial<ContactEvent> = {}): void => {
    ball.lastTouch = { athlete: a, kind, t: h.sim.simTime, side: a.side };
    h.sim.judge.see(ball);
    const ev = { athlete: a, kind, grade: 'Good', speed: 10, point: new THREE.Vector3(a.pos.x, 1, a.pos.z), ...extra };
    match.onContact(ev as ContactEvent);
  };
  /**
   * `a` swings and finds no ball: reported as the contact system reports it, to the simulation
   * (`emitContact`), which tells the match of a miss and not of a touch
   */
  const whiff = (a: Athlete): void =>
    (h.sim as unknown as { touched(ev: ContactEvent): void }).touched({
      athlete: a,
      kind: 'spike',
      grade: 'Miss',
      speed: 0,
      point: new THREE.Vector3(),
    } as ContactEvent);
  /** an AI setter's set: on the ball and in the judge's count, and reported to no drill */
  const aiSet = (a: Athlete): void => {
    ball.lastTouch = { athlete: a, kind: 'set', t: h.sim.simTime, side: a.side };
    h.sim.judge.see(ball);
  };
  /** the serve of the point now on is hit by whoever's turn it is (yours when it is your turn) */
  const serve = (extra: Partial<ContactEvent> = {}): Athlete => {
    inside.phase = 'serve';
    const a = match.server(match.servingSide);
    play(a, 'serve', extra);
    return a;
  };
  /** the judge's call: the ball is down in `side`'s court, or out (`kind`) on `side`'s half */
  const down = (side: Side, kind: OutcomeKind = 'in', netTouch = false): void => {
    const last = ball.lastTouch!.side as Side;
    const winner = kind === 'in' ? (-side as Side) : (-last as Side);
    match.onOutcome({ kind, side, x: 0, z: 3 * side, winner, netTouch });
    h.sim.judge.disarm();
    if (!match.match.over) inside.prepare();
  };
  /** `side` wins a point nobody of interest touched: their serve or ours is hit and called */
  const point = (side: Side): void => {
    inside.endPoint(side);
    if (!match.match.over) inside.prepare();
  };
  const run = (seconds: number, until?: () => boolean): boolean => {
    for (let f = 0; f < seconds * 60; f++) {
      h.frame();
      if (until?.()) return true;
    }
    return false;
  };
  return { ...h, match, inside, me, ball, of, play, whiff, aiSet, serve, down, point, run, stats: (): MatchStats => match.stats };
}

const total = (c: GradeCount): number => GRADES.reduce((n, g) => n + c[g], 0);

describe("the match's numbers: your serve", () => {
  it('an ace you serve is counted as your ace and as one serve', () => {
    const g = start('S', { serve: 1 });
    expect(g.serve({ speed: 21 })).toBe(g.me);
    g.down(-1);
    expect(g.match.scoreHome).toBe(1);
    expect(g.said.some((s) => s.includes('ACE'))).toBe(true);
    expect(g.stats().serve).toEqual({ serves: 1, aces: 1, errors: 0, fastest: 21 });
  });

  it('a serve their passer shanks is an ace too, as the Serve Drill charts a shank: the referee’s call is an ace, and the ace is the server’s', () => {
    const g = start('S', { serve: 1 });
    g.serve();
    g.play(g.of(-1, 'L'), 'pass');
    g.down(-1, 'out');
    expect(g.match.scoreHome).toBe(1);
    expect(g.stats().serve).toMatchObject({ serves: 1, aces: 1, errors: 0 });
  });

  it('a serve into the net, a serve out and a foot fault are each a serve and a serve error', () => {
    const g = start('S', { serve: 1 });
    g.serve();
    g.down(1, 'in', true);
    expect(g.said.some((s) => s.includes('SERVE IN THE NET'))).toBe(true);
    expect(g.stats().serve).toMatchObject({ serves: 1, aces: 0, errors: 1 });
    // (we win the serve back with the same player still to serve: a side-out by them, then by us, turns us)
    const again = start('S', { serve: 1 });
    again.serve();
    again.down(-1, 'out');
    expect(again.stats().serve).toMatchObject({ serves: 1, aces: 0, errors: 1 });
    const foot = start('S', { serve: 1 });
    foot.serve({ footFault: true });
    expect(foot.match.scoreAway).toBe(1);
    expect(foot.stats().serve).toMatchObject({ serves: 1, aces: 0, errors: 1 });
  });

  it('a turn to serve that ends with no serve hit is a serve and a serve error: the eight seconds, a toss not hit', () => {
    const g = start('S', { serve: 1 });
    g.run(MATCH.serveClock + 4, () => g.match.scoreAway === 1);
    expect(g.said.some((s) => s.includes('8 SECONDS'))).toBe(true);
    expect(g.stats().serve).toEqual({ serves: 1, aces: 0, errors: 1, fastest: 0 });
  });

  it('a serve they pass and play on is a serve and nothing more, whoever wins the rally', () => {
    const g = start('S', { serve: 1 });
    g.serve();
    g.play(g.of(-1, 'L'), 'pass');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    g.down(1);
    expect(g.match.scoreAway).toBe(1);
    expect(g.stats().serve).toMatchObject({ serves: 1, aces: 0, errors: 0 });
  });

  it('the fastest serve is the fastest of them, in m/s', () => {
    const g = start('S', { serve: 1 });
    g.serve({ speed: 17 });
    g.down(-1);
    g.serve({ speed: 24.5 });
    g.down(-1);
    g.serve({ speed: 19 });
    g.down(-1);
    expect(g.stats().serve).toMatchObject({ serves: 3, aces: 3, fastest: 24.5 });
  });

  it("a team-mate's serve is not yours, and neither is theirs", () => {
    const g = start('OH', { serve: 1 });
    expect(g.serve()).not.toBe(g.me);
    g.down(-1);
    g.point(-1);
    g.serve();
    g.down(1);
    expect(g.stats().serve).toEqual({ serves: 0, aces: 0, errors: 0, fastest: 0 });
  });
});

describe("the match's numbers: your attack", () => {
  /** their serve is passed and set by your team-mates: the ball is yours to hit */
  const set = (pos: PositionId = 'OH') => {
    const g = start(pos, { serve: -1 });
    g.serve();
    g.play(g.of(1, 'L'), 'pass');
    g.aiSet(g.of(1, 'S'));
    return g;
  };

  it('a spike of yours that comes down in their court is a kill, and one swing', () => {
    const g = set();
    g.play(g.me, 'spike', { speed: 26 });
    g.down(-1);
    expect(g.said.some((s) => s.includes('YOUR KILL'))).toBe(true);
    expect(g.stats().attack).toEqual({ swings: 1, kills: 1, errors: 0, blocked: 0, fastest: 26 });
  });

  it('a spike of yours that lands out is an attack error, and so is one into the net', () => {
    const g = set();
    g.play(g.me, 'spike');
    g.down(-1, 'out');
    expect(g.match.scoreAway).toBe(1);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 1, blocked: 0 });
    const net = set();
    net.play(net.me, 'spike');
    net.down(1, 'in', true);
    expect(net.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 1, blocked: 0 });
  });

  it('a spike their block puts down on your floor is blocked, not an error', () => {
    const g = set();
    g.play(g.me, 'spike');
    g.play(g.of(-1, 'MB'), 'block');
    g.down(1);
    expect(g.said.some((s) => s.includes('BLOCKED'))).toBe(true);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 0, blocked: 1 });
  });

  it('a spike off their block and out is a kill: the referee calls BLOCK OUT, a scorer gives it to the hitter', () => {
    const g = set();
    g.play(g.me, 'spike');
    g.play(g.of(-1, 'MB'), 'block');
    g.down(-1, 'out');
    expect(g.match.scoreHome).toBe(1);
    expect(g.said.some((s) => s.includes('YOUR KILL'))).toBe(false);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 1, errors: 0, blocked: 0 });
  });

  it('a spike they dig once and cannot keep up is a kill; one they dig and set is in play, whatever comes of it', () => {
    const g = set();
    g.play(g.me, 'spike');
    g.play(g.of(-1, 'L'), 'dig');
    g.down(-1);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 1 });
    const on = set();
    on.play(on.me, 'spike');
    on.play(on.of(-1, 'L'), 'dig');
    on.aiSet(on.of(-1, 'S'));
    // (their set comes down on their own floor: our point, and no kill of yours)
    on.down(-1);
    expect(on.match.scoreHome).toBe(1);
    expect(on.stats().attack).toEqual({ swings: 1, kills: 0, errors: 0, blocked: 0, fastest: 10 });
  });

  it('a blocked spike your team covers is a swing and nothing more', () => {
    const g = set();
    g.play(g.me, 'spike');
    g.play(g.of(-1, 'MB'), 'block');
    g.play(g.of(1, 'L'), 'dig');
    g.down(1);
    expect(g.match.scoreAway).toBe(1);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 0, blocked: 0 });
  });

  it('a swing that finds no ball is no swing: it is a Miss in your timing, and the ball that drops is nobody’s attack error', () => {
    const g = set();
    g.whiff(g.me);
    g.down(1);
    expect(g.stats().attack).toEqual({ swings: 0, kills: 0, errors: 0, blocked: 0, fastest: 0 });
    expect(g.stats().timing.attack.Miss).toBe(1);
  });

  it('a tip counts as a swing, and a back-row attack called on you is an attack error', () => {
    const g = set();
    g.play(g.me, 'tip', { speed: 6 });
    g.down(-1);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 1 });
    // the outside who started at 2 is in the back row after one turn of the team
    const back = start('OH', { serve: -1 });
    back.point(1);
    back.point(-1);
    back.serve();
    back.play(back.of(1, 'L'), 'pass');
    back.aiSet(back.of(1, 'S'));
    back.me.place(0, 2, 0);
    back.play(back.me, 'spike', { point: new THREE.Vector3(0, COURT.netHeightMen + 0.6, 2) });
    expect(back.said.some((s) => s.includes('BACK-ROW ATTACK'))).toBe(true);
    expect(back.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 1 });
  });

  it("a team-mate's kill is not yours", () => {
    const g = set();
    g.play(g.of(1, 'OPP'), 'spike');
    g.down(-1);
    expect(g.match.scoreHome).toBe(1);
    expect(g.stats().attack.swings).toBe(0);
    expect(g.stats().attack.kills).toBe(0);
  });
});

describe("the match's numbers: your pass and your dig", () => {
  /** you pass the ball from where you stand to (`x`, `z`), as the setter's target is given */
  const passTo = (g: ReturnType<typeof start>, x: number, z: number): number => {
    const from = { x: g.me.pos.x, y: 0.9, z: g.me.pos.z };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x, y: 2.35, z }, 5, { x: 0, y: 0, z: 0 }, v);
    g.ball.launch(from, v, { x: 0, y: 0, z: 0 }, 0, g.sim.simTime);
    const rating = ratePass(g.host, 1).rating;
    g.play(g.me, 'pass');
    return rating;
  };

  it('a pass of their serve is rated as the Serve Drill rates it: 3 on the setter, less the further off', () => {
    const g = start('OH', { serve: -1 });
    g.serve();
    expect(passTo(g, SETTER_TARGET.x, SETTER_TARGET.z)).toBe(3);
    // (each ball is then lost, so they serve again)
    g.down(1);
    g.serve();
    expect(passTo(g, SETTER_TARGET.x - 1.5, SETTER_TARGET.z + 0.5)).toBe(2);
    g.down(1);
    g.serve();
    expect(passTo(g, -4, 7)).toBe(1);
    g.down(1);
    g.serve();
    // over the net: nobody of ours can play it
    expect(passTo(g, 0, -3)).toBe(0);
    g.down(-1);
    expect(g.stats().pass.ratings).toEqual([3, 2, 1, 0]);
    expect(g.stats().dig.digs).toBe(0);
  });

  it('only their serve is a pass: your first touch of their attack is a dig, and a free ball is neither', () => {
    const g = start('OH', { serve: -1 });
    g.serve();
    g.play(g.of(1, 'L'), 'pass');
    g.aiSet(g.of(1, 'S'));
    g.play(g.of(1, 'OPP'), 'spike');
    g.play(g.of(-1, 'L'), 'dig');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    g.play(g.me, 'dig');
    g.aiSet(g.of(1, 'S'));
    g.play(g.of(1, 'OPP'), 'tip');
    // (they send it back with a platform: a free ball)
    g.play(g.of(-1, 'L'), 'dig');
    g.play(g.of(-1, 'OH2'), 'free');
    g.play(g.me, 'pass');
    g.down(1);
    expect(g.stats().pass.ratings).toEqual([]);
    expect(g.stats().dig).toEqual({ digs: 1, lost: 0 });
    // (both went into the timing of the platform all the same)
    expect(total(g.stats().timing.pass)).toBe(2);
  });

  it("a ball they attacked that comes off your own team's block is still a dig; your second touch of a rally is none", () => {
    const g = start('L', { serve: -1 });
    g.serve();
    g.play(g.of(1, 'OH1'), 'pass');
    // (the setter cannot get there: the second ball is yours, and it is no dig)
    g.play(g.me, 'pass');
    g.play(g.of(1, 'OPP'), 'spike');
    g.play(g.of(-1, 'L'), 'dig');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    g.play(g.of(1, 'MB'), 'block');
    g.play(g.me, 'dig');
    g.play(g.of(1, 'OH1'), 'free');
    g.down(-1);
    expect(g.stats().dig).toEqual({ digs: 1, lost: 0 });
  });

  it('a dig nobody plays after you, on a point they win, is lost; the others were kept in play', () => {
    const g = start('L', { serve: -1 });
    g.serve();
    g.play(g.of(1, 'OH1'), 'pass');
    g.aiSet(g.of(1, 'S'));
    g.play(g.of(1, 'OPP'), 'spike');
    g.play(g.of(-1, 'L'), 'dig');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    g.play(g.me, 'dig', { grade: 'Late' });
    g.down(1, 'out');
    expect(g.match.scoreAway).toBe(1);
    expect(g.stats().dig).toEqual({ digs: 1, lost: 1 });
  });
});

describe("the match's numbers: your block", () => {
  /** their attack is on its way: our serve was passed and set */
  const attacked = (pos: PositionId = 'MB') => {
    const g = start(pos, { serve: 1 });
    g.serve();
    g.play(g.of(-1, 'L'), 'pass');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    return g;
  };

  it('a block that puts the ball on their floor is a stuff, and a touch', () => {
    const g = attacked();
    g.play(g.me, 'block');
    g.down(-1);
    expect(g.said.some((s) => s.includes('BLOCKED'))).toBe(true);
    expect(g.stats().block).toEqual({ touches: 1, stuffs: 1, lost: 0 });
  });

  it('a touch your team plays on is a touch and nothing more; one that goes off your hands and out is lost', () => {
    const g = attacked();
    g.play(g.me, 'block');
    g.play(g.of(1, 'L'), 'dig');
    g.down(1);
    expect(g.stats().block).toEqual({ touches: 1, stuffs: 0, lost: 0 });
    const out = attacked();
    out.play(out.me, 'block');
    out.down(1, 'out');
    expect(out.match.scoreAway).toBe(1);
    expect(out.stats().block).toEqual({ touches: 1, stuffs: 0, lost: 1 });
  });

  it("a team-mate's hands on the same block do not take your stuff away", () => {
    const g = attacked();
    g.play(g.me, 'block');
    g.play(g.of(1, 'OPP'), 'block');
    g.down(-1);
    expect(g.stats().block).toEqual({ touches: 1, stuffs: 1, lost: 0 });
  });
});

describe("the match's numbers: your sets", () => {
  /** their serve is passed to you */
  const passed = () => {
    const g = start('S', { serve: -1 });
    g.serve();
    g.play(g.of(1, 'L'), 'pass');
    return g;
  };

  it('a set released in the green is a GREEN set; a kill off it is counted to the set', () => {
    const g = passed();
    g.play(g.me, 'set', { grade: 'Perfect' });
    g.play(g.of(1, 'OH1'), 'spike');
    g.down(-1);
    expect(g.stats().set).toEqual({ sets: 1, green: 1, lifts: 0, kills: 1 });
    // (the kill is the hitter's: no swing of yours)
    expect(g.stats().attack.swings).toBe(0);
  });

  it('a set that is not in the green is a set; a hitter who is dug and played on gives it no kill', () => {
    const g = passed();
    g.play(g.me, 'set', { grade: 'Late' });
    g.play(g.of(1, 'OH1'), 'spike');
    g.play(g.of(-1, 'L'), 'dig');
    g.aiSet(g.of(-1, 'S'));
    g.down(-1);
    expect(g.stats().set).toEqual({ sets: 1, green: 0, lifts: 0, kills: 0 });
  });

  it('a set held into a lift is a set and a lift, and a Miss in your timing', () => {
    const g = passed();
    g.play(g.me, 'set', { grade: 'Miss', fault: 'lift', speed: 0 });
    expect(g.match.scoreAway).toBe(1);
    expect(g.stats().set).toEqual({ sets: 1, green: 0, lifts: 1, kills: 0 });
    expect(g.stats().timing.set.Miss).toBe(1);
  });
});

describe("the match's numbers: your timing", () => {
  it('Hit clicked in a rally with the ball nowhere near you: each swing that finds no ball is a Miss of your attack in your timing, and enough of them are what the end screen says to work on', () => {
    // (the game reports a swing that finds no ball to the drill as a miss, not a touch: the tally hears of it all the same)
    let misses = 0;
    const g = start('OH', { serve: -1, game: { watch: { contact: (ev) => void (ev.athlete.isUser && ev.grade === 'Miss' && misses++) } } });
    expect(g.run(6, () => g.inside.phase === 'live')).toBe(true);
    for (let f = 0; f < 20 * 60 && misses < MATCH.review.minTouches; f++) {
      const far = Math.hypot(g.ball.pos.x - g.me.pos.x, g.ball.pos.z - g.me.pos.z) > 4;
      const click = far && f % 45 === 0;
      g.frame({ ...idleIntent(), pressed: click ? ['attack'] : [], held: click ? ['attack'] : [] });
      g.frame({ ...idleIntent(), released: click ? ['attack'] : [] });
    }
    expect(misses).toBe(MATCH.review.minTouches);
    const t = g.stats().timing;
    expect(t.attack).toEqual({ Perfect: 0, Good: 0, Early: 0, Late: 0, Miss: misses });
    expect(g.stats().attack.swings).toBe(0);
    expect(reviewOf(t)).toEqual({ say: 'work', skill: 'attack', n: misses, off: misses, most: 'Miss' });
  }, 60_000);

  it('every graded touch of yours is counted once, by skill and by grade: nobody else’s is', () => {
    const g = start('OH', { serve: -1 });
    g.serve();
    g.play(g.me, 'pass', { grade: 'Perfect' });
    g.aiSet(g.of(1, 'S'));
    g.play(g.me, 'spike', { grade: 'Early' });
    g.play(g.of(-1, 'L'), 'dig', { grade: 'Late' });
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike', { grade: 'Perfect' });
    g.play(g.me, 'block', { grade: 'Late' });
    g.play(g.me, 'dig', { grade: 'Good' });
    g.down(1);
    const t = g.stats().timing;
    expect(t.pass).toEqual({ Perfect: 1, Good: 1, Early: 0, Late: 0, Miss: 0 });
    expect(t.attack).toEqual({ Perfect: 0, Good: 0, Early: 1, Late: 0, Miss: 0 });
    expect(t.block).toEqual({ Perfect: 0, Good: 0, Early: 0, Late: 1, Miss: 0 });
    expect(total(t.serve) + total(t.set)).toBe(0);
  });

  it('a swing at your own toss that finds no ball is a Miss of your serve, not of your attack', () => {
    const g = start('S', { serve: 1 });
    g.run(4, () => g.inside.phase === 'serve');
    g.whiff(g.me);
    expect(g.stats().timing.serve.Miss).toBe(1);
    expect(total(g.stats().timing.attack)).toBe(0);
  });
});

describe("the match's numbers: a rally served again (N)", () => {
  // N in the middle of a rally serves it again, with no point: nothing of the rally that was left
  // is still deciding a point, so nothing of it is counted on the next one

  it('your spike, then N: their next serve into the net is their error, not your kill', () => {
    const g = start('OH', { serve: -1 });
    g.serve();
    g.play(g.of(1, 'L'), 'pass');
    g.aiSet(g.of(1, 'S'));
    g.play(g.me, 'spike', { speed: 20 });
    g.match.restartRep();
    expect(g.match.scoreHome + g.match.scoreAway).toBe(0);
    expect(g.serve()).not.toBe(g.me);
    g.down(-1, 'in', true);
    expect(g.match.scoreHome).toBe(1);
    expect(g.stats().attack).toMatchObject({ swings: 1, kills: 0, errors: 0, blocked: 0 });
  });

  it('your dig, then N: the point you lose on the serve you are given again and never hit is no dig lost', () => {
    const g = start('S', { serve: 1 });
    expect(g.serve()).toBe(g.me);
    g.play(g.of(-1, 'L'), 'pass');
    g.aiSet(g.of(-1, 'S'));
    g.play(g.of(-1, 'OH1'), 'spike');
    g.play(g.me, 'dig');
    g.match.restartRep();
    expect(g.run(MATCH.serveClock + 8, () => g.match.scoreAway === 1)).toBe(true);
    expect(g.stats().dig).toEqual({ digs: 1, lost: 0 });
  }, 30_000);

  it('your serve hit, then N: the serve you are given again and never hit is a serve and a serve error', () => {
    const g = start('S', { serve: 1 });
    expect(g.serve()).toBe(g.me);
    g.match.restartRep();
    expect(g.run(MATCH.serveClock + 8, () => g.match.scoreAway === 1)).toBe(true);
    expect(g.said.some((s) => s.includes('8 SECONDS'))).toBe(true);
    expect(g.stats().serve).toMatchObject({ serves: 2, aces: 0, errors: 1 });
  }, 30_000);
});

describe("the match's numbers: a match played", () => {
  it('with a brain in your seat for a few minutes: the counts are the touches there were, each pass is rated as the Serve Drill rates it, and nothing adds up to more than its attempts', () => {
    const mine: ContactEvent[] = [];
    const rated: number[] = [];
    // eslint-disable-next-line prefer-const
    let g: ReturnType<typeof start>;
    const first = () => g.sim.judge.hitsBy === 1 && g.sim.judge.hits === 1;
    let theirServe: Touch | null = null;
    let before: Touch | null = null;
    g = start('OH', {
      seed: 11,
      bestOf: 3,
      serve: -1,
      game: {
        autoUser: true,
        watch: {
          contact: (ev) => {
            const lt = g.ball.lastTouch;
            if (ev.kind === 'serve' && ev.athlete.side === -1) theirServe = lt;
            if (ev.athlete === g.me) {
              mine.push(ev);
              // their serve, and nobody of ours on it before you
              if ((ev.kind === 'pass' || ev.kind === 'dig') && before === theirServe && first()) rated.push(ratePass(g.host, 1).rating);
            }
            before = lt;
          },
        },
      },
    });
    g.run(900, () => g.match.match.sets.length >= 1);
    const s = g.stats();
    const kind = (...k: string[]) => mine.filter((e) => k.includes(e.kind) && e.grade !== 'Miss').length;
    expect(mine.length).toBeGreaterThan(12);
    expect(s.attack.swings).toBe(kind('spike', 'tip'));
    expect(s.block.touches).toBe(kind('block'));
    expect(s.serve.serves).toBe(kind('serve'));
    expect(s.pass.ratings).toEqual(rated);
    expect(rated.length).toBeGreaterThan(0);
    expect(SKILLS.reduce((n, k) => n + total(s.timing[k]), 0)).toBe(mine.filter((e) => e.grade).length);
    expect(s.attack.swings).toBeGreaterThan(0);
    expect(s.attack.kills + s.attack.errors + s.attack.blocked).toBeLessThanOrEqual(s.attack.swings);
    expect(s.serve.aces + s.serve.errors).toBeLessThanOrEqual(s.serve.serves);
    expect(s.block.stuffs + s.block.lost).toBeLessThanOrEqual(s.block.touches);
    expect(s.dig.lost).toBeLessThanOrEqual(s.dig.digs);
    expect(s.dig.digs + s.pass.ratings.length).toBeLessThanOrEqual(kind('pass', 'dig'));
    // your points are among your team's
    expect(s.attack.kills + s.serve.aces + s.block.stuffs).toBeLessThanOrEqual(g.match.match.sets[0].home);
  }, 120_000);
});

describe("the match's numbers: from match to match", () => {
  it('the stats start again with a new match', () => {
    const g = start('S', { serve: 1 });
    g.serve();
    g.down(-1);
    expect(g.stats().serve.serves).toBe(1);
    g.match.newMatch(1);
    expect(g.stats().serve).toEqual({ serves: 0, aces: 0, errors: 0, fastest: 0 });
    expect(SKILLS.reduce((n, k) => n + total(g.stats().timing[k]), 0)).toBe(0);
    // (a touch of the match before is not carried into the first rally of the new one)
    g.serve();
    g.down(-1);
    expect(g.stats().serve).toMatchObject({ serves: 1, aces: 1 });
  });

  it('there is no report while the match is on; over, it says who won, the sets and what you played', () => {
    const g = start('OPP', { bestOf: 3, serve: 1 });
    expect(g.match.matchReport()).toBeNull();
    for (let i = 0; i < 25; i++) g.point(1);
    for (let i = 0; i < 25; i++) g.point(-1);
    expect(g.match.matchReport()).toBeNull();
    for (let i = 0; i < 15; i++) g.point(-1);
    const r = g.match.matchReport()!;
    expect(r).toMatchObject({ position: 'OPP', bestOf: 3, winner: -1, setsHome: 1, setsAway: 2 });
    expect(r.sets).toEqual([
      { home: 25, away: 0 },
      { home: 0, away: 25 },
      { home: 0, away: 15 },
    ]);
    expect(r.stats).toBe(g.stats());
  });
});

describe('the match: its end', () => {
  /** a one-set match, one point from its end, with what the match announces kept */
  const atMatchPoint = (winner: Side) => {
    const g = start('OH', { serve: 1 });
    const ended: MatchReport[] = [];
    (g.host as { events: unknown }).events = {
      emit: (type: string, payload: MatchReport) => {
        if (type === 'matchEnd') ended.push(payload);
      },
    };
    for (let i = 0; i < 24; i++) g.point(winner);
    return { ...g, ended };
  };

  it('the end screen is asked for once, a moment after the last point: not at once, and long before the banner has run out', () => {
    const g = atMatchPoint(1);
    g.inside.endPoint(1);
    expect(g.match.match.over).toBe(1);
    g.run(MATCH.timing.endScreen - 0.5);
    expect(g.ended).toEqual([]);
    g.run(1);
    expect(g.ended.length).toBe(1);
    expect(g.ended[0]).toMatchObject({ winner: 1, bestOf: 1, sets: [{ home: 25, away: 0 }] });
    expect(MATCH.timing.endScreen).toBeLessThan(MATCH.say.match);
    // the court is left as it is, and nothing asks again
    g.run(20);
    expect(g.ended.length).toBe(1);
  });

  it('a lost match ends the same way', () => {
    const g = atMatchPoint(-1);
    g.inside.endPoint(-1);
    g.run(MATCH.timing.endScreen + 0.5);
    expect(g.ended.map((r) => r.winner)).toEqual([-1]);
  });

  it('N before it comes up starts the new match with no end screen; the next match ends with its own', () => {
    const g = atMatchPoint(1);
    g.inside.endPoint(1);
    g.run(1);
    g.match.restartRep();
    g.run(MATCH.timing.endScreen + 2);
    expect(g.ended).toEqual([]);
    for (let i = 0; i < 24; i++) g.point(-1);
    g.inside.endPoint(-1);
    g.run(MATCH.timing.endScreen + 0.5);
    expect(g.ended.map((r) => r.winner)).toEqual([-1]);
  });
});

describe('the end screen’s line about what to practise', () => {
  const grades = (Perfect = 0, Good = 0, Early = 0, Late = 0, Miss = 0): GradeCount => ({ Perfect, Good, Early, Late, Miss });
  const timing = (by: Partial<Record<Skill, GradeCount>>): Record<Skill, GradeCount> => ({
    attack: grades(),
    pass: grades(),
    serve: grades(),
    set: grades(),
    block: grades(),
    ...by,
  });
  const R = MATCH.review;

  it('names the skill with the largest share of touches off time, and the grade most of them had', () => {
    const r = reviewOf(timing({ attack: grades(4, 6, 1, 1, 0), pass: grades(2, 7, 1, 7, 1), serve: grades(5, 5, 0, 1, 0) }));
    expect(r).toEqual({ say: 'work', skill: 'pass', n: 18, off: 9, most: 'Late' });
  });

  it('a skill with fewer touches than the minimum is not judged: two swings that missed do not make the attack the thing to work on', () => {
    const few = R.minTouches - 1;
    const r = reviewOf(timing({ attack: grades(0, 0, 0, 0, few), pass: grades(3, 8, 1, 1, 0) }));
    expect(r).toEqual({ say: 'best', skill: 'pass', n: 13, clean: 11 });
  });

  it('when nothing stands out it says what went best: the largest share on time', () => {
    const r = reviewOf(timing({ attack: grades(4, 5, 1, 1, 0), serve: grades(6, 5, 0, 1, 0), pass: grades(2, 6, 1, 1, 0) }));
    expect(r).toEqual({ say: 'best', skill: 'serve', n: 12, clean: 11 });
  });

  it('the share that stands out is the one in config, to the touch', () => {
    const n = 20;
    const off = Math.ceil(R.offShare * n);
    expect(reviewOf(timing({ set: grades(n - off, 0, off, 0, 0) }))).toMatchObject({ say: 'work', skill: 'set', off, most: 'Early' });
    expect(reviewOf(timing({ set: grades(n - off + 1, 0, off - 1, 0, 0) }))).toMatchObject({ say: 'best', skill: 'set' });
  });

  it('with too few touches of every kind it picks nothing', () => {
    expect(reviewOf(timing({}))).toEqual({ say: 'none' });
    expect(reviewOf(timing({ block: grades(1, 1, 1, 0, 0) }))).toEqual({ say: 'none' });
  });

  it('a tie goes to the skill with more touches behind it', () => {
    const r = reviewOf(timing({ attack: grades(3, 0, 0, 3, 0), block: grades(6, 0, 3, 3, 0) }));
    expect(r).toMatchObject({ say: 'work', skill: 'block', n: 12, off: 6 });
  });
});
