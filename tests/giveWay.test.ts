import { describe, expect, it } from 'vitest';
import { AI, PLAYER, SIM } from '../src/config';
import { laneFor, SETTER_SPOT } from '../src/game/plays';
import { solveApex } from '../src/physics/solve';
import { SLOT_ROLE, SLOTS, TeamAI } from '../src/ai/team';
import { Athlete } from '../src/game/athlete';
import { Simulation } from '../src/game/simulation';
import { NO_HOOKS } from './simHooks';
import { moveTo } from '../src/ai/brain';
import { giveWay, shoulderToShoulder, type Mate } from '../src/ai/giveWay';
import type { MiniRally } from '../src/game/modes/miniRally';
import { headlessGame } from './headlessGame';

const DT = 1 / SIM.hz;

/**
 * Players on one team walking to their spots: each tick every player steers to its spot, then
 * (unless it has right of way) gives way to the others. Returns the closest any two came and
 * where everyone ended up.
 */
function walk(players: { a: Athlete; to: { x: number; z: number }; firm?: boolean; still?: boolean }[], seconds: number) {
  let closest = Infinity;
  let t = 0;
  for (let i = 0; i < seconds * SIM.hz; i++) {
    for (const p of players) {
      if (p.still) p.a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
      else moveTo(p.a, p.to.x, p.to.z, { face: 0, arrive: 0.4 });
    }
    for (const p of players) {
      if (p.firm) continue;
      const mates: Mate[] = players.filter((q) => q !== p).map((q) => ({ athlete: q.a, firm: !!q.firm }));
      giveWay(p.a, mates);
    }
    t += DT;
    for (const p of players) p.a.step(DT, t);
    for (let x = 0; x < players.length; x++)
      for (let y = x + 1; y < players.length; y++) {
        const a = players[x].a.pos;
        const b = players[y].a.pos;
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      }
  }
  return closest;
}

const at = (role: 'OH' | 'L' | 'S' | 'MB' | 'OPP', x: number, z: number) => {
  const a = new Athlete(role, 1);
  a.place(x, z, 0);
  return a;
};

describe('players give way to each other (Mini Rally)', () => {
  it('a player walking to their spot steps around a team-mate who is playing the ball, and still gets there', () => {
    const receiver = at('L', 0, 6);
    const walker = at('OH', -3, 6);
    const closest = walk(
      [
        { a: receiver, to: { x: 0, z: 6 }, firm: true, still: true },
        { a: walker, to: { x: 3, z: 6 } },
      ],
      4,
    );
    expect(closest).toBeGreaterThan(0.6);
    expect(Math.hypot(walker.pos.x - 3, walker.pos.z - 6)).toBeLessThan(0.3);
    // the receiver was never moved off the ball
    expect(Math.hypot(receiver.pos.x, receiver.pos.z - 6)).toBeLessThan(1e-6);
  });

  it('two players walking straight at each other pass without touching, and both get there', () => {
    const a = at('OH', -3, 5);
    const b = at('OPP', 3, 5);
    const closest = walk(
      [
        { a, to: { x: 3, z: 5 } },
        { a: b, to: { x: -3, z: 5 } },
      ],
      5,
    );
    expect(closest).toBeGreaterThan(0.6);
    expect(Math.hypot(a.pos.x - 3, a.pos.z - 5)).toBeLessThan(0.3);
    expect(Math.hypot(b.pos.x + 3, b.pos.z - 5)).toBeLessThan(0.3);
  });

  it('a player standing on their spot steps out of the way of a team-mate running through, then goes back', () => {
    const runner = at('S', -4, 6.05);
    const stander = at('L', 0, 6);
    const closest = walk(
      [
        { a: runner, to: { x: 4, z: 6.05 }, firm: true },
        { a: stander, to: { x: 0, z: 6 } },
      ],
      5,
    );
    expect(closest).toBeGreaterThan(0.5);
    expect(Math.hypot(stander.pos.x, stander.pos.z - 6)).toBeLessThan(0.2);
  });
  it('a setter running back to defence does not run through the middle who just landed beside them', () => {
    const middle = at('MB', 1.2, 1.55);
    const setter = at('S', 1.0, 1.0);
    const closest = walk(
      [
        { a: middle, to: { x: 1.2, z: 1.55 }, firm: true, still: true },
        { a: setter, to: { x: 2.8, z: 6.2 } },
      ],
      4,
    );
    expect(closest).toBeGreaterThan(0.5);
    expect(Math.hypot(setter.pos.x - 2.8, setter.pos.z - 6.2)).toBeLessThan(0.3);
  });
});

describe('going to block', () => {
  it('a blocker on its way to the net from off it walks round its team-mates as anyone does; at the net it keeps its line', () => {
    // (two going to block on each other's side, from their approach starts, walked through each other: a match, the opposite and the outside changing sides after the first ball)
    const sim = new Simulation(NO_HOOKS);
    const team = new TeamAI(1, sim);
    for (const slot of SLOTS) team.add(slot, new Athlete(SLOT_ROLE[slot], 1), false);
    const opp = team.players.get('OPP')!;
    const brain = team.brains.get(opp)!;
    brain.job = 'block';
    opp.place(-2, 3, 0);
    expect(brain.firm).toBe(false);
    opp.place(2, 0.6, 0);
    expect(brain.firm).toBe(true);
  });
});

describe('passing a team-mate at the net (issue #186: "three players needing to pass each other with the net in the way")', () => {
  /** `walker` goes along the net past `holder`, who keeps the net: the closest they came, and how far off the net the walker went */
  const pass = (walkerZ: number) => {
    const holder = at('MB', 0, 0.5);
    const walker = at('OH', -2.5, walkerZ);
    const to = { x: 2.5, z: walkerZ };
    let closest = Infinity;
    let deepest = 0;
    let t = 0;
    for (let i = 0; i < 6 * SIM.hz; i++) {
      holder.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
      moveTo(walker, to.x, to.z, { face: 0, arrive: 0.4 });
      giveWay(walker, [{ athlete: holder, firm: true }]);
      t += DT;
      holder.step(DT, t);
      walker.step(DT, t);
      closest = Math.min(closest, Math.hypot(walker.pos.x - holder.pos.x, walker.pos.z - holder.pos.z));
      if (Math.abs(walker.pos.x) < 0.5) deepest = Math.max(deepest, walker.pos.z);
    }
    return { closest, deepest, short: Math.hypot(walker.pos.x - to.x, walker.pos.z - to.z) };
  };

  it('there is one way round, behind them: a player who comes along the net on the net side of a team-mate still passes behind, and gets there', () => {
    // (0.4 m off the net, the team-mate at 0.5: the side it would step off to is the net, and the centre line is in the way)
    const r = pass(0.4);
    expect(r.closest).toBeGreaterThan(0.5);
    expect(r.deepest).toBeGreaterThan(0.5 + 0.5);
    expect(r.short).toBeLessThan(0.3);
  });

  it('and from behind them it passes behind, as it always did', () => {
    const r = pass(0.6);
    expect(r.closest).toBeGreaterThan(0.5);
    expect(r.deepest).toBeGreaterThan(0.5 + 0.5);
    expect(r.short).toBeLessThan(0.3);
  });

  it.each([
    ['the outside running', -4, 0.5, 1.5, 1.6, false],
    ['the outside facing the net', -4, 0.5, 1.5, 2.2, true],
  ])(
    'two walking to each other’s side past their middle at the net (a match: the opposite and the outside changing sides after the first ball): one goes round behind the other, and both get there: %s',
    (_, ox, oz, hx, hz, face) => {
      // (each picked the side behind the other, or kept a side picked further off the net: the two stood side by side behind their middle)
      const opp = at('OPP', ox, oz);
      const oh = at('OH', hx, hz);
      const mb = at('MB', -0.9, 0.45);
      const mates = (a: Athlete): Mate[] => [opp, oh, mb].filter((b) => b !== a).map((b) => ({ athlete: b, firm: b === mb }));
      let closest = Infinity;
      let t = 0;
      for (let i = 0; i < 4 * SIM.hz; i++) {
        moveTo(opp, 3.9, 0.76, { arrive: 0.6, sprintDist: 2.2 });
        moveTo(oh, -3.9, 0.9, face ? { face: 0, arrive: 0.6, sprintDist: Infinity } : { arrive: 0.6, sprintDist: 2.2 });
        mb.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        giveWay(opp, mates(opp));
        giveWay(oh, mates(oh));
        t += DT;
        for (const a of [opp, oh, mb]) a.step(DT, t);
        // (the middle is blocking: nobody passes through it at the net)
        shoulderToShoulder([opp, oh, mb], (a) => a === mb);
        closest = Math.min(closest, Math.hypot(opp.pos.x - oh.pos.x, opp.pos.z - oh.pos.z));
      }
      expect(Math.hypot(opp.pos.x - 3.9, opp.pos.z - 0.76), 'the opposite short of its spot').toBeLessThan(0.3);
      expect(Math.hypot(oh.pos.x + 3.9, oh.pos.z - 0.9), 'the outside short of its spot').toBeLessThan(0.3);
      expect(closest).toBeGreaterThan(PLAYER.shoulder / 2);
    },
  );
});

describe('blockers do not stand in each other (#52; issue #186: "then fix the overlap anyway")', () => {
  it('a rally of six against six: on the floor no blocker is ever nearer a team-mate at the net than their shoulders allow', () => {
    let nearest = Infinity;
    for (const seed of [3, 11]) {
      const h = headlessGame('rally', 'OH', seed, { autoUser: true });
      const rally = h.mode as MiniRally;
      for (let f = 0; f < 200 * SIM.hz; f++) {
        h.frame();
        for (const team of [rally.home, rally.away]) {
          const front = team.frontRow();
          for (const a of front)
            for (const b of team.players.values()) {
              if (a === b || team.brains.get(a)?.job !== 'block' || a.state === 'air' || b.state === 'air') continue;
              if (Math.abs(a.pos.z) > AI.giveWay.net || Math.abs(b.pos.z) > AI.giveWay.net) continue;
              nearest = Math.min(nearest, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
            }
        }
      }
    }
    // (they stood 0.1 to 0.3 m apart: two loading their jumps for the same ball, a middle walking into an outside who had just landed)
    expect(nearest).toBeGreaterThan(PLAYER.shoulder - 0.01);
  }, 60_000);

  it('an outside caught on the wrong side of its middle as their pass goes up goes round behind it to its own side, and is there for their attack', () => {
    for (const seed of [3, 5, 7]) {
      const h = headlessGame('rally', 'L', seed, { autoUser: true });
      const rally = h.mode as MiniRally;
      const outside = rally.home.players.get('OH1')!;
      const middle = rally.home.players.get('MB')!;
      let swapped = -1;
      let nearest = Infinity;
      let sides: number | null = null;
      let after = 0;
      for (let f = 0; f < 60 * SIM.hz && sides === null; f++) {
        h.frame();
        const lt = h.sim.ball.lastTouch;
        if (swapped < 0) {
          // their first ball is up, our front row at the net: the two change places
          if (!h.host.ballLive || lt?.side !== -1 || (lt.kind !== 'pass' && lt.kind !== 'dig')) continue;
          if (Math.abs(outside.pos.z) > 1.2 || Math.abs(middle.pos.z) > 1.2) continue;
          // (from their bases, the outside on the left and the middle a few steps inside it)
          const apart = middle.pos.x - outside.pos.x;
          if (apart < 2 || apart > 3.6) continue;
          const [o, m] = [{ ...outside.pos }, { ...middle.pos }];
          outside.place(m.x, m.z, Math.PI);
          middle.place(o.x, o.z, Math.PI);
          swapped = h.sim.simTime;
          continue;
        }
        nearest = Math.min(nearest, Math.hypot(outside.pos.x - middle.pos.x, outside.pos.z - middle.pos.z));
        // their attack is hit, or the rally ended before it
        after = h.sim.simTime - swapped;
        if (lt?.side === -1 && (lt.kind === 'spike' || lt.kind === 'tip')) sides = outside.pos.x - middle.pos.x;
        else if (!h.host.ballLive) break;
      }
      expect(swapped, `seed ${seed}`).toBeGreaterThan(0);
      expect(nearest, `seed ${seed}`).toBeGreaterThan(PLAYER.shoulder - 0.01);
      // (our left is -x: the outside is back on the left of the middle, given the 1.5 s the walk round takes)
      if (sides !== null && after > 1.5) expect(sides, `seed ${seed}`).toBeLessThan(0);
    }
  }, 60_000);
});

describe('the split step (Mini Rally)', () => {
  it("defenders time a split step to land as their hitter meets the set; the blockers don't", () => {
    // a real simulation, built with no browser: the team reads its ball, its clock and its random stream
    const sim = new Simulation(NO_HOOKS);
    sim.rng.reseed(5);
    sim.ballLive = true;
    const team = new TeamAI(1, sim);
    for (const slot of SLOTS) team.add(slot, new Athlete(SLOT_ROLE[slot], 1), false);
    team.place('defense');
    // their setter sets their outside, high
    const lane = laneFor('OH', -1);
    const from = { x: -SETTER_SPOT.x, y: 2.6, z: -SETTER_SPOT.z };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: lane.x, y: 3.25, z: lane.z }, 3.25 + lane.apexAbove, { x: 0, y: 0, z: 0 }, v);
    sim.ball.launch(from, v);
    sim.ball.lastTouch = { athlete: null, kind: 'set', t: 0, side: -1 };
    team.step();
    const tc = sim.ball.ensurePrediction(sim.env).descendThrough(3.25, 0);
    for (const slot of SLOTS) {
      const a = team.players.get(slot)!;
      if (team.frontRow().includes(a)) expect(a.splitT, slot).toBeLessThan(0);
      else expect(a.splitT, slot).toBeCloseTo(tc - AI.splitStep.dip - AI.splitStep.air, 6);
    }
  });
});
