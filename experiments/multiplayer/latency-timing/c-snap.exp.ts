import { describe, expect, it } from 'vitest';
import { COURT } from '../../../src/config';
import { copyBall, makeBall, stepBall, type BallEnv, type BallState } from '../../../src/physics/ball';
import { notices } from './lib/notice';
import { RALLY_SECONDS, RALLY_SEEDS, eachRecording } from './lib/rallySet';
import { DT, TICK_MS } from './lib/record';
import { csv, f0, f1, f2, pc, pct, share, table, writeOut, type Cell } from './lib/report';
import { TOUCH_SCENES } from './lib/touchScenes';

// Experiment C: how big the surprise is when a contact is seen late.
//
// A guest flies the ball itself from the last contact it was told of. Until it hears of the next
// one, its ball is on the old flight; when it hears, its ball has to be on the new one. For every
// touch of experiment B's rallies, both flights are flown with the game's own step
// (`stepBall`, src/physics/ball.ts: flight between contacts is a pure function of the ball's
// state) from the ball as it was just before the touch and as the touch left it, and the distance
// between the two is read 25 to 200 ms later. Writes out/c-snap.md and out/c-snap.csv.

const LATE_MS = [25, 50, 75, 100, 150, 200];
const KINDS = ['serve', 'pass', 'dig', 'set', 'spike', 'tip', 'block'];
const env: BallEnv = { netTop: COURT.netHeightMen };
const ticksOf = (ms: number): number => Math.round(ms / TICK_MS);

/** how far apart two flights are after each of `LATE_MS`: the ball as it came (`pre`) and as the touch left it (`post`) */
function snaps(pre: BallState, post: BallState, held = false): number[] {
  const a = copyBall(pre, makeBall());
  const b = copyBall(post, makeBall());
  const out: number[] = [];
  let k = 0;
  for (const ms of LATE_MS) {
    for (; k < ticksOf(ms); k++) {
      stepBall(a, DT, env);
      // a ball loading in a setter's hands is given the hands' speed again every step (`ContactSystem.loadInHands`)
      if (held) Object.assign(b.v, post.v);
      stepBall(b, DT, env);
    }
    out.push(Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y, a.p.z - b.p.z));
  }
  return out;
}

/** how far apart the two flights are `ticks` after the touch */
function snapAfter(pre: BallState, post: BallState, ticks: number): number {
  if (ticks <= 0) return 0;
  const a = copyBall(pre, makeBall());
  const b = copyBall(post, makeBall());
  for (let k = 0; k < ticks; k++) {
    stepBall(a, DT, env);
    stepBall(b, DT, env);
  }
  return Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y, a.p.z - b.p.z);
}

const speed = (s: BallState): number => Math.hypot(s.v.x, s.v.y, s.v.z);
const ROUND_TRIPS = [50, 100, 150];
/** a guest's jitter buffer (ms): two ticks (experiment D) */
const BUFFER_MS = 17;

describe('C: the snap when a contact is seen late', () => {
  it('measures every touch of the rallies, and a player’s set', () => {
    const rows: { kind: string; snap: number[]; vIn: number; vOut: number; toNext: number }[] = [];
    /** for each round trip: the snap a guest sees with no announcement, with known outcomes announced, and chained */
    const seen: { kind: string; plain: number[]; told: number[]; chained: number[] }[] = [];
    eachRecording({}, (rec) => {
      for (const n of notices(rec)) {
        const late = ROUND_TRIPS.map((r) => Math.round((r + BUFFER_MS) / TICK_MS));
        seen.push({
          kind: n.c.kind,
          plain: late.map((t) => snapAfter(n.hit.pre, n.hit.post, t)),
          told: late.map((t) => snapAfter(n.hit.pre, n.hit.post, n.known ? t - n.coming : t)),
          chained: late.map((t) => snapAfter(n.hit.pre, n.hit.post, n.chainKnown ? t - n.chainComing : t)),
        });
      }
      for (const n of notices(rec))
        rows.push({
          kind: n.c.kind,
          snap: snaps(n.hit.pre, n.hit.post),
          vIn: speed(n.hit.pre),
          vOut: speed(n.hit.post),
          toNext: n.toNext * TICK_MS,
        });
    });
    expect(rows.length).toBeGreaterThan(500);

    // ---- a player's set is two changes of flight, not one: the catch (the ball stops in the hands) and the push
    const set = TOUCH_SCENES.find((s) => s.id === 'set-easy-ontime-bar')!.run(0);
    const load = set.recording.hits.find((h) => !h.launch && !h.contact)!;
    const push = set.rec!.hit!;
    const seat = [
      { kind: 'a player’s set: the catch', snap: snaps(load.pre, load.post, true), vIn: speed(load.pre), vOut: speed(load.post) },
      { kind: 'a player’s set: the push', snap: snaps(push.pre, push.post), vIn: speed(push.pre), vOut: speed(push.post) },
    ];

    const out: string[] = ['# C. The snap when a contact is seen late', ''];
    out.push(
      `The ${rows.length} touches of experiment B's rallies (${RALLY_SEEDS.length} seeds, ${RALLY_SECONDS} s each). For each, the distance (m) between where the ball is on its new flight and where the old flight would have put it, X ms after the touch. This is how far a guest's ball jumps when it learns of someone else's touch X ms late.`,
      '',
    );
    const of = (kind: string) => (kind === 'all' ? rows : rows.filter((r) => r.kind === kind));
    for (const [title, ps] of [
      ['Median / 95th percentile (m)', [50, 95]],
      ['25th / 75th percentile / largest (m)', [25, 75, 100]],
    ] as [string, number[]][]) {
      out.push(`## ${title}`, '');
      out.push(
        table(
          ['Kind', 'n', ...LATE_MS.map((x) => `${x} ms late`)],
          [...KINDS, 'all'].map((k): Cell[] => {
            const v = of(k);
            return [
              k,
              v.length,
              ...LATE_MS.map((_, i) =>
                ps
                  .map((p) =>
                    f2(
                      pct(
                        v.map((r) => r.snap[i]),
                        p,
                      ),
                    ),
                  )
                  .join(' / '),
              ),
            ];
          }),
        ),
        '',
      );
    }

    out.push('## Share of touches whose snap is over a ball’s width (0.21 m) and over half a metre', '');
    out.push(
      table(
        ['Kind', ...LATE_MS.map((x) => `${x} ms late`)],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(k);
          return [k, ...LATE_MS.map((_, i) => `${pc(share(v, (r) => r.snap[i] > 0.21))} / ${pc(share(v, (r) => r.snap[i] > 0.5))}`)];
        }),
      ),
      '',
    );

    out.push('## Why: the ball’s speed into and out of each touch, and how soon the next touch comes', '');
    out.push(
      '"Next touch already made": the share of touches after which the next touch of the rally comes sooner than X ms, so a guest that late is told of two touches at once.',
      '',
    );
    out.push(
      table(
        [
          'Kind',
          'Speed in, median (m/s)',
          'Speed out, median (m/s)',
          ...[50, 100, 150, 200].map((x) => `Next touch already made, ${x} ms late`),
        ],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(k);
          return [
            k,
            f1(
              pct(
                v.map((r) => r.vIn),
                50,
              ),
            ),
            f1(
              pct(
                v.map((r) => r.vOut),
                50,
              ),
            ),
            ...[50, 100, 150, 200].map((x) => pc(share(v, (r) => r.toNext >= 0 && r.toNext < x))),
          ];
        }),
      ),
      '',
    );

    out.push('## What a guest that runs ahead sees', '');
    out.push(
      `A guest sees someone else's touch a round trip plus its buffer late (${BUFFER_MS} ms here), less whatever notice the host gave. Three hosts: one that tells of a touch when it happens; one that tells of it ahead when its outcome is known ahead (experiment B, with the dice as they are); one that also flies the ball on from a touch it already knows (chained). "On time": the share of touches the guest shows with no snap at all. The snap is over all touches, 0 for those on time: median / 95th percentile (m).`,
      '',
    );
    for (const [i, r] of ROUND_TRIPS.entries()) {
      out.push(`### ${r} ms round trip: ${r + BUFFER_MS} ms late`, '');
      out.push(
        table(
          ['Kind', 'n', 'Told when it happens: snap', 'Told ahead when known: on time', 'snap', 'Chained: on time', 'snap'],
          [...KINDS, 'all'].map((k): Cell[] => {
            const v = k === 'all' ? seen : seen.filter((x) => x.kind === k);
            const two = (list: number[]): string => `${f2(pct(list, 50))} / ${f2(pct(list, 95))}`;
            return [
              k,
              v.length,
              two(v.map((x) => x.plain[i])),
              pc(share(v, (x) => x.told[i] === 0)),
              two(v.map((x) => x.told[i])),
              pc(share(v, (x) => x.chained[i] === 0)),
              two(v.map((x) => x.chained[i])),
            ];
          }),
        ),
        '',
      );
    }

    out.push('## A player’s set', '');
    out.push(
      'An AI setter’s set is one touch: the ball leaves the hands the tick it arrives. A player’s is two: the catch, when the ball stops falling and loads in the hands, and the push 150 ms later (at the top of the bar). From the Easy set scene of experiment A, on time. The catch’s row is the ball held in the hands against the fall it was in (past 150 ms the push has gone too, which the row leaves out).',
      '',
    );
    out.push(
      table(
        ['Change of flight', 'Speed in (m/s)', 'Speed out (m/s)', ...LATE_MS.map((x) => `${x} ms late`)],
        seat.map((r): Cell[] => [r.kind, f1(r.vIn), f1(r.vOut), ...r.snap.map((d) => f2(d))]),
      ),
      '',
    );
    out.push(`(One fixed step is ${f1(TICK_MS)} ms: ${LATE_MS.map((x) => `${x} ms is ${f0(ticksOf(x))} steps`).join(', ')}.)`, '');

    writeOut('c-snap.md', out.join('\n'));
    writeOut(
      'c-snap.csv',
      csv(
        ['kind', ...LATE_MS.map((x) => `snapAt${x}ms`), 'speedIn', 'speedOut'],
        rows.map((r) => [r.kind, ...r.snap.map((d) => d.toFixed(3)), f1(r.vIn), f1(r.vOut)]),
      ),
    );
  });
});
