import type { PositionId } from '../config';
import type { ModeId } from '../game/modes/mode';

/**
 * What's new: the notes a player sees once after an update. The shape follows game patch notes:
 * a title, one to three highlights that each say why (Valorant's TL;DR, Overwatch's developer
 * comments) with a Try it into the drill, then short lines under New, Changed and Fixed. Written
 * for players: only what they can see or feel, never refactors, CI or docs. No date: the notes
 * are written on `main` before anyone knows the release day.
 */
export interface Highlight {
  title: string;
  /** one line: what the real court does that this follows */
  why: string;
  /** the drill and position that show it */
  tryIt?: { mode: ModeId; pos: PositionId };
}

export interface Release {
  /** package.json's version for the release, x.y.z */
  version: string;
  title: string;
  highlights: Highlight[];
  added?: string[];
  changed?: string[];
  fixed?: string[];
}

/** the last release before the notes began: it has none */
export const NOTES_BEGIN_AFTER = '0.2.0';

/** newest first. A release bumps package.json's version and writes its entry here (a test checks). */
export const RELEASES: readonly Release[] = [
  {
    version: '0.3.0',
    title: 'Blocks, sets and passes that play like the court',
    highlights: [
      {
        title: 'Shape your block, and block with your whole body',
        why: 'A real block takes a shot away: line, cross, or the seam. Keys 1 to 4, or a slide on BLOCK, pick left, right, a wide Y or hidden hands.',
        tryIt: { mode: 'block', pos: 'MB' },
      },
      {
        title: 'Each hitter runs the set the pass allows',
        why: 'Off the net a setter cannot run a quick, so the calls change with the pass. The setter jumps more, and saves a ball over the tape with one hand.',
        tryIt: { mode: 'rally', pos: 'OH' },
      },
      {
        title: 'Passes change with the ball',
        why: 'A 100 km/h jump serve is not passed like a float. AI serves now come at every speed, now and then up to 125 km/h.',
        tryIt: { mode: 'receive', pos: 'L' },
      },
    ],
    added: [
      "Press pass twice to dive for a ball you can't reach on your feet.",
      'Approach help and timing rings for your run (Settings, off by default).',
      'Hold R to replay the whole point, and watch it on TV, from behind you or through your eyes.',
      "When you set and can't reach the pass, HELP is called for you.",
      'Chase your first ball out wide under the net or round the post, and play it back outside the antenna.',
      'Players chasing a ball over the boards hurdle them.',
    ],
    changed: [
      'The AI moves like volleyball players: footwork, a split step, eyes on the ball, defence at full speed.',
      'AI blockers line up on your hitting arm and go up after your plant, with the same hands for you as for anyone.',
      'The ball comes off the block the way it met the hands, and fewer balls fall off a late block.',
      'Sets from deep go higher and miss more; fast sets keep one speed.',
      'Blocked and covered, your next set is a high ball, so you have time to run in again.',
      "The setter's hands and body move like a real set.",
      'The libero digs a tip into the middle and calls you off it.',
      'Esc and RESUME play on at once; a live rally counts 3, 2, 1 first.',
    ],
    fixed: [
      'Players stop at the boards instead of running through them.',
      'Running diagonally is no faster than a straight sprint.',
      'In first person your own body stays solid.',
      'A pass the setter can reach at the tape is set, not sent over.',
      'No PERFECT appears beside a point the ball had already lost.',
      'On phones the replay tag and the set marker stay clear of the buttons.',
    ],
  },
];

/** compares x.y.z by number: below zero when `a` is older */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** every release up to this build, newest first (notes written for a later version stay hidden) */
export function releasesUpTo(build: string, releases: readonly Release[] = RELEASES): Release[] {
  return releases.filter((r) => compareVersions(r.version, build) <= 0);
}

/**
 * What pops up on the start screen. `lastSeen`: the version whose notes were last shown (null:
 * none yet). A first visit sees nothing: the lesson comes first, and nothing is new to them. A
 * player from before the notes began sees only the newest. Otherwise every release since.
 */
export function releasesToShow(
  lastSeen: string | null,
  build: string,
  playedBefore: boolean,
  releases: readonly Release[] = RELEASES,
): Release[] {
  const upTo = releasesUpTo(build, releases);
  if (lastSeen === null) return playedBefore ? upTo.slice(0, 1) : [];
  return upTo.filter((r) => compareVersions(r.version, lastSeen) > 0);
}

/** what the start screen knows when the notes could show */
export interface NewsState {
  /** the version stored when the notes last showed, as read (null: none yet, or storage blocked) */
  lastSeen: string | null;
  /** this build's version */
  build: string;
  /** PLAY (or a drill) has been pressed in this browser before. The lesson counts too (see `lesson`) */
  played: boolean;
  /** the lesson on offer (null: done or skipped). While it is offered its welcome is up on Home */
  lesson: 'new' | 'resume' | null;
}

/**
 * Whether the notes show now, and what is written down. A first visit counts as having seen this
 * build: nothing is shown, the version is written. While the lesson's welcome is up anyone else
 * waits, and nothing is written, so the notes show once the lesson is out of the way. The stored
 * version is never lowered by an older build. `remember` writes the build's version down and says
 * whether it could: the notes show only once they are written down.
 */
export function whatsNewDue(s: NewsState, remember: (version: string) => boolean, releases: readonly Release[] = RELEASES): Release[] {
  // anything but an x.y.z (a hand edit, a pre-release) compares as NaN and would stop the notes for good: read it as none
  const lastSeen = s.lastSeen !== null && /^\d+\.\d+\.\d+$/.test(s.lastSeen) ? s.lastSeen : null;
  const welcomeUp = s.lesson !== null;
  // the lesson started, done or skipped is a visit too: only a player it has never seen is new
  const playedBefore = s.played || s.lesson !== 'new';
  const list = releasesToShow(lastSeen, s.build, playedBefore, releases);
  if (welcomeUp && (playedBefore || lastSeen !== null)) return [];
  if (lastSeen !== null && compareVersions(s.build, lastSeen) <= 0) return [];
  // notes that could not be written down would show on every visit (full storage that still reads): show none
  if (!remember(s.build) || welcomeUp) return [];
  return list;
}
