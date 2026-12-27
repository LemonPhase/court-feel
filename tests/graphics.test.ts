import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  GRAPHICS_LEVEL_IDS,
  GRAPHICS_LEVEL_LABELS,
  GRAPHICS_PRESETS,
  GRAPHICS_SECTION_IDS,
  GRAPHICS_SECTIONS,
  QUALITY,
  type GraphicsPicks,
} from '../src/config';
import { pictureOf, pixelRatioFor, presetOf } from '../src/core/graphics';

// The picture is the player's pick, section by section, as in other games: a level fills in every section
// at once. Nothing changes it behind their back.

const pictures = GRAPHICS_LEVEL_IDS.map((id) => pictureOf(GRAPHICS_PRESETS[id]));

describe('a graphics level is a preset of the sections', () => {
  it('the picks of each level read as that level, and no two levels are the same picks', () => {
    for (const id of GRAPHICS_LEVEL_IDS) expect(presetOf(GRAPHICS_PRESETS[id])).toBe(id);
    expect(new Set(GRAPHICS_LEVEL_IDS.map((id) => GRAPHICS_LEVEL_LABELS[id])).size).toBe(GRAPHICS_LEVEL_IDS.length);
  });

  it('one section changed is Custom, and changed back is the level again', () => {
    for (const id of GRAPHICS_LEVEL_IDS)
      for (const section of GRAPHICS_SECTION_IDS)
        for (const option of Object.keys(GRAPHICS_SECTIONS[section].options)) {
          const picks = { ...GRAPHICS_PRESETS[id], [section]: option } as GraphicsPicks;
          if (option === GRAPHICS_PRESETS[id][section]) expect(presetOf(picks)).toBe(id);
          // Medium's shadows are High's: a section can turn one level into another, never into the same one
          else expect(presetOf(picks)).not.toBe(id);
        }
    expect(presetOf({ ...GRAPHICS_PRESETS.high, floor: 'veryLow' })).toBe('custom');
  });

  it('every section picked by hand as a level has it is that level', () => {
    const picks = { ...GRAPHICS_PRESETS.veryHigh } as GraphicsPicks;
    for (const section of GRAPHICS_SECTION_IDS) Object.assign(picks, { [section]: GRAPHICS_PRESETS.low[section] });
    expect(presetOf(picks)).toBe('low');
  });

  it('the first visit starts at High, the level every device had before there was a setting', () => {
    expect(presetOf(DEFAULT_SETTINGS.graphics)).toBe('high');
    expect(DEFAULT_SETTINGS.graphics).not.toBe(GRAPHICS_PRESETS.high);
  });
});

describe('what the picks draw', () => {
  it('a section changes only its own part of the picture', () => {
    const high = pictureOf(GRAPHICS_PRESETS.high);
    expect(pictureOf({ ...GRAPHICS_PRESETS.high, floor: 'veryLow' })).toEqual({ ...high, floorSurface: 'flat', boards: false, mirror: 0 });
    expect(pictureOf({ ...GRAPHICS_PRESETS.high, resolution: 'full' })).toEqual({ ...high, pixelRatio: 3 });
    const owned = GRAPHICS_SECTION_IDS.flatMap((id) => Object.keys(Object.values(GRAPHICS_SECTIONS[id].options)[0].draws));
    expect(new Set(owned).size).toBe(owned.length);
    expect([...owned].sort()).toEqual(Object.keys(high).sort());
  });

  it('a section offers no two choices that draw the same', () => {
    for (const id of GRAPHICS_SECTION_IDS) {
      const all = Object.values(GRAPHICS_SECTIONS[id].options);
      expect(new Set(all.map((o) => JSON.stringify(o.draws))).size).toBe(all.length);
      expect(new Set(all.map((o) => o.label)).size).toBe(all.length);
    }
  });

  it('each level draws at least as much as the one below it, and something more', () => {
    for (let i = 1; i < pictures.length; i++) {
      const [a, b] = [pictures[i - 1], pictures[i]];
      const how = ['flat', 'plain', 'full'];
      for (const k of ['venueSurface', 'floorSurface', 'bodySurface'] as const)
        expect(how.indexOf(b[k])).toBeGreaterThanOrEqual(how.indexOf(a[k]));
      for (const k of ['pixelRatio', 'shadowMap', 'mirror', 'bodyDetail', 'seats', 'props', 'boards', 'bloom'] as const)
        expect(Number(b[k])).toBeGreaterThanOrEqual(Number(a[k]));
      if (a.crowd === 'fans') expect(b.crowd).toBe('fans');
      expect(b).not.toEqual(a);
    }
  });

  it('a lower level draws less detail, not a softer picture: only Very high is sharper than the rest', () => {
    const [sharpest, ...rest] = [...pictures].reverse();
    for (const q of rest) expect(q.pixelRatio).toBe(1.5);
    expect(sharpest.pixelRatio).toBeGreaterThan(1.5);
  });

  it('the court lines are drawn at every level: MSAA is always on (without it a 5 cm line far away drops out)', () => {
    expect(QUALITY.msaa).toBe(4);
  });

  it('every number is one a phone GPU can draw', () => {
    for (const q of pictures) {
      // a phone screen has 3 pixels per CSS pixel; under half a pixel the court is mush
      expect(q.pixelRatio).toBeGreaterThanOrEqual(0.5);
      expect(q.pixelRatio).toBeLessThanOrEqual(3);
      // a power of two every WebGL 2 phone can hold (MAX_TEXTURE_SIZE is at least 4096 there)
      expect(Math.log2(q.shadowMap) % 1).toBe(0);
      expect(q.shadowMap).toBeGreaterThanOrEqual(512);
      expect(q.shadowMap).toBeLessThanOrEqual(4096);
      expect(q.mirror).toBeGreaterThanOrEqual(0);
      expect(q.mirror).toBeLessThanOrEqual(1);
    }
  });
});

describe('how many pixels a level draws', () => {
  const veryHigh = pictureOf(GRAPHICS_PRESETS.veryHigh);
  const high = pictureOf(GRAPHICS_PRESETS.high);

  it("Very high draws a phone's own pixels (844x390 at 3x is 2532x1170)", () => {
    expect(pixelRatioFor(veryHigh, 3, 844, 390)).toBe(3);
    expect(pixelRatioFor(veryHigh, 3, 932, 430)).toBe(3);
  });

  it('no level draws more pixels than the screen has', () => {
    for (const q of pictures) expect(pixelRatioFor(q, 1, 1280, 720)).toBeLessThanOrEqual(1);
    expect(pixelRatioFor(high, 1.25, 1536, 864)).toBe(1.25);
  });

  it('no level draws a buffer over a 4K frame (a desktop at 2x with a large window)', () => {
    const r = pixelRatioFor(veryHigh, 2, 2560, 1440);
    expect(r).toBeLessThan(2);
    expect(2560 * r * 1440 * r).toBeLessThanOrEqual(QUALITY.maxPixels + 1);
    // High on a 1080p screen is untouched
    expect(pixelRatioFor(high, 1, 1920, 1080)).toBe(1);
  });
});
