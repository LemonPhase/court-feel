import { describe, expect, it } from 'vitest';
import { AI, PLAYER, TIMING, type PositionId } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { idleIntent, type UserAction } from '../src/game/intent';
import { attackHeight, laneFor, SETTER_PLAYS, SETTER_SPOT, SETTER_TARGET, type AttackLane } from '../src/game/plays';
import { laneApex } from '../src/game/setFlight';
import { Snapshot } from '../src/game/snapshot';
import { DT, scene } from './scene';

// A player's own block on the move (`BLOCK.close`): the jump held while they move along the net is a
// middle's close, a crossover that keeps its run up to the plant. Played by a seat with a player's
// buttons and nothing else, as the keys and the touch pad both give them.

const FRAME = 1 / 60;
const US = 1 as const;
const THEM = -1 as const;

interface Hands {
  /** the way they push along the net (world x), -1 to 1 */
  move?: number;
  /** ...and off it (world z, < 0 to the net) */
  moveZ?: number;
  sprint?: boolean;
  held?: UserAction[];
}

/** a player at the net with a ball in the air on `ballOn`'s side, and what their hands do at each moment */
function blocker(o: { as?: PositionId; x?: number; z?: number; ballOn?: 1 | -1 } = {}) {
  const s = scene({ touches: 'none' });
  const me = s.athlete(o.as ?? 'MB', US, { x: o.x ?? 0, z: o.z ?? 0.5, yaw: 0 }, { user: true });
  const seat = s.sim.seatOf(me)!;
  const side = o.ballOn ?? THEM;
  const setter = s.athlete('S', side, { x: SETTER_SPOT.x * side, z: SETTER_SPOT.z * side });
  const from = { x: SETTER_TARGET.x * side, y: 2.5, z: SETTER_TARGET.z * side };
  const by = { athlete: setter, kind: 'set', side, green: false } as const;
  let held: UserAction[] = [];
  const frame = (h: Hands = {}): void => {
    const next = h.held ?? [];
    seat.hear(FRAME, {
      ...idleIntent(),
      moveX: h.move ?? 0,
      moveZ: h.moveZ ?? 0,
      steering: !!(h.move || h.moveZ),
      sprint: h.sprint ?? false,
      held: [...next],
      pressed: next.filter((b) => !held.includes(b)),
      released: held.filter((b) => !next.includes(b)),
    });
    held = next;
    s.step(2);
  };
  return {
    s,
    me,
    frame,
    /** the buttons that are down already (a flashback puts the play back, not the fingers) */
    grip(now: UserAction[]): void {
      held = now;
    },
    /** their hands do `h` for `time` s */
    play(time: number, h: Hands = {}): void {
      for (let i = 0; i < Math.round(time / FRAME); i++) frame(h);
    },
    /** until they leave the floor: what they did there */
    untilUp(h: Hands = {}): { x: number; v: number; height: number } {
      for (let i = 0; i < 120 && me.state !== 'air'; i++) frame(h);
      expect(me.state).toBe('air');
      return { x: me.takeoffPos.x, v: Math.abs(me.vel.x), height: me.jumpH };
    },
    /** a set to `lane` (as our side has it): when and where their hitter meets it */
    set(lane: AttackLane, role: PositionId) {
      const y = attackHeight(new Athlete(role, THEM));
      const to = { ...lane, x: lane.x * side, z: lane.z * side };
      s.send({ from, to: { x: to.x, y, z: to.z }, apex: laneApex(to, from, y) }, by);
      return { t: s.sim.ball.ensurePrediction(s.sim.env).descendThrough(y, s.sim.simTime), x: to.x };
    },
    /** a ball up over that side for a second and a half, going nowhere */
    ballUp(): void {
      s.send({ from, v: { x: 0, y: 7.5, z: 0 } }, by);
    },
  };
}

const BOTH: UserAction[] = ['jump', 'block'];
const HANDS: UserAction[] = ['block'];

/**
 * A middle in the middle of the net reads the set `read` s after the setter's touch and goes, holding
 * the jump on the way, and lets go of it `early` s before their hitter meets the ball.
 */
function close(lane: AttackLane, role: PositionId, read: number, early: number, as: PositionId = 'MB') {
  const b = blocker({ as });
  const hit = b.set(lane, role);
  const way = Math.sign(hit.x);
  while (b.s.sim.simTime < hit.t) {
    const t = b.s.sim.simTime;
    const go = t >= read;
    const up = t >= hit.t - early;
    b.frame({ move: go ? way : 0, held: !go ? [] : up ? HANDS : BOTH });
  }
  // the block is closed hands to hands with the pin blocker, who shades the line
  const spot = hit.x + way * (AI.defence.shade - AI.middle.closeGap);
  return { short: (spot - b.me.pos.x) * way, up: b.me.state === 'air' ? b.me.pos.y / b.me.jumpH : 0 };
}

/** the best they could have done on that read, whenever they let go: how far short, of those with the hands up in time */
const best = (lane: AttackLane, role: PositionId, read: number): number => {
  const tries = Array.from({ length: 30 }, (_, i) => close(lane, role, read, 0.15 + i * 0.01));
  return Math.min(...tries.filter((c) => c.up >= TIMING.blockGoodHeight).map((c) => Math.abs(c.short)));
};

const high = { OH: laneFor('OH', 1), OPP: laneFor('OPP', 1) };
const go = SETTER_PLAYS.OH.find((p) => p.short === 'Go')!.lane;

describe('the jump held on the move along the net is a closing block', () => {
  it('it does not brake them: they run on until they plant', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.35, { move: 1, sprint: true });
    const ran = b.me.vel.x;
    b.play(0.25, { move: 1, sprint: true, held: BOTH });
    expect(b.me.grounded).toBe(true);
    expect(b.me.vel.x).toBeGreaterThanOrEqual(ran);
  });

  it('a shuffle opens into the crossover, no Shift needed, and no faster than they run', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.35, { move: 1 });
    expect(b.me.vel.x).toBeLessThan(b.me.stats.shuffleSpeed);
    b.play(0.25, { move: 1, held: BOTH });
    expect(b.me.vel.x).toBeGreaterThan(b.me.stats.shuffleSpeed * 1.2);
    expect(b.me.vel.x).toBeLessThanOrEqual(b.me.stats.approachSpeed + 1e-6);
  });

  it('let go of, they plant and go up at once', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.5, { move: 1, held: BOTH });
    const t = b.s.sim.simTime;
    b.untilUp({ move: 1, held: HANDS });
    expect(b.me.takeoffT - t).toBeLessThan(PLAYER.loadMin + 2 * FRAME);
  });

  it('letting go of the way they go plants them too, and held through the plant they go up by themselves, straighter and higher than flying off the run', () => {
    const fly = blocker();
    fly.ballUp();
    fly.play(0.5, { move: 1, held: BOTH });
    const flown = fly.untilUp({ move: 1, held: HANDS });
    const sit = blocker();
    sit.ballUp();
    sit.play(0.5, { move: 1, held: BOTH });
    const planted = sit.s.sim.simTime;
    const sat = sit.untilUp({ held: BOTH });
    // the last foot of a men's player lands 0.18 s before the take-off (film: `CHARACTER.blockRun`)
    expect(Math.abs(sit.me.takeoffT - planted - 0.18)).toBeLessThan(2 * FRAME);
    expect(sat.v).toBeLessThan(flown.v / 2);
    expect(sat.height).toBeGreaterThan(flown.height);
    // a swing block leaves the floor at 0.74 +- 0.24 m/s along the net (Ficklin et al. 2014)
    expect(sat.v).toBeGreaterThan(0.5);
    expect(sat.v).toBeLessThan(0.74 + 0.24 + 0.02);
  });

  it('flying costs them: the hands go on by while the ball is there, and they come down far from where they went up', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.5, { move: 1, held: BOTH });
    const { x } = b.untilUp({ move: 1, held: HANDS });
    while (b.me.state === 'air') b.frame({ held: HANDS });
    expect(b.me.pos.x - x).toBeGreaterThan(1);
  });

  it('a close that never plants plants itself: nobody runs out of the court with the jump held', () => {
    const b = blocker({ x: -3 });
    b.ballUp();
    const { x } = b.untilUp({ move: 1, held: BOTH });
    expect(x).toBeLessThan(1.5);
  });

  it('the arms swing through the run: no hands over the net before the plant', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.5, { move: 1, held: BOTH });
    expect(b.s.sim.simTime - b.me.action!.t0).toBeLessThan(TIMING.blockArmTime / 4);
    b.untilUp({ move: 1, held: HANDS });
    b.play(0.1, { held: HANDS });
    expect(b.s.sim.simTime - b.me.action!.t0).toBeGreaterThan(TIMING.blockArmTime);
  });

  it('a flashback to the middle of a close goes on with it', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.3, { move: 1, held: BOTH });
    const then = Snapshot.take([b.s.sim]);
    const rest = () => {
      b.play(0.2, { move: 1, held: BOTH });
      const { x, v } = b.untilUp({ move: 1, held: HANDS });
      return [x, v, b.me.takeoffT];
    };
    const first = rest();
    then.restore();
    expect(b.me.closing).toMatchObject({ way: 1 });
    b.grip(BOTH);
    expect(rest()).toEqual(first);
  });

  it('the jump a moment before the way they go is the same close (two keys never go down together)', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.034, { held: BOTH });
    b.play(0.3, { move: 1, held: BOTH });
    expect(b.me.vel.x).toBeGreaterThan(b.me.stats.shuffleSpeed);
  });
});

describe('a middle closing from the middle of the net', () => {
  it.each([
    ['OH', high.OH],
    ['OPP', high.OPP],
  ] as const)('who reads a high ball to their %s in 0.3 s can be up beside the pin blocker as it is hit', (role, lane) => {
    expect(best(lane, role, 0.3)).toBeLessThan(AI.defence.handHalf);
  });

  it('reading it late leaves a hole, whatever they do', () => {
    expect(best(high.OH, 'OH', 0.5)).toBeGreaterThan(2 * AI.defence.handHalf);
  });

  it('planting too soon leaves one too', () => {
    const early = close(high.OH, 'OH', 0.3, 0.55);
    expect(early.short).toBeGreaterThan(2 * AI.defence.handHalf);
  });

  it('nobody gets there from the middle on a go: it is for a middle who was already leaning that way', () => {
    expect(best(go, 'OH', 0.3)).toBeGreaterThan(1.5);
  });
});

describe('any other jump is as it was', () => {
  /** the take-off of a jump held 0.2 s, from `run` s of moving */
  const jump = (b: ReturnType<typeof blocker>, h: Hands, run = 0.4) => {
    b.ballUp();
    b.play(run, h);
    const before = Math.hypot(b.me.vel.x, b.me.vel.z);
    b.play(0.2, { ...h, held: ['jump'] });
    const after = Math.hypot(b.me.vel.x, b.me.vel.z);
    return { before, after, state: b.me.state };
  };

  it('standing still, the block goes straight up, loaded for as long as it is held and up by itself at the longest', () => {
    const b = blocker();
    b.ballUp();
    b.play(0.1);
    const t = b.s.sim.simTime;
    const { x, v } = b.untilUp({ held: BOTH });
    expect(x).toBeCloseTo(0, 6);
    expect(v).toBeCloseTo(0, 6);
    expect(Math.abs(b.me.takeoffT - t - PLAYER.loadMax)).toBeLessThan(2 * DT);
  });

  it.each([
    ['along the net with the ball on our side (a slide, a second ball)', { ballOn: US }, { move: 1, sprint: true }],
    ['along the net from off it', { z: 2.5 }, { move: 1, sprint: true }],
    ['in to the net', { z: 3.5 }, { moveZ: -1, sprint: true }],
  ] as const)('%s, holding the jump is the plant it was', (_, at, h) => {
    const { before, after, state } = jump(blocker(at), h);
    expect(state).toBe('load');
    expect(after).toBeCloseTo(before * PLAYER.plantCarry, 2);
  });
});
