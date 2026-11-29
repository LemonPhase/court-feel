import { describe, expect, it } from 'vitest';
import { Pace, slowTarget, type PaceFacts } from '../../../src/app/pace';
import { AudioEngine } from '../../../src/audio/audio';
import { ASSIST, COURT, FX, TIMING } from '../../../src/config';
import { Rng } from '../../../src/core/mathx';
import { copyBall, makeBall, stepBall, type BallEnv } from '../../../src/physics/ball';
import { notices, type Notice } from './lib/notice';
import { RALLY_SECONDS, RALLY_SEEDS, eachRecording } from './lib/rallySet';
import { DIP_REACH, DT, HZ, TICK_MS, type ContactRec, type FloorRec, type RallyRec, type Recording } from './lib/record';
import { csv, f0, f1, f2, mean, pc, pc1, pct, share, table, writeOut, type Cell } from './lib/report';

// Experiment E: what one shared clock would do if slow-mo and hit-stop were everyone's.
//
// The rallies of experiment B are played again through the real frame clock (`Pace`, `slowTarget`:
// src/app/pace.ts), fed what `Game.advance` feeds it, read for any athlete as if it were the
// player's (./lib/record.ts, `paceFacts`). The simulation only counts ticks, so the same ticks are
// played: only the real time each one takes changes. With k athletes played by people, the shared
// clock runs at the slowest speed any of them asks for, and stops when any of them earns a
// hit-stop. Writes out/e-shared-clock.md and out/e-shared-clock.csv.

const FRAME = 1 / 60;
const LOAD_TICKS = Math.round(TIMING.setLoad * HZ);
const env: BallEnv = { netTop: COURT.netHeightMen };

const NOBODY: PaceFacts = { wheelOpen: false, swing: null, set: null, lesson: { scale: 1, snap: false } };
/** facts that ask the real clock for exactly the speed `target` (one of the four the assists have) */
function factsFor(target: number): PaceFacts {
  if (target >= 1) return NOBODY;
  if (target === ASSIST.setSlowmoLoad) return { ...NOBODY, set: { until: 0, absorbing: true } };
  if (target === ASSIST.setSlowmoCatch) return { ...NOBODY, set: { until: ASSIST.setSlowmoWindow / 2, absorbing: false } };
  if (target === ASSIST.slowmoScale) return { ...NOBODY, swing: { until: ASSIST.slowmoWindow / 2, inReach: true } };
  throw new Error(`no assist asks for ${target}`);
}

interface Clock {
  label: string;
  /** Settings: Set slow-mo (on by default) */
  set: boolean;
  /** Settings: Slow-mo assist (off by default) */
  swing: boolean;
  /** hit-stop, with this share of a person's swings graded Perfect (null: no hit-stop) */
  perfect: number | null;
}

const CLOCKS: Clock[] = [
  { label: '(i) Set slow-mo only (today’s default)', set: true, swing: false, perfect: null },
  { label: '(ii) Set slow-mo and the spike slow-mo assist', set: true, swing: true, perfect: null },
  { label: '(iii) Hit-stop only, 20% of people’s swings Perfect', set: false, swing: false, perfect: 0.2 },
  { label: '(iii) Hit-stop only, 50% of people’s swings Perfect', set: false, swing: false, perfect: 0.5 },
  { label: 'All three together, 50% Perfect', set: true, swing: true, perfect: 0.5 },
];

interface Cast {
  label: string;
  /** who is played by a person: the athletes' places in the recording */
  pick(rec: Recording): number[];
}

const who = (rec: Recording, side: 1 | -1, role: string): number => rec.athletes.find((a) => a.side === side && a.role === role)!.index;
const CASTS: Cast[] = [
  { label: '1: the setter', pick: (r) => [who(r, 1, 'S')] },
  { label: '1: an outside hitter', pick: (r) => [who(r, 1, 'OH')] },
  { label: '1: the middle', pick: (r) => [who(r, 1, 'MB')] },
  { label: '1: the opposite', pick: (r) => [who(r, 1, 'OPP')] },
  { label: '1: the libero', pick: (r) => [who(r, 1, 'L')] },
  { label: '2: setter and outside, one side', pick: (r) => [who(r, 1, 'S'), who(r, 1, 'OH')] },
  { label: '4: setter and outside, both sides', pick: (r) => [who(r, 1, 'S'), who(r, 1, 'OH'), who(r, -1, 'S'), who(r, -1, 'OH')] },
  { label: '6: one whole side', pick: (r) => r.athletes.filter((a) => a.side === 1).map((a) => a.index) },
  { label: '12: everyone', pick: (r) => r.athletes.map((a) => a.index) },
];

/** was this person's swing a Perfect one? The same draw for every clock, so 20% is a part of 50% */
const perfectDraw = (seed: number, c: ContactRec): number => new Rng(seed * 7919 + c.index * 104729 + 17).next();
const stopFor = (speed: number): number => (FX.hitStopPerfect + FX.hitStopPower * AudioEngine.powerFromSpeed(speed)) * FX.intensity;

interface RallyTally {
  /** real seconds the rally took, and what it takes with no slow-down at all */
  real: number;
  base: number;
  slowed: number;
  stopped: number;
  episodes: number;
  stops: number;
  /** the longest stretch of real time at full speed (s) */
  clean: number;
}

/** play one rally through the real clock, with `people` played by people */
function replay(rec: Recording, rally: RallyRec, people: number[], clock: Clock, seed: number, floors: Map<number, FloorRec>): RallyTally {
  const tr = rec.tracks;
  const pace = new Pace();
  const isPerson = new Set(people);
  const at = new Map<number, ContactRec[]>();
  for (const c of rally.contacts) at.set(c.tick, [...(at.get(c.tick) ?? []), c]);
  const perfect = new Set<ContactRec>();
  const tally: RallyTally = { real: 0, base: 0, slowed: 0, stopped: 0, episodes: 0, stops: 0, clean: 0 };
  let n = rally.tossTick;
  let accum = 0;
  /** a person's set: the ball loads in their hands for `TIMING.setLoad` before the push (an AI's leaves at once) */
  let loadLeft = 0;
  let loader = -1;
  const loaded = new Set<ContactRec>();
  let cleanRun = 0;
  let wasSlow = false;
  let ticks = 0;
  while (n < rally.endTick) {
    // ---- what the slowest of the people asks of the clock this frame
    let target = 1;
    for (const p of people) {
      const k = n * tr.n + p;
      const facts: PaceFacts = {
        ...NOBODY,
        swing: clock.swing && !Number.isNaN(tr.swingUntil[k]) ? { until: tr.swingUntil[k], inReach: tr.swingD[k] < DIP_REACH } : null,
        set: !clock.set
          ? null
          : loadLeft > 0 && loader === p
            ? { until: 0, absorbing: true }
            : !Number.isNaN(tr.setUntil[k])
              ? { until: tr.setUntil[k], absorbing: false }
              : null,
      };
      target = Math.min(target, slowTarget(facts));
    }
    const stopBefore = pace.hitStop;
    const simDt = pace.simSeconds(FRAME, factsFor(target));
    const held = Math.min(Math.max(0, stopBefore), FRAME);
    tally.real += FRAME;
    tally.stopped += held;
    const slow = pace.slowmo < 0.99;
    if (slow) tally.slowed += FRAME - held;
    if (target < 1 && !wasSlow) tally.episodes++;
    wasSlow = target < 1;
    if (slow || held > 0) {
      tally.clean = Math.max(tally.clean, cleanRun);
      cleanRun = 0;
    } else cleanRun += FRAME;
    // ---- the ticks this frame is worth
    accum += simDt;
    while (accum >= DT && n < rally.endTick) {
      accum -= DT;
      ticks++;
      if (loadLeft > 0) {
        loadLeft--;
        continue;
      }
      const next = at.get(n + 1) ?? [];
      const catching = next.find((c) => c.kind === 'set' && !c.miss && isPerson.has(c.who.index) && !loaded.has(c));
      if (catching) {
        // the ball is in their hands on this tick; the push (the recorded set) follows the load
        loaded.add(catching);
        loadLeft = LOAD_TICKS;
        loader = catching.who.index;
        continue;
      }
      n++;
      if (clock.perfect === null) continue;
      for (const c of next) {
        if (c.miss || !isPerson.has(c.who.index)) continue;
        if ((c.kind === 'spike' || c.kind === 'serve') && perfectDraw(seed, c) < clock.perfect) {
          perfect.add(c);
          pace.hitStop = stopFor(c.speed);
          tally.stops++;
        } else if (c.kind === 'block' && c.quality >= 0.7) {
          pace.hitStop = FX.hitStopBlock;
          tally.stops++;
        }
      }
      // their Perfect spike slams the floor: a shorter hold
      const floor = floors.get(n);
      if (floor?.after && perfect.has(floor.after) && floor.after.kind === 'spike') {
        pace.hitStop = Math.max(pace.hitStop, FX.hitStopImpact * AudioEngine.powerFromSpeed(floor.after.speed) * FX.intensity);
        tally.stops++;
      }
    }
  }
  tally.clean = Math.max(tally.clean, cleanRun);
  // (the last frame ran past the call: the play it had left over is not the rally's)
  tally.real -= accum / Math.max(0.05, pace.slowmo);
  tally.base = ticks / HZ;
  return tally;
}

/** runs of ticks where `on(tick)` holds, as [first, last] */
function runs(from: number, to: number, on: (tick: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let t = from; t <= to; t++) {
    const yes = on(t);
    if (yes && start < 0) start = t;
    if (!yes && start >= 0) {
      out.push([start, t - 1]);
      start = -1;
    }
  }
  if (start >= 0) out.push([start, to]);
  return out;
}

describe('E: one clock for everyone', () => {
  it('replays the rallies through the real clock', () => {
    const tallies = new Map<string, RallyTally[]>();
    const key = (clock: Clock, cast: Cast): string => `${clock.label} | ${cast.label}`;
    const all: Notice[] = [];
    /** ticks of warning before each slow-mo episode starts, and how well its start could be told ahead */
    const setLead: number[] = [];
    const setGuess: Map<number, number[]> = new Map();
    const swingLeadAir: number[] = [];
    const swingLeadJump: number[] = [];
    let setEpisodes = 0;
    let setEpisodesReal = 0;
    /** how far the ball is down its new flight k ticks after a spike */
    const spikeTravel = new Map<number, number[]>();
    const stopLengths: number[] = [];
    const LATENCY_MS = [25, 50, 75, 100];
    const BUFFER_MS = 17;
    const need = (oneWay: number): number => Math.round((2 * oneWay + BUFFER_MS) / TICK_MS);
    let rallies = 0;

    eachRecording({ paceFacts: true }, (rec, seed) => {
      const tr = rec.tracks;
      const floors = new Map<number, FloorRec>();
      for (const f of rec.floors) if (!floors.has(f.tick)) floors.set(f.tick, f);
      const done = rec.rallies.filter((r) => r.endTick > 0 && r.tossTick > 0);
      rallies += done.length;
      for (const clock of CLOCKS)
        for (const cast of CASTS) {
          const people = cast.pick(rec);
          const list = tallies.get(key(clock, cast)) ?? [];
          for (const rally of done) list.push(replay(rec, rally, people, clock, seed, floors));
          tallies.set(key(clock, cast), list);
        }
      const ns = notices(rec);
      all.push(...ns);

      // ---- the warning before a slow-mo episode, for any athlete, as if it were a person's
      for (const rally of done)
        for (const a of rec.athletes) {
          const k = (t: number): number => t * tr.n + a.index;
          const setOn = (t: number): boolean =>
            !Number.isNaN(tr.setUntil[k(t)]) && tr.setUntil[k(t)] < ASSIST.setSlowmoWindow && tr.setUntil[k(t)] > -TIMING.setCatchLate;
          for (const [first, last] of runs(rally.tossTick, rally.endTick, setOn)) {
            setEpisodes++;
            // (an episode that is this athlete's set: they touch the ball within a few ticks of its end)
            const sets = rally.contacts.some((c) => c.who === a && c.tick >= first && c.tick <= last + 12);
            if (!sets) continue;
            setEpisodesReal++;
            let lead = 0;
            while (first - lead - 1 > rally.tossTick && !Number.isNaN(tr.setUntil[k(first - lead - 1)])) lead++;
            setLead.push(lead);
            // told `m` ticks ahead from what was known then: how many ticks off is the start
            for (const oneWay of LATENCY_MS) {
              const m = need(oneWay);
              if (lead < m) continue;
              const guess = first - m + Math.round((tr.setUntil[k(first - m)] - ASSIST.setSlowmoWindow) * HZ) + 1;
              setGuess.set(oneWay, [...(setGuess.get(oneWay) ?? []), guess - first]);
            }
          }
          const swingOn = (t: number): boolean =>
            !Number.isNaN(tr.swingUntil[k(t)]) &&
            tr.swingUntil[k(t)] > 0 &&
            tr.swingUntil[k(t)] < ASSIST.slowmoWindow &&
            tr.swingD[k(t)] < DIP_REACH;
          for (const [first] of runs(rally.tossTick, rally.endTick, swingOn)) {
            let lead = 0;
            while (first - lead - 1 > rally.tossTick && !Number.isNaN(tr.swingUntil[k(first - lead - 1)])) lead++;
            swingLeadAir.push(lead);
            const press = a.jumpPress.filter((t) => t <= first).pop();
            swingLeadJump.push(press === undefined ? lead : Math.max(lead, first - press));
          }
        }

      // ---- a spike seen late: how far down its new flight the ball is
      for (const x of ns) {
        if (x.c.kind !== 'spike') continue;
        stopLengths.push(stopFor(x.c.speed) * 1000);
        const b = copyBall(x.hit.post, makeBall());
        const from = { ...b.p };
        let t = 0;
        for (const oneWay of LATENCY_MS) {
          for (; t < need(oneWay); t++) stepBall(b, DT, env);
          spikeTravel.set(oneWay, [...(spikeTravel.get(oneWay) ?? []), Math.hypot(b.p.x - from.x, b.p.y - from.y, b.p.z - from.z)]);
        }
      }
    });
    expect(rallies).toBeGreaterThan(50);

    const out: string[] = ['# E. One clock for everyone: shared slow-mo and hit-stop', ''];
    out.push(
      `The ${rallies} rallies of experiment B (${RALLY_SEEDS.length} seeds, ${RALLY_SECONDS} s each), each played again through the real frame clock at 60 frames a second, from the toss to the call. "Slowed": the share of real time the clock is under full speed (below 0.99) or stopped. "Longer": how much more real time a rally takes than the same ticks at full speed. "A slow-down every": real seconds of rally for each slow-mo episode or hit-stop.`,
      '',
    );
    const data: (string | number)[][] = [];
    for (const clock of CLOCKS) {
      out.push(`## ${clock.label}`, '');
      out.push(
        table(
          [
            'People',
            'Slowed',
            'of it stopped',
            'Longer, mean',
            'Longer, p95',
            'Extra real time a rally (s)',
            'Slow-mo episodes a rally',
            'Hit-stops a rally',
            'A slow-down every (s)',
            'Longest stretch at full speed, median (s)',
            'Rallies with none',
          ],
          CASTS.map((cast): Cell[] => {
            const v = tallies.get(key(clock, cast))!;
            const real = v.reduce((s, x) => s + x.real, 0);
            const base = v.reduce((s, x) => s + x.base, 0);
            const events = v.reduce((s, x) => s + x.episodes + x.stops, 0);
            const longer = v.map((x) => x.real / x.base - 1);
            data.push([
              clock.label,
              cast.label,
              (v.reduce((s, x) => s + x.slowed + x.stopped, 0) / real).toFixed(4),
              (real / base - 1).toFixed(4),
              f2(mean(v.map((x) => x.episodes))),
              f2(mean(v.map((x) => x.stops))),
            ]);
            return [
              cast.label,
              pc1(v.reduce((s, x) => s + x.slowed + x.stopped, 0) / real),
              pc1(v.reduce((s, x) => s + x.stopped, 0) / real),
              pc1(real / base - 1),
              pc1(pct(longer, 95)),
              f2((real - base) / v.length),
              f2(mean(v.map((x) => x.episodes))),
              f2(mean(v.map((x) => x.stops))),
              events ? f1(real / events) : '–',
              f1(
                pct(
                  v.map((x) => x.clean),
                  50,
                ),
              ),
              pc(share(v, (x) => x.episodes + x.stops === 0)),
            ];
          }),
        ),
        '',
      );
    }

    // ---- how much warning the host has of each effect
    const spikes = all.filter((x) => x.c.kind === 'spike');
    const stuffs = all.filter((x) => x.c.kind === 'block' && x.c.quality >= 0.7);
    const ms = (ticks: number[]): number[] => ticks.map((t) => t * TICK_MS);
    const lines: [string, number[]][] = [
      ['Set slow-mo starts (0.35 s before the catch): since the set was seen coming', ms(setLead)],
      ['Spike slow-mo starts (0.35 s before the ball’s best moment): since the athlete left the floor', ms(swingLeadAir)],
      ['Spike slow-mo starts: since the jump button went down', ms(swingLeadJump)],
      ['Hit-stop on a Perfect spike: since its release (the grade is fixed there)', ms(spikes.map((x) => x.sinceCommit))],
      ['Hit-stop on a stuff block: since the attack’s contact', ms(stuffs.map((x) => x.coming))],
      ['Hit-stop on a stuff block: since the attack’s release, when its outcome was known then', ms(stuffs.map((x) => x.chainComing))],
    ];
    out.push('## How much warning the host has before each effect starts', '');
    out.push(
      `For every machine to start an effect on the same tick, the host has to know of it one round trip and one buffer ahead: a guest's clock runs one way plus the buffer ahead of the host's, and the news takes one way to reach it. The buffer is taken as ${BUFFER_MS} ms (two ticks; experiment D). ${setEpisodesReal} set slow-mo episodes that ended in that athlete's set (of ${setEpisodes} the trigger would fire for), ${swingLeadAir.length} spike slow-mo episodes, ${spikes.length} spikes, ${stuffs.length} stuff blocks, any athlete, as if a person played it.`,
      '',
    );
    out.push(
      table(
        [
          'Effect: warning counted from',
          'n',
          'Warning, 5 / 25 / 50 / 75 / 95 (ms)',
          ...LATENCY_MS.map((l) => `Same tick everywhere at ${l} ms one way (needs ${2 * l + BUFFER_MS} ms)`),
        ],
        lines.map(([label, v]): Cell[] => [
          label,
          v.length,
          [5, 25, 50, 75, 95].map((p) => f0(pct(v, p))).join(' / '),
          ...LATENCY_MS.map((l) => pc(share(v, (x) => x >= need(l) * TICK_MS - 1e-6))),
        ]),
      ),
      '',
    );
    out.push('### Set slow-mo: how well its start can be told ahead', '');
    out.push(
      'The start is "the catch is 0.35 s away", and the catch moves while the setter does. Told one round trip and a buffer ahead from the catch as then predicted, how many ticks off the real start is the start that was told (episodes with that much warning only).',
      '',
    );
    out.push(
      table(
        ['One way (ms)', 'n', 'Right to the tick', 'Within 2 ticks', 'Off by, 5 / 50 / 95 (ticks)'],
        LATENCY_MS.map((l): Cell[] => {
          const v = setGuess.get(l) ?? [];
          return [
            l,
            v.length,
            pc(share(v, (x) => x === 0)),
            pc(share(v, (x) => Math.abs(x) <= 2)),
            [5, 50, 95].map((p) => f0(pct(v, p))).join(' / '),
          ];
        }),
      ),
      '',
    );

    // ---- a guest that simply follows the host's tick count
    out.push('## A guest whose clock follows the host’s tick count', '');
    out.push(
      `Its clock is the last host tick it heard, plus the time since, plus its lead (one way plus the ${BUFFER_MS} ms buffer): right while the host runs at full speed. When the host stops for a hit-stop at tick T (${f0(Math.min(...stopLengths))} to ${f0(Math.max(...stopLengths))} ms for these spikes, median ${f0(pct(stopLengths, 50))} ms), the guest hears of it one way later and has already run on. "Past the contact": how far past tick T its picture is when it stops. "Past its place": how far that is beyond where it should be (its lead ahead of the host). The ball: how far down its new flight a spiked ball is in that picture (the ${spikes.length} spikes of the rallies).`,
      '',
    );
    out.push(
      table(
        [
          'One way (ms)',
          'Past the contact (ms)',
          'Past the contact (ticks)',
          'Past its place (ticks)',
          'Ball from the hand, median (m)',
          'Ball from the hand, p95 (m)',
        ],
        LATENCY_MS.map((l): Cell[] => {
          const v = spikeTravel.get(l) ?? [];
          return [l, 2 * l + BUFFER_MS, need(l), Math.round(l / TICK_MS), f2(pct(v, 50)), f2(pct(v, 95))];
        }),
      ),
      '',
    );

    // the host's clock through a person's set (0.35 s at half speed to the catch, the load at a quarter), and a guest following it one way late
    const dip = LATENCY_MS.map((l): Cell[] => {
      const host: number[] = [0];
      const pace = new Pace();
      let sim = 0;
      const catchAt = 1.0;
      let atCatch = -1;
      for (let f = 0; f < 60 * 4; f++) {
        const until = catchAt - sim;
        const facts: PaceFacts =
          until > 0
            ? { ...NOBODY, set: { until, absorbing: false } }
            : until > -TIMING.setLoad
              ? { ...NOBODY, set: { until, absorbing: true } }
              : NOBODY;
        sim += pace.simSeconds(FRAME, facts);
        if (atCatch < 0 && sim >= catchAt) atCatch = host.length;
        host.push(sim * HZ);
      }
      const lag = Math.round(l / 1000 / FRAME);
      // the guest's error: the ticks the host did not make in the last one-way time
      const err = host.map((h, i) => (i >= lag ? host[i - lag] + lag * FRAME * HZ - h : 0));
      const worst = Math.max(...err);
      return [l, f1(worst), f0(worst * TICK_MS), f1(err[atCatch]), f2(err[atCatch] * DT * 6.1), f2(worst * DT * TIMING.setAbsorbSpeed)];
    });
    out.push(
      'The same guest through a person’s set with the set slow-mo on (the host at half speed for the 0.35 s before the catch, a quarter while the ball loads): its clock runs ahead of its place while the host slows, and falls back when the host speeds up. It never falls behind, so its commands are never late for this reason. The ball falls onto a setter’s hands at 6.1 m/s (median of the rallies’ sets) and moves at 0.6 m/s in them.',
      '',
    );
    out.push(
      table(
        [
          'One way (ms)',
          'Furthest ahead of its place (ticks)',
          '(ms of play)',
          'Ahead at the catch (ticks)',
          'Ball lower than it should be at the catch (m)',
          'Ball off in the hands, at worst (m)',
        ],
        dip,
      ),
      '',
    );

    // ---- the clock as it is written eases in real frames: the same set, on machines that draw at different rates
    const through = (fps: number): number => {
      const pace = new Pace();
      let sim = 0;
      const catchAt = 1.0;
      for (let f = 0; f < fps * 4; f++) {
        const until = catchAt - sim;
        const facts: PaceFacts =
          until > 0
            ? { ...NOBODY, set: { until, absorbing: false } }
            : until > -TIMING.setLoad
              ? { ...NOBODY, set: { until, absorbing: true } }
              : NOBODY;
        sim += pace.simSeconds(1 / fps, facts);
      }
      return sim;
    };
    const at60 = through(60);
    out.push('## The clock eases in real frames: the same set on machines that draw at different rates', '');
    out.push(
      '`Pace` eases its speed once a frame, by the frame’s real length, and reads the assists’ facts once a frame. Two machines that are handed the same facts but draw at different rates therefore give the same four real seconds a different number of ticks. One person’s set (0.35 s at half speed, the load at a quarter), 4 s of real time:',
      '',
    );
    out.push(
      table(
        ['Frames a second', 'Play in 4 s of real time (s)', 'Against 60 a second (ms of play)', '(ticks)'],
        [30, 50, 60, 75, 120, 144, 240].map((fps): Cell[] => {
          const sim = through(fps);
          return [fps, sim.toFixed(4), f1((sim - at60) * 1000), f1((sim - at60) * HZ)];
        }),
      ),
      '',
    );

    writeOut('e-shared-clock.md', out.join('\n'));
    writeOut('e-shared-clock.csv', csv(['clock', 'people', 'slowed', 'longer', 'episodesARally', 'stopsARally'], data));
  });
});
