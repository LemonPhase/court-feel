import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHARACTER, SIM } from '../src/config';
import { AthleteView } from '../src/character/athleteView';
import { makeKit } from '../src/character/kits';
import type { TouchKind } from '../src/game/ballEntity';
import { idleIntent, type UserAction } from '../src/game/intent';
import { scene, type Flight } from './scene';

// Both buttons in the air, wherever the ball is: the hands go up in front of the body, and to the ball only when it is one they get
// to. (MatusGib, 2026-12-27: "the hands going at an unnatural angle, eg when serving it is 180 deg back". They went to the ball,
// and our own serve was behind the blocker.)

const F = 1 / SIM.hz;
const FIRST = 0.5;
/** an arm goes round its shoulder at `CHARACTER.limbs.hand` at the most, and the trunk turning with it adds a little (m/s): one that jumps does 50 */
const MOST = CHARACTER.limbs.hand * 1.25;

/** up at the net with both buttons, a ball from a team-mate (or from them) on its way */
function up(first: UserAction, ball: Flight, kind: TouchKind, side: 1 | -1 = 1, yaw = 0) {
  const s = scene({ dice: { roll: 0.5 }, hooks: { aimTargetFor: (a, o) => o.set(a.pos.x, 0, -4) } });
  const me = s.athlete('MB', 1, { x: 0, z: 0.5, yaw }, { user: true });
  const other = s.athlete('S', side, { x: 4, z: side * 8.5 });
  const v = new AthleteView(me, makeKit(0, false, 2));
  const bone = (n: 'handL' | 'handR' | 'upperArmL' | 'upperArmR' | 'lowerArmL' | 'lowerArmR') =>
    v.rig.bones[n].getWorldPosition(new THREE.Vector3());
  const second: UserAction = first === 'block' ? 'attack' : 'block';
  /** how far ahead of its shoulder a hand is at the least (m), and how fast one goes from its shoulder at the most (m/s) */
  let ahead = 9;
  let quick = 0;
  /** how far a wrist bends at the most (rad), and how fast a hand turns at the most (rad/s), once the hands went for a tip and until they hang again */
  let bend = 0;
  let turns = 0;
  const faced = [new THREE.Quaternion(), new THREE.Quaternion()];
  let did = '';
  let was: THREE.Vector3[] | null = null;
  for (let f = 0; f < 170; f++) {
    const now = s.sim.simTime;
    const near = (t: number) => Math.abs(now - t) < F / 2;
    const p = { ...idleIntent(), yaw };
    if (near(0.2)) {
      p.pressed.push('jump');
      s.send(ball, { athlete: other, kind, side });
    }
    if (near(FIRST)) {
      p.released.push('jump');
      p.pressed.push(first);
    }
    if (near(FIRST + 0.1)) p.pressed.push(second);
    if (now > FIRST) p.held.push(first);
    if (now > FIRST + 0.1) p.held.push(second);
    s.sim.seats[0].hear(F, p);
    s.step();
    s.sim.ball.interpolate(1, false);
    me.interpolate(1);
    me.ballPos = s.sim.ball.active ? s.sim.ball.rpos : null;
    me.lookAt.copy(s.sim.ball.rpos);
    v.update(F, s.sim.simTime);
    v.root.updateMatrixWorld(true);
    for (const [i, n] of (['handL', 'handR'] as const).entries()) {
      const q = v.rig.bones[n].getWorldQuaternion(new THREE.Quaternion());
      if (did === 'slam') {
        const arm = bone(n).sub(bone(i ? 'lowerArmR' : 'lowerArmL'));
        bend = Math.max(bend, new THREE.Vector3(0, -1, 0).applyQuaternion(q).angleTo(arm));
        turns = Math.max(turns, q.angleTo(faced[i]) / F);
      }
      faced[i].copy(q);
    }
    if (me.state !== 'air' || now < FIRST + 0.1) continue;
    if (me.action?.joust) did = 'joust';
    if (me.action?.slam) did = 'slam';
    const hands = [bone('handL'), bone('handR')];
    const on = hands.map((h, i) => h.clone().sub(bone(i ? 'upperArmR' : 'upperArmL')));
    // (the arm drawn back before them, and the ball played, are other movements)
    if (was && me.action?.joust && !me.action.resolved) for (const i of [0, 1]) quick = Math.max(quick, on[i].distanceTo(was[i]) / F);
    was = on;
    // (the arms are up there `CHARACTER.joust.up` s after the buttons)
    if (now < FIRST + 0.1 + 2 * CHARACTER.joust.up) continue;
    for (const [i, n] of (['upperArmL', 'upperArmR'] as const).entries()) {
      // (an arm already drawn goes up alone)
      if (me.action?.joust === 'one' && i === 0) continue;
      const d = hands[i].clone().sub(bone(n));
      ahead = Math.min(ahead, -Math.sin(me.yaw) * d.x - Math.cos(me.yaw) * d.z);
    }
  }
  return { ahead, quick, bend, turns, did, ev: s.touches.find((t) => t.ev.athlete === me)?.ev };
}

const SERVE: Flight = { from: { x: 1, y: 2.8, z: 9 }, to: { x: 1, y: 0, z: -7 }, time: 1.3 };
const AWAY: [string, Flight, TouchKind][] = [
  ['our pass, still behind you', { from: { x: -2, y: 0.8, z: 6 }, to: { x: 1, y: 0, z: 2 }, apex: 5 }, 'pass'],
  ['our set to the far pin', { from: { x: 1, y: 2.5, z: 1 }, to: { x: -4, y: 1, z: 1 }, apex: 5 }, 'set'],
  ['our set to the back row', { from: { x: 1, y: 2.5, z: 1 }, to: { x: 1, y: 0, z: 3 }, apex: 4.5 }, 'set'],
];

describe('both buttons in the air, and no ball there', () => {
  it('the hands go up in front of the body, not after a ball behind it or on the other side of the court', () => {
    for (const first of ['block', 'attack'] as const)
      for (const [name, ball, kind] of AWAY) {
        const r = up(first, ball, kind);
        expect(r.did, name).toBe('joust');
        expect(r.ahead, `${name}, ${first} first`).toBeGreaterThan(-0.05);
      }
  });

  it('our own serve on its way over is nothing to push: a block goes for the tip, and comes down in front', () => {
    const r = up('block', SERVE, 'serve');
    expect(r.did).toBe('slam');
    expect(r.ahead).toBeGreaterThan(-0.05);
    expect(r.ev).toBeUndefined();
    // (the arm already drawn: it stays an arm drawn, no hands go up)
    expect(up('attack', SERVE, 'serve').did).toBe('');
  });

  it('the palms do not fold back on the wrists as those hands come down, nor flip over on landing, however the body is turned', () => {
    // (MatusGib, 2027-01-01: on our own serve "your palms go back at a weird angle". A wrist bent back 143 degrees, and a palm went over by 130 in a frame)
    for (const yaw of [-0.7, -0.3, 0, 0.3, 0.7]) {
      const r = up('block', SERVE, 'serve', 1, yaw);
      expect(r.did, `turned ${yaw}`).toBe('slam');
      expect(r.bend, `turned ${yaw}`).toBeLessThan(THREE.MathUtils.degToRad(75));
      expect(r.turns, `turned ${yaw}`).toBeLessThan(2.5 * CHARACTER.limbs.turn);
    }
  });

  it('nobody turns their hands round behind them for a ball there: facing along the net the other way it goes by', () => {
    const net: Flight = { from: { x: 1.2, y: 2.4, z: 0.3 }, to: { x: 0.35, y: 2.8, z: 0.1 }, time: 0.55 };
    expect(up('attack', net, 'set').ev?.note).toBe('Pushed over');
    const r = up('attack', net, 'set', 1, Math.PI / 2);
    expect(r.ev?.note).not.toBe('Pushed over');
    expect(r.ahead).toBeGreaterThan(-0.05);
  });

  it('no hand jumps, whether the ball gets there or not, or only looks as if it will', () => {
    for (const first of ['block', 'attack'] as const) {
      for (const [name, ball, kind] of AWAY) expect(up(first, ball, kind).quick, `${name}, ${first} first`).toBeLessThan(MOST);
      for (const x of [0.1, 0.4, 0.6, 0.7])
        for (const time of [0.5, 0.6, 0.7]) {
          const r = up(first, { from: { x: 2, y: 2.4, z: 0.4 }, to: { x, y: 2.8, z: 0.1 }, time }, 'set');
          expect(r.quick, `a set to ${x} m in ${time} s, ${first} first`).toBeLessThan(MOST);
        }
    }
  });
});
