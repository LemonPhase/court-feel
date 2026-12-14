// Runs one measurement: starts the room server pinned to some cores and the bots pinned to others,
// waits for both to finish, and writes one JSON file with what each saw.
//
//   node run.mjs <scratch dir> <name> [--rooms 10] [--clients 6] [--snap 30] [--measure 60] [--warmup 15]
//                [--workers 0] [--procs 1] [--timer ceil|spin] [--auto 1|0] [--tls 0|1] [--sample 10]
//                [--server-cores 0,1] [--bot-cores 2,3] [--port 9200] [--node-args "..."] [--dist dist] [--buttons 0|1] [--lib ws|uws]
//
// <scratch dir> holds dist/ (from build.mjs) beside the node_modules with `ws`; the result goes to
// <scratch dir>/out/<name>.json. Nothing is written into the repository.
//
// --workers W: one server process with W worker threads, each its own event loop and port.
// --procs P:   P server processes, each one loop, each pinned to one of the server cores.
//
// Only the processes started here are ever stopped, by their process id.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const [scratch, name, ...rest] = process.argv.slice(2);
if (!scratch || !name) {
  console.error('usage: node run.mjs <scratch dir> <name> [--rooms N] [--clients k] [--snap 20|30|60] ...');
  process.exit(1);
}
const opt = {
  rooms: '10',
  clients: '6',
  snap: '30',
  measure: '60',
  warmup: '15',
  workers: '0',
  procs: '1',
  timer: 'ceil',
  auto: '1',
  tls: '0',
  sample: '10',
  'server-cores': '0,1',
  'bot-cores': '2,3',
  port: '9200',
  'node-args': '',
  buttons: '0',
  // the bundle folder inside <scratch dir>: another one holds the build against another commit
  dist: 'dist',
  // ws, or uws (uWebSockets.js)
  lib: 'ws',
  prio: '',
};
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];

const dist = path.join(scratch, opt.dist);
const outDir = path.join(scratch, 'out');
mkdirSync(outDir, { recursive: true });
const rooms = Number(opt.rooms);
const clients = Number(opt.clients);
const procs = Number(opt.procs);
const workers = Number(opt.workers);
const serverCores = opt['server-cores'].split(',');
const nodeArgs = opt['node-args'] ? opt['node-args'].split(' ') : [];

const started = [];
function start(cores, argv, label) {
  // --prio: a command put in front (for example "nice -n -20" or "chrt -r 10"), for a machine other programs are using
  const front = opt.prio ? opt.prio.split(' ') : [];
  const child = spawn(front[0] ?? 'taskset', [...front.slice(1), ...(front.length ? ['taskset'] : []), '-c', cores, 'node', ...argv], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  /** resolves when the child has printed a line that starts with "listening" */
  child.listening = new Promise((resolve) => {
    child.stdout.on('data', (d) => {
      process.stderr.write(`[${label}] ${d}`);
      if (String(d).includes('listening')) resolve();
    });
    child.on('exit', resolve);
  });
  started.push(child);
  return child;
}
const exited = (child) => new Promise((resolve) => child.on('exit', resolve));
function stopAll() {
  for (const c of started) if (c.exitCode === null && c.pid) process.kill(c.pid, 'SIGKILL');
}
process.on('SIGINT', () => {
  stopAll();
  process.exit(1);
});

// ---- the servers
const targets = [];
const servers = [];
const serverOuts = [];
for (let p = 0; p < procs; p++) {
  // the rooms are dealt round the processes: process p has rooms [first, first + count)
  const count = Math.floor(rooms / procs) + (p < rooms % procs ? 1 : 0);
  const first = targets.reduce((s, t) => s + t.count, 0);
  const port = Number(opt.port) + p * 10;
  targets.push({ port, ports: Math.max(1, workers), first, count });
  const out = path.join(outDir, `${name}.server${p}.json`);
  rmSync(out, { force: true });
  serverOuts.push(out);
  const argv = [
    ...nodeArgs,
    path.join(dist, 'server.mjs'),
    ...['--port', port, '--rooms', count, '--room-base', first, '--clients', clients, '--snap', opt.snap],
    ...['--workers', workers, '--auto', opt.auto, '--warmup', opt.warmup, '--measure', opt.measure],
    ...['--timer', opt.timer, '--sample', opt.sample, '--lib', opt.lib, '--out', out],
    ...(opt.tls === '1' ? ['--tls', path.join(scratch, 'tls')] : []),
  ].map(String);
  // one process a core when there are several; otherwise the process has all the server's cores
  servers.push(start(procs > 1 ? serverCores[p % serverCores.length] : serverCores.join(','), argv, `server${p}`));
}
// the rooms are built and a throwaway one is played before a server listens
await Promise.all(servers.map((s) => s.listening));

// ---- the bots: two processes on their own cores once there is enough of them to matter
const shards = rooms * clients > 24 ? 2 : 1;
const botCores = opt['bot-cores'].split(',');
const bots = [];
const botOuts = [];
for (let s = 0; s < shards; s++) {
  const out = path.join(outDir, `${name}.bot${s}.json`);
  rmSync(out, { force: true });
  botOuts.push(out);
  const argv = [
    path.join(dist, 'bot.mjs'),
    ...['--targets', JSON.stringify(targets), '--clients', clients, '--shard', s, '--shards', shards],
    ...['--skip', Number(opt.warmup) + 2, '--tls', opt.tls, '--buttons', opt.buttons, '--out', out],
  ].map(String);
  bots.push(start(shards > 1 ? botCores[s % botCores.length] : botCores.join(','), argv, `bot${s}`));
}

const limit = setTimeout(
  () => {
    console.error('timed out: stopping what this run started');
    stopAll();
  },
  (Number(opt.warmup) + Number(opt.measure) + 90) * 1000,
);
await Promise.all([...servers, ...bots].map(exited));
clearTimeout(limit);

const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const result = { name, options: opt, servers: serverOuts.map(read), bots: botOuts.map(read) };
// CPU time in the window that was neither the servers' nor the bots': other programs on this machine
// (and the kernel's own work for the loopback sockets that is charged to no process), in cores
if (result.servers.every(Boolean) && result.bots.every(Boolean)) {
  const wall = result.servers[0].wall;
  const busy = result.servers[0].cores.reduce((x, c) => x + c.busy, 0);
  const ours = result.servers.reduce((x, s) => x + s.cpu.user + s.cpu.system, 0) + result.bots.reduce((x, b) => x + b.cpu, 0);
  result.foreign = (busy - ours) / wall;
}
const file = path.join(outDir, `${name}.json`);
writeFileSync(file, JSON.stringify(result));
for (const f of [...serverOuts, ...botOuts]) rmSync(f, { force: true });
const ok = result.servers.every(Boolean) && result.bots.every(Boolean);
console.log(`${ok ? 'ok' : 'INCOMPLETE'} ${file}`);
process.exit(ok ? 0 : 1);
