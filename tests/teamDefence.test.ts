import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AI, BALL, COURT, MATCH, PLAYER, SERVE_KINDS, SIM, type AiTuning, type PositionId, type ServeKind } from '../src/config';
import { tuningFor } from '../src/core/level';
import { wrapAngle, yawFromDir } from '../src/core/mathx';
import type { Athlete } from '../src/game/athlete';
import type { Touch, TouchKind } from '../src/game/ballEntity';
import type { DigFall } from '../src/game/digForm';
import { idleIntent } from '../src/game/intent';
import type { MiniRally } from '../src/game/modes/miniRally';
import { LANES, laneFor, SETTER_SPOT, setterTouchY } from '../src/game/plays';
import { Rotation } from '../src/game/rotation';
import { makeBall, stepBall, type V3 } from '../src/physics/ball';
import { solveApex } from '../src/physics/solve';
import { ServerBrain } from '../src/ai/server';
import { SetterBrain } from '../src/ai/setter';
import { digsIt, SLOTS, type Slot, type TeamAI } from '../src/ai/team';
import { headlessGame } from './headlessGame';
import { DT, scene, type Formation } from './scene';

// (the book spots: each player's own habit, a little off them every rally, is tested on its own)
AI.sit.personal = 0;
const D = AI.defence;
const W = COURT.halfWidth;

/**
 * An all-AI home team (+z) in a real simulation: six brains, the ball, the clock and the dice.
 * `you`: a player has that slot (a seat, and hands that do nothing). `seed`: the dice (3 when not
 * given). `away`: a real team across the net too (`theirs` is then its outside), with a player in
 * that slot if one is named.
 */
function homeTeam(o: { you?: Slot; seed?: number; away?: { you?: Slot } } = {}) {
  // no touches: nobody's pass, set or block meets the ball, so what is read here is what the players
  // read and where they go, with the ball never played
  const s = scene({ seed: o.seed ?? 3, touches: 'none' });
  const { sim } = s;
  const ball = sim.ball;
  const team = s.team(1, { user: o.you });
  const away = o.away ? s.team(-1, { user: o.away.you }) : null;
  /** one of theirs, who plays their touches: their outside, where its approach starts */
  const theirs = away ? away.players.get('OH1')! : s.athlete('OH', -1, { x: laneFor('OH', -1).sx, z: laneFor('OH', -1).sz });
  /** a team (ours when not given) in a formation, its player on their book spot too */
  const place = (form: Formation, of = team) => s.place(of, form);
  /** a touch: the ball leaves `from` for `to` with this apex */
  const touch = (kind: TouchKind, side: 1 | -1, from: V3, to: V3, apex: number, athlete: Athlete | null = theirs) => {
    s.send({ from, to, apex }, { athlete, kind, side });
  };
  /** the ball at `p` moving at `v`, just played by `athlete` */
  const put = (p: V3, v: V3, athlete: Athlete | null, kind: TouchKind = 'pass', side: 1 | -1 = 1) => {
    s.send({ from: p, v }, { athlete, kind, side });
  };
  /** a hard spike from `from` straight at `to` (ball centre on the floor) at `speed` m/s */
  const spike = (from: V3, to: V3, speed: number) => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const flat = Math.hypot(dx, dz);
    const t = flat / speed;
    // (solved with no drag, as these tests always sent it: the ball they were written against. It is sent as a velocity)
    const vy = (to.y - from.y + 0.5 * BALL.gravity * t * t) / t;
    s.send({ from, v: { x: dx / t, y: vy, z: dz / t } }, { athlete: theirs, kind: 'spike', side: -1 });
  };
  /** play for `seconds`, calling `each` after every step */
  const run = (seconds: number, each?: () => void) => {
    s.run(seconds, () => {
      each?.();
      return false;
    });
  };
  const brain = (slot: Slot) => team.brains.get(team.players.get(slot)!)!;
  /**
   * Play for up to `seconds` with this player sent to the ball (`job`), or until `until` is true
   * after a step. The coordinator hands out the jobs at the end of every step, to whoever it would
   * send: this player is given theirs again after each. Returns whether `until` became true.
   */
  const sent = (slot: Slot, job: 'receive' | 'free' | 'set', seconds: number, until: () => boolean) => {
    const b = brain(slot);
    b.job = job;
    return s.run(seconds, () => {
      b.job = job;
      return until();
    });
  };
  return { s, team, away, ball, touch, put, spike, run, brain, sent, theirs, place };
}

/** a whole Mini Rally with nobody watching, you in `pos`: the drill itself says where a ball that is only kept up goes */
function miniRally(pos: PositionId) {
  const h = headlessGame('rally', pos, 3);
  return { sim: h.sim, rally: h.mode as MiniRally };
}

/**
 * their set is for their outside, a hitter we have seen hit line every time: our pin blocker takes
 * the line (`pinShade`), the libero digs cross outside the block's shadow
 */
function lineHitter(t: ReturnType<typeof homeTeam>) {
  t.team.theirSetFor = () => t.theirs;
  t.team.scout.cross.set(t.theirs, 0);
}

/** their setter sets their outside high (our right) */
/**
 * Their hitter on its way in: running at the net faster than `AI.freeRead.run`, so the set is
 * attacked and not read as a free ball (#133). The hitter in these tests has no brain of its own:
 * it is kept on the run, its last steps never reaching the net, whenever the set comes down.
 */
function approaching(t: ReturnType<typeof homeTeam>) {
  const h = t.theirs;
  if (h.airborne) return;
  const lane = laneFor('OH', -1);
  if (Math.abs(h.pos.z) < Math.abs(lane.z) + 1) h.pos.z = lane.sz;
  h.vel.z = -(AI.freeRead.run + 1) * h.side;
}

/** the height of a pass's contact: where the ball meets the forearms (m) */
const BALL_AT_PASS = 1.0;

function setOutside(t: ReturnType<typeof homeTeam>) {
  const lane = laneFor('OH', -1);
  t.touch('set', -1, { x: -SETTER_SPOT.x, y: 2.6, z: -SETTER_SPOT.z }, { x: lane.x, y: 3.25, z: lane.z }, 3.25 + lane.apexAbove);
}

describe('the defence reads their set (Mini Rally, perimeter)', () => {
  it('a defender holds its base until it has read the set, then reads to its spot', () => {
    const t = homeTeam();
    setOutside(t);
    t.run(0.1);
    const S = t.brain('S');
    expect(S.job).toBe('base');
    expect(S.spot).toEqual(t.team.formSpot('defense', 'S'));
    expect(t.brain('OH1').job).toBe('block');
    t.run(0.6);
    // the setter at right back digs the line; the libero at left back digs cross; the back-row outside plays middle back
    expect(S.spot.x).toBeCloseTo(W - D.lineIn, 1);
    expect(S.spot.z).toBeCloseTo(D.digDepth, 1);
    expect(t.brain('L').spot.x).toBeLessThan(0);
    expect(t.brain('L').spot.z).toBeCloseTo(D.digDepth, 1);
    expect(t.brain('OH2').spot.z).toBeCloseTo(D.middleBack, 1);
    // the off-blocker leaves the net; the pin blocker stays to block
    expect(t.brain('OH1').job).toBe('base');
    expect(t.brain('OH1').spot.x).toBeCloseTo(-(W - D.offIn), 1);
    expect(t.brain('OH1').spot.z).toBeCloseTo(D.offOff, 1);
    expect(t.brain('OPP').job).toBe('block');
  });

  it('the off-blocker peels off the net quickly, facing the ball, never its back to it, covers most of the way to its read spot, and lands a split step on the contact, stopping (MatusGib, 2026-12-06)', () => {
    const t = homeTeam();
    const oh1 = t.team.players.get('OH1')!;
    setOutside(t);
    let moving = 0;
    let turned = 0;
    let top = 0;
    let from = 0;
    let atHit: { off: number; speed: number; splitT: number; hit: number } | null = null;
    t.run(1.6, () => {
      const hit = t.team.hitAt();
      const b = t.brain('OH1');
      if (b.job !== 'base' || hit === null) return;
      from ||= Math.hypot(b.spot.x - oh1.pos.x, b.spot.z - oh1.pos.z);
      if (atHit === null && t.s.sim.simTime >= hit - DT)
        atHit = { off: Math.hypot(b.spot.x - oh1.pos.x, b.spot.z - oh1.pos.z), speed: oh1.speed, splitT: oh1.splitT, hit };
      if (atHit !== null || oh1.speed < 0.5) return;
      moving++;
      top = Math.max(top, oh1.speed);
      // its back to the ball: turned and running away from it
      const fx = -Math.sin(oh1.yaw);
      const fz = -Math.cos(oh1.yaw);
      if (fx * (t.ball.pos.x - oh1.pos.x) + fz * (t.ball.pos.z - oh1.pos.z) < 0) turned++;
    });
    expect(moving).toBeGreaterThan(10);
    expect(turned).toBe(0);
    // faster than a shuffle (before: held to a shuffle's pace, and stopped short of the spot)
    expect(top).toBeGreaterThan(oh1.stats.shuffleSpeed);
    expect(atHit).not.toBeNull();
    // more than two-thirds of a 2.8 m peel in the 1 s it has, then stopped on the contact by the
    // split step (a coach: stopped on or before contact, there or short of it)
    expect(atHit!.off).toBeLessThan(from / 3);
    expect(atHit!.speed).toBeLessThan(0.5);
    expect(atHit!.splitT).toBeCloseTo(atHit!.hit - AI.splitStep.dip - AI.splitStep.air, 5);
  });

  it('off a quicker set the off-blocker still gets to the 3 m line by the hit: it takes the spot it can reach, nearer its sideline, and drops straight back off a fast one (MatusGib, 2026-12-06)', () => {
    const lane = laneFor('OH', -1);
    /** where the off-blocker is, and is going, as their hitter meets a set with this apex */
    const atHit = (apex: number) => {
      const t = homeTeam();
      const oh1 = t.team.players.get('OH1')!;
      const from = oh1.pos.clone();
      t.touch('set', -1, { x: -SETTER_SPOT.x, y: 2.6, z: -SETTER_SPOT.z }, { x: lane.x, y: 3.25, z: lane.z }, apex);
      let at: { spot: { x: number; z: number }; pos: THREE.Vector3 } | null = null;
      t.run(1.6, () => {
        const hit = t.team.hitAt();
        if (at === null && hit !== null && t.s.sim.simTime >= hit - DT) at = { spot: { ...t.brain('OH1').spot }, pos: oh1.pos.clone() };
      });
      expect(at).not.toBeNull();
      return { from, ...at! };
    };
    // a set flying 1.1 s: the book spot, 3 m in from the sideline, is too far; the line nearer it is
    // not (before: it headed for the book spot and was caught 2.64 m off the net, 0.4 m short)
    const high = atHit(4.5);
    expect(high.spot.z).toBeCloseTo(D.offOff, 5);
    expect(high.spot.x).toBeLessThan(-(W - D.offIn));
    expect(Math.hypot(high.spot.x - high.pos.x, high.spot.z - high.pos.z)).toBeLessThan(0.3);
    expect(high.pos.z).toBeGreaterThan(D.offOff - 0.3);
    // a set flying 0.9 s: nowhere on the line is in reach, so straight back, as far as it gets
    const fast = atHit(4.0);
    expect(fast.spot.z).toBeCloseTo(D.offOff, 5);
    expect(fast.spot.x).toBeCloseTo(fast.from.x, 2);
    expect(Math.abs(fast.pos.x - fast.from.x)).toBeLessThan(0.1);
    expect(fast.pos.z - fast.from.z).toBeGreaterThan(1);
  });

  it('the back row goes to its read spots at full speed, not paced to the hit, is on them before their hitter meets the set, and lands a split step on the contact', () => {
    const t = homeTeam();
    setOutside(t);
    const slots = ['S', 'L', 'OH2'] as const;
    let atHit: { off: number; splitT: number }[] | null = null;
    let hitT = 0;
    const top = slots.map(() => 0);
    t.run(1.6, () => {
      slots.forEach((s, i) => (top[i] = Math.max(top[i], t.team.players.get(s)!.speed)));
      const hit = t.team.hitAt();
      if (atHit !== null || hit === null || t.s.sim.simTime < hit - DT) return;
      hitT = hit;
      atHit = slots.map((s) => {
        const a = t.team.players.get(s)!;
        const b = t.brain(s);
        return { off: Math.hypot(b.spot.x - a.pos.x, b.spot.z - a.pos.z), splitT: a.splitT };
      });
    });
    expect(atHit).not.toBeNull();
    // (before: paced to arrive just ahead of the hit, the setter went at 1.4 m/s, the libero 1.6)
    slots.forEach((s, i) => expect(top[i]).toBeGreaterThan(0.6 * t.team.players.get(s)!.stats.shuffleSpeed));
    for (const a of atHit!) {
      expect(a.off).toBeLessThan(0.5);
      expect(a.splitT).toBeCloseTo(hitT - AI.splitStep.dip - AI.splitStep.air, 2);
    }
  });

  it('the right back is stopped in its split step as their quick is hit, whoever plays right back: the setter, or the opposite when the setter is in the front row (a match)', () => {
    // caught 3 m off its base as their quick goes up (a "middle" attack: the corners hold their base).
    // A coach: stopped on or before contact, there or short of it
    const feetAtTheHit = (setterFront: boolean) => {
      const t = homeTeam();
      if (setterFront) {
        // a match's fourth rotation: the setter at 4, the opposite at 1
        const rot = new Rotation();
        rot.turns = 3;
        const seats = Object.fromEntries(SLOTS.map((x) => [x, t.team.players.get(x)!])) as Record<Slot, Athlete>;
        t.team.seatAll(seats, {
          setterFront: true,
          serverSlot: rot.serverSlot,
          lineUp: {
            receive: MATCH.receive[rot.turns],
            server: MATCH.serverSpot,
            keep: MATCH.keepOrder,
            give: MATCH.orderFault.give,
            free: false,
          },
        });
        t.place('defense');
      }
      const slot: Slot = setterFront ? 'OPP' : 'S';
      const rb = t.team.players.get(slot)!;
      const base = t.team.formSpot('defense', slot);
      expect(base.z).toBeGreaterThan(COURT.attackLine);
      rb.place(base.x - 1, base.z - 3.2, 0);
      t.touch('set', -1, { x: -SETTER_SPOT.x, y: 2.6, z: -SETTER_SPOT.z }, { x: -0.3, y: 3.2, z: -0.5 }, 3.6);
      let driven: number | null = null;
      t.run(1.2, () => {
        const hit = t.team.hitAt();
        const now = t.s.sim.simTime;
        // in the hop, off the floor: the feet can't push
        if (hit !== null && now >= hit - AI.splitStep.air + DT && now < hit)
          driven = Math.max(driven ?? 0, Math.hypot(rb.cmd.moveX, rb.cmd.moveZ));
      });
      return driven;
    };
    expect(feetAtTheHit(false)).toBe(0);
    expect(feetAtTheHit(true)).toBe(0);
  });

  it('the defenders are on their way before the hit: the setter is most of the way to the line', () => {
    const t = homeTeam();
    const S = t.team.players.get('S')!;
    const startX = S.pos.x;
    setOutside(t);
    t.run(1.1);
    const target = W - D.lineIn;
    expect((S.pos.x - startX) / (target - startX)).toBeGreaterThan(0.6);
  });

  it('after the hit the defenders stay where they read to: nobody runs back to base', () => {
    const t = homeTeam();
    setOutside(t);
    t.run(1.1);
    const lane = laneFor('OH', -1);
    t.spike({ x: lane.x, y: 3.25, z: lane.z }, { x: -2.6, y: 0.1, z: 6.5 }, 22);
    t.run(0.2);
    const S = t.brain('S');
    expect(S.job).toBe('base');
    expect(S.spot.x).toBeCloseTo(W - D.lineIn, 1);
    expect(S.spot.z).toBeCloseTo(D.digDepth, 1);
  });

  it('a hard hit is chased only a reaction time after it', () => {
    const t = homeTeam();
    setOutside(t);
    t.run(1.1);
    const lane = laneFor('OH', -1);
    t.spike({ x: lane.x, y: 3.25, z: lane.z }, { x: -1.0, y: 0.1, z: 7.0 }, 20);
    const hitT = t.s.sim.simTime;
    // the moment the digger steers for the ball, or dives for it (it may still be moving from its read when the hit comes)
    let steers = -1;
    let receiver: Athlete | null = null;
    let ticksSince = 0;
    t.run(0.6, () => {
      // (the players step before the coordinator picks the digger: judge from the tick after)
      if (receiver) ticksSince++;
      receiver ??= t.team.receiver;
      if (
        receiver &&
        ticksSince > 0 &&
        steers < 0 &&
        (Math.hypot(receiver.cmd.moveX, receiver.cmd.moveZ) > 0.05 || receiver.state === 'dive')
      )
        steers = t.s.sim.simTime - hitT;
    });
    expect(receiver).not.toBeNull();
    expect(steers).toBeGreaterThan(D.hitReact - 3 * D.hitReactSd);
    expect(steers).toBeLessThan(D.hitReact + 0.2);
  });
});

describe('going for every ball (Mini Rally)', () => {
  it('a ball off our own block flying out over our side is still chased: out, it is their point', () => {
    const t = homeTeam();
    const mb = t.team.players.get('MB')!;
    // off the block's outside hand, wide of our sideline
    t.touch('block', 1, { x: 3.6, y: 3.0, z: 0.3 }, { x: W + 2.0, y: 0, z: 5.0 }, 4.2, mb);
    t.run(0.4);
    const r = t.team.receiver;
    expect(r).not.toBeNull();
    expect(r).not.toBe(mb);
    expect(t.team.brains.get(r!)!.job).toBe('receive');
  });

  it('a ball out of reach on foot: the defender sent runs at it and dives for it, and a team-mate runs with them, to where the dive pops it up (toward the middle)', () => {
    const t = homeTeam();
    lineHitter(t);
    setOutside(t);
    t.run(1.1);
    const lane = laneFor('OH', -1);
    // a roll shot over the block, dropping short into the open court 3.8 m from the cross digger, 1 s after the hit
    const L = t.team.players.get('L')!;
    const to = { x: L.pos.x + 3.8 * Math.sin(1.2), y: 0.1, z: L.pos.z - 3.8 * Math.cos(1.2) };
    t.touch('spike', -1, { x: lane.x, y: 3.25, z: lane.z }, to, 3.4);
    let dived: Athlete | null = null;
    let sentWhenDived: Athlete | null = null;
    let two = 0;
    let towardMiddle = false;
    const mid = { x: 0, z: COURT.halfLength / 2 };
    const fromMid = (q: { x: number; z: number }) => Math.hypot(q.x - mid.x, q.z - mid.z);
    // (a ball at the very edge of their reach: whether it is one they get to or one they throw
    // themselves at anyway, they go to the floor for it)
    const anyway = AI.dive.anyway;
    AI.dive.anyway = 1;
    t.run(1.0, () => {
      const r = t.team.receiver;
      if (!dived) {
        dived = [...t.team.players.values()].find((a) => a.state === 'dive') ?? null;
        sentWhenDived = r;
      }
      if (!r) return;
      const runners = [...t.team.brains.values()].filter(
        (b) => b.athlete !== r && b.job === 'base' && Math.hypot(b.spot.x - to.x, b.spot.z - to.z) < 1.5,
      );
      two = Math.max(two, runners.length);
      if (runners.some((b) => fromMid(b.spot) < fromMid(to) - 0.5)) towardMiddle = true;
    });
    AI.dive.anyway = anyway;
    expect(dived).not.toBeNull();
    expect(dived).toBe(sentWhenDived);
    expect(two).toBeGreaterThan(0);
    expect(towardMiddle).toBe(true);
  });
});

describe('who takes the ball (Mini Rally)', () => {
  /** our receive formation (or defence), `user` marked as the user, and their serve (or roll shot) down at `to` */
  const ballAt = (to: { x: number; z: number }, user: Slot | null, serve = true) => {
    const t = homeTeam({ you: user ?? undefined });
    t.place(serve ? 'receive' : 'defense');
    if (serve) t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: to.x, y: 0.75, z: to.z }, 4.0);
    else t.touch('spike', -1, { x: -4.0, y: 3.25, z: -0.9 }, { x: to.x, y: 0.75, z: to.z }, 3.6);
    t.run(0.05);
    return t;
  };

  it('the passers split-step on their serve, and the one it is coming to gets low behind it before the pass, upright while it moves (MatusGib, 2026-12-06)', () => {
    const t = homeTeam();
    t.place('receive');
    // a float 1.5 m from where the libero stands
    const L = t.team.players.get('L')!;
    t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: L.pos.x + 1.5, y: 0.75, z: L.pos.z }, 4.0);
    const served = t.ball.lastTouch!.t;
    let lowStill = false;
    let lowMoving = false;
    let lowBeforePass = false;
    t.run(1.6, () => {
      if (t.team.receiver !== L) return;
      if (L.low === 1 && L.speed < 0.3) lowStill = true;
      if (L.low === 1 && L.cmd.sprint) lowMoving = true;
      if (L.low === 1 && L.action?.kind !== 'pass') lowBeforePass = true;
    });
    for (const slot of ['OH1', 'OH2', 'L'] as const) expect(t.team.players.get(slot)!.splitT).toBeCloseTo(served - AI.splitStep.dip, 5);
    // (the setter and the middle don't pass: no split step)
    expect(t.team.players.get('S')!.splitT).toBeLessThan(served - 1);
    expect(t.team.receiver).toBe(L);
    expect(lowStill).toBe(true);
    expect(lowBeforePass).toBe(true);
    expect(lowMoving).toBe(false);
  });

  it('a serve that drops next to the middle passer is theirs, even when you are the libero beside them', () => {
    // 0.6 m from the back-row outside, 1.9 m from the libero
    const t = ballAt({ x: 0.6, z: 6.4 }, 'L');
    expect(t.team.receiver).toBe(t.team.players.get('OH2'));
  });

  it('a serve coming down on you is yours, even when the libero could run over and take it: serve receive goes by lanes', () => {
    // a high, slow float 0.2 m from you (the outside, in left back), 4.8 m from the libero
    const t = homeTeam({ you: 'OH1' });
    t.place('receive');
    const you = t.team.players.get('OH1')!;
    t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: -2.3, y: 0.75, z: 6.1 }, 6.0);
    t.run(0.05);
    expect(t.team.receiver).toBe(you);
    t.run(0.3);
    expect(t.team.receiver).toBe(you);
  });

  it("a serve in the seam between two passers is the libero's", () => {
    const t = ballAt({ x: 1.25, z: 6.35 }, null);
    expect(t.team.receiver).toBe(t.team.players.get('L'));
  });

  it("a roll shot dropping a metre from the deep defender is theirs, not the libero's 2.6 m away, even when you are the libero", () => {
    const t = ballAt({ x: -0.9, z: 8.3 }, 'L', false);
    expect(t.team.receiver).toBe(t.team.players.get('OH2'));
  });

  it("in defence a ball an AI libero gets to in time is the libero's, even a metre from a team-mate; one it can't reach is not", () => {
    // the same roll shot: the libero gets there, so it takes it
    const t = ballAt({ x: -0.9, z: 8.3 }, null, false);
    const L = t.team.players.get('L')!;
    expect(t.team.reachTime(L, { x: -0.9, y: 0.75, z: 8.3 })).toBeGreaterThan(
      t.team.reachTime(t.team.players.get('OH2')!, { x: -0.9, y: 0.75, z: 8.3 }),
    );
    expect(t.team.receiver).toBe(L);
    // a hard, flat one at the deep defender: the libero's feet can't get there, the one it comes at digs it
    const q = homeTeam();
    q.team.place('defense');
    const deep = q.team.players.get('OH2')!;
    // (the deep defender stepped up to where it comes down)
    deep.place(0, 6.6, 0);
    q.spike({ x: -4.0, y: 3.25, z: -0.9 }, { x: 0, y: 0.75, z: 6.6 }, 22);
    q.run(0.05);
    expect(q.team.receiver).toBe(deep);
  });

  describe('the libero calls the ball it takes ("MINE!")', () => {
    /** their free ball (a bump over) or their tip comes down at `to`; the libero placed at `L` */
    const over = (kind: TouchKind, to: { x: number; z: number }, L: { x: number; z: number }) => {
      const t = homeTeam();
      t.team.place('defense');
      t.team.players.get('L')!.place(L.x, L.z, 0);
      t.touch(kind, -1, { x: 0, y: 1.0, z: -5 }, { x: to.x, y: 0.75, z: to.z }, 5.5);
      t.run(0.05);
      return { t, L: t.team.players.get('L')! };
    };

    it('a free ball it takes, even one in its own lap', () => {
      const { t, L } = over('pass', { x: -2.6, z: 6.0 }, { x: -2.9, z: 6.2 });
      expect(t.team.receiver).toBe(L);
      expect(t.team.liberoCall).toBe(t.ball.lastTouch);
    });

    it('a ball it takes from a team-mate who would get there first', () => {
      // their tip drops 1 m in front of the deep defender, 2.7 m from the libero: the libero gets there in time
      const { t, L } = over('tip', { x: -0.5, z: 7.6 }, { x: -2.9, z: 6.2 });
      const p = { x: -0.5, y: 0.75, z: 7.6 };
      expect(t.team.reachTime(t.team.players.get('OH2')!, p)).toBeLessThan(t.team.reachTime(L, p));
      expect(t.team.receiver).toBe(L);
      expect(t.team.liberoCall).toBe(t.ball.lastTouch);
    });

    it('not a ball of theirs that comes to it first: nobody else was going', () => {
      const { t, L } = over('tip', { x: -2.6, z: 6.0 }, { x: -2.9, z: 6.2 });
      expect(t.team.receiver).toBe(L);
      expect(t.team.liberoCall).toBeNull();
    });

    it('not a hard-driven ball: one down too soon to call is not reached for past whoever it comes at (the libero takes it only if its feet get there)', () => {
      const t = homeTeam();
      t.team.place('defense');
      const deep = t.team.players.get('OH2')!;
      deep.place(-1.4, 6.6, 0);
      // the libero 1.5 m from it: its arms would get there, its feet would not
      t.team.players.get('L')!.place(-2.9, 6.6, 0);
      t.spike({ x: -4.0, y: 3.25, z: -0.9 }, { x: -1.4, y: 0.75, z: 6.6 }, 22);
      t.run(0.02);
      expect(t.team.receiver).toBe(deep);
      expect(t.team.liberoCall).toBeNull();
    });

    it('never when you are the libero', () => {
      const t = homeTeam({ you: 'L' });
      t.place('defense');
      t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: -2.6, y: 0.75, z: 6.0 }, 5.5);
      t.run(0.05);
      expect(t.team.liberoCall).toBeNull();
    });
  });

  it('serve receive goes by lanes whoever the libero is: a serve in front of the passer beside it is theirs', () => {
    const t = ballAt({ x: 0.6, z: 6.4 }, null);
    expect(t.team.receiver).toBe(t.team.players.get('OH2'));
  });

  /** their block sends our attack back down at (-1.8, 3.0); you (our outside) 0.6 m from it, the libero at `L` */
  const offTheirBlock = (L: { x: number; z: number }, apex = 3.6) => {
    const t = homeTeam({ you: 'OH1' });
    t.place('defense');
    const you = t.team.players.get('OH1')!;
    you.place(-1.9, 2.4, 0);
    t.team.players.get('L')!.place(L.x, L.z, 0);
    t.touch('block', -1, { x: -1.5, y: 3.0, z: -0.2 }, { x: -1.8, y: 0.75, z: 3.0 }, apex);
    t.run(0.05);
    return { t, you, L: t.team.players.get('L')! };
  };

  it("a ball off their block that the libero, covering, gets to is the libero's, even with you nearer", () => {
    const { t, L } = offTheirBlock({ x: -0.6, z: 3.6 });
    expect(t.team.receiver).toBe(L);
  });

  it('the libero coming in to a ball off the block someone else was sent to calls it and takes it', () => {
    const { t, you, L } = offTheirBlock({ x: 2.5, z: 7.5 });
    expect(t.team.receiver).toBe(you);
    L.place(-0.6, 3.6, 0);
    t.run(0.05);
    expect(t.team.receiver).toBe(L);
  });

  it('a ball first called yours that the libero takes is always called MINE!, however little time is left', () => {
    // a low ball off their block (down in under `AI.pick.mine` s): too soon to call off an AI
    // team-mate, but you were told "Your ball!", so the libero taking it must say so
    const { t, you, L } = offTheirBlock({ x: 2.5, z: 7.5 }, 3.0);
    expect(t.team.receiver).toBe(you);
    L.place(-0.9, 3.4, 0);
    t.run(0.05);
    expect(t.team.receiver).toBe(L);
    expect(t.team.liberoCall).toBe(t.ball.lastTouch);
  });
});

describe('the body follows the ball (Mini Rally)', () => {
  const offBall = (a: Athlete, b: { x: number; z: number }) => Math.abs(wrapAngle(a.yaw - yawFromDir(b.x - a.pos.x, b.z - a.pos.z)));

  it('on their serve the setter goes to its spot watching the serve, and meets the pass facing the passer, never backing up blind', () => {
    const t = homeTeam();
    t.place('receive');
    t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: -2.0, y: 0.75, z: 6.5 }, 4.0);
    const S = t.team.players.get('S')!;
    let atPass = NaN;
    let backwards = 0;
    t.run(1.6, () => {
      const b = t.ball.pos;
      // (more than 110° between the way it goes and the way it faces, at a run: backpedalling)
      if (S.speed > 1.2 && Math.abs(wrapAngle(yawFromDir(S.vel.x, S.vel.z) - S.yaw)) > (110 * Math.PI) / 180) backwards++;
      if (Number.isNaN(atPass) && b.y < BALL_AT_PASS && t.ball.vel.y < 0) atPass = offBall(S, b);
    });
    expect(backwards).toBe(0);
    // more or less towards the ball as it is passed (before: about 2.1 rad, its back to it)
    expect(atPass).toBeLessThan(1.2);
    // and it goes flat out, to be at the target before the pass: it is not its ball
    expect(t.brain('S').run).toBe(true);
  });

  it('a player watching the ball turns its body at a relaxed pace: a ball flying across does not whip it round', () => {
    const t = homeTeam();
    t.place('offense');
    const oh2 = t.team.players.get('OH2')!;
    // our pass shanked flat across our court, from the back-row outside to our right sideline
    t.touch('pass', 1, { x: oh2.pos.x, y: 0.8, z: oh2.pos.z }, { x: 4.6, y: 0.75, z: 2.5 }, 2.4, oh2);
    // the body of each player who stands and watches it (before anyone is sent after it), step to
    // step (not the setter's: it pivots in steps on its own side, below). (For a second: the
    // libero, the one who watches, first takes its step up beside the pipe's run, `AI.pipe.clear`.
    // It was watched for 0.6 s, its first two steps of a run across the court after the pass.)
    const last = new Map<Athlete, number>();
    let most = 0;
    t.run(1, () => {
      for (const [a, b] of t.team.brains) {
        if (b.job !== 'base' || a === oh2 || b.slot === 'S' || !a.grounded || a.speed > 0.3) {
          last.delete(a);
          continue;
        }
        const was = last.get(a);
        if (was !== undefined) most = Math.max(most, Math.abs(wrapAngle(a.yaw - was)) / DT);
        last.set(a, a.yaw);
      }
    });
    expect(most).toBeGreaterThan(0);
    // about a relaxed turn, `AI.watch.rate` (the body settling onto a turn under way adds a little;
    // before: about 34 rad/s, whipped round as the ball left the arms)
    expect(most).toBeLessThan(1.5 * AI.watch.rate);
  });

  it('a pin blocker at the net stands square to it while the other team plays the ball: shoulders along the net, only the head on the ball (MatusGib, 2026-12-05)', () => {
    const t = homeTeam();
    t.place('defense');
    // their pass from their right back corner, across their court to their setter at the net
    t.touch('pass', -1, { x: 3.5, y: 0.8, z: -7 }, { x: -1, y: 2.5, z: -1.2 }, 5);
    // (from a reaction time on: the team has sent everyone to their spots)
    t.run(AI.reactionTime);
    let ticks = 0;
    let most = 0;
    t.run(1.2, () => {
      for (const slot of ['OH1', 'OPP'] as const) {
        const a = t.team.players.get(slot)!;
        if (t.brain(slot).job !== 'base' || !a.grounded || t.ball.pos.z > 0) continue;
        ticks++;
        // (the home side faces -z: yaw 0 is square to the net)
        most = Math.max(most, Math.abs(wrapAngle(a.yaw)));
      }
    });
    expect(ticks).toBeGreaterThan(100);
    // before: turned to the ball, up to 0.7 rad toward the inside
    expect(most).toBeLessThan(0.05);
  });

  it('the setter turns round to a pass behind it on its right side, never its left: it faces the passer as the pass is played, then pivots side on to set (MatusGib, 2026-12-03)', () => {
    const t = homeTeam();
    t.place('receive');
    const S = t.team.players.get('S')!;
    // their serve over the setter's right shoulder, down in our right back, where our outside takes it
    const at = { x: 3.4, z: 6.4 };
    const passer = t.team.players.get('OH1')!;
    passer.place(at.x, at.z, 0);
    t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: at.x, y: 0.9, z: at.z }, 4.0);
    // (its facing as an angle from its set facing: 0 side on, -pi/2 the net, +pi/2 its back to the net)
    const set = Math.PI / 2;
    const fromSet = () => wrapAngle(S.yaw - set);
    let most = 0;
    const passed = t.s.run(2.5, () => {
      if (S.grounded && S.speed < 1) most = Math.max(most, Math.abs(fromSet()));
      return t.ball.pos.y < BALL_AT_PASS && t.ball.vel.y < 0 && t.ball.pos.z > 3;
    });
    expect(passed).toBe(true);
    // the pass: as it is played, the setter faces the passer
    const atPass = offBall(S, passer.pos);
    const target = { x: SETTER_SPOT.x, y: setterTouchY(S), z: SETTER_SPOT.z };
    t.touch('pass', 1, { x: t.ball.pos.x, y: t.ball.pos.y, z: t.ball.pos.z }, target, 4.2, passer);
    expect(atPass).toBeLessThan(0.6);
    // ... and still does while it reads the pass, before it pivots
    t.run(AI.setterOpen.react - 0.05);
    expect(offBall(S, passer.pos)).toBeLessThan(0.6);
    // ... and from there round to side on, never through its left side to the net
    const faces: { t: number; u: number }[] = [];
    t.s.run(2.5, () => {
      faces.push({ t: t.s.sim.simTime, u: fromSet() });
      if (S.grounded && S.speed < 1) most = Math.max(most, Math.abs(fromSet()));
      // (at its hands, a set jump's too: nobody touches the ball here)
      return t.ball.vel.y < 0 && t.ball.pos.y <= S.pos.y + S.height + 0.17;
    });
    expect(most).toBeLessThanOrEqual(Math.PI - AI.setterOpen.edge + 1e-6);
    const touchAt = t.s.sim.simTime;
    const square = faces.filter((f) => f.t > touchAt - AI.setterOpen.square + 0.02);
    expect(square.length).toBeGreaterThan(0);
    for (const f of square) expect(Math.abs(f.u)).toBeLessThan(0.05);
  });

  it("the setter's body follows the ball in steps, not at the ball's own rate: it holds while its eyes follow, then pivots past the ball", () => {
    const t = homeTeam();
    const S = t.team.players.get('S')!;
    const setter = t.brain('S').setter;
    const net = 0;
    S.place(SETTER_SPOT.x, SETTER_SPOT.z, net);
    // a ball going steadily round it, 2 rad/s from the net towards its right shoulder, for a second
    const clock = { simTime: 0 };
    const host = clock as unknown as Parameters<SetterBrain['aim']>[0];
    const faced: number[] = [];
    for (let i = 0; i < SIM.hz; i++) {
      clock.simTime = i * DT;
      const ball = net + 2 * i * DT;
      const f = setter.aim(host, ball);
      faced.push(f);
      // (the body is where it was told to face: what is held is the facing, not the turn's speed)
      S.yaw = f;
      // never behind the ball by more than a step
      expect(Math.abs(wrapAngle(f - ball)) - 1e-9).toBeLessThanOrEqual(AI.setterOpen.step + AI.setterOpen.lead);
    }
    const pivots = faced.filter((f, i) => i > 0 && Math.abs(wrapAngle(f - faced[i - 1])) > 1e-9);
    // a few pivots, each past where the ball then is; held in between
    expect(pivots.length).toBeGreaterThanOrEqual(2);
    expect(pivots.length).toBeLessThanOrEqual(4);
  });

  it('an AI body pivots no faster than a player does: a facing flipped right round turns in about a third of a second, never in a frame', () => {
    const s = scene({ seed: 3, touches: 'none' });
    const a = s.athlete('OH', 1, { x: 0, z: 5, yaw: 0 });
    const want = Math.PI - 0.01;
    let most = 0;
    let prev = a.yaw;
    const t0 = s.sim.simTime;
    let round = NaN;
    s.run(1, () => {
      a.cmd.faceYaw = want;
      most = Math.max(most, Math.abs(wrapAngle(a.yaw - prev)) / DT);
      prev = a.yaw;
      if (Number.isNaN(round) && Math.abs(wrapAngle(a.yaw - want)) < 0.05) round = s.sim.simTime - t0;
      return false;
    });
    expect(most).toBeLessThanOrEqual(PLAYER.bodyTurnMax + 1e-6);
    expect(round).toBeGreaterThan((0.9 * Math.PI) / PLAYER.bodyTurnMax);
    expect(round).toBeLessThan(0.6);
  });

  it('but a blocker running along the net squares to it in the plant: one that goes up from a run is square to the net by the top of its jump', () => {
    // (a late middle running hips-first along the net, the last step a plant into the jump: a swing
    // block squares the hips as it takes off, quicker than a pivot on the spot. Measured, all-AI:
    // with the pivot's cap on the plant, 15% of blockers were over 0.35 rad off square at the hit, on
    // main 2%)
    const s = scene({ seed: 3, touches: 'none' });
    const way = yawFromDir(1, 0);
    const a = s.athlete('MB', 1, { x: -3, z: AI.blocking.netOff, yaw: way });
    s.run(0.6, () => {
      a.cmd.moveX = 1;
      a.cmd.moveZ = 0;
      a.cmd.sprint = true;
      a.cmd.faceYaw = way;
      return false;
    });
    expect(a.speed).toBeGreaterThan(3.5);
    expect(Math.abs(wrapAngle(a.yaw - way))).toBeLessThan(0.1);
    a.cmd.faceYaw = 0;
    a.jumpPress();
    a.jumpRelease();
    a.startAction('block', s.sim.simTime);
    a.airIntent = 'block';
    let top = NaN;
    s.run(1.5, () => {
      a.cmd.faceYaw = 0;
      if (a.state === 'air' && a.vel.y <= 0 && Number.isNaN(top)) top = a.yaw;
      return !Number.isNaN(top);
    });
    expect(Math.abs(wrapAngle(top))).toBeLessThan(0.35);
  });

  it("a defender squares to the ball's way in: against a cross-court spike its body turns to the hitter, not the net", () => {
    const t = homeTeam();
    t.place('defense');
    // their outside on their left (our right as we look), hitting across to our right back
    t.spike({ x: 4.0, y: 3.25, z: -0.9 }, { x: -3.0, y: 0.75, z: 6.0 }, 22);
    t.run(0.3);
    const r = t.team.receiver!;
    expect(r).not.toBeNull();
    const v = t.ball.vel;
    const wayIn = yawFromDir(-v.x, -v.z);
    // turned from the net towards where the ball comes from, at most `AI.watch.turn`
    expect(Math.abs(wrapAngle(r.cmd.faceYaw! - wayIn))).toBeLessThan(0.15 + Math.max(0, Math.abs(wayIn) - AI.watch.turn));
    expect(Math.abs(r.cmd.faceYaw!)).toBeGreaterThan(0.3);
  });

  it('the libero calls the setter off a ball ("MINE!"): the setter pulls up, and once it has heard the call goes straight to the net', () => {
    const t = homeTeam();
    t.team.place('defense');
    const S = t.team.players.get('S')!;
    const L = t.team.players.get('L')!;
    // their tip drops in front of the setter (right back); the libero is away in the far corner
    L.place(-3.8, 8.6, 0);
    const to = { x: S.pos.x - 0.8, z: S.pos.z - 1.5 };
    t.touch('tip', -1, { x: 1.5, y: 3.0, z: -0.5 }, { x: to.x, y: 0.75, z: to.z }, 4.2);
    // the setter has read it and is on its way to it
    t.run(D.hitReact + 3 * D.hitReactSd + 0.05);
    expect(t.team.receiver).toBe(S);
    expect(t.brain('S').job).toBe('receive');
    // the libero, coming across, gets there first and calls it
    L.place(to.x - 0.4, to.z + 0.2, 0);
    t.run(0.02);
    expect(t.team.receiver).toBe(L);
    expect(t.team.liberoCall).toBe(t.ball.lastTouch);
    const target = t.team.formSpot('offense', 'S');
    // until it has heard the call it pulls up where it is: no further at the ball, not yet to the net
    // (before: sent to the net the moment the libero chose to take it, before a word was said)
    let looked = 0;
    t.run(AI.hear - 0.04, () => {
      looked++;
      const b = t.brain('S');
      expect(b.job).not.toBe('receive');
      expect(Math.hypot(b.spot.x - target.x, b.spot.z - target.z)).toBeGreaterThan(2);
      expect(Math.hypot(b.spot.x - S.pos.x, b.spot.z - S.pos.z)).toBeLessThan(0.3);
    });
    expect(looked).toBeGreaterThan(0);
    // then straight to the net
    t.run(0.1);
    expect(t.brain('S').spot).toEqual(target);
    expect(t.brain('S').run).toBe(true);
  });
});

describe('the libero calls a hitter off a ball ("MINE!"): it gets out of the way, to its attack (Mini Rally)', () => {
  // Once the libero calls a ball it was sent to, the player called off gives way and goes to what
  // it does after the pass, taking the pass as good: the middle back to where it starts its pipe,
  // a front-row player to its approach start. It hears the call first (`AI.hear`), and on its way
  // keeps `AI.calledOff.clear` m off where the libero plays it (MatusGib, 2026-12-08). Not: back to its
  // defensive spot, beside the ball, until the pass is made.
  const CASES: [Slot, string, { x: number; z: number }][] = [
    ['OH2', 'the middle back, to its pipe start', { x: 0.5, z: 7.4 }],
    ['OH1', 'the outside at the net, to its approach start', { x: -2.4, z: 3.2 }],
  ];
  /**
   * Their tip drops at `to`, in front of `slot`. `late`: the libero starts away and comes across
   * once the hitter is sent, taking it over; otherwise it is in its defensive spot and claims it at
   * once, off the hitter who would be there first.
   */
  const giveWay = (slot: Slot, to: { x: number; z: number }, late: boolean) => {
    const t = homeTeam();
    t.team.place('defense');
    const a = t.team.players.get(slot)!;
    const L = t.team.players.get('L')!;
    if (late) L.place(4.2, 1.5, 0);
    t.touch('tip', -1, { x: 1.5, y: 3.0, z: -0.5 }, { x: to.x, y: 0.75, z: to.z }, 4.2);
    if (late) {
      t.run(D.hitReact + 3 * D.hitReactSd + 0.05);
      expect(t.team.receiver, 'it is sent to the ball').toBe(a);
      // the libero, coming across, gets there first and calls it
      L.place(to.x + 0.5, to.z + 0.4, 0);
      t.run(0.02);
    } else {
      // (played until the libero calls it)
      t.s.run(D.hitReact + 3 * D.hitReactSd + 0.05, () => t.team.liberoCall === t.ball.lastTouch);
      const theirs = Math.hypot(a.pos.x - to.x, a.pos.z - to.z);
      expect(theirs, 'it is nearer the ball than the libero').toBeLessThan(Math.hypot(L.pos.x - to.x, L.pos.z - to.z));
    }
    expect(t.team.receiver).toBe(L);
    expect(t.team.liberoCall).toBe(t.ball.lastTouch);
    // until it has heard the call it pulls up where it is
    let looked = 0;
    const heard = t.s.sim.simTime + AI.hear - 0.04;
    t.run(AI.hear, () => {
      if (t.s.sim.simTime > heard) return;
      looked++;
      const b = t.brain(slot);
      expect(b.job).not.toBe('receive');
      expect(Math.hypot(b.spot.x - a.pos.x, b.spot.z - a.pos.z)).toBeLessThan(0.3);
    });
    expect(looked).toBeGreaterThan(0);
    // then to its attack: where it starts it, going round the pass, never back at the ball
    const start = t.team.formSpot('offense', slot);
    const d0 = Math.hypot(a.pos.x - to.x, a.pos.z - to.z);
    const s0 = Math.hypot(a.pos.x - start.x, a.pos.z - start.z);
    let nearest = d0;
    t.run(0.7, () => (nearest = Math.min(nearest, Math.hypot(a.pos.x - to.x, a.pos.z - to.z))));
    // (its attack, or on its way there: round the pass, or just clear of it while its start is too near)
    expect(['attack', 'base']).toContain(t.brain(slot).job);
    expect(nearest, 'never closer to the pass than when it gave way, or than the clearance').toBeGreaterThan(
      Math.min(d0, AI.calledOff.clear) - 0.3,
    );
    expect(Math.hypot(a.pos.x - start.x, a.pos.z - start.z), 'on its way to its attack start').toBeLessThan(s0 - 0.5);
  };
  for (const [slot, what, to] of CASES) {
    it(`${what}: the libero takes it over once it is sent`, () => giveWay(slot, to, true));
    it(`${what}: the libero claims it at once, off it, nearer`, () => giveWay(slot, to, false));
  }
});

describe('moving with the play: the situations (Mini Rally)', () => {
  const BACK = ['S', 'L', 'OH2'] as const;
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

  it('a team is always in one situation, read from the ball', () => {
    const t = homeTeam();
    expect(t.team.situation).toBe('dead');
    t.touch('serve', -1, { x: 2, y: 2.6, z: -9 }, { x: -1, y: 0.8, z: 6 }, 3.6);
    t.run(0.05);
    expect(t.team.situation).toBe('theirServe');
    const L = t.team.players.get('L')!;
    t.touch('pass', 1, { x: -1, y: 0.8, z: 6 }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.6, L);
    t.run(0.05);
    expect(t.team.situation).toBe('ourFirstBall');
    t.touch('set', 1, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, { x: -3.6, y: 3.2, z: 0.8 }, 5.5, t.team.players.get('S')!);
    t.run(0.05);
    expect(t.team.situation).toBe('ourSet');
    t.touch('spike', 1, { x: -3.6, y: 3.2, z: 0.8 }, { x: 2, y: 0.2, z: -6 }, 3.3, t.team.players.get('OH1')!);
    t.run(0.05);
    expect(t.team.situation).toBe('ourAttack');
    t.touch('dig', -1, { x: 2, y: 0.6, z: -6 }, { x: 1, y: 2.4, z: -1 }, 4.5);
    t.run(0.05);
    expect(t.team.situation).toBe('theirFirstBall');
    t.touch('set', -1, { x: 1, y: 2.4, z: -1 }, { x: 3.6, y: 3.2, z: -0.8 }, 5.5);
    t.run(0.05);
    expect(t.team.situation).toBe('theirSet');
    t.spike({ x: 3.6, y: 3.2, z: -0.8 }, { x: -1.5, y: 0.1, z: 5.5 }, 22);
    t.run(0.02);
    expect(t.team.situation).toBe('theirHit');
    // off our block and down on our side: ours to keep alive
    t.touch('block', 1, { x: 3.4, y: 2.8, z: 0.3 }, { x: 1, y: 0.8, z: 5 }, 4.2, t.team.players.get('OPP')!);
    t.run(0.05);
    expect(t.team.situation).toBe('scramble');
    // their ball coming over without an attack
    t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: -1.5, y: 0.8, z: 5.5 }, 5.5);
    t.run(0.05);
    expect(t.team.situation).toBe('theirFree');
  });

  it('base defence moves along the net with the ball while they have it, and the read starts from there when they set it', () => {
    for (const bx of [3, -3]) {
      const t = homeTeam();
      t.touch('dig', -1, { x: bx, y: 0.8, z: -6 }, { x: bx, y: 2.4, z: -2 }, 4.5);
      t.run(0.2);
      for (const slot of BACK) {
        const book = t.team.formSpot('defense', slot);
        const spot = t.brain(slot).spot;
        // towards the ball's side, a step or so, no deeper and no shallower
        expect(Math.sign(spot.x - book.x), slot).toBe(Math.sign(bx));
        expect(Math.abs(spot.x - book.x), slot).toBeGreaterThan(0.4);
        expect(Math.abs(spot.x - book.x), slot).toBeLessThanOrEqual(AI.sit.ballSideMax + 1e-9);
        expect(spot.z, slot).toBeCloseTo(book.z, 9);
      }
      // their set goes up: nobody steps back to the book spot before reading it
      const before = BACK.map((slot) => ({ ...t.brain(slot).spot }));
      t.touch('set', -1, { x: bx, y: 2.4, z: -2 }, { x: bx, y: 3.25, z: -0.8 }, 5.5);
      t.run(0.05);
      BACK.forEach((slot, i) => expect(dist(t.brain(slot).spot, before[i]), slot).toBeLessThan(0.05));
    }
  });

  it('a pin blocker fronts its hitter once they have the ball', () => {
    // (their team is on the court; their outside is a player whose hands do nothing, so it stands where it is put)
    const t = homeTeam({ away: { you: 'OH1' } });
    const away = t.away!;
    // their opposite (on our left) wide at its approach start, their outside (on our right) inside
    const wide = away.players.get('OPP')!;
    wide.place(-4.6, -3.4, Math.PI);
    const inside = away.players.get('OH1')!;
    inside.place(2.4, -3.6, Math.PI);
    t.touch('dig', -1, { x: 0, y: 0.8, z: -6 }, { x: 0, y: 2.4, z: -2 }, 4.5, away.players.get('L')!);
    t.run(0.2);
    const left = t.brain('OH1').spot;
    const right = t.brain('OPP').spot;
    // out to (at most `frontMax`) the wide hitter's line, in to the inside one's; still at the net
    expect(left.x).toBeCloseTo(-AI.sit.frontMax, 9);
    expect(right.x).toBeCloseTo(2.4, 9);
    expect(left.z).toBeLessThan(1);
    expect(right.z).toBeLessThan(1);
  });

  it('their serve, once read: the setter is off to the target, the front row to their approaches, and the passer next to the receiver backs it up', () => {
    const t = homeTeam();
    t.team.place('receive');
    t.touch('serve', -1, { x: 2, y: 2.6, z: -9 }, { x: -2.4, y: 0.8, z: 6.2 }, 3.6);
    t.run(0.1);
    // not before it is read
    expect(t.brain('S').spot).not.toEqual(t.team.formSpot('offense', 'S'));
    t.run(AI.sit.serveRead);
    const got = (['OH1', 'OH2', 'L'] as const).find((slot) => t.brain(slot).job === 'receive')!;
    expect(got).toBeDefined();
    expect(t.brain('S').spot).toEqual(t.team.formSpot('offense', 'S'));
    for (const slot of ['MB', 'OPP'] as const) expect(t.brain(slot).job, slot).toBe('attack');
    const ball = t.team.focus!;
    for (const slot of ['OH2', 'L'] as const) {
      if (slot === got) continue;
      const book = t.team.formSpot('receive', slot);
      const spot = t.brain(slot).spot;
      // nearer the ball than the book spot, but not on top of the receiver
      expect(dist(spot, ball), slot).toBeLessThan(dist(book, ball) - 0.3);
      expect(dist(spot, ball), slot).toBeGreaterThanOrEqual(AI.sit.backUpKeep - 1e-9);
    }
  });

  it('our first ball called out of system: the hitters wait deeper for the high ball, and the back row follows the pass', () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    // a pass 3.8 m off the net, out on the left (HIGH!: more than 3.5 m off)
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: -2.5, y: 2.4, z: 3.8 }, 4.8, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.read?.call).toBe('out');
    const h = t.brain('OPP').hitter!;
    expect(h.holdSpot!.z).toBeCloseTo(h.start.z + AI.sit.outDeep, 9);
    // in system they wait at their approach start
    const good = homeTeam();
    good.team.place('offense');
    const l2 = good.team.players.get('L')!;
    good.touch('pass', 1, { x: l2.pos.x, y: 0.8, z: l2.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.6, l2);
    good.run(AI.setterRead + 0.2);
    expect(good.team.read?.call).toBe('in');
    expect(good.brain('OPP').hitter!.holdSpot).toBeNull();
  });

  it('a scramble: those not playing the ball close on where it comes down, without crowding whoever plays it', () => {
    const t = homeTeam();
    // off our block, down deep in our right corner
    t.touch('block', 1, { x: 0.3, y: 2.7, z: 0.3 }, { x: 3.4, y: 0.8, z: 7.6 }, 4.4, t.team.players.get('MB')!);
    t.run(0.1);
    expect(t.team.situation).toBe('scramble');
    const ball = t.team.focus!;
    let followers = 0;
    for (const slot of BACK) {
      const b = t.brain(slot);
      if (b.job !== 'base') continue;
      const book = t.team.formSpot('defense', slot);
      if (dist(book, ball) <= AI.sit.chaseKeep) continue;
      followers++;
      expect(dist(b.spot, ball), slot).toBeLessThan(dist(book, ball) - 0.3);
      expect(dist(b.spot, ball), slot).toBeGreaterThanOrEqual(AI.sit.chaseKeep - 1e-9);
    }
    expect(followers).toBeGreaterThan(0);
  });

  it('every player stands a little off the book spot, their own habit for the rally: no two rallies line up the same', () => {
    AI.sit.personal = 0.15;
    const t = homeTeam();
    const line = () => SLOTS.map((slot) => ({ ...t.team.anchor('defense', slot, t.team.players.get(slot)!) }));
    const one = line();
    t.team.place('defense');
    const two = line();
    AI.sit.personal = 0;
    SLOTS.forEach((slot, i) => {
      const book = t.team.formSpot('defense', slot);
      expect(dist(one[i], book), slot).toBeGreaterThan(0);
      expect(dist(one[i], book), slot).toBeLessThan(0.9);
      expect(dist(one[i], two[i]), slot).toBeGreaterThan(0);
    });
  });
});

describe('running a ball down (Mini Rally)', () => {
  const turned = (a: Athlete, to: { x: number; z: number }) =>
    Math.abs(wrapAngle((a.cmd.faceYaw ?? 99) - yawFromDir(to.x - a.pos.x, to.z - a.pos.z)));

  it('a backup running down a second ball faces where it is going, not the way a setter stands; under the ball it squares up to set', () => {
    // the setter is away at the net: the libero's ball, down by the end line 2.4 m behind it (any
    // further and the run under it to meet it at the hands is long enough for a backup to bump it)
    const far = homeTeam();
    far.team.place('offense');
    const oh2 = far.team.players.get('OH2')!;
    const L = far.team.players.get('L')!;
    far.team.players.get('S')!.place(4.0, 0.8, 0);
    const to = { x: L.pos.x - 0.6, z: L.pos.z + 2.4 };
    far.touch('pass', 1, { x: oh2.pos.x, y: 0.8, z: oh2.pos.z }, { x: to.x, y: 0.75, z: to.z }, 4.6, oh2);
    far.run(0.1);
    expect(far.brain('L').job).toBe('set');
    expect(turned(L, to)).toBeLessThan(0.5);
    // the same ball coming down right by it: it opens to the ball as it comes, then stands as a
    // setter does, side on to the net, `AI.setterOpen.square` s before it plays it
    const near = homeTeam();
    near.team.place('offense');
    const l2 = near.team.players.get('L')!;
    near.team.players.get('S')!.place(4.0, 0.8, 0);
    const o2 = near.team.players.get('OH2')!;
    near.touch('pass', 1, { x: o2.pos.x, y: 0.8, z: o2.pos.z }, { x: l2.pos.x + 0.2, y: 0.75, z: l2.pos.z + 0.3 }, 4.6, o2);
    near.run(0.1);
    expect(near.brain('L').job).toBe('set');
    const side = Math.PI / 2;
    const look = yawFromDir(near.ball.pos.x - l2.pos.x, near.ball.pos.z - l2.pos.z);
    // early: turned from side on at least half way round to the ball
    expect(Math.abs(wrapAngle(l2.cmd.faceYaw! - look))).toBeLessThan(0.5 * Math.abs(wrapAngle(side - look)));
    const faces: { t: number; yaw: number }[] = [];
    let touchAt = Infinity;
    near.run(2.0, () => {
      const now = near.s.sim.simTime;
      faces.push({ t: now, yaw: l2.cmd.faceYaw! });
      // (nobody touches the ball here: its touch is where it comes down to the hands)
      if (touchAt === Infinity && near.ball.vel.y < 0 && near.ball.pos.y <= l2.height + 0.17) touchAt = now;
    });
    expect(touchAt).toBeLessThan(Infinity);
    const square = faces.filter((f) => f.t < touchAt && f.t > touchAt - AI.setterOpen.square + 0.02);
    expect(square.length).toBeGreaterThan(0);
    for (const f of square) expect(Math.abs(wrapAngle(f.yaw - side))).toBeLessThan(0.05);
  });

  it('a coverer sent running for a ball off the block is up and running, not low; the ones still watching stay low', () => {
    const t = homeTeam();
    for (const b of t.team.brains.values()) b.job = 'cover';
    t.s.step();
    for (const b of t.team.brains.values()) expect(b.athlete.low).toBe(1);
    // off their block, fast over the cover and down in our deep right corner
    t.touch('block', -1, { x: 0, y: 2.9, z: 0.2 }, { x: 3.8, y: 0.75, z: 8.4 }, 3.2, t.theirs);
    t.run(0.3);
    const sent = [...t.team.brains.values()].find((b) => b.job === 'receive')!;
    expect(sent).toBeDefined();
    expect(sent.athlete.cmd.sprint).toBe(true);
    expect(sent.athlete.low).toBe(0);
    expect(t.team.players.get('MB')!.low).toBe(1);
  });

  it('the setter releasing to the net, and a team-mate running with a diver, are in a hurry: they turn and run', () => {
    const t = homeTeam();
    t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: -1.5, y: 0.8, z: 5.5 }, 5.5);
    t.run(0.1 + AI.transition.read);
    const S = t.team.players.get('S')!;
    expect(t.brain('S').run).toBe(true);
    expect(turned(S, t.team.formSpot('offense', 'S'))).toBeLessThan(0.5);
    // a defender just holding its base shuffles, facing the net
    expect(t.brain('OH2').run).toBe(false);
  });

  it('a ball out of reach even at full stretch: now and then they dive for it anyway, and never when it is hopelessly far', () => {
    /** the libero is sent for a ball dropping `d` m in front of it: does it dive? */
    const dives = (anyway: number, d: number) => {
      const keep = AI.dive.anyway;
      AI.dive.anyway = anyway;
      const t = homeTeam();
      const L = t.team.players.get('L')!;
      L.place(0, 8.5, 0);
      t.put({ x: 0, y: 2.0, z: 8.5 - d }, { x: 0, y: 0, z: 0 }, t.theirs, 'spike', -1);
      // (seen a while ago: the run is what is measured here)
      t.ball.lastTouch!.t -= 1;
      const dived = t.sent('L', 'receive', 0.9, () => L.state === 'dive');
      AI.dive.anyway = keep;
      return dived;
    };
    // between "they get it" and "hopeless" there are balls only the will to go gets a dive for
    const gaps = [3.5, 3.75, 4, 4.25, 4.5, 4.75, 5, 5.25, 5.5, 5.75, 6];
    const only = gaps.filter((d) => dives(1, d) && !dives(0, d));
    expect(only.length).toBeGreaterThan(0);
    // far beyond `anywayFar` nobody throws themselves at it
    expect(dives(1, 8.4)).toBe(false);
  });

  it('a ball just out of reach is always dived for, from where they stand too: they cannot know they will not get it, and miss it trying (AI.dive.close)', () => {
    /** the libero, standing, is sent for a ball dropping `d` m in front of it, never thrown at by chance: does it dive, and does it touch it? */
    const tryFor = (d: number) => {
      const keep = AI.dive.anyway;
      AI.dive.anyway = 0;
      try {
        const s = scene({ seed: 3 });
        const team = s.team(1);
        const L = team.players.get('L')!;
        const b = team.brains.get(L)!;
        L.place(0, 8.5, 0);
        const them = s.athlete('OH', -1, { x: 0, z: -4 });
        s.send({ from: { x: 0, y: 2.0, z: 8.5 - d }, v: { x: 0, y: 0, z: 0 } }, { athlete: them, kind: 'spike', side: -1 });
        // (seen a while ago: the run is what is measured here)
        s.sim.ball.lastTouch!.t -= 1;
        let dived = false;
        s.run(1.0, () => {
          b.job = 'receive';
          dived ||= L.state === 'dive';
          return false;
        });
        return { dived, touched: s.touches.some((e) => e.ev.athlete === L) };
      } finally {
        AI.dive.anyway = keep;
      }
    };
    const gaps = [4, 4.25, 4.5, 4.75, 5, 5.25, 5.5, 5.75, 6, 6.5, 7];
    const tries = gaps.map(tryFor);
    // one they go to the floor for and never get a hand to
    expect(tries.some((r) => r.dived && !r.touched)).toBe(true);
    // and further out, one nobody throws themselves at (left to the dice, here never)
    expect(tries.some((r) => !r.dived)).toBe(true);
  });

  it('a ball only one arm reaches at full stretch is dived for, not left: a scrape still keeps it alive (CONTACT.diveOut.reach)', () => {
    // 4 m in front of the libero, dropping from 2 m: past both arms at the end of the dive, within one
    const t = homeTeam();
    const L = t.team.players.get('L')!;
    L.place(0, 8.5, 0);
    t.put({ x: 0, y: 2.0, z: 8.5 - 4 }, { x: 0, y: 0, z: 0 }, t.theirs, 'spike', -1);
    t.ball.lastTouch!.t -= 1;
    const keep = AI.dive.anyway;
    // (no throwing themselves at a hopeless one: this one is reached)
    AI.dive.anyway = 0;
    let dived: boolean;
    try {
      dived = t.sent('L', 'receive', 0.9, () => L.state === 'dive');
    } finally {
      AI.dive.anyway = keep;
    }
    expect(dived).toBe(true);
  });
});

describe('a hitter who sets a high ball back over (Mini Rally)', () => {
  it('the ball is theirs until it is down: they do not let the arms go for a low touch', () => {
    const t = homeTeam();
    t.place('offense');
    const OH = t.team.players.get('OH1')!;
    t.touch('set', 1, { x: 1, y: 2.2, z: 2 }, { x: OH.pos.x, y: BALL.radius, z: OH.pos.z - 1 }, 5, t.team.players.get('S')!);
    t.team.setFor = OH;
    // (the pass: the set is counted on the next step)
    t.team.touches = 1;
    t.brain('OH1').hitter!.setOver = t.ball.lastTouch;
    const low: string[] = [];
    t.run(2.5, () => {
      if (t.ball.inPlay && t.ball.vel.y < 0 && t.ball.pos.y < 1) low.push(t.brain('OH1').job);
    });
    expect(low.length).toBeGreaterThan(5);
    expect(new Set(low)).toEqual(new Set(['free']));
  });
});

describe('blocking from the net (Mini Rally)', () => {
  /** our right-side blocker starts `off` m off the net as their outside is set; returns how far off the net it was when it went up (NaN: it never did) */
  const blockFrom = (off: number) => {
    const t = homeTeam();
    const opp = t.team.players.get('OPP')!;
    opp.place(3.4, off, 0);
    setOutside(t);
    let wentUp = NaN;
    t.run(1.6, () => {
      if (Number.isNaN(wentUp) && opp.action?.kind === 'block') wentUp = Math.abs(opp.pos.z);
    });
    return wentUp;
  };

  it('a pin blocker at the net goes up there', () => {
    expect(blockFrom(0.7)).toBeLessThanOrEqual(AI.blockNet);
  });

  it('a pin blocker caught off the net runs in first: it never goes up from out in the court', () => {
    for (const off of [1.6, 2.2, 3.4]) {
      const from = blockFrom(off);
      // (late from the net, or not at all)
      if (!Number.isNaN(from)) expect(from, `from ${off} m`).toBeLessThanOrEqual(AI.blockNet);
    }
    expect(blockFrom(1.6)).toBeLessThanOrEqual(AI.blockNet);
  });
});

describe('the second ball (Mini Rally)', () => {
  it('our pass going over the net: the setter reads the overpass, stays, calls nothing; the front row waits at the net', () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    // the libero's pass sails over the net, coming down 3 m into their court
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: 0.5, y: 0.5, z: -3 }, 4.6, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.overpass(t.s.sim)).toBe(true);
    expect(t.brain('S').job).not.toBe('set');
    expect(t.team.read).toBeNull();
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job).toBe('block');
  });

  it('a pass the setter can still play at the tape in a jump set is no overpass: the setter goes up for it and the middle keeps its quick (issue #135)', () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    // it would come down to the standing hands 0.4 m over the net: at the top of a set jump, the
    // arms up, it is still on the tape
    t.touch('pass', 1, { x: -1, y: 0.85, z: 6.4 }, { x: SETTER_SPOT.x - 0.14, y: 2.07, z: -0.4 }, 4.4, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.overpass(t.s.sim)).toBe(false);
    expect(t.brain('S').job).toBe('set');
    expect(t.brain('MB').job).not.toBe('block');
    expect(t.brain('MB').hitter!.phase).toBe('approach');
  });

  it('a tight pass out towards the left pin is semi-system and jump-set too: no overpass, the setter goes up for it', () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    // the same pass as above, out towards the left pin (semi-system: left of AI.zones.leftX)
    t.touch('pass', 1, { x: -1, y: 0.85, z: 6.4 }, { x: AI.zones.leftX - 0.5, y: 2.07, z: -0.4 }, 4.4, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.overpass(t.s.sim)).toBe(false);
    expect(t.brain('S').job).toBe('set');
  });

  it('for a setter who does not jump-set, a tight pass is judged at the standing arms: wholly over there, it is an overpass', () => {
    const t = homeTeam();
    t.team.place('offense');
    t.brain('S').setter!.jumps = false;
    const L = t.team.players.get('L')!;
    // played from the floor, the arms up, the whole ball is over by then
    t.touch('pass', 1, { x: -1, y: 0.85, z: 6.4 }, { x: AI.zones.leftX - 0.5, y: 2.07, z: -0.4 }, 4.4, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.overpass(t.s.sim)).toBe(true);
    expect(t.brain('S').job).not.toBe('set');
  });

  it("the quick is timed to the setter's real touch: where and when the team reads it is where and when the set leaves, a pass at the tape too (issue #135)", () => {
    // (a pass to the setter's spot, and one at the tape even at the top of a set jump: met there
    // with the arms up, higher and sooner)
    for (const z of [SETTER_SPOT.z, -0.4]) {
      const s = scene({ seed: 3 });
      const team = s.team(1, {});
      s.place(team, 'offense');
      const S = team.players.get('S')!;
      s.send(
        { from: { x: -1, y: 0.85, z: 6.4 }, to: { x: SETTER_SPOT.x - 0.14, y: 2.07, z }, apex: 4.4 },
        { athlete: team.players.get('L')!, kind: 'pass', side: 1 },
      );
      s.step();
      const read = team.setterTouch(s.sim)!;
      expect(
        s.run(3, () => s.sim.ball.lastTouch?.athlete === S),
        `${z}`,
      ).toBe(true);
      const act = S.action!;
      expect(Math.abs(read.t - act.contactT), `${z}: when`).toBeLessThan(0.03);
      expect(Math.abs(read.at.y - act.contactPoint.y), `${z}: how high`).toBeLessThan(0.06);
    }
  });

  it('the same pass to the setter is set as usual', () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.6, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.overpass(t.s.sim)).toBe(false);
    expect(t.brain('S').job).toBe('set');
  });

  it('a pass the setter calls HELP on, nearest to you: it is your ball (someone always plays it)', () => {
    const t = homeTeam({ you: 'OH2' });
    t.place('offense');
    const L = t.team.players.get('L')!;
    const you = t.team.players.get('OH2')!;
    you.place(-3.4, 8.0, 0);
    // a shanked pass, deep into our left corner: the setter at the net can't get there
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: -3.8, y: 0.75, z: 8.2 }, 5.5, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.read?.call).toBe('help');
    expect(t.team.freeBall(t.s.sim)).toBe(you);
  });

  it("a shanked dig flying metres out of everyone's reach is their point: the setter calls nothing on it", () => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    // off the arms and away, down 8 m outside our left sideline
    t.touch('dig', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: -13, y: 0.75, z: 2.2 }, 4.0, L);
    t.run(AI.setterRead + 0.2);
    expect(t.team.read).toBeNull();
  });

  // A setter calls a set only on a ball it can set. A low first ball that never comes up to its
  // hands can only be got up, with the platform (or a dive): no "GO!", "HUT!" or "HIGH!" on it, and
  // its hitters wait for the high ball that comes off its arms (MatusGib, 2026-12-08). Not: read
  // where it comes down and called as a pass in system, semi-system or out.
  it('a first ball that never comes up to the setter’s hands: the setter calls no set on it (it can only get it up), and its hitters wait for a high ball', () => {
    const low = (apex: number) => {
      const t = homeTeam();
      t.team.place('offense');
      const S = t.team.players.get('S')!;
      const L = t.team.players.get('L')!;
      // a low dig from the back court, down by the setter's spot
      t.touch('dig', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: SETTER_SPOT.x + 0.3, y: 0.75, z: SETTER_SPOT.z + 0.8 }, apex, L);
      t.run(AI.setterRead + 0.05);
      return { read: t.team.read, hands: setterTouchY(S) };
    };
    const under = low(1.6);
    expect(1.6, 'the dig tops out under the hands').toBeLessThan(under.hands);
    expect(under.read?.bumps, 'the setter can only get it up').toBe(true);
    expect(under.read?.call, 'its hitters wait for a high ball').toBe('out');
    // (the same ball high, coming down through the hands: a pass the setter sets, and calls)
    const up = low(4.1);
    expect(up.read?.bumps).toBeFalsy();
    expect(['in', 'semi']).toContain(up.read?.call);
  });

  /** a pass from the back-row outside the setter (away right, at the net) can't get to, down at `to` */
  const helpBall = (to: { x: number; z: number }, apex: number) => {
    const t = homeTeam();
    t.team.place('offense');
    const oh2 = t.team.players.get('OH2')!;
    t.team.players.get('S')!.place(4.0, 0.8, 0);
    t.touch('pass', 1, { x: oh2.pos.x, y: 0.8, z: oh2.pos.z }, { x: to.x, y: 0.75, z: to.z }, apex, oh2);
    t.run(AI.setterRead + 0.2);
    return { t, L: t.team.players.get('L')! };
  };

  it('a pass the setter calls HELP on that the libero gets to a few metres off the net: the libero sets it, a high ball to a pin', () => {
    const { t, L } = helpBall({ x: -2.6, z: 4.0 }, 3.6);
    expect(t.team.read?.call).toBe('help');
    expect(t.brain('L').job).toBe('set');
    expect(t.team.secondBy).toBe(L);
    expect(t.team.freeBall(t.s.sim)).toBeNull();
  });

  it('a shanked pass the libero runs down by the end line is still set to a pin: a much rougher set than one from a few metres off the net', () => {
    const near = helpBall({ x: -2.6, z: 4.0 }, 3.6);
    const far = helpBall({ x: -2.6, z: 8.3 }, 3.6);
    expect(far.t.team.read?.call).toBe('help');
    expect(far.t.brain('L').job).toBe('set');
    expect(far.t.team.secondBy).toBe(far.L);
    expect(far.t.team.freeBall(far.t.s.sim)).toBeNull();
    expect(far.t.brain('L').setter.sloppy).toBeGreaterThan(near.t.brain('L').setter.sloppy + 0.3);
  });

  it('a HELP ball the libero cannot get to either: whoever is closest and gets under it in time sets it', () => {
    const t = homeTeam();
    t.team.place('offense');
    const oh2 = t.team.players.get('OH2')!;
    t.team.players.get('S')!.place(4.0, 0.8, 0);
    // the libero is away in the far corner; the pass comes down by the left-side hitter
    t.team.players.get('L')!.place(4.0, 8.5, 0);
    const oh1 = t.team.players.get('OH1')!;
    t.touch('pass', 1, { x: oh2.pos.x, y: 0.8, z: oh2.pos.z }, { x: oh1.pos.x + 0.5, y: 0.75, z: oh1.pos.z + 0.5 }, 4.5, oh2);
    t.run(AI.setterRead + 0.2);
    expect(t.team.read?.call).toBe('help');
    expect(t.brain('OH1').job).toBe('set');
    expect(t.team.secondBy).toBe(oh1);
    expect(t.team.freeBall(t.s.sim)).toBeNull();
    // a hitter is no setter: never as clean as the libero's easiest
    expect(t.brain('OH1').setter.sloppy).toBeGreaterThanOrEqual(AI.backupSet.otherBase);
    // and the high ball goes to the other pin (the one setting it can't hit it)
    const call = t.team.callSet(t.s.sim, oh1);
    expect(call.hitter).toBe(t.team.players.get('OPP'));
  });

  it('a backup set is harder with less time, further from the setter spot, after a long run, most of all one away from the net', () => {
    const t = homeTeam();
    const L = t.team.players.get('L')!;
    const B = AI.backupSet;
    L.place(0, 5, 0);
    const at = (x: number, z: number) => ({ x, y: 2, z });
    const easy = t.team.backupDifficulty(L, 1.5, at(0.5, 4.2));
    expect(easy).toBe(B.base);
    expect(t.team.backupDifficulty(L, 0.3, at(0.5, 4.2))).toBeGreaterThan(easy);
    expect(t.team.backupDifficulty(L, 1.5, at(-2, 5.5))).toBeGreaterThan(easy);
    // the same 5 m run: across the court, and back towards the end line
    L.place(0, 3.5, 0);
    const across = t.team.backupDifficulty(L, 1.5, at(-4, 0.5 + 3.0));
    L.place(1, 0.9, 0);
    const away = t.team.backupDifficulty(L, 1.5, at(1, 5.9));
    expect(away).toBeGreaterThan(across);
    // barely reached: no set is tried (over `noSet`)
    expect(t.team.backupDifficulty(L, 0.01, at(0.5, 4.2))).toBeGreaterThan(B.noSet);
    // anyone else starts from a rougher set than the libero
    expect(t.team.backupDifficulty(t.team.players.get('OH1')!, 1.5, at(-3.5, 3.5))).toBeGreaterThanOrEqual(B.otherBase);
  });

  it('a second ball nobody could set is just kept up: somewhere in our court off the net, never the same place or the same height twice; yours goes up high behind the 3 m line', () => {
    // (you are our outside at the net; the back-row outside is the team-mate who keeps it up)
    const { sim, rally } = miniRally('OH');
    const team = rally.home;
    const mate = team.players.get('OH2')!;
    team.touches = 1;
    // (played from deep in the left corner)
    sim.ball.launch({ x: -3.5, y: 0.7, z: 7.5 }, { x: 0, y: -2, z: 0 });
    sim.ball.lastTouch = { athlete: team.players.get('L')!, kind: 'dig', t: sim.simTime, side: 1 };
    const target = () => rally.passTarget(mate);
    const ups = Array.from({ length: 60 }, target);
    for (const T of ups) {
      expect(T.z).toBeGreaterThanOrEqual(AI.up.net);
      expect(T.z).toBeLessThanOrEqual(COURT.halfLength + AI.up.out);
      expect(Math.abs(T.x)).toBeLessThanOrEqual(W + AI.up.out);
      const d = Math.hypot(T.x + 3.5, T.z - 7.5);
      expect(d).toBeLessThanOrEqual(AI.up.far + 1e-6);
      expect(T.apex).toBeGreaterThanOrEqual(AI.up.apex[0]);
      expect(T.apex).toBeLessThanOrEqual(AI.up.apex[1]);
    }
    const span = (f: (T: (typeof ups)[number]) => number) => Math.max(...ups.map(f)) - Math.min(...ups.map(f));
    // (it used to be one spot, the middle of the court on the 3 m line, 5.2 m high)
    expect(span((T) => T.x)).toBeGreaterThan(3);
    expect(span((T) => T.z)).toBeGreaterThan(3);
    expect(span((T) => T.apex)).toBeGreaterThan(2);
    // most of them go towards the middle of the court, where the team is
    const mid = (q: { x: number; z: number }) => Math.hypot(q.x, q.z - COURT.halfLength / 2);
    expect(ups.filter((T) => mid(T) < mid({ x: -3.5, z: 7.5 })).length).toBeGreaterThan(40);
    const yours = rally.passTarget(sim.me);
    expect(yours.z).toBeGreaterThan(COURT.attackLine + AI.backRow.clear);
    expect(yours.z).toBeLessThan(4.5);
    expect(yours.apex).toBeGreaterThan(5);
  });

  it("an AI free ball over goes where they aren't: short over the net when they are deep, to a deep corner when they are up", () => {
    const { rally } = miniRally('S');
    const mate = rally.home.players.get('OH1')!;
    rally.home.touches = 2;
    const target = () => rally.passTarget(mate);
    // (their whole team, spread across their court)
    const xs = [-3, -1.8, -0.6, 0.6, 1.8, 3];
    const them = [...rally.away.players.values()];
    // all of them back, deep in their court
    them.forEach((a, i) => a.place(xs[i], -7.5, 0));
    for (let i = 0; i < 5; i++) {
      const T = target();
      expect(T.z).toBeGreaterThan(-3);
      expect(T.z).toBeLessThan(0);
    }
    // all of them up at the net
    them.forEach((a, i) => a.place(xs[i], -1.0, 0));
    for (let i = 0; i < 5; i++) {
      const T = target();
      expect(T.z).toBeLessThan(-6.5);
      expect(Math.abs(T.x)).toBeGreaterThan(2);
    }
  });
});

describe('you set and cannot get there: HELP is called for you (Mini Rally)', () => {
  /** you in `you`'s slot (on its spot in offence), and a pass from the libero down at `to` */
  const yourPass = (to: { x: number; z: number }, o: { you?: Slot; autoHelp?: boolean } = {}) => {
    const t = homeTeam({ you: o.you ?? 'S' });
    t.place('offense');
    t.team.autoHelp = o.autoHelp ?? true;
    const L = t.team.players.get('L')!;
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: to.x, y: 0.75, z: to.z }, 5.5, L);
    return { t, you: t.team.players.get(o.you ?? 'S')! };
  };
  /** a shanked pass, deep into our left corner: no setter at the net gets there */
  const shank = { x: -3.8, z: 8.2 };
  /** 2 m off the net and 1.5 m along it from your spot: a few steps */
  const near = { x: SETTER_SPOT.x - 1.5, z: SETTER_SPOT.z + 2 };

  it('a shank you cannot get to: HELP is called for you when a setter reads the pass, and a team-mate takes the second ball', () => {
    const { t, you } = yourPass(shank);
    t.run(AI.setterRead - 0.05);
    expect(t.team.read).toBeNull();
    expect(t.team.secondBy).toBe(you);
    t.run(0.1);
    expect(t.team.read?.call).toBe('help');
    expect(t.team.read?.setter).toBe(you);
    expect(t.team.secondBy).not.toBe(you);
    expect(t.team.freeBall(t.s.sim)).not.toBe(you);
  });

  it('a pass you can get to is yours: nothing is called for you', () => {
    const { t, you } = yourPass(near);
    t.run(AI.setterRead + 0.2);
    expect(t.team.read).toBeNull();
    expect(t.team.secondBy).toBe(you);
  });

  it('it is judged once, at the read: walking away from the ball after it does not call it', () => {
    const { t, you } = yourPass(near);
    t.run(AI.setterRead + 0.05);
    you.place(4.2, 0.6, 0);
    t.run(0.3);
    expect(t.team.read).toBeNull();
    expect(t.team.secondBy).toBe(you);
  });

  it('a pass only a dive gets to, yours or a team-mate’s, stays yours: nobody is sent sprawling for a ball taken from you', () => {
    // a low pass, the libero's, down in our left back court
    const t = homeTeam({ you: 'S' });
    t.place('offense');
    t.team.autoHelp = true;
    const L = t.team.players.get('L')!;
    const to = { x: -2.5, y: 0.75, z: 4 };
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, to, 3.5, L);
    t.run(AI.setterRead - 0.01);
    // as a setter reads it: you a long way off across the court, one team-mate as far off behind
    // it, the rest at the net on the right
    const you = t.team.players.get('S')!;
    const oh2 = t.team.players.get('OH2')!;
    you.place(to.x + 5.6, to.z, 0);
    oh2.place(to.x - 1.2, to.z + 5.4, 0);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) t.team.players.get(slot)!.place(4, 0.6, 0);
    const pred = t.ball.ensurePrediction(t.s.sim.env);
    const tDown = pred.descendThrough(0.75, t.s.sim.simTime);
    const p = pred.posAt(tDown, { x: 0, y: 0, z: 0 });
    const budget = tDown - t.s.sim.simTime;
    // (the court this is about: on foot neither of you is there in time, with a dive both of you are)
    for (const a of [you, oh2]) {
      expect(t.team.reachTime(a, p)).toBeGreaterThan(budget);
      expect(t.team.reachTime(a, p)).toBeLessThan(budget + AI.pick.dive);
    }
    t.run(0.02);
    expect(t.team.read?.call).toBeUndefined();
    expect(t.team.secondBy).toBe(you);
  });

  it('with Auto help call off the shank stays yours, until you press H', () => {
    const { t, you } = yourPass(shank, { autoHelp: false });
    t.run(AI.setterRead + 0.2);
    expect(t.team.read).toBeNull();
    expect(t.team.secondBy).toBe(you);
    expect(t.team.askHelp()).toBe(true);
    t.run(0.05);
    expect(t.team.read?.call).toBe('help');
  });

  it("a shank out of everyone's reach is their point: nothing is called for you either", () => {
    const { t, you } = yourPass({ x: -13, z: 2.2 });
    t.run(AI.setterRead + 0.2);
    expect(t.team.read).toBeNull();
    expect(t.team.secondBy).toBe(you);
  });

  it('you as the libero, backing up a setter who dug the first ball: HELP is called for you on one you cannot get to', () => {
    const t = homeTeam({ you: 'L' });
    t.place('offense');
    t.team.autoHelp = true;
    const S = t.team.players.get('S')!;
    const you = t.team.players.get('L')!;
    you.place(3.8, 8.4, 0);
    // the setter's dig, off its arms into our front left corner, far across the court from you
    t.touch('dig', 1, { x: S.pos.x, y: 0.8, z: S.pos.z }, { x: -3.8, y: 0.75, z: 1.5 }, 3.2, S);
    t.run(AI.setterRead - 0.05);
    expect(t.team.secondBy).toBe(you);
    t.run(0.1);
    expect(t.team.read?.call).toBe('help');
    expect(t.team.secondBy).not.toBe(you);
  });

  /**
   * A whole Mini Rally with you as the setter: their serve is played until it is over the net, and
   * then our libero's pass goes off into our deep left corner instead. What the drill says about it.
   */
  const shankInARally = (autoHelp: boolean) => {
    const game = headlessGame('rally', 'S');
    game.host.settings.autoHelp = autoHelp;
    const { sim } = game;
    const home = (game.mode as MiniRally).home;
    for (let f = 0; f < 60 * 60; f++) {
      const lt = sim.ball.lastTouch;
      if (lt?.kind === 'serve' && lt.side === -1 && sim.ball.pos.z > 0) break;
      game.frame();
    }
    const L = home.players.get('L')!;
    const from = { x: L.pos.x, y: 0.8, z: L.pos.z };
    const v = { x: 0, y: 0, z: 0 };
    solveApex(from, { x: shank.x, y: 0.75, z: shank.z }, 4.5, { x: 0, y: 0, z: 0 }, v);
    sim.ball.launch(from, v, { x: 0, y: 0, z: 0 }, 0, sim.simTime);
    sim.ball.lastTouch = { athlete: L, kind: 'pass', side: 1, t: sim.simTime };
    const said = game.said.length;
    for (let f = 0; f < 30; f++) game.frame();
    return game.said.slice(said).filter((l) => l.startsWith('call YOU HELP!'));
  };

  it('in a rally the drill says it for you once, over your head, as if you had pressed H', () => {
    expect(shankInARally(true)).toEqual(["call YOU HELP! can't get there out"]);
    expect(shankInARally(false)).toEqual([]);
  });
});

describe('a hard ball is played as well as it can be, and no better (Mini Rally)', () => {
  const avg = (m: number[]) => m.reduce((a, b) => a + b, 0) / m.length;
  /**
   * The libero behind the 3 m line with a setter's brain, the ball as hard to set as `sloppy`, and
   * its call: a high ball to the outside's pin (`toUser`: the outside is you). `drop` drops the
   * ball onto its hands and plays on until it is set (the hands meet it where it comes nearest them).
   */
  const liberoSetting = (sloppy: number, toUser = false, ai?: AiTuning) => {
    const s = scene({ seed: 3 });
    const lane = laneFor('OH', 1);
    const target = { x: lane.x, y: 3.25, z: lane.z };
    const hitter = s.athlete('OH', 1, { x: lane.sx, z: lane.sz }, { user: toUser });
    const passer = s.athlete('OH', 1, { x: 0, z: 8.5 });
    const L = s.athlete(
      'L',
      1,
      { x: 0, z: 4 },
      {
        brain: (a) => {
          if (ai) a.ai = ai;
          const sb = new SetterBrain(a, { x: 0, z: 4 }, Math.PI / 2);
          sb.sloppy = sloppy;
          sb.call = () => ({ target, apex: target.y + lane.apexAbove, hitter });
          return sb;
        },
      },
    );
    const drop = () => {
      L.place(0, 4);
      s.send({ from: { x: -0.14, y: L.height + 0.22, z: 4 }, v: { x: 0, y: -2, z: 0 } }, { athlete: passer, kind: 'pass', side: 1 });
      s.run(0.2, () => s.sim.ball.lastTouch?.athlete === L);
    };
    return { s, L, target, drop };
  };
  /**
   * `n` sets by the libero from behind the 3 m line to the outside's pin, `sloppy` as hard as the
   * ball made it: how far each passes from where it was meant to meet the hitter's hand
   */
  const liberoSets = (sloppy: number, toUser: boolean, n = 30, ai?: AiTuning) => {
    const { s, L, target, drop } = liberoSetting(sloppy, toUser, ai);
    const misses: number[] = [];
    for (let i = 0; i < n; i++) {
      // the ball drops onto the libero's hands
      drop();
      expect(s.sim.ball.lastTouch?.athlete).toBe(L);
      // where the set comes down through the hitter's contact height
      const b = makeBall();
      Object.assign(b.p, s.sim.ball.state.p);
      Object.assign(b.v, s.sim.ball.state.v);
      for (let k = 0; k < 4 * SIM.hz && !(b.v.y < 0 && b.p.y < target.y); k++) stepBall(b, DT, s.sim.env, []);
      misses.push(Math.hypot(b.p.x - target.x, b.p.z - target.z));
    }
    return misses;
  };

  it("the libero's set off a hard ball misses its hitter: a hard ball can't be set perfectly", () => {
    expect(avg(liberoSets(0, false))).toBeLessThan(0.2);
    expect(avg(liberoSets(1, false))).toBeGreaterThan(0.6);
  });

  it('however rough, a backup set is still a high ball: it never comes off flat, a line drive over the net', () => {
    const { s, target, drop } = liberoSetting(1);
    for (let i = 0; i < 60; i++) {
      drop();
      const b = makeBall();
      Object.assign(b.p, s.sim.ball.state.p);
      Object.assign(b.v, s.sim.ball.state.v);
      let top = b.p.y;
      for (let k = 0; k < 2 * SIM.hz && b.v.y > 0; k++) {
        stepBall(b, DT, s.sim.env, []);
        top = Math.max(top, b.p.y);
      }
      // (the setter's own apex wobble on top: a few centimetres)
      expect(top).toBeGreaterThan(target.y + AI.backupSet.minApex - 0.25);
    }
  });

  it('a set to you misses as a set to an AI hitter does: no special treatment (MatusGib, 2026-12-13)', () => {
    expect(liberoSets(1, true)).toEqual(liberoSets(1, false));
    expect(liberoSets(0, true)).toEqual(liberoSets(0, false));
  });

  it("at Rec a backup's set to you off a hard ball comes down on its spot (`AI.setToYou`); to an AI hitter it still misses", () => {
    const rec = tuningFor('rec', 'yours');
    expect(Math.max(...liberoSets(1, true, 20, rec))).toBeLessThan(0.03);
    expect(avg(liberoSets(1, false, 20, rec))).toBeGreaterThan(0.6);
  });

  it('an AI dive keeps the ball alive and no more: it pops up somewhere toward the middle, never the same place twice, not to the setter; your own dive still passes to the setter', () => {
    // (you are our libero; the team-mate who dives is the back-row outside)
    const { sim, rally } = miniRally('L');
    const mate = rally.home.players.get('OH2')!;
    const at = { x: 4, y: 0.35, z: 8 };
    sim.ball.launch(at, { x: 2, y: -4, z: 3 });
    sim.ball.lastTouch = { athlete: rally.away.players.get('OH1')!, kind: 'spike', t: sim.simTime, side: -1 };
    mate.state = 'dive';
    const target = () => rally.passTarget(mate);
    const ups = Array.from({ length: 40 }, target);
    const fromMid = (q: { x: number; z: number }) => Math.hypot(q.x, q.z - COURT.halfLength / 2);
    const U = AI.diveUp;
    for (const q of ups) {
      const d = Math.hypot(q.x - at.x, q.z - at.z);
      expect(d).toBeGreaterThanOrEqual(U.carry[0] - 1e-6);
      expect(d).toBeLessThanOrEqual(U.carry[1] + 1e-6);
      expect(fromMid(q)).toBeLessThan(fromMid(at));
      expect(q.apex).toBeGreaterThanOrEqual(at.y + U.apex[0]);
      expect(q.apex).toBeLessThanOrEqual(at.y + U.apex[1]);
    }
    expect(Math.max(...ups.map((q) => q.x)) - Math.min(...ups.map((q) => q.x))).toBeGreaterThan(1.5);
    expect(Math.max(...ups.map((q) => q.apex)) - Math.min(...ups.map((q) => q.apex))).toBeGreaterThan((U.apex[1] - U.apex[0]) / 2);
    sim.me.state = 'dive';
    const yours = rally.passTarget(sim.me);
    expect(yours.apex).toBeGreaterThan(at.y + U.apex[1] + 0.5);
    expect(Math.abs(yours.z)).toBeLessThan(2.5);
  });

  it('a setter who gets there after the ball has dropped below their hands digs it up (platform or dive) instead of watching it drop', () => {
    const t = homeTeam();
    const S = t.team.players.get('S')!;
    S.place(2, 2.5, 0);
    // a pass that got away: 1.5 m beside the setter, already under the hands, going away
    t.put({ x: 3.5, y: S.height - 0.1, z: 2.5 }, { x: 1.2, y: 0, z: 0 }, t.team.players.get('OH2')!);
    // (seen a while ago)
    t.ball.lastTouch!.t -= 1;
    const dug = t.sent('S', 'set', 0.6, () => S.action?.kind === 'pass' || S.state === 'dive');
    expect(dug).toBe(true);
  });

  it('a low pass the setter gets near but never under the hands, coming down at its knees, is dug, not watched (the hands would never meet it)', () => {
    const s = scene({ seed: 3 });
    const team = s.team(1, { place: 'offense' });
    const S = team.players.get('S')!;
    const MB = team.players.get('MB')!;
    S.place(-2.2, 3.2, 0);
    MB.place(-0.5, 0.6, 0);
    // a low pass (apex 1.6 m) coming down beside the setter's feet: half a metre across the floor
    // from it on the way down, well under the hands
    s.send(
      { from: { x: -0.3, y: 0.8, z: 0.4 }, to: { x: S.pos.x - 1.3, y: 0.3, z: S.pos.z + 0.6 }, apex: 1.6 },
      { athlete: MB, kind: 'pass', side: 1 },
    );
    let played = false;
    s.run(2, () => {
      played = s.sim.ball.lastTouch?.athlete === S;
      return played || s.sim.ball.pos.y < 0.15;
    });
    expect(played).toBe(true);
  });

  it("a low dig that tops out under the setter's hands is gone for as soon as it is read, not waited for until it has dropped", () => {
    const s = scene({ seed: 3 });
    const team = s.team(1, { place: 'offense' });
    const S = team.players.get('S')!;
    const OH1 = team.players.get('OH1')!;
    S.place(1.1, 0.65, 0);
    OH1.place(-1.1, 5.4, 0);
    // dug up from the back row to 1.5 m, coming down 2.6 m behind the setter (all-AI rally, seed 5)
    s.send({ from: { x: -1.08, y: 0.58, z: 5.13 }, to: { x: 0.6, y: 0.2, z: 3.1 }, apex: 1.5 }, { athlete: OH1, kind: 'dig', side: 1 });
    let played = false;
    s.run(2, () => {
      played = s.sim.ball.lastTouch?.athlete === S;
      return played || s.sim.ball.pos.y < 0.15;
    });
    expect(played).toBe(true);
  });
});

describe('early transition (Mini Rally)', () => {
  it('on their free ball the setter releases to the net and the front row leaves the net to approach', () => {
    const t = homeTeam();
    t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: -1.5, y: 0.8, z: 5.5 }, 5.5);
    t.run(0.1 + AI.transition.read);
    const S = t.brain('S');
    expect(S.job).toBe('base');
    const target = t.team.formSpot('offense', 'S');
    expect(S.spot).toEqual(target);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job, slot).toBe('attack');
  });

  /** their first ball, then their second: `second` ('set', or 'pass' for a bump-up) to their own 3 m line */
  const theirSecond = (second: 'set' | 'pass', o: Parameters<typeof homeTeam>[0] = {}) => {
    const t = homeTeam(o);
    // (with their team on the court, their libero digs and their setter plays the second)
    t.touch('dig', -1, { x: 0, y: 0.8, z: -6 }, { x: 1, y: 2.4, z: -2 }, 4.5, t.away?.players.get('L') ?? t.theirs);
    t.run(0.2);
    t.touch(second, -1, { x: 1, y: 1.0, z: -2 }, { x: 0.5, y: 0.8, z: -3.4 }, 5.0, t.away?.players.get('S') ?? t.theirs);
    return t;
  };

  it('their second ball is bumped up, not set: we call the free ball before it is sent over, the setter releases, the front row drops off the net, the back row splits the court', () => {
    const t = theirSecond('pass');
    // not before it has been read
    t.run(AI.transition.read - 0.05);
    expect(t.team.freeCall).toBe(false);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job, slot).not.toBe('attack');
    t.run(0.15);
    expect(t.team.freeCall).toBe(true);
    expect(t.brain('S').spot).toEqual(t.team.formSpot('offense', 'S'));
    for (const slot of ['OH1', 'MB', 'OPP'] as const) {
      expect(t.brain(slot).job, slot).toBe('attack');
      expect(t.brain(slot).spot, slot).toEqual(t.team.formSpot('offense', slot));
    }
    // the libero in the middle of the court behind them, the back-row outside beside it
    const L = t.brain('L').spot;
    const oh2 = t.brain('OH2').spot;
    expect(Math.abs(L.x)).toBeLessThan(2);
    expect(L.z).toBeGreaterThan(4.5);
    expect(L.z).toBeLessThan(6.5);
    expect(oh2.x).toBeGreaterThan(L.x + 2);
    expect(oh2.z).toBeLessThan(7);
  });

  it('their second ball is a set: nobody leaves the net, it is an attack coming', () => {
    const t = theirSecond('set');
    t.run(AI.transition.read + 0.2);
    expect(t.team.freeCall).toBe(false);
    expect(t.brain('MB').job).toBe('block');
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job, slot).not.toBe('attack');
    expect(t.brain('S').spot).not.toEqual(t.team.formSpot('offense', 'S'));
  });

  it('their set comes down far off the net (out of system): nobody can hit it hard, so we call FREE and walk off the net (#133)', () => {
    const t = homeTeam();
    t.touch('dig', -1, { x: 0, y: 0.8, z: -6 }, { x: 1, y: 2.4, z: -2 }, 4.5);
    t.run(0.2);
    // a set that comes down 6 m off their net, behind their own 3 m line
    t.touch('set', -1, { x: 1, y: 1.0, z: -2 }, { x: 0.5, y: 0.8, z: -6.0 }, 5.0);
    t.run(AI.transition.read + 0.05);
    expect(t.team.freeCall).toBe(true);
    expect(t.team.situation).toBe('theirFree');
    // there is time: the front row walks off the net, nobody sprints
    let sprinted = false;
    t.run(0.8, () => {
      for (const slot of ['OH1', 'MB', 'OPP'] as const) {
        expect(t.brain(slot).job, slot).toBe('attack');
        sprinted ||= t.team.players.get(slot)!.cmd.sprint;
      }
    });
    expect(sprinted).toBe(false);
  });

  it('the same set off the net from their jump setter: FREE is called while the setter is still in the air (only a swing calls it off, #133)', () => {
    const t = homeTeam({ away: {} });
    const setter = t.s.sim.athletes.find((a) => a.side === -1 && a.role === 'S')!;
    t.touch('dig', -1, { x: 0, y: 0.8, z: -6 }, { x: 1, y: 2.4, z: -2 }, 4.5);
    t.run(0.2);
    t.touch('set', -1, { x: 1, y: 1.0, z: -2 }, { x: 0.5, y: 0.8, z: -6.0 }, 5.0, setter);
    // (their setter went up for it, and is not down yet: it has played its touch, and can't hit this one)
    const up = () => {
      setter.state = 'air';
      setter.pos.y = 0.4;
      setter.vel.y = 0;
    };
    up();
    t.run(AI.transition.read + 0.05, up);
    expect(setter.state).toBe('air');
    expect(t.team.freeCall).toBe(true);
  });

  it('their set with nobody running in to hit it: called FREE as it comes down to hitting height, not before (#133)', () => {
    const t = theirSecond('set');
    let calledAt = -1;
    t.run(2.0, () => {
      if (calledAt < 0 && t.team.freeCall) calledAt = t.s.sim.simTime;
    });
    expect(calledAt).toBeGreaterThan(0);
    // not on the set itself: a set is an attack until nobody comes for it
    expect(calledAt - (t.ball.lastTouch?.t ?? 0)).toBeGreaterThan(AI.transition.read + 0.2);
  });

  it('the same set with their hitter running in: an attack, and we stay at the net (#133)', () => {
    const t = theirSecond('set');
    t.run(2.0, () => {
      approaching(t);
      expect(t.team.freeCall).toBe(false);
    });
  });

  /**
   * One of theirs is a player: `press` seconds into their second ball they go up from where they
   * stand and, `swing` seconds after that, swing. Call it after every step.
   */
  const goesUp = (t: ReturnType<typeof homeTeam>, a: Athlete, press: number, swing = Infinity) => {
    const t0 = t.s.sim.simTime;
    let next = 0;
    // (one press and one let-go each: the jump held through the plant, the swing a full wind-up long)
    const keys = [
      { at: press, pressed: ['jump'], held: ['jump'] },
      { at: press + swing, pressed: ['attack'], held: ['attack'] },
      { at: press + swing + 0.1, released: ['attack'] },
    ] as const;
    return () => {
      const k = keys[next];
      if (!k || t.s.sim.simTime - t0 < k.at) return;
      next++;
      const none = idleIntent();
      t.s.sim.seatOf(a)!.hear(DT, {
        ...none,
        yaw: Math.PI,
        pressed: 'pressed' in k ? [...k.pressed] : [],
        held: 'held' in k ? [...k.held] : [],
        released: 'released' in k ? [...k.released] : [],
      });
    };
  };

  it('a bumped second ball one of theirs goes up to hit after all: we stay in defence', () => {
    // (their outside is a player: under the ball as it comes down, they go up in time to meet it)
    const t = theirSecond('pass', { away: { you: 'OH1' } });
    const theirs = t.theirs;
    theirs.place(0.5, -3.6, Math.PI);
    const hands = goesUp(t, theirs, 0.6);
    t.run(0.6, hands);
    expect(t.team.freeCall).toBe(true);
    // seen going up for it (`AI.hitterRead.plant` into the plant), and until they come down
    t.run(AI.hitterRead.plant + 0.05, hands);
    t.run(0.5, () => {
      hands();
      expect(theirs.state === 'load' || theirs.state === 'air').toBe(true);
      expect(t.team.freeCall).toBe(false);
    });
  });

  it('one of theirs jumps where the ball is not (they can never meet it): it is a free ball all the same', () => {
    // (their middle is a player at the net, the ball coming down on the 3 m line behind them)
    const t = theirSecond('pass', { away: { you: 'MB' } });
    const mb = t.away!.players.get('MB')!;
    mb.place(3, -0.6, Math.PI);
    const hands = goesUp(t, mb, 0);
    t.run(AI.transition.read + 0.05, hands);
    expect(mb.state === 'load' || mb.state === 'air').toBe(true);
    expect(t.team.freeCall).toBe(true);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job, slot).toBe('attack');
  });

  it('one of theirs goes up for it, swings and misses: nobody can hit it now, and it is a free ball (their set too)', () => {
    // (a swing well before the ball is down to them; the last is wound up in the plant already)
    for (const [second, swing] of [
      ['pass', 0.4],
      ['set', 0.4],
      ['pass', 0.12],
    ] as const) {
      const t = theirSecond(second, { away: { you: 'OH1' } });
      const theirs = t.theirs;
      theirs.place(0.5, -3.6, Math.PI);
      const hands = goesUp(t, theirs, 0.6, swing);
      const missed = () => t.s.touches.some(({ ev }) => ev.athlete === theirs && ev.grade === 'Miss');
      let heldOff = false;
      for (let i = 0; i < 2 / DT && !missed(); i++) {
        t.run(DT, hands);
        heldOff ||= !t.team.freeCall && theirs.state === 'air';
      }
      expect(missed(), second).toBe(true);
      expect(heldOff, second).toBe(true);
      // the ball is still up, on their side: we have seen the arm go through under it
      t.run(AI.reactionTime + 0.02, hands);
      expect(t.ball.pos.y, second).toBeGreaterThan(1);
      expect(t.team.freeCall, second).toBe(true);
    }
  });

  it('you run in and hit a high set from out of system: they never take it for a free ball, and they block', () => {
    // (player report, 2026-12-26: the block backed off as they swung. A player takes off up to about
    // 1 m short of the ball or to the side of it, and still gets there: `AI.freeRead.meet`. The last
    // one also clicks Hit on the run-up, and swings late: that click is not their swing at the ball)
    let hits = 0;
    for (const [back, click] of [
      [3.8, false],
      [4.0, false],
      [4.2, false],
      [4.0, true],
    ] as const) {
      const h = headlessGame('rally', 'OH', 1);
      const { sim, seat } = h;
      const rally = h.mode as MiniRally;
      const me = seat.athlete;
      const { ball } = sim;
      // our first ball is up on our side: the second is a high set to you at the pin
      const passed = () => sim.ballLive && ball.lastTouch?.side === 1 && rally.home.touches === 1 && ball.pos.z > 1.5;
      for (let f = 0; f < 60 * 60 && !(passed() && ball.lastTouch!.athlete !== me && sim.simTime - ball.lastTouch!.t > 0.7); f++) h.frame();
      expect(passed()).toBe(true);
      const S = rally.home.players.get('S')!;
      const setter = ball.lastTouch!.athlete === S ? rally.home.players.get('L')! : S;
      const from = { x: ball.pos.x, y: Math.max(ball.pos.y, 1.2), z: ball.pos.z };
      const v = { x: 0, y: 0, z: 0 };
      solveApex(from, { x: -3.2, y: 3, z: 1.1 }, 6, { x: 0, y: 0, z: 0 }, v);
      ball.launch(from, v, { x: 0, y: 0, z: 0 }, 0, sim.simTime);
      const set = { athlete: setter, kind: 'set' as const, t: sim.simTime, side: 1 as const };
      ball.lastTouch = set;
      sim.judge.arm(ball);
      rally.home.onSet(me);
      seat.place(-3.6, 1.1 + back, 0);
      const meet = ball.ensurePrediction(sim.env).descendThrough(3.05, sim.simTime) - sim.simTime;
      // the approach, the jump and the swing, on the frames a hitter in time makes them
      const jump = Math.round((meet - 0.55) * 60);
      const swing = Math.round(meet * 60);
      const attacks = click
        ? [
            { down: jump - 20, up: jump - 17 },
            { down: jump + 30, up: swing },
          ]
        : [{ down: jump + 12, up: swing }];
      let free = false;
      for (let f = 0; f <= swing + 12 && ball.lastTouch === set; f++) {
        free ||= rally.away.freeCall;
        const running = f > jump - 42 && f < jump;
        h.frame({
          ...idleIntent(),
          moveZ: running ? -1 : 0,
          steering: running,
          sprint: running,
          pressed: [...(f === jump ? (['jump'] as const) : []), ...(attacks.some((a) => f === a.down) ? (['attack'] as const) : [])],
          held: [
            ...(f >= jump && f < jump + 18 ? (['jump'] as const) : []),
            ...(attacks.some((a) => f >= a.down && f < a.up) ? (['attack'] as const) : []),
          ],
          released: [...(f === jump + 18 ? (['jump'] as const) : []), ...(attacks.some((a) => f === a.up) ? (['attack'] as const) : [])],
        });
      }
      if (ball.lastTouch?.athlete === me) hits++;
      expect(free, `${back} m${click ? ', a click on the run-up' : ''}`).toBe(false);
      expect(rally.away.frontRow().filter((o) => o.state === 'air' && o.action?.kind === 'block').length, `${back} m`).toBeGreaterThan(1);
    }
    expect(hits).toBe(4);
  });

  it('their free ball: the libero takes the one it gets to comfortably, even dropping in front of the middle; not one it would have to chase', () => {
    const t = homeTeam();
    const mb = t.team.players.get('MB')!;
    // a high, slow free ball coming down 3 m off the net near the middle: the middle is closest
    t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: mb.pos.x - 0.6, y: 0.8, z: 3.0 }, 7.0);
    t.run(0.1);
    expect(t.brain('L').job).toBe('receive');
    expect(t.brain('MB').job).not.toBe('receive');
    // a flat, quick one to the far front corner: the libero would be late, the nearest player plays it
    const q = homeTeam();
    const opp = q.team.players.get('OPP')!;
    q.touch('pass', -1, { x: 3, y: 2.2, z: -1.5 }, { x: opp.pos.x + 0.3, y: 0.8, z: 1.6 }, 3.0);
    q.run(0.1);
    expect(q.brain('L').job).not.toBe('receive');
    expect(q.brain('OPP').job).toBe('receive');
  });

  it('the setter never takes their free ball: one dropping at its feet is passed by the next closest, and the setter sets it', () => {
    for (const at of [
      { x: 2.8, z: 6.2 },
      { x: 3.6, z: 7.6 },
      { x: 1.9, z: 5.2 },
    ]) {
      const t = homeTeam();
      const S = t.team.players.get('S')!;
      // (the setter is in right back in defence: a free ball right onto it, and around it)
      t.touch('pass', -1, { x: 0, y: 1.0, z: -5 }, { x: at.x, y: 0.8, z: at.z }, 6.5);
      t.run(0.6);
      expect(t.team.receiver, `${at.x}, ${at.z}`).not.toBeNull();
      expect(t.team.receiver).not.toBe(S);
      expect(t.brain('S').job).not.toBe('receive');
      // it is on its way to the net to set
      expect(t.brain('S').spot).toEqual(t.team.formSpot('offense', 'S'));
    }
    // (a quick, flat one dropping by the setter that nobody else gets to in time is the setter's:
    // dug, and someone else sets)
    const q = homeTeam();
    q.touch('pass', -1, { x: 0, y: 2.2, z: -1.5 }, { x: 3.6, y: 0.8, z: 7.6 }, 3.0);
    q.run(0.3);
    expect(q.team.receiver).toBe(q.team.players.get('S'));
    // (their attack at the setter is still the setter's to dig)
    const h = homeTeam();
    const S = h.team.players.get('S')!;
    h.spike({ x: -4, y: 3.25, z: -0.9 }, { x: S.pos.x, y: 0.1, z: S.pos.z }, 20);
    h.run(0.3);
    expect(h.team.receiver).toBe(S);
  });

  it('a free ball over from more than 6 m off the net is bumped, never played overhand; nearer the net it can be', () => {
    const forms = (z: number) => {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 12; seed++) {
        const t = homeTeam({ seed });
        const L = t.team.players.get('L')!;
        const mate = t.team.players.get('OH2')!;
        L.place(0, z, 0);
        // our second ball, kept up high: it comes down slowly right onto the libero
        t.team.touches = 2;
        t.touch('pass', 1, { x: 2, y: 1.0, z: z - 2 }, { x: 0, y: 1.0, z: z - 0.1 }, 5.5, mate);
        const b = t.brain('L');
        t.run(1.6, () => {
          b.job = 'free';
          const act = L.action;
          if (act?.kind === 'pass') seen.add(act.form);
        });
      }
      return seen;
    };
    const deep = forms(AI.freeOver.bumpFrom + 1);
    expect(deep.has('platform')).toBe(true);
    expect(deep.has('hands')).toBe(false);
    expect(forms(AI.freeOver.bumpFrom - 2).has('hands')).toBe(true);
  });

  it('on a soft block the passer can get to easily, the setter releases; on a hard hit the setter releases and the front row leaves the net once it reads the hit', () => {
    const t = homeTeam();
    const mb = t.team.players.get('MB')!;
    // a soft block pops the ball up and back into our court
    t.touch('block', 1, { x: 0.3, y: 2.7, z: 0.3 }, { x: -1.5, y: 0.8, z: 5.0 }, 4.3, mb);
    t.run(0.1 + AI.transition.read);
    expect(t.brain('S').spot).toEqual(t.team.formSpot('offense', 'S'));

    const h = homeTeam();
    lineHitter(h);
    setOutside(h);
    h.run(1.1);
    const lane = laneFor('OH', -1);
    h.spike({ x: lane.x, y: 3.25, z: lane.z }, { x: -1.5, y: 0.1, z: 5.5 }, 22);
    h.run(D.hitReact - 3 * D.hitReactSd - 0.02);
    // nobody can leave before they have seen the hit
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(h.brain(slot).job, slot).not.toBe('attack');
    h.run(6 * D.hitReactSd + 0.1);
    // the setter releases even on a hard hit (it reads the dig isn't its own)
    expect(h.brain('S').spot).toEqual(h.team.formSpot('offense', 'S'));
    // and the front row transitions off the net to approach (a blocker still in the air: as it lands)
    for (const slot of ['OH1', 'MB', 'OPP'] as const) {
      if (h.team.players.get(slot)!.airborne) continue;
      expect(h.brain(slot).job, slot).toBe('attack');
      expect(h.brain(slot).spot, slot).toEqual(h.team.formSpot('offense', slot));
    }
  });
});

describe('the front row transitions after every block (Mini Rally)', () => {
  it('blockers back on the floor after their hit got by leave the net for their approach starts', () => {
    const t = homeTeam();
    const front = ['OH1', 'MB', 'OPP'] as const;
    for (const slot of front) t.team.players.get(slot)!.place(t.team.formSpot('defense', slot).x, 0.7, 0);
    // their hit off our block's hands, dropping deep into our court
    const mb = t.team.players.get('MB')!;
    t.touch('block', 1, { x: 0.3, y: 3.0, z: 0.3 }, { x: 1.5, y: 0.1, z: 7.5 }, 3.4, mb);
    t.run(1.2);
    for (const slot of front) {
      const a = t.team.players.get(slot)!;
      if (a === t.team.receiver) continue;
      expect(t.brain(slot).job, slot).toBe('attack');
      // off the net, on the way to (or at) the approach start
      expect(Math.abs(a.pos.z), slot).toBeGreaterThan(1.8);
    }
  });

  it('a ball our block sends back over: the blockers stay at the net to block again', () => {
    const t = homeTeam();
    const front = ['OH1', 'MB', 'OPP'] as const;
    for (const slot of front) t.team.players.get(slot)!.place(t.team.formSpot('defense', slot).x, 0.7, 0);
    const mb = t.team.players.get('MB')!;
    t.touch('block', 1, { x: 0.3, y: 3.0, z: 0.1 }, { x: 0.5, y: 0.1, z: -4.0 }, 3.3, mb);
    t.run(0.8);
    for (const slot of front) {
      expect(t.brain(slot).job, slot).not.toBe('attack');
      expect(Math.abs(t.team.players.get(slot)!.pos.z), slot).toBeLessThan(1.2);
    }
  });

  it('a middle still at the net when the dig goes up backs off it before running the quick: no standing quick', () => {
    const t = homeTeam();
    const mb = t.team.players.get('MB')!;
    const L = t.team.players.get('L')!;
    mb.place(0, 0.7, 0);
    // our libero digs it high to the setter's spot: about 1.3 s in the air
    const at = { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z };
    t.touch('dig', 1, { x: L.pos.x, y: 0.7, z: L.pos.z }, at, 5.2, L);
    const hb = t.brain('MB').hitter!;
    let maxOff = 0;
    let started = -1;
    t.run(1.6, () => {
      if (hb.phase === 'ready') maxOff = Math.max(maxOff, Math.abs(mb.pos.z));
      if (started < 0 && hb.phase === 'approach' && mb.speed > 0.5) started = Math.abs(mb.pos.z);
    });
    expect(maxOff).toBeGreaterThanOrEqual(AI.transition.approachOff);
    expect(started).toBeGreaterThan(AI.transition.approachOff - 0.3);
  });
});

describe('covering our hitter (Mini Rally)', () => {
  /** our pass, then the setter's high ball to `slot`; run until the cover is set up */
  const setTo = (slot: 'OH1' | 'OPP') => {
    const t = homeTeam();
    t.team.place('offense');
    // (the set is sent here a moment after the pass, long before the pass would be at the setter:
    // the hitters' runs are timed to the pass, so they don't run their approaches here)
    for (const b of t.team.brains.values()) if (b.hitter) b.hitter.enabled = false;
    const S = t.team.players.get('S')!;
    const hitter = t.team.players.get(slot)!;
    const lane = laneFor(slot === 'OH1' ? 'OH' : 'OPP', 1);
    t.touch('pass', 1, { x: 0, y: 1, z: 6 }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, t.team.players.get('L')!);
    t.run(0.05);
    t.touch('set', 1, { x: S.pos.x, y: 2.5, z: S.pos.z }, { x: lane.x, y: 3.25, z: lane.z }, 3.25 + lane.apexAbove, S);
    t.team.onSet(hitter);
    t.run(AI.cover.read - 0.04);
    // nobody covers before they have seen the set go
    expect([...t.team.brains.values()].filter((b) => b.job === 'cover')).toHaveLength(0);
    t.run(0.45);
    const covers = [...t.team.brains.values()].filter((b) => b.job === 'cover');
    expect(covers).toHaveLength(5);
    expect(covers.map((b) => b.athlete)).not.toContain(hitter);
    // everyone on the way there, and nobody in front of the middle at the net
    for (const b of covers) {
      expect(b.spot.z).toBeGreaterThanOrEqual(AI.cover.net - 0.01);
      const a = b.athlete;
      expect(Math.hypot(a.pos.x - b.spot.x, a.pos.z - b.spot.z) < 0.4 || a.speed > 1, t.team.slotOf(a)).toBe(true);
    }
    const spot = (s: Slot) => {
      expect(t.brain(s).job, s).toBe('cover');
      return t.brain(s).spot;
    };
    return { t, lane, spot };
  };

  it('on a set to the outside: the middle at the net inside the hitter, the setter on the 3 m line, the left back behind on the sideline, two deep', () => {
    const { lane, spot } = setTo('OH1');
    const mb = spot('MB');
    const s = spot('S');
    const l = spot('L');
    expect(mb.z).toBeLessThan(1.5);
    expect(mb.x).toBeGreaterThan(lane.x + 1);
    expect(s.z).toBeCloseTo(3, 0);
    expect(s.x).toBeGreaterThan(lane.x);
    expect(s.x).toBeLessThan(mb.x);
    expect(l.x).toBeLessThan(-COURT.halfWidth + 1.2);
    expect(l.z).toBeGreaterThan(2.5);
    expect(l.z).toBeLessThan(4.5);
    // the middle back down the line, the opposite cross court
    expect(spot('OH2').z).toBeGreaterThan(5.5);
    expect(spot('OPP').z).toBeGreaterThan(5.5);
    expect(spot('OH2').x).toBeLessThan(spot('OPP').x);
  });

  it('on a set to the opposite, the middle back comes over behind the hitter (the setter has left right back)', () => {
    const { lane, spot } = setTo('OPP');
    expect(spot('MB').x).toBeLessThan(lane.x - 1);
    expect(spot('S').z).toBeCloseTo(3, 0);
    const mbk = spot('OH2');
    expect(mbk.x).toBeGreaterThan(COURT.halfWidth - 1.2);
    expect(mbk.z).toBeGreaterThan(2.5);
    expect(mbk.z).toBeLessThan(4.5);
  });
});

describe('the libero keeps out of the pipe (Mini Rally, issue #186)', () => {
  it('a libero who passed between the pipe hitter and its run steps out of the run away from the hitter, never across in front of it', () => {
    // (a serve in the seam, passed by the libero a step to its own side of where the pipe's run
    // starts, with the back-row outside further out on that side: seed 3 of the match at Club,
    // 14.9 s. The libero went back to its own side, through the hitter coming in for its run, 0.8 m
    // in front of it; at College as often, 6 times in 20 matches to Club's 5)
    const t = homeTeam();
    t.team.place('receive');
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    const run = laneFor('L', 1).sx;
    L.place(run - 0.25, 4.7, 0);
    P.place(run - 1.4, 5.55, 0);
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, L);
    let was = Math.sign(L.pos.x - P.pos.x);
    const crossed: string[] = [];
    t.run(1.5, () => {
      const now = Math.sign(L.pos.x - P.pos.x);
      // (the home side's net is at z 0: in front of the hitter is nearer it)
      if (now !== 0 && now !== was && L.pos.z < P.pos.z)
        crossed.push(`${t.s.sim.simTime.toFixed(2)} s, ${(P.pos.z - L.pos.z).toFixed(1)} m in front of it`);
      if (now !== 0) was = now;
    });
    expect(t.brain('OH2').job).toBe('attack');
    expect(crossed).toEqual([]);
    // and out of the run: beside it, on the side away from the hitter
    expect(L.pos.x - run).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  /**
   * Play `seconds` and list every time the libero crossed from one side of the pipe hitter to the
   * other in front of it, in its run (`LANES.L`: straight at the net from where it starts), the
   * libero the one that moved across: the match's own count (tests/match.test.ts, issue #186).
   */
  const crossings = (t: ReturnType<typeof homeTeam>, seconds: number, each?: () => void) => {
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    const run = LANES.L.sz - LANES.L.z;
    let was = Math.sign(L.pos.x - P.pos.x);
    let lx = L.pos.x;
    let px = P.pos.x;
    const crossed: string[] = [];
    t.run(seconds, () => {
      each?.();
      const now = Math.sign(L.pos.x - P.pos.x);
      // (the home side's net is at z 0: in front of the hitter is nearer it)
      const ahead = P.pos.z - L.pos.z;
      const moved = Math.abs(L.pos.x - lx) > Math.abs(P.pos.x - px);
      if (now !== 0 && now !== was && moved && ahead > 0 && ahead < run)
        crossed.push(`${t.s.sim.simTime.toFixed(2)} s, ${ahead.toFixed(1)} m in front of it`);
      if (now !== 0) was = now;
      lx = L.pos.x;
      px = P.pos.x;
    });
    return crossed;
  };

  it('a libero running across the run as our attack starts carries on out of it the way it is going, and does not stop in it and come back across in front of the hitter', () => {
    // (seed 38 of the match at Club, 215.4 s: sent at a run to back up a dive for their tip, the
    // libero was crossing the run 4.4 m in front of the back-row outside, at 5 m/s, when the
    // opposite dug it. It went back to its own side, the way it came, and crossed again 2.7 m in
    // front of the hitter coming in for its run. A body at that speed needs 0.65 m to stop)
    const t = homeTeam();
    t.team.place('defense');
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    const O = t.team.players.get('OPP')!;
    L.place(-0.36, 3.76, 0);
    L.vel.set(5.1, 0, -1.8);
    P.place(-0.27, 8.18, 0);
    t.touch('dig', 1, { x: O.pos.x, y: 0.8, z: O.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, O);
    const crossed = crossings(t, 1.5);
    expect(t.brain('OH2').job).toBe('attack');
    expect(crossed).toEqual([]);
    // out of the run on the side it was going: the right
    expect(L.pos.x - LANES.L.sx).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  it('a libero who passed deep behind the pipe hitter goes round behind it to its own side, never round the front of it', () => {
    // (seed 29 of the match at Club, 88.5 s: the libero ran down their tip and passed it deep, on
    // the right of the run's line, as the back-row outside walked across in front of it to where
    // its run starts. On its way to left back it went round the front of the hitter, 0.6 m in
    // front of it, standing at the start of its run)
    const t = homeTeam();
    t.team.place('defense');
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    L.place(0.6, 8.15, 0);
    L.vel.set(2.1, 0, 2.5);
    P.place(1.06, 6.11, 0);
    P.vel.set(-2.9, 0, -1.1);
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: 1, y: 2.4, z: 4 }, 4.5, L);
    const crossed = crossings(t, 1.4);
    expect(t.brain('OH2').job).toBe('attack');
    expect(crossed).toEqual([]);
    // and at left back by then: beside the run on its own side
    expect(LANES.L.sx - L.pos.x).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  /**
   * The libero has just passed a short serve in front of our middle, who waits to run its quick: the
   * libero and the back-row outside at these places (x to the right, z from the net). Its feet stay
   * on the pass a moment (`PLAYER.afterPass`), and the hitter comes on meanwhile.
   */
  const shortServe = (libero: [number, number], hitter: [number, number], middle: [number, number]) => {
    const t = homeTeam();
    t.team.place('receive');
    const L = t.team.players.get('L')!;
    L.place(libero[0], libero[1], 0);
    t.team.players.get('OH2')!.place(hitter[0], hitter[1], 0);
    t.team.players.get('MB')!.place(middle[0], middle[1], 0);
    t.team.players.get('S')!.place(SETTER_SPOT.x, SETTER_SPOT.z, 0);
    L.passed(t.s.sim.simTime, 14);
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, L);
    const crossed = crossings(t, 1.3);
    expect(t.brain('OH2').job).toBe('attack');
    // (how far it is to the side of the run, by when a setter sets)
    return { crossed, left: LANES.L.sx - L.pos.x };
  };

  it('a libero who passed a short serve on the line of the run, its hitter coming in from the right, goes out of the run to the left, not across in front of it', () => {
    // (seed 5 of the match at Club, 135.9 s, and as often as any other way: 5 of the 8 crossings in
    // 12 matches. It set off to the right, towards the hitter and round our middle, and was still on the
    // line when the hitter got there)
    const r = shortServe([-0.36, 2.3], [2, 6.2], [0.35, 3.1]);
    expect(r.crossed).toEqual([]);
    expect(r.left).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  it('with our middle in its way to the right, a libero on its own side of the run goes out to the left too, its hitter walking in behind it', () => {
    // (seed 30 of the match at Club, 5.8 s: round the middle it came back through the run)
    const r = shortServe([-0.5, 2.2], [-1.8, 4.1], [0.2, 3.1]);
    expect(r.crossed).toEqual([]);
    expect(r.left).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  it('a libero on the floor after its dig is there until it is up: the hitter has come in by then, and it goes out on the side away from it', () => {
    // (the match at Club with the net of #295, seed 9, 68.8 s: taken to be off the pass in 0.3 s it meant to go
    // out to the left ahead of a hitter from the right, and was still lying there as the hitter came in)
    const t = homeTeam();
    t.team.place('receive');
    const L = t.team.players.get('L')!;
    L.place(-0.1, 5.2, 0);
    t.team.players.get('OH2')!.place(2, 5.5, 0);
    const fall: DigFall = { way: 'side', amount: 1, side: 1 };
    L.passed(t.s.sim.simTime, 14, fall);
    expect(L.passHold(t.s.sim.simTime), 'on the floor longer than one still on its feet').toBeGreaterThan(PLAYER.afterPass.still[1]);
    t.touch('dig', 1, { x: L.pos.x, y: 0.4, z: L.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 5.5, L);
    expect(crossings(t, 1.6)).toEqual([]);
  });

  it('a libero running back from covering goes by where the hitter will be when it can turn: the hitter drifting to its run, it stays on the far side', () => {
    // (seed 8 of the match at Club, 34.1 s: on its way home from the right sideline, level with the
    // hitter as our middle passed, it ran on across the run, 2 m in front of it)
    const t = homeTeam();
    t.team.place('defense');
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    const M = t.team.players.get('MB')!;
    L.place(0.6, 4, 0);
    L.vel.set(-3.6, 0, 1.8);
    P.place(0.3, 6.5, 0);
    P.vel.set(-1.6, 0, 0.5);
    t.touch('pass', 1, { x: M.pos.x, y: 0.8, z: M.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, M);
    expect(crossings(t, 1.3)).toEqual([]);
    expect(L.pos.x - LANES.L.sx).toBeGreaterThan(AI.pipe.clear - 0.3);
  });

  it('a libero running with the back-row outside, who may have to dive for their spike, stops short of it: when it digs it standing, the libero is not across in front of it', () => {
    // (seed 2 of the match at Club, 218.6 s: sent past the digger to where a dive would pop the ball
    // up, the libero was at 5 m/s as it was dug, and crossed 1 m in front of it)
    const t = homeTeam();
    t.team.place('defense');
    const L = t.team.players.get('L')!;
    const P = t.team.players.get('OH2')!;
    L.place(-3.4, 5.8, 0);
    P.place(-1.9, 6.4, 0);
    t.spike({ x: 3.5, y: 3.2, z: -0.8 }, { x: -1, y: 0.1, z: 7.1 }, 23);
    let ran = false;
    const before = crossings(t, 0.34, () => (ran ||= t.brain('L').run));
    expect(t.team.receiver).toBe(P);
    expect(ran).toBe(true);
    t.touch('dig', 1, { x: P.pos.x, y: 0.7, z: P.pos.z }, { x: SETTER_SPOT.x, y: 2.4, z: SETTER_SPOT.z }, 4.5, P);
    expect([...before, ...crossings(t, 0.8)]).toEqual([]);
  });

  it('their spike at our right side: the one who runs with the digger there is not the libero from left back, through the run of the pipe', () => {
    // (seed 17 of the match at Club, 185.3 s: from left back the libero ran for the right side with
    // the opposite, 5 m/s across the run as the opposite dug it)
    const t = homeTeam();
    t.team.place('defense');
    const at: Record<string, [number, number]> = { L: [-3.5, 5.8], OH2: [-2.2, 8.8], S: [3.4, 5.4] };
    for (const [slot, [x, z]] of Object.entries(at)) t.team.players.get(slot as Slot)!.place(x, z, 0);
    t.spike({ x: -3.5, y: 3.2, z: -0.8 }, { x: 2.2, y: 0.1, z: 6.2 }, 24);
    const backups = new Set<Slot>();
    t.run(0.3, () => {
      for (const slot of SLOTS) if (t.brain(slot).job === 'base' && t.brain(slot).run) backups.add(slot);
    });
    expect(t.team.receiver).toBe(t.team.players.get('S'));
    // (somebody still runs with it)
    expect(backups.size).toBeGreaterThan(0);
    expect([...backups]).not.toContain('L');
  });

  /**
   * Our dig heads for the right sideline, short of the 3 m line's depth, where the setter (in
   * front of it) gets only with a dive: someone runs with it, to play what the dive pops up
   * (`AI.scramble`). From the places of seed 30 of the match at College, 225.6 s; when
   * `pipeDives`, deeper, with the back-row outside the one diving for it. Who was sent to run with
   * the one diving, and who dived, in the first 0.3 s.
   */
  const scramble = (pipeDives = false) => {
    const t = homeTeam();
    t.team.place('defense');
    const at: Record<string, [number, number]> = {
      S: pipeDives ? [1.1, 0.9] : [1, 2.5],
      OH1: [-3.17, 0.48],
      MB: [-2.67, 0.45],
      OPP: [1.8, 5.82],
      OH2: [-1.07, 8.8],
      L: [-3.47, 5.77],
    };
    for (const [slot, [x, z]] of Object.entries(at)) t.team.players.get(slot as Slot)!.place(x, z, 0);
    const O = t.team.players.get('OPP')!;
    const to = pipeDives ? { x: 3.5, y: 0.75, z: 6.5 } : { x: 4.76, y: 0.75, z: 4.6 };
    t.touch('dig', 1, { x: 3.1, y: 0.7, z: 5.8 }, to, pipeDives ? 1.8 : 1.5, O);
    const backups = new Set<Slot>();
    const divers = new Set<Slot>();
    t.run(0.3, () => {
      for (const slot of SLOTS) {
        const b = t.brain(slot);
        if (b.job === 'base' && b.run && Math.hypot(b.spot.x - to.x, b.spot.z - to.z) < 1.5) backups.add(slot);
        if (b.job === 'free') divers.add(slot);
      }
    });
    return { t, backups, divers };
  };

  it("a team-mate running with one who dives for our second ball goes there without running through the pipe hitter's run in front of it: one whose way crosses it leaves it to the next closest", () => {
    // (seed 30 of the match at College: the libero, at left back, was sent across the court to
    // the right sideline with the setter diving there, through the run of the back-row outside
    // coming in for the pipe, 1.7 m in front of it; 6 of 13 crossings in 40 matches at each of
    // Club, College and Pro were such a run, under way or called off on the way)
    const { t, backups, divers } = scramble();
    expect([...divers]).toEqual(['S']);
    // somebody still runs with the setter (here the back-row outside itself, the next closest: no pipe this time)
    expect(backups.size).toBeGreaterThan(0);
    // and not across the pipe: no libero crossing in front of the hitter
    expect([...backups]).not.toContain('L');
    expect(crossings(t, 1.0)).toEqual([]);
  });

  it('with our back-row outside the one diving there is no pipe to keep out of: the libero runs with it across the court as before', () => {
    const { divers, backups } = scramble(true);
    expect([...divers]).toEqual(['OH2']);
    expect([...backups]).toEqual(['L']);
  });
});

describe('the back-row setter releases after their attack (Mini Rally)', () => {
  it('on their hard spike at our libero, the back-row setter is running to the net before the dig', () => {
    const t = homeTeam();
    const S = t.brain('S');
    const target = t.team.formSpot('offense', 'S');
    // a hard spike down the line at the libero (left back)
    t.spike({ x: -4.0, y: 3.25, z: -0.9 }, { x: -2.9, y: 0.1, z: 6.2 }, 22);
    t.run(0.05);
    expect(t.team.receiver).toBe(t.team.players.get('L'));
    // just before the release delay the setter is still defending
    t.run(D.hitReact - 3 * D.hitReactSd - 0.07);
    expect(S.spot).not.toEqual(target);
    // after the delay it releases to the net, while the ball is still unplayed
    t.run(6 * D.hitReactSd + 0.07);
    expect(S.job).toBe('base');
    expect(S.spot).toEqual(target);
    expect(t.ball.lastTouch?.kind).toBe('spike');
  });

  it('the release comes a reaction time after their hit, not on the hit', () => {
    const t = homeTeam();
    const S = t.brain('S');
    const target = t.team.formSpot('offense', 'S');
    t.spike({ x: -4.0, y: 3.25, z: -0.9 }, { x: -2.9, y: 0.1, z: 6.2 }, 22);
    t.run(D.hitReact - 3 * D.hitReactSd - 0.02);
    expect(S.spot).not.toEqual(target);
    t.run(6 * D.hitReactSd + 0.04);
    expect(S.spot).toEqual(target);
  });

  it('on their hard spike at the setter, the setter stays and digs', () => {
    const t = homeTeam();
    const S = t.brain('S');
    const target = t.team.formSpot('offense', 'S');
    t.spike({ x: 3.0, y: 3.25, z: -0.5 }, { x: 2.8, y: 0.1, z: 6.2 }, 22);
    t.run(0.05);
    expect(t.team.receiver).toBe(t.team.players.get('S'));
    t.run(D.hitReact + 3 * D.hitReactSd + 0.1);
    expect(S.job).toBe('receive');
    expect(S.spot).not.toEqual(target);
  });
});

describe('the middle back reads our block as it goes up (Mini Rally)', () => {
  /** their outside set to our right; from `upAt` s our pin blocker (OPP) and middle are held in the air at these x (hands: `reach`) */
  function blockUp(midX: number, reach = 0, upAt = 0.6) {
    const t = homeTeam();
    const pin = t.team.players.get('OPP')!;
    const mid = t.team.players.get('MB')!;
    const pinX = 3.5;
    let up = -1;
    setOutside(t);
    const hold = () => {
      approaching(t);
      if (t.s.sim.simTime < upAt) return;
      if (up < 0) up = t.s.sim.simTime;
      for (const [a, x, r] of [
        [pin, pinX, 0],
        [mid, midX, reach],
      ] as const) {
        a.state = 'air';
        a.pos.x = x;
        a.pos.y = 0.8;
        a.reachX = r;
      }
    };
    return { t, pinX, hold, upAt: () => up };
  }

  it('a late middle leaves a seam: the middle back steps in towards it as far as leaves it stopped, its split step loaded, for the hit (MatusGib, 2026-12-06)', () => {
    const { t, pinX, hold, upAt } = blockUp(3.5 - 1.2);
    const OH2 = t.brain('OH2');
    const mb = t.team.players.get('OH2')!;
    t.run(0.55, hold);
    // the deep read, before the block goes up
    const deep = { ...OH2.spot };
    const atk = (t.team as unknown as { attack: { x: number; z: number } }).attack;
    // the seam ball's line: from their hitter through the middle of the gap at the net
    const seam = (pinX + 3.5 - 1.2) / 2;
    const offLine = (p: { x: number; z: number }) =>
      Math.abs((p.x - atk.x) * -atk.z - (p.z - atk.z) * (seam - atk.x)) / Math.hypot(seam - atk.x, atk.z);
    let nearest = offLine(deep);
    let hitT = 0;
    let hop = -1;
    let load = -1;
    let atHit: { speed: number; splitT: number } | null = null;
    t.run(0.75, () => {
      hold();
      const hit = t.team.hitAt();
      if (hit === null || atHit !== null) return;
      const now = t.s.sim.simTime;
      hitT = hit;
      nearest = Math.min(nearest, offLine(OH2.spot));
      expect(OH2.spot.z).toBeGreaterThanOrEqual(D.seamMin - 1e-9);
      expect(Math.abs(OH2.spot.x)).toBeLessThanOrEqual(COURT.halfWidth - D.sideIn + 1e-9);
      if (load < 0 && now >= hit - AI.splitStep.air - AI.splitStep.dip - DT) load = mb.speed;
      if (hop < 0 && now >= hit - AI.splitStep.air - DT) hop = mb.speed;
      if (now >= hit - DT) atHit = { speed: mb.speed, splitT: mb.splitT };
    });
    // it sees the seam as the block goes up, before the hit, and holds that read to the hit (before:
    // on a step where the read flickered the defence's deep spot took it back)
    expect(upAt()).toBeGreaterThan(0);
    expect(upAt()).toBeLessThan(hitT);
    expect(deep.z).toBeCloseTo(D.middleBack, 1);
    expect(OH2.spot).not.toEqual(deep);
    // in towards the seam ball's line, if not all the way: it first brakes the run to its deep spot
    expect(nearest).toBeLessThan(offLine(deep) - 0.5);
    // stopped as its split step loads, and on the contact (before: still going at 2.9 m/s as the
    // hop left the floor, and so never dug: MatusGib, 2026-12-06, "they are usually running while
    // the ball is being hit and dont attempt a dig because of it")
    expect(load).toBeLessThan(0.3);
    expect(hop).toBeLessThan(0.3);
    expect(atHit).not.toBeNull();
    expect(atHit!.speed).toBeLessThan(0.3);
    expect(atHit!.splitT).toBeCloseTo(hitT - AI.splitStep.dip - AI.splitStep.air, 5);
  });

  it('the seam ball goes to the middle back that stepped into the seam, set for it, not to the libero beside it', () => {
    const { t, hold } = blockUp(3.5 - 1.2);
    const mb = t.team.players.get('OH2')!;
    const L = t.team.players.get('L')!;
    const S = t.team.players.get('S')!;
    // to their hit: the middle back has stepped in and stopped
    t.run(0.55, hold);
    const atk = (t.team as unknown as { attack: { x: number; z: number } }).attack;
    while (t.team.hitAt() === null || t.s.sim.simTime < t.team.hitAt()!) t.run(DT, hold);
    // the libero digging in the right back (where the setter was)
    const rb = { ...S.pos };
    S.pos.x = L.pos.x;
    S.pos.z = L.pos.z;
    L.pos.x = rb.x;
    L.pos.z = rb.z;
    // driven through to dig height where the two of them get to it at the same moment (on the line between them)
    const on = (f: number) => ({ x: L.pos.x + (mb.pos.x - L.pos.x) * f, y: 0.75, z: L.pos.z + (mb.pos.z - L.pos.z) * f });
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const f = (lo + hi) / 2;
      if (t.team.reachTime(L, on(f)) < t.team.reachTime(mb, on(f))) lo = f;
      else hi = f;
    }
    t.spike({ x: atk.x, y: 3.25, z: atk.z }, on(lo), 25);
    t.run(0.05);
    // (the libero a step quicker to it: the seam is the middle back's, as it is the libero's when nobody has stepped in)
    const at = (t.team as unknown as { receiverAt: { x: number; z: number } }).receiverAt;
    const q = { x: at.x, y: 0.75, z: at.z };
    expect(t.team.reachTime(L, q)).toBeLessThan(t.team.reachTime(mb, q));
    expect(t.team.receiver).toBe(mb);
  });

  it('a middle still far from the pin as their set goes up: the middle back reads the seam from its run, before any block goes up', () => {
    const t = homeTeam();
    const mid = t.team.players.get('MB')!;
    setOutside(t);
    // our middle caught at the far side of the court: it cannot close the block by the hit
    const hold = () => {
      approaching(t);
      mid.pos.x = -1.5;
      mid.vel.x = 0;
    };
    const OH2 = t.brain('OH2');
    t.run(0.6, hold);
    expect(t.ball.lastTouch?.kind).toBe('set');
    expect(mid.airborne).toBe(false);
    expect(OH2.spot.z).toBeLessThan(D.middleBack - 1);
    expect(OH2.spot.z).toBeGreaterThanOrEqual(D.seamMin - 1e-9);
  });

  it('a closed block: the middle back stays deep through the attack', () => {
    const { t, hold } = blockUp(3.5 - AI.middle.closeGap);
    t.run(1.1, hold);
    expect(t.brain('OH2').spot.z).toBeCloseTo(D.middleBack, 1);
    const lane = laneFor('OH', -1);
    t.spike({ x: lane.x, y: 3.25, z: lane.z }, { x: -2.6, y: 0.1, z: 6.5 }, 22);
    t.run(0.2);
    expect(t.brain('OH2').spot.z).toBeCloseTo(D.middleBack, 1);
  });

  it('a late middle whose reach closes the seam: the middle back reads the hands, not the bodies, and stays deep', () => {
    // the body 1.2 m inside the pin blocker, but the hands stretched 0.6 m towards it
    const { t, hold } = blockUp(3.5 - 1.2, 0.6);
    t.run(1.1, hold);
    expect(t.brain('OH2').spot.z).toBeCloseTo(D.middleBack, 1);
  });
});

describe('the setter releases on every ball that is not its own (Mini Rally)', () => {
  /** the setter is sent to the net `after` s after the touch, not before it has read it */
  const releases = (t: ReturnType<typeof homeTeam>, after: number) => {
    const S = t.brain('S');
    const target = t.team.formSpot('offense', 'S');
    t.run(0.05);
    expect(t.team.receiver).not.toBeNull();
    expect(t.team.receiver).not.toBe(t.team.players.get('S'));
    expect(S.spot).not.toEqual(target);
    t.run(after);
    expect(S.job).toBe('base');
    expect(S.spot).toEqual(target);
    expect(S.run).toBe(true);
  };

  it('a ball off our own block coming down hard on our side, a team-mate on it: the setter is off to the net before the dig', () => {
    const t = homeTeam();
    const mb = t.team.players.get('MB')!;
    // off the middle's hands at over 10 m/s (no "soft block"): down in front of the left back
    t.put({ x: -2.0, y: 2.6, z: 0.4 }, { x: 0.5, y: -2, z: 10 }, mb, 'block', 1);
    expect(t.ball.speed()).toBeGreaterThan(AI.transition.softSpeed);
    releases(t, D.hitReact + 3 * D.hitReactSd + 0.05);
  });

  it('our attack coming back off their block, a team-mate on it: the setter is off to the net', () => {
    const t = homeTeam();
    t.touch('block', -1, { x: -1.5, y: 3.0, z: -0.2 }, { x: -1.8, y: 0.75, z: 3.0 }, 3.6);
    releases(t, D.hitReact + 3 * D.hitReactSd + 0.05);
  });

  it('their overpass: the setter goes to the net once it has read it, and keeps going all the way down', () => {
    const t = homeTeam();
    // their dig flies over, high and deep to our middle back
    t.touch('dig', -1, { x: 1, y: 0.8, z: -5 }, { x: 0.3, y: 0.75, z: 7.6 }, 6.0);
    releases(t, D.hitReact + 3 * D.hitReactSd + 0.05);
    const target = t.team.formSpot('offense', 'S');
    const S = t.team.players.get('S')!;
    let atPass = Infinity;
    t.run(1.6, () => {
      expect(t.brain('S').spot).toEqual(target);
      // (nobody touches the ball in these tests: our pass is where it comes down to the passer's hands)
      if (atPass === Infinity && t.ball.pos.y < BALL_AT_PASS && t.ball.vel.y < 0)
        atPass = Math.hypot(S.pos.x - target.x, S.pos.z - target.z);
    });
    // there by our pass
    expect(atPass).toBeLessThan(0.6);
  });

  it('a front row that has left the net for an easy ball never turns back to it half way', () => {
    const t = homeTeam();
    t.touch('free', -1, { x: 1, y: 0.8, z: -5 }, { x: -1.0, y: 0.75, z: 6.0 }, 6.0);
    let left = false;
    t.run(1.5, () => {
      const off = t.brain('MB').job === 'attack';
      if (left) expect(off).toBe(true);
      left ||= off;
    });
    expect(left).toBe(true);
  });
});

describe("your ball or the libero's (Mini Rally)", () => {
  it("a serve between you and the libero that the libero gets to is the libero's", () => {
    const t = homeTeam({ you: 'OH2' });
    t.place('receive');
    // 0.9 m from you (the middle passer), 1.6 m from the libero
    t.touch('serve', -1, { x: 0, y: 2.8, z: -10 }, { x: 0.9, y: 0.75, z: 6.4 }, 4.0);
    t.run(0.05);
    expect(t.team.receiver).toBe(t.team.players.get('L'));
  });

  it('a serve at you that the libero cannot get to in time is yours, and nobody steps at it', () => {
    const t = homeTeam({ you: 'OH1' });
    t.place('receive');
    const you = t.team.players.get('OH1')!;
    t.touch('serve', -1, { x: 2, y: 2.6, z: -9 }, { x: -2.6, y: 0.8, z: 6.1 }, 3.6);
    t.run(AI.sit.serveRead + 0.1);
    expect(t.team.receiver).toBe(you);
    // the passers beside you hold their spots: a team-mate stepping at your ball looks like taking it
    for (const slot of ['OH2', 'L'] as const) expect(t.brain(slot).spot, slot).toEqual(t.team.formSpot('receive', slot));
  });

  it('a ball called yours stays yours: the libero takes it early or not at all', () => {
    const ball = (late: boolean) => {
      const t = homeTeam({ you: 'OH1' });
      t.place('defense');
      const you = t.team.players.get('OH1')!;
      const L = t.team.players.get('L')!;
      you.place(-1.9, 2.4, 0);
      L.place(4, 8.5, 0);
      // their free ball dropping next to you, the libero too far off to call it
      t.touch('free', -1, { x: 0, y: 1.0, z: -4 }, { x: -1.8, y: 0.75, z: 3.0 }, 5.0);
      t.run(0.05);
      expect(t.team.receiver).toBe(you);
      // the libero turns up beside the ball: at once, or only when it has long been called yours
      if (late) t.run(AI.pick.call + 0.1);
      L.place(-1.2, 3.4, 0);
      t.run(0.05);
      return t.team.receiver === L;
    };
    expect(ball(false)).toBe(true);
    expect(ball(true)).toBe(false);
  });
});

describe('a jump serve is read off the toss (Mini Rally)', () => {
  /** our receive formation with their server tossing: for a jump serve, a float or a jump float */
  const tossed = (kind: ServeKind) => {
    const t = homeTeam({ away: {} });
    const away = t.away!;
    t.team.place('receive');
    away.serving = true;
    t.s.sim.ballLive = false;
    // their server walks back behind the line, waits and tosses
    const server = away.brains.get(away.serve(new THREE.Vector3(0, 0, 6), kind))!.server;
    const up = t.s.run(8, () => server.phase !== 'walk' && server.phase !== 'wait');
    expect(up).toBe(true);
    // the toss tells it, on the step the ball leaves the hand: nobody waits for the run-up to know. (A jump server's
    // run-up is planned with the toss and starts on that step, so they are in it already, and a jump server still stands)
    expect(server.phase).toBe(kind === 'float' ? 'toss' : 'approach');
    if (kind === 'jump') expect(server.athlete.speed).toBeLessThan(0.5);
    expect(t.team.jumpServe).toBe(kind === 'jump');
    t.run(0.3);
    // (the toss still in the air, the serve not yet hit)
    expect(t.ball.lastTouch?.kind).toBe('feed');
    return t;
  };

  it('the three passers step back for a jump serve; the setter and the front row stay', () => {
    const t = tossed('jump');
    expect(t.team.jumpServe).toBe(true);
    for (const slot of ['OH1', 'OH2', 'L'] as const) {
      const book = t.team.formSpot('receive', slot);
      expect(t.brain(slot).spot.x, slot).toBeCloseTo(book.x, 6);
      expect(t.brain(slot).spot.z, slot).toBeCloseTo(book.z + AI.sit.jumpBack, 6);
    }
    for (const slot of ['S', 'MB', 'OPP'] as const) expect(t.brain(slot).spot, slot).toEqual(t.team.formSpot('receive', slot));
  });

  it('for a float the passers who mean to take it high with the hands step up, and for a jump float too; the others stay', () => {
    for (const kind of ['float', 'jumpFloat'] as const) {
      const t = tossed(kind);
      expect(t.team.jumpServe, kind).toBe(false);
      // (made up at the toss: here one of the three means to stay on the platform)
      t.brain('OH2').high = false;
      t.brain('OH1').high = t.brain('L').high = true;
      t.run(0.02);
      for (const slot of SLOTS) {
        const book = t.team.formSpot('receive', slot);
        const up = slot === 'OH1' || slot === 'L' ? AI.sit.floatUp[kind] : 0;
        expect(t.brain(slot).spot.x, `${kind} ${slot}`).toBeCloseTo(book.x, 6);
        expect(t.brain(slot).spot.z, `${kind} ${slot}`).toBeCloseTo(book.z - up, 6);
      }
    }
  });
});

describe('a passer who has stepped up for a float is there to take it with the hands (Mini Rally)', () => {
  // (MatusGib, 2026-12-25: "if you move forward, you should never then move backward to receive your platform")
  it.each([
    [21, 22],
    [23, 24],
  ])(
    'nobody who stepped up goes back again to pass it on the platform, and most take it with the hands (rallies %i, %i)',
    (...seeds) => {
      const real = ServerBrain.prototype.serve;
      let turn = 0;
      ServerBrain.prototype.serve = function (to, from) {
        return real.call(this, to, from, turn++ % 2 ? 'jumpFloat' : 'float');
      };
      const went: { hands: boolean; back: number; what: string }[] = [];
      for (const seed of seeds) {
        let served: Touch | null = null;
        let over = false;
        /** the nearest to the net each of them has been since the serve was hit (m) */
        const nearest = new Map<Athlete, number>();
        const g = headlessGame('rally', 'L', seed, {
          autoUser: true,
          watch: {
            contact: (e) => {
              const a = e.athlete;
              const mode = g.mode as MiniRally;
              const brain = (a.side === 1 ? mode.home : mode.away).brains.get(a);
              if (served && a.side !== served.side && (e.kind === 'pass' || e.kind === 'dig') && brain?.high) {
                const back = a.pos.z * a.side - (nearest.get(a) ?? Infinity);
                went.push({
                  hands: e.form === 'hands',
                  back,
                  what: `${a.role}${a.side} (${seed}) at ${g.sim.simTime.toFixed(1)} s: ${back.toFixed(2)} m, ${e.form}`,
                });
              }
              over ||= e.kind !== 'serve';
            },
            outcome: () => (over = true),
          },
        });
        const { sim } = g;
        for (let f = 0; f < 60 * 150; f++) {
          g.frame(undefined, () => {
            const lt = sim.ball.lastTouch;
            if (lt?.kind === 'serve' && lt !== served) {
              served = lt;
              nearest.clear();
            }
            if (lt === served && served)
              for (const a of sim.athletes) nearest.set(a, Math.min(nearest.get(a) ?? Infinity, a.pos.z * a.side));
          });
          if (!over) continue;
          over = false;
          (g.mode as MiniRally).restartRep();
        }
      }
      ServerBrain.prototype.serve = real;
      expect(went.length).toBeGreaterThan(20);
      // (with the hands, back under one that is over their head is what the feet are for)
      expect(went.filter((w) => !w.hands && w.back > AI.overhand.up.back + 0.1).map((w) => w.what)).toEqual([]);
      expect(went.filter((w) => w.hands).length / went.length).toBeGreaterThan(0.6);
    },
    60_000,
  );
});

describe('your own float, in the Serve Drill', () => {
  it('its passers read it off your toss as they do in a rally: the ones who mean to take it with the hands step up', () => {
    for (const kind of ['float', 'jumpFloat'] as const) {
      const g = headlessGame('serve', 'OH', 3, { autoRun: true });
      const drill = g.mode as unknown as { away: TeamAI; canServe(a: Athlete): boolean };
      const me = g.sim.me;
      g.frame({ ...idleIntent(), keys: [`Digit${SERVE_KINDS.indexOf(kind) + 1}`] });
      let up = 0;
      for (let n = 0; n < 4; n++) {
        g.mode.restartRep();
        for (let i = 0; i < 20 || !drill.canServe(me); i++) g.frame();
        const deep = new Map([...drill.away.players.values()].map((a) => [a, Math.abs(a.pos.z)]));
        g.frame({ ...idleIntent(), pressed: ['toss'], held: ['toss'] });
        for (let i = 0; i < 60; i++) g.frame({ ...idleIntent(), held: i < 20 ? ['toss'] : [], released: i === 20 ? ['toss'] : [] });
        for (const [a, was] of deep) if (drill.away.brains.get(a)!.high) up = Math.max(up, was - Math.abs(a.pos.z));
      }
      expect(up, kind).toBeGreaterThan(AI.sit.floatUp[kind] * 0.5);
    }
  });
});

describe('nobody dives backwards at a serve or a spike (Mini Rally)', () => {
  /** the libero, facing the net at (0, 6), is sent for a ball dropping (dx, dz) m from it: does it dive? */
  const dives = (kind: TouchKind, dx: number, dz: number) => {
    const keep = AI.dive.anyway;
    AI.dive.anyway = 1;
    const t = homeTeam();
    const L = t.team.players.get('L')!;
    L.place(0, 6, 0);
    t.put({ x: dx, y: 2.0, z: 6 + dz }, { x: 0, y: 0, z: 0 }, t.theirs, kind, -1);
    // (seen a while ago: the run is what is measured here)
    t.ball.lastTouch!.t -= 1;
    const dived = t.sent('L', 'receive', 0.9, () => L.state === 'dive');
    AI.dive.anyway = keep;
    return dived;
  };
  const gaps = [2, 2.25, 2.5, 2.75];

  it('a serve or a spike dropping behind them is never dived for; out to the side or in front it is', () => {
    for (const kind of ['serve', 'spike'] as const) {
      for (const d of gaps) expect(dives(kind, 0, d), `${kind} ${d} m behind`).toBe(false);
      expect(
        gaps.some((d) => dives(kind, d, 0)),
        `${kind} to the side`,
      ).toBe(true);
      expect(
        gaps.some((d) => dives(kind, 0, -d)),
        `${kind} in front`,
      ).toBe(true);
    }
  });

  it('a ball that is neither (their free ball going over them) is still run down and dived for', () => {
    expect(gaps.some((d) => dives('dig', 0, d))).toBe(true);
  });
});

describe('a dive is a reaction, and backwards only at the end of a chase (Mini Rally)', () => {
  /**
   * The libero, facing the net at (0, 6) and sent for the ball, which is at `p` moving at `v`
   * off a `kind` touch `ago` s ago (`cover`: low behind our hitter, reading the block). When it
   * dives: how long after the touch, the share of the dive pointing away from the net, how fast
   * it was running the dive's way (and its shuffle speed) and how square it was turned to it.
   * null: no dive.
   */
  const dive = (kind: TouchKind, side: 1 | -1, p: V3, v: V3, ago: number, cover = false) => {
    const keep = AI.dive.anyway;
    AI.dive.anyway = 1;
    try {
      const t = homeTeam();
      const L = t.team.players.get('L')!;
      const b = t.brain('L');
      L.place(0, 6, 0);
      t.put(p, v, side === 1 ? t.team.players.get('OH2')! : t.theirs, kind, side);
      t.ball.lastTouch!.t -= ago;
      if (cover) b.coverT = t.s.sim.simTime;
      // (how it was moving and turned going into the step it dives in)
      let vx = L.vel.x;
      let vz = L.vel.z;
      let yaw = L.yaw;
      const dived = t.sent('L', 'receive', 1.5, () => {
        if (L.state === 'dive') return true;
        vx = L.vel.x;
        vz = L.vel.z;
        yaw = L.yaw;
        return false;
      });
      if (!dived) return null;
      // (the dive's way: where the body goes off the floor)
      const dl = Math.hypot(L.vel.x, L.vel.z);
      const dx = L.vel.x / dl;
      const dz = L.vel.z / dl;
      return {
        after: t.s.sim.simTime - t.ball.lastTouch!.t,
        back: dz,
        run: vx * dx + vz * dz,
        shuffle: L.stats.shuffleSpeed,
        turned: Math.cos(wrapAngle(yaw - yawFromDir(dx, dz))),
      };
    } finally {
      AI.dive.anyway = keep;
    }
  };
  /** the ball leaving `from` straight for `to` (ball centre) at `speed` m/s along the floor */
  const at = (from: V3, to: V3, speed: number) => {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const t = Math.hypot(dx, dz) / speed;
    return { x: dx / t, y: (to.y - from.y + 0.5 * 9.81 * t * t) / t, z: dz / t };
  };

  it('a hard ball off the block that only a dive started before anyone could react would reach is not dived for; the same ball read in time is', () => {
    // off their block at 20 m/s, 2.5 m to the side of a coverer: a dive at it would have to start at once
    const from = { x: 0.5, y: 2.4, z: 0.3 };
    const v = at(from, { x: 2.5, y: 0.2, z: 6 }, 20);
    expect(dive('block', -1, from, v, 1, true)).not.toBeNull();
    expect(dive('block', -1, from, v, 0, true)).toBeNull();
  });

  it('nobody dives before a real reaction to the touch (AI.dive.react)', () => {
    // a ball off our own block dropping 3 m to the side: slower, so there is time to dive for it
    const from = { x: 0.5, y: 2.6, z: 0.4 };
    const d = dive('block', 1, from, at(from, { x: 3.0, y: 0.2, z: 6 }, 9), 0);
    expect(d).not.toBeNull();
    expect(d!.after).toBeGreaterThanOrEqual(AI.dive.react);
  });

  it('a hard ball flying past behind them is never dived for backwards, whoever touched it', () => {
    const from = { x: 0.5, y: 2.6, z: 0.5 };
    for (const [kind, side] of [
      ['block', -1],
      ['block', 1],
      ['pass', 1],
    ] as const)
      for (const behind of [1.5, 2, 2.5, 3]) {
        const d = dive(kind, side, from, at(from, { x: 0.3, y: 0.2, z: 6 + behind }, 17), 1);
        expect(d && d.back > AI.dive.back, `${kind} ${side}, ${behind} m behind`).toBeFalsy();
      }
  });

  it('a ball going over them is run down, and dived for at the end of the run: turned, running flat out the way they dive', () => {
    // a ball dropping from 4 m, 5-7 m behind them (our own dig flying deep, off the court): a chase
    let dived = 0;
    for (const behind of [5, 6, 7]) {
      const d = dive('dig', 1, { x: 0.3, y: 4.0, z: 6 + behind }, { x: 0, y: 0, z: 0 }, 1);
      if (!d || d.back <= AI.dive.back) continue;
      dived++;
      expect(d.run, `${behind} m behind`).toBeGreaterThan(d.shuffle);
      expect(d.turned, `${behind} m behind`).toBeGreaterThan(AI.dive.chase);
    }
    expect(dived).toBeGreaterThan(0);
  });
});

describe('given the ball (Mini Rally)', () => {
  it('a hitter running in for a set that is not coming, sent to play the ball, breaks off the approach', () => {
    const t = homeTeam();
    t.team.place('offense');
    const b = t.brain('OH1');
    b.hitter!.phase = 'approach';
    t.put({ x: -3, y: 3, z: 5 }, { x: 0, y: 0, z: 0 }, t.team.players.get('L')!, 'pass', 1);
    b.job = 'free';
    t.s.step();
    expect(b.hitter!.phase).toBe('ready');
  });
});

describe('who the setter sets (Mini Rally)', () => {
  it('never a hitter still on the floor after a dive: they are not up in time', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const t = homeTeam({ seed });
      t.team.place('offense');
      const S = t.team.players.get('S')!;
      const oh = t.team.players.get('OH1')!;
      oh.dive(0);
      t.put({ x: SETTER_SPOT.x, y: 2.6, z: SETTER_SPOT.z }, { x: 0, y: -1, z: 0 }, t.team.players.get('L')!);
      expect(t.team.callSet(t.s.sim, S).hitter, `seed ${seed}`).not.toBe(oh);
    }
  });
});

describe('a set the hitter cannot get to (Mini Rally)', () => {
  /** our setter's set to the outside, `T` s in the air; does the outside leave the floor for it? */
  const jumps = (to: V3, apex: number) => {
    const t = homeTeam();
    t.team.place('offense');
    const S = t.team.players.get('S')!;
    const oh = t.team.players.get('OH1')!;
    t.team.touches = 2;
    t.team.setFor = oh;
    t.touch('set', 1, { x: S.pos.x, y: 2.6, z: S.pos.z }, to, apex, S);
    let up = false;
    t.run(2.2, () => {
      t.team.setFor = oh;
      if (oh.state === 'air') up = true;
    });
    return up;
  };
  const lane = laneFor('OH', 1);

  it('a high ball to the pin is run in for and jumped at', () => {
    expect(jumps({ x: lane.x, y: 3.2, z: lane.z }, 3.2 + lane.apexAbove)).toBe(true);
  });

  it('a ball fired flat past the pin before they can get there is not jumped for: nobody goes up beside a ball they cannot touch', () => {
    expect(jumps({ x: lane.x, y: 3.2, z: lane.z }, 3.25)).toBe(false);
  });

  it('nor is a set on its way over the net', () => {
    expect(jumps({ x: lane.x, y: 3.2, z: -1.2 }, 3.2 + lane.apexAbove)).toBe(false);
  });
});

describe('a ball at the net (Mini Rally)', () => {
  /**
   * Their dig drops just on our side of the net. Their setter can still play it (it comes down on
   * the tape in front of their setter's spot: on it at the top of their set jump, the arms up, 0.7 m
   * into our court by the time it is low), or it is a real overpass (2.6 m along the net from their
   * setter's spot, set from the floor: 0.8 m over at their arms up, 1.5 m into our court).
   */
  const tightPass = (over: boolean) => {
    const t = homeTeam({ away: {} });
    const to = over ? { x: 1.5, y: 0.75, z: 1.5 } : { x: -1.0, y: 0.75, z: 0.7 };
    t.touch('dig', -1, { x: 0, y: 0.8, z: -6 }, to, over ? 5.0 : 6.0, t.away!.players.get('L')!);
    t.run(0.6);
    expect(t.away!.overpass(t.s.sim)).toBe(over);
    return t;
  };

  it('their tight pass that their setter still plays is not ours: nobody is sent to it, the blockers stay, the setter stays back', () => {
    const t = tightPass(false);
    // (left alone it would come down on our side)
    expect(t.team.focus!.z).toBeGreaterThan(0);
    expect(t.team.receiver).toBeNull();
    expect(t.team.situation).toBe('theirFirstBall');
    for (const slot of SLOTS) expect(t.brain(slot).job, slot).not.toBe('receive');
    expect(t.brain('S').spot).not.toEqual(t.team.formSpot('offense', 'S'));
    for (const slot of ['OH1', 'OPP'] as const) expect(Math.abs(t.brain(slot).spot.z), slot).toBeLessThan(1);
  });

  it('a real overpass is ours: someone is sent to it and the setter releases', () => {
    const t = tightPass(true);
    expect(t.team.receiver).not.toBeNull();
    expect(t.team.situation).toBe('theirFree');
    expect(t.brain('S').spot).toEqual(t.team.formSpot('offense', 'S'));
  });

  it('their tight set their hitter is going up for is not ours until it has crossed the net', () => {
    const t = homeTeam({ away: {} });
    const away = t.away!;
    // (their second touch, their setter's: it is for their outside)
    away.touches = 1;
    away.onSet(t.theirs);
    const lane = laneFor('OH', -1);
    // a set drifting over the tape: left alone it would come down on our side
    t.touch('set', -1, { x: -SETTER_SPOT.x, y: 2.6, z: -SETTER_SPOT.z }, { x: lane.x, y: 0.75, z: 1.2 }, 5.0, away.players.get('S')!);
    t.run(0.4);
    expect(away.setFor).toBe(t.theirs);
    expect(t.team.focus!.z).toBeGreaterThan(0);
    expect(t.team.receiver).toBeNull();
    expect(t.team.situation).toBe('theirSet');
    // (the blockers on that side stay up at the net for it)
    for (const slot of ['MB', 'OPP'] as const) expect(t.brain(slot).job, slot).toBe('block');
  });

  /** our pass comes down to the setter's hands `z` m off the net, right at the setting spot */
  const passTo = (z: number) => {
    const t = homeTeam();
    t.team.place('offense');
    const L = t.team.players.get('L')!;
    const S = t.team.players.get('S')!;
    t.touch('pass', 1, { x: L.pos.x, y: 0.8, z: L.pos.z }, { x: SETTER_SPOT.x, y: setterTouchY(S), z }, 4.5, L);
    t.run(AI.setterRead + 0.1);
    return t.team.read?.call;
  };

  it('a pass coming down on the tape is still in system (jump-set, just harder), as a metre off the net is (MatusGib, 2026-12-05)', () => {
    expect(passTo(1.0)).toBe('in');
    expect(passTo(0.2)).toBe('in');
  });

  it('nobody dives into the net: a ball coming down at it is not dived for, the same ball out in the court is', () => {
    /** the libero, 2.5 m behind a dropping ball that is `off` m off the net: does it dive? */
    const dives = (off: number) => {
      const keep = AI.dive.anyway;
      AI.dive.anyway = 1;
      const t = homeTeam();
      const L = t.team.players.get('L')!;
      L.place(0, off + 2.5, 0);
      t.put({ x: 0, y: 2.0, z: off }, { x: 0, y: 0, z: 0 }, t.team.players.get('OH2')!, 'pass', 1);
      t.ball.lastTouch!.t -= 1;
      const dived = t.sent('L', 'free', 0.9, () => {
        // (and never through the net)
        expect(L.pos.z).toBeGreaterThan(0);
        return L.state === 'dive';
      });
      AI.dive.anyway = keep;
      return dived;
    };
    expect(dives(3.5)).toBe(true);
    expect(dives(0.3)).toBe(false);
  });

  it('along the net a dive is made: a ball dropping at the net beside the one sent is dived for, side on, the body clear of the net', () => {
    const keep = AI.dive.anyway;
    AI.dive.anyway = 0;
    try {
      const t = homeTeam();
      const L = t.team.players.get('L')!;
      // the libero 0.4 m off the net, a ball of theirs dropping 0.3 m off it, 3 m along it
      L.place(0, 0.4, 0);
      t.put({ x: 3, y: 2.0, z: 0.3 }, { x: 0, y: 0, z: 0 }, t.theirs, 'free', -1);
      t.ball.lastTouch!.t -= 1;
      const dived = t.sent('L', 'free', 0.9, () => {
        expect(L.pos.z).toBeGreaterThan(0);
        return L.state === 'dive';
      });
      expect(dived).toBe(true);
    } finally {
      AI.dive.anyway = keep;
    }
  });
});

describe('after the ball (Mini Rally)', () => {
  it('a platform put out for a ball that never came comes back in: nobody runs back to their spot in a passing crouch', () => {
    const t = homeTeam();
    const L = t.team.players.get('L')!;
    L.startAction('pass', t.s.sim.simTime);
    t.s.sim.ballLive = false;
    t.run(AI.passDrop + 0.1);
    expect(L.action).toBeNull();
  });

  it('serve receive is played in lanes: a serve short of the middle passer is theirs, not yours two metres to the side', () => {
    const t = homeTeam({ you: 'OH1' });
    t.place('receive');
    const mid = t.team.players.get('OH2')!;
    // the middle passer has stepped back for a jump serve; it comes down 0.6 m to their side, 2.4 m in front
    mid.place(0, 7.6, 0);
    t.touch('serve', -1, { x: 0, y: 3.2, z: -9.5 }, { x: -0.6, y: 0.75, z: 5.3 }, 3.6);
    t.run(0.05);
    expect(t.team.receiver).toBe(mid);
  });
});

describe('a dig or a pass (the level of play)', () => {
  // On a real court a ball off your own block into your court is still their hit: the back row reads
  // it off the hands and digs it, as it digs their spike. A serve, a free ball or a team-mate's
  // touch is passed. Below Pro a dig is worse than a pass (`AI.digSkill`), so it matters which.
  it('their spike, their tip and a ball off either block are dug; their serve, a free ball and our own touches are passed', () => {
    const us = 1;
    const them = -1;
    expect(digsIt({ side: them, kind: 'spike' }, us)).toBe(true);
    expect(digsIt({ side: them, kind: 'tip' }, us)).toBe(true);
    // their block of our attack, back into our court (a cover)
    expect(digsIt({ side: them, kind: 'block' }, us)).toBe(true);
    // their spike off our own block, into our court
    expect(digsIt({ side: us, kind: 'block' }, us)).toBe(true);
    expect(digsIt({ side: them, kind: 'serve' }, us)).toBe(false);
    expect(digsIt({ side: them, kind: 'pass' }, us)).toBe(false);
    expect(digsIt({ side: us, kind: 'pass' }, us)).toBe(false);
    expect(digsIt({ side: us, kind: 'set' }, us)).toBe(false);
    expect(digsIt(null, us)).toBe(false);
  });
});

describe('overpasses and the ball going over (Mini Rally, #133)', () => {
  it('their dig coming over, down off our net with our passer only just getting there: the front row is off the net before it crosses', () => {
    const t = homeTeam({ away: {} });
    t.place('defense');
    t.place('defense', t.away!);
    const front = (['OH1', 'OPP'] as const).map((slot) => t.team.players.get(slot)!);
    const startZ = front.map((a) => a.pos.z);
    // dug up on their side, over the net, down 1.9 m off ours
    t.touch('dig', -1, { x: 0.4, y: 0.9, z: -4.5 }, { x: 0.6, y: 0.75, z: 1.9 }, 3.6, t.away!.players.get('OH2')!);
    expect(t.s.run(3, () => t.ball.pos.z > 0)).toBe(true);
    for (const [i, a] of front.entries()) {
      expect(t.team.brains.get(a)!.job, a.role).toBe('attack');
      expect(a.pos.z - startZ[i], a.role).toBeGreaterThan(0.5);
    }
  });

  it('our third ball going over: once it is read the team gets into defence, the front row at the net to block', () => {
    const t = homeTeam();
    t.place('offense');
    const p = (slot: Slot) => t.team.players.get(slot)!;
    t.touch('pass', 1, { x: -2, y: 0.8, z: 6 }, { x: 1, y: 2.5, z: 1.2 }, 4, p('L'));
    t.run(0.05);
    t.touch('set', 1, { x: 1, y: 2.5, z: 1.2 }, { x: -2.5, y: 2.5, z: 3 }, 4, p('S'));
    t.run(0.05);
    // a free ball over, bumped from the 3 m line
    t.touch('pass', 1, { x: -2.5, y: 1, z: 3 }, { x: 0, y: 0.75, z: -6 }, 4.5, p('OH2'));
    t.run(AI.transition.read + 0.1);
    for (const slot of ['OH1', 'MB', 'OPP'] as const) expect(t.brain(slot).job, slot).toBe('block');
  });
});

describe('between points (Mini Rally)', () => {
  /** a whole Mini Rally, played for `seconds`; `each` after every step */
  /** (you in `pos`, standing still: as the libero your team still wins points, and the serve changes hands) */
  function play(
    seconds: number,
    each: (rally: MiniRally, phase: string, sim: ReturnType<typeof headlessGame>['sim']) => void,
    pos: PositionId = 'OH',
  ) {
    const h = headlessGame('rally', pos, 3);
    const rally = h.mode as MiniRally;
    for (let f = 0; f < seconds * 60; f++) h.frame(undefined, () => each(rally, (rally as unknown as { phase: string }).phase, h.sim));
    return h;
  }

  it('nobody looks at where the ball was: with no ball in play the eyes go over the other side, or to their server once it has the ball, and on our own serve ahead, not back at our server, whose own eyes stay on the ball (MatusGib, 2026-12-03)', () => {
    let dead = 0;
    let away = 0;
    let serverTicks = 0;
    let atServer = 0;
    let ourServe = 0;
    let ahead = 0;
    let ownBall = 0;
    let onIt = 0;
    let watching = 0;
    let onBall = 0;
    // (for a reaction time and a beat after the whistle the eyes stay on the ball as it comes down;
    // a team that read the ball going clearly out has already gone on: `TeamAI.overBy`)
    const held = (slot: Slot) => AI.reactionTime + AI.between.pause + (AI.between.spread * SLOTS.indexOf(slot)) / (SLOTS.length - 1);
    const edge = 2 * DT;
    const xs = new Map<Athlete, number[]>();
    let was = '';
    play(90, (rally, phase, sim) => {
      // (the step a point ends in, the eyes were still on the ball as it was played: from the next)
      const fresh = phase !== was;
      was = phase;
      if (fresh) return;
      const ball = sim.ball;
      const lt = ball.lastTouch;
      for (const team of [rally.home, rally.away]) {
        // their server, walking to the line or waiting there with the ball (before the toss)
        const sv = [...(team.opponents?.brains.values() ?? [])].find(
          (b) => b.job === 'serve' && (b.server.phase === 'walk' || b.server.phase === 'wait'),
        );
        for (const [slot, a] of team.players) {
          if (a.isUser) continue;
          // the server, from the toss until the ball is over the net
          if (lt?.athlete === a && (lt.kind === 'serve' ? sim.ballLive && ball.pos.z * a.side > 0 : lt.kind === 'feed' && ball.active)) {
            if (sim.simTime - ball.lastLaunchT <= edge) continue;
            ownBall++;
            if (a.gaze === null) onIt++;
            continue;
          }
          if (sv && !sim.ballLive) {
            serverTicks++;
            const o = sv.athlete.pos;
            // (read before the server's own step: up to a step's walk behind)
            if (a.gaze && Math.hypot(a.gaze.x - o.x, a.gaze.z - o.z) < 0.1) atServer++;
          } else if (phase === 'dead' && team.overBy !== 'out' && (rally as unknown as { t: number }).t < held(slot) + edge) {
            if ((rally as unknown as { t: number }).t > held(slot) - edge) continue;
            watching++;
            if (a.gaze === null) onBall++;
          } else if (phase === 'dead' || phase === 'prepare') {
            dead++;
            if (a.gaze && a.gaze.z * a.side < 0) away++;
            const list = xs.get(a) ?? [];
            if (a.gaze) list.push(a.gaze.x);
            xs.set(a, list);
          } else if (sim.ballLive && lt?.kind === 'serve' && lt.side === a.side && ball.pos.z * a.side > 0) {
            ourServe++;
            if (a.gaze && a.gaze.z * a.side < 0) ahead++;
          }
        }
      }
    });
    expect(watching).toBeGreaterThan(100);
    expect(onBall).toBe(watching);
    expect(dead).toBeGreaterThan(1000);
    expect(away).toBe(dead);
    expect(serverTicks).toBeGreaterThan(100);
    expect(atServer).toBe(serverTicks);
    expect(ourServe).toBeGreaterThan(50);
    expect(ahead).toBe(ourServe);
    expect(ownBall).toBeGreaterThan(100);
    expect(onIt).toBe(ownBall);
    // the eyes drift, each player's its own way
    for (const [a, v] of xs) expect(Math.max(...v) - Math.min(...v), a.role).toBeGreaterThan(0.5);
    // 90 s of a Mini Rally: 2.2 to 3.7 s in CI
  }, 30_000);

  it("from the whistle to the next toss you look where you face, not at where the ball died, at their server or through the net; from the toss on your eyes go where your team-mates' do (MatusGib, 2026-12-14)", () => {
    const edge = 2 * DT;
    let between = 0;
    let facing = 0;
    let turned = 0;
    let toss = 0;
    let onToss = 0;
    let ourServe = 0;
    let ahead = 0;
    let inPlay = 0;
    let was = '';
    // (you as the libero: your team wins points too, so both sides serve)
    const h = play(
      240,
      (rally, phase, sim) => {
        const fresh = phase !== was;
        was = phase;
        if (fresh) return;
        const me = [...rally.home.players.values()].find((a) => a.isUser)!;
        const lt = sim.ball.lastTouch;
        // (the toss: launched by the server, not struck yet)
        const begun = sim.ball.active && lt?.kind === 'feed';
        if (!sim.ballLive && !begun) {
          between++;
          // (you turn round, to the side and back to the net)
          sim.seatOf(me)!.intent.yaw = 2 * Math.sin(sim.simTime);
          const yaw = me.gaze ? Math.atan2(-(me.gaze.x - me.pos.x), -(me.gaze.z - me.pos.z)) : NaN;
          if (Math.abs(wrapAngle(yaw - me.yaw)) < 0.1) facing++;
          if (Math.abs(wrapAngle(me.yaw)) > 0.5) turned++;
          // (our team thinks before theirs: the step the toss goes up in, it has not seen it)
        } else if (!sim.ballLive && lt?.side === -1 && sim.simTime - sim.ball.lastLaunchT > edge) {
          toss++;
          const mate = [...rally.home.players.values()].find((a) => !a.isUser)!;
          if (me.gaze === null && mate.gaze === null) onToss++;
        } else if (sim.ballLive && lt?.kind === 'serve' && lt.side === 1 && sim.ball.pos.z > 0) {
          ourServe++;
          if (me.gaze && me.gaze.z < 0) ahead++;
        } else if (sim.ballLive && lt && lt.kind !== 'serve' && me.gaze === null) inPlay++;
      },
      'L',
    );
    expect(between).toBeGreaterThan(1000);
    expect(facing).toBe(between);
    expect(turned).toBeGreaterThan(1000);
    expect(toss).toBeGreaterThan(20);
    expect(onToss).toBe(toss);
    expect(ourServe).toBeGreaterThan(50);
    expect(ahead).toBe(ourServe);
    // in play your eyes are on the ball
    expect(inPlay).toBeGreaterThan(1000);
    // the next drill starts with your eyes your own
    h.mode.teardown();
    expect(h.host.me.gaze).toBeNull();
  }, 60_000);

  it('between points each team walks to its spot for the next serve: the side that won it to defence, the other to receive', () => {
    let checked = 0;
    let switched = 0;
    let lastServer = 0;
    play(
      240,
      (rally, phase) => {
        if (phase !== 'dead') return;
        const next = (rally as unknown as { servingSide: 1 | -1 }).servingSide;
        if (next !== lastServer) switched++;
        lastServer = next;
        for (const team of [rally.home, rally.away]) {
          const form = team.side === next ? 'defense' : 'receive';
          for (const [slot, a] of team.players) {
            if (a.isUser) continue;
            const b = team.brains.get(a)!;
            const want = team.anchor(form, slot, a);
            expect(Math.hypot(b.spot.x - want.x, b.spot.z - want.z), `${slot} ${form}`).toBeLessThan(1e-6);
            checked++;
          }
        }
      },
      'L',
    );
    expect(checked).toBeGreaterThan(1000);
    expect(switched).toBeGreaterThan(3);
    // (four minutes of one game: it needs four changes of server. Two minutes gave three once the
    // defence split-stepped on the hit, 2026-12-06; three gave three once the middle went with the
    // setter off a semi-system pass: the other team's server then won every point from 12 s to 126 s,
    // five of them aces, 2026-12-08. Over twelve seeds the server changes as often as before)
  }, 30_000);

  it('on the whistle nobody turns round: a player on the run keeps on its way for a reaction time, then pulls up, and only then walks to its next spot (MatusGib, 2026-12-05)', () => {
    const at = new Map<Athlete, { x: number; z: number }>();
    let runners = 0;
    let ticks = 0;
    const turned = new Set<Athlete>();
    let turns = 0;
    let was = '';
    // (about one runner in 70 brakes past a stop as the ball goes dead: 1.4% over 1,500 of them. In 150 s
    // there are under 70 runners, and four of them, by luck, is over the limit)
    play(450, (rally, phase) => {
      const t = (rally as unknown as { t: number }).t;
      const fresh = phase === 'dead' && was !== 'dead';
      was = phase;
      if (phase !== 'dead') return;
      if (fresh) {
        turns += turned.size;
        turned.clear();
      }
      for (const team of [rally.home, rally.away]) {
        if (team.overBy === 'out') continue;
        for (const a of team.players.values()) {
          if (a.isUser) continue;
          if (fresh) {
            at.delete(a);
            if (a.state === 'ground' && Math.hypot(a.vel.x, a.vel.z) > 1) {
              at.set(a, { x: a.vel.x, z: a.vel.z });
              runners++;
            }
            continue;
          }
          const v = at.get(a);
          if (!v || t > AI.reactionTime || a.state !== 'ground') continue;
          ticks++;
          if (a.vel.x * v.x + a.vel.z * v.z < 0) turned.add(a);
        }
      }
    });
    turns += turned.size;
    expect(runners).toBeGreaterThan(20);
    expect(ticks).toBeGreaterThan(runners * 10);
    // (one in twenty at most, and that one braking at a spot it ran to in play, not turning for the next serve)
    expect(turns * 20).toBeLessThan(runners);
  }, 60_000);

  it('a ball of theirs going long, clearly out (a metre and more past the line): both teams read it in the air, after a moment, and set off for the next serve before it is down; never on a ball coming down in (MatusGib, 2026-12-05)', () => {
    /** their free ball over to us, `vz` m/s at the net: when each team let it go, and when it came down */
    const over = (vz: number) => {
      const h = headlessGame('rally', 'OH', 3);
      const rally = h.mode as MiniRally;
      const { sim } = h;
      // (into a rally: a serve has been played. One served at you, who stand still here, is not)
      const on = () => (rally as unknown as { phase: string }).phase === 'live' && sim.ball.lastTouch?.kind !== 'serve';
      for (let f = 0; f < 60 * 60 && !on(); f++) h.frame();
      expect(on()).toBe(true);
      const from = rally.away.players.get('OH1')!;
      sim.ball.launch({ x: 0, y: 3, z: -2 }, { x: 0, y: 5, z: vz });
      sim.ball.lastTouch = { athlete: from, kind: 'free', t: sim.simTime, side: -1 };
      const t0 = sim.simTime;
      const gone: Record<string, number> = {};
      let down = NaN;
      for (let f = 0; f < 60 * 3 && sim.ball.lastTouch?.athlete === from && Number.isNaN(down); f++)
        h.frame(undefined, () => {
          for (const team of [rally.home, rally.away])
            if (team.overBy === 'out') gone[team === rally.home ? 'home' : 'away'] ??= sim.simTime - t0;
          if (sim.ball.pos.y < BALL.radius + 0.01 || !sim.ballLive) down = sim.simTime - t0;
        });
      return { gone, down, land: sim.ball.pos.z };
    };
    const long = over(11);
    expect(long.land).toBeGreaterThan(COURT.halfLength + AI.between.obvious);
    for (const side of ['home', 'away']) {
      expect(long.gone[side], side).toBeGreaterThanOrEqual(AI.between.read);
      expect(long.gone[side], side).toBeLessThan(long.down - 0.3);
    }
    const deep = over(8);
    expect(deep.land).toBeLessThan(COURT.halfLength);
    expect(deep.gone).toEqual({});
  });

  it('a go set to their pin from 2.8 m off the net would land out on our side if nobody hit it: it is still an attack to block, not a ball going out, until it has gone past their hitter', () => {
    const t = homeTeam();
    const lane = laneFor('OH', -1);
    const from = { x: -SETTER_SPOT.x, y: 2.6, z: -2.8 };
    t.touch('set', -1, from, { x: lane.x, y: 3.25, z: lane.z }, 3.25 + 0.4);
    const land = t.ball.ensurePrediction(t.s.sim.env).land;
    expect(land.z).toBeGreaterThan(0);
    expect(land.x).toBeGreaterThan(COURT.halfWidth + AI.between.obvious);
    // (all the way to their hitter's hand, past the moment a ball going out is read)
    const set = t.s.sim.simTime;
    const hit = t.ball.ensurePrediction(t.s.sim.env).descendThrough(3.25, set);
    expect(hit - set).toBeGreaterThan(AI.between.read + 0.1);
    const jobs = new Set<string>();
    const over = new Set<unknown>();
    t.run(hit - set, () => {
      approaching(t);
      over.add(t.team.overBy);
      jobs.add(t.brain('OPP').job);
    });
    expect([...over]).toEqual([null]);
    expect([...jobs]).toEqual(['block']);
    // nobody hit it: over the net and dropping wide of the line, it is going out
    t.run(0.4);
    expect(t.team.overBy).toBe('out');
  });

  it('between points everyone jogs to where the next serve puts them: nobody jumps into place as it is set up', () => {
    const last = new Map<Athlete, { x: number; z: number }>();
    let jumps = 0;
    let points = 0;
    let was = '';
    play(120, (rally, phase) => {
      if (phase === 'dead' && was !== 'dead') points++;
      was = phase;
      for (const team of [rally.home, rally.away])
        for (const a of team.players.values()) {
          if (a.isUser) continue;
          const p = last.get(a);
          // (more than 30 m/s from one step to the next: put there, not run there)
          if (p && points > 0 && Math.hypot(a.pos.x - p.x, a.pos.z - p.z) > 0.25) jumps++;
          last.set(a, { x: a.pos.x, z: a.pos.z });
        }
    });
    expect(points).toBeGreaterThan(4);
    // (before: about eight players a point, up to 6.6 m)
    expect(jumps).toBeLessThan(points);
    // 120 s of a Mini Rally: 2.2 to 4.1 s in CI
  }, 30_000);
});

describe('on their HIGH! only our front row goes to the net (a match, Pro, AI.wing.bunch and AI.wing.triple)', () => {
  /**
   * Our team (+z) in a match's fourth rotation: the setter at 4, in the front row, blocking at right
   * front; the opposite at 1, in the back row, digging at right back. Their dig goes up off the net
   * and their setter calls it HIGH!: our front-row pin blockers bunch in for the high ball. Nobody's
   * touch meets the ball, so what is seen is where our players are sent.
   */
  const highDig = (seed: number) => {
    const s = scene({ seed, touches: 'none' });
    const us = s.team(1);
    const rot = new Rotation();
    rot.turns = 3;
    const seats = Object.fromEntries(SLOTS.map((x) => [x, us.players.get(x)!])) as Record<Slot, Athlete>;
    us.seatAll(seats, {
      setterFront: true,
      serverSlot: rot.serverSlot,
      lineUp: {
        receive: MATCH.receive[rot.turns],
        server: MATCH.serverSpot,
        keep: MATCH.keepOrder,
        give: MATCH.orderFault.give,
        free: false,
      },
    });
    s.place(us, 'defense');
    const them = s.team(-1, { place: 'offense' });
    s.send(
      { from: { x: 0, y: 1, z: -6 }, to: { x: -3, y: 2.5, z: -4 }, apex: 6 },
      { athlete: them.players.get('L')!, kind: 'dig', side: -1 },
    );
    them.read = { touch: s.sim.ball.lastTouch!, setter: them.players.get('S')!, call: 'out', zone: 'out', at: { x: -3, z: -4 }, off: 4 };
    return { s, us, them, S: us.players.get('S')!, OPP: us.players.get('OPP')! };
  };

  it('the setter at right front bunches in beside our middle, and the opposite at right back stays back to dig: a back-row player never blocks', () => {
    const { s, us, S, OPP } = highDig(3);
    expect(us.frontRow()).toContain(S);
    expect(us.frontRow()).not.toContain(OPP);
    const jobs = new Set<string>();
    let nearest = Infinity;
    s.run(1.8, () => {
      jobs.add(us.brains.get(OPP)!.job);
      nearest = Math.min(nearest, Math.abs(OPP.pos.z));
      return false;
    });
    // (the opposite was sent to the net to block, and walked from right back to 0.5 m off it; the setter stayed out at the pin)
    expect([...jobs]).not.toContain('block');
    expect(nearest).toBeGreaterThan(COURT.attackLine);
    expect(us.brains.get(S)!.job).toBe('block');
    expect(S.pos.x).toBeGreaterThan(0);
    expect(S.pos.x).toBeLessThan(AI.wing.bunch + 0.3);
    expect(Math.abs(S.pos.z)).toBeLessThan(AI.giveWay.net);
  });

  it('their high ball to our left pin: the far wing who closes in for our triple block is the setter at right front, never the back-row opposite', () => {
    const { s, us, them, S } = highDig(3);
    s.run(1.0);
    // their setter sets it high to their right pin, our left (-x): our far wing is at right front
    s.send(
      { from: { x: 0.5, y: 2.6, z: -0.8 }, to: { x: -4, y: 3.2, z: -0.6 }, apex: 7 },
      { athlete: them.players.get('S')!, kind: 'set', side: -1 },
    );
    const wings = new Set<Athlete>();
    s.run(1.2, () => {
      const w = (us as unknown as { tripleWing: Athlete | null }).tripleWing;
      if (w) wings.add(w);
      return false;
    });
    expect([...wings].map((a) => a.role)).toEqual([S.role]);
  });
});
