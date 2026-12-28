import { inject, pageview } from '@vercel/analytics';
import { USAGE } from '../config';
import type { ErrorKind } from '../core/errors';
import type { ModeId } from '../game/modes/mode';
import type { Lesson } from '../game/tutorial';

/**
 * Anonymous usage stats: which drills are played, how far the lessons are followed, how long people
 * play and whether the game fails for them. They go to Vercel Web Analytics as page views with a
 * made-up path (`/play/spike`), and nothing else goes with them. The player's switch is
 * Settings › Privacy (`Settings.usageStats`), and with it off nothing is sent.
 *
 * Page views and not custom events (`track`): custom events are not part of Vercel's free plan, and
 * page views are. Each page is sent once a visit, so its visitors are the people who got that far,
 * and a long visit cannot use up the month's allowance.
 *
 * Turned down: a page for every spike, grade or timing error. It would use up the allowance in days,
 * and a count of page views cannot show how timing errors are spread, which is what tuning needs.
 */

/** the pages, and the only things that are ever sent: a name from the game's own lists, never text from anywhere else */
export type UsagePage =
  | `/visit/${'new' | 'returning'}`
  | `/play/${ModeId}`
  | `/lesson/${Lesson}/${'start' | 'step-2' | 'step-3' | 'done' | 'skipped'}`
  | `/played/${number}min`
  | `/error/${'webgl' | 'startup' | 'crash'}`;

/** what the player is doing on a frame */
export interface PlayMoment {
  /** a drill or a lesson is running: not the start screen, a pause or the crash screen */
  playing: boolean;
  mode: ModeId;
  /** the lesson that is running, and the step it is on (`TutorialStep`: 2 and 3 are its second and third ball) */
  lesson: { id: Lesson; step: number } | null;
}

export interface UsageOptions {
  /** the player's switch, asked before every send */
  on: () => boolean;
  send: (page: UsagePage) => void;
}

export class UsageStats {
  private readonly sent = new Set<UsagePage>();
  private playedS = 0;
  /** when the last frame of play was (s), or null: the last frame was not play */
  private last: number | null = null;

  constructor(private readonly opts: UsageOptions) {}

  /** the game was opened, by a browser that has been here before or not */
  visit(returning: boolean): void {
    this.page(returning ? '/visit/returning' : '/visit/new');
  }

  /** once a frame, at `now` (s): every way into a drill or a lesson comes through here, a link too */
  frame(now: number, moment: PlayMoment): void {
    const { playing, mode, lesson } = moment;
    if (!playing || !this.opts.on()) {
      this.last = null;
      return;
    }
    if (this.last !== null) this.played(now - this.last);
    this.last = now;
    if (!lesson) {
      this.page(`/play/${mode}`);
      return;
    }
    this.page(`/lesson/${lesson.id}/start`);
    // the balls before it too: a lesson picked up at its third ball had its second on an earlier visit
    if (lesson.step >= 2) this.page(`/lesson/${lesson.id}/step-2`);
    if (lesson.step >= 3) this.page(`/lesson/${lesson.id}/step-3`);
  }

  lessonEnded(lesson: Lesson, how: 'done' | 'skipped'): void {
    this.page(`/lesson/${lesson}/${how}`);
  }

  /** an error that stopped the game (`startup`, `crash`). `message` only tells a missing WebGL from the rest: it is not sent */
  failed(kind: ErrorKind, message: string): void {
    if (kind === 'crash') this.page('/error/crash');
    else if (kind === 'startup') this.page(/webgl/i.test(message) ? '/error/webgl' : '/error/startup');
  }

  private played(gap: number): void {
    // a long gap is a laptop that slept or a page that hung, not play
    if (gap > USAGE.longestGapS) return;
    this.playedS += gap;
    for (const min of USAGE.playedMin) if (this.playedS >= min * 60) this.page(`/played/${min}min`);
  }

  private page(page: UsagePage): void {
    if (this.sent.has(page) || !this.opts.on()) return;
    this.sent.add(page);
    try {
      this.opts.send(page);
    } catch {
      /* counting must never stop the game */
    }
  }
}

/**
 * Is this visit one to count? Only on a build Vercel made (`build`), where the script it loads exists:
 * a dev server, the end-to-end run and the trace would only log an error. Never a browser driven by a
 * script, nor a link that plays by itself (`bot=`).
 */
export function countsHere(o: { build: boolean; webdriver: boolean; search: string }): boolean {
  return o.build && !o.webdriver && !new URLSearchParams(o.search).has('bot');
}

/** has the game saved anything in this browser before? Every key it writes starts with its name. Nothing is stored for the stats */
export function cameBack(store: Pick<Storage, 'length' | 'key'> | null): boolean {
  if (!store) return false;
  for (let i = 0; i < store.length; i++) if (/^courtfeel\./i.test(store.key(i) ?? '')) return true;
  return false;
}

/**
 * Sends to Vercel Web Analytics. Its script is loaded with the first page there is to send, so a
 * player who has the switch off never loads it. `library` is Vercel's own package.
 */
export function vercelSender(
  on: () => boolean,
  library: { inject: typeof inject; pageview: typeof pageview } = { inject, pageview },
): (page: UsagePage) => void {
  let loaded = false;
  return (page) => {
    if (!loaded) {
      loaded = true;
      // disableAutoTrack: by itself the script would also send the page's own address, with what a link has in it.
      // beforeSend: a page still waiting for the script when the switch goes off is dropped
      library.inject({ mode: 'production', disableAutoTrack: true, beforeSend: (event) => (on() ? event : null) });
    }
    library.pageview({ route: page, path: page });
  };
}
