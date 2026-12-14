import { describe, expect, it } from 'vitest';
import { TOUCH_SCENES } from '../latency-timing/lib/touchScenes';
import { difference, playScene, type Difference, type Outcome, type Policy } from './lib/lagServer';
import { ROUND_TRIPS, f0, f2, msOf, table, ticksOf, writeOut, type Cell } from './lib/report';

// Experiment B: can a server place a late touch into the ball's past, on the real simulation, and
// get the touch its player made?
//
// One scene a touch, the scripted hands of the latency experiments. The hands with no lag are the
// truth: each tick's intent is a command stamped with its tick. Every command then reaches the
// server d ticks after its stamp, and a server policy (./lib/lagServer.ts) decides what to do with
// it. The touch the server ends up with is read against the truth: grade, timing error, the ball
// off the touch, where it comes down, and the ball on every later tick.
// Writes out/b-rewind.md.

const SCENES: [string, string][] = [
  ['pass', 'Pass (serve pace)'],
  ['dig', 'Dig, 25 m/s'],
  ['set-easy-early-bar', 'Set, Easy, hands up early'],
  ['set-easy-ontime-same', 'Set, Easy, catch timed'],
  ['set-normal-ontime-bar', 'Set, Normal'],
  ['set-hard-ontime-bar', 'Set, Hard'],
  ['spike', 'Approach and spike'],
  ['block', 'Block'],
  ['serve-toss', 'Float serve'],
];

interface Rung {
  id: string;
  title: string;
  what: string;
  make(d: number): Policy;
}

const RUNGS: Rung[] = [
  {
    id: 'arrival',
    title: 'Judged on arrival',
    what: 'nothing is rewound (experiment A, with every command late by the same d)',
    make: (d) => ({ kind: 'arrival', d }),
  },
  {
    id: 'ball',
    title: 'Rewind the ball only',
    what: 'on a button command: the ball put back to the stamped tick, the command heard, the seat’s touches tried tick by tick with the athlete as it now is, the ball flown on to the present. The clock is left where it is',
    make: (d) => ({ kind: 'event', d, clock: false, action: false }),
  },
  {
    id: 'ball-clock',
    title: 'Rewind the ball and the clock',
    what: 'the same, with the simulation clock put back too while the command is heard and the touches are tried',
    make: (d) => ({ kind: 'event', d, clock: true, action: false }),
  },
  {
    id: 'ball-clock-action',
    title: 'Rewind the ball, the clock and the athlete’s action',
    what: 'the same, and the athlete’s action (its timers, whether it is held, whether it is resolved) and the contact system’s memory of it are put back to the stamped tick. The body stays where it now is',
    make: (d) => ({ kind: 'event', d, clock: true, action: true }),
  },
  {
    id: 'view',
    title: 'Movement on arrival, the seat’s ball d ago',
    what: 'movement is played when it arrives, and everything this seat’s athlete does with the ball (its assists, its contacts) is tested every tick against the ball as it was d ticks ago; a touch is flown on d ticks to the present',
    make: (d) => ({ kind: 'view', d }),
  },
  {
    id: 'rollback',
    title: 'Movement at its stamp: put back and replay',
    what: 'the ball, the clock, the athlete (body and action), the seat, the contact system, the judge and the dice are put back to the stamped tick and the ticks to the present are played again with the command in its place; until a command arrives the seat is taken to hold what it last held',
    make: (d) => ({ kind: 'rollback', d }),
  },
];

const ABLATIONS: Rung[] = [
  { id: 'rb-clock', title: 'Replay, the clock not put back', what: '', make: (d) => ({ kind: 'rollback', d, skip: ['clock'] }) },
  {
    id: 'rb-contact',
    title: 'Replay, the contact system’s memory not put back',
    what: '',
    make: (d) => ({ kind: 'rollback', d, skip: ['contact'] }),
  },
  {
    id: 'rb-recomputed',
    title: 'Replay, the prediction thrown away and made again',
    what: '',
    make: (d) => ({ kind: 'rollback', d, cache: 'recomputed' }),
  },
  {
    id: 'rb-stale',
    title: 'Replay, the present prediction kept for the ball put back',
    what: '',
    make: (d) => ({ kind: 'rollback', d, cache: 'stale' }),
  },
  {
    id: 'view-recomputed',
    title: 'Seat’s ball d ago, the prediction made again every tick',
    what: '',
    make: (d) => ({ kind: 'view', d, cache: 'recomputed' }),
  },
  {
    id: 'ev-recomputed',
    title: 'Ball, clock and action rewound, the prediction made again',
    what: '',
    make: (d) => ({ kind: 'event', d, clock: true, action: true, cache: 'recomputed' }),
  },
  {
    id: 'ev-stale',
    title: 'Ball, clock and action rewound, the present prediction kept',
    what: '',
    make: (d) => ({ kind: 'event', d, clock: true, action: true, cache: 'stale' }),
  },
];

const signed = (ms: number): string => `${ms >= 0 ? '+' : '−'}${f0(Math.abs(ms))} ms`;
const num = (v: number): string => (Number.isNaN(v) ? '–' : v < 0.005 ? '0' : f2(v));

function cell(x: Difference): string {
  if (x.same) return '=';
  if (x.grade === 'none') return '**never touched**';
  if (x.grade === 'Miss') return `**${x.note.startsWith('LIFT') ? 'a lift' : x.note || 'missed'}**`;
  const parts: string[] = [
    x.sameGrade
      ? 'same grade'
      : `${x.grade}${
          x.note
            ? ` (${x.note
                .split(' · ')
                .filter((p) => !/^[+−-]?\d/.test(p))
                .join(', ')})`
            : ''
        }`,
  ];
  if (!Number.isNaN(x.errMs) && Math.abs(x.errMs) >= 0.5) parts.push(`timing ${signed(x.errMs)}`);
  if (x.postV >= 0.005 || x.postP >= 0.005) parts.push(`ball off it ${num(x.postV)} m/s and ${num(x.postP)} m off`);
  if (!Number.isNaN(x.land) && x.land >= 0.005) parts.push(`lands ${num(x.land)} m off`);
  if (parts.length === 1 && x.after >= 1e-6) parts.push(`the ball later ${num(x.after)} m off`);
  return parts.join('; ');
}

const D = ROUND_TRIPS.map(ticksOf);
type P3 = { x: number; y: number; z: number } | undefined;
/** (NaN when the run had ended by then) */
const dist = (a: P3, b: P3): number => (a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : NaN);

describe('B: placing a late touch into the past', () => {
  const cells = new Map<string, string>();
  const body: Cell[][] = [];
  const cost: Cell[][] = [];
  const abl = new Map<string, string>();
  const dice: Cell[][] = [];
  let sizes: Record<string, number> = {};
  let exact = 0;
  let exactOf = 0;

  for (const [id, label] of SCENES) {
    it(label, () => {
      const sc = TOUCH_SCENES.find((s) => s.id === id)!;
      const truth = playScene(sc, { kind: 'truth' });
      expect(truth.touch?.grade, `${id} with no lag`).toBe('Perfect');
      const at = truth.touch!.tick;
      // the last button command before the touch: the press or release that decides it
      let press = 1;
      for (let k = 1; k <= at; k++) if (truth.stream[k].pressed.length || truth.stream[k].released.length) press = k;
      const run = (p: Policy): { got: Outcome; diff: Difference } => {
        const got = playScene(sc, p, truth.stream);
        return { got, diff: difference(truth, got, Math.max(at, got.touch?.tick ?? 0) + 1) };
      };
      for (const d of D) {
        const res = new Map<string, { got: Outcome; diff: Difference }>();
        for (const r of RUNGS) {
          const x = run(r.make(d));
          res.set(r.id, x);
          cells.set(`${r.id}/${id}/${d}`, cell(x.diff));
          if (r.id === 'view' || r.id === 'rollback') {
            exactOf++;
            if (x.diff.same) exact++;
          }
        }
        // ---- where the athlete is on the server
        const arrival = res.get('arrival')!.got;
        const view = res.get('view')!.got;
        const rb = res.get('rollback')!.got;
        const seen = truth.athFinal[press - 1];
        const hand = truth.athFinal[at];
        let shown = 0;
        for (let k = 1; k < Math.min(rb.athShown.length, rb.athFinal.length); k++)
          if (rb.athShown[k] && rb.athFinal[k]) shown = Math.max(shown, dist(rb.athShown[k], rb.athFinal[k]));
        let off = 0;
        for (let k = 1; k < Math.min(truth.athFinal.length, rb.athFinal.length); k++)
          if (rb.athFinal[k] && truth.athFinal[k]) off = Math.max(off, dist(truth.athFinal[k], rb.athFinal[k]));
        if (id === 'spike' || id === 'block')
          body.push([
            label,
            `${f0(msOf(d))} ms`,
            num(dist(seen, arrival.athFinal[press - 1 + d])),
            num(dist(seen, view.athFinal[press - 1 + d])),
            num(dist(hand, view.athFinal[at])),
            num(dist(hand, view.athFinal[at + d])),
            num(off),
            num(shown),
          ]);
        // ---- what each way of rewinding costs in the scene
        const paid = (g: Outcome): string =>
          `${g.jumps.length ? `${num(Math.max(...g.jumps.map((j) => j.dist)))} m` : 'none'} (${g.rewinds}, ${g.replayed}${g.takenBack ? `, ${g.takenBack} bounce taken back` : ''}${g.told > 1 ? `, told ${g.told} times` : ''})`;
        cost.push([label, `${f0(msOf(d))} ms`, paid(res.get('ball-clock-action')!.got), paid(view), paid(rb)]);
        sizes = rb.sizes;
        // ---- one thing left as it is
        if (d === D[1] || d === D[3]) for (const a of ABLATIONS) abl.set(`${a.id}/${id}/${d}`, cell(run(a.make(d)).diff));
      }
      // ---- the dice: the game's own stream, with and without something else rolling it
      if (id !== 'block' && !id.startsWith('set-normal') && !id.startsWith('set-hard') && id !== 'set-easy-ontime-same') {
        for (const others of [false, true]) {
          const seeded = playScene(sc, { kind: 'truth' }, undefined, { seed: 101, others });
          const seededAt = seeded.touch?.tick ?? 0;
          for (const d of [D[1], D[3]]) {
            const go = (p: Policy): string => {
              const got = playScene(sc, p, truth.stream, { seed: 101, others });
              return cell(difference(seeded, got, Math.max(seededAt, got.touch?.tick ?? 0) + 1));
            };
            dice.push([
              label,
              others ? 'something else rolls once a tick' : 'nobody else rolls',
              `${f0(msOf(d))} ms`,
              go({ kind: 'rollback', d }),
              go({ kind: 'rollback', d, skip: ['dice'] }),
              go({ kind: 'view', d }),
              go({ kind: 'event', d, clock: true, action: true }),
            ]);
          }
        }
      }
    });
  }

  it('writes the tables', () => {
    const out: string[] = ['# B. Placing a late touch into the ball’s past', ''];
    out.push(
      `Every command of a seat reaches the server d after its stamp: ${ROUND_TRIPS.map((r, i) => `${r} ms round trip is ${D[i]} steps (${f0(msOf(D[i]))} ms)`).join(', ')}. No interpolation delay is added; with 50 ms of it the same table is read one column to the right. "=": the touch is the touch made with no lag: the same grade and note, the same timing error, the same ball off it to the last digit kept (a millionth of a metre and of a metre a second), and the same ball on every later tick. Otherwise the cell says how it differs.`,
      '',
    );
    for (const r of RUNGS) {
      out.push(`## ${r.title}`, '', `What the server does: ${r.what}.`, '');
      out.push(
        table(
          ['Touch', ...ROUND_TRIPS.map((x) => `${x} ms round trip`)],
          SCENES.map(([id, label]): Cell[] => [label, ...D.map((d) => cells.get(`${r.id}/${id}/${d}`) ?? '')]),
        ),
        '',
      );
    }
    out.push(`The last two reproduce the touch in ${exact} of ${exactOf} cases.`, '');

    out.push('## Where the athlete is on the server', '');
    out.push(
      'Only the spike and the block are listed: in the other scenes the athlete stands still, and every column is 0. Distances in metres between the seat’s athlete on the server and the athlete its player saw. "At the press": when the last button command before the touch arrives, against where the player’s own athlete was when they pressed. "At the touch": on the tick the ball is at the hand in the server’s present (when a server that does not rewind has to resolve it), and d later (when a server that tests against the ball d ago resolves it). "Replay": with movement played at its stamp, how far the athlete as it stands is from the truth on any tick, and how far the athlete the server was showing everyone else was from where it turned out to be (the seat was taken to hold what it last held).',
      '',
    );
    out.push(
      table(
        [
          'Touch',
          'd',
          'On arrival, at the press (assists on the present ball)',
          'On arrival, at the press (assists on the ball d ago)',
          'On arrival, at the touch: the ball’s tick',
          'On arrival, at the touch: d later',
          'Replay: as it stands',
          'Replay: shown to others, at most',
        ],
        body,
      ),
      '',
    );

    out.push('## One thing left as it is', '');
    out.push(
      'The two ways that reproduce every touch, and the best of the brief’s own recipe, with one part not put back. The prediction is the ball’s cached flight (`BallEntity.ensurePrediction`): "made again" throws it away with every rewind, so it is dated by whoever asks first afterwards; "the present one kept" uses the prediction made for the ball as it now is for the ball put back.',
      '',
    );
    for (const a of ABLATIONS) {
      out.push(`### ${a.title}`, '');
      out.push(
        table(
          ['Touch', `${ROUND_TRIPS[1]} ms round trip`, `${ROUND_TRIPS[3]} ms round trip`],
          SCENES.map(([id, label]): Cell[] => [label, abl.get(`${a.id}/${id}/${D[1]}`) ?? '', abl.get(`${a.id}/${id}/${D[3]}`) ?? '']),
        ),
        '',
      );
    }

    out.push('## The dice', '');
    out.push(
      'The same scenes with the simulation’s own dice (seed 101), read against the touch with no lag and the same dice. In the second half something else rolls the one shared stream once every tick, as a brain somewhere on the court does: a touch resolved d later than its tick then finds the dice d rolls further on. (The block throws no dice.)',
      '',
    );
    out.push(
      table(
        [
          'Touch',
          'The dice',
          'd',
          'Replay, dice put back',
          'Replay, dice not put back',
          'Seat’s ball d ago',
          'Ball, clock and action rewound',
        ],
        dice,
      ),
      '',
    );

    out.push('## What each rewind costs in these scenes', '');
    out.push(
      'For three servers: the furthest the present ball moved in one rewind (what every other machine sees as a jump), then in brackets how many times the server changed the past and how many fixed steps it played a second time for it (the ball’s step alone for the first two, the whole simulation’s for the replay). "Bounce taken back": a floor contact of the old flight the server had already seen. "Told n times": the contact system announced a touch by this athlete, and then another in its place (the lift, then the set).',
      '',
    );
    out.push(
      table(
        [
          'Touch',
          'd',
          'Ball, clock and action rewound',
          'Movement on arrival, the seat’s ball d ago',
          'Movement at its stamp: put back and replay',
        ],
        cost,
      ),
      '',
    );
    out.push('## How much has to be kept a tick', '');
    out.push(
      'The values the harness copied every tick to be able to put a one-seat scene back (numbers, flags and references; a 200 ms history is 24 of these). For a room, the bodies, actions and seats are per athlete.',
      '',
    );
    out.push(
      table(
        ['Part', 'Values'],
        Object.entries(sizes).map(([k, v]): Cell[] => [k, v]),
      ),
      '',
    );
    writeOut('b-rewind.md', out.join('\n'));
  });
});
