// Can a room be put to sleep? Four rooms, each left with no message arriving for a while, then
// asked what it still holds. A room that slept answers from a newly built object: a different
// instance number and no rally in memory.
//
//   node hibernate.mjs <room.node.mjs> <host:port> [idle seconds, default 25]
//
// workerd puts an object to sleep after 10 s with nothing to do, as Cloudflare documents for the
// deployed runtime (Lifecycle of a Durable Object).
import { performance } from 'node:perf_hooks';
import process from 'node:process';

const [bundlePath, host, idle = '25'] = process.argv.slice(2);
if (!bundlePath || !host) {
  console.error('usage: node hibernate.mjs <room.node.mjs> <host:port> [idle seconds]');
  process.exit(1);
}
const { encodeInput, idleIntent, PACKET_SNAPSHOT } = await import(bundlePath);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(switches) {
  const ws = new WebSocket(`ws://${host}/ws?room=sleep-${Date.now()}-${Math.round(performance.now())}&${switches}`);
  ws.binaryType = 'arraybuffer';
  const room = { ws, snapshots: 0, answers: [], closed: null };
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data === 'string') room.answers.push(JSON.parse(ev.data));
    else if (new Uint8Array(ev.data)[0] === PACKET_SNAPSHOT) room.snapshots++;
  });
  ws.addEventListener('close', (ev) => {
    room.closed = ev.code;
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('could not open the socket')));
  });
  return room;
}

async function ask(room) {
  const had = room.answers.length;
  room.ws.send('stats');
  for (let i = 0; i < 100 && room.answers.length === had; i++) await sleep(50);
  const a = room.answers[room.answers.length - 1];
  return a && room.answers.length > had
    ? { instance: a.instance, rallyInMemory: a.roomInMemory, tick: a.loop?.tick ?? null, snapshotsSeen: room.snapshots }
    : { noAnswer: true, closed: room.closed };
}

/** `seconds` of input packets, 60 a second */
async function play(room, seconds) {
  const intent = idleIntent();
  let tick = 0;
  const timer = setInterval(() => {
    tick += 2;
    room.ws.send(encodeInput({ seat: 0, tick, ackTick: 0, intents: [intent] }));
  }, 1000 / 60);
  await sleep(seconds * 1000);
  clearInterval(timer);
}

const cases = [
  ['Hibernation API, nothing driving the loop', 'driver=none&hibernate=1', false],
  ['Hibernation API, loop driven by arriving input packets', 'driver=message&hibernate=1', true],
  ['Hibernation API, loop driven by setInterval', 'driver=interval&period=4&hibernate=1', false],
  ['standard WebSocket, nothing driving the loop', 'driver=none', false],
];

for (const [name, switches, plays] of cases) {
  const room = await open(switches);
  if (plays) await play(room, 3);
  const before = await ask(room);
  await sleep(Number(idle) * 1000);
  const after = await ask(room);
  let resumed = null;
  if (plays) {
    await play(room, 2);
    resumed = await ask(room);
  }
  const slept = before.instance !== after.instance;
  console.log(`${name}\n  before ${idle} s of silence: ${JSON.stringify(before)}\n  after:  ${JSON.stringify(after)}`);
  if (resumed) console.log(`  after 2 s more of input: ${JSON.stringify(resumed)}`);
  console.log(`  => ${slept ? 'the object slept and was built again: the rally in memory is gone' : 'the same object: it did not sleep'}`);
  room.ws.close();
}
process.exit(0);
