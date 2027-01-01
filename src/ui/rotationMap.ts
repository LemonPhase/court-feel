import { COURT } from '../config';
import { PLACE_SPOTS, type CourtPos, type RotationView } from '../game/rotation';

/**
 * Your side of the court from above, in the corner between rallies of a match: the six and their
 * places, you in gold, and a line from you to each team-mate you must stay in order with at their
 * serve (green in rotation, red and broken out of it). M, or a tap on it, goes between where everyone
 * stands now and the middle of their places, 1 to 6, which is who is where by the rules. It goes as the serve is hit: the screen is
 * for the rally.
 */

const SVG = 'http://www.w3.org/2000/svg';
/** the drawing: px to a metre, and the metres round our half it shows (a server behind the line, a setter on the side line) */
const PX = 14;
const SIDE = 1;
const DEEP = 1.6;
const W = (COURT.halfWidth + SIDE) * 2 * PX;
const TOP = 10;
const H = TOP + (COURT.halfLength + DEEP) * PX;
const px = (x: number) => Math.min(W - 9, Math.max(9, W / 2 + x * PX)).toFixed(1);
const py = (z: number) => Math.min(H - 9, Math.max(TOP + 9, TOP + z * PX)).toFixed(1);

const el = <K extends keyof SVGElementTagNameMap>(name: K, cls: string, parent: SVGElement): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, name);
  e.setAttribute('class', cls);
  parent.append(e);
  return e;
};

/** what the line under the map says */
export function rotationWord(v: RotationView): { word: string; cls: '' | 'ok' | 'bad' } {
  const me = v.players.find((p) => p.you);
  if (!me) return { word: 'You are off the court', cls: '' };
  if (v.serving) return { word: `You are at ${me.pos} · our serve`, cls: '' };
  if (!v.counts) return { word: `You are at ${me.pos}`, cls: '' };
  return v.links.every((l) => l.ok)
    ? { word: `At ${me.pos} · in rotation`, cls: 'ok' }
    : { word: `At ${me.pos} · out of rotation`, cls: 'bad' };
}

export class RotationMap {
  private box: HTMLDivElement;
  private word: HTMLDivElement;
  private links: SVGLineElement[] = [];
  private dots: { g: SVGGElement; role: SVGTextElement; pos: SVGTextElement }[] = [];
  private shown = false;
  private head: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.box = document.createElement('div');
    this.box.className = 'rot-map';
    this.box.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const X = COURT.halfWidth;
    const line = (x0: number, z0: number, x1: number, z1: number, cls: string) => {
      const l = el('line', cls, svg);
      l.setAttribute('x1', String(W / 2 + x0 * PX));
      l.setAttribute('y1', String(TOP + z0 * PX));
      l.setAttribute('x2', String(W / 2 + x1 * PX));
      l.setAttribute('y2', String(TOP + z1 * PX));
    };
    for (const x of [-X, X]) line(x, 0, x, COURT.halfLength, 'rm-line');
    line(-X, COURT.halfLength, X, COURT.halfLength, 'rm-line');
    line(-X, COURT.attackLine, X, COURT.attackLine, 'rm-line');
    line(-X - 0.5, 0, X + 0.5, 0, 'rm-net');
    for (let i = 0; i < 3; i++) this.links.push(el('line', 'rm-link', svg));
    for (let i = 0; i < 6; i++) {
      const g = el('g', 'rm-dot', svg);
      el('circle', '', g).setAttribute('r', '9');
      const role = el('text', 'rm-role', g);
      const pos = el('text', 'rm-pos', g);
      pos.setAttribute('x', '10');
      pos.setAttribute('y', '-6');
      this.dots.push({ g, role, pos });
    }
    this.word = document.createElement('div');
    this.word.className = 'rm-word';
    this.head = document.createElement('div');
    this.head.className = 'rm-head';
    this.box.append(this.head, svg, this.word);
    parent.append(this.box);
  }

  /** is (x, y) on the map, and is it up? (the touch controls: a tap on it is M) */
  at(x: number, y: number): boolean {
    if (!this.shown) return false;
    const r = this.box.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  /** draw it for `v` (null: hide), everyone on the middle of their place when `base`; `touch`: there is no M to name */
  update(v: RotationView | null, base = false, touch = false): void {
    if (!!v !== this.shown) this.box.classList.toggle('show', (this.shown = !!v));
    if (!v) return;
    const head = `${base ? 'Places 1–6' : 'Now'}${touch ? '' : '<kbd>M</kbd>'}`;
    if (this.head.innerHTML !== head) this.head.innerHTML = head;
    this.box.classList.toggle('base', base);
    const spot = (p: RotationView['players'][number]) => (base ? PLACE_SPOTS[p.pos] : p);
    const at = (pos: CourtPos) => spot(v.players.find((p) => p.pos === pos)!);
    const you = v.players.find((p) => p.you);
    const me = you && spot(you);
    this.links.forEach((l, i) => {
      const k = v.links[i];
      l.setAttribute('class', `rm-link${!k ? ' none' : !v.counts ? '' : k.ok ? ' ok' : ' bad'}`);
      if (!k || !me) return;
      const to = at(k.to);
      l.setAttribute('x1', px(me.x));
      l.setAttribute('y1', py(me.z));
      l.setAttribute('x2', px(to.x));
      l.setAttribute('y2', py(to.z));
    });
    this.dots.forEach((d, i) => {
      const p = v.players[i];
      d.g.setAttribute('class', `rm-dot${p.you ? ' you' : ''}`);
      d.g.setAttribute('transform', `translate(${px(spot(p).x)} ${py(spot(p).z)})`);
      d.role.textContent = p.role;
      d.pos.textContent = String(p.pos);
    });
    const w = rotationWord(v);
    this.word.textContent = w.word;
    this.word.className = `rm-word ${w.cls}`;
  }
}
