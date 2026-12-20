import { afterEach, describe, expect, it, vi } from 'vitest';
import { Emitter } from '../src/core/events';
import { Effects } from '../src/fx/effects';
import type { GameEvents } from '../src/game/gameEvents';
import type { Outcome } from '../src/game/judge';

/**
 * The referee's whistle comes a moment after the call (`Effects`, on `outcome`), on the page's clock.
 * One still to come as the game goes back (#62) belongs to the moment you left, and is not heard.
 */
function effects() {
  const events = new Emitter<GameEvents>();
  const whistle = vi.fn();
  const fx = Object.assign(Object.create(Effects.prototype) as object, {
    g: { events, modeId: 'rally' },
    audio: { whistle },
    whistles: new Set(),
    replaying: false,
    replay: { rewind: () => {} },
    attempts: { reset: () => {} },
    trail: { intensity: 0, fade: () => {} },
  }) as unknown as Effects;
  (fx as unknown as { wire(): void }).wire();
  return { events, whistle };
}

const call = { kind: 'in', side: -1 } as Outcome;

describe('the whistle and the flashback (#62)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a rally called is whistled a moment later', () => {
    vi.useFakeTimers();
    const { events, whistle } = effects();
    events.emit('outcome', call);
    vi.advanceTimersByTime(1000);
    expect(whistle).toHaveBeenCalledTimes(1);
  });

  it('a whistle still to come when the game goes back never blows', () => {
    vi.useFakeTimers();
    const { events, whistle } = effects();
    events.emit('outcome', call);
    vi.advanceTimersByTime(100);
    events.emit('flashback', { t: 3 });
    vi.advanceTimersByTime(1000);
    expect(whistle).not.toHaveBeenCalled();
    // (the next rally's call is whistled as ever)
    events.emit('outcome', call);
    vi.advanceTimersByTime(1000);
    expect(whistle).toHaveBeenCalledTimes(1);
  });
});
