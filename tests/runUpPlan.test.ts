import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER, SIM } from '../src/config';
import { planToPoint, predictJump, simulateApproach, type ApproachPlan, type RunShape } from '../src/game/approach';
import { Athlete } from '../src/game/athlete';

/** an outside hitter `x`, `z` on their half, still moving at `vx`, `vz` */
function hitter(x: number, z: number, vx = 0, vz = 0): Athlete {
  const a = new Athlete('OH', 1);
  a.place(x, z, 0);
  a.vel.set(vx, 0, vz);
  return a;
}

/** a ball `inT` s from now at the top of a full jump, off the net at the left pin or inside it */
const ball = (a: Athlete, x: number) => new THREE.Vector3(x, a.standReach - 0.16 + a.jumpMax, 0.9);

const HOLD = PLAYER.loadMax - 0.02;

/** the plan's own run played from the start to `tStart`, with nothing shared: where the feet come down to the ball */
function played(a: Athlete, p: ApproachPlan, tStart = p.tStart): { x: number; z: number; along: number } {
  const r = simulateApproach(a, 0, tStart, p.tPress, HOLD, p.dir, 0, 0, p.tc, p.bend, p.total, p.carry, p.open, p.hurry);
  return { x: r.pos.x, z: r.pos.z, along: (r.pos.x - a.pos.x) * p.dir.x + (r.pos.z - a.pos.z) * p.dir.z };
}

describe('planning a run-up tries many starts and stands through the wait before them once', () => {
  const RUNS: [string, RunShape, Athlete, number, number][] = [
    ['a straight run', false, hitter(-4.6, 4), -4, 2.4],
    ["a player's run, moving across as the set goes up", 'bend', hitter(-3, 5, -2.5, 1), -4, 2.2],
    ["an AI hitter's run, slow at first", true, hitter(-4.8, 4.2, 0.5, -0.3), -4.1, 2.6],
    ["an AI hitter's run inside", true, hitter(-4.8, 3.7), -1, 2.2],
  ];
  it.each(RUNS)('%s comes out as if every start had been played in full', (_name, shape, a, x, tc) => {
    const p = planToPoint(a, 0, ball(a, x), tc, 0, 0, HOLD, 0, shape)!;
    const at = played(a, p);
    // (to the last bit: the same run, not one like it)
    expect([at.x, at.z]).toEqual([p.feet.x, p.feet.z]);
    // and it is the last start that gets there: one step later is too late
    expect(at.along).toBeGreaterThan(p.total);
    expect(played(a, p, p.tStart + 1 / SIM.hz).along).toBeLessThanOrEqual(p.total);
  });

  /** what a body may still be in the middle of as it waits, `a` having run for a moment by then */
  const BUSY: [string, (a: Athlete) => void][] = [
    ['running, and turning', () => {}],
    ['gone down on a knee after a hard pass out to the side', (a) => a.passed(0, 26, { way: 'side', amount: 1, side: 1 }, 0.6)],
    ['pushed back by one high on the chest', (a) => a.passed(0, 26, { way: 'back', amount: 1, side: 1, off: 1 })],
    [
      'coming back under the net out wide, bent low',
      (a) => (a.pos.set(5.3, 0, -1), a.vel.set(0, 0, 3), void Object.assign(a, { sprint: 1, down: 1 })),
    ],
    ['just landed', (a) => void Object.assign(a, { state: 'land', stateT: 0 })],
  ];
  it.each(BUSY)(
    'what a body changes while it waits is all in `standing`: %s, and put back, it goes on exactly as it did',
    (_name, busy) => {
      const own = (a: Athlete) => JSON.stringify(a, (k, v: unknown) => (k === 'id' ? undefined : v === -Infinity ? 'never' : v));
      const a = hitter(2, 5, 3, -2);
      a.cmd.faceYaw = 1;
      const wait = (from: number, n: number) => {
        for (let i = 0; i < n; i++) a.step(1 / SIM.hz, from + (i + 1) / SIM.hz);
      };
      busy(a);
      wait(0, 7);
      const then = a.standing();
      const before = own(a);
      wait(7 / SIM.hz, 60);
      const after = own(a);
      expect(after).not.toBe(before);
      a.standAs(then);
      expect(own(a)).toBe(before);
      wait(7 / SIM.hz, 60);
      expect(own(a)).toBe(after);
    },
  );

  // (a field of a body that only some waits write would slip past the five above: a new one is named here or noted there)
  it('every field of a body is in `standing`, or is one that no wait writes', () => {
    const UNWRITTEN = [
      ...['id', 'role', 'side', 'team', 'isUser', 'hand', 'jersey', 'name', 'number', 'ai', 'stats', 'height', 'standReach', 'jumpMax'],
      // what others tell it, and what it is doing with its hands and eyes
      ...['cmd', 'action', 'lastAction', 'serving', 'hitting', 'lastTouchT', 'reachUp', 'readyAmount', 'lookAt', 'gaze', 'airIntent'],
      ...[
        'aiAim',
        'ballPos',
        'ballVel',
        'alert',
        'low',
        'sent',
        'sentHands',
        'splitT',
        'swingCarry',
        'blockShape',
        'shapeTravel',
        'blockPlan',
      ],
      ...['onStep', 'onLand', 'onTakeoff', 'rpos', 'ryaw'],
      // (which side the referee's stand is on, and who goes round whom at the net: the simulation and the AI's steering say so)
      ...['refSide', 'rounds'],
      // its jump, its dive, its hurdle and its last pass (a wait ends before the plant, and starts none of them)
      ...['loadT', 'loadApproach', 'loadRelease', 'jumpH', 'takeoffT', 'takeoffY', 'takeoffYaw', 'takeoffPos', 'peakY', 'airT'],
      // (the closing steps of a block are your jump's: the button starts them, and a wait has none)
      ...['closing', 'closed'],
      ...['airNudge', 'jumpSets', 'hopH', 'lunge', 'reachX', 'diveUpT', 'diveBlocked', 'hurdleDir', 'hurdleT', 'hurdleLead'],
      ...['passT', 'passHard', 'passDown', 'goesOn', 'goesT', 'openBoard', 'chaseSide', 'pointOn'],
      // (`landImpact`: written as it comes down. `through`, `plantCarry` and `plantEven` go back to an ordinary plant's as a
      // serve's run ends, and a body that plans a run is never on one: `simulateApproach` does not copy `through`)
      ...['landImpact', 'through', 'plantCarry', 'plantEven'],
    ];
    const a = new Athlete('OH', 1);
    const noted = ['pos', 'prevPos', 'vel', ...Object.keys(a.standing().rest)];
    expect(Object.keys(a).sort()).toEqual([...noted, ...UNWRITTEN].sort());
  });

  it('a jump looked ahead of is the jump that is made: the plant, the turn in it and the top', () => {
    for (const turned of [0.5, -1.2, 2.6])
      for (const at of [1, 20, 45, 60]) {
        const a = hitter(-3, 3, -1, -5);
        a.cmd.faceYaw = turned;
        a.jumpPress();
        const release = 0.3;
        const step = (i: number) => {
          if (a.state === 'load' && i / SIM.hz >= release - 1e-9) a.jumpRelease();
          a.step(1 / SIM.hz, (i + 1) / SIM.hz);
        };
        for (let i = 0; i < at; i++) step(i);
        const seen = predictJump(a, at / SIM.hz, release)!;
        let i = at;
        while (a.state === 'load' || a.vel.y > 0) step(i++);
        expect(seen.t).toBeCloseTo(i / SIM.hz, 9);
        const met = a.idealContact(new THREE.Vector3());
        expect(seen.contact.distanceTo(met), `turned ${turned}, seen after ${at} steps`).toBeLessThan(1e-9);
      }
  });

  describe('the work', () => {
    afterEach(() => vi.restoreAllMocks());
    it("a player's plan steps the body less than half as often as playing every start in full", () => {
      const a = hitter(-4.6, 4);
      const step = vi.spyOn(Athlete.prototype, 'step');
      const p = planToPoint(a, 0, ball(a, -4), 2.4, 0, 0, HOLD, 0, false)!;
      // (12 runs of the whole time to the ball for each jump height it tries, and it tries at least one)
      expect(step.mock.calls.length).toBeLessThan((12 * p.tc * SIM.hz) / 2);
    });
  });
});
