// The end-to-end run: one room server (server.mjs) and three scripted clients over real WebSockets
// on this machine, in real time. It prints the server's timeline (every line has the tick) and a
// list of checks at the end.
// Usage: node run.mjs <room bundle from build.mjs> <dir whose node_modules holds ws> [seed]
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { startServer } from './server.mjs';

const [bundle, wsDir, seedArg] = process.argv.slice(2);
if (!bundle || !wsDir) {
  console.error('usage: node run.mjs <room bundle from build.mjs> <dir whose node_modules holds ws> [seed]');
  process.exit(1);
}
const { WebSocket } = createRequire(path.join(path.resolve(wsDir), 'package.json'))('ws');
const GRACE = 8;
const IDLE_MS = 4000;

const server = await startServer({
  bundle: path.resolve(bundle),
  wsDir: path.resolve(wsDir),
  grace: GRACE,
  idleMs: IDLE_MS,
  seed: Number(seedArg ?? 5),
});
const url = `ws://127.0.0.1:${server.port}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** a scripted client: it says hello, keeps what it is told, and can be asked to wait for a message */
function client(name, hello = {}) {
  const ws = new WebSocket(url);
  const got = [];
  const waiting = [];
  let seen = 0;
  const c = {
    name,
    ws,
    got,
    token: null,
    seat: null,
    /** forget what has arrived so far: `until` looks from here on */
    mark() {
      seen = got.length;
    },
    /** the next message of this type (and passing `where`) that `until` has not handed out yet: one already here, or the next to come */
    until(type, where = () => true, ms = 60000) {
      const i = got.findIndex((m, at) => at >= seen && m.type === type && where(m));
      if (i >= 0) {
        seen = i + 1;
        return Promise.resolve(got[i]);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${name}: no "${type}" in ${ms} ms`)), ms);
        waiting.push({ type, where, resolve, timer });
      });
    },
    count: (type) => got.filter((m) => m.type === type).length,
    /** the socket is cut, with no goodbye */
    drop() {
      ws.terminate();
    },
  };
  ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', name, ...hello })));
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data));
    got.push(msg);
    if (msg.type === 'welcome') c.token = msg.token;
    if (msg.type === 'seated' || msg.type === 'reseated') c.seat = msg;
    for (const w of waiting.filter((x) => x.type === msg.type && x.where(msg))) {
      waiting.splice(waiting.indexOf(w), 1);
      clearTimeout(w.timer);
      seen = got.length;
      w.resolve(msg);
    }
  });
  ws.on('error', () => {});
  return c;
}

const checks = [];
const check = (what, ok, detail = '') => checks.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? ` (${detail})` : ''}`);
const by = (roster, side, slot) => roster.find((r) => r.side === side && r.slot === slot).by;

// ---- the creator: the first socket opens the room
const A = client('A (the creator)', { want: { side: 1, slot: 'S' } });
const seatedA = await A.until('seated');
check(
  'the first socket opens the room and is seated at a dead ball',
  seatedA.phase !== 'live' && seatedA.phase !== 'serve',
  `point at "${seatedA.phase}"`,
);

// ---- a second and a third socket join while a point is being played
await sleep(4000);
const B = client('B', { want: { side: -1, slot: 'OH1' } });
await sleep(1500);
const C = client('C', { want: { side: 1, slot: 'OH1' } });
const [seatedB, seatedC] = await Promise.all([B.until('seated'), C.until('seated')]);
check(
  'a new socket is seated at the next dead ball, not at once',
  seatedB.phase === 'dead' || seatedB.phase === 'prepare',
  `B at "${seatedB.phase}", C at "${seatedC.phase}"`,
);

// ---- B's socket is cut in the middle of the next rally
const live = (m) => m.phase === 'live';
C.mark();
await C.until('phase', live);
await sleep(1200);
const tokenB = B.token;
const slotB = B.seat;
C.mark();
B.drop();
const take = await C.until('takeover');
check(
  'a socket closes and a brain has the athlete',
  take.side === slotB.side && take.slot === slotB.slot,
  `tick ${take.tick}, in the middle of "${take.moment}"`,
);
const rosterAfter = await C.until('roster');
check(
  'the roster everyone is sent says so, and keeps the place for them',
  by(rosterAfter.roster, slotB.side, slotB.slot) === 'ai' &&
    rosterAfter.roster.find((r) => r.side === slotB.side && r.slot === slotB.slot).heldForReturn,
);

// ---- B comes back with the token, inside the grace period
await sleep(2500);
const B2 = client('B (back)', { token: tokenB });
const welcomeB2 = await B2.until('welcome');
const reseated = await B2.until('reseated');
check(
  'a socket that returns with its token inside the grace period gets its own athlete back',
  welcomeB2.resumed && reseated.athlete === slotB.athlete,
  `athlete ${reseated.athlete}, at "${reseated.phase}"`,
);

// ---- the creator leaves in the middle of a rally; the others play on
C.mark();
await C.until('phase', live);
await sleep(1000);
const pointsBefore = C.count('point');
const tokenA = A.token;
C.mark();
A.drop();
await C.until('takeover');
await C.until('point');
await C.until('point');
check(
  'the creator leaves and the room and the match go on',
  C.count('point') >= pointsBefore + 2 && C.ws.readyState === 1 && B2.ws.readyState === 1,
  `${C.count('point') - pointsBefore} more points with the creator gone`,
);

// ---- the creator comes back after the grace period: a newcomer now
await sleep(GRACE * 1000 + 1000);
const A2 = client('A (back, late)', { token: tokenA, want: { side: 1, slot: 'S' } });
const welcomeA2 = await A2.until('welcome');
const seatedA2 = await A2.until('seated');
check(
  'a token that returns after the grace period is refused and seated as a newcomer at a dead ball',
  !welcomeA2.resumed && (seatedA2.phase === 'dead' || seatedA2.phase === 'prepare'),
  `seated on ${seatedA2.side === 1 ? 'home' : 'away'} ${seatedA2.slot}`,
);

// ---- everyone goes: the room is closed after the idle timeout
await sleep(2000);
const leftAt = Date.now();
A2.drop();
B2.drop();
C.drop();
const { summary, lines } = await server.done;
const idle = Date.now() - leftAt;
check(
  'a room with no sockets is closed after the idle timeout',
  idle >= IDLE_MS && idle < IDLE_MS + 1500,
  `${idle} ms after the last socket closed`,
);
check(
  'nothing broke on the way',
  summary.problems.length === 0,
  `${summary.points} points, ${summary.ticks} ticks, ${summary.events.length} room events`,
);
// how long after a close was seen the brain had the athlete, in ticks (the close is applied at the next frame: at most two ticks)
const gaps = [];
for (const line of lines) {
  const m = /^\[tick\s+(\d+).*socket closed \(seen at tick (\d+)\).*from tick (\d+)/.exec(line);
  if (m) gaps.push(Number(m[3]) - Number(m[2]));
}
check(
  "a closed socket's athlete is a brain's within one frame of ticks",
  gaps.length > 0 && Math.max(...gaps) <= 3,
  `close seen -> first brain step: ${gaps.join(', ')} ticks`,
);

console.log('\n---- checks');
for (const c of checks) console.log(c);
process.exit(checks.some((c) => c.startsWith('FAIL')) ? 1 : 0);
