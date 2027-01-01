import { describe, expect, it } from 'vitest';
import { COURT } from '../src/config';
import { Judge, outcomeLabel, type Outcome } from '../src/game/judge';
import { R, type CollisionEvent } from '../src/physics/ball';
import type { TouchKind } from '../src/game/ballEntity';

// The line judge on a ball that goes outside the antennae (FIVB 2025-2028 rules 8.4, 10.1, 12.6.2.2 and
// the 2025 casebook). A first ball (or a ball off a block) that crosses the net's plane outside the
// crossing space is not dead there: the team that sent it may chase it into the other team's free zone
// and play it back outside the antenna on the same side (10.1.2). It is called when it can no longer be
// saved: where it lands, when it comes over their court (casebook 3.1), or when it comes back between
// the antennae; the other team may not stop it (3.13). Off a team's second or third hit, or a serve,
// it is out the moment it crosses (10.1.2.3). An antenna is only ever called when the ball touched one.

type Side = 1 | -1;
const TOP = COURT.netHeightMen;

/** a ball the judge watches, moved by hand */
function watch(x: number, y: number, z: number, side: Side, kind: TouchKind = 'pass') {
  const j = new Judge();
  const ball = { pos: { x, y, z }, active: true, lastTouch: { side, t: 0, kind } } as any;
  j.arm(ball);
  let t = 0;
  return {
    j,
    ball,
    /** move the ball there; the judge's call, if it made one */
    to(nx: number, ny: number, nz: number, events: CollisionEvent[] = []): Outcome | null {
      ball.pos = { x: nx, y: ny, z: nz };
      t += 1 / 120;
      return j.step(ball, events, TOP);
    },
    /** a player of `by` plays it where it is (the game arms the judge on every clean touch) */
    touch(by: Side): void {
      ball.lastTouch = { side: by, t: t, kind: 'dig' };
      j.played(ball);
      j.arm(ball);
    },
    land(): Outcome | null {
      const p = ball.pos;
      return this.to(p.x, R, p.z, [{ kind: 'floor', x: p.x, y: R, z: p.z, impact: 6 }]);
    },
  };
}

describe('the line judge, at the lines (8.3, 8.4.1)', () => {
  /** how a ball of ours comes down `past` m beyond their sideline (or end line), at `speed` m/s */
  const lands = (past: number, speed: number, end = false) => {
    const b = watch(0, 3, 0.5, 1, 'spike');
    b.to(0, 3, -0.5);
    const at = end ? { x: 1, z: -COURT.halfLength - past } : { x: COURT.halfWidth + past, z: -5 };
    return b.to(at.x, R, at.z, [{ kind: 'floor', ...at, y: R, impact: speed }])!.kind;
  };

  it('a ball that catches the line with its edge is in: its middle may be a few centimetres past it', () => {
    for (const end of [false, true]) {
      expect(lands(0.02, 9, end)).toBe('in');
      expect(lands(0.06, 9, end)).toBe('in');
      expect(lands(0.1, 9, end)).toBe('out');
    }
  });

  it('a hard ball is pressed flatter, and reaches a line a slow one misses; never one further off than the ball is wide', () => {
    expect(lands(0.06, 12)).toBe('in');
    expect(lands(0.06, 2)).toBe('out');
    expect(lands(R + 0.001, 40)).toBe('out');
  });

  it('off both lines at the corner, it is the corner it has to reach', () => {
    const b = watch(0, 3, 0.5, 1, 'spike');
    b.to(0, 3, -0.5);
    const at = { x: COURT.halfWidth + 0.06, z: -COURT.halfLength - 0.06 };
    expect(b.to(at.x, R, at.z, [{ kind: 'floor', ...at, y: R, impact: 9 }])!.kind).toBe('out');
  });
});

describe('the line judge, outside the antennae', () => {
  it('a pass shanked metres wide of the antenna is called out where it lands, not antenna', () => {
    const b = watch(6.5, 2.0, 0.4, 1);
    // it crosses the net's line 2.5 m outside the antenna, still in the air
    expect(b.to(7.0, 1.9, -0.4)).toBeNull();
    expect(b.to(8.0, 1.0, -2.0)).toBeNull();
    const o = b.land()!;
    expect(o.kind).toBe('out');
    expect(o.winner).toBe(-1);
    expect(outcomeLabel(o, 1)).toBe('OUT');
  });

  it('a ball sent over the antenna is out as it comes over their court: it crossed outside the antenna', () => {
    const b = watch(4.6, 3.6, 0.3, 1);
    expect(b.to(4.6, 3.6, -0.3)).toBeNull();
    // still above their free zone: in play
    expect(b.to(4.5, 3.2, -1.2)).toBeNull();
    // wholly over their court: it can no longer come back outside the antenna (casebook 3.1)
    const o = b.to(3.8, 2.4, -2.5)!;
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
  });

  it('the team that sent it can chase it into the free zone and play it back outside the same antenna', () => {
    const b = watch(5.5, 2.0, 0.5, 1);
    expect(b.to(5.8, 2.0, -0.5)).toBeNull();
    expect(b.to(6.5, 1.0, -3.0)).toBeNull();
    // their libero runs round the post and digs it back, outside the antenna on the same side
    b.touch(1);
    expect(b.to(6.2, 2.0, -0.5)).toBeNull();
    expect(b.to(6.0, 2.2, 0.5)).toBeNull();
    // back on their side it is an ordinary ball: it comes down in their own court
    b.to(3.0, 1.0, 4.0);
    const o = b.land()!;
    expect(o.kind).toBe('in');
    expect(o.side).toBe(1);
  });

  it('played back between the antennae it is out', () => {
    const b = watch(5.5, 2.0, 0.5, 1);
    b.to(5.8, 2.0, -0.5);
    b.to(6.5, 1.0, -3.0);
    b.touch(1);
    const o = b.to(3.0, 2.5, 0.4) ?? b.to(3.0, 2.5, 0.6);
    expect(o).not.toBeNull();
    expect(o!.kind).toBe('outside-antenna');
    expect(o!.winner).toBe(-1);
  });

  it('the other team may not stop the chase: their touch on it in their free zone is their fault', () => {
    const b = watch(4.8, 3.0, 0.4, 1);
    b.to(4.9, 3.0, -0.4);
    expect(b.to(5.6, 2.0, -2.5)).toBeNull();
    b.touch(-1);
    const o = b.to(5.6, 2.1, -2.6)!;
    expect(o.kind).toBe('interference');
    expect(o.winner).toBe(1);
    expect(outcomeLabel(o, 1)).toBe('INTERFERENCE');
  });

  it('a ball crossing between the antennae is not out, however close to one', () => {
    const b = watch(COURT.antennaX - R, 3.5, 0.3, 1);
    expect(b.to(COURT.antennaX - R, 3.5, -0.3)).toBeNull();
    b.to(3.5, 1.0, -5.0);
    expect(b.land()!.kind).toBe('in');
  });

  it('a low ball that crosses beyond the end of the net is not "under the net"', () => {
    const b = watch(6.8, 0.9, 0.4, 1);
    expect(b.to(6.9, 0.8, -0.4)).toBeNull();
    const o = b.land()!;
    expect(o.kind).toBe('out');
  });

  it('chased back outside the other antenna it is out: it has to come back on the side it went out', () => {
    const b = watch(5.5, 3.0, 0.5, 1);
    b.to(5.8, 3.0, -0.5);
    expect(b.to(7.0, 2.5, -4.0)).toBeNull();
    b.touch(1);
    // round the far post: back over the net's line outside the left antenna
    b.to(-5.6, 2.5, -0.5);
    const o = b.to(-5.8, 2.5, 0.5)!;
    expect(o).not.toBeNull();
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
  });

  it('a ball out wide that hits a post is out against the team that sent it', () => {
    const b = watch(5.4, 2.0, -0.4, -1);
    expect(b.to(5.4, 2.0, 0.2)).toBeNull();
    expect(b.j.outWide).toBe(-1);
    const o = b.to(5.5, 2.0, 0.4, [{ kind: 'post', x: 5.5, y: 2.0, z: 0.4, impact: 5 }])!;
    expect(o.kind).toBe('out');
    expect(o.winner).toBe(1);
  });

  it('the judge says whose ball is out wide while it is in the air, and forgets it with the ball', () => {
    const b = watch(6.0, 2.5, 0.4, 1);
    expect(b.j.outWide).toBeNull();
    b.to(6.2, 2.4, -0.4);
    expect(b.j.outWide).toBe(1);
    // the ball is thrown away (N, a new feed): a new ball starts clean
    b.j.disarm();
    expect(b.j.outWide).toBeNull();
    b.ball.pos = { x: 6.2, y: 3.0, z: 2.0 };
    b.j.arm(b.ball);
    b.to(1.0, 3.0, 0.5);
    expect(b.to(0.5, 3.0, -0.5)).toBeNull();
    b.to(0.0, 1.0, -4.0);
    expect(b.land()!.kind).toBe('in');
  });

  it('a wide ball off the second hit is out the moment it crosses (10.1.2.3): nobody may chase it', () => {
    const b = watch(5.5, 2.0, 1.5, 1);
    // their second hit, a set gone wide over the net
    b.touch(1);
    const o = b.to(5.8, 2.0, -0.4)!;
    expect(o).not.toBeNull();
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
    expect(b.j.outWide).toBeNull();
  });

  it('off the first hit it is still in play, and the judge says which side it went out', () => {
    const b = watch(-5.5, 2.0, 0.5, 1);
    expect(b.to(-5.8, 2.0, -0.4)).toBeNull();
    expect(b.j.outWide).toBe(1);
    expect(b.j.wideSide).toBe(-1);
  });

  it('off a block it is still in play: a block is not one of the three hits (casebook 3.9)', () => {
    const b = watch(5.2, 3.0, 0.3, 1, 'block');
    expect(b.j.hits).toBe(0);
    expect(b.to(5.4, 3.0, -0.4)).toBeNull();
    expect(b.j.outWide).toBe(1);
  });

  it('a serve that crosses outside the antenna is out at the net (12.6.2.2)', () => {
    const b = watch(5.2, 3.0, 2.0, 1, 'serve');
    const o = b.to(5.4, 3.0, -0.4)!;
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
  });

  it('a ball off your own block that goes back over outside the antenna is out at once: it is your side, not theirs', () => {
    // blocked over their side, it flies back over the net outside the antenna into our own free zone
    const b = watch(5.2, 3.0, -0.3, 1, 'block');
    const o = b.to(5.4, 3.0, 0.4)!;
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
  });

  it('a ball that came over between the antennae is theirs: played in their free zone it is a fault (IN THEIR SPACE)', () => {
    const b = watch(3.0, 3.0, 0.5, 1);
    expect(b.to(3.4, 3.0, -0.5)).toBeNull();
    // it drifts on into their free zone, out wide
    expect(b.to(5.8, 1.5, -3.0)).toBeNull();
    // one of ours ran round the post and plays it there
    b.touch(1);
    const o = b.to(5.7, 1.7, -2.9)!;
    expect(o.kind).toBe('their-space');
    expect(o.winner).toBe(-1);
    expect(outcomeLabel(o, 1)).toBe('IN THEIR SPACE');
  });

  it('a block over their side is never IN THEIR SPACE: blocking beyond the net is allowed (11.1.1)', () => {
    const b = watch(1.0, 3.2, 0.6, -1, 'spike');
    b.to(1.0, 3.1, -0.3);
    b.ball.lastTouch = { side: 1, t: 1, kind: 'block' };
    b.j.played(b.ball);
    b.j.arm(b.ball);
    expect(b.to(1.0, 3.0, -0.4)).toBeNull();
  });

  it('counts each team’s hits: a block is not one, the other team starts again at one', () => {
    const b = watch(0, 2, 3, 1);
    expect([b.j.hitsBy, b.j.hits]).toEqual([1, 1]);
    b.touch(1);
    expect([b.j.hitsBy, b.j.hits]).toEqual([1, 2]);
    b.touch(-1);
    expect([b.j.hitsBy, b.j.hits]).toEqual([-1, 1]);
    b.ball.lastTouch = { side: 1, t: 1, kind: 'block' };
    b.j.arm(b.ball);
    expect([b.j.hitsBy, b.j.hits]).toEqual([1, 0]);
  });

  it('a new rep starts the count at none: the hits of the last one do not carry over', () => {
    const b = watch(0, 2, 3, 1);
    b.touch(1);
    expect([b.j.hitsBy, b.j.hits]).toEqual([1, 2]);
    b.j.disarm();
    expect([b.j.hitsBy, b.j.hits]).toEqual([0, 0]);
    // the next rep's first ball, a pass, is the team's first hit
    b.ball.lastTouch = { side: 1, t: 2, kind: 'pass' };
    b.j.see(b.ball);
    expect([b.j.hitsBy, b.j.hits]).toEqual([1, 1]);
  });

  it('a drill feed that crosses outside the antenna is out at the net, like a serve: nobody chases a machine ball', () => {
    const b = watch(5.2, 3.0, -2.0, -1, 'feed');
    const o = b.to(5.4, 3.0, 0.4)!;
    expect(o).not.toBeNull();
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(1);
  });

  it('a ball that touches an antenna is called antenna at once', () => {
    const b = watch(COURT.antennaX - 0.1, TOP + 0.4, -0.2, -1);
    const o = b.to(COURT.antennaX - 0.1, TOP + 0.4, 0.05, [
      { kind: 'antenna', x: COURT.antennaX - 0.1, y: TOP + 0.4, z: 0.05, impact: 4 },
    ])!;
    expect(o.kind).toBe('antenna');
    expect(o.winner).toBe(1);
    expect(outcomeLabel(o, 1)).toBe('ANTENNA');
  });
});
