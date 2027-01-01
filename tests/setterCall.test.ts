import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AI, CONTACT, COURT, MATCH, PLAYBOOK, type PositionId } from '../src/config';
import { Athlete } from '../src/game/athlete';
import {
  attackHeight,
  D_PLAY,
  handSetAllowed,
  laneFor,
  LANES,
  needsGoodPass,
  PIPE_HIGH_Z,
  SET_PLAYS,
  SETTER_SPOT,
  SETTER_TARGET,
  setterTouchY,
} from '../src/game/plays';
import { HitterBrain } from '../src/ai/hitter';
import { Rotation, type Slot } from '../src/game/rotation';
import { offNet } from '../src/game/passZone';
import { startCallRuns } from '../src/game/callRuns';
import { SetterCalls } from '../src/game/setterCalls';
import { highSpot } from '../src/game/setFlight';
import { USER_SLOT, type SetterRead } from '../src/ai/team';
import { scene } from './scene';
import { headlessGame } from './headlessGame';

/**
 * A Mini Rally home team with the user in `pos`, in a real simulation: the six of them, the ball,
 * the clock and the dice.
 */
function homeTeam(pos: PositionId, seed = 7) {
  const s = scene({ seed });
  const { sim } = s;
  const ball = sim.ball;
  const team = s.team(1, { user: USER_SLOT[pos], place: 'receive' });
  const me = team.user!;
  const reads: { r: SetterRead; t: number }[] = [];
  team.onRead = (r) => reads.push({ r: { ...r }, t: sim.simTime });
  /** the libero passes from the back court to (x, z) at the setter's hands height */
  const pass = (x: number, z: number) => {
    s.send(
      { from: { x: 2.4, y: 0.85, z: 6.0 }, to: { x, y: 2.5, z }, apex: 4.1 },
      { athlete: team.players.get('L')!, kind: 'pass', side: 1 },
    );
  };
  /** our setter digs the first ball from his defence spot, aimed where a first ball by him goes */
  const setterDigs = () => {
    const setter = team.players.get('S')!;
    const d = team.formSpot('defense', 'S');
    setter.place(d.x, d.z, 0);
    const T = team.firstBallTarget(setter);
    s.send({ from: { x: d.x, y: 0.75, z: d.z }, to: T, apex: T.apex }, { athlete: setter, kind: 'dig', side: 1 });
  };
  /**
   * Play until the setter would touch it: the ball drops to their hands. A setter who has gone up
   * for a pass in system has their hands up there with them and the ball is in them sooner
   * (`SetterBrain` takes it `CONTACT.setRadius` from its hands point): the play stops on the step
   * before they send it, so the first ball is still the ball's last touch and the call can be asked.
   */
  const flight = () => {
    const first = ball.lastTouch;
    const setter = team.players.get('S')!;
    const hands = setter.height + 0.17 + 0.45;
    const brain = team.brains.get(setter)?.setter;
    const at = new THREE.Vector3();
    const inHands = () => {
      if (!brain) return false;
      brain.handsPoint(at);
      return Math.hypot(ball.pos.x - at.x, ball.pos.y - at.y, ball.pos.z - at.z) < CONTACT.setRadius;
    };
    s.run(3, () => ball.vel.y < 0 && (ball.pos.y < hands || inHands()));
    // (nobody has played the second ball yet: what the tests ask next is asked of the first ball)
    expect(ball.lastTouch).toBe(first);
  };
  return { s, sim, team, me, ball, reads, pass, setterDigs, flight };
}

/** this AI pin is on its run in (a fast set: one waiting for a high ball stands off the net until it is set) */
const running = (team: ReturnType<typeof homeTeam>['team'], slot: 'OH1' | 'OPP') =>
  team.brains.get(team.players.get(slot)!)!.hitter!.phase !== 'ready';

describe("the setter's call on the pass (Mini Rally)", () => {
  it('a pass to the target is called in system, once, a moment after the pass', () => {
    const { team, reads, pass, flight } = homeTeam('OH');
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    flight();
    expect(reads).toHaveLength(1);
    expect(reads[0].r.call).toBe('in');
    expect(reads[0].t).toBeGreaterThanOrEqual(AI.setterRead - 1e-9);
    // in good time to change an approach: well before the setter touches it
    expect(reads[0].t).toBeLessThan(AI.setterRead + 0.05);
    expect(team.read?.off).toBeLessThan(0.5);
  });

  it('the middle runs a quick on every pass the setter calls in system, off a semi-system pass only from inside the 3 m line, and on none they call high', () => {
    let quicks = 0;
    for (let z = 1.0; z < 3.9; z += 0.1) {
      const { s, sim, team, pass } = homeTeam('OH');
      pass(SETTER_SPOT.x, z);
      s.step(31);
      const quick = team.passToSetter(sim) !== null;
      s.step(9);
      const call = team.read?.call;
      const at = `a pass ${z.toFixed(2)} m off (${call})`;
      if (call === 'in') expect(quick, at).toBe(true);
      if (call === 'out') expect(quick, at).toBe(false);
      if (z < AI.zones.semiQuickMax - 0.2) expect(quick, at).toBe(true);
      if (z > AI.zones.semiQuickMax + 0.2) expect(quick, at).toBe(false);
      if (quick) quicks++;
    }
    // (the sweep crosses the line: some on, some off)
    expect(quicks).toBeGreaterThan(3);
    expect(quicks).toBeLessThan(27);
  });

  it('a pass more than 3.5 m off the net is called out of system ("high")', () => {
    const { team, reads, pass, flight } = homeTeam('OH');
    pass(SETTER_SPOT.x + 0.4, SETTER_SPOT.z + 3.2);
    flight();
    expect(reads).toHaveLength(1);
    expect(reads[0].r.call).toBe('out');
    expect(offNet(team.read!.at, 1)).toBeGreaterThan(AI.zones.semiMax);
  });

  it('a ball that is quick to the setter, hard across the court and far from a pin all at once can only go up high; with only two of the three the call is what the spot says (MatusGib, 2026-12-14)', () => {
    const call = (from: { x: number; z: number }, to: { x: number; z: number }, time: number) => {
      const { s, team, flight } = homeTeam('OH');
      s.send(
        { from: { ...from, y: 0.85 }, to: { ...to, y: setterTouchY(team.players.get('S')) }, time },
        { athlete: team.players.get('L')!, kind: 'dig', side: 1 },
      );
      flight();
      return team.read!.call;
    };
    const far = { x: 3, z: 0.9 };
    expect(call({ x: -3, z: 6 }, far, 0.8)).toBe('out');
    // the same ball with time under it; to the setter's spot; a short one, slow across the court
    expect(call({ x: -3, z: 6 }, far, 1.5)).toBe('in');
    expect(call({ x: -3, z: 6 }, SETTER_SPOT, 0.8)).toBe('in');
    expect(call({ x: 2.6, z: 3 }, far, 0.8)).toBe('in');
  });

  it('the same ball to you as the setter is called high too, and is in system with time under it', () => {
    const call = (time: number) => {
      const { s, sim, team, me } = homeTeam('S');
      const to = { x: 3, y: setterTouchY(me), z: 0.9 };
      s.send({ from: { x: -3, y: 0.85, z: 6 }, to, time }, { athlete: team.players.get('L')!, kind: 'dig', side: 1 });
      return startCallRuns(sim, me, new Map(), new SetterCalls());
    };
    expect(call(0.8)).toBe('out');
    expect(call(1.5)).toBe('in');
  });

  it('the set follows the call: a called go is fast in system and a high ball out of system', () => {
    const go = SET_PLAYS.OH!.find((p) => p.short === 'Go')!;
    expect(needsGoodPass(go)).toBe(true);
    for (const [z, out] of [
      [SETTER_TARGET.z, false],
      [SETTER_SPOT.z + 3.2, true],
    ] as const) {
      const { sim, team, me, pass, flight } = homeTeam('OH');
      team.userPlay = go;
      team.userSetBias = 1;
      pass(SETTER_TARGET.x, z);
      flight();
      expect(team.read!.call).toBe(out ? 'out' : 'in');
      // the setter is wherever: the call decides, not where they ended up standing
      const setter = team.players.get('S')!;
      setter.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
      const set = team.callSet(sim, setter);
      expect(set.hitter).toBe(me);
      const above = set.apex - attackHeight(me);
      if (out) expect(above).toBeGreaterThanOrEqual(LANES.OH.apexAbove + 0.4 - 1e-6);
      else expect(above).toBeCloseTo(go.lane.apexAbove, 1);
    }
  });

  it('a pin hitter who called an inside set gets the high ball out of system at the pin, the inside set in system', () => {
    for (const [pos, short] of [
      ['OH', '3'],
      ['OH', '2'],
      ['OPP', 'Back 2'],
      ['OPP', 'X'],
    ] as const) {
      const inside = SET_PLAYS[pos]!.find((p) => p.short === short)!;
      const pin = laneFor(pos, 1);
      for (const [z, out] of [
        [SETTER_TARGET.z, false],
        [SETTER_SPOT.z + 3.2, true],
      ] as const) {
        const { sim, team, me, pass, flight } = homeTeam(pos);
        team.userPlay = inside;
        team.userSetBias = 1;
        pass(SETTER_TARGET.x, z);
        flight();
        expect(team.read!.call).toBe(out ? 'out' : 'in');
        const setter = team.players.get('S')!;
        setter.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
        const set = team.callSet(sim, setter);
        expect(set.hitter).toBe(me);
        // (from 3.85 m off the net the high ball is already aimed a little further in: highSpot)
        const at = out ? highSpot(pin, offNet(sim.ball.pos, 1), 1) : inside.lane;
        expect(set.target.x).toBeCloseTo(at.x, 6);
        expect(set.target.z).toBeCloseTo(at.z, 6);
        if (out) expect(set.apex - attackHeight(me)).toBeGreaterThanOrEqual(pin.apexAbove + CONTACT.highSet.up - 1e-6);
      }
    }
  });

  it('the setter sets the ball they called: a call you change after it is for the next ball', () => {
    const high = SET_PLAYS.OH!.find((p) => p.short === 'High')!;
    const go = SET_PLAYS.OH!.find((p) => p.short === 'Go')!;
    const { s, sim, team, me, ball, pass, flight } = homeTeam('OH');
    team.userPlay = high;
    team.userSetBias = 1;
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    flight();
    expect(team.read!.call).toBe('in');
    // you call a go once the setter has called the pass: they still set the high ball
    team.userPlay = go;
    expect(team.callLocked).toBe(true);
    expect(team.userPlay).toBe(high);
    const setter = team.players.get('S')!;
    const set = team.callSet(sim, setter);
    expect(set.hitter).toBe(me);
    expect(set.apex - attackHeight(me)).toBeCloseTo(LANES.OH.apexAbove, 6);
    // the ball is set: it is still ours to attack, and your go waits for the next ball
    ball.lastTouch = { athlete: setter, kind: 'set', t: sim.simTime, side: 1 };
    s.step(1);
    expect(team.callLocked).toBe(true);
    expect(team.userPlay).toBe(high);
    // their touch: the ball the setter called is played out, and your go is on
    ball.lastTouch = { athlete: null, kind: 'dig', t: sim.simTime, side: -1 };
    s.step(1);
    expect(team.callLocked).toBe(false);
    expect(team.userPlay).toBe(go);
  });

  it('no quick the setter did not call: an opposite who switches to the back 1 after the call gets the high back set', () => {
    const back = SET_PLAYS.OPP!.find((p) => p.short === 'Back')!;
    const back1 = SET_PLAYS.OPP!.find((p) => p.short === 'Back 1')!;
    expect(back1.inFront).toBeDefined();
    const { sim, team, me, pass, flight } = homeTeam('OPP');
    team.userPlay = back;
    team.userSetBias = 1;
    pass(SETTER_TARGET.x, SETTER_TARGET.z);
    flight();
    expect(team.read!.call).toBe('in');
    team.userPlay = back1;
    const set = team.callSet(sim, team.players.get('S')!);
    expect(set.hitter).toBe(me);
    // the high ball to the pin, not a quick timed to the jump
    expect(set.time).toBeUndefined();
    expect(set.apex - attackHeight(me)).toBeCloseTo(back.lane.apexAbove, 6);
  });

  it('the setter running down a bad pass does not change the call that was made', () => {
    const { sim, team, pass, flight } = homeTeam('OPP');
    team.userPlay = SET_PLAYS.OPP!.find((p) => p.short === 'Fast')!;
    team.userSetBias = 1;
    pass(SETTER_SPOT.x - 1.2, SETTER_SPOT.z + 3.2);
    flight();
    expect(team.read!.call).toBe('out');
    // even taken right on the setter's spot, the set is the high one that was called
    const setter = team.players.get('S')!;
    setter.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
    const set = team.callSet(sim, setter);
    expect(set.apex - attackHeight(team.user!)).toBeGreaterThan(LANES.OPP.apexAbove);
  });
});

describe('when our setter plays the first ball (Mini Rally)', () => {
  it('he digs it high to the middle of the court, just behind the 3 m line', () => {
    const { team } = homeTeam('OH');
    const dig = team.firstBallTarget(team.players.get('S')!);
    const pass = team.firstBallTarget(team.players.get('L')!);
    // anyone else passes to the setter target at the net
    expect(pass.z).toBeCloseTo(SETTER_TARGET.z, 6);
    expect(dig.z).toBeGreaterThan(COURT.attackLine);
    expect(dig.z).toBeLessThan(COURT.attackLine + 1);
    expect(Math.abs(dig.x)).toBeLessThan(1.5);
    expect(dig.apex).toBeGreaterThan(pass.apex);
  });

  it('he does not go to set the second ball: he goes back to defend, and the libero sets it', () => {
    const { team, setterDigs, flight } = homeTeam('OH');
    setterDigs();
    flight();
    const setter = team.brains.get(team.players.get('S')!)!;
    const d = team.formSpot('defense', 'S');
    expect(setter.job).toBe('base');
    expect(Math.hypot(setter.spot.x - d.x, setter.spot.z - d.z)).toBeLessThan(1e-9);
    expect(team.brains.get(team.players.get('L')!)!.job).toBe('set');
    expect(team.secondBy).toBe(team.players.get('L'));
  });

  it('the second ball is out of system: the libero calls HIGH! and a called go goes up high', () => {
    const { sim, team, me, reads, setterDigs, flight } = homeTeam('OH');
    team.userPlay = SET_PLAYS.OH!.find((p) => p.short === 'Go')!;
    team.userSetBias = 1;
    setterDigs();
    flight();
    expect(reads).toHaveLength(1);
    expect(reads[0].r.setter).toBe(team.players.get('L'));
    expect(reads[0].r.call).toBe('out');
    const set = team.callSet(sim, team.players.get('L')!);
    expect(set.hitter).toBe(me);
    expect((set as { time?: number }).time).toBeUndefined();
    expect(set.apex - attackHeight(me)).toBeGreaterThanOrEqual(LANES.OH.apexAbove + 0.4 - 1e-6);
  });

  it('the libero only sets high balls to the pins: no quick, no pipe', () => {
    const { sim, team, setterDigs, flight } = homeTeam('OH');
    team.userSetBias = 0;
    setterDigs();
    flight();
    const libero = team.players.get('L')!;
    const pins = new Set([team.players.get('OH1'), team.players.get('OPP')]);
    for (let i = 0; i < 40; i++) {
      const set = team.callSet(sim, libero);
      expect(pins.has(set.hitter!)).toBe(true);
      expect((set as { time?: number }).time).toBeUndefined();
    }
  });

  it('a libero hand-sets only from behind the 3 m line (in front of it they bump-set)', () => {
    const libero = new Athlete('L', 1);
    const setter = new Athlete('S', 1);
    expect(handSetAllowed(libero, COURT.attackLine + 0.3)).toBe(true);
    expect(handSetAllowed(libero, -(COURT.attackLine + 0.3))).toBe(true);
    expect(handSetAllowed(libero, COURT.attackLine - 0.3)).toBe(false);
    expect(handSetAllowed(libero, 0.7)).toBe(false);
    // on the line is the front zone
    expect(handSetAllowed(libero, COURT.attackLine)).toBe(false);
    // a foot on the line is in the front zone: the feet stay clear of it
    expect(handSetAllowed(libero, COURT.attackLine + 0.1)).toBe(false);
    expect(handSetAllowed(libero, -(COURT.attackLine + 0.1))).toBe(false);
    expect(handSetAllowed(setter, 0.7)).toBe(true);
  });

  it('when the user is the libero, the second ball is theirs: no AI is sent to play it', () => {
    const { team, me, setterDigs, flight } = homeTeam('L');
    setterDigs();
    flight();
    expect(team.secondBy).toBe(me);
    for (const b of team.brains.values()) {
      expect(b.job).not.toBe('set');
      expect(b.job).not.toBe('free');
    }
  });
});

describe('the pipe (back-row attack, Mini Rally and the libero in the Spike Drill)', () => {
  /**
   * A hitter at the pipe's approach start in a real simulation, their own brain running them, and
   * the setter's set from their spot, as `callSet` makes it in system: `nearer` m nearer the net
   * than the pipe is meant to be and `higher` m higher. `backRow` false is a front-row hitter's
   * run at the same ball. Played until they leave the floor: the approach they planned and where
   * their feet left it.
   */
  const pipeRun = (o: { nearer?: number; higher?: number; backRow?: boolean } = {}) => {
    const s = scene();
    const lane = laneFor('L', 1);
    let brain!: HitterBrain;
    const hitter = s.athlete(
      'OH',
      1,
      { x: lane.sx, z: lane.sz, yaw: 0 },
      { brain: (a) => (brain = Object.assign(new HitterBrain(a, lane), { backRow: o.backRow ?? true, isMySet: () => true })) },
    );
    const y = attackHeight(hitter);
    s.send(
      {
        from: { x: SETTER_SPOT.x, y: 2.6, z: SETTER_SPOT.z },
        to: { x: lane.x, y, z: lane.z - (o.nearer ?? 0) },
        apex: y + lane.apexAbove + (o.higher ?? 0),
      },
      { athlete: null, kind: 'set', side: 1 },
    );
    let takeoffZ = -1;
    hitter.onTakeoff = (a) => (takeoffZ = a.pos.z);
    let plan = brain.plan;
    const left = s.run(4, () => {
      plan ??= brain.plan;
      return takeoffZ >= 0;
    });
    // (the hitter went up for it)
    expect(left).toBe(true);
    return { plan: plan!, takeoffZ };
  };

  it('in system it is met a little over 2 m off the net, and the hitter leaves the floor behind the 3 m line, their feet clear of it', () => {
    // the AI hitter's approach, run by HitterBrain on the athlete's own kinematics
    const behind = COURT.attackLine + AI.backRow.clear;
    const { plan, takeoffZ } = pipeRun();
    expect(plan).not.toBeNull();
    expect(plan.contact.z).toBeGreaterThan(2.0);
    expect(plan.contact.z).toBeLessThan(2.5);
    expect(plan.error).toBeLessThan(0.3);
    expect(takeoffZ).toBeGreaterThanOrEqual(behind - 0.02);
  });

  it('a pipe set too tight to the net is still jumped at from behind the 3 m line: the hitter reaches for it, the feet stay legal', () => {
    // (0.6 m nearer the net than the pipe is meant to be, and high: there is time to get anywhere)
    const tight = { nearer: 0.6, higher: 1.5 };
    const behind = COURT.attackLine + AI.backRow.clear;
    const free = pipeRun({ ...tight, backRow: false });
    const legal = pipeRun(tight);
    // left to itself the run would take off with the feet on the line
    expect(free.takeoffZ).toBeLessThan(behind - 0.05);
    expect(legal.takeoffZ).toBeGreaterThanOrEqual(behind - 0.02);
  });

  it('one caught in front of the line as the set goes up does not run back and jump away from the net for it; a step or two behind it, they do jump', () => {
    // (still there from the last play. They used to jump, going backwards, and miss)
    const jumps = (z: number) => {
      const s = scene();
      const lane = laneFor('L', 1);
      const hitter = s.athlete(
        'OH',
        1,
        { x: lane.sx, z, yaw: 0 },
        { brain: (a) => Object.assign(new HitterBrain(a, lane), { backRow: true, isMySet: () => true }) },
      );
      const y = attackHeight(hitter);
      s.send(
        { from: { x: SETTER_SPOT.x, y: 2.6, z: SETTER_SPOT.z }, to: { x: lane.x, y, z: PIPE_HIGH_Z }, apex: y + lane.apexAbove + 1.5 },
        { athlete: null, kind: 'set', side: 1 },
      );
      return s.run(4, () => hitter.state === 'air');
    };
    expect(jumps(1.5)).toBe(false);
    expect(jumps(COURT.attackLine + 1.5)).toBe(true);
  });

  it('the outside gets about half the sets, the opposite a quarter, the middle and the pipe the rest (elite men: zone 4 52%, zone 2 26%, zone 3 12%, back row 9%)', () => {
    const share = (inSystem: boolean) => {
      const { sim, team, pass, flight } = homeTeam('L');
      team.userSetBias = 0;
      if (inSystem) pass(SETTER_TARGET.x, SETTER_TARGET.z);
      else pass(SETTER_SPOT.x + 0.4, SETTER_SPOT.z + 3.2);
      flight();
      const setter = team.players.get('S')!;
      const n: Record<string, number> = {};
      for (let i = 0; i < 2000; i++) {
        const h = team.callSet(sim, setter).hitter!;
        const slot = team.slotOf(h)!;
        n[slot] = (n[slot] ?? 0) + 1 / 2000;
      }
      return n;
    };
    const inSys = share(true);
    const out = share(false);
    // in system: the outside most, then the opposite; the pipe now and then
    expect(inSys.OH1).toBeGreaterThan(0.4);
    expect(inSys.OH1).toBeGreaterThan(inSys.OPP * 1.6);
    expect(inSys.OPP).toBeGreaterThan(inSys.OH2 ?? 0);
    expect(inSys.OH2 ?? 0).toBeGreaterThan(0.04);
    expect(inSys.OH2 ?? 0).toBeLessThan(0.12);
    // off a bad pass: a high ball to the outside most of all, the pipe hardly ever, no quick
    expect(out.OH1).toBeGreaterThan(inSys.OH1);
    expect(out.OH2 ?? 0).toBeLessThan(0.05);
    expect(out.MB ?? 0).toBe(0);
  });

  it('out of system the back-row set stays behind the 3 m line', () => {
    const { sim, team, pass, flight } = homeTeam('L');
    pass(SETTER_SPOT.x + 0.4, SETTER_SPOT.z + 3.2);
    flight();
    expect(team.read!.call).toBe('out');
    const setter = team.players.get('S')!;
    const pipe = team.players.get('OH2')!;
    let seen = 0;
    for (let i = 0; i < 60; i++) {
      const set = team.callSet(sim, setter);
      if (set.hitter !== pipe) continue;
      seen++;
      expect(set.target.z).toBeGreaterThan(COURT.attackLine + 0.5);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('semi-system, the tape ball and the late setter (Mini Rally)', () => {
  const call = (short: string) => SET_PLAYS.OH!.find((p) => p.short === short)!;
  /** the OH user calls `short`, the setter will set them, and the pass comes to (x, z) */
  const rep = (short: string, x: number, z: number) => {
    const t = homeTeam('OH');
    t.team.userPlay = call(short);
    t.team.userSetBias = 1;
    t.pass(x, z);
    t.flight();
    const set = t.team.callSet(t.sim, t.team.players.get('S')!);
    expect(set.hitter).toBe(t.me);
    return { ...t, set, above: set.apex - attackHeight(t.me) };
  };

  it('off a semi-system pass inside the 3 m line your called go is still a go; further off it goes up as a hut', () => {
    const near = rep('Go', SETTER_TARGET.x, 2.4);
    expect(near.team.read!.call).toBe('semi');
    expect(near.team.read!.zone).toBe('semi');
    // (a longer ball than from the setter's spot, at the same speed: a little higher)
    expect(Math.abs(near.above - call('Go').lane.apexAbove)).toBeLessThan(0.15);
    const far = rep('Go', SETTER_TARGET.x, 3.3);
    expect(far.team.read!.call).toBe('semi');
    expect(Math.abs(far.above - PLAYBOOK.hut)).toBeLessThan(0.3);
    expect((far.set as { time?: number }).time).toBeUndefined();
  });

  it('off a semi-system pass your called 3 ball becomes a go: an inside set has no tempo from off the net', () => {
    const { set, above } = rep('3', SETTER_TARGET.x, 2.2);
    expect(above).toBeCloseTo(call('Go').lane.apexAbove, 1);
    expect(set.target.x).toBeCloseTo(call('Go').lane.x, 6);
  });

  it('off a semi-system pass from 2.8 m the AI middle runs a shoot, and with the setter pulled past the middle a back 1', () => {
    const mbFront = (x: number, z: number) => {
      const { team, pass, flight } = homeTeam('OH');
      pass(x, z);
      flight();
      expect(team.read!.call).toBe('semi');
      return team.brains.get(team.players.get('MB')!)!.hitter!.inFront;
    };
    expect(mbFront(SETTER_TARGET.x, 2.8)).toBeCloseTo(SET_PLAYS.MB!.find((p) => p.short === 'Shoot')!.inFront!, 6);
    expect(mbFront(-2.0, 2.0)).toBeCloseTo(SET_PLAYS.MB!.find((p) => p.short === 'Back 1')!.inFront!, 6);
  });

  it('off a semi-system pass our AI pins are set what it allows: the outside a go inside the 3 m line and a hut past it, the opposite a fast back', () => {
    const sets = (d: number) => {
      const got = new Map<string, number>();
      // (some of these passes a pin waits for a high ball, AI.tempo.semi: the ones it runs on)
      for (let seed = 1; seed <= 10; seed++) {
        const { sim, team, pass, flight } = homeTeam('L', seed);
        const S = team.players.get('S')!;
        pass(SETTER_TARGET.x, d);
        flight();
        expect(team.read!.call).toBe('semi');
        // (who gets it is a roll of the dice: ask until each pin has come up)
        for (let i = 0; i < 60; i++) {
          const set = team.callSet(sim, S);
          for (const slot of ['OH1', 'OPP'] as const)
            if (set.hitter === team.players.get(slot) && !set.time && running(team, slot))
              got.set(slot, set.apex - attackHeight(set.hitter!));
        }
      }
      return got;
    };
    const near = sets(2.5);
    const past = sets(3.3);
    expect(Math.abs(near.get('OH1')! - call('Go').lane.apexAbove)).toBeLessThan(0.2);
    expect(Math.abs(past.get('OH1')! - PLAYBOOK.hut)).toBeLessThan(0.3);
    for (const got of [near, past]) expect(got.get('OPP')!).toBeLessThan(1);
  });

  it('the pins run a fast set on most passes in system and on fewer off a semi-system pass: the rest wait for a high ball', () => {
    /** the share of passes `d` m off the net each AI pin is on the run for (or set to run) as the setter takes it */
    const fast = (d: number, call: string) => {
      const N = 60;
      let n = 0;
      for (let seed = 1; seed <= N; seed++) {
        const { sim, team, pass, flight } = homeTeam('L', seed);
        pass(SETTER_TARGET.x, d);
        flight();
        expect(team.read!.call).toBe(call);
        for (const slot of ['OH1', 'OPP'] as const) if (running(team, slot)) n++;
        expect(sim.ball.active).toBe(true);
      }
      return n / (2 * N);
    };
    const inSystem = fast(SETTER_TARGET.z, 'in');
    const semi = fast(2.3, 'semi');
    expect(Math.abs(inSystem - AI.tempo.share)).toBeLessThan(0.12);
    expect(Math.abs(semi - AI.tempo.semi)).toBeLessThan(0.12);
    expect(inSystem).toBeGreaterThan(semi + 0.1);
    // (120 passes played out: about 5 s on CI, over the 5 s default)
  }, 60_000);

  it('out of system an AI sets a higher ball, further in and off the net, from 8 m off the net than from 4 m', () => {
    const high = (z: number) => {
      const { sim, team, pass, flight } = homeTeam('OH');
      team.userSetBias = 1;
      pass(SETTER_TARGET.x, z);
      flight();
      expect(team.read!.call).toBe('out');
      return team.callSet(sim, team.players.get('S')!);
    };
    const near = high(4);
    const deep = high(8);
    expect(deep.apex).toBeGreaterThan(near.apex + 0.4);
    expect(deep.target.z).toBeGreaterThan(near.target.z + 0.3);
    expect(Math.abs(deep.target.x)).toBeLessThan(Math.abs(near.target.x) - 0.15);
    expect(deep.far).toBe(1);
  });

  it('off a semi-system pass a high ball stays the high ball, no higher', () => {
    const { team, above } = rep('High', SETTER_TARGET.x, 3.0);
    expect(team.read!.call).toBe('semi');
    expect(above).toBeCloseTo(LANES.OH.apexAbove, 6);
  });

  it('a pass on the tape is called in system and the outside still gets their go', () => {
    const { team, above } = rep('Go', SETTER_TARGET.x, 0.15);
    expect(team.read!.call).toBe('in');
    expect(team.read!.zone).toBe('tight');
    expect(above).toBeCloseTo(call('Go').lane.apexAbove, 1);
  });

  it('a setter late under a pass inside the 3 m line keeps the call: no jump, but the quick still goes', () => {
    let late = 0;
    for (let d = 0; d <= 9; d += 0.25) {
      const { team, reads, pass, s, sim } = homeTeam('OH');
      // the setter starts d m from the target, back towards the right sideline
      team.players.get('S')!.place(SETTER_TARGET.x + d * 0.35, SETTER_TARGET.z + d * 0.9, 0);
      pass(SETTER_TARGET.x, SETTER_TARGET.z);
      s.run(AI.setterRead + 0.1);
      expect(reads.length, `${d} m`).toBeGreaterThan(0);
      expect(reads[0].r.zone, `${d} m`).toBe('in');
      // (too far to get there at all is HELP: somebody else plays it)
      expect(reads[0].r.call, `${d} m`).not.toBe('out');
      if (
        reads[0].r.call === 'in' &&
        (team as unknown as { spareFor(a: Athlete, t: number, at: { x: number; y: number; z: number }): number }).spareFor(
          team.players.get('S')!,
          -1,
          { x: reads[0].r.at.x, y: 0, z: reads[0].r.at.z },
        ) < AI.zones.late
      ) {
        late++;
        expect(team.passToSetter(sim), `${d} m`).not.toBeNull();
      }
    }
    expect(late).toBeGreaterThan(0);
  });

  it('a setter who gets under a pass beyond the 3 m line with no time to spare calls HIGH!', () => {
    const calls: SetterRead['call'][] = [];
    for (let d = 0; d <= 9; d += 0.25) {
      const { team, reads, pass, s } = homeTeam('OH');
      // the setter starts d m from the pass, back towards the right sideline
      team.players.get('S')!.place(SETTER_TARGET.x + d * 0.35, 3.3 + d * 0.9, 0);
      pass(SETTER_TARGET.x, 3.3);
      s.run(AI.setterRead + 0.1);
      expect(reads.length, `${d} m`).toBeGreaterThan(0);
      expect(reads[0].r.zone, `${d} m`).toBe('semi');
      calls.push(reads[0].r.call);
    }
    // close: semi-system; from some way back on: HIGH! (never semi-system again further back; from
    // too far to get there at all, HELP: somebody else plays it)
    expect(calls[0]).toBe('semi');
    const first = calls.indexOf('out');
    expect(first, calls.join(' ')).toBeGreaterThan(0);
    expect(
      calls.slice(first).every((c) => c === 'out' || c === 'help'),
      calls.join(' '),
    ).toBe(true);
    expect(
      calls.slice(0, first).every((c) => c === 'semi'),
      calls.join(' '),
    ).toBe(true);
  });

  it('a call only gets worse: a semi-system pass knocked back towards the setter is still semi-system', () => {
    const { s, team, ball, reads, pass } = homeTeam('OH');
    pass(SETTER_TARGET.x, 3.0);
    s.run(AI.setterRead + 0.05);
    expect(team.read!.call).toBe('semi');
    // (knocked on its way: now it comes down on the setter's target)
    s.send({
      from: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
      to: { x: SETTER_TARGET.x, y: 2.5, z: SETTER_TARGET.z },
      apex: ball.pos.y + 0.6,
    });
    s.run(0.3);
    expect(team.read!.call).toBe('semi');
    expect(reads.every((r) => r.r.call === 'semi')).toBe(true);
  });

  it('a backup setter always calls HIGH!, even off a pass to the target', () => {
    const { s, team, reads, flight } = homeTeam('OH');
    const setter = team.players.get('S')!;
    // our setter digs it, and it goes right where a pass in system goes
    s.send(
      { from: { x: setter.pos.x, y: 0.75, z: setter.pos.z + 2 }, to: { x: SETTER_TARGET.x, y: 2.5, z: SETTER_TARGET.z + 0.4 }, apex: 4.5 },
      { athlete: setter, kind: 'dig', side: 1 },
    );
    flight();
    expect(reads[0].r.setter).toBe(team.players.get('L'));
    expect(reads[0].r.call).toBe('out');
  });

  it('off a semi-system pass the call is the set you run: GO! or HUT! for the outside, SHOOT! or BACK 1! for the middle', () => {
    const said = (pos: PositionId, short: string, x: number, d: number) => {
      const g = headlessGame('rally', pos);
      const mode = g.mode as unknown as {
        home: { onRead: (r: SetterRead) => void; players: Map<string, Athlete> };
        selectCall: (i: number) => void;
      };
      mode.selectCall(SET_PLAYS[pos]!.findIndex((p) => p.short === short));
      const setter = mode.home.players.get('S')!;
      mode.home.onRead({ touch: null, setter, call: 'semi', zone: 'semi', at: { x, z: d }, off: d });
      return g.said.filter((l) => l.startsWith('call')).join(' | ');
    };
    expect(said('OH', 'Go', SETTER_SPOT.x, 2.5)).toBe('call SETTER GO! semi-system semi');
    expect(said('OH', '3', SETTER_SPOT.x, 3.3)).toBe('call SETTER HUT! semi-system semi');
    expect(said('MB', '1', SETTER_SPOT.x, 2.0)).toBe('call SETTER SHOOT! semi-system · only if you are up semi');
    expect(said('MB', '1', -2.0, 2.0)).toBe('call SETTER BACK 1! semi-system · only if you are up semi');
    expect(said('MB', '1', SETTER_SPOT.x, 3.2)).toBe('call SETTER NO QUICK semi-system semi');
    // (a high ball stays a high ball: nothing to call)
    expect(said('OH', 'High', SETTER_SPOT.x, 2.5)).toBe('');
  });

  it('a setter who can only get the ball up (it never comes to the hands) calls no set: no bubble (nor its shout, said with it) (MatusGib, 2026-12-08)', () => {
    const g = headlessGame('rally', 'OH');
    const mode = g.mode as unknown as { home: { onRead: (r: SetterRead) => void; players: Map<string, Athlete> } };
    const setter = mode.home.players.get('S')!;
    mode.home.onRead({ touch: null, setter, call: 'out', zone: 'semi', at: { x: SETTER_SPOT.x, z: 1.2 }, off: 1, bumps: true });
    expect(g.said.filter((l) => l.startsWith('call')).join(' | ')).toBe('');
    // (the same ball the setter can set is a HIGH! out of system, and is said)
    mode.home.onRead({ touch: null, setter, call: 'out', zone: 'out', at: { x: SETTER_SPOT.x, z: 4 }, off: 4 });
    expect(g.said.filter((l) => l.startsWith('call')).join(' | ')).toBe('call SETTER HIGH! out of system out');
  });

  it('off a semi-system pass the set is at least twice as hard to put on the spot as off a perfect pass', () => {
    const inSys = rep('High', SETTER_TARGET.x, SETTER_TARGET.z);
    expect(inSys.set.err).toBeCloseTo(1, 6);
    const hut = rep('High', SETTER_TARGET.x, 3.0);
    expect(hut.set.err!).toBeGreaterThan(AI.zones.err.semi);
  });

  it('off the tape a high ball is harder to put on the spot than a tempo set', () => {
    const high = rep('High', SETTER_TARGET.x, 0.15);
    const go = rep('Go', SETTER_TARGET.x, 0.15);
    expect(high.set.err! / go.set.err!).toBeCloseTo(AI.zones.err.tightHigh / AI.zones.err.tight, 2);
    expect(go.set.err!).toBeGreaterThanOrEqual(AI.zones.err.tight);
  });

  it('the far set is the hardest: from a pass pushed towards the right pin, the set to the outside is harder than the one to the opposite', () => {
    const { sim, team } = rep('High', 3.5, 0.8);
    const setter = team.players.get('S')!;
    const to = (pos: PositionId) => {
      const l = laneFor(pos, 1);
      return team.setErr(sim, setter, { target: { x: l.x, y: 3.2, z: l.z }, apex: 5 });
    };
    expect(to('OH')).toBeGreaterThan(to('OPP') * 1.2);
  });
});

/**
 * A match's fourth rotation for this team: the setter at 4, in the front row, and the opposite at 1,
 * a back-row hitter whose ball is the D. The setter is put where it has released to by the pass.
 */
function setterAtFour(t: ReturnType<typeof homeTeam>): void {
  const slots: Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];
  const rot = new Rotation();
  rot.turns = 3;
  const seats = Object.fromEntries(slots.map((x) => [x, t.team.players.get(x)!])) as Record<Slot, Athlete>;
  t.team.seatAll(seats, {
    setterFront: true,
    serverSlot: rot.serverSlot,
    lineUp: {
      receive: MATCH.receive[rot.turns],
      server: MATCH.serverSpot,
      keep: MATCH.keepOrder,
      give: MATCH.orderFault.give,
      free: false,
    },
  });
  t.s.place(t.team, 'receive');
  t.team.players.get('S')!.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
}

describe('the setter in the front row (a match): the opposite is a back-row hitter', () => {
  it('off a semi-system pass the back-row opposite is not sent on a fast back to the net: it waits behind the 3 m line and is set the D', () => {
    let dBalls = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const t = homeTeam('L', seed);
      setterAtFour(t);
      const S = t.team.players.get('S')!;
      const OPP = t.team.players.get('OPP')!;
      t.pass(SETTER_TARGET.x, 2.5);
      t.flight();
      expect(t.team.read!.call).toBe('semi');
      // (a fast back is hit at the net: from the back row it is a fault, FIVB 13.2.3)
      expect(running(t.team, 'OPP'), `seed ${seed}`).toBe(false);
      expect(OPP.pos.z, `seed ${seed}`).toBeGreaterThan(COURT.attackLine);
      for (let i = 0; i < 60; i++) {
        const set = t.team.callSet(t.sim, S);
        if (set.hitter !== OPP) continue;
        dBalls++;
        expect(set.target.z).toBeCloseTo(D_PLAY.lane.z, 6);
      }
    }
    expect(dBalls).toBeGreaterThan(0);
  });

  it('a ball over the tape for one hand, the middle down: the front-row setter pushes it to the outside, not low to the back-row opposite at the net', () => {
    const to = (front: boolean) => {
      const t = homeTeam('L');
      if (front) setterAtFour(t);
      t.team.players.get('MB')!.state = 'dive';
      // (over the tape, nearer the right pin than the left)
      t.ball.launch({ x: 2, y: 2.9, z: -0.08 }, { x: 0, y: 0, z: 0 });
      return t.team.callSet(t.sim, t.team.players.get('S')!).hitter;
    };
    // (the setter in the back row: the opposite is at the net, the nearer pin)
    expect(to(false)?.role).toBe('OPP');
    expect(to(true)?.role).toBe('OH');
  });
});
