import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  BODY,
  CAMERA,
  CONTACT,
  COURT,
  DEFAULT_SETTINGS,
  PLAYER,
  POSITIONS,
  SIM,
  TIMING,
  type BodyOverride,
  type Hand,
  type PositionId,
} from '../src/config';
import { CameraRig } from '../src/camera/cameraRig';
import { Athlete } from '../src/game/athlete';
import { aimPitchRange, aimTargetFromLook, AIM_DEPTH, ContactSystem, type ContactEvent } from '../src/game/contact';
import { R } from '../src/physics/ball';
import { flyFor, solveApex, solveFixedTime } from '../src/physics/solve';
import { planQuick } from '../src/game/approach';
import { laneFor, QUICK, quickSetFor, quickSpot, SET_PLAYS, SETTER_TARGET } from '../src/game/plays';
import { HitterBrain } from '../src/ai/hitter';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { AudioEngine } from '../src/audio/audio';
import { bodyStats, isCustomBody, resolveBody, sanitizeBodies, setBodyValue, spikeReach, topSpikeKmh, type Bodies } from '../src/game/body';
import { loadSettings, saveSettings } from '../src/app/settings';
import { DT, scene, type Scene } from './scene';

/** run an athlete's full approach jump and return peak height and hang time */
function jump(role: PositionId, approach: boolean, load: number, body?: Partial<BodyOverride>) {
  const a = new Athlete(role, 1, { body });
  a.place(0, 8.8, 0);
  let t = 0;
  if (approach) {
    a.cmd = { moveX: 0, moveZ: -1, sprint: true, faceYaw: 0 };
    for (let i = 0; i < SIM.hz * 0.9; i++) a.step(DT, (t += DT));
  }
  a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
  a.jumpPress();
  let peak = 0;
  let airT = 0;
  let released = false;
  for (let i = 0; i < SIM.hz * 3; i++) {
    if (!released && a.loadT >= load) {
      a.jumpRelease();
      released = true;
    }
    a.step(DT, (t += DT));
    if (a.state === 'air') airT += DT;
    peak = Math.max(peak, a.pos.y);
    if (a.state === 'land') break;
  }
  return { peak, airT };
}

describe('athlete jumps', () => {
  for (const role of Object.keys(POSITIONS) as PositionId[]) {
    it(`${role}: approach jump 0.65-0.92 m, believable hang time`, () => {
      const full = jump(role, true, PLAYER.loadMax);
      expect(full.peak).toBeGreaterThan(0.64);
      expect(full.peak).toBeLessThan(0.93);
      expect(Math.abs(full.peak - POSITIONS[role].jump)).toBeLessThan(0.03);
      expect(full.airT).toBeGreaterThan(0.7);
      expect(full.airT).toBeLessThan(0.95);
      const tap = jump(role, false, 0);
      expect(tap.peak).toBeLessThan(full.peak * 0.8);
      expect(tap.peak).toBeGreaterThan(0.4);
    });
  }

  it('standing reach is about 2.45 m for a 1.95 m athlete', () => {
    const a = new Athlete('OH', 1);
    expect(a.standReach).toBeGreaterThan(2.4);
    expect(a.standReach).toBeLessThan(2.55);
  });

  it('predictAir matches the real airborne integration', () => {
    const a = new Athlete('OPP', 1);
    a.place(0, 4, 0);
    a.jumpPress();
    let t = 0;
    for (let i = 0; i < 20; i++) a.step(DT, (t += DT));
    a.jumpRelease();
    while (a.state !== 'air') a.step(DT, (t += DT));
    const predicted = a.predictAir(0.3, new THREE.Vector3());
    for (let i = 0; i < Math.round(0.3 / DT); i++) a.step(DT, (t += DT));
    expect(Math.abs(predicted.y - a.pos.y)).toBeLessThan(0.02);
    expect(Math.abs(predicted.z - a.pos.z)).toBeLessThan(0.02);
  });
});

describe('movement feel', () => {
  it('accelerates and decelerates instead of snapping', () => {
    const a = new Athlete('OH', 1);
    a.place(0, 6, 0);
    a.cmd = { moveX: 0, moveZ: -1, sprint: true, faceYaw: 0 };
    a.step(DT, DT);
    expect(a.speed).toBeLessThan(POSITIONS.OH.accel * DT * 1.01);
    let t = DT;
    let reach = 0;
    while (a.speed < POSITIONS.OH.approachSpeed * 0.98 && t < 2) {
      a.step(DT, (t += DT));
      reach = t;
    }
    expect(reach).toBeGreaterThan(0.25);
    expect(reach).toBeLessThan(0.5);
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
    let stopT = 0;
    while (a.speed > 0.01 && stopT < 2) {
      a.step(DT, (t += DT));
      stopT += DT;
    }
    expect(stopT).toBeGreaterThan(0.15);
    expect(stopT).toBeLessThan(0.35);
  });

  it('a move at an angle to the body is no faster than straight ahead: its top speed lies between the forward and the side step', () => {
    const top = (deg: number) => {
      const a = new Athlete('OH', 1);
      a.place(0, 6, 0);
      const r = (deg * Math.PI) / 180;
      // facing the net (-z): the body's right is +x
      a.cmd = { moveX: Math.sin(r), moveZ: -Math.cos(r), sprint: true, faceYaw: 0 };
      let t = 0;
      let v = 0;
      for (let i = 0; i < SIM.hz; i++) {
        a.step(DT, (t += DT));
        v = Math.max(v, a.speed);
      }
      return v;
    };
    const run = POSITIONS.OH.approachSpeed;
    for (const deg of [15, 30, 45, 60, 75]) {
      expect(top(deg), `${deg}°`).toBeLessThanOrEqual(run + 1e-6);
      expect(top(deg), `${deg}°`).toBeGreaterThanOrEqual(run * PLAYER.sideScale - 1e-6);
    }
    expect(top(90)).toBeCloseTo(run * PLAYER.sideScale, 5);
    // and backwards: between the side step and the backpedal, never faster than either
    const lo = run * Math.min(PLAYER.sideScale, PLAYER.backpedalScale);
    const hi = run * Math.max(PLAYER.sideScale, PLAYER.backpedalScale);
    for (const deg of [105, 120, 135, 150, 165]) {
      expect(top(deg), `${deg}°`).toBeLessThanOrEqual(hi + 1e-6);
      expect(top(deg), `${deg}°`).toBeGreaterThanOrEqual(lo - 1e-6);
    }
    expect(top(180)).toBeCloseTo(run * PLAYER.backpedalScale, 5);
  });

  it('cannot cross the centre line', () => {
    const a = new Athlete('MB', 1);
    a.place(0, 1, 0);
    a.cmd = { moveX: 0, moveZ: -1, sprint: true, faceYaw: 0 };
    let t = 0;
    for (let i = 0; i < SIM.hz * 2; i++) a.step(DT, (t += DT));
    expect(a.pos.z).toBeGreaterThan(0);
  });
});

describe('aim mapping', () => {
  it('always targets the opponent half when facing the net, from the net or the end line', () => {
    for (const fp of [false, true]) {
      const [lo, hi] = aimPitchRange(fp);
      for (const fromZ of [0.8, 3, 9.5]) {
        for (const pitch of [lo, (lo + hi) / 2, hi]) {
          const out = aimTargetFromLook(0, fromZ, 0.1, pitch, fp, 1, new THREE.Vector3());
          expect(out.z).toBeLessThan(0);
          expect(-out.z).toBeGreaterThanOrEqual(AIM_DEPTH[0] - 1e-6);
          expect(-out.z).toBeLessThanOrEqual(AIM_DEPTH[1] + 1e-6);
        }
      }
    }
  });

  it('looking higher hits deeper', () => {
    const a = aimTargetFromLook(0, 1, 0, -0.5, false, 1, new THREE.Vector3());
    const b = aimTargetFromLook(0, 1, 0, -0.1, false, 1, new THREE.Vector3());
    expect(-b.z).toBeGreaterThan(-a.z);
  });
});

/** where the hitter in these tests aims (the floor of the other court) */
const AIM = new THREE.Vector3(1, 0.105, -6);

/** a real court where every attack is aimed at `AIM`, and every touch the contact system resolves on it */
function court() {
  const events: ContactEvent[] = [];
  // fixed dice: the aim has no spread, so where the ball goes and how hard is the timing and the wind-up alone
  const s = scene({ dice: { roll: 0.5 }, hooks: { aimTargetFor: (_a, out) => out.copy(AIM), contact: (e) => events.push(e) } });
  return { s, events };
}

/** the hitter stands this long first: the set leaves the setter, and a long wind-up starts, before the jump does (steps) */
const STAND = SIM.hz;
/** a full plant: the hitter is off the floor when it is over (steps) */
const PLANT = Math.round(PLAYER.loadMax / DT) + 1;

/**
 * Put a hitter in the air under a set, wind up for `hold` seconds and release
 * `offset` seconds from the ideal moment; returns the graded contact.
 */
function spikeWithOffset(
  offset: number,
  hold = 0.45,
  onStep?: (a: Athlete, t: number, events: ContactEvent[]) => boolean,
  body?: Partial<BodyOverride>,
  hand: Hand = 'right',
  user = false,
) {
  /** the hitter on the floor at the left pin, on a court of their own */
  const hitter = () => {
    const c = court();
    return { ...c, a: c.s.athlete('OH', 1, { x: -3.4, z: 1.4, yaw: 0 }, { user, build: { body, hand } }) };
  };
  // the jump on its own, straight up off a full plant: when its top is, and where the hand is then
  const alone = hitter();
  alone.s.step(STAND);
  alone.a.jumpPress();
  alone.s.step(PLANT);
  const t = alone.s.sim.simTime;
  const tApex = t + alone.a.timeToApex();
  const ideal = new THREE.Vector3();
  alone.a.idealContact(ideal, alone.a.predictAir(tApex - t, new THREE.Vector3()));
  // ball: a set that peaks and falls through the hitter's ideal point at the jump apex
  const p0 = { x: 1, y: 2.4, z: 0.8 };
  const v = { x: 0, y: 0, z: 0 };
  const res = solveApex(p0, { x: ideal.x, y: ideal.y, z: ideal.z }, ideal.y + 1.2, { x: 0, y: 0, z: 0 }, v);
  // it is in the air longer than the jump takes to top out: it leaves the setter's hands while the hitter still stands
  const setAt = STAND + PLANT - Math.round((t - (tApex - res.T)) / DT);
  /** before step `i`: the set goes up and the hitter plants, each on its step */
  const cue = (h: { s: Scene; a: Athlete }, i: number) => {
    if (i === setAt) h.s.send({ from: p0, v }, { athlete: null, kind: 'set', side: 1 });
    if (i === STAND) h.a.jumpPress();
  };
  // the same jump under that set: once off the floor, when will the ball be at the hand (read
  // between two steps, as the game reads a player's timing cue: src/app/game.ts, fixedStep)
  const read = hitter();
  for (let i = 0; i < STAND + PLANT; i++) {
    cue(read, i);
    read.s.step();
  }
  const info = read.s.sim.contact.ideal(read.a, read.s.sim.simTime, 0.9)!;
  // press (wind-up) `hold` before the release, release on the timing
  const releaseAt = info.t - ContactSystem.swingLead(ContactSystem.chargeFor(hold)) + offset;
  const pressAt = releaseAt - hold;
  if (setAt < 0 || pressAt < 0) throw new Error('the hitter has to stand longer: the set or the wind-up starts before the clock does');
  // and once more, with the arm: an early press is made where a player makes it, in the plant or still standing
  const { s, a, events } = hitter();
  const cs = s.sim.contact;
  let pressed = false;
  let released = false;
  for (let i = 0; i < STAND + PLANT + SIM.hz * 1.5; i++) {
    cue({ s, a }, i);
    if (!pressed && s.sim.simTime >= pressAt - 1e-9) {
      cs.beginWindup(a);
      pressed = true;
    }
    if (pressed && !released && s.sim.simTime >= releaseAt - 1e-9) released = !!cs.releaseWindup(a);
    s.step();
    // the hitter is watched from the step they are off the floor
    if (i < STAND + PLANT) continue;
    // with a per-step hook, keep going until it says stop (e.g. the landing)
    if (onStep ? onStep(a, s.sim.simTime, events) : events.length) break;
  }
  return events[0];
}

describe('spike timing grades (real contact system)', () => {
  it('a click on the ideal moment is Perfect and fast', () => {
    const e = spikeWithOffset(0);
    expect(e.grade).toBe('Perfect');
    expect(e.speed).toBeGreaterThan(26);
    expect(e.tip).toBe(false);
  });
  it('the window is more forgiving on the late side', () => {
    // 50 ms early is Good, 50 ms late is still Perfect
    expect(spikeWithOffset(-0.05).grade).toBe('Good');
    expect(spikeWithOffset(0.05).grade).toBe('Perfect');
    expect(spikeWithOffset(0.09).grade).toBe('Good');
  });
  it('releasing as the ball reaches the hand is still a Good contact', () => {
    // offset = the whole swing time: the release happens at the ideal contact moment
    const e = spikeWithOffset(ContactSystem.swingLead(1));
    expect(e.grade).toBe('Good');
  });
  it('100 ms early / 130 ms late are Early / Late and slower', () => {
    const early = spikeWithOffset(-0.1);
    const late = spikeWithOffset(0.13);
    expect(early.grade).toBe('Early');
    expect(late.grade).toBe('Late');
    expect(early.speed).toBeLessThan(spikeWithOffset(0).speed);
    expect(late.speed).toBeLessThan(spikeWithOffset(0).speed);
  });
  it('a wild click whiffs', () => {
    expect(spikeWithOffset(-0.4).grade).toBe('Miss');
  });
  it('a quick tap is a tip', () => {
    const e = spikeWithOffset(0, 0.03);
    expect(e.tip).toBe(true);
    expect(e.speed).toBeLessThan(12);
  });
  it("an AI hitter's late tip still goes over: it drops short behind the tape, never back into the tipper's own court", () => {
    // aimed 1.5 m over the net; a late swing lands 1.8 m shorter than it was aimed
    AIM.z = -1.5;
    const e = spikeWithOffset(0.13, 0.03);
    AIM.z = -6;
    expect(e.tip).toBe(true);
    expect(e.grade).toBe('Late');
    expect(e.target.z).toBeLessThanOrEqual(-CONTACT.tipOver);
  });
  it('your late tip is graded like any swing: the hand over the top of the ball pushes it into the net', () => {
    AIM.z = -1.5;
    const e = spikeWithOffset(0.13, 0.03, undefined, undefined, 'right', true);
    AIM.z = -6;
    expect(e.tip).toBe(true);
    expect(e.grade).toBe('Late');
    // aimed back on our side of the net: it goes into the net
    expect(e.target.z).toBeGreaterThan(0);
  });
});

describe('hold-to-charge spike power', () => {
  it('the longer the wind-up, the harder the spike, up to full charge', () => {
    const short = spikeWithOffset(0, TIMING.tapThreshold + 0.02);
    const mid = spikeWithOffset(0, (TIMING.tapThreshold + TIMING.chargeFull) / 2);
    const full = spikeWithOffset(0, TIMING.chargeFull + 0.01);
    const long = spikeWithOffset(0, 0.9);
    for (const e of [short, mid, full, long]) {
      expect(e.tip).toBe(false);
      expect(e.grade).toBe('Perfect');
    }
    expect(mid.speed).toBeGreaterThan(short.speed + 1);
    expect(full.speed).toBeGreaterThan(mid.speed + 0.5);
    // full charge is the cap: holding longer adds nothing
    expect(Math.abs(long.speed - full.speed)).toBeLessThan(0.3);
    expect(short.power!).toBeLessThan(0.15);
    expect(full.power).toBeCloseTo(1, 5);
  });

  it('a barely held swing keeps the timing grade but only ~70% of the power', () => {
    const weak = spikeWithOffset(0, TIMING.tapThreshold + 0.005);
    const full = spikeWithOffset(0, 0.5);
    expect(weak.speed / full.speed).toBeGreaterThan(CONTACT.chargePowerMin - 0.03);
    expect(weak.speed / full.speed).toBeLessThan(CONTACT.chargePowerMin + 0.08);
    // the full Perfect effects package needs a real wind-up
    expect(weak.perfect).toBe(false);
    expect(full.perfect).toBe(true);
  });

  it('timing is graded on the release, whatever the hold', () => {
    expect(spikeWithOffset(0.09, 0.2).grade).toBe('Good');
    expect(spikeWithOffset(-0.1, 0.5).grade).toBe('Early');
  });

  it('a fully drawn arm comes through faster: its ideal release is later', () => {
    expect(ContactSystem.swingLead(1)).toBeLessThan(ContactSystem.swingLead(0));
  });
});

describe('line judge', () => {
  /** a ball last played by `side` comes straight down on (x, z): what the judge calls when it meets the floor */
  function judgeFloor(x: number, z: number, side: 1 | -1) {
    const s = scene();
    s.send({ from: { x, y: 1, z }, v: { x: 0, y: 0, z: 0 } }, { athlete: null, kind: 'spike', side });
    s.sim.judge.arm(s.sim.ball);
    s.run(1, () => s.outcomes.length > 0);
    return s.outcomes[0].o;
  }
  it('ball on the line is in', () => {
    const o = judgeFloor(4.5, -6, 1);
    expect(o.kind).toBe('in');
    expect(o.winner).toBe(1);
  });
  it('ball out gives the point to the other side', () => {
    const o = judgeFloor(4.7, -6, 1);
    expect(o.kind).toBe('out');
    expect(o.winner).toBe(-1);
  });
  it('crossing outside the antennae is a fault (called once it can no longer be played back: tests/judge.test.ts)', () => {
    const s = scene();
    const { ball, judge } = s.sim;
    // played from outside our right sideline, round the outside of the antenna, to come down in their court
    s.send({ from: { x: 5.2, y: 3, z: 0.3 }, to: { x: 4.0, y: R, z: -3 }, apex: 3.4 }, { athlete: null, kind: 'pass', side: 1 });
    judge.arm(ball);
    expect(s.run(1, () => ball.pos.z < 0)).toBe(true);
    expect(ball.pos.x).toBeGreaterThan(COURT.antennaX);
    expect(s.outcomes).toEqual([]);
    s.run(2, () => s.outcomes.length > 0);
    const o = s.outcomes[0].o;
    expect(o.kind).toBe('outside-antenna');
    expect(o.winner).toBe(-1);
  });
});

describe('set plays', () => {
  it('outside and opposite sets go to the pins, inside the antennae', () => {
    for (const pos of ['OH', 'OPP'] as const) {
      const l = laneFor(pos, 1);
      expect(Math.abs(l.x)).toBeGreaterThan(3.9);
      // ball edge stays well inside the antenna
      expect(Math.abs(l.x) + R).toBeLessThan(COURT.antennaX - 0.3);
      // the approach starts wider than the contact (out by the sideline)
      expect(Math.abs(l.sx)).toBeGreaterThan(Math.abs(l.x));
    }
  });

  it('a middle planning a quick leaves the floor as the setter touches the ball', () => {
    const a = new Athlete('MB', 1);
    const lane = laneFor('MB', 1);
    a.place(lane.sx, lane.sz, 0);
    const tTouch = 1.4;
    const spot = quickSpot(1.0, 1);
    const plan = planQuick(a, 0, spot, tTouch, 0, 0)!;
    expect(plan).not.toBeNull();
    expect(plan.error).toBeLessThan(0.25);
    // run the plan with the real kinematics
    let t = 0;
    let takeoff = -1;
    a.onTakeoff = () => (takeoff = t);
    let pressed = false;
    let released = false;
    while (t < plan.tc) {
      const run = t >= plan.tStart && !pressed;
      a.cmd = { moveX: run ? plan.dir.x : 0, moveZ: run ? plan.dir.z : 0, sprint: run, faceYaw: 0 };
      if (!pressed && t >= plan.tPress - 1e-9) pressed = a.jumpPress();
      if (pressed && !released && t >= plan.tPress + plan.hold - 1e-9) {
        a.jumpRelease();
        released = true;
      }
      t += DT;
      a.step(DT, t);
    }
    expect(Math.abs(takeoff - tTouch)).toBeLessThan(0.03);
  });

  it('a quick to a hitter already in the air arrives at their hand at the top of the jump', () => {
    const a = new Athlete('MB', 1);
    a.place(0.2, 1.0, 0);
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
    let t = 0;
    a.jumpPress();
    for (let i = 0; i < SIM.hz * PLAYER.loadMax; i++) a.step(DT, (t += DT));
    a.jumpRelease();
    while (a.state !== 'air') a.step(DT, (t += DT));
    // the setter touches it now, from just behind
    const from = { x: 1.05, y: 2.5, z: 0.85 };
    const q = quickSetFor(a, t, from);
    expect(q.onTime).toBe(true);
    expect(q.time).toBeGreaterThan(0.25);
    expect(q.time).toBeLessThan(0.55);
    // the ball, solved for that flight time, is at the target then
    const v = { x: 0, y: 0, z: 0 };
    solveFixedTime(from, q.target, q.time, { x: 0, y: 0, z: 0 }, v);
    const end = { x: 0, y: 0, z: 0 };
    flyFor(from, v, { x: 0, y: 0, z: 0 }, q.time, end);
    expect(Math.hypot(end.x - q.target.x, end.y - q.target.y, end.z - q.target.z)).toBeLessThan(0.02);
    // and the hitter's ideal contact point is there at the same moment
    const t1 = t + q.time;
    while (t < t1 - 1e-9) a.step(DT, (t += DT));
    const p = a.idealContact(new THREE.Vector3());
    expect(Math.hypot(p.x - q.target.x, p.y - q.target.y, p.z - q.target.z)).toBeLessThan(0.04);
    expect(a.vel.y).toBeLessThan(0.3);
  });

  it('a middle still on the floor gets the late default quick', () => {
    const a = new Athlete('MB', 1);
    a.place(0.3, 2.5, 0);
    const q = quickSetFor(a, 0, { x: 1.0, y: 2.5, z: 0.9 });
    expect(q.onTime).toBe(false);
    expect(q.time).toBeCloseTo(QUICK.lateT);
  });
});

describe('spike drill set calls', () => {
  it('every outside / opposite call is met inside the antennae', () => {
    for (const pos of ['OH', 'OPP'] as const) {
      const plays = SET_PLAYS[pos]!;
      // every route a setter can give them is theirs to call (keys 1-5)
      expect(plays.length).toBe(5);
      for (const p of plays) {
        const x = p.inFront !== undefined ? quickSpot(SETTER_TARGET.x, 1, p.inFront).x : p.lane.x;
        expect(Math.abs(x) + R).toBeLessThan(COURT.antennaX - 0.3);
        expect(p.lane.z).toBeGreaterThan(0.5);
      }
    }
    const call = (pos: 'OH' | 'OPP', short: string) => SET_PLAYS[pos]!.find((p) => p.short === short)!;
    // fast sets are flatter than the high ball
    expect(call('OH', 'Go').lane.apexAbove).toBeLessThan(call('OH', 'High').lane.apexAbove);
    expect(call('OPP', 'Fast').lane.apexAbove).toBeLessThan(call('OPP', 'Back').lane.apexAbove);
  });

  it('middle calls: 1 in front of the setter, shoot further out, back quick behind', () => {
    const mb = (short: string) => SET_PLAYS.MB!.find((p) => p.short === short)!;
    const [one, shoot, back] = [mb('1'), mb('Shoot'), mb('Back 1')];
    const sx = SETTER_TARGET.x;
    // home setter faces -x (towards the outside): in front = smaller x
    expect(quickSpot(sx, 1, one.inFront).x).toBeLessThan(sx);
    expect(sx - quickSpot(sx, 1, shoot.inFront).x).toBeGreaterThan(2);
    expect(quickSpot(sx, 1, back.inFront).x).toBeGreaterThan(sx + 0.9);
    // mirrored for the far side
    expect(quickSpot(-sx, -1, back.inFront).x).toBeLessThan(-sx - 0.9);
  });

  it("a back quick set over the setter's head still meets the hitter at the top of the jump", () => {
    const a = new Athlete('MB', 1);
    a.place(2.1, 1.0, 0);
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
    let t = 0;
    a.jumpPress();
    for (let i = 0; i < SIM.hz * PLAYER.loadMax; i++) a.step(DT, (t += DT));
    a.jumpRelease();
    while (a.state !== 'air') a.step(DT, (t += DT));
    const from = { x: 1.05, y: 2.5, z: 0.85 };
    const q = quickSetFor(a, t, from, undefined, SET_PLAYS.MB!.find((p) => p.short === 'Back 1')!.inFront);
    expect(q.onTime).toBe(true);
    expect(q.target.x).toBeGreaterThan(from.x + 0.8);
    const t1 = t + q.time;
    while (t < t1 - 1e-9) a.step(DT, (t += DT));
    const p = a.idealContact(new THREE.Vector3());
    expect(Math.hypot(p.x - q.target.x, p.y - q.target.y, p.z - q.target.z)).toBeLessThan(0.04);
  });
});

describe('middle shot choice', () => {
  it('a middle hits down and short, into the 3-6 m zone; now and then deep to zone 1 or zone 5', () => {
    for (const side of [1, -1] as const) {
      let r = 0;
      // fixed dice, walked from 0 to 1: every shot the middle has comes up, as often as it is chosen, with no spread on it
      const s = scene({ dice: { roll: () => r } });
      const a = s.athlete('MB', side, { x: 0, z: 0 });
      const brain = new HitterBrain(a, laneFor('MB', side));
      s.sim.setBrain(a, brain);
      const seen = new Set<string>();
      let short = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        r = (i + 0.5) / n;
        const aim = brain.chooseAim(s.sim, 0.2 * side);
        seen.add(brain.lastShot);
        // always into their court, the side away from the hitter
        expect(Math.sign(aim.z)).toBe(-side);
        if (Math.abs(aim.z) >= 3 && Math.abs(aim.z) <= 6) short++;
        else {
          expect(Math.abs(aim.x)).toBeGreaterThan(2.8);
          expect(Math.abs(aim.z)).toBeGreaterThan(6.5);
        }
      }
      expect(short / n).toBeGreaterThan(0.7);
      expect([...seen].sort()).toEqual(['cut', 'down', 'zone 1', 'zone 5']);
      // zone 1 is the receiving team's right back: x < 0 when the home team attacks
      r = 0.85;
      const z1 = brain.chooseAim(s.sim, 0);
      expect(brain.lastShot).toBe('zone 1');
      expect(Math.sign(z1.x)).toBe(-side);
    }
  });
});

describe('hit sound power', () => {
  it('grows with the ball speed: a float serve is soft, a full spike is the full boom', () => {
    expect(AudioEngine.powerFromSpeed(17)).toBeLessThan(0.35);
    expect(AudioEngine.powerFromSpeed(22)).toBeGreaterThan(AudioEngine.powerFromSpeed(17));
    expect(AudioEngine.powerFromSpeed(30)).toBe(1);
    expect(AudioEngine.powerFromSpeed(5)).toBe(0);
  });
});

describe('first-person camera at the net', () => {
  it('the lens stays far enough back that the net is never clipped by the near plane', () => {
    for (const side of [1, -1] as const) {
      const rig = new CameraRig(16 / 9);
      rig.mode = 'fp';
      rig.yaw = side === 1 ? 0 : Math.PI;
      rig.pitch = 0.1;
      // feet on the closest allowed spot to the centre line, eye at head height
      const z = side * 0.22;
      const t = { root: new THREE.Vector3(0, 0, z), eye: new THREE.Vector3(0, 1.82, z), sprint: 0, height: 1.95, side };
      rig.update(1 / 60, t);
      const cz = rig.camera.position.z * side;
      expect(cz).toBeGreaterThanOrEqual(CAMERA.fpNear + 0.05);
      // and it never crosses to the other side
      expect(Math.sign(rig.camera.position.z)).toBe(side);
    }
  });
});

describe('impact camera: FOV punch and kick', () => {
  const target = () => ({ root: new THREE.Vector3(0, 0, 5), eye: new THREE.Vector3(0, 1.82, 5), sprint: 0, height: 1.95, side: 1 });
  const fpRig = () => {
    const rig = new CameraRig(16 / 9);
    rig.mode = 'fp';
    rig.pitch = 0.2;
    rig.update(1 / 60, target());
    return rig;
  };

  it('the FOV punch holds through the hit-stop, then springs back with a small overshoot', () => {
    const rig = fpRig();
    const t = target();
    const base = rig.camera.fov;
    rig.punchFov(-4);
    rig.frozen = true;
    for (let i = 0; i < 6; i++) rig.update(1 / 60, t);
    expect(rig.camera.fov).toBeCloseTo(base - 4, 4);
    rig.frozen = false;
    let max = -Infinity;
    for (let i = 0; i < 60; i++) {
      rig.update(1 / 60, t);
      max = Math.max(max, rig.camera.fov);
    }
    expect(max).toBeGreaterThan(base + 0.2);
    expect(max).toBeLessThan(base + 2);
    expect(Math.abs(rig.camera.fov - base)).toBeLessThan(0.1);
  });

  it('the contact kick nods the camera by about the asked amount, then settles', () => {
    const rig = fpRig();
    const t = target();
    rig.kick(-0.02, 0);
    let min = Infinity;
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 240, t);
      min = Math.min(min, rig.camera.rotation.x - rig.pitch);
    }
    expect(min).toBeLessThan(-0.015);
    expect(min).toBeGreaterThan(-0.026);
    for (let i = 0; i < 30; i++) rig.update(1 / 60, t);
    expect(Math.abs(rig.camera.rotation.x - rig.pitch)).toBeLessThan(0.001);
  });

  it('a camera shake setting of 0 turns the punch and the kick off', () => {
    const rig = fpRig();
    const t = target();
    rig.shakeScale = 0;
    const base = rig.camera.fov;
    rig.punchFov(-4);
    rig.kick(-0.03, -0.05);
    const y0 = rig.camera.position.y;
    rig.update(1 / 30, t);
    expect(rig.camera.fov).toBeCloseTo(base, 6);
    expect(rig.camera.rotation.x).toBeCloseTo(rig.pitch, 6);
    expect(rig.camera.position.y).toBeCloseTo(y0, 6);
  });
});

describe('spike animation', () => {
  /** a full-power Perfect spike with the real animator: hitting-hand position at contact and after it */
  function animatedSpike(hand: Hand = 'right') {
    let view: AthleteView | null = null;
    let contactY = NaN;
    let handToBall = Infinity;
    let offHandToBall = Infinity;
    let highestAfter = -Infinity;
    let headY = 0;
    let landedAt = -1;
    let contactT = -1;
    const e = spikeWithOffset(
      0,
      0.45,
      (a, t, events) => {
        view ??= new AthleteView(a, makeKit(0, false, 1));
        a.interpolate(1);
        view.update(DT, t);
        const palm = hand === 'left' ? view.palmL : view.palmR;
        const off = hand === 'left' ? view.palmR : view.palmL;
        if (events.length && contactT < 0) {
          contactT = t;
          contactY = palm.y;
          handToBall = palm.distanceTo(events[0].point);
          offHandToBall = off.distanceTo(events[0].point);
          headY = view.headPos.y;
        }
        // after the follow-through, until the feet touch down
        if (contactT > 0 && t - contactT > 0.22 && a.state === 'air') highestAfter = Math.max(highestAfter, palm.y - view.headPos.y);
        if (contactT > 0 && a.state === 'land' && landedAt < 0) landedAt = t;
        return landedAt > 0;
      },
      undefined,
      hand,
    );
    return { e, contactY, handToBall, offHandToBall, highestAfter, headY, landed: landedAt > 0 };
  }

  it('the hitting hand meets the ball, then stays down across the body until the landing (no re-cocking)', () => {
    const r = animatedSpike();
    expect(r.e.perfect).toBe(true);
    expect(r.landed).toBe(true);
    // the hand is on the ball at the contact, well above the head
    expect(r.handToBall).toBeLessThan(0.3);
    expect(r.contactY).toBeGreaterThan(r.headY + 0.3);
    // after the swing the hitting hand never comes back up above the shoulders while still in the air
    expect(r.highestAfter).toBeLessThan(-0.25);
  });

  it("a lefty's left hand meets the ball, then stays down until the landing (no re-cocking)", () => {
    const r = animatedSpike('left');
    expect(r.e.perfect).toBe(true);
    expect(r.landed).toBe(true);
    expect(r.handToBall).toBeLessThan(0.3);
    expect(r.contactY).toBeGreaterThan(r.headY + 0.3);
    expect(r.highestAfter).toBeLessThan(-0.25);
    // and it is the left hand, not the right, that is on the ball
    expect(r.offHandToBall).toBeGreaterThan(0.45);
  });
});

describe('left-handed players (settings: hitting hand)', () => {
  it("a lefty's contact point is a righty's mirrored across the line they face", () => {
    for (const yaw of [0, 0.7, Math.PI, -2.1]) {
      const r = new Athlete('OPP', 1);
      const l = new Athlete('OPP', 1, { hand: 'left' });
      r.place(1.5, 3, yaw);
      l.place(1.5, 3, yaw);
      const pr = r.idealContact(new THREE.Vector3()).sub(r.pos);
      const pl = l.idealContact(new THREE.Vector3()).sub(l.pos);
      const f = r.forward();
      const side = r.right();
      expect(pl.dot(f)).toBeCloseTo(pr.dot(f), 6);
      expect(pl.dot(side)).toBeCloseTo(-pr.dot(side), 6);
      expect(pl.y).toBeCloseTo(pr.y, 6);
      // in front of the left shoulder
      expect(pl.dot(side)).toBeLessThan(-0.1);
    }
    // the AI stays right-handed
    expect(new Athlete('OH', -1).hand).toBe(1);
    expect(new Athlete('OH', 1, { hand: 'left' }).hand).toBe(-1);
  });

  it('the same release gives the same grade and ball speed with either hand', () => {
    const cases: [number, number][] = [
      [0, 0.45],
      [-0.05, 0.45],
      [0.09, 0.45],
      [-0.1, 0.45],
      [0.13, 0.45],
      [0, 0.15],
      [0, 0.03],
    ];
    for (const [offset, hold] of cases) {
      const r = spikeWithOffset(offset, hold);
      const l = spikeWithOffset(offset, hold, undefined, undefined, 'left');
      expect(l.grade).toBe(r.grade);
      expect(l.tip).toBe(r.tip);
      // a swing's speed is its power; a tip's is solved from the distance to the target (the lefty's contact is further left)
      if (!r.tip) expect(l.speed).toBeCloseTo(r.speed, 1);
      // met in front of the left shoulder: further left (facing the net, left is -x)
      if (r.grade !== 'Miss') expect(l.point.x).toBeLessThan(r.point.x - 0.25);
    }
  });

  it("a quick set still meets a left-handed middle's hand at the top of the jump", () => {
    const a = new Athlete('MB', 1, { hand: 'left' });
    a.place(0.2, 1.0, 0);
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
    let t = 0;
    a.jumpPress();
    for (let i = 0; i < SIM.hz * PLAYER.loadMax; i++) a.step(DT, (t += DT));
    a.jumpRelease();
    while (a.state !== 'air') a.step(DT, (t += DT));
    const q = quickSetFor(a, t, { x: 1.05, y: 2.5, z: 0.85 });
    expect(q.onTime).toBe(true);
    // the setter sends it to the left hand: left of the middle's body
    expect(q.target.x).toBeLessThan(a.pos.x - 0.1);
    const t1 = t + q.time;
    while (t < t1 - 1e-9) a.step(DT, (t += DT));
    const p = a.idealContact(new THREE.Vector3());
    expect(Math.hypot(p.x - q.target.x, p.y - q.target.y, p.z - q.target.z)).toBeLessThan(0.04);
  });

  /** a standing float serve: toss (Q), wind up and release on the ideal moment */
  function floatServe(hand: Hand) {
    const { s, events } = court();
    const cs = s.sim.contact;
    const ball = s.sim.ball;
    // a hitting hand is a player's setting, so the server is a player: no aim assist, and the hand
    // reaches `CONTACT.spikeReach` and no further (an athlete nobody plays has `ASSIST.ai` more)
    const a = s.athlete('OPP', 1, { x: 1, z: 9.6, yaw: 0 }, { user: true, build: { hand } });
    expect(cs.reach(a)).toBe(CONTACT.spikeReach);
    expect(cs.serveToss(a)).toBe(true);
    const tossX = ball.pos.x - a.pos.x;
    const info = cs.ideal(a, s.sim.simTime, 2.0)!;
    const hold = 0.45;
    const releaseAt = info.t - ContactSystem.swingLead(ContactSystem.chargeFor(hold));
    let pressed = false;
    let released = false;
    for (let i = 0; i < SIM.hz * 3 && !events.length; i++) {
      if (!pressed && s.sim.simTime >= releaseAt - hold - 1e-9) {
        cs.beginWindup(a);
        pressed = true;
      }
      if (pressed && !released && s.sim.simTime >= releaseAt - 1e-9) released = !!cs.releaseWindup(a);
      s.step();
    }
    return { tossX, e: events[0] };
  }

  it("a lefty's serve toss goes up in front of the left shoulder, and the same timing serves just as well", () => {
    const r = floatServe('right');
    const l = floatServe('left');
    expect(r.tossX).toBeGreaterThan(0.05);
    expect(l.tossX).toBeLessThan(-0.05);
    expect(r.e.kind).toBe('serve');
    expect(l.e.kind).toBe('serve');
    expect(r.e.grade).toBe('Perfect');
    expect(l.e.grade).toBe(r.e.grade);
    expect(l.e.speed).toBeCloseTo(r.e.speed, 1);
  });

  it("a lefty's plant is left then right, the right foot closing ahead (a righty's is right-left)", () => {
    for (const hand of ['right', 'left'] as const) {
      const a = new Athlete('OH', 1, { hand });
      a.place(0, 6, 0);
      const view = new AthleteView(a, makeKit(0, false, 1));
      let t = 0;
      const tick = () => {
        a.step(DT, (t += DT));
        a.interpolate(1);
        view.update(DT, t);
      };
      a.cmd = { moveX: 0, moveZ: -1, sprint: true, faceYaw: 0 };
      for (let i = 0; i < SIM.hz * 0.6; i++) tick();
      a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
      a.jumpPress();
      const fL = new THREE.Vector3();
      const fR = new THREE.Vector3();
      let firstDownLifted = NaN;
      while (a.state === 'load') {
        tick();
        view.rig.bones.footL.getWorldPosition(fL);
        view.rig.bones.footR.getWorldPosition(fR);
        // first foot down, the second still in the air
        if (Number.isNaN(firstDownLifted) && a.loadT >= 0.08) firstDownLifted = hand === 'left' ? fR.y - fL.y : fL.y - fR.y;
      }
      expect(firstDownLifted).toBeGreaterThan(0.04);
      // at takeoff the closing foot is ahead (facing -z: ahead = smaller z)
      const closingAhead = hand === 'left' ? fL.z - fR.z : fR.z - fL.z;
      expect(closingAhead).toBeGreaterThan(0.05);
    }
  });

  it('first person: a lefty draws the left hand back beside the head, left shoulder turned away', () => {
    for (const hand of ['right', 'left'] as const) {
      const sgn = hand === 'left' ? -1 : 1;
      let lat = NaN;
      let shoulderBack = NaN;
      let view: AthleteView | null = null;
      spikeWithOffset(
        0,
        0.45,
        (a, t, events) => {
          if (!view) {
            view = new AthleteView(a, makeKit(0, false, 1));
            view.setFirstPerson(true);
          }
          a.interpolate(1);
          view.update(DT, t);
          const act = a.action;
          if (act?.kind === 'windup' && a.state === 'air' && t - act.t0 > 0.3 && Number.isNaN(lat)) {
            const palm = hand === 'left' ? view.palmL : view.palmR;
            // facing -z: +x is the right of the screen
            lat = palm.x - view.eyePos.x;
            const sL = view.rig.bones.upperArmL.getWorldPosition(new THREE.Vector3());
            const sR = view.rig.bones.upperArmR.getWorldPosition(new THREE.Vector3());
            // the hitting shoulder is drawn back (further back = larger z)
            shoulderBack = sgn * (sR.z - sL.z);
          }
          return events.length > 0;
        },
        undefined,
        hand,
      );
      expect(sgn * lat).toBeGreaterThan(0.1);
      expect(shoulderBack).toBeGreaterThan(0.1);
    }
  });

  it('the hitting hand is saved with the settings; anything but "left" loads as right', () => {
    const store: Record<string, string> = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) });
    try {
      expect(DEFAULT_SETTINGS.hand).toBe('right');
      expect(loadSettings().hand).toBe('right');
      saveSettings({ ...DEFAULT_SETTINGS, bodies: {}, hand: 'left' });
      expect(loadSettings().hand).toBe('left');
      for (const junk of ['LEFT', 'ambi', 1, null, { x: 1 }]) {
        store['courtfeel.settings.v1'] = JSON.stringify({ hand: junk });
        expect(loadSettings().hand).toBe('right');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('custom body (settings: height, vert, spike power)', () => {
  it('a custom vert is the approach jump you get, and the standing jump keeps its fraction of it', () => {
    for (const vert of [0.6, 1.0]) {
      const full = jump('OH', true, PLAYER.loadMax, { jump: vert });
      expect(Math.abs(full.peak - vert)).toBeLessThan(0.03);
      const def = jump('OH', false, 0);
      const tap = jump('OH', false, 0, { jump: vert });
      expect(tap.peak / def.peak).toBeCloseTo(vert / POSITIONS.OH.jump, 1);
    }
  });

  it('a taller athlete reaches higher: standing reach, contact point and spike reach grow with the height', () => {
    const def = new Athlete('S', 1);
    const tall = new Athlete('S', 1, { body: { height: 2.1 } });
    expect(tall.height).toBe(2.1);
    expect(tall.standReach - def.standReach).toBeGreaterThan(0.2 * 1.2);
    const pd = def.idealContact(new THREE.Vector3());
    const pt = tall.idealContact(new THREE.Vector3());
    expect(pt.y - pd.y).toBeCloseTo(tall.standReach - def.standReach, 5);
    // jump and power stay the setter's
    expect(tall.jumpMax).toBe(POSITIONS.S.jump);
    expect(tall.stats.power).toBe(POSITIONS.S.power);
    expect(spikeReach(resolveBody('S', { height: 2.1 }))).toBeCloseTo(tall.standReach + POSITIONS.S.jump, 5);
  });

  it('spike power scales the ball speed of the same Perfect swing', () => {
    const base = spikeWithOffset(0);
    const strong = spikeWithOffset(0, 0.45, undefined, { power: 1.25 });
    const soft = spikeWithOffset(0, 0.45, undefined, { power: 0.7 });
    for (const e of [base, strong, soft]) expect(e.grade).toBe('Perfect');
    expect(strong.speed / base.speed).toBeCloseTo(1.25, 1);
    expect(soft.speed / base.speed).toBeCloseTo(0.7, 1);
    // the settings readout: a 1.0 arm tops out at the Perfect spike speed
    expect(topSpikeKmh(1)).toBeCloseTo(CONTACT.spikePerfect * 3.6, 5);
    expect(base.speed * 3.6).toBeLessThanOrEqual(topSpikeKmh(POSITIONS.OH.power) + 0.5);
  });

  it('a quick to a taller, higher-jumping middle still meets the hand at the top of the jump', () => {
    // the planner forward-simulates a copy of the hitter: it has to have the same body
    const a = new Athlete('MB', 1, { body: { height: 2.15, jump: 1.0 } });
    a.place(0.2, 1.0, 0);
    a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
    let t = 0;
    a.jumpPress();
    for (let i = 0; i < SIM.hz * PLAYER.loadMax; i++) a.step(DT, (t += DT));
    a.jumpRelease();
    while (a.state !== 'air') a.step(DT, (t += DT));
    const q = quickSetFor(a, t, { x: 1.05, y: 2.5, z: 0.85 });
    expect(q.onTime).toBe(true);
    const t1 = t + q.time;
    while (t < t1 - 1e-9) a.step(DT, (t += DT));
    const p = a.idealContact(new THREE.Vector3());
    expect(Math.hypot(p.x - q.target.x, p.y - q.target.y, p.z - q.target.z)).toBeLessThan(0.04);
  });

  it('values are clamped to the slider ranges, junk falls back to the position defaults', () => {
    const b = resolveBody('L', { height: 3, jump: -1, power: Number.NaN });
    expect(b).toEqual({ height: BODY.height.max, jump: BODY.jump.min, power: POSITIONS.L.power });
    expect(bodyStats('L', null)).toBe(POSITIONS.L);
    expect(bodyStats('L', { height: POSITIONS.L.height })).toBe(POSITIONS.L);
    const st = bodyStats('L', { power: 1.1 });
    expect(st.power).toBe(1.1);
    expect(st.ballControl).toBe(POSITIONS.L.ballControl);
  });

  it('stored bodies are sanitised: unknown positions, defaults and garbage are dropped', () => {
    expect(sanitizeBodies(null)).toEqual({});
    expect(sanitizeBodies('x')).toEqual({});
    const out = sanitizeBodies({
      OH: { height: 2.0 },
      MB: { ...POSITIONS.MB },
      XX: { height: 2.0 },
      S: 5,
      OPP: { jump: 9 },
    });
    expect(Object.keys(out).sort()).toEqual(['OH', 'OPP']);
    expect(out.OH).toEqual({ height: 2.0, jump: POSITIONS.OH.jump, power: POSITIONS.OH.power });
    expect(out.OPP!.jump).toBe(BODY.jump.max);
  });

  it('a slider back on the default value drops the custom entry', () => {
    const bodies: Bodies = {};
    setBodyValue(bodies, 'OPP', 'height', 2.1);
    expect(isCustomBody('OPP', bodies.OPP)).toBe(true);
    expect(bodies.OPP).toEqual({ height: 2.1, jump: POSITIONS.OPP.jump, power: POSITIONS.OPP.power });
    setBodyValue(bodies, 'OPP', 'height', POSITIONS.OPP.height);
    expect(bodies.OPP).toBeUndefined();
  });

  it('setBody applies a new body in place and copyBody hands it to a planner copy', () => {
    const a = new Athlete('OPP', 1);
    a.setBody({ height: 1.8, jump: 0.7, power: 1.2 });
    expect(a.height).toBe(1.8);
    expect(a.jumpMax).toBe(0.7);
    expect(a.stats.power).toBe(1.2);
    expect(a.standReach).toBeLessThan(new Athlete('OPP', 1).standReach);
    const sim = new Athlete('OPP', 1);
    sim.copyBody(a);
    expect([sim.height, sim.standReach, sim.jumpMax, sim.stats.power]).toEqual([a.height, a.standReach, a.jumpMax, a.stats.power]);
    a.setBody(undefined);
    expect(a.stats).toBe(POSITIONS.OPP);
  });
});
