// (first: the game's modules must be loaded after it, see the file)
import './lib/weak';
import { describe, expect, it } from 'vitest';
import { COURT } from '../../../src/config';
import { copyBall, makeBall, stepBall, type BallEnv, type BallState, type CollisionEvent } from '../../../src/physics/ball';
import { notices } from '../latency-timing/lib/notice';
import { playRallies } from '../latency-timing/lib/rally';
import { RALLY_SECONDS, RALLY_SEEDS } from '../latency-timing/lib/rallySet';
import { DT } from '../latency-timing/lib/record';
import { WINDOW, forkRallies, frameOf, type Fork, type Seen } from './lib/fork';
import { ROUND_TRIPS, TICK_MS, f0, f2, msOf, pc, pct, share, table, ticksOf, writeOut, type Cell } from './lib/report';

// Experiment C: what placing a touch into the past costs everybody else.
//
// The Mini Rally with twelve brains, the latency experiments' ten games. Every touch is taken in
// turn to be a lagging person's, known to the server d after it happened.
// (1) How far the ball the server had, and every machine was showing, is from the new ball: both
//     flights flown with the game's own step from the ball before and after the touch.
// (2) What the server's own game did in those d: the game is put back to just before the touch
//     and played on with that one touch held back (./lib/fork.ts), and read against the game as
//     it really went.
// (3) What an AI defender has left when a person's attack is placed d in the past.
// Writes out/c-cost.md.

const D = ROUND_TRIPS.map(ticksOf);
const KINDS = ['serve', 'pass', 'dig', 'set', 'spike', 'tip', 'block'];
const env: BallEnv = { netTop: COURT.netHeightMen };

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

/** ticks until a ball crosses the net's plane, and until it first comes down, flown untouched (Infinity: not within 4 s) */
function flight(from: BallState): { net: number; floor: number } {
  const s = copyBall(from, makeBall());
  const events: CollisionEvent[] = [];
  let net = Infinity;
  let z = s.p.z;
  for (let k = 1; k <= 480; k++) {
    events.length = 0;
    stepBall(s, DT, env, events);
    if (net === Infinity && z !== 0 && Math.sign(s.p.z) !== Math.sign(z)) net = k;
    z = s.p.z;
    if (events.some((e) => e.kind === 'floor')) return { net, floor: k };
  }
  return { net, floor: Infinity };
}

interface Jump {
  kind: string;
  /** the jump when the touch is placed d in the past, for each d */
  whole: number[];
  /** the same when the server knew the action was coming: late only by d less the lead of its command */
  lead: number[];
  /** ticks from the brain's commit to the touch */
  commit: number;
}

interface Attack {
  kind: string;
  /** ticks from the hit to: the block's touch, the net's plane, the floor if nobody plays it, the first touch by a defender, that defender's commit */
  block: number;
  net: number;
  floor: number;
  /** the ball came down with nobody touching it after the attack */
  down: number;
  dig: number;
  digCommit: number;
}

const others = (f: Fork, list: Seen[], d: number): Map<string, number> => {
  const m = new Map<string, number>();
  for (const e of list) {
    if (e.dt >= d || e.who < 0 || e.who === f.who) continue;
    if (!e.what.startsWith('act:') && e.what !== 'jump' && e.what !== 'dive') continue;
    const key = `${e.who}:${e.what}`;
    m.set(key, (m.get(key) ?? 0) + 1);
  }
  return m;
};
const more = (a: Map<string, number>, b: Map<string, number>): boolean => [...a].some(([k, n]) => n > (b.get(k) ?? 0));
const ball = (list: Seen[], what: string, d: number): boolean => list.some((e) => e.who === -1 && e.what === what && e.dt < d);

/** how far the furthest other athlete is from where it really was, at the end of the d ticks (m) */
function moved(f: Fork, d: number): number {
  const a = f.heldAt[d - 1];
  const b = f.realAt[d - 1];
  let far = 0;
  for (let i = 0; i < a.length / 3; i++) {
    if (i === f.who) continue;
    far = Math.max(far, Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1], a[i * 3 + 2] - b[i * 3 + 2]));
  }
  return far;
}

describe('C: what a rewind costs everybody else', () => {
  const jumps: Jump[] = [];
  const attacks: Attack[] = [];
  const forks: Fork[] = [];
  let rallies = 0;
  let floorsThatEnded = 0;

  it('the copy of the whole game is exact', () => {
    const seed = RALLY_SEEDS[0];
    const plain = forkRallies({ seed, seconds: 120, fork: false });
    const frames = new Set(plain.lines.map((l) => frameOf(Number(l.split(' ')[0]))));
    // played with every touch forked, the game is the game it was
    const forked = forkRallies({ seed, seconds: 120, fork: true, frames });
    expect(forked.lines).toEqual(plain.lines);
    // with nobody's touch held back, a held-back stretch is the game as it really went
    const nobody = forkRallies({ seed, seconds: 120, fork: true, frames, holdNobody: true });
    expect(nobody.forks.length).toBeGreaterThan(40);
    for (const f of nobody.forks) {
      expect(f.held).toEqual(f.real);
      expect(f.heldAt).toEqual(f.realAt);
    }
    // and without the one piece of state no object holds, it is not
    const without = forkRallies({ seed, seconds: 120, fork: true, frames, leaveOut: 'give way' });
    expect(without.lines).not.toEqual(plain.lines);
  });

  for (const seed of RALLY_SEEDS) {
    it(`seed ${seed}`, () => {
      const { rec } = playRallies({ seed, seconds: RALLY_SECONDS });
      if (!rec) throw new Error('no recording');
      rallies += rec.rallies.filter((r) => r.endTick > 0).length;
      floorsThatEnded += rec.rallies.filter((r) => r.endTick > 0 && rec.floors.some((f) => f.tick === r.endTick)).length;
      const ns = notices(rec);
      for (const n of ns) {
        jumps.push({
          kind: n.c.kind,
          whole: D.map((d) => apart(n.hit.pre, n.hit.post, d)),
          lead: D.map((d) => apart(n.hit.pre, n.hit.post, Math.max(0, d - n.sinceCommit))),
          commit: n.sinceCommit,
        });
        if (n.c.kind !== 'spike' && n.c.kind !== 'tip') continue;
        const rally = rec.rallies[n.c.rally];
        const later = rally.contacts.filter((c) => c.tick > n.c.tick && !c.miss);
        const next = later[0];
        const dig = later.find((c) => c.who.side !== n.c.who.side && c.kind !== 'block');
        const fl = flight(n.hit.post);
        const down = rec.floors.find((f) => f.after === n.c);
        attacks.push({
          kind: n.c.kind,
          block: next && next.kind === 'block' ? next.tick - n.c.tick : Infinity,
          net: fl.net,
          floor: fl.floor,
          down: down ? down.tick - n.c.tick : Infinity,
          dig: dig ? dig.tick - n.c.tick : Infinity,
          digCommit: dig && dig.act ? dig.act.tick - n.c.tick : Infinity,
        });
      }
      const frames = new Set(rec.contacts.filter((c) => !c.miss).map((c) => frameOf(c.tick)));
      const run = forkRallies({ seed, seconds: RALLY_SECONDS, fork: true, frames });
      expect(run.missed).toBe(0);
      forks.push(...run.forks);
    });
  }

  it('writes the tables', () => {
    const out: string[] = ['# C. What a rewind costs everybody else', ''];
    out.push(
      `Ten games of the Mini Rally with twelve brains (seeds ${RALLY_SEEDS[0]} to ${RALLY_SEEDS[RALLY_SEEDS.length - 1]}, ${RALLY_SECONDS} s each): ${rallies} rallies played out, ${jumps.length} touches that changed the ball’s flight. Each touch in turn is taken to be a lagging person’s, placed d into the past: ${ROUND_TRIPS.map((r, i) => `${r} ms round trip is ${D[i]} steps (${f0(msOf(D[i]))} ms)`).join(', ')}.`,
      '',
    );

    // ---------------------------------------------------------------- (1)
    out.push('## (1) How far the ball jumps', '');
    out.push(
      'The distance (m) between the ball the server had, which every machine was showing, and the ball on its new flight, at the moment the server places the touch. Median / 95th percentile. Under REWIND it is the toucher’s lag that sets d, and everybody else sees the jump: the other players, the AI and the judge, whatever their own lag. Under AHEAD the same table is read with the viewer’s own lag (their round trip plus their buffer) for every touch that is not their own, an AI’s included, and the toucher’s lag does not matter.',
      '',
    );
    const two = (list: number[]): string => `${f2(pct(list, 50))} / ${f2(pct(list, 95))}`;
    const of = <T extends { kind: string }>(list: T[], k: string): T[] => (k === 'all' ? list : list.filter((x) => x.kind === k));
    out.push(
      table(
        ['Kind', 'n', ...ROUND_TRIPS.map((r, i) => `placed ${f0(msOf(D[i]))} ms back (${r} ms round trip)`)],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(jumps, k);
          return [k, v.length, ...D.map((_, i) => two(v.map((x) => x.whole[i])))];
        }),
      ),
      '',
    );
    out.push('### When the server already knew the action', '');
    out.push(
      'A server that plays a seat’s commands at their stamps (experiment B’s replay) has heard the command that decides a touch d after it was given, which for most touches is before the ball gets there: a swing is released, the arms are put out, the hands go up. The touch then happens on the server’s own tick and nothing jumps. It is placed into the past only by what is left, d less the lead of the command. The leads here are the brains’ (the tick each began the action that made the touch; median in ms in the second column). A person’s differ: the scripted hands of experiment A lead a pass by 250 ms, a dig by 125 ms, a spike or a serve by 92 ms, and a set’s push by nothing at all (it leaves on the tick the release is heard), so a person’s set is always the table above. Median / 95th percentile of the jump (m), and the share of touches with no jump at all.',
      '',
    );
    out.push(
      table(
        ['Kind', 'Lead, median (ms)', ...ROUND_TRIPS.map((r, i) => `${f0(msOf(D[i]))} ms (${r} ms round trip)`)],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(jumps, k);
          return [
            k,
            f0(
              pct(
                v.map((x) => x.commit * TICK_MS),
                50,
              ),
            ),
            ...D.map((_, i) => `${two(v.map((x) => x.lead[i]))}, ${pc(share(v, (x) => x.lead[i] === 0))} none`),
          ];
        }),
      ),
      '',
    );

    // ---------------------------------------------------------------- (2)
    out.push('## (2) What had already happened on the server', '');
    out.push(
      `${forks.length} touches, each played again from the start of its frame with that touch held back for 150 ms and everything else left to play (the ball flies on untouched; the brains play what they see). Read at d = ${D.map((d) => f0(msOf(d))).join(', ')} ms. The share of touches of each kind for which, by the time the server hears of the touch, the thing in the heading had happened.`,
      '',
    );
    const shares = (title: string, why: string, test: (f: Fork, d: number) => boolean): void => {
      out.push(`### ${title}`, '', why, '');
      out.push(
        table(
          ['Kind', 'n', ...D.map((d) => `${f0(msOf(d))} ms`)],
          [...KINDS, 'all'].map((k): Cell[] => {
            const v = of(forks, k);
            return [k, v.length, ...D.map((d) => pc(share(v, (f) => test(f, d))))];
          }),
        ),
        '',
      );
    };
    shares(
      'The untouched ball reached the floor',
      'The ball the touch should have met has bounced on the server (and on every machine that shows the server’s ball).',
      (f, d) => ball(f.held, 'floor', d),
    );
    shares(
      'The judge called the point',
      'The server’s judge ended the rally on the untouched ball: a point that has to be taken back, or held until no touch can still arrive.',
      (f, d) => ball(f.held, 'point', d),
    );
    shares(
      'The untouched ball crossed the net’s plane',
      'The ball went over (or under, or outside) on the server before the touch that would have stopped or redirected it.',
      (f, d) => ball(f.held, 'cross', d),
    );
    shares('The untouched ball hit the net, the tape, an antenna or a post', '', (f, d) => ball(f.held, 'net', d));
    shares(
      'Another athlete touched the untouched ball',
      'Somebody else’s touch was resolved on the old flight (the contact system announced it): a rewind has to take that touch back too.',
      (f, d) => f.held.some((e) => e.who >= 0 && e.who !== f.who && e.what === 'touch' && e.dt < d),
    );
    shares(
      'Another athlete began something on the old flight',
      'An athlete other than the toucher began an action, a jump or a dive in those d that it did not begin in the same ticks of the game as it really went: a brain acting on a ball that was no longer the ball.',
      (f, d) => more(others(f, f.held, d), others(f, f.real, d)),
    );
    shares(
      'Another athlete’s reaction is late',
      'In the game as it really went, an athlete other than the toucher began an action, a jump or a dive within d of the touch that it did not begin with the touch held back: something done because of the touch, which a server that hears of the touch d late starts d late.',
      (f, d) => more(others(f, f.real, d), others(f, f.held, d)),
    );
    shares(
      'Any of: a point called, another touch, an action begun on the old flight',
      'What a rewind contradicts in the game itself (not only in the picture).',
      (f, d) =>
        ball(f.held, 'point', d) ||
        f.held.some((e) => e.who >= 0 && e.who !== f.who && e.what === 'touch' && e.dt < d) ||
        more(others(f, f.held, d), others(f, f.real, d)),
    );
    out.push('### How far the other athletes had gone on the old flight', '');
    out.push(
      'The furthest any athlete other than the toucher is, at the end of the d, from where it was in the game as it really went (m): median / 95th percentile. Touches after which the judge called the point in those d are left out (the drill then moves everybody).',
      '',
    );
    out.push(
      table(
        ['Kind', ...D.map((d) => `${f0(msOf(d))} ms`)],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(forks, k);
          return [k, ...D.map((d) => two(v.filter((f) => !ball(f.held, 'point', d)).map((f) => moved(f, d))))];
        }),
      ),
      '',
    );
    out.push('### The hold before a point is called', '');
    const floorAt = (f: Fork): number => {
      const e = f.held.find((x) => x.who === -1 && x.what === 'floor');
      return e ? e.dt : Infinity;
    };
    out.push(
      `A floor contact the server sees on tick F can be undone by a touch stamped before F that arrives up to the bound later. Of the touches above, those whose untouched ball came down within 150 ms, and how long after the touch (ms; 0 is the touch’s own step): the soonest, the median, the latest. A touch on the step the ball would have landed needs the call held for the whole bound. In these games ${floorsThatEnded} of ${rallies} rallies ended on a floor contact: with a hold, every one of those calls comes that much later for everybody.`,
      '',
    );
    out.push(
      table(
        [
          'Kind',
          'Touches whose untouched ball is down within 150 ms',
          'Soonest (ms)',
          'Median (ms)',
          'Latest (ms)',
          'Hold needed at a 150 ms bound (ms)',
        ],
        [...KINDS, 'all'].map((k): Cell[] => {
          const v = of(forks, k)
            .map(floorAt)
            .filter((t) => t < WINDOW)
            .map((t) => t * TICK_MS);
          if (!v.length) return [k, `0 of ${of(forks, k).length}`, '–', '–', '–', '–'];
          return [
            k,
            `${v.length} of ${of(forks, k).length}`,
            f0(Math.min(...v)),
            f0(pct(v, 50)),
            f0(Math.max(...v)),
            f0(150 - Math.min(...v)),
          ];
        }),
      ),
      '',
    );

    // ---------------------------------------------------------------- (3)
    out.push('## (3) What the AI has left against a person’s attack', '');
    out.push(
      `The ${attacks.length} spikes and tips of the same games, each taken to be a person’s, placed d into the past. By the time the server knows of the hit, the new ball is d along its flight. The share of attacks for which, by then: the block that met it had already been due (the next touch was a block, sooner than d); the ball was past the net’s plane (a block can then only be worked out after the fact, from where the hands were); the ball was on the floor with nobody having touched it; the defender’s dig had already been due; the defender had, in the game as it went, already put its arms out (so a server that hears of the hit d late starts them late, or not at all).`,
      '',
    );
    const att = (k: string): Attack[] => (k === 'all' ? attacks : attacks.filter((a) => a.kind === k));
    for (const k of ['spike', 'tip']) {
      const v = att(k);
      out.push(`### ${k} (${v.length})`, '');
      out.push(
        table(
          ['By the time the server knows', ...D.map((d) => `${f0(msOf(d))} ms`)],
          [
            ['the block was already due', ...D.map((d) => pc(share(v, (a) => a.block < d)))],
            ['the ball is past the net’s plane', ...D.map((d) => pc(share(v, (a) => a.net < d)))],
            ['the ball is on the floor, untouched', ...D.map((d) => pc(share(v, (a) => a.down < d)))],
            ['the defender’s dig was already due', ...D.map((d) => pc(share(v, (a) => a.dig < d)))],
            [
              'the defender’s arms were already out (of attacks that were dug)',
              ...D.map((d) =>
                pc(
                  share(
                    v.filter((a) => a.dig < Infinity),
                    (a) => a.digCommit < d,
                  ),
                ),
              ),
            ],
            [
              'a blocker or a digger had no chance to act: any of the first, third and fourth',
              ...D.map((d) => pc(share(v, (a) => a.block < d || a.down < d || a.dig < d))),
            ],
          ],
        ),
        '',
      );
    }
    const blocked = attacks.filter((a) => a.block < Infinity).map((a) => a.block * TICK_MS);
    const dug = attacks.filter((a) => a.kind === 'spike' && a.dig < Infinity && a.block === Infinity).map((a) => a.dig * TICK_MS);
    const killed = attacks.filter((a) => a.kind === 'spike' && a.down < Infinity).map((a) => a.down * TICK_MS);
    const five = (v: number[]): string => [5, 25, 50, 75, 95].map((p) => f0(pct(v, p))).join(' / ');
    out.push('### The time an AI defender has (ms after the hit): 5th / 25th / 50th / 75th / 95th percentile', '');
    out.push(
      table(
        ['From the hit to', 'n', 'ms'],
        [
          ['the block’s touch', blocked.length, five(blocked)],
          ['the dig of an unblocked spike', dug.length, five(dug)],
          ['the floor, for a spike nobody touched', killed.length, five(killed)],
          [
            'the net’s plane, every spike',
            att('spike').length,
            five(
              att('spike')
                .filter((a) => a.net < Infinity)
                .map((a) => a.net * TICK_MS),
            ),
          ],
        ],
      ),
      '',
    );
    writeOut('c-cost.md', out.join('\n'));
  });
});
