import { isBlockVersion, isPositionId, isVenueId, type BlockVersion, type Hand, type PositionId, type VenueId } from '../config';
import { isBotQuality, type BotQuality } from './bot';
import { isModeId, type ModeId } from '../game/modes/mode';

/** a quick-start link: ?mode=spike&pos=OH&cam=fp&bot=perfect&hand=left */
export interface LaunchParams {
  mode: ModeId;
  pos: PositionId;
  /** camera override, or null to keep the saved setting */
  cam: 'fp' | 'tp' | null;
  /** autopilot for automated runs, or null */
  bot: BotQuality | null;
  /** hitting hand override, or null to keep the saved setting */
  hand: Hand | null;
}

/**
 * Quick-start links are shared by hand, so every value is checked: an unknown mode means no
 * quick start (the start menu opens as usual), an unknown position falls back to Outside
 * Hitter, and an unknown camera, bot or hand is ignored.
 */
export function parseLaunchParams(search: string): LaunchParams | null {
  const q = new URLSearchParams(search);
  const mode = q.get('mode');
  if (!isModeId(mode)) return null;
  const pos = q.get('pos');
  const cam = q.get('cam');
  const bot = q.get('bot');
  const hand = q.get('hand');
  return {
    mode,
    pos: isPositionId(pos) ? pos : 'OH',
    cam: cam === 'fp' || cam === 'tp' ? cam : null,
    bot: isBotQuality(bot) ? bot : null,
    hand: hand === 'left' || hand === 'right' ? hand : null,
  };
}

/** `venue=seaside` on any link draws the court there for this visit (the saved setting is not changed); anything unknown is ignored */
export function parseVenueParam(search: string): VenueId | null {
  const venue = new URLSearchParams(search).get('venue');
  return isVenueId(venue) ? venue : null;
}

/**
 * `blockv=1|2|3` on any link plays that version of the blockers' footwork for this visit (issue #208,
 * `BLOCK_VERSION`: 1 textbook, 2 the situation, 3 individual), so the versions can be played side by
 * side. Anything else plays the default.
 */
export function parseBlockVersionParam(search: string): BlockVersion | null {
  const v = new URLSearchParams(search).get('blockv');
  if (!v || !/^\d$/.test(v)) return null;
  const n = Number(v);
  return isBlockVersion(n) ? n : null;
}
