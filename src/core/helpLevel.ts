import { HELP_LEVEL_IDS, HELP_LEVELS, type HelpLevel, type HelpPreset, type Settings } from '../config';

/** every setting a help level sets */
const KEYS = Object.keys(HELP_LEVELS.novice) as (keyof HelpPreset)[];

/** set every assist to `level`'s (the rest of the settings stay as they are) */
export function applyHelpLevel(s: Settings, level: HelpLevel): void {
  Object.assign(s, HELP_LEVELS[level]);
}

/** the help level the settings are at, or 'custom' when the player has changed an assist of it */
export function helpLevelOf(s: Settings): HelpLevel | 'custom' {
  return HELP_LEVEL_IDS.find((id) => KEYS.every((k) => s[k] === HELP_LEVELS[id][k])) ?? 'custom';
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
 * either end, or for a player who set their own assists (as FIFA 18 offered a change only after
 * heavy wins or losses: a suggestion, never a switch).
 */
export function suggestHelpLevel(level: HelpLevel | 'custom', r: SoloRecord): HelpLevel | null {
  if (level === 'custom') return null;
  const i = HELP_LEVEL_IDS.indexOf(level);
  const to = r.firstTry >= 2 ? i + 1 : r.clean === 0 ? i - 1 : i;
  return to !== i && to >= 0 && to < HELP_LEVEL_IDS.length ? HELP_LEVEL_IDS[to] : null;
}
