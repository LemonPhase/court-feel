// The count back into a live rally, and the player's stored settings. Owner: the app.
//
// What each section controls:
//
// `RESUME`: The count back into a live rally from the pause menu
// `USAGE`: What the anonymous usage stats count as time played

import { ASSIST, type SetLevel } from './skills';
import type { BodyOverride, Hand, PositionId } from './body';
import type { DrillSettings } from './drills';
import type { VenueId } from './venues';
import { GRAPHICS_PRESETS, type FpsLimitId, type PerfMonitorId, type GraphicsPicks } from './graphics';
import { AUDIO, CAMERA } from './display';

/** back into a live rally from the pause menu (Esc or RESUME). Practice plays on at once. */
export const RESUME = {
  /**
   * counts down from here, one number a step: time to find the ball (the camera turns during the count,
   * the drill does not) and get your hands back on the keys
   */
  countFrom: 3,
  /** how long each number stays up (s, real time): one a second, the pace a referee or a coach counts at */
  stepS: 1,
};

/** the anonymous usage stats (src/app/usage.ts): time played */
export const USAGE = {
  /**
   * the marks of time played that are counted (minutes, menus and pauses left out). Our own choice: one is
   * more than a look round, five is a drill practised, fifteen is a session
   */
  playedMin: [1, 5, 15],
  /** a gap between two frames longer than this (s) is not play: a laptop that slept, a page that hung */
  longestGapS: 1,
};

/** user-adjustable settings (persisted) */
export interface Settings extends DrillSettings {
  sensitivity: number;
  fov: number;
  /** the field of view while the touch controls are on (a phone) */
  touchFov: number;
  invertY: boolean;
  /** auto sprint: you move at full pace without holding Shift, and Shift walks (on a phone the stick sprints however far it is pushed). Off by default */
  autoSprint: boolean;
  womenNet: boolean;
  /** spike slow-mo: time slows as the ball reaches you in the air (never in a jump set) */
  slowmoAssist: boolean;
  /** time slows for your set's catch and release (on by default; the same on every level) */
  setSlowmo: boolean;
  /**
   * your set's timing cues: the ring that closes on the ball as it reaches your hands, the bar
   * beside it and its pips, and the load tone. Off, you set by feel and the windows are wider (ASSIST.setByFeel)
   */
  setRing: boolean;
  /** when you set: who it goes to, their call over the hitter and the set as a dotted arc */
  setArc: boolean;
  /** your set's aim assist (0..1): the last steps onto the spot, the drift in a jump set, a little more reach */
  setAimAssist: number;
  /** set difficulty: how wide the green, the good band and the clean catch are (SET_LEVELS) */
  setLevel: SetLevel;
  /** aim assist (0..1) for every touch but your set: a little more reach, a drift towards the ball in the air */
  aimAssist: number;
  /**
   * the approach assist (0..1): your body follows the perfect run to a set to you, blended with
   * your stick (0 off, the default; the spike lesson's help level sets it, `HELP_LEVELS`; 1 runs it all for you)
   */
  approachAssist: number;
  /** the ring where the ball will land */
  landingMarker: boolean;
  /** in the air, the collar around the crosshair: where a swing now would land in the timing window */
  spikeCollar: boolean;
  replays: boolean;
  shake: number;
  volume: number;
  /**
   * the key hint line at the bottom of the screen. Off by default (2026-11-22: the screen is for
   * the court). Saved before then as `showHints`, which was on for everyone: that is not carried over.
   */
  keyHints: boolean;
  /** touch controls: auto (on touch screens), always on, or off */
  touchControls: 'auto' | 'on' | 'off';
  /** touch aim sensitivity multiplier */
  touchSensitivity: number;
  /** your custom body per position (absent = the position's defaults); only your athlete uses it, never the AI */
  bodies: Partial<Record<PositionId, BodyOverride>>;
  /** where the court stands (see `VENUES`) */
  venue: VenueId;
  /** your hitting hand, one for every position (the AI stays right-handed); timing, power and reach are the same for both */
  hand: Hand;
  /** how you hit, per position: the id of one of its `HIT_STYLES` (absent = the one for your position and hand, `HIT_DEFAULTS`); drawn only */
  hitStyles: Partial<Record<PositionId, string>>;
  /** how the picture is drawn, section by section (GRAPHICS_SECTIONS); a graphics level is a preset of these (GRAPHICS_PRESETS) */
  graphics: GraphicsPicks;
  /** the most frames a second the game draws (FPS_LIMITS) */
  fpsLimit: FpsLimitId;
  /** how fast the game runs, in the corner (PERF_MONITOR) */
  perfMonitor: PerfMonitorId;
  /** the anonymous usage stats (src/app/usage.ts): off, nothing is sent. Reset to defaults leaves it as the player set it */
  usageStats: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1.0,
  fov: CAMERA.fov,
  touchFov: CAMERA.touchFov,
  invertY: false,
  autoSprint: false,
  womenNet: false,
  slowmoAssist: false,
  setSlowmo: true,
  autoJumpSet: true,
  autoHelp: true,
  flashbackTip: true,
  setRing: true,
  setArc: true,
  setAimAssist: ASSIST.aim,
  setLevel: 'easy',
  level: 'club',
  keepSetPick: true,
  hitterSpots: false,
  aimAssist: ASSIST.aim,
  approachAssist: 0,
  landingMarker: true,
  runUpGuide: true,
  spikeCollar: true,
  replays: true,
  shake: 1.0,
  volume: AUDIO.master,
  firstPerson: false,
  keyHints: false,
  touchControls: 'auto',
  touchSensitivity: 1.0,
  bodies: {},
  venue: 'hall',
  hand: 'right',
  hitStyles: {},
  // the level every device had before there was a setting
  graphics: { ...GRAPHICS_PRESETS.high },
  // drawing 120 a second is twice the work of 60, all of it heat, and the play is worked out at `SIM.hz` whatever is drawn
  fpsLimit: '60',
  bestOf: 1,
  // (the screen is for the court)
  perfMonitor: 'off',
  usageStats: true,
};

/** how much a player has played games like this: the spike lesson asks first, and each sets every assist (`HELP_LEVELS`) */
export type HelpLevel = 'beginner' | 'novice' | 'intermediate' | 'advanced' | 'expert';

/** the levels in order, the most help first */
export const HELP_LEVEL_IDS: readonly HelpLevel[] = ['beginner', 'novice', 'intermediate', 'advanced', 'expert'];

/** the settings a help level sets: every assist, for hitting and for setting, and nothing else */
export type HelpPreset = Pick<
  Settings,
  | 'approachAssist'
  | 'aimAssist'
  | 'slowmoAssist'
  | 'spikeCollar'
  | 'runUpGuide'
  | 'landingMarker'
  | 'setLevel'
  | 'setRing'
  | 'setSlowmo'
  | 'setAimAssist'
  | 'autoJumpSet'
  | 'autoHelp'
>;

/**
 * The help levels (MatusGib, 2026-12-09, after Gran Turismo 7's assist presets): the spike lesson
 * first asks how much the player has played games like this (game experience, not volleyball:
 * a good player new to games still wants the help) and sets every assist from the answer. Nothing
 * else is stored: the level is read back from the settings, and one assist changed is Custom.
 * `novice` is the game as it comes (`DEFAULT_SETTINGS`) with a medium hand on the run; each level
 * gives less help than the one before. The numbers are Claude's call, for players to check,
 * apart from `advanced` (MatusGib, 2026-12-11): the game as it was before the run help, with
 * no slow-mo, no approach assist or run-up marks, hard sets with the set ring, the auto jump set
 * and the auto help call, and aim and set aim assist at 30%.
 */
export const HELP_LEVELS: Record<HelpLevel, HelpPreset> = {
  beginner: {
    approachAssist: ASSIST.approach.choices.full,
    aimAssist: 0.8,
    slowmoAssist: true,
    spikeCollar: true,
    runUpGuide: true,
    landingMarker: true,
    setLevel: 'easy',
    setRing: true,
    setSlowmo: true,
    setAimAssist: 0.8,
    autoJumpSet: true,
    autoHelp: true,
  },
  novice: {
    approachAssist: ASSIST.approach.choices.medium,
    aimAssist: ASSIST.aim,
    slowmoAssist: false,
    spikeCollar: true,
    runUpGuide: true,
    landingMarker: true,
    setLevel: 'easy',
    setRing: true,
    setSlowmo: true,
    setAimAssist: ASSIST.aim,
    autoJumpSet: true,
    autoHelp: true,
  },
  intermediate: {
    approachAssist: ASSIST.approach.choices.light,
    aimAssist: 0.4,
    slowmoAssist: false,
    spikeCollar: true,
    runUpGuide: true,
    landingMarker: true,
    setLevel: 'normal',
    setRing: true,
    setSlowmo: true,
    setAimAssist: 0.4,
    autoJumpSet: true,
    autoHelp: true,
  },
  advanced: {
    approachAssist: ASSIST.approach.choices.off,
    aimAssist: 0.3,
    slowmoAssist: false,
    spikeCollar: true,
    runUpGuide: false,
    landingMarker: true,
    setLevel: 'hard',
    setRing: true,
    setSlowmo: false,
    setAimAssist: 0.3,
    autoJumpSet: true,
    autoHelp: true,
  },
  expert: {
    approachAssist: ASSIST.approach.choices.off,
    aimAssist: 0,
    slowmoAssist: false,
    spikeCollar: false,
    runUpGuide: false,
    landingMarker: false,
    setLevel: 'hard',
    setRing: false,
    setSlowmo: false,
    setAimAssist: 0,
    autoJumpSet: false,
    autoHelp: false,
  },
};

/** the settings that are a number on a scale (a slider). A choice between a few numbers (`bestOf`) is not one: it is validated as a choice */
export type NumericSettingKey = { [K in keyof Settings]: number extends Settings[K] ? K : never }[keyof Settings];

export type BooleanSettingKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/**
 * Ranges of the numeric settings. The settings panel builds its sliders from these and the
 * loader clamps stored values to them, so the two can never disagree.
 */
export const SETTING_RANGES: Record<NumericSettingKey, { min: number; max: number; step: number }> = {
  sensitivity: { min: 0.2, max: 3, step: 0.05 },
  touchSensitivity: { min: 0.3, max: 3, step: 0.05 },
  fov: { min: 55, max: 100, step: 1 },
  touchFov: { min: 50, max: 100, step: 1 },
  aimAssist: { min: 0, max: 1, step: 0.05 },
  setAimAssist: { min: 0, max: 1, step: 0.05 },
  approachAssist: { min: 0, max: 1, step: 0.05 },
  shake: { min: 0, max: 1.5, step: 0.05 },
  volume: { min: 0, max: 1, step: 0.05 },
};

export const TOUCH_CONTROL_MODES: readonly Settings['touchControls'][] = ['auto', 'on', 'off'];
