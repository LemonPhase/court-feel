import type { Grade } from '../game/athlete';
import type { TouchKind } from '../game/ballEntity';
import type { ReplayEvent } from './replay';

/** who touched it: you, a team-mate, or them */
export type Who = 'you' | 'us' | 'them';

/** one thing that happened on the tape (the rewind slider, #62): a touch, your miss, the ball down, a point */
export interface TapeMark {
  t: number;
  kind: TouchKind | 'miss' | 'down' | 'point';
  who: Who | null;
  /** your touch's grade */
  grade: Grade | null;
  /** a point: was it yours, and the score after it (yours first) */
  won: boolean;
  score: [number, number] | null;
}

const WHO: readonly Who[] = ['you', 'us', 'them'];
const GRADES: readonly Grade[] = ['Perfect', 'Good', 'Early', 'Late', 'Miss'];
const KINDS: readonly TouchKind[] = ['spike', 'tip', 'block', 'pass', 'dig', 'set', 'serve', 'free', 'feed'];
const NAMES: Record<TapeMark['kind'], string> = {
  spike: 'spike',
  tip: 'tip',
  block: 'block',
  pass: 'pass',
  dig: 'dig',
  set: 'set',
  serve: 'serve',
  free: 'free ball',
  feed: 'toss',
  miss: 'miss',
  down: 'the ball lands',
  point: 'point',
};
const WHOSE: Record<Who, string> = { you: 'your', us: 'our', them: 'their' };

/** a touch as a replay event keeps it (numbers only) */
export function touchData(kind: TouchKind, who: Who, grade: Grade | null): Record<string, number> {
  return { kind: KINDS.indexOf(kind), who: WHO.indexOf(who), grade: grade ? GRADES.indexOf(grade) : -1 };
}

/** what happened on the tape from `from` to `to`, oldest first */
export function tapeMarks(events: readonly ReplayEvent[], from: number, to: number): TapeMark[] {
  const marks: TapeMark[] = [];
  for (const { t, kind, data: d } of events) {
    if (t < from || t > to) continue;
    const mark: TapeMark = { t, kind: 'down', who: null, grade: null, won: false, score: null };
    if (kind === 'touch' || kind === 'miss') {
      mark.kind = kind === 'miss' ? 'miss' : KINDS[d.kind];
      mark.who = WHO[d.who];
      mark.grade = GRADES[d.grade] ?? null;
    } else if (kind === 'point') {
      mark.kind = 'point';
      mark.won = d.won > 0.5;
      mark.who = mark.won ? 'us' : 'them';
      mark.score = [d.home, d.away];
    } else if (kind !== 'down') continue;
    marks.push(mark);
  }
  return marks;
}

/** "your spike", "their serve", "the ball lands" */
export const markName = (m: TapeMark): string => (m.who ? `${WHOSE[m.who]} ${NAMES[m.kind]}` : NAMES[m.kind]);

/** the touches you can come back for: from touch to touch goes between these */
export const isStop = (m: TapeMark): boolean => m.kind !== 'point' && m.kind !== 'down';

/** the mark the tape is heading for at `t` */
export const nextMark = (marks: readonly TapeMark[], t: number): TapeMark | null =>
  marks.find((m) => m.t > t + 0.02 && m.kind !== 'point') ?? null;

/** where the tape is, in words: "1.0 s before your spike" */
export function momentLine(marks: readonly TapeMark[], t: number, now: number): string {
  if (t >= now - 0.02) return 'Now';
  const next = nextMark(marks, t);
  if (next) return `${(next.t - t).toFixed(1)} s before ${markName(next)}`;
  const last = marks.filter((m) => m.kind !== 'point').pop();
  const what = last && (last.kind === 'down' ? 'the ball landed' : markName(last));
  return last ? `${(t - last.t).toFixed(1)} s after ${what}` : 'Between points';
}

/** the score you come back to at `t`, when a point is taken back by it (null: none is) */
export function scoreAt(marks: readonly TapeMark[], t: number): [number, number] | null {
  const undone = marks.find((m) => m.kind === 'point' && m.t > t);
  if (!undone?.score) return null;
  const [home, away] = undone.score;
  return undone.won ? [home - 1, away] : [home, away - 1];
}
