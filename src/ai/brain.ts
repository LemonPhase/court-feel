import * as THREE from 'three';
import { PLAYER, type AiTuning } from '../config';
import { clamp, smooth01, wrapAngle, yawFromDir } from '../core/mathx';
import type { Athlete } from '../game/athlete';

/**
 * Steering helper: walk/run towards (x,z) with an arrive radius so the
 * athlete decelerates (no snapping), optionally facing a fixed yaw. `open`: with the hips to be
 * turned off that yaw (`stepFacing`), to the side nearer this one, not the side it opened to last.
 */
export function moveTo(
  a: Athlete,
  x: number,
  z: number,
  opts: { face?: number | null; open?: number; sprintDist?: number; arrive?: number; urgency?: number } = {},
): number {
  const dx = x - a.pos.x;
  const dz = z - a.pos.z;
  const d = Math.hypot(dx, dz);
  const arrive = opts.arrive ?? 0.55;
  const urgency = opts.urgency ?? 1;
  if (d < 0.04) {
    a.cmd.moveX = 0;
    a.cmd.moveZ = 0;
  } else {
    const m = clamp(d / arrive, 0, 1) * urgency;
    a.cmd.moveX = (dx / d) * m;
    a.cmd.moveZ = (dz / d) * m;
  }
  a.cmd.sprint = d > (opts.sprintDist ?? 2.2);
  // (the side it opened to is the one it last meant to face, not where the body has turned to so far)
  if (opts.face !== undefined)
    a.cmd.faceYaw = opts.face === null ? null : stepFacing(a.ai.footwork, opts.face, dx, dz, d, opts.open ?? a.cmd.faceYaw ?? a.yaw);
  else if (d > 1.2) a.cmd.faceYaw = yawFromDir(dx, dz);
  return d;
}

/**
 * Footwork (`AI.footwork`): nobody runs backwards. A move whose way is more than `back` rad from the
 * facing `face` turns the hips to `back` off the way: a side step, or a cross step with the eyes
 * still on the ball. Of the two sides it takes the one nearer `face` and the body (`yaw`) together,
 * so a move straight away from what it watches keeps the side it opened to rather than flipping
 * every step. The hips open as far as the move is long: all the way for one of `open` m or more, not
 * at all for the last `square` m, so they square up to `face` as they settle (no snap on arrival, and
 * no throwing the hips out and back for one step).
 */
export function stepFacing(F: AiTuning['footwork'], face: number, dx: number, dz: number, d = Math.hypot(dx, dz), yaw = face): number {
  if (d <= F.square) return face;
  const way = yawFromDir(dx, dz);
  if (Math.abs(wrapAngle(face - way)) <= F.back) return face;
  const cost = (c: number) => Math.abs(wrapAngle(c - face)) + Math.abs(wrapAngle(c - yaw));
  const left = wrapAngle(way + F.back);
  const right = wrapAngle(way - F.back);
  const hips = cost(left) <= cost(right) ? left : right;
  return wrapAngle(face + wrapAngle(hips - face) * smooth01((d - F.square) / (F.open - F.square)));
}

/** `from` turned towards `to`, by at most `max` rad either way */
export function turnedTo(from: number, to: number, max: number): number {
  return wrapAngle(from + clamp(wrapAngle(to - from), -max, max));
}

/** `yaw` moved towards `want` by at most `rate * dt` rad (a body turning only as fast as it needs to) */
export function easeYaw(yaw: number, want: number, rate: number, dt: number): number {
  return wrapAngle(yaw + clamp(wrapAngle(want - yaw), -rate * dt, rate * dt));
}

export function stop(a: Athlete, face?: number | null): void {
  a.cmd.moveX = 0;
  a.cmd.moveZ = 0;
  a.cmd.sprint = false;
  if (face !== undefined) a.cmd.faceYaw = face;
}

/** yaw that faces a world point */
export function faceToward(a: Athlete, x: number, z: number): number {
  return yawFromDir(x - a.pos.x, z - a.pos.z);
}

/** near enough to the net to go up and block (`AI.blockNet`): nobody blocks from out in the court */
export const atNet = (a: Athlete) => Math.abs(a.pos.z) <= a.ai.blockNet;

/**
 * When a blocker `d` m from its spot along the net leaves the floor, if it means to press at `press`:
 * not before now, and not before it has run within `reach` m of the spot (Infinity: only once the
 * attack at `tc` is hit, so it stays down). For the animator (`BlockPlan`).
 */
export function upAt(a: Athlete, now: number, press: number, d: number, reach: number, tc: number): number {
  // (up to speed from what it has, then at a run)
  const { accel, approachSpeed: top } = a.stats;
  const s = Math.max(0, d - reach);
  const v = Math.min(a.speed, top);
  const ramp = (top * top - v * v) / (2 * accel);
  const near = now + (s < ramp ? (Math.sqrt(v * v + 2 * accel * s) - v) / accel : (top - v) / accel + (s - ramp) / top);
  const at = Math.max(press, near);
  return at > tc ? Infinity : at + PLAYER.loadMin;
}

/** the yaw facing the net from a side */
export const netYaw = (side: 1 | -1) => (side === 1 ? 0 : Math.PI);

export function angleTo(a: Athlete, yaw: number): number {
  return Math.abs(wrapAngle(a.yaw - yaw));
}

export const _bv = new THREE.Vector3();
