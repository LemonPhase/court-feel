// Turns the result files of run.mjs into the tables of RESULTS.md (Markdown on stdout).
//
//   node tables.mjs <scratch dir>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const out = path.join(process.argv[2], 'out');
const load = (name) =>
  existsSync(path.join(out, `${name}.json`)) ? JSON.parse(readFileSync(path.join(out, `${name}.json`), 'utf8')) : null;
const us = (ms) => (ms * 1000).toFixed(0);
const ms = (x, d = 2) => x.toFixed(d);
const pct = (x, d = 2) => `${(x * 100).toFixed(d)}%`;
const MB = 1048576;

/** the servers of one run as one: histograms' summaries are taken from the worst process, counts are summed */
function view(r) {
  const s = r.servers;
  const wall = s[0].wall;
  const worst = (f) => Math.max(...s.map(f));
  const total = (f) => s.reduce((x, v) => x + f(v), 0);
  const weighted = (f, w) => total((v) => f(v) * w(v)) / total(w);
  const hosts = s.flatMap((v) => v.perHost);
  const b = r.bots;
  const bots = (f, w) =>
    b.reduce((x, v) => x + f(v) * w(v), 0) /
    Math.max(
      1,
      b.reduce((x, v) => x + w(v), 0),
    );
  const rooms = Number(r.options.rooms);
  const clients = Number(r.options.clients);
  return {
    name: r.name,
    rooms,
    clients,
    snap: Number(r.options.snap),
    wall,
    foreign: r.foreign,
    step: {
      mean: weighted(
        (v) => v.step.mean,
        (v) => v.step.count,
      ),
      p50: worst((v) => v.step.p50),
      p99: worst((v) => v.step.p99),
      p999: worst((v) => v.step.p999),
      max: worst((v) => v.step.max),
    },
    roomTick: weighted(
      (v) => v.roomTick.mean,
      (v) => v.roomTick.count,
    ),
    loop: { mean: worst((v) => v.loop.mean), p99: worst((v) => v.loop.p99), max: worst((v) => v.loop.max) },
    wake: { mean: worst((v) => v.loopLate.mean), p99: worst((v) => v.loopLate.p99), max: worst((v) => v.loopLate.max) },
    late: {
      mean: weighted(
        (v) => v.late.mean,
        (v) => v.late.count,
      ),
      p99: worst((v) => v.late.p99),
      p999: worst((v) => v.late.p999),
      max: worst((v) => v.late.max),
      over4: weighted(
        (v) => v.late.over4 ?? 0,
        (v) => v.late.count,
      ),
      overTick: weighted(
        (v) => v.late.overTick ?? 0,
        (v) => v.late.count,
      ),
    },
    wakes: total((v) => v.wakes),
    multi: total((v) => v.stepsPerWake.slice(2).reduce((x, c) => x + (c ?? 0), 0)),
    mostSteps: worst((v) => v.stepsPerWake.length - 1),
    ticks: total((v) => v.ticks),
    slipped: total((v) => v.slipped),
    // CPU time of the server processes, every thread, in cores
    cpu: total((v) => v.cpu.user + v.cpu.system) / wall,
    cpuUser: total((v) => v.cpu.user) / wall,
    cpuSystem: total((v) => v.cpu.system) / wall,
    // the busiest event loop's own thread, in cores
    thread: Math.max(...hosts.map((h) => (h.threadCpu.user + h.threadCpu.system) / wall)),
    elu: Math.max(...hosts.map((h) => h.eventLoopUtilization)),
    eld: {
      mean: Math.max(...hosts.map((h) => h.eventLoopDelay.mean)),
      p99: Math.max(...hosts.map((h) => h.eventLoopDelay.p99)),
      max: Math.max(...hosts.map((h) => h.eventLoopDelay.max)),
    },
    cores: s[0].cores.map((c) => c.busy / wall),
    gc: {
      perMin: (total((v) => v.gc.count) / wall) * 60,
      max: worst((v) => v.gc.maxMs),
      msPerMin: (total((v) => v.gc.totalMs) / wall) * 60,
    },
    major: (hosts.reduce((x, h) => x + (h.gc.byKind.markSweepCompact?.count ?? 0), 0) / wall) * 60,
    rss: total((v) => v.memory.at(-1).rss),
    heapUsed: total((v) => v.memory.at(-1).heapUsed),
    heapTotal: total((v) => v.memory.at(-1).heapTotal),
    external: total((v) => v.memory.at(-1).external),
    memory: s.map((v) => v.memory),
    outBytes: total((v) => v.socketOut),
    inBytes: total((v) => v.socketIn),
    snapshots: total((v) => v.snapshots),
    snapshotBytes: total((v) => v.snapshotBytes),
    skipped: total((v) => v.snapshotsSkipped),
    contacts: total((v) => v.contacts),
    contactBytes: total((v) => v.contactBytes),
    accepted: total((v) => v.accepted),
    dropped: Object.fromEntries(Object.keys(s[0].dropped).map((k) => [k, total((v) => v.dropped[k])])),
    touches: total((v) => v.touches),
    points: total((v) => v.points),
    age: {
      mean: bots(
        (v) => v.snapshotAge.mean,
        (v) => v.snapshotAge.count,
      ),
      p99: Math.max(...b.map((v) => v.snapshotAge.p99)),
      max: Math.max(...b.map((v) => v.snapshotAge.max)),
    },
    gap: { p99: Math.max(...b.map((v) => v.snapshotGap.p99)), max: Math.max(...b.map((v) => v.snapshotGap.max)) },
    botLate: Math.max(...b.map((v) => v.sendLate.p99)),
    botCpu: b.reduce((x, v) => x + v.cpu, 0) / wall,
  };
}

function table(title, head, names, row) {
  const rows = names
    .map(load)
    .filter((r) => r && r.servers.every(Boolean) && r.bots.every(Boolean))
    .map((r) => row(view(r)));
  if (!rows.length) return;
  console.log(`\n### ${title}\n`);
  console.log(`| ${head.join(' | ')} |`);
  console.log(`|${head.map(() => '---').join('|')}|`);
  for (const r of rows) console.log(`| ${r.join(' | ')} |`);
}

const ladder = [1, 5, 10, 20, 40, 80, 120];
const sets = {
  'one loop, 6 clients a room, 30 snapshots a second': ladder.map((n) => `one-k6-s30-n${n}`),
  'one loop, 12 clients a room, 30 snapshots a second': ladder.map((n) => `one-k12-s30-n${n}`),
  'one loop, 12 clients a room, 60 snapshots a second': ladder.map((n) => `one-k12-s60-n${n}`),
  'one loop, 12 clients a room, 20 snapshots a second': ladder.map((n) => `one-k12-s20-n${n}`),
  'one loop, 1 client a room at 30, 2 clients a room at 60, and no clients at all': [
    ...ladder.map((n) => `one-k1-s30-n${n}`),
    ...ladder.map((n) => `one-k2-s60-n${n}`),
    'one-k0-s30-n80',
  ],
  'two worker threads, 6 clients a room, 30 snapshots a second': ladder.map((n) => `workers2-k6-s30-n${n}`),
  'two worker threads, 12 clients a room, 30 snapshots a second': ladder.map((n) => `workers2-k12-s30-n${n}`),
  'two processes, one a core, 12 clients a room, 30 snapshots a second': ladder.map((n) => `procs2-k12-s30-n${n}`),
  'quiet machine: one loop, 6 clients, 30 snapshots': ladder.map((n) => `quiet-one-k6-s30-n${n}`),
  'quiet machine: one loop, 12 clients, 30 snapshots': ladder.map((n) => `quiet-one-k12-s30-n${n}`),
  'quiet machine: two worker threads, 6 then 12 clients, 30 snapshots': [
    'quiet-workers2-k6-s30-n20',
    ...ladder.map((n) => `quiet-workers2-k12-s30-n${n}`),
    'quiet-main-k6-s30-n20',
  ],
  'one loop on uWebSockets.js, 12 clients a room, 30 snapshots a second': ladder.map((n) => `uws-k12-s30-n${n}`),
  'variants at 20 rooms (and the polling timer at 1)': [
    'one-k12-s30-n20',
    'tls-k12-s30-n20',
    'one-k6-s30-n20',
    'human-k6-s30-n20',
    'spin-k6-s30-n20',
    'one-k6-s30-n1',
    'spin-k6-s30-n1',
  ],
  'this branch (head-) against origin/main (main-), one loop, 6 clients, 30 snapshots': [1, 10, 20, 40].flatMap((n) => [
    `head-k6-s30-n${n}`,
    `main-k6-s30-n${n}`,
  ]),
};

console.log('## Step cost (the time inside `Simulation.step`, each room, each tick)');
for (const [title, names] of Object.entries(sets)) {
  table(title, ['Run', 'Rooms', 'Mean', 'Median', '99th', '99.9th', 'Worst', 'Whole room tick, mean'], names, (v) => [
    v.name,
    v.rooms,
    `${us(v.step.mean)} µs`,
    `${us(v.step.p50)} µs`,
    `${us(v.step.p99)} µs`,
    `${ms(v.step.p999)} ms`,
    `${ms(v.step.max, 1)} ms`,
    `${us(v.roomTick)} µs`,
  ]);
}

console.log("\n## Tick punctuality (how late a room's tick starts against its own time)");
for (const [title, names] of Object.entries(sets)) {
  table(
    title,
    [
      'Run',
      'Rooms',
      'Wake-up late: mean / 99th / worst',
      'Room tick late: mean',
      '99th',
      '99.9th',
      'Worst',
      'Over 4 ms',
      'Over 8.33 ms',
      'Wake-ups with 2+ ticks',
      'Ticks let go',
      'One pass over the rooms: mean / 99th / worst',
    ],
    names,
    (v) => [
      v.name,
      v.rooms,
      `${ms(v.wake.mean)} / ${ms(v.wake.p99)} / ${ms(v.wake.max, 1)} ms`,
      `${ms(v.late.mean)} ms`,
      `${ms(v.late.p99)} ms`,
      `${ms(v.late.p999, 1)} ms`,
      `${ms(v.late.max, 1)} ms`,
      pct(v.late.over4),
      pct(v.late.overTick),
      `${pct(v.multi / v.wakes)} (most ${v.mostSteps})`,
      `${v.slipped} of ${v.ticks + v.slipped}`,
      `${ms(v.loop.mean)} / ${ms(v.loop.p99)} / ${ms(v.loop.max, 1)} ms`,
    ],
  );
}

console.log('\n## Event-loop delay, CPU and garbage collection');
for (const [title, names] of Object.entries(sets)) {
  table(
    title,
    [
      'Run',
      'Rooms',
      'Loop delay: mean / 99th / worst',
      'CPU, all threads (user + system)',
      'Of two cores',
      'Busiest loop thread',
      'Loop busy share',
      'Cores 0 and 1 busy (/proc/stat)',
      'Collections a minute (full ones)',
      'Longest',
      'Paused a minute',
      'Other work',
    ],
    names,
    (v) => [
      v.name,
      v.rooms,
      `${ms(v.eld.mean)} / ${ms(v.eld.p99)} / ${ms(v.eld.max, 1)} ms`,
      `${pct(v.cpu, 1)} of a core (${pct(v.cpuUser, 0)} + ${pct(v.cpuSystem, 0)})`,
      pct(v.cpu / 2, 1),
      pct(v.thread, 0),
      pct(v.elu, 0),
      `${pct(v.cores[0], 0)}, ${pct(v.cores[1], 0)}`,
      `${v.gc.perMin.toFixed(0)} (${v.major.toFixed(1)})`,
      `${ms(v.gc.max, 1)} ms`,
      `${v.gc.msPerMin.toFixed(0)} ms`,
      `${v.foreign.toFixed(2)} cores`,
    ],
  );
}

console.log('\n## Memory at the end of the window');
for (const [title, names] of Object.entries(sets)) {
  table(title, ['Run', 'Rooms', 'Connections', 'Resident set', 'Heap used', 'Heap reserved', 'Outside the heap'], names, (v) => [
    v.name,
    v.rooms,
    v.rooms * v.clients,
    `${(v.rss / MB).toFixed(0)} MB`,
    `${(v.heapUsed / MB).toFixed(0)} MB`,
    `${(v.heapTotal / MB).toFixed(0)} MB`,
    `${(v.external / MB).toFixed(0)} MB`,
  ]);
}

console.log('\n## What the bots saw');
for (const [title, names] of Object.entries(sets)) {
  table(
    title,
    [
      'Run',
      'Rooms',
      'Snapshot age on arrival: mean / 99th / worst',
      'Gap between snapshots: 99th / worst',
      'Snapshots withheld',
      'Bots late sending (99th)',
      'Bots CPU',
      'Inputs played / dropped: no seat / other',
    ],
    names,
    (v) => [
      v.name,
      v.rooms,
      `${ms(v.age.mean, 1)} / ${ms(v.age.p99, 1)} / ${ms(v.age.max, 0)} ms`,
      `${ms(v.gap.p99, 1)} / ${ms(v.gap.max, 0)} ms`,
      v.skipped,
      `${ms(v.botLate, 1)} ms`,
      `${pct(v.botCpu, 0)} of a core`,
      `${v.accepted} / ${v.dropped.noSeat} / ${Object.entries(v.dropped).reduce((x, [k, n]) => x + (k === 'noSeat' ? 0 : n), 0)}`,
    ],
  );
}

// ---- bandwidth: bytes read off the server's sockets, so WebSocket framing is in and TCP, IP and TLS are not
const kbps = (bytes, wall) => (bytes * 8) / wall / 1000;
const gbHour = (bytes, wall) => ((bytes / wall) * 3600) / 1e9;
console.log('\n## Bandwidth on the socket (WebSocket frames; no TCP, IP or TLS)\n');
console.log(
  '| Clients a room | Snapshots a second | Out, a client | Out, a room | Out, a room | In, a client | In, a room | Snapshot, mean | Touches a second |',
);
console.log('|---|---|---|---|---|---|---|---|---|');
for (const k of [1, 2, 6, 12]) {
  for (const s of [20, 30, 60]) {
    const r = load(`bw-k${k}-s${s}`);
    if (!r?.servers.every(Boolean)) continue;
    const v = view(r);
    const perRoomOut = v.outBytes / v.rooms;
    const perRoomIn = v.inBytes / v.rooms;
    console.log(
      `| ${k} | ${s} | ${kbps(perRoomOut / k, v.wall).toFixed(1)} kbit/s | ${kbps(perRoomOut, v.wall).toFixed(0)} kbit/s | ${gbHour(perRoomOut, v.wall).toFixed(3)} GB/h | ${kbps(perRoomIn / k, v.wall).toFixed(1)} kbit/s | ${kbps(perRoomIn, v.wall).toFixed(0)} kbit/s | ${(v.snapshotBytes / v.snapshots).toFixed(0)} bytes | ${(v.touches / v.rooms / v.wall).toFixed(2)} |`,
    );
  }
}

// ---- memory over fifteen minutes
for (const name of readdirSync(out).filter((f) => /^mem-.*\.json$/.test(f) && !f.includes('noisy'))) {
  const r = load(name.replace(/\.json$/, ''));
  if (!r?.servers.every(Boolean)) continue;
  const v = view(r);
  console.log(`\n### Memory over time: ${v.name} (${v.rooms} rooms, ${v.rooms * v.clients} connections)\n`);
  console.log('| Minute | Resident set | Heap used | Heap reserved | Outside the heap |');
  console.log('|---|---|---|---|---|');
  const m = v.memory[0];
  for (const at of [0, 60, 120, 300, 600, 900]) {
    const x = m.find((p) => p.t >= at);
    if (!x) continue;
    console.log(
      `| ${(x.t / 60).toFixed(0)} | ${(x.rss / MB).toFixed(0)} MB | ${(x.heapUsed / MB).toFixed(0)} MB | ${(x.heapTotal / MB).toFixed(0)} MB | ${(x.external / MB).toFixed(1)} MB |`,
    );
  }
  // heap used swings with each collection: the least seen in each third of the run is the floor
  const third = Math.floor(m.length / 3);
  const floor = (part) => Math.min(...part.map((p) => p.heapUsed)) / MB;
  console.log(
    `\nLeast heap in use in the first, middle and last five minutes: ${floor(m.slice(0, third)).toFixed(1)}, ${floor(m.slice(third, 2 * third)).toFixed(1)}, ${floor(m.slice(2 * third)).toFixed(1)} MB. ` +
      `Step cost mean ${us(v.step.mean)} µs, room tick late 99th ${ms(v.late.p99)} ms, ${v.gc.perMin.toFixed(0)} collections a minute, longest ${ms(v.gc.max, 1)} ms.`,
  );
}
