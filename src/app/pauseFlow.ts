import { RESUME } from '../config';
import type { Input } from '../core/input';
import type { Mode } from '../game/modes/mode';

/**
 * Chrome refuses pointer lock for 1.25 s after the user's Esc released it (measured from the release,
 * and `kEffectiveUserEscapeDuration` in its source). No request is made in that time.
 */
const LOCK_COOLDOWN_MS = 1350;
/** an Esc the page hears this soon after the mouse was released is the press that released it */
const SAME_PRESS_MS = 250;

/** the game's flags the pause reads and sets */
export interface PauseGame {
  /** the start screen is up: there is no drill to pause */
  inMenu: boolean;
  paused: boolean;
  /** the crash screen is up: leave the mouse and the menus alone */
  stopped: boolean;
  /** counting back in: the camera turns with the mouse while the drill stays paused */
  lookWhilePaused: boolean;
  readonly mode: Pick<Mode, 'countsIn'> | null;
}

/** the screens of a paused drill (the Menu in the app) */
export interface PauseScreen {
  readonly pauseVisible: boolean;
  showPause(v: boolean): void;
  /** the count back into play: the number to show, or null when it is over */
  showCount(n: number | null): void;
}

/**
 * Pausing a drill and getting back into it. Esc in play pauses. Esc in the pause menu and RESUME do
 * the same thing: the menu goes and the drill plays. In a live rally (`Mode.countsIn`) 3, 2, 1 counts
 * over the court first, and Esc during the count brings the menu back.
 *
 * What the player sees never waits for the browser, because the browser's answer depends on things
 * they cannot see. Chrome refuses the mouse (pointer lock) for 1.25 s after Esc, and after that gives
 * it only to a click or a key made in the last 5 s: Esc is never one. So the menu goes at
 * once and the mouse is asked for behind it. While the browser has not given it, the free mouse steers
 * (`Input.freeLook`), and the next key or click takes it.
 *
 * Turned down: resuming only once the browser has handed the mouse over. Esc then resumed in a rally
 * and asked for a click anywhere else, and RESUME straight after Esc did nothing for a second.
 */
export class PauseFlow {
  /** the count's next second (null: not counting) */
  private count: ReturnType<typeof setTimeout> | null = null;
  /** the browser is refusing every request: the one to make when it stops */
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** Esc went down in the pause menu and has not come up yet */
  private escHeld = false;
  private escUpAt = -1e9;

  constructor(
    private readonly game: PauseGame,
    private readonly input: Pick<
      Input,
      'touch' | 'pointerLocked' | 'dragLook' | 'freeLook' | 'lockLostAt' | 'requestLock' | 'exitLock' | 'clearEdges'
    >,
    private readonly menu: PauseScreen,
    /** every pause, however it came (Esc, a lost mouse, another window, a hidden tab, the touch button) */
    private readonly onPause: () => void = () => {},
  ) {}

  /** counting back into play (the drill is still paused) */
  get counting(): boolean {
    return this.count !== null;
  }

  /** the game takes the keys (Tab, Space, the arrows): in play and during the count, not in a menu */
  capturesKeys(): boolean {
    return !this.game.inMenu && (!this.game.paused || this.counting) && !this.game.stopped;
  }

  /** stop the drill and put the pause menu up */
  pause(): void {
    this.leave();
    // an Esc whose key-up went to another window (Alt-Tab while it was down) is over
    this.escHeld = false;
    this.game.paused = true;
    this.menu.showPause(true);
    this.onPause();
  }

  /**
   * Another window in front. A held mouse is released, and that pauses (`Input.onPointerLockChange`).
   * A free one that steers is not, so it pauses here. The Esc held down then will not come up here.
   */
  blur(): void {
    if (this.input.freeLook && !this.game.stopped) this.pause();
    this.escHeld = false;
  }

  /** the tab is hidden: play, or the count, stops */
  hidden(): void {
    if (!this.game.inMenu && (!this.game.paused || this.counting) && !this.game.stopped) this.pause();
  }

  /** back into the drill, at once: it plays, or a live rally's count starts */
  resume(): void {
    if (this.game.stopped) return;
    this.leave();
    this.menu.showPause(false);
    this.takeMouse();
    if (this.game.paused && this.game.mode?.countsIn()) this.countFrom(RESUME.countFrom);
    else this.play();
  }

  /** no drill to count into any more (the start screen, the end of a lesson): the mouse is the player's */
  leave(): void {
    if (this.count) {
      clearTimeout(this.count);
      this.count = null;
      this.menu.showCount(null);
    }
    this.game.lookWhilePaused = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.input.freeLook = false;
  }

  /** Esc going down, where the page hears it (while the game holds the mouse the browser takes it) */
  escDown(): void {
    const { pointerLocked, lockLostAt } = this.input;
    // the press that released the mouse may reach the page as well (Firefox): it is over when the key comes up
    if (pointerLocked || (lockLostAt > this.escUpAt && performance.now() - lockLostAt < SAME_PRESS_MS)) return;
    if (!this.menu.pauseVisible) return this.pause();
    this.escHeld = true;
    this.resume();
  }

  /**
   * Esc coming up: now the mouse can be asked for. Not on the way down: in a rally the browser would
   * hand it over while the key is down, then take the key coming up as the player's Esc, release the
   * mouse and so pause again.
   */
  escUp(): void {
    this.escUpAt = performance.now();
    const held = this.escHeld;
    this.escHeld = false;
    if (held && this.input.freeLook) this.takeMouse();
  }

  /** the browser handed the mouse over */
  lockGranted(): void {
    // too late: the player paused again or left, and needs the cursor
    if (this.game.inMenu || (this.game.paused && !this.counting)) this.input.exitLock();
  }

  /** the browser refused the mouse. `fallback`: it has never given it here, and drag-look took over. */
  lockRefused(fallback: boolean): void {
    if (fallback) this.input.freeLook = false;
    else if (!this.game.inMenu && !this.game.stopped && (!this.game.paused || this.counting)) this.takeMouse(false);
  }

  /** steer with the free mouse, and ask the browser for it: `now`, or only if it was too soon after Esc */
  private takeMouse(now = true): void {
    const { input } = this;
    if (input.touch || input.pointerLocked) return;
    input.freeLook = !input.dragLook;
    if (this.escHeld) return;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const wait = input.lockLostAt + LOCK_COOLDOWN_MS - performance.now();
    if (wait > 0) this.retry = setTimeout(() => this.takeMouse(), wait);
    // without a click or a key behind it the request is refused: the next one asks (`Input.freeLook`)
    else if (now && (navigator.userActivation?.isActive ?? true)) input.requestLock();
  }

  private countFrom(n: number): void {
    this.menu.showCount(n);
    this.game.lookWhilePaused = true;
    this.count = setTimeout(() => {
      if (n > 1) return this.countFrom(n - 1);
      this.count = null;
      this.menu.showCount(null);
      this.play();
    }, RESUME.stepS * 1000);
  }

  private play(): void {
    this.game.lookWhilePaused = false;
    this.game.paused = false;
    // what resumed it, or was pressed during the count, must not also act in the drill
    this.input.clearEdges();
  }
}
