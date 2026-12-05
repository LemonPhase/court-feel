import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PauseFlow } from '../src/app/pauseFlow';
import { RESUME } from '../src/config';
import type { Mode } from '../src/game/modes/mode';
import { MiniRally } from '../src/game/modes/miniRally';
import { SpikeDrill } from '../src/game/modes/spikeDrill';
import { lockBrowser, type Answer } from './lockBrowser';

/**
 * Pausing and resuming against a scripted browser. What a browser does with the mouse, measured in
 * Chromium with real key presses: Esc in play releases the pointer and the page sees only
 * pointerlockchange. After that a request for the pointer is granted to a click (or a key) and
 * refused to Esc ("A user gesture is required to request Pointer Lock": Esc is never a user
 * gesture), and any request in the 1.25 s after the release is refused. A click counts as the
 * gesture for 5 s, so in a rally a request made on Esc is granted. And while the page holds the
 * pointer the browser takes Esc going down and Esc coming up alike: a pointer handed over while the
 * key is down is taken away again when it comes up.
 *
 * None of that may show: Esc and RESUME do the same thing every time. In a live rally they count 3, 2, 1
 * first; everywhere else the drill plays at once.
 */

/** the paused screens, with everything a player would see change written down in order */
function screen() {
  const seen: string[] = [];
  return {
    seen,
    pauseVisible: false,
    showPause(v: boolean) {
      if (v !== this.pauseVisible) seen.push(v ? 'menu up' : 'menu down');
      this.pauseVisible = v;
    },
    showCount(n: number | null) {
      seen.push(n === null ? 'count over' : String(n));
    },
  };
}

/** `rally`: what is paused is a live rally, so it counts back in */
function setup(answer: () => Answer, rally = true) {
  const b = lockBrowser(answer);
  const game = { inMenu: false, paused: false, stopped: false, lookWhilePaused: false, mode: { countsIn: () => rally } };
  const menu = screen();
  /** every pause, however it came: the lesson's hook */
  const paused = vi.fn();
  const flow = new PauseFlow(game, b.input, menu, paused);
  b.input.onPointerLockChange = (locked) => (locked ? flow.lockGranted() : flow.pause());
  b.input.onLockRefused = (fallback) => flow.lockRefused(fallback);
  return { ...b, game, menu, flow, paused };
}

/** a drill being played with the mouse held, the way PLAY leaves it */
async function playing(answer: () => Answer, rally = true) {
  const g = setup(answer, rally);
  g.input.requestLock();
  await settle();
  expect(g.input.pointerLocked).toBe(true);
  g.menu.seen.length = 0;
  /** one half of an Esc press: the browser takes it and releases the pointer while the page holds it */
  const half = async (h: 'down' | 'up') => {
    if (g.input.pointerLocked) g.setLock(false);
    else if (h === 'down') g.flow.escDown();
    else g.flow.escUp();
    await settle();
  };
  const esc = async () => {
    await half('down');
    await half('up');
  };
  return { ...g, half, esc };
}

/** let the browser's answer arrive (a promise, then the request again without unadjustedMovement) */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** real time passes */
const wait = async (ms: number) => {
  for (let t = 0; t < ms; t += 50) {
    vi.advanceTimersByTime(50);
    await settle();
  }
};

/** longer than the browser's refusal of every request after the user's Esc (1.25 s) */
const PAST_COOLDOWN_MS = 2000;
const COUNT_MS = RESUME.countFrom * RESUME.stepS * 1000;
const COUNTED_IN = ['3', '2', '1', 'count over'];

const press = (type: 'keydown', code: string) => window.dispatchEvent(Object.assign(new Event(type), { code }));

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ways = {
  Esc: (g: Awaited<ReturnType<typeof playing>>) => g.esc(),
  RESUME: async (g: Awaited<ReturnType<typeof playing>>) => {
    g.flow.resume();
    await settle();
  },
};

describe('what counts back in', () => {
  // typed against the class: renaming either field fails to compile here, not as a wrong answer
  const rally = (phase: MiniRally['phase'], tossAfter: MiniRally['tossAfter']) =>
    Object.assign(Object.create(MiniRally.prototype) as Mode, { phase, tossAfter }).countsIn();

  it('a Mini Rally point does, from the toss of its serve until the ball is dead', () => {
    expect(rally('serve', null)).toBe(true);
    expect(rally('live', null)).toBe(true);
  });

  it('between points, and before the toss, there is no ball to find', () => {
    expect(rally('prepare', null)).toBe(false);
    expect(rally('serve', 12)).toBe(false);
    expect(rally('dead', null)).toBe(false);
  });

  it('practice does not: the next rep is seconds away', () => {
    expect((Object.create(SpikeDrill.prototype) as Mode).countsIn()).toBe(false);
  });
});

describe('practice: Esc and RESUME play on at once, every time', () => {
  for (const [way, resume] of Object.entries(ways))
    for (const ms of [300, PAST_COOLDOWN_MS])
      for (const then of ['grant', 'refuse'] as const)
        it(`${way}, ${ms} ms after the pause, the browser set to ${then} the mouse`, async () => {
          let answer: Answer = 'grant';
          const g = await playing(() => answer, false);
          await g.esc();
          await wait(ms);
          answer = then;
          await resume(g);
          expect(g.game.paused).toBe(false);
          expect(g.menu.seen).toEqual(['menu up', 'menu down']);
          // until the browser hands the mouse over, it steers free
          expect(g.input.freeLook || g.input.pointerLocked).toBe(true);
          await wait(PAST_COOLDOWN_MS);
          expect(g.game.paused).toBe(false);
          expect(g.menu.seen).toEqual(['menu up', 'menu down']);
          expect(g.input.pointerLocked).toBe(then === 'grant');
          expect(g.input.freeLook).toBe(then === 'refuse');
          // and Esc pauses again
          await g.esc();
          expect(g.menu.pauseVisible).toBe(true);
          expect(g.game.paused).toBe(true);
        });
});

describe('a live rally: Esc and RESUME count 3, 2, 1 and play, every time', () => {
  for (const [way, resume] of Object.entries(ways))
    for (const [when, ms] of [
      ['straight after the pause', 300],
      ['later', PAST_COOLDOWN_MS],
    ] as const)
      for (const then of ['grant', 'refuse'] as const)
        it(`${way}, ${when}, the browser set to ${then} the mouse`, async () => {
          let answer: Answer = 'grant';
          const g = await playing(() => answer);
          await g.esc();
          expect(g.game.paused).toBe(true);
          await wait(ms);
          answer = then;
          await resume(g);
          // the count is up at once: nothing waits for the browser
          expect(g.menu.seen).toEqual(['menu up', 'menu down', '3']);
          expect(g.game.paused).toBe(true);
          await wait(COUNT_MS - 100);
          expect(g.game.paused).toBe(true);
          await wait(200);
          expect(g.menu.seen).toEqual(['menu up', 'menu down', ...COUNTED_IN]);
          expect(g.game.paused).toBe(false);
          // with the mouse held, or else the free mouse steers: never a mouse that does nothing
          expect(g.input.pointerLocked).toBe(then === 'grant');
          expect(g.input.freeLook).toBe(then === 'refuse');
        });
});

describe('Esc during the count', () => {
  for (const then of ['grant', 'refuse'] as const)
    it(`brings the pause menu back, and nothing plays on behind it (the browser set to ${then} the mouse)`, async () => {
      let answer: Answer = 'grant';
      const g = await playing(() => answer);
      await g.esc();
      await wait(PAST_COOLDOWN_MS);
      answer = then;
      await g.esc();
      await wait(1500);
      await g.esc();
      expect(g.menu.pauseVisible).toBe(true);
      expect(g.input.freeLook).toBe(false);
      await wait(2 * COUNT_MS);
      expect(g.game.paused).toBe(true);
      expect(g.menu.pauseVisible).toBe(true);
      // and Esc counts in again
      await g.esc();
      await wait(COUNT_MS + 100);
      expect(g.game.paused).toBe(false);
    });
});

describe('the mouse, when the browser would not give it to Esc', () => {
  it('moves the view while it is free, and the next key takes it', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    answer = 'refuse';
    await g.esc();
    await wait(COUNT_MS + 100);
    g.input.takeMouse();
    window.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 12, movementY: -3, clientX: 0, clientY: 0 }));
    expect(g.input.takeMouse()).toEqual([12, -3]);
    answer = 'grant';
    press('keydown', 'KeyW');
    await settle();
    expect(g.input.pointerLocked).toBe(true);
    expect(g.input.freeLook).toBe(false);
    expect(g.game.paused).toBe(false);
    // the key still did its job
    expect(g.input.isDown('KeyW')).toBe(true);
  });

  it('is asked for as Esc comes up, not as it goes down: the browser would take it back', async () => {
    const g = await playing(() => 'grant');
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    await g.half('down');
    expect(g.menu.seen.at(-1)).toBe('3');
    expect(g.input.pointerLocked).toBe(false);
    await wait(100);
    await g.half('up');
    expect(g.input.pointerLocked).toBe(true);
  });

  it('handed over after the player paused again, it goes back: the menu needs the cursor', async () => {
    const g = await playing(() => 'grant');
    const exit = vi.spyOn(g.doc, 'exitPointerLock');
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    g.flow.resume();
    g.flow.pause();
    await settle();
    expect(exit).toHaveBeenCalled();
  });

  it('refused to a restart straight after Esc, the drill plays on and asks again', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer);
    await g.esc();
    // Restart drill: main hides the menu, starts the drill and asks for the pointer itself
    g.menu.showPause(false);
    g.game.paused = false;
    answer = 'refuse';
    g.input.requestLock();
    await settle();
    expect(g.game.paused).toBe(false);
    expect(g.input.freeLook).toBe(true);
    answer = 'grant';
    await wait(PAST_COOLDOWN_MS);
    expect(g.input.pointerLocked).toBe(true);
    expect(g.menu.seen).toEqual(['menu up', 'menu down']);
  });
});

describe('Esc', () => {
  it('pauses on the way down when the game holds no mouse, and the same press coming up changes nothing', async () => {
    const g = setup(() => 'refuse');
    g.flow.escDown();
    g.flow.escUp();
    await wait(2 * COUNT_MS);
    expect(g.game.paused).toBe(true);
    expect(g.menu.seen).toEqual(['menu up']);
  });

  it('counts once when the browser also gives the page the press that released the mouse (Firefox)', async () => {
    const g = await playing(() => 'grant');
    g.setLock(false);
    g.flow.escDown();
    g.flow.escUp();
    expect(g.menu.seen).toEqual(['menu up']);
  });

  it('pressed twice quickly, the second press counts too', async () => {
    const g = await playing(() => 'grant');
    await g.esc();
    await wait(100);
    await g.esc();
    expect(g.menu.seen).toEqual(['menu up', 'menu down', '3']);
  });
});

describe('where there is no pointer lock to wait for', () => {
  it('drag-look: counts in and plays', async () => {
    const g = setup(() => 'refuse');
    g.flow.pause();
    g.flow.resume();
    await wait(COUNT_MS + 100);
    expect(g.input.dragLook).toBe(true);
    expect(g.input.freeLook).toBe(false);
    expect(g.game.paused).toBe(false);
  });

  it('touch controls: counts in and plays, and never asks for a mouse', async () => {
    const g = setup(() => 'refuse');
    g.input.touch = true;
    g.flow.pause();
    g.flow.resume();
    await wait(COUNT_MS + 100);
    expect(g.game.paused).toBe(false);
    expect(g.calls).toEqual([]);
    expect(g.input.freeLook).toBe(false);
  });

  it('the crash screen keeps the mouse', async () => {
    const g = setup(() => 'grant');
    Object.assign(g.game, { paused: true, stopped: true });
    g.flow.resume();
    await wait(COUNT_MS + 100);
    expect(g.calls).toEqual([]);
    expect(g.game.paused).toBe(true);
  });
});

describe('every pause, however it came', () => {
  it('runs the hook (the lesson swallows the click that takes the mouse back): Esc, losing the mouse, another window, a hidden tab', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer, false);
    // the browser's Esc, with the mouse held
    await g.esc();
    expect(g.paused).toHaveBeenCalledTimes(1);
    await wait(PAST_COOLDOWN_MS);
    answer = 'refuse';
    // Esc in the menu plays on with the free mouse; Esc again pauses where the page hears it
    await g.esc();
    expect(g.paused).toHaveBeenCalledTimes(1);
    await g.esc();
    expect(g.paused).toHaveBeenCalledTimes(2);
    await g.esc();
    g.flow.blur();
    expect(g.paused).toHaveBeenCalledTimes(3);
    await g.esc();
    g.flow.hidden();
    expect(g.paused).toHaveBeenCalledTimes(4);
    expect(g.menu.pauseVisible).toBe(true);
  });
});

describe('another window, a hidden tab', () => {
  it('another window in front pauses a free mouse that steers, and leaves a held one to the browser', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer, false);
    g.flow.blur();
    expect(g.game.paused).toBe(false);
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    answer = 'refuse';
    await g.esc();
    expect(g.input.freeLook).toBe(true);
    g.flow.blur();
    expect(g.game.paused).toBe(true);
    expect(g.menu.pauseVisible).toBe(true);
  });

  it('a hidden tab during the count stops it, with the menu up', async () => {
    const g = await playing(() => 'grant');
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    await g.esc();
    expect(g.flow.counting).toBe(true);
    g.flow.hidden();
    await wait(2 * COUNT_MS);
    expect(g.game.paused).toBe(true);
    expect(g.menu.pauseVisible).toBe(true);
  });

  it('the Esc whose key-up was lost to another window does not keep RESUME from asking for the mouse', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer, false);
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    answer = 'refuse';
    // Esc goes down in the menu, then Alt-Tab: the key-up never reaches the page
    await g.half('down');
    g.flow.blur();
    expect(g.menu.pauseVisible).toBe(true);
    answer = 'grant';
    g.flow.resume();
    await settle();
    expect(g.input.pointerLocked).toBe(true);
  });
});

describe('the keys while counting', () => {
  it('the game takes them during the count and in play, the browser in the menu', async () => {
    const g = await playing(() => 'grant');
    expect(g.flow.capturesKeys()).toBe(true);
    await g.esc();
    expect(g.flow.capturesKeys()).toBe(false);
    await wait(PAST_COOLDOWN_MS);
    await g.esc();
    expect(g.flow.counting).toBe(true);
    expect(g.flow.capturesKeys()).toBe(true);
    g.game.inMenu = true;
    expect(g.flow.capturesKeys()).toBe(false);
  });
});

describe('the camera during the count', () => {
  it('turns while the drill stays paused, and stops when the menu is back', async () => {
    const g = await playing(() => 'grant');
    await g.esc();
    expect(g.game.lookWhilePaused).toBe(false);
    await wait(PAST_COOLDOWN_MS);
    await g.esc();
    expect(g.game.paused).toBe(true);
    expect(g.game.lookWhilePaused).toBe(true);
    await g.esc();
    expect(g.game.lookWhilePaused).toBe(false);
    await g.esc();
    await wait(COUNT_MS + 100);
    expect(g.game.paused).toBe(false);
    expect(g.game.lookWhilePaused).toBe(false);
  });
});

describe('leaving during the count', () => {
  it('nothing plays behind what came up instead (a lost graphics context, the end of a lesson)', async () => {
    const g = await playing(() => 'grant');
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    await g.esc();
    expect(g.flow.counting).toBe(true);
    g.flow.leave();
    await wait(2 * COUNT_MS);
    expect(g.game.paused).toBe(true);
    expect(g.input.freeLook).toBe(false);
    expect(g.menu.seen.at(-1)).toBe('count over');
  });
});

describe('the click that takes the free mouse back', () => {
  it('swings as well: the player cannot tell the mouse was not held', async () => {
    let answer: Answer = 'grant';
    const g = await playing(() => answer, false);
    await g.esc();
    await wait(PAST_COOLDOWN_MS);
    answer = 'refuse';
    await g.esc();
    expect(g.input.freeLook).toBe(true);
    answer = 'grant';
    g.el.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0, clientX: 0, clientY: 0 }));
    await settle();
    expect(g.input.pointerLocked).toBe(true);
    expect(g.input.isDown('Mouse0')).toBe(true);
  });
});
