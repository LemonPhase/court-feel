import { MATCH } from '../config';

/**
 * The six jobs on a team's side of the court, as the team's coordinator hands them out
 * (src/ai/team.ts): the setter, the front-row outside (the left pin), the front-row middle, the
 * opposite, the back-row outside (the pipe) and the libero's place in the back row. A rotation
 * changes who holds each job, not the jobs.
 */
export type Slot = 'S' | 'OH1' | 'MB' | 'OPP' | 'OH2' | 'L';
const SLOTS: readonly Slot[] = ['S', 'OH1', 'MB', 'OPP', 'OH2', 'L'];

/** one of the six who start the set, by their place in the line-up (`MATCH.order`) */
export type Starter = (typeof MATCH.order)[number];
/** one of the seven: the six, and the libero */
export type Member = Starter | 'L';
/** a place in the rotational order: 1 right back, 2 right front, 3 middle front, 4 left front, 5 left back, 6 middle back */
export type CourtPos = number;
type Spot = { x: number; z: number };

/** the order the six serve in: the one who starts at 1 first, then the one at 2 */
export const SERVICE_ORDER: readonly Starter[] = MATCH.order;
const N = SERVICE_ORDER.length;
export const COURT_POSITIONS: readonly CourtPos[] = SERVICE_ORDER.map((_, i) => i + 1);
const FRONT: readonly CourtPos[] = MATCH.rows.front;
const BACK: readonly CourtPos[] = MATCH.rows.back;

/**
 * One team's rotation (FIVB 7.6): who is at which of the six places, so who serves, who is in the
 * front row and who the libero is on for. It turns one place clockwise each time the team wins the
 * serve back: the player at 2 goes to 1 and serves. The line-up is `MATCH.order`.
 */
export class Rotation {
  /** how many times the team has rotated since the line-up (0 to 5: six turns bring everyone back) */
  turns = 0;

  /** the starter at court position `pos` */
  at(pos: CourtPos): Starter {
    return SERVICE_ORDER[(pos - 1 + this.turns) % N];
  }

  /** where in the order a starter is */
  posOf(m: Starter): CourtPos {
    return ((((SERVICE_ORDER.indexOf(m) - this.turns) % N) + N) % N) + 1;
  }

  /** the team won the serve back */
  rotate(): void {
    this.turns = (this.turns + 1) % N;
  }

  /** a new set: back to the line-up */
  reset(): void {
    this.turns = 0;
  }

  /** whose turn it is to serve: the player at 1 */
  get server(): Starter {
    return this.at(1);
  }

  frontRow(m: Starter): boolean {
    return FRONT.includes(this.posOf(m));
  }

  /** the setter is in the front row: two hitters at the net with them, the opposite attacks from the back row */
  get setterFront(): boolean {
    return this.frontRow('S');
  }

  /** the middle in the front row, or the one in the back row */
  private middle(front: boolean): Starter {
    return this.frontRow('MBa') === front ? 'MBa' : 'MBb';
  }

  /**
   * The middle the libero is on the court for: the back-row one (FIVB 19.3.2), unless it is that
   * middle's turn to serve and the team is `serving`. The libero does not serve, so the middle
   * stays on to serve and to defend until the serve is lost. Null: the libero is off the court.
   */
  liberoFor(serving: boolean): Starter | null {
    const m = this.middle(false);
    return serving && this.server === m ? null : m;
  }

  /** the one of the seven who is off the court */
  bench(serving: boolean): Member {
    return this.liberoFor(serving) ?? 'L';
  }

  /** who holds each job this rotation */
  jobs(serving: boolean): Record<Slot, Member> {
    const a = this.frontRow('OHa');
    return {
      S: 'S',
      OH1: a ? 'OHa' : 'OHb',
      MB: this.middle(true),
      OPP: 'OPP',
      OH2: a ? 'OHb' : 'OHa',
      L: this.liberoFor(serving) ? 'L' : this.middle(false),
    };
  }

  /** the job of the player whose turn it is to serve */
  get serverSlot(): Slot {
    const jobs = this.jobs(true);
    return SLOTS.find((s) => jobs[s] === this.server) ?? 'S';
  }

  /** where in the order a job stands (the libero stands in the place of the middle it is on for) */
  posOfSlot(slot: Slot): CourtPos {
    const who = this.jobs(true)[slot];
    return this.posOf(who === 'L' ? this.middle(false) : who);
  }

  /** where a job stands while its own team serves, until the serve is hit (`MATCH.serveLine`: team frame) */
  serveSpot(slot: Slot): Spot {
    return MATCH.serveLine[this.posOfSlot(slot) - 1];
  }
}

/**
 * The order at the serve (FIVB 7.4): each front-row player nearer the net than the back-row player
 * behind them, and each player on their own side of the ones beside them in their row. `spots` are
 * in the team's frame (`x` to its right, `z` from the net), by court position. `serving`: the
 * server is free of it (7.4.3). The first two places found out of order (the one that should be in
 * front or to the left first), or null.
 */
export function outOfOrder(spots: Record<CourtPos, Spot>, serving = false): [CourtPos, CourtPos] | null {
  const free = (p: CourtPos) => serving && p === 1;
  for (let i = 0; i < FRONT.length; i++) {
    const f = FRONT[i];
    const b = BACK[i];
    if (!free(b) && spots[f].z >= spots[b].z) return [f, b];
  }
  for (const row of [FRONT, BACK])
    for (let i = 0; i + 1 < row.length; i++) {
      const l = row[i];
      const r = row[i + 1];
      if (!free(l) && !free(r) && spots[l].x >= spots[r].x) return [l, r];
    }
  return null;
}
