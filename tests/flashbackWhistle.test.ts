import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Emitter } from '../src/core/events';
import { Effects } from '../src/fx/effects';
import type { GameEvents } from '../src/game/gameEvents';
import type { Outcome } from '../src/game/judge';

/** a mark on the floor, not showing */
function mark(): THREE.Mesh {
  const m = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial());
  m.visible = false;
  return m;
}

/**
 * The referee's whistle comes a moment after the call (`Effects`, on `outcome`), on the page's clock.
 * One still to come as the game goes back (#62) belongs to the moment you left, and is not heard.
 * The marks a ball left on the floor (`FX.crackLife`) belong to it too, and are not seen.
 */
function effects() {
  const events = new Emitter<GameEvents>();
  const whistle = vi.fn();
  const fx = Object.assign(Object.create(Effects.prototype) as object, {
    g: { events, modeId: 'rally' },
    audio: { whistle, stopCelebration: () => {} },
    whistles: new Set(),
    celebrations: new Set(),
    replaying: false,
    replay: { rewind: () => {} },
    attempts: { reset: () => {} },
    trail: { intensity: 0, fade: () => {} },
    // (the floor's marks: four cracks, four shock rings, none showing, as the page has them)
    decals: Array.from({ length: 4 }, () => ({ mesh: mark(), t: 1e9 })),
    decalNext: 0,
    rings: Array.from({ length: 4 }, () => ({ mesh: mark(), t: 1, dur: 0.4, size: 3, strength: 0 })),
  }) as unknown as Effects;
  (fx as unknown as { wire(): void }).wire();
  return { events, whistle, fx: fx as unknown as Floor };
}

/** the floor's marks, as `Effects` keeps them */
interface Floor {
  decals: { mesh: THREE.Mesh }[];
  rings: { mesh: THREE.Mesh }[];
  crack(x: number, z: number, scale: number): void;
  shockwave(x: number, z: number, size: number, strength: number, perfect: boolean): void;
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

describe('the floor and the flashback (#62)', () => {
  it('a crack and a shock ring from the moment you left are gone once you are back: the ball has not landed yet', () => {
    const { events, fx } = effects();
    // a Perfect spike lands: it cracks the floor and rings out
    fx.crack(2, -6, 1);
    fx.shockwave(2, -6, 3, 1, true);
    const shown = () => [...fx.decals, ...fx.rings].filter((m) => m.mesh.visible).length;
    expect(shown()).toBe(2);
    events.emit('flashback', { t: 3 });
    expect(shown()).toBe(0);
  });
});
