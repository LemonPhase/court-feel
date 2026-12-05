import { describe, expect, it } from 'vitest';
import { BALL, CONTACT, SIM } from '../src/config';
import { LANES, SETTER_SPOT } from '../src/game/plays';
import { netHand, oneHandBall, oneHandKind } from '../src/game/oneHand';
import type { Athlete } from '../src/game/athlete';
import { scene } from './scene';

describe('which ball is set with one hand', () => {
  it('a ball over the net that two hands cannot take, but not wholly past it, is a one-hand ball', () => {
    for (const side of [1, -1] as const) {
      expect(oneHandBall({ z: -0.06 * side }, side)).toBe(true);
      expect(oneHandBall({ z: -(CONTACT.oneHand.over - 0.01) * side }, side)).toBe(false);
      expect(oneHandBall({ z: 0.1 * side }, side)).toBe(false);
      // (wholly past the net it is theirs: rule 11.4.1)
      expect(oneHandBall({ z: -(BALL.radius + 0.01) * side }, side)).toBe(false);
    }
  });

  it('the net hand: facing the left pin it is the right hand, facing the right pin the left, on both sides of the net', () => {
    expect(netHand(Math.PI / 2, 1)).toBe('R');
    expect(netHand(-Math.PI / 2, 1)).toBe('L');
    expect(netHand(-Math.PI / 2, -1)).toBe('R');
    expect(netHand(Math.PI / 2, -1)).toBe('L');
  });

  it('a set to a middle in front is a push, to one behind a flick back', () => {
    // (our setter faces the left pin, -x)
    expect(oneHandKind({ x: 1, z: 0 }, { x: 0.2, z: 0.7 }, Math.PI / 2)).toBe('front');
    expect(oneHandKind({ x: 1, z: 0 }, { x: 2.2, z: 0.7 }, Math.PI / 2)).toBe('back');
  });
});

const DT = 1 / SIM.hz;

/** our team in offence, the libero's pass coming down near the tape at (x, z) (z < 0: over it) */
function tapePass(z: number, o: { mbDown?: boolean; mbFront?: number; noJump?: boolean; mbOff?: boolean } = {}) {
  const s = scene({ seed: 3 });
  const team = s.team(1, {});
  s.place(team, 'offense');
  const S = team.players.get('S')!;
  const L = team.players.get('L')!;
  const MB = team.players.get('MB')!;
  if (o.mbFront !== undefined) team.brains.get(MB)!.hitter!.inFront = o.mbFront;
  if (o.noJump) team.brains.get(S)!.setter.jumps = false;
  s.send(
    { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: SETTER_SPOT.x - 0.14, y: 2.07, z }, apex: 4.4 },
    { athlete: L, kind: 'pass', side: 1 },
  );
  // (when the setter's action first carried the one-hand set, before the ball reached it)
  let early = -1;
  let t = 0;
  s.run(3, () => {
    if (o.mbDown) MB.state = 'dive';
    // (a middle who never went for the quick: held on the floor back at the 3 m line)
    if (o.mbOff) {
      MB.pos.set(SETTER_SPOT.x - 3, 0, 3);
      MB.vel.set(0, 0, 0);
      MB.state = 'ground';
    }
    t += 1;
    if (early < 0 && S.action?.kind === 'set' && !S.action.resolved && S.action.oneHand) early = t;
    return s.sim.ball.lastTouch?.kind === 'set';
  });
  const by = s.sim.ball.lastTouch?.athlete as Athlete | undefined;
  const act = by?.action;
  return { s, team, S, MB, by, act, setFor: team.setFor, early: early < 0 ? -1 : (t - early) * DT };
}

describe("the AI setter's one-hand set (Mini Rally)", () => {
  it('a ball over the net that two hands cannot take is set with one hand; one on our side with two', () => {
    let one = 0;
    let two = 0;
    for (let z = -0.5; z <= 0.3; z += 0.05) {
      const r = tapePass(z);
      if (r.by !== r.S || !r.act) continue;
      const over = oneHandBall(r.act.contactPoint, 1);
      expect(r.act.oneHand !== undefined, `pass to ${z.toFixed(2)}: met at ${r.act.contactPoint.z.toFixed(3)}`).toBe(over);
      if (over) one++;
      else two++;
    }
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(0);
  });

  /** the first pass in the sweep the setter takes with one hand */
  const firstOneHand = (o: Parameters<typeof tapePass>[1] = {}) => {
    for (let z = -0.5; z <= 0.3; z += 0.05) {
      const r = tapePass(z, o);
      if (r.act?.oneHand) return r;
    }
    throw new Error('no one-hand set');
  };

  it('a one-hand set goes to the middle, whatever the middle runs: a 1 in front with a push, a back 1 with a flick back', () => {
    const front = firstOneHand();
    expect(front.setFor).toBe(front.MB);
    expect(front.act!.oneHand).toBe('front');
    const back = firstOneHand({ mbFront: -1.2 });
    expect(back.setFor).toBe(back.MB);
    expect(back.act!.oneHand).toBe('back');
  });

  it('the setter sees a one-hand ball coming: the net arm goes up for it alone a third of a second before the touch', () => {
    const r = firstOneHand();
    expect(r.early).toBeGreaterThan(0.3);
  });

  it('a one-hand set never goes up as a high ball', () => {
    for (const o of [{}, { mbFront: -1.2 }, { mbDown: true }]) {
      const r = firstOneHand(o);
      const v = r.s.sim.ball.vel;
      const rise = (v.y * v.y) / (2 * 9.81);
      expect(rise).toBeLessThan(LANES.OH.apexAbove);
    }
  });

  it('a pin from one hand only when the middle cannot be set (down after a dive)', () => {
    const r = firstOneHand({ mbDown: true });
    expect(r.setFor).not.toBe(r.MB);
    expect([r.team.players.get('OH1'), r.team.players.get('OPP')]).toContain(r.setFor);
  });

  it('a one-hand set is an in-system ball: the middle reads it as one, whatever the last ball was', () => {
    const s = scene({ seed: 3 });
    const team = s.team(1, {});
    s.place(team, 'offense');
    // (the last ball was a high one, out of system)
    team.setInSystem = false;
    const L = team.players.get('L')!;
    s.send(
      { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: SETTER_SPOT.x - 0.14, y: 2.07, z: -0.4 }, apex: 4.4 },
      { athlete: L, kind: 'pass', side: 1 },
    );
    s.run(3, () => s.sim.ball.lastTouch?.kind === 'set');
    expect(team.players.get('S')!.action?.oneHand).toBeDefined();
    expect(team.setInSystem).toBe(true);
  });

  it('a middle who is not up for the quick is not set from one hand: the ball goes to the nearer pin', () => {
    const r = firstOneHand({ mbOff: true });
    expect(r.setFor).not.toBe(r.MB);
    expect([r.team.players.get('OH1'), r.team.players.get('OPP')]).toContain(r.setFor);
  });

  it('a setter who does not jump-set (a backup, a drill feeder) never sets with one hand', () => {
    for (let z = -0.5; z <= 0.3; z += 0.05) expect(tapePass(z, { noJump: true }).act?.oneHand).toBeUndefined();
  });
});
