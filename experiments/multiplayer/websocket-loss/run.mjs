// The runner: `node run.mjs <set> [<set>...]`, as root. RESULTS.md says what each set measures.
// Each case runs in a network namespace of its own (`unshare -n node case.mjs`), several at a time.
// Raw records go outside the repository: WSL_SCRATCH (the folder that holds `node_modules/ws`), in `out/`.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const scratch = process.env.WSL_SCRATCH;
if (!scratch || !fs.existsSync(path.join(scratch, 'node_modules', 'ws'))) {
  console.error('set WSL_SCRATCH to a folder outside the repository in which `npm install ws` has been run');
  process.exit(1);
}
const outDir = path.join(scratch, 'out');
fs.mkdirSync(outDir, { recursive: true });
const shim = path.join(scratch, 'tcpcc.so');
if (!fs.existsSync(shim)) execFileSync('gcc', ['-shared', '-fPIC', '-O2', '-o', shim, path.join(here, 'tcpcc.c'), '-ldl']);
const tls = { key: path.join(scratch, 'key.pem'), cert: path.join(scratch, 'cert.pem') };
if (!fs.existsSync(tls.key))
  execFileSync('openssl', [
    ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost'],
    ...['-keyout', tls.key, '-out', tls.cert],
  ]);

const DUR_MS = Number(process.env.WSL_DUR_MS ?? 180_000);
const PARALLEL = Number(process.env.WSL_PARALLEL ?? 12);
export const RTTS = [20, 30, 50, 100, 150];
export const LOSSES = [0, 0.001, 0.005, 0.01, 0.02, 0.05];

const conn = (id, over = {}) => ({ id, inputHz: 60, inputPhaseMs: 0, snapHz: 60, snapPhaseMs: 0, eventHz: 4, nodelay: true, ...over });
/** three players' worth of connections on one path: inputs at 60 a second up, snapshots at 60, 30 and 20 down */
const STANDARD = [conn(1), conn(2, { snapHz: 30 }), conn(3, { snapHz: 20 })];
/**
 * For the softening measures: 1 to 3 carry the same streams (a message counts as arrived when its
 * first copy does), 4 and 5 share one 60 Hz snapshot stream between them, 6 sends each tick's input
 * as it is made and 7 sends four ticks at a time.
 */
const SOFTEN = [
  conn(1, { eventHz: 0 }),
  conn(2, { eventHz: 0 }),
  conn(3, { eventHz: 0 }),
  conn(4, { inputHz: 0, snapHz: 30, eventHz: 0 }),
  conn(5, { inputHz: 0, snapHz: 30, snapPhaseMs: 1000 / 60, eventHz: 0 }),
  conn(6, { inputHz: 120, snapHz: 0, eventHz: 0 }),
  conn(7, { inputHz: 30, snapHz: 0, eventHz: 0 }),
];

/** rare events need a longer run to be counted: under 0.5% of packets or of time, and under 1% in outages */
const longer = (rate, bursty) => DUR_MS * (rate > 0 && rate < 0.005 ? 10 / 3 : rate > 0 && rate < (bursty ? 0.02 : 0.01) ? 2 : 1);
const pc = (x) => String(Math.round(x * 10000) / 100).replace('.', 'p');
function make(set, over) {
  const c = {
    set,
    rttMs: 50,
    jitterMs: 0,
    reorder: 0,
    loss: 0,
    outage: 0,
    hold: 0,
    cc: 'cubic',
    tls: null,
    durMs: DUR_MS,
    conns: STANDARD,
    ...over,
  };
  c.name = [
    set,
    `r${c.rttMs}`,
    c.loss ? `l${pc(c.loss)}` : '',
    c.outage ? `o${pc(c.outage)}` : '',
    c.hold ? `h${pc(c.hold)}` : '',
    c.jitterMs ? `j${c.jitterMs}${c.reorder ? 'x' : ''}` : '',
  ]
    .filter(Boolean)
    .join('-');
  // the seed is the case's name, so a case run again loses the same packets where the packet order is the same
  c.seed = [...c.name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 1_000_003, 7);
  return { ...c, outDir, scratch, shim };
}

const SETS = {
  // the smoke test: a few seconds of each kind of case
  smoke: () => [
    make('smoke', { rttMs: 50, durMs: 8000 }),
    make('smoke', { rttMs: 50, loss: 0.05, durMs: 8000 }),
    make('smoke', { rttMs: 50, outage: 0.05, durMs: 8000, conns: SOFTEN }),
    make('smoke', { rttMs: 50, loss: 0.02, jitterMs: 10, reorder: 1, durMs: 8000, tls }),
  ],
  // each packet lost on its own draw
  grid: () => RTTS.flatMap((rttMs) => LOSSES.map((loss) => make('grid', { rttMs, loss, durMs: longer(loss, false) }))),
  // the same average loss in outages of 20 to 80 ms, both directions at once
  burst: () => RTTS.flatMap((rttMs) => LOSSES.slice(1).map((outage) => make('burst', { rttMs, outage, durMs: longer(outage, true) }))),
  jitter: () =>
    [
      [20, 2],
      [20, 10],
      [50, 2],
      [50, 10],
      [100, 2],
      [100, 10],
      [100, 30],
    ].flatMap(([rttMs, jitterMs]) =>
      [0, 0.01].flatMap((loss) => [0, 1].map((reorder) => make('jitter', { rttMs, jitterMs, loss, reorder }))),
    ),
  // the link holds everything for 20 to 80 ms and then lets it through (latency-timing D's "Wi-Fi with stalls"): nothing is lost
  hold: () => [30, 100].flatMap((rttMs) => [0, 0.01].map((loss) => make('hold', { rttMs, loss, hold: 0.0125, durMs: 2 * DUR_MS }))),
  nagle: () =>
    [20, 50, 100].flatMap((rttMs) =>
      [0, 0.01].map((loss) => make('nagle', { rttMs, loss, conns: STANDARD.map((c) => ({ ...c, nodelay: false })) })),
    ),
  bbr: () =>
    [30, 100, 150].flatMap((rttMs) => [
      ...[0.01, 0.02, 0.05].map((loss) => make('bbr', { rttMs, loss, cc: 'bbr' })),
      ...[0.02, 0.05].map((outage) => make('bbr', { rttMs, outage, cc: 'bbr' })),
    ]),
  // two settings a Linux server can change for what it sends (here both ends have them: read the snapshots)
  rtomin: () =>
    [30, 100].flatMap((rttMs) => [0.02, 0.05].map((loss) => make('rtomin', { rttMs, loss, sysctl: { tcp_rto_min_us: 50_000 } }))),
  thin: () =>
    [30, 100].flatMap((rttMs) => [0.02, 0.05].map((loss) => make('thin', { rttMs, loss, sysctl: { tcp_thin_linear_timeouts: 1 } }))),
  tls: () => [0, 0.01, 0.02].map((loss) => make('tls', { rttMs: 50, loss, tls })),
  // links put together to look like a player's: chosen, not measured (RESULTS.md, "Which rows a player lives in")
  mix: () =>
    [30, 50].flatMap((rttMs) => [
      make('mix', { rttMs, jitterMs: 1, loss: 0.0005, durMs: (10 / 3) * DUR_MS, label: 'wired' }),
      make('mix', { rttMs, jitterMs: 3, loss: 0.001, hold: 0.005, durMs: (10 / 3) * DUR_MS, label: 'Wi-Fi, good' }),
      make('mix', { rttMs, jitterMs: 8, loss: 0.005, outage: 0.005, hold: 0.02, durMs: (10 / 3) * DUR_MS, label: 'Wi-Fi, busy' }),
      make('mix', { rttMs: rttMs + 30, jitterMs: 15, loss: 0.01, hold: 0.02, durMs: 2 * DUR_MS, label: 'mobile' }),
    ]),
  soften: () =>
    [30, 100].flatMap((rttMs) => [
      ...[0.01, 0.02].map((loss) => make('soften', { rttMs, loss, conns: SOFTEN })),
      ...[0.01, 0.02].map((outage) => make('soften', { rttMs, outage, conns: SOFTEN, durMs: longer(outage, true) })),
    ]),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cases = process.argv.slice(2).flatMap((set) => SETS[set]());
  const todo = cases.filter((c) => process.env.WSL_REDO || !fs.existsSync(path.join(outDir, `${c.name}.kernel.json`)));
  console.log(`${cases.length} cases, ${todo.length} to run, ${PARALLEL} at a time, ${DUR_MS / 1000} s each`);
  let next = 0;
  let failed = 0;
  const worker = async () => {
    while (next < todo.length) {
      const c = todo[next++];
      const started = Date.now();
      // A raised priority, so that other work on the machine does not hold a packet or a timer up.
      // Not real-time scheduling: under `chrt -f` the Node processes spun at full CPU and starved each other.
      const args = ['-n', '-15', 'unshare', '-n', 'node', path.join(here, 'case.mjs'), JSON.stringify(c)];
      const code = await new Promise((resolve) => spawn('nice', args, { stdio: 'inherit' }).on('exit', resolve));
      if (code !== 0) failed++;
      console.log(`${c.name}: ${code === 0 ? 'done' : `FAILED (${code})`} in ${Math.round((Date.now() - started) / 1000)} s`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  process.exit(failed ? 1 : 0);
}
