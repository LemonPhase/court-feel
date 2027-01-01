import { PLAYER, TOUCH, type PositionId, type Settings } from '../config';
import type { Emitter } from '../core/events';
import type { Input } from '../core/input';
import { clamp01 } from '../core/mathx';
import { TouchPad, type PadButton, type SlideWay } from '../core/touchPad';
import { SHAPE_KEYS, type BlockShape } from '../game/blockShape';
import { ContactSystem } from '../game/contact';
import type { Athlete } from '../game/athlete';
import type { GameEvents } from '../game/gameEvents';
import type { Mode, ModeId } from '../game/modes/mode';
import type { Tutorial } from '../game/tutorial';
import type { Effects } from '../fx/effects';
import type { Hud } from './hud';
import { SET_PLAYS, type SetPlay } from '../game/plays';
import { SET_PICKS, type SetPick } from '../game/setterCalls';
import { callCss } from '../game/callRuns';
import { routeKey, type RouteView } from '../game/routes';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent.appendChild(e);
  return e;
}

/** names shown in the HUD hints instead of keys */
export const TOUCH_KEY_LABELS: Record<string, string> = {
  LMB: 'HIT',
  // the tutorial's swing hint says "Left mouse" (the mock). Same button as LMB.
  'Left mouse': 'HIT',
  RMB: 'BLOCK',
  Space: 'JUMP',
  E: 'PASS',
  Q: 'TOSS',
  // (no V: the camera is the pause menu's View on a phone, and a hint leaves "V camera" out)
  N: 'RESET',
  R: 'REPLAY',
  B: 'VS BLOCK',
  C: 'PLAY',
  G: 'ROW',
  H: 'HELP',
  F: 'FEED',
  T: 'AUTO',
  W: 'stick ↑',
  A: 'stick ←',
  D: 'stick →',
  WASD: 'stick',
  // (the shape of your block: the finger on BLOCK slides)
  '1 2 3 4': 'slide BLOCK ← → ↑ ↓',
  Shift: 'stick out',
  'Shift+W': 'stick out',
};

/** while you set, the number keys are the hitter chips (a hint's 1-4 is the chip row, OH to PIPE) */
export const SETTER_KEY_LABELS: Record<string, string> = {
  ...TOUCH_KEY_LABELS,
  '1-4': 'OH–PIPE',
  '1': 'OH',
  '2': 'MB',
  '3': 'OPP',
  '4': 'PIPE',
  '5': 'DUMP',
};

/** while you call your own route as a hitter, C is the ROUTES chip (the route panel) */
export const HITTER_KEY_LABELS: Record<string, string> = { ...TOUCH_KEY_LABELS, C: 'ROUTES' };

/** holding BLOCK, a slide that way is the key of that shape: left, right, up for the Y, down to hide */
export const BLOCK_SLIDE_KEYS: Readonly<Record<SlideWay, string>> = {
  left: SHAPE_KEYS.left,
  right: SHAPE_KEYS.right,
  up: SHAPE_KEYS.wide,
  down: SHAPE_KEYS.hide,
};

/** what BLOCK reads while your block has a shape */
const SHAPE_LABEL: Readonly<Record<BlockShape, string>> = { left: 'LEFT', right: 'RIGHT', wide: 'WIDE', hide: 'HIDE' };

const HOLD_BUTTONS: { id: PadButton; cls: string; label: string }[] = [
  { id: 'hit', cls: 't-hit', label: 'HIT' },
  { id: 'jump', cls: 't-jump', label: 'JUMP' },
  { id: 'block', cls: 't-block', label: 'BLOCK' },
  { id: 'pass', cls: 't-pass', label: 'PASS' },
  { id: 'toss', cls: 't-toss', label: 'TOSS' },
];

/** should the touch layer be on for this device / setting */
export function wantsTouch(setting: 'auto' | 'on' | 'off'): boolean {
  if (setting !== 'auto') return setting === 'on';
  try {
    const q = new URLSearchParams(location.search).get('touch');
    if (q === '1') return true;
    if (q === '0') return false;
    return window.matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
  } catch {
    return false;
  }
}

/**
 * What the touch controls read of the game to draw themselves, and the few things a thumb can do
 * that a key cannot (skip a lesson, end a replay, wake the sound). The app's `Game` is one; the
 * controls do not import it. Everything a button means still goes through `input`.
 */
export interface TouchHost {
  readonly input: Input;
  readonly events: Pick<Emitter<GameEvents>, 'on'>;
  readonly hud: Pick<Hud, 'keyLabels' | 'collarSweet' | 'touch' | 'scoreShort' | 'callView'>;
  readonly fx: Pick<Effects, 'audio' | 'replaying' | 'endReplay' | 'pointAvailable'>;
  readonly tutorial: Pick<Tutorial, 'active' | 'teaching' | 'serving' | 'quiet' | 'asksJump' | 'stuck' | 'requestSkip'>;
  readonly settings: Settings;
  readonly simTime: number;
  readonly me: Athlete;
  readonly contact: Pick<ContactSystem, 'wantsSet' | 'wantsHands'>;
  readonly mode: Pick<Mode, 'setterPicks' | 'userServing' | 'finished' | 'rewinds'> | null;
  readonly modeId: ModeId;
  readonly position: PositionId;
  readonly inMenu: boolean;
  readonly paused: boolean;
  replayAvailable(): boolean;
  /** the rewind slider (#62) is open; and it waits for your hands, on the game's own buttons */
  readonly rewinding: boolean;
  readonly rewindReady: boolean;
  /** a finger came down on the open slider: true when it was on one of its buttons (it pressed it) */
  touchRewind(x: number, y: number): boolean;
  /** your routes as a hitter (null: you are not calling your own route) */
  routeView(): RouteView | null;
  /** a finger holding PLAY, or on the open play wheel, is at (x, y): the wheel points at the play under it (-1: none) */
  pointWheel(x: number, y: number): number;
  /** the play wheel is open; and a play is lit on it, which a HIT press calls */
  readonly wheelOpen: boolean;
  readonly wheelPicked: boolean;
  /** is (x, y) on the open play wheel? */
  wheelAt(x: number, y: number): boolean;
  /** the finger pointing at the wheel is gone without a call (cancelled): point at nothing */
  unpointWheel(): void;
  /** the touch controls are on: the play wheel's centre says how a finger calls a play (set by `setEnabled`) */
  wheelTouch: boolean;
}

/** what `WheelFingers` needs of the game: the open play wheel */
export type WheelHost = Pick<TouchHost, 'pointWheel' | 'wheelAt' | 'unpointWheel' | 'wheelOpen' | 'wheelPicked'>;

/**
 * The fingers that point at a play on the open wheel (the wheel sits under the touch layer, so its
 * own taps never fire). A finger that comes down on the wheel points at the play under it, and
 * letting go calls it. A finger holding PLAY points only once it has slid onto the wheel, past
 * `TOUCH.lookDeadZone` from where it came down: a real tap wobbles a pixel or two, and the PLAY
 * chip is outside the wheel, so pointing from its first move would pick the slice towards the chip,
 * and letting go of PLAY would call it before the second touch. A cancelled touch calls nothing and
 * leaves nothing pointed at (the wheel also calls the pointed play on a HIT press).
 */
export class WheelFingers {
  /** fingers that came down on the open wheel */
  private onWheel = new Set<number>();
  /** fingers holding PLAY: where they came down, and whether they point at the wheel yet */
  private play = new Map<number, { x0: number; y0: number; pointing: boolean }>();
  /** a finger has let go of a play and the game has not read it yet */
  private calling = false;

  constructor(private host: WheelHost) {}

  /** a finger came down at (x, y): true when it is on the open wheel (then it is the wheel's, not the pad's) */
  down(id: number, x: number, y: number): boolean {
    if (!this.host.wheelAt(x, y)) return false;
    this.onWheel.add(id);
    this.host.pointWheel(x, y);
    return true;
  }

  /**
   * Does a finger that came down off the wheel, on `button` if any, close it? As the route panel's does
   * (`SheetFingers.closes`), but not while a play is on its way: another finger points at one (letting go
   * calls it) or has just let go of one, or HIT would call the one that is lit.
   */
  closes(button: PadButton | null): boolean {
    if (!this.host.wheelOpen || button === 'play' || this.calling || this.onWheel.size) return false;
    if (button === 'hit' && this.host.wheelPicked) return false;
    return ![...this.play.values()].some((p) => p.pointing);
  }

  /** once per frame, after the game has read the input */
  frame(): void {
    this.calling = false;
  }

  /** the pad took the finger that came down at (x, y) as PLAY (letting go is C's release: the game calls what it points at) */
  holdPlay(id: number, x: number, y: number): void {
    this.play.set(id, { x0: x, y0: y, pointing: false });
  }

  /** a finger moved: true when it is the wheel's (the pad does not see it) */
  move(id: number, x: number, y: number): boolean {
    if (this.onWheel.has(id)) {
      this.host.pointWheel(x, y);
      return true;
    }
    const p = this.play.get(id);
    if (p && !p.pointing) p.pointing = Math.hypot(x - p.x0, y - p.y0) > TOUCH.lookDeadZone && this.host.wheelAt(x, y);
    if (p?.pointing) this.host.pointWheel(x, y);
    return false;
  }

  /** a finger lifted (`cancelled`: the phone took it): the play a wheel finger calls, -1 for none */
  up(id: number, x: number, y: number, cancelled: boolean): number {
    const pointing = !!this.play.get(id)?.pointing;
    const held = this.play.delete(id);
    if (pointing && !cancelled) this.calling = true;
    if (this.onWheel.delete(id)) {
      if (!cancelled) {
        const i = this.host.pointWheel(x, y);
        if (i >= 0) this.calling = true;
        return i;
      }
      this.host.unpointWheel();
    } else if (held && cancelled) this.host.unpointWheel();
    return -1;
  }

  /** is this finger the wheel's (it came down on it)? */
  has(id: number): boolean {
    return this.onWheel.has(id);
  }

  clear(): void {
    this.onWheel.clear();
    this.play.clear();
    this.calling = false;
  }
}

/**
 * A panel over the court that a finger reads (the route panel). It sits under the touch layer, which
 * takes every touch, so its own scrolling never sees a finger: the controls scroll it and tap it.
 */
export interface TouchSheet {
  /** is the panel open? */
  readonly open: boolean;
  /** is (x, y) on the open panel? */
  at(x: number, y: number): boolean;
  /** scroll the panel by `dy` px (positive: further down the list) */
  scrollBy(dy: number): void;
  /** the item under (x, y) that a tap calls (its number key less one), -1 for none */
  itemAt(x: number, y: number): number;
}

/**
 * The fingers on an open panel (`TouchSheet`). A drag past `TOUCH.lookDeadZone` scrolls it, the list
 * following the finger as a phone's lists do; a tap that does not move calls the item under it. A
 * finger on the panel is the panel's: it neither turns the camera nor moves the stick.
 */
export class SheetFingers {
  private fingers = new Map<number, { y: number; x0: number; y0: number; dragging: boolean }>();

  constructor(private sheet: () => TouchSheet | null) {}

  /** a finger came down at (x, y): true when it is on the open panel (then it is the panel's) */
  down(id: number, x: number, y: number): boolean {
    if (!this.sheet()?.at(x, y)) return false;
    this.fingers.set(id, { y, x0: x, y0: y, dragging: false });
    return true;
  }

  /**
   * Does a finger that came down at (x, y), on `button` if any, close the open panel? Anywhere off it
   * does, as with any pop-up, and so does a button at its edge. ROUTES does not: its own press is
   * the C that closes it.
   */
  closes(x: number, y: number, button: PadButton | null): boolean {
    const s = this.sheet();
    return !!s?.open && button !== 'play' && (button !== null || !s.at(x, y));
  }

  /** a finger moved: true when it is the panel's */
  move(id: number, x: number, y: number): boolean {
    const f = this.fingers.get(id);
    if (!f) return false;
    if (!f.dragging) f.dragging = Math.hypot(x - f.x0, y - f.y0) > TOUCH.lookDeadZone;
    if (f.dragging) {
      this.sheet()?.scrollBy(f.y - y);
      f.y = y;
    }
    return true;
  }

  /** a finger lifted: the item a tap calls, -1 for none (a drag or a cancelled touch calls nothing) */
  up(id: number, x: number, y: number, cancelled: boolean): number {
    const f = this.fingers.get(id);
    if (!f) return -1;
    this.fingers.delete(id);
    if (cancelled || f.dragging) return -1;
    return this.sheet()?.itemAt(x, y) ?? -1;
  }

  /** is this finger the panel's? */
  has(id: number): boolean {
    return this.fingers.has(id);
  }

  clear(): void {
    this.fingers.clear();
  }
}

/**
 * The fingers that skipped a replay. A tap anywhere ends a replay, as any key does, and like the key
 * it does nothing else: the finger is the skip's until it lifts, so landing where TOSS or JUMP sits
 * (they fade out during a replay) neither presses them nor moves the stick. Turned down: letting the
 * tap fall through to the pad, as it did, so one tap both skipped and tossed with no button to see.
 */
export class SkipFingers {
  private fingers = new Set<number>();

  constructor(private fx: Pick<Effects, 'replaying' | 'endReplay'>) {}

  /** a finger came down: true when it ended a replay (then it is the skip's until it lifts) */
  down(id: number): boolean {
    if (!this.fx.replaying) return false;
    this.fx.endReplay();
    this.fingers.add(id);
    return true;
  }

  /** is this finger the skip's? */
  has(id: number): boolean {
    return this.fingers.has(id);
  }

  /** a finger lifted: true when it was the skip's */
  up(id: number): boolean {
    return this.fingers.delete(id);
  }

  clear(): void {
    this.fingers.clear();
  }
}

/**
 * The fingers on the rewind slider (#62). While it is open the whole screen is the slider's: a finger
 * on one of its buttons presses it and nothing else, on the track it goes there, and anywhere off the
 * buttons it drags the tape (it holds the tape as the mouse's button does). A thumb on a button holds
 * nothing: left on PLAY through the wait for your hands, it would have come back as a held HIT. Once
 * the moment is picked the buttons are the game's again, so your thumbs can be where they were.
 */
export class RewindFingers {
  /** where each finger is, and whether it holds the tape (off the buttons) */
  private fingers = new Map<number, { x: number; tape: boolean }>();

  constructor(
    private g: Pick<TouchHost, 'rewinding' | 'rewindReady' | 'touchRewind'>,
    private input: Pick<Input, 'down' | 'up' | 'mouseDX'>,
  ) {}

  /** a finger came down: true when it is the slider's */
  down(id: number, x: number, y: number): boolean {
    if (!this.g.rewinding || this.g.rewindReady) return false;
    const tape = !this.g.touchRewind(x, y);
    this.fingers.set(id, { x, tape });
    if (tape) this.input.down('Mouse0');
    return true;
  }

  move(id: number, x: number): boolean {
    const f = this.fingers.get(id);
    if (!f) return false;
    if (f.tape) this.input.mouseDX += x - f.x;
    f.x = x;
    return true;
  }

  up(id: number): boolean {
    const f = this.fingers.get(id);
    if (!f) return false;
    this.fingers.delete(id);
    if (f.tape && ![...this.fingers.values()].some((o) => o.tape)) this.input.up('Mouse0');
    return true;
  }

  clear(): void {
    for (const id of [...this.fingers.keys()]) this.up(id);
  }
}

/** a chip in the top bar that is a call: a hitter you can set (with their call), or one of your routes */
interface CallChip {
  e: HTMLElement;
  pick?: SetPick;
  route?: number;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * On-screen touch controls: a floating joystick on the left, aim by dragging
 * on the right, hold buttons (JUMP / HIT / BLOCK / PASS) with the same
 * press-hold-release feel as the keys, plus pause / camera / reset and the
 * drill's set calls or feed types. All input goes through TouchPad into the
 * normal Input codes.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  readonly pad: TouchPad;
  enabled = false;
  private buttons = new Map<PadButton, HTMLElement>();
  private stickBase: HTMLDivElement;
  private stickKnob: HTMLDivElement;
  private hitRing: HTMLDivElement;
  private jumpRing: HTMLDivElement;
  private chips: HTMLDivElement;
  private chipsFor = '';
  /** the chips that are calls: each says what it runs, the one running is underlined */
  private callChips: CallChip[] = [];
  private scoreEl: HTMLDivElement;
  private resetBtn: HTMLElement;
  /** the setter's chips are up: hints name them for the number keys */
  private labels = TOUCH_KEY_LABELS;
  private pauseBtn: HTMLDivElement;
  private skipBtn: HTMLDivElement;
  private replayBtn: HTMLElement;
  /** the rewind slider (#62) */
  private rewindBtn: HTMLElement;
  private lastCharge = -1;
  private visible = false;
  /** fingers that point at a play on the open wheel: on it, or holding PLAY */
  private wheel: WheelFingers;
  /** the panel a finger scrolls and taps (the route panel; the app hands it over) */
  sheet: TouchSheet | null = null;
  /** the rotation map (the app hands it over): a tap on it is M. A finger that moves off it is the stick's as ever */
  map: { at(x: number, y: number): boolean } | null = null;
  private mapTap: { id: number; x: number; y: number } | null = null;
  /** fingers on that panel */
  private sheetFingers = new SheetFingers(() => this.sheet);
  /** fingers that skipped a replay */
  private skipFingers: SkipFingers;
  private rewindFingers: RewindFingers;

  constructor(
    parent: HTMLElement,
    private g: TouchHost,
    private cb: { pause(): void },
  ) {
    this.root = el('div', 'touch', parent);
    this.wheel = new WheelFingers(g);
    this.skipFingers = new SkipFingers(g.fx);
    this.rewindFingers = new RewindFingers(g, g.input);
    this.root.style.display = 'none';
    // resting stick hint (the live stick floats under the thumb)
    this.stickBase = el('div', 't-stick', this.root);
    el('div', 't-stick-ring', this.stickBase);
    this.stickKnob = el('div', 't-knob', this.stickBase);
    const cluster = el('div', 't-cluster', this.root);
    for (const b of HOLD_BUTTONS) {
      const e = el('div', `t-btn ${b.cls}`, cluster);
      e.dataset.btn = b.id;
      el('div', 't-ring', e);
      el('span', 't-label', e, b.label);
      this.buttons.set(b.id, e);
    }
    this.hitRing = this.buttons.get('hit')!.querySelector('.t-ring') as HTMLDivElement;
    this.jumpRing = this.buttons.get('jump')!.querySelector('.t-ring') as HTMLDivElement;
    // the top bar: a soft shade along the edge, the drill's chips on the left, the score and pause on the right
    el('div', 't-band', this.root);
    const top = el('div', 't-top', this.root);
    // first chip (the keyboard skip lives on the HUD instead)
    this.skipBtn = el('div', 't-tap t-skip', top, 'SKIP TUTORIAL');
    this.skipBtn.style.display = 'none';
    // (the camera is the pause menu's View: one less button over the court)
    for (const [id, label] of [
      ['rewind', 'REWIND'],
      ['replay', 'REPLAY'],
      ['reset', 'RESET'],
    ] as [PadButton, string][]) {
      const e = el('div', 't-tap', top, label);
      e.dataset.btn = id;
      this.buttons.set(id, e);
    }
    this.replayBtn = this.buttons.get('replay')!;
    this.rewindBtn = this.buttons.get('rewind')!;
    this.resetBtn = this.buttons.get('reset')!;
    this.scoreEl = el('div', 't-score', top);
    this.pauseBtn = el('div', 't-tap t-pause', top, '<span>❚❚</span>');
    this.pauseBtn.dataset.tap = 'pause';
    this.chips = el('div', 't-chips', this.root);
    el('div', 't-rotate', this.root, 'Turn your phone sideways');

    const input = this.g.input;
    this.pad = new TouchPad(input, {
      airborne: () => this.g.me.state === 'air' || this.g.me.state === 'load',
      asksJump: () => this.g.tutorial.asksJump(),
      wantsSet: () => this.g.contact.wantsSet(this.g.me) || this.g.contact.wantsHands(this.g.me),
      blockKey: () => {
        const me = this.g.me;
        if (me.action?.kind !== 'block') return undefined;
        return me.blockShape && SHAPE_KEYS[me.blockShape];
      },
      slideKeys: BLOCK_SLIDE_KEYS,
      // independent of the mouse sensitivity setting (the rig multiplies by it)
      lookSens: () => this.g.settings.touchSensitivity / Math.max(0.2, this.g.settings.sensitivity),
      buttonAt: (x, y) => this.buttonAt(x, y),
      width: () => this.root.clientWidth || window.innerWidth,
    });

    const r = this.root;
    r.addEventListener('pointerdown', (e) => this.onDown(e));
    r.addEventListener('pointermove', (e) => this.onMove(e));
    r.addEventListener('pointerup', (e) => this.onUp(e));
    r.addEventListener('pointercancel', (e) => this.onUp(e));
    // iOS: no double-tap zoom, no pinch, no emulated mouse events, no text selection callout
    const block = (e: Event) => e.preventDefault();
    r.addEventListener('touchstart', block, { passive: false });
    r.addEventListener('touchmove', block, { passive: false });
    r.addEventListener('touchend', block, { passive: false });
    r.addEventListener('contextmenu', block);
    window.addEventListener('blur', () => this.pad.releaseAll());
    this.g.events.on('contact', (ev) => {
      if (!this.enabled || !ev.athlete.isUser || !ev.grade) return;
      this.buzz(ev.grade === 'Perfect' ? [18, 40, 36] : ev.grade === 'Good' ? 18 : 8);
    });
  }

  /** turn the layer on or off (menus and pointer lock behave differently in touch mode) */
  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    this.g.input.touch = on;
    this.g.hud.touch = on;
    this.g.wheelTouch = on;
    document.body.classList.toggle('touchmode', on);
    this.g.hud.keyLabels = on ? this.labels : null;
    if (!on) {
      this.pad.releaseAll();
      this.show(false);
    }
  }

  private show(v: boolean): void {
    if (this.visible === v) return;
    this.visible = v;
    this.root.style.display = v ? 'block' : 'none';
    if (!v) {
      this.pad.releaseAll();
      this.wheel.clear();
      this.sheetFingers.clear();
      this.skipFingers.clear();
      this.rewindFingers.clear();
    }
  }

  private buzz(pattern: number | number[]): void {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* no haptics */
    }
  }

  private buttonAt(x: number, y: number): PadButton | null {
    let best: PadButton | null = null;
    let bestD = Infinity;
    for (const [id, e] of this.buttons) {
      if (e.style.display === 'none' || !e.offsetParent) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(x - cx, y - cy);
      // round buttons with a little slop; tap buttons are rectangles
      const inside = e.classList.contains('t-tap')
        ? x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4
        : d <= r.width / 2 + 8;
      if (inside && d < bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  }

  private onDown(e: PointerEvent): void {
    if (!this.enabled) return;
    e.preventDefault();
    // children have pointer-events off (the root sees every touch), so hit-test the pause button by geometry
    if (this.hitTap(this.skipBtn, e)) {
      this.pad.releaseAll();
      this.g.tutorial.requestSkip();
      return;
    }
    if (this.hitTap(this.pauseBtn, e)) {
      this.pad.releaseAll();
      this.cb.pause();
      return;
    }
    this.g.fx.audio.unlock();
    try {
      this.root.setPointerCapture(e.pointerId);
    } catch {
      /* already captured */
    }
    // a replay: REPLAY (now CAM) changes the view; any other touch ends it and is only the skip, as a key is
    // (`SkipFingers`); captured, so its lift comes back here
    const at = this.buttonAt(e.clientX, e.clientY);
    if (at !== 'replay' && this.skipFingers.down(e.pointerId)) return;
    if (this.rewindFingers.down(e.pointerId, e.clientX, e.clientY)) return;
    const onButton = !!at;
    // a touch off the open route panel closes it (C, as ROUTES does) and goes on to do its own job. Turned down:
    // spending the touch on the closing, as a pop-up in an app does. The rally does not stop for the panel, so a
    // JUMP that only closed it would be a missed ball. (In a replay C is a key like any other, and would end it.)
    if (!this.g.fx.replaying && this.sheetFingers.closes(e.clientX, e.clientY, at)) this.pressC();
    // the open route panel is under this layer too: a finger on it scrolls it or calls the route it taps. Not in the
    // air or loading a jump: then the whole right half is HIT, panel or not
    const air = this.g.me.state === 'air' || this.g.me.state === 'load';
    if (!onButton && !air && this.sheetFingers.down(e.pointerId, e.clientX, e.clientY)) return;
    // the open play wheel is under this layer: a finger on it points at a play, not the camera (a button over it stays a button)
    if (!onButton && this.wheel.down(e.pointerId, e.clientX, e.clientY)) return;
    // and a touch off it closes it the same way. C comes first in the game's frame, so a hitter chip picks its hitter:
    // with the wheel left open its number was taken for a play's
    if (!this.g.fx.replaying && this.wheel.closes(at)) this.pressC();
    this.mapTap = !onButton && this.map?.at(e.clientX, e.clientY) ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    this.pad.begin(e.pointerId, e.clientX, e.clientY, performance.now());
    if (this.pad.pointers.get(e.pointerId)?.button === 'play') this.wheel.holdPlay(e.pointerId, e.clientX, e.clientY);
  }

  /** one press of C, let go first: the other thumb may still be on ROUTES or PLAY */
  private pressC(): void {
    this.g.input.up('KeyC');
    this.g.input.down('KeyC');
    this.g.input.up('KeyC');
  }

  private onMove(e: PointerEvent): void {
    if (!this.enabled) return;
    if (this.skipFingers.has(e.pointerId)) return;
    if (this.rewindFingers.move(e.pointerId, e.clientX)) return;
    if (this.sheetFingers.move(e.pointerId, e.clientX, e.clientY)) return;
    if (this.wheel.move(e.pointerId, e.clientX, e.clientY)) return;
    // coalesced events keep a fast thumb drag smooth
    const evs: PointerEvent[] = e.getCoalescedEvents?.() ?? [];
    if (evs.length) for (const c of evs) this.pad.move(e.pointerId, c.clientX, c.clientY);
    else this.pad.move(e.pointerId, e.clientX, e.clientY);
  }

  private onUp(e: PointerEvent): void {
    if (!this.enabled) return;
    if (this.skipFingers.up(e.pointerId)) return;
    if (this.rewindFingers.up(e.pointerId)) return;
    if (this.sheetFingers.has(e.pointerId)) {
      // a tap on a route: its number, through Input like the route chips
      const r = this.sheetFingers.up(e.pointerId, e.clientX, e.clientY, e.type === 'pointercancel');
      if (r >= 0) {
        this.g.input.down(`Digit${r + 1}`);
        this.g.input.up(`Digit${r + 1}`);
      }
      return;
    }
    const tap = this.mapTap;
    if (tap?.id === e.pointerId) {
      this.mapTap = null;
      if (e.type !== 'pointercancel' && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TOUCH.lookDeadZone) {
        this.g.input.down('KeyM');
        this.g.input.up('KeyM');
      }
    }
    const onWheel = this.wheel.has(e.pointerId);
    // let go on a play: its number, through Input like every control (a cancelled touch calls nothing)
    const i = this.wheel.up(e.pointerId, e.clientX, e.clientY, e.type === 'pointercancel');
    if (i >= 0) {
      this.g.input.down(`Digit${i + 1}`);
      this.g.input.up(`Digit${i + 1}`);
    }
    if (!onWheel) this.pad.end(e.pointerId);
  }

  private hitTap(node: HTMLElement, e: PointerEvent): boolean {
    if (node.style.display === 'none') return false;
    const r = node.getBoundingClientRect();
    if (r.width === 0) return false;
    return e.clientX >= r.left - 6 && e.clientX <= r.right + 6 && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6;
  }

  /** per render frame: visibility, stick drawing, hold feedback (charge / load rings), context buttons */
  update(): void {
    if (!this.enabled) return;
    this.wheel.frame();
    const g = this.g;
    this.show(!g.inMenu && !g.paused);
    if (!this.visible) return;
    this.pad.frame();
    const me = g.me;
    // stick: floats to the thumb, rests at its home spot otherwise
    const sv = this.pad.stickView;
    const base = this.stickBase;
    base.classList.toggle('live', sv.active);
    base.classList.toggle('run', sv.active && g.input.stick.sprint);
    if (sv.active) {
      base.style.left = `${sv.ox}px`;
      base.style.top = `${sv.oy}px`;
      this.stickKnob.style.transform = `translate(${sv.kx - sv.ox}px, ${sv.ky - sv.oy}px)`;
    } else {
      base.style.left = '';
      base.style.top = '';
      this.stickKnob.style.transform = '';
    }
    // held buttons
    for (const [id, e] of this.buttons) e.classList.toggle('held', this.pad.isHeld(id));
    // JUMP: load ring (same read-out as the HUD ring)
    const load = me.state === 'load' ? clamp01((me.loadT - PLAYER.loadMin * 0.5) / (PLAYER.loadMax - PLAYER.loadMin * 0.5)) : -1;
    this.setRing(this.jumpRing, load);
    // HIT: wind-up charge, and a "ready" glow while airborne (the whole right half is HIT now), but not while a lesson
    // waits for JUMP: the glow would point at the wrong button
    const wind = me.action?.kind === 'windup' ? me.action : null;
    const charge = wind ? ContactSystem.chargeFor(g.simTime - wind.t0) : -1;
    this.setRing(this.hitRing, charge);
    if (charge >= 1 && this.lastCharge < 1) this.buzz(12);
    this.lastCharge = charge;
    const air = me.state === 'air' || me.state === 'load';
    this.buttons.get('hit')!.classList.toggle('ready', air && TOUCH.airHitAnywhere && !wind && !g.tutorial.asksJump());
    this.buttons.get('hit')!.classList.toggle('sweet', g.hud.collarSweet);
    this.skipBtn.classList.toggle('nudge', g.tutorial.stuck());
    // tutorial: the chip left of pause, and the buttons the current step is not teaching go quiet
    const skipDisplay = g.tutorial.teaching ? 'flex' : 'none';
    if (this.skipBtn.style.display !== skipDisplay) this.skipBtn.style.display = skipDisplay;
    const dim = new Set<string>();
    // (a serve lesson teaches the toss: it stays lit)
    if (g.tutorial.quiet()) for (const id of g.tutorial.serving ? ['block', 'pass'] : ['block', 'pass', 'toss']) dim.add(id);
    for (const [id, e] of this.buttons) if (e.classList.contains('t-btn')) e.classList.toggle('dim', dim.has(id));
    // BLOCK reads SET when a press would set, HANDS when it would take their ball with the hands, and the shape of your block while it has one
    const blockLabel = this.buttons.get('block')!.querySelector('.t-label')!;
    const want = me.blockShape ? SHAPE_LABEL[me.blockShape] : g.contact.wantsSet(me) ? 'SET' : g.contact.wantsHands(me) ? 'HANDS' : 'BLOCK';
    if (blockLabel.textContent !== want) blockLabel.textContent = want;
    // the last attempt (a tap) or the whole point (held) can be replayed once the ball is dead; in a replay it is CAM
    const replaying = g.fx.replaying;
    const replay = replaying || g.replayAvailable() || g.fx.pointAvailable();
    const rd = replay ? '' : 'none';
    if (this.replayBtn.style.display !== rd) this.replayBtn.style.display = rd;
    const rl = replaying ? 'CAM' : 'REPLAY';
    if (this.replayBtn.textContent !== rl) this.replayBtn.textContent = rl;
    const ad = g.mode?.rewinds?.() ? '' : 'none';
    if (this.rewindBtn.style.display !== ad) this.rewindBtn.style.display = ad;
    // Mini Rally: no rep to reset (the pause menu restarts it). A match: only once it is over, to play another
    const resetD = g.modeId === 'rally' || (g.modeId === 'match' && !g.mode?.finished?.()) ? 'none' : '';
    if (this.resetBtn.style.display !== resetD) this.resetBtn.style.display = resetD;
    const score = g.hud.scoreShort;
    if (this.scoreEl.dataset.score !== score) {
      this.scoreEl.dataset.score = score;
      // Mini Rally's serve marker (●, on the serving side of the score) is a gold dot
      this.scoreEl.innerHTML = esc(score).replace('●', '<i class="t-serve" aria-label="serving"></i>');
    }
    // the buttons stay where they are; your job sizes them (styles.css). The Setter Drill is a setter's, whatever position you picked
    const pos = g.modeId === 'setter' ? 'S' : g.position;
    if (this.root.dataset.pos !== pos) this.root.dataset.pos = pos;
    // drill context: set calls / feed types / toss
    // (the setter's chips follow who they can pick: the front row's dump comes and goes with ROW)
    const picks = g.tutorial.active ? null : (g.mode?.setterPicks?.() ?? null);
    // (a match: your routes change with your place in the rotation, and your own serve has its chips)
    const serving = !!g.mode?.userServing?.();
    // (the Spike Drill's change with ROW)
    const placed = g.modeId === 'match' || g.modeId === 'spike';
    const view = placed ? g.routeView() : null;
    const routes = view?.plays ?? null;
    const turn = placed ? `:${serving ? 'serve' : ''}:${view?.row ?? ''}:${routes?.map((p) => p.short).join(',') ?? ''}` : '';
    const key = `${g.modeId}:${g.position}:${g.tutorial.active ? 'tut' : ''}:${picks?.join(',') ?? ''}${turn}`;
    if (key !== this.chipsFor) {
      this.chipsFor = key;
      this.buildChips(serving ? null : picks, serving, routes, !!view?.row);
    }
    this.drawCalls();
  }

  /** each call chip says what it runs (tap the running one again: their next set), the one running underlined */
  private drawCalls(): void {
    if (!this.callChips.length) return;
    const view = this.g.hud.callView;
    const routes = this.callChips[0].route !== undefined ? this.g.routeView() : null;
    for (const c of this.callChips) {
      let html = c.e.dataset.label ?? '';
      let on = false;
      let off = false;
      // each call in its hitter's colour, as on the call cards (a hitter's routes: their position's)
      let color = '';
      if (c.pick) {
        const it = view?.items.find((i) => i.id === c.pick);
        if (it) {
          html = `${esc(it.who.toUpperCase())}${it.call ? ` <em>${esc(it.call)}</em>` : ''}`;
          on = it.lit;
          off = it.off;
          color = it.color;
        }
      } else if (c.route !== undefined && routes) {
        html = `<em class="solo">${esc(html)}</em>`;
        on = routes.on === c.route;
        color = callCss(routeKey(routes));
      }
      if (html !== c.html) {
        c.html = html;
        c.e.innerHTML = html;
      }
      if (c.e.style.getPropertyValue('--c') !== color) c.e.style.setProperty('--c', color);
      c.e.classList.toggle('on', on);
      c.e.classList.toggle('off', off);
    }
  }

  private setRing(ring: HTMLDivElement, frac: number): void {
    if (frac < 0) {
      if (ring.style.opacity !== '0') {
        ring.style.opacity = '0';
        ring.classList.remove('full');
      }
      return;
    }
    ring.style.opacity = '1';
    ring.style.setProperty('--p', `${Math.round(frac * 100)}%`);
    ring.classList.toggle('full', frac >= 0.99);
  }

  private buildChips(picks: readonly SetPick[] | null, serving = false, routes: readonly SetPlay[] | null = null, rows = false): void {
    const g = this.g;
    for (const id of ['feed', 'auto', 'vsblock', 'tight', 'play', 'row', 'help', 'd1', 'd2', 'd3', 'd4', 'd5'] as PadButton[])
      this.buttons.delete(id);
    this.chips.innerHTML = '';
    this.callChips = [];
    const chip = (id: PadButton, label: string) => {
      const e = el('div', 't-tap t-chip', this.chips, label);
      e.dataset.btn = id;
      e.dataset.label = label;
      this.buttons.set(id, e);
      return e;
    };
    const toss = this.buttons.get('toss')!;
    toss.style.display = g.modeId === 'free' || g.modeId === 'serve' || serving ? '' : 'none';
    // you set: tap a hitter to pick them, again for their next set (once the pass is played: a high ball);
    // PLAY opens the play wheel (then tap a play). Setter Drill: ROW puts you in the front row, where DUMP is on.
    // tutorial reps: no set-call chips and no block toggle (one Outside story, block off)
    const setter = picks !== null;
    if (setter) {
      // a chip per hitter you can set now (Digit1 outside ... Digit5 the dump), with the call they run
      for (const k of picks) this.callChips.push({ e: chip(`d${SET_PICKS.indexOf(k) + 1}` as PadButton, k), pick: k, html: '' });
      if (g.modeId === 'setter' || g.position === 'S') chip('play', 'PLAY');
      if (g.modeId === 'setter') chip('row', 'ROW');
      // Mini Rally: you can't get to the second ball, a team-mate takes it
      if (g.modeId === 'rally' || g.modeId === 'match') chip('help', 'HELP');
    }
    // your route as a hitter: a chip per route, by its call (1-5); ROUTES opens the route panel
    const calls =
      g.modeId === 'match' || g.modeId === 'spike'
        ? !setter && !serving && routes
        : !setter && g.modeId === 'rally' && SET_PLAYS[g.position];
    if (calls) {
      calls.forEach((p, i) => this.callChips.push({ e: chip(`d${i + 1}` as PadButton, p.short.toUpperCase()), route: i, html: '' }));
      chip('play', 'ROUTES');
      // the Spike Drill: your other row (an outside or an opposite)
      if (rows) chip('row', 'ROW');
    }
    this.labels = setter ? SETTER_KEY_LABELS : calls ? HITTER_KEY_LABELS : TOUCH_KEY_LABELS;
    // (T is Free Play's AUTO, and the Spike Drill's TIGHT)
    if (g.modeId === 'spike') this.labels = { ...this.labels, T: 'TIGHT' };
    if (this.enabled) this.g.hud.keyLabels = this.labels;
    if (g.modeId === 'spike' && !g.tutorial.active) {
      chip('vsblock', 'VS BLOCK');
      chip('tight', 'TIGHT');
    }
    // a serve lesson teaches one serve: no chips to pick another
    if ((g.modeId === 'serve' && !g.tutorial.active) || serving) {
      el('span', 't-chip-l', this.chips, 'SERVE');
      chip('d1', '1');
      chip('d2', '2');
      chip('d3', '3');
    }
    if (g.modeId === 'free') {
      el('span', 't-chip-l', this.chips, 'FEED');
      for (let i = 1; i <= 4; i++) chip(`d${i}` as PadButton, String(i));
      chip('feed', 'FEED');
      chip('auto', 'AUTO');
    }
  }
}
