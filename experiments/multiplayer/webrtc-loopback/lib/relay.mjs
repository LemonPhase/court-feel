// Impairment on the real path, for a machine where `tc netem` is not to be had: two UDP sockets that
// stand between the browsers. The runner rewrites each side's candidate as it relays the handshake,
// so each browser sends to a socket here, and what arrives is passed on late, or not at all. Unlike
// the shim in the page, this loses the browsers' own packets: acknowledgements, retransmissions and
// keep-alives too.
import dgram from 'node:dgram';
import { Impairment } from '../impair.ts';

export async function createRelay() {
  // sockets.host stands in for the host: the guest sends to it. sockets.guest stands in for the guest
  const sockets = { host: dgram.createSocket('udp4'), guest: dgram.createSocket('udp4') };
  await Promise.all(Object.values(sockets).map((s) => new Promise((r) => s.bind(0, r))));
  /** where each browser really listens, from its own candidate */
  const real = { host: null, guest: null };
  /** the impairment of packets on their way to each side */
  const impair = { host: null, guest: null };
  const counts = { host: { seen: 0, dropped: 0 }, guest: { seen: 0, dropped: 0 } };
  let closed = false;
  /** when the last packet to each side is due to be passed on (for `ordered`) */
  const last = { host: 0, guest: 0 };

  const forward = (to) => (packet) => {
    const dest = real[to];
    if (!dest) return;
    // out of the socket the receiver knows as the sender
    const out = to === 'host' ? sockets.guest : sockets.host;
    const pass = () => closed || out.send(packet, dest.port, dest.address);
    counts[to].seen++;
    const imp = impair[to];
    if (!imp) return pass();
    let wait = imp.schedule(0);
    if (wait === null) return void counts[to].dropped++;
    if (imp.cfg.ordered) {
      // jitter that does not reorder: a packet is never passed on before the one that came before it
      const now = performance.now();
      wait = last[to] = Math.max(last[to], now + wait) - now;
    }
    setTimeout(pass, wait);
  };
  sockets.host.on('message', forward('host'));
  sockets.guest.on('message', forward('guest'));

  return {
    counts,
    /** delay, jitter and loss each way from now on (null: pass everything at once). `ordered`: the jitter keeps packets in order */
    set(cfg) {
      impair.host = cfg && new Impairment({ ...cfg, seed: (cfg.seed ?? 1) * 2 });
      impair.guest = cfg && new Impairment({ ...cfg, seed: (cfg.seed ?? 1) * 2 + 1 });
    },
    /** a handshake message from `from`, as it should reach the other side: its candidate pointed here. null: do not pass it on */
    rewrite(from, msg) {
      const m = JSON.parse(msg);
      if (!m.candidate) return msg;
      // candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> ...
      const parts = m.candidate.candidate.split(' ');
      if (parts[2].toLowerCase() !== 'udp' || parts[7] !== 'host' || !/^\d+\.\d+\.\d+\.\d+$/.test(parts[4]) || real[from]) return null;
      real[from] = { address: parts[4], port: +parts[5] };
      parts[5] = sockets[from].address().port;
      m.candidate.candidate = parts.join(' ');
      return JSON.stringify(m);
    },
    close() {
      closed = true;
      Object.values(sockets).forEach((s) => s.close());
    },
  };
}
