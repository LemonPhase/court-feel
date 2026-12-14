// A thin WebSocket room round the probe's `Room` (tests/probe/room.ts of the worktree, bundled by
// build.mjs). Throwaway: it shows three events end to end and nothing else. A socket is a player;
// a socket that closes hands its athlete to a brain at the next frame; a new socket is seated at
// the next dead ball; a socket that comes back with its token inside the grace period gets its
// athlete back; nothing depends on the first socket; a room with no sockets is closed after an idle
// timeout.
//
// What it is not: the hands of every seat are the probe's autopilots, run here in the server for
// the socket (a client sends no inputs), nothing of the play is sent to a client, and one process
// holds one room.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** one simulated frame (two fixed steps of 1/120 s), in ms of wall time */
const FRAME_MS = 1000 / 60;

/**
 * Start a room server.
 *
 * @param {object} o
 * @param {string} o.bundle the room bundle (build.mjs)
 * @param {string} o.wsDir a folder whose node_modules holds `ws`
 * @param {number} [o.port] 0: any free port
 * @param {number} [o.grace] how long a slot is kept for the socket that left it (s of play)
 * @param {number} [o.idleMs] how long a room with no sockets lives (ms of wall time)
 * @param {number} [o.seed]
 * @param {(line: string) => void} [o.log]
 */
export async function startServer(o) {
  const { WebSocketServer } = createRequire(path.join(o.wsDir, 'package.json'))('ws');
  const { Room } = await import(pathToFileURL(o.bundle).href);
  const grace = o.grace ?? 8;
  const idleMs = o.idleMs ?? 4000;
  const t0 = Date.now();
  const lines = [];
  /** @type {any} */
  let room = null;
  const stamp = () => {
    const wall = `wall +${((Date.now() - t0) / 1000).toFixed(2).padStart(6)} s`;
    return room
      ? `[tick ${String(room.tick).padStart(6)} · play ${room.sim.simTime.toFixed(2).padStart(6)} s · ${wall}]`
      : `[no room · ${wall}]`;
  };
  const log = (line) => {
    const full = `${stamp()} ${line}`;
    lines.push(full);
    (o.log ?? console.log)(full);
  };

  /** every socket that has said hello: its private token and a name for the log */
  const conns = new Map();
  /** token -> the name it was first given (the log never prints a token) */
  const names = new Map();
  /** what arrived since the last frame: it is applied between frames, never inside a step */
  const inbox = [];
  let seenEvents = 0;
  let score = '0:0';
  let phase = '';
  let frames = 0;
  let started = 0;
  let timer = null;
  let idleTimer = null;
  let closed;
  const done = new Promise((resolve) => (closed = resolve));

  const wss = new WebSocketServer({ port: o.port ?? 0 });
  await new Promise((resolve) => wss.once('listening', resolve));
  const port = wss.address().port;

  const send = (ws, msg) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  };
  const everyone = (msg) => {
    for (const ws of conns.keys()) send(ws, msg);
  };
  const socketOf = (token) => [...conns].find(([, c]) => c.token === token)?.[0];
  const slotLabel = (s) => `${s.side === 1 ? 'home' : 'away'} ${s.slot}`;
  /** who plays each of the twelve athletes: no token ever leaves the server but to its owner */
  const roster = () =>
    room.slots.map((s) => ({
      side: s.side,
      slot: s.slot,
      athlete: s.athlete.id,
      by: s.seat ? 'player' : 'ai',
      heldForReturn: !s.seat && s.reservedFor !== null,
    }));

  const closeRoom = (why) => {
    if (!room) return;
    clearInterval(timer);
    timer = null;
    const problems = room.problems();
    log(
      `ROOM CLOSED (${why}): ${room.counts.points} points played, ${room.mode.scoreHome}:${room.mode.scoreAway}, problems ${problems.length}`,
    );
    for (const p of problems.slice(0, 5)) log(`  problem: ${p}`);
    const summary = { points: room.counts.points, problems, events: room.events.slice(), ticks: room.tick };
    room = null;
    wss.close();
    closed({ lines, summary });
  };

  const watchIdle = () => {
    if (conns.size === 0 && room && !idleTimer) {
      log(`no sockets: the room closes in ${idleMs} ms unless one connects (the match goes on with twelve brains meanwhile)`);
      idleTimer = setTimeout(() => closeRoom('idle, no sockets'), idleMs);
    } else if (conns.size > 0 && idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
      log('a socket connected: the idle timer is off');
    }
  };

  const openRoom = () => {
    // nobody is in seat 0: the first socket joins like every other (the probe's "server" build)
    room = new Room({ seed: o.seed ?? 5, grace, takeover: 'fixed', joinWhen: 'deadBall' });
    started = Date.now();
    frames = 0;
    seenEvents = 0;
    timer = setInterval(tickLoop, FRAME_MS / 2);
    log(`ROOM OPENED: twelve brains, seed ${o.seed ?? 5}, grace ${grace} s, idle timeout ${idleMs} ms`);
  };

  const hello = (ws, msg) => {
    if (!room) openRoom();
    const name = msg.name ?? `socket ${conns.size + 1}`;
    let token = typeof msg.token === 'string' ? msg.token : null;
    let resumed = false;
    if (token && names.has(token)) {
      const r = room.reconnect(token, msg.when === 'now' ? 'now' : 'deadBall');
      resumed = r !== 'refused';
      if (resumed)
        log(
          `${name} is back with their token: ${r === 'seated' ? 'seated at once' : 'their athlete is theirs again at the next dead ball'}`,
        );
      else log(`${name} is back with their token, after the grace period: refused, they join as a newcomer`);
    }
    if (!resumed) {
      token = randomUUID();
      names.set(token, name);
      room.join(token, msg.want ?? {});
      const want = msg.want ? slotLabel(msg.want) : 'any place';
      log(`${name} connected and asks for ${want}: held until the next dead ball (the point is at "${room.mode.pointPhase}")`);
    }
    conns.set(ws, { token, name });
    send(ws, { type: 'welcome', tick: room.tick, token, resumed, grace, roster: roster(), score });
    watchIdle();
  };

  const bye = (ws, seenAt) => {
    const c = conns.get(ws);
    if (!c) return;
    conns.delete(ws);
    if (room) {
      const s = room.slotOf(c.token);
      const seated = !!s?.seat;
      room.leave(c.token);
      log(
        seated
          ? `${c.name}'s socket closed (seen at tick ${seenAt}): their seat on ${slotLabel(s)} is gone, a brain steps the athlete from tick ${room.tick + 1}`
          : `${c.name}'s socket closed (seen at tick ${seenAt}): they had no seat`,
      );
    }
    watchIdle();
  };

  /** what the room did this frame, as messages */
  const publish = () => {
    for (; seenEvents < room.events.length; seenEvents++) {
      const e = room.events[seenEvents];
      const who = names.get(e.token) ?? e.token;
      const at = e.side ? slotLabel(e) : '';
      if (e.type === 'takeover') {
        const note = e.note ? `, ${e.note}` : '';
        log(`TAKEOVER (tick ${e.tick}): a brain plays ${at} (was ${who}'s, in the middle of "${e.moment}", point at "${e.phase}"${note})`);
        everyone({ type: 'takeover', tick: e.tick, side: e.side, slot: e.slot, moment: e.moment, heldForReturn: grace });
      } else if (e.type === 'join' || e.type === 'reconnect') {
        const s = room.at(e.side, e.slot);
        const word = e.type === 'join' ? 'SEATED' : 'RESEATED';
        log(`${word} (tick ${e.tick}): ${who} plays ${at} (athlete ${s.athlete.id}), point at "${e.phase}", ball live: ${e.live}`);
        const ws = socketOf(e.token);
        const type = e.type === 'join' ? 'seated' : 'reseated';
        if (ws) send(ws, { type, tick: e.tick, side: e.side, slot: e.slot, athlete: s.athlete.id, phase: e.phase });
      } else if (e.type === 'grace-over') {
        log(`GRACE OVER (tick ${e.tick}): ${at} is no longer kept for ${who}`);
      } else if (e.type === 'join-refused') {
        log(`REFUSED (tick ${e.tick}): no open place for ${who}`);
        const ws = socketOf(e.token);
        if (ws) send(ws, { type: 'refused', tick: e.tick, reason: e.note });
        continue;
      } else continue;
      everyone({ type: 'roster', tick: e.tick, roster: roster() });
    }
    // where the point is: a client that knows it can tell a newcomer how long they will wait
    if (room.mode.pointPhase !== phase) {
      phase = room.mode.pointPhase;
      everyone({ type: 'phase', tick: room.tick, phase, serving: room.mode.servingSide });
    }
    const now = `${room.mode.scoreHome}:${room.mode.scoreAway}`;
    if (now !== score) {
      score = now;
      log(`point: ${score} (${room.humans.length} players, ${12 - room.humans.length} brains)`);
      everyone({ type: 'point', tick: room.tick, home: room.mode.scoreHome, away: room.mode.scoreAway });
    }
  };

  function tickLoop() {
    if (!room) return;
    // as many frames as wall time has earned (at most four at once: a stall is not played back in a burst)
    const due = Math.min(Math.floor((Date.now() - started) / FRAME_MS) - frames, 4);
    for (let i = 0; i < due; i++) {
      for (const m of inbox.splice(0)) {
        if (m.kind === 'hello') hello(m.ws, m.msg);
        else bye(m.ws, m.tick);
        if (!room) return;
      }
      if (!room.frame()) {
        log(`EXCEPTION: ${room.game.errors.join(' | ')}`);
        closeRoom('the simulation threw');
        return;
      }
      frames++;
      publish();
    }
    frames = Math.max(frames, Math.floor((Date.now() - started) / FRAME_MS) - 4);
  }

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg?.type !== 'hello' || conns.has(ws)) return;
      // the very first socket opens the room: there is no frame loop yet to take it from the inbox
      if (!room) hello(ws, msg);
      else inbox.push({ kind: 'hello', ws, msg });
    });
    ws.on('close', () => {
      if (room) inbox.push({ kind: 'bye', ws, tick: room.tick });
    });
    ws.on('error', () => {});
  });

  return { port, done, lines };
}
