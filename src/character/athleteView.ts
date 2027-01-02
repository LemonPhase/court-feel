import * as THREE from 'three';
import { AI, BALL, BLOCK, CHARACTER, CONTACT, COURT, PLAYER, SERVE_FORM, SIM, TIMING } from '../config';
import { angleLerp, approach, clamp, clamp01, damp, dirFromYaw, easeOutCubic, lerp, smooth01, smoothstep, wrapAngle } from '../core/mathx';
import type { Action, Athlete } from '../game/athlete';
import { stopsShort } from '../game/ballEntity';
import { blockFacing, sideLean } from '../game/blockHands';
import { blockForm } from './blockForm';
import { armRoom, newRod, type Rod } from './bodyRoom';
import { BlockSteps } from './blockSteps';
import { flexMuscles, stepShake, type Shake } from './muscles';
import { netHand } from '../game/oneHand';
import { SETTER_TARGET } from '../game/plays';
import { HANDS_FWD, HANDS_UP } from '../game/setJump';
import { pastTheNet } from '../game/netLimits';
import type { BallPredictor } from '../physics/predict';
import { CURL, DIGITS, FINGER_END, FINGER_JOINT, FINGER_ROOT, FINGERS, THUMB_JOINT, thumbPath } from './hand';
import { atArms, comesAt, fromHands } from '../game/digForm';
import { passHeight } from '../game/firstTouch';
import { dimsFor } from '../game/proportions';
import { fallKnee, fallTime, handWrist, highMeet, toFloor, wingArm } from './digMotion';
import { handSpot, type Lunge } from '../game/pancake';
import { DIVE, diveClock, diveKeys, divePose, newDivePose } from './diveMotion';
import {
  clearance,
  footReach,
  goRound,
  rolled,
  rollToReach,
  setAnkle,
  startStep,
  stepLeft,
  swingFoot,
  takeFoot,
  turnFoot,
  type FootState,
  within,
} from './footing';
import { ServeMotion } from './serveMotion';
import { HitMotion } from './hitMotion';
import { ankleFloor, hurdleArm, hurdleFoot, hurdleLean, trailOut, type HurdleFoot } from './hurdleMotion';
import { duckPose } from './duckMotion';
import { armTwist, handOn, inRange, swivel, type ArmTwist } from './swivel';
import { orientBone, setWorldQuat, softReach, armIK, twoBoneIK } from './ik';
import { poseFrom } from './joint';
import { armUnderBall, knock, PassMotion, platformReach } from './passMotion';
import { buildRig, type BodyLook, type BoneName, type Kit, type Rig } from './rig';
import {
  newSetStyle,
  setAfter,
  setFall,
  sink,
  setDriveBefore,
  setGive,
  setPush,
  setRaise,
  setRiseInto,
  setStyle,
  setTurn,
  setTurned,
  type SetAfter,
  type SetPush,
  type SetStyle,
  type SetTurn,
  type HandTouch,
} from './setMotion';

/**
 * Procedural animation for one athlete. Every frame:
 *  1. torso pose (crouch, lean, twist) from locomotion + state + action
 *  2. feet: planted world positions, with a step now and then (idle) or a
 *     gait cycle's (moving), a two-step plant (jump load), body-relative in air
 *  3. arms: wrist targets authored relative to the shoulders and blended per
 *     situation; the hitting hand is IK'd onto the actual contact point
 *  4. head look-at towards the ball
 * Wrist/elbow/knee placement is all analytic two-bone IK. Arms are authored as
 * wrist positions, not joint angles: blends become arcs in space, and putting
 * the hand on the contact point is the same IK.
 */

type V = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

interface ArmState {
  /** the hand's shape: how far the fingers curl at each joint, how far they are spread, where the thumb is */
  shape: HandShape;
  /** wrist offset from shoulder in body frame (lat, up, fwd), metres */
  w: V;
  pole: V;
  palm: V;
  rate: number;
  /** wrist flexion (rad): + snaps the fingers over towards the palm, - cocks the hand back */
  flex: number;
}

/** where in a hand set the body is this frame (one for the trunk, the legs and both arms) */
interface SetMoment {
  /** a set has the body */
  on: boolean;
  /** the set (or the one just over) */
  act: Athlete['action'];
  /** 0..1 how much the set has the body: up with the hands, down as the arms come down */
  w: number;
  /** 0..1 the hands up into the window */
  prep: number;
  released: boolean;
  /** s since the ball left the hands */
  ts: number;
  /** s until the ball reaches the hands, and where (`arriving`: it is coming down onto them) */
  tArr: number;
  arrive: V;
  arriving: boolean;
  /** 0..1 the hands down with the ball as it arrives (the AI's) */
  give: number;
  /** your own: the ball loading in the hands, and how far into the load (0..1) */
  absorbing: boolean;
  absorb: number;
  /** 0..1 the legs' drive */
  legs: number;
  /** the ball left the hands with the feet on the floor (not a jump set): the arms come down sooner */
  floor: boolean;
  push: SetPush;
  after: SetAfter;
  style: SetStyle;
}

/** wind-up power 0..1 after holding since t0 (mirrors ContactSystem.chargeFor) */
function windupCharge(t0: number, now: number): number {
  return clamp01((now - t0 - TIMING.tapThreshold) / (TIMING.chargeFull - TIMING.tapThreshold));
}

/** drawn-bow torso for a wind-up of charge 0..1: chest turned away, back arched (the swing starts from here) */
const _wt = { chestY: 0, spineX: 0, chestX: 0, hipsY: 0 };
function windupTorso(ch: number): typeof _wt {
  _wt.chestY = -0.5 - 0.32 * ch;
  _wt.spineX = 0.14 + 0.15 * ch;
  _wt.chestX = 0.16 + 0.09 * ch;
  _wt.hipsY = -0.12 - 0.09 * ch;
  return _wt;
}
/** a serving arm: the way its upper arm, its forearm and its elbow point, and its palm faces (world) */
const _su = new THREE.Vector3();
const _sf = new THREE.Vector3();
const _se = new THREE.Vector3();
const _sp = new THREE.Vector3();
const _ck1 = new THREE.Vector3();
const _ck2 = new THREE.Vector3();

const _hf: HurdleFoot = { lat: 0, fwd: 0, below: 0 };
const _ha = { w: [0, 0, 0] as [number, number, number], pole: [0, 0, 0] as [number, number, number] };

const ARM_KEYS = {
  ready: { w: [-0.025, -0.19, 0.17], pole: [0.8, -0.35, -0.6] },
  relaxed: { w: [0.02, -0.29, 0.03], pole: [0.2, 0, -1] },
  plantBack: { w: [0.03, -0.17, -0.21], pole: [0.3, 0, 1] },
  swingUp: { w: [0.04, 0.3, 0.1], pole: [0.6, -0.3, -0.8] },
  cock: { w: [-0.02, 0.105, -0.055], pole: [1, 0.6, -0.55] },
  /** fully drawn bow-and-arrow: elbow high and back (full wind-up charge) */
  cockDeep: { w: [-0.01, 0.15, -0.135], pole: [1, 0.85, -0.35] },
  /** start of the whip: the elbow drives up and forward while the hand trails behind the head */
  lag: { w: [-0.03, 0.06, -0.17], pole: [0.45, 1, 0.5] },
  over: { w: [0.06, 0.33, -0.06], pole: [1, 0.3, -0.6] },
  follow: { w: [-0.13, -0.2, 0.15], pole: [1, 0, -0.4] },
  /** a full-power swing finishes further across and down, by the opposite hip */
  followDeep: { w: [-0.19, -0.3, 0.09], pole: [1, 0.1, -0.3] },
  followMid: { w: [-0.02, 0.06, 0.3], pole: [1, 0, -0.5] },
  offFollow: { w: [0.03, -0.18, 0.07], pole: [0.6, 0, -1] },
  /** hands together over the net: wrists inside the shoulder line, under a ball-width apart */
  block: { w: [-0.04, 0.305, 0.07], pole: [1, -0.35, -0.6] },
  pass: { w: [-0.098, -0.24, 0.19], pole: [1, -0.8, 0.2] },
  /** waiting low for a ball to pass: the hands apart in front of the knees, the arms hanging loose out of rounded shoulders */
  receive: { w: [-0.02, -0.275, 0.12], pole: [1, -0.1, -0.7] },
  /** waiting for an easy one, nearly standing: the hands loosely together in front of the thighs */
  passSoft: { w: [-0.075, -0.285, 0.09], pole: [1, -0.1, -0.7] },
  /** just after a pass, the ball on its way: the hands apart, still up in front of the chest, the elbows bent */
  passUp: { w: [-0.035, -0.15, 0.17], pole: [0.9, -0.5, -0.5] },
  /** a hard ball over the platform: the arm a chicken wing leaves free, low and out for balance; the open hands, the elbows bent under them */
  passFree: { w: [0.15, -0.2, 0.1], pole: [0.9, -0.2, -0.8] },
  passHands: { w: [-0.04, 0.1, 0.16], pole: [0.45, -1, 0.5] },
  /** the hands up in the setter's window: the elbows out and down, wide of the hands and a little back, the forearms up into the cocked wrists (the wrists are IK'd onto the ball) */
  /** the hands at the forehead, the elbows out and a little ahead: seen from the side as bent as on film (tests/setFilm.test.ts) */
  setPrep: { w: [-0.04, 0.17, 0.085], pole: [0.96, -0.7, 0.19] },
  /** a setter waiting for the pass to come down: the hands ahead of the chin, open, the elbows at 100 degrees (on film, as the movement to the ball starts: Ridgway and Wilkerson 1986, table 1) */
  setReady: { w: [-0.035, 0.0, 0.215], pole: [1, -0.9, 0.05] },
  /** the plant of a set jump: the hands in front of the chest, close to the body, elbows out and down (they go up from there with the jump) */
  setLoad: { w: [-0.05, -0.065, 0.12], pole: [1, -0.7, 0.05] },
  /** a set's arms coming down: halfway the hands pass apart in front of the chest, the elbows bent and dropping under them */
  setDown: { w: [0.04, -0.03, 0.15], pole: [0.35, -1, 0.1] },
  /** ...a two-hand set's: still ahead of the chin, the elbows at about 100 degrees and out a little (a coach's sets on film: `CHARACTER.set.fall`) */
  setFall: { w: [0.0, 0.055, 0.225], pole: [0.8, -1, -0.05] },
  toss: { w: [0.0, 0.31, 0.12], pole: [1, -0.3, -0.5] },
  land: { w: [0.04, -0.13, 0.13], pole: [0.6, -0.2, -0.8] },
  /** coming down after the hit: arms loose, a little ahead of the hips for balance */
  descend: { w: [0.045, -0.215, 0.085], pole: [0.7, -0.1, -0.75] },
  airNeutral: { w: [0.07, 0.12, 0.1], pole: [1, -0.2, -0.6] },
} as const;

type ArmKey = keyof typeof ARM_KEYS;

/**
 * First-person view-model overrides: the same motions, nudged forward/down so
 * the player's own hands are actually in view (block hands at the top of the
 * screen, the cocked hitting hand peeking in before the swing).
 */
const FP_KEYS: Partial<Record<ArmKey, { w: readonly number[]; pole: readonly number[] }>> = {
  block: { w: [-0.035, 0.2, 0.25], pole: [1, -0.45, -0.4] },
  cock: { w: [0.04, 0.17, 0.06], pole: [1, 0.4, -0.5] },
  cockDeep: { w: [0.075, 0.215, 0.015], pole: [1, 0.7, -0.4] },
  lag: { w: [0.05, 0.16, -0.05], pole: [0.5, 1, 0.4] },
  over: { w: [0.07, 0.28, 0.12], pole: [1, 0.3, -0.6] },
  pass: { w: [-0.09, -0.18, 0.25], pole: [1, -0.8, 0.2] },
  swingUp: { w: [0.05, 0.2, 0.22], pole: [0.6, -0.3, -0.8] },
  toss: { w: [0.02, 0.2, 0.24], pole: [1, -0.3, -0.5] },
  setPrep: { w: [-0.075, 0.165, 0.2], pole: [1, -0.4, 0.1] },
};

export class AthleteView {
  readonly rig: Rig;
  readonly root: THREE.Group;
  private H: number;
  private arms: [ArmState, ArmState];
  private feet: [FootState, FootState];
  /** per hand (left, right): each finger's three bones, base first, then the thumb's */
  private digits: [THREE.Bone[], THREE.Bone[]];
  private gaitPhase = 0;
  private gaitW = 0;
  /** how far the gait is a run rather than a walk (0..1), and each foot's share of its stride on the floor (`CHARACTER.gait`) */
  private runW = 0;
  private duty: number = CHARACTER.gait.walkDuty;
  /** where in a side step's pair the feet are (0..1), and how far the legs are into side-stepping (`CHARACTER.shuffle`) */
  private shufflePhase = 0;
  private shuffleW = 0;
  /** time since the last small step on the spot, and the foot that takes the next one (`CHARACTER.rhythm`) */
  private rhythmT = 0;
  private rhythmFoot = 0;
  /** how far into the low covering stance the body is (eased from Athlete.low) */
  private lowW = 0;
  /** how far into the ready stance the body is (eased from Athlete.alert), and what loosens it (`CHARACTER.loose`) */
  private readyW = 0;
  private prevVel = v3();
  private accS = v3();
  private lastYaw = 0;
  private yawRate = 0;
  private lastPos = v3();
  /** how far the body moved since the last frame */
  private rootMove = v3();
  private velS = v3();
  /** the legs' soft parts after a landing (muscles.ts), and how fast the body was going up (m/s) a frame ago */
  private readonly shake: Shake = { x: 0, v: 0 };
  private fell = 0;
  /** the split step's hop this frame (m): the body and the feet leave the floor together */
  private hop = 0;
  private body = { drop: 0, spineX: 0, chestX: 0, chestY: 0, hipsY: 0, hipsX: 0, hipsZ: 0, chestZ: 0 };
  /** the way the body is drawn facing, how fast it is turning (rad/s), and whether its feet have let go of the way they stood (`CHARACTER.turn`) */
  private yaw = 0;
  private turnV = 0;
  /** ...that way without a set's turn (`CHARACTER.set.turn`): `yaw` is this and `setOff`, the hips' part of the turn */
  private way = 0;
  private setOff = 0;
  /**
   * The turn of the set the body is in: the way the shoulders end up facing (world yaw), how far (rad) the chest is round past the
   * hips, how much of it is done (the hips, the chest; `from`: by the push), whether the ball has gone, how far it goes to the side
   */
  private readonly st = { to: 0, chest: 0, hipsDone: 0, chestDone: 0, from: 0, sent: false, side: 0 };
  /** the way a blocker's hips are drawn facing (world yaw) */
  private hipsWay = 0;
  private turning = false;
  private headYaw = 0;
  private headPitch = 0;
  private initialized = false;
  private prevState = '';
  private landT = -10;
  private landImpact = 0;
  private loadFeetInit = false;
  private hideHead = false;
  private fpApplied = false;
  /**
   * Where the simulation takes a pass and a set for this athlete (the ball's centre at the touch is the
   * point of its path nearest these). The game keeps them current; without them the arms' own pose is used.
   */
  passZone: V | null = null;
  /** how much further than the arms alone the platform reaches (m): your aim assist */
  passHelp = 0;
  /** where the ball will be, as the simulation works it out, spin and drag and all (none: it just falls) */
  flight: BallPredictor | null = null;
  setZone: V | null = null;
  /** speed (m/s) of the ball coming into the pass or set in hand, and the direction and speed it left on */
  private ballIn = 0;
  private ballOut = v3(0, 1, 0);
  private ballOutSpeed = 0;
  private touched: unknown = null;
  /** the set the body is in this frame (issue #132, setMotion.ts) */
  private sm: SetMoment = {
    on: false,
    act: null,
    w: 0,
    prep: 0,
    released: false,
    ts: 0,
    tArr: Infinity,
    arrive: v3(),
    arriving: false,
    give: 0,
    absorbing: false,
    absorb: 0,
    legs: 0,
    floor: true,
    push: { back: 0, long: 0, reach: 0, time: 0.1 },
    after: { push: 0, wrist: 0, relax: 0, legs: 0 },
    style: newSetStyle(),
  };
  /** when the hands started up for this set (-1: no set) */
  private setUpT = -1;
  /** a first ball's hands are up this long (s) after they start, however long arms take: as the ball comes */
  private raiseIn = Infinity;
  /** where each palm's centre was, which way its fingers ran and its palm faced, as the ball left (left, right) */
  private setPalm0: [V, V] = [v3(), v3()];
  private setFore0: [V, V] = [v3(0, 1, 0), v3(0, 1, 0)];
  private setFace0: [V, V] = [v3(0, 0, 1), v3(0, 0, 1)];
  /** each palm has been put on this set's ball (setPalm0 and the rest are this set's, not the last one's) */
  private setPlaced: [boolean, boolean] = [false, false];
  /** each arm was out for balance in this set, the ball to be set with the other hand (`freeArm`) */
  private setFree: [boolean, boolean] = [false, false];
  /** each shoulder as the ball left: the push is the arm's, so it goes with the body as the legs drive */
  private setShoulder0: [V, V] = [v3(), v3()];
  /** a first ball there before the hands were quite up: how far off each still was (m) and how far turned to it, 0..1 */
  private late: [V, V] = [v3(), v3()];
  private lateHand: [number, number] = [1, 1];
  /** 0..1 how far the legs are into the push of a long set */
  private get pushes(): number {
    return smooth01(this.setLift / (CHARACTER.set.heel * this.H));
  }
  /** the heels up off the floor on a long set (m), the hips forward under a push (m), the right foot ahead (0..1) */
  private setLift = 0;
  private setHipsFwd = 0;
  /** a pass: the hips over to a side (m), the trunk tipped at the waist (rad) */
  private passLat = 0;
  private passTip = 0;
  /** a blocker's way to its block and off the floor (blockSteps.ts) */
  readonly steps: BlockSteps;
  /** a block's fold as drawn (blockForm.ts), and how far into the press it is */
  private form = { back: 0, up: 0, lean: 0, legs: 0, press: 0 };
  /** how far forward the trunk is pitched as drawn, from the hips to the chest (rad, < 0 forward): the head takes it off to keep its eyes where they look */
  private trunkPitch = 0;
  private setStance = 0;
  /** a foot may still step into the setting stance */
  private setStep = false;
  /** each wrist's height over its shoulder last frame (body heights): the shoulders lift with the hands */
  private armUp: [number, number] = [0, 0];
  /** where each elbow was last frame, from its shoulder, and each wrist, from between the feet (body: right, up, forward) */
  private elbowTo = [new THREE.Vector3(), new THREE.Vector3()] as const;
  private handAt = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** the way each arm went last frame, from its shoulder to its hand (body) */
  private armLine = [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0)] as const;
  /** where each foot was last frame (world) */
  private footWas = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** how far (rad) each elbow is round from where the set has it, for the forearm and the wrist to be within their range (`swivel`) */
  private readonly swung: [number, number] = [0, 0];
  /** where each hand would hang without the set, from its shoulder (body) */
  private readonly hangs = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** how each hand sat on its forearm as the ball turned in a set (until then: as it does) */
  private readonly sat: [ArmTwist, ArmTwist] = [
    { turn: 0, back: 0, side: 0 },
    { turn: 0, back: 0, side: 0 },
  ];
  /** how each shoulder blade stood last frame */
  private clavAt = [new THREE.Quaternion(), new THREE.Quaternion()] as const;
  /** the forearm pass the body is in (passMotion.ts) */
  private pm = new PassMotion();
  private readonly stood: [V, V] = [new THREE.Vector3(), new THREE.Vector3()];
  /** where the body was as that pass met its ball, and whether the ball on its way is one for over the platform */
  private passAct: Athlete['action'] = null;
  private readonly passAt = new THREE.Vector3();
  private overIt = false;
  /** how far out of reach of the arms that ball stays (m, `ContactSystem.passGap`; 0: they get to it) */
  private outOfReach = 0;
  /** your own body getting low for a ball coming at you, 0 or 1 (an AI player's brain says so: `Athlete.low`) */
  private passSoon = 0;
  /**
   * The platform this frame, in the world: from between the shoulders to the clasped wrists (`arm`),
   * the way it faces, and the way across it, to the body's right; `half`: half the shoulders' width.
   * After the touch it is the one that waited for the ball (`arm0`, `face0`: in the body's frame),
   * pushed back to where the ball was met (`pushed`) and turned by the hit; `from0`: from where, then; `set`: this pass has one.
   */
  private plat = {
    from: v3(),
    arm: v3(),
    face: v3(0, 1, 0),
    across: v3(1, 0, 0),
    arm0: v3(),
    face0: v3(),
    from0: v3(),
    pushed: v3(),
    set: false,
  };
  /** the shoulder blades turned to arms out to a side (rad): the right one forward and the left one back (negative: the other way) */
  private girdle = 0;
  /** this body as an arm must not go through it (bodyRoom.ts): each thigh and shin, the trunk; and which way past each an arm goes */
  private readonly rods: readonly Rod[] = [newRod(), newRod(), newRod(), newRod(), newRod(), newRod()];
  private readonly ways: readonly V[] = [v3(), v3(), v3(), v3(), v3(), v3()];
  /** how far the platform, and each arm on its own, has moved out of the body's way (body's frame, m) */
  private readonly platRoom = v3();
  private readonly armRoom = [v3(), v3()] as const;
  /**
   * A pass clasps one hand in the other (`CHARACTER.pass.clasp`): the hitting hand's fist is placed
   * first, and the other hand round it, from where that fist's wrist is and the way the platform points
   */
  private claspWrist = v3();
  private claspFore = v3();
  /**
   * 0..1: how far the hands are in the clasp. It eases in with the arms as the pass starts, lets go
   * with them after the touch, and runs on past the action's end (which comes before the arms have let
   * go), so the hands never snap together or apart in one frame
   */
  private claspW = 0;
  /** a serve, from the ball in the hands to walking on into the court (serveMotion.ts), and which feet it has in the air */
  readonly serve: ServeMotion;
  /** a spike, from the run-up to the landing (hitMotion.ts); and which of the two has the body (`serve` while neither does) */
  readonly hit: HitMotion;
  private mo: ServeMotion | HitMotion;
  private serveUp: [boolean, boolean] = [false, false];
  /** how the swing is turned (in the chest's frame) and stretched to put the palm on the ball at the hit */
  private serveAim = new THREE.Quaternion();
  private serveLen = 1;
  /** the way that hand's fingers run and its palm faces there (in the chest's frame: it goes on with the body) */
  private serveFore = v3(0, 1, 0);
  private servePalm = v3(0, 0, -1);
  /** ...and in the world, as the ball left it: a float's palm goes on facing that way */
  private serveFace: [V, V] = [v3(0, 1, 0), v3(0, 0, -1)];
  /** the hitting shoulder and the chest a frame ago */
  private serveWas = { t: Infinity, shoulder: v3(), chest: new THREE.Quaternion() };
  /** 0..1: the two-arm swing of this jump is up, and the arms may go on to the attack, the block or the set */
  private armsUp = 1;
  /** the dive the body is in (diveMotion.ts), the leg that pushes off into it (0 left, 1 right), and whether it has left the floor */
  private dive = newDivePose();
  private diveKeys = diveKeys(0);
  private divePush = 0;
  /** 0..1: how far each foot hangs from its shin instead of standing on the floor, and how far the hands are on the floor */
  private loose: [number, number] = [0, 0];
  private floorW = 0;
  /** a dive on one arm: 0..1 how far each hand is into the push-up, and where the reaching one was under the body when it met the ball */
  private flatW: [number, number] = [0, 0];
  private flatAt = new THREE.Vector3();
  /** ...whether it slides along with the body by now, and how far (1..0) it is still out there: once back to push up it does not go out again */
  private flatOn = false;
  private flatOut = 0;
  /** how far (m) the hips sit back from the net so the knees stay on their own side of it */
  private netSit = 0;
  /** next arm update copies targets directly (camera toggle) */
  private snapArms = false;
  /** how far each hand is on its way to a tip the block hits down */
  private readonly slamW = [0, 0];
  /** 0..1: a joust's hands are up in front of the body, with no ball there (`Action.open`), and not on their way to one */
  private joustOpen = 0;
  private joustFor: Action | null = null;
  onFootstep: ((a: Athlete, speed: number) => void) | null = null;
  /** height of the net's top edge (the game keeps it current): hands stay off the net below it */
  netTop: number = COURT.netHeightMen;
  /** the feet were last placed from where they stand (`footing.ts`); under way (walking, running, side-stepping); and side-stepping */
  private footed = false;
  private moving = false;
  /** the run has the body more than a pass or a fall does */
  private runs = false;
  /** how long (s) until the ball a pass is for is met (0: it has been) */
  private toBall = Infinity;
  /** 0..1 the hands up already for a first ball they are going to take (`CHARACTER.fingers.wait`) */
  private waitUp = 0;
  /** ...and how much higher than in front of the forehead (m): the ball is to be met over the head */
  private waitOver = 0;
  /** the way a ball for the hands was coming, last it was seen to (body frame) */
  private readonly cameIn = v3(0, -0.4, -0.9);
  /** and of the last of the way, up into the window as it comes (0..1) */
  private waitLast = 0;
  private sided = false;
  /** the foot that left the floor before the other one, while both are in the air */
  private wentFirst = 0;
  /** which way it last went, ahead (1) or back (-1): running across the body, the leg that passes in front */
  private ahead = 1;
  /** world position of each palm (for FX: hand flashes, contact) */
  readonly palmR = v3();
  readonly palmL = v3();
  readonly headPos = v3();
  readonly eyePos = v3();

  constructor(
    public athlete: Athlete,
    readonly kit: Kit,
    look?: BodyLook,
    twin?: Rig,
  ) {
    this.H = athlete.height;
    this.serve = new ServeMotion(athlete, this.H);
    this.hit = new HitMotion(athlete, this.H);
    this.mo = this.serve;
    this.rig = buildRig(this.H, kit, look, twin);
    this.root = this.rig.root;
    this.steps = new BlockSteps(athlete, this.H);
    const mkArm = (): ArmState => ({
      w: v3(...(ARM_KEYS.ready.w as unknown as [number, number, number])).multiplyScalar(this.H),
      pole: v3(0.8, -0.3, -0.6),
      palm: v3(0, 0, 1),
      rate: 12,
      flex: 0,
      shape: { ...CHARACTER.hand.relaxed },
    });
    this.arms = [mkArm(), mkArm()];
    const mkFoot = (): FootState => ({
      plant: v3(),
      yaw: athlete.yaw,
      stepping: false,
      bent: 0,
      from: v3(),
      fromYaw: 0,
      to: v3(),
      u: 0,
      dur: 0.16,
      round: 0,
      first: false,
      cur: v3(),
      pitch: 0,
      knee: v3(),
      kneeW: 0,
      lift: 0,
      out: 0,
      onSpot: false,
      quiet: false,
    });
    this.feet = [mkFoot(), mkFoot()];
    const digitsOf = (L: 'L' | 'R') =>
      DIGITS.flatMap((d) => [this.rig.bones[`${d}${L}`], this.rig.bones[`${d}Tip${L}`], this.rig.bones[`${d}End${L}`]]);
    this.digits = [digitsOf('L'), digitsOf('R')];
  }

  setFirstPerson(fp: boolean): void {
    // your own arms dissolve close to the lens (it clips what passes it, and a clean cut shows inside the sleeve)
    const f = CHARACTER.fpFade;
    this.rig.material.nearFade.set(fp ? f.from : 0, fp ? f.to : 0);
    this.hideHead = fp;
  }

  /** a replay posed this body with its head on: hide it again when it is seen from inside (your eyes) */
  applyHeadHidden(): void {
    this.rig.bones.head.scale.setScalar(this.hideHead ? 0.001 : 1);
  }

  setOpacity(o: number): void {
    this.rig.setOpacity(o);
  }

  /** where a server's ball is drawn: in the hands before the toss, and a moment into it (null: where the simulation has it) */
  get heldBall(): { x: number; y: number; z: number } | null {
    return this.serve.ball;
  }

  // ------------------------------------------------------------ frames
  /** body frame (lat, up, fwd) offset -> world vector (direction only) */
  private bodyToWorld(lat: number, up: number, fwd: number, out: V): V {
    const y = this.yaw;
    const c = Math.cos(y);
    const s = Math.sin(y);
    return out.set(lat * c - fwd * s, up, -lat * s - fwd * c);
  }

  /**
   * Where arm `i` (from `_f1`, its shoulder, to `target`) bends its elbow, `_pole`: the elbow goes round the arm's line from
   * where it was at `rate` rad/s. The way it is asked to bend can cross that line, or the hand pass close by the shoulder, and
   * the elbow was over on the other side in one frame then. The bend it had goes along with an arm that is nearly straight; a
   * folded one's elbow stays where it was (`CHARACTER.limbs.folded`), its hand going past the shoulder. With the arm's own turn
   * it goes no faster than a hand does
   */
  private swingElbow(i: number, target: V, rate: number, dt: number): void {
    const line = _c1.subVectors(target, _f1).normalize();
    _pole.addScaledVector(line, -_pole.dot(line)).normalize();
    const [was, wasLine] = [this.elbowTo[i], this.armLine[i]];
    const at = this.bodyToWorld(was.x, was.y, was.z, _c3);
    const old = this.bodyToWorld(wasLine.x, wasLine.y, wasLine.z, _c4);
    const from = _c2.copy(at).addScaledVector(old, -at.dot(old));
    const [some, all] = CHARACTER.limbs.folded;
    const { upperArm } = this.rig.dims;
    const folded = smoothstep(some, all, from.length() / upperArm);
    const left = Math.max(0, (CHARACTER.limbs.hand * dt) / upperArm - old.angleTo(line));
    const most = rate === Infinity ? rate : Math.min(rate * dt, left);
    from.applyQuaternion(_cq1.setFromUnitVectors(old, line)).lerp(at.addScaledVector(line, -at.dot(line)), folded);
    this.worldToBody(line, wasLine);
    if (from.lengthSq() > 1e-6 && from.normalize().angleTo(_pole) > most) {
      const way = Math.sign(_c3.crossVectors(from, _pole).dot(line)) || 1;
      _pole.copy(from.applyAxisAngle(line, way * most));
    }
  }

  /** which way each foot was turned in the last frame (all 0: not drawn yet), for one that hangs off a leg in a dive */
  private readonly soleWas = [new THREE.Quaternion(0, 0, 0, 0), new THREE.Quaternion(0, 0, 0, 0)] as const;
  /** which way each hand pointed and faced last frame, on the body it belongs to */
  private readonly handWas = [new THREE.Quaternion(), new THREE.Quaternion()] as const;
  /** a hand still turning after its touch: held to how fast one does until it has caught up */
  private readonly handTurns: [boolean, boolean] = [false, false];
  /**
   * A hand up to a ball over the head and down again turns no faster than one does (`CHARACTER.limbs.turn`): a forearm folded
   * across the chest has no palm side of its own at rest, and there it would flip over in a frame. So does one on its way
   * out along the floor (`Athlete.lunge`): the AI's comes straight out of its run
   */
  private turnsHand(i: number, s: number, fore: V, face: V, dt: number): void {
    const now = _hq0.setFromRotationMatrix(
      _hm.makeBasis(fore, face.addScaledVector(fore, -face.dot(fore)).normalize(), _hx.crossVectors(fore, face)),
    );
    now.premultiply(_hq2.setFromAxisAngle(_up, -this.yaw));
    const most = CHARACTER.limbs.turn * dt;
    const far = this.handWas[i].angleTo(now) > most;
    const { state, lunge, shapeTravel } = this.athlete;
    // (folded hands too: the block is over in one step as the feet come down, and the palms went over with it)
    const folded = shapeTravel.hide.at > 0;
    this.handTurns[i] =
      this.sm.on || this.waitUp > 0.001 || this.openUp > 0 || (state === 'dive' && !!lunge) || folded || (this.handTurns[i] && far);
    if (this.handTurns[i] && far) {
      now.copy(_hq1.copy(this.handWas[i]).rotateTowards(now, most));
      _hq1.setFromAxisAngle(_up, this.yaw).multiply(now);
      fore.set(1, 0, 0).applyQuaternion(_hq1);
      face.set(0, 1, 0).applyQuaternion(_hq1);
    }
    this.handWas[i].copy(now);
  }

  /**
   * A hand goes no faster than one does (`CHARACTER.limbs`), measured on the body it belongs to: `target` is brought back
   * to as far as it gets this frame from `was` (body frame, from between the feet), which it moves on. It goes round its shoulder, as
   * an arm does, not straight across, and past it on the outside, no nearer than an elbow folds (`free`: how much of that holds).
   * Close by the shoulder a hand's short way is a long one for the elbow it takes round with it: that goes no faster either
   */
  private handGoes(s: number, was: V, shoulder: V, target: V, free: number, dt: number): void {
    const { hand } = CHARACTER.limbs;
    const { upperArm } = this.rig.dims;
    const at = this.athlete.rpos;
    const to = _c1.subVectors(target, shoulder);
    // (out to its own side; beside the net, where that is into it, along it the way they face)
    const fold = (CHARACTER.limbs.fold * upperArm) ** 2;
    const out = (way: V) => {
      const l = to.dot(way);
      return to.addScaledVector(way, free * (Math.sqrt(l * l + fold - to.lengthSq()) - l));
    };
    if (to.lengthSq() < fold && this.clearNet(_c2.copy(shoulder).add(out(this.across(s, _c3))), CHARACTER.netClear.wrist)) {
      to.subVectors(target, shoulder);
      out(_c3.set(this.bodyToWorld(0, 0, 1, _c3).x < 0 ? -1 : 1, 0, 0));
    }
    const from = this.bodyToWorld(was.x, was.y, was.z, _c2).add(at).sub(shoulder);
    const l = Math.max(to.distanceTo(from), to.angleTo(from) * upperArm);
    if (l > hand * dt && was.lengthSq() > 0) {
      const k = (hand * dt) / l;
      const long = lerp(from.length(), to.length(), k);
      _cq1.identity().slerp(_cq2.setFromUnitVectors(from.normalize(), to.normalize()), k);
      to.copy(from.applyQuaternion(_cq1)).multiplyScalar(long);
    }
    target.addVectors(shoulder, to);
    this.worldToBody(was.subVectors(target, at), was);
  }

  /** a shoulder is lifted, dropped and reached with no faster than `CHARACTER.limbs.shoulder`: `was` is how its blade stood last frame */
  private shoulderGoes(clav: THREE.Bone, was: THREE.Quaternion, most: number, dt: number): void {
    const l = was.angleTo(clav.quaternion);
    if (l > most * dt) {
      clav.quaternion.copy(_cq1.copy(was).slerp(clav.quaternion, (most * dt) / l));
      poseFrom(clav);
    }
    was.copy(clav.quaternion);
  }

  /**
   * The body comes round to the way the play has it facing as a body does (`CHARACTER.turn`): it builds the turn up and slows into
   * it, and one that stands does not shuffle its feet round for every little thing. Yours goes with your camera, but in a
   * dive: the aim assist turns that one
   */
  private turnBody(dt: number): void {
    const a = this.athlete;
    const T = CHARACTER.turn;
    const gap = wrapAngle(a.ryaw - this.way);
    const put = !this.initialized || this.lastPos.distanceToSquared(a.rpos) > 4;
    if (put) this.setOff = this.st.chest = 0;
    if ((a.isUser && a.state !== 'dive') || put) {
      this.way = a.ryaw;
      this.yaw = wrapAngle(this.way + this.setOff);
      this.turnV = 0;
      return;
    }
    if (dt <= 0) return;
    const pace = a.state === 'dive' ? T.dive : a.sprint > 0.5 || a.action || a.sent ? T.quick : T.calm;
    const stands = a.state === 'ground' && !a.action && a.speed < T.still;
    // (a diver comes all of the way round: its hands go where the play has them)
    this.turning = a.state === 'dive' || Math.abs(gap) > (stands && !this.turning ? T.slack : T.done);
    // (as fast as it can still pull up from by the time it is there)
    const go = Math.min(pace.most, T.ease * Math.abs(gap), Math.sqrt(2 * T.brake * pace.push * Math.abs(gap)));
    const v = approach(this.turnV, this.turning ? Math.sign(gap) * go : 0, pace.push * dt);
    this.turnV = v;
    this.way = wrapAngle(this.way + v * dt);
    this.yaw = wrapAngle(this.way + this.setOff);
  }

  /**
   * The body turns with a set that does not go where it faces (`CHARACTER.set.turn`): the hips into `setOff`, the chest further into
   * `st.chest`. The way it ends up facing is the court's, not the body's: a setter already on the way round to cover does not turn twice.
   */
  private turnToSet(tr: number, dt: number): void {
    const T = CHARACTER.set.turn;
    const sm = this.sm;
    const st = this.st;
    const a = this.athlete;
    const act = sm.on && !this.firstBall ? sm.act : null;
    const left = !!act && sm.released;
    const meant = act && !left && sm.absorbing ? act.sendTo : undefined;
    if (meant) this.turnFor(act!, meant.x - a.rpos.x, meant.z - a.rpos.z, 1);
    let hips = 0;
    let chest = 0;
    if (act && (left || meant)) {
      const ts = left ? tr - act.contactT : -1;
      st.hipsDone = setTurned(ts, sm.absorb, st.from, 0);
      st.chestDone = setTurned(ts, sm.absorb, st.from, T.lag);
      const whole = wrapAngle(st.to - this.way);
      const share = lerp(T.hips, T.hipsAfter, left ? smooth01(ts / (2 * T.time)) : 0);
      // (and back, with the arms on their way down)
      const on = 1 - sm.after.relax * (left ? 1 : 0);
      hips = whole * share * st.hipsDone * on;
      chest = (whole * st.chestDone - whole * share * st.hipsDone) * on;
    } else {
      st.hipsDone = st.chestDone = 0;
      if (!act) st.side = 0;
    }
    // (let go of, it goes back at the pace of a body turning round, never in a step)
    const most = (act && !(left && sm.after.relax > 0) ? Infinity : T.most[0] / T.back) * dt;
    this.setOff = approach(this.setOff, hips, most);
    st.chest = approach(st.chest, chest, most);
    this.yaw = wrapAngle(this.way + this.setOff);
    this.root.rotation.y = this.yaw;
    // the frame the hands are in: the shoulders'
    this.handsYaw = this.yaw + (this.firstBall ? 0 : st.chest);
  }
  /** the turn for the set `act` going (`x`, `z`) along the floor, `flat` (0..1) of its speed: where the shoulders end up (`st.to`) */
  private turnFor(act: Action, x: number, z: number, flat: number): void {
    const st = this.st;
    const f = dirFromYaw(this.way, _t1);
    const turn = setTurn(x * f.z - z * f.x, x * f.x + z * f.z, flat, !this.athlete.grounded, _turn);
    // (a one-hand set is the net arm's own: the body stays side on to the net)
    const own = act.oneHand ? 0 : 1;
    st.to = wrapAngle(this.way + own * turn.yaw);
    st.side = own * turn.side;
  }

  /** a ball on its way that is yours to set: when it is at your hands (sim time), and whether you are dumping it. The game says; the body gets ready (`CHARACTER.set.ready`) */
  coming: { t: number; dump: boolean } | null = null;
  /** 0..1 how far into getting ready for it the body is, and how far the hands are open to a ball over the head (`ready.open`) */
  private readySet = 0;
  private openUp = 0;
  /** how long (s) until a ball to set is at the hands (0: in them; Infinity: none is), and whether it is too late to lift a foot for it */
  private setLeft = Infinity;
  private planted = false;
  private getReady(tr: number, dt: number): void {
    const a = this.athlete;
    const R = CHARACTER.set.ready;
    const F = CHARACTER.set.feet;
    this.setLeft = this.pm.stance ? Infinity : this.timeToSet(tr);
    // (through the touch too: the push is off both feet)
    const pushes = this.sm.on && !this.firstBall && this.sm.released && this.sm.ts < F.by;
    this.planted = pushes || this.setLeft < F.by + CHARACTER.footing.quickest;
    const setting = this.sm.on && !this.firstBall && !this.sm.released;
    const to = setting ? 1 : smoothstep(R.from, R.by, this.setLeft);
    this.readySet = approach(this.readySet, to, R.rate * dt);
    const jumps = (a.state === 'load' || a.state === 'air') && !a.action && (a.hopH !== null || a.airIntent === 'set');
    const open = setting || (jumps && a.lastAction?.kind !== 'set') || (jumps && tr - (a.lastAction?.contactT ?? 0) > 1);
    this.openUp = approach(this.openUp, open ? 1 : to, R.open * dt);
  }

  /** `setLeft`: for a set under way, for yours as the game tells it (`coming`), and for a team's setter as the ball comes down to them on their side */
  private timeToSet(tr: number): number {
    const a = this.athlete;
    const sm = this.sm;
    if (sm.on && !this.firstBall && (sm.released || sm.absorbing || sm.arriving))
      return sm.released ? Infinity : sm.absorbing ? 0 : sm.tArr;
    if (this.coming) return a.action && !sm.on ? Infinity : Math.max(0, this.coming.t - tr);
    const b = a.ballPos;
    if (a.isUser || a.role !== 'S' || (a.action && !sm.on) || !b || !this.flight || b.z * a.side < 0) return Infinity;
    const zone = this.handsZone(_s1);
    const t = this.flight.descendThrough(zone.y, tr) - tr;
    if (t <= 0 || t > CHARACTER.set.feet.still) return Infinity;
    this.flight.posAt(t + tr, _s2);
    // (one they are not on their way to is not theirs)
    const off = Math.hypot(_s2.x - zone.x - a.vel.x * t, _s2.z - zone.z - a.vel.z * t);
    return off < CONTACT.setRadius + CHARACTER.set.feet.brakes * a.speed * t ? t : Infinity;
  }

  /** the way (world yaw) the hands of a set are square to: the shoulders', as they turn with it */
  private handsYaw = 0;

  /** the hands' frame of a set (lat, up, fwd), `yaw` the way it faces -> world (direction only) */
  private handsToWorld(lat: number, up: number, fwd: number, out: V, yaw = this.handsYaw): V {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return out.set(lat * c - fwd * s, up, -lat * s - fwd * c);
  }

  /** ...and a world direction into it */
  private worldToHands(w: V, out: V, yaw = this.handsYaw): V {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return out.set(w.x * c - w.z * s, w.y, -w.x * s - w.z * c);
  }

  private worldToBody(w: V, out: V): V {
    const y = this.yaw;
    const c = Math.cos(y);
    const s = Math.sin(y);
    // inverse rotation
    const lat = w.x * c - w.z * s;
    const fwd = -w.x * s - w.z * c;
    return out.set(lat, w.y, fwd);
  }

  private resetFeet(): void {
    const a = this.athlete;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const f = this.feet[i];
      this.stanceFoot(s, f.plant);
      f.cur.copy(f.plant);
      f.yaw = this.footYaw(s);
      f.pitch = 0;
      f.stepping = false;
      // (they were put there with the body: no leg swings over from the last spot)
      this.footWas[i].copy(f.cur);
    }
    this.footed = true;
    // (nor do the steps of a serve or a hit have them any more)
    this.serve.reset();
    this.hit.reset();
    this.lastPos.copy(a.rpos);
    this.velS.set(0, 0, 0);
  }

  /** standing still as if it had always stood there: nothing for the loose trunk to lean or twist into */
  private settle(): void {
    this.velS.set(0, 0, 0);
    this.prevVel.set(0, 0, 0);
    this.accS.set(0, 0, 0);
    this.yawRate = 0;
    this.lastYaw = this.yaw;
  }

  /** idle stance position for a foot (world, at ankle height) */
  private stanceFoot(s: number, out: V): V {
    const a = this.athlete;
    const H = this.H;
    // shoulder-width stance, hitting-side foot slightly back (ready position); setting, the right foot ahead
    const lat = s * 0.13 * H;
    const ready = s === a.hand ? -0.03 * H : 0.035 * H;
    const fwd = lerp(ready, (s > 0 ? 0.5 : -0.5) * CHARACTER.set.stagger * H, this.setStance);
    this.bodyToWorld(lat, 0, fwd, out);
    out.x += a.rpos.x;
    out.z += a.rpos.z;
    out.y = this.rig.dims.ankleY;
    return out;
  }

  /** where a foot stands: in a pass's own base (passMotion.ts), or the stance */
  private standFoot(i: number, s: number, out: V): V {
    if (!this.pm.stance) return this.stanceFoot(s, out);
    const a = this.athlete;
    this.bodyToWorld(this.pm.feet[i].lat, 0, this.pm.feet[i].fwd, out);
    return out.set(a.rpos.x + out.x, this.rig.dims.ankleY, a.rpos.z + out.z);
  }

  /** the way a foot points with the body square over it: a little out */
  private footYaw(s: number): number {
    return this.yaw - s * (0.12 + this.feet[s < 0 ? 0 : 1].out);
  }

  // ------------------------------------------------------------ update
  update(dt: number, tr: number): void {
    const a = this.athlete;
    const H = this.H;
    const rig = this.rig;
    const B = rig.bones;
    rig.mesh.frustumCulled = rig.mesh.userData.drawn === true;
    // the clock went back past the last landing (a flashback, and a body built since its snapshot):
    // it has not landed yet. The landing's bend fades with the time since, and would grow without end
    if (this.landT > tr) this.landT = -10;
    this.root.position.copy(a.rpos);
    this.turnBody(dt);
    this.root.rotation.y = this.yaw;
    // split step: after a short load the whole body leaves the floor, a ballistic hop that lands on
    // their hitter's contact (the feet go up with it, below)
    const SS = AI.splitStep;
    const ssT = tr - a.splitT - SS.dip;
    this.hop = a.state === 'ground' && ssT > 0 && ssT < SS.air ? 0.5 * BALL.gravity * ssT * (SS.air - ssT) : 0;
    this.root.position.y += this.hop;
    if (!this.initialized || this.lastPos.distanceToSquared(a.rpos) > 4) {
      this.initialized = true;
      this.resetFeet();
      this.settle();
    }
    if (dt <= 0) {
      // frozen (hit-stop / pause): keep the last pose, but camera toggles still apply
      if (this.rig.bones.head.scale.x !== (this.hideHead ? 0.001 : 1)) {
        this.rig.bones.head.scale.setScalar(this.hideHead ? 0.001 : 1);
        poseFrom(this.root);
      }
      if (this.fpApplied === this.hideHead) return;
      // re-pose once so the FP view-model offsets take effect immediately
      dt = 1e-4;
    }
    if (this.fpApplied !== this.hideHead) this.snapArms = true;
    this.fpApplied = this.hideHead;
    // smoothed velocity from rendered motion
    this.rootMove.subVectors(a.rpos, this.lastPos);
    const inst = _t1.subVectors(a.rpos, this.lastPos).divideScalar(Math.max(dt, 1e-4));
    inst.y = 0;
    // (put on a spot between rallies, not moved there: faster than anyone runs, it starts still, its feet under it)
    if (inst.lengthSq() > CHARACTER.loose.placed ** 2) {
      this.resetFeet();
      this.settle();
    } else this.velS.lerp(inst, damp(14, dt));
    this.lastPos.copy(a.rpos);
    const speed = Math.hypot(this.velS.x, this.velS.z);
    const vLocal = this.worldToBody(this.velS, _t2);
    // how the body is speeding up and turning (smoothed: what the trunk answers to, `CHARACTER.loose`)
    if (dt > 1e-3) {
      _t1.subVectors(this.velS, this.prevVel).divideScalar(dt);
      this.accS.lerp(_t1, damp(CHARACTER.loose.accRate, dt));
      this.yawRate = lerp(this.yawRate, wrapAngle(this.yaw - this.lastYaw) / dt, damp(CHARACTER.loose.turnRate, dt));
    }
    this.prevVel.copy(this.velS);
    this.lastYaw = this.yaw;

    // ---- state transitions
    const st = a.state;
    if (st !== this.prevState) {
      if (st === 'land') {
        this.landT = tr;
        this.landImpact = clamp01(a.landImpact / 4.5);
      }
      if (st === 'load') this.loadFeetInit = false;
      if (st === 'dive') {
        // the foot further ahead pushes off
        const ahead = this.feet.map((f) => this.worldToBody(_t1.subVectors(f.cur, a.rpos), _t1).z);
        this.divePush = ahead[0] > ahead[1] ? 0 : 1;
        this.diveKeys = diveKeys(a.speed, !!a.lunge);
        [this.flatOn, this.flatOut] = [false, 1];
        // (a slow one steps into it first)
        const p = this.feet[this.divePush].plant;
        p.add(this.bodyToWorld(0, 0, this.diveKeys.step * H, _t1));
      }
      this.loose.fill(0);
      this.prevState = st;
    }
    const act = a.action;
    const last = a.lastAction;
    const tSinceTake = tr - a.takeoffT;
    const tSinceLand = tr - this.landT;
    // a pass or a set: how fast the ball came in (seen up to the touch), and which way it left
    const bv = a.ballVel;
    if (act && (act.kind === 'pass' || act.kind === 'set')) {
      if (!act.resolved) {
        if (bv) this.ballIn = Math.hypot(bv.x, bv.y, bv.z);
      } else if (act !== this.touched) {
        this.touched = act;
        this.ballOutSpeed = bv ? Math.hypot(bv.x, bv.y, bv.z) : 0;
        if (this.ballOutSpeed > 1e-3) this.ballOut.set(bv!.x, bv!.y, bv!.z).normalize();
        else this.ballOut.set(0, 1, 0);
      }
    }
    this.setNow(tr);
    this.turnToSet(tr, dt);
    this.passNow(dt, tr);
    this.getReady(tr, dt);
    this.hit.root = this.yaw;
    // a serve: the feet are its own from where they are drawn now
    for (const m of [this.serve, this.hit]) {
      if (!m.feetOn) m.take(this.feet);
      m.strides(this.feet[0].cur, this.feet[1].cur, dt);
      m.update(dt, tr, !this.hideHead && (m !== this.hit || !this.serve.style), a.speed);
    }
    this.mo = this.hit.style ? this.hit : this.serve;
    const sv = this.mo;
    // the attack twists are authored for a righty: a lefty turns the other way
    const hs = a.hand;

    // ================================================== torso
    const bd = this.body;
    let drop = 0.06 * H;
    let spineX = -0.2;
    let chestX = -0.06;
    let chestY = 0;
    let hipsY = 0;
    let hipsX = 0;
    let hipsZ = 0;
    let chestZ = 0;
    let bodyRate = 10;

    const sprint = a.sprint;
    // (carried on over the leg it lunged with, the body is not walking: the feet stay)
    const gTarget = (st === 'ground' || st === 'land') && !a.carried ? smoothstep(0.35, 1.3, speed) : 0;
    // (pulling up on a ball to pass, the legs are out of the run as soon as the body stops)
    this.gaitW = lerp(this.gaitW, gTarget, damp(sprint > 0.5 || (this.pm.stance && !this.pm.touched) ? 20 : 10, dt));
    // (and a body going down after one is not running any more)
    const g = this.gaitW * (1 - this.pm.fallW);
    this.runs = g >= 0.5;

    // locomotion
    if (st === 'ground' || st === 'land') {
      // twice a stride the body rises and falls: walking highest over the foot on the floor,
      // running lowest there (`CHARACTER.gait`)
      const G = CHARACTER.gait;
      const rw = this.runW;
      const on = clamp01(speed / G.bobFull);
      const over = Math.cos(4 * Math.PI * (this.gaitPhase - this.duty / 2));
      const bob = over * lerp(-G.walkBob, G.runBob, rw) * H * on * (1 - this.shuffleW);
      drop = lerp(0.065 * H, (lerp(G.walkDrop, G.runDrop, rw) + G.alertDrop * a.alert) * H + bob, g);
      const lean = lerp(G.walkLean, G.runLean, rw) + G.leanV * vLocal.z + G.alertLean * a.alert;
      spineX = lerp(-0.22, -lean - 0.1 * sprint, g);
      chestX = lerp(-0.06, -0.04, g);
      // (a side step doesn't twist the hips: the legs open and close square to the body)
      const twist = Math.sin(this.gaitPhase * Math.PI * 2) * lerp(G.walkTwist, G.runTwist, rw) * g * on * (1 - this.shuffleW);
      hipsY = twist;
      chestY = -twist * 1.4;
      // a sprint across the body is a crossover: the hips open towards the way, the chest stays on
      // the ball (`CHARACTER.crossover`)
      const across = speed > 0 ? vLocal.x / speed : 0;
      const SH = CHARACTER.shuffle;
      const open = CHARACTER.crossover.hips * sprint * smoothstep(SH.from, SH.full, Math.abs(across)) * g * -Math.sign(across);
      hipsY += open;
      chestY -= open;
      chestZ = clamp(-vLocal.x / 12, -0.12, 0.12) * g;
      // split step: a quick load before the hop, then landing into a deeper stance on the contact
      if (ssT > -SS.dip && ssT < 0) drop += 0.025 * H * Math.sin((Math.PI * (ssT + SS.dip)) / SS.dip);
      const settle = ssT - SS.air;
      if (settle > 0 && settle < SS.settle) {
        const k = Math.sin((Math.PI * settle) / SS.settle);
        drop += 0.045 * H * k;
        spineX -= 0.1 * k;
      }
      // covering the hitter: low, hips back, chest over the knees (eased; upright again on the run)
      // (a passer still shuffling to the ball is most of the way down already)
      const PB = CHARACTER.pass.base;
      const down = 1 - g * (1 - PB.moving * (1 - sprint));
      this.lowW = lerp(this.lowW, Math.max(a.low, this.passSoon) * down, damp(6, dt));
      const lowLean = this.pm.by(PB.lean) * this.lowW;
      drop += (this.pm.by(PB.drop) * H + this.pm.waitsLow) * this.lowW;
      spineX -= lowLean * (1 - CHARACTER.pass.hinge);
      hipsX -= lowLean * CHARACTER.pass.hinge;
      // an approach is three steps from a standing start: the lean has to be there by the second
      if (sprint > 0.5) bodyRate = 20;
      // standing and waiting, nobody is a statue: the chest breathes and the weight shifts a little
      const I = CHARACTER.idle;
      const still = 1 - g;
      const ph = a.id * 1.7;
      chestX += Math.sin(tr * I.breath * Math.PI * 2 + ph) * I.chest * still;
      drop += Math.sin(tr * I.sway * Math.PI * 2 + ph * 1.3) * I.bob * H * still;
      chestZ += Math.sin(tr * I.sway * Math.PI * 2 + ph * 0.7) * I.lean * still;
      // an AI player's body isn't rigid (the user's is left alone: their eyes ride on it)
      if (!a.isUser) {
        const Lo = CHARACTER.loose;
        // a ball in play: lower, chest over the knees, bouncing on the balls of the feet
        this.readyW = lerp(this.readyW, a.alert * still, damp(Lo.readyRate, dt));
        const rw = this.readyW * (1 - this.lowW) * (1 - this.pm.slow * a.low);
        // (`a.id * 2.3`: a per-player hash like `ph`, not a tunable)
        const hz = Lo.bounceHz * (1 + Lo.tempo * Math.sin(a.id * 2.3));
        drop += (Lo.readyDrop + Lo.bounce * (0.5 - 0.5 * Math.cos(tr * hz * Math.PI * 2 + ph))) * H * rw;
        spineX -= Lo.readyLean * rw;
        // the trunk leans into the acceleration; the chest follows the hips into a turn a moment late
        const acc = this.worldToBody(this.accS, _t3);
        spineX -= clamp(acc.z * Lo.accLean, -Lo.accMax, Lo.accMax);
        chestZ += clamp(-acc.x * Lo.accLean, -Lo.accMax, Lo.accMax);
        chestY += clamp(-this.yawRate * Lo.turnLag, -Lo.turnMax, Lo.turnMax);
      }
    }
    // land absorb
    if (st === 'land' || (st === 'ground' && tSinceLand < 0.45)) {
      const k = Math.exp(-tSinceLand * 7) * (0.35 + this.landImpact * 0.65);
      drop += 0.14 * H * k;
      spineX -= 0.4 * k;
    }
    // jump load (plant)
    if (st === 'load') {
      const p = smooth01(a.loadT / 0.16);
      const depth = 0.55 + 0.45 * clamp01(a.loadApproach / 4);
      drop = lerp(drop, 0.17 * H * depth, p);
      spineX = lerp(spineX, -0.55 * depth, p);
      chestX = lerp(chestX, -0.12, p);
      chestY = 0;
      hipsY = 0;
      bodyRate = 30;
    }
    // airborne
    if (st === 'air') {
      bodyRate = 18;
      const rise = smooth01(tSinceTake / 0.16);
      drop = lerp(0.04 * H, -0.005 * H, rise);
      spineX = lerp(-0.25, 0.04, rise);
      chestX = lerp(-0.05, 0.08, rise);
      // the last of the drop: the hips sink a little as the feet reach for the floor (knees soft, not locked)
      if (a.vel.y < 0) drop = lerp(drop, 0.035 * H, 1 - smoothstep(0.06, 0.5, a.rpos.y));
      if (a.airIntent === 'attack' && !(act && act.kind === 'block')) {
        const cock = smooth01((tSinceTake - 0.1) / 0.22);
        spineX = lerp(spineX, 0.14, cock);
        chestX = lerp(chestX, 0.16, cock);
        chestY = lerp(chestY, -0.5 * hs, cock);
        hipsY = lerp(hipsY, -0.12 * hs, cock);
      }
    }
    // actions on the torso
    // a swing shapes the body until its follow-through is over, and for the rest of that jump
    const lastSwing = last && last.kind === 'swing' ? last : null;
    const swing =
      act && act.kind === 'swing'
        ? act
        : lastSwing && (tr - lastSwing.contactT < 0.5 || (st === 'air' && lastSwing.contactT > a.takeoffT))
          ? lastSwing
          : null;
    let swingS = -1; // 0..1 accel phase
    let swingF = -1; // 0..1 follow phase (stays at 1 once the arm has come through)
    /** 0..1: the follow-through is over and the body lets go of it, opening up for the landing */
    let recover = 0;
    if (swing) {
      const dur = Math.max(0.03, swing.contactT - swing.t0);
      const ch = swing.tip ? 0 : swing.charge;
      const followT = followTime(swing.tip, ch);
      if (tr < swing.contactT) swingS = clamp01((tr - swing.t0) / dur);
      else {
        swingF = clamp01((tr - swing.contactT) / followT);
        recover = smooth01((tr - swing.contactT - followT * 0.8) / 0.32);
      }
      const W = windupTorso(ch);
      if (swingS >= 0) {
        // kinetic chain: the hips open first, the chest follows, the arm whips last (see updateArms)
        const eh = easeOutCubic(swingS * 1.6);
        const ec = smooth01(swingS * 1.25);
        chestY = hs * lerp(W.chestY, 0.14 + 0.08 * ch, ec);
        spineX = lerp(W.spineX, -0.12 - 0.05 * ch, ec);
        chestX = lerp(W.chestX, -0.06, ec);
        hipsY = hs * lerp(W.hipsY, 0.08, eh);
        // the trunk bends away from the hitting arm, which lifts that shoulder: the reach is at its highest on the ball
        chestZ = hs * CHARACTER.reachTilt * ec;
        bodyRate = 90;
      } else if (swingF >= 0 && (swingF < 1 || st === 'air')) {
        // follow-through: a hard swing keeps going and folds the body (jackknife), held until landing
        // (close to the net the fold is smaller: the head stays on its own side)
        const e = easeOutCubic(swingF);
        const room = smoothstep(0.25, 0.8, a.rpos.z * a.side);
        const jk = swing.tip ? 0 : (0.55 + 0.45 * ch) * (0.4 + 0.6 * room);
        chestY = hs * lerp(0.14 + 0.08 * ch, swing.tip ? 0.1 : 0.3 + 0.12 * jk, e) * (1 - 0.7 * recover);
        spineX = lerp(lerp(-0.12 - 0.05 * ch, swing.tip ? -0.12 : -0.3 - 0.32 * jk, e), -0.2, recover);
        chestX = lerp(lerp(-0.06, -0.12 - 0.14 * jk, e), -0.04, recover);
        hipsY = hs * lerp(0.08, 0.16, e) * (1 - 0.7 * recover);
        chestZ = hs * CHARACTER.reachTilt * (1 - smooth01(swingF * 2));
        bodyRate = swingF < 1 && !swing.tip ? 60 : 16;
      }
    }
    // wind-up: chest turns away and the back arches as the charge builds
    if (act && act.kind === 'windup' && st !== 'load') {
      const W = windupTorso(windupCharge(act.t0, tr));
      const p = smooth01((tr - act.t0) / 0.12);
      chestY = lerp(chestY, hs * W.chestY, p);
      spineX = lerp(spineX, W.spineX, p);
      chestX = lerp(chestX, W.chestX, p);
      hipsY = lerp(hipsY, hs * W.hipsY, p);
      bodyRate = Math.max(bodyRate, 22);
    }
    // a forearm pass: the legs and the trunk put the shoulders where the platform needs them (passMotion.ts)
    const pm = this.pm;
    let passLat = 0;
    let passTip = 0;
    if (pm.w > 0) {
      const p = pm.w;
      const pose = pm.pose;
      drop = lerp(drop, pose.drop, p);
      hipsX = lerp(hipsX, -pose.lean * CHARACTER.pass.hinge, p);
      spineX = lerp(spineX, -pose.lean * (1 - CHARACTER.pass.hinge), p);
      chestX = lerp(chestX, 0, p);
      chestY = lerp(chestY, pose.yaw * 0.75, p);
      hipsY = lerp(hipsY, pose.yaw * 0.25, p);
      passLat = pose.lat * p;
      passTip = pose.tip * p;
      chestZ = lerp(chestZ, pose.roll - pose.tip, p);
      bodyRate = 25;
    }
    let hipsFwd = pm.w > 0 ? pm.pose.fwd * pm.w : 0;
    // out of a hard dig: over the leg it reached with, back on the heels, forward onto the knees (digMotion.ts)
    if (pm.fallW > 0) {
      const p = pm.fallW;
      const F = pm.fall;
      // (one that reached far out and low goes on down from there: it does not come up first)
      const to = this.rig.dims.hipY - F.y * H;
      drop = lerp(drop, F.side ? Math.max(drop, to) : to, p);
      hipsX = lerp(hipsX, F.pitch, p);
      hipsY = lerp(hipsY, F.yaw, p);
      hipsZ = lerp(hipsZ, F.roll, p);
      spineX = lerp(spineX, F.spine, p);
      chestX = lerp(chestX, 0, p);
      chestY = lerp(chestY, 0, p);
      chestZ = lerp(chestZ, F.bend, p);
      passLat = lerp(passLat, F.lat * H + pm.over, p);
      passTip *= 1 - p;
      hipsFwd = lerp(hipsFwd, F.fwd * H, p);
      bodyRate = lerp(bodyRate, 45, p);
    }
    // a dive: low, long and down onto the floor hands-first, then up again (diveMotion.ts)
    if (st === 'dive') {
      const D = divePose(diveClock(a.stateT, a.diveUpT), this.diveKeys, this.dive);
      drop = this.rig.dims.hipY - D.hipY * H;
      hipsFwd = D.fwd * H;
      hipsX = D.pitch;
      spineX = D.spine;
      chestX = D.chest;
      chestY = 0;
      hipsY = 0;
      chestZ = 0;
      if (a.lunge) {
        // on one arm: that shoulder goes ahead and down, the other one is up on its arm, until the push-up
        const out = a.lunge.side * D.reach * smooth01(this.flatOut);
        chestZ = out * CHARACTER.pancake.bend;
        chestY = out * CHARACTER.pancake.roll;
      }
      bodyRate = lerp(18, 150, smooth01(a.stateT / 0.22));
    }
    // over the boards: the trunk leans into the hurdle, square to it (hurdleMotion.ts)
    if (st === 'hurdle') {
      spineX = hurdleLean(this.hurdleU());
      chestX = -0.04;
      chestY = 0;
      hipsY = 0;
      chestZ = 0;
      bodyRate = 25;
    }
    // under the net out wide: a crouched run, the trunk bent forward till the head is under the net's
    // bottom band (duckMotion.ts)
    if (a.duck > 0 && st !== 'dive') {
      const need = H + CHARACTER.duck.clear - (this.netTop - COURT.netDepth);
      const P = duckPose(a.duck, H, need);
      drop = Math.max(drop, P.drop);
      spineX = Math.min(spineX, P.spine);
      bodyRate = Math.max(bodyRate, 30);
    }
    // a hand set (issue #132): upright under the ball with the knees bent, then the legs drive with the
    // arms (up on the toes for a long set); a long front set leans after the ball, a back set arches
    const sm = this.sm;
    let lift = 0;
    if (this.readySet > 0 && !sm.on && st === 'ground') {
      // yours on its way: up out of the crouch, over the feet, the knees still bent
      const S = CHARACTER.set;
      const p = this.readySet * (1 - this.gaitW);
      spineX = lerp(spineX, S.spine, p);
      chestX = lerp(chestX, S.chest, p);
      drop = lerp(drop, S.sit * (1 + S.vary.sit * sm.style.sit) * H, p);
    }
    // (a first ball taken with the hands: the hands are a set's, the body is the pass's, above)
    if (sm.on && !this.taking) {
      const S = CHARACTER.set;
      const V = S.vary;
      const sty = sm.style;
      // (down from a jump set, the legs and the trunk are the landing's: they do not go on pushing off the floor)
      const jumped = sm.released && !sm.floor && st !== 'air' && st !== 'load';
      const p = sm.w * (jumped ? 1 - smooth01(tSinceLand / S.landed) : 1);
      spineX = lerp(spineX, S.spine, p);
      chestX = lerp(chestX, S.chest, p);
      chestY = lerp(chestY, 0, p);
      hipsY = lerp(hipsY, 0, p);
      chestZ = lerp(chestZ, 0, p);
      // a set to the side: the trunk leans after it, the near shoulder down and the far one up, and the hips go over that way
      const lean = this.st.side * this.st.chestDone * (1 - (sm.released ? sm.after.relax : 0));
      chestZ += S.turn.tilt * lean;
      passLat -= S.turn.over * H * lean;
      if (st !== 'air' && st !== 'load' && !jumped) {
        // (the further off the net the longer the set, and the more of it comes from the legs; and they go down with the ball, not before it)
        const deep = S.deep.sit * smoothstep(S.deep.from, S.deep.full, Math.abs(a.rpos.z));
        const down = sm.released || sm.absorbing ? 1 : lerp(S.deep.wait, 1, smoothstep(S.deep.sink, S.drive, this.setLeft));
        const sit = ((S.sit * (1 + V.sit * sty.sit) + deep) * down + S.absorb * sm.absorb) * H;
        if (sm.released) lift = S.heel * H * sm.push.long * (1 + V.rise * sty.rise) * sm.legs;
        // (a hair short of straight: the knees never lock)
        drop = lerp(drop, lerp(sit, -S.heelHips * lift, sm.legs), p);
        hipsFwd = S.behind * H * (sm.legs - 1) * p;
      }
      // (a one-hand set: the trunk tips away from the net, the net shoulder lifted)
      // (not for a dump: the far hand reaches across to the net)
      if (sm.act?.oneHand && sm.act.oneHand !== 'dump') chestZ += this.netSide() * CHARACTER.oneHand.lean * p;
      if (sm.released) {
        const k = sm.after.push * (1 - sm.after.relax);
        const front = (1 - sm.push.back) * sm.push.long * (1 + V.lean * sty.lean);
        spineX += (S.archSpine * sm.push.back - S.lean * front) * k;
        chestX += S.archChest * sm.push.back * k;
        hipsFwd += (S.archHips * sm.push.back + S.shift * front) * H * k;
        // (and each finish a little different: the trunk turned after the ball, tipped to a side)
        chestY += V.twist * sty.twist * k;
        chestZ += V.tilt * sty.tilt * k;
      }
      bodyRate = sm.released && sm.after.push < 1 ? S.bodyRate[1] : S.bodyRate[0];
      if (jumped) {
        // (the knees take the fall: the hips go on down as fast as they came and slow to a stop, and come up again)
        drop = S.land.stand * H + sink(a.landImpact, tSinceLand, S.land.stiff);
        bodyRate = S.land.rate;
      }
    }
    // the right foot steps ahead to set (a new step only well before the ball arrives: nobody steps on the touch)
    const ready = !sm.on && this.readySet > 0 && this.setLeft < Infinity;
    this.setStance = (sm.on && !this.taking) || ready ? 1 : 0;
    this.setStep =
      (sm.on && !this.taking && !sm.released && !sm.absorbing && sm.tArr > CHARACTER.set.stepBy) ||
      (ready && this.setLeft > CHARACTER.set.stepBy);
    const blockAct = act && act.kind === 'block' ? act : null;
    const press = blockAct && st === 'air' ? (blockAct.press ?? 0) : 0;
    if (blockAct) {
      const p = smooth01((tr - blockAct.t0) / 0.12);
      spineX = lerp(spineX, st === 'air' ? 0 : -0.08, p);
      chestX = lerp(chestX, 0.0, p);
      // the shoulders turn square to the net over the feet, and the hips with them as the body folds over it
      const square = wrapAngle(blockFacing(a, this.yaw).yaw - this.yaw);
      // (the hips finish turning in the air, under shoulders already square: later, the later it was)
      const left = st === 'air' ? this.steps.airTurn(tr - a.takeoffT) : 0;
      chestY = lerp(chestY, square * (1 - press) - left, p);
      hipsY = lerp(hipsY, square * press + left, p);
      // a reach to the side: the whole upper body leans into it, from the hips
      const tilt = sideLean(a);
      hipsZ = lerp(hipsZ, -CHARACTER.blockPose.hips * tilt, p);
      chestZ = lerp(chestZ, -(1 - CHARACTER.blockPose.hips) * tilt, p);
      if (st !== 'air' && st !== 'load') drop = lerp(drop, 0.05 * H, p);
      if (blockAct.slam) {
        const S = CHARACTER.slam;
        const since = tr - blockAct.slamT!;
        spineX -= S.crunch * smooth01(since / S.fold[0]) * (1 - smooth01((since - S.fold[1]) / S.fold[1]));
      }
      bodyRate = 25;
    }
    this.stepToBlock(dt, tr);
    // in the air the whole body goes with the press: chest over the net, hips back, legs in
    const BF = CHARACTER.blockForm;
    const form = this.form;
    const fold = blockForm(a, press, blockAct?.pushed ?? 0);
    const fk = damp(blockAct ? BF.rate[0] : BF.rate[1], dt);
    form.back = lerp(form.back, fold.back, fk);
    form.up = lerp(form.up, fold.up, fk);
    form.lean = lerp(form.lean, fold.lean, fk);
    form.legs = lerp(form.legs, fold.legs, fk);
    form.press = lerp(form.press, press, fk);
    // (the soft parts of the legs, shaken by a landing)
    stepShake(this.shake, this.fell - a.vel.y < 0 && st === 'land' ? a.vel.y - this.fell : 0, dt);
    this.fell = a.vel.y;
    const k = damp(bodyRate, dt);
    bd.drop = lerp(bd.drop, drop, k);
    bd.spineX = lerp(bd.spineX, spineX, k);
    bd.chestX = lerp(bd.chestX, chestX, k);
    bd.chestY = lerp(bd.chestY, chestY, k);
    bd.hipsY = lerp(bd.hipsY, hipsY, k);
    bd.hipsX = lerp(bd.hipsX, hipsX, k);
    // (the side lean of a block is the simulation's, already eased: the head goes with the hands)
    const sideK = blockAct ? damp(CHARACTER.blockPose.follow, dt) : k;
    bd.hipsZ = lerp(bd.hipsZ, hipsZ, sideK);
    bd.chestZ = lerp(bd.chestZ, chestZ, sideK);
    this.setLift = lerp(this.setLift, lift, k);
    this.setHipsFwd = lerp(this.setHipsFwd, hipsFwd, k);
    this.passLat = lerp(this.passLat, passLat, k);
    this.passTip = lerp(this.passTip, passTip, k);
    // a blocker on its way to its block and off the floor: the steps have the trunk
    const stepW = this.blockTrunk(dt);
    // a serve has the trunk as it is: its keys are smooth already
    if (sv.w > 0) {
      const S = sv.trunk;
      const V = CHARACTER.serve;
      const w = smooth01(sv.trunkW);
      bd.drop = lerp(bd.drop, S.drop, w);
      // (it arches back along its length, and bends forward at the hips)
      const [atHips, atChest] = S.arch < 0 ? V.fold : [V.hips, V.chest];
      bd.spineX = lerp(bd.spineX, S.arch * (1 - atChest - atHips), w);
      bd.chestX = lerp(bd.chestX, S.arch * atChest, w);
      bd.hipsX = lerp(bd.hipsX, S.arch * atHips, w);
      bd.hipsY = lerp(bd.hipsY, S.hips, w);
      bd.chestY = lerp(bd.chestY, S.twist, w);
      bd.hipsZ = lerp(bd.hipsZ, 0, w);
      bd.chestZ = lerp(bd.chestZ, S.side, w);
      this.setHipsFwd = lerp(this.setHipsFwd, S.ahead, w);
    }

    // apply torso
    const d = rig.dims;
    // (forward is -z in the body's own frame)
    // (a pass's hit goes straight on top of the pose: it is quicker than the body follows one)
    const hit = pm.hit;
    B.hips.position.set(
      form.back * Math.sin(bd.hipsY) + this.passLat,
      d.hipY - bd.drop + form.up - hit.sink,
      form.back * Math.cos(bd.hipsY) - this.setHipsFwd + hit.back,
    );
    // at the net the hips sit back so the knees stay on their own side (the amount is found in updateLegs)
    this.netSitApplied = 0;
    if (this.netSit > 1e-4) {
      const sd = a.side * this.netSit;
      B.hips.position.x += -Math.sin(this.yaw) * sd;
      B.hips.position.z += Math.cos(this.yaw) * sd;
      this.netSitApplied = this.netSit;
    }
    // (turned, then leaning to a side, then folded: a block's fold is toward the net whichever way the feet are.
    // A dive's pitch goes the same way: it only differs from the order before while the hips still turn into it)
    B.hips.rotation.set(bd.hipsX - form.lean * BF.split[0], bd.hipsY, bd.hipsZ, 'YZX');
    // at the net the lean is limited: a head below the tape stays on its own side. (Only the lower
    // back's share of a block's lean is limited here: the hips' and the chest's are not. What keeps a
    // blocker's body off the net is upstream, the shoulders never leaning closer than `BLOCK.shoulderOff`
    // to it (`shoulderLean`); loosen that and this does not catch it.)
    let lean = bd.spineX - form.lean * BF.split[1] + hit.lean;
    if (lean < 0 && stepW < 1 && !this.freeOfNet && a.rpos.y + CHARACTER.netClear.headHeight * H < this.netTop + CHARACTER.netClear.above) {
      const room = a.rpos.z * a.side - CHARACTER.netClear.head + form.back;
      const lever = CHARACTER.netClear.headLever * H;
      if (room < lever && Math.abs(a.rpos.x) < COURT.netHalfLength + CHARACTER.netClear.pastPost)
        lean = Math.max(lean, -Math.asin(clamp01(room / lever)));
    }
    // (the turn with a set is eased already)
    const turned = bd.chestY + hit.yaw + this.st.chest;
    B.spine.rotation.set(lean * CHARACTER.trunkLean.spine, turned * 0.4, bd.chestZ * 0.5 + this.passTip + hit.tip);
    B.chest.rotation.set(lean * CHARACTER.trunkLean.chest + bd.chestX - form.lean * BF.split[2], turned * 0.6, bd.chestZ * 0.5);
    this.trunkPitch = bd.hipsX + lean + bd.chestX - form.lean * (BF.split[0] + BF.split[2]);
    B.neck.rotation.set(0, 0, 0);
    B.head.rotation.set(0, 0, 0);
    for (const n of [
      'clavL',
      'clavR',
      'upperArmL',
      'upperArmR',
      'lowerArmL',
      'lowerArmR',
      'handL',
      'handR',
      'fingersL',
      'fingersR',
      'thighL',
      'thighR',
      'shinL',
      'shinR',
      'footL',
      'footR',
    ] as BoneName[]) {
      B[n].quaternion.identity();
    }
    B.head.scale.setScalar(this.hideHead ? 0.001 : 1);
    poseFrom(this.root);

    // ================================================== legs
    this.updateLegs(dt, tr, speed, vLocal);
    this.measureBody();

    // ================================================== arms
    this.updateArms(dt, tr, swingS, swingF, recover, swing);

    this.snapArms = false;

    // ================================================== head look
    this.updateHead(dt);

    this.updateFxAnchors();
  }

  /** FX anchors (palms, head) from the current pose; the replay calls it after posing a frame */
  updateFxAnchors(): void {
    const B = this.rig.bones;
    flexMuscles(B, this.shake.x, this.rig.material.flex);
    B.handR.getWorldPosition(this.palmR);
    B.handL.getWorldPosition(this.palmL);
    B.head.getWorldPosition(this.headPos);
  }

  // ------------------------------------------------------------ legs
  private updateLegs(dt: number, tr: number, speed: number, vLocal: V): void {
    const a = this.athlete;
    const H = this.H;
    const B = this.rig.bones;
    const d = this.rig.dims;
    const st = a.state;
    const ankleY = d.ankleY;
    // the hitting side's leg (right for a righty): plants first, tucks most in the air
    const hs = a.hand;

    // (a knee a serve had turned out comes back over a moment)
    const back = 1 - damp(CHARACTER.serve.turnRate, dt);
    for (const f of this.feet) f.kneeW = f.kneeW > 1e-3 ? f.kneeW * back : 0;
    if (st === 'dive') {
      this.diveLegs(dt);
    } else if (this.steps.feetOn) {
      // (a blocker's own, blockSteps.ts: they stand where it puts them as it lets them go)
      this.footed = true;
      this.moving = false;
      for (let i = 0; i < 2; i++) {
        const f = this.feet[i];
        const o = this.steps.feet[i];
        this.steps.ankle(i, f.cur);
        f.pitch = o.pitch;
        f.plant.set(o.x, ankleY + o.y, o.z);
        f.yaw = o.yaw;
        f.stepping = false;
        if (o.down && !this.wasDown[i]) this.onFootstep?.(a, speed);
        this.wasDown[i] = o.down;
      }
    } else if (this.mo.feetOn) {
      // a serve's steps: each foot where it stands, rolling on its heel and its ball (serveMotion.ts)
      this.footed = true;
      this.moving = false;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const f = this.feet[i];
        const o = this.mo.feet[i];
        this.mo.ankle(i, f.cur);
        f.pitch = o.pitch;
        f.yaw = o.yaw;
        // (a one-foot take-off: the other knee is on its way up already)
        const up = this.mo.free(s);
        if (up > 0) {
          this.serveLeg(i, f, up);
          // (off the floor first, then ahead)
          f.cur.y = Math.max(f.cur.y + 4 * up * (1 - up) * SERVE_FORM.foot.lift.close * H, this.mo.clear(f.pitch));
        }
        // (one let go of in the air goes on from there)
        takeFoot(f, d);
        if (!o.down) startStep(f);
        if (this.serveUp[i] && o.down) this.onFootstep?.(a, speed);
        this.serveUp[i] = !o.down;
      }
    } else if (st === 'air' && this.mo.w > 0) {
      const V = CHARACTER.serve;
      for (let i = 0; i < 2; i++) {
        const f = this.feet[i];
        // (off the floor from where they were, then as the hips swing them)
        const k = damp(lerp(V.legRate[0], V.legRate[1], smooth01((tr - a.takeoffT) / V.legIn)), dt);
        _t4.copy(f.cur.add(this.rootMove));
        const pitch = f.pitch;
        this.serveLeg(i, f, smooth01((tr - a.takeoffT) / V.legIn));
        f.cur.lerpVectors(_t4, f.cur, k);
        f.pitch = lerp(pitch, f.pitch, k);
        f.cur.y = Math.max(f.cur.y, this.mo.clear(f.pitch));
        f.plant.copy(f.cur);
        f.stepping = false;
        this.serveUp[i] = true;
      }
    } else if (st === 'hurdle') {
      // over the boards: the lead leg reaches out over them and lands first, the trail leg comes over
      // folded and out to the side (hurdleMotion.ts); a foot over the boards is always above them
      const u = this.hurdleU();
      const hipH = d.hipY - this.body.drop;
      const legLen = d.thigh + d.shin;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const f = this.feet[i];
        const lead = s === a.hurdleLead;
        const k = hurdleFoot(u, lead, _hf);
        this.bodyToWorld(s * k.lat * H, 0, k.fwd * H, _t3);
        _t4.set(a.rpos.x + _t3.x, a.rpos.y + hipH - k.below * legLen, a.rpos.z + _t3.z);
        f.cur.add(this.rootMove);
        f.cur.lerp(_t4, damp(30, dt));
        f.cur.y = Math.max(f.cur.y, ankleY, ankleFloor(f.cur.x, f.cur.z, ankleY));
        // the lead foot's toes up as it reaches, down for the landing; the trail foot's pointed under it
        f.pitch = lerp(f.pitch, lead ? lerp(-0.25, 0.2, smooth01((u - 0.6) / 0.4)) : 0.7, damp(14, dt));
        f.plant.copy(f.cur);
        f.stepping = false;
      }
    } else if (st === 'air') {
      // body-relative leg pose
      const tSince = tr - a.takeoffT;
      const rise = smooth01(tSince / 0.14);
      const attack = a.airIntent === 'attack' && !(a.action && a.action.kind === 'block');
      const tuck = attack ? smooth01((tSince - 0.12) / 0.25) : 0;
      // after the swing, legs come forward for landing
      const sw = a.action && a.action.kind === 'swing' ? a.action : a.lastAction && a.lastAction.kind === 'swing' ? a.lastAction : null;
      let kick = 0;
      if (sw && tr > sw.t0) kick = smooth01((tr - sw.t0) / 0.3) * (1 - 0.55 * smooth01((tr - sw.contactT - 0.12) / 0.3));
      // the bow: a charging wind-up pulls the heels further up and back
      const wu = a.action && a.action.kind === 'windup' ? a.action : null;
      const bow = attack ? (wu ? windupCharge(wu.t0, tr) : sw && !sw.tip && tr < sw.contactT ? sw.charge : 0) : 0;
      // the jackknife: right after a hard contact the knees snap up in front, then let go for the landing
      let pike = 0;
      if (sw && !sw.tip && tr >= sw.contactT) {
        const ts = tr - sw.contactT;
        pike = sw.charge * smooth01(ts / 0.07) * (1 - smooth01((ts - 0.1) / 0.25));
      }
      const descending = a.vel.y < -1.5 ? smooth01((-a.vel.y - 1.5) / 2) : 0;
      // the last of the drop: the legs open and the feet reach down, so they meet the floor as the body arrives
      const reachDown = a.vel.y < 0 ? 1 - smoothstep(0.06, 0.5, a.rpos.y) : 0;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const f = this.feet[i];
        const hipH = d.hipY - this.body.drop;
        // extended: feet under the hips, toes pointed
        let lat = s * 0.06 * H;
        let up = hipH - (d.thigh + d.shin) * 0.985;
        let fwd = -0.02 * H;
        // tucked: knees bent, feet behind (spike air pose)
        const tk = Math.max(0, tuck - kick * 0.8) * (s === hs ? 1 : 0.8);
        up = lerp(up, hipH - (0.33 - 0.045 * bow) * H, tk);
        fwd = lerp(fwd, -(0.15 + 0.05 * bow) * H, tk);
        // prepare to land
        const prep = Math.max(descending * 0.7, kick * 0.6);
        up = lerp(up, hipH - 0.42 * H, prep);
        fwd = lerp(fwd, (s === hs ? 0.02 : 0.06) * H, prep);
        lat = lerp(lat, s * 0.1 * H, prep);
        // jackknife after the hit
        up = lerp(up, hipH - 0.35 * H, pike * 0.8);
        fwd = lerp(fwd, (s === hs ? 0.1 : 0.14) * H, pike * 0.8);
        up = lerp(up, d.ankleY + 0.012 * H, reachDown);
        fwd = lerp(fwd, (s === hs ? 0.015 : 0.04) * H, reachDown);
        // blocking: straight legs, swung in toward the net from the hips (as far as the toes have room)
        const fm = this.form;
        const blocking = fm.press * (1 - reachDown);
        if (blocking > 0) {
          const leg = (d.thigh + d.shin) * CHARACTER.blockForm.straight;
          const room = a.rpos.z * a.side - (d.footLen - d.heel) - CHARACTER.netClear.toes + fm.back;
          const pike = this.steps.mine ? 1 + CHARACTER.blockRun.vary.pike * this.steps.m.pike : 1;
          const swing = Math.min(fm.legs * pike, Math.asin(clamp01(room / leg)));
          const ahead = leg * Math.sin(swing) - fm.back;
          up = lerp(up, hipH + fm.up - (d.hipY - d.hipJointY) - leg * Math.cos(swing), blocking);
          fwd = lerp(fwd, ahead * Math.cos(this.body.hipsY), blocking);
          lat -= ahead * Math.sin(this.body.hipsY) * blocking;
        }
        // a block's legs: thrown sideways they swing the other way, and no two hang the same (blockSteps.ts)
        const own = this.steps.airLeg(s, tSince, reachDown, fm.press);
        if (this.steps.mine) {
          // (the knee bends that much more, or less, under a thigh that stays where it is; then the whole leg turns about its hip)
          const hip = hipH + fm.up - (d.hipY - d.hipJointY);
          const [x0, z0] = [s * d.hipJointX, -fm.back];
          let [x, y, z] = [lat - x0, hip - up, fwd - z0];
          const [long, len] = [d.thigh + d.shin, Math.hypot(x, y, z)];
          const bent = 2 * Math.acos(Math.min(1, len / long));
          const bend = Math.max(CHARACTER.blockRun.fly.knee.least, bent + own.knee);
          const short = (long * Math.cos(bend / 2)) / len;
          [x, y, z] = [x * short, y * short, z * short];
          const fore = own.fore - (bend - bent) / 2;
          [y, z] = [y * Math.cos(fore) - z * Math.sin(fore), z * Math.cos(fore) + y * Math.sin(fore)];
          const o = a.side * own.out;
          [y, x] = [y * Math.cos(o) - x * Math.sin(o), x * Math.cos(o) + y * Math.sin(o)];
          lat = x0 + x;
          fwd = z0 + z;
          up = hip - y;
        }
        this.bodyToWorld(lat, 0, fwd, _t3);
        const target = _t4.set(a.rpos.x + _t3.x, a.rpos.y + up, a.rpos.z + _t3.z);
        // the feet travel with the body and ease towards their pose from there (easing in the world
        // would leave them trailing a quarter of a metre above a falling body)
        f.cur.add(this.rootMove);
        // (thrown sideways, the legs are still where the floor left them)
        f.cur.lerp(target, damp(rise < 1 ? lerp(30, CHARACTER.blockRun.fly.rate, this.steps.late) : 16, dt));
        f.pitch = lerp(
          f.pitch,
          lerp(lerp(lerp(0.9, 0.5, prep), 0.22, reachDown), CHARACTER.blockForm.feet, blocking) + own.toe,
          damp(12, dt),
        );
        f.plant.copy(f.cur);
        f.stepping = false;
      }
    } else if (st === 'load') {
      // two-step plant: the hitting-side foot lands first (right for a righty), the other closes slightly ahead.
      // (Up to set it is right, left whichever hand hits: the right foot is the one by the net)
      const first = a.hopH !== null ? 1 : hs;
      if (!this.loadFeetInit) {
        this.loadFeetInit = true;
        const lead = clamp(a.loadApproach * 0.1, 0, 0.45) + 0.05;
        for (let i = 0; i < 2; i++) {
          const s = i === 0 ? -1 : 1;
          const f = this.feet[i];
          if (!this.footed) takeFoot(f, d);
          startStep(f);
          // (up to set: the right foot stays the one nearer the target, as off the floor)
          const fwd = lead + (a.hopH !== null ? s * 0.5 * CHARACTER.set.stagger * H : s !== hs ? 0.06 * H : -0.01 * H);
          this.bodyToWorld(s * 0.12 * H, 0, fwd, _t3);
          f.to.set(a.rpos.x + _t3.x, ankleY, a.rpos.z + _t3.z);
        }
        this.footed = true;
      }
      // (a foot far behind takes as long as a leg does to swing it through, and the one that closes is never down before the other)
      const takes = (f: FootState) => clamp(f.from.distanceTo(f.to) / Math.max(CHARACTER.limbs.foot, 2.6 * a.loadApproach), 0.075, 0.13);
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const f = this.feet[i];
        const t0 = s === first ? 0 : 0.035;
        const p = smooth01((a.loadT - t0) / (s === first ? takes(f) : Math.max(takes(f), takes(this.feet[1 - i]))));
        f.plant.lerpVectors(f.from, f.to, p);
        f.plant.y += Math.sin(Math.PI * p) * 0.05 * H * (p < 1 ? 1 : 0);
        f.pitch = lerp(f.pitch, -0.15 * (1 - p), damp(20, dt));
        if (p < 1) f.yaw = f.fromYaw + wrapAngle(this.footYaw(s) - f.fromYaw) * p;
        else {
          turnFoot(f, d, this.footYaw(s), dt);
          rollToReach(f, d, this.hipJoint(i, _f1), dt);
        }
        setAnkle(f, d);
        f.stepping = false;
      }
    } else {
      // ---- gait cycle
      // steps a second from the speed, a walk's or a run's; the stride is what that cadence needs
      const G = CHARACTER.gait;
      const rw = smoothstep(G.toRun[0], G.toRun[1], speed);
      const sprintW = smoothstep(G.toRun[1], G.sprint, speed);
      this.runW = rw;
      const hz = lerp(G.walkHz + G.walkHzV * speed, G.runHz + G.runHzV * speed, rw);
      const C = (2 * speed) / hz; // stride (m)
      this.gaitPhase = (this.gaitPhase + (hz / 2) * dt) % 1;
      const duty = lerp(G.walkDuty, lerp(G.runDuty, G.sprintDuty, sprintW), rw);
      this.duty = duty;
      const ml = Math.hypot(vLocal.x, vLocal.z) || 1;
      const dirLat = vLocal.x / ml;
      const dirFwd = vLocal.z / ml;
      // a move across the body is a side step: lead foot out, trail foot in, never crossing
      const SH = CHARACTER.shuffle;
      const shuffleOn = smoothstep(SH.from, SH.full, Math.abs(dirLat)) * (1 - a.sprint);
      const F = CHARACTER.footing;
      // (in a pass its own feet carry the body, until the run has it: a lunge, a step back or a fall is not a walk;
      // the ball played, one who is off somewhere is off with the first step)
      const off = this.pm.touched && !a.carried && this.pm.fallW < 0.5 && Math.hypot(a.cmd.moveX, a.cmd.moveZ) > 0.1;
      const moving = this.pm.stance && !off ? this.runs : speed > (this.moving ? F.still : F.go);
      // (from a stand there is no run to go over from)
      this.shuffleW = lerp(this.shuffleW, shuffleOn, moving && !this.moving ? 1 : damp(SH.rate, dt));
      const Cs = clamp(speed / SH.hz, SH.min * H, SH.max * H);
      this.shufflePhase = (this.shufflePhase + (speed * dt) / Cs) % 1;
      const shW = Math.max(SH.width * H, Cs / 4 + SH.gap * H);
      const leadS = dirLat < 0 ? -1 : 1;
      // setting off, or going over from a run to a side step, the foot left behind goes first
      if (!this.footed) for (const f of this.feet) takeFoot(f, d);
      this.footed = true;
      const sided = this.shuffleW > 0.5;
      if (moving && (!this.moving || sided !== this.sided)) {
        const i = this.firstFoot(sided, dirLat, dirFwd, shW);
        this.stepOff(i, sided, leadS, duty);
        if (!this.moving && !this.feet[i].stepping) {
          startStep(this.feet[i]);
          this.feet[i].first = true;
        }
      }
      this.moving = moving;
      this.sided = sided;
      // each foot has its own side of the way it goes: running across the body the legs pass each other, one in front
      if (Math.abs(dirFwd) > F.across) this.ahead = Math.sign(dirFwd);
      if (moving && !sided) this.bodyToWorld(dirFwd * this.ahead, 0, -dirLat * this.ahead, _n1);
      else this.bodyToWorld(1, 0, 0, _n1);
      // the feet are the pass's: the ball is still to come, or it has been played and they stop there. Off somewhere else, a run is a run
      // again, however long the arms still have it
      const toPass = this.pm.stance && !off;
      // stepping on the spot, waiting for the ball (not you, not in a set's stance or a cover's crouch)
      const Rh = CHARACTER.rhythm;
      const Lo = CHARACTER.loose;
      // (nor with the ball coming down to be set: a setter who is there stands still)
      const rhythmOn =
        !a.isUser && this.setLeft === Infinity && this.readyW > 0.5 && this.lowW < 0.5 && this.setStance < 0.5 && !this.setStep;
      this.rhythmT = rhythmOn ? this.rhythmT + dt : 0;
      // (`a.id * 2.3`: the same per-player tempo as the ready bounce)
      const rhythmEvery = 1 / (2 * Rh.hz * (1 + Lo.tempo * Math.sin(a.id * 2.3)));
      for (let k = 0; k < 2; k++) {
        // (stepping into a set, the right foot goes first: "right foot forward"; the left closes after. Out to a wide ball it is the near one)
        const i = this.setStep || (this.pm.stance && this.pm.outTo > 0) ? 1 - k : k;
        const s = i === 0 ? -1 : 1;
        const f = this.feet[i];
        // a pass's own feet (passMotion.ts): out into the base with a hop, a step out under a wide ball
        const pf = !moving && this.pm.stance ? this.pm.feet[i] : null;
        // (the last step of a run into a dig is that step out too: the knee makes room for the arms)
        const last = toPass && this.toBall < CHARACTER.pass.step.before;
        f.out = lerp(f.out, pf || last ? this.pm.feet[i].toes : 0, damp(12, dt));
        // (and with no time left for another step, the leg behind stays behind: its knee would come through where the arms are. Not
        // straight ahead: there the arms are out in front of both knees)
        const [side, ahead] = CHARACTER.pass.step.straight;
        const stays = !!pf || (toPass && this.toBall < CHARACTER.pass.step.last * (1 - smoothstep(side, ahead, dirFwd)));
        const way = this.footYaw(s);
        const hip = this.hipJoint(i, _f1);
        const wasY = f.plant.y;
        const other = this.feet[1 - i];
        const wasUp = f.stepping;
        // (the other foot had to go before its time: this one is down no later than it is in a run, the body does not hang in the air)
        const flight = Math.max(F.drop, (moving && !sided ? 0.5 - duty : 0) * (2 / hz));
        const due = !pf && other.stepping && this.wentFirst === i ? Math.max(flight - other.u * other.dur, dt) : Infinity;
        if (!moving) {
          // ---- idle: planted with stepping
          const desired = this.standFoot(i, s, _t3);
          const dist = Math.hypot(desired.x - f.plant.x, desired.z - f.plant.z);
          const may = pf ? !other.stepping || this.pm.hop : !other.stepping && !this.planted;
          const off = dist > (pf ? CHARACTER.pass.step.off : this.setStep ? CHARACTER.set.step : 0.2);
          if (pf?.drag) {
            // (pulled along the floor after the body, not picked up)
            f.stepping = false;
            f.plant.lerp(desired, damp(CHARACTER.dig.feet.drag, dt));
          } else if (!f.stepping && may && (off || Math.abs(wrapAngle(way - f.yaw)) > F.turnStep)) {
            startStep(f);
            f.dur = pf ? this.pm.stepTime : clamp(0.1 + dist * 0.2, 0.12, 0.22);
            f.lift = (pf ? CHARACTER.pass.step.lift : 0.045) * H;
            // (turned round on the spot, the feet come round after the body: not a step to be heard)
            f.quiet = !off;
          } else if (!f.stepping && !other.stepping && i === this.rhythmFoot && this.rhythmT >= rhythmEvery) {
            // a small step on the spot: up and down again, a touch forward or back of the stance
            this.rhythmT = 0;
            this.rhythmFoot = 1 - i;
            startStep(f);
            const back = (Math.floor(tr * Rh.hz) + i) % 2 === 0 ? 1 : -1;
            this.bodyToWorld(0, 0, back * Rh.reach * H, f.to).add(desired);
            f.dur = Rh.dur;
            f.lift = Rh.lift * H;
            f.onSpot = f.quiet = true;
          }
          if (f.stepping) {
            // (a step on the spot keeps its own small offset; any other step goes to where the stance will be)
            // (and a pass's to the place it has on the floor)
            if (stepLeft(f) > due) f.dur = due / (1 - f.u);
            this.plantToSet(f);
            const want = f.onSpot ? f.to : pf ? desired : desired.addScaledVector(a.vel, stepLeft(f));
            const down = swingFoot(f, d, hip, a.vel, want, way, dt);
            const lift = Math.max(clearance(f, H), Math.sin(Math.PI * smooth01(f.u)) * f.lift);
            f.plant.y = approach(f.plant.y, ankleY + lift, F.raise * dt);
            // (a step on the spot is drawn only: a waiting player's patter is not heard, and does
            // not take the footstep sound's turn from a player who is moving)
            if (down && !f.quiet) this.onFootstep?.(a, 0.5);
          }
          // (up on the balls of the feet at the end of a long set: the ankle rises, the toes stay down.
          // Only a set's heels come up and down this quickly: any other planted foot flattens as it did)
          const toes = Math.asin(clamp01(this.setLift / (d.footLen - d.heel)));
          // (the far foot of a step out is up on its toes, the ankle over them)
          const heel = Math.max(pf && !f.stepping ? pf.heel : 0, f.bent);
          // (down from a jump on the balls of the feet, the heels come down at once)
          const flat =
            this.sm.on && !this.taking ? CHARACTER.set.heelRate : f.bent > 0 ? CHARACTER.pass.ankle.foot : st === 'land' ? F.landed : 10;
          f.pitch = lerp(f.pitch, Math.max(toes, heel), damp(flat, dt));
        } else {
          // ---- moving: each foot is put down ahead and stays there while the body goes on over it
          const ph = (this.gaitPhase + (s > 0 ? 0 : 0.5)) % 1;
          const on = clamp01(speed / G.bobFull);
          const strike = lerp(G.strike, G.runStrike, rw);
          const sw = this.shuffleW;
          let pitch: number;
          // the side step: the lead foot moves in the first half of the pair, the trail foot in the second
          const v = s === leadS ? 2 * this.shufflePhase : 2 * this.shufflePhase - 1;
          const up = sided ? v >= 0 && v < 0.5 : ph >= duty && ph < (1 + duty) / 2;
          // how long the step takes (s): slowing into a pass a foot may set off when the body hardly moves, and it is put down all the same
          const dur = Math.max(F.quickest, (sided ? Cs / (2 * Math.max(speed, F.still)) : ((1 - duty) * 2) / hz) * (f.first ? F.first : 1));
          // (slower than a run, one foot is always down)
          // (arriving under a ball to set, the last step has been taken: the foot is not lifted again on the touch)
          const last = this.planted && speed < CHARACTER.set.feet.run;
          if (!f.stepping && up && !stays && !last && (rw > 0 || !other.stepping)) startStep(f);
          if (f.stepping) {
            f.dur = f.u === 0 ? dur : approach(f.dur, dur, F.hurry * dt);
            // (the last step into a dig is down as the ball is there)
            if (this.pm.stance && this.toBall > 0 && this.toBall < stepLeft(f))
              f.dur = Math.max(F.quickest, this.toBall / Math.max(1 - f.u, 0.1));
            if (stepLeft(f) > due) f.dur = due / (1 - f.u);
            this.plantToSet(f);
            // where it comes down: ahead of where the body will be, by half its way back from there
            const along = lerp(0.5 * duty * C - speed * F.behind, Cs / 4, sw);
            // (stopping for a pass, the feet come down as wide as its base)
            const PB = CHARACTER.pass.base;
            const braking = this.pm.stance && !this.pm.touched ? 1 - smoothstep(PB.brake[1], PB.brake[0], speed) : 0;
            const run = lerp(lerp(G.walkWidth, G.runWidth, rw), this.pm.by(PB.foot) * 0.8, braking);
            const width = lerp(run * H, shW, sw);
            this.bodyToWorld(dirLat * along, 0, dirFwd * along + 0.02 * H, _t4).addScaledVector(_n1, s * width);
            // (slowing to a stop, in the stance it will stand in)
            const stand = this.standFoot(i, s, _t3).sub(a.rpos);
            // (the last step into a ball for the hands comes down in the stance itself, the one behind under the hips, not a stride ahead)
            const planted = toPass && (this.pm.touched || this.toBall < CHARACTER.pass.step.before) ? this.pm.finger : 0;
            _t4.lerp(stand, Math.max(planted, 1 - smoothstep(F.still, F.stride, speed)));
            // (into a dig the body goes on only until the ball is there, and a little after: it stops over this foot)
            const goes = toPass ? Math.min(stepLeft(f), this.toBall + CHARACTER.pass.step.brakes) : stepLeft(f);
            _t4.add(a.rpos).addScaledVector(a.vel, goes);
            // (no longer a lunge than legs make, from the foot left behind, as far as that is pulled along)
            if (toPass && !other.stepping) {
              _f2.copy(hip).addScaledVector(a.vel, goes);
              const back = _t3.copy(other.plant);
              within(back, _f2.x, _f2.z, footReach(d, hip.y));
              within(_t4, back.x, back.z, CHARACTER.pass.step.wide * H);
            }
            // (a side step's feet close up, and stay apart)
            if (sided && !other.stepping) {
              const apart = s * ((_t4.x - other.plant.x) * _n1.x + (_t4.z - other.plant.z) * _n1.z);
              _t4.addScaledVector(_n1, s * Math.max(0, SH.close * H - apart));
            }
            const down = swingFoot(f, d, hip, a.vel, _t4, way, dt);
            // the swing: highest early, the heel up behind the body, then the leg reaches out
            const u = f.u;
            // (as low as he is for a hard one, the foot only skims through under him)
            const skim = lerp(
              1,
              CHARACTER.pass.step.skim,
              this.pm.w * smoothstep(PB.drop[2], CHARACTER.pass.drops[1], this.pm.pose.drop / H),
            );
            const ankle =
              skim * Math.sin(Math.PI * Math.pow(u, G.kick)) * lerp(G.walkLift, lerp(G.runLift, G.sprintLift, sprintW), rw) * H * on;
            pitch = lerp(G.toeOff, -strike, u);
            const lift = Math.max(clearance(f, H), lerp(ankle - rolled(d, f.pitch).up, Math.sin(Math.PI * u) * SH.lift * H, sw));
            f.plant.y = approach(f.plant.y, ankleY + lift, F.raise * dt);
            if (down) {
              this.onFootstep?.(a, speed);
              // (off a hop into a run both feet were in the air: the steps go on from the one that is down)
              const early = (this.gaitPhase + (s > 0 ? 0 : 0.5)) % 1;
              if (!sided && early > duty && early < 0.9) this.gaitPhase = s > 0 ? 0 : 0.5;
            }
          } else {
            // heel first, flat, then onto the toes (the ankle rises as the heel comes up)
            const u = Math.min(1, ph / duty);
            pitch = u < G.flat ? -strike * (1 - u / G.flat) : u < 1 - G.heelOff ? 0 : G.toeOff * ((u - (1 - G.heelOff)) / G.heelOff);
          }
          // (down to a ball in mid-stride the ankle gives as far as it goes, and then the heel comes up)
          f.pitch = lerp(
            f.pitch,
            Math.max(pitch * on * (1 - sw), f.bent > 0 ? f.bent : -Infinity),
            damp(f.bent > 0 ? CHARACTER.pass.ankle.foot : F.roll, dt),
          );
        }
        if (!f.stepping) {
          f.plant.y = lerp(f.plant.y, ankleY, damp(25, dt));
          turnFoot(f, d, way, dt);
          // (running down to a low ball the steps are short: a foot trails no further than `trail` body heights behind the hips)
          const trails = toPass && moving && !sided && Math.hypot(f.plant.x - hip.x, f.plant.z - hip.z) > CHARACTER.pass.step.trail * H;
          if ((!rollToReach(f, d, hip, dt, lerp(CHARACTER.footing.soft, CHARACTER.set.knee, this.pushes)) || trails) && !stays) {
            // the body has gone on too far for this foot: it goes after it (in a pass it is pulled along, below)
            startStep(f);
            f.dur = F.late;
            f.lift = 0.045 * H;
            if (moving) this.stepOff(i, sided, leadS, duty);
          }
        }
        // (a dig on the run that ends in a fall catches a foot in mid-stride: it comes down, it is not put there)
        if (this.pm.fallW > 0) f.plant.y = Math.max(f.plant.y, wasY - CHARACTER.dig.footDown * dt);
        if (f.stepping && !other.stepping) this.wentFirst = i;
        if (f.stepping || wasUp) goRound(f, other, d, s, _n1.x, _n1.z, dt);
        this.offNet(f.plant, f.yaw);
        setAnkle(f, d);
        if (stays) this.pullAlong(i, f);
        f.cur.y += this.hop;
      }
    }
    // off the floor, or down on it, the feet go with the body
    if (st !== 'ground' && st !== 'land' && st !== 'load' && !this.steps.feetOn) {
      this.footed = this.moving = false;
      this.feet.forEach((f, i) => {
        // (a blocker's turn with its hips in the air, at leisure)
        const own = st === 'air' && this.steps.mine;
        const round = wrapAngle(this.footYaw(i === 0 ? -1 : 1) + (own ? this.body.hipsY : 0) - f.yaw);
        const most = CHARACTER.footing.spin * dt;
        f.yaw += own ? round * damp(CHARACTER.blockRun.toes.back, dt) : clamp(round, -most, most);
      });
    }

    // ---- however it got its new place, a foot goes there no faster than a leg swings (`CHARACTER.limbs`)
    this.feet.forEach((f, i) => {
      const was = this.footWas[i];
      // (a blocker's crossover is quicker, a diver's leg coming round, and the steps that plant for a jump)
      const swing =
        this.steps.feetOn || st === 'dive' ? CHARACTER.limbs.cross : st === 'load' ? CHARACTER.footing.fastest : CHARACTER.limbs.foot;
      const go = Math.max(swing, 2.6 * a.vel.length()) * dt;
      // (a hitter's leg swings from the body it flies with)
      if (st === 'air' && this.hit.w > 0) was.add(_t3.copy(this.rootMove).setY(0));
      const l = f.cur.distanceTo(was);
      if (l > go && was.lengthSq() > 0 && this.rootMove.lengthSq() < 0.09) f.cur.lerpVectors(was, f.cur, go / l);
      was.copy(f.cur);
    });

    // ---- at the net: the feet stay behind the centre line (toes and all)...
    const side = a.side;
    const atNet = this.atNet;
    if (!this.footed || st === 'load' || this.steps.feetOn) {
      for (const f of this.feet) {
        this.offNet(f.cur, f.yaw);
        this.offNet(f.plant, f.yaw);
      }
    }

    // ---- solve legs
    const solve = () => {
      let worst = Infinity;
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const L = s < 0 ? 'L' : 'R';
        const thigh = B[`thigh${L}` as BoneName];
        const shin = B[`shin${L}` as BoneName];
        const foot = B[`foot${L}` as BoneName];
        const f = this.feet[i];
        thigh.quaternion.identity();
        shin.quaternion.identity();
        poseFrom(thigh);
        // knee points forward and slightly out (over the toes, when they are turned out)
        this.bodyToWorld(s * (this.pm.stance ? Math.tan(0.12 + f.out) : 0.25 + Math.tan(f.out)), 0.05, 1, _pole);
        if (this.pm.fallW > 0) {
          // (forward the legs go from in front of the body to behind it: the knee stays ahead of the leg all the way)
          const k = fallKnee(this.pm.down!, s, _t3);
          const to = this.bodyToWorld(k.x, k.y, k.z, _t4);
          if (this.pm.down!.way === 'front') {
            const knee = this.kneeAhead(s, f.cur, thigh, _f3);
            to.lerp(knee, smoothstep(0, 0.4, _f2.dot(this.bodyToWorld(0, 0, 1, _f1))));
          }
          _pole.normalize().lerp(to, this.pm.fallW);
        }
        // (a serve's foot turned out: the knee goes part of the way with it, from where the hips face)
        const serving = smooth01(this.mo.w);
        if (serving > 0) {
          const y = angleLerp(this.yaw + this.body.hipsY, f.yaw, CHARACTER.serve.knee);
          _pole.lerp(_t3.set(-Math.sin(y) + s * 0.15 * Math.cos(y), 0.05, -Math.cos(y) - s * 0.15 * Math.sin(y)), serving);
        }
        if (f.kneeW > 0) _pole.lerp(f.knee, f.kneeW);
        if (st === 'dive') this.kneeAhead(s, f.cur, thigh, _pole);
        // (a blocker turned along the net, or still turning in the air, bends its knees the way its hips and that foot face)
        if (this.steps.feetOn || (this.steps.mine && st === 'air')) {
          const y = angleLerp(this.yaw + this.body.hipsY, f.yaw, CHARACTER.blockRun.knee);
          _pole.set(-Math.sin(y) + s * 0.15 * Math.cos(y), 0.05, -Math.cos(y) - s * 0.15 * Math.sin(y));
        }
        if (st === 'hurdle' && s !== a.hurdleLead) {
          // the trail knee turns out to the side to come over the boards
          const o = trailOut(this.hurdleU());
          this.bodyToWorld(s * lerp(0.25, 1, o), lerp(0.05, 0.5, o), lerp(1, 0.15, o), _pole);
        }
        // (a leg is never quite straight: at its full length the knee was thrown about)
        const hip = thigh.getWorldPosition(_f1);
        const ankle = _f3.subVectors(f.cur, hip);
        ankle
          .setLength(
            softReach(
              ankle.length(),
              shin.position.length() + foot.position.length(),
              st === 'dive' || (st === 'air' && this.steps.mine) ? 1 : lerp(CHARACTER.limbs.knee, CHARACTER.set.knee, this.pushes),
            ),
          )
          .add(hip);
        twoBoneIK(thigh, shin, foot.position, ankle, _pole);
        // foot orientation: the way it stands, or with the body (+ slight toe-out); pitch from gait/air
        _q.setFromEuler(_e.set(-f.pitch, f.yaw, 0, 'YXZ'));
        parentInv(foot, _pq);
        foot.quaternion.copy(_pq.multiply(_q));
        if (this.loose[i] > 0) foot.quaternion.slerp(_q.setFromEuler(_e.set(-DIVE.toes, 0, 0)), this.loose[i]);
        poseFrom(foot);
        if (this.pm.stance) {
          // the shin leans no further over a flat foot than an ankle bends: the heel comes up, from the next frame on
          const A = CHARACTER.pass.ankle;
          const up = shin.getWorldPosition(_t3).sub(f.cur);
          const toe = _t4.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
          const over = Math.atan2(up.dot(toe), up.y) - f.pitch - A.bend;
          // (sat on the floor there is no weight on it)
          const sat = this.pm.down ? this.pm.fallW * toFloor(this.pm.down.amount) : 0;
          f.bent = clamp(f.bent + over * damp(A.rate, dt), 0, lerp(A.most, A.sat, sat));
        } else f.bent = 0;
        if (st === 'dive') {
          this.toesUp(foot);
          // (it turns no faster than a hand does: from a block's landing into a dive the knee it hangs from went over in one frame, and the foot with it)
          const was = this.soleWas[i];
          const now = foot.getWorldQuaternion(_cq2);
          const most = CHARACTER.limbs.turn * dt;
          if (was.lengthSq() > 0 && was.angleTo(now) > most) setWorldQuat(foot, _cq1.copy(was).rotateTowards(now, most));
        }
        worst = Math.min(worst, shin.getWorldPosition(_t3).z * side);
      }
      return worst;
    };
    const knee = solve();
    // ...and so do the knees: the hips sit back from the net as far as the bent knees need
    // (a blocker loads with the hips back, not with the knees under the net)
    const room = knee - CHARACTER.netClear.knee;
    const want = atNet ? Math.max(0, this.netSit - room) : 0;
    // back at once when the knees need it, forward again at leisure
    this.netSit = want > this.netSit ? want : lerp(this.netSit, want, damp(CHARACTER.netClear.sitRate, dt));
    if (this.netSit > 1e-4) {
      // the hips were already set back by last frame's amount (see update): take up the change and solve again
      const delta = this.netSit - this.netSitApplied;
      this.shiftHips(delta);
      this.netSitApplied = this.netSit;
      // (the hips' move is only part of the knee's: a blocker, right at the net, goes back the rest too)
      const short = CHARACTER.netClear.knee - solve();
      if (atNet && this.steps.feetOn && short > 0) {
        this.netSit += short;
        this.shiftHips(short);
        this.netSitApplied = this.netSit;
        solve();
      }
    }
    B.footL.getWorldQuaternion(this.soleWas[0]);
    B.footR.getWorldQuaternion(this.soleWas[1]);
  }

  /** a step under way as a ball to set comes down is over `feet.by` s before it is at the hands, as far as a leg is quick enough */
  private plantToSet(f: FootState): void {
    if (this.setLeft === Infinity) return;
    const left = this.setLeft - CHARACTER.set.feet.by;
    if (stepLeft(f) > left) f.dur = Math.max(CHARACTER.set.feet.quick, left / Math.max(1 - f.u, 0.1));
  }

  /** at the net, on the floor or over it: the feet and the knees stay on their own side */
  private get atNet(): boolean {
    return Math.abs(this.athlete.rpos.x) < COURT.netHalfLength + CHARACTER.netClear.pastPost && !this.freeOfNet;
  }

  /** an ankle at the net, its foot pointing `yaw`: behind the centre line, toes and all */
  private offNet(ankle: V, yaw: number): void {
    if (!this.atNet) return;
    const d = this.rig.dims;
    const side = this.athlete.side;
    const toes = (d.footLen - d.heel) * Math.abs(Math.cos(yaw)) + CHARACTER.netClear.toes;
    if (ankle.z * side < toes) ankle.z = side * toes;
  }

  /** where a leg hangs from (world), with both feet on the floor */
  private hipJoint(i: number, out: V): V {
    (i === 0 ? this.rig.bones.thighL : this.rig.bones.thighR).getWorldPosition(out);
    out.y -= this.hop;
    return out;
  }

  /** the foot that goes first: one already in the air, or else the one left behind (a side step's lead foot, with the feet no wider than a stance `half` each way) */
  private firstFoot(sided: boolean, lat: number, fwd: number, half: number): number {
    const up = this.feet.findIndex((f) => f.stepping);
    if (up >= 0) return up;
    const [l, r] = this.feet.map((f) => {
      const o = this.worldToBody(_t4.subVectors(f.plant, this.athlete.rpos), _t4);
      return o.x * lat + o.z * fwd;
    });
    const behind = l < r ? 0 : 1;
    return sided && Math.abs(l - r) < 2 * half ? 1 - behind : behind;
  }

  /** the steps go on from this foot's: it is in the air, or about to be */
  private stepOff(i: number, sided: boolean, leadS: number, duty: number): void {
    const f = this.feet[i];
    const u = f.stepping ? f.u : 0;
    if (sided) this.shufflePhase = ((i === 0 ? -1 : 1) === leadS ? 0 : 0.5) + u / 2;
    else this.gaitPhase = (duty + (1 - duty) * u + (i === 1 ? 0 : 0.5)) % 1;
  }

  /** a blocker at the net: its steps for this frame (blockSteps.ts), its feet handed over as it begins */
  private stepToBlock(dt: number, tr: number): void {
    const a = this.athlete;
    const S = this.steps;
    const st = a.state;
    const plan = a.blockPlan;
    // a jump to block: the action says so, or (yours, the hands not up yet) it loads at the net under a ball that is theirs
    const theirs = st === 'load' && !a.action && a.hopH === null && Math.abs(a.pos.z) < BLOCK.netMax && a.lookAt.z * a.side < 0;
    const jump = theirs || ((st === 'load' || st === 'air') && a.action?.kind === 'block');
    // (your own eyes ride on the body: seen from inside it moves as it did)
    const on = !this.hideHead && (jump || (!!plan && (st === 'ground' || st === 'land')));
    if (!S.feetOn) S.take(this.feet, tr);
    S.update(dt, tr, plan?.x ?? a.rpos.x, plan?.t ?? Infinity, on, this.yaw + this.body.hipsY);
  }

  /** the trunk as the steps have it, put on the body's own channels (so whatever comes next goes on from there); how much of it */
  private blockTrunk(dt: number): number {
    const S = this.steps;
    const a = this.athlete;
    const w = S.trunkW;
    const bd = this.body;
    const was = this.hipsWay;
    this.hipsWay = this.yaw + bd.hipsY;
    if (w <= 0) return 0;
    const [hips, chest, along, over, sink] = S.at;
    const net = a.side === 1 ? 0 : Math.PI;
    const hipsY = wrapAngle(net + S.turn * hips - this.yaw);
    const chestY = S.turn * (chest - hips);
    // the lean, in the hips' own frame: ahead, and to their right
    const right = -S.turn;
    const fwd = along * Math.sin(hips) + over * Math.cos(hips);
    const lat = right * (along * Math.cos(hips) - over * Math.sin(hips));
    const [a0, b0] = [CHARACTER.blockRun.lean, 1 - CHARACTER.blockRun.lean];
    bd.drop = lerp(bd.drop, sink * this.H, w);
    // (they turn with the body and in it at once: both the same way, no faster than hips turn)
    const most = CHARACTER.blockRun.hips * dt;
    this.hipsWay = was + clamp(wrapAngle(this.yaw + lerp(bd.hipsY, hipsY, w) - was), -most, most);
    bd.hipsY = wrapAngle(this.hipsWay - this.yaw);
    bd.chestY = lerp(bd.chestY, chestY, w);
    bd.hipsX = lerp(bd.hipsX, -fwd * a0, w);
    bd.spineX = lerp(bd.spineX, -fwd * b0, w);
    bd.chestX = lerp(bd.chestX, 0, w);
    bd.hipsZ = lerp(bd.hipsZ, -lat * a0, w);
    bd.chestZ = lerp(bd.chestZ, -lat * b0, w);
    return w;
  }

  /** a serving leg off the floor: the ankle, the foot's pitch and the knee from the hip's and the knee's bend, `w` of the way there */
  private serveLeg(i: number, f: FootState, w: number): void {
    const d = this.rig.dims;
    const s = i === 0 ? -1 : 1;
    const [hip, out, knee, heel] = this.mo.leg(s);
    const y = this.yaw + this.body.hipsY;
    const [sy, cy, so, co] = [Math.sin(y), Math.cos(y), Math.sin(out) * s, Math.cos(out)];
    // (a length along the leg, by how far it is swung ahead from hanging, in the world)
    const add = (v: V, len: number, ang: number) => {
      const [fwd, lat, dn] = [Math.sin(ang), Math.cos(ang) * so, Math.cos(ang) * co];
      v.x += len * (lat * cy - fwd * sy);
      v.y -= len * dn;
      v.z += len * (-lat * sy - fwd * cy);
    };
    (s < 0 ? this.rig.bones.thighL : this.rig.bones.thighR).getWorldPosition(_t3);
    f.knee.set(0, 0, 0);
    add(f.knee, 1, hip);
    f.kneeW = w;
    add(_t3, d.thigh, hip);
    add(_t3, d.shin, hip - knee);
    f.cur.lerp(_t3, w);
    f.pitch = lerp(f.pitch, heel, w);
  }

  /**
   * A knee in a dive: it bends ahead of its own leg, whichever way the pelvis is turned. (A direction
   * turned from ahead to the floor with the body has only its sideways part left half way there: the
   * knees swung out to the sides on the way down, and again on the way up.)
   */
  private kneeAhead(s: number, ankle: V, thigh: THREE.Bone, out: V): V {
    this.bodyToWorld(1, 0, 0, _f1);
    thigh.getWorldPosition(_f2);
    _f2.subVectors(ankle, _f2).normalize();
    return out.crossVectors(_f1, _f2).addScaledVector(_f1, s * 0.12);
  }

  /** a foot in a dive never points its toes through the floor: the ankle gives */
  private toesUp(foot: THREE.Bone): void {
    const d = this.rig.dims;
    foot.getWorldPosition(_f1);
    foot.getWorldQuaternion(_cq3);
    _f2.set(0, 0, -1).applyQuaternion(_cq3);
    const low = -clamp01((_f1.y - 0.012 * this.H) / (d.footLen - d.heel));
    if (_f2.y >= low) return;
    const flat = Math.hypot(_f2.x, _f2.z) || 1;
    const k = Math.sqrt(1 - low * low) / flat;
    _f3.set(_f2.x * k, low, _f2.z * k);
    setWorldQuat(foot, _cq1.setFromUnitVectors(_f2, _f3).multiply(_cq3));
  }

  /** the legs in a dive: one pushes off the floor, both lift behind, then each foot comes back under the body */
  private diveLegs(dt: number): void {
    const a = this.athlete;
    const B = this.rig.bones;
    const d = this.rig.dims;
    const H = this.H;
    const D = this.dive;
    const t = a.stateT;
    const toe = d.footLen - d.heel;
    B.hips.getWorldQuaternion(_pq);
    const up = _h1.set(0, 1, 0).applyQuaternion(_pq);
    const ahead = _h2.set(0, 0, -1).applyQuaternion(_pq);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const f = this.feet[i];
      const role = i === this.divePush ? 0 : 1;
      const hip = (i === 0 ? B.thighL : B.thighR).getWorldPosition(_f1);
      if (role === 0 && t <= this.diveKeys.off) {
        // pushing: the foot stays where it stands, rolling up onto its toes, until the leg is straight
        const far = Math.hypot(f.plant.x - hip.x, d.ankleY - hip.y, f.plant.z - hip.z) / (d.thigh + d.shin);
        const roll = 1.15 * smooth01((far - 0.6) / 0.4);
        this.bodyToWorld(0, toe * Math.sin(roll), toe * (1 - Math.cos(roll)), _t3);
        f.cur.lerp(_t4.copy(f.plant).setY(d.ankleY).add(_t3), damp(40, dt));
        f.pitch = lerp(f.pitch, roll, damp(40, dt));
        this.loose[i] = 0;
        continue;
      }
      // free: the leg as it hangs from the pelvis
      const [hf, kf] = D.legs[role];
      _t4
        .copy(hip)
        .addScaledVector(up, -Math.cos(hf) * d.thigh - Math.cos(hf - kf) * d.shin)
        .addScaledVector(ahead, Math.sin(hf) * d.thigh + Math.sin(hf - kf) * d.shin);
      _t4.add(this.bodyToWorld(s * 0.02 * H, 0, 0, _t3));
      const under = smooth01(D.under[role]);
      if (under > 0) {
        // under the body again, over the floor on the way
        this.bodyToWorld(s * DIVE.stance * H, 0, DIVE.feet[role] * H, _t3);
        _t4.lerp(_t3.set(a.rpos.x + _t3.x, d.ankleY, a.rpos.z + _t3.z), under);
        _t4.y += Math.sin(Math.PI * Math.sqrt(D.under[role])) * DIVE.lift * H;
      }
      _t4.y = Math.max(_t4.y, lerp(0.045 * H, d.ankleY, under));
      f.cur.add(this.rootMove);
      f.cur.lerp(_t4, damp(lerp(25, 200, smooth01(role === 0 ? (t - this.diveKeys.off) / 0.14 : t / 0.3)), dt));
      f.pitch = lerp(f.pitch, 0, damp(20, dt));
      f.plant.set(f.cur.x, d.ankleY, f.cur.z);
      f.stepping = false;
      this.loose[i] = approach(this.loose[i], under > 0.15 ? 0 : 1, dt / 0.08);
    }
  }

  private netSitApplied = 0;
  /** how far each of a block's hands was up last frame (0..1) */
  private readonly blockUp: [number, number] = [0, 0];
  /** when a block's body came down to `CHARACTER.blockRun.hands.low` (Infinity: it has not) */
  private fallT = Infinity;
  /** each foot was on the floor last frame (a blocker's steps, for the footstep's sound) */
  private readonly wasDown: [boolean, boolean] = [true, true];

  /** move the hips (and all they carry) `dist` metres straight back from the net */
  private shiftHips(dist: number): void {
    if (dist === 0) return;
    const hips = this.rig.bones.hips;
    // world +z * side, in the root's own frame
    const y = this.yaw;
    const sd = this.athlete.side * dist;
    hips.position.x += -Math.sin(y) * sd;
    hips.position.z += Math.cos(y) * sd;
    poseFrom(this.root);
  }

  // ------------------------------------------------------------ arms
  /** hitting-arm cock, drawn further back with the wind-up charge */
  private cockAt(charge: number, out: V, pole: V): void {
    this.key('cock', out, pole);
    if (charge <= 0) return;
    this.key('cockDeep', _ck1, _ck2);
    out.lerp(_ck1, charge);
    pole.lerp(_ck2, charge);
  }

  private key(name: ArmKey, out: V, pole: V): void {
    const k = (this.hideHead && FP_KEYS[name]) || ARM_KEYS[name];
    out.set(k.w[0], k.w[1], k.w[2]).multiplyScalar(this.H);
    pole.set(k.pole[0], k.pole[1], k.pole[2]);
  }

  private updateArms(dt: number, tr: number, swingS: number, swingF: number, recover: number, swing: Athlete['action']): void {
    const a = this.athlete;
    const H = this.H;
    const B = this.rig.bones;
    const st = a.state;
    const act = a.action;
    const tSinceTake = tr - a.takeoffT;
    const tSinceLand = tr - this.landT;
    // the set's window, once for both arms (before either shoulder shrugs)
    if (this.sm.on) this.setWindow(this.setWin);
    this.joustAims(act, dt);

    // a forearm pass on the feet: the platform, once for both arms (passMotion.ts)
    const pm = this.pm;
    if (pm.on) this.solvePlatform(dt);
    else {
      this.girdle = 0;
      this.platRoom.set(0, 0, 0);
    }
    // a forearm pass clasps the hands: the fist is posed first, so the other hand can close round it
    // (`passing`: a dive's, or one in the air: those have the arms to themselves)
    const passing = !pm.on && !!act && act.kind === 'pass' && act.form !== 'hands';
    // how far the arms are into the pass
    const passIn = passing ? smooth01((tr - act.t0) / 0.07) : 0;
    let claspTo = passIn;
    if (passing && act.resolved && act.contactT > 0)
      claspTo *= 1 - smooth01((tr - act.contactT - CHARACTER.pass.hold) / CHARACTER.pass.release);
    // (off one arm or the open hands the two are apart; and a hand on its way to the floor lets go)
    const over = pm.on ? pm.high.wing + pm.high.hands : 0;
    if (pm.on)
      claspTo = pm.form * (1 - pm.parted) * (1 - smooth01(over * 2)) * (1 - smooth01(2 * pm.fallW * Math.max(pm.fall.near, pm.fall.far)));
    this.floorW = approach(this.floorW, this.handsDown(tr), dt / DIVE.handsTime);
    claspTo *= 1 - smooth01(this.floorW * 2);
    // on one arm: that hand under the ball, the other down on the floor for the fall
    const lunge = st === 'dive' ? a.lunge : null;
    if (lunge) claspTo = 0;
    this.claspW = this.snapArms ? claspTo : approach(this.claspW, claspTo, dt / CHARACTER.pass.clasp.time);
    const clasping = this.claspW > 0;
    // how far a block's hands are up. (Up again straight from a landing, they come down only part of the way)
    const BR = CHARACTER.blockRun;
    // (the swing brings them up: the drawn hands get to the simulation's just off the floor. Put up in the air, they go straight there)
    const swung = this.steps.mine && !!act && (st === 'load' || act.t0 <= a.takeoffT);
    const [from, take] = swung ? [BR.hands.from, BR.hands.take] : [0, 0.1];
    // (an AI's come down before it lands: the simulation lets go of them on the floor, with nothing left to block. Yours are yours to let go)
    if (st === 'load' || (st === 'air' && (a.vel.y >= 0 || a.rpos.y > BR.hands.low))) this.fallT = Infinity;
    else if (this.fallT === Infinity) this.fallT = tr;
    const letGo = Math.min(act?.held ? Infinity : (act?.releaseT ?? Infinity), a.isUser ? Infinity : this.fallT);
    for (let j = 0; j < 2; j++) {
      // (and one hand is a little ahead of the other, going up and coming down)
      const lag = swung ? this.steps.lag(j) : 0;
      const drops = (letGo === this.fallT ? BR.hands.down : 0.2) + (this.steps.mine ? 2 * this.steps.lag(1 - j) : 0);
      const blockTo =
        act?.kind !== 'block' ? 0 : tr < letGo ? smooth01((tr - act.t0 - from - lag) / take) : 1 - smooth01((tr - letGo) / drops);
      const blockUp = this.steps.mine && act?.held ? Math.max(blockTo, approach(this.blockUp[j], blockTo, dt / BR.hands.again)) : blockTo;
      this.blockUp[j] = blockUp;
      // -1 left, +1 right. The keys are authored per arm (x * s mirrors them), so a lefty only swaps roles:
      // the left arm hits, the right arm tosses, points at the ball and pulls down
      const s = clasping ? (j === 0 ? a.hand : -a.hand) : j === 0 ? -1 : 1;
      const i = s < 0 ? 0 : 1;
      const hitting = s === a.hand;
      // the hand that has the ball in a swing: the other one tips a ball on its side (`Action.other`)
      const plays = swing?.other ? !hitting : hitting;
      const arm = this.arms[i];
      const w = _w.set(0, 0, 0);
      const pole = _p.set(0, 0, 0);
      let rate = 14;
      let ikWorld: V | null = null; // explicit world-space wrist target (IK to ball)
      let palmFwd = 0.0;
      let flex = 0;
      const shape = setShape(_shape, SH.relaxed);
      // an exact hand placement (fingers and palm directions in the world), blended in by `handBlend`
      let handBlend = 0;
      // the wrist at least this far (m) from the shoulder (a set's long finish: setArm)
      let setReach = 0;
      // how far this hand is in the passing clasp (0..1)
      const clasp = this.claspW;

      // a jump to set (the body's own hop, or yours with the ball coming to your hands): not a block's, not a spike's
      const setJump =
        (a.hopH !== null || a.airIntent === 'set') && !(act && (act.kind === 'block' || act.kind === 'windup' || act.kind === 'swing'));

      // ---- base: ground locomotion / ready
      if (st === 'dive') {
        // the arms stretch out ahead for the ball (the dig itself is the pass below, the hands on the floor after it)
        const dp = this.dive.reach;
        this.key('ready', w, pole);
        this.key('pass', _a, _b);
        _a.y = lerp(_a.y, -0.07 * H, dp);
        _a.z = lerp(_a.z, 0.36 * H, dp);
        w.lerp(_a, dp);
        pole.lerp(_b, dp);
      } else if (st === 'hurdle') {
        // over the boards: the arm opposite the lead leg reaches forward with it, the other goes back
        hurdleArm(this.hurdleU(), s !== a.hurdleLead, _ha);
        w.set(_ha.w[0], _ha.w[1], _ha.w[2]).multiplyScalar(H);
        pole.set(_ha.pole[0], _ha.pole[1], _ha.pole[2]);
        rate = 20;
      } else if (st === 'ground' || st === 'land') {
        this.key('ready', w, pole);
        if (this.lowW > 0) {
          this.key('receive', _a, _b);
          // (an easy ball: the hands loosely together already)
          this.key('passSoft', _c1, _c2);
          w.lerp(_a.lerp(_c1, pm.slow), this.lowW);
          pole.lerp(_b.lerp(_c2, pm.slow), this.lowW);
        }
        // (going down out of a dig the arms are no runner's any more)
        const g = this.gaitW * (1 - 0.7 * this.lowW) * (1 - pm.fallW);
        if (g > 0.01) {
          // the arms swing opposite to the legs: walking nearly straight, more as it goes faster;
          // running bent, the hand higher in front (`CHARACTER.gait`)
          const G = CHARACTER.gait;
          const rw = this.runW;
          const sw = Math.sin(this.gaitPhase * Math.PI * 2 + (s > 0 ? Math.PI : 0));
          const v = this.velS.length();
          const y = lerp(G.walkArm.y, G.runArm.y + G.runArm.up * Math.max(0, sw), rw);
          const z = lerp(G.walkArm.swing * v * sw, G.runArm.swing * sw + G.runArm.z, rw);
          _a.set(0.005 * H, y * H, z * H);
          w.lerp(_a, g);
          pole.lerp(_b.set(0.25, -0.1, -1), g);
        }
        if (this.waitUp > 0.001) {
          // (apart, each in front of its own shoulder and under the eyes, the palms already to the ball: never past each other)
          const W = CHARACTER.fingers.wait;
          const L = this.waitLast;
          _a.set(
            lerp(W.at[0], W.last.at[0], L) * H,
            lerp(W.at[1], W.last.at[1], L) * H + this.waitOver,
            lerp(W.at[2], W.last.at[2], L) * H,
          );
          w.lerp(_a, this.waitUp);
          pole.lerp(_b.set(W.pole[0], W.pole[1], W.pole[2]), this.waitUp);
          this.windowPalm(s, _handPalm, _handFore);
          handBlend = this.waitUp;
        }
        if (this.readySet > 0) {
          // (yours no higher than the chest: `CHARACTER.set.ready`)
          this.key(a.isUser ? 'setLoad' : 'setReady', _a, _b);
          w.lerp(_a, this.readySet);
          pole.lerp(_b, this.readySet);
        }
        if (st === 'land' || tSinceLand < 0.35) {
          const k = Math.exp(-Math.max(0, tSinceLand) * 6);
          this.key('land', _a, _b);
          w.lerp(_a, k);
          pole.lerp(_b, k);
        }
      } else if (st === 'load' && setJump) {
        // the plant of a set jump: no arm swing, the hands come up in front of the chest
        this.key('setLoad', w, pole);
        rate = CHARACTER.setJumpArms.rate;
      } else if (st === 'load') {
        // the plant: both arms go back, then start down past the hips and up in front
        this.jumpSwing(a.loadT, w, pole);
        rate = 55;
      } else if (setJump) {
        // a set jump: the hands go up with the body, from the chest to above the forehead
        this.key('setLoad', w, pole);
        this.key('setPrep', _a, _b);
        const up = smooth01(tSinceTake / CHARACTER.setJumpArms.rise);
        w.lerp(_a, up);
        pole.lerp(_b, up);
        rate = CHARACTER.setJumpArms.rate;
        this.armsUp = 1;
        const dumps = act ? act.kind === 'set' && act.oneHand === 'dump' && !act.resolved : !!this.coming?.dump;
        if (dumps && s === this.oneSide('dump')) {
          // (the hand that dumps it goes on up to the ball, as it comes; the other stays up: it is a set until it leaves)
          const W = CHARACTER.oneHand.window;
          const k = (act ? 1 : smoothstep(CHARACTER.set.ready.reach, 0, this.coming!.t - tr)) * up;
          w.lerp(_a.set(W[0] * H, W[1] * H - BALL.radius - this.rig.dims.palm, W[2] * H), k);
        }
      } else {
        // air: the two-arm swing carries on up, then each arm goes to what the jump is for
        const up = this.jumpSwing(a.loadT + tSinceTake, w, pole);
        rate = 30;
        const intent = a.airIntent;
        const blending = Math.max(smooth01((up - 0.55) / 0.4), smooth01((tSinceTake - 0.24) / 0.16));
        this.armsUp = blending;
        // a block let go of in the air: the arms come down (drawn back to spike, the hand went through the head)
        const last = act ?? a.lastAction;
        const blocked = last?.kind === 'block' && !last.held && last.releaseT > a.takeoffT;
        if (intent === 'attack') {
          if ((swing && swingF >= 0) || blocked) this.key('descend', _a, _b);
          else if (hitting) this.key('cock', _a, _b);
          else {
            // non-hitting arm points at the ball
            this.aimArmAtBall(s, _a, _b);
          }
        } else if (intent === 'block') {
          this.key('block', _a, _b);
        } else {
          this.key('airNeutral', _a, _b);
        }
        w.lerp(_a, blending);
        pole.lerp(_b, blending);
        // coming down without a swing: arms drift down for the landing
        if (a.vel.y < -2.5 && !(act && act.kind !== 'swing')) {
          const k = smooth01((-a.vel.y - 2.5) / 2.5) * (swingF >= 0 || swingS >= 0 ? 0 : 1);
          this.key('land', _a, _b);
          w.lerp(_a, k * 0.7);
          pole.lerp(_b, k * 0.7);
        }
      }

      // a blocker's hands on the way to its block, and swung up into it (blockSteps.ts)
      const stepW = this.steps.w * (act && act.kind !== 'block' ? 0 : 1);
      if (stepW > 0 && (st === 'ground' || st === 'land' || st === 'load' || st === 'air')) {
        const S = this.steps.arms[j];
        // (from the shoulders' own frame to the body's)
        const y = this.body.hipsY + this.body.chestY;
        const [c, sn] = [Math.cos(y), Math.sin(y)];
        const turned = (lat: number, up: number, fwd: number, o: V) => o.set((lat * s * c - fwd * sn) * s, up, lat * s * sn + fwd * c);
        w.lerp(turned(S[0] * H, S[1] * H, S[2] * H, _a), stepW);
        pole.lerp(turned(S[3], S[4], S[5], _b), stepW);
        rate = Math.max(rate, 60);
      }

      // ---- actions
      // after a hit the arm comes through, then lets go for the landing (it never re-cocks in the air)
      const afterFollow = !!swing && swingF >= 1 && st === 'air';
      if (swing && (swingS >= 0 || (swingF >= 0 && swingF < 1) || afterFollow)) {
        rate = afterFollow ? 14 : 80;
        const ch = swing.tip ? 0 : swing.charge;
        if (swing.joust && (plays || swing.joust === 'two')) {
          // (up behind the ball, not swung: `joustHand` puts it there)
          rate = 25;
          this.key('over', _a, _b);
          w.lerp(_a, 1 - recover);
          pole.lerp(_b, 1 - recover);
        } else if (plays) {
          // the palm meets the ball behind it and a little over the top, on the line the ball leaves along
          const shoulder = this.shoulderWorld(s, _f1);
          const contactW = this.palmOnBall(
            swing.contactPoint,
            swing.aim,
            shoulder,
            _d,
            swing.tip ? -CHARACTER.softHand.under : undefined,
            swing.shot,
          );
          const contactLocal = this.worldToBody(_f2.subVectors(contactW, shoulder), _f2);
          contactLocal.x *= s;
          if (swingS >= 0) {
            this.cockAt(swing.charge, _a, _b);
            this.key('over', _e1, _e2);
            if (swing.tip) {
              // (up early, it waits there; the wrist is still, laid back a little)
              const e = smooth01((tr - swing.t0) / Math.min(swing.contactT - swing.t0, CHARACTER.softHand.up));
              flex = -CHARACTER.softHand.laid * e;
              bezier(_a, _e1, contactLocal, e, w);
              pole.copy(_b).lerp(_e2, e);
            } else {
              // the whip: the elbow drives up and forward while the hand still hangs back behind the
              // head, then the forearm and wrist snap through to the ball (cubic path, late ease)
              this.key('lag', _h1, _h2);
              const e = swingS * swingS * (0.3 + 0.7 * swingS);
              bezier3(_a, _h1, _e1, contactLocal, e, w);
              pole
                .copy(_b)
                .lerp(_h2, smooth01(swingS * 2))
                .lerp(_e2, smooth01((swingS - 0.45) / 0.55));
              flex = lerp(-0.45, 0.2, smooth01((swingS - 0.55) / 0.45));
            }
            if (swingS > 0.55) {
              // final 45%: lock onto the exact contact point in world space
              ikWorld = _g.copy(contactW);
              ikBlend = smooth01((swingS - 0.55) / 0.45);
              handBlend = ikBlend;
            }
            palmFwd = 1;
            // flat and firm through the swing, wrapping the ball as the palm meets it
            mixShape(setShape(shape, SH.firm), SH.onBall, handBlend);
          } else {
            // follow-through: fastest off the ball and slowing all the way down, across the body;
            // a full-power swing finishes deeper, by the opposite hip
            this.key('followMid', _e1, _e2);
            if (swing.tip) {
              // a tip's hand stays up there, a roll's goes on over the top of the ball
              this.key('airNeutral', _a, _b);
              const S = CHARACTER.softHand;
              const stays = 1 - smooth01((tr - swing.contactT - S.stays) / S.falls);
              _a.lerp(_e1.copy(contactLocal).addScaledVector(_c1.set(0, S.after[0], S.after[1]), H), stays);
              const over = swing.shot === 'roll' ? S.roll : S.tip;
              flex = over * easeOutCubic((tr - swing.contactT) / S.wrist) * stays;
            } else {
              this.key('follow', _a, _b);
              this.key('followDeep', _h1, _h2);
              _a.lerp(_h1, ch);
              _b.lerp(_h2, ch);
            }
            const e = 1 - Math.pow(1 - swingF, 2.2);
            bezier(contactLocal, _e1, _a, e, w);
            pole.set(1, 0.1, -0.6).lerp(_b, e);
            palmFwd = 1 - e;
            // the hand stays on the ball's line for an instant, then the wrist snaps over the top and relaxes
            handBlend = 1 - smooth01(swingF / 0.16);
            if (handBlend > 0) {
              ikWorld = _g.copy(contactW);
              ikBlend = handBlend;
            }
            if (!swing.tip)
              flex = (0.2 + 0.85 * easeOutCubic(swingF * 3.5)) * (1 - 0.55 * smooth01((swingF - 0.35) / 0.65)) * (0.6 + 0.4 * ch);
            mixShape(setShape(shape, SH.onBall), SH.relaxed, smooth01(swingF * 1.5));
            // then the arm lets go and hangs ready for the landing
            if (recover > 0) {
              this.key('descend', _h1, _h2);
              w.lerp(_h1, recover);
              pole.lerp(_h2, recover);
              flex *= 1 - recover;
            }
          }
        } else {
          // the off arm pulls down first: it leads the turn of the chest
          const e = swingS >= 0 ? smooth01(swingS * 1.4) : 1;
          this.key('offFollow', _a, _b);
          w.lerp(_a, e * 0.9);
          pole.lerp(_b, e);
          if (recover > 0) {
            this.key('descend', _h1, _h2);
            w.lerp(_h1, recover);
            pole.lerp(_h2, recover);
          }
        }
      }
      if (act && act.kind === 'block') {
        const p = blockUp;
        this.key('block', _a, _b);
        if (st === 'air') _a.z += 0.06 * H * smooth01((tr - act.t0) / 0.18); // press over the net
        _a.x += 0.012 * H;
        // reaching to a side, the arms go on straight from the leaning body
        _a.x += _a.y * Math.sin(sideLean(a)) * s;
        w.lerp(_a, p);
        // letting go, the hands come down outside the shoulders (straight down past one, a folded elbow went into the net)
        if (tr >= letGo) w.x += CHARACTER.blockPose.letGoOut * H * Math.sin(Math.PI * p);
        pole.lerp(_b, p);
        rate = this.steps.mine ? 60 : 30;
        palmFwd = p;
        // the hands are where the simulation has them (src/game/blockHands.ts, docs/adr/0013): up with
        // the jump, pressed over the net at the top of it, turned to the ball's line, the outside one
        // turned in at a pin. The wrist goes to its wrist, the fingers along it, the palm its way
        const hand = act.hands?.[s < 0 ? 0 : 1];
        if (hand) {
          // a hand as wide as the simulation's (`BLOCK.handWidth`), its thumb on the plate's inner edge:
          // the wrist about under its middle, inside the part the aim assist adds at the little finger's side.
          // An AI's hand left open against your attack is narrower (`BLOCK.ai.userWidth`): its fingers too
          const open = Math.min(hand.hw, BLOCK.handWidth / 2);
          const across = hand.hw - open - CHARACTER.blockPose.wristOut;
          ikWorld = _g.set(
            hand.c.x - hand.u.x * hand.hl - hand.w.x * across + a.rpos.x - a.pos.x,
            hand.c.y - hand.u.y * hand.hl - hand.w.y * across + a.rpos.y - a.pos.y,
            hand.c.z - hand.u.z * hand.hl - hand.w.z * across + a.rpos.z - a.pos.z,
          );
          ikBlend = handBlend = p;
          _handFore.set(hand.u.x, hand.u.y, hand.u.z);
          _handPalm.set(hand.n.x, hand.n.y, hand.n.z);
          mixShape(shape, mixShape(setShape(_blockShape, SH.firm), SH.block, open / (BLOCK.handWidth / 2)), p);
          mixShape(shape, SH.relaxed, p * CHARACTER.blockForm.curl * (act.flap ?? 0));
          // hidden hands: the elbow folds where the simulation's does (clear of the net and the body), the hand loose
          const hide = a.shapeTravel.hide.at;
          const fore = act.arms?.[s < 0 ? 0 : 2];
          if (hide > 0 && fore) {
            const upper = act.arms![s < 0 ? 1 : 3];
            _b.set(upper.c.x - upper.u.x * upper.hl, upper.c.y - upper.u.y * upper.hl, upper.c.z - upper.u.z * upper.hl);
            _a.set(fore.c.x - fore.u.x * fore.hl, fore.c.y - fore.u.y * fore.hl, fore.c.z - fore.u.z * fore.hl).sub(_b);
            this.worldToBody(_a, _a).normalize();
            _a.x *= s;
            // (folded at the shoulders, they go with the drawn ones: down with a landing's crouch)
            ikWorld.addScaledVector(_b.sub(a.pos).add(a.rpos).sub(this.shoulderWorld(s, _f3)), -p * hide);
            pole.lerp(_a, p * smooth01(hide / BLOCK.shape.hide.back));
            mixShape(shape, SH.relaxed, p * hide);
            // (and the arms are down there when the block is over, not on their way from over the head)
            _b.subVectors(ikWorld, this.shoulderWorld(s, _f3));
            this.worldToBody(_b, _b);
            _b.x *= s;
            w.lerp(_b, p * hide);
          }
        } else mixShape(shape, SH.firm, p);
      }
      if (lunge) {
        ikWorld = this.flatHand(lunge, s, tr, dt, _g);
        ikBlend = handBlend = s === lunge.side ? smooth01(this.flatOut) : 0;
        rate = 35;
        if (ikBlend > 0) mixShape(shape, SH.serve, ikBlend);
        else ikWorld = null;
      } else if (passing) {
        const p = passIn;
        this.key('pass', _a, _b);
        // the fist's wrist half the clasp's width out from the platform's middle (the other hand goes round it)
        if (hitting) _a.x += CHARACTER.pass.clasp.gap * 0.5 * H;
        // diving: the arms stretch out ahead, just off the floor
        if (st === 'dive') {
          const dp = this.dive.reach;
          _a.y = lerp(_a.y, -0.07 * H, dp);
          _a.z = lerp(_a.z, 0.36 * H, dp);
        }
        w.lerp(_a, p);
        pole.lerp(_b, p);
        rate = 35;
        if (!(act.resolved && act.contactT > 0)) {
          // the platform goes to where the ball will come down and waits there, still
          ikWorld = this.reachForBall(s, w, 0.7, 0.5, _g, 'platform', null);
          if (ikWorld) ikBlend = reachBlend;
        } else {
          // the touch: the platform stays where it met the ball. A hard-driven ball is taken on a firm
          // platform that gives a little; a slow one is lifted through. It never goes after the ball.
          const P = CHARACTER.pass;
          const ts = tr - act.contactT;
          const firm = smoothstep(P.firmFrom, P.firmTo, this.ballIn);
          const move = (1 - firm) * P.lift * easeOutCubic(ts / P.liftTime) - firm * P.give * Math.sin(Math.PI * clamp01(ts / P.giveTime));
          _n2.copy(this.ballOut).add(_up).normalize().multiplyScalar(move).add(act.contactPoint);
          ikWorld = this.reachForBall(s, w, 0.7, 0.5, _g, 'platform', _n2);
          if (ikWorld) ikBlend = 1 - smooth01((ts - P.hold) / P.release);
        }
        mixShape(shape, hitting ? SH.passFist : SH.passWrap, p);
      }
      if (pm.on) {
        // the forearm pass: the wrists side by side across the platform's end
        const held = pm.form * (1 - pm.letGo);
        const pl = this.plat;
        // (after it: up in front of the chest a moment, then hanging; not before the legs are up again, they would hang in them)
        const [tall, deep] = CHARACTER.pass.arms.hang;
        const hang = pm.ease * smoothstep(deep, tall, B.hips.position.y / H);
        this.key('passUp', _a, _b);
        w.lerp(_a, Math.max(pm.up, pm.ease - hang));
        pole.lerp(_b, Math.max(pm.up, pm.ease - hang));
        this.key('relaxed', _a, _b);
        w.lerp(_a, hang);
        pole.lerp(_b, hang);
        ikWorld = _g
          .copy(pl.from)
          .add(pl.arm)
          .addScaledVector(pl.across, s * CHARACTER.pass.clasp.gap * 0.5 * H);
        ikBlend = held;
        rate = 25;
        mixShape(shape, hitting ? SH.passFist : SH.passWrap, clasp);
        if (over > 0) {
          // a hard ball over the platform: the open hands behind it, or one bent arm under it and the other out of the way
          const share = pm.high.hands / over;
          const wing = held * over * (1 - share);
          const free = pm.high.side === s ? 0 : wing;
          ikWorld.lerp(this.overArm(s, share, _c1, _b), over);
          this.key('passFree', _a, _c1);
          if (free > 0) _b.copy(_c1);
          w.lerp(_a, free);
          pole.lerp(_b, wing);
          ikBlend -= free;
          this.key('passHands', _a, _b);
          pole.lerp(_b, held * over * share);
          handBlend = held * over - free;
          mixShape(shape, SH.relaxed, free);
          mixShape(shape, SH.passFist, wing - free);
          mixShape(shape, SH.release, held * over * share);
        }
      }
      if (this.sm.on) {
        // a hand set (issue #132): the window, the ball into the hands, the push, the arms down again
        const held = this.taking && ikWorld ? ikBlend : 0;
        if (held > 0) _was.copy(ikWorld!);
        // (where the arms are on their way to as they come down goes over from one way of hanging to another, off the floor or on it, as arms do)
        if (this.sm.released) w.copy(this.hangs[i].lerp(w, damp(CHARACTER.set.hangs, dt)));
        else this.hangs[i].copy(w);
        this.setArm(i, s, w, pole, shape);
        ikWorld = _g.copy(_setOut.at);
        ikBlend = _setOut.ik;
        // (a platform on its way out that turns out to be for the hands goes up into the window, it does not start again)
        if (held > 0) {
          ikWorld.lerp(_was, held);
          ikBlend = Math.max(ikBlend, held);
        }
        handBlend = _setOut.hand;
        palmFwd = 0;
        rate = 40;
        setReach = _setOut.reach;
      }
      // (during the plant the arms still swing back; the wind-up shows from takeoff)
      if (act && act.kind === 'windup' && st !== 'load') {
        // (off the floor the arm goes up with the jump first, then draws back: the bow comes out of the swing)
        const p = smooth01((tr - act.t0) / 0.12) * (st === 'air' ? this.armsUp : 1);
        if (hitting) {
          this.cockAt(windupCharge(act.t0, tr), _a, _b);
          w.lerp(_a, p);
          pole.lerp(_b, p);
          rate = 30;
          flex = -0.3 * p;
          mixShape(shape, SH.firm, p);
        } else if (st !== 'air') {
          // serving: the tossing arm stays up; otherwise it reaches forward for balance
          this.key(a.lastAction?.kind === 'toss' ? 'toss' : 'airNeutral', _a, _b);
          w.lerp(_a, p);
          pole.lerp(_b, p);
          rate = 25;
        }
      }
      // (a jump serve: once the feet plant, the arms leave the toss and swing through the jump like any other)
      const tossing = act && act.kind === 'toss' && st !== 'load' && st !== 'air';
      if (tossing && !hitting) {
        const p = smooth01((tr - act.t0) / 0.18);
        this.key('toss', _a, _b);
        w.lerp(_a, p);
        pole.lerp(_b, p);
        rate = 30;
      }
      if (tossing && hitting) {
        const p = smooth01((tr - act.t0 - 0.12) / 0.25);
        this.key('cock', _a, _b);
        w.lerp(_a, p);
        pole.lerp(_b, p);
        rate = 25;
      }

      // a serve has both arms: the joints' own angles, off the chest (serveMotion.ts)
      const sv = this.mo;
      const serving = smooth01(sv.w);
      if (serving > 0) {
        const V = CHARACTER.serve;
        const d = this.rig.dims;
        const swung = plays ? sv.swinging : null;
        B.chest.getWorldQuaternion(_q);
        const wristed = sv.arm(s, _su, _sf, _se, _sp);
        for (const v of [_su, _sf, _se, _sp]) v.applyQuaternion(_q);
        this.worldToBody(_t3.copy(_su).multiplyScalar(d.upperArm).addScaledVector(_sf, d.foreArm), _a);
        _a.x *= s;
        this.worldToBody(_se, _b);
        _b.x *= s;
        w.lerp(_a, serving);
        pole.lerp(_b, serving);
        flex = lerp(flex, wristed, serving);
        rate = lerp(rate, 80, serving);
        ikWorld = null;
        handBlend = 0;
        const held = sv.hands[i];
        mixShape(shape, SH.serve, sv.wide * serving * (plays ? 1 : V.offHand));
        const on = plays ? sv.onBall : 0;
        const firm = plays ? sv.firm : 0;
        if (swung && (on > 0 || firm > 0)) {
          // the palm on the ball where it is hit: the whole swing is turned onto it (and let go again after), so
          // the arm keeps its own path; a hand drawn straight to the ball folds the elbow on its way
          // (measured with the shoulder up already, as it is drawn: from where it hangs, the arm falls short and stays bent)
          this.shrug(s, _a.y);
          const shoulder = this.shoulderWorld(s, _f1);
          _cq1.copy(_q).invert();
          // (missed, it goes on the way it was going: the play has the point it swung at in the hand now, not at the ball)
          if (tr <= swung.contactT + V.meet && !swung.miss) {
            // (from where the shoulder will be by then, the way the trunk is going: aimed from where it is now, the
            // arm rushes ahead to the ball, waits for the body there, and has no speed left at the hit)
            const was = this.serveWas;
            // (a soft hit's hand does wait there)
            const go = was.t < tr && !swung.tip ? Math.max(0, swung.contactT - tr) / (tr - was.t) : 0;
            const from = _f3.subVectors(shoulder, was.shoulder).multiplyScalar(go).add(shoulder);
            turnOn(was.chest, _q, go, _cq1).invert();
            const wrist = this.palmOnBall(swung.contactPoint, swung.aim, from, _d, sv.overTop, swung.shot).sub(from);
            sv.arm(s, _h1, _h2, _e1, _e2, true);
            _h1.multiplyScalar(d.upperArm).addScaledVector(_h2, d.foreArm);
            wrist.applyQuaternion(_cq1);
            // (a ball out of reach is reached for with a straight arm, no sooner)
            this.serveLen = Math.min(wrist.length(), (d.upperArm + d.foreArm) * 0.995) / _h1.length();
            this.serveAim.setFromUnitVectors(_h1.normalize(), wrist.normalize());
            this.serveFore.copy(_handFore).applyQuaternion(_cq1);
            this.servePalm.copy(_handPalm).applyQuaternion(_cq1);
            _cq1.copy(_q).invert();
          }
          _handFore.copy(this.serveFore).applyQuaternion(_q);
          _handPalm.copy(this.servePalm).applyQuaternion(_q);
          // (a float's palm goes on facing the way the ball went: the wrist is firm, and the hand stops there)
          if (tr <= swung.contactT + V.meet) {
            this.serveFace[0].copy(_handFore);
            this.serveFace[1].copy(_handPalm);
          } else if (firm > 0) turnHand(_handFore, _handPalm, this.serveFace[0], this.serveFace[1], firm);
          _cq2.identity().slerp(this.serveAim, on).premultiply(_q).multiply(_cq1);
          _g.copy(_su).multiplyScalar(d.upperArm).addScaledVector(_sf, d.foreArm).applyQuaternion(_cq2);
          ikWorld = _g.multiplyScalar(lerp(1, this.serveLen, on)).add(shoulder);
          this.worldToBody(_se.applyQuaternion(_cq2), pole);
          pole.x *= s;
          _sp.applyQuaternion(_cq2);
          ikBlend = on;
          handBlend = Math.max(on, firm);
          mixShape(shape, SH.serveBall, on);
        } else if (held.on * serving > 0 && sv.at) {
          // ...or under the ball it holds
          ikBlend = handBlend = held.on * serving;
          this.bodyToWorld(held.out[0], held.out[1], held.out[2], _handPalm).normalize();
          this.bodyToWorld(held.along[0], held.along[1], held.along[2], _handFore);
          _handFore.addScaledVector(_handPalm, -_handFore.dot(_handPalm)).normalize();
          ikWorld = _g
            .set(sv.at.x, sv.at.y, sv.at.z)
            .addScaledVector(_handPalm, BALL.radius + d.palmThick)
            .addScaledVector(_handFore, -d.palm);
          _handPalm.negate();
          mixShape(shape, SH.onBall, ikBlend);
        }
        if (plays) {
          const was = this.serveWas;
          this.shoulderWorld(s, was.shoulder);
          was.chest.copy(_q);
          was.t = tr;
        }
      }

      // a joust: the hands on the ball, for as long as it is held, and after it with the push
      const joust = act && (act.joust || (act.kind === 'block' && act.won !== undefined)) ? this.joustHand(act, s, tr, _g2) : 0;
      if (joust > 0) {
        ikBlend = ikWorld ? lerp(ikBlend, 1, joust) : joust;
        ikWorld = ikWorld ? _g2.lerp(ikWorld, 1 - joust) : _g2;
        handBlend = act!.kind === 'block' ? handBlend : joust;
        pole.lerp(_a.fromArray(CHARACTER.joust.elbow), joust);
        flex *= 1 - joust;
        rate = lerp(rate, 80, joust);
        mixShape(shape, SH.block, joust);
      }

      // a tip hit down by the block: the hands over the ball and down with it
      const slam = this.slamHand(act, s, tr, dt, _g2);
      if (slam > 0) {
        ikBlend = ikWorld ? lerp(ikBlend, 1, slam) : slam;
        ikWorld = ikWorld ? _g2.lerp(ikWorld, 1 - slam) : _g2;
        rate = lerp(rate, 80, slam);
        mixShape(shape, SH.block, slam);
      }

      // a dive: the hand on the floor beside the body, where it landed
      const its = pm.fall.side === s;
      const down = Math.max(
        pm.fallW * (its || !pm.fall.side ? pm.fall.near : pm.fall.far),
        pm.handDown * (its ? 1 : CHARACTER.dig.floorHand.soon.far),
      );
      const onFloor = Math.max(smooth01(lunge ? this.flatW[lunge.side === s ? 1 : 0] : this.floorW), down);
      mixShape(shape, SH.firm, onFloor);

      if (this.openUp > 0 && !this.sm.on && handBlend === 0 && !act && (setJump || this.readySet > 0)) {
        // on the way up to set: the palms already turned to the ball, a ball apart
        this.windowPalm(s, _handPalm, _handFore);
        handBlend = this.openUp;
        mixShape(shape, SH.window, this.openUp);
      }

      // ---- smooth in body space
      const kk = damp(rate, dt);
      arm.w.lerp(w, kk);
      arm.pole.lerp(pole, kk);
      arm.flex = lerp(arm.flex, flex, kk);
      mixShape(arm.shape, shape, damp(CHARACTER.hand.rate, dt));
      if (rate >= 80 || this.snapArms) {
        // a swing is quicker than a hand can ease: the fingers are on the ball when the palm is
        arm.w.copy(w);
        arm.pole.copy(pole);
        arm.flex = flex;
        setShape(arm.shape, shape);
      }
      arm.palm.set(0, 0, palmFwd);

      // ---- shoulder shrug when the hand goes high
      const L = s < 0 ? 'L' : 'R';
      const clav = B[`clav${L}` as BoneName];
      // (in a set the hands are put in the world: the shoulders follow where they were last frame)
      // (and in a block: they are the simulation's)
      const inWorld = Math.max(this.sm.w, act && act.kind === 'block' ? handBlend : 0);
      const up = lerp(arm.w.y, this.armUp[i] * H, inWorld);
      if (pm.on) this.roundShoulder(clav, s, clamp01((up / H - 0.05) / 0.25));
      else this.shrug(s, up);

      // ---- solve
      const shoulder = this.shoulderWorld(s, _f1);
      this.bodyToWorld(arm.w.x * s, arm.w.y, arm.w.z, _t3);
      const target = _t4.copy(shoulder).add(_t3);
      if (ikWorld) target.lerp(ikWorld, ikBlend);
      if (clasp > 0 && hitting) {
        // the other hand goes round this fist, a little further on: keep the fist where that arm reaches
        // too (a platform stretched for a ball would leave it short, its fingers in the fist)
        const C = CHARACTER.pass.clasp;
        const off = this.across(-s * C.gap * H, _c1).addScaledVector(this.claspFore, C.ahead * H);
        const other = this.shoulderWorld(-s, _c2);
        const reach = (this.rig.dims.upperArm + this.rig.dims.foreArm) * C.reach;
        _c3.copy(target).add(off).sub(other);
        const l = _c3.length();
        if (l > reach)
          target.lerp(
            _c3
              .multiplyScalar(reach / l)
              .add(other)
              .sub(off),
            clasp,
          );
      } else if (clasp > 0) {
        // the other hand closes round the fist: its palm on the fist's folded fingers, a little ahead,
        // so its own fingers wrap the front of the fist (the fist was posed first, this frame)
        const C = CHARACTER.pass.clasp;
        this.across(s * C.gap * H, _c1)
          .add(this.claspWrist)
          .addScaledVector(this.claspFore, C.ahead * H);
        target.lerp(_c1, clasp);
      }
      if (setReach > 0) {
        _f3.subVectors(target, shoulder);
        const l = _f3.length();
        if (l < setReach && l > 1e-4) target.copy(shoulder).addScaledVector(_f3, setReach / l);
      }
      if (down > 0) this.swingHand(shoulder, target, this.fallHand(s, _c1), s, onFloor);
      else if (onFloor > 0) target.lerp(this.floorHand(s, _c1), onFloor);
      // (nor the hands on the ball in a set: they are at it from the touch on, however late it was played)
      // (but for an arm that was out for balance, the ball to be set with the other one: it comes in as an arm does)
      // (a run-up's arm is not swinging at the ball yet: without the limit it caught up in one frame what it was behind as the run-up's pose was all the way in)
      const runs = this.hit.w > 0 && !this.hit.swinging && a.state === 'ground';
      const whips =
        (plays && rate >= 80 && !runs && !this.hit.lets && !act?.joust) ||
        (joust >= 1 && !act?.resolved && this.joustOpen === 0) ||
        slam >= 1 ||
        this.snapArms ||
        this.hideHead ||
        (this.sm.on && !!act?.resolved && !this.setFree[i]);
      this.clearNet(target, CHARACTER.netClear.wrist);
      if (whips) this.worldToBody(this.handAt[i].subVectors(target, a.rpos), this.handAt[i]);
      else this.handGoes(s, this.handAt[i], shoulder, target, 1 - onFloor, dt);
      this.armUp[i] = (target.y - shoulder.y) / H;
      this.clearNet(target, CHARACTER.netClear.wrist);
      // first person: keep the hand and forearm clear of the lens (a wrist sweeping past the
      // camera would fill the screen with a dark blur)
      if (this.hideHead) {
        _f3.subVectors(target, this.eyePos);
        const dl = _f3.length();
        const minD = 0.42;
        if (dl < minD) target.copy(this.eyePos).addScaledVector(dl > 1e-4 ? _f3.divideScalar(dl) : _f3.set(0, 0.3, 0), minD);
      }
      // a block's hands are play (docs/adr/0013): when the simulation's are further than the drawn arm
      // reaches, the shoulder goes to meet them, as a blocker's lifts and pushes forward to press
      if (((act && act.kind === 'block') || joust > 0 || lunge || (serving > 0 && plays && sv.onBall > 0)) && handBlend > 0)
        this.reachShoulder(clav, s, target, handBlend);
      this.shoulderGoes(clav, this.clavAt[i], whips ? Infinity : CHARACTER.limbs.shoulder, dt);
      this.bodyToWorld(arm.pole.x * s, arm.pole.y, arm.pole.z, _pole);
      if (pm.on) {
        // a platform's elbows bend away from its face, whichever way the arms go: that never lies along an arm, so they cannot flip
        const held = pm.form * (1 - pm.letGo) * (1 - over);
        _pole.normalize().lerp(
          this.across(s * CHARACTER.pass.elbowsOut, _c1)
            .sub(this.plat.face)
            .normalize(),
          held,
        );
      }
      // (the elbows bend up and back, close to the ribs)
      const [far, near] = CHARACTER.dig.floorHand.elbow;
      const bent = Math.max(onFloor, pm.fallW * smoothstep(far, near, (target.y - a.rpos.y) / H));
      if (bent > 0) _pole.lerp(this.bodyToWorld(s * 0.55, 0.75, -0.6, _c1), bent);
      // (its own legs and trunk are in no arm's way: a platform's two went past them together)
      const room = this.armRoom[i];
      // (up in front of the face there is nothing in their way; on the way down there are the knees)
      const low = this.taking
        ? this.sm.after.relax * (this.sm.released ? 1 : 0)
        : pm.on
          ? 1
          : act || this.sm.on || st !== 'ground'
            ? 0
            : Math.max(this.lowW, this.readyW);
      if (low > 0.01 || room.lengthSq() > 1e-6) {
        this.waysPast(s);
        const alone = (1 - clasp) * low;
        armRoom(shoulder, target, _pole, this.rig.dims, this.rods, this.ways, _c1).multiplyScalar(alone);
        target.add(this.makeRoom(room, _c1, dt));
        this.clearNet(target, CHARACTER.netClear.wrist);
      }
      // (out of a low dig the arms hang over the floor, not into it)
      if (pm.on) target.y = Math.max(target.y, a.rpos.y + CHARACTER.pass.floor * H * (1 - onFloor));
      const upper = B[`upperArm${L}` as BoneName];
      const lower = B[`lowerArm${L}` as BoneName];
      const hand = B[`hand${L}` as BoneName];
      this.swingElbow(i, target, whips && !this.hit.through && !this.firstBall ? Infinity : CHARACTER.limbs.elbow * (1 + onFloor), dt);
      const sets = this.sm.on && !this.firstBall ? handBlend : 0;
      // (and a hard ball taken over the head with the open hands)
      const faces = pm.on && over > 0 ? handBlend : sets;
      if (faces > 0) {
        // (the elbow goes round to where the forearm and the wrist can have the hand face the ball as it does)
        const { upperArm, foreArm } = this.rig.dims;
        _c1.copy(_handPalm).addScaledVector(_handFore, -_handPalm.dot(_handFore)).normalize();
        const off = swivel(s, shoulder, target, upperArm, foreArm, _pole, _c2.copy(_handFore).normalize(), _c1, this.swung[i]);
        this.swung[i] = approach(this.swung[i], off * faces, CHARACTER.limbs.elbow * dt);
        _pole.applyAxisAngle(_c1.subVectors(target, shoulder).normalize(), this.swung[i]);
      } else this.swung[i] = 0;
      armIK(upper, lower, hand.position, target, _pole);
      if (this.firstBall && !this.sm.released)
        hand.getWorldPosition(this.late[i]).sub(this.setPalm0[i]).addScaledVector(this.setFore0[i], this.rig.dims.palm);
      this.worldToBody(lower.getWorldPosition(_c1).sub(this.shoulderWorld(s, _c2)), this.elbowTo[i]);
      // hand: fingers continue the forearm, palm faces forward when hitting/blocking
      lower.matrixWorld.decompose(_f2, _q, _f3);
      const fore = _f3.set(0, -1, 0).applyQuaternion(_q);
      this.bodyToWorld(-s, 0, 0, _f2); // palm normal at rest faces the body midline
      this.bodyToWorld(0, 0, 1, _a);
      _f2.lerp(_a, arm.palm.z).normalize();
      if (serving > 0) _f2.lerp(_sp, serving).normalize();
      if (Math.abs(arm.flex) > 1e-3) {
        // wrist flexion: the fingers turn towards the palm side (and the palm with them)
        const c = Math.cos(arm.flex);
        const sn = Math.sin(arm.flex);
        _a.copy(fore).multiplyScalar(c).addScaledVector(_f2, sn);
        _f2.multiplyScalar(c).addScaledVector(fore, -sn);
        fore.copy(_a);
      }
      if (clasp > 0) {
        // clasped: both hands point the platform's way, not each along its own forearm (the arms come
        // in from the shoulders in a V, and two hands each going on along theirs would cross). The
        // fist turns the forearm's direction into the body's fore-and-aft plane and tips it down a
        // little: the thumbs on top point at the floor ahead. The other hand takes the same.
        if (hitting) {
          this.across(1, _n1);
          _a.copy(fore).addScaledVector(_n1, -fore.dot(_n1)).normalize();
          const top = pm.on ? this.plat.face : _up;
          _b.copy(top).addScaledVector(_a, -top.dot(_a)).normalize();
          const dn = CHARACTER.pass.clasp.thumbsDown;
          this.claspFore.copy(_a).multiplyScalar(Math.cos(dn)).addScaledVector(_b, -Math.sin(dn));
        }
        // (on one arm that hand turns out of the clasp as it lets go)
        const flat = lunge?.side === s;
        if (flat) {
          _lungeFore.copy(_handFore);
          _lungePalm.copy(_handPalm);
        }
        _handFore.copy(this.claspFore);
        // the palms face each other across the clasp
        this.across(-s, _handPalm);
        _handPalm.addScaledVector(_handFore, -_handPalm.dot(_handFore)).normalize();
        if (flat) {
          _handFore.lerp(_lungeFore, 1 - clasp).normalize();
          _handPalm.lerp(_lungePalm, 1 - clasp).normalize();
        }
        handBlend = Math.max(handBlend, clasp);
      }
      if (onFloor > 0) {
        // flat on the floor, the fingers ahead and a little out
        // (behind a body that sat back, they point out)
        const out = down > 0 && pm.fall.fwd < 0 && !pm.fall.side ? 0.9 : 0.15;
        _handFore.lerp(this.bodyToWorld(s * out, 0, 1 - out, _c1), handBlend > 0 ? onFloor : 1).normalize();
        _handPalm.lerp(_c1.set(0, -1, 0), handBlend > 0 ? onFloor : 1).normalize();
        handBlend = Math.max(handBlend, onFloor);
      }
      const arm0 = _armLine.copy(fore);
      if (handBlend > 0) {
        // on the ball: the hand takes the exact facing the contact asks for
        if (this.sm.on || this.waitUp > 0.001 || this.openUp > 0) {
          // (up to a ball over the head and down again it turns right round, as one: blended straight across it would flip over halfway)
          _handPalm.addScaledVector(_handFore, -_handPalm.dot(_handFore)).normalize();
          _f2.addScaledVector(fore, -_f2.dot(fore)).normalize();
          if (sets > 0) this.setHand(i, s, upper, lower, _setOut.turn);
          turnHand(fore, _f2, _b.copy(_handFore), _c1.copy(_handPalm), handBlend);
          fore.copy(_handFore);
          _f2.copy(_handPalm);
        } else {
          fore.lerp(_handFore, handBlend).normalize();
          _f2.lerp(_handPalm, handBlend).normalize();
        }
      }
      // (a block that folds: its elbow comes down later than its hand, and a wrist only bends so far back)
      if (act?.kind === 'block' && a.shapeTravel.hide.at > 0) {
        const past = fore.angleTo(arm0) - CHARACTER.blockPose.bend;
        if (past > 0) {
          _cq1.setFromAxisAngle(_c1.crossVectors(fore, arm0).normalize(), past);
          fore.applyQuaternion(_cq1);
          _f2.applyQuaternion(_cq1);
        }
      }
      this.turnsHand(i, s, fore, _f2, dt);
      if (faces > 0) this.stopForearm(s, upper, lower, fore, _f2);
      // at the net the fingers bend back with the wrist: fingertips stay off it too. The hand turns
      // (it keeps its length): its reach towards the net is cut to what is allowed, the rest of its
      // direction takes up the slack
      hand.getWorldPosition(_n1);
      _n2.copy(_n1).addScaledVector(fore, this.rig.dims.hand);
      if (this.clearNet(_n2, CHARACTER.netClear.fingers)) {
        const fz = clamp((_n2.z - _n1.z) / this.rig.dims.hand, -1, 1);
        const flat = Math.hypot(fore.x, fore.y);
        const k = Math.sqrt(1 - fz * fz);
        if (flat > 1e-4) fore.set((fore.x / flat) * k, (fore.y / flat) * k, fz);
        else fore.set(0, k, fz);
      }
      // (and down at the floor they bend up off it)
      const least = (CHARACTER.dig.fingers * H - _n1.y) / this.rig.dims.hand;
      if (pm.on && fore.y < least && least < 1) {
        const flat = Math.hypot(fore.x, fore.z);
        const k = Math.sqrt(1 - least * least) / (flat || 1);
        fore.set(fore.x * k, least, fore.z * k);
      }
      // the hand's thin axis (local x) is the palm normal: +x = -palm for the right hand
      orientBone(hand, fore, _f2.multiplyScalar(-s), 1);
      this.turnForearm(L, hand);
      if (clasp > 0 && hitting) hand.getWorldPosition(this.claspWrist);
      // fingers: loosely curled at rest, spread and laid round the ball on it, closed for a pass.
      // They curl together at the knuckle line, then each fans out and bends at its own middle and end joint.
      const sh = arm.shape;
      const fingers = B[`fingers${L}` as BoneName];
      fingers.rotation.set(0, 0, -s * sh.knuckle);
      const dg = this.digits[i];
      const ball = this.onFingers(i, hand);
      for (let k = 0; k < FINGERS.length; k++) {
        const fan = FINGERS[k].fan;
        const outer = Math.abs(fan) * sh.cup;
        // (at rest each finger hangs a little more curled than the one before it; spread or in a fist they are as they are put)
        const loose = CHARACTER.hand.cascade * (k - 1) * clamp01(1 - sh.spread / 0.2) * clamp01(1.4 - sh.mid);
        const out = sh.spread * fan;
        const at = outer + loose * 0.5;
        const curl = sh.mid - outer + loose;
        // (on a ball each one goes on, or gives, until its pad lies on it)
        const give = ball > 0 ? ball * this.fingerGive(k, s, sh.knuckle, out, at, curl) : 0;
        poseFinger(dg, k * 3, s, out, at, curl, give);
      }
      // the thumb opens away from the fingers (about the palm's normal) and bends in towards the palm
      const th = dg[FINGERS.length * 3];
      th.rotation.set(sh.thumbOut, s * sh.thumbCurl * 0.5, 0);
      dg[FINGERS.length * 3 + 1].rotation.set(0, s * sh.thumbCurl * 0.6, -s * sh.thumbCurl * 0.3);
      dg[FINGERS.length * 3 + 2].rotation.set(0, s * sh.thumbCurl * 0.5, -s * sh.thumbCurl * 0.25);
      fingers.updateMatrixWorld(true);
      th.updateMatrixWorld(true);
      if (clasp > 0) this.claspThumb(i, s, hitting, clasp);
      ikBlend = 1;
    }
  }

  /**
   * A set's hand, `turn` (0..1) of the way from how it sat on its forearm as the ball turned to how it is to face (`_handFore`, `_handPalm`): each
   * joint goes its own way there, within its range, on an arm that is on the move itself. Turned as one from the one facing to the other
   * the two hands of a back set went round opposite ways, one of them through a forearm turned 174 degrees. `turn` < 0: not pushed yet
   */
  private setHand(i: number, s: number, upper: THREE.Bone, lower: THREE.Bone, turn: number): void {
    const to = this.sits(s, upper, lower, _handFore, _handPalm);
    const from = this.sat[i];
    if (turn < 0) {
      Object.assign(from, to);
      return;
    }
    inRange(to);
    for (const k of ['turn', 'back', 'side'] as const) to[k] = lerp(from[k], to[k], turn);
    handOn(s, _h1, _h2, _e1, to, _handFore, _handPalm);
  }

  /** how a hand that runs `fore` and faces `palm` sits on the forearm as it is posed (which way the arm goes is left in `_h1`, `_h2` and `_e1`) */
  private sits(s: number, upper: THREE.Bone, lower: THREE.Bone, fore: V, palm: V): ArmTwist {
    _h1.set(0, -1, 0).transformDirection(upper.matrixWorld);
    _h2.set(0, -1, 0).transformDirection(lower.matrixWorld);
    _e1.set(0, 0, 1).transformDirection(upper.matrixWorld);
    return armTwist(s, _h1, _h2, _e1, fore, palm, _twist);
  }

  /** a forearm turns as far as it does and there it stops, whatever the hand is asked for (`CHARACTER.armRange.stop`) */
  private stopForearm(s: number, upper: THREE.Bone, lower: THREE.Bone, fore: V, palm: V): void {
    const t = this.sits(s, upper, lower, fore, palm);
    const [least, most] = CHARACTER.armRange.stop;
    if (t.turn >= least && t.turn <= most) return;
    t.turn = clamp(t.turn, least, most);
    handOn(s, _h1, _h2, _e1, t, fore, palm);
  }

  /** a palm turns with the whole forearm, not at the wrist, and not at the elbow either: the bones in it cross, all of the way by the wrist */
  private turnForearm(L: 'L' | 'R', hand: THREE.Bone): void {
    const q = hand.quaternion;
    const turn = wrapAngle(2 * Math.atan2(q.y, q.w));
    this.rig.bones[`cross${L}`].quaternion.setFromAxisAngle(_up, turn / 2);
    this.rig.bones[`radius${L}`].quaternion.setFromAxisAngle(_up, turn);
  }

  /** `x` metres to the right across the platform: level across the body, or along a forearm pass's own slant */
  private across(x: number, out: V): V {
    return this.pm.on ? out.copy(this.plat.across).multiplyScalar(x) : this.bodyToWorld(x, 0, 0, out);
  }

  /** a platform's shoulder: rounded forward with the arms out, the one away from the ball pulled down; `elev`: its shrug (0..1) */
  private roundShoulder(clav: THREE.Bone, s: number, elev: number): void {
    const S = CHARACTER.pass.shoulders;
    const pm = this.pm;
    const out = pm.form * (1 - pm.letGo);
    const far = clamp01((-s * pm.pose.lat) / CHARACTER.pass.outside.most + (Math.sign(pm.pose.tip) === s ? 0 : Math.abs(pm.pose.tip)));
    const slid = clamp(s * this.girdle, -S.back, S.ahead);
    clav.rotation.set(0, s * (S.round + slid) * out, s * (elev * 0.32 - S.far * far * out));
  }

  /** the legs and the trunk as they are this frame, for the arms to stay out of */
  private measureBody(): void {
    const B = this.rig.bones;
    const H = this.H;
    const R = CHARACTER.room;
    for (let i = 0; i < 2; i++) {
      const L = i === 0 ? 'L' : 'R';
      const s = i === 0 ? -1 : 1;
      const [thigh, shin, trunk] = [this.rods[i], this.rods[i + 2], this.rods[i + 4]];
      B[`thigh${L}`].getWorldPosition(thigh.a);
      B[`shin${L}`].getWorldPosition(thigh.b);
      shin.a.copy(thigh.b);
      B[`foot${L}`].getWorldPosition(shin.b);
      [thigh.ra, thigh.rb] = [R.thigh[0] * H, R.thigh[1] * H];
      [shin.ra, shin.rb] = [R.shin[0] * H, R.shin[1] * H];
      trunk.a.set(s * R.side * H, 0, 0).applyMatrix4(B.hips.matrixWorld);
      trunk.b.set(s * R.side * H, this.rig.dims.chestLen * 0.6, 0).applyMatrix4(B.chest.matrixWorld);
      trunk.ra = trunk.rb = R.trunk * H;
    }
  }

  /**
   * Which way an arm on its own (`s`: its side) goes past the legs, off the front of each (over a level thigh, ahead of an upright shin), and past the
   * trunk, ahead and out to its side. The two of a platform (0) stay in front of all of it
   */
  private waysPast(s: number): void {
    const R = CHARACTER.room;
    const right = this.bodyToWorld(1, 0, 0, _k1);
    const ahead = this.bodyToWorld(0, R.up, 1, _k2);
    for (let i = 0; i < 4; i++) {
      const along = _k3.subVectors(this.rods[i].b, this.rods[i].a).normalize();
      // (a shin along the floor has its front down there: over that one too)
      const front = s === 0 ? 0 : i < 2 ? 1 : clamp01(-2 * along.y);
      this.ways[i]
        .crossVectors(right, along)
        .multiplyScalar(front)
        .addScaledVector(ahead, 0.5)
        .addScaledVector(along, -0.5 * ahead.dot(along));
    }
    this.ways[4].set(s * R.out, 0, -1).transformDirection(this.rig.bones.chest.matrixWorld);
    this.ways[5].copy(this.ways[4]);
  }

  /** `now` (body's frame) on its way to `want` (world), at a hand's speed: out of the way, and back */
  private makeRoom(now: V, want: V, dt: number): V {
    const { speed } = CHARACTER.room;
    this.worldToBody(want, _k1).sub(now);
    const most = speed[_k2.copy(now).add(_k1).lengthSq() > now.lengthSq() ? 0 : 1] * dt;
    now.add(_k1.clampLength(0, most));
    return this.bodyToWorld(now.x, now.y, now.z, want);
  }

  /** the platform for this frame (`plat`), from the shoulders as they are drawn: the ball on both forearms, just above the wrists */
  private solvePlatform(dt: number): void {
    const pm = this.pm;
    const pl = this.plat;
    const B = this.rig.bones;
    const d = this.rig.dims;
    for (const s of [-1, 1]) {
      const clav = s < 0 ? B.clavL : B.clavR;
      this.roundShoulder(clav, s, 0);
      poseFrom(clav);
    }
    const l = this.shoulderWorld(-1, _c1);
    const r = this.shoulderWorld(1, _c2);
    const reach = platformReach(d, l.distanceTo(r) / 2);
    pl.from.copy(l).add(r).multiplyScalar(0.5);
    if (!pm.touched || pm.first) {
      // under the ball, square to its way in and out as nearly as arms from these shoulders can be
      const ball = this.bodyToWorld(pm.met.x, pm.met.y, pm.met.z, _c3).add(this.athlete.rpos);
      const want = this.bodyToWorld(pm.face.x, pm.face.y, pm.face.z, _c4);
      const under = armUnderBall(this.H);
      const grip = CHARACTER.platformContact * d.foreArm;
      pl.arm.copy(ball).addScaledVector(want, -under).sub(pl.from);
      for (let i = 0; i < 5; i++) {
        const dir = _n3.copy(pl.arm).normalize();
        pl.face.copy(want).addScaledVector(dir, -want.dot(dir)).normalize();
        pl.arm.copy(ball).addScaledVector(pl.face, -under).addScaledVector(dir, grip).sub(pl.from);
      }
      const len = pl.arm.length();
      pl.arm.setLength(clamp(reach, 0, len + CHARACTER.pass.up * d.foreArm));
      this.worldToBody(pl.arm, _c4);
      if (pm.first && pl.set) {
        // the touch, a step or so past where the platform waited: that is how far the ball pushes it back
        pl.pushed.copy(_c4).sub(pl.arm0).clampLength(0, CHARACTER.pass.hit.far);
      } else {
        pl.arm0.copy(_c4);
        this.worldToBody(pl.face, pl.face0);
        pl.pushed.set(0, 0, 0);
      }
      this.worldToBody(_c4.subVectors(pl.from, this.athlete.rpos), pl.from0);
      pl.set = !pm.touched;
    }
    const back = pm.touched ? 1 - smooth01(pm.ts / CHARACTER.pass.hit.back) : 0;
    _c4.copy(pl.arm0).addScaledVector(pl.pushed, back);
    this.bodyToWorld(_c4.x, _c4.y, _c4.z, pl.arm);
    this.bodyToWorld(pl.face0.x, pl.face0.y, pl.face0.z, pl.face);
    const long = pl.arm.length();
    const dir = _n3.copy(pl.arm).divideScalar(long);
    pl.across.crossVectors(dir, pl.face).normalize();
    if (pl.across.dot(this.bodyToWorld(1, 0, 0, _c3)) < 0) pl.across.negate();
    if (pm.turn !== 0 || pm.rise > 0) {
      // knocked back off the ball, or going up with the legs: no further than level
      const t = pm.turn + pm.rise * Math.min(0, Math.asin(clamp(dir.y, -1, 1)));
      const [c, sn] = [Math.cos(t), Math.sin(t)];
      _c3.copy(dir).multiplyScalar(c).addScaledVector(pl.face, -sn);
      pl.face.multiplyScalar(c).addScaledVector(dir, sn);
      dir.copy(_c3);
    }
    pl.arm.copy(dir).multiplyScalar(Math.min(long, reach) * (1 - pm.short));
    // over and in front of the legs, not through them: both arms together
    const half = (CHARACTER.pass.clasp.gap * this.H) / 2;
    this.waysPast(0);
    const wide = pl.arm.length();
    _k3.copy(pl.arm);
    for (let k = 0; k < 2; k++)
      for (const s of [-1, 1]) {
        const wrist = _k4
          .copy(pl.from)
          .add(_k3)
          .addScaledVector(pl.across, s * half);
        armRoom(this.shoulderWorld(s, _k5), wrist, _k6.copy(pl.face).negate(), d, this.rods, this.ways, _k7);
        _k3.add(_k7).clampLength(0, wide);
      }
    pl.arm.add(this.makeRoom(this.platRoom, _k3.sub(pl.arm), dt));
    // (and after the ball they are as long over a leg as they were beside it: out past the knee, not folded up behind it)
    if (pm.touched) pl.arm.setLength(lerp(pl.arm.length(), wide, smooth01(pm.ts / CHARACTER.room.long)));
    // (let through between the feet, the hands stop short of the floor)
    const floor = CHARACTER.pass.floor * this.H - pl.from.y;
    if (pl.arm.y < floor) pl.arm.y = floor;
    // the shoulder blades, for the next frame: until both arms are as long as each other
    const S = CHARACTER.pass.shoulders;
    const far = (s: number) => {
      const wrist = _c3
        .copy(pl.from)
        .add(pl.arm)
        .addScaledVector(pl.across, s * half);
      if (s !== this.athlete.hand) wrist.addScaledVector(dir, CHARACTER.pass.clasp.ahead * this.H);
      return wrist.distanceTo(this.shoulderWorld(s, _c4));
    };
    // (sliding a shoulder forward brings it nearer by as much as the chest faces the arms)
    const chest = _c4.set(0, 0, -1).transformDirection(B.chest.matrixWorld);
    const blade = (d.shoulderX - d.clavX) * Math.max(0.3, chest.dot(dir));
    this.girdle = clamp(this.girdle + ((far(1) - far(-1)) / 2 / blade) * damp(S.rate, dt), -S.back, S.back);
  }

  /**
   * Bring the shoulder towards a hand the arm cannot otherwise reach: the clavicle (the shoulder
   * girdle) turns from its pivot at the chest towards `target`, only as far as it takes for the arm
   * to reach it and never further than `CHARACTER.reachShoulder` (rad) on top of the shrug: a
   * shoulder blade lifts and slides forward about that far. `w` blends it in.
   */
  private reachShoulder(clav: THREE.Bone, s: number, target: V, w: number): void {
    const d = this.rig.dims;
    const reach = d.upperArm + d.foreArm;
    const sh = this.shoulderWorld(s, _c1);
    if (sh.distanceTo(target) <= reach) return;
    const pivot = clav.getWorldPosition(_c2);
    const from = _c3.subVectors(sh, pivot);
    const len = from.length();
    from.divideScalar(len);
    const to = _c4.subVectors(target, pivot).normalize();
    const most = Math.min(from.angleTo(to), CHARACTER.reachShoulder) * w;
    if (most <= 1e-5) return;
    _cq1.setFromUnitVectors(from, to);
    clav.getWorldQuaternion(_cq3);
    const full = from.angleTo(to);
    // the least turn that lets the arm reach (the distance falls as the shoulder turns towards it)
    let lo = 0;
    let hi = most;
    const at = (ang: number) => {
      _cq2.identity().slerp(_cq1, ang / full);
      return _c1.copy(from).applyQuaternion(_cq2).multiplyScalar(len).add(pivot).distanceTo(target);
    };
    if (at(hi) <= reach)
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        if (at(mid) > reach) lo = mid;
        else hi = mid;
      }
    _cq2.identity().slerp(_cq1, hi / full);
    setWorldQuat(clav, _cq2.multiply(_cq3));
  }

  /** the ball's centre in the frame of the hand that is on it (`onFingers`) */
  private readonly ballAt = v3();
  /**
   * 0..1 how much a set's ball is on the fingers of hand `i` (`hand`, as it is posed), its centre into `ballAt`: a palm within
   * `CHARACTER.hand.touch` of the ball has its fingers going for it
   */
  private onFingers(i: number, hand: THREE.Bone): number {
    const b = this.athlete.ballPos;
    const sm = this.sm;
    if (!sm.on || !b || (sm.act?.oneHand && this.setFree[i])) return 0;
    const at = hand.worldToLocal(this.ballAt.copy(b)).multiplyScalar(1 / this.H);
    const s = i === 0 ? -1 : 1;
    // (on the palm's side of the hand, over its fingers)
    const d = this.rig.dims;
    const gap = Math.hypot(at.x, at.y + d.palm / this.H, at.z) * this.H - BALL.radius - d.palmThick;
    const [all, none] = CHARACTER.hand.touch;
    return at.x * s < 0 ? 1 - smoothstep(all, none, gap) : 0;
  }

  /**
   * How much further (rad; < 0: less) finger `k` bends to lay its pad on the ball at `ballAt`: the whole finger, a share at each
   * joint (`CHARACTER.hand.give`), from where its hand's shape has it; or as near to the ball as it gets
   */
  private fingerGive(k: number, s: number, knuckle: number, out: number, at: number, curl: number): number {
    const G = CHARACTER.hand.give;
    const room = BALL.radius / this.H + FINGERS[k].r * CHARACTER.hand.pad;
    const far = (g: number) => fingerPad(k, s, knuckle, out, at, curl, g).distanceTo(this.ballAt) - room;
    // (from straight to bent, the first bend that gets it there; out of reach, the one that gets it nearest)
    let hi: number = G.least;
    let gap = far(hi);
    if (gap <= 0) return hi;
    let [near, best] = [gap, hi];
    while (gap > 0 && hi < G.most) {
      hi += G.step;
      gap = far(hi);
      if (gap < near) [near, best] = [gap, hi];
    }
    if (gap > 0) return best;
    let lo = hi - G.step;
    for (let n = 0; n < 6; n++) {
      const mid = (lo + hi) / 2;
      if (far(mid) > 0) lo = mid;
      else hi = mid;
    }
    return hi;
  }

  /**
   * A thumb in the passing clasp, laid on top of the fist beside the other one: its first bone goes
   * in towards the other hand and up over the fist (`CHARACTER.pass.clasp`), the tip runs along the
   * platform, so the two lie side by side and parallel. A hand shape's two thumb angles bend both
   * joints the same way: two thumbs set from them meet at the tips in a V, or lie in the fist.
   */
  private claspThumb(i: number, s: number, fist: boolean, w: number): void {
    const T = fist ? CHARACTER.pass.clasp.fistThumb : CHARACTER.pass.clasp.wrapThumb;
    const dg = this.digits[i];
    const th = dg[FINGERS.length * 3];
    const tip = dg[FINGERS.length * 3 + 1];
    dg[FINGERS.length * 3 + 2].quaternion.slerp(_cq1.identity(), w);
    const tp = thumbPath(s);
    const f = this.claspFore;
    // the clasp's frame: along the platform, across towards the other hand, and up over the top of it
    const across = this.across(-s, _c1);
    across.addScaledVector(f, -across.dot(f)).normalize();
    const top = this.pm.on ? this.plat.face : _up;
    const over = _c2.copy(top).addScaledVector(f, -top.dot(f)).normalize();
    const want = _c3.copy(f).addScaledVector(across, Math.tan(T.in)).addScaledVector(over, Math.tan(T.rise)).normalize();
    // each thumb bone at rest has the hand's (and then the thumb's) orientation: turn the bone's own
    // segment from where it points at rest onto where it should
    const seg = (a: number, b: number) => _c4.set(tp[b].p[0] - tp[a].p[0], tp[b].p[1] - tp[a].p[1], tp[b].p[2] - tp[a].p[2]).normalize();
    const place = (bone: THREE.Bone, parentQ: THREE.Quaternion, a: number, b: number, dir: THREE.Vector3) => {
      _cq2.copy(bone.quaternion);
      const rest = seg(a, b).applyQuaternion(parentQ);
      _cq1.setFromUnitVectors(rest, dir).multiply(parentQ);
      setWorldQuat(bone, _cq1);
      if (w < 1) {
        // (from the shape's pose to the placed one: slerpQuaternions would overwrite its target first)
        _cq1.copy(bone.quaternion);
        bone.quaternion.copy(_cq2).slerp(_cq1, w);
        poseFrom(bone);
      }
    };
    this.rig.bones[`hand${s < 0 ? 'L' : 'R'}` as BoneName].getWorldQuaternion(_cq3);
    place(th, _cq3, 0, THUMB_JOINT, want);
    th.getWorldQuaternion(_cq3);
    place(tip, _cq3, THUMB_JOINT, tp.length - 1, f);
  }

  /**
   * The two-arm swing of a jump, `t` seconds after the plant began: the arms whip back and up behind
   * the hips as the feet plant, then swing down past the hips and up in front as the legs drive.
   * A run-up swings them further back than a standing jump. Returns how far up they are (0..1).
   */
  private jumpSwing(t: number, w: V, pole: V): number {
    const a = this.athlete;
    const J = CHARACTER.jumpSwing;
    const reach = J.radius * this.H;
    // a block's hands stay in front of the chest: they go straight up from there
    const blockJump = !!a.action && a.action.kind === 'block';
    const run = blockJump ? 0 : clamp01(a.loadApproach / J.fullRun);
    const back = smooth01(t / J.backTime);
    const up = smooth01((t - J.upStart) / J.upTime);
    // angle of the arm in the plane it swings in: 0 hangs straight down, negative is behind the body
    const th = lerp(-(J.backStanding + (J.backRun - J.backStanding) * run), J.top, up);
    this.key('ready', w, pole);
    _a.set((0.03 + 0.03 * up) * this.H, -Math.cos(th) * reach, Math.sin(th) * reach);
    // from where the hands were, down past the hip and back (not straight through the shoulder)
    if (blockJump) w.lerp(_a, up);
    else bezier(_ck1.copy(w), _ck2.set(0.04 * this.H, -0.92 * reach, 0.02 * this.H), _a, back, w);
    // the elbow trails the swing: behind the arm on the way back, under it on the way up
    pole.lerp(_b.set(0.5, lerp(0.6, -0.4, up), lerp(-0.4, -0.9, up)), back);
    return up;
  }

  /**
   * Keep a point of the arm off the net. Below the tape it stays `margin` on the athlete's own
   * side; above the tape it may reach across, further the higher it is, so a hand coming down
   * from over the net is drawn back before it gets to the tape. Returns true if it moved the point.
   *
   * This draws what a player does anyway (pull the hand back) and is all there is: the simulation
   * has no arm, so nothing here moves the ball or the body (docs/adr/0008).
   */
  private clearNet(p: V, margin: number): boolean {
    const side = this.athlete.side;
    if (Math.abs(p.x) > COURT.netHalfLength + CHARACTER.netClear.pastPost || this.freeOfNet) return false;
    const over = Math.max(0, p.y - this.netTop - CHARACTER.netClear.above);
    const min = margin - over * (this.hit.swinging ? CHARACTER.netClear.reachHit : CHARACTER.netClear.reachPerHeight);
    if (p.z * side >= min) return false;
    p.z = side * min;
    return true;
  }

  /**
   * Where the wrist goes for a spiking palm to lie on the ball (and, in `_handFore` / `_handPalm`,
   * the hand's facing). The palm meets the ball behind it, on the line it leaves along, and a
   * little over the top. A ball too high for that is met lower on its back: the arm is only so long.
   * `soft`: a tip or a roll, from under and behind it instead, a tip on the pads of the fingers.
   */
  private palmOnBall(ball: V, aim: V, shoulder: V, out: V, over: number = CHARACTER.palmOverTop, soft?: Action['shot']): V {
    const d = this.rig.dims;
    const on = soft === 'tip' ? d.hand * CHARACTER.softHand.pads : d.palm;
    const reach = (d.upperArm + d.foreArm) * 0.995;
    const [tries, step] = soft ? [SOFT_TRIES, 0.1] : [PALM_TRIES, 0.3];
    for (let i = 0; i <= tries; i++) {
      // from the ball's centre out to the palm; the last try faces the ball straight from the shoulder
      if (i < tries || soft)
        _n1
          .copy(aim)
          .setY(soft ? 0 : aim.y)
          .normalize()
          .negate()
          .addScaledVector(_up, over - i * step)
          .normalize();
      else _n1.subVectors(shoulder, ball).normalize();
      const palmPoint = _n2.copy(ball).addScaledVector(_n1, BALL.radius + d.palmThick);
      // the fingers lie along the arm as far as the palm's facing allows (up behind it, in a soft hit reached for ahead)
      if (soft) _n3.copy(_up);
      else _n3.subVectors(palmPoint, shoulder).normalize();
      _n3.addScaledVector(_n1, -_n3.dot(_n1));
      if (_n3.lengthSq() < 1e-6) _n3.copy(_up).addScaledVector(_n1, -_n1.y);
      _n3.normalize();
      out.copy(palmPoint).addScaledVector(_n3, -on);
      if (out.distanceTo(shoulder) <= reach) break;
    }
    _handFore.copy(_n3);
    _handPalm.copy(_n1).negate();
    return out;
  }

  /** a joust's hands on their way between the front of the body and a ball that turned out to be theirs, `CHARACTER.joust.up` s at the least */
  private joustAims(act: Action | null, dt: number): void {
    const to = act?.joust && act.open ? 1 : 0;
    this.joustOpen = act === this.joustFor ? approach(this.joustOpen, to, dt / CHARACTER.joust.up) : to;
    this.joustFor = act;
  }

  /**
   * A hand of a joust, or of the blocker across from one: where its wrist goes (`out`), with `_handFore` and `_handPalm`, and
   * how much of the way there it is (0..1). It lies on the ball the simulation holds (docs/adr/0008: nothing goes back)
   */
  private joustHand(act: Action, s: number, tr: number, out: V): number {
    const J = CHARACTER.joust;
    const a = this.athlete;
    const form = act.joust ?? 'two';
    if (form !== 'two' && s !== (act.other ? -a.hand : a.hand)) return 0;
    const from = act.heldT !== undefined && act.heldT > 0 ? act.heldT : Infinity;
    const gone = act.resolved ? tr - act.contactT : -1;
    // (a blocker's hands are up already: they close on the ball once both have it)
    const w = (act.joust ? smooth01((tr - act.t0) / J.up) : smooth01((tr - from) / J.up)) * (1 - smoothstep(J.off[0], J.off[1], gone));
    if (w <= 0) return 0;
    const held = tr >= from && gone < 0;
    out.copy(held && a.ballPos ? a.ballPos : act.contactPoint);
    if (!act.joust && gone < 0 && a.ballPos) out.copy(a.ballPos);
    // how far through the push it is: the hold's length is not known, its longest is
    const lifted = act.won === undefined;
    const u = tr < from ? 0 : gone >= 0 ? 1 : smoothstep(J.turn[0], J.turn[1], (tr - from) / CONTACT.joust.hold[1]);
    const to = lifted ? J.carry : form === 'swipe' && act.won ? J.sweep : act.won ? J.over : J.back;
    const inner = -Math.sign(out.x);
    // the way back from the net; with no ball there, from the way they face
    this.bodyToWorld(0, 0, -1, _n3);
    const open = smooth01(this.joustOpen);
    const back = lerp(a.side, _n3.z, open);
    const aside = _n3.x * open;
    // (carried: the palm is under it from the start)
    const k = lifted && tr >= from ? 1 : u;
    this.bodyToWorld(form === 'two' ? s * J.out : 0, 0, 0, _n1);
    _n1.x += form === 'swipe' && act.won ? inner * J.sweep.in * k : 0;
    _n1.y = lerp(J.under.y, to.y, k);
    _n1.x += aside * lerp(J.under.z, to.z, k);
    _n1.z += back * lerp(J.under.z, to.z, k);
    _n1.normalize();
    // the fingers up, and ahead over the ball as the hand turns over it
    _n3.set(0, 1, -back * J.ahead * (act.won ? u : 0));
    _n3.addScaledVector(_n1, -_n3.dot(_n1)).normalize();
    if (gone >= 0) {
      const F = J.follow;
      const go = easeOutCubic(gone / F.time);
      if (form === 'swipe' && act.won) out.x -= inner * F.sweep * go;
      else if (act.won || lifted)
        out.add(
          _n2
            .set(0, -F.down, -back)
            .normalize()
            .multiplyScalar(F.won * go),
        );
      else out.z += back * F.lost * go;
    }
    const d = this.rig.dims;
    out.addScaledVector(_n1, BALL.radius + d.palmThick).addScaledVector(_n3, -d.palm);
    if (act.kind === 'block') {
      _handFore.lerp(_n3, w).normalize();
      _handPalm.lerp(_n1.negate(), w).normalize();
    } else {
      _handFore.copy(_n3);
      _handPalm.copy(_n1).negate();
    }
    return w;
  }

  /**
   * A hand of a blocker that hits a tip down (`BLOCK.slam`): where its wrist goes (`out`), how much of the way there it is (0..1), and
   * `_handFore` and `_handPalm` turned that much too. Up behind the ball, over the top of it while it is on the hands, and down with it
   */
  private slamHand(act: Action | null, s: number, tr: number, dt: number, out: V): number {
    const S = CHARACTER.slam;
    const a = this.athlete;
    const i = s < 0 ? 0 : 1;
    if (!act?.slam) return (this.slamW[i] = 0);
    const gone = act.resolved && !act.miss ? tr - act.contactT : -1;
    const from = act.heldT ?? act.contactT;
    // on its way from the moment there is a ball for this hand (it may only be tipped after the press), and there with it
    const its = act.contactT >= 0 && !act.miss && (act.slam === 'two' || s === (act.slam === 'left' ? -1 : 1));
    const on = this.slamW[i];
    if (!its) this.slamW[i] = approach(on, 0, dt / S.up);
    else if (from - tr < S.up) this.slamW[i] = lerp(on, 1, clamp01(dt / Math.max(dt, from - tr)));
    const w = smooth01(this.slamW[i]) * (1 - smoothstep(S.off[0], S.off[1], gone));
    if (w <= 0) return 0;
    out.copy(act.heldT !== undefined && gone < 0 && a.ballPos ? a.ballPos : act.contactPoint);
    const back = a.side;
    // (a ball over the fingertips is met on its back: the arm is only so long)
    const room = clamp01((a.rpos.y + a.standReach - out.y) / S.room);
    const over = smooth01((tr - from + S.turn) / S.turn) * lerp(S.least, 1, room);
    const go = gone >= 0 ? easeOutCubic(gone / S.follow.time) : 0;
    const round = THREE.MathUtils.degToRad(lerp(lerp(S.round[0], S.round[1], over), S.round[2], go));
    this.bodyToWorld(act.slam === 'two' ? s * S.out : 0, 0, 0, _n1);
    _n1.y += Math.sin(round);
    _n1.z += back * Math.cos(round);
    _n1.normalize();
    _n3.set(0, Math.cos(round), -back * Math.sin(round));
    _n3.addScaledVector(_n1, -_n3.dot(_n1)).normalize();
    if (go > 0) {
      out.y -= S.follow.down * go;
      out.z -= back * S.follow.over * go;
    }
    const d = this.rig.dims;
    out.addScaledVector(_n1, BALL.radius + d.palmThick).addScaledVector(_n3, -d.palm);
    // (it stops over the tape: under it would be the net)
    out.y = Math.max(out.y, this.netTop + S.tape);
    _handFore.lerp(_n3, w).normalize();
    _handPalm.lerp(_n1.negate(), w).normalize();
    return w;
  }

  /** the shoulder comes up with a hand `y` m over it */
  private shrug(s: number, y: number): void {
    const clav = s < 0 ? this.rig.bones.clavL : this.rig.bones.clavR;
    clav.rotation.set(0, 0, s * clamp01((y / this.H - 0.05) / 0.25) * 0.32);
    poseFrom(clav);
  }

  private shoulderWorld(s: number, out: V): V {
    const B = this.rig.bones;
    return (s < 0 ? B.upperArmL : B.upperArmR).getWorldPosition(out);
  }

  /** non-hitting arm points at the ball (bow-and-arrow) */
  private aimArmAtBall(s: number, w: V, pole: V): void {
    const a = this.athlete;
    const H = this.H;
    const sh = this.shoulderWorld(s, _f1);
    _f2.subVectors(a.lookAt, sh);
    if (_f2.lengthSq() < 1e-6) _f2.set(0, 1, 0);
    this.worldToBody(_f2, _f2).normalize();
    _f2.x *= s;
    // keep it in the upper-front hemisphere
    _f2.y = Math.max(_f2.y, 0.45);
    _f2.z = Math.max(_f2.z, 0.15);
    _f2.normalize();
    w.copy(_f2).multiplyScalar(0.31 * H);
    pole.set(0.9, -0.5, -0.2);
  }

  /**
   * Going under the net out wide, or already over on the other side (FIVB 10.1.2): the body is past
   * the net, so the net does not hold back its head, hands, knees and feet
   */
  private get freeOfNet(): boolean {
    const a = this.athlete;
    return pastTheNet(a.rpos.x, a.rpos.z, a.side, a.duck);
  }

  /** 0..1 how far through a hurdle over the boards the body is: take-off to touch-down */
  private hurdleU(): number {
    const a = this.athlete;
    return a.hurdleT > 0 ? clamp01(a.stateT / a.hurdleT) : 0;
  }

  /** 0..1: whether a diver's hands go to the floor: once the ball is played (or it is time to get up), until the legs have the weight */
  private handsDown(tr: number): number {
    const a = this.athlete;
    if (a.state !== 'dive') return 0;
    const u = diveClock(a.stateT, a.diveUpT);
    const t0 = tr - a.stateT;
    const p = a.action?.kind === 'pass' ? a.action : a.lastAction?.kind === 'pass' ? a.lastAction : null;
    const played = !!p && p.contactT >= t0 && tr > p.contactT + DIVE.handsAfter;
    const waiting = a.action?.kind === 'pass' && !played;
    return u > DIVE.handsFrom && (!waiting || u > DIVE.handsBy) ? this.dive.hands : 0;
  }

  /**
   * A dive on one arm (`Athlete.lunge`): the wrist of the hand that reaches, flat along the floor to where the ball comes down
   * and sliding on with the body once it is played, and that hand's facing. Also how far each hand is on the floor beside the
   * chest (`flatW`): the other one is there for the fall, this one comes back to push up
   */
  private flatHand(lunge: Lunge, s: number, tr: number, dt: number, out: V): V {
    const a = this.athlete;
    const K = CHARACTER.pancake;
    const d = this.rig.dims;
    const u = a.stateT;
    const its = s === lunge.side;
    const act = a.action?.kind === 'pass' ? a.action : a.lastAction;
    const played = !!act && act.contactT >= tr - u;
    const back = u > PLAYER.pancake.stays && (!played || tr > act.contactT + K.hold);
    const to = (its ? back : u > K.brace) ? this.dive.hands : 0;
    const w = its ? 1 : 0;
    this.flatW[w] = u < K.brace ? 0 : approach(this.flatW[w], to, dt / DIVE.handsTime);
    if (!its) return out;
    if (back) this.flatOut = approach(this.flatOut, 0, dt / DIVE.handsTime);
    // under the ball until it is played or down, and then along with the body
    this.flatOn ||= played || !!lunge.beside || (!!this.flight && this.flight.landT <= tr);
    if (this.flatOn) this.bodyToWorld(this.flatAt.x, 0, this.flatAt.z, out).add(a.rpos);
    else {
      const at = handSpot(a.rpos, a.ryaw, a.height, u, lunge.side, lunge.ball, _flat);
      out.set(at.x, 0, at.z);
      this.worldToBody(_c1.subVectors(out, a.rpos), this.flatAt);
    }
    const sh = this.shoulderWorld(s, _f1);
    _handFore.set(out.x - sh.x, 0, out.z - sh.z).normalize();
    _handPalm.set(0, -1, 0);
    // (it comes down to the floor as the arm goes out: along it, not onto it)
    out.y = d.palmThick + (1 - smooth01(u / PLAYER.pancake.down)) * K.from * this.H;
    return out.addScaledVector(_handFore, -K.middle * d.hand);
  }

  /** where a diver's hand is on the floor: beside the chest once the slide is over, so ahead of it until then */
  private floorHand(s: number, out: V): V {
    const a = this.athlete;
    const [lat, up, fwd] = DIVE.hand;
    const left = Math.min(DIVE.handAhead * this.H, (this.velS.x ** 2 + this.velS.z ** 2) / (2 * PLAYER.diveDecel));
    this.bodyToWorld(s * lat * this.H, 0, fwd * this.H + left, out);
    out.x += a.rpos.x;
    out.z += a.rpos.z;
    out.y = up * this.H;
    return out;
  }

  /** ...and in a fall out of a dig: beside the body it goes down with, behind one that sits, ahead of one on its knees */
  private fallHand(s: number, out: V): V {
    const a = this.athlete;
    const f = this.pm.down!;
    const K = CHARACTER.dig.floorHand;
    const H = this.H;
    if (f.way === 'side') {
      const [lat, fwd] = K.side[s === f.side ? 0 : 1];
      this.bodyToWorld(this.pm.over + f.side * lat * H, 0, fwd * H, out);
    } else {
      const [lat, fwd] = f.way === 'back' ? K.back : K.front;
      this.bodyToWorld(s * lat * H, 0, fwd * H, out);
    }
    out.x += a.rpos.x;
    out.z += a.rpos.z;
    out.y = DIVE.hand[1] * H;
    return out;
  }

  /** a hand on its way from `target` down to the floor at `to`, or back up (`u`): round the shoulder it hangs from and past the leg, never straight through them */
  private swingHand(shoulder: V, target: V, to: V, s: number, u: number): void {
    const K = CHARACTER.dig.floorHand.round;
    const [out, up, fwd] = this.pm.down!.way === 'back' ? K.back : K.ahead;
    const [from, by] = [_k2.subVectors(target, shoulder), this.bodyToWorld(s * out, up, fwd, _k3).normalize()];
    const end = to.sub(shoulder);
    const long = lerp(from.length(), end.length(), u);
    target
      .copy(from.normalize().multiplyScalar((1 - u) * (1 - u)))
      .addScaledVector(by, 2 * u * (1 - u))
      .addScaledVector(end.normalize(), u * u)
      .setLength(long)
      .add(shoulder);
    target.y = Math.max(target.y, DIVE.hand[1] * this.H);
  }

  /**
   * A hard ball over the platform (digMotion.ts): the wrist of the arm at `s` in the world, and the hand's facing.
   * `share`: how much of it is the open hands', the rest one bent arm's (`pole`: the way its elbow goes, as in the keys). The arms give
   * with the ball and go on after it
   */
  private overArm(s: number, share: number, out: V, pole: V): V {
    const pm = this.pm;
    const d = this.rig.dims;
    const K = CHARACTER.dig;
    const ts = pm.touched ? pm.ts : 0;
    // (the arms are the trunk's: they go back with it)
    const ball = this.worldToBody(_k1.subVectors(this.plat.from, this.athlete.rpos), _k1).sub(this.plat.from0).add(pm.met);
    ball.addScaledVector(_k2.copy(pm.vin).normalize(), K.give * this.H * knock(ts, K.at));
    if (share < 1) {
      const from = (k: number, v: V) => this.worldToBody(this.shoulderWorld(k, v).sub(this.athlete.rpos), v);
      const shoulder = from(s, _k5);
      const chest = from(-s, _k6).add(shoulder).multiplyScalar(0.5);
      wingArm(ball, pm.vin, shoulder, chest, d, smooth01(ts / K.wing.by), out, pole, _k3, _k4);
      pole.sub(shoulder.add(out).multiplyScalar(0.5)).normalize();
      pole.x *= s;
    }
    if (pm.touched) ball.addScaledVector(this.worldToBody(this.ballOut, _k2), K.after * this.H * smooth01(ts / K.by));
    handWrist(ball, pm.vin, d, s, _k5, _k6, _k7);
    out.lerp(_k5, share);
    for (const v of [_k3, _k4, _k6, _k7]) this.bodyToWorld(v.x, v.y, v.z, v);
    turnHand(_k3, _k4, _k6, _k7, share);
    return this.bodyToWorld(out.x, out.y, out.z, out).add(this.athlete.rpos);
  }

  /**
   * Bring the arm to the ball when it is near, so the right part of it meets the ball's surface:
   * the forearms for a pass (the platform), the palms for a set or a block. Returns the wrist
   * target, or null with the ball out of range. For palms it also sets the hand's facing.
   */
  private reachForBall(
    s: number,
    wLocal: V,
    near: number,
    maxPull: number,
    out: V,
    kind: 'platform' | 'set' | 'block',
    /** the ball's centre to meet; null = where the live ball will be when it gets here */
    at: V | null,
  ): V | null {
    const d = this.rig.dims;
    const sh = this.shoulderWorld(s, _f1);
    this.bodyToWorld(wLocal.x * s, wLocal.y, wLocal.z, _f3);
    const base = _f2.copy(sh).add(_f3);
    let ball = at;
    let soon = 1;
    if (!ball) {
      if (!this.athlete.ballPos) return null;
      // players put their hands where the ball is going and let it arrive: they do not track it down.
      // The touch happens where the ball comes nearest the platform's or the hands' own spot.
      const zone = kind === 'platform' ? this.passZone : kind === 'set' ? this.setZone : null;
      const t = this.ballArrival(zone ?? base, _arrive);
      ball = _arrive;
      soon = 1 - smoothstep(CHARACTER.meet.by, CHARACTER.meet.from, t);
    }
    const dist = base.distanceTo(ball);
    if (dist > near + 0.6) return null;
    reachBlend = smooth01((near + 0.6 - dist) / 0.6) * soon;
    if (kind === 'platform') {
      // the ball comes down on the forearms, above the wrists; the two arms lie side by side under it
      const arm = _n3.subVectors(base, sh).normalize();
      const n = _n1.copy(_up).addScaledVector(arm, -arm.y).normalize();
      out
        .copy(ball)
        .addScaledVector(n, -(BALL.radius + CHARACTER.forearmRadius * this.H))
        .addScaledVector(arm, CHARACTER.platformContact * d.foreArm);
      // side by side under the ball, wrists together (one hand in the other): the fist half the clasp out
      this.bodyToWorld(s * CHARACTER.pass.clasp.gap * 0.5 * this.H, 0, 0, _f3);
      out.add(_f3);
    } else {
      // a palm on the ball: where on the ball it sits (from the ball's centre), and which way the fingers lie
      const c = HAND_ON_BALL[kind];
      this.bodyToWorld(s * c.at[0], c.at[1], c.at[2], _n1).normalize();
      this.bodyToWorld(s * c.fingers[0], c.fingers[1], c.fingers[2], _n3);
      _n3.addScaledVector(_n1, -_n3.dot(_n1)).normalize();
      out
        .copy(ball)
        .addScaledVector(_n1, BALL.radius + d.palmThick)
        .addScaledVector(_n3, -d.palm);
      _handFore.copy(_n3);
      _handPalm.copy(_n1).negate();
    }
    // only so far from where the arm already is
    _f3.subVectors(out, base);
    const l = _f3.length();
    if (l > maxPull) out.copy(base).addScaledVector(_f3, maxPull / l);
    return out;
  }

  /**
   * Where the ball will be when it comes closest to `near`, flying on as it is (gravity only, which
   * is all that matters over the last half second). Returns how long until then (s).
   */
  private ballArrival(near: V, out: V, v = this.athlete.ballVel): number {
    const p = this.athlete.ballPos!;
    out.copy(p);
    if (!v) return 0;
    const g = BALL.gravity;
    const at = (t: number, o: V) => o.set(p.x + v.x * t, p.y + v.y * t - 0.5 * g * t * t, p.z + v.z * t);
    let best = out.distanceToSquared(near);
    let bt = 0;
    const step = CHARACTER.meet.step;
    for (let t = step; t <= CHARACTER.meet.horizon; t += step) {
      const d2 = at(t, _t3).distanceToSquared(near);
      if (d2 > best) break;
      best = d2;
      bt = t;
    }
    // between two samples a fast ball travels a quarter of a metre: finish on the exact nearest point
    // (along the velocity there), or the hands would hop from sample to sample as the ball comes in
    at(bt, out);
    const vy = v.y - g * bt;
    const v2 = v.x * v.x + vy * vy + v.z * v.z;
    if (v2 > 1e-6) {
      const along = ((near.x - out.x) * v.x + (near.y - out.y) * vy + (near.z - out.z) * v.z) / v2;
      bt = Math.max(0, bt + clamp(along, -step, step));
      at(bt, out);
    }
    return bt;
  }

  // ------------------------------------------------------------ the forearm pass
  /**
   * Where and when (s from now) a forearm pass meets the ball: at its nearest to the platform in front,
   * or to one swung out to the side when it goes by too far out. The contact system
   * (`ContactSystem.tryPass`; change one and change the other) looks once a step, and has it met on the
   * first step it is in the middle or no nearer on the next: over the last of its way in that very step is found, and the arms
   * are where the ball will be, not where it nearly was (a spike does 0.2 m a step). One on the run is
   * somewhere else by then: `out` is where the ball will be from the body as it is then, put where the body is now.
   */
  private passMeet(zone: V, tr: number, out: V): number {
    const a = this.athlete;
    const p = a.ballPos!;
    const v = a.ballVel!;
    const g = BALL.gravity;
    let t = this.ballArrival(zone, out);
    const run = t > 0 ? Math.min(1, CHARACTER.meet.runs / t) : 0;
    const w = _s9.set(v.x - a.vel.x * run, v.y, v.z - a.vel.z * run);
    if (run > 0) t = this.ballArrival(zone, out, w);
    const speed = Math.hypot(v.x, v.y, v.z);
    const reach = CONTACT.passRadius + this.passHelp + clamp01((speed - 14) / 10) * CONTACT.digLunge;
    const front = 0.6 * reach;
    const side = this.worldToBody(_s5.subVectors(out, a.rpos), _s5).x < 0 ? -1 : 1;
    const beside = this.bodyToWorld(side * CONTACT.sideReach, 0.3 * this.H, CONTACT.sideFwd, _s5).add(a.rpos);
    if (out.distanceTo(zone) > front) {
      const ts = this.ballArrival(beside, _s6, w);
      if (_s6.distanceTo(beside) < out.distanceTo(zone)) {
        t = ts;
        out.copy(_s6);
      }
    }
    // a hard ball over the platform is met where it goes through the arms' plane in front of the body (`highGap`)
    this.overIt = false;
    let away = Math.min(out.distanceTo(zone), out.distanceTo(beside));
    if (comesAt(v)) {
      const th = highMeet(p, w, a.rpos, this.yaw, a.height, _s6);
      if (th >= 0 && this.highGap(_s6) < away) {
        this.overIt = true;
        away = this.highGap(_s6);
        out.copy(_s6);
        t = th;
      }
    }
    this.outOfReach = Math.max(0, away - reach);
    // (only over the last of its way in: further out the step it falls on is anybody's guess)
    if (t <= 0 || t > CHARACTER.meet.by) return t;
    const step = 1 / SIM.hz;
    const first = a.time - tr;
    const lowest = a.pos.y + a.height * CONTACT.passHeight.hard;
    const highest = a.pos.y + passHeight(a.height, speed);
    // how far it is from the arms at `u` s from now, whichever of the three ways has it (into `at`, where it is)
    const at = _s6;
    const gap = (u: number, way: number, still = false) => {
      at.set(p.x + v.x * u, p.y + v.y * u - 0.5 * g * u * u, p.z + v.z * u);
      if (this.flight) {
        // (from where it is now: what is worked out of a float is only a read of it)
        this.flight.posAt(tr + u, at);
        at.add(p).sub(this.flight.posAt(tr, _s10) as V);
      }
      at.x += (w.x - v.x) * u;
      at.z += (w.z - v.z) * u;
      if (way === 2) return this.highGap(at, still);
      const q = way === 0 ? zone : beside;
      const dy = at.y - (way === 0 ? clamp(at.y, lowest, highest) : q.y);
      return Math.hypot(at.x - q.x, dy < 0 ? dy * 0.6 : dy, at.z - q.z);
    };
    const ahead = this.bodyToWorld(0, 0, 1, _s8);
    const comes = -v.x * ahead.x - v.z * ahead.z;
    for (let k = Math.max(0, Math.floor((t - first) / step) - 2), end = k + 6; k < end; k++) {
      const u = first + k * step;
      let way = 0;
      let d = gap(u, 0);
      if (d > front && gap(u, 1) < d) d = gap(u, (way = 1));
      if (comesAt(v) && gap(u, 2) < d) d = gap(u, (way = 2));
      // (one that is a high ball on this step is weighed as one on the next, dropped out of it or not: contact.ts does)
      const later = gap(u + step, way, true);
      gap(u, way);
      const by = way === 2 ? CONTACT.highDig.ahead : way === 1 ? CONTACT.sideAhead : _s7.subVectors(zone, a.rpos).dot(ahead);
      const inFront = comesAt(v) && atArms(_s7.subVectors(at, a.rpos).dot(ahead) - by, comes);
      if (d > CONTACT.centred && later < d && !inFront) continue;
      this.overIt = way === 2;
      this.outOfReach = Math.max(0, d - reach);
      out.copy(at);
      return u;
    }
    return t;
  }

  /** how far a ball at `at` is from arms that go up to meet it (`ContactSystem.highPoint`; Infinity: it is not over the platform, unless it is weighed `still`) */
  private highGap(at: V, still = false): number {
    const K = CONTACT.highDig;
    const q = this.worldToBody(_s7.subVectors(at, this.athlete.rpos), _s7);
    const h = q.y / this.H;
    if (!still && (h <= K.from || h > K.top)) return Infinity;
    const over = Math.max(0, h - K.high) + 0.6 * Math.max(0, K.low - h);
    return Math.hypot(Math.max(0, Math.abs(q.x) - K.side), over * this.H, q.z - K.ahead);
  }

  /** a foot the body has gone further from than the leg is long comes after it along the floor: the hips do not drop to it, nor does it hang in the air */
  private pullAlong(i: number, f: FootState): void {
    const d = this.rig.dims;
    const hip = this.rig.bones[i === 0 ? 'thighL' : 'thighR'].getWorldPosition(_t3);
    const leg = (d.thigh + d.shin) * CHARACTER.pass.step.leg;
    const long = Math.sqrt(Math.max(0, leg * leg - (hip.y - f.cur.y) ** 2));
    const away = Math.hypot(f.cur.x - hip.x, f.cur.z - hip.z);
    if (away <= long) return;
    const k = (away - long) / away;
    const [x, z] = [(hip.x - f.cur.x) * k, (hip.z - f.cur.z) * k];
    for (const p of [f.cur, f.plant, f.from]) {
      p.x += x;
      p.z += z;
    }
  }

  /** where the two feet are, in the body's own frame */
  private stoodNow(): readonly [V, V] {
    for (let i = 0; i < 2; i++) this.worldToBody(_s3.subVectors(this.feet[i].cur, this.athlete.rpos), this.stood[i]);
    return this.stood;
  }

  /** where in a forearm pass the body is this frame, into `this.pm` (passMotion.ts says what the parts are) */
  private passNow(dt: number, tr: number): void {
    const a = this.athlete;
    const H = this.H;
    const P = CHARACTER.pass;
    const last = a.lastAction;
    // the pass under way, or the one just over while the body comes up (nothing else started since)
    let cur: Athlete['action'] = null;
    if (a.state === 'ground' || a.state === 'land') {
      if (onFeet(a.action)) cur = a.action;
      else if (
        !a.action &&
        onFeet(last) &&
        last.resolved &&
        last.contactT > 0 &&
        tr >= last.contactT &&
        tr - last.contactT < Math.max(this.pm.by(P.finish.out), last.fall ? fallTime(last.fall) : 0)
      )
        cur = last;
    }
    // the ball where it will be met, going at the setter from there; with none in sight, a serve's
    const at = _s1.set(0, 0.34 * H, 0.45);
    const vin = _s2.set(0, -6, -14);
    let tBall = Infinity;
    let seen = false;
    let speed = 0;
    this.passSoon = 0;
    // a hard ball coming at an AI defender with nothing else in hand
    const hard = a.sent && !a.action && a.state === 'ground' && !!a.ballVel && comesAt(a.ballVel);
    let early = false;
    const resolved = !!cur && cur.resolved && cur.contactT > 0;
    if (cur !== this.passAct && (resolved || !cur)) {
      this.passAct = cur;
      this.passAt.copy(a.rpos);
    }
    this.overIt = resolved && cur!.form === 'high';
    const hands = cur ? cur.form === 'hands' : a.sentHands;
    if (resolved) this.worldToBody(_s3.subVectors(cur!.contactPoint, a.rpos), at);
    else if (a.ballPos && a.ballVel && (cur || hands || a.isUser || a.low > 0 || hard)) {
      const zone = hands
        ? this.handsZone(_s4)
        : this.passZone
          ? _s4.copy(this.passZone)
          : this.bodyToWorld(at.x, at.y, at.z, _s4).add(a.rpos);
      const t = hands ? this.fingerMeet(zone, _arrive) : this.passMeet(zone, tr, _arrive);
      if (t > 0) speed = Math.hypot(a.ballVel.x, a.ballVel.y - BALL.gravity * t, a.ballVel.z);
      // (nor does anyone go up for one over the platform that is somebody else's, or flies by out of reach)
      const up = (!!cur || a.isUser || a.sent) && this.outOfReach <= AI.goFor.short;
      if (t > 0 && (this.overIt || hands ? up : _arrive.distanceTo(zone) < P.base.near)) {
        seen = true;
        tBall = t;
        this.worldToBody(_s3.set(a.ballVel.x, a.ballVel.y - BALL.gravity * t, a.ballVel.z), vin);
        this.worldToBody(_s3.subVectors(_arrive, a.rpos), _s5);
        // (a platform put out early waits in front, and goes to the ball as it is seen to come)
        at.lerp(_s5, hands ? 1 : 1 - smoothstep(P.base.soon * 0.7, P.base.soon, t));
        // you, in third person, get low for a ball coming at you off the net (in first person your eyes ride on this body)
        if (a.isUser && !this.hideHead && t < P.base.soon && vin.z < -P.base.fast) this.passSoon = 1;
        early = hard && this.outOfReach <= AI.goFor.short && vin.z < -P.base.fast;
      }
    }
    // (fingers stop it short of where the simulation turns it round, and the body is behind it there: ballEntity.ts)
    if (hands) {
      if (seen) this.cameIn.copy(vin).normalize();
      if (seen || resolved) at.addScaledVector(this.cameIn, -stopsShort(at.y / a.height));
    }
    const vout = _s6;
    if (resolved) this.worldToBody(_s3.copy(this.ballOut).multiplyScalar(this.ballOutSpeed), vout);
    // (none in sight: held out straight ahead, wherever the body turns)
    else if (!seen) vout.set(0, 8, 4);
    else {
      const from = this.bodyToWorld(at.x, at.y, at.z, _s3).add(a.rpos);
      const up = Math.max(SETTER_TARGET.apex, from.y + 0.6) - from.y;
      const g = BALL.gravity;
      const time = Math.sqrt((2 * up) / g) + Math.sqrt((2 * (from.y + up - SETTER_TARGET.y)) / g);
      _s4.set((SETTER_TARGET.x * a.side - from.x) / time, Math.sqrt(2 * g * up), (SETTER_TARGET.z * a.side - from.z) / time);
      this.worldToBody(_s4, vout);
    }
    // (all but there it is lost from sight for a frame or two before the touch: the feet still know when it comes)
    const lost = !seen && !!cur && this.toBall < P.step.last && this.toBall - dt > -P.step.brakes;
    this.toBall = resolved || this.pm.touched ? 0 : lost ? this.toBall - dt : tBall;
    // (not yours in first person: they would be between your eyes and the ball)
    const W = CHARACTER.fingers.wait;
    const waits = hands && !resolved && !this.hideHead ? W.up * (1 - smoothstep(W.by, W.from, this.toBall)) : 0;
    this.waitUp = lerp(this.waitUp, waits, damp(W.rate, dt));
    this.waitLast = lerp(this.waitLast, waits > 0 ? 1 - smoothstep(W.last.by, W.last.from, this.toBall) : 0, damp(W.rate * 2, dt));
    if (waits > 0) this.waitOver = lerp(this.waitOver, clamp(at.y - H, 0, W.over * H), damp(W.rate, dt));
    this.pm.update({
      dt,
      tr,
      d: this.rig.dims,
      act: cur,
      feet: a.state === 'ground' || a.state === 'land',
      id: a.id,
      hand: a.hand,
      eyes: this.hideHead,
      wait: this.lowW,
      run: this.gaitW,
      leaving: a.isUser && Math.hypot(a.cmd.moveX, a.cmd.moveZ) > 0.1,
      stood: this.stoodNow(),
      moved: this.worldToBody(_s5.subVectors(a.rpos, this.passAt), _s5),
      speed,
      seen,
      ball: at,
      tBall,
      over: (seen || resolved) && this.overIt,
      hands,
      down: a.downIn(tBall),
      early,
      vin,
      vout,
    });
  }

  // ------------------------------------------------------------ the hand set
  /** where in a hand set the body is this frame, into `this.sm` (setMotion.ts says what the parts are) */
  private setNow(tr: number): void {
    const a = this.athlete;
    const sm = this.sm;
    const act = a.action;
    const last = a.lastAction;
    // the set under way, or the one just over while the arms come down (nothing else started since).
    // (Your own hands go up as you press, not before: raised early they come between the camera and
    // the ball you are timing, and the moment it reaches you moves while you get under it.)
    let cur: Athlete['action'] = null;
    if (handSet(act)) cur = act;
    else if (!act && last && handSet(last) && last.resolved && last.contactT > 0 && tr - last.contactT < CHARACTER.set.tail) cur = last;
    sm.on = !!cur;
    // (a first ball: the hands are its own, and on the feet the body is the pass's)
    this.firstBall = cur?.kind === 'pass';
    const S = this.touchOf;
    if (!cur) {
      sm.w = 0;
      sm.act = null;
      sm.released = false;
      this.setUpT = -1;
      return;
    }
    if (this.setUpT < 0 || sm.act !== cur) {
      // a new set, with a style of its own. The hands start up as it is on, unless they are already up
      // in the window for a set it replaces before the touch (a pass taken overhand becoming a set):
      // they stay there, they do not drop and go up again.
      if (this.setUpT < 0 || sm.released) this.setUpT = cur.t0;
      this.raiseIn = Infinity;
      setStyle(a.id, cur.t0, sm.style);
      this.setPlaced[0] = this.setPlaced[1] = false;
      this.setFree[0] = this.setFree[1] = false;
      this.st.from = 0;
      this.st.sent = false;
    }
    sm.act = cur;
    // (a first ball sooner there than the arms would be: they are up as it comes)
    const since = tr - this.setUpT;
    const raise = () => Math.max(setRaise(since, sm.style, a.isUser, S), smooth01(since / this.raiseIn));
    sm.prep = raise();
    const was = sm.released;
    sm.released = cur.resolved && cur.contactT > 0;
    // (where the feet were at the touch, as the simulation saw it: a view that first sees the set
    // after a jump setter has landed still gives it a jump set's timing)
    if (sm.released && !was) sm.floor = cur.airborne === undefined ? a.grounded : !cur.airborne;
    sm.absorbing = !sm.released && cur.absorbing;
    // (after the touch the load is kept as it was: the legs drive up out of the depth it sank them to)
    sm.absorb = sm.absorbing ? clamp01((tr - cur.arriveT) / TIMING.setLoad) : sm.released ? sm.absorb : 0;
    sm.arriving = false;
    sm.tArr = Infinity;
    sm.give = 0;
    sm.legs = 0;
    if (!sm.released) {
      sm.w = sm.prep;
      if (sm.absorbing) {
        // yours: caught, the ball loading in the hands (the legs give with it too)
        sm.give = 1;
        return;
      }
      const zone = this.handsZone(_s1);
      // (arms that go up for a tight pass meet it that much higher: Athlete.reachUp)
      if (a.reachUp > 0) zone.y += a.reachUp;
      if (a.ballPos && a.ballVel) {
        const t = this.firstBall ? this.fingerMeet(zone, sm.arrive) : this.ballArrival(zone, sm.arrive);
        // coming down onto the hands (not past them, not on the way up)
        if (
          (this.firstBall ? this.outOfReach <= AI.goFor.short : sm.arrive.distanceTo(zone) < CONTACT.setRadius) &&
          a.ballVel.y - BALL.gravity * t < 0
        ) {
          sm.arriving = true;
          sm.tArr = t;
          if (this.firstBall) {
            this.raiseIn = Math.max(1e-3, since + t - CHARACTER.fingers.upBy);
            sm.w = sm.prep = raise();
          }
          sm.give = setGive(t, S);
          // the AI's ball leaves as it arrives: its legs are already driving. Yours wait for your push.
          if (!a.isUser) sm.legs = setDriveBefore(t);
        }
      }
      return;
    }
    sm.ts = tr - cur.contactT;
    // (a first ball is in the fingers a moment first, and they go with it)
    this.since = this.firstBall ? sm.ts : Infinity;
    if (this.firstBall) sm.ts = Math.max(0, sm.ts - CHARACTER.fingers.held);
    // the body turns with it, from wherever it has got to while it loaded (not with a ball that only dropped out of the hands)
    const turn = this.st;
    if (!this.firstBall && !turn.sent) {
      const flat = this.ballOut.y < CHARACTER.set.liftBelow ? 0 : Math.hypot(this.ballOut.x, this.ballOut.z);
      this.turnFor(cur, this.ballOut.x, this.ballOut.z, flat);
      turn.from = turn.hipsDone;
      turn.sent = true;
    }
    // (seen from where the body ends up facing)
    this.worldToHands(this.ballOut, _s1, this.sentYaw());
    setPush(_s1.z, this.ballOutSpeed, sm.style, sm.push, S);
    // a ball that did not go up (a lift: it drops out of the hands) is not pushed: the arms just come down
    // (a dump goes flat over the tape: the hand pushes it all the same)
    if (cur.oneHand === 'dump') sm.push.reach = CHARACTER.oneHand.dump.reach;
    else if (this.ballOut.y < CHARACTER.set.liftBelow) sm.push.reach = 0;
    setAfter(sm.ts, sm.push, sm.style, sm.after, 0, sm.floor, S);
    sm.legs = sm.after.legs;
    sm.w = sm.prep * (1 - sm.after.relax);
  }

  /**
   * where the contact takes this athlete's set without the game saying: a copy of the simulation's
   * hands point (`ContactSystem.handsPoint`, contact.ts). Change one and change the other.
   */
  private ownSetZone(out: V): V {
    const a = this.athlete;
    const f = this.bodyToWorld(0, 0, 1, out);
    return out.set(a.rpos.x + f.x * HANDS_FWD, a.rpos.y + a.height + HANDS_UP, a.rpos.z + f.z * HANDS_FWD);
  }

  /** how long ago (s) a first ball got to the fingers: they have it for `CHARACTER.fingers.held` */
  private since = Infinity;
  /** the hands' touch is a first ball's (`CHARACTER.fingers`), not a set's */
  private firstBall = false;
  private get touchOf(): HandTouch {
    return this.firstBall ? CHARACTER.fingers : CHARACTER.set;
  }
  /** a first ball taken with the hands on the feet: the pass has the body (passMotion.ts) */
  private get taking(): boolean {
    return this.sm.on && this.firstBall && this.pm.on;
  }

  /** the way (world yaw) the shoulders face at the end of the set: a first ball's stay as they are */
  private sentYaw(): number {
    return this.firstBall || !this.st.sent ? this.handsYaw : this.st.to;
  }

  private handsZone(out: V): V {
    return this.setZone ? out.copy(this.setZone) : this.ownSetZone(out);
  }

  /** how far the hands reach a first ball (m): `ContactSystem.handsReach` */
  private get handsReach(): number {
    return CONTACT.setRadius + this.passHelp;
  }

  /**
   * Where and when (s from now) a first ball is taken with the hands: at its nearest to them, or just before it drops under
   * the chin, where the fingers can't get under it any more (`ContactSystem.tryPass`; change one and change the other)
   */
  private fingerMeet(zone: V, out: V): number {
    const a = this.athlete;
    const p = a.ballPos!;
    const v = a.ballVel!;
    const chin = a.rpos.y + CONTACT.handsPass.chin * a.height;
    const g = BALL.gravity;
    // (as it goes by a body that runs on as now)
    const at = (t: number) => out.set(p.x + (v.x - a.vel.x) * t, p.y + v.y * t - 0.5 * g * t * t, p.z + (v.z - a.vel.z) * t);
    const { step, horizon } = CHARACTER.meet;
    const over = p.y - chin;
    const last = over > 0 ? Math.min(horizon, (v.y + Math.sqrt(v.y * v.y + 2 * g * over)) / g) : 0;
    const off = (t: number) => fromHands(zone, at(t));
    let t = 0;
    while (t < last && off(Math.min(t + step, last)) < off(t)) t = Math.min(t + step, last);
    // (finished between two looks, or the hands would hop from one to the next as the ball comes in)
    let [from, to] = [Math.max(0, t - step), Math.min(last, t + step)];
    for (let i = 0; i < 12; i++) {
      const third = (to - from) / 3;
      if (off(from + third) < off(to - third)) to -= third;
      else from += third;
    }
    t = (from + to) / 2;
    this.outOfReach = Math.max(0, off(t) - this.handsReach);
    return t;
  }

  /** the ball a setter's hands are shaped round before the real one is there: above and in front of the forehead */
  private readonly setWin = v3();
  private setWindow(out: V): V {
    const W = this.touchOf.window;
    this.shoulderWorld(-1, _s7);
    this.shoulderWorld(1, out).add(_s7).multiplyScalar(0.5);
    this.handsToWorld(0, W.up * this.H + CHARACTER.set.vary.window * this.sm.style.window, W.fwd * this.H, _s7);
    return out.add(_s7);
  }

  /**
   * One palm on the ball the set is shaped round (centre `C`), `load` (0..1) of the way into the
   * load: closing in and down round it as it loads, the wrist cocked further back (the stretch the
   * set springs from); `early` (0..1): still far under it, not cocked back yet (`CHARACTER.set.early`). Into `setPalm0`/`setFore0`/`setFace0` and `setShoulder0`, which the push
   * starts from.
   */
  private placePalm(i: number, s: number, C: V, load: number, early = 0): void {
    const P = this.touchOf.palm;
    const E = CHARACTER.set.early;
    const at = (k: 0 | 1 | 2) => P.at[k] + P.load[k] * load + E.at[k] * early;
    const along = (k: 0 | 1 | 2) => P.fingers[k] + E.fingers[k] * early;
    const n1 = this.handsToWorld(s * at(0), at(1), at(2), _s5).normalize();
    const n3 = this.handsToWorld(s * along(0), along(1), along(2), _s6);
    n3.addScaledVector(n1, -n3.dot(n1)).normalize();
    this.setPalm0[i].copy(C).addScaledVector(n1, BALL.radius + this.rig.dims.palmThick + P.off);
    this.shoulderWorld(s, this.setShoulder0[i]);
    this.setFore0[i].copy(n3);
    this.setFace0[i].copy(n1).negate();
    this.setPlaced[i] = true;
  }

  /** a first ball that is on a palm (its wrist to be `at`) takes it with it: it does not go through */
  private ballOnPalm(at: V, face: V, fore: V): void {
    const ball = this.athlete.ballPos;
    if (!ball) return;
    const d = this.rig.dims;
    const room = BALL.radius + d.palmThick + CHARACTER.fingers.palm.off;
    const off = _s1.copy(at).addScaledVector(fore, d.palm).sub(ball);
    const out = room + off.dot(face);
    if (out > 0 && out < 2 * room && off.addScaledVector(face, -off.dot(face)).length() < room * 1.5) at.addScaledVector(face, -out);
  }

  /** which way a palm waiting for a ball faces (`face`) and its fingers point (`fore`): as on it (placePalm) */
  private windowPalm(s: number, face: V, fore: V): void {
    const P = CHARACTER.fingers.palm;
    this.bodyToWorld(-s * P.at[0], -P.at[1], -P.at[2], face).normalize();
    this.bodyToWorld(s * P.fingers[0], P.fingers[1], P.fingers[2], fore);
    fore.addScaledVector(face, -fore.dot(face)).normalize();
  }

  /** the net arm's side (-1 left, 1 right): the one that sets a ball over the net (oneHand.ts) */
  private netSide(): number {
    const a = this.athlete;
    return netHand(a.yaw, a.side) === 'R' ? 1 : -1;
  }

  /**
   * the arm that plays a one-hand ball: the net arm, or for a dump the other one (the hand away
   * from the net gets behind the ball to push it over: a setter facing the left pin dumps left-handed)
   */
  private oneSide(kind: 'front' | 'back' | 'dump'): number {
    return kind === 'dump' ? -this.netSide() : this.netSide();
  }

  /** the ball the net hand is shaped under before the real one is there: above the net shoulder, the arm near straight */
  private oneHandWindow(s: number, out: V): V {
    const W = CHARACTER.oneHand.window;
    this.shoulderWorld(s, out);
    return out.add(this.bodyToWorld(s * W[0] * this.H, W[1] * this.H, W[2] * this.H, _s7));
  }

  /** the net palm under the ball (centre `C`) and behind it along the way it goes, the wrist cocked back: as placePalm */
  private placeOneHand(i: number, s: number, C: V, kind: 'front' | 'back' | 'dump'): void {
    const O = CHARACTER.oneHand;
    const P = O.palm[kind];
    const F = kind === 'dump' ? O.dumpFingers : O.fingers;
    const n1 = this.bodyToWorld(s * P[0], P[1], P[2], _s5).normalize();
    const n3 = this.bodyToWorld(s * F[0], F[1], F[2], _s6);
    n3.addScaledVector(n1, -n3.dot(n1)).normalize();
    this.setPalm0[i].copy(C).addScaledVector(n1, BALL.radius + this.rig.dims.palmThick + CHARACTER.set.palm.off);
    this.shoulderWorld(s, this.setShoulder0[i]);
    this.setFore0[i].copy(n3);
    this.setFace0[i].copy(n1).negate();
    this.setPlaced[i] = true;
  }

  /** the arm away from the net in a one-hand set: out to the court side at shoulder height, the palm down, for balance */
  private freeArm(s: number, shape: HandShape): void {
    const F = this.sm.act?.oneHand === 'dump' ? CHARACTER.oneHand.dump.free : CHARACTER.oneHand.free;
    const H = this.H;
    const w = this.sm.w;
    const o = _setOut;
    o.at.copy(this.shoulderWorld(s, _s4)).add(this.bodyToWorld(s * F.out * H, F.up * H, F.fwd * H, _s5));
    o.ik = w;
    o.hand = w;
    o.reach = 0;
    _handFore.copy(this.bodyToWorld(s * F.out, 0, F.fwd, _s6).normalize());
    _handPalm.copy(this.bodyToWorld(0, -1, 0, _s6));
    setShape(shape, SH.relaxed);
  }

  /**
   * The hand that does not play a dump is up beside the ball as for any set, and comes down once the ball has gone: a dump is hidden to
   * the last ("go up with two hands"). It dropped in front of the chest at the press, all the while the ball loaded. `freeArm` has said
   * where it comes down to (`_setOut`, `_handFore`, `_handPalm`).
   */
  private sellSet(i: number, s: number, pole: V, shape: HandShape): void {
    const sm = this.sm;
    const o = _setOut;
    const ball = this.athlete.ballPos;
    this.key('setPrep', _s3, _sPole);
    if (!sm.released) {
      const D = CHARACTER.oneHand.dump.beside;
      const C = _s2.copy(sm.absorbing && ball ? ball : sm.arriving ? sm.arrive : this.setWin);
      C.add(this.handsToWorld(s * D[0], D[1], D[2], _s7));
      this.placePalm(i, s, C, 0);
      o.at.copy(this.setPalm0[i]).addScaledVector(this.setFore0[i], -this.rig.dims.palm);
      o.ik = o.hand = sm.prep;
      _handFore.copy(this.setFore0[i]);
      _handPalm.copy(this.setFace0[i]);
      pole.lerp(_sPole, sm.prep);
      mixShape(shape, SH.window, sm.prep);
      return;
    }
    if (!this.setPlaced[i]) return;
    const down = setFall(sm.ts);
    // (from where it was, with the body as that comes down)
    _s2
      .copy(this.setPalm0[i])
      .addScaledVector(this.setFore0[i], -this.rig.dims.palm)
      .add(this.shoulderWorld(s, _s7))
      .sub(this.setShoulder0[i]);
    o.at.lerp(_s2, 1 - down);
    o.ik = 1 - smoothstep(CHARACTER.set.letGo.ik, 1, down);
    o.hand = lerp(1, o.hand, down);
    turnHand(this.setFore0[i], this.setFace0[i], _s5.copy(_handFore), _s6.copy(_handPalm), down);
    pole.lerp(_sPole, 1 - down);
    mixShape(shape, SH.window, 1 - Math.min(1, down * CHARACTER.set.letGo.fingers));
  }

  /**
   * One arm in a hand set: the hand shaped round the ball in the window, onto it where it arrives and
   * down with it, then out along the way it went, held, and down again, the elbow bending first.
   * `w`/`pole` come in as the arm's own pose (standing, running) and go out as the set's base. The
   * wrist's world target goes in `_setOut.at`, held at `_setOut.ik`; the hand's facing in
   * `_handFore`/`_handPalm`, held at `_setOut.hand`.
   */
  private setArm(i: number, s: number, w: V, pole: V, shape: HandShape): void {
    const a = this.athlete;
    const d = this.rig.dims;
    const S = this.touchOf;
    const V = CHARACTER.set.vary;
    const sm = this.sm;
    const sty = sm.style;
    const o = _setOut;
    o.turn = -1;
    const palm0 = this.setPalm0[i];
    const fore0 = this.setFore0[i];
    const face0 = this.setFace0[i];
    // a one-hand set: only the net arm sets it (a dump: only the other one)
    const one = sm.act?.oneHand;
    if (one && s !== this.oneSide(one)) {
      this.setFree[i] = true;
      this.freeArm(s, shape);
      if (one === 'dump') this.sellSet(i, s, pole, shape);
      return;
    }
    this.key('setPrep', _s3, _sPole);
    // (some setters hold their elbows wider than others)
    _sPole.x *= (1 + V.elbows * sty.elbows) * (this.firstBall ? CHARACTER.fingers.elbows : 1);
    // (they open out as the ball sinks in, which bends the wrists back, and come in again with the push)
    const sunk = sm.released ? 1 - clamp01(sm.ts / sm.push.time) : Math.max(sm.give, sm.absorb);
    if (!one) _sPole.z -= CHARACTER.set.elbowsOpen * sunk;
    if (!sm.released) {
      if (one !== 'dump') w.lerp(_s3, sm.prep);
      pole.lerp(_sPole, sm.prep);
      // the ball the hands are shaped round: the window's, then the real one as it comes down onto them
      const C = one ? this.oneHandWindow(s, _s2) : _s2.copy(this.setWin);
      let meet = 0;
      let where = 0;
      let early = 0;
      if (sm.absorbing && a.ballPos) {
        C.copy(a.ballPos);
        meet = 1;
      } else if (sm.arriving) {
        const M = this.firstBall ? CHARACTER.fingers.meet : CHARACTER.meet;
        meet = 1 - smoothstep(M.by, M.from, sm.tArr);
        // met a little above where it is played, then down with it
        _s5.copy(sm.arrive);
        if (this.firstBall) {
          // (a flat one is picked up out in front, and brought in to the forehead)
          _s7.set(a.ballVel!.x, a.ballVel!.y - BALL.gravity * sm.tArr, a.ballVel!.z);
          // (they stop a first ball short of where the simulation turns it round: ballEntity.ts)
          _s5.addScaledVector(_s7.normalize(), -S.give * (1 - sm.give) - stopsShort((sm.arrive.y - a.rpos.y) / a.height));
        } else if (one) _s5.y += S.give * (1 - sm.give);
        else {
          // (up into it all the while it comes down, from out in front of the face)
          const rise = setRiseInto(sm.tArr, sty);
          _s5.y += rise;
          _s5.add(this.handsToWorld(0, 0, Math.max(0, -rise) * CHARACTER.set.rise.ahead, _s7));
          where = 1;
          early = smoothstep(CHARACTER.set.early.from, CHARACTER.set.early.below, -rise);
        }
        C.lerp(_s5, Math.max(meet, where));
        // (and once it is in them they go on with it)
        if (this.firstBall && meet > 0.5) C.addScaledVector(_s7, Math.max(0, _s5.subVectors(a.ballPos!, C).dot(_s7)));
      }
      if (one) this.placeOneHand(i, s, C, one);
      else this.placePalm(i, s, C, Math.max(sm.give * meet, sm.absorb), early);
      o.at.copy(palm0).addScaledVector(fore0, -d.palm);
      // (on the way up the hands go out in front of the face, not through it, and turn up into the
      // window shape at the end)
      this.bodyToWorld(0, 0, S.window.out * this.H * (1 - sm.prep), _s7);
      if (this.firstBall || one || !sm.arriving) o.at.add(_s7);
      // (to a first ball they come up from below, past each other: apart, each on its own side)
      if (this.firstBall) o.at.add(this.bodyToWorld(s * CHARACTER.fingers.apart * this.H * 4 * sm.prep * (1 - sm.prep), 0, 0, _s7));
      o.ik = sm.prep;
      o.hand = this.lateHand[i] = this.firstBall ? lerp(this.waitUp, 1, sm.prep * sm.prep) : Math.max(this.openUp, sm.prep * sm.prep);
      o.reach = 0;
      _handFore.copy(fore0);
      _handPalm.copy(face0);
      mixShape(shape, one ? SH.oneHand : SH.window, sm.prep);
      if (!one) mixShape(shape, SH.set, meet * sm.prep);
      return;
    }
    // ---- after the touch (one arm a few milliseconds behind the other)
    // A set the view never saw before the touch (started and played on one step: a setter who got
    // there late) pushes from the window, loaded, not from where the last set's hands were.
    if (!this.setPlaced[i]) {
      if (one) this.placeOneHand(i, s, this.oneHandWindow(s, _s2), one);
      else this.placePalm(i, s, this.setWin, 1);
      this.late[i].set(0, 0, 0);
    }
    if (this.since <= CHARACTER.fingers.held && a.ballPos) this.placePalm(i, s, a.ballPos, 1);
    const lag = V.lag * sty.lag;
    const af = setAfter(sm.ts, sm.push, sty, _aft, s * lag > 0 ? Math.abs(lag) : 0, sm.floor, S);
    // the way the arms go: the ball's, but a back set's arms go up over the head (the arched back does the rest)
    const ends = this.sentYaw();
    const out = this.worldToHands(this.ballOut, _s5, ends);
    if (out.z < 0) out.z *= S.backUp;
    out.normalize();
    const dir = this.handsToWorld(out.x, out.y, out.z, _s6, ends);
    const outward = this.handsToWorld(s, 0, 0, _s7);
    // where the palm finishes: along the ball's way and out, the hands parting as they push
    const fin = _s1
      .copy(palm0)
      .addScaledVector(dir, sm.push.reach)
      .addScaledVector(outward, one ? 0 : S.spread * (1 + V.spread * sty.spread));
    if (!this.firstBall && !one && sm.push.back > 0) {
      // (a back set goes on bent arms, off the arched back: they never lock)
      const from = this.setShoulder0[i];
      const most = S === CHARACTER.set ? CHARACTER.set.backArms * (d.upperArm + d.foreArm) : Infinity;
      const long = _n3.subVectors(fin, from).length();
      if (long > most) fin.addScaledVector(_n3, (most / long - 1) * sm.push.back);
    }
    fin.y += (V.high * sty.high + s * V.uneven * sty.uneven) * sm.push.long;
    // (the body is still rising on its legs: the hands go with it)
    fin.add(this.shoulderWorld(s, _s4)).sub(this.setShoulder0[i]);
    if (this.firstBall && sm.push.reach > 0) {
      // (a first ball is sent from in front of the face: the arms go out after it, not up over the head)
      const long = _n3.subVectors(fin, _s4).length();
      _n3.setLength(1).lerp(dir, CHARACTER.fingers.along).setLength(long);
      fin.copy(_s4).add(_n3);
    }
    // how the hand faces there: the palm to where the ball went (a back set's up: the hands and thumbs
    // push back under it), the two palms turned a little towards each other, never away; but the
    // wrist bent back no further than `wrist.max` from the arm's line. The fingers go on from the arm.
    const go = this.worldToHands(this.ballOut, _s2, ends);
    if (go.z < 0) go.z *= S.wrist.backFace;
    go.normalize();
    // (a dump's wrist goes over after the ball, the palm down to their floor)
    if (one === 'dump') go.y -= CHARACTER.oneHand.dump.over;
    go.y += V.wrist * sty.wrist;
    const face1 = this.handsToWorld(go.x, go.y, go.z, _s2, ends).normalize();
    const arm = _s4.subVectors(fin, this.shoulderWorld(s, _s4)).normalize();
    const bent = face1.dot(arm);
    const front = 'quick' in S.wrist ? lerp(S.wrist.quick, S.wrist.max[0], sm.push.long) : S.wrist.max[0];
    const max = lerp(front, S.wrist.max[1], sm.push.back);
    if (bent > Math.sin(max))
      face1.addScaledVector(arm, -bent).normalize().multiplyScalar(Math.cos(max)).addScaledVector(arm, Math.sin(max));
    // (the fingers on from the arm, bent back with the palm; then the palm rolls in about them)
    const fore1 = _s3.copy(arm);
    // (a back set's fingers go over after the ball: the arm stands up under a palm that faces up, and has no way of its own for them. They splayed out to the sides)
    if (!this.firstBall && !one)
      fore1.lerp(
        this.handsToWorld(
          s * CHARACTER.set.backFingers[0],
          CHARACTER.set.backFingers[1],
          CHARACTER.set.backFingers[2],
          _n3,
          ends,
        ).normalize(),
        sm.push.back,
      );
    fore1.addScaledVector(face1, -fore1.dot(face1)).normalize();
    if (!one) face1.addScaledVector(outward, -S.wrist.inward * (1 + CHARACTER.set.backInward * sm.push.back));
    face1.addScaledVector(fore1, -face1.dot(fore1)).normalize();
    const e = af.push;
    // a long set ends with the arms long: out to `straight` of the arm's length however this set's
    // finish is placed (a hand a little lower still finishes on a straight arm). Held against the
    // shoulder as it is solved: it lifts towards hands that high.
    o.reach =
      sm.push.reach > 0
        ? lerp(
            S.straight * smoothstep(S.straightFrom[0], S.straightFrom[1], sm.push.long),
            this.firstBall || one ? 0 : CHARACTER.set.backLong * smoothstep(0, S.straightFrom[0], sm.push.long),
            this.firstBall || one ? 0 : sm.push.back,
          ) *
          (d.upperArm + d.foreArm) *
          e *
          (1 - af.relax)
        : 0;
    // (the hand turns from the one way to the other as one: a straight blend of the two directions
    // would swing the wrist through straight on the way)
    // (a two-hand set's goes a joint at a time, on the arm as it will be: `setHand`)
    o.turn = this.firstBall || one ? -1 : af.wrist;
    turnHand(fore0, face0, fore1, face1, o.turn < 0 ? af.wrist : 1);
    const along = o.turn < 0 ? _handFore : _n1.copy(fore0).lerp(fore1, af.wrist);
    o.at.copy(palm0).add(_s4.subVectors(fin, palm0).multiplyScalar(e));
    // (they part as the ball goes, not before it has: until then they are round it)
    if (!this.firstBall && !one) o.at.addScaledVector(outward, CHARACTER.set.spread * (1 + V.spread * sty.spread) * (af.wrist - 1) * e);
    const wrist = o.at.addScaledVector(along, -d.palm);
    if (!this.firstBall && !one) _sPole.lerp(_s4.fromArray(CHARACTER.set.backElbows), sm.push.back * e);
    // the elbows out as they were; coming down they drop under the hands, then go back to the arm's own way
    if (af.relax > 0) {
      this.key(this.firstBall ? 'setDown' : 'setFall', _s2, _s3);
      const r = af.relax;
      if (r < 0.5) _sPole.lerp(_s3, smooth01(r * 2));
      else _sPole.copy(_s3).lerp(pole, smooth01(r * 2 - 1));
    }
    pole.copy(_sPole);
    if (af.relax > 0) {
      // down: apart in front of the shoulders halfway (the elbows fold first, the arms do not drop
      // straight), to where the arm would be without the set
      const shoulder = this.shoulderWorld(s, _s4);
      this.key(this.firstBall ? 'setDown' : 'setFall', _s2, _s5);
      const mid = this.bodyToWorld((_s2.x + V.down * this.H * sty.downOut) * s, _s2.y + V.down * this.H * sty.downUp, _s2.z, _s5).add(
        shoulder,
      );
      const end = this.bodyToWorld(w.x * s, w.y, w.z, _s2).add(shoulder);
      // (the curve's control point that puts it through `mid` halfway)
      _s3.copy(wrist).add(end).multiplyScalar(-0.5).addScaledVector(mid, 2);
      bezier(_s4.copy(wrist), _s3, end, af.relax, wrist);
    }
    const { letGo, open } = CHARACTER.set;
    o.ik = 1 - smoothstep(letGo.ik, 1, af.relax);
    o.hand = 1 - smooth01(af.relax * letGo.hand);
    if (this.firstBall) {
      // (caught late, the hands go on up through where they should have been, they are not there at once)
      const still = 1 - smooth01((this.since * CHARACTER.fingers.catchUp) / Math.max(1e-3, this.late[i].length()));
      o.at.addScaledVector(this.late[i], still);
      if (this.since <= CHARACTER.fingers.held) this.ballOnPalm(o.at, this.setFace0[i], _handFore);
      o.hand *= lerp(1, this.lateHand[i], still);
      o.reach *= 1 - still;
    }
    setShape(shape, one ? SH.oneHand : SH.set);
    mixShape(shape, SH.release, smooth01(af.wrist * open));
    mixShape(shape, SH.relaxed, this.firstBall ? af.relax : Math.min(1, af.relax * CHARACTER.set.letGo.fingers));
  }

  // ------------------------------------------------------------ head
  /** 0..1 an AI setter's look across the net at their middle before it sets (`CHARACTER.set.look`) */
  private glance(): number {
    const a = this.athlete;
    const L = CHARACTER.set.look;
    const left = this.setLeft;
    if (a.role !== 'S' || left > L.from || left < L.until || a.ai.setterSees.share <= 0) return 0;
    if (a.speed > L.still || Math.abs(a.rpos.z) > L.off) return 0;
    return 1;
  }

  private updateHead(dt: number): void {
    const a = this.athlete;
    const B = this.rig.bones;
    B.head.getWorldPosition(_f1);
    _f2.subVectors(a.lookAt, _f1);
    this.worldToBody(_f2, _f2);
    // account for the chest twist
    let yaw = wrapAngle(Math.atan2(-_f2.x, _f2.z) - this.body.chestY - this.body.hipsY - this.st.chest);
    // (and the trunk's pitch as drawn: at the net its lean is limited, and the head must not take off more than there is)
    let pitch = Math.atan2(_f2.y, Math.hypot(_f2.x, _f2.z)) - this.trunkPitch;
    const serving = smooth01(this.mo.w);
    if (serving > 0) {
      // (a serve turns, arches and bends the trunk at once, with the ball high overhead: from the chest as it is)
      B.chest.getWorldQuaternion(_q).invert();
      _f3.subVectors(a.lookAt, _f1).applyQuaternion(_q);
      // (right over the head, or a little behind it, the chin goes up: the face does not turn to the side for it)
      const ahead = Math.max(-_f3.z, CHARACTER.serve.lookAhead * _f3.length());
      yaw += wrapAngle(Math.atan2(-_f3.x, ahead) - yaw) * serving;
      pitch = lerp(pitch, Math.atan2(_f3.y, Math.hypot(_f3.x, ahead)), serving);
    }
    // (after a back set the head stays up and forward: setters do not turn to watch it go)
    const sm = this.sm;
    const turn = sm.on && sm.released ? lerp(1.2, CHARACTER.set.headTurn, sm.push.back * sm.w) : 1.2;
    const ty = clamp(yaw, -turn, turn);
    let tp = clamp(pitch, -0.8, 1.0);
    let headYaw = ty;
    let rate = 10;
    const L = CHARACTER.set.look;
    // (your own head is the camera's, and stays where you look)
    if (!a.isUser && !this.firstBall) {
      // under a ball to set the eyes look up too, not the head alone; and a back set tips it right back, with the push
      const under = Math.max(this.readySet, sm.w);
      tp -= L.eyes * under * smoothstep(0.3, 1, tp);
      if (sm.released) tp += L.back * sm.push.back * sm.after.push * (1 - sm.after.relax);
      // across the net, while the pass is up
      const glance = this.glance();
      if (glance > 0) {
        const side = a.side;
        _f2.set(a.rpos.x * 0.3, this.H, -side * CHARACTER.netClear.head).sub(_f1);
        this.worldToBody(_f2, _f2);
        const over = Math.atan2(-_f2.x, _f2.z) - this.body.chestY - this.body.hipsY - this.st.chest;
        headYaw = lerp(headYaw, clamp(L.share * wrapAngle(over), -turn, turn), glance);
        tp = lerp(tp, -this.trunkPitch, glance);
        rate = L.rate;
      }
    }
    this.headYaw = lerp(this.headYaw, headYaw, damp(rate, dt));
    this.headPitch = lerp(this.headPitch, tp, damp(rate, dt));
    B.neck.rotation.set(this.headPitch * 0.4, this.headYaw * 0.4, 0, 'YXZ');
    B.head.rotation.set(this.headPitch * 0.6, this.headYaw * 0.6, 0, 'YXZ');
    poseFrom(B.neck);
    B.head.getWorldPosition(this.headPos);
    this.eyePos.copy(this.headPos);
    this.eyePos.y += 0.046 * this.H;
  }
}

/** a finger's three joints: fanned `out` and bent `at` its knuckle, `curl`ed past it, `give` (rad) more over the whole of it to lie on a ball */
function poseFinger(dg: THREE.Bone[], j: number, s: number, out: number, at: number, curl: number, give: number): void {
  const [a, b, c] = fingerBends(at, curl, give);
  dg[j].rotation.set(out, 0, -s * a);
  dg[j + 1].rotation.set(0, 0, -s * b);
  dg[j + 2].rotation.set(0, 0, -s * c);
}

const _bends: [number, number, number] = [0, 0, 0];
/** how far (rad) the knuckle, the middle and the end joint bend. The last two hardly go back past straight */
function fingerBends(at: number, curl: number, give: number): [number, number, number] {
  const G = CHARACTER.hand.give;
  _bends[0] = at + G.share[0] * give;
  _bends[1] = Math.max(-G.back, CURL.middle * curl + G.share[1] * give);
  _bends[2] = Math.max(-G.back, CURL.end * curl + G.share[2] * give);
  return _bends;
}

const _pad = v3();
const _padE = new THREE.Euler();
/** where the middle of finger `k`'s pad is, in its hand's own frame (shares of the height), bent as `poseFinger` does on a hand curled `knuckle` at its knuckle line */
function fingerPad(k: number, s: number, knuckle: number, out: number, at: number, curl: number, give: number): V {
  const f = FINGERS[k];
  const [a, b, c] = fingerBends(at, curl, give);
  // (from the pad back to the wrist, a joint at a time: the last three turn about the same axis)
  _pad.set(0, -f.len * (CHARACTER.hand.padAt - FINGER_END), 0).applyAxisAngle(_zAxis, -s * c);
  _pad.y -= f.len * (FINGER_END - FINGER_JOINT);
  _pad.applyAxisAngle(_zAxis, -s * b);
  _pad.y += FINGER_ROOT - f.len * FINGER_JOINT;
  _pad.applyEuler(_padE.set(out, 0, -s * a));
  _pad.y += f.y;
  _pad.z += f.z;
  _pad.applyAxisAngle(_zAxis, -s * knuckle);
  _pad.y -= KNUCKLE;
  return _pad;
}
const _zAxis = v3(0, 0, 1);
/** from the wrist to the knuckle line, as a share of the height */
const KNUCKLE = dimsFor(1).knuckle;

type HandShape = { knuckle: number; mid: number; spread: number; cup: number; thumbOut: number; thumbCurl: number };
const SH = CHARACTER.hand;
const _shape: HandShape = { ...SH.relaxed };
const _blockShape: HandShape = { ...SH.relaxed };

function setShape(o: HandShape, a: HandShape): HandShape {
  o.knuckle = a.knuckle;
  o.mid = a.mid;
  o.spread = a.spread;
  o.cup = a.cup;
  o.thumbOut = a.thumbOut;
  o.thumbCurl = a.thumbCurl;
  return o;
}

/** move `o` a fraction `t` of the way to `b` */
function mixShape(o: HandShape, b: HandShape, t: number): HandShape {
  o.knuckle = lerp(o.knuckle, b.knuckle, t);
  o.mid = lerp(o.mid, b.mid, t);
  o.spread = lerp(o.spread, b.spread, t);
  o.cup = lerp(o.cup, b.cup, t);
  o.thumbOut = lerp(o.thumbOut, b.thumbOut, t);
  o.thumbCurl = lerp(o.thumbCurl, b.thumbCurl, t);
  return o;
}

let ikBlend = 1;
let reachBlend = 1;

/** how many lower spots on the ball a spiking palm tries before it faces the ball straight from the shoulder */
const PALM_TRIES = 4;
const SOFT_TRIES = 2;

/**
 * A palm on the ball, in the body frame (lat towards the hand's own side, up, forward): where it
 * sits from the ball's centre, and which way the fingers lie. Setting: under and behind the ball,
 * fingers up and in. Blocking: behind the ball, fingers up.
 */
const HAND_ON_BALL = {
  set: { at: [0.58, -0.52, -0.63], fingers: [-0.35, 0.9, 0.1] },
  block: { at: [0.42, -0.08, -0.9], fingers: [0, 1, 0.2] },
} as const;

/**
 * How long the hitting arm takes to come through after the ball (s): a harder swing is quicker.
 * An estimate, not a measurement: a hand leaving the ball at 15 to 20 m/s on a 0.75 m arm turns at
 * 20 to 27 rad/s, and slowing evenly from there through the 2.6 rad down to the hip takes 0.2 to 0.26 s.
 */
function followTime(tip: boolean, charge: number): number {
  return tip ? CHARACTER.softHand.stays + CHARACTER.softHand.falls : 0.3 - 0.05 * charge;
}

function bezier(p0: V, p1: V, p2: V, t: number, out: V): V {
  const u = 1 - t;
  return out.set(
    u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  );
}

function bezier3(p0: V, p1: V, p2: V, p3: V, t: number, out: V): V {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return out.set(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  );
}

const _ws = new THREE.Vector3();
function parentInv(bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  if (bone.parent) bone.parent.matrixWorld.decompose(_ws, out, _ws);
  else out.identity();
  return out.invert();
}

const _t1 = v3();
const _t2 = v3();
const _t3 = v3();
const _t4 = v3();
const _w = v3();
const _p = v3();
const _a = v3();
const _b = v3();
const _d = v3();
const _e1 = v3();
const _e2 = v3();
const _f1 = v3();
const _f2 = v3();
const _f3 = v3();
const _g = v3();
const _g2 = v3();
const _h1 = v3();
const _h2 = v3();
const _pole = v3();
const _n1 = v3();
const _n2 = v3();
const _n3 = v3();
const _arrive = v3();
const _s1 = v3();
const _s2 = v3();
const _s3 = v3();
const _s4 = v3();
const _s5 = v3();
const _s6 = v3();
const _s7 = v3();
const _s8 = v3();
const _s9 = v3();
const _s10 = v3();
const _sPole = v3();
const _turn: SetTurn = { yaw: 0, side: 0 };
const _twist: ArmTwist = { turn: 0, back: 0, side: 0 };
const _aft: SetAfter = { push: 0, wrist: 0, relax: 0, legs: 0 };
/** one arm's set: its wrist's world target and how far it is held there, and the hand's facing */
/** (`turn`: how far a pushed hand is to its facing, `setHand`; less than 0: it has it) */
const _setOut = { at: v3(), ik: 0, hand: 0, reach: 0, turn: -1 };

/** a first ball on the feet, whatever it is taken with */
function onFeet(x: Athlete['action']): x is NonNullable<Athlete['action']> {
  return !!x && x.kind === 'pass' && x.form !== 'dive';
}

/** a touch with the hands overhead: a set, or a first ball played overhand */
function handSet(x: Athlete['action']): x is NonNullable<Athlete['action']> {
  return !!x && (x.kind === 'set' || (x.kind === 'pass' && x.form === 'hands'));
}
const _was = v3();
const _handFore = v3();
const _handPalm = v3();
const _lungeFore = v3();
const _lungePalm = v3();
const _flat = { x: 0, z: 0 };
/** the arms of a dig over the platform (`overArm`) */
const [_k1, _k2, _k3, _k4, _k5, _k6, _k7] = Array.from({ length: 7 }, () => v3());
const _hq0 = new THREE.Quaternion();
const _hq1 = new THREE.Quaternion();
const _hq2 = new THREE.Quaternion();
const _hm = new THREE.Matrix4();
const _hx = v3();
/** turning on past `to` the way it came from `from`, by `k` times as much again */
function turnOn(from: THREE.Quaternion, to: THREE.Quaternion, k: number, out: THREE.Quaternion): THREE.Quaternion {
  out.copy(from).invert().premultiply(to);
  const sign = out.w < 0 ? -1 : 1;
  const half = Math.acos(Math.min(1, out.w * sign));
  const s = half > 1e-6 ? (Math.sin(half * k) / Math.sin(half)) * sign : 0;
  return out.set(out.x * s, out.y * s, out.z * s, Math.cos(half * k)).multiply(to);
}

/** the hand's facing (`_handFore`/`_handPalm`) `t` of the way from one (fingers, palm) to another, turned as one */
function turnHand(fore0: V, palm0: V, fore1: V, palm1: V, t: number): void {
  _hq0.setFromRotationMatrix(_hm.makeBasis(fore0, palm0, _hx.crossVectors(fore0, palm0)));
  _hq1.setFromRotationMatrix(_hm.makeBasis(fore1, palm1, _hx.crossVectors(fore1, palm1)));
  _hq0.slerp(_hq1, t);
  _handFore.set(1, 0, 0).applyQuaternion(_hq0);
  _handPalm.set(0, 1, 0).applyQuaternion(_hq0);
}
const _up = v3(0, 1, 0);
const _q = new THREE.Quaternion();
const _cq1 = new THREE.Quaternion();
const _cq2 = new THREE.Quaternion();
const _cq3 = new THREE.Quaternion();
const _c1 = v3();
const _c2 = v3();
const _c3 = v3();
const _c4 = v3();
const _armLine = v3();
const _pq = new THREE.Quaternion();
const _e = new THREE.Euler();
