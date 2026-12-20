import { describe, expect, it } from 'vitest';
import { RewindFingers } from '../src/ui/touchControls';

/** the slider's buttons are on the right, past x = 500 */
function hands(rewinding = true, rewindReady = false) {
  const touched: [number, number][] = [];
  const down = new Set<string>();
  const input = { mouseDX: 0, down: (k: string) => void down.add(k), up: (k: string) => void down.delete(k) };
  const g = {
    rewinding,
    rewindReady,
    touchRewind: (x: number, y: number) => {
      touched.push([x, y]);
      return x > 500;
    },
  };
  return { fingers: new RewindFingers(g, input), g, input, down, touched };
}

describe('the rewind slider under your thumbs (#62)', () => {
  it('a finger anywhere drags the tape, as the held mouse does', () => {
    const { fingers, input, down, touched } = hands();
    expect(fingers.down(1, 400, 120)).toBe(true);
    expect(touched).toEqual([[400, 120]]);
    expect(down.has('Mouse0')).toBe(true);
    fingers.move(1, 380);
    fingers.move(1, 350);
    expect(input.mouseDX).toBe(-50);
    expect(fingers.up(1)).toBe(true);
    expect(down.has('Mouse0')).toBe(false);
  });

  it('once the moment is picked the fingers are for the play again', () => {
    const { fingers, g } = hands();
    g.rewindReady = true;
    expect(fingers.down(1, 400, 120)).toBe(false);
    expect(fingers.move(1, 380)).toBe(false);
  });

  it('with the slider shut it takes no finger', () => {
    expect(hands(false).fingers.down(1, 400, 120)).toBe(false);
  });

  it('a finger still down when the controls let go leaves no button held', () => {
    const { fingers, down } = hands();
    fingers.down(1, 400, 120);
    fingers.down(2, 100, 120);
    fingers.clear();
    expect(down.size).toBe(0);
  });

  it('a thumb on one of its buttons presses that button only: left on PLAY through the wait, it holds nothing of the play', () => {
    const { fingers, g, input, down, touched } = hands();
    expect(fingers.down(1, 600, 700)).toBe(true);
    expect(touched).toEqual([[600, 700]]);
    expect(down.has('Mouse0')).toBe(false);
    // PLAY: the slider waits for your hands, and the thumb is still there (a slip moves no tape)
    g.rewindReady = true;
    expect(fingers.move(1, 610)).toBe(true);
    expect(input.mouseDX).toBe(0);
    expect(down.size).toBe(0);
    expect(fingers.up(1)).toBe(true);
    expect(down.size).toBe(0);
  });

  it('a finger on the track lets go of the tape when it lifts, though a thumb is still on a button', () => {
    const { fingers, input, down } = hands();
    fingers.down(1, 600, 700);
    fingers.down(2, 300, 700);
    expect(down.has('Mouse0')).toBe(true);
    fingers.move(1, 650);
    fingers.move(2, 280);
    expect(input.mouseDX).toBe(-20);
    fingers.up(2);
    expect(down.has('Mouse0')).toBe(false);
  });
});
