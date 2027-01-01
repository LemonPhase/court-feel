import type { Athlete } from './athlete';
import type { Touch, TouchKind } from './ballEntity';
import type { Outcome } from './judge';

/**
 * What the referees call when a rally ends: the words a player would use for it, the official hand
 * signal (FIVB Official Volleyball Rules 2025-2028, Diagram 11), and which of the two referees blows
 * the whistle. They are never wrong: the call is read from what the simulation saw. It says what
 * happened; how the referees show it is the display's (src/character/refereeSignals.ts).
 */

type Side = 1 | -1;

/** the hand signals for the nature of a fault, by what they say (the number is Diagram 11's) */
export type FaultSignal =
  | 'toss' // 10
  | 'delay' // 11
  | 'block' // 12
  | 'rotation' // 13
  | 'in' // 14
  | 'out' // 15
  | 'catch' // 16
  | 'double' // 17
  | 'four' // 18
  | 'net' // 19
  | 'reach' // 20
  | 'attack' // 21
  | 'penetration' // 22
  | 'touched'; // 24

/** of those, the ones Diagram 11 gives the second referee too (its S); the rest are the first's alone */
export const SECOND_MAY_SHOW: readonly FaultSignal[] = ['block', 'rotation', 'out', 'net', 'attack', 'penetration'];

export interface RefereeCall {
  /** the banner's words */
  words: string;
  signal: FaultSignal;
  /** who blows: once one has, the other does not (22.2.1.2) */
  whistle: 'first' | 'second';
  /** both show the fault, whoever blew (a back-row or libero fault: 22.2.3.3) */
  both: boolean;
  /** the team that wins the rally, and serves next */
  winner: Side;
  /** the half of the court the signal is made towards */
  side: Side;
  /** the player pointed out after it, where one is (null: nobody) */
  player: Athlete | null;
  /** the line pointed at, for the signal that points at one (22) */
  line?: 'centre' | 'end';
}

/** a fault the drill calls itself, not the judge: its words, its signal, and whose call it is (23.3.2.3, 24.3.2) */
export type Fault =
  | 'LIFT'
  | 'FOUR TOUCHES'
  | 'DOUBLE CONTACT'
  | 'SERVE FAULT'
  | 'BLOCKED THE SERVE'
  | 'OUT OF ROTATION'
  | '8 SECONDS'
  | 'TOSS NOT HIT'
  | 'FOOT FAULT'
  | 'BACK-ROW BLOCK'
  | 'BACK-ROW ATTACK'
  | 'LIBERO ATTACK'
  | "ATTACK OFF THE LIBERO'S SET";

/** the team's own hit that sent a ball out, as the banner names it */
const OFF: Partial<Record<TouchKind, string>> = { pass: 'PASS', dig: 'DIG', set: 'SET', spike: 'HIT', tip: 'TIP', free: 'PASS' };

type Rule = Pick<RefereeCall, 'signal' | 'whistle' | 'both' | 'line'>;
const first = (signal: FaultSignal, more: Partial<Rule> = {}): Rule => ({ signal, whistle: 'first', both: false, ...more });
const second = (signal: FaultSignal, more: Partial<Rule> = {}): Rule => ({ signal, whistle: 'second', both: false, ...more });

/**
 * `SERVE FAULT` (the serving team plays its own serve) is 12.6.2.1, whose signal is the net's (19).
 * `TOSS NOT HIT` (12.4.2) has no signal of its own: 10 is the one the rules name for the whole of
 * 12.4, how a serve is made. The second referee stands on the blockers' side, so a back-row block is
 * theirs to see; the attack, from above the net, is the first's.
 */
export const FAULTS: Record<Fault, Rule> = {
  LIFT: first('catch'),
  'FOUR TOUCHES': first('four'),
  'DOUBLE CONTACT': first('double'),
  'SERVE FAULT': first('net'),
  'BLOCKED THE SERVE': first('block'),
  'OUT OF ROTATION': second('rotation'),
  '8 SECONDS': first('delay'),
  'TOSS NOT HIT': first('toss'),
  'FOOT FAULT': first('penetration', { line: 'end' }),
  'BACK-ROW BLOCK': second('block', { both: true }),
  'BACK-ROW ATTACK': first('attack', { both: true }),
  'LIBERO ATTACK': first('attack', { both: true }),
  "ATTACK OFF THE LIBERO'S SET": first('attack', { both: true }),
};

/** the call of a fault by `by`'s team; `player`: the one who is pointed out */
export function faultCall(fault: Fault, by: Side, player: Athlete | null = null): RefereeCall {
  return { words: fault, ...FAULTS[fault], winner: -by as Side, side: by, player };
}

/** the serve, the attack or the block that is deciding the rally, and what the other team has done with it */
interface Sent {
  touch: Touch;
  /** the other team's hits since (a block is none) */
  hits: number;
}

/**
 * The rally as the referee has it in mind: who attacked last, and what was done with it. A ball is
 * the attacker's point while the other team has had no more than one hit at it, as a scorer counts a
 * kill and an ace (`MatchStats`): "ball down" says nothing of who won it. A block sent back at the
 * hitters is the blockers' in the same way.
 */
export class RallyRecord {
  private last: Touch | null = null;
  private sent: Sent | null = null;
  private block: Sent | null = null;
  /** who has just hit the ball twice in a row, which nobody may (9.1.1), or null */
  twice: Athlete | null = null;

  /** a new touch (each is counted once, whoever asks first) */
  see(t: Touch | null): void {
    if (!t || t === this.last) return;
    // (a block is not a hit: who blocked may play the ball next, 14.4.2. The server's own serve is a fault of its own)
    const hit = (x: Touch | null) => x && x.kind !== 'block' && x.kind !== 'serve' && x.kind !== 'feed';
    this.twice = hit(this.last) && hit(t) && t.athlete === this.last?.athlete ? t.athlete : null;
    this.last = t;
    // (one that came off soft and up is there for the hitters to play again: what they do with it is theirs)
    if (t.kind === 'block') this.block = t.recycle ? null : { touch: t, hits: 0 };
    else if (t.side === this.block?.touch.side) this.block = null;
    else if (this.block) this.block.hits++;
    // (a joust decides anew: what was sent over before it is played out, and the team it falls to has three hits, 9.1.2.2)
    if (t.joust) this.sent = null;
    if (t.kind === 'serve' || t.kind === 'spike' || t.kind === 'tip') this.sent = { touch: t, hits: 0 };
    else if (t.side === this.sent?.touch.side) this.sent = null;
    else if (this.sent && t.kind !== 'block') this.sent.hits++;
  }

  /** the next rally starts with nothing in mind */
  clear(): void {
    this.last = null;
    this.sent = null;
    this.block = null;
    this.twice = null;
  }

  /** the call of a rally the judge has ended (`refSide`: the side along x the referee's stand is on) */
  call(o: Outcome, refSide: Side): RefereeCall {
    const lt = this.last;
    const call = (words: string, rule: Rule, side: Side = o.side, player: Athlete | null = null): RefereeCall => ({
      words,
      ...rule,
      winner: o.winner,
      side,
      player,
    });
    const loser = -o.winner as Side;
    const serve = lt?.kind === 'serve';
    // a serve that never made it over the net (12.6.2.1): off it, back or under it; or short of it
    const back = o.side === lt?.side;
    if (serve && o.netTouch && (o.kind === 'under-net' || (back && (o.kind === 'in' || o.kind === 'out'))))
      return call('SERVE IN THE NET', first('net'), loser);
    if (serve && back && o.kind === 'in') return call('SERVE SHORT', first('net'), loser);
    switch (o.kind) {
      case 'under-net':
        return call('UNDER THE NET', first('penetration', { line: 'centre' }), loser);
      case 'their-space':
        return call('IN THEIR SPACE', first('reach'), loser, lt?.athlete);
      // the crossing space by each antenna is watched by the referee on that side
      case 'antenna':
      case 'outside-antenna':
      case 'interference': {
        const words = o.kind === 'antenna' ? 'ANTENNA' : o.kind === 'interference' ? 'INTERFERENCE' : 'OUTSIDE ANTENNA';
        return call(words, o.x * refSide < 0 ? second('out') : first('out'), loser);
      }
    }
    const attack = lt?.kind === 'spike' || lt?.kind === 'tip';
    const words = this.words(o);
    if (o.kind === 'in') return call(words, first('in'));
    // Out. Straight off an attack, a serve or a ball sent over it is "out"; off the team that touched it
    // on its own side it is "ball touched", and nothing else, whoever's hit it was: a dig, or a set nobody
    // got to (guidelines 28.11). Off the block and out on the hitter's side, or an attack off the net and
    // out on it, it is "out" and the player is pointed at, so that nobody takes it for the other.
    if (lt?.kind === 'block' && !back) return call(words, first('out'), o.side, lt.athlete);
    if (back && attack && o.netTouch) return call(words, first('out'), o.side, lt.athlete);
    return call(words, first(back && !serve ? 'touched' : 'out'));
  }

  /** the words for a ball that came down: in, or out */
  private words(o: Outcome): string {
    const lt = this.last;
    const sent = this.sent;
    const out = o.kind === 'out';
    // the serve's or the attack's point: nobody, or one hit that could not keep it up, after it
    if (sent && sent.touch.side === o.winner && sent.hits <= 1) {
      if (sent.touch.kind === 'serve') return 'ACE';
      if (lt?.kind === 'block' && out) return 'BLOCK OUT';
      return sent.touch.athlete?.isUser ? 'YOUR KILL' : 'KILL';
    }
    if (lt?.joust) return out ? 'OUT OFF THE JOUST' : 'JOUST';
    // the block's: put down, or one hit that could not keep it up
    if (this.block && this.block.touch.side === o.winner && this.block.hits <= 1) return this.block.touch.joust ? 'JOUST' : 'BLOCKED';
    if (lt?.kind === 'block') return out ? 'BLOCK OUT' : o.side === lt.side ? 'DROPPED' : 'BLOCKED';
    if (lt?.kind === 'serve') return out ? 'SERVE OUT' : 'IN';
    if (o.side !== lt?.side) return out ? 'OUT' : 'IN';
    if (o.netTouch && (lt.kind === 'spike' || lt.kind === 'tip')) return 'INTO THE NET';
    // (the sign for it is "ball touched": say by what, or it looks like the other team's touch)
    return out ? `OUT OFF THE ${OFF[lt.kind] ?? 'TOUCH'}` : 'DROPPED';
  }
}
