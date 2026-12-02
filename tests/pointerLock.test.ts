import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockBrowser, settle, type Answer } from './lockBrowser';

/** Input's pointer-lock bookkeeping against a scripted browser (tests/lockBrowser.ts) */
function browser(answer: () => Answer) {
  const b = lockBrowser(answer);
  const refusals: boolean[] = [];
  b.input.onLockRefused = (fallback) => refusals.push(fallback);
  return { ...b, refusals };
}

afterEach(() => vi.unstubAllGlobals());

describe('pointer lock', () => {
  it('falls back to drag-look when the lock is refused before it ever worked', async () => {
    const b = browser(() => 'refuse');
    b.input.requestLock();
    await settle();
    expect(b.input.dragLook).toBe(true);
    expect(b.input.pointerLocked).toBe(false);
    // the plain retry after the unadjustedMovement attempt is one request, so one refusal
    expect(b.refusals).toEqual([true]);
  });

  it("stays in pointer-lock mode when a re-lock is refused after Esc (Chrome's cooldown)", async () => {
    let answer: Answer = 'grant';
    const b = browser(() => answer);
    b.input.requestLock();
    await settle();
    expect(b.input.pointerLocked).toBe(true);
    // the user presses Esc, then clicks Resume straight away
    const before = performance.now();
    b.setLock(false);
    expect(b.input.lockLostAt).toBeGreaterThanOrEqual(before);
    answer = 'refuse';
    b.input.requestLock();
    await settle();
    expect(b.input.dragLook).toBe(false);
    expect(b.refusals).toEqual([false]);
    // a later Resume gets it back
    answer = 'grant';
    b.input.requestLock();
    await settle();
    expect(b.input.pointerLocked).toBe(true);
    expect(b.input.dragLook).toBe(false);
  });

  it('a granted lock clears an earlier drag-look fallback, so losing it pauses again', async () => {
    let answer: Answer = 'refuse';
    const b = browser(() => answer);
    b.input.requestLock();
    await settle();
    expect(b.input.dragLook).toBe(true);
    answer = 'grant';
    b.input.requestLock();
    await settle();
    expect(b.input.pointerLocked).toBe(true);
    expect(b.input.dragLook).toBe(false);
  });

  it('retries without unadjustedMovement where it is unsupported, and that is not a refusal', async () => {
    const b = browser(() => 'unsupported');
    b.input.requestLock();
    await settle();
    expect(b.calls).toEqual([{ unadjustedMovement: true }, undefined]);
    expect(b.input.pointerLocked).toBe(true);
    expect(b.refusals).toEqual([]);
  });

  it('browsers without a promise report a refusal through pointerlockerror', async () => {
    const b = browser(() => 'event');
    b.input.requestLock();
    await settle();
    expect(b.refusals).toEqual([]);
    b.doc.dispatchEvent(new Event('pointerlockerror'));
    expect(b.refusals).toEqual([true]);
    // an unrelated error event later is not a second refusal
    b.doc.dispatchEvent(new Event('pointerlockerror'));
    expect(b.refusals).toEqual([true]);
    // and a granted event request counts as the lock working
    b.input.requestLock();
    b.setLock(true);
    expect(b.input.dragLook).toBe(false);
    b.doc.dispatchEvent(new Event('pointerlockerror'));
    expect(b.refusals).toEqual([true]);
  });

  it('a second request while locked does not ask the browser again', async () => {
    const b = browser(() => 'grant');
    b.input.requestLock();
    await settle();
    expect(b.input.pointerLocked).toBe(true);
    b.calls.length = 0;
    b.input.requestLock();
    await settle();
    expect(b.calls).toEqual([]);
    expect(b.input.pointerLocked).toBe(true);
  });

  it('touch controls never ask for the lock', async () => {
    const b = browser(() => 'refuse');
    b.input.touch = true;
    b.input.requestLock();
    await settle();
    expect(b.calls).toEqual([]);
    expect(b.input.dragLook).toBe(false);
  });
});
