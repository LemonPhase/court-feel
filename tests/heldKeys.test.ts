import { describe, expect, it } from 'vitest';
import { heldKeys, heldMask, onAPhone } from '../src/app/heldKeys';
import { idleIntent } from '../src/game/intent';

const moving = (moveX: number, moveZ: number, yaw = 0, sprint = false) => ({ ...idleIntent(), moveX, moveZ, yaw, sprint });

describe('what you were holding, shown before the slider puts you back (#62)', () => {
  it('walking at the net is W, whichever way you look it is the key for that way', () => {
    expect(heldKeys(heldMask(moving(0, -1), false))).toEqual(['KeyW']);
    // looking along the net to the right (+x), walking the same way
    expect(heldKeys(heldMask(moving(1, 0, -Math.PI / 2), false))).toEqual(['KeyW']);
    expect(heldKeys(heldMask(moving(1, 0), false))).toEqual(['KeyD']);
  });

  it('a diagonal is two keys', () => {
    expect(heldKeys(heldMask(moving(-0.71, -0.71), false))).toEqual(['KeyW', 'KeyA']);
  });

  it('Shift is asked for only when it is Shift that makes you run', () => {
    expect(heldKeys(heldMask(moving(0, -1, 0, true), false))).toEqual(['KeyW', 'ShiftLeft']);
    expect(heldKeys(heldMask(moving(0, -1, 0, true), true))).toEqual(['KeyW']);
    expect(heldKeys(heldMask(moving(0, 0, 0, true), false))).toEqual([]);
  });

  it('a spike wound up is the mouse button', () => {
    expect(heldKeys(heldMask({ ...idleIntent(), held: ['attack'] }, false))).toEqual(['Mouse0']);
  });

  it('a phone has one stick, so the directions are one thing to hold', () => {
    expect(onAPhone(['KeyW', 'KeyA', 'ShiftLeft', 'Mouse0'])).toEqual([
      { label: 'stick ↖ out', keys: ['KeyW', 'KeyA', 'ShiftLeft'] },
      { label: null, keys: ['Mouse0'] },
    ]);
    expect(onAPhone(['KeyD'])).toEqual([{ label: 'stick →', keys: ['KeyD'] }]);
    expect(onAPhone([])).toEqual([]);
  });
});
