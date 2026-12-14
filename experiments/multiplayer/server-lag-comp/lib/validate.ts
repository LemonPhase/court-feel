// The room server's checks on a stamped command, as issue 18 asks for them: room membership, input
// rate, timestamp bounds, and "bounded lag compensation ... not an unconditional trust of client
// timestamps". This is the rule a server would run, written out so it can be attacked
// (../d-checks.exp.ts). Everything is in ticks of 1/120 s.
//
// A command is { who, seq, stamp }: who sent it, its number in that client's stream, and the tick
// the client says it is for. It reaches the server on tick `now`. Its age is `now - stamp`: how far
// into the past the client asks the server to place it. The validator answers with the tick the
// server will take it to be for, never earlier than it allows.

export interface Checks {
  /** the hard limit on how old a stamp may be (ticks). Older is taken as this old: the rest is real lateness */
  bound: number;
  /** a stream's stamps move with its sequence numbers: one tick a command, and the difference may shift by one tick at most every `slewEvery` commands */
  order: boolean;
  slewEvery: number;
  /** at most one command a tick, with room for the burst a stall lets through at once (ticks' worth) */
  rate: boolean;
  burst: number;
  /**
   * The allowed age is tied to the server's own measurement of that client's round trip (the
   * least of the last `rttWindow` pings, in ticks), plus the interpolation delay the protocol
   * fixes, plus `tolerance` for jitter. Never more than `bound`.
   */
  tie: boolean;
  interp: number;
  tolerance: number;
  rttWindow: number;
  /**
   * Button commands that needed more than `stallOver` ticks beyond the measured round trip are
   * counted over the last `stallEdges` of them; at `stallLimit` the client's tolerance is taken
   * away (its commands are placed at its measured round trip and no further back).
   */
  stalls: boolean;
  stallOver: number;
  stallEdges: number;
  stallLimit: number;
}

export interface Command {
  /** the session it came in on, and the seat it says it is for */
  session: string;
  seat: number;
  seq: number;
  stamp: number;
  /** it presses or lets go of a button (a touch is decided by these) */
  edge: boolean;
}

export type Verdict =
  | { ok: true; stamp: number; clamped: number; why: string }
  | { ok: false; why: 'not a member' | 'old sequence number' | 'too many commands' };

interface Client {
  lastSeq: number;
  /** stamp - seq of the stream, as the server holds it */
  offset: number | null;
  sinceSlew: number;
  tokens: number;
  lastTick: number;
  rtts: number[];
  edges: boolean[];
  flagged: boolean;
  violations: number;
}

export class Validator {
  private clients = new Map<string, Client>();
  /** which session sits in which seat (the room's roster) */
  private seats = new Map<string, number>();

  constructor(readonly checks: Checks) {}

  join(session: string, seat: number): void {
    this.seats.set(session, seat);
    this.clients.set(session, {
      lastSeq: -1,
      offset: null,
      sinceSlew: 0,
      tokens: this.checks.burst,
      lastTick: 0,
      rtts: [],
      edges: [],
      flagged: false,
      violations: 0,
    });
  }

  /** the server's own measurement: a ping it sent on tick `sent` was answered on tick `now` */
  pong(session: string, sent: number, now: number): void {
    const c = this.clients.get(session);
    if (!c) return;
    c.rtts.push(now - sent);
    if (c.rtts.length > this.checks.rttWindow) c.rtts.shift();
  }

  rtt(session: string): number {
    const c = this.clients.get(session);
    return c && c.rtts.length ? Math.min(...c.rtts) : 0;
  }

  flagged(session: string): boolean {
    return this.clients.get(session)?.flagged ?? false;
  }

  violations(session: string): number {
    return this.clients.get(session)?.violations ?? 0;
  }

  /** the oldest stamp this client is allowed right now (ticks of age) */
  allowed(session: string): number {
    const k = this.checks;
    const c = this.clients.get(session);
    if (!k.tie || !c || !c.rtts.length) return k.bound;
    return Math.min(k.bound, this.rtt(session) + k.interp + (c.flagged ? 0 : k.tolerance));
  }

  accept(cmd: Command, now: number): Verdict {
    const k = this.checks;
    const c = this.clients.get(cmd.session);
    // ---- membership: the session is in this room, in the seat it names
    if (!c || this.seats.get(cmd.session) !== cmd.seat) return { ok: false, why: 'not a member' };
    // ---- the stream is in order (a command sent again, as every packet repeats the last few, is dropped here)
    if (cmd.seq <= c.lastSeq) return { ok: false, why: 'old sequence number' };
    // ---- rate
    if (k.rate) {
      c.tokens = Math.min(k.burst, c.tokens + (now - c.lastTick));
      c.lastTick = now;
      if (c.tokens < 1) return { ok: false, why: 'too many commands' };
      c.tokens -= 1;
    }
    const gap = cmd.seq - c.lastSeq;
    c.lastSeq = cmd.seq;
    let stamp = cmd.stamp;
    let why = '';
    // ---- the stamp moves with the sequence number
    if (k.order) {
      if (c.offset === null) c.offset = stamp - cmd.seq;
      c.sinceSlew += gap;
      const off = stamp - cmd.seq - c.offset;
      if (off !== 0) {
        if (Math.abs(off) === 1 && c.sinceSlew >= k.slewEvery) {
          c.offset += off;
          c.sinceSlew = 0;
        } else {
          c.violations++;
          stamp = cmd.seq + c.offset;
          why = 'stamp out of step with its stream';
        }
      }
    }
    // ---- never from the future
    if (stamp > now) stamp = now;
    // ---- the bound, and the tie to the measured round trip
    const age = now - stamp;
    if (k.stalls && cmd.edge && c.rtts.length) {
      c.edges.push(age > this.rtt(cmd.session) + k.interp + k.stallOver);
      if (c.edges.length > k.stallEdges) c.edges.shift();
      if (c.edges.filter(Boolean).length >= k.stallLimit) c.flagged = true;
    }
    const allowed = this.allowed(cmd.session);
    if (age > allowed) {
      const clamped = age - allowed;
      return {
        ok: true,
        stamp: now - allowed,
        clamped,
        why: why || (age > k.bound ? 'older than the bound' : 'older than this client’s round trip allows'),
      };
    }
    return { ok: true, stamp, clamped: 0, why };
  }
}

/** the checks, layer by layer: each adds to the one before */
export function layers(bound: number): { id: string; title: string; checks: Checks }[] {
  const none: Checks = {
    bound,
    order: false,
    slewEvery: 120,
    rate: false,
    burst: bound + 6,
    tie: false,
    interp: 0,
    tolerance: 2,
    rttWindow: 16,
    stalls: false,
    stallOver: 1,
    stallEdges: 20,
    stallLimit: 5,
  };
  return [
    { id: 'bound', title: 'The bound alone', checks: none },
    { id: 'order', title: '+ stamps in step with the stream, and the rate', checks: { ...none, order: true, rate: true } },
    { id: 'tie', title: '+ tied to the measured round trip', checks: { ...none, order: true, rate: true, tie: true } },
    { id: 'stalls', title: '+ late button commands counted', checks: { ...none, order: true, rate: true, tie: true, stalls: true } },
  ];
}
