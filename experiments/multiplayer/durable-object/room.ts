import { SIM } from '../../../src/config';
import type { ActionKind, Athlete } from '../../../src/game/athlete';
import type { TouchKind } from '../../../src/game/ballEntity';
import { idleIntent, type Intent } from '../../../src/game/intent';
import { drillGame, type DrillGame } from '../latency-timing/lib/drillGame';
import { decodeInput, encodeContact, encodeSnapshot, PACKET_INPUT, type AthletePose, type Snapshot } from '../webrtc-loopback/codec';

// One room: a real Mini Rally (six against six, the real simulation, the real drill) that is
// stepped a tick at a time and can say what it would put on the wire. Nothing here knows what runs
// it: the Durable Object (worker.ts) and the Node process that stands in for the rented machine
// (node-server.mjs) both hold one of these, from the same bundle, so what differs between them is
// the runtime and nothing else. Throwaway, like everything under experiments/.

export const HZ = SIM.hz;

/** a touch as the wire's contact event names it: the wire has the athlete's action, the game's event has the touch */
const WIRE_KIND: Record<TouchKind, ActionKind> = {
  spike: 'swing',
  tip: 'swing',
  block: 'block',
  pass: 'pass',
  dig: 'pass',
  set: 'set',
  serve: 'serve',
  free: 'pass',
  feed: 'toss',
};

const ticks = (seconds: number): number => Math.round(seconds * HZ);

/** FNV-1a, 32 bits, twice with different offsets: 64 bits is plenty to tell two plays apart */
function digest(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const byte of bytes) {
    h1 = Math.imul(h1 ^ byte, 0x01000193);
    h2 = Math.imul(h2 ^ byte, 0x811c9dc5) + 1;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface RoomOptions {
  seed: number;
  /**
   * false (the default): a brain plays the one seat's athlete too (`autoUser`), so twelve brains play
   * whole rallies and input packets are decoded, counted and not played. true: the seat is a
   * person's, and the newest intent of each input packet is what its hands do.
   */
  hands?: boolean;
}

export class Room {
  readonly game: DrillGame;
  /** fixed steps played */
  tick = 0;
  /** contact events since they were last taken, encoded (105 bytes each) */
  private contacts: Uint8Array[] = [];
  /** every touch so far as one line: the tick, who, what and how well. Two runs with the same lines played the same match */
  readonly touches: string[] = [];
  /** input packets heard, and the newest tick any of them carried */
  inputs = 0;
  inputTick = 0;
  /** the snapshot tick the last input packet said its sender had seen */
  ackTick = 0;
  private hands: Intent | null = null;
  private readonly playsHands: boolean;

  constructor(o: RoomOptions) {
    this.playsHands = o.hands ?? false;
    const wire = (a: Athlete, kind: TouchKind, grade: Parameters<typeof encodeContact>[0]['grade']): void => {
      this.touches.push(`${this.tick + 1} ${a.role}${a.side} ${kind} ${grade ?? 'ai'}`);
      this.contacts.push(
        encodeContact({
          tick: this.tick + 1,
          athlete: this.game.sim.athletes.indexOf(a),
          kind: WIRE_KIND[kind],
          grade,
          ball: this.game.sim.ball.state,
        }),
      );
    };
    this.game = drillGame('rally', 'S', {
      seed: o.seed,
      autoUser: !this.playsHands,
      listen: {
        contact: (ev) => wire(ev.athlete, ev.kind, ev.grade),
        aiContact: (a, kind) => wire(a, kind, null),
      },
    });
  }

  /**
   * One fixed step. The game's frame is two steps (`drillGame().frame`): the seat plays its hands
   * before the first and the drill's frame runs after the second, so stepping here a tick at a
   * time plays exactly what the headless harness plays a frame at a time.
   */
  step(): void {
    const { game } = this;
    if (this.tick % 2 === 0) {
      if (this.playsHands && this.hands) game.seat.hear(1 / 60, this.hands);
      else game.seat.frame(1 / 60);
      this.hands = null;
    }
    game.step(1);
    this.tick++;
    if (this.tick % 2 === 0) {
      game.mode.frame(1 / 60);
      game.seat.intent.pressed.length = 0;
      game.seat.intent.released.length = 0;
    }
  }

  /** an input packet off the wire (webrtc-loopback/codec.ts). Returns false for bytes that are not one */
  input(bytes: Uint8Array): boolean {
    if (bytes[0] !== PACKET_INPUT) return false;
    const p = decodeInput(bytes);
    this.inputs++;
    if (p.tick > this.inputTick) {
      this.inputTick = p.tick;
      this.hands = p.intents[0] ?? idleIntent();
    }
    this.ackTick = Math.max(this.ackTick, p.ackTick);
    return true;
  }

  /** the contact events since the last call, encoded */
  takeContacts(): Uint8Array[] {
    const out = this.contacts;
    this.contacts = [];
    return out;
  }

  /** where everybody and the ball are, as the snapshot packet carries it */
  snapshot(): Snapshot {
    const { sim } = this.game;
    const now = sim.simTime;
    const athletes: AthletePose[] = sim.athletes.map((a, id) => {
      const act = a.action;
      return {
        id,
        x: a.pos.x,
        y: a.pos.y,
        z: a.pos.z,
        vx: a.vel.x,
        vy: a.vel.y,
        vz: a.vel.z,
        yaw: a.yaw,
        state: a.state,
        airIntent: a.airIntent,
        stateTicks: ticks(a.stateT),
        airTicks: ticks(a.airT),
        loadTicks: ticks(a.loadT),
        splitTicks: ticks(now - a.splitT),
        jumpH: a.jumpH,
        landImpact: a.landImpact,
        sprint: a.sprint,
        low: a.low,
        alert: a.alert,
        reachX: a.reachX,
        action: act && {
          kind: act.kind,
          grade: act.grade,
          held: act.held,
          resolved: act.resolved,
          tip: act.tip,
          push: act.push,
          miss: act.miss,
          absorbing: act.absorbing,
          leftHand: act.hand === 'L',
          age: ticks(now - act.t0),
          contactIn: ticks(act.contactT - now),
          contact: act.contactPoint,
          charge: act.charge,
          press: act.press ?? 0,
        },
      };
    });
    const b = sim.ball.state;
    return {
      tick: this.tick,
      ackTick: this.inputTick,
      athletes,
      ball: {
        p: b.p,
        v: b.v,
        w: b.w,
        knuckle: b.knuckle,
        floatTicks: ticks(b.kt),
        rest: b.rest,
        onTape: b.onTape,
        rod: b.rod,
        tape: [b.tapeY, b.tapeZ, b.tapeVy, b.tapeVz],
      },
    };
  }

  snapshotBytes(): Uint8Array {
    return encodeSnapshot(this.snapshot());
  }

  /**
   * A fingerprint of where the play is: every bit of the ball's and every athlete's position and
   * velocity. Two runtimes that print the same one after the same number of ticks played the same.
   */
  fingerprint(): string {
    const { sim } = this.game;
    const b = sim.ball.state;
    const nums = [sim.simTime, b.p.x, b.p.y, b.p.z, b.v.x, b.v.y, b.v.z, b.w.x, b.w.y, b.w.z];
    for (const a of sim.athletes) nums.push(a.pos.x, a.pos.y, a.pos.z, a.vel.x, a.vel.y, a.vel.z, a.yaw);
    return digest(new Uint8Array(new Float64Array(nums).buffer));
  }

  /** a fingerprint of the touches alone: the same one means the same match, even where the last bits of a position differ */
  touchFingerprint(): string {
    return digest(new TextEncoder().encode(this.touches.join('\n')));
  }

  /** the score, for a log line that shows rallies are really being played */
  score(): string {
    const m = this.game.mode as unknown as { scoreHome?: number; scoreAway?: number };
    return `${m.scoreHome ?? '?'}:${m.scoreAway ?? '?'}`;
  }
}

/**
 * Play `seconds` of a rally flat out and say where it ended. This is the step-cost measurement:
 * the caller times the whole call from outside, because inside Cloudflare's runtime the clock does
 * not move while code runs.
 */
export interface BenchResult {
  ticks: number;
  /** every bit of where everything is at the end */
  fingerprint: string;
  /** the touches alone, and how many there were */
  touchFingerprint: string;
  touches: number;
  score: string;
  snapshots: number;
  bytes: number;
  /** with `marks`: the fingerprint at the end of each second of play, and the touches as lines, to find where two runtimes part */
  marks?: string[];
  touchLines?: string[];
}

export function bench(seed: number, seconds: number, snapHz = 0, marks = false): BenchResult {
  const room = new Room({ seed });
  const marked: string[] = [];
  const every = snapHz > 0 ? Math.round(HZ / snapHz) : 0;
  let snapshots = 0;
  let bytes = 0;
  const n = Math.round(seconds * HZ);
  for (let i = 0; i < n; i++) {
    room.step();
    for (const c of room.takeContacts()) bytes += c.length;
    if (marks && room.tick % HZ === 0) marked.push(room.fingerprint());
    if (every && room.tick % every === 0) {
      bytes += room.snapshotBytes().length;
      snapshots++;
    }
  }
  return {
    ticks: room.tick,
    fingerprint: room.fingerprint(),
    touchFingerprint: room.touchFingerprint(),
    touches: room.touches.length,
    score: room.score(),
    snapshots,
    bytes,
    ...(marks ? { marks: marked, touchLines: room.touches } : {}),
  };
}
