import { COURT, FX } from '../config';
import { clamp, clamp01, lerp } from '../core/mathx';
import { markName, momentLine, nextMark, scoreAt, type TapeMark } from '../fx/tapeMarks';
import type { BallPoint } from '../fx/replay';

/** what the slider shows of the tape this frame */
export interface TapeView {
  cursor: number;
  /** the speed it plays at by itself (null: it stands) */
  watching: TapeSpeed | null;
  ready: boolean;
  /** how far through the wait for your hands (0..1) */
  readied: number;
  /** what you were holding at the moment shown, and whether you are holding it now */
  holds: readonly { label: string; down: boolean }[];
}

type TapeSpeed = keyof typeof FX.rewind.watch;
export type TapeButton = TapeSpeed | 'prev' | 'next' | 'close' | 'play';

/** the fractions a speed is written in, where it is one (a quarter: ¼) */
const FRACTIONS: Record<string, string> = {
  '1/2': '\u00bd',
  '1/3': '\u2153',
  '2/3': '\u2154',
  '1/4': '\u00bc',
  '3/4': '\u00be',
  '1/5': '\u2155',
  '1/8': '\u215b',
};

/** a speed as the button says it: a fraction under 1 where it is a plain one (¼×, ⅓×, ¾×, 3/10×), else a number (2×, 1.5×, 0.37×) */
export function times(speed: number): string {
  for (let den = 2; speed < 1 && den <= 10; den++) {
    const num = Math.round(speed * den);
    if (num > 0 && Math.abs(num / den - speed) < 1e-9) {
      const f = `${num}/${den}`;
      // (in lowest terms: 2/4 is ½, found at 2 already)
      return `${FRACTIONS[f] ?? f}\u00d7`;
    }
  }
  return `${Number(speed.toFixed(2))}\u00d7`;
}

/** the speeds, slow to fast, with their key and what the button says (the one in the middle: a play sign) */
const SPEEDS: readonly (readonly [TapeSpeed, string, string])[] = [
  ['slow', 'S', times(FX.rewind.watch.slow)],
  ['real', 'W', ''],
  ['fast', 'F', times(FX.rewind.watch.fast)],
];
const BUTTONS: readonly TapeButton[] = ['slow', 'real', 'fast', 'prev', 'next', 'close', 'play'];

const GOLD = '#ffd23f';
const OURS = '#ff8a3d';
const THEIRS = '#4fd1ff';
const DOWN = '#ffffff';
/** room in the track (px): over the highest ball for the time, under the floor for the names, and at the ends */
const PAD = { top: 26, bottom: 22, side: 14 };
/** the antenna's stripes (FIVB: red and white, 10 cm each), px */
const STRIPE = 9;
const FACE = "Inter, 'Segoe UI', Roboto, Helvetica, Arial, system-ui, sans-serif";
const NAME = `12px ${FACE}`;

const el = (tag: string, cls: string, parent: HTMLElement, text = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent.appendChild(e);
  return e;
};

/**
 * The rewind slider on the screen (#62). The track is the rally from the side: how high the ball was
 * against the tape of the net, in the colour of the side it was over, with every touch on it. The
 * handle is an antenna, with the ball on it at the height it had. What lies after the antenna is dim:
 * it is what you take back.
 *
 * It only draws, and answers where things are: the keys and the fingers come through `Input`.
 */
export class RewindBar {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly holds: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly buttons = new Map<TapeButton, HTMLElement>();
  private from = 0;
  private now = 1;
  private marks: readonly TapeMark[] = [];
  private path: readonly BallPoint[] = [];
  /** the net's height (m): the men's until `open` says the one in play */
  private netTop: number = COURT.netHeightMen;
  private top = 5;
  private w = 0;
  private h = 0;
  /** the track without the antenna, drawn once (and again when the window changes) */
  private still: HTMLCanvasElement | null = null;
  private holdsHtml = '';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'rewind', parent);
    const head = el('div', 'rw-head', this.root);
    this.title = el('div', 'rw-title', head);
    this.sub = el('div', 'rw-sub', head);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rw-track';
    this.root.appendChild(this.canvas);
    const foot = el('div', 'rw-foot', this.root);
    const speeds = el('div', 'rw-speeds', foot);
    for (const [id, key, text] of SPEEDS) {
      const b = el('div', `rw-speed rw-${id}`, speeds);
      el('kbd', 'only-kb', b, key);
      el('i', 'rw-sign', b);
      if (text) el('span', '', b, text);
      this.buttons.set(id, b);
    }
    const keys = el('div', 'rw-keys only-kb', foot);
    keys.innerHTML = '<span><kbd>A</kbd><kbd>D</kbd> Back, forward</span>' + '<span><kbd>Q</kbd><kbd>E</kbd> By touch</span>';
    for (const [id, key, label] of [
      ['prev', '', 'Touch before'],
      ['next', '', 'Touch after'],
      ['close', 'X', 'Back to now'],
      ['play', 'Space', 'Play from here'],
    ] as [TapeButton, string, string][]) {
      const b = el('div', `rw-btn rw-${id}${key ? '' : ' only-tc'}`, foot);
      if (id === 'play') el('i', 'rw-fill', b);
      if (key) el('kbd', 'only-kb', b, key);
      el('span', '', b, label);
      this.buttons.set(id, b);
    }
    this.fill = this.buttons.get('play')!.querySelector('.rw-fill')!;
    this.holds = el('div', 'rw-holds', foot);
  }

  open(from: number, now: number, marks: readonly TapeMark[], path: readonly BallPoint[], netTop: number): void {
    this.from = from;
    this.now = now;
    this.marks = marks;
    this.path = path;
    this.netTop = netTop;
    this.top = Math.max(netTop + 1.5, ...path.map((p) => p.y)) * 1.04;
    this.w = 0;
    this.root.classList.add('show');
  }

  close(): void {
    this.root.classList.remove('show', 'ready');
  }

  /** how wide the tape is on the screen (px) */
  get width(): number {
    return Math.max(1, this.canvas.clientWidth - 2 * PAD.side);
  }

  /** the moment under a finger on the track (null: it is not on the track) */
  timeAt(x: number, y: number): number | null {
    const r = this.canvas.getBoundingClientRect();
    if (y < r.top || y > r.bottom || x < r.left || x > r.right) return null;
    return lerp(this.from, this.now, clamp01((x - r.left - PAD.side) / this.width));
  }

  buttonAt(x: number, y: number): TapeButton | null {
    return (
      BUTTONS.find((id) => {
        const r = this.buttons.get(id)!.getBoundingClientRect();
        return r.width > 0 && x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
      }) ?? null
    );
  }

  update(v: TapeView): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    // (a phone puts the track away while it waits for your thumbs)
    if (w && h) {
      if (w !== this.w || h !== this.h) this.drawStill(w, h);
      this.draw(v.cursor);
    }
    const line = momentLine(this.marks, v.cursor, this.now);
    const title = line === 'Now' ? 'Run it back to the moment you want' : line[0].toUpperCase() + line.slice(1);
    if (this.title.textContent !== title) this.title.textContent = title;
    const sub = this.subLine(v.cursor);
    if (this.sub.textContent !== sub) this.sub.textContent = sub;
    this.root.classList.toggle('ready', v.ready);
    for (const [id] of SPEEDS) this.buttons.get(id)!.classList.toggle('on', v.watching === id);
    this.fill.style.transform = `scaleX(${v.readied.toFixed(3)})`;
    const html = !v.ready
      ? ''
      : v.holds.length
        ? `<span>You were holding</span>${v.holds.map((k) => `<kbd class="${k.down ? 'on' : ''}">${k.label}</kbd>`).join('')}`
        : '<span>Get ready</span>';
    if (html !== this.holdsHtml) this.holds.innerHTML = this.holdsHtml = html;
  }

  /** how that touch of yours went, and the score if a point is taken back */
  private subLine(t: number): string {
    const next = nextMark(this.marks, t);
    const score = scoreAt(this.marks, t);
    const how = next?.who === 'you' && next.grade && next.kind !== 'miss' ? `It was ${next.grade.toLowerCase()}.` : '';
    return `${how} ${score ? `The score goes back to ${score[0]} : ${score[1]}.` : ''}`.trim();
  }

  private x(t: number): number {
    return PAD.side + ((t - this.from) / (this.now - this.from)) * (this.w - 2 * PAD.side);
  }

  private y(height: number): number {
    return this.h - PAD.bottom - (Math.max(0, height) / this.top) * (this.h - PAD.top - PAD.bottom);
  }

  /** the ball's height at `t` (null: no ball then) */
  private heightAt(t: number): { y: number; z: number } | null {
    const p = this.path;
    const i = p.findIndex((b) => b.t >= t);
    // (no ball where nothing was recorded: as the bodies, `Replay.poseAt`)
    const { gap } = FX.rewind;
    if (i < 0) return p.length && t - p[p.length - 1].t < gap ? p[p.length - 1] : null;
    if (i === 0 || p[i].start) return p[i].t - t < gap ? p[i] : null;
    const a = p[i - 1];
    const b = p[i];
    const u = clamp01((t - a.t) / (b.t - a.t));
    return { y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u) };
  }

  private colour(m: TapeMark): string {
    return m.who === 'you' ? GOLD : m.who === 'us' ? OURS : m.who === 'them' ? THEIRS : DOWN;
  }

  private drawStill(w: number, h: number): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const still = (this.still = document.createElement('canvas'));
    still.width = this.canvas.width;
    still.height = this.canvas.height;
    const c = still.getContext('2d')!;
    c.scale(dpr, dpr);
    const left = PAD.side;
    const right = w - PAD.side;
    const floor = this.y(0);
    const net = this.y(this.netTop);
    const band = this.y(this.netTop - 1);

    // the net: its mesh faint, its tape white. The ball goes over it or it does not
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(left, net, right - left, band - net);
    c.strokeStyle = 'rgba(255,255,255,0.07)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = left; x <= right; x += 10) {
      c.moveTo(Math.round(x) + 0.5, net);
      c.lineTo(Math.round(x) + 0.5, band);
    }
    for (let y = net + 10; y < band; y += 10) {
      c.moveTo(left, Math.round(y) + 0.5);
      c.lineTo(right, Math.round(y) + 0.5);
    }
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.8)';
    c.fillRect(left, net - 1.5, right - left, 3);
    // the floor, a tick a second back from now
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.fillRect(left, floor, right - left, 1);
    for (let t = this.now; t >= this.from; t -= 1) c.fillRect(Math.round(this.x(t)), floor - 4, 1, 4);

    // the flight
    c.lineWidth = 2.5;
    c.lineJoin = c.lineCap = 'round';
    for (let i = 1; i < this.path.length; i++) {
      const a = this.path[i - 1];
      const b = this.path[i];
      if (b.start) continue;
      c.strokeStyle = b.z > 0 ? OURS : THEIRS;
      c.beginPath();
      c.moveTo(this.x(a.t), this.y(a.y));
      c.lineTo(this.x(b.t), this.y(b.y));
      c.stroke();
    }

    // the touches on it, and the end of a point
    for (const m of this.marks) {
      const x = this.x(m.t);
      if (m.kind === 'point') {
        c.fillStyle = this.colour(m);
        c.globalAlpha = 0.5;
        c.fillRect(Math.round(x), PAD.top - 8, 1, floor - PAD.top + 8);
        c.globalAlpha = 1;
        // (its words at the top of the line, clear of the touch that won it)
        const said = markName(m);
        const text = `${said[0].toUpperCase()}${said.slice(1)}${m.score ? `, ${m.score[0]} : ${m.score[1]}` : ''}`;
        c.font = `800 ${NAME}`;
        const leans = x + c.measureText(text).width + 8 > right;
        c.textAlign = leans ? 'right' : 'left';
        c.fillText(text, x + (leans ? -7 : 7), PAD.top + 4);
        continue;
      }
      const y = this.y(this.heightAt(m.t)?.y ?? 0);
      const r = m.who === 'you' ? 6 : 4;
      c.fillStyle = '#0b0d14';
      c.beginPath();
      c.arc(x, y, r + 2, 0, Math.PI * 2);
      c.fill();
      if (m.kind === 'miss') {
        c.strokeStyle = GOLD;
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(x - 4, y - 4);
        c.lineTo(x + 4, y + 4);
        c.moveTo(x + 4, y - 4);
        c.lineTo(x - 4, y + 4);
        c.stroke();
        continue;
      }
      c.fillStyle = this.colour(m);
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }

    // their names under the floor: yours first, then as many of the rest as fit
    const taken: [number, number][] = [];
    const order = [...this.marks].sort((a, b) => Number(b.who === 'you') - Number(a.who === 'you'));
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    for (const m of order) {
      if (m.kind === 'down' || m.kind === 'point') continue;
      const bold = m.who === 'you';
      const name = bold ? markName(m) : markName(m).replace(/^\w+ /, '');
      const text = name[0].toUpperCase() + name.slice(1);
      c.font = `${bold ? 800 : 600} ${NAME}`;
      const half = c.measureText(text).width / 2 + 5;
      const x = clamp(this.x(m.t), left + half - 5, right - half + 5);
      if (taken.some(([a, b]) => x - half < b && x + half > a)) continue;
      taken.push([x - half, x + half]);
      c.fillStyle = this.colour(m);
      c.fillText(text, x, h - 6);
    }
  }

  private draw(cursor: number): void {
    const c = this.canvas.getContext('2d')!;
    const dpr = this.canvas.width / this.w;
    const x = this.x(cursor);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const cut = Math.round(x * dpr);
    // what you keep, and (dim) what you take back
    if (cut > 0) c.drawImage(this.still!, 0, 0, cut, this.canvas.height, 0, 0, cut, this.canvas.height);
    const rest = this.canvas.width - cut;
    c.globalAlpha = 0.38;
    if (rest > 0) c.drawImage(this.still!, cut, 0, rest, this.canvas.height, cut, 0, rest, this.canvas.height);
    c.globalAlpha = 1;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    // the antenna
    const top = PAD.top - 4;
    const floor = this.y(0);
    c.fillStyle = 'rgba(8,10,16,0.75)';
    c.fillRect(x - 4, top - 1, 8, floor - top + 2);
    for (let y = floor, i = 0; y > top; y -= STRIPE, i++) {
      c.fillStyle = i % 2 ? '#ffffff' : '#e5283a';
      c.fillRect(x - 2.5, Math.max(top, y - STRIPE), 5, Math.min(STRIPE, y - top));
    }
    // the ball, where it was
    const ball = this.heightAt(cursor);
    if (ball) this.drawBall(c, x, this.y(ball.y), cursor);
    // how far back
    const ago = this.now - cursor;
    const text = ago < 0.02 ? 'Now' : `\u2212${ago.toFixed(1)} s`;
    c.font = `italic 900 15px ${FACE}`;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    const half = c.measureText(text).width / 2;
    c.fillStyle = '#ffffff';
    c.fillText(text, clamp(x, half + 2, this.w - half - 2), PAD.top - 11);
  }

  /** a volleyball, turning as the tape runs */
  private drawBall(c: CanvasRenderingContext2D, x: number, y: number, t: number): void {
    const r = 9;
    c.save();
    c.translate(x, y);
    c.fillStyle = '#0b0d14';
    c.beginPath();
    c.arc(0, 0, r + 2, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.clip();
    c.rotate(t * 4);
    c.fillStyle = GOLD;
    c.fillRect(-r, -r, 2 * r, 2 * r);
    c.strokeStyle = '#1f4fa8';
    c.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      c.rotate((Math.PI * 2) / 3);
      c.beginPath();
      c.arc(r, 0, r * 0.9, Math.PI / 2, Math.PI * 1.5);
      c.stroke();
    }
    c.restore();
  }
}
