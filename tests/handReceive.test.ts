import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ASSIST, CONTACT, SIM, TIMING } from '../src/config';
import type { TouchKind } from '../src/game/ballEntity';
import { idleIntent, type UserAction } from '../src/game/intent';
import { scene } from './scene';

// The first ball taken with the hands (an overhand receive, FIVB 9.2.3.2), `CONTACT.handsPass`. The
// pass button picks the platform or the hands by where the ball is; the right button is the hands only.
// (The right button's rule and the first of these tests are LemonPhase's, #235.)

const FRAME = 1 / 60;
const STEPS = Math.round(FRAME * SIM.hz);
/** what the ball is played with when it is timed as a platform is */
const ON_TIME = Math.round(TIMING.passLead / FRAME);

interface Receive {
  at?: { x: number; z: number };
  /** the ball's flight time from their side to the passer (s): shorter is harder */
  time?: number;
  /** where the ball arrives: this far (m) under the middle of the hands, or `ahead` m in front of it */
  below?: number;
  ahead?: number;
  assist?: number;
  /** the presses: which button, and how many frames before the ball arrives */
  press?: [UserAction, number][];
  kind?: TouchKind;
  side?: 1 | -1;
  /** the simulation's own dice, rolled from here (without: every one comes up the middle) */
  seed?: number;
}

/** a passer facing the net, a ball sent to them from the far court, and the buttons they press */
function receive(o: Receive = {}) {
  const { at = { x: 0, z: 6 }, time = 1.1, below = 0, ahead = 0, kind = 'serve', side = -1, press = [['pass', ON_TIME]] } = o;
  const s = scene({ ...(o.seed ? { seed: o.seed } : { dice: { roll: 0.5 } }), hooks: { aimAssist: () => o.assist ?? 0 } });
  const me = s.athlete('L', 1, { x: at.x, z: at.z, yaw: 0 }, { user: true });
  const seat = s.sim.seats[0];
  const P = s.sim.contact.handsPoint(me, new THREE.Vector3());
  s.send({ from: { x: P.x, y: 2.8, z: -6 }, to: { x: P.x, y: P.y - below, z: P.z - ahead }, time }, { athlete: null, kind, side });
  const arrive = Math.round(time / FRAME);
  const did: string[] = [];
  for (let f = 0; f < arrive + 60; f++) {
    const hands = idleIntent();
    for (const [button, before] of press) {
      if (f === arrive - before) hands.pressed.push(button);
      if (f === arrive - before + 2) hands.released.push(button);
    }
    seat.hear(FRAME, hands);
    if (hands.pressed.length && me.action) did.push(me.action.kind);
    for (let i = 0; i < STEPS; i++) s.step();
  }
  const all = s.touches.map((t) => t.ev).filter((e) => e.athlete === me);
  return { me, s, touch: all[0], did };
}
const right = (before = ON_TIME): [UserAction, number][] => [['block', before]];

describe('the pass button picks the hands or the platform by where the ball is', () => {
  it('a float at the forehead is taken with the hands: Perfect on time', () => {
    const r = receive();
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).toBe('Perfect');
    expect(r.touch?.note).toBe('Overhand');
  });

  it('the same serve at the waist is played on the platform', () => {
    expect(receive({ below: 1.15 }).touch?.form).toBe('platform');
  });

  it('every height a serve comes in at, knee to over the head, is played: no gap between the two', () => {
    for (let below = -0.3; below <= 1.5; below += 0.1) {
      const r = receive({ below, assist: ASSIST.aim });
      expect(r.touch, `${below.toFixed(1)} m under the hands`).toBeDefined();
      const up = (r.touch!.point.y - r.me.pos.y) / r.me.height;
      if (r.touch!.form === 'hands') expect(up).toBeGreaterThanOrEqual(CONTACT.handsPass.chin);
      if (r.touch!.form === 'platform') expect(up).toBeLessThanOrEqual(CONTACT.platformTop);
    }
  });

  it('a high free ball coming down at their feet is played on the platform, not left for its bounce', () => {
    // 5 m up and more, down nearer them than where the platform waits: they press as for any pass
    for (const [ahead, time] of [
      [-0.3, 1.5],
      [-0.6, 1.7],
      [-0.45, 1.7],
      [-0.45, 2.1],
    ]) {
      const s = scene({ dice: { roll: 0.5 }, hooks: { aimAssist: () => ASSIST.aim } });
      const me = s.athlete('L', 1, { x: 0, z: 6, yaw: 0 }, { user: true });
      const at = { x: 0.6, y: 0.6, z: 6 - 0.45 - ahead };
      s.send({ from: { x: 0, y: 2.6, z: -4 }, to: at, time }, { athlete: null, kind: 'free', side: -1 });
      const arrive = Math.round(time / FRAME);
      for (let f = 0; f < arrive + 40 && !s.touches.length && !s.sim.ball.dead; f++) {
        const hands = idleIntent();
        if (f === arrive - ON_TIME) hands.pressed.push('pass');
        if (f === arrive - ON_TIME) hands.held.push('pass');
        s.sim.seats[0].hear(FRAME, hands);
        for (let i = 0; i < STEPS; i++) s.step();
      }
      expect(s.touches[0]?.ev.athlete, `${ahead} m in front, ${time} s up`).toBe(me);
      expect(s.touches[0]?.ev.form, `${ahead} m in front, ${time} s up`).not.toBe('hands');
    }
  });

  it('a jump serve at the face is not one for the fingers: a reflex dig, never Perfect', () => {
    const r = receive({ time: 0.5, below: 0.3 });
    expect(r.touch?.incoming).toBeGreaterThan(CONTACT.handsPass.gone);
    expect(r.touch?.form).toBe('high');
    expect(r.touch?.grade).not.toBe('Perfect');
  });

  it('a hard float, harder than the fingers hold: still the hands, never Perfect', () => {
    const r = receive({ time: 0.72 });
    expect(r.touch?.incoming).toBeGreaterThan(CONTACT.handsMaxSpeed);
    expect(r.touch?.incoming).toBeLessThan(CONTACT.handsPass.gone);
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).not.toBe('Perfect');
  });

  it('a reflex off the open hands is sent nowhere: on average it goes three quarters of the way it was meant to', () => {
    const { open } = CONTACT.highDig;
    const seeds = Array.from({ length: 40 }, (_, seed) => seed + 1);
    const way = (pops: [number, number]) => {
      CONTACT.highDig.open = pops;
      const digs = seeds.map((seed) => receive({ time: 0.5, below: 0.3, seed }).touch!);
      CONTACT.highDig.open = open;
      for (const e of digs) expect(e.form).toBe('high');
      return digs.reduce((sum, e) => sum + e.point.z - e.target.z, 0) / digs.length;
    };
    const share = way(open) / way([0, 0]);
    expect(share).toBeGreaterThan(0.6);
    expect(share).toBeLessThan(0.9);
  });

  it("our own second ball is bumped: the hands on it are a set, the right button's", () => {
    expect(receive({ kind: 'pass', side: 1 }).touch?.form).not.toBe('hands');
  });
});

describe('the right button is the hands only', () => {
  it('a float at the forehead is taken with them, Perfect on time', () => {
    const r = receive({ press: right() });
    expect(r.did).toEqual(['pass']);
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).toBe('Perfect');
  });

  it('nothing under the chin is played with them, aim assist or not: the ball goes by', () => {
    for (const assist of [0, ASSIST.aim])
      for (const below of [0.75, 0.9, 1.15]) {
        const r = receive({ press: right(), below, assist });
        expect(r.did).toEqual(['pass']);
        // (one that drops there may still be reached out in front, on its way down past the chin)
        if (r.touch && below < 0.9) expect((r.touch.point.y - r.me.pos.y) / r.me.height).toBeGreaterThanOrEqual(CONTACT.handsPass.chin);
        else expect(r.touch, `${below} m under the hands`).toBeUndefined();
      }
  });

  it('too hard for the fingers, it is the reflex dig off the open hands', () => {
    const r = receive({ press: right(), time: 0.5, below: 0.3 });
    expect(r.touch?.form).toBe('high');
  });

  it('early or late, it is the hands that were', () => {
    expect(receive({ press: right(Math.round(0.7 / FRAME)) }).touch?.note).toBe('Hands early');
    expect(receive({ press: right(1) }).touch?.note).toBe('Hands late');
  });

  it('at the net it still blocks: a blocker stands half a metre off it', () => {
    for (const kind of ['spike', 'serve'] as const)
      expect(receive({ kind, at: { x: 0, z: 0.5 }, press: right() }).did, kind).toEqual(['block']);
  });

  it('a ball from our own side is a set, as ever', () => {
    expect(receive({ kind: 'pass', side: 1, press: right() }).did).toEqual(['set']);
  });

  it('the last button pressed says what it is, and the first one when: no second go at the timing', () => {
    const e = ON_TIME + 6;
    const hands = receive({
      below: 1.15,
      press: [
        ['pass', e],
        ['block', 8],
      ],
    });
    expect(hands.touch).toBeUndefined();
    const both = receive({
      below: 1.15,
      press: [
        ['block', e],
        ['pass', 8],
      ],
    });
    expect(both.touch?.form).toBe('platform');
    expect(both.touch?.grade).toBe(receive({ below: 1.15, press: [['pass', e]] }).touch?.grade);
    expect(both.me.state).not.toBe('dive');
  });
});
