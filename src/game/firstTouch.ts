import { CONTACT } from '../config';
import { clamp, clamp01, lerp, smoothstep } from '../core/mathx';
import { R, type V3 } from '../physics/ball';
import type { BallPredictor } from '../physics/predict';
import type { Grade, PassForm } from './athlete';

// The first touch: how hard a ball is to pass, how a pass spreads from its aim, how the ball itself
// comes off the arms (`CONTACT.firstTouch`, docs/adr/0017). The contact system reads the ball and
// the passer into a `FirstTouchRead` and plays the pass with these; nothing here keeps state, and
// every draw comes from the dice it is given (the simulation's seeded stream).
//
// A first touch is aimed for the player, then spread by the ball and the timing. Turned down: an
// outcome table (grade and difficulty to a zone, then a spot), which hits the published shares
// exactly but plays like dice; and the platform's bounce alone, the most honest physics, which lets
// a perfectly timed press go anywhere. The player does not aim the pass: on a real court the arms
// aim it, which a key press cannot. Two things are bent on purpose. A Perfect press is always a
// good ball (`CONTACT.firstTouch.cap`): a real pro still shanks a 100 km/h serve now and then, but
// in a game the timing is all the player controls, and a perfect press that ends out of system
// reads as unfair, not real (MatusGib, 2026-12-05): tests/firstTouch.test.ts holds that rule. And
// the all-AI shares are tuned to elite men's plus about 10 points in system, taken from out of
// system and errors, so rallies still happen. No test holds that allowance: it is measured, in
// docs/first-touch/research.md (section 7) and by the probe run by hand
// (tests/firstTouch.probe.test.ts).

/** what a passer meets: the ball and the touch, as `firstTouchDifficulty` reads them */
export interface FirstTouchRead {
  /** the ball's speed at the platform (m/s) */
  speed: number;
  /** its topspin about the axis square to its flight (rad/s; backspin is negative) */
  topspin: number;
  /** how much it floats (its knuckle, 0-1) */
  float: number;
  /** how hard a float is breaking at the touch (0-1) */
  breaking?: number;
  /** the passer's speed toward or away from the net, and along it, as a share of a full run */
  forward: number;
  sideways: number;
  /** how far down the ball is met: 0 at a standing platform's height, 1 at the floor */
  low: number;
  form: PassForm;
  /** how far out on the arms (or hands) it is met: 0 the middle, 1 the rim of the reach */
  off: number;
  /** a `high` dig off the open hands (not one arm, or the platform beside the ribs) */
  open?: boolean;
}

/** how high off the feet a standing passer this tall (m) meets a ball coming at `speed` m/s (`CONTACT.passHeight`) */
export function passHeight(tall: number, speed: number): number {
  const P = CONTACT.passHeight;
  return tall * lerp(P.easy, P.hard, smoothstep(P.speed[0], P.speed[1], speed));
}

const _v: V3 = { x: 0, y: 0, z: 0 };

/**
 * when the ball comes down onto the platform of a standing passer this tall (s; -1: it does not, or it is
 * lower already): an easy one at the waist, or with `waist` off as low as a hard one, a moment later
 */
export function platformArrival(flight: BallPredictor, tall: number, now: number, waist = true): number {
  const over = CONTACT.passHeight.over;
  const low = flight.descendThrough(passHeight(tall, Infinity) + over, now);
  if (low < 0 || !waist) return low;
  const v = flight.velAt(low, _v);
  const t = flight.descendThrough(passHeight(tall, Math.hypot(v.x, v.y, v.z)) + over, now);
  return t > 0 ? t : low;
}

/** how hard the ball itself is, its pace, spin and float, whoever meets it and however (`CONTACT.firstTouch`) */
export function ballDifficulty(r: FirstTouchRead): number {
  const F = CONTACT.firstTouch;
  return (
    F.speedW * clamp((r.speed - F.speed[0]) / (F.speed[1] - F.speed[0]), 0, F.speedTop) +
    F.topspinW * clamp01(r.topspin / F.topspinFull) * clamp01((r.speed - F.topspinSpeed[0]) / (F.topspinSpeed[1] - F.topspinSpeed[0])) +
    clamp01(r.float) * (F.floatW + F.floatBreakW * clamp01(r.breaking ?? 0)) * (r.form === 'hands' ? F.floatOn.hands : F.floatOn.arms)
  );
}

/** how hard the ball is to pass: 0 an easy ball, about 1 the hardest serve a passer meets, more off a dive (`CONTACT.firstTouch`) */
export function firstTouchDifficulty(r: FirstTouchRead): number {
  const F = CONTACT.firstTouch;
  const H = CONTACT.handsPass;
  return (
    ballDifficulty(r) +
    F.forwardW * clamp01(r.forward) +
    F.sidewaysW * clamp01(r.sideways) +
    F.lowW * clamp01(r.low) +
    F.form[r.form] +
    (r.open ? F.openHands : 0) +
    // (fingers give on a ball harder than they hold)
    (r.form === 'hands' ? H.hard * clamp01((r.speed - CONTACT.handsMaxSpeed) / (H.gone - CONTACT.handsMaxSpeed)) : 0) +
    F.offW * clamp01(r.off)
  );
}

/** a pass's draw from its aim: off the net (`depth`, + away from it), along it (`side`) and in apex (m) */
export interface PassSpread {
  depth: number;
  side: number;
  apex: number;
}

/**
 * The spread of a pass from its aim, drawn: by the grade of the touch, how hard it was to pass
 * (`d`, `firstTouchDifficulty`) and how hard the ball itself was (`ball`, `ballDifficulty`), the
 * passer's ball control (0-1) and the form (the hands are the most accurate). `gauss` is a standard
 * normal draw.
 */
export function passSpread(
  grade: Grade,
  d: number,
  ball: number,
  control: number,
  form: PassForm,
  gauss: () => number,
  out: PassSpread,
): PassSpread {
  const F = CONTACT.firstTouch;
  const S = F.spread[grade];
  // (an easy ball, a free ball most of all, is passed tighter, however it is met, and the better
  // timed the tighter: `easy`)
  const easy = lerp(F.easy.share[grade], 1, clamp01(ball / F.easy.d));
  const k = (1 + F.grow * d * d) * easy * (F.skill[0] - F.skill[1] * control) * (form === 'hands' ? F.handsSpread : 1);
  const g = gauss();
  // (a miss toward the net is a smaller one: a passer keeps it off the net)
  out.depth = g * S.depth * k * (g < 0 ? F.tight : 1);
  out.apex = gauss() * S.apex * k;
  out.side = gauss() * S.side * k;
  return out;
}

/** how much of a first touch comes off the arms the way the ball bounces, not where it was aimed */
export function bounceShare(grade: Grade, d: number): number {
  const B = CONTACT.firstTouch.bounce;
  return Math.min(B.max, B.share[grade] * d);
}

/**
 * The ball `vin` off a platform whose face points along `face`, into `out`: the part of it into the
 * face back off it at `rebound` of its speed, the part across it on at `slide`. A ball already going
 * the face's way has nothing to bounce off: that part carries on. Shared by the first touch (the
 * face turned to send the ball to its aim, `platformFace`) and a fast ball sent over
 * (`CONTACT.overControl`, the face turned to the aim). False (and `out` untouched) with no face.
 */
export function platformBounce(vin: V3, face: V3, rebound: number, slide: number, out: V3): boolean {
  const n = Math.hypot(face.x, face.y, face.z);
  if (n <= 0) return false;
  const nx = face.x / n;
  const ny = face.y / n;
  const nz = face.z / n;
  const into = vin.x * nx + vin.y * ny + vin.z * nz;
  // (into the face: back off it at `rebound`; already going the face's way: on as it was)
  const along = into < 0 ? -rebound * into : into;
  out.x = slide * (vin.x - into * nx) + along * nx;
  out.y = slide * (vin.y - into * ny) + along * ny;
  out.z = slide * (vin.z - into * nz) + along * nz;
  return true;
}

/**
 * Which way a passer turns the platform to send a ball coming at `vin` off at `aim`: square to the
 * line between the two (the face's normal along `aim - vin`, as a mirror sends a ball). A hard spike
 * dug up is met with the arms facing it, not facing where it is going. Into `out`.
 */
export function platformFace(vin: V3, aim: V3, out: V3): V3 {
  out.x = aim.x - vin.x;
  out.y = aim.y - vin.y;
  out.z = aim.z - vin.z;
  return out;
}

/**
 * The spin's kick off the arms, added to `out`: a spinning ball's surface slides across the
 * platform (its face along `face`) and the arms' friction sends the ball the other way,
 * `CONTACT.firstTouch.spinKick` of the slip. A topspin serve's surface slides down the arms, so it
 * comes off higher and back toward the passer.
 */
export function spinKick(w: V3, face: V3, out: V3): void {
  const n = Math.hypot(face.x, face.y, face.z);
  if (n <= 0) return;
  const nx = face.x / n;
  const ny = face.y / n;
  const nz = face.z / n;
  // the surface at the contact (-R n from the centre) moves at w x (-R n); the friction pushes the
  // ball against that: + R (w x n)
  const F = CONTACT.firstTouch;
  const k = F.spinKick * R;
  // (the part of it along the floor the passer, who knows a spin serve kicks, mostly angles out: `kickFloor` of it is left)
  out.x += k * (w.y * nz - w.z * ny) * F.kickFloor;
  out.y += k * (w.z * nx - w.x * nz);
  out.z += k * (w.x * ny - w.y * nx) * F.kickFloor;
}

/** the pass's spin: `CONTACT.firstTouch.spinKeep` of the ball's own, plus the contact's own draw */
export function passSpin(win: V3, gauss: () => number, out: V3): V3 {
  const F = CONTACT.firstTouch;
  out.x = win.x * F.spinKeep + gauss() * F.spinNoise;
  out.y = win.y * F.spinKeep;
  out.z = win.z * F.spinKeep + gauss() * F.spinNoise;
  return out;
}

/** blend `out` toward `b` by `k` (0-1), in place */
export function blendInto(out: V3, b: V3, k: number): void {
  out.x = lerp(out.x, b.x, k);
  out.y = lerp(out.y, b.y, k);
  out.z = lerp(out.z, b.z, k);
}
