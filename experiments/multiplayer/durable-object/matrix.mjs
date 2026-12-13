// Plays the same room through every way of driving its loop, one after another, in workerd and in
// Node, and writes one JSON file a case (client.mjs does the measuring).
//
//   node matrix.mjs <room.node.mjs> <out dir> <seconds> <workerd host:port> <workerd pid> <node host:port> <node pid> [only]
//
// `only`: a word a case's name must contain, to run a part of the list.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [bundle, out, seconds, wdHost, wdPid, nodeHost, nodePid, only = ''] = process.argv.slice(2);
if (!nodePid) {
  console.error(
    'usage: node matrix.mjs <room.node.mjs> <out dir> <seconds> <workerd host:port> <workerd pid> <node host:port> <node pid> [only]',
  );
  process.exit(1);
}
mkdirSync(out, { recursive: true });

/** name, where, the link's switches, and the client's (60 input packets a second unless it says otherwise) */
const cases = [
  // the same driver in each runtime, one straight after the other, so both see the same machine
  ['node-interval-1', 'node', 'driver=interval&period=1', []],
  ['workerd-interval-1', 'workerd', 'driver=interval&period=1', []],
  ['node-timeout-1', 'node', 'driver=timeout&period=1', []],
  ['workerd-timeout-1', 'workerd', 'driver=timeout&period=1', []],
  ['node-interval-4', 'node', 'driver=interval&period=4', []],
  ['workerd-interval-4', 'workerd', 'driver=interval&period=4', []],
  ['node-interval-8', 'node', 'driver=interval&period=8', []],
  ['workerd-interval-8', 'workerd', 'driver=interval&period=8', []],
  ['node-message-60', 'node', 'driver=message', ['--inputs', '60']],
  ['workerd-message-60', 'workerd', 'driver=message', ['--inputs', '60']],
  ['node-message-120', 'node', 'driver=message', ['--inputs', '120']],
  ['workerd-message-120', 'workerd', 'driver=message', ['--inputs', '120']],
  // one tick a wake and no clock: what a loop is left with if it cannot tell how late it is
  ['workerd-interval-8-count', 'workerd', 'driver=interval&period=8&pace=count', []],
  ['workerd-timeout-4', 'workerd', 'driver=timeout&period=4', []],
  ['workerd-alarm-1', 'workerd', 'driver=alarm&period=1', []],
  ['workerd-alarm-8', 'workerd', 'driver=alarm&period=8', []],
  // the socket accepted with the Hibernation API while a timer keeps the loop going
  ['workerd-interval-1-hibernation-api', 'workerd', 'driver=interval&period=1&hibernate=1', []],
  // snapshots at 20 a second instead of 30
  ['workerd-interval-1-snap-20', 'workerd', 'driver=interval&period=1&snap=20', []],
];

for (const [name, where, switches, flags] of cases) {
  if (!name.includes(only)) continue;
  const [host, pid] = where === 'node' ? [nodeHost, nodePid] : [wdHost, wdPid];
  const url = `ws://${host}/ws?room=${name}-${Date.now()}&${switches}`;
  const args = [
    path.join(here, 'client.mjs'),
    bundle,
    url,
    '--seconds',
    seconds,
    '--pid',
    pid,
    '--label',
    name,
    '--out',
    path.join(out, `${name}.json`),
    ...flags,
  ];
  try {
    process.stdout.write(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  } catch (err) {
    console.log(`${name}: FAILED ${err.message.split('\n')[0]}`);
  }
}
