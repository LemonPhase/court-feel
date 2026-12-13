// Several rooms at once for several minutes: every room gets its own clients (client.mjs), and
// once a minute the server's memory is read: its process from /proc, and for workerd the Worker
// isolate's JavaScript heap from the inspector (heap.mjs), which is what the 128 MB limit counts.
//
//   node soak.mjs <room.node.mjs> <host:port> <server pid> <out dir> [--minutes 6] [--rooms 4] [--clients 2]
//                 [--switches driver=interval&period=1] [--inspector 9230 | --node]
//
//   --node   the server is node-server.mjs: its heap is asked from the server itself (/stats)
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [bundle, host, pid, out, ...rest] = process.argv.slice(2);
if (!out) {
  console.error('usage: node soak.mjs <room.node.mjs> <host:port> <server pid> <out dir> [--minutes 6] [--rooms 4] [--clients 2] ...');
  process.exit(1);
}
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i < 0 ? fallback : rest[i + 1];
};
const minutes = Number(flag('minutes', 6));
const rooms = Number(flag('rooms', 4));
const clients = Number(flag('clients', 2));
const switches = flag('switches', 'driver=interval&period=1');
const inspector = flag('inspector', '9230');
const isNode = rest.includes('--node');
fs.mkdirSync(out, { recursive: true });

const stamp = Date.now();
const names = Array.from({ length: rooms }, (_, r) => `soak-${stamp}-${r}`);

async function memory() {
  const rss = Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) / 1024;
  let heap;
  if (isNode) {
    const s = await (await fetch(`http://${host}/stats?room=${names[0]}`)).json();
    heap = { usedMiB: s.heapUsedMiB ?? Number((s.process.heapUsed / 2 ** 20).toFixed(1)) };
  } else {
    const run = (args) =>
      JSON.parse(execFileSync(process.execPath, [path.join(here, 'heap.mjs'), inspector, ...args], { encoding: 'utf8' }));
    const asIs = run([]);
    heap = { usedMiB: asIs.usedMiB, totalMiB: asIs.totalMiB };
  }
  return { rssMiB: Number(rss.toFixed(1)), ...heap };
}

console.log(`before any room: ${JSON.stringify(await memory())}`);
const done = [];
for (const [r, name] of names.entries()) {
  for (let c = 0; c < clients; c++) {
    const args = [path.join(here, 'client.mjs'), bundle, `ws://${host}/ws?room=${name}&${switches}`];
    args.push('--seconds', String(minutes * 60), '--label', `room ${r} client ${c}`, '--out', path.join(out, `room${r}-client${c}.json`));
    if (r === 0 && c === 0) args.push('--pid', pid);
    done.push(new Promise((resolve) => execFile(process.execPath, args, (_err, stdout) => resolve(stdout.trim()))));
  }
}
for (let m = 1; m <= minutes; m++) {
  await new Promise((resolve) => setTimeout(resolve, 60_000 - (m === minutes ? 5000 : 0)));
  console.log(`minute ${m}, ${rooms} rooms, ${rooms * clients} sockets: ${JSON.stringify(await memory())}`);
  if (m === minutes && !isNode) {
    // what the rooms hold, as against what they have allocated and not yet had collected
    const held = execFileSync(process.execPath, [path.join(here, 'heap.mjs'), inspector, '--gc'], { encoding: 'utf8' });
    console.log(`  the same moment, garbage collected first: ${held.trim()}`);
  }
}
for (const line of await Promise.all(done)) console.log(line);
if (!isNode) {
  const gc = JSON.parse(execFileSync(process.execPath, [path.join(here, 'heap.mjs'), inspector, '--gc'], { encoding: 'utf8' }));
  console.log(`after the rooms closed, garbage collected: ${JSON.stringify(gc)}`);
}
