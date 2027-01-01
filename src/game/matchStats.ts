import { MATCH, type BestOf, type PositionId } from '../config';
import type { Athlete, Grade } from './athlete';
import type { Touch } from './ballEntity';
import type { ContactEvent } from './contact';

type Side = 1 | -1;

/** the skills a touch is timed in: the five the drills train (a pass and a dig are one skill, the platform's) */
export const SKILLS = ['attack', 'pass', 'serve', 'set', 'block'] as const;
export type Skill = (typeof SKILLS)[number];
/** the HUD's grades, in the order the end screen draws them */
export const GRADES: readonly Grade[] = ['Perfect', 'Good', 'Early', 'Late', 'Miss'];
export type GradeCount = Record<Grade, number>;

const noGrades = (): GradeCount => ({ Perfect: 0, Good: 0, Early: 0, Late: 0, Miss: 0 });

/** what a touch of yours was, as only the mode that runs the match can say it */
export interface TouchContext {
  /** the first of your team's three hits (the judge's count: a block is none) */
  first: boolean;
  /** how the Serve Drill would rate it as a pass, 0 to 3 (`ratePass`) */
  rating: number;
  /** the serve of this point is the player's and not hit yet: a swing that finds no ball then is a serve's, not a spike's */
  serving: boolean;
}

/** a ball you sent over, or set, that can still win or lose the point by itself: what it was, and what they have done with it since */
interface Sent {
  what: 'swing' | 'serve' | 'block' | 'assist';
  /** their block has touched it */
  blocked: boolean;
  /** their hits on it since (a block is none) */
  hits: number;
}

/**
 * The player's own numbers of one match, for its end screen. Plain data: a `MatchTally` fills it,
 * and nothing reads it back into the play.
 *
 * The numbers are a scorer's, counted the way a team's statistician counts them, from what
 * happened to the ball, not from the words on the banner:
 * - `attack`. `swings`: your attacks that met the ball, spikes and tips (a setter's dump is a tip).
 *   A swing that found no ball is none: it is a Miss in `timing` only. `kills`: swings that won the
 *   point with no hit of yours or a team-mate's after them, and with the other team never getting a
 *   second hit on the ball: down in their court, off their block and out, or dug once and lost.
 *   `errors`: swings that lost the point with nobody touching the ball after you: out, into the
 *   net, the antenna, or a fault called on the swing (a back-row attack). `blocked`: swings their
 *   block put down on your side with nobody touching it after the block. A swing they dig and
 *   play on, or that comes back off the block and is covered, is a swing and nothing more: so
 *   kills + errors + blocked is never more than swings. `fastest`: the fastest ball off your hand
 *   (m/s).
 * - `serve`. `serves`: your serves that were hit, and your turns to serve that ended with none
 *   (the eight seconds, a toss not hit): each is one. `aces`: serves that won the point with the
 *   other team getting at most one hit on the ball: down untouched, or shanked (as the Serve
 *   Drill charts a shank). `errors`: serves that lost the point with nobody playing the ball: into
 *   the net, out, a foot fault, and the turns with no serve hit. `fastest` (m/s).
 * - `pass`. `ratings`: one for every serve of theirs you passed, your team's first hit on it,
 *   rated 0 to 3 as the Serve Drill rates a pass (`ratePass`: 3 on the setter, 2 near, 1 playable,
 *   0 not). A serve that dropped untouched beside you is not here: nothing says it was yours.
 * - `dig`. `digs`: your first hits on a ball they attacked (a spike or a tip, straight or off your
 *   own team's block). `lost`: those nobody played after you, on a point they won. The rest were
 *   kept in play.
 * - `block`. `touches`: your block touches. `stuffs`: those that won the point with the other team
 *   getting at most one hit after it. `lost`: those the point was lost on with nobody touching the
 *   ball after you: off your hands and out, down on your side, or a blocking fault.
 * - `set`. `sets`: your sets, a lift included. `green`: those released in the green (the HUD's
 *   GREEN: a Perfect). `lifts`: those held too long, the referee's call. `kills`: those a
 *   team-mate attacked next and won the point with, counted as an attack's kill is.
 * - `timing`: every touch of yours that was graded, by skill and by grade, as the HUD showed it.
 *   A Miss is a swing that found no ball, or a set held into a lift. A setter's dump is timed as
 *   a set (it is released as one) and counted as an attack.
 *
 * Turned down: counting kills, aces and blocks from the banner's reason (YOUR KILL, ACE, BLOCKED).
 * The banner says what the referee called (refereeCall.ts), and a call is not a statistic: a ball dug
 * over the net and out is OUT, and nobody's attack error.
 */
export interface MatchStats {
  attack: { swings: number; kills: number; errors: number; blocked: number; fastest: number };
  serve: { serves: number; aces: number; errors: number; fastest: number };
  pass: { ratings: number[] };
  dig: { digs: number; lost: number };
  block: { touches: number; stuffs: number; lost: number };
  set: { sets: number; green: number; lifts: number; kills: number };
  timing: Record<Skill, GradeCount>;
}

/** the numbers of a match nobody has touched a ball in yet */
export const noStats = (): MatchStats => ({
  attack: { swings: 0, kills: 0, errors: 0, blocked: 0, fastest: 0 },
  serve: { serves: 0, aces: 0, errors: 0, fastest: 0 },
  pass: { ratings: [] },
  dig: { digs: 0, lost: 0 },
  block: { touches: 0, stuffs: 0, lost: 0 },
  set: { sets: 0, green: 0, lifts: 0, kills: 0 },
  timing: { attack: noGrades(), pass: noGrades(), serve: noGrades(), set: noGrades(), block: noGrades() },
});

/**
 * Counts a match's `MatchStats`: the match tells it of every touch (`see`, `graded`) and of every
 * point (`point`). It only counts: it draws no dice, keeps no time and changes nothing it is shown.
 */
export class MatchTally {
  readonly stats = noStats();
  /** the last touch counted */
  private last: Touch | null = null;
  /** what the ball coming to the player's team is: their serve, their attack, or neither (a free ball, a ball off their block, our own) */
  private came: 'serve' | 'attack' | null = null;
  /** the ball of the player's (or off their set) that is still deciding the point */
  private sent: Sent | null = null;
  /** the player's set, until the next touch: an attack off it is its hitter's and the set's */
  private mySet: Touch | null = null;
  /** the player's dig, until anybody plays the ball after it */
  private myDig: Touch | null = null;
  /** the player has hit a serve this point */
  private served = false;

  constructor(
    /** the player's athlete */
    private readonly me: Athlete,
  ) {}

  /** one of the player's touches was graded (a swing that found no ball too: no touch, and still a grade) */
  graded(ev: ContactEvent, ctx: TouchContext): void {
    if (ev.athlete !== this.me || !ev.grade) return;
    this.stats.timing[this.skillOf(ev, ctx)][ev.grade]++;
  }

  /** the skill a graded touch of the player's was timed in */
  private skillOf(ev: ContactEvent, ctx: TouchContext): Skill {
    switch (ev.kind) {
      case 'serve':
        return 'serve';
      case 'set':
        return 'set';
      case 'block':
        return 'block';
      case 'pass':
      case 'dig':
      case 'free':
        return 'pass';
      default:
        // a dump is released as a set is; a swing at your own toss that found no ball is reported as a spike
        if (this.me.action?.kind === 'set') return 'set';
        return ctx.serving ? 'serve' : 'attack';
    }
  }

  /**
   * The ball has been touched: `lt` is the touch (every one is counted once, in order; the same
   * touch again changes nothing). `ev` and `ctx`: the touch as it was reported, when it is the
   * player's. An AI setter's set is reported to nobody: it is seen as the next touch or the point
   * comes (`point` is given the last touch too), which is soon enough for every count here.
   */
  see(lt: Touch | null, ev?: ContactEvent, ctx?: TouchContext): void {
    if (!lt || lt === this.last) return;
    const prev = this.last;
    this.last = lt;
    // (a toss is the server's own ball: no touch of the rally)
    if (lt.kind === 'feed' || lt.side === 0) return;
    const me = this.me;
    if (lt.side !== me.side) return this.theirs(lt);
    const mine = lt.athlete === me;
    const block = lt.kind === 'block';
    const came = this.came;
    // a dig is kept in play by the next touch, anybody's
    this.myDig = null;
    // our block does not make their attack ours: the ball off it is still one to dig
    if (!block) this.came = null;
    // a ball of yours is over once one of us plays it again (a team-mate's hands on the same block apart)
    if (!(block && !mine && this.sent?.what === 'block')) this.sent = null;
    const offMySet = prev !== null && prev === this.mySet;
    this.mySet = null;
    const attack = lt.kind === 'spike' || lt.kind === 'tip';
    if (!mine) {
      if (attack && offMySet) this.sent = { what: 'assist', blocked: false, hits: 0 };
      return;
    }
    const speed = ev?.speed ?? 0;
    if (lt.kind === 'serve') {
      this.stats.serve.serves++;
      this.stats.serve.fastest = Math.max(this.stats.serve.fastest, speed);
      this.served = true;
      this.sent = { what: 'serve', blocked: false, hits: 0 };
    } else if (attack) {
      this.stats.attack.swings++;
      this.stats.attack.fastest = Math.max(this.stats.attack.fastest, speed);
      this.sent = { what: 'swing', blocked: false, hits: 0 };
    } else if (block) {
      this.stats.block.touches++;
      this.sent = { what: 'block', blocked: false, hits: 0 };
    } else if (lt.kind === 'set') {
      this.stats.set.sets++;
      if (ev?.fault === 'lift') this.stats.set.lifts++;
      else {
        if (ev?.grade === 'Perfect') this.stats.set.green++;
        this.mySet = lt;
      }
    } else if (ctx?.first && came === 'serve') this.stats.pass.ratings.push(ctx.rating);
    else if (ctx?.first && came === 'attack') {
      this.stats.dig.digs++;
      this.myDig = lt;
    }
  }

  /** a touch by the other team */
  private theirs(lt: Touch): void {
    this.myDig = null;
    this.mySet = null;
    this.came = lt.kind === 'serve' ? 'serve' : lt.kind === 'spike' || lt.kind === 'tip' ? 'attack' : null;
    const s = this.sent;
    if (!s) return;
    if (lt.kind === 'block') s.blocked = true;
    // a second hit on it: they have the ball, and what becomes of it is theirs
    else if (++s.hits > 1) this.sent = null;
  }

  /**
   * The point is `winner`'s. `last`: the ball's last touch (seen now, if it was not). `myServe`:
   * the serve of this point was the player's to hit.
   */
  point(winner: Side, last: Touch | null, myServe: boolean): void {
    this.see(last);
    const won = winner === this.me.side;
    const s = this.sent;
    // lost with nobody on the ball after you
    const untouched = !won && s?.hits === 0;
    if (s?.what === 'swing') {
      if (won) this.stats.attack.kills++;
      else if (untouched && s.blocked) this.stats.attack.blocked++;
      else if (untouched) this.stats.attack.errors++;
    } else if (s?.what === 'serve') {
      if (won) this.stats.serve.aces++;
      else if (untouched) this.stats.serve.errors++;
    } else if (s?.what === 'block') {
      if (won) this.stats.block.stuffs++;
      else if (untouched) this.stats.block.lost++;
    } else if (s?.what === 'assist' && won) this.stats.set.kills++;
    if (myServe && !this.served) {
      this.stats.serve.serves++;
      this.stats.serve.errors++;
    }
    if (this.myDig && !won) this.stats.dig.lost++;
    this.rally();
  }

  /**
   * A rally is over without a point, or a new one is served: nothing of the ball in play before is
   * deciding a point now. Called with every point, and as a serve is set up (N serves a rally in
   * play again with no point: a swing of yours just before it is no kill on their next serve into
   * the net). What has been counted stays, and so does the last touch seen: it is not seen again.
   */
  rally(): void {
    this.sent = null;
    this.came = null;
    this.mySet = null;
    this.myDig = null;
    this.served = false;
  }
}

/** what the end screen is handed: the result of a match that is over, and the player's numbers */
export interface MatchReport {
  /** what the player played */
  position: PositionId;
  bestOf: BestOf;
  /** who won: 1 the player's team */
  winner: Side;
  setsHome: number;
  setsAway: number;
  /** the sets played, in order: the points of each */
  sets: readonly { home: number; away: number }[];
  stats: MatchStats;
}

/**
 * The end screen's one line about what to practise: the skill whose timing was worst, if any
 * stands out, or else the one that went best (`MATCH.review` has the two numbers and why).
 * - `work`: `skill` had the largest share of graded touches off time, `off` of `n`, and that share
 *   is `MATCH.review.offShare` or more. `most`: the grade most of them had.
 * - `best`: nothing stood out; `skill` had the largest share on time (Perfect or Good), `clean` of `n`.
 * - `none`: no skill had `MATCH.review.minTouches` graded touches.
 * Ties go to the skill with more touches, then to the first in `SKILLS`.
 *
 * By timing, and not by results: a kill needs their defence to miss and a pass's rating needs a
 * serve you can reach, but when you pressed is yours alone, and it is what each drill trains.
 */
export type Review =
  | { say: 'work'; skill: Skill; n: number; off: number; most: 'Early' | 'Late' | 'Miss' }
  | { say: 'best'; skill: Skill; n: number; clean: number }
  | { say: 'none' };

export function reviewOf(timing: Record<Skill, GradeCount>): Review {
  const R = MATCH.review;
  const rows = SKILLS.map((skill) => {
    const c = timing[skill];
    const clean = c.Perfect + c.Good;
    const off = c.Early + c.Late + c.Miss;
    return { skill, c, clean, off, n: clean + off };
  }).filter((r) => r.n >= R.minTouches);
  if (!rows.length) return { say: 'none' };
  /** the row with the largest share of `key` (compared as cross products: no rounding), then the most touches, then the first */
  const top = (key: 'off' | 'clean') =>
    rows.reduce((best, r) => {
      const d = r[key] * best.n - best[key] * r.n;
      return d > 0 || (d === 0 && r.n > best.n) ? r : best;
    });
  const worst = top('off');
  if (worst.off >= R.offShare * worst.n) {
    const c = worst.c;
    const most = c.Late >= c.Early && c.Late >= c.Miss ? 'Late' : c.Early >= c.Miss ? 'Early' : 'Miss';
    return { say: 'work', skill: worst.skill, n: worst.n, off: worst.off, most };
  }
  const best = top('clean');
  return { say: 'best', skill: best.skill, n: best.n, clean: best.clean };
}
