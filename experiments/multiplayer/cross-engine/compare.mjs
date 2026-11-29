// Compares every engine's answers with the reference engine's (Node 22), and writes what RESULTS.md
// quotes into results/. Usage: node compare.mjs <work dir>
//
//   results/summary.json        every number, per bundle, engine and scenario
//   results/tables.md           the same as tables
//   results/contacts-<bundle>.tsv   the ball's distance at every touch, for four pairs of engines (when they differ at all)
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = process.argv[2];
if (!work) {
  console.error('usage: node compare.mjs <work dir>');
  process.exit(1);
}
const outDir = path.join(work, 'out');
const REF = 'node22';
const HZ = 120;
const ORDER = ['node22', 'node18', 'node20', 'node24', 'node25', 'node26', 'deno', 'chromium', 'bun', 'spidermonkey'];
const engines = fs.readdirSync(outDir).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
const variants = ['native', 'portable'].filter((v) => fs.existsSync(path.join(outDir, REF, v)));

const read = (engine, variant, file) => JSON.parse(fs.readFileSync(path.join(outDir, engine, variant, file), 'utf8'));
const num = (hex) => Buffer.from(hex, 'hex').readDoubleBE(0);
/** the ball's position on a trace line */
const ballAt = (line) => [num(line.slice(32, 48)), num(line.slice(48, 64)), num(line.slice(64, 80))];
/** how far apart the ball is on two trace lines (m) */
function apart(a, b) {
  if (a.slice(32) === b.slice(32)) return 0;
  const p = ballAt(a);
  const q = ballAt(b);
  return Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
}
const mm = (m) => m * 1000;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
/** an event as the play sees it: when, what kind, who and how well. The exact bits are compared apart */
const said = (e) => `${e.tick} ${e.type} ${e.what}`;
const isTouch = (e) => e.type === 'contact' || e.type === 'ai';
const isPlay = (e) => isTouch(e) || e.type === 'outcome';

function compareScenario(ref, other) {
  const n = ref.ticks;
  let firstBall = null;
  let firstRest = null;
  for (let i = 0; i < n && (firstBall === null || firstRest === null); i++) {
    const a = ref.trace[i];
    const b = other.trace[i];
    if (firstBall === null && (a.slice(0, 16) !== b.slice(0, 16) || a.slice(32) !== b.slice(32))) firstBall = i + 1;
    if (firstRest === null && a.slice(16, 32) !== b.slice(16, 32)) firstRest = i + 1;
  }

  // the first event that is not the same event: from there on the two engines play different rallies
  let firstEvent = null;
  const events = Math.max(ref.events.length, other.events.length);
  for (let i = 0; i < events; i++) {
    const a = ref.events[i];
    const b = other.events[i];
    if (a && b && said(a) === said(b)) continue;
    firstEvent = {
      tick: Math.min(a?.tick ?? Infinity, b?.tick ?? Infinity),
      reference: a ? said(a) : 'nothing',
      other: b ? said(b) : 'nothing',
    };
    break;
  }
  // the play itself: the touches (who, what, how well) and the calls. The first one that is not the
  // same one on the same tick is where the two engines stop playing the same rally tick for tick
  let firstPlay = null;
  const refPlay = ref.events.filter(isPlay);
  const otherPlay = other.events.filter(isPlay);
  for (let i = 0; i < Math.max(refPlay.length, otherPlay.length); i++) {
    const a = refPlay[i];
    const b = otherPlay[i];
    if (a && b && said(a) === said(b)) continue;
    firstPlay = {
      tick: Math.min(a?.tick ?? Infinity, b?.tick ?? Infinity),
      reference: a ? said(a) : 'nothing',
      other: b ? said(b) : 'nothing',
    };
    break;
  }
  // and whether, ticks aside, it stayed the same rally: the same touches with the same grades and the same calls, in the same order
  const sameOrder = JSON.stringify(refPlay.map((e) => e.what)) === JSON.stringify(otherPlay.map((e) => e.what));
  const samePlayUntil = firstPlay ? firstPlay.tick - 1 : n;
  let exactOnly = 0;
  for (let i = 0; i < Math.min(ref.events.length, other.events.length); i++) {
    if (said(ref.events[i]) === said(other.events[i]) && ref.events[i].exact !== other.events[i].exact) exactOnly++;
  }

  let maxAll = 0;
  let maxAllTick = null;
  let maxSame = 0;
  let maxSameTick = null;
  // the rally is on from a touch to the call that ends it: a dead ball rolling about after the point is not the play
  const on = new Uint8Array(n + 2);
  let from = null;
  for (const e of refPlay) {
    if (isTouch(e) && from === null) from = e.tick;
    if (e.type === 'outcome' && from !== null) {
      on.fill(1, from, e.tick + 1);
      from = null;
    }
  }
  if (from !== null) on.fill(1, from, n + 1);
  let maxOn = 0;
  let maxOnTick = null;
  for (let i = 0; i < n; i++) {
    const d = apart(ref.trace[i], other.trace[i]);
    if (d > maxAll) [maxAll, maxAllTick] = [d, i + 1];
    if (i < samePlayUntil && d > maxSame) [maxSame, maxSameTick] = [d, i + 1];
    if (i < samePlayUntil && on[i + 1] && d > maxOn) [maxOn, maxOnTick] = [d, i + 1];
  }

  // the ball's distance from the reference's at every touch of the reference's play
  const touches = ref.events.filter(isTouch).map((e) => ({
    tick: e.tick,
    what: e.what,
    mm: mm(apart(ref.trace[e.tick - 1], other.trace[e.tick - 1])),
    sameTouch: other.events.some((o) => said(o) === said(e)),
  }));
  const before = touches.filter((t) => t.tick <= samePlayUntil);
  // within one rally (from a serve to the next serve): how far apart the ball is at its 1st, 2nd, 3rd... touch
  let k = 0;
  const byTouch = [];
  for (const t of before) {
    k = / serve /.test(t.what) ? 1 : k + 1;
    if (ref.name.startsWith('rally-')) byTouch.push({ k, mm: t.mm });
  }

  // the flight in which the ball first differs: from the touch (or the start) before it to the next event of the reference
  let firstFlight = null;
  if (firstBall !== null) {
    const marks = ref.events.filter((e) => isTouch(e) || e.type === 'hit' || e.type === 'outcome').map((e) => e.tick);
    const from = Math.max(0, ...marks.filter((t) => t < firstBall));
    const to = Math.min(n, ...marks.filter((t) => t > firstBall).map((t) => t - 1));
    firstFlight = { fromTick: from, toTick: to, seconds: (to - from) / HZ, mmAtEnd: mm(apart(ref.trace[to - 1], other.trace[to - 1])) };
  }

  const refOutcomes = ref.events.filter((e) => e.type === 'outcome').map((e) => e.what);
  const otherOutcomes = other.events.filter((e) => e.type === 'outcome').map((e) => e.what);
  const refBreaks = ref.events.filter((e) => e.type === 'break');
  const otherBreaks = other.events.filter((e) => e.type === 'break');

  const result = {
    scenario: ref.name,
    ticks: n,
    seconds: n / HZ,
    identical: JSON.stringify(ref) === JSON.stringify(other),
    firstBallDiffTick: firstBall,
    firstOtherStateDiffTick: firstRest,
    touches: touches.length,
    touchesSame: touches.filter((t) => t.sameTouch).length,
    firstEventDiff: firstEvent,
    firstTouchOrCallDiff: firstPlay,
    sameTouchesAndCallsInOrder: sameOrder,
    eventsWithOnlyBitsDifferent: exactOnly,
    maxBallMmUntilThen: mm(maxSame),
    maxBallMmUntilThenTick: maxSameTick,
    // the reference's last event before that tick: what the ball had just done
    maxBallMmUntilThenAfter: maxSameTick
      ? (ref.events.filter((e) => e.tick <= maxSameTick).pop() ?? null) && said(ref.events.filter((e) => e.tick <= maxSameTick).pop())
      : null,
    maxBallMmInARallyUntilThen: mm(maxOn),
    maxBallMmInARallyUntilThenTick: maxOnTick,
    maxBallMmAtATouchUntilThen: before.length ? Math.max(...before.map((t) => t.mm)) : 0,
    maxBallMmWholeRun: mm(maxAll),
    maxBallMmWholeRunTick: maxAllTick,
    firstDifferingFlight: firstFlight,
    outcomes: refOutcomes.length,
    outcomesSame: JSON.stringify(refOutcomes) === JSON.stringify(otherOutcomes),
    winnersReference: refOutcomes.map((o) => o.match(/winner:(-?1)/)[1]).join(','),
    winnersOther: otherOutcomes.map((o) => o.match(/winner:(-?1)/)[1]).join(','),
    floats: ref.floats.length,
    // a float of the reference's, found again in the other engine by its tick and its seed: are its draws and its ways the same?
    floatsSameSeed: ref.floats.filter((f) => other.floats.some((o) => o.tick === f.tick && o.seed === f.seed)).length,
    floatsDrawsDiffer: ref.floats.filter((f) => other.floats.some((o) => o.tick === f.tick && o.seed === f.seed && o.draws !== f.draws))
      .length,
    floatsWaysDiffer: ref.floats.filter((f) => other.floats.some((o) => o.tick === f.tick && o.seed === f.seed && o.ways !== f.ways))
      .length,
    breaks: refBreaks.length,
    breaksSame: JSON.stringify(refBreaks.map(said)) === JSON.stringify(otherBreaks.map(said)),
    touchList: touches,
    byTouch,
  };

  // a row of separate launches: each one's drift, up to its first bounce or net touch and over all of it
  if (ref.segment) {
    const seg = ref.segment;
    let differing = 0;
    let maxFlight = 0;
    let maxWhole = 0;
    let firstHitDiffers = 0;
    for (let s0 = 0; s0 < n; s0 += seg) {
      const firstHit = ref.events.find((e) => e.type === 'hit' && e.tick > s0 && e.tick <= s0 + seg)?.tick ?? s0 + seg;
      let any = false;
      for (let i = s0; i < s0 + seg; i++) {
        const d = apart(ref.trace[i], other.trace[i]);
        if (d > 0 || ref.trace[i].slice(0, 16) !== other.trace[i].slice(0, 16)) any = true;
        if (i + 1 < firstHit && d > maxFlight) maxFlight = d;
        if (d > maxWhole) maxWhole = d;
      }
      if (any) differing++;
      const otherHit = other.events.find((e) => e.type === 'hit' && e.tick > s0 && e.tick <= s0 + seg)?.tick ?? s0 + seg;
      if (otherHit !== firstHit) firstHitDiffers++;
    }
    result.launches = {
      n: n / seg,
      differing,
      firstHitOnAnotherTick: firstHitDiffers,
      maxMmInFlight: mm(maxFlight),
      maxMmWithBounces: mm(maxWhole),
    };
  }
  return result;
}

function compareMath(ref, other) {
  let differ = 0;
  // how far apart the last four bits are, taken as the nearest whole number of units in the last place
  const by = {};
  for (let i = 0; i < ref.n; i++) {
    const a = ref.low.charCodeAt(i);
    const b = other.low.charCodeAt(i);
    if (a === b) continue;
    differ++;
    let d = (parseInt(other.low[i], 16) - parseInt(ref.low[i], 16) + 16) % 16;
    if (d > 8) d -= 16;
    const key = Math.abs(d) === 1 ? '1' : Math.abs(d) === 2 ? '2' : '3+';
    by[key] = (by[key] ?? 0) + 1;
  }
  return { name: ref.name, range: ref.range, n: ref.n, same: ref.hash === other.hash, differ, fraction: differ / ref.n, ulps: by };
}

/** the pairs that are not against the reference: the browsers' engines against each other (the engine's own Math only) */
const BROWSER_PAIRS = [
  ['chromium', 'deno'],
  ['chromium', 'bun'],
  ['chromium', 'spidermonkey'],
  ['bun', 'spidermonkey'],
];

/** the pairs whose every touch is listed in results/contacts-<bundle>.tsv, when they differ at all */
const LISTED = [[REF, 'chromium'], ...BROWSER_PAIRS.filter(([, b]) => b !== 'deno')];

const summary = { reference: REF, hz: HZ, engines: {}, bundles: {} };
for (const engine of engines) summary.engines[engine] = read(engine, 'native', 'engine.json');
for (const variant of variants) {
  const has = (engine) => fs.existsSync(path.join(outDir, engine, variant, 'engine.json'));
  const files = fs.readdirSync(path.join(outDir, REF, variant));
  const scenarioFiles = files.filter((f) => f.startsWith('scenario-'));
  const mathFiles = files.filter((f) => f.startsWith('math-'));
  const cache = {};
  const load = (engine) =>
    (cache[engine] ??= {
      scenarios: scenarioFiles.map((f) => read(engine, variant, f)),
      math: mathFiles.map((f) => read(engine, variant, f)),
    });
  summary.bundles[variant] = { scenarios: load(REF).scenarios.map((r) => ({ name: r.name, about: r.about, ticks: r.ticks })), pairs: [] };
  const pairs = [...engines.filter((e) => e !== REF).map((e) => [REF, e]), ...(variant === 'native' ? BROWSER_PAIRS : [])].filter(
    ([a, b]) => has(a) && has(b),
  );
  const contactRows = ['reference\tengine\tscenario\ttick\ttouch\tball_apart_mm\tsame_touch_on_same_tick'];
  for (const [refName, engine] of pairs) {
    const ref = load(refName);
    const other = load(engine);
    const scenarios = ref.scenarios.map((r, i) => compareScenario(r, other.scenarios[i]));
    const identical = scenarios.every((s) => s.identical);
    for (const s of scenarios) {
      // listed for the pairs RESULTS.md reads from: old V8 against new, and the three browser engines against each other
      if (!identical && LISTED.some(([a, b]) => a === refName && b === engine)) {
        for (const t of s.touchList)
          contactRows.push([refName, engine, s.scenario, t.tick, t.what, t.mm.toPrecision(4), t.sameTouch].join('\t'));
      }
      delete s.touchList;
    }
    // every rally of every Mini Rally run together: the ball's distance by the number of the touch in its rally
    const all = scenarios.flatMap((s) => s.byTouch);
    for (const s of scenarios) delete s.byTouch;
    const rallyTouches = [];
    for (let k = 1; all.some((t) => t.k === k); k++) {
      const xs = all
        .filter((t) => t.k === k)
        .map((t) => t.mm)
        .sort((a, b) => a - b);
      rallyTouches.push({ touch: k, rallies: xs.length, medianMm: xs[Math.floor(xs.length / 2)], maxMm: xs[xs.length - 1] });
    }
    // how much one touch multiplies the distance: the ratio of each touch's to the one before it in the same rally, where both are above zero
    const ratios = [];
    for (let i = 1; i < all.length; i++) {
      if (all[i].k === all[i - 1].k + 1 && all[i].mm > 0 && all[i - 1].mm > 0) ratios.push(all[i].mm / all[i - 1].mm);
    }
    ratios.sort((a, b) => a - b);
    const touchGrowth = ratios.length
      ? {
          touches: ratios.length,
          median: ratios[Math.floor(ratios.length / 2)],
          ninetieth: ratios[Math.floor(ratios.length * 0.9)],
          geometricMean: Math.exp(sum(ratios.map(Math.log)) / ratios.length),
        }
      : null;
    const math = ref.math.map((m, i) => compareMath(m, other.math[i]));
    const totals = {
      ticks: sum(scenarios.map((s) => s.ticks)),
      touches: sum(scenarios.map((s) => s.touches)),
      points: sum(scenarios.map((s) => s.outcomes)),
      floats: sum(scenarios.map((s) => s.floats)),
    };
    // a pair that is the same bit for bit in every scenario is one line, not thirty-odd records of zeros
    summary.bundles[variant].pairs.push({
      reference: refName,
      engine,
      identical,
      totals,
      touchGrowth,
      rallyTouches,
      scenarios: identical ? [] : scenarios,
      math,
    });
  }
  const contactsFile = path.join(here, 'results', `contacts-${variant}.tsv`);
  if (contactRows.length > 1) fs.writeFileSync(contactsFile, contactRows.join('\n') + '\n');
  else fs.rmSync(contactsFile, { force: true });
}

// ---- the tables
const fmtMm = (x) => (x === 0 ? '0' : x < 0.001 ? x.toExponential(1) : x < 10 ? x.toPrecision(2) : Math.round(x).toString());
const at = (tick) => (tick === null || tick === undefined ? 'never' : `${tick} (${(tick / HZ).toFixed(2)} s)`);
const lines = [];
const table = (head, rows) => {
  lines.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`);
  for (const r of rows) lines.push(`| ${r.join(' | ')} |`);
  lines.push('');
};
/** the serves are many small runs: one row for each kind */
const GROUPS = [
  ['serve-float (6 serves)', (n) => n.startsWith('serve-float-')],
  ['serve-jumpFloat (6 serves)', (n) => n.startsWith('serve-jumpFloat-')],
  ['serve-jump (6 serves)', (n) => n.startsWith('serve-jump-')],
];
const groupOf = (name) => GROUPS.find(([, pick]) => pick(name))?.[0] ?? name;
lines.push('<!-- written by compare.mjs: do not edit by hand -->', '');
lines.push('## Engines', '');
table(
  ['folder', 'runtime', 'engine', 'platform'],
  Object.entries(summary.engines).map(([k, e]) => [k, e.runtime, e.engine, e.platform]),
);
for (const variant of variants) {
  const b = summary.bundles[variant];
  const label = variant === 'native' ? "the engine's own Math" : 'portable Math (stretch)';
  lines.push(`## Simulation, ${label}`, '');
  lines.push(
    'A tick is 1/120 s. "first ball difference" is the first tick at which any bit of the ball differs; "first other difference" the same for the athletes, the clock and the dice. An event is a touch (who, what, the grade), a call, a bounce or net touch, or a float breaking. Distances are the ball\'s, between the two engines, in millimetres, and are taken up to the first touch or call that is not the same one on the same tick (the whole run when there is none). A rally is on from its serve to the call that ends it; after the call the ball is dead and rolls about until the next serve.',
    '',
  );
  const titled = (e) => `${e} (${summary.engines[e].runtime}, ${summary.engines[e].engine})`;
  // one row for each pair of engines
  lines.push('### Overview', '');
  const max = (xs) => (xs.length ? Math.max(...xs) : 0);
  table(
    [
      'engine',
      'against',
      'scenarios bit for bit the same',
      'Mini Rally runs (of 12) with a touch or call on another tick',
      'Mini Rally runs that became another rally (other touches, other points)',
      'touches the same on the same tick',
      'max mm at a touch, until then',
      'max mm while a rally is on, until then',
      'identical starts: max mm over a 3 s flight, bounces included',
      'floats: draws differ / a break flips',
    ],
    b.pairs.map((r) => {
      if (r.identical) {
        return [
          r.engine,
          r.reference,
          'all',
          0,
          0,
          `${r.totals.touches} of ${r.totals.touches}`,
          '0',
          '0',
          '0',
          `0 / 0 of ${r.totals.floats}`,
        ];
      }
      const rallies = r.scenarios.filter((s) => s.scenario.startsWith('rally-'));
      const fixed = r.scenarios.find((s) => s.scenario === 'flights-from-identical-starts');
      return [
        r.engine,
        r.reference,
        `${r.scenarios.filter((s) => s.identical).length} of ${r.scenarios.length}`,
        rallies.filter((s) => s.firstTouchOrCallDiff).length,
        rallies.filter((s) => !s.sameTouchesAndCallsInOrder).length,
        `${sum(r.scenarios.map((s) => s.touchesSame))} of ${r.totals.touches}`,
        fmtMm(max(r.scenarios.map((s) => s.maxBallMmAtATouchUntilThen))),
        fmtMm(max(r.scenarios.map((s) => s.maxBallMmInARallyUntilThen))),
        fixed ? fmtMm(fixed.launches.maxMmWithBounces) : '',
        `${sum(r.scenarios.map((s) => s.floatsDrawsDiffer))} / ${sum(r.scenarios.map((s) => s.floatsWaysDiffer))} of ${sum(r.scenarios.map((s) => s.floatsSameSeed))}`,
      ];
    }),
  );
  for (const r of b.pairs) {
    lines.push(`### ${titled(r.engine)} against ${titled(r.reference)}`, '');
    if (r.identical) {
      lines.push(
        `Bit for bit the same in every scenario: ${r.totals.ticks} ticks, ${r.totals.touches} touches, ${r.totals.points} points, ${r.totals.floats} floats.`,
        '',
      );
      continue;
    }
    const rows = [];
    for (const name of [...new Set(r.scenarios.map((s) => groupOf(s.scenario)))]) {
      const ss = r.scenarios.filter((s) => groupOf(s.scenario) === name);
      const one = ss.length === 1 ? ss[0] : null;
      const identical = ss.filter((s) => s.identical).length;
      const count = (pick) => `${ss.filter(pick).length} of ${ss.length} runs`;
      const worst = ss.reduce((a, b) => (b.maxBallMmUntilThen > a.maxBallMmUntilThen ? b : a));
      rows.push([
        name,
        identical === ss.length ? 'yes' : one ? 'no' : `${identical} of ${ss.length}`,
        one ? at(one.firstBallDiffTick) : count((s) => s.firstBallDiffTick !== null),
        one ? at(one.firstOtherStateDiffTick) : count((s) => s.firstOtherStateDiffTick !== null),
        ss.every((s) => !s.firstTouchOrCallDiff)
          ? 'never'
          : ss
              .map((s) => s.firstTouchOrCallDiff)
              .filter(Boolean)
              .map((d) => `at ${at(d.tick)}: \`${d.reference}\` became \`${d.other}\``)
              .join('; '),
        `${sum(ss.map((s) => s.touchesSame))} of ${sum(ss.map((s) => s.touches))}`,
        ss.every((s) => s.sameTouchesAndCallsInOrder) ? 'yes' : 'NO',
        ss.every((s) => s.outcomesSame)
          ? `yes (${sum(ss.map((s) => s.outcomes))})`
          : `NO (${ss.map((s) => `${s.winnersReference} → ${s.winnersOther}`).join('; ')})`,
        fmtMm(Math.max(...ss.map((s) => s.maxBallMmAtATouchUntilThen))),
        sum(ss.map((s) => s.touches)) ? fmtMm(Math.max(...ss.map((s) => s.maxBallMmInARallyUntilThen))) : 'no rally',
        worst.maxBallMmUntilThen === 0
          ? '0'
          : `${fmtMm(worst.maxBallMmUntilThen)} at ${at(worst.maxBallMmUntilThenTick)}, after \`${worst.maxBallMmUntilThenAfter}\``,
        `${sum(ss.map((s) => s.floatsDrawsDiffer))} / ${sum(ss.map((s) => s.floatsWaysDiffer))} of ${sum(ss.map((s) => s.floatsSameSeed))}`,
      ]);
    }
    table(
      [
        'scenario',
        'bit for bit',
        'first ball difference',
        'first other difference',
        'first touch or call that is not the same one on the same tick',
        'touches on the same tick',
        'same touches, grades and calls in the same order to the end',
        'points the same',
        'max mm at a touch, until then',
        'max mm while a rally is on, until then',
        'max mm at any tick (a dead ball too), until then',
        'floats: draws differ / a break flips, of floats with the same seed',
      ],
      rows,
    );
    lines.push(
      "Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:",
      '',
    );
    table(
      ['touch of the rally', ...r.rallyTouches.map((t) => t.touch)],
      [
        ['rallies that got this far', ...r.rallyTouches.map((t) => t.rallies)],
        ['median mm', ...r.rallyTouches.map((t) => fmtMm(t.medianMm))],
        ['max mm', ...r.rallyTouches.map((t) => fmtMm(t.maxMm))],
      ],
    );
    if (r.touchGrowth) {
      const g = r.touchGrowth;
      lines.push(
        `From one touch of a rally to the next (${g.touches} pairs of touches where the ball was apart at both): the distance is multiplied by ${g.median.toPrecision(2)} at the median, by ${g.geometricMean.toPrecision(2)} on (geometric) average, and by ${Math.round(g.ninetieth)} or more at one touch in ten.`,
        '',
      );
    }
    const flights = r.scenarios.filter((s) => s.launches);
    if (flights.length) {
      table(
        [
          'separate launches',
          'launches',
          'differ at all',
          'first bounce on another tick',
          'max mm before the first bounce or net touch',
          'max mm in the whole 3 to 4 s, bounces included',
        ],
        flights.map((s) => [
          s.scenario,
          s.launches.n,
          s.launches.differing,
          s.launches.firstHitOnAnotherTick,
          fmtMm(s.launches.maxMmInFlight),
          fmtMm(s.launches.maxMmWithBounces),
        ]),
      );
    }
    const ff = r.scenarios.filter((s) => s.firstDifferingFlight && !s.launches);
    if (ff.length) {
      lines.push('The flight in which the ball first differed, per run (from the event before it to the tick before the next event):', '');
      table(
        ['scenario', 'first ball difference', 'flight', 'mm apart at its end'],
        ff.map((s) => [
          s.scenario,
          at(s.firstBallDiffTick),
          `ticks ${s.firstDifferingFlight.fromTick} to ${s.firstDifferingFlight.toTick} (${s.firstDifferingFlight.seconds.toFixed(2)} s)`,
          fmtMm(s.firstDifferingFlight.mmAtEnd),
        ]),
      );
    }
  }
  lines.push(`## Raw functions, ${label}: a million arguments each`, '');
  lines.push(
    'Each cell: `same` when every one of the million answers has the same 64 bits, otherwise the share of answers that differ (and how many of those differ by more than one unit in the last place, judged from the last four bits).',
    '',
  );
  for (const refName of [...new Set(b.pairs.map((r) => r.reference))]) {
    const cols = b.pairs.filter((r) => r.reference === refName);
    lines.push(`Against ${titled(refName)}:`, '');
    table(
      ['function', 'arguments', ...cols.map((r) => r.engine)],
      cols[0].math.map((m, i) => [
        `\`${m.name}\``,
        m.range,
        ...cols.map((r) => {
          const x = r.math[i];
          if (x.same) return 'same';
          const more = (x.ulps['2'] ?? 0) + (x.ulps['3+'] ?? 0);
          return `${(x.fraction * 100).toPrecision(3)} %${more ? ` (${more} by more than 1)` : ''}`;
        }),
      ]),
    );
  }
}
fs.writeFileSync(path.join(here, 'results', 'tables.md'), lines.join('\n'));
const summaryFile = path.join(here, 'results', 'summary.json');
fs.writeFileSync(
  summaryFile,
  await prettier.format(JSON.stringify(summary), { ...(await prettier.resolveConfig(summaryFile)), filepath: summaryFile }),
);
console.log(`wrote ${path.join(here, 'results')}`);
