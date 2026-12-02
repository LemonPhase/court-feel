import type { Input } from '../core/input';

/**
 * Chrome refuses pointer lock for ~1.25 s after the user's Esc released it (measured from the release).
 * A request made in that time is made once more when it is over.
 */
const LOCK_COOLDOWN_MS = 1350;

/** what asked to resume: a click, a tap, Enter or Space ('pointer': the browser counts it as a user gesture), or Esc ('key': it does not) */
export type ResumeBy = 'key' | 'pointer';

/** the game's flags the pause reads and sets */
export interface PauseGame {
  /** the start screen is up: there is no drill to pause */
  inMenu: boolean;
  paused: boolean;
  /** the crash screen is up: leave the mouse and the menus alone */
  stopped: boolean;
}

/** the two screens of a paused drill (the Menu in the app) */
export interface PauseScreen {
  readonly pauseVisible: boolean;
  readonly settingsVisible: boolean;
  readonly clickToPlayVisible: boolean;
  showPause(v: boolean): void;
  /** the court in view, still paused, asking for the click that takes the mouse */
  showClickToPlay(v: boolean): void;
}

/**
 * Pausing a drill and getting back into it. A drill plays only while the game holds the mouse
 * (pointer lock), or needs none (touch controls, drag-look where the browser has no lock): never
 * with a free mouse that does not look around. So a resume asks the browser for the mouse first,
 * and what is on screen changes only when the browser has answered. Hiding the menu before the
 * answer was the blink: a refusal put it back two milliseconds later.
 *
 * The browser gives the mouse to a click and not to Esc. Esc in play is taken by the browser, which
 * releases the mouse. After that a request needs a user gesture, and Esc is never one (measured in
 * Chromium: "A user gesture is required to request Pointer Lock"). So Esc in the pause menu resumes
 * by itself only while an earlier click still counts as the gesture (5 s: the last swing of a
 * rally). Otherwise it closes the menu, and the court asks for the click that takes the mouse:
 * Click to play, with the drill still paused. Esc there brings the menu back.
 *
 * Turned down: resuming on Esc with the mouse free until the first click. The rally would run while
 * the mouse did not steer, and that first click would also swing.
 */
export class PauseFlow {
  /** a resume waiting for the browser's answer, and what asked for it */
  private asked: ResumeBy | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** Esc went down in the pause menu and has not come up yet */
  private closing = false;

  constructor(
    private readonly game: PauseGame,
    private readonly input: Pick<Input, 'touch' | 'pointerLocked' | 'lockLostAt' | 'requestLock' | 'clearEdges'>,
    private readonly menu: PauseScreen,
  ) {}

  /** stop the drill and put the pause menu up */
  pause(): void {
    this.forget();
    // an Esc whose release never arrived (the window lost the focus) must not close this menu
    this.closing = false;
    this.game.paused = true;
    this.menu.showClickToPlay(false);
    this.menu.showPause(true);
  }

  /** back into the drill, once the browser hands the mouse over */
  resume(by: ResumeBy = 'pointer'): void {
    if (this.game.stopped) return;
    this.forget();
    // touch controls hold no mouse, and a mouse already held needs no asking
    if (this.input.touch || this.input.pointerLocked) return this.play();
    this.asked = by;
    this.input.requestLock();
  }

  /** Esc going down with the mouse free: pause, or come back to the pause menu from Click to play */
  escDown(): void {
    // closing the menu waits for the key to come up (see escUp)
    this.closing = this.menu.pauseVisible;
    if (!this.closing) this.pause();
  }

  /**
   * Esc coming up closes the pause menu it went down in. Not on the way down: in a rally the last
   * click still counts as the user gesture (for 5 s), so the browser would hand the mouse over while
   * the key is down, then take the key coming up as the player's Esc and release the mouse again
   * about 100 ms later. That was the other blink: the menu gone, a moment of play, the menu back.
   */
  escUp(): void {
    const closing = this.closing;
    this.closing = false;
    if (closing && this.menu.pauseVisible && !this.menu.settingsVisible) this.resume('key');
  }

  /** the browser handed the mouse over */
  lockGranted(): void {
    if (this.asked) this.play();
  }

  /** the browser refused the mouse. `fallback`: it has never given it here, and drag-look took over. */
  lockRefused(fallback: boolean): void {
    const by = this.asked;
    this.asked = null;
    if (this.game.inMenu || this.game.stopped) return;
    if (fallback) {
      // no pointer lock here at all: play on, dragging to look
      if (by) this.play();
      return;
    }
    // never leave the game running with a free mouse that doesn't look around: stay paused
    this.game.paused = true;
    if (by === 'key' || this.menu.clickToPlayVisible) {
      this.menu.showPause(false);
      this.menu.showClickToPlay(true);
    } else this.menu.showPause(true);
    // asked right after Esc: ask once more when the browser allows it (a click still counts as the gesture then)
    const wait = this.input.lockLostAt + LOCK_COOLDOWN_MS - performance.now();
    if (wait <= 0) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      const waiting = this.menu.pauseVisible || this.menu.clickToPlayVisible;
      if (!this.game.inMenu && this.game.paused && waiting && !this.menu.settingsVisible) this.resume(by ?? 'pointer');
    }, wait);
  }

  private play(): void {
    this.forget();
    this.menu.showPause(false);
    this.menu.showClickToPlay(false);
    this.game.paused = false;
    // the key or click that resumed must not also act in the drill
    this.input.clearEdges();
  }

  /** drop a request that is waiting for its answer or for the browser's refusal to end */
  private forget(): void {
    this.asked = null;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }
}
