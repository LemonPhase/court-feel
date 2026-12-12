import { COURT, PLAYER } from '../config';
import type { Athlete } from './athlete';
import { keepToNet } from './netLimits';
import type { Chase } from './wideChase';

/** inside its own court (lines included): where a player is always allowed to be */
function inOwnCourt(a: Athlete): boolean {
  return a.pos.z * a.side >= 0 && Math.abs(a.pos.x) <= COURT.halfWidth && Math.abs(a.pos.z) <= COURT.halfLength;
}

/**
 * Opponents on the same side of the net never stand in each other (`PLAYER.shoulder` apart, centre
 * to centre), and the one in the other's way is the one moved (FIVB 10.1.2.2, 11.4.1; casebook 3.13,
 * 3.13.1). In a half its own team has the right of way; on a legal chase into the other free zone
 * (`chase`) the chasing team has it there, except against a player standing in their own court. The
 * net, the posts and the other court still stop a body moved (`keepToNet`): one held there moves
 * the other the rest of the way, so neither goes through the other. Bodies across the net from each
 * other (blockers face to face) are not touched. Called after the athletes have stepped.
 */
export function keepApart(athletes: readonly Athlete[], chase: Chase | null): void {
  const room = PLAYER.shoulder;
  for (let i = 0; i < athletes.length; i++) {
    for (let j = i + 1; j < athletes.length; j++) {
      const a = athletes[i];
      const b = athletes[j];
      if (a.side === b.side || a.pos.z * b.pos.z <= 0) continue;
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) >= room) continue;
      const half = a.pos.z > 0 ? 1 : -1;
      const owner = a.side === half ? a : b;
      const guest = owner === a ? b : a;
      const chasing = !!chase && chase.team === guest.side && !inOwnCourt(owner);
      const moved = chasing ? owner : guest;
      const stays = moved === owner ? guest : owner;
      if (moveOut(moved, stays, room)) moveOut(stays, moved, room);
    }
  }
}

/** `a` out of `b`'s way, `room` apart, its speed into `b` taken off; the net and the other court still hold it: true when they held it short */
function moveOut(a: Athlete, b: Athlete, room: number): boolean {
  let dx = a.pos.x - b.pos.x;
  let dz = a.pos.z - b.pos.z;
  let d = Math.hypot(dx, dz);
  if (d === 0) {
    // (one on top of the other: out the way it came)
    dx = a.prevPos.x - b.pos.x;
    dz = a.prevPos.z - b.pos.z;
    d = Math.hypot(dx, dz);
    if (d === 0) {
      dx = Math.sign(a.pos.x) || 1;
      dz = 0;
      d = 1;
    }
  }
  const nx = dx / d;
  const nz = dz / d;
  a.pos.x = b.pos.x + nx * room;
  a.pos.z = b.pos.z + nz * room;
  const into = a.vel.x * nx + a.vel.z * nz;
  if (into < 0) {
    a.vel.x -= into * nx;
    a.vel.z -= into * nz;
  }
  const x = a.pos.x;
  const z = a.pos.z;
  keepToNet(a);
  return a.pos.x !== x || a.pos.z !== z;
}
