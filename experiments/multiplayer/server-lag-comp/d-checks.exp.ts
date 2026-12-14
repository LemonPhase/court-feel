import { describe, expect, it } from 'vitest';
import { Athlete } from '../../../src/game/athlete';
import { DT } from '../latency-timing/lib/record';
import { TOUCH_SCENES } from '../latency-timing/lib/touchScenes';
import { difference, playScene, type Difference, type Wire } from './lib/lagServer';
import { TICK_MS, f0, f2, msOf, pc, table, writeOut, type Cell } from './lib/report';
import { Validator, layers, type Command } from './lib/validate';

// Experiment D: the server's checks on a stamped command, and what gets past them.
//
// The validator (./lib/validate.ts) is the rule a room server would run. Part 1 feeds it the
// command streams of honest and dishonest clients, with no game, and reads how much earlier than
// the truth it lets a button command be placed. Part 2 puts the validator in front of the real
// simulation (experiment B's replay server) and reads the grade a dishonest client's late hands
// are given. Writes out/d-checks.md.

/** the bounds asked for (ms), in ticks */
const BOUNDS = [50, 100, 150].map((ms) => Math.round(ms / TICK_MS));
/** an honest client 20 ms away: the picture is one tick old, a command takes two more to be played: its stamps are 3 ticks (25 ms) old */
const DOWN = 1;
const UP = 2;
const AGE = DOWN + UP;
const TICKS = 24_000;
const EDGE_EVERY = 240;
const PING_EVERY = 30;
const ME = 'session';

interface Sent {
  arrive: number;
  cmd: Command;
  /** the newest tick of the server's game the client had really seen when it made this command */
  saw: number;
}

interface Client {
  id: string;
  title: string;
  what: string;
  /** the commands it sends, and by how much it holds back its answer to each of the server's pings (ticks) */
  play(bound: number): { sends: Sent[]; pongDelay: number };
}

/** a small seeded generator (mulberry32) */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return (): number => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** the tick of the server's game a client shows at its own tick r */
const view = (r: number): number => r - DOWN;
/** the moments worth timing: one every two seconds of the server's game */
const isMoment = (tick: number): boolean => tick > 0 && tick % EDGE_EVERY === 0;
const cmd = (seq: number, stamp: number, edge: boolean): Command => ({ session: ME, seat: 0, seq, stamp, edge });

const CLIENTS: Client[] = [
  {
    id: 'honest',
    title: 'Honest, 20 ms away, clean link',
    what: 'stamps each command with the tick it is showing, sends it at once',
    play: () => {
      const sends: Sent[] = [];
      for (let r = 1; r <= TICKS; r++) sends.push({ arrive: r + UP, cmd: cmd(r, view(r), isMoment(view(r))), saw: view(r) });
      return { sends, pongDelay: 0 };
    },
  },
  {
    id: 'wifi',
    title: 'Honest, 20 ms away, Wi-Fi that stalls',
    what: 'the same, over the latency experiments’ worst link: jitter with a heavy tail (median 4 ms, 99.9% under 89 ms) and a stall of 20 to 80 ms about every 4 s; a command never overtakes the one before it',
    play: () => {
      const u = dice(7);
      const normal = (): number => Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u());
      const sends: Sent[] = [];
      let stallUntil = -1;
      let nextStall = -4000 * Math.log(Math.max(1e-12, u()));
      let lastArrive = 0;
      for (let r = 1; r <= TICKS; r++) {
        const t = r * TICK_MS;
        if (t >= nextStall) {
          stallUntil = t + 20 + 60 * u();
          nextStall = stallUntil - 4000 * Math.log(Math.max(1e-12, u()));
        }
        const own = 4 * Math.exp(normal());
        const jitter = t < stallUntil ? stallUntil - t + own : own;
        const arrive = Math.max(lastArrive, r + UP + Math.floor(jitter / TICK_MS));
        lastArrive = arrive;
        sends.push({ arrive, cmd: cmd(r, view(r), isMoment(view(r))), saw: view(r) });
      }
      return { sends, pongDelay: 0 };
    },
  },
  {
    id: 'early',
    title: '1. Stamps every command as early as the bound lets it',
    what: 'really 20 ms away; subtracts a constant from every stamp so each reads exactly as old as the bound, and so acts on everything that much later than it claims. Answers pings at once',
    play: (bound) => {
      const x = bound - AGE;
      const sends: Sent[] = [];
      for (let r = 1; r <= TICKS; r++) sends.push({ arrive: r + UP, cmd: cmd(r, view(r) - x, isMoment(view(r) - x)), saw: view(r) });
      return { sends, pongDelay: 0 };
    },
  },
  {
    id: 'hold',
    title: '2. Holds a touch until it has seen where the ball went, then back-dates it',
    what: 'honest stamps, but at every moment worth timing it stops sending for as long as the bound lets it, watches, and then sends the held commands in one burst with the stamps they would have had',
    play: (bound) => holding(bound, 1),
  },
  {
    id: 'hold-some',
    title: '2b. The same, on one touch in eight',
    what: 'as 2, but only for the touches that matter most to it',
    play: (bound) => holding(bound, 8),
  },
  {
    id: 'jumps',
    title: '3. Stamps that jump around',
    what: 'every command is stamped a different, random amount into the past, up to the bound; the button commands the full amount',
    play: (bound) => {
      const x = bound - AGE;
      const u = dice(11);
      const sends: Sent[] = [];
      for (let r = 1; r <= TICKS; r++) {
        // it presses when it has seen x more than it claims
        const press = isMoment(view(r) - x);
        const back = r === 1 ? 0 : press ? x : Math.floor(u() * (x + 1));
        sends.push({ arrive: r + UP, cmd: cmd(r, view(r) - back, press), saw: view(r) });
      }
      return { sends, pongDelay: 0 };
    },
  },
  {
    id: 'fake',
    title: '4. Really 20 ms away, claims the bound',
    what: 'as 1, and it also holds back its answer to every ping by the same amount, so the server measures the round trip it claims',
    play: (bound) => {
      const x = bound - AGE;
      const sends: Sent[] = [];
      for (let r = 1; r <= TICKS; r++) sends.push({ arrive: r + UP, cmd: cmd(r, view(r) - x, isMoment(view(r) - x)), saw: view(r) });
      return { sends, pongDelay: x };
    },
  },
];

function holding(bound: number, every: number): { sends: Sent[]; pongDelay: number } {
  const h = bound - AGE;
  const sends: Sent[] = [];
  let moments = 0;
  for (let r = 1; r <= TICKS; r++) {
    if (isMoment(view(r)) && moments++ % every === 0 && h > 0) {
      // held from here for h ticks; everything goes at r + h, decided with what was on screen then
      for (let j = 0; j <= h; j++) sends.push({ arrive: r + h + UP, cmd: cmd(r + j, view(r + j), j === 0), saw: view(r + h) });
      r += h;
      continue;
    }
    sends.push({ arrive: r + UP, cmd: cmd(r, view(r), isMoment(view(r))), saw: view(r) });
  }
  return { sends, pongDelay: 0 };
}

interface Result {
  /** on button commands: how much earlier than the client had really seen it the server places the command (ticks) */
  most: number;
  share: number;
  edges: number;
  /** on button commands: how much later than its stamp the server placed an honest command (ticks) */
  clampMost: number;
  clampShare: number;
  flagged: boolean;
  violations: number;
  refused: number;
}

function judge(client: Client, bound: number, layer: ReturnType<typeof layers>[number]): Result {
  const v = new Validator(layer.checks);
  v.join(ME, 0);
  const { sends, pongDelay } = client.play(bound);
  const byTick = new Map<number, Sent[]>();
  for (const s of sends) {
    const at = byTick.get(s.arrive) ?? [];
    at.push(s);
    byTick.set(s.arrive, at);
  }
  const res: Result = { most: 0, share: 0, edges: 0, clampMost: 0, clampShare: 0, flagged: false, violations: 0, refused: 0 };
  let ahead = 0;
  let clamped = 0;
  for (let now = 1; now <= TICKS + bound + UP; now++) {
    // the server pings; the answer is back a round trip later, or when the client lets it go
    const sent = now - AGE - pongDelay;
    if (sent > 0 && sent % PING_EVERY === 0) v.pong(ME, sent, now);
    for (const s of byTick.get(now) ?? []) {
      const verdict = v.accept(s.cmd, now);
      if (!verdict.ok) {
        res.refused++;
        continue;
      }
      if (!s.cmd.edge) continue;
      res.edges++;
      const gain = s.saw - verdict.stamp;
      res.most = Math.max(res.most, gain);
      if (gain >= 1) ahead++;
      res.clampMost = Math.max(res.clampMost, verdict.clamped);
      if (verdict.clamped > 0) clamped++;
    }
  }
  res.share = res.edges ? ahead / res.edges : 0;
  res.clampShare = res.edges ? clamped / res.edges : 0;
  res.flagged = v.flagged(ME);
  res.violations = v.violations(ME);
  return res;
}

const SCENES: [string, string][] = [
  ['pass', 'Pass (serve pace)'],
  ['dig', 'Dig, 25 m/s'],
  ['set-easy-early-bar', 'Set, Easy, hands up early'],
  ['set-hard-ontime-bar', 'Set, Hard'],
  ['spike', 'Approach and spike'],
  ['block', 'Block'],
  ['serve-toss', 'Float serve'],
];

const words = (x: Difference): string => {
  if (x.same) return 'Perfect, the on-time touch';
  if (x.grade === 'none') return 'never touched';
  if (x.grade === 'Miss') return x.note.startsWith('LIFT') ? 'a lift' : x.note || 'missed';
  const note = x.note
    .split(' · ')
    .filter((p) => !/^[+−-]?\d/.test(p) && p !== 'Outside')
    .join(', ');
  const land = !Number.isNaN(x.land) && x.land >= 0.05 ? `, lands ${f2(x.land)} m off` : '';
  return `${x.grade}${note ? ` (${note})` : ''}${land}`;
};

describe('D: the server’s checks', () => {
  const part1 = new Map<string, Result>();
  const grades: Cell[][] = [];

  it('membership, order and rate are refused as written', () => {
    const v = new Validator(layers(18)[3].checks);
    v.join(ME, 0);
    expect(v.accept({ session: 'stranger', seat: 0, seq: 1, stamp: 1, edge: false }, 4)).toEqual({ ok: false, why: 'not a member' });
    expect(v.accept({ session: ME, seat: 3, seq: 1, stamp: 1, edge: false }, 4)).toEqual({ ok: false, why: 'not a member' });
    expect(v.accept(cmd(1, 1, false), 4).ok).toBe(true);
    expect(v.accept(cmd(1, 1, false), 4)).toEqual({ ok: false, why: 'old sequence number' });
    // a flood: more commands in one tick than a stall could have held back
    let refused = 0;
    for (let s = 2; s < 60; s++) if (!v.accept(cmd(s, s, false), 5).ok) refused++;
    expect(refused).toBeGreaterThan(30);
  });

  it('part 1: each client against each layer of checks', () => {
    for (const bound of BOUNDS)
      for (const layer of layers(bound))
        for (const client of CLIENTS) part1.set(`${client.id}/${bound}/${layer.id}`, judge(client, bound, layer));
    // an honest client on a clean link is never moved, at any layer
    for (const bound of BOUNDS) for (const layer of layers(bound)) expect(part1.get(`honest/${bound}/${layer.id}`)!.clampMost).toBe(0);
  });

  for (const [id, label] of SCENES) {
    it(`part 2: ${label}`, () => {
      const sc = TOUCH_SCENES.find((s) => s.id === id)!;
      const truth = playScene(sc, { kind: 'truth' });
      const at = truth.touch!.tick;
      const row: Cell[] = [label];
      for (const bound of BOUNDS) {
        const late = bound - AGE;
        // ---- hands that are really this late, honestly stamped: what they earn
        const honest = playScene(sc, { kind: 'arrival', d: late }, truth.stream);
        const earned = words(difference(truth, honest, Math.max(at, honest.touch?.tick ?? 0) + 1));
        // ---- the same late hands, each command stamped as if it had been on time, through the validator
        const through = (layerId: string, pongDelay: number): string => {
          const v = new Validator(layers(bound).find((l) => l.id === layerId)!.checks);
          v.join(ME, 0);
          for (let p = PING_EVERY; p < 200; p += PING_EVERY) v.pong(ME, p, p + AGE + pongDelay);
          const placed = new Map<number, number>();
          for (let k = 1; k < truth.stream.length; k++) {
            const s = truth.stream[k];
            const verdict = v.accept(cmd(k, k, s.pressed.length + s.released.length > 0), k + late + AGE);
            if (verdict.ok) placed.set(k, verdict.stamp);
          }
          const wire: Wire = (k) => (placed.has(k) ? { arrive: k + late + AGE, stamp: placed.get(k)! } : null);
          const got = playScene(sc, { kind: 'rollback', d: bound, wire }, truth.stream);
          return words(difference(truth, got, Math.max(at, got.touch?.tick ?? 0) + 1));
        };
        row.push(`${earned} → **${through('bound', 0)}** → ${through('tie', 0)} → **${through('tie', late)}**`);
      }
      grades.push(row);
    });
  }

  it('writes the tables', () => {
    const out: string[] = ['# D. The server’s checks, and what gets past them', ''];
    out.push('## The checks', '');
    out.push(
      'A command carries the session it came in on, the seat it is for, its number in that client’s stream, and the tick the client says it is for. The validator (`lib/validate.ts`) answers with the tick the server takes it to be for. In layers, each added to the one before:',
      '',
      '- **Membership.** The session is in this room and in the seat the command names; otherwise the command is refused.',
      '- **The bound.** A stamp older than the bound is taken to be exactly the bound old (the rest is real lateness, and is judged as such). A stamp from the future is taken as now.',
      '- **Order and rate.** Sequence numbers only go up (a command that was repeated in a later packet is dropped). The stamp moves with the sequence number, one tick a command; the difference between them may shift by one tick at most once a second (a client re-timing its clock), and any other stamp is replaced by the one its place in the stream gives. At most one command a tick, with room for the burst a stalled link lets through at once (the bound plus 50 ms).',
      '- **The tie to the server’s own measurement.** The server pings each client four times a second and keeps the least of the last 16 round trips. A stamp may be as old as that round trip, plus the interpolation delay the protocol fixes (none here), plus a tolerance for jitter (2 ticks, 17 ms), and never older than the bound. Older is taken as that old.',
      '- **Late button commands counted.** Of a client’s last 20 button commands, those more than one tick older than its measured round trip are counted; at 5 the client loses its tolerance.',
      '',
    );
    out.push('## Part 1: how much earlier than the truth a button command is placed', '');
    out.push(
      `Streams of ${TICKS} commands (${f0((TICKS * TICK_MS) / 1000)} s), a moment worth timing every 2 s. Every dishonest client is really 20 ms away (its honest stamps would be ${AGE} ticks, ${f0(msOf(AGE))} ms, old). "Ahead": on its button commands, how much later the client had really seen the game than the tick the server placed the command on: time it had to watch before deciding. The most on any button command (ms), and the share of button commands placed at least a tick early. For the two honest clients the cell is what the checks cost them: the share of their button commands placed later than their stamp and the most by which (ms).`,
      '',
    );
    for (const bound of BOUNDS) {
      out.push(`### Bound ${f0(msOf(bound))} ms`, '');
      out.push(
        table(
          ['Client', ...layers(bound).map((l) => l.title)],
          CLIENTS.map((c): Cell[] => [
            c.title,
            ...layers(bound).map((l) => {
              const r = part1.get(`${c.id}/${bound}/${l.id}`)!;
              const notes = [
                r.flagged ? 'tolerance taken away' : '',
                r.violations ? `${r.violations} stamps replaced` : '',
                r.refused ? `${r.refused} refused` : '',
              ]
                .filter(Boolean)
                .join(', ');
              const main =
                c.id === 'honest' || c.id === 'wifi'
                  ? r.clampMost === 0
                    ? 'untouched'
                    : `${pc(r.clampShare)} placed late, at most ${f0(msOf(r.clampMost))} ms`
                  : r.most <= 0
                    ? 'nothing'
                    : `${f0(msOf(r.most))} ms, ${pc(r.share)} of button commands`;
              return notes ? `${main} (${notes})` : main;
            }),
          ]),
        ),
        '',
      );
    }
    out.push('What each client does:', '', ...CLIENTS.map((c) => `- **${c.title}**: ${c.what}.`), '');

    out.push('## Part 2: what that is worth in grades, on the real simulation', '');
    out.push(
      `The validator in front of experiment B’s replay server. The client is really 20 ms away and makes every touch as late as the bound lets it hide (bound less ${f0(msOf(AGE))} ms: ${BOUNDS.map((b) => `${f0(msOf(b - AGE))} ms`).join(', ')}), having watched the ball that much longer, and stamps each command as if it had been on time. Each cell, in order: what hands that late honestly earn → **what the bound alone gives them** → what the tie to the measured round trip gives them → **what it gives a client that also holds back its pings (client 4)**.`,
      '',
    );
    out.push(table(['Touch', ...BOUNDS.map((b) => `bound ${f0(msOf(b))} ms: ${f0(msOf(b - AGE))} ms hidden`)], grades), '');

    out.push('## What the hidden time is worth to a body', '');
    out.push(
      'With movement played at its stamp, the same back-dating moves the body too. How far an athlete gets from a standstill in the hidden time (a real `Athlete` stepped with the stick held over), and how far a ball travels in it.',
      '',
    );
    const run = (role: 'L' | 'MB', sprint: boolean, ticks: number): number => {
      const a = new Athlete(role, 1);
      a.place(0, 6, 0);
      a.cmd.moveX = 1;
      a.cmd.sprint = sprint;
      for (let k = 1; k <= ticks; k++) a.step(DT, k * DT);
      return Math.abs(a.pos.x);
    };
    out.push(
      table(
        [
          'Hidden time',
          'Libero, shuffling sideways (m)',
          'Libero, sprinting sideways (m)',
          'Middle, shuffling along the net (m)',
          'A 25 m/s spike travels (m)',
          'A 17 m/s serve travels (m)',
        ],
        BOUNDS.map((b): Cell[] => {
          const t = b - AGE;
          return [
            `${f0(msOf(t))} ms`,
            f2(run('L', false, t)),
            f2(run('L', true, t)),
            f2(run('MB', false, t)),
            f2(25 * t * DT),
            f2(17 * t * DT),
          ];
        }),
      ),
      '',
    );
    writeOut('d-checks.md', out.join('\n'));
  });
});
