import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, GRAPHICS_LEVEL_IDS, GRAPHICS_PRESETS, isPositionId, SETTING_RANGES, VENUE_IDS, VENUES } from '../src/config';
import { parseLaunchParams, parseVenueParam } from '../src/app/launch';
import { defaultSettings, loadSettings, resetSettings, sanitizeSettings, VALIDATED_KEYS } from '../src/app/settings';
import { isModeId } from '../src/game/modes/mode';

describe('Reset to defaults', () => {
  it('puts the settings back and leaves the athlete as they are', () => {
    const s = {
      ...defaultSettings(),
      fov: 95,
      invertY: true,
      hand: 'left' as const,
      hitStyles: { OPP: 'windmill' },
      bodies: { MB: { height: 2.1, jump: 0.8, power: 1 } },
    };
    resetSettings(s, defaultSettings());
    expect(s).toEqual({
      ...defaultSettings(),
      hand: 'left',
      hitStyles: { OPP: 'windmill' },
      bodies: { MB: { height: 2.1, jump: 0.8, power: 1 } },
    });
  });

  it('never turns the usage stats back on for a player who switched them off', () => {
    const s = { ...defaultSettings(), usageStats: false };
    resetSettings(s, defaultSettings());
    expect(s.usageStats).toBe(false);
  });
});

describe('stored settings are validated', () => {
  it('every setting has a validator, and every default lies inside its slider range', () => {
    expect([...VALIDATED_KEYS].sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    for (const [key, r] of Object.entries(SETTING_RANGES)) {
      const v = DEFAULT_SETTINGS[key as keyof typeof SETTING_RANGES];
      expect(v, key).toBeGreaterThanOrEqual(r.min);
      expect(v, key).toBeLessThanOrEqual(r.max);
    }
  });

  it('keeps well-formed values', () => {
    const s = sanitizeSettings({ fov: 90, invertY: true, volume: 0.3, touchControls: 'off' });
    expect(s.fov).toBe(90);
    expect(s.invertY).toBe(true);
    expect(s.volume).toBe(0.3);
    expect(s.touchControls).toBe('off');
  });

  it('falls back to the default for a value of the wrong type (a renamed or retyped setting from another build)', () => {
    const s = sanitizeSettings({ fov: 'wide', volume: null, invertY: 'yes', touchControls: 'sometimes', sensitivity: NaN });
    expect(s.fov).toBe(DEFAULT_SETTINGS.fov);
    expect(s.volume).toBe(DEFAULT_SETTINGS.volume);
    expect(s.invertY).toBe(DEFAULT_SETTINGS.invertY);
    expect(s.touchControls).toBe(DEFAULT_SETTINGS.touchControls);
    expect(s.sensitivity).toBe(DEFAULT_SETTINGS.sensitivity);
  });

  it('clamps numbers to the slider range and drops unknown keys', () => {
    const s = sanitizeSettings({ sensitivity: -5, fov: 500, legacyOption: 1 });
    expect(s.sensitivity).toBe(SETTING_RANGES.sensitivity.min);
    expect(s.fov).toBe(SETTING_RANGES.fov.max);
    expect(s).not.toHaveProperty('legacyOption');
  });

  it('custom bodies are validated and always a fresh object (editing one never changes the shared default)', () => {
    const s = sanitizeSettings({ bodies: { OH: { height: 2.0, jump: 0.9, power: 1.1 }, XX: { height: 2 }, MB: 'tall' } });
    expect(Object.keys(s.bodies)).toEqual(['OH']);
    expect(s.bodies.OH?.height).toBe(2.0);
    expect(sanitizeSettings({ bodies: { OH: { height: 9 } } }).bodies.OH?.height).toBeLessThanOrEqual(2.2);
    for (const raw of [null, {}, { bodies: 'x' }]) {
      const fresh = sanitizeSettings(raw);
      expect(fresh.bodies).toEqual({});
      expect(fresh.bodies).not.toBe(DEFAULT_SETTINGS.bodies);
    }
    expect(defaultSettings(true).bodies).not.toBe(DEFAULT_SETTINGS.bodies);
  });

  it('each switch does one thing: a setting split off another keeps what the player had chosen for that one', () => {
    // saved before the split: aim assist moved the set's footwork, the set ring and bar showed the
    // set's arc, the landing marker the run-up spot, the hints the spike's timing collar
    const old = sanitizeSettings({ aimAssist: 0.2, setRing: false, landingMarker: false, showHints: false });
    expect(old.setAimAssist).toBe(0.2);
    expect(old.setArc).toBe(false);
    expect(old.runUpGuide).toBe(false);
    expect(old.spikeCollar).toBe(false);
    // once saved, each one is its own
    const now = sanitizeSettings({ aimAssist: 0.2, setAimAssist: 0.9, showHints: false, spikeCollar: true, setRing: false, setArc: true });
    expect(now.setAimAssist).toBe(0.9);
    expect(now.spikeCollar).toBe(true);
    expect(now.setArc).toBe(true);
    // nothing saved: the defaults
    expect(sanitizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('a save from before the sections: a level becomes its picks, Auto (which is gone) and anything unknown the default', () => {
    expect(sanitizeSettings({ fov: 90, volume: 0.3 }).graphics).toEqual(GRAPHICS_PRESETS.high);
    for (const id of GRAPHICS_LEVEL_IDS) expect(sanitizeSettings({ graphics: id }).graphics).toEqual(GRAPHICS_PRESETS[id]);
    for (const g of ['auto', 'ultra', 'toString', 3, null, []])
      expect(sanitizeSettings({ graphics: g }).graphics).toEqual(GRAPHICS_PRESETS.high);
  });

  it('the graphics picks: each section only as a choice it offers, and a known frame rate limit', () => {
    const graphics = { resolution: '1x', venue: 'veryHigh', floor: 'veryLow', players: 7, effects: 'toString', sky: 'low' };
    // Very high draws the venue as High does, so it is not offered; what is not known is the default
    expect(sanitizeSettings({ graphics }).graphics).toEqual({ ...GRAPHICS_PRESETS.high, resolution: '1x', floor: 'veryLow' });
    expect(sanitizeSettings({ fpsLimit: 'unlimited' }).fpsLimit).toBe('unlimited');
    for (const raw of ['90', 60, null, 'toString']) expect(sanitizeSettings({ fpsLimit: raw }).fpsLimit).toBe('60');
    expect(sanitizeSettings({ perfMonitor: 'detailed' }).perfMonitor).toBe('detailed');
    for (const raw of ['on', true, null, 'toString']) expect(sanitizeSettings({ perfMonitor: raw }).perfMonitor).toBe('off');
    // what was saved comes back
    const saved = { ...GRAPHICS_PRESETS.low, players: 'high' as const };
    expect(sanitizeSettings(JSON.parse(JSON.stringify({ graphics: saved }))).graphics).toEqual(saved);
    // never the shared default or a preset itself
    expect(sanitizeSettings({}).graphics).not.toBe(DEFAULT_SETTINGS.graphics);
    expect(sanitizeSettings({ graphics: 'low' }).graphics).not.toBe(GRAPHICS_PRESETS.low);
    expect(defaultSettings().graphics).not.toBe(DEFAULT_SETTINGS.graphics);
  });

  it('a match is one set long until the player picks best of three or five; no other length is kept', () => {
    expect(DEFAULT_SETTINGS.bestOf).toBe(1);
    expect(sanitizeSettings({ bestOf: 3 }).bestOf).toBe(3);
    expect(sanitizeSettings({ bestOf: 5 }).bestOf).toBe(5);
    for (const n of [0, 2, 4, 7, '3', null]) expect(sanitizeSettings({ bestOf: n }).bestOf).toBe(1);
  });

  it('the key hint line starts off, also for a player whose saved settings had it on', () => {
    expect(DEFAULT_SETTINGS.keyHints).toBe(false);
    // saved before 2026-11-22, when the hints were on for everyone
    expect(sanitizeSettings({ showHints: true }).keyHints).toBe(false);
    // a player who turns them on keeps them
    expect(sanitizeSettings({ keyHints: true }).keyHints).toBe(true);
  });

  it('a phone sees about as wide as a monitor: its own field of view, 62°, whatever an old save had', () => {
    // horizontal view (degrees) from a vertical field of view and the screen's aspect
    const across = (fov: number, aspect: number) => (2 * Math.atan(Math.tan(((fov / 2) * Math.PI) / 180) * aspect) * 180) / Math.PI;
    expect(DEFAULT_SETTINGS.touchFov).toBe(62);
    expect(Math.abs(across(DEFAULT_SETTINGS.touchFov, 844 / 390) - across(DEFAULT_SETTINGS.fov, 16 / 9))).toBeLessThan(2);
    // saved before phones had their own: the computer's 72° stays the computer's
    expect(sanitizeSettings({ fov: 72 }).touchFov).toBe(62);
  });

  it('survives garbage: null, arrays, primitives', () => {
    for (const raw of [null, undefined, 42, 'x', [1, 2]]) expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('reduced motion turns shake and automatic replays off for a first visit only', () => {
    const reduced = defaultSettings(true);
    expect(reduced.shake).toBe(0);
    expect(reduced.replays).toBe(false);
    expect(defaultSettings(false)).toEqual(DEFAULT_SETTINGS);
    // a value the player saved wins over the reduced-motion default
    expect(sanitizeSettings({ shake: 0.8 }, reduced).shake).toBe(0.8);
  });
});

describe('loadSettings', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubStorage = (value: string | null) =>
    vi.stubGlobal('localStorage', { getItem: () => value, setItem: () => {} } as unknown as Storage);

  it('unparseable JSON gives the defaults', () => {
    stubStorage('{not json');
    expect(loadSettings(false)).toEqual(DEFAULT_SETTINGS);
  });

  it('sanitises what is stored', () => {
    stubStorage(JSON.stringify({ fov: 'wide', volume: 0.5 }));
    const s = loadSettings(false);
    expect(s.fov).toBe(DEFAULT_SETTINGS.fov);
    expect(s.volume).toBe(0.5);
  });

  it('blocked storage gives the defaults', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(loadSettings(true)).toEqual(defaultSettings(true));
  });
});

describe('quick-start links', () => {
  it('parses a full link', () => {
    expect(parseLaunchParams('?mode=spike&pos=MB&cam=fp&bot=good&hand=left&level=rec&at=2')).toEqual({
      mode: 'spike',
      pos: 'MB',
      at: 2,
      cam: 'fp',
      bot: 'good',
      hand: 'left',
      level: 'rec',
    });
  });

  it('a mistyped position falls back to the outside hitter instead of crashing', () => {
    expect(parseLaunchParams('?mode=spike&pos=OHH')?.pos).toBe('OH');
    expect(parseLaunchParams('?mode=rally')?.pos).toBe('OH');
  });

  it('an unknown mode is no quick start (the menu opens)', () => {
    expect(parseLaunchParams('?mode=spikey&pos=OH')).toBeNull();
    expect(parseLaunchParams('')).toBeNull();
  });

  it('unknown camera, bot, hand, level and place values are ignored', () => {
    expect(parseLaunchParams('?mode=block&cam=drone&bot=godmode&hand=ambi&level=olympic&at=9')).toEqual({
      mode: 'block',
      pos: 'OH',
      at: null,
      cam: null,
      bot: null,
      hand: null,
      level: null,
    });
  });

  it('inherited object keys are not ids', () => {
    for (const k of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(isModeId(k), k).toBe(false);
      expect(isPositionId(k), k).toBe(false);
    }
  });
});

describe('the venue', () => {
  it('a saved venue is kept only if it is one of the venues', () => {
    expect(sanitizeSettings({ venue: 'seaside' }).venue).toBe('seaside');
    expect(sanitizeSettings({ venue: 'moon' }).venue).toBe(DEFAULT_SETTINGS.venue);
    expect(sanitizeSettings({ venue: 3 }).venue).toBe('hall');
  });

  it('a link can ask for a venue, with or without a drill; an unknown one is ignored', () => {
    expect(parseVenueParam('?venue=rooftop')).toBe('rooftop');
    expect(parseVenueParam('?mode=rally&pos=OH&venue=games')).toBe('games');
    expect(parseVenueParam('?venue=toString')).toBeNull();
    expect(parseVenueParam('?mode=spike')).toBeNull();
  });

  it('only the open-air venues have no ceiling, and only the empty gym has no crowd', () => {
    expect(VENUE_IDS.filter((id) => VENUES[id].openSky)).toEqual(['seaside', 'rooftop']);
    expect(VENUE_IDS.filter((id) => VENUES[id].crowdSound === 0)).toEqual(['afterhours']);
  });
});
