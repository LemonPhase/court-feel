// What a client sees when the server goes away, four ways. Two rooms, two bots each, on this machine.
//
//   node shutdown.mjs <scratch dir>
//
//   kill    SIGKILL: the process is gone at once, nothing is said
//   drain   SIGTERM: the server stops taking anyone new, tells its clients, waits a second and closes them
//   freeze  SIGSTOP for three seconds, then SIGCONT: the server says nothing and its sockets stay
//           open, which is what a client sees of a machine or a path that has gone without a word
//
// Only the processes started here are signalled, by their process id.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const scratch = process.argv[2];
const dist = path.join(scratch, 'dist');
const outDir = path.join(scratch, 'out');
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exited = (child) => new Promise((resolve) => (child.exitCode !== null ? resolve() : child.on('exit', resolve)));

/** ask to join as a WebSocket client and say what the server answered (the status line of its reply) */
function tryToJoin(port) {
  return new Promise((resolve) => {
    const req = request({
      port,
      host: '127.0.0.1',
      path: '/?room=0&client=5',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
      },
    });
    req.on('response', (res) => resolve(`HTTP ${res.statusCode}`));
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(`HTTP ${res.statusCode} (joined)`);
    });
    req.on('error', (err) => resolve(`error: ${err.message}`));
    req.end();
  });
}

async function scenario(name, port, act) {
  const botOut = path.join(outDir, `shutdown-${name}.bot.json`);
  rmSync(botOut, { force: true });
  const serverArgs = ['--port', port, '--rooms', 2, '--clients', 2, '--snap', 30, '--warmup', 1, '--measure', 600, '--grace', 1000].map(
    String,
  );
  const server = spawn('taskset', ['-c', '0,1', 'node', path.join(dist, 'server.mjs'), ...serverArgs], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let said = '';
  server.stdout.on('data', (d) => (said += d));
  while (!said.includes('listening') && server.exitCode === null) await sleep(50);
  // taskset replaces itself with node, so this is the server's own process id
  const targets = JSON.stringify([{ port, ports: 1, first: 0, count: 2 }]);
  const bot = spawn('taskset', ['-c', '2,3', 'node', path.join(dist, 'bot.mjs'), '--targets', targets, '--clients', '2', '--out', botOut], {
    stdio: 'inherit',
  });
  await sleep(4000);
  const notes = [];
  const at = await act(server, notes, port);
  await Promise.race([exited(bot), sleep(8000)]);
  if (bot.exitCode === null && bot.pid) process.kill(bot.pid, 'SIGTERM');
  await exited(bot);
  if (server.exitCode === null && server.signalCode === null && server.pid) process.kill(server.pid, 'SIGKILL');
  console.log(`\n${name}`);
  for (const n of notes) console.log(`  ${n}`);
  if (!existsSync(botOut)) {
    console.log('  the bots wrote nothing');
    return;
  }
  const seen = JSON.parse(readFileSync(botOut, 'utf8'));
  for (const e of seen.events.sort((a, b) => a.at - b.at)) {
    const since = e.sinceLast === undefined ? '' : `, ${e.sinceLast.toFixed(0)} ms after its last snapshot`;
    const code = e.code === undefined ? '' : ` code ${e.code}${e.reason ? ` "${e.reason}"` : ''}`;
    console.log(`  ${(e.at - at).toFixed(0).padStart(6)} ms  room ${e.room} client ${e.client}: ${e.what}${code}${since}`);
  }
  rmSync(botOut, { force: true });
}

await scenario('kill (SIGKILL)', 9310, async (server, notes) => {
  const at = Date.now();
  process.kill(server.pid, 'SIGKILL');
  notes.push('     0 ms  SIGKILL sent');
  return at;
});

await scenario('drain (SIGTERM)', 9320, async (server, notes, port) => {
  const at = Date.now();
  process.kill(server.pid, 'SIGTERM');
  notes.push('     0 ms  SIGTERM sent');
  await sleep(300);
  notes.push(`   300 ms  a new client asks to join: ${await tryToJoin(port)}`);
  await exited(server);
  notes.push(`${String(Date.now() - at).padStart(6)} ms  the server process has exited (code ${server.exitCode})`);
  return at;
});

await scenario('freeze (SIGSTOP, then SIGCONT three seconds later)', 9330, async (server, notes) => {
  const at = Date.now();
  process.kill(server.pid, 'SIGSTOP');
  notes.push('     0 ms  SIGSTOP sent: the server says nothing and closes nothing');
  await sleep(3000);
  process.kill(server.pid, 'SIGCONT');
  notes.push(`${String(Date.now() - at).padStart(6)} ms  SIGCONT sent`);
  await sleep(2000);
  process.kill(server.pid, 'SIGKILL');
  notes.push(`${String(Date.now() - at).padStart(6)} ms  SIGKILL sent (the end of the run)`);
  return at;
});
