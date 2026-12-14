"""One client of the room server that asks the kernel what its connection really carried.

    python3 tcpinfo_probe.py <port> <room> <client> <seconds>

Node cannot read TCP_INFO, so this speaks just enough WebSocket by hand: the opening handshake,
one masked 110-byte input packet 60 times a second (the codec's layout, idle intents), and it
reads and throws away whatever the room sends. After three seconds and again at the end it reads
the socket's TCP_INFO and prints the difference: payload bytes and TCP segments each way, with
and without data. Segments times a header size is then the TCP/IP cost, counted and not guessed
(on this machine's loopback: a real path adds retransmissions and may split or merge segments).
"""

import base64
import json
import os
import socket
import struct
import sys
import time

port, room, client, seconds = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4])

s = socket.create_connection(("127.0.0.1", port))
s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
key = base64.b64encode(os.urandom(16)).decode()
s.sendall(
    (
        f"GET /?room={room}&client={client} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\n"
        f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    ).encode()
)
buf = b""
while b"\r\n\r\n" not in buf:
    buf += s.recv(4096)
head, buf = buf.split(b"\r\n\r\n", 1)
assert b" 101 " in head.split(b"\r\n")[0], head


def frames(data):
    """the complete frames at the start of `data` (server frames are not masked), and what is left"""
    out = []
    while len(data) >= 2:
        n = data[1] & 0x7F
        at = 2
        if n == 126:
            if len(data) < 4:
                break
            n = struct.unpack(">H", data[2:4])[0]
            at = 4
        if len(data) < at + n:
            break
        out.append((data[0] & 0x0F, data[at : at + n]))
        data = data[at + n :]
    return out, data


def tcp_info():
    raw = s.getsockopt(socket.IPPROTO_TCP, socket.TCP_INFO, 232)
    acked, received = struct.unpack_from("QQ", raw, 120)
    segs_out, segs_in = struct.unpack_from("II", raw, 136)
    data_in, data_out = struct.unpack_from("II", raw, 152)
    return {
        "bytes sent and acknowledged": acked,
        "bytes received": received,
        "segments out": segs_out,
        "segments in": segs_in,
        "data segments in": data_in,
        "data segments out": data_out,
    }


# the hello says where the room's tick is
tick, tick_at = 0, time.monotonic()
s.settimeout(0.001)
start = time.monotonic()
sent = 0
snapshots = contacts = 0
first = None
while True:
    now = time.monotonic()
    if now - start >= seconds:
        break
    if first is None and now - start >= 3:
        first = (tcp_info(), now, snapshots)
    try:
        chunk = s.recv(65536)
        if not chunk:
            break
        buf += chunk
        got, buf = frames(buf)
        for opcode, payload in got:
            if opcode == 1:
                hello = json.loads(payload)
                if hello.get("t") == "hello":
                    tick, tick_at = hello["tick"], time.monotonic()
            elif opcode == 2 and payload[0] == 3:
                snapshots += 1
                tick, tick_at = struct.unpack_from("<I", payload, 1)[0], time.monotonic()
            elif opcode == 2 and payload[0] == 2:
                contacts += 1
    except socket.timeout:
        pass
    if now - start >= sent / 60:
        stamp = tick + round((now - tick_at) * 120) + 2
        packet = struct.pack("<BBIIB", 1, client, stamp, tick, 9) + bytes(99)
        mask = os.urandom(4)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(packet))
        s.sendall(bytes([0x82, 0x80 | len(packet)]) + mask + masked)
        sent += 1

last, end = tcp_info(), time.monotonic()
a, t0, snaps0 = first
span = end - t0
print(f"over {span:.1f} s: {(snapshots - snaps0) / span:.1f} snapshots a second, {contacts} contact events in all")
for k in last:
    print(f"  {k}: {(last[k] - a[k]) / span:.1f} a second")
down = last["bytes received"] - a["bytes received"]
up = last["bytes sent and acknowledged"] - a["bytes sent and acknowledged"]
segs_in = last["segments in"] - a["segments in"]
segs_out = last["segments out"] - a["segments out"]
HEADERS = 52  # IPv4 20 + TCP 20 + the timestamp option 12
print(f"  server to client: {down * 8 / span / 1000:.1f} kbit/s of WebSocket frames, {(down + segs_in * HEADERS) * 8 / span / 1000:.1f} kbit/s with IPv4 and TCP headers")
print(f"  client to server: {up * 8 / span / 1000:.1f} kbit/s of WebSocket frames, {(up + segs_out * HEADERS) * 8 / span / 1000:.1f} kbit/s with IPv4 and TCP headers")
