import { describe, expect, it } from 'vitest';
import { BALL, BLOCK, COURT, SIM } from '../src/config';
import type { Athlete } from '../src/game/athlete';
import { blockPose, type BlockHand } from '../src/game/blockHands';
import { plainShape, stepBlockShape, type BlockShape } from '../src/game/blockShape';
import { idleIntent } from '../src/game/intent';
import { dimsFor } from '../src/game/proportions';
import { blockJump } from './blockScene';
import { scene } from './scene';

// The blocker's player shapes the block (#113): 1 both hands to the left, 2 to the right, 3 spread in
// a Y, 4 pulled out of the way. The hands travel: a late change is a late block.

const DT = 1 / SIM.hz;
const net = { netTop: COURT.netHeightMen, assist: 0 };

/** a blocker at the top of its jump, `z` m off the net, its hands up */
function up(z = 0.45, height = 1): { a: Athlete; hands: () => BlockHand[]; go: (shape: BlockShape | null, s: number) => void } {
  const s = scene();
  const a = s.athlete('MB', 1, { x: 0, z, yaw: 0 });
  a.isUser = true;
  const act = a.startAction('block', -1);
  a.state = 'air';
  a.jumpH = blockJump(a);
  a.pos.y = a.jumpH * height;
  act.press = blockPose(a, act, 0, net).press;
  return {
    a,
    hands: () => blockPose(a, act, 0, net).plates,
    go: (shape, time) => {
      a.blockShape = shape;
      for (let t = 0; t < time; t += DT) {
        stepBlockShape(a, DT);
        act.press = blockPose(a, act, 0, net).press;
      }
    },
  };
}
const palms = (p: BlockHand[]) => p.filter((h) => !h.arm);
/** the middle of the two hands along the net, and the open net between them */
const middle = (p: BlockHand[]) => palms(p).reduce((m, h) => m + h.c.x / 2, 0);
const gap = (p: BlockHand[]) => Math.abs(palms(p)[1].c.x - palms(p)[0].c.x) - 2 * palms(p)[0].hw;
const top = (p: BlockHand[]) => Math.max(...palms(p).map((h) => h.tip!.y));
/** how long (s) the hands take to get from one shape to another */
function takes(from: BlockShape | null, to: BlockShape): number {
  const b = up();
  b.go(from, 1);
  const end = up();
  end.go(to, 1);
  let t = 0;
  const off = () =>
    Math.max(...palms(b.hands()).map((h, i) => Math.hypot(h.c.x - palms(end.hands())[i].c.x, h.c.y - palms(end.hands())[i].c.y)));
  while (off() > BALL.radius / 2 && t < 1) {
    b.go(to, DT);
    t += DT;
  }
  return t;
}

describe('the shapes of a block', () => {
  it('left and right reach both hands that way along the net, as the blocker sees it, and lower', () => {
    const plain = up().hands();
    const left = up();
    left.go('left', 1);
    const right = up();
    right.go('right', 1);
    // (facing -z, the right hand is +x)
    expect(middle(left.hands())).toBeLessThan(middle(plain) - 0.3);
    expect(middle(right.hands())).toBeGreaterThan(middle(plain) + 0.3);
    expect(top(left.hands())).toBeLessThan(top(plain));
  });

  it('reaching to a side is the whole upper body leaning: the arms stay straight and the head goes with them', () => {
    for (const shape of ['left', 'right'] as const) {
      const b = up();
      b.go(shape, 1);
      const p = b.hands();
      const way = shape === 'right' ? 1 : -1;
      // the head makes room: it leans that way too, less far than the hands
      const head = p.find((h) => h.part === 'head')!;
      expect(head.c.x * way).toBeGreaterThan(0.1);
      expect(head.c.x * way).toBeLessThan(middle(p) * way - 0.1);
      // from the shoulders to the fingertips each arm is one line, out to that side
      for (const h of palms(p)) expect(h.u.x * way).toBeGreaterThan(0.2);
      for (const i of [0, 3]) {
        const [hand, fore, upper] = p.slice(i, i + 3);
        for (const k of ['x', 'y', 'z'] as const) {
          expect(hand.u[k]).toBeCloseTo(fore.u[k], 6);
          expect(Math.abs(upper.u[k] - fore.u[k]), `${shape} ${k}`).toBeLessThan(0.25);
        }
      }
    }
  });

  it('a Y block covers more net, with room for a ball between the hands, and gets a little less high', () => {
    const plain = up().hands();
    const wide = up();
    wide.go('wide', 1);
    expect(gap(plain)).toBeLessThan(2 * BALL.radius);
    expect(gap(wide.hands())).toBeGreaterThan(2 * BALL.radius);
    expect(top(wide.hands())).toBeLessThan(top(plain));
    expect(middle(wide.hands())).toBeCloseTo(0, 6);
  });

  it('hidden hands are behind the net and no higher than the head: a ball at block height goes by', () => {
    const b = up();
    b.go('hide', 1);
    const d = dimsFor(b.a.height);
    for (const h of b.hands().filter((p) => p.part !== 'head')) {
      expect(h.tip!.z).toBeGreaterThan(0);
      expect(h.tip!.y).toBeLessThan(b.a.pos.y + d.H);
    }
  });

  it('changing the block takes as long as the hands need: left to right is longer than up to left', () => {
    const left = takes(null, 'left');
    expect(left).toBeGreaterThan(0.1);
    expect(left).toBeLessThan(0.3);
    expect(takes('left', 'right')).toBeGreaterThan(left + 0.08);
    const hide = takes(null, 'hide');
    expect(hide).toBeGreaterThan(0.15);
    expect(hide).toBeLessThan(0.4);
  });

  it('a block nobody shapes is the block it always was', () => {
    const b = up();
    const before = JSON.stringify(b.hands());
    b.go(null, 0.5);
    expect(JSON.stringify(b.hands())).toBe(before);
  });
});

describe('which way a block faces', () => {
  /** the two palms, and how far each is to the blocker's own right */
  function turned(yaw: number) {
    const b = up(0.8);
    b.a.yaw = yaw;
    b.go(null, DT);
    const p = palms(b.hands());
    const right = (h: BlockHand) => (h.c.x - b.a.pos.x) * Math.cos(yaw) - (h.c.z - b.a.pos.z) * Math.sin(yaw);
    return { p, right: p.map(right), ahead: p.map((h) => -(h.c.x - b.a.pos.x) * Math.sin(yaw) - (h.c.z - b.a.pos.z) * Math.cos(yaw)) };
  }

  it('whichever way the body is turned, the arms go up side by side in front of it: they never cross, nor go behind the head', () => {
    for (let yaw = -Math.PI; yaw <= Math.PI; yaw += Math.PI / 16) {
      const t = turned(yaw);
      expect(t.right[1] - t.right[0], `turned ${yaw.toFixed(2)}`).toBeGreaterThan(0.15);
      for (const a of t.ahead) expect(a, `turned ${yaw.toFixed(2)}`).toBeGreaterThan(-0.02);
    }
  });

  it('the shoulders turn square to the net from feet a little off it; with your back to the net nothing is pressed over it', () => {
    const square = turned(0);
    const off = turned(BLOCK.square / 2);
    for (const i of [0, 1]) for (const k of ['x', 'y', 'z'] as const) expect(off.p[i].c[k]).toBeCloseTo(square.p[i].c[k], 6);
    for (const h of turned(Math.PI).p) expect(h.u.y).toBeCloseTo(1, 6);
  });
});

describe('hiding the hands', () => {
  // every place a blocker can stand, every height of the jump, all the way in and back out
  const spots = [0.22, 0.3, 0.4, 0.55, 0.8];
  const heights = [0.3, 0.6, 1];

  it('never takes an arm through the net: it comes back over the tape before it drops', () => {
    for (const z of spots)
      for (const height of heights) {
        const b = up(z, height);
        b.go(null, DT);
        for (const shape of ['hide', null] as const)
          for (let t = 0; t < 0.6; t += DT) {
            b.go(shape, DT);
            for (const p of b.hands().filter((h) => h.part !== 'head')) {
              const heel = { y: p.c.y - p.u.y * p.hl, z: p.c.z - p.u.z * p.hl };
              const tip = { y: p.c.y + p.u.y * p.hl, z: p.c.z + p.u.z * p.hl };
              // below the tape, all of it is on the blocker's side
              for (let i = 0; i <= 10; i++) {
                const y = heel.y + ((tip.y - heel.y) * i) / 10;
                const pz = heel.z + ((tip.z - heel.z) * i) / 10;
                if (y < COURT.netHeightMen) expect(pz, `z ${z} jump ${height} t ${t.toFixed(2)} ${shape}`).toBeGreaterThan(0.02);
              }
            }
          }
      }
  });

  it('never takes a hand or an arm through the head or the chest, on the way in or out to a side', () => {
    for (const z of spots) {
      const b = up(z);
      const d = dimsFor(b.a.height);
      const neck = b.a.pos.y + d.hipY + d.spineY + d.spineLen + d.chestLen;
      for (let t = 0; t < 1.2; t += DT) {
        b.go(t < 0.6 ? 'hide' : 'left', DT);
        const head = b.hands().find((h) => h.part === 'head')!.c;
        for (const p of b.hands().filter((h) => h.part !== 'head' && h.part !== 'upper'))
          for (let i = -5; i <= 5; i++) {
            const q = { x: p.c.x + (p.u.x * p.hl * i) / 5, y: p.c.y + (p.u.y * p.hl * i) / 5, z: p.c.z + (p.u.z * p.hl * i) / 5 };
            const r = Math.hypot(q.x - head.x, q.z - head.z);
            if (q.y > neck) expect(r, `head, z ${z} t ${t.toFixed(2)}`).toBeGreaterThan(BLOCK.head.width / 2 + 0.03);
            // the chest is about 12 cm deep in front of the shoulders and as wide as they are
            else if (Math.abs(q.x - b.a.pos.x) < d.shoulderX - 0.03)
              expect(b.a.pos.z - q.z, `chest, z ${z} t ${t.toFixed(2)}`).toBeGreaterThan(0.12);
          }
      }
    }
  });

  it('opens the elbows out to the sides when there is no room in front of the chest', () => {
    const out = (z: number) => {
      const b = up(z);
      b.go('hide', 1);
      const fore = b.hands().filter((h) => h.arm && !h.part)[1];
      return Math.abs(fore.c.x - b.a.pos.x);
    };
    expect(out(0.22)).toBeGreaterThan(out(0.6) + 0.08);
  });
});

describe('picking the shape', () => {
  /** a player's blocker in a seat, and a frame of their hands */
  function player() {
    const s = scene();
    const a = s.athlete('MB', 1, { x: 0, z: 0.45, yaw: 0 }, { user: true });
    const seat = s.sim.seatOf(a)!;
    const frame = (keys: string[], o: { press?: boolean; release?: boolean } = {}) => {
      const i = idleIntent();
      i.keys = [...keys];
      if (o.press) i.pressed.push('block');
      if (o.release) i.released.push('block');
      seat.hear(2 * DT, i);
      s.step(2);
      return i.keys;
    };
    return { a, frame, s };
  }

  it('1 is left, 2 is right, 3 is the Y and 4 hides the hands, and the key again goes back to the plain block', () => {
    const p = player();
    p.frame([], { press: true });
    for (const [key, shape] of [
      ['Digit1', 'left'],
      ['Digit2', 'right'],
      ['Digit3', 'wide'],
      ['Digit4', 'hide'],
    ] as const) {
      p.frame([key]);
      expect(p.a.blockShape).toBe(shape);
    }
    p.frame(['Digit4']);
    expect(p.a.blockShape).toBe(null);
  });

  it('in a block the keys are the block’s and no set call’s; out of one they are left for the calls', () => {
    const p = player();
    expect(p.frame(['Digit2'])).toEqual(['Digit2']);
    expect(p.a.blockShape).toBe(null);
    p.frame([], { press: true });
    expect(p.frame(['Digit2'])).toEqual([]);
    expect(p.a.blockShape).toBe('right');
  });

  it('a key pressed before the block does not shape it, and the next block starts plain', () => {
    const p = player();
    p.frame(['Digit1'], { press: true });
    expect(p.a.blockShape).toBe(null);
    for (const key of ['Digit1', 'Digit4']) {
      p.frame([key]);
      p.frame([], { release: true });
      for (let i = 0; i < 60; i++) p.frame([]);
      p.frame([], { press: true });
      expect(p.a.blockShape).toBe(null);
      expect(p.a.shapeTravel).toEqual(plainShape());
    }
  });
});
