import { HIT_DEFAULTS, HIT_STYLES, POSITIONS, hitRole, type Hand, type HitStyle, type PositionId } from '../config';
import { hash01 } from '../core/mathx';

/** Who hits how: yours is your choice, everyone else's is drawn anew for each game (the looks only: nothing here reaches the play) */
export type HitPicks = Partial<Record<PositionId, string>>;

const find = (pos: PositionId, id: unknown): HitStyle | undefined => HIT_STYLES[hitRole(pos)].find((s) => s.id === id);

/** the way your athlete hits in this position: your pick, or the one for the position and your hand */
export function yourHitStyle(pos: PositionId, hand: Hand, picks: HitPicks): HitStyle {
  return find(pos, picks[pos]) ?? find(pos, HIT_DEFAULTS[hitRole(pos)][hand])!;
}

/**
 * The way the `nth` hitter (from 0) of a position hits in the game `game`: the position's five in an order drawn for
 * that game, dealt out in turn, so that the first five are all different.
 */
export function castHitStyle(role: PositionId, nth: number, game: number): HitStyle {
  const deck = [...HIT_STYLES[hitRole(role)]];
  const order = Object.keys(HIT_STYLES).indexOf(hitRole(role));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(hash01(game, order, i) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck[nth % deck.length];
}

/** saved picks: known positions, and ways of hitting that position has */
export function sanitizeHitStyles(raw: unknown): HitPicks {
  const out: HitPicks = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const pos of Object.keys(POSITIONS) as PositionId[]) {
    const s = find(pos, (raw as Record<string, unknown>)[pos]);
    if (s) out[pos] = s.id;
  }
  return out;
}
