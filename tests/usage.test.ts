import { describe, expect, it } from 'vitest';
import { cameBack, countsHere, UsageStats, vercelSender, type PlayMoment } from '../src/app/usage';
import { DEFAULT_SETTINGS, USAGE } from '../src/config';

/** a counter with its switch, and every page it sent, in order */
function counter(on = true) {
  const sent: string[] = [];
  const state = { on };
  const usage = new UsageStats({ on: () => state.on, send: (page) => sent.push(page) });
  return { usage, sent, state };
}

const drill = (mode: PlayMoment['mode'] = 'spike'): PlayMoment => ({ playing: true, mode, lesson: null });
const lesson = (step: number, id: 'spike' | 'float' = 'spike'): PlayMoment => ({ playing: true, mode: 'spike', lesson: { id, step } });
const FRAME_S = 1 / 60;

/** `seconds` of frames at 60 a second, from `from` (s); returns when they end */
function run(usage: UsageStats, moment: PlayMoment, seconds: number, from = 0): number {
  const frames = Math.round(seconds / FRAME_S);
  for (let i = 0; i <= frames; i++) usage.frame(from + i * FRAME_S, moment);
  return from + frames * FRAME_S;
}

describe('usage stats: what is sent', () => {
  it('a visit says whether this browser has been here before', () => {
    const first = counter();
    first.usage.visit(false);
    expect(first.sent).toEqual(['/visit/new']);
    const again = counter();
    again.usage.visit(true);
    expect(again.sent).toEqual(['/visit/returning']);
  });

  it('a drill is named once a visit, however often it is started, and the menu names none', () => {
    const { usage, sent } = counter();
    usage.frame(0, { ...drill(), playing: false });
    expect(sent).toEqual([]);
    run(usage, drill('spike'), 1);
    run(usage, drill('rally'), 1, 2);
    run(usage, drill('spike'), 1, 4);
    expect(sent).toEqual(['/play/spike', '/play/rally']);
  });

  it('a lesson names each ball reached and how it ended, and is not a drill played', () => {
    const { usage, sent } = counter();
    for (const step of [0, 1, 2, 3]) usage.frame(step, lesson(step));
    usage.lessonEnded('spike', 'done');
    expect(sent).toEqual(['/lesson/spike/start', '/lesson/spike/step-2', '/lesson/spike/step-3', '/lesson/spike/done']);
    // carrying on into the drill underneath is playing it
    usage.frame(4, drill('spike'));
    expect(sent.at(-1)).toBe('/play/spike');
  });

  it('a lesson picked up part way counts the balls before it, so no ball is reached by more people than the one before', () => {
    const { usage, sent } = counter();
    usage.frame(0, lesson(3));
    expect(sent).toEqual(['/lesson/spike/start', '/lesson/spike/step-2', '/lesson/spike/step-3']);
  });

  it('a serve lesson has its own name, and a skipped one says so', () => {
    const { usage, sent } = counter();
    usage.frame(0, lesson(0, 'float'));
    usage.lessonEnded('float', 'skipped');
    expect(sent).toEqual(['/lesson/float/start', '/lesson/float/skipped']);
  });

  it('time played counts play only: not the menu, a pause or a gap with no frames', () => {
    const { usage, sent } = counter();
    const [first] = USAGE.playedMin;
    const played = () => sent.filter((p) => p.startsWith('/played/'));
    let t = run(usage, drill(), first * 60 - 5);
    // ten minutes in the pause menu, then a laptop asleep for an hour in the middle of play
    t = run(usage, { ...drill(), playing: false }, 600, t);
    t = run(usage, drill(), 1, t);
    t = run(usage, drill(), 1, t + 3600);
    expect(played()).toEqual([]);
    run(usage, drill(), 5, t);
    expect(played()).toEqual([`/played/${first}min`]);
  });

  it('every mark of time played is sent, once', () => {
    const { usage, sent } = counter();
    run(usage, drill(), Math.max(...USAGE.playedMin) * 60 + 5);
    expect(sent.filter((p) => p.startsWith('/played/'))).toEqual(USAGE.playedMin.map((m) => `/played/${m}min`));
  });

  it('a failure is named by its kind and never by its message', () => {
    const { usage, sent } = counter();
    usage.failed('startup', 'Error: WebGL is not available for jo@example.com');
    usage.failed('startup', 'TypeError: x is undefined');
    usage.failed('crash', 'Error: boom');
    // play goes on after these: nobody was stopped by one
    usage.failed('error', 'Error: small');
    usage.failed('rejection', 'Error: small');
    expect(sent).toEqual(['/error/webgl', '/error/startup', '/error/crash']);
  });

  it('a send that throws never reaches the game', () => {
    const usage = new UsageStats({
      on: () => true,
      send: () => {
        throw new Error('blocked');
      },
    });
    expect(() => usage.visit(false)).not.toThrow();
  });
});

describe('usage stats: the switch', () => {
  it('is on by default, and off sends nothing at all', () => {
    expect(DEFAULT_SETTINGS.usageStats).toBe(true);
    const { usage, sent } = counter(false);
    usage.visit(true);
    run(usage, drill(), 61);
    usage.lessonEnded('spike', 'done');
    usage.failed('crash', 'Error: boom');
    expect(sent).toEqual([]);
  });

  it('works part way through a visit, both ways, and time played while off is not counted', () => {
    const { usage, sent, state } = counter();
    usage.frame(0, drill('spike'));
    state.on = false;
    const t = run(usage, drill('rally'), 61);
    expect(sent).toEqual(['/play/spike']);
    state.on = true;
    run(usage, drill('rally'), 1, t);
    expect(sent).toEqual(['/play/spike', '/play/rally']);
  });
});

describe("usage stats: Vercel's script", () => {
  /** the library, with what it was asked to do written down */
  function library() {
    const injected: Parameters<typeof import('@vercel/analytics').inject>[0][] = [];
    const viewed: unknown[] = [];
    return {
      injected,
      viewed,
      inject: (props?: (typeof injected)[number]) => injected.push(props),
      pageview: (v: unknown) => viewed.push(v),
    };
  }

  it('is not loaded until there is a page to send, and then once', () => {
    const lib = library();
    const send = vercelSender(() => true, lib);
    expect(lib.injected).toHaveLength(0);
    send('/visit/new');
    send('/play/spike');
    expect(lib.injected).toHaveLength(1);
    // it would send the address of the page by itself, and with it whatever a link has in it
    expect(lib.injected[0]?.disableAutoTrack).toBe(true);
    expect(lib.viewed).toEqual([
      { route: '/visit/new', path: '/visit/new' },
      { route: '/play/spike', path: '/play/spike' },
    ]);
  });

  it('drops a page that still waits for the script when the switch goes off', () => {
    const lib = library();
    let on = true;
    vercelSender(() => on, lib)('/visit/new');
    const event = { type: 'pageview' as const, url: 'https://court.example/visit/new' };
    expect(lib.injected[0]?.beforeSend?.(event)).toEqual(event);
    on = false;
    expect(lib.injected[0]?.beforeSend?.(event)).toBeNull();
  });
});

describe('usage stats: who is counted', () => {
  const player = { build: true, webdriver: false, search: '' };
  it('players of a build made by Vercel, and nobody else', () => {
    expect(countsHere(player)).toBe(true);
    expect(countsHere({ ...player, search: '?mode=spike&pos=OH' })).toBe(true);
    // a dev server, the end-to-end run, the trace and somebody's own build
    expect(countsHere({ ...player, build: false })).toBe(false);
    // a browser driven by a script, and a link that plays by itself
    expect(countsHere({ ...player, webdriver: true })).toBe(false);
    expect(countsHere({ ...player, search: '?mode=spike&bot=perfect' })).toBe(false);
  });

  it('a browser the game has saved something in has been here before', () => {
    const store = (...keys: string[]) => ({ length: keys.length, key: (i: number) => keys[i] ?? null });
    expect(cameBack(store())).toBe(false);
    expect(cameBack(store('theme', 'another.app'))).toBe(false);
    expect(cameBack(store('theme', 'courtfeel.menu'))).toBe(true);
    // the lessons spell it with a capital
    expect(cameBack(store('courtFeel.tutorial.v1'))).toBe(true);
    expect(cameBack(null)).toBe(false);
  });
});
