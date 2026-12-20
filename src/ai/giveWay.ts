import { PLAYER } from '../config';
import { clamp } from '../core/mathx';
import type { Athlete } from '../game/athlete';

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
 * body there. Only the command changes: the athlete's own kinematics still decide how fast it can
 * sidestep. Giving way is by priority, not by collisions: athletes still don't collide physically,
 * so whoever plays the ball (or is committed to an approach or a jump) never gets bumped.
 */
export function giveWay(a: Athlete, mates: readonly Mate[]): void {
  if (a.state !== 'ground' && a.state !== 'land') return;
  const G = a.ai.giveWay;
  const top = a.cmd.sprint ? a.stats.approachSpeed : a.stats.shuffleSpeed;
  const wx = a.cmd.moveX;
  const wz = a.cmd.moveZ;
  if (crowding(a, mates, wx * top, wz * top) === 0) return;
  const len = Math.hypot(wx, wz);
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
    const cost =
      Math.hypot(cx - wx, cz - wz) +
      G.weight * crowding(a, mates, cx * top, cz * top) +
      G.wait * Math.max(0, len - Math.hypot(cx, cz)) +
      G.keep * Math.hypot(cx - a.vel.x / top, cz - a.vel.z / top);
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
    const dn = Math.hypot(rx, rz);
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
  const lag = Math.min(Math.hypot(a.vel.x - vx, a.vel.z - vz) / a.stats.accel, G.soon) / 2;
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
    const d = Math.hypot(rx + dx * t, rz + dz * t);
    if (d < G.room) sum += ((G.room - d) / G.room) * (1 - t / (2 * G.ahead)) * (m.firm ? 1 : 0.5);
  }
  return sum;
}

/**
 * Team-mates at the net (one of them in the air: a block, a quick) don't pass through each other:
 * a player moving into another stops at their shoulder (`PLAYER.shoulder`), the other holds. A
 * closing middle drifts into the seam and stops against its pin blocker. Applies to the user too.
 * While their set is in the air (`blocking`) everybody stops at a team-mate's shoulder on the floor
 * too: a block closes on the blocker beside it, never through them (a wing beside our middle on an
 * inside ball; a triple block, you or our far wing on our middle, the two going to the pin together).
 */
export function shoulderToShoulder(players: readonly Athlete[], blocking = false): void {
  const S = PLAYER.shoulder;
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      if (Math.abs(a.pos.z) > 1.5 || Math.abs(b.pos.z) > 1.5) continue;
      if (a.state !== 'air' && b.state !== 'air' && !blocking) continue;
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
