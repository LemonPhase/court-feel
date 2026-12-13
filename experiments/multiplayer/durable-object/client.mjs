// A Node client for the room probe: it opens a WebSocket into a room, sends input packets, and
// times every snapshot against its own clock. All timing is taken here, on the client: inside
// Cloudflare's runtime the clock stands still while code runs, so the room cannot time itself.
//
//   node client.mjs <room.node.mjs> <ws url> [--seconds 60] [--inputs 60] [--quiet-from 0]
//                   [--pid <server process>] [--label text] [--out file.json] [--sample-ms 0]
//
//   --inputs N       input packets a second (0: none). Each carries the newest intent and two before it
//   --quiet-from S   stop sending anything after S seconds (inputs and pings): what a room does when no message arrives
//   --pid P          read that process's CPU time and memory from /proc at the start and the end
//   --sample-ms M    also print the tick the room had reached every M ms (to watch a loop stall or stop)
//
// Uses Node's own WebSocket client (Node 22), so it needs no package.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

const [bundlePath, url, ...rest] = process.argv.slice(2);
if (!bundlePath || !url) {
  console.error('usage: node client.mjs <room.node.mjs> <ws url> [--seconds 60] [--inputs 60] ...');
  process.exit(1);
}
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? fallback : rest[i + 1];
};
const seconds = Number(flag('seconds', 60));
const inputHz = Number(flag('inputs', 60));
const quietFrom = Number(flag('quiet-from', 0));
const pid = flag('pid', null);
const label = flag('label', url);
const out = flag('out', null);
const sampleMs = Number(flag('sample-ms', 0));

const { encodeInput, idleIntent, PACKET_CONTACT, PACKET_SNAPSHOT, HZ } = await import(bundlePath);

/**
 * CPU time a process has used so far (ms) and its resident memory (MiB), from /proc. The CPU time
 * is the scheduler's own count for every thread (`schedstat`, in nanoseconds), not `utime` and
 * `stime`: those are sampled on the kernel's timer, and a process that wakes on a timer of its own
 * is sampled in step with it and counted wrongly.
 */
function processNow(p) {
  try {
    let ns = 0;
    for (const task of fs.readdirSync(`/proc/${p}/task`))
      ns += Number(fs.readFileSync(`/proc/${p}/task/${task}/schedstat`, 'utf8').split(' ')[0]);
    const status = fs.readFileSync(`/proc/${p}/status`, 'utf8');
    const rss = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
    return { cpuMs: ns / 1e6, rssMiB: rss };
  } catch {
    return null;
  }
}

/** how busy the machine is: the one-minute load average. Other work on a shared machine shows up in every timing here */
const load = () => {
  try {
    return Number(fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]);
  } catch {
    return null;
  }
};

const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);
const round = (x, digits = 2) => Number(x.toFixed(digits));
function spread(values) {
  const s = [...values].sort((a, b) => a - b);
  const mean = s.reduce((sum, v) => sum + v, 0) / (s.length || 1);
  return {
    n: s.length,
    mean: round(mean),
    p01: round(quantile(s, 0.01)),
    p50: round(quantile(s, 0.5)),
    p95: round(quantile(s, 0.95)),
    p99: round(quantile(s, 0.99)),
    max: round(s[s.length - 1] ?? NaN),
  };
}

const ws = new WebSocket(url);
ws.binaryType = 'arraybuffer';

/** every snapshot: when it arrived on this clock (ms) and the tick it says it is */
const arrivals = [];
const sizes = [];
let contacts = 0;
const pings = [];
let stats = null;
let lastTick = 0;
let inputTick = 0;
let closed = null;
const before = pid ? processNow(pid) : null;
const loadBefore = load();
let t0 = 0;

ws.addEventListener('message', (ev) => {
  const now = performance.now();
  if (typeof ev.data === 'string') {
    if (ev.data[0] === 'p') pings.push(now - Number(ev.data.slice(1).split(',')[0]));
    else stats = JSON.parse(ev.data);
    return;
  }
  const bytes = new Uint8Array(ev.data);
  if (bytes[0] === PACKET_SNAPSHOT) {
    lastTick = new DataView(ev.data).getUint32(1, true);
    arrivals.push([now, lastTick]);
    sizes.push(bytes.length);
  } else if (bytes[0] === PACKET_CONTACT) contacts++;
});
ws.addEventListener('close', (ev) => {
  closed = { code: ev.code, reason: ev.reason, at: round((performance.now() - t0) / 1000) };
});

await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve);
  ws.addEventListener('error', () => reject(new Error(`could not open ${url}`)));
});
t0 = performance.now();
const quiet = () => quietFrom > 0 && performance.now() - t0 > quietFrom * 1000;

const timers = [];
if (inputHz > 0) {
  const intent = idleIntent();
  timers.push(
    setInterval(() => {
      if (quiet() || ws.readyState !== WebSocket.OPEN) return;
      inputTick += Math.round(HZ / inputHz);
      intent.yaw = (inputTick % 628) / 100;
      ws.send(encodeInput({ seat: 0, tick: inputTick, ackTick: lastTick, intents: [intent, intent, intent] }));
    }, 1000 / inputHz),
  );
}
timers.push(
  setInterval(() => {
    if (!quiet() && ws.readyState === WebSocket.OPEN) ws.send(`p${performance.now()}`);
  }, 1000),
);
if (sampleMs > 0) {
  let seen = 0;
  timers.push(
    setInterval(() => {
      const got = arrivals.length - seen;
      seen = arrivals.length;
      console.log(`  ${round((performance.now() - t0) / 1000, 1)} s: tick ${lastTick}, ${got} snapshots since the last line`);
    }, sampleMs),
  );
}

await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
for (const t of timers) clearInterval(t);
const after = pid ? processNow(pid) : null;
const elapsed = (performance.now() - t0) / 1000;
if (ws.readyState === WebSocket.OPEN) {
  ws.send('stats');
  await new Promise((resolve) => setTimeout(resolve, 300));
}
ws.close();

// ---- what the arrivals say

// Lateness: how long after its own time each snapshot came. Tick k's own time is k / 120 s on the
// room's schedule, laid on this clock so that the earliest arrival is 0 ms late: what is left is
// how much later than the best case every other one was (the room's lateness plus the socket's).
const first = arrivals[0];
const late = arrivals.map(([t, tick]) => t - first[0] - ((tick - first[1]) * 1000) / HZ);
const earliest = Math.min(...late);
const lateness = late.map((v) => v - earliest);
const gaps = arrivals.slice(1).map(([t], i) => t - arrivals[i][0]);
const tickGaps = arrivals.slice(1).map(([, tick], i) => tick - arrivals[i][1]);
const last = arrivals[arrivals.length - 1];

const result = {
  label,
  url,
  seconds: round(elapsed),
  inputHz,
  quietFrom,
  snapshots: arrivals.length,
  /** ticks the room played for each second of this client's clock, first snapshot to last: 120 means it kept real time */
  ticksPerClientSecond: round(((last[1] - first[1]) / (last[0] - first[0])) * 1000, 3),
  latenessMs: spread(lateness),
  gapBetweenSnapshotsMs: spread(gaps),
  ticksBetweenSnapshots: { min: Math.min(...tickGaps), max: Math.max(...tickGaps) },
  gapsOver50ms: gaps.filter((g) => g > 50).length,
  gapsOver100ms: gaps.filter((g) => g > 100).length,
  snapshotBytes: spread(sizes),
  contactEvents: contacts,
  roundTripMs: spread(pings),
  process:
    before && after
      ? {
          cpuMsPerSecond: round((after.cpuMs - before.cpuMs) / elapsed),
          rssMiBStart: round(before.rssMiB, 1),
          rssMiBEnd: round(after.rssMiB, 1),
        }
      : null,
  closedEarly: closed,
  machineLoad: [loadBefore, load()],
  room: stats,
};
if (out) fs.writeFileSync(out, JSON.stringify(result, null, 1));
const l = result.latenessMs;
const g = result.gapBetweenSnapshotsMs;
console.log(
  `${label}: ${result.snapshots} snapshots in ${result.seconds} s, ${result.ticksPerClientSecond} ticks per client second; ` +
    `late p50 ${l.p50} p99 ${l.p99} max ${l.max} ms; gap p01 ${g.p01} p50 ${g.p50} p99 ${g.p99} max ${g.max} ms; ` +
    `bytes ${result.snapshotBytes.p01} to ${result.snapshotBytes.max}; rtt p50 ${result.roundTripMs.p50} ms` +
    (result.process ? `; server ${result.process.cpuMsPerSecond} CPU-ms/s, ${result.process.rssMiBEnd} MiB` : '') +
    (stats?.loop ? `; ticks per wake ${JSON.stringify(stats.loop.ticksPerWake)}, dropped ${stats.loop.dropped}` : '') +
    (closed ? `; CLOSED EARLY ${JSON.stringify(closed)}` : '') +
    `; machine load ${loadBefore} to ${result.machineLoad[1]}`,
);
process.exit(0);
