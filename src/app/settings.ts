import {
  BEST_OF,
  DEFAULT_SETTINGS,
  FPS_LIMIT_IDS,
  PERF_MONITOR_IDS,
  GRAPHICS_LEVEL_IDS,
  GRAPHICS_PRESETS,
  GRAPHICS_SECTION_IDS,
  GRAPHICS_SECTIONS,
  SET_LEVEL_IDS,
  SETTING_RANGES,
  TOUCH_CONTROL_MODES,
  isLevelId,
  isVenueId,
  type BooleanSettingKey,
  type GraphicsPicks,
  type NumericSettingKey,
  type Settings,
} from '../config';
import { sanitizeBodies } from '../game/body';
import { sanitizeHitStyles } from '../character/hitCast';
import { clamp } from '../core/mathx';

const KEY = 'courtfeel.settings.v1';

/** every boolean setting (a Record so that adding one to Settings without listing it here fails to compile) */
const BOOLEAN_SETTINGS: Record<BooleanSettingKey, true> = {
  invertY: true,
  autoSprint: true,
  womenNet: true,
  slowmoAssist: true,
  setSlowmo: true,
  autoJumpSet: true,
  autoHelp: true,
  flashbackTip: true,
  setRing: true,
  setArc: true,
  keepSetPick: true,
  hitterSpots: true,
  landingMarker: true,
  runUpGuide: true,
  spikeCollar: true,
  replays: true,
  firstPerson: true,
  keyHints: true,
  usageStats: true,
};

/** the keys each validator in sanitizeSettings handles (exported for the coverage test) */
export const VALIDATED_KEYS: readonly (keyof Settings)[] = [
  ...(Object.keys(SETTING_RANGES) as NumericSettingKey[]),
  ...(Object.keys(BOOLEAN_SETTINGS) as BooleanSettingKey[]),
  'touchControls',
  'bodies',
  'hand',
  'hitStyles',
  'setLevel',
  'level',
  'venue',
  'graphics',
  'fpsLimit',
  'bestOf',
  'perfMonitor',
];

/** does the OS ask for reduced motion? (false where matchMedia is unavailable) */
export function systemPrefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** first-visit defaults: a player whose OS asks for reduced motion starts without camera shake and automatic replays */
export function defaultSettings(prefersReducedMotion = false): Settings {
  // fresh maps: the player's custom bodies, graphics picks and ways of hitting are edited in place, never the shared default
  const s = { ...DEFAULT_SETTINGS, bodies: {}, graphics: { ...DEFAULT_SETTINGS.graphics }, hitStyles: {} };
  if (prefersReducedMotion) {
    s.shake = 0;
    s.replays = false;
  }
  return s;
}

/**
 * The choice in each section of the picture, each only one it offers; always a fresh object. Up to 0.3.0
 * a level was stored by its name (or `auto`, which is gone).
 */
function sanitizeGraphics(raw: unknown, defaults: GraphicsPicks): GraphicsPicks {
  const level = GRAPHICS_LEVEL_IDS.find((l) => l === raw);
  if (level) return { ...GRAPHICS_PRESETS[level] };
  const out = { ...defaults };
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const id of GRAPHICS_SECTION_IDS) {
    const option = Object.keys(GRAPHICS_SECTIONS[id].options).find((o) => o === src[id]);
    if (option) Object.assign(out, { [id]: option });
  }
  return out;
}

/**
 * Stored settings are untrusted: another build may have saved a field with a different type
 * or range, or the storage was edited by hand. A stored value is kept only if it has the
 * right type (numbers must be finite and are clamped to the slider range, choices must be a
 * known option); anything else falls back to the default. Unknown keys are dropped.
 */
export function sanitizeSettings(raw: unknown, defaults: Settings = DEFAULT_SETTINGS): Settings {
  // custom bodies, graphics picks and ways of hitting: known ones only, always a fresh object (never the shared default)
  const valid = !!raw && typeof raw === 'object' && !Array.isArray(raw);
  const own = (valid ? raw : {}) as Record<string, unknown>;
  const out: Settings = {
    ...defaults,
    bodies: sanitizeBodies(own.bodies),
    graphics: sanitizeGraphics(own.graphics, defaults.graphics),
    hitStyles: sanitizeHitStyles(own.hitStyles),
  };
  if (!valid) return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(SETTING_RANGES) as NumericSettingKey[]) {
    const v = src[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const r = SETTING_RANGES[key];
    out[key] = clamp(v, r.min, r.max);
  }
  for (const key of Object.keys(BOOLEAN_SETTINGS) as BooleanSettingKey[]) {
    const v = src[key];
    if (typeof v === 'boolean') out[key] = v;
  }
  const tc = src.touchControls;
  if (TOUCH_CONTROL_MODES.includes(tc as Settings['touchControls'])) out.touchControls = tc as Settings['touchControls'];
  if (src.hand === 'left' || src.hand === 'right') out.hand = src.hand;
  if (SET_LEVEL_IDS.includes(src.setLevel as Settings['setLevel'])) out.setLevel = src.setLevel as Settings['setLevel'];
  if (isLevelId(src.level)) out.level = src.level;
  if (isVenueId(src.venue)) out.venue = src.venue;
  if (FPS_LIMIT_IDS.includes(src.fpsLimit as Settings['fpsLimit'])) out.fpsLimit = src.fpsLimit as Settings['fpsLimit'];
  if (BEST_OF.includes(src.bestOf as Settings['bestOf'])) out.bestOf = src.bestOf as Settings['bestOf'];
  if (PERF_MONITOR_IDS.includes(src.perfMonitor as Settings['perfMonitor'])) out.perfMonitor = src.perfMonitor as Settings['perfMonitor'];
  // Each switch does one thing (2026-11-18). A setting that used to come with another one keeps,
  // until the player changes it, what they had chosen for that one: aim assist moved your set's
  // footwork, Set ring and bar showed who your set goes to, Landing marker showed the run-up spot,
  // Hints the spike's timing collar
  if (src.setAimAssist === undefined) out.setAimAssist = out.aimAssist;
  if (src.setArc === undefined) out.setArc = out.setRing;
  if (src.runUpGuide === undefined) out.runUpGuide = out.landingMarker;
  if (src.spikeCollar === undefined && typeof src.showHints === 'boolean') out.spikeCollar = src.showHints;
  return out;
}

/**
 * Settings › Reset to defaults: every group, in place. The athlete is not touched, and usage stats that
 * were switched off stay off: a reset must not start sending again.
 */
export function resetSettings(s: Settings, defaults: Settings): void {
  Object.assign(s, { ...defaults, bodies: s.bodies, hand: s.hand, hitStyles: s.hitStyles, usageStats: s.usageStats });
}

export function loadSettings(prefersReducedMotion = systemPrefersReducedMotion()): Settings {
  const defaults = defaultSettings(prefersReducedMotion);
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitizeSettings(JSON.parse(raw), defaults);
  } catch {
    /* private mode / blocked storage / unparseable JSON: fall back to defaults */
  }
  return defaults;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
