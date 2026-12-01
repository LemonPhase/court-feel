import { describe, expect, it } from 'vitest';
import { BALL, SIM, type PositionId } from '../src/config';
import type { V3 } from '../src/physics/ball';
import { headlessGame } from './headlessGame';
import { DT, scene } from './scene';

// Where the ball is going is worked out when somebody first asks after a touch, and kept until the
// next one. Many ask: a brain inside its step, the contact system, the drill after the ball has
// moved, and between steps the app's frame loop (the player's timing cue, the set coming to them),
// an autopilot and the landing marker. Which of them is first depends on which ticks a drawn frame
// falls between, and a headless run, a replay from a log of commands and another machine do not
// share that. So what the answer says cannot depend on who asked, when, or how often: the flight
// belongs to the ball, and is dated from the ball.

const NO_SPIN: V3 = { x: 0, y: 0, z: 0 };

/** the Mini Rally with nobody's hands, and the reads the app's frame loop makes of every athlete */
function rally(pos: PositionId, seed: number, seconds: number, reads: 'nobody' | 'every step' | 'every frame') {
  const game = headlessGame('rally', pos, seed);
  const { sim } = game;
  let floated = 0;
  const watch = () => {
    if (sim.ball.active && sim.ball.floating) floated++;
  };
  // what `Game.fixedStep` and `Game.advance` read of the player's athlete, read of everyone
  const read = () => {
    for (const a of sim.athletes) {
      sim.contact.ideal(a, sim.simTime, 0.9);
      sim.contact.setPreview(a);
    }
  };
  for (let f = 0; f < seconds * 60; f++) {
    game.frame(undefined, () => {
      watch();
      if (reads === 'every step') read();
    });
    if (reads === 'every frame') read();
  }
  return { touches: game.touches, outcomes: game.outcomes, floated };
}

/** a serve from behind their end line that comes down in the middle of our court: spun, or a float (`knuckle` 1) */
const SERVE = { from: { x: 0.4, y: 3.1, z: -9.3 }, v: { x: -0.2, y: 2.2, z: 16.5 } };

/**
 * A passer's brain asks, inside step `step` and at no other time, when the serve is nearest its
 * platform. `lookers`: before that, somebody else looks at the same ball between every two steps,
 * as the frame loop does. What the brain is told.
 */
function told(knuckle: number, step: number, lookers: boolean): number {
  const s = scene();
  let asking = false;
  let said = NaN;
  const passer = s.athlete(
    'L',
    1,
    { x: 0, z: 5 },
    {
      brain: (a) => ({
        athlete: a,
        step: (_dt, g) => {
          if (asking) said = g.contact.ideal(a, g.simTime, 2)?.t ?? NaN;
        },
      }),
    },
  );
  s.sim.ball.launch(SERVE.from, SERVE.v, NO_SPIN, knuckle, s.sim.simTime, 11);
  const look = () => {
    if (lookers) s.sim.contact.ideal(passer, s.sim.simTime, 2);
  };
  look();
  for (let i = 1; i < step; i++) {
    s.step();
    look();
  }
  asking = true;
  s.step();
  return said;
}

describe('where the ball is going does not depend on who looks, or when', () => {
  it('the Mini Rally plays the same touches and points with the frame loop reading between steps', () => {
    // (one seed and 20 s, three times over: the reads of twelve athletes after every step are the
    // cost, and CI's machine is half as fast. Their first serve is in the air a little after 4 s)
    const alone = rally('OH', 3, 20, 'nobody');
    // (their serve is a float most of the time: the rally has floats in the air, read again as they fly)
    expect(alone.touches.length).toBeGreaterThan(3);
    expect(alone.floated).toBeGreaterThan(SIM.hz * 0.5);
    for (const reads of ['every step', 'every frame'] as const) {
      const watched = rally('OH', 3, 20, reads);
      expect(watched.touches, `read ${reads}`).toEqual(alone.touches);
      expect(watched.outcomes, `read ${reads}`).toEqual(alone.outcomes);
    }
  });

  it('a brain is told the same of a spun serve whether or not somebody looked before it', () => {
    for (const step of [1, 2, 9, 31, 63]) {
      const t = told(0, step, false);
      expect(t).toBeGreaterThan(0);
      expect(told(0, step, true), `asked in step ${step}`).toBe(t);
    }
  });

  it('and the same of a float: what is seen of it is fixed when it is looked at again, not when somebody asks', () => {
    // a float's path is looked at again every `readSteps` steps, and what is seen is a reaction
    // time old (`BALL.float.read`). The steps asked in are between two looks, early in the flight
    // and after it has flown for longer than that
    const old = Math.round(BALL.float.read / DT);
    for (const step of [2, 7, old + 7, old + 22, old + 39]) {
      expect((step - 1) % BALL.float.readSteps).not.toBe(0);
      const t = told(1, step, false);
      expect(t).toBeGreaterThan(0);
      expect(told(1, step, true), `asked in step ${step}`).toBe(t);
    }
  });

  it('the flight is dated from the ball: after the step at a time the ball is where the flight had it then, and it comes down in the step the flight said', () => {
    // after a whole step everything is at the clock's time: the athletes, the ball, the judge's
    // call. Whoever asks first, inside a step (a brain, its clock already on the next) or between two
    for (const first of ['between steps', 'in a step'] as const) {
      let down = -1;
      const s = scene({
        hooks: {
          ballEvent: (e) => {
            if (e.kind === 'floor' && down < 0) down = s.sim.simTime;
          },
        },
      });
      const { sim } = s;
      s.athlete(
        'L',
        1,
        { x: 3, z: 2 },
        {
          brain: (a) => ({
            athlete: a,
            step: (_dt, g) => {
              if (first === 'in a step') g.ball.ensurePrediction(g.env);
            },
          }),
        },
      );
      // (the clock has run before the ball is sent: at time 0 every date is the same)
      s.step(3);
      s.send({ from: SERVE.from, v: SERVE.v });
      if (first === 'between steps') sim.ball.ensurePrediction(sim.env);
      const at: V3 = { x: 0, y: 0, z: 0 };
      let off = 0;
      s.run(2, () => {
        sim.ball.ensurePrediction(sim.env).posAt(sim.simTime, at);
        off = Math.max(off, Math.hypot(at.x - sim.ball.pos.x, at.y - sim.ball.pos.y, at.z - sim.ball.pos.z));
        return down > 0;
      });
      // (the flight is kept in single precision)
      expect(off, `asked first ${first}`).toBeLessThan(1e-4);
      expect(down, `asked first ${first}`).toBeGreaterThan(0.5);
      expect(sim.ball.ensurePrediction(sim.env).landT, `asked first ${first}`).toBeCloseTo(down, 9);
    }
  });
});
