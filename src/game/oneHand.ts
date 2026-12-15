import * as THREE from 'three';
import { BALL, CONTACT } from '../config';
import { dirFromYaw, rightFromYaw } from '../core/mathx';

/**
 * The one-hand set (CONTACT.oneHand): which balls, which hand, which way. Pure: the AI setter
 * (SetterBrain, TeamAI) and your set (ContactSystem) ask it, and the body draws what it says.
 */

/**
 * A ball for one hand: its centre past the net by more than `CONTACT.oneHand.over` as it comes to
 * the hands (two hands can't get round it), but not wholly past it (a centre more than a radius
 * over is theirs to play: rule 11.4.1).
 */
export function oneHandBall(ball: { z: number }, side: 1 | -1): boolean {
  const past = -ball.z * side;
  return past > CONTACT.oneHand.over && past <= BALL.radius;
}

/** the hand nearer the net for a player facing `yaw` on `side`'s court, whichever hand they write with */
export function netHand(yaw: number, side: 1 | -1): 'L' | 'R' {
  // (the net is at -z from the home court, +z from the away court)
  return rightFromYaw(yaw, _v).z * -side > 0 ? 'R' : 'L';
}

/** a set sent from `from` to `target` by a player facing `yaw`: a push in front, or a flick back over the head */
export function oneHandKind(from: { x: number; z: number }, target: { x: number; z: number }, yaw: number): 'front' | 'back' {
  const f = dirFromYaw(yaw, _v);
  return f.x * (target.x - from.x) + f.z * (target.z - from.z) >= 0 ? 'front' : 'back';
}

const _v = new THREE.Vector3();
