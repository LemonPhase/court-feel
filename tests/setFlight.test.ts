import { describe, expect, it } from 'vitest';
import { AI, CONTACT, COURT } from '../src/config';
import { attackHeight, laneFor, SET_PLAYS, SETTER_SPOT } from '../src/game/plays';
import { deepShare, highApex, highMiss, highSpot, laneApex, setPressure, setSpread, setTime, type SetMoment } from '../src/game/setFlight';
import { solveApex } from '../src/physics/solve';
import { Athlete } from '../src/game/athlete';

const NO_SPIN = { x: 0, y: 0, z: 0 };
/** the hands of a setter standing at (x, z), and a typical hitter's contact height */
const hands = (x: number, z: number) => ({ x, y: 2.2, z });
const CONTACT_Y = 3.25;

/** a call to `pos`'s pin set from (x, z): how long it flies, and how fast it crosses the floor */
function tempo(pos: 'OH' | 'OPP', short: string, x: number, z: number) {
  const lane = SET_PLAYS[pos]!.find((p) => p.short === short)!.lane;
  const from = hands(x, z);
  const arc = solveApex(from, { x: lane.x, y: CONTACT_Y, z: lane.z }, laneApex(lane, from, CONTACT_Y), NO_SPIN, { x: 0, y: 0, z: 0 });
  return { T: arc.T, speed: Math.hypot(lane.x - x, lane.z - z) / arc.T, top: arc.apex };
}

describe('a tempo set is set at one speed, not in one time (MatusGib, 2026-12-13)', () => {
  it('a go flies at the same speed from near the pin, from the setter’s spot and from the far side', () => {
    for (const x of [0, SETTER_SPOT.x, 2.5]) {
      expect(Math.abs(tempo('OH', 'Go', x, 0.65).speed - tempo('OH', 'Go', SETTER_SPOT.x, 0.65).speed)).toBeLessThan(0.2);
    }
  });

  it('a jump set is as it was from the setter’s spot too: flatter and quicker than one off the floor', () => {
    const lane = SET_PLAYS.OH!.find((p) => p.short === 'Go')!.lane;
    for (const y of [2.1, 2.8]) expect(laneApex(lane, { ...SETTER_SPOT, y }, CONTACT_Y)).toBeCloseTo(CONTACT_Y + lane.apexAbove, 6);
  });

  it('a go from near its pin is there sooner than one from the setter’s spot, and much sooner than one from the other side', () => {
    const near = tempo('OH', 'Go', -0.8, 2.2);
    const spot = tempo('OH', 'Go', SETTER_SPOT.x, SETTER_SPOT.z);
    const far = tempo('OH', 'Go', 3, 2.2);
    expect(near.T).toBeLessThan(spot.T - 0.15);
    expect(near.T).toBeLessThan(far.T - 0.4);
    // (the same speed over less ground is a lower ball)
    expect(near.top).toBeLessThan(spot.top);
  });

  it('from the setter’s spot the go, the fast back and the hut are the sets they were', () => {
    expect(tempo('OH', 'Go', SETTER_SPOT.x, SETTER_SPOT.z).T).toBeCloseTo(0.85, 1);
    expect(tempo('OH', 'Hut', SETTER_SPOT.x, SETTER_SPOT.z).T).toBeCloseTo(1.14, 1);
  });

  it('a fast set from right beside the pin still gives its hitter time to get up', () => {
    expect(tempo('OH', 'Go', -3.2, 1.5).T).toBeGreaterThan(CONTACT.setSpeed.minT - 0.03);
  });

  it('a tempo set is never put up higher than the high ball, however far it has to go', () => {
    for (const short of ['Go', 'Hut']) {
      const lane = SET_PLAYS.OH!.find((p) => p.short === short)!.lane;
      expect(laneApex(lane, hands(4, 3.2), CONTACT_Y)).toBeLessThanOrEqual(CONTACT_Y + laneFor('OH', 1).apexAbove + 1e-9);
    }
  });

  it('a fast set to either pin takes its time from the setter’s spot, the fast back as long as the go, and less from nearer', () => {
    for (const side of [1, -1] as const)
      for (const pos of ['OH', 'OPP'] as const) {
        const pin = laneFor(pos, side);
        const spot = { x: SETTER_SPOT.x * side, z: SETTER_SPOT.z * side };
        expect(setTime(spot, pin, AI.tempo.flight)).toBeCloseTo(AI.tempo.flight, 6);
        const part = { x: pin.x + (spot.x - pin.x) * 0.85, z: pin.z + (spot.z - pin.z) * 0.85 };
        expect(setTime(part, pin, AI.tempo.flight)).toBeCloseTo(AI.tempo.flight * 0.85, 6);
      }
  });

  /** the fast back set from `d` m away from where it is hit */
  const fastBack = (d: number) => {
    const pin = laneFor('OPP', 1);
    return setTime({ x: pin.x - d, z: pin.z }, pin, AI.tempo.flight);
  };

  it('a fast back set from further off than the setter’s spot is pushed harder, up to a go’s speed, not left in the air (MatusGib, 2026-12-14)', () => {
    // (the go covers 5.2 m in the time the back set has for 2.9)
    const go = Math.hypot(laneFor('OH', 1).x - SETTER_SPOT.x, laneFor('OH', 1).z - SETTER_SPOT.z) / AI.tempo.flight;
    for (const d of [3, 4, 5]) expect(fastBack(d), `${d} m`).toBeCloseTo(AI.tempo.flight, 6);
    for (const d of [6, 7]) expect(d / fastBack(d), `${d} m`).toBeCloseTo(go, 6);
  });

  it('a fast back set is sooner than the high back set from anywhere between the pins', () => {
    for (const x of [2.5, SETTER_SPOT.x, 0, -2]) {
      expect(tempo('OPP', 'Fast', x, 2.5).T, `${x}`).toBeLessThan(tempo('OPP', 'Back', x, 2.5).T - 0.15);
    }
  });

  it('a fast back set from close still gives the opposite 0.75 s: it comes from behind the setter', () => {
    for (const d of [0.5, 1.5, 2]) expect(fastBack(d), `${d} m`).toBeCloseTo(0.75, 6);
  });

  it('a high ball goes by its height, not by a speed', () => {
    const lane = laneFor('OH', 1);
    expect(laneApex(lane, hands(-2, 1), CONTACT_Y)).toBeCloseTo(CONTACT_Y + lane.apexAbove, 6);
    expect(laneApex(lane, hands(4, 1), CONTACT_Y)).toBeCloseTo(CONTACT_Y + lane.apexAbove, 6);
  });
});

describe('an out-of-system set', () => {
  const top = (off: number) => highApex(CONTACT_Y + laneFor('OH', 1).apexAbove, off);

  it('goes higher the further off the net it is set: about 5.2 m up from 3.5 m, about 6 m from 8.5 m (MatusGib, 2026-12-14)', () => {
    expect(top(3.5)).toBeGreaterThan(5.1);
    expect(top(3.5)).toBeLessThan(5.35);
    expect(top(8.5)).toBeGreaterThan(5.9);
    expect(top(8.5)).toBeLessThan(6.2);
    for (let off = 3.5; off < 8.5; off++) expect(top(off + 1)).toBeGreaterThan(top(off) + 0.1);
  });

  it('from deep is aimed 1.5 m off the net and 0.75 m inside the sideline, where a miss is still hittable', () => {
    for (const side of [1, -1] as const)
      for (const pos of ['OH', 'OPP'] as const) {
        const lane = laneFor(pos, side);
        const deep = highSpot(lane, 7, side);
        expect(deep.z * side).toBeCloseTo(1.5, 6);
        expect(COURT.halfWidth - Math.abs(deep.x)).toBeCloseTo(0.75, 6);
        expect(Math.sign(deep.x)).toBe(Math.sign(lane.x));
        // and just past the semi-system line it is still the pin set
        expect(highSpot(lane, 3.5, side).x).toBeCloseTo(lane.x, 6);
      }
  });

  it('a back-row set keeps its own spot: it is hit from behind the 3 m line', () => {
    const pipe = laneFor('L', 1);
    expect(highSpot(pipe, 8, 1)).toEqual({ x: pipe.x, z: pipe.z });
  });

  /** how far a high ball to the outside from `off` m behind the setter's spot along the net is missed */
  const miss = (off: number, pressure = 0) => {
    const at = highSpot(laneFor('OH', 1), off, 1);
    return highMiss(Math.hypot(at.x - SETTER_SPOT.x, at.z - off), pressure);
  };

  it('is typically 0.3 m off its spot from 3.5 m, 0.35 m from 6 m and 0.45 m from 8.5 m', () => {
    expect(miss(3.5)).toBeCloseTo(0.3, 1);
    expect(miss(6)).toBeCloseTo(0.35, 1);
    expect(Math.abs(miss(8.5) - 0.45)).toBeLessThan(0.03);
  });

  it('is missed by up to twice as much by a setter in every kind of trouble, never more', () => {
    expect(miss(6, 1)).toBeCloseTo(2 * miss(6), 6);
  });

  it('carries all of the deep miss out of system, none in system, and a share semi-system that grows the further off the net', () => {
    expect(deepShare(5, true)).toBe(1);
    expect(deepShare(AI.zones.inMax, false)).toBe(0);
    expect(deepShare(2.5, false)).toBeGreaterThan(0);
    expect(deepShare(3.3, false)).toBeGreaterThan(deepShare(2.5, false));
    expect(deepShare(AI.zones.semiMax, false)).toBe(1);
  });

  it('misses by at least the deep miss, more only when the touch’s own miss is bigger: not the two on top of each other', () => {
    expect(setSpread(0, miss(6))).toBe(miss(6));
    expect(setSpread(0.1, miss(6))).toBe(miss(6));
    expect(setSpread(1, miss(6))).toBe(1);
  });
});

describe('what makes a set hard besides its distance', () => {
  /** set and square under a soft pass with no spin on it */
  const calm: SetMoment = { still: 1, speed: 0, turn: 0, across: 2, spin: 0, bump: false, spun: 0, off: 5 };

  it('a setter who is set, square and under a soft pass is under no pressure', () => {
    expect(setPressure(calm)).toBe(0);
  });

  it('no time to get set, still running, the back to the target, a ball coming hard, spin, a forearm set: each makes it harder', () => {
    const worse: Partial<SetMoment>[] = [
      { still: 0 },
      { still: 0, speed: 3 },
      { turn: Math.PI },
      { across: 10 },
      { spin: 40 },
      { bump: true },
      { spun: Math.PI / 2 },
    ];
    for (const w of worse) expect(setPressure({ ...calm, ...w }), JSON.stringify(w)).toBeGreaterThan(0.1);
    expect(setPressure({ ...calm, still: 0, speed: 3 })).toBeGreaterThan(setPressure({ ...calm, still: 0 }));
  });

  it('a spin round to the target at the last moment is the hardest of them, however still the feet and square the body by the touch (MatusGib, 2026-12-14)', () => {
    const spun = setPressure({ ...calm, spun: Math.PI });
    for (const w of [{ still: 0 }, { turn: Math.PI }, { across: 12 }, { spin: 40 }, { bump: true }])
      expect(spun, JSON.stringify(w)).toBeGreaterThan(setPressure({ ...calm, ...w }));
    // (a small turn as the ball comes is how everyone sets)
    expect(setPressure({ ...calm, spun: 0.15 })).toBeLessThan(0.1);
  });

  const worst: SetMoment = { still: 0, speed: 5, turn: Math.PI, across: 15, spin: 60, bump: true, spun: Math.PI, off: 5 };
  it('all of them at once is the most there is', () => {
    expect(setPressure(worst)).toBe(1);
  });

  it('from behind the end line the same trouble costs twice as much, and a setter who is set and square pays only the distance', () => {
    const end = COURT.halfLength;
    expect(setPressure({ ...worst, off: end + 1 })).toBe(2);
    expect(setPressure({ ...worst, off: end })).toBe(2);
    expect(setPressure({ ...calm, spun: 1, off: end })).toBeCloseTo(2 * setPressure({ ...calm, spun: 1 }), 6);
    expect(setPressure({ ...calm, off: end + 1 })).toBe(0);
    // (easing in from 6 m off the net)
    expect(setPressure({ ...worst, off: 6 })).toBe(1);
    expect(setPressure({ ...worst, off: 7.5 })).toBeCloseTo(1.5, 6);
  });
});

it('a typical outside meets the ball about where these sets are aimed', () => {
  expect(Math.abs(attackHeight(new Athlete('OH', 1)) - CONTACT_Y)).toBeLessThan(0.2);
});
