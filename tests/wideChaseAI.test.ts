import { describe, expect, it } from 'vitest';
import { COURT } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { crossesOutside } from '../src/game/judge';
import { scene, type Scene, type SentBy } from './scene';

// The AI chases its own first ball out wide (FIVB 2025-2028, 10.1.2): one player runs under the net
// beside the post, or round it, into their free zone, and plays the ball back outside the same
// antenna, where a team-mate plays it over. Never a ball off the second or third hit (10.1.2.3), never
// one that came over between the antennae (casebook 3.13.4), and the other team keeps off it (3.13).

/** two full teams, ours digging a ball from (x, z) out over the net to (tx, tz): the touch as the game makes it */
function rally(from: { x: number; z: number }, to: { x: number; z: number }, kind: SentBy['kind'] = 'dig', apex = 6.5) {
  const s = scene({ seed: 3 });
  const home = s.team(1);
  const away = s.team(-1);
  s.run(0.2);
  const digger = home.players.get('OH1')!;
  digger.place(from.x, from.z + 0.4);
  s.sim.ballLive = true;
  s.send({ from: { x: from.x, y: 0.8, z: from.z }, to: { x: to.x, y: 0.2, z: to.z }, apex }, { athlete: digger, kind, side: 1 });
  s.sim.judge.played(s.sim.ball);
  s.sim.judge.arm(s.sim.ball);
  return { s, home, away, digger };
}

/** play on until the rally is called or `seconds` pass: every touch, and where the ball crossed the net */
function watch(s: Scene, seconds: number) {
  const crossings: { x: number; to: 1 | -1 }[] = [];
  let prevZ = s.sim.ball.pos.z;
  s.run(seconds, () => {
    const z = s.sim.ball.pos.z;
    if (Math.sign(z) !== Math.sign(prevZ) && prevZ !== 0) crossings.push({ x: s.sim.ball.pos.x, to: z > 0 ? 1 : -1 });
    prevZ = z;
    return s.outcomes.length > 0;
  });
  return crossings;
}

const playedBy = (s: Scene, side: 1 | -1) => s.touches.filter((t) => t.ev.athlete.side === side && t.ev.grade !== 'Miss');

describe('the AI chases its first ball out wide', () => {
  it('a set that does not arm the judge still counts: the spike off it is the third hit, out at once if it crosses wide', () => {
    const s = scene({ seed: 3 });
    const home = s.team(1);
    s.team(-1);
    s.run(0.1);
    const ball = s.sim.ball;
    ball.lastTouch = { athlete: home.players.get('OH1')!, kind: 'pass', t: s.sim.simTime, side: 1 };
    s.sim.judge.played(ball);
    s.sim.judge.arm(ball);
    // the AI setter's set: no arming
    ball.lastTouch = { athlete: home.players.get('S')!, kind: 'set', t: s.sim.simTime, side: 1 };
    s.run(1 / 60);
    expect([s.sim.judge.hitsBy, s.sim.judge.hits]).toEqual([1, 2]);
    s.sim.judge.disarm();
    // and unarmed, between reps: a drill's set with nothing armed is still the team's first hit
    ball.lastTouch = { athlete: home.players.get('S')!, kind: 'set', t: s.sim.simTime, side: 1 };
    s.run(1 / 60);
    expect([s.sim.judge.hitsBy, s.sim.judge.hits]).toEqual([1, 1]);
  });

  it('a ball dropping by the net on our side is played from our side: the player under it is nearest, nobody goes round the post', () => {
    const s = scene({ seed: 3 });
    const home = s.team(1);
    s.team(-1);
    const a = home.players.get('OH1')!;
    const b = home.players.get('OPP')!;
    a.place(0.5, 1);
    b.place(4, 1);
    for (const z of [0.05, 0.2, 0.35]) {
      const p = { x: 0, y: 0, z };
      expect(home.reachTime(a, p)).toBeLessThan(home.reachTime(b, p));
      // the old straight way: well under a second from 1 m away
      expect(home.reachTime(a, p)).toBeLessThan(1);
    }
  });

  for (const sx of [1, -1] as const)
    it(`a first ball shanked wide is chased into their free zone and played back outside the same antenna (${sx > 0 ? 'right' : 'left'})`, () => {
      const { s } = rally({ x: sx * 4.0, z: 3.0 }, { x: sx * 6.2, z: -3.0 }, 'dig', 7.5);
      const crossings = watch(s, 6);
      const ours = playedBy(s, 1);
      expect(ours.length).toBeGreaterThan(0);
      // played over there by one of ours, and back over the net's line outside the same antenna
      const back = crossings.find((c) => c.to === 1);
      expect(back, JSON.stringify({ crossings, outcomes: s.outcomes.map((o) => o.o) })).toBeDefined();
      expect(crossesOutside(back!.x)).toBe(true);
      expect(Math.sign(back!.x)).toBe(sx);
      // nobody of theirs touched it, and the call (if any) is not against the chase
      expect(playedBy(s, -1).filter((t) => t.t < (s.outcomes[0]?.t ?? Infinity) && t.ev.kind !== 'block').length).toBe(0);
      for (const o of s.outcomes)
        expect(o.o.kind === 'their-space' || o.o.kind === 'outside-antenna' || o.o.kind === 'interference').toBe(false);
    });

  it('from the net, the chaser goes under it beside the post, ducking, and plays the ball back', () => {
    const { s, home } = rally({ x: 4.3, z: 1.0 }, { x: 6.0, z: -2.4 }, 'dig', 6);
    let ducked: Athlete | null = null;
    const crossings: { x: number; to: 1 | -1 }[] = [];
    let prevZ = s.sim.ball.pos.z;
    s.run(5, () => {
      for (const a of home.players.values()) if (a.duck > 0.9) ducked = a;
      const z = s.sim.ball.pos.z;
      if (Math.sign(z) !== Math.sign(prevZ)) crossings.push({ x: s.sim.ball.pos.x, to: z > 0 ? 1 : -1 });
      prevZ = z;
      return s.outcomes.length > 0;
    });
    expect(ducked).not.toBeNull();
    const back = crossings.find((c) => c.to === 1);
    expect(back, JSON.stringify({ crossings, outcomes: s.outcomes.map((o) => o.o) })).toBeDefined();
    expect(crossesOutside(back!.x)).toBe(true);
    expect(back!.x).toBeGreaterThan(0);
  });

  it('a second-hit wide ball is not chased: it is out as it crosses', () => {
    const { s } = rally({ x: 3.5, z: 2.0 }, { x: 7.8, z: -3.5 }, 'set');
    // (the set is the team's second hit: the dig before it)
    const before = s.sim.ball.lastTouch!;
    s.sim.ball.lastTouch = { ...before, kind: 'dig', t: before.t - 1 };
    s.sim.judge.played(s.sim.ball);
    s.sim.ball.lastTouch = before;
    s.sim.judge.played(s.sim.ball);
    watch(s, 3);
    expect(s.outcomes[0]?.o.kind).toBe('outside-antenna');
    expect(s.sim.chase).toBeNull();
  });

  it('a ball that came over between the antennae is not chased', () => {
    // over the net at x 3.6, between the antennae, and down in their free zone out wide
    const { s } = rally({ x: 2.0, z: 3.0 }, { x: 6.8, z: -6.0 }, 'dig', 5);
    const crossings = watch(s, 4);
    expect(crossesOutside(crossings[0].x)).toBe(false);
    expect(Math.abs(s.sim.ball.pos.x)).toBeGreaterThan(COURT.halfWidth);
    // nobody of ours went round to play it over there
    expect(s.touches.filter((t) => t.ev.athlete.side === 1 && t.ev.athlete.pos.z < 0)).toEqual([]);
  });
});
