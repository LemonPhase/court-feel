import { describe, expect, it } from 'vitest';
import { ASSIST, FX, SET_LEVELS, SET_LEVEL_IDS, TIMING } from '../../../src/config';
import { Pace, type PaceFacts } from '../../../src/app/pace';
import { RALLY_SECONDS, RALLY_SEEDS, eachRecording } from '../latency-timing/lib/rallySet';
import { TICK_MS, f0, f1, f2, pct, table, writeOut, type Cell } from './lib/report';

// Experiment F: hit-stop and slow motion that only one player sees, with the shared match never
// stopping (issue 18: "hit-stop, slow-motion, pause and replays are local presentation only").
//
// Arithmetic on the game's own numbers (`FX.hitStop*`, `ASSIST.slowmo*`, the real `Pace` clock
// stepped at 60 frames a second), and one reading of the latency experiments' ten rally games:
// after an athlete's own spike or stuff block, how soon is the next thing that athlete has to
// time. Brains stand in for people. Writes out/f-local.md.

/** how fast the held picture is played to catch up */
const RATES = [1.1, 1.25, 1.5];
const NO_LESSON = { scale: 1, snap: false };

/** real seconds the real clock takes to play `game` seconds of play, with the facts a function of the play left */
function realFor(game: number, facts: (left: number) => PaceFacts, pace = new Pace()): { real: number; pace: Pace } {
  const dt = 1 / 600;
  let left = game;
  let real = 0;
  while (left > 1e-9) {
    left -= pace.simSeconds(dt, facts(left));
    real += dt;
  }
  return { real, pace };
}

describe('F: local-only hit-stop and slow motion', () => {
  /** after a spike: ms to the hitter's next action begun, its next touch, the next touch by its own side, that touch's commit, a block's touch */
  const afterSpike: { ownAct: number; ownTouch: number; sideTouch: number; sideCommit: number; block: number; speed: number }[] = [];
  const afterStuff: { ownAct: number; ownTouch: number }[] = [];

  it('reads the rallies', () => {
    eachRecording({}, (rec) => {
      for (const c of rec.contacts) {
        if (c.miss || !c.hit) continue;
        const stuff = c.kind === 'block' && c.note.startsWith('Stuff');
        if (c.kind !== 'spike' && !stuff) continue;
        const ms = (tick: number | undefined): number => (tick === undefined ? Infinity : (tick - c.tick) * TICK_MS);
        const ownAct = ms(c.who.acts.find((a) => a.tick > c.tick)?.tick);
        const ownJump = ms(c.who.jumpPress.find((t) => t > c.tick));
        const rally = rec.rallies[c.rally];
        const later = rally ? rally.contacts.filter((x) => x.tick > c.tick && !x.miss) : [];
        const ownTouch = ms(later.find((x) => x.who === c.who)?.tick);
        if (stuff) {
          afterStuff.push({ ownAct: Math.min(ownAct, ownJump), ownTouch });
          continue;
        }
        const side = later.find((x) => x.who.side === c.who.side);
        const v = c.hit.post.v;
        afterSpike.push({
          ownAct: Math.min(ownAct, ownJump),
          ownTouch,
          sideTouch: ms(side?.tick),
          sideCommit: side?.act ? ms(side.act.tick) : Infinity,
          block: later[0]?.kind === 'block' ? ms(later[0].tick) : Infinity,
          speed: Math.hypot(v.x, v.y, v.z),
        });
      }
    });
    expect(afterSpike.length).toBeGreaterThan(200);
  });

  it('writes the tables', () => {
    const out: string[] = ['# F. Hit-stop and slow motion that only one player sees', ''];

    // ---------------------------------------------------------------- hit-stop
    out.push('## A hit-stop that holds only the hitter’s own picture, then catches up', '');
    const speed = pct(
      afterSpike.map((s) => s.speed),
      50,
    );
    out.push(
      `The game holds a Perfect spike for ${f0(FX.hitStopPerfect * 1000)} ms plus up to ${f0(FX.hitStopPower * 1000)} ms with the ball’s power (\`FX.hitStopPerfect\`, \`hitStopPower\`), a Perfect spike that slams the floor for up to ${f0(FX.hitStopImpact * 1000)} ms more, and a stuff block for ${f0(FX.hitStopBlock * 1000)} ms. With the match never stopping, the hitter’s picture is behind the match by the hold when it lets go. "Ball": how far the real ball is from the frozen one by then, at the median speed off a spike in the rallies (${f1(speed)} m/s). Played back at a rate r, the picture gains (r - 1) seconds a second: it is level again hold / (r - 1) after it lets go.`,
      '',
    );
    const holds: [string, number][] = [
      ['Stuff block', FX.hitStopBlock],
      ['Perfect spike, least', FX.hitStopPerfect],
      ['Perfect spike, full power', FX.hitStopPerfect + FX.hitStopPower],
      ['Perfect spike, full power, onto the floor', FX.hitStopPerfect + FX.hitStopPower + FX.hitStopImpact],
    ];
    out.push(
      table(
        [
          'Hold',
          'Behind when it lets go (ms)',
          'Ball (m)',
          ...RATES.map((r) => `Level again, at ${r}x: after the hold / after the contact (ms)`),
        ],
        holds.map(([name, h]): Cell[] => [
          name,
          f0(h * 1000),
          f1(speed * h),
          ...RATES.map((r) => `${f0((h / (r - 1)) * 1000)} / ${f0((h + h / (r - 1)) * 1000)}`),
        ]),
      ),
      '',
    );
    out.push('### What the hitter could have to time in that window', '');
    out.push(
      `From the ten rally games (${RALLY_SEEDS.length} seeds, ${RALLY_SECONDS} s each; every athlete is a brain): after each of the ${afterSpike.length} spikes and ${afterStuff.length} stuff blocks, how long (ms) until the things below. Soonest / 5th percentile / median, and how many times it happened at all. "Begins something": the same athlete’s next action or jump. A ball back off the block is the soonest thing a hitter’s side has to play: its touch, and the tick the arms for it went out.`,
      '',
    );
    const three = (v: number[]): string => {
      const f = v.filter((x) => x < Infinity);
      return f.length ? `${f0(Math.min(...f))} / ${f0(pct(f, 5))} / ${f0(pct(f, 50))} (${f.length})` : '–';
    };
    out.push(
      table(
        ['After', 'Until', 'ms: soonest / 5th / median (how many)'],
        [
          ['a spike', 'the block’s touch on it', three(afterSpike.map((s) => s.block))],
          ['a spike', 'the hitter begins something', three(afterSpike.map((s) => s.ownAct))],
          ['a spike', 'the hitter’s own next touch', three(afterSpike.map((s) => s.ownTouch))],
          [
            'a spike',
            'the next touch by the hitter’s side (a ball back off the block, or the next rally ball)',
            three(afterSpike.map((s) => s.sideTouch)),
          ],
          ['a spike', 'the arms for that touch go out', three(afterSpike.map((s) => s.sideCommit).filter((x) => x > 0))],
          ['a stuff block', 'the blocker begins something', three(afterStuff.map((s) => s.ownAct))],
          ['a stuff block', 'the blocker’s own next touch', three(afterStuff.map((s) => s.ownTouch))],
        ],
      ),
      '',
    );
    const within = (ms: number): string =>
      `${afterSpike.filter((s) => s.ownAct < ms).length} of ${afterSpike.length} spikes and ${afterStuff.filter((s) => s.ownAct < ms).length} of ${afterStuff.length} stuff blocks`;
    out.push(
      `The hitter began its next action within 350 ms of the contact (a 70 ms hold caught up at 1.25x) after ${within(350)}; within 525 ms (a 105 ms hold at 1.25x) after ${within(525)}; within 210 ms (a 70 ms hold at 1.5x) after ${within(210)}.`,
      '',
    );

    // ---------------------------------------------------------------- slow motion
    out.push('## A slow-motion that only one player sees, before a contact', '');
    const swing = (left: number): PaceFacts => ({ wheelOpen: false, swing: { until: left, inReach: true }, set: null, lesson: NO_LESSON });
    const spike = realFor(ASSIST.slowmoWindow, swing);
    const catching = (left: number): PaceFacts => ({
      wheelOpen: false,
      swing: null,
      set: { until: left, absorbing: false },
      lesson: NO_LESSON,
    });
    const loading = (): PaceFacts => ({ wheelOpen: false, swing: null, set: { until: 0, absorbing: true }, lesson: NO_LESSON });
    const toCatch = realFor(ASSIST.setSlowmoWindow, catching);
    const toPush = realFor(TIMING.setLoad, loading, toCatch.pace);
    out.push(
      `The real clock (\`Pace\`, src/app/pace.ts, with its easing) played through each assist. A private slow-down does not slow the match: by the contact it is for, the player’s picture is behind the match by all the real time the slow-down added. "Behind" is that, in ms and in the distance the real ball has gone past the one on screen.`,
      '',
    );
    const row = (name: string, game: number, real: number, ball: number): Cell[] => [
      name,
      f0(game * 1000),
      f0(real * 1000),
      f0((real - game) * 1000),
      f1(ball * (real - game)),
      ...RATES.map((r) => f0(((real - game) / (r - 1)) * 1000)),
    ];
    out.push(
      table(
        [
          'Assist',
          'Play it covers (ms)',
          'Real time it takes (ms)',
          'Behind at the contact (ms)',
          'Ball (m)',
          ...RATES.map((r) => `To catch up after, at ${r}x (ms)`),
        ],
        [
          row(`Spike: the last ${f0(ASSIST.slowmoWindow * 1000)} ms at ${ASSIST.slowmoScale}`, ASSIST.slowmoWindow, spike.real, 8),
          row(
            `Set: the last ${f0(ASSIST.setSlowmoWindow * 1000)} ms before the catch at ${ASSIST.setSlowmoCatch}`,
            ASSIST.setSlowmoWindow,
            toCatch.real,
            8,
          ),
          row(
            `Set: and the ${f0(TIMING.setLoad * 1000)} ms in the hands at ${ASSIST.setSlowmoLoad}, to the push`,
            ASSIST.setSlowmoWindow + TIMING.setLoad,
            toCatch.real + toPush.real,
            0.6,
          ),
        ],
      ),
      '',
    );
    out.push(
      '(Ball: a set coming down at about 8 m/s onto a hitter or a setter; in the hands it sinks at 0.6 m/s.) The slow-down is before the contact and the lateness is largest at the contact, so there is nothing after which to catch up before the moment it matters: the press the player makes at the contact they are shown reaches the match that many ms after the real ball was there.',
      '',
    );

    // ---------------------------------------------------------------- the set's windows at full speed
    out.push('## The set’s windows, played at full speed', '');
    out.push(
      `With no slow-down the set’s windows are what \`src/config/skills.ts\` says in game time. Today the catch is shown at ${ASSIST.setSlowmoCatch} speed and the load at ${ASSIST.setSlowmoLoad}, so each window is 2 or 4 times as long on screen as it is in play. Half-windows in ms (±), game time, which at full speed is what the player gets; in brackets what they have on screen today. A 60 Hz frame is 16.7 ms.`,
      '',
    );
    const load = ASSIST.setSlowmoLoad;
    const cat = ASSIST.setSlowmoCatch;
    const ms = (s: number): string => f0(s * 1000);
    out.push(
      table(
        [
          'Level',
          'Clean catch ±',
          'Green release ±, best touch',
          'Green release ±, worst touch',
          'Good release ±, best touch',
          'Hands up early cost nothing',
        ],
        SET_LEVEL_IDS.map((id): Cell[] => {
          const L = SET_LEVELS[id];
          return [
            L.label,
            `${ms(L.catch)} (${ms(L.catch / cat)})`,
            `${f1(L.green[0] * 1000)} (${ms(L.green[0] / load)})`,
            `${f1(L.green[1] * 1000)} (${ms(L.green[1] / load)})`,
            `${ms(L.green[0] * L.goodMul)} (${ms((L.green[0] * L.goodMul) / load)})`,
            L.handsEarly ? 'yes' : 'no',
          ];
        }),
      ),
      '',
    );
    out.push(
      table(
        ['The same for every level', 'Game time (ms), and at full speed', 'On screen today (ms)'],
        [
          ['The ball in the hands before the top of the bar (`TIMING.setLoad`)', ms(TIMING.setLoad), ms(TIMING.setLoad / load)],
          ['Held past the top of the bar before it is a lift (`TIMING.setHoldMax`)', ms(TIMING.setHoldMax), ms(TIMING.setHoldMax / load)],
          ['A catch this late costs the touch the most (`TIMING.setCatchLate`)', ms(TIMING.setCatchLate), ms(TIMING.setCatchLate / cat)],
          [
            'A catch this early costs the touch the most (`TIMING.setCatchEarly`)',
            ms(TIMING.setCatchEarly),
            ms(TIMING.setCatchEarly / cat),
          ],
        ],
      ),
      '',
    );
    out.push(
      `(Spike windows for comparison, never slowed in a shared match: Perfect from ${f0(-TIMING.spikePerfect * 1000)} to +${f0(TIMING.spikePerfectLate * 1000)} ms, Good to ${f0(-TIMING.spikeGood * 1000)} and +${f0(TIMING.spikeGoodLate * 1000)} ms. ${f2(TICK_MS)} ms is one fixed step.)`,
      '',
    );
    writeOut('f-local.md', out.join('\n'));
  });
});
