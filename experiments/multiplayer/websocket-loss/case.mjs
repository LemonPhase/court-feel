// One case, inside a network namespace of its own: `unshare -n node case.mjs '<case as JSON>'`.
// Starts the forwarder (which makes the namespace's one device), the server and the client, waits
// for the client, stops the other two by process id and keeps the namespace's TCP counters.
// The namespace and the device are gone when the last of these processes exits.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const c = JSON.parse(process.argv[2]);
const here = path.dirname(fileURLToPath(import.meta.url));
const out = (suffix) => path.join(c.outDir, `${c.name}.${suffix}`);
const log = fs.openSync(out('log'), 'w');

/** a child of this namespace; resolves when it prints `line`, or at once when no line is waited for */
function start(command, args, env, line) {
  const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', log] });
  const exited = new Promise((resolve) => child.on('exit', resolve));
  const ready = new Promise((resolve, reject) => {
    if (!line) resolve();
    child.stdout.on('data', (d) => {
      fs.writeSync(log, d);
      if (line && d.toString().includes(line)) resolve();
    });
    child.on('exit', (code) => reject(new Error(`${command} ${args[0]} exited with ${code} before it was ready`)));
  });
  return { child, ready, exited };
}

const stop = async (p) => {
  p.child.kill('SIGTERM');
  await p.exited;
};

// The forwarder is one thread that sleeps until the next packet is due: real-time priority is safe
// for it and keeps the path's own timing clean when the machine is busy with other work.
const forwarder = start(
  'chrt',
  [
    ...['-f', '10', 'python3'],
    path.join(here, 'impair.py'),
    ...['--delay-ms', c.rttMs / 2, '--jitter-ms', c.jitterMs, '--reorder', c.reorder, '--loss', c.loss],
    ...['--outage', c.outage, '--hold', c.hold, '--seed', c.seed, '--stats', out('path.json')],
  ].map(String),
  {},
  'ready',
);
await forwarder.ready;

// a case may change a TCP setting: written inside this namespace, it is this namespace's own and goes with it
for (const [name, value] of Object.entries(c.sysctl ?? {})) fs.writeFileSync(`/proc/sys/net/ipv4/${name}`, String(value));

// the congestion control is asked for socket by socket (tcpcc.c): the machine's default stays as it is
const env = { LD_PRELOAD: c.shim, WSL_TCP_CC: c.cc };
const side = { scratch: c.scratch, tls: c.tls };
const server = start('node', [path.join(here, 'server.mjs'), JSON.stringify({ ...side, out: out('server.bin') })], env, 'listening');
await server.ready;
const client = start(
  'node',
  [
    path.join(here, 'client.mjs'),
    JSON.stringify({ ...side, out: out('client.bin'), meta: out('meta.json'), durMs: c.durMs, conns: c.conns }),
  ],
  env,
  null,
);
const code = await client.exited;
await stop(server);

// this namespace's own counters: every TCP socket in it belongs to this case
const counters = {};
for (const file of ['/proc/net/netstat', '/proc/net/snmp']) {
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  for (let i = 0; i < lines.length; i += 2) {
    const names = lines[i].split(' ');
    const values = lines[i + 1].split(' ');
    if (!['TcpExt:', 'Tcp:'].includes(names[0])) continue;
    names.slice(1).forEach((n, j) => (counters[n] = Number(values[j + 1])));
  }
}
const sysctl = {};
for (const n of [
  'tcp_sack',
  'tcp_timestamps',
  'tcp_early_retrans',
  'tcp_recovery',
  'tcp_thin_linear_timeouts',
  'tcp_rto_min_us',
  'tcp_frto',
]) {
  try {
    sysctl[n] = fs.readFileSync(`/proc/sys/net/ipv4/${n}`, 'utf8').trim();
  } catch {
    sysctl[n] = 'absent';
  }
}
// the runner takes this file as the sign that a case is done
if (code === 0) fs.writeFileSync(out('kernel.json'), JSON.stringify({ case: c, counters, sysctl }));
await stop(forwarder);
process.exit(code ?? 1);
