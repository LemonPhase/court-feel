import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, HELP_LEVEL_IDS, HELP_LEVELS, SET_LEVEL_IDS, type HelpPreset, type Settings } from '../src/config';
import { applyHelpLevel, helpLevelOf, suggestHelpLevel } from '../src/core/helpLevel';

const fresh = (): Settings => ({ ...DEFAULT_SETTINGS, bodies: {} });
const KEYS = Object.keys(HELP_LEVELS.novice) as (keyof HelpPreset)[];

describe('the help levels: one pick sets every assist', () => {
  it('each level sets every assist it covers, and reads back as that level', () => {
    for (const id of HELP_LEVEL_IDS) {
      const s = fresh();
      applyHelpLevel(s, id);
      expect(helpLevelOf(s)).toBe(id);
    }
  });

  it('a player who changes one assist after picking is Custom', () => {
    const s = fresh();
    applyHelpLevel(s, 'novice');
    s.aimAssist = 0.3;
    expect(helpLevelOf(s)).toBe('custom');
  });

  it('a fresh player has no level picked yet: neither Custom nor a level, and nothing is suggested', () => {
    expect(helpLevelOf(fresh())).toBe('unset');
    expect(suggestHelpLevel('unset', { clean: 0, firstTry: 0 })).toBeNull();
    expect(suggestHelpLevel('unset', { clean: 2, firstTry: 2 })).toBeNull();
  });

  it('changing one assist from the fresh settings is Custom', () => {
    const s = fresh();
    s.aimAssist = 0.3;
    expect(helpLevelOf(s)).toBe('custom');
  });

  it('the run help stays off for a fresh player', () => {
    expect(DEFAULT_SETTINGS.approachAssist).toBe(0);
  });

  it('a level covers hitting and setting alike', () => {
    for (const k of [
      'approachAssist',
      'aimAssist',
      'runUpGuide',
      'slowmoAssist',
      'setLevel',
      'setAimAssist',
      'autoJumpSet',
      'autoHelp',
    ] as const)
      expect(KEYS).toContain(k);
  });

  it('a level leaves what is not help alone: the view, the sound, the hand', () => {
    const s = fresh();
    s.firstPerson = true;
    s.volume = 0.3;
    s.hand = 'left';
    applyHelpLevel(s, 'beginner');
    expect([s.firstPerson, s.volume, s.hand]).toEqual([true, 0.3, 'left']);
  });

  it('a beginner: the game runs the whole approach; an expert gets no help at all', () => {
    const n = HELP_LEVELS.beginner;
    expect([n.approachAssist, n.runUpGuide, n.slowmoAssist]).toEqual([1, true, true]);
    const e = HELP_LEVELS.expert;
    expect([e.approachAssist, e.aimAssist, e.setAimAssist]).toEqual([0, 0, 0]);
    for (const k of KEYS) if (typeof e[k] === 'boolean') expect(e[k], k).toBe(false);
    expect(e.setLevel).toBe('hard');
  });

  it('each level gives less help than the one before it, never more', () => {
    for (let i = 1; i < HELP_LEVEL_IDS.length; i++) {
      const a = HELP_LEVELS[HELP_LEVEL_IDS[i - 1]];
      const b = HELP_LEVELS[HELP_LEVEL_IDS[i]];
      for (const k of KEYS) {
        const x = a[k];
        const y = b[k];
        if (typeof x === 'number') expect(y as number, k).toBeLessThanOrEqual(x);
        else if (typeof x === 'boolean') expect(y && !x, k).toBe(false);
        else expect(SET_LEVEL_IDS.indexOf(y as never), k).toBeGreaterThanOrEqual(SET_LEVEL_IDS.indexOf(x as never));
      }
    }
  });

  it('advanced, the last before expert: no slow-mo, no run help or run-up marks, hard sets with the ring, auto jump set and help call, aim and set aim at 30%', () => {
    const x = HELP_LEVELS.advanced;
    expect(HELP_LEVEL_IDS.indexOf('advanced')).toBe(HELP_LEVEL_IDS.indexOf('expert') - 1);
    expect([x.slowmoAssist, x.setSlowmo]).toEqual([false, false]);
    expect([x.approachAssist, x.runUpGuide]).toEqual([0, false]);
    expect([x.setLevel, x.setRing, x.autoJumpSet, x.autoHelp]).toEqual(['hard', true, true, true]);
    expect([x.aimAssist, x.setAimAssist]).toEqual([0.3, 0.3]);
  });

  it('keep my pick is on by default, and no level turns it off', () => {
    expect(DEFAULT_SETTINGS.keepSetPick).toBe(true);
    for (const id of HELP_LEVEL_IDS) {
      const s = fresh();
      applyHelpLevel(s, id);
      expect(s.keepSetPick, id).toBe(true);
    }
  });

  it('a novice gets the game as it comes, with a medium hand on the run', () => {
    const s = fresh();
    applyHelpLevel(s, 'novice');
    for (const k of KEYS) if (k !== 'approachAssist') expect(s[k], k).toEqual(DEFAULT_SETTINGS[k]);
    expect(s.approachAssist).toBeGreaterThan(0);
  });
});

describe('the end of the lesson suggests a level only when the reps alone say so', () => {
  it('both reps alone clean at the first try: one level less help', () => {
    expect(suggestHelpLevel('novice', { clean: 2, firstTry: 2 })).toBe('intermediate');
    expect(suggestHelpLevel('beginner', { clean: 2, firstTry: 2 })).toBe('novice');
  });

  it('no clean hit alone: one level more help', () => {
    expect(suggestHelpLevel('novice', { clean: 0, firstTry: 0 })).toBe('beginner');
    expect(suggestHelpLevel('expert', { clean: 0, firstTry: 0 })).toBe('advanced');
    expect(suggestHelpLevel('advanced', { clean: 0, firstTry: 0 })).toBe('intermediate');
  });

  it('anything in between: nothing to suggest', () => {
    expect(suggestHelpLevel('novice', { clean: 2, firstTry: 1 })).toBeNull();
    expect(suggestHelpLevel('novice', { clean: 1, firstTry: 1 })).toBeNull();
  });

  it('nothing past the ends, and nothing for a player who set their own assists', () => {
    expect(suggestHelpLevel('expert', { clean: 2, firstTry: 2 })).toBeNull();
    expect(suggestHelpLevel('beginner', { clean: 0, firstTry: 0 })).toBeNull();
    expect(suggestHelpLevel('custom', { clean: 0, firstTry: 0 })).toBeNull();
  });
});
