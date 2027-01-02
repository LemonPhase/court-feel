import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CHARACTER, CONTACT, PLAYER } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { Athlete } from '../src/game/athlete';
import { highMeet } from '../src/character/digMotion';
import { digFall, type DigFall, type DigReach, highDig } from '../src/game/digForm';
import { wrapAngle } from '../src/core/mathx';
import { DT, scene } from './scene';

// The digs that are not on the platform (`CONTACT.highDig`), and what the body does after a hard one
// (`PLAYER.digFall`, src/character/digMotion.ts). The facts are men's defence watched frame by frame:
// Japanese liberos for the falls and the lunges, beach defenders for the ball over the platform (issue #193).

/** a defender this far (m) off the net, facing it; a libero, this tall */
const Z = 6.2;
const H = new Athlete('L', 1).height;

interface Dig {
  /** where the ball is met: to the defender's right, up, ahead of them (m), and how fast it comes (m/s) */
  at: [side: number, up: number, ahead?: number];
  speed?: number;
  /** a fall this big, in place of the one the play works out: what is drawn of it is the fact */
  fall?: Pick<DigFall, 'way' | 'amount'>;
  /** it is you (`eyes`: in first person), and you press a way this long after the touch (s) */
  you?: { eyes?: boolean; go?: number };
  /** the press comes this long before the ball (s) */
  lead?: number;
  /** how long to watch after the touch (s) */
  watch?: number;
  /** caught standing up: they were not getting down for a ball */
  stand?: boolean;
  /** still running as the ball gets there: which way (to their right, ahead), as hard as they can go */
  run?: [side: number, ahead: number];
  /** and how long before the ball they set off (s) */
  off?: number;
}

/** a hard ball from over the net dug by a real contact, the body drawn every step: `see` is told of each, `t` s after the touch */
function dig(d: Dig, see?: (t: number, v: AthleteView, a: Athlete) => void) {
  const s = scene({ seed: 3, dice: { roll: 0.6 } });
  const a = s.athlete('L', 1, { x: 0, z: Z, yaw: 0 }, d.you ? { user: true } : {});
  const v = new AthleteView(a, makeKit(0, false, 1));
  if (d.you?.eyes) v.setFirstPerson(true);
  const T = 1.2;
  const [runX, runZ] = [d.run?.[0] ?? 0, -(d.run?.[1] ?? 0)];
  const to = { x: d.at[0], y: d.at[1], z: Z - (d.at[2] ?? CONTACT.highDig.ahead) };
  const from = { x: d.at[0] * 0.4 - 1.2, y: 2.9, z: 0.35 };
  const fly = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / (d.speed ?? 26);
  const { sim } = s;
  let sent = false;
  while (sim.simTime < T + (d.watch ?? 0.1)) {
    const t = sim.simTime;
    if (!sent && t >= T - fly) {
      sent = true;
      // (on the run: it comes to where they will be)
      to.x += a.pos.x + a.vel.x * (T - t);
      to.z += a.pos.z - Z + a.vel.z * (T - t);
      s.send({ from, to, time: fly }, { kind: 'spike', side: -1, athlete: null });
    }
    if (!a.action && !s.touches.length && t >= T - (d.lead ?? 0.14)) a.startAction('pass', t);
    if (!d.you && a.action && !a.action.resolved) sim.contact.tryPass(a, a.action);
    a.low = t < T && !d.stand ? 1 : 0;
    // (its team has sent it to the ball)
    a.sent = !d.you && t < T;
    const touch = s.touches[0];
    if (d.run) {
      const on = t > T - (d.off ?? 0.5) && !touch;
      a.cmd.moveX = on ? runX : 0;
      a.cmd.moveZ = on ? runZ : 0;
      a.cmd.faceYaw = 0;
    }
    if (d.you?.go !== undefined && touch && t >= touch.t + d.you.go) a.cmd.moveZ = -1;
    s.step();
    const act = a.action ?? a.lastAction;
    if (d.fall && act?.fall) act.fall = { ...act.fall, ...d.fall };
    a.interpolate(1);
    sim.ball.interpolate(1, false);
    a.ballPos = sim.ball.active ? sim.ball.rpos : null;
    a.ballVel = sim.ball.active ? sim.ball.state.v : null;
    a.alert = 1;
    if (a.ballPos) a.lookAt.copy(a.ballPos);
    v.passZone = sim.contact.platformPoint(a, v.passZone ?? new THREE.Vector3());
    v.passHelp = sim.contact.passHelp(a);
    v.flight = sim.ball.active ? sim.ball.ensurePrediction(sim.env) : null;
    v.update(DT, sim.simTime);
    see?.(s.touches[0] ? sim.simTime - s.touches[0].t : Math.min(sim.simTime - T, -1e-6), v, a);
  }
  return s.touches[0]?.ev;
}

const at = (
  v: AthleteView,
  bone: 'hips' | 'head' | 'shinL' | 'shinR' | 'footL' | 'footR' | 'handL' | 'handR' | 'lowerArmL' | 'lowerArmR',
) => v.rig.bones[bone].getWorldPosition(new THREE.Vector3());

describe('a hard ball over the platform (`CONTACT.highDig`)', () => {
  it('in front of the body it is the open hands, at the chest as at the face; beside the chest the platform swung out, from the shoulder up the hands', () => {
    for (let up = CONTACT.highDig.from; up < CONTACT.highDig.top; up += 0.02)
      for (const down of [0, 1]) for (const lat of [-0.1, 0, 0.1]) expect(highDig(lat, up, down), `${lat} ${up.toFixed(2)}`).toBe('hands');
    for (const side of [-1, 1]) {
      expect(highDig(side * 0.25, 0.75, 1)).toBe('hands');
      expect(highDig(side * 0.25, 0.68, 1)).toBe('side');
      expect(highDig(side * 0.25, 0.56, 1)).toBe('side');
    }
    const digs = [dig({ at: [0, 0.6 * H] }), dig({ at: [0, 0.92 * H] }), dig({ at: [0.5, 0.76 * H] }), dig({ at: [0.45, 0.62 * H] })];
    expect(digs.map((e) => e?.form)).toEqual(['high', 'high', 'high', 'high']);
    expect(digs.map((e) => e?.note)).toEqual(['Overhand dig', 'Overhand dig', 'Overhand dig', 'Side dig']);
  });

  it('a chicken wing is the last resort of one caught standing, beside them between the chest and the top of the shoulders', () => {
    for (const side of [-1, 1]) {
      for (const up of [0.71, 0.76, 0.82]) {
        expect(highDig(side * 0.25, up, 0), `${up}`).toBe('wing');
        // (down in the stance the same ball is over the shoulder)
        expect(highDig(side * 0.25, up, 1), `${up}`).toBe('hands');
      }
      // over the shoulder it is the hands, under the chest or further out than an elbow the others
      expect(highDig(side * 0.25, 0.88, 0)).toBe('hands');
      expect(highDig(side * 0.25, 0.65, 0)).toBe('side');
      expect(highDig(side * 0.4, 0.76, 0)).toBe('hands');
      const ball: Dig['at'] = [side * 0.45, 0.76 * H];
      expect(dig({ at: ball, stand: true })?.note).toBe('Chicken wing');
      expect(dig({ at: ball })?.note).toBe('Overhand dig');
      expect(dig({ at: [side * 0.45, 0.65 * H], stand: true })?.note).toBe('Side dig');
      // you: standing there waiting for it you are down, still on the run you are not
      expect(dig({ at: ball, you: {} })?.note).toBe('Overhand dig');
      expect(dig({ at: ball, you: {}, run: [0, 0.6] })?.note).toBe('Chicken wing');
    }
  });

  it('getting down takes a moment: a ball there before it is over catches them standing', () => {
    const s = scene({ seed: 3 });
    const a = s.athlete('L', 1, { x: 0, z: Z, yaw: 0 });
    a.low = 1;
    const at = a.downIn(0.15);
    s.run(0.05);
    expect(a.down).toBeLessThan(CONTACT.highDig.stands);
    s.run(0.1);
    // (and what is drawn before the touch knew it: the arms do not change their mind)
    expect(a.down).toBeCloseTo(at, 2);
    expect(a.down).toBeGreaterThan(CONTACT.highDig.stands);
    a.jumpPress();
    s.run(0.4);
    expect(a.down).toBeLessThan(CONTACT.highDig.stands);
  });

  it('a chicken wing goes up, over the digger, and not to the setter: a ball the platform takes goes on to where it was meant for', () => {
    /** how far towards the net (the setter) it is sent, how far off it comes down again to the height it was met at, and how high it goes over that (m) */
    const flight = (at: Dig['at'], stand = false) => {
      let v: THREE.Vector3 | null = null;
      const e = dig({ at, stand, watch: 0.03 }, (t, view) => {
        if (t >= 0 && view.athlete.ballVel) v ??= new THREE.Vector3().copy(view.athlete.ballVel);
      })!;
      expect(v).not.toBeNull();
      const over = v!.y / 9.81;
      return { form: e.form, note: e.note, on: e.point.z - e.target.z, far: Math.hypot(v!.x, v!.z) * 2 * over, high: (v!.y * over) / 2 };
    };
    const arms = flight([0, 0.4 * H]);
    expect(arms.form).toBe('platform');
    for (const side of [-0.42, 0.42]) {
      const wing = flight([side, 0.76 * H], true);
      expect(wing.note).toBe('Chicken wing');
      expect(wing.high).toBeGreaterThan(1.5);
      expect(wing.on).toBeLessThan(arms.on * 0.75);
      expect(wing.far).toBeLessThan(wing.high * 2);
    }
  });

  it('it is kept up, never better than Good: nobody passes to the setter off the chest', () => {
    for (const up of [0.6, 0.7, 0.8, 0.9, 1])
      for (const lead of [0.05, 0.1, 0.15, 0.2, 0.25]) {
        const e = dig({ at: [0, up * H], lead });
        expect(e?.form, `${up} of the body`).toBe('high');
        expect(e?.grade).not.toBe('Perfect');
      }
  });

  it('one over the head goes by, and so does a soft one at the face: that is a ball for the hands or a step back', () => {
    expect(dig({ at: [0, (CONTACT.highDig.top + 0.06) * H] })).toBeUndefined();
    expect(dig({ at: [0, 0.9 * H], speed: CONTACT.highDig.speed - 2 })).toBeUndefined();
  });

  it('a ball that drops on them, however fast, is let down to the platform: the chest is for one that comes at it', () => {
    const s = scene({ seed: 3, dice: { roll: 0.6 } });
    const a = s.athlete('L', 1, { x: 0, z: Z, yaw: 0 });
    s.send({ from: { x: 0, y: 11, z: Z - 0.4 }, v: { x: 0, y: -8, z: 0 } }, { kind: 'pass', side: 1, athlete: null });
    s.run(3, () => {
      if (!a.action && s.sim.ball.pos.y < 3.4) a.startAction('pass', s.sim.simTime);
      if (a.action && !a.action.resolved) s.sim.contact.tryPass(a, a.action);
      return s.touches.length > 0;
    });
    expect(s.touches[0]?.ev.incoming).toBeGreaterThan(CONTACT.highDig.speed);
    expect(s.touches[0]?.ev.form).toBe('platform');
  });

  it('a ball at the knees is still the platform’s', () => {
    expect(dig({ at: [0, 0.3 * H, 0.45] })?.form).toBe('platform');
  });

  it('it is met where the arms are: a ball on its way in is not dug a metre in front of the chest', () => {
    for (const side of [-0.6, -0.3, 0, 0.3, 0.6]) {
      const e = dig({ at: [side, 0.72 * H] })!;
      // (a hard ball does 0.22 m in a step: it is met on the one nearest to them)
      expect(Math.abs(Z - e.point.z - CONTACT.highDig.ahead), `${side} m to the side`).toBeLessThan(0.2);
    }
  });

  it('a ball across the body is there before it is level with it (`highMeet`)', () => {
    const out = { x: 0, y: 0, z: 0 };
    const me = { x: 0, y: 0, z: Z };
    // straight in: level with the arms
    const straight = highMeet({ x: 0, y: 1.3, z: Z - 5 }, { x: 0, y: 0, z: 25 }, me, 0, H, out);
    expect(straight).toBeCloseTo((5 - CONTACT.highDig.ahead) / 25, 3);
    // from the left, past the right shoulder: nearest the arms while it is still in front of them
    const across = highMeet({ x: -3.6, y: 1.3, z: Z - 5 }, { x: 18, y: 0, z: 18 }, me, 0, H, out);
    expect(across).toBeGreaterThan(0);
    expect(Z - out.z).toBeGreaterThan(CONTACT.highDig.ahead + 0.1);
    // (nowhere on its way is it nearer to them: they are as far to a side as they go)
    const K = CONTACT.highDig;
    const gap = (t: number) => {
      const x = -3.6 + 18 * t;
      return Math.hypot(Math.max(0, Math.abs(x) - K.side), 5 - 18 * t - K.ahead);
    };
    for (let t = 0; t < 0.4; t += 0.005) expect(gap(across)).toBeLessThan(gap(t) + 0.005);
    // out of reach, past them already, or slow: no ball for that
    expect(highMeet({ x: 2, y: 1.3, z: Z - 5 }, { x: 0, y: 0, z: 25 }, me, 0, H, out)).toBe(-1);
    expect(highMeet({ x: 0, y: 1.3, z: Z + 1 }, { x: 0, y: 0, z: 25 }, me, 0, H, out)).toBe(-1);
    expect(highMeet({ x: 0, y: 1.3, z: Z - 5 }, { x: 0, y: 0, z: 8 }, me, 0, H, out)).toBe(-1);
  });

  it('an AI defender digs a spike at the chest with no time to get under it', () => {
    let dug = 0;
    let high = 0;
    for (const x of [-0.2, 0, 0.2])
      for (const up of [0.6, 0.65, 0.7]) {
        const s = scene({ seed: 5 });
        const us = s.team(1);
        const L = us.players.get('L')!;
        const to = { x: L.pos.x + x, y: up * L.height, z: L.pos.z - 0.35 };
        const from = { x: L.pos.x * 0.3, y: 3.1, z: -1.2 };
        const time = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / 24;
        s.send({ from, to, time }, { kind: 'spike', side: -1, athlete: null });
        s.run(time + 0.2, () => s.touches.length > 0);
        const e = s.touches[0]?.ev;
        if (!e) continue;
        dug++;
        if (e.form === 'high') high++;
      }
    expect(dug).toBe(9);
    expect(high).toBeGreaterThanOrEqual(8);
  });
});

describe('whether a digger keeps their feet (`digFall`)', () => {
  const F = PLAYER.digFall;
  const reach = (d: Partial<DigReach>) =>
    digFall({ lat: 0, up: 0.35, fwd: 0.2, speed: 26, runLat: 0, runFwd: 0, arms: null, own: 0, ...d });

  it('a ball in front of them at the knees knocks nobody over: 0.27 kg moves no one', () => {
    expect(reach({}).amount).toBeLessThan(0.05);
  });

  it('further out to a side they go after it, onto the floor at a full stretch, the way they reached', () => {
    const out = [0.3, 0.4, 0.5, 0.6].map((lat) => reach({ lat, up: 0.2 }));
    for (let i = 1; i < out.length; i++) expect(out[i].amount).toBeGreaterThan(out[i - 1].amount);
    expect(out[0].amount).toBeLessThan(F.least);
    expect(out[3].amount).toBeGreaterThan(F.down);
    expect(out[3]).toMatchObject({ way: 'side', side: 1 });
    expect(reach({ lat: -0.6, up: 0.2 })).toMatchObject({ way: 'side', side: -1 });
  });

  it('a hard ball at the chest puts them on their heels, and less when they were coming forward', () => {
    const chest = reach({ up: 0.7 });
    expect(chest.way).toBe('back');
    expect(chest.amount).toBeGreaterThan(F.least);
    expect(reach({ up: 0.7, runFwd: 2 }).amount).toBeLessThan(chest.amount);
  });

  it('one off a hand or an arm beside the body sends them away from it as well; a platform is square to it, and goes straight back', () => {
    for (const side of [-1, 1]) {
      for (const arms of ['wing', 'hands'] as const) {
        const d = reach({ lat: side * 0.25, up: 0.75, arms });
        expect(d.way).toBe('back');
        expect(d.amount).toBeGreaterThan(F.least);
        expect(d.off! * side).toBeLessThan(-0.9);
      }
      expect(Math.abs(reach({ lat: side * 0.25, up: 0.63, arms: 'side' }).off!)).toBe(0);
    }
    expect(Math.abs(reach({ up: 0.63, arms: 'hands' }).off!)).toBeLessThan(0.01);
  });

  it('a ball low and far in front is gone down after, forward', () => {
    expect(reach({ up: 0.13, fwd: 0.5 }).way).toBe('front');
    expect(reach({ up: 0.13, fwd: 0.5 }).amount).toBeGreaterThan(F.least);
  });

  it('with time to get there they stay up: a slow ball ends nobody on the floor', () => {
    for (const d of [{ lat: 0.6, up: 0.2 }, { up: 0.75 }, { up: 0.13, fwd: 0.5 }])
      expect(reach({ ...d, speed: F.speed[0], own: 1 }).amount).toBe(0);
  });

  it('two diggers do not go out of the same ball alike', () => {
    expect(reach({ lat: 0.5, up: 0.25, own: 1 }).amount).toBeGreaterThan(reach({ lat: 0.5, up: 0.25, own: -1 }).amount + 0.2);
  });
});

describe('out of a dig: the play', () => {
  /** how fast somebody who wants to be off is `t` s after a hard dig that ended in `fall` */
  const speedAt = (t: number, fall: DigFall | null, you = false) => {
    const a = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 }, { user: you });
    a.passed(0, 25, fall, 0);
    a.cmd.moveZ = -1;
    for (let u = 0; u < t; u += DT) a.step(DT, u);
    return a.speed;
  };
  const floor: DigFall = { way: 'side', amount: 1, side: 1 };

  it('an AI player who went to the floor is up again before they run: 1.5 s, and one who kept their feet is long gone', () => {
    expect(speedAt(PLAYER.digFall.still, floor)).toBeLessThan(0.1);
    expect(speedAt(PLAYER.digFall.still, null)).toBeGreaterThan(2.5);
    expect(speedAt(PLAYER.digFall.by + 0.1, floor)).toBeGreaterThan(3);
  });

  it('you are never held on the floor: a fall is as long as you let it be', () => {
    expect(speedAt(0.6, floor, true)).toBeCloseTo(speedAt(0.6, null, true), 6);
  });

  it('a lunge carries the body on after the ball, and a ball at the chest sends it back a step', () => {
    const drift = (way: DigFall['way'], amount: number, lat: number) => {
      const a = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 });
      a.passed(0, 25, { way, amount, side: lat < 0 ? -1 : 1 }, lat);
      for (let u = 0; u < 1; u += DT) a.step(DT, u);
      return a.pos;
    };
    expect(drift('side', 0.6, 0.9).x).toBeGreaterThan(0.2);
    expect(drift('side', 0.6, -0.9).x).toBeLessThan(-0.2);
    expect(Math.abs(drift('side', 0.6, 0.9).x)).toBeLessThanOrEqual(PLAYER.digFall.goOn.most + 0.02);
    expect(drift('back', 0.5, 0).z).toBeGreaterThan(Z + 0.15);
    // (and one beside the chest back and away from it)
    const a = scene({ seed: 3 }).athlete('L', 1, { x: 0, z: Z, yaw: 0 });
    a.passed(0, 25, { way: 'back', amount: 0.5, side: 1, off: -1 }, 0.4);
    for (let u = 0; u < 1; u += DT) a.step(DT, u);
    expect(a.pos.z).toBeGreaterThan(Z + 0.15);
    expect(a.pos.x).toBeLessThan(-0.08);
    // (one met in front of the body leaves it where it is)
    expect(Math.abs(drift('side', 0, 0.1).x)).toBeLessThan(0.01);
  });

  it('it does so once: the same player’s next touch does not send them off that way again', () => {
    const a = scene({ seed: 3 }).athlete('S', 1, { x: 0, z: Z, yaw: 0 });
    a.passed(0, 25, { way: 'side', amount: 0.6, side: 1 }, 0.9);
    let u = 0;
    for (; u < 2; u += DT) a.step(DT, u);
    const x = a.pos.x;
    a.lastTouchT = u;
    for (; u < 3; u += DT) a.step(DT, u);
    expect(a.pos.x).toBeCloseTo(x, 6);
  });
});

describe('out of a dig: the body', () => {
  const ways: (Required<Pick<Dig, 'at' | 'fall'>> & Pick<Dig, 'run'>)[] = [
    ...[0.2, 0.5, 1].flatMap((amount) => [
      { at: [0.85, 0.35, 0.3] as Dig['at'], fall: { way: 'side' as const, amount } },
      { at: [-0.85, 0.6, 0.3] as Dig['at'], fall: { way: 'side' as const, amount } },
      { at: [0, 0.68 * H] as Dig['at'], fall: { way: 'back' as const, amount } },
      { at: [0.1, 0.32, 0.75] as Dig['at'], fall: { way: 'front' as const, amount } },
    ]),
    // (and running as it comes, as most who go to the floor are)
    { at: [0.7, 0.35, 0.3], fall: { way: 'side', amount: 1 }, run: [1, 0] },
    { at: [-0.7, 0.5, 0.3], fall: { way: 'side', amount: 1 }, run: [-0.7, 0.7] },
    { at: [0, 0.68 * H], fall: { way: 'back', amount: 1 }, run: [0, -1] },
    { at: [0.1, 0.4, 0.6], fall: { way: 'front', amount: 1 }, run: [0, 1] },
  ];

  it('the ball is on the arms at the touch, wherever it is met', () => {
    for (const up of [0.62, 0.7, 0.8, 0.9])
      for (const side of [-0.55, -0.25, 0, 0.25, 0.55]) {
        let gap = Infinity;
        const e = dig({ at: [side, up * H] }, (t, v) => {
          if (gap < Infinity || t < 0) return;
          const p = e0(v);
          gap = Math.min(...(['L', 'R'] as const).map((s) => armGap(v, s, p)));
        });
        expect(e?.form).toBe('high');
        expect(gap, `${up} of the body, ${side} m to the side`).toBeLessThan(BALL.radius + 0.13);
      }
  });

  it('no part of it goes through the floor, on the way down or up again', () => {
    const [q, tip] = [new THREE.Quaternion(), new THREE.Vector3()];
    for (const w of ways) {
      const low: Record<string, number> = {};
      dig({ ...w, watch: 1.9 }, (_t, v) => {
        for (const b of ['handL', 'handR'] as const) {
          tip.set(0, -v.rig.dims.hand, 0).applyQuaternion(v.rig.bones[b].getWorldQuaternion(q));
          low.fingers = Math.min(low.fingers ?? 9, (at(v, b).y + tip.y) / H);
        }
        for (const b of ['hips', 'head', 'shinL', 'shinR', 'footL', 'footR', 'handL', 'handR', 'lowerArmL', 'lowerArmR'] as const)
          low[b] = Math.min(low[b] ?? 9, at(v, b).y / H);
      });
      const what = `${w.run ? 'running, ' : ''}${w.fall.way} ${w.fall.amount}: ${JSON.stringify(low)}`;
      expect(low.hips, what).toBeGreaterThan(0.08);
      expect(low.head, what).toBeGreaterThan(0.2);
      expect(low.fingers, what).toBeGreaterThan(0);
      expect(Math.min(low.shinL, low.shinR), what).toBeGreaterThan(0.015);
      expect(Math.min(low.footL, low.footR), what).toBeGreaterThan(0.035);
      expect(Math.min(low.handL, low.handR), what).toBeGreaterThan(0.025);
      expect(Math.min(low.lowerArmL, low.lowerArmR), what).toBeGreaterThan(0.05);
    }
  });

  it('they go down once: the hips do not dip, come up and go down again on the way', () => {
    for (const w of ways.filter((q) => q.fall.amount === 1)) {
      let lowest = 9;
      let up = 0;
      dig({ ...w, watch: 0.6 }, (t, v) => {
        const y = at(v, 'hips').y / H;
        if (t < 0.1) return;
        lowest = Math.min(lowest, y);
        up = Math.max(up, y - lowest);
      });
      expect(up, `${w.run ? 'running, ' : ''}${w.fall.way}`).toBeLessThan(0.045);
    }
  });

  it('a big one ends on the floor, a small one on the feet, and either way they are up again within 1.9 s', () => {
    for (const w of ways) {
      let hips = 9;
      let last = 0;
      dig({ ...w, watch: 1.9 }, (_t, v) => {
        last = at(v, 'hips').y / H;
        hips = Math.min(hips, last);
      });
      const what = `${w.run ? 'running, ' : ''}${w.fall.way} ${w.fall.amount}`;
      // (forward they are on their hands and knees: the hips stay up)
      if (w.fall.amount === 1) expect(hips, what).toBeLessThan(w.fall.way === 'front' ? 0.32 : 0.16);
      if (w.fall.amount === 0.2) expect(hips, what).toBeGreaterThan(0.2);
      expect(last, what).toBeGreaterThan(0.4);
    }
  });

  it('nothing snaps: an elbow, a knee or the hips never jump from one frame to the next', () => {
    // (the arms go up past the way they bend, to a ball by the ear, and come down past it, from a lunge)
    const past: typeof ways = [-0.4, 0.4].map((x) => ({ at: [x, 1.8], fall: { way: 'back', amount: 0 } }));
    past.push({ at: [-1, 0.95], fall: { way: 'side', amount: 0.5 } });
    for (const w of [...ways, ...past]) {
      const was: Record<string, THREE.Vector3> = {};
      const most: Record<string, number> = {};
      dig({ ...w, watch: 1.9 }, (t, v) => {
        // (at the touch itself the arms are knocked back: that one is quick)
        for (const b of ['hips', 'shinL', 'shinR', 'lowerArmL', 'lowerArmR'] as const) {
          const p = at(v, b);
          if (was[b] && (t < -0.02 || t > 0.06)) most[b] = Math.max(most[b] ?? 0, p.distanceTo(was[b]) / DT);
          was[b] = p;
        }
      });
      const what = `${w.run ? 'running, ' : ''}${w.fall.way} ${w.fall.amount}: ${JSON.stringify(most)}`;
      expect(most.hips, what).toBeLessThan(6);
      expect(Math.max(most.shinL, most.shinR), what).toBeLessThan(13);
      expect(Math.max(most.lowerArmL, most.lowerArmR), what).toBeLessThan(20);
    }
  });

  it('press a way and you are up and off: out of a lunge you never go down, and off the floor in a third of a second', () => {
    const hips = (go: number, when: number) => {
      let [low, then] = [9, 0];
      dig({ at: [0.85, 0.35, 0.3], fall: { way: 'side', amount: 1 }, you: { go }, watch: when + 0.05 }, (t, v) => {
        const y = at(v, 'hips').y / H;
        low = Math.min(low, y);
        if (t <= when) then = y;
      });
      return { low, then };
    };
    expect(hips(0.1, 0.6).low).toBeGreaterThan(0.2);
    const late = hips(0.6, 0.6 + CHARACTER.dig.scramble + 0.05);
    expect(late.low).toBeLessThan(0.16);
    expect(late.then).toBeGreaterThan(0.38);
  });

  it('seen from inside, your eyes stay off the floor however far the dig went', () => {
    for (const way of ['side', 'back'] as const) {
      let low = 9;
      dig(
        { at: way === 'side' ? [0.85, 0.35, 0.3] : [0, 0.68 * H], fall: { way, amount: 1 }, you: { eyes: true }, watch: 1.5 },
        (_t, v) => {
          low = Math.min(low, v.eyePos.y / H);
        },
      );
      expect(low, way).toBeGreaterThan(0.5);
    }
  });

  it('an AI defender’s arms are on their way before the press; yours go when you press, and not before', () => {
    const early = (you?: Dig['you']) => {
      let up = 0;
      dig({ at: [0, 0.7 * H], lead: 0.03, you }, (t, v) => {
        if (t < -0.035) up = Math.max(at(v, 'handL').y, at(v, 'handR').y) / H;
      });
      return up;
    };
    expect(early()).toBeGreaterThan(early({}) + 0.1);
  });

  /** where the ball is drawn */
  const e0 = (v: AthleteView) => new THREE.Vector3().copy((v.athlete.action ?? v.athlete.lastAction)!.contactPoint);
  /** how far `p` is from a forearm or its hand (m) */
  const armGap = (v: AthleteView, s: 'L' | 'R', p: THREE.Vector3) => {
    const elbow = at(v, `lowerArm${s}`);
    const wrist = at(v, `hand${s}`);
    const tip = wrist.clone().addScaledVector(wrist.clone().sub(elbow).normalize(), 0.16);
    return new THREE.Line3(elbow, tip).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
  };
});

describe('where the hands, the feet and the weight are', () => {
  type Bone = keyof AthleteView['rig']['bones'];
  const p = (v: AthleteView, b: Bone) => v.rig.bones[b].getWorldPosition(new THREE.Vector3());
  const [L, R] = ['L', 'R'] as const;
  /** a ball over the platform: at the chest, at the face, and beside either shoulder */
  const over: Dig[] = [
    ...[0.56, 0.62, 0.68, 0.78, 0.9].map((up): Dig => ({ at: [0, up * H] })),
    ...[-0.55, -0.4, 0.4, 0.55].flatMap((x) => [0.76, 0.86, 0.94].map((up): Dig => ({ at: [x, up * H] }))),
  ];
  /** caught standing, beside the top of the chest and up by the shoulder, near and further out: a chicken wing */
  const wings: Dig[] = [-0.55, -0.46, -0.4, 0.4, 0.46, 0.55].flatMap((x) =>
    [0.73, 0.76, 0.8].map((up): Dig => ({ at: [x, up * H], stand: true })),
  );
  /** a lunge out to either side, at the shins, the thighs and the waist, from standing and on the run, and a run forward */
  const lunges: Dig[] = [
    ...[-0.95, -0.67, -0.4, 0.4, 0.67, 0.95].flatMap((x) => [0.35, 0.6, 0.85, 0.9].map((y): Dig => ({ at: [x, y, 0.35] }))),
    ...[-0.95, 0.95].map((x): Dig => ({ at: [x, 1.05, 0.35] })),
    ...[-1, 1].flatMap((x) => [0.35, 0.7, 1].map((y): Dig => ({ at: [0.7 * x, y, 0.3], run: [x, 0] }))),
    { at: [0.1, 0.4, 0.6], run: [0, 1] },
    { at: [0.6, 0.5, 0.35], run: [0.7, 0.7] },
    { at: [-0.6, 0.5, 0.35], run: [-0.7, 0.7] },
  ];
  /** the body, looked at once: as the ball is on it */
  const touch = (d: Dig, see: (v: AthleteView, ball: THREE.Vector3) => void) => {
    let seen = false;
    const e = dig(d, (t, v) => {
      if (t < 0 || seen) return;
      seen = true;
      see(v, new THREE.Vector3().copy((v.athlete.action ?? v.athlete.lastAction)!.contactPoint));
    });
    expect(seen, JSON.stringify(d)).toBe(true);
    return e;
  };

  it('the ball is on the forearms as it is dug: beside them, low or at the waist, standing or on the run', () => {
    for (const d of lunges)
      touch(d, (v, ball) => {
        const off = [L, R].map((s) => {
          const [elbow, wrist] = [p(v, `lowerArm${s}`), p(v, `hand${s}`)];
          // (from the elbow to the thumbs: nobody digs it with their fingertips)
          const end = wrist.clone().add(wrist.clone().sub(elbow).setLength(0.05));
          return new THREE.Line3(elbow, end).closestPointToPoint(ball, true, new THREE.Vector3()).distanceTo(ball) - BALL.radius;
        });
        // (the bone is 4 to 8 cm under the skin the ball lies on, between the two arms)
        expect(Math.min(...off), JSON.stringify(d)).toBeLessThan(0.1);
        expect(Math.max(...off), JSON.stringify(d)).toBeGreaterThan(-0.02);
        expect(Math.max(...off), `${JSON.stringify(d)}: both arms`).toBeLessThan(0.14);
      });
  });

  it('the arms see where it will be, spin and all: over the last 0.03 s they settle, they do not jump to it', () => {
    for (const d of [...over, ...wings, ...lunges.filter((q) => !q.run)]) {
      const mid = (v: AthleteView) => p(v, 'handL').lerp(p(v, 'handR'), 0.5).sub(v.athlete.rpos);
      let before = new THREE.Vector3();
      let end: THREE.Vector3 | null = null;
      dig(d, (t, v) => {
        if (t < -0.03) before = mid(v);
        else if (t >= 0) end ??= mid(v);
      });
      expect(before.distanceTo(end!), JSON.stringify(d)).toBeLessThan(0.16);
    }
  });

  it('at the chest, at the face and beside a shoulder it is one dig: both palms behind the ball, the fingers up, the thumbs in', () => {
    for (const d of over) expect(highDig(d.at[0] / H, d.at[1] / H, 1), JSON.stringify(d)).toBe('hands');
    for (const d of over)
      touch(d, (v, ball) => {
        for (const s of [L, R]) {
          const q = v.rig.bones[`hand${s}`].getWorldQuaternion(new THREE.Quaternion());
          const palm = new THREE.Vector3(s === L ? 1 : -1, 0, 0).applyQuaternion(q);
          const fingers = new THREE.Vector3(0, -1, 0).applyQuaternion(q);
          const hand = p(v, `hand${s}`).addScaledVector(fingers, v.rig.dims.hand * 0.5);
          const what = `${s} ${JSON.stringify(d)}`;
          expect(palm.angleTo(ball.clone().sub(hand)), what).toBeLessThan(0.45);
          expect(hand.distanceTo(ball) - BALL.radius, what).toBeLessThan(0.05);
          expect(fingers.y, what).toBeGreaterThan(0.8);
          // (and the ball goes up off them, forward: they face it from behind and below)
          expect(palm.y, what).toBeGreaterThan(0.2);
          expect(palm.z, what).toBeLessThan(-0.4);
        }
        // (beside a shoulder the head goes to the ball, not away from it)
        const lean = Math.sign(ball.x) * (p(v, 'neck').x - p(v, 'hips').x);
        if (Math.abs(ball.x) > 0.3) expect(lean, JSON.stringify(d)).toBeGreaterThan(0.02);
        const apart = (b: 'thumb' | 'little') => p(v, `${b}TipL`).distanceTo(p(v, `${b}TipR`));
        expect(apart('thumb'), JSON.stringify(d)).toBeLessThan(0.08);
        expect(apart('little'), JSON.stringify(d)).toBeGreaterThan(0.15);
      });
  });

  it('nobody kneels to a chicken wing: they are as tall as the platform beside them has them, and more', () => {
    const tall = (d: Dig) => {
      let hips = 9;
      dig({ ...d, watch: 0.05 }, (t, v) => {
        if (t > -0.1) hips = Math.min(hips, p(v, 'hips').y / H);
      });
      return hips;
    };
    for (const d of wings) {
      const what = JSON.stringify(d);
      expect(tall(d), what).toBeGreaterThan(0.45);
      expect(tall(d), what).toBeGreaterThan(tall({ at: [d.at[0], 0.6 * H] }) + 0.03);
    }
  });

  it('a chicken wing is one bent arm: the elbow out level, the ball on top of it, the fist closed at the chest, the other arm out of the way', () => {
    // (every digger moves a little in their own way: two of them to a ball)
    for (const d of [...wings, ...wings]) {
      const [near, far] = d.at[0] < 0 ? [L, R] : [R, L];
      const e = touch(d, (v, ball) => {
        const what = JSON.stringify(d);
        const [shoulder, elbow, wrist] = [p(v, `upperArm${near}`), p(v, `lowerArm${near}`), p(v, `hand${near}`)];
        const arm = new THREE.Line3(elbow, wrist);
        const on = arm.closestPointToPoint(ball, true, new THREE.Vector3());
        // (the bone is 3 cm under the skin)
        expect(on.distanceTo(ball) - BALL.radius, what).toBeLessThan(0.09);
        expect(on.distanceTo(ball) - BALL.radius, what).toBeGreaterThan(0.02);
        expect(on.distanceTo(elbow), `${what}: from the elbow`).toBeLessThan(0.12);
        expect((ball.y - on.y) / on.distanceTo(ball), `${what}: on top of it`).toBeGreaterThan(0.6);
        // (nobody sits to it: for a lower ball the elbow hangs a little lower, and the forearm still lies level)
        expect(Math.abs(elbow.y - shoulder.y) / H, `${what}: level`).toBeLessThan(d.at[1] > 0.78 * H ? 0.11 : 0.16);
        expect(Math.abs(wrist.y - elbow.y) / H, `${what}: the forearm`).toBeLessThan(0.07);
        expect(Math.abs(elbow.x) - Math.abs(shoulder.x), `${what}: out`).toBeGreaterThan(0.12);
        const chest = p(v, `upperArm${L}`).lerp(p(v, `upperArm${R}`), 0.5);
        // (level with a lower ball it is lower on the chest)
        expect(wrist.distanceTo(chest) / H, `${what}: the fist at the chest`).toBeLessThan(d.at[1] > 0.78 * H ? 0.17 : 0.19);
        expect(p(v, `littleTip${near}`).distanceTo(wrist), `${what}: closed`).toBeLessThan(v.rig.dims.hand * 0.72);
        const free = p(v, `hand${far}`);
        expect((p(v, `upperArm${far}`).y - free.y) / H, `${what}: the other arm hangs`).toBeGreaterThan(0.12);
        expect(free.distanceTo(ball), what).toBeGreaterThan(0.5);
      });
      expect(e?.note, JSON.stringify(d)).toBe('Chicken wing');
    }
  });

  it('nobody plays a ball with the back of a hand: one that is on the ball has its palm to it', () => {
    let on = 0;
    for (const d of [...over, ...wings])
      touch(d, (v, ball) => {
        for (const s of [L, R]) {
          const q = v.rig.bones[`hand${s}`].getWorldQuaternion(new THREE.Quaternion());
          const palm = new THREE.Vector3(s === L ? 1 : -1, 0, 0).applyQuaternion(q);
          const hand = p(v, `hand${s}`).addScaledVector(new THREE.Vector3(0, -1, 0).applyQuaternion(q), v.rig.dims.hand * 0.5);
          if (hand.distanceTo(ball) - BALL.radius > 0.07) continue;
          on++;
          expect(palm.angleTo(ball.clone().sub(hand)), `${s} ${JSON.stringify(d)}`).toBeLessThan(0.8);
        }
      });
    // (both of every open-handed dig, and neither of a wing's)
    expect(on).toBe(over.length * 2);
  });

  it('a hard ball on one arm drives that shoulder back and the trunk away from it, the elbow up past the ear', () => {
    for (const d of wings) {
      const near = d.at[0] < 0 ? L : R;
      const out = Math.sign(d.at[0]);
      let was: { chest: THREE.Vector3; turn: number; tilt: number } | null = null;
      const m = { back: 0, away: 0, turn: 0, tilt: 0, elbow: -9, fist: 0, folded: 9 };
      dig({ ...d, watch: 0.3 }, (t, v) => {
        const [shoulder, elbow, wrist] = [p(v, `upperArm${near}`), p(v, `lowerArm${near}`), p(v, `hand${near}`)];
        if (t > -0.05) m.folded = Math.min(m.folded, shoulder.sub(elbow).angleTo(wrist.sub(elbow)));
        if (t < 0) return;
        const chest = p(v, 'neck');
        const line = p(v, 'upperArmR').sub(p(v, 'upperArmL'));
        const turn = -out * Math.atan2(line.z, line.x);
        const hips = p(v, 'hips');
        const tilt = (out * (hips.x - chest.x)) / (chest.y - hips.y);
        was ??= { chest, turn, tilt };
        m.back = Math.max(m.back, chest.z - was.chest.z);
        m.away = Math.max(m.away, out * (was.chest.x - chest.x));
        // (while the ball is what moves him: then the legs take over)
        if (t < 0.15) m.turn = Math.max(m.turn, was.turn - turn);
        if (t < 0.15) m.tilt = Math.max(m.tilt, tilt - was.tilt);
        m.elbow = Math.max(m.elbow, (p(v, `lowerArm${near}`).y - p(v, `upperArm${near}`).y) / H);
        m.fist = Math.max(m.fist, p(v, `hand${near}`).distanceTo(p(v, 'upperArmL').lerp(p(v, 'upperArmR'), 0.5)) / H);
      });
      const what = `${JSON.stringify(d)}: ${JSON.stringify(m)}`;
      expect(m.back, what).toBeGreaterThan(0.2);
      expect(m.away, what).toBeGreaterThan(0.05);
      expect(m.turn, what).toBeGreaterThan(0.35);
      expect(m.tilt, what).toBeGreaterThan(0.05);
      expect(m.elbow, what).toBeGreaterThan(0.04);
      expect(m.fist, what).toBeLessThan(0.22);
      // (an elbow folds to about 145 degrees and no further, not under the knock either)
      expect(m.folded, what).toBeGreaterThan(0.64);
    }
  });

  it('a hard ball on the open hands at the chest knocks the chest back, more than an easy one', () => {
    const knocked = (up: number, speed: number) => {
      let was: number | null = null;
      let back = 0;
      dig({ at: [0, up * H], speed, watch: 0.4 }, (t, v) => {
        if (t < 0) return;
        const z = p(v, 'neck').z;
        was ??= z;
        back = Math.max(back, z - was);
      });
      return back;
    };
    for (const up of [0.62, 0.68, 0.74]) {
      expect(knocked(up, 26), `${up}`).toBeGreaterThan(0.2);
      expect(knocked(up, 26), `${up}`).toBeGreaterThan(knocked(up, 16) + 0.04);
    }
  });

  it('out of a low dig on the run the hands do not come up to the face: they go on after the ball, or down to the floor', () => {
    // (every digger moves a little in their own way: eight of them)
    const eight = lunges.filter((q) => q.run && q.at[1] < 0.6).flatMap((d) => Array.from({ length: 8 }, () => d));
    for (const d of eight) {
      let folded = 9;
      let up = 0;
      dig({ ...d, watch: 0.35 }, (t, v) => {
        for (const s of [L, R]) {
          const [shoulder, elbow, wrist] = [p(v, `upperArm${s}`), p(v, `lowerArm${s}`), p(v, `hand${s}`)];
          // (once they are past the knee: the leg is on its way under them just after the touch)
          if (t > 0.1) up = Math.max(up, wrist.y - shoulder.y);
          if (t > 0) folded = Math.min(folded, shoulder.sub(elbow).angleTo(wrist.sub(elbow)));
        }
      });
      expect(folded, `${JSON.stringify(d)}: an elbow folds (rad; one met close in front has it bent at the touch)`).toBeGreaterThan(
        Math.abs(d.at[0]) > 0.5 ? 2.2 : 1.5,
      );
      expect(up, `${JSON.stringify(d)}: a hand over its shoulder`).toBeLessThan(0.01);
    }
  });

  it('whichever foot is next as a low one is dug on the run, no knee comes through and knocks the hands off the ball', () => {
    // (set off at any time, so the ball comes at any point of a stride: a leg brought up late put the hands 10 cm higher at the touch)
    let knocked = 0;
    let digs = 0;
    for (const d of lunges.filter((q) => q.run && q.at[1] < 0.6))
      for (let off = 0.35; off < 0.8; off += 0.04) {
        let was: THREE.Vector3[] | null = null;
        let quick = 0;
        dig({ ...d, off }, (t, v) => {
          if (t < -0.05 || t > 0.04) return;
          const now = [L, R].map((s) => p(v, `hand${s}`).sub(p(v, 'chest')));
          if (was) quick = Math.max(quick, ...now.map((q, i) => q.distanceTo(was![i]) / DT));
          was = now;
        });
        digs++;
        if (quick > 9) knocked++;
      }
    expect(digs).toBe(60);
    expect(knocked, `${knocked} of ${digs}`).toBeLessThan(5);
  });

  /** the feet and the legs from just before the touch until he is up again */
  const legs = (d: Dig) => {
    const m = { wide: 0, split: 0, toes: 0, hips: 9, back: 0, up: 0 };
    dig({ ...d, watch: 1.5 }, (t, v) => {
      if (t < -0.1) return;
      const [fl, fr, hips] = [p(v, 'footL'), p(v, 'footR'), p(v, 'hips')];
      const thigh = (s: 'L' | 'R') => p(v, `shin${s}`).sub(p(v, `thigh${s}`));
      const toe = (s: 'L' | 'R') => {
        const k = new THREE.Vector3(0, 0, -1).applyQuaternion(v.rig.bones[`foot${s}`].getWorldQuaternion(new THREE.Quaternion()));
        return Math.atan2(k.x, -k.z);
      };
      m.wide = Math.max(m.wide, Math.hypot(fl.x - fr.x, fl.z - fr.z) / H);
      m.split = Math.max(m.split, thigh(L).angleTo(thigh(R)));
      m.toes = Math.max(m.toes, Math.abs(wrapAngle(toe(R) - toe(L))));
      m.hips = Math.min(m.hips, hips.y / H);
      if (t >= 0) m.up = Math.max(m.up, Math.min(fl.y, fr.y) / H);
      // how far the weight is behind the heels, still up
      if (hips.y / H > 0.25) m.back = Math.max(m.back, p(v, 'chest').lerp(hips, 0.55).z - Math.max(fl.z, fr.z) - 0.05);
    });
    return m;
  };

  it('nobody does the splits: out of a ball over the platform the feet are a step apart', () => {
    for (const d of over) {
      const m = legs(d);
      const what = `${JSON.stringify(d)}: ${JSON.stringify(m)}`;
      expect(m.wide, what).toBeLessThan(0.52);
      expect(m.split, what).toBeLessThan(1.4);
      expect(m.toes, what).toBeLessThan(0.75);
      expect(m.up, `one foot is on the floor: ${what}`).toBeLessThan(0.1);
    }
  });

  for (const [name, balls] of [
    ['out of the longest lunge they are a leg apart', lunges],
    ['nor are they further under a chicken wing', wings],
  ] as const)
    it(name, () => {
      for (const d of balls) {
        const m = legs(d);
        const what = `${JSON.stringify(d)}: ${JSON.stringify(m)}`;
        expect(m.wide, what).toBeLessThan(0.72);
        expect(m.split, what).toBeLessThan(2);
        expect(m.up, `one foot is on the floor: ${what}`).toBeLessThan(0.1);
      }
    });

  it('nothing holds a digger up: knocked back, there is a foot under their weight or they sit down', () => {
    let sat = 0;
    for (const d of [...over, ...wings]) {
      const m = legs(d);
      if (m.hips < 0.16) sat++;
      else expect(m.back, `${JSON.stringify(d)}: ${JSON.stringify(m)}`).toBeLessThan(0.03);
    }
    // (some do, most step back)
    expect(sat).toBeGreaterThan(0);
    expect(sat).toBeLessThan((over.length + wings.length) / 2);
  });

  it('a lunge is a step: the near foot goes first, it is down at the touch, and the knee is over it, not out past it', () => {
    for (const d of lunges.filter((q) => !q.run && Math.abs(q.at[0]) > 0.5)) {
      const [near, far] = d.at[0] < 0 ? [L, R] : [R, L];
      const out = Math.sign(d.at[0]);
      let first: 'L' | 'R' | null = null;
      const from = new Map<string, THREE.Vector3>();
      let seen = false;
      dig(d, (t, v) => {
        for (const s of [near, far]) {
          const at = p(v, `foot${s}`);
          if (t < -0.3) from.set(s, at);
          else if (!first && at.distanceTo(from.get(s)!) > 0.08) first = s;
        }
        if (t < 0 || seen) return;
        seen = true;
        const [foot, knee, hips] = [p(v, `foot${near}`), p(v, `shin${near}`), p(v, `thigh${near}`)];
        expect(foot.y / H, `${JSON.stringify(d)}: down`).toBeLessThan(0.08);
        expect(out * (knee.x - foot.x), `${JSON.stringify(d)}: the knee past the foot`).toBeLessThan(0.33);
        expect(out * (hips.x - foot.x), `${JSON.stringify(d)}: the hips past the foot`).toBeLessThan(0.1);
      });
      expect(first, JSON.stringify(d)).toBe(near);
    }
  });
});

describe('met out in front, and not a step sooner or wider than it was', () => {
  it('a hard ball at the hips is dug up to 1.2 m out to either side, and one at 1.5 m goes by', () => {
    for (const side of [-1, 1]) {
      expect(dig({ at: [side * 1.2, 0.6, 0.35] }), `${side * 1.2} m`).toBeTruthy();
      expect(dig({ at: [side * 1.5, 0.6, 0.35] }), `${side * 1.5} m`).toBeUndefined();
    }
  });

  it('one that only clips the edge of the reach goes by, and so does one that is on the floor first', () => {
    // (within reach for one step of 8 ms and no more)
    expect(dig({ at: [-1.35, 0.6, 0.35] })).toBeUndefined();
    expect(dig({ at: [0, 0.12, 0.55] })).toBeUndefined();
  });

  it('the press is timed by when the ball is level with the arms, though it is met a little before that', () => {
    expect(dig({ at: [0.6, 0.4, 0.35], lead: 0.04 })?.grade).toBe('Late');
    expect(dig({ at: [0.6, 0.4, 0.35], lead: 0.0475 })?.grade).toBe('Good');
  });
});

describe('an arm in a dig is an arm', () => {
  // (a step out to either side at the shins, the thighs and the waist, a lunge, and the ways to the floor and up again)
  const balls: Dig[] = [
    ...[-0.95, -0.67, -0.5, 0.5, 0.67, 0.95].flatMap((x) => [0.35, 0.6, 0.85].map((y): Dig => ({ at: [x, y, 0.35] }))),
    ...[-0.4, 0, 0.4].flatMap((x) => [0.62, 0.72, 0.9].map((up): Dig => ({ at: [x, up * H, 0.35] }))),
    { at: [0.85, 0.35, 0.3], fall: { way: 'side', amount: 1 } },
    { at: [-0.85, 0.6, 0.3], fall: { way: 'side', amount: 1 } },
    { at: [0, 0.68 * H], fall: { way: 'back', amount: 1 } },
    { at: [0.45, 0.63 * H], fall: { way: 'back', amount: 1 } },
    { at: [0.1, 0.32, 0.75], fall: { way: 'front', amount: 1 } },
    // (and out of a run at it, forward and to a side)
    { at: [0.1, 0.4, 0.6], run: [0, 1] },
    { at: [0.7, 0.4, 0.3], run: [1, 0] },
    { at: [-0.7, 0.8, 0.3], run: [-1, 0] },
  ];
  type Bone = keyof AthleteView['rig']['bones'];
  const p = (v: AthleteView, b: Bone) => v.rig.bones[b].getWorldPosition(new THREE.Vector3());
  const [L, R] = ['L', 'R'] as const;

  it('it goes round the legs and the trunk, never through them, wherever the ball is met', () => {
    const K = CHARACTER.room;
    for (const d of balls) {
      let most = 0;
      let what = '';
      dig({ ...d, watch: 1.5 }, (t, v) => {
        if (t < -0.3) return;
        const near = new THREE.Vector3();
        const rods: [string, THREE.Vector3, THREE.Vector3, number][] = [L, R].flatMap((s) => [
          [`thigh${s}`, p(v, `thigh${s}`), p(v, `shin${s}`), K.thigh[1]],
          [`shin${s}`, p(v, `shin${s}`), p(v, `foot${s}`), K.shin[1]],
        ]);
        rods.push(['trunk', p(v, 'hips'), p(v, 'chest'), K.trunk]);
        for (const s of [L, R])
          for (const u of [0.35, 0.6, 0.85, 1.2]) {
            const q = p(v, `lowerArm${s}`).lerp(p(v, `hand${s}`), u);
            for (const [name, a, b, r] of rods) {
              new THREE.Line3(a, b).closestPointToPoint(q, true, near);
              const deep = r + 0.012 - near.distanceTo(q) / H;
              if (deep > most) [most, what] = [deep, `${s} arm in the ${name} at ${t.toFixed(2)} s`];
            }
          }
      });
      expect(most, `${JSON.stringify(d)}: ${what}`).toBeLessThan(0.02);
    }
  });

  it('a palm turns with its forearm, and no further than a wrist lets it: no hand is on back to front', () => {
    const q = new THREE.Quaternion();
    for (const d of balls)
      dig({ ...d, watch: 1.5 }, (t, v) => {
        if (t < -0.3) return;
        for (const s of [L, R]) {
          // (from the elbow on, all of it: the elbow is a hinge and the forearm bones cross. It was what was left at the wrist, 1.4 at most, once
          // the forearm had taken 0.6 of it, so a palm could be turned 200 degrees. A forearm turns 75 to 85 palm down
          // and 80 to 104 palm up (PMC6555111), 90 each in the textbooks)
          q.copy(v.rig.bones[`hand${s}`].quaternion);
          const turn = wrapAngle(2 * Math.atan2(q.y, q.w));
          const down = s === L ? -turn : turn;
          expect(down, `${s} ${t.toFixed(2)} ${JSON.stringify(d)}`).toBeLessThan(Math.PI / 2);
          expect(down, `${s} ${t.toFixed(2)} ${JSON.stringify(d)}`).toBeGreaterThan(-1.82);
          // ...and none of it is left for the wrist, which does not turn
          const r = v.rig.bones[`radius${s}`].quaternion;
          expect(wrapAngle(2 * Math.atan2(r.y, r.w))).toBeCloseTo(turn, 5);
        }
      });
  });

  it('to a ball beside the body both arms are long: the chest and the shoulders turn to it, the near elbow does not fold', () => {
    for (const d of balls.slice(0, 18)) {
      let bend = -1;
      dig(d, (t, v) => {
        if (t < 0 || bend >= 0) return;
        bend = 0;
        for (const s of [L, R]) {
          const [sh, el, wr] = [p(v, `upperArm${s}`), p(v, `lowerArm${s}`), p(v, `hand${s}`)];
          bend = Math.max(bend, el.clone().sub(sh).angleTo(wr.sub(el)));
        }
      });
      expect(bend, JSON.stringify(d)).toBeGreaterThanOrEqual(0);
      // (tucked in at the waist it gives a little; it was folded up to 104 degrees)
      expect(bend, JSON.stringify(d)).toBeLessThan(1.25);
    }
  });
});
