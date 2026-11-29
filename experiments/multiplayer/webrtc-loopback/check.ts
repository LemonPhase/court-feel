/**
 * `node check.ts`: the round-trip checks of the encodings, and of the loopback transport with its
 * impairment. Not part of `npm test`: a spike's own check.
 */
import assert from 'node:assert/strict';
import { COMMAND_KEYS, idleIntent, type Intent, type UserAction } from '../../../src/game/intent.ts';
import {
  ACTIONS,
  ACTION_KINDS,
  CONTACT_BYTES,
  GRADES,
  INTENT_BYTES,
  KEYS,
  decodeContact,
  decodeInput,
  decodeSnapshot,
  encodeContact,
  encodeInput,
  encodeSnapshot,
  inputBytes,
  quantiseIntent,
  snapshotBytes,
  type ContactEvent,
  type Snapshot,
} from './codec.ts';
import { seededRandom } from './impair.ts';
import { loopbackPair } from './transport.ts';

const rand = seededRandom(7);
const flip = (): boolean => rand() < 0.5;
const between = (lo: number, hi: number): number => lo + (hi - lo) * rand();
/** some of a list, in the list's order (the order `readIntent` produces) */
const some = <T>(list: readonly T[]): T[] => list.filter(flip);
const TAU = Math.PI * 2;
/** the distance between two angles, the short way round */
const angleApart = (a: number, b: number): number => Math.abs(((((a - b) % TAU) + TAU + Math.PI) % TAU) - Math.PI);

function randomIntent(): Intent {
  const angle = between(0, TAU);
  const length = rand();
  return {
    moveX: Math.cos(angle) * length,
    moveZ: Math.sin(angle) * length,
    sprint: flip(),
    steering: flip(),
    helped: flip(),
    yaw: between(-10, 10),
    pitch: between(-1.5, 1.5),
    firstPerson: flip(),
    pressed: some<UserAction>(ACTIONS),
    released: some<UserAction>(ACTIONS),
    held: some<UserAction>(ACTIONS),
    keys: some(COMMAND_KEYS),
  };
}

function sameIntent(got: Intent, want: Intent): void {
  assert.ok(Math.abs(got.moveX - want.moveX) <= 0.5 / 127 + 1e-12, 'moveX');
  assert.ok(Math.abs(got.moveZ - want.moveZ) <= 0.5 / 127 + 1e-12, 'moveZ');
  assert.ok(angleApart(got.yaw, want.yaw) <= Math.PI / 65536 + 1e-9, 'yaw');
  assert.ok(Math.abs(got.pitch - want.pitch) <= (Math.PI / 32767) * 0.5 + 1e-9, 'pitch');
  for (const k of ['sprint', 'steering', 'helped', 'firstPerson', 'pressed', 'released', 'held', 'keys'] as const)
    assert.deepEqual(got[k], want[k], k);
}

// ---- the tables are the game's
assert.deepEqual(KEYS, COMMAND_KEYS, 'the key table is COMMAND_KEYS, in its order');

// ---- (a) the input packet
assert.deepEqual(quantiseIntent(idleIntent()), idleIntent(), 'an idle intent survives untouched');
for (let n = 0; n < 2000; n++) {
  const redundancy = n % 9;
  const intents = Array.from({ length: redundancy + 1 }, randomIntent);
  const packet = { seat: n % 6, tick: Math.floor(rand() * 2 ** 32), ackTick: Math.floor(rand() * 2 ** 32), intents };
  const bytes = encodeInput(packet);
  assert.equal(bytes.byteLength, inputBytes(redundancy));
  assert.equal(bytes.byteLength, 11 + INTENT_BYTES * (redundancy + 1));
  const back = decodeInput(bytes);
  assert.equal(back.seat, packet.seat);
  assert.equal(back.tick, packet.tick);
  assert.equal(back.ackTick, packet.ackTick);
  assert.equal(back.intents.length, intents.length);
  back.intents.forEach((got, k) => sameIntent(got, intents[k]));
  // what came back is already on the wire's grid: sending it again changes nothing
  assert.deepEqual(encodeInput(back), bytes);
}

// ---- (b) the contact event: exact
for (let n = 0; n < 2000; n++) {
  const v3 = (): { x: number; y: number; z: number } => ({ x: between(-40, 40), y: between(-40, 40), z: between(-40, 40) });
  const event: ContactEvent = {
    tick: Math.floor(rand() * 2 ** 32),
    athlete: 1 + Math.floor(rand() * 12),
    kind: ACTION_KINDS[n % ACTION_KINDS.length],
    grade: n % 6 === 5 ? null : GRADES[n % 6],
    ball: {
      p: v3(),
      v: v3(),
      w: v3(),
      knuckle: rand(),
      kt: rand() * 3,
      seed: rand() * 1000,
      rest: flip(),
      onTape: flip(),
      rod: (n % 3) - 1,
    },
  };
  const bytes = encodeContact(event);
  assert.equal(bytes.byteLength, CONTACT_BYTES);
  assert.deepEqual(decodeContact(bytes), event);
}

// ---- (c) the snapshot: within its grid, and stable once on it
function randomSnapshot(acting: number): Snapshot {
  return {
    tick: Math.floor(rand() * 2 ** 32),
    ackTick: Math.floor(rand() * 2 ** 32),
    athletes: Array.from({ length: 12 }, (_, n) => ({
      id: n + 1,
      x: between(-12, 12),
      y: between(0, 1.2),
      z: between(-16, 16),
      vx: between(-8, 8),
      vy: between(-5, 5),
      vz: between(-8, 8),
      yaw: between(-Math.PI, Math.PI),
      state: (['ground', 'load', 'air', 'land', 'dive'] as const)[n % 5],
      airIntent: (['attack', 'block', 'set', 'neutral'] as const)[n % 4],
      stateTicks: Math.floor(rand() * 256),
      airTicks: Math.floor(rand() * 256),
      loadTicks: Math.floor(rand() * 256),
      splitTicks: Math.floor(rand() * 256),
      jumpH: between(0, 1.2),
      landImpact: rand(),
      sprint: rand(),
      low: rand(),
      alert: rand(),
      reachX: between(-0.6, 0.6),
      action:
        n < acting
          ? {
              kind: ACTION_KINDS[n % ACTION_KINDS.length],
              grade: n % 6 === 5 ? null : GRADES[n % 6],
              held: flip(),
              resolved: flip(),
              tip: flip(),
              push: flip(),
              miss: flip(),
              absorbing: flip(),
              leftHand: flip(),
              age: Math.floor(rand() * 600),
              contactIn: Math.floor(between(-100, 100)),
              contact: { x: between(-5, 5), y: between(0, 3.6), z: between(-9, 9) },
              charge: rand(),
              press: rand(),
            }
          : null,
    })),
    ball: {
      p: { x: between(-12, 12), y: between(0, 12), z: between(-16, 16) },
      v: { x: between(-30, 30), y: between(-30, 30), z: between(-35, 35) },
      w: { x: between(-80, 80), y: between(-80, 80), z: between(-80, 80) },
      knuckle: rand(),
      floatTicks: Math.floor(rand() * 400),
      rest: flip(),
      onTape: flip(),
      rod: Math.floor(rand() * 3) - 1,
      tape: [between(-0.1, 0.1), between(-0.1, 0.1), between(-3, 3), between(-3, 3)],
    },
  };
}

assert.equal(snapshotBytes(12, 0), 352);
assert.equal(snapshotBytes(12, 12), 520);
for (let n = 0; n < 500; n++) {
  const acting = n % 13;
  const snap = randomSnapshot(acting);
  const bytes = encodeSnapshot(snap);
  assert.equal(bytes.byteLength, snapshotBytes(12, acting));
  const back = decodeSnapshot(bytes);
  assert.equal(back.tick, snap.tick);
  back.athletes.forEach((got, k) => {
    const want = snap.athletes[k];
    assert.ok(Math.abs(got.x - want.x) <= 0.0005 + 1e-9 && Math.abs(got.vz - want.vz) <= 0.0005 + 1e-9, 'feet and speed to the millimetre');
    assert.ok(angleApart(got.yaw, want.yaw) <= Math.PI / 65536 + 1e-9, 'yaw');
    assert.equal(got.state, want.state);
    assert.equal(got.action?.kind, want.action?.kind);
    assert.equal(got.action?.grade, want.action?.grade);
    assert.equal(got.action?.contactIn, want.action?.contactIn);
  });
  assert.ok(Math.abs(back.ball.p.z - snap.ball.p.z) < 1e-5 && Math.abs(back.ball.w.x - snap.ball.w.x) <= 0.005 + 1e-9, 'the ball');
  assert.equal(back.ball.rod, snap.ball.rod);
  assert.deepEqual(encodeSnapshot(back), bytes);
}

// ---- the loopback transport: both kinds of send, the round trip, and the impairment on a clock of the test's own
{
  let now = 0;
  const [a, b] = loopbackPair(() => now);
  const datagrams: number[] = [];
  const events: number[] = [];
  b.onDatagram = (bytes) => datagrams.push(bytes[1]);
  b.onEvent = (bytes) => events.push(bytes[1]);
  assert.ok(a.sendDatagram(Uint8Array.of(1, 42)));
  a.sendEvent(Uint8Array.of(2, 43));
  assert.deepEqual([datagrams, events], [[42], [43]], 'unimpaired, both arrive at once');
  assert.throws(() => a.sendDatagram(Uint8Array.of(0xfe)), "the top two type bytes are the transport's");

  // 50 ms each way, no loss: nothing before its time, everything after, and a round trip of 100 ms
  a.impair({ delayMs: 50, jitterMs: 0, loss: 0 }, false);
  b.impair({ delayMs: 50, jitterMs: 0, loss: 0 }, false);
  a.sendDatagram(Uint8Array.of(1, 44));
  a.ping();
  for (now = 1; now <= 120; now++) {
    a.poll(now);
    b.poll(now);
    if (now === 49) assert.equal(datagrams.length, 1, 'not before 50 ms');
    if (now === 50) assert.equal(datagrams.length, 2, 'at 50 ms');
  }
  assert.equal(a.rttMs, 100);

  // 20% loss, +-30 ms of jitter: about a fifth never arrive, the rest arrive once each, some out of order
  datagrams.length = 0;
  const order: number[] = [];
  b.onDatagram = (bytes) => order.push(new DataView(bytes.buffer).getUint32(1, true));
  b.impair({ delayMs: 50, jitterMs: 30, loss: 0.2, seed: 3 }, false);
  for (let n = 0; n < 20000; n++) {
    now += 8;
    const bytes = new Uint8Array(5);
    bytes[0] = 1;
    new DataView(bytes.buffer).setUint32(1, n, true);
    a.sendDatagram(bytes);
    b.poll(now);
  }
  b.poll(now + 1000);
  assert.equal(new Set(order).size, order.length, 'nothing arrives twice');
  assert.ok(Math.abs(order.length / 20000 - 0.8) < 0.01, `about 80% arrive (${order.length})`);
  assert.ok(
    order.some((n, k) => k > 0 && n < order[k - 1]),
    'jitter wider than the send gap reorders',
  );

  // bursts: the same share lost overall, in runs of about four
  const lost: boolean[] = [];
  b.impair({ delayMs: 0, jitterMs: 0, loss: 0.1, burst: 4, seed: 5 }, false);
  order.length = 0;
  for (let n = 0; n < 200000; n++) {
    const before = order.length;
    a.sendDatagram(Uint8Array.of(1, 0, 0, 0, 0));
    b.poll(now);
    lost.push(order.length === before);
  }
  const runs = lost.reduce((r, l, k) => r + (l && !lost[k - 1] ? 1 : 0), 0);
  const share = lost.filter(Boolean).length / lost.length;
  assert.ok(Math.abs(share - 0.1) < 0.01, `about 10% lost in bursts (${share})`);
  assert.ok(Math.abs(lost.filter(Boolean).length / runs - 4) < 0.3, 'in runs of about four');

  a.close();
  assert.equal(b.state, 'closed', 'closing one end closes the other');
  assert.equal(a.sendDatagram(Uint8Array.of(1)), false, 'a closed link sends nothing');
}

console.log('check: input, contact and snapshot round trips, and the loopback transport with its impairment: ok');
