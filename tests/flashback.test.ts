import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MINI_RALLY, SIM, type Settings } from '../src/config';
import { Flashback } from '../src/game/flashback';
import type { MiniRally } from '../src/game/modes/miniRally';
import { Snapshot } from '../src/game/snapshot';
import type { SetOption } from '../src/game/contact';
import { SETTER_SPOT } from '../src/game/plays';
import type { SetterKey } from '../src/game/setterCalls';
import { solveApex } from '../src/physics/solve';
import { headlessGame } from './headlessGame';
import { scene } from './scene';

const { every, tape } = MINI_RALLY.flashback;
type Rally = ReturnType<typeof headlessGame>;

/** the moment kept nearest to `ago` s back, picked on the slider: it lands there in the next step */
const rewind = (game: Rally, ago: number, hands = game.seat.intent) => {
  const mode = game.mode as MiniRally;
  const want = game.sim.simTime - ago;
  const to = mode.tapeMoments().reduce((b, m) => (Math.abs(m - want) < Math.abs(b - want) ? m : b));
  mode.rewindTo(to);
  game.frame(hands);
  return to;
};
/** where everything is, and the score */
const where = (game: Rally) => {
  const m = game.mode as MiniRally;
  const b = game.sim.ball.pos;
  return (
    game.sim.athletes.map((a) => `${a.pos.x.toFixed(6)},${a.pos.z.toFixed(6)}`).join(' ') +
    ` ball ${b.x.toFixed(6)},${b.y.toFixed(6)},${b.z.toFixed(6)} · ${m.scoreHome}:${m.scoreAway}`
  );
};

describe('a flashback goes to the moment picked, within the last 10 s (#62)', () => {
  const play = (f: Flashback, from: number, to: number) => {
    for (let t = from; t <= to + 1e-9; t += 1 / 120) f.keep(t, () => Snapshot.take([{}]));
  };
  const oldest = (f: Flashback) => f.moments()[0];

  it('the kept moment nearest to the one asked for, once', () => {
    const f = new Flashback();
    play(f, 0, 30);
    f.ask(26.1);
    expect(Math.abs(30 - f.takeAsked(30)!.ago - 26.1)).toBeLessThanOrEqual(every / 2 + 0.01);
    expect(f.used).toBe(1);
    expect(f.takeAsked(30)).toBe(null);
    expect(f.used).toBe(1);
  });

  it('asked again and again it never digs deeper than the 10 s there were the first time', () => {
    const f = new Flashback();
    play(f, 0, 30);
    const first = oldest(f);
    expect(30 - first).toBeLessThan(tape + 0.001);
    for (let now = 30, i = 0; i < 5; i++) {
      f.ask(-Infinity);
      now -= f.takeAsked(now)!.ago;
      expect(now).toBeCloseTo(first, 6);
      expect(oldest(f)).toBeCloseTo(first, 6);
      play(f, now, (now += 2));
    }
  });

  it('what came after the moment picked never was, and what came before it can still be picked', () => {
    const f = new Flashback();
    play(f, 0, 30);
    f.ask(25);
    f.takeAsked(30);
    expect(f.moments().at(-1)).toBeCloseTo(25, 1);
    expect(oldest(f)).toBeLessThan(25 - 4);
  });
});

describe('a flashback in the Mini Rally (#62)', () => {
  it('at any moment, a rally, a dead ball, before a serve: everyone where they were, and it plays on the same', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    const phase = () => (mode as unknown as { phase: string }).phase;
    // every step of the simulation: where everyone is, against the first time that moment was played
    const at = new Map<string, string>();
    let same = 0;
    const step = mode.step.bind(mode);
    mode.step = (dt) => {
      step(dt);
      const key = game.sim.simTime.toFixed(4);
      const now = where(game);
      const was = at.get(key);
      if (was !== undefined) {
        expect(now).toBe(was);
        same++;
      }
      at.set(key, now);
    };
    const seen = new Set<string>();
    let taken = 0;
    for (let f = 0; f < 60 * 180 && seen.size < 4; f++) {
      game.frame();
      // (once in each phase, part-way through it, with 5 s and more played since the last time)
      if (seen.has(phase()) || f % 37 || game.sim.simTime < 8 * (taken + 1)) continue;
      seen.add(phase());
      const t = game.sim.simTime;
      const to = rewind(game, 5);
      expect(game.said).toContain(`flashback taken ${++taken}`);
      expect(Math.abs(game.sim.simTime - to)).toBeLessThan(0.05);
      // the moment it landed on, and every step from there to where it was asked for
      same = 0;
      while (game.sim.simTime < t) game.frame();
      expect(same).toBeGreaterThan(500);
    }
    expect([...seen].sort()).toEqual(['dead', 'live', 'prepare', 'serve']);
  }, 120_000);

  it('a point lost since the moment you pick is taken back', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    let served = 0;
    for (let f = 0; f < 60 * 90 && mode.scoreHome + mode.scoreAway === 0; f++) {
      game.frame();
      const lt = game.sim.ball.lastTouch;
      if (lt?.kind === 'serve') served = lt.t;
    }
    expect(mode.scoreHome + mode.scoreAway).toBe(1);
    // (the middle of the rally, however long it was)
    const during = (served + game.sim.simTime) / 2;
    for (let f = 0; f < 60; f++) game.frame();
    rewind(game, game.sim.simTime - during);
    expect([mode.scoreHome, mode.scoreAway]).toEqual([0, 0]);
    expect(game.sim.ballLive).toBe(true);
  }, 60_000);

  it('the slider goes to any moment of the last 10 s, and an earlier one after that: each plays on the same', () => {
    const game = headlessGame('rally', 'OH', 3);
    const mode = game.mode as MiniRally;
    const at = new Map<string, string>();
    const step = mode.step.bind(mode);
    let same = 0;
    mode.step = (dt) => {
      step(dt);
      const key = game.sim.simTime.toFixed(4);
      const was = at.get(key);
      if (was !== undefined) {
        expect(where(game)).toBe(was);
        same++;
      }
      at.set(key, where(game));
    };
    for (let f = 0; f < 60 * 25; f++) game.frame();
    const now = game.sim.simTime;
    const moments = mode.tapeMoments();
    expect(now - moments[0]).toBeGreaterThan(tape - every - 0.01);
    expect(now - moments[0]).toBeLessThan(tape + 0.001);
    // 3 s back, then (picked too late) 4 s further, then forward again to one played since
    for (const ago of [3, 7, 6]) {
      const to = mode.tapeMoments().reduce((b, m) => (Math.abs(m - (now - ago)) < Math.abs(b - (now - ago)) ? m : b));
      mode.rewindTo(to);
      game.frame();
      expect(game.sim.simTime - to).toBeLessThan(0.05);
      same = 0;
      for (let f = 0; f < 60 * 1.5; f++) game.frame();
      expect(same).toBeGreaterThan(150);
    }
    expect(game.said).toContain('flashback taken 3');
  }, 60_000);

  it('a button down at that moment and up now is let go: your hands do not stay up in a block', () => {
    const game = headlessGame('rally', 'OH', 3);
    const me = game.seat.athlete;
    // (before the serve: with one on its way to a passer the button is the hands, `ContactSystem.wantsHands`)
    for (let f = 0; f < 60 * 5.5; f++) game.frame();
    const idle = { ...game.seat.intent, pressed: [], released: [], held: [], keys: [] };
    game.frame({ ...idle, pressed: ['block'], held: ['block', 'set'] });
    expect(me.action?.kind).toBe('block');
    // (held past the moment it goes back to, then let go)
    for (let f = 0; f < 60 * 6; f++) game.frame({ ...idle, held: ['block', 'set'] });
    game.frame({ ...idle, released: ['block'] });
    rewind(game, 5, idle);
    expect(me.action?.kind).toBe('block');
    game.frame(idle);
    expect(me.action?.held ?? false).toBe(false);
  });
});

describe('going back happens between two steps (#62)', () => {
  it('back at the step the ball lands: nothing from the moment you left is heard (no sound, call, crowd, banner or point), and it plays on as it did', () => {
    const heard: string[] = [];
    const log = (what: string) => () => heard.push(`${what} at ${game.sim.simTime.toFixed(4)}`);
    const game = headlessGame('rally', 'OH', 3, {
      watch: {
        contact: log('contact'),
        aiContact: log('aiContact'),
        outcome: log('outcome'),
        ballEvent: log('ballEvent'),
        floatBreak: log('floatBreak'),
      },
    });
    const { host, sim, seat } = game;
    const mode = game.mode as MiniRally;
    const emit = host.events.emit.bind(host.events);
    host.events.emit = ((type: string, e: unknown) => {
      if (type !== 'flashback') heard.push(`event ${type}`);
      emit(type as 'flashback', e as { t: number });
    }) as typeof host.events.emit;
    host.crowd = log('crowd');
    const banners = () => game.said.filter((s) => s.startsWith('banner')).length;
    // the first rally that ends with 5 s and more behind it: the frame it ends in, as it was before that frame
    // (the flashback's own tape held as it is: it holds the moments kept, which go back by themselves)
    const tape = [(mode as unknown as { flash: object }).flash];
    let before = host.snapshot([mode], tape);
    let at = { t: 0, outcomes: 0 };
    for (let f = 0; f < 60 * 180; f++) {
      at = { t: sim.simTime, outcomes: game.outcomes.length };
      before = host.snapshot([mode], tape);
      game.frame();
      if (game.outcomes.length > at.outcomes && sim.simTime > 8 && / (in|out) /.test(game.outcomes.at(-1)!)) break;
    }
    const call = game.outcomes.at(-1)!;
    const landT = Number(call.split(' ')[0]);
    expect(landT).toBeGreaterThan(at.t);
    // back to the step before the one the ball lands in (the frame's first step, or its second)
    before.restore();
    game.outcomes.length = at.outcomes;
    if (landT - at.t > 1.5 / SIM.hz) {
      seat.frame(1 / 60);
      sim.step(1 / SIM.hz);
    }
    expect(landT - sim.simTime).toBeCloseTo(1 / SIM.hz, 3);
    const score = [mode.scoreHome, mode.scoreAway];
    const shown = banners();
    // what the game does as you play on from a moment 3 s back: the mode goes back, and the frame plays on from there
    heard.length = 0;
    const want = sim.simTime - 3;
    const to = mode.tapeMoments().reduce((b, m) => (Math.abs(m - want) < Math.abs(b - want) ? m : b));
    mode.rewindTo(to);
    expect(heard).toEqual([]);
    expect(sim.simTime).toBe(to);
    expect([mode.scoreHome, mode.scoreAway]).toEqual(score);
    game.frame();
    expect(heard.filter((h) => !h.startsWith('event')).every((h) => Number(h.split(' at ')[1]) <= to + 2 / SIM.hz + 1e-9)).toBe(true);
    expect(heard.filter((h) => /outcome|crowd|event point/.test(h))).toEqual([]);
    expect(banners()).toBe(shown);
    // played on with the same hands, the ball comes down at the same step, once
    while (sim.simTime < landT + 0.5) game.frame();
    expect(game.outcomes.slice(at.outcomes)).toEqual([call]);
  }, 60_000);
});

describe('the tip after your own mistake (#62)', () => {
  /** ten minutes standing still: every set to you drops, and your team-mates' errors and their blocks end the other rallies */
  function losses(tip: boolean) {
    const game = headlessGame('rally', 'OPP', 5);
    (game.host.settings as Settings).flashbackTip = tip;
    const mode = game.mode as MiniRally;
    const me = game.seat.athlete;
    const lost = { yours: 0, tipYours: 0, other: 0, tipOther: 0 };
    let [away, home, said, yourBall] = [0, 0, game.said.length, false];
    for (let f = 0; f < 60 * 600; f++) {
      // (whether the ball was yours, as the rally stood before its last step)
      if (game.sim.ballLive) yourBall = mode.userBall();
      game.frame();
      if (mode.scoreAway === away && mode.scoreHome === home) continue;
      const won = mode.scoreHome !== home;
      [away, home] = [mode.scoreAway, mode.scoreHome];
      const tipped = game.said.slice(said).includes('flashback tip');
      said = game.said.length;
      // yours: a ball that was yours to play (a set to you, a serve or an attack at you) dropped. Not
      // yours: a point won, a team-mate's touch the last (out, in the net, a shank) or their block (a stuff)
      const lt = game.sim.ball.lastTouch!;
      const stuffed = lt.side === -1 && lt.kind === 'block';
      const yours = !won && !stuffed && (lt.athlete === me || yourBall);
      if (yours) {
        lost.yours++;
        if (tipped) lost.tipYours++;
      } else {
        lost.other++;
        if (tipped) lost.tipOther++;
      }
    }
    return lost;
  }

  it("comes up every time a ball of yours lost the point, never on a team-mate's error, their block or a point you won", () => {
    const lost = losses(true);
    expect(lost.yours).toBeGreaterThan(0);
    expect(lost.tipYours).toBe(lost.yours);
    expect(lost.other).toBeGreaterThan(3);
    expect(lost.tipOther).toBe(0);
  }, 300_000);

  it('switched off in Settings it never comes up', () => {
    const lost = losses(false);
    expect(lost.yours).toBeGreaterThan(0);
    expect(lost.tipYours + lost.tipOther).toBe(0);
  }, 300_000);
});

describe('going back to before your own set (#62)', () => {
  it('as setter, RMB on the same pass sets again: one press per ball is per ball played, not per ball ever', () => {
    const game = headlessGame('rally', 'S', 31);
    const mode = game.mode as MiniRally;
    const me = game.seat.athlete;
    const idle = { ...game.seat.intent, pressed: [], released: [], held: [], keys: [] };
    // (RMB is the block button: on a ball dropping onto you it is the set's catch)
    const press = { ...idle, pressed: ['block' as const], held: ['block' as const] };
    /** the pass is coming down onto you */
    const dropping = () => mode.userSetsNext() && game.sim.ball.state.v.y < 0 && game.sim.contact.wantsSet(me);
    /** play on to the moment the pass drops onto you, and press RMB there */
    const setIt = () => {
      for (let f = 0; f < 60 * 60 && !dropping(); f++) game.frame(idle);
      expect(dropping()).toBe(true);
      game.frame(press);
      return game.sim.simTime;
    };
    const pass = () => game.sim.ball.lastTouch;
    const pressedAt = setIt();
    const first = pass();
    expect(me.action?.kind).toBe('set');
    // (the last moment kept before the press, with the pass already in the air)
    const to = mode
      .tapeMoments()
      .filter((m) => m > first!.t && m < pressedAt - 1 / 60)
      .at(-1);
    expect(to).toBeDefined();
    rewind(game, game.sim.simTime - to!, idle);
    expect(pass()).toBe(first);
    expect(me.action?.kind).not.toBe('set');
    setIt();
    expect(pass()).toBe(first);
    expect(me.action?.kind).toBe('set');
  }, 60_000);

  it('a pin picked after the ball showed over the tape is set, though the first time the key came before it', () => {
    // (the one-hand pass of tests/setting.test.ts: high, from 3 m off the net, down over the tape onto a setter at the net)
    const options: SetOption[] = [
      { target: { x: -4.05, y: 3.25, z: 0.9 }, apex: 4.9, hitter: null, label: 'OH High', key: 'OH' },
      { target: { x: 0.3, y: 3.1, z: 0.6 }, apex: 3.5, hitter: null, label: 'MB 1', key: 'MB', fast: true },
    ];
    // what your keys have done: in the game it is the drill's, and goes back with it
    const calls: { presses: number; pick: SetterKey | null } = { presses: 0, pick: null };
    const s = scene({
      seed: 3,
      drill: {
        setOptions: () => options,
        userSetsNext: () => true,
        setPick: () => calls.pick,
        setPresses: () => calls.presses,
        canServe: () => false,
      },
    });
    const { sim } = s;
    const me = s.athlete('S', 1, { x: SETTER_SPOT.x, z: 0.25, yaw: Math.PI / 2 }, { user: true });
    const P = sim.contact.handsPoint(me, new THREE.Vector3());
    const v = { x: 0, y: 0, z: 0 };
    const from = { x: 0, y: 0.85, z: 3 };
    const { T } = solveApex(from, { x: P.x, y: 2.57, z: -0.06 }, 5.5, { x: 0, y: 0, z: 0 }, v);
    s.send({ from, v }, { athlete: null, kind: 'pass', side: 1 });
    const pickOH = () => {
      calls.presses++;
      calls.pick = 'OH';
    };
    /** up for it, to be at the top of the jump as it comes (as in tests/setting.test.ts): it shows as a one-hand ball */
    const upForIt = () => {
      s.run(T - 0.4 - sim.simTime);
      me.hop(me.computeJumpHeight());
      s.step();
    };
    /** the set the bar shows, just before the ball comes */
    const shown = () => {
      s.run(T - 0.2 - sim.simTime);
      const pre = sim.contact.setPreview(me);
      expect(pre?.oneHand).toBe(true);
      return pre?.option?.key;
    };
    const before = Snapshot.take([sim, calls]);
    // the first time: the key before the ball showed over the tape. One hand sets the middle
    pickOH();
    upForIt();
    expect(shown()).toBe('MB');
    // back to before that key, and pressed once the ball showed: the pin is yours
    before.restore();
    upForIt();
    pickOH();
    expect(shown()).toBe('OH');
  });
});
