import { AI, COURT } from '../config';
import { clamp } from '../core/mathx';
import { offNet } from './passZone';
import { LANES, SETTER_PLAYS, type SetPlay } from './plays';
import type { SetterKey } from './setterCalls';

/**
 * Off a semi-system pass (AI.zones) the setter still sets every hitter, and each runs the set the
 * pass allows: the call they shout is that set. A hut is one of them, not the name of the pass
 * (MatusGib, 2026-12-05). `at` is where the setter takes it (their feet), `d` its distance off the
 * net, and "past the middle" the setter pulled along the net beyond the middle of the court
 * (`AI.zones.middleX`) towards the left pin:
 * - outside: a go within `goMax` (a hut further off); a hut or a high ball stays; an inside call
 *   (a 3, a 2) has no tempo from off the net, so it is the go or the hut;
 * - opposite: a fast or a back set; their quick behind (a back 1) is the high ball to the pin, the back
 *   set (MatusGib, 2026-12-14); a back 2 or an X (inside, behind the setter) is the fast; a back-row
 *   opposite still hits the D;
 * - middle, within `semiQuickMax`: a shoot (a quick in front, further along: the setter is off
 *   the net, so the 1 would be on top of them), a back 1 with the setter past the middle (a shoot
 *   would be hit out at the pin); further off no quick (null);
 * - pipe: a bic in front of the setter, a back bic with the setter past the middle; met near the
 *   middle of the court either way, where the pipe is. A high pipe stays high, as the outside's
 *   high ball does: a semi-system pass never makes a high ball faster (MatusGib, 2026-12-14).
 */
export function semiPlay(k: SetterKey, called: SetPlay, at: { x: number; z: number }, side: 1 | -1): SetPlay | null {
  const Z = AI.zones;
  const d = offNet(at, side);
  const past = at.x * side < Z.middleX;
  const play = (short: string) => SETTER_PLAYS[k].find((p) => p.short === short)!;
  const keep = (...shorts: string[]) => shorts.includes(called.short);
  switch (k) {
    case 'OH':
      if (keep('High', 'Hut')) return called;
      return play(d <= Z.goMax ? 'Go' : 'Hut');
    case 'OPP':
      if (keep('Fast', 'Back', 'D')) return called;
      return play(keep('Back 1') ? 'Back' : 'Fast');
    case 'MB':
      return d <= Z.semiQuickMax ? play(past ? 'Back 1' : 'Shoot') : null;
    case 'PIPE': {
      if (keep('High')) return called;
      const p = play(past ? 'Back bic' : 'Bic');
      return { ...p, lane: { ...p.lane, x: LANES.L.x, sx: LANES.L.sx } };
    }
  }
}

/**
 * Where our middle waits for its quick off a semi-system pass (`AI.semiMiddle`): on the circle round
 * `at` (where the setter takes the ball) through `contact` (where the quick is hit), `run` m of the
 * circle back from it, the way away from the net; kept on the court.
 */
export function semiArcStart(at: { x: number; z: number }, contact: { x: number; z: number }, side: 1 | -1): { x: number; z: number } {
  const M = AI.semiMiddle;
  const vx = contact.x - at.x;
  const vz = contact.z - at.z;
  const r = Math.hypot(vx, vz);
  const phi = r > 0 ? Math.min(M.run / r, M.maxTurn) : 0;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  // round one way or the other: whichever goes further from the net
  const az = vx * s + vz * c;
  const bz = -vx * s + vz * c;
  const away = az * side >= bz * side ? 1 : -1;
  const x = at.x + vx * c - vz * s * away;
  const z = at.z + vx * s * away + vz * c;
  return { x: clamp(x, -COURT.halfWidth, COURT.halfWidth), z: side * clamp(z * side, 0, COURT.halfLength) };
}
