import { describe, expect, it } from 'vitest';
import { AI, BALL, CAMERA, COURT, PLAYER, SPIKE_DRILL, type PositionId } from '../src/config';
import type { ContactEvent } from '../src/game/contact';
import { idleIntent } from '../src/game/intent';
import type { SpikeDrill } from '../src/game/modes/spikeDrill';
import { attackHeight, SETTER_PLAYS, SETTER_TARGET } from '../src/game/plays';
import { COURT_POSITIONS, Rotation, USER_MEMBER, type Starter } from '../src/game/rotation';
import { acrossRow, spikePlace, spikePlaceFor } from '../src/game/spikePlaces';
import { parseLaunchParams } from '../src/app/launch';
import { headlessGame } from './headlessGame';

// Where you stand in the rotation decides what you may attack, and from where (FIVB 7.4, 13.3.3):
// the Spike Drill's places, and the drill played from the back row.

const shorts = (pos: PositionId, at: number) => spikePlace(pos, at)?.plays?.map((p) => p.short) ?? null;

describe('the places of the Spike Drill', () => {
  it('the back-row outside hits the pipe, from any of the three back-row places', () => {
    for (const at of [1, 5, 6]) {
      expect(shorts('OH', at), `at ${at}`).toEqual(['High', 'Bic', 'Back bic', 'Behind']);
      expect(spikePlace('OH', at)!.back).toBe(true);
    }
  });

  it('the back-row opposite hits the D or the fast D, from any of the three back-row places', () => {
    for (const at of [1, 5, 6]) expect(shorts('OPP', at), `at ${at}`).toEqual(['D', 'Fast D']);
  });

  it('in the front row each hits from their own pin, but with the setter at 1 from the other one', () => {
    expect(spikePlace('OH', 4)!.plays).toBe(SETTER_PLAYS.OH);
    expect(spikePlace('OH', 3)!.plays).toBe(SETTER_PLAYS.OH);
    expect(spikePlace('OPP', 2)!.plays).toBe(SETTER_PLAYS.OPP);
    expect(spikePlace('OPP', 3)!.plays).toBe(SETTER_PLAYS.OPP);
    expect(spikePlace('OH', 2)).toMatchObject({ setterAt: 1, key: 'OPP', plays: SETTER_PLAYS.OPP });
    expect(spikePlace('OPP', 4)).toMatchObject({ setterAt: 1, key: 'OH', plays: SETTER_PLAYS.OH });
  });

  it('a middle and a setter attack from the front row only, and a libero never (FIVB 13.3.3, 19.3.1.2)', () => {
    for (const at of [2, 3, 4]) {
      expect(spikePlace('MB', at)!.plays).toBe(SETTER_PLAYS.MB);
      expect(spikePlace('S', at)).not.toBeNull();
    }
    for (const at of [1, 5, 6]) {
      expect(spikePlace('MB', at)).toBeNull();
      expect(spikePlace('S', at)).toBeNull();
    }
    for (const at of COURT_POSITIONS) expect(spikePlace('L', at)).toBeNull();
  });

  it('the setter is where the rotation puts them', () => {
    for (const pos of ['OH', 'OPP', 'MB', 'S'] as const)
      for (const at of COURT_POSITIONS) {
        const rot = new Rotation();
        const me = USER_MEMBER[pos] as Starter;
        rot.seat(me, at);
        expect(rot.at(at)).toBe(me);
        const p = spikePlace(pos, at);
        if (p) expect(p.setterAt).toBe(rot.posOf('S'));
      }
  });

  it('the other row is three turns away: the place across the 3 m line and on the diagonal', () => {
    expect(COURT_POSITIONS.map(acrossRow)).toEqual([4, 5, 6, 1, 2, 3]);
  });

  it('no place, or one you may not attack from, is the position’s own', () => {
    expect(spikePlaceFor('OH')!.at).toBe(SPIKE_DRILL.place.OH);
    expect(spikePlaceFor('MB', 6)!.at).toBe(SPIKE_DRILL.place.MB);
    expect(spikePlaceFor('OPP', 1)!.at).toBe(1);
    expect(spikePlaceFor('OPP', 9)!.at).toBe(SPIKE_DRILL.place.OPP);
    expect(spikePlaceFor('L', 4)).toBeNull();
  });
});

describe('a link to the Spike Drill', () => {
  it('names the place with at=, and an unknown one is left out', () => {
    expect(parseLaunchParams('?mode=spike&pos=OPP&at=1')).toMatchObject({ pos: 'OPP', at: 1 });
    for (const bad of ['', '0', '7', '1.5', 'x']) expect(parseLaunchParams(`?mode=spike&pos=OPP&at=${bad}`)!.at, bad).toBeNull();
  });

  it('a libero has no spike to practise: the link opens the drill as the outside', () => {
    expect(parseLaunchParams('?mode=spike&pos=L')!.pos).toBe('OH');
    expect(parseLaunchParams('?mode=receive&pos=L')!.pos).toBe('L');
  });
});

/** the drill at a place, a while in: `keys` are pressed once at the start */
function drill(pos: PositionId, at?: number, keys: string[] = []) {
  const g = headlessGame('spike', pos, 2024, { at });
  const mode = g.mode as SpikeDrill;
  const press = (...codes: string[]) => g.frame({ ...idleIntent(), keys: codes });
  if (keys.length) press(...keys);
  /** play on until `done` (false: `secs` went by first) */
  const until = (secs: number, done: () => boolean) => {
    for (let f = 0; f < secs * 60; f++) {
      if (done()) return true;
      g.frame();
    }
    return done();
  };
  return { ...g, mode, press, until };
}

/** the player hits the ball at `y`, off the floor at `z` */
function hit(g: ReturnType<typeof drill>, z: number, y: number, kind: 'spike' | 'tip' = 'spike') {
  const me = g.host.me;
  me.place(me.pos.x, z, 0);
  g.mode.onContact({ athlete: me, kind, grade: 'Good', speed: 25, point: { x: me.pos.x, y, z: 2 } } as unknown as ContactEvent);
}
const inFlight = (g: ReturnType<typeof drill>) => g.until(8, () => g.sim.ball.lastTouch?.kind === 'set');
const banners = (g: { said: string[] }) => g.said.filter((s) => s.startsWith('banner'));

describe('the Spike Drill from the back row', () => {
  it('starts you behind the 3 m line, and the setter sets the pipe and the D', () => {
    for (const [pos, x] of [
      ['OH', -0.4],
      ['OPP', 4.2],
    ] as const) {
      const g = drill(pos, 6);
      expect(g.host.me.pos.z).toBeGreaterThan(COURT.attackLine);
      expect(inFlight(g), pos).toBe(true);
      const met = g.sim.ball.ensurePrediction(g.sim.env);
      const p = { x: 0, y: 0, z: 0 };
      met.posAt(met.descendThrough(3.1, g.sim.simTime), p);
      expect(p.x, pos).toBeCloseTo(x, 0);
      expect(p.z, pos).toBeGreaterThan(1.5);
    }
  });

  it('the D is hit from the right pin, not from inside it: met about a ball or two in from the sideline, on a run that starts at the sideline', () => {
    // men's back-row attacks from the right at London 2012: 21 of 22 hitters met the ball within
    // 0.7 m of the sideline, half of them within 0.23 m (`D_PLAY`)
    const g = drill('OPP', 6);
    expect(COURT.halfWidth - g.host.me.pos.x).toBeLessThan(0.5);
    expect(inFlight(g)).toBe(true);
    const p = { x: 0, y: 0, z: 0 };
    const met = g.sim.ball.ensurePrediction(g.sim.env);
    met.posAt(met.descendThrough(3.1, g.sim.simTime), p);
    expect(p.x).toBeGreaterThan(COURT.halfWidth - 0.7);
    expect(p.x).toBeLessThan(COURT.halfWidth);
  });

  it('the D and the fast D go to one spot, on two clocks: the fast one is there in 0.75 to 1.1 s, as on film', () => {
    // London 2012: of 14 back-row sets to the right that could be timed, 8 were hit 0.75 to 1.1 s
    // after the setter's touch and 6 were high balls (`D_FAST`)
    const met = [0, 1].map((i) => {
      const g = drill('OPP', 1, [`Digit${i + 1}`]);
      const start = g.host.me.pos.clone();
      expect(inFlight(g)).toBe(true);
      const pred = g.sim.ball.ensurePrediction(g.sim.env);
      const t = pred.descendThrough(attackHeight(g.host.me), g.sim.simTime);
      const p = { x: 0, y: 0, z: 0 };
      pred.posAt(t, p);
      return { T: t - g.sim.simTime, p, start };
    });
    const [d, fast] = met;
    expect(fast.T).toBeGreaterThan(0.75);
    expect(fast.T).toBeLessThan(1.1);
    expect(d.T - fast.T).toBeGreaterThan(0.25);
    expect(fast.p.x).toBeCloseTo(d.p.x, 0);
    expect(fast.p.z).toBeCloseTo(d.p.z, 0);
    // (the start of the run gives nothing away either)
    expect(fast.start.distanceTo(d.start)).toBeLessThan(0.05);
  });

  it('the run to a fast D has begun before the setter lets go of it; to a D it has not', () => {
    const goes = (i: number) => {
      const g = drill('OPP', 1, [`Digit${i}`]);
      expect(inFlight(g)).toBe(true);
      const set = g.sim.simTime;
      g.frame();
      return g.mode.approachLine().tGo - set;
    };
    expect(goes(2)).toBeLessThan(0);
    expect(goes(1)).toBeGreaterThan(0);
  });

  it('the block is off until you press B, and then what you chose, whatever you hit and wherever from', () => {
    for (const pos of ['OH', 'MB', 'OPP'] as const)
      for (const at of COURT_POSITIONS) {
        const place = spikePlace(pos, at);
        if (!place?.plays) continue;
        const g = drill(pos, at);
        const routes = place.plays.map((_, i) => `Digit${i + 1}`);
        for (const level of [0, 1, 2, 0]) {
          for (const key of routes) {
            g.press(key);
            expect(g.mode.blockLevel, `${pos} ${at} ${key}`).toBe(level);
          }
          g.press('KeyB');
        }
      }
  });

  it('the coach is in nobody’s way: clear of your run-up, and never between you and the setter, whatever place you hit from', () => {
    /** how near `p` comes to the straight line from `a` to `b` (m, on the floor) */
    const near = (p: V, a: V, b: V) => {
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
    };
    type V = { x: number; z: number };
    // two shoulders' width between the two of you: room to run past
    const room = 2 * PLAYER.shoulder;
    for (const pos of ['OH', 'MB', 'OPP'] as const)
      for (const at of COURT_POSITIONS) {
        if (!spikePlace(pos, at)) continue;
        const g = drill(pos, at);
        expect(g.until(8, () => g.sim.ball.lastTouch?.kind === 'feed')).toBe(true);
        const coach = g.sim.ball.lastTouch!.athlete!;
        const setter = g.sim.athletes.find((a) => a.role === 'S' && a.side === 1)!;
        const start = { x: g.host.me.pos.x, z: g.host.me.pos.z };
        expect(inFlight(g)).toBe(true);
        g.frame();
        const plant = g.mode.approachLine().plant ?? start;
        expect(near(coach.pos, start, plant), `${pos} at ${at}, the run`).toBeGreaterThan(room);
        // the camera, over your right shoulder, has to see the setter past them
        const eye = { x: start.x + CAMERA.tpShoulder, z: start.z + CAMERA.tpDistance };
        expect(near(coach.pos, eye, setter.pos), `${pos} at ${at}, the view`).toBeGreaterThan(PLAYER.shoulder);
      }
  });

  it('for the D the coach goes to the left of the court, and the toss is the same toss from there', () => {
    const toss = (at: number) => {
      const g = drill('OPP', at);
      g.until(8, () => g.sim.ball.lastTouch?.kind === 'feed');
      const [from, t] = [g.sim.ball.lastTouch!.athlete!.pos.clone(), g.sim.simTime];
      expect(inFlight(g)).toBe(true);
      return { from, t: g.sim.simTime - t };
    };
    const [front, back] = [toss(2), toss(1)];
    expect(back.from.x).toBeLessThan(0);
    expect(Math.abs(back.t - front.t)).toBeLessThan(0.05);
    const far = (p: { x: number; z: number }) => Math.hypot(p.x - SETTER_TARGET.x, p.z - SETTER_TARGET.z);
    expect(Math.abs(far(back.from) - far(front.from))).toBeLessThan(0.1);
  });

  it('G moves the coach too: they jog to the other spot, and toss once they are there', () => {
    const g = drill('OPP');
    const coach = g.sim.athletes.find((a) => a.role === 'OPP' && a !== g.host.me)!;
    const spots: number[] = [];
    for (let i = 0; i < 2; i++) {
      const from = coach.pos.x;
      g.press('KeyG');
      // (no jump across the court in a frame)
      expect(Math.abs(coach.pos.x - from)).toBeLessThan(0.2);
      expect(g.until(10, () => g.sim.ball.active && g.sim.ball.lastTouch?.kind === 'feed')).toBe(true);
      expect(Math.hypot(coach.vel.x, coach.vel.z)).toBeLessThan(0.3);
      spots.push(coach.pos.x);
      g.until(20, () => !g.sim.ball.active);
    }
    expect(spots[0]).toBeLessThan(0);
    expect(spots[1]).toBeGreaterThan(3);
  });

  it('G after the toss: the coach stays put until the ball you are running for is over, not across your run-up', () => {
    const g = drill('OPP', 1);
    expect(inFlight(g)).toBe(true);
    const coach = g.sim.athletes.find((a) => a.role === 'OPP' && a !== g.host.me)!;
    const { x } = coach.pos;
    // (at 1 the other row is 4: the setter at 1, and you at the left pin)
    g.press('KeyG');
    for (let f = 0; f < 60; f++) g.frame();
    expect(g.sim.ball.active).toBe(true);
    expect(coach.pos.x).toBeCloseTo(x, 1);
  });

  it('every back-row run is timed to leave the floor clear of the line, as the AI’s is', () => {
    for (const [pos, n] of [
      ['OH', 4],
      ['OPP', 2],
    ] as const)
      for (let i = 0; i < n; i++) {
        const g = drill(pos, 6, [`Digit${i + 1}`]);
        expect(inFlight(g)).toBe(true);
        g.frame();
        const at = g.mode.userAttack()!;
        expect(at.kind === 'ball' || at.kind === 'point').toBe(true);
        expect((at as { behind?: number }).behind).toBe(COURT.attackLine + AI.backRow.clear);
        const plant = g.mode.approachLine().plant!;
        expect(plant.z, `${pos} ${i + 1}`).toBeGreaterThan(COURT.attackLine);
      }
  });

  // out of position the run shown is that of a hitter waiting at its start (`planFromStart`): it stops at the line too
  it('the run shown when you are caught out of position plants where the run from your start does, behind the line', () => {
    for (const pos of ['OH', 'OPP'] as const) {
      const plantFrom = (wander: boolean) => {
        const g = drill(pos, 6);
        // (across the court as the ball leaves the coach: too far to make this one)
        g.until(8, () => g.sim.ball.lastTouch?.kind === 'feed');
        if (wander) g.host.me.place(pos === 'OH' ? 4 : -4, 8.5, 0);
        expect(inFlight(g)).toBe(true);
        g.frame();
        return g.mode.approachLine().plant!.z;
      };
      expect(plantFrom(true), pos).toBeCloseTo(plantFrom(false), 1);
    }
  });

  it('a take-off on or over the 3 m line is BACK-ROW ATTACK and scores nothing (FIVB 13.3.3)', () => {
    for (const z of [COURT.attackLine, 2.4]) {
      const g = drill('OH', 6);
      inFlight(g);
      hit(g, z, COURT.netHeightMen + 0.6);
      expect(banners(g).at(-1)).toContain('BACK-ROW ATTACK');
      expect(g.mode.score).toBe(0);
      expect(g.mode.reps).toBe(1);
      expect(g.mode.streak).toBe(0);
    }
  });

  it('from behind the line, or with the ball not wholly above the net, or from the front row, it is no fault', () => {
    const cases: [number, number, number][] = [
      [6, COURT.attackLine + 0.05, COURT.netHeightMen + 0.6],
      [6, 2.4, COURT.netHeightMen + BALL.radius],
      [4, 2.4, COURT.netHeightMen + 0.6],
    ];
    for (const [at, z, y] of cases) {
      const g = drill('OH', at);
      inFlight(g);
      hit(g, z, y);
      expect(banners(g), `${at} ${z} ${y}`).toEqual([]);
    }
  });

  it('G is the other row and G again is back, each with its own routes', () => {
    const g = drill('OPP');
    expect(g.mode.routes()).toMatchObject({ row: 'front', position: 'OPP' });
    g.press('KeyG');
    expect(g.mode.routes()!.plays.map((p) => p.short)).toEqual(['D', 'Fast D']);
    // (nothing picked: today's D)
    expect(g.mode.routes()!.on).toBe(0);
    expect(g.mode.routes()).toMatchObject({ row: 'back' });
    expect(g.mode.courtPlace()).toBe(5);
    g.press('KeyG');
    expect(g.mode.routes()!.plays).toBe(SETTER_PLAYS.OPP);
    expect(g.mode.courtPlace()).toBe(2);
  });

  it('G after the toss is for the next ball: the set in the air is still the one you were running for', () => {
    const g = drill('OH');
    expect(g.until(8, () => g.sim.ball.lastTouch?.kind === 'feed')).toBe(true);
    g.press('KeyG');
    expect(inFlight(g)).toBe(true);
    const pred = g.sim.ball.ensurePrediction(g.sim.env);
    const p = { x: 0, y: 0, z: 0 };
    pred.posAt(pred.descendThrough(3.1, g.sim.simTime), p);
    expect(p.x).toBeLessThan(-3.5);
    // a front-row rep is judged as one, whatever row you have asked for next
    hit(g, 1.5, COURT.netHeightMen + 0.6);
    expect(banners(g)).toEqual([]);
  });

  it('sets on top of the net are for the front row: from the back row T says so, and the pipe and the D stay where they are', () => {
    for (const pos of ['OH', 'OPP'] as const) {
      const lane = (g: ReturnType<typeof drill>) => (g.mode as unknown as { lane: { z: number } }).lane.z;
      const own = lane(drill(pos, 6));
      // asked for in the back row, and carried there from the front row with G
      const asked = drill(pos, 6, ['KeyT']);
      expect(asked.mode.tight).toBe(false);
      expect(asked.said.at(-1)).toMatch(/front row only/i);
      const carried = drill(pos, undefined, ['KeyT']);
      expect(lane(carried)).toBe(SPIKE_DRILL.tight);
      carried.press('KeyG');
      expect(lane(carried)).toBe(own);
      carried.press('KeyG');
      expect(lane(carried)).toBe(SPIKE_DRILL.tight);
    }
  });

  it('G does nothing for a middle or a setter, and says why', () => {
    for (const pos of ['MB', 'S'] as const) {
      const g = drill(pos);
      const before = g.mode.courtPlace();
      g.press('KeyG');
      expect(g.mode.courtPlace()).toBe(before);
      expect(g.said.at(-1)).toMatch(/back.row/i);
      expect(g.seat.intent.keys).toEqual([]);
    }
  });

  it('with the setter at 1 the opposite is set at the left pin', () => {
    const g = drill('OPP', 4);
    expect(g.host.me.pos.x).toBeLessThan(-4);
    expect(g.mode.routes()).toMatchObject({ position: 'OH', row: 'front' });
  });
});

/** you hit a Perfect ball at 100 km/h from 1 m off the net, and it flies on at `v` until the judge calls it */
function swingAt(
  pos: PositionId,
  at: number | undefined,
  v: { x: number; y: number; z: number },
  o: { x?: number; blocked?: boolean } = {},
) {
  const g = drill(pos, at);
  // (the setter attacks the coach's pass)
  expect(g.until(8, () => g.sim.ball.lastTouch?.kind === (pos === 'S' ? 'feed' : 'set'))).toBe(true);
  const { sim, mode } = g;
  const me = g.host.me;
  if (o.blocked) for (let i = 0; i < 2; i++) mode.cycleBlock();
  const from = { x: o.x ?? 0, y: 3, z: 1 };
  sim.ball.launch(from, v, undefined, 0, sim.simTime);
  sim.ball.lastTouch = { athlete: me, kind: 'set', t: sim.simTime, side: 1 };
  sim.judge.arm(sim.ball);
  sim.ball.lastTouch = { athlete: me, kind: 'spike', t: sim.simTime, side: 1 };
  sim.judge.arm(sim.ball);
  mode.onContact({ athlete: me, kind: 'spike', grade: 'Perfect', speed: 100 / 3.6, point: from } as unknown as ContactEvent);
  if (o.blocked) {
    sim.ball.lastTouch = { athlete: null, kind: 'block', t: sim.simTime, side: -1 } as unknown as typeof sim.ball.lastTouch;
    sim.judge.arm(sim.ball);
  }
  return g;
}

describe('what a rep of the Spike Drill scores', () => {
  const P = SPIKE_DRILL.points;
  const NET = { x: 0, y: -12, z: -14 };
  const LONG = { x: 0, y: 3, z: -24 };
  const WIDE = { x: 0, y: 1, z: -12 };
  const DOWN = { x: 0, y: -1, z: -14 };
  /** every position, and the back row */
  const WHO: [PositionId, number | undefined][] = [
    ['OH', undefined],
    ['OH', 6],
    ['MB', undefined],
    ['OPP', undefined],
    ['OPP', 1],
    ['S', undefined],
  ];
  const over = (g: ReturnType<typeof drill>) => expect(g.until(SPIKE_DRILL.timing.liveMax - 2, () => g.mode.reps === 1)).toBe(true);

  it('a spike into the net, out or round the antenna is their point (FIVB 8.4): it scores nothing, however well timed and hard it was', () => {
    for (const [pos, at] of WHO)
      for (const [v, x, says] of [
        [NET, 0, 'NET'],
        [LONG, 0, 'OUT'],
        [WIDE, 5.5, 'OUT (ANTENNA)'],
      ] as const) {
        const g = swingAt(pos, at, v, { x });
        over(g);
        expect(banners(g), `${pos} ${at} ${says}`).toEqual([`banner ${says} bad`]);
        expect(g.mode.score, `${pos} ${at} ${says}`).toBe(0);
        expect(g.mode.streak).toBe(0);
      }
  });

  it('a kill scores the timing, the speed and the kill', () => {
    for (const [pos, at] of WHO) {
      const g = swingAt(pos, at, DOWN);
      over(g);
      const kill = P.perfect + (100 - P.speedOver) + P.kill;
      expect(banners(g).at(-1), `${pos} ${at}`).toContain('KILL');
      expect([kill, kill + P.onTarget], `${pos} ${at}`).toContain(g.mode.score);
      expect(g.mode.streak).toBe(1);
    }
  });

  it('a ball off their block and out is your point: it scores the timing and the tool', () => {
    const g = swingAt('OH', undefined, LONG, { blocked: true });
    over(g);
    expect(banners(g)).toEqual([`banner TOOLED  +${P.perfect + P.tooled} neutral`]);
    expect(g.mode.score).toBe(P.perfect + P.tooled);
  });

  it('a joust you win scores when it lands in, and nothing when you push it out', () => {
    for (const [v, says, scores] of [
      [DOWN, 'JOUST WON', true],
      [LONG, 'OUT', false],
    ] as const) {
      const g = swingAt('OH', undefined, v);
      // (`ContactSystem.release`: a ball that goes over to them was last yours)
      const { sim } = g;
      sim.ball.lastTouch = { athlete: g.host.me, kind: 'block', t: sim.simTime, side: 1, joust: true };
      sim.judge.arm(sim.ball);
      // (off the target zone, which has a label of its own)
      (g.mode as unknown as { zone: object }).zone = { name: '', x0: 9, x1: 9, z0: 9, z1: 9 };
      over(g);
      expect(banners(g).at(-1)).toContain(says);
      expect(g.mode.score > 0, says).toBe(scores);
    }
  });

  it('a rep that runs out of time with your ball uncalled has won nothing, and scores nothing', () => {
    const g = swingAt('OH', undefined, { x: 0, y: 30, z: 0 });
    (g.mode as unknown as { t: number }).t = SPIKE_DRILL.timing.liveMax;
    g.frame();
    expect(g.mode.reps).toBe(1);
    expect(g.mode.score).toBe(0);
  });
});
