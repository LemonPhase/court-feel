import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CONTACT, PLAYER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { knock, newPassPose, passFace, PassMotion, platformAcross, solvePass } from '../src/character/passMotion';
import { wrapAngle } from '../src/core/mathx';
import { Athlete } from '../src/game/athlete';
import { passHeight } from '../src/game/firstTouch';
import { dimsFor } from '../src/game/proportions';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

// The forearm pass on the feet, as the body shows it (src/character/passMotion.ts, issue #193). The facts
// are men's serve receive watched frame by frame, and college players filmed at 200 frames a second
// (Ridgway and Hamilton); `CHARACTER.pass` has the sources.

const DT = 1 / SIM.hz;
/** a passer this far (m) off the net, facing it; a libero, this tall */
const Z = 6.2;
const H = new Athlete('L', 1).height;

interface Ball {
  /** where it comes to: to the passer's right, up, ahead of them (m), and how fast (m/s) */
  at: [side: number, up: number, ahead: number];
  speed: number;
  /** how steeply it comes down (rad) */
  steep?: number;
}

interface Frame {
  t: number;
  touched: boolean;
  hips: THREE.Vector3;
  chest: THREE.Vector3;
  sh: THREE.Vector3[];
  wrists: THREE.Vector3[];
  feet: THREE.Vector3[];
  elbows: THREE.Vector3[];
  /** the trunk from upright: forward, and to the right (rad) */
  lean: number;
  tip: number;
  /** the arms from hanging straight down (rad; level is pi / 2) */
  arms: number;
  /** the wrists from each other (m) */
  apart: number;
}

/** a real ball played by a real contact, the body drawn every step: what is seen around the touch (`t` = 0) */
function receive(b: Ball) {
  const s = scene({ seed: 3, dice: { roll: 0.6 } });
  const a = s.athlete('L', 1, { x: 0, z: Z, yaw: 0 });
  const v = new AthleteView(a, makeKit(0, false, 1));
  const B = v.rig.bones;
  const at = (x: THREE.Object3D) => x.getWorldPosition(new THREE.Vector3());
  const T = 1.2;
  const steep = b.steep ?? 0.3;
  const to = { x: b.at[0], y: b.at[1], z: Z - b.at[2] };
  // (sent backwards along its way in, with what gravity does to it on the way)
  const vz = b.speed * Math.cos(steep);
  // (from this side of the net: it starts over it. An easy ball is seen coming for a second)
  const fly = Math.min(b.speed < 10 ? 1.1 : 0.55, (Z - 1) / vz);
  const vy = -b.speed * Math.sin(steep) + BALL.gravity * fly;
  const from = { x: to.x, y: to.y - vy * fly + 0.5 * BALL.gravity * fly * fly, z: to.z - vz * fly };
  const lead = b.speed > 20 ? 0.13 : 0.26;
  const frames: Frame[] = [];
  let sent = false;
  while (s.sim.simTime < T + 1.4) {
    const t = s.sim.simTime;
    if (!sent && t >= T - fly) {
      sent = true;
      s.send({ from, to, time: fly }, { kind: 'serve', side: -1, athlete: null } as never);
    }
    if (!a.action && !s.touches.length && t >= T - lead) a.startAction('pass', t);
    if (a.action && !a.action.resolved) s.sim.contact.tryPass(a, a.action);
    a.low = t < T ? 1 : 0;
    s.step();
    a.interpolate(1);
    s.sim.ball.interpolate(1, false);
    a.ballPos = s.sim.ball.active ? s.sim.ball.rpos : null;
    a.ballVel = s.sim.ball.active ? s.sim.ball.state.v : null;
    a.alert = 1;
    if (a.ballPos) a.lookAt.copy(a.ballPos);
    v.passZone = s.sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
    v.update(DT, s.sim.simTime);
    const hips = at(B.hips);
    const chest = at(B.chest);
    const neck = at(B.neck);
    const sh = [at(B.upperArmL), at(B.upperArmR)];
    const wrists = [at(B.handL), at(B.handR)];
    const mid = sh[0].clone().add(sh[1]).multiplyScalar(0.5);
    const arm = wrists[0].clone().add(wrists[1]).multiplyScalar(0.5).sub(mid);
    const touch = s.touches[0];
    frames.push({
      t: touch ? s.sim.simTime - touch.t : s.sim.simTime - T,
      touched: !!touch,
      hips,
      chest,
      sh,
      wrists,
      feet: [at(B.footL), at(B.footR)],
      elbows: [at(B.lowerArmL), at(B.lowerArmR)],
      lean: Math.atan2(hips.z - neck.z, neck.y - hips.y),
      tip: Math.atan2(neck.x - hips.x, neck.y - hips.y),
      arms: Math.PI / 2 + Math.atan2(arm.y, Math.hypot(arm.x, arm.z)),
      apart: wrists[0].distanceTo(wrists[1]),
    });
  }
  const touch = s.touches[0];
  expect(touch, 'the ball is played').toBeDefined();
  const when = (t: number) => frames.find((f) => f.touched && f.t >= t - 1e-6)!;
  const before = (t: number) => frames.filter((f) => !f.touched).at(-Math.round(t / DT) - 1)!;
  return { frames, touch, when, before };
}

/** two feet in a passer's base */
const STOOD = [new THREE.Vector3(-0.4, 0, 0), new THREE.Vector3(0.4, 0, 0)] as const;

/** how far apart the feet are (m) */
const apart = (f: Frame) => f.feet[0].distanceTo(f.feet[1]);

const lift = () => receive({ at: [0, 1.05, 0.45], speed: 8, steep: 0.9 });
const float = () => receive({ at: [0, 0.66, 0.45], speed: 15 });
const spike = () => receive({ at: [0, 0.62, 0.42], speed: 27, steep: 0.45 });
const right = () => receive({ at: [0.45, 0.66, 0.4], speed: 15 });
const left = () => receive({ at: [-0.45, 0.66, 0.4], speed: 15 });

describe('the platform is a mirror (passFace)', () => {
  it('it faces halfway between the way the ball comes and the way it goes', () => {
    const vin = new THREE.Vector3(0, -6, -14);
    const n = passFace(vin, new THREE.Vector3(0, 8, 4), new THREE.Vector3());
    const out = vin.clone().addScaledVector(n, -2 * vin.dot(n));
    // the ball mirrored in it goes up and forward, at about the way it is meant to
    expect(Math.atan2(out.y, out.z)).toBeGreaterThan(0.4);
    // and a free ball dropping steeply is met on a flatter platform than a serve
    const free = passFace(new THREE.Vector3(0, -7, -4), new THREE.Vector3(0, 8, 4), new THREE.Vector3());
    expect(free.y).toBeGreaterThan(n.y + 0.1);
  });

  it('a ball on your right for a setter on your left: the right arm is the higher one, and the left shoulder drops', () => {
    const vin = new THREE.Vector3(0, -5, -15);
    const n = passFace(vin, new THREE.Vector3(-3.5, 8, 3.5), new THREE.Vector3());
    const c = platformAcross(new THREE.Vector3(0.2, -0.8, 0.5).normalize(), n, new THREE.Vector3());
    expect(c.y).toBeGreaterThan(0.1);
    const pose = solvePass(new THREE.Vector3(0.45, 0.75, 0.4), n, dimsFor(H), newPassPose());
    // (positive: to the left)
    expect(pose.roll).toBeGreaterThan(0.1);
    expect(pose.tip).toBeGreaterThan(0.05);
  });

  it('the lower the ball is met, the lower the hips and the further forward the trunk; one at the chest is taken leaning back', () => {
    const n = passFace(new THREE.Vector3(0, -5, -15), new THREE.Vector3(0, 8, 4), new THREE.Vector3());
    const d = dimsFor(H);
    const at = (y: number) => solvePass(new THREE.Vector3(0, y, 0.45), n, d, newPassPose());
    expect(at(0.6).drop).toBeGreaterThan(at(0.95).drop + 0.1);
    expect(at(0.95).drop).toBeGreaterThan(at(1.3).drop + 0.05);
    expect(at(0.6).lean).toBeGreaterThan(at(0.95).lean);
    expect(at(1.35).lean).toBeLessThan(0);
  });

  it('a knock is over nothing at the touch, all of it a moment later, and dies away', () => {
    expect(knock(0, 0.1)).toBe(0);
    expect(knock(0.1, 0.1)).toBeCloseTo(1);
    expect(knock(0.5, 0.1)).toBeLessThan(0.1);
  });
});

describe('receiving a serve, as the body shows it', () => {
  it('waits in a wide, low base: the feet twice the shoulders apart, the hips well down, the hands low and apart', () => {
    const f = float().before(0.3);
    expect(apart(f)).toBeGreaterThan(0.4 * H);
    expect(f.hips.y).toBeLessThan(0.42 * H);
    expect(f.lean).toBeGreaterThan(0.4);
    expect(f.apart).toBeGreaterThan(0.12);
    for (const w of f.wrists) expect(w.y).toBeLessThan(f.hips.y + 0.05);
  });

  it('an easy ball is waited for nearly standing, the feet a little wider than the shoulders; a serve lower and wider', () => {
    const soft = float().before(0.02);
    const easy = lift().before(0.62);
    expect(apart(easy)).toBeLessThan(0.34 * H);
    expect(easy.lean).toBeLessThan(0.35);
    // (0.7 s before it he starts to sink)
    expect(lift().before(0.72).hips.y).toBeGreaterThan(0.48 * H);
    expect(apart(soft)).toBeGreaterThan(apart(easy) + 0.1);
    expect(soft.hips.y).toBeLessThan(easy.hips.y - 0.15);
  });

  it('the arms are late: apart until the ball is nearly there, then together and straight as it arrives', () => {
    const r = float();
    expect(r.before(0.28).apart).toBeGreaterThan(0.12);
    const f = r.before(0);
    expect(f.apart).toBeLessThan(0.1);
    // elbows 172 degrees (SD 5), measured
    for (let i = 0; i < 2; i++) {
      const up = f.sh[i].clone().sub(f.elbows[i]);
      expect((up.angleTo(f.wrists[i].clone().sub(f.elbows[i])) * 180) / Math.PI).toBeGreaterThan(160);
    }
  });

  it('the ball lands on the forearms, above the wrists, whatever comes', () => {
    for (const play of [lift, float, right, left]) {
      const r = play();
      const f = r.when(0);
      for (let i = 0; i < 2; i++) {
        const arm = new THREE.Line3(f.elbows[i], f.wrists[i]);
        const on = arm.closestPointToPoint(r.touch.ev.point, true, new THREE.Vector3());
        // (its surface within a few centimetres of both arms, and not down on the hands)
        expect(on.distanceTo(r.touch.ev.point)).toBeLessThan(BALL.radius + 0.09);
        expect(on.distanceTo(f.wrists[i]), `${r.touch.ev.point.toArray().map((x) => x.toFixed(2))} arm ${i}`).toBeGreaterThan(0.04);
      }
    }
  });

  it('the harder the ball that is on its way, the wider the base he hops out into', () => {
    const base = (speed: number) => {
      const pm = new PassMotion();
      const o = {
        dt: DT,
        d: dimsFor(H),
        act: null,
        feet: true,
        id: 1,
        hand: 1,
        eyes: false,
        wait: 1,
        run: 0,
        speed,
        stood: STOOD,
        moved: new THREE.Vector3(),
        over: false,
        down: 1,
        early: false,
        leaving: false,
      };
      const [ball, vin, vout] = [new THREE.Vector3(0, 0.7, 0.45), new THREE.Vector3(0, -5, -speed), new THREE.Vector3(0, 8, 4)];
      for (let t = 0; t < 0.6; t += DT) pm.update({ ...o, tr: t, seen: true, ball, tBall: 1.2 - t, vin, vout });
      return pm.feet[1].lat - pm.feet[0].lat;
    };
    expect(base(15)).toBeGreaterThan(base(8) + 0.15);
    expect(base(26)).toBeGreaterThan(base(15) + 0.1);
  });

  it('a float is played with still arms, and the legs do the rest: the platform stays on its line while the hips come up', () => {
    const r = float();
    const f = r.when(0.02);
    for (const t of [0.05, 0.1, 0.16]) expect(Math.abs(r.when(t).arms - f.arms), `${t}`).toBeLessThan(0.15);
    // hardly up yet at 0.1 s, upright by 0.5: he does not stop halfway and he does not jump up
    expect(r.when(0.1).hips.y).toBeLessThan(f.hips.y + 0.05);
    expect(r.when(0.5).hips.y).toBeGreaterThan(f.hips.y + 0.2);
    expect(r.when(0.5).lean).toBeLessThan(0.25);
  });

  it('after a float the hands part and stay up in front of him, and only then hang', () => {
    const r = float();
    const g = r.when(0.5);
    expect(g.apart).toBeGreaterThan(0.12);
    for (const w of g.wrists) expect(w.y).toBeGreaterThan(g.hips.y + 0.16);
    const h = r.when(0.95);
    for (const w of h.wrists) expect(w.y).toBeLessThan(h.hips.y + 0.03);
  });

  it('a free ball is sent by the legs: lowest well before it, on the way up at the touch, tall after it', () => {
    const r = lift();
    const lowest = r.frames.reduce((a, b) => (b.hips.y < a.hips.y ? b : a));
    expect(lowest.touched).toBe(false);
    expect(lowest.t).toBeLessThan(-0.15);
    const f = r.when(0);
    expect(f.hips.y).toBeGreaterThan(lowest.hips.y + 0.02);
    expect(r.when(0.05).hips.y).toBeGreaterThan(f.hips.y + 0.01);
    expect(r.when(0.45).hips.y).toBeGreaterThan(dimsFor(H).hipY - 0.04 * H);
  });

  it('down and up under an easy ball is one motion: he does not sit and wait for it', () => {
    for (const r of [lift(), float()]) {
      const f = r.frames.filter((x) => x.t > -0.9 && x.t < 0.4);
      const low = Math.min(...f.map((x) => x.hips.y));
      // (how long the hips are at the bottom, and how long they stand still on the way)
      expect(f.filter((x) => x.hips.y < low + 0.012).length * DT).toBeLessThan(0.2);
    }
  });

  it('one foot is clearly in front of the other under an easy ball', () => {
    const [a, b] = lift().when(0).feet;
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(0.12);
  });

  it('the arms come up with the legs, on through a free ball to level and never past it, and go down together', () => {
    const r = lift();
    const [b, f, g] = [r.before(0.08), r.when(0), r.when(0.3)];
    expect(f.arms).toBeGreaterThan(b.arms + 0.05);
    expect(g.arms).toBeGreaterThan(f.arms + 0.25);
    for (const x of r.frames.filter((y) => y.touched && y.t < 0.5)) expect(x.arms).toBeLessThan(Math.PI / 2 + 0.08);
    // still one platform on the way down, then by the sides
    expect(r.when(0.5).apart).toBeLessThan(0.1);
    expect(r.when(0.5).arms).toBeLessThan(g.arms - 0.05);
    expect(r.when(0.9).apart).toBeGreaterThan(0.2);
    expect(r.when(0.9).arms).toBeLessThan(0.45);
  });

  it('an easy ball is met at the waist, a hard one down at the knees', () => {
    const at = (r: ReturnType<typeof receive>) => r.touch.ev.point.y / H;
    expect(at(receive({ at: [0, 1.0, 0.45], speed: 7, steep: 1.1 }))).toBeGreaterThan(0.48);
    expect(at(spike())).toBeLessThan(0.42);
    expect(passHeight(H, 7)).toBeCloseTo(CONTACT.passHeight.easy * H);
    expect(passHeight(H, 25)).toBeCloseTo(CONTACT.passHeight.hard * H);
  });

  it.each([
    ['right', right, 1],
    ['left', left, -1],
  ] as const)('a ball outside the %s knee: the hips go to it and the shoulders away from it', (_, play, s) => {
    const f = play().when(0);
    const feet = (f.feet[0].x + f.feet[1].x) / 2;
    expect((f.hips.x - Math.min(Math.abs(feet), 0.05) * s) * s).toBeGreaterThan(0.05);
    expect(f.tip * s).toBeLessThan(-0.05);
    // the arms go out to it
    for (const w of f.wrists) expect(w.x * s).toBeGreaterThan(0.2);
  });
});

describe('the hit', () => {
  /** how far the wrists are knocked back towards the body, at most, over the first 0.12 s */
  const given = (r: ReturnType<typeof receive>) => {
    const at = r.before(0).arms;
    return Math.max(...r.frames.filter((f) => f.touched && f.t < 0.12).map((f) => at - f.arms));
  };

  /** the pass alone, no body drawn: a ball met at `ball` (m from the feet: right, up, ahead), coming at `speed` m/s; what the hit does every step after it */
  const knocked = (speed: number, ball: [number, number, number]) => {
    const pm = new PassMotion();
    const act = { t0: 0, resolved: false, contactT: 0 };
    const vin = new THREE.Vector3(0, -0.3, -0.95).multiplyScalar(speed);
    const vout = new THREE.Vector3(0, 8, 4);
    const at = new THREE.Vector3(...ball);
    const T = 0.4;
    const out = [];
    for (let t = DT; t < T + 0.6; t += DT) {
      if (t >= T && !act.resolved) Object.assign(act, { resolved: true, contactT: t });
      const tBall = Math.max(T - t, 0);
      const o = {
        dt: DT,
        tr: t,
        d: dimsFor(H),
        act,
        feet: true,
        id: 1,
        hand: 1,
        eyes: false,
        wait: 1,
        run: 0,
        speed,
        stood: STOOD,
        moved: new THREE.Vector3(),
        over: false,
        down: 1,
        early: false,
        leaving: false,
      };
      pm.update({ ...o, seen: !act.resolved, ball: at.clone(), tBall, vin: vin.clone(), vout });
      if (act.resolved) out.push({ t: t - act.contactT, arms: pm.turn, trunk: pm.hit.lean, hips: pm.hit.back });
    }
    return out;
  };
  /** when it is furthest gone, and how far */
  const furthest = (x: { t: number }[], pick: 'arms' | 'trunk' | 'hips') =>
    (x as Record<string, number>[]).reduce((m, f) => (Math.abs(f[pick]) > Math.abs(m[pick]) ? f : m));

  it('the arms are knocked back off a ball beside the body, a hard one many times as far as a float, and come back to their line', () => {
    const beside: [number, number, number] = [0.6, 0.95, 0.4];
    const [soft, hard] = [knocked(14, beside), knocked(27, beside)];
    expect(hard[0].arms).toBe(0);
    expect(furthest(hard, 'arms').arms).toBeGreaterThan(0.1);
    expect(furthest(hard, 'arms').arms).toBeGreaterThan(2 * furthest(soft, 'arms').arms);
    expect(Math.abs(hard.at(-1)!.arms)).toBeLessThan(0.01);
  });

  it('the arms go first, then the trunk, then the hips', () => {
    const f = knocked(27, [0.6, 0.95, 0.4]);
    expect(furthest(f, 'arms').t).toBeLessThan(furthest(f, 'trunk').t);
    expect(furthest(f, 'trunk').t).toBeLessThan(furthest(f, 'hips').t);
    expect(furthest(f, 'hips').hips).toBeGreaterThan(0.04);
  });

  it('a ball met high rocks the trunk back, one low and in front folds it forward', () => {
    expect(furthest(knocked(20, [0.6, 1.3, 0.35]), 'trunk').trunk).toBeGreaterThan(0.03);
    expect(furthest(knocked(16, [0, 0.6, 0.5]), 'trunk').trunk).toBeLessThan(-0.03);
  });

  it('a touch says how fast the ball came: what the thump, the squash and your camera go by', () => {
    expect(float().touch.ev.incoming).toBeGreaterThan(12);
    expect(float().touch.ev.incoming).toBeLessThan(18);
    expect(spike().touch.ev.incoming).toBeGreaterThan(22);
  });

  it('the harder the ball, the further the arms are knocked back: a spike far more than a float', () => {
    const [soft, hard] = [given(float()), given(spike())];
    expect(hard).toBeGreaterThan(soft + 0.12);
    expect(hard).toBeGreaterThan(0.2);
  });

  it('a hard ball low at the body is let through: the arms are driven down between the feet, the trunk folds after them, and he comes up late', () => {
    const r = spike();
    const f = r.before(0);
    const g = r.when(0.25);
    expect(g.lean).toBeGreaterThan(f.lean + 0.2);
    for (const w of g.wrists) {
      expect(w.y).toBeLessThan(0.45);
      expect(w.y).toBeGreaterThan(0.03);
      expect(Math.abs(w.x)).toBeLessThan(0.2);
    }
    // the arms first, the trunk after them
    const most = (pick: (x: (typeof r.frames)[number]) => number) =>
      r.frames.filter((x) => x.touched && x.t < 0.5).reduce((a, b) => (pick(b) > pick(a) ? b : a)).t;
    expect(most((x) => x.lean)).toBeGreaterThan(0.12);
    expect(r.when(0.45).hips.y).toBeLessThan(f.hips.y + 0.06);
  });

  it('no part of the body jumps at the touch but the arms: the hips and the chest move a few centimetres a frame at most', () => {
    for (const play of [lift, float, spike, right, left]) {
      const f = play().frames;
      for (let i = 1; i < f.length; i++) {
        // (at 120 steps a second)
        expect(f[i].hips.distanceTo(f[i - 1].hips)).toBeLessThan(0.04);
        expect(f[i].chest.distanceTo(f[i - 1].chest)).toBeLessThan(0.05);
      }
    }
  });

  it('nor do the arms, for a ball between an easy one and a float, met low: they are pushed down, they do not drop', () => {
    let most = 0;
    for (const speed of [11, 11.5, 12, 12.25, 12.5, 13])
      for (let id = 0; id < 12; id++) {
        const pm = new PassMotion();
        const act = { t0: 1, resolved: false, contactT: 1.26 };
        const still = { leaving: false, moved: new THREE.Vector3(), over: false, down: 0, early: false };
        const o = { dt: DT, d: dimsFor(H), feet: true, id, hand: 1, eyes: false, wait: 1, run: 0, speed, stood: STOOD, ...still };
        const [ball, vin, vout] = [new THREE.Vector3(0, 0.6, 0.45), new THREE.Vector3(0, -4, -speed), new THREE.Vector3(0, 8, 4)];
        let was = 0;
        for (let t = 0.5; t < 2.2; t += DT) {
          act.resolved = t >= act.contactT;
          pm.update({ ...o, tr: t, act: t < 1 ? null : act, seen: !act.resolved, ball, tBall: act.contactT - t, vin, vout });
          if (act.resolved) most = Math.max(most, Math.abs(pm.turn - was));
          was = pm.turn;
        }
      }
    // (rad a step, 120 of them a second. Before, up to 0.2 in the step of the touch)
    expect(most).toBeLessThan(0.06);
  });

  it('passers are not copies of each other: the same ball, each at a depth and a lean of their own, a little apart', () => {
    const six = Array.from({ length: 6 }, () => float().when(0.1));
    const spread = (pick: (f: Frame) => number) => {
      const x = six.map(pick);
      return Math.max(...x) - Math.min(...x);
    };
    expect(spread((f) => f.hips.y)).toBeGreaterThan(0.004);
    expect(spread((f) => f.hips.y)).toBeLessThan(0.06);
    expect(spread((f) => f.lean)).toBeGreaterThan(0.01);
    expect(spread((f) => f.lean)).toBeLessThan(0.15);
  });

  it('each passer has habits of their own, the same every time: some hold the arms out long, some let go at once', () => {
    /** how long after a float this player's arms let go of the line (s): their `n`th pass */
    const holds = (id: number, n: number) => {
      const pm = new PassMotion();
      const act = { t0: n, resolved: false, contactT: n + 0.2 };
      const o = {
        dt: DT,
        d: dimsFor(H),
        feet: true,
        id,
        hand: 1,
        eyes: false,
        wait: 1,
        run: 0,
        speed: 15,
        stood: STOOD,
        moved: new THREE.Vector3(),
        over: false,
        down: 1,
        early: false,
        leaving: false,
      };
      const [ball, vin, vout] = [new THREE.Vector3(0, 0.7, 0.45), new THREE.Vector3(0, -5, -14), new THREE.Vector3(0, 8, 4)];
      for (let t = n - 0.3; t < n + 1.5; t += DT) {
        act.resolved = t >= act.contactT;
        pm.update({ ...o, tr: t, act: t < n ? null : act, seen: !act.resolved, ball, tBall: act.contactT - t, vin, vout });
        if (pm.letGo > 0.5) return t - act.contactT;
      }
      return Infinity;
    };
    const players = Array.from({ length: 12 }, (_, id) => [1, 2, 3, 4].map((n) => holds(id, n)));
    const mean = players.map((x) => x.reduce((a, b) => a + b, 0) / x.length);
    expect(Math.max(...mean) - Math.min(...mean)).toBeGreaterThan(0.12);
    // (their own passes are nearer each other than that)
    for (const x of players) expect(Math.max(...x) - Math.min(...x)).toBeLessThan(0.12);
  });

  it('after a step out under a wide ball he comes back over his feet as they come in: the hips glide, they never jump', () => {
    const f = receive({ at: [-0.85, 0.5, 0.4], speed: 18 }).frames.filter((x) => x.touched);
    const out = Math.min(...f.map((x) => x.hips.x));
    expect(out).toBeLessThan(-0.25);
    // (over them where they are now: a lunge carries the body on a little, `PLAYER.digFall.goOn`)
    const { hips, feet } = f.at(-1)!;
    expect(Math.abs(hips.x - (feet[0].x + feet[1].x) / 2)).toBeLessThan(0.08);
    for (let i = 1; i < f.length; i++) expect(Math.abs(f[i].hips.x - f[i - 1].hips.x)).toBeLessThan(0.02);
  });
});

describe('out of a pass (`PLAYER.afterPass`)', () => {
  const { still, by, yours } = PLAYER.afterPass;

  /** you, holding a direction from before a ball at `speed` m/s is on your arms: your speed `t` s after it */
  const off = (speed: number, run: boolean) => {
    const a = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 }, { user: true });
    a.cmd.moveZ = run ? -1 : 0;
    let t = 0;
    const go = (until: number) => {
      for (; t < until; t += DT) a.step(DT, t);
      return a.speed;
    };
    go(1);
    a.passed(1, speed);
    a.cmd.moveZ = -1;
    return (after: number) => go(1 + after);
  };

  it('you walk out of it, then run: under way 0.2 s after it, half your speed at about 0.4 s, all of it by 0.75 s', () => {
    const v = off(8, false);
    const full = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 }).stats.shuffleSpeed;
    expect(v(0.1)).toBeLessThan(0.1);
    // (you are never stuck: with nothing at all for 0.4 s it felt like the keys did not work)
    expect(v(0.2)).toBeGreaterThan(0.2);
    expect(v(0.3)).toBeLessThan(full / 2);
    expect(v(0.5)).toBeGreaterThan(full / 2);
    expect(v(0.75)).toBeGreaterThan(full * 0.95);
  });

  it('a hard ball takes longer to get up from', () => {
    expect(off(25, false)(0.45)).toBeLessThan(off(8, false)(0.45) - 0.3);
  });

  it('a run is slowed by the pass, not stopped dead', () => {
    const v = off(8, true);
    const full = v(0);
    expect(v(0.1)).toBeGreaterThan(full * 0.7);
    expect(v(still[0] - yours + 0.1)).toBeLessThan(full * 0.85);
  });

  it('an AI player opens the hips with the first step, not before it', () => {
    const a = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 });
    a.passed(0, 8);
    a.cmd.faceYaw = Math.PI / 2;
    let t = 0;
    const turned = (until: number) => {
      for (; t < until; t += DT) a.step(DT, t);
      return Math.abs(wrapAngle(a.yaw));
    };
    expect(turned(still[0])).toBeLessThan(0.02);
    expect(turned(still[0] + 0.15)).toBeLessThan(0.4);
    expect(turned(by[0])).toBeGreaterThan(1.3);
  });

  it('the AI, too: nobody plays a ball and turns and runs in the same step', () => {
    const { time } = PLAYER.digFall.goOn;
    const passes: { a: Athlete; t: number; still: number; most: number; yaw: number; turn: number; on: number }[] = [];
    const g = headlessGame('rally', 'OH', 11, {
      autoUser: true,
      watch: {
        contact: (e) => {
          if ((e.kind === 'pass' || e.kind === 'dig') && (e.form === 'platform' || e.form === 'side'))
            passes.push({ a: e.athlete, t: g.sim.simTime, still: Infinity, most: 0, yaw: e.athlete.yaw, turn: 0, on: 0 });
        },
      },
    });
    for (let f = 0; f < 60 * 150; f++) {
      g.frame();
      for (const p of passes) {
        const dt = g.sim.simTime - p.t;
        // (the feet of one who ran to it need a moment to stop, and a lunge carries the body on after the ball: `goOn`)
        p.on = Math.max(p.on, p.a['goesOn'].length() * (dt < 0.05 ? 1 : 0));
        if (dt > 0.12 && dt < still[0]) p.still = Math.min(p.still, p.a.speed - p.on * (1 - dt / time));
        if (dt < still[0]) p.turn = Math.max(p.turn, Math.abs(wrapAngle(p.a.yaw - p.yaw)));
        if (dt > still[0] && dt < 1) p.most = Math.max(p.most, p.a.speed);
      }
    }
    expect(passes.length).toBeGreaterThan(15);
    for (const p of passes) {
      expect(p.still).toBeLessThan(0.6);
      expect(p.turn).toBeLessThan(0.05);
    }
    // (before: a median of 3.1 m/s already, 0.2 s after the ball)
    expect(passes.filter((p) => p.most > 1.5).length).toBeGreaterThan(passes.length * 0.6);
  }, 30_000);
});
