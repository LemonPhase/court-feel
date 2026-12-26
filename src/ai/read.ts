import { PLAYER, SIM, type AiTuning } from '../config';
import { clamp01, type Rng } from '../core/mathx';
import { predictJump } from '../game/approach';
import type { Athlete } from '../game/athlete';
import type { V3 } from '../physics/ball';

export interface ReadParams {
  /** reaction time to the touch (s) and its spread (1 sd) */
  react: number;
  reactSd: number;
  /** how far off the read of where the ball is going is at the touch (m along the net, 1 sd) */
  err: number;
}

/**
 * One player's read of one touch. They act on it a reaction time after it, and their idea of where
 * the ball is going starts off by a random error that shrinks as the ball gets there (none left
 * when it arrives). It reads the ball, never the other team's plan. One read per touch per player:
 * the middle blocker uses it now, the defence will (see AI-movement notes, slice 3).
 */
export class BallRead {
  private ref: unknown = null;
  /** the touch, and when the player starts acting on it */
  private cueT = 0;
  private at = Infinity;
  /** the error at the touch (m, along the net) */
  private ex = 0;

  constructor(private p: ReadParams) {}

  /** a touch was made: a new read if it is a new touch (true), else nothing changes. `held`: the player was held this much (s) longer */
  look(touch: unknown, now: number, rng: Rng, held = 0): boolean {
    if (touch === this.ref) return false;
    this.ref = touch;
    this.cueT = now;
    this.at = now + Math.max(0.05, this.p.react + rng.gauss() * this.p.reactSd) + held;
    this.ex = rng.gauss() * this.p.err;
    return true;
  }

  /** has the player reacted to it yet? */
  seen(now: number): boolean {
    return now >= this.at;
  }

  /**
   * Where along the net the player thinks a ball truly arriving at `trueX` at `tArrive` is going.
   * The error shrinks with the square of the flight still to go: rough off the hands, clear once
   * the arc turns over.
   */
  x(trueX: number, now: number, tArrive: number): number {
    const flight = tArrive - this.cueT;
    const left = flight > 1e-6 ? clamp01((tArrive - now) / flight) : 0;
    return trueX + this.ex * left * left;
  }

  reset(): void {
    this.ref = null;
    this.at = Infinity;
  }
}

/** the ball's predicted flight, as a hitter read needs it */
interface Flight {
  posAt(t: number, out: V3): V3;
}

/**
 * Where and when a blocker sees `h` meet the ball (`out`, the ball's centre; the time returned, or
 * -1 while it cannot tell). A blocker blocks the hitter, not the set: once the hitter plants (seen
 * `AI.hitterRead.plant` s into the plant, a planting hitter taken to hold a full plant) or is in the air, it knows
 * where the top of their jump is and when, and the ball is met where it comes nearest the hand
 * there, from `AI.hitterRead.early` s before the top to `late` s after it (a hitter swings at the
 * ball, early on the way up or late on the way down). A ball that never comes within `reach` m of
 * that hand (`AI.hitterRead.reach` when not given) is not theirs to hit: -1. Coaching: "you cannot
 * block the ball, you block the hitter": watch the hitter's approach and arm once the set is out, and jump off them.
 */
export function hitterContact(ai: AiTuning, h: Athlete, flight: Flight, now: number, out: V3, reach = ai.hitterRead.reach): number {
  if (!hitterSeenUp(ai, h)) return -1;
  const top = predictJump(h, now, hitterRelease(ai, h, now));
  if (!top) return -1;
  const R = ai.hitterRead;
  let best = Infinity;
  let bestT = -1;
  const step = 1 / SIM.hz;
  for (let t = Math.max(now, top.t - R.early); t <= top.t + R.late; t += step) {
    flight.posAt(t, _p);
    const d = Math.hypot(_p.x - top.contact.x, _p.y - top.contact.y, _p.z - top.contact.z);
    if (d < best) {
      best = d;
      bestT = t;
    }
  }
  if (bestT < 0 || best > reach) return -1;
  flight.posAt(bestT, out);
  return bestT;
}
const _p: V3 = { x: 0, y: 0, z: 0 };
const _o: V3 = { x: 0, y: 0, z: 0 };

/** the hitter a blocker watches, and when they meet the ball (-1: it cannot tell) */
export interface Watched {
  hitter: Athlete | null;
  t: number;
}

/**
 * The hitter a blocker on `side` watches, and where (`out`) and when they meet the ball: whoever on
 * the other side it sees going up for it (`hitterSeenUp`, the ball coming within reach of their
 * hand: `hitterContact`), the one the set was for (`named`) first. A set is meant for one hitter,
 * but whoever goes up hits it: you, attacking a ball their setter set for a team-mate who stays
 * down. One the set is not for is the hitter only if they meet it within `AI.hitterRead.other` s
 * of `attackT`, when the set comes to be hit as the blocker reads it: a middle running the quick
 * goes up as the set leaves the setter, its hand by the ball's flight there, and is a decoy, not
 * the hitter (taken for one, it pulled the AI's blocks up with it: stuffs 11.5% to 8.9% of
 * attacks). Nor while `named` is on their way in for it (`comingForIt`): on a go the decoy's hand
 * is by the flight less than `other` s before the hit, and the pin blocker took it for an inside
 * ball and was late for its own hitter. Nobody going up for it: `named`, met when the blocker cannot tell (-1). The one who
 * touched it last (`toucher`, the setter) is not a hitter of it.
 */
export function watchHitter(
  ai: AiTuning,
  athletes: readonly Athlete[],
  side: number,
  toucher: Athlete | null,
  named: Athlete | null,
  flight: Flight,
  now: number,
  out: V3,
  attackT: number,
): Watched {
  if (named) {
    const t = hitterContact(ai, named, flight, now, out);
    if (t > 0) return { hitter: named, t };
    if (comingForIt(named)) return { hitter: named, t: -1 };
  }
  for (const h of athletes) {
    if (h === named || h === toucher || h.side === side || !hitterSeenUp(ai, h)) continue;
    const t = hitterContact(ai, h, flight, now, _o);
    if (t > 0 && attackT > 0 && Math.abs(t - attackT) <= ai.hitterRead.other) {
      Object.assign(out, _o);
      return { hitter: h, t };
    }
  }
  return { hitter: named, t: -1 };
}

/** the hitter a set is for is running in for it (`AI.hitterRead.run` m/s or more towards the net) or planting */
function comingForIt(h: Athlete): boolean {
  return h.state === 'load' || (h.state === 'ground' && h.vel.z * h.side < -h.ai.hitterRead.run);
}

/** a blocker watching hitter `h` has seen them go up: in the air, or `AI.hitterRead.plant` s into their plant */
export function hitterSeenUp(ai: AiTuning, h: Athlete): boolean {
  return h.state === 'air' || (h.state === 'load' && h.stateT >= ai.hitterRead.plant);
}

/**
 * When a blocker watching hitter `h` takes them to leave the floor: now if they are not planting,
 * else `AI.hitterRead.short` s before a full plant (where a hitter releases)
 */
export function hitterRelease(ai: AiTuning, h: Athlete, now: number): number {
  return h.state === 'load' ? now + Math.max(0, PLAYER.loadMax - ai.hitterRead.short - h.loadT) : now;
}
