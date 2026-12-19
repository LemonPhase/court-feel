import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ASSIST, CONTACT, SIM, TIMING } from '../src/config';
import { idleIntent, type UserAction } from '../src/game/intent';
import type { TouchKind } from '../src/game/ballEntity';
import { scene } from './scene';

// The player's overhand receive: a ball from the other side that comes down at head height is
// taken with the hands (the right mouse button, the same one that sets and blocks), the way a
// passer takes a float overhand (legal on the team's first hit: FIVB 9.2.3.2). E stays the
// forearms. At the net the right button still blocks.

const FRAME = 1 / 60;
/** a waist-high ball: this far (m) under the hands it goes by under them, far out of their reach (`CONTACT.setRadius`) */
const LOW = 1.1;
const STEPS = Math.round(FRAME * SIM.hz);

interface Receive {
  /** where the passer stands, facing the net (home side, +z) */
  at?: { x: number; z: number };
  /** the ball's flight time from the far court to the passer (s): shorter is harder */
  time?: number;
  /** where the ball is aimed: the passer's hands, or their platform */
  aim?: 'hands' | 'platform';
  /** the ball aimed this far (m) under the hands: it comes down through head height in front of them, so the hands go up for it */
  below?: number;
  /** the player's aim assist (default none: a scene's player has every assist off) */
  assist?: number;
  /** frames before the ball arrives that the button goes down, each press its own (the default: the ideal pass lead) */
  before?: number[];
  /** the button pressed */
  button?: UserAction;
  /** the touch the ball comes from */
  kind?: TouchKind;
  side?: 1 | -1;
}

/** a passer facing the net and a ball sent from the far court to their hands, the button pressed on time */
function receive(o: Receive = {}) {
  const { at = { x: 0, z: 6 }, time = 1.1, aim = 'hands', button = 'block', kind = 'serve', side = -1 } = o;
  // (the dice held at a half: a touch is graded on its timing and form alone)
  const s = scene({ dice: { roll: 0.5 }, hooks: { aimAssist: () => o.assist ?? 0 } });
  const me = s.athlete('L', 1, { x: at.x, z: at.z, yaw: 0 }, { user: true });
  const seat = s.sim.seats[0];
  const P = aim === 'platform' ? s.sim.contact.platformPoint(me, new THREE.Vector3()) : s.sim.contact.handsPoint(me, new THREE.Vector3());
  P.y -= o.below ?? 0;
  s.send({ from: { x: P.x, y: 2.8, z: -6 }, to: { x: P.x, y: P.y, z: P.z }, time }, { athlete: null, kind, side });
  const arrive = Math.round(time / FRAME);
  const presses = (o.before ?? [Math.round(TIMING.passLead / FRAME)]).map((b) => arrive - b);
  const actions: string[] = [];
  for (let f = 0; f < arrive + 60; f++) {
    const hands = idleIntent();
    if (presses.includes(f)) hands.pressed.push(button);
    if (presses.some((p) => f === p + 2)) hands.released.push(button);
    seat.hear(FRAME, hands);
    if (presses.includes(f) && me.action) actions.push(me.action.kind);
    for (let i = 0; i < STEPS; i++) s.step();
  }
  return { me, s, touch: s.touches[0]?.ev, actions };
}

describe('the player takes a ball from the other side overhand (the right button)', () => {
  it('a slow serve coming down at head height, the hands up on time: an overhand pass, Perfect', () => {
    const r = receive();
    expect(r.touch?.athlete.isUser).toBe(true);
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.kind).toBe('pass');
    expect(r.touch?.grade).toBe('Perfect');
    expect(r.touch?.note).toBe('Overhand');
  });

  it('the same ball with E is played with the forearms: E never turns into the hands', () => {
    const r = receive({ aim: 'platform', button: 'pass' });
    expect(r.touch?.form).toBe('platform');
  });

  it('at the net the right button still blocks: the hands go up, no pass is played', () => {
    const r = receive({ at: { x: 0, z: CONTACT.handsReceive.netClear * 0.5 } });
    expect(r.actions).toEqual(['block']);
  });

  it('a ball that drops below the hands before it gets to you is not played overhand: no touch', () => {
    // (it comes down through head height in front of them, so the hands go up for it, and it goes by under them)
    const r = receive({ below: LOW });
    expect(r.actions).toEqual(['pass']);
    expect(r.touch).toBeUndefined();
  });

  it('a ball at the forehead is played overhand, Perfect on time', () => {
    const r = receive({ below: 0.2 });
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).toBe('Perfect');
  });

  it('a ball at the face is played off the centre of the hands: never Perfect, aim assist or not', () => {
    for (const assist of [0, ASSIST.aim]) {
      const r = receive({ below: 0.5, assist });
      expect(r.touch?.form).toBe('hands');
      expect(r.touch?.grade).toBe('Good');
      expect(r.touch?.note).toBe('Off the hands');
    }
  });

  it('a ball at the shoulders goes under the hands, aim assist or not: nothing is played under the chin', () => {
    for (const assist of [0, ASSIST.aim]) {
      const r = receive({ below: 0.6, assist });
      expect(r.actions).toEqual(['pass']);
      expect(r.touch).toBeUndefined();
    }
  });

  it('a hard ball taken overhand is never Perfect: the hands cannot hold it', () => {
    const r = receive({ time: 0.55 });
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).not.toBe('Perfect');
  });

  it('one press per ball: a second press for the same ball does not start the hands again', () => {
    // the first press far too early, the second on time: the early one is the touch
    const r = receive({ before: [Math.round(0.7 / FRAME), Math.round(TIMING.passLead / FRAME)] });
    expect(r.actions).toEqual(['pass', 'pass']);
    expect(r.touch?.form).toBe('hands');
    expect(r.touch?.grade).toBe('Early');
    // (the touch says what was early: the hands, not a platform)
    expect(r.touch?.note).toBe('Hands early');
  });
});

describe('what the right button would do (the label the touch BLOCK button shows)', () => {
  /** a passer and a ball on its way to their hands, flown until it is half a second out */
  function stage(o: { z?: number; kind?: TouchKind; side?: 1 | -1 } = {}) {
    const s = scene({ dice: { roll: 0.5 } });
    const me = s.athlete('L', 1, { x: 0, z: o.z ?? 6, yaw: 0 }, { user: true });
    const P = s.sim.contact.handsPoint(me, new THREE.Vector3());
    const T = 1.1;
    s.send(
      { from: { x: P.x, y: 2.8, z: -6 }, to: { x: P.x, y: P.y, z: P.z }, time: T },
      { athlete: null, kind: o.kind ?? 'serve', side: o.side ?? -1 },
    );
    s.run(T - 0.5);
    return { sim: s.sim, me };
  }

  it('a ball from the other side coming down onto your hands: the hands, not a set', () => {
    const { sim, me } = stage();
    expect(sim.contact.wantsHands(me)).toBe(true);
    expect(sim.contact.wantsSet(me)).toBe(false);
  });

  it('a ball from your own team: a set, not the hands', () => {
    const { sim, me } = stage({ kind: 'pass', side: 1 });
    expect(sim.contact.wantsHands(me)).toBe(false);
    expect(sim.contact.wantsSet(me)).toBe(true);
  });

  it('standing at the net: a block', () => {
    const { sim, me } = stage({ z: CONTACT.handsReceive.netClear * 0.5 });
    expect(sim.contact.wantsHands(me)).toBe(false);
    expect(sim.contact.wantsSet(me)).toBe(false);
  });
});
