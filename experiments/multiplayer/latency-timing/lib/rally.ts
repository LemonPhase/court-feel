import type { PositionId } from '../../../../src/config';
import { drillGame } from './drillGame';
import { HZ, recorder, type Recording } from './record';

// Whole rallies with nobody's hands in them: the Mini Rally, six a side, with the player's athlete
// handed to a brain (`autoUser`, as the start screen's demo and the end-to-end run play it). It is
// the cheapest way to long rallies this code has: nothing is scripted, twelve brains serve, pass,
// set, hit, block and dig, and the judge calls every point.

export interface RallyOptions {
  seed: number;
  /** seconds of play (points and the waits between them) */
  seconds: number;
  /** the position the unused player's athlete is given (it is played by a brain like the rest) */
  pos?: PositionId;
  paceFacts?: boolean;
  /** read the pace facts with the clock where the step left it, as the app's frame loop reads the player's cue */
  readAsTheAppDoes?: boolean;
  /** play with no instrument on: only the touches are listed (to check the instrument changes nothing) */
  bare?: boolean;
}

/** one line a touch: the tick, who, what, how well and how fast. Two games that played the same have the same lines */
export type TouchLine = string;

export function playRallies(o: RallyOptions): { rec: Recording | null; lines: TouchLine[] } {
  const lines: TouchLine[] = [];
  const frames = Math.round(o.seconds * 60);
  let ticks = 0;
  let r: ReturnType<typeof recorder> | null = null;
  const game = drillGame('rally', o.pos ?? 'S', {
    seed: o.seed,
    autoUser: true,
    instrument: (sim) => {
      if (!o.bare) r = recorder(sim, { maxTicks: frames * 2, paceFacts: o.paceFacts, readAsTheAppDoes: o.readAsTheAppDoes });
      const rr = r as ReturnType<typeof recorder> | null;
      return {
        athlete: (a) => rr?.athlete(a),
        contact: (ev) => {
          lines.push(`${ticks + 1} ${ev.athlete.role}${ev.athlete.side} ${ev.kind} ${ev.grade} ${ev.speed.toFixed(6)}`);
          rr?.onContact(ev);
        },
        aiContact: (a, kind, speed) => {
          lines.push(`${ticks + 1} ${a.role}${a.side} ${kind} ai ${speed.toFixed(6)}`);
          rr?.onAiContact(a, kind, speed);
        },
      };
    },
  });
  const rr = r as ReturnType<typeof recorder> | null;
  for (let f = 0; f < frames; f++) {
    game.frame(undefined, () => {
      ticks++;
      rr?.afterStep();
    });
  }
  return { rec: rr ? rr.rec : null, lines };
}

export const seconds = (ticks: number): number => ticks / HZ;
