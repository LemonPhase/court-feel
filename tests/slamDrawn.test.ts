import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CHARACTER, COURT, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import { idleIntent } from '../src/game/intent';
import { scene } from './scene';

// A tip hit down by the block, as it is drawn (CHARACTER.slam): the hands over the ball, down with it,
// and the block gone.

const F = 1 / SIM.hz;
const JUMP = 0.2;
/** when their hitter tips it (s) */
const HIT = 0.82;

/** you block at the net and go for a tip `x` m from your hands, `press` s after it left theirs */
function drawn(x = 0, press = 0.06, drift = 0) {
  const s = scene({ dice: { roll: 0.5 }, hooks: { aimTargetFor: (a, o) => o.set(a.pos.x, 0, -4) } });
  const me = s.athlete('MB', 1, { x: 0, z: 0.45, yaw: 0 }, { user: true });
  const hitter = s.athlete('OH', -1, { x, z: -1.3, yaw: Math.PI });
  s.send({ from: { x: x + 2, y: 2.4, z: -1 }, to: { x, y: 3, z: -0.8 }, time: 1.4 }, { athlete: null, kind: 'set', side: -1 });
  const v = new AthleteView(me, makeKit(0, false, 2));
  const bone = (n: 'handL' | 'handR' | 'upperArmL') => v.rig.bones[n].getWorldPosition(new THREE.Vector3());
  const out: {
    t: number;
    hands: THREE.Vector3[];
    shoulder: number;
    ball: THREE.Vector3;
    held: boolean;
    feet: THREE.Vector3;
    air: boolean;
  }[] = [];
  let at = HIT + press + 0.1;
  for (let f = 0; f < 220; f++) {
    const now = s.sim.simTime;
    const near = (t: number) => Math.abs(now - t) < F / 2;
    const p = idleIntent();
    if (near(JUMP)) p.pressed.push('jump');
    if (near(JUMP + 0.3)) p.released.push('jump');
    if (near(JUMP + 0.1)) p.pressed.push('block');
    if (now > JUMP + 0.1) p.held.push('block');
    if (near(HIT + press)) p.pressed.push('attack');
    if (near(HIT + press + 0.02)) p.released.push('attack');
    if (near(HIT)) s.send({ from: { x, y: 3, z: -0.75 }, to: { x, y: 0.1, z: 2 }, time: 0.9 }, { athlete: hitter, kind: 'tip', side: -1 });
    s.sim.seats[0].hear(F, p);
    s.step();
    if (me.state === 'air') me.vel.x = drift;
    const { ball } = s.sim;
    ball.interpolate(1, false);
    me.interpolate(1);
    me.ballPos = ball.active ? ball.rpos : null;
    me.lookAt.copy(ball.rpos);
    v.update(F, s.sim.simTime);
    v.root.updateMatrixWorld(true);
    const act = me.action;
    const held = act?.heldT !== undefined && !act.resolved;
    if (held) at = act.heldT!;
    out.push({
      t: now,
      hands: [bone('handL'), bone('handR')],
      shoulder: bone('upperArmL').y,
      ball: ball.rpos.clone(),
      held,
      feet: me.rpos.clone(),
      air: me.state === 'air',
    });
  }
  return { out: out.map((o) => ({ ...o, t: o.t - at })), me };
}

describe('a tip hit down, drawn', () => {
  it('both hands are on the ball while they have it, and come down after it over the net', () => {
    const { out } = drawn();
    const held = out.filter((o) => o.held);
    expect(held.length).toBeGreaterThan(2);
    for (const o of held) for (const h of o.hands) expect(h.distanceTo(o.ball)).toBeLessThan(BALL.radius + 0.22);
    const after = out.find((o) => o.t > 0.13)!;
    for (const [i, h] of after.hands.entries()) {
      expect(h.y).toBeLessThan(held[0].hands[i].y - 0.15);
      expect(h.y).toBeGreaterThan(COURT.netHeightMen);
    }
  });

  it('a ball beside the hands is on the near one only', () => {
    const { out } = drawn(0.36);
    const o = out.filter((q) => q.held)[1];
    expect(o.hands[1].distanceTo(o.ball)).toBeLessThan(BALL.radius + 0.22);
    expect(o.hands[0].distanceTo(o.ball)).toBeGreaterThan(0.35);
  });

  it('that was the block, hit or missed: the hands are down at the shoulders before the feet are on the floor, and stay down', () => {
    for (const press of [0.06, -0.24]) {
      const { out } = drawn(0, press);
      const last = out.map((q) => q.air).lastIndexOf(true);
      for (const o of out.slice(last, last + 30))
        for (const h of o.hands) expect(h.y - o.shoulder, `pressed ${press}, at ${o.t.toFixed(3)}`).toBeLessThan(0.12);
    }
  });

  it('no arm jumps on the way, whichever hand it is', () => {
    // (the most a drawn hand does on its body, and 2 m/s for the body under it)
    const most = (CHARACTER.limbs.hand + 2) / SIM.hz;
    for (const [x, press, drift = 0] of [
      [0, 0.06],
      [0.36, 0.06],
      [-0.36, 0.06],
      [0, 0.12],
      [0, -0.24],
      // (pressed before the tip, so the ball is only known on the way, and drifting past it)
      [0, -0.06],
      [0.36, -0.1],
      [0.3, 0.06, 0.5],
    ]) {
      const { out } = drawn(x, press, drift);
      for (let i = 60; i < out.length; i++)
        for (const j of [0, 1]) {
          const d = out[i].hands[j]
            .clone()
            .sub(out[i].feet)
            .distanceTo(out[i - 1].hands[j].clone().sub(out[i - 1].feet));
          expect(d, `x ${x}, pressed ${press}, hand ${j} at ${out[i].t.toFixed(3)}`).toBeLessThan(most);
        }
    }
  });
});
