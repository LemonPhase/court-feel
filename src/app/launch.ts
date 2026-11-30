import {
  BLOCK,
  BLOCK_VERSIONS,
  isBlockVersion,
  isPositionId,
  isVenueId,
  type BlockVersionId,
  type Hand,
  type PositionId,
  type VenueId,
} from '../config';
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

/** `block=1`, `2` or `3` on any link plays that block version for this visit (`BLOCK_VERSIONS`, a play-test); anything else is today's block */
export function parseBlockVersionParam(search: string): BlockVersionId | null {
  const v = new URLSearchParams(search).get('block');
  return isBlockVersion(v) ? v : null;
}

/** the block takes version `v`'s numbers: once, when the session starts, before anything plays */
export function useBlockVersion(v: BlockVersionId): void {
  Object.assign(BLOCK, BLOCK_VERSIONS[v]);
}
