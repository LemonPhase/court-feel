import { HZ, Room } from './room';

// What a room does each time something wakes it: play the ticks that are due and hand out what
// goes on the wire. The waker is not here: a timer, an alarm or an arriving message in the Durable
// Object (worker.ts), a timer in the Node process (node-server.mjs). Both give it the time they
// read when they woke.

/** how the loop decides how many ticks to play when it is woken */
export type Pace =
  /** by the clock: as many as bring the tick count up to where real time says it should be */
  | 'clock'
  /** by count: one tick each time it is woken, whatever the clock says (what a loop with no usable clock is left with) */
  | 'count';

export interface LoopOptions {
  seed: number;
  hands: boolean;
  /** snapshots a second (the step stays at 120 Hz) */
  snapHz: number;
  pace: Pace;
}

/** the most ticks played on one wake. Past it the room has fallen behind real time and says so (`dropped`) */
const MAX_CATCH_UP = 60;

/** counts of small whole numbers, the last slot holding that number and everything above it */
function count(slots: number[], n: number): void {
  slots[Math.min(slots.length - 1, Math.max(0, Math.round(n)))]++;
}

export class RoomLoop {
  readonly room: Room;
  private readonly every: number;
  private startedAt: number | null = null;
  private lastWake: number | null = null;
  private behind = 0;
  /** times woken, and how many ticks each wake played: 0, 1, 2, 3, 4 or more */
  wakes = 0;
  readonly ticksPerWake = [0, 0, 0, 0, 0];
  /** ms on this runtime's clock between one wake and the next: 0 to 19, then 20 or more */
  readonly msBetweenWakes: number[] = new Array<number>(21).fill(0);
  /** ticks the room gave up on because a wake found it more than `MAX_CATCH_UP` behind */
  dropped = 0;
  /** how far the runtime's clock moved between the start and the end of a wake (ms): the sum and the largest */
  clockMovedInside = 0;
  clockMovedInsideMax = 0;
  snapshots = 0;
  bytesOut = 0;

  constructor(readonly options: LoopOptions) {
    this.room = new Room({ seed: options.seed, hands: options.hands });
    this.every = Math.max(1, Math.round(HZ / options.snapHz));
  }

  /**
   * `now`: the runtime's clock as the waker read it (ms). `clock`: the same clock, read again when
   * the ticks have been played, to see whether it moves while code runs. `send`: one packet to
   * everybody in the room.
   */
  wake(now: number, clock: () => number, send: (bytes: Uint8Array) => void): void {
    this.wakes++;
    if (this.startedAt === null) this.startedAt = now;
    if (this.lastWake !== null) count(this.msBetweenWakes, now - this.lastWake);
    this.lastWake = now;

    const { room } = this;
    let due = room.tick + 1;
    if (this.options.pace === 'clock') {
      due = Math.floor(((now - this.startedAt) * HZ) / 1000) - this.behind;
      if (due - room.tick > MAX_CATCH_UP) {
        const lost = due - room.tick - MAX_CATCH_UP;
        this.dropped += lost;
        this.behind += lost;
        due -= lost;
      }
    }
    let played = 0;
    while (room.tick < due) {
      room.step();
      played++;
      for (const c of room.takeContacts()) {
        send(c);
        this.bytesOut += c.length;
      }
      if (room.tick % this.every === 0) {
        const bytes = room.snapshotBytes();
        send(bytes);
        this.snapshots++;
        this.bytesOut += bytes.length;
      }
    }
    count(this.ticksPerWake, played);
    const moved = clock() - now;
    this.clockMovedInside += moved;
    this.clockMovedInsideMax = Math.max(this.clockMovedInsideMax, moved);
  }

  stats(): Record<string, unknown> {
    return {
      tick: this.room.tick,
      score: this.room.score(),
      fingerprint: this.room.fingerprint(),
      wakes: this.wakes,
      ticksPerWake: this.ticksPerWake,
      msBetweenWakes: this.msBetweenWakes,
      dropped: this.dropped,
      clockMovedInsideMs: this.clockMovedInside,
      clockMovedInsideMaxMs: this.clockMovedInsideMax,
      snapshots: this.snapshots,
      bytesOut: this.bytesOut,
      inputs: this.room.inputs,
      inputTick: this.room.inputTick,
    };
  }
}
