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

/** newest first. A release bumps package.json's version and writes its entry here (a test checks). */
export const RELEASES: readonly Release[] = [
  {
    version: '0.4.0',
    title: 'Play a full match',
    highlights: [
      {
        title: 'The Match: sets to 25',
        why: 'A rally is one ball, a match is the whole game. Serve when your turn comes, rotate through the front and back row, and win over one set, three or five.',
        tryIt: { mode: 'match', pos: 'OH' },
      },
      {
        title: 'Players move with the whole body',
        why: 'On a real court the arms only finish what the legs start. Passes, digs, blocks, serves and hits are all new, and you pick how you hit under Athlete.',
        tryIt: { mode: 'rally', pos: 'OH' },
      },
      {
        title: 'Hit from the back row',
        why: 'The pipe and the D give a setter two more hitters. Pick where you stand in the Spike Drill, and take off behind the 3 m line.',
        tryIt: { mode: 'spike', pos: 'OPP' },
      },
    ],
    added: [
      'Tips and roll shots: tap to tip, tap twice to roll it over the block.',
      'The joust: hold both buttons in the air to push a ball on top of the net.',
      'The pancake: a dive at a ball just out of reach puts one hand flat under it.',
      'Take a float serve with your hands when it comes at head height.',
      'Set each part of the picture on its own, and limit the frame rate (Settings, Graphics).',
      'A performance monitor shows your frame rate (Settings, Graphics, off by default).',
    ],
    changed: [
      'Lower graphics levels take away detail, not sharpness. Auto is gone: you pick the level.',
      'The game draws 60 frames a second at most, unless you pick another limit.',
      'The game runs faster, with fewer stutters in a rally.',
      'In the Spike Drill, a ball into the net or out scores 0.',
      'The libero has no Spike Drill any more: they may not attack above the net.',
    ],
    fixed: [
      'The run and jump rings show on every ball you can be set.',
      'With approach assist on, an early set no longer stops your run.',
      'A click on Hit with no ball in reach no longer stops the set.',
      'The other team plays your free ball as one, even when you jump and miss.',
      'On phones, a tap outside closes the routes and the play wheel.',
      'On phones, JUMP works again in the lesson after letting go too soon.',
      'A page opened during an update loads by itself.',
    ],
  },
  {
    version: '0.3.0',
    title: 'Levels of play, a rewind, and blocks you shape',
    highlights: [
      {
        title: 'Pick your level: Rec, Club, College or Pro',
        why: 'A rec league and a pro league are different games. The level sets how hard they serve, hit, block and dig in the Mini Rally. You start at Club.',
        tryIt: { mode: 'rally', pos: 'OH' },
      },
      {
        title: 'Rewind the rally with X',
        why: 'The fastest way to learn a ball is to play it again. Go back up to 10 seconds and play on from there (REWIND on a phone).',
        tryIt: { mode: 'rally', pos: 'OH' },
      },
      {
        title: 'Shape your block',
        why: 'A real block takes a shot away. While you block, keys 1 to 4, or a slide on BLOCK, pick left, right, a wide Y or hidden hands.',
        tryIt: { mode: 'block', pos: 'MB' },
      },
    ],
    added: [
      "Dive: press pass twice for a ball you can't reach on your feet.",
      'Timing rings show when to start your run and when to jump.',
      'Approach assist helps you run your approach (Settings, off by default).',
      'Hold R to replay the whole point: on TV, from behind you or through your eyes.',
      "HELP is called for you when you set and can't reach the pass.",
      'Chase a wide first ball under the net or round the post, and hurdle the boards.',
    ],
    changed: [
      'Off the net, each hitter runs the set the pass allows. HIGH! is only for the worst passes.',
      'Passes vary with the ball: a float comes off neat, a hard jump serve sprays.',
      'AI serves come at every speed, on rare occasions up to 125 km/h.',
      'Fast sets fly at one speed. Sets from deep go higher and miss more.',
      'AI players move like volleyball players: footwork, a split step, eyes on the ball.',
      'AI blockers line up on the hitter and jump after the plant.',
      'The ball comes off a block the way it met the hands.',
      'Blocked and covered? Your next set is a high ball.',
      'RESUME plays on at once. A live rally counts 3, 2, 1 first.',
      'Changing venue is quicker.',
    ],
    fixed: [
      'Players no longer run through the boards.',
      'Running diagonally is no faster than running straight.',
      'Blockers no longer get stuck at the net after a triple block.',
      'A pass the setter can reach at the tape is set, not sent over.',
      'Your own body stays solid in first person.',
      'No PERFECT appears beside a point the ball had already lost.',
      'On phones, the replay tag and set marker stay clear of the buttons.',
    ],
  },
  {
    version: '0.2.0',
    title: 'Run the offence',
    highlights: [
      {
        title: 'Set like a setter',
        why: 'A setter picks the hitter, then times the touch. Keys 1 to 4 pick who hits. Catch the ball and let go in the green.',
        tryIt: { mode: 'setter', pos: 'S' },
      },
      {
        title: 'Call your own route',
        why: 'Hitters tell the setter what they want before the pass. Keys 1 to 5 call your route, and C shows it on the court.',
        tryIt: { mode: 'spike', pos: 'OH' },
      },
    ],
    added: [
      'The play wheel: hold C as the setter to call a play for every hitter. Make your own under Plays.',
      'AI setters run combination plays.',
      'Graphics levels, from Very low to Very high, or Auto.',
    ],
    changed: [
      'AI teams still attack off a bad pass, and call the free ball early.',
      'Their block scouts you: lean on one shot and they take it away.',
      'The libero takes every ball it can reach in defence, and calls MINE!',
      'Dives slide and reach further, but only just keep the ball up.',
      'The ball comes off the tape by its angle, speed and spin. The net and antennae shake.',
      'Phones show more court: one thin top bar, and buttons sized for your position.',
    ],
    fixed: [
      'A ball out wide is called where it lands, not as an antenna touch.',
      'On phones, a jump set is no longer called a lift.',
      'Auto graphics goes back up after a slow moment.',
    ],
  },
  {
    version: '0.1.0',
    title: 'The first version',
    highlights: [
      {
        title: 'Six drills, five positions',
        why: 'Each skill is graded on what a coach would look at: spike, serve, receive, set and block, or anything you like in Free Play.',
        tryIt: { mode: 'spike', pos: 'OH' },
      },
      {
        title: 'Mini Rally: six against six',
        why: 'A skill counts when it wins a point. Play your position in a full team, and call the set you want.',
        tryIt: { mode: 'rally', pos: 'OH' },
      },
      {
        title: 'Three serves of your own',
        why: 'Every serve is a trade between risk and pressure. Pick a standing float, a jump float or a jump serve.',
        tryIt: { mode: 'serve', pos: 'OH' },
      },
    ],
    added: [
      'A tutorial that teaches the spike in three balls.',
      'First and third person: V switches at any time.',
      'R replays your last attempt, misses too.',
      'Touch controls for phones.',
      'Your athlete: height, jump, spike power, and left-handed or right-handed.',
      'Five venues: Club hall, Games arena, Seaside, After hours and Rooftop.',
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
