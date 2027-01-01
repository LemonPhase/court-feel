import { describe, expect, it } from 'vitest';
import { CONTACT, SIM } from '../src/config';
import { idleIntent } from '../src/game/intent';
import { scene } from './scene';

// A tip with the hand a player does not hit with: for a ball on that side of the body, where the
// hitting hand would have to reach across (USA Volleyball, "Teach off-hand hitting").

const JUMP = 0.2;
const MEET = 0.62;
// (the set comes nearly straight down: one still flying along the net is met on its way past the hitting hand)

/** you tip a set that comes down `across` m to your hitting side of the middle of the body */
function tip(across: number, hand: 1 | -1 = 1, o: { taps?: 1 | 2; hold?: number; roll?: number; late?: number } = {}) {
  const { taps = 1, hold = 0.034, roll = 0.5, late = 0 } = o;
  const s = scene({ dice: { roll }, hooks: { aimTargetFor: (_, out) => out.set(0.5, 0, -2.4) } });
  const me = s.athlete('OH', 1, { x: 0, z: 1.05, yaw: 0 }, { user: true });
  me.hand = hand;
  const seat = s.sim.seats[0];
  const at = JUMP + MEET;
  s.send(
    { from: { x: (across + 0.25) * hand, y: 2.4, z: 0.9 }, to: { x: across * hand, y: 3, z: 0.85 }, time: at },
    { athlete: null, kind: 'set', side: 1 },
  );
  const F = 1 / SIM.hz;
  let other: boolean | undefined;
  let shot: string | undefined;
  let err = 0;
  for (let f = 0; f < 200; f++) {
    const now = s.sim.simTime;
    const near = (t: number) => Math.abs(now - t) < F / 2 + 1e-9;
    const p = idleIntent();
    if (near(JUMP)) p.pressed.push('jump');
    if (near(JUMP + 0.3)) p.released.push('jump');
    const press = at - 0.12 - hold + late;
    for (let i = 0; i < taps; i++) {
      if (near(press - i * 0.08)) p.pressed.push('attack');
      if (near(press - i * 0.08 + hold)) p.released.push('attack');
    }
    if (now > press && now < press + hold) p.held.push('attack');
    seat.hear(F, p);
    s.step();
    if (me.action?.kind === 'swing') [other, shot, err] = [!!me.action.other, me.action.shot, me.action.err];
  }
  return { other, shot, err, ev: s.touches.find((t) => t.ev.athlete === me)?.ev, target: s.outcomes[0]?.o };
}

describe('a tip with the other hand', () => {
  it('the hitting hand has every ball from its own side to the middle of the body and a little past it', () => {
    for (const x of [0.4, 0.2, 0, -CONTACT.soft.other.from + 0.03]) {
      const r = tip(x);
      expect(r.ev?.kind, `at ${x}`).toBe('tip');
      expect(r.other, `at ${x}`).toBe(false);
    }
  });

  it('a ball over the other shoulder is tipped with that hand, for a right-hander and a left-hander', () => {
    for (const hand of [1, -1] as const)
      for (const x of [-0.2, -0.3, -0.42]) {
        const r = tip(x, hand);
        expect(r.other, `at ${x}, hand ${hand}`).toBe(true);
        expect(r.ev?.kind).toBe('tip');
        expect(r.ev?.grade).not.toBe('Miss');
      }
  });

  it('it is less sure of itself: a perfect one lands off its spot, the hitting hand lands it there', () => {
    const off = (x: number) => Math.abs(tip(x, 1, { roll: 0.99 }).ev!.target.x - 0.5);
    expect(tip(-0.2).ev?.grade).toBe('Perfect');
    expect(off(0.1)).toBeLessThan(0.02);
    expect(off(-0.2)).toBeGreaterThan(CONTACT.soft.other.spread * 0.8);
  });

  it('only a tip: a full swing is the hitting hand, and so is there no roll shot in the other one', () => {
    expect(tip(-0.2, 1, { hold: 0.3 }).other).toBe(false);
    const twice = tip(-0.25, 1, { taps: 2 });
    expect(twice.other).toBe(true);
    expect(twice.shot).toBe('tip');
    expect(tip(0.15, 1, { taps: 2 }).shot).toBe('roll');
  });

  it('tapping on does not make its timing better: each tap is not another try', () => {
    // two taps 0.08 s apart, the second one on time: the hand that is there to tip with went up at the first
    const twice = tip(-0.25, 1, { taps: 2 });
    const once = tip(-0.25, 1, { late: -0.08 });
    expect(twice.other && once.other).toBe(true);
    expect(twice.err).toBeCloseTo(once.err, 3);
    expect(Math.abs(twice.err)).toBeGreaterThan(Math.abs(tip(-0.25).err) + 0.03);
  });

  it('it reaches a ball just outside its own shoulder and no further', () => {
    expect(tip(-0.42).ev?.grade).not.toBe('Miss');
    expect(tip(-0.55).ev?.grade ?? 'Miss').toBe('Miss');
  });

  it('late is late with either hand', () => {
    for (const late of [0.1, 0.13, 0.16]) {
      const [off, own] = [tip(-0.2, 1, { late }), tip(0.17, 1, { late })];
      expect(off.other).toBe(true);
      expect(off.err, `${late} s`).toBeCloseTo(own.err, 2);
    }
    expect(tip(-0.2, 1, { late: 0.16 }).ev?.grade).not.toBe('Perfect');
  });
});
