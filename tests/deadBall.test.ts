import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BALL, CONTACT, COURT, PLAYER, SIM } from '../src/config';
import { yawFromDir } from '../src/core/mathx';
import { SetterBrain } from '../src/ai/setter';
import type { Athlete } from '../src/game/athlete';
import type { Brain } from '../src/game/brains';
import { idleIntent, type Intent, type UserAction } from '../src/game/intent';
import { SETTER_SPOT } from '../src/game/plays';
import type { Seat } from '../src/game/seat';
import { headlessGame } from './headlessGame';
import { DT, scene, type Scene } from './scene';

// The ball is out of play the moment it touches the floor or the rally is called (FIVB 8.2, 8.3).
// Nothing a player does to it after that is a touch: there is nothing to grade, and the rally is
// not judged a second time. Reported 2026-12-02: a PERFECT on a pass of a ball that had already
// landed, shown beside the point it lost.

const R = BALL.radius;
const FRAME = 1 / 60;
const NOBODY = { athlete: null, kind: 'serve', side: -1 } as const;

/**
 * Play frames as the game does: the player's hands are heard, then the simulation steps twice.
 * `hands` fills in this frame's buttons. A button named in `held` goes down on the first frame it
 * is held and comes up on the first frame it is not.
 */
function play(s: Scene, seat: Seat, seconds: number, held: (f: number) => UserAction[]): void {
  let before: UserAction[] = [];
  for (let f = 0; f < seconds / FRAME; f++) {
    const hands: Intent = idleIntent();
    hands.yaw = seat.intent.yaw;
    const now = held(f);
    hands.held = [...now];
    hands.pressed = now.filter((b) => !before.includes(b));
    hands.released = before.filter((b) => !now.includes(b));
    before = now;
    seat.hear(FRAME, hands);
    s.step(2);
    seat.intent.pressed.length = 0;
    seat.intent.released.length = 0;
  }
}

/** what the player was told of their own play: every grade, a MISS too */
const graded = (s: Scene, a: Athlete): string[] => s.touches.filter((t) => t.ev.athlete === a).map((t) => `${t.ev.kind} ${t.ev.grade}`);

describe('a ball that is down is dead', () => {
  /**
   * A serve lands in, in front of a passer who never moved for it (`short` m short of their
   * platform), and bounces up through it. `press`: when they put the platform out, and hold it:
   * 'on time' for the ball they expected (a quarter of a second before it would have arrived), or
   * 'late', the moment it has landed.
   */
  function landsInFront(press: 'never' | 'on time' | 'late', short = 0.9, speed = 8) {
    const s = scene({ dice: { roll: 0.5 } });
    const { sim } = s;
    const me = s.athlete('L', 1, { x: 0, z: 7 }, { user: true });
    const P = sim.contact.platformPoint(me, new THREE.Vector3());
    const to = { x: P.x, y: R, z: P.z - short };
    const T = (to.z + 6) / speed;
    s.send({ from: { x: 0, y: 3, z: -6 }, to, time: T }, NOBODY);
    // (a ball a scene sends is nobody's touch: the judge is armed by hand, as a drill arms it for a feed)
    sim.judge.arm(sim.ball);
    const onTime = Math.round((T - 0.25) / FRAME);
    play(s, sim.seatOf(me)!, 4, (f) => {
      if (press === 'on time') return f >= onTime ? ['pass'] : [];
      return press === 'late' && s.outcomes.length ? ['pass'] : [];
    });
    return { s, me };
  }

  it('lands in and is called once: the bounce is not a second rally', () => {
    const { s } = landsInFront('never');
    expect(s.outcomes.map((o) => `${o.o.kind} ${o.o.side}`)).toEqual(['in 1']);
    expect(s.sim.ball.dead).toBe(true);
  });

  it('a platform out on time for a ball that drops short of it passes nothing: no PERFECT beside the lost point', () => {
    // the report: the platform was out, the ball landed 0.4 m in front of it, and a step later
    // the game passed the bounce and graded it PERFECT
    for (const short of [0.2, 0.4, 0.6]) {
      const { s, me } = landsInFront('on time', short, 12);
      expect(
        s.outcomes.map((o) => `${o.o.kind} ${o.o.side}`),
        `${short} m short`,
      ).toEqual(['in 1']);
      expect(graded(s, me), `${short} m short`).toEqual([]);
    }
  });

  it('a platform put out for the bounce passes nothing and is graded nothing', () => {
    const { s, me } = landsInFront('late');
    expect(graded(s, me)).toEqual([]);
    // the point was lost when it landed, and stays lost: nothing put the ball back in play
    expect(s.outcomes.map((o) => `${o.o.kind} ${o.o.side}`)).toEqual(['in 1']);
    expect(s.sim.ball.lastTouch?.athlete).toBeNull();
    expect(s.sim.judge.armed).toBe(false);
  });

  it('a swing at a ball already on the floor is no MISS: there was nothing to miss', () => {
    const s = scene();
    const { sim } = s;
    const me = s.athlete('OH', 1, { x: -2, z: 3 }, { user: true });
    s.send({ from: { x: 0, y: 3, z: -6 }, to: { x: 3, y: R, z: 6 }, time: 1 }, NOBODY);
    sim.judge.arm(sim.ball);
    s.run(1.5, () => s.outcomes.length > 0);
    expect(s.outcomes).toHaveLength(1);
    // a tap of the attack button: the arm goes through
    play(s, sim.seatOf(me)!, 1.5, (f) => (f >= 2 && f < 6 ? ['attack'] : []));
    expect(me.action?.kind ?? 'swing').toBe('swing');
    expect(graded(s, me)).toEqual([]);
  });

  it('the next ball launched is in play', () => {
    const { s, me } = landsInFront('never');
    const { sim } = s;
    expect(sim.ball.dead).toBe(true);
    const P = sim.contact.platformPoint(me, new THREE.Vector3());
    s.send({ from: { x: 0, y: 3, z: -6 }, to: { x: P.x, y: P.y, z: P.z }, time: 1.2 }, NOBODY);
    expect(sim.ball.dead).toBe(false);
    const from = s.touches.length;
    play(s, sim.seatOf(me)!, 2, (f) => (f >= 50 ? ['pass'] : []));
    expect(s.touches.slice(from).map((t) => t.ev.kind)).toEqual(['pass']);
  });
});

describe('a dive meets the ball before the floor, or not at all', () => {
  it('arms along the floor under a ball that lands on them dig it: the judge never sees it down', () => {
    // the dive of tests/defenceForms.test.ts, with the judge watching: a ball coming down steeply to
    // the height of a dive's arms (`CONTACT.diveLow`), 2 m from the defender, as the arms get there
    const s = scene({ dice: { roll: 0.5 }, drill: { passTarget: () => ({ x: 1, y: 2.35, z: 0.9, apex: 4 }) } });
    const { sim } = s;
    const me = s.athlete('L', 1, { x: 0, z: 6 });
    const to = { x: -0.9, y: CONTACT.diveLow, z: 6 - 1.85 };
    s.send({ from: { x: 2.5, y: 3.3, z: -0.4 }, to, time: PLAYER.diveDown }, { athlete: null, kind: 'spike', side: -1 });
    sim.judge.arm(sim.ball);
    let dived = false;
    const defender: Brain = {
      athlete: me,
      step: (_dt, g) => {
        if (!dived) {
          dived = true;
          me.dive(yawFromDir(to.x - me.pos.x, to.z - me.pos.z));
          me.startAction('pass', g.simTime);
        }
        if (me.action?.kind === 'pass' && !me.action.resolved) g.contact.tryPass(me, me.action);
      },
    };
    sim.setBrain(me, defender);
    let floor = 0;
    s.run(0.6, () => {
      floor += sim.ball.events.filter((e) => e.kind === 'floor').length;
      return s.touches.length > 0;
    });
    expect(s.touches.map((t) => t.ev.form)).toEqual(['dive']);
    // dug, not picked up off the bounce: the ball never touched the floor, and nothing was called
    expect(floor).toBe(0);
    expect(s.outcomes).toEqual([]);
    expect(sim.ball.dead).toBe(false);
    expect(sim.ball.vel.y).toBeGreaterThan(0);
  });

  it('a float that comes down sooner than it was read to lands on the arms too: dug, not left to drop', () => {
    // a float serve is read where it was heading a moment ago (`BALL.float.read`), not where it is:
    // this one comes down two steps before its prediction says. The dive's arms are along the floor
    // just beyond where it lands, the ball still coming on to them
    const flight = { from: { x: 0, y: 3, z: -9 }, to: { x: 0, y: R, z: 7 }, time: 1.1 };
    const floatScene = () => {
      const s = scene({ dice: { roll: 0.5 }, drill: { passTarget: () => ({ x: 1, y: 2.35, z: 0.9, apex: 4 }) } });
      const v = s.send(flight, { athlete: null, kind: 'serve', side: -1 });
      s.sim.ball.hit(v, { x: 0, y: 0, z: 0 }, 1, s.sim.simTime, 3);
      return s;
    };
    // where and when it really lands, with nobody there
    const alone = floatScene();
    const land = new THREE.Vector3();
    let landT = -1;
    let readT = -1;
    alone.run(2, () => {
      const f = alone.sim.ball.events.find((e) => e.kind === 'floor');
      if (f) [land.x, land.z, landT] = [f.x, f.z, alone.sim.simTime];
      // (when the prediction had it landing, read the step before it did)
      else readT = alone.sim.ball.ensurePrediction(alone.sim.env).landT;
      return !!f;
    });
    expect(landT).toBeGreaterThan(0);
    expect(readT).toBeGreaterThan(landT + DT);
    // where a dive puts its arms, from where it starts, by the time they are down
    const yaw = yawFromDir(-0.9, -1.85);
    const probe = scene();
    const p = probe.athlete('L', 1, { x: 0, z: 6 });
    const from = p.pos.clone();
    p.dive(yaw);
    probe.run(PLAYER.diveDown);
    const arms = probe.sim.contact.platformPoint(p, new THREE.Vector3()).sub(from);

    const s = floatScene();
    const { sim } = s;
    sim.judge.arm(sim.ball);
    const me = s.athlete('L', 1, { x: land.x - arms.x, z: land.z + 0.15 - arms.z });
    let dived = false;
    const defender: Brain = {
      athlete: me,
      step: (_dt, g) => {
        if (!dived && g.simTime >= landT - PLAYER.diveDown - 1e-9) {
          dived = true;
          me.dive(yaw);
          me.startAction('pass', g.simTime);
        }
        if (dived && me.action?.kind === 'pass' && !me.action.resolved) g.contact.tryPass(me, me.action);
      },
    };
    sim.setBrain(me, defender);
    let floor = 0;
    s.run(2, () => {
      floor += sim.ball.events.filter((e) => e.kind === 'floor').length;
      return s.touches.length > 0 || floor > 0;
    });
    expect(s.touches.map((t) => t.ev.form)).toEqual(['dive']);
    expect(floor).toBe(0);
    expect(s.outcomes).toEqual([]);
  });
});

describe('a ball the rally was called on is dead before it lands', () => {
  /**
   * A ball goes straight up from the player's own platform (or hitting hand) into the roof and comes
   * straight back down onto it. Off the roof it is out. `called`: the judge is watching, and calls it
   * there. Not watched, the same ball is still in play, and the same hands play it: the control.
   * `press`: the frames the button is down, counted from the roof.
   */
  function offTheRoof(called: boolean, button: 'pass' | 'attack', press: [number, number]) {
    const s = scene({ dice: { roll: 0.5 } });
    const { sim } = s;
    const me = s.athlete(button === 'pass' ? 'L' : 'OH', 1, { x: 0, z: 6 }, { user: true });
    const P = button === 'pass' ? sim.contact.platformPoint(me, new THREE.Vector3()) : me.idealContact(new THREE.Vector3());
    s.send({ from: { x: P.x, y: P.y, z: P.z }, v: { x: 0, y: 19, z: 0 } }, NOBODY);
    if (called) sim.judge.arm(sim.ball);
    let roof = -1;
    s.run(3, () => {
      if (sim.ball.events.some((e) => e.kind === 'ceiling')) roof = 0;
      return roof === 0;
    });
    expect(roof).toBe(0);
    play(s, sim.seatOf(me)!, 3, (f) => (f >= press[0] && f < press[1] ? [button] : []));
    return { s, me };
  }

  /** how long the ball takes down from the roof to the hands, in frames (measured on the control) */
  function framesDown(button: 'pass' | 'attack'): number {
    const s = scene();
    const { sim } = s;
    const me = s.athlete(button === 'pass' ? 'L' : 'OH', 1, { x: 0, z: 6 });
    const P = button === 'pass' ? sim.contact.platformPoint(me, new THREE.Vector3()) : me.idealContact(new THREE.Vector3());
    s.send({ from: { x: P.x, y: P.y, z: P.z }, v: { x: 0, y: 19, z: 0 } }, NOBODY);
    let roofT = -1;
    s.run(6, () => {
      if (roofT < 0 && sim.ball.events.some((e) => e.kind === 'ceiling')) roofT = sim.simTime;
      return roofT >= 0 && sim.ball.pos.y <= P.y;
    });
    return Math.round((sim.simTime - roofT) / FRAME);
  }

  it('the roof is out (the control: unwatched, the platform under it passes it)', () => {
    const down = framesDown('pass');
    const { s, me } = offTheRoof(false, 'pass', [down - 20, down + 60]);
    expect(s.outcomes).toHaveLength(0);
    expect(graded(s, me)).toHaveLength(1);
    expect(graded(s, me)[0]).toMatch(/^(pass|dig) /);
  });

  it('called out off the roof, the same platform under it passes nothing', () => {
    const down = framesDown('pass');
    const { s, me } = offTheRoof(true, 'pass', [down - 20, down + 60]);
    expect(s.outcomes[0].o.kind).toBe('out');
    expect(graded(s, me)).toEqual([]);
    expect(s.sim.ball.lastTouch?.athlete).toBeNull();
    // it is called once: where it then lands is no second call
    expect(s.outcomes).toHaveLength(1);
  });

  /** the frames from the roof at which a tap of the attack button meets the ball in the control */
  function tapsThatHit(): number[] {
    const down = framesDown('attack');
    const hit: number[] = [];
    for (let f = down - 40; f <= down + 4; f += 2) {
      const { s, me } = offTheRoof(false, 'attack', [f, f + 4]);
      if (s.touches.some((t) => t.ev.athlete === me && t.ev.grade !== 'Miss')) hit.push(f);
    }
    return hit;
  }

  it('called out off the roof, no swing meets it and none is graded, not even a MISS', () => {
    const taps = tapsThatHit();
    // (the control: unwatched, these swings do hit it)
    expect(taps.length).toBeGreaterThan(0);
    for (const f of taps) {
      const { s, me } = offTheRoof(true, 'attack', [f, f + 4]);
      expect(graded(s, me), `a tap ${f} frames after the roof`).toEqual([]);
      expect(s.sim.ball.lastTouch?.athlete, `a tap ${f} frames after the roof`).toBeNull();
    }
  });
});

describe('after the whistle', () => {
  /**
   * A pass comes down onto the player's setter, who puts their hands up for it and pushes it out.
   * `whistle`: when the referee calls the rally (a fault a drill calls: four touches, a lift):
   * with the ball still in the air on its way down, or with it already in the hands.
   */
  function setIt(whistle: 'never' | 'in the air' | 'in the hands') {
    const s = scene({ seed: 3, drill: { canServe: () => false } });
    const { sim } = s;
    const cs = sim.contact;
    const me = s.athlete('S', 1, { x: 1.1, z: 0.65, yaw: Math.PI / 2 }, { user: true });
    const P = cs.handsPoint(me, new THREE.Vector3());
    const v = s.send(
      { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: P.x, y: P.y, z: P.z }, apex: 4.4 },
      { athlete: null, kind: 'pass', side: 1 },
    );
    expect(v.y).toBeGreaterThan(0);
    if (whistle === 'in the air') sim.ball.callDead(sim.simTime);
    // the right button, down half a second before the ball arrives and let go as it does
    let arrive = -1;
    for (let t = 0; t < 3 && arrive < 0; t += DT) {
      const p = sim.ball.ensurePrediction(sim.env).posAt(sim.simTime + t, { x: 0, y: 0, z: 0 });
      if (t > 0.3 && p.y <= P.y) arrive = Math.round(t / FRAME);
    }
    let held = false;
    play(s, sim.seatOf(me)!, 3, (f) => {
      if (me.action?.kind === 'set' && me.action.absorbing && !held) {
        held = true;
        if (whistle === 'in the hands') sim.ball.callDead(sim.simTime);
      }
      return f >= arrive - 30 && f < arrive + 9 ? ['block'] : [];
    });
    return { s, me, held };
  }

  it('the hands set a ball in play (the control)', () => {
    const { s, me, held } = setIt('never');
    expect(held).toBe(true);
    expect(graded(s, me)).toHaveLength(1);
    expect(graded(s, me)[0]).toMatch(/^set /);
  });

  it('the hands set nothing once the rally is called', () => {
    const { s, me } = setIt('in the air');
    expect(graded(s, me)).toEqual([]);
    expect(s.sim.ball.lastTouch?.kind).toBe('pass');
  });

  it('a ball already in the hands when the rally is called is let go, not set', () => {
    const { s, me, held } = setIt('in the hands');
    expect(held).toBe(true);
    expect(graded(s, me)).toEqual([]);
    expect(s.sim.ball.lastTouch?.kind).toBe('pass');
  });

  /** a pass comes down onto an AI setter's hands: it sets it itself, without the contact system (`SetterBrain`) */
  function aiSetsIt(whistle: boolean) {
    const set: string[] = [];
    const s = scene({ seed: 5, hooks: { aiContact: (_a, kind) => set.push(kind) } });
    const { sim } = s;
    const a = s.athlete('S', 1, { x: SETTER_SPOT.x, z: SETTER_SPOT.z, yaw: Math.PI / 2 });
    const brain = new SetterBrain(a, SETTER_SPOT, Math.PI / 2);
    brain.call = () => ({ target: new THREE.Vector3(-4, 3.2, 1), apex: 4.85, hitter: null });
    sim.setBrain(a, brain);
    const P = sim.contact.handsPoint(a, new THREE.Vector3());
    s.send({ from: { x: -1, y: 0.85, z: 6.4 }, to: { x: P.x, y: P.y, z: P.z }, apex: 4.4 }, { athlete: null, kind: 'pass', side: 1 });
    if (whistle) sim.ball.callDead(sim.simTime);
    s.run(3);
    return { s, set };
  }

  it('an AI setter sets a pass in play (the control)', () => {
    const { s, set } = aiSetsIt(false);
    expect(set).toEqual(['set']);
    expect(s.sim.ball.lastTouch?.kind).toBe('set');
  });

  it('an AI setter sets nothing once the rally is called', () => {
    const { s, set } = aiSetsIt(true);
    expect(set).toEqual([]);
    expect(s.sim.ball.lastTouch?.kind).toBe('pass');
  });

  /**
   * Their ball comes over the tape into the hands of a blocker standing at the net with the hands
   * up (the brain asks for the block every step, as an AI blocker's does).
   */
  function blockIt(whistle: boolean) {
    const s = scene({ dice: { roll: 0.5 } });
    const { sim } = s;
    const me = s.athlete('MB', 1, { x: 0, z: 0.35 });
    const hands: Brain = {
      athlete: me,
      step: (_dt, g) => {
        if (!me.action) me.startAction('block', g.simTime);
        if (me.action?.kind === 'block' && !me.action.resolved) g.contact.tryBlock(me, me.action);
      },
    };
    sim.setBrain(me, hands);
    const y = COURT.netHeightMen + 0.2;
    s.send({ from: { x: 0, y, z: -3 }, v: { x: 0, y: 1.5, z: 12 } }, { athlete: null, kind: 'spike', side: -1 });
    if (whistle) sim.ball.callDead(sim.simTime);
    s.run(1.5);
    return { s, me };
  }

  it('hands over the net block a ball in play (the control)', () => {
    const { s, me } = blockIt(false);
    expect(graded(s, me).length).toBeGreaterThan(0);
    expect(graded(s, me)[0]).toMatch(/^block /);
  });

  it('hands over the net block nothing once the rally is called', () => {
    const { s, me } = blockIt(true);
    expect(graded(s, me)).toEqual([]);
    expect(s.sim.ball.lastTouch?.kind).toBe('spike');
  });
});

describe('the drills', () => {
  it('Mini Rally: from the end of every point to the next serve, the ball on the court is dead', () => {
    const g = headlessGame('rally', 'OH');
    const { sim, mode } = g;
    let points = 0;
    let over = false;
    let checked = 0;
    for (let f = 0; f < 60 * 240 && points < 6; f++) {
      g.frame(undefined, () => {
        const said = g.said.filter((l) => l.startsWith('banner POINT')).length;
        if (said > points) {
          points = said;
          over = true;
        }
        // (the point is over until the drill takes the ball off the court for the next serve)
        if (!sim.ball.active) over = false;
        if (over) {
          checked++;
          expect(sim.ball.dead, `after point ${points}, at ${sim.simTime.toFixed(3)} s`).toBe(true);
        }
      });
    }
    expect(points).toBe(6);
    expect(checked).toBeGreaterThan(SIM.hz);
    expect(mode.ballDead()).toBeTypeOf('boolean');
  });

  it('Receive: after an ace nothing the passer does is a pass (no grade, no rating of a pass)', () => {
    const g = headlessGame('receive', 'L');
    const { sim, seat } = g;
    const me = seat.athlete;
    let aceAt = -1;
    for (let f = 0; f < 60 * 12; f++) {
      const hands = idleIntent();
      hands.yaw = seat.intent.yaw;
      if (aceAt < 0 && g.outcomes.length) aceAt = f;
      if (aceAt >= 0) {
        // the platform is out and held, and their feet are slid to where the bounce comes up
        // through it, every frame: no passer could be better placed for a ball that is already down
        if (f === aceAt) hands.pressed.push('pass');
        hands.held.push('pass');
        const P = sim.contact.platformPoint(me, new THREE.Vector3());
        if (sim.ball.active) {
          me.pos.x += sim.ball.pos.x - P.x;
          me.pos.z += sim.ball.pos.z - P.z;
        }
      }
      g.frame(hands);
      if (aceAt >= 0 && f > aceAt + 150) break;
    }
    expect(aceAt).toBeGreaterThan(0);
    expect(g.said.filter((l) => l.startsWith('banner'))).toEqual(['banner ACE bad']);
    expect(g.touches.filter((t) => t.includes(' LH '))).toEqual([]);
    expect(g.outcomes).toHaveLength(1);
  });
});
