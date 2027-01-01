import { COURT, MATCH, type PositionId } from '../config';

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
/** who the player is of the seven: the outside who starts at 2 and the middle who starts at 3, both in the front row */
export const USER_MEMBER: Record<PositionId, Member> = { S: 'S', OH: 'OHa', MB: 'MBa', OPP: 'OPP', L: 'L' };
/** the six places of the order, as players say them (position 1 first) */
export const PLACES: readonly string[] = ['right back', 'right front', 'middle front', 'left front', 'left back', 'middle back'];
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

  /** turn the line-up until `m` stands at `pos` (a drill picks its rotation by your place) */
  seat(m: Starter, pos: CourtPos): void {
    this.turns = (((SERVICE_ORDER.indexOf(m) - (pos - 1)) % N) + N) % N;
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

  /**
   * The setter is at 1, so the opposite is at left front (4) and the outside at right front (2). In
   * serve receive each plays the pin it stands at for that rally, the opposite on the left
   * (`TeamAI.pinsSwapped`; `MATCH.receive` says why, and what was turned down).
   */
  get oppositeLeft(): boolean {
    return this.server === 'S';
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
}

/**
 * The order at the serve (FIVB 7.4), which is the receiving team's: each front-row player nearer
 * the net than the back-row player behind them, and each player on their own side of the ones
 * beside them in their row. The serving team is not asked: since the 2025-2028 rules it is free to
 * stand anywhere on its own court (it had to be in order too, bar the server; from issue #186 and
 * federation summaries of the change, the rule book itself not read). `spots` are in the team's
 * frame (`x` to its right, `z` from the net), by court position. The first two places found out of
 * order (the one that should be in front or to the left first), or null.
 */
export function outOfOrder(spots: Record<CourtPos, Spot>): [CourtPos, CourtPos] | null {
  for (let i = 0; i < FRONT.length; i++) {
    const f = FRONT[i];
    const b = BACK[i];
    if (spots[f].z >= spots[b].z) return [f, b];
  }
  for (const row of [FRONT, BACK])
    for (let i = 0; i + 1 < row.length; i++) {
      const l = row[i];
      const r = row[i + 1];
      if (spots[l].x >= spots[r].x) return [l, r];
    }
  return null;
}

/** which side of another player one is on, as the team faces the net */
export type Beside = 'in front of' | 'behind' | 'left of' | 'right of';
const ACROSS: Record<Beside, Beside> = { 'in front of': 'behind', behind: 'in front of', 'left of': 'right of', 'right of': 'left of' };

/**
 * The players the one at `pos` must stay in order with until the serve (7.4.2): the one in front
 * of or behind them, and the one or two beside them in their row; `keep` is the side of each they
 * must be on.
 */
export function neighbours(pos: CourtPos): { other: CourtPos; keep: Beside }[] {
  const front = FRONT.includes(pos);
  const row = front ? FRONT : BACK;
  const i = row.indexOf(pos);
  const out: { other: CourtPos; keep: Beside }[] = [{ other: (front ? BACK : FRONT)[i], keep: front ? 'in front of' : 'behind' }];
  if (i > 0) out.push({ other: row[i - 1], keep: 'right of' });
  if (i + 1 < row.length) out.push({ other: row[i + 1], keep: 'left of' });
  return out;
}

/**
 * The first of those the player at `pos` is on the wrong side of, by more than `slack` m: the side
 * they are on (`was`) and the one they must be on (`keep`). Null: in order. `spots` as for
 * `outOfOrder`, which gives no slack: it is the line-up's own check, this one a player's.
 */
export function wrongSide(
  pos: CourtPos,
  spots: Record<CourtPos, Spot>,
  slack: number,
): { other: CourtPos; was: Beside; keep: Beside } | null {
  for (const n of neighbours(pos))
    if (past(n.keep, spots[pos], spots[n.other]) > slack) return { other: n.other, was: ACROSS[n.keep], keep: n.keep };
  return null;
}

/** how far (m) a player at `me`, who must stay `keep` the one at `o`, is past them (below 0: still in order) */
export function past(keep: Beside, me: Spot, o: Spot): number {
  return keep === 'in front of' ? me.z - o.z : keep === 'behind' ? o.z - me.z : keep === 'right of' ? o.x - me.x : me.x - o.x;
}

/** the middle of each place, 1 to 6: a third of the court wide, the front three between the net and the 3 m line, the back three behind it */
export const PLACE_SPOTS: Record<CourtPos, Spot> = Object.fromEntries(
  [FRONT, BACK].flatMap((row, back) =>
    row.map((p, i) => [
      p,
      { x: ((i - 1) * COURT.width) / FRONT.length, z: back ? (COURT.attackLine + COURT.halfLength) / 2 : COURT.attackLine / 2 },
    ]),
  ),
);

/** your team's rotation as the map and the floor lines show it (`Match.rotationView`) */
export interface RotationView {
  /** the six on the court, where they are or are to stand (m, `x` to the right, `z` from the net) */
  players: { pos: CourtPos; role: PositionId; x: number; z: number; you: boolean }[];
  /** the ones you must stay in order with at their serve, and whether you are; none on our serve or while you are off */
  links: { to: CourtPos; keep: Beside; ok: boolean }[];
  /** out of order now costs the point if you stay there */
  counts: boolean;
  /** we serve: the order is not asked of us (FIVB 7.4, 2025-2028) */
  serving: boolean;
}
