import { loaded, mapsMadeIn, moduleMaps } from './weak';
import type { Athlete } from '../../../../src/game/athlete';
import type { Brain } from '../../../../src/game/brains';
import type { Action } from '../../../../src/game/athlete';
import { drillGame } from '../../latency-timing/lib/drillGame';
import { capture, restore, type Snap } from './snapshot';

// What the server's own game does while a touch is still on its way to it.
//
// The Mini Rally with twelve brains (the latency experiments' rallies). Every time an athlete
// touches the ball, the game is put back to the start of that frame (./snapshot.ts) and played on
// with that one touch held back, as it would be for a server that has not heard of it yet: the
// ball flies on untouched and everybody else plays what they see. What happens in the next 150 ms
// is written down, the game is put back again, and it is played as it really went, which is the
// baseline the held-back game is read against. The brains stand in for people: the athlete whose
// touch is held back keeps doing what its brain does, only its touch does not land.

/** the furthest a touch is held back (ticks): 150 ms */
export const WINDOW = 18;

export interface Seen {
  /** ticks after the touch's own tick (0 is that tick) */
  dt: number;
  /** the athlete's index, -1 for the ball */
  who: number;
  what: string;
}

export interface Fork {
  seed: number;
  tick: number;
  kind: string;
  /** the toucher's index */
  who: number;
  /** what happened with the touch held back, and what happened in the same ticks as the game really went */
  held: Seen[];
  real: Seen[];
  /** every athlete's place at the end of each tick of the window, held back and real: [dt][athlete] = x, y, z */
  heldAt: Float32Array[];
  realAt: Float32Array[];
}

export interface ForkRun {
  forks: Fork[];
  /** one line a touch of the game as it really went (to check that putting the game back changes nothing) */
  lines: string[];
  /** values the copy of the whole game holds */
  size: number;
  captures: number;
  /** touches made in a frame the game was not copied before (they are not forked) */
  missed: number;
}

interface ContactInside {
  setPressFor: WeakMap<Athlete, unknown>;
  resolveSwing(a: Athlete, act: Action): void;
}

/** a touch needs the ball this near an athlete's body, from the feet to the top of the reach (m): the game is only copied when one is */
const NEAR = 1.7;

// (every module of the game is loaded by now)
loaded();
/**
 * State the game keeps outside every object, each a module's own: the AI's give-way memory
 * (src/ai/giveWay.ts) and the stand-in athletes a run is planned with (src/game/approach.ts). See
 * ./weak.ts for how each is found.
 */
const GIVE_WAY: object[] = mapsMadeIn('giveWay');
const STAND_INS: object[] = moduleMaps('approach');
/** how many pieces of it were found: 3 when the experiment's file is set up as ./weak.ts says */
export const MODULE_PARTS = GIVE_WAY.length + STAND_INS.length;

export interface ForkOptions {
  seed: number;
  seconds: number;
  /** fork at every touch (false: only play the game, for its touch lines) */
  fork: boolean;
  /**
   * The frames a touch is known to fall in (from a run of the same seed that was only watched):
   * the game is copied before those frames alone. Without it, it is copied before every frame the
   * ball is near somebody, which is slow.
   */
  frames?: ReadonlySet<number>;
  /** hold nobody's touch back: the held-back stretch should then be the game as it really goes (a check of the copy) */
  holdNobody?: boolean;
  /** leave one piece of the modules' own state out of the copy (to show whether it matters) */
  leaveOut?: 'give way' | 'stand-ins';
}

/** the frame a tick is played in (two ticks a frame) */
export const frameOf = (tick: number): number => Math.floor((tick - 1) / 2);

export function forkRallies(o: ForkOptions): ForkRun {
  const lines: string[] = [];
  const forks: Fork[] = [];
  const athletes: Athlete[] = [];
  let ticks = 0;
  /** what is being written down: the game as it goes, or a held-back stretch */
  let log: Seen[] = [];
  let base = 0;
  let holding: Athlete | null = null;
  /** the held-back touch is one a brain makes itself: its whole step is held */
  let holdBrain = false;
  let quiet = false;
  /** touches of the frame being played: who, what, on which tick, and whether a brain made it itself */
  let frameTouches: { a: Athlete; kind: string; tick: number; brain: boolean }[] = [];
  const now = (): number => ticks + 1;
  const note = (who: number, what: string): void => void log.push({ dt: now() - base, who, what });

  const game = drillGame('rally', 'S', {
    seed: o.seed,
    autoUser: true,
    instrument: (sim) => {
      // ---- a held-back athlete's touch does not land
      const cs = sim.contact;
      const realPass = cs.tryPass.bind(cs);
      cs.tryPass = (a, act) => (a === holding ? false : realPass(a, act));
      const realSet = cs.trySet.bind(cs);
      cs.trySet = (a, act) => (a === holding ? false : realSet(a, act));
      const realBlock = cs.tryBlock.bind(cs);
      cs.tryBlock = (a, act) => (a === holding ? false : realBlock(a, act));
      const inside = cs as unknown as ContactInside;
      const realSwing = inside.resolveSwing.bind(cs);
      inside.resolveSwing = (a, act) => {
        if (a !== holding) realSwing(a, act);
      };
      // (a brain that plays the ball itself, the AI setter: its step is what is held back)
      const realSetBrain = sim.setBrain.bind(sim);
      const wrapped = new WeakSet<Brain>();
      sim.setBrain = (a: Athlete, b: Brain): void => {
        if (!wrapped.has(b)) {
          wrapped.add(b);
          const realStep = b.step.bind(b);
          b.step = (dt, g) => {
            if (!(holdBrain && b.athlete === holding)) realStep(dt, g);
          };
        }
        realSetBrain(a, b);
      };
      return {
        athlete: (a) => {
          const i = athletes.length;
          athletes.push(a);
          const realStart = a.startAction.bind(a);
          a.startAction = (kind, t) => {
            note(i, `act:${kind}`);
            return realStart(kind, t);
          };
          const realJump = a.jumpPress.bind(a);
          a.jumpPress = () => {
            const ok = realJump();
            if (ok) note(i, 'jump');
            return ok;
          };
          const realDive = a.dive.bind(a);
          a.dive = (yaw) => {
            if (a.state === 'ground' || a.state === 'land') note(i, 'dive');
            realDive(yaw);
          };
        },
        contact: (ev) => {
          const i = athletes.indexOf(ev.athlete);
          const miss = ev.grade === 'Miss' || ev.speed <= 0;
          note(i, miss ? 'miss' : 'touch');
          if (quiet) return;
          lines.push(`${now()} ${ev.athlete.role}${ev.athlete.side} ${ev.kind} ${ev.grade} ${ev.speed.toFixed(6)}`);
          if (!miss) frameTouches.push({ a: ev.athlete, kind: ev.kind, tick: now(), brain: false });
        },
        aiContact: (a, kind, speed) => {
          note(athletes.indexOf(a), 'touch');
          if (quiet) return;
          lines.push(`${now()} ${a.role}${a.side} ${kind} ai ${speed.toFixed(6)}`);
          frameTouches.push({ a, kind, tick: now(), brain: true });
        },
        ballEvent: (e) =>
          note(
            -1,
            e.kind === 'floor'
              ? 'floor'
              : e.kind === 'net' || e.kind === 'tape' || e.kind === 'antenna' || e.kind === 'post'
                ? 'net'
                : e.kind,
          ),
        outcome: () => note(-1, 'point'),
      };
    },
  });
  const sim = game.sim;
  const press = (sim.contact as unknown as ContactInside).setPressFor;
  let size = 0;
  let captures = 0;
  const take = (): { snap: Snap; press: [Athlete, unknown, boolean][]; ticks: number } => {
    const snap = capture([
      sim,
      game.mode,
      game.host,
      game.seat,
      ...(o.leaveOut === 'give way' ? [] : GIVE_WAY),
      ...(o.leaveOut === 'stand-ins' ? [] : STAND_INS),
    ]);
    size = Math.max(size, snap.size);
    captures++;
    return { snap, press: athletes.map((a): [Athlete, unknown, boolean] => [a, press.get(a), press.has(a)]), ticks };
  };
  const put = (s: ReturnType<typeof take>): void => {
    restore(s.snap);
    for (const [a, v, has] of s.press) {
      if (has) press.set(a, v);
      else press.delete(a);
    }
    ticks = s.ticks;
  };
  const places = (): Float32Array => {
    const p = new Float32Array(athletes.length * 3);
    athletes.forEach((a, i) => p.set([a.pos.x, a.pos.y, a.pos.z], i * 3));
    return p;
  };

  /** the forks still waiting for the real game to get through their window */
  const open: { f: Fork; from: number }[] = [];
  const real: Seen[] = [];
  /** each tick's places and the ball's side of the net, as the game really went (index = tick) */
  const realPlaces: Float32Array[] = [];
  let prevZ = 0;
  const frame = (crossings: boolean): void => {
    game.frame(undefined, () => {
      ticks++;
      if (crossings) {
        const z = sim.ball.pos.z;
        if (sim.ball.active && prevZ !== 0 && Math.sign(z) !== Math.sign(prevZ)) log.push({ dt: ticks - base, who: -1, what: 'cross' });
        prevZ = z;
      }
      if (!quiet) realPlaces[ticks] = places();
      else heldPlaces.push(places());
    });
  };
  let heldPlaces: Float32Array[] = [];

  /** the ball is near enough to somebody for a touch within this frame */
  const near = (): boolean => {
    const b = sim.ball.pos;
    for (const a of athletes) {
      const top = a.pos.y + a.standReach + 0.3;
      const dy = b.y < a.pos.y ? a.pos.y - b.y : b.y > top ? b.y - top : 0;
      if (Math.hypot(b.x - a.pos.x, dy, b.z - a.pos.z) < NEAR) return true;
    }
    return false;
  };
  let missed = 0;
  const frames = Math.round(o.seconds * 60);
  for (let f = 0; f < frames; f++) {
    const start = o.fork && (o.frames ? o.frames.has(f) : sim.ball.active && near()) ? take() : null;
    const z0 = prevZ;
    frameTouches = [];
    log = real;
    base = 0;
    const mark = real.length;
    const linesMark = lines.length;
    frame(true);
    if (o.fork && !start) missed += frameTouches.length;
    if (start && frameTouches.length) {
      const touches = frameTouches;
      for (const t of touches) {
        // ---- the same frame again, with this touch held back, and on for the window
        put(start);
        prevZ = z0;
        quiet = true;
        holding = o.holdNobody ? null : t.a;
        holdBrain = t.brain;
        log = [];
        base = t.tick;
        heldPlaces = [];
        while (ticks < t.tick + WINDOW - 1) frame(true);
        const fork: Fork = {
          seed: o.seed,
          tick: t.tick,
          kind: t.kind,
          who: athletes.indexOf(t.a),
          held: log.filter((e) => e.dt >= 0 && e.dt < WINDOW),
          real: [],
          heldAt: heldPlaces.slice(t.tick - start.ticks - 1, t.tick - start.ticks - 1 + WINDOW),
          realAt: [],
        };
        forks.push(fork);
        open.push({ f: fork, from: t.tick });
        holding = null;
        holdBrain = false;
        quiet = false;
      }
      // ---- and as it really goes
      put(start);
      prevZ = z0;
      real.length = mark;
      lines.length = linesMark;
      frameTouches = [];
      log = real;
      base = 0;
      frame(true);
    }
    while (open.length && ticks >= open[0].from + WINDOW - 1) {
      const { f: fork, from } = open.shift()!;
      fork.real = real.filter((e) => e.dt >= from && e.dt < from + WINDOW).map((e) => ({ ...e, dt: e.dt - from }));
      fork.realAt = realPlaces.slice(from, from + WINDOW);
    }
    // (what is behind every open window is not needed again)
    if (f % 600 === 0) {
      const keep = open.length ? open[0].from : ticks;
      let cut = 0;
      while (cut < real.length && real[cut].dt < keep - 4) cut++;
      real.splice(0, cut);
      for (let k = keep - 600; k < keep - 4; k++) if (k >= 0) delete realPlaces[k];
    }
  }
  return { forks: forks.filter((f) => f.realAt.length === WINDOW), lines, size, captures, missed };
}
