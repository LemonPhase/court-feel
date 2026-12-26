import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, HIT_STYLES, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { BoneName } from '../src/character/rig';
import { ContactSystem } from '../src/game/contact';
import { idleIntent } from '../src/game/intent';
import { scene } from './scene';

// Tips, roll shots and jousts as they are drawn, beside a spike of the same hitter (HIT_FORM.soft,
// CHARACTER.joust). Off film: men's Nations League and club matches.

const F = 1 / SIM.hz;
/** how far (m) behind the ball the plant is */
const RUN = 0.95;
/** (`other`: a tip of a ball on the side of the hand they do not hit with) */
type Shot = 'spike' | 'tip' | 'other' | 'roll' | 'joust';

interface Pose {
  /** s from the ball on the hand */
  t: number;
  /** the hitting hand, its elbow and its shoulder, the other hand; and the ball */
  hand: THREE.Vector3;
  elbow: THREE.Vector3;
  shoulder: THREE.Vector3;
  other: THREE.Vector3;
  ball: THREE.Vector3;
  /** how far the wrist is bent over, from the line of the forearm (degrees, forward and down +) */
  wrist: number;
  feet: THREE.Vector3;
}

/** you, running up for a set `off` m off the net, drawn 120 times a second from the jump on */
function drawn(shot: Shot, style = 'bow', hand: 1 | -1 = 1): Pose[] {
  const off = shot === 'joust' ? 0.08 : 0.85;
  const go = (at: number | null) => {
    const s = scene({
      seed: 3,
      dice: { roll: 0.2 },
      hooks: { aimTargetFor: (_, o) => o.set(0.4, 0, shot === 'tip' || shot === 'other' ? -2.4 : -6) },
    });
    const me = s.athlete('OH', 1, { x: -0.1 * hand, z: off + RUN + 2.4, yaw: 0 }, { user: true });
    me.hand = hand;
    const them = shot === 'joust' ? s.athlete('MB', -1, { x: 0, z: -0.36, yaw: Math.PI }) : null;
    const seat = s.sim.seats[0];
    const v = new AthleteView(me, makeKit(0, false, 2));
    v.hit.technique = HIT_STYLES.OH.find((x) => x.id === style)!;
    const [h, o] = hand > 0 ? ['R', 'L'] : ['L', 'R'];
    const bone = (n: string) => v.rig.bones[n as BoneName].getWorldPosition(new THREE.Vector3());
    const out: Pose[] = [];
    let ideal = -1;
    let press = Infinity;
    for (let f = 0; f < 300; f++) {
      const p = idleIntent();
      const now = s.sim.simTime;
      const near = (t: number) => Math.abs(now - t) < F / 2;
      if (press === Infinity) {
        Object.assign(p, { moveZ: -1, steering: true, sprint: true });
        if (me.pos.z <= off + RUN + 0.45) {
          press = now;
          p.pressed.push('jump');
          them?.jumpPress();
          const to = { x: (shot === 'joust' ? -0.1 : shot === 'other' ? -0.38 : 0.1) * hand, y: shot === 'joust' ? 3 : 3.12, z: off };
          s.send(
            { from: { x: (shot === 'other' ? -0.2 : 1.6) * hand, y: 3.4, z: off + 0.25 }, to, time: 0.64 },
            { athlete: null, kind: 'set', side: 1 },
          );
        }
      }
      if (near(press + 0.3)) {
        p.released.push('jump');
        them?.jumpRelease();
      }
      if (them?.state === 'air' && !them.action) them.startAction('block', now);
      if (them) them.cmd.faceYaw = Math.PI;
      if (at === null && me.state === 'air' && ideal < 0)
        ideal = (shot === 'joust' ? s.sim.contact.joustAt(me) : s.sim.contact.ideal(me, now, 0.9))?.t ?? -1;
      if (at !== null) {
        for (const tap of shot === 'tip' || shot === 'other' ? [0.14] : shot === 'roll' ? [0.2, 0.1] : []) {
          if (near(at - tap)) p.pressed.push('attack');
          if (near(at - tap + 0.034)) p.released.push('attack');
        }
        if (shot === 'spike') {
          const lets = at - ContactSystem.swingLead(1);
          if (near(lets - 0.3)) p.pressed.push('attack');
          if (now > lets - 0.3 && now < lets) p.held.push('attack');
          if (near(lets)) p.released.push('attack');
        }
        if (shot === 'joust') {
          if (near(at - 0.2)) p.pressed.push('block');
          if (now > at - 0.2) p.held.push('block');
          if (near(at - 0.13)) p.pressed.push('attack');
          if (now > at - 0.13) p.held.push('attack');
        }
      }
      seat.hear(F, p);
      s.step();
      const { ball } = s.sim;
      ball.interpolate(1, false);
      for (const a of them ? [me, them] : [me]) {
        a.interpolate(1);
        a.ballPos = ball.active ? ball.rpos : null;
        if (ball.active) a.lookAt.copy(ball.rpos);
      }
      v.update(F, s.sim.simTime);
      if (at === null || me.state === 'ground') continue;
      v.root.updateMatrixWorld(true);
      const [wrist, elbow, shoulder] = [bone(`hand${h}`), bone(`lowerArm${h}`), bone(`upperArm${h}`)];
      const fingers = bone(`middle${h}`).sub(wrist).normalize();
      const fore = wrist.clone().sub(elbow).normalize();
      // (in the plane they face: ahead is -z)
      const angle = (d: THREE.Vector3) => Math.atan2(-d.z, d.y);
      out.push({
        t: s.sim.simTime - at,
        hand: wrist,
        elbow,
        shoulder,
        other: bone(`hand${o}`),
        ball: ball.rpos.clone(),
        wrist: ((angle(fingers) - angle(fore)) * 180) / Math.PI,
        feet: me.rpos.clone(),
      });
    }
    return { ideal, out, touches: s.touches };
  };
  const { ideal } = go(null);
  expect(ideal, `${shot}: a ball to hit`).toBeGreaterThan(0);
  const r = go(ideal);
  expect(r.touches.length, `${shot}: touched`).toBeGreaterThan(0);
  return r.out;
}

const when = (p: Pose[], t: number) => p.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
/** how high the hand is over its shoulder (m) */
const up = (p: Pose) => p.hand.y - p.shoulder.y;

describe('a soft hit, drawn', () => {
  const [spike, tip, roll, left] = [drawn('spike'), drawn('tip'), drawn('roll'), drawn('other')];

  it('is drawn like a spike until the last moment: a blocker sees no tip coming', () => {
    const arm = (p: Pose[], t: number) => when(p, t).hand.clone().sub(when(p, t).shoulder);
    for (const t of [-0.3, -0.2, -0.15, -0.1]) expect(arm(tip, t).distanceTo(arm(spike, t)), `a tip at ${t}`).toBeLessThan(0.05);
    // (a roll shot is asked for by the first tap, and the arm is on its way up a little sooner)
    for (const t of [-0.3, -0.2, -0.15]) expect(arm(roll, t).distanceTo(arm(spike, t)), `a roll at ${t}`).toBeLessThan(0.1);
    expect(arm(tip, 0.1).distanceTo(arm(spike, 0.1))).toBeGreaterThan(0.3);
  });

  it("the hand is on the ball: a tip's pads and a roll's palm, from behind and under it", () => {
    for (const p of [tip, roll]) {
      const c = when(p, 0);
      const wrist = c.hand.clone().sub(c.ball);
      expect(wrist.length()).toBeLessThan(BALL.radius + 0.24);
      expect(wrist.z).toBeGreaterThan(0);
      expect(wrist.y).toBeLessThan(-0.03);
    }
  });

  it('a ball on the other side is on that hand, the hitting arm down out of the way: nobody reaches across themselves', () => {
    const c = when(left, 0);
    expect(c.other.distanceTo(c.ball)).toBeLessThan(BALL.radius + 0.24);
    expect(c.other.y).toBeGreaterThan(c.hand.y + 0.3);
    expect(c.hand.distanceTo(c.ball)).toBeGreaterThan(0.5);
  });

  it('the arm stays up after it, where a spike has its hand at the hip', () => {
    expect(up(when(spike, 0.13))).toBeLessThan(0);
    for (const p of [tip, roll]) expect(up(when(p, 0.12))).toBeGreaterThan(0.35);
  });

  it("the wrist is not over the ball as it goes: a tip's stops there, a roll's goes over the top after it", () => {
    for (const p of [tip, roll]) {
      expect(when(p, 0).wrist, 'not over the ball yet').toBeLessThan(15);
      expect(when(p, 0).wrist, 'as far as a wrist goes').toBeGreaterThan(-75);
    }
    expect(when(roll, 0.15).wrist).toBeGreaterThan(40);
    expect(Math.max(...tip.filter((q) => q.t > 0 && q.t < 0.3).map((q) => q.wrist))).toBeLessThan(25);
  });

  it('is one movement, whatever the hitter was in the middle of: no arm jumps, in any style, right or left', () => {
    for (const shot of ['tip', 'other', 'roll', 'joust'] as const)
      for (const [style, hand] of [...HIT_STYLES.OH.map((x) => [x.id, 1] as const), ['bow', -1] as const]) {
        const p = drawn(shot, style, hand);
        for (let i = 1; i < p.length; i++)
          for (const b of ['hand', 'elbow', 'other'] as const) {
            const d = p[i][b]
              .clone()
              .sub(p[i].feet)
              .distanceTo(p[i - 1][b].clone().sub(p[i - 1].feet));
            // (0.33 m in a tick is 40 m/s: the quickest a spike's hand is drawn at is 32)
            expect(d, `${shot} ${style} ${hand} ${b} at ${p[i].t.toFixed(3)}`).toBeLessThan(0.33);
          }
      }
  }, 60000);
});

describe('a joust, drawn', () => {
  const p = drawn('joust');

  it('both hands lie on the ball for as long as it is held', () => {
    for (const x of p.filter((q) => q.t > 0.05 && q.t < 0.22))
      for (const h of [x.hand, x.other]) expect(h.distanceTo(x.ball), `at ${x.t.toFixed(2)}`).toBeLessThan(BALL.radius + 0.22);
  });

  it('they push up from behind it, then turn over the top towards their floor', () => {
    // (all of it inside the hold: after it the ball drops away from any hand)
    for (const h of ['hand', 'other'] as const) {
      const from = (t: number) => when(p, t)[h].clone().sub(when(p, t).ball);
      expect(from(0.22).y, h).toBeGreaterThan(from(0.03).y + 0.05);
    }
  });
});
