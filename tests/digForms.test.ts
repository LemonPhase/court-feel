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
  /** still running as the ball gets there: which way (to their right, ahead), as hard as they can go */
  run?: [side: number, ahead: number];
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
    a.low = t < T ? 1 : 0;
    // (its team has sent it to the ball)
    a.sent = !d.you && t < T;
    const touch = s.touches[0];
    if (d.run) {
      const on = t > T - 0.5 && !touch;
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
  it('at the chest it is dug off the folded forearms, at the face off the open hands, and beside the shoulder off them too', () => {
    expect(highDig(0, 0.65)).toBe('wing');
    expect(highDig(0, 0.9)).toBe('hands');
    // (beside the body it is the shoulder that counts: a ball lower than that is the platform's, swung out to it)
    for (const side of [-1, 1]) {
      expect(highDig(side * 0.25, 0.75)).toBe('hands');
      expect(highDig(side * 0.25, 0.6)).toBe('side');
    }
    const digs = [dig({ at: [0, 0.66 * H] }), dig({ at: [0, 0.92 * H] }), dig({ at: [0.5, 0.76 * H] }), dig({ at: [0.5, 0.6 * H] })];
    expect(digs.map((e) => e?.form)).toEqual(['high', 'high', 'high', 'high']);
    expect(digs.map((e) => e?.note)).toEqual(['Chicken wing', 'Overhand dig', 'Overhand dig', 'Side dig']);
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
  const reach = (d: Partial<DigReach>) => digFall({ lat: 0, up: 0.35, fwd: 0.2, speed: 26, runLat: 0, runFwd: 0, own: 0, ...d });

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
    ...[0.62, 0.68, 0.78, 0.9].map((up): Dig => ({ at: [0, up * H] })),
    ...[-0.55, -0.4, 0.4, 0.55].flatMap((x) => [0.76, 0.86, 0.94].map((up): Dig => ({ at: [x, up * H] }))),
  ];
  /** a lunge out to either side, at the shins, the thighs and the waist, from standing and on the run, and a run forward */
  const lunges: Dig[] = [
    ...[-0.95, -0.67, -0.4, 0.4, 0.67, 0.95].flatMap((x) => [0.35, 0.6, 0.85, 1.05].map((y): Dig => ({ at: [x, y, 0.35] }))),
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
    for (const d of [...over, ...lunges.filter((q) => !q.run)]) {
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

  it('beside a shoulder it is the dig in front of the face: both palms behind the ball, the fingers up, the thumbs in', () => {
    const hands = over.filter((d) => highDig(d.at[0] / H, d.at[1] / H) === 'hands');
    expect(hands.length).toBe(13);
    for (const d of hands)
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
        const apart = (b: 'thumb' | 'little') => p(v, `${b}TipL`).distanceTo(p(v, `${b}TipR`));
        expect(apart('thumb'), JSON.stringify(d)).toBeLessThan(0.08);
        expect(apart('little'), JSON.stringify(d)).toBeGreaterThan(0.15);
      });
  });

  it('out of a low dig on the run the hands do not come up to the face: they go on after the ball, or down to the floor', () => {
    for (const d of lunges.filter((q) => q.run && q.at[1] < 0.6)) {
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
        Math.abs(d.at[0]) > 0.5 ? 2 : 1.5,
      );
      expect(up, `${JSON.stringify(d)}: a hand over its shoulder`).toBeLessThan(0.01);
    }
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

  it('nobody does the splits: out of a ball over the platform the feet are a step apart, out of the longest lunge a leg', () => {
    for (const d of over) {
      const m = legs(d);
      const what = `${JSON.stringify(d)}: ${JSON.stringify(m)}`;
      expect(m.wide, what).toBeLessThan(0.52);
      expect(m.split, what).toBeLessThan(1.4);
      expect(m.toes, what).toBeLessThan(0.75);
      expect(m.up, `one foot is on the floor: ${what}`).toBeLessThan(0.1);
    }
    for (const d of lunges) {
      const m = legs(d);
      const what = `${JSON.stringify(d)}: ${JSON.stringify(m)}`;
      expect(m.wide, what).toBeLessThan(0.72);
      expect(m.split, what).toBeLessThan(2);
      expect(m.up, `one foot is on the floor: ${what}`).toBeLessThan(0.1);
    }
  });

  it('nothing holds a digger up: knocked back, there is a foot under their weight or they sit down', () => {
    let sat = 0;
    for (const d of over) {
      const m = legs(d);
      if (m.hips < 0.16) sat++;
      else expect(m.back, `${JSON.stringify(d)}: ${JSON.stringify(m)}`).toBeLessThan(0.03);
    }
    // (some do, most step back)
    expect(sat).toBeGreaterThan(0);
    expect(sat).toBeLessThan(over.length / 2);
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
          q.copy(v.rig.bones[`hand${s}`].quaternion);
          const turn = Math.abs(wrapAngle(2 * Math.atan2(q.y, q.w)));
          expect(turn, `${s} ${t.toFixed(2)} ${JSON.stringify(d)}`).toBeLessThan(1.4);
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
