import { PLAYER } from '../config';
import { clamp } from '../core/mathx';
import type { Athlete } from '../game/athlete';
import { hypot2 } from '../physics/hypot';

/** a team-mate, and whether they keep their line (playing the ball, or the user) */
export interface Mate {
  athlete: Athlete;
  firm: boolean;
}

/**
 * Steer `a` (walking to a spot) around its team-mates. Look ahead along both paths (its command at
 * its own top speed, their actual velocity): if nobody comes within `AI.giveWay.room`, it goes
 * straight there. Else it takes the heading, or the pause, that costs least: how far that is from
 * where it wants to go, and how far into each other's room it takes them. A team-mate who keeps
 * their line gets all the room; two walkers share it. Head-on, the side is whichever costs less by
 * a hair; once one has stepped, the other's room and `keep` hold both to it.
 * Because it weighs whole headings, and not a push away from each team-mate, a player leaving a
 * block just leaves (walking away from somebody opens the room by itself), two team-mates either
 * side never push it to a standstill, and the net side is only a way round if there is room for a
 * body there. At the net two walkers passing each other do not share the room: one goes round
 * behind the other (`roundAtNet`). Only the command changes: the athlete's own kinematics still
 * decide how fast it can sidestep. Giving way is by priority, not by collisions: athletes still
 * don't collide physically, so whoever plays the ball (or is committed to an approach or a jump)
 * never gets bumped.
 */
export function giveWay(a: Athlete, mates: readonly Mate[]): void {
  if (a.state !== 'ground' && a.state !== 'land') return;
  const G = a.ai.giveWay;
  const top = a.cmd.sprint ? a.stats.approachSpeed : a.stats.shuffleSpeed;
  const wx = a.cmd.moveX;
  const wz = a.cmd.moveZ;
  const room = roundAtNet(a, mates, wx * top, wz * top);
  if (crowding(a, room, wx * top, wz * top) === 0) return;
  const len = hypot2(wx, wz);
  // (standing on its spot it has no way of its own: the headings start anywhere)
  const ux = len > 0 ? wx / len : 1;
  const uz = len > 0 ? wz / len : 0;
  let best = Infinity;
  let mx = 0;
  let mz = 0;
  const weigh = (cx: number, cz: number) => {
    // the net stops it: what is left of that heading is the part along the net
    const gap = a.pos.z * a.side - PLAYER.feetOffNet;
    if (gap >= 0 && gap + cz * a.side * top * G.soon < 0) cz = (-a.side * gap) / (top * G.soon);
    const off = hypot2(cx - wx, cz - wz);
    const wait = G.wait * Math.max(0, len - hypot2(cx, cz));
    const keep = G.keep * hypot2(cx - a.vel.x / top, cz - a.vel.z / top);
    // (no cheaper than the best one with nobody in its way: who is, is what takes the time to work out)
    if (off + wait + keep >= best) return;
    const cost = off + G.weight * crowding(a, room, cx * top, cz * top) + wait + keep;
    // (a tie goes to the heading weighed first, but costs almost never tie: head-on, the side is
    // whichever costs less by a hair; once one has stepped, the other's room and `keep` hold both to it)
    if (cost >= best) return;
    best = cost;
    mx = cx;
    mz = cz;
  };
  weigh(wx, wz);
  weigh(0, 0);
  for (let i = 0; i < G.headings; i++) {
    // straight on, then a step to the right and one to the left, wider and wider
    const turn = ((2 * Math.PI) / G.headings) * (i % 2 ? (i + 1) / 2 : -i / 2);
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x = ux * c - uz * s;
    const z = uz * c + ux * s;
    weigh(x, z);
    weigh(x * G.slow, z * G.slow);
  }
  // and never walk into someone at arm's length: drop the part of the step that heads at them
  for (const m of mates) {
    const o = m.athlete;
    const rx = o.pos.x - a.pos.x;
    const rz = o.pos.z - a.pos.z;
    const dn = hypot2(rx, rz);
    if (o === a || dn >= G.touch || dn < 1e-6) continue;
    const at = (mx * rx + mz * rz) / dn;
    if (at <= 0) continue;
    mx -= (rx / dn) * at;
    mz -= (rz / dn) * at;
  }
  a.cmd.moveX = mx;
  a.cmd.moveZ = mz;
}

/**
 * How far into its team-mates' room going at (`vx`, `vz`) m/s takes `a`: for each, the share of
 * `room` gone at their closest from `soon` to `ahead` s on, the sooner the more (all of it for one
 * who keeps their line, half for a walker, who gives way too). 0: clear of everybody.
 */
function crowding(a: Athlete, mates: readonly Mate[], vx: number, vz: number): number {
  const G = a.ai.giveWay;
  // (its feet take time to get there: where that leaves it, against having gone that way at once)
  const lag = Math.min(hypot2(a.vel.x - vx, a.vel.z - vz) / a.stats.accel, G.soon) / 2;
  const x = a.pos.x + (a.vel.x - vx) * lag;
  const z = a.pos.z + (a.vel.z - vz) * lag;
  let sum = 0;
  for (const m of mates) {
    const o = m.athlete;
    if (o === a) continue;
    const rx = o.pos.x - x;
    const rz = o.pos.z - z;
    const dx = o.vel.x - vx;
    const dz = o.vel.z - vz;
    const v2 = dx * dx + dz * dz;
    const t = v2 > 0 ? clamp(-(rx * dx + rz * dz) / v2, G.soon, G.ahead) : G.soon;
    const nx = rx + dx * t;
    const nz = rz + dz * t;
    if (Math.abs(nx) >= G.room || Math.abs(nz) >= G.room) continue;
    const d = hypot2(nx, nz);
    if (d < G.room) sum += ((G.room - d) / G.room) * (1 - t / (2 * G.ahead)) * (m.firm ? 1 : 0.5);
  }
  return sum;
}

/**
 * At the net (both within `AI.giveWay.net` of it) there is one way round a team-mate, behind them:
 * the centre line is on the other side. Of two walking past each other there (going at each other
 * along the net), one goes round
 * behind: the one further off the net as they meet (on a tie, `AI.giveWay.tie`, the one on the
 * left as the team faces the net), settled for the two of them until they are clear
 * (`Athlete.rounds`). The one going round gives the other all the room, behind them; the other
 * keeps its line and leaves them the room. (Each went behind the other, and the two stepped back
 * together; two who met there with sides picked further off it kept them and stood side by side
 * until the ball came; and settled afresh each step, the one going round could become the nearer,
 * and the two stepped into each other: the opposite and the outside changing sides after the first
 * attack in a match, #183; "three players needing to pass each other with the net in the way",
 * play-test of #183, issue #186.) Returns the team-mates as `a` gives way to them.
 */
function roundAtNet(a: Athlete, mates: readonly Mate[], vx: number, vz: number): Mate[] {
  const G = a.ai.giveWay;
  const out: Mate[] = [];
  for (const m of mates) {
    const o = m.athlete;
    if (o === a) continue;
    // (clear: at their closest along both paths, out of each other's room)
    const rx = o.pos.x - a.pos.x;
    const rz = o.pos.z - a.pos.z;
    const dx = o.vel.x - vx;
    const dz = o.vel.z - vz;
    const v2 = dx * dx + dz * dz;
    const t = v2 > 0 ? clamp(-(rx * dx + rz * dz) / v2, 0, G.ahead) : 0;
    const atNet = Math.abs(o.pos.z) < G.net && Math.abs(a.pos.z) < G.net;
    if (!atNet || m.firm || Math.hypot(rx + dx * t, rz + dz * t) >= G.room) {
      a.rounds.delete(o);
      o.rounds.delete(a);
      out.push(m);
      continue;
    }
    let goes = a.rounds.get(o);
    // (only two who are changing sides along the net, going at each other along it. One who stands
    // there, two side by side going the same way, or apart, are given way to as anywhere)
    if (goes === undefined && (rx * dx >= 0 || vx * o.vel.x >= 0)) {
      out.push(m);
      continue;
    }
    if (goes === undefined) {
      const deeper = Math.abs(a.pos.z) - Math.abs(o.pos.z);
      goes = Math.abs(deeper) > G.tie ? deeper > 0 : (a.pos.x - o.pos.x) * a.side < 0;
      a.rounds.set(o, goes);
      o.rounds.set(a, !goes);
    }
    // going round: all the room is theirs. Keeping its line: they go round it, and none of it is
    if (goes) out.push({ athlete: o, firm: true });
  }
  return out;
}

/**
 * Team-mates at the net don't pass through each other when one of them is in the air (a block, a
 * quick) or is `blocking` (at the net to block, on the floor or loading its jump): a player moving
 * into another stops at their shoulder (`PLAYER.shoulder`), the other holds. A closing middle
 * drifts into the seam and stops against its pin blocker. Applies to the user too.
 *
 * On the floor it was only in the air: two blockers loading their jumps side by side stood 0.13 m
 * apart, one inside the other, and a blocker walked through an outside who had just landed (#52,
 * and "then fix the overlap anyway", issue #186). Two on the floor with nobody blocking are left
 * to `giveWay`: a middle runs its quick past its setter's shoulder, and holding it there would
 * move its take-off. While their set is in the air (`blocking` true for everybody) everybody stops
 * at a team-mate's shoulder on the floor too: a block closes on the blocker beside it, never through
 * them (a wing beside our middle on an inside ball; a triple block, you or our far wing on our
 * middle, the two going to the pin together).
 */
export function shoulderToShoulder(players: readonly Athlete[], blocking: boolean | ((a: Athlete) => boolean) = false): void {
  const holds = typeof blocking === 'function' ? blocking : () => blocking;
  const S = PLAYER.shoulder;
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const net = a.ai.giveWay.net;
      if (Math.abs(a.pos.z) > net || Math.abs(b.pos.z) > net) continue;
      if (a.state !== 'air' && b.state !== 'air' && !holds(a) && !holds(b)) continue;
      const dx = b.pos.x - a.pos.x;
      if (Math.abs(dx) >= S || Math.abs(a.pos.z - b.pos.z) >= S) continue;
      const dir = dx >= 0 ? 1 : -1;
      // who is closing: the one moving towards the other faster stops at the shoulder
      const va = a.vel.x * dir;
      const vb = -b.vel.x * dir;
      const mover = va >= vb ? a : b;
      const other = mover === a ? b : a;
      const side = mover === a ? -dir : dir;
      mover.pos.x = other.pos.x + side * S;
      // still moving into them: it moves with them now (no further)
      if ((other.vel.x - mover.vel.x) * side > 0) mover.vel.x = other.vel.x;
    }
}
