#!/usr/bin/env python3
"""The impaired path: one TUN device whose far end is this program.

Run inside a network namespace of its own (`unshare -n`), so nothing on the machine's own network
changes. It creates a TUN device, gives it LOCAL/24 by ioctl (there is no `ip` binary here) and
brings it up, which makes the kernel route the whole /24 into the device. A client that connects to
PEER (any other address of the /24) has its packets handed to this program, which

  1. decides the packet's direction from its ports (to the server's port: up; from it: down),
  2. drops it, or holds it for the direction's delay and jitter,
  3. swaps its source and destination addresses and writes it back into the device.

The kernel then receives a packet from PEER for LOCAL and delivers it to the server's socket, which
listens on LOCAL. The server's replies go to PEER, so they come here too and go back the same way.
Swapping two addresses leaves the IP and TCP/UDP checksums valid, so TCP packets are not touched
otherwise. Both ends are the kernel's own TCP: this program only delays and loses IP packets.
The experiment's own UDP datagrams are also stamped with the time they came in and the time they
are due out, so the analysis can tell the path's delay from the machine's own lateness.

Loss is drawn from a seeded generator, so the same seed and the same packet order drop the same
packets. The clock is CLOCK_MONOTONIC, the one Node's process.hrtime reads.
"""

import argparse
import errno
import fcntl
import heapq
import json
import os
import random
import select
import signal
import socket
import struct
import sys
import time

TUNSETIFF = 0x400454CA
IFF_TUN = 0x0001
IFF_NO_PI = 0x1000
SIOCSIFADDR = 0x8916
SIOCSIFNETMASK = 0x891C
SIOCGIFFLAGS = 0x8913
SIOCSIFFLAGS = 0x8914
SIOCSIFMTU = 0x8922
IFF_UP = 0x1
# the experiment's datagrams (traffic.mjs): the first byte is the kind, bytes 17 to 32 are left for the stamp
STAMPED_KINDS = (4, 5, 6, 7)
STAMP_AT = 17
STAMP_END = 33


def open_tun(name, local, mtu):
    tun = os.open("/dev/net/tun", os.O_RDWR)
    fcntl.ioctl(tun, TUNSETIFF, struct.pack("16sH", name.encode(), IFF_TUN | IFF_NO_PI))
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    ifname = name.encode()

    def sockaddr(addr):
        return struct.pack("16sH2s4s8s", ifname, socket.AF_INET, b"\0\0", socket.inet_aton(addr), b"\0" * 8)

    fcntl.ioctl(s, SIOCSIFADDR, sockaddr(local))
    fcntl.ioctl(s, SIOCSIFNETMASK, sockaddr("255.255.255.0"))
    fcntl.ioctl(s, SIOCSIFMTU, struct.pack("16si", ifname, mtu))
    flags = struct.unpack("16sH", fcntl.ioctl(s, SIOCGIFFLAGS, struct.pack("16sH", ifname, 0)))[1]
    fcntl.ioctl(s, SIOCSIFFLAGS, struct.pack("16sH", ifname, flags | IFF_UP))
    s.close()
    os.set_blocking(tun, False)
    return tun


class Outages:
    """Windows of time in which the link carries nothing, for both directions at once.

    Each lasts a uniform draw in lo..hi seconds; the gaps between them are exponential with the mean
    that makes the link down for `share` of the time. `covers(t)` is asked with rising t.
    """

    def __init__(self, share, lo, hi, rng):
        self.rng = rng
        self.lo, self.hi = lo, hi
        self.mean_gap = ((lo + hi) / 2) * (1 - share) / share if share > 0 else None
        self.start = self.end = None
        self.count = 0
        self.total = 0.0

    def covers(self, t):
        if self.mean_gap is None:
            return None
        if self.start is None:
            self.start = t + self.rng.expovariate(1 / self.mean_gap)
            self.end = self.start + self.rng.uniform(self.lo, self.hi)
        while t >= self.end:
            self.count += 1
            self.total += self.end - self.start
            self.start = self.end + self.rng.expovariate(1 / self.mean_gap)
            self.end = self.start + self.rng.uniform(self.lo, self.hi)
        return self.end if t >= self.start else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dev", default="wsl0")
    ap.add_argument("--local", default="10.77.0.1")
    ap.add_argument("--peer", default="10.77.0.2")
    ap.add_argument("--port", type=int, default=9000, help="the server's port: packets to it are 'up'")
    ap.add_argument("--mtu", type=int, default=1500)
    ap.add_argument("--delay-ms", type=float, default=0, help="one way, each direction")
    ap.add_argument("--jitter-ms", type=float, default=0, help="each packet's delay moves by a uniform draw in -j..+j")
    ap.add_argument("--reorder", type=int, default=0, help="1: jittered packets may overtake; 0: they keep their order")
    ap.add_argument("--loss", type=float, default=0, help="chance that a packet is lost, each on its own draw")
    ap.add_argument("--outage", type=float, default=0, help="share of time the link is down (packets sent then are lost)")
    ap.add_argument("--hold", type=float, default=0, help="share of time the link is held (packets sent then wait, none lost)")
    ap.add_argument("--outage-ms", default="20,80", help="shortest,longest outage or hold")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--stats", default="")
    a = ap.parse_args()

    tun = open_tun(a.dev, a.local, a.mtu)
    local, peer = socket.inet_aton(a.local), socket.inet_aton(a.peer)
    lo, hi = (float(x) / 1000 for x in a.outage_ms.split(","))
    delay, jitter = a.delay_ms / 1000, a.jitter_ms / 1000
    # one generator for each use and direction, so a change to one does not move the others' draws
    loss_rng = {"up": random.Random(a.seed * 10 + 1), "down": random.Random(a.seed * 10 + 2)}
    jit_rng = {"up": random.Random(a.seed * 10 + 3), "down": random.Random(a.seed * 10 + 4)}
    outages = Outages(a.outage, lo, hi, random.Random(a.seed * 10 + 5))
    holds = Outages(a.hold, lo, hi, random.Random(a.seed * 10 + 6))
    last_release = {"up": 0.0, "down": 0.0}
    stats = {
        d: {p: {"packets": 0, "bytes": 0, "lost": 0, "lost_in_outage": 0, "held": 0} for p in ("tcp", "udp")} for d in ("up", "down")
    }
    late = {"n": 0, "sum": 0.0, "max": 0.0}
    heap = []
    order = 0
    running = True

    def stop(*_):
        nonlocal running
        running = False

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print("ready", flush=True)

    while running:
        now = time.monotonic()
        while heap and heap[0][0] <= now:
            due, _, pkt = heapq.heappop(heap)
            try:
                os.write(tun, pkt)
            except OSError:
                pass
            # how late this program was in handing a packet over: its own share of the delay
            over = now - due
            late["n"] += 1
            late["sum"] += over
            late["max"] = max(late["max"], over)
            now = time.monotonic()
        timeout = max(0.0, heap[0][0] - now) if heap else 0.5
        try:
            ready, _, _ = select.select([tun], [], [], timeout)
        except InterruptedError:
            continue
        if not ready:
            continue
        while True:
            try:
                pkt = os.read(tun, 65535)
            except OSError as e:
                if e.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                    break
                raise
            if len(pkt) < 28 or pkt[0] >> 4 != 4 or pkt[12:16] != local or pkt[16:20] != peer:
                continue
            proto = {6: "tcp", 17: "udp"}.get(pkt[9])
            if proto is None:
                continue
            ihl = (pkt[0] & 15) * 4
            sport, dport = struct.unpack("!HH", pkt[ihl : ihl + 4])
            direction = "up" if dport == a.port else "down" if sport == a.port else None
            if direction is None:
                continue
            t = time.monotonic()
            st = stats[direction][proto]
            st["packets"] += 1
            st["bytes"] += len(pkt)
            if outages.covers(t) is not None:
                st["lost"] += 1
                st["lost_in_outage"] += 1
                continue
            if a.loss > 0 and loss_rng[direction].random() < a.loss:
                st["lost"] += 1
                continue
            release = t + delay + (jit_rng[direction].uniform(-jitter, jitter) if jitter > 0 else 0.0)
            held_until = holds.covers(t)
            if held_until is not None:
                st["held"] += 1
                release = max(release, held_until + delay)
            if not a.reorder or held_until is not None:
                release = max(release, last_release[direction])
            last_release[direction] = max(last_release[direction], release)
            body = pkt[20:]
            start = ihl + 8
            if proto == "udp" and len(pkt) >= start + STAMP_END and pkt[start] in STAMPED_KINDS:
                # the path's own record, written into the experiment's datagrams: when the packet came in
                # and when it is due out (ms), so the receiver can tell the path's delay from the machine's
                # own lateness. The UDP checksum is set to 0, which IPv4 reads as "none".
                stamp = struct.pack("<dd", t * 1000, release * 1000)
                body = pkt[20 : ihl + 6] + b"\0\0" + pkt[start : start + STAMP_AT] + stamp + pkt[start + STAMP_END :]
            order += 1
            heapq.heappush(heap, (release, order, pkt[:12] + peer + local + body))

    if a.stats:
        with open(a.stats, "w") as f:
            json.dump(
                {
                    "args": vars(a),
                    "packets": stats,
                    "outages": {"count": outages.count, "seconds": outages.total},
                    "holds": {"count": holds.count, "seconds": holds.total},
                    "handover": {
                        "packets": late["n"],
                        "mean_late_ms": 1000 * late["sum"] / max(1, late["n"]),
                        "max_late_ms": 1000 * late["max"],
                    },
                },
                f,
            )
    os.close(tun)


if __name__ == "__main__":
    sys.exit(main())
