import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PauseFlow } from '../src/app/pauseFlow';
import { lockBrowser, type Answer } from './lockBrowser';

/**
 * Pausing and resuming against a scripted browser. What a browser does with the mouse, measured in
 * Chromium with real key presses: Esc in play releases the pointer and the page sees only
 * pointerlockchange. After that a request for the pointer is granted to a click (or Enter, or
 * Space) and refused to Esc ("A user gesture is required to request Pointer Lock": Esc is never a
 * user gesture), and any request in the 1.25 s after the release is refused.
 */

/** the menu's two paused screens, with everything a player would see change written down in order */
function screen() {
  const seen: string[] = [];
  return {
    seen,
    pauseVisible: false,
    settingsVisible: false,
    clickToPlayVisible: false,
    showPause(v: boolean) {
      if (v !== this.pauseVisible) seen.push(v ? 'menu up' : 'menu down');
      this.pauseVisible = v;
    },
    showClickToPlay(v: boolean) {
      if (v !== this.clickToPlayVisible) seen.push(v ? 'click to play up' : 'click to play down');
      this.clickToPlayVisible = v;
    },
  };
}

/** a drill being played with the mouse held, the way PLAY leaves it */
async function playing(answer: () => Answer) {
  const b = lockBrowser(answer);
  const game = { inMenu: false, paused: false, stopped: false };
  const menu = screen();
  const flow = new PauseFlow(game, b.input, menu);
  b.input.onPointerLockChange = (locked) => (locked ? flow.lockGranted() : flow.pause());
  b.input.onLockRefused = (fallback) => flow.lockRefused(fallback);
  b.input.requestLock();
  await settle();
  expect(b.input.pointerLocked).toBe(true);
  /** the player's Esc in play: the browser takes the key and releases the pointer */
  const escInPlay = () => b.setLock(false);
  return { ...b, game, menu, flow, escInPlay };
}

/** let the browser's answer arrive (a promise, then the request again without unadjustedMovement) */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** longer than the browser's refusal of every request after the user's Esc (1.25 s) */
const PAST_COOLDOWN_MS = 2000;

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Esc in the pause menu', () => {
  it('closes the menu once when the browser will not give a key the mouse: the game waits for a click', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    expect(g.game.paused).toBe(true);
    expect(g.menu.seen).toEqual(['menu up']);
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    // Esc again: the browser refuses the pointer to a key
    answer = 'refuse';
    g.flow.escape();
    await settle();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    await settle();
    // the menu went away and did not come back (it used to: down, then up again 2 ms later)
    expect(g.menu.seen).toEqual(['menu up', 'menu down', 'click to play up']);
    // and nothing plays with a free mouse that does not steer
    expect(g.game.paused).toBe(true);
    expect(g.input.pointerLocked).toBe(false);
  });

  it('a click on Click to play takes the mouse and play carries on', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    answer = 'refuse';
    g.flow.escape();
    await settle();
    expect(g.menu.clickToPlayVisible).toBe(true);
    // the click is a user gesture: the browser gives it the pointer
    answer = 'grant';
    g.flow.resume('pointer');
    await settle();
    expect(g.game.paused).toBe(false);
    expect(g.input.pointerLocked).toBe(true);
    expect(g.menu.seen).toEqual(['menu up', 'menu down', 'click to play up', 'click to play down']);
  });

  it('Esc on Click to play brings the pause menu back', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    answer = 'refuse';
    g.flow.escape();
    await settle();
    g.flow.escape();
    await settle();
    expect(g.menu.seen).toEqual(['menu up', 'menu down', 'click to play up', 'click to play down', 'menu up']);
    expect(g.game.paused).toBe(true);
    // and Esc there closes it again
    g.flow.escape();
    await settle();
    expect(g.menu.pauseVisible).toBe(false);
    expect(g.menu.clickToPlayVisible).toBe(true);
  });

  it('resumes at once where the browser gives a key the mouse (a click in the seconds before)', async () => {
    const g = await playing(() => 'grant');
    g.escInPlay();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    g.flow.escape();
    await settle();
    expect(g.game.paused).toBe(false);
    expect(g.input.pointerLocked).toBe(true);
    expect(g.menu.seen).toEqual(['menu up', 'menu down']);
  });

  it('pressed twice quickly, the second Esc leaves Click to play up and the menu does not flicker', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    // inside the 1.25 s in which the browser refuses every request
    vi.advanceTimersByTime(600);
    answer = 'refuse';
    g.flow.escape();
    await settle();
    // the game asks once more when the browser's refusal is over: a key is refused then too
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    await settle();
    expect(g.menu.seen).toEqual(['menu up', 'menu down', 'click to play up']);
    expect(g.game.paused).toBe(true);
  });

  it('back in the menu, a request still waiting out the refusal does not close it again', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    vi.advanceTimersByTime(400);
    answer = 'refuse';
    g.flow.escape();
    await settle();
    vi.advanceTimersByTime(300);
    g.flow.escape();
    expect(g.menu.pauseVisible).toBe(true);
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    await settle();
    expect(g.menu.pauseVisible).toBe(true);
    expect(g.menu.clickToPlayVisible).toBe(false);
  });
});

describe('RESUME', () => {
  it('takes the mouse and plays', async () => {
    const g = await playing(() => 'grant');
    g.escInPlay();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    g.flow.resume('pointer');
    await settle();
    expect(g.game.paused).toBe(false);
    expect(g.input.pointerLocked).toBe(true);
    expect(g.menu.seen).toEqual(['menu up', 'menu down']);
  });

  it('clicked straight after Esc, keeps the menu up without a flicker and plays when the browser allows it', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    vi.advanceTimersByTime(300);
    answer = 'refuse';
    g.flow.resume('pointer');
    await settle();
    expect(g.game.paused).toBe(true);
    expect(g.menu.seen).toEqual(['menu up']);
    // the refusal ends: the click still counts as the gesture
    answer = 'grant';
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    await settle();
    expect(g.game.paused).toBe(false);
    expect(g.input.pointerLocked).toBe(true);
    expect(g.menu.seen).toEqual(['menu up', 'menu down']);
  });

  it('plays on by drag-look where the browser has no pointer lock at all', async () => {
    const b = lockBrowser(() => 'refuse');
    const game = { inMenu: false, paused: false, stopped: false };
    const menu = screen();
    const flow = new PauseFlow(game, b.input, menu);
    b.input.onLockRefused = (fallback) => flow.lockRefused(fallback);
    flow.pause();
    flow.escape();
    await settle();
    expect(b.input.dragLook).toBe(true);
    expect(game.paused).toBe(false);
    expect(menu.seen).toEqual(['menu up', 'menu down']);
  });

  it('plays at once on touch controls, which hold no mouse', async () => {
    const b = lockBrowser(() => 'refuse');
    b.input.touch = true;
    const game = { inMenu: false, paused: false, stopped: false };
    const menu = screen();
    const flow = new PauseFlow(game, b.input, menu);
    flow.pause();
    flow.resume('pointer');
    expect(game.paused).toBe(false);
    expect(b.calls).toEqual([]);
    expect(menu.seen).toEqual(['menu up', 'menu down']);
  });

  it('does nothing once the game has stopped (the crash screen keeps the mouse)', async () => {
    const b = lockBrowser(() => 'grant');
    const game = { inMenu: false, paused: true, stopped: true };
    const menu = screen();
    const flow = new PauseFlow(game, b.input, menu);
    flow.resume('pointer');
    await settle();
    expect(b.calls).toEqual([]);
    expect(game.paused).toBe(true);
  });
});

describe('a refusal the player did not ask for', () => {
  it('PLAY or a restart refused the mouse pauses with the menu, never a running game with a free mouse', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    g.escInPlay();
    vi.advanceTimersByTime(PAST_COOLDOWN_MS);
    // Restart drill: main hides the menu, starts the drill and asks for the pointer itself
    g.menu.showPause(false);
    g.game.paused = false;
    answer = 'refuse';
    g.input.requestLock();
    await settle();
    expect(g.game.paused).toBe(true);
    expect(g.menu.pauseVisible).toBe(true);
    expect(g.menu.clickToPlayVisible).toBe(false);
  });
});
