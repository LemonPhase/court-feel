import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, BLOCK, CHARACTER, COURT, PLAYER, SIM } from '../src/config';
import { Athlete } from '../src/game/athlete';
import { AthleteView } from '../src/character/athleteView';
import { FINGER_END, FINGERS } from '../src/character/hand';
import { makeKit } from '../src/character/kits';
import { buildRig, type BoneName } from '../src/character/rig';
import { BOARD_H, BOARD_X } from '../src/physics/ball';
import { blockPose } from '../src/game/blockHands';
import { depth, handCapsules } from './hands';

const DT = 1 / SIM.hz;

/** an athlete in the air at `z` metres from the net (home side), with the view posed every step */
function airborne(z: number): { a: Athlete; v: AthleteView; t: number; step: () => void } {
  const a = new Athlete('OH', 1);
  a.place(0, z, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const s = { a, v, t: 0, step: () => {} };
  s.step = () => {
    s.t += DT;
    a.step(DT, s.t);
    a.interpolate(1);
    v.update(DT, s.t);
  };
  a.jumpPress();
  while (a.state !== 'air' && s.t < 2) s.step();
  return s;
}

/** start a full swing that meets the ball at the hitter's ideal contact point `lead` seconds from now */
function swing(s: ReturnType<typeof airborne>, lead: number) {
  const act = s.a.startAction('swing', s.t);
  act.contactT = s.t + lead;
  act.charge = 1;
  act.aim.set(0, -0.35, -1).normalize();
  while (s.t < act.contactT - 1e-9) {
    s.a.idealContact(act.contactPoint);
    s.a.ballPos = act.contactPoint;
    s.a.lookAt.copy(act.contactPoint);
    s.step();
  }
  act.resolved = true;
  return act;
}

const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

describe('the athlete model', () => {
  it('is one surface that faces outwards (a body is seen from outside, not through its far side)', () => {
    const g = buildRig(1.9, makeKit(0, false, 1)).mesh.geometry;
    const p = g.attributes.position.array;
    const ix = g.index!.array;
    let vol = 0;
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3];
      vol +=
        p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
        p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    // a 1.9 m athlete displaces something like 60 to 110 litres (parts overlap, so this is loose)
    expect(vol / 6).toBeGreaterThan(0.04);
    expect(vol / 6).toBeLessThan(0.14);
  });

  it('is never drawn wider than the sphere it is left out of the picture by: no hand goes missing at the edge', () => {
    for (const H of [1.5, 1.9, 2.2]) {
      const { mesh, bones } = buildRig(H, makeKit(0, false, 1));
      // (joints only turn: a point is never further from the hips than all the bones on the way to it, laid end to end)
      const chain = (b: THREE.Object3D): number => (b === bones.hips ? 0 : b.position.length() + chain(b.parent!));
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const [p, at] = [new THREE.Vector3(), mesh.skeleton.bones.map(world)];
      const far = mesh.skeleton.bones.map(chain);
      let most = 0;
      for (let i = 0; i < position.count; i++)
        for (let k = 0; k < 4; k++) {
          const b = skinIndex.getComponent(i, k);
          if (skinWeight.getComponent(i, k) > 0) most = Math.max(most, far[b] + p.fromBufferAttribute(position, i).distanceTo(at[b]));
        }
      expect(most).toBeLessThan(mesh.boundingSphere!.radius);
      expect(most).toBeGreaterThan(0.85 * mesh.boundingSphere!.radius);
      // (its first picture has it in, wherever it is)
      expect(mesh.frustumCulled).toBe(false);
      // and the sphere goes where the hips go
      bones.hips.position.y += 1;
      expect(mesh.boundingSphere!.center.y).toBe(bones.hips.position.y);
    }
  });

  it('a body is left out of the picture only once it has been drawn: none is made ready in the middle of a rally', () => {
    const a = new Athlete('OH', 1);
    const v = new AthleteView(a, makeKit(0, false, 1));
    v.update(DT, 0);
    expect(v.rig.mesh.frustumCulled).toBe(false);
    (v.rig.mesh.onAfterRender as () => void)();
    v.update(DT, DT);
    expect(v.rig.mesh.frustumCulled).toBe(true);
  });

  it('your body seen from inside is built of the one seen from outside: nothing is sculpted again in the middle of a rally', () => {
    const a = buildRig(1.9, makeKit(0, false, 1));
    const b = buildRig(1.9, makeKit(0, false, 1), undefined, a);
    expect(b.mesh.geometry).toBe(a.mesh.geometry);
    expect(b.atlas).toBe(a.atlas);
    // (each moves, and fades, on its own)
    expect(b.mesh.skeleton).not.toBe(a.mesh.skeleton);
    expect(b.material).not.toBe(a.material);
    b.bones.hips.position.y += 1;
    expect(a.mesh.boundingSphere!.center.y).not.toBe(b.mesh.boundingSphere!.center.y);
  });
});

describe('the spike, as the body shows it', () => {
  it('the palm is on the ball at contact, not inside it and not short of it', () => {
    const s = airborne(1.2);
    const act = swing(s, 0.12);
    const d = s.v.rig.dims;
    const B = s.v.rig.bones;
    // the palm's centre: up the hand from the wrist
    const wrist = world(B.handR);
    const knuckles = world(B.fingersR);
    const palm = wrist.clone().addScaledVector(knuckles.clone().sub(wrist).normalize(), d.palm);
    const gap = palm.distanceTo(act.contactPoint) - BALL.radius;
    // the palm's surface is half a hand's thickness from its centre plane
    expect(gap).toBeGreaterThan(d.palmThick - 0.02);
    expect(gap).toBeLessThan(d.palmThick + 0.02);
  });

  it('the fingers are spread over the ball at contact, each one lying on it from knuckle to tip', () => {
    const s = airborne(1.2);
    const act = swing(s, 0.12);
    const B = s.v.rig.bones;
    const H = s.a.height;
    const tips: THREE.Vector3[] = [];
    for (const f of FINGERS) {
      const mid = world(B[`${f.name}TipR`]);
      const tip = B[`${f.name}EndR`].localToWorld(new THREE.Vector3(0, -f.len * (1 - FINGER_END) * H, 0));
      tips.push(tip);
      // the middle of the finger is one finger's radius from the ball's surface when it rests on it
      for (const p of [mid, tip]) {
        const off = p.distanceTo(act.contactPoint) - BALL.radius - f.r * H;
        expect(off).toBeGreaterThan(-0.004);
        expect(off).toBeLessThan(0.008);
      }
    }
    // spread: the index and little fingertips are further apart than their knuckles
    const knuckles = world(B.indexR).distanceTo(world(B.littleR));
    expect(tips[0].distanceTo(tips[3])).toBeGreaterThan(knuckles + 0.02);
  });

  it('the arm comes through and lets go: by the landing the trunk has opened up again', () => {
    const s = airborne(1.2);
    const act = swing(s, 0.12);
    const B = s.v.rig.bones;
    let deepest = 0;
    while (s.a.state === 'air' && s.t < act.contactT + 1) {
      s.step();
      deepest = Math.min(deepest, B.spine.rotation.x + B.chest.rotation.x);
    }
    const atLanding = B.spine.rotation.x + B.chest.rotation.x;
    // a full swing folds the body over the ball...
    expect(deepest).toBeLessThan(-0.45);
    // ...and it is not still folded when the feet come down
    expect(atLanding).toBeGreaterThan(deepest + 0.2);
    // the hitting hand has come down past the shoulder
    expect(world(B.handR).y).toBeLessThan(world(B.upperArmR).y);
  });

  it('a hitter tight to the net keeps hand and fingers on their own side below the tape', () => {
    const s = airborne(0.3);
    const act = swing(s, 0.12);
    const B = s.v.rig.bones;
    const d = s.v.rig.dims;
    let checked = 0;
    for (let i = 0; i < SIM.hz * 0.9; i++) {
      s.step();
      const wrist = world(B.handR);
      const knuckles = world(B.fingersR);
      const tip = wrist.clone().addScaledVector(knuckles.clone().sub(wrist).normalize(), d.hand);
      for (const p of [wrist, knuckles, tip]) {
        if (p.y >= COURT.netHeightMen) continue;
        checked++;
        expect(p.z).toBeGreaterThan(0);
      }
    }
    expect(act.resolved).toBe(true);
    expect(checked).toBeGreaterThan(30);
  });

  it('the feet reach for the floor: they are nearly down when the body lands', () => {
    const s = airborne(1.2);
    swing(s, 0.12);
    let last = 0;
    while (s.a.state === 'air' && s.t < 3) {
      last = Math.min(world(s.v.rig.bones.footL).y, world(s.v.rig.bones.footR).y);
      s.step();
    }
    // ankle height standing is about 7 cm: the last airborne frame has the feet within 10 cm of that
    expect(last).toBeLessThan(s.v.rig.dims.ankleY + 0.1);
    expect(PLAYER.loadMax).toBeGreaterThan(0);
  });
});

/** an athlete standing at `z` metres from the net (home side, facing it), with the view posed every step */
function standing(z: number) {
  const a = new Athlete('OH', 1);
  a.place(0, z, 0);
  const v = new AthleteView(a, makeKit(0, false, 1));
  const s = { a, v, t: 0, step: () => {} };
  s.step = () => {
    s.t += DT;
    a.step(DT, s.t);
    a.interpolate(1);
    v.update(DT, s.t);
  };
  for (let i = 0; i < 20; i++) s.step();
  return s;
}

describe('the jump, as the body shows it', () => {
  it('a blocker loading at the net keeps knees and toes behind the centre line', () => {
    // as close as the game lets you stand
    const s = standing(0.22);
    const B = s.v.rig.bones;
    const d = s.v.rig.dims;
    s.a.jumpPress();
    let frames = 0;
    while (s.t < 1.2) {
      s.step();
      frames++;
      for (const side of ['L', 'R'] as const) {
        // the kneecap and its pad are about 8 cm in front of the middle of the knee
        expect(world(B[`shin${side}`]).z).toBeGreaterThan(0.08);
        // facing the net, the toes are a foot's length in front of the ankle
        expect(world(B[`foot${side}`]).z - (d.footLen - d.heel)).toBeGreaterThan(0);
      }
    }
    expect(frames).toBeGreaterThan(100);
  });

  it('the arms go back on the plant of an approach and are overhead as the hitter leaves the floor', () => {
    const s = standing(4);
    // a run-up at the net
    for (let i = 0; i < SIM.hz * 0.7; i++) {
      s.a.cmd.moveZ = -1;
      s.a.cmd.sprint = true;
      s.step();
    }
    expect(s.a.speed).toBeGreaterThan(3);
    s.a.jumpPress();
    const B = s.v.rig.bones;
    let behind = 0;
    while (s.a.state === 'load') {
      s.step();
      // behind the hips (the hitter faces -z, so behind is +z) and below the shoulders
      if (world(B.handL).z > world(B.hips).z + 0.1 && world(B.handR).z > world(B.hips).z + 0.1 && world(B.handR).y < world(B.upperArmR).y)
        behind++;
    }
    // both hands are back there for a good part of the plant
    expect(behind).toBeGreaterThan(SIM.hz * 0.06);
    // 0.15 s into the air both hands are above the head: the swing carried on up
    for (let i = 0; i < SIM.hz * 0.15; i++) s.step();
    expect(s.a.state).toBe('air');
    expect(world(B.handL).y).toBeGreaterThan(world(B.head).y);
    expect(world(B.handR).y).toBeGreaterThan(world(B.head).y);
  });
});

describe('the touch, as the arms show it', () => {
  it("a setter's hands are at the ball before it gets there (the ball drops into them)", () => {
    const s = standing(2);
    const zone = new THREE.Vector3(0, s.a.height + 0.17, 2 - 0.14);
    s.v.setZone = zone;
    const act = s.a.startAction('set', s.t);
    const ball = new THREE.Vector3();
    const vel = new THREE.Vector3();
    const B = s.v.rig.bones;
    const d = s.v.rig.dims;
    // a pass dropping onto the hands at 4 m/s, followed from 0.6 s out
    const palmGap = () => {
      let worst = 0;
      for (const side of ['L', 'R'] as const) {
        const wrist = world(B[`hand${side}`]);
        const palm = wrist.clone().addScaledVector(world(B[`fingers${side}`]).sub(wrist).normalize(), d.palm);
        worst = Math.max(worst, palm.distanceTo(zone) - BALL.radius);
      }
      return worst;
    };
    let early = 1;
    for (let tau = 0.6; tau > 0; tau -= DT) {
      ball.set(zone.x, zone.y + 4 * tau + 0.5 * BALL.gravity * tau * tau, zone.z);
      vel.set(0, -(4 + BALL.gravity * tau), 0);
      s.a.ballPos = ball;
      s.a.ballVel = vel;
      s.a.lookAt.copy(ball);
      s.step();
      if (Math.abs(tau - 0.1) < DT / 2) early = palmGap();
    }
    expect(act.kind).toBe('set');
    // a tenth of a second before the ball arrives the palms are already on where its surface will be
    expect(early).toBeLessThan(0.05);
    expect(palmGap()).toBeLessThan(0.05);
  });

  it('a passing platform does not carry the ball: it stays where it met a hard-driven one', () => {
    const s = standing(5);
    const zone = new THREE.Vector3(0, s.a.height * 0.34, 5 - 0.45);
    s.v.passZone = zone;
    const act = s.a.startAction('pass', s.t);
    const ball = new THREE.Vector3();
    const vel = new THREE.Vector3(0, -6, 16);
    const B = s.v.rig.bones;
    // a serve at 17 m/s, flat and dropping, followed in to the platform
    for (let tau = 0.5; tau > 0; tau -= DT) {
      ball.set(zone.x - vel.x * tau, zone.y - vel.y * tau, zone.z - vel.z * tau);
      s.a.ballPos = ball;
      s.a.ballVel = vel;
      s.a.lookAt.copy(ball);
      s.step();
    }
    const at = world(B.handR);
    // the touch: the ball leaves up and forward at 8 m/s
    act.resolved = true;
    act.contactT = s.t;
    act.contactPoint.copy(zone);
    const out = new THREE.Vector3(0, 6, -5);
    let moved = 0;
    for (let ts = 0; ts < CHARACTER.pass.hold; ts += DT) {
      ball.copy(zone).addScaledVector(out, ts);
      s.a.ballVel = out;
      s.step();
      moved = Math.max(moved, world(B.handR).distanceTo(at));
    }
    // by then the ball is well over a metre away, and the wrists have given a few centimetres at most
    expect(ball.distanceTo(zone)).toBeGreaterThan(1);
    expect(moved).toBeLessThan(0.07);
  });
});

describe('the block, as your body shows it', () => {
  /**
   * You (the drawn body, in first or third person) jumping to block from the Block Drill's spot, the
   * simulation's hands kept on the action every step as the game keeps them; stopped at the top of
   * the press, where the ball is met. `over` (s after the takeoff): the ball was there then, and the block is over
   */
  function blocking(firstPerson: boolean, z = 0.45, yaw = 0, over = Infinity) {
    const a = new Athlete('MB', 1);
    a.isUser = true;
    a.place(0, z, yaw);
    a.lookAt.set(0, 3, -3);
    const v = new AthleteView(a, makeKit(0, false, 1));
    v.setFirstPerson(firstPerson);
    let t = 0;
    const step = () => {
      t += DT;
      a.step(DT, t);
      const act = a.action;
      if (act && act.kind === 'block') {
        if (a.state === 'air' && act.overT < 0 && t > a.takeoffT + over) act.overT = act.pushT = t;
        const pose = blockPose(a, act, t, { netTop: COURT.netHeightMen });
        act.hands = pose.plates.filter((p) => !p.arm);
        act.press = pose.press;
        act.pushed = pose.push;
        act.flap = pose.flap;
      }
      a.interpolate(1);
      v.update(DT, t);
    };
    for (let i = 0; i < 20; i++) step();
    a.startAction('block', t);
    a.jumpPress();
    for (let i = 0; i < 9; i++) step();
    a.jumpRelease();
    let best = 0;
    while (t < 3 && !(a.state === 'air' && a.vel.y < 0)) {
      step();
      best = Math.max(best, a.action?.press ?? 0);
    }
    expect(best).toBeGreaterThan(0.95);
    return { a, v, plates: a.action!.hands!, step };
  }

  it.each([
    ['first person', true],
    ['third person', false],
  ])('each hand is where the simulation has it, its thumb on the inner edge and its fingers spread across it (%s)', (_, fp) => {
    const { v, plates } = blocking(fp);
    for (const plate of plates) {
      // which drawn hand: the one nearer this plate
      const L = handCapsules(v, 'L');
      const R = handCapsules(v, 'R');
      const at = (h: typeof L) => h.find((c) => c.name === 'palm-middle')!.b.distanceTo(new THREE.Vector3(plate.c.x, plate.c.y, plate.c.z));
      const hand = at(L) < at(R) ? L : R;
      const side = hand === L ? 'L' : 'R';
      const w = new THREE.Vector3(plate.w.x, plate.w.y, plate.w.z);
      const u = new THREE.Vector3(plate.u.x, plate.u.y, plate.u.z);
      const c = new THREE.Vector3(plate.c.x, plate.c.y, plate.c.z);
      // the wrist under the middle of the hand as the simulation sizes it before the aim assist spreads it
      const wrist = c
        .clone()
        .addScaledVector(u, -plate.hl)
        .addScaledVector(w, -(plate.hw - BLOCK.handWidth / 2));
      expect(world(v.rig.bones[`hand${side}`]).distanceTo(wrist), `${side} wrist`).toBeLessThan(0.015);
      // across the hand, from the plate's inner (thumb) edge: the drawn hand reaches it, and spreads out over it
      const inner = c.clone().addScaledVector(w, -plate.hw);
      let lo = Infinity;
      let hi = -Infinity;
      for (const cap of hand)
        for (const p of [cap.a, cap.b]) {
          const x = p.clone().sub(inner).dot(w);
          lo = Math.min(lo, x - cap.r);
          hi = Math.max(hi, x + cap.r);
        }
      expect(Math.abs(lo), `${side} thumb edge off the plate's inner edge`).toBeLessThan(0.015);
      expect(Math.abs(hi - BLOCK.handWidth), `${side} little finger off the plate's outer edge`).toBeLessThan(0.01);
      expect(hi - lo, `${side} spread`).toBeGreaterThan(0.85 * BLOCK.handWidth);
    }
  });

  it('the hands are spread as wide as a hand goes, the thumb too', () => {
    const { v } = blocking(false);
    for (const L of ['L', 'R'] as const) {
      const hand = handCapsules(v, L);
      const along = (name: string) => {
        const c = hand.find((k) => k.name === name)!;
        return c.b.clone().sub(c.a);
      };
      const deg = (a: string, b: string) => THREE.MathUtils.radToDeg(along(a).angleTo(along(b)));
      // men's hands spread as far as they go: 54 degrees from the thumb to the index finger, 65 on to the little one
      expect(deg('thumb1', 'index1'), `${L} thumb`).toBeGreaterThan(50);
      expect(deg('thumb1', 'index1'), `${L} thumb`).toBeLessThan(58);
      expect(deg('index1', 'little1'), `${L} fingers`).toBeGreaterThan(65);
    }
  });

  /** how far a part of the drawn body is from the net's plane (m, on its own side) */
  const off = (v: AthleteView, bone: BoneName) => world(v.rig.bones[bone]).z;

  it('pressing, the body is a "<" from the side: the chest and the feet nearer the net than the hips', () => {
    const { v } = blocking(false);
    for (const bone of ['upperArmL', 'upperArmR', 'footL', 'footR'] as const)
      expect(off(v, 'hips') - off(v, bone), bone).toBeGreaterThan(0.18);
    // the legs are straight
    for (const s of ['L', 'R'] as const) {
      const [hip, knee, ankle] = [`thigh${s}`, `shin${s}`, `foot${s}`].map((b) => world(v.rig.bones[b as BoneName]));
      expect(knee.clone().sub(hip).angleTo(ankle.clone().sub(knee)), `${s} knee`).toBeLessThan(0.35);
    }
    // and the head is between the arms, not out in front of them
    expect(Math.abs(off(v, 'head') - off(v, 'upperArmL'))).toBeLessThan(0.08);
  });

  it('no two blocks are the same, but pressing, the legs are straight and swung in toward the net in every one', () => {
    const feet: number[] = [];
    // (each its own player)
    for (let i = 0; i < 16; i++) {
      const { v } = blocking(false);
      for (const s of ['L', 'R'] as const) {
        const [hip, knee, ankle] = [`thigh${s}`, `shin${s}`, `foot${s}`].map((b) => world(v.rig.bones[b as BoneName]));
        expect(knee.clone().sub(hip).angleTo(ankle.clone().sub(knee)), `${s} knee`).toBeLessThan(0.35);
        expect(off(v, 'hips') - ankle.z, `${s} foot`).toBeGreaterThan(0.18);
      }
      feet.push(world(v.rig.bones.footL).distanceTo(world(v.rig.bones.footR)));
    }
    expect(Math.max(...feet) - Math.min(...feet)).toBeGreaterThan(0.05);
  });

  it('the hips are only a little back, and the feet about level, not pointing at the floor', () => {
    const { a, v } = blocking(false);
    expect(off(v, 'hips') - a.pos.z).toBeGreaterThan(0.03);
    expect(off(v, 'hips') - a.pos.z).toBeLessThan(0.07);
    for (const bone of ['footL', 'footR'] as const) {
      const toes = new THREE.Vector3(0, 0, -1).applyQuaternion(v.rig.bones[bone].getWorldQuaternion(new THREE.Quaternion()));
      expect(Math.abs(Math.asin(toes.y)), bone).toBeLessThan(0.3);
    }
  });

  it('when the block is over the hands go down with the wrists, the fingers curling', () => {
    const hand = (v: AthleteView) => {
      const [palm, tip] = ['palm-middle', 'middle2'].map((n) => handCapsules(v, 'L').find((c) => c.name === n)!);
      return { curl: palm.b.clone().sub(palm.a).angleTo(tip.b.clone().sub(tip.a)), up: tip.b.y - world(v.rig.bones.handL).y };
    };
    const held = hand(blocking(false).v);
    const over = hand(blocking(false, 0.45, 0, 0.1).v);
    expect(over.curl).toBeGreaterThan(held.curl + 0.2);
    expect(over.up).toBeLessThan(held.up - 0.05);
  });

  it('the eyes are on the hitter, not on the floor, however far the chest leans', () => {
    const { a, v } = blocking(false);
    const head = v.rig.bones.head;
    const looking = new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    expect(looking.angleTo(a.lookAt.clone().sub(world(head)))).toBeLessThan(0.15);
  });

  it('feet a little off square to the net, the body still folds toward the net and not past it', () => {
    const { v } = blocking(false, 0.45, 0.5);
    expect(off(v, 'hips') - off(v, 'upperArmL')).toBeGreaterThan(0.2);
    expect(Math.abs(world(v.rig.bones.head).x - world(v.rig.bones.hips).x)).toBeLessThan(0.1);
  });

  it.each([0.25, 0.45, 0.8])('blocking %s m off the net, no part of the body goes through it', (z) => {
    const { a, v, step } = blocking(false, z);
    for (let i = 0; i < 400 && a.state !== 'ground'; i++) {
      for (const bone of ['hips', 'spine', 'chest', 'neck', 'head', 'shinL', 'shinR', 'footL', 'footR'] as const)
        expect(off(v, bone), `${bone}, ${a.pos.y.toFixed(2)} m up`).toBeGreaterThan(0.09);
      step();
    }
  });

  it('lands on its feet: the legs are back under the hips before they meet the floor', () => {
    const { a, v, step } = blocking(false);
    while (a.state === 'air') step();
    expect(Math.abs(off(v, 'hips') - off(v, 'footL'))).toBeLessThan(0.15);
    expect(world(v.rig.bones.footL).y).toBeLessThan(0.2);
  });
});

describe('the passing platform, one hand in the other (issue #163)', () => {
  /**
   * An athlete forming the platform, `hand` the hitting hand: waiting for the ball (no ball near), or
   * met by a serve at 17 m/s, flat and dropping, as the platform test above does
   */
  function platform(hand: 1 | -1, ball: boolean) {
    const s = standing(5);
    s.a.hand = hand;
    const act = s.a.startAction('pass', s.t);
    if (!ball) {
      for (let i = 0; i < 30; i++) s.step();
      return s.v;
    }
    const zone = new THREE.Vector3(0, s.a.height * 0.34, 5 - 0.45);
    s.v.passZone = zone;
    const at = new THREE.Vector3();
    const vel = new THREE.Vector3(0, -6, 16);
    for (let tau = 0.5; tau > 0; tau -= DT) {
      at.set(zone.x - vel.x * tau, zone.y - vel.y * tau, zone.z - vel.z * tau);
      s.a.ballPos = at;
      s.a.ballVel = vel;
      s.a.lookAt.copy(at);
      s.step();
    }
    act.resolved = true;
    act.contactT = s.t;
    act.contactPoint.copy(zone);
    s.step();
    return s.v;
  }
  const cases = [
    { hand: 1, ball: false },
    { hand: 1, ball: true },
    { hand: -1, ball: false },
    { hand: -1, ball: true },
  ] as const;
  const name = (c: (typeof cases)[number]) => `${c.hand > 0 ? 'right' : 'left'}-handed, ${c.ball ? 'at the touch' : 'waiting'}`;

  it.each(cases.map((c) => [name(c), c] as const))('no finger goes through the other hand (%s)', (_, c) => {
    const v = platform(c.hand, c.ball);
    const L = handCapsules(v, 'L');
    const R = handCapsules(v, 'R');
    // hands pressed together give a little: a few millimetres where a palm closes on a fist
    let worst = -Infinity;
    let where = '';
    for (const x of L)
      for (const y of R) {
        const d = depth(x, y);
        if (d > worst) [worst, where] = [d, `left ${x.name} in right ${y.name}`];
      }
    expect(worst, where).toBeLessThan(0.006);
    // and no thumb lies in its own fingers
    for (const hand of [L, R])
      for (const t of hand.filter((x) => x.name.startsWith('thumb')))
        for (const f of hand.filter((x) => /^(index|middle|ring|little)/.test(x.name)))
          expect(depth(t, f), `${t.name} in ${f.name}`).toBeLessThan(0.006);
  });

  it.each(cases.map((c) => [name(c), c] as const))(
    'the thumbs lie side by side, parallel and even, pointing along the platform (%s)',
    (_, c) => {
      const v = platform(c.hand, c.ball);
      const L = handCapsules(v, 'L');
      const R = handCapsules(v, 'R');
      const tl = L.find((x) => x.name === 'thumb2')!;
      const tr = R.find((x) => x.name === 'thumb2')!;
      // touching, or a few millimetres apart
      expect(depth(tl, tr)).toBeGreaterThan(-0.004);
      // parallel
      const dl = tl.b.clone().sub(tl.a).normalize();
      const dr = tr.b.clone().sub(tr.a).normalize();
      expect(dl.angleTo(dr)).toBeLessThan(0.15);
      // the tips even (as far as the other hand's place round the fist lets them)
      const fist = (c.hand > 0 ? R : L).find((x) => x.name === 'palm-middle')!;
      const along = fist.b.clone().sub(fist.a).normalize();
      expect(Math.abs(tl.b.clone().sub(tr.b).dot(along))).toBeLessThan(0.02);
      // and along the hands, not across them
      expect(dl.angleTo(along)).toBeLessThan(0.2);
      expect(dr.angleTo(along)).toBeLessThan(0.2);
    },
  );

  it.each(cases.map((c) => [name(c), c] as const))(
    'the other hand wraps the fist: its fingers close on it, not on the air (%s)',
    (_, c) => {
      const v = platform(c.hand, c.ball);
      const fist = handCapsules(v, c.hand > 0 ? 'R' : 'L');
      const wrap = handCapsules(v, c.hand > 0 ? 'L' : 'R');
      for (const n of ['index2', 'middle2', 'ring2']) {
        // (past its middle joint: the last two bones of it)
        const f = wrap.filter((x) => x.name === n || x.name === n.replace('2', '3'));
        expect(Math.max(...f.flatMap((z) => fist.map((y) => depth(z, y)))), n).toBeGreaterThan(-0.005);
      }
    },
  );
  /**
   * Step `s` on, and keep the most each step moved the hands against each other (m) and turned either
   * hand (rad). The platform moves both hands together, to the ball and back after it, and turns
   * them with the forearms: what the clasp does is between the two hands.
   */
  function jolts(s: ReturnType<typeof standing>) {
    const B = s.v.rig.bones;
    const wrists = [B.handL, B.handR];
    const apart = () => world(B.handL).sub(world(B.handR));
    const turn = () => wrists.map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
    let was = { apart: apart(), turn: turn() };
    const j = { moved: 0, turned: 0, where: ['', ''], step: (_when: string) => {} };
    j.step = (when: string) => {
      s.step();
      const now = { apart: apart(), turn: turn() };
      const d = now.apart.distanceTo(was.apart);
      if (d > j.moved) [j.moved, j.where[0]] = [d, when];
      now.turn.forEach((q, i) => {
        const r = q.angleTo(was.turn[i]);
        if (r > j.turned) [j.turned, j.where[1]] = [r, `${wrists[i].name} ${when}`];
      });
      was = now;
    };
    return j;
  }
  /** 120 steps a second: one hand closes on the other over several of them, it does not jump there in one */
  const JUMP = 0.04;
  const TURN = 0.15;

  it.each([
    ['right-handed', 1],
    ['left-handed', -1],
  ] as const)('the hands come together and let go smoothly: a platform formed and dropped (%s)', (_, hand) => {
    const s = standing(5);
    s.a.hand = hand;
    const j = jolts(s);
    s.a.startAction('pass', s.t);
    for (let i = 0; i < 0.3 / DT; i++) j.step('as the pass starts');
    s.a.endAction();
    for (let i = 0; i < 0.6 / DT; i++) j.step('as the pass ends');
    expect(j.moved, j.where[0]).toBeLessThan(JUMP);
    expect(j.turned, j.where[1]).toBeLessThan(TURN);
  });

  it.each([
    ['right-handed, an AI', 1, 0.35],
    ['left-handed, you', -1, 0.4],
  ] as const)('the hands stay together through the touch and let go smoothly after it (%s)', (_, hand, end) => {
    // the AI's pass ends 0.35 s after the touch, yours 0.4 s: both before the arms have let go
    const s = standing(5);
    s.a.hand = hand;
    const j = jolts(s);
    const act = s.a.startAction('pass', s.t);
    const zone = new THREE.Vector3(0, s.a.height * 0.34, 5 - 0.45);
    s.v.passZone = zone;
    const at = new THREE.Vector3();
    const vel = new THREE.Vector3(0, -6, 16);
    for (let tau = 0.5; tau > 0; tau -= DT) {
      at.set(zone.x - vel.x * tau, zone.y - vel.y * tau, zone.z - vel.z * tau);
      s.a.ballPos = at;
      s.a.ballVel = vel;
      s.a.lookAt.copy(at);
      j.step('as the pass starts');
    }
    act.resolved = true;
    act.contactT = s.t;
    act.contactPoint.copy(zone);
    s.a.ballPos = null;
    s.a.ballVel = null;
    while (s.t < act.contactT + end) j.step('after the touch');
    s.a.endAction();
    for (let i = 0; i < 0.6 / DT; i++) j.step('as the pass ends');
    // (the platform reaching for the ball, and an AI's arms let go of the touch spot when its pass
    // ends, turn both hands with the forearms: that is the arms', not the clasp's)
    expect(j.moved, j.where[0]).toBeLessThan(JUMP);
  });
});

describe('a body that is not rigid (AI players)', () => {
  /** an AI player standing still for `seconds`: the lowest and highest the hips got */
  const hips = (s: ReturnType<typeof standing>, seconds: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < seconds * SIM.hz; i++) {
      s.step();
      const y = world(s.v.rig.bones.hips).y;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return { lo, hi };
  };

  it('with a ball in play nobody stands flat-footed: lower than between rallies, and bouncing; your own body is left alone', () => {
    const L = CHARACTER.loose;
    const s = standing(6);
    const H = s.a.height;
    hips(s, 2);
    const rest = hips(s, 3);
    s.a.alert = 1;
    for (let i = 0; i < SIM.hz; i++) s.step();
    const ready = hips(s, 3);
    // sitting lower, and moving up and down far more than the breathing does
    expect(rest.hi - ready.hi).toBeGreaterThan(L.readyDrop * H * 0.6);
    expect(ready.hi - ready.lo).toBeGreaterThan(L.bounce * H * 0.4);
    expect(ready.hi - ready.lo).toBeGreaterThan(2 * (rest.hi - rest.lo));

    const you = standing(6);
    you.a.isUser = true;
    hips(you, 2);
    const before = hips(you, 3);
    you.a.alert = 1;
    const after = hips(you, 3);
    expect(after.lo).toBeCloseTo(before.lo, 2);
    expect(after.hi).toBeCloseTo(before.hi, 2);
  });

  it('the trunk leans into the push-off: further forward starting a run than at the same pace a moment later', () => {
    const lean = (s: ReturnType<typeof standing>) => {
      const q = new THREE.Quaternion();
      s.v.rig.bones.chest.getWorldQuaternion(q);
      // how far the chest's up axis tips towards the net (the way they run)
      return -new THREE.Vector3(0, 1, 0).applyQuaternion(q).z;
    };
    /** peak forward lean over the first 0.4 s of a run at the net */
    const peak = (acc: number) => {
      const keep = CHARACTER.loose.accLean;
      CHARACTER.loose.accLean = acc;
      const s = standing(6);
      let most = -Infinity;
      for (let i = 0; i < 0.4 * SIM.hz; i++) {
        s.a.cmd.moveZ = -1;
        s.step();
        most = Math.max(most, lean(s));
      }
      CHARACTER.loose.accLean = keep;
      return most;
    };
    expect(peak(CHARACTER.loose.accLean)).toBeGreaterThan(peak(0) + 0.02);
  });
});

/** a hurdle over the side boards from a sprint that starts `x0` m out (the start sets which leg leads), the view posed every step */
function hurdleRun(x0: number, role: 'OH' | 'L' = 'OH') {
  const a = new Athlete(role, 1);
  a.place(x0, 6, -Math.PI / 2);
  a.openBoard = { x: 10.2, z: 6 };
  a.cmd = { moveX: 1, moveZ: 0, sprint: true, faceYaw: -Math.PI / 2 };
  const v = new AthleteView(a, makeKit(0, false, 1));
  const frames: { st: string; u: number; lead: number; feet: THREE.Vector3[]; knees: THREE.Vector3[]; hips: THREE.Vector3; yaw: number }[] =
    [];
  const B = v.rig.bones;
  let t = 0;
  while (t < 4 && !(frames.length && frames[frames.length - 1].st === 'land' && a.stateT > 0.3)) {
    t += DT;
    a.step(DT, t);
    a.interpolate(1);
    v.update(DT, t);
    frames.push({
      st: a.state,
      u: a.hurdleT > 0 ? a.stateT / a.hurdleT : 0,
      lead: a.hurdleLead,
      feet: [world(B.footL), world(B.footR)],
      knees: [world(B.shinL), world(B.shinR)],
      hips: world(B.hips),
      yaw: a.ryaw,
    });
  }
  return { a, v, frames };
}

describe('over the boards, as the body shows it', () => {
  // half the 0.25 m board: a foot or knee this near the boards' middle is over them
  const BOARD_HALF = 0.125;

  it('both soles and both knees stay above the boards the whole way over, whichever leg leads, for a hitter and a libero', () => {
    const leads = new Set<number>();
    for (const role of ['OH', 'L'] as const)
      for (const x0 of [4, 4.3, 4.6, 4.9, 5.2]) {
        const { v, frames } = hurdleRun(x0, role);
        expect(frames.some((f) => f.st === 'hurdle')).toBe(true);
        const ankle = v.rig.dims.ankleY;
        for (const f of frames) {
          if (f.st !== 'hurdle') continue;
          leads.add(f.lead);
          for (const p of f.feet) if (Math.abs(p.x - BOARD_X) < BOARD_HALF) expect(p.y - ankle).toBeGreaterThanOrEqual(BOARD_H);
          for (const p of f.knees) if (Math.abs(p.x - BOARD_X) < BOARD_HALF) expect(p.y).toBeGreaterThanOrEqual(BOARD_H);
        }
      }
    expect([...leads].sort()).toEqual([-1, 1]);
  });

  it('at the top of the hurdle the lead knee is up in front and the trail knee out to the side', () => {
    const { frames } = hurdleRun(4.6);
    const top = frames.find((f) => f.st === 'hurdle' && f.u >= 0.45)!;
    const fwd = { x: -Math.sin(top.yaw), z: -Math.cos(top.yaw) };
    const right = { x: Math.cos(top.yaw), z: -Math.sin(top.yaw) };
    const leadI = top.lead < 0 ? 0 : 1;
    const along = (p: THREE.Vector3) => (p.x - top.hips.x) * fwd.x + (p.z - top.hips.z) * fwd.z;
    const out = (p: THREE.Vector3, s: number) => s * ((p.x - top.hips.x) * right.x + (p.z - top.hips.z) * right.z);
    const lead = top.knees[leadI];
    const trail = top.knees[1 - leadI];
    // the lead knee well ahead of the hips and up near their height
    expect(along(lead)).toBeGreaterThan(0.2);
    expect(lead.y).toBeGreaterThan(top.hips.y - 0.25);
    // the trail knee turned out: further to its own side than the lead knee is to its own
    expect(out(trail, -top.lead)).toBeGreaterThan(out(lead, top.lead) + 0.1);
  });

  it('the lead foot lands first, under the body; the trail knee comes through high', () => {
    const { frames } = hurdleRun(4.6);
    const i = frames.findIndex((f, k) => k > 0 && f.st === 'land' && frames[k - 1].st === 'hurdle');
    expect(i).toBeGreaterThan(0);
    const last = frames[i - 1];
    const leadI = last.lead < 0 ? 0 : 1;
    expect(last.feet[1 - leadI].y - last.feet[leadI].y).toBeGreaterThan(0.1);
  });
});

// (last in the file: how loosely a body stands goes by its athlete's number, so one made earlier would change the bodies above)
describe('a body out of the picture', () => {
  it('is never drawn wider than the sphere it is left out of the picture by: no hand goes missing at the edge', () => {
    for (const H of [1.5, 1.9, 2.2]) {
      const { mesh, bones } = buildRig(H, makeKit(0, false, 1));
      // (joints only turn: a point is never further from the hips than all the bones on the way to it, laid end to end)
      const chain = (b: THREE.Object3D): number => (b === bones.hips ? 0 : b.position.length() + chain(b.parent!));
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const [p, at] = [new THREE.Vector3(), mesh.skeleton.bones.map(world)];
      const far = mesh.skeleton.bones.map(chain);
      let most = 0;
      for (let i = 0; i < position.count; i++)
        for (let k = 0; k < 4; k++) {
          const b = skinIndex.getComponent(i, k);
          if (skinWeight.getComponent(i, k) > 0) most = Math.max(most, far[b] + p.fromBufferAttribute(position, i).distanceTo(at[b]));
        }
      expect(most).toBeLessThan(mesh.boundingSphere!.radius);
      expect(most).toBeGreaterThan(0.85 * mesh.boundingSphere!.radius);
      // (its first picture has it in, wherever it is)
      expect(mesh.frustumCulled).toBe(false);
      // and the sphere goes where the hips go
      bones.hips.position.y += 1;
      expect(mesh.boundingSphere!.center.y).toBe(bones.hips.position.y);
    }
  });

  it('a body is left out of the picture only once it has been drawn: none is made ready in the middle of a rally', () => {
    const a = new Athlete('OH', 1);
    const v = new AthleteView(a, makeKit(0, false, 1));
    v.update(DT, 0);
    expect(v.rig.mesh.frustumCulled).toBe(false);
    (v.rig.mesh.onAfterRender as () => void)();
    v.update(DT, DT);
    expect(v.rig.mesh.frustumCulled).toBe(true);
  });
});
