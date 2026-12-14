// Runs a named list of measurements one after another with run.mjs. Other programs share this
// machine: a run that starts while they are busy is given real-time priority, and says so.
//
//   node sweep.mjs <scratch dir> <plan> [more plans]
//
// A run whose result is already in <scratch dir>/out is skipped, so a sweep can be stopped and
// started again.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [scratch, ...plans] = process.argv.slice(2);

/** rooms N, clients k, snapshots a second, and anything else run.mjs takes */
const run = (name, rooms, clients, snap, more = {}) => ({ name, opts: { rooms, clients, snap, ...more } });
const ladder = [1, 5, 10, 20, 40, 80];

const PLANS = {
  // the main ladder: one loop, 30 snapshots a second, six and twelve clients a room
  capacity: [...ladder.map((n) => run(`one-k6-s30-n${n}`, n, 6, 30)), ...ladder.map((n) => run(`one-k12-s30-n${n}`, n, 12, 30))],
  // one event loop per core: two worker threads, and two processes
  cores: [
    ...[40, 80, 120].map((n) => run(`workers2-k6-s30-n${n}`, n, 6, 30, { workers: 2 })),
    ...[40, 80].flatMap((n) => [
      run(`workers2-k12-s30-n${n}`, n, 12, 30, { workers: 2 }),
      run(`procs2-k12-s30-n${n}`, n, 12, 30, { procs: 2 }),
    ]),
  ],
  // the other snapshot rates and client counts, where they change the answer
  rates: [
    ...[10, 20, 40].map((n) => run(`one-k12-s60-n${n}`, n, 12, 60)),
    ...[20, 40].map((n) => run(`one-k12-s20-n${n}`, n, 12, 20)),
    run('one-k1-s30-n80', 80, 1, 30),
    run('one-k2-s60-n80', 80, 2, 60),
    run('one-k0-s30-n80', 80, 0, 30),
  ],
  // what a room and a client put on the socket, for each client count and snapshot rate
  bandwidth: [1, 2, 6, 12].flatMap((k) => [20, 30, 60].map((s) => run(`bw-k${k}-s${s}`, 4, k, s, { measure: 20, warmup: 3 }))),
  // the same harness built against origin/main (build.mjs --root, into dist-main)
  main: [1, 20].flatMap((n) => [run(`head-k6-s30-n${n}`, n, 6, 30), run(`main-k6-s30-n${n}`, n, 6, 30, { dist: 'dist-main' })]),
  variants: [
    run('tls-k12-s30-n20', 20, 12, 30, { tls: 1 }),
    run('human-k6-s30-n20', 20, 6, 30, { auto: 0, buttons: 1 }),
    run('spin-k6-s30-n20', 20, 6, 30, { timer: 'spin' }),
    run('spin-k6-s30-n1', 1, 6, 30, { timer: 'spin' }),
  ],
  // the same rooms on uWebSockets.js
  uws: [20, 40].map((n) => run(`uws-k12-s30-n${n}`, n, 12, 30, { lib: 'uws' })),
  // fifteen minutes, sampled every 30 s: does a room's memory grow?
  memory: [run('mem-k6-s30-n20', 20, 6, 30, { measure: 900, sample: 30 })],
  // the ladder again, for when the machine is quiet (the first one ran beside other programs)
  quiet: [
    ...[10, 20, 40].map((n) => run(`quiet-one-k6-s30-n${n}`, n, 6, 30)),
    ...[10, 20, 40].map((n) => run(`quiet-one-k12-s30-n${n}`, n, 12, 30)),
    ...[20, 40, 80].map((n) => run(`quiet-workers2-k12-s30-n${n}`, n, 12, 30, { workers: 2 })),
    ...[1, 5].map((n) => run(`quiet-one-k6-s30-n${n}`, n, 6, 30)),
    run('quiet-workers2-k6-s30-n20', 20, 6, 30, { workers: 2 }),
    run('quiet-main-k6-s30-n20', 20, 6, 30, { dist: 'dist-main' }),
  ],
  // plain ws, ws with TLS in the process, and uWebSockets.js, one after another under the same conditions
  trio: [
    run('trio-ws-k12-s30-n20', 20, 12, 30),
    run('trio-tls-k12-s30-n20', 20, 12, 30, { tls: 1 }),
    run('trio-uws-k12-s30-n20', 20, 12, 30, { lib: 'uws' }),
    run('trio-ws-k12-s30-n20-again', 20, 12, 30),
  ],
  // the same run with and without real-time priority, for when the machine is quiet: what does the priority itself change?
  calib: [run('calib-plain-k6-s30-n10', 10, 6, 30), run('calib-rr-k6-s30-n10', 10, 6, 30, { prio: 'chrt -r 10' })],
};

/** the share of all cores that was busy over two seconds */
function busyNow() {
  const read = () => {
    const f = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    return { idle: f[3] + f[4], all: f.reduce((a, b) => a + b, 0) };
  };
  const a = read();
  spawnSync('sleep', ['2']);
  const b = read();
  return 1 - (b.idle - a.idle) / (b.all - a.all);
}

/** wait a little for under 4% of the machine to be busy (a sixth of a core) */
function waitQuiet(seconds) {
  for (let waited = 0; ; waited += 3) {
    const busy = busyNow();
    if (busy < 0.04) return true;
    if (waited >= seconds) return false;
    spawnSync('sleep', ['1']);
  }
}

for (const plan of plans) {
  for (const { name, opts } of PLANS[plan] ?? []) {
    const file = path.join(scratch, 'out', `${name}.json`);
    if (existsSync(file)) continue;
    const quiet = waitQuiet(20);
    // Other programs are using every core: this run's own processes are given real-time priority
    // (SCHED_RR), so they have the CPU the moment they ask and are never put aside mid-step. The
    // result says so (`options.prio`), and how much other work there was (`foreign`).
    const all = { measure: 45, warmup: 10, ...opts, ...(quiet || opts.prio ? {} : { prio: 'chrt -r 10' }) };
    const args = Object.entries(all).flatMap(([k, v]) => [`--${k}`, String(v)]);
    console.log(`${new Date().toISOString()} ${name}${quiet ? ' (quiet machine)' : ' (busy machine: real-time priority)'}`);
    const r = spawnSync('node', [path.join(here, 'run.mjs'), scratch, name, ...args], { stdio: ['ignore', 'inherit', 'ignore'] });
    if (r.status !== 0 || !existsSync(file)) {
      console.log('  FAILED');
      continue;
    }
    console.log(`  ${(JSON.parse(readFileSync(file, 'utf8')).foreign ?? 0).toFixed(2)} cores of other work in the window`);
  }
}
