import { MATCH, type BestOf } from '../config';

export type { BestOf };

type Side = 1 | -1;

/** what a point did to the match, for whoever runs it to act on */
export interface PointCall {
  /** this point won a set: for whom (null: the set goes on) */
  set: Side | null;
  /** it won the match too */
  match: Side | null;
  /** the teams change ends now: after a set, and in the deciding set when the first team gets to `MATCH.set.changeAt` */
  changeEnds: boolean;
  /** the serve changed hands: the team that won the point rotates */
  sideOut: boolean;
}

/**
 * The score of a match, by the rules (`MATCH.set`): rally points, a set at 25 with two clear, the
 * deciding set at 15, the match to whoever wins more than half of `bestOf` sets. It says who
 * serves (the winner of the last point; the first serve of a set by the toss and by turns) and
 * when the teams change ends. It knows nothing of the court: `home` is 1 and `away` is -1, as a
 * team's side is everywhere else.
 */
export class MatchScore {
  home = 0;
  away = 0;
  setsHome = 0;
  setsAway = 0;
  /** the sets played, in order */
  readonly sets: { home: number; away: number }[] = [];
  /** who serves the next ball */
  serving: Side;
  /** who won the match (null: it is still on) */
  over: Side | null = null;
  /** who served first in the set now on */
  private first: Side;
  /** the deciding set's change of ends has been made */
  private turned = false;

  /**
   * `toss`: the coin, for the first serve of the first set and of a deciding set (FIVB 12.1.1).
   * The rules toss for the side too before a deciding set (7.1); here the teams change ends as
   * after any other set, which is one of the two results that toss can give.
   */
  constructor(
    readonly bestOf: BestOf,
    private readonly toss: () => Side,
  ) {
    this.first = this.serving = toss();
  }

  /** the set now on (or the last one, once the match is over), counted from 1 */
  get setNo(): number {
    return this.sets.length + (this.over ? 0 : 1);
  }

  /** the sets a team needs for the match */
  private get toWin(): number {
    return (this.bestOf + 1) / 2;
  }

  /** the set now on decides the match: each team is one set from it (a match of one set has none) */
  get deciding(): boolean {
    return this.bestOf > 1 && this.setsHome === this.toWin - 1 && this.setsAway === this.toWin - 1;
  }

  /** the points the set now on is played to */
  get target(): number {
    return this.deciding ? MATCH.set.decider : MATCH.set.points;
  }

  private wins(mine: number, theirs: number): boolean {
    return mine >= this.target && mine - theirs >= MATCH.set.lead;
  }

  /** who wins the set with the next point, if anyone */
  get setPoint(): Side | null {
    if (this.over) return null;
    if (this.wins(this.home + 1, this.away)) return 1;
    return this.wins(this.away + 1, this.home) ? -1 : null;
  }

  /** who wins the match with the next point, if anyone */
  get matchPoint(): Side | null {
    const s = this.setPoint;
    if (!s) return null;
    return (s === 1 ? this.setsHome : this.setsAway) === this.toWin - 1 ? s : null;
  }

  /** `winner` won the rally */
  point(winner: Side): PointCall {
    if (this.over) throw new Error('the match is over: no point is played after it');
    const call: PointCall = { set: null, match: null, changeEnds: false, sideOut: winner !== this.serving };
    if (winner === 1) this.home++;
    else this.away++;
    this.serving = winner;
    const mine = winner === 1 ? this.home : this.away;
    const theirs = winner === 1 ? this.away : this.home;
    if (!this.wins(mine, theirs)) {
      // the deciding set: ends are changed once, when the leading team gets there
      if (this.deciding && !this.turned && mine === MATCH.set.changeAt) {
        this.turned = true;
        call.changeEnds = true;
      }
      return call;
    }
    call.set = winner;
    this.sets.push({ home: this.home, away: this.away });
    if (winner === 1) this.setsHome++;
    else this.setsAway++;
    if ((winner === 1 ? this.setsHome : this.setsAway) === this.toWin) {
      this.over = call.match = winner;
      return call;
    }
    this.home = this.away = 0;
    this.turned = false;
    call.changeEnds = true;
    // the next set starts with the team that did not serve first in this one; a deciding set with a new toss
    this.first = this.deciding ? this.toss() : (-this.first as Side);
    this.serving = this.first;
    return call;
  }
}
