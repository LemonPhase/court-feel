import { describe, expect, it } from 'vitest';
import { COURT } from '../../../src/config';
import { copyBall, makeBall, stepBall, type BallEnv, type BallState } from '../../../src/physics/ball';
import { notices } from '../latency-timing/lib/notice';
import { RALLY_SECONDS, RALLY_SEEDS, eachRecording } from '../latency-timing/lib/rallySet';
import { DT } from '../latency-timing/lib/record';
import { ROUND_TRIPS, TICK_MS, f0, f1, f2, msOf, pc, pct, share, table, ticksOf, writeOut, type Cell } from './lib/report';

// Experiment E: AHEAD, REWIND and the mix, per round trip.
//
// Two measurements of its own, from the latency experiments' ten rally games and link model:
// (1) for each round trip, how late other people's touches are under each design, how far the ball
//     jumps then, and how many touches come with no jump at all;
// (2) for the mix (clients run AHEAD with a small buffer, and a rewind rescues a command that
//     misses its tick): how often a command misses, and by how much.
// The rest of the comparison (what the player's own touch is, what the server has to hold) is
// read from experiments A to D and put together in RESULTS.md. Writes out/e-compare.md.

const env: BallEnv = { netTop: COURT.netHeightMen };
/** the buffer an AHEAD client runs with (ms): two ticks, the latency experiments' wired link with some loss */
const BUFFER_MS = 17;

function apart(pre: BallState, post: BallState, ticks: number): number {
  if (ticks <= 0) return 0;
  const a = copyBall(pre, makeBall());
  const b = copyBall(post, makeBall());
  for (let k = 0; k < ticks; k++) {
    stepBall(a, DT, env);
    stepBall(b, DT, env);
  }
  return Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y, a.p.z - b.p.z);
}

// ---------------------------------------------------------------- the link (the latency experiments' model, experiment D there)

function dice(seed: number): { u(): number; n(): number } {
  let s = seed >>> 0;
  const u = (): number => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { u, n: () => Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u()) };
}

interface Link {
  label: string;
  median: number;
  sigma: number;
  stalls: boolean;
  loss: number;
}

const LINKS: Link[] = [
  { label: 'Wired, 1% loss', median: 1, sigma: 0.6, stalls: false, loss: 0.01 },
  { label: 'Wi-Fi, 1% loss', median: 4, sigma: 1.0, stalls: false, loss: 0.01 },
  { label: 'Wi-Fi with stalls, 2% loss', median: 4, sigma: 1.0, stalls: true, loss: 0.02 },
];
const COMMANDS = 600_000;
/** each packet carries the last two commands again */
const REPEATS = 2;

/** for every command, the least buffer (ms) that would have got it there on time (Infinity: every packet that carried it was lost) */
function needs(link: Link, seed: number): Float64Array {
  const d = dice(seed);
  const out = new Float64Array(COMMANDS).fill(Infinity);
  let stallUntil = -1;
  let nextStall = link.stalls ? -4000 * Math.log(Math.max(1e-12, d.u())) : Infinity;
  for (let j = 0; j < COMMANDS; j++) {
    const t = j * TICK_MS;
    if (t >= nextStall) {
      stallUntil = t + 20 + 60 * d.u();
      nextStall = stallUntil - 4000 * Math.log(Math.max(1e-12, d.u()));
    }
    const own = link.median * Math.exp(link.sigma * d.n());
    const jit = t < stallUntil ? stallUntil - t + own : own;
    if (d.u() < link.loss) continue;
    for (let c = j; c >= 0 && c >= j - REPEATS; c--) {
      const need = (j - c) * TICK_MS + jit;
      if (need < out[c]) out[c] = need;
    }
  }
  return out;
}

describe('E: AHEAD, REWIND and the mix', () => {
  interface Row {
    kind: string;
    pre: BallState;
    post: BallState;
    /** ticks of notice with the outcome known, as the dice are (0: none) */
    known: number;
    /** ticks from the brain's commit to the touch */
    commit: number;
  }
  const rows: Row[] = [];

  it('reads the rallies', () => {
    eachRecording({}, (rec) => {
      for (const n of notices(rec))
        rows.push({ kind: n.c.kind, pre: n.hit.pre, post: n.hit.post, known: n.known ? n.coming : 0, commit: n.sinceCommit });
    });
    expect(rows.length).toBeGreaterThan(1000);
  });

  it('writes the tables', () => {
    const out: string[] = ['# E. AHEAD, REWIND and the mix', ''];
    const two = (v: number[]): string => `${f2(pct(v, 50))} / ${f2(pct(v, 95))}`;
    const spikes = rows.filter((r) => r.kind === 'spike');

    out.push('## What a player sees of other people’s touches', '');
    out.push(
      `The ${rows.length} touches of the ten rally games (${RALLY_SEEDS.length} seeds, ${RALLY_SECONDS} s each). For each design: how late a touch that is not the viewer’s own is on their screen, how far the ball then jumps (median / 95th percentile, m; all touches, and spikes), and the share of touches that come with no jump at all. AHEAD: late by the viewer’s round trip plus a ${BUFFER_MS} ms buffer, every touch, an AI’s too; "no jump" is the share the server could announce that far ahead with its outcome if a touch were resolved when it is committed (the latency experiments’ rule; the game has no such code, so today it is 0%). REWIND, movement on arrival: a lagging person’s touch is late by that person’s command age for everybody; an AI’s touch is not late at all. REWIND, movement at its stamp: late only by what the command’s lead leaves (the brains’ leads; a person’s set push has none).`,
      '',
    );
    const head = ['', ...ROUND_TRIPS.map((r) => `${r} ms round trip`)];
    const cells = (
      late: (r: number) => number,
      none: ((x: Row, ticks: number) => boolean) | null,
      by: (x: Row, ticks: number) => number,
    ): Cell[][] => [
      ['late by', ...ROUND_TRIPS.map((r) => `${f0(msOf(late(r)))} ms`)],
      ['jump, any touch', ...ROUND_TRIPS.map((r) => two(rows.map((x) => apart(x.pre, x.post, by(x, late(r))))))],
      ['jump, a spike', ...ROUND_TRIPS.map((r) => two(spikes.map((x) => apart(x.pre, x.post, by(x, late(r))))))],
      ['no jump at all', ...ROUND_TRIPS.map((r) => (none ? pc(share(rows, (x) => none(x, late(r)))) : '0%'))],
    ];
    out.push('### AHEAD: every touch that is not the viewer’s own', '');
    const aheadLate = (r: number): number => Math.round((r + BUFFER_MS) / TICK_MS);
    out.push(
      table(head, [
        ...cells(aheadLate, null, (_x, t) => t),
        ['no jump, if touches were resolved when committed', ...ROUND_TRIPS.map((r) => pc(share(rows, (x) => x.known >= aheadLate(r))))],
        [
          'jump then, any touch',
          ...ROUND_TRIPS.map((r) => two(rows.map((x) => apart(x.pre, x.post, x.known >= aheadLate(r) ? 0 : aheadLate(r))))),
        ],
      ]),
      '',
    );
    out.push('### REWIND, movement on arrival: a lagging person’s touch, for everybody', '');
    out.push(
      table(
        head,
        cells(ticksOf, null, (_x, t) => t),
      ),
      '',
    );
    out.push('### REWIND, movement at its stamp: a lagging person’s touch, for everybody', '');
    out.push(
      table(
        head,
        cells(
          ticksOf,
          (x, t) => x.commit >= t,
          (x, t) => Math.max(0, t - x.commit),
        ),
      ),
      '',
    );

    out.push('## The mix: how often a command misses its tick, and by how much', '');
    out.push(
      `The latency experiments’ link model (their experiment D; chosen distributions, not a measured network): ${COMMANDS} commands a case, a packet a tick, each packet carrying the last ${REPEATS} commands again. A client runs AHEAD by its one-way delay plus the buffer in the first column. "Misses": the share of commands that are not at the server when their tick is played. For those, how late they are (ms): median / 95th percentile / the latest that arrived at all; and the share of all commands that a rewind bounded at 25, 50 and 100 ms would still not reach ("lost": no packet carrying the command arrived).`,
      '',
    );
    for (const link of LINKS) {
      const need = needs(link, 12345);
      out.push(`### ${link.label}`, '');
      out.push(
        table(
          [
            'Buffer',
            'Misses its tick',
            'Late by: median / 95th / most (ms)',
            'Beyond a 25 ms rewind',
            'Beyond 50 ms',
            'Beyond 100 ms',
            'Lost',
          ],
          [8, 17, 25, 33].map((k): Cell[] => {
            const late: number[] = [];
            let lost = 0;
            for (const n of need) {
              if (n === Infinity) lost++;
              else if (n > k) late.push(n - k);
            }
            const beyond = (b: number): string => `${(((late.filter((x) => x > b).length + lost) / COMMANDS) * 100).toFixed(3)}%`;
            return [
              `${k} ms`,
              `${(((late.length + lost) / COMMANDS) * 100).toFixed(2)}%`,
              late.length ? `${f1(pct(late, 50))} / ${f1(pct(late, 95))} / ${f1(late.reduce((a, b) => Math.max(a, b), 0))}` : '–',
              beyond(25),
              beyond(50),
              beyond(100),
              `${((lost / COMMANDS) * 100).toFixed(4)}%`,
            ];
          }),
        ),
        '',
      );
    }
    out.push('### Over a WebSocket (from ../websocket-loss/RESULTS.md)', '');
    out.push(
      'The model above loses packets one by one and nothing waits. A room server reached over a WebSocket is one ordered stream: a lost packet holds back everything behind it until it has been sent again. `../websocket-loss/RESULTS.md` measured that on real kernel TCP over an impaired path (not a real network); these rows are copied from its conclusion, not measured here. Inputs at 60 messages a second, a client buffer of 33 ms. A lost packet stalls delivery for about one message gap plus one and a quarter round trips: 37 ms at a 20 ms round trip, 47 ms at 30, 67 ms at 50, 115 to 130 ms at 100, up to 200 ms at 150.',
      '',
    );
    out.push(
      table(
        ['Round trip', 'Loss', 'Commands that miss their tick', 'Late by: median / 95th (ms)', 'Beyond a 150 ms rewind'],
        [
          ['20 ms', '0.1%', '0.10%', '13 / 22', '0'],
          ['20 ms', '1%', '1.3%', '13 / 33', '0.02%'],
          ['20 ms', '2%', '2.5%', '13 / 31', '0'],
          ['30 ms', '0.1%', '0.17%', '15 / 39', '0'],
          ['30 ms', '1%', '1.8%', '15 / 39', '0'],
          ['50 ms', '0.1%', '0.32%', '26 / 44', '0'],
          ['50 ms', '1%', '3.4%', '25 / 45', '0'],
          ['50 ms', '2%', '7.0%', '21 / 59', '0'],
        ],
      ),
      '',
    );
    out.push(
      'So over a WebSocket the mix’s rescue is not a few milliseconds, as in the model, but one to three ticks at the median and 22 to 59 ms at the 95th percentile, for one command in 300 to 1000 on a good link and one in 15 to 80 at 1 to 2% loss. A rescue bound of 50 ms reaches the 95th percentile at 20 to 30 ms round trip and falls just short of it at 50 ms.',
      '',
    );
    writeOut('e-compare.md', out.join('\n'));
  });
});
