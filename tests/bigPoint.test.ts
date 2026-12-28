import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AUDIO, BIG_POINT, MINI_RALLY } from '../src/config';
import { CALLS, callLength, SECOND_WORD, speak } from '../src/audio/announcer';
import { Emitter } from '../src/core/events';
import { Effects } from '../src/fx/effects';
import type { Athlete } from '../src/game/athlete';
import type { Touch } from '../src/game/ballEntity';
import type { ContactEvent } from '../src/game/contact';
import type { GameEvents } from '../src/game/gameEvents';
import type { Outcome, OutcomeKind } from '../src/game/judge';
import type { MiniRally } from '../src/game/modes/miniRally';
import { headlessGame } from './headlessGame';

type Side = 1 | -1;
type Big = GameEvents['bigPoint'];

/** a rally whose touches and calls a test gives by hand, as the simulation gives them; `big`: what was announced */
function rally() {
  const h = headlessGame('rally', 'OH', 5);
  const mode = h.mode as MiniRally;
  const inside = mode as unknown as { phase: string; prepare(): void };
  const big: Big[] = [];
  const emit = h.host.events.emit.bind(h.host.events);
  h.host.events.emit = ((type: keyof GameEvents, payload: never) => {
    if (type === 'bigPoint') big.push(payload as Big);
    emit(type, payload);
  }) as typeof h.host.events.emit;
  const one = (side: Side): Athlete => (side === 1 ? mode.home : mode.away).players.get('MB')!;
  const touch = (side: Side, kind: Touch['kind'], speed = 10, extra: Partial<ContactEvent> = {}): void => {
    if (kind === 'serve') inside.phase = 'serve';
    const athlete = one(side);
    h.sim.ball.lastTouch = { athlete, kind, t: h.sim.simTime, side };
    mode.onContact({ athlete, kind, grade: 'Good', speed, point: new THREE.Vector3(), ...extra } as ContactEvent);
  };
  /** an AI setter's set: on the ball, and reported to no drill */
  const quietSet = (side: Side): void => {
    h.sim.ball.lastTouch = { athlete: one(side), kind: 'set', t: h.sim.simTime, side };
  };
  const down = (side: Side, winner: Side, kind: OutcomeKind = 'in'): void =>
    mode.onOutcome({ kind, side, x: 0, z: 3 * side, winner, netTouch: false });
  return { ...h, big, touch, quietSet, down, prepare: () => inside.prepare() };
}

const HARD = BIG_POINT.spikeSpeed + 1;
const STUFF = BIG_POINT.blockSpeed + 1;

describe('the big points a hall celebrates', () => {
  it('a serve nobody touches is an ace, and so is one the passer shanks', () => {
    const g = rally();
    g.touch(1, 'serve', 20);
    g.down(-1, 1);
    expect(g.big).toEqual([{ kind: 'ace', won: true, speed: 20 }]);
    g.prepare();
    g.touch(-1, 'serve', 25);
    g.touch(1, 'pass');
    g.down(1, -1, 'out');
    expect(g.big[1]).toEqual({ kind: 'ace', won: false, speed: 25 });
  });

  it('a serve they set up and then lose is no ace', () => {
    const g = rally();
    g.touch(1, 'serve');
    g.touch(-1, 'pass');
    g.quietSet(-1);
    g.down(-1, 1);
    expect(g.big).toEqual([]);
  });

  it('an ace is served in: a serve out, or a point the referee gives for a fault, is none', () => {
    const g = rally();
    g.touch(1, 'serve');
    g.down(-1, -1, 'out');
    g.prepare();
    g.touch(-1, 'serve');
    g.touch(1, 'set', 5, { fault: 'lift' });
    expect(g.big).toEqual([]);
  });

  it("a block driven straight down on the hitter's side is a monster block; one that comes off the hands softer is not", () => {
    const g = rally();
    g.touch(1, 'serve');
    g.touch(-1, 'spike', HARD);
    g.touch(1, 'block', STUFF);
    g.down(-1, 1);
    expect(g.big).toEqual([{ kind: 'monsterBlock', won: true, speed: STUFF }]);
    g.prepare();
    g.touch(1, 'serve');
    g.touch(-1, 'spike', HARD);
    g.touch(1, 'block', BIG_POINT.blockSpeed - 1);
    g.down(-1, 1);
    expect(g.big).toHaveLength(1);
  });

  it('a stuff the cover gets a hand to is no monster block: it did not go straight down', () => {
    const g = rally();
    g.touch(1, 'serve');
    g.touch(-1, 'spike', HARD);
    g.touch(1, 'block', STUFF);
    g.touch(-1, 'dig');
    g.down(-1, 1);
    expect(g.big).toEqual([]);
  });

  it('a very hard spike that wins the point clean is a mega spike, dug badly or not; a slower kill is an ordinary one', () => {
    const g = rally();
    g.touch(-1, 'serve');
    g.touch(1, 'spike', HARD);
    g.down(-1, 1);
    expect(g.big).toEqual([{ kind: 'megaSpike', won: true, speed: HARD }]);
    g.prepare();
    g.touch(-1, 'serve');
    g.touch(1, 'spike', HARD);
    g.touch(-1, 'dig');
    g.down(-1, 1, 'out');
    expect(g.big).toHaveLength(2);
    g.prepare();
    g.touch(-1, 'serve');
    g.touch(1, 'spike', BIG_POINT.spikeSpeed - 1);
    g.down(-1, 1);
    expect(g.big).toHaveLength(2);
  });

  it('a hard spike off the block and out is a kill, but no mega spike; nor is one that lands out', () => {
    const g = rally();
    g.touch(-1, 'serve');
    g.touch(1, 'spike', HARD);
    g.touch(-1, 'block', 12);
    g.down(-1, 1, 'out');
    g.prepare();
    g.touch(-1, 'serve');
    g.touch(1, 'spike', HARD);
    g.down(-1, -1, 'out');
    expect(g.big).toEqual([]);
  });
});

describe('the sound of a big point', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** the effects with an audio engine that only notes what it is asked for */
  function hall(bigPointSounds = true) {
    vi.useFakeTimers();
    const events = new Emitter<GameEvents>();
    const audio = { celebrate: vi.fn(), stopCelebration: vi.fn(), whistle: vi.fn() };
    const g = { events, modeId: 'rally', inMenu: false, settings: { bigPointSounds } };
    const fx = Object.assign(Object.create(Effects.prototype) as object, {
      g,
      audio,
      whistles: new Set(),
      celebrations: new Set(),
      replaying: false,
      replay: { rewind: () => {} },
      attempts: { reset: () => {} },
      trail: { intensity: 0, fade: () => {} },
      decals: [],
      rings: [],
    });
    (fx as unknown as { wire(): void }).wire();
    return { events, audio, g };
  }
  const ACE: Big = { kind: 'ace', won: true, speed: 20 };

  it('comes after the referee’s whistle, and is over before the next ball is set up', () => {
    const { events, audio } = hall();
    events.emit('outcome', { kind: 'in', side: -1 } as Outcome);
    events.emit('bigPoint', ACE);
    vi.advanceTimersByTime(AUDIO.bigPoint.delay * 1000 - 1);
    expect(audio.whistle).toHaveBeenCalledTimes(1);
    expect(audio.celebrate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(audio.celebrate).toHaveBeenCalledWith('ace', true);
    expect(AUDIO.bigPoint.delay + AUDIO.bigPoint.longest).toBeLessThanOrEqual(MINI_RALLY.timing.dead);
  });

  it('a rewind takes it back: one still to come never sounds, and one that is sounding stops', () => {
    const { events, audio } = hall();
    events.emit('bigPoint', ACE);
    events.emit('flashback', { t: 3 });
    vi.advanceTimersByTime(3000);
    expect(audio.celebrate).not.toHaveBeenCalled();
    expect(audio.stopCelebration).toHaveBeenCalled();
  });

  it('is silent with the setting off, and once you have left for the menu', () => {
    const off = hall(false);
    off.events.emit('bigPoint', ACE);
    vi.advanceTimersByTime(3000);
    expect(off.audio.celebrate).not.toHaveBeenCalled();
    const left = hall();
    left.events.emit('bigPoint', ACE);
    left.g.inMenu = true;
    vi.advanceTimersByTime(3000);
    expect(left.audio.celebrate).not.toHaveBeenCalled();
  });
});

describe("the announcer's calls", () => {
  const kinds = Object.keys(CALLS) as (keyof typeof CALLS)[];

  it('are whole sounds: every sample a number within range, none silent, the same every time', () => {
    for (const kind of kinds) {
      const said = speak(kind, 16000);
      expect(said.length).toBe(Math.ceil(callLength(kind) * 16000));
      const top = said.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      expect(top, kind).toBeGreaterThan(0.5);
      expect(top, kind).toBeLessThanOrEqual(1);
      expect(speak(kind, 16000)).toEqual(said);
    }
  });

  it('the music lands on the second word: BLOCK and SPIKE open their vowel there', () => {
    for (const kind of ['monsterBlock', 'megaSpike'] as const) {
      let t = 0;
      const vowels = CALLS[kind].flatMap((p) => {
        const at = t;
        t += p.d;
        return p.v === 1 ? [at] : [];
      });
      // the last full vowel is the second word's; the hit is at most a tenth of a second before it
      expect(vowels.at(-1)! - SECOND_WORD[kind], kind).toBeGreaterThanOrEqual(-0.01);
      expect(vowels.at(-1)! - SECOND_WORD[kind], kind).toBeLessThan(0.1);
    }
  });

  it('are over before the speakers fade', () => {
    for (const kind of kinds) expect(callLength(kind), kind).toBeLessThan(AUDIO.bigPoint.longest * 0.8);
  });
});
