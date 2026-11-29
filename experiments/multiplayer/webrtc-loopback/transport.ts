/**
 * A sketch of the transport a shared session would code against (docs/adr/0011: "data channels
 * behind a small interface"), and the two things behind it in this spike: a WebRTC pair and an
 * in-memory loopback. Both can be given an impairment (impair.ts). Not production code.
 */
import { DelayLine, Impairment, type ImpairConfig } from './impair.ts';

export type TransportState = 'connecting' | 'open' | 'closed';

/** one link: the host holds one for each guest, a guest holds one to the host */
export interface Transport {
  readonly state: TransportState;
  onState: ((state: TransportState) => void) | null;
  /**
   * Unreliable and unordered, for inputs and snapshots: a packet arrives once, late, out of order
   * or never. Keep it under `MAX_DATAGRAM_BYTES`. The first byte must be below 0xFE. False: not
   * sent (the link is not open, or it is backed up and a stale packet is better dropped).
   */
  sendDatagram(bytes: Uint8Array): boolean;
  onDatagram: ((bytes: Uint8Array) => void) | null;
  /** reliable and in order, for events (a contact, a point, a seat change) */
  sendEvent(bytes: Uint8Array): void;
  onEvent: ((bytes: Uint8Array) => void) | null;
  /** the round trip (ms), smoothed, or null before the first measurement */
  readonly rttMs: number | null;
  close(): void;
}

/** a datagram this size or smaller rides in one packet whatever the path (the 1200-byte floor WebRTC assumes, less its headers) */
export const MAX_DATAGRAM_BYTES = 1100;

const PING = 0xfe;
const PONG = 0xff;

/** what both implementations share: ping and pong on the unreliable path, and the impairment on receive */
export abstract class BaseTransport implements Transport {
  state: TransportState = 'connecting';
  onState: ((state: TransportState) => void) | null = null;
  onDatagram: ((bytes: Uint8Array) => void) | null = null;
  onEvent: ((bytes: Uint8Array) => void) | null = null;
  rttMs: number | null = null;
  /** every round-trip sample, with the far clock's reading when it answered (for measurements) */
  onPong: ((rttMs: number, farNow: number, now: number) => void) | null = null;
  /** when the packet being handed over arrived: under an impairment, the time it fell due */
  arrivedAt = 0;

  private impairment: Impairment | null = null;
  private autoPump = true;
  private readonly line = new DelayLine<{ reliable: boolean; bytes: Uint8Array }>();
  private lastEventDue = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;

  /** the clock (ms). A test passes its own */
  protected readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  protected abstract sendUnreliable(bytes: Uint8Array): boolean;
  protected abstract sendReliable(bytes: Uint8Array): void;

  sendDatagram(bytes: Uint8Array): boolean {
    if (bytes[0] >= PING) throw new Error('the first byte of a datagram must be below 0xFE');
    return this.state === 'open' && this.sendUnreliable(bytes);
  }

  sendEvent(bytes: Uint8Array): void {
    this.sendReliable(bytes);
  }

  close(): void {
    if (this.pinger) clearInterval(this.pinger);
    if (this.timer) clearTimeout(this.timer);
    this.setState('closed');
  }

  protected setState(state: TransportState): void {
    if (state === this.state) return;
    this.state = state;
    this.onState?.(state);
  }

  /**
   * Delay, jitter and drop what is received from here on (null: stop). Datagrams are dropped and
   * reordered; events are only delayed and keep their order (a lost packet on a reliable channel is
   * sent again, which this does not model). `autoPump` false: nothing is handed over until `poll`,
   * for a caller that keeps its own clock.
   */
  impair(cfg: ImpairConfig | null, autoPump = true): void {
    this.impairment = cfg ? new Impairment(cfg) : null;
    this.autoPump = autoPump;
  }

  /** hand over every impaired packet that has fallen due */
  poll(now: number = this.now()): void {
    this.line.release(now, (item, due) => this.deliver(item.reliable, item.bytes, due));
    this.arm();
  }

  /** measure the round trip once now */
  ping(): void {
    const out = new Uint8Array(9);
    out[0] = PING;
    new DataView(out.buffer).setFloat64(1, this.now(), true);
    if (this.state === 'open') this.sendUnreliable(out);
  }

  /** measure the round trip every `everyMs` */
  startPings(everyMs: number): void {
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = setInterval(() => this.ping(), everyMs);
  }

  /** a packet came off the wire */
  protected arrived(reliable: boolean, bytes: Uint8Array): void {
    const imp = this.impairment;
    const now = this.now();
    if (!imp) return this.deliver(reliable, bytes, now);
    let due: number | null;
    if (reliable) due = this.lastEventDue = Math.max(this.lastEventDue, now + imp.delay());
    else due = imp.schedule(now);
    if (due === null) return;
    this.line.push(due, { reliable, bytes });
    this.arm();
  }

  private arm(): void {
    if (!this.autoPump || this.timer || !this.line.size) return;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        this.poll();
      },
      Math.max(0, this.line.next - this.now()),
    );
  }

  private deliver(reliable: boolean, bytes: Uint8Array, at: number): void {
    this.arrivedAt = at;
    if (reliable) return this.onEvent?.(bytes);
    if (bytes[0] === PING) {
      const out = new Uint8Array(17);
      out.set(bytes.subarray(0, 9));
      out[0] = PONG;
      new DataView(out.buffer).setFloat64(9, this.now(), true);
      if (this.state === 'open') this.sendUnreliable(out);
    } else if (bytes[0] === PONG) {
      const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const rtt = at - v.getFloat64(1, true);
      // the smoothing TCP uses: an eighth of each new sample
      this.rttMs = this.rttMs === null ? rtt : this.rttMs + (rtt - this.rttMs) / 8;
      this.onPong?.(rtt, v.getFloat64(9, true), at);
    } else this.onDatagram?.(bytes);
  }
}

// ---------------------------------------------------------------------------------------------
// WebRTC

/** the two channels of a link: unordered with no retransmits, and reliable in order */
export class WebRtcTransport extends BaseTransport {
  /** datagrams not sent because the channel was backed up or threw */
  skipped = 0;
  /**
   * A datagram is not sent while more than this is still waiting to leave (bytes). The channel is
   * unreliable but still congestion-controlled: on a path that loses packets the browser slows down
   * and queues what it is given, and a queued input or snapshot is a stale one. The relay experiment
   * measured it: with no limit, packets waited seconds. The next packet carries the news anyway.
   */
  backlogLimit = 1200;

  readonly pc: RTCPeerConnection;
  readonly unreliable: RTCDataChannel;
  readonly reliable: RTCDataChannel;

  constructor(pc: RTCPeerConnection, unreliable: RTCDataChannel, reliable: RTCDataChannel) {
    super();
    this.pc = pc;
    this.unreliable = unreliable;
    this.reliable = reliable;
    for (const ch of [unreliable, reliable]) {
      ch.binaryType = 'arraybuffer';
      ch.onopen = () => {
        if (unreliable.readyState === 'open' && reliable.readyState === 'open') this.setState('open');
      };
      ch.onclose = () => this.setState('closed');
      ch.onmessage = (e: MessageEvent<ArrayBuffer>) => this.arrived(ch === reliable, new Uint8Array(e.data));
    }
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.setState('closed');
    });
  }

  protected sendUnreliable(bytes: Uint8Array): boolean {
    if (this.unreliable.bufferedAmount > this.backlogLimit) {
      this.skipped++;
      return false;
    }
    try {
      this.unreliable.send(bytes as Uint8Array<ArrayBuffer>);
      return true;
    } catch {
      this.skipped++;
      return false;
    }
  }

  protected sendReliable(bytes: Uint8Array): void {
    this.reliable.send(bytes as Uint8Array<ArrayBuffer>);
  }

  close(): void {
    super.close();
    this.pc.close();
  }
}

export interface WebRtcLink {
  pc: RTCPeerConnection;
  transport: WebRtcTransport;
  /** resolves once both channels are open */
  opened: Promise<WebRtcTransport>;
  /** hand in a message the other side passed to its `send` */
  receive(msg: string): Promise<void>;
}

/**
 * Open a link. The two sides are introduced by whatever carries `send`'s strings to the other
 * side's `receive` (here the test runner; in the game a small signalling service). The channels are
 * negotiated up front (ids 0 and 1), so both sides hold them from the start and neither waits for
 * the other to announce them.
 */
export function openWebRtc(opts: {
  host: boolean;
  send: (msg: string) => void;
  iceServers?: RTCIceServer[];
  /** called at each step of the handshake (for timing it) */
  mark?: (step: string) => void;
}): WebRtcLink {
  const mark = opts.mark ?? (() => {});
  const pc = new RTCPeerConnection({ iceServers: opts.iceServers ?? [] });
  const unreliable = pc.createDataChannel('unreliable', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
  const reliable = pc.createDataChannel('reliable', { negotiated: true, id: 1, ordered: true });
  const transport = new WebRtcTransport(pc, unreliable, reliable);
  unreliable.addEventListener('open', () => mark('unreliable-open'));
  reliable.addEventListener('open', () => mark('reliable-open'));
  pc.addEventListener('iceconnectionstatechange', () => mark(`ice-${pc.iceConnectionState}`));
  pc.addEventListener('connectionstatechange', () => mark(`pc-${pc.connectionState}`));
  pc.onicecandidate = (e) => {
    if (e.candidate) opts.send(JSON.stringify({ candidate: e.candidate.toJSON() }));
  };
  const opened = new Promise<WebRtcTransport>((resolve, reject) => {
    transport.onState = (s) => (s === 'open' ? resolve(transport) : reject(new Error(`link ${s} (ice ${pc.iceConnectionState})`)));
  });

  /** candidates that arrive before the description they belong to */
  const early: RTCIceCandidateInit[] = [];
  const describe = async (): Promise<void> => {
    await pc.setLocalDescription();
    mark(`local-${pc.localDescription!.type}`);
    opts.send(JSON.stringify({ description: pc.localDescription!.toJSON() }));
  };
  if (opts.host) void describe();

  return {
    pc,
    transport,
    opened,
    async receive(msg: string): Promise<void> {
      const m = JSON.parse(msg) as { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      if (m.description) {
        await pc.setRemoteDescription(m.description);
        mark(`remote-${m.description.type}`);
        if (m.description.type === 'offer') await describe();
        for (const c of early.splice(0)) await pc.addIceCandidate(c);
      } else if (m.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(m.candidate);
        else early.push(m.candidate);
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// in memory

/** one end of a pair in the same thread: what is sent arrives at once, unless the receiving end is impaired */
export class LoopbackTransport extends BaseTransport {
  peer: LoopbackTransport | null = null;

  protected sendUnreliable(bytes: Uint8Array): boolean {
    this.peer?.arrived(false, bytes.slice());
    return true;
  }

  protected sendReliable(bytes: Uint8Array): void {
    this.peer?.arrived(true, bytes.slice());
  }

  close(): void {
    const peer = this.peer;
    this.peer = null;
    super.close();
    if (peer?.peer) peer.close();
  }
}

/** two ends joined to each other, open. `now` is the clock both read (a test passes its own and calls `poll`) */
export function loopbackPair(now?: () => number): [LoopbackTransport, LoopbackTransport] {
  const a = new LoopbackTransport(now);
  const b = new LoopbackTransport(now);
  a.peer = b;
  b.peer = a;
  a.state = b.state = 'open';
  return [a, b];
}
