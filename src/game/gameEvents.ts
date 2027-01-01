import type { Athlete } from './athlete';
import type { TouchKind } from './ballEntity';
import type { ContactEvent } from './contact';
import type { Outcome } from './judge';
import type { MatchReport } from './matchStats';
import type { RefereeCall } from './refereeCall';

/**
 * What a game announces while it plays, by name. The simulation is where almost all of it happens;
 * the display (effects, sound, touch controls) only listens. It lives here, below both, so a
 * listener can name an event without importing the app that owns the emitter.
 */
export type GameEvents = {
  toggleCam: { fp: boolean };
  contact: ContactEvent;
  aiContact: { athlete: Athlete; kind: TouchKind; speed: number };
  outcome: Outcome;
  ballEvent: { kind: string; x: number; y: number; z: number; impact: number };
  /** a float serve has just broken (`BALL.float`): how hard, 0..1 */
  floatBreak: { strength: number };
  crowd: { amount: number; cheer: boolean };
  step: { athlete: Athlete; speed: number };
  land: { athlete: Athlete; impact: number };
  takeoff: { athlete: Athlete };
  /** a team-mate's call to the user (the setter's read of the pass: in system, high, help) */
  setterCall: { athlete: Athlete; call: 'in' | 'semi' | 'out' | 'help' };
  /**
   * A match: the teams have changed ends. In the simulation each team keeps its half (the home team
   * plays on +z: the rule of the frame), so it is the hall that is turned round them: `ends` is 1
   * as the match began and -1 turned half a turn (docs/adr/0019).
   */
  changeEnds: { ends: 1 | -1 };
  /**
   * A match is over, and its banner has had its moment (`MATCH.timing.endScreen`): the result and
   * the player's own numbers. Said once for each match; the app stops the game and shows its end
   * screen.
   */
  matchEnd: MatchReport;
  /** the game went back to an earlier moment (take that ball again, #62): the clock is at `t` again */
  flashback: { t: number };
  /** both teams are ready and the first referee whistles for the serve, `side`'s (FIVB 12.3) */
  serveWhistle: { side: 1 | -1 };
  /**
   * A rally is called: what for, and whose (`RefereeCall`), once for each. `over`: it was the last of
   * a set (or of the match); `changeCourts`: the teams change ends after it. Said before `point`.
   */
  call: RefereeCall & { over: boolean; changeCourts: boolean };
  /** a point ended (Mini Rally): ours or theirs, and the score after it (ours first) */
  point: { won: boolean; home: number; away: number };
};
