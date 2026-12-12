import { DEFAULT_SETTINGS, HELP_LEVEL_IDS, HELP_LEVELS, type HelpLevel, type HelpPreset, type Settings } from '../config';

/** every setting a help level sets */
const KEYS = Object.keys(HELP_LEVELS.novice) as (keyof HelpPreset)[];

/** set every assist to `level`'s (the rest of the settings stay as they are) */
export function applyHelpLevel(s: Settings, level: HelpLevel): void {
  Object.assign(s, HELP_LEVELS[level]);
}

/**
 * Where a player's assists stand: a help level, 'unset' while every assist is still as the game
 * comes (`DEFAULT_SETTINGS`: no level picked yet, as a fresh player has not been asked), or
 * 'custom' once the player has changed one. The defaults are no level of their own: they are
 * `novice` with the run help off, and a fresh player is not shown Custom for a change they never
 * made (MatusGib, 2026-12-12).
 */
export type HelpStand = HelpLevel | 'unset' | 'custom';

/** the help level the settings are at, 'unset' when no level has been picked, or 'custom' when the player has changed an assist */
export function helpLevelOf(s: Settings): HelpStand {
  const level = HELP_LEVEL_IDS.find((id) => KEYS.every((k) => s[k] === HELP_LEVELS[id][k]));
  if (level) return level;
  return KEYS.every((k) => s[k] === DEFAULT_SETTINGS[k]) ? 'unset' : 'custom';
}

/** how the spike lesson's two reps alone went (the slow one and the full-speed one) */
export interface SoloRecord {
  /** reps that came off clean (a Good or a Perfect) */
  clean: number;
  /** of those reps, the ones clean at the first try */
  firstTry: number;
}

/**
 * The level the end of the spike lesson offers, or null: one level less help when both reps alone
 * came off at the first try, one more when neither came off at all, and nothing in between, past
 * either end, for a player who set their own assists or for one who has picked no level yet (as FIFA 18 offered a change only after
 * heavy wins or losses: a suggestion, never a switch).
 */
export function suggestHelpLevel(level: HelpStand, r: SoloRecord): HelpLevel | null {
  if (level === 'custom' || level === 'unset') return null;
  const i = HELP_LEVEL_IDS.indexOf(level);
  const to = r.firstTry >= 2 ? i + 1 : r.clean === 0 ? i - 1 : i;
  return to !== i && to >= 0 && to < HELP_LEVEL_IDS.length ? HELP_LEVEL_IDS[to] : null;
}
