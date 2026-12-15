import { AI } from '../config';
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
 * - opposite: a fast, a back set, or their quick behind (within `semiQuickMax`); a back 2 or an X
 *   (inside, behind the setter) is the fast; a back-row opposite still hits the D;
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
      if (keep('Fast', 'Back', 'D') || (keep('Back 1') && d <= Z.semiQuickMax)) return called;
      return play('Fast');
    case 'MB':
      return d <= Z.semiQuickMax ? play(past ? 'Back 1' : 'Shoot') : null;
    case 'PIPE': {
      if (keep('High')) return called;
      const p = play(past ? 'Back bic' : 'Bic');
      return { ...p, lane: { ...p.lane, x: LANES.L.x, sx: LANES.L.sx } };
    }
  }
}
