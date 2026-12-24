import { describe, expect, it } from 'vitest';
import { wrapAngle } from '../src/core/mathx';
import { laneFor, quickSpot } from '../src/game/plays';
import { USER_SLOT } from '../src/ai/team';
import { HitterBrain } from '../src/ai/hitter';
import { Athlete } from '../src/game/athlete';
import { applyCalls, type CallHitters } from '../src/game/callRuns';
import { SetterCalls } from '../src/game/setterCalls';
import { scene } from './scene';

/** the middle has this long (s) after the setter's call to turn to the setter: a reaction and the turn */
const SETTLE = 0.5;
/**
 * How near the circle (m) "about the quick's distance" is. A setter who takes the ball right beside the
 * middle leaves it 2 m to back away, and about half a metre short of its circle when its run must start.
 */
const NEAR = 0.6;

// Off a semi-system pass the setter is pulled off the net, and a real middle goes with them: it
// keeps about the distance from the setter it will hit the quick at, runs its approach round the
// setter rather than at the net, and keeps its body open to the setter, watching them and the ball
// (MatusGib, 2026-12-06; USA Volleyball, "Pro tips for attacking middle blockers": "open up
// quickly, and work at keeping desirable spacing between themselves and the setter"). Not: wait at
// the in-system start, facing the net, and run the in-system quick at the net.

/** a Mini Rally home team (you at outside, the middle the AI's), the libero passing to (x, z) */
function semiPass(x: number, z: number, seed = 7) {
  const s = scene({ seed });
  const { sim } = s;
  const team = s.team(1, { user: USER_SLOT.OH, place: 'receive' });
  const mb = team.players.get('MB')!;
  const h = team.brains.get(mb)!.hitter!;
  s.send(
    { from: { x: 2.4, y: 0.85, z: 6.0 }, to: { x, y: 2.5, z }, apex: 4.1 },
    { athlete: team.players.get('L')!, kind: 'pass', side: 1 },
  );
  // play until the setter's call
  s.run(2, () => !!team.read);
  const read = team.read!;
  expect(read.call, `a pass to (${x}, ${z})`).toBe('semi');
  expect(h.inFront, 'the middle runs a quick off this pass').toBeDefined();
  /** where the middle meets the quick, and how far that is from where the setter takes the ball */
  const contact = quickSpot(read.at.x, 1, h.inFront);
  const R = Math.hypot(contact.x - read.at.x, contact.z - read.at.z);
  /** every frame from the call to the middle's plant: its distance from the setter, and how far its body is turned from them */
  const frames: { t: number; d: number; turn: number; running: boolean }[] = [];
  const t0 = sim.simTime;
  s.run(3, () => {
    const dx = read.at.x - mb.pos.x;
    const dz = read.at.z - mb.pos.z;
    // (yaw 0 faces -z: the facing (sin yaw, cos yaw) is -z at yaw 0, see dirFromYaw)
    const toSetter = Math.atan2(-dx, -dz);
    frames.push({
      t: sim.simTime - t0,
      d: Math.hypot(dx, dz),
      turn: Math.abs(wrapAngle(mb.yaw - toSetter)),
      running: h.phase === 'approach',
    });
    return mb.state === 'load' || mb.state === 'air';
  });
  return { frames, R, h, mb, read };
}

/** the two quicks the pass allows: a shoot in front of the setter, and a back 1 with them pulled past the middle */
const PASSES: [string, number, number][] = [
  ['a shoot', 1.1, 2.4],
  ['a shoot, the setter pulled along the net too', 2.0, 2.0],
  ['a back 1, the setter pulled past the middle', -1.2, 2.2],
];

describe('semi-system: the middle goes with the setter', () => {
  for (const [what, x, z] of PASSES) {
    it(`${what}: the middle keeps about the quick's distance from the setter, from the start of its run to its plant`, () => {
      const { frames, R, h, mb } = semiPass(x, z);
      expect(h.plan, 'it runs the quick').not.toBeNull();
      expect(mb.state === 'load' || mb.state === 'air', 'it plants for the quick').toBe(true);
      // (before the run it heads out to the circle: a setter who takes the ball right beside it is 2 m to back away from)
      const from = frames.findIndex((f) => f.running);
      expect(from, 'it runs').toBeGreaterThanOrEqual(0);
      for (const f of frames.slice(from))
        expect(
          Math.abs(f.d - R),
          `at ${f.t.toFixed(2)} s it is ${f.d.toFixed(2)} m from the setter (the quick: ${R.toFixed(2)} m)`,
        ).toBeLessThan(NEAR);
    });

    it(`${what}: its body is open to the setter, who is in sight, until the plant`, () => {
      const { frames } = semiPass(x, z);
      // (turned less than 1 rad from the setter: the head turns another 1.2 to see them and the ball)
      for (const f of frames.filter((f) => f.t >= SETTLE))
        expect(f.turn, `at ${f.t.toFixed(2)} s its body is turned ${f.turn.toFixed(2)} rad from the setter`).toBeLessThan(1);
    });
  }

  it('the run goes round the setter: it starts further from the net than the quick, at about the same distance from the setter', () => {
    const { frames, R, h } = semiPass(1.1, 2.4);
    const start = frames.find((f) => f.running)!;
    expect(start, 'it runs').toBeDefined();
    expect(Math.abs(start.d - R)).toBeLessThan(NEAR);
    expect(h.plan!.from.z).toBeGreaterThan(h.plan!.contact.z + 1);
  });

  it('a call made again on the same spot (a new read of the same setter) does not plan its quick again: a back 1', () => {
    const s = scene({ seed: 7 });
    const team = s.team(1, { user: USER_SLOT.OH, place: 'receive' });
    const mb = team.players.get('MB')!;
    const h = team.brains.get(mb)!.hitter!;
    s.send(
      { from: { x: 2.4, y: 0.85, z: 6.0 }, to: { x: -1.2, y: 2.5, z: 2.2 }, apex: 4.1 },
      { athlete: team.players.get('L')!, kind: 'pass', side: 1 },
    );
    s.run(2, () => !!team.read);
    expect(team.read!.call).toBe('semi');
    s.run(3, () => h.phase === 'approach');
    const plan = h.plan;
    expect(plan, 'it plans the quick').not.toBeNull();
    expect(plan!.tStart, 'planned before its run is under way').toBeGreaterThan(s.sim.simTime + 0.1);
    // (the same spot, as a new object every step: as a call applied each frame would give it)
    s.run(3, () => {
      if (h.around) h.around = { x: h.around.x, z: h.around.z };
      return mb.state === 'load' || mb.state === 'air';
    });
    expect(mb.state === 'load' || mb.state === 'air', 'it plants for the quick').toBe(true);
    expect(h.plan, 'the quick it planned').toBe(plan);
  });

  it('with no first ball of ours in play (the set made, the rally over) the middle no longer goes round that setter: it keeps to its own start', () => {
    const s = scene({ seed: 7 });
    const lane = laneFor('MB', 1);
    const a = s.athlete('MB', 1, { x: lane.sx, z: lane.sz, yaw: 0 });
    const brain = new HitterBrain(a, lane);
    s.sim.setBrain(a, brain);
    // what the last semi-system pass left: the shoot, round where the setter took it
    brain.inFront = 2.4;
    brain.around = { x: 1.1, z: 2.4 };
    s.run(1);
    expect(Math.hypot(a.pos.x - brain.start.x, a.pos.z - brain.start.z)).toBeLessThan(0.1);
  });

  it('in system the middle still runs the 1 from its own start, facing the net', () => {
    const s = scene({ seed: 7 });
    const team = s.team(1, { user: USER_SLOT.OH, place: 'receive' });
    const h = team.brains.get(team.players.get('MB')!)!.hitter!;
    s.send(
      { from: { x: 2.4, y: 0.85, z: 6.0 }, to: { x: 1.1, y: 2.5, z: 0.8 }, apex: 4.1 },
      { athlete: team.players.get('L')!, kind: 'pass', side: 1 },
    );
    s.run(2, () => !!team.read);
    expect(team.read!.call).toBe('in');
    expect(h.inFront).toBeUndefined();
    s.run(3, () => h.phase === 'approach');
    expect(h.plan!.runYaw).toBeCloseTo(0, 6);
  });

  it('you as the setter: off your semi-system pass the middle on its quick goes round where you take it; in system it does not', () => {
    const calls = new SetterCalls();
    const a = new Athlete('MB', 1);
    const brain = new HitterBrain(a, laneFor('MB', 1));
    const hitters: CallHitters = new Map([['MB', { a, brain }]]);
    calls.lock(false, { x: 1.1, z: 2.4, side: 1 });
    applyCalls(hitters, calls, false);
    expect(calls.play('MB').short).toBe('Shoot');
    expect(brain.around).toEqual({ x: 1.1, z: 2.4 });
    calls.nextBall();
    calls.lock();
    applyCalls(hitters, calls, false);
    expect(brain.around).toBeNull();
  });
});
