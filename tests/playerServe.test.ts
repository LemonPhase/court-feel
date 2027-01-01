import { describe, expect, it } from 'vitest';
import { AI, COURT, PLAYER, SERVE, SERVE_DRILL, SERVE_KINDS, type ServeKind } from '../src/config';
import { idleIntent } from '../src/game/intent';
import { ContactSystem, tossFor, tossGroove, type ContactEvent } from '../src/game/contact';
import { rateServe, type ServeDrill } from '../src/game/modes/serveDrill';
import { tossHeight } from '../src/game/serveRun';
import { headlessGame } from './headlessGame';
import { scene } from './scene';
import { ownServe, serveRun } from './serveRun';

// A player's jump serve is played one of two ways (`Game.autoRun`). Their toss sets off the run-up and the jump under it
// (`serve` here), and they time the swing and aim; or all of it is their own keys (`ownServe`), as in a serve lesson and
// with `?run=mine`. The run-up under a toss is the AI servers' (`SERVE.run`): a jump serve's starts slowly and takes longer,
// under a higher toss than the player's own keys have.

/** the player's serve from where the Serve drill stands them, with a full run-up and a clean (or `sd` off) swing */
const serve = (kind: ServeKind, sd = 0, back?: number) => serveRun({ kind, sd, user: { back } });

describe("Free Play: the machine's ball is there to be played, behind the end line too", () => {
  it.each(['pass', 'block'] as const)('the %s button works on it from 0.6 m behind the line', (button) => {
    const h = headlessGame('free', 'L', 7);
    const me = h.host.me;
    (h.mode as unknown as { fire(): void }).fire();
    h.frame();
    expect(h.sim.ball.active).toBe(true);
    me.place(0, COURT.halfLength + 0.6, 0);
    h.seat.intent.pressed.push(button);
    h.frame();
    expect(me.action?.kind).toBe(button);
  });
});

describe('a server has one toss and hits it', () => {
  it('the set and pass buttons do nothing with the ball in your hand or under your own toss: a toss may only be served (FIVB 12.4)', () => {
    for (const button of ['block', 'pass'] as const)
      for (const kind of SERVE_KINDS) {
        const h = headlessGame('serve', 'S', 7);
        const me = h.host.me;
        for (let f = 0; f < 600 && !h.host.contact.canToss(me); f++) h.frame();
        (h.host as { serveKind: ServeKind }).serveKind = kind;
        const press = (b: 'block' | 'pass' | 'toss') => {
          h.seat.intent.pressed.push(b);
          h.frame();
          h.seat.intent.released.push(b);
          h.frame();
        };
        press(button);
        expect(me.action, `${button}, ball in hand`).toBeNull();
        press('toss');
        expect(h.host.contact.serving).toBe(me);
        const ball = h.sim.ball;
        let pressed = false;
        const seen = new Set<string>();
        for (let f = 0; f < 240 && h.host.contact.serving === me; f++) {
          if (!pressed && ball.vel.y < 0 && ball.pos.y < 2.9) {
            press(button);
            pressed = true;
          }
          h.frame();
          if (me.action) seen.add(me.action.kind);
        }
        expect(pressed, `${button} ${kind}`).toBe(true);
        expect(
          [...seen].filter((k) => k !== 'toss'),
          `${button} ${kind}`,
        ).toEqual([]);
      }
  });
});

describe("the player's three serves (keys 1-3)", () => {
  it('each one is faster off the hand and gives the passers less time than the one before', () => {
    const [float, jumpFloat, jump] = SERVE_KINDS.map((k) => serve(k));
    for (const r of [float, jumpFloat, jump]) {
      expect(r.e?.kind).toBe('serve');
      expect(r.e!.grade).toBe('Perfect');
      expect(r.in).toBe(true);
    }
    expect(jumpFloat.e!.speed).toBeGreaterThan(float.e!.speed * 1.1);
    expect(jump.e!.speed).toBeGreaterThan(jumpFloat.e!.speed * 1.2);
    // from the hit to passing height on the far side
    expect(jumpFloat.flight).toBeLessThan(float.flight - 0.1);
    expect(jump.flight).toBeLessThan(jumpFloat.flight - 0.2);
  });

  it("their speeds are those of the men's game: a float about 60 km/h, a jump float about 70, a jump serve over 90", () => {
    // top speeds measured in men's international play: 63, 73 and 125 km/h (Häyrinen et al. 2007)
    const kmh = (k: ServeKind) => serve(k).e!.speed * 3.6;
    expect(kmh('float')).toBeGreaterThan(55);
    expect(kmh('float')).toBeLessThan(66);
    expect(kmh('jumpFloat')).toBeGreaterThan(66);
    expect(kmh('jumpFloat')).toBeLessThan(78);
    expect(kmh('jump')).toBeGreaterThan(90);
    expect(kmh('jump')).toBeLessThan(125);
  });

  it('a float leaves the hand without spin and knuckles, standing or jumping; a jump serve is topspin', () => {
    for (const k of ['float', 'jumpFloat'] as const) {
      const r = serve(k);
      expect(r.spin, k).toBe(0);
      expect(r.knuckle, k).toBeGreaterThan(0);
    }
    const j = serve('jump');
    expect(j.spin).toBeGreaterThan(40);
    expect(j.knuckle).toBe(0);
  });

  it('the float is hit with the feet on the floor; the jump float and the jump serve at the top of a jump', () => {
    expect(serve('float').jumpH).toBe(0);
    const jf = serve('jumpFloat');
    const j = serve('jump');
    expect(jf.jumpH).toBeGreaterThan(0.5);
    expect(j.jumpH).toBeGreaterThan(0.5);
    // (0.55 m of jump, less than the 0.83 a jump float took off a full spike jump: it is a quick, small one,
    // about half a jump serve's in men's play. So the ball is met 0.49 m over a standing float, not 0.76)
    expect(jf.contactY).toBeGreaterThan(serve('float').contactY + 0.4);
    expect(j.jumpH).toBeGreaterThan(jf.jumpH + 0.2);
  });

  it('each serve has its own toss: low for the floats, high and far ahead for the jump serve', () => {
    const [float, jumpFloat, jump] = SERVE_KINDS.map((k) => serve(k));
    // how far the toss tops out over where it is hit, and how long it is in the air
    expect(float.tossApex - float.contactY).toBeGreaterThan(0.5);
    expect(float.tossApex - float.contactY).toBeLessThan(1.0);
    expect(jumpFloat.tossApex - jumpFloat.contactY).toBeGreaterThan(0.5);
    expect(jumpFloat.tossApex - jumpFloat.contactY).toBeLessThan(1.1);
    // (2.3 m, where it was 1.8: men's tosses are in the air 1.45-1.8 s before the hit, SERVE.run)
    expect(jump.tossApex - jump.contactY).toBeGreaterThan(1.8);
    expect(jump.tossApex - jump.contactY).toBeLessThan(2.6);
    expect(jump.hitT - jump.tossT).toBeGreaterThan(jumpFloat.hitT - jumpFloat.tossT + 0.2);
    // the jump serve's run-up is the long one: a full spike approach against a step and a half
    const run = (r: typeof jump) => r.back - (r.takeoffZ - COURT.halfLength);
    expect(run(jumpFloat)).toBeGreaterThan(0.7);
    expect(run(jump)).toBeGreaterThan(run(jumpFloat) + 1);
  });

  it('a person has time to see the toss before the run-up has to start, when they run themselves (a run the toss sets off goes on the same step)', () => {
    expect(ownServe('jumpFloat').runAt).toBeGreaterThan(0.1);
    expect(ownServe('jump').runAt).toBeGreaterThan(0.2);
    for (const k of ['jumpFloat', 'jump'] as const) expect(serve(k).runAt, k).toBeLessThan(0.05);
  });

  it('from where the drill stands you, a clean jump float or jump serve takes off behind the end line', () => {
    for (const k of ['jumpFloat', 'jump'] as const) {
      const r = serve(k);
      // (planned with the toss, the run ends just behind the line: the toes clear it by `SERVE.run.line` at least)
      expect(r.takeoffZ - COURT.halfLength, k).toBeGreaterThan(SERVE.foot + SERVE.run.line);
      expect(r.e!.footFault, k).toBe(false);
      // (your own run-up has room to be a step long)
      const own = ownServe(k);
      expect(own.e!.grade, k).toBe('Perfect');
      expect(own.takeoffZ - COURT.halfLength, k).toBeGreaterThan(0.8);
      expect(own.e!.footFault, k).toBe(false);
    }
    // the jump serve carries the server into the court (FIVB rule 12.4.3 allows the landing)
    expect(serve('jump').landZ).toBeLessThan(COURT.halfLength);
    expect(ownServe('jump').landZ).toBeLessThan(COURT.halfLength);
  });

  it('a hop on the spot under a float toss adds height, not pace: the pace of a jump float comes from its run-up', () => {
    const standing = ownServe('float');
    const hop = ownServe('float', { hop: true });
    const run = serve('jumpFloat');
    expect(hop.e?.serve).toBe('float');
    expect(hop.jumpH).toBeGreaterThan(0.3);
    expect(hop.contactY).toBeGreaterThan(standing.contactY + 0.3);
    expect(hop.spin).toBe(0);
    expect(hop.e!.speed).toBeLessThan(standing.e!.speed * 1.08);
    expect(run.e!.speed).toBeGreaterThan(hop.e!.speed * 1.1);
  });

  it('a jump serve hit with the feet on the floor is a topspin serve with less behind it', () => {
    const standing = serveRun({ kind: 'jump', jump: false, toss: SERVE.float, user: { back: SERVE.float.back } });
    const jumped = serve('jump');
    expect(standing.e?.serve).toBe('jump');
    expect(standing.jumpH).toBe(0);
    expect(standing.spin).toBeGreaterThan(20);
    expect(standing.e!.speed).toBeLessThan(jumped.e!.speed * 0.8);
  });
});

describe('the risk of each serve (the player can fault, the AI never does)', () => {
  it('a float mistimed either way still lands in: it is the safe serve', () => {
    for (const k of ['float', 'jumpFloat'] as const)
      for (const sd of [-2, -1, 1, 2]) {
        const r = serve(k, sd);
        expect(r.e?.kind, `${k} ${sd}`).toBe('serve');
        expect(r.in, `${k} ${sd}`).toBe(true);
      }
  });

  it('a jump serve met early flies flat and long: the serve with the most pace is the one that misses', () => {
    for (const sd of [-1, -2]) {
      const r = serve('jump', sd);
      expect(r.e!.grade).toBe('Early');
      expect(r.in).toBe(false);
      expect(r.ball.z).toBeLessThan(-COURT.halfLength);
    }
  });

  it('a mistimed serve is a slower serve', () => {
    for (const k of SERVE_KINDS) expect(serve(k, 2).e!.speed, k).toBeLessThan(serve(k).e!.speed * 0.9);
  });
});

describe('the foot fault (FIVB rule 12.4.3)', () => {
  it('a float hit with the feet on the end line is a fault; from behind it, it is not', () => {
    expect(serve('float', 0, 0.05).e!.footFault).toBe(true);
    expect(serve('float', 0, 0.5).e!.footFault).toBe(false);
  });

  it('a jump serve is judged where the feet leave the floor: starting too close takes off on the line or in the court', () => {
    const close = ownServe('jump', { back: SERVE.jump.back - 1.2 });
    expect(close.takeoffZ).toBeLessThan(COURT.halfLength + SERVE.foot);
    expect(close.e!.footFault).toBe(true);
    // landing in the court after the hit is no fault
    for (const clean of [serve('jump'), ownServe('jump')]) {
      expect(clean.landZ).toBeLessThan(COURT.halfLength);
      expect(clean.e!.footFault).toBe(false);
    }
  });

  it('a run-up the toss sets off is as long as the room behind the line: from closer in it is a shorter one, and with no room it is a fault', () => {
    const clean = serve('jump');
    const run = (r: typeof clean) => r.back - (r.takeoffZ - COURT.halfLength);
    const near = serve('jump', 0, clean.back - 1.2);
    expect(near.e!.footFault).toBe(false);
    expect(run(near)).toBeLessThan(run(clean) - 0.8);
    expect(near.jumpH).toBeLessThan(clean.jumpH);
    const on = serve('jump', 0, 0.3);
    expect(on.takeoffZ).toBeLessThan(COURT.halfLength + SERVE.foot);
    expect(on.e!.footFault).toBe(true);
  });

  it('serving from outside the service zone (wide of the court) is a fault', () => {
    const r = ownToss({ x: COURT.halfWidth + 0.3, z: COURT.halfLength + 1 }, 'float', 'down');
    expect(r?.kind).toBe('serve');
    expect(r!.footFault).toBe(true);
  });

  it('the AI is never called for it', () => {
    for (const k of ['float', 'jump'] as const) expect(serveRun({ kind: k }).e!.footFault).toBe(false);
  });
});

/**
 * The player, standing at `at`, tosses (`kind`) and swings by hand: `when` is 'up' (0.1 s after the
 * toss, the ball still rising through the contact point) or 'down' (as it comes back down to it).
 */
function ownToss(at: { x: number; z: number }, kind: ServeKind, when: 'up' | 'down'): ContactEvent | null {
  const s = scene({ hooks: { aimTargetFor: (_a, out) => out.set(0, 0, -6) } });
  const { sim } = s;
  const a = s.athlete('OH', 1, { ...at, yaw: 0 }, { user: true });
  expect(sim.contact.serveToss(a, kind)).toBe(true);
  let swung = false;
  // (the hand comes in between two steps, as a press does in the game)
  s.run(3, () => {
    if (!swung) {
      const info = sim.contact.ideal(a, sim.simTime, 0.8);
      const go = when === 'up' ? sim.simTime >= 0.1 : !!info && sim.simTime >= info.t - ContactSystem.swingLead(1);
      if (go) {
        sim.contact.startSwing(a);
        swung = true;
      }
    }
    return s.touches.length > 0;
  });
  return s.touches[0]?.ev ?? null;
}

describe('the toss', () => {
  it('is hit at its top or on its way down: a swing at a ball still on its way up is a swing too early', () => {
    const up = ownToss({ x: 0, z: COURT.halfLength + 1 }, 'float', 'up');
    expect(up?.grade).toBe('Miss');
    expect(up?.note).toBe('Swung early');
    const down = ownToss({ x: 0, z: COURT.halfLength + 1 }, 'float', 'down');
    expect(down?.kind).toBe('serve');
    expect(down?.grade).toBe('Perfect');
  });

  it('every server waits for it: nobody hits a toss a tenth of a second after it leaves the hand', () => {
    for (const user of [undefined, { back: SERVE.float.back }]) {
      const r = serveRun({ kind: 'float', user });
      expect(r.hitT - r.tossT).toBeGreaterThan(0.7);
      expect(r.tossApex).toBeGreaterThan(r.contactY + 0.4);
    }
  });
});

describe('the toss button is held: the longer, the higher the toss', () => {
  /** how high a toss held `hold` s tops out, how long until it is back at the hand, and how far ahead */
  function toss(kind: ServeKind, hold: number) {
    const s = scene();
    const { sim } = s;
    const ball = sim.ball;
    const a = s.athlete('OH', 1, { x: 0, z: COURT.halfLength + 4, yaw: 0 });
    expect(sim.contact.serveToss(a, kind, tossFor(kind, hold))).toBe(true);
    const y0 = ball.pos.y;
    const z0 = ball.pos.z;
    let apex = y0;
    s.run(5, () => {
      apex = Math.max(apex, ball.pos.y);
      return ball.pos.y <= y0;
    });
    return { over: apex - a.standReach, t: sim.simTime, ahead: z0 - ball.pos.z };
  }

  it("a tap is the lowest toss, a long hold the highest, and about a third of a second is the serve's own", () => {
    for (const kind of SERVE_KINDS) {
      const own = SERVE[kind].tossHigh;
      // (the air takes up to a tenth off the top)
      const near = (got: number, want: number) => {
        expect(got, `${kind}: ${got} for ${want}`).toBeGreaterThan(want * 0.85);
        expect(got, `${kind}: ${got} for ${want}`).toBeLessThan(want * 1.02);
      };
      near(toss(kind, 0).over, own * SERVE.hold.low);
      near(toss(kind, tossGroove()).over, own);
      near(toss(kind, SERVE.hold.full).over, own * SERVE.hold.high);
      // holding on past full adds nothing
      expect(toss(kind, 3).over, kind).toBeCloseTo(toss(kind, SERVE.hold.full).over, 2);
    }
    expect(tossGroove()).toBeGreaterThan(0.25);
    expect(tossGroove()).toBeLessThan(0.45);
  });

  it('a higher toss is in the air longer, and a jump server tosses it further ahead to fill that time with run-up', () => {
    for (const kind of SERVE_KINDS) {
      const low = toss(kind, 0);
      const own = toss(kind, tossGroove());
      const high = toss(kind, SERVE.hold.full);
      expect(low.t, kind).toBeLessThan(own.t - 0.1);
      expect(high.t, kind).toBeGreaterThan(own.t + 0.1);
      if (kind === 'float') {
        // a standing float's toss comes down in front of the hitting shoulder however high it goes
        expect(Math.abs(low.ahead - own.ahead), kind).toBeLessThan(0.2);
        expect(Math.abs(high.ahead - own.ahead), kind).toBeLessThan(0.2);
      } else {
        // further ahead as its time in the air grows: by about a quarter for the highest, by a few metres at most
        expect(high.ahead / own.ahead, kind).toBeGreaterThan(1.15);
        expect(high.ahead / own.ahead, kind).toBeLessThan(1.35);
        expect(low.ahead / own.ahead, kind).toBeLessThan(0.8);
        expect(high.ahead - own.ahead, kind).toBeLessThan(1.5);
      }
    }
  });

  it('the highest jump serve toss gives the longest run-up, still taking off behind the end line from where the drill stands you', () => {
    const run = (r: { back: number; takeoffZ: number; e: ContactEvent | null }, what: string) => {
      expect(r.e?.grade, what).toBe('Perfect');
      expect(r.e?.footFault, what).toBe(false);
      return r.back - (r.takeoffZ - COURT.halfLength);
    };
    const holds = [0, tossGroove(), SERVE.hold.full];
    const [tap, own, high] = holds.map((hold) => run(ownServe('jump', { hold }), `your own run, hold ${hold}`));
    expect(tap).toBeLessThan(own - 0.5);
    expect(high).toBeGreaterThan(own + 0.5);
    // a real jump server's approach is three or four steps
    expect(high).toBeLessThan(4);
    // a run the toss sets off is a full one under the serve's own toss already, and a higher one (`SERVE.run.highest`
    // times as high at the most) only takes it closer to the line: 0.15 m here
    const under = (hold: number) => serveRun({ kind: 'jump', toss: { toss: 0, tossHigh: tossHeight(SERVE.run.jump, hold) }, user: {} });
    const [low, full, most] = holds.map((hold) => run(under(hold), `hold ${hold}`));
    expect(low).toBeLessThan(full - 0.5);
    expect(most).toBeGreaterThan(full + 0.1);
    expect(most).toBeLessThan(4);
  });
});

describe('the toss sets off the run-up (`Game.autoRun`)', () => {
  it('a player times the toss and the swing: the run-up and the jump are done for them, as an AI server does them', () => {
    for (const k of ['jumpFloat', 'jump'] as const) {
      const you = ownServe(k, { auto: true });
      const ai = serve(k);
      expect(you.e!.serve, k).toBe(k);
      expect(you.e!.grade, k).toBe('Perfect');
      expect(you.e!.footFault, k).toBe(false);
      expect(you.jumpH, k).toBeCloseTo(ai.jumpH, 1);
      expect(Math.abs(you.takeoffZ - ai.takeoffZ), k).toBeLessThan(0.1);
      expect(Math.abs(you.hitT - you.tossT - (ai.hitT - ai.tossT)), k).toBeLessThan(0.03);
    }
  });

  it("until the ball is hit their feet are the serve's, whatever keys are held; down in the court they are the player's again", () => {
    const left = { moveX: -1, sprint: true, steering: true };
    const [still, steered] = [{}, left].map((keys) => ownServe('jump', { auto: true, keys }));
    expect(steered.e!.grade).toBe('Perfect');
    const at = (r: typeof still, t: number) => r.path.find((p) => p.t >= t)!;
    const hit = still.hitT - still.tossT;
    expect(at(steered, hit).x).toBeCloseTo(at(still, hit).x, 1);
    expect(at(steered, hit).z).toBeCloseTo(at(still, hit).z, 1);
    expect(at(steered, hit + 1).x).toBeLessThan(at(still, hit + 1).x - 1);
  });
});

describe('a serve called off with the toss up', () => {
  /** a jump serve or a jump float tossed as in the app, `after` s ago */
  const tossed = (k: ServeKind, after: number) => {
    const game = headlessGame('serve', 'OH', 2024, { autoRun: true });
    const drill = game.mode as ServeDrill;
    const { me } = game.sim;
    game.frame({ ...idleIntent(), keys: [`Digit${SERVE_KINDS.indexOf(k) + 1}`] });
    for (let i = 0; i < 20 || !drill.canServe(me); i++) game.frame();
    const press = { ...idleIntent(), pressed: ['toss' as const], held: ['toss' as const] };
    game.frame(press);
    for (const t = game.sim.simTime; game.sim.simTime - t < tossGroove();) game.frame();
    game.frame({ ...idleIntent(), released: ['toss'] });
    for (const t = game.sim.simTime; game.sim.simTime - t < after;) game.frame();
    return { game, me, drill };
  };

  it('N in the run-up: no ball, so nobody runs on and jumps, and the next serve starts behind the line', () => {
    for (const k of ['jumpFloat', 'jump'] as const)
      for (const after of [0.2, 0.5, 0.8]) {
        const { game, me, drill } = tossed(k, after);
        const grounded = me.state === 'ground' || me.state === 'load';
        drill.restartRep();
        let high = 0;
        for (let i = 0; i < 180; i++) {
          game.frame();
          high = Math.max(high, me.pos.y);
        }
        // before: they ran in, jumped 0.8 m and stopped over two metres inside the court
        if (grounded) expect(high, `${k}, ${after} s`).toBe(0);
        expect(me.pos.z, `${k}, ${after} s`).toBeGreaterThan(COURT.halfLength);
      }
  });

  it('N in the plant itself: the next jump is an ordinary one, not the end of that run', () => {
    const { game, me, drill } = tossed('jump', 0.2);
    for (let i = 0; i < 180 && me.state !== 'load'; i++) game.frame();
    expect(me.state).toBe('load');
    drill.restartRep();
    for (let i = 0; i < 60; i++) game.frame();
    // before: it kept 0.68 of its speed through the plant and 0.7 on landing, 2.97 m/s after it where 1.14 is right
    expect(me.through).toBeNull();
    expect(me.plantCarry).toBe(PLAYER.plantCarry);
  });

  it('put on another spot they stand there', () => {
    const { game, me } = tossed('jump', 0.4);
    game.host.placeUser(2, 5, 0);
    for (let i = 0; i < 120; i++) game.frame();
    expect(Math.hypot(me.pos.x - 2, me.pos.z - 5)).toBeLessThan(0.05);
  });
});

describe('a serve is rated by the pass it forces (0-4, as coaches chart serves)', () => {
  it('a perfect pass is worth 1 to the server, a pass off the net 2, an out-of-system pass or an overpass 3', () => {
    expect(rateServe(3, false).rating).toBe(1);
    expect(rateServe(2, false).rating).toBe(2);
    expect(rateServe(1, false).rating).toBe(3);
    expect(rateServe(0, true).rating).toBe(3);
  });

  it('the rep stops at the pass: a shank, a pass that leaves the court, is charted as an ace', () => {
    expect(rateServe(0, false)).toEqual({ rating: 4, label: 'ACE · SHANKED' });
  });
});

describe("the drill's receivers pass as they did before the Mini Rally's Pro serves got faster", () => {
  // (`AI` passes better since Pro's jump serves went up to 76-112 km/h, to keep the Mini Rally's
  // reception where it was. Your serve in the drill did not get faster, so its passers keep the old
  // numbers, from the drill's own section: with `AI`'s, your jump serve rated 1.93 instead of 2.31)
  it("each receiver plays SERVE_DRILL's pass skill and serve pressure, not AI's", () => {
    const drill = headlessGame('serve', 'OH').mode as ServeDrill;
    const receivers = [...drill.away.players.values()];
    expect(receivers.length).toBe(3);
    for (const a of receivers) {
      expect(a.ai.defenderSkill).toBe(SERVE_DRILL.receive.defenderSkill);
      expect(a.ai.passPressure).toBe(SERVE_DRILL.receive.passPressure);
      expect(a.ai.defenderSkill).not.toBe(AI.defenderSkill);
      expect(a.ai.passPressure).not.toBe(AI.passPressure);
    }
  });
});
