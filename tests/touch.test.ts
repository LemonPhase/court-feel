import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA, PLAYER, POSITIONS, SIM, TOUCH } from '../src/config';
import { CameraRig } from '../src/camera/cameraRig';
import type { Stick } from '../src/core/input';
import { TouchPad, type PadButton, type PadInput } from '../src/core/touchPad';
import { Athlete } from '../src/game/athlete';
import { readIntent } from '../src/game/intent';
import { SET_PLAYS } from '../src/game/plays';
import { UserController } from '../src/game/userController';
import { Hud } from '../src/ui/hud';
import {
  BLOCK_SLIDE_KEYS,
  SheetFingers,
  SkipFingers,
  TouchControls,
  WheelFingers,
  type TouchHost,
  type TouchSheet,
  type WheelHost,
} from '../src/ui/touchControls';

const DT = 1 / SIM.hz;

/** the slice of Input the pad and the controller use, without a DOM */
class FakeInput implements PadInput {
  held = new Set<string>();
  pressed = new Set<string>();
  released = new Set<string>();
  log: string[] = [];
  mouseDX = 0;
  mouseDY = 0;
  readonly stick: Stick = { active: false, x: 0, y: 0, sprint: false };
  down(c: string): void {
    if (this.held.has(c)) return;
    this.held.add(c);
    this.pressed.add(c);
    this.log.push('+' + c);
  }
  up(c: string): void {
    if (!this.held.has(c)) return;
    this.held.delete(c);
    this.released.add(c);
    this.log.push('-' + c);
  }
  isDown(c: string): boolean {
    return this.held.has(c);
  }
  consumePress(c: string): boolean {
    return this.pressed.delete(c);
  }
  consumeRelease(c: string): boolean {
    return this.released.delete(c);
  }
  peekPress(c: string): boolean {
    return this.pressed.has(c);
  }
  clearEdges(): void {
    this.pressed.clear();
    this.released.clear();
  }
}

/** a phone held sideways: buttons on the right, the stick on the left */
const W = 844;
const H = 390;
const BUTTONS: Record<string, { x: number; y: number; r: number }> = {
  hit: { x: W - 74, y: H - 74, r: 46 },
  jump: { x: W - 176, y: H - 76, r: 40 },
  block: { x: W - 75, y: H - 173, r: 35 },
  pass: { x: W - 160, y: H - 166, r: 32 },
};

function rig(
  opts: {
    airborne?: () => boolean;
    closing?: () => boolean;
    asksJump?: () => boolean;
    wantsSet?: () => boolean;
    blockKey?: () => string | null | undefined;
  } = {},
) {
  const input = new FakeInput();
  const pad = new TouchPad(input, {
    airborne: opts.airborne ?? (() => false),
    closing: opts.closing,
    asksJump: opts.asksJump ?? (() => false),
    wantsSet: opts.wantsSet ?? (() => false),
    blockKey: opts.blockKey ?? (() => undefined),
    slideKeys: BLOCK_SLIDE_KEYS,
    lookSens: () => 1,
    width: () => W,
    buttonAt: (x, y) => {
      for (const [id, b] of Object.entries(BUTTONS)) if (Math.hypot(x - b.x, y - b.y) <= b.r) return id as PadButton;
      return null;
    },
  });
  return { input, pad };
}

describe('touch pad: joystick', () => {
  it('floats under the thumb; deflection is analog and camera-relative forward is screen up', () => {
    const { input, pad } = rig();
    pad.begin(1, 200, 300, 0);
    expect(input.stick.active).toBe(true);
    expect(input.stick.x).toBe(0);
    expect(input.stick.y).toBe(0);
    // half a radius up: forward at about half speed (past the dead zone)
    pad.move(1, 200, 300 - TOUCH.stickRadius * 0.5);
    expect(input.stick.y).toBeGreaterThan(0.35);
    expect(input.stick.y).toBeLessThan(0.5);
    expect(Math.abs(input.stick.x)).toBeLessThan(1e-9);
    expect(input.stick.sprint).toBe(false);
    // way past the ring: clamped to full deflection, and that is the approach (sprint)
    pad.move(1, 200, 300 - TOUCH.stickRadius * 2);
    expect(input.stick.y).toBeCloseTo(1, 6);
    expect(input.stick.sprint).toBe(true);
    expect(pad.stickView.deflect).toBe(1);
    // hysteresis: easing back a little keeps running, coming well in stops it
    pad.move(1, 200, 300 - TOUCH.stickRadius * (TOUCH.sprintOn - 0.05));
    expect(input.stick.sprint).toBe(true);
    pad.move(1, 200, 300 - TOUCH.stickRadius * (TOUCH.sprintOff - 0.05));
    expect(input.stick.sprint).toBe(false);
    pad.end(1);
    expect(input.stick.active).toBe(false);
    expect(input.stick.y).toBe(0);
  });

  it('a touch on the right half is not a stick, and only one stick at a time', () => {
    const { input, pad } = rig();
    const look = pad.begin(1, 600, 300, 0);
    expect(look.kind).toBe('look');
    expect(input.stick.active).toBe(false);
    const stick = pad.begin(2, 150, 300, 0);
    expect(stick.kind).toBe('stick');
    const second = pad.begin(3, 300, 250, 0);
    expect(second.kind).toBe('look');
  });

  it('drives the athlete through the controller: push the stick out and the approach runs', () => {
    const { input, pad } = rig();
    const cam = new CameraRig(16 / 9);
    cam.yaw = 0;
    const uc = new UserController();
    const a = new Athlete('OH', 1);
    a.place(0, 8, 0);
    uc.athlete = a;
    pad.begin(1, 150, 300, 0);
    pad.move(1, 150, 300 - TOUCH.stickRadius * 0.5);
    let t = 0;
    for (let i = 0; i < SIM.hz; i++) {
      uc.frame(DT, readIntent(input, cam));
      a.step(DT, (t += DT));
    }
    expect(a.cmd.moveZ).toBeLessThan(0); // forward = towards the net (-z) with yaw 0
    expect(a.cmd.sprint).toBe(false);
    const shuffle = a.speed;
    expect(shuffle).toBeGreaterThan(1);
    expect(shuffle).toBeLessThan(POSITIONS.OH.shuffleSpeed);
    pad.move(1, 150, 300 - TOUCH.stickRadius * 1.5);
    for (let i = 0; i < SIM.hz; i++) {
      uc.frame(DT, readIntent(input, cam));
      a.step(DT, (t += DT));
    }
    expect(a.cmd.sprint).toBe(true);
    expect(a.speed).toBeCloseTo(POSITIONS.OH.approachSpeed, 1);
  });
});

describe('touch pad: hold buttons', () => {
  it('JUMP is Space: hold loads, release takes off', () => {
    const { input, pad } = rig();
    const cam = new CameraRig(16 / 9);
    const uc = new UserController();
    const a = new Athlete('OH', 1);
    a.place(0, 8, 0);
    uc.athlete = a;
    uc.handlers.jump = () => a.jumpPress();
    uc.releaseHandlers.jump = () => a.jumpRelease();
    const b = BUTTONS.jump;
    pad.begin(1, b.x, b.y, 0);
    expect(input.isDown('Space')).toBe(true);
    let t = 0;
    const run = (n: number) => {
      for (let i = 0; i < n; i++) {
        uc.frame(DT, readIntent(input, cam));
        a.step(DT, (t += DT));
      }
    };
    run(1);
    expect(a.state).toBe('load');
    run(Math.round(PLAYER.loadMin * SIM.hz) + 2);
    expect(a.state).toBe('load');
    pad.end(1);
    expect(input.isDown('Space')).toBe(false);
    run(2);
    expect(a.state).toBe('air');
  });

  it('HIT is the left mouse button; a held button aims once the thumb leaves the dead zone', () => {
    const { input, pad } = rig();
    const b = BUTTONS.hit;
    pad.begin(1, b.x, b.y, 0);
    expect(input.isDown('Mouse0')).toBe(true);
    // a wobble inside the dead zone does not move the camera
    pad.move(1, b.x + 2, b.y + 1);
    expect(input.mouseDX).toBe(0);
    pad.move(1, b.x + TOUCH.lookDeadZone + 1, b.y);
    expect(input.mouseDX).toBeCloseTo(1 * TOUCH.lookScale, 6); // the dead-zone travel itself is swallowed
    pad.move(1, b.x + TOUCH.lookDeadZone + 21, b.y + 10);
    expect(input.mouseDX).toBeCloseTo(21 * TOUCH.lookScale, 6);
    expect(input.mouseDY).toBeCloseTo(10 * TOUCH.lookScale, 6);
    pad.end(1);
    expect(input.isDown('Mouse0')).toBe(false);
    expect(input.log).toEqual(['+Mouse0', '-Mouse0']);
  });

  it('a drag on empty right-half space is pure aim, and a thumb drag turns faster than the mouse', () => {
    const { input, pad } = rig();
    pad.begin(1, 600, 200, 0);
    pad.move(1, 700, 200);
    expect(input.held.size).toBe(0);
    // 100 px of thumb = CAMERA.sensitivity * lookScale * 100 rad, about a quarter turn at the default
    const rad = input.mouseDX * CAMERA.sensitivity;
    expect(rad).toBeGreaterThan(0.4);
    expect(rad).toBeLessThan(0.8);
  });

  it('in the air the whole right half is HIT (JUMP included), the left half still steers', () => {
    let air = false;
    const { input, pad } = rig({ airborne: () => air });
    air = true;
    const p = pad.begin(1, 650, 150, 0);
    expect(p.button).toBe('hit');
    expect(input.isDown('Mouse0')).toBe(true);
    pad.end(1);
    const j = pad.begin(2, BUTTONS.jump.x, BUTTONS.jump.y, 0);
    expect(j.button).toBe('hit');
    expect(input.isDown('Space')).toBe(false);
    pad.end(2);
    const s = pad.begin(3, 150, 300, 0);
    expect(s.kind).toBe('stick');
    // BLOCK still blocks in the air
    const bl = pad.begin(4, BUTTONS.block.x, BUTTONS.block.y, 0);
    expect(bl.button).toBe('block');
    expect(input.isDown('Mouse2')).toBe(true);
    expect(input.isDown('Space')).toBe(false);
  });

  it('while the lesson asks for the jump, JUMP is JUMP in the load too: let go and pressed again, it loads on', () => {
    let asks = true;
    const { input, pad } = rig({ airborne: () => true, asksJump: () => asks });
    const j = BUTTONS.jump;
    expect(pad.begin(1, j.x, j.y, 0).button).toBe('jump');
    expect(input.isDown('Space')).toBe(true);
    expect(input.isDown('Mouse0')).toBe(false);
    pad.end(1);
    // the rest of the right half is HIT as ever, and so is JUMP once the lesson has its jump
    expect(pad.begin(2, 650, 150, 0).button).toBe('hit');
    pad.end(2);
    asks = false;
    expect(pad.begin(3, j.x, j.y, 0).button).toBe('hit');
  });

  it('rolling the thumb from JUMP onto HIT takes off and winds up, then aims; lifting swings', () => {
    const { input, pad } = rig();
    const j = BUTTONS.jump;
    const h = BUTTONS.hit;
    pad.begin(1, j.x, j.y, 0);
    expect(input.isDown('Space')).toBe(true);
    // the roll must not turn the camera
    pad.move(1, j.x + 30, j.y);
    expect(input.mouseDX).toBe(0);
    pad.move(1, h.x - h.r + 2, h.y);
    expect(input.isDown('Space')).toBe(false);
    expect(input.isDown('Mouse0')).toBe(true);
    // now the drag aims
    pad.move(1, h.x - h.r + 12, h.y);
    expect(input.mouseDX).toBeCloseTo(10 * TOUCH.lookScale, 6);
    pad.end(1);
    expect(input.isDown('Mouse0')).toBe(false);
    expect(input.log).toEqual(['+Space', '-Space', '+Mouse0', '-Mouse0']);
  });

  it('BLOCK puts the hands up and loads a jump; the hands stay up through the air and come down on landing', () => {
    let air = false;
    const { input, pad } = rig({ airborne: () => air });
    const b = BUTTONS.block;
    pad.begin(1, b.x, b.y, 0);
    expect(input.isDown('Mouse2')).toBe(true);
    expect(input.isDown('Space')).toBe(true);
    air = true; // the load started
    pad.end(1);
    expect(input.isDown('Space')).toBe(false);
    expect(input.isDown('Mouse2')).toBe(true);
    pad.frame();
    expect(input.isDown('Mouse2')).toBe(true);
    air = false; // landed
    pad.frame();
    expect(input.isDown('Mouse2')).toBe(false);
  });

  it('on the closing steps of a block, letting go of BLOCK jumps and leaves the hands to go up', () => {
    let closing = true;
    let air = false;
    const { input, pad } = rig({ airborne: () => air, closing: () => closing });
    const b = BUTTONS.block;
    pad.begin(1, b.x, b.y, 0);
    pad.end(1);
    expect(input.isDown('Space')).toBe(false);
    pad.frame();
    expect(input.isDown('Mouse2')).toBe(true); // still planting
    closing = false;
    air = true;
    pad.frame();
    expect(input.isDown('Mouse2')).toBe(true);
    air = false; // landed
    pad.frame();
    expect(input.isDown('Mouse2')).toBe(false);
  });

  it('BLOCK sets instead (no jump) when the ball is dropping onto you', () => {
    const { input, pad } = rig({ wantsSet: () => true });
    const b = BUTTONS.block;
    pad.begin(1, b.x, b.y, 0);
    expect(input.isDown('Mouse2')).toBe(true);
    expect(input.isDown('Space')).toBe(false);
    pad.end(1);
    expect(input.isDown('Mouse2')).toBe(false);
  });

  it('letting go of SET in a jump set releases the ball in the air (it is not held until the landing)', () => {
    let air = false;
    const { input, pad } = rig({ wantsSet: () => true, airborne: () => air });
    const b = BUTTONS.block;
    pad.begin(1, b.x, b.y, 0);
    air = true; // the auto jump set took off
    pad.end(1);
    expect(input.isDown('Mouse2')).toBe(false);
    expect(pad.isHeld('block')).toBe(false);
  });

  it('holding BLOCK, a slide shapes the block: left, right, up for the Y, down to hide the hands, back for the plain one', () => {
    let on: string | null | undefined = undefined;
    const { input, pad } = rig({ blockKey: () => on });
    const b = BUTTONS.block;
    const far = TOUCH.blockSlide[0] + 4;
    /** the shape keys of this frame, and what the block then is (the same key again is the plain block) */
    const frame = () => {
      pad.frame();
      const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].filter((k) => input.consumePress(k));
      for (const k of keys) on = on === k ? null : k;
      return keys;
    };
    pad.begin(1, b.x, b.y, 0);
    pad.move(1, b.x - far, b.y);
    // not in a block yet (the press is waiting): nothing is shaped, and no set call is picked
    expect(frame()).toEqual([]);
    pad.move(1, b.x, b.y);
    frame();
    on = null;
    frame();
    pad.move(1, b.x - far, b.y);
    frame();
    expect(on).toBe('Digit1');
    pad.move(1, b.x + far, b.y + 5);
    frame();
    expect(on).toBe('Digit2');
    pad.move(1, b.x, b.y - far);
    frame();
    expect(on).toBe('Digit3');
    pad.move(1, b.x, b.y + far);
    frame();
    expect(on).toBe('Digit4');
    expect(frame()).toEqual([]);
    pad.move(1, b.x, b.y);
    frame();
    expect(on).toBe(null);
    // the finger shapes the block: it does not turn the camera
    expect(input.mouseDX).toBe(0);
    expect(input.mouseDY).toBe(0);
    // the hands stay as they are when it lets go
    pad.move(1, b.x - far, b.y);
    frame();
    pad.end(1);
    frame();
    expect(on).toBe('Digit1');
  });

  it('a slide made before the block does not shape it: the block starts plain, and slides from where the finger is', () => {
    let on: string | null | undefined = undefined;
    const { input, pad } = rig({ blockKey: () => on });
    const b = BUTTONS.block;
    const far = TOUCH.blockSlide[0] + 4;
    const frame = () => {
      pad.frame();
      const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].filter((k) => input.consumePress(k));
      for (const k of keys) on = on === k ? null : k;
      return keys;
    };
    // the thumb drifts as it presses BLOCK for the jump (as a key pressed before the block is not a shape for it)
    pad.begin(1, b.x, b.y, 0);
    pad.move(1, b.x - far, b.y - 3);
    frame();
    on = null;
    for (let i = 0; i < 5; i++) expect(frame()).toEqual([]);
    expect(on).toBe(null);
    // from where it is, a slide shapes the block
    pad.move(1, b.x - 2 * far, b.y - 3);
    frame();
    expect(on).toBe('Digit1');
    // a block that ends and starts again under the same finger starts plain too
    on = undefined;
    frame();
    on = null;
    expect(frame()).toEqual([]);
    expect(on).toBe(null);
  });

  it('a thumb resting on the diagonal keeps the shape it has: it changes only once the slide is clearly the other way', () => {
    let on: string | null | undefined = null;
    const { input, pad } = rig({ blockKey: () => on });
    const b = BUTTONS.block;
    const frame = () => {
      pad.frame();
      const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].filter((k) => input.consumePress(k));
      for (const k of keys) on = on === k ? null : k;
      return keys;
    };
    pad.begin(1, b.x, b.y, 0);
    frame();
    // up and to the left, wobbling a pixel either side of the diagonal each frame
    const d = TOUCH.blockSlide[0];
    const keys: string[] = [];
    for (let i = 0; i < 20; i++) {
      pad.move(1, b.x - d - (i % 2), b.y - d - ((i + 1) % 2));
      keys.push(...frame());
    }
    expect(keys).toHaveLength(1);
    const first = on;
    // clearly the other way: it changes
    if (first === 'Digit3') pad.move(1, b.x - 2 * d, b.y - d / 2);
    else pad.move(1, b.x - d / 2, b.y - 2 * d);
    frame();
    expect(on).toBe(first === 'Digit3' ? 'Digit1' : 'Digit3');
  });

  it('SET still aims with the drag, and never shapes a block', () => {
    const { input, pad } = rig({ wantsSet: () => true, blockKey: () => null });
    const b = BUTTONS.block;
    pad.begin(1, b.x, b.y, 0);
    pad.move(1, b.x - 60, b.y);
    pad.frame();
    expect(input.mouseDX).not.toBe(0);
    expect(input.pressed.has('Digit1')).toBe(false);
  });

  it('PASS is E, held; releaseAll lets go of everything', () => {
    const { input, pad } = rig();
    const b = BUTTONS.pass;
    pad.begin(1, b.x, b.y, 0);
    pad.begin(2, 150, 300, 0);
    pad.move(2, 150, 200);
    expect(input.isDown('KeyE')).toBe(true);
    expect(input.stick.active).toBe(true);
    pad.releaseAll();
    expect(input.held.size).toBe(0);
    expect(input.stick.active).toBe(false);
    expect(pad.pointers.size).toBe(0);
  });
});

describe('touch: a drill says buttons, not keys', () => {
  it("a hitter's intro names the route chips and ROUTES, not the keys 1-5 and C", () => {
    const spike = 'Approach: Shift + W · plant: Space · hold LMB, release to hit · 1-5 call your route · C see them';
    expect(Hud.translateText(spike)).toBe(
      'Approach: the stick out · plant: JUMP · hold HIT, release to hit · the chips call your route · ROUTES see them',
    );
    expect(Hud.translateText('Play your position · win the point · 1-4 call your route · C see them')).toBe(
      'Play your position · win the point · the chips call your route · ROUTES see them',
    );
  });
});

/** a wheel 200 px across around (400, 200), slices by direction like the real one (0 up, 1 right, 2 down, 3 left) */
function wheelHost(): WheelHost & { sel: number; wheelOpen: boolean } {
  const h = {
    sel: -1,
    wheelOpen: true,
    get wheelPicked() {
      return h.sel >= 0;
    },
    wheelAt: (x: number, y: number) => Math.hypot(x - 400, y - 200) <= 100,
    pointWheel(x: number, y: number) {
      const dx = x - 400;
      const dy = y - 200;
      if (Math.hypot(dx, dy) < 30) return (h.sel = -1);
      const turn = Math.atan2(dx, -dy) / (2 * Math.PI);
      return (h.sel = ((Math.round(turn * 4) % 4) + 4) % 4);
    },
    unpointWheel() {
      h.sel = -1;
    },
  };
  return h;
}

describe('touch: pointing at a play on the wheel', () => {
  it('a PLAY tap that wobbles a pixel or two points at nothing (the wheel stays open for the second touch)', () => {
    const h = wheelHost();
    const f = new WheelFingers(h);
    // the PLAY chip is in the top bar, up and left of the wheel
    f.holdPlay(1, 250, 14);
    f.move(1, 252, 15);
    f.move(1, 251, 13);
    expect(f.up(1, 251, 13, false)).toBe(-1);
    expect(h.sel).toBe(-1);
  });

  it('a PLAY finger that slides onto the wheel points at the play under it, and keeps pointing past the edge', () => {
    const h = wheelHost();
    const f = new WheelFingers(h);
    f.holdPlay(1, 250, 14);
    f.move(1, 300, 120); // still off the wheel
    expect(h.sel).toBe(-1);
    f.move(1, 470, 200); // on the right slice
    expect(h.sel).toBe(1);
    f.move(1, 400, 330); // slid off the bottom edge: still pointing, down
    expect(h.sel).toBe(2);
  });

  it('a finger that comes down on the open wheel points, and lifting it calls the play under it', () => {
    const h = wheelHost();
    const f = new WheelFingers(h);
    expect(f.down(2, 400, 120)).toBe(true);
    expect(f.move(2, 330, 200)).toBe(true);
    expect(f.up(2, 330, 200, false)).toBe(3);
    // off the wheel: not the wheel's
    expect(f.down(3, 40, 300)).toBe(false);
  });

  it('a touch the phone cancels calls nothing and leaves nothing pointed at', () => {
    const h = wheelHost();
    const f = new WheelFingers(h);
    f.down(2, 400, 120);
    expect(f.up(2, 400, 120, true)).toBe(-1);
    expect(h.sel).toBe(-1);
    f.holdPlay(1, 250, 14);
    f.move(1, 470, 200);
    expect(h.sel).toBe(1);
    f.up(1, 470, 200, true);
    expect(h.sel).toBe(-1);
  });
});

/** a route panel from (100, 60) to (400, 300): five routes 40 px tall from y 100, scrolled by `top` */
function sheet() {
  const s = {
    top: 0,
    open: true,
    at: (x: number, y: number) => s.open && x >= 100 && x <= 400 && y >= 60 && y <= 300,
    scrollBy(dy: number) {
      s.top = Math.max(0, s.top + dy);
    },
    itemAt(x: number, y: number) {
      const i = Math.floor((y + s.top - 100) / 40);
      return s.at(x, y) && i >= 0 && i < 5 ? i : -1;
    },
  };
  return s;
}

describe('touch: the route panel under the touch layer', () => {
  it('a drag on the open panel scrolls its list the way the finger goes (finger up: further down the list)', () => {
    const s = sheet();
    const f = new SheetFingers(() => s);
    expect(f.down(1, 250, 280)).toBe(true);
    expect(f.move(1, 250, 220)).toBe(true);
    expect(s.top).toBe(60);
    f.move(1, 250, 240);
    expect(s.top).toBe(40);
    // a drag calls no route
    expect(f.up(1, 250, 240, false)).toBe(-1);
  });

  it('a tap on a route calls it, where the list is scrolled to', () => {
    const s = sheet();
    const f = new SheetFingers(() => s);
    f.down(1, 250, 150);
    f.move(1, 251, 151); // a real tap wobbles: still a tap
    expect(f.up(1, 251, 151, false)).toBe(1);
    s.top = 80;
    f.down(2, 250, 150);
    expect(f.up(2, 250, 150, false)).toBe(3);
  });

  it('a finger off the panel, on a closed panel, or cancelled by the phone is not a tap on a route', () => {
    const s = sheet();
    const f = new SheetFingers(() => s);
    expect(f.down(1, 40, 300)).toBe(false);
    expect(f.move(1, 60, 300)).toBe(false);
    f.down(2, 250, 150);
    expect(f.up(2, 250, 150, true)).toBe(-1);
    expect(new SheetFingers(() => null).down(3, 250, 150)).toBe(false);
  });
});

/** what the touch controls use of a page's element: a box on the screen, its classes and its children */
class FakeElement {
  className = '';
  innerHTML = '';
  textContent = '';
  offsetParent = {};
  clientWidth = W;
  readonly dataset: Record<string, string> = {};
  readonly style = { display: '', setProperty: () => {}, getPropertyValue: () => '' };
  readonly classList = { toggle: () => {}, remove: () => {}, contains: (c: string) => this.className.split(' ').includes(c) };
  private readonly children: FakeElement[] = [];
  private readonly listeners = new Map<string, (e: unknown) => void>();
  appendChild(e: FakeElement): void {
    this.children.push(e);
  }
  querySelector(sel: string): FakeElement | null {
    return this.children.find((c) => c.classList.contains(sel.slice(1))) ?? null;
  }
  addEventListener(type: string, f: (e: unknown) => void): void {
    this.listeners.set(type, f);
  }
  fire(type: string, pointerId: number, x: number, y: number): void {
    this.listeners.get(type)!({ type, pointerId, clientX: x, clientY: y, preventDefault: () => {} });
  }
  setPointerCapture(): void {}
  getBoundingClientRect() {
    const b = SCREEN[this.dataset.btn] ?? { x: 0, y: 0, r: 0 };
    return { left: b.x - b.r, right: b.x + b.r, top: b.y - b.r, bottom: b.y + b.r, width: 2 * b.r, height: 2 * b.r };
  }
}

/** the buttons where they are on the phone above, and three chips of the top bar */
const SCREEN: Record<string, { x: number; y: number; r: number }> = {
  ...BUTTONS,
  d2: { x: 80, y: 18, r: 14 },
  play: { x: 220, y: 18, r: 14 },
  replay: { x: 600, y: 18, r: 14 },
};

/** the real controls on a stand-in page, with `part` of the game its own; `step` is what the game does with the input each frame */
function controlsRig(input: FakeInput, part: object, step: () => void, panel: TouchSheet | null = null) {
  vi.stubGlobal('document', { createElement: () => new FakeElement(), body: new FakeElement() });
  vi.stubGlobal('window', { addEventListener: () => {}, innerWidth: W });
  const fx = { replaying: false, audio: { unlock: () => {} }, endReplay: () => {}, pointAvailable: () => false };
  const rest = {
    input,
    fx,
    events: { on: () => {} },
    hud: { scoreShort: '', callView: null },
    tutorial: { active: false, teaching: false, serving: false, quiet: () => false, asksJump: () => false, stuck: () => false },
    settings: { sensitivity: 1, touchSensitivity: 1 },
    me: { state: 'ground', action: null, blockShape: null },
    contact: { wantsSet: () => false, wantsHands: () => false },
    mode: null,
    modeId: 'spike',
    position: 'OH',
    replayAvailable: () => true,
    rewinding: false,
    routeView: () => null,
    wheelOpen: false,
    wheelAt: () => false,
  };
  // (not a copy: what `part` answers changes as the game goes on)
  const host = Object.setPrototypeOf(part, rest) as TouchHost;
  const controls = new TouchControls(new FakeElement() as unknown as HTMLElement, host, { pause: () => {} });
  controls.sheet = panel;
  controls.setEnabled(true);
  const frame = () => {
    step();
    controls.update();
  };
  frame();
  const root = controls.root as unknown as FakeElement;
  const down = (id: number, x: number, y: number) => {
    root.fire('pointerdown', id, x, y);
    frame();
  };
  const up = (id: number, x: number, y: number) => {
    root.fire('pointerup', id, x, y);
    frame();
  };
  const move = (id: number, x: number, y: number) => root.fire('pointermove', id, x, y);
  return { fx, root, frame, down, move, up };
}

describe('touch: a tap off the open route panel closes it', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** the Spike Drill: C opens and closes the panel (`playWheelFrame`) */
  function panelRig() {
    const input = new FakeInput();
    const panel = sheet();
    const step = () => {
      if (input.consumePress('KeyC')) panel.open = !panel.open;
    };
    // (a hitter in the drill always has routes: the chips are made from them)
    const routes = { position: 'OH', plays: SET_PLAYS.OH, on: 0, play: null, high: false };
    return { input, panel, ...controlsRig(input, { routeView: () => routes }, step, panel) };
  }

  it('a finger on the stick closes it and starts the run', () => {
    const r = panelRig();
    r.down(1, 60, 330);
    expect(r.panel.open).toBe(false);
    r.move(1, 60, 330 - TOUCH.stickRadius * 2);
    expect(r.input.stick.sprint).toBe(true);
    r.up(1, 60, 200);
    expect(r.panel.open).toBe(false);
  });

  it('JUMP, HIT and another chip close it and do their own job', () => {
    for (const [button, key] of [
      ['jump', 'Space'],
      ['hit', 'Mouse0'],
      ['d2', 'Digit2'],
    ]) {
      const r = panelRig();
      const { x, y } = SCREEN[button];
      r.down(1, x, y);
      expect(r.panel.open, button).toBe(false);
      expect(r.input.isDown(key), button).toBe(true);
      r.up(1, x, y);
      expect(r.input.isDown(key), button).toBe(false);
      expect(r.panel.open, button).toBe(false);
    }
  });

  it('a drag on the empty court closes it and aims', () => {
    const r = panelRig();
    r.down(1, 560, 140);
    expect(r.panel.open).toBe(false);
    r.move(1, 600, 140);
    expect(r.input.mouseDX).toBeGreaterThan(0);
  });

  it('ROUTES closes it in one tap and opens it in the next, and a tap off a closed panel opens nothing', () => {
    const r = panelRig();
    const { x, y } = SCREEN.play;
    r.down(1, x, y);
    r.up(1, x, y);
    expect(r.panel.open).toBe(false);
    // its own press of C and no second one (two in different frames would open it again)
    expect(r.input.log).toEqual(['+KeyC', '-KeyC']);
    r.down(2, 560, 140);
    r.up(2, 560, 140);
    expect(r.panel.open).toBe(false);
    r.down(3, x, y);
    r.up(3, x, y);
    expect(r.panel.open).toBe(true);
  });

  it('a second thumb closes it while the first is still on ROUTES', () => {
    const r = panelRig();
    r.panel.open = false;
    r.down(1, SCREEN.play.x, SCREEN.play.y);
    expect(r.panel.open).toBe(true);
    r.down(2, SCREEN.jump.x, SCREEN.jump.y);
    expect(r.panel.open).toBe(false);
    r.up(1, SCREEN.play.x, SCREEN.play.y);
    expect(r.panel.open).toBe(false);
  });

  it('a tap or a scroll on the panel leaves it open', () => {
    const r = panelRig();
    r.down(1, 250, 150);
    r.up(1, 250, 150);
    expect(r.input.log).toEqual(['+Digit2', '-Digit2']);
    r.down(2, 250, 280);
    r.move(2, 250, 220);
    r.up(2, 250, 220);
    expect(r.panel.top).toBe(60);
    expect(r.panel.open).toBe(true);
  });

  it('CAM in a replay changes the view and no more: any other key would end the replay', () => {
    const r = panelRig();
    r.fx.replaying = true;
    r.down(1, SCREEN.replay.x, SCREEN.replay.y);
    expect(r.input.log).toEqual(['+KeyR']);
  });
});

describe('touch: a tap off the open play wheel closes it', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** the Setter Drill with the wheel open, and what the game does with it each frame (`playWheelFrame`) */
  function wheelRig() {
    const input = new FakeInput();
    const wheel = wheelHost();
    const g = Object.assign(wheel, { called: [] as number[], modeId: 'setter', position: 'S' });
    const at = wheel.wheelAt;
    wheel.wheelAt = (x, y) => g.wheelOpen && at(x, y);
    const step = () => {
      const pressed = input.consumePress('KeyC');
      const released = input.consumeRelease('KeyC');
      if (!g.wheelOpen || pressed) {
        if (pressed) g.wheelOpen = !g.wheelOpen;
        g.sel = -1;
        return;
      }
      let pick = [0, 1, 2, 3].find((i) => input.consumePress(`Digit${i + 1}`)) ?? -1;
      if (pick < 0 && g.sel >= 0 && (released || input.consumePress('Mouse0'))) pick = g.sel;
      if (pick < 0) return;
      g.called.push(pick);
      g.wheelOpen = false;
    };
    // (the Setter Drill's chips: the hitters, and PLAY)
    const mode = { setterPicks: () => ['OH', 'MB', 'OPP', 'PIPE'] };
    return { input, g, ...controlsRig(input, Object.assign(g, { mode }), step) };
  }

  it('the stick, JUMP, HIT and a hitter chip close it, call no play and do their own job', () => {
    for (const [button, key] of [
      ['jump', 'Space'],
      ['hit', 'Mouse0'],
      ['d2', 'Digit2'],
    ]) {
      const r = wheelRig();
      const { x, y } = SCREEN[button];
      r.down(1, x, y);
      expect(r.g.wheelOpen, button).toBe(false);
      // (the press is still there for the drill: the wheel did not take the chip's number as a play)
      expect(r.input.peekPress(key), button).toBe(true);
      r.up(1, x, y);
      expect(r.g.wheelOpen, button).toBe(false);
      expect(r.g.called, button).toEqual([]);
    }
    const r = wheelRig();
    r.down(1, 60, 330);
    r.move(1, 60, 330 - TOUCH.stickRadius * 2);
    expect(r.g.wheelOpen).toBe(false);
    expect(r.input.stick.sprint).toBe(true);
    expect(r.g.called).toEqual([]);
  });

  it('a second thumb closes it while the first is still on PLAY, and letting go of PLAY calls nothing', () => {
    const r = wheelRig();
    r.g.wheelOpen = false;
    r.down(1, SCREEN.play.x, SCREEN.play.y);
    expect(r.g.wheelOpen).toBe(true);
    r.down(2, SCREEN.jump.x, SCREEN.jump.y);
    expect(r.g.wheelOpen).toBe(false);
    r.up(1, SCREEN.play.x, SCREEN.play.y);
    expect(r.g.wheelOpen).toBe(false);
    expect(r.g.called).toEqual([]);
  });

  it('PLAY closes it with its own press of C', () => {
    const r = wheelRig();
    r.down(1, SCREEN.play.x, SCREEN.play.y);
    r.up(1, SCREEN.play.x, SCREEN.play.y);
    expect(r.g.wheelOpen).toBe(false);
    expect(r.input.log).toEqual(['+KeyC', '-KeyC']);
  });

  it('a finger that points at a play still calls it, whatever the other thumb touches', () => {
    // on the wheel
    const r = wheelRig();
    r.down(1, 470, 200);
    r.down(2, 60, 330);
    expect(r.g.wheelOpen).toBe(true);
    expect(r.input.stick.active).toBe(true);
    r.up(1, 470, 200);
    expect(r.g.called).toEqual([1]);
    // holding PLAY, slid onto a play
    const h = wheelRig();
    h.g.wheelOpen = false;
    h.down(1, SCREEN.play.x, SCREEN.play.y);
    h.move(1, 470, 200);
    h.down(2, SCREEN.jump.x, SCREEN.jump.y);
    expect(h.g.wheelOpen).toBe(true);
    h.up(1, 470, 200);
    expect(h.g.called).toEqual([1]);
  });

  it('a play let go of in the same frame as the next touch is still called', () => {
    const r = wheelRig();
    r.down(1, 470, 200);
    r.root.fire('pointerup', 1, 470, 200);
    r.root.fire('pointerdown', 2, SCREEN.jump.x, SCREEN.jump.y);
    r.frame();
    expect(r.g.called).toEqual([1]);
    // holding PLAY: letting go is the release of C
    const h = wheelRig();
    h.g.wheelOpen = false;
    h.down(1, SCREEN.play.x, SCREEN.play.y);
    h.move(1, 470, 200);
    h.root.fire('pointerup', 1, 470, 200);
    h.root.fire('pointerdown', 2, SCREEN.jump.x, SCREEN.jump.y);
    h.frame();
    expect(h.g.called).toEqual([1]);
  });

  it('HIT calls the play that is lit, as the mouse button does', () => {
    const r = wheelRig();
    // (a thumb that was already aiming as the wheel opened has pulled it to a play)
    r.g.sel = 2;
    r.down(1, SCREEN.hit.x, SCREEN.hit.y);
    expect(r.g.called).toEqual([2]);
    expect(r.g.wheelOpen).toBe(false);
  });
});

describe('touch: a tap that skips a replay', () => {
  /** a replay playing, and the controls' order for a finger: the skip first, then the pad */
  function replayRig() {
    const { input, pad } = rig();
    const fx = { replaying: true, ends: 0, endReplay: () => ((fx.replaying = false), fx.ends++) };
    const skip = new SkipFingers(fx);
    const down = (id: number, x: number, y: number) => {
      if (!skip.down(id)) pad.begin(id, x, y, 0);
    };
    const move = (id: number, x: number, y: number) => {
      if (!skip.has(id)) pad.move(id, x, y);
    };
    const up = (id: number) => {
      if (!skip.up(id)) pad.end(id);
    };
    return { input, pad, fx, down, move, up };
  }

  it('a touch that skips a replay presses nothing, as a key that skips one does nothing else', () => {
    const r = replayRig();
    // the thumb lands where JUMP is (hidden during the replay), holds a moment and lifts
    r.down(1, BUTTONS.jump.x, BUTTONS.jump.y);
    r.pad.frame();
    r.move(1, BUTTONS.jump.x + 20, BUTTONS.jump.y);
    r.pad.frame();
    r.up(1);
    r.pad.frame();
    expect(r.fx.ends).toBe(1);
    expect(r.input.log).toEqual([]);
    expect(r.input.stick.active).toBe(false);
  });

  it('once the replay is over the next touch is play again', () => {
    const r = replayRig();
    r.down(1, 100, 300);
    r.up(1);
    r.down(2, BUTTONS.jump.x, BUTTONS.jump.y);
    r.pad.frame();
    expect(r.fx.ends).toBe(1);
    expect(r.input.isDown('Space')).toBe(true);
  });
});
