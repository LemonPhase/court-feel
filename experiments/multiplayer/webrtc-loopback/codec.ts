/**
 * Compact binary encodings for what a shared session would put on the wire (a transport spike, not
 * game code). Little-endian throughout. The first byte of every packet is its type; 0xFE and 0xFF
 * are the transport's own (ping and pong, transport.ts).
 *
 * (a) `encodeInput`: the latest intent plus the previous N, stamped with a tick (unreliable channel)
 * (b) `encodeContact`: one contact and the ball it leaves (reliable channel)
 * (c) `encodeSnapshot`: twelve athletes' poses and the ball, for presentation (unreliable channel)
 *
 * The types come from the game so the tables below cannot drift from it without a type error.
 */
import type { Intent, UserAction } from '../../../src/game/intent.ts';
import type { ActionKind, AState, Grade } from '../../../src/game/athlete.ts';
import type { BallState } from '../../../src/physics/ball.ts';

export const PACKET_INPUT = 1;
export const PACKET_CONTACT = 2;
export const PACKET_SNAPSHOT = 3;

const TAU = Math.PI * 2;

/** a list that must name every member of the union `T`, in wire order */
const wireOrder =
  <T>() =>
  <const A extends readonly T[]>(list: A & ([T] extends [A[number]] ? unknown : never)): A =>
    list;

/** wire order of the buttons. Decoding lists them in this order, which is the order `readIntent` produces */
export const ACTIONS = wireOrder<UserAction>()(['jump', 'attack', 'block', 'set', 'pass', 'toss']);
/** wire order of the command keys: `COMMAND_KEYS` of src/game/intent.ts (check.ts holds the two equal) */
export const KEYS: readonly string[] = [
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'KeyB',
  'KeyG',
  'KeyH',
  'KeyN',
  'KeyF',
  'KeyT',
];
export const ACTION_KINDS = wireOrder<ActionKind>()(['swing', 'windup', 'block', 'pass', 'set', 'toss', 'serve']);
export const GRADES = wireOrder<Grade>()(['Perfect', 'Good', 'Early', 'Late', 'Miss']);
export const ASTATES = wireOrder<AState>()(['ground', 'load', 'air', 'land', 'dive']);
export const AIR_INTENTS = ['attack', 'block', 'set', 'neutral'] as const;

// ---------------------------------------------------------------------------------------------
// quantisers

const clampInt = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(x)));
/** an angle as 16 bits of a full turn (0.0055 degrees a step) */
const angleToU16 = (a: number): number => Math.round(((((a % TAU) + TAU) % TAU) / TAU) * 65536) & 0xffff;
/** back to -pi..pi */
const u16ToAngle = (q: number): number => {
  const a = (q / 65536) * TAU;
  return a >= Math.PI ? a - TAU : a;
};
const unit8 = (x: number): number => clampInt(x * 255, 0, 255);

function mask<T>(table: readonly T[], list: readonly T[]): number {
  let m = 0;
  for (const item of list) {
    const bit = table.indexOf(item);
    if (bit < 0) throw new Error(`not on the wire: ${String(item)}`);
    m |= 1 << bit;
  }
  return m;
}

function unmask<T>(table: readonly T[], m: number): T[] {
  const out: T[] = [];
  for (let bit = 0; bit < table.length; bit++) if (m & (1 << bit)) out.push(table[bit]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// (a) the input packet

/**
 * One intent, 11 bytes:
 *
 *   0  i8   moveX * 127
 *   1  i8   moveZ * 127
 *   2  u16  yaw, 65536 steps a turn
 *   4  i16  pitch, 32767 = pi
 *   6  u24  bits 0-5 pressed, 6-11 released, 12-17 held (jump attack block set pass toss),
 *           18 sprint, 19 steering, 20 helped, 21 firstPerson
 *   9  u16  command keys, one bit each (Digit1-9, B, G, H, N, F, T)
 */
export const INTENT_BYTES = 11;

export function writeIntent(v: DataView, o: number, i: Intent): void {
  v.setInt8(o, clampInt(i.moveX * 127, -127, 127));
  v.setInt8(o + 1, clampInt(i.moveZ * 127, -127, 127));
  v.setUint16(o + 2, angleToU16(i.yaw), true);
  v.setInt16(o + 4, clampInt((i.pitch / Math.PI) * 32767, -32767, 32767), true);
  const bits =
    mask(ACTIONS, i.pressed) |
    (mask(ACTIONS, i.released) << 6) |
    (mask(ACTIONS, i.held) << 12) |
    (Number(i.sprint) << 18) |
    (Number(i.steering) << 19) |
    (Number(i.helped) << 20) |
    (Number(i.firstPerson) << 21);
  v.setUint16(o + 6, bits & 0xffff, true);
  v.setUint8(o + 8, bits >>> 16);
  v.setUint16(o + 9, mask(KEYS, i.keys), true);
}

export function readIntent(v: DataView, o: number): Intent {
  const bits = v.getUint16(o + 6, true) | (v.getUint8(o + 8) << 16);
  return {
    moveX: v.getInt8(o) / 127,
    moveZ: v.getInt8(o + 1) / 127,
    yaw: u16ToAngle(v.getUint16(o + 2, true)),
    pitch: (v.getInt16(o + 4, true) / 32767) * Math.PI,
    pressed: unmask(ACTIONS, bits & 63),
    released: unmask(ACTIONS, (bits >>> 6) & 63),
    held: unmask(ACTIONS, (bits >>> 12) & 63),
    sprint: !!(bits & (1 << 18)),
    steering: !!(bits & (1 << 19)),
    helped: !!(bits & (1 << 20)),
    firstPerson: !!(bits & (1 << 21)),
    keys: unmask(KEYS, v.getUint16(o + 9, true)),
  };
}

/** what an intent becomes on the wire and back: a guest should predict with this, so it and the host act on the same numbers */
export function quantiseIntent(i: Intent): Intent {
  const v = new DataView(new ArrayBuffer(INTENT_BYTES));
  writeIntent(v, 0, i);
  return readIntent(v, 0);
}

export interface InputPacket {
  /** the seat these intents are for (`Seat.id`) */
  seat: number;
  /** the tick of the newest intent */
  tick: number;
  /** the newest snapshot tick this guest has seen, so the host knows what it may build on */
  ackTick: number;
  /** newest first: `intents[k]` is for tick `tick - k`. Length 1 + N, N the redundancy */
  intents: Intent[];
}

/**
 * The input packet, 11 + 11 * (1 + N) bytes:
 *
 *   0  u8   type (1)
 *   1  u8   seat
 *   2  u32  tick of the newest intent
 *   6  u32  ackTick
 *  10  u8   count (1 + N)
 *  11  count intents, newest first
 */
export const INPUT_HEADER_BYTES = 11;
export const inputBytes = (redundancy: number): number => INPUT_HEADER_BYTES + INTENT_BYTES * (1 + redundancy);

/** `tail` leaves room after the packet (this spike's measurements put a send time there) */
export function encodeInput(p: InputPacket, tail = 0): Uint8Array {
  const out = new Uint8Array(inputBytes(p.intents.length - 1) + tail);
  const v = new DataView(out.buffer);
  v.setUint8(0, PACKET_INPUT);
  v.setUint8(1, p.seat);
  v.setUint32(2, p.tick, true);
  v.setUint32(6, p.ackTick, true);
  v.setUint8(10, p.intents.length);
  for (let k = 0; k < p.intents.length; k++) writeIntent(v, INPUT_HEADER_BYTES + k * INTENT_BYTES, p.intents[k]);
  return out;
}

export function decodeInput(bytes: Uint8Array): InputPacket {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== PACKET_INPUT) throw new Error('not an input packet');
  const count = v.getUint8(10);
  const intents: Intent[] = [];
  for (let k = 0; k < count; k++) intents.push(readIntent(v, INPUT_HEADER_BYTES + k * INTENT_BYTES));
  return { seat: v.getUint8(1), tick: v.getUint32(2, true), ackTick: v.getUint32(6, true), intents };
}

/** the header alone: the tick of the newest intent and how many the packet carries (the loss experiments need no more) */
export function peekInput(bytes: Uint8Array): { tick: number; count: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { tick: v.getUint32(2, true), count: v.getUint8(10) };
}

// ---------------------------------------------------------------------------------------------
// (b) the contact event

/** the part of `BallState` a touch sets. The net's top and the antennae are not here: a hand does not move them, and they ride in the snapshot */
export type BallCore = Pick<BallState, 'p' | 'v' | 'w' | 'knuckle' | 'kt' | 'seed' | 'rest' | 'rod' | 'onTape'>;

export interface ContactEvent {
  tick: number;
  /** `Athlete.id` */
  athlete: number;
  kind: ActionKind;
  grade: Grade | null;
  ball: BallCore;
}

/**
 * The contact event, 105 bytes. The ball is sent as doubles so a guest starts the new flight from
 * the host's numbers exactly: it is a few events a second on the reliable channel, so the 48 bytes
 * that floats would save buy nothing.
 *
 *   0  u8      type (2)
 *   1  u32     tick
 *   5  u8      athlete id
 *   6  u8      kind (swing windup block pass set toss serve)
 *   7  u8      grade (0 none, then Perfect Good Early Late Miss)
 *   8  f64 x9  ball p, v, w
 *  80  f64 x3  knuckle, kt, seed
 * 104  u8      bit 0 rest, bit 1 onTape, bits 2-3 rod + 1
 */
export const CONTACT_BYTES = 105;

export function encodeContact(e: ContactEvent): Uint8Array {
  const out = new Uint8Array(CONTACT_BYTES);
  const v = new DataView(out.buffer);
  v.setUint8(0, PACKET_CONTACT);
  v.setUint32(1, e.tick, true);
  v.setUint8(5, e.athlete);
  v.setUint8(6, ACTION_KINDS.indexOf(e.kind));
  v.setUint8(7, e.grade === null ? 0 : GRADES.indexOf(e.grade) + 1);
  const b = e.ball;
  const nums = [b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z, b.knuckle, b.kt, b.seed];
  nums.forEach((n, k) => v.setFloat64(8 + k * 8, n, true));
  v.setUint8(104, Number(b.rest) | (Number(b.onTape) << 1) | ((b.rod + 1) << 2));
  return out;
}

export function decodeContact(bytes: Uint8Array): ContactEvent {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== PACKET_CONTACT) throw new Error('not a contact event');
  const f = (k: number): number => v.getFloat64(8 + k * 8, true);
  const grade = v.getUint8(7);
  const flags = v.getUint8(104);
  return {
    tick: v.getUint32(1, true),
    athlete: v.getUint8(5),
    kind: ACTION_KINDS[v.getUint8(6)],
    grade: grade === 0 ? null : GRADES[grade - 1],
    ball: {
      p: { x: f(0), y: f(1), z: f(2) },
      v: { x: f(3), y: f(4), z: f(5) },
      w: { x: f(6), y: f(7), z: f(8) },
      knuckle: f(9),
      kt: f(10),
      seed: f(11),
      rest: !!(flags & 1),
      onTape: !!(flags & 2),
      rod: ((flags >>> 2) & 3) - 1,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// (c) the pose snapshot (a field list with a working encoder, so the traffic test sends its real size)

/** an action as the animator needs it, times as ticks from the snapshot's own tick */
export interface ActionPose {
  kind: ActionKind;
  grade: Grade | null;
  held: boolean;
  resolved: boolean;
  tip: boolean;
  push: boolean;
  miss: boolean;
  absorbing: boolean;
  leftHand: boolean;
  /** ticks since the action began (`time - t0`), up to 65535 */
  age: number;
  /** ticks until the scheduled contact (`contactT - time`), negative once past */
  contactIn: number;
  /** where the hand should meet the ball (m) */
  contact: { x: number; y: number; z: number };
  /** 0..1 */
  charge: number;
  /** 0..1, a block's press */
  press: number;
}

/** where an athlete is and what they are doing: what `athleteView` reads to draw one */
export interface AthletePose {
  id: number;
  /** feet (m) and velocity (m/s) */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  state: AState;
  airIntent: (typeof AIR_INTENTS)[number];
  /** ticks in this state, up to 255 */
  stateTicks: number;
  /** ticks since take-off, up to 255 */
  airTicks: number;
  /** ticks into the plant, up to 255 */
  loadTicks: number;
  /** ticks since the last split step, up to 255 */
  splitTicks: number;
  /** this jump's planned height (m) */
  jumpH: number;
  /** 0..1 each */
  landImpact: number;
  sprint: number;
  low: number;
  alert: number;
  /** a block's sideways reach (m) */
  reachX: number;
  action: ActionPose | null;
}

export interface SnapshotBall {
  p: { x: number; y: number; z: number };
  v: { x: number; y: number; z: number };
  w: { x: number; y: number; z: number };
  knuckle: number;
  /** ticks since the float's hit, up to 65535 */
  floatTicks: number;
  rest: boolean;
  onTape: boolean;
  rod: number;
  /** the net's top: `tapeY`, `tapeZ` (m), `tapeVy`, `tapeVz` (m/s) */
  tape: [number, number, number, number];
}

export interface Snapshot {
  tick: number;
  /** the newest input tick of the receiving guest that the host has acted on (per link) */
  ackTick: number;
  athletes: AthletePose[];
  ball: SnapshotBall;
}

/**
 * The snapshot: 10 bytes of header, 25 for each athlete (39 while they act), 42 for the ball.
 * Twelve athletes: 352 bytes with nobody acting, 520 with everybody.
 *
 * header   0  u8   type (3)
 *          1  u32  tick
 *          5  u32  ackTick
 *          9  u8   athletes
 *
 * athlete  0  u8      id
 *          1  i16 x3  feet, mm
 *          7  i16 x3  velocity, mm/s
 *         13  u16     yaw
 *         15  u8      bits 0-2 state, 3-4 airIntent, 7 has an action
 *         16  u8 x4   stateTicks, airTicks, loadTicks, splitTicks
 *         20  u8      jumpH, cm
 *         21  u8 x3   landImpact, sprint, bits 0-3 low and 4-7 alert
 *         24  i8      reachX, cm
 * action   0  u8      bits 0-2 kind, 3-5 grade, 6 held, 7 resolved
 *          1  u8      bit 0 tip, 1 push, 2 miss, 3 absorbing, 4 leftHand
 *          2  u16     age, ticks
 *          4  i16     contactIn, ticks
 *          6  i16 x3  contact point, mm
 *         12  u8 x2   charge, press
 *
 * ball     0  f32 x3  p
 *         12  f32 x3  v
 *         24  i16 x3  w, 0.01 rad/s
 *         30  u8      knuckle
 *         31  u16     floatTicks
 *         33  u8      bit 0 rest, 1 onTape, 2-3 rod + 1
 *         34  i16 x4  tape, 0.1 mm and 1 mm/s
 */
export const SNAPSHOT_HEADER_BYTES = 10;
export const ATHLETE_BYTES = 25;
export const ACTION_BYTES = 14;
export const SNAPSHOT_BALL_BYTES = 42;
export const snapshotBytes = (athletes: number, acting: number): number =>
  SNAPSHOT_HEADER_BYTES + athletes * ATHLETE_BYTES + acting * ACTION_BYTES + SNAPSHOT_BALL_BYTES;

const i16 = (x: number): number => clampInt(x, -32768, 32767);

export function encodeSnapshot(s: Snapshot, tail = 0): Uint8Array {
  const acting = s.athletes.filter((a) => a.action).length;
  const out = new Uint8Array(snapshotBytes(s.athletes.length, acting) + tail);
  const v = new DataView(out.buffer);
  v.setUint8(0, PACKET_SNAPSHOT);
  v.setUint32(1, s.tick, true);
  v.setUint32(5, s.ackTick, true);
  v.setUint8(9, s.athletes.length);
  let o = SNAPSHOT_HEADER_BYTES;
  for (const a of s.athletes) {
    v.setUint8(o, a.id);
    [a.x, a.y, a.z, a.vx, a.vy, a.vz].forEach((n, k) => v.setInt16(o + 1 + k * 2, i16(n * 1000), true));
    v.setUint16(o + 13, angleToU16(a.yaw), true);
    v.setUint8(o + 15, ASTATES.indexOf(a.state) | (AIR_INTENTS.indexOf(a.airIntent) << 3) | (a.action ? 128 : 0));
    [a.stateTicks, a.airTicks, a.loadTicks, a.splitTicks].forEach((n, k) => v.setUint8(o + 16 + k, clampInt(n, 0, 255)));
    v.setUint8(o + 20, clampInt(a.jumpH * 100, 0, 255));
    v.setUint8(o + 21, unit8(a.landImpact));
    v.setUint8(o + 22, unit8(a.sprint));
    v.setUint8(o + 23, clampInt(a.low * 15, 0, 15) | (clampInt(a.alert * 15, 0, 15) << 4));
    v.setInt8(o + 24, clampInt(a.reachX * 100, -127, 127));
    o += ATHLETE_BYTES;
    const act = a.action;
    if (!act) continue;
    const grade = act.grade === null ? 0 : GRADES.indexOf(act.grade) + 1;
    v.setUint8(o, ACTION_KINDS.indexOf(act.kind) | (grade << 3) | (Number(act.held) << 6) | (Number(act.resolved) << 7));
    v.setUint8(
      o + 1,
      Number(act.tip) | (Number(act.push) << 1) | (Number(act.miss) << 2) | (Number(act.absorbing) << 3) | (Number(act.leftHand) << 4),
    );
    v.setUint16(o + 2, clampInt(act.age, 0, 65535), true);
    v.setInt16(o + 4, i16(act.contactIn), true);
    [act.contact.x, act.contact.y, act.contact.z].forEach((n, k) => v.setInt16(o + 6 + k * 2, i16(n * 1000), true));
    v.setUint8(o + 12, unit8(act.charge));
    v.setUint8(o + 13, unit8(act.press));
    o += ACTION_BYTES;
  }
  const b = s.ball;
  [b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z].forEach((n, k) => v.setFloat32(o + k * 4, n, true));
  [b.w.x, b.w.y, b.w.z].forEach((n, k) => v.setInt16(o + 24 + k * 2, i16(n * 100), true));
  v.setUint8(o + 30, unit8(b.knuckle));
  v.setUint16(o + 31, clampInt(b.floatTicks, 0, 65535), true);
  v.setUint8(o + 33, Number(b.rest) | (Number(b.onTape) << 1) | ((b.rod + 1) << 2));
  [b.tape[0] * 10000, b.tape[1] * 10000, b.tape[2] * 1000, b.tape[3] * 1000].forEach((n, k) => v.setInt16(o + 34 + k * 2, i16(n), true));
  return out;
}

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== PACKET_SNAPSHOT) throw new Error('not a snapshot');
  const count = v.getUint8(9);
  const athletes: AthletePose[] = [];
  let o = SNAPSHOT_HEADER_BYTES;
  for (let n = 0; n < count; n++) {
    const m = (k: number): number => v.getInt16(o + 1 + k * 2, true) / 1000;
    const bits = v.getUint8(o + 15);
    const lowAlert = v.getUint8(o + 23);
    const a: AthletePose = {
      id: v.getUint8(o),
      x: m(0),
      y: m(1),
      z: m(2),
      vx: m(3),
      vy: m(4),
      vz: m(5),
      yaw: u16ToAngle(v.getUint16(o + 13, true)),
      state: ASTATES[bits & 7],
      airIntent: AIR_INTENTS[(bits >>> 3) & 3],
      stateTicks: v.getUint8(o + 16),
      airTicks: v.getUint8(o + 17),
      loadTicks: v.getUint8(o + 18),
      splitTicks: v.getUint8(o + 19),
      jumpH: v.getUint8(o + 20) / 100,
      landImpact: v.getUint8(o + 21) / 255,
      sprint: v.getUint8(o + 22) / 255,
      low: (lowAlert & 15) / 15,
      alert: (lowAlert >>> 4) / 15,
      reachX: v.getInt8(o + 24) / 100,
      action: null,
    };
    o += ATHLETE_BYTES;
    if (bits & 128) {
      const k = v.getUint8(o);
      const f = v.getUint8(o + 1);
      const grade = (k >>> 3) & 7;
      a.action = {
        kind: ACTION_KINDS[k & 7],
        grade: grade === 0 ? null : GRADES[grade - 1],
        held: !!(k & 64),
        resolved: !!(k & 128),
        tip: !!(f & 1),
        push: !!(f & 2),
        miss: !!(f & 4),
        absorbing: !!(f & 8),
        leftHand: !!(f & 16),
        age: v.getUint16(o + 2, true),
        contactIn: v.getInt16(o + 4, true),
        contact: { x: v.getInt16(o + 6, true) / 1000, y: v.getInt16(o + 8, true) / 1000, z: v.getInt16(o + 10, true) / 1000 },
        charge: v.getUint8(o + 12) / 255,
        press: v.getUint8(o + 13) / 255,
      };
      o += ACTION_BYTES;
    }
    athletes.push(a);
  }
  const f = (k: number): number => v.getFloat32(o + k * 4, true);
  const w = (k: number): number => v.getInt16(o + 24 + k * 2, true) / 100;
  const flags = v.getUint8(o + 33);
  const t = (k: number, scale: number): number => v.getInt16(o + 34 + k * 2, true) / scale;
  return {
    tick: v.getUint32(1, true),
    ackTick: v.getUint32(5, true),
    athletes,
    ball: {
      p: { x: f(0), y: f(1), z: f(2) },
      v: { x: f(3), y: f(4), z: f(5) },
      w: { x: w(0), y: w(1), z: w(2) },
      knuckle: v.getUint8(o + 30) / 255,
      floatTicks: v.getUint16(o + 31, true),
      rest: !!(flags & 1),
      onTape: !!(flags & 2),
      rod: ((flags >>> 2) & 3) - 1,
      tape: [t(0, 10000), t(1, 10000), t(2, 1000), t(3, 1000)],
    },
  };
}
