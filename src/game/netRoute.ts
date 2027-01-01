import { AI, COURT, PLAYER } from '../config';

/** a body's half width (as `netLimits`): how close its centre comes to a post or the referee's stand */
const BODY = PLAYER.shoulder / 2;

export interface Route {
  /** where the way crosses the net's line (z = 0), or null when it does not cross it */
  gate: { x: number; z: number } | null;
  /** how far it is (m), a duck under the net counted as the extra run it costs at full pace */
  length: number;
  /** it goes under the net, ducking */
  under: boolean;
}

/**
 * The way from `from` (on side `side`'s half) to `to` in the other half, out wide on the `sx` side
 * (FIVB 10.1.2): under the net between the sideline and the post (only when `chaseSide` is that side,
 * a duck that costs pace, `PLAYER.duck`), or round the post and, on the `refSide` side, the
 * referee's stand (+x as the hall is built, -x once a match has changed ends: `setEnds` in src/world/arena.ts). Their
 * court is in the way of neither. A way that stays on one side is straight.
 */
export function routeVia(
  from: { x: number; z: number },
  to: { x: number; z: number },
  side: 1 | -1,
  chaseSide: 1 | -1 | 0,
  refSide: 1 | -1,
): Route {
  const straight = Math.hypot(to.x - from.x, to.z - from.z);
  if (to.z * side >= 0 || from.z * side < 0) return { gate: null, length: straight, under: false };
  const sx = chaseSide || (to.x >= 0 ? 1 : -1);
  const via = (x: number) => Math.hypot(x - from.x, from.z) + Math.hypot(to.x - x, to.z);
  const R = COURT.refStand;
  const roundX =
    sx * (sx === refSide ? COURT.postX + R.at + R.back + BODY + AI.wide.room : COURT.postX + COURT.padRadius + BODY + AI.wide.room);
  let best: Route = { gate: { x: roundX, z: 0 }, length: via(roundX), under: false };
  if (chaseSide === sx) {
    // the middle of the gap between their sideline (the whole foot off it) and the post's pad
    const underX = (sx * (COURT.halfWidth + PLAYER.courtFoot + COURT.postX - COURT.padRadius - BODY)) / 2;
    const D = PLAYER.duck;
    const length = via(underX) + 2 * D.from * (1 / D.speed - 1);
    if (length < best.length) best = { gate: { x: underX, z: 0 }, length, under: true };
  }
  return best;
}

/**
 * Where to steer now to go `route`'s way from `at`: lined up on the gate from `AI.wide.line` m back on
 * our side, then straight through it and on (`side`: the runner's team).
 */
export function steerVia(at: { x: number; z: number }, route: Route, side: 1 | -1, to: { x: number; z: number }): { x: number; z: number } {
  const g = route.gate;
  if (!g || at.z * side <= 0) return to;
  const L = AI.wide.line;
  const off = Math.abs(at.x - g.x);
  // (lined up: through the gate to the far side, then the rest is straight)
  if (off < L * 0.5) return { x: g.x, z: -side * L };
  return { x: g.x, z: side * L };
}
