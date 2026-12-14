// Turns the records of every case in WSL_SCRATCH/out into the tables of RESULTS.md:
//   node analyze.mjs > tables.md
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { KIND, TICK_MS, readRecords } from './traffic.mjs';
import {
  BUFFERS_MS,
  NOISE_MS,
  STALL_MS,
  commandFigures,
  machineLate,
  machineMask,
  mean,
  needsDatagram,
  needsInOrder,
  pct,
  sortUp,
  staleness,
  stalls,
  stream,
  tickAt,
} from './metrics.mjs';

const outDir = path.join(process.env.WSL_SCRATCH, 'out');
const UDP = 100;
/** a gap between updates counts as "over 100 ms" from here, so that one lost snapshot at 20 a second (100 ms exactly) falls on one side */
const GAP_MS = 105;

// ---------------------------------------------------------------------------------------------
// formatting

const ms = (v) => (Number.isNaN(v) ? '' : v === Infinity ? 'never' : Math.abs(v) < 9.95 ? v.toFixed(1) : v.toFixed(0));
const share = (v) =>
  Number.isNaN(v)
    ? ''
    : v === 0
      ? '0'
      : v < 0.00095
        ? `${(v * 100).toFixed(3)}%`
        : v < 0.0995
          ? `${(v * 100).toFixed(2)}%`
          : `${(v * 100).toFixed(0)}%`;
const rate = (v) => (v === 0 ? '0' : v < 0.095 ? v.toFixed(2) : v < 9.95 ? v.toFixed(1) : v.toFixed(0));
const lossName = (c) =>
  [
    c.loss ? `${+(c.loss * 100).toFixed(2)}%` : '',
    c.outage ? `${+(c.outage * 100).toFixed(2)}% in outages` : '',
    c.hold ? `${+(c.hold * 100).toFixed(2)}% of time held` : '',
  ]
    .filter(Boolean)
    .join(' + ') || '0';
const jitterName = (c) => (c.jitterMs ? `±${c.jitterMs}${c.reorder ? ', overtaking' : ', in order'}` : 'none');

function table(title, note, head, rows) {
  const out = [`### ${title}`, ''];
  if (note) out.push(note, '');
  out.push(`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`), '');
  console.log(out.join('\n'));
}

// ---------------------------------------------------------------------------------------------
// loading

const names = fs
  .readdirSync(outDir)
  .filter((f) => f.endsWith('.kernel.json'))
  .map((f) => f.slice(0, -'.kernel.json'.length));

const cache = new Map();
/** everything measured in one case, worked out once */
function load(name) {
  if (cache.has(name)) return cache.get(name);
  const read = (suffix) => JSON.parse(fs.readFileSync(path.join(outDir, `${name}.${suffix}`), 'utf8'));
  const { case: c, counters } = read('kernel.json');
  const meta = read('meta.json');
  const link = read('path.json');
  const up = readRecords(path.join(outDir, `${name}.server.bin`));
  const down = readRecords(path.join(outDir, `${name}.client.bin`));
  // the tick is read off the send time, the same way for every stream
  for (const r of [...up, ...down]) r.tick = tickAt(r.sent, meta.t0);
  const base = c.rttMs / 2;
  // the first and last two seconds are left out: the start of the streams, and messages still on their way at the end
  const from = meta.t0 + 2000;
  const to = meta.end - 2000;
  // the datagrams are the machine's own witnesses: where they arrived later than the path made them, that stretch is left out
  const udpInputs = stream(up, UDP, KIND.udpInput, from, to);
  const udpSnaps = stream(down, UDP, KIND.udpSnapshot, from, to);
  const maskUp = machineMask(udpInputs, meta.t0, 1000 / 60);
  const maskDown = machineMask(udpSnaps, meta.t0, 1000 / 60);
  const cleanUp = (messages) => messages.filter((m) => maskUp.clean(m.sent));
  const cleanDown = (messages) => messages.filter((m) => maskDown.clean(m.sent));
  const leftOut = { up: maskUp.length(from, to) / (to - from), down: maskDown.length(from, to) / (to - from) };
  const minutes = { up: ((to - from) * (1 - leftOut.up)) / 60000, down: ((to - from) * (1 - leftOut.down)) / 60000 };
  const ticks = [];
  for (let g = Math.ceil((from + 200 - meta.t0) / TICK_MS); g <= Math.floor((to - 200 - meta.t0) / TICK_MS); g++)
    if (maskUp.clean(meta.t0 + g * TICK_MS)) ticks.push(g);

  const inputs = new Map();
  const snaps = new Map();
  const events = new Map();
  for (const k of c.conns) {
    if (k.inputHz) inputs.set(k.id, stream(up, k.id, KIND.input, from, to));
    if (k.snapHz) snaps.set(k.id, stream(down, k.id, KIND.snapshot, from, to));
    if (k.eventHz) events.set(k.id, stream(down, k.id, KIND.event, from, to));
  }
  const pongs = stream(down, UDP, KIND.pong, from, to);
  const pings = Math.round((to - from) / 100);
  const data = { name, c, meta, link, counters, base, from, to, minutes, ticks, inputs, snaps, events, udpInputs, udpSnaps, pongs, pings };
  Object.assign(data, { maskDown, cleanUp, cleanDown, leftOut });
  cache.set(name, data);
  return data;
}

const all = names.map((n) => load(n).c);
const of = (set, test = () => true) =>
  all
    .filter((c) => c.set === set && test(c))
    .sort((a, b) => a.rttMs - b.rttMs || a.jitterMs - b.jitterMs || a.reorder - b.reorder || a.loss + a.outage - b.loss - b.outage)
    .map((c) => load(c.name));
const twin = (d, set) =>
  all.find((c) => c.set === set && ['rttMs', 'loss', 'outage', 'hold', 'jitterMs', 'reorder'].every((k) => c[k] === d.c[k]));

// ---------------------------------------------------------------------------------------------
// the path itself

function pathRows(cases) {
  return cases.map((d) => {
    const rtt = sortUp(d.pongs.map((p) => p.received - p.sent));
    const late = sortUp([...d.udpInputs, ...d.udpSnaps].map(machineLate));
    const p = d.link.packets;
    const lost = (dir, proto) => (p[dir][proto].packets ? p[dir][proto].lost / p[dir][proto].packets : NaN);
    return [
      d.c.rttMs,
      jitterName(d.c),
      lossName(d.c),
      (d.c.durMs / 1000).toFixed(0),
      `${ms(pct(rtt, 0))} / ${ms(pct(rtt, 50))}`,
      share(1 - d.pongs.length / d.pings),
      `${share(lost('up', 'udp'))} / ${share(lost('down', 'udp'))}`,
      `${share(lost('up', 'tcp'))} / ${share(lost('down', 'tcp'))}`,
      d.link.outages.count || d.link.holds.count || '',
      `${ms(pct(late, 50))} / ${ms(pct(late, 99))} / ${ms(pct(late, 100))}`,
      `${share(d.leftOut.up)} / ${share(d.leftOut.down)}`,
    ];
  });
}
const PATH_HEAD = [
  'round trip asked (ms)',
  'jitter (ms)',
  'loss asked',
  'run (s)',
  'ping round trip: least / median (ms)',
  'pings with no answer',
  'datagrams lost: up / down',
  'TCP packets lost: up / down',
  'outages or holds',
  'the machine late: median / p99 / worst (ms)',
  'left out: up / down',
];

// ---------------------------------------------------------------------------------------------
// delivery delay, one direction

const DELAY_HEAD = [
  'mean',
  'p50',
  'p95',
  'p99',
  'p99.9',
  'max',
  ...STALL_MS.map((x) => `stalls/min over ${x} ms`),
  'stall length: median / p95 / max',
  'messages in the burst after: median / max',
];
function delayCells(d, streams, minutes) {
  const over = sortUp(streams.flatMap((s) => s.map((m) => m.received - m.sent - d.base)));
  const st = streams.map((s) => stalls(s, d.base));
  const lengths = sortUp(st.flatMap((s) => s.lengths));
  const bursts = sortUp(st.flatMap((s) => s.bursts));
  return [
    ms(mean(over)),
    ...[50, 95, 99, 99.9, 100].map((p) => ms(pct(over, p))),
    ...STALL_MS.map((_, i) => rate(st.reduce((n, s) => n + s.counts[i], 0) / streams.length / minutes)),
    lengths.length ? `${ms(pct(lengths, 50))} / ${ms(pct(lengths, 95))} / ${ms(pct(lengths, 100))}` : '',
    bursts.length ? `${pct(bursts, 50)} / ${pct(bursts, 100)}` : '',
  ];
}
/** the columns that name a case; `withJitter` is false, true, or 'mix' for the links put together to look like a player's */
const lead = (d, withJitter) => [
  ...(withJitter === 'mix' ? [d.c.label] : []),
  d.c.rttMs,
  ...(withJitter ? [jitterName(d.c)] : []),
  lossName(d.c),
];
const LEAD = (withJitter) => [...(withJitter === 'mix' ? ['link'] : []), 'round trip (ms)', ...(withJitter ? ['jitter (ms)'] : []), 'loss'];
const snapConn = (d, hz) => d.c.conns.find((k) => k.snapHz === hz);

function delayTables(label, cases, withJitter) {
  const note =
    'Delay beyond the one-way delay of the path, in ms. A stall over X: messages in a row each more than X ms late. Per connection, per minute.';
  table(
    `${label}: inputs, client to server, 60 messages a second`,
    note,
    [...LEAD(withJitter), ...DELAY_HEAD],
    cases.map((d) => [...lead(d, withJitter), ...delayCells(d, [...d.inputs.values()].map(d.cleanUp), d.minutes.up)]),
  );
  for (const hz of [60, 30, 20])
    table(
      `${label}: snapshots, server to client, ${hz} a second`,
      note,
      [...LEAD(withJitter), ...DELAY_HEAD],
      cases.map((d) => [...lead(d, withJitter), ...delayCells(d, [d.cleanDown(d.snaps.get(snapConn(d, hz).id))], d.minutes.down)]),
    );
}

// ---------------------------------------------------------------------------------------------
// commands: the lead they needed

/** every connection's commands pooled, as one list of figures (connections are independent trials of the same case) */
function pooled(d, needs) {
  const merged = new Map();
  let n = 0;
  for (const need of needs) for (const g of d.ticks) merged.set(n++, need.get(g) ?? Infinity);
  return commandFigures(
    merged,
    Array.from({ length: n }, (_, i) => i),
    d.base,
  );
}
const wsCommands = (d, ids = [...d.inputs.keys()]) =>
  pooled(
    d,
    ids.map((id) => needsInOrder(d.inputs.get(id), d.meta.t0)),
  );
const udpCommands = (d, history) => commandFigures(needsDatagram(d.udpInputs, d.meta.t0, history), d.ticks, d.base);

const buf = (f) => [ms(f.buffer100), ms(f.buffer1000)];
const lateCells = (f) => f.buffers.map((b) => share(b.late));
const B = BUFFERS_MS.map((b) => `${Math.round(b)} ms`);

function commandTables(label, cases, withJitter) {
  table(
    `${label}: commands over a WebSocket`,
    'A command is late when the server reaches its tick before the message that carries it arrives. "Smallest buffer": the lead beyond the one-way delay that keeps late commands under 1 in 100 and under 1 in 1000. "Rescued": of the late commands, those late by no more than 150 ms. "Beyond rescue": the share of all commands late by more than that.',
    [
      ...LEAD(withJitter),
      'smallest buffer, 1 in 100 (ms)',
      '1 in 1000 (ms)',
      ...B.map((b) => `late at ${b}`),
      'late by, at 33 ms: median / p95 / max (ms)',
      ...B.map((b) => `rescued at ${b}`),
      ...B.map((b) => `beyond rescue at ${b}`),
    ],
    cases.map((d) => {
      const f = wsCommands(d);
      const at33 = f.buffers[1];
      return [
        ...lead(d, withJitter),
        ...buf(f),
        ...lateCells(f),
        at33.late ? `${ms(at33.median)} / ${ms(at33.p95)} / ${ms(at33.max)}` : '',
        ...f.buffers.map((b) => share(b.rescued)),
        ...f.buffers.map((b) => share(b.beyond)),
      ];
    }),
  );
  table(
    `${label}: the same commands as datagrams through the same path, beside the WebSocket`,
    'Datagrams: 60 a second, never sent again, each carrying its two new commands and the 7 before them (N = 8, 67 ms of history, the data-channel plan), or every command not yet acknowledged ("all"). "Never": commands no datagram brought.',
    [
      ...LEAD(withJitter),
      'WebSocket: buffer for 1 in 1000 (ms)',
      'datagrams N = 8',
      'datagrams, all',
      ...B.map((b) => `late at ${b}: WebSocket`),
      ...B.map((b) => `late at ${b}: datagrams N = 8`),
      'never, N = 8',
      ...B.map((b) => `late at ${b}: datagrams, all`),
    ],
    cases.map((d) => {
      const w = wsCommands(d);
      const u8 = udpCommands(d, 8);
      const ua = udpCommands(d, Infinity);
      return [
        ...lead(d, withJitter),
        ms(w.buffer1000),
        ms(u8.buffer1000),
        ms(ua.buffer1000),
        ...lateCells(w),
        ...lateCells(u8),
        share(u8.never),
        ...lateCells(ua),
      ];
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// snapshots: how stale the newest one is

function staleCells(messages, d) {
  const s = staleness(messages, d.base, d.from, d.to, d.maskDown, d.base);
  const long = s.gaps.filter((g) => g > GAP_MS);
  return [...[50, 95, 99, 100].map((p) => ms(pct(s.samples, p))), rate(long.length / s.minutes), ms(Math.max(0, ...s.gaps))];
}
const STALE_HEAD = (who) => [
  ...['p50', 'p95', 'p99', 'max'].map((p) => `${who}: stale by, ${p}`),
  `${who}: gaps over 100 ms a minute`,
  `${who}: longest gap`,
];
const everyNth = (messages, n) => messages.filter((m) => m.seq % n === 0);

function staleTables(label, cases, withJitter) {
  for (const hz of [60, 30, 20])
    table(
      `${label}: the newest snapshot a client holds, ${hz} snapshots a second`,
      `Stale by: the time since the newest snapshot held was sent, beyond the one-way delay, sampled every millisecond (ms). With nothing lost it runs from 0 to ${ms(1000 / hz)} ms. A gap: the time between two updates; counted from ${GAP_MS} ms.`,
      [...LEAD(withJitter), ...STALE_HEAD('WebSocket'), ...STALE_HEAD('datagrams')],
      cases.map((d) => [
        ...lead(d, withJitter),
        ...staleCells(d.snaps.get(snapConn(d, hz).id), d),
        ...staleCells(everyNth(d.udpSnaps, 60 / hz), d),
      ]),
    );
}

// ---------------------------------------------------------------------------------------------

const header = (text) => console.log(`## ${text}\n`);
const grid = of('grid');
const burst = of('burst');
const jitter = of('jitter');
const hold = of('hold');
const mix = of('mix');

header('T1. The path, checked');
console.log(
  `Each row is one case: what the forwarder was asked for, and what a ping ten times a second, the datagram streams and the TCP packets saw of it during the run. "The machine late": how much later a datagram arrived than the delay the forwarder gave it, which is this machine's own scheduling and nothing a network does. "Left out": the share of the run in which that, or the sender's own lateness in sending, was over ${NOISE_MS} ms, which every table below leaves out, for the WebSocket and the datagrams alike.\n`,
);
table('Each packet lost on its own', '', PATH_HEAD, pathRows(grid));
table('Loss in outages of 20 to 80 ms, both directions at once', '', PATH_HEAD, pathRows(burst));
table('Jitter', '', PATH_HEAD, pathRows(jitter));
table('The link held for 20 to 80 ms at a time, nothing lost by it', '', PATH_HEAD, pathRows(hold));
table(
  'Links put together to look like a player’s',
  '',
  ['link', ...PATH_HEAD],
  pathRows(mix).map((r, i) => [mix[i].c.label, ...r]),
);

header('T2. Delivery delay over a WebSocket');
delayTables('Each packet lost on its own', grid, false);
delayTables('Loss in outages', burst, false);
delayTables('Jitter', jitter, true);
delayTables('The link held', hold, false);
delayTables('Links like a player’s', mix, 'mix');

header('T3. Commands: late, rescued, and the buffer they need');
commandTables('Each packet lost on its own', grid, false);
commandTables('Loss in outages', burst, false);
commandTables('Jitter', jitter, true);
commandTables('The link held', hold, false);
commandTables('Links like a player’s', mix, 'mix');

header('T4. Snapshots: how stale, and how often nothing new');
staleTables('Each packet lost on its own', grid, false);
staleTables('Loss in outages', burst, false);
staleTables('Jitter', jitter, true);
staleTables('The link held', hold, false);
staleTables('Links like a player’s', mix, 'mix');

header('T5. Reliable events on the same WebSocket');
table(
  'A 105-byte event four times a second, in the same stream as the snapshots',
  'Delay beyond the one-way delay (ms), the three connections of a case together.',
  ['round trip (ms)', 'loss', 'mean', 'p50', 'p95', 'p99', 'max'],
  [...grid, ...burst].map((d) => {
    const over = sortUp([...d.events.values()].flatMap((s) => d.cleanDown(s).map((m) => m.received - m.sent - d.base)));
    return [d.c.rttMs, lossName(d.c), ms(mean(over)), ...[50, 95, 99, 100].map((p) => ms(pct(over, p)))];
  }),
);

// ---------------------------------------------------------------------------------------------
header('T6. What softens it');

const compare = (label, set, otherName) => {
  const rows = [];
  for (const d of of(set)) {
    const g = twin(d, d.c.outage ? 'burst' : 'grid');
    if (!g) continue;
    for (const [who, x] of [
      ['WebSocket as in T2 to T4', load(g.name)],
      [otherName, d],
    ]) {
      const f = wsCommands(x);
      const snap = staleCells(x.snaps.get(snapConn(x, 60).id), x);
      const inDelay = sortUp([...x.inputs.values()].flatMap((s) => x.cleanUp(s).map((m) => m.received - m.sent - x.base)));
      rows.push([
        d.c.rttMs,
        lossName(d.c),
        who,
        ms(mean(inDelay)),
        ms(pct(inDelay, 50)),
        ms(pct(inDelay, 99)),
        ms(pct(inDelay, 100)),
        ...buf(f),
        ...lateCells(f),
        share(f.buffers[1].beyond),
        snap[1],
        snap[2],
        snap[4],
      ]);
    }
  }
  table(label, '', COMPARE_HEAD, rows);
};
const COMPARE_HEAD = [
  'round trip (ms)',
  'loss',
  'case',
  'input delay: mean',
  'p50',
  'p99',
  'max',
  'smallest buffer, 1 in 100 (ms)',
  '1 in 1000 (ms)',
  ...B.map((b) => `late at ${b}`),
  'beyond rescue at 33 ms',
  'snapshots at 60: stale by, p95',
  'p99',
  'gaps over 100 ms a minute',
];
compare('TCP_NODELAY off (Nagle on)', 'nagle', 'Nagle on');
compare('BBR in place of CUBIC', 'bbr', 'BBR');
compare('TLS (wss) in place of plain ws', 'tls', 'wss');
compare('The retransmission timer’s floor at 50 ms in place of 200 ms (net.ipv4.tcp_rto_min_us)', 'rtomin', 'floor 50 ms');
compare('Timeouts that do not back off for a thin stream (net.ipv4.tcp_thin_linear_timeouts)', 'thin', 'linear timeouts');

const soften = of('soften');
table(
  'How often inputs are sent',
  'One connection each. 120 a second: each command as it is made (22 bytes). 60: two commands a message (33 bytes), the average of connections 1 to 3. 30: four (55 bytes).',
  [
    'round trip (ms)',
    'loss',
    'messages a second',
    'smallest buffer, 1 in 100 (ms)',
    '1 in 1000 (ms)',
    ...B.map((b) => `late at ${b}`),
    'beyond rescue at 33 ms',
  ],
  soften.flatMap((d) =>
    [
      [120, [6]],
      [60, [1, 2, 3]],
      [30, [7]],
    ].map(([hz, ids]) => {
      const f = wsCommands(d, ids);
      return [d.c.rttMs, lossName(d.c), hz, ...buf(f), ...lateCells(f), share(f.buffers[1].beyond)];
    }),
  ),
);

/** the same commands on several connections: a command is on time if any copy is */
function duplicated(d, ids) {
  const need = new Map();
  for (const id of ids) needsInOrder(d.inputs.get(id), d.meta.t0, need);
  return commandFigures(need, d.ticks, d.base);
}
table(
  'The same inputs on one, two and three connections at once',
  'A command counts as arrived when its first copy does. One connection is connection 1, not the pool.',
  [
    'round trip (ms)',
    'loss',
    'connections',
    'smallest buffer, 1 in 100 (ms)',
    '1 in 1000 (ms)',
    ...B.map((b) => `late at ${b}`),
    'beyond rescue at 33 ms',
  ],
  soften.flatMap((d) =>
    [[1], [1, 2], [1, 2, 3]].map((ids) => {
      const f = duplicated(d, ids);
      return [d.c.rttMs, lossName(d.c), ids.length, ...buf(f), ...lateCells(f), share(f.buffers[1].beyond)];
    }),
  ),
);
table(
  'Snapshots on more than one connection',
  '60 snapshots a second in every row. Duplicated: every snapshot on each connection, the client keeps the newest. Alternated: two connections with 30 a second each, half a period apart.',
  ['round trip (ms)', 'loss', 'how', ...STALE_HEAD('client').slice(0, 4), 'gaps over 100 ms a minute', 'longest gap'],
  soften.flatMap((d) =>
    [
      ['one connection', [1]],
      ['duplicated on two', [1, 2]],
      ['duplicated on three', [1, 2, 3]],
      ['alternated on two', [4, 5]],
      ['datagrams', null],
    ].map(([how, ids]) => [d.c.rttMs, lossName(d.c), how, ...staleCells(ids ? ids.flatMap((id) => d.snaps.get(id)) : d.udpSnaps, d)]),
  ),
);

// ---------------------------------------------------------------------------------------------
header('T7. How the kernel recovered, and what it cost in bytes');
const perMin = (d, n) => rate((d.counters[n] ?? 0) / (d.c.durMs / 60000 + 0.08));
table(
  'The namespace’s own TCP counters, three connections together, per minute',
  'Fast retransmit: sent again on the evidence of later packets being acknowledged. Loss probe: the last packet sent again after about two round trips of silence. Timeout: the retransmission timer (at least 200 ms) ran out.',
  [
    'round trip (ms)',
    'loss',
    'congestion control',
    'segments sent',
    'sent again',
    'fast retransmits',
    'loss probes',
    'timeouts',
    'retransmissions lost again',
  ],
  [...grid, ...burst, ...of('bbr')].map((d) => [
    d.c.rttMs,
    lossName(d.c),
    d.c.cc,
    ...['OutSegs', 'RetransSegs', 'TCPFastRetrans', 'TCPLossProbes', 'TCPTimeouts', 'TCPLostRetransmit'].map((n) => perMin(d, n)),
  ]),
);
table(
  'Bytes on the path, IPv4 headers included',
  'Three connections together: 180 inputs a second up; 110 snapshots and 12 events a second down. The datagram rows are 60 inputs of 110 bytes up and 60 snapshots of 394 bytes down, with a ping.',
  ['case', 'up: packets/s', 'up: kbit/s', 'bytes a packet', 'down: packets/s', 'down: kbit/s', 'bytes a packet'],
  [
    of('grid', (c) => c.rttMs === 50 && c.loss === 0)[0],
    of('grid', (c) => c.rttMs === 50 && c.loss === 0.02)[0],
    ...of('tls', (c) => c.loss === 0),
  ]
    .filter(Boolean)
    .flatMap((d) =>
      ['tcp', 'udp'].map((proto) => {
        const secs = d.c.durMs / 1000 + 4.5;
        const cells = (dir) => {
          const p = d.link.packets[dir][proto];
          return [rate(p.packets / secs), rate((p.bytes * 8) / secs / 1000), (p.bytes / p.packets).toFixed(0)];
        };
        return [
          `${d.c.set === 'tls' ? 'wss' : 'ws'}, ${lossName(d.c)} loss: ${proto === 'tcp' ? 'the WebSockets' : 'the datagrams'}`,
          ...cells('up'),
          ...cells('down'),
        ];
      }),
    ),
);
