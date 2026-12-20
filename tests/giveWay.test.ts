import { describe, expect, it } from 'vitest';
import { AI, COURT, SIM } from '../src/config';
import { laneFor, SETTER_SPOT } from '../src/game/plays';
import { solveApex } from '../src/physics/solve';
import { SLOT_ROLE, SLOTS, TeamAI } from '../src/ai/team';
import { Athlete } from '../src/game/athlete';
import { Simulation } from '../src/game/simulation';
import { NO_HOOKS } from './simHooks';
import { moveTo } from '../src/ai/brain';
import { giveWay, type Mate } from '../src/ai/giveWay';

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
  it('a player standing on their spot steps out of the way of a team-mate from any side', () => {
    for (let i = 0; i < 8; i++) {
      const c = Math.cos((i * Math.PI) / 4);
      const z = Math.sin((i * Math.PI) / 4);
      const runner = at('S', 4 * c, 5 + 4 * z);
      const stander = at('L', 0, 5);
      const closest = walk(
        [
          { a: runner, to: { x: -4 * c, z: 5 - 4 * z }, firm: true },
          { a: stander, to: { x: 0, z: 5 } },
        ],
        5,
      );
      expect(closest, `from ${i * 45} degrees`).toBeGreaterThan(0.45);
      expect(Math.hypot(stander.pos.x, stander.pos.z - 5)).toBeLessThan(0.2);
    }
  });

  it('a player walking at 0.8 pace past a team-mate beside them keeps it', () => {
    // (a team-mate 0.7 m to the side, inside the room but not in the way: the player steps 0.15 m
    // out and walks on, at the pace of a spot to be on at a given moment: `TeamPlayer.toSpot`.
    // Slower, from about 0.55 to 0.7 pace (a jog between points, `AI.between.jog`), the heading at
    // half speed is still the nearest to the way wanted, and the player drops to it for a step: a
    // heading at their own pace would hold it, and cost more hold-ups, so it is not in)
    const pass = (mate: boolean) => {
      const walker = at('OH', 0, 5);
      const stander = at('L', 0.7, 4);
      let slowest = Infinity;
      for (let i = 0; i < 4 * SIM.hz && walker.pos.z > 2; i++) {
        moveTo(walker, 0, 0, { face: 0, arrive: 0.6, sprintDist: Infinity, urgency: 0.8 });
        if (mate) giveWay(walker, [{ athlete: stander, firm: true }]);
        walker.step(DT, i * DT);
        // (from where it is up to its pace alone)
        if (walker.pos.z < 4.6) slowest = Math.min(slowest, walker.speed);
      }
      return slowest;
    };
    const pace = pass(false);
    // (before: the way wanted was the command scaled by its length again, 0.64 long, so a heading at
    // half speed looked nearer to it than the command itself, and the player dropped to 1.6 m/s from 2.6)
    expect(pass(true)).toBeGreaterThan(0.95 * pace);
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

describe('a block breaks up (Mini Rally)', () => {
  const N = 0.45;
  /** where the three go for their approach after a block at the right pin */
  const HOME = { OPP: { x: 4.4, z: 3.6 }, MB: { x: 0.8, z: 3 }, OH: { x: -4.4, z: 3.6 } } as const;
  type Slot3 = keyof typeof HOME;

  /**
   * A triple block just landed at the right pin, shoulder to shoulder: the far wing (our outside)
   * inside the middle, the opposite at the pin. Everybody in `go` leaves for their approach, the
   * rest stand where they landed and keep their line. Seconds until each is at home (0.5 m), and
   * the closest any two came after their first step.
   */
  const breakUp = (go: Slot3[]) => {
    const x: Record<Slot3, number> = { OPP: 4, MB: 3.4, OH: 2.8 };
    const ps = (['OPP', 'MB', 'OH'] as const).map((slot) => ({ slot, a: at(slot, x[slot], N), still: !go.includes(slot) }));
    const took: Partial<Record<Slot3, number>> = {};
    let closest = Infinity;
    for (let i = 0; i < 5 * SIM.hz; i++) {
      const t = i * DT;
      for (const p of ps) {
        if (p.still) p.a.cmd = { moveX: 0, moveZ: 0, sprint: false, faceYaw: 0 };
        else moveTo(p.a, HOME[p.slot].x, HOME[p.slot].z, { face: 0, arrive: 0.5 });
      }
      for (const p of ps)
        if (!p.still)
          giveWay(
            p.a,
            ps.filter((q) => q !== p).map((q) => ({ athlete: q.a, firm: q.still })),
          );
      for (const p of ps) {
        p.a.step(DT, t);
        if (Math.hypot(p.a.pos.x - HOME[p.slot].x, p.a.pos.z - HOME[p.slot].z) < 0.5) took[p.slot] ??= t;
        for (const q of ps) if (q !== p) closest = Math.min(closest, Math.hypot(p.a.pos.x - q.a.pos.x, p.a.pos.z - q.a.pos.z));
      }
    }
    return { took, closest };
  };
  /** the same run with nobody else on the court */
  const alone = (slot: Slot3) => {
    const a = at(slot, { OPP: 4, MB: 3.4, OH: 2.8 }[slot], N);
    for (let i = 0; i < 5 * SIM.hz; i++) {
      moveTo(a, HOME[slot].x, HOME[slot].z, { face: 0, arrive: 0.5 });
      a.step(DT, i * DT);
      if (Math.hypot(a.pos.x - HOME[slot].x, a.pos.z - HOME[slot].z) < 0.5) return i * DT;
    }
    return Infinity;
  };

  it('all three leave a triple block at once, and each is home about as soon as if they had blocked alone', () => {
    const r = breakUp(['OPP', 'MB', 'OH']);
    for (const slot of ['OPP', 'MB', 'OH'] as const) expect(r.took[slot], slot).toBeLessThan(alone(slot) + 0.3);
    expect(r.closest).toBeGreaterThan(0.45);
  });

  it('a middle between two blockers who stay (you, standing there) walks out to the court, not into the net', () => {
    const r = breakUp(['MB']);
    expect(r.took.MB).toBeLessThan(alone('MB') + 0.5);
    expect(r.closest).toBeGreaterThan(0.45);
  });

  it('a blocker running home along the net goes round a team-mate standing at it, on the court side', () => {
    // (before: round the net side, where there is no room for a body, and stuck there until they left)
    const wing = at('OH', 1.2, 0.35);
    const middle = at('MB', 0, N);
    const closest = walk(
      [
        { a: middle, to: { x: 0, z: N }, firm: true, still: true },
        { a: wing, to: { x: -3.3, z: 0.6 } },
      ],
      2,
    );
    expect(wing.pos.x).toBeLessThan(-2.8);
    expect(closest).toBeGreaterThan(0.5);
  });

  it('a blocker held against the net by a team-mate standing there does not wait for them: it goes round', () => {
    // (where a far wing was left after a triple block, behind our middle back at the middle of the net)
    const wing = at('OH', 0.85, 0.22);
    const middle = at('MB', 0, N);
    const closest = walk(
      [
        { a: middle, to: { x: 0, z: N }, firm: true, still: true },
        { a: wing, to: { x: -3.3, z: 0.6 } },
      ],
      2,
    );
    expect(wing.pos.x).toBeLessThan(-2.8);
    expect(closest).toBeGreaterThan(0.45);
  });

  it('two players going the same way do not push each other off the court', () => {
    const a = at('OPP', 3.6, 1);
    const b = at('S', 3.0, 1.2);
    let wide = 0;
    for (let i = 0; i < 2 * SIM.hz; i++) {
      moveTo(a, 4.2, 5, { face: 0 });
      moveTo(b, 4.0, 5.8, { face: 0 });
      giveWay(a, [{ athlete: b, firm: false }]);
      giveWay(b, [{ athlete: a, firm: false }]);
      a.step(DT, i * DT);
      b.step(DT, i * DT);
      wide = Math.max(wide, a.pos.x);
    }
    expect(wide).toBeLessThan(COURT.halfWidth);
  });
});

describe('the split step (Mini Rally)', () => {
  it("defenders time a split step to land as their hitter meets the set; the blockers don't", () => {
    // a real simulation, built with no browser: the team reads its ball, its clock and its random stream
    const sim = new Simulation(NO_HOOKS);
    sim.rng.reseed(5);
    sim.ballLive = true;
    const team = new TeamAI(1, sim, AI);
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
