import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HIT_STYLES, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { wrapAngle } from '../src/core/mathx';
import type { V3 } from '../src/physics/ball';
import { HitterBrain } from '../src/ai/hitter';
import type { Action } from '../src/game/athlete';
import { attackHeight, laneFor } from '../src/game/plays';
import type { BoneName } from '../src/character/rig';
import { scene } from './scene';

const F = 1 / 120;

/** you, `z` m off the net, drawn 120 times a second */
function you(z: number, style = 'bow') {
  const s = scene({ seed: 3, hooks: { aimTargetFor: (_a, out) => out.set(1, 0, -7), aimAssist: () => 1 } });
  const a = s.athlete('OH', 1, { x: 0, z }, { user: true });
  const v = new AthleteView(a, makeKit(0, false, 1));
  v.hit.technique = HIT_STYLES.OH.find((x) => x.id === style)!;
  const at = (b: BoneName) => v.rig.bones[b].getWorldPosition(new THREE.Vector3());
  const ball = new THREE.Vector3();
  const frame = () => {
    for (let i = 0; i < SIM.hz * F; i++) s.step();
    a.interpolate(1);
    a.ballPos = s.sim.ball.active ? ball.copy(s.sim.ball.pos) : null;
    v.update(F, s.sim.simTime);
    v.root.updateMatrixWorld(true);
  };
  for (let i = 0; i < 60; i++) frame();
  return { s, a, v, at, frame };
}

/** a jump of theirs, from the press until they are down again: `each` frame, with the time since the press and since they left the floor */
function jump({ s, a, frame }: ReturnType<typeof you>, each: (t: number, up: number) => void): void {
  const t0 = s.sim.simTime;
  let off = Infinity;
  a.jumpPress();
  for (let i = 0; i < 240; i++) {
    const t = s.sim.simTime;
    if (a.state === 'load' && a.loadT >= 0.28) a.jumpRelease();
    if (a.state === 'air') off = Math.min(off, t);
    if (off < Infinity && a.state !== 'air') return;
    each(t - t0, t - off);
    frame();
  }
}

/** ...with a swing in it, released `after` s off the floor */
function hit(y: ReturnType<typeof you>, after: number, each: (act: Action | null, t: number) => void): void {
  let act: Action | null = null;
  let wound = false;
  jump(y, (t, up) => {
    if (up >= 0 && !wound) {
      wound = true;
      y.s.sim.contact.beginWindup(y.a);
    }
    if (up >= after && !act) act = y.s.sim.contact.releaseWindup(y.a, {});
    each(act, t);
  });
}

/** where the hitting hand is from its shoulder */
const reach = (y: ReturnType<typeof you>) => y.at('handR').sub(y.at('upperArmR'));

describe('your own hits, which nobody knows of before you press', () => {
  it('the hips come round into the plant, they are not there at once; and your second jump starts as your first did', () => {
    const y = you(2.9);
    const yaw = () => {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(y.v.rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()));
      return (Math.atan2(-f.x, -f.z) * 180) / Math.PI;
    };
    const start = () => {
      const turned: number[] = [];
      const was = yaw();
      hit(y, 0.25, (_, t) => {
        if (t < 0.1) turned.push(Math.abs(wrapAngle(((yaw() - was) * Math.PI) / 180) * 180) / Math.PI);
      });
      for (let i = 0; i < 150; i++) y.frame();
      return turned;
    };
    const [one, two] = [start(), start()];
    // (three frames: 13 degrees round when it all came at once)
    expect(one[3]).toBeLessThan(4);
    expect(one[11]).toBeGreaterThan(20);
    two.forEach((x, i) => expect(Math.abs(x - one[i])).toBeLessThan(3));
  });

  it('a jump to block is no hit: not on the way up, before your hands are asked for, nor on the way down after them', () => {
    for (const from of [-0.1, 0.12]) {
      const y = you(0.5);
      y.a.lookAt.set(0, 3, -2);
      let drawn = 0;
      let block: Action | null = null;
      jump(y, (t, up) => {
        const since = up >= 0 ? up : t - 0.28;
        if (since >= from && !block) block = y.a.startAction('block', y.s.sim.simTime);
        // (they touch it, and it is over while they are still in the air)
        if (block && up > 0.2 && !block.resolved) {
          block.resolved = true;
          block.contactT = y.s.sim.simTime;
        }
        drawn = Math.max(drawn, y.v.hit.w);
      });
      expect(block, `hands ${from}`).not.toBeNull();
      expect(drawn, `hands ${from}`).toBe(0);
    }
  });

  it('...and it stays a block when the ball comes over: with your hands never asked for, or let go before you leave the floor', () => {
    for (const asked of [false, true]) {
      const y = you(0.5);
      y.a.lookAt.set(0, 3, -2);
      let drawn = 0;
      let block: Action | null = null;
      jump(y, (t, up) => {
        if (asked && !block) block = y.a.startAction('block', y.s.sim.simTime);
        if (block?.held && t > 0.1) [block.held, block.releaseT] = [false, y.s.sim.simTime];
        if (up > 0.1) y.a.lookAt.set(0, 3, 1);
        drawn = Math.max(drawn, y.v.hit.w);
      });
      expect(drawn, asked ? 'let go' : 'never asked for').toBe(0);
    }
  });

  it('a ball of theirs coming over, wound up for in the air: the arm is drawn back from where it is, not by way of the side', () => {
    const y = you(0.75);
    y.a.lookAt.set(0, 3, -2);
    let wound = 0;
    let side = -1;
    jump(y, (_, up) => {
      if (up >= 0.08 && !wound) {
        wound = y.s.sim.simTime;
        y.s.sim.contact.beginWindup(y.a);
      }
      if (wound && y.s.sim.simTime < wound + 0.12) side = Math.max(side, reach(y).x);
    });
    expect(y.v.hit.style).not.toBeNull();
    expect(side).toBeLessThan(0.12);
  });

  it('on a ball you only just get to, the hand is on it', () => {
    // where they hit best, as the swing meets the ball
    const best = new THREE.Vector3();
    let y = you(2.6);
    hit(y, 0.25, (act) => act && !act.resolved && y.a.idealContact(best));
    for (const [dx, dy] of [
      [0, -0.95],
      [-0.6, -0.6],
    ]) {
      y = you(2.6);
      const to = { x: best.x + dx, y: best.y + dy, z: best.z };
      let gap = Infinity;
      let short = 0;
      let swung: Action | null = null;
      y.s.send({ from: { x: to.x - 3, y: 2.6, z: to.z }, to, time: 0.7 }, { athlete: null, kind: 'set', side: 1 });
      hit(y, 0.25, (act) => {
        if (!act?.resolved || swung) return;
        swung = act;
        short = y.a.idealContact(new THREE.Vector3()).distanceTo(act.contactPoint);
        gap = y.v.rig.bones.handR.localToWorld(new THREE.Vector3(0, -y.v.rig.dims.palm, 0)).distanceTo(act.contactPoint);
      });
      expect(swung!.miss).toBeFalsy();
      expect(short).toBeGreaterThan(0.65);
      expect(gap, `${dx} ${dy}`).toBeLessThan(0.16);
    }
  });

  it('a swing at a ball nobody could reach goes through the air: the hand does not leap after it, nor back', () => {
    const balls: (V3 | null)[] = [null, { x: 3, y: 2.5, z: 1.5 }, { x: 1.5, y: 3, z: 2 }];
    for (const to of balls) {
      const y = you(2.6);
      let most = 0;
      let was: THREE.Vector3 | null = null;
      if (to) y.s.send({ from: { x: to.x - 3, y: 2.5, z: to.z }, to, time: 0.75 }, { athlete: null, kind: 'set', side: 1 });
      hit(y, 0.25, (act) => {
        const now = reach(y);
        if (was && act) most = Math.max(most, now.distanceTo(was));
        was = now;
      });
      expect(most, JSON.stringify(to)).toBeLessThan(0.3);
    }
  });

  it('close to the net the hand goes on down after the ball, it does not stop there; and the elbow comes with it, it does not whirl round', () => {
    for (const style of ['bow', 'skater']) {
      const y = you(5, style);
      Object.assign(y.a.cmd, { moveZ: -1, sprint: true });
      while (y.a.pos.z > 2.1) y.frame();
      Object.assign(y.a.cmd, { moveZ: 0, sprint: false });
      let [slow, fast] = [Infinity, 0];
      let was: { hand: THREE.Vector3; elbow: THREE.Vector3 } | null = null;
      hit(y, 0.25, (act) => {
        const from = y.at('upperArmR');
        const now = { hand: y.at('handR').sub(from), elbow: y.at('lowerArmR').sub(from) };
        const after = act ? y.s.sim.simTime - act.contactT : -1;
        if (was && after > 0.015 && after < 0.06) slow = Math.min(slow, now.hand.distanceTo(was.hand) / F);
        if (was && after > 0.03 && after < 0.16) fast = Math.max(fast, now.elbow.distanceTo(was.elbow) / F);
        was = now;
        if (act) expect(Math.abs(act.contactPoint.z)).toBeLessThan(0.4);
      });
      expect(slow, style).toBeGreaterThan(4.4);
      expect(fast, style).toBeLessThan(20);
    }
  });

  it('put on a new spot as you come down from one, your feet are under you there', () => {
    const y = you(2.6);
    hit(y, 0.25, () => {});
    for (let i = 0; i < 6; i++) y.frame();
    y.s.sim.seatOf(y.a)!.place(3, 6, 0);
    let far = 0;
    for (let i = 0; i < 60; i++) {
      y.frame();
      for (const b of ['footL', 'footR'] as const) {
        const f = y.at(b);
        far = Math.max(far, Math.hypot(f.x - y.a.rpos.x, f.z - y.a.rpos.z));
      }
    }
    expect(far).toBeLessThan(0.4);
  });

  it('a body that first sees you in the air still draws your hit', () => {
    const y = you(2.6);
    let late: AthleteView | null = null;
    let fast = 0;
    let was: THREE.Vector3 | null = null;
    hit(y, 0.25, () => {
      if (y.a.state !== 'air') return;
      late ??= new AthleteView(y.a, makeKit(0, false, 1));
      late.update(F, y.s.sim.simTime);
      late.root.updateMatrixWorld(true);
      const at = (b: BoneName) => late!.rig.bones[b].getWorldPosition(new THREE.Vector3());
      const now = at('handR').sub(at('upperArmR'));
      if (was && late.hit.swinging) fast = Math.max(fast, now.distanceTo(was) / F);
      was = now;
    });
    expect(fast).toBeGreaterThan(14);
  });
});

describe('coming into the run-up', () => {
  it('on the move or from a stand, a hitter has a foot on the floor: never both off it for longer than a running stride', () => {
    const lane = laneFor('OH', 1);
    for (const style of ['bow', 'skater'])
      for (const hand of [1, -1] as const)
        for (const inside of [0, 1.5, 3]) {
          const s = scene({ seed: 3 });
          const a = s.athlete(
            'OH',
            1,
            { x: lane.sx + inside, z: lane.sz },
            { brain: (b) => Object.assign(new HitterBrain(b, lane), { isMySet: () => true }) },
          );
          a.hand = hand;
          const v = new AthleteView(a, makeKit(0, false, 1));
          v.hit.technique = HIT_STYLES.OH.find((x) => x.id === style)!;
          const y = attackHeight(a);
          let [sent, up, most] = [false, 0, 0];
          while (a.state === 'ground' && s.sim.simTime < 3) {
            if (!sent && s.sim.simTime > 0.2) {
              sent = true;
              const to = { x: lane.x, y, z: lane.z };
              s.send({ from: { x: 1.1, y: 2.6, z: 0.65 }, to, apex: y + lane.apexAbove }, { athlete: null, kind: 'set', side: 1 });
            }
            for (let i = 0; i < SIM.hz * F; i++) s.step();
            a.interpolate(1);
            v.update(F, s.sim.simTime);
            up = v.hit.feetOn && v.hit.feet.every((f) => !f.down) ? up + F : 0;
            most = Math.max(most, up);
          }
          expect(a.state, `${style} ${hand} ${inside}`).toBe('load');
          expect(most, `${style} ${hand} ${inside}`).toBeLessThan(0.15);
        }
  });
});
