// What the records of a case are turned into: delivery delay and its stalls, the lead a command
// needed, and how stale the newest snapshot is. Pure functions over arrays, no files.
import { TICK_MS } from './traffic.mjs';

/** the value at the p-th percentile of an array sorted upwards */
export const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] : NaN);
export const sortUp = (values) => Float64Array.from(values).sort();
export const mean = (values) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);

/**
 * The tick a sender's clock reads at `sent`. A timer may fire up to half a millisecond before the
 * tick it was aimed at, and the message it sends carries that tick.
 */
export const tickAt = (sent, t0) => Math.max(0, Math.floor((sent - t0 + 0.5) / TICK_MS));

/** a stream's rows in the order they were sent, those sent inside the window */
export const stream = (rows, conn, kind, from, to) =>
  rows.filter((r) => r.conn === conn && r.kind === kind && r.sent >= from && r.sent < to).sort((a, b) => a.seq - b.seq);

/** a datagram is the machine's own witness: it arrived this much later than the path alone made it (ms) */
export const machineLate = (m) => m.received - m.sent - (m.due - m.entered);
/** from this much lateness on, the stretch of time around a datagram is left out of every figure */
export const NOISE_MS = 2;

/**
 * The stretches of sending time in which the machine itself was late, read off the datagrams that
 * went the same way at the same moments. A datagram due to be sent at d (`t0 + seq * periodMs`),
 * sent at s and delivered n ms later than the forwarder's delay marks d - period .. s + n: anything
 * made or sent in that stretch met the same stalled process, the sender's or the receiver's. The
 * datagram before it was still on time. Returns `clean(t)`, `cleanSpan(a, b)` and `length(from, to)`.
 */
export function machineMask(datagrams, t0, periodMs) {
  const raw = [];
  for (const m of datagrams) {
    const due = t0 + m.seq * periodMs;
    const late = machineLate(m);
    if (late + Math.max(0, m.sent - due) > NOISE_MS) raw.push([due - periodMs - 1, m.sent + Math.max(0, late) + 1]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  const bad = [];
  for (const [lo, hi] of raw) {
    if (bad.length && lo <= bad.at(-1)[1]) bad.at(-1)[1] = Math.max(bad.at(-1)[1], hi);
    else bad.push([lo, hi]);
  }
  /** the index of the last stretch that starts at or before t, or -1 */
  const before = (t) => {
    let lo = -1;
    let hi = bad.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bad[mid][0] <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const clean = (t) => {
    const i = before(t);
    return i < 0 || bad[i][1] < t;
  };
  /** true when no stretch touches a..b */
  const cleanSpan = (a, b) => {
    const i = before(b);
    return i < 0 || bad[i][1] < a;
  };
  /** the length of the stretches inside from..to (ms) */
  const length = (from, to) => bad.reduce((sum, [lo, hi]) => sum + Math.max(0, Math.min(hi, to) - Math.max(lo, from)), 0);
  return { clean, cleanSpan, length };
}

export const STALL_MS = [25, 50, 100, 150, 250];

/**
 * A stall longer than X: a run of messages in a row that each arrived more than X ms later than
 * the path alone would have brought them. Its length is the worst of them (the message everything
 * behind it waited for). The burst is how many messages were handed over within 2 ms of the run's
 * first: the one that was waited for and everything that had queued behind it.
 */
export function stalls(messages, baseMs) {
  const counts = STALL_MS.map(() => 0);
  const lengths = [];
  const bursts = [];
  const over = messages.map((m) => m.received - m.sent - baseMs);
  STALL_MS.forEach((limit, i) => {
    for (let k = 0; k < messages.length; k++) {
      if (over[k] <= limit) continue;
      const first = k;
      let worst = over[k];
      while (k + 1 < messages.length && over[k + 1] > limit) worst = Math.max(worst, over[++k]);
      counts[i]++;
      if (i > 0) continue;
      lengths.push(worst);
      let burst = 1;
      while (first + burst < messages.length && messages[first + burst].received - messages[first].received <= 2) burst++;
      bursts.push(burst);
    }
  });
  return { counts, lengths, bursts };
}

/**
 * The lead each command needed over a reliable, ordered stream: the message that carries tick G
 * arrived this long after G came up on the sender's clock (`t0 + G * TICK_MS`). A message carries
 * every tick since the message before it.
 */
export function needsInOrder(messages, t0, need = new Map()) {
  let before = null;
  for (const m of messages) {
    const first = before === null ? m.tick - 1 : before + 1;
    for (let g = first; g <= m.tick; g++) need.set(g, Math.min(need.get(g) ?? Infinity, m.received - (t0 + g * TICK_MS)));
    before = m.tick;
  }
  return need;
}

/**
 * The same over datagrams, each carrying its newest tick and the `history` before it
 * (Infinity: every tick the other side has not acknowledged, so any later datagram brings it).
 */
export function needsDatagram(messages, t0, history) {
  const need = new Map();
  const byArrival = [...messages].sort((a, b) => a.received - b.received);
  let have = byArrival.length ? Math.min(...byArrival.map((m) => m.tick)) - 2 : 0;
  for (const m of byArrival) {
    const first = history === Infinity ? have + 1 : m.tick - history;
    for (let g = first; g <= m.tick; g++) need.set(g, Math.min(need.get(g) ?? Infinity, m.received - (t0 + g * TICK_MS)));
    have = Math.max(have, m.tick);
  }
  return need;
}

export const BUFFERS_MS = [2, 4, 6].map((ticks) => ticks * TICK_MS);
/** how far back the server may place a late command (the lag-compensation bound of the design) */
export const RESCUE_MS = 150;

/**
 * What a table of needed leads means for the game. `over` is each command's need beyond the path's
 * one-way delay, that is the buffer it needed; a command no message brought counts as never.
 */
export function commandFigures(need, ticks, baseMs) {
  const over = sortUp(ticks.map((g) => (need.get(g) ?? Infinity) - baseMs));
  const n = over.length;
  const share = (test) => over.reduce((c, v) => c + (test(v) ? 1 : 0), 0) / n;
  return {
    n,
    // the smallest buffer that keeps late commands under 1 in 100 and under 1 in 1000
    buffer100: pct(over, 99),
    buffer1000: pct(over, 99.9),
    never: share((v) => v === Infinity),
    buffers: BUFFERS_MS.map((b) => {
      const late = over.filter((v) => v > b).map((v) => v - b);
      return {
        late: late.length / n,
        median: pct(late, 50),
        p95: pct(late, 95),
        max: late.length ? late[late.length - 1] : NaN,
        // of the late ones, those the server could still place: late by no more than the bound
        rescued: late.length ? late.filter((v) => v <= RESCUE_MS).length / late.length : NaN,
        beyond: late.filter((v) => v > RESCUE_MS).length / n,
      };
    }),
  };
}

/**
 * How stale the newest snapshot a client holds is, sampled every millisecond: the time since that
 * snapshot was sent, beyond the path's one-way delay. Older snapshots that arrive after a newer one
 * are dropped. `gaps` are the stretches with no newer snapshot at all. Moments at which the machine
 * itself was late (`mask`, in sending time: a moment of arrival is `shiftMs` later) are left out.
 */
export function staleness(messages, baseMs, from, to, mask, shiftMs) {
  const byArrival = [...messages].sort((a, b) => a.received - b.received);
  const updates = [];
  let newest = -Infinity;
  for (const m of byArrival) {
    if (m.sent <= newest) continue;
    newest = m.sent;
    updates.push(m);
  }
  const samples = [];
  let i = -1;
  for (let t = from; t < to; t += 1) {
    while (i + 1 < updates.length && updates[i + 1].received <= t) i++;
    if (i >= 0 && mask.clean(t - shiftMs)) samples.push(t - updates[i].sent - baseMs);
  }
  const gaps = [];
  for (let k = 1; k < updates.length; k++)
    if (mask.cleanSpan(updates[k - 1].received - shiftMs, updates[k].received - shiftMs))
      gaps.push(updates[k].received - updates[k - 1].received);
  return { samples: sortUp(samples), gaps, minutes: samples.length / 60000 };
}
