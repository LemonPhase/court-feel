import { describe, expect, it } from 'vitest';
import { AI } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { Simulation } from '../src/game/simulation';
import { SLOT_ROLE, SLOTS, TeamAI, USER_SLOT, type Slot } from '../src/ai/team';
import type { V3 } from '../src/physics/ball';
import { solveApex } from '../src/physics/solve';
import { NO_HOOKS } from './simHooks';

/**
 * Our team on a real simulation, you the outside (or `you`). A ball off their block (`side` -1; 1:
 * off ours, touched by our middle) drops at `at`, `apex` m above where it left the hands (low: down
 * fast; high: time to get there).
 */
function offTheirBlock(at: V3, apex: number, side: 1 | -1 = -1, you: Slot = USER_SLOT.OH) {
  const sim = new Simulation(NO_HOOKS);
  sim.ballLive = true;
  const us = new TeamAI(1, sim);
  const them = new TeamAI(-1, sim);
  us.opponents = them;
  them.opponents = us;
  for (const slot of SLOTS) {
    const mine = slot === you;
    const a = new Athlete(SLOT_ROLE[slot], 1);
    if (mine) {
      a.isUser = true;
      sim.me = a;
    }
    us.add(slot, a, mine);
    const b = new Athlete(SLOT_ROLE[slot], -1);
    them.add(slot, b, false);
    sim.athletes.push(a, b);
  }
  us.place('defense');
  them.place('defense');
  const from = { x: at.x + 0.2, y: 3.0, z: 0.3 };
  const v = { x: 0, y: 0, z: 0 };
  solveApex(from, at, from.y + apex, { x: 0, y: 0, z: 0 }, v);
  sim.ball.launch(from, v);
  const blocker = (side === 1 ? us : them).players.get('MB')!;
  sim.ball.lastTouch = { athlete: blocker, kind: 'block', t: 0, side };
  /** the game's frame: both teams decide, then the simulation steps, until someone plays the ball (or it is down) */
  const play = () => {
    for (let i = 0; i < 4 * 120; i++) {
      us.step();
      them.step();
      sim.step(1 / 120);
      const lt = sim.ball.lastTouch;
      if (lt && lt.kind !== 'block') return lt.athlete;
      if (!sim.ball.active || sim.ball.pos.y < 0.15) return null;
    }
    return null;
  };
  return { sim, us, them, me: sim.me, play };
}

/** a team-mate just up to block (or hit) at the net, beside where the ball comes down */
function upAtTheNet(a: Athlete, x: number, z: number) {
  a.place(x, z, 0);
  a.state = 'air';
  a.pos.y = 0.8;
  a.vel.set(0, 1.5, 0);
}

describe('"your ball" off the block goes to who gets there', () => {
  const AT = { x: -1.2, y: 0.75, z: 1.4 };

  it('a ball nobody gets to in time is not called yours from 3 m away, with the two players up at the net beside it', () => {
    const { us, me } = offTheirBlock(AT, 0.05);
    me.place(AT.x, AT.z + 3, 0);
    upAtTheNet(us.players.get('OPP')!, -1.0, 0.8);
    upAtTheNet(us.players.get('MB')!, -0.4, 0.8);
    us.step();
    expect(us.receiver).not.toBe(me);
    expect(us.receiver?.role).toBe('OPP');
  });

  it('a ball you get to as soon as a team-mate does (a seam) is still yours', () => {
    // a soft one, up high: time for both of you; you and the opposite the same distance away
    const { us, me } = offTheirBlock({ x: -1.5, y: 0.75, z: 3.0 }, 1.6);
    // (each 1.6 m from where it is played: 0.4 m on the net side of where it drops)
    me.place(-1.5, 4.2, 0);
    us.players.get('OPP')!.place(-1.5, 1.0, 0);
    // (the libero takes any ball off a block it gets to: here it is across the court)
    us.players.get('L')!.place(4.0, 8.5, 0);
    us.step();
    expect(us.receiver?.role).toBe(me.role);
    expect(us.receiver).toBe(me);
  });
});

describe("a ball off a block the libero gets to is the libero's (Mini Rally)", () => {
  // a soft block dropping 2 m off the net on our left, you (the outside) just down from the block
  // beside it; the libero at its base spot, left back, 4 m away
  const AT = { x: -1.6, y: 0.75, z: 2.6 };
  const soft = (apex: number, side: 1 | -1) => {
    const t = offTheirBlock(AT, apex, side);
    t.me.place(-2.6, 0.8, 0);
    t.us.step();
    return {
      ...t,
      touch: t.sim.ball.lastTouch,
      L: t.us.players.get('L')!,
      down: t.sim.ball.ensurePrediction(t.sim.env, 0).descendThrough(0.75, 0),
    };
  };

  for (const side of [1, -1] as const) {
    const whose = side === 1 ? 'our' : 'their';
    it(`off ${whose} block: one the libero gets its platform to in time is the libero's, with you nearer, and it plays it`, () => {
      const { us, me, L, down, play, touch } = soft(0.6, side);
      // it can't get its feet under the ball in time, but its platform gets there: a defender digs a
      // ball within AI.digReach of its feet
      expect(us.reachTime(L, AT)).toBeGreaterThan(down);
      expect(us.reachTime(me, AT)).toBeLessThan(down);
      expect(us.receiver).toBe(L);
      // and it calls you off it
      expect(us.liberoCall).toBe(touch);
      expect(play()).toBe(L);
    });

    it(`off ${whose} block: one the libero could only dive for is yours`, () => {
      const { us, me } = soft(0, side);
      expect(us.receiver).toBe(me);
      expect(us.liberoCall).toBeNull();
    });
  }
});

describe("a tip of theirs the libero gets to is the libero's (Mini Rally)", () => {
  // their outside (on our right) tips over our block into the middle, short of the 3 m line: a slow
  // ball, over 1 s in the air. Our middle and opposite are up in the block, you (the outside) just
  // off the net on the left, the libero at its base spot, left back
  const tip = (at: V3) => {
    const t = offTheirBlock(at, 1);
    t.me.place(-3.1, 0.8, 0);
    const L = t.us.players.get('L')!;
    L.place(-3.5, 5.8, 0);
    upAtTheNet(t.us.players.get('MB')!, 2.3, 0.6);
    upAtTheNet(t.us.players.get('OPP')!, 3.2, 0.6);
    const from = { x: 4, y: 3.1, z: -0.7 };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, at, 3.6, { x: 0, y: 0, z: 0 }, v);
    t.sim.ball.launch(from, v);
    const touch = { athlete: t.them.players.get('OH1')!, kind: 'tip' as const, t: t.sim.simTime, side: -1 as const };
    t.sim.ball.lastTouch = touch;
    const pred = t.sim.ball.ensurePrediction(t.sim.env, t.sim.simTime);
    // where it comes down to platform height, and when
    const down = pred.descendThrough(0.75, t.sim.simTime) - t.sim.simTime;
    // and when it is as low as a defender still digs it on its feet
    const low = pred.descendThrough(AI.pick.digLow, t.sim.simTime) - t.sim.simTime;
    const P = { x: 0, y: 0, z: 0 };
    pred.posAt(down, P);
    t.us.step();
    /** both teams decide and the simulation steps until somebody plays the tip (or it is down) */
    const play = () => {
      for (let i = 0; i < 4 * 120; i++) {
        t.us.step();
        t.them.step();
        t.sim.step(1 / 120);
        const lt = t.sim.ball.lastTouch;
        if (lt && lt !== touch) return lt.athlete;
        if (!t.sim.ball.active || t.sim.ball.pos.y < 0.15) return null;
      }
      return null;
    };
    return { ...t, L, touch, down, low, P, play };
  };

  it('one it digs low on its feet, at platform height before it gets there: the libero takes it and calls you off it', () => {
    const { us, me, L, touch, down, P, play } = tip({ x: 0, y: 0.3, z: 3 });
    // you get there first, and the libero's platform is not there by the time the ball is at platform
    // height, but it is before the ball is at the floor (a defender digs a slow ball low)
    expect(us.reachTime(me, P)).toBeLessThan(us.reachTime(L, P));
    expect(us.reachTime(L, P, 1, AI.digReach)).toBeGreaterThan(down);
    expect(us.receiver).toBe(L);
    expect(us.liberoCall).toBe(touch);
    expect(play()).toBe(L);
    expect(L.state).not.toBe('dive');
  });

  for (const at of [
    { x: 0, y: 0.3, z: 2.5 },
    { x: 0.5, y: 0.3, z: 3 },
    { x: 0.5, y: 0.3, z: 2.5 },
  ]) {
    it(`one at (${at.x}, ${at.z}) nobody gets a platform under on their feet, you nearer: the libero calls it and dives for it`, () => {
      const { us, L, touch, low, P, play } = tip(at);
      // nobody, the libero included, gets a platform there on their feet before it is that low
      for (const a of us.players.values()) expect(us.reachTime(a, P, 1, a === L ? AI.digReach : 0), a.role).toBeGreaterThan(low);
      expect(us.receiver).toBe(L);
      expect(us.liberoCall).toBe(touch);
      expect(play()).toBe(L);
      expect(L.state).toBe('dive');
    });
  }

  it('one too far for the libero even with a dive is not its ball', () => {
    const { us, L, low, P } = tip({ x: 1, y: 0.3, z: 2.5 });
    // (not its ball because its dive does not reach it before it is that low)
    expect(us.reachTime(L, P, 1, AI.digReach + AI.pick.diveReach)).toBeGreaterThan(low);
    expect(us.receiver).not.toBe(L);
    expect(us.liberoCall).toBeNull();
  });
});

describe("you as the libero are sent to a ball by who gets there, not by the AI libero's claim (Mini Rally)", () => {
  // the AI libero takes a ball off a block it gets its arms to, dug low or dived for, past whoever
  // else is nearer. You can take any ball you want, but you are not told one is yours the way it is:
  // you can't dive, and a ball the outside beside it gets to is the outside's to play unless you take it
  it('a soft block dropping beside the outside, that your platform gets to in time, is not called yours', () => {
    const AT = { x: -1.6, y: 0.75, z: 2.6 };
    const { sim, us, me } = offTheirBlock(AT, 0.6, -1, USER_SLOT.L);
    const OH = us.players.get('OH1')!;
    OH.place(-2.2, 1.4, 0);
    // (you at the libero's base spot: the team places only its AI players)
    const base = us.formSpot('defense', 'L');
    me.place(base.x, base.z, 0);
    us.step();
    const down = sim.ball.ensurePrediction(sim.env, 0).descendThrough(0.75, 0);
    // the AI libero would take it (its platform gets there in time), but the outside gets there
    // first, by more than the seam goes the libero's way
    expect(us.reachTime(me, AT, 1, AI.digReach) + AI.pick.liberoDig).toBeLessThanOrEqual(down);
    expect(us.reachTime(OH, AT)).toBeLessThan(us.reachTime(me, AT) - AI.pick.seam);
    expect(us.receiver).toBe(OH);
    expect(us.liberoCall).toBeNull();
  });

  for (const at of [
    { x: 1, y: 0.75, z: 2 },
    { x: 1, y: 0.75, z: 2.5 },
  ]) {
    it(`a slow one off their block at (${at.x}, ${at.z}), only a dive reaches from where you are, is not called yours`, () => {
      const { us, me } = offTheirBlock(at, 1, -1, USER_SLOT.L);
      us.players.get('OH1')!.place(-3.1, 0.8, 0);
      me.place(-3.5, 5.8, 0);
      upAtTheNet(us.players.get('MB')!, 2.3, 0.6);
      upAtTheNet(us.players.get('OPP')!, 3.2, 0.6);
      us.step();
      expect(us.receiver).not.toBe(me);
    });
  }
});

describe('their first ball is theirs (Mini Rally)', () => {
  it('a tight pass to their setter is never called ours, not even the frame before they count it', () => {
    const { sim, us, them } = offTheirBlock({ x: -0.5, y: 0.75, z: 2 }, 1);
    // their libero passes our tip up to their setter, tight: left alone it would drop just over the net
    const L = them.players.get('L')!;
    const from = { x: -1, y: 0.8, z: -6 };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: -1.1, y: 2.4, z: -0.6 }, 4.4, { x: 0, y: 0, z: 0 }, v);
    sim.ball.launch(from, v);
    sim.ball.lastTouch = { athlete: L, kind: 'pass', t: sim.simTime, side: -1 };
    const pred = sim.ball.ensurePrediction(sim.env, sim.simTime);
    const p = { x: 0, y: 0, z: 0 };
    pred.posAt(pred.descendThrough(0.75, sim.simTime), p);
    expect(p.z).toBeGreaterThan(0.05);
    // as in the game, we step before them
    us.step();
    expect(us.receiver).toBeNull();
    expect(us.liberoCall).toBeNull();
    them.step();
    us.step();
    expect(us.receiver).toBeNull();
  });
});
