import { describe, expect, it } from 'vitest';
import { HIT_DEFAULTS, HIT_STYLES, POSITIONS, hitRole, type PositionId } from '../src/config';
import { castHitStyle, sanitizeHitStyles, yourHitStyle } from '../src/character/hitCast';
import { sanitizeSettings } from '../src/app/settings';

const POS = Object.keys(POSITIONS) as PositionId[];

describe('who hits how (HIT_STYLES)', () => {
  it('until you pick, you hit as the one for your position and hand', () => {
    const after = (pos: PositionId, hand: 'left' | 'right') => yourHitStyle(pos, hand, {}).after;
    expect(after('OH', 'right')).toBe('Yuki Ishikawa');
    expect(after('OH', 'left')).toBe('Alessandro Michieletto');
    expect(after('MB', 'right')).toBe('Max Holt');
    expect(after('MB', 'left')).toBe('Max Holt');
    expect(after('OPP', 'right')).toBe('Darlan Souza');
    expect(after('OPP', 'left')).toBe('Yuji Nishida');
    for (const [pos, hands] of Object.entries(HIT_DEFAULTS))
      for (const id of Object.values(hands)) expect(HIT_STYLES[pos as 'OH'].some((s) => s.id === id)).toBe(true);
  });

  it('either hand can have any of the five of its position, each position its own pick', () => {
    for (const pos of POS)
      for (const s of HIT_STYLES[hitRole(pos)])
        for (const hand of ['left', 'right'] as const) expect(yourHitStyle(pos, hand, { [pos]: s.id })).toBe(s);
    expect(yourHitStyle('MB', 'right', { OH: 'loose' }).id).toBe('glide');
  });

  it('everyone else keeps one way for the whole game, the hitters of a position all different, and the next game is dealt anew', () => {
    const seen = new Set<string>();
    for (let game = 0; game < 40; game++) {
      const cast = [0, 1, 2, 3].map((n) => castHitStyle('OH', n, game).id);
      expect(cast).toEqual([0, 1, 2, 3].map((n) => castHitStyle('OH', n, game).id));
      expect(new Set(cast).size).toBe(4);
      seen.add(cast.join());
    }
    expect(seen.size).toBeGreaterThan(20);
    // and every one of the five turns up first
    expect(new Set([...seen].map((c) => c.split(',')[0])).size).toBe(5);
  });

  it('a saved pick is kept; one that position does not have, or nonsense, is dropped', () => {
    expect(sanitizeHitStyles({ OH: 'loose', MB: 'loose', OPP: 7, S: 'bow', X: 'bow' })).toEqual({ OH: 'loose', S: 'bow' });
    for (const raw of [null, 'bow', 3, []]) expect(sanitizeHitStyles(raw)).toEqual({});
    const a = sanitizeSettings({ hitStyles: { OPP: 'windmill' } });
    expect(a.hitStyles).toEqual({ OPP: 'windmill' });
    // never the shared default's own map
    expect(sanitizeSettings({}).hitStyles).not.toBe(sanitizeSettings({}).hitStyles);
  });
});
